import { ApiError, apiKey, createHobbiClient, createTokenRefresher, unwrap, type HobbiClient, type Schema, type TokenPair } from '@hobbi/api-client';
import { QueryCache, QueryClient, MutationCache, useQuery, useQueryClient } from '@tanstack/react-query';
import * as SecureStore from 'expo-secure-store';
import { clearSavedTickets } from './offline-tickets';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { apiBaseUrl } from './env';

/**
 * Native session (API_STANDARDS §9): the access token lives in memory only; the rotating refresh
 * token lives in the secure store (Keychain / Keystore). Refresh is single-flight because reusing a
 * refresh token revokes the whole family.
 */
const REFRESH_KEY = 'hobbi.refreshToken';
let accessToken: string | null = null;
let endedListener: ((reason: 'refresh_rejected' | 'no_refresh_token') => void) | null = null;

const store = {
  getRefreshToken: () => SecureStore.getItemAsync(REFRESH_KEY),
  async setTokens(pair: TokenPair) {
    accessToken = pair.accessToken;
    await SecureStore.setItemAsync(REFRESH_KEY, pair.refreshToken);
  },
  async clear() {
    accessToken = null;
    await SecureStore.deleteItemAsync(REFRESH_KEY);
    await clearSavedTickets();
  },
};

const refresher = createTokenRefresher({
  baseUrl: apiBaseUrl(),
  store,
  onSessionEnded: (reason) => endedListener?.(reason),
});

export const api: HobbiClient = createHobbiClient({
  baseUrl: apiBaseUrl(),
  getAccessToken: () => accessToken,
  refreshAccessToken: () => refresher.refresh(),
});

export const getAccessToken = () => accessToken;
export const refreshAccessToken = () => refresher.refresh();

export type Me = Schema<'MeResponse'>;
export const meKey = apiKey('/v1/me');

export function createQueryClient(onUnauthenticated: () => void): QueryClient {
  const handle = (error: unknown) => {
    if (error instanceof ApiError && error.failure.kind === 'unauthenticated') onUnauthenticated();
  };
  return new QueryClient({
    queryCache: new QueryCache({ onError: handle }),
    mutationCache: new MutationCache({ onError: handle }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: (count, error) => error instanceof ApiError && error.retryable && count < 2,
        retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000) * (0.75 + Math.random() * 0.5),
      },
      mutations: { retry: false },
    },
  });
}

type Status = 'restoring' | 'signedOut' | 'signedIn';
type EndReason = 'expired' | 'signedOut' | 'suspended' | null;

export interface RegisterInput {
  accountType: 'explorer' | 'club';
  displayName: string;
  email: string;
  password: string;
  dateOfBirth: string;
}

interface SessionValue {
  status: Status;
  endReason: EndReason;
  signIn(email: string, password: string): Promise<void>;
  /** A03: creates the account and signs in. The date of birth goes to the API once and is kept nowhere. */
  register(input: RegisterInput): Promise<void>;
  signOut(): Promise<void>;
  /** Called when the API rejects the session (refresh failed, account suspended, token revoked). */
  end(reason: EndReason): void;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<Status>('restoring');
  const [endReason, setEndReason] = useState<EndReason>(null);

  const end = useCallback(
    (reason: EndReason) => {
      accessToken = null;
      // A suspension revoked every token: forget the stored one too, so no refresh is attempted.
      if (reason === 'suspended') void store.clear().catch(() => undefined);
      queryClient.clear();
      setEndReason(reason);
      setStatus('signedOut');
    },
    [queryClient],
  );

  useEffect(() => {
    // No stored token just means signed out; only a rejected refresh means the session ended.
    endedListener = (reason) => {
      if (reason === 'refresh_rejected') end('expired');
      else setStatus('signedOut'); // keeps any reason already shown (for example "You signed out")
    };
    // Restore: exchange a stored refresh token for a fresh access token.
    void (async () => {
      try {
        const token = await refresher.refresh();
        setStatus(token ? 'signedIn' : 'signedOut');
      } catch {
        // Offline at start-up: keep the stored token; the next call retries the refresh.
        const stored = await SecureStore.getItemAsync(REFRESH_KEY);
        setStatus(stored ? 'signedIn' : 'signedOut');
      }
    })();
    return () => {
      endedListener = null;
    };
  }, [end]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const res = await unwrap(api.POST('/v1/auth/login', { body: { email, password, client: 'native' } }));
      if (!res.tokens) throw new Error('The API returned no tokens for a native sign-in');
      await store.setTokens(res.tokens);
      queryClient.clear();
      setEndReason(null);
      setStatus('signedIn');
    },
    [queryClient],
  );

  const register = useCallback(
    async (input: RegisterInput) => {
      const res = await unwrap(api.POST('/v1/auth/register', { body: { ...input, client: 'native' } }));
      if (!res.tokens) throw new Error('The API returned no tokens for a native registration');
      await store.setTokens(res.tokens);
      queryClient.clear();
      setEndReason(null);
      setStatus('signedIn');
    },
    [queryClient],
  );

  const signOut = useCallback(async () => {
    // Signing out always completes on this device, even if the API can't be reached.
    try {
      const refreshToken = await SecureStore.getItemAsync(REFRESH_KEY);
      await api.POST('/v1/auth/logout', { body: refreshToken ? { refreshToken } : {} });
    } catch {
      /* revocation failed (offline); the stored token is still deleted below */
    }
    await store.clear().catch(() => undefined);
    end('signedOut');
  }, [end]);

  const value = useMemo(() => ({ status, endReason, signIn, register, signOut, end }), [status, endReason, signIn, register, signOut, end]);
  return <SessionContext value={value}>{children}</SessionContext>;
}

export function useSession(): SessionValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside SessionProvider');
  return ctx;
}

export function useMe(enabled = true) {
  return useQuery({ queryKey: meKey, queryFn: () => unwrap(api.GET('/v1/me')), enabled, staleTime: 60_000 });
}

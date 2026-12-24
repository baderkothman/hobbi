'use client';

import { QueryClientProvider } from '@tanstack/react-query';
import { createContext, Suspense, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { SessionExpiredDialog } from '@/components/shell/session-expired-dialog';
import { createQueryClient } from '@/lib/api';
import { sessionSignal } from '@/lib/session-signal';
import { I18nProvider } from '@/lib/i18n-context';
import { ThemeProvider } from '@/lib/theme';
import type { Locale } from '@/i18n';

interface SessionState {
  /** Call once the account has loaded, so a later 401 means "expired", not "never signed in". */
  markSignedIn(): void;
  markSignedOut(): void;
  expired: boolean;
}
const SessionContext = createContext<SessionState | null>(null);

export function useSessionState(): SessionState {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSessionState must be used inside Providers');
  return ctx;
}

export function Providers({ locale, children }: { locale: Locale; children: ReactNode }) {
  const [expired, setExpired] = useState(false);
  const [queryClient] = useState(() => createQueryClient(sessionSignal.unauthenticated));
  useEffect(() => sessionSignal.onExpired(() => setExpired(true)), []);
  const markSignedIn = useCallback(() => {
    sessionSignal.setSignedIn(true);
    setExpired(false);
  }, []);
  const markSignedOut = useCallback(() => {
    sessionSignal.setSignedIn(false);
    setExpired(false);
  }, []);
  const session = useMemo(() => ({ markSignedIn, markSignedOut, expired }), [markSignedIn, markSignedOut, expired]);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <I18nProvider locale={locale}>
          <SessionContext value={session}>
            <TooltipProvider>
              {children}
              <Suspense fallback={null}>
                <SessionExpiredDialog open={expired} />
              </Suspense>
              <Toaster />
            </TooltipProvider>
          </SessionContext>
        </I18nProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

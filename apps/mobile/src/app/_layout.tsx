// Must run before any module formats a date or number.
import '@/lib/intl-polyfills';
import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold } from '@expo-google-fonts/inter';
import { NotoSansArabic_400Regular, NotoSansArabic_500Medium, NotoSansArabic_600SemiBold, NotoSansArabic_700Bold } from '@expo-google-fonts/noto-sans-arabic';
import { SchibstedGrotesk_600SemiBold, SchibstedGrotesk_700Bold } from '@expo-google-fonts/schibsted-grotesk';
import { QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { router, Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { I18nProvider } from '@/lib/i18n';
import { OfflineStart } from '@/features/offline-start';
import { isOffline } from '@/features/tickets';
import { createQueryClient, SessionProvider, useMe, useSession } from '@/lib/session';
import { ThemeProvider, useTheme } from '@/lib/theme';

void SplashScreen.preventAutoHideAsync();

let endSession: (() => void) | null = null;

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    NotoSansArabic_400Regular,
    NotoSansArabic_500Medium,
    NotoSansArabic_600SemiBold,
    NotoSansArabic_700Bold,
    SchibstedGrotesk_600SemiBold,
    SchibstedGrotesk_700Bold,
  });
  const [queryClient] = useState(() => createQueryClient(() => endSession?.()));
  if (!fontsLoaded) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider>
            <I18nProvider>
              <SessionProvider>
                <SessionBridge>
                  <Gate />
                </SessionBridge>
              </SessionProvider>
            </I18nProvider>
          </ThemeProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

/** Lets the query cache end the session on a 401 that survived the token refresh. */
function SessionBridge({ children }: { children: ReactNode }) {
  const { end } = useSession();
  useEffect(() => {
    endSession = () => end('expired');
    return () => {
      endSession = null;
    };
  }, [end]);
  return children;
}

/**
 * Chooses the route group from the session and `accountType` (NAVIGATION §1). The guards are for the
 * experience only; the API enforces every permission.
 */
function Gate() {
  const { status } = useSession();
  const { scheme, colors } = useTheme();
  const me = useMe(status === 'signedIn');
  const account = me.data;
  // Signed in on this device, but the account can't be loaded for lack of a connection: offer the
  // saved tickets instead of the welcome screen (UI-UX plan P2.1). Sticky until the account loads or
  // the session ends: a retry puts the query back to pending, which must not bounce the person away.
  const [offline, setOffline] = useState(false);
  if (!offline && status === 'signedIn' && !account && me.isError && isOffline(me.error)) setOffline(true);
  if (offline && (status !== 'signedIn' || account)) setOffline(false);
  const ready = status === 'signedOut' || (status === 'signedIn' && (account || me.isError || offline));

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);

  const signedIn = status === 'signedIn' && !!account;
  const pending = signedIn && account.status === 'pending_deletion';
  const admin = signedIn && !pending && account.accountType === 'admin';
  const member = signedIn && !pending && !admin;
  // Leaving the deletion grace period (A09 "Keep my account", J8), the guard removes the current
  // screen and the protected stack is left with nothing to show: go to the role's home explicitly.
  const wasPending = useRef(pending);
  useEffect(() => {
    if (wasPending.current && member) router.replace('/');
    wasPending.current = pending;
  }, [pending, member]);

  if (!ready) return null;
  // Rendered in place of the navigator: no route is needed, and nothing behind it is reachable offline anyway.
  if (offline) return <OfflineStart onRetry={() => void me.refetch()} retrying={me.isFetching} />;

  return (
    <>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
        <Stack.Protected guard={pending}>
          <Stack.Screen name="(restricted)" />
        </Stack.Protected>
        <Stack.Protected guard={admin}>
          <Stack.Screen name="(admin)" />
        </Stack.Protected>
        <Stack.Protected guard={member}>
          <Stack.Screen name="(app)" />
        </Stack.Protected>
        <Stack.Protected guard={__DEV__}>
          <Stack.Screen name="dev/gallery" options={{ headerShown: true, title: 'Gallery' }} />
        </Stack.Protected>
      </Stack>
    </>
  );
}

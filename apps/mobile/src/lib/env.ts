import Constants from 'expo-constants';

/**
 * API origin (no `/v1`). Set `EXPO_PUBLIC_API_URL` per build profile. In development without it,
 * the API is assumed on the same machine as Metro (`hostUri`), on port 3002, which also works for a
 * physical phone on the same network. Nothing is hardcoded to localhost or an IP address.
 */
export function apiBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL;
  if (configured) return configured.replace(/\/+$/, '');
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  if (__DEV__ && host) return `http://${host}:3002`;
  throw new Error('EXPO_PUBLIC_API_URL is not set');
}

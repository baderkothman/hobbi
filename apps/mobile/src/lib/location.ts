import * as Location from 'expo-location';

/**
 * The device's position, asked for only when the person taps a location action (foreground
 * permission). `null` when permission is refused or the position is unavailable. Rounded to
 * `decimals` (2 ≈ 1 km for searches, 3 ≈ 100 m for the profile) so no exact spot is sent.
 */
export async function currentPoint(decimals: number): Promise<{ lat: number; lng: number } | null> {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') return null;
    const p = (await Location.getLastKnownPositionAsync({ maxAge: 300_000 })) ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
    const f = 10 ** decimals;
    return { lat: Math.round(p.coords.latitude * f) / f, lng: Math.round(p.coords.longitude * f) / f };
  } catch {
    return null;
  }
}

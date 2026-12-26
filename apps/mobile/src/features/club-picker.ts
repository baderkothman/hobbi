import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery, useQueryClient } from '@tanstack/react-query';

const KEY = 'hobbi_club';
const localKey = ['local', 'selected-club'] as const;

/** The club this device last opened (C02); `null` until one is chosen. */
export function useSelectedClubId() {
  return useQuery({ queryKey: localKey, queryFn: async () => (await AsyncStorage.getItem(KEY)) ?? null, staleTime: Infinity });
}

export function useSelectClub() {
  const queryClient = useQueryClient();
  return async (clubId: string) => {
    await AsyncStorage.setItem(KEY, clubId);
    queryClient.setQueryData(localKey, clubId);
  };
}

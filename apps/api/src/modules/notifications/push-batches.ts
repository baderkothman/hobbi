/** Expo accepts at most 100 messages per request. */
export const EXPO_BATCH = 100;

/** Expo requests of at most 100 messages, never splitting one notification's devices across two. */
export function batchesByNotification<T extends { notification_id: string }>(rows: readonly T[]): T[][] {
  const batches: T[][] = [];
  let current: T[] = [];
  let i = 0;
  while (i < rows.length) {
    let j = i;
    while (j < rows.length && rows[j]!.notification_id === rows[i]!.notification_id) j++;
    const group = rows.slice(i, j);
    if (current.length + group.length > EXPO_BATCH && current.length) {
      batches.push(current);
      current = [];
    }
    current.push(...group);
    i = j;
  }
  if (current.length) batches.push(current);
  return batches;
}

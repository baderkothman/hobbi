import { batchesByNotification } from './push-batches.js';

const rows = (counts: number[]) =>
  counts.flatMap((n, i) => Array.from({ length: n }, (_, d) => ({ notification_id: `n${i}`, device: d })));

describe('batchesByNotification', () => {
  it('fills requests up to 100 messages without splitting a notification', () => {
    const batches = batchesByNotification(rows(Array(60).fill(2)));
    expect(batches.map((b) => b.length)).toEqual([100, 20]);
    for (const batch of batches) {
      const ids = new Set(batch.map((r) => r.notification_id));
      for (const id of ids) expect(batches.filter((b) => b.some((r) => r.notification_id === id))).toHaveLength(1);
    }
  });

  it('starts a new request rather than splitting, and keeps order', () => {
    const batches = batchesByNotification(rows([95, 10, 3]));
    expect(batches.map((b) => b.length)).toEqual([95, 13]);
    expect(batches.flat().map((r) => r.notification_id)).toEqual(rows([95, 10, 3]).map((r) => r.notification_id));
    expect(batchesByNotification([])).toEqual([]);
  });
});

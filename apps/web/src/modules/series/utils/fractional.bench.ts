// Run: vp test bench
// Builds a list of n keys two ways. Appending is the common case (adding photos):
// O(log n) per key. Inserting into the same slot is the worst case: the key grows
// O(n), so each keyBetween call costs O(n) and building the list O(n^2).
// The longest key is in each test's name.
import { test } from 'vite-plus/test';
import { keyBetween as importedKeyBetween } from './fractional';

// Local copy: Vitest's module runner turns imports into getters (see move.bench.ts).
const keyBetween = importedKeyBetween;

function append(n: number) {
  let key: string | null = null;

  for (let i = 0; i < n; i++) {
    key = keyBetween(key, null);
  }

  return key ?? '';
}

function sameSlot(n: number) {
  const first = keyBetween(null, null);
  let key = keyBetween(first, null);

  for (let i = 0; i < n; i++) {
    key = keyBetween(first, key);
  }

  return key;
}

for (const n of [100, 1_000, 10_000]) {
  test(`n = ${n}, longest key: append ${append(n).length}, same slot ${sameSlot(n).length}`, async ({
    bench,
  }) => {
    await bench.compare(
      bench('append', () => {
        append(n);
      }),
      bench('same slot', () => {
        sameSlot(n);
      }),
    );
  });
}

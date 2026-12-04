// Run: vp test bench
// Worst case for the naive version: the last item dragged to the front, so every
// row is renumbered. The in-memory cost is small; what hurts in production is the
// updates.length database writes, in each test's name.
// Vitest 5: `bench` is a test-context fixture, and bench.compare prints one table.
import { test } from 'vite-plus/test';
import { moveItem as importedMoveItem } from './move';

// A local copy: Vitest's module runner turns imports into getters, and calling one
// millions of times adds overhead the real app never pays.
const moveItem = importedMoveItem;

for (const n of [100, 1_000, 10_000]) {
  const order = Array.from({ length: n }, (_, i) => `photo-${i}`);
  const writes = moveItem(order, n - 1, 0).updates.length;

  test(`n = ${n}, worst case ${writes} writes`, async ({ bench }) => {
    await bench.compare(
      bench('last -> first', () => {
        moveItem(order, n - 1, 0);
      }),
      bench('neighbour swap', () => {
        moveItem(order, n / 2, n / 2 + 1);
      }),
    );
  });
}

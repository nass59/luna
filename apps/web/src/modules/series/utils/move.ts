// Drag-to-reorder, naive version (learning track: fractional indexing comes next).
// Positions are the integers 0..n-1, so a position *is* an index. Moving one item
// shifts every item between its old and new index by one, and each of those rows
// needs a write.
//
// Time O(n): the copy and the two splices. Space O(n): the new array.
// Writes O(|to - from| + 1): n in the worst case (last photo dragged to the front).
// Fractional indexing gets that down to 1 write per move, whatever n is.
export function moveItem<T>(order: readonly T[], from: number, to: number) {
  if (!Number.isInteger(from) || !Number.isInteger(to)) {
    throw new RangeError(`Indexes must be integers (from ${from}, to ${to})`);
  }

  if (from < 0 || from >= order.length || to < 0 || to >= order.length) {
    throw new RangeError(`Index out of range (from ${from}, to ${to}, length ${order.length})`);
  }

  const next = [...order];
  // splice returns the removed elements; the bounds check above guarantees one.
  const [item] = next.splice(from, 1) as [T];
  next.splice(to, 0, item);

  // Only the slice between the two indexes moved; everything outside keeps its
  // index, so its stored position is still right.
  const lo = Math.min(from, to);
  const hi = Math.max(from, to);
  const updates = next.slice(lo, hi + 1).map((moved, i) => ({ item: moved, position: lo + i }));

  return { order: next, updates };
}

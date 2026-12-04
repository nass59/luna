import { describe, expect, it } from 'vite-plus/test';
import { moveItem } from './move';

describe('moveItem', () => {
  it('moves an item down and renumbers only the slice in between', () => {
    const { order, updates } = moveItem(['a', 'b', 'c', 'd', 'e'], 1, 3);

    expect(order).toEqual(['a', 'c', 'd', 'b', 'e']);
    expect(updates).toEqual([
      { item: 'c', position: 1 },
      { item: 'd', position: 2 },
      { item: 'b', position: 3 },
    ]);
  });

  it('moves an item up', () => {
    const { order, updates } = moveItem(['a', 'b', 'c'], 2, 0);

    expect(order).toEqual(['c', 'a', 'b']);
    expect(updates.map((u) => u.position)).toEqual([0, 1, 2]);
  });

  it('writes one row when the item stays put', () => {
    expect(moveItem(['a', 'b'], 1, 1).updates).toEqual([{ item: 'b', position: 1 }]);
  });

  it('leaves the input untouched', () => {
    const input = ['a', 'b'];
    moveItem(input, 0, 1);

    expect(input).toEqual(['a', 'b']);
  });

  // Applying the updates to the old positions must give exactly 0..n-1 in the new
  // order: the invariant the series_photos table relies on.
  it('keeps positions contiguous', () => {
    const before = Array.from({ length: 20 }, (_, i) => `p${i}`);
    const { order, updates } = moveItem(before, 17, 4);
    const position = new Map(before.map((id, i) => [id, i]));

    for (const u of updates) {
      position.set(u.item, u.position);
    }

    expect(order.map((id) => position.get(id))).toEqual(order.map((_, i) => i));
  });

  it('rejects out-of-range and fractional indexes', () => {
    expect(() => moveItem(['a'], 0, 1)).toThrow(RangeError);
    expect(() => moveItem(['a'], -1, 0)).toThrow(RangeError);
    expect(() => moveItem(['a', 'b'], 0.5, 1)).toThrow(RangeError);
  });
});

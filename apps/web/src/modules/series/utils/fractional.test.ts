import { describe, expect, it } from 'vite-plus/test';
import {
  decrementInteger,
  incrementInteger,
  integerLength,
  keyBetween,
  midpoint,
} from './fractional';

// JS `<` compares UTF-16 code units, which for ASCII is the same order as
// Postgres COLLATE "C". Every check below relies on it.
function expectBetween(k: string, a: string | null, b: string | null) {
  if (a !== null) {
    expect(a < k, `${a} < ${k}`).toBe(true);
  }

  if (b !== null) {
    expect(k < b, `${k} < ${b}`).toBe(true);
  }

  expect(/^[0-9A-Za-z]+$/.test(k), `${k} uses only base-62 digits`).toBe(true);
}

// The fraction part, from the first walkthrough: '' = bottom, null = top.
describe('midpoint (fraction part)', () => {
  // Calls midpoint, checks the result, returns it for further asserts.
  function fraction(a: string, b: string | null) {
    const k = midpoint(a, b);
    expectBetween(k, a, b);
    // Rule 1: a trailing '0' leaves no room between the key and its prefix
    // ("a" vs "a0", like 0.1 vs 0.10).
    expect(k.endsWith('0'), `${k} must not end in '0'`).toBe(false);

    return k;
  }

  // The answers worked out by hand.
  it.each([
    ['a', 'b', 'aV'],
    ['a', 'aV', 'aG'],
    ['aV', 'b', 'al'],
    ['', null, 'V'],
    ['', '1', '0V'],
    ['z', null, 'zV'],
    ['a', 'z', 'n'],
    ['aZ', 'b', 'an'],
    ['V', 'k', 'd'],
    ['ab', 'ac', 'abV'],
  ])('between "%s" and "%s" is "%s"', (a, b, expected) => {
    expect(fraction(a, b)).toBe(expected);
  });

  it('inserts at the front of the fraction range', () => {
    fraction('', 'a');
    fraction('', '01');
  });

  // Rule 2: the shortest key that fits. Every extra character is stored and
  // compared forever.
  it('uses the shortest key that fits', () => {
    expect(fraction('1', 'z')).toHaveLength(1);
    expect(fraction('a', 'bV')).toBe('b');
  });
});

describe('keyBetween', () => {
  function between(a: string | null, b: string | null) {
    const k = keyBetween(a, b);
    expectBetween(k, a, b);

    return k;
  }

  it('starts an empty list at integer zero', () => {
    expect(between(null, null)).toBe('a0');
  });

  it('appends by counting up', () => {
    expect(between('a0', null)).toBe('a1');
    expect(between('az', null)).toBe('b00');
    // A fraction doesn't matter when appending: the next integer is above it.
    expect(between('a0V', null)).toBe('a1');
  });

  it('prepends by counting down', () => {
    expect(between(null, 'a0')).toBe('Zz');
    expect(between(null, 'Z0')).toBe('Yzz');
    // The bare integer is already below a key with a fraction, and shorter.
    expect(between(null, 'a0V')).toBe('a0');
  });

  it('uses a whole integer when one fits', () => {
    expect(between('a0', 'a5')).toBe('a1');
    expect(between('a0', 'a1V')).toBe('a1');
  });

  it('goes into the fraction between adjacent integers', () => {
    expect(between('a0', 'a1')).toBe('a0V');
    expect(between('b10', 'b11')).toBe('b10V');
    expect(between('a0V', 'a1')).toBe('a0l');
  });

  it('splits the fraction when the integers are equal', () => {
    expect(between('a1', 'a1V')).toBe('a1G');
    expect(between('a1V', 'a1l')).toBe('a1d');
  });

  it('rejects malformed keys', () => {
    // "a00" = integer "a0" + fraction "0": nothing fits between it and "a0".
    expect(() => keyBetween('a0', 'a00')).toThrow();
    expect(() => keyBetween('a', null)).toThrow(); // head says 1 digit, none follows
    expect(() => keyBetween('0', null)).toThrow(); // no head letter
    expect(() => keyBetween('a0!', null)).toThrow();
    expect(() => keyBetween('', null)).toThrow();
  });

  it('rejects bounds out of order', () => {
    expect(() => keyBetween('a1', 'a0')).toThrow();
    expect(() => keyBetween('a0', 'a0')).toThrow();
  });
});

// Simulates many drags and checks the list stays sorted. The longest key is the
// amortised-analysis part: appends and prepends must stay O(log n).
describe('keyBetween, many inserts', () => {
  // Inserts at `index` in a sorted key list, using its neighbours as bounds.
  function insertAt(keys: string[], index: number) {
    const k = keyBetween(keys[index - 1] ?? null, keys[index] ?? null);
    expectBetween(k, keys[index - 1] ?? null, keys[index] ?? null);
    keys.splice(index, 0, k);
  }

  function expectSortedAndUnique(keys: string[]) {
    // Default sort = UTF-16 code unit order, the same order as `<`.
    expect(keys).toEqual([...keys].sort());
    expect(new Set(keys).size).toBe(keys.length);
  }

  const longest = (keys: string[]) => Math.max(...keys.map((k) => k.length));
  const N = 1_000;

  // Halving alone gave 200 characters here. Counting up: 1,000 < 62^2, so a head
  // plus 2 digits.
  it('appends in O(log n): 3 characters after 1,000', () => {
    const keys: string[] = [];
    for (let i = 0; i < N; i++) {
      insertAt(keys, keys.length);
    }

    expectSortedAndUnique(keys);
    expect(longest(keys)).toBe(3);
  });

  it('prepends in O(log n): 3 characters after 1,000', () => {
    const keys: string[] = [];
    for (let i = 0; i < N; i++) {
      insertAt(keys, 0);
    }

    expectSortedAndUnique(keys);
    expect(longest(keys)).toBe(3);
  });

  // 62^3 < 1,000,000 < 62^4: a head plus 4 digits. No list needed, just counting.
  it('reaches 5 characters after a million appends', () => {
    let key = 'a0';
    for (let i = 0; i < 1_000_000; i++) {
      key = incrementInteger(key);
    }

    expect(key).toHaveLength(5);
  });

  // Still O(n): every insert halves the same gap, and the integer part can't help.
  // Rare in practice (it means dragging 1,000 photos into the same slot).
  it('always between the first two keys (worst case)', () => {
    const keys: string[] = [];
    insertAt(keys, 0);
    insertAt(keys, 1);
    for (let i = 0; i < N; i++) {
      insertAt(keys, 1);
    }

    expectSortedAndUnique(keys);
    console.log(`insert at index 1, n=${N}: longest key ${longest(keys)}`);
  });

  it('at random positions', () => {
    // Seeded LCG instead of Math.random: a failure replays with the same inserts.
    let seed = 42;
    const random = () => (seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31;
    const keys: string[] = [];
    for (let i = 0; i < N; i++) {
      insertAt(keys, Math.floor(random() * (keys.length + 1)));
    }

    expectSortedAndUnique(keys);
    console.log(`random, n=${N}: longest key ${longest(keys)}`);
  });
});

describe('integer part', () => {
  it('reads the length from the head', () => {
    expect(integerLength('a')).toBe(1);
    expect(integerLength('c')).toBe(3);
    expect(integerLength('Z')).toBe(1);
    expect(integerLength('Y')).toBe(2);
    expect(() => integerLength('0')).toThrow();
  });

  // The examples from the walkthrough, in both directions.
  it.each([
    ['a0', 'a1'],
    ['a9', 'aA'],
    ['ay', 'az'],
    ['az', 'b00'], // carry: one more digit
    ['bzz', 'c000'],
    ['Zz', 'a0'], // "negative" to positive
    ['Z0', 'Z1'],
    ['Yzz', 'Z0'], // uppercase: one fewer digit
  ])('%s + 1 = %s, and back', (n, next) => {
    expect(incrementInteger(n)).toBe(next);
    expect(decrementInteger(next)).toBe(n);
    expect(n < next, `${n} < ${next}`).toBe(true);
  });

  // 10,000 steps each way: every key sorts after the previous one, across all the
  // carries (az -> b00, Z0 -> Yzz ...).
  it('stays sorted over many steps', () => {
    let up = 'a0';
    let down = 'a0';
    for (let i = 0; i < 10_000; i++) {
      const next = incrementInteger(up);
      const prev = decrementInteger(down);
      expect(up < next, `${up} < ${next}`).toBe(true);
      expect(prev < down, `${prev} < ${down}`).toBe(true);
      up = next;
      down = prev;
    }
  });
});

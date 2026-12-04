// Fractional indexing (learning track): sortable string keys, so a move writes one
// row instead of renumbering O(n) of them (compare move.ts).
// A key reads like the digits after a decimal point, in base 62: "aV" ≈ 0.aV.

// Ordered by char code, so JS string comparison and Postgres COLLATE "C" both sort
// keys the same way the digits count.
export const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

// A key = integer part + fraction part: "b10V" = integer "b10", fraction "V".
// Throws on anything that isn't a well-formed key.
function splitKey(key: string) {
  // Head + its digits; integerLength throws if the head isn't a letter.
  const length = integerLength(key.charAt(0)) + 1;
  const integer = key.slice(0, length);
  const fraction = key.slice(length);
  // Rule 1 applies to the fraction only: "a0" (integer zero) is a fine key, but a
  // fraction ending in '0' ("a0V0" = "a0V") leaves no room between it and its prefix.
  if (integer.length < length || !/^[0-9A-Za-z]+$/.test(key) || fraction.endsWith('0')) {
    throw new Error(`Invalid key: "${key}"`);
  }

  return { integer, fraction };
}

// Returns a key k with a < k < b. null means "no bound": a = null inserts at the
// start of the list, b = null at the end, both null creates the first key.
// O(L) time and space, L = key length.
export function keyBetween(a: string | null, b: string | null): string {
  const lo = a === null ? null : splitKey(a);
  const hi = b === null ? null : splitKey(b);
  if (a !== null && b !== null && a >= b) {
    throw new Error(`Keys out of order: "${a}" >= "${b}"`);
  }

  // Empty list: integer zero.
  if (!lo && !hi) {
    return 'a0';
  }

  // Prepend. If b has a fraction, its bare integer already sorts below it
  // ("a0" < "a0V"), shorter than a decrement. Otherwise count down: O(log n) growth.
  if (!lo && hi) {
    return hi.fraction ? hi.integer : decrementInteger(hi.integer);
  }

  // Append: count up, whatever a's fraction. "a0V" -> "a1".
  if (lo && !hi) {
    return incrementInteger(lo.integer);
  }

  // Both bounds (the type checker can't see that the cases above covered the rest).
  if (!lo || !hi || a === null || b === null) {
    throw new Error('unreachable');
  }

  // Same integer ("b10" vs "b10V"): only the fractions differ, and a < b means
  // a's fraction < b's. Your midpoint from the first part does the rest.
  if (lo.integer === hi.integer) {
    return lo.integer + midpoint(lo.fraction, hi.fraction);
  }

  // Different integers. A whole integer may still fit: "a0" vs "a5" -> "a1",
  // "a0" vs "a1V" -> "a1". Shorter than any fraction.
  const next = incrementInteger(lo.integer);
  if (next < b) {
    return next;
  }

  // Adjacent integers ("b10" vs "b11"): stay on a's integer and go into the
  // fraction, with no upper bound: anything after "b10" sorts below "b11".
  return lo.integer + midpoint(lo.fraction, null);
}

// The fraction part: a key strictly between two fractions, read as base-62
// decimals ('' = 0.0 at the bottom, null = 1.0 at the top). Works digit by digit:
// each case either answers or recurses one digit deeper. Inputs never end in '0'.
export function midpoint(a: string, b: string | null): string {
  // Case 0, a shared prefix ('a' vs 'aV', 'aX' vs 'aZ'): the answer must start with
  // it too, so copy it and solve the rest. A finished `a` reads as '0' digits
  // (0.a = 0.a000...), hence `?? '0'`: 'a' vs 'a01' shares the prefix 'a0'.
  // The loop always stops inside b: a < b, and b doesn't end in '0'.
  if (b !== null) {
    let n = 0;
    while ((a[n] ?? '0') === b[n]) {
      n++;
    }

    if (n > 0) {
      return b.slice(0, n) + midpoint(a.slice(n), b.slice(n));
    }
  }

  // Digit values (0..61) of the first characters.
  // An empty `a` acts as digit 0: '' is 0.0, the bottom of the range.
  // A null `b` acts as 62, one past 'z': the top of the range (like 1.0).
  const lo = a === '' ? 0 : DIGITS.indexOf(a.charAt(0));
  const hi = b === null ? DIGITS.length : DIGITS.indexOf(b.charAt(0));

  // Case 1, a gap: at least one digit fits strictly between lo and hi.
  // Take the middle one, so both sides keep room for later inserts.
  // mid > lo >= 0, so the result is never '0' (rule 1 holds by construction).
  if (hi - lo > 1) {
    return DIGITS.charAt(Math.round((lo + hi) / 2));
  }

  // Case 2, adjacent digits ('a' vs 'b'): no digit fits here.
  // Shortcut: if b goes on after its first digit ('a' vs 'bV'), that first digit
  // alone is between them ('a' < 'b' < 'bV') and is the shortest answer (rule 2).
  // It can't be '0': hi = lo + 1 >= 1.
  if (b !== null && b.length > 1) {
    return b.charAt(0);
  }

  // Otherwise keep a's digit and find room after it. Anything starting with that
  // digit is already below b, so the next position has no upper bound: null.
  // 'a' vs 'b' -> 'a' + midpoint('', null) -> 'a' + 'V' = 'aV'.
  // Recursion depth = digits added, so the key grows one digit per level.
  return DIGITS.charAt(lo) + midpoint(a.slice(1), null);
}

// --- Integer part -------------------------------------------------------------
// A key starts with a base-62 integer whose first letter (the head) says how many
// digits follow, so a longer integer always sorts after a shorter one:
//   ... Yzz  Z0 … Zz  |  a0 … az  b00 … bzz  c000 ...
//   uppercase = "negative", counts down (prepend)  |  lowercase counts up (append)
// Appends and prepends are ±1, so after n of them the key is O(log n) long, where
// halving toward the end (midpoint alone) grew it by O(n).

// Number of digits after the head: 'a' -> 1, 'b' -> 2 ... and 'Z' -> 1, 'Y' -> 2 ...
export function integerLength(head: string) {
  if (head >= 'a' && head <= 'z') {
    return head.charCodeAt(0) - 'a'.charCodeAt(0) + 1;
  }

  if (head >= 'A' && head <= 'Z') {
    return 'Z'.charCodeAt(0) - head.charCodeAt(0) + 1;
  }

  throw new Error(`Invalid key head: "${head}"`);
}

// +1, like an odometer: bump the last digit; a 'z' rolls over to '0' and carries.
// O(L) time, L = digits (at most 26).
export function incrementInteger(integer: string) {
  const head = integer.charAt(0);
  const digits = integer.slice(1).split('');
  for (let i = digits.length - 1; i >= 0; i--) {
    const d = DIGITS.indexOf(integer.charAt(i + 1)) + 1;
    if (d < DIGITS.length) {
      digits[i] = DIGITS.charAt(d);

      return head + digits.join('');
    }

    digits[i] = '0';
  }

  // Carried out of every digit: they were all 'z' and are now all '0'.
  // Zz + 1 = a0, the crossing from "negative" to positive.
  if (head === 'Z') {
    return 'a0';
  }

  // z + 26 'z's: 62^26 appends away, so in practice unreachable.
  if (head === 'z') {
    throw new Error('No key above the largest integer');
  }

  // Next head. Lowercase: one more digit (az + 1 = b00). Uppercase: one fewer
  // (Yzz + 1 = Z0), since uppercase lengths shrink toward zero.
  const next = String.fromCharCode(head.charCodeAt(0) + 1);
  if (next >= 'a') {
    digits.push('0');
  } else {
    digits.pop();
  }

  return next + digits.join('');
}

// -1, the mirror image: a '0' rolls under to 'z' and borrows.
export function decrementInteger(integer: string) {
  const head = integer.charAt(0);
  const digits = integer.slice(1).split('');
  for (let i = digits.length - 1; i >= 0; i--) {
    const d = DIGITS.indexOf(integer.charAt(i + 1)) - 1;
    if (d >= 0) {
      digits[i] = DIGITS.charAt(d);

      return head + digits.join('');
    }

    digits[i] = 'z';
  }

  // Borrowed out of every digit: they were all '0' and are now all 'z'.
  // a0 - 1 = Zz, the crossing from positive to "negative".
  if (head === 'a') {
    return 'Zz';
  }

  if (head === 'A') {
    throw new Error('No key below the smallest integer');
  }

  // Previous head. Lowercase: one fewer digit (b00 - 1 = az). Uppercase: one more
  // (Z0 - 1 = Yzz).
  const prev = String.fromCharCode(head.charCodeAt(0) - 1);
  if (prev >= 'a') {
    digits.pop();
  } else {
    digits.push('z');
  }

  return prev + digits.join('');
}

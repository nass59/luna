// Title -> slug, for a new series (CONTEXT.md: generated once, at creation).
// "Été à Paris" -> "ete-a-paris". The caller makes it unique (-2, -3 ...).

export const MAX_SLUG_LENGTH = 60;

// Letters that NFD doesn't split into base letter + accent, so stripping accents
// can't reach them: spelled out instead. Only the ones a title is likely to have.
const SPELLED_OUT: Record<string, string> = {
  œ: 'oe',
  Œ: 'oe',
  æ: 'ae',
  Æ: 'ae',
  ß: 'ss',
  ø: 'o',
  Ø: 'o',
  ł: 'l',
  Ł: 'l',
};

// O(n) in the title length: a few linear passes.
export function slugify(title: string) {
  const words = title
    .replace(/[œŒæÆßøØłŁ]/g, (c) => SPELLED_OUT[c] ?? c)
    // NFD splits "é" into "e" + a combining accent (Unicode category M), which the
    // next replace drops.
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    // Any run of other characters (spaces, punctuation, emoji, other scripts)
    // becomes one hyphen; then no hyphen at either end.
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

  // Nothing usable left (a title in Japanese, emoji only): a generic slug the
  // admin can rename on the edit page.
  return truncateAtWord(words) || 'series';
}

// Cuts to MAX_SLUG_LENGTH at the last whole word. Looks at one extra character:
// if it's a hyphen, the word before it is complete and can stay.
// A single word longer than the cap is cut mid-word (nothing better to do).
function truncateAtWord(slug: string) {
  if (slug.length <= MAX_SLUG_LENGTH) {
    return slug;
  }

  const head = slug.slice(0, MAX_SLUG_LENGTH + 1);
  const lastHyphen = head.lastIndexOf('-');

  return lastHyphen > 0 ? head.slice(0, lastHyphen) : slug.slice(0, MAX_SLUG_LENGTH);
}

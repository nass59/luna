import { describe, expect, it } from 'vite-plus/test';
import { MAX_SLUG_LENGTH, slugify } from './slug';

describe('slugify', () => {
  // The examples agreed in the slug design session.
  it.each([
    ['Été à Paris', 'ete-a-paris'],
    ['Cœur de Lyon', 'coeur-de-lyon'],
    ['Iceland, winter 2026', 'iceland-winter-2026'],
    ['"Street" — Night/Day', 'street-night-day'],
    ['Æsir', 'aesir'],
    ['Straße', 'strasse'],
    ['København', 'kobenhavn'],
    ['  Many   spaces  ', 'many-spaces'],
    ['UPPER Case', 'upper-case'],
  ])('%s -> %s', (title, slug) => {
    expect(slugify(title)).toBe(slug);
  });

  it('falls back to "series" when nothing usable is left', () => {
    expect(slugify('東京')).toBe('series');
    expect(slugify('📷')).toBe('series');
    expect(slugify('---')).toBe('series');
  });

  it('cuts long titles at a word boundary', () => {
    const slug = slugify('A very long title about a winter road trip across the north of Iceland');

    expect(slug.length).toBeLessThanOrEqual(MAX_SLUG_LENGTH);
    expect(slug).toBe('a-very-long-title-about-a-winter-road-trip-across-the-north');
  });

  it('keeps a word that ends exactly at the cap', () => {
    const exact = 'a'.repeat(MAX_SLUG_LENGTH);

    expect(slugify(`${exact} more`)).toBe(exact);
  });

  it('cuts a single over-long word mid-word', () => {
    expect(slugify('x'.repeat(100))).toBe('x'.repeat(MAX_SLUG_LENGTH));
  });

  // URL-safe: lowercase words of letters and digits joined by single hyphens.
  it('always produces a valid slug', () => {
    for (const title of ['Été à Paris', '📷', '- a -', 'x'.repeat(100), 'Night/Day 2026']) {
      expect(slugify(title)).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    }
  });
});

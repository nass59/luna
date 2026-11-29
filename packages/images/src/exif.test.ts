import { describe, expect, it } from 'vite-plus/test';
import { parseExif, toDecimalDegrees, toTakenAt } from './exif';

describe('toDecimalDegrees', () => {
  // gps.jpg fixture: Tuileries Garden, Paris.
  it('converts degrees + decimal minutes', () => {
    expect(toDecimalDegrees([48, 51.8133, 0], 'N')).toBeCloseTo(48.863555, 6);
    expect(toDecimalDegrees([2, 19.68408, 0], 'E')).toBeCloseTo(2.328068, 6);
  });

  it('makes South and West negative', () => {
    expect(toDecimalDegrees([33, 51, 54], 'S')).toBeCloseTo(-33.865, 3);
    expect(toDecimalDegrees([70, 0, 0], 'W')).toBe(-70);
  });
});

describe('toTakenAt', () => {
  // exif-reader hands back the wall clock as if it were UTC.
  const wallClock = new Date('2026-07-16T21:58:39Z');

  it('subtracts the camera offset', () => {
    expect(toTakenAt(wallClock, '+01:00')?.toISOString()).toBe('2026-07-16T20:58:39.000Z');
    expect(toTakenAt(wallClock, '-05:30')?.toISOString()).toBe('2026-07-17T03:28:39.000Z');
  });

  it('keeps the wall clock without an offset, and rejects invalid dates', () => {
    expect(toTakenAt(wallClock, undefined)).toBe(wallClock);
    expect(toTakenAt(new Date('nope'), '+01:00')).toBeNull();
    expect(toTakenAt(undefined, '+01:00')).toBeNull();
  });
});

describe('parseExif', () => {
  it('returns empty fields for missing or corrupt EXIF', () => {
    const empty = { exif: {}, takenAt: null, lat: null, lng: null };
    expect(parseExif(undefined)).toEqual(empty);
    expect(parseExif(Buffer.from('not exif'))).toEqual(empty);
  });
});

// Turns the raw EXIF block (bytes from sharp's metadata()) into the few fields the site
// uses. Framework-free so it can be unit-tested without images.
// ponytail: exif-reader walks the TIFF directories for now; writing that walker
// (IFD tree + visited set against cycles) is the A2 learning-track item.
import type { ExifSummary } from '@luna/db/schema';
import exifReader from 'exif-reader';

// Keys named exactly like the photos columns: the task spreads this object into
// savePhotoDerivatives, and Drizzle silently ignores keys that aren't columns
// (a first version called it `summary`, and EXIF was never saved).
export type ParsedExif = {
  exif: ExifSummary;
  takenAt: Date | null;
  lat: number | null;
  lng: number | null;
};

const EMPTY: ParsedExif = { exif: {}, takenAt: null, lat: null, lng: null };

// GPS is stored as [degrees, minutes, seconds] plus a hemisphere letter.
// 48° 51.8133' N -> 48 + 51.8133/60 = 48.86355. South and West are negative.
export function toDecimalDegrees(dms: readonly number[], ref: string | undefined) {
  const [d = 0, m = 0, s = 0] = dms;
  const value = d + m / 60 + s / 3600;

  return ref === 'S' || ref === 'W' ? -value : value;
}

// DateTimeOriginal is the camera's wall clock with no zone ("2026-07-16 21:58:39").
// exif-reader returns it as if it were UTC, so subtract the camera's offset
// (OffsetTimeOriginal, "+01:00") to get the real instant: 20:58:39Z.
// No offset tag (older cameras): keep the wall clock as UTC, at worst a few hours off.
export function toTakenAt(wallClock: Date | undefined, offset: string | undefined) {
  if (!wallClock || Number.isNaN(wallClock.getTime())) {
    return null;
  }

  const match = offset?.match(/^([+-])(\d{2}):(\d{2})$/);

  if (!match) {
    return wallClock;
  }

  const [, sign, hh, mm] = match;
  const minutes = (Number(hh) * 60 + Number(mm)) * (sign === '-' ? -1 : 1);

  return new Date(wallClock.getTime() - minutes * 60_000);
}

export function parseExif(raw: Buffer | undefined): ParsedExif {
  if (!raw) {
    return EMPTY;
  }

  // A corrupt EXIF block shouldn't fail the whole upload: the photo still gets
  // its derivatives, just without the EXIF panel.
  let tags: ReturnType<typeof exifReader>;
  try {
    tags = exifReader(raw);
  } catch {
    return EMPTY;
  }

  const { Image: image, Photo: photo, GPSInfo: gps } = tags;
  const hasGps = gps?.GPSLatitude && gps.GPSLongitude;

  return {
    exif: {
      make: image?.Make,
      model: image?.Model,
      lens: photo?.LensModel,
      focalLength: photo?.FocalLength,
      fNumber: photo?.FNumber,
      exposureTime: photo?.ExposureTime,
      iso: photo?.ISOSpeedRatings,
    },
    takenAt: toTakenAt(photo?.DateTimeOriginal, photo?.OffsetTimeOriginal),
    lat: hasGps ? toDecimalDegrees(gps.GPSLatitude!, gps.GPSLatitudeRef) : null,
    lng: hasGps ? toDecimalDegrees(gps.GPSLongitude!, gps.GPSLongitudeRef) : null,
  };
}

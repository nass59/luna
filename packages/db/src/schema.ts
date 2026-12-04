// Drizzle schema: the single source of truth for the database shape.
// `drizzle-kit generate` diffs this file against the last snapshot in ../drizzle
// and writes the SQL migration. Column names are camelCase here and snake_case
// in Postgres (`casing: 'snake_case'` in drizzle.config.ts), e.g. takenAt -> taken_at.
import {
  customType,
  doublePrecision,
  index,
  bigint,
  boolean,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// Branded IDs: all IDs are plain uuid strings at runtime, but TypeScript treats
// them as distinct types, so passing a PhotoId where a SiteId is expected is a
// compile error. The brand only exists in the type system (zero runtime cost).
declare const brand: unique symbol;
type Brand<T, B extends string> = T & { readonly [brand]: B };
export type SiteId = Brand<string, 'SiteId'>;
export type PhotoId = Brand<string, 'PhotoId'>;
export type SeriesId = Brand<string, 'SeriesId'>;

// The EXIF panel's fields, written by the image pipeline (@luna/images exif.ts).
// Typed here, not in @luna/images, because the DB owns the stored shape and
// @luna/images already depends on @luna/db (the reverse import would be a cycle).
// Every field is optional: phones, scanners and edited exports drop different tags.
// `| undefined` because exactOptionalPropertyTypes otherwise forbids `make: undefined`;
// JSON.stringify drops those keys, so they're never stored.
export type ExifSummary = {
  make?: string | undefined;
  model?: string | undefined;
  lens?: string | undefined;
  focalLength?: number | undefined; // mm
  fNumber?: number | undefined; // f/2.8 -> 2.8
  exposureTime?: number | undefined; // seconds: 1/250 s -> 0.004
  iso?: number | undefined;
};

// Postgres enums: the DB rejects any value outside the list, and Drizzle infers
// the matching TS union ('light' | 'dark' | 'auto'). Adding a value later is a
// cheap migration; removing one is not, so they only grow.
export const themeEnum = pgEnum('theme', ['light', 'dark', 'auto']);
// Upload lifecycle (SPEC: upload and admin flows).
export const photoStatusEnum = pgEnum('photo_status', [
  'uploading',
  'processing',
  'ready',
  'failed',
]);
export const imageFormatEnum = pgEnum('image_format', ['avif', 'webp']);
export const seriesLayoutEnum = pgEnum('series_layout', [
  'masonry',
  'justified',
  'slideshow',
  'horizontal',
  'story',
]);

// Shared columns, spread into tables with `...timestamps`.
// `$onUpdate` runs in Drizzle (app side) on every update query, not as a DB trigger,
// so a raw SQL UPDATE won't touch updated_at.
const timestamps = {
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

// The tenant column every table carries (CLAUDE.md rule). A function, not a
// constant, because each table needs its own column builder instance.
// Deleting a site cascades to all of its rows.
const siteId = () =>
  uuid()
    .$type<SiteId>()
    .notNull()
    .references(() => sites.id, { onDelete: 'cascade' });

// One row per site. Phase A has exactly one; Phase B adds one per tenant.
export const sites = pgTable('sites', {
  // defaultRandom() = Postgres gen_random_uuid(), so the DB generates IDs.
  id: uuid().$type<SiteId>().primaryKey().defaultRandom(),
  slug: text().notNull().unique(),
  // Nullable + unique: many sites may have no domain (Postgres allows multiple NULLs).
  customDomain: text().unique(),
  theme: themeEnum().notNull().default('auto'),
  settings: jsonb().$type<Record<string, unknown>>().notNull().default({}),
  ...timestamps,
});

export const photos = pgTable(
  'photos',
  {
    id: uuid().$type<PhotoId>().primaryKey().defaultRandom(),
    siteId: siteId(),
    // Metadata is nullable: the row is created at upload time, before the
    // pipeline reads dimensions/EXIF and before I write a caption or alt text.
    title: text(),
    caption: text(),
    alt: text(),
    width: integer(),
    height: integer(),
    blurhash: text(),
    status: photoStatusEnum().notNull().default('uploading'),
    takenAt: timestamp({ withTimezone: true }),
    // $type only changes the TS type; the column stays jsonb, so no migration.
    exif: jsonb().$type<ExifSummary>(),
    // GPS lives only here (for the map); it is stripped from every public file.
    lat: doublePrecision(),
    lng: doublePrecision(),
    locationName: text(),
    // R2 key of the original in the private bucket. Never exposed publicly.
    originalKey: text().notNull(),
    // Focal point as 0..1 fractions of width/height
    focalX: real(),
    focalY: real(),
    ...timestamps,
  },
  // Serves "this site's photos, newest first" (the /photos stream).
  (t) => [index().on(t.siteId, t.takenAt)],
);

// One row per generated file: 2 formats x 4 public widths (+ the private 3200).
export const photoVariants = pgTable(
  'photo_variants',
  {
    siteId: siteId(),
    photoId: uuid()
      .$type<PhotoId>()
      .notNull()
      .references(() => photos.id, { onDelete: 'cascade' }),
    format: imageFormatEnum().notNull(),
    width: integer().notNull(),
    // Content-hashed R2 key in the public bucket (immutable, cached for a year).
    key: text().notNull(),
    bytes: integer().notNull(),
  },
  // Composite primary key: at most one file per photo/format/width. A re-run of
  // the pipeline upserts on this key instead of piling up duplicates.
  (t) => [primaryKey({ columns: [t.photoId, t.format, t.width] })],
);

export const series = pgTable(
  'series',
  {
    id: uuid().$type<SeriesId>().primaryKey().defaultRandom(),
    siteId: siteId(),
    slug: text().notNull(),
    title: text().notNull(),
    description: text(),
    // Deleting the cover photo keeps the series and just clears its cover.
    coverPhotoId: uuid()
      .$type<PhotoId>()
      .references(() => photos.id, { onDelete: 'set null' }),
    layout: seriesLayoutEnum().notNull().default('masonry'),
    // NULL = draft; a timestamp = published.
    publishedAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  // Slugs are unique per site, not globally (two tenants can both have /series/iceland).
  // This index also serves the /series/[slug] lookup.
  (t) => [uniqueIndex().on(t.siteId, t.slug)],
);

// Text compared byte by byte (COLLATE "C"), the order fractional keys are built for:
// '0' < '9' < 'A' < 'Z' < 'a' < 'z', same as JS `<`. The database's default
// collation (e.g. en_US) can ignore case on a first pass, so "Zz" and "a0" could swap.
// Set on the column, so every ORDER BY and the index use it without saying so.
// Drizzle has no collation option for text, hence a custom type.
const fractionalKey = customType<{ data: string }>({
  dataType: () => 'text COLLATE "C"',
});

// Join table: which photos are in which series, and in what order.
// A photo can belong to many series; deleting either side removes the link.
export const seriesPhotos = pgTable(
  'series_photos',
  {
    siteId: siteId(),
    seriesId: uuid()
      .$type<SeriesId>()
      .notNull()
      .references(() => series.id, { onDelete: 'cascade' }),
    photoId: uuid()
      .$type<PhotoId>()
      .notNull()
      .references(() => photos.id, { onDelete: 'cascade' }),
    // The naive "renumber on move" order (0..n-1). Superseded by `rank`.
    // ponytail: expand-then-contract. Nullable now, so new rows can skip it; dropped
    // with its index once the code that reads it is gone (next release).
    position: integer(),
    // Fractional index key (apps/web/src/modules/series/utils/fractional.ts): a move
    // writes this one row. Nullable only while `position` rows are being backfilled;
    // NOT NULL in the contract step.
    rank: fractionalKey(),
  },
  (t) => [
    // A photo appears at most once per series.
    primaryKey({ columns: [t.seriesId, t.photoId] }),
    // Serves the old ORDER BY position. Dropped in the contract step.
    index().on(t.seriesId, t.position),
    // Serves "photos of this series in order" (ORDER BY rank). Unique: two photos
    // with the same key would have no defined order, so a duplicate (two appends
    // racing to the same next key) fails loudly instead.
    uniqueIndex().on(t.seriesId, t.rank),
  ],
);

// --- Auth (Better Auth) -------------------------------------------------------
// Generated with the Better Auth CLI (`generate`, passkey plugin, usePlural), then
// restyled: casing comes from drizzle.config.ts and timestamps carry a time zone.
// The field names must stay as generated: the adapter maps Better Auth's model
// fields to these TS keys.
// No site_id here, the one exception to the CLAUDE.md rule: a person is not owned
// by a site. Phase B adds `members` (user x site x role, SPEC data model), which
// carries the site_id. ponytail: no members table in Phase A, one site, one user.
// Text ids (Better Auth generates them), not uuid: nothing of ours references them yet.

export const users = pgTable('users', {
  id: text().primaryKey(),
  name: text().notNull(),
  email: text().notNull().unique(),
  emailVerified: boolean().notNull().default(false),
  image: text(),
  // Set by the twoFactor plugin once the first TOTP code is verified, not at enable.
  twoFactorEnabled: boolean().default(false),
  ...timestamps,
});

export const sessions = pgTable(
  'sessions',
  {
    id: text().primaryKey(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    // The value in the (signed) session cookie; looked up on every admin request.
    token: text().notNull().unique(),
    ipAddress: text(),
    userAgent: text(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    ...timestamps,
  },
  (t) => [index().on(t.userId)],
);

// One row per way of signing in. Email + password = providerId 'credential',
// with the password hash (scrypt) in `password`. The OAuth columns stay empty.
export const accounts = pgTable(
  'accounts',
  {
    id: text().primaryKey(),
    accountId: text().notNull(),
    providerId: text().notNull(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: timestamp({ withTimezone: true }),
    refreshTokenExpiresAt: timestamp({ withTimezone: true }),
    scope: text(),
    password: text(),
    ...timestamps,
  },
  (t) => [index().on(t.userId)],
);

// Short-lived tokens (email verification, password reset, passkey challenges).
export const verifications = pgTable(
  'verifications',
  {
    id: text().primaryKey(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    ...timestamps,
  },
  (t) => [index().on(t.identifier)],
);

// One row per registered passkey. Only the public key is stored: the private key
// never leaves the device (or the password manager that syncs it).
export const passkeys = pgTable(
  'passkeys',
  {
    id: text().primaryKey(),
    name: text(),
    publicKey: text().notNull(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    credentialID: text().notNull(),
    // Signature counter: a value that goes backwards hints at a cloned authenticator.
    counter: integer().notNull(),
    deviceType: text().notNull(),
    backedUp: boolean().notNull(),
    transports: text(),
    createdAt: timestamp({ withTimezone: true }),
    aaguid: text(),
  },
  (t) => [index().on(t.userId), index().on(t.credentialID)],
);

// TOTP second factor for password sign-in (passkey sign-in doesn't need it: a
// passkey is already two factors, the device plus its unlock). One row per user.
// `secret` and `backupCodes` are stored encrypted with BETTER_AUTH_SECRET.
export const twoFactors = pgTable(
  'two_factors',
  {
    id: text().primaryKey(),
    secret: text().notNull(),
    backupCodes: text().notNull(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    verified: boolean().default(true),
    // Account lockout: 10 wrong codes in a row lock second-factor sign-in for a while,
    // across sessions, so rotating IPs doesn't get around the rate limit.
    failedVerificationCount: integer().default(0),
    lockedUntil: timestamp({ withTimezone: true }),
  },
  (t) => [index().on(t.secret), index().on(t.userId)],
);

// Sign-in rate limiting (SPEC security). In Postgres rather than in memory: each
// Vercel instance has its own memory, so an in-memory counter resets per instance.
export const rateLimits = pgTable('rate_limits', {
  id: text().primaryKey(),
  // "<ip>|<path>"
  key: text().notNull().unique(),
  count: integer().notNull(),
  // Epoch milliseconds (Better Auth's format), hence bigint and not a timestamp.
  lastRequest: bigint({ mode: 'number' }).notNull(),
});

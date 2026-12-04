-- Expand step of position -> rank (fractional indexing). Backward compatible: the
-- previous release still reads and writes `position`, which stays. The contract
-- migration (next release) sets rank NOT NULL and drops position and its index.
ALTER TABLE "series_photos" ALTER COLUMN "position" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "series_photos" ADD COLUMN "rank" text COLLATE "C";--> statement-breakpoint
-- Backfill: give existing rows the keys that appending them one by one would have
-- produced (keyBetween(last, null) = incrementInteger): a0 ... az, then b00 ... bzz.
-- That covers 62 + 62^2 = 3,906 photos per series; refuse rather than write wrong
-- keys past that.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "series_photos" GROUP BY "series_id" HAVING count(*) > 3906) THEN
    RAISE EXCEPTION 'A series has more than 3,906 photos: extend the rank backfill';
  END IF;
END $$;--> statement-breakpoint
-- row_number(), not position: robust to gaps or ties left by the naive version.
-- photo_id breaks ties the same way the old ORDER BY did.
WITH "ordered" AS (
  SELECT
    "series_id",
    "photo_id",
    (row_number() OVER (PARTITION BY "series_id" ORDER BY "position", "photo_id") - 1)::int AS "k"
  FROM "series_photos"
)
UPDATE "series_photos" AS "sp"
SET "rank" = CASE
  WHEN "o"."k" < 62
    THEN 'a' || substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', "o"."k" + 1, 1)
  -- int / int is integer division in Postgres.
  ELSE 'b'
    || substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', ("o"."k" - 62) / 62 + 1, 1)
    || substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', ("o"."k" - 62) % 62 + 1, 1)
END
FROM "ordered" AS "o"
WHERE "sp"."series_id" = "o"."series_id" AND "sp"."photo_id" = "o"."photo_id";--> statement-breakpoint
CREATE UNIQUE INDEX "series_photos_series_id_rank_index" ON "series_photos" USING btree ("series_id","rank");

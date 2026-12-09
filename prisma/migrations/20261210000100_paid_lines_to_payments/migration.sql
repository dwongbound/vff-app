-- Running balances (Dylan, 2026-12-09). Its own migration because a new enum
-- value can't be used in the transaction that adds it.
--
-- Every standing member line marked paid becomes part of ONE payment line per
-- member per moment it was marked (a "Mark all paid" is one payment), dated
-- that moment in club time. Then the member lines' paid marks are cleared.
-- Balances are unchanged: a member's running balance (every standing line,
-- payments included) equals what they owed before (the unpaid lines), and the
-- club's worth (club lines minus payments) equals what it was (club lines plus
-- paid member lines).
INSERT INTO "charges" ("id", "memberId", "kind", "amountCents", "description", "period", "incurredOn", "createdById", "createdAt", "updatedAt")
SELECT
  'cpay' || substr(md5(g."memberId" || g."paidAt"::text), 1, 21),
  g."memberId",
  'PAYMENT',
  -g.total,
  CASE WHEN g.total >= 0 THEN 'Payment received' ELSE 'Paid out' END,
  to_char((g."paidAt" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Los_Angeles', 'YYYY-MM'),
  g."paidAt",
  g."paidById",
  now(),
  now()
FROM (
  SELECT "memberId", "paidAt", max("paidById") AS "paidById", sum("amountCents") AS total
  FROM "charges"
  WHERE "memberId" IS NOT NULL AND "paidAt" IS NOT NULL AND "voided" = false AND "deletedAt" IS NULL
  GROUP BY "memberId", "paidAt"
) g
WHERE g.total <> 0;

UPDATE "charges" SET "paidAt" = NULL, "paidById" = NULL
WHERE "memberId" IS NOT NULL AND "kind" <> 'PAYMENT';

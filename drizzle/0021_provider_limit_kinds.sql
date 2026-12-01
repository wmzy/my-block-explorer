-- Provider ceilings become per-(chain, kind): 'getLogs' is shared by event
-- indexing and the two window scans, 'balanceScan' by address deep scans.
-- The legacy per-chain table is backfilled as 'getLogs' and dropped.
CREATE TABLE IF NOT EXISTS "provider_limits_by_kind" (
  "chain_id" integer NOT NULL,
  "kind" varchar NOT NULL,
  "max_span" "BIGNUM" NOT NULL,
  "updated_at" "TIMESTAMP_MS" DEFAULT now(),
  PRIMARY KEY ("chain_id", "kind")
);

INSERT INTO "provider_limits_by_kind" ("chain_id", "kind", "max_span", "updated_at")
SELECT "chain_id", 'getLogs', "max_log_span", "updated_at"
FROM "provider_limits"
WHERE NOT EXISTS (
  SELECT 1 FROM "provider_limits_by_kind" existing
  WHERE existing."chain_id" = "provider_limits"."chain_id"
    AND existing."kind" = 'getLogs'
);

DROP TABLE "provider_limits";

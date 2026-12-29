\set ON_ERROR_STOP on
\timing on

-- Safety guard: never run against the application database.
DO $$
BEGIN
  IF current_database() <> 'vilasat_benchmark' THEN
    RAISE EXCEPTION 'Unsafe database: %. Expected vilasat_benchmark.', current_database();
  END IF;
END $$;

DROP INDEX IF EXISTS benchmark_calls_org_counsellor_created_idx;
BEGIN;

-- Fixed synthetic organization ID. Re-running removes only this benchmark data.
DELETE FROM organizations
WHERE id = '00000000-0000-4000-8000-000000000001';

INSERT INTO organizations (id, name, kind, city, status)
VALUES (
  '00000000-0000-4000-8000-000000000001',
  'Synthetic Performance Benchmark',
  'College',
  'Benchmark City',
  'active'
);

INSERT INTO users (
  id, organization_id, full_name, email, password_hash, role, active
)
SELECT
  ('10000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
  '00000000-0000-4000-8000-000000000001'::uuid,
  'Benchmark Counsellor ' || n,
  'benchmark-counsellor-' || n || '@example.invalid',
  'not-a-real-password-hash',
  'counselor',
  true
FROM generate_series(1, 50) AS n;

INSERT INTO colleges (id, organization_id, name, city, state)
VALUES (
  '20000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  'Synthetic Benchmark College',
  'Benchmark City',
  'Andhra Pradesh'
);

INSERT INTO campaigns (
  id, organization_id, college_id, name, status
)
SELECT
  ('30000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
  '00000000-0000-4000-8000-000000000001'::uuid,
  '20000000-0000-4000-8000-000000000001'::uuid,
  'Benchmark Campaign ' || n,
  'active'
FROM generate_series(1, 5) AS n;

-- 225,000 synthetic call rows: 50 counsellors, 5 campaigns, 30 days.
INSERT INTO voice_call_attempts (
  organization_id,
  lead_id,
  provider_attempt_id,
  campaign_id,
  outcome,
  duration_seconds,
  language,
  started_at,
  ended_at,
  created_at,
  counsellor_id,
  campaign_uuid,
  provider,
  direction
)
SELECT
  '00000000-0000-4000-8000-000000000001'::uuid,
  'synthetic-lead-' || n,
  'benchmark-attempt-' || n,
  'benchmark-campaign-' || (((n - 1) % 5) + 1),
  CASE WHEN n % 4 = 0 THEN 'not_answered' ELSE 'connected' END,
  CASE WHEN n % 4 = 0 THEN 0 ELSE 30 + (n % 240) END,
  'en',
  ts,
  ts + make_interval(secs => CASE WHEN n % 4 = 0 THEN 0 ELSE 30 + (n % 240) END),
  ts,
  ('10000000-0000-4000-8000-' ||
    lpad((((n - 1) % 50) + 1)::text, 12, '0'))::uuid,
  ('30000000-0000-4000-8000-' ||
    lpad((((n - 1) % 5) + 1)::text, 12, '0'))::uuid,
  'mock',
  'outbound'
FROM generate_series(1, 225000) AS n
CROSS JOIN LATERAL (
  SELECT
    date_trunc('day', now() AT TIME ZONE 'UTC')
    - interval '29 days'
    + (((n - 1) % 30) * interval '1 day')
    + (((n - 1) % 86400) * interval '1 second')
    AS ts
) AS generated;

COMMIT;

ANALYZE voice_call_attempts;

\echo
\echo '=== DATASET CHECK ==='
SELECT
  count(*) AS call_rows,
  count(DISTINCT counsellor_id) AS counsellors,
  count(DISTINCT campaign_id) AS campaigns,
  count(DISTINCT date_trunc('day', created_at)) AS active_days
FROM voice_call_attempts
WHERE organization_id = '00000000-0000-4000-8000-000000000001';

\echo
\echo '=== BASELINE: ALL COUNSELLORS ==='
EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
SELECT count(*)::int AS calls,
       count(*) FILTER (
         WHERE NOT (lower(COALESCE(c.outcome, '')) =
           ANY(ARRAY['not_answered', 'busy', 'failed']::text[]))
       )::int AS connected
FROM voice_call_attempts c
WHERE c.organization_id = '00000000-0000-4000-8000-000000000001'
  AND c.created_at >= now() - interval '30 days'
  AND c.created_at < now() + interval '1 day'
  AND (NULL::uuid IS NULL OR c.counsellor_id = NULL::uuid)
  AND (NULL::text IS NULL OR c.campaign_id = NULL::text);

\echo
\echo '=== BASELINE: ONE COUNSELLOR ==='
EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
SELECT count(*)::int AS calls
FROM voice_call_attempts c
WHERE c.organization_id = '00000000-0000-4000-8000-000000000001'
  AND c.created_at >= now() - interval '30 days'
  AND c.created_at < now() + interval '1 day'
  AND c.counsellor_id = '10000000-0000-4000-8000-000000000001'::uuid;

\echo
\echo '=== BASELINE: CAMPAIGN FILTER ==='
EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
SELECT count(*)::int AS calls
FROM voice_call_attempts c
WHERE c.organization_id = '00000000-0000-4000-8000-000000000001'
  AND c.created_at >= now() - interval '30 days'
  AND c.created_at < now() + interval '1 day'
  AND (NULL::uuid IS NULL OR c.counsellor_id = NULL::uuid)
  AND c.campaign_id = 'benchmark-campaign-1';

\echo
\echo '=== ADD CANDIDATE INDEX ==='
CREATE INDEX IF NOT EXISTS benchmark_calls_org_counsellor_created_idx
ON voice_call_attempts (organization_id, counsellor_id, created_at)
INCLUDE (ended_at, duration_seconds, campaign_id);

ANALYZE voice_call_attempts;

\echo
\echo '=== AFTER INDEX: ALL COUNSELLORS ==='
EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
SELECT count(*)::int AS calls,
       count(*) FILTER (
         WHERE NOT (lower(COALESCE(c.outcome, '')) =
           ANY(ARRAY['not_answered', 'busy', 'failed']::text[]))
       )::int AS connected
FROM voice_call_attempts c
WHERE c.organization_id = '00000000-0000-4000-8000-000000000001'
  AND c.created_at >= now() - interval '30 days'
  AND c.created_at < now() + interval '1 day'
  AND (NULL::uuid IS NULL OR c.counsellor_id = NULL::uuid)
  AND (NULL::text IS NULL OR c.campaign_id = NULL::text);

\echo
\echo '=== AFTER INDEX: ONE COUNSELLOR ==='
EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
SELECT count(*)::int AS calls
FROM voice_call_attempts c
WHERE c.organization_id = '00000000-0000-4000-8000-000000000001'
  AND c.created_at >= now() - interval '30 days'
  AND c.created_at < now() + interval '1 day'
  AND c.counsellor_id = '10000000-0000-4000-8000-000000000001'::uuid;

\echo
\echo '=== AFTER INDEX: CAMPAIGN FILTER ==='
EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
SELECT count(*)::int AS calls
FROM voice_call_attempts c
WHERE c.organization_id = '00000000-0000-4000-8000-000000000001'
  AND c.created_at >= now() - interval '30 days'
  AND c.created_at < now() + interval '1 day'
  AND (NULL::uuid IS NULL OR c.counsellor_id = NULL::uuid)
  AND c.campaign_id = 'benchmark-campaign-1';

\echo
\echo '=== BENCHMARK INDEX ==='
SELECT indexname, indexdef
FROM pg_indexes
WHERE tablename = 'voice_call_attempts'
  AND indexname = 'benchmark_calls_org_counsellor_created_idx';

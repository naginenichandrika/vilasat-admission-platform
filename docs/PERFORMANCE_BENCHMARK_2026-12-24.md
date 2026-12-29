# Performance Benchmark — 24 December 2026

## Environment
- Database: vilasat_benchmark (isolated PostgreSQL database)
- Schema: project migrations 001–007
- Dataset: 225,000 synthetic voice_call_attempts rows
- Counsellors: 50
- Campaigns: 5
- Active days: 30
- Data: synthetic only; no production records used

## Index tested
CREATE INDEX benchmark_calls_org_counsellor_created_idx
ON voice_call_attempts (organization_id, counsellor_id, created_at)
INCLUDE (ended_at, duration_seconds, campaign_id);

## Results

| Query | Before (ms) | After (ms) | Observation |
|---|---:|---:|---|
| All counsellors | 68.965 | 79.380 | 15.1% slower |
| One counsellor | 21.452 | 4.459 | 79.2% faster |
| Campaign filter | 27.527 | 21.548 | 21.7% faster; index not selected |

## Query plan observations
- Baseline queries used parallel sequential scans.
- The single-counsellor query used the new index-only scan after index creation.
- The all-counsellor query continued to use a parallel sequential scan.
- The campaign-filter query also continued to use a parallel sequential scan.
- The candidate index is most beneficial for queries filtering by organization,
  counsellor, and date range.

## Conclusions
The tested index materially improves the selective single-counsellor query.
It does not improve the all-counsellor query in this test, and the campaign
query improvement cannot be attributed to the index because PostgreSQL did
not select it.

Do not apply this benchmark-only index to production based on this test alone.
A separate campaign-leading index experiment and repeated/concurrent tests
are needed before making a production indexing decision.

## Limitations
- Synthetic database-level test, not full HTTP/API performance.
- Each EXPLAIN ANALYZE query was run once.
- No sustained concurrent load test was performed.
- Results depend on this PostgreSQL instance, cache state, and query plan.
- The benchmark index exists only in vilasat_benchmark.

## Reproduction
From the repository root:

sudo -u postgres psql -X -P pager=off -d vilasat_benchmark \
  -f scripts/benchmark-performance.sql

The SQL script checks the current database name before changing data.
It recreates only its synthetic organization and benchmark records.

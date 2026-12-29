-- 007_feature_completion.sql
-- Completes the operational gaps found in the December 2026 feature audit:
--   * campaign-wise interest and placements / college calling numbers
--   * recordings, transcript processing and summary review metadata
--   * daily reports, notifications, imports, auto-reassignment and CRM sync
-- All additions are tenant-scoped and additive; existing data keeps working.

-- ---------- colleges: placements, hostel notes and per-college caller ID ----------
ALTER TABLE colleges
  ADD COLUMN IF NOT EXISTS caller_identity text,
  ADD COLUMN IF NOT EXISTS placements jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS hostel_details text;

-- Record the approved caller ID used for each outbound call attempt so call
-- history shows which college number was presented.
ALTER TABLE voice_call_attempts
  ADD COLUMN IF NOT EXISTS caller_identity text;

-- ---------- campaign-wise interest tracking ----------
ALTER TABLE campaign_students
  ADD COLUMN IF NOT EXISTS interest_level text NOT NULL DEFAULT 'unknown'
    CHECK (interest_level IN ('unknown', 'low', 'medium', 'high')),
  ADD COLUMN IF NOT EXISTS interest_status text NOT NULL DEFAULT 'unknown'
    CHECK (interest_status IN ('unknown', 'interested', 'not_interested', 'callback_requested')),
  ADD COLUMN IF NOT EXISTS interest_notes text,
  ADD COLUMN IF NOT EXISTS interest_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS interest_updated_by uuid REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS campaign_students_interest_idx
  ON campaign_students (campaign_id, interest_status, interest_level);

-- Lead interactions can be linked to the campaign whose interest they changed.
ALTER TABLE lead_interactions
  ADD COLUMN IF NOT EXISTS campaign_id uuid REFERENCES campaigns(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS lead_interactions_campaign_idx
  ON lead_interactions (organization_id, campaign_id, occurred_at DESC);

-- ---------- organization automation settings ----------
ALTER TABLE organization_settings
  ADD COLUMN IF NOT EXISTS interested_whatsapp_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS interested_whatsapp_template_id uuid
    REFERENCES whatsapp_message_templates(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS auto_reassignment_mode text NOT NULL DEFAULT 'off'
    CHECK (auto_reassignment_mode IN ('off', 'approval_required', 'automatic')),
  ADD COLUMN IF NOT EXISTS auto_reassignment_after_followups integer NOT NULL DEFAULT 2
    CHECK (auto_reassignment_after_followups BETWEEN 1 AND 10),
  ADD COLUMN IF NOT EXISTS daily_report_enabled boolean NOT NULL DEFAULT true;

-- ---------- call recordings ----------
CREATE TABLE IF NOT EXISTS call_recordings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  student_id uuid REFERENCES students(id) ON DELETE SET NULL,
  call_attempt_id uuid REFERENCES voice_call_attempts(id) ON DELETE SET NULL,
  provider text NOT NULL DEFAULT 'mock',
  storage_provider text NOT NULL DEFAULT 'mock',
  storage_key text,
  url text,
  mime_type text,
  size_bytes bigint CHECK (size_bytes IS NULL OR size_bytes >= 0),
  duration_seconds integer CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  status text NOT NULL DEFAULT 'available'
    CHECK (status IN ('pending', 'available', 'failed', 'deleted')),
  source text NOT NULL DEFAULT 'manual'
    CHECK (source IN ('telephony_webhook', 'manual', 'storage_upload')),
  transcript_id uuid REFERENCES call_transcripts(id) ON DELETE SET NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS call_recordings_student_idx
  ON call_recordings (organization_id, student_id, created_at DESC);
CREATE INDEX IF NOT EXISTS call_recordings_attempt_idx
  ON call_recordings (call_attempt_id);

ALTER TABLE call_transcripts
  ADD COLUMN IF NOT EXISTS recording_id uuid REFERENCES call_recordings(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS error text,
  ADD COLUMN IF NOT EXISTS call_attempt_id_ref uuid REFERENCES voice_call_attempts(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS call_transcripts_recording_idx ON call_transcripts (recording_id);

ALTER TABLE call_summaries
  ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS edit_count integer NOT NULL DEFAULT 0 CHECK (edit_count >= 0),
  ADD COLUMN IF NOT EXISTS review_note text;

CREATE INDEX IF NOT EXISTS call_summaries_review_idx
  ON call_summaries (organization_id, review_status, created_at DESC);

-- ---------- auto-reassignment workflow ----------
CREATE TABLE IF NOT EXISTS reassignment_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  from_counsellor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  to_counsellor_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'applied', 'cancelled')),
  trigger_reason text NOT NULL,
  selection_reason text,
  follow_up_count integer NOT NULL DEFAULT 0 CHECK (follow_up_count >= 0),
  requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_at timestamptz,
  decision_note text,
  applied_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS reassignment_requests_one_pending
  ON reassignment_requests (student_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS reassignment_requests_org_idx
  ON reassignment_requests (organization_id, status, created_at DESC);

-- ---------- server-side student imports ----------
CREATE TABLE IF NOT EXISTS student_import_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  file_name text,
  format text NOT NULL CHECK (format IN ('csv', 'xlsx')),
  total_rows integer NOT NULL DEFAULT 0,
  created_rows integer NOT NULL DEFAULT 0,
  duplicate_rows integer NOT NULL DEFAULT 0,
  error_rows integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'processing'
    CHECK (status IN ('processing', 'completed', 'failed')),
  result jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS student_import_jobs_org_idx
  ON student_import_jobs (organization_id, created_at DESC);

-- ---------- daily reports ----------
CREATE TABLE IF NOT EXISTS daily_performance_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  report_date date NOT NULL,
  metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
  generated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, report_date)
);
CREATE INDEX IF NOT EXISTS daily_performance_reports_org_idx
  ON daily_performance_reports (organization_id, report_date DESC);

ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications
  ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('hourly_report', 'daily_report', 'follow_up_due', 'assignment', 'system', 'integration'));

-- ---------- CRM sync queue ----------
CREATE TABLE IF NOT EXISTS crm_sync_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  integration_id uuid NOT NULL REFERENCES external_integrations(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'success', 'failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  external_record_id text,
  response jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (integration_id, student_id)
);
CREATE INDEX IF NOT EXISTS crm_sync_jobs_due_idx
  ON crm_sync_jobs (status, next_attempt_at);
CREATE INDEX IF NOT EXISTS crm_sync_jobs_org_idx
  ON crm_sync_jobs (organization_id, created_at DESC);

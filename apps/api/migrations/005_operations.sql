-- 005_operations.sql
-- Normalized admission-operations schema. The existing JSONB `workspaces`
-- table is intentionally kept for flexible UI state; operational records live
-- here with foreign keys, tenant isolation and indexes.

-- ---------- roles ----------
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users
  ADD CONSTRAINT users_role_check
  CHECK (role IN ('owner', 'admin', 'admission_manager', 'counselor', 'platform_admin'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS languages text[] NOT NULL DEFAULT '{}';

-- ---------- organization settings ----------
CREATE TABLE organization_settings (
  organization_id uuid PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  working_days smallint[] NOT NULL DEFAULT '{1,2,3,4,5,6}',
  workday_start time NOT NULL DEFAULT '09:00',
  workday_end time NOT NULL DEFAULT '17:00',
  break_start time,
  break_end time,
  outside_hours_policy text NOT NULL DEFAULT 'restricted'
    CHECK (outside_hours_policy IN ('full_access', 'read_only', 'restricted')),
  report_interval_minutes integer NOT NULL DEFAULT 60 CHECK (report_interval_minutes BETWEEN 15 AND 1440),
  auto_assignment_mode text NOT NULL DEFAULT 'manual'
    CHECK (auto_assignment_mode IN ('manual', 'automatic')),
  max_call_attempts integer NOT NULL DEFAULT 3 CHECK (max_call_attempts BETWEEN 1 AND 10),
  retry_intervals_minutes integer[] NOT NULL DEFAULT '{60,240,1440}',
  calling_window_start time NOT NULL DEFAULT '09:00',
  calling_window_end time NOT NULL DEFAULT '20:00',
  leaderboard_visibility text NOT NULL DEFAULT 'admins'
    CHECK (leaderboard_visibility IN ('admins', 'all')),
  scoring_weights jsonb NOT NULL DEFAULT '{
    "connectedCall": 20,
    "qualifiedInterest": 25,
    "followUpCompleted": 15,
    "appointment": 15,
    "admission": 20,
    "dataAccuracy": 5
  }'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO organization_settings (organization_id)
SELECT id FROM organizations
ON CONFLICT (organization_id) DO NOTHING;

-- ---------- colleges ----------
CREATE TABLE colleges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  short_name text,
  logo_url text,
  website text,
  address text,
  city text,
  state text,
  contact_email text,
  contact_phone text,
  description text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX colleges_org_name_unique ON colleges (organization_id, lower(name));
CREATE INDEX colleges_org_status_idx ON colleges (organization_id, status);

CREATE TABLE college_courses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  college_id uuid NOT NULL REFERENCES colleges(id) ON DELETE CASCADE,
  name text NOT NULL,
  specialization text,
  degree_level text,
  duration_years numeric(3, 1),
  eligibility text,
  entrance_exam text,
  admission_process text,
  tuition_fee_paise bigint CHECK (tuition_fee_paise IS NULL OR tuition_fee_paise >= 0),
  hostel_fee_paise bigint CHECK (hostel_fee_paise IS NULL OR hostel_fee_paise >= 0),
  transport_fee_paise bigint CHECK (transport_fee_paise IS NULL OR transport_fee_paise >= 0),
  other_fee_paise bigint CHECK (other_fee_paise IS NULL OR other_fee_paise >= 0),
  scholarship_details text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX college_courses_unique
  ON college_courses (college_id, lower(name), lower(COALESCE(specialization, '')));
CREATE INDEX college_courses_college_idx ON college_courses (college_id, status);

-- ---------- students ----------
CREATE TABLE students (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  phone text NOT NULL,
  normalized_phone text GENERATED ALWAYS AS (right(regexp_replace(phone, '[^0-9]', '', 'g'), 10)) STORED,
  email text,
  parent_name text,
  parent_phone text,
  city text,
  location text,
  qualification text,
  intermediate_group text,
  preferred_course text,
  preferred_specialization text,
  preferred_language text,
  interests text,
  admission_year integer,
  source text NOT NULL DEFAULT 'manual',
  status text NOT NULL DEFAULT 'New'
    CHECK (status IN ('New', 'Eligible', 'Contacted', 'Interested', 'Callback requested', 'Not interested', 'Opted out', 'Unresolved', 'Admitted')),
  follow_up_status text NOT NULL DEFAULT 'none'
    CHECK (follow_up_status IN ('none', 'scheduled', 'pending', 'completed', 'missed')),
  consent boolean NOT NULL DEFAULT false,
  consent_source text,
  consent_recorded_at timestamptz,
  communication_preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
  assigned_counselor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  priority integer NOT NULL DEFAULT 0,
  rejection_reason text CHECK (rejection_reason IN (
    'High fees', 'Different college preference', 'Different course preference',
    'Already admitted elsewhere', 'Parent disagreement', 'Location concerns',
    'Not eligible', 'Admission timing', 'No longer interested', 'Other'
  )),
  rejection_notes text,
  call_status text NOT NULL DEFAULT 'pending'
    CHECK (call_status IN ('pending', 'in_progress', 'answered', 'no_answer', 'unresolved', 'reactivated')),
  call_attempt_count integer NOT NULL DEFAULT 0 CHECK (call_attempt_count >= 0),
  last_attempt_at timestamptz,
  next_retry_at timestamptz,
  last_interaction_at timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE UNIQUE INDEX students_org_phone_unique
  ON students (organization_id, normalized_phone) WHERE deleted_at IS NULL;
CREATE INDEX students_org_status_idx ON students (organization_id, status, created_at DESC);
CREATE INDEX students_org_counselor_idx ON students (organization_id, assigned_counselor_id, updated_at DESC);
CREATE INDEX students_next_retry_idx ON students (next_retry_at) WHERE next_retry_at IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE student_college_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  college_id uuid NOT NULL REFERENCES colleges(id) ON DELETE CASCADE,
  course_id uuid REFERENCES college_courses(id) ON DELETE SET NULL,
  priority integer NOT NULL DEFAULT 1 CHECK (priority BETWEEN 1 AND 20),
  interest_level text NOT NULL DEFAULT 'medium' CHECK (interest_level IN ('low', 'medium', 'high')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'withdrawn')),
  notes text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX student_college_preferences_unique
  ON student_college_preferences (student_id, college_id, COALESCE(course_id, '00000000-0000-0000-0000-000000000000'::uuid));
CREATE INDEX student_college_preferences_college_idx ON student_college_preferences (organization_id, college_id);

-- ---------- working schedules ----------
CREATE TABLE counsellor_work_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  working_days smallint[] NOT NULL DEFAULT '{1,2,3,4,5,6}',
  start_time time NOT NULL DEFAULT '09:00',
  end_time time NOT NULL DEFAULT '17:00',
  break_start time,
  break_end time,
  effective_from date NOT NULL DEFAULT CURRENT_DATE,
  effective_to date,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (effective_to IS NULL OR effective_to >= effective_from),
  CHECK (break_end IS NULL OR break_start IS NULL OR break_end > break_start)
);
CREATE UNIQUE INDEX counsellor_work_schedules_unique
  ON counsellor_work_schedules (user_id, effective_from);
CREATE INDEX counsellor_work_schedules_org_idx ON counsellor_work_schedules (organization_id, user_id);

CREATE TABLE counsellor_schedule_exceptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  exception_date date NOT NULL,
  kind text NOT NULL CHECK (kind IN ('holiday', 'custom_hours', 'leave')),
  start_time time,
  end_time time,
  note text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'custom_hours' AND start_time IS NOT NULL AND end_time IS NOT NULL)
    OR (kind <> 'custom_hours' AND start_time IS NULL AND end_time IS NULL))
);
CREATE UNIQUE INDEX counsellor_schedule_exceptions_unique
  ON counsellor_schedule_exceptions (user_id, exception_date);

CREATE TABLE counsellor_activity_logs (
  id bigserial PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activity text NOT NULL CHECK (activity IN ('login', 'logout', 'heartbeat', 'call_started', 'call_ended', 'status_change')),
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_address text,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX counsellor_activity_logs_org_time_idx ON counsellor_activity_logs (organization_id, occurred_at DESC);
CREATE INDEX counsellor_activity_logs_user_time_idx ON counsellor_activity_logs (user_id, occurred_at DESC);

-- ---------- assignments and interactions ----------
CREATE TABLE counsellor_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  counsellor_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assigned_by uuid REFERENCES users(id) ON DELETE SET NULL,
  assignment_type text NOT NULL DEFAULT 'manual' CHECK (assignment_type IN ('manual', 'automatic', 'reassignment')),
  reason text,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  unassigned_at timestamptz,
  active boolean NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX counsellor_assignments_one_active
  ON counsellor_assignments (student_id) WHERE active;
CREATE INDEX counsellor_assignments_counsellor_idx ON counsellor_assignments (organization_id, counsellor_id, assigned_at DESC);

CREATE TABLE lead_interactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  counsellor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('call', 'whatsapp', 'email', 'note', 'appointment', 'status_change')),
  direction text CHECK (direction IN ('inbound', 'outbound')),
  outcome text,
  notes text,
  duration_seconds integer CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX lead_interactions_student_idx ON lead_interactions (student_id, occurred_at DESC);

-- ---------- campaigns ----------
CREATE TABLE campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  college_id uuid NOT NULL REFERENCES colleges(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'paused', 'archived')),
  start_date date,
  end_date date,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
);
CREATE UNIQUE INDEX campaigns_org_college_name_unique ON campaigns (organization_id, college_id, lower(name));
CREATE INDEX campaigns_org_status_idx ON campaigns (organization_id, status, created_at DESC);

CREATE TABLE campaign_media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('image', 'video', 'brochure', 'pdf')),
  title text NOT NULL,
  storage_provider text NOT NULL DEFAULT 'mock',
  storage_key text,
  url text,
  mime_type text,
  size_bytes bigint CHECK (size_bytes IS NULL OR size_bytes >= 0),
  uploaded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX campaign_media_campaign_idx ON campaign_media (campaign_id, created_at DESC);

CREATE TABLE campaign_message_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  name text NOT NULL,
  channel text NOT NULL DEFAULT 'whatsapp' CHECK (channel IN ('whatsapp', 'email', 'sms')),
  language text NOT NULL DEFAULT 'en',
  category text NOT NULL DEFAULT 'utility' CHECK (category IN ('marketing', 'utility', 'authentication')),
  provider_template_name text,
  body text NOT NULL,
  media_id uuid REFERENCES campaign_media(id) ON DELETE SET NULL,
  variables jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'rejected')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX campaign_message_templates_campaign_idx ON campaign_message_templates (campaign_id, status);

CREATE TABLE campaign_students (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  added_by uuid REFERENCES users(id) ON DELETE SET NULL,
  added_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, student_id)
);
CREATE INDEX campaign_students_student_idx ON campaign_students (student_id);

-- ---------- WhatsApp and consent ----------
CREATE TABLE whatsapp_message_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  language text NOT NULL DEFAULT 'en',
  category text NOT NULL DEFAULT 'utility' CHECK (category IN ('marketing', 'utility', 'authentication')),
  provider_template_name text,
  body text NOT NULL,
  media_url text,
  variables jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'rejected')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX whatsapp_message_templates_org_name_unique
  ON whatsapp_message_templates (organization_id, name, language);

CREATE TABLE whatsapp_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  student_id uuid REFERENCES students(id) ON DELETE SET NULL,
  campaign_id uuid REFERENCES campaigns(id) ON DELETE SET NULL,
  template_id uuid REFERENCES whatsapp_message_templates(id) ON DELETE SET NULL,
  to_phone text NOT NULL,
  provider text NOT NULL DEFAULT 'mock',
  provider_message_id text,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'sending', 'sent', 'delivered', 'read', 'failed', 'suppressed')),
  error text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  attempt_count integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz,
  sent_at timestamptz,
  delivered_at timestamptz,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX whatsapp_messages_provider_id_unique
  ON whatsapp_messages (provider_message_id) WHERE provider_message_id IS NOT NULL;
CREATE INDEX whatsapp_messages_org_status_idx ON whatsapp_messages (organization_id, status, created_at DESC);
CREATE INDEX whatsapp_messages_student_idx ON whatsapp_messages (student_id, created_at DESC);

CREATE TABLE communication_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('call', 'whatsapp', 'email', 'sms')),
  status text NOT NULL CHECK (status IN ('opted_in', 'opted_out')),
  source text,
  evidence text,
  recorded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (student_id, channel)
);
CREATE INDEX communication_consents_org_idx ON communication_consents (organization_id, channel, status);

-- ---------- follow-ups ----------
CREATE TABLE follow_up_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  counsellor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  campaign_id uuid REFERENCES campaigns(id) ON DELETE SET NULL,
  kind text NOT NULL DEFAULT 'call' CHECK (kind IN ('call', 'whatsapp', 'email')),
  sequence integer NOT NULL DEFAULT 1 CHECK (sequence >= 1),
  due_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'missed', 'cancelled')),
  notes text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX follow_up_tasks_sequence_unique ON follow_up_tasks (student_id, kind, sequence);
CREATE INDEX follow_up_tasks_due_idx ON follow_up_tasks (organization_id, status, due_at);
CREATE INDEX follow_up_tasks_counsellor_idx ON follow_up_tasks (counsellor_id, status, due_at);

CREATE TABLE follow_up_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  task_id uuid NOT NULL REFERENCES follow_up_tasks(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (action IN ('scheduled', 'completed', 'missed', 'cancelled', 'reassigned')),
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX follow_up_history_task_idx ON follow_up_history (task_id, created_at DESC);

-- ---------- AI call artefacts ----------
CREATE TABLE call_transcripts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  student_id uuid REFERENCES students(id) ON DELETE SET NULL,
  call_attempt_id uuid,
  language text,
  provider text NOT NULL DEFAULT 'mock',
  provider_ref text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ready', 'failed')),
  transcript text,
  raw jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX call_transcripts_student_idx ON call_transcripts (student_id, created_at DESC);

CREATE TABLE call_summaries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  student_id uuid REFERENCES students(id) ON DELETE SET NULL,
  transcript_id uuid REFERENCES call_transcripts(id) ON DELETE SET NULL,
  call_attempt_id uuid,
  summary text NOT NULL,
  interest_level text CHECK (interest_level IN ('low', 'medium', 'high')),
  detected_college_ids uuid[] NOT NULL DEFAULT '{}',
  detected_course_ids uuid[] NOT NULL DEFAULT '{}',
  budget_concern boolean,
  admission_timeline text,
  follow_up_recommendation text,
  rejection_reason text,
  source text NOT NULL DEFAULT 'ai' CHECK (source IN ('ai', 'manual')),
  review_status text NOT NULL DEFAULT 'draft' CHECK (review_status IN ('draft', 'reviewed', 'rejected')),
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  model text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX call_summaries_student_idx ON call_summaries (student_id, created_at DESC);

ALTER TABLE voice_call_attempts
  ADD COLUMN IF NOT EXISTS student_id uuid REFERENCES students(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS counsellor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS campaign_uuid uuid REFERENCES campaigns(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS provider text NOT NULL DEFAULT 'mock',
  ADD COLUMN IF NOT EXISTS direction text NOT NULL DEFAULT 'outbound',
  ADD COLUMN IF NOT EXISTS recording_url text,
  ADD COLUMN IF NOT EXISTS retry_of uuid REFERENCES voice_call_attempts(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS voice_call_attempts_student_idx ON voice_call_attempts (student_id, created_at DESC);

-- ---------- reporting, notifications, audit ----------
CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('hourly_report', 'follow_up_due', 'assignment', 'system', 'integration')),
  title text NOT NULL,
  body text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx ON notifications (user_id, read_at, created_at DESC);
CREATE INDEX notifications_org_idx ON notifications (organization_id, created_at DESC);

CREATE TABLE hourly_performance_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  period_start timestamptz NOT NULL,
  period_end timestamptz NOT NULL,
  metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
  generated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, period_start, period_end)
);
CREATE INDEX hourly_performance_reports_org_idx ON hourly_performance_reports (organization_id, period_start DESC);

CREATE TABLE counsellor_performance_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  counsellor_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  period text NOT NULL CHECK (period IN ('daily', 'weekly', 'monthly')),
  period_start date NOT NULL,
  period_end date NOT NULL,
  metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
  score numeric(8, 2),
  rank integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, counsellor_id, period, period_start)
);
CREATE INDEX counsellor_performance_snapshots_org_idx
  ON counsellor_performance_snapshots (organization_id, period, period_start DESC, rank);

CREATE TABLE external_integrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('meta_ads', 'crm', 'whatsapp', 'telephony', 'speech_ai', 'object_storage')),
  name text NOT NULL,
  status text NOT NULL DEFAULT 'disconnected' CHECK (status IN ('disconnected', 'connected', 'error')),
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_synced_at timestamptz,
  last_error text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, provider, name)
);

CREATE TABLE external_lead_sync_logs (
  id bigserial PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  integration_id uuid REFERENCES external_integrations(id) ON DELETE SET NULL,
  direction text NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  status text NOT NULL CHECK (status IN ('success', 'failed', 'duplicate')),
  external_id text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX external_lead_sync_logs_org_idx ON external_lead_sync_logs (organization_id, created_at DESC);
CREATE UNIQUE INDEX external_lead_sync_logs_dedupe
  ON external_lead_sync_logs (integration_id, external_id) WHERE external_id IS NOT NULL;

CREATE TABLE automation_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  trigger text NOT NULL CHECK (trigger IN ('lead_created', 'call_completed', 'follow_up_missed', 'interest_detected')),
  conditions jsonb NOT NULL DEFAULT '{}'::jsonb,
  actions jsonb NOT NULL DEFAULT '{}'::jsonb,
  enabled boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_logs (
  id bigserial PRIMARY KEY,
  organization_id uuid REFERENCES organizations(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text,
  before jsonb,
  after jsonb,
  ip_address text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_org_time_idx ON audit_logs (organization_id, created_at DESC);
CREATE INDEX audit_logs_entity_idx ON audit_logs (entity_type, entity_id, created_at DESC);

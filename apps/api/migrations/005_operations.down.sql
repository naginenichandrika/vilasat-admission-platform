-- Reverse of 005_operations.sql. Loses operational data by design; take a
-- backup before running this on any environment that matters.
DROP TABLE IF EXISTS audit_logs;
DROP TABLE IF EXISTS automation_rules;
DROP TABLE IF EXISTS external_lead_sync_logs;
DROP TABLE IF EXISTS external_integrations;
DROP TABLE IF EXISTS counsellor_performance_snapshots;
DROP TABLE IF EXISTS hourly_performance_reports;
DROP TABLE IF EXISTS notifications;
DROP INDEX IF EXISTS voice_call_attempts_student_idx;
ALTER TABLE voice_call_attempts
  DROP COLUMN IF EXISTS retry_of,
  DROP COLUMN IF EXISTS recording_url,
  DROP COLUMN IF EXISTS direction,
  DROP COLUMN IF EXISTS provider,
  DROP COLUMN IF EXISTS campaign_uuid,
  DROP COLUMN IF EXISTS counsellor_id,
  DROP COLUMN IF EXISTS student_id;
DROP TABLE IF EXISTS call_summaries;
DROP TABLE IF EXISTS call_transcripts;
DROP TABLE IF EXISTS follow_up_history;
DROP TABLE IF EXISTS follow_up_tasks;
DROP TABLE IF EXISTS communication_consents;
DROP TABLE IF EXISTS whatsapp_messages;
DROP TABLE IF EXISTS whatsapp_message_templates;
DROP TABLE IF EXISTS campaign_students;
DROP TABLE IF EXISTS campaign_message_templates;
DROP TABLE IF EXISTS campaign_media;
DROP TABLE IF EXISTS campaigns;
DROP TABLE IF EXISTS lead_interactions;
DROP TABLE IF EXISTS counsellor_assignments;
DROP TABLE IF EXISTS counsellor_activity_logs;
DROP TABLE IF EXISTS counsellor_schedule_exceptions;
DROP TABLE IF EXISTS counsellor_work_schedules;
DROP TABLE IF EXISTS student_college_preferences;
DROP TABLE IF EXISTS students;
DROP TABLE IF EXISTS college_courses;
DROP TABLE IF EXISTS colleges;
DROP TABLE IF EXISTS organization_settings;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users DROP COLUMN IF EXISTS languages;
ALTER TABLE users
  ADD CONSTRAINT users_role_check
  CHECK (role IN ('owner', 'admin', 'counselor', 'platform_admin'));

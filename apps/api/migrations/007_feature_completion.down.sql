-- 007_feature_completion.down.sql
-- Reverses 007_feature_completion.sql. Data added by the migration is removed.

DROP TABLE IF EXISTS crm_sync_jobs;
DROP TABLE IF EXISTS daily_performance_reports;
DROP TABLE IF EXISTS student_import_jobs;
DROP TABLE IF EXISTS reassignment_requests;

DELETE FROM notifications WHERE type = 'daily_report';

ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications
  ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('hourly_report', 'follow_up_due', 'assignment', 'system', 'integration'));

ALTER TABLE call_summaries
  DROP COLUMN IF EXISTS review_note,
  DROP COLUMN IF EXISTS edit_count,
  DROP COLUMN IF EXISTS updated_by;

ALTER TABLE call_transcripts
  DROP COLUMN IF EXISTS call_attempt_id_ref,
  DROP COLUMN IF EXISTS error,
  DROP COLUMN IF EXISTS recording_id;

DROP TABLE IF EXISTS call_recordings;

ALTER TABLE voice_call_attempts
  DROP COLUMN IF EXISTS caller_identity;

ALTER TABLE lead_interactions
  DROP COLUMN IF EXISTS campaign_id;

ALTER TABLE campaign_students
  DROP COLUMN IF EXISTS interest_updated_by,
  DROP COLUMN IF EXISTS interest_updated_at,
  DROP COLUMN IF EXISTS interest_notes,
  DROP COLUMN IF EXISTS interest_status,
  DROP COLUMN IF EXISTS interest_level;

ALTER TABLE organization_settings
  DROP COLUMN IF EXISTS daily_report_enabled,
  DROP COLUMN IF EXISTS auto_reassignment_after_followups,
  DROP COLUMN IF EXISTS auto_reassignment_mode,
  DROP COLUMN IF EXISTS interested_whatsapp_template_id,
  DROP COLUMN IF EXISTS interested_whatsapp_enabled;

ALTER TABLE colleges
  DROP COLUMN IF EXISTS hostel_details,
  DROP COLUMN IF EXISTS placements,
  DROP COLUMN IF EXISTS caller_identity;

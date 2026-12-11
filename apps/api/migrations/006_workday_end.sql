-- 006_workday_end.sql
-- The default working day is now 09:00-17:00 (previously 09:00-18:00).
-- Existing organizations that still use the old 18:00 default are moved to
-- 17:00. Per-counsellor overrides in counsellor_work_schedules are deliberately
-- left untouched so custom schedules are never rewritten.

UPDATE organization_settings
   SET workday_end = '17:00',
       updated_at = now()
 WHERE workday_end = '18:00';

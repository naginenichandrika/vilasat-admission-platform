-- 006_workday_end.down.sql
-- Restore the previous 09:00-18:00 default for organization settings that
-- currently end at 17:00. Counsellor-specific schedules are not touched.

UPDATE organization_settings
   SET workday_end = '18:00',
       updated_at = now()
 WHERE workday_end = '17:00';

# Database Schema

PostgreSQL 16. Money is stored in **paise** (`bigint`) unless stated otherwise.
Timestamps are `timestamptz`. All operational tables carry `organization_id` for
tenant isolation.

Migrations live in `apps/api/migrations/` and are applied in numeric order by
`npm run migrate`.

| Version | File | Purpose |
| --- | --- | --- |
| 001 | `001_initial.sql` | Organizations, users, workspaces, subscriptions, call attempts, webhook event dedupe |
| 002 | `002_team_invitations.sql` | Organization invitations |
| 003 | `003_auth_email_codes.sql` | Registration / password-reset email codes |
| 004 | `004_billing_payments.sql` | Captured Razorpay payments |
| 005 | `005_operations.sql` | Operational platform (this upgrade) |
| 005↓ | `005_operations.down.sql` | Reverses 005 (destructive; back up first) |

---

## 1. Legacy/core tables (001–004)

### organizations
`id`, `name`, `kind` (`College|Consultancy|School`), `city`,
`status` (`active|suspended`), `subscription_plan`
(`pilot|standard|professional|enterprise`), `created_at`.

### users
`id`, `organization_id` (nullable for platform admins), `full_name`, `email`,
`password_hash`, `role`, `active`, `created_at`.
Unique index on `lower(email)`.

> **005 change:** role check now allows `owner`, `admin`, `admission_manager`,
> `counselor`, `platform_admin`; adds `languages text[]` default `'{}'`.

### workspaces
`organization_id` (PK), `data jsonb`, `updated_at`.
Retained as the flexible store for the legacy browser workspace.

### subscriptions
`id`, `organization_id`, `plan_id`, `provider`, `provider_subscription_id`,
`checkout_url`, `status` (`pending|active|halted|cancelled|expired`),
`created_at`, `updated_at`.

### voice_call_attempts
`id`, `organization_id`, `lead_id`, `provider_attempt_id` (unique), `campaign_id`,
`outcome`, `duration_seconds`, `language`, `started_at`, `ended_at`, `created_at`.

> **005 change:** adds `student_id`, `counsellor_id`, `campaign_uuid`, `provider`,
> `direction`, `recording_url`, `retry_of`, plus a student/time index.

### billing_webhook_events
`provider_event_id` (PK), `event_type`, `received_at` — deduplicates Razorpay events.

### organization_invitations (002)
`id`, `organization_id`, `inviter_user_id`, `full_name`, `email`, `token_hash`
(unique), `expires_at`, `accepted_at`, `revoked_at`, `created_at`.
Unique pending-email index.

### auth_email_codes (003)
PK `(email, purpose)` where purpose is `registration|password_reset`;
`code_hash`, `pending_registration jsonb`, `expires_at`, `attempts`, `consumed_at`,
`created_at`.

### billing_payments (004)
`id`, `provider_payment_id` (unique), `subscription_id`, `organization_id`,
`amount_paise`, `currency`, `captured_at`, `created_at`.

> This table was previously never created because the old migration runner skipped
> file 004. The rewritten runner applies it.

---

## 2. Operations tables (005)

### organization_settings
One row per organization (PK `organization_id`).

| Column | Type | Default |
| --- | --- | --- |
| `timezone` | text | `Asia/Kolkata` |
| `working_days` | smallint[] | `{1,2,3,4,5,6}` (Mon–Sat) |
| `workday_start` / `workday_end` | time | `09:00` / `17:00` |
| `break_start` / `break_end` | time | null |
| `outside_hours_policy` | text | `restricted` (`full_access|read_only|restricted`) |
| `report_interval_minutes` | int | 60 (15–1440) |
| `auto_assignment_mode` | text | `manual` (`manual|automatic`) |
| `max_call_attempts` | int | 3 (1–10) |
| `retry_intervals_minutes` | int[] | `{60,240,1440}` |
| `calling_window_start` / `calling_window_end` | time | `09:00` / `20:00` |
| `leaderboard_visibility` | text | `admins` (`admins|all`) |
| `scoring_weights` | jsonb | connectedCall 20, qualifiedInterest 25, followUpCompleted 15, appointment 15, admission 20, dataAccuracy 5 |
| `created_at` / `updated_at` | timestamptz | now() |

Existing organizations are backfilled with defaults on migration. Migration
`006_workday_end.sql` moves organizations still using the old `18:00` workday
end to `17:00`; counsellor-specific schedules are left unchanged.

### colleges
`id`, `organization_id`, `name`, `short_name`, `logo_url`, `website`, `address`,
`city`, `state`, `contact_email`, `contact_phone`, `description`,
`status` (`active|archived`), `created_by`, `created_at`, `updated_at`.
Unique `(organization_id, lower(name))`.

### college_courses
`id`, `organization_id`, `college_id`, `name`, `specialization`, `degree_level`,
`duration_years numeric(3,1)`, `eligibility`, `entrance_exam`, `admission_process`,
`tuition_fee_paise`, `hostel_fee_paise`, `transport_fee_paise`, `other_fee_paise`,
`scholarship_details`, `status` (`active|archived`), timestamps.
Unique per college on name/specialization (case-insensitive).

### students
`id`, `organization_id`, `full_name`, `phone`,
`normalized_phone` (generated: last 10 digits), `email`, `parent_name`,
`parent_phone`, `city`, `location`, `qualification`, `intermediate_group`,
`preferred_course`, `preferred_specialization`, `preferred_language`, `interests`,
`admission_year`, `source`, `status`, `follow_up_status`,
`consent boolean`, `consent_source`, `consent_recorded_at`,
`communication_preferences jsonb`, `assigned_counselor_id`, `priority`,
`rejection_reason`, `rejection_notes`,
`call_status` (`pending|in_progress|answered|no_answer|unresolved|reactivated`),
`call_attempt_count`, `last_attempt_at`, `next_retry_at`, `last_interaction_at`,
`created_by`, timestamps, `deleted_at` (soft delete).

Statuses: `New`, `Eligible`, `Contacted`, `Interested`, `Callback requested`,
`Not interested`, `Opted out`, `Unresolved`, `Admitted`.

Indexes: unique `(organization_id, normalized_phone)` where not deleted; status,
counsellor and `next_retry_at` indexes.

### student_college_preferences
`id`, `organization_id`, `student_id`, `college_id`, `course_id`,
`priority` (1–20), `interest_level` (`low|medium|high`),
`status` (`active|withdrawn`), `notes`, `created_by`, timestamps.
Unique per student/college/course.

### counsellor_work_schedules
`id`, `organization_id`, `user_id`, `timezone`, `working_days smallint[]`,
`start_time`, `end_time`, `break_start`, `break_end`,
`effective_from`, `effective_to`, timestamps.
Unique `(organization_id, user_id, effective_from)`.

### counsellor_schedule_exceptions
`id`, `organization_id`, `user_id`, `exception_date`,
`kind` (`holiday|leave|custom_hours`), `start_time`, `end_time`, `note`, timestamps.
Unique `(organization_id, user_id, exception_date)`.

### counsellor_activity_logs
`id`, `organization_id`, `user_id`, `activity` (`login|logout|heartbeat|...`),
`metadata jsonb`, `occurred_at`. Indexed by org/time and user/time.

### counsellor_assignments
`id`, `organization_id`, `student_id`, `counsellor_id`, `assignment_type`,
`reason`, `assigned_by`, `assigned_at`, `ended_at`.
Partial unique index enforces **one active assignment** per student.

### lead_interactions
`id`, `organization_id`, `student_id`, `counsellor_id`,
`kind` (`call|whatsapp|email|sms|note|meeting`), `direction`,
`outcome`, `notes`, `duration_seconds`, `occurred_at`, `created_at`.
Indexed by student/time.

### campaigns
`id`, `organization_id`, `college_id`, `name`, `description`,
`status` (`draft|active|paused|archived`), `start_date`, `end_date`,
`created_by`, timestamps. Unique `(organization_id, college_id, lower(name))`.

### campaign_media
`id`, `organization_id`, `campaign_id`, `kind` (`image|video|brochure|pdf`),
`title`, `file_name`, `mime_type`, `size_bytes`, `url`, `storage_key`, timestamps.

### campaign_message_templates
`id`, `organization_id`, `campaign_id`, `channel` (`whatsapp|email|sms`),
`language`, `category` (`marketing|utility|authentication`),
`provider_template_name`, `body`, `media_id`, `variables jsonb`,
`status` (`draft|approved|rejected`), `created_by`, timestamps.

### campaign_students
`id`, `organization_id`, `campaign_id`, `student_id`,
`status`, `added_by`, `created_at`. Indexed by student.

### whatsapp_message_templates
`id`, `organization_id`, `name`, `language`, `category`,
`provider_template_name`, `body`, `status`, `created_by`, timestamps.
Unique `(organization_id, lower(name))`.

### whatsapp_messages
`id`, `organization_id`, `student_id`, `campaign_id`, `template_id`,
`to_phone`, `body`, `provider`, `provider_message_id` (unique when present),
`status` (`queued|sent|delivered|read|failed|suppressed`),
`error`, `sent_at`, `delivered_at`, `read_at`, `created_at`, `created_by`.
Indexed by org/status and student.

### communication_consents
Append-only decision log.
`id`, `organization_id`, `student_id`, `channel` (`call|whatsapp|email|sms`),
`status` (`opted_in|opted_out`), `source`, `notes`, `recorded_by`, `recorded_at`.
Indexed by org/channel/status.

### follow_up_tasks
`id`, `organization_id`, `student_id`, `counsellor_id`,
`kind` (`call|whatsapp|email|visit|document`), `sequence`,
`due_at`, `status` (`pending|completed|cancelled|missed`), `notes`,
`completed_at`, `created_by`, timestamps.
Unique `(student_id, kind, sequence)`.

### follow_up_history
`id`, `organization_id`, `task_id`, `action`, `status_from`, `status_to`,
`notes`, `actor_id`, `created_at`.

### call_transcripts
`id`, `organization_id`, `student_id`, `call_attempt_id`, `provider`,
`language`, `transcript`, `metadata jsonb`, `created_at`.

### call_summaries
`id`, `organization_id`, `student_id`, `call_attempt_id`,
`summary`, `interest_level`, `rejection_reason`, `source`
(`manual|deterministic|sarvam`), `review_status`, `created_at`.

### notifications
`id`, `organization_id`, `user_id`, `type`, `title`, `body`,
`data jsonb`, `read_at`, `created_at`. Indexed by user (read state) and org.

### hourly_performance_reports
`id`, `organization_id`, `period_start`, `period_end`, `metrics jsonb`,
`generated_at`. Unique `(organization_id, period_start)` for idempotency.

### counsellor_performance_snapshots
`id`, `organization_id`, `counsellor_id`, `period_start`, `period_end`,
`metrics jsonb`, `score numeric`, `created_at`.

### external_integrations
`id`, `organization_id`, `provider`, `name`,
`status` (`connected|disconnected|error`), `config jsonb` (non-secret only),
`last_synced_at`, `last_error`, timestamps.

### external_lead_sync_logs
`id`, `organization_id`, `provider`, `external_id`, `payload jsonb`,
`student_id`, `status`, `error`, `created_at`.
Unique `(organization_id, provider, external_id)` for dedupe.

### automation_rules
`id`, `organization_id`, `name`,
`trigger` (`lead_created|call_completed|follow_up_missed|interest_detected`),
`conditions jsonb`, `actions jsonb`, `enabled`, `created_by`, timestamps.

### audit_logs
`id bigserial`, `organization_id`, `actor_id`, `action`, `entity_type`,
`entity_id`, `before jsonb`, `after jsonb`, `ip_address`, `created_at`.
Indexed by org/time and entity/time.

---

## 3. Migration safety notes

- `005` uses `IF NOT EXISTS` for the column/constraint additions on `users` and
  `voice_call_attempts`, so it is safe to run against a database that already has
  partial manual changes.
- Down migration drops the new tables and the added columns. It **destroys
  operational data**; take a backup first.
- The runner wraps each file in a transaction and takes an advisory lock; a failed
  file rolls back and is not recorded in `schema_migrations`.
- Never edit an already-applied migration in a deployed environment; add a new
  numbered file instead.

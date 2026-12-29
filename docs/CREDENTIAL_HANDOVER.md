# Credential Handover and Live-Integration Runbook

This document lists what the owner must supply to move each integration from
`mock` to live. **It never contains secret values and is not a place to store
them.** Put real values only in `apps/api/.env` for local work (never commit
it) or in the production secret store / task definition.

> Current status: all non-integration production work is complete and tested
> locally with mock providers. Live provider calls, sends, uploads and emails
> have **not** been verified. Do not report a provider as live until the
> matching checklist below has passed with owner-approved test targets.

## 1. Where credentials go

| Environment | Where to put values |
| --- | --- |
| Local dev / QA | `apps/api/.env` (git-ignored). Restart the API after edits. |
| Staging / Production | AWS Secrets Manager (or equivalent) injected as container env vars. Never bake into images, docs, chat, tickets or commits. |

Before editing values, copy the variable names from `apps/api/.env.example`.
After populating them, run the metadata-only preflight from the repo root:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\check-integration-env.ps1

# One provider group at a time
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\check-integration-env.ps1 -Only telephony,speech

# Machine-readable output (still contains no secret values)
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\check-integration-env.ps1 -AsJson
```

`check-integration-env.ps1` only reads variable names and value shape from the
env file (or `-EnvFile <path>`). It never prints values. It reports:

- `READY`: structurally complete and able to be verified live;
- `MOCK` / `DISABLED`: intentionally not sending real traffic;
- `PENDING`: not configured yet (e.g. unset Gmail or Meta webhook values);
- `INCOMPLETE`: some values present but invalid/missing (lists names only);
- `BLOCKED`: credentials present but code cannot go live yet (currently S3).

Exit codes: `0` when no selected group is `INCOMPLETE` (other statuses such as
`MOCK`, `PENDING`, `DISABLED` or `BLOCKED` are reported but do not fail a
non-strict run); `1` when any selected group is `INCOMPLETE`. With `-Strict`,
exit is non-zero unless **every** selected group is `READY` (useful later once
all live groups are expected to be on). A warning also lists duplicate env keys;
the local dev `.env` currently has duplicates for `GMAIL_USER`,
`GMAIL_APP_PASSWORD` and `EMAIL_FROM_NAME` — remove the duplicate lines so the
intended value is unambiguous.

The preflight is a structural check only; it makes no network calls and does
not prove a credential works. Live verification is Section 4.

### Credential handling rules

- Never paste real secrets into this document, `docs/`, issues, PRs, chat or
  logs. Send them only through the agreed secret channel (Secrets Manager
  access, password manager share, or directly editing the local `.env`).
- Synthetic QA addresses (`*.test`, `*.example`, `*.invalid`, `*.localhost`,
  `example.com/.org/.net`, `localhost`) are always refused for email, even
  when Gmail is configured. Use an owner-controlled real inbox for live tests.
- QA fixture and benchmark accounts are synthetic and must never be used as
  live-test recipients.
- Keep `EMAIL_CODE_SECRET` unique per environment (32+ random characters;
  production refuses the dev/example values).

## 2. What to supply, by provider

### Core (required for any live verification)

| Variable | Required? | Notes for owner |
| --- | --- | --- |
| `APP_ORIGIN` | Yes | Exact web origin (e.g. `https://app.<domain>`), no trailing slash, used in email links and cookies. |
| `DATABASE_URL`, `DATABASE_SSL` | Yes | Production database, TLS on. |
| `REDIS_URL` | Yes | Sessions queue. |
| `COOKIE_SECURE` | Yes (prod) | `true` behind HTTPS. |
| `EMAIL_CODE_SECRET` | Yes | Random 32+ chars secret for verification codes; do not reuse across environments. |
| `EMAIL_FROM_NAME` | Optional | Display name on outgoing email (default `Vilasat`). |
| `ALLOW_ORG_REGISTRATION` | Recommended | `bootstrap` (default: allow first organization only), `false` (closed; owner invites counsellors from Team), or `true` (legacy open signup). For the single-consultancy deployment set `false` after initial bootstrap. |
| `EMAIL_NOTIFICATIONS_ENABLED` | Optional | `true` (default) queues operational emails; `false` disables them. No-ops if Gmail is not configured. |
| `DEFAULT_ORG_TIMEZONE` | Optional | Default `Asia/Kolkata`. |
| `JOBS_ENABLED`, `JOBS_POLL_SECONDS` | Ops | Run background jobs on one worker/instance; set `false` on extra API replicas if split. |

### Other runtime variables (platform admin, QA tooling, web)

These are not integration secrets but are referenced by scripts/QA tooling and
are intentionally absent from the main `.env.example` integration block:

| Variable | Purpose | Where to set it |
| --- | --- | --- |
| `PLATFORM_ADMIN_EMAIL`, `PLATFORM_ADMIN_NAME`, `PLATFORM_ADMIN_PASSWORD` | One-off backend platform-admin provisioning via `npm run create:platform-admin` (the web workspace no longer accepts `platform_admin` sessions) | Generate securely; enter password only in a protected terminal prompt/env and clear the variables afterwards |
| `QA_API_URL`, `QA_FIXTURE_PASSWORD` | QA fixture verification/smoke tooling | QA environment only; never production credentials |
| `VITE_API_BASE_URL` (web) | API base URL compiled into the browser bundle (`apps/web/.env`) | Browser-visible, **not** a secret location; never put private keys in `VITE_*` variables |

### Gmail (transactional email + operational notifications)

| Variable | Required? | Notes |
| --- | --- | --- |
| `GMAIL_USER` | Yes | Google account that sends mail. |
| `GMAIL_APP_PASSWORD` | Yes | 16-character Google **App Password** (requires 2-Step Verification on the Google account). Not the normal account password. |

What depends on it:

- Organization registration verification codes, password-reset codes and
  counsellor invitations (`sendTransactionalEmail`).
- Operational notification emails: daily report ready, reassignment
  requests/approvals, etc., queued through an in-process retry queue
  (`EMAIL_NOTIFICATIONS_ENABLED=true`, max 3 attempts with exponential backoff).
  These are best-effort and no-op for synthetic/reserved addresses or when
  Gmail is absent.
- With Gmail unset, transactional endpoints that need to send a code/invite
  fail visibly; operational emails silently no-op. Local demos and QA fixtures
  stay unaffected.

Owner actions:

1. Supply `GMAIL_USER` and a Google App Password (never the account password).
2. Confirm the sender account is allowed to send to the test recipient and
   is not blocked by Google Workspace policies.
3. Clean duplicate Gmail keys flagged by the preflight.
4. Live test with an owner-controlled real inbox: register → receive code →
   verify; forgot-password → receive code → reset; invite a test user; trigger
   a daily report/reassignment and confirm the operational email arrives.

### Telephony — Exotel

Set `TELEPHONY_PROVIDER=exotel` and supply:

| Variable | Required? | Notes |
| --- | --- | --- |
| `TELEPHONY_API_KEY` | Yes | Exotel API key. |
| `TELEPHONY_API_SECRET` | Yes | Exotel API token/secret paired with the key. |
| `TELEPHONY_ACCOUNT_SID` | Yes | Exotel account SID (subdomain/account identifier). |
| `TELEPHONY_SUBDOMAIN` | Yes | Hostname only, e.g. `api.exotel.com` (or the account's regional subdomain). Do **not** include `https://`. |
| `TELEPHONY_WEBHOOK_SECRET` | Yes for callbacks | Shared secret used to verify call-status callbacks. Generate a long random value; configure the same value in Exotel if it supports custom headers, or have the callback relay sign the raw body. |

Additional account prerequisites:

- An Exotel account with outbound calling enabled and an approved caller ID /
  virtual number (the business number students will see).
- The caller ID is resolved per call from the campaign's college, then the
  student's first-choice college, then the request's `callerIdentity`. Tell us
  the exact Exotel caller-ID format to store on colleges/settings.
- A callback URL reachable by Exotel.

Callback contract (current implementation):

- URL: `POST https://<api-host>/v1/webhooks/telephony`.
- Header: `x-vilasat-webhook-signature: sha256=<hex HMAC-SHA256 of the raw
  request body using TELEPHONY_WEBHOOK_SECRET>` (a bare hex digest is also
  accepted).
- Body fields: `providerCallId` (required, the Exotel `Sid` returned when the
  call was created), `status` (required, mapped to the call outcome),
  `durationSeconds?`, `recordingUrl?`, `recordingMimeType?`,
  `recordingSizeBytes?`.
- If a `recordingUrl` is supplied the API stores a recording link and runs
  transcription. With `SPEECH_AI_PROVIDER=sarvam` and a valid key this uses
  Sarvam STT; in mock mode the recording is kept and transcription is marked
  failed (never faked).
- **Exotel webhooks do not natively send `x-vilasat-webhook-signature`.**
  Either put a small signing relay in front that computes the HMAC over the
  raw body, or have the owner confirm an Exotel-compatible verification
  method. Until then, callbacks will get 401.

Known code gaps to resolve/validate before live calls are declared working:

1. `ExotelTelephonyProvider.initiateCall` currently sends
   `From=input.to`, `To=input.callerIdentity`, `CallerId=input.callerIdentity`
   to `https://<subdomain>/v1/Accounts/<sid>/Calls/connect.json`. The
   `From`/`To` mapping and whether a Connect flow/app is required must be
   validated against the actual Exotel account before live use (the customer
   number may need to be the destination and the virtual number the caller
   ID/flow target). Please provide the account's expected request shape or let
   us inspect an approved Exotel test call.
2. `terminateCall` throws `NotImplementedByProviderError`; hanging up an
   in-progress call is not implemented.
3. `getCallStatus` uses `GET .../Calls/<id>.json`; confirm it matches the
   account's API version.
4. Live status-callback → attempt update path has not been exercised with
   Exotel. It is covered only with mock/signed test payloads locally.
5. Recording consent/retention policy should be confirmed before enabling
   recording URLs.

### Speech AI — Sarvam

Set `SPEECH_AI_PROVIDER=sarvam` and supply:

| Variable | Required? | Notes |
| --- | --- | --- |
| `SPEECH_AI_API_KEY` | Yes | Sarvam API subscription key (`api-subscription-key` header). |
| `SPEECH_AI_BASE_URL` | Optional | Defaults to `https://api.sarvam.ai`. Override only if Sarvam gives a different regional base URL; no trailing slash. |

Code uses `saaras:v3` for speech-to-text and `bulbul:v3` (speaker `priya`)
for text-to-speech, decoding base64 audio from `audios[0]`.

Owner actions: supply the key and confirm the account has quota/access to
`saaras:v3` and `bulbul:v3`. Live test with an owner-recorded short audio
sample (STT) and a short text (TTS) in staging before enabling.

Known code gap:

- `analyzeConversation` throws `NotImplementedByProviderError` and is **not
  live**. Call summaries use deterministic logic that only reflects explicit
  notes/transcript facts; no LLM analysis is claimed. Implementing Sarvam
  conversation analysis requires the vendor contract to be confirmed first.

### WhatsApp Cloud API (Meta)

Set `WHATSAPP_PROVIDER=meta_cloud` and supply:

| Variable | Required? | Notes |
| --- | --- | --- |
| `WHATSAPP_ACCESS_TOKEN` | Yes | Meta system-user or long-lived access token with WhatsApp Business messaging permission. |
| `WHATSAPP_PHONE_NUMBER_ID` | Yes | Cloud API phone number ID (numeric, not the phone number itself). |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | Yes | Random verify token you also enter in the Meta app webhook configuration. |
| `WHATSAPP_API_VERSION` | Optional | Default `v21.0`; must match `vN.N`. |
| `META_APP_SECRET` | Yes for webhook POSTs | Same Meta app secret; used to verify `x-hub-signature-256` on `/v1/webhooks/whatsapp`. Without it, POST callbacks return 503. |

Additional owner actions:

- Meta Business app with WhatsApp product, verified business and a connected
  phone number.
- Approved message templates for anything outside a 24-hour customer window.
  Template names/languages configured in the app's templates screen must exist
  and be approved in the WhatsApp account.
- Configure webhook URL `https://<api-host>/v1/webhooks/whatsapp` with the
  verify token and subscribe to message status/events.
- Approve one test recipient number you control. Never message QA `.test`
  records or real students during verification.
- Confirm opt-out handling: inbound `STOP` / `UNSUBSCRIBE` / `OPTOUT` text
  marks the matching student's WhatsApp consent `opted_out`; statuses update
  `sent → delivered → read`/`failed`.

Known gaps: live send/template/media delivery and webhook status/opt-out
processing have not been exercised against Meta. Media send uses a public
`mediaUrl` link (no upload endpoint yet).

### Meta Lead Ads webhook

Supply:

| Variable | Required? | Notes |
| --- | --- | --- |
| `META_APP_ID` | Yes (account identity) | Meta app ID (used for app/setup reference, checked by preflight). |
| `META_APP_SECRET` | Yes | HMAC key for `x-hub-signature-256` on Meta and WhatsApp webhooks. |
| `META_VERIFY_TOKEN` | Yes | Random token for webhook challenge. |
| `META_PAGE_ACCESS_TOKEN` | Yes for real lead ingestion | Page access token; the webhook handler calls `GET https://graph.facebook.com/v21.0/{leadgen_id}?fields=field_data&access_token=...` to fetch lead field data. Without it, events are logged as failed. |

Owner actions:

- Configure webhook `https://<api-host>/v1/webhooks/meta` with `META_VERIFY_TOKEN`
  and subscribe to the Page's `leadgen` field.
- Grant the app/page token permission to read lead data (`leads_retrieval` /
  `pages_manage_metadata` as required by Meta) and confirm `META_APP_ID`
  matches the app owning the Page token.
- Create a `meta_ads` integration record in the app with `config.pageId` (the
  Page ID) and optional `config.fieldMap` (`fullName`, `phone`, plus `email`
  handled from field name `email`; `city` is read from field `city`).
- Confirm the Page ID matches the webhook `entry[].id`/`page_id`; events for
  Pages without a connected `meta_ads` integration are ignored.
- Test with a Meta Lead Ads test lead or simulator only in non-production.
  The app's `/v1/integrations/meta/simulate` endpoint is disabled in
  production.

Known gaps: live lead fetch from Graph and signature verification against a
real Meta delivery have not been tested. Field names may need mapping via
`fieldMap`. Real Meta payloads include `entry[].changes[].value.leadgen_id`
and `page_id`; confirm against the current Meta webhook version.

### Object storage — S3-compatible

Set `OBJECT_STORAGE_PROVIDER=s3` and supply:

| Variable | Required? | Notes |
| --- | --- | --- |
| `OBJECT_STORAGE_BUCKET` | Yes | Bucket name. |
| `OBJECT_STORAGE_REGION` | Yes | e.g. `ap-south-1`. |
| `OBJECT_STORAGE_ACCESS_KEY` | Yes | Server-only IAM access key. |
| `OBJECT_STORAGE_SECRET_KEY` | Yes | Server-only IAM secret. |
| `OBJECT_STORAGE_ENDPOINT` | Optional | Custom S3-compatible endpoint if not AWS; preflight requires a URL if set. |

**Status: BLOCKED in code.** The `S3ObjectStorageProvider.createUploadTarget`
currently throws `IntegrationUnavailableError` because SigV4 presigning is not
implemented and the AWS SDK packages are not installed. Supplying credentials
will make the preflight report `BLOCKED` until we add
`@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner`, implement presigned
PUT URLs, and configure bucket CORS/retention.

Owner actions when ready: create a private bucket (plus CDN/CloudFront only if
media must be publicly readable), an IAM user/role limited to the bucket, and
confirm region/endpoint. Do not paste keys into chat; add them via the secret
store/`.env`.

### CRM lead sync (optional)

Set `CRM_PROVIDER=webhook` and supply:

| Variable | Required? | Notes |
| --- | --- | --- |
| `CRM_WEBHOOK_URL` | Yes | HTTPS endpoint on the customer's CRM/middleware that accepts the lead JSON. |
| `CRM_API_KEY` | Optional | If set, sent as `Authorization: Bearer <key>`. |

Payload contract (outbound POST, 15s timeout):

```json
{
  "event": "student.synced",
  "occurredAt": "2026-12-24T00:00:00.000Z",
  "student": {
    "id": "uuid", "fullName": "…", "phone": "…", "email": "…",
    "city": "…", "status": "…", "source": "…",
    "preferredCourse": "…", "rejectionReason": null,
    "updatedAt": "ISO timestamp"
  }
}
```

The adapter treats any 2xx as success and reads `recordId`, `externalId` or
`id` from the JSON response if present. Non-2xx or network errors mark the
sync job failed with the returned error message (retry is available from the
integrations screen/job endpoint).

Owner actions: provide the endpoint URL, whether bearer auth is required (and
the key via the secret channel), and confirm the CRM accepts this JSON shape or
tell us the field mapping needed. Only leads explicitly queued for CRM sync
are sent. Live delivery has not been verified.

### Razorpay (optional; not needed for the single-consultancy build)

The subscription/plans frontend was removed. Backend billing routes and the
signed webhook remain but are unused by the current UI. Only supply these if
billing is deliberately turned back on later:

`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`,
`RAZORPAY_PLAN_PILOT`, `RAZORPAY_PLAN_STANDARD`, `RAZORPAY_PLAN_PROFESSIONAL`.
Webhook: `POST https://<api-host>/v1/webhooks/razorpay` (`x-razorpay-signature`,
HMAC over raw body, idempotent event id; invalid signatures and missing event IDs
are rejected). If ever enabled, use Razorpay test-mode keys and a test webhook
before live payments, and confirm plan IDs for each plan.

## 3. Webhook URLs and signatures (summary for owner configuration)

| Integration | URL (replace `<api-host>`) | Verification |
| --- | --- | --- |
| Telephony (Exotel) | `https://<api-host>/v1/webhooks/telephony` | HMAC-SHA256 raw body, header `x-vilasat-webhook-signature: sha256=<hex>`, secret `TELEPHONY_WEBHOOK_SECRET`. Needs signing relay if Exotel cannot set this header. |
| WhatsApp Cloud API | `GET/POST https://<api-host>/v1/webhooks/whatsapp` | GET challenge uses `WHATSAPP_WEBHOOK_VERIFY_TOKEN`; POST uses `x-hub-signature-256` HMAC with `META_APP_SECRET`. |
| Meta Lead Ads | `GET/POST https://<api-host>/v1/webhooks/meta` | GET challenge uses `META_VERIFY_TOKEN`; POST uses `x-hub-signature-256` HMAC with `META_APP_SECRET`. |
| Razorpay (optional) | `POST https://<api-host>/v1/webhooks/razorpay` | `x-razorpay-signature` HMAC with `RAZORPAY_WEBHOOK_SECRET`. |

Endpoints return 503 if the verifying secret is unset and 401/403 for bad
signatures/challenges; they never process unverified payloads. Do not send
unsigned sample payloads to production webhook endpoints. Check
`GET /v1/integrations/status` in the target environment before handover: a
configured mock does not mean a provider is live.

Credential source summary:

| Provider | Who provides credentials |
| --- | --- |
| Gmail | Organization-approved Google account owner (App Password requires 2-Step Verification) |
| Exotel | Exotel account administrator (API key/secret, SID, subdomain, approved caller ID, callback setup) |
| Sarvam | Organization's Sarvam account owner |
| WhatsApp / Meta | Meta Business/Page administrator (app, WhatsApp product, phone number, tokens, webhook subscriptions) |
| S3 | Cloud storage administrator (least-privilege identity restricted to the bucket) |
| CRM | Customer CRM/middleware owner (endpoint URL and optional bearer key) |
| Razorpay (optional) | Organization's Razorpay account administrator (test-mode keys first) |

## 4. Live verification checklist (one provider at a time)

Run this in staging with the production-like env and mock overrides removed
only for the provider under test. Use owner-approved test targets only. Do not
run the QA smoke or benchmark with live providers enabled, because they assume
mock adapters.

1. Fill env values through the agreed secret channel; run
   `scripts/check-integration-env.ps1` and confirm no `INCOMPLETE`/unexpected
   duplicates. Treat `BLOCKED` as a code gap to schedule, not as ready.
2. Restart the API and call `GET /v1/integrations/status` as an admin: expect
   `live: true` only for the provider you configured. `GET /v1/config/status`
   shows only non-secret flags.
3. Gmail: live registration code, password reset, team invitation, and one
   operational notification to an owner-controlled real inbox (never `.test`).
   Confirm failures are surfaced, not faked.
4. Exotel: one call to an owner-controlled number, webhook callback with valid
   signature updates the attempt, bad signature gets 401, recording capture +
   transcription status honest. Confirm request mapping with the account.
5. Sarvam: STT on an owner-recorded sample and TTS on short text. Confirm
   `analyzeConversation` still errors honestly until implemented.
6. WhatsApp: one approved template to an owner-controlled number, status
   webhook (sent/delivered/read) updates the message, inbound STOP opts out.
7. Meta: webhook challenge succeeds, signed test lead fetches field data and
   dedupes. Simulator stays disabled in production.
8. S3: only after SDK/presign work is merged — upload/fetch a test object and
   confirm private access. Until then leave `OBJECT_STORAGE_PROVIDER=mock`.
9. CRM: queue one owner-approved test lead, confirm webhook receives payload
   and job records success; failed endpoint records failure. Leave mock until
   endpoint contract is confirmed.
10. Re-run `scripts/verify-release.ps1` (local, mock overrides) and record
    results in a dated `docs/INTEGRATION_QA_VERIFICATION_*.md`.

## 5. Handover tracker (fill in as owner)

| Provider | Env values supplied? (date) | Preflight result | Live test target approved | Live verified (date / by) | Notes |
| --- | --- | --- | --- | --- | --- |
| Gmail / operational email | | | | | |
| Exotel telephony + webhook relay | | | | | |
| Sarvam STT/TTS | | | | | |
| WhatsApp Cloud API + META_APP_SECRET | | | | | |
| Meta Lead Ads (Page token) | | | | | |
| S3 object storage | | N/A (`BLOCKED`) | | | Needs SDK presign implementation |
| CRM webhook | | | | | Optional |
| Razorpay (optional) | | | | | UI removed; backend only |

## 6. Related documentation

- `apps/api/.env.example` and `apps/api/src/config.ts` — full variable list and defaults
- `docs/ENVIRONMENT_SETUP.md`, `docs/DEPLOYMENT_GUIDE.md` — local and production setup
- `docs/INTEGRATION_GUIDE.md` — adapter behaviour and gaps
- `docs/TESTING_GUIDE.md`, `docs/QA_FIXTURES.md` — verification commands
- `docs/INTEGRATION_QA_VERIFICATION_2026-12-24.md` — latest mock-provider QA results
- `docs/PERFORMANCE_BENCHMARK_2026-12-24.md` — database-level performance index benchmark (separate from the HTTP scale benchmark)

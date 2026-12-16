# Integration Guide

This guide explains how external providers are wired, what works today, and what an
operator must supply before live traffic is allowed.

> **Honesty rule:** the platform never reports a successful external action that did
> not happen. Development defaults are mocks. A provider is shown as `live: true`
> only when a real provider is selected **and** every required credential is present.
> If a live path is unavailable or unimplemented, the API returns an error
> (`IntegrationUnavailableError` / `NotImplementedByProviderError`), never a fake
> success.

---

## 1. How adapters work

```
src/adapters/
├─ types.ts       interfaces + error classes
├─ whatsapp.ts    mock | Meta WhatsApp Cloud API
├─ telephony.ts   mock | Exotel
├─ speech.ts      mock | Sarvam
├─ storage.ts     mock | S3-compatible
└─ index.ts       tryGet*Provider() helpers
```

Routes call `tryGetWhatsAppProvider()` etc. The helper returns either a provider or
an error string; the route then decides whether to queue, refuse or report. Provider
selection is driven entirely by environment variables parsed in `src/config.ts`.

`GET /v1/integrations/status` is the source of truth for operators:

```json
{
  "adapters": {
    "whatsapp": { "provider": "mock", "configured": true, "live": false,
                  "detail": "Development mock: messages are recorded but never delivered." }
  },
  "providers": { "whatsapp": null }
}
```

---

## 2. WhatsApp

**Env**

| Variable | Meaning |
| --- | --- |
| `WHATSAPP_PROVIDER` | `mock` (default) · `meta_cloud` · `disabled` |
| `WHATSAPP_ACCESS_TOKEN` | Meta system-user token |
| `WHATSAPP_PHONE_NUMBER_ID` | Cloud API phone number id |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | Verify token for GET challenge |
| `WHATSAPP_API_VERSION` | Graph API version, default `v21.0` |

**Behaviour**

- `mock`: `sendText`/`sendTemplate`/`sendMedia` return
  `providerMessageId: "mock-wa-<uuid>"` and status `queued`. **Nothing is delivered.**
- `meta_cloud`: posts to the Graph API. Only `live` when token + phone id are set.
- Messages are always persisted in `whatsapp_messages` before sending.
- Consent is enforced in the route/service layer before the adapter is called; an
  opted-out channel stores `status='suppressed'`.

**Activation checklist**

1. Create a Meta Business app with WhatsApp product and a verified business.
2. Add a phone number and message templates; wait for template approval.
3. Set `WHATSAPP_PROVIDER=meta_cloud` and the token/phone id.
4. Configure the webhook URL `https://<api-host>/v1/webhooks/whatsapp` with the
   verify token and subscribe to message status events.
5. Send a test to an internal number and confirm status transitions
   (`sent → delivered → read`).

---

## 3. Telephony (Exotel)

**Env**

| Variable | Meaning |
| --- | --- |
| `TELEPHONY_PROVIDER` | `mock` (default) · `exotel` · `disabled` |
| `TELEPHONY_API_KEY` / `TELEPHONY_API_SECRET` | Exotel credentials |
| `TELEPHONY_ACCOUNT_SID` | Exotel account SID |
| `TELEPHONY_SUBDOMAIN` | Exotel regional subdomain |
| `TELEPHONY_WEBHOOK_SECRET` | Shared secret expected on status callbacks |

**Behaviour**

- `mock`: `initiateCall` returns `providerCallId: "mock-call-<uuid>"` and
  `status: "simulated"`. **No call is placed.**
- `exotel`: creates a real call. `live` is true only when key, secret and SID exist.
- Outbound calls require channel consent (`communication_consents`) and pass the
  working-hours gate.
- Call status callbacks post to `POST /v1/webhooks/telephony`; the handler requires
  the `x-vilasat-webhook-secret` header and rejects unsigned requests.

**Activation checklist**

1. Obtain Exotel account access, an approved caller ID and an outbound flow.
2. Set credentials and `TELEPHONY_PROVIDER=exotel`.
3. Register the status webhook and set `TELEPHONY_WEBHOOK_SECRET`.
4. Place one internal test call and verify the persisted attempt and status.
5. Confirm recording storage/consent policy before enabling recordings.

---

## 4. Speech AI (Sarvam)

**Env**

| Variable | Meaning |
| --- | --- |
| `SPEECH_AI_PROVIDER` | `mock` (default) · `sarvam` · `disabled` |
| `SPEECH_AI_API_KEY` | Sarvam API key |
| `SPEECH_AI_BASE_URL` | default `https://api.sarvam.ai` |

**Behaviour**

- `mock`: transcription and speech generation return deterministic placeholders.
- `sarvam`: transcribe/generate calls are implemented against the API.
- **`analyzeConversation` is not implemented for Sarvam.** It deliberately throws
  `NotImplementedByProviderError`. AI call summaries are therefore **not live**.
  The product instead produces conservative, deterministic summaries that only state
  reasons explicitly present in the notes/transcript.

**Activation checklist**

1. Confirm the Sarvam conversation-analysis contract with the vendor.
2. Implement `analyzeConversation` in `adapters/speech.ts` and add contract tests.
3. Only then change documentation/UI from "not live" to "live".

---

## 5. Meta Lead Ads

**Env**

| Variable | Meaning |
| --- | --- |
| `META_APP_ID` | Meta app id |
| `META_APP_SECRET` | Used for HMAC verification |
| `META_VERIFY_TOKEN` | Webhook verify token |
| `META_PAGE_ACCESS_TOKEN` | Page token (for future fetching) |

**Webhook flow**

1. `GET /v1/webhooks/meta` echoes `hub.challenge` when `hub.verify_token` matches.
2. `POST /v1/webhooks/meta` verifies `x-hub-signature-256` over the raw body with
   `META_APP_SECRET`.
3. Leads are deduplicated by `(organization_id, provider, external_id)` and by
   normalized phone; duplicates update rather than create.
4. Default consent behaviour follows the organization policy; new leads start as
   `New` and may be auto-assigned if enabled.

**Development simulator**

`POST /v1/integrations/meta/simulate` exercises the same import path without a Meta
app. It is disabled in production configuration. Use it from the Integrations screen
to verify dedupe and assignment.

---

## 6. Object storage

**Env**

| Variable | Meaning |
| --- | --- |
| `OBJECT_STORAGE_PROVIDER` | `mock` (default) · `s3` |
| `OBJECT_STORAGE_BUCKET` / `_REGION` / `_ENDPOINT` | Bucket details |
| `OBJECT_STORAGE_ACCESS_KEY` / `_SECRET_KEY` | Credentials (server-only) |

- `mock` records media metadata and a fake key; **bytes are not uploaded**.
- `s3` targets an S3-compatible bucket. Campaign media upload uses a signed target;
  the browser uploads directly, then the API records the key.

---

## 7. Webhook security summary

| Endpoint | Verification |
| --- | --- |
| `/v1/webhooks/razorpay` | `x-razorpay-signature` HMAC over raw body, idempotent event id |
| `/v1/webhooks/meta` | `x-hub-signature-256` HMAC with `META_APP_SECRET` |
| `/v1/webhooks/whatsapp` | same Meta signature scheme |
| `/v1/webhooks/telephony` | `x-vilasat-webhook-secret` shared secret |

Requests with a missing/invalid signature get 401. If the secret is not configured
the endpoint returns 503 instead of trusting the payload.

---

## 8. What is verified vs pending

| Integration | Code | Live verified here |
| --- | --- | --- |
| WhatsApp mock | ✅ | ✅ (records only) |
| WhatsApp Cloud API | ✅ | ⛔ no credentials/account |
| Telephony mock | ✅ | ✅ (simulated only) |
| Exotel | ✅ | ⛔ no credentials/account |
| Speech mock | ✅ | ✅ |
| Sarvam transcribe/TTS | ✅ | ⛔ no credentials |
| Sarvam conversation analysis | ⛔ intentionally throws | ⛔ |
| Meta Lead Ads webhook | ✅ | ⛔ no Meta app |
| Meta simulator | ✅ | ✅ |
| S3 storage | ✅ | ⛔ no bucket |

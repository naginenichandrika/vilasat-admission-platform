# Exotel Safe Integration Test Plan

Status: Preparation only. Live testing is not authorized.

## Current implementation
- Provider: Exotel
- Adapter: apps/api/src/adapters/telephony.ts
- Outbound API: Exotel Connect API
- Webhook: POST /v1/webhooks/telephony
- Signature: HMAC-SHA256 using the raw request body
- Header: x-vilasat-webhook-signature
- Call termination: Not implemented.

## Safety
- No real calls during preparation.
- No personal or unapproved phone numbers.
- Keep mock providers enabled during QA.
- Never expose API keys, secrets, or account identifiers.
- Live testing requires explicit approval and approved test numbers.

## Pre-live checklist
- [ ] Confirm Exotel account, region and API subdomain.
- [ ] Validate API authentication and Connect API parameters.
- [ ] Verify caller identity and call direction.
- [ ] Confirm webhook URL, event types and retry behavior.
- [ ] Verify webhook secret and raw-body signature validation.
- [ ] Confirm duplicate-event handling.
- [ ] Obtain approved test numbers and written authorization.

## Synthetic HMAC test
Run: node scripts/test-telephony-webhook-hmac.mjs

Result: 5 checks passed using a dummy secret and synthetic payload. No HTTP request or real call was made.

## Current blockers
- No approved test numbers.
- No authorization for a live call.
- Exotel account-specific API configuration is not validated.
- Live webhook delivery is not tested.
- Call termination is not implemented.

## Decision
No live Exotel call or provider request has been made or authorized.

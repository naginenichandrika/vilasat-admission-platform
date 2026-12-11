# Vilasat API

TypeScript/Node API for production authentication, tenant-scoped workspace persistence, subscription billing, and usage reporting. PostgreSQL stores application records; Redis stores revocable sessions and rate-limit counters. Provider credentials are server-only.

## Local development

Requires Node.js 22, PostgreSQL 16, and Redis 7.

The Docker PostgreSQL service publishes port `55432` on the host so it does not conflict with a locally installed PostgreSQL server on the default port.

1. Copy `.env.example` to `.env` and set local connection strings.
2. Start local PostgreSQL and Redis (if Docker is installed):

   ```powershell
   docker compose -f ..\docker-compose.yml up -d
   ```

3. Install and start the API:

   ```powershell
   npm install
   npm run migrate
   npm run dev
   ```

The health endpoint is `http://localhost:8080/healthz`. The API refuses to start without database and Redis connections.

## Current API

- `POST /v1/auth/register` emails a one-time verification code to the organization owner's email. `POST /v1/auth/verify-registration` creates the organization and owner account after the code is verified.
- `POST /v1/auth/login`, `GET /v1/auth/me`, and `POST /v1/auth/logout` use an HTTP-only server-side session.
- `POST /v1/auth/forgot-password` sends a reset code when an active account exists; `POST /v1/auth/reset-password` accepts the code and a new password.
- Organization owners can invite counsellors from the Team page. Invitations are sent through Gmail, expire after 48 hours, and can be accepted once to set a password.
- Vilasat platform-admin accounts are provisioned privately with `npm run create:platform-admin`; public organization registration never grants platform-admin access.
- Platform admins can review organizations and suspend or reactivate them. Organization owners can view, activate, and deactivate their counsellors.
- Platform admins can review aggregated platform analytics, captured Razorpay payments, and collected revenue. Revenue counts verified captured-payment events only; historical payments are not backfilled.
- `GET /v1/workspaces/:organizationId` and `PUT /v1/workspaces/:organizationId` require tenant access.
- `GET /v1/plans` returns the canonical package prices.
- `POST /v1/billing/subscription` creates a Razorpay monthly subscription using plan IDs configured in AWS Secrets Manager.
- `POST /v1/webhooks/razorpay` verifies the raw-body HMAC signature and ignores duplicate event IDs.
- `GET /v1/platform/analytics` and `GET /v1/platform/payments` require a platform-admin session. Payment records are stored from verified `subscription.charged` webhooks.
- `GET /v1/billing/usage` reports persisted call minutes and estimated package overage.

Create monthly Razorpay plans in the Razorpay dashboard, then set the corresponding Razorpay plan IDs. Enterprise remains a custom quote. Configure the Razorpay webhook endpoint for subscription activation, charge, cancellation, and halt events.

## AWS deployment

The API Dockerfile is suitable for AWS ECS/Fargate. Use an Application Load Balancer with HTTPS, private subnets for ECS, an RDS PostgreSQL database and ElastiCache Redis that are reachable only from the ECS security group, and AWS Secrets Manager for runtime secrets. Set `DATABASE_SSL=true`, `COOKIE_SECURE=true`, and `APP_ORIGIN` to the deployed web origin. Do not expose RDS or Redis publicly.

Build the image and run the one-time migration task before starting the service:

```powershell
docker build -t vilasat-api .
docker run --rm --env-file .env vilasat-api npm run migrate:prod
```

In AWS, pass secrets through the ECS task definition/Secrets Manager rather than an `.env` file. Run migrations as a one-off ECS task for each release; do not run them concurrently from every API replica.

The web app uses API-backed registration, authentication, workspace storage, and Razorpay checkout when `VITE_API_BASE_URL` is set; without it, the browser-only demo remains available. The API now also exposes the operations platform (students, colleges, campaigns, working hours, performance reporting, integrations) documented in `docs/API_DOCUMENTATION.md` at the repository root.

Outbound calls and WhatsApp messages go through provider adapters. The default development adapters are mocks: a mock call is recorded as `simulated` and a mock message is recorded but never delivered. Live Exotel/Meta/Sarvam/S3 activation is pending real credentials and provider testing; `/v1/integrations/status` reports `live: true` only when a real provider is configured. Sarvam conversation analysis is intentionally unimplemented and fails explicitly. No live call is initiated without a configured live telephony provider and a verified caller identity.

## Team invitations and platform admins

For invitation, verification, and password-reset emails, turn on Google 2-Step Verification for the sender account. In Google Account → Security → 2-Step Verification, create an App Password, then set `GMAIL_USER` to that Gmail address and `GMAIL_APP_PASSWORD` to the generated 16-character password in `apps\api\.env`. Use the App Password, not your regular Google password, and never share or commit it. The API removes spaces if Google displays the password in groups. Set `EMAIL_FROM_NAME` to customize the sender label. Google may not offer App Passwords for some managed or Advanced Protection accounts; use an approved mail provider in that case. Set `EMAIL_CODE_SECRET` to a unique random value of at least 32 characters; production refuses to start with the development or example value. Email codes expire after 10 minutes and are limited to five verification attempts. Set `APP_ORIGIN` to the web app origin so invitation links point to the correct app.

Inviting an address that already has a pending invitation sends a fresh link and invalidates the previous one.

To provision a Vilasat admin, run this from `apps\api` in PowerShell. The password is prompted securely and must be at least 8 characters:

```powershell
$env:PLATFORM_ADMIN_EMAIL = "admin@vilasatai.com"
$env:PLATFORM_ADMIN_NAME = "Vilasat Admin"
$securePassword = Read-Host "Platform admin password" -AsSecureString
$env:PLATFORM_ADMIN_PASSWORD = (New-Object System.Net.NetworkCredential("", $securePassword)).Password
npm run create:platform-admin
Remove-Item Env:PLATFORM_ADMIN_EMAIL, Env:PLATFORM_ADMIN_NAME, Env:PLATFORM_ADMIN_PASSWORD
```

Repeat with a different email for each additional platform administrator. Only addresses at `@vilasatai.com` are accepted by the private provisioning command; the email domain alone does not grant admin access.

For the production image, run `npm run create:platform-admin:prod` as a one-off ECS task using the same secure environment/secrets as the API task.

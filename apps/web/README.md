# Vilasat Admission Assistant

The web app offers an admissions workspace for colleges, consultancies, and schools. It includes lead management, CSV import/export, campaign drafts, appointments, an approved-information knowledge base, compliance controls, and sample analytics.

## Technology and code map

The frontend is a React 18 and TypeScript single-page app, built and served by Vite. `lucide-react` supplies icons, and the app's styles are in [`src/style.css`](./src/style.css). The browser entry point is [`src/main.tsx`](./src/main.tsx), which mounts the React app.

The main UI and its feature sections currently live in [`src/App.tsx`](./src/App.tsx). Search for the component or helper named below to jump to the relevant code:

| What you are changing | Search in `src/App.tsx` for |
| --- | --- |
| Shared records, roles, and page types | `interface` or `type` |
| API client, response mapping, and server data loading | `apiRequest`, `mapApi`, or `loadApi` |
| Demo seed data, navigation, and browser persistence | `initialLeads`, `navigation`, or `readWorkspace` |
| Shared dialogs and forms | `Modal`, `LeadForm`, `CampaignForm`, `AppointmentForm`, or `KnowledgeForm` |
| Sign-in, registration, and password recovery | `function Login` |
| App state, API calls, and feature wiring | `function App` |
| A user-facing page | Search for its component, such as `function LeadsPage` or `function AnalyticsPage` |
| Page appearance | `src/style.css` |

`App` owns shared state and connects pages to their action handlers. Page components render a focused screen and receive data and callbacks as props. Frontend routes call the API through `apiRequest`; they do not access PostgreSQL or Redis directly.

The backend is a separate Node.js 22 and TypeScript service using Fastify. Start at [`../api/src/server.ts`](../api/src/server.ts) for HTTP routes and request handling. Related server modules are `config.ts` (environment validation), `plans.ts` (plan definitions), `billing.ts` (payment parsing), and `password.ts` (password hashing). Database migrations are in `../api/src/migrate.ts`; API setup and endpoint behavior are documented in [`../api/README.md`](../api/README.md).

Use the frontend for screen layout, client-side form state, and demo-only behavior. Change the API for authentication, authorization, validation, persistent records, billing, and other server-owned behavior; update both sides when an API request or response contract changes.

## Local demo

The project has no `package.json` at its top-level folder. Run npm commands from `apps\web`:

```powershell
Set-Location .\apps\web
npm install
npm run dev
```

If your terminal is already in `apps\web`, skip the `Set-Location` line. Vite prints the local URL to open.

With no API URL configured, the app runs in local demo mode. The sample Super Admin, organization owner, and counsellor accounts are `superadmin@vilasat.ai`, `admin@vilasat.ai`, and `counselor@vilasat.ai`; the demo accepts any non-empty password. Organizations can register without a plan, then view plans under **Plans & usage**. Demo plan choices and workspace records are stored in browser local storage.

## API-backed mode

The web app uses the server for registration, password authentication, session cookies, organization workspaces, Razorpay checkout, and persisted usage when `VITE_API_BASE_URL` is set. Start the API in a separate terminal following [`apps/api/README.md`](../api/README.md). In another terminal, from the project top-level folder:

```powershell
Set-Location .\apps\web
Copy-Item .env.example .env
npm run dev
```

Set `VITE_API_BASE_URL` in `.env` to the API's HTTPS origin for deployed use. The API requires configured Razorpay monthly plan IDs and a verified webhook before a subscription becomes active. Never put provider secrets in Vite environment variables.

Organization owners sign up with their work email, then invite counsellors from **Team**. Counsellors create their passwords from one-time email invitations. Vilasat platform admins sign in with accounts provisioned privately by the API operator; public registration does not grant platform privileges. Admin-team addresses must use `@vilasatai.com`.

The platform-admin navigation includes cross-organization analytics, payment records, and collected revenue. In local demo mode, organization/call metrics are browser-local and payment totals are intentionally zero. In API-backed mode, payment history contains verified Razorpay subscription charges received after the billing-payments migration is applied; it does not backfill older payments. A Show/Hide control is available on the sign-in password field.

## Plans

- Pilot: ₹4,999/month, 500 minutes included, ₹4/minute additional usage.
- Standard: ₹9,999/month, 1,500 minutes included, ₹3.50/minute additional usage.
- Professional: ₹19,999/month, 4,000 minutes included, ₹3/minute additional usage.
- Enterprise: custom volume and negotiated rate.

## CSV import

Import a UTF-8 `.csv` with at least `name` and `phone` columns. Optional columns are `course`, `source`, `consent`, `language`, `city`, and `assigned_counselor`. Consent values `yes`, `true`, `1`, `consented`, or `opted-in` are treated as recorded consent. Missing or unrecognized consent is kept ineligible. Duplicate phone numbers and invalid rows are skipped. `sample-leads.csv` contains fictitious demo contacts.

## Operations screens (API-backed)

When `VITE_API_BASE_URL` is set, the navigation also includes:

- **Students** — records, college preferences, assignments, call outcomes, consent,
  follow-ups and WhatsApp queueing.
- **Colleges** — college and course catalogue plus campaign creation.
- **Performance** — metrics, leaderboard, trends, hourly reports and notifications.
- **Working hours** — organization defaults, counsellor schedules, exceptions and
  the current access decision.
- **Integrations** — provider status, organization integrations, webhook endpoints
  and the development Meta lead simulator.

These screens read from PostgreSQL through the API. With no API URL configured they
show an explicit "server-backed mode is required" notice instead of pretending data
exists. See `docs/API_DOCUMENTATION.md` and `docs/TEAM_WORK_PLAN.md` for details.

## Live calling and messaging status

- The legacy browser test-call flow is still a scripted simulation. API-backed mode
  uses the telephony adapter; the default `mock` adapter records a `simulated`
  attempt and **never places a call**.
- WhatsApp, telephony, speech and storage adapters exist with mock and live
  implementations, but live activation is pending provider accounts and credentials.
  `/v1/integrations/status` reports `live: true` only when real credentials are
  configured.
- Consent is recorded per channel and enforced server-side before calls or messages
  are queued.
- Sarvam conversation analysis is intentionally not implemented; call summaries are
  conservative and deterministic. Do not treat them as AI-generated analysis.
- Overage is an estimate; monthly overage invoicing/collection is not connected.
- Excel/PDF/ad-platform imports beyond the CSV and Meta paths, calendar sync,
  external DND registry checks, and production compliance/legal review are not
  implemented.

The API-backed registration, authentication, workspace persistence, and Razorpay
subscription foundation are not a production calling service. Complete and test the
voice-provider integration, AWS deployment, security controls, billing lifecycle,
consent/legal review, and operational monitoring before contacting students or
parents. See `docs/INTEGRATION_GUIDE.md` for the activation checklist.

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

## Not ready for live calls

- The test-call flow is a scripted browser simulation, not speech recognition or a multilingual voice agent. It asks whether a student or parent answered and their preferred language, but it does not place calls or record audio.
- Exotel/Sarvam campaign creation, call-result webhooks, consent evidence, server-side dialing controls, and provider usage metering are not implemented. API-backed mode deliberately blocks simulated calls so it cannot be mistaken for a live call.
- Overage is an estimate; monthly overage invoicing/collection is not connected.
- API-backed calls, telephony, and usage metering are not available. Do not use the local demo's browser-only accounts as production users.
- Excel/PDF/ad-platform imports, calendar sync, external DND registry checks, and production compliance/legal review are not implemented.

The API-backed registration, authentication, workspace persistence, and Razorpay subscription foundation are not a production calling service. Complete and test the voice-provider integration, AWS deployment, security controls, billing lifecycle, consent/legal review, and operational monitoring before contacting students or parents.

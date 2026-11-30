# LendLoop

**Borrow what you need. Lend what you don't.**

LendLoop is a neighbourhood tool-lending board. Neighbours list tools, ask to borrow them for a date range, and get notifications and overdue reminders through n8n.

Built with Next.js (App Router), Clerk, Convex, n8n and TypeScript.

![LendLoop demo](docs/demo.gif)

- [What it does](#what-it-does)
- [Architecture](#architecture)
- [Run it locally](#run-it-locally)
- [Environment variables](#environment-variables)
- [Security and data minimisation](#security-and-data-minimisation)
- [Tests and CI](#tests-and-ci)
- [Project layout](#project-layout)
- [Running in production](PRODUCTION.md)

## What it does

**Public page:** the LendLoop name, the tagline, and a read-only list of available tools showing **name and category only**. A "Sign in to lend or borrow" button opens Clerk.

**Signed-in users can:**
- list a tool (name, category, condition, short description), and edit or delete their own listings
- request to borrow a tool for a date range (up to 30 days, not in the past, no overlap with an active loan)
- approve or decline requests on their own tools, and mark a loan as returned
- browse all tools with availability, filtered by category
- use **My listings**, **My requests** and **Incoming requests**, each showing the latest automation on every loan (for example "Reminder sent 2 days ago")

**Admins can** remove any listing (pending requests on it are declined), view all loans, and mark a lender as **Trusted Lender**. Each of these actions is written to an append-only audit log.

**n8n runs three workflows**, exported in [`n8n/workflows/`](n8n/workflows):

| Workflow | Trigger | What it does |
|---|---|---|
| Loan notification | Convex webhook | Checks the signature and timestamp, drops duplicate events, notifies the right person (logged mock) |
| Overdue reminders | Daily, 09:00 Abuja time | Signed `GET /n8n/overdue` from Convex, reminds each borrower (logged mock), signed `POST /n8n/reminder-status` back |
| Automation errors | Error workflow for both | Reports the workflow, node, error and a link to the failed run. It never includes the payload |

## Architecture

```mermaid
flowchart LR
  B[Browser<br/>Next.js App Router] -- Clerk session --> C[Clerk]
  B -- "queries / mutations<br/>with Clerk JWT" --> X[(Convex<br/>functions + database)]
  X -- "POST loan event<br/>HMAC signed" --> N[n8n]
  N -- "GET /n8n/overdue<br/>POST /n8n/reminder-status<br/>HMAC signed + nonce" --> X
  N -. mock email / chat .-> U[Lender / borrower]
  N -- on failure --> E[Error workflow]
```

- **Next.js** renders the UI. It holds no business logic and no HMAC keys. It never talks to n8n.
- **Clerk** handles sign-in. Its JWT (issuer checked, audience `convex`) is the only identity Convex trusts.
- **Convex** is the backend and the security boundary. Every query and mutation checks who is calling (`requireUser`, `requireAdmin`) and whether they own the document (`requireOwner`, `requireLoanParty`) before touching data. Loan status changes all go through one function, `onLoanStatusChanged`, which records an `automationEvents` row and schedules the n8n call.
- **n8n** does the notifying and reminding. It only ever sees ids, statuses, a first name and dates.

### Data model

| Table | Holds |
|---|---|
| `users` | Clerk token id, first name, role (`user` / `admin`), `trustedLender`. **No email or phone**: Clerk already holds those |
| `tools` | owner, name, category, condition, description, status. Soft-deleted, so loan history survives |
| `loans` | tool, borrower, lender (copied from the tool), start and end date (`YYYY-MM-DD`, Abuja time), status `requested → approved / declined → returned` |
| `automationEvents` | one row per notification or reminder: kind, status, attempts, last error, and a unique **idempotency key** |
| `webhookNonces` | request ids already used on n8n → Convex calls, purged nightly |
| `auditLog` | admin actions: who, what, which record |

### Request lifecycle

1. Bo requests Ada's drill. Convex checks the dates and that Bo isn't the owner, creates the loan, and records the event `request_notification:<loanId>:requested`.
2. Convex signs a minimal payload and posts it to n8n. If n8n is down, it retries up to 5 times (30 s, 1 min, 2 min, 4 min), then marks the event **failed**. The failure is visible on the loan card.
3. n8n checks the signature and the 5-minute window, ignores an `eventId` it has already handled, and notifies **Ada** (the lender).
4. Ada approves, and Bo is notified the same way. While the drill is out, other requests for it can't be approved.
5. At 09:00 every day n8n asks Convex for overdue loans, reminds each borrower, and writes the result back. The write-back is keyed on `(loanId, date)`, so a retry never creates a second reminder.

## Run it locally

Needs Node 20+ and Docker Desktop. The commands work in PowerShell and bash.

### 1. Install and start Convex

```bash
git clone https://github.com/jadefox77/lendloop.git
cd lendloop
npm ci
npx convex dev        # leave running. Choose "local deployment" (no account needed) or log in
```

`npx convex dev` writes `CONVEX_DEPLOYMENT` and `NEXT_PUBLIC_CONVEX_URL` into `.env.local`.

### 2. Clerk

1. Create a Clerk application and turn on **First and last name**.
2. Open **Configure → Sessions → Customize session token** and add `{"given_name": "{{user.first_name}}"}`. LendLoop only ever needs the first name.
3. Activate the **Convex integration** (dashboard.clerk.com/apps/setup/convex) and copy the Frontend API URL.
4. Add the API keys to `.env.local` (see `.env.example`), then tell Convex who issues tokens:

```bash
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://YOUR-APP.clerk.accounts.dev
```

### 3. HMAC keys and n8n

Generate two different keys, one for each direction. Each command stores the key in Convex and prints it once so you can paste it into `n8n.env`.

```bash
cp n8n.env.example n8n.env
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # -> N8N_ENCRYPTION_KEY in n8n.env
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # -> CONVEX_TO_N8N_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # -> N8N_TO_CONVEX_SECRET
npx convex env set CONVEX_TO_N8N_SECRET <first key>
npx convex env set N8N_TO_CONVEX_SECRET <second key>
npx convex env set N8N_NOTIFY_WEBHOOK_URL http://127.0.0.1:5678/webhook/lendloop-loan-events
```

Put the same two keys in `n8n.env`, and set `CONVEX_SITE_URL=http://host.docker.internal:3211` (the local Convex HTTP port as seen from the container). Then start n8n and load the workflows:

```bash
docker compose up -d
# open http://localhost:5678 once and create the owner account, then:
for wf in automation-errors loan-notification overdue-reminders; do
  docker compose cp n8n/workflows/$wf.json n8n:/tmp/$wf.json
  docker compose exec -T n8n n8n import:workflow --input=/tmp/$wf.json
done
for id in lendloopErrorsWf lendloopNotifyWf lendloopOverdueW; do
  docker compose exec -T n8n n8n publish:workflow --id=$id
done
docker compose restart n8n
```

(PowerShell: use `foreach ($wf in 'automation-errors','loan-notification','overdue-reminders') { ... }` with the same two lines inside.)

The workflows have fixed ids, so the "error workflow" link inside them still points at the right workflow after import.

### 4. Run the app

```bash
npm run dev           # http://localhost:3000
```

Sign in once, then make yourself admin. This is deliberately a deploy-access-only action (see [Roles](#roles-are-enforced-in-convex)):

```bash
npx convex data users                                        # find your clerkUserId
npx convex run users:setRole "{clerkUserId:'user_XXXX',role:'admin'}"
```

### Try the overdue flow without waiting a day

Approve a loan, then move its end date into the past and run **Overdue reminders** from the n8n editor:

```bash
npx convex run devTools:backdateLoan "{loanId:'<loan id>'}"
```

`backdateLoan` is an internal function. A browser can't call it.

To send signed requests by hand, including a replay that must be rejected:

```bash
node --env-file=n8n.env scripts/signed-request.mjs GET /n8n/overdue
node --env-file=n8n.env scripts/signed-request.mjs GET /n8n/overdue --replay    # second call -> 401
```

## Environment variables

Each component holds only the secrets it needs. Nothing secret is committed. `.env.local` and `n8n.env` are git-ignored, and `npm run check:secrets` fails CI if a secret appears in any tracked file.

| Variable | Where it lives | Purpose |
|---|---|---|
| `CONVEX_DEPLOYMENT`, `NEXT_PUBLIC_CONVEX_URL` | `.env.local` (written by `npx convex dev`) | Which Convex deployment the app talks to |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | `.env.local` | Clerk sign-in |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex env | Convex only accepts JWTs from this Clerk issuer. The deploy fails if it's missing |
| `N8N_NOTIFY_WEBHOOK_URL` | Convex env | Where Convex posts loan events |
| `CONVEX_TO_N8N_SECRET` | Convex env **and** `n8n.env` | HMAC key, Convex → n8n |
| `N8N_TO_CONVEX_SECRET` | Convex env **and** `n8n.env` | HMAC key, n8n → Convex |
| `CONVEX_SITE_URL` | `n8n.env` | Convex HTTP base URL as n8n sees it |
| `N8N_ENCRYPTION_KEY` | `n8n.env` | Encrypts anything n8n stores. Set once and keep it |

Templates: [`.env.example`](.env.example) and [`n8n.env.example`](n8n.env.example).

## Security and data minimisation

### Roles are enforced in Convex

Anyone can call a public Convex function directly with their own token, skipping the pages entirely. So hiding a button is only UX. Every check lives in the function:

- `requireUser` on every member query and mutation. Signed-out callers get "Sign in".
- `requireOwner` on editing and deleting a listing. `requireLoanParty` (as lender) on approve, decline and mark returned. The "My" views only query rows indexed by the caller's own id.
- `requireAdmin` on remove-any-listing, all-loans and Trusted Lender.
- Someone else's id returns **"Not found"**, the same as an id that doesn't exist. That way nobody can probe which ids are real.
- Promoting a user to admin is an `internalMutation`. It isn't in the public API at all, so no browser can call it, not even an admin's. Only someone with deploy access can run it, and it's audited.
- Arguments are checked by shared validators, and the server trims and length-limits text.

### Webhooks are signed in both directions

| | Convex → n8n | n8n → Convex |
|---|---|---|
| Key | `CONVEX_TO_N8N_SECRET` | `N8N_TO_CONVEX_SECRET` (a different key) |
| Signed message | `timestamp.rawBody` | `timestamp.nonce.METHOD.path.rawBody` |
| Headers | `x-lendloop-timestamp`, `x-lendloop-signature: sha256=…` | the same, plus `x-lendloop-nonce` |
| Time window | 5 minutes | 5 minutes |
| Replay protection | each `eventId` is processed once | each nonce is accepted once, then purged nightly |

- **The receiver verifies the raw body,** not re-serialised JSON, and compares signatures in constant time.
- **There is a separate key per direction,** so a leaked key only lets an attacker forge traffic one way, and each key can be rotated on its own.
- **Signing covers the method and path,** so a signed `GET /n8n/overdue` can't be replayed against `POST /n8n/reminder-status`.
- **Nonces are only stored after the signature checks out,** so unsigned junk can't fill the table.
- **Bodies are capped at 10 KB,** and every failure returns a bare `401` that doesn't say which check failed.

### Idempotency and retries

- Every automation has a unique key: `request_notification:<loanId>:<status>` for notifications, `overdue_reminder:<loanId>:<YYYY-MM-DD>` for reminders. A retried or replayed write-back finds the existing row and returns `duplicate` instead of creating a second one.
- **Convex → n8n:** up to 5 attempts with exponential backoff, run by the Convex scheduler. The final state (sent / failed, attempts, short error) is stored and shown on the loan.
- **n8n → Convex:** 3 attempts (2 s, 4 s) on network errors and 5xx. Each retry is **signed fresh** with a new timestamp and nonce, because Convex correctly rejects a resent nonce as a replay. That's why the calls are made in a Code node rather than with the HTTP Request node's built-in retry. A 4xx is not retried, since a bad request won't fix itself.
- When retries run out, the run fails and the **Automation errors** workflow reports it. Nothing fails silently.

### Data minimisation

- **Convex stores no email or phone,** only a first name from the Clerk token.
- **The public page returns name and category only,** with no owner and no description.
- **n8n receives only what it needs:** event id, loan id, status, the recipient's user id and first name, and the dates. There are no tool details, no email, and nothing about the other person. The overdue feed is the same: loan id, borrower id and first name, end date, days overdue.
- **Error messages stored or reported carry only the error type,** never the payload or URLs.
- **n8n execution logs are pruned after 7 days** (`EXECUTIONS_DATA_PRUNE`).
- **Telemetry is off, and n8n is bound to `127.0.0.1`.**

### Secrets

- **Secrets live in Convex env and `n8n.env`.** Workflows read them as `$env.NAME`, so the exported JSON contains only the variable names. The trade-off is that any Code node on the instance can read env vars, which is acceptable for a single-owner n8n. In production I'd use n8n external secrets (see [PRODUCTION.md](PRODUCTION.md)).
- **`npm run check:secrets` scans every tracked file** for Clerk keys, long hex strings, `*_SECRET=` values, private keys, n8n credential blocks and committed env files. It runs first in CI and prints only a masked preview.

## Tests and CI

```bash
npm test               # 19 tests (vitest + convex-test)
npm run check:secrets
npm run lint
npm run typecheck
```

The tests call the real Convex functions against an in-memory database, with a fake Clerk identity per user:

- **Permissions:** a user can't edit, delete, approve or return someone else's tool or loan. Admin-only functions reject normal users. The public list leaks no owner data.
- **Business rules:** date checks, no borrowing your own tool, no double booking.
- **Convex → n8n:** the payload is signed and minimal, and failures retry and then show as failed.
- **n8n → Convex:**
  - a valid signature works
  - a tampered body, wrong key, stale timestamp, reused nonce and missing headers all get 401
  - the write-back is idempotent
  - expired nonces are purged
- **HMAC** matches the RFC 4231 test vector.

GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs the secret scan, lint, type check and tests on every push, with a read-only token and no secrets.

The n8n workflows were tested by hand against a running n8n:
- a valid request, a duplicate, and tampered, stale and unsigned requests
- a forced 503 to check the retry and the error workflow

They aren't in CI yet; see [PRODUCTION.md](PRODUCTION.md).

## Project layout

```
convex/
  schema.ts            tables and indexes
  lib/auth.ts          requireUser / requireAdmin / requireOwner / requireLoanParty
  lib/hmac.ts          HMAC-SHA256 + constant-time compare
  lib/webhookAuth.ts   verifies n8n -> Convex requests (timestamp, nonce, signature)
  lib/loanEvents.ts    single place loan status changes trigger automation
  tools.ts loans.ts users.ts        app functions
  notifications.ts     Convex -> n8n signed webhook with retries
  http.ts reminders.ts n8n -> Convex endpoints and idempotent write-back
  crons.ts             nightly nonce purge
  *.test.ts            tests
src/app/               public page, board, listings, requests, incoming, admin
src/components/        UI pieces (LoanCard shows the latest automation)
n8n/workflows/         exported workflows (no secrets)
scripts/               signed-request.mjs (manual testing), check-secrets.mjs
docker-compose.yml     n8n 2.49.8, localhost-only
```

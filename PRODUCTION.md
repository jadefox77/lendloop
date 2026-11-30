# Running LendLoop in production

The take-home runs everything on one laptop. Here is what I'd change before real neighbours used it, roughly in priority order.

## 1. Hosting

- **Convex:** move from the local backend to a Convex Cloud production deployment (`npx convex deploy`), with separate dev and prod deployments and their own env vars. Convex already gives us the database, scheduler, crons and HTTPS endpoints, so there's no server to run.
- **Next.js:** Vercel is the shortest path. On AWS I'd use Amplify Hosting, or a container on ECS Fargate behind CloudFront if we needed more control.
- **n8n:** on AWS, run it on **ECS Fargate** with:
  - **RDS Postgres** instead of SQLite, because SQLite locks under load and can't be shared
  - **queue mode** with Redis (ElastiCache), so the editor and the workers scale separately
  - a private subnet behind an ALB that only exposes `/webhook/*` publicly; the editor is reachable through VPN or SSO only
- Pin and regularly update the n8n image, as now.

## 2. Secrets

- **Move every secret into AWS Secrets Manager.** That covers the HMAC keys, the Clerk secret and the n8n encryption key.
- **Use n8n's external secrets (Secrets Manager) instead of `$env`,** with `N8N_BLOCK_ENV_ACCESS_IN_NODE=true`. Then a Code node can't read every environment variable.
- **Rotate the HMAC keys with no downtime.** The receiver accepts a current and a previous key for a short overlap, the sender switches, and then the old key is dropped. Each direction already has its own key, so they rotate independently.
- **Keep the secret scan in CI, and add GitHub secret scanning with push protection.**

## 3. Auth and roles

- **Clerk vs Cognito.** I'd keep Clerk: its Convex integration is first-party, and it gives MFA, bot protection and session management out of the box. Cognito makes sense if the company standardises on AWS identity, needs data residency in a specific region, or wants to avoid a per-user vendor. The swap is contained: Convex only checks the JWT issuer and audience in `auth.config.ts`, and roles live in our own `users` table, not in the identity provider.
- **Admin promotion would become a two-person, audited flow,** for example an internal tool that needs a second admin's approval. Today it's a CLI-only internal mutation.
- **Add rate limits on mutations** (for example with the Convex rate-limiter component), so one account can't spam requests or listings.

## 4. Webhooks and reliability

- **Real notifications:** replace the logged mocks with email (Amazon SES or Resend) and look up the address inside n8n from Clerk at send time, so LendLoop still never stores it. Add an unsubscribe preference.
- **Make n8n's dedupe durable.** n8n currently remembers handled `eventId`s in workflow static data. In production I'd store them in Postgres (or Redis with a TTL), so a restart or a second worker can't process the same event twice. Convex's side is already durable through the idempotency keys.
- **The overdue job currently takes the first 100 overdue loans per run.** I'd paginate it with a cursor.
- **Add a dead-letter view in the admin page** listing failed automation events, with a "retry" button that reuses the same idempotency key.
- **Run the n8n workflows in CI:** a job that starts n8n with docker compose, imports the exports, and replays signed, tampered, stale and duplicate requests. Today that's tested by hand.

## 5. Monitoring

- **Alerts on failure:** the error workflow sends to Slack or PagerDuty instead of a log line. CloudWatch alarms watch:
  - n8n container health and restarts
  - the ALB's 5xx rate
  - "no overdue run in 26 hours", a heartbeat that catches a dead scheduler
- **Convex logs and function metrics:** stream them to a log sink (Convex log streams to Datadog or Axiom). Alert on webhook 401 spikes, which signal a misconfigured key or someone probing.
- **Structured logs** with an event id on every line and never a payload, as today.

## 6. Privacy and data

- **Set retention rules:** delete `automationEvents` older than 90 days, and keep the audit log longer (12 months) in line with policy. n8n execution pruning stays on.
- **Handle account deletion:** a Clerk `user.deleted` webhook (signed with Svix) anonymises the user's row and soft-deletes their listings, while loans keep the ids needed for the audit trail.
- **Publish a short privacy notice** saying exactly what is stored: a first name, listings, loan dates.
- **Backups:** turn on Convex's scheduled backups, and RDS automated backups for n8n. Restores are tested, not assumed.

## 7. Process

- Branch protection on `main` (CI must pass, one review), Dependabot, and a staging environment that mirrors prod with its own keys.
- Run a threat-model review before launch, focused on the two webhook endpoints and the admin functions.

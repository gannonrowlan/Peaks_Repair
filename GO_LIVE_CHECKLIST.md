# Repair Tickets MVP — Go-Live Checklist

Use this checklist before deploying to production and again after each major release.

## 1) Environment & Secrets

- [ ] `NODE_ENV=production` is set in the deployment environment.
- [ ] `SESSION_SECRET` is set to a long, random value.
- [ ] `SESSION_MAX_AGE_MS` is intentionally set for your org's security policy.
- [ ] `PORT` is configured correctly for your hosting environment.
- [ ] Database env vars are set (`DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`).
- [ ] `UPLOAD_DIR` exists and is writable by the app process.
- [ ] `.env` is **not** committed to source control.

## 2) Database Readiness

- [ ] Apply the latest schema from `db_schema.sql` in the target environment.
- [ ] Confirm all required tables exist: `organizations`, `users`, `tickets`, `ticket_activity`, `ticket_notes`, `ticket_parts`, `ticket_attachments`, `sessions`.
- [ ] Confirm foreign keys and checks are enabled (especially ticket status and parts quantity/cost checks).
- [ ] Create and verify at least one `OWNER` account for each tenant.
- [ ] Run a backup and verify restore process in a staging copy.

## 3) Security Controls Verification

- [ ] Confirm Helmet headers are present in production responses.
- [ ] Confirm CSP is present and pages load without blocked required assets.
- [ ] Confirm session cookie attributes are correct in production (`httpOnly`, `sameSite=lax`, `secure=true`).
- [ ] Confirm CSRF protection is active for forms.
- [ ] Confirm multipart attachment uploads still validate CSRF at the route level.
- [ ] Confirm CSRF failure cleanup removes orphaned uploaded files.
- [ ] Confirm app is behind trusted proxy/ingress when using secure cookies.

## 4) Core User Journey Smoke Tests

Run these on staging and production immediately after deploy.

### Authentication & account
- [ ] Login with valid credentials succeeds.
- [ ] Invalid credentials are rejected.
- [ ] Logout invalidates session.
- [ ] Password/account update flows under `/account` work.

### Ticket lifecycle
- [ ] Create ticket.
- [ ] Edit ticket details.
- [ ] Assign ticket to a user.
- [ ] Move ticket across statuses (`OPEN` → `IN_PROGRESS` → `WAITING_PARTS` / `DONE`, etc.).
- [ ] Archive done tickets and confirm archive metadata updates.

### Collaboration features
- [ ] Add note to ticket.
- [ ] Add part to ticket with valid qty/cost.
- [ ] Upload attachment to ticket.
- [ ] Verify attachment appears in ticket history.

### Access control & tenancy
- [ ] Non-admin users cannot access admin routes.
- [ ] Users only see data for their own organization.
- [ ] Cross-tenant record access is denied.

## 5) Operational Checks

- [ ] `/health` returns `200 ok`.
- [ ] App boots with no startup errors.
- [ ] Session store connects without errors.
- [ ] Error handling returns generic errors in production.
- [ ] Logs include enough context to debug failures (request path, user id when available, ticket id when available).

## 6) Performance & Capacity Baseline

- [ ] Measure baseline response time for list tickets, ticket detail, and create ticket.
- [ ] Upload a realistic max-size attachment and verify performance.
- [ ] Confirm database indices used by common list/filter flows are effective.
- [ ] Confirm disk usage alerting for uploads directory and DB storage.

## 7) Rollback & Recovery Plan

- [ ] Document rollback steps to previous app version.
- [ ] Keep previous deployment artifact available.
- [ ] Confirm DB rollback strategy (or forward-fix plan) is defined.
- [ ] Validate incident contacts and communication channel.

## 8) Day-1 Post-Launch Monitoring

- [ ] Check error rates every 30–60 minutes for first business day.
- [ ] Check login failures and lockout/rate-limit behavior.
- [ ] Check ticket creation and status updates are flowing as expected.
- [ ] Gather first-user feedback and create a prioritized hotfix list.

---

## Suggested Command Checklist

Run from project root (`repair-tickets/`):

```bash
npm test
npm run start
```

Manual quick checks:

- `GET /health`
- Login + create/edit ticket + add note + add part + upload attachment
- Admin route access by role
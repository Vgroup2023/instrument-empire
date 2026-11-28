# Row-level security (tenant isolation in the database)

Every company table has an `organization_id` and, for team data, a `team_id`. Migration 0029 adds a policy to each of
them so that **Postgres itself** refuses to show or change a row outside the organization (and teams) a statement was
run for. It does not depend on every query remembering a `WHERE` clause.

## How it works
- The policies apply to the `app_runtime` role, which cannot bypass row-level security.
- With `TENANCY_RLS=on`, `src/db/tenantClient.ts` wraps the connection. Each statement runs in a small transaction that
  first sets `app.org_id`, `app.team_ids` and `app.org_role` (transaction-local, so safe behind PgBouncer).
- Who is asking comes from the signed-in request (`getTenantContext()`), or from an explicit scope set by
  `runAsOrganization()` (scheduled jobs and webhooks) or `runAsSystem()` (finding out who someone is).
- A statement with no scope sees **nothing**. Forgetting to set one fails closed.
- The audit trail (`audit_logs`) can be read and added to, never changed or deleted, even by `app_runtime`.

## Turning it on (do this only after the PR is merged and migrations are run)
1. In the Supabase SQL editor, create a login for the app (choose your own long random password):
   ```sql
   create role app_login login password '<long random password>' in role app_runtime;
   ```
2. In Netlify, add a **new** environment variable set `DATABASE_URL` to the same connection string you use today, but with
   user `app_login` (on the pooler the user is `app_login.<project-ref>`) and its password. Keep the old value somewhere
   safe so you can switch back.
3. Add `TENANCY_RLS=on`. Redeploy. To go back, restore the old `DATABASE_URL` and remove `TENANCY_RLS`.
4. Migrations must keep using the old (owner) connection string; `app_login` cannot change the schema. The
   "Run database migrations" workflow uses the `DATABASE_URL` GitHub secret, which stays as it is.

## Rules for new code
- Add every new company table to `src/lib/tenancy/tables.ts` and give it `organization_id` / `team_id` and a policy
  (the tenancy test fails if you forget).
- Never call the raw postgres client; use `getDb()`.
- Background work that has no signed-in person must run inside `runAsOrganization(id, fn)`.

## Related pieces (added with member management)
- **Migration 0030** makes the column defaults follow the scope: a new row gets the organization (and the team of the
  right department) the statement was run for, so inserts work for any organization without every route passing it.
- **Context switching:** `GET/POST /api/auth/context`. A switch is checked against the person's own memberships every
  time; a forged `ac_active_org` / `ac_active_team` cookie grants nothing. Choosing a team narrows what the database
  shows to that team (owners still see the whole organization).
- **Audit trail:** `/dashboard/audit-trail` and `GET /api/audit` (`?format=csv`), for owners, IT admins and billing
  admins. Member invitations, role changes, suspensions, reactivations and cancelled invitations are written in the same
  transaction as the change; every successful deletion through a guarded route is recorded right after it.
- **Checks:** `npm run qa:tenancy` (rules, database, row-level security, member lifecycle) and
  `npm run qa:tenancy-api` (real HTTP calls from people in two organizations and teams; CI runs it against the app
  connecting as the non-bypass login).

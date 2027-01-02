# D1 Backup and Recovery (Cloudflare Free Plan)

## Scope

This runbook covers the five application tables in the Waddle D1 database:
`users`, `projects`, `sections`, `tasks`, and `push_subscriptions`.
Migrations are tracked separately in `d1_migrations` and shipped in `migrations/`.
Browser sessions are signed JWT cookies (`JWT_SECRET`); MCP OAuth sessions live in `OAUTH_KV`.
Restoring D1 does **not** restore KV, JWT secrets, or GitHub OAuth credentials.

All commands use Wrangler CLI and never embed secrets in shell arguments.

## Backup (remote production)

1. Confirm the target database name matches `wrangler.toml` (`database_name`).
2. Export a full D1-compatible SQL dump:

   ```bash
   node scripts/d1-backup.mjs export \
     --database <production-database-name> \
     --config wrangler.toml \
     --remote \
     --output backups/waddle-<YYYYMMDD-HHMMSS>.sql
   ```

3. Store the dump outside the Git repository with restricted permissions. It contains
   user email addresses, task contents, and Web Push subscription material.
4. Verify the dump has the `PRAGMA defer_foreign_keys=TRUE;` header and all five
   `CREATE TABLE` statements. The utility validates this automatically.

## Restore verification (disposable local D1)

The automated round-trip test uses a fresh isolated directory under `.d1-backup/`
and the disposable local database name `waddle-stage1-restore-test`. It does not
touch the production remote database or existing Cloudflare resources.

```bash
npm run db:backup:roundtrip
```

The command seeds a sample user, two projects, a section, parent/child tasks with
recurrence and notification fields, and a push subscription; exports via
`wrangler d1 export`; drops and recreates the tables in a separate disposable
local D1; applies the dump with `wrangler d1 execute --file`; and compares JSON
row snapshots for all five tables.

## Restore procedure (remote target: explicit approval required)

Restoring over a remote database is destructive. Ensure you have a fresh backup
and explicit approval before proceeding.

1. Create or identify a disposable remote D1 database for a dry run (for example,
   `waddle-stage1-restore-test`) and put its `database_id` in a separate ignored config.
2. Apply migrations to the disposable database:

   ```bash
   npx wrangler d1 migrations apply DB --remote -c <disposable-config.toml>
   ```

3. Restore the dump into the disposable database:

   ```bash
   node scripts/d1-backup.mjs restore \
     --dump backups/waddle-<YYYYMMDD-HHMMSS>.sql \
     --database <disposable-database-name> \
     --config <disposable-config.toml> \
     --remote
   ```

   The restore script clears existing application rows and migration state in a
   single cleanup file before applying the full dump; do not run it against a
   database you intend to keep untouched.

4. Verify row counts and representative records with `wrangler d1 execute --remote`.
5. Only after a successful dry run, point the deployment's `wrangler.toml` to the
   verified database, redeploy the Worker, and re-test `/health`, login, and MCP.

## Cloudflare Free Plan operational limits

- Free Plan D1 is shared with other D1 databases in the account; daily row reads,
  writes, and storage quotas apply account-wide. Avoid frequent full exports on
  a tight quota.
- `wrangler d1 export --remote` reads the entire database and can consume row
  reads. Keep backups periodic and retain only a small rolling set.
- Free Plan Workers have a 10 ms CPU limit for SSR requests. Large restore
  operations should run via Wrangler CLI, not inside a Worker request.
- A restore via `wrangler d1 execute --file` may execute multiple statements in
  one call; very large dumps may need to be split or run during a quiet window.
- D1 migrations are append-only and must not be reordered. Restoring a dump from
  an older schema into a newer Worker requires reconciling `d1_migrations` and
  applying missing migrations in order.
- Secrets (`JWT_SECRET`, `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET`, `ALLOWED_EMAILS`)
  must be re-provisioned with `wrangler secret put` if recreating the Worker;
  they are never included in SQL dumps.

## Recovery checklist

- [ ] Confirm the failure scope (D1 data, Worker deployment, KV, or secrets).
- [ ] Export a current dump before any destructive action.
- [ ] Rehearse restore on a disposable local or remote D1 database.
- [ ] Verify row counts and relational integrity (parent/child tasks, projects).
- [ ] Confirm `wrangler.toml` points to the intended D1 and KV resources.
- [ ] Redeploy and verify `/health`, GitHub sign-in, D1 reads/writes, and MCP.
- [ ] Record the incident, dump timestamp, and restored database ID without secrets.

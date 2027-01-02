# LegalPro deployment guide

This guide sets up LegalPro from an empty database to a working site, and covers updates, backups and recovery.

LegalPro has four parts:

| Part | What it is | Hosted on |
|---|---|---|
| Website | React and Vite, in `frontend/` | Netlify |
| API server | Express, TypeScript and Prisma, in `backend/` | Railway |
| Database | MySQL, 93 tables defined in `backend/prisma/schema.prisma` | Railway |
| File storage | Uploaded files, generated documents and encrypted settings | A persistent volume on the API server |

Never put passwords, keys or a real `DATABASE_URL` in this file or in any committed file. Keep them in the hosting dashboards and in the firm's password manager.

## Contents

1. [What you need](#1-what-you-need)
2. [Create the database](#2-create-the-database)
3. [Set up file storage](#3-set-up-file-storage)
4. [Set the API server variables](#4-set-the-api-server-variables)
5. [Prepare the database](#5-prepare-the-database)
6. [Deploy the API server](#6-deploy-the-api-server)
7. [Deploy the website](#7-deploy-the-website)
8. [Load the document templates](#8-load-the-document-templates)
9. [Check the installation](#9-check-the-installation)
10. [Optional services](#10-optional-services)
11. [Update an existing site](#11-update-an-existing-site)
12. [Back up and restore](#12-back-up-and-restore)
13. [Run it on your own computer](#13-run-it-on-your-own-computer)
14. [Commands that must not be used on real data](#14-commands-that-must-not-be-used-on-real-data)
15. [Troubleshooting](#15-troubleshooting)
16. [What has been checked](#16-what-has-been-checked)

For a separate test site, follow sections 2 to 9 again with its own database, volume, secrets and Netlify site. Do not share any of these with the real site.

## 1. What you need

- Node.js 20.19 or later in the 20 series, or 22.3 or later. The repository does not pin a version, so choose one in the hosting settings.
- MySQL. The current site runs MySQL 9.7.4. The migrations were written for MySQL 8.4.
- The `mysql` and `mysqldump` command-line tools, in the same version as the server or newer.
- Access to the Git repository, and accounts on Railway and Netlify or on equivalent hosts.

## 2. Create the database

Create an empty database:

```sql
CREATE DATABASE legalpro CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

The database user needs full rights on this database, including `TRIGGER` and `REFERENCES`. If binary logging is on and the user is not an administrator, MySQL refuses to create triggers (error 1419). In that case, an administrator must set `log_bin_trust_function_creators = 1` before section 5.

## 3. Set up file storage

Attach a persistent volume to the API server and point `STORAGE_ROOT` at a folder on it. Without a volume, uploaded files and generated documents are lost at the next deployment.

- For a new installation, mount the volume at `/data` and set `STORAGE_ROOT=/data/storage`.
- Do not mount a new volume over the application's own `backend/storage` folder. That hides the template files that come with the code, and older template records point to them.
- On an existing site, do not change the mount path or `STORAGE_ROOT` until the files have been copied to the new place.

The database stores the location of each file, so always back up and restore the database and this folder together.

## 4. Set the API server variables

Create each secret separately with this command:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

### Required

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` |
| `APP_ENVIRONMENT` | `production`, or `staging` for a test site. The value `demo` turns on demo mode. |
| `DEMO_MODE` | `false` |
| `DATABASE_URL` | `mysql://USER:PASSWORD@HOST:PORT/DATABASE`. URL-encode special characters in the password. |
| `CLIENT_ORIGIN` | The website address, such as `https://example.netlify.app`. Separate several with commas and put the main one first, because password reset links use the first. |
| `FRONTEND_URL` | The main website address, used in staff invitations and client portal links |
| `JWT_ACCESS_SECRET` | A secret of at least 32 characters |
| `JWT_REFRESH_SECRET` | A different secret of at least 32 characters |
| `INTEGRATIONS_ENCRYPTION_KEY` | A secret of at least 16 characters |
| `MFA_ENCRYPTION_KEY` | A separate secret for authenticator sign-in. If empty, `INTEGRATIONS_ENCRYPTION_KEY` is used. |
| `STORAGE_ROOT` | The folder from section 3 |

In production the server refuses to start if either JWT secret is shorter than 32 characters, or if `INTEGRATIONS_ENCRYPTION_KEY` is missing or shorter than 16.

### Common settings

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `5000` | Railway normally sets this itself |
| `JWT_ACCESS_EXPIRES_IN` | `15m` | How long a staff member stays signed in. The website does not renew the session, so staff must sign in again when this time ends. The firm should choose the length. |
| `JWT_REFRESH_EXPIRES_IN` | `7d` | Lifetime of the refresh token |
| `INTEGRATION_AUTO_SYNC` | on | Set to `false` until outside services are connected |
| `WORKFLOW_ESCALATIONS` | on | Hourly check for overdue tasks and stalled matters. `false` turns it off. |
| `INVITATION_EXPIRY_MINUTES` | `30` | How long a staff invitation link works |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn` or `error` |

`DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD` and `DB_NAME` are not needed when `DATABASE_URL` is set. The server's startup messages still print the `DB_*` values as "DB Target", so that line does not show which database is in use.

### Changing a key later

The keys protect saved data. After a key changes, data saved with the old key cannot be read:

| Key | What stops working |
|---|---|
| `INTEGRATIONS_ENCRYPTION_KEY` | Saved service credentials, backups made inside the application, and authenticator sign-in if `MFA_ENCRYPTION_KEY` is empty |
| `MFA_ENCRYPTION_KEY` | Authenticator sign-in. Each person must set it up again. |
| `JWT_ACCESS_SECRET` | Current sessions. If neither encryption key was set, it also protected the data above. |

Setting `INTEGRATIONS_ENCRYPTION_KEY` for the first time on a site that already has data counts as a change.

## 5. Prepare the database

Run these commands in `backend/` on a computer that can reach the database. First set `DATABASE_URL` for that terminal only.

In PowerShell:

```powershell
$env:DATABASE_URL = "mysql://USER:PASSWORD@HOST:PORT/DATABASE"
```

In Bash:

```bash
export DATABASE_URL="mysql://USER:PASSWORD@HOST:PORT/DATABASE"
```

Then run, in this order:

```bash
npm ci --include=dev
npm run prisma:generate
npm run prisma:deploy
npm run prisma:seed
npm run db:seed:stages
npm run user:create-admin
```

| Command | Result |
|---|---|
| `prisma:deploy` | Applies the 18 migrations in `backend/prisma/migrations` |
| `wording:official-forms` | Lists the official-form documents whose proposed wording still tells staff to copy figures by hand. With `-- --apply --user=<attorney email>` it saves new wording that waits for an attorney's approval |
| `prisma:seed` | Adds 5 roles, their permissions, 9 practice areas and the chart of accounts. It adds no user accounts unless `SEED_DEMO_USERS=true`. |
| `db:seed:stages` | Adds the workflow stages for each practice area |
| `user:create-admin` | Asks for an email, name and password, then creates the first Super Admin |

The password is visible while you type it. The new account gets the title "Managing Partner", the initials "EH" and a billing rate of $650, so correct these on the user's profile after signing in.

Running `prisma:seed` or `db:seed:stages` again does not create duplicates, but it does reset the names and settings of those standard records.

Confirm that all migrations are applied:

```bash
npx prisma migrate status
```

## 6. Deploy the API server

| Setting | Value |
|---|---|
| Root directory | `backend` |
| Build command | `npm ci --include=dev && npm run prisma:generate && npm run build` |
| Start command | `npm start` |
| Health check path | `/api/v1/health` |
| Number of instances | 1 |

- `--include=dev` is needed because `NODE_ENV=production` makes npm skip the TypeScript and Prisma tools that the build uses.
- Deploy the whole `backend` folder, not only `dist`. The server reads the document catalog from `src` and template files from `storage`.
- Use one instance. Scheduled jobs and rate limits run inside the server process, so a second instance would repeat jobs and reminders.

`backend/src/app.ts` always accepts requests from `https://legal-managment.netlify.app`, whatever `CLIENT_ORIGIN` says. For an installation with a different website address, remove that line.

## 7. Deploy the website

| Setting | Value |
|---|---|
| Base directory | `frontend` |
| Build command | `npm run build` |
| Publish directory | `frontend/dist` |
| `VITE_API_BASE_URL` | `https://YOUR-API-HOST/api/v1` |

> **Always set `VITE_API_BASE_URL`.** If it is missing or points to `localhost`, a production build connects to the existing live API server without any warning. A test site would then read and change real data. The built-in address is `PRODUCTION_API_FALLBACK` in `frontend/src/services/apiClient.js`; change it for a separate installation.

The address is fixed when the site is built, so deploy the website again after changing it. `frontend/public/_redirects` already sends every page address to the application.

Do not set `VITE_DEV_QUICK_LOGIN` on Netlify. `VITE_ENABLE_DEMO_LOGIN` is no longer used by the code.

## 8. Load the document templates

Sign in as the Super Admin, open **Templates & Workflows** (`/settings/templates`) and select **Sync 300-Automation Templates**. This registers the 300 catalog templates and writes their files to `STORAGE_ROOT`. Templates that already exist are not changed.

Some documents still need the firm's own wording. They show what is missing and cannot be approved until an attorney supplies it.

## 9. Check the installation

1. Open `https://YOUR-API-HOST/api/v1/health`. It should show `"status": "healthy"`, `"nodeEnv": "production"`, and `connected` for both database connections.
2. Run `SHOW TRIGGERS;` in the database. These five protect trust balances and settlements:
   - `trg_prevent_subledger_negative_balance`
   - `trg_prevent_trust_overdraft`
   - `trg_prevent_immutable_settlement_update`
   - `trg_prevent_immutable_settlement_delete`
   - `trg_verify_settlement_matter_subledger`
3. In the browser's network tools, confirm that the website calls your own API address.
4. Sign in, sign out and sign in again.
5. Upload a document, restart the API server and open the document again. This proves that the volume works.

On a test site, also run one sample matter from start to finish:

1. Create an intake, clear the conflict check and convert it to a client and a personal injury matter.
2. Enter a settlement with a cost and a lien, check the client's net amount and pay it out.
3. Open the three-way reconciliation, enter the bank balance and confirm that the variance is $0.00.
4. Generate the settlement statement and open both the Word and the PDF file.

Do not enter sample trust transactions on the real site. Trust entries are corrected with reversing entries and stay in the ledger.

## 10. Optional services

The application runs without these. `backend/.env.example` lists the variables for each one.

| Service | Variables | Notes |
|---|---|---|
| Email | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Needed for password resets and invitations, unless Microsoft 365 is connected |
| Court deadline and time review reminders | `DEADLINE_ALERTS` | `email`, `sms` or `email,sms`. Empty sends nothing. The time review reminders (noon, 4, 6 and 9 PM Mountain Time) go by e-mail only. Set it on one server only. |
| Documents drafted by a date | `DOCUMENT_DATE_TRIGGERS` | Lists the documents and the firm's own numbers, for example `CAT-012,CAT-117,CAT-219:90`. Empty drafts none. Set it on one server only. The full list is in `.env.example`. |
| Official USCIS and bankruptcy forms | none | The blank PDFs are in `backend/assets/official-forms` and must be deployed with the server. When an agency publishes a new edition, replace the file and follow the note at the top of `form-library.ts`. |
| Text messages | `TWILIO_*` | Twilio charges for each message |
| Microsoft 365, SharePoint | `AZURE_*`, `M365_WEBHOOK_SECRET`, `SHAREPOINT_*` | Email, calendar and files |
| Dropbox, Timing | `DROPBOX_*`, `TIMING_*` | |
| DocuSign, LawPay, CosmoLex, JudiciaLink | `DOCUSIGN_*`, `LAWPAY_*`, `COSMOLEX_*`, `JUDICIALINK_*` | Leave each `*_ENV` value on `demo` or `sandbox` until the firm approves live use |

For services that call back to the server, set `PUBLIC_BACKEND_URL` to the public HTTPS address of the API server and list the permitted addresses in `OAUTH_REDIRECT_ALLOWLIST`. The addresses to register with each provider are:

- Sign-in callback: `https://YOUR-API-HOST/api/v1/integrations/oauth/PROVIDER/callback`
- Webhooks: `https://YOUR-API-HOST/api/v1/integrations/webhooks/m365`, `/docusign` and `/lawpay`

## 11. Update an existing site

1. Back up the database and the storage folder (section 12).
2. In `backend/` of the new version, with `DATABASE_URL` set, list the pending migrations with `npx prisma migrate status`.
3. Read the `migration.sql` file of each pending migration, then apply them with `npm run prisma:deploy`.
4. Deploy the API server, then the website.
5. Repeat steps 1 to 4 of the first list in section 9.

If the API server is deployed without its migrations, the affected features answer with error 503, `DATABASE_UPDATE_REQUIRED`, and save nothing.

To go back, redeploy the previous version in Railway and Netlify. The latest migration, `20270102140000_add_vendor_bills`, adds two tables for Accounts Payable and account 2000. `20270102090000_add_missing_portal_sync_and_ledger_structure` adds only what a database does not have yet. The one before it, `20261228070000_attorney_approval_and_documents_hidden_by_default`, lets attorneys approve, reject and send documents, and keeps new documents hidden from the client until staff show them. The earlier migrations only add tables and columns, so the previous version keeps working with all of them. If data was damaged, restore the backup.

## 12. Back up and restore

A complete backup has three parts: the database, the `STORAGE_ROOT` folder and the keys from section 4. Store the keys separately from the other two.

Back up the database:

```bash
mysqldump --host=HOST --port=PORT --user=USER --password --single-transaction --routines --triggers --no-tablespaces --set-gtid-purged=OFF --result-file=legalpro.sql DATABASE
```

Copy the `STORAGE_ROOT` folder at the same time.

Restore into a new, empty database first, never straight over the real one:

```bash
mysql --host=HOST --port=PORT --user=USER --password NEW_DATABASE --execute="source legalpro.sql"
```

Then put the storage folder back, start a separate API server with the same keys, and repeat section 9. Practise this before the site holds real client data.

Two other backup tools exist:

- **The daily backup inside the application** (02:00 UTC) holds every table, the triggers and the storage folder in one encrypted file, `STORAGE_ROOT/backups/SNAP-….backup.enc`. It is saved on the same volume as the files, so copy it to another place as well: if the volume is lost, this backup is lost with it. It can only be opened with the `INTEGRATIONS_ENCRYPTION_KEY` of the server that made it. To restore it into a new, empty database and folder, set `RESTORE_DATABASE_URL` and `RESTORE_STORAGE_DIR` and run `npm run db:restore -- <file>` in `backend/`. With `RESTORE_TEST_DATABASE_URL` set to a separate empty database, the restore test in Settings also rebuilds the database there; without it, the test only reads the file back.
- **`npm run db:backup`** (in `backend/`) writes every table, row and trigger to one plain SQL file in `backend/backups/`. For a database that is not on this computer, add `-- --confirm-cloud`. The file is not encrypted and holds client data and password hashes, so store it safely. To prove that it restores, create a new, empty database, set `RESTORE_DATABASE_URL` to it and run `npm run db:verify-dump -- <file>`: this restores the file and compares the tables, rows, triggers and foreign keys. A file that was cut off is refused.

## 13. Run it on your own computer

You need a local MySQL server with an empty database.

1. Copy `backend/.env.example` to `backend/.env`, and set `DATABASE_URL` to the local database. Never use the real site's address here.
2. In `backend/`, run the commands from section 5, then `npm run dev`. The API server starts on port 5000.
3. Copy `frontend/.env.example` to `frontend/.env`.
4. In `frontend/`, run `npm ci`, then `npm run dev`. Open `http://localhost:3000`.

## 14. Commands that must not be used on real data

Check `DATABASE_URL` before running anything in `backend/`. These commands change or erase data:

| Command | Effect |
|---|---|
| `src/scripts/clean-database.ts` | Empties database tables |
| `npm run prisma:migrate` | A development command that can ask to reset the whole database |
| `npm run prisma:push` | Changes tables without a migration record |
| `npm test` and the `test:*` commands | Write test records |
| `seed-dusten-final-deliverables.ts`, `apply-live-db-deliverables.ts`, `test-real-db-workflows.ts` in `src/scripts` | Write sample or one-time records |

## 15. Troubleshooting

| What you see | Cause and fix |
|---|---|
| `SECURITY_CONFIG_ERROR` at startup | A secret is missing, too short or still the development default. See section 4. |
| `tsc` or `prisma` not found during the build | Development packages were skipped. Use `npm ci --include=dev`. |
| Health check answers 503 | The server cannot reach the database. Check `DATABASE_URL` and that the database is running. |
| Error 503, `DATABASE_UPDATE_REQUIRED` | A migration is pending. See section 11. |
| The browser reports a CORS error | Add the exact website address, with `https://`, to `CLIENT_ORIGIN` and restart the API server. |
| The website shows data from another site | `VITE_API_BASE_URL` was missing when the website was built. See section 7. |
| Staff are signed out during the day | `JWT_ACCESS_EXPIRES_IN` is too short for the firm. See section 4. |
| Reset or invitation links open the wrong site | Correct `FRONTEND_URL` and the first address in `CLIENT_ORIGIN`. |
| Reset or invitation emails do not arrive | Email is not set up. See section 10. |
| Files disappear after a deployment | The volume is missing or `STORAGE_ROOT` does not point to it. See section 3. |
| MySQL error 1419 during `prisma:deploy` | The database user cannot create triggers. See section 2. |
| "The role super_admin was not found" | Run `npm run prisma:seed` before `npm run user:create-admin`. |

## 16. What has been checked

On December 23, 2026, with Node.js 24.16 on Windows, using a clean copy of commit `ed22f45`:

- `npm ci --include=dev` completed for the API server with `NODE_ENV=production`.
- The API server and the website both built without errors, using packages that were already installed.
- The Prisma schema was valid.
- A website built without `VITE_API_BASE_URL` contained only the existing live API address.

Not checked in this review: sections 2 to 9 from start to finish on an empty database, the restore steps in section 12, and the current Railway and Netlify dashboard settings. Run sections 2 to 9 once on a test site before relying on this guide for a new installation.

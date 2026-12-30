# Host it yourself

[Türkçe](deployment.tr.md)

This guide uses Railway. The same variables work anywhere that can run a Docker image and PostgreSQL 18.

The app is in Turkish for now, so button and page names from the app are given here in Turkish.

**Before you open it to others, replace the placeholder texts in [src/server/legal](../src/server/legal) with your own privacy notice and consent texts.**

## Deploy to Railway

The build is defined by the `Dockerfile` in the root, which Railway finds by itself. You set up the rest once in the dashboard.

1. **Service:** Create a project and connect your fork of this repository. The first deployment fails because variables are missing; that is expected.
2. **Database:** Add PostgreSQL 18 to the project. The server creates its tables when it starts.
3. **Domain:** Choose the domain under Settings > Networking. Assistant connections are tied to this address. If it changes later, everyone has to sign in and connect their assistant again.
4. **Variables:**

   | Name | Value |
   |---|---|
   | `APP_URL` | The address of the site, starting with `https://`, without a `/` at the end |
   | `DATABASE_URL` | A reference to the variable of the same name on the Postgres service: `${{Postgres.DATABASE_URL}}`. It uses Railway's encrypted private network. Do not use the public `DATABASE_PUBLIC_URL` |
   | `BETTER_AUTH_SECRET` | The output of `openssl rand -base64 32` |
   | `CONTROLLER_NAME`, `CONTACT_EMAIL` | The name and contact address of the person or company that processes the data. Everyone can see them on `/privacy`, and people who forget their password write to this address. The server does not start without them |
   | `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` | `15`. Lets running requests finish during a deployment |

5. **Settings:** Set Healthcheck Path to `/health`; it fails when the database cannot be reached. Keep Serverless off: a sleeping service can miss Claude's 10-second time limit.
6. **Deploy.**
7. **Backups (optional):** These need Railway's Pro plan. Mention them in your `/privacy` text before turning them on. Then open Backups on the Postgres service and press **Enable PITR**; the database restarts once. See [Backup and restore](#backup-and-restore).

## Backup and restore

**Backups are not on by default** and need Railway's Pro plan. Without them, records cannot be recovered if the database is damaged or deleted. The steps below apply only if you turn backups on.

**Change the texts first.** `/privacy` ([notice.ts](../src/server/legal/notice.ts)) and the account deletion dialog must mention the backup, who keeps it, and when deleted data leaves it. Because the version of the text changes, everyone is asked for consent again. Turn backups on only after the new text is live.

Railway makes the backups; the app has no backup code of its own. With [point-in-time recovery](https://docs.railway.com/volumes/point-in-time-recovery) (PITR) on, changes are archived continuously, a full backup is made every week and the last four are kept. You can return to any moment in roughly the last four weeks. The oldest full backup gets to 28 days, so the text can safely say 35 days. The real retention must not be longer than the text says, and neither may any copy you make by hand.

**When to do this:** Only when the database is damaged or data was deleted in bulk. Everything written after the chosen moment is lost. If the site is down because of a bad deployment, go back to the previous deployment instead. If one person deleted an entry, they can restore it through their assistant.

1. **Stop writes:** Remove the running deployment of the site service (Deployments, the deployment's menu, **Remove**). This way nothing written during the restore is lost and nobody deletes their account meanwhile. Do not stop Postgres.
2. **Restore:** Under Backups on the Postgres service, pick the moment just before the damage and press **Restore to this moment**. Write that moment down with its time zone. Railway creates a **new** service called `Postgres-restored-…` and does not touch the old one.
3. **Delete the deleted accounts again:** The backup also brings back people who deleted their account after that moment. Before opening the site, run this on your computer:

   - On both Postgres services, turn on **Public Access** under Settings > Networking; the `DATABASE_PUBLIC_URL` variable then appears. Turn it off when you are done.
   - The connection goes over the internet and must be encrypted. Railway's Postgres signs its own certificate, so your computer accepts it only if it knows the root. On both services, save the contents of `/var/lib/postgresql/data/certs/root.crt` (it is not secret) as `old.crt` and `new.crt`, and add `?uselibpqcompat=true&sslmode=verify-ca&sslrootcert=/full/path/old.crt` to the end of the matching address. Do not use `sslmode=no-verify`, which turns certificate checks off.
   - The addresses contain passwords. Paste them when asked, as below, and do not write them into the command. `ESKI` means old and `YENI` means new.

   ```bash
   read -rsp "Old address: " ESKI_DATABASE_URL; export ESKI_DATABASE_URL
   ```

   ```bash
   read -rsp "New address: " YENI_DATABASE_URL; export YENI_DATABASE_URL
   ```

   ```bash
   pnpm silinenler --an 2026-12-24T10:00:00Z
   ```

   `--an` is the moment you restored to. The command only lists accounts. If the number is what you expect, run it again with `--sil <number>` at the end; it deletes only the listed accounts, and only from the new database. If the old database no longer opens, there is no way to know who had deleted their account. Those people have to delete it again from the Hesap (account) page.
4. **Point the site to the new database:** In the site service's `DATABASE_URL`, change the service name from `${{Postgres.DATABASE_URL}}` to `${{Postgres-restored-….DATABASE_URL}}`. Leave the other variables as they are; if `BETTER_AUTH_SECRET` changes, everyone is signed out and every assistant is disconnected. Deploy.
5. **Check:** `/health` returns 200. You can sign in to your own account, and the last entries before the chosen moment are there. Your assistant can answer a question. There are no `"status":500` lines in the logs. The command from step 3 reports 0.
6. **Tell people:** Entries written after that moment have to be added again. Assistant connections removed and targets changed since then are also back to their old state.
7. **Turn on backups for the new database:** This does not happen by itself. Press **Enable PITR** on the new Postgres service.
8. **Delete the old one:** Once you are sure everything is in place, and within a month at most, delete the old Postgres service and its backup storage (`Postgres-PITR`). They still hold the data of deleted accounts.

## Connect an assistant

**Claude:** Open https://claude.ai/customize/connectors and add a custom connector with the address `https://<your address>/mcp`. Leave the client ID and secret empty. Sign in or create an account on the page that opens, check that the address shown is `claude.ai`, and allow access.

**ChatGPT:** Open https://chatgpt.com/plugins, press the plus button, choose "Add custom MCP server" and enter the same address. Not every ChatGPT account has this option, and it has not been tried with a real account yet.

## Accounts and limits

Everyone can download all their data as one file, or permanently delete their account, from the Hesap page. Each person's request rate and number of records are limited, so one person going over the limit does not slow down the others. Rate limits are in `src/server/http/limits.ts`, and the record and food limits are in `src/server/services/capacity.ts`. Records kept to avoid writing the same request twice are deleted after 30 days.

## Someone forgot their password

The site does not send e-mail. The sign-in page tells people who forgot their password to write to `CONTACT_EMAIL`, and you do the rest. A link sent to the wrong person gives them the account, so the order matters:

1. **Check who is writing.** The message must come from the account's own address. Do not give a link to someone who writes from another address and says "my account is this one". Sender addresses can be faked, so a correct-looking one is not enough; the real protection is step 3.
2. **Get the link.** You need the [Railway command line tool](https://docs.railway.com/cli) on your computer, signed in with `railway login`, and the site service (not Postgres) selected with `railway link` in the project folder. The first `railway ssh` offers to register an SSH key. Replace the address at the end with the person's:

   ```bash
   railway ssh -- node /app/dist/server/new-password-link.js person@example.com
   ```

   The command runs on the server and reads the database address from the service's own variable. The link works **once** and for **24 hours**; running the command again cancels the previous link. If it says "Bu e-postayla bir hesap yok" (no account with this e-mail), it may be a typo. Ask which address they signed up with.
3. **Send it in a new message.** Type the registered address you used in the command yourself. Do not press **Reply**: the reply address may belong to someone else. Do not write the link anywhere else, and clear it from your terminal afterwards.

The person opens the link, sets a new password and is signed in. Their sessions on other devices and their assistant connections are closed, so they need to connect the assistant again. Their records are not affected.

## Logs

Every request is one line of JSON. Lines with `"event":"mcp"` show which client called which tool with which protocol version. Tool inputs, query strings and tokens are not logged.

## What to watch after a deployment

- **If unrelated people see "Kısa sürede çok fazla deneme oldu" (too many attempts) at the same time,** the `x-real-ip` header is not arriving from Railway. The sign-in limit then treats everyone as one address.
- **If claude.ai cannot connect,** first look for `/.well-known` requests with a 404 in the `"event":"http"` lines. The authorization server metadata exists only at `/.well-known/oauth-authorization-server/api/auth`; the one at the root, `/.well-known/oauth-authorization-server`, returns 404.
- **If there is also an `"event":"oauth_client_rejected"` line,** the client document did not come from one of the allowed assistants. The line shows its domain; the allowed addresses are in `src/server/assistants.ts`.

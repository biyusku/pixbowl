# Contributing

Thank you for helping. Bug reports, ideas, translations of the documentation and code are all welcome.

For anything larger than a small fix, please open an issue first so we can agree on the approach. Write issues and pull requests in English or Turkish.

## Set up

Follow [Run it locally](README.md#run-it-locally). A few things to know:

- Use `http://localhost:3000`, not `127.0.0.1`. Sign-in is tied to the name `localhost`.
- The server creates its tables and the nutrient list when it starts. Migrations also run at that point.
- `pnpm sample` creates an account with sample data and prints a one-time sign-in link. `pnpm sample yeni` gives you an empty account, to see the first steps as a new person. Neither touches other accounts.
- `docker compose down --volumes` deletes **every** local account and record, so you can start again.

## Before you open a pull request

```bash
pnpm typecheck
```

```bash
pnpm test
```

If you changed the site, also run the browser tests:

```bash
pnpm test:browser
```

Run one test command at a time: they share test databases and break each other. If your computer is short on memory, use `pnpm test --maxWorkers=2`.

Add a test for what you changed, keep one topic per pull request, and use made-up food in tests and screenshots, never anyone's real records.

## Commands

| Command | What it does |
|---|---|
| `pnpm dev` | Server (3001) and Vite (3000). Use only 3000 in the browser |
| `pnpm test` | Fast tests. The local database must be running; tests create their own databases and leave yours alone. Set `TEST_DATABASE_URL` to use another server |
| `pnpm test:browser` | Builds, then tests in real Chrome. Needs a network connection, the database and Chrome |
| `pnpm typecheck` | Types, lint, and a check for forgotten promises |
| `pnpm build`, `pnpm start` | The production version. `start` takes variables from the shell and does not read `.env` |
| `pnpm shots` | Builds and saves screenshots with sample data to `docs/ekran` |
| `pnpm db:generate <name>` | Regenerates the Better Auth schema and writes a migration to `drizzle/` |
| `pnpm prova` | Deployment rehearsal: builds the Docker image and tries it with a separate Postgres. Takes about two minutes |
| `pnpm kalabalik` | Load test with 500 accounts and half a million records in a separate database. Needs 1.5 GB of temporary space |
| `pnpm parola <e-mail>` | Prints a new password link for a local account |
| `pnpm silinenler` | Used only when [restoring a backup](docs/deployment.md#backup-and-restore) |

## Where things are

| Folder | Contents |
|---|---|
| `src/server/mcp` | The MCP tools the assistant calls |
| `src/server/services` | The rules: entries, targets, summaries, limits |
| `src/server/http` | The API for the site, sign-in and rate limits |
| `src/server/db`, `drizzle` | Schema and migrations |
| `src/web` | The React site |
| `tests` | Fast tests, and browser tests in `tests/browser` |

## Language

The app's texts and the code comments are in Turkish today. Comments in the code you add can be in English.

Some comments mention `docs/parca-*.md`, `docs/kararlar.md`, `docs/durum.md` or `docs/tasarim.md`. Those are internal notes and are not in this repository. The landing page and the legal texts of pixbowl.com are not here either; without the landing page, the root address opens the app.

## License

By contributing, you agree that your work is released under the [GNU AGPL 3.0](LICENSE).

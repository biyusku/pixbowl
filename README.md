<p align="center">
  <img src="src/web/public/share.png" width="720" alt="">
</p>

<h1 align="center">Pixbowl</h1>

<p align="center">Tell your AI assistant what you ate. See your calories, protein and vitamins.</p>

<p align="center">
  <a href="https://github.com/biyusku/pixbowl/actions/workflows/ci.yml"><img src="https://github.com/biyusku/pixbowl/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-e8590c" alt="AGPL-3.0"></a>
</p>

<p align="center">
  <a href="README.md"><img src="docs/images/flags/gb.svg" width="21" height="14" alt="">&nbsp;English</a>&nbsp;
  <a href="readme_i18n/README.tr.md"><img src="docs/images/flags/tr.svg" width="21" height="14" alt="">&nbsp;Türkçe</a>&nbsp;
  <a href="readme_i18n/README.es.md"><img src="docs/images/flags/es.svg" width="21" height="14" alt="">&nbsp;Español</a>&nbsp;
  <a href="readme_i18n/README.pt-BR.md"><img src="docs/images/flags/br.svg" width="21" height="14" alt="">&nbsp;Português</a>&nbsp;
  <a href="readme_i18n/README.fr.md"><img src="docs/images/flags/fr.svg" width="21" height="14" alt="">&nbsp;Français</a>&nbsp;
  <a href="readme_i18n/README.de.md"><img src="docs/images/flags/de.svg" width="21" height="14" alt="">&nbsp;Deutsch</a>
</p>

<p align="center"><b><a href="https://pixbowl.com">Open pixbowl.com</a></b></p>

<p align="center">
  <img src="docs/images/today.png" width="31%" alt="Today: calories, macros, water and what needs attention">
  <img src="docs/images/week.png" width="31%" alt="Week: daily average and a nutrient heatmap">
  <img src="docs/images/history.png" width="31%" alt="History: what changed and who changed it">
</p>

Pixbowl is a free, open-source nutrition diary you fill in by talking to **Claude** or **ChatGPT**. The assistant works out the numbers and saves them through a remote [MCP](https://modelcontextprotocol.io) server. The site shows your day, your week and what you are missing.

> [!NOTE]
> The app itself is in Turkish for now; the texts in the screenshots are translated. English, Spanish, Portuguese, French and German are planned.

## Features

- **Log by chatting.** “Two eggs, a slice of bread and tea” is enough. No barcode, no food database to dig through.
- **24 nutrients, not just calories.** Vitamins, minerals, fibre and sodium, each compared with your own target. When data is missing, it says so instead of showing zero.
- **Targets made for you.** Calculated from your age, sex, body and goal. You can change every one of them.
- **It remembers your usuals.** The assistant saves what you eat often, so next time “one portion” is enough.
- **Water.** One tap on the site, or just say it.
- **A history you can check.** See what changed, when, and whether it was you, Claude or ChatGPT. Deleted entries can be restored.
- **Your data stays yours.** Download everything as one file, or delete your account for good.
- **Easy to host yourself.** One Node service and one PostgreSQL database.

## How it works

1. Create an account on [pixbowl.com](https://pixbowl.com) or on your own server.
2. Add `https://pixbowl.com/mcp` to your assistant as a custom connector. A free Claude account is enough. In ChatGPT, the option is not available on every account.
3. Tell it what you ate.

Values are mostly estimates and are not medical advice.

## Run it locally

You need Node 22.12 or a later 22 release, pnpm 12 and Docker.

```bash
git clone https://github.com/biyusku/pixbowl.git
cd pixbowl
pnpm install
docker compose up -d --wait
cp .env.example .env
openssl rand -base64 32
```

Put the output of the last command into `.env` as `BETTER_AUTH_SECRET`, then:

```bash
pnpm dev
```

The site opens at <http://localhost:3000>. To see it filled with sample data, run `pnpm sample` in a second terminal while the server is running.

## Host it yourself

The `Dockerfile` in the root is all you need besides PostgreSQL 18. The step-by-step guide, including variables, backups and password resets, is in [docs/deployment.md](docs/deployment.md).

**Before you open it to others, write your own privacy notice and consent texts.** The ones in [`src/server/legal`](src/server/legal) are placeholders.

## Built with

[TypeScript](https://www.typescriptlang.org), [Hono](https://hono.dev), [Better Auth](https://better-auth.com), [MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk), [Drizzle](https://orm.drizzle.team), [PostgreSQL](https://www.postgresql.org), [React](https://react.dev), [Vite](https://vite.dev), [Tailwind CSS](https://tailwindcss.com)

## Contributing

Bug reports, ideas and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md). Please report security problems privately, as described in [SECURITY.md](SECURITY.md).

## License

© 2027 birusk. Released under the [GNU AGPL 3.0](LICENSE). You may use, change and host it. If you offer a changed version to others, you must give its users the source code under the same license.

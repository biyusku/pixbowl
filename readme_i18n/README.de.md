<p align="center">
  <img src="../src/web/public/share.png" width="720" alt="">
</p>

<h1 align="center">Pixbowl</h1>

<p align="center">Sag deinem KI-Assistenten, was du gegessen hast. Sieh deine Kalorien, Proteine und Vitamine.</p>

<p align="center">
  <a href="https://github.com/biyusku/pixbowl/actions/workflows/ci.yml"><img src="https://github.com/biyusku/pixbowl/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="../LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-e8590c" alt="AGPL-3.0"></a>
</p>

<p align="center">
  <a href="../README.md"><img src="../docs/images/flags/gb.svg" width="21" height="14" alt="">&nbsp;English</a>&nbsp;
  <a href="README.tr.md"><img src="../docs/images/flags/tr.svg" width="21" height="14" alt="">&nbsp;Türkçe</a>&nbsp;
  <a href="README.es.md"><img src="../docs/images/flags/es.svg" width="21" height="14" alt="">&nbsp;Español</a>&nbsp;
  <a href="README.pt-BR.md"><img src="../docs/images/flags/br.svg" width="21" height="14" alt="">&nbsp;Português</a>&nbsp;
  <a href="README.fr.md"><img src="../docs/images/flags/fr.svg" width="21" height="14" alt="">&nbsp;Français</a>&nbsp;
  <a href="README.de.md"><img src="../docs/images/flags/de.svg" width="21" height="14" alt="">&nbsp;Deutsch</a>
</p>

<p align="center"><b><a href="https://pixbowl.com">pixbowl.com öffnen</a></b></p>

<p align="center">
  <img src="../docs/images/today.png" width="31%" alt="Heute: Kalorien, Makros, Wasser und Auffälliges">
  <img src="../docs/images/week.png" width="31%" alt="Woche: Tagesdurchschnitt und Nährstoff-Heatmap">
  <img src="../docs/images/history.png" width="31%" alt="Verlauf: was sich geändert hat und durch wen">
</p>

Pixbowl ist ein kostenloses Open-Source-Ernährungstagebuch, das du im Gespräch mit **Claude** oder **ChatGPT** führst. Der Assistent berechnet die Werte und speichert sie über einen entfernten [MCP](https://modelcontextprotocol.io)-Server. Die Website zeigt deinen Tag, deine Woche und was dir fehlt.

> [!NOTE]
> Die App gibt es bisher nur auf Türkisch; die Texte in den Screenshots wurden ins Englische übersetzt. Englisch, Spanisch, Portugiesisch, Französisch und Deutsch sind geplant.

## Funktionen

- **Eintragen per Chat.** „Zwei Eier, eine Scheibe Brot und Tee“ genügt. Kein Barcode, kein Suchen in Lebensmittellisten.
- **24 Nährstoffe, nicht nur Kalorien.** Vitamine, Mineralstoffe, Ballaststoffe und Natrium, jeweils im Vergleich zu deinem eigenen Ziel. Fehlen Daten, steht das da, statt einer Null.
- **Ziele, die zu dir passen.** Berechnet aus Alter, Geschlecht, Körperdaten und Vorhaben. Du kannst jedes einzelne ändern.
- **Merkt sich, was du oft isst.** Der Assistent speichert häufige Speisen, beim nächsten Mal reicht „eine Portion“.
- **Wasser.** Ein Tipp auf der Website, oder sag es einfach.
- **Ein Verlauf zum Nachprüfen.** Sieh, was sich wann geändert hat und ob du es warst, Claude oder ChatGPT. Gelöschte Einträge lassen sich wiederherstellen.
- **Deine Daten gehören dir.** Lade alles als eine Datei herunter oder lösche dein Konto endgültig.
- **Leicht selbst zu hosten.** Ein Node-Dienst und eine PostgreSQL-Datenbank.

## So funktioniert es

1. Erstelle ein Konto auf [pixbowl.com](https://pixbowl.com) oder auf deinem eigenen Server.
2. Füge `https://pixbowl.com/mcp` in deinem Assistenten als eigenen Connector hinzu. Ein kostenloses Claude-Konto reicht. In ChatGPT gibt es die Option nicht in jedem Konto.
3. Sag ihm, was du gegessen hast.

Die meisten Werte sind Schätzungen und kein medizinischer Rat.

## Lokal starten

Du brauchst Node 22.12 oder eine neuere 22er-Version, pnpm 12 und Docker.

```bash
git clone https://github.com/biyusku/pixbowl.git
cd pixbowl
pnpm install
docker compose up -d --wait
cp .env.example .env
openssl rand -base64 32
```

Trage die Ausgabe des letzten Befehls in `.env` als `BETTER_AUTH_SECRET` ein, dann:

```bash
pnpm dev
```

Die Website öffnet sich unter <http://localhost:3000>. Mit Beispieldaten siehst du sie, wenn du bei laufendem Server in einem zweiten Terminal `pnpm sample` ausführst.

## Selbst hosten

Außer PostgreSQL 18 brauchst du nur das `Dockerfile` im Hauptverzeichnis. Die Schritt-für-Schritt-Anleitung mit Variablen, Backups und Passwort-Zurücksetzen steht in [docs/deployment.md](../docs/deployment.md) (auf Englisch).

**Schreibe eigene Datenschutz- und Einwilligungstexte, bevor du es für andere öffnest.** Die Texte in [`src/server/legal`](../src/server/legal) sind nur Platzhalter.

## Technik

[TypeScript](https://www.typescriptlang.org), [Hono](https://hono.dev), [Better Auth](https://better-auth.com), [MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk), [Drizzle](https://orm.drizzle.team), [PostgreSQL](https://www.postgresql.org), [React](https://react.dev), [Vite](https://vite.dev), [Tailwind CSS](https://tailwindcss.com)

## Mitmachen

Fehlermeldungen, Ideen und Pull Requests sind willkommen. Fang mit [CONTRIBUTING.md](../CONTRIBUTING.md) an. Sicherheitslücken melde bitte vertraulich, wie in [SECURITY.md](../SECURITY.md) beschrieben.

## Lizenz

© 2027 birusk. Veröffentlicht unter der [GNU AGPL 3.0](../LICENSE). Du darfst es nutzen, ändern und hosten. Bietest du anderen eine geänderte Version an, musst du deren Nutzern den Quellcode unter derselben Lizenz geben.

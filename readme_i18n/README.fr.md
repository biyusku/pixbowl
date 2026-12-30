<p align="center">
  <img src="../src/web/public/share.png" width="720" alt="">
</p>

<h1 align="center">Pixbowl</h1>

<p align="center">Dites à votre assistant IA ce que vous avez mangé. Voyez vos calories, vos protéines et vos vitamines.</p>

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

<p align="center"><b><a href="https://pixbowl.com">Ouvrir pixbowl.com</a></b></p>

<p align="center">
  <img src="../docs/images/today.png" width="31%" alt="Aujourd’hui : calories, macros, eau et points à surveiller">
  <img src="../docs/images/week.png" width="31%" alt="Semaine : moyenne quotidienne et carte de chaleur des nutriments">
  <img src="../docs/images/history.png" width="31%" alt="Historique : ce qui a changé et par qui">
</p>

Pixbowl est un journal alimentaire gratuit et open source que vous remplissez en parlant à **Claude** ou à **ChatGPT**. L’assistant calcule les valeurs et les enregistre via un serveur [MCP](https://modelcontextprotocol.io) distant. Le site affiche votre journée, votre semaine et ce qui vous manque.

> [!NOTE]
> Pour l’instant, l’application n’existe qu’en turc ; les textes des captures d’écran ont été traduits en anglais. L’anglais, l’espagnol, le portugais, le français et l’allemand sont prévus.

## Fonctionnalités

- **Notez vos repas en discutant.** « Deux œufs, une tranche de pain et un thé » suffit. Pas de code-barres, pas de base d’aliments à fouiller.
- **24 nutriments, pas seulement les calories.** Vitamines, minéraux, fibres et sodium, chacun comparé à votre propre objectif. Quand une donnée manque, c’est indiqué au lieu d’afficher zéro.
- **Des objectifs adaptés.** Calculés selon votre âge, votre sexe, votre corps et votre but. Vous pouvez tous les modifier.
- **Vos habitudes sont retenues.** L’assistant enregistre ce que vous mangez souvent ; la fois suivante, « une portion » suffit.
- **L’eau.** Un geste sur le site, ou dites-le simplement.
- **Un historique vérifiable.** Voyez ce qui a changé, quand, et si c’était vous, Claude ou ChatGPT. Les entrées supprimées peuvent être restaurées.
- **Vos données restent les vôtres.** Téléchargez tout dans un seul fichier ou supprimez définitivement votre compte.
- **Facile à héberger.** Un service Node et une base PostgreSQL.

## Comment ça marche

1. Créez un compte sur [pixbowl.com](https://pixbowl.com) ou sur votre propre serveur.
2. Ajoutez `https://pixbowl.com/mcp` à votre assistant comme connecteur personnalisé. Un compte Claude gratuit suffit. Dans ChatGPT, l’option n’est pas disponible sur tous les comptes.
3. Dites-lui ce que vous avez mangé.

La plupart des valeurs sont des estimations et ne constituent pas un avis médical.

## Lancer en local

Il vous faut Node 22.12 ou une version 22 plus récente, pnpm 12 et Docker.

```bash
git clone https://github.com/biyusku/pixbowl.git
cd pixbowl
pnpm install
docker compose up -d --wait
cp .env.example .env
openssl rand -base64 32
```

Copiez le résultat de la dernière commande dans `.env`, comme valeur de `BETTER_AUTH_SECRET`, puis :

```bash
pnpm dev
```

Le site s’ouvre sur <http://localhost:3000>. Pour le voir avec des données d’exemple, lancez `pnpm sample` dans un second terminal pendant que le serveur tourne.

## L’héberger vous-même

En dehors de PostgreSQL 18, le `Dockerfile` à la racine suffit. Le guide pas à pas (variables, sauvegardes, réinitialisation de mot de passe) se trouve dans [docs/deployment.md](../docs/deployment.md) (en anglais).

**Avant de l’ouvrir à d’autres, rédigez votre propre politique de confidentialité et vos textes de consentement.** Ceux de [`src/server/legal`](../src/server/legal) ne sont que des modèles.

## Technologies

[TypeScript](https://www.typescriptlang.org), [Hono](https://hono.dev), [Better Auth](https://better-auth.com), [MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk), [Drizzle](https://orm.drizzle.team), [PostgreSQL](https://www.postgresql.org), [React](https://react.dev), [Vite](https://vite.dev), [Tailwind CSS](https://tailwindcss.com)

## Contribuer

Signalements de bugs, idées et pull requests sont les bienvenus. Commencez par [CONTRIBUTING.md](../CONTRIBUTING.md). Signalez les failles de sécurité en privé, comme indiqué dans [SECURITY.md](../SECURITY.md).

## Licence

© 2027 birusk. Publié sous [GNU AGPL 3.0](../LICENSE). Vous pouvez l’utiliser, le modifier et l’héberger. Si vous proposez une version modifiée à d’autres, vous devez fournir le code source à ses utilisateurs sous la même licence.

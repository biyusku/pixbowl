<p align="center">
  <img src="../src/web/public/share.png" width="720" alt="">
</p>

<h1 align="center">Pixbowl</h1>

<p align="center">Cuéntale a tu asistante de IA lo que has comido. Mira tus calorías, proteínas y vitaminas.</p>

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

<p align="center"><b><a href="https://pixbowl.com">Abrir pixbowl.com</a></b></p>

<p align="center">
  <img src="../docs/images/today.png" width="31%" alt="Hoy: calorías, macros, agua y lo que requiere atención">
  <img src="../docs/images/week.png" width="31%" alt="Semana: media diaria y mapa de calor de nutrientes">
  <img src="../docs/images/history.png" width="31%" alt="Historial: qué cambió y quién lo cambió">
</p>

Pixbowl es un diario de nutrición gratuito y de código abierto que rellenas hablando con **Claude** o **ChatGPT**. El asistente calcula los valores y los guarda a través de un servidor [MCP](https://modelcontextprotocol.io) remoto. La web te muestra tu día, tu semana y lo que te falta.

> [!NOTE]
> Por ahora la aplicación está solo en turco; los textos de las capturas están traducidos al inglés. Están previstos el inglés, el español, el portugués, el francés y el alemán.

## Funciones

- **Registra conversando.** Basta con «dos huevos, una rebanada de pan y té». Sin códigos de barras ni bases de datos de alimentos.
- **24 nutrientes, no solo calorías.** Vitaminas, minerales, fibra y sodio, cada uno comparado con tu propio objetivo. Si falta un dato, lo indica en lugar de mostrar cero.
- **Objetivos a tu medida.** Se calculan según tu edad, sexo, cuerpo y meta. Puedes cambiarlos todos.
- **Recuerda lo que sueles comer.** El asistente guarda lo que comes a menudo; la próxima vez basta con decir «una porción».
- **Agua.** Un toque en la web, o simplemente dilo.
- **Un historial que puedes revisar.** Mira qué cambió, cuándo y si fuiste tú, Claude o ChatGPT. Los registros borrados se pueden recuperar.
- **Tus datos son tuyos.** Descárgalo todo en un archivo o elimina tu cuenta para siempre.
- **Fácil de alojar.** Un servicio de Node y una base de datos PostgreSQL.

## Cómo funciona

1. Crea una cuenta en [pixbowl.com](https://pixbowl.com) o en tu propio servidor.
2. Añade `https://pixbowl.com/mcp` a tu asistente como conector personalizado. Basta con una cuenta gratuita de Claude. En ChatGPT, la opción no está disponible en todas las cuentas.
3. Dile lo que has comido.

La mayoría de los valores son estimaciones y no constituyen consejo médico.

## Ejecutarlo en local

Necesitas Node 22.12 o una versión 22 posterior, pnpm 12 y Docker.

```bash
git clone https://github.com/biyusku/pixbowl.git
cd pixbowl
pnpm install
docker compose up -d --wait
cp .env.example .env
openssl rand -base64 32
```

Pon la salida del último comando en `.env` como `BETTER_AUTH_SECRET` y después:

```bash
pnpm dev
```

La web se abre en <http://localhost:3000>. Para verla con datos de ejemplo, ejecuta `pnpm sample` en otra terminal con el servidor en marcha.

## Alojarlo tú mismo

Aparte de PostgreSQL 18, solo necesitas el `Dockerfile` de la raíz. La guía paso a paso, con variables, copias de seguridad y cambio de contraseñas, está en [docs/deployment.md](../docs/deployment.md) (en inglés).

**Antes de abrirlo a otras personas, escribe tu propio aviso de privacidad y tus textos de consentimiento.** Los de [`src/server/legal`](../src/server/legal) son solo plantillas.

## Hecho con

[TypeScript](https://www.typescriptlang.org), [Hono](https://hono.dev), [Better Auth](https://better-auth.com), [MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk), [Drizzle](https://orm.drizzle.team), [PostgreSQL](https://www.postgresql.org), [React](https://react.dev), [Vite](https://vite.dev), [Tailwind CSS](https://tailwindcss.com)

## Contribuir

Se agradecen los avisos de errores, las ideas y los pull requests. Empieza por [CONTRIBUTING.md](../CONTRIBUTING.md). Informa de los problemas de seguridad en privado, como se explica en [SECURITY.md](../SECURITY.md).

## Licencia

© 2027 birusk. Publicado bajo la [GNU AGPL 3.0](../LICENSE). Puedes usarlo, modificarlo y alojarlo. Si ofreces a otros una versión modificada, debes facilitar a sus usuarios el código fuente con la misma licencia.

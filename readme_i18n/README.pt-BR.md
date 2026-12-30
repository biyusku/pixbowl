<p align="center">
  <img src="../src/web/public/share.png" width="720" alt="">
</p>

<h1 align="center">Pixbowl</h1>

<p align="center">Conte ao seu assistente de IA o que você comeu. Veja suas calorias, proteínas e vitaminas.</p>

<p align="center">
  <a href="https://github.com/biyusku/pixbowl/actions/workflows/ci.yml"><img src="https://github.com/biyusku/pixbowl/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="../LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-e8590c" alt="AGPL-3.0"></a>
</p>

<p align="center">
  <a href="../README.md"><img src="../docs/images/flags/gb.svg" width="21" height="14" alt=""> English</a>&nbsp;&nbsp;
  <a href="README.tr.md"><img src="../docs/images/flags/tr.svg" width="21" height="14" alt=""> Türkçe</a>&nbsp;&nbsp;
  <a href="README.es.md"><img src="../docs/images/flags/es.svg" width="21" height="14" alt=""> Español</a>&nbsp;&nbsp;
  <a href="README.pt-BR.md"><img src="../docs/images/flags/br.svg" width="21" height="14" alt=""> Português</a>&nbsp;&nbsp;
  <a href="README.fr.md"><img src="../docs/images/flags/fr.svg" width="21" height="14" alt=""> Français</a>&nbsp;&nbsp;
  <a href="README.de.md"><img src="../docs/images/flags/de.svg" width="21" height="14" alt=""> Deutsch</a>
</p>

<p align="center"><b><a href="https://pixbowl.com">Abrir pixbowl.com</a></b></p>

<p align="center">
  <img src="../docs/images/today.png" width="31%" alt="Hoje: calorias, macros, água e o que merece atenção">
  <img src="../docs/images/week.png" width="31%" alt="Semana: média diária e mapa de calor dos nutrientes">
  <img src="../docs/images/history.png" width="31%" alt="Histórico: o que mudou e quem mudou">
</p>

O Pixbowl é um diário de nutrição gratuito e de código aberto que você preenche conversando com o **Claude** ou o **ChatGPT**. O assistente calcula os valores e os salva por um servidor [MCP](https://modelcontextprotocol.io) remoto. O site mostra seu dia, sua semana e o que está faltando.

> [!NOTE]
> Por enquanto o aplicativo está apenas em turco; os textos das capturas de tela foram traduzidos para o inglês. Inglês, espanhol, português, francês e alemão estão planejados.

## Recursos

- **Registre conversando.** “Dois ovos, uma fatia de pão e chá” já basta. Sem código de barras e sem procurar em listas de alimentos.
- **24 nutrientes, não só calorias.** Vitaminas, minerais, fibras e sódio, cada um comparado com a sua própria meta. Quando falta um dado, ele avisa em vez de mostrar zero.
- **Metas feitas para você.** Calculadas a partir da sua idade, sexo, corpo e objetivo. Você pode mudar todas elas.
- **Lembra do que você sempre come.** O assistente salva o que você come com frequência; na próxima vez, basta dizer “uma porção”.
- **Água.** Um toque no site, ou é só falar.
- **Um histórico que dá para conferir.** Veja o que mudou, quando, e se foi você, o Claude ou o ChatGPT. Registros apagados podem ser recuperados.
- **Seus dados são seus.** Baixe tudo em um único arquivo ou exclua sua conta de vez.
- **Fácil de hospedar.** Um serviço Node e um banco de dados PostgreSQL.

## Como funciona

1. Crie uma conta em [pixbowl.com](https://pixbowl.com) ou no seu próprio servidor.
2. Adicione `https://pixbowl.com/mcp` ao seu assistente como conector personalizado. Uma conta gratuita do Claude é suficiente. No ChatGPT, a opção não está disponível em todas as contas.
3. Conte o que você comeu.

A maioria dos valores é estimada e não substitui orientação médica.

## Rodar localmente

Você precisa do Node 22.12 ou de uma versão 22 mais nova, do pnpm 12 e do Docker.

```bash
git clone https://github.com/biyusku/pixbowl.git
cd pixbowl
pnpm install
docker compose up -d --wait
cp .env.example .env
openssl rand -base64 32
```

Coloque a saída do último comando no `.env` como `BETTER_AUTH_SECRET` e depois:

```bash
pnpm dev
```

O site abre em <http://localhost:3000>. Para vê-lo com dados de exemplo, rode `pnpm sample` em outro terminal com o servidor ligado.

## Hospedar por conta própria

Além do PostgreSQL 18, basta o `Dockerfile` da raiz. O passo a passo, com variáveis, backups e redefinição de senha, está em [docs/deployment.md](../docs/deployment.md) (em inglês).

**Antes de abrir para outras pessoas, escreva seu próprio aviso de privacidade e seus textos de consentimento.** Os de [`src/server/legal`](../src/server/legal) são apenas modelos.

## Feito com

[TypeScript](https://www.typescriptlang.org), [Hono](https://hono.dev), [Better Auth](https://better-auth.com), [MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk), [Drizzle](https://orm.drizzle.team), [PostgreSQL](https://www.postgresql.org), [React](https://react.dev), [Vite](https://vite.dev), [Tailwind CSS](https://tailwindcss.com)

## Contribuir

Relatos de erros, ideias e pull requests são bem-vindos. Comece pelo [CONTRIBUTING.md](../CONTRIBUTING.md). Informe problemas de segurança em particular, como descrito em [SECURITY.md](../SECURITY.md).

## Licença

© 2027 birusk. Publicado sob a [GNU AGPL 3.0](../LICENSE). Você pode usar, modificar e hospedar. Se oferecer uma versão modificada a outras pessoas, deve fornecer o código-fonte aos usuários dela sob a mesma licença.

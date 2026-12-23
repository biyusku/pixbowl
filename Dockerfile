# Railway kökteki Dockerfile'ı kendiliğinden kullanır.
FROM node:22-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build && CI=true pnpm prune --prod

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/drizzle ./drizzle
COPY --from=build /app/dist ./dist
# Sunucu diske yazmaz, veri Postgres'tedir; dosyalar root'undur ve okunur.
USER node
CMD ["node", "--enable-source-maps", "dist/server/main.js"]

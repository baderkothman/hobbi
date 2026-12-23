# syntax=docker/dockerfile:1.7
#
# Hobbi API production image (DEPLOYMENT.md). Build from the repository root so the workspace
# packages and the single lockfile are available:
#
#   docker build -f apps/api/Dockerfile -t hobbi-api .
#
# Runs as a non-root user, listens on $PORT (Railway injects it), and ships only the API's
# production dependencies. Migrations run as a separate step: `pnpm --filter api db:migrate` locally,
# or `node dist/database/migrate.js` inside this image (Railway pre-deploy command).

ARG NODE_IMAGE=node:24.18.0-bookworm-slim@sha256:6f7b03f7c2c8e2e784dcf9295400527b9b1270fd37b7e9a7285cf83b6951452d

FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
# pnpm version comes from the root package.json `packageManager` field.
RUN corepack enable

FROM base AS build
WORKDIR /repo
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter "api..."
RUN pnpm --filter "api..." build
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm --filter api deploy --prod --legacy /out

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    PORT=3002
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 3002
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 3002) + '/health/live').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "dist/main.js"]

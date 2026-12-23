# syntax=docker/dockerfile:1
# Multi-stage build: compile everything in a throwaway stage, ship only what runs.
FROM node:26-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS build
WORKDIR /repo
RUN npm install --global pnpm@12.29.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
# The root "prepare" script exits immediately when there is no .git directory.
COPY scripts/prepare-hooks.mjs scripts/
# Build scripts are skipped except for the packages allowed in pnpm-workspace.yaml.
RUN pnpm install --frozen-lockfile
COPY tsconfig.base.json ./
COPY packages packages
COPY apps apps
RUN pnpm --filter @lienzo/web build \
 && pnpm --filter @lienzo/server build \
 && pnpm --filter @lienzo/server deploy --prod --legacy /out/server

FROM node:26-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    WEB_DIST=/app/web \
    MIGRATIONS_DIR=/app/migrations
# Apply pending Debian security fixes, and drop npm, npx and corepack: the app never needs a package
# manager at run time, and their bundled dependencies are the main source of scanner findings.
RUN apt-get update \
 && apt-get upgrade -y --no-install-recommends \
 && rm -rf /var/lib/apt/lists/* /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn*
WORKDIR /app
COPY --from=build /out/server/node_modules ./node_modules
COPY --from=build /repo/apps/server/dist ./dist
COPY --from=build /repo/apps/server/migrations ./migrations
COPY --from=build /repo/apps/web/dist ./web
# The image runs as the unprivileged `node` user and writes nothing to its own file system.
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/auth/me').then(() => process.exit(0), () => process.exit(1))"]
CMD ["node", "dist/index.mjs"]

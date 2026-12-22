# syntax=docker/dockerfile:1
# The API's image (part 20, ADR 0057). Built from the repository's root:
#   docker build --file apps/api/Dockerfile --tag herbal-api .
# It runs as the user "node", never root, listens on 3000, and keeps the
# uploaded images and the photos sent with returns in /data. Its settings
# come from the environment; no .env goes into it (.dockerignore).

# Node 24.24.0 on Alpine 3.25, pinned to its digest (published 2026-12-16).
ARG NODE_IMAGE=node:24.24.0-alpine3.25@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f

# pnpm, and every package's manifest, so the workspace is whole.
FROM ${NODE_IMAGE} AS workspace
ENV CI=true
RUN npm install --global --ignore-scripts pnpm@12.14.0
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/admin/package.json apps/admin/
COPY apps/web/package.json apps/web/
COPY packages/design/package.json packages/design/

# The build, with the tools to make it.
FROM workspace AS build
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir /pnpm/store --filter api
COPY apps/api apps/api
WORKDIR /repo/apps/api
# The database client is made from the schema alone: no database is reached.
RUN DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build \
      pnpm exec prisma generate --config prisma7.config.ts \
 && pnpm build \
 && find dist -name '*.map' -delete

# The migrations, then the running API's rights (deploy/compose.yml): run
# once before each start, as the tables' owner.
#   docker build --file apps/api/Dockerfile --target migrate --tag herbal-migrate .
FROM build AS migrate
COPY deploy/postgres/grants.sql prisma/grants.sql
USER node
CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy --config prisma7.config.ts && ./node_modules/.bin/prisma db execute --config prisma7.config.ts --file prisma/grants.sql"]

# Only what the API needs to run.
FROM workspace AS runtime-packages
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir /pnpm/store --filter api --prod

FROM ${NODE_IMAGE}
ENV NODE_ENV=production \
    API_HOST=0.0.0.0 \
    API_PORT=3000 \
    MEDIA_DIR=/data/media \
    PRIVATE_MEDIA_DIR=/data/private
WORKDIR /app
COPY --from=runtime-packages /repo/node_modules node_modules
COPY --from=runtime-packages /repo/apps/api/node_modules apps/api/node_modules
COPY --from=build /repo/apps/api/package.json apps/api/
COPY --from=build /repo/apps/api/assets apps/api/assets
COPY --from=build /repo/apps/api/dist apps/api/dist
RUN mkdir -p /data/media /data/private \
 && chown node:node /data/media /data/private
WORKDIR /app/apps/api
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]

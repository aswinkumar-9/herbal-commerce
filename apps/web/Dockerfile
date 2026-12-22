# syntax=docker/dockerfile:1
# The customer website's image (part 20, ADR 0057). Built from the
# repository's root:
#   docker build --file apps/web/Dockerfile --tag herbal-web .
# It runs `pnpm web:start` as the user "node", never root, on port 3001.
# Its settings come from the environment (app/config.server.ts); in
# production WEB_SESSION_SECRET must be set.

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

# The build, with the design system, and the checks of `pnpm web:build`.
FROM workspace AS build
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir /pnpm/store --filter "web..."
COPY packages/design packages/design
COPY apps/web apps/web
RUN pnpm --filter web build

# Only what the server needs to run. The design system is already inside
# the build.
FROM workspace AS runtime-packages
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir /pnpm/store --filter web --prod

FROM ${NODE_IMAGE}
ENV NODE_ENV=production \
    WEB_HOST=0.0.0.0 \
    WEB_PORT=3001
WORKDIR /app
COPY --from=runtime-packages /repo/node_modules node_modules
COPY --from=runtime-packages /repo/apps/web/node_modules apps/web/node_modules
COPY --from=build /repo/apps/web/package.json /repo/apps/web/server.ts apps/web/
COPY --from=build /repo/apps/web/server apps/web/server
COPY --from=build /repo/apps/web/app apps/web/app
COPY --from=build /repo/apps/web/build apps/web/build
WORKDIR /app/apps/web
USER node
EXPOSE 3001
CMD ["node", "server.ts", "--production"]

# syntax=docker/dockerfile:1
# The admin console's image (part 20, ADR 0057). Built from the
# repository's root, with the API's MEDIA_BASE_URL, the only other address
# the console's policy allows:
#   docker build --file apps/admin/Dockerfile \
#     --build-arg ADMIN_MEDIA_BASE_URL=https://api.example.com/media \
#     --tag herbal-admin .
# Caddy serves the built files on port 8080 as the user "nobody", never
# root, with the headers of `pnpm admin:preview` (Caddyfile).

# Node 24.24.0 on Alpine 3.25, pinned to its digest (published 2026-12-16).
ARG NODE_IMAGE=node:24.24.0-alpine3.25@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f
# Caddy 2.11.9 on Alpine, pinned to its digest (published 2026-11-13).
ARG CADDY_IMAGE=caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0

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

# The build, with its checks (`pnpm admin:build`), and its headers for Caddy.
FROM workspace AS build
ARG ADMIN_MEDIA_BASE_URL
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir /pnpm/store --filter "admin..."
COPY packages/design packages/design
COPY apps/admin apps/admin
WORKDIR /repo/apps/admin
RUN if [ -z "$ADMIN_MEDIA_BASE_URL" ]; then \
      echo "Set the build argument ADMIN_MEDIA_BASE_URL to the API's MEDIA_BASE_URL." >&2; \
      exit 1; \
    fi \
 && pnpm build \
 && node scripts/caddy-headers.mjs "$ADMIN_MEDIA_BASE_URL" > /repo/headers.caddy

FROM ${CADDY_IMAGE}
# Port 8080 needs no privilege, so Caddy's own is dropped: with it, Caddy
# can't start where every capability is taken away.
RUN setcap -r /usr/bin/caddy
ENV XDG_CONFIG_HOME=/tmp/caddy/config \
    XDG_DATA_HOME=/tmp/caddy/data
COPY apps/admin/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/headers.caddy /etc/caddy/headers.caddy
COPY --from=build /repo/apps/admin/dist /srv
USER nobody
EXPOSE 8080

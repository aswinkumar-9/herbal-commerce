# syntax=docker/dockerfile:1
# The shop's front door (part 20, ADR 0057): Caddy, with the Caddyfile
# beside this file, run as the user "nobody", never root. Ports 80 and 443
# need no privilege inside its container (deploy/compose.yml), so Caddy's
# own is dropped: with it, Caddy can't start where every capability is
# taken away.

# Caddy 2.11.9 on Alpine, pinned to its digest (published 2026-11-13).
ARG CADDY_IMAGE=caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0

FROM ${CADDY_IMAGE}
RUN setcap -r /usr/bin/caddy \
 && mkdir -p /caddy/data /caddy/config \
 && chown -R nobody:nobody /caddy
# The certificates live in /caddy/data, a volume.
ENV XDG_DATA_HOME=/caddy/data \
    XDG_CONFIG_HOME=/caddy/config
COPY Caddyfile /etc/caddy/Caddyfile
USER nobody
EXPOSE 80 443 443/udp

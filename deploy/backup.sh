#!/bin/sh
# Backs up the shop (part 20, ADR 0057): the database and the photos, each
# encrypted to the backup key's public half (BACKUP_AGE_RECIPIENTS), into
# BACKUP_DIR, keeping the last BACKUP_KEEP. Only the key's private half
# opens them, and it is never kept on the server. Each night, from cron:
#   15 2 * * * /srv/herbal-commerce/deploy/backup.sh >>/var/log/herbal-backup.log 2>&1
set -eu
cd "$(dirname "$0")/.."
export COMPOSE_FILE="${COMPOSE_FILE:-deploy/compose.yml}"
export COMPOSE_ENV_FILES="${COMPOSE_ENV_FILES:-deploy/.env}"

docker compose --progress quiet build backup
docker compose run --rm -T backup backup </dev/null

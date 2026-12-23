#!/bin/sh
# Puts a backup back (part 20, ADR 0057), in place of the database and the
# photos as they are now. The backup key's private half comes on standard
# input, so it never has to be saved on the server. From the computer that
# keeps it:
#   ssh SERVER /srv/herbal-commerce/deploy/restore.sh herbal-20261222T021500Z <backup-key.txt
# First it checks that the backup opens with the key and is whole, then it
# backs up what is there now, in case. The website and the API stop
# meanwhile; when they start again, the migrations bring the database up
# to this version of the shop.
set -eu
cd "$(dirname "$0")/.."
export COMPOSE_FILE="${COMPOSE_FILE:-deploy/compose.yml}"
export COMPOSE_ENV_FILES="${COMPOSE_ENV_FILES:-deploy/.env}"

safety=yes
if [ "${1:-}" = --without-safety-backup ]; then
  safety=no
  shift
fi
name=${1:-}
case "$name" in
  herbal-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]T[0-9][0-9][0-9][0-9][0-9][0-9]Z) ;;
  *)
    echo "usage: deploy/restore.sh [--without-safety-backup] herbal-YYYYMMDDTHHMMSSZ <backup-key.txt" >&2
    exit 2
    ;;
esac
if [ -t 0 ]; then
  echo "give the backup key's private half on standard input: deploy/restore.sh $name <backup-key.txt" >&2
  exit 2
fi
key=$(cat)

docker compose --progress quiet build backup
printf '%s\n' "$key" | docker compose run --rm -T backup check "$name"
if [ "$safety" = yes ] && ! docker compose run --rm -T backup backup --keep-all </dev/null; then
  echo "the backup of the shop as it is now failed, so nothing was changed." >&2
  echo "To restore anyway: deploy/restore.sh --without-safety-backup $name" >&2
  exit 1
fi

docker compose stop api web
if ! printf '%s\n' "$key" | docker compose run --rm -T backup restore "$name"; then
  echo "the restore stopped. The website and the API are stopped too; once" >&2
  echo "the cause is fixed, run this again, or start them: docker compose up -d" >&2
  exit 1
fi
docker compose up -d --wait
echo "restored $name; the shop is running again"

#!/usr/bin/env bash
# Tries the production setup on this laptop (part 20, ADR 0057), apart from
# the development containers. Docker project herbal-laptop, reachable only
# from this computer:
#   https://herbal.localhost:8443         the website
#   https://admin.herbal.localhost:8443   the admin console
#   https://api.herbal.localhost:8443     the API
#   http://127.0.0.1:8026                 Mailpit, the mail it was sent
# From the repository's root, in PowerShell (plain "bash" there is WSL's):
#   & "$env:ProgramW6432\Git\bin\bash.exe" deploy/laptop/try.sh up
# Steps:
#   up            throwaway settings, keys and certificates, then all started
#   shop          a small shop: a category, a brand, a product with a photo
#   super-user    a Super User, from SUPER_USER_EMAIL, _NAME and _PASSWORD
#   mfa           the authenticator app of STAFF_EMAIL
#   backup        deploy/backup.sh
#   restore NAME  deploy/restore.sh, with this try's backup key
#   down          all stopped, and everything it made deleted
# What it makes stays in deploy/laptop/.trial, which Git and Docker ignore.
set -eu
cd "$(dirname "$0")/../.."
# Git Bash on Windows would turn "/CN=..." and the like into Windows paths.
export MSYS_NO_PATHCONV=1
T=deploy/laptop/.trial
export COMPOSE_PROJECT_NAME=herbal-laptop
export COMPOSE_PATH_SEPARATOR=';'
export COMPOSE_FILE='deploy/compose.yml;deploy/laptop/compose.yml'
export COMPOSE_ENV_FILES="$T/laptop.env"

settings() {
  mkdir -p "$T/certs" "$T/backups"
  hex() { openssl rand -hex 32; }
  secret() { openssl rand -base64 48 | tr '+/' '-_' | tr -d '=\n'; }
  {
    echo "SHOP_DOMAIN=herbal.localhost"
    echo "ACME_EMAIL=owner@example.com"
    echo "POSTGRES_PASSWORD=$(hex)"
    echo "HERBAL_OWNER_PASSWORD=$(hex)"
    echo "HERBAL_APP_PASSWORD=$(hex)"
    echo "VALKEY_PASSWORD=$(hex)"
    echo "SMTP_HOST=mailpit"
    echo "SMTP_PORT=1025"
    echo 'MAIL_FROM="Herbal Shop <orders@example.com>"'
    echo "JWT_ACCESS_SECRET=$(secret)"
    echo "MFA_ENCRYPTION_KEY=$(secret)"
    echo "WEB_SESSION_SECRET=$(secret)"
    # Production takes only live keys. This one is made up, so paying
    # fails at Razorpay; everything else works.
    echo "RAZORPAY_KEY_ID=rzp_live_laptop$(openssl rand -hex 4)"
    echo "RAZORPAY_KEY_SECRET=$(openssl rand -hex 16)"
    echo "RAZORPAY_WEBHOOK_SECRET=$(secret)"
    echo "WEB_INDEXING=off"
    echo "BACKUP_DIR=./laptop/.trial/backups"
    echo "BACKUP_KEEP=5"
    echo "IMAGE_TAG=laptop"
  } >"$T/laptop.env"

  # A certificate authority for this try alone, and Mailpit's certificate.
  openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=Herbal laptop try" \
    -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign" \
    -keyout "$T/certs/ca.key" -out "$T/certs/ca.crt" 2>/dev/null
  openssl req -newkey rsa:2048 -nodes -subj "/CN=mailpit" \
    -keyout "$T/certs/mailpit.key" -out "$T/certs/mailpit.csr" 2>/dev/null
  printf '%s\n' "subjectAltName=DNS:mailpit" "basicConstraints=CA:FALSE" \
    "keyUsage=digitalSignature,keyEncipherment" "extendedKeyUsage=serverAuth" >"$T/certs/mailpit.ext"
  openssl x509 -req -days 30 -in "$T/certs/mailpit.csr" -CA "$T/certs/ca.crt" -CAkey "$T/certs/ca.key" \
    -CAcreateserial -extfile "$T/certs/mailpit.ext" -out "$T/certs/mailpit.crt" 2>/dev/null

  # The backup key. Its private half stays here, as it would on the
  # owner's computer; the settings get only the public half.
  docker compose --progress quiet build backup
  docker run --rm --network none --entrypoint age-keygen herbal-backup:laptop >"$T/backup-key.txt" 2>/dev/null
  echo "BACKUP_AGE_RECIPIENTS=$(grep -o 'age1[a-z0-9]*' "$T/backup-key.txt")" >>"$T/laptop.env"
  echo "settings, keys and certificates made in $T"
}

case "${1:-}" in
  up)
    [ -f "$T/laptop.env" ] || settings
    docker compose up -d --build --wait
    echo "the shop is up: https://herbal.localhost:8443, the console at https://admin.herbal.localhost:8443"
    echo "browsers warn, as Caddy signed the certificates itself: accept for each address"
    ;;
  shop)
    docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -q -U herbal_app -d herbal <apps/api/scripts/checks-shop.sql
    docker compose exec -T api node - <apps/api/scripts/checks-shop-images.cjs
    ;;
  super-user)
    : "${SUPER_USER_EMAIL:?set SUPER_USER_EMAIL}" "${SUPER_USER_NAME:?set SUPER_USER_NAME}" "${SUPER_USER_PASSWORD:?set SUPER_USER_PASSWORD}"
    docker compose exec -T -e SUPER_USER_EMAIL -e SUPER_USER_NAME -e SUPER_USER_PASSWORD api node dist/cli/create-super-user.js
    ;;
  mfa)
    : "${STAFF_EMAIL:?set STAFF_EMAIL}"
    docker compose exec -T -e STAFF_EMAIL api node dist/cli/setup-staff-mfa.js
    ;;
  backup)
    sh deploy/backup.sh
    ;;
  restore)
    sh deploy/restore.sh "${2:?name the backup, such as herbal-20261222T021500Z}" <"$T/backup-key.txt"
    ;;
  down)
    docker compose down --volumes --remove-orphans
    rm -rf deploy/laptop/.trial
    echo "the try is gone"
    ;;
  *)
    echo "usage: deploy/laptop/try.sh up | shop | super-user | mfa | backup | restore NAME | down" >&2
    exit 2
    ;;
esac

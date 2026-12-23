#!/bin/sh
# The shop's backups (part 20, ADR 0057). deploy/backup.sh and
# deploy/restore.sh run this in the backup service:
#   herbal-backup backup         the database and the photos, encrypted
#                                (--keep-all: none of the oldest go)
#   herbal-backup check NAME     a backup opens with the key, and is whole
#   herbal-backup restore NAME   puts a backup back, in place of everything
# check and restore read the private key on standard input. It stays in
# this container's memory, which goes when the container does.
set -eu
set -o pipefail
umask 077

BACKUPS=/backups
KEEP=${BACKUP_KEEP:-14}
# A backup's name: herbal- and the time it was made, in UTC.
NAME_PATTERN='herbal-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]T[0-9][0-9][0-9][0-9][0-9][0-9]Z'

say() { printf '%s\n' "$*"; }
die() {
  printf 'herbal-backup: %s\n' "$*" >&2
  exit 1
}

backup() {
  keep_all=${1:-}
  case "$KEEP" in '' | *[!0-9]* | 0) die "BACKUP_KEEP must be a whole number above 0" ;; esac
  [ -w "$BACKUPS" ] || die "can't write to BACKUP_DIR: it must belong to uid 1000 (deploy/.env.example)"
  [ -n "${BACKUP_AGE_RECIPIENTS:-}" ] ||
    die "set BACKUP_AGE_RECIPIENTS in deploy/.env to the backup key's public half (age1...)"
  set --
  for recipient in $BACKUP_AGE_RECIPIENTS; do
    case "$recipient" in age1*) ;; *) die "BACKUP_AGE_RECIPIENTS: $recipient is not an age public key" ;; esac
    set -- "$@" --recipient "$recipient"
  done

  name="herbal-$(date -u +%Y%m%dT%H%M%SZ)"
  partial="$BACKUPS/.partial-$name"
  # Until it is whole, a backup has a name no one would restore.
  trap 'rm -rf "$partial"' EXIT
  mkdir "$partial"
  # One consistent copy of the database, as the owner of its tables.
  pg_dump --format=custom | age "$@" >"$partial/database.dump.age"
  # The photos and the private files, as they are now.
  tar -c -C /data media private | age "$@" >"$partial/media.tar.age"
  (cd "$partial" && sha256sum database.dump.age media.tar.age >SHA256SUMS)
  mv "$partial" "$BACKUPS/$name"
  trap - EXIT
  say "made $name, $(du -sh "$BACKUPS/$name" | cut -f1)"

  # Before a restore, nothing goes: not even the backup about to be put back.
  [ "$keep_all" != --keep-all ] || return 0
  # The oldest go first, past the BACKUP_KEEP kept, and anything a backup
  # stopped halfway left more than a day ago.
  set -- "$BACKUPS"/$NAME_PATTERN
  count=$#
  while [ "$count" -gt "$KEEP" ]; do
    rm -rf -- "$1"
    say "removed ${1#"$BACKUPS"/}, past the $KEEP kept"
    shift
    count=$((count - 1))
  done
  find "$BACKUPS" -maxdepth 1 -name '.partial-herbal-*' -mmin +1440 -exec rm -rf -- {} +
}

# Checks a backup before anything is changed: its name, its files against
# SHA256SUMS, and that each file opens in full with the key given, which
# proves the key fits and nothing was altered since.
open_backup() {
  name=${1:-}
  case "$name" in $NAME_PATTERN) ;; *) die "name a backup, such as herbal-20261222T021500Z" ;; esac
  dir="$BACKUPS/$name"
  [ -d "$dir" ] || die "there is no backup $name in BACKUP_DIR"
  [ ! -t 0 ] || die "give the backup key's private half on standard input"
  trap 'rm -f /tmp/identity /tmp/database.dump /tmp/media.list' EXIT
  # A key piped from Windows PowerShell may start with a byte order mark and
  # end its lines with CR LF, which age refuses.
  bom=$(printf '\357\273\277')
  tr -d '\r' | sed "1s/^$bom//" >/tmp/identity
  grep -q '^AGE-SECRET-KEY-' /tmp/identity || die "standard input is not an age private key"
  (cd "$dir" && sha256sum -c -s SHA256SUMS) || die "$name is damaged: its files don't match SHA256SUMS"
  age --decrypt --identity /tmp/identity "$dir/database.dump.age" >/tmp/database.dump ||
    die "$name's database doesn't open with this key, or was changed"
  pg_restore --list /tmp/database.dump >/dev/null || die "$name's database is not a pg_dump file"
  age --decrypt --identity /tmp/identity "$dir/media.tar.age" | {
    tar -t >/tmp/media.list
    cat >/dev/null
  } || die "$name's photos don't open with this key, or were changed"
}

check() {
  open_backup "$1"
  tables=$(pg_restore --list /tmp/database.dump | grep -c ' TABLE DATA ' || true)
  files=$(grep -vc '/$' /tmp/media.list || true)
  say "$name opens with this key and is whole: $tables tables, $files files"
}

restore() {
  open_backup "$1"
  # In one transaction: anything wrong, and the database stays as it was.
  {
    say 'SET client_min_messages = warning;' 'DROP SCHEMA public CASCADE;' 'CREATE SCHEMA public;'
    pg_restore --no-owner --file=- /tmp/database.dump
  } | psql --quiet --no-psqlrc --set ON_ERROR_STOP=1 --single-transaction --file=- >/dev/null
  say "put back $name's database"
  find /data/media /data/private -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +
  (
    umask 022
    age --decrypt --identity /tmp/identity "$dir/media.tar.age" | {
      tar -x -C /data
      cat >/dev/null
    }
  )
  say "put back $name's photos and private files"
}

case "${1:-}" in
  backup) backup "${2:-}" ;;
  check) check "${2:-}" ;;
  restore) restore "${2:-}" ;;
  *) die "run deploy/backup.sh or deploy/restore.sh instead" ;;
esac

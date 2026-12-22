#!/bin/sh
# Makes the shop's two database roles, once, when PostgreSQL first creates
# its database (part 20, ADR 0057):
# - herbal_owner owns the database and its tables, and runs the migrations;
# - herbal_app is the running API. It may only connect here; grants.sql,
#   applied after each migration, lets it read and write rows.
# The superuser (POSTGRES_USER) is for this script and emergencies only.
# PostgreSQL's image sources this file, so it sets no shell options.

: "${HERBAL_OWNER_PASSWORD:?set HERBAL_OWNER_PASSWORD in deploy/.env}"
: "${HERBAL_APP_PASSWORD:?set HERBAL_APP_PASSWORD in deploy/.env}"

psql --set ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  --set db="$POSTGRES_DB" \
  --set owner_password="$HERBAL_OWNER_PASSWORD" \
  --set app_password="$HERBAL_APP_PASSWORD" <<'SQL'
CREATE ROLE herbal_owner LOGIN PASSWORD :'owner_password';
CREATE ROLE herbal_app LOGIN PASSWORD :'app_password';
ALTER DATABASE :"db" OWNER TO herbal_owner;
ALTER SCHEMA public OWNER TO herbal_owner;
REVOKE ALL ON DATABASE :"db" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"db" TO herbal_app;
SQL

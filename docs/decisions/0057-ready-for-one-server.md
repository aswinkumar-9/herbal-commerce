# 0057. The shop is ready for one server

- Status: Accepted and implemented (part 20)
- Date: 2026-12-22

## Context

Every feature of the MVP is built except GST invoices, which wait for the company's registration, and GitHub checks every pull request (ADR 0056). The shop still ran only on a laptop. The API listened on `127.0.0.1`, and `docs/security.md` (section 6) listed what had to change before it could leave: HTTPS, a proxy named in `TRUST_PROXY`, separate database roles, `/health` hidden, images pinned by digest, secret scanning, and encrypted backups with a rehearsed restore.

The owner's choices, on 2026-12-22:
- **part 20 makes the shop ready for a server,** without choosing a host or paying for one yet. Picking a host in India and going online come later;
- **a trial on the laptop is allowed, in throwaway containers only:** reachable only from the laptop, removed after each try, and never touching the development containers;
- **base images pinned by digest,** each at least 3 days old, like every package (ADR 0008);
- **the Docker images are built on GitHub after each merge and by hand,** never for a pull request, to save minutes.

## Decision

### The images

Each image is built from the repository's root, and none runs as root:

| Image | What it is | User |
|---|---|---|
| `herbal-api` | The API, from `apps/api/Dockerfile` | `node` (1000) |
| `herbal-migrate` | The same build, which applies the migrations and the database grants, then stops | `node` (1000) |
| `herbal-web` | The website's server, `node server.ts --production` | `node` (1000) |
| `herbal-admin` | The console's files, served by Caddy with the headers of `apps/admin/src/security-headers.ts`. Its assets are cached for a year and `index.html` never | `nobody` |
| `herbal-proxy` | Caddy, the way in (`deploy/proxy`) | `nobody` |
| `herbal-backup` | The backup tool (`deploy/backup`) | 1000 |

- **Base images, pinned by digest:**
  - Node 24.24.0 on Alpine 3.25 (published 2026-12-16);
  - Caddy 2.11.9 (2026-11-13);
  - PostgreSQL 17.12 on Alpine 3.25 (2026-12-17);
  - Valkey 8.1.12 (2026-12-05);
  - on the laptop only, Mailpit 1.30 (2026-08-08).
- **`.dockerignore`** keeps out:
  - every `.env` file;
  - builds, `storage`, the docs and `.git`;
  - the AI tools' folders;
  - the laptop try's keys.
- **A new setting, `API_HOST`:** the API listens on `127.0.0.1` unless it says otherwise. Its container sets `0.0.0.0` and publishes no port, so only Caddy and the website reach it.

### One server: `deploy/compose.yml`

- **Caddy is the only way in.** It gets certificates from Let's Encrypt and renews them itself. It sends one HSTS header and no `Server` header. Its addresses:
  - the domain is the website, and `www.` sends there;
  - `admin.` is the console, and its `/v1` and `/media` go to the API, so the two share one origin (ADR 0031);
  - `api.` passes only `/v1` and `/media`: Razorpay's notices, the images, and later the phone apps. Anything else answers 404, so `/health` is never public.
- **Two networks:**
  - `edge` has fixed addresses, so `TRUST_PROXY` can name Caddy (`.10`) and the website (`.11`), and `WEB_TRUST_PROXY` Caddy;
  - `data` is internal, with no way out. It holds PostgreSQL, Valkey, the API and the migrations.
- **Each container of the shop's own** has a read-only file system, no capabilities and `no-new-privileges`. Its `/tmp` is in memory, and its logs are capped at 50 MB.
- **The migrations run at each start,** as the tables' owner, then the grants. The API starts only once they have succeeded.
- **Two database roles,** in production only (development is unchanged):
  - `herbal_owner` owns the database and its tables, and runs the migrations;
  - `herbal_app` is the API's. It may only read and write rows: entries of `audit_log` only added and read, nothing in `_prisma_migrations`, and no schema changes.
  - `deploy/postgres/init-roles.sh` makes both at the database's first start, and `deploy/postgres/grants.sql` grants after each migration.
- **Valkey has a password.**
- **Every setting comes from `deploy/.env`,** made from `deploy/.env.example`. It is never committed.

### Backups

- **`deploy/backup.sh`, each night from cron:**
  - the database (`pg_dump`, as `herbal_owner`) and the photos and private files go into one folder per backup, with a `SHA256SUMS`;
  - each is encrypted with age 1.4.0 to the public key or keys in `BACKUP_AGE_RECIPIENTS`;
  - a backup keeps a temporary name until it is whole;
  - the last `BACKUP_KEEP` (14) are kept.
- **The private key is made on the owner's computer,** never on the server. age 1.4's keys are post-quantum hybrids.
- **`deploy/restore.sh` takes the private key on standard input,** so it is never saved on the server. In order, it:
  1. checks the checksums, and that each file opens in full with the key;
  2. backs up the shop as it is now, removing no older backup;
  3. stops the website and the API;
  4. puts the database back in one transaction, the schema dropped first, so anything newer than the backup goes too;
  5. replaces the photos;
  6. starts the shop again, which reapplies the migrations and the grants.
- **The backup tool's image** is the database's own image, so `pg_dump` is the database's version, plus Alpine's age. It is a compose service that `up` never starts.
- **Valkey is not backed up:** it holds only the rate limits' counters.

### Secret scanning

A third job on GitHub, "Secrets", runs on every pull request and push:
- gitleaks 8.30.1 (published 2026-03-21) is downloaded and checked against its published checksum;
- it reads the whole history with its own rules;
- `.gitleaks.toml` treats UUIDs as identifiers, not secrets;
- `.gitleaksignore` lists, by fingerprint and with the reason, the 8 other made-up values the tests and docs hold.

The images job builds all six images after a merge, and checks that none runs as root.

### Trying it on a laptop

`deploy/laptop/try.sh`, with `deploy/laptop/compose.yml`, runs the production setup at `https://herbal.localhost:8443`, apart from the development containers:
- it makes throwaway settings, a backup key, and a certificate authority, so that Mailpit can want STARTTLS like a real mail server;
- its steps: `up`, `shop`, `super-user`, `mfa`, `backup`, `restore` and `down`.

## The checks

- **The images:**
  - built locally and on GitHub; none runs as root, and none holds a `.env`;
  - `sharp`, `argon2` and the Prisma client load on Alpine;
  - the console's image answers with every header, and none named `Server`.
- **The whole setup on the laptop,** in production mode at 127.0.0.1:8443:
  - the migrations, then the grants;
  - the small shop (ADR 0056) filled as `herbal_app`;
  - the smoke test passed, starting a payment skipped, with the photos fetched through Caddy;
  - every address answered as above, with one HSTS header and no `Server` header;
  - `herbal_app` was refused changes to audit entries, schema changes and the migrations table;
  - the containers ran as 65534 or 1000, and the database's network had no way out.
- **The backups:**
  - after a restore, the products, the photo files' checksums and the tables matched the backup, and a table made after it was gone;
  - a wrong key, a damaged file and a bad name were refused before anything stopped;
  - keeping the last 3 removed the oldest;
  - restoring the oldest backup with the folder full failed at first: the safety backup's clean-up deleted it. That backup now removes nothing;
  - no stray Docker volumes; the smoke test passed after a restore;
  - a key saved and piped by Windows PowerShell was refused by age at first: PowerShell adds a byte order mark and CR LF line ends. The tool now drops both;
  - it all ran again through `deploy/laptop/try.sh` from PowerShell.
- **The website in a browser,** in the owner's manual test: every page was blank at first.
  - Built in Docker, which has no `.git`, Tailwind didn't skip the ignored `build/` folder. While making the server's build it read the browser's, so the two named different stylesheets.
  - React found the page it was given unlike its own and drew it again. Doing that, it makes a `<script>` in a way the website's Trusted Types policy forbids, so nothing was drawn.
  - `apps/web/app/app.css` now tells Tailwind never to read `build/`, and the images job checks that the website's image holds one stylesheet. The pages were then checked in headless Chrome under the full policy.
- **gitleaks:**
  - 311 commits, 16 findings, all made up: 8 UUIDs, 5 link tokens, an authenticator key, a shortened example token and the NestJS starter's sample badge link;
  - an AWS key planted in a copy was caught.
- **The visitor's address:** on the laptop, a request reaches the containers from Docker's gateway, `172.30.80.1`. The manual test checks that the console's audit log shows that address for a sign-in, not Caddy's or the website's.

## Consequences

- **Going online is now:**
  1. choosing a host in India;
  2. pointing the four names at it;
  3. filling `deploy/.env`;
  4. running `docker compose up -d --build`;
  5. making the Super User with the command in the API's container;
  6. adding the nightly backup to cron.
- **Still to do before going live** (`docs/security.md`, section 6):
  - copies of the backups away from the server;
  - a sign-in for the mail provider (the API has no `SMTP_USER` or `SMTP_PASSWORD` yet), and SPF, DKIM and DMARC;
  - Razorpay's live keys and webhook;
  - images in object storage behind a CDN (a volume for now);
  - a secret manager, or `deploy/.env` readable by its owner only;
  - `pnpm audit`, Dependabot, and a log retention period.
- **One server is one point of failure.** Recovery is a new server and a restore from an off-site copy.
- **Pinned images and gitleaks never update themselves.** Each moves by hand to a release at least 3 days old: Valkey 8.1.13, published 2026-12-22, after 2026-12-25.
- **A new made-up value in the tests** that gitleaks flags needs a UUID instead, or a line in `.gitleaksignore` with the reason.
- **Under the website's policy, any page the browser's React finds unlike the server's shows blank,** not just slightly off. A production build must be opened in a browser before it ships: the laptop try does that.
- **The website stays one process** until its token renewal is shared through Valkey (ADR 0041).

## Alternatives considered

- **nginx or Traefik instead of Caddy:** more configuration for certificates that Caddy gets and renews by itself.
- **Kubernetes or a managed platform:** more parts and more cost for one small shop.
- **The console served by the API or the website:** its own image keeps the API to JSON and the console's headers in one place.
- **Backups unencrypted, or encrypted with a key kept on the server:** whoever took the server, or a backup, would have the customers' data.
- **Continuous archiving for recovery to any moment:** more than a small shop needs now. A managed database may bring it later.
- **gitleaks' GitHub action, or GitHub's own secret scanning:** the action needs a licence for an organisation's repositories, and GitHub's scanning of private repositories is a paid add-on.
- **Images pushed to a registry:** nothing is pushed yet, and the server builds its own. A registry comes with hosting.

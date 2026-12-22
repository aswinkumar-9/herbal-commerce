# 0056. GitHub checks every pull request

- Status: Accepted and implemented (part 19)
- Date: 2026-12-22

## Context

Every feature of the MVP is built except GST invoices, which wait for the company's registration. Until now, every check ran only by hand on a laptop before each pull request: the type checks, unit tests, lint, builds and the smoke test of four packages. A check that was forgotten, or run on a different version of the code, let a mistake reach `main`.

The brief planned Jenkins "in a later phase" (requirements, D7). The code already lives on GitHub, which runs checks itself.

The owner's choices, on 2026-12-22:
- **checks on GitHub Actions,** before any work on hosting;
- **the repository stays private, on GitHub's Free plan.** That plan gives about 2,000 minutes of checks a month to private repositories. It can't make GitHub refuse a merge until the checks pass, so the checks show on each pull request and merging stays the owner's call;
- **no Razorpay keys on GitHub:** the smoke test skips starting a payment there;
- **the API's code formatted once by Prettier** (79 files that an older Prettier had laid out), so that the check can hold the API to it like the rest.

## Decision

### The workflow

One file, `.github/workflows/checks.yml`, named "Checks".

- **When:** each pull request into `main`, each push to `main`, and by hand from the Actions tab. A newer push stops the older run, so its minutes aren't spent twice.
- **Kept safe:**
  - it may only read the code (`permissions: contents: read`), and doesn't keep GitHub's token after checking out;
  - each action is pinned to the commit of its release, never a tag, and each release was weeks old when chosen (the 3-day rule, ADR 0008): `actions/checkout` 7.0.1, `pnpm/action-setup` 6.1.1 and `actions/setup-node` 7.2.0;
  - it runs on `pull_request`, never `pull_request_target`, and keeps no secrets on GitHub. The secrets a run needs are made for it alone and hidden from its log.
- **The same tools as on a laptop:** Node 24, pnpm 12.14.0, and the packages exactly as locked.

### The "Code" job

After installing and making the API's database client, every check runs even when one before it failed, so one run shows everything there is to fix:
- **the API:** lint, types, unit tests and formatting;
- **the admin console:** lint, unit tests, formatting, and the build with its types and its security policy;
- **the website:** lint, unit tests, formatting, and the build with its types, started and checked under a stand-in API;
- **the design system:** types, tests, and the preview's build with its security policy.

Formatting is checked by a new `format:check` script in the API, the console and the website, over the same files as their `format` scripts.

### The "Database and smoke test" job

- **Its own PostgreSQL 17, Valkey 8 and Mailpit,** the same as `docker-compose.yml`, made for the run and reachable only from it. GitHub can't give such a service a password, so this Valkey has none.
- **Every migration, in order, on an empty database,** as production will get them, then Prisma's drift check (`prisma migrate diff --exit-code`) between that database and `schema.prisma`.
- **A small shop** (`apps/api/scripts/checks-shop.sql` and `checks-shop-images.cjs`): one category, one brand, and one live product with a photo and 40 packs of one size in stock, so that the cart, order, cancel, return and notification checks have something to buy. The seed refuses any database that already holds products or users.
- **The API built and started** with that run's secrets, then `pnpm api:smoke`. If anything fails, the API's log is shown.

### The smoke test

- **Its settings come from the environment first,** then from `.env` when there is one. Run on a laptop, it works as before.
- **With `SMOKE_WITHOUT_RAZORPAY=1`,** as on GitHub, it never calls Razorpay:
  - starting a payment is shown as `SKIP`, never as passed;
  - two checks look at what happens with no payment started instead: a confirmation is refused as too early (409), and the order shows no payment.

## The checks

- **On GitHub,** on the pull request of part 19, on 2026-12-22: every step's run green.
- **The drift check,** tried on a throwaway PostgreSQL: it passed on the real migrations, and failed, naming both changes, once a column was added and an index dropped by hand.
- **The smoke test without Razorpay,** tried locally against throwaway services and an empty database with the small shop: 123 checks passed and 1 skipped, with an order placed and cancelled.
- **The reformatted API:** its types, lint and 1612 tests, all passing.

## Consequences

- **Every pull request shows a red or green mark** for every check, run on exactly the code it would merge.
- **Merging stays a person's call:** on the Free plan GitHub can't refuse a red pull request. On GitHub Pro or Team, the checks could be required before merging into `main`.
- **Each push to a pull request spends the minutes of both jobs.** The Actions usage page shows the month's total. If it nears the allowance: skip changes to the docs only, or join the two jobs into one.
- **Still checked only by hand:**
  - starting a payment at Razorpay: `pnpm api:smoke` on a laptop with the test keys, and `pnpm api:pay-test`;
  - the triggers and checks each migration writes by hand, which Prisma doesn't model, on a throwaway database in each part;
  - `pnpm audit`.
- **The API's code must now pass Prettier,** like the console's and the website's.
- **A pinned action never updates itself.** Each one is moved to a newer release by hand, at least 3 days old.
- **Not built yet:** putting the shop on a server (deployment), and secret scanning on GitHub.

## Alternatives considered

- **Jenkins, as the brief planned:** another server to host, patch and pay for, while GitHub runs checks where the code already is.
- **Razorpay's test keys kept on GitHub:** the whole smoke test would run, but every run would depend on Razorpay's test service, and payment keys would live outside the laptop.
- **One job for each package:** quicker answers, but each job installs again and its minutes are rounded up, on a monthly allowance.
- **Leaving the API out of the formatting check, or checking only the files a pull request changes:** the older layout would stay, and fixing it would fall on whoever touched a file next.
- **Actions pinned by tag:** simpler to read, but a tag can be moved to other code.

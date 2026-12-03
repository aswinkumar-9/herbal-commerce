# 0052. Staff find customers, and Super Users disable accounts

- Status: Accepted and implemented (part 17A)
- Date: 2026-12-03

## Context

Until now, staff saw a customer only through an order, by its delivery name and address (ADR 0028). The MVP scope lists "customers (limited)" in the admin console (requirements, section 6). Part 17 adds customers and accounts:
- **17A** lets staff find a customer and act on the account;
- **17B** lets customers delete their own account, as the DPDP Act asks.

The owner's choices, on 2026-12-03:
- **who sees customers:** Admins and Super Users find a customer and see their account, orders and saved addresses. Admins already see names and addresses on orders;
- **who disables:** only a Super User disables or enables an account. A reason is required, and it goes into the audit log;
- **"Download my data":** not for now. The website's account pages already show what is kept.

## Decision

### The API

- **No migration.** An account was already `ACTIVE` or `DISABLED`. A disabled one was already refused when signing in, when its session is renewed and when it asks for a new password. Once the password is right, signing in says `403 This account is disabled.`, and the website shows that.
- **`GET /v1/staff/customers`:** customers only, never staff, the newest first, up to 100 a page.
  - Each shows the name, email, status, when the email was confirmed, when they joined and how many orders they placed.
  - `?status=DISABLED` lists the disabled accounts only.
  - **`?q=` finds a customer by:**
    - a part of the name or email, in any case;
    - a phone, from 4 digits, saved in an address or on one of their orders. It is written the way addresses keep phones, so `+91 98450 12345` finds `9845012345`;
    - an order's reference, or a return's, such as `7KQ2M9XDPA-R1`.
- **`GET /v1/staff/customers/:id`:**
  - the same details;
  - the saved addresses, the default first;
  - while the account is disabled, when and why. These come from the latest `customer.disabled` entry of the audit log, so no column keeps them twice.
- **`GET /v1/staff/orders?customer=`** with the customer's ID lists their orders, a page at a time.
- **`PATCH /v1/staff/customers/:id`** takes `{ status, reason }`.
  - Only Super Users may use it; Admins get `403`.
  - The change is atomic, and a staff account's ID gets `404`.
  - Disabling ends every session at once, so the customer is signed out everywhere. Enabling later brings no session back.
  - Asking for the status the account already has changes nothing, and nothing is written to the audit log.
  - The audit log records `customer.disabled` or `customer.enabled`, with the status before and after, and the reason.
  - Their orders go on: paid ones are still packed and shipped, and their returns handled.
- **The audit log's "Admins and accounts" filter** now includes customers' accounts too.
- **Reading is not audited,** as for orders.

### The console

- **Customers** is in the menu for all staff.
- **The list:**
  - a search box, which searches when staff press Enter or Find;
  - two chips, All and Disabled. The search and the chip stay in the page's address;
  - on each row, tags for a disabled account or an email never confirmed, how many orders, and the day they joined.
- **A customer's page:**
  - the account, with the email as a link;
  - the saved addresses, with each phone as a link to call;
  - the orders, each opening its page;
  - while the account is disabled, a note saying when and why. Admins also read that only a Super User can enable it again.
- **For Super Users:**
  - History, the audit log of that customer;
  - "Disable the account" or "Enable the account", which asks why. The customer is never told the reason.
- **The audit log** words it "Ravi Kumar disabled the account of Asha Rao", linking to the customer.

## The checks

- **The API:** 1543 tests in 139 suites. The smoke test, 111 checks, includes that customers can't use the new routes.
- **The console:** 1023 tests.
- **By hand, by the owner, on 2026-12-03,** against the real API:
  - finding customers by name, email, phone and order and return references;
  - disabling an account with a reason: the customer was signed out on the website, could not sign in, and was sent no reset email;
  - enabling it again;
  - the audit log.

## Consequences

- **Staff can help a customer who calls:** they find the customer, their orders and addresses.
- **A Super User can stop a misused account,** for example after fraud, without touching its orders.
- **More staff see customers' personal details.** It is what support needs, and Admins can only read it.
- **The reason is kept once,** in the append-only audit log.
- **Still to come, in 17B:** customers deleting their own account.

## Alternatives considered

- **A column for the reason:** a migration for what the audit log already keeps.
- **The page for Super Users only:** Admins handle the orders and the calls, and already see names and addresses.
- **Searching on every key pressed:** a request for each letter. Staff press Enter instead.
- **An index for the search, such as pg_trgm:** not needed while the customers are few. It can come when searches get slow.

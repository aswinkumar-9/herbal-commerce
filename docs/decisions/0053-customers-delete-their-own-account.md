# 0053. Customers delete their own account

- Status: Accepted and implemented (part 17B)
- Date: 2026-12-03

## Context

India's DPDP Act lets a person ask for their personal data to be erased. Until now, an account with orders could not be deleted at all: an order refers to its customer with `ON DELETE RESTRICT`, and orders, payments and returns are kept for the tax records (ADR 0011, ADR 0026). Part 17A gave staff a customer's page (ADR 0052). Part 17B lets customers delete their own account.

The owner's choices, on 2026-12-03:
- **erase the person, keep the orders:** the name, email, password, sessions, links, saved addresses and cart go. Orders, payments and returns stay for the tax records, with the delivery name, address and phone copied on them, tied to no one who can sign in;
- **an erased account is an empty shell:** the row keeps only its ID, a new status `ERASED` and when it was erased. The email is free to sign up again;
- **where:** "Delete your account" on the website's account page, which asks for the password;
- **when:** refused while an order is paid and not yet delivered, or a return or a refund is still open, and the page says what is left. Otherwise the account is erased at once, and a last email says so;
- **in the console:** erased accounts are hidden from Customers. Their orders stay in Orders and say "Account erased" instead of linking to the customer;
- **"Download my data":** not for now, as in ADR 0052.

## Decision

### The database

Two migrations: the new value of `UserStatus` first, because PostgreSQL can't use a new value in the transaction that adds it.

- `users.email`, `passwordHash` and `fullName` may be empty, and `users.erasedAt` is new.
- **A check, `users_erased_chk`:**
  - the status is `ERASED` exactly when `erasedAt` is set;
  - only a customer is ever erased;
  - the email, password hash and name are empty exactly when the account is erased.
- **An erased account stays erased:** a trigger refuses any change to its row.
- **An erased account gets nothing new:** a trigger on `addresses`, `carts`, `sessions` and `orders` refuses a new row for it. It reads the account with `FOR KEY SHARE`, so it waits for an erasure under way and then sees it.

### The API

- **`DELETE /v1/me`** takes `{ password }` and answers `204`. The account is always the one in the token.
  - A wrong password answers `400` and counts as a failed sign-in, as when changing the password.
  - Rate limited: 10 an hour.
- **What is still open** answers `409 ACCOUNT_STILL_OPEN`, with the references the customer sees, and nothing is deleted:
  - orders waiting for payment, paid, packed or shipped;
  - returns asked for, accepted, with a pickup booked or received;
  - refunds asked for or pending, or failed and not yet given back by hand.
- **In one transaction:**
  1. the cart is locked first, as checkout locks it, then the account row;
  2. what is open is checked again under the lock;
  3. the sessions, both kinds of links, the saved addresses and the cart are deleted;
  4. **an account with orders becomes the empty shell. One without orders is deleted entirely,** as nothing has to be kept;
  5. the audit log records `customer.erased`, with the number of orders kept. Nothing of the person is in it, not even the IP address.
- **After it,** a last email, "Your account was deleted", goes to the address the account had, with no link in it. Order emails still waiting for an erased customer are marked failed instead of sent.
- **Wherever a customer's details are used,** `live()` checks that the account is not erased, so a mistake fails loudly instead of sending to no one.
- **For staff:**
  - the customers list and a customer's page never show an erased account (`404`), and it can't be disabled or enabled;
  - an order's page carries `customer: { id, erasedAt }`;
  - the audit log and the top customers report may name no one, where the account was erased.
- **Retention** purges only unverified sign ups, so an empty shell is never purged with its orders.

### The website

- **"Delete your account"** at the foot of the account page opens `/account/delete`:
  - what is erased, what is kept for the tax records, and that the same email can sign up again;
  - the password, and a red "Delete my account" button;
  - when something is still open, it lists each order, return and refund by its reference, with "See your orders", and nothing is deleted.
- **Once deleted,** the session ends on this device too, and the sign in page says the account was deleted.

### The console

- **Customers** never lists an erased account.
- **An order's page,** under Delivery, links to "The customer's account", or says "Account erased on" the day.
- **The audit log:** "A customer deleted their account (3 orders kept for the tax records)", with no link. An older entry about that customer reads "a customer who later deleted their account".
- **Top customers** shows "Erased account", with no email.

## The checks

- **The database rules:** 25 checks on a throwaway PostgreSQL, and no drift from the schema.
- **The API:** 1561 tests in 142 suites. The smoke test, 116 checks, deletes its own account at the end: refused without a token or with a wrong password, then deleted, after which its token and its password are refused, the last email arrives, and the same email signs up again.
- **The console:** 1026 tests. **The website:** 638 tests.
- **By hand, by the owner, on 2026-12-11,** against the real API: deleting an account from the website, refused while something was open and done once nothing was, the last email, and how the console shows it.

## Consequences

- **A customer can leave** without asking anyone, and their name, email and password are gone at once.
- **The tax records stay whole:** every order, payment and return is kept, with the delivery name, address and phone the law asks for.
- **Code that reads a customer must allow for an erased one.** The types say the details may be empty, `live()` checks where they are used, and the database refuses anything new for an erased account.
- **Still open, for the owner's CA:** how long orders keep the name and address. GST records are kept 72 months from the annual return's due date (CGST Act, section 36). The orders could then be made anonymous too.

## Alternatives considered

- **Deleting the row:** orders refer to it with `ON DELETE RESTRICT`, and dropping that link would leave orders tied to nothing the database checks.
- **Placeholder details,** such as `erased-<id>@example.com`: they look like a real person, could be emailed by mistake, and the database could not tell them apart.
- **Asking staff to delete it:** slower for the customer, and staff would see a request they can do nothing else with.
- **Deleting with what is still open:** a parcel on its way, or money owed, with no account to follow it.

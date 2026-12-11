# 0054. Customers ask for help, and staff answer

- Status: Accepted and implemented (part 18A)
- Date: 2026-12-11

## Context

The MVP lists "basic support tickets": customers create them and see their own, and Admins and Super Users handle them (requirements, section 4). Until now, a customer with a question had only the contact page. Part 18A adds support requests. Part 18B will add notifications inside the website and the console.

The owner's choices, on 2026-12-11:
- **what a request is about:** an order, or anything else. The customer picks a topic (an order, a payment or refund, a product, their account, or something else) and may choose one of their own orders. Staff see that order beside the request;
- **who:** customers ask and see their own requests. Admins and Super Users read, reply and resolve;
- **text only:** no photos. A damaged pack goes through Returns (ADR 0050);
- **closing:** staff mark a request resolved. The customer may reply within 14 days to open it again. A request answered by staff and left by the customer for 7 days resolves on its own.

My defaults, told to the owner:
- **erasure deletes the requests:** deleting an account (ADR 0053) deletes its requests and their messages. An open request does not stop the deletion;
- **limits:**
  - at most 5 requests not yet resolved for each customer, and 50 messages in a request;
  - a subject of at most 120 characters, a message of at most 2,000;
- **emails:** a staff reply emails the customer a link to the request, never the text;
- **staff names:** customers never see who on the staff replied. Staff do;
- **staff can't reply to a resolved request.** Only its customer opens it again;
- **a removed Admin:** their replies stay, naming no one.

On the website, requests are called "help requests". The API and the emails call them "support requests".

## Decision

### The database

One migration, `20261211090000_support_tickets`.

- **`support_tickets`:**
  - a unique reference, `S-` and 8 characters from the order references' alphabet;
  - the customer (`ON DELETE CASCADE`), the topic (enum `TicketTopic`), an optional order (`ON DELETE RESTRICT`) and the subject;
  - the status (enum `TicketStatus`: `OPEN`, `ANSWERED`, `RESOLVED`);
  - when it was asked, its last message, its last staff reply (`answeredAt`), and when it was resolved and by whom (`ON DELETE SET NULL`).
- **`support_messages`:** the request (`ON DELETE CASCADE`), whether staff wrote it, which staff member (`ON DELETE SET NULL`), the text and when.
- **Checks:**
  - a request is resolved exactly when it says when; only a resolved one names who resolved it; an answered one says when;
  - the reference is in its form; the subject is 1 to 120 characters, once spaces at the ends are dropped;
  - a message is 1 to 2,000 characters; a customer's message names no staff member.
- **Triggers:**
  - a request is only ever a customer's, about one of their own orders, and what was asked (the customer, the topic, the order, the subject, the reference and when) never changes;
  - an erased account gets no new request (ADR 0053);
  - a message never changes. A staff reply names a staff member when written; later, only that name may go, when the staff member is removed.

### The API

- **Customers,** at `/v1/me/tickets`:
  - list their own requests, the latest message first, a page at a time;
  - open one, with its first message: at most 5 not yet resolved (`409 TOO_MANY_OPEN_TICKETS`). The account row is locked first, so two at once can't both pass the limit;
  - read one with its messages, never naming staff, and `replyUntil` once resolved;
  - reply: the request waits for staff again. A resolved one opens again within 14 days (`409 TICKET_CLOSED` after that), and a request holds at most 50 messages (`409 TOO_MANY_MESSAGES`);
  - another customer's request answers `404`;
  - rate limits: 10 requests opened an hour, 60 messages an hour.
- **Staff,** at `/v1/staff/tickets`, for Admins and Super Users:
  - the list, by status, found by `?q=` (a request's, an order's or a return's reference, a part of the subject, or the customer's name or email), or one customer's. Those waiting for staff come the longest waiting first;
  - a request with its messages, each staff reply naming who wrote it;
  - a reply makes it `ANSWERED` and emails the customer "We replied to your request S-…", with a link to it on the website and not the text. The email is sent after the change is saved, and a failure to send is logged without undoing it. A resolved request answers `409 TICKET_RESOLVED`;
  - resolving names who did it. One already resolved stays as it is;
  - the audit log records `ticket.replied` and `ticket.resolved`, with the status before and after and the reference, never the text. The kind `support` narrows the log to them, and the log names a request by its reference while it exists.
- **The hourly retention job** resolves requests answered 7 days ago or more, naming no one.
- **Deleting an account** deletes its requests, in the same transaction. The last email says support requests are erased too.

### The website

- **`/support`:** the customer's help requests, each with where it stands: "Waiting for us", "We answered" or "Resolved".
- **`/support/new`:** the topic, an optional order, a subject and the message. From an order's page, "Ask about this order" chooses that order. Sent, the customer is on the request's page, which says so.
- **`/support/:id`:** the messages, "You" or "Herbal Commerce", the oldest first, and the reply box. A resolved request says until when a reply opens it again; after that, or at 50 messages, it offers a new request instead.
- **Links:** a "Help" section on the account page, "Help with this order" on each order's page, and the emails' link.
- **Deleting an account** lists the help requests among what is erased.
- **A message is counted as the API counts it:** a browser sends a line break as two characters, so the website makes it one first.

### The console

- **Support** in the menu, with the number of requests waiting for a reply, read again every minute.
- **The list** opens on "Waiting for us", the longest waiting first, with chips for Answered, Resolved and All, and a search. Both stay in the page's address.
- **A request's page:** the messages, each staff reply naming who wrote it ("A removed staff member" once gone); whose turn it is, when an answered one resolves on its own, or who resolved it and until when the customer may open it again; the reply box; "Mark resolved"; the customer and the order, each linking to its page; and History, for Super Users.
- **The audit log:** "Asha Verma replied to support request S-7KQ2M9XD", linking to it while it exists, and a "Support requests" filter.

## The checks

- **The database rules:** 33 checks on a throwaway PostgreSQL, and no drift from the schema.
- **The API:** 1602 tests in 147 suites. The smoke test, 121 checks, opens a request, is refused one about another customer's order and a blank message, adds a message and lists it, and checks that another customer gets `404` for it and that staff routes refuse a customer.
- **The website:** 669 tests. **The console:** 1036 tests.
- **By hand, by the owner, on 2026-12-11,** against the real API:
  - a request asked from an order's page;
  - answered in the console, with the email in Mailpit and its link;
  - replied to by the customer, resolved by staff, and read again on the website;
  - the audit log's entries, and the delete page's list.

## Consequences

- **Customers get answers in one place,** linked to their order, and staff see what each request is about without asking.
- **Staff names stay inside the shop,** and email carries only a link, so the text stays behind the customer's sign-in.
- **What was asked and said is never rewritten:** the database refuses it, and the audit log keeps who replied and resolved.
- **A request about an order holds that order** (`ON DELETE RESTRICT`); orders are never deleted anyway (ADR 0026).
- **Still open, for the owner:**
  - how long a resolved request is kept (DPDP Act). Today it is kept until the account is deleted;
  - photos on a request, if Returns turns out not to be enough.
- **Found, not fixed:** removing an Admin who handled a return or a refund hits a `RESTRICT` foreign key, likely an error instead of a clear message. It predates this part.

## Alternatives considered

- **Emailing the reply's text:** simpler for the customer, but it puts what they wrote in inboxes and mail logs. A link keeps it behind the sign-in.
- **Showing staff names to customers:** friendlier, but it exposes the staff. "Herbal Commerce" answers.
- **A help-desk service:** another company holding customers' messages, with its own costs, for what a few tables do.
- **Staff reopening resolved requests:** a reply to a resolved request could reach a customer who thought it settled. The customer opens it again instead.

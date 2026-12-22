# 0055. Customers see their notifications on the website

- Status: Accepted and implemented (part 18B)
- Date: 2026-12-22

## Context

The MVP lists "email and in-app notifications" (requirements, section 4). Since part 10, customers are emailed each step of their orders, and later of their returns (ADR 0029, ADR 0051). Since part 18A, they are emailed a link to each staff reply to their support requests (ADR 0054). Nothing inside the website told them any of this.

The owner's choices, on 2026-12-11:
- **the website:** a bell that lists the steps of the customer's orders and the shop's replies, with how many are new;
- **the console:** the number beside Support of the requests waiting, built in part 18A (ADR 0054);
- **the apps:** the phone apps will use the same API later.

My defaults, told to the owner:
- **made from what is already kept:** the order emails' rows and the staff replies. Nothing new is written when an order moves on or staff reply. Only when the customer last looked is kept;
- **one "seen" time for each customer,** not one for each notification. Opening the list marks everything in it seen;
- **a fresh start:** customers who had accounts when this part came have nothing new, since those steps were already emailed;
- **what never shows:** a failed refund, which is emailed to the Super Users, not the customer; a reply's text; and who on the staff wrote it;
- **the latest 20** on the page;
- **no live updates:** the number is read again on each page, not every minute.

## Decision

### The database

One migration, `20261211150000_notifications_seen`.

- **`notifications_seen`:** one row for each customer, the customer as its key (`ON DELETE CASCADE`), and `seenAt`, when they last marked their notifications seen.
- **The fresh start:** every customer not erased gets a row with the migration's time.
- **An index** on `notifications` by order and time, for the list.
- **Triggers:**
  - only a customer has a row;
  - `seenAt` only moves on, and a row never passes to another account;
  - an erased account gets no row (ADR 0053).

### The API

All at `/v1/me/notifications`, for customers only, and always the signed-in customer's own.

- **The list,** newest first: 20, or `limit` 1 to 50. It holds:
  - each email sent about the customer's orders, every kind but `REFUND_FAILED`, with the order, and the return or the amount given back when there is one;
  - each staff reply to their support requests (`TICKET_REPLIED`), with the request's reference and subject. Never the text, nor who wrote it.

  Each part is read as its own newest `limit`, then the two are merged and cut to `limit`.
- **New** means after `seenAt`. A customer with no row has every one new. `unread` counts every new one, not only those listed, and `/unread` gives only that count, for the bell.
- **`POST /seen`** marks them seen up to `upTo`, the time of the newest one shown, so one arriving after the list was read stays new. Without it, or with a time still to come, it marks them seen up to now. Seen never moves back: an earlier time, as from another tab, changes nothing. When two requests race, the first creates the row and the other moves it on.
- **Deleting an account** deletes its row, in the same transaction.

### The website

- **The bell,** in the menu bar beside the theme switch, at every width, for signed-in customers:
  - a gold number of the new ones, and "99+" above 99;
  - for screen readers, "Notifications, 3 new".

  Every page reads the number with the cart's, at once. If the API can't answer, the bell has no number and the page still opens.
- **`/notifications`:** the latest 20, newest first, each in the words of its email, with the time in India.
  - A new one carries a gold "New" chip.
  - Each opens what it is about: the order, the returns or refunds part of the order's page, or the help request.
  - With none yet, the page says what will appear there.
  - Signed out, you are sent to sign in first.
- **Marking them seen:** once the page shows, the browser sends the newest time shown, once.
  - This is not done when the page's data is read, since hovering a link reads the page ahead and would mark them seen unopened.
  - The page is not read again after, so the "New" chips stay for this visit while the bell drops to nothing.

### The console

Nothing new: the number beside Support (part 18A) is the staff's notice.

## The checks

- **The database rules:** 14 checks on a throwaway PostgreSQL, and no drift from the schema.
- **The API:** 1612 tests in 149 suites. The smoke test, now 124 checks:
  - a cancelled order is listed as new;
  - marking them seen leaves none new, and an `upTo` that isn't a time is refused;
  - another customer sees none of them, and there is nothing without signing in.
- **The website:** 682 tests. **The console:** unchanged, 1036 tests.
- **By hand, by the owner, on 2026-12-22,** against the real API:
  - an order moved on and a request replied to in the console, then the bell showing 2;
  - the page with both marked new, the bell empty after, and the chips gone on the next visit;
  - each card's link;
  - the bell at phone width, and no bell signed out.

## Consequences

- **Customers see in one place what was emailed to them,** without opening their inbox.
- **Nothing to keep in step:** the list is read from the emails' rows and the replies, so it can't disagree with them. The only new data is one time for each customer, deleted with the account.
- **Only what was emailed is listed.** A step the customer took themselves, such as asking for a return, is not.
- **A new email kind** must also be added to the website's list, or the website can't read the list.
- **Each page a signed-in customer opens asks the API once more,** beside the cart's call: two counts on indexes.
- **The number changes on the next page,** not while a page sits open. Push notifications wait for the phone apps, which will use the same routes.
- **Still open, for the owner:** how long a resolved support request is kept (ADR 0054).

## Alternatives considered

- **A notifications table written at each event:** one more thing to keep in step with the emails, and more to erase. The emails' rows already say what happened and when.
- **Marking each notification read on its own:** a row for each one and a tap for each, for little gain at this size. One time for each customer is enough.
- **Marking them seen when the page's data is read:** a hovered link would mark them seen unopened.
- **Reading the number every minute, as the console does:** more calls for customers who rarely wait on one page.
- **The reply's text in the list:** it stays behind the request's page, as its email does (ADR 0054).

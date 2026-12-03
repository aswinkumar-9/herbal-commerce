# 0051. Staff handle returns and give the money back

- Status: Accepted and implemented (part 16B)
- Date: 2026-12-03

## Context

Part 16A let customers ask to return packs (ADR 0050). Every return stayed `REQUESTED`: nobody could act on it. Part 16B lets staff take a return through its steps, and sends the money back.

The owner's choices, on 2026-11-29:
- **the pickup:** staff book the courier, who collects the packs from the delivery address, and type in the courier and tracking number. The shop pays for it;
- **who does what:** Admins accept, refuse, book the pickup and check what arrived. Only a Super User gives the money back;
- **back on sale:** a sealed pack with 6 months or more left goes back into its batch. Any other is written off;
- **the money:** only through Razorpay, as part of the payment. The delivery charge goes back too, once every pack of the order is back, and only once.

And on 2026-12-02:
- **the migration** is approved;
- **what arrived:** at the check, staff type how many packs of each line arrived, and the money is for those only. The customer sees the difference, with staff's note;
- **a refusal** needs a reason, which the customer reads on the order's page and in the email.

## Decision

### The steps

A return is accepted or refused. Once accepted, its pickup is booked, then what arrived is checked, then the money goes back. Each step is taken once and never undone. Only the courier and tracking number may be corrected while the pickup is on its way. A refused return's packs may be asked for again.

### The data

- **Migration `20261202090100_return_handling`:** new columns only, and no row changed:
  - on `returns`, when and by whom each step was taken, the refusal reason, the courier and tracking number, and the note on what arrived;
  - on `return_lines`, the packs that arrived and how many of them went back on sale;
  - on `refunds`, the return, its delivery charge and the Super User who sent it;
  - on `notifications`, the return an email is about.
- **The database keeps the rules itself,** whatever code writes to it:
  - a return moves one step at a time, each step saying when and by whom. A refusal says why, in at most 1,000 characters;
  - what arrived of a line is counted once, never more than was asked, and never more on sale than arrived;
  - a returned pack goes back only into a batch its order took packs from, and an order never gives a batch more than it took;
  - **a payment may now go back in parts,** one refund per return, while a whole refund stays once per payment. All of a payment's refunds never give back more than was paid. The payment is locked first, so two refunds at once are counted one after the other;
  - each step's email is sent once per return. A corrected pickup may be told again;
  - the sales summaries (ADR 0046) take a return's refund off by what it gave back: the packs that arrived, at their price with their share of the GST, rounded to the rupee, and the delivery charge if it went back. The order is not counted as refunded, since the rest of it stays sold.

### The API

- **Routes under `/v1/staff/returns`,** for Admins and Super Users:
  - `GET` the returns, by status, the oldest or the newest first, one page at a time;
  - `GET /:id` one return, with the batches its packs came from and the pickup address;
  - `GET /:id/photos/:place`, large or `?size=small`, as WebP, `private, no-store`;
  - `POST /:id/accept`, and `POST /:id/refuse` with a reason;
  - `POST /:id/pickup` to book it and `PATCH /:id/pickup` to correct it: the courier and tracking number;
  - `POST /:id/received`: how many packs of each line arrived, how many go back on sale into which batch, and an optional note for the customer.
- **`POST /:id/refund` is for Super Users only** (`403` for Admins). It gives back the packs that arrived, at their price, and the order's delivery charge once every pack of it is back, if that hasn't gone back already. If nothing arrived, it answers `409`. Razorpay is asked once the refund and its audit entry are saved, and its webhook says when the money is back, as for any refund.
- **Only a Super User sees a return's money** in its view.
- **A step someone else took meanwhile** answers `409`.
- **Back on sale:** a pack goes back into a batch with 6 months or more left, as a stock movement `RETURNED`. Staff judge the seal; the API checks the date. Written-off packs never come back into stock.
- **The audit log** records each step on the order, but not reading:
  - `order.return_accepted`;
  - `order.return_refused`, with the reason;
  - `order.return_pickup_booked` and `order.return_pickup_corrected`;
  - `order.return_received`, with what arrived and the note;
  - `order.return_refunded`, with the refund and its amount.
- **The customer is emailed at each step:**
  - accepted;
  - refused, with the reason;
  - pickup booked or corrected;
  - checked;
  - the money back, as for any refund.

### The console

- **Orders has a Returns tab** for all staff, showing how many returns wait for a decision. Refunds, for Super Users, is the third tab.
- **The list's chips:**
  - To decide (the default, oldest first);
  - Pickup to book;
  - Pickup booked;
  - Arrived;
  - Money given back;
  - Refused;
  - All.
- **A return's page:**
  - its next step, with the buttons for it;
  - what the customer said;
  - the packs: how many arrived, went back on sale or were written off;
  - the photos;
  - where to collect from;
  - its steps;
  - for Super Users, its money.
- **The dialogs:**
  - accept;
  - refuse, with a required reason;
  - book or correct the pickup;
  - check what arrived, with a box for each batch the packs may go back into;
  - give the money back, naming the amount.
- **Photos are drawn on a canvas.** The console fetches each one with the staff sign-in, decodes it with `createImageBitmap` and draws it. The console's security policy stays as it is, with no `blob:` images (ADR 0031). Signing out forgets them.
- **The stock history and the audit log** name the new reasons and steps in words.

### The website

- **The order's page follows each return:**
  - its steps, with dates and times in India;
  - why it was refused, with "Return packs" again;
  - the courier and tracking number while it's on its way;
  - how many packs of each line arrived, with staff's note;
  - the money, including the delivery charge when that went back.
- **It knows every status.** Before, an accepted return made the order's page fail.

## The checks

- **The API:** 1520 tests in 136 suites. The smoke test runs 110 checks, including that customers can't use the staff returns routes.
- **The database's rules,** on a throwaway PostgreSQL:
  - 82 checks;
  - two refunds of the same delivery charge at once, one refused;
  - the checks of 16A (34) and of the sales summaries (12) still pass.
- **A run of the API** on a throwaway database: 15 checks.
- **Deliberate breaks, one at a time:** 79 in the API and 53 in its SQL. The 12 first missed showed gaps in the tests, which were closed, and then all were caught.
- **The console:** 1010 tests. **The website:** 630 tests in 42 files.
- **By hand, by the owner, on 2026-12-03,** against the real API. They refused a return, then took one from asked to money back, with a part refund in Razorpay's test mode.

## Consequences

- **A return goes from asked to money back.** Every step is told to the customer and recorded.
- **A payment may go back in parts.** The sales reports take off only what went back.
- **Admins never see or handle money.** A Super User sends it.
- **The pickup is booked with the courier by hand,** outside the shop; the shop only records it.
- **Still to come:**
  - GST credit notes, with the invoices, once the company is registered;
  - the owner's refund policy text.

## Alternatives considered

- **Refunding what was asked, whatever arrived:** the owner chose to pay only for what arrived.
- **Refusing without a reason:** the customer wouldn't know why. The owner made the reason required.
- **Admins giving the money back:** money stays with Super Users.
- **Showing photos from a `blob:` address:** the console's security policy would have to allow it. A canvas needs no change.
- **Every returned pack back on sale:** an opened or nearly expired pack must not be sold again.

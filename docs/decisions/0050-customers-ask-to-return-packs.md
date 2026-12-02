# 0050. Customers ask to return packs

- Status: Accepted and implemented (part 16A)
- Date: 2026-12-02

## Context

Until now, an order could be cancelled until it shipped (ADR 0028), and after that nothing: section 6 of the requirements said "Returns are still to come". Part 16 adds returns. Part 16A lets customers ask; part 16B lets staff handle what is asked, and sends the money back.

The owner's choices, on 2026-11-29:
- **what may come back:** only packs that arrived damaged, are the wrong item or are past their date. No change-of-mind returns;
- **when:** within 7 days of delivery;
- **which packs:** the customer chooses them, so a return may be part of an order;
- **photos:** required, 1 to 3, checked and re-encoded by the API as product photos are, their hidden details removed, seen by staff only;
- **the migration:** three new tables only, no existing table changed.

After trying it by hand, the owner asked on 2026-11-29 that a return photo be of **any size a phone makes**, with only its file size checked, and named JPG, JPEG, PNG, HEIC, HEIF and WebP. Reading HEIC and HEIF needs an HEVC decoder, which the image library we use (sharp 0.35.5, prebuilt) does not have. Adding one (libheif-js, a 9 MB WebAssembly build under the LGPL) was offered; the owner chose **no HEIC for now**. An iPhone sends a JPEG copy to a page that does not ask for HEIC.

## Decision

### The data

- **Migration `20261129120000_return_requests`:** three tables, `returns`, `return_lines` and `return_photos`, and the types `ReturnReason` (`DAMAGED`, `WRONG_ITEM`, `EXPIRED`) and `ReturnStatus` (`REQUESTED` for now). No existing table changes.
- **The database keeps the rules itself,** whatever code writes to it:
  - a return is only of a delivered order, numbered 1 to 10 within it, its reference the order's with `-R` and its number, such as `7KQ2M9XDPA-R1`;
  - what was asked never changes, and a return is never deleted;
  - each line is a line of the same order, and all returns of a line together never ask for more packs than were delivered. The order line is locked while this is counted, so two returns at once cannot both take the last pack;
  - a photo is attached once, to a return of its own order, in place 1 to 3, and only a photo not yet attached may be deleted;
  - a note is at most 1,000 characters.

### The API

- **Two customer routes:**
  - `POST /v1/me/orders/:id/return-photos`: one photo as the raw body, at most 10 MB, answering its ID;
  - `POST /v1/me/orders/:id/returns`: the lines (SKU and packs), the reason, a note and 1 to 3 photo IDs, answering the order with its returns.
- **Each checks first** that the order is the caller's, delivered, and within 7 days of delivery, to the moment, before a photo is even decoded.
- **A photo** is re-encoded to two WebP files (1600 and 400 pixels on the longest side, never enlarged), so nothing hidden in it is kept, such as where it was taken. Its type is told by its first bytes: JPEG, PNG or WebP. Its size in pixels is free, with one ceiling of **250 megapixels**, so a small file claiming a huge image (a "decompression bomb") cannot fill the memory; the largest phone cameras make 200. Product photos keep their own rules (at least 400 pixels a side, at most 50 megapixels, ADR 0023): `processImage` takes the rules to check by.
- **One photo is decoded at a time,** and 10 more may wait.
- **Photos are kept privately,** in `PRIVATE_MEDIA_DIR` (by default `storage/private`), never under the served `MEDIA_DIR`. The API refuses to start if one folder is inside the other.
- **At most 6 photos wait** for their return per order. One not sent within an hour is deleted with its files by the expiry job, at most 100 a run.
- **The order's page** in the API now shows `returnUntil` and its returns, each with its lines, reason, note, status and how many photos.
- **Rate limits:** 60 photos and 30 returns an hour per customer.

### The website

- **"Return packs"** on a delivered order's page, while its 7 days last and packs are left, opens `/orders/:id/return`: the packs of each line, the reason, a note and the photos.
- **One form, which works without JavaScript.** The website's server sends each photo to the API, then the return. If the return is refused, the photos the API already took come back as "Photos already added", so they are not sent again.
- **With JavaScript,** each photo shows as it is picked, from a `blob:` address, and is checked at once.
- **The type is told by the first bytes,** on the website's server, and the photo is sent as that. If any photo is not JPEG, PNG or WebP, nothing is sent. In the browser a file's type is only a hint: Chrome on Windows gives a HEIC photo no type at all.
- **The order's page** shows each return, with its reference, packs, reason and note.
- **Every form is limited:** 64 kB, and the return page 3 × 10 MB more. A form without a length is refused (`411`).
- **A slow upload renews the sign-in** when fewer than 3 minutes are left.

## The checks

- **The API:** 1458 tests in 133 suites; the smoke test, 109 checks.
- **The database's rules** on a throwaway PostgreSQL: 34 checks, and two sessions racing for the last pack.
- **The website:** 627 tests in 42 files; every build started and checked under a stand-in API.
- **In headless Chrome against the real API,** on a throwaway database: the whole request, 11 checks; then the photo sizes, 7 checks, an 8160 × 6144 photo kept as 1600 × 1205 in under half a second.
- **Deliberate breaks, one at a time:** 65 and 21 in the API and its SQL, 53 in the website, 27 for the photo sizes, all caught.
- **By hand, by the owner, on 2026-11-29 and 2026-12-02,** against the real API.

## Consequences

- **Customers can ask** for damaged, wrong or expired packs back, part of an order or all of it, within 7 days, with photos.
- **Nothing more happens yet.** A return stays `REQUESTED` until part 16B: staff accept or refuse it, book the pickup and check the packs, and a Super User sends the money back. The emails wait for 16B too.
- **Photos from any phone are taken,** whatever their size, unless they are HEIC or HEIF. Those are refused with a message, and a customer sends a JPEG instead.
- **Private photos are files on the server** for now, like the product images; both move to object storage before production.

## Alternatives considered

- **Reading HEIC with libheif-js:** possible, in a worker thread, but 9 MB of WebAssembly under the LGPL for something an iPhone already avoids. The owner chose not to, for now.
- **No pixel ceiling at all:** a 10 MB file can claim billions of pixels and stop the API.
- **Keeping the 400-pixel least side:** the owner asked for any size; a blurry return photo still shows the damage.
- **Photos sent with the return in one request:** a large body read before the order is checked. One photo per request is checked first and fails alone.
- **Photos in the served media folder:** anyone with the address could see a customer's photos.

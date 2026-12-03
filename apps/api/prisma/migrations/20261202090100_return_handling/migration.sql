-- Part 16B (ADR 0051): staff handle a return, and a Super User gives its
-- money back, by the owner's choices on 2026-11-29 and 2026-12-02:
-- - Admins and Super Users accept a request or refuse it, with a reason
--   the customer sees, book the courier's pickup, and check what arrived:
--   how many packs of each line, and how many go back on sale;
-- - only a Super User gives the money back: the price of the packs that
--   arrived, and the delivery charge once every pack of the order has;
-- - a payment may now go back in parts, one per return, never more than
--   was paid.
-- No row is changed, and nothing is lost.

-- AlterTable
ALTER TABLE "returns" ADD COLUMN     "decidedAt" TIMESTAMP(3),
ADD COLUMN     "decidedById" UUID,
ADD COLUMN     "refusalReason" TEXT,
ADD COLUMN     "pickupBookedAt" TIMESTAMP(3),
ADD COLUMN     "pickupBookedById" UUID,
ADD COLUMN     "courierName" TEXT,
ADD COLUMN     "trackingNumber" TEXT,
ADD COLUMN     "receivedAt" TIMESTAMP(3),
ADD COLUMN     "receivedById" UUID,
ADD COLUMN     "checkNote" TEXT;

-- AlterTable
ALTER TABLE "return_lines" ADD COLUMN     "arrivedPacks" INTEGER,
ADD COLUMN     "backOnSalePacks" INTEGER;

-- AlterTable
ALTER TABLE "refunds" ADD COLUMN     "returnId" UUID,
ADD COLUMN     "deliveryRupees" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "requestedById" UUID;

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "returnId" UUID;

-- A payment may now have several refunds, one for each return: only a
-- whole one stays once per payment.
DROP INDEX "refunds_razorpayPaymentId_key";
CREATE INDEX "refunds_razorpayPaymentId_idx" ON "refunds"("razorpayPaymentId");
CREATE UNIQUE INDEX "refunds_whole_once_per_payment" ON "refunds"("razorpayPaymentId") WHERE ("reason" <> 'RETURNED');

-- CreateIndex
CREATE UNIQUE INDEX "refunds_returnId_key" ON "refunds"("returnId");

-- CreateIndex
CREATE INDEX "refunds_requestedById_idx" ON "refunds"("requestedById");

-- CreateIndex
CREATE INDEX "returns_decidedById_idx" ON "returns"("decidedById");

-- CreateIndex
CREATE INDEX "returns_pickupBookedById_idx" ON "returns"("pickupBookedById");

-- CreateIndex
CREATE INDEX "returns_receivedById_idx" ON "returns"("receivedById");

-- Each step of an order is told once, and each step of a return once.
-- Corrections may come again.
DROP INDEX "notifications_once_per_order";
CREATE UNIQUE INDEX "notifications_once_per_order" ON "notifications"("orderId", "kind") WHERE ("refundId" IS NULL AND "returnId" IS NULL AND "kind" != 'SHIPMENT_CORRECTED');
CREATE UNIQUE INDEX "notifications_once_per_return" ON "notifications"("returnId", "kind") WHERE ("kind" != 'RETURN_PICKUP_CORRECTED');

-- AddForeignKey
ALTER TABLE "returns" ADD CONSTRAINT "returns_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "returns" ADD CONSTRAINT "returns_pickupBookedById_fkey" FOREIGN KEY ("pickupBookedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "returns" ADD CONSTRAINT "returns_receivedById_fkey" FOREIGN KEY ("receivedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "returns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "returns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The rules the database keeps, whatever the code does.

-- Each step says when and who, from the step it is taken on. A refusal
-- says why, in at most 1,000 characters; the courier and tracking number
-- are as for shipping an order; the note on what arrived is optional.
-- "IS NOT NULL" is spelled out: a check whose answer is NULL passes.
ALTER TABLE "returns" ADD CONSTRAINT "returns_steps_chk" CHECK (
    (("decidedAt" IS NOT NULL) = ("status" <> 'REQUESTED'))
    AND (("decidedById" IS NOT NULL) = ("decidedAt" IS NOT NULL))
    AND (("refusalReason" IS NOT NULL) = ("status" = 'REFUSED'))
    AND ("refusalReason" IS NULL
         OR char_length(btrim("refusalReason")) BETWEEN 1 AND 1000)
    AND (("pickupBookedAt" IS NOT NULL)
         = ("status" IN ('PICKUP_BOOKED', 'RECEIVED', 'REFUNDED')))
    AND (("pickupBookedById" IS NOT NULL) = ("pickupBookedAt" IS NOT NULL))
    AND (("courierName" IS NOT NULL) = ("pickupBookedAt" IS NOT NULL))
    AND (("trackingNumber" IS NOT NULL) = ("pickupBookedAt" IS NOT NULL))
    AND ("courierName" IS NULL
         OR (char_length("courierName") BETWEEN 2 AND 60
             AND "courierName" = btrim("courierName")))
    AND ("trackingNumber" IS NULL
         OR "trackingNumber" ~ '^[A-Za-z0-9][A-Za-z0-9-]{3,39}$')
    AND (("receivedAt" IS NOT NULL) = ("status" IN ('RECEIVED', 'REFUNDED')))
    AND (("receivedById" IS NOT NULL) = ("receivedAt" IS NOT NULL))
    AND ("checkNote" IS NULL OR "receivedAt" IS NOT NULL)
    AND ("checkNote" IS NULL
         OR char_length(btrim("checkNote")) BETWEEN 1 AND 1000)
);

-- What arrived of a line is counted with how many of those go back on
-- sale, both at once: never more than was asked for, nor more on sale than
-- arrived.
ALTER TABLE "return_lines" ADD CONSTRAINT "return_lines_arrived_chk" CHECK (
    (("arrivedPacks" IS NULL) = ("backOnSalePacks" IS NULL))
    AND ("arrivedPacks" IS NULL
         OR ("arrivedPacks" BETWEEN 0 AND "packs"
             AND "backOnSalePacks" BETWEEN 0 AND "arrivedPacks"))
);

-- Only the money for a return gives back its delivery charge, and only it
-- names a return and the Super User who sent it.
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_return_chk" CHECK (
    "deliveryRupees" >= 0
    AND (("reason" = 'RETURNED') = ("returnId" IS NOT NULL))
    AND (("reason" = 'RETURNED') = ("requestedById" IS NOT NULL))
    AND ("reason" = 'RETURNED' OR "deliveryRupees" = 0)
);

-- An email about a return names it, and only such an email does.
ALTER TABLE "notifications" DROP CONSTRAINT "notifications_details_chk";
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_details_chk" CHECK (
    (("refundId" IS NOT NULL) = ("kind" IN ('REFUND_PROCESSED', 'REFUND_FAILED')))
    AND (("returnId" IS NOT NULL) = ("kind" IN ('RETURN_ACCEPTED', 'RETURN_REFUSED', 'RETURN_PICKUP_BOOKED', 'RETURN_PICKUP_CORRECTED', 'RETURN_RECEIVED')))
    AND (("sentAt" IS NOT NULL) = ("status" = 'SENT'))
    AND ("status" = 'WAITING' OR "attempts" >= 1)
);

-- A returned pack goes back on sale into a batch its order took packs
-- from, like a released one, and names its order.
ALTER TABLE "stock_movements" DROP CONSTRAINT "stock_movements_change_chk";
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_change_chk" CHECK (
    "change" <> 0
    AND ("reason" NOT IN ('RECEIVED', 'RELEASED', 'RETURNED') OR "change" > 0)
    AND ("reason" NOT IN ('DAMAGED', 'EXPIRED', 'ORDERED') OR "change" < 0)
    AND (("reason" IN ('ORDERED', 'RELEASED', 'RETURNED')) = ("orderId" IS NOT NULL))
);

-- An order gives back to a batch, released or returned, at most what it
-- took from it.
CREATE OR REPLACE FUNCTION stock_movements_release_what_was_ordered() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."reason" IN ('RELEASED', 'RETURNED') AND NEW."change" + (
    SELECT COALESCE(sum("change"), 0) FROM "stock_movements"
     WHERE "orderId" = NEW."orderId" AND "batchId" = NEW."batchId"
  ) > 0 THEN
    RAISE EXCEPTION 'an order gives back at most what it took from a batch'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

-- As before (part 16A), and now a return moves on, one step at a time:
-- accepted or refused, the pickup booked, what arrived checked, then the
-- money back. Each step is taken by staff, and once taken never changes,
-- but for the courier and tracking number while the pickup is on its way.
-- What arrived is counted before the return is received, and the money is
-- given back before it is refunded.
CREATE OR REPLACE FUNCTION returns_keep_what_was_asked() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a return is never deleted'
      USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'REQUESTED' OR NOT EXISTS (
      SELECT 1 FROM "orders"
       WHERE "id" = NEW."orderId" AND "status" = 'DELIVERED'
         AND "reference" || '-R' || NEW."number" = NEW."reference"
    ) THEN
      RAISE EXCEPTION 'a return is for a delivered order, under its reference and number'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW."id", NEW."orderId", NEW."number", NEW."reference", NEW."reason",
      NEW."note", NEW."createdAt")
     IS DISTINCT FROM
     (OLD."id", OLD."orderId", OLD."number", OLD."reference", OLD."reason",
      OLD."note", OLD."createdAt") THEN
    RAISE EXCEPTION 'what a return asked for never changes'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."status" <> OLD."status" AND NOT (
       (OLD."status" = 'REQUESTED' AND NEW."status" IN ('ACCEPTED', 'REFUSED'))
    OR (OLD."status" = 'ACCEPTED' AND NEW."status" = 'PICKUP_BOOKED')
    OR (OLD."status" = 'PICKUP_BOOKED' AND NEW."status" = 'RECEIVED')
    OR (OLD."status" = 'RECEIVED' AND NEW."status" = 'REFUNDED')
  ) THEN
    RAISE EXCEPTION 'a return moves on one step at a time'
      USING ERRCODE = 'check_violation';
  END IF;
  IF (OLD."decidedAt" IS NOT NULL
      AND (NEW."decidedAt", NEW."decidedById", NEW."refusalReason")
          IS DISTINCT FROM
          (OLD."decidedAt", OLD."decidedById", OLD."refusalReason"))
     OR (OLD."pickupBookedAt" IS NOT NULL
         AND (NEW."pickupBookedAt", NEW."pickupBookedById")
             IS DISTINCT FROM (OLD."pickupBookedAt", OLD."pickupBookedById"))
     OR (OLD."status" <> 'PICKUP_BOOKED' AND OLD."courierName" IS NOT NULL
         AND (NEW."courierName", NEW."trackingNumber")
             IS DISTINCT FROM (OLD."courierName", OLD."trackingNumber"))
     OR (OLD."receivedAt" IS NOT NULL
         AND (NEW."receivedAt", NEW."receivedById", NEW."checkNote")
             IS DISTINCT FROM
             (OLD."receivedAt", OLD."receivedById", OLD."checkNote")) THEN
    RAISE EXCEPTION 'a return''s steps never change once taken'
      USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1
      FROM unnest(ARRAY[NEW."decidedById", NEW."pickupBookedById",
                        NEW."receivedById"]) AS a("id")
     WHERE a."id" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "users" u
        WHERE u."id" = a."id" AND u."role" IN ('ADMIN', 'SUPER_USER')
     )
  ) THEN
    RAISE EXCEPTION 'only staff take a return''s steps'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."status" = 'RECEIVED' AND OLD."status" <> 'RECEIVED' AND EXISTS (
    SELECT 1 FROM "return_lines"
     WHERE "returnId" = NEW."id" AND "arrivedPacks" IS NULL
  ) THEN
    RAISE EXCEPTION 'a return is received once what arrived of each line is counted'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."status" = 'REFUNDED' AND NOT EXISTS (
    SELECT 1 FROM "refunds" WHERE "returnId" = NEW."id"
  ) THEN
    RAISE EXCEPTION 'a return is refunded once its money goes back'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

-- As before (part 16A), but a refused return's packs may be asked for
-- again. And what arrived of a line is counted once, while its pickup is
-- on its way; nothing else of a line ever changes.
CREATE OR REPLACE FUNCTION return_lines_fit_their_order() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  delivered INTEGER;
  returned INTEGER;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW."id", NEW."returnId", NEW."orderItemId", NEW."packs")
       IS DISTINCT FROM
       (OLD."id", OLD."returnId", OLD."orderItemId", OLD."packs")
       OR OLD."arrivedPacks" IS NOT NULL
       OR NOT EXISTS (
         SELECT 1 FROM "returns"
          WHERE "id" = NEW."returnId" AND "status" = 'PICKUP_BOOKED'
       ) THEN
      RAISE EXCEPTION 'what arrived of a return''s line is counted once, when it arrives'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a return''s lines never change'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."arrivedPacks" IS NOT NULL THEN
    RAISE EXCEPTION 'what arrived is counted when it arrives'
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT i."packs" INTO delivered
    FROM "order_items" i
    JOIN "returns" r ON r."orderId" = i."orderId"
   WHERE i."id" = NEW."orderItemId" AND r."id" = NEW."returnId"
     FOR UPDATE OF i;
  IF delivered IS NULL THEN
    RAISE EXCEPTION 'a return sends back lines of its own order'
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT COALESCE(SUM(l."packs"), 0) INTO returned
    FROM "return_lines" l
    JOIN "returns" r ON r."id" = l."returnId"
   WHERE l."orderItemId" = NEW."orderItemId" AND r."status" <> 'REFUSED';
  IF returned + NEW."packs" > delivered THEN
    RAISE EXCEPTION 'the returns of a line never send back more packs than it delivered'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER return_lines_fit_their_order ON "return_lines";
CREATE TRIGGER return_lines_fit_their_order
  BEFORE INSERT OR UPDATE OR DELETE ON "return_lines"
  FOR EACH ROW EXECUTE FUNCTION return_lines_fit_their_order();

-- A whole refund gives back a whole payment, as before (part 9). A
-- return's gives back part of the payment that paid its order, sent by a
-- Super User once what arrived is counted: the price of each pack that
-- arrived, and the delivery charge, once, only when every pack of the
-- order has arrived. All of a payment's refunds never give back more than was paid.
-- The payment is locked first, so two refunds at once are counted one
-- after the other.
CREATE OR REPLACE FUNCTION refunds_match_their_payment() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  paid INTEGER;
  order_id UUID;
  lines INTEGER;
  ordered INTEGER;
  arrived INTEGER;
BEGIN
  SELECT p."amountRupees", p."orderId" INTO paid, order_id
    FROM "payments" p
   WHERE p."id" = NEW."paymentId" AND p."razorpayPaymentId" = NEW."razorpayPaymentId"
     FOR UPDATE;
  IF NEW."reason" <> 'RETURNED' THEN
    IF NOT EXISTS (
      SELECT 1 FROM "payments"
       WHERE "id" = NEW."paymentId" AND "amountRupees" = NEW."amountRupees"
    ) THEN
      RAISE EXCEPTION 'a refund gives back a whole payment'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."reason" IN ('CANCELLED_BY_CUSTOMER', 'CANCELLED_BY_STAFF') AND NOT EXISTS (
      SELECT 1 FROM "payments" p
        JOIN "orders" o ON o."id" = p."orderId"
       WHERE p."id" = NEW."paymentId"
         AND p."razorpayPaymentId" = NEW."razorpayPaymentId"
         AND o."status" IN ('PAID', 'PACKED')
    ) THEN
      RAISE EXCEPTION 'a cancelled order gives back the payment that paid it, before it ships'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    IF paid IS NULL OR NOT EXISTS (
      SELECT 1 FROM "returns"
       WHERE "id" = NEW."returnId" AND "orderId" = order_id
         AND "status" = 'RECEIVED'
    ) THEN
      RAISE EXCEPTION 'a return''s money goes back from the payment that paid its order, once it is received'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM "users"
       WHERE "id" = NEW."requestedById" AND "role" = 'SUPER_USER'
    ) THEN
      RAISE EXCEPTION 'only a Super User gives a return''s money back'
        USING ERRCODE = 'check_violation';
    END IF;
    SELECT COALESCE(SUM(l."arrivedPacks" * i."priceRupees"), 0) INTO lines
      FROM "return_lines" l
      JOIN "order_items" i ON i."id" = l."orderItemId"
     WHERE l."returnId" = NEW."returnId";
    IF NEW."amountRupees" <> lines + NEW."deliveryRupees" THEN
      RAISE EXCEPTION 'a return gives back the price of the packs that arrived'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."deliveryRupees" > 0 THEN
      SELECT SUM(i."packs") INTO ordered
        FROM "order_items" i WHERE i."orderId" = order_id;
      SELECT COALESCE(SUM(l."arrivedPacks"), 0) INTO arrived
        FROM "return_lines" l
        JOIN "returns" r ON r."id" = l."returnId"
       WHERE r."orderId" = order_id;
      IF arrived <> ordered OR NOT EXISTS (
        SELECT 1 FROM "orders"
         WHERE "id" = order_id AND "deliveryChargeRupees" = NEW."deliveryRupees"
      ) OR EXISTS (
        SELECT 1 FROM "refunds"
         WHERE "paymentId" = NEW."paymentId" AND "deliveryRupees" > 0
      ) THEN
        RAISE EXCEPTION 'the delivery charge goes back once every pack of the order has arrived'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;
  IF paid IS NOT NULL AND NEW."amountRupees" + (
    SELECT COALESCE(SUM("amountRupees"), 0) FROM "refunds"
     WHERE "razorpayPaymentId" = NEW."razorpayPaymentId"
  ) > paid THEN
    RAISE EXCEPTION 'a payment''s refunds never give back more than was paid'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

-- As before (part 12G), and what a refund gives back for a return, and who
-- sent it, never change either.
CREATE OR REPLACE FUNCTION refunds_move_forward() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a refund is never deleted'
      USING ERRCODE = 'check_violation';
  END IF;
  IF (NEW."id", NEW."paymentId", NEW."razorpayPaymentId", NEW."amountRupees",
      NEW."reason", NEW."createdAt", NEW."returnId", NEW."deliveryRupees",
      NEW."requestedById")
     IS DISTINCT FROM
     (OLD."id", OLD."paymentId", OLD."razorpayPaymentId", OLD."amountRupees",
      OLD."reason", OLD."createdAt", OLD."returnId", OLD."deliveryRupees",
      OLD."requestedById") THEN
    RAISE EXCEPTION 'what a refund gives back never changes'
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."razorpayRefundId" IS NOT NULL
     AND NEW."razorpayRefundId" IS DISTINCT FROM OLD."razorpayRefundId" THEN
    RAISE EXCEPTION 'a refund keeps its Razorpay refund'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."status" <> OLD."status" AND NOT (
       (OLD."status" = 'REQUESTED' AND NEW."status" IN ('PENDING', 'PROCESSED', 'FAILED'))
    OR (OLD."status" = 'PENDING' AND NEW."status" IN ('PROCESSED', 'FAILED'))
  ) THEN
    RAISE EXCEPTION 'a refund''s status only moves forward'
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."givenBackAt" IS NOT NULL
     AND (NEW."givenBackAt", NEW."givenBackNote", NEW."givenBackById")
         IS DISTINCT FROM
         (OLD."givenBackAt", OLD."givenBackNote", OLD."givenBackById") THEN
    RAISE EXCEPTION 'a refund given back by hand stays so'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

-- As before (part 10), and an email about a return tells the step its
-- return is at, a return of the same order.
CREATE OR REPLACE FUNCTION notifications_tell_the_truth() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."status" <> 'WAITING' OR NEW."attempts" <> 0 THEN
    RAISE EXCEPTION 'a new email waits to be sent'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."kind" IN ('REFUND_PROCESSED', 'REFUND_FAILED') THEN
    IF NOT EXISTS (
      SELECT 1 FROM "refunds" r
        JOIN "payments" p ON p."id" = r."paymentId"
       WHERE r."id" = NEW."refundId"
         AND p."orderId" = NEW."orderId"
         AND r."status" = CASE NEW."kind"
                            WHEN 'REFUND_PROCESSED' THEN 'PROCESSED'
                            ELSE 'FAILED'
                          END::"RefundStatus"
    ) THEN
      RAISE EXCEPTION 'an email about a refund tells what happened to one of its order''s refunds'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW."kind" IN ('RETURN_ACCEPTED', 'RETURN_REFUSED',
                       'RETURN_PICKUP_BOOKED', 'RETURN_PICKUP_CORRECTED',
                       'RETURN_RECEIVED') THEN
    IF NOT EXISTS (
      SELECT 1 FROM "returns"
       WHERE "id" = NEW."returnId" AND "orderId" = NEW."orderId"
         AND "status" = CASE NEW."kind"
                          WHEN 'RETURN_ACCEPTED' THEN 'ACCEPTED'
                          WHEN 'RETURN_REFUSED' THEN 'REFUSED'
                          WHEN 'RETURN_PICKUP_BOOKED' THEN 'PICKUP_BOOKED'
                          WHEN 'RETURN_PICKUP_CORRECTED' THEN 'PICKUP_BOOKED'
                          ELSE 'RECEIVED'
                        END::"ReturnStatus"
    ) THEN
      RAISE EXCEPTION 'an email about a return tells the step it is at'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NOT EXISTS (
    SELECT 1 FROM "orders"
     WHERE "id" = NEW."orderId"
       AND "status" = CASE NEW."kind"
                        WHEN 'ORDER_PAID' THEN 'PAID'
                        WHEN 'ORDER_PACKED' THEN 'PACKED'
                        WHEN 'ORDER_SHIPPED' THEN 'SHIPPED'
                        WHEN 'SHIPMENT_CORRECTED' THEN 'SHIPPED'
                        WHEN 'ORDER_DELIVERED' THEN 'DELIVERED'
                        WHEN 'ORDER_CANCELLED' THEN 'CANCELLED'
                      END::"OrderStatus"
  ) THEN
    RAISE EXCEPTION 'an email about an order tells the status it is in'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

-- As before (part 10), with the return it is about.
CREATE OR REPLACE FUNCTION notifications_move_forward() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'an email about an order is never deleted'
      USING ERRCODE = 'check_violation';
  END IF;
  IF (NEW."id", NEW."kind", NEW."orderId", NEW."refundId", NEW."returnId",
      NEW."createdAt")
     IS DISTINCT FROM
     (OLD."id", OLD."kind", OLD."orderId", OLD."refundId", OLD."returnId",
      OLD."createdAt") THEN
    RAISE EXCEPTION 'what an email is about never changes'
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."status" <> 'WAITING' THEN
    RAISE EXCEPTION 'an email that is sent or failed stays as it is'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."attempts" < OLD."attempts" THEN
    RAISE EXCEPTION 'an email''s tries only add up'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

-- As before (part 15C), and a return's refund is taken off by what it gave
-- back: on each line the packs that arrived, at their price, with their
-- share of the line's GST, rounded to the rupee; and on the order its
-- delivery charge if that went back too, without counting the order as
-- refunded, since the rest of it stays sold.
CREATE OR REPLACE FUNCTION rebuild_sales_summaries(first_day DATE, last_day DATE)
RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('rebuild_sales_summaries'));
  -- Each payment on the day it was paid (an unpaid one has no paidAt, so
  -- none of these days), and each refund of one on the day it was made.
  WITH "found" AS (
    SELECT p."orderId", p."method",
           (p."paidAt" + INTERVAL '330 minutes')::date AS "day",
           false AS "refunded",
           NULL::uuid AS "returnId",
           0 AS "deliveryRupees"
      FROM "payments" p
     WHERE (first_day IS NULL
            OR p."paidAt" >= first_day - INTERVAL '330 minutes')
       AND p."paidAt" < (last_day + 1) - INTERVAL '330 minutes'
    UNION ALL
    SELECT p."orderId", p."method",
           (r."createdAt" + INTERVAL '330 minutes')::date,
           true,
           r."returnId",
           r."deliveryRupees"
      FROM "refunds" r
      JOIN "payments" p ON p."razorpayPaymentId" = r."razorpayPaymentId"
     WHERE (first_day IS NULL
            OR r."createdAt" >= first_day - INTERVAL '330 minutes')
       AND r."createdAt" < (last_day + 1) - INTERVAL '330 minutes'
  ),
  "events" AS (
    SELECT row_number() OVER () AS "key", f.* FROM "found" f
  ),
  -- What each event counts of each line: all of its packs, or for a
  -- return's refund the packs that arrived, at their price, with their
  -- share of the line's GST.
  "event_lines" AS (
    SELECT e."key", e."day", e."method", e."refunded", o."deliveryState",
           i."productId", i."productName", i."topCategoryId",
           i."topCategoryName", i."subcategoryId", i."subcategoryName",
           i."brandId", i."brandName",
           CASE WHEN e."returnId" IS NULL THEN i."packs"
                ELSE COALESCE(l."arrivedPacks", 0) END AS "packs",
           CASE WHEN e."returnId" IS NULL THEN i."lineTotalRupees"
                ELSE COALESCE(l."arrivedPacks", 0) * i."priceRupees"
           END AS "rupees",
           CASE WHEN e."returnId" IS NULL THEN i."gstRupees"
                ELSE round(i."gstRupees" * COALESCE(l."arrivedPacks", 0)::numeric
                           / i."packs")::integer
           END AS "gstRupees"
      FROM "events" e
      JOIN "orders" o ON o."id" = e."orderId"
      JOIN "order_items" i ON i."orderId" = o."id"
      LEFT JOIN "return_lines" l
        ON l."returnId" = e."returnId" AND l."orderItemId" = i."id"
  ),
  "old_lines" AS (
    DELETE FROM "daily_line_sales"
     WHERE (first_day IS NULL OR "day" >= first_day) AND "day" <= last_day
  ),
  "old_orders" AS (
    DELETE FROM "daily_order_sales"
     WHERE (first_day IS NULL OR "day" >= first_day) AND "day" <= last_day
  ),
  "lines" AS (
    INSERT INTO "daily_line_sales" (
      "day", "deliveryState", "method", "productId", "productName",
      "topCategoryId", "topCategoryName", "subcategoryId", "subcategoryName",
      "brandId", "brandName",
      "soldPacks", "soldRupees", "soldGstRupees",
      "refundedPacks", "refundedRupees", "refundedGstRupees")
    SELECT x."day", x."deliveryState", x."method", x."productId",
           x."productName", x."topCategoryId", x."topCategoryName",
           x."subcategoryId", x."subcategoryName", x."brandId", x."brandName",
           SUM(CASE WHEN x."refunded" THEN 0 ELSE x."packs" END),
           SUM(CASE WHEN x."refunded" THEN 0 ELSE x."rupees" END),
           SUM(CASE WHEN x."refunded" THEN 0 ELSE x."gstRupees" END),
           SUM(CASE WHEN x."refunded" THEN x."packs" ELSE 0 END),
           SUM(CASE WHEN x."refunded" THEN x."rupees" ELSE 0 END),
           SUM(CASE WHEN x."refunded" THEN x."gstRupees" ELSE 0 END)
      FROM "event_lines" x
     WHERE x."packs" > 0
     GROUP BY x."day", x."deliveryState", x."method", x."productId",
              x."productName", x."topCategoryId", x."topCategoryName",
              x."subcategoryId", x."subcategoryName", x."brandId",
              x."brandName"
  ),
  -- Each event as a whole: a payment sells its order, a whole refund takes
  -- it all back, and a return's refund takes back its packs and the
  -- delivery charge if that went back too, without the order counting as
  -- refunded, since the rest of it stays sold.
  "event_orders" AS (
    SELECT e."day", e."method", e."refunded", o."deliveryState",
           (e."returnId" IS NULL) AS "whole",
           CASE WHEN e."returnId" IS NULL THEN o."itemsTotalRupees"
                ELSE (SELECT SUM(x."rupees") FROM "event_lines" x
                       WHERE x."key" = e."key") END AS "itemsRupees",
           CASE WHEN e."returnId" IS NULL THEN o."itemsGstRupees"
                ELSE (SELECT SUM(x."gstRupees") FROM "event_lines" x
                       WHERE x."key" = e."key") END AS "gstRupees",
           CASE WHEN e."returnId" IS NULL THEN o."deliveryChargeRupees"
                ELSE e."deliveryRupees" END AS "deliveryRupees"
      FROM "events" e
      JOIN "orders" o ON o."id" = e."orderId"
  )
  INSERT INTO "daily_order_sales" (
    "day", "deliveryState", "method",
    "soldOrders", "soldItemsRupees", "soldGstRupees", "soldDeliveryRupees",
    "refundedOrders", "refundedItemsRupees", "refundedGstRupees",
    "refundedDeliveryRupees")
  SELECT v."day", v."deliveryState", v."method",
         COUNT(*) FILTER (WHERE NOT v."refunded"),
         SUM(CASE WHEN v."refunded" THEN 0 ELSE v."itemsRupees" END),
         SUM(CASE WHEN v."refunded" THEN 0 ELSE v."gstRupees" END),
         SUM(CASE WHEN v."refunded" THEN 0 ELSE v."deliveryRupees" END),
         COUNT(*) FILTER (WHERE v."refunded" AND v."whole"),
         SUM(CASE WHEN v."refunded" THEN v."itemsRupees" ELSE 0 END),
         SUM(CASE WHEN v."refunded" THEN v."gstRupees" ELSE 0 END),
         SUM(CASE WHEN v."refunded" THEN v."deliveryRupees" ELSE 0 END)
    FROM "event_orders" v
   GROUP BY v."day", v."deliveryState", v."method";

  INSERT INTO "sales_summary_refreshes" ("id", "refreshedAt")
  VALUES (1, now() AT TIME ZONE 'UTC')
  ON CONFLICT ("id") DO UPDATE SET "refreshedAt" = EXCLUDED."refreshedAt";
END;
$$;

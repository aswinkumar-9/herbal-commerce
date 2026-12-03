-- Part 16B (ADR 0051): the new values a return's handling needs. On their
-- own: PostgreSQL uses a new enum value only once the transaction that
-- added it has ended, and the next migration's rules name them.

-- A return's steps after it is asked for: staff accept or refuse it, book
-- the courier's pickup, check what arrived, and a Super User gives the
-- money back.
ALTER TYPE "ReturnStatus" ADD VALUE 'ACCEPTED';
ALTER TYPE "ReturnStatus" ADD VALUE 'REFUSED';
ALTER TYPE "ReturnStatus" ADD VALUE 'PICKUP_BOOKED';
ALTER TYPE "ReturnStatus" ADD VALUE 'RECEIVED';
ALTER TYPE "ReturnStatus" ADD VALUE 'REFUNDED';

-- Money given back for the packs of a return: part of a payment.
ALTER TYPE "RefundReason" ADD VALUE 'RETURNED';

-- A returned pack, sealed with 6 months or more left, back on sale.
ALTER TYPE "StockReason" ADD VALUE 'RETURNED';

-- The emails about a return, to its customer.
ALTER TYPE "NotificationKind" ADD VALUE 'RETURN_ACCEPTED';
ALTER TYPE "NotificationKind" ADD VALUE 'RETURN_REFUSED';
ALTER TYPE "NotificationKind" ADD VALUE 'RETURN_PICKUP_BOOKED';
ALTER TYPE "NotificationKind" ADD VALUE 'RETURN_PICKUP_CORRECTED';
ALTER TYPE "NotificationKind" ADD VALUE 'RETURN_RECEIVED';

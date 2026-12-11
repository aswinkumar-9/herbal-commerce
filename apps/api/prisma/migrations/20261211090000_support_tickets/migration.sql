-- Support requests (part 18A, ADR 0054): a customer asks, staff reply,
-- text only.

-- CreateEnum
CREATE TYPE "TicketTopic" AS ENUM ('ORDER', 'PAYMENT', 'PRODUCT', 'ACCOUNT', 'OTHER');

-- CreateEnum
CREATE TYPE "TicketStatus" AS ENUM ('OPEN', 'ANSWERED', 'RESOLVED');

-- CreateTable
CREATE TABLE "support_tickets" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "topic" "TicketTopic" NOT NULL,
    "orderId" UUID,
    "subject" TEXT NOT NULL,
    "status" "TicketStatus" NOT NULL DEFAULT 'OPEN',
    "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answeredAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "support_tickets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_messages" (
    "id" UUID NOT NULL,
    "ticketId" UUID NOT NULL,
    "fromStaff" BOOLEAN NOT NULL,
    "staffId" UUID,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "support_tickets_reference_key" ON "support_tickets"("reference");

-- CreateIndex
CREATE INDEX "support_tickets_userId_lastMessageAt_idx" ON "support_tickets"("userId", "lastMessageAt");

-- CreateIndex
CREATE INDEX "support_tickets_status_lastMessageAt_idx" ON "support_tickets"("status", "lastMessageAt");

-- CreateIndex
CREATE INDEX "support_tickets_orderId_idx" ON "support_tickets"("orderId");

-- CreateIndex
CREATE INDEX "support_tickets_resolvedById_idx" ON "support_tickets"("resolvedById");

-- CreateIndex
CREATE INDEX "support_messages_ticketId_createdAt_idx" ON "support_messages"("ticketId", "createdAt");

-- CreateIndex
CREATE INDEX "support_messages_staffId_idx" ON "support_messages"("staffId");

-- AddForeignKey
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_messages" ADD CONSTRAINT "support_messages_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "support_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_messages" ADD CONSTRAINT "support_messages_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- A request's state: resolved exactly when it says when, and only then
-- naming who resolved it; answered only once staff replied. Its reference
-- as the API makes it, and a subject of 1 to 120 characters.
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_state_chk" CHECK (
    (("status" = 'RESOLVED') = ("resolvedAt" IS NOT NULL))
    AND ("resolvedById" IS NULL OR "status" = 'RESOLVED')
    AND ("status" <> 'ANSWERED' OR "answeredAt" IS NOT NULL)
    AND "reference" ~ '^S-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$'
    AND char_length(btrim("subject")) BETWEEN 1 AND 120
);

-- A message of 1 to 2000 characters. Only a staff message names staff.
ALTER TABLE "support_messages" ADD CONSTRAINT "support_messages_chk" CHECK (
    char_length(btrim("body")) BETWEEN 1 AND 2000
    AND ("fromStaff" OR "staffId" IS NULL)
);

-- A request is a customer's own, and names one of their own orders, if
-- any. What was asked never changes.
CREATE FUNCTION support_tickets_keep_what_was_asked() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW."id", NEW."reference", NEW."userId", NEW."topic", NEW."orderId",
        NEW."subject", NEW."createdAt")
       IS DISTINCT FROM
       (OLD."id", OLD."reference", OLD."userId", OLD."topic", OLD."orderId",
        OLD."subject", OLD."createdAt") THEN
      RAISE EXCEPTION 'what a support request asked never changes'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "users" WHERE "id" = NEW."userId" AND "role" = 'CUSTOMER'
  ) THEN
    RAISE EXCEPTION 'a support request is a customer''s'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."orderId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "orders"
     WHERE "id" = NEW."orderId" AND "userId" = NEW."userId"
  ) THEN
    RAISE EXCEPTION 'a support request names one of its customer''s own orders'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER support_tickets_keep_what_was_asked
  BEFORE INSERT OR UPDATE ON "support_tickets"
  FOR EACH ROW EXECUTE FUNCTION support_tickets_keep_what_was_asked();

-- An erased account gets no request either (ADR 0053).
CREATE TRIGGER support_tickets_not_for_erased_accounts
  BEFORE INSERT ON "support_tickets"
  FOR EACH ROW EXECUTE FUNCTION users_erased_get_nothing_new();

-- A staff reply names a staff member when it is written. A message never
-- changes, except that it names no one once that staff member is removed.
CREATE FUNCTION support_messages_stay_as_written() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."fromStaff" AND NOT EXISTS (
      SELECT 1 FROM "users"
       WHERE "id" = NEW."staffId" AND "role" IN ('ADMIN', 'SUPER_USER')
    ) THEN
      RAISE EXCEPTION 'a staff reply names who on the staff wrote it'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW."id", NEW."ticketId", NEW."fromStaff", NEW."body", NEW."createdAt")
     IS DISTINCT FROM
     (OLD."id", OLD."ticketId", OLD."fromStaff", OLD."body", OLD."createdAt")
     OR NEW."staffId" IS DISTINCT FROM OLD."staffId"
        AND NEW."staffId" IS NOT NULL THEN
    RAISE EXCEPTION 'a support message stays as it was written'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER support_messages_stay_as_written
  BEFORE INSERT OR UPDATE ON "support_messages"
  FOR EACH ROW EXECUTE FUNCTION support_messages_stay_as_written();

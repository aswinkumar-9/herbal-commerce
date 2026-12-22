-- Notifications on the website (part 18B, ADR 0055). A customer's
-- notifications are what is already kept: each step of their orders told
-- by email (the "notifications" table), and the shop's replies to their
-- support requests. Only when they last opened them is new.

-- CreateTable
CREATE TABLE "notifications_seen" (
    "userId" UUID NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notifications_seen_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE INDEX "notifications_orderId_createdAt_idx" ON "notifications"("orderId", "createdAt");

-- AddForeignKey
ALTER TABLE "notifications_seen" ADD CONSTRAINT "notifications_seen_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Every customer starts with nothing new: what happened before the
-- notifications existed was already emailed to them. In UTC, as Prisma
-- keeps every time.
INSERT INTO "notifications_seen" ("userId", "seenAt")
SELECT "id", now() AT TIME ZONE 'UTC'
  FROM "users"
 WHERE "role" = 'CUSTOMER' AND "status" <> 'ERASED';

-- Only a customer has notifications, and they are only ever seen further
-- on: seenAt never goes back, and the row never moves to someone else.
CREATE FUNCTION notifications_seen_move_on() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (
      SELECT 1 FROM "users"
       WHERE "id" = NEW."userId" AND "role" = 'CUSTOMER'
    ) THEN
      RAISE EXCEPTION 'only a customer has notifications'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW."userId" <> OLD."userId" OR NEW."seenAt" < OLD."seenAt" THEN
    RAISE EXCEPTION 'notifications are only ever seen further on'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER notifications_seen_move_on
  BEFORE INSERT OR UPDATE ON "notifications_seen"
  FOR EACH ROW EXECUTE FUNCTION notifications_seen_move_on();

-- An erased account gets nothing new (ADR 0053).
CREATE TRIGGER notifications_seen_not_for_erased_accounts
  BEFORE INSERT ON "notifications_seen"
  FOR EACH ROW EXECUTE FUNCTION users_erased_get_nothing_new();

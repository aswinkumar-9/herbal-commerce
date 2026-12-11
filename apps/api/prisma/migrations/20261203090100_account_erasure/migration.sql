-- Part 17B (ADR 0053): a customer erases their own account. The row stays
-- for the orders that point at it, with nothing of the person: the name,
-- email and password become empty, and the email is free to sign up again.

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "erasedAt" TIMESTAMP(3),
ALTER COLUMN "email" DROP NOT NULL,
ALTER COLUMN "passwordHash" DROP NOT NULL,
ALTER COLUMN "fullName" DROP NOT NULL;

-- Empty details mean an erased customer's account, and nothing else: a
-- live account always has them, and an erased one keeps none of them.
-- "IS NOT NULL" is spelled out: a check whose answer is NULL passes.
ALTER TABLE "users" ADD CONSTRAINT "users_erased_chk" CHECK (
    (("status" = 'ERASED') = ("erasedAt" IS NOT NULL))
    AND ("status" <> 'ERASED' OR "role" = 'CUSTOMER')
    AND (("email" IS NULL) = ("status" = 'ERASED'))
    AND (("passwordHash" IS NULL) = ("status" = 'ERASED'))
    AND (("fullName" IS NULL) = ("status" = 'ERASED'))
);

-- An erased account never changes again: nothing brings the person back.
-- It may still be deleted, once no order points at it.
CREATE OR REPLACE FUNCTION users_erased_stay_erased() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'an erased account never changes'
    USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER users_erased_stay_erased
  BEFORE UPDATE ON "users"
  FOR EACH ROW WHEN (OLD."status" = 'ERASED')
  EXECUTE FUNCTION users_erased_stay_erased();

-- Nothing new is saved for an erased account: no address, cart, session or
-- order saved at the very moment it was erased. The account is read with a
-- lock, so such a save waits for the erasure, then sees it and fails.
CREATE OR REPLACE FUNCTION users_erased_get_nothing_new() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  account_status "UserStatus";
BEGIN
  SELECT "status" INTO account_status
    FROM "users" WHERE "id" = NEW."userId" FOR KEY SHARE;
  IF account_status = 'ERASED' THEN
    RAISE EXCEPTION 'an erased account gets nothing new'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER addresses_not_for_erased_accounts
  BEFORE INSERT ON "addresses"
  FOR EACH ROW EXECUTE FUNCTION users_erased_get_nothing_new();

CREATE TRIGGER carts_not_for_erased_accounts
  BEFORE INSERT ON "carts"
  FOR EACH ROW EXECUTE FUNCTION users_erased_get_nothing_new();

CREATE TRIGGER sessions_not_for_erased_accounts
  BEFORE INSERT ON "sessions"
  FOR EACH ROW EXECUTE FUNCTION users_erased_get_nothing_new();

CREATE TRIGGER orders_not_for_erased_accounts
  BEFORE INSERT ON "orders"
  FOR EACH ROW EXECUTE FUNCTION users_erased_get_nothing_new();

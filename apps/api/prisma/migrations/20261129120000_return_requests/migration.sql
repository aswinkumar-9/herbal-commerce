-- Part 16A (ADR 0050): customers ask to send packs of a delivered order
-- back, within 7 days, with one reason, a note and 1 to 3 photos. Three
-- new tables; no existing table changes (the owner's choice on
-- 2026-11-29).

-- CreateEnum
CREATE TYPE "ReturnReason" AS ENUM ('DAMAGED', 'WRONG_ITEM', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ReturnStatus" AS ENUM ('REQUESTED');

-- CreateTable
CREATE TABLE "returns" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "reference" TEXT NOT NULL,
    "reason" "ReturnReason" NOT NULL,
    "note" TEXT NOT NULL,
    "status" "ReturnStatus" NOT NULL DEFAULT 'REQUESTED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "returns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "return_lines" (
    "id" UUID NOT NULL,
    "returnId" UUID NOT NULL,
    "orderItemId" UUID NOT NULL,
    "packs" INTEGER NOT NULL,

    CONSTRAINT "return_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "return_photos" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "returnId" UUID,
    "position" INTEGER,
    "fileKey" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "return_photos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "returns_reference_key" ON "returns"("reference");

-- CreateIndex
CREATE INDEX "returns_status_createdAt_idx" ON "returns"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "returns_orderId_number_key" ON "returns"("orderId", "number");

-- CreateIndex
CREATE INDEX "return_lines_orderItemId_idx" ON "return_lines"("orderItemId");

-- CreateIndex
CREATE UNIQUE INDEX "return_lines_returnId_orderItemId_key" ON "return_lines"("returnId", "orderItemId");

-- CreateIndex
CREATE UNIQUE INDEX "return_photos_fileKey_key" ON "return_photos"("fileKey");

-- CreateIndex
CREATE INDEX "return_photos_orderId_idx" ON "return_photos"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "return_photos_returnId_position_key" ON "return_photos"("returnId", "position");

-- AddForeignKey
ALTER TABLE "returns" ADD CONSTRAINT "returns_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_lines" ADD CONSTRAINT "return_lines_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "returns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_lines" ADD CONSTRAINT "return_lines_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "order_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_photos" ADD CONSTRAINT "return_photos_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_photos" ADD CONSTRAINT "return_photos_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "returns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The rules the database keeps, whatever the code does.

-- A return's number is 1 to 10, and its note says something, in at most
-- 1,000 characters. A line sends at least one pack back.
ALTER TABLE "returns" ADD CONSTRAINT "returns_number_1_to_10"
  CHECK ("number" BETWEEN 1 AND 10);
ALTER TABLE "returns" ADD CONSTRAINT "returns_note_length"
  CHECK (char_length(btrim("note")) BETWEEN 1 AND 1000);
ALTER TABLE "return_lines" ADD CONSTRAINT "return_lines_packs_above_0"
  CHECK ("packs" > 0);

-- A photo has its place, 1 to 3, exactly when it belongs to a return, and
-- a size. "IS NOT NULL" is spelled out: a check whose answer is NULL
-- passes.
ALTER TABLE "return_photos" ADD CONSTRAINT "return_photos_place"
  CHECK (("returnId" IS NULL AND "position" IS NULL)
      OR ("returnId" IS NOT NULL AND "position" IS NOT NULL
          AND "position" BETWEEN 1 AND 3));
ALTER TABLE "return_photos" ADD CONSTRAINT "return_photos_size"
  CHECK ("width" > 0 AND "height" > 0);

-- A return is asked for a delivered order only, under the order's
-- reference and its number. What was asked never changes, and a return is
-- never deleted: only its status will move (part 16B).
CREATE FUNCTION returns_keep_what_was_asked() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a return is never deleted'
      USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (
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
  RETURN NEW;
END;
$$;

CREATE TRIGGER returns_keep_what_was_asked
  BEFORE INSERT OR UPDATE OR DELETE ON "returns"
  FOR EACH ROW EXECUTE FUNCTION returns_keep_what_was_asked();

-- A line sends back packs of its own order's line, and the returns of an
-- order line never send back more packs than it delivered. The order line
-- is locked first, so two returns at once are counted one after the other.
-- A return's lines never change and are never deleted.
CREATE FUNCTION return_lines_fit_their_order() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  delivered INTEGER;
  returned INTEGER;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'a return''s lines never change'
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
  SELECT COALESCE(SUM("packs"), 0) INTO returned
    FROM "return_lines"
   WHERE "orderItemId" = NEW."orderItemId";
  IF returned + NEW."packs" > delivered THEN
    RAISE EXCEPTION 'the returns of a line never send back more packs than it delivered'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER return_lines_fit_their_order
  BEFORE INSERT OR UPDATE OR DELETE ON "return_lines"
  FOR EACH ROW EXECUTE FUNCTION return_lines_fit_their_order();

-- A photo is uploaded on its own, then attached once, to a return of the
-- order it was uploaded for, and then never changes. Only one never
-- attached may be deleted.
CREATE FUNCTION return_photos_attach_once() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."returnId" IS NOT NULL THEN
      RAISE EXCEPTION 'a return''s photo is never deleted'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."returnId" IS NOT NULL THEN
      RAISE EXCEPTION 'a photo is uploaded first, then attached'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."returnId" IS NOT NULL
     OR (NEW."id", NEW."orderId", NEW."fileKey", NEW."width", NEW."height",
         NEW."createdAt")
        IS DISTINCT FROM
        (OLD."id", OLD."orderId", OLD."fileKey", OLD."width", OLD."height",
         OLD."createdAt") THEN
    RAISE EXCEPTION 'a photo is attached once, and then never changes'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "returns"
     WHERE "id" = NEW."returnId" AND "orderId" = NEW."orderId"
  ) THEN
    RAISE EXCEPTION 'a photo is attached to a return of its own order'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER return_photos_attach_once
  BEFORE INSERT OR UPDATE OR DELETE ON "return_photos"
  FOR EACH ROW EXECUTE FUNCTION return_photos_attach_once();

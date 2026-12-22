-- A small shop for the smoke test on GitHub (part 19, ADR 0056): one
-- category, one brand, and one live product with a photo and a pack size in
-- stock, so the cart, order, return and notification checks have something
-- to buy. The photo's files are made by checks-shop-images.cjs. Only for
-- the empty database of a run on GitHub: it refuses any other.
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "products") OR EXISTS (SELECT 1 FROM "users") THEN
    RAISE EXCEPTION 'checks-shop.sql is only for an empty database';
  END IF;
END;
$$;

INSERT INTO "categories" ("id", "name", "slug", "description", "isActive", "updatedAt")
VALUES ('3c1f6a2e-8d4b-4f7a-9e2c-5b8d1a6f3e01', 'Herbal teas', 'herbal-teas',
        'Teas of leaves, roots and flowers.', true, now());

INSERT INTO "brands" ("id", "name", "slug", "updatedAt")
VALUES ('7a2e9c4b-1f6d-4e8a-b3c5-9d2f7e1a4b02', 'Vanaja Herbals', 'vanaja-herbals', now());

-- A draft first: a product goes live only once it has a photo.
INSERT INTO "products" (
  "id", "categoryId", "brandId", "name", "slug", "summary", "description",
  "ingredients", "usage", "type", "licenceNumber", "manufacturerName",
  "manufacturerAddress", "hsnCode", "gstRate", "updatedAt"
) VALUES (
  '5e8b3d1a-6c2f-4a9e-8b7d-2f4c6a1e9d03', '3c1f6a2e-8d4b-4f7a-9e2c-5b8d1a6f3e01',
  '7a2e9c4b-1f6d-4e8a-b3c5-9d2f7e1a4b02', 'Tulsi green tea', 'tulsi-green-tea',
  'Holy basil leaves with green tea.',
  'A light tea of tulsi leaves and green tea, for every day.',
  'Tulsi leaves, green tea leaves', 'One teaspoon in a cup of hot water, twice a day.',
  'FOOD_OR_SUPPLEMENT', '10024011000187', 'Vanaja Herbals',
  '14 Mill Road, Coimbatore, Tamil Nadu 641001', '0902', 5, now()
);

INSERT INTO "product_images" ("id", "productId", "fileKey", "width", "height", "altText", "updatedAt")
VALUES ('9d4a7e2c-3b8f-4d1a-a6e9-7c2b5f8d1e04', '5e8b3d1a-6c2f-4a9e-8b7d-2f4c6a1e9d03',
        'c2e7a9d4-5f1b-4c8e-9a3d-6b1f4e7c2a05', 1200, 1200,
        'A pack of tulsi green tea', now());

UPDATE "products" SET "isActive" = true
 WHERE "id" = '5e8b3d1a-6c2f-4a9e-8b7d-2f4c6a1e9d03';

INSERT INTO "product_variants" ("id", "productId", "sku", "quantity", "unit", "mrpRupees", "priceRupees", "updatedAt")
VALUES ('2b6f9a3e-7d1c-4e5a-8f2b-4a9e6d3c1f06', '5e8b3d1a-6c2f-4a9e-8b7d-2f4c6a1e9d03',
        'TUL-GRN-100', 100, 'G', 249, 219, now());

-- Stock comes only from movements: the batch starts at 0.
INSERT INTO "stock_batches" ("id", "variantId", "batchNumber", "manufacturedOn", "expiresOn", "updatedAt")
VALUES ('6f1c8e4a-2d7b-4a3f-9c5e-8b4d2a7f1e07', '2b6f9a3e-7d1c-4e5a-8f2b-4a9e6d3c1f06',
        'CHK0001', current_date - 30, current_date + 700, now());

INSERT INTO "stock_movements" ("id", "batchId", "change", "reason", "note")
VALUES ('8e3a6c1f-4b9d-4f2e-a7c8-1d5f3b9e6a08', '6f1c8e4a-2d7b-4a3f-9c5e-8b4d2a7f1e07',
        40, 'RECEIVED', 'Stock for the smoke test');

COMMIT;

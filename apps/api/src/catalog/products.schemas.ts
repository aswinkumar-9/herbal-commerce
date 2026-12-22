import { z } from 'zod';
import { ProductType } from '../generated/prisma/enums';
import { searchWords } from './product-search.schemas';
import { GST_RATES, HSN_CODE, productIssues } from './product-rules';
import { slugSchema as slug, slugify } from './slug';

// In small letters, as the database gives IDs back, so the same category
// is never taken for another one.
const categoryId = z
  .uuid('Choose a category by its ID')
  .transform((id) => id.toLowerCase());
// A product may have no brand (part 15A): null takes it away.
const brandId = z.uuid('Choose a brand by its ID').nullable();
// The other categories it is also shown in (part 15A), each once. Its main
// category stays categoryId. A change replaces the whole list, and an empty
// list shows it in its main category only. In small letters, as the
// database gives IDs back, so the same ID is never taken for another.
const otherCategoryIds = z
  .array(z.uuid('Choose each category by its ID'))
  .max(5, 'At most 5 other categories')
  .transform((ids) => ids.map((id) => id.toLowerCase()))
  .refine((ids) => new Set(ids).size === ids.length, 'List each category once');
const name = z.string().trim().min(1, 'Name is required').max(100);
// Optional text: empty, or null in a change, means none.
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((value) => value || null);
const type = z
  .enum(
    ProductType,
    'Choose AYURVEDIC_MEDICINE, FOOD_OR_SUPPLEMENT or COSMETIC',
  )
  .nullable();
// As printed, with spaces dropped and letters made capitals, so a licence
// has one form: " 25d / 123 / 2015 " is stored as "25D/123/2015".
const licenceNumber = z
  .string()
  .transform((value) => value.replace(/\s+/g, '').toUpperCase())
  .pipe(
    z
      .string()
      .max(50)
      .regex(
        /^([A-Z0-9][A-Z0-9/.-]*)?$/,
        'A licence number has letters, digits, "/", "." and "-"',
      ),
  )
  .nullable()
  .transform((value) => value || null);
const countryOfOrigin = z
  .string()
  .trim()
  .min(2, 'Enter the country of origin')
  .max(60);
// Digits only: "3004 90" is stored as "300490". Empty means none.
const hsnCode = z
  .string()
  .transform((value) => value.replace(/\s+/g, ''))
  .pipe(
    z
      .string()
      .refine(
        (value) => value === '' || HSN_CODE.test(value),
        'An HSN code has 4, 6 or 8 digits',
      ),
  )
  .nullable()
  .transform((value) => value || null);
// In percent, one of the rates the law allows today.
const gstRate = z
  .number()
  .refine(
    (rate) => (GST_RATES as readonly number[]).includes(rate),
    `Choose a GST rate of ${GST_RATES.join(', ')} percent`,
  )
  .nullable();
// Customers see lower numbers first, within the product's category.
const position = z.number().int().min(0).max(9999);

// Everything but the category, the name and the slug. All optional: a
// product may be saved as a draft and completed later.
const details = {
  brandId: brandId.optional(),
  otherCategoryIds: otherCategoryIds.optional(),
  summary: optionalText(160).optional(),
  description: optionalText(5000).optional(),
  ingredients: optionalText(2000).optional(),
  usage: optionalText(2000).optional(),
  type: type.optional(),
  licenceNumber: licenceNumber.optional(),
  manufacturerName: optionalText(200).optional(),
  manufacturerAddress: optionalText(500).optional(),
  countryOfOrigin: countryOfOrigin.optional(),
  hsnCode: hsnCode.optional(),
  gstRate: gstRate.optional(),
  isActive: z.boolean().optional(),
  position: position.optional(),
};

// A new product. The slug is made from the name, unless one is given. It
// always starts as a hidden draft: a live product needs its licence and
// maker details, its ingredients (ADR 0021), its HSN code and GST rate
// (ADR 0022), and an image, which can only be added to a product that
// exists (ADR 0023). Asking for a live one names everything still missing.
export const productSchema = z
  .object({ categoryId, name, slug: slug.optional(), ...details })
  .transform(({ slug: given, ...input }) => ({
    ...input,
    slug: given ?? slugify(input.name),
  }))
  .superRefine((input, context) => {
    if (input.slug.length === 0) {
      context.addIssue({
        code: 'custom',
        path: ['slug'],
        message: 'The name has no Latin letters or digits: give a slug',
      });
    }
    const issues = productIssues({
      isActive: input.isActive ?? false,
      type: input.type ?? null,
      licenceNumber: input.licenceNumber ?? null,
      manufacturerName: input.manufacturerName ?? null,
      manufacturerAddress: input.manufacturerAddress ?? null,
      ingredients: input.ingredients ?? null,
      hsnCode: input.hsnCode ?? null,
      gstRate: input.gstRate ?? null,
      // A new product has no images yet.
      imageCount: 0,
    });
    for (const issue of issues) {
      context.addIssue({
        code: 'custom',
        path: [issue.field],
        message: issue.message,
      });
    }
  });
export type ProductInput = z.infer<typeof productSchema>;

// A change to a product: only the fields that change. Renaming keeps the
// slug. Whether the product may go live is checked against the product as
// it will be after the change, so that happens when it is saved.
export const productUpdateSchema = z
  .object({
    categoryId: categoryId.optional(),
    name: name.optional(),
    slug: slug.optional(),
    ...details,
  })
  .refine(
    (input) => Object.values(input).some((value) => value !== undefined),
    'Nothing to change',
  );
export type ProductUpdateInput = z.infer<typeof productUpdateSchema>;

// What staff may ask of the product list. Query values arrive as text, so
// the number and the yes or no are converted. Unknown parameters are dropped.
// With search words (q), the list is the best matches by name, on one page
// (ADR 0032).
export const productListQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
    after: z.uuid().optional(),
    categoryId: z.uuid().optional(),
    brandId: z.uuid().optional(),
    isActive: z
      .enum(['true', 'false'], 'Use true or false')
      .transform((value) => value === 'true')
      .optional(),
    q: searchWords.optional(),
  })
  .refine((query) => !(query.q && query.after), {
    path: ['after'],
    message: 'A search shows its best matches on one page: leave out after',
  });
export type ProductListQuery = z.infer<typeof productListQuerySchema>;

// Which category's order of products staff ask for.
export const productOrderQuerySchema = z.object({ categoryId });
export type ProductOrderQuery = z.infer<typeof productOrderQuerySchema>;

// A new order for a category's products: every product shown in it, drafts
// too, each once, first to last (ADR 0032). Those whose main category it
// is, and those also shown in it (part 15A).
export const productOrderSchema = z.object({
  categoryId,
  ids: z
    .array(z.uuid('Each product by its ID'))
    .min(1, 'List the products')
    .max(1000, 'At most 1000 products')
    .refine(
      (ids) => new Set(ids).size === ids.length,
      'List each product once',
    ),
});
export type ProductOrderInput = z.infer<typeof productOrderSchema>;

// What customers may ask of a category's products: a page size, and where
// to continue, by the slug of the last product shown.
export const shopProductListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  after: slug.optional(),
});
export type ShopProductListQuery = z.infer<typeof shopProductListQuerySchema>;

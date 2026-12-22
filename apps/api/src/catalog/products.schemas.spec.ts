import {
  productListQuerySchema,
  productOrderQuerySchema,
  productOrderSchema,
  productSchema,
  productUpdateSchema,
  shopProductListQuerySchema,
} from './products.schemas';

const CATEGORY = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const BRAND = '3f6c1a2e-9b4d-4c7e-8a15-6d2f0e9b7c41';
const draft = { categoryId: CATEGORY, name: ' Ashwagandha Capsules ' };
const details = {
  type: 'AYURVEDIC_MEDICINE',
  licenceNumber: '25D/123/2015',
  manufacturerName: 'Herbal Works Pvt Ltd',
  manufacturerAddress: '12, Industrial Area, Mysuru 570016',
  ingredients: 'Each capsule contains: Ashwagandha root extract 500 mg',
  hsnCode: '3004',
  gstRate: 5,
};

// The fields an invalid input is refused for.
function refusedFields(input: object): string[] {
  const result = productSchema.safeParse(input);
  return result.success
    ? []
    : result.error.issues.map((issue) => issue.path.join('.'));
}

describe('productSchema', () => {
  it('saves a draft with only a category and a name, and makes the slug', () => {
    expect(productSchema.parse(draft)).toEqual({
      categoryId: CATEGORY,
      name: 'Ashwagandha Capsules',
      slug: 'ashwagandha-capsules',
    });
  });

  it('needs a category by its ID', () => {
    expect(refusedFields({ name: 'Tulsi Tea' })).toEqual(['categoryId']);
    expect(refusedFields({ ...draft, categoryId: 'hair-care' })).toEqual([
      'categoryId',
    ]);
  });

  it('takes a given slug, and needs one for a name without Latin letters', () => {
    expect(productSchema.parse({ ...draft, slug: 'ashwagandha' }).slug).toBe(
      'ashwagandha',
    );
    expect(refusedFields({ categoryId: CATEGORY, name: 'अश्वगंधा' })).toEqual([
      'slug',
    ]);
    expect(refusedFields({ ...draft, slug: 'Ashwagandha_Capsules' })).toEqual([
      'slug',
    ]);
  });

  it('names all a live product needs, so a new one never starts live: it has no image yet', () => {
    expect(refusedFields({ ...draft, isActive: true })).toEqual([
      'type',
      'licenceNumber',
      'manufacturerName',
      'manufacturerAddress',
      'ingredients',
      'hsnCode',
      'gstRate',
      'images',
    ]);
    expect(refusedFields({ ...draft, ...details, isActive: true })).toEqual([
      'images',
    ]);
    expect(
      productSchema.parse({ ...draft, ...details, isActive: false }),
    ).toMatchObject({ isActive: false, type: 'AYURVEDIC_MEDICINE' });
  });

  it('writes a licence number in one form, and checks an FSSAI one', () => {
    expect(
      productSchema.parse({ ...draft, licenceNumber: ' 25d / 123 / 2015 ' })
        .licenceNumber,
    ).toBe('25D/123/2015');
    expect(
      productSchema.parse({
        ...draft,
        type: 'FOOD_OR_SUPPLEMENT',
        licenceNumber: '1234 5678 9012 34',
      }).licenceNumber,
    ).toBe('12345678901234');
    expect(
      refusedFields({
        ...draft,
        type: 'FOOD_OR_SUPPLEMENT',
        licenceNumber: '1234',
      }),
    ).toEqual(['licenceNumber']);
    expect(refusedFields({ ...draft, licenceNumber: '#123' })).toEqual([
      'licenceNumber',
    ]);
    expect(
      productSchema.parse({ ...draft, licenceNumber: ' ' }).licenceNumber,
    ).toBeNull();
  });

  it('writes an HSN code as digits only, and wants 4, 6 or 8 of them', () => {
    expect(
      productSchema.parse({ ...draft, hsnCode: ' 3004 90 ' }).hsnCode,
    ).toBe('300490');
    for (const hsnCode of ['0902', '30049011']) {
      expect(productSchema.parse({ ...draft, hsnCode }).hsnCode).toBe(hsnCode);
    }
    for (const hsnCode of ['300', '30049', '3004901', '300490112', '30A4']) {
      expect([hsnCode, refusedFields({ ...draft, hsnCode })]).toEqual([
        hsnCode,
        ['hsnCode'],
      ]);
    }
    expect(productSchema.parse({ ...draft, hsnCode: ' ' }).hsnCode).toBeNull();
  });

  it('takes only a GST rate the law allows today', () => {
    for (const gstRate of [0, 5, 18, 40]) {
      expect(productSchema.parse({ ...draft, gstRate }).gstRate).toBe(gstRate);
    }
    for (const gstRate of [12, 28, 5.5, -5, '5']) {
      expect([gstRate, refusedFields({ ...draft, gstRate })]).toEqual([
        gstRate,
        ['gstRate'],
      ]);
    }
  });

  it('knows only the three product types', () => {
    expect(refusedFields({ ...draft, type: 'HERBAL' })).toEqual(['type']);
    expect(refusedFields({ ...draft, type: 'cosmetic' })).toEqual(['type']);
  });

  it('trims the texts, makes empty ones null, and drops unknown fields', () => {
    expect(
      productSchema.parse({
        ...draft,
        summary: ' Calm and strength ',
        description: ' ',
        usage: '',
        countryOfOrigin: ' India ',
        position: 3,
        id: 'chosen-by-the-client',
      }),
    ).toEqual({
      categoryId: CATEGORY,
      name: 'Ashwagandha Capsules',
      slug: 'ashwagandha-capsules',
      summary: 'Calm and strength',
      description: null,
      usage: null,
      countryOfOrigin: 'India',
      position: 3,
    });
  });

  it('checks the lengths, the country and the position', () => {
    const tooLong: [string, number][] = [
      ['name', 101],
      ['summary', 161],
      ['description', 5001],
      ['ingredients', 2001],
      ['usage', 2001],
      ['licenceNumber', 51],
      ['manufacturerName', 201],
      ['manufacturerAddress', 501],
      ['countryOfOrigin', 61],
    ];
    for (const [field, length] of tooLong) {
      expect([
        field,
        refusedFields({ ...draft, [field]: '1'.repeat(length) }),
      ]).toEqual([field, [field]]);
    }
    expect(refusedFields({ ...draft, countryOfOrigin: ' ' })).toEqual([
      'countryOfOrigin',
    ]);
    expect(refusedFields({ ...draft, countryOfOrigin: null })).toEqual([
      'countryOfOrigin',
    ]);
    for (const position of [-1, 1.5, 10000, '2']) {
      expect([position, refusedFields({ ...draft, position })]).toEqual([
        position,
        ['position'],
      ]);
    }
  });
});

describe('productUpdateSchema', () => {
  it('takes only the fields that change, and keeps the slug on a rename', () => {
    expect(
      productUpdateSchema.parse({ name: ' Ashwagandha Tablets ' }),
    ).toEqual({
      name: 'Ashwagandha Tablets',
    });
    expect(productUpdateSchema.parse({ categoryId: CATEGORY })).toEqual({
      categoryId: CATEGORY,
    });
  });

  it('clears an optional field with null, but never the country', () => {
    expect(
      productUpdateSchema.parse({ licenceNumber: null, summary: null }),
    ).toEqual({ licenceNumber: null, summary: null });
    expect(productUpdateSchema.parse({ hsnCode: null, gstRate: null })).toEqual(
      { hsnCode: null, gstRate: null },
    );
    expect(
      productUpdateSchema.safeParse({ countryOfOrigin: null }).success,
    ).toBe(false);
  });

  it('refuses a change with nothing in it, or a category that is not an ID', () => {
    expect(productUpdateSchema.safeParse({}).success).toBe(false);
    expect(productUpdateSchema.safeParse({ id: 'x' }).success).toBe(false);
    expect(
      productUpdateSchema.safeParse({ categoryId: 'hair-care' }).success,
    ).toBe(false);
  });
});

// Part 15A: a brand from the list, or none.
describe('a product’s brand', () => {
  it('is optional on a new product, and given by its ID', () => {
    expect(productSchema.parse(draft)).not.toHaveProperty('brandId');
    expect(productSchema.parse({ ...draft, brandId: BRAND }).brandId).toBe(
      BRAND,
    );
    expect(productSchema.parse({ ...draft, brandId: null }).brandId).toBeNull();
  });

  it('changes by its ID, or goes with null', () => {
    expect(productUpdateSchema.parse({ brandId: BRAND })).toEqual({
      brandId: BRAND,
    });
    expect(productUpdateSchema.parse({ brandId: null })).toEqual({
      brandId: null,
    });
  });

  it('refuses a brand given by name or slug', () => {
    expect(refusedFields({ ...draft, brandId: 'himalaya' })).toEqual([
      'brandId',
    ]);
    expect(productUpdateSchema.safeParse({ brandId: 'Himalaya' }).success).toBe(
      false,
    );
  });

  it('filters the staff list by its ID only', () => {
    expect(productListQuerySchema.parse({ brandId: BRAND })).toEqual({
      limit: 50,
      brandId: BRAND,
    });
    expect(
      productListQuerySchema.safeParse({ brandId: 'himalaya' }).success,
    ).toBe(false);
  });
});

describe('productListQuerySchema', () => {
  it('turns the query text into a page size and filters, 50 by default', () => {
    expect(productListQuerySchema.parse({})).toEqual({ limit: 50 });
    expect(
      productListQuerySchema.parse({
        limit: '20',
        after: CATEGORY,
        categoryId: CATEGORY,
        isActive: 'false',
        sort: 'price',
      }),
    ).toEqual({
      limit: 20,
      after: CATEGORY,
      categoryId: CATEGORY,
      isActive: false,
    });
    expect(productListQuerySchema.parse({ isActive: 'true' }).isActive).toBe(
      true,
    );
  });

  it('refuses a page size outside 1 to 100, and filters that are not IDs or true or false', () => {
    const wrong = [
      { limit: '0' },
      { limit: '101' },
      { limit: 'ten' },
      { after: 'last' },
      { categoryId: 'hair-care' },
      { isActive: 'yes' },
    ];
    for (const query of wrong) {
      expect([query, productListQuerySchema.safeParse(query).success]).toEqual([
        query,
        false,
      ]);
    }
  });
});

describe('shopProductListQuerySchema', () => {
  it('pages by 20 by default, at most 50, and continues after a slug', () => {
    expect(shopProductListQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(
      shopProductListQuerySchema.parse({
        limit: '50',
        after: 'tulsi-tea',
        sort: 'x',
      }),
    ).toEqual({ limit: 50, after: 'tulsi-tea' });
    for (const query of [
      { limit: '51' },
      { limit: '0' },
      { after: 'Tulsi Tea' },
    ]) {
      expect([
        query,
        shopProductListQuerySchema.safeParse(query).success,
      ]).toEqual([query, false]);
    }
  });
});

describe('productListQuerySchema with search words', () => {
  it('takes search words by the shop search rule, with the filters', () => {
    expect(
      productListQuerySchema.parse({
        q: '  Ashwa   caps ',
        categoryId: CATEGORY,
        isActive: 'false',
      }),
    ).toEqual({
      limit: 50,
      q: 'Ashwa caps',
      categoryId: CATEGORY,
      isActive: false,
    });
    // Empty words mean none.
    expect(productListQuerySchema.parse({ q: '   ' }).q).toBeUndefined();
  });

  it('refuses one letter, more than 100, and a page to continue after', () => {
    const refused = (query: object) => {
      const result = productListQuerySchema.safeParse(query);
      return result.success
        ? []
        : result.error.issues.map((issue) => [
            issue.path.join('.'),
            issue.message,
          ]);
    };
    expect(refused({ q: 'a' })).toEqual([
      ['q', 'Search with at least 2 characters'],
    ]);
    expect(refused({ q: 'a'.repeat(101) })).toEqual([
      ['q', 'Search with at most 100 characters'],
    ]);
    expect(refused({ q: 'tulsi', after: CATEGORY })).toEqual([
      ['after', 'A search shows its best matches on one page: leave out after'],
    ]);
  });
});

describe('productOrderSchema', () => {
  const A = '3f2b8c1d-5e6a-4b7c-8d9e-0f1a2b3c4d5e';
  const B = '4a3c9d2e-6f7b-4c8d-9e0f-1a2b3c4d5e6f';
  const refused = (input: object) => {
    const result = productOrderSchema.safeParse(input);
    return result.success
      ? []
      : result.error.issues.map((issue) => [
          issue.path.join('.'),
          issue.message,
        ]);
  };

  it('takes the category and its products, first to last', () => {
    expect(
      productOrderSchema.parse({ categoryId: CATEGORY, ids: [B, A] }),
    ).toEqual({
      categoryId: CATEGORY,
      ids: [B, A],
    });
  });

  it('refuses an empty list, a product twice, a bad ID and a missing category', () => {
    expect(refused({ categoryId: CATEGORY, ids: [] })).toEqual([
      ['ids', 'List the products'],
    ]);
    expect(refused({ categoryId: CATEGORY, ids: [A, A] })).toEqual([
      ['ids', 'List each product once'],
    ]);
    expect(refused({ categoryId: CATEGORY, ids: ['1'] })).toEqual([
      ['ids.0', 'Each product by its ID'],
    ]);
    expect(refused({ ids: [A] })).toEqual([
      ['categoryId', 'Choose a category by its ID'],
    ]);
  });

  it('refuses more than 1000 products', () => {
    const ids = Array.from(
      { length: 1001 },
      (_, n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    );
    expect(refused({ categoryId: CATEGORY, ids })).toEqual([
      ['ids', 'At most 1000 products'],
    ]);
  });
});

describe('the other categories a product is also shown in', () => {
  const A = '1d4f7a2c-8b3e-4c6d-9e0f-2a5b8c1d4e7f';
  const B = '6e9b2c5f-1a4d-4e7b-8c0f-3d6a9b2c5e8f';
  const issues = (otherCategoryIds: unknown) =>
    productUpdateSchema
      .safeParse({ otherCategoryIds })
      .error?.issues.map((issue) => [issue.path.join('.'), issue.message]);

  it('are optional on a new product, and given by their IDs', () => {
    expect(productSchema.parse(draft)).not.toHaveProperty('otherCategoryIds');
    expect(
      productSchema.parse({ ...draft, otherCategoryIds: [A, B] })
        .otherCategoryIds,
    ).toEqual([A, B]);
  });

  it('are replaced by a change, and an empty list takes them all away', () => {
    expect(productUpdateSchema.parse({ otherCategoryIds: [B] })).toEqual({
      otherCategoryIds: [B],
    });
    expect(productUpdateSchema.parse({ otherCategoryIds: [] })).toEqual({
      otherCategoryIds: [],
    });
  });

  it('are kept in small letters, so one ID is never taken for two', () => {
    expect(
      productUpdateSchema.parse({ otherCategoryIds: [A.toUpperCase()] }),
    ).toEqual({ otherCategoryIds: [A] });
    expect(issues([A, A.toUpperCase()])).toEqual([
      ['otherCategoryIds', 'List each category once'],
    ]);
  });

  it('keep the main category in small letters too, so it is never taken for another', () => {
    expect(
      productSchema.parse({ ...draft, categoryId: CATEGORY.toUpperCase() })
        .categoryId,
    ).toBe(CATEGORY);
    expect(
      productUpdateSchema.parse({ categoryId: CATEGORY.toUpperCase() }),
    ).toEqual({ categoryId: CATEGORY });
  });

  it('refuses a category by name, an ID twice, and more than 5', () => {
    expect(issues(['hair-care'])).toEqual([
      ['otherCategoryIds.0', 'Choose each category by its ID'],
    ]);
    expect(issues([A, B, A])).toEqual([
      ['otherCategoryIds', 'List each category once'],
    ]);
    const six = Array.from(
      { length: 6 },
      (_, n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    );
    expect(issues(six)).toEqual([
      ['otherCategoryIds', 'At most 5 other categories'],
    ]);
    expect(issues(null)).toHaveLength(1);
  });
});

describe('productOrderQuerySchema', () => {
  it('takes the category by its ID, and nothing else', () => {
    expect(
      productOrderQuerySchema.parse({ categoryId: CATEGORY, limit: '5' }),
    ).toEqual({ categoryId: CATEGORY });
    expect(productOrderQuerySchema.safeParse({}).success).toBe(false);
    expect(
      productOrderQuerySchema.safeParse({ categoryId: 'hair-care' }).success,
    ).toBe(false);
  });
});

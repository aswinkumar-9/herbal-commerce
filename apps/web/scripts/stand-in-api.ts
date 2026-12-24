// The stand-in for the API that the website's checks start
// (check-build.ts, check-a11y.ts): one category with one product, and one
// subcategory in it with the same product, of one brand (part 15B); a
// customer who signs in with any email and password, with an address, a
// cart, an order waiting to be paid and one delivered; and the one
// published policy. Each answer is the API's, by path.
const WELLNESS = { name: 'Wellness', slug: 'wellness', description: null };
const TEAS = { name: 'Herbal Teas', slug: 'herbal-teas', description: null };
const BRAND = { name: 'Herbal Works', slug: 'herbal-works' };
const TULSI = {
  name: 'Tulsi Drops',
  slug: 'tulsi-drops',
  summary: 'Holy basil',
  fromPriceRupees: 299,
  imageUrl: 'http://127.0.0.1:3000/media/products/k-small.webp',
};
export const ADDRESS_ID = '0b6f3c1e-8f3a-4c55-9a51-3c2b1d7e9f10';
// The order placed at checkout (part 14C).
export const ORDER_ID = '4f7c2a9e-3b1d-4e8a-9c6f-2d5b8e1a7c30';
export const TULSI_LINE = {
  sku: 'TUL-TEA-100',
  productName: 'Tulsi Tea',
  quantity: 100,
  unit: 'G',
  packs: 2,
  mrpRupees: 250,
  priceRupees: 220,
  gstRate: 5,
  lineTotalRupees: 440,
  gstRupees: 21,
};
export const ORDER = {
  id: ORDER_ID,
  reference: '7KQ2M9XDPA',
  status: 'PENDING_PAYMENT',
  holdExpiresAt: '2026-11-07T14:57:38.771Z',
  createdAt: '2026-11-07T14:42:38.771Z',
  packedAt: null,
  shippedAt: null,
  courierName: null,
  trackingNumber: null,
  deliveredAt: null,
  itemsTotalRupees: 440,
  itemsGstRupees: 21,
  deliveryChargeRupees: 49,
  totalRupees: 489,
  items: [TULSI_LINE],
  delivery: {
    fullName: 'Asha Verma',
    phone: '9845012345',
    line1: '12 MG Road',
    line2: null,
    city: 'Bengaluru',
    state: 'Karnataka',
    pincode: '560001',
  },
  payment: null,
  returnUntil: null,
  returns: [],
};
// An order delivered a day ago, whose packs can be asked back (part 16A),
// and the photo the API takes for its return.
export const DELIVERED_ID = '9d2e4b7a-1c3f-4a5e-8b6d-0f1e2a3b4c5d';
const DELIVERED = {
  ...ORDER,
  id: DELIVERED_ID,
  reference: 'R4TW8NHB6C',
  status: 'DELIVERED',
  packedAt: '2026-11-08T05:30:00.000Z',
  shippedAt: '2026-11-08T11:05:00.000Z',
  courierName: 'Blue Courier',
  trackingNumber: 'BC1234567890',
  deliveredAt: '2026-11-10T09:20:00.000Z',
  payment: { paidAt: '2026-11-07T14:45:00.000Z', refunds: [] },
  returnUntil: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString(),
};
export const PHOTO_ID = 'e5f6a7b8-c9d0-4e1f-8a2b-3c4d5e6f7a8b';
// The customer's orders (part 14D): that order, with what is in it.
export const ORDER_LIST = {
  orders: [
    {
      id: ORDER_ID,
      reference: ORDER.reference,
      status: 'PAID',
      totalRupees: 489,
      holdExpiresAt: ORDER.holdExpiresAt,
      createdAt: ORDER.createdAt,
      firstProductName: 'Tulsi Tea',
      moreProducts: 1,
    },
  ],
  nextBefore: null,
};
export const answers: Record<string, unknown> = {
  '/v1/categories': {
    categories: [{ ...WELLNESS, subcategories: [TEAS] }],
  },
  '/v1/brands': { brands: [BRAND] },
  '/v1/products': {
    products: [{ ...TULSI, inStock: true }],
    total: 1,
    page: 1,
    nextPage: null,
  },
  '/v1/products/tulsi-drops': {
    ...TULSI,
    description: null,
    ingredients: 'Tulsi leaf extract',
    usage: null,
    type: 'AYURVEDIC_MEDICINE',
    licenceNumber: '25D/123/2015',
    manufacturerName: 'Herbal Works',
    manufacturerAddress: 'Mysuru',
    countryOfOrigin: 'India',
    category: { name: WELLNESS.name, slug: WELLNESS.slug, parent: null },
    brand: BRAND,
    variants: [
      {
        sku: 'TUL-30',
        quantity: 30,
        unit: 'ML',
        mrpRupees: 349,
        priceRupees: 299,
        inStock: true,
      },
    ],
    images: [
      {
        url: 'http://127.0.0.1:3000/media/products/k-large.webp',
        thumbnailUrl: TULSI.imageUrl,
        altText: 'Tulsi Drops',
        width: 1200,
        height: 1200,
      },
    ],
  },
  '/v1/categories/wellness/products': {
    category: { ...WELLNESS, parent: null, subcategories: [TEAS] },
    products: [TULSI],
    nextAfter: null,
  },
  '/v1/categories/herbal-teas/products': {
    category: {
      ...TEAS,
      parent: { name: WELLNESS.name, slug: WELLNESS.slug },
      subcategories: [],
    },
    products: [TULSI],
    nextAfter: null,
  },
  // A customer signing in (any email and password will do), and who they
  // are.
  '/v1/auth/login': {
    accessToken: 'stand.in.access-token',
    tokenType: 'Bearer',
    expiresIn: 900,
    refreshToken: 'stand-in-refresh-token-0123456789',
  },
  '/v1/me': { fullName: 'Asha Verma', email: 'asha@example.com' },
  // Their one delivery address.
  '/v1/me/addresses': {
    addresses: [
      {
        id: ADDRESS_ID,
        fullName: 'Asha Verma',
        phone: '9845012345',
        line1: '12 MG Road',
        line2: null,
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560001',
        isDefault: true,
      },
    ],
  },
  // Their cart: one line, two packs (part 14C).
  '/v1/me/cart': {
    items: [
      {
        product: { name: 'Tulsi Tea', slug: 'tulsi-tea', imageUrl: null },
        sku: 'TUL-TEA-100',
        quantity: 100,
        unit: 'G',
        mrpRupees: 250,
        priceRupees: 220,
        packs: 2,
        lineTotalRupees: 440,
        status: 'AVAILABLE',
      },
    ],
    packs: 2,
    subtotalRupees: 440,
    mrpTotalRupees: 500,
  },
  // Checkout: the cart priced as an order, and the order it places.
  '/v1/me/checkout': {
    items: [TULSI_LINE],
    itemsTotalRupees: 440,
    itemsGstRupees: 21,
    deliveryChargeRupees: 49,
    totalRupees: 489,
  },
  '/v1/me/orders': ORDER,
  [`/v1/me/orders/${ORDER_ID}`]: ORDER,
  // Paying on Razorpay's page: the Razorpay order the API made, and the
  // order once the payment is confirmed.
  [`/v1/me/orders/${ORDER_ID}/payment`]: {
    reference: ORDER.reference,
    totalRupees: 489,
    holdExpiresAt: ORDER.holdExpiresAt,
    razorpayKeyId: 'rzp_test_ABCDEFGHijkl01',
    razorpayOrderId: 'order_RB58MiP5SPFYyM',
  },
  [`/v1/me/orders/${ORDER_ID}/payment/confirm`]: { ...ORDER, status: 'PAID' },
  // Cancelling it (part 14D).
  [`/v1/me/orders/${ORDER_ID}/cancel`]: { ...ORDER, status: 'CANCELLED' },
  // A return of the delivered order: its photo, then the return (part 16A).
  [`/v1/me/orders/${DELIVERED_ID}`]: DELIVERED,
  [`/v1/me/orders/${DELIVERED_ID}/return-photos`]: { id: PHOTO_ID },
  [`/v1/me/orders/${DELIVERED_ID}/returns`]: DELIVERED,
  '/v1/auth/register': { message: 'If this email address can be used…' },
  // Only the privacy policy is published; the rest answer 404.
  '/v1/policies/privacy': {
    page: 'privacy',
    version: 1,
    body: '## Who we are\n\nA shop.\n\n- One\n- Two',
    publishedAt: '2026-11-21T10:05:00.000Z',
  },
};

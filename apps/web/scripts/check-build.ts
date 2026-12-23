// Checks the built website before it can be served (part of `pnpm
// web:build`, ADR 0039). It starts the built website on a spare port, with
// a stand-in for the API, and reads its pages as a browser would: the home
// page, the shop and a search, a category, a product, a policy page and
// one not published yet, the account's forms and its emailed links, "not
// found" (404) and an unknown category and product, and a return's form
// with its photo (part 16A). The API is asked once
// for a page shown again and again (its answer is kept); while the API is
// busy, the home page just shown still opens, and a search not made before
// says the shop is taking a break (503). Each must carry its own policy with a fresh nonce, every inline
// script that nonce, and no inline style at all. No source map may be
// published, and no font or picture may hide in a data: address. Every
// page preloads the shop's three fonts, the very files its stylesheet
// names. It also signs in and signs up through the built website, as a
// browser would (ADR 0041).
import { randomBytes } from 'node:crypto';
import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { ServerBuild } from 'react-router';

process.env.NODE_ENV = 'production';
// A built website needs a key for its sign-in cookies: a fresh one here.
process.env['WEB_SESSION_SECRET'] = randomBytes(32).toString('base64url');

// The stand-in for the API: one category with one product, and one
// subcategory in it with the same product, of one brand (part 15B), or busy
// when asked to be.
let busy = false;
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
const ADDRESS_ID = '0b6f3c1e-8f3a-4c55-9a51-3c2b1d7e9f10';
// The order placed at checkout (part 14C).
const ORDER_ID = '4f7c2a9e-3b1d-4e8a-9c6f-2d5b8e1a7c30';
const TULSI_LINE = {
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
const ORDER = {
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
const DELIVERED_ID = '9d2e4b7a-1c3f-4a5e-8b6d-0f1e2a3b4c5d';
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
const PHOTO_ID = 'e5f6a7b8-c9d0-4e1f-8a2b-3c4d5e6f7a8b';
// The customer's orders (part 14D): that order, with what is in it.
const ORDER_LIST = {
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
const answers: Record<string, unknown> = {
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
// What the website asked the API, by method and path.
const asked: string[] = [];
// The Idempotency-Key each order was placed with.
const orderKeys: string[] = [];
// What each payment confirmation sent.
const confirmations: string[] = [];
// The photos sent for a return, and the returns asked (part 16A).
const photos: { type: string; bytes: string }[] = [];
const returnsAsked: string[] = [];
const api = createServer((request, response) => {
  const chunks: Buffer[] = [];
  request.on('data', (chunk: Buffer) => chunks.push(chunk));
  request.on('end', () => {
    const path = new URL(request.url ?? '/', 'http://x').pathname;
    asked.push(`${request.method} ${path}`);
    if (request.method === 'POST' && path === '/v1/me/orders') {
      orderKeys.push(String(request.headers['idempotency-key'] ?? ''));
    }
    if (request.method === 'POST' && path.endsWith('/payment/confirm')) {
      confirmations.push(Buffer.concat(chunks).toString());
    }
    if (request.method === 'POST' && path.endsWith('/return-photos')) {
      photos.push({
        type: String(request.headers['content-type']),
        bytes: Buffer.concat(chunks).toString('hex'),
      });
    }
    if (request.method === 'POST' && path.endsWith('/returns')) {
      returnsAsked.push(Buffer.concat(chunks).toString());
    }
    // One address, two answers: the list of orders, and placing one.
    const body =
      request.method === 'GET' && path === '/v1/me/orders'
        ? ORDER_LIST
        : answers[path];
    response.writeHead(busy ? 503 : body ? 200 : 404, {
      'content-type': 'application/json',
    });
    response.end(JSON.stringify(busy || !body ? { message: 'x' } : body));
  });
});
await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
const apiAt = api.address();
process.env['WEB_API_URL'] =
  `http://127.0.0.1:${typeof apiAt === 'object' && apiAt ? apiAt.port : 0}`;

// This folder as Windows spells it, so React loads once (see server.ts).
const web = realpathSync.native(
  join(dirname(fileURLToPath(import.meta.url)), '..'),
);
const problems: string[] = [];
// The font files the built stylesheet names, by their addresses.
const stylesheetFonts = new Set<string>();

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}
for (const file of files(join(web, 'build', 'client'))) {
  if (file.endsWith('.map')) {
    problems.push(`source map published: ${file}`);
  } else if (/\.(js|css)$/.test(file)) {
    const content = readFileSync(file, 'utf8');
    if (content.includes('sourceMappingURL=')) {
      problems.push(`points to a source map: ${file}`);
    }
    if (/url\(\s*['"]?data:/.test(content)) {
      problems.push(`a data: address the policy would refuse: ${file}`);
    }
    if (file.endsWith('.css')) {
      for (const [, url] of content.matchAll(/url\(([^)]+\.woff2)\)/g)) {
        stylesheetFonts.add(url ?? '');
      }
    }
  }
}

// The API being out of reach is logged, as it should be; kept quiet here
// unless the check fails.
const logged: unknown[][] = [];
console.error = (...args: unknown[]) => {
  logged.push(args);
};

// The website answers at its own address, WEB_ORIGIN, as it will when it
// is live: forms are taken only from there (ADR 0041).
const port = await new Promise<number>((resolve) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const at = probe.address();
    probe.close(() => resolve(typeof at === 'object' && at ? at.port : 0));
  });
});
process.env['WEB_ORIGIN'] = `http://127.0.0.1:${port}`;

const { loadConfig } = await import('../app/config.server.ts');
const { createWebsite } = await import('../server/app.ts');
const build = (await import(
  pathToFileURL(join(web, 'build', 'server', 'index.js')).href
)) as ServerBuild;
const website = createWebsite({
  config: loadConfig(process.env),
  build,
  clientDir: join(web, 'build', 'client'),
});
const server = await new Promise<Server>((resolve) => {
  const listening = website.listen(port, '127.0.0.1', () => resolve(listening));
});
const base = process.env['WEB_ORIGIN'];

const nonces = new Set<string>();
async function checkPage(
  path: string,
  status: number,
  // A page whose address holds a link's token is kept by no cache at all.
  cache = 'private, no-cache',
): Promise<void> {
  const response = await fetch(`${base}${path}`);
  const html = await response.text();
  const where = `${path}:`;
  if (response.status !== status) {
    problems.push(`${where} answered ${response.status}, not ${status}`);
  }
  const policy = response.headers.get('content-security-policy') ?? '';
  const nonce = /'nonce-([A-Za-z0-9+/=]+)'/.exec(policy)?.[1];
  if (!nonce) {
    problems.push(`${where} has no policy with a nonce`);
    return;
  }
  if (nonces.has(nonce)) {
    problems.push(`${where} reuses a nonce`);
  }
  nonces.add(nonce);
  for (const loose of [
    "'unsafe-inline'",
    "'unsafe-eval'",
    "'unsafe-hashes'",
    'data:',
    ' * ',
  ]) {
    if (policy.includes(loose)) {
      problems.push(`${where} the policy allows ${loose.trim()}`);
    }
  }
  for (const needed of [
    "default-src 'none'",
    "style-src 'self'",
    "require-trusted-types-for 'script'",
    "frame-ancestors 'none'",
    "worker-src 'self'",
  ]) {
    if (!policy.includes(needed)) {
      problems.push(`${where} the policy lacks ${needed}`);
    }
  }
  // One Trusted Types policy, the service worker's, which accepts only its
  // address (part 21): never a second one, a default one or duplicates.
  const trustedTypes = policy
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.startsWith('trusted-types'));
  if (trustedTypes.join() !== 'trusted-types herbal-worker') {
    problems.push(
      `${where} Trusted Types allows more than the worker's policy: ${trustedTypes.join('; ')}`,
    );
  }
  for (const script of html.match(/<script\b[^>]*>/g) ?? []) {
    if (!/\bsrc=/.test(script) && !script.includes(`nonce="${nonce}"`)) {
      problems.push(
        `${where} an inline script without the page's nonce: ${script}`,
      );
    }
  }
  // Pictures only from the website itself or the shop's media address.
  for (const [, src] of html.matchAll(/<img\b[^>]*\ssrc="([^"]*)"/g)) {
    if (
      !src?.startsWith('/') &&
      !src?.startsWith('http://127.0.0.1:3000/media/')
    ) {
      problems.push(`${where} a picture from elsewhere: ${src}`);
    }
  }
  if (/<style\b|\sstyle=/.test(html)) {
    problems.push(`${where} inline style, which the policy refuses`);
  }
  // The shop's fonts, preloaded from the website itself: the very files
  // the stylesheet names, and marked as the CORS fetch a font always is,
  // or the browser would fetch each one twice.
  const fonts = [...html.matchAll(/<link\b[^>]*>/g)]
    .map(([link]) => link)
    .filter(
      (link) => link.includes('rel="preload"') && link.includes('as="font"'),
    );
  if (fonts.length !== 3) {
    problems.push(`${where} preloads ${fonts.length} fonts, not 3`);
  }
  for (const link of fonts) {
    const href = /\shref="([^"]*)"/.exec(link)?.[1] ?? '';
    if (
      !/^\/assets\/poppins-latin-[456]00-normal-[\w-]{8}\.woff2$/.test(href) ||
      !stylesheetFonts.has(href) ||
      !link.includes('type="font/woff2"') ||
      !link.includes('crossorigin="anonymous"')
    ) {
      problems.push(`${where} a font preload the page would not use: ${link}`);
    }
  }
  // The theme's first step: inline under the page's nonce, before the
  // stylesheet, so nothing is fetched before it runs, and never a file of
  // its own any more (part 14B).
  const themeTag = `<script nonce="${nonce}" data-theme-step="">`;
  const themeAt = html.indexOf(themeTag);
  const themeCode =
    themeAt < 0
      ? ''
      : html.slice(
          themeAt + themeTag.length,
          html.indexOf('</script>', themeAt),
        );
  const styleAt = html.indexOf('rel="stylesheet"');
  if (
    themeAt < 0 ||
    styleAt < 0 ||
    themeAt > styleAt ||
    !themeCode.includes('localStorage')
  ) {
    problems.push(
      `${where} the theme's first step must come, inline with the page's nonce, before the stylesheet`,
    );
  }
  if (html.includes('/assets/theme-init-')) {
    problems.push(`${where} the theme's first step is still fetched as a file`);
  }
  for (const [name, value] of [
    ['x-content-type-options', 'nosniff'],
    ['x-frame-options', 'DENY'],
    ['cache-control', cache],
  ]) {
    if (response.headers.get(name ?? '') !== value) {
      problems.push(`${where} ${name} is not ${value}`);
    }
  }
  if (response.headers.has('x-powered-by')) {
    problems.push(`${where} says what it runs on (X-Powered-By)`);
  }
}

// Signing in through the built website (ADR 0041): the account sends a
// visitor to sign in; a form from another site is refused; the form signs
// in and seals the tokens in an HttpOnly cookie; the account page then
// opens with it, is kept by no cache, and shows no token.
async function checkSigningIn(): Promise<void> {
  const where = 'signing in:';
  const away = await fetch(`${base}/account`, { redirect: 'manual' });
  if (
    away.status !== 302 ||
    away.headers.get('location') !== '/sign-in?next=%2Faccount'
  ) {
    problems.push(`${where} /account let a visitor in (${away.status})`);
  }
  const form = {
    method: 'POST',
    redirect: 'manual' as const,
    body: new URLSearchParams({
      email: 'asha@example.com',
      password: 'a long password',
    }),
  };
  const elsewhere = await fetch(`${base}/sign-in`, {
    ...form,
    headers: { origin: 'https://evil.example' },
  });
  if (elsewhere.status !== 403) {
    problems.push(`${where} a form from another site got ${elsewhere.status}`);
  }
  const signedIn = await fetch(`${base}/sign-in`, {
    ...form,
    headers: { origin: base },
  });
  const cookie = signedIn.headers.get('set-cookie') ?? '';
  const sealed =
    /^herbal_session=v1\.[\w-]+\.[\w-]+; Path=\/; Max-Age=2592000; HttpOnly; SameSite=Lax$/;
  if (
    signedIn.status !== 302 ||
    signedIn.headers.get('location') !== '/account' ||
    !sealed.test(cookie) ||
    cookie.includes('stand.in.access-token')
  ) {
    problems.push(
      `${where} the form did not seal a session (${signedIn.status})`,
    );
    return;
  }
  const account = await fetch(`${base}/account`, {
    headers: { cookie: cookie.split(';')[0] ?? '' },
  });
  await checkCache(
    '/account.data',
    'private, no-store',
    cookie.split(';')[0] ?? '',
  );
  // Never kept, even fetched ahead.
  await checkCache(
    '/account.data',
    'private, no-store',
    cookie.split(';')[0] ?? '',
    true,
  );
  const html = await account.text();
  if (
    account.status !== 200 ||
    !html.includes('Asha Verma') ||
    !html.includes('12 MG Road') ||
    // The menu says how many packs the cart holds.
    !html.includes('Cart, 2 packs') ||
    html.includes('stand.in.access-token') ||
    html.includes('stand-in-refresh-token') ||
    account.headers.get('cache-control') !== 'private, no-store'
  ) {
    problems.push(
      `${where} the account page did not open as it should (${account.status})`,
    );
  }
  // The account's own pages, and the cart: a visitor signs in first and
  // comes back; the customer's open, kept by no cache, without a token.
  for (const path of [
    '/cart',
    '/checkout',
    '/orders',
    `/orders/${ORDER_ID}`,
    '/account/password',
    '/account/addresses/new',
    `/account/addresses/${ADDRESS_ID}`,
  ]) {
    const visitor = await fetch(`${base}${path}`, { redirect: 'manual' });
    if (
      visitor.status !== 302 ||
      visitor.headers.get('location') !==
        `/sign-in?next=${encodeURIComponent(path)}`
    ) {
      problems.push(`${where} ${path} let a visitor in (${visitor.status})`);
    }
    const page = await fetch(`${base}${path}`, {
      headers: { cookie: cookie.split(';')[0] ?? '' },
    });
    const pageHtml = await page.text();
    if (
      page.status !== 200 ||
      page.headers.get('cache-control') !== 'private, no-store' ||
      pageHtml.includes('stand.in.access-token') ||
      pageHtml.includes('stand-in-refresh-token')
    ) {
      problems.push(
        `${where} ${path} did not open as it should (${page.status}, ${page.headers.get('cache-control')})`,
      );
    }
  }
  // The customer's orders (part 14D): each with what is in it, the way to
  // its own page, and the menu's way here.
  const orders = await (
    await fetch(`${base}/orders`, {
      headers: { cookie: cookie.split(';')[0] ?? '' },
    })
  ).text();
  if (
    !orders.includes('Tulsi Tea and 1 more') ||
    !orders.includes(`href="/orders/${ORDER_ID}"`) ||
    !orders.includes('href="/orders"') ||
    !asked.includes('GET /v1/me/orders')
  ) {
    problems.push(`${where} the list of orders did not show the order`);
  }
  // Placing an order (part 14C): with the key the checkout page gave, which
  // reaches the API as the Idempotency-Key header, then to the order.
  const session = cookie.split(';')[0] ?? '';
  const checkout = await (
    await fetch(`${base}/checkout`, { headers: { cookie: session } })
  ).text();
  const key = /name="key" value="([\da-f-]{36})"/.exec(checkout)?.[1];
  if (!key || !checkout.includes('Place order')) {
    problems.push(`${where} the checkout page has no form to place the order`);
  } else {
    const placed = await fetch(`${base}/checkout`, {
      method: 'POST',
      redirect: 'manual',
      headers: { origin: base, cookie: session },
      body: new URLSearchParams({
        intent: 'place',
        key,
        total: '489',
        addressId: ADDRESS_ID,
      }),
    });
    if (
      placed.status !== 302 ||
      placed.headers.get('location') !== `/orders/${ORDER_ID}` ||
      orderKeys.at(-1) !== key
    ) {
      problems.push(
        `${where} placing an order did not go as it should (${placed.status}, key ${orderKeys.at(-1) === key ? 'sent' : 'not sent'})`,
      );
    }
  }
  await checkPaying(session);
  await checkCancelling(session);
  await checkReturning(session);
}

// Returning packs (part 16A, ADR 0050): the return page of a delivered
// order is a form with photos, which its page's policy lets the page show
// before they are sent. Sent, the website sends the photo to the API as it
// is, then the return naming it, and goes to the order's page. A form
// larger than its page takes is refused before any page reads it.
async function checkReturning(session: string): Promise<void> {
  const where = 'returning:';
  const path = `/orders/${DELIVERED_ID}/return`;
  const page = await fetch(`${base}${path}`, { headers: { cookie: session } });
  const html = await page.text();
  const policy = page.headers.get('content-security-policy') ?? '';
  // React writes encType; attribute names are read in any case.
  if (!/enctype="multipart\/form-data"/i.test(html)) {
    problems.push(`${where} the return page's form can't carry photos`);
  }
  for (const field of [
    `name="packs:${TULSI_LINE.sku}"`,
    'name="reason" value="DAMAGED"',
    'name="note"',
    'name="photos"',
    'accept="image/jpeg,image/png,image/webp"',
  ]) {
    if (page.status !== 200 || !html.includes(field)) {
      problems.push(
        `${where} the return page has no ${field} (${page.status})`,
      );
    }
  }
  if (!policy.includes("img-src 'self' blob: ")) {
    problems.push(`${where} the page's policy hides the photos picked`);
  }
  const photo = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const form = new FormData();
  form.append(`packs:${TULSI_LINE.sku}`, '1');
  form.append('reason', 'DAMAGED');
  form.append('note', 'The bottle arrived cracked.');
  form.append(
    'photos',
    new File([photo], 'crushed-box.jpg', { type: 'image/jpeg' }),
  );
  const sent = await fetch(`${base}${path}`, {
    method: 'POST',
    redirect: 'manual',
    headers: { origin: base, cookie: session },
    body: form,
  });
  const asked = returnsAsked.at(-1) ?? '{}';
  if (
    sent.status !== 302 ||
    sent.headers.get('location') !== `/orders/${DELIVERED_ID}?done=returned` ||
    photos.length !== 1 ||
    photos[0]?.type !== 'image/jpeg' ||
    photos[0]?.bytes !== Buffer.from(photo).toString('hex') ||
    JSON.stringify(JSON.parse(asked)) !==
      JSON.stringify({
        reason: 'DAMAGED',
        note: 'The bottle arrived cracked.',
        lines: [{ sku: TULSI_LINE.sku, packs: 1 }],
        photoIds: [PHOTO_ID],
      })
  ) {
    problems.push(
      `${where} the return was not sent as it should be (${sent.status}, ${photos.length} photos, ${asked})`,
    );
  }
  const tooLarge = await fetch(`${base}/orders/${DELIVERED_ID}`, {
    method: 'POST',
    headers: { origin: base, cookie: session },
    body: new URLSearchParams({ intent: 'x'.repeat(64 * 1024) }),
  });
  if (tooLarge.status !== 413) {
    problems.push(
      `${where} a form larger than its page takes was read (${tooLarge.status})`,
    );
  }
}

// Cancelling (part 14D): the order's page offers it until the order ships.
// "Cancel order" asks once more, without asking the API; only "Yes, cancel
// it" does, and then the order's page says it is cancelled.
async function checkCancelling(session: string): Promise<void> {
  const where = 'cancelling:';
  const path = `/orders/${ORDER_ID}`;
  const send = (intent: string) =>
    fetch(`${base}${path}`, {
      method: 'POST',
      redirect: 'manual',
      headers: { origin: base, cookie: session },
      body: new URLSearchParams({ intent }),
    });
  const cancels = () =>
    asked.filter((one) => one === `POST /v1/me/orders/${ORDER_ID}/cancel`)
      .length;
  const page = await (
    await fetch(`${base}${path}`, { headers: { cookie: session } })
  ).text();
  const question = await send('cancel');
  const questionHtml = await question.text();
  const askedFirst = cancels();
  const done = await send('cancelConfirmed');
  if (
    !page.includes('Cancel this order') ||
    !page.includes('name="intent" value="cancel"') ||
    question.status !== 200 ||
    !questionHtml.includes('Cancel order 7KQ2M9XDPA?') ||
    !questionHtml.includes('name="intent" value="cancelConfirmed"') ||
    askedFirst !== 0 ||
    done.status !== 302 ||
    done.headers.get('location') !== `${path}?done=cancelled` ||
    cancels() !== 1
  ) {
    problems.push(
      `${where} the order was not cancelled as it should be (${question.status}, ${done.status}, ${cancels()} asked)`,
    );
  }
}

// Paying (part 14C, ADR 0042): the order's page sends a plain form to
// Razorpay's page, which every page's policy allows. Razorpay's answer
// comes back as a form from its own site, without the customer's cookie;
// the website sends it on, and the customer's own session confirms it
// with the API, then the order shows.
async function checkPaying(session: string): Promise<void> {
  const where = 'paying:';
  const page = await fetch(`${base}/orders/${ORDER_ID}`, {
    headers: { cookie: session },
  });
  const html = await page.text();
  const policy = page.headers.get('content-security-policy') ?? '';
  for (const field of [
    'action="https://api.razorpay.com/v1/checkout/embedded"',
    'name="key_id" value="rzp_test_ABCDEFGHijkl01"',
    'name="order_id" value="order_RB58MiP5SPFYyM"',
    'name="amount" value="48900"',
    'name="prefill[email]" value="asha@example.com"',
    `name="callback_url" value="${base}/orders/${ORDER_ID}/payment"`,
  ]) {
    if (!html.includes(field)) {
      problems.push(`${where} the order's page has no ${field}`);
    }
  }
  // Its history (part 14D): placed, with when, then the steps to come.
  if (
    !html.includes('id="history-heading"') ||
    !html.includes(`<time dateTime="${ORDER.createdAt}"`) ||
    !html.includes('7 Nov 2026, 8:12 pm') ||
    !html.includes('Not yet')
  ) {
    problems.push(`${where} the order's page has no history`);
  }
  if (!policy.includes("form-action 'self' https://api.razorpay.com;")) {
    problems.push(
      `${where} the page's policy keeps forms from Razorpay's page`,
    );
  }
  const payment = 'pay_G3P9vcIhRs3NV4';
  const signature = 'ab'.repeat(32);
  const back = await fetch(`${base}/orders/${ORDER_ID}/payment`, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      origin: 'https://api.razorpay.com',
      'sec-fetch-site': 'cross-site',
    },
    body: new URLSearchParams({
      razorpay_payment_id: payment,
      razorpay_order_id: 'order_RB58MiP5SPFYyM',
      razorpay_signature: signature,
    }),
  });
  const next = back.headers.get('location') ?? '';
  if (back.status !== 303 || !next.startsWith(`/orders/${ORDER_ID}/payment?`)) {
    problems.push(`${where} Razorpay's answer was not taken (${back.status})`);
    return;
  }
  const confirmed = await fetch(`${base}${next}`, {
    redirect: 'manual',
    headers: { cookie: session },
  });
  if (
    confirmed.status !== 302 ||
    confirmed.headers.get('location') !== `/orders/${ORDER_ID}` ||
    confirmed.headers.get('cache-control') !== 'private, no-store' ||
    confirmations.at(-1) !==
      JSON.stringify({
        razorpayPaymentId: payment,
        razorpaySignature: signature,
      })
  ) {
    problems.push(
      `${where} the payment was not confirmed as it should be (${confirmed.status}, ${confirmed.headers.get('location')})`,
    );
  }
}

// What a CDN in front of the website would read: the data a page asks for
// as the customer moves on is no shared cache's, like the page itself, and
// a signed-in customer's or a link's none at all; a missing file is never
// kept, or a new release would stay broken for a while.
// `ahead`: asked as the browser asks for a page while its link is pointed
// at. A page's data is always told apart by the cookie.
async function checkCache(
  path: string,
  cache: string,
  cookie = '',
  ahead = false,
): Promise<void> {
  const response = await fetch(`${base}${path}`, {
    headers: {
      ...(cookie ? { cookie } : {}),
      ...(ahead ? { 'sec-purpose': 'prefetch' } : {}),
    },
    redirect: 'manual',
  });
  await response.arrayBuffer();
  const where = `${path}${ahead ? ' (fetched ahead)' : ''}:`;
  if (response.headers.get('cache-control') !== cache) {
    problems.push(
      `${where} cache-control is ${response.headers.get('cache-control')}, not ${cache}`,
    );
  }
  if (
    path.includes('.data') &&
    !/\bcookie\b/i.test(response.headers.get('vary') ?? '')
  ) {
    problems.push(`${where} is not told apart by the cookie`);
  }
}

// Brotli for what a browser downloads: each built script and stylesheet
// of 1 kB or more has its copy, sent to a browser that takes it and coming
// back out as the very file; gzip for one that takes only that; the plain
// file otherwise. A page and its data are compressed as they go out.
async function checkCompression(): Promise<void> {
  const where = 'compression:';
  const built = files(join(web, 'build', 'client', 'assets')).filter(
    (file) => /\.(js|css)$/.test(file) && statSync(file).size >= 1024,
  );
  const bare = built.filter((file) => !existsSync(`${file}.br`));
  if (bare.length > 0) {
    problems.push(
      `${where} no Brotli copy of ${bare.map((file) => basename(file)).join(', ')}`,
    );
  }
  const biggest = built.sort((a, b) => statSync(b).size - statSync(a).size)[0];
  if (!biggest) {
    problems.push(`${where} no built scripts`);
    return;
  }
  for (const [accepted, coding] of [
    ['gzip, deflate, br, zstd', 'br'],
    ['gzip', 'gzip'],
    ['identity', null],
  ] as const) {
    const response = await fetch(`${base}/assets/${basename(biggest)}`, {
      headers: { 'accept-encoding': accepted },
    });
    // fetch undoes the coding: what comes out must be the file itself.
    const text = await response.text();
    if (
      response.headers.get('content-encoding') !== coding ||
      response.headers.get('vary') !== 'Accept-Encoding' ||
      text !== readFileSync(biggest, 'utf8')
    ) {
      problems.push(
        `${where} ${basename(biggest)} for "${accepted}" went wrong`,
      );
    }
  }
  for (const path of ['/', '/shop.data']) {
    const response = await fetch(`${base}${path}`, {
      headers: { 'accept-encoding': 'gzip, deflate, br, zstd' },
    });
    const text = await response.text();
    if (
      response.headers.get('content-encoding') !== 'br' ||
      text.length < 100
    ) {
      problems.push(`${where} ${path} was not sent with Brotli`);
    }
  }
}

// The service worker (part 21): one classic script under its own policy,
// checked for a new version on every visit; the offline page; and the
// header that lets the worker keep a page, only on a page anyone may see,
// for a visitor who is signed out.
async function checkWorker(): Promise<void> {
  const where = 'service worker:';
  const worker = await fetch(`${base}/sw.js`);
  const code = await worker.text();
  if (
    worker.status !== 200 ||
    !worker.headers.get('content-type')?.startsWith('text/javascript') ||
    worker.headers.get('content-security-policy') !==
      "default-src 'none'; connect-src 'self'" ||
    worker.headers.get('cache-control') !== 'no-cache' ||
    /^\s*(import|export)\b/m.test(code) ||
    !code.includes('herbal-pages-')
  ) {
    problems.push(`${where} /sw.js is not served as the worker`);
  }
  for (const [path, status, kept] of [
    ['/', 200, true],
    ['/products/tulsi-drops', 200, true],
    ['/privacy', 200, true],
    ['/offline', 200, false],
    ['/sign-in', 200, false],
    ['/products/no-such-product', 404, false],
  ] as const) {
    const response = await fetch(`${base}${path}`);
    await response.arrayBuffer();
    if (response.status !== status) {
      problems.push(`${where} ${path} answered ${response.status}`);
    }
    if ((response.headers.get('x-herbal-offline') === 'keep') !== kept) {
      problems.push(
        `${where} ${path} ${kept ? 'may not' : 'may'} be kept for offline use`,
      );
    }
  }
}

// Installing the shop as an app (part 21): a page names the manifest, the
// iPhone's icon and the browser bar's colour in each theme; the manifest
// and every icon are served as what they are, under the policy for files.
async function checkInstalling(): Promise<void> {
  const where = 'installing:';
  const html = await (await fetch(`${base}/`)).text();
  for (const needed of [
    'rel="manifest" href="/manifest.webmanifest"',
    'rel="apple-touch-icon" href="/apple-touch-icon.png"',
    'name="theme-color" media="(prefers-color-scheme: light)"',
    'name="theme-color" media="(prefers-color-scheme: dark)"',
    'name="apple-mobile-web-app-title" content="Herbal Dot"',
  ]) {
    if (!html.includes(needed)) {
      problems.push(`${where} the home page lacks ${needed}`);
    }
  }
  const response = await fetch(`${base}/manifest.webmanifest`);
  const manifest = (await response.json()) as { icons: { src: string }[] };
  const served: [string, string | null, string | null][] = [
    [
      '/manifest.webmanifest',
      response.headers.get('content-type'),
      response.headers.get('content-security-policy'),
    ],
  ];
  for (const path of [
    ...manifest.icons.map((icon) => icon.src),
    '/apple-touch-icon.png',
    '/favicon.ico',
  ]) {
    const icon = await fetch(`${base}${path}`);
    await icon.arrayBuffer();
    served.push([
      path,
      icon.headers.get('content-type'),
      icon.headers.get('content-security-policy'),
    ]);
  }
  for (const [path, type, policy] of served) {
    const expected = path.endsWith('.webmanifest')
      ? 'application/manifest+json'
      : path.endsWith('.ico')
        ? 'image/vnd.microsoft.icon'
        : 'image/png';
    if (!type?.startsWith(expected)) {
      problems.push(`${where} ${path} is served as ${type}, not ${expected}`);
    }
    if (policy !== "default-src 'none'; frame-ancestors 'none'") {
      problems.push(`${where} ${path} is not under the policy for files`);
    }
  }
}

// Signing up through the built website: the form asks the API to make the
// account and says to check the inbox, without the password. Opening an
// emailed link asks nothing of the API: only its button does, so a mail
// scanner opening every link can't use it up.
const TOKEN = 'Zm9yIGEgdGVzdCBvbmx5IG5vdCBhIHJlYWwgdG9rZW4';
async function checkSigningUp(): Promise<void> {
  const where = 'signing up:';
  const response = await fetch(`${base}/sign-up`, {
    method: 'POST',
    headers: { origin: base },
    body: new URLSearchParams({
      fullName: 'Asha Verma',
      email: 'asha@example.com',
      password: 'a long password',
    }),
  });
  const html = await response.text();
  if (
    response.status !== 200 ||
    !html.includes('Check your inbox') ||
    html.includes('a long password') ||
    !asked.includes('POST /v1/auth/register')
  ) {
    problems.push(`${where} the form did not ask for an account`);
  }
  const before = asked.length;
  await checkPage(`/verify-email?token=${TOKEN}`, 200, 'private, no-store');
  await checkPage(`/reset-password?token=${TOKEN}`, 200, 'private, no-store');
  const opened = asked.slice(before).filter((call) => call.includes('/auth/'));
  if (opened.length > 0) {
    problems.push(
      `opening an emailed link asked the API: ${opened.join(', ')}`,
    );
  }
}

try {
  await checkPage('/', 200);
  await checkPage('/shop', 200);
  await checkPage('/shop?q=tulsi&sort=price-asc', 200);
  await checkPage('/shop?category=herbal-teas&brand=herbal-works', 200);
  await checkPage('/categories/wellness', 200);
  await checkPage('/categories/herbal-teas', 200);
  await checkPage('/products/tulsi-drops', 200);
  await checkPage('/privacy', 200);
  await checkPage('/terms', 200);
  await checkPage('/sign-in', 200);
  await checkSigningIn();
  await checkPage('/sign-up', 200);
  await checkPage('/forgot-password', 200);
  await checkPage('/verify-email', 200, 'private, no-store');
  await checkSigningUp();
  await checkPage('/this-page-does-not-exist', 404);
  await checkPage('/categories/no-such-category', 404);
  await checkPage('/products/no-such-product', 404);
  await checkCache('/shop.data', 'private, no-cache');
  await checkCache('/products/tulsi-drops.data', 'private, no-cache');
  // Fetched ahead (a link pointed at): kept 10 seconds for the click, but
  // only a page as it is, never a redirect or "not found".
  await checkCache('/shop.data', 'private, max-age=10', '', true);
  await checkCache('/account.data', 'private, no-cache', '', true);
  await checkCache(
    '/products/no-such-product.data',
    'private, no-cache',
    '',
    true,
  );
  await checkCache(`/reset-password.data?token=${TOKEN}`, 'private, no-store');
  await checkCache('/assets/no-such-file.js', 'no-store');
  await checkCompression();
  await checkInstalling();
  await checkWorker();
  // The product's page and its data were both opened by now: the API was
  // asked once, its answer kept (app/api.server.ts).
  const productAsked = asked.filter(
    (call) => call === 'GET /v1/products/tulsi-drops',
  ).length;
  if (productAsked !== 1) {
    problems.push(`the API was asked ${productAsked} times for one product`);
  }
  busy = true;
  await checkPage('/', 200);
  await checkPage('/shop?q=asked+while+busy', 503);
} finally {
  await new Promise((resolve) => server.close(resolve));
  await new Promise((resolve) => api.close(resolve));
}

if (problems.length > 0) {
  for (const args of logged) {
    process.stderr.write(`${args.map(String).join(' ')}\n`);
  }
  process.stderr.write(
    `The built website is not safe to serve:\n- ${problems.join('\n- ')}\n`,
  );
  process.exit(1);
}
console.log(
  'Built website checked: a policy with a fresh nonce on every page, every inline script carrying it, no inline style, no source maps, the fonts preloaded as the stylesheet names them, Brotli for files, pages and data.',
);

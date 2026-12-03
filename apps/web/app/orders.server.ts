// Checkout and the customer's orders, from the API (docs/api-specification.md,
// "Checkout and orders"; ADR 0026). The API prices every order; the website
// only shows what it says and sends back the total it showed.
import type { RouterContextProvider } from 'react-router';
import { z } from 'zod';
import { askAsCustomer } from './account.server.ts';
import { segment } from './api.server.ts';
import { PACK_UNITS } from './catalog.server.ts';
import {
  RAZORPAY_KEY_ID,
  RAZORPAY_ORDER_ID,
  RAZORPAY_PAYMENT_ID,
  RAZORPAY_SIGNATURE,
} from './razorpay.ts';
import {
  NOTE_MOST,
  PHOTOS_MOST,
  RETURN_REASONS,
  RETURN_STATUSES,
  RETURNS_MOST,
} from './returns.ts';

type Context = Readonly<RouterContextProvider>;

// An order's ID, and the key that makes placing it once: UUIDs, checked
// before they go into the API's address or headers.
export const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

const rupees = z.number().int().min(0);
const lineFields = {
  sku: z.string().min(1).max(40),
  productName: z.string().min(1).max(200),
  quantity: z.number().int().min(1),
  unit: z.enum(PACK_UNITS),
  packs: z.number().int().min(1).max(4),
  mrpRupees: rupees,
  priceRupees: rupees,
  lineTotalRupees: rupees,
  gstRate: z.number().min(0).max(100),
  gstRupees: rupees,
};

export const checkoutSchema = z.object({
  items: z.array(z.object(lineFields)).min(1).max(50),
  itemsTotalRupees: rupees,
  itemsGstRupees: rupees,
  deliveryChargeRupees: rupees,
  totalRupees: z.number().int().min(1),
});
export type Checkout = z.infer<typeof checkoutSchema>;

export const ORDER_STATUSES = [
  'PENDING_PAYMENT',
  'PAID',
  'PACKED',
  'SHIPPED',
  'DELIVERED',
  'CANCELLED',
  'EXPIRED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

const when = z.iso.datetime();
// 10 letters and digits, without I, O, 0 or 1.
const reference = z.string().regex(/^[A-HJ-NP-Z2-9]{10}$/);

// A return of the order: its reference is the order's, "-R" and its
// number, 1 to 10. Only staff see its photos; the customer sees how many.
// Then the shop's steps (part 16B, ADR 0051), each with when once taken:
// why it was refused, the courier collecting it, what arrived with staff's
// note, and the money for those packs.
const returnSchema = z.object({
  reference: z.string().regex(/^[A-HJ-NP-Z2-9]{10}-R(?:[1-9]|10)$/),
  status: z.enum(RETURN_STATUSES),
  reason: z.enum(RETURN_REASONS),
  note: z.string().min(1).max(NOTE_MOST),
  lines: z
    .array(
      z.object({
        sku: lineFields.sku,
        productName: lineFields.productName,
        packs: lineFields.packs,
        // Counted when the parcel arrived: null until then.
        arrivedPacks: z.number().int().min(0).nullable(),
      }),
    )
    .min(1)
    .max(50),
  photos: z.number().int().min(1).max(PHOTOS_MOST),
  createdAt: when,
  decidedAt: when.nullable(),
  refusalReason: z.string().min(1).max(NOTE_MOST).nullable(),
  pickupBookedAt: when.nullable(),
  courierName: z.string().max(100).nullable(),
  trackingNumber: z.string().max(100).nullable(),
  receivedAt: when.nullable(),
  checkNote: z.string().min(1).max(NOTE_MOST).nullable(),
  refund: z
    .object({
      amountRupees: rupees,
      // The order's delivery charge within it, once every pack is back.
      deliveryRupees: rupees,
      status: z.string().max(20),
      createdAt: when,
      givenBackAt: when.nullable(),
    })
    .nullable(),
});
export const orderSchema = z.object({
  id: z.string().regex(UUID),
  reference,
  status: z.enum(ORDER_STATUSES),
  holdExpiresAt: when,
  createdAt: when,
  packedAt: when.nullable(),
  shippedAt: when.nullable(),
  courierName: z.string().max(100).nullable(),
  trackingNumber: z.string().max(100).nullable(),
  deliveredAt: when.nullable(),
  itemsTotalRupees: rupees,
  itemsGstRupees: rupees,
  deliveryChargeRupees: rupees,
  totalRupees: rupees,
  items: z.array(z.object(lineFields)).min(1).max(50),
  delivery: z.object({
    fullName: z.string().max(100),
    phone: z.string().max(20),
    line1: z.string().max(200),
    line2: z.string().max(200).nullable(),
    city: z.string().max(100),
    state: z.string().max(60),
    pincode: z.string().max(10),
  }),
  payment: z
    .object({
      paidAt: when.nullable(),
      refunds: z.array(
        z.object({
          amountRupees: rupees,
          reason: z.string().max(40),
          status: z.string().max(20),
          createdAt: when,
          // A refund Razorpay could not make, made by staff by hand.
          givenBackAt: when.nullable().optional(),
        }),
      ),
    })
    .nullable(),
  // Returns (part 16A, ADR 0050): until when packs can be asked back, null
  // until it is delivered, and each return asked, the first first.
  returnUntil: when.nullable(),
  returns: z.array(returnSchema).max(RETURNS_MOST),
});
export type Order = z.infer<typeof orderSchema>;
export type OrderReturn = z.infer<typeof returnSchema>;

// The API's words for why the cart can't be ordered, as it says them
// (apps/api/src/orders/order-rules.ts; a test compares them).
export const API_CART_EMPTY = 'The cart is empty.';
export const API_TOTAL_CHANGED =
  'The total has changed. Check the cart and try again.';
export const API_TOO_MANY_OPEN =
  'You have 3 orders waiting for payment. Pay for one or cancel it first.';
export const API_NOT_READY = "These packs can't be ordered now: ";
export const API_NOT_ENOUGH =
  ' is out of stock, or not enough of it is left. Change it in the cart and try again.';

export type NotOrderable =
  'empty' | 'unavailable' | 'changed' | 'tooMany' | 'stock';

// Which of the API's refusals (409) this is.
export function notOrderable(message: string | undefined): NotOrderable {
  if (message === API_CART_EMPTY) {
    return 'empty';
  }
  if (message === API_TOO_MANY_OPEN) {
    return 'tooMany';
  }
  if (message?.startsWith(API_NOT_READY)) {
    return 'unavailable';
  }
  if (message?.endsWith(API_NOT_ENOUGH)) {
    return 'stock';
  }
  return 'changed';
}

// What the cart would cost as an order now, or why it can't be ordered.
export async function readCheckout(request: Request, context: Context) {
  return askAsCustomer(
    request,
    context,
    { method: 'GET', path: 'me/checkout' },
    checkoutSchema,
  );
}

// Places an order from the whole cart. The key makes it once: a second
// tap, or a form sent again, answers the order the first one placed.
export async function placeOrder(
  request: Request,
  context: Context,
  {
    addressId,
    totalRupees,
    key,
  }: { addressId: string; totalRupees: number; key: string },
) {
  return askAsCustomer(
    request,
    context,
    {
      method: 'POST',
      path: 'me/orders',
      body: { addressId, totalRupees },
      idempotencyKey: key,
    },
    orderSchema,
  );
}

export async function readOrder(
  request: Request,
  context: Context,
  id: string,
) {
  return askAsCustomer(
    request,
    context,
    { method: 'GET', path: `me/orders/${segment(id)}` },
    orderSchema,
  );
}

// Cancelling (part 14D, ADR 0028): the customer's own order, until it ships.
// Its packs go back on sale at once, and a paid order's payment goes back in
// full. The answer is the order, now cancelled.
export const CANCELLABLE: readonly OrderStatus[] = [
  'PENDING_PAYMENT',
  'PAID',
  'PACKED',
];

export async function cancelOrder(
  request: Request,
  context: Context,
  id: string,
) {
  return askAsCustomer(
    request,
    context,
    { method: 'POST', path: `me/orders/${segment(id)}/cancel` },
    orderSchema,
  );
}

// The customer's orders, the newest first, a page at a time (part 14D):
// each with what is in it at a glance. A page continues after the last
// order of the one before.
export const ORDERS_PER_PAGE = 20;
export const orderListSchema = z.object({
  orders: z
    .array(
      z.object({
        id: z.string().regex(UUID),
        reference,
        status: z.enum(ORDER_STATUSES),
        totalRupees: rupees,
        holdExpiresAt: when,
        createdAt: when,
        firstProductName: z.string().min(1).max(200).nullable(),
        moreProducts: z.number().int().min(0),
      }),
    )
    .max(50),
  nextBefore: z.string().regex(UUID).nullable(),
});
export type OrderList = z.infer<typeof orderListSchema>;

export async function listOrders(
  request: Request,
  context: Context,
  before: string | null,
) {
  const query = new URLSearchParams({ limit: String(ORDERS_PER_PAGE) });
  if (before !== null) {
    if (!UUID.test(before)) {
      throw new Error('A page of orders continues after an order’s own ID');
    }
    query.set('before', before);
  }
  return askAsCustomer(
    request,
    context,
    { method: 'GET', path: `me/orders?${query.toString()}` },
    orderListSchema,
  );
}

// Paying for an order on Razorpay's own page (ADR 0042): what the page
// needs, from the API. Asking again answers the same Razorpay order.
export const paymentStartSchema = z.object({
  reference,
  totalRupees: z.number().int().min(1),
  holdExpiresAt: when,
  razorpayKeyId: z.string().regex(RAZORPAY_KEY_ID),
  razorpayOrderId: z.string().regex(RAZORPAY_ORDER_ID),
});
export type PaymentStart = z.infer<typeof paymentStartSchema>;

// The API's words when the time to pay is over, even before the order
// has expired (apps/api/src/orders/order-rules.ts; a test compares them).
export const API_HOLD_OVER =
  'The time to pay for this order is over. Please order again.';

export async function startPayment(
  request: Request,
  context: Context,
  id: string,
) {
  return askAsCustomer(
    request,
    context,
    { method: 'POST', path: `me/orders/${segment(id)}/payment` },
    paymentStartSchema,
  );
}

// What Razorpay's page said of a payment, for the API to check: the
// signature against the Razorpay order it made, then Razorpay itself. The
// answer is the order as it is now.
export async function confirmPayment(
  request: Request,
  context: Context,
  id: string,
  { paymentId, signature }: { paymentId: string; signature: string },
) {
  if (
    !RAZORPAY_PAYMENT_ID.test(paymentId) ||
    !RAZORPAY_SIGNATURE.test(signature)
  ) {
    throw new Error(
      'A payment to confirm needs Razorpay’s own ID and signature',
    );
  }
  return askAsCustomer(
    request,
    context,
    {
      method: 'POST',
      path: `me/orders/${segment(id)}/payment/confirm`,
      body: { razorpayPaymentId: paymentId, razorpaySignature: signature },
    },
    orderSchema,
  );
}

// A time as the customer reads it, in India: 3:12 pm.
const TIME_IN_INDIA = new Intl.DateTimeFormat('en-IN', {
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
  timeZone: 'Asia/Kolkata',
});
export const timeInIndia = (iso: string): string =>
  TIME_IN_INDIA.format(new Date(iso));

// A day as the customer reads it, in India: 7 Nov 2026.
const DATE_IN_INDIA = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
});
export const dateInIndia = (iso: string): string =>
  DATE_IN_INDIA.format(new Date(iso));

// Both: 7 Nov 2026, 3:12 pm.
export const whenInIndia = (iso: string): string =>
  `${dateInIndia(iso)}, ${timeInIndia(iso)}`;

// An order's history (part 14D): each step it has taken, with when, then
// those still to come. An order that ended, cancelled or not paid in time,
// shows the steps it took before, then how it ended. The API keeps no time
// for a cancel, so that step has none (owner, 2026-11-23).
export type StepName =
  | 'placed'
  | 'paid'
  | 'packed'
  | 'shipped'
  | 'delivered'
  | 'cancelled'
  | 'expired';
export type HistoryStep = {
  step: StepName;
  done: boolean;
  at: string | null;
  when: string | null;
};

const ON_ITS_WAY = [
  'PENDING_PAYMENT',
  'PAID',
  'PACKED',
  'SHIPPED',
  'DELIVERED',
];

export function historyOf(order: Order): HistoryStep[] {
  const paidAt = order.payment?.paidAt ?? null;
  // A step is done once it has a time, or the order is past it.
  const reached = ON_ITS_WAY.indexOf(order.status);
  const step = (
    name: StepName,
    at: string | null,
    rank = Number.POSITIVE_INFINITY,
  ): HistoryStep => ({
    step: name,
    done: at !== null || reached >= rank,
    at,
    when: at === null ? null : whenInIndia(at),
  });
  const placed = step('placed', order.createdAt);
  if (order.status === 'CANCELLED' || order.status === 'EXPIRED') {
    const before = [
      step('paid', paidAt),
      step('packed', order.packedAt),
    ].filter((taken) => taken.done);
    const end =
      order.status === 'CANCELLED'
        ? { step: 'cancelled' as const, done: true, at: null, when: null }
        : step('expired', order.holdExpiresAt);
    return [placed, ...before, end];
  }
  return [
    placed,
    step('paid', paidAt, 1),
    step('packed', order.packedAt, 2),
    step('shipped', order.shippedAt, 3),
    step('delivered', order.deliveredAt, 4),
  ];
}

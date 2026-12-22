// What the customer's notifications tell of (part 18B, ADR 0055), safe for
// the browser: each step of their orders and returns that was emailed to
// them, and each reply of the shop to their help requests.
export const NOTIFICATION_KINDS = [
  'ORDER_PAID',
  'ORDER_PACKED',
  'ORDER_SHIPPED',
  'SHIPMENT_CORRECTED',
  'ORDER_DELIVERED',
  'ORDER_CANCELLED',
  'REFUND_PROCESSED',
  'RETURN_ACCEPTED',
  'RETURN_REFUSED',
  'RETURN_PICKUP_BOOKED',
  'RETURN_PICKUP_CORRECTED',
  'RETURN_RECEIVED',
  'TICKET_REPLIED',
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

// The steps of a return, told by the return's own reference.
export const RETURN_KINDS: ReadonlySet<NotificationKind> = new Set([
  'RETURN_ACCEPTED',
  'RETURN_REFUSED',
  'RETURN_PICKUP_BOOKED',
  'RETURN_PICKUP_CORRECTED',
  'RETURN_RECEIVED',
]);

// The latest ones the page shows.
export const NOTIFICATIONS_SHOWN = 20;

// The bell's count stops here: 99+.
export const BELL_MOST = 99;

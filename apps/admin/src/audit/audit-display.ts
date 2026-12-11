import { rupees } from '../catalog/products/pack-size-form';
import { STATUS_NAMES } from '../orders/order-display';
import type { OrderStatus } from '../orders/orders-api';
import { POLICY_TITLES, isPolicyPage } from '../policies/policy-pages';
import type { ReturnStatus } from '../returns/returns-api';
import { RETURN_STATUS_NAMES } from '../returns/returns-display';
import {
  REASON_NAMES,
  dayName,
  momentName,
  packs,
  signed,
} from '../stock/stock-display';
import type { StockReason } from '../stock/stock-api';
import { periodName } from '../sales/sales-display';
import type { AuditEntry, AuditFields, AuditKind } from './audit-api';

// The audit log in words (ADR 0038): one sentence for each entry, such as
// "Asha Verma packed order 7KQ2M9XDPA", and on request what changed, field
// by field. The thing changed links to its page while it still exists.

export const KIND_NAMES: Record<AuditKind, string> = {
  accounts: 'Admins and accounts',
  sign_ins: 'Sign-ins',
  orders: 'Orders and refunds',
  catalog: 'Catalog',
  stock: 'Stock',
  policies: 'Policy pages',
  reports: 'Reports downloaded',
  support: 'Support requests',
};

// The thing an entry is about, and its page.
export interface Thing {
  text: string;
  to: string | null;
}

export interface Told {
  // Who acted.
  who: string;
  // What they did: words, and the thing it was done to.
  words: (string | Thing)[];
}

type Fields = NonNullable<AuditFields>;

function text(fields: AuditFields, key: string): string | null {
  const value = fields?.[key];
  return typeof value === 'string' ? value : null;
}

function count(fields: AuditFields, key: string): number | null {
  const value = fields?.[key];
  return typeof value === 'number' ? value : null;
}

// Who acted: the person while their account exists. An entry with no one
// came from a developer command.
export function whoActed(entry: AuditEntry): string {
  if (entry.actor) {
    // Nothing is kept of a customer who erased their account (ADR 0053).
    return entry.actor.fullName ?? 'A customer who deleted their account';
  }
  return entry.actorId
    ? 'Someone whose account is gone'
    : 'A developer command';
}

// Only the position changed: a row was moved up or down its list, or a
// product in a category it is also shown in (part 15A).
function onlyMoved(entry: AuditEntry): boolean {
  const keys = Object.keys(entry.after ?? {});
  return (
    keys.length === 1 &&
    (keys[0] === 'position' || keys[0] === 'otherCategoryPosition')
  );
}

// The page of the thing an entry is about, while it exists.
function pageOf(entry: AuditEntry): string | null {
  const { targetType, targetId, subject, target } = entry;
  if (!targetId) {
    return null;
  }
  if (targetType === 'user') {
    if (target?.role === 'CUSTOMER') {
      // An erased account has no page (part 17B, ADR 0053).
      return target.fullName === null ? null : `/customers/${targetId}`;
    }
    return target?.role === 'ADMIN' ? '/admins' : null;
  }
  if (!subject) {
    return null;
  }
  switch (targetType) {
    case 'order':
      return `/orders/${targetId}`;
    case 'product':
      return `/catalog/products/${targetId}`;
    case 'category':
      return '/catalog/categories';
    case 'brand':
      return '/catalog/brands';
    case 'variant':
    case 'image':
      return subject.parent ? `/catalog/products/${subject.parent.id}` : null;
    case 'batch':
      return subject.parent ? `/stock/${subject.parent.id}` : null;
    case 'ticket':
      return `/support/${targetId}`;
    default:
      return null;
  }
}

// What the thing is called: now, or as the entry kept it if it is gone.
function nameOf(entry: AuditEntry, key: string, fallback: string): string {
  return (
    entry.subject?.name ??
    text(entry.after, key) ??
    text(entry.before, key) ??
    fallback
  );
}

function thing(entry: AuditEntry, name: string): Thing {
  return { text: name, to: pageOf(entry) };
}

// The person an account entry is about.
function personIn(entry: AuditEntry): Thing {
  if (entry.target && entry.target.fullName === null) {
    return thing(entry, 'a customer who later deleted their account');
  }
  const name =
    entry.target?.fullName ??
    text(entry.after, 'fullName') ??
    text(entry.before, 'fullName') ??
    'an account that is gone';
  return thing(entry, name);
}

function catalogWords(
  entry: AuditEntry,
  noun: string,
  name: Thing,
  belongsTo: string | null,
): (string | Thing)[] {
  const verb = entry.action.split('.')[1];
  const done =
    verb === 'created'
      ? 'added'
      : verb === 'deleted'
        ? 'deleted'
        : onlyMoved(entry)
          ? 'moved'
          : 'changed';
  return belongsTo
    ? [`${done} ${noun}`, name, `of ${belongsTo}`]
    : [`${done} ${noun}`, name];
}

// The policy page an entry is about, by its name (ADR 0040).
function policyPage(entry: AuditEntry): Thing {
  const page = entry.targetId ?? undefined;
  return isPolicyPage(page)
    ? { text: POLICY_TITLES[page], to: `/policies/${page}` }
    : { text: 'a policy page', to: null };
}

// One sentence for an entry. An action the console does not know yet is
// still shown, by its name.
export function tell(entry: AuditEntry): Told {
  const who = whoActed(entry);
  const parent = entry.subject?.parent?.name ?? null;
  const order = () => thing(entry, nameOf(entry, 'reference', 'an order'));
  // A return, by its reference, leading to its order's page.
  const returned = () =>
    thing(
      entry,
      text(entry.after, 'return') ?? text(entry.before, 'return') ?? 'a return',
    );
  // A support request, by its reference, leading to its page while it
  // exists (a deleted account's requests are deleted).
  const request = () =>
    thing(entry, nameOf(entry, 'reference', 'a support request'));
  switch (entry.action) {
    case 'super_user.created':
      return {
        who,
        words: ['made the Super User account of', personIn(entry)],
      };
    case 'admin.invited':
      return { who, words: ['invited', personIn(entry), 'as an Admin'] };
    case 'admin.invite_accepted':
      return {
        who,
        words: ['accepted the invitation and chose a password'],
      };
    case 'admin.invitation_resent':
      return { who, words: ['sent', personIn(entry), 'the invitation again'] };
    case 'admin.authenticator_reset':
      return {
        who,
        words: ['reset the authenticator app of', personIn(entry)],
      };
    case 'admin.disabled':
      return { who, words: ['disabled', personIn(entry)] };
    case 'admin.enabled':
      return { who, words: ['enabled', personIn(entry)] };
    case 'admin.removed':
      return { who, words: ['removed', personIn(entry)] };
    // Part 17A: a Super User disables or enables a customer's account.
    case 'customer.disabled':
      return { who, words: ['disabled the account of', personIn(entry)] };
    case 'customer.enabled':
      return { who, words: ['enabled the account of', personIn(entry)] };
    // Part 17B: a customer deleted their own account (ADR 0053), and
    // nothing of them is kept to name them by.
    case 'customer.erased': {
      const kept = count(entry.after, 'ordersKept') ?? 0;
      return {
        who: 'A customer',
        words: [
          'deleted their account',
          kept === 0
            ? ''
            : `(${kept === 1 ? '1 order' : `${kept} orders`} kept for the tax records)`,
        ],
      };
    }
    // Part 18A: staff reply to and resolve customers' help requests. The
    // entry keeps the reference, never the text.
    case 'ticket.replied':
      return { who, words: ['replied to support request', request()] };
    case 'ticket.resolved':
      return { who, words: ['resolved support request', request()] };
    case 'staff.mfa_set_up':
      return entry.actorId !== null && entry.actorId === entry.targetId
        ? { who, words: ['set up their authenticator app'] }
        : { who, words: ['set up the authenticator app of', personIn(entry)] };
    case 'staff.signed_in':
      return { who, words: ['signed in'] };

    case 'order.packed':
      return { who, words: ['packed order', order()] };
    case 'order.shipped': {
      const courier = text(entry.after, 'courierName');
      return {
        who,
        words: courier
          ? ['handed order', order(), `to ${courier}`]
          : ['shipped order', order()],
      };
    }
    case 'order.delivered':
      return { who, words: ['marked order', order(), 'delivered'] };
    case 'order.cancelled':
      return { who, words: ['cancelled order', order()] };
    case 'order.shipment_corrected':
      return { who, words: ['corrected the tracking of order', order()] };
    case 'order.refund_given_back': {
      const amount = count(entry.after, 'amountRupees');
      return {
        who,
        words: [
          `gave back ${amount === null ? 'a refund' : rupees(amount)} by hand for order`,
          order(),
        ],
      };
    }

    // A return's steps are kept on its order (part 16B), naming the return.
    case 'order.return_accepted':
      return { who, words: ['accepted return', returned()] };
    case 'order.return_refused':
      return { who, words: ['refused return', returned()] };
    case 'order.return_pickup_booked': {
      const courier = text(entry.after, 'courierName');
      return {
        who,
        words: [
          'booked the pickup of return',
          returned(),
          courier ? `with ${courier}` : '',
        ],
      };
    }
    case 'order.return_pickup_corrected':
      return { who, words: ['corrected the pickup of return', returned()] };
    case 'order.return_received':
      return { who, words: ['checked what arrived of return', returned()] };
    case 'order.return_refunded': {
      const amount = count(entry.after, 'amountRupees');
      return {
        who,
        words: [
          `gave back ${amount === null ? 'the money' : rupees(amount)} for return`,
          returned(),
        ],
      };
    }

    case 'category.created':
    case 'category.updated':
    case 'category.deleted':
      return {
        who,
        words: catalogWords(
          entry,
          'the category',
          thing(entry, nameOf(entry, 'name', 'a category')),
          null,
        ),
      };
    case 'brand.created':
    case 'brand.updated':
    case 'brand.deleted':
      return {
        who,
        words: catalogWords(
          entry,
          'the brand',
          thing(entry, nameOf(entry, 'name', 'a brand')),
          null,
        ),
      };
    case 'product.created':
    case 'product.updated':
    case 'product.deleted':
      return {
        who,
        words: catalogWords(
          entry,
          'the product',
          thing(entry, nameOf(entry, 'name', 'a product')),
          null,
        ),
      };
    case 'variant.created':
    case 'variant.updated':
    case 'variant.deleted':
      return {
        who,
        words: catalogWords(
          entry,
          'the pack size',
          thing(entry, nameOf(entry, 'sku', 'a pack size')),
          parent,
        ),
      };
    case 'image.created':
    case 'image.updated':
    case 'image.deleted':
      return {
        who,
        words: catalogWords(
          entry,
          'an image',
          thing(entry, `of ${parent ?? 'a product'}`),
          null,
        ),
      };

    case 'batch.received': {
      const quantity = count(entry.after, 'quantity');
      return {
        who,
        words: [
          'received batch',
          thing(entry, nameOf(entry, 'batchNumber', 'a batch')),
          `${parent ? `of ${parent}` : ''}${quantity === null ? '' : `: ${packs(quantity)}`}`,
        ],
      };
    }
    case 'batch.updated':
      return {
        who,
        words: [
          'changed batch',
          thing(entry, nameOf(entry, 'batchNumber', 'a batch')),
          parent ? `of ${parent}` : '',
        ],
      };
    case 'stock.changed': {
      const change = count(entry.after, 'change');
      const reason = text(entry.after, 'reason') as StockReason | null;
      return {
        who,
        words: [
          `${change === null ? 'changed the stock' : `changed the stock by ${signed(change)}`} of batch`,
          thing(entry, nameOf(entry, 'batchNumber', 'a batch')),
          reason && REASON_NAMES[reason] ? `(${REASON_NAMES[reason]})` : '',
        ],
      };
    }
    case 'stock.counted': {
      const onShelf = count(entry.after, 'onShelf');
      return {
        who,
        words: [
          'counted batch',
          thing(entry, nameOf(entry, 'batchNumber', 'a batch')),
          onShelf === null ? '' : `: ${packs(onShelf)} on the shelf`,
        ],
      };
    }
    case 'policy.draft_saved':
      return { who, words: ['saved a draft of', policyPage(entry)] };
    case 'policy.draft_discarded':
      return { who, words: ['discarded the draft of', policyPage(entry)] };
    case 'policy.published': {
      const version = count(entry.after, 'version');
      return {
        who,
        words: [
          version === null ? 'published' : `published version ${version} of`,
          policyPage(entry),
        ],
      };
    }
    case 'report.sales_exported':
    case 'report.customers_exported':
    case 'report.orders_exported':
    case 'report.stock_exported': {
      const name = entry.action.slice('report.'.length, -'_exported'.length);
      const from = text(entry.after, 'from');
      const to = text(entry.after, 'to');
      const narrowed = (
        [
          ['productId', 'a product'],
          ['categoryId', 'a category'],
          ['brandId', 'a brand'],
          ['state', 'a state'],
          ['method', 'a payment method'],
        ] as const
      )
        .filter(([key]) => text(entry.after, key) !== null)
        .map(([, name]) => name);
      // As what: none was kept before part 15F, when it was always Excel.
      const format = text(entry.after, 'format');
      const as = format && format in FILE_WORDS ? FILE_WORDS[format] : null;
      const report = [
        `downloaded the ${name} report`,
        ...(from && to ? [`of ${periodName({ from, to })}`] : []),
        ...(as ? [as] : []),
      ].join(' ');
      return {
        who,
        words: [
          narrowed.length > 0
            ? `${report}, narrowed to ${narrowed.join(' and ')}`
            : report,
        ],
      };
    }
    default:
      return { who, words: [`did “${entry.action}”`] };
  }
}

// The sentence in pieces, with the spaces between them: none before a
// colon, and none around an empty piece.
export function pieces({ who, words }: Told): (string | Thing)[] {
  const all: (string | Thing)[] = [who];
  for (const word of words) {
    const said = typeof word === 'string' ? word : word.text;
    if (said === '') {
      continue;
    }
    all.push(said.startsWith(':') ? '' : ' ', word);
  }
  return all.filter((piece) => piece !== '');
}

// The sentence as plain text: for tests, and for reading out.
export function toldText(told: Told): string {
  return pieces(told)
    .map((piece) => (typeof piece === 'string' ? piece : piece.text))
    .join('');
}

// The fields of a change, in words.
const FIELD_NAMES: Record<string, string> = {
  name: 'Name',
  fullName: 'Name',
  email: 'Email',
  role: 'Role',
  slug: 'Web address',
  summary: 'Summary',
  description: 'Description',
  ingredients: 'Ingredients',
  usage: 'How to use',
  type: 'Type',
  licenceNumber: 'Licence number',
  manufacturerName: 'Manufacturer',
  manufacturerAddress: 'Manufacturer’s address',
  countryOfOrigin: 'Country of origin',
  hsnCode: 'HSN code',
  gstRate: 'GST rate (%)',
  isActive: 'Shown to customers',
  position: 'Place in the list',
  categoryId: 'Category',
  otherCategoryIds: 'Also shown in',
  otherCategoryPosition: 'Place in a category it is also shown in',
  parentId: 'Inside',
  brandId: 'Brand',
  productId: 'Product',
  variantId: 'Pack size',
  sku: 'SKU',
  unit: 'Unit',
  mrpRupees: 'MRP',
  priceRupees: 'Price',
  lowStockAt: 'Low stock at',
  altText: 'Description for screen readers',
  fileKey: 'File',
  width: 'Width (px)',
  height: 'Height (px)',
  batchNumber: 'Batch number',
  manufacturedOn: 'Made on',
  expiresOn: 'Expires on',
  quantity: 'Quantity',
  change: 'Change',
  reason: 'Reason',
  note: 'Note',
  onShelf: 'On the shelf',
  status: 'Status',
  courierName: 'Courier',
  trackingNumber: 'Tracking number',
  refundId: 'Refund',
  amountRupees: 'Amount',
  deliveryRupees: 'Delivery given back',
  return: 'Return',
  refusalReason: 'Why it was refused',
  lines: 'Lines checked',
  givenBackAt: 'Given back',
  givenBackNote: 'How it was given back',
  mfaEnabled: 'Authenticator app set up',
  invitationExpiresAt: 'Invitation link works until',
  invitationAcceptedAt: 'Accepted the invitation',
  authenticatorLinkExpiresAt: 'Link works until',
  variants: 'Pack sizes',
  images: 'Images',
  revision: 'Revision',
  version: 'Version',
  characters: 'Characters',
  from: 'First day',
  to: 'Last day',
  registerLines: 'Lines in the register',
  format: 'File',
  state: 'State',
  method: 'Payment method',
};

// A report's file, as staff say it (part 15F).
const FILE_WORDS: Record<string, string> = {
  pdf: 'as a PDF',
  xlsx: 'as an Excel file',
  csv: 'as CSV files',
};
const FILE_NAMES: Record<string, string> = {
  pdf: 'PDF',
  xlsx: 'Excel',
  csv: 'CSV files',
};

const MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

// A value as staff read it: a price in rupees, a date in India, yes or no.
// A return's entries say its steps (returning), not an order's.
export function valueText(
  key: string,
  value: unknown,
  returning = false,
): string {
  if (value === null || value === undefined || value === '') {
    return '—';
  }
  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No';
  }
  if (typeof value === 'number') {
    return key.endsWith('Rupees')
      ? rupees(value)
      : value.toLocaleString('en-IN');
  }
  if (typeof value === 'string') {
    if (key === 'status' && returning && value in RETURN_STATUS_NAMES) {
      return RETURN_STATUS_NAMES[value as ReturnStatus];
    }
    if (key === 'status' && value in STATUS_NAMES) {
      return STATUS_NAMES[value as OrderStatus];
    }
    if (key === 'reason' && value in REASON_NAMES) {
      return REASON_NAMES[value as StockReason];
    }
    if (key === 'format' && value in FILE_NAMES) {
      return FILE_NAMES[value] ?? value;
    }
    // A batch's dates are days, kept at midnight.
    if (key.endsWith('On') && (DAY.test(value) || MOMENT.test(value))) {
      return dayName(value.slice(0, 10));
    }
    if (MOMENT.test(value)) {
      return momentName(value);
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.length === 1 ? '1' : value.length.toLocaleString('en-IN');
  }
  // { categoryId, position }: the place, as other places are shown.
  if (key === 'otherCategoryPosition' && typeof value === 'object') {
    return valueText('position', (value as { position?: unknown }).position);
  }
  return JSON.stringify(value);
}

export interface ChangedField {
  key: string;
  label: string;
  before: string | null;
  after: string | null;
}

// What changed, field by field, in the order the entry kept them. Only
// one side is there when something was made (after) or deleted (before).
export function changedFields(entry: AuditEntry): ChangedField[] {
  const before: Fields = entry.before ?? {};
  const after: Fields = entry.after ?? {};
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  const returning = entry.action.startsWith('order.return_');
  return keys.map((key) => ({
    key,
    label: FIELD_NAMES[key] ?? key,
    before:
      entry.before && key in before
        ? valueText(key, before[key], returning)
        : null,
    after:
      entry.after && key in after
        ? valueText(key, after[key], returning)
        : null,
  }));
}

// An entry's day and time in India: the log is read in India.
function inIndia(at: string): string {
  return new Date(Date.parse(at) + 330 * 60_000).toISOString();
}

// "2026-11-19", to group the entries of one day.
export function indiaDay(at: string): string {
  return inIndia(at).slice(0, 10);
}

// "15:35".
export function indiaTime(at: string): string {
  return inIndia(at).slice(11, 16);
}

import { z } from 'zod';
import { apiRequest } from '../api/client';
import { idInPath } from '../catalog/catalog-api';
import { withParams } from '../orders/orders-api';

// The staff customers API (part 17A, ADR 0052). Admins and Super Users find
// a customer and see their account and saved addresses; only a Super User
// disables or enables an account, saying why. Their orders come from the
// staff orders API. Every answer is checked against these shapes.

const CUSTOMERS = '/v1/staff/customers';

const moment = z.iso.datetime();

export const ACCOUNT_STATUSES = ['ACTIVE', 'DISABLED'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

// A customer in the list: never their password, nor anything of a staff
// account.
export const customerSummarySchema = z.object({
  id: z.string(),
  fullName: z.string(),
  email: z.string(),
  status: z.enum(ACCOUNT_STATUSES),
  // Null until they confirm their email.
  emailVerifiedAt: moment.nullable(),
  createdAt: moment,
  orderCount: z.number().int().nonnegative(),
});
export type CustomerSummary = z.infer<typeof customerSummarySchema>;
const customerPageSchema = z.object({
  customers: z.array(customerSummarySchema),
  nextAfter: z.string().nullable(),
});
export type CustomerPage = z.infer<typeof customerPageSchema>;

const savedAddressSchema = z.object({
  id: z.string(),
  fullName: z.string(),
  phone: z.string(),
  line1: z.string(),
  line2: z.string().nullable(),
  city: z.string(),
  state: z.string(),
  pincode: z.string(),
  isDefault: z.boolean(),
  createdAt: moment,
  updatedAt: moment,
});
export type SavedAddress = z.infer<typeof savedAddressSchema>;

// One customer: their saved addresses, the default first, and while the
// account is disabled, when and why (from the audit log).
export const customerSchema = customerSummarySchema.extend({
  addresses: z.array(savedAddressSchema),
  disabled: z.object({ at: moment, reason: z.string().nullable() }).nullable(),
});
export type Customer = z.infer<typeof customerSchema>;

export interface CustomerQuery {
  // A part of a name or email, a phone, or an order's reference.
  q?: string | undefined;
  status?: AccountStatus | undefined;
  after?: string | undefined;
  limit?: number | undefined;
}

// One page of customers, the newest first: each page's nextAfter asks for
// the next.
export function listCustomers(query: CustomerQuery, signal?: AbortSignal) {
  const path = withParams(CUSTOMERS, {
    q: query.q,
    status: query.status,
    after: query.after,
    limit: query.limit,
  });
  return apiRequest(path, { schema: customerPageSchema, signal });
}

export function getCustomer(id: string, signal?: AbortSignal) {
  return apiRequest(idInPath(CUSTOMERS, id), {
    schema: customerSchema,
    signal,
  });
}

// Disables or enables the account, for a Super User. Disabling signs the
// customer out everywhere at once.
export function setCustomerStatus(
  id: string,
  status: AccountStatus,
  reason: string,
) {
  return apiRequest(idInPath(CUSTOMERS, id), {
    method: 'PATCH',
    body: { status, reason },
    schema: customerSchema,
  });
}

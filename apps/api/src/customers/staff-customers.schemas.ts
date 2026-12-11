import { z } from 'zod';
import { UserStatus } from '../generated/prisma/enums';

// A reason staff give is at most this long, like a return's note.
export const MAX_REASON_LENGTH = 1000;

const SEARCH = 'Search with 2 to 100 characters';

// What staff see and set. An erased account (ADR 0053) is never shown.
const STATUS = z.enum(
  [UserStatus.ACTIVE, UserStatus.DISABLED],
  'Use ACTIVE or DISABLED',
);

// A page of customers for staff (part 17A, ADR 0052), the newest first:
// those found by ?q=, by a part of their name or email, their phone, or an
// order's reference, and those disabled or not. Pages continue after the
// ID of the last customer shown. Query values arrive as text; unknown ones
// are dropped.
export const staffCustomerListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  after: z.uuid().optional(),
  q: z.string().trim().min(2, SEARCH).max(100, SEARCH).optional(),
  status: STATUS.optional(),
});
export type StaffCustomerListQuery = z.infer<
  typeof staffCustomerListQuerySchema
>;

const WHY = `Say why, in at most ${MAX_REASON_LENGTH} characters`;

// Disabling or enabling a customer's account, saying why: the reason goes
// into the audit log, and staff see it on the customer's page while the
// account is disabled.
export const customerStatusSchema = z.object({
  status: STATUS,
  reason: z.string(WHY).trim().min(1, WHY).max(MAX_REASON_LENGTH, WHY),
});
export type CustomerStatusInput = z.infer<typeof customerStatusSchema>;

import type { z } from 'zod';
import {
  customerStatusSchema,
  staffCustomerListQuerySchema,
} from './staff-customers.schemas';

const AFTER = '0b9c6a52-8e3d-4f71-a2c4-5d6e7f8a9b10';

// Each refusal as "field: message".
function refusals(schema: z.ZodType, value: unknown): string[] {
  const result = schema.safeParse(value);
  return result.success
    ? []
    : result.error.issues.map(
        (issue) => `${issue.path.join('.')}: ${issue.message}`,
      );
}

describe('staffCustomerListQuerySchema', () => {
  it('pages 50 customers by default, up to 100, continuing after an ID, and drops unknown parameters', () => {
    expect(staffCustomerListQuerySchema.parse({})).toEqual({ limit: 50 });
    expect(
      staffCustomerListQuerySchema.parse({
        limit: '100',
        after: AFTER,
        q: '  Asha Rao ',
        status: 'DISABLED',
        sort: 'dropped',
      }),
    ).toEqual({ limit: 100, after: AFTER, q: 'Asha Rao', status: 'DISABLED' });
  });

  it('refuses a search shorter than 2 characters or longer than 100, and anything else out of range, saying what to send', () => {
    for (const q of [' a ', '', 'x'.repeat(101)]) {
      expect(refusals(staffCustomerListQuerySchema, { q })).toEqual([
        'q: Search with 2 to 100 characters',
      ]);
    }
    // An erased account (ADR 0053) is never shown, so never asked for.
    for (const status of ['disabled', 'ERASED']) {
      expect(refusals(staffCustomerListQuerySchema, { status })).toEqual([
        'status: Use ACTIVE or DISABLED',
      ]);
    }
    for (const query of [{ limit: '0' }, { limit: '101' }, { after: 'last' }]) {
      expect(
        refusals(staffCustomerListQuerySchema, query).map(
          (refusal) => refusal.split(':')[0],
        ),
      ).toEqual(Object.keys(query));
    }
  });
});

describe('customerStatusSchema', () => {
  it('takes the status and the reason, without spaces at the ends, and drops unknown fields', () => {
    expect(
      customerStatusSchema.parse({
        status: 'DISABLED',
        reason: '  Orders paid with stolen cards ',
        email: 'dropped@example.com',
      }),
    ).toEqual({ status: 'DISABLED', reason: 'Orders paid with stolen cards' });
    expect(
      customerStatusSchema.parse({ status: 'ACTIVE', reason: 'x'.repeat(1000) })
        .reason,
    ).toHaveLength(1000);
  });

  it('needs a reason of 1 to 1000 characters and a known status', () => {
    for (const reason of [undefined, '   ', 'x'.repeat(1001), 42]) {
      expect(
        refusals(customerStatusSchema, { status: 'DISABLED', reason }),
      ).toEqual(['reason: Say why, in at most 1000 characters']);
    }
    // Erasing is the customer's alone (ADR 0053).
    for (const status of ['DELETED', 'ERASED']) {
      expect(refusals(customerStatusSchema, { status, reason: 'Why' })).toEqual(
        ['status: Use ACTIVE or DISABLED'],
      );
    }
  });
});

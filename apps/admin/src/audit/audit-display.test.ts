import { describe, expect, it } from 'vitest';
import {
  ASHA_PERSON,
  ORDER_ID,
  PRODUCT_ID,
  RAVI_PERSON,
  VARIANT_ID,
  entryOf,
} from '../test/audit-fixtures';
import type { AuditEntry } from './audit-api';
import {
  KIND_NAMES,
  changedFields,
  indiaDay,
  indiaTime,
  pieces,
  tell,
  toldText,
  valueText,
} from './audit-display';

const said = (changes: Partial<AuditEntry>) => toldText(tell(entryOf(changes)));
const linkOf = (changes: Partial<AuditEntry>) =>
  pieces(tell(entryOf(changes))).find((piece) => typeof piece !== 'string') as
    { text: string; to: string | null } | undefined;

const ofAsha = {
  targetType: 'user',
  targetId: ASHA_PERSON.id,
  target: ASHA_PERSON,
  subject: null,
  actorId: RAVI_PERSON.id,
  actor: RAVI_PERSON,
};

describe('the audit log in sentences', () => {
  it('tells what happened to an account, naming both people', () => {
    expect(said({ ...ofAsha, action: 'admin.invited' })).toBe(
      'Ravi Kumar invited Asha Verma as an Admin',
    );
    expect(said({ ...ofAsha, action: 'admin.invitation_resent' })).toBe(
      'Ravi Kumar sent Asha Verma the invitation again',
    );
    expect(said({ ...ofAsha, action: 'admin.authenticator_reset' })).toBe(
      'Ravi Kumar reset the authenticator app of Asha Verma',
    );
    expect(said({ ...ofAsha, action: 'admin.disabled' })).toBe(
      'Ravi Kumar disabled Asha Verma',
    );
    expect(said({ ...ofAsha, action: 'admin.enabled' })).toBe(
      'Ravi Kumar enabled Asha Verma',
    );
    expect(
      said({
        ...ofAsha,
        actorId: ASHA_PERSON.id,
        actor: ASHA_PERSON,
        action: 'admin.invite_accepted',
      }),
    ).toBe('Asha Verma accepted the invitation and chose a password');
    expect(
      said({
        ...ofAsha,
        actorId: ASHA_PERSON.id,
        actor: ASHA_PERSON,
        action: 'staff.mfa_set_up',
      }),
    ).toBe('Asha Verma set up their authenticator app');
    expect(
      said({
        ...ofAsha,
        actorId: null,
        actor: null,
        action: 'staff.mfa_set_up',
      }),
    ).toBe('A developer command set up the authenticator app of Asha Verma');
    expect(said({ ...ofAsha, action: 'staff.mfa_set_up' })).toBe(
      'Ravi Kumar set up the authenticator app of Asha Verma',
    );
    expect(
      said({
        ...ofAsha,
        targetType: 'session',
        targetId: 'x',
        target: null,
        action: 'staff.signed_in',
        actorId: ASHA_PERSON.id,
        actor: ASHA_PERSON,
      }),
    ).toBe('Asha Verma signed in');
    expect(
      said({
        ...ofAsha,
        actorId: null,
        actor: null,
        target: RAVI_PERSON,
        action: 'super_user.created',
      }),
    ).toBe('A developer command made the Super User account of Ravi Kumar');
  });

  it('names a removed Admin from what the entry kept, and one whose account is gone', () => {
    expect(
      said({
        ...ofAsha,
        target: null,
        action: 'admin.removed',
        before: { fullName: 'Dev Patel', email: 'dev@example.com' },
        after: null,
      }),
    ).toBe('Ravi Kumar removed Dev Patel');
    expect(said({ ...ofAsha, actor: null, action: 'admin.disabled' })).toBe(
      'Someone whose account is gone disabled Asha Verma',
    );
    expect(
      linkOf({
        ...ofAsha,
        target: null,
        action: 'admin.removed',
        before: { fullName: 'Dev Patel' },
      })?.to,
    ).toBeNull();
    expect(linkOf({ ...ofAsha, action: 'admin.disabled' })?.to).toBe('/admins');
  });

  it("tells when a Super User disabled or enabled a customer's account, linking to the customer", () => {
    const ofCustomer = {
      ...ofAsha,
      target: { ...ASHA_PERSON, role: 'CUSTOMER' as const },
    };
    expect(
      said({
        ...ofCustomer,
        action: 'customer.disabled',
        before: { status: 'ACTIVE' },
        after: { status: 'DISABLED', reason: 'Orders paid with stolen cards' },
      }),
    ).toBe('Ravi Kumar disabled the account of Asha Verma');
    expect(said({ ...ofCustomer, action: 'customer.enabled' })).toBe(
      'Ravi Kumar enabled the account of Asha Verma',
    );
    expect(linkOf({ ...ofCustomer, action: 'customer.disabled' })?.to).toBe(
      `/customers/${ASHA_PERSON.id}`,
    );
    expect(
      changedFields(
        entryOf({
          ...ofCustomer,
          action: 'customer.disabled',
          before: { status: 'ACTIVE' },
          after: {
            status: 'DISABLED',
            reason: 'Orders paid with stolen cards',
          },
        }),
      ).find((field) => field.key === 'reason'),
    ).toMatchObject({
      label: 'Reason',
      after: 'Orders paid with stolen cards',
    });
  });

  it('tells when a customer deleted their account, naming no one, and links nowhere once it is erased (ADR 0053)', () => {
    const erased = {
      ...ASHA_PERSON,
      email: null,
      fullName: null,
      role: 'CUSTOMER' as const,
    };
    const ofErased = {
      ...ofAsha,
      target: erased,
      actorId: erased.id,
      actor: erased,
    };
    expect(
      said({
        ...ofErased,
        action: 'customer.erased',
        after: { ordersKept: 2 },
      }),
    ).toBe(
      'A customer deleted their account (2 orders kept for the tax records)',
    );
    expect(
      said({
        ...ofErased,
        action: 'customer.erased',
        after: { ordersKept: 1 },
      }),
    ).toBe(
      'A customer deleted their account (1 order kept for the tax records)',
    );
    // With no orders, the account is gone entirely.
    expect(
      said({
        ...ofAsha,
        target: null,
        actorId: erased.id,
        actor: null,
        action: 'customer.erased',
        after: { ordersKept: 0 },
      }),
    ).toBe('A customer deleted their account');
    // What staff did before it was erased.
    const before = { ...ofAsha, target: erased, action: 'customer.disabled' };
    expect(said(before)).toBe(
      'Ravi Kumar disabled the account of a customer who later deleted their account',
    );
    expect(linkOf(before)?.to).toBeNull();
    expect(
      said({
        ...ofErased,
        targetType: 'order',
        target: null,
        action: 'order.cancelled',
      }),
    ).toMatch(/^A customer who deleted their account /);
  });

  it('tells each step of a return, naming it and linking to its order', () => {
    const of = (action: string, after: Record<string, unknown> = {}) =>
      said({
        action,
        before: { return: '7KQ2M9XDPA-R1', status: 'REQUESTED' },
        after: { return: '7KQ2M9XDPA-R1', ...after },
      });
    expect(of('order.return_accepted')).toBe(
      'Asha Verma accepted return 7KQ2M9XDPA-R1',
    );
    expect(of('order.return_refused')).toBe(
      'Asha Verma refused return 7KQ2M9XDPA-R1',
    );
    expect(
      of('order.return_pickup_booked', {
        courierName: 'Delhivery',
        trackingNumber: 'DLV99001',
      }),
    ).toBe(
      'Asha Verma booked the pickup of return 7KQ2M9XDPA-R1 with Delhivery',
    );
    expect(of('order.return_pickup_corrected')).toBe(
      'Asha Verma corrected the pickup of return 7KQ2M9XDPA-R1',
    );
    expect(of('order.return_received')).toBe(
      'Asha Verma checked what arrived of return 7KQ2M9XDPA-R1',
    );
    expect(of('order.return_refunded', { amountRupees: 947 })).toBe(
      'Asha Verma gave back ₹947 for return 7KQ2M9XDPA-R1',
    );
    expect(
      linkOf({ action: 'order.return_accepted', after: { return: 'X-R1' } }),
    ).toEqual({ text: 'X-R1', to: `/orders/${ORDER_ID}` });
    // A return's steps by their names, not an order's.
    expect(
      changedFields(
        entryOf({
          action: 'order.return_refused',
          before: { return: '7KQ2M9XDPA-R1', status: 'REQUESTED' },
          after: {
            return: '7KQ2M9XDPA-R1',
            status: 'REFUSED',
            refusalReason: 'The seal is intact.',
          },
        }),
      ),
    ).toEqual([
      {
        key: 'return',
        label: 'Return',
        before: '7KQ2M9XDPA-R1',
        after: '7KQ2M9XDPA-R1',
      },
      { key: 'status', label: 'Status', before: 'Asked for', after: 'Refused' },
      {
        key: 'refusalReason',
        label: 'Why it was refused',
        before: null,
        after: 'The seal is intact.',
      },
    ]);
  });

  it('tells a reply to a support request and its resolving, linking to it while it exists (part 18A)', () => {
    const ticket = {
      targetType: 'ticket',
      targetId: '0b9c6a52-8e3d-4f71-a2c4-5d6e7f8a9b10',
      before: { status: 'OPEN' },
      after: { status: 'ANSWERED', reference: 'S-7KQ2M9XD' },
      subject: { name: 'S-7KQ2M9XD', parent: null },
    };
    expect(said({ ...ticket, action: 'ticket.replied' })).toBe(
      'Asha Verma replied to support request S-7KQ2M9XD',
    );
    expect(said({ ...ticket, action: 'ticket.resolved' })).toBe(
      'Asha Verma resolved support request S-7KQ2M9XD',
    );
    expect(linkOf({ ...ticket, action: 'ticket.replied' })).toEqual({
      text: 'S-7KQ2M9XD',
      to: '/support/0b9c6a52-8e3d-4f71-a2c4-5d6e7f8a9b10',
    });
    // Its customer deleted their account, which deleted it.
    expect(
      linkOf({ ...ticket, action: 'ticket.resolved', subject: null }),
    ).toEqual({ text: 'S-7KQ2M9XD', to: null });
    expect(KIND_NAMES.support).toBe('Support requests');
  });

  it('tells each step of an order, linking to it', () => {
    expect(said({ action: 'order.packed' })).toBe(
      'Asha Verma packed order 7KQ2M9XDPA',
    );
    expect(
      said({
        action: 'order.shipped',
        after: {
          status: 'SHIPPED',
          courierName: 'Delhivery',
          trackingNumber: 'EE123',
        },
      }),
    ).toBe('Asha Verma handed order 7KQ2M9XDPA to Delhivery');
    expect(said({ action: 'order.delivered' })).toBe(
      'Asha Verma marked order 7KQ2M9XDPA delivered',
    );
    expect(said({ action: 'order.cancelled' })).toBe(
      'Asha Verma cancelled order 7KQ2M9XDPA',
    );
    expect(said({ action: 'order.shipment_corrected' })).toBe(
      'Asha Verma corrected the tracking of order 7KQ2M9XDPA',
    );
    expect(
      said({
        action: 'order.refund_given_back',
        after: { amountRupees: 498, givenBackNote: 'Bank transfer' },
      }),
    ).toBe('Asha Verma gave back ₹498 by hand for order 7KQ2M9XDPA');
    expect(linkOf({ action: 'order.packed' })).toEqual({
      text: '7KQ2M9XDPA',
      to: `/orders/${ORDER_ID}`,
    });
  });

  it('tells a change to the catalog, saying when only the place in the list changed', () => {
    const product = {
      targetType: 'product',
      targetId: PRODUCT_ID,
      subject: { name: 'Ashwagandha Capsules', parent: null },
    };
    expect(said({ ...product, action: 'product.created' })).toBe(
      'Asha Verma added the product Ashwagandha Capsules',
    );
    expect(
      said({
        ...product,
        action: 'product.updated',
        before: { priceRupees: 500 },
        after: { priceRupees: 450 },
      }),
    ).toBe('Asha Verma changed the product Ashwagandha Capsules');
    expect(
      said({
        ...product,
        action: 'product.updated',
        before: { position: 2 },
        after: { position: 0 },
      }),
    ).toBe('Asha Verma moved the product Ashwagandha Capsules');
    // Moved and changed at once: changed.
    expect(
      said({
        ...product,
        action: 'product.updated',
        before: { position: 2, name: 'Ashwagandha' },
        after: { position: 0, name: 'Ashwagandha Capsules' },
      }),
    ).toBe('Asha Verma changed the product Ashwagandha Capsules');
    expect(linkOf({ ...product, action: 'product.created' })?.to).toBe(
      `/catalog/products/${PRODUCT_ID}`,
    );

    const variant = {
      targetType: 'variant',
      targetId: VARIANT_ID,
      subject: {
        name: 'ASH-CAP-60',
        parent: { id: PRODUCT_ID, name: 'Ashwagandha Capsules' },
      },
    };
    expect(said({ ...variant, action: 'variant.updated' })).toBe(
      'Asha Verma changed the pack size ASH-CAP-60 of Ashwagandha Capsules',
    );
    expect(linkOf({ ...variant, action: 'variant.updated' })?.to).toBe(
      `/catalog/products/${PRODUCT_ID}`,
    );
    expect(
      said({
        targetType: 'image',
        targetId: 'i',
        subject: { name: null, parent: { id: PRODUCT_ID, name: 'Neem Oil' } },
        action: 'image.created',
      }),
    ).toBe('Asha Verma added an image of Neem Oil');
    expect(
      said({
        targetType: 'category',
        targetId: 'c',
        subject: { name: 'Hair Care', parent: null },
        action: 'category.updated',
      }),
    ).toBe('Asha Verma changed the category Hair Care');
  });

  it('tells what happened to a brand, linking to the brands while it exists (part 15A)', () => {
    const brand = {
      targetType: 'brand',
      targetId: 'b',
      subject: { name: 'Himalaya', parent: null },
    };
    expect(said({ ...brand, action: 'brand.created' })).toBe(
      'Asha Verma added the brand Himalaya',
    );
    expect(said({ ...brand, action: 'brand.updated' })).toBe(
      'Asha Verma changed the brand Himalaya',
    );
    expect(linkOf({ ...brand, action: 'brand.updated' })?.to).toBe(
      '/catalog/brands',
    );
    const gone = {
      targetType: 'brand',
      targetId: 'b',
      subject: null,
      action: 'brand.deleted',
      before: { name: 'Old Brand', slug: 'old-brand' },
      after: null,
    };
    expect(said(gone)).toBe('Asha Verma deleted the brand Old Brand');
    expect(linkOf(gone)?.to).toBeNull();
    expect(
      changedFields(
        entryOf({
          targetType: 'product',
          action: 'product.updated',
          before: { brandId: null },
          after: { brandId: 'b' },
        }),
      ),
    ).toEqual([{ key: 'brandId', label: 'Brand', before: '—', after: 'b' }]);
  });

  it('names where a category sits (part 15A)', () => {
    expect(
      changedFields(
        entryOf({
          targetType: 'category',
          action: 'category.updated',
          before: { parentId: null },
          after: { parentId: 'c' },
        }),
      ),
    ).toEqual([{ key: 'parentId', label: 'Inside', before: '—', after: 'c' }]);
  });

  it('tells a product moved in a category it is also shown in, and its other categories (part 15A)', () => {
    const moved = {
      targetType: 'product',
      targetId: PRODUCT_ID,
      subject: { name: 'Ashwagandha Capsules', parent: null },
      action: 'product.updated',
      before: { otherCategoryPosition: { categoryId: 'c', position: 2 } },
      after: { otherCategoryPosition: { categoryId: 'c', position: 0 } },
    };
    expect(said(moved)).toBe(
      'Asha Verma moved the product Ashwagandha Capsules',
    );
    expect(changedFields(entryOf(moved))).toEqual([
      {
        key: 'otherCategoryPosition',
        label: 'Place in a category it is also shown in',
        before: '2',
        after: '0',
      },
    ]);
    expect(
      changedFields(
        entryOf({
          targetType: 'product',
          action: 'product.updated',
          before: { otherCategoryIds: ['a'] },
          after: { otherCategoryIds: ['a', 'b'] },
        }),
      ),
    ).toEqual([
      {
        key: 'otherCategoryIds',
        label: 'Also shown in',
        before: '1',
        after: '2',
      },
    ]);
  });

  it('names something deleted from what the entry kept, with no link', () => {
    const gone = {
      targetType: 'product',
      targetId: PRODUCT_ID,
      subject: null,
      action: 'product.deleted',
      before: { name: 'Old Oil' },
      after: null,
    };
    expect(said(gone)).toBe('Asha Verma deleted the product Old Oil');
    expect(linkOf(gone)?.to).toBeNull();
  });

  it('tells a change to the stock, with its packs and why', () => {
    const batch = {
      targetType: 'batch',
      targetId: 'b',
      subject: {
        name: 'AB2611',
        parent: { id: VARIANT_ID, name: 'ASH-CAP-60' },
      },
    };
    expect(
      said({
        ...batch,
        action: 'batch.received',
        before: null,
        after: { batchNumber: 'AB2611', quantity: 30 },
      }),
    ).toBe('Asha Verma received batch AB2611 of ASH-CAP-60: 30 packs');
    expect(said({ ...batch, action: 'batch.updated' })).toBe(
      'Asha Verma changed batch AB2611 of ASH-CAP-60',
    );
    expect(
      said({
        ...batch,
        action: 'stock.changed',
        before: { quantity: 30 },
        after: { quantity: 28, change: -2, reason: 'DAMAGED' },
      }),
    ).toBe(
      'Asha Verma changed the stock by −2 of batch AB2611 (Written off: damaged)',
    );
    expect(
      said({
        ...batch,
        action: 'stock.counted',
        after: { quantity: 29, onShelf: 29 },
      }),
    ).toBe('Asha Verma counted batch AB2611: 29 packs on the shelf');
    expect(linkOf({ ...batch, action: 'batch.updated' })?.to).toBe(
      `/stock/${VARIANT_ID}`,
    );
  });

  it('tells a change to a policy page, linking to it (ADR 0040)', () => {
    const policy = {
      targetType: 'policy_page',
      targetId: 'privacy',
      subject: null,
      actorId: RAVI_PERSON.id,
      actor: RAVI_PERSON,
    };
    expect(said({ ...policy, action: 'policy.draft_saved' })).toBe(
      'Ravi Kumar saved a draft of Privacy policy',
    );
    expect(said({ ...policy, action: 'policy.draft_discarded' })).toBe(
      'Ravi Kumar discarded the draft of Privacy policy',
    );
    expect(
      said({
        ...policy,
        targetId: 'contact',
        action: 'policy.published',
        after: { revision: 5, version: 3, characters: 1200 },
      }),
    ).toBe('Ravi Kumar published version 3 of Contact us');
    expect(linkOf({ ...policy, action: 'policy.published' })?.to).toBe(
      '/policies/privacy',
    );
    // A page the console does not know: named plainly, with no link.
    const unknown = { ...policy, targetId: 'cookies' };
    expect(said({ ...unknown, action: 'policy.draft_saved' })).toBe(
      'Ravi Kumar saved a draft of a policy page',
    );
    expect(linkOf({ ...unknown, action: 'policy.draft_saved' })?.to).toBeNull();
    expect(
      changedFields(
        entryOf({
          ...policy,
          action: 'policy.published',
          before: { revision: 4, version: 2 },
          after: { revision: 5, version: 3, characters: 1200 },
        }),
      ).map((field) => [field.label, field.before, field.after]),
    ).toEqual([
      ['Revision', '4', '5'],
      ['Version', '2', '3'],
      ['Characters', null, '1,200'],
    ]);
  });

  it('still shows an action it does not know, by its name', () => {
    expect(said({ action: 'report.exported' })).toBe(
      'Asha Verma did “report.exported”',
    );
  });
});

describe('what changed', () => {
  it('lists every field, as staff read it', () => {
    const fields = changedFields(
      entryOf({
        action: 'variant.updated',
        before: { priceRupees: 500, isActive: true, lowStockAt: null },
        after: { priceRupees: 450, isActive: false, lowStockAt: 1500 },
      }),
    );
    expect(fields).toEqual([
      { key: 'priceRupees', label: 'Price', before: '₹500', after: '₹450' },
      {
        key: 'isActive',
        label: 'Shown to customers',
        before: 'Yes',
        after: 'No',
      },
      { key: 'lowStockAt', label: 'Low stock at', before: '—', after: '1,500' },
    ]);
  });

  it('has only one side for something made or deleted', () => {
    expect(
      changedFields(entryOf({ before: null, after: { name: 'Neem Oil' } })),
    ).toEqual([
      { key: 'name', label: 'Name', before: null, after: 'Neem Oil' },
    ]);
  });

  it('gives dates and times in India, statuses and reasons in words, and an unknown field by its name', () => {
    expect(valueText('expiresOn', '2028-09-30T00:00:00.000Z')).toBe(
      '30 Sep 2028',
    );
    expect(valueText('givenBackAt', '2026-11-19T10:05:00.000Z')).toBe(
      '19 Nov 2026, 15:35',
    );
    expect(valueText('status', 'PACKED')).toBe('Packed');
    expect(valueText('reason', 'EXPIRED')).toBe('Written off: expired');
    expect(valueText('variants', [{}, {}])).toBe('2');
    expect(
      changedFields(entryOf({ before: null, after: { brandNew: 'x' } }))[0]
        ?.label,
    ).toBe('brandNew');
  });

  it('groups by the day in India', () => {
    // 20:00 in UTC is already the next day in India.
    expect(indiaDay('2026-11-19T20:00:00.000Z')).toBe('2026-11-20');
    expect(indiaTime('2026-11-19T20:00:00.000Z')).toBe('01:30');
  });
});

describe('a report downloaded', () => {
  const download = {
    action: 'report.sales_exported',
    targetType: 'report',
    targetId: null,
    subject: null,
    actorId: RAVI_PERSON.id,
    actor: RAVI_PERSON,
    before: null,
  };

  it('says which period, and whether it was narrowed', () => {
    expect(
      said({
        ...download,
        after: { from: '2026-11-01', to: '2026-11-25', registerLines: 12 },
      }),
    ).toBe('Ravi Kumar downloaded the sales report of 1–25 Nov 2026');
    expect(
      said({
        ...download,
        after: {
          from: '2026-11-25',
          to: '2026-11-25',
          productId: 'p1',
          brandId: 'b1',
          registerLines: 2,
        },
      }),
    ).toBe(
      'Ravi Kumar downloaded the sales report of 25 Nov 2026, narrowed to a product and a brand',
    );
    expect(
      said({
        ...download,
        after: {
          from: '2026-11-25',
          to: '2026-11-25',
          state: 'Kerala',
          method: 'NOT_RECORDED',
          registerLines: 2,
        },
      }),
    ).toBe(
      'Ravi Kumar downloaded the sales report of 25 Nov 2026, narrowed to a state and a payment method',
    );
    expect(said({ ...download, after: null })).toBe(
      'Ravi Kumar downloaded the sales report',
    );
    expect(
      changedFields(
        entryOf({
          ...download,
          after: { from: '2026-11-01', to: '2026-11-25', registerLines: 12 },
        }),
      ).map((field) => field.label),
    ).toEqual(['First day', 'Last day', 'Lines in the register']);
    expect(KIND_NAMES.reports).toBe('Reports downloaded');
  });

  it('says which report, and as what file since part 15F', () => {
    const days = { from: '2026-11-01', to: '2026-11-25' };
    expect(
      said({
        ...download,
        after: { format: 'pdf', ...days, registerLines: 3 },
      }),
    ).toBe('Ravi Kumar downloaded the sales report of 1–25 Nov 2026 as a PDF');
    expect(said({ ...download, after: { format: 'xlsx', ...days } })).toBe(
      'Ravi Kumar downloaded the sales report of 1–25 Nov 2026 as an Excel file',
    );
    expect(
      said({
        ...download,
        action: 'report.customers_exported',
        after: { format: 'csv', ...days, brandId: 'b1' },
      }),
    ).toBe(
      'Ravi Kumar downloaded the customers report of 1–25 Nov 2026 as CSV files, narrowed to a brand',
    );
    expect(
      said({
        ...download,
        action: 'report.orders_exported',
        after: { format: 'pdf', ...days },
      }),
    ).toBe('Ravi Kumar downloaded the orders report of 1–25 Nov 2026 as a PDF');
    // A file type it does not know is left unsaid.
    expect(
      said({
        ...download,
        action: 'report.stock_exported',
        after: { format: 'docx' },
      }),
    ).toBe('Ravi Kumar downloaded the stock report');
    expect(
      changedFields(
        entryOf({
          ...download,
          action: 'report.stock_exported',
          after: { format: 'pdf', ...days, state: 'Kerala', method: 'UPI' },
        }),
      ).map((field) => [field.label, field.after]),
    ).toEqual([
      ['File', 'PDF'],
      ['First day', '2026-11-01'],
      ['Last day', '2026-11-25'],
      ['State', 'Kerala'],
      ['Payment method', 'UPI'],
    ]);
    expect(valueText('format', 'csv')).toBe('CSV files');
    expect(valueText('format', 'xlsx')).toBe('Excel');
    expect(valueText('format', 'docx')).toBe('docx');
  });
});

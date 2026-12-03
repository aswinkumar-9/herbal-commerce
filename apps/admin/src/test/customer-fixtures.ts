import { json } from './fake-api';

// Customers as the staff customers API answers them (part 17A, ADR 0052).

export const ASHA_RAO = {
  id: '3c8e1f20-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
  fullName: 'Asha Rao',
  email: 'asha.rao@example.com',
  status: 'ACTIVE' as 'ACTIVE' | 'DISABLED',
  emailVerifiedAt: '2026-11-02T03:50:00.000Z' as string | null,
  // 2 Nov 2026, 09:15 in India.
  createdAt: '2026-11-02T03:45:00.000Z',
  orderCount: 3,
  addresses: [
    {
      id: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
      fullName: 'Asha Rao',
      phone: '9845012345',
      line1: '12 MG Road',
      line2: null as string | null,
      city: 'Bengaluru',
      state: 'Karnataka',
      pincode: '560001',
      isDefault: true,
      createdAt: '2026-11-02T04:00:00.000Z',
      updatedAt: '2026-11-02T04:00:00.000Z',
    },
  ],
  disabled: null as { at: string; reason: string | null } | null,
};
export type Customer = typeof ASHA_RAO;

export const DISABLED_RAO: Customer = {
  ...ASHA_RAO,
  status: 'DISABLED',
  // 3 Dec 2026, 16:00 in India.
  disabled: {
    at: '2026-12-03T10:30:00.000Z',
    reason: 'Orders paid with stolen cards',
  },
};

// Signed up, never confirmed, nothing ordered.
export const NEW_KAPOOR: Customer = {
  ...ASHA_RAO,
  id: '7d1c2b3a-4e5f-4a6b-9c8d-0e1f2a3b4c5d',
  fullName: 'Dev Kapoor',
  email: 'dev.kapoor@example.com',
  emailVerifiedAt: null,
  createdAt: '2026-12-01T06:30:00.000Z',
  orderCount: 0,
  addresses: [],
};

export const summaryOf = ({
  addresses: _addresses,
  disabled: _disabled,
  ...summary
}: Customer) => summary;

export const CUSTOMERS = (query = '') => `GET /v1/staff/customers${query}`;
export const CUSTOMER = (value: { id: string }) =>
  `GET /v1/staff/customers/${value.id}`;
export const CUSTOMER_PATH = (value: { id: string }) =>
  `/v1/staff/customers/${value.id}`;
export const ORDERS_OF = (value: { id: string }) =>
  `GET /v1/staff/orders?customer=${value.id}`;

export const customersOf =
  (values: Customer[], nextAfter: string | null = null) =>
  () =>
    json(200, { customers: values.map(summaryOf), nextAfter });
export const customerOf = (value: object) => () => json(200, value);

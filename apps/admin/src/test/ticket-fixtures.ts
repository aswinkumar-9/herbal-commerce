import { json } from './fake-api';

// Support requests as the staff support API answers them (part 18A, ADR
// 0054).

export const WHERE_IS_IT = {
  id: '0b9c6a52-8e3d-4f71-a2c4-5d6e7f8a9b10',
  reference: 'S-7KQ2M9XD',
  topic: 'ORDER' as 'ORDER' | 'PAYMENT' | 'PRODUCT' | 'ACCOUNT' | 'OTHER',
  subject: 'Where is my order?',
  status: 'OPEN' as 'OPEN' | 'ANSWERED' | 'RESOLVED',
  customer: {
    id: '3c8e1f20-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
    fullName: 'Asha Rao',
    email: 'asha.rao@example.com',
  },
  order: {
    id: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
    reference: '7KQ2M9XDPA',
    status: 'SHIPPED',
  } as { id: string; reference: string; status: string } | null,
  // 1 Dec 2026, 14:45 in India.
  createdAt: '2026-12-01T09:15:00.000Z',
  lastMessageAt: '2026-12-01T09:15:00.000Z',
  answeredAt: null as string | null,
  resolvedAt: null as string | null,
  resolvedBy: null as { id: string; fullName: string } | null,
  messages: [
    {
      id: 'a3000000-0000-4000-8000-000000000001',
      fromStaff: false,
      staff: null as { id: string; fullName: string } | null,
      body: 'It was shipped a week ago.\nStill not here.',
      createdAt: '2026-12-01T09:15:00.000Z',
    },
  ],
};
export type Ticket = typeof WHERE_IS_IT;

// Answered by Ravi on 2 Dec 2026, 10:00 in India.
export const ANSWERED: Ticket = {
  ...WHERE_IS_IT,
  status: 'ANSWERED',
  lastMessageAt: '2026-12-02T04:30:00.000Z',
  answeredAt: '2026-12-02T04:30:00.000Z',
  messages: [
    ...WHERE_IS_IT.messages,
    {
      id: 'a3000000-0000-4000-8000-000000000002',
      fromStaff: true,
      staff: {
        id: 'd0000000-0000-4000-8000-000000000001',
        fullName: 'Ravi Kumar',
      },
      body: 'It reaches you tomorrow.',
      createdAt: '2026-12-02T04:30:00.000Z',
    },
  ],
};

export const GENERAL: Ticket = {
  ...WHERE_IS_IT,
  id: '1c9c6a52-8e3d-4f71-a2c4-5d6e7f8a9b11',
  reference: 'S-9PLM4QRT',
  topic: 'OTHER',
  subject: 'Do you deliver to Leh?',
  order: null,
  // 30 Nov 2026, 18:00 in India.
  createdAt: '2026-11-30T12:30:00.000Z',
  lastMessageAt: '2026-11-30T12:30:00.000Z',
};

// A request as the list shows it: without its messages.
export const summaryOf = (value: Ticket) => ({
  id: value.id,
  reference: value.reference,
  topic: value.topic,
  subject: value.subject,
  status: value.status,
  customer: value.customer,
  order: value.order,
  createdAt: value.createdAt,
  lastMessageAt: value.lastMessageAt,
  answeredAt: value.answeredAt,
  resolvedAt: value.resolvedAt,
});

export const TICKETS = (query = '') => `GET /v1/staff/tickets${query}`;
export const TICKET = (value: { id: string }) =>
  `GET /v1/staff/tickets/${value.id}`;
export const TICKET_STEP = (value: { id: string }, step: string) =>
  `POST /v1/staff/tickets/${value.id}/${step}`;
// Support's count, in the menu, of requests waiting for a reply.
export const WAITING = TICKETS('?status=OPEN&limit=100');

export const ticketsOf =
  (values: Ticket[], nextAfter: string | null = null) =>
  () =>
    json(200, { tickets: values.map(summaryOf), nextAfter });
export const ticketOf =
  (value: object, status = 200) =>
  () =>
    json(status, value);

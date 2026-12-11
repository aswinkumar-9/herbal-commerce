import { z } from 'zod';
import { apiRequest } from '../api/client';
import { idInPath } from '../catalog/catalog-api';
import { ORDER_STATUSES, withParams } from '../orders/orders-api';

// The staff support API (part 18A, ADR 0054): customers' help requests from
// the website, for Admins and Super Users to read, reply to and resolve.
// Every answer is checked against these shapes.

const TICKETS = '/v1/staff/tickets';

const moment = z.iso.datetime();

export const TICKET_STATUSES = ['OPEN', 'ANSWERED', 'RESOLVED'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TICKET_TOPICS = [
  'ORDER',
  'PAYMENT',
  'PRODUCT',
  'ACCOUNT',
  'OTHER',
] as const;
export type TicketTopic = (typeof TICKET_TOPICS)[number];

const staffName = z.object({ id: z.string(), fullName: z.string() });

// A request in the list: whose turn it is, its customer, and the order it
// is about. A deleted account's requests are deleted with it, so the
// customer always has a name.
export const ticketSummarySchema = z.object({
  id: z.string(),
  reference: z.string(),
  topic: z.enum(TICKET_TOPICS),
  subject: z.string(),
  status: z.enum(TICKET_STATUSES),
  customer: z.object({
    id: z.string(),
    fullName: z.string(),
    email: z.string(),
  }),
  order: z
    .object({
      id: z.string(),
      reference: z.string(),
      status: z.enum(ORDER_STATUSES),
    })
    .nullable(),
  createdAt: moment,
  lastMessageAt: moment,
  // When staff last replied.
  answeredAt: moment.nullable(),
  resolvedAt: moment.nullable(),
});
export type TicketSummary = z.infer<typeof ticketSummarySchema>;
const ticketPageSchema = z.object({
  tickets: z.array(ticketSummarySchema),
  nextAfter: z.string().nullable(),
});
export type TicketPage = z.infer<typeof ticketPageSchema>;

// One request with its messages, the oldest first. A staff reply names who
// wrote it, or no one once they were removed; so does the resolving, and
// no one when it resolved on its own.
export const ticketSchema = ticketSummarySchema.extend({
  resolvedBy: staffName.nullable(),
  messages: z.array(
    z.object({
      id: z.string(),
      fromStaff: z.boolean(),
      staff: staffName.nullable(),
      body: z.string(),
      createdAt: moment,
    }),
  ),
});
export type Ticket = z.infer<typeof ticketSchema>;
export type TicketMessage = Ticket['messages'][number];

export interface TicketQuery {
  status?: TicketStatus | undefined;
  // A request's reference, an order's or a return's, or a part of the
  // subject or of the customer's name or email.
  q?: string | undefined;
  customer?: string | undefined;
  after?: string | undefined;
  limit?: number | undefined;
}

// One page of requests: those waiting for staff the longest waiting first,
// any other list the latest message first.
export function listTickets(query: TicketQuery, signal?: AbortSignal) {
  const path = withParams(TICKETS, {
    status: query.status,
    q: query.q,
    customer: query.customer,
    after: query.after,
    limit: query.limit,
  });
  return apiRequest(path, { schema: ticketPageSchema, signal });
}

// How many requests wait for staff: up to 100 are counted, and more says
// there are more than that.
export async function countWaiting(signal?: AbortSignal) {
  const page = await listTickets({ status: 'OPEN', limit: 100 }, signal);
  return { count: page.tickets.length, more: page.nextAfter !== null };
}

export function getTicket(id: string, signal?: AbortSignal) {
  return apiRequest(idInPath(TICKETS, id), { schema: ticketSchema, signal });
}

// A reply: the request waits for the customer, who is emailed a link to it.
export function replyToTicket(id: string, message: string) {
  return apiRequest(`${idInPath(TICKETS, id)}/messages`, {
    method: 'POST',
    body: { message },
    schema: ticketSchema,
  });
}

// Resolved: the customer may open it again by replying within 14 days.
export function resolveTicket(id: string) {
  return apiRequest(`${idInPath(TICKETS, id)}/resolve`, {
    method: 'POST',
    schema: ticketSchema,
  });
}

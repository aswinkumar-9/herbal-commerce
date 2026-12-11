// The customer's help requests, from the API (docs/api-specification.md,
// "Support requests"; part 18A, ADR 0054). The customer asks about an
// order, a payment, a product, the account or anything else; the shop
// answers on the request's page and says so by email. Text only.
import type { RouterContextProvider } from 'react-router';
import { z } from 'zod';
import { askAsCustomer } from './account.server.ts';
import { segment } from './api.server.ts';
import { UUID } from './orders.server.ts';
import {
  MESSAGES_MOST,
  MESSAGE_MOST,
  SUBJECT_MOST,
  TICKET_STATUSES,
  TICKET_TOPICS,
} from './support.ts';
import type { TicketTopic } from './support.ts';

type Context = Readonly<RouterContextProvider>;

// The API's codes for what it refuses.
export const API_TOO_MANY_OPEN = 'TOO_MANY_OPEN_TICKETS';
export const API_CLOSED = 'TICKET_CLOSED';
export const API_TOO_MANY_MESSAGES = 'TOO_MANY_MESSAGES';

const when = z.iso.datetime();
const id = z.string().regex(UUID);

const summaryFields = {
  id,
  reference: z.string().regex(/^S-[A-HJ-NP-Z2-9]{8}$/),
  topic: z.enum(TICKET_TOPICS),
  subject: z.string().min(1).max(SUBJECT_MOST),
  status: z.enum(TICKET_STATUSES),
  order: z
    .object({ id, reference: z.string().regex(/^[A-HJ-NP-Z2-9]{10}$/) })
    .nullable(),
  createdAt: when,
  lastMessageAt: when,
  resolvedAt: when.nullable(),
  // Until when a resolved request may be answered to open it again.
  replyUntil: when.nullable(),
};

export const TICKETS_PER_PAGE = 20;
export const ticketListSchema = z.object({
  tickets: z.array(z.object(summaryFields)).max(50),
  nextAfter: id.nullable(),
});
export type TicketList = z.infer<typeof ticketListSchema>;

// A request with its messages, the oldest first. Staff are never named.
export const ticketSchema = z.object({
  ...summaryFields,
  messages: z
    .array(
      z.object({
        id,
        fromStaff: z.boolean(),
        body: z.string().min(1).max(MESSAGE_MOST),
        createdAt: when,
      }),
    )
    .max(MESSAGES_MOST),
});
export type Ticket = z.infer<typeof ticketSchema>;

// The customer's requests, the latest message first, a page at a time. A
// page continues after the last request of the one before.
export async function listTickets(
  request: Request,
  context: Context,
  after: string | null,
) {
  const query = new URLSearchParams({ limit: String(TICKETS_PER_PAGE) });
  if (after !== null) {
    if (!UUID.test(after)) {
      throw new Error('A page of requests continues after a request’s own ID');
    }
    query.set('after', after);
  }
  return askAsCustomer(
    request,
    context,
    { method: 'GET', path: `me/tickets?${query.toString()}` },
    ticketListSchema,
  );
}

export async function readTicket(
  request: Request,
  context: Context,
  ticketId: string,
) {
  return askAsCustomer(
    request,
    context,
    { method: 'GET', path: `me/tickets/${segment(ticketId)}` },
    ticketSchema,
  );
}

export type Asking = {
  topic: TicketTopic;
  orderId?: string;
  subject: string;
  message: string;
};

export async function openTicket(
  request: Request,
  context: Context,
  asking: Asking,
) {
  return askAsCustomer(
    request,
    context,
    { method: 'POST', path: 'me/tickets', body: asking },
    ticketSchema,
  );
}

// The customer's reply. A resolved request opens again, within 14 days.
export async function replyToTicket(
  request: Request,
  context: Context,
  ticketId: string,
  message: string,
) {
  return askAsCustomer(
    request,
    context,
    {
      method: 'POST',
      path: `me/tickets/${segment(ticketId)}/messages`,
      body: { message },
    },
    ticketSchema,
  );
}

// A message as typed: a browser sends each line break as two characters,
// which the API would count twice.
export const typedMessage = (value: string): string =>
  value.replace(/\r\n?/g, '\n').trim();

export const isTopic = (value: string): value is TicketTopic =>
  (TICKET_TOPICS as readonly string[]).includes(value);

// Whether a resolved request may still be answered: until the API's
// replyUntil. Open or answered ones always may.
export function canReply(ticket: Ticket, now: number): boolean {
  if (ticket.status !== 'RESOLVED') {
    return true;
  }
  return ticket.replyUntil !== null && Date.parse(ticket.replyUntil) > now;
}

import { z } from 'zod';
import { TicketStatus, TicketTopic } from '../generated/prisma/enums';
import { MAX_MESSAGE_LENGTH, MAX_SUBJECT_LENGTH } from './ticket-rules';

const SUBJECT = `Say what it is about, in at most ${MAX_SUBJECT_LENGTH} characters`;
const MESSAGE = `Write the message, in at most ${MAX_MESSAGE_LENGTH} characters`;
const SEARCH = 'Search with 2 to 100 characters';

const message = z
  .string(MESSAGE)
  .trim()
  .min(1, MESSAGE)
  .max(MAX_MESSAGE_LENGTH, MESSAGE);

// A new support request (part 18A, ADR 0054): its topic, one of the
// customer's own orders if it is about one, a subject, and the first
// message.
export const openTicketSchema = z.object({
  topic: z.enum(
    TicketTopic,
    'Choose a topic: ORDER, PAYMENT, PRODUCT, ACCOUNT or OTHER',
  ),
  orderId: z.uuid('Choose one of your orders').optional(),
  subject: z
    .string(SUBJECT)
    .trim()
    .min(1, SUBJECT)
    .max(MAX_SUBJECT_LENGTH, SUBJECT),
  message,
});
export type OpenTicketInput = z.infer<typeof openTicketSchema>;

// A message added to a request, by its customer or by staff.
export const ticketMessageSchema = z.object({ message });
export type TicketMessageInput = z.infer<typeof ticketMessageSchema>;

// A page of the customer's own requests, the latest message first. Pages
// continue after the ID of the last request shown.
export const ticketListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  after: z.uuid().optional(),
});
export type TicketListQuery = z.infer<typeof ticketListQuerySchema>;

// A page of requests for staff: in one status, found by ?q= (a request's
// or an order's reference, or a part of the customer's name or email), or
// one customer's. Query values arrive as text; unknown ones are dropped.
export const staffTicketListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  after: z.uuid().optional(),
  status: z.enum(TicketStatus, 'Use OPEN, ANSWERED or RESOLVED').optional(),
  q: z.string().trim().min(2, SEARCH).max(100, SEARCH).optional(),
  customer: z.uuid().optional(),
});
export type StaffTicketListQuery = z.infer<typeof staffTicketListQuerySchema>;

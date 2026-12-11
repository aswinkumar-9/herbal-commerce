import { indiaDayName } from '../customers/customer-display';
import type {
  TicketMessage,
  TicketQuery,
  TicketStatus,
  TicketTopic,
} from './tickets-api';

// How the Support pages word things (part 18A, ADR 0054).

export const STATUS_NAMES: Record<TicketStatus, string> = {
  OPEN: 'Waiting for us',
  ANSWERED: 'Answered',
  RESOLVED: 'Resolved',
};

export const STATUS_STYLES: Record<TicketStatus, string> = {
  OPEN: 'bg-warning-soft text-warning',
  ANSWERED: 'bg-primary-soft text-primary-strong',
  RESOLVED: 'bg-surface-muted text-ink-muted',
};

export const TOPIC_NAMES: Record<TicketTopic, string> = {
  ORDER: 'An order',
  PAYMENT: 'A payment or refund',
  PRODUCT: 'A product',
  ACCOUNT: 'Their account',
  OTHER: 'Something else',
};

export type TicketFilterName = 'waiting' | 'answered' | 'resolved' | 'all';

export interface TicketFilter {
  name: TicketFilterName;
  label: string;
  query: Omit<TicketQuery, 'q' | 'after'>;
  summary: string;
  empty: { title: string; text: string };
}

// What waits for staff: the list they see first, the longest waiting
// first, as it should be answered in turn.
const WAITING: TicketFilter = {
  name: 'waiting',
  label: 'Waiting for us',
  query: { status: 'OPEN' },
  summary:
    'Requests waiting for a reply, the longest waiting first. A customer’s reply brings a request back here.',
  empty: {
    title: 'Nothing waits for a reply',
    text: 'Every request has been answered. New ones appear here by themselves.',
  },
};

export const TICKET_FILTERS: readonly TicketFilter[] = [
  WAITING,
  {
    name: 'answered',
    label: 'Answered',
    query: { status: 'ANSWERED' },
    summary:
      'Requests waiting for the customer, the latest message first. One the customer leaves for 7 days resolves on its own.',
    empty: {
      title: 'No answered requests',
      text: 'Requests appear here once staff reply.',
    },
  },
  {
    name: 'resolved',
    label: 'Resolved',
    query: { status: 'RESOLVED' },
    summary:
      'Resolved requests, the latest message first. The customer may open one again by replying within 14 days.',
    empty: {
      title: 'No resolved requests',
      text: 'Requests appear here once resolved.',
    },
  },
  {
    name: 'all',
    label: 'All',
    query: {},
    summary: 'Every request, the latest message first.',
    empty: {
      title: 'No requests yet',
      text: 'Customers ask for help from their account or an order’s page on the website.',
    },
  },
];

export function ticketFilter(name: string | null): TicketFilter {
  return TICKET_FILTERS.find((filter) => filter.name === name) ?? WAITING;
}

// What the search box sends: 2 to 100 characters, spaces at the ends
// dropped. Anything shorter searches for nothing.
export const SEARCH_MAX = 100;

export function ticketSearch(typed: string): string | undefined {
  const tidy = typed.trim();
  return tidy.length >= 2 && tidy.length <= SEARCH_MAX ? tidy : undefined;
}

// A reply as the API counts it: a line break is one character, and the
// spaces at the ends are dropped.
export const REPLY_MAX = 2000;
export const REPLY_RULE = 'Write the reply, in at most 2000 characters';
// Messages in one request, the customer's first included.
export const MESSAGES_MAX = 50;

export function replyText(typed: string): string | undefined {
  const tidy = typed.replace(/\r\n?/g, '\n').trim();
  return tidy.length > 0 && tidy.length <= REPLY_MAX ? tidy : undefined;
}

// Who wrote a message, as staff see it.
export function authorName(message: TicketMessage, customer: string): string {
  if (!message.fromStaff) {
    return customer;
  }
  return message.staff ? message.staff.fullName : 'A removed staff member';
}

const DAY_MS = 86_400_000;

// An answered request the customer leaves resolves on its own, 7 days after
// the last reply.
export function resolvesOnItsOwn(answeredAt: string): string {
  return indiaDayName(
    new Date(Date.parse(answeredAt) + 7 * DAY_MS).toISOString(),
  );
}

// Until when the customer may open a resolved request again by replying.
export function reopenableUntil(resolvedAt: string): string {
  return indiaDayName(
    new Date(Date.parse(resolvedAt) + 14 * DAY_MS).toISOString(),
  );
}

// What the help request pages share with the browser (part 18A, ADR
// 0054): the topics, where a request stands, and the API's limits.
export const TICKET_TOPICS = [
  'ORDER',
  'PAYMENT',
  'PRODUCT',
  'ACCOUNT',
  'OTHER',
] as const;
export type TicketTopic = (typeof TICKET_TOPICS)[number];

export const TICKET_STATUSES = ['OPEN', 'ANSWERED', 'RESOLVED'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

// As the API counts them, after trimming.
export const SUBJECT_MOST = 120;
export const MESSAGE_MOST = 2000;
// Messages in one request, the first included.
export const MESSAGES_MOST = 50;

// Where a request stands, on a chip: gold while it waits for the shop,
// green once answered, quiet once resolved.
const CHIP = 'caption-3 rounded-full px-3 py-1';
export const STATUS_CHIP: Record<TicketStatus, string> = {
  OPEN: `${CHIP} bg-gold text-on-gold`,
  ANSWERED: `${CHIP} bg-primary-soft text-primary`,
  RESOLVED: `${CHIP} bg-surface-muted text-ink-muted`,
};

// The box for a message: as tall as a few lines, its corners less round.
export const MESSAGE_BOX =
  'body-3 w-full rounded-3xl border border-line-strong bg-surface px-4 py-3 text-ink placeholder:text-ink-muted aria-invalid:border-danger';

import { randomBytes } from 'node:crypto';
import { REFERENCE_ALPHABET } from '../orders/order-rules';

// Support requests (part 18A, ADR 0054), by the owner's choices on
// 2026-12-11: text only, staff resolve them, and the customer may reply
// within 14 days to open one again. One waiting on the customer for 7 days
// is resolved on its own.
export const MAX_SUBJECT_LENGTH = 120;
export const MAX_MESSAGE_LENGTH = 2000;
export const MAX_OPEN_TICKETS = 5;
export const MAX_MESSAGES = 50;
export const RESOLVE_AFTER_DAYS = 7;
export const REOPEN_WITHIN_DAYS = 14;

export const TICKET_NOT_FOUND = 'Support request not found';
export const ORDER_NOT_YOURS = 'Choose one of your orders';
export const TOO_MANY_OPEN = `You have ${MAX_OPEN_TICKETS} open requests. Wait for one to be resolved first.`;
export const TOO_MANY_MESSAGES = `This request has ${MAX_MESSAGES} messages. Start a new one.`;
export const CLOSED = `This request was resolved more than ${REOPEN_WITHIN_DAYS} days ago. Start a new one.`;
export const ALREADY_RESOLVED =
  'This request is resolved. The customer opens it again by replying.';

const DAY_MS = 24 * 60 * 60 * 1000;
const TICKET_REFERENCE_LENGTH = 8;

// A new reference, such as "S-7KQ2M9XD": random, from the letters and
// digits of order references, and marked S so it is never taken for one.
export function newTicketReference(
  random: (size: number) => Buffer = randomBytes,
): string {
  const characters = [...random(TICKET_REFERENCE_LENGTH)].map(
    (byte) => REFERENCE_ALPHABET[byte % REFERENCE_ALPHABET.length],
  );
  return `S-${characters.join('')}`;
}

// A reference as newTicketReference makes it, in any case: what staff find
// a request by when a customer quotes it.
export const TICKET_REFERENCE = new RegExp(
  `^S-[${REFERENCE_ALPHABET}]{${TICKET_REFERENCE_LENGTH}}$`,
);

// Until when the customer may reply to a resolved request; none while it
// is not resolved.
export function replyUntil(resolvedAt: Date | null): Date | null {
  return resolvedAt
    ? new Date(resolvedAt.getTime() + REOPEN_WITHIN_DAYS * DAY_MS)
    : null;
}

// Answered before this, and not replied to since, it is resolved on its
// own.
export function answeredBefore(now: Date): Date {
  return new Date(now.getTime() - RESOLVE_AFTER_DAYS * DAY_MS);
}

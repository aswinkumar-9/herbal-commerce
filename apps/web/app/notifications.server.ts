// The customer's notifications, from the API (docs/api-specification.md,
// "Notifications"; part 18B, ADR 0055): each step of their orders and
// returns that was emailed to them, and each reply of the shop to their
// help requests, saying which are new since they last looked.
import type { RouterContextProvider } from 'react-router';
import { z } from 'zod';
import { askAsCustomer } from './account.server.ts';
import { apiSend } from './api.server.ts';
import { NOTIFICATIONS_SHOWN, NOTIFICATION_KINDS } from './notifications.ts';
import { UUID } from './orders.server.ts';
import { sessionOf } from './session.server.ts';
import { SUBJECT_MOST } from './support.ts';

type Context = Readonly<RouterContextProvider>;

const when = z.iso.datetime();
const id = z.string().regex(UUID);
const ORDER_REFERENCE = /^[A-HJ-NP-Z2-9]{10}$/;

export const notificationListSchema = z.object({
  notifications: z
    .array(
      z.object({
        id,
        kind: z.enum(NOTIFICATION_KINDS),
        at: when,
        unread: z.boolean(),
        order: z
          .object({ id, reference: z.string().regex(ORDER_REFERENCE) })
          .nullable(),
        orderReturn: z
          .object({
            id,
            reference: z.string().regex(/^[A-HJ-NP-Z2-9]{10}-R(?:[1-9]|10)$/),
          })
          .nullable(),
        refund: z
          .object({ amountRupees: z.number().int().nonnegative() })
          .nullable(),
        ticket: z
          .object({
            id,
            reference: z.string().regex(/^S-[A-HJ-NP-Z2-9]{8}$/),
            subject: z.string().min(1).max(SUBJECT_MOST),
          })
          .nullable(),
      }),
    )
    .max(50),
  unread: z.number().int().nonnegative(),
  seenAt: when.nullable(),
});
export type NotificationList = z.infer<typeof notificationListSchema>;

const unreadSchema = z.object({ unread: z.number().int().nonnegative() });

// The latest notifications, the newest first.
export async function listNotifications(request: Request, context: Context) {
  return askAsCustomer(
    request,
    context,
    { method: 'GET', path: `me/notifications?limit=${NOTIFICATIONS_SHOWN}` },
    notificationListSchema,
  );
}

// Seen up to the newest one shown, so one that came since stays new.
export async function markSeen(
  request: Request,
  context: Context,
  upTo: string,
) {
  return askAsCustomer(
    request,
    context,
    { method: 'POST', path: 'me/notifications/seen', body: { upTo } },
    unreadSchema,
  );
}

// How many are new, for the bell on every page. Never turns a page away:
// nothing for a visitor, or when the API can't say.
export async function unreadCount(
  request: Request,
  context: Context,
): Promise<number | null> {
  const session = sessionOf(context).current;
  if (!session) {
    return null;
  }
  const answer = await apiSend(
    request,
    {
      method: 'GET',
      path: 'me/notifications/unread',
      accessToken: session.accessToken,
    },
    unreadSchema,
  );
  return answer.ok ? answer.data.unread : null;
}

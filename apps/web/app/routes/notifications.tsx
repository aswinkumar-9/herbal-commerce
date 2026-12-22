import { useEffect, useRef } from 'react';
import { Link, useFetcher } from 'react-router';
import type { ShouldRevalidateFunctionArgs } from 'react-router';
import { z } from 'zod';
import { dataOrUnavailable } from '../account.server.ts';
import { getConfig } from '../config.server.ts';
import { EmptyState } from '../components/EmptyState.tsx';
import { listNotifications, markSeen } from '../notifications.server.ts';
import type { NotificationList } from '../notifications.server.ts';
import { RETURN_KINDS } from '../notifications.ts';
import { whenInIndia } from '../orders.server.ts';
import { pageTitle } from '../page-title.ts';
import { rupees } from '../price.ts';
import { pageMeta } from '../seo.ts';
import { text } from '../text/en.ts';
import type { Route } from './+types/notifications';

// The customer's notifications, the newest first (part 18B, ADR 0055):
// what each one says, when, and the way to the order, return or help
// request it is about. Those new since the customer last looked are marked
// so; opening the page marks them seen, which empties the bell. Only for a
// signed-in customer; anyone else signs in first.
const words = text.notifications;
const PATH = '/notifications';

export async function loader({ request, context }: Route.LoaderArgs) {
  const page = dataOrUnavailable(await listNotifications(request, context));
  return {
    notifications: page.notifications.map(shown),
    origin: getConfig().origin,
  };
}

type Listed = NotificationList['notifications'][number];

function shown(notification: Listed) {
  return {
    id: notification.id,
    at: notification.at,
    when: whenInIndia(notification.at),
    unread: notification.unread,
    says: saying(notification),
    // A reply's request, by its subject.
    about: notification.ticket?.subject ?? null,
    to: placeOf(notification),
  };
}

type Shown = ReturnType<typeof shown>;

function saying(notification: Listed): string {
  const { kind, order, orderReturn, refund, ticket } = notification;
  if (ticket) {
    return words.kinds.TICKET_REPLIED(ticket.reference);
  }
  const reference = order?.reference ?? '';
  if (kind === 'REFUND_PROCESSED' && refund) {
    return words.refunded(rupees(refund.amountRupees), reference);
  }
  if (RETURN_KINDS.has(kind)) {
    return words.kinds[kind](orderReturn?.reference ?? reference);
  }
  return words.kinds[kind](reference);
}

// Where it leads: the request, or the order, at its returns or refunds
// for those.
function placeOf({ kind, order, ticket }: Listed): string {
  if (ticket) {
    return `/support/${ticket.id}`;
  }
  if (!order) {
    return '/orders';
  }
  const page = `/orders/${order.id}`;
  if (RETURN_KINDS.has(kind)) {
    return `${page}#returns-heading`;
  }
  return kind === 'REFUND_PROCESSED' ? `${page}#refunds-heading` : page;
}

// Marked seen up to the newest one shown, only ever a time.
export async function action({ request, context }: Route.ActionArgs) {
  const upTo = (await request.formData()).get('upTo');
  if (typeof upTo !== 'string' || !z.iso.datetime().safeParse(upTo).success) {
    return { unread: null };
  }
  const answer = await markSeen(request, context, upTo);
  return { unread: answer.ok ? answer.data.unread : null };
}

// Marking them seen updates the bell, never this list: what was new stays
// marked until the customer comes back.
export function shouldRevalidate({
  formAction,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
  return formAction === PATH ? false : defaultShouldRevalidate;
}

export const meta: Route.MetaFunction = ({ loaderData }) =>
  loaderData
    ? pageMeta({
        title: pageTitle(words.title),
        description: words.description,
        origin: loaderData.origin,
        path: PATH,
        noindex: true,
      })
    : [];

export default function Notifications({ loaderData }: Route.ComponentProps) {
  const { notifications } = loaderData;
  useMarkedSeen(notifications[0]);
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-6 pt-32 pb-24">
      <header className="flex flex-col items-start gap-4">
        <h1 className="heading-4 text-balance text-ink md:heading-3">
          {words.title}
        </h1>
        {notifications.length > 0 ? (
          <p className="body-6 text-pretty text-ink-muted">{words.intro}</p>
        ) : null}
      </header>
      {notifications.length === 0 ? (
        <EmptyState title={words.empty} hint={words.emptyHint} />
      ) : (
        <ul className="flex flex-col gap-4">
          {notifications.map((notification) => (
            <li key={notification.id}>
              <NotificationCard notification={notification} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Once on the page, the new ones are seen: up to the newest shown, once.
// The newest is new if any is, as they come the newest first.
function useMarkedSeen(newest: Shown | undefined) {
  const { submit } = useFetcher();
  const sent = useRef<string | null>(null);
  const upTo = newest?.unread ? newest.at : null;
  useEffect(() => {
    if (upTo === null || sent.current === upTo) {
      return;
    }
    sent.current = upTo;
    void submit({ upTo }, { method: 'post', action: PATH });
  }, [upTo, submit]);
}

// One notification: its link covers the card, so the whole card follows
// it. A new one says so, on a gold chip read out after what it says.
function NotificationCard({ notification }: { notification: Shown }) {
  return (
    <article className="relative flex flex-col gap-3 rounded-3xl bg-surface p-6 transition-transform duration-500 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus hover:-translate-y-0.5 active:scale-98 motion-reduce:hover:translate-y-0">
      <h2 className="title-3 min-w-0 text-pretty break-words text-ink">
        <Link
          prefetch="intent"
          to={notification.to}
          className="after:absolute after:inset-0 after:rounded-3xl focus-visible:outline-none"
        >
          {notification.says}
        </Link>
      </h2>
      {notification.about ? (
        <p className="body-6 min-w-0 break-words text-ink-muted">
          {notification.about}
        </p>
      ) : null}
      <p className="caption-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-ink-muted">
        <time dateTime={notification.at}>{notification.when}</time>
        {notification.unread ? (
          <span className="caption-3 rounded-full bg-gold px-3 py-1 text-on-gold">
            {words.new}
          </span>
        ) : null}
      </p>
    </article>
  );
}

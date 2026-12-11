import { Link } from 'react-router';
import { dataOrUnavailable } from '../account.server.ts';
import { getConfig } from '../config.server.ts';
import { EmptyState } from '../components/EmptyState.tsx';
import { GOLD_PILL, OUTLINE_PILL } from '../components/pills.ts';
import { UUID, dateInIndia } from '../orders.server.ts';
import { pageTitle } from '../page-title.ts';
import { pageMeta } from '../seo.ts';
import { listTickets } from '../support.server.ts';
import type { TicketList } from '../support.server.ts';
import { STATUS_CHIP } from '../support.ts';
import { text } from '../text/en.ts';
import type { Route } from './+types/support';

// The customer's help requests, the latest message first (part 18A, ADR
// 0054): each one's subject, where it stands and when it last moved, the
// way to its own page. Twenty at a time; later ones open as a page of
// their own. Only for a signed-in customer; anyone else signs in first.
const words = text.support;

export async function loader({ request, context }: Route.LoaderArgs) {
  // Only a request's ID continues the list; anything else starts it.
  const asked = new URL(request.url).searchParams.get('after');
  const after = asked !== null && UUID.test(asked) ? asked : null;
  const page = dataOrUnavailable(await listTickets(request, context, after));
  return {
    tickets: page.tickets.map(shown),
    nextAfter: page.nextAfter,
    after,
    origin: getConfig().origin,
  };
}

function shown(ticket: TicketList['tickets'][number]) {
  return {
    id: ticket.id,
    reference: ticket.reference,
    subject: ticket.subject,
    status: ticket.status,
    lastMessageAt: ticket.lastMessageAt,
    lastMessageOn: dateInIndia(ticket.lastMessageAt),
    order: ticket.order?.reference ?? null,
  };
}

type Shown = ReturnType<typeof shown>;

export const meta: Route.MetaFunction = ({ loaderData }) =>
  loaderData
    ? pageMeta({
        title: pageTitle(words.title),
        description: words.description,
        origin: loaderData.origin,
        path: loaderData.after
          ? `/support?after=${loaderData.after}`
          : '/support',
        noindex: true,
      })
    : [];

export default function Support({ loaderData }: Route.ComponentProps) {
  const { tickets, nextAfter, after } = loaderData;
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-6 pt-32 pb-24">
      <header className="flex flex-col items-start gap-4">
        <h1 className="heading-4 text-balance text-ink md:heading-3">
          {words.title}
        </h1>
        {tickets.length > 0 ? (
          <>
            <p className="body-6 text-pretty text-ink-muted">{words.intro}</p>
            <Link prefetch="intent" to="/support/new" className={GOLD_PILL}>
              {words.ask}
            </Link>
          </>
        ) : null}
      </header>
      {tickets.length === 0 ? (
        after === null ? (
          <EmptyState title={words.empty} hint={words.emptyHint}>
            <Link prefetch="intent" to="/support/new" className={GOLD_PILL}>
              {words.ask}
            </Link>
          </EmptyState>
        ) : (
          <EmptyState title={words.noMore} />
        )
      ) : (
        <ul className="flex flex-col gap-4">
          {tickets.map((ticket) => (
            <li key={ticket.id}>
              <TicketCard ticket={ticket} />
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-4">
        {nextAfter ? (
          <Link
            prefetch="intent"
            to={`/support?after=${nextAfter}`}
            className={OUTLINE_PILL}
          >
            {words.more}
          </Link>
        ) : null}
        {after ? (
          <Link prefetch="intent" to="/support" className={OUTLINE_PILL}>
            {words.start}
          </Link>
        ) : null}
      </div>
    </div>
  );
}

// One request: its link covers the card, so the whole card follows it. The
// link says which request it is to a screen reader, after its subject.
function TicketCard({ ticket }: { ticket: Shown }) {
  return (
    <article className="relative flex flex-col gap-3 rounded-3xl bg-surface p-6 transition-transform duration-500 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus hover:-translate-y-0.5 active:scale-98 motion-reduce:hover:translate-y-0">
      <h2 className="title-3 min-w-0 break-words text-ink">
        <Link
          prefetch="intent"
          to={`/support/${ticket.id}`}
          className="after:absolute after:inset-0 after:rounded-3xl focus-visible:outline-none"
        >
          {ticket.subject}
          <span className="sr-only">{words.which(ticket.reference)}</span>
        </Link>
      </h2>
      <p className="caption-2 flex flex-wrap gap-x-4 text-ink-muted">
        <span>{words.reference(ticket.reference)}</span>
        {ticket.order ? (
          <span>{text.support.request.orderLink(ticket.order)}</span>
        ) : null}
        <time dateTime={ticket.lastMessageAt}>
          {words.lastMessage(ticket.lastMessageOn)}
        </time>
      </p>
      <div>
        <span className={STATUS_CHIP[ticket.status]}>
          {words.status[ticket.status]}
        </span>
      </div>
    </article>
  );
}

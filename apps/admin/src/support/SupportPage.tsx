import { ChevronRight, LifeBuoy, Search } from 'lucide-react';
import { motion } from 'motion/react';
import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { problemMessage } from '../api/problems';
import { EmptyList, ListLoading, LoadFailed } from '../catalog/list-states';
import { Button } from '../components/Button';
import { STAGGER, transition } from '../motion';
import { countName } from '../orders/order-display';
import { usePageTitle } from '../page-title';
import { momentName } from '../stock/stock-display';
import {
  SEARCH_MAX,
  STATUS_NAMES,
  STATUS_STYLES,
  TICKET_FILTERS,
  TOPIC_NAMES,
  ticketFilter,
  ticketSearch,
} from './ticket-display';
import type { TicketFilter } from './ticket-display';
import type { TicketStatus, TicketSummary } from './tickets-api';
import { useTicketPages, useWaitingCount } from './tickets-queries';

const TAG =
  'shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold shadow-chip inset-shadow-clay';

// Where a request stands, in its colour. The word says it too, for those
// who cannot tell the colours apart.
export function TicketTag({ status }: { status: TicketStatus }) {
  return (
    <span className={`${TAG} ${STATUS_STYLES[status]}`}>
      {STATUS_NAMES[status]}
    </span>
  );
}

// Beside Support in the menu: how many requests wait for a reply, looked
// at again every minute. Nothing when there are none, or when the count
// can't be read: the Support page says why.
export function WaitingCount() {
  const waiting = useWaitingCount();
  if (!waiting.data || waiting.data.count === 0) {
    return null;
  }
  // Read out as "Support: 2 waiting".
  return (
    <span className="relative ml-auto rounded-full bg-warning-soft px-2 py-0.5 text-[0.6875rem] font-semibold text-warning tabular-nums shadow-chip inset-shadow-clay">
      <span className="sr-only">:</span> {countName(waiting.data)}{' '}
      <span className="sr-only">waiting</span>
    </span>
  );
}

// Customers' help requests from the website (part 18A, ADR 0054), for
// Admins and Super Users. It opens on the work: requests waiting for a
// reply, the longest waiting first. The search and the chips live in the
// address, so the list comes back as it was. It looks for new requests
// every minute.
export function SupportPage() {
  usePageTitle('Support');
  const [params, setParams] = useSearchParams();
  const filter = ticketFilter(params.get('show'));
  const searched = ticketSearch(params.get('q') ?? '');
  const tickets = useTicketPages({ ...filter.query, q: searched });
  const list = tickets.data?.pages.flatMap((page) => page.tickets) ?? [];
  const [text, setText] = useState(searched ?? '');
  const [tooShort, setTooShort] = useState(false);

  function update(change: (next: URLSearchParams) => void) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        change(next);
        return next;
      },
      { replace: true },
    );
  }

  function show(chosen: TicketFilter) {
    update((next) => {
      if (chosen === TICKET_FILTERS[0]) {
        next.delete('show');
      } else {
        next.set('show', chosen.name);
      }
    });
  }

  function find(event: FormEvent) {
    event.preventDefault();
    const q = ticketSearch(text);
    setTooShort(!q && text.trim() !== '');
    update((next) => {
      if (q) {
        next.set('q', q);
      } else {
        next.delete('q');
      }
    });
  }

  // Emptying the box shows every request again.
  function typed(value: string) {
    setText(value);
    setTooShort(false);
    if (!value.trim() && searched) {
      update((next) => next.delete('q'));
    }
  }

  function clearSearch() {
    setText('');
    setTooShort(false);
    update((next) => next.delete('q'));
  }

  return (
    <section className="max-w-4xl">
      <header>
        <h1 className="text-2xl font-semibold">Support</h1>
        <p className="mt-1 text-ink-muted">
          Customers’ help requests from the website. Reply here: the customer is
          emailed a link to read it.
        </p>
      </header>

      <div className="mt-6 grid items-end gap-4 lg:grid-cols-[1fr_auto]">
        <TicketSearch
          text={text}
          tooShort={tooShort}
          onText={typed}
          onFind={find}
        />
        <fieldset className="min-w-0">
          <legend className="text-sm font-medium">Show</legend>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {TICKET_FILTERS.map((chip) => {
              const pressed = chip === filter;
              return (
                <button
                  key={chip.name}
                  type="button"
                  aria-pressed={pressed}
                  onClick={() => show(chip)}
                  className={`relative h-11 rounded-full px-4 text-sm font-medium transition-[color,background-color,box-shadow] duration-150 ${
                    pressed
                      ? 'text-primary-strong'
                      : 'border border-line bg-surface text-ink-muted shadow-clay-sm inset-shadow-clay hover:bg-surface-muted hover:text-ink'
                  }`}
                >
                  {pressed ? (
                    <motion.span
                      layoutId="ticket-filter"
                      transition={transition}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-full border border-primary/50 bg-primary-soft inset-shadow-pressed"
                    />
                  ) : null}
                  <span className="relative">{chip.label}</span>
                </button>
              );
            })}
          </div>
        </fieldset>
      </div>

      <p className="mt-4 text-sm text-ink-muted">
        {searched
          ? `Requests matching “${searched}”. ${filter.summary}`
          : filter.summary}
      </p>

      {tickets.isPending ? (
        <ListLoading label="Loading the requests…" />
      ) : tickets.isError && !tickets.data ? (
        <LoadFailed
          title="The requests could not be loaded"
          message={problemMessage(tickets.error)}
          retrying={tickets.isFetching}
          onRetry={() => void tickets.refetch()}
        />
      ) : list.length === 0 ? (
        searched ? (
          <EmptyList
            icon={Search}
            title="No request matches"
            action={<Button onClick={clearSearch}>Clear the search</Button>}
          >
            Try a request’s or an order’s reference, a part of the subject, or
            the customer’s name or email.
          </EmptyList>
        ) : (
          <EmptyList icon={LifeBuoy} title={filter.empty.title} action={null}>
            {filter.empty.text}
          </EmptyList>
        )
      ) : (
        <>
          <ul
            aria-label="Requests"
            className={`mt-6 divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-clay inset-shadow-clay transition-opacity duration-150 ${
              tickets.isPlaceholderData ? 'opacity-60' : ''
            }`}
          >
            {list.map((one, index) => (
              <motion.li
                key={one.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{
                  opacity: 1,
                  y: 0,
                  transition: {
                    ...transition,
                    delay: Math.min(index, 10) * STAGGER,
                  },
                }}
              >
                <TicketRow ticket={one} listSearch={params.toString()} />
              </motion.li>
            ))}
          </ul>
          {tickets.hasNextPage ? (
            <div className="mt-4 flex flex-col items-center gap-2">
              {tickets.isFetchNextPageError ? (
                <p role="alert" className="text-sm text-danger">
                  More requests could not be loaded.{' '}
                  {problemMessage(tickets.error)}
                </p>
              ) : null}
              <Button
                onClick={() => void tickets.fetchNextPage()}
                busy={tickets.isFetchingNextPage}
                busyLabel="Loading…"
              >
                Show more
              </Button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

// The search box. It searches when staff press Enter or Find.
function TicketSearch({
  text,
  tooShort,
  onText,
  onFind,
}: {
  text: string;
  tooShort: boolean;
  onText: (text: string) => void;
  onFind: (event: FormEvent) => void;
}) {
  const id = useId();
  return (
    <search>
      <form noValidate onSubmit={onFind}>
        <label htmlFor={id} className="text-sm font-medium">
          Find a request
        </label>
        <div className="mt-1.5 flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted"
            />
            <input
              id={id}
              type="search"
              value={text}
              onChange={(event) => onText(event.target.value)}
              maxLength={SEARCH_MAX}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={tooShort || undefined}
              aria-describedby={`${id}-hint`}
              className="h-11 w-full rounded-control border border-line-strong bg-surface pr-3 pl-9 text-ink inset-shadow-well transition-colors duration-150 outline-none focus:border-primary focus:ring-3 focus:ring-primary/15"
            />
          </div>
          <Button type="submit">Find</Button>
        </div>
        <p
          id={`${id}-hint`}
          className={`mt-1.5 text-xs ${tooShort ? 'text-danger' : 'text-ink-muted'}`}
        >
          {tooShort
            ? 'Type at least 2 characters.'
            : 'A request’s or an order’s reference, a part of the subject, or the customer’s name or email.'}
        </p>
      </form>
    </search>
  );
}

// One request: its subject and where it stands, its customer, reference
// and order, and when it last moved. The whole row opens it, keeping the
// list's search for the way back.
function TicketRow({
  ticket,
  listSearch,
}: {
  ticket: TicketSummary;
  listSearch: string;
}) {
  return (
    <div className="relative flex items-start gap-4 px-4 py-3 transition-colors duration-150 hover:bg-surface-muted/40">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Link
            to={`/support/${ticket.id}`}
            state={{ listSearch }}
            className="min-w-0 font-medium break-words after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-primary focus-visible:after:ring-inset"
          >
            {ticket.subject}
          </Link>
          <TicketTag status={ticket.status} />
        </p>
        <p className="mt-1 truncate text-sm">
          {ticket.customer.fullName} · {TOPIC_NAMES[ticket.topic]}
          {ticket.order ? (
            <>
              {' '}
              · Order{' '}
              <span className="font-mono">{ticket.order.reference}</span>
            </>
          ) : null}
        </p>
        <p className="mt-0.5 text-sm text-ink-muted">
          <span className="font-mono">{ticket.reference}</span> ·{' '}
          {ticket.status === 'OPEN' ? 'Waiting since' : 'Last message'}{' '}
          {momentName(ticket.lastMessageAt)}
        </p>
      </div>
      <ChevronRight
        aria-hidden="true"
        className="mt-0.5 size-4 shrink-0 text-ink-muted"
      />
    </div>
  );
}

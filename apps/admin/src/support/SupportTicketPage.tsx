import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CircleCheck, History, SearchX, Send } from 'lucide-react';
import { useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { ApiError } from '../api/api-error';
import { fieldProblems, problemMessage } from '../api/problems';
import { useSession } from '../auth/session-context';
import { EmptyList, ListLoading, LoadFailed } from '../catalog/list-states';
import { Button, buttonClass } from '../components/Button';
import { TextAreaField } from '../components/Field';
import { useToasts } from '../components/toast-context';
import { useListSearch } from '../list-search';
import { Problem } from '../orders/OrderDialogs';
import { StatusTag } from '../orders/OrderTags';
import { usePageTitle } from '../page-title';
import { momentName } from '../stock/stock-display';
import { TicketTag } from './SupportPage';
import {
  MESSAGES_MAX,
  REPLY_MAX,
  REPLY_RULE,
  TOPIC_NAMES,
  authorName,
  reopenableUntil,
  replyText,
  resolvesOnItsOwn,
} from './ticket-display';
import { replyToTicket, resolveTicket } from './tickets-api';
import type { Ticket } from './tickets-api';
import { ticketChanged, ticketMovedOn, useTicket } from './tickets-queries';

// One help request (part 18A, ADR 0054): /support/:id, for Admins and
// Super Users. The messages either way, the oldest first; a reply, which
// the customer is emailed a link to; and resolving it once done. The ID
// comes from the address bar, so one that is not an ID is never sent
// (tickets-api.ts).
export function SupportTicketPage() {
  const { id = '' } = useParams();
  return <TicketView key={id} id={id} />;
}

function TicketView({ id }: { id: string }) {
  const found = useTicket(id);
  const listSearch = useListSearch();
  const back = { pathname: '/support', search: listSearch };
  usePageTitle(found.data ? found.data.reference : 'Support request');
  const missing = found.error instanceof ApiError && found.error.status === 404;

  return (
    <section className="max-w-5xl">
      <Link
        to={back}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted hover:text-ink"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Support
      </Link>
      {found.isPending ? (
        <>
          <h1 className="mt-3 text-2xl font-semibold">Support request</h1>
          <ListLoading label="Loading the request…" />
        </>
      ) : missing ? (
        <>
          <h1 className="mt-3 text-2xl font-semibold">No such request</h1>
          <EmptyList
            icon={SearchX}
            title="There is no such request"
            action={
              <Link to={back} className={buttonClass()}>
                Back to Support
              </Link>
            }
          >
            The address is not quite right, or the customer deleted their
            account, which deletes their requests.
          </EmptyList>
        </>
      ) : found.isError ? (
        <>
          <h1 className="mt-3 text-2xl font-semibold">Support request</h1>
          <LoadFailed
            title="The request could not be loaded"
            message={problemMessage(found.error)}
            retrying={found.isFetching}
            onRetry={() => void found.refetch()}
          />
        </>
      ) : (
        <TicketDetails ticket={found.data} />
      )}
    </section>
  );
}

function TicketDetails({ ticket }: { ticket: Ticket }) {
  const { state } = useSession();
  const superUser =
    state.status === 'signed-in' && state.staff.role === 'SUPER_USER';
  const queryClient = useQueryClient();
  const toasts = useToasts();
  const [problem, setProblem] = useState<string | null>(null);
  const resolve = useMutation({
    mutationFn: () => resolveTicket(ticket.id),
    onSuccess: (saved) => {
      ticketChanged(queryClient, saved);
      setProblem(null);
      toasts.show(`Request ${saved.reference} resolved`);
    },
    onError: (failed) => {
      setProblem(problemMessage(failed));
      if (failed instanceof ApiError && failed.status === 404) {
        ticketMovedOn(queryClient, ticket.id);
      }
    },
  });

  return (
    <>
      <header className="mt-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="min-w-0 text-2xl font-semibold break-words">
            {ticket.subject}
          </h1>
          <TicketTag status={ticket.status} />
          <div className="ml-auto flex flex-wrap gap-2">
            {superUser ? (
              // Who replied and resolved, in the audit log.
              <Link
                to={`/audit-log?target=${ticket.id}`}
                state={{ label: ticket.reference }}
                className={buttonClass('ghost', 'sm')}
              >
                <History aria-hidden="true" className="size-4" />
                History
              </Link>
            ) : null}
            {ticket.status === 'RESOLVED' ? null : (
              <Button
                size="sm"
                icon={CircleCheck}
                busy={resolve.isPending}
                busyLabel="Resolving…"
                onClick={() => resolve.mutate()}
              >
                Mark resolved
              </Button>
            )}
          </div>
        </div>
        <p className="mt-1 text-ink-muted">
          <span className="font-mono">{ticket.reference}</span> · Asked{' '}
          {momentName(ticket.createdAt)}
        </p>
      </header>

      {problem ? (
        <div className="mt-4">
          <Problem>{problem}</Problem>
        </div>
      ) : null}

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-6">
          <Messages ticket={ticket} />
          <Standing ticket={ticket} />
          {ticket.status === 'RESOLVED' ? null : ticket.messages.length >=
            MESSAGES_MAX ? (
            <p className="rounded-card border border-line bg-surface p-5 text-sm text-ink-muted shadow-clay inset-shadow-clay">
              This request has {MESSAGES_MAX} messages, the most one may have.
              Mark it resolved; the customer can send a new one.
            </p>
          ) : (
            <ReplyForm ticket={ticket} />
          )}
        </div>
        <div className="space-y-6">
          <Card title="Customer">
            <p className="mt-2 text-sm">
              <Link
                to={`/customers/${ticket.customer.id}`}
                className="font-medium text-primary hover:underline"
              >
                {ticket.customer.fullName}
              </Link>
            </p>
            <p className="mt-0.5 text-sm break-all">
              <a
                href={`mailto:${ticket.customer.email}`}
                className="text-primary hover:underline"
              >
                {ticket.customer.email}
              </a>
            </p>
          </Card>
          <Card title="About">
            <p className="mt-2 text-sm">{TOPIC_NAMES[ticket.topic]}</p>
            {ticket.order ? (
              <p className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                <Link
                  to={`/orders/${ticket.order.id}`}
                  className="font-mono font-medium text-primary hover:underline"
                >
                  {ticket.order.reference}
                </Link>
                <StatusTag status={ticket.order.status} />
              </p>
            ) : (
              <p className="mt-1 text-sm text-ink-muted">No order chosen.</p>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section
      aria-label={title}
      className="rounded-card border border-line bg-surface p-5 shadow-clay inset-shadow-clay"
    >
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

// The messages, the oldest first: the customer's, and staff replies naming
// who wrote them. The customer never sees staff names.
function Messages({ ticket }: { ticket: Ticket }) {
  return (
    <section aria-labelledby="messages-title">
      <h2 id="messages-title" className="font-semibold">
        Messages
      </h2>
      <ol className="mt-3 space-y-3">
        {ticket.messages.map((message) => (
          <li
            key={message.id}
            className={`rounded-card border p-4 shadow-clay-sm inset-shadow-clay ${
              message.fromStaff
                ? 'border-primary/30 bg-primary-soft/40 sm:ml-12'
                : 'border-line bg-surface sm:mr-12'
            }`}
          >
            <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
              <span className="font-semibold">
                {authorName(message, ticket.customer.fullName)}
              </span>
              <span className="text-ink-muted">
                {message.fromStaff ? 'Staff' : 'Customer'} ·{' '}
                <time dateTime={message.createdAt}>
                  {momentName(message.createdAt)}
                </time>
              </span>
            </p>
            <p className="mt-2 text-sm whitespace-pre-line break-words">
              {message.body}
            </p>
          </li>
        ))}
      </ol>
    </section>
  );
}

// Whose turn it is, in a sentence.
function Standing({ ticket }: { ticket: Ticket }) {
  let said: string;
  if (ticket.status === 'OPEN') {
    said = 'Waiting for a reply from us.';
  } else if (ticket.status === 'ANSWERED') {
    said = ticket.answeredAt
      ? `Waiting for the customer. If they don’t reply, it resolves on its own on ${resolvesOnItsOwn(ticket.answeredAt)}.`
      : 'Waiting for the customer.';
  } else {
    const by = ticket.resolvedBy
      ? `Resolved by ${ticket.resolvedBy.fullName}`
      : 'Resolved';
    said = ticket.resolvedAt
      ? `${by} ${momentName(ticket.resolvedAt)}. The customer can open it again by replying until ${reopenableUntil(ticket.resolvedAt)}.`
      : `${by}.`;
  }
  return <p className="text-sm text-ink-muted">{said}</p>;
}

// A reply. Sent, the request waits for the customer, who is emailed a link
// to it; the text itself is never emailed.
function ReplyForm({ ticket }: { ticket: Ticket }) {
  const queryClient = useQueryClient();
  const toasts = useToasts();
  const [reply, setReply] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement | null>(null);
  const send = useMutation({
    mutationFn: (tidy: string) => replyToTicket(ticket.id, tidy),
    onSuccess: (saved) => {
      ticketChanged(queryClient, saved);
      setReply('');
      toasts.show('Reply sent. The customer is emailed a link to it.');
    },
    onError: (failed) => {
      const said = fieldProblems(failed).message;
      setError(said);
      setProblem(said ? null : problemMessage(failed));
      if (said) {
        box.current?.focus();
      }
      if (failed instanceof ApiError && failed.status === 409) {
        ticketMovedOn(queryClient, ticket.id);
      }
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (send.isPending) {
      return;
    }
    const tidy = replyText(reply);
    setProblem(null);
    if (!tidy) {
      setError(REPLY_RULE);
      box.current?.focus();
      return;
    }
    setError(undefined);
    send.mutate(tidy);
  }

  return (
    <form
      noValidate
      onSubmit={submit}
      aria-label="Reply"
      className="space-y-4 rounded-card border border-line bg-surface p-5 shadow-clay inset-shadow-clay"
    >
      {problem ? <Problem>{problem}</Problem> : null}
      <TextAreaField
        ref={box}
        label="Your reply"
        rows={5}
        value={reply}
        onChange={(event) => {
          setReply(event.target.value);
          setError(undefined);
          setProblem(null);
        }}
        maxLength={REPLY_MAX}
        hint="The customer reads it on the website, without your name. Never ask for a card number or a password."
        error={error}
      />
      <div className="flex justify-end">
        <Button
          type="submit"
          variant="primary"
          icon={Send}
          busy={send.isPending}
          busyLabel="Sending…"
        >
          Send reply
        </Button>
      </div>
    </form>
  );
}

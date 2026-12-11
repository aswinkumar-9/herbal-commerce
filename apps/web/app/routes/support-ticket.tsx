import { useEffect, useRef } from 'react';
import { Form, Link, data, redirect, useNavigation } from 'react-router';
import { dataOrUnavailable } from '../account.server.ts';
import type { ApiAnswer } from '../api.server.ts';
import { BusyButton } from '../components/BusyButton.tsx';
import { Problem } from '../components/FormField.tsx';
import {
  FormAlert,
  TEXT_LINK,
  useAfterSending,
} from '../components/FormPage.tsx';
import { GOLD_PILL, OUTLINE_PILL } from '../components/pills.ts';
import { getConfig } from '../config.server.ts';
import { given, tooMany } from '../form-checks.server.ts';
import { UUID, whenInIndia } from '../orders.server.ts';
import { pageTitle } from '../page-title.ts';
import { pageMeta } from '../seo.ts';
import {
  API_CLOSED,
  API_TOO_MANY_MESSAGES,
  canReply,
  readTicket,
  replyToTicket,
  typedMessage,
} from '../support.server.ts';
import {
  MESSAGES_MOST,
  MESSAGE_BOX,
  MESSAGE_MOST,
  STATUS_CHIP,
} from '../support.ts';
import { text } from '../text/en.ts';
import type { Route } from './+types/support-ticket';

// One help request (part 18A, ADR 0054): what was asked, the messages
// either way, the oldest first, and where it stands. The customer replies
// below while it is open or answered, and for 14 days once resolved,
// which opens it again. The shop's replies name no one. The shop's emails
// link here.
const words = text.support.request;
const said = words.problems;

const FIELDS = ['message'] as const;
type Problems = { message?: string; form?: string };
type Outcome = { typed: string; problems: Problems };

type Done = keyof typeof words.done;
const isDone = (value: string | null): value is Done =>
  value !== null && Object.hasOwn(words.done, value);

export async function loader({ request, context, params }: Route.LoaderArgs) {
  // An address no request could have is not asked of the API.
  if (!UUID.test(params.id)) {
    throw data(null, { status: 404 });
  }
  const found = await readTicket(request, context, params.id);
  if (!found.ok && found.status === 404) {
    throw data(null, { status: 404 });
  }
  const ticket = dataOrUnavailable(found);
  const asked = new URL(request.url).searchParams.get('done');
  const open = canReply(ticket, Date.now());
  const full = ticket.messages.length >= MESSAGES_MOST;
  return {
    id: ticket.id,
    reference: ticket.reference,
    subject: ticket.subject,
    topic: text.support.topics[ticket.topic].label,
    status: ticket.status,
    order: ticket.order,
    standing:
      ticket.status !== 'RESOLVED'
        ? words.standing[ticket.status]
        : open && ticket.replyUntil
          ? words.standing.RESOLVED(whenInIndia(ticket.replyUntil))
          : words.standing.CLOSED,
    messages: ticket.messages.map((message) => ({
      id: message.id,
      fromStaff: message.fromStaff,
      body: message.body,
      at: message.createdAt,
      when: whenInIndia(message.createdAt),
    })),
    // The reply box, or why there is none.
    reply: !open ? ('closed' as const) : full ? ('full' as const) : null,
    done: isDone(asked) ? asked : null,
    origin: getConfig().origin,
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  if (!UUID.test(params.id)) {
    throw data(null, { status: 404 });
  }
  const form = await request.formData();
  const typed = given(form, 'message');
  const message = typedMessage(typed);
  if (message === '') {
    return refuse(typed, { message: said.message }, 400);
  }
  if (message.length > MESSAGE_MOST) {
    return refuse(typed, { message: said.messageLong }, 400);
  }
  const answer = await replyToTicket(request, context, params.id, message);
  if (answer.ok) {
    throw redirect(`/support/${params.id}?done=sent`);
  }
  if (answer.status === 404) {
    throw data(null, { status: 404 });
  }
  const { problems, status } = notSent(answer);
  return refuse(typed, problems, status);
}

function refuse(typed: string, problems: Problems, status: number) {
  return data<Outcome>({ typed, problems }, { status });
}

type Refusal = Extract<ApiAnswer<unknown>, { ok: false }>;

// Why the API did not take the reply, in the shop's words.
function notSent(answer: Refusal): { problems: Problems; status: number } {
  switch (answer.status) {
    case 400:
      return { problems: { message: said.messageLong }, status: 400 };
    case 409:
      return {
        problems: {
          form:
            answer.code === API_CLOSED
              ? said.closed
              : answer.code === API_TOO_MANY_MESSAGES
                ? said.tooMany
                : said.resting,
        },
        status: 409,
      };
    case 429:
      return { problems: { form: tooMany(answer.retryAfter) }, status: 429 };
    default:
      return { problems: { form: said.resting }, status: 503 };
  }
}

export const meta: Route.MetaFunction = ({ loaderData }) =>
  loaderData
    ? pageMeta({
        title: pageTitle(text.support.reference(loaderData.reference)),
        description: words.description,
        origin: loaderData.origin,
        path: `/support/${loaderData.id}`,
        noindex: true,
      })
    : [];

export default function SupportTicket({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  const {
    reference,
    subject,
    topic,
    status,
    order,
    standing,
    messages,
    reply,
    done,
  } = loaderData;
  const outcome: Outcome | undefined = actionData;
  const problems = outcome?.problems ?? {};
  const { alert } = useAfterSending(outcome, FIELDS);
  const navigation = useNavigation();
  const sending =
    navigation.state !== 'idle' && navigation.formMethod === 'POST';

  // Just sent: the keyboard starts at what happened.
  const notice = useRef<HTMLOutputElement>(null);
  useEffect(() => {
    notice.current?.focus();
  }, [done, messages.length]);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-6 pt-32 pb-24">
      <p className="body-6">
        <Link prefetch="intent" to="/support" className={TEXT_LINK}>
          {words.back}
        </Link>
      </p>
      <header className="flex flex-col items-start gap-3">
        <h1 className="heading-4 text-balance break-words text-ink md:heading-3">
          {subject}
        </h1>
        <p className="caption-2 flex flex-wrap gap-x-4 text-ink-muted">
          <span>{text.support.reference(reference)}</span>
          <span>{topic}</span>
          {order ? (
            <span>
              {words.about}{' '}
              <Link
                prefetch="intent"
                to={`/orders/${order.id}`}
                className={TEXT_LINK}
              >
                {words.orderLink(order.reference)}
              </Link>
            </span>
          ) : null}
        </p>
        <span className={STATUS_CHIP[status]}>
          {text.support.status[status]}
        </span>
      </header>

      {done ? (
        <output
          ref={notice}
          tabIndex={-1}
          className="body-4 block rounded-3xl bg-surface p-6 text-ink outline-none"
        >
          {words.done[done]}
        </output>
      ) : null}

      <p className="body-6 text-pretty text-ink-muted">{standing}</p>

      <section
        aria-labelledby="messages-heading"
        className="flex flex-col gap-4"
      >
        <h2 id="messages-heading" className="sr-only">
          {words.messages}
        </h2>
        <ol className="flex flex-col gap-4">
          {messages.map((message) => (
            <li
              key={message.id}
              className={`flex flex-col gap-2 rounded-3xl p-6 ${
                message.fromStaff
                  ? 'bg-surface sm:mr-12'
                  : 'border border-line-strong sm:ml-12'
              }`}
            >
              <p className="caption-2 flex flex-wrap gap-x-4 text-ink-muted">
                <span className="title-4 text-ink">
                  {message.fromStaff ? words.shop : words.you}
                </span>
                <time dateTime={message.at}>{message.when}</time>
              </p>
              <p className="body-3 whitespace-pre-line break-words text-pretty text-ink">
                {message.body}
              </p>
            </li>
          ))}
        </ol>
      </section>

      {problems.form ? (
        <FormAlert alertRef={alert}>
          <p className="body-4 text-ink">{problems.form}</p>
        </FormAlert>
      ) : null}

      {reply === null ? (
        // A new box once a reply is in, so it starts empty.
        <Form
          key={messages.length}
          method="post"
          noValidate
          className="flex flex-col gap-4"
        >
          <div className="flex flex-col gap-2">
            <label htmlFor="message" className="title-1 text-ink">
              {words.reply}
            </label>
            <textarea
              id="message"
              name="message"
              rows={5}
              maxLength={MESSAGE_MOST}
              required
              defaultValue={outcome?.typed}
              aria-invalid={problems.message ? true : undefined}
              aria-describedby={
                problems.message
                  ? 'message-hint message-problem'
                  : 'message-hint'
              }
              className={MESSAGE_BOX}
            />
            <p id="message-hint" className="caption-2 px-4 text-ink-muted">
              {words.replyHint}
            </p>
            <Problem id="message-problem" message={problems.message} />
          </div>
          <BusyButton
            busy={sending}
            label={words.send}
            busyLabel={words.sending}
            className={`${GOLD_PILL} self-start`}
          />
        </Form>
      ) : (
        <div className="flex flex-col items-start gap-4 rounded-3xl bg-surface p-6">
          {reply === 'full' ? (
            <p className="body-6 text-pretty text-ink-muted">{said.tooMany}</p>
          ) : null}
          <Link
            prefetch="intent"
            to={order ? `/support/new?order=${order.id}` : '/support/new'}
            className={OUTLINE_PILL}
          >
            {words.askAgain}
          </Link>
        </div>
      )}
    </div>
  );
}

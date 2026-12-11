import { useId } from 'react';
import { Form, Link, data, redirect, useNavigation } from 'react-router';
import { dataOrUnavailable } from '../account.server.ts';
import type { ApiAnswer } from '../api.server.ts';
import { BusyButton } from '../components/BusyButton.tsx';
import { FIELD, Problem, TextField } from '../components/FormField.tsx';
import {
  FormAlert,
  TEXT_LINK,
  useAfterSending,
} from '../components/FormPage.tsx';
import { GOLD_PILL } from '../components/pills.ts';
import { getConfig } from '../config.server.ts';
import { given, tooMany } from '../form-checks.server.ts';
import { UUID, dateInIndia, listOrders, readOrder } from '../orders.server.ts';
import { pageTitle } from '../page-title.ts';
import { pageMeta } from '../seo.ts';
import {
  API_TOO_MANY_OPEN,
  isTopic,
  openTicket,
  typedMessage,
} from '../support.server.ts';
import type { Asking } from '../support.server.ts';
import {
  MESSAGE_BOX,
  MESSAGE_MOST,
  SUBJECT_MOST,
  TICKET_TOPICS,
} from '../support.ts';
import type { TicketTopic } from '../support.ts';
import { text } from '../text/en.ts';
import type { Route } from './+types/support-new';

// Asking for help (part 18A, ADR 0054): what it is about, which order if
// one, a subject and the message. Sent, the customer is on the request's
// own page, which says so. Opened from an order's page, that order is
// chosen already. Works without the page's script.
const words = text.support.new;
const said = words.problems;

// The fields, in the order the keyboard goes to the first to fix.
const FIELDS = ['topic', 'order', 'subject', 'message'] as const;
type Problems = Partial<Record<(typeof FIELDS)[number] | 'form', string>>;
type Typed = { topic: string; order: string; subject: string; message: string };
type Outcome = { typed: Typed; problems: Problems };

export async function loader({ request, context }: Route.LoaderArgs) {
  const asked = new URL(request.url).searchParams.get('order');
  const chosen = asked !== null && UUID.test(asked) ? asked : null;
  const page = dataOrUnavailable(await listOrders(request, context, null));
  const orders = page.orders.map((order) => ({
    id: order.id,
    label: words.orderOption(order.reference, dateInIndia(order.createdAt)),
  }));
  // An order from its own page, older than those listed, is added.
  if (chosen && !orders.some((order) => order.id === chosen)) {
    const found = await readOrder(request, context, chosen);
    if (found.ok) {
      orders.unshift({
        id: found.data.id,
        label: words.orderOption(
          found.data.reference,
          dateInIndia(found.data.createdAt),
        ),
      });
    }
  }
  return {
    orders,
    chosen: chosen && orders.some((order) => order.id === chosen) ? chosen : '',
    origin: getConfig().origin,
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const form = await request.formData();
  const typed: Typed = {
    topic: given(form, 'topic'),
    order: given(form, 'order'),
    subject: given(form, 'subject'),
    message: given(form, 'message'),
  };
  const problems: Problems = {};
  if (!isTopic(typed.topic)) {
    problems.topic = said.topic;
  }
  if (typed.order !== '' && !UUID.test(typed.order)) {
    problems.order = said.order;
  }
  const subject = typed.subject.trim();
  if (subject === '') {
    problems.subject = said.subject;
  } else if (subject.length > SUBJECT_MOST) {
    problems.subject = said.subjectLong;
  }
  const message = typedMessage(typed.message);
  if (message === '') {
    problems.message = said.message;
  } else if (message.length > MESSAGE_MOST) {
    problems.message = said.messageLong;
  }
  if (Object.keys(problems).length > 0 || !isTopic(typed.topic)) {
    return refuse(typed, problems, 400);
  }

  const asking: Asking = { topic: typed.topic, subject, message };
  if (typed.order !== '') {
    asking.orderId = typed.order;
  }
  const answer = await openTicket(request, context, asking);
  if (answer.ok) {
    throw redirect(`/support/${answer.data.id}?done=opened`);
  }
  const { problems: refused, status } = notOpened(answer);
  return refuse(typed, refused, status);
}

function refuse(typed: Typed, problems: Problems, status: number) {
  return data<Outcome>({ typed, problems }, { status });
}

type Refusal = Extract<ApiAnswer<unknown>, { ok: false }>;

// Why the API did not open the request, in the shop's words.
function notOpened(answer: Refusal): { problems: Problems; status: number } {
  if (answer.status === 400) {
    const fields = answer.fields;
    const problems: Problems = {};
    if (fields['topic']) problems.topic = said.topic;
    if (fields['orderId']) problems.order = said.order;
    if (fields['subject']) problems.subject = said.subjectLong;
    if (fields['message']) problems.message = said.messageLong;
    return Object.keys(problems).length > 0
      ? { problems, status: 400 }
      : { problems: { form: said.resting }, status: 400 };
  }
  if (answer.status === 409 && answer.code === API_TOO_MANY_OPEN) {
    return { problems: { form: said.tooMany }, status: 409 };
  }
  if (answer.status === 429) {
    return { problems: { form: tooMany(answer.retryAfter) }, status: 429 };
  }
  return { problems: { form: said.resting }, status: 503 };
}

export const meta: Route.MetaFunction = ({ loaderData }) =>
  loaderData
    ? pageMeta({
        title: pageTitle(words.title),
        description: words.description,
        origin: loaderData.origin,
        path: '/support/new',
        noindex: true,
      })
    : [];

export default function SupportNew({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  const { orders, chosen } = loaderData;
  const outcome: Outcome | undefined = actionData;
  const problems = outcome?.problems ?? {};
  const typed = outcome?.typed;
  const { alert } = useAfterSending(outcome, FIELDS);
  const navigation = useNavigation();
  const sending =
    navigation.state !== 'idle' && navigation.formMethod === 'POST';
  // From an order's page, it is about that order.
  const topic = typed?.topic ?? (chosen ? 'ORDER' : '');

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-6 pt-32 pb-24">
      <p className="body-6">
        <Link prefetch="intent" to="/support" className={TEXT_LINK}>
          {words.back}
        </Link>
      </p>
      <header className="flex flex-col gap-3">
        <h1 className="heading-4 text-balance text-ink md:heading-3">
          {words.title}
        </h1>
        <p className="body-3 text-pretty text-ink-muted">{words.intro}</p>
      </header>

      {problems.form ? (
        <FormAlert alertRef={alert}>
          <p className="body-4 text-ink">{problems.form}</p>
        </FormAlert>
      ) : null}

      <Form method="post" noValidate className="flex flex-col gap-8">
        <fieldset
          id="topic"
          tabIndex={-1}
          aria-describedby={problems.topic ? 'topic-problem' : undefined}
          className="min-w-0 outline-none"
        >
          <legend className="title-1 text-ink">{words.topic}</legend>
          <ul className="mt-4 flex flex-col gap-3">
            {TICKET_TOPICS.map((each) => (
              <TopicChoice key={each} topic={each} chosen={topic === each} />
            ))}
          </ul>
          <div className="mt-2">
            <Said id="topic-problem" message={problems.topic} />
          </div>
        </fieldset>

        {orders.length > 0 ? (
          <div className="flex flex-col gap-2">
            <label htmlFor="order" className="caption-1 text-ink-muted">
              {words.order}
            </label>
            <select
              id="order"
              name="order"
              defaultValue={typed?.order ?? chosen}
              aria-invalid={problems.order ? true : undefined}
              aria-describedby={
                problems.order ? 'order-hint order-problem' : 'order-hint'
              }
              className={FIELD}
            >
              <option value="">{words.orderNone}</option>
              {orders.map((order) => (
                <option key={order.id} value={order.id}>
                  {order.label}
                </option>
              ))}
            </select>
            <p id="order-hint" className="caption-2 px-4 text-ink-muted">
              {words.orderHint}
            </p>
            <Problem id="order-problem" message={problems.order} />
          </div>
        ) : null}

        <TextField
          name="subject"
          label={words.subject}
          hint={words.subjectHint}
          problem={problems.subject}
          defaultValue={typed?.subject}
          maxLength={SUBJECT_MOST}
          autoComplete="off"
          required
        />

        <div className="flex flex-col gap-2">
          <label htmlFor="message" className="caption-1 text-ink-muted">
            {words.message}
          </label>
          <textarea
            id="message"
            name="message"
            rows={6}
            maxLength={MESSAGE_MOST}
            required
            defaultValue={typed?.message}
            aria-invalid={problems.message ? true : undefined}
            aria-describedby={
              problems.message ? 'message-hint message-problem' : 'message-hint'
            }
            className={MESSAGE_BOX}
          />
          <p id="message-hint" className="caption-2 px-4 text-ink-muted">
            {words.messageHint}
          </p>
          <Problem id="message-problem" message={problems.message} />
        </div>

        <BusyButton
          busy={sending}
          label={words.submit}
          busyLabel={words.submitting}
          className={`${GOLD_PILL} self-start`}
        />
      </Form>
    </div>
  );
}

// One topic, chosen with its whole card, read out by its name; the rest
// is its description.
function TopicChoice({
  topic,
  chosen,
}: {
  topic: TicketTopic;
  chosen: boolean;
}) {
  const id = useId();
  const choice = text.support.topics[topic];
  return (
    <li className="flex">
      <label className="flex w-full cursor-pointer items-start gap-3 rounded-3xl bg-surface p-6 ring-2 ring-transparent transition-colors duration-300 ease-settle hover:ring-line-strong has-checked:ring-primary has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus">
        <input
          type="radio"
          name="topic"
          value={topic}
          defaultChecked={chosen}
          required
          aria-labelledby={`${id}-label`}
          aria-describedby={`${id}-hint`}
          className="mt-1 size-5 shrink-0 accent-primary"
        />
        <span className="flex min-w-0 flex-col gap-1">
          <span id={`${id}-label`} className="title-3 text-ink">
            {choice.label}
          </span>
          <span id={`${id}-hint`} className="body-6 text-ink-muted">
            {choice.hint}
          </span>
        </span>
      </label>
    </li>
  );
}

function Said({ id, message }: { id: string; message?: string | undefined }) {
  return message ? (
    <p id={id} className="caption-2 text-danger">
      {message}
    </p>
  ) : null;
}

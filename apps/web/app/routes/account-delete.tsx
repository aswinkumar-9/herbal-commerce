import type { Ref } from 'react';
import { Form, Link, data, redirect } from 'react-router';
import { z } from 'zod';
import {
  askAsCustomer,
  dataOrUnavailable,
  meSchema,
} from '../account.server.ts';
import { getConfig } from '../config.server.ts';
import { PasswordField } from '../components/FormField.tsx';
import {
  FormAlert,
  FormPage,
  SendButton,
  TEXT_LINK,
  useAfterSending,
} from '../components/FormPage.tsx';
import { DANGER_PILL } from '../components/pills.ts';
import { given, tooMany } from '../form-checks.server.ts';
import { pageTitle } from '../page-title.ts';
import { pageMeta } from '../seo.ts';
import { sessionOf } from '../session.server.ts';
import { text } from '../text/en.ts';
import type { Route } from './+types/account-delete';

// Deleting one's own account (part 17B, ADR 0053): the password as proof.
// The API erases the person and keeps the orders for the tax records, and
// refuses while something is still on its way, naming it. Once deleted,
// the session ends here too, and the sign in page says so.
const words = text.deleteAccount;
const FIELDS = ['password'] as const;
const SECRETS = ['password'] as const;

export async function loader({ request, context }: Route.LoaderArgs) {
  // The address, for the password manager to know whose password it is.
  const { email } = dataOrUnavailable(
    await askAsCustomer(
      request,
      context,
      { method: 'GET', path: 'me' },
      meSchema,
    ),
  );
  return { email, origin: getConfig().origin };
}

export type DeleteAccountProblems = { password?: string; form?: string };

// What keeps the account, by the references the customer sees.
export type StillOpen = {
  orders: string[];
  returns: string[];
  refunds: string[];
};

const references = z.array(z.string().max(20)).max(100);
const stillOpenSchema = z.object({
  open: z.object({
    orders: references,
    returns: references,
    refunds: references,
  }),
});

export async function action({ request, context }: Route.ActionArgs) {
  const form = await request.formData();
  const password = given(form, 'password');
  if (!password) {
    return refuse({ password: words.problems.passwordMissing }, 400);
  }
  if (password.length > 128) {
    return refuse({ password: text.forms.passwordLong }, 400);
  }

  const answer = await askAsCustomer(
    request,
    context,
    { method: 'DELETE', path: 'me', body: { password } },
    z.unknown(),
  );
  if (answer.ok) {
    // The API has ended every session; this one ends here too.
    sessionOf(context).signOut();
    throw redirect('/sign-in?ended=deleted');
  }
  if (answer.status === 429) {
    return refuse({ form: tooMany(answer.retryAfter) }, 429);
  }
  if (answer.status === 400) {
    return refuse({ password: words.problems.passwordWrong }, 400);
  }
  if (answer.status === 409) {
    const said = stillOpenSchema.safeParse(answer.body);
    if (said.success) {
      return data({ problems: {}, open: said.data.open }, { status: 409 });
    }
  }
  return refuse({ form: words.problems.resting }, 503);
}

// The form again, saying what to fix; never a password.
function refuse(problems: DeleteAccountProblems, status: number) {
  return data({ problems, open: null }, { status });
}

export const meta: Route.MetaFunction = ({ loaderData }) =>
  loaderData
    ? pageMeta({
        title: pageTitle(words.title),
        description: words.description,
        origin: loaderData.origin,
        path: '/account/delete',
        noindex: true,
      })
    : [];

export default function DeleteAccount({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  const problems: DeleteAccountProblems = actionData?.problems ?? {};
  const open = actionData?.open ?? null;
  const { alert } = useAfterSending(actionData, FIELDS, SECRETS);
  return (
    <FormPage title={words.title} intro={words.intro}>
      {open ? (
        <StillOpenAlert open={open} alertRef={alert} />
      ) : problems.form ? (
        <FormAlert alertRef={alert}>
          <p className="body-4 text-ink">{problems.form}</p>
        </FormAlert>
      ) : null}

      <section aria-labelledby="erased-title" className="flex flex-col gap-3">
        <h2 id="erased-title" className="title-3 text-ink">
          {words.erased.title}
        </h2>
        <ul className="body-6 flex list-disc flex-col gap-1 pl-5 text-ink-muted">
          {words.erased.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="kept-title" className="flex flex-col gap-3">
        <h2 id="kept-title" className="title-3 text-ink">
          {words.kept.title}
        </h2>
        <p className="body-6 text-pretty text-ink-muted">{words.kept.text}</p>
        <p className="body-6 text-pretty text-ink-muted">{words.again}</p>
      </section>

      <Form method="post" replace className="flex flex-col gap-6">
        {/* Whose password it is, for the password manager; never shown. */}
        <input
          type="email"
          name="username"
          autoComplete="username"
          value={loaderData.email}
          readOnly
          hidden
        />
        <PasswordField
          name="password"
          label={words.password}
          autoComplete="current-password"
          required
          maxLength={128}
          showLabel={text.forms.showPassword}
          problem={problems.password}
        />
        <SendButton
          label={words.submit}
          sendingLabel={words.submitting}
          pill={DANGER_PILL}
        />
      </Form>

      <p className="body-6">
        <Link prefetch="intent" to="/account" className={TEXT_LINK}>
          {words.back}
        </Link>
      </p>
    </FormPage>
  );
}

// Nothing was deleted: what is still on its way, and where to follow it.
function StillOpenAlert({
  open,
  alertRef,
}: {
  open: StillOpen;
  alertRef: Ref<HTMLDivElement>;
}) {
  const groups = [
    [words.open.orders, open.orders],
    [words.open.returns, open.returns],
    [words.open.refunds, open.refunds],
  ] as const;
  return (
    <FormAlert alertRef={alertRef}>
      <h2 className="title-3 text-ink">{words.open.title}</h2>
      <p className="body-6 text-pretty text-ink">{words.open.intro}</p>
      <ul className="body-6 flex flex-col gap-1 text-ink">
        {groups.map(([label, shown]) =>
          shown.length > 0 ? (
            <li key={label}>
              <span className="body-5">{label}:</span> {shown.join(', ')}
            </li>
          ) : null,
        )}
      </ul>
      <p className="body-6">
        <Link prefetch="intent" to="/orders" className={TEXT_LINK}>
          {words.open.see}
        </Link>
      </p>
    </FormAlert>
  );
}

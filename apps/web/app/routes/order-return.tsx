import { useEffect, useId, useRef, useState } from 'react';
import { Form, Link, data, redirect, useNavigation } from 'react-router';
import type {
  RouterContextProvider,
  ShouldRevalidateFunctionArgs,
} from 'react-router';
import { dataOrUnavailable } from '../account.server.ts';
import type { ApiAnswer } from '../api.server.ts';
import { BusyButton } from '../components/BusyButton.tsx';
import { FIELD } from '../components/FormField.tsx';
import {
  FormAlert,
  TEXT_LINK,
  useAfterSending,
} from '../components/FormPage.tsx';
import { GOLD_PILL } from '../components/pills.ts';
import { getConfig } from '../config.server.ts';
import { given, tooMany } from '../form-checks.server.ts';
import { UUID, readOrder, whenInIndia } from '../orders.server.ts';
import { MOST_PACKS } from '../packs.ts';
import { pageTitle } from '../page-title.ts';
import {
  API_PHOTO_NOT_FOUND,
  API_TOO_MANY_WAITING,
  askReturn,
  closedBy,
  linesLeft,
  photoRefused,
  photoTypeOf,
  returnForms,
  returnsClosed,
  sendReturnPhoto,
} from '../returns.server.ts';
import type { LineLeft, ReturnsClosed } from '../returns.server.ts';
import {
  NOTE_MOST,
  PHOTOS_MOST,
  PHOTO_TYPES,
  RETURN_REASONS,
  isPhotoLabel,
  photoName,
  photosProblem,
} from '../returns.ts';
import type { PhotoType, ReturnReason } from '../returns.ts';
import { pageMeta } from '../seo.ts';
import { freshenSession, requireCustomer } from '../session.server.ts';
import { text } from '../text/en.ts';
import type { Route } from './+types/order-return';

// Asking to send packs of a delivered order back (part 16A, ADR 0050):
// which packs, why, what is wrong, and 1 to 3 photos of it, within 7 days
// of delivery. One form, which works without the page's script too: the
// website server sends each photo to the API, then the return naming
// them, and the customer is back on the order's page, which shows it.
// With the script, the photos are checked and shown as they are picked.
// A photo the API took stays added if something else needs fixing.
const words = text.returnPage;

type Context = Readonly<RouterContextProvider>;

// The fields, in the order the keyboard goes to the first to fix.
const FIELDS = ['packs', 'reason', 'note', 'photos'] as const;
type Problems = Partial<Record<(typeof FIELDS)[number] | 'form', string>>;
// A line's packs are sent as "packs:<SKU>", a photo the API took already
// as "<its ID>|<its file name>".
const PACKS = 'packs:';
const KEPT = 'kept';
// What the API calls after the form has arrived may take: three photos,
// each waiting its turn, then the return.
const STILL_NEEDS_MS = 3 * 60_000;

type Kept = { id: string; name: string };
type Typed = {
  packs: { sku: string; packs: number }[];
  reason: string;
  note: string;
};
type Outcome = {
  typed: Typed;
  kept: Kept[];
  problems: Problems;
  // Why the order's packs can no longer be asked back, found on sending.
  closed: ReturnsClosed | null;
  // This form's photos reached the API, and are now among those kept.
  sent: boolean;
};
const NOTHING_TYPED: Typed = { packs: [], reason: '', note: '' };

export async function loader({ request, context, params }: Route.LoaderArgs) {
  // An address no order could have is not asked of the API.
  if (!UUID.test(params.id)) {
    throw data(null, { status: 404 });
  }
  const found = await readOrder(request, context, params.id);
  if (!found.ok && found.status === 404) {
    throw data(null, { status: 404 });
  }
  const order = dataOrUnavailable(found);
  return {
    id: order.id,
    reference: order.reference,
    until: order.returnUntil === null ? null : whenInIndia(order.returnUntil),
    closed: returnsClosed(order),
    lines: linesLeft(order).filter((line) => line.left > 0),
    origin: getConfig().origin,
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  if (!UUID.test(params.id)) {
    throw data(null, { status: 404 });
  }
  // Signed in before the photos are read, and only a few forms at once.
  requireCustomer(request, context);
  if (!returnForms.take()) {
    return refuse({ problems: { form: words.problems.busy } }, 503);
  }
  try {
    return await sendReturn(request, context, params.id);
  } finally {
    returnForms.give();
  }
}

async function sendReturn(request: Request, context: Context, id: string) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch (error) {
    if (request.signal.aborted) {
      throw error;
    }
    return refuse({ problems: { form: words.problems.unreadable } }, 400);
  }
  // The photos may have been a while arriving.
  await freshenSession(request, context, STILL_NEEDS_MS);

  const { typed, asked, kept, photos, problems } = readForm(form);
  if (!asked) {
    return refuse({ typed, kept, problems }, 400);
  }

  // What each photo is by its first bytes, whatever its device called it:
  // none is sent unless all are photos.
  const sending: { photo: File; type: PhotoType }[] = [];
  for (const [index, photo] of photos.entries()) {
    const type = await photoTypeOf(photo);
    if (!type) {
      const name = photoName(photo.name, kept.length + index + 1);
      return refuse(
        { typed, kept, problems: { photos: said.photoType(name) } },
        400,
      );
    }
    sending.push({ photo, type });
  }

  let sent = false;
  for (const { photo, type } of sending) {
    const name = photoName(photo.name, kept.length + 1);
    const answer = await sendReturnPhoto(request, context, id, photo, type);
    if (answer.ok) {
      kept.push({ id: answer.data.id, name });
      sent = true;
      continue;
    }
    if (answer.status === 404) {
      throw data(null, { status: 404 });
    }
    const { status, ...refused } = photoNotTaken(answer, name);
    return refuse({ typed, kept, sent, ...refused }, status);
  }

  const answer = await askReturn(request, context, id, {
    ...asked,
    photoIds: kept.map((photo) => photo.id),
  });
  if (answer.ok) {
    throw redirect(`/orders/${id}?done=returned`);
  }
  if (answer.status === 404) {
    throw data(null, { status: 404 });
  }
  const { status, ...refused } = notAsked(answer);
  return refuse({ typed, kept, sent, ...refused }, status);
}

// The form again, saying what to fix, with what was chosen and typed.
function refuse(outcome: Partial<Outcome>, status: number) {
  return data<Outcome>(
    {
      typed: NOTHING_TYPED,
      kept: [],
      problems: {},
      closed: null,
      sent: false,
      ...outcome,
    },
    { status },
  );
}

type Refusal = Extract<ApiAnswer<unknown>, { ok: false }>;
type Refused = Pick<Outcome, 'problems' | 'closed'> & {
  kept?: Kept[];
  status: number;
};
const said = words.problems;

// Why the API took no photo, in the shop's words, naming the photo.
function photoNotTaken(answer: Refusal, name: string): Refused {
  const fix = (photos: string, status: number): Refused => ({
    problems: { photos },
    closed: null,
    status,
  });
  switch (answer.status) {
    case 400: {
      const why = photoRefused(answer.fields['image']);
      const message = {
        type: said.photoType,
        unreadable: said.photoUnreadable,
        huge: said.photoHuge,
        other: said.photoRefused,
      }[why];
      return fix(message(name), 400);
    }
    case 413:
      return fix(said.photoLarge(name), 413);
    case 415:
      return fix(said.photoType(name), 415);
    case 409:
      return closedOr(
        answer,
        answer.message === API_TOO_MANY_WAITING ? said.waiting : said.changed,
      );
    default:
      return sendLater(answer);
  }
}

// Why the API did not take the return.
function notAsked(answer: Refusal): Refused {
  switch (answer.status) {
    case 400:
      // A photo kept for more than an hour has gone: added again, all.
      return answer.fields['photoIds'] === API_PHOTO_NOT_FOUND
        ? {
            problems: { photos: said.photosGone },
            closed: null,
            kept: [],
            status: 400,
          }
        : { problems: { form: said.changed }, closed: null, status: 400 };
    case 409:
      // Fewer packs left than chosen: another return was sent meanwhile.
      return closedOr(answer, said.changed);
    default:
      return sendLater(answer);
  }
}

function closedOr(answer: Refusal, otherwise: string): Refused {
  const closed = closedBy(answer.message);
  return closed
    ? { problems: {}, closed, status: 409 }
    : { problems: { form: otherwise }, closed: null, status: 409 };
}

function sendLater(answer: Refusal): Refused {
  if (answer.status === 429) {
    return {
      problems: { form: tooMany(answer.retryAfter) },
      closed: null,
      status: 429,
    };
  }
  return {
    problems: {
      form: answer.code === 'SERVER_BUSY' ? said.busy : said.resting,
    },
    closed: null,
    status: 503,
  };
}

const isReason = (value: string): value is ReturnReason =>
  (RETURN_REASONS as readonly string[]).includes(value);

// The form as sent: each field checked as the API will, so a photo is
// sent only with a return that can be asked.
function readForm(form: FormData) {
  const problems: Problems = {};
  const packs: Typed['packs'] = [];
  let packsWrong = false;
  for (const [name, value] of form) {
    if (!name.startsWith(PACKS)) {
      continue;
    }
    const sku = name.slice(PACKS.length);
    const count = typeof value === 'string' ? Number(value) : Number.NaN;
    if (
      sku.length < 1 ||
      sku.length > 40 ||
      !Number.isInteger(count) ||
      count < 0 ||
      count > MOST_PACKS ||
      packs.some((line) => line.sku === sku)
    ) {
      packsWrong = true;
      continue;
    }
    packs.push({ sku, packs: count });
  }
  const chosen = packs.filter((line) => line.packs > 0);
  if (packsWrong || chosen.length === 0 || chosen.length > 50) {
    problems.packs = said.packs;
  }

  const reason = given(form, 'reason');
  if (!isReason(reason)) {
    problems.reason = said.reason;
  }
  const note = given(form, 'note');
  const meant = note.trim();
  if (!meant) {
    problems.note = said.note;
  } else if (meant.length > NOTE_MOST) {
    problems.note = said.noteLong;
  }

  const kept = keptOf(form);
  // A box left empty sends one nameless, empty file.
  const photos = form
    .getAll('photos')
    .filter(
      (value): value is File =>
        typeof value !== 'string' && (value.size > 0 || value.name !== ''),
    );
  const photosWrong =
    kept === null ? said.tooManyPhotos : photosProblem(photos, kept.length);
  if (photosWrong) {
    problems.photos = photosWrong;
  }
  return {
    typed: { packs, reason, note: note.slice(0, 2 * NOTE_MOST) },
    // What the return asks, once nothing needs fixing.
    asked:
      Object.keys(problems).length === 0 && isReason(reason)
        ? { reason, note: meant, lines: chosen }
        : null,
    kept: kept ?? [],
    photos,
    problems,
  };
}

// The photos the API took on an earlier try, each once. Null for more than
// a return can have, which no page of the website sends.
function keptOf(form: FormData): Kept[] | null {
  const kept: Kept[] = [];
  for (const value of form.getAll(KEPT)) {
    const cut = typeof value === 'string' ? value.indexOf('|') : -1;
    if (typeof value !== 'string' || cut < 0) {
      continue;
    }
    const id = value.slice(0, cut);
    if (UUID.test(id) && !kept.some((photo) => photo.id === id)) {
      kept.push({ id, name: photoName(value.slice(cut + 1), kept.length + 1) });
    }
  }
  return kept.length > PHOTOS_MOST ? null : kept;
}

// After sending, even refused, the page asks again: React Router otherwise
// keeps what it had after a refusal (4xx), and the form would still offer
// packs another return took a moment ago.
export function shouldRevalidate({
  actionStatus,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
  return actionStatus === undefined ? defaultShouldRevalidate : true;
}

export const meta: Route.MetaFunction = ({ loaderData }) =>
  loaderData
    ? pageMeta({
        title: pageTitle(words.title(loaderData.reference)),
        description: words.description,
        origin: loaderData.origin,
        path: `/orders/${loaderData.id}/return`,
        noindex: true,
      })
    : [];

export default function ReturnPage({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  const { id, reference, until, lines } = loaderData;
  const outcome: Outcome | undefined = actionData;
  const closed = outcome?.closed ?? loaderData.closed;
  const problems = outcome?.problems ?? {};
  const { alert } = useAfterSending(outcome, FIELDS);
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-6 pt-32 pb-24">
      <p className="body-6">
        <Link prefetch="intent" to={`/orders/${id}`} className={TEXT_LINK}>
          {words.back(reference)}
        </Link>
      </p>
      <header className="flex flex-col gap-3">
        <h1 className="heading-4 text-balance text-ink md:heading-3">
          {words.title(reference)}
        </h1>
        {closed === null && until ? (
          <p className="body-3 text-pretty text-ink-muted">
            {words.intro(until)}
          </p>
        ) : null}
      </header>

      {outcome?.closed ? (
        <FormAlert alertRef={alert}>
          <p className="body-4 text-ink">{words.closed[outcome.closed]}</p>
        </FormAlert>
      ) : problems.form ? (
        <FormAlert alertRef={alert}>
          <p className="body-4 text-ink">{problems.form}</p>
        </FormAlert>
      ) : null}
      {closed === null ? (
        <ReturnForm lines={lines} outcome={outcome} />
      ) : outcome?.closed ? null : (
        <p className="body-4 rounded-3xl bg-surface p-6 text-ink">
          {words.closed[closed]}
        </p>
      )}
    </div>
  );
}

// What is wrong with a part of the form, read out with it.
function Said({ id, message }: { id: string; message?: string | undefined }) {
  return message ? (
    <p id={id} className="caption-2 text-danger">
      {message}
    </p>
  ) : null;
}

function ReturnForm({
  lines,
  outcome,
}: {
  lines: readonly LineLeft[];
  outcome: Outcome | undefined;
}) {
  const navigation = useNavigation();
  const sending =
    navigation.state !== 'idle' && navigation.formMethod === 'POST';
  const problems = outcome?.problems ?? {};
  const typed = outcome?.typed;
  const chosen = new Map(typed?.packs.map((line) => [line.sku, line.packs]));
  return (
    <Form
      method="post"
      encType="multipart/form-data"
      replace
      className="flex flex-col gap-10"
    >
      <fieldset
        id="packs"
        tabIndex={-1}
        aria-describedby={problems.packs ? 'packs-problem' : undefined}
        className="min-w-0 outline-none"
      >
        <legend className="title-1 text-ink">{words.packs.legend}</legend>
        <ul className="mt-4 flex flex-col gap-3">
          {lines.map((line) => (
            <PackChoice
              key={line.sku}
              line={line}
              chosen={Math.min(chosen.get(line.sku) ?? 0, line.left)}
            />
          ))}
        </ul>
        <div className="mt-2">
          <Said id="packs-problem" message={problems.packs} />
        </div>
      </fieldset>

      <fieldset
        id="reason"
        tabIndex={-1}
        aria-describedby={problems.reason ? 'reason-problem' : undefined}
        className="min-w-0 outline-none"
      >
        <legend className="title-1 text-ink">{words.reason.legend}</legend>
        <ul className="mt-4 flex flex-col gap-3">
          {RETURN_REASONS.map((reason) => (
            <ReasonChoice
              key={reason}
              reason={reason}
              chosen={typed?.reason === reason}
            />
          ))}
        </ul>
        <div className="mt-2">
          <Said id="reason-problem" message={problems.reason} />
        </div>
      </fieldset>

      <NoteField typed={typed?.note} problem={problems.note} />
      <PhotoField outcome={outcome} problem={problems.photos} />

      <div className="flex flex-col items-start gap-3">
        <BusyButton
          busy={sending}
          label={words.send}
          busyLabel={words.sending}
          className={GOLD_PILL}
        />
        <p className="caption-2 text-ink-muted">{words.slow}</p>
      </div>
    </Form>
  );
}

// A line of the order, with how many of its packs to send back: none to
// all those left.
function PackChoice({ line, chosen }: { line: LineLeft; chosen: number }) {
  const id = useId();
  return (
    <li className="flex flex-col gap-4 rounded-3xl bg-surface p-6 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <p id={`${id}-name`} className="body-5 break-words text-ink">
          {line.productName}, {line.packName}
        </p>
        <p className="caption-2 text-ink-muted">
          {line.left === line.delivered
            ? words.packs.delivered(line.delivered)
            : words.packs.left(line.left, line.delivered)}
        </p>
      </div>
      <div className="flex shrink-0 flex-col gap-2 sm:w-44">
        <label
          id={`${id}-label`}
          htmlFor={`${id}-packs`}
          className="caption-1 text-ink-muted"
        >
          {words.packs.label}
        </label>
        <select
          id={`${id}-packs`}
          name={`${PACKS}${line.sku}`}
          defaultValue={String(chosen)}
          aria-labelledby={`${id}-label ${id}-name`}
          className={FIELD}
        >
          <option value="0">{words.packs.none}</option>
          {Array.from({ length: line.left }, (_, index) => index + 1).map(
            (count) => (
              <option key={count} value={String(count)}>
                {words.packs.count(count)}
              </option>
            ),
          )}
        </select>
      </div>
    </li>
  );
}

// One reason, chosen with its whole card, read out by its name; the rest
// is its description.
function ReasonChoice({
  reason,
  chosen,
}: {
  reason: ReturnReason;
  chosen: boolean;
}) {
  const id = useId();
  const choice = words.reason[reason];
  return (
    <li className="flex">
      <label className="flex w-full cursor-pointer items-start gap-3 rounded-3xl bg-surface p-6 ring-2 ring-transparent transition-colors duration-300 ease-settle has-checked:ring-primary">
        <input
          type="radio"
          name="reason"
          value={reason}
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

const NOTE_BOX =
  'body-3 w-full rounded-3xl border border-line-strong bg-surface px-4 py-3 text-ink placeholder:text-ink-muted aria-invalid:border-danger';

function NoteField({
  typed,
  problem,
}: {
  typed: string | undefined;
  problem: string | undefined;
}) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="note" className="title-1 text-ink">
        {words.note.label}
      </label>
      <textarea
        id="note"
        name="note"
        rows={5}
        maxLength={NOTE_MOST}
        required
        defaultValue={typed}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? 'note-hint note-problem' : 'note-hint'}
        className={NOTE_BOX}
      />
      <p id="note-hint" className="caption-2 text-ink-muted">
        {words.note.hint}
      </p>
      <Said id="note-problem" message={problem} />
    </div>
  );
}

const PHOTO_BOX =
  'body-6 w-full max-w-full text-ink-muted file:button-sm file:mr-4 file:cursor-pointer file:rounded-full file:border file:border-line-strong file:bg-surface file:px-3 file:py-2 file:text-ink file:transition-colors hover:file:bg-surface-muted';

type Preview = { url: string; name: string; place: number };

// The photos: those the API took on an earlier try, each kept unless
// unticked, then the box for more. With the page's script, the photos
// picked are checked at once and shown, from the browser's own copies.
function PhotoField({
  outcome,
  problem,
}: {
  outcome: Outcome | undefined;
  problem: string | undefined;
}) {
  const photos = words.photos;
  const kept = outcome?.kept ?? [];
  const box = useRef<HTMLInputElement>(null);
  const keptList = useRef<HTMLUListElement>(null);
  // What the page found as the photos were picked, and the server's answer
  // then: once the server answers again, its word stands.
  const [picking, setPicking] = useState<{
    after: Outcome | undefined;
    previews: Preview[];
    problem: string | undefined;
  } | null>(null);
  // The browser's copies are let go once no longer shown.
  useEffect(
    () => () => {
      for (const preview of picking?.previews ?? []) {
        URL.revokeObjectURL(preview.url);
      }
    },
    [picking],
  );
  // Photos the API took are kept above, so the box is emptied, as it is
  // without the page's script.
  useEffect(() => {
    const input = box.current;
    if (outcome?.sent && input) {
      input.value = '';
      input.setCustomValidity('');
    }
  }, [outcome]);

  const check = () => {
    const input = box.current;
    if (!input) {
      return;
    }
    const picked = Array.from(input.files ?? []);
    const keeping =
      keptList.current?.querySelectorAll('input:checked').length ?? 0;
    const wrong = photosProblem(picked, keeping);
    input.setCustomValidity(wrong ?? '');
    setPicking({
      after: outcome,
      problem: wrong,
      // A photo its device gave no type is sent, but not shown here.
      previews: picked
        .map((photo, index) => ({ photo, place: keeping + index + 1 }))
        .filter(({ photo }) => isPhotoLabel(photo.type))
        .map(({ photo, place }) => ({
          url: URL.createObjectURL(photo),
          name: photoName(photo.name, place),
          place,
        })),
    });
  };

  const fresh = picking !== null && picking.after === outcome;
  const shown = fresh ? picking.problem : problem;
  // Still in the box unless the API took them since.
  const previews = picking && (fresh || !outcome?.sent) ? picking.previews : [];
  return (
    <div className="flex flex-col gap-4">
      {kept.length > 0 ? (
        <fieldset className="min-w-0">
          <legend className="title-1 text-ink">{photos.kept}</legend>
          <ul ref={keptList} className="mt-4 flex flex-col gap-3">
            {kept.map((photo) => (
              <li key={photo.id}>
                <label className="body-6 flex cursor-pointer items-center gap-3 break-all text-ink">
                  <input
                    type="checkbox"
                    name={KEPT}
                    value={`${photo.id}|${photo.name}`}
                    defaultChecked
                    onChange={check}
                    className="size-4 shrink-0 accent-primary"
                  />
                  {photo.name}
                </label>
              </li>
            ))}
          </ul>
          <p className="caption-2 mt-3 text-ink-muted">{photos.keptHint}</p>
        </fieldset>
      ) : null}
      <div className="flex flex-col gap-2">
        <label
          htmlFor="photos"
          className={kept.length > 0 ? 'title-3 text-ink' : 'title-1 text-ink'}
        >
          {kept.length > 0 ? photos.more : photos.label}
        </label>
        <input
          ref={box}
          id="photos"
          name="photos"
          type="file"
          multiple
          accept={PHOTO_TYPES.join(',')}
          required={kept.length === 0}
          onChange={check}
          aria-invalid={shown ? true : undefined}
          aria-describedby={
            shown ? 'photos-hint photos-problem' : 'photos-hint'
          }
          className={PHOTO_BOX}
        />
        <p id="photos-hint" className="caption-2 text-ink-muted">
          {photos.hint}
        </p>
        <Said id="photos-problem" message={shown} />
      </div>
      {previews.length > 0 ? (
        <ul className="flex flex-wrap gap-3">
          {previews.map((preview) => (
            <li key={preview.url}>
              <img
                src={preview.url}
                alt={photos.preview(preview.place, preview.name)}
                className="size-24 rounded-2xl bg-surface-muted object-cover"
              />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

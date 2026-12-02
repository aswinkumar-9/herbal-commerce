import {
  useIsMutating,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ApiError } from '../api/api-error';
import { fieldProblems, problemMessage } from '../api/problems';
import { rupees } from '../catalog/products/pack-size-form';
import { Button } from '../components/Button';
import { Dialog, DialogActions } from '../components/Dialog';
import { Field, TextAreaField } from '../components/Field';
import { useToasts } from '../components/toast-context';
import { Problem } from '../orders/OrderDialogs';
import type { ShipmentFields } from '../orders/orders-api';
import {
  COURIER_MAX,
  SHIPMENT_FIELDS,
  TRACKING_MAX,
  checkShipment,
  shipmentChanges,
  toShipment,
} from '../orders/shipment-form';
import type { ShipmentErrors, ShipmentField } from '../orders/shipment-form';
import { dayName } from '../stock/stock-display';
import {
  acceptReturn,
  bookPickup,
  correctPickup,
  giveMoneyBack,
  markReceived,
  refuseReturn,
} from './returns-api';
import type { OrderReturn, ReturnCheck, ReturnLine } from './returns-api';
import {
  CHECK_NOTE_MAX,
  REFUSAL_MAX,
  REFUSAL_RULE,
  arrivedKey,
  arrivedOf,
  checkCount,
  mostOnSale,
  onSaleKey,
  onSaleOf,
  packCount,
  refusalReason,
  sellableBatches,
  toCheck,
} from './returns-display';
import type { CheckValues } from './returns-display';
import { returnChanged, returnMovedOn } from './returns-queries';

// The dialogs that take a return a step on (part 16B, ADR 0051). Each says
// what happens next, and the customer is emailed at each step but the
// money, whose email comes once it is back.

export const RETURN_STEP = ['return-step'] as const;

export function useReturnStepping(): boolean {
  return useIsMutating({ mutationKey: RETURN_STEP }) > 0;
}

interface DialogProps {
  open: boolean;
  value: OrderReturn;
  onClose: () => void;
}

// A step the API refused because the return moved on meanwhile, maybe by
// someone else: the page reads it again, and the dialog says why.
function useWhy(id: string) {
  const queryClient = useQueryClient();
  return (error: unknown) => {
    if (error instanceof ApiError && error.status === 409) {
      returnMovedOn(queryClient, id);
    }
    return problemMessage(error);
  };
}

// A step with no more to say than yes: saved, shown, and the dialog closed.
function useStep(
  value: OrderReturn,
  send: () => Promise<OrderReturn>,
  done: (saved: OrderReturn) => string,
  onClose: () => void,
) {
  const queryClient = useQueryClient();
  const toasts = useToasts();
  const why = useWhy(value.id);
  const [problem, setProblem] = useState<string | null>(null);
  const save = useMutation({
    mutationKey: RETURN_STEP,
    mutationFn: send,
    onSuccess: (saved) => {
      returnChanged(queryClient, saved);
      toasts.show(done(saved));
      onClose();
    },
    onError: (error) => setProblem(why(error)),
  });
  const close = () => {
    setProblem(null);
    onClose();
  };
  return { save, problem, close };
}

function ProblemBox({ problem }: { problem: string | null }) {
  return problem ? (
    <div className="mt-4">
      <Problem>{problem}</Problem>
    </div>
  ) : null;
}

export function AcceptDialog({ open, value, onClose }: DialogProps) {
  const { save, problem, close } = useStep(
    value,
    () => acceptReturn(value.id),
    (saved) => `${saved.reference} accepted`,
    onClose,
  );
  return (
    <Dialog
      open={open}
      onClose={close}
      locked={save.isPending}
      title={`Accept return ${value.reference}?`}
      description={
        <p>
          The customer gets an email saying a courier will collect the packs.
          Book the pickup next. It can’t be undone.
        </p>
      }
      actions={
        <>
          <Button onClick={close} disabled={save.isPending}>
            Not yet
          </Button>
          <Button
            variant="primary"
            onClick={() => save.mutate()}
            busy={save.isPending}
            busyLabel="Saving…"
          >
            Accept the return
          </Button>
        </>
      }
    >
      <ProblemBox problem={problem} />
    </Dialog>
  );
}

// Refused with why, in the customer's terms: they read it on their order
// and in the email.
export function RefuseDialog({ open, value, onClose }: DialogProps) {
  const queryClient = useQueryClient();
  const toasts = useToasts();
  const why = useWhy(value.id);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement | null>(null);
  const save = useMutation({
    mutationKey: RETURN_STEP,
    mutationFn: (tidy: string) => refuseReturn(value.id, tidy),
    onSuccess: (saved) => {
      returnChanged(queryClient, saved);
      toasts.show(`${saved.reference} refused`);
      onClose();
    },
    onError: (failed) => {
      const said = fieldProblems(failed).reason;
      setError(said);
      setProblem(said ? null : why(failed));
      if (said) {
        box.current?.focus();
      }
    },
  });
  const close = () => {
    setProblem(null);
    setError(undefined);
    onClose();
  };
  function submit(event: FormEvent) {
    event.preventDefault();
    if (save.isPending) {
      return;
    }
    const tidy = refusalReason(reason);
    setProblem(null);
    if (!tidy) {
      setError(REFUSAL_RULE);
      box.current?.focus();
      return;
    }
    setError(undefined);
    save.mutate(tidy);
  }
  return (
    <Dialog
      open={open}
      onClose={close}
      locked={save.isPending}
      tone="danger"
      size="md"
      title={`Refuse return ${value.reference}?`}
      description={
        <p>
          The customer reads why on their order and in the email. They may ask
          again for these packs while their 7 days last. It can’t be undone.
        </p>
      }
    >
      <form noValidate onSubmit={submit} className="mt-5 space-y-5">
        {problem ? <Problem>{problem}</Problem> : null}
        <TextAreaField
          ref={box}
          label="Why"
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
            setError(undefined);
            setProblem(null);
          }}
          maxLength={REFUSAL_MAX}
          hint="Plainly, for the customer, such as what the photos show."
          error={error}
        />
        <DialogActions>
          <Button onClick={close} disabled={save.isPending}>
            Keep it
          </Button>
          <Button
            type="submit"
            variant="danger"
            busy={save.isPending}
            busyLabel="Refusing…"
          >
            Refuse the return
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

// The courier booked to collect the packs, or a typing mistake in it put
// right while it is on its way.
export function PickupDialog({
  open,
  value,
  onClose,
  correcting,
}: DialogProps & { correcting: boolean }) {
  const busy = useReturnStepping();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      locked={busy}
      size="md"
      title={
        correcting
          ? `Correct the pickup of ${value.reference}`
          : `Book the pickup of ${value.reference}`
      }
      description={
        <p>
          {correcting
            ? 'Only for a typing mistake. If anything changes, the customer gets an email with the new details.'
            : 'Once the courier has the pickup booked, from the address on this page. The customer gets an email with the courier and the tracking number.'}
        </p>
      }
    >
      <PickupForm value={value} onDone={onClose} correcting={correcting} />
    </Dialog>
  );
}

function PickupForm({
  value,
  onDone,
  correcting,
}: {
  value: OrderReturn;
  onDone: () => void;
  correcting: boolean;
}) {
  const queryClient = useQueryClient();
  const toasts = useToasts();
  const why = useWhy(value.id);
  const [values, setValues] = useState<ShipmentFields>({
    courierName: correcting ? (value.courierName ?? '') : '',
    trackingNumber: correcting ? (value.trackingNumber ?? '') : '',
  });
  const [errors, setErrors] = useState<ShipmentErrors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const boxes = useRef<Partial<Record<ShipmentField, HTMLInputElement | null>>>(
    {},
  );
  const focusFirst = (found: ShipmentErrors) => {
    const first = SHIPMENT_FIELDS.find((name) => found[name]);
    if (first) {
      boxes.current[first]?.focus();
    }
  };

  const save = useMutation({
    mutationKey: RETURN_STEP,
    mutationFn: (pickup: Partial<ShipmentFields>) =>
      correcting
        ? correctPickup(value.id, pickup)
        : bookPickup(value.id, pickup as ShipmentFields),
    onSuccess: (saved) => {
      returnChanged(queryClient, saved);
      toasts.show(
        correcting
          ? `Pickup of ${saved.reference} corrected`
          : `Pickup of ${saved.reference} booked`,
      );
      onDone();
    },
    onError: (error) => {
      const fields = fieldProblems(error);
      const shown: ShipmentErrors = {};
      for (const name of SHIPMENT_FIELDS) {
        if (fields[name]) {
          shown[name] = fields[name];
        }
      }
      setErrors(shown);
      setProblem(Object.keys(shown).length > 0 ? null : why(error));
      focusFirst(shown);
    },
  });

  function set(name: ShipmentField, typed: string) {
    setValues((current) => ({ ...current, [name]: typed }));
    if (errors[name]) {
      setErrors((current) => ({ ...current, [name]: undefined }));
    }
    setProblem(null);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (save.isPending) {
      return;
    }
    const found = checkShipment(values);
    setErrors(found);
    setProblem(null);
    if (Object.keys(found).length > 0) {
      focusFirst(found);
      return;
    }
    if (!correcting) {
      save.mutate(toShipment(values));
      return;
    }
    const changes = shipmentChanges(values, value);
    if (Object.keys(changes).length === 0) {
      onDone();
      return;
    }
    save.mutate(changes);
  }

  return (
    <form noValidate onSubmit={submit} className="mt-5 space-y-5">
      {problem ? <Problem>{problem}</Problem> : null}
      <Field
        ref={(element) => {
          boxes.current.courierName = element;
        }}
        label="Courier"
        value={values.courierName}
        onChange={(event) => set('courierName', event.target.value)}
        maxLength={COURIER_MAX + 20}
        autoComplete="off"
        hint="The company you booked, such as the name on its booking."
        error={errors.courierName}
      />
      <Field
        ref={(element) => {
          boxes.current.trackingNumber = element;
        }}
        label="Tracking number"
        value={values.trackingNumber}
        onChange={(event) => set('trackingNumber', event.target.value)}
        maxLength={TRACKING_MAX + 20}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        hint="As on the courier's booking. Saved in capitals, without spaces."
        error={errors.trackingNumber}
      />
      <DialogActions>
        <Button onClick={onDone} disabled={save.isPending}>
          Cancel
        </Button>
        <Button
          type="submit"
          variant="primary"
          busy={save.isPending}
          busyLabel="Saving…"
        >
          {correcting ? 'Save changes' : 'Save the pickup'}
        </Button>
      </DialogActions>
    </form>
  );
}

// The parcel opened: how many packs of each line arrived, and which go
// back on sale. It can't be undone, as the packs put back on sale are on
// sale at once.
export function CheckDialog({ open, value, onClose }: DialogProps) {
  const busy = useReturnStepping();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      locked={busy}
      size="lg"
      title={`Check what arrived of ${value.reference}`}
      description={
        <p>
          Count each pack in the parcel. Put a pack back on sale only when it is
          sealed; every other pack that arrived is written off. The customer
          gets an email with what arrived, and the money goes back for those
          packs only. It can’t be undone.
        </p>
      }
    >
      <CheckForm value={value} onDone={onClose} />
    </Dialog>
  );
}

function CheckForm({
  value,
  onDone,
}: {
  value: OrderReturn;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const toasts = useToasts();
  const why = useWhy(value.id);
  const [values, setValues] = useState<CheckValues>({
    arrived: {},
    onSale: {},
    note: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const boxes = useRef<
    Record<string, HTMLInputElement | HTMLTextAreaElement | null>
  >({});
  const focusFirst = (found: Record<string, string>) => {
    const first = Object.keys(found)[0];
    if (first) {
      boxes.current[first]?.focus();
    }
  };

  const save = useMutation({
    mutationKey: RETURN_STEP,
    mutationFn: (check: ReturnCheck) => markReceived(value.id, check),
    onSuccess: (saved) => {
      returnChanged(queryClient, saved);
      toasts.show(`${saved.reference} checked`);
      onDone();
    },
    onError: (error) => {
      const fields = fieldProblems(error);
      if (fields.note) {
        setErrors({ note: fields.note });
        setProblem(null);
        focusFirst({ note: fields.note });
        return;
      }
      setProblem(fields.lines ?? why(error));
    },
  });

  function set(part: 'arrived' | 'onSale', key: string, typed: string) {
    setValues((current) => ({
      ...current,
      [part]: { ...current[part], [key]: typed },
    }));
    setErrors({});
    setProblem(null);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (save.isPending) {
      return;
    }
    const found = checkCount(value.lines, values);
    setErrors(found);
    setProblem(null);
    if (Object.keys(found).length > 0) {
      focusFirst(found);
      return;
    }
    save.mutate(toCheck(value.lines, values));
  }

  return (
    <form noValidate onSubmit={submit} className="mt-5 space-y-5">
      {problem ? <Problem>{problem}</Problem> : null}
      {value.lines.map((line) => (
        <LineCheck
          key={line.sku}
          line={line}
          values={values}
          errors={errors}
          onType={set}
          box={(key, element) => {
            boxes.current[key] = element;
          }}
        />
      ))}
      <TextAreaField
        ref={(element) => {
          boxes.current.note = element;
        }}
        label="Note for the customer (optional)"
        value={values.note}
        onChange={(event) => {
          setValues((current) => ({ ...current, note: event.target.value }));
          setErrors({});
          setProblem(null);
        }}
        maxLength={CHECK_NOTE_MAX}
        rows={3}
        hint="Say what differs from what was asked, such as a pack missing from the parcel. The customer reads it."
        error={errors.note}
      />
      <DialogActions>
        <Button onClick={onDone} disabled={save.isPending}>
          Cancel
        </Button>
        <Button
          type="submit"
          variant="primary"
          busy={save.isPending}
          busyLabel="Saving…"
        >
          Save the check
        </Button>
      </DialogActions>
    </form>
  );
}

// One line of the check: the packs that arrived, then those of them going
// back on sale, into each batch that may take them. A batch with less than
// 6 months left takes none.
function LineCheck({
  line,
  values,
  errors,
  onType,
  box,
}: {
  line: ReturnLine;
  values: CheckValues;
  errors: Record<string, string>;
  onType: (part: 'arrived' | 'onSale', key: string, typed: string) => void;
  box: (key: string, element: HTMLInputElement | null) => void;
}) {
  const batches = sellableBatches(line);
  const tooShort = line.batches.filter(
    (batch) => !batch.sellable && batch.packs > 0,
  );
  const arrived = arrivedOf(values, line);
  const writtenOff =
    arrived === undefined ? undefined : arrived - onSaleOf(values, line);
  const arrivedBox = arrivedKey(line.sku);
  return (
    <fieldset className="rounded-lg border border-line p-4">
      <legend className="px-1 font-medium">
        {line.productName}{' '}
        <span className="font-mono text-xs text-ink-muted">{line.sku}</span>
      </legend>
      <div className="space-y-4">
        <Field
          ref={(element) => box(arrivedBox, element)}
          label="Packs that arrived"
          inputMode="numeric"
          autoComplete="off"
          maxLength={4}
          value={values.arrived[line.sku] ?? ''}
          onChange={(event) => onType('arrived', line.sku, event.target.value)}
          hint={`${packCount(line.packs)} asked back, at ${rupees(line.priceRupees)} each.`}
          error={errors[arrivedBox]}
        />
        {batches.map((batch) => {
          const key = onSaleKey(line.sku, batch.batchNumber);
          return (
            <Field
              key={batch.batchNumber}
              ref={(element) => box(key, element)}
              label={`Back on sale into batch ${batch.batchNumber}`}
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              value={values.onSale[key] ?? ''}
              onChange={(event) => onType('onSale', key, event.target.value)}
              hint={`Sealed packs only, up to ${mostOnSale(line, batch)}. Expires ${dayName(batch.expiresOn.slice(0, 10))}. Leave it empty for none.`}
              error={errors[key]}
            />
          );
        })}
        {batches.length === 0 ? (
          <p className="text-sm text-ink-muted">
            No batch this order took has 6 months or more left, so every pack of
            this line that arrived is written off.
          </p>
        ) : null}
        {tooShort.map((batch) => (
          <p key={batch.batchNumber} className="text-sm text-ink-muted">
            Batch {batch.batchNumber} expires{' '}
            {dayName(batch.expiresOn.slice(0, 10))}, less than 6 months away:
            its packs are written off.
          </p>
        ))}
        {writtenOff !== undefined && writtenOff >= 0 ? (
          <p className="text-sm font-medium">
            Written off: {packCount(writtenOff)}
          </p>
        ) : null}
      </div>
    </fieldset>
  );
}

// Super Users only: the money for the packs that arrived, and the delivery
// charge once every pack of the order is back, through Razorpay, as part
// of the order's payment.
export function RefundDialog({ open, value, onClose }: DialogProps) {
  const money = value.money;
  const { save, problem, close } = useStep(
    value,
    () => giveMoneyBack(value.id),
    (saved) => `Money for ${saved.reference} is going back`,
    onClose,
  );
  if (!money) {
    return null;
  }
  const packsRupees = money.amountRupees - money.deliveryRupees;
  return (
    <Dialog
      open={open}
      onClose={close}
      locked={save.isPending}
      title={`Give ${rupees(money.amountRupees)} back for ${value.reference}?`}
      description={
        <ul className="list-disc space-y-1.5 pl-5">
          <li>{rupees(packsRupees)} for the packs that arrived.</li>
          {money.deliveryRupees > 0 ? (
            <li>
              {rupees(money.deliveryRupees)} for delivery: every pack of the
              order is back.
            </li>
          ) : null}
          <li>
            It goes back through Razorpay, to how the customer paid, as part of
            order {value.order.reference}’s payment.
          </li>
          <li>The customer gets an email once the money is back.</li>
          <li>It can’t be undone.</li>
        </ul>
      }
      actions={
        <>
          <Button onClick={close} disabled={save.isPending}>
            Not yet
          </Button>
          <Button
            variant="primary"
            onClick={() => save.mutate()}
            busy={save.isPending}
            busyLabel="Sending…"
          >
            Give the money back
          </Button>
        </>
      }
    >
      <ProblemBox problem={problem} />
    </Dialog>
  );
}

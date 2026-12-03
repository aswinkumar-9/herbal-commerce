import {
  ArrowLeft,
  Ban,
  CircleCheck,
  History,
  IndianRupee,
  PackageCheck,
  PenLine,
  SearchX,
  Truck,
} from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { ApiError } from '../api/api-error';
import { problemMessage } from '../api/problems';
import { useSession } from '../auth/session-context';
import { EmptyList, ListLoading, LoadFailed } from '../catalog/list-states';
import { rupees } from '../catalog/products/pack-size-form';
import { Button, buttonClass } from '../components/Button';
import { useListSearch } from '../list-search';
import { RefundTag } from '../orders/OrderTags';
import { usePageTitle } from '../page-title';
import { momentName } from '../stock/stock-display';
import {
  AcceptDialog,
  CheckDialog,
  PickupDialog,
  RefundDialog,
  RefuseDialog,
  useReturnStepping,
} from './ReturnDialogs';
import { ReturnPhotos } from './ReturnPhotos';
import type { OrderReturn, ReturnMoney, ReturnStatus } from './returns-api';
import { RETURN_REASON_NAMES } from './returns-display';
import { useReturn } from './returns-queries';
import { ReturnTag } from './ReturnsPage';

type DialogKind =
  'accept' | 'refuse' | 'pickup' | 'correct' | 'check' | 'refund';

// One return, to take it through its steps (part 16B, ADR 0051):
// /orders/returns/:id. The ID comes from the address bar, so one that is
// not an ID is never sent (returns-api.ts).
export function ReturnPage() {
  const { id = '' } = useParams();
  return <ReturnView key={id} id={id} />;
}

function ReturnView({ id }: { id: string }) {
  const found = useReturn(id);
  const listSearch = useListSearch();
  const back = { pathname: '/orders/returns', search: listSearch };
  usePageTitle(found.data ? `Return ${found.data.reference}` : 'Return');
  const missing = found.error instanceof ApiError && found.error.status === 404;

  return (
    <section className="max-w-5xl">
      <Link
        to={back}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted hover:text-ink"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Returns
      </Link>
      {found.isPending ? (
        <>
          <h1 className="mt-3 text-2xl font-semibold">Return</h1>
          <ListLoading label="Loading the return…" />
        </>
      ) : missing ? (
        <>
          <h1 className="mt-3 text-2xl font-semibold">No such return</h1>
          <EmptyList
            icon={SearchX}
            title="There is no such return"
            action={
              <Link to={back} className={buttonClass()}>
                Back to the returns
              </Link>
            }
          >
            The address is not quite right. Find the return on the Returns page.
          </EmptyList>
        </>
      ) : found.isError ? (
        <>
          <h1 className="mt-3 text-2xl font-semibold">Return</h1>
          <LoadFailed
            title="The return could not be loaded"
            message={problemMessage(found.error)}
            retrying={found.isFetching}
            onRetry={() => void found.refetch()}
          />
        </>
      ) : (
        <ReturnDetails value={found.data} />
      )}
    </section>
  );
}

function ReturnDetails({ value }: { value: OrderReturn }) {
  const { state } = useSession();
  const superUser =
    state.status === 'signed-in' && state.staff.role === 'SUPER_USER';
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const close = () => setDialog(null);

  return (
    <>
      <header className="mt-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold">
            Return <span className="font-mono">{value.reference}</span>
          </h1>
          <ReturnTag status={value.status} />
          {superUser ? (
            // What staff did to it, in the audit log: on its order.
            <Link
              to={`/audit-log?target=${value.order.id}`}
              state={{ label: `order ${value.order.reference}` }}
              className={`${buttonClass('ghost', 'sm')} ml-auto`}
            >
              <History aria-hidden="true" className="size-4" />
              History
            </Link>
          ) : null}
        </div>
        <p className="mt-1 text-ink-muted">
          Asked for {momentName(value.createdAt)}
        </p>
      </header>

      <NextStep value={value} superUser={superUser} open={setDialog} />

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-6">
          <Card title="What the customer said">
            <p className="mt-2 font-medium">
              {RETURN_REASON_NAMES[value.reason]}
            </p>
            <p className="mt-1 text-sm whitespace-pre-line">{value.note}</p>
          </Card>
          <Lines value={value} />
          <ReturnPhotos value={value} />
        </div>
        <div className="space-y-6">
          <Pickup value={value} />
          <Steps value={value} superUser={superUser} />
        </div>
      </div>

      {value.money !== undefined ? <Money value={value} /> : null}

      <AcceptDialog open={dialog === 'accept'} value={value} onClose={close} />
      <RefuseDialog open={dialog === 'refuse'} value={value} onClose={close} />
      <PickupDialog
        open={dialog === 'pickup'}
        value={value}
        onClose={close}
        correcting={false}
      />
      <PickupDialog
        open={dialog === 'correct'}
        value={value}
        onClose={close}
        correcting
      />
      <CheckDialog open={dialog === 'check'} value={value} onClose={close} />
      {superUser ? (
        <RefundDialog
          open={dialog === 'refund'}
          value={value}
          onClose={close}
        />
      ) : null}
    </>
  );
}

function Card({
  title,
  children,
  className = '',
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-label={title}
      className={`rounded-card border border-line bg-surface p-5 shadow-clay inset-shadow-clay ${className}`}
    >
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

const nothingArrived = (value: OrderReturn) =>
  value.lines.every((line) => line.arrivedPacks === 0);

// What the return waits for, and the buttons that take it there. Only a
// Super User gives the money back.
function NextStep({
  value,
  superUser,
  open,
}: {
  value: OrderReturn;
  superUser: boolean;
  open: (kind: DialogKind) => void;
}) {
  const stepping = useReturnStepping();
  const money = value.money;
  const received = nothingArrived(value)
    ? 'Checked: no pack arrived, so no money goes back.'
    : superUser
      ? `Checked. Give ${money ? rupees(money.amountRupees) : 'the money'} back for the packs that arrived.`
      : 'Checked. A Super User gives the money back for the packs that arrived.';
  const steps: Record<ReturnStatus, { text: string; actions: ReactNode }> = {
    REQUESTED: {
      text: 'Look at the photos and what the customer said, then accept the return or refuse it. The customer gets an email either way.',
      actions: (
        <>
          <Button icon={Ban} onClick={() => open('refuse')} disabled={stepping}>
            Refuse
          </Button>
          <Button
            variant="primary"
            icon={CircleCheck}
            onClick={() => open('accept')}
            disabled={stepping}
          >
            Accept
          </Button>
        </>
      ),
    },
    ACCEPTED: {
      text: 'Accepted. Book a courier to collect the packs from the address on this page, then save the courier and the tracking number. The customer gets an email with them.',
      actions: (
        <Button variant="primary" icon={Truck} onClick={() => open('pickup')}>
          Book the pickup
        </Button>
      ),
    },
    PICKUP_BOOKED: {
      text: `${value.courierName ?? 'The courier'} collects the packs. When the parcel arrives, count what came and check it.`,
      actions: (
        <>
          <Button icon={PenLine} onClick={() => open('correct')}>
            Correct the pickup
          </Button>
          <Button
            variant="primary"
            icon={PackageCheck}
            onClick={() => open('check')}
          >
            Check what arrived
          </Button>
        </>
      ),
    },
    RECEIVED: {
      text: received,
      actions:
        superUser && money && money.amountRupees > 0 && !money.refund ? (
          <Button
            variant="primary"
            icon={IndianRupee}
            onClick={() => open('refund')}
          >
            Give the money back
          </Button>
        ) : null,
    },
    REFUNDED: {
      text: 'Done. The money went back through Razorpay, as part of the order’s payment. The customer gets an email once it is back.',
      actions: null,
    },
    REFUSED: {
      text: 'Refused. The customer was told why, and may ask again for these packs while their 7 days last.',
      actions: null,
    },
  };
  const { text, actions } = steps[value.status];
  return (
    <div className="mt-6 rounded-card border border-line bg-surface p-5 shadow-clay inset-shadow-clay">
      <h2 className="sr-only">Next step</h2>
      <p>{text}</p>
      {actions ? (
        <div className="mt-4 flex flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </div>
  );
}

// The packs asked back at the prices paid, and once checked what arrived:
// those back on sale, and those written off.
function Lines({ value }: { value: OrderReturn }) {
  return (
    <Card title="Packs asked back">
      <ul className="mt-3 divide-y divide-line">
        {value.lines.map((line) => {
          const onSale = line.backOnSalePacks ?? 0;
          return (
            <li key={line.sku} className="py-3">
              <div className="flex items-start gap-4">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{line.productName}</p>
                  <p className="mt-0.5 font-mono text-xs text-ink-muted">
                    {line.sku}
                  </p>
                </div>
                <p className="font-semibold tabular-nums">
                  {line.packs} × {rupees(line.priceRupees)}
                </p>
              </div>
              {line.arrivedPacks !== null ? (
                <p className="mt-1 text-sm">
                  Arrived: {line.arrivedPacks} of {line.packs}
                  <span className="text-ink-muted">
                    {' '}
                    · back on sale: {onSale} · written off:{' '}
                    {line.arrivedPacks - onSale}
                  </span>
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
      {value.checkNote ? (
        <div className="mt-2 border-t border-line pt-3 text-sm">
          <p className="text-ink-muted">Note to the customer</p>
          <p className="mt-0.5 whitespace-pre-line">{value.checkNote}</p>
        </div>
      ) : null}
    </Card>
  );
}

// Where the courier collects the packs: the order's delivery address.
function Pickup({ value }: { value: OrderReturn }) {
  const { order } = value;
  const { pickup } = order;
  return (
    <Card title="Collect from">
      <address className="mt-2 text-sm leading-relaxed not-italic">
        <span className="block font-medium">{pickup.fullName}</span>
        <span className="block">{pickup.line1}</span>
        {pickup.line2 ? <span className="block">{pickup.line2}</span> : null}
        <span className="block">
          {pickup.city}, {pickup.state} {pickup.pincode}
        </span>
        <a
          href={`tel:+91${pickup.phone}`}
          className="mt-1 inline-block font-medium text-primary hover:underline"
        >
          {pickup.phone}
        </a>
      </address>
      <p className="mt-3 border-t border-line pt-3 text-sm">
        <Link
          to={`/orders/${order.id}`}
          className="font-medium text-primary hover:underline"
        >
          Order <span className="font-mono">{order.reference}</span>
        </Link>
        {order.deliveredAt ? (
          <span className="block text-ink-muted">
            Delivered {momentName(order.deliveredAt)}
          </span>
        ) : null}
      </p>
    </Card>
  );
}

interface Step {
  label: string;
  at: string | null;
  by?: string | null;
  detail?: string;
  mono?: boolean;
}

// The return's steps so far, each with when and who.
function Steps({
  value,
  superUser,
}: {
  value: OrderReturn;
  superUser: boolean;
}) {
  const steps: Step[] = [{ label: 'Asked for', at: value.createdAt }];
  if (value.status === 'REFUSED') {
    steps.push({
      label: 'Refused',
      at: value.decidedAt,
      by: value.decidedBy,
      ...(value.refusalReason ? { detail: value.refusalReason } : {}),
    });
  } else {
    steps.push(
      { label: 'Accepted', at: value.decidedAt, by: value.decidedBy },
      {
        label: 'Pickup booked',
        at: value.pickupBookedAt,
        by: value.pickupBookedBy,
        ...(value.courierName && value.trackingNumber
          ? {
              detail: `${value.courierName} · ${value.trackingNumber}`,
              mono: true,
            }
          : {}),
      },
      {
        label: 'Arrived and checked',
        at: value.receivedAt,
        by: value.receivedBy,
      },
    );
    const refund = value.money?.refund ?? null;
    if (superUser || value.status !== 'REFUNDED') {
      steps.push({ label: 'Money given back', at: refund?.createdAt ?? null });
    }
  }

  return (
    <Card title="Steps">
      <ol className="mt-3 space-y-3 text-sm">
        {steps.map((step) => (
          <li key={step.label} className="flex gap-3">
            <span
              aria-hidden="true"
              className={`mt-1.5 size-2.5 shrink-0 rounded-full ${
                step.at ? 'bg-primary' : 'border border-line-strong'
              }`}
            />
            <div className="min-w-0">
              <p className={step.at ? 'font-medium' : 'text-ink-muted'}>
                {step.label}
              </p>
              <p className="text-ink-muted">
                {step.at ? momentName(step.at) : 'Not yet'}
                {step.at && step.by ? ` by ${step.by}` : ''}
              </p>
              {step.detail ? (
                <p
                  className={
                    step.mono
                      ? 'font-mono text-xs break-all'
                      : 'whitespace-pre-line'
                  }
                >
                  {step.detail}
                </p>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
      {value.status === 'REFUNDED' && !superUser ? (
        <p className="mt-3 rounded-lg bg-surface-muted px-3 py-2 text-sm font-medium">
          A Super User gave the money back.
        </p>
      ) : null}
    </Card>
  );
}

// Super Users only: what goes back once the parcel is checked, and then
// the refund that gives it back, as part of the order's payment.
function Money({ value }: { value: OrderReturn }) {
  const money: ReturnMoney | null | undefined = value.money;
  const delivery = value.order.deliveryChargeRupees;
  return (
    <Card title="Money" className="mt-6">
      {!money ? (
        <p className="mt-2 text-sm text-ink-muted">
          Nothing goes back until the parcel has arrived and been checked.
        </p>
      ) : (
        <>
          <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-ink-muted">For the packs that arrived</dt>
              <dd className="font-medium tabular-nums">
                {rupees(money.amountRupees - money.deliveryRupees)}
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">Delivery</dt>
              <dd className="font-medium tabular-nums">
                {rupees(money.deliveryRupees)}
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">In all</dt>
              <dd className="font-semibold tabular-nums">
                {rupees(money.amountRupees)}
              </dd>
            </div>
          </dl>
          {money.deliveryRupees === 0 && delivery > 0 ? (
            <p className="mt-3 text-sm text-ink-muted">
              The {rupees(delivery)} delivery charge goes back only once every
              pack of the order is back, and only once.
            </p>
          ) : null}
          {money.refund ? (
            <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-line px-3 py-2 text-sm">
              <span className="font-medium">Refund</span>
              <RefundTag refund={money.refund} />
              <span className="text-ink-muted">
                Started {momentName(money.refund.createdAt)}
              </span>
              <Link
                to={`/orders/${value.order.id}`}
                className="font-medium text-primary hover:underline sm:ml-auto"
              >
                See it on order{' '}
                <span className="font-mono">{value.order.reference}</span>
              </Link>
            </div>
          ) : null}
        </>
      )}
    </Card>
  );
}

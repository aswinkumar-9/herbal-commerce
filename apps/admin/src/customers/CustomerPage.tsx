import {
  ArrowLeft,
  Ban,
  ChevronRight,
  CircleCheck,
  History,
  SearchX,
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
import { StatusTag } from '../orders/OrderTags';
import { useOrderPages } from '../orders/orders-queries';
import { usePageTitle } from '../page-title';
import { momentName } from '../stock/stock-display';
import { AccountStatusDialog } from './CustomerDialogs';
import { AccountTags } from './CustomersPage';
import type { Customer, SavedAddress } from './customers-api';
import { orderCountName } from './customer-display';
import { useCustomer } from './customers-queries';

// One customer (part 17A, ADR 0052): /customers/:id, for Admins and Super
// Users. The ID comes from the address bar, so one that is not an ID is
// never sent (customers-api.ts).
export function CustomerPage() {
  const { id = '' } = useParams();
  return <CustomerView key={id} id={id} />;
}

function CustomerView({ id }: { id: string }) {
  const found = useCustomer(id);
  const listSearch = useListSearch();
  const back = { pathname: '/customers', search: listSearch };
  usePageTitle(found.data ? found.data.fullName : 'Customer');
  const missing = found.error instanceof ApiError && found.error.status === 404;

  return (
    <section className="max-w-5xl">
      <Link
        to={back}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted hover:text-ink"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Customers
      </Link>
      {found.isPending ? (
        <>
          <h1 className="mt-3 text-2xl font-semibold">Customer</h1>
          <ListLoading label="Loading the customer…" />
        </>
      ) : missing ? (
        <>
          <h1 className="mt-3 text-2xl font-semibold">No such customer</h1>
          <EmptyList
            icon={SearchX}
            title="There is no such customer"
            action={
              <Link to={back} className={buttonClass()}>
                Back to the customers
              </Link>
            }
          >
            The address is not quite right. Find the customer on the Customers
            page.
          </EmptyList>
        </>
      ) : found.isError ? (
        <>
          <h1 className="mt-3 text-2xl font-semibold">Customer</h1>
          <LoadFailed
            title="The customer could not be loaded"
            message={problemMessage(found.error)}
            retrying={found.isFetching}
            onRetry={() => void found.refetch()}
          />
        </>
      ) : (
        <CustomerDetails customer={found.data} />
      )}
    </section>
  );
}

function CustomerDetails({ customer }: { customer: Customer }) {
  const { state } = useSession();
  const superUser =
    state.status === 'signed-in' && state.staff.role === 'SUPER_USER';
  const [changing, setChanging] = useState(false);

  return (
    <>
      <header className="mt-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold">{customer.fullName}</h1>
          <AccountTags customer={customer} />
          {superUser ? (
            <div className="ml-auto flex flex-wrap gap-2">
              {/* What staff did to the account, in the audit log. */}
              <Link
                to={`/audit-log?target=${customer.id}`}
                state={{ label: customer.fullName }}
                className={buttonClass('ghost', 'sm')}
              >
                <History aria-hidden="true" className="size-4" />
                History
              </Link>
              <Button
                size="sm"
                variant={customer.status === 'ACTIVE' ? 'secondary' : 'primary'}
                icon={customer.status === 'ACTIVE' ? Ban : CircleCheck}
                onClick={() => setChanging(true)}
              >
                {customer.status === 'ACTIVE'
                  ? 'Disable the account'
                  : 'Enable the account'}
              </Button>
            </div>
          ) : null}
        </div>
        <p className="mt-1 text-ink-muted">
          Joined {momentName(customer.createdAt)}
        </p>
      </header>

      {customer.status === 'DISABLED' ? (
        <Disabled customer={customer} superUser={superUser} />
      ) : null}

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[1fr_20rem]">
        <Orders customer={customer} />
        <div className="space-y-6">
          <Account customer={customer} />
          <Addresses addresses={customer.addresses} />
        </div>
      </div>

      {superUser ? (
        <AccountStatusDialog
          open={changing}
          customer={customer}
          onClose={() => setChanging(false)}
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

// Why the account is disabled, while it is: Admins see it too, as they
// may be the ones the customer calls.
function Disabled({
  customer,
  superUser,
}: {
  customer: Customer;
  superUser: boolean;
}) {
  const { disabled } = customer;
  return (
    <div
      role="note"
      aria-label="Disabled"
      className="mt-6 rounded-card border border-danger/40 bg-danger-soft p-5 text-sm"
    >
      <p className="font-semibold text-danger">
        {disabled
          ? `Disabled ${momentName(disabled.at)}`
          : 'This account is disabled'}
      </p>
      {disabled?.reason ? (
        <p className="mt-1 whitespace-pre-line">Why: {disabled.reason}</p>
      ) : null}
      <p className="mt-1 text-ink-muted">
        They can’t sign in.{' '}
        {superUser
          ? 'Enable the account to let them back in.'
          : 'Only a Super User can enable it again.'}
      </p>
    </div>
  );
}

function Account({ customer }: { customer: Customer }) {
  return (
    <Card title="Account">
      <dl className="mt-2 space-y-2 text-sm">
        <div>
          <dt className="text-ink-muted">Email</dt>
          <dd className="break-all">
            <a
              href={`mailto:${customer.email}`}
              className="font-medium text-primary hover:underline"
            >
              {customer.email}
            </a>
          </dd>
        </div>
        <div>
          <dt className="text-ink-muted">Email confirmed</dt>
          <dd>
            {customer.emailVerifiedAt
              ? momentName(customer.emailVerifiedAt)
              : 'Not yet. An account never confirmed goes 7 days after sign up.'}
          </dd>
        </div>
        <div>
          <dt className="text-ink-muted">Orders</dt>
          <dd>{orderCountName(customer.orderCount)}</dd>
        </div>
      </dl>
    </Card>
  );
}

function Addresses({ addresses }: { addresses: SavedAddress[] }) {
  return (
    <Card title="Saved addresses">
      {addresses.length === 0 ? (
        <p className="mt-2 text-sm text-ink-muted">No saved addresses.</p>
      ) : (
        <ul className="mt-2 divide-y divide-line">
          {addresses.map((address) => (
            <li key={address.id} className="py-3 first:pt-1 last:pb-0">
              <address className="text-sm leading-relaxed not-italic">
                <span className="flex flex-wrap items-center gap-2 font-medium">
                  {address.fullName}
                  {address.isDefault ? (
                    <span className="rounded-full bg-primary-soft px-2 py-0.5 text-xs font-semibold text-primary-strong">
                      Default
                    </span>
                  ) : null}
                </span>
                <span className="block">{address.line1}</span>
                {address.line2 ? (
                  <span className="block">{address.line2}</span>
                ) : null}
                <span className="block">
                  {address.city}, {address.state} {address.pincode}
                </span>
                <a
                  href={`tel:+91${address.phone}`}
                  className="mt-1 inline-block font-medium text-primary hover:underline"
                >
                  {address.phone}
                </a>
              </address>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// Their orders, the newest first, a page at a time, each opening its page.
function Orders({ customer }: { customer: Customer }) {
  const orders = useOrderPages({ customer: customer.id });
  const list = orders.data?.pages.flatMap((page) => page.orders) ?? [];
  return (
    <Card title="Orders">
      {orders.isPending ? (
        <ListLoading label="Loading their orders…" />
      ) : orders.isError && !orders.data ? (
        <LoadFailed
          title="Their orders could not be loaded"
          message={problemMessage(orders.error)}
          retrying={orders.isFetching}
          onRetry={() => void orders.refetch()}
        />
      ) : list.length === 0 ? (
        <p className="mt-2 text-sm text-ink-muted">No orders yet.</p>
      ) : (
        <>
          <ul
            aria-label={`Orders of ${customer.fullName}`}
            className="mt-2 divide-y divide-line"
          >
            {list.map((order) => (
              <li
                key={order.id}
                className="relative flex items-start gap-3 py-3 transition-colors duration-150 hover:bg-surface-muted/40"
              >
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <Link
                      to={`/orders/${order.id}`}
                      className="font-mono font-medium after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-primary focus-visible:after:ring-inset"
                    >
                      {order.reference}
                    </Link>
                    <StatusTag status={order.status} />
                  </p>
                  <p className="mt-0.5 text-sm text-ink-muted">
                    Placed {momentName(order.createdAt)}
                  </p>
                </div>
                <p className="font-medium tabular-nums">
                  {rupees(order.totalRupees)}
                </p>
                <ChevronRight
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-ink-muted"
                />
              </li>
            ))}
          </ul>
          {orders.hasNextPage ? (
            <div className="mt-3 flex flex-col items-center gap-2">
              {orders.isFetchNextPageError ? (
                <p role="alert" className="text-sm text-danger">
                  More orders could not be loaded.{' '}
                  {problemMessage(orders.error)}
                </p>
              ) : null}
              <Button
                onClick={() => void orders.fetchNextPage()}
                busy={orders.isFetchingNextPage}
                busyLabel="Loading…"
              >
                Show more
              </Button>
            </div>
          ) : null}
        </>
      )}
    </Card>
  );
}

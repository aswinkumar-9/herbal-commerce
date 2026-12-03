import { ChevronRight, Search, UserRound } from 'lucide-react';
import { motion } from 'motion/react';
import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { problemMessage } from '../api/problems';
import { EmptyList, ListLoading, LoadFailed } from '../catalog/list-states';
import { Button } from '../components/Button';
import { STAGGER, transition } from '../motion';
import { usePageTitle } from '../page-title';
import type { CustomerSummary } from './customers-api';
import {
  CUSTOMER_FILTERS,
  SEARCH_MAX,
  customerFilter,
  customerSearch,
  indiaDayName,
  orderCountName,
} from './customer-display';
import type { CustomerFilter } from './customer-display';
import { useCustomerPages } from './customers-queries';

const TAG =
  'shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold shadow-chip inset-shadow-clay';

// Beside a customer's name: a disabled account, or an email never
// confirmed. The word says it, not only the colour.
export function AccountTags({ customer }: { customer: CustomerSummary }) {
  return (
    <>
      {customer.status === 'DISABLED' ? (
        <span className={`${TAG} bg-danger-soft text-danger`}>Disabled</span>
      ) : null}
      {customer.emailVerifiedAt === null ? (
        <span className={`${TAG} bg-warning-soft text-warning`}>
          Email not confirmed
        </span>
      ) : null}
    </>
  );
}

// The shop's customers (part 17A, ADR 0052), for Admins and Super Users:
// the newest first, found by a part of their name or email, a phone or an
// order's reference. The search and the chip live in the address, so the
// list comes back as it was.
export function CustomersPage() {
  usePageTitle('Customers');
  const [params, setParams] = useSearchParams();
  const filter = customerFilter(params.get('show'));
  const searched = customerSearch(params.get('q') ?? '');
  const customers = useCustomerPages({ ...filter.query, q: searched });
  const list = customers.data?.pages.flatMap((page) => page.customers) ?? [];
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

  function show(chosen: CustomerFilter) {
    update((next) => {
      if (chosen === CUSTOMER_FILTERS[0]) {
        next.delete('show');
      } else {
        next.set('show', chosen.name);
      }
    });
  }

  function find(event: FormEvent) {
    event.preventDefault();
    const q = customerSearch(text);
    setTooShort(!q && text.trim() !== '');
    update((next) => {
      if (q) {
        next.set('q', q);
      } else {
        next.delete('q');
      }
    });
  }

  // Emptying the box shows every customer again.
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
        <h1 className="text-2xl font-semibold">Customers</h1>
        <p className="mt-1 text-ink-muted">
          Everyone who signed up on the website: their account, orders and saved
          addresses.
        </p>
      </header>

      <div className="mt-6 grid items-end gap-4 sm:grid-cols-[1fr_auto]">
        <CustomerSearch
          text={text}
          tooShort={tooShort}
          onText={typed}
          onFind={find}
        />
        <fieldset className="min-w-0">
          <legend className="text-sm font-medium">Show</legend>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {CUSTOMER_FILTERS.map((chip) => {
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
                      layoutId="customer-filter"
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
          ? `Customers matching “${searched}”. ${filter.summary}`
          : filter.summary}
      </p>

      {customers.isPending ? (
        <ListLoading label="Loading the customers…" />
      ) : customers.isError && !customers.data ? (
        <LoadFailed
          title="The customers could not be loaded"
          message={problemMessage(customers.error)}
          retrying={customers.isFetching}
          onRetry={() => void customers.refetch()}
        />
      ) : list.length === 0 ? (
        searched ? (
          <EmptyList
            icon={Search}
            title="No customer matches"
            action={<Button onClick={clearSearch}>Clear the search</Button>}
          >
            Try a part of their name or email, their phone, or an order’s
            reference.
          </EmptyList>
        ) : (
          <EmptyList icon={UserRound} title={filter.empty.title} action={null}>
            {filter.empty.text}
          </EmptyList>
        )
      ) : (
        <>
          <ul
            aria-label="Customers"
            className={`mt-6 divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-clay inset-shadow-clay transition-opacity duration-150 ${
              customers.isPlaceholderData ? 'opacity-60' : ''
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
                <CustomerRow customer={one} listSearch={params.toString()} />
              </motion.li>
            ))}
          </ul>
          {customers.hasNextPage ? (
            <div className="mt-4 flex flex-col items-center gap-2">
              {customers.isFetchNextPageError ? (
                <p role="alert" className="text-sm text-danger">
                  More customers could not be loaded.{' '}
                  {problemMessage(customers.error)}
                </p>
              ) : null}
              <Button
                onClick={() => void customers.fetchNextPage()}
                busy={customers.isFetchingNextPage}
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
function CustomerSearch({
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
          Find a customer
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
            : 'A part of a name or email, a phone, or an order’s reference.'}
        </p>
      </form>
    </search>
  );
}

// One customer: their name and email, how many orders, and when they
// joined. The whole row opens them, keeping the list's search for the way
// back.
function CustomerRow({
  customer,
  listSearch,
}: {
  customer: CustomerSummary;
  listSearch: string;
}) {
  return (
    <div className="relative flex items-start gap-4 px-4 py-3 transition-colors duration-150 hover:bg-surface-muted/40">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Link
            to={`/customers/${customer.id}`}
            state={{ listSearch }}
            className="font-medium after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-primary focus-visible:after:ring-inset"
          >
            {customer.fullName}
          </Link>
          <AccountTags customer={customer} />
        </p>
        <p className="mt-1 truncate text-sm">{customer.email}</p>
        <p className="mt-0.5 text-sm text-ink-muted">
          {orderCountName(customer.orderCount)} · Joined{' '}
          {indiaDayName(customer.createdAt)}
        </p>
      </div>
      <ChevronRight
        aria-hidden="true"
        className="mt-0.5 size-4 shrink-0 text-ink-muted"
      />
    </div>
  );
}

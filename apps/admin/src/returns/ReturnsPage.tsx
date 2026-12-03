import { ChevronRight, PackageOpen } from 'lucide-react';
import { motion } from 'motion/react';
import { Link, useSearchParams } from 'react-router';
import { problemMessage } from '../api/problems';
import { EmptyList, ListLoading, LoadFailed } from '../catalog/list-states';
import { Button } from '../components/Button';
import { STAGGER, transition } from '../motion';
import { countName } from '../orders/order-display';
import { usePageTitle } from '../page-title';
import { momentName } from '../stock/stock-display';
import type { ReturnSummary } from './returns-api';
import {
  RETURN_FILTERS,
  RETURN_REASON_NAMES,
  RETURN_STATUS_NAMES,
  RETURN_STATUS_STYLES,
  packCount,
  returnFilter,
} from './returns-display';
import type { ReturnFilter } from './returns-display';
import { useReturnPages, useToDecideCount } from './returns-queries';

const TAG =
  'shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold shadow-chip inset-shadow-clay';

// A return's step in its colour. The word says it too, for those who
// cannot tell the colours apart.
export function ReturnTag({ status }: { status: ReturnSummary['status'] }) {
  return (
    <span className={`${TAG} ${RETURN_STATUS_STYLES[status]}`}>
      {RETURN_STATUS_NAMES[status]}
    </span>
  );
}

// Beside the Returns tab: how many returns wait to be decided, looked at
// again every minute. Nothing when there are none, or when the count can't
// be read: the Returns page says why.
export function ToDecideCount() {
  const toDecide = useToDecideCount();
  if (!toDecide.data || toDecide.data.count === 0) {
    return null;
  }
  // Read out as "Returns: 2 to decide".
  return (
    <span className="relative ml-2 rounded-full bg-warning-soft px-2 py-0.5 text-[0.6875rem] font-semibold text-warning tabular-nums shadow-chip inset-shadow-clay">
      <span className="sr-only">:</span> {countName(toDecide.data)}{' '}
      <span className="sr-only">to decide</span>
    </span>
  );
}

// The packs customers asked to send back (part 16B, ADR 0051), for Admins
// and Super Users. It opens on the work: returns to accept or refuse, the
// oldest first. The chips show the other steps, and live in the address, so
// the list comes back as it was. It looks for new returns every minute.
export function ReturnsPage() {
  usePageTitle('Returns');
  const [params, setParams] = useSearchParams();
  const filter = returnFilter(params.get('show'));
  const returns = useReturnPages(filter.query);
  const list = returns.data?.pages.flatMap((page) => page.returns) ?? [];

  function show(chosen: ReturnFilter) {
    setParams(
      (now) => {
        const next = new URLSearchParams(now);
        if (chosen === RETURN_FILTERS[0]) {
          next.delete('show');
        } else {
          next.set('show', chosen.name);
        }
        return next;
      },
      { replace: true },
    );
  }

  return (
    <section className="max-w-4xl">
      <header>
        <h1 className="text-2xl font-semibold">Returns</h1>
        <p className="mt-1 text-ink-muted">
          Packs customers asked to send back: damaged, the wrong item, or past
          their date, within 7 days of delivery. Accept or refuse each, book the
          courier’s pickup, and check what arrives.
        </p>
      </header>

      <fieldset className="mt-6 min-w-0">
        <legend className="text-sm font-medium">Show</legend>
        <div className="mt-1.5 flex flex-wrap gap-2">
          {RETURN_FILTERS.map((chip) => {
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
                    layoutId="return-filter"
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

      <p className="mt-4 text-sm text-ink-muted">{filter.summary}</p>

      {returns.isPending ? (
        <ListLoading label="Loading the returns…" />
      ) : returns.isError && !returns.data ? (
        <LoadFailed
          title="The returns could not be loaded"
          message={problemMessage(returns.error)}
          retrying={returns.isFetching}
          onRetry={() => void returns.refetch()}
        />
      ) : list.length === 0 ? (
        <EmptyList
          icon={PackageOpen}
          title={filter.empty.title}
          action={
            filter.name === 'all' ? null : (
              <Button onClick={() => show(returnFilter('all'))}>
                Show all returns
              </Button>
            )
          }
        >
          {filter.empty.text}
        </EmptyList>
      ) : (
        <>
          <ul
            aria-label="Returns"
            className={`mt-6 divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-clay inset-shadow-clay transition-opacity duration-150 ${
              returns.isPlaceholderData ? 'opacity-60' : ''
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
                <ReturnRow
                  summary={one}
                  withStatus={filter.name === 'all'}
                  listSearch={params.toString()}
                />
              </motion.li>
            ))}
          </ul>
          {returns.hasNextPage ? (
            <div className="mt-4 flex flex-col items-center gap-2">
              {returns.isFetchNextPageError ? (
                <p role="alert" className="text-sm text-danger">
                  More returns could not be loaded.{' '}
                  {problemMessage(returns.error)}
                </p>
              ) : null}
              <Button
                onClick={() => void returns.fetchNextPage()}
                busy={returns.isFetchingNextPage}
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

// One return: its reference, its order, why and how many packs, and when it
// was asked for. The whole row opens it, keeping the list's filter for the
// way back.
function ReturnRow({
  summary,
  withStatus,
  listSearch,
}: {
  summary: ReturnSummary;
  withStatus: boolean;
  listSearch: string;
}) {
  return (
    <div className="relative flex items-start gap-4 px-4 py-3 transition-colors duration-150 hover:bg-surface-muted/40">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Link
            to={`/orders/returns/${summary.id}`}
            state={{ listSearch }}
            className="font-mono font-medium after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-primary focus-visible:after:ring-inset"
          >
            {summary.reference}
          </Link>
          {withStatus ? <ReturnTag status={summary.status} /> : null}
        </p>
        <p className="mt-1 text-sm">
          {RETURN_REASON_NAMES[summary.reason]}
          <span className="text-ink-muted"> · {packCount(summary.packs)}</span>
        </p>
        <p className="mt-0.5 text-sm text-ink-muted">
          Asked for {momentName(summary.createdAt)}
        </p>
      </div>
      <ChevronRight
        aria-hidden="true"
        className="mt-0.5 size-4 shrink-0 text-ink-muted"
      />
    </div>
  );
}

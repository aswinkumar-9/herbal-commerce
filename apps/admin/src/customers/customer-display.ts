import { dayName } from '../stock/stock-display';
import type { CustomerQuery } from './customers-api';

// How the Customers pages word things (part 17A, ADR 0052).

export interface CustomerFilter {
  name: string;
  label: string;
  query: Omit<CustomerQuery, 'q' | 'after'>;
  summary: string;
  empty: { title: string; text: string };
}

// The chips above the list. All shows when none is chosen.
const ALL: CustomerFilter = {
  name: 'all',
  label: 'All',
  query: {},
  summary: 'Every customer, the newest first.',
  empty: {
    title: 'No customers yet',
    text: 'Customers appear here once they sign up on the website.',
  },
};

export const CUSTOMER_FILTERS: readonly CustomerFilter[] = [
  ALL,
  {
    name: 'disabled',
    label: 'Disabled',
    query: { status: 'DISABLED' },
    summary: 'Accounts a Super User disabled: they can’t sign in.',
    empty: {
      title: 'No disabled accounts',
      text: 'Every customer can sign in.',
    },
  },
];

export function customerFilter(name: string | null): CustomerFilter {
  return CUSTOMER_FILTERS.find((filter) => filter.name === name) ?? ALL;
}

// What the search box sends: 2 to 100 characters, spaces at the ends
// dropped. Anything shorter searches for nothing.
export const SEARCH_MAX = 100;

export function customerSearch(typed: string): string | undefined {
  const tidy = typed.trim();
  return tidy.length >= 2 && tidy.length <= SEARCH_MAX ? tidy : undefined;
}

// The day a moment fell on in India, such as "2 Nov 2026".
export function indiaDayName(at: string): string {
  return dayName(
    new Date(Date.parse(at) + 330 * 60_000).toISOString().slice(0, 10),
  );
}

export function orderCountName(count: number): string {
  if (count === 0) {
    return 'No orders';
  }
  return count === 1 ? '1 order' : `${count.toLocaleString('en-IN')} orders`;
}

// Why a Super User disables or enables an account: staff read it, the
// customer never does.
export const STATUS_REASON_MAX = 1000;
export const STATUS_REASON_RULE = 'Say why, in at most 1000 characters';

export function statusReason(typed: string): string | undefined {
  const tidy = typed.trim();
  return tidy.length > 0 && tidy.length <= STATUS_REASON_MAX ? tidy : undefined;
}

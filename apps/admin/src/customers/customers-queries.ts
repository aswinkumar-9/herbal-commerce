import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
} from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { getCustomer, listCustomers } from './customers-api';
import type { Customer, CustomerQuery } from './customers-api';

// Where the console keeps each customers answer.
export const customerKeys = {
  all: ['customers'] as const,
  list: (query: Omit<CustomerQuery, 'after'>) =>
    ['customers', 'list', query] as const,
  one: (id: string) => ['customers', 'customer', id] as const,
};

// The customers a page at a time. While another search or filter loads,
// the last list stays (isPlaceholderData says so).
export function useCustomerPages(query: Omit<CustomerQuery, 'after'>) {
  return useInfiniteQuery({
    queryKey: customerKeys.list(query),
    queryFn: ({ pageParam, signal }) =>
      listCustomers({ ...query, after: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextAfter ?? undefined,
    placeholderData: keepPreviousData,
  });
}

export function useCustomer(id: string) {
  return useQuery({
    queryKey: customerKeys.one(id),
    queryFn: ({ signal }) => getCustomer(id, signal),
  });
}

// A customer as the server now has them, after a Super User disabled or
// enabled the account: on their page at once, then the lists read again.
export function customerChanged(
  queryClient: QueryClient,
  saved: Customer,
): void {
  queryClient.setQueryData<Customer>(customerKeys.one(saved.id), saved);
  void queryClient.invalidateQueries({
    queryKey: customerKeys.all,
    predicate: (query) => query.queryKey[1] === 'list',
  });
}

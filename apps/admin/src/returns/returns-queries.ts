import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
} from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { REFRESH_MS, orderKeys } from '../orders/orders-queries';
import { stockKeys } from '../stock/stock-queries';
import {
  countToDecide,
  getReturn,
  listReturns,
  returnPhoto,
} from './returns-api';
import type { OrderReturn, PhotoSize, ReturnQuery } from './returns-api';

// Where the console keeps each returns answer.
export const returnKeys = {
  all: ['returns'] as const,
  list: (query: Omit<ReturnQuery, 'after'>) =>
    ['returns', 'list', query] as const,
  toDecide: () => ['returns', 'to-decide'] as const,
  one: (id: string) => ['returns', 'return', id] as const,
  photo: (id: string, place: number, size: PhotoSize) =>
    ['returns', 'photo', id, place, size] as const,
};

// The lists and the count, not a return's page or its photos.
const listsOnly = { queryKey: returnKeys.all, predicate: isList };
function isList(query: { queryKey: readonly unknown[] }): boolean {
  return query.queryKey[1] === 'list' || query.queryKey[1] === 'to-decide';
}

// The returns a page at a time, looking for new ones every minute. While
// another filter loads, the last list stays (isPlaceholderData says so).
export function useReturnPages(query: Omit<ReturnQuery, 'after'>) {
  return useInfiniteQuery({
    queryKey: returnKeys.list(query),
    queryFn: ({ pageParam, signal }) =>
      listReturns({ ...query, after: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextAfter ?? undefined,
    placeholderData: keepPreviousData,
    refetchInterval: REFRESH_MS,
  });
}

export function useReturn(id: string) {
  return useQuery({
    queryKey: returnKeys.one(id),
    queryFn: ({ signal }) => getReturn(id, signal),
  });
}

// How many returns wait to be decided, beside the Returns tab.
export function useToDecideCount() {
  return useQuery({
    queryKey: returnKeys.toDecide(),
    queryFn: ({ signal }) => countToDecide(signal),
    refetchInterval: REFRESH_MS,
  });
}

// A photo never changes: it is read once while the console is open.
export function useReturnPhoto(id: string, place: number, size: PhotoSize) {
  return useQuery({
    queryKey: returnKeys.photo(id, place, size),
    queryFn: ({ signal }) => returnPhoto(id, place, size, signal),
    staleTime: Infinity,
  });
}

// A return as the server now has it, after a step: on its page at once,
// then the lists and the count read again. So are its order's page and the
// refunds, as the money goes back from the order's payment, and the stock,
// as a check puts packs back on sale.
export function returnChanged(
  queryClient: QueryClient,
  saved: OrderReturn,
): void {
  queryClient.setQueryData<OrderReturn>(returnKeys.one(saved.id), saved);
  void queryClient.invalidateQueries(listsOnly);
  void queryClient.invalidateQueries({
    queryKey: orderKeys.order(saved.order.id),
  });
  void queryClient.invalidateQueries({ queryKey: orderKeys.allRefunds() });
  void queryClient.invalidateQueries({ queryKey: stockKeys.all });
}

// A step refused because the return moved on meanwhile, maybe by someone
// else: it and the lists are read again.
export function returnMovedOn(queryClient: QueryClient, id: string): void {
  void queryClient.invalidateQueries({ queryKey: returnKeys.one(id) });
  void queryClient.invalidateQueries(listsOnly);
}

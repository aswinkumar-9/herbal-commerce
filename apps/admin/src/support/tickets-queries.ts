import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
} from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { REFRESH_MS } from '../orders/orders-queries';
import { countWaiting, getTicket, listTickets } from './tickets-api';
import type { Ticket, TicketQuery } from './tickets-api';

// Where the console keeps each support answer.
export const ticketKeys = {
  all: ['tickets'] as const,
  list: (query: Omit<TicketQuery, 'after'>) =>
    ['tickets', 'list', query] as const,
  waiting: () => ['tickets', 'waiting'] as const,
  one: (id: string) => ['tickets', 'ticket', id] as const,
};

// The lists and the count, not a request's page.
const listsOnly = {
  queryKey: ticketKeys.all,
  predicate: (query: { queryKey: readonly unknown[] }) =>
    query.queryKey[1] === 'list' || query.queryKey[1] === 'waiting',
};

// The requests a page at a time, looking for new ones every minute. While
// another search or filter loads, the last list stays (isPlaceholderData
// says so).
export function useTicketPages(query: Omit<TicketQuery, 'after'>) {
  return useInfiniteQuery({
    queryKey: ticketKeys.list(query),
    queryFn: ({ pageParam, signal }) =>
      listTickets({ ...query, after: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextAfter ?? undefined,
    placeholderData: keepPreviousData,
    refetchInterval: REFRESH_MS,
  });
}

// A request, read again every minute: its customer may reply meanwhile.
export function useTicket(id: string) {
  return useQuery({
    queryKey: ticketKeys.one(id),
    queryFn: ({ signal }) => getTicket(id, signal),
    refetchInterval: REFRESH_MS,
  });
}

// How many requests wait for staff, beside Support in the menu.
export function useWaitingCount() {
  return useQuery({
    queryKey: ticketKeys.waiting(),
    queryFn: ({ signal }) => countWaiting(signal),
    refetchInterval: REFRESH_MS,
  });
}

// A request as the server now has it, after a reply or resolving: on its
// page at once, then the lists and the count read again.
export function ticketChanged(queryClient: QueryClient, saved: Ticket): void {
  queryClient.setQueryData<Ticket>(ticketKeys.one(saved.id), saved);
  void queryClient.invalidateQueries(listsOnly);
}

// A step refused because the request moved on meanwhile: it and the lists
// are read again.
export function ticketMovedOn(queryClient: QueryClient, id: string): void {
  void queryClient.invalidateQueries({ queryKey: ticketKeys.one(id) });
  void queryClient.invalidateQueries(listsOnly);
}

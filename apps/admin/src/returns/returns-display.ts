import type {
  ReturnCheck,
  ReturnLine,
  ReturnQuery,
  ReturnReason,
  ReturnStatus,
  TakenBatch,
} from './returns-api';

// How returns read on screen (part 16B, ADR 0051).

// Each step a return has reached: the tags, and the audit log's words.
export const RETURN_STATUS_NAMES: Record<ReturnStatus, string> = {
  REQUESTED: 'Asked for',
  ACCEPTED: 'Accepted',
  REFUSED: 'Refused',
  PICKUP_BOOKED: 'Pickup booked',
  RECEIVED: 'Arrived',
  REFUNDED: 'Money given back',
};

// Each step in its colour; the word says it too. Waiting for staff to act
// stands out.
export const RETURN_STATUS_STYLES: Record<ReturnStatus, string> = {
  REQUESTED: 'bg-warning-soft text-warning',
  ACCEPTED: 'bg-warning-soft text-warning',
  REFUSED: 'bg-surface-muted text-ink-muted',
  PICKUP_BOOKED: 'bg-primary-soft text-primary-strong',
  RECEIVED: 'bg-primary-soft text-primary-strong',
  REFUNDED: 'bg-primary-soft text-primary-strong',
};

export const RETURN_REASON_NAMES: Record<ReturnReason, string> = {
  DAMAGED: 'Arrived damaged',
  WRONG_ITEM: 'Wrong item',
  EXPIRED: 'Past its date',
};

export type ReturnFilterName =
  | 'to-decide'
  | 'to-collect'
  | 'collecting'
  | 'arrived'
  | 'refunded'
  | 'refused'
  | 'all';

export interface ReturnFilter {
  // In the address as ?show=…; the first is the default, with none.
  name: ReturnFilterName;
  label: string;
  query: Omit<ReturnQuery, 'after'>;
  // What the list holds, under the chips.
  summary: string;
  // When it holds nothing.
  empty: { title: string; text: string };
}

// What there is to decide: the list staff see first.
const TO_DECIDE: ReturnFilter = {
  name: 'to-decide',
  label: 'To decide',
  query: { status: 'REQUESTED', sort: 'oldest' },
  summary:
    'Returns customers asked for, waiting to be accepted or refused, the oldest first.',
  empty: {
    title: 'Nothing to decide',
    text: 'Every return asked for has been accepted or refused. New ones appear here by themselves.',
  },
};

// The work comes first, the oldest first, as it should be done in turn.
// What is done is newest first.
export const RETURN_FILTERS: readonly ReturnFilter[] = [
  TO_DECIDE,
  {
    name: 'to-collect',
    label: 'Pickup to book',
    query: { status: 'ACCEPTED', sort: 'oldest' },
    summary:
      'Accepted returns waiting for their courier pickup to be booked, the oldest first.',
    empty: {
      title: 'No pickup to book',
      text: 'Every accepted return has its pickup booked.',
    },
  },
  {
    name: 'collecting',
    label: 'Pickup booked',
    query: { status: 'PICKUP_BOOKED', sort: 'oldest' },
    summary:
      'Returns coming back with the courier, the oldest first. Check each when it arrives.',
    empty: {
      title: 'Nothing is coming back',
      text: 'No return is with a courier now.',
    },
  },
  {
    name: 'arrived',
    label: 'Arrived',
    query: { status: 'RECEIVED', sort: 'oldest' },
    summary:
      'Returns that arrived and were checked, waiting for a Super User to give the money back, the oldest first.',
    empty: {
      title: 'No money waits to go back',
      text: 'Every checked return has had its money given back.',
    },
  },
  {
    name: 'refunded',
    label: 'Money given back',
    query: { status: 'REFUNDED', sort: 'newest' },
    summary: 'Returns whose money has gone back, the newest first.',
    empty: {
      title: 'No money given back yet',
      text: 'Returns show here once a Super User gives their money back.',
    },
  },
  {
    name: 'refused',
    label: 'Refused',
    query: { status: 'REFUSED', sort: 'newest' },
    summary:
      'Returns refused, the newest first. Each customer was told why, by email and on their order.',
    empty: {
      title: 'No return refused',
      text: 'Returns refused show here, with why.',
    },
  },
  {
    name: 'all',
    label: 'All',
    query: { sort: 'newest' },
    summary: 'Every return, the newest first.',
    empty: {
      title: 'No returns yet',
      text: 'Returns show here as customers ask for them.',
    },
  },
];

// The filter in the address, or what there is to decide.
export function returnFilter(name: string | null): ReturnFilter {
  return RETURN_FILTERS.find((filter) => filter.name === name) ?? TO_DECIDE;
}

// "1 pack", "3 packs".
export function packCount(count: number): string {
  return count === 1 ? '1 pack' : `${count} packs`;
}

// Why a return is refused, as the API keeps it: the customer reads it.
export const REFUSAL_MAX = 1000;
export const REFUSAL_RULE =
  'Say why, in at most 1000 characters: the customer reads it';

export function refusalReason(typed: string): string | undefined {
  const tidy = typed.trim();
  return tidy.length > 0 && tidy.length <= REFUSAL_MAX ? tidy : undefined;
}

// The check when the parcel arrives (ADR 0051). For each line staff type
// how many packs arrived, and how many of those go back on sale into each
// batch that may take them: one the order took the line's packs from, with
// 6 months or more left. Every other pack that arrived is written off.

export const CHECK_NOTE_MAX = 1000;
export const CHECK_NOTE_RULE = 'Say it in at most 1000 characters';

export interface CheckValues {
  // By SKU: what was typed for how many arrived.
  arrived: Record<string, string>;
  // By onSaleKey: what was typed for each batch.
  onSale: Record<string, string>;
  note: string;
}

export const arrivedKey = (sku: string) => `arrived:${sku}`;
export const onSaleKey = (sku: string, batchNumber: string) =>
  `on-sale:${sku}:${batchNumber}`;

// The batches a line's packs may go back into.
export function sellableBatches(line: ReturnLine): TakenBatch[] {
  return line.batches.filter((batch) => batch.sellable && batch.packs > 0);
}

// The most one batch can take: what the order holds of it, and never more
// than were asked back.
export const mostOnSale = (line: ReturnLine, batch: TakenBatch) =>
  Math.min(batch.packs, line.packs);

const WHOLE = /^\d{1,4}$/;

// A box's whole number: an empty one is 0 where it may be left empty.
function wholeIn(typed: string | undefined): number | undefined {
  const tidy = (typed ?? '').trim();
  return WHOLE.test(tidy) ? Number(tidy) : undefined;
}

export function arrivedOf(values: CheckValues, line: ReturnLine) {
  const arrived = wholeIn(values.arrived[line.sku]);
  return arrived !== undefined && arrived <= line.packs ? arrived : undefined;
}

export function onSaleOf(values: CheckValues, line: ReturnLine): number {
  return sellableBatches(line).reduce((sum, batch) => {
    const typed = values.onSale[onSaleKey(line.sku, batch.batchNumber)] ?? '';
    return sum + (typed.trim() === '' ? 0 : (wholeIn(typed) ?? 0));
  }, 0);
}

// What is wrong with the check, by the key of its box, in the order of the
// boxes on screen: empty when it can be sent.
export function checkCount(
  lines: ReturnLine[],
  values: CheckValues,
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const line of lines) {
    const arrived = arrivedOf(values, line);
    if (arrived === undefined) {
      errors[arrivedKey(line.sku)] =
        `Type how many arrived, from 0 to ${line.packs}`;
    }
    const batches = sellableBatches(line);
    let typedWrong = false;
    for (const batch of batches) {
      const key = onSaleKey(line.sku, batch.batchNumber);
      const typed = (values.onSale[key] ?? '').trim();
      const most = mostOnSale(line, batch);
      const count = wholeIn(typed);
      if (typed !== '' && (count === undefined || count > most)) {
        errors[key] = `From 0 to ${most}, or leave it empty`;
        typedWrong = true;
      }
    }
    const first = batches[0];
    if (
      first &&
      !typedWrong &&
      arrived !== undefined &&
      onSaleOf(values, line) > arrived
    ) {
      errors[onSaleKey(line.sku, first.batchNumber)] =
        `Only ${packCount(arrived)} arrived: put no more than that back on sale`;
    }
  }
  if (values.note.trim().length > CHECK_NOTE_MAX) {
    errors.note = CHECK_NOTE_RULE;
  }
  return errors;
}

// The check as the API takes it: a checked one only (checkCount found
// nothing wrong).
export function toCheck(lines: ReturnLine[], values: CheckValues): ReturnCheck {
  const note = values.note.trim();
  return {
    lines: lines.map((line) => ({
      sku: line.sku,
      arrivedPacks: arrivedOf(values, line) ?? 0,
      backOnSale: sellableBatches(line).flatMap((batch) => {
        const typed =
          values.onSale[onSaleKey(line.sku, batch.batchNumber)] ?? '';
        const packs = wholeIn(typed) ?? 0;
        return packs > 0 ? [{ batchNumber: batch.batchNumber, packs }] : [];
      }),
    })),
    ...(note ? { note } : {}),
  };
}

import { describe, expect, it } from 'vitest';
import {
  CUSTOMER_FILTERS,
  customerFilter,
  customerSearch,
  indiaDayName,
  orderCountName,
  statusReason,
} from './customer-display';

describe('the customers pages’ words', () => {
  it('searches with 2 to 100 characters, without spaces at the ends', () => {
    expect(customerSearch('  asha ')).toBe('asha');
    expect(customerSearch('x'.repeat(100))).toHaveLength(100);
    for (const typed of ['', ' a ', 'x'.repeat(101)]) {
      expect(customerSearch(typed)).toBeUndefined();
    }
  });

  it('shows all customers unless the disabled ones are chosen', () => {
    expect(customerFilter(null)).toBe(CUSTOMER_FILTERS[0]);
    expect(customerFilter('nonsense').name).toBe('all');
    expect(customerFilter('disabled').query).toEqual({ status: 'DISABLED' });
  });

  it('counts orders and names the day in India', () => {
    expect(orderCountName(0)).toBe('No orders');
    expect(orderCountName(1)).toBe('1 order');
    expect(orderCountName(1200)).toBe('1,200 orders');
    // 23:30 in India on the 2nd is still the 2nd there.
    expect(indiaDayName('2026-11-02T18:00:00.000Z')).toBe('2 Nov 2026');
    expect(indiaDayName('2026-11-02T18:30:00.000Z')).toBe('3 Nov 2026');
  });

  it('needs a reason of 1 to 1000 characters to disable or enable', () => {
    expect(statusReason('  Stolen cards ')).toBe('Stolen cards');
    for (const typed of ['', '   ', 'x'.repeat(1001)]) {
      expect(statusReason(typed)).toBeUndefined();
    }
  });
});

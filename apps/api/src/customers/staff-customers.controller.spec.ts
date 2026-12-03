import type { AuditContext } from '../audit/audit-context';
import { STAFF_ONLY } from '../auth/staff-only.decorator';
import { SUPER_USER_ONLY } from '../auth/super-user-only.decorator';
import { StaffCustomersController } from './staff-customers.controller';
import type { StaffCustomersService } from './staff-customers.service';

const CUSTOMER_ID = '3c8e1f20-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
const CONTEXT: AuditContext = {
  actorId: 'staff-1',
  ip: '127.0.0.1',
  requestId: 'req-1',
};

function setup() {
  const customers = {
    list: jest.fn().mockResolvedValue({ customers: [], nextAfter: null }),
    view: jest.fn().mockResolvedValue({ id: CUSTOMER_ID }),
    setStatus: jest.fn().mockResolvedValue({ id: CUSTOMER_ID }),
  };
  const controller = new StaffCustomersController(
    customers as unknown as StaffCustomersService,
  );
  return { controller, customers };
}

describe('StaffCustomersController', () => {
  it('is for staff only, and only disabling or enabling for Super Users', () => {
    const handlers = StaffCustomersController.prototype as unknown as Record<
      string,
      object
    >;
    const superUserOnly = Object.getOwnPropertyNames(handlers).filter(
      (name) =>
        name !== 'constructor' &&
        Reflect.getMetadata(SUPER_USER_ONLY, handlers[name]) === true,
    );
    expect(Reflect.getMetadata(STAFF_ONLY, StaffCustomersController)).toBe(
      true,
    );
    expect(superUserOnly).toEqual(['setStatus']);
  });

  it('lists the customers as asked', async () => {
    const { controller, customers } = setup();
    const query = { limit: 50, q: 'asha', status: 'ACTIVE' as const };

    await expect(controller.list(query)).resolves.toEqual({
      customers: [],
      nextAfter: null,
    });
    expect(customers.list).toHaveBeenCalledWith(query);
  });

  it('shows one customer', async () => {
    const { controller, customers } = setup();

    await controller.view(CUSTOMER_ID);

    expect(customers.view).toHaveBeenCalledWith(CUSTOMER_ID);
  });

  it('disables or enables a customer with the reason and who asked', async () => {
    const { controller, customers } = setup();
    const body = { status: 'DISABLED' as const, reason: 'Stolen cards' };

    await controller.setStatus(CUSTOMER_ID, body, CONTEXT);

    expect(customers.setStatus).toHaveBeenCalledWith(
      CUSTOMER_ID,
      body,
      CONTEXT,
    );
  });
});

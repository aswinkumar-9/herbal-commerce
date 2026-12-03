import { StreamableFile } from '@nestjs/common';
import type { AuditContext } from '../audit/audit-context';
import type { AuthUser } from '../auth/auth-user';
import { STAFF_ONLY } from '../auth/staff-only.decorator';
import { SUPER_USER_ONLY } from '../auth/super-user-only.decorator';
import { StaffReturnsController } from './staff-returns.controller';
import type { StaffReturnsService } from './staff-returns.service';

const RETURN_ID = '6a1f2b3c-4d5e-4f60-8a7b-9c0d1e2f3a41';
const CONTEXT: AuditContext = {
  actorId: 'staff-1',
  ip: '127.0.0.1',
  requestId: 'req-1',
};

function setup() {
  const returns = {
    list: jest.fn().mockResolvedValue({ returns: [], nextAfter: null }),
    view: jest.fn().mockResolvedValue({ id: RETURN_ID }),
    photo: jest.fn().mockResolvedValue(Buffer.from('webp')),
    accept: jest.fn().mockResolvedValue({ id: RETURN_ID }),
    refuse: jest.fn().mockResolvedValue({ id: RETURN_ID }),
    bookPickup: jest.fn().mockResolvedValue({ id: RETURN_ID }),
    correctPickup: jest.fn().mockResolvedValue({ id: RETURN_ID }),
    receive: jest.fn().mockResolvedValue({ id: RETURN_ID }),
    refund: jest.fn().mockResolvedValue({ id: RETURN_ID }),
  };
  const controller = new StaffReturnsController(
    returns as unknown as StaffReturnsService,
  );
  return { controller, returns };
}

const staff = (role: AuthUser['role']): AuthUser =>
  ({ id: 'staff-1', sessionId: 'session-1', role }) as AuthUser;

describe('StaffReturnsController', () => {
  it('is for staff only, and only its refund for Super Users', () => {
    const methods = Object.getOwnPropertyNames(
      StaffReturnsController.prototype,
    ).filter((name) => name !== 'constructor');
    const superUserOnly = methods.filter((name) =>
      Reflect.getMetadata(
        SUPER_USER_ONLY,
        (StaffReturnsController.prototype as unknown as Record<string, object>)[
          name
        ],
      ),
    );

    expect(Reflect.getMetadata(STAFF_ONLY, StaffReturnsController)).toBe(true);
    expect(superUserOnly).toEqual(['refund']);
  });

  it('lists the returns as asked', async () => {
    const { controller, returns } = setup();
    const query = {
      limit: 50,
      status: 'REQUESTED' as const,
      sort: 'oldest' as const,
    };

    await controller.list(query);

    expect(returns.list).toHaveBeenCalledWith(query);
  });

  it("shows a Super User the return's money, and an Admin none", async () => {
    const { controller, returns } = setup();

    await controller.view(RETURN_ID, staff('SUPER_USER'));
    await controller.view(RETURN_ID, staff('ADMIN'));

    expect(returns.view.mock.calls).toEqual([
      [RETURN_ID, { withMoney: true }],
      [RETURN_ID, { withMoney: false }],
    ]);
  });

  it('sends a photo as a file, large unless small is asked for, and none outside places 1 to 3', async () => {
    const { controller, returns } = setup();

    await expect(
      controller.photo(RETURN_ID, 2, 'small'),
    ).resolves.toBeInstanceOf(StreamableFile);
    await controller.photo(RETURN_ID, 1, undefined);
    await controller.photo(RETURN_ID, 1, 'huge');
    await controller.photo(RETURN_ID, 4, undefined);
    await controller.photo(RETURN_ID, 0, undefined);

    expect(returns.photo.mock.calls).toEqual([
      [RETURN_ID, 2, 'small'],
      [RETURN_ID, 1, 'large'],
      [RETURN_ID, 1, 'large'],
      [RETURN_ID, 0, 'large'],
      [RETURN_ID, 0, 'large'],
    ]);
  });

  it('takes each step with the audit context, and answers the return as the caller may see it', async () => {
    const { controller, returns } = setup();
    const pickup = { courierName: 'Delhivery', trackingNumber: 'DLV99001' };
    const counted = {
      lines: [{ sku: 'ASH-60', arrivedPacks: 1, backOnSale: [] }],
    };

    await controller.accept(RETURN_ID, staff('ADMIN'), CONTEXT);
    await controller.refuse(
      RETURN_ID,
      { reason: 'No damage shows.' },
      staff('ADMIN'),
      CONTEXT,
    );
    await controller.bookPickup(RETURN_ID, pickup, staff('ADMIN'), CONTEXT);
    await controller.correctPickup(
      RETURN_ID,
      { trackingNumber: 'DLV99002' },
      staff('SUPER_USER'),
      CONTEXT,
    );
    await controller.receive(RETURN_ID, counted, staff('ADMIN'), CONTEXT);
    await controller.refund(RETURN_ID, staff('SUPER_USER'), CONTEXT);

    const admin = { withMoney: false };
    const superUser = { withMoney: true };
    expect(returns.accept).toHaveBeenCalledWith(RETURN_ID, CONTEXT, admin);
    expect(returns.refuse).toHaveBeenCalledWith(
      RETURN_ID,
      { reason: 'No damage shows.' },
      CONTEXT,
      admin,
    );
    expect(returns.bookPickup).toHaveBeenCalledWith(
      RETURN_ID,
      pickup,
      CONTEXT,
      admin,
    );
    expect(returns.correctPickup).toHaveBeenCalledWith(
      RETURN_ID,
      { trackingNumber: 'DLV99002' },
      CONTEXT,
      superUser,
    );
    expect(returns.receive).toHaveBeenCalledWith(
      RETURN_ID,
      counted,
      CONTEXT,
      admin,
    );
    expect(returns.refund).toHaveBeenCalledWith(RETURN_ID, CONTEXT, superUser);
  });
});

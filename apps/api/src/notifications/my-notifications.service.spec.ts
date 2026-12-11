import { PrismaService } from '../prisma/prisma.service';
import { MyNotificationsService } from './my-notifications.service';

const USER_ID = '3c8e1f20-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
const ORDER = {
  id: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
  reference: '7KQ2M9XDPA',
};
const TICKET = {
  id: '0b9c6a52-8e3d-4f71-a2c4-5d6e7f8a9b10',
  reference: 'S-7KQ2M9XD',
  subject: 'Where is my order?',
};
const at = (day: number, hour = 9) =>
  new Date(Date.UTC(2026, 11, day, hour, 0, 0));

// An order email as the query returns it.
function step(id: string, kind: string, createdAt: Date, more: object = {}) {
  return {
    id,
    kind,
    createdAt,
    order: ORDER,
    orderReturn: null,
    refund: null,
    ...more,
  };
}

function setup(seenAt: Date | null = null) {
  const prisma = {
    notification: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    supportMessage: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    notificationsSeen: {
      findUnique: jest
        .fn()
        .mockResolvedValue(seenAt === null ? null : { seenAt }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      create: jest.fn().mockResolvedValue({}),
    },
  };
  const service = new MyNotificationsService(
    prisma as unknown as PrismaService,
  );
  return { service, prisma };
}

describe('MyNotificationsService.list', () => {
  it('reads only the customer’s order steps, never a failed refund, and the shop’s replies to their requests', async () => {
    const { service, prisma } = setup();

    await service.list(USER_ID, { limit: 20 });

    expect(prisma.notification.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { kind: { not: 'REFUND_FAILED' }, order: { userId: USER_ID } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 20,
      }),
    );
    expect(prisma.supportMessage.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { fromStaff: true, ticket: { userId: USER_ID } },
        take: 20,
      }),
    );
    // A reply is told by its request, never its text or who wrote it.
    const { select } = prisma.supportMessage.findMany.mock.calls[0][0];
    expect(select).toEqual({
      id: true,
      createdAt: true,
      ticket: { select: { id: true, reference: true, subject: true } },
    });
  });

  it('puts both together, the newest first, as many as asked, saying which are new since last seen', async () => {
    const { service, prisma } = setup(at(3));
    prisma.notification.findMany.mockResolvedValueOnce([
      step('n3', 'ORDER_DELIVERED', at(5)),
      step('n2', 'REFUND_PROCESSED', at(2), { refund: { amountRupees: 498 } }),
      step('n1', 'ORDER_PAID', at(1)),
    ]);
    prisma.supportMessage.findMany.mockResolvedValueOnce([
      { id: 'm1', createdAt: at(4), ticket: TICKET },
    ]);
    prisma.notification.count.mockResolvedValueOnce(1);
    prisma.supportMessage.count.mockResolvedValueOnce(1);

    const page = await service.list(USER_ID, { limit: 3 });

    expect(page.notifications).toEqual([
      {
        id: 'n3',
        kind: 'ORDER_DELIVERED',
        at: at(5),
        unread: true,
        order: ORDER,
        orderReturn: null,
        refund: null,
        ticket: null,
      },
      {
        id: 'm1',
        kind: 'TICKET_REPLIED',
        at: at(4),
        unread: true,
        order: null,
        orderReturn: null,
        refund: null,
        ticket: TICKET,
      },
      {
        id: 'n2',
        kind: 'REFUND_PROCESSED',
        at: at(2),
        unread: false,
        order: ORDER,
        orderReturn: null,
        refund: { amountRupees: 498 },
        ticket: null,
      },
    ]);
    expect(page.unread).toBe(2);
    expect(page.seenAt).toEqual(at(3));
    // Only those after it are counted.
    expect(prisma.notification.count).toHaveBeenCalledWith({
      where: {
        kind: { not: 'REFUND_FAILED' },
        order: { userId: USER_ID },
        createdAt: { gt: at(3) },
      },
    });
  });

  it('counts every one as new for a customer who never opened them', async () => {
    const { service, prisma } = setup(null);
    prisma.notification.findMany.mockResolvedValueOnce([
      step('n1', 'ORDER_PAID', at(1)),
    ]);
    prisma.notification.count.mockResolvedValueOnce(1);

    const page = await service.list(USER_ID, { limit: 20 });

    expect(page.notifications[0]?.unread).toBe(true);
    expect(page.seenAt).toBeNull();
    expect(prisma.supportMessage.count).toHaveBeenCalledWith({
      where: {
        fromStaff: true,
        ticket: { userId: USER_ID },
        createdAt: undefined,
      },
    });
  });
});

describe('MyNotificationsService.markSeen', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: at(10) });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('moves seenAt on to the newest one shown, only if that is later', async () => {
    const { service, prisma } = setup(at(5));

    await expect(
      service.markSeen(USER_ID, { upTo: at(8).toISOString() }),
    ).resolves.toEqual({ unread: 0 });

    expect(prisma.notificationsSeen.updateMany).toHaveBeenCalledWith({
      where: { userId: USER_ID, seenAt: { lt: at(8) } },
      data: { seenAt: at(8) },
    });
    expect(prisma.notificationsSeen.create).not.toHaveBeenCalled();
  });

  it('counts a time still to come, or none, as now', async () => {
    const { service, prisma } = setup(at(5));

    await service.markSeen(USER_ID, { upTo: at(20).toISOString() });
    await service.markSeen(USER_ID, undefined);

    for (const [asked] of prisma.notificationsSeen.updateMany.mock.calls) {
      expect(asked.data).toEqual({ seenAt: at(10) });
    }
  });

  it('saves the first time, and leaves a later one another tab saved', async () => {
    const { service, prisma } = setup(null);
    prisma.notificationsSeen.updateMany.mockResolvedValue({ count: 0 });

    await service.markSeen(USER_ID, { upTo: at(8).toISOString() });
    expect(prisma.notificationsSeen.create).toHaveBeenCalledWith({
      data: { userId: USER_ID, seenAt: at(8) },
    });

    prisma.notificationsSeen.create.mockRejectedValueOnce({ code: 'P2002' });
    await expect(
      service.markSeen(USER_ID, { upTo: at(7).toISOString() }),
    ).resolves.toEqual({ unread: 0 });

    prisma.notificationsSeen.create.mockRejectedValueOnce(new Error('down'));
    await expect(service.markSeen(USER_ID, undefined)).rejects.toThrow('down');
  });
});

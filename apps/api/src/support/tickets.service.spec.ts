import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { PrismaService } from '../prisma/prisma.service';
import { TicketsService } from './tickets.service';

const USER_ID = '3c8e1f20-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
const TICKET_ID = '0b9c6a52-8e3d-4f71-a2c4-5d6e7f8a9b10';
const ORDER_ID = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const createdAt = new Date('2026-12-01T09:15:00.000Z');

// A request as the query returns it.
function stored(changes: object = {}) {
  return {
    id: TICKET_ID,
    reference: 'S-7KQ2M9XD',
    topic: 'ORDER',
    subject: 'Where is my order?',
    status: 'OPEN',
    createdAt,
    lastMessageAt: createdAt,
    resolvedAt: null,
    order: { id: ORDER_ID, reference: '7KQ2M9XDPA' },
    messages: [
      {
        id: 'm1',
        fromStaff: false,
        body: 'It was shipped a week ago.',
        createdAt,
      },
    ],
    ...changes,
  };
}

function setup() {
  const tx = {
    $queryRaw: jest
      .fn()
      .mockResolvedValue([{ status: 'OPEN', resolvedAt: null }]),
    order: { count: jest.fn().mockResolvedValue(1) },
    supportTicket: {
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn().mockResolvedValue({ id: TICKET_ID }),
      update: jest.fn().mockResolvedValue({}),
    },
    supportMessage: {
      count: jest.fn().mockResolvedValue(1),
      create: jest.fn().mockResolvedValue({}),
    },
  };
  const prisma = {
    supportTicket: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(stored()),
    },
    $transaction: jest.fn((run: (client: typeof tx) => unknown) => run(tx)),
  };
  const logger = { info: jest.fn() };
  const service = new TicketsService(
    prisma as unknown as PrismaService,
    logger as unknown as PinoLogger,
  );
  return { service, prisma, tx, logger };
}

const INPUT = {
  topic: 'ORDER' as const,
  orderId: ORDER_ID,
  subject: 'Where is my order?',
  message: 'It was shipped a week ago.',
};

describe('TicketsService.list and view', () => {
  it('lists only the customer’s own requests, the latest message first, with the next page', async () => {
    const { service, prisma } = setup();
    const { messages: _, ...row } = stored();
    prisma.supportTicket.findMany.mockResolvedValueOnce([
      row,
      { ...row, id: 't2' },
      { ...row, id: 't3' },
    ]);

    const page = await service.list(USER_ID, { limit: 2, after: 't0' });

    expect(prisma.supportTicket.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: USER_ID },
        orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
        take: 3,
        cursor: { id: 't0' },
        skip: 1,
      }),
    );
    expect(page.tickets.map((ticket) => ticket.id)).toEqual([TICKET_ID, 't2']);
    expect(page.tickets[0]).toStrictEqual({ ...row, replyUntil: null });
    expect(page.nextAfter).toBe('t2');
  });

  it('shows a request with its messages, never naming staff, and until when a resolved one may be answered', async () => {
    const { service, prisma } = setup();
    prisma.supportTicket.findFirst.mockResolvedValueOnce(
      stored({
        status: 'RESOLVED',
        resolvedAt: new Date('2026-12-02T10:00:00.000Z'),
      }),
    );

    const view = await service.view(USER_ID, TICKET_ID);

    expect(prisma.supportTicket.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: TICKET_ID, userId: USER_ID } }),
    );
    expect(view.replyUntil).toEqual(new Date('2026-12-16T10:00:00.000Z'));
    expect(view.messages).toEqual(stored().messages);
    const { select } = prisma.supportTicket.findFirst.mock.calls[0][0];
    expect(select.messages.select).toEqual({
      id: true,
      fromStaff: true,
      body: true,
      createdAt: true,
    });
  });

  it('answers 404 for a request that is not the customer’s', async () => {
    const { service, prisma } = setup();
    prisma.supportTicket.findFirst.mockResolvedValueOnce(null);

    await expect(service.view(USER_ID, TICKET_ID)).rejects.toThrow(
      new NotFoundException('Support request not found'),
    );
  });
});

describe('TicketsService.open', () => {
  it('opens a request with its first message, behind the account’s row lock', async () => {
    const { service, tx, logger } = setup();

    await expect(service.open(USER_ID, INPUT)).resolves.toMatchObject({
      id: TICKET_ID,
    });

    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.order.count).toHaveBeenCalledWith({
      where: { id: ORDER_ID, userId: USER_ID },
    });
    expect(tx.supportTicket.count).toHaveBeenCalledWith({
      where: { userId: USER_ID, status: { not: 'RESOLVED' } },
    });
    const { data } = tx.supportTicket.create.mock.calls[0][0];
    expect(data).toEqual({
      reference: expect.stringMatching(/^S-[A-Z2-9]{8}$/),
      userId: USER_ID,
      topic: 'ORDER',
      orderId: ORDER_ID,
      subject: 'Where is my order?',
      lastMessageAt: expect.any(Date),
      messages: {
        create: {
          fromStaff: false,
          body: 'It was shipped a week ago.',
          createdAt: data.lastMessageAt,
        },
      },
    });
    expect(logger.info).toHaveBeenCalledWith(
      { userId: USER_ID, ticketId: TICKET_ID },
      'Support request opened',
    );
  });

  it('opens one about no order', async () => {
    const { service, tx } = setup();
    const { orderId: _, ...general } = INPUT;

    await service.open(USER_ID, { ...general, topic: 'OTHER' });

    expect(tx.order.count).not.toHaveBeenCalled();
    expect(tx.supportTicket.create.mock.calls[0][0].data.orderId).toBe(null);
  });

  it('refuses an order that is not the customer’s, on orderId', async () => {
    const { service, tx } = setup();
    tx.order.count.mockResolvedValueOnce(0);

    const refused = service.open(USER_ID, INPUT);

    await expect(refused).rejects.toThrow(BadRequestException);
    await expect(refused).rejects.toMatchObject({
      response: {
        errors: [{ field: 'orderId', message: 'Choose one of your orders' }],
      },
    });
    expect(tx.supportTicket.create).not.toHaveBeenCalled();
  });

  it('refuses a sixth request not yet resolved', async () => {
    const { service, tx } = setup();
    tx.supportTicket.count.mockResolvedValueOnce(5);

    await expect(service.open(USER_ID, INPUT)).rejects.toMatchObject({
      response: {
        message: 'You have 5 open requests. Wait for one to be resolved first.',
        code: 'TOO_MANY_OPEN_TICKETS',
      },
    });
    expect(tx.supportTicket.create).not.toHaveBeenCalled();
  });
});

describe('TicketsService.reply', () => {
  it('adds the customer’s message and makes it staff’s turn, under the request’s row lock', async () => {
    const { service, tx } = setup();
    tx.$queryRaw.mockResolvedValueOnce([
      { status: 'ANSWERED', resolvedAt: null },
    ]);

    await service.reply(USER_ID, TICKET_ID, { message: 'Still not here.' });

    // The lock names the customer too.
    expect(tx.$queryRaw.mock.calls[0].slice(1)).toEqual([TICKET_ID, USER_ID]);
    expect(tx.supportMessage.create).toHaveBeenCalledWith({
      data: {
        ticketId: TICKET_ID,
        fromStaff: false,
        body: 'Still not here.',
        createdAt: expect.any(Date),
      },
    });
    expect(tx.supportTicket.update).toHaveBeenCalledWith({
      where: { id: TICKET_ID },
      data: {
        status: 'OPEN',
        lastMessageAt: expect.any(Date),
        resolvedAt: null,
        resolvedById: null,
      },
    });
  });

  it('opens a resolved request again within 14 days, and says so in the log', async () => {
    const { service, tx, logger } = setup();
    tx.$queryRaw.mockResolvedValueOnce([
      {
        status: 'RESOLVED',
        resolvedAt: new Date(Date.now() - 13 * 86_400_000),
      },
    ]);

    await service.reply(USER_ID, TICKET_ID, { message: 'It broke again.' });

    expect(tx.supportTicket.update).toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith(
      { userId: USER_ID, ticketId: TICKET_ID, reopened: true },
      'Support request replied to by its customer',
    );
  });

  it('refuses a request resolved 14 days ago or more', async () => {
    const { service, tx } = setup();
    tx.$queryRaw.mockResolvedValueOnce([
      {
        status: 'RESOLVED',
        resolvedAt: new Date(Date.now() - 14 * 86_400_000),
      },
    ]);

    await expect(
      service.reply(USER_ID, TICKET_ID, { message: 'Hello?' }),
    ).rejects.toMatchObject({
      response: {
        message:
          'This request was resolved more than 14 days ago. Start a new one.',
        code: 'TICKET_CLOSED',
      },
    });
    expect(tx.supportMessage.create).not.toHaveBeenCalled();
  });

  it('refuses a 51st message', async () => {
    const { service, tx } = setup();
    tx.supportMessage.count.mockResolvedValueOnce(50);

    await expect(
      service.reply(USER_ID, TICKET_ID, { message: 'One more thing' }),
    ).rejects.toThrow(ConflictException);
    expect(tx.supportMessage.create).not.toHaveBeenCalled();
  });

  it('answers 404 for a request that is not the customer’s', async () => {
    const { service, tx } = setup();
    tx.$queryRaw.mockResolvedValueOnce([]);

    await expect(
      service.reply(USER_ID, TICKET_ID, { message: 'Hello' }),
    ).rejects.toThrow(NotFoundException);
  });
});

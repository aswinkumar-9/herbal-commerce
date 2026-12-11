import { ConflictException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import { AuditService } from '../audit/audit.service';
import type { Env } from '../config/env';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { StaffTicketsService, ticketsFoundBy } from './staff-tickets.service';

const TICKET_ID = '0b9c6a52-8e3d-4f71-a2c4-5d6e7f8a9b10';
const CUSTOMER_ID = '3c8e1f20-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
const STAFF_ID = '5d1e8c2a-7b3f-4e9a-a1c6-2f8d0b4e7a93';
const createdAt = new Date('2026-12-01T09:15:00.000Z');
const context = { actorId: STAFF_ID, ip: '203.0.113.7', requestId: 'req-1' };
const STAFF = { id: STAFF_ID, fullName: 'Ravi Kumar' };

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
    answeredAt: null,
    resolvedAt: null,
    user: {
      id: CUSTOMER_ID,
      fullName: 'Asha Rao',
      email: 'asha.rao@example.com',
    },
    order: { id: 'o1', reference: '7KQ2M9XDPA', status: 'SHIPPED' },
    resolvedBy: null,
    messages: [
      { id: 'm1', fromStaff: false, staff: null, body: 'Where?', createdAt },
      {
        id: 'm2',
        fromStaff: true,
        staff: STAFF,
        body: 'On its way.',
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
      .mockResolvedValue([
        { status: 'OPEN', reference: 'S-7KQ2M9XD', userId: CUSTOMER_ID },
      ]),
    supportTicket: { update: jest.fn().mockResolvedValue({}) },
    supportMessage: {
      count: jest.fn().mockResolvedValue(1),
      create: jest.fn().mockResolvedValue({}),
    },
  };
  const prisma = {
    supportTicket: {
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn().mockResolvedValue(stored()),
    },
    user: {
      findFirst: jest.fn().mockResolvedValue({
        email: 'asha.rao@example.com',
        fullName: 'Asha Rao',
      }),
    },
    $transaction: jest.fn((run: (client: typeof tx) => unknown) => run(tx)),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const mail = { sendTicketReply: jest.fn().mockResolvedValue(undefined) };
  const config = { get: jest.fn().mockReturnValue('https://shop.example.com') };
  const logger = { info: jest.fn(), warn: jest.fn() };
  const service = new StaffTicketsService(
    prisma as unknown as PrismaService,
    audit as unknown as AuditService,
    mail as unknown as MailService,
    config as unknown as ConfigService<Env, true>,
    logger as unknown as PinoLogger,
  );
  return { service, prisma, tx, audit, mail, logger };
}

// Lets the email sent in the background go out.
const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('StaffTicketsService.list', () => {
  it('lists those waiting for staff the longest waiting first, with their customer and order', async () => {
    const { service, prisma } = setup();
    const { resolvedBy: _, messages: __, ...row } = stored();
    prisma.supportTicket.findMany.mockResolvedValueOnce([
      row,
      { ...row, id: 't2' },
    ]);

    const page = await service.list({ limit: 1, status: 'OPEN' });

    expect(prisma.supportTicket.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: 'OPEN', userId: undefined, OR: undefined },
        orderBy: [{ lastMessageAt: 'asc' }, { id: 'asc' }],
        take: 2,
      }),
    );
    const { user, ...rest } = row;
    expect(page).toStrictEqual({
      tickets: [{ ...rest, customer: user }],
      nextAfter: TICKET_ID,
    });
  });

  it('lists any other the latest message first, one customer’s or those a search finds', async () => {
    const { service, prisma } = setup();

    await service.list({
      limit: 50,
      q: 's-7kq2m9xd',
      customer: CUSTOMER_ID,
      after: 't0',
    });

    expect(prisma.supportTicket.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: undefined,
          userId: CUSTOMER_ID,
          OR: ticketsFoundBy('s-7kq2m9xd'),
        },
        orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
        cursor: { id: 't0' },
        skip: 1,
      }),
    );
  });
});

describe('ticketsFoundBy', () => {
  const words = [
    { subject: { contains: 'asha', mode: 'insensitive' } },
    { user: { fullName: { contains: 'asha', mode: 'insensitive' } } },
    { user: { email: { contains: 'asha', mode: 'insensitive' } } },
  ];

  it('finds by a part of the subject, or of the customer’s name or email', () => {
    expect(ticketsFoundBy('asha')).toEqual(words);
  });

  it('finds a request by its reference, and an order or a return by theirs, in any case', () => {
    expect(ticketsFoundBy('s-7kq2m9xd')).toContainEqual({
      reference: 'S-7KQ2M9XD',
    });
    expect(ticketsFoundBy('7kq2m9xdpa-r2')).toContainEqual({
      order: { reference: '7KQ2M9XDPA' },
    });
    expect(ticketsFoundBy('7KQ2M9XDPA')).toContainEqual({
      order: { reference: '7KQ2M9XDPA' },
    });
  });
});

describe('StaffTicketsService.view', () => {
  it('shows a request with its customer, its order and who on the staff wrote each reply', async () => {
    const { service } = setup();

    const view = await service.view(TICKET_ID);

    expect(view.customer).toEqual(stored().user);
    expect(view.order).toEqual({
      id: 'o1',
      reference: '7KQ2M9XDPA',
      status: 'SHIPPED',
    });
    expect(view.messages.map((message) => message.staff)).toEqual([
      null,
      STAFF,
    ]);
    expect(view.resolvedBy).toBe(null);
    expect(view).not.toHaveProperty('user');
  });

  it('answers 404 for an unknown request', async () => {
    const { service, prisma } = setup();
    prisma.supportTicket.findUnique.mockResolvedValueOnce(null);

    await expect(service.view(TICKET_ID)).rejects.toThrow(NotFoundException);
  });
});

describe('StaffTicketsService.reply', () => {
  it('adds the reply, makes it the customer’s turn, audits it without the text and emails the customer', async () => {
    const { service, tx, audit, mail, prisma } = setup();

    await service.reply(
      TICKET_ID,
      STAFF_ID,
      { message: 'On its way.' },
      context,
    );
    await settle();

    expect(tx.supportMessage.create).toHaveBeenCalledWith({
      data: {
        ticketId: TICKET_ID,
        fromStaff: true,
        staffId: STAFF_ID,
        body: 'On its way.',
      },
    });
    expect(tx.supportTicket.update).toHaveBeenCalledWith({
      where: { id: TICKET_ID },
      data: {
        status: 'ANSWERED',
        answeredAt: expect.any(Date),
        lastMessageAt: expect.any(Date),
      },
    });
    expect(audit.record).toHaveBeenCalledWith(tx, {
      ...context,
      action: 'ticket.replied',
      targetType: 'ticket',
      targetId: TICKET_ID,
      before: { status: 'OPEN' },
      after: { status: 'ANSWERED', reference: 'S-7KQ2M9XD' },
    });
    expect(prisma.user.findFirst).toHaveBeenCalledWith({
      where: { id: CUSTOMER_ID, status: { not: 'ERASED' } },
      select: { email: true, fullName: true },
    });
    expect(mail.sendTicketReply).toHaveBeenCalledWith(
      'asha.rao@example.com',
      'Asha Rao',
      'S-7KQ2M9XD',
      `https://shop.example.com/support/${TICKET_ID}`,
    );
  });

  it('refuses to reply to a resolved request: the customer opens it again', async () => {
    const { service, tx, audit, mail } = setup();
    tx.$queryRaw.mockResolvedValueOnce([
      { status: 'RESOLVED', reference: 'S-7KQ2M9XD', userId: CUSTOMER_ID },
    ]);

    await expect(
      service.reply(TICKET_ID, STAFF_ID, { message: 'Hi' }, context),
    ).rejects.toMatchObject({
      response: {
        message:
          'This request is resolved. The customer opens it again by replying.',
        code: 'TICKET_RESOLVED',
      },
    });
    expect(tx.supportMessage.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
    expect(mail.sendTicketReply).not.toHaveBeenCalled();
  });

  it('refuses a 51st message, and answers 404 for an unknown request', async () => {
    const { service, tx } = setup();
    tx.supportMessage.count.mockResolvedValueOnce(50);
    await expect(
      service.reply(TICKET_ID, STAFF_ID, { message: 'Hi' }, context),
    ).rejects.toThrow(ConflictException);

    tx.$queryRaw.mockResolvedValueOnce([]);
    await expect(
      service.reply(TICKET_ID, STAFF_ID, { message: 'Hi' }, context),
    ).rejects.toThrow(NotFoundException);
    expect(tx.supportMessage.create).not.toHaveBeenCalled();
  });

  it('keeps the reply when the email fails, and logs no address', async () => {
    const { service, mail, logger } = setup();
    mail.sendTicketReply.mockRejectedValueOnce(
      new Error('asha.rao@example.com'),
    );

    await service.reply(TICKET_ID, STAFF_ID, { message: 'Hi' }, context);
    await settle();

    expect(logger.warn).toHaveBeenCalledWith(
      { ticketId: TICKET_ID, errorName: 'Error' },
      'Failed to email a support reply',
    );
  });

  it('emails no one when the customer deleted their account meanwhile', async () => {
    const { service, prisma, mail } = setup();
    prisma.user.findFirst.mockResolvedValueOnce(null);

    await service.reply(TICKET_ID, STAFF_ID, { message: 'Hi' }, context);
    await settle();

    expect(mail.sendTicketReply).not.toHaveBeenCalled();
  });
});

describe('StaffTicketsService.resolve', () => {
  it('resolves a request, naming who, and audits it', async () => {
    const { service, tx, audit } = setup();
    tx.$queryRaw.mockResolvedValueOnce([
      { status: 'ANSWERED', reference: 'S-7KQ2M9XD' },
    ]);

    await service.resolve(TICKET_ID, STAFF_ID, context);

    expect(tx.supportTicket.update).toHaveBeenCalledWith({
      where: { id: TICKET_ID },
      data: {
        status: 'RESOLVED',
        resolvedAt: expect.any(Date),
        resolvedById: STAFF_ID,
      },
    });
    expect(audit.record).toHaveBeenCalledWith(tx, {
      ...context,
      action: 'ticket.resolved',
      targetType: 'ticket',
      targetId: TICKET_ID,
      before: { status: 'ANSWERED' },
      after: { status: 'RESOLVED', reference: 'S-7KQ2M9XD' },
    });
  });

  it('leaves one already resolved as it is, writing nothing to the audit log', async () => {
    const { service, tx, audit } = setup();
    tx.$queryRaw.mockResolvedValueOnce([
      { status: 'RESOLVED', reference: 'S-7KQ2M9XD' },
    ]);

    await expect(
      service.resolve(TICKET_ID, STAFF_ID, context),
    ).resolves.toMatchObject({ id: TICKET_ID });
    expect(tx.supportTicket.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown request', async () => {
    const { service, tx } = setup();
    tx.$queryRaw.mockResolvedValueOnce([]);

    await expect(service.resolve(TICKET_ID, STAFF_ID, context)).rejects.toThrow(
      NotFoundException,
    );
  });
});

import { NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { searchFor, StaffCustomersService } from './staff-customers.service';

const CUSTOMER_ID = '3c8e1f20-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
const AFTER = '0b9c6a52-8e3d-4f71-a2c4-5d6e7f8a9b10';
const createdAt = new Date('2026-11-02T09:15:00.000Z');
const disabledAt = new Date('2026-12-03T10:30:00.000Z');
const context = {
  actorId: '5d1e8c2a-7b3f-4e9a-a1c6-2f8d0b4e7a93',
  ip: '203.0.113.7',
  requestId: 'request-1',
};

const ADDRESS = {
  id: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
  fullName: 'Asha Rao',
  phone: '9845012345',
  line1: '12 MG Road',
  line2: null,
  city: 'Bengaluru',
  state: 'Karnataka',
  pincode: '560001',
  isDefault: true,
  createdAt,
  updatedAt: createdAt,
};

// A customer as the query returns them.
function stored(changes: object = {}) {
  return {
    id: CUSTOMER_ID,
    fullName: 'Asha Rao',
    email: 'asha.rao@example.com',
    status: 'ACTIVE',
    emailVerifiedAt: createdAt,
    createdAt,
    _count: { orders: 3 },
    addresses: [ADDRESS],
    ...changes,
  };
}

// The customer as staff see them in the list.
const SUMMARY = {
  id: CUSTOMER_ID,
  fullName: 'Asha Rao',
  email: 'asha.rao@example.com',
  status: 'ACTIVE',
  emailVerifiedAt: createdAt,
  createdAt,
  orderCount: 3,
};

function setup() {
  const tx = {
    user: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    session: { updateMany: jest.fn().mockResolvedValue({ count: 2 }) },
  };
  const prisma = {
    user: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(stored()),
    },
    auditLog: { findFirst: jest.fn().mockResolvedValue(null) },
    $transaction: jest.fn((run: (client: typeof tx) => unknown) => run(tx)),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const logger = { info: jest.fn() };
  const service = new StaffCustomersService(
    prisma as unknown as PrismaService,
    audit as unknown as AuditService,
    logger as unknown as PinoLogger,
  );
  return { service, prisma, tx, audit, logger };
}

describe('StaffCustomersService.list', () => {
  it('lists only customers, the newest first, with how many orders each placed, and the next page', async () => {
    const { service, prisma } = setup();
    const { addresses: _, ...row } = stored();
    prisma.user.findMany.mockResolvedValueOnce([
      row,
      { ...row, id: 'c2' },
      { ...row, id: 'c3' },
    ]);

    const page = await service.list({ limit: 2, after: AFTER });

    expect(page).toEqual({
      customers: [SUMMARY, { ...SUMMARY, id: 'c2' }],
      nextAfter: 'c2',
    });
    expect(prisma.user.findMany).toHaveBeenCalledWith({
      // Never an erased account (ADR 0053).
      where: { role: 'CUSTOMER', status: { not: 'ERASED' }, OR: undefined },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 3,
      cursor: { id: AFTER },
      skip: 1,
      select: {
        id: true,
        fullName: true,
        email: true,
        status: true,
        emailVerifiedAt: true,
        createdAt: true,
        _count: { select: { orders: true } },
      },
    });
  });

  it('finds customers by a search, those disabled or not, from the first page, and knows a full last page', async () => {
    const { service, prisma } = setup();

    const page = await service.list({
      limit: 50,
      q: 'asha',
      status: 'DISABLED',
    });

    expect(page).toEqual({ customers: [], nextAfter: null });
    const query = prisma.user.findMany.mock.calls[0][0];
    expect(query.where).toEqual({
      role: 'CUSTOMER',
      status: 'DISABLED',
      OR: searchFor('asha'),
    });
    expect(query).not.toHaveProperty('cursor');
    expect(query).not.toHaveProperty('skip');
  });
});

describe('searchFor', () => {
  const byNameOrEmail = (q: string) => [
    { fullName: { contains: q, mode: 'insensitive' } },
    { email: { contains: q, mode: 'insensitive' } },
  ];
  const byPhone = (digits: string) => [
    { addresses: { some: { phone: { contains: digits } } } },
    { orders: { some: { deliveryPhone: { contains: digits } } } },
  ];

  it('finds a part of a name or an email, in any case', () => {
    expect(searchFor('Asha')).toEqual(byNameOrEmail('Asha'));
    expect(searchFor('asha.rao@')).toEqual(byNameOrEmail('asha.rao@'));
  });

  it('finds a phone as addresses keep it, saved or on an order, from 4 digits', () => {
    expect(searchFor('+91 98450 12345')).toEqual([
      ...byNameOrEmail('+91 98450 12345'),
      ...byPhone('9845012345'),
    ]);
    expect(searchFor('098450-12345')).toEqual([
      ...byNameOrEmail('098450-12345'),
      ...byPhone('9845012345'),
    ]);
    expect(searchFor('2345')).toEqual([
      ...byNameOrEmail('2345'),
      ...byPhone('2345'),
    ]);
    // Too few digits, or more than a phone has.
    expect(searchFor('234')).toEqual(byNameOrEmail('234'));
    expect(searchFor('98450123456')).toEqual(byNameOrEmail('98450123456'));
  });

  it("finds an order's customer by its reference, or a return's, in any case", () => {
    expect(searchFor('7kq2m9xdpa')).toEqual([
      ...byNameOrEmail('7kq2m9xdpa'),
      { orders: { some: { reference: '7KQ2M9XDPA' } } },
    ]);
    expect(searchFor('7KQ2M9XDPA-R1')).toEqual([
      ...byNameOrEmail('7KQ2M9XDPA-R1'),
      { orders: { some: { reference: '7KQ2M9XDPA' } } },
    ]);
    // Not a reference: too short.
    expect(searchFor('7KQ2M9XDP')).toEqual(byNameOrEmail('7KQ2M9XDP'));
  });
});

describe('StaffCustomersService.view', () => {
  it('shows a customer with their saved addresses, the default first, and reads no audit log while active', async () => {
    const { service, prisma } = setup();

    await expect(service.view(CUSTOMER_ID)).resolves.toEqual({
      ...SUMMARY,
      addresses: [ADDRESS],
      disabled: null,
    });
    expect(prisma.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: CUSTOMER_ID, role: 'CUSTOMER', status: { not: 'ERASED' } },
        select: expect.objectContaining({
          addresses: {
            orderBy: [
              { isDefault: 'desc' },
              { createdAt: 'desc' },
              { id: 'desc' },
            ],
            select: expect.not.objectContaining({ userId: true }) as object,
          },
        }) as object,
      }),
    );
    expect(prisma.auditLog.findFirst).not.toHaveBeenCalled();
  });

  it('says when and why a disabled account was last disabled', async () => {
    const { service, prisma } = setup();
    prisma.user.findFirst.mockResolvedValue(stored({ status: 'DISABLED' }));
    prisma.auditLog.findFirst.mockResolvedValue({
      createdAt: disabledAt,
      after: { status: 'DISABLED', reason: 'Orders paid with stolen cards' },
    });

    await expect(service.view(CUSTOMER_ID)).resolves.toMatchObject({
      status: 'DISABLED',
      disabled: { at: disabledAt, reason: 'Orders paid with stolen cards' },
    });
    expect(prisma.auditLog.findFirst).toHaveBeenCalledWith({
      where: {
        action: 'customer.disabled',
        targetType: 'user',
        targetId: CUSTOMER_ID,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { createdAt: true, after: true },
    });
  });

  it('shows a disabled account without a reason when the audit log has none', async () => {
    const { service, prisma } = setup();
    prisma.user.findFirst.mockResolvedValue(stored({ status: 'DISABLED' }));

    await expect(service.view(CUSTOMER_ID)).resolves.toMatchObject({
      disabled: null,
    });

    prisma.auditLog.findFirst.mockResolvedValue({
      createdAt: disabledAt,
      after: { status: 'DISABLED' },
    });
    await expect(service.view(CUSTOMER_ID)).resolves.toMatchObject({
      disabled: { at: disabledAt, reason: null },
    });
  });

  it('answers 404 for an unknown ID, or one that is not a customer', async () => {
    const { service, prisma } = setup();
    prisma.user.findFirst.mockResolvedValue(null);

    await expect(service.view(CUSTOMER_ID)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('StaffCustomersService.setStatus', () => {
  it('disables only a customer, atomically, ends all their sessions and records why in the same transaction', async () => {
    const { service, prisma, tx, audit, logger } = setup();
    prisma.user.findFirst.mockResolvedValue(stored({ status: 'DISABLED' }));
    prisma.auditLog.findFirst.mockResolvedValue({
      createdAt: disabledAt,
      after: { status: 'DISABLED', reason: 'Orders paid with stolen cards' },
    });

    await expect(
      service.setStatus(
        CUSTOMER_ID,
        { status: 'DISABLED', reason: 'Orders paid with stolen cards' },
        context,
      ),
    ).resolves.toMatchObject({
      id: CUSTOMER_ID,
      status: 'DISABLED',
      disabled: { at: disabledAt, reason: 'Orders paid with stolen cards' },
    });

    expect(tx.user.updateMany).toHaveBeenCalledWith({
      // An erased account is never brought back (ADR 0053).
      where: {
        id: CUSTOMER_ID,
        role: 'CUSTOMER',
        status: { notIn: ['DISABLED', 'ERASED'] },
      },
      data: { status: 'DISABLED' },
    });
    expect(tx.session.updateMany).toHaveBeenCalledWith({
      where: { userId: CUSTOMER_ID, revokedAt: null },
      data: { revokedAt: expect.any(Date) as Date },
    });
    expect(audit.record).toHaveBeenCalledWith(tx, {
      ...context,
      action: 'customer.disabled',
      targetType: 'user',
      targetId: CUSTOMER_ID,
      before: { status: 'ACTIVE' },
      after: { status: 'DISABLED', reason: 'Orders paid with stolen cards' },
    });
    expect(logger.info).toHaveBeenCalledWith(
      { userId: CUSTOMER_ID, actorId: context.actorId, status: 'DISABLED' },
      'Customer status changed',
    );
  });

  it('enables a customer without touching sessions, and records why', async () => {
    const { service, tx, audit } = setup();

    await expect(
      service.setStatus(
        CUSTOMER_ID,
        { status: 'ACTIVE', reason: 'The bank cleared the payments' },
        context,
      ),
    ).resolves.toMatchObject({ status: 'ACTIVE', disabled: null });

    expect(tx.user.updateMany).toHaveBeenCalledWith({
      where: {
        id: CUSTOMER_ID,
        role: 'CUSTOMER',
        status: { notIn: ['ACTIVE', 'ERASED'] },
      },
      data: { status: 'ACTIVE' },
    });
    expect(tx.session.updateMany).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        action: 'customer.enabled',
        before: { status: 'DISABLED' },
        after: { status: 'ACTIVE', reason: 'The bank cleared the payments' },
      }),
    );
  });

  it('changes and records nothing when the account already has that status', async () => {
    const { service, tx, audit, logger } = setup();
    tx.user.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.setStatus(
        CUSTOMER_ID,
        { status: 'ACTIVE', reason: 'Twice' },
        context,
      ),
    ).resolves.toMatchObject({ id: CUSTOMER_ID, status: 'ACTIVE' });

    expect(tx.session.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
    expect(logger.info).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown ID, or a staff account, and records nothing', async () => {
    const { service, prisma, tx, audit } = setup();
    tx.user.updateMany.mockResolvedValue({ count: 0 });
    prisma.user.findFirst.mockResolvedValue(null);

    await expect(
      service.setStatus(
        CUSTOMER_ID,
        { status: 'DISABLED', reason: 'Why' },
        context,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.session.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });
});

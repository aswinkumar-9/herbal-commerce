import {
  BadRequestException,
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { AuditContext } from '../audit/audit-context';
import { AuditService } from '../audit/audit.service';
import { LoginAttemptsService } from '../auth/login-attempts.service';
import { PasswordService } from '../auth/password.service';
import { RetryLaterException } from '../common/retry-later.exception';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { AccountErasureService } from './account-erasure.service';

const USER_ID = '3c8e1f20-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
const CONTEXT: AuditContext = {
  actorId: USER_ID,
  ip: '203.0.113.7',
  requestId: 'req-1',
};
const input = { password: 'the-current-password-1' };
const customer = {
  email: 'asha@example.com',
  fullName: 'Asha Rao',
  passwordHash: '$argon2id$current-hash',
};

function setup({ orders = 2 } = {}) {
  const open = {
    orders: [] as { reference: string }[],
    returns: [] as { reference: string }[],
    refunds: [] as { reference: string }[],
  };
  const tx = {
    cart: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
    order: {
      // The open orders, or the orders whose refunds are open.
      findMany: jest.fn((query: { where: { payment?: unknown } }) =>
        Promise.resolve(query.where.payment ? open.refunds : open.orders),
      ),
      count: jest.fn().mockResolvedValue(orders),
    },
    orderReturn: { findMany: jest.fn(() => Promise.resolve(open.returns)) },
    session: { deleteMany: jest.fn().mockResolvedValue({ count: 2 }) },
    emailVerificationToken: {
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    passwordResetToken: {
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    address: { deleteMany: jest.fn().mockResolvedValue({ count: 3 }) },
    supportTicket: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
    notificationsSeen: {
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    user: {
      update: jest.fn().mockResolvedValue({}),
      delete: jest.fn().mockResolvedValue({}),
    },
  };
  const prisma = {
    user: { findFirst: jest.fn().mockResolvedValue(customer) },
    $transaction: jest.fn((run: (client: typeof tx) => unknown) => run(tx)),
  };
  const passwords = { verify: jest.fn().mockResolvedValue(true) };
  const attempts = {
    check: jest.fn().mockResolvedValue(undefined),
    failed: jest.fn().mockResolvedValue(undefined),
    succeeded: jest.fn().mockResolvedValue(undefined),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const mail = {
    sendAccountErasedNotice: jest.fn().mockResolvedValue(undefined),
  };
  const logger = { info: jest.fn(), warn: jest.fn() };
  const service = new AccountErasureService(
    prisma as unknown as PrismaService,
    passwords as unknown as PasswordService,
    attempts as unknown as LoginAttemptsService,
    audit as unknown as AuditService,
    mail as unknown as MailService,
    logger as unknown as PinoLogger,
  );
  return {
    service,
    prisma,
    tx,
    open,
    passwords,
    attempts,
    audit,
    mail,
    logger,
  };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('AccountErasureService.erase', () => {
  it('erases the person of an account with orders and keeps the orders, tied to an account with only its ID', async () => {
    const { service, prisma, tx, passwords } = setup();

    await expect(service.erase(USER_ID, input, CONTEXT)).resolves.toBe(
      undefined,
    );

    // Only a live customer's own account.
    expect(prisma.user.findFirst).toHaveBeenCalledWith({
      where: { id: USER_ID, role: 'CUSTOMER', status: { not: 'ERASED' } },
      select: { email: true, fullName: true, passwordHash: true },
    });
    expect(passwords.verify).toHaveBeenCalledWith(
      customer.passwordHash,
      input.password,
    );
    const byUser = { where: { userId: USER_ID } };
    expect(tx.session.deleteMany).toHaveBeenCalledWith(byUser);
    expect(tx.emailVerificationToken.deleteMany).toHaveBeenCalledWith(byUser);
    expect(tx.passwordResetToken.deleteMany).toHaveBeenCalledWith(byUser);
    expect(tx.address.deleteMany).toHaveBeenCalledWith(byUser);
    expect(tx.cart.deleteMany).toHaveBeenCalledWith(byUser);
    expect(tx.supportTicket.deleteMany).toHaveBeenCalledWith(byUser);
    expect(tx.notificationsSeen.deleteMany).toHaveBeenCalledWith(byUser);
    expect(tx.user.update).toHaveBeenCalledWith({
      where: { id: USER_ID },
      data: {
        status: 'ERASED',
        erasedAt: expect.any(Date) as Date,
        email: null,
        passwordHash: null,
        fullName: null,
      },
    });
    expect(tx.user.delete).not.toHaveBeenCalled();
  });

  it('deletes the account outright when no order points at it', async () => {
    const { service, tx, audit } = setup({ orders: 0 });

    await service.erase(USER_ID, input, CONTEXT);

    expect(tx.user.delete).toHaveBeenCalledWith({ where: { id: USER_ID } });
    expect(tx.user.update).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ after: { ordersKept: 0 } }),
    );
  });

  it('locks the cart, then the account, before looking for anything open, as placing an order does', async () => {
    const { service, tx } = setup();

    await service.erase(USER_ID, input, CONTEXT);

    expect(tx.cart.updateMany).toHaveBeenCalledWith({
      where: { userId: USER_ID },
      data: { updatedAt: expect.any(Date) as Date },
    });
    const [sql, ...values] = tx.$queryRaw.mock.calls[0] as [
      TemplateStringsArray,
      ...unknown[],
    ];
    expect(sql.join('$')).toBe(
      'SELECT 1 FROM "users" WHERE "id" = $::uuid FOR UPDATE',
    );
    expect(values).toEqual([USER_ID]);
    const order = (mock: jest.Mock) => mock.mock.invocationCallOrder[0] ?? 0;
    expect(order(tx.cart.updateMany)).toBeLessThan(order(tx.$queryRaw));
    expect(order(tx.$queryRaw)).toBeLessThan(order(tx.order.findMany));
    expect(order(tx.order.findMany)).toBeLessThan(order(tx.session.deleteMany));
  });

  it('records it in the same transaction with nothing of the person, not even their IP address', async () => {
    const { service, tx, audit } = setup();

    await service.erase(USER_ID, input, CONTEXT);

    expect(audit.record).toHaveBeenCalledWith(tx, {
      actorId: USER_ID,
      requestId: 'req-1',
      action: 'customer.erased',
      targetType: 'user',
      targetId: USER_ID,
      after: { ordersKept: 2 },
    });
  });

  it('sends a last email to the address it had, clears the failed sign-ins and logs no address', async () => {
    const { service, attempts, mail, logger } = setup();

    await service.erase(USER_ID, input, CONTEXT);

    expect(mail.sendAccountErasedNotice).toHaveBeenCalledWith(
      customer.email,
      customer.fullName,
    );
    expect(attempts.succeeded).toHaveBeenCalledWith(customer.email, CONTEXT.ip);
    expect(logger.info).toHaveBeenCalledWith(
      { userId: USER_ID, ordersKept: 2 },
      'Account erased',
    );
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain('asha');
  });

  it('is done even when the last email fails, and says so in the log', async () => {
    const { service, mail, logger } = setup();
    mail.sendAccountErasedNotice.mockRejectedValueOnce(new TypeError('down'));

    await expect(service.erase(USER_ID, input, CONTEXT)).resolves.toBe(
      undefined,
    );
    await flush();

    expect(logger.warn).toHaveBeenCalledWith(
      { errorName: 'TypeError', userId: USER_ID },
      'Failed to send the account erased notice',
    );
  });

  it('refuses while an order, a return or a refund is still open, naming each, and changes nothing', async () => {
    const { service, tx, open, audit, mail } = setup();
    open.orders = [{ reference: '7KQ2M9XDPA' }];
    open.returns = [{ reference: 'B3HW8N2QZT-R1' }];
    open.refunds = [{ reference: 'C4JX9P3RAU' }];

    const refusal = service.erase(USER_ID, input, CONTEXT);

    await expect(refusal).rejects.toBeInstanceOf(ConflictException);
    await expect(refusal).rejects.toMatchObject({
      response: {
        message:
          'Your account cannot be deleted yet: an order, a return or a refund is still open.',
        code: 'ACCOUNT_STILL_OPEN',
        open: {
          orders: ['7KQ2M9XDPA'],
          returns: ['B3HW8N2QZT-R1'],
          refunds: ['C4JX9P3RAU'],
        },
      },
    });
    expect(tx.session.deleteMany).not.toHaveBeenCalled();
    expect(tx.user.update).not.toHaveBeenCalled();
    expect(tx.user.delete).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
    expect(mail.sendAccountErasedNotice).not.toHaveBeenCalled();
  });

  it('counts as open an order not yet delivered, a return being handled, and money on its way back or owed by hand', async () => {
    const { service, tx, open } = setup();
    open.orders = [{ reference: '7KQ2M9XDPA' }];

    await expect(service.erase(USER_ID, input, CONTEXT)).rejects.toThrow(
      ConflictException,
    );

    const byReference = { reference: 'asc' };
    const select = { reference: true };
    expect(tx.order.findMany).toHaveBeenCalledWith({
      where: {
        userId: USER_ID,
        status: { in: ['PENDING_PAYMENT', 'PAID', 'PACKED', 'SHIPPED'] },
      },
      orderBy: byReference,
      select,
    });
    expect(tx.orderReturn.findMany).toHaveBeenCalledWith({
      where: {
        order: { userId: USER_ID },
        status: { in: ['REQUESTED', 'ACCEPTED', 'PICKUP_BOOKED', 'RECEIVED'] },
      },
      orderBy: byReference,
      select,
    });
    expect(tx.order.findMany).toHaveBeenCalledWith({
      where: {
        userId: USER_ID,
        payment: {
          refunds: {
            some: {
              OR: [
                { status: { in: ['REQUESTED', 'PENDING'] } },
                { status: 'FAILED', givenBackAt: null },
              ],
            },
          },
        },
      },
      orderBy: byReference,
      select,
    });
  });

  it('refuses a wrong password, counting it against the sign-in limits, and changes nothing', async () => {
    const { service, prisma, passwords, attempts, mail, logger } = setup();
    passwords.verify.mockResolvedValueOnce(false);

    await expect(service.erase(USER_ID, input, CONTEXT)).rejects.toThrow(
      new BadRequestException('The password is wrong.'),
    );

    expect(attempts.failed).toHaveBeenCalledWith(
      customer.email,
      CONTEXT.ip,
      USER_ID,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(mail.sendAccountErasedNotice).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      { userId: USER_ID, reason: 'wrong_password' },
      'Account erasure refused',
    );
  });

  it('checks no password while too many recent tries failed', async () => {
    const { service, passwords, attempts } = setup();
    attempts.check.mockRejectedValueOnce(
      new RetryLaterException(429, 'Too many attempts', 'RATE_LIMITED', 900),
    );

    await expect(service.erase(USER_ID, input, CONTEXT)).rejects.toThrow(
      RetryLaterException,
    );
    expect(attempts.check).toHaveBeenCalledWith(customer.email, CONTEXT.ip);
    expect(passwords.verify).not.toHaveBeenCalled();
  });

  it('answers 401 when the account is gone or erased since the token was issued', async () => {
    const { service, prisma, passwords } = setup();
    prisma.user.findFirst.mockResolvedValueOnce(null);

    await expect(service.erase(USER_ID, input, CONTEXT)).rejects.toThrow(
      new UnauthorizedException('Invalid or expired access token'),
    );
    expect(passwords.verify).not.toHaveBeenCalled();
  });
});

import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AuditContext } from '../audit/audit-context';
import { AuditService } from '../audit/audit.service';
import { live } from '../auth/live-account';
import { LoginAttemptsService } from '../auth/login-attempts.service';
import { PasswordService } from '../auth/password.service';
import type {
  OrderStatus,
  Prisma,
  RefundStatus,
  ReturnStatus,
} from '../generated/prisma/client';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import type { EraseAccountInput } from './account-erasure.schemas';

const WRONG_PASSWORD = 'The password is wrong.';
const STILL_OPEN =
  'Your account cannot be deleted yet: an order, a return or a refund is still open.';

// What keeps an account from being erased: an order not yet delivered,
// paid or waiting for its payment; a return still being handled; money on
// its way back, or a refund that failed and was not given back by hand.
const OPEN_ORDERS: OrderStatus[] = [
  'PENDING_PAYMENT',
  'PAID',
  'PACKED',
  'SHIPPED',
];
const OPEN_RETURNS: ReturnStatus[] = [
  'REQUESTED',
  'ACCEPTED',
  'PICKUP_BOOKED',
  'RECEIVED',
];
const OPEN_REFUNDS: RefundStatus[] = ['REQUESTED', 'PENDING'];

// What is still open, by the references the customer sees: orders, returns,
// and the orders whose refunds are.
export interface StillOpen {
  orders: string[];
  returns: string[];
  refunds: string[];
}

// A customer deletes their own account (part 17B, ADR 0053), as the DPDP
// Act lets them. The person is erased: their name, email, password,
// sessions, links, saved addresses and cart. Their orders, payments and
// returns are kept for the tax records, with the delivery name, address and
// phone copied on them, tied to an account that keeps only its ID. With no
// orders, nothing is kept at all. The same email may sign up again.
@Injectable()
export class AccountErasureService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly attempts: LoginAttemptsService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    @InjectPinoLogger(AccountErasureService.name)
    private readonly logger: PinoLogger,
  ) {}

  async erase(
    userId: string,
    input: EraseAccountInput,
    context: AuditContext,
  ): Promise<void> {
    const user = live(
      await this.prisma.user.findFirst({
        where: { id: userId, role: 'CUSTOMER', status: { not: 'ERASED' } },
        select: { email: true, fullName: true, passwordHash: true },
      }),
    );
    if (!user) {
      // The account was erased after the token was issued.
      throw new UnauthorizedException('Invalid or expired access token');
    }

    // The password is guessed against the same limits as the login, so a
    // stolen access token gives no faster way to find it.
    const ip = context.ip ?? 'unknown';
    await this.attempts.check(user.email, ip);
    if (!(await this.passwords.verify(user.passwordHash, input.password))) {
      this.logger.warn(
        { userId, reason: 'wrong_password' },
        'Account erasure refused',
      );
      await this.attempts.failed(user.email, ip, userId);
      throw new BadRequestException(WRONG_PASSWORD);
    }

    const now = new Date();
    const ordersKept = await this.prisma.$transaction(async (tx) => {
      // Locked in the order placing an order locks them, the cart first:
      // an order, a cart or an address being saved for this account at
      // the same moment either comes first and is seen below, or waits and
      // then finds the account gone.
      await tx.cart.updateMany({
        where: { userId },
        data: { updatedAt: now },
      });
      await tx.$queryRaw`SELECT 1 FROM "users" WHERE "id" = ${userId}::uuid FOR UPDATE`;
      const open = await this.stillOpen(tx, userId);
      if (open) {
        this.logger.info({ userId }, 'Account erasure refused: still open');
        throw new ConflictException({
          message: STILL_OPEN,
          code: 'ACCOUNT_STILL_OPEN',
          open,
        });
      }

      // Refresh tokens and cart lines go with their session and cart.
      await tx.session.deleteMany({ where: { userId } });
      await tx.emailVerificationToken.deleteMany({ where: { userId } });
      await tx.passwordResetToken.deleteMany({ where: { userId } });
      await tx.address.deleteMany({ where: { userId } });
      await tx.cart.deleteMany({ where: { userId } });
      // And their support requests, with every message (part 18A).
      await tx.supportTicket.deleteMany({ where: { userId } });
      // And when they last opened their notifications (part 18B).
      await tx.notificationsSeen.deleteMany({ where: { userId } });
      const orders = await tx.order.count({ where: { userId } });
      if (orders === 0) {
        await tx.user.delete({ where: { id: userId } });
      } else {
        await tx.user.update({
          where: { id: userId },
          data: {
            status: 'ERASED',
            erasedAt: now,
            email: null,
            passwordHash: null,
            fullName: null,
          },
        });
      }
      // Nothing of the person, not even the address they asked from.
      await this.audit.record(tx, {
        actorId: context.actorId,
        requestId: context.requestId,
        action: 'customer.erased',
        targetType: 'user',
        targetId: userId,
        after: { ordersKept: orders },
      });
      return orders;
    });

    await this.attempts.succeeded(user.email, ip);
    this.logger.info({ userId, ordersKept }, 'Account erased');
    void this.notifyErased(user.email, user.fullName, userId);
  }

  // Null when nothing is open.
  private async stillOpen(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<StillOpen | null> {
    const byReference = { reference: 'asc' } as const;
    const [orders, returns, refunds] = await Promise.all([
      tx.order.findMany({
        where: { userId, status: { in: OPEN_ORDERS } },
        orderBy: byReference,
        select: { reference: true },
      }),
      tx.orderReturn.findMany({
        where: { order: { userId }, status: { in: OPEN_RETURNS } },
        orderBy: byReference,
        select: { reference: true },
      }),
      tx.order.findMany({
        where: {
          userId,
          payment: {
            refunds: {
              some: {
                OR: [
                  { status: { in: OPEN_REFUNDS } },
                  { status: 'FAILED', givenBackAt: null },
                ],
              },
            },
          },
        },
        orderBy: byReference,
        select: { reference: true },
      }),
    ]);
    if (orders.length + returns.length + refunds.length === 0) {
      return null;
    }
    const references = (rows: { reference: string }[]) =>
      rows.map((row) => row.reference);
    return {
      orders: references(orders),
      returns: references(returns),
      refunds: references(refunds),
    };
  }

  // Runs in the background, so a mail failure can never undo the erasure.
  // The address is used this once, and kept nowhere.
  private async notifyErased(
    email: string,
    fullName: string,
    userId: string,
  ): Promise<void> {
    try {
      await this.mail.sendAccountErasedNotice(email, fullName);
    } catch (error) {
      this.logger.warn(
        { errorName: error instanceof Error ? error.name : 'unknown', userId },
        'Failed to send the account erased notice',
      );
    }
  }
}

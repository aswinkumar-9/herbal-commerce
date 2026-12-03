import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { z } from 'zod';
import type { AuditContext } from '../audit/audit-context';
import { AuditService } from '../audit/audit.service';
import { live } from '../auth/live-account';
import type { Prisma } from '../generated/prisma/client';
import type {
  PaymentMethod,
  RefundReason,
  RefundStatus,
} from '../generated/prisma/enums';
import {
  NotificationsService,
  type RefundNotificationKind,
} from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import type { GivenBackInput, RefundListQuery } from './payments.schemas';
import {
  RazorpayError,
  RazorpayGateway,
  type RazorpayOrder,
  type RazorpayPayment,
  type RazorpayRefund,
} from './razorpay.gateway';

// What a payment is for: one of our orders, its reference and its total.
export interface PayableOrder {
  orderId: string;
  reference: string;
  amountRupees: number;
}

// Our payment for an order: the Razorpay order it is paid through.
export interface PaymentRecord {
  id: string;
  orderId: string;
  amountRupees: number;
}

// What our payment knows of one Razorpay payment, read in the transaction
// that settles it: which Razorpay payment paid it, if one has, and whether
// this one is being given back.
export interface SettlementState {
  paidBy: string | null;
  refunded: boolean;
}

// What an order shows of its payment: when it was paid, and any money
// given back, with why and how far along it is. Razorpay's IDs stay inside.
export interface PaymentSummary {
  paidAt: Date | null;
  refunds: {
    amountRupees: number;
    reason: RefundReason;
    status: RefundStatus;
    createdAt: Date;
    // A failed refund a Super User gave back by hand (ADR 0038).
    givenBackAt: Date | null;
  }[];
}

// A refund as Super Users see it, with Razorpay's IDs, to find it in the
// Razorpay dashboard (ADR 0028).
export interface StaffRefund {
  id: string;
  razorpayPaymentId: string;
  razorpayRefundId: string | null;
  amountRupees: number;
  reason: RefundReason;
  status: RefundStatus;
  createdAt: Date;
  updatedAt: Date;
  // A failed refund a Super User gave back by hand (ADR 0038): when, how,
  // and who.
  givenBackAt: Date | null;
  givenBackNote: string | null;
  givenBackBy: { id: string; fullName: string } | null;
}

// A refund in the Super Users' list, naming its order (ADR 0037).
export type ListedRefund = StaffRefund & {
  orderId: string;
  orderReference: string;
};

// An order's payment as Super Users see it: Razorpay's IDs, and every
// refund (ADR 0028).
export interface StaffPayment {
  razorpayOrderId: string;
  razorpayPaymentId: string | null;
  amountRupees: number;
  paidAt: Date | null;
  createdAt: Date;
  refunds: StaffRefund[];
}

const STAFF_REFUND_FIELDS = {
  id: true,
  razorpayPaymentId: true,
  razorpayRefundId: true,
  amountRupees: true,
  reason: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  givenBackAt: true,
  givenBackNote: true,
  givenBackBy: { select: { id: true, fullName: true } },
} satisfies Prisma.RefundSelect;

// With the order it belongs to, for the list.
const LISTED_REFUND_FIELDS = {
  ...STAFF_REFUND_FIELDS,
  payment: {
    select: { orderId: true, order: { select: { reference: true } } },
  },
} satisfies Prisma.RefundSelect;

export const REFUND_NOT_FOUND = 'Refund not found';
export const NOT_FAILED =
  'Only a refund Razorpay could not give back is given back by hand.';
export const ALREADY_GIVEN_BACK =
  'This refund is already marked as given back by hand.';

// Razorpay's refund statuses, as ours.
const REFUND_STATUS = {
  pending: 'PENDING',
  processed: 'PROCESSED',
  failed: 'FAILED',
} as const satisfies Record<string, RefundStatus>;

// A refund Razorpay has not taken is asked again a minute after it was
// made, and at most this many in one run.
const RETRY_REFUNDS_AFTER_MS = 60 * 1000;
const RETRY_REFUNDS_PER_RUN = 50;

// How far along a refund is. Its status only moves forward, as the
// database insists.
const REFUND_STAGE = {
  REQUESTED: 0,
  PENDING: 1,
  PROCESSED: 2,
  FAILED: 2,
} as const satisfies Record<RefundStatus, number>;

// The email a refund's end sends (ADR 0029): the customer is told that the
// money is back, and the Super Users that Razorpay could not give it back.
const REFUND_EMAILS: Partial<Record<RefundStatus, RefundNotificationKind>> = {
  PROCESSED: 'REFUND_PROCESSED',
  FAILED: 'REFUND_FAILED',
};

// What a Razorpay webhook says about a refund.
export interface RefundChange {
  razorpayRefundId: string;
  // Our refund's ID, which we sent as the receipt.
  receipt: string | null;
  status: keyof typeof REFUND_STATUS;
}

// What asking Razorpay for a refund needs.
const ASKED_REFUND_FIELDS = {
  id: true,
  razorpayPaymentId: true,
  amountRupees: true,
  reason: true,
} satisfies Prisma.RefundSelect;

type AskedRefund = Prisma.RefundGetPayload<{
  select: typeof ASKED_REFUND_FIELDS;
}>;

// Payments and refunds (ADR 0027): the payments and refunds tables, and
// Razorpay behind them. The orders ask this service, never Razorpay or
// these tables.
@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly razorpay: RazorpayGateway,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    @InjectPinoLogger(PaymentsService.name)
    private readonly logger: PinoLogger,
  ) {}

  // The key the app opens Razorpay's payment page with. Not secret.
  get keyId(): string {
    return this.razorpay.keyId;
  }

  // The Razorpay order an order is paid with: made the first time, then the
  // same one each time. Our reference is its receipt, which Razorpay takes
  // only once, so an order never gets two, even when two requests ask at the
  // same moment.
  async razorpayOrderFor(order: PayableOrder): Promise<string> {
    const saved = await this.razorpayOrderOf(order.orderId);
    if (saved) {
      return saved;
    }
    const made = await this.makeOrFind(order);
    if (made.amountRupees !== order.amountRupees || made.currency !== 'INR') {
      throw new Error(
        'Razorpay has an order with this receipt for another amount',
      );
    }
    // Another request may have saved it a moment ago: then its row stays.
    await this.prisma.payment.createMany({
      data: [
        {
          orderId: order.orderId,
          razorpayOrderId: made.id,
          amountRupees: order.amountRupees,
        },
      ],
      skipDuplicates: true,
    });
    const now = await this.razorpayOrderOf(order.orderId);
    if (!now) {
      throw new Error('The payment was not saved');
    }
    return now;
  }

  // The Razorpay order an order is paid with, or null before paying starts.
  async razorpayOrderOf(orderId: string): Promise<string | null> {
    const payment = await this.prisma.payment.findUnique({
      where: { orderId },
      select: { razorpayOrderId: true },
    });
    return payment?.razorpayOrderId ?? null;
  }

  // Whether what the payment page gave the app is really Razorpay's.
  isCheckoutSignatureValid(
    razorpayOrderId: string,
    razorpayPaymentId: string,
    signature: string,
  ): boolean {
    return this.razorpay.isCheckoutSignatureValid(
      razorpayOrderId,
      razorpayPaymentId,
      signature,
    );
  }

  // Whether a webhook is really Razorpay's: its signature over the body
  // exactly as it arrived.
  isWebhookSignatureValid(
    rawBody: Buffer,
    signature: string | undefined,
  ): boolean {
    return this.razorpay.isWebhookSignatureValid(rawBody, signature);
  }

  // Applies what a Razorpay webhook says about one of our refunds. It is
  // found by Razorpay's refund ID, or by its receipt, our refund's ID, when
  // Razorpay's answer to our request never reached us. Its status only moves
  // forward, so an old or repeated webhook changes nothing.
  async refundChanged(change: RefundChange): Promise<void> {
    const ours: Prisma.RefundWhereInput[] = [
      { razorpayRefundId: change.razorpayRefundId },
    ];
    const receipt = z.uuid().safeParse(change.receipt);
    if (receipt.success) {
      ours.push({ id: receipt.data });
    }
    const refund = await this.prisma.refund.findFirst({
      where: { OR: ours },
      select: { id: true, status: true, razorpayRefundId: true },
    });
    if (!refund) {
      return;
    }
    const status = REFUND_STATUS[change.status];
    const otherRefund =
      refund.razorpayRefundId !== null &&
      refund.razorpayRefundId !== change.razorpayRefundId;
    if (otherRefund || REFUND_STAGE[status] <= REFUND_STAGE[refund.status]) {
      return;
    }
    await this.moveRefund(refund.id, refund.status, {
      status,
      razorpayRefundId: change.razorpayRefundId,
    });
  }

  // What the customer sees of an order's payment, or null before paying
  // starts.
  summaryFor(orderId: string): Promise<PaymentSummary | null> {
    return this.prisma.payment.findUnique({
      where: { orderId },
      select: {
        paidAt: true,
        refunds: {
          orderBy: { createdAt: 'asc' },
          select: {
            amountRupees: true,
            reason: true,
            status: true,
            createdAt: true,
            givenBackAt: true,
          },
        },
      },
    });
  }

  // An order's payment for Super Users, with Razorpay's IDs and every
  // refund, or null before paying starts (ADR 0028).
  async staffPaymentFor(orderId: string): Promise<StaffPayment | null> {
    const payment = await this.prisma.payment.findUnique({
      where: { orderId },
      select: {
        razorpayOrderId: true,
        razorpayPaymentId: true,
        amountRupees: true,
        paidAt: true,
        createdAt: true,
        refunds: { orderBy: { createdAt: 'asc' }, select: STAFF_REFUND_FIELDS },
      },
    });
    return payment && { ...payment, refunds: payment.refunds.map(withGiver) };
  }

  // Refunds for Super Users, the newest first, one page at a time: those in
  // one status if asked, such as the FAILED ones that staff give back by
  // hand, and of those the ones not given back yet (ADR 0038). Each names
  // its order (ADR 0028), by its ID and by the reference the customer
  // quotes (ADR 0037).
  async listRefunds(query: RefundListQuery): Promise<{
    refunds: ListedRefund[];
    nextAfter: string | null;
  }> {
    const rows = await this.prisma.refund.findMany({
      // A filter left out is undefined, and Prisma ignores it.
      where: {
        status: query.status,
        givenBackAt:
          query.givenBack === undefined
            ? undefined
            : query.givenBack
              ? { not: null }
              : null,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      // One more than asked for, to know whether another page exists.
      take: query.limit + 1,
      ...(query.after ? { cursor: { id: query.after }, skip: 1 } : {}),
      select: LISTED_REFUND_FIELDS,
    });
    const refunds = rows.slice(0, query.limit).map(listed);
    return {
      refunds,
      nextAfter:
        rows.length > query.limit ? refunds[refunds.length - 1].id : null,
    };
  }

  // A refund Razorpay could not give back, which a Super User gave back
  // another way, such as a bank transfer (ADR 0038). They say how, once.
  // The customer gets no email: whoever gave the money back told them.
  // Only for Super Users: the route is @SuperUserOnly(), and the database
  // refuses anyone else.
  async giveBackByHand(
    id: string,
    input: GivenBackInput,
    byId: string,
    context: AuditContext,
    now = new Date(),
  ): Promise<ListedRefund> {
    const refund = await this.prisma.$transaction(async (tx) => {
      // Atomic: still FAILED and not given back, so when two Super Users
      // mark it at the same moment, only one does.
      const marked = await tx.refund.updateMany({
        where: { id, status: 'FAILED', givenBackAt: null },
        data: {
          givenBackAt: now,
          givenBackNote: input.note,
          givenBackById: byId,
        },
      });
      if (marked.count === 0) {
        const found = await tx.refund.findUnique({
          where: { id },
          select: { givenBackAt: true },
        });
        if (!found) {
          throw new NotFoundException(REFUND_NOT_FOUND);
        }
        throw new ConflictException(
          found.givenBackAt ? ALREADY_GIVEN_BACK : NOT_FAILED,
        );
      }
      const row = await tx.refund.findUniqueOrThrow({
        where: { id },
        select: LISTED_REFUND_FIELDS,
      });
      // On the order, so the order's history shows it.
      await this.audit.record(tx, {
        ...context,
        action: 'order.refund_given_back',
        targetType: 'order',
        targetId: row.payment.orderId,
        before: { refundId: id, givenBackAt: null, givenBackNote: null },
        after: {
          refundId: id,
          amountRupees: row.amountRupees,
          givenBackAt: now,
          givenBackNote: input.note,
        },
      });
      return listed(row);
    });
    this.logger.info(
      { refundId: id, orderId: refund.orderId, actorId: byId },
      'Refund given back by hand',
    );
    return refund;
  }

  // A payment as Razorpay knows it now: the only word on whether money came.
  razorpayPayment(razorpayPaymentId: string): Promise<RazorpayPayment> {
    return this.razorpay.fetchPayment(razorpayPaymentId);
  }

  // The Razorpay orders of the orders that started paying, among these.
  razorpayOrdersOf(
    orderIds: string[],
  ): Promise<{ orderId: string; razorpayOrderId: string }[]> {
    return this.prisma.payment.findMany({
      where: { orderId: { in: orderIds } },
      select: { orderId: true, razorpayOrderId: true },
    });
  }

  // The payments Razorpay has captured for one of its orders.
  async capturedPaymentsOf(razorpayOrderId: string): Promise<string[]> {
    const payments = await this.razorpay.orderPayments(razorpayOrderId);
    return payments
      .filter((payment) => payment.status === 'captured')
      .map((payment) => payment.id);
  }

  // Our payment for a Razorpay order, or null when the order is not ours.
  forRazorpayOrder(razorpayOrderId: string): Promise<PaymentRecord | null> {
    return this.prisma.payment.findUnique({
      where: { razorpayOrderId },
      select: { id: true, orderId: true, amountRupees: true },
    });
  }

  // Read in the transaction that settles a Razorpay payment, after the order
  // is locked, so what it says can't change before the transaction ends.
  async settlementState(
    tx: Prisma.TransactionClient,
    paymentId: string,
    razorpayPaymentId: string,
  ): Promise<SettlementState> {
    const payment = await tx.payment.findUniqueOrThrow({
      where: { id: paymentId },
      select: { razorpayPaymentId: true },
    });
    // A whole refund: a return's gives back only part (part 16B).
    const refund = await tx.refund.findFirst({
      where: { razorpayPaymentId, reason: { not: 'RETURNED' } },
      select: { id: true },
    });
    return { paidBy: payment.razorpayPaymentId, refunded: refund !== null };
  }

  // Records the Razorpay payment that paid the order, and how it was paid.
  // Only once: the database never lets a paid payment change.
  async markPaid(
    tx: Prisma.TransactionClient,
    paymentId: string,
    razorpayPaymentId: string,
    method: PaymentMethod,
    now: Date,
  ): Promise<void> {
    const { count } = await tx.payment.updateMany({
      where: { id: paymentId, razorpayPaymentId: null },
      data: { razorpayPaymentId, method, paidAt: now },
    });
    if (count !== 1) {
      throw new Error('The payment was paid already');
    }
  }

  // Records that a Razorpay payment goes back in full, and why. Razorpay is
  // asked only after the transaction, by requestRefund.
  async recordRefund(
    tx: Prisma.TransactionClient,
    refund: {
      paymentId: string;
      razorpayPaymentId: string;
      amountRupees: number;
      reason: RefundReason;
    },
  ): Promise<string> {
    const saved = await tx.refund.create({
      data: refund,
      select: { id: true },
    });
    return saved.id;
  }

  // Records that a paid order's payment goes back in full, when the order
  // is cancelled before it ships (ADR 0028). In the cancelling transaction;
  // Razorpay is asked only after it, by requestRefund.
  async refundInFull(
    tx: Prisma.TransactionClient,
    orderId: string,
    reason: Extract<
      RefundReason,
      'CANCELLED_BY_CUSTOMER' | 'CANCELLED_BY_STAFF'
    >,
  ): Promise<string> {
    const payment = await tx.payment.findUniqueOrThrow({
      where: { orderId },
      select: { id: true, razorpayPaymentId: true, amountRupees: true },
    });
    // The database pays an order only once its payment is, so this never
    // happens.
    if (!payment.razorpayPaymentId) {
      throw new Error('The order was never paid');
    }
    return this.recordRefund(tx, {
      paymentId: payment.id,
      razorpayPaymentId: payment.razorpayPaymentId,
      amountRupees: payment.amountRupees,
      reason,
    });
  }

  // Records that part of a paid order's payment goes back for one of its
  // returns (part 16B, ADR 0051), sent by a Super User, in the return's
  // transaction. The database checks the amount and that the payment's
  // refunds never give back more than was paid. Razorpay is asked only
  // after it, by requestRefund.
  async recordReturnRefund(
    tx: Prisma.TransactionClient,
    refund: {
      orderId: string;
      returnId: string;
      requestedById: string;
      amountRupees: number;
      deliveryRupees: number;
    },
  ): Promise<string> {
    const payment = await tx.payment.findUniqueOrThrow({
      where: { orderId: refund.orderId },
      select: { id: true, razorpayPaymentId: true },
    });
    // A returned order was delivered, so paid: this never happens.
    if (!payment.razorpayPaymentId) {
      throw new Error('The order was never paid');
    }
    const saved = await tx.refund.create({
      data: {
        paymentId: payment.id,
        razorpayPaymentId: payment.razorpayPaymentId,
        amountRupees: refund.amountRupees,
        deliveryRupees: refund.deliveryRupees,
        reason: 'RETURNED',
        returnId: refund.returnId,
        requestedById: refund.requestedById,
      },
      select: { id: true },
    });
    return saved.id;
  }

  // Asks Razorpay to give a recorded refund back, with our refund's ID as
  // its receipt, so a second request can never refund twice. If Razorpay
  // can't take it now, the refund stays REQUESTED and is asked again later.
  // It never throws: the money rules are already saved.
  async requestRefund(refundId: string): Promise<void> {
    const refund = await this.prisma.refund.findUnique({
      where: { id: refundId },
      select: { ...ASKED_REFUND_FIELDS, status: true },
    });
    if (!refund || refund.status !== 'REQUESTED') {
      return;
    }
    await this.askForRefund(refund);
  }

  // Asks Razorpay again for the refunds it has not taken, the oldest first,
  // once each has waited a minute after it was made (its first request
  // comes from requestRefund). The expiry job calls it every minute.
  async retryRefunds(
    now = new Date(),
  ): Promise<{ taken: number; notTaken: number }> {
    const waiting = await this.prisma.refund.findMany({
      where: {
        status: 'REQUESTED',
        createdAt: { lte: new Date(now.getTime() - RETRY_REFUNDS_AFTER_MS) },
      },
      orderBy: { createdAt: 'asc' },
      take: RETRY_REFUNDS_PER_RUN,
      select: ASKED_REFUND_FIELDS,
    });
    let taken = 0;
    for (const refund of waiting) {
      if (await this.askForRefund(refund)) {
        taken += 1;
      }
    }
    return { taken, notTaken: waiting.length - taken };
  }

  // Asks Razorpay for one refund, and answers whether Razorpay has it now.
  // When Razorpay refuses, our earlier request may have reached it with its
  // answer lost: then Razorpay refuses the same receipt again, and the
  // refund is found among the payment's refunds. A refund Razorpay refuses
  // outright (400) fails, for staff to give the money back. Anything else
  // leaves it REQUESTED, to be asked again. A return's refund names its
  // amount, part of the payment; any other gives back the whole.
  private async askForRefund({
    id: refundId,
    razorpayPaymentId,
    amountRupees,
    reason,
  }: AskedRefund): Promise<boolean> {
    try {
      await this.saveTaken(
        refundId,
        await this.razorpay.refund(
          razorpayPaymentId,
          refundId,
          reason === 'RETURNED' ? amountRupees : undefined,
        ),
      );
      return true;
    } catch (error) {
      try {
        const made = (
          await this.razorpay.paymentRefunds(razorpayPaymentId)
        ).find((refund) => refund.receipt === refundId);
        if (made) {
          await this.saveTaken(refundId, made);
          return true;
        }
        if (error instanceof RazorpayError && error.status === 400) {
          await this.moveRefund(refundId, 'REQUESTED', { status: 'FAILED' });
          this.logger.error(
            { refundId, code: error.code },
            'Razorpay refused a refund: staff must give the money back',
          );
          return false;
        }
      } catch {
        // Razorpay or the database can't be asked now: asked again later.
      }
      this.logger.warn(
        error instanceof RazorpayError
          ? { refundId, status: error.status, code: error.code }
          : {
              refundId,
              errorName: error instanceof Error ? error.name : 'unknown',
            },
        'A refund was not taken yet: it is asked again later',
      );
      return false;
    }
  }

  private async saveTaken(
    refundId: string,
    taken: RazorpayRefund,
  ): Promise<void> {
    await this.moveRefund(refundId, 'REQUESTED', {
      status: REFUND_STATUS[taken.status],
      razorpayRefundId: taken.id,
    });
  }

  // Moves a refund on from the status it was read in, unless it has moved
  // already. When the money is back, or Razorpay could not give it back, the
  // email that tells of it is saved in the same transaction (ADR 0029), and
  // sent once it is saved.
  private async moveRefund(
    refundId: string,
    from: RefundStatus,
    data: { status: RefundStatus; razorpayRefundId?: string },
  ): Promise<void> {
    const queued = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.refund.updateMany({
        where: { id: refundId, status: from },
        data,
      });
      const kind = REFUND_EMAILS[data.status];
      if (count === 1 && kind) {
        const { payment } = await tx.refund.findUniqueOrThrow({
          where: { id: refundId },
          select: { payment: { select: { orderId: true } } },
        });
        await this.notifications.queue(tx, {
          kind,
          orderId: payment.orderId,
          refundId,
        });
        return true;
      }
      return false;
    });
    if (queued) {
      this.notifications.wake();
    }
  }

  // Razorpay refuses a second order with the same receipt. Then the first
  // one exists: it was made a moment ago, or its answer came too late to
  // be saved.
  private async makeOrFind(order: PayableOrder): Promise<RazorpayOrder> {
    try {
      return await this.razorpay.createOrder({
        amountRupees: order.amountRupees,
        receipt: order.reference,
        notes: { orderId: order.orderId, reference: order.reference },
      });
    } catch (error) {
      if (error instanceof RazorpayError && error.status === 400) {
        const found = await this.razorpay.findOrderByReceipt(order.reference);
        if (found) {
          return found;
        }
      }
      throw error;
    }
  }
}

// A refund in the list, its order named by ID and reference.
function listed({
  payment,
  ...refund
}: Prisma.RefundGetPayload<{
  select: typeof LISTED_REFUND_FIELDS;
}>): ListedRefund {
  return {
    ...withGiver(refund),
    orderId: payment.orderId,
    orderReference: payment.order.reference,
  };
}

// Who gave a failed refund back by hand: a Super User, whose name is never
// empty (ADR 0053).
function withGiver<
  T extends { givenBackBy: { id: string; fullName: string | null } | null },
>(refund: T) {
  return {
    ...refund,
    givenBackBy: refund.givenBackBy && live(refund.givenBackBy),
  };
}

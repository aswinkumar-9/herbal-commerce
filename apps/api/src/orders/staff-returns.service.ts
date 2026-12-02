import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AuditContext } from '../audit/audit-context';
import { AuditService } from '../audit/audit.service';
import { validationFailed } from '../catalog/validation-failed';
import type { Prisma } from '../generated/prisma/client';
import type {
  RefundStatus,
  ReturnReason,
  ReturnStatus,
} from '../generated/prisma/enums';
import { isSellable } from '../inventory/stock-rules';
import { PrivateMediaStorage } from '../media/private-media-storage';
import {
  NotificationsService,
  type ReturnNotificationKind,
} from '../notifications/notifications.service';
import { PaymentsService } from '../payments/payments.service';
import { PrismaService } from '../prisma/prisma.service';
import type { ShipmentCorrection, ShipmentInput } from './orders.schemas';
import {
  EVERY_LINE_ONCE,
  moreOnSaleThanArrived,
  moreThanAsked,
  NOTHING_ARRIVED,
  notSellable,
  notTakenFrom,
  PICKUP_NOT_ON_ITS_WAY,
  RETURN_NOT_FOUND,
  RETURN_STEPS,
  returnRefund,
  type ReturnStep,
} from './return-rules';
import { returnPhotoNames } from './returns.service';
import type {
  ReceiveReturnInput,
  RefuseReturnInput,
  StaffReturnListQuery,
} from './staff-returns.schemas';

// Who is looking: only a Super User sees a return's money.
export interface StaffReturnViewer {
  withMoney: boolean;
}

// A return in the staff list.
export interface StaffReturnSummary {
  id: string;
  reference: string;
  status: ReturnStatus;
  reason: ReturnReason;
  orderId: string;
  orderReference: string;
  packs: number;
  createdAt: Date;
}

// A batch the order took a line's packs from, for putting them back.
export interface TakenBatch {
  batchNumber: string;
  expiresOn: Date;
  // What the order still holds of it: taken, less any given back.
  packs: number;
  // Whether it has 6 months or more left, so its packs may be sold again.
  sellable: boolean;
}

export interface StaffReturnLine {
  sku: string;
  productName: string;
  priceRupees: number;
  packs: number;
  arrivedPacks: number | null;
  backOnSalePacks: number | null;
  batches: TakenBatch[];
}

// A return as staff see it, to decide on it, book its pickup and check
// what arrived (part 16B, ADR 0051). Where the courier picks the packs up
// is the order's delivery address. Each step says when and who.
export interface StaffReturnView {
  id: string;
  reference: string;
  status: ReturnStatus;
  reason: ReturnReason;
  note: string;
  createdAt: Date;
  order: {
    id: string;
    reference: string;
    deliveredAt: Date | null;
    deliveryChargeRupees: number;
    pickup: {
      fullName: string;
      phone: string;
      line1: string;
      line2: string | null;
      city: string;
      state: string;
      pincode: string;
    };
  };
  lines: StaffReturnLine[];
  // The photos by their place, 1 to 3: each at
  // GET staff/returns/:id/photos/:place.
  photos: { place: number; width: number; height: number }[];
  decidedAt: Date | null;
  decidedBy: string | null;
  refusalReason: string | null;
  pickupBookedAt: Date | null;
  pickupBookedBy: string | null;
  courierName: string | null;
  trackingNumber: string | null;
  receivedAt: Date | null;
  receivedBy: string | null;
  checkNote: string | null;
  // Super Users only: the money given back, or what will go back once it
  // is received, or null before then.
  money?: {
    amountRupees: number;
    deliveryRupees: number;
    refund: {
      id: string;
      status: RefundStatus;
      createdAt: Date;
      givenBackAt: Date | null;
    } | null;
  } | null;
}

const STAFF_NAME = { select: { fullName: true } } as const;

const STAFF_RETURN_FIELDS = {
  id: true,
  reference: true,
  status: true,
  reason: true,
  note: true,
  createdAt: true,
  decidedAt: true,
  refusalReason: true,
  pickupBookedAt: true,
  courierName: true,
  trackingNumber: true,
  receivedAt: true,
  checkNote: true,
  decidedBy: STAFF_NAME,
  pickupBookedBy: STAFF_NAME,
  receivedBy: STAFF_NAME,
  order: {
    select: {
      id: true,
      reference: true,
      deliveredAt: true,
      deliveryChargeRupees: true,
      deliveryName: true,
      deliveryPhone: true,
      deliveryLine1: true,
      deliveryLine2: true,
      deliveryCity: true,
      deliveryState: true,
      deliveryPincode: true,
    },
  },
  lines: {
    orderBy: { orderItem: { position: 'asc' } },
    select: {
      packs: true,
      arrivedPacks: true,
      backOnSalePacks: true,
      orderItem: {
        select: {
          sku: true,
          productName: true,
          priceRupees: true,
          variantId: true,
        },
      },
    },
  },
  photos: {
    orderBy: { position: 'asc' },
    select: { position: true, width: true, height: true },
  },
  refund: {
    select: {
      id: true,
      amountRupees: true,
      deliveryRupees: true,
      status: true,
      createdAt: true,
      givenBackAt: true,
    },
  },
} satisfies Prisma.OrderReturnSelect;

type StaffReturnRow = Prisma.OrderReturnGetPayload<{
  select: typeof STAFF_RETURN_FIELDS;
}>;

// The email each step sends the customer.
const STEP_EMAILS = {
  ACCEPTED: 'RETURN_ACCEPTED',
  REFUSED: 'RETURN_REFUSED',
  PICKUP_BOOKED: 'RETURN_PICKUP_BOOKED',
  RECEIVED: 'RETURN_RECEIVED',
} as const satisfies Record<
  Exclude<ReturnStep, 'REFUNDED'>,
  ReturnNotificationKind
>;

// Returns for staff (part 16B, ADR 0051). Admins and Super Users see every
// return, accept or refuse it, book the courier's pickup and check what
// arrived, putting sealed packs with 6 months or more left back on sale.
// Only a Super User gives the money back: Admins never handle money. Each
// step, its audit entry and the email that tells the customer are one
// transaction. Reading is not audited.
@Injectable()
export class StaffReturnsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly photos: PrivateMediaStorage,
    @InjectPinoLogger(StaffReturnsService.name)
    private readonly logger: PinoLogger,
  ) {}

  // Every return, one page at a time: those in one status, the oldest or
  // the newest first. Pages continue after the ID of the last one shown.
  async list(
    query: StaffReturnListQuery,
  ): Promise<{ returns: StaffReturnSummary[]; nextAfter: string | null }> {
    const direction = query.sort === 'oldest' ? 'asc' : 'desc';
    const rows = await this.prisma.orderReturn.findMany({
      where: { status: query.status },
      orderBy: [{ createdAt: direction }, { id: direction }],
      take: query.limit + 1,
      ...(query.after ? { cursor: { id: query.after }, skip: 1 } : {}),
      select: {
        id: true,
        reference: true,
        status: true,
        reason: true,
        createdAt: true,
        order: { select: { id: true, reference: true } },
        lines: { select: { packs: true } },
      },
    });
    const returns = rows
      .slice(0, query.limit)
      .map(({ order, lines, ...row }) => ({
        ...row,
        orderId: order.id,
        orderReference: order.reference,
        packs: lines.reduce((sum, line) => sum + line.packs, 0),
      }));
    return {
      returns,
      nextAfter:
        rows.length > query.limit ? returns[returns.length - 1].id : null,
    };
  }

  // One return, or 404, with the batches its packs came from. With its
  // money for Super Users only.
  async view(
    id: string,
    { withMoney }: StaffReturnViewer,
    now = new Date(),
  ): Promise<StaffReturnView> {
    const row = await this.prisma.orderReturn.findUnique({
      where: { id },
      select: STAFF_RETURN_FIELDS,
    });
    if (!row) {
      throw new NotFoundException(RETURN_NOT_FOUND);
    }
    const taken = await this.takenBatches(this.prisma, row.order.id, now);
    const view = staffReturn(row, taken);
    if (!withMoney) {
      return view;
    }
    return { ...view, money: await this.moneyOf(row) };
  }

  // One photo's WebP file, large or small, or 404.
  async photo(
    id: string,
    place: number,
    size: 'large' | 'small',
  ): Promise<Buffer> {
    const photo = await this.prisma.orderReturnPhoto.findFirst({
      where: { returnId: id, position: place },
      select: { fileKey: true },
    });
    const file = photo
      ? await this.photos.read(returnPhotoNames(photo.fileKey)[size])
      : null;
    if (!file) {
      throw new NotFoundException('Photo not found.');
    }
    return file;
  }

  // Accepts a requested return: its pickup is to be booked.
  async accept(
    id: string,
    context: AuditContext,
    viewer: StaffReturnViewer,
    now = new Date(),
  ): Promise<StaffReturnView> {
    return this.takeStep(
      id,
      'ACCEPTED',
      { decidedAt: now, decidedById: actorOf(context) },
      {},
      context,
      viewer,
    );
  }

  // Refuses a requested return, saying why: the customer reads it, and may
  // ask for its packs again.
  async refuse(
    id: string,
    { reason }: RefuseReturnInput,
    context: AuditContext,
    viewer: StaffReturnViewer,
    now = new Date(),
  ): Promise<StaffReturnView> {
    return this.takeStep(
      id,
      'REFUSED',
      {
        decidedAt: now,
        decidedById: actorOf(context),
        refusalReason: reason,
      },
      { refusalReason: reason },
      context,
      viewer,
    );
  }

  // Books the courier's pickup of an accepted return, with its tracking
  // number.
  async bookPickup(
    id: string,
    pickup: ShipmentInput,
    context: AuditContext,
    viewer: StaffReturnViewer,
    now = new Date(),
  ): Promise<StaffReturnView> {
    return this.takeStep(
      id,
      'PICKUP_BOOKED',
      { pickupBookedAt: now, pickupBookedById: actorOf(context), ...pickup },
      pickup,
      context,
      viewer,
    );
  }

  // Corrects the courier or tracking number of a pickup on its way. One
  // that changes something sends the customer the new details once saved;
  // one that changes nothing writes no audit entry and sends no email.
  async correctPickup(
    id: string,
    correction: ShipmentCorrection,
    context: AuditContext,
    viewer: StaffReturnViewer,
    now = new Date(),
  ): Promise<StaffReturnView> {
    const changed = await this.prisma.$transaction(async (tx) => {
      const current = await this.lockIn(
        tx,
        id,
        'PICKUP_BOOKED',
        now,
        () => PICKUP_NOT_ON_ITS_WAY,
      );
      const fields = (['courierName', 'trackingNumber'] as const).filter(
        (field) =>
          correction[field] !== undefined &&
          correction[field] !== current[field],
      );
      if (fields.length === 0) {
        return false;
      }
      const before = Object.fromEntries(
        fields.map((field) => [field, current[field]]),
      );
      const after = Object.fromEntries(
        fields.map((field) => [field, correction[field]]),
      );
      await tx.orderReturn.update({ where: { id }, data: after });
      await this.audit.record(tx, {
        ...context,
        action: 'order.return_pickup_corrected',
        targetType: 'order',
        targetId: current.orderId,
        before: { return: current.reference, ...before },
        after: { return: current.reference, ...after },
      });
      await this.notifications.queue(tx, {
        kind: 'RETURN_PICKUP_CORRECTED',
        orderId: current.orderId,
        returnId: id,
      });
      return true;
    });
    if (changed) {
      this.notifications.wake();
    }
    return this.view(id, viewer, now);
  }

  // Checks what arrived of a return whose pickup is booked: how many packs
  // of each line, and which of them go back on sale, into batches the
  // order took them from, each with 6 months or more left. The rest are
  // written off: they never come back into stock. Then the return is
  // received, and its money may be given back.
  async receive(
    id: string,
    input: ReceiveReturnInput,
    context: AuditContext,
    viewer: StaffReturnViewer,
    now = new Date(),
  ): Promise<StaffReturnView> {
    await this.prisma.$transaction(async (tx) => {
      const current = await this.lockIn(
        tx,
        id,
        'PICKUP_BOOKED',
        now,
        () => RETURN_STEPS.RECEIVED.notReady,
      );
      const lines = await tx.orderReturnLine.findMany({
        where: { returnId: id },
        select: {
          id: true,
          packs: true,
          orderItem: { select: { sku: true, variantId: true } },
        },
      });
      const asked = new Map(lines.map((line) => [line.orderItem.sku, line]));
      const given = new Set(input.lines.map((line) => line.sku));
      if (
        given.size !== asked.size ||
        [...asked.keys()].some((sku) => !given.has(sku))
      ) {
        throw validationFailed([
          { field: 'lines', message: EVERY_LINE_ONCE([...asked.keys()]) },
        ]);
      }
      const taken = await this.takenBatches(tx, current.orderId, now);
      const movements: Prisma.StockMovementCreateManyInput[] = [];
      const counted: Record<string, number | string>[] = [];
      for (const line of input.lines) {
        const row = asked.get(line.sku);
        // Every SKU given is one asked for, as checked above.
        if (!row) {
          continue;
        }
        if (line.arrivedPacks > row.packs) {
          throw validationFailed([
            { field: 'lines', message: moreThanAsked(line.sku, row.packs) },
          ]);
        }
        const onSale = line.backOnSale.reduce(
          (sum, batch) => sum + batch.packs,
          0,
        );
        if (onSale > line.arrivedPacks) {
          throw validationFailed([
            { field: 'lines', message: moreOnSaleThanArrived(line.sku) },
          ]);
        }
        for (const back of line.backOnSale) {
          const batch = taken
            .get(row.orderItem.variantId)
            ?.find((found) => found.batchNumber === back.batchNumber);
          if (!batch || batch.packs < back.packs) {
            throw validationFailed([
              {
                field: 'lines',
                message: notTakenFrom(line.sku, back.batchNumber),
              },
            ]);
          }
          if (!batch.sellable) {
            throw validationFailed([
              { field: 'lines', message: notSellable(back.batchNumber) },
            ]);
          }
          movements.push({
            batchId: batch.id,
            change: back.packs,
            reason: 'RETURNED',
            orderId: current.orderId,
            actorId: context.actorId,
            note: `Return ${current.reference}`,
          });
        }
        await tx.orderReturnLine.update({
          where: { id: row.id },
          data: { arrivedPacks: line.arrivedPacks, backOnSalePacks: onSale },
        });
        counted.push({
          sku: line.sku,
          packs: row.packs,
          arrivedPacks: line.arrivedPacks,
          backOnSalePacks: onSale,
        });
      }
      if (movements.length > 0) {
        await tx.stockMovement.createMany({ data: movements });
      }
      await tx.orderReturn.update({
        where: { id },
        data: {
          status: 'RECEIVED',
          receivedAt: now,
          receivedById: actorOf(context),
          checkNote: input.note ?? null,
        },
      });
      await this.notifications.queue(tx, {
        kind: STEP_EMAILS.RECEIVED,
        orderId: current.orderId,
        returnId: id,
      });
      await this.audit.record(tx, {
        ...context,
        action: 'order.return_received',
        targetType: 'order',
        targetId: current.orderId,
        before: { return: current.reference, status: 'PICKUP_BOOKED' },
        after: {
          return: current.reference,
          status: 'RECEIVED',
          lines: counted,
          ...(input.note ? { note: input.note } : {}),
        },
      });
    });
    this.notifications.wake();
    this.logger.info(
      { returnId: id, actorId: context.actorId },
      'Return received',
    );
    return this.view(id, viewer, now);
  }

  // Gives a received return's money back, for a Super User: the price of
  // the packs that arrived, and the order's delivery charge once every
  // pack of it has, if that hasn't gone back already. Razorpay is asked
  // once the refund and its audit entry are saved; the customer is emailed
  // when the money is back.
  async refund(
    id: string,
    context: AuditContext,
    viewer: StaffReturnViewer,
    now = new Date(),
  ): Promise<StaffReturnView> {
    const refundId = await this.prisma.$transaction(async (tx) => {
      const current = await this.lockIn(tx, id, 'RECEIVED', now, (status) =>
        status === 'REFUNDED'
          ? RETURN_STEPS.REFUNDED.done
          : RETURN_STEPS.REFUNDED.notReady,
      );
      // The order too, so two returns' money is counted one after the
      // other.
      await tx.order.updateMany({
        where: { id: current.orderId },
        data: { updatedAt: now },
      });
      const due = await this.moneyDue(tx, id, current.orderId);
      if (due.amountRupees === 0) {
        throw new ConflictException(NOTHING_ARRIVED);
      }
      const refundId = await this.payments.recordReturnRefund(tx, {
        orderId: current.orderId,
        returnId: id,
        requestedById: actorOf(context),
        ...due,
      });
      await tx.orderReturn.update({
        where: { id },
        data: { status: 'REFUNDED' },
      });
      await this.audit.record(tx, {
        ...context,
        action: 'order.return_refunded',
        targetType: 'order',
        targetId: current.orderId,
        before: { return: current.reference, status: 'RECEIVED' },
        after: {
          return: current.reference,
          status: 'REFUNDED',
          refundId,
          amountRupees: due.amountRupees,
          deliveryRupees: due.deliveryRupees,
        },
      });
      return refundId;
    });
    await this.payments.requestRefund(refundId);
    this.logger.info(
      { returnId: id, actorId: context.actorId, refundId },
      'Return refunded',
    );
    return this.view(id, viewer, now);
  }

  // Takes one step, guarded by the return's status: only a return in the
  // step's status moves on, so a double click, or two staff at once, move
  // it once.
  private async takeStep(
    id: string,
    to: Exclude<ReturnStep, 'RECEIVED' | 'REFUNDED'>,
    data: Prisma.OrderReturnUncheckedUpdateManyInput,
    details: Record<string, string>,
    context: AuditContext,
    viewer: StaffReturnViewer,
  ): Promise<StaffReturnView> {
    const step = RETURN_STEPS[to];
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.orderReturn.updateMany({
        where: { id, status: step.from },
        data: { status: to, ...data },
      });
      if (count === 0) {
        throw await this.whyNot(tx, id, (status) =>
          status === to || (step.from === 'REQUESTED' && status !== 'REQUESTED')
            ? step.done
            : step.notReady,
        );
      }
      const { orderId, reference } = await tx.orderReturn.findUniqueOrThrow({
        where: { id },
        select: { orderId: true, reference: true },
      });
      await this.notifications.queue(tx, {
        kind: STEP_EMAILS[to],
        orderId,
        returnId: id,
      });
      await this.audit.record(tx, {
        ...context,
        action: `order.return_${to.toLowerCase()}`,
        targetType: 'order',
        targetId: orderId,
        before: { return: reference, status: step.from },
        after: { return: reference, status: to, ...details },
      });
    });
    this.notifications.wake();
    this.logger.info(
      { returnId: id, actorId: context.actorId, status: to },
      'Return moved to its next step',
    );
    return this.view(id, viewer);
  }

  // Locks a return in the given status until the transaction ends, and
  // answers it; or 404, or 409 with why it isn't in that status.
  private async lockIn(
    tx: Prisma.TransactionClient,
    id: string,
    status: ReturnStatus,
    now: Date,
    why: (status: ReturnStatus) => string,
  ) {
    const { count } = await tx.orderReturn.updateMany({
      where: { id, status },
      data: { updatedAt: now },
    });
    if (count === 0) {
      throw await this.whyNot(tx, id, why);
    }
    return tx.orderReturn.findUniqueOrThrow({
      where: { id },
      select: {
        orderId: true,
        reference: true,
        courierName: true,
        trackingNumber: true,
      },
    });
  }

  private async whyNot(
    tx: Prisma.TransactionClient,
    id: string,
    why: (status: ReturnStatus) => string,
  ): Promise<Error> {
    const found = await tx.orderReturn.findUnique({
      where: { id },
      select: { status: true },
    });
    return found
      ? new ConflictException(why(found.status))
      : new NotFoundException(RETURN_NOT_FOUND);
  }

  // What a received return gives back now: the packs that arrived at their
  // price, and the delivery charge if every pack of the order has arrived
  // and it hasn't gone back already.
  private async moneyDue(
    tx: Prisma.TransactionClient,
    id: string,
    orderId: string,
  ): Promise<{ amountRupees: number; deliveryRupees: number }> {
    const order = await tx.order.findUniqueOrThrow({
      where: { id: orderId },
      select: {
        deliveryChargeRupees: true,
        items: { select: { packs: true } },
        returns: {
          select: {
            id: true,
            lines: {
              select: {
                arrivedPacks: true,
                orderItem: { select: { priceRupees: true } },
              },
            },
          },
        },
        payment: {
          select: {
            refunds: {
              where: { deliveryRupees: { gt: 0 } },
              select: { id: true },
            },
          },
        },
      },
    });
    const ordered = order.items.reduce((sum, item) => sum + item.packs, 0);
    const arrived = order.returns
      .flatMap((one) => one.lines)
      .reduce((sum, line) => sum + (line.arrivedPacks ?? 0), 0);
    const lines = (order.returns.find((one) => one.id === id)?.lines ?? []).map(
      (line) => ({
        priceRupees: line.orderItem.priceRupees,
        arrivedPacks: line.arrivedPacks ?? 0,
      }),
    );
    return returnRefund(lines, {
      chargeRupees: order.deliveryChargeRupees,
      everyPackArrived: arrived === ordered,
      alreadyBack: (order.payment?.refunds.length ?? 0) > 0,
    });
  }

  // A Super User's view of the money: given back, or what will go back
  // once received, or nothing yet.
  private async moneyOf(
    row: StaffReturnRow,
  ): Promise<StaffReturnView['money']> {
    if (row.refund) {
      const { amountRupees, deliveryRupees, ...refund } = row.refund;
      return { amountRupees, deliveryRupees, refund };
    }
    if (row.status !== 'RECEIVED') {
      return null;
    }
    const due = await this.moneyDue(this.prisma, row.id, row.order.id);
    return { ...due, refund: null };
  }

  // The batches an order took packs from, by variant, with what it still
  // holds of each, read in the caller's transaction.
  private async takenBatches(
    tx: Prisma.TransactionClient,
    orderId: string,
    now: Date,
  ): Promise<Map<string, (TakenBatch & { id: string })[]>> {
    const held = await tx.stockMovement.groupBy({
      by: ['batchId'],
      where: { orderId },
      _sum: { change: true },
    });
    const holding = new Map(
      held
        .filter((batch) => (batch._sum.change ?? 0) < 0)
        .map((batch) => [batch.batchId, -(batch._sum.change ?? 0)]),
    );
    const batches = await tx.stockBatch.findMany({
      where: { id: { in: [...holding.keys()] } },
      orderBy: { expiresOn: 'desc' },
      select: { id: true, variantId: true, batchNumber: true, expiresOn: true },
    });
    const byVariant = new Map<string, (TakenBatch & { id: string })[]>();
    for (const { variantId, ...batch } of batches) {
      byVariant.set(variantId, [
        ...(byVariant.get(variantId) ?? []),
        {
          ...batch,
          packs: holding.get(batch.id) ?? 0,
          sellable: isSellable(batch.expiresOn, now),
        },
      ]);
    }
    return byVariant;
  }
}

// The staff member taking a step: staff routes are always signed in.
function actorOf({ actorId }: AuditContext): string {
  if (!actorId) {
    throw new Error('A step with a return needs its staff member');
  }
  return actorId;
}

function staffReturn(
  {
    order,
    lines,
    photos,
    decidedBy,
    pickupBookedBy,
    receivedBy,
    refund: _refund,
    ...row
  }: StaffReturnRow,
  taken: Map<string, (TakenBatch & { id: string })[]>,
): StaffReturnView {
  return {
    ...row,
    decidedBy: decidedBy?.fullName ?? null,
    pickupBookedBy: pickupBookedBy?.fullName ?? null,
    receivedBy: receivedBy?.fullName ?? null,
    order: {
      id: order.id,
      reference: order.reference,
      deliveredAt: order.deliveredAt,
      deliveryChargeRupees: order.deliveryChargeRupees,
      pickup: {
        fullName: order.deliveryName,
        phone: order.deliveryPhone,
        line1: order.deliveryLine1,
        line2: order.deliveryLine2,
        city: order.deliveryCity,
        state: order.deliveryState,
        pincode: order.deliveryPincode,
      },
    },
    lines: lines.map(({ orderItem: { variantId, ...item }, ...line }) => ({
      ...item,
      ...line,
      batches: (taken.get(variantId) ?? []).map(
        ({ id: _id, ...batch }) => batch,
      ),
    })),
    photos: photos.map((photo) => ({
      place: photo.position ?? 0,
      width: photo.width,
      height: photo.height,
    })),
  };
}

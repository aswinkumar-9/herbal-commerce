import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { randomUUID } from 'node:crypto';
import { processImage } from '../catalog/image-processing';
import type { ImageType } from '../catalog/image-processing';
import { validationFailed } from '../catalog/validation-failed';
import { ConcurrencyLimit } from '../common/concurrency-limit';
import type {
  RefundStatus,
  ReturnReason,
  ReturnStatus,
} from '../generated/prisma/enums';
import { PrivateMediaStorage } from '../media/private-media-storage';
import { PrismaService } from '../prisma/prisma.service';
import { ORDER_NOT_FOUND } from './order-rules';
import {
  CLEAR_PHOTOS_PER_RUN,
  MAX_RETURNS_PER_ORDER,
  MAX_WAITING_PHOTOS,
  PHOTO_NOT_FOUND,
  RETURN_PHOTO_RULES,
  returnReference,
  TOO_MANY_RETURNS,
  TOO_MANY_WAITING_PHOTOS,
  tooManyPacks,
  WAITING_PHOTO_MS,
  whyNotReturnable,
} from './return-rules';
import type { AskReturnInput } from './returns.schemas';

// A return as its customer sees it: each line by its SKU and product, as
// on the order, and how many photos went with it. Since part 16B, each
// step staff took: why it was refused, the courier picking it up, what
// arrived with staff's note, and the money going back.
export interface ReturnView {
  reference: string;
  status: ReturnStatus;
  reason: ReturnReason;
  note: string;
  lines: {
    sku: string;
    productName: string;
    packs: number;
    arrivedPacks: number | null;
  }[];
  photos: number;
  createdAt: Date;
  decidedAt: Date | null;
  refusalReason: string | null;
  pickupBookedAt: Date | null;
  courierName: string | null;
  trackingNumber: string | null;
  receivedAt: Date | null;
  checkNote: string | null;
  refund: {
    amountRupees: number;
    deliveryRupees: number;
    status: RefundStatus;
    createdAt: Date;
    givenBackAt: Date | null;
  } | null;
}

// The names of a return photo's two files in the private storage.
export function returnPhotoNames(fileKey: string): {
  large: string;
  small: string;
} {
  return {
    large: `returns/${fileKey}-large.webp`,
    small: `returns/${fileKey}-small.webp`,
  };
}

// Customers' returns of delivered orders (part 16A, ADR 0050). A photo is
// uploaded first, one per request, then the return is asked for with the
// photos' IDs. Staff take returns on in part 16B.
@Injectable()
export class ReturnsService {
  // One customer photo is decoded at a time, and 10 more may wait: each
  // can be a large phone photo, and customers are many.
  private readonly processing = new ConcurrencyLimit(1, 10);

  constructor(
    private readonly prisma: PrismaService,
    private readonly photos: PrivateMediaStorage,
    @InjectPinoLogger(ReturnsService.name)
    private readonly logger: PinoLogger,
  ) {}

  // An order's returns, the first first.
  async ofOrder(orderId: string): Promise<ReturnView[]> {
    const rows = await this.prisma.orderReturn.findMany({
      where: { orderId },
      orderBy: { number: 'asc' },
      select: {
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
        refund: {
          select: {
            amountRupees: true,
            deliveryRupees: true,
            status: true,
            createdAt: true,
            givenBackAt: true,
          },
        },
        lines: {
          orderBy: { orderItem: { position: 'asc' } },
          select: {
            packs: true,
            arrivedPacks: true,
            orderItem: { select: { sku: true, productName: true } },
          },
        },
        _count: { select: { photos: true } },
      },
    });
    return rows.map(({ lines, _count, ...row }) => ({
      ...row,
      lines: lines.map(({ packs, arrivedPacks, orderItem }) => ({
        ...orderItem,
        packs,
        arrivedPacks,
      })),
      photos: _count.photos,
    }));
  }

  // Takes one photo for a return of the caller's delivered order, within
  // its 7 days: checks and re-encodes it as product photos are (ADR 0023),
  // though of any size up to 250 megapixels, so nothing hidden in it is
  // kept, such as where it was taken, saves its two files in the private
  // storage, then records it, waiting for its return. If it is not
  // recorded, its files are deleted again.
  async uploadPhoto(
    userId: string,
    orderId: string,
    file: Buffer,
    type: ImageType,
    now = new Date(),
  ): Promise<{ id: string }> {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, userId },
      select: { status: true, deliveredAt: true },
    });
    if (!order) {
      throw new NotFoundException(ORDER_NOT_FOUND);
    }
    const whyNot = whyNotReturnable(order, now);
    if (whyNot) {
      throw new ConflictException(whyNot);
    }
    const waiting = await this.prisma.orderReturnPhoto.count({
      where: { orderId, returnId: null },
    });
    if (waiting >= MAX_WAITING_PHOTOS) {
      throw new ConflictException(TOO_MANY_WAITING_PHOTOS);
    }
    const processed = await this.processing.run(() =>
      processImage(file, type, RETURN_PHOTO_RULES),
    );
    const fileKey = randomUUID();
    const names = returnPhotoNames(fileKey);
    try {
      await this.photos.save(names.large, processed.large);
      await this.photos.save(names.small, processed.small);
      return await this.prisma.orderReturnPhoto.create({
        data: {
          orderId,
          fileKey,
          width: processed.width,
          height: processed.height,
        },
        select: { id: true },
      });
    } catch (error) {
      await this.removeFiles(fileKey);
      throw error;
    }
  }

  // Records a return of the caller's delivered order, within its 7 days:
  // the packs of each line, why, the note, and its 1 to 3 photos, in the
  // order given. The order stays locked meanwhile, so two returns at once
  // count the packs left one after the other.
  async ask(
    userId: string,
    orderId: string,
    input: AskReturnInput,
    now = new Date(),
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      // The lock: the order's row stays locked until the transaction ends.
      const { count } = await tx.order.updateMany({
        where: { id: orderId, userId },
        data: { updatedAt: now },
      });
      if (count === 0) {
        throw new NotFoundException(ORDER_NOT_FOUND);
      }
      const order = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
        select: {
          reference: true,
          status: true,
          deliveredAt: true,
          items: {
            select: {
              id: true,
              sku: true,
              productName: true,
              packs: true,
              // A refused return's packs may be asked for again (part
              // 16B).
              returnLines: {
                where: { orderReturn: { status: { not: 'REFUSED' } } },
                select: { packs: true },
              },
            },
          },
          _count: { select: { returns: true } },
        },
      });
      const whyNot = whyNotReturnable(order, now);
      if (whyNot) {
        throw new ConflictException(whyNot);
      }
      if (order._count.returns >= MAX_RETURNS_PER_ORDER) {
        throw new ConflictException(TOO_MANY_RETURNS);
      }
      const items = new Map(order.items.map((item) => [item.sku, item]));
      const lines = input.lines.map((line) => {
        const item = items.get(line.sku);
        if (!item) {
          throw validationFailed([
            { field: 'lines', message: `This order has no line ${line.sku}` },
          ]);
        }
        const asked = item.returnLines.reduce(
          (total, earlier) => total + earlier.packs,
          0,
        );
        const left = item.packs - asked;
        if (line.packs > left) {
          throw new ConflictException(tooManyPacks(item.productName, left));
        }
        return { orderItemId: item.id, packs: line.packs };
      });
      const number = order._count.returns + 1;
      const created = await tx.orderReturn.create({
        data: {
          orderId,
          number,
          reference: returnReference(order.reference, number),
          reason: input.reason,
          note: input.note,
          lines: { create: lines },
        },
        select: { id: true },
      });
      // Each photo must be one uploaded for this order and still waiting.
      for (const [index, id] of input.photoIds.entries()) {
        const attached = await tx.orderReturnPhoto.updateMany({
          where: { id, orderId, returnId: null },
          data: { returnId: created.id, position: index + 1 },
        });
        if (attached.count === 0) {
          throw validationFailed([
            { field: 'photoIds', message: PHOTO_NOT_FOUND },
          ]);
        }
      }
    });
  }

  // Deletes the photos never sent with a return, an hour after their
  // upload, with their files: the oldest first, at most 100 a run. One
  // attached meanwhile stays. The expiry job calls it every minute.
  async clearWaitingPhotos(now = new Date()): Promise<number> {
    const old = await this.prisma.orderReturnPhoto.findMany({
      where: {
        returnId: null,
        createdAt: { lte: new Date(now.getTime() - WAITING_PHOTO_MS) },
      },
      orderBy: { createdAt: 'asc' },
      take: CLEAR_PHOTOS_PER_RUN,
      select: { id: true, fileKey: true },
    });
    let cleared = 0;
    for (const photo of old) {
      const { count } = await this.prisma.orderReturnPhoto.deleteMany({
        where: { id: photo.id, returnId: null },
      });
      if (count === 1) {
        await this.removeFiles(photo.fileKey);
        cleared += 1;
      }
    }
    return cleared;
  }

  // Deletes a photo's two files. A failure is logged, never thrown: a file
  // left behind only takes space, and whatever led here matters more.
  private async removeFiles(fileKey: string): Promise<void> {
    const names = returnPhotoNames(fileKey);
    try {
      await this.photos.remove(names.large);
      await this.photos.remove(names.small);
    } catch (error) {
      this.logger.warn(
        { err: error, fileKey },
        'Return photo files not deleted',
      );
    }
  }
}

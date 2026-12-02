import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import sharp from 'sharp';
import { detectImageType } from '../catalog/image-processing';
import type { PrivateMediaStorage } from '../media/private-media-storage';
import type { PrismaService } from '../prisma/prisma.service';
import { ORDER_NOT_FOUND } from './order-rules';
import {
  NOT_RETURNABLE,
  PHOTO_NOT_FOUND,
  RETURN_DAYS_OVER,
  TOO_MANY_RETURNS,
  TOO_MANY_WAITING_PHOTOS,
} from './return-rules';
import type { AskReturnInput } from './returns.schemas';
import { returnPhotoNames, ReturnsService } from './returns.service';

const USER = '5d1e8c2a-7b3f-4e9a-a1c6-2f8d0b4e7a93';
const ORDER = '0d0d0d0d-0d0d-4d0d-8d0d-0d0d0d0d0d0d';
const ASH_LINE = 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1';
const TEA_LINE = 'a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2';
const RETURN = 'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1';
const PHOTO_1 = 'f1f1f1f1-f1f1-4f1f-8f1f-f1f1f1f1f1f1';
const PHOTO_2 = 'f2f2f2f2-f2f2-4f2f-8f2f-f2f2f2f2f2f2';
// Delivered on 10 November 2026 at 14:15 in India; asked two days later.
const DELIVERED = new Date('2026-11-10T08:45:00.000Z');
const NOW = new Date('2026-11-12T05:00:00.000Z');
const SEVEN_DAYS_LATER = new Date('2026-11-17T08:45:00.000Z');

const orderRow = (changes: object = {}) => ({
  reference: '7KQ2M9XDPA',
  status: 'DELIVERED',
  deliveredAt: DELIVERED,
  items: [
    {
      id: ASH_LINE,
      sku: 'ASH-CAP-60',
      productName: 'Ashwagandha Capsules',
      packs: 2,
      returnLines: [],
    },
    {
      id: TEA_LINE,
      sku: 'TULSI-TEA-100',
      productName: 'Tulsi Green Tea',
      packs: 3,
      returnLines: [],
    },
  ],
  _count: { returns: 0 },
  ...changes,
});

const input: AskReturnInput = {
  reason: 'DAMAGED',
  note: 'The jar arrived cracked.',
  lines: [
    { sku: 'TULSI-TEA-100', packs: 2 },
    { sku: 'ASH-CAP-60', packs: 1 },
  ],
  photoIds: [PHOTO_2, PHOTO_1],
};

function setup() {
  const tx = {
    order: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: jest.fn().mockResolvedValue(orderRow()),
    },
    orderReturn: { create: jest.fn().mockResolvedValue({ id: RETURN }) },
    orderReturnPhoto: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const prisma = {
    order: {
      findFirst: jest
        .fn()
        .mockResolvedValue({ status: 'DELIVERED', deliveredAt: DELIVERED }),
    },
    orderReturn: { findMany: jest.fn().mockResolvedValue([]) },
    orderReturnPhoto: {
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn().mockResolvedValue({ id: PHOTO_1 }),
      findMany: jest.fn().mockResolvedValue([]),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    $transaction: jest.fn(async (run: (client: typeof tx) => unknown) =>
      run(tx),
    ),
  };
  const photos = {
    save: jest.fn().mockResolvedValue(undefined),
    remove: jest.fn().mockResolvedValue(undefined),
  };
  const logger = { warn: jest.fn() };
  const service = new ReturnsService(
    prisma as unknown as PrismaService,
    photos as unknown as PrivateMediaStorage,
    logger as unknown as PinoLogger,
  );
  return { service, prisma, tx, photos, logger };
}

// A phone-like photo, with something hidden in it.
async function photo(): Promise<Buffer> {
  return sharp({
    create: { width: 1200, height: 900, channels: 3, background: '#7a5c3e' },
  })
    .jpeg()
    .withExif({ IFD0: { Copyright: 'Asha K', Artist: 'Asha K' } })
    .toBuffer();
}

describe('ReturnsService.uploadPhoto', () => {
  it("keeps a photo for a return of the caller's delivered order: two WebP files in the private storage, with nothing hidden kept", async () => {
    const { service, prisma, photos } = setup();
    const file = await photo();
    expect((await sharp(file).metadata()).exif).toBeDefined();

    await expect(
      service.uploadPhoto(USER, ORDER, file, 'image/jpeg', NOW),
    ).resolves.toEqual({ id: PHOTO_1 });

    expect(prisma.order.findFirst).toHaveBeenCalledWith({
      where: { id: ORDER, userId: USER },
      select: { status: true, deliveredAt: true },
    });
    const [[large, largeFile], [small, smallFile]] = photos.save.mock.calls as [
      string,
      Buffer,
    ][];
    expect(large).toMatch(/^returns\/[0-9a-f-]{36}-large\.webp$/);
    const key = large.slice('returns/'.length, -'-large.webp'.length);
    expect(returnPhotoNames(key)).toEqual({ large, small });
    expect(detectImageType(largeFile)).toBe('image/webp');
    expect(detectImageType(smallFile)).toBe('image/webp');
    const kept = await sharp(largeFile).metadata();
    expect([kept.width, kept.height, kept.exif]).toEqual([
      1200,
      900,
      undefined,
    ]);
    expect(prisma.orderReturnPhoto.create).toHaveBeenCalledWith({
      data: { orderId: ORDER, fileKey: key, width: 1200, height: 900 },
      select: { id: true },
    });
  });

  it("answers 404 for someone else's order, as for none", async () => {
    const { service, prisma, photos } = setup();
    prisma.order.findFirst.mockResolvedValueOnce(null);

    await expect(
      service.uploadPhoto(USER, ORDER, await photo(), 'image/jpeg', NOW),
    ).rejects.toEqual(new NotFoundException(ORDER_NOT_FOUND));
    expect(photos.save).not.toHaveBeenCalled();
  });

  it('refuses a photo for an order not delivered, or past its 7 days, before reading it', async () => {
    const { service, prisma, photos } = setup();
    prisma.order.findFirst.mockResolvedValueOnce({
      status: 'SHIPPED',
      deliveredAt: null,
    });
    await expect(
      service.uploadPhoto(USER, ORDER, Buffer.from('x'), 'image/jpeg', NOW),
    ).rejects.toEqual(new ConflictException(NOT_RETURNABLE));

    await expect(
      service.uploadPhoto(
        USER,
        ORDER,
        Buffer.from('x'),
        'image/jpeg',
        SEVEN_DAYS_LATER,
      ),
    ).rejects.toEqual(new ConflictException(RETURN_DAYS_OVER));
    expect(photos.save).not.toHaveBeenCalled();
  });

  it('refuses a seventh photo waiting for the same order', async () => {
    const { service, prisma, photos } = setup();
    prisma.orderReturnPhoto.count.mockResolvedValueOnce(6);

    await expect(
      service.uploadPhoto(USER, ORDER, await photo(), 'image/jpeg', NOW),
    ).rejects.toEqual(new ConflictException(TOO_MANY_WAITING_PHOTOS));
    expect(prisma.orderReturnPhoto.count).toHaveBeenCalledWith({
      where: { orderId: ORDER, returnId: null },
    });
    expect(photos.save).not.toHaveBeenCalled();
  });

  it('takes a photo of any size a phone makes: a tiny one, a long thin one, and one over 50 megapixels', async () => {
    for (const [width, height, kept] of [
      [1, 1, [1, 1]],
      [30, 2000, [24, 1600]],
      [8160, 6144, [1600, 1205]],
    ] as const) {
      const { service, prisma } = setup();
      const file = await sharp({
        create: { width, height, channels: 3, background: '#7a5c3e' },
      })
        .jpeg()
        .toBuffer();

      await expect(
        service.uploadPhoto(USER, ORDER, file, 'image/jpeg', NOW),
      ).resolves.toEqual({ id: PHOTO_1 });
      expect(prisma.orderReturnPhoto.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ width: kept[0], height: kept[1] }),
        select: { id: true },
      });
    }
  }, 30_000);

  it('refuses what is not really the image it says it is, saving nothing', async () => {
    const { service, photos, prisma } = setup();

    await expect(
      service.uploadPhoto(USER, ORDER, await photo(), 'image/png', NOW),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(photos.save).not.toHaveBeenCalled();
    expect(prisma.orderReturnPhoto.create).not.toHaveBeenCalled();
  });

  it('deletes its files again when it is not recorded', async () => {
    const { service, prisma, photos } = setup();
    const broken = new Error('database gone');
    prisma.orderReturnPhoto.create.mockRejectedValueOnce(broken);

    await expect(
      service.uploadPhoto(USER, ORDER, await photo(), 'image/jpeg', NOW),
    ).rejects.toBe(broken);
    const saved = photos.save.mock.calls.map(([name]) => name as string);
    expect(photos.remove.mock.calls.map(([name]) => name as string)).toEqual(
      saved,
    );
  });
});

describe('ReturnsService.ask', () => {
  it("locks the caller's order, then records the packs, why and the note, with the photos in the order given", async () => {
    const { service, tx } = setup();

    await expect(service.ask(USER, ORDER, input, NOW)).resolves.toBeUndefined();

    expect(tx.order.updateMany).toHaveBeenCalledWith({
      where: { id: ORDER, userId: USER },
      data: { updatedAt: NOW },
    });
    expect(tx.orderReturn.create).toHaveBeenCalledWith({
      data: {
        orderId: ORDER,
        number: 1,
        reference: '7KQ2M9XDPA-R1',
        reason: 'DAMAGED',
        note: 'The jar arrived cracked.',
        lines: {
          create: [
            { orderItemId: TEA_LINE, packs: 2 },
            { orderItemId: ASH_LINE, packs: 1 },
          ],
        },
      },
      select: { id: true },
    });
    expect(tx.orderReturnPhoto.updateMany.mock.calls).toEqual([
      [
        {
          where: { id: PHOTO_2, orderId: ORDER, returnId: null },
          data: { returnId: RETURN, position: 1 },
        },
      ],
      [
        {
          where: { id: PHOTO_1, orderId: ORDER, returnId: null },
          data: { returnId: RETURN, position: 2 },
        },
      ],
    ]);
    expect(tx.order.updateMany.mock.invocationCallOrder[0]).toBeLessThan(
      tx.order.findUniqueOrThrow.mock.invocationCallOrder[0],
    );
  });

  it("answers 404 for someone else's order", async () => {
    const { service, tx } = setup();
    tx.order.updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(service.ask(USER, ORDER, input, NOW)).rejects.toEqual(
      new NotFoundException(ORDER_NOT_FOUND),
    );
    expect(tx.orderReturn.create).not.toHaveBeenCalled();
  });

  it('refuses an order not delivered, or past its 7 days', async () => {
    const { service, tx } = setup();
    tx.order.findUniqueOrThrow.mockResolvedValueOnce(
      orderRow({ status: 'SHIPPED', deliveredAt: null }),
    );
    await expect(service.ask(USER, ORDER, input, NOW)).rejects.toEqual(
      new ConflictException(NOT_RETURNABLE),
    );

    await expect(
      service.ask(USER, ORDER, input, SEVEN_DAYS_LATER),
    ).rejects.toEqual(new ConflictException(RETURN_DAYS_OVER));
    expect(tx.orderReturn.create).not.toHaveBeenCalled();
  });

  it('numbers a later return after the earlier ones, and refuses an eleventh', async () => {
    const { service, tx } = setup();
    tx.order.findUniqueOrThrow.mockResolvedValueOnce(
      orderRow({ _count: { returns: 2 } }),
    );
    await service.ask(USER, ORDER, input, NOW);
    expect(tx.orderReturn.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          number: 3,
          reference: '7KQ2M9XDPA-R3',
        }) as unknown,
      }),
    );

    tx.order.findUniqueOrThrow.mockResolvedValueOnce(
      orderRow({ _count: { returns: 10 } }),
    );
    await expect(service.ask(USER, ORDER, input, NOW)).rejects.toEqual(
      new ConflictException(TOO_MANY_RETURNS),
    );
  });

  it('refuses a line the order does not have', async () => {
    const { service, tx } = setup();

    await expect(
      service.ask(
        USER,
        ORDER,
        { ...input, lines: [{ sku: 'NEEM-SOAP-75', packs: 1 }] },
        NOW,
      ),
    ).rejects.toMatchObject({
      response: {
        errors: [
          { field: 'lines', message: 'This order has no line NEEM-SOAP-75' },
        ],
      },
    });
    expect(tx.orderReturn.create).not.toHaveBeenCalled();
  });

  it('counts the packs earlier returns asked for, and refuses more than are left', async () => {
    const { service, tx } = setup();
    const asked = orderRow();
    asked.items[1].returnLines = [{ packs: 1 }, { packs: 1 }] as never[];
    tx.order.findUniqueOrThrow.mockResolvedValue(asked);

    await expect(service.ask(USER, ORDER, input, NOW)).rejects.toEqual(
      new ConflictException(
        'Only 1 pack of Tulsi Green Tea can still be returned.',
      ),
    );

    await expect(
      service.ask(
        USER,
        ORDER,
        { ...input, lines: [{ sku: 'TULSI-TEA-100', packs: 1 }] },
        NOW,
      ),
    ).resolves.toBeUndefined();
    expect(tx.orderReturn.create).toHaveBeenCalledTimes(1);
  });

  it("leaves out a refused return's packs, which may be asked for again (part 16B)", async () => {
    const { service, tx } = setup();

    await service.ask(USER, ORDER, input, NOW);

    const [query] = tx.order.findUniqueOrThrow.mock.calls[0] as [
      { select: { items: { select: { returnLines: object } } } },
    ];
    expect(query.select.items.select.returnLines).toEqual({
      where: { orderReturn: { status: { not: 'REFUSED' } } },
      select: { packs: true },
    });
  });

  it('refuses a photo that is not waiting for this order, so nothing is kept', async () => {
    const { service, tx } = setup();
    tx.orderReturnPhoto.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });

    await expect(service.ask(USER, ORDER, input, NOW)).rejects.toMatchObject({
      response: { errors: [{ field: 'photoIds', message: PHOTO_NOT_FOUND }] },
    });
  });
});

describe('ReturnsService.ofOrder', () => {
  it("shows an order's returns, the first first, each line by its SKU and product in the order's order", async () => {
    const { service, prisma } = setup();
    prisma.orderReturn.findMany.mockResolvedValueOnce([
      {
        reference: '7KQ2M9XDPA-R1',
        status: 'REQUESTED',
        reason: 'WRONG_ITEM',
        note: 'Not what I ordered.',
        createdAt: NOW,
        lines: [
          {
            packs: 1,
            orderItem: {
              sku: 'ASH-CAP-60',
              productName: 'Ashwagandha Capsules',
            },
          },
        ],
        _count: { photos: 2 },
      },
    ]);

    await expect(service.ofOrder(ORDER)).resolves.toEqual([
      {
        reference: '7KQ2M9XDPA-R1',
        status: 'REQUESTED',
        reason: 'WRONG_ITEM',
        note: 'Not what I ordered.',
        createdAt: NOW,
        lines: [
          { sku: 'ASH-CAP-60', productName: 'Ashwagandha Capsules', packs: 1 },
        ],
        photos: 2,
      },
    ]);
    const [query] = prisma.orderReturn.findMany.mock.calls[0] as [
      {
        where: object;
        orderBy: object;
        select: { lines: { orderBy: object } };
      },
    ];
    expect(query.where).toEqual({ orderId: ORDER });
    expect(query.orderBy).toEqual({ number: 'asc' });
    expect(query.select.lines.orderBy).toEqual({
      orderItem: { position: 'asc' },
    });
  });

  it('shows each step staff took, what arrived and the money going back (part 16B)', async () => {
    const { service, prisma } = setup();
    const steps = {
      decidedAt: NOW,
      refusalReason: null,
      pickupBookedAt: NOW,
      courierName: 'Delhivery',
      trackingNumber: 'DLV99001',
      receivedAt: NOW,
      checkNote: 'One jar was missing.',
      refund: {
        amountRupees: 449,
        deliveryRupees: 0,
        status: 'PENDING',
        createdAt: NOW,
        givenBackAt: null,
      },
    };
    prisma.orderReturn.findMany.mockResolvedValueOnce([
      {
        reference: '7KQ2M9XDPA-R1',
        status: 'REFUNDED',
        reason: 'DAMAGED',
        note: 'Cracked.',
        createdAt: NOW,
        ...steps,
        lines: [
          {
            packs: 2,
            arrivedPacks: 1,
            orderItem: {
              sku: 'ASH-CAP-60',
              productName: 'Ashwagandha Capsules',
            },
          },
        ],
        _count: { photos: 1 },
      },
    ]);

    await expect(service.ofOrder(ORDER)).resolves.toEqual([
      {
        reference: '7KQ2M9XDPA-R1',
        status: 'REFUNDED',
        reason: 'DAMAGED',
        note: 'Cracked.',
        createdAt: NOW,
        ...steps,
        lines: [
          {
            sku: 'ASH-CAP-60',
            productName: 'Ashwagandha Capsules',
            packs: 2,
            arrivedPacks: 1,
          },
        ],
        photos: 1,
      },
    ]);
    const [query] = prisma.orderReturn.findMany.mock.calls[0] as [
      { select: Record<string, unknown> },
    ];
    expect(query.select).toMatchObject({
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
    });
    // Never who on the staff took a step.
    expect(query.select).not.toHaveProperty('decidedBy');
    expect(query.select).not.toHaveProperty('decidedById');
  });
});

describe('ReturnsService.clearWaitingPhotos', () => {
  it('deletes the photos never sent an hour after their upload, with their files, at most 100 a run', async () => {
    const { service, prisma, photos } = setup();
    prisma.orderReturnPhoto.findMany.mockResolvedValueOnce([
      { id: PHOTO_1, fileKey: 'key-1' },
      { id: PHOTO_2, fileKey: 'key-2' },
    ]);

    await expect(service.clearWaitingPhotos(NOW)).resolves.toBe(2);

    expect(prisma.orderReturnPhoto.findMany).toHaveBeenCalledWith({
      where: {
        returnId: null,
        createdAt: { lte: new Date('2026-11-12T04:00:00.000Z') },
      },
      orderBy: { createdAt: 'asc' },
      take: 100,
      select: { id: true, fileKey: true },
    });
    expect(prisma.orderReturnPhoto.deleteMany.mock.calls).toEqual([
      [{ where: { id: PHOTO_1, returnId: null } }],
      [{ where: { id: PHOTO_2, returnId: null } }],
    ]);
    expect(photos.remove.mock.calls).toEqual([
      ['returns/key-1-large.webp'],
      ['returns/key-1-small.webp'],
      ['returns/key-2-large.webp'],
      ['returns/key-2-small.webp'],
    ]);
  });

  it('keeps one sent with a return meanwhile, files and all', async () => {
    const { service, prisma, photos } = setup();
    prisma.orderReturnPhoto.findMany.mockResolvedValueOnce([
      { id: PHOTO_1, fileKey: 'key-1' },
    ]);
    prisma.orderReturnPhoto.deleteMany.mockResolvedValueOnce({ count: 0 });

    await expect(service.clearWaitingPhotos(NOW)).resolves.toBe(0);
    expect(photos.remove).not.toHaveBeenCalled();
  });

  it('logs a file it could not delete, and goes on', async () => {
    const { service, prisma, photos, logger } = setup();
    prisma.orderReturnPhoto.findMany.mockResolvedValueOnce([
      { id: PHOTO_1, fileKey: 'key-1' },
      { id: PHOTO_2, fileKey: 'key-2' },
    ]);
    photos.remove.mockRejectedValueOnce(new Error('busy'));

    await expect(service.clearWaitingPhotos(NOW)).resolves.toBe(2);
    expect(logger.warn).toHaveBeenCalledWith(
      { err: new Error('busy'), fileKey: 'key-1' },
      'Return photo files not deleted',
    );
    expect(photos.remove).toHaveBeenCalledWith('returns/key-2-large.webp');
  });
});

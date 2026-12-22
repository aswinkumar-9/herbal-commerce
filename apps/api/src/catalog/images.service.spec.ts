import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import sharp from 'sharp';
import { AuditService } from '../audit/audit.service';
import { RetryLaterException } from '../common/retry-later.exception';
import { MediaStorage } from '../media/media-storage';
import { PrismaService } from '../prisma/prisma.service';
import { IMAGE_ORDER } from './image-files';
import { detectImageType } from './image-processing';
import {
  IMAGE_NOT_FOUND,
  ImagesService,
  LAST_IMAGE_OF_LIVE_PRODUCT,
  TOO_MANY_IMAGES,
} from './images.service';

const ID = '6c5b4a39-2817-4f06-b5e4-d3c2b1a09f8e';
const PRODUCT = '3f2b8c1d-5e6a-4b7c-8d9e-0f1a2b3c4d5e';
const KEY = 'b1c2d3e4-5f60-4a7b-8c9d-0e1f2a3b4c5d';
const BASE = 'http://127.0.0.1:3000/media';
const createdAt = new Date('2026-11-05T10:30:00.000Z');
const context = {
  actorId: '5d1e8c2a-7b3f-4e9a-a1c6-2f8d0b4e7a93',
  ip: '203.0.113.7',
  requestId: 'request-1',
};

// An image as the query returns it.
function stored(changes: object = {}) {
  return {
    id: ID,
    productId: PRODUCT,
    fileKey: KEY,
    width: 800,
    height: 600,
    altText: null,
    position: 0,
    createdAt,
    updatedAt: createdAt,
    ...changes,
  };
}

// The same image as staff see it.
function shown(changes: object = {}) {
  const { fileKey, ...image } = stored(changes);
  return {
    ...image,
    url: `${BASE}/products/${fileKey}-large.webp`,
    thumbnailUrl: `${BASE}/products/${fileKey}-small.webp`,
  };
}

// What counting a product's images answers: how many, and the last place.
function images(count: number, lastPosition: number | null) {
  return { _count: { _all: count }, _max: { position: lastPosition } };
}

function setup() {
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([{ id: PRODUCT }]),
    productImage: {
      count: jest.fn().mockResolvedValue(0),
      aggregate: jest.fn().mockResolvedValue(images(0, null)),
      create: jest.fn((args: { data: object }) =>
        Promise.resolve(stored(args.data)),
      ),
      findUniqueOrThrow: jest.fn().mockResolvedValue(stored()),
      update: jest.fn().mockResolvedValue(stored({ altText: 'Back label' })),
      findUnique: jest.fn().mockResolvedValue({ productId: PRODUCT }),
      delete: jest.fn().mockResolvedValue({ id: ID }),
    },
    product: {
      findUniqueOrThrow: jest.fn().mockResolvedValue({ isActive: false }),
    },
  };
  const prisma = {
    product: {
      findUnique: jest.fn().mockResolvedValue({ images: [stored()] }),
    },
    $transaction: jest.fn((run: (client: typeof tx) => unknown) => run(tx)),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  // The files saved and not deleted again.
  const files = new Map<string, Buffer>();
  const media = {
    save: jest.fn((name: string, data: Buffer) => {
      files.set(name, data);
      return Promise.resolve();
    }),
    remove: jest.fn((name: string) => {
      files.delete(name);
      return Promise.resolve();
    }),
    url: jest.fn((name: string) => `${BASE}/${name}`),
  };
  const logger = { info: jest.fn(), warn: jest.fn() };
  const service = new ImagesService(
    prisma as unknown as PrismaService,
    audit as unknown as AuditService,
    media as unknown as MediaStorage,
    logger as unknown as PinoLogger,
  );
  return { service, prisma, tx, audit, media, files, logger };
}

// The key of the files saved first.
function savedKey(media: { save: jest.Mock }): string {
  const [name] = media.save.mock.calls[0] as [string];
  const key = /^products\/([0-9a-f-]{36})-large\.webp$/.exec(name)?.[1];
  expect(key).toBeDefined();
  return key ?? '';
}

let photo: Buffer;

beforeAll(async () => {
  photo = await sharp({
    create: { width: 800, height: 600, channels: 3, background: '#4a8c5a' },
  })
    .jpeg()
    .toBuffer();
});

describe('ImagesService.listForProduct', () => {
  it('lists the images of a product, the main photo first, with the addresses of their files', async () => {
    const { service, prisma } = setup();

    await expect(service.listForProduct(PRODUCT)).resolves.toEqual({
      images: [shown()],
    });
    expect(prisma.product.findUnique).toHaveBeenCalledWith({
      where: { id: PRODUCT },
      select: { images: { orderBy: IMAGE_ORDER, select: expect.any(Object) } },
    });
    expect(IMAGE_ORDER).toEqual([
      { position: 'asc' },
      { createdAt: 'asc' },
      { id: 'asc' },
    ]);
  });

  it('answers 404 for an unknown product', async () => {
    const { service, prisma } = setup();
    prisma.product.findUnique.mockResolvedValue(null);

    await expect(service.listForProduct(PRODUCT)).rejects.toThrow(
      new NotFoundException('Product not found'),
    );
  });
});

describe('ImagesService.create', () => {
  it('saves two WebP files under a new key, then records the image and its audit entry in one transaction', async () => {
    const { service, tx, audit, media, files, logger } = setup();

    const image = await service.create(PRODUCT, photo, 'image/jpeg', context);

    const key = savedKey(media);
    expect([...files.keys()]).toEqual([
      `products/${key}-large.webp`,
      `products/${key}-small.webp`,
    ]);
    for (const file of files.values()) {
      expect(detectImageType(file)).toBe('image/webp');
    }
    expect(tx.productImage.create).toHaveBeenCalledWith({
      data: {
        productId: PRODUCT,
        fileKey: key,
        width: 800,
        height: 600,
        position: 0,
      },
      select: expect.any(Object),
    });
    expect(audit.record).toHaveBeenCalledWith(tx, {
      ...context,
      action: 'image.created',
      targetType: 'image',
      targetId: ID,
      after: {
        productId: PRODUCT,
        fileKey: key,
        width: 800,
        height: 600,
        altText: null,
        position: 0,
      },
    });
    expect(image).toEqual(shown({ fileKey: key }));
    expect(logger.info).toHaveBeenCalledWith(
      { imageId: ID, productId: PRODUCT, actorId: context.actorId },
      'Image added',
    );
    // The files exist before the image is recorded.
    expect(media.save.mock.invocationCallOrder[1]).toBeLessThan(
      tx.$queryRaw.mock.invocationCallOrder[0],
    );
  });

  it('gives every upload a new key', async () => {
    const { service, media } = setup();

    await service.create(PRODUCT, photo, 'image/jpeg', context);
    await service.create(PRODUCT, photo, 'image/jpeg', context);

    const [first, , second] = media.save.mock.calls.map(([name]) => name);
    expect(first).not.toBe(second);
  });

  it('checks at most 2 images at once with 10 waiting, and answers 503 to the next', async () => {
    const { service } = setup();

    // All 13 start before any check has finished.
    const results = await Promise.allSettled(
      Array.from({ length: 13 }, () =>
        service.create(PRODUCT, photo, 'image/jpeg', context),
      ),
    );

    const refused = results.filter((result) => result.status === 'rejected');
    expect(results.length - refused.length).toBe(12);
    expect(refused).toHaveLength(1);
    const error = (refused[0] as PromiseRejectedResult).reason as unknown;
    expect(error).toBeInstanceOf(RetryLaterException);
    expect((error as RetryLaterException).getStatus()).toBe(503);
  });

  it('locks the product, then counts its images, then records the new one', async () => {
    const { service, tx } = setup();

    await service.create(PRODUCT, photo, 'image/jpeg', context);

    const [sql, id] = tx.$queryRaw.mock.calls[0] as [string[], string];
    expect(sql.join('?')).toMatch(
      /FROM products WHERE id = \?::uuid FOR UPDATE/,
    );
    expect(id).toBe(PRODUCT);
    expect(tx.productImage.aggregate).toHaveBeenCalledWith({
      where: { productId: PRODUCT },
      _count: { _all: true },
      _max: { position: true },
    });
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      tx.productImage.aggregate.mock.invocationCallOrder[0],
    );
    expect(tx.productImage.aggregate.mock.invocationCallOrder[0]).toBeLessThan(
      tx.productImage.create.mock.invocationCallOrder[0],
    );
  });

  it('puts a new image after the last one, also once staff have ordered them', async () => {
    const { service, tx } = setup();
    const position = () => {
      const [args] = tx.productImage.create.mock.lastCall as [
        { data: { position: number } },
      ];
      return args.data.position;
    };

    // Ordered: in places 0, 1 and 2.
    tx.productImage.aggregate.mockResolvedValue(images(3, 2));
    await service.create(PRODUCT, photo, 'image/jpeg', context);
    expect(position()).toBe(3);

    // Never ordered: all in place 0, oldest first, so 1 is still last.
    tx.productImage.aggregate.mockResolvedValue(images(2, 0));
    await service.create(PRODUCT, photo, 'image/jpeg', context);
    expect(position()).toBe(1);

    // No place after the last one: the same, and the newest goes last.
    tx.productImage.aggregate.mockResolvedValue(images(1, 9999));
    await service.create(PRODUCT, photo, 'image/jpeg', context);
    expect(position()).toBe(9999);
  });

  it('takes a sixth image, refuses a seventh with 409, and deletes its files', async () => {
    const { service, tx, audit, files, media } = setup();
    tx.productImage.aggregate.mockResolvedValue(images(5, 4));
    await service.create(PRODUCT, photo, 'image/jpeg', context);
    expect(files.size).toBe(2);

    files.clear();
    media.save.mockClear();
    tx.productImage.create.mockClear();
    audit.record.mockClear();
    tx.productImage.aggregate.mockResolvedValue(images(6, 5));

    await expect(
      service.create(PRODUCT, photo, 'image/jpeg', context),
    ).rejects.toThrow(new ConflictException(TOO_MANY_IMAGES));
    expect(TOO_MANY_IMAGES).toBe(
      'A product has at most 6 images. Delete one first.',
    );
    expect(tx.productImage.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
    const key = savedKey(media);
    expect(media.remove).toHaveBeenCalledWith(`products/${key}-large.webp`);
    expect(media.remove).toHaveBeenCalledWith(`products/${key}-small.webp`);
    expect(files.size).toBe(0);
  });

  it('answers 404 for an unknown product, and deletes the files', async () => {
    const { service, tx, files } = setup();
    tx.$queryRaw.mockResolvedValue([]);

    await expect(
      service.create(PRODUCT, photo, 'image/jpeg', context),
    ).rejects.toThrow(new NotFoundException('Product not found'));
    expect(tx.productImage.create).not.toHaveBeenCalled();
    expect(files.size).toBe(0);
  });

  it('refuses an image that fails the checks before saving anything', async () => {
    const { service, prisma, media } = setup();

    await expect(
      service.create(
        PRODUCT,
        Buffer.from('not an image'),
        'image/jpeg',
        context,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(media.save).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('still answers with the first error when the files cannot be deleted, and logs them', async () => {
    const { service, tx, media, logger } = setup();
    tx.productImage.aggregate.mockResolvedValue(images(6, 5));
    media.remove.mockRejectedValue(new Error('Disk unavailable'));

    await expect(
      service.create(PRODUCT, photo, 'image/jpeg', context),
    ).rejects.toThrow(new ConflictException(TOO_MANY_IMAGES));
    expect(logger.warn).toHaveBeenCalledWith(
      { err: new Error('Disk unavailable'), fileKey: savedKey(media) },
      'Image files not deleted',
    );
  });
});

describe('ImagesService.remove', () => {
  it('locks the product, then the image, deletes it, records what it was, then deletes its files', async () => {
    const { service, tx, audit, media, logger } = setup();
    tx.productImage.count.mockResolvedValue(2);

    await expect(service.remove(ID, context)).resolves.toBeUndefined();

    expect(tx.productImage.findUnique).toHaveBeenCalledWith({
      where: { id: ID },
      select: { productId: true },
    });
    const sql = tx.$queryRaw.mock.calls.map(([parts]) =>
      (parts as string[]).join('?'),
    );
    expect(sql[0]).toMatch(/FROM products WHERE id = \?::uuid FOR UPDATE/);
    expect(sql[1]).toMatch(
      /FROM product_images WHERE id = \?::uuid FOR UPDATE/,
    );
    expect(tx.$queryRaw.mock.calls.map(([, id]) => id as string)).toEqual([
      PRODUCT,
      ID,
    ]);
    expect(tx.productImage.count).toHaveBeenCalledWith({
      where: { productId: PRODUCT },
    });
    expect(tx.productImage.delete).toHaveBeenCalledWith({
      where: { id: ID },
      select: { id: true },
    });
    expect(tx.$queryRaw.mock.invocationCallOrder[1]).toBeLessThan(
      tx.productImage.delete.mock.invocationCallOrder[0],
    );
    expect(audit.record).toHaveBeenCalledWith(tx, {
      ...context,
      action: 'image.deleted',
      targetType: 'image',
      targetId: ID,
      before: {
        productId: PRODUCT,
        fileKey: KEY,
        width: 800,
        height: 600,
        altText: null,
        position: 0,
      },
    });
    expect(media.remove.mock.calls).toEqual([
      [`products/${KEY}-large.webp`],
      [`products/${KEY}-small.webp`],
    ]);
    expect(audit.record.mock.invocationCallOrder[0]).toBeLessThan(
      media.remove.mock.invocationCallOrder[0],
    );
    expect(logger.info).toHaveBeenCalledWith(
      { imageId: ID, productId: PRODUCT, actorId: context.actorId },
      'Image deleted',
    );
  });

  it("lets a draft lose its last image, but refuses a live product's last one with 409", async () => {
    const { service, tx, audit, media } = setup();
    tx.productImage.count.mockResolvedValue(1);

    await service.remove(ID, context);
    expect(tx.productImage.delete).toHaveBeenCalledTimes(1);

    tx.product.findUniqueOrThrow.mockResolvedValue({ isActive: true });
    tx.productImage.delete.mockClear();
    audit.record.mockClear();
    media.remove.mockClear();

    await expect(service.remove(ID, context)).rejects.toThrow(
      new ConflictException(LAST_IMAGE_OF_LIVE_PRODUCT),
    );
    expect(tx.product.findUniqueOrThrow).toHaveBeenLastCalledWith({
      where: { id: PRODUCT },
      select: { isActive: true },
    });
    expect(tx.productImage.delete).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
    expect(media.remove).not.toHaveBeenCalled();

    // With a second image, the live product may lose one.
    tx.productImage.count.mockResolvedValue(2);
    await service.remove(ID, context);
    expect(tx.productImage.delete).toHaveBeenCalledTimes(1);
  });

  it('answers 404 for an unknown image, and deletes nothing', async () => {
    const { service, tx, media } = setup();
    tx.productImage.findUnique.mockResolvedValue(null);

    await expect(service.remove(ID, context)).rejects.toThrow(
      new NotFoundException(IMAGE_NOT_FOUND),
    );
    expect(tx.$queryRaw).not.toHaveBeenCalled();

    // Or one deleted at the same moment, found gone once locked.
    tx.productImage.findUnique.mockResolvedValue({ productId: PRODUCT });
    tx.$queryRaw
      .mockResolvedValueOnce([{ id: PRODUCT }])
      .mockResolvedValueOnce([]);
    await expect(service.remove(ID, context)).rejects.toThrow(
      new NotFoundException(IMAGE_NOT_FOUND),
    );
    expect(tx.productImage.delete).not.toHaveBeenCalled();
    expect(media.remove).not.toHaveBeenCalled();
  });

  it('keeps the files when the deletion fails, and still deletes the image when a file cannot be', async () => {
    const { service, tx, media, logger } = setup();
    tx.productImage.delete.mockRejectedValue(new Error('Database unavailable'));

    await expect(service.remove(ID, context)).rejects.toThrow(
      'Database unavailable',
    );
    expect(media.remove).not.toHaveBeenCalled();

    tx.productImage.delete.mockResolvedValue({ id: ID });
    media.remove.mockRejectedValue(new Error('Disk unavailable'));
    await expect(service.remove(ID, context)).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledWith(
      { err: new Error('Disk unavailable'), fileKey: KEY },
      'Image files not deleted',
    );
  });
});

describe('ImagesService.update', () => {
  it('locks the image, saves only what changes, and records it before and after', async () => {
    const { service, tx, audit, logger } = setup();

    await expect(
      service.update(ID, { altText: 'Back label', position: 0 }, context),
    ).resolves.toEqual(shown({ altText: 'Back label' }));

    const [sql, id] = tx.$queryRaw.mock.calls[0] as [string[], string];
    expect(sql.join('?')).toMatch(
      /FROM product_images WHERE id = \?::uuid FOR UPDATE/,
    );
    expect(id).toBe(ID);
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      tx.productImage.findUniqueOrThrow.mock.invocationCallOrder[0],
    );
    expect(tx.productImage.update).toHaveBeenCalledWith({
      where: { id: ID },
      data: { altText: 'Back label' },
      select: expect.any(Object),
    });
    expect(audit.record).toHaveBeenCalledWith(tx, {
      ...context,
      action: 'image.updated',
      targetType: 'image',
      targetId: ID,
      before: { altText: null },
      after: { altText: 'Back label' },
    });
    expect(logger.info).toHaveBeenCalledWith(
      { imageId: ID, actorId: context.actorId },
      'Image changed',
    );
  });

  it('changes and records nothing when every value is already the same', async () => {
    const { service, tx, audit, logger } = setup();

    await expect(
      service.update(ID, { altText: null, position: 0 }, context),
    ).resolves.toEqual(shown());
    expect(tx.productImage.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
    expect(logger.info).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown image, and changes nothing', async () => {
    const { service, tx } = setup();
    tx.$queryRaw.mockResolvedValue([]);

    await expect(service.update(ID, { position: 1 }, context)).rejects.toThrow(
      new NotFoundException(IMAGE_NOT_FOUND),
    );
    expect(tx.productImage.update).not.toHaveBeenCalled();
  });
});

describe('ImagesService.reorder', () => {
  const SECOND = '8d0f7780-8536-41ef-a55c-f18c2b01bf18';
  const THIRD = '9e1a8891-9647-42f0-b66d-0a9d3c12c029';

  // The product's lock answers first, then the images with their places.
  function reorderSetup(
    positions: Record<string, number>,
    product = [{ id: PRODUCT }],
  ) {
    const ready = setup();
    ready.tx.$queryRaw
      .mockResolvedValueOnce(product)
      .mockResolvedValueOnce(
        Object.entries(positions).map(([id, position]) => ({ id, position })),
      );
    return ready;
  }

  it('gives each image its place in the list, records each one that moved, and answers the new list', async () => {
    const { service, tx, audit, logger } = reorderSetup({
      [ID]: 0,
      [SECOND]: 5,
      [THIRD]: 2,
    });

    await expect(
      service.reorder(PRODUCT, { ids: [SECOND, ID, THIRD] }, context),
    ).resolves.toEqual({ images: [shown()] });

    expect(tx.productImage.update.mock.calls).toEqual([
      [{ where: { id: SECOND }, data: { position: 0 }, select: { id: true } }],
      [{ where: { id: ID }, data: { position: 1 }, select: { id: true } }],
    ]);
    expect(audit.record.mock.calls).toEqual([
      [
        tx,
        {
          ...context,
          action: 'image.updated',
          targetType: 'image',
          targetId: SECOND,
          before: { position: 5 },
          after: { position: 0 },
        },
      ],
      [
        tx,
        {
          ...context,
          action: 'image.updated',
          targetType: 'image',
          targetId: ID,
          before: { position: 0 },
          after: { position: 1 },
        },
      ],
    ]);
    expect(logger.info).toHaveBeenCalledWith(
      { productId: PRODUCT, moved: 2, actorId: context.actorId },
      'Images reordered',
    );
  });

  it('locks the product as uploads and deletions do, then its images in the order of their IDs', async () => {
    const { service, tx } = reorderSetup({ [ID]: 0 });

    await service.reorder(PRODUCT, { ids: [ID] }, context);

    const [product, images] = tx.$queryRaw.mock.calls as [
      [TemplateStringsArray, ...unknown[]],
      [TemplateStringsArray, ...unknown[]],
    ];
    expect(product[0].join('?')).toMatch(
      /FROM products WHERE id = \?::uuid FOR UPDATE/,
    );
    expect(product.slice(1)).toEqual([PRODUCT]);
    expect(images[0].join('?')).toMatch(
      /FROM product_images\s+WHERE "productId" = \?::uuid\s+ORDER BY id FOR NO KEY UPDATE/,
    );
    expect(images.slice(1)).toEqual([PRODUCT]);
  });

  it('changes and records nothing when the order is the same', async () => {
    const { service, tx, audit, logger } = reorderSetup({
      [ID]: 0,
      [SECOND]: 1,
    });

    await expect(
      service.reorder(PRODUCT, { ids: [ID, SECOND] }, context),
    ).resolves.toEqual({ images: [shown()] });
    expect(tx.productImage.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
    expect(logger.info).not.toHaveBeenCalled();
  });

  it.each([
    ['an image is missing', [ID]],
    ['an image is unknown', [ID, THIRD]],
    ['the list is longer', [ID, SECOND, THIRD]],
  ])('answers 409 and changes nothing when %s', async (_case, ids) => {
    const { service, tx, audit } = reorderSetup({ [ID]: 0, [SECOND]: 1 });

    await expect(service.reorder(PRODUCT, { ids }, context)).rejects.toThrow(
      new ConflictException(
        "The product's images changed while you were ordering them. Reload and try again.",
      ),
    );
    expect(tx.productImage.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown product, and changes nothing', async () => {
    const { service, tx, audit } = reorderSetup({}, []);

    await expect(
      service.reorder(PRODUCT, { ids: [ID] }, context),
    ).rejects.toThrow(new NotFoundException('Product not found'));
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.productImage.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });
});

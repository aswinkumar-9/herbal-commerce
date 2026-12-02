import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { PinoLogger } from 'nestjs-pino';
import type { AuditService } from '../audit/audit.service';
import type { PrivateMediaStorage } from '../media/private-media-storage';
import type { NotificationsService } from '../notifications/notifications.service';
import type { PaymentsService } from '../payments/payments.service';
import type { PrismaService } from '../prisma/prisma.service';
import { StaffReturnsService } from './staff-returns.service';

const RETURN_ID = '6a1f2b3c-4d5e-4f60-8a7b-9c0d1e2f3a41';
const ORDER_ID = '4f7c2a9e-3b1d-4e8a-9c6f-2d5b8e1a7c30';
const AFTER = '5a8d3b0f-4c2e-4f9b-8d7a-3e6c9f2b8d41';
const REFUND_ID = 'f1f1f1f1-f1f1-4f1f-8f1f-f1f1f1f1f101';
const ASH_VARIANT = '55555555-5555-4555-8555-555555555551';
const TEA_VARIANT = '55555555-5555-4555-8555-555555555553';
const NOW = new Date('2026-12-02T06:00:00.000Z');
const CONTEXT = { actorId: 'staff-1', ip: '127.0.0.1', requestId: 'req-1' };
const ADMIN = { withMoney: false };
const SUPER_USER = { withMoney: true };

// A return of 2 of 3 Ashwagandha packs and 1 of 2 teas, whose pickup is
// booked.
const ROW = {
  id: RETURN_ID,
  reference: '7KQ2M9XDPA-R1',
  status: 'PICKUP_BOOKED',
  reason: 'DAMAGED',
  note: 'Two jars cracked.',
  createdAt: NOW,
  decidedAt: NOW,
  refusalReason: null,
  pickupBookedAt: NOW,
  courierName: 'Delhivery',
  trackingNumber: 'DLV99001',
  receivedAt: null,
  checkNote: null,
  decidedBy: { fullName: 'Ada' },
  pickupBookedBy: { fullName: 'Ada' },
  receivedBy: null,
  order: {
    id: ORDER_ID,
    reference: '7KQ2M9XDPA',
    deliveredAt: NOW,
    deliveryChargeRupees: 0,
    deliveryName: 'Asha K',
    deliveryPhone: '9845012345',
    deliveryLine1: '12 Road',
    deliveryLine2: null,
    deliveryCity: 'Kochi',
    deliveryState: 'Kerala',
    deliveryPincode: '682001',
  },
  lines: [
    {
      packs: 2,
      arrivedPacks: null,
      backOnSalePacks: null,
      orderItem: {
        sku: 'ASH-60',
        productName: 'Ashwagandha Capsules',
        priceRupees: 449,
        variantId: ASH_VARIANT,
      },
    },
    {
      packs: 1,
      arrivedPacks: null,
      backOnSalePacks: null,
      orderItem: {
        sku: 'TUL-100',
        productName: 'Tulsi Tea',
        priceRupees: 199,
        variantId: TEA_VARIANT,
      },
    },
  ],
  photos: [{ position: 1, width: 1600, height: 1205 }],
  refund: null,
};

// The batches the order took from: AS2 (3 packs, long left) and AS0 (1,
// under 6 months left) for Ashwagandha, TT3 (2) for the tea.
const HELD = [
  { batchId: 'b-as2', _sum: { change: -3 } },
  { batchId: 'b-as0', _sum: { change: -1 } },
  { batchId: 'b-tt3', _sum: { change: -2 } },
  // Given back in full: not offered.
  { batchId: 'b-gone', _sum: { change: 0 } },
];
const BATCHES = [
  {
    id: 'b-as2',
    variantId: ASH_VARIANT,
    batchNumber: 'AS2',
    expiresOn: new Date('2027-08-31'),
  },
  {
    id: 'b-tt3',
    variantId: TEA_VARIANT,
    batchNumber: 'TT3',
    expiresOn: new Date('2027-06-20'),
  },
  {
    id: 'b-as0',
    variantId: ASH_VARIANT,
    batchNumber: 'AS0',
    expiresOn: new Date('2027-04-30'),
  },
];

// The order as its money is worked out: 3 + 2 packs, and this return's
// lines as counted.
function orderForMoney(
  arrived: [number | null, number | null],
  {
    deliveryChargeRupees = 0,
    otherArrived = 0,
    deliveryBack = false,
  }: {
    deliveryChargeRupees?: number;
    otherArrived?: number;
    deliveryBack?: boolean;
  } = {},
) {
  return {
    deliveryChargeRupees,
    items: [{ packs: 3 }, { packs: 2 }],
    returns: [
      // Another return of the order first: this one is found by its ID.
      {
        id: 'other-return',
        lines: [
          { arrivedPacks: otherArrived, orderItem: { priceRupees: 449 } },
        ],
      },
      {
        id: RETURN_ID,
        lines: [
          { arrivedPacks: arrived[0], orderItem: { priceRupees: 449 } },
          { arrivedPacks: arrived[1], orderItem: { priceRupees: 199 } },
        ],
      },
    ],
    payment: { refunds: deliveryBack ? [{ id: 'earlier' }] : [] },
  };
}

function setup() {
  const committed = jest.fn();
  const prisma = {
    orderReturn: {
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn().mockResolvedValue(ROW),
      findUniqueOrThrow: jest.fn().mockResolvedValue({
        orderId: ORDER_ID,
        reference: '7KQ2M9XDPA-R1',
        courierName: 'Delhivery',
        trackingNumber: 'DLV99001',
      }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      update: jest.fn().mockResolvedValue({}),
    },
    orderReturnLine: {
      findMany: jest.fn().mockResolvedValue([
        {
          id: 'line-ash',
          packs: 2,
          orderItem: { sku: 'ASH-60', variantId: ASH_VARIANT },
        },
        {
          id: 'line-tea',
          packs: 1,
          orderItem: { sku: 'TUL-100', variantId: TEA_VARIANT },
        },
      ]),
      update: jest.fn().mockResolvedValue({}),
    },
    orderReturnPhoto: {
      findFirst: jest.fn().mockResolvedValue({ fileKey: 'key-1' }),
    },
    order: {
      findUniqueOrThrow: jest.fn().mockResolvedValue(orderForMoney([2, 1])),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    stockMovement: {
      groupBy: jest.fn().mockResolvedValue(HELD),
      createMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    stockBatch: { findMany: jest.fn().mockResolvedValue(BATCHES) },
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation(
    async (work: (client: typeof prisma) => unknown) => {
      const result = await work(prisma);
      committed();
      return result;
    },
  );
  const payments = {
    recordReturnRefund: jest.fn().mockResolvedValue(REFUND_ID),
    requestRefund: jest.fn().mockResolvedValue(undefined),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const notifications = {
    queue: jest.fn().mockResolvedValue(undefined),
    wake: jest.fn(),
  };
  const photos = {
    read: jest.fn().mockResolvedValue(Buffer.from('webp')),
  };
  const logger = { info: jest.fn() };
  const service = new StaffReturnsService(
    prisma as unknown as PrismaService,
    payments as unknown as PaymentsService,
    audit as unknown as AuditService,
    notifications as unknown as NotificationsService,
    photos as unknown as PrivateMediaStorage,
    logger as unknown as PinoLogger,
  );
  return {
    service,
    prisma,
    payments,
    audit,
    notifications,
    photos,
    committed,
  };
}

describe('StaffReturnsService', () => {
  describe('list', () => {
    it("reads one status, the oldest first, and counts each return's packs", async () => {
      const { service, prisma } = setup();
      prisma.orderReturn.findMany.mockResolvedValueOnce([
        {
          id: RETURN_ID,
          reference: '7KQ2M9XDPA-R1',
          status: 'REQUESTED',
          reason: 'DAMAGED',
          createdAt: NOW,
          order: { id: ORDER_ID, reference: '7KQ2M9XDPA' },
          lines: [{ packs: 2 }, { packs: 1 }],
        },
      ]);

      await expect(
        service.list({ limit: 50, status: 'REQUESTED', sort: 'oldest' }),
      ).resolves.toEqual({
        returns: [
          {
            id: RETURN_ID,
            reference: '7KQ2M9XDPA-R1',
            status: 'REQUESTED',
            reason: 'DAMAGED',
            createdAt: NOW,
            orderId: ORDER_ID,
            orderReference: '7KQ2M9XDPA',
            packs: 3,
          },
        ],
        nextAfter: null,
      });
      expect(prisma.orderReturn.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { status: 'REQUESTED' },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take: 51,
        }),
      );
    });

    it('continues after the last one shown, and says where the next page starts', async () => {
      const { service, prisma } = setup();
      const one = {
        id: AFTER,
        reference: 'R',
        status: 'REQUESTED',
        reason: 'DAMAGED',
        createdAt: NOW,
        order: { id: ORDER_ID, reference: 'O' },
        lines: [],
      };
      prisma.orderReturn.findMany.mockResolvedValueOnce([one, one]);

      const page = await service.list({
        limit: 1,
        after: RETURN_ID,
        sort: 'newest',
      });

      expect(page.nextAfter).toBe(AFTER);
      expect(page.returns).toHaveLength(1);
      expect(prisma.orderReturn.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          cursor: { id: RETURN_ID },
          skip: 1,
        }),
      );
    });
  });

  describe('view', () => {
    it('answers 404 for no such return', async () => {
      const { service, prisma } = setup();
      prisma.orderReturn.findUnique.mockResolvedValueOnce(null);

      await expect(service.view(RETURN_ID, ADMIN, NOW)).rejects.toThrow(
        new NotFoundException('Return not found.'),
      );
    });

    it('shows an Admin the steps, the pickup address, the photos and the batches its packs came from, but no money', async () => {
      const { service, prisma } = setup();

      const view = await service.view(RETURN_ID, ADMIN, NOW);

      expect(view).not.toHaveProperty('money');
      expect(view).toMatchObject({
        reference: '7KQ2M9XDPA-R1',
        decidedBy: 'Ada',
        pickupBookedBy: 'Ada',
        receivedBy: null,
        order: {
          id: ORDER_ID,
          pickup: { fullName: 'Asha K', phone: '9845012345', city: 'Kochi' },
        },
        photos: [{ place: 1, width: 1600, height: 1205 }],
      });
      // The latest expiry first; one with under 6 months left can't be sold.
      expect(view.lines[0]).toEqual({
        sku: 'ASH-60',
        productName: 'Ashwagandha Capsules',
        priceRupees: 449,
        packs: 2,
        arrivedPacks: null,
        backOnSalePacks: null,
        batches: [
          {
            batchNumber: 'AS2',
            expiresOn: new Date('2027-08-31'),
            packs: 3,
            sellable: true,
          },
          {
            batchNumber: 'AS0',
            expiresOn: new Date('2027-04-30'),
            packs: 1,
            sellable: false,
          },
        ],
      });
      expect(view.lines[1].batches).toEqual([
        {
          batchNumber: 'TT3',
          expiresOn: new Date('2027-06-20'),
          packs: 2,
          sellable: true,
        },
      ]);
      expect(prisma.stockMovement.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({ where: { orderId: ORDER_ID } }),
      );
      expect(prisma.stockBatch.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: { in: ['b-as2', 'b-as0', 'b-tt3'] } },
          orderBy: { expiresOn: 'desc' },
        }),
      );
    });

    it('shows a Super User nothing of money before the packs arrive', async () => {
      const { service } = setup();

      await expect(
        service.view(RETURN_ID, SUPER_USER, NOW),
      ).resolves.toMatchObject({ money: null });
    });

    it('shows a Super User what will go back once received', async () => {
      const { service, prisma } = setup();
      prisma.orderReturn.findUnique.mockResolvedValueOnce({
        ...ROW,
        status: 'RECEIVED',
      });
      prisma.order.findUniqueOrThrow.mockResolvedValueOnce(
        orderForMoney([1, 0]),
      );

      await expect(
        service.view(RETURN_ID, SUPER_USER, NOW),
      ).resolves.toMatchObject({
        money: { amountRupees: 449, deliveryRupees: 0, refund: null },
      });
    });

    it('shows a Super User the money given back', async () => {
      const { service, prisma } = setup();
      const refund = {
        id: REFUND_ID,
        amountRupees: 898,
        deliveryRupees: 0,
        status: 'PENDING',
        createdAt: NOW,
        givenBackAt: null,
      };
      prisma.orderReturn.findUnique.mockResolvedValueOnce({
        ...ROW,
        status: 'REFUNDED',
        refund,
      });

      const view = await service.view(RETURN_ID, SUPER_USER, NOW);

      expect(view.money).toEqual({
        amountRupees: 898,
        deliveryRupees: 0,
        refund: {
          id: REFUND_ID,
          status: 'PENDING',
          createdAt: NOW,
          givenBackAt: null,
        },
      });
      expect(view).not.toHaveProperty('refund');
    });
  });

  describe('photo', () => {
    it('reads the large or small file of the photo in its place', async () => {
      const { service, prisma, photos } = setup();

      await expect(service.photo(RETURN_ID, 2, 'small')).resolves.toEqual(
        Buffer.from('webp'),
      );
      expect(prisma.orderReturnPhoto.findFirst).toHaveBeenCalledWith({
        where: { returnId: RETURN_ID, position: 2 },
        select: { fileKey: true },
      });
      expect(photos.read).toHaveBeenCalledWith('returns/key-1-small.webp');
    });

    it('answers 404 for no photo there, or a file gone', async () => {
      const { service, prisma, photos } = setup();
      prisma.orderReturnPhoto.findFirst.mockResolvedValueOnce(null);
      await expect(service.photo(RETURN_ID, 3, 'large')).rejects.toThrow(
        NotFoundException,
      );
      expect(photos.read).not.toHaveBeenCalled();

      photos.read.mockResolvedValueOnce(null);
      await expect(service.photo(RETURN_ID, 1, 'large')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('accept and refuse', () => {
    it('accepts a requested return, with who and when, its email and its audit entry in one transaction', async () => {
      const { service, prisma, audit, notifications, committed } = setup();
      notifications.wake.mockImplementation(() =>
        expect(committed).toHaveBeenCalled(),
      );

      await service.accept(RETURN_ID, CONTEXT, ADMIN, NOW);

      expect(prisma.orderReturn.updateMany).toHaveBeenCalledWith({
        where: { id: RETURN_ID, status: 'REQUESTED' },
        data: { status: 'ACCEPTED', decidedAt: NOW, decidedById: 'staff-1' },
      });
      expect(notifications.queue).toHaveBeenCalledWith(prisma, {
        kind: 'RETURN_ACCEPTED',
        orderId: ORDER_ID,
        returnId: RETURN_ID,
      });
      expect(audit.record).toHaveBeenCalledWith(prisma, {
        ...CONTEXT,
        action: 'order.return_accepted',
        targetType: 'order',
        targetId: ORDER_ID,
        before: { return: '7KQ2M9XDPA-R1', status: 'REQUESTED' },
        after: { return: '7KQ2M9XDPA-R1', status: 'ACCEPTED' },
      });
      expect(notifications.wake).toHaveBeenCalledTimes(1);
    });

    it('refuses with why, kept for the customer and in the audit entry', async () => {
      const { service, prisma, audit, notifications } = setup();

      await service.refuse(
        RETURN_ID,
        { reason: 'The photos show no damage.' },
        CONTEXT,
        ADMIN,
        NOW,
      );

      expect(prisma.orderReturn.updateMany).toHaveBeenCalledWith({
        where: { id: RETURN_ID, status: 'REQUESTED' },
        data: {
          status: 'REFUSED',
          decidedAt: NOW,
          decidedById: 'staff-1',
          refusalReason: 'The photos show no damage.',
        },
      });
      expect(notifications.queue).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({ kind: 'RETURN_REFUSED' }),
      );
      expect(audit.record).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({
          action: 'order.return_refused',
          after: {
            return: '7KQ2M9XDPA-R1',
            status: 'REFUSED',
            refusalReason: 'The photos show no damage.',
          },
        }),
      );
    });

    it('says a return already decided is, whichever way it went, and sends nothing', async () => {
      for (const status of ['ACCEPTED', 'REFUSED', 'RECEIVED']) {
        const { service, prisma, notifications, audit } = setup();
        prisma.orderReturn.updateMany.mockResolvedValueOnce({ count: 0 });
        prisma.orderReturn.findUnique.mockResolvedValueOnce({ status });

        await expect(
          service.accept(RETURN_ID, CONTEXT, ADMIN, NOW),
        ).rejects.toThrow(
          new ConflictException('This return has been decided already.'),
        );
        expect(notifications.queue).not.toHaveBeenCalled();
        expect(audit.record).not.toHaveBeenCalled();
        expect(notifications.wake).not.toHaveBeenCalled();
      }
    });

    it('answers 404 for no such return', async () => {
      const { service, prisma } = setup();
      prisma.orderReturn.updateMany.mockResolvedValueOnce({ count: 0 });
      prisma.orderReturn.findUnique.mockResolvedValueOnce(null);

      await expect(
        service.refuse(RETURN_ID, { reason: 'No.' }, CONTEXT, ADMIN, NOW),
      ).rejects.toThrow(new NotFoundException('Return not found.'));
    });

    it('needs its staff member', async () => {
      const { service } = setup();

      await expect(
        service.accept(RETURN_ID, { ip: '127.0.0.1' }, ADMIN, NOW),
      ).rejects.toThrow('A step with a return needs its staff member');
    });
  });

  describe('the pickup', () => {
    const PICKUP = { courierName: 'Blue Dart', trackingNumber: 'BD12345' };

    it('books it for an accepted return, with the courier and tracking number', async () => {
      const { service, prisma, notifications, audit } = setup();

      await service.bookPickup(RETURN_ID, PICKUP, CONTEXT, ADMIN, NOW);

      expect(prisma.orderReturn.updateMany).toHaveBeenCalledWith({
        where: { id: RETURN_ID, status: 'ACCEPTED' },
        data: {
          status: 'PICKUP_BOOKED',
          pickupBookedAt: NOW,
          pickupBookedById: 'staff-1',
          ...PICKUP,
        },
      });
      expect(notifications.queue).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({ kind: 'RETURN_PICKUP_BOOKED' }),
      );
      expect(audit.record).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({
          action: 'order.return_pickup_booked',
          after: {
            return: '7KQ2M9XDPA-R1',
            status: 'PICKUP_BOOKED',
            ...PICKUP,
          },
        }),
      );
    });

    it('says a return not accepted yet, or booked already, is', async () => {
      const cases = [
        ['REQUESTED', "Only an accepted return's pickup can be booked."],
        ['REFUSED', "Only an accepted return's pickup can be booked."],
        ['PICKUP_BOOKED', "This return's pickup is booked already."],
      ];
      for (const [status, message] of cases) {
        const { service, prisma } = setup();
        prisma.orderReturn.updateMany.mockResolvedValueOnce({ count: 0 });
        prisma.orderReturn.findUnique.mockResolvedValueOnce({ status });

        await expect(
          service.bookPickup(RETURN_ID, PICKUP, CONTEXT, ADMIN, NOW),
        ).rejects.toThrow(new ConflictException(message));
      }
    });

    it('corrects only what changed, audited, and sends the customer the new details once saved', async () => {
      const { service, prisma, audit, notifications } = setup();

      await service.correctPickup(
        RETURN_ID,
        { courierName: 'Delhivery', trackingNumber: 'DLV99002' },
        CONTEXT,
        ADMIN,
        NOW,
      );

      expect(prisma.orderReturn.updateMany).toHaveBeenCalledWith({
        where: { id: RETURN_ID, status: 'PICKUP_BOOKED' },
        data: { updatedAt: NOW },
      });
      expect(prisma.orderReturn.update).toHaveBeenCalledWith({
        where: { id: RETURN_ID },
        data: { trackingNumber: 'DLV99002' },
      });
      expect(audit.record).toHaveBeenCalledWith(prisma, {
        ...CONTEXT,
        action: 'order.return_pickup_corrected',
        targetType: 'order',
        targetId: ORDER_ID,
        before: { return: '7KQ2M9XDPA-R1', trackingNumber: 'DLV99001' },
        after: { return: '7KQ2M9XDPA-R1', trackingNumber: 'DLV99002' },
      });
      expect(notifications.queue).toHaveBeenCalledWith(prisma, {
        kind: 'RETURN_PICKUP_CORRECTED',
        orderId: ORDER_ID,
        returnId: RETURN_ID,
      });
      expect(notifications.wake).toHaveBeenCalledTimes(1);
    });

    it('writes nothing for a correction that changes nothing', async () => {
      const { service, prisma, audit, notifications } = setup();

      await service.correctPickup(
        RETURN_ID,
        { courierName: 'Delhivery' },
        CONTEXT,
        ADMIN,
        NOW,
      );

      expect(prisma.orderReturn.update).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
      expect(notifications.queue).not.toHaveBeenCalled();
      expect(notifications.wake).not.toHaveBeenCalled();
    });

    it('corrects only a pickup on its way', async () => {
      const { service, prisma } = setup();
      prisma.orderReturn.updateMany.mockResolvedValueOnce({ count: 0 });
      prisma.orderReturn.findUnique.mockResolvedValueOnce({
        status: 'RECEIVED',
      });

      await expect(
        service.correctPickup(
          RETURN_ID,
          { trackingNumber: 'X1234' },
          CONTEXT,
          ADMIN,
          NOW,
        ),
      ).rejects.toThrow(
        new ConflictException(
          'Only a pickup on its way can have its courier or tracking number corrected.',
        ),
      );
    });
  });

  describe('receive', () => {
    const COUNTED = {
      lines: [
        {
          sku: 'ASH-60',
          arrivedPacks: 2,
          backOnSale: [{ batchNumber: 'AS2', packs: 1 }],
        },
        { sku: 'TUL-100', arrivedPacks: 0, backOnSale: [] },
      ],
      note: 'The tea was not in the parcel.',
    };

    it('counts each line, puts sealed packs back on sale, and receives the return with its email and audit entry', async () => {
      const { service, prisma, notifications, audit } = setup();

      await service.receive(RETURN_ID, COUNTED, CONTEXT, ADMIN, NOW);

      expect(prisma.orderReturn.updateMany).toHaveBeenCalledWith({
        where: { id: RETURN_ID, status: 'PICKUP_BOOKED' },
        data: { updatedAt: NOW },
      });
      expect(prisma.orderReturnLine.update.mock.calls).toEqual([
        [
          {
            where: { id: 'line-ash' },
            data: { arrivedPacks: 2, backOnSalePacks: 1 },
          },
        ],
        [
          {
            where: { id: 'line-tea' },
            data: { arrivedPacks: 0, backOnSalePacks: 0 },
          },
        ],
      ]);
      expect(prisma.stockMovement.createMany).toHaveBeenCalledWith({
        data: [
          {
            batchId: 'b-as2',
            change: 1,
            reason: 'RETURNED',
            orderId: ORDER_ID,
            actorId: 'staff-1',
            note: 'Return 7KQ2M9XDPA-R1',
          },
        ],
      });
      expect(prisma.orderReturn.update).toHaveBeenCalledWith({
        where: { id: RETURN_ID },
        data: {
          status: 'RECEIVED',
          receivedAt: NOW,
          receivedById: 'staff-1',
          checkNote: 'The tea was not in the parcel.',
        },
      });
      expect(notifications.queue).toHaveBeenCalledWith(prisma, {
        kind: 'RETURN_RECEIVED',
        orderId: ORDER_ID,
        returnId: RETURN_ID,
      });
      expect(audit.record).toHaveBeenCalledWith(prisma, {
        ...CONTEXT,
        action: 'order.return_received',
        targetType: 'order',
        targetId: ORDER_ID,
        before: { return: '7KQ2M9XDPA-R1', status: 'PICKUP_BOOKED' },
        after: {
          return: '7KQ2M9XDPA-R1',
          status: 'RECEIVED',
          lines: [
            { sku: 'ASH-60', packs: 2, arrivedPacks: 2, backOnSalePacks: 1 },
            { sku: 'TUL-100', packs: 1, arrivedPacks: 0, backOnSalePacks: 0 },
          ],
          note: 'The tea was not in the parcel.',
        },
      });
      expect(notifications.wake).toHaveBeenCalledTimes(1);
    });

    it("puts each line's packs back into its own batches, as many as said", async () => {
      const { service, prisma } = setup();

      await service.receive(
        RETURN_ID,
        {
          lines: [
            {
              sku: 'ASH-60',
              arrivedPacks: 2,
              backOnSale: [{ batchNumber: 'AS2', packs: 2 }],
            },
            {
              sku: 'TUL-100',
              arrivedPacks: 1,
              backOnSale: [{ batchNumber: 'TT3', packs: 1 }],
            },
          ],
        },
        CONTEXT,
        ADMIN,
        NOW,
      );

      expect(
        prisma.stockMovement.createMany.mock.calls[0][0].data.map(
          (movement: { batchId: string; change: number }) => [
            movement.batchId,
            movement.change,
          ],
        ),
      ).toEqual([
        ['b-as2', 2],
        ['b-tt3', 1],
      ]);
    });

    it('writes no movement when nothing goes back on sale, and no note when none is given', async () => {
      const { service, prisma } = setup();

      await service.receive(
        RETURN_ID,
        {
          lines: [
            { sku: 'TUL-100', arrivedPacks: 1, backOnSale: [] },
            { sku: 'ASH-60', arrivedPacks: 2, backOnSale: [] },
          ],
        },
        CONTEXT,
        ADMIN,
        NOW,
      );

      expect(prisma.stockMovement.createMany).not.toHaveBeenCalled();
      expect(prisma.orderReturn.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ checkNote: null }),
        }),
      );
    });

    async function refused(
      input: Parameters<StaffReturnsService['receive']>[1],
      message: string,
    ) {
      const { service, prisma, notifications } = setup();
      const error: unknown = await service
        .receive(RETURN_ID, input, CONTEXT, ADMIN, NOW)
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(BadRequestException);
      expect(
        JSON.stringify((error as BadRequestException).getResponse()),
      ).toContain(message);
      expect(prisma.orderReturn.update).not.toHaveBeenCalled();
      expect(prisma.stockMovement.createMany).not.toHaveBeenCalled();
      expect(notifications.queue).not.toHaveBeenCalled();
    }

    it('needs every line of the return, and only those', async () => {
      const line = { arrivedPacks: 1, backOnSale: [] };
      const every =
        'Count what arrived of every line of the return, once each: ASH-60, TUL-100.';
      await refused({ lines: [{ sku: 'ASH-60', ...line }] }, every);
      await refused(
        {
          lines: [
            { sku: 'ASH-60', ...line },
            { sku: 'NEEM-1', ...line },
          ],
        },
        every,
      );
      await refused(
        {
          lines: [
            { sku: 'ASH-60', ...line },
            { sku: 'TUL-100', ...line },
            { sku: 'NEEM-1', ...line },
          ],
        },
        every,
      );
    });

    it('takes no more than was asked back, nor more on sale than arrived', async () => {
      await refused(
        {
          lines: [
            { sku: 'ASH-60', arrivedPacks: 3, backOnSale: [] },
            { sku: 'TUL-100', arrivedPacks: 1, backOnSale: [] },
          ],
        },
        'Only 2 packs of ASH-60 were asked back.',
      );
      await refused(
        {
          lines: [
            {
              sku: 'ASH-60',
              arrivedPacks: 1,
              backOnSale: [{ batchNumber: 'AS2', packs: 2 }],
            },
            { sku: 'TUL-100', arrivedPacks: 1, backOnSale: [] },
          ],
        },
        'More packs of ASH-60 are put back on sale than arrived.',
      );
    });

    it('puts packs back only into a batch the order took them from, as many as it holds, with 6 months left', async () => {
      const lines = (sku: string, batchNumber: string, packs: number) => ({
        lines: [
          {
            sku: 'ASH-60',
            arrivedPacks: 2,
            backOnSale: sku === 'ASH-60' ? [{ batchNumber, packs }] : [],
          },
          {
            sku: 'TUL-100',
            arrivedPacks: 1,
            backOnSale: sku === 'TUL-100' ? [{ batchNumber, packs }] : [],
          },
        ],
      });
      // The tea's batch, for the capsules.
      await refused(
        lines('ASH-60', 'TT3', 1),
        'This order took no ASH-60 from batch TT3, or not that many.',
      );
      // A batch the order never took from.
      await refused(
        lines('TUL-100', 'TT9', 1),
        'This order took no TUL-100 from batch TT9, or not that many.',
      );
      // Under 6 months left.
      await refused(
        lines('ASH-60', 'AS0', 1),
        'Batch AS0 has less than 6 months left: write its packs off instead.',
      );
    });

    it('puts back no more packs than the order still holds of a batch', async () => {
      const { service, prisma } = setup();
      // The order holds 1 of AS2 now: the rest went back already.
      prisma.stockMovement.groupBy.mockResolvedValueOnce([
        { batchId: 'b-as2', _sum: { change: -1 } },
      ]);

      await expect(
        service.receive(
          RETURN_ID,
          {
            lines: [
              {
                sku: 'ASH-60',
                arrivedPacks: 2,
                backOnSale: [{ batchNumber: 'AS2', packs: 2 }],
              },
              { sku: 'TUL-100', arrivedPacks: 1, backOnSale: [] },
            ],
          },
          CONTEXT,
          ADMIN,
          NOW,
        ),
      ).rejects.toMatchObject({
        response: {
          errors: [
            {
              field: 'lines',
              message:
                'This order took no ASH-60 from batch AS2, or not that many.',
            },
          ],
        },
      });
      expect(prisma.stockMovement.createMany).not.toHaveBeenCalled();
    });

    it('says a return whose pickup is not booked, or received already, is', async () => {
      const cases = [
        ['ACCEPTED', 'Only a return whose pickup is booked can be received.'],
        ['RECEIVED', 'Only a return whose pickup is booked can be received.'],
      ];
      for (const [status, message] of cases) {
        const { service, prisma } = setup();
        prisma.orderReturn.updateMany.mockResolvedValueOnce({ count: 0 });
        prisma.orderReturn.findUnique.mockResolvedValueOnce({ status });

        await expect(
          service.receive(RETURN_ID, COUNTED, CONTEXT, ADMIN, NOW),
        ).rejects.toThrow(new ConflictException(message));
      }
    });
  });

  describe('refund', () => {
    function received() {
      const set = setup();
      set.prisma.orderReturn.findUniqueOrThrow.mockResolvedValue({
        orderId: ORDER_ID,
        reference: '7KQ2M9XDPA-R1',
        courierName: 'Delhivery',
        trackingNumber: 'DLV99001',
      });
      return set;
    }

    it('gives back the packs that arrived, audited, then asks Razorpay once saved', async () => {
      const { service, prisma, payments, audit, committed } = received();
      prisma.order.findUniqueOrThrow.mockResolvedValueOnce(
        orderForMoney([2, 0]),
      );
      payments.requestRefund.mockImplementation(() => {
        expect(committed).toHaveBeenCalled();
        return Promise.resolve();
      });

      await service.refund(RETURN_ID, CONTEXT, SUPER_USER, NOW);

      expect(prisma.orderReturn.updateMany).toHaveBeenCalledWith({
        where: { id: RETURN_ID, status: 'RECEIVED' },
        data: { updatedAt: NOW },
      });
      // The order too, so two returns' money is counted in turn.
      expect(prisma.order.updateMany).toHaveBeenCalledWith({
        where: { id: ORDER_ID },
        data: { updatedAt: NOW },
      });
      expect(payments.recordReturnRefund).toHaveBeenCalledWith(prisma, {
        orderId: ORDER_ID,
        returnId: RETURN_ID,
        requestedById: 'staff-1',
        amountRupees: 898,
        deliveryRupees: 0,
      });
      expect(prisma.orderReturn.update).toHaveBeenCalledWith({
        where: { id: RETURN_ID },
        data: { status: 'REFUNDED' },
      });
      expect(audit.record).toHaveBeenCalledWith(prisma, {
        ...CONTEXT,
        action: 'order.return_refunded',
        targetType: 'order',
        targetId: ORDER_ID,
        before: { return: '7KQ2M9XDPA-R1', status: 'RECEIVED' },
        after: {
          return: '7KQ2M9XDPA-R1',
          status: 'REFUNDED',
          refundId: REFUND_ID,
          amountRupees: 898,
          deliveryRupees: 0,
        },
      });
      expect(payments.requestRefund).toHaveBeenCalledWith(REFUND_ID);
    });

    it('adds the delivery charge once every pack of the order has arrived, not before, and only once', async () => {
      const cases: [Parameters<typeof orderForMoney>, number, number][] = [
        // 2 + 1 here and 2 in another return: all 5 packs.
        [[[2, 1], { deliveryChargeRupees: 49, otherArrived: 2 }], 1146, 49],
        // One pack still out.
        [[[2, 1], { deliveryChargeRupees: 49, otherArrived: 1 }], 1097, 0],
        // Already given back with another return.
        [
          [
            [2, 1],
            { deliveryChargeRupees: 49, otherArrived: 2, deliveryBack: true },
          ],
          1097,
          0,
        ],
      ];
      for (const [order, amountRupees, deliveryRupees] of cases) {
        const { service, prisma, payments } = received();
        prisma.order.findUniqueOrThrow.mockResolvedValueOnce(
          orderForMoney(...order),
        );

        await service.refund(RETURN_ID, CONTEXT, SUPER_USER, NOW);

        expect(payments.recordReturnRefund).toHaveBeenCalledWith(
          prisma,
          expect.objectContaining({ amountRupees, deliveryRupees }),
        );
      }
    });

    it('gives nothing back when no pack arrived', async () => {
      const { service, prisma, payments } = received();
      prisma.order.findUniqueOrThrow.mockResolvedValueOnce(
        orderForMoney([0, 0]),
      );

      await expect(
        service.refund(RETURN_ID, CONTEXT, SUPER_USER, NOW),
      ).rejects.toThrow(
        new ConflictException(
          'No pack of this return arrived, so no money goes back for it.',
        ),
      );
      expect(payments.recordReturnRefund).not.toHaveBeenCalled();
      expect(payments.requestRefund).not.toHaveBeenCalled();
    });

    it('says a return not received yet, or refunded already, is', async () => {
      const cases = [
        ['PICKUP_BOOKED', "Only a received return's money can be given back."],
        ['REFUNDED', "This return's money has been given back already."],
      ];
      for (const [status, message] of cases) {
        const { service, prisma, payments } = received();
        prisma.orderReturn.updateMany.mockResolvedValueOnce({ count: 0 });
        prisma.orderReturn.findUnique.mockResolvedValueOnce({ status });

        await expect(
          service.refund(RETURN_ID, CONTEXT, SUPER_USER, NOW),
        ).rejects.toThrow(new ConflictException(message));
        expect(payments.recordReturnRefund).not.toHaveBeenCalled();
      }
    });
  });
});

import {
  BadRequestException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import type { OrderPaymentsService } from './order-payments.service';
import { OrdersController } from './orders.controller';
import type { OrdersService } from './orders.service';
import type { AskReturnInput } from './returns.schemas';
import type { ReturnsService } from './returns.service';

const USER = {
  id: 'user-1',
  sessionId: 'session-1',
  role: 'CUSTOMER' as const,
};
const KEY = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const body = {
  addressId: '6f2b9d1e-4c7a-4e3b-9a85-1d2c3e4f5a6b',
  totalRupees: 1_546,
};

function setup() {
  const orders = {
    quote: jest.fn().mockResolvedValue({ items: [] }),
    place: jest.fn().mockResolvedValue({ id: 'order-1' }),
    list: jest.fn().mockResolvedValue({ orders: [], nextBefore: null }),
    view: jest.fn().mockResolvedValue({ id: 'order-1' }),
    cancel: jest.fn().mockResolvedValue({ id: 'order-1' }),
  };
  const orderPayments = {
    start: jest.fn().mockResolvedValue({ razorpayOrderId: 'order_A1' }),
    confirm: jest.fn().mockResolvedValue({ id: 'order-1', status: 'PAID' }),
  };
  const returns = {
    uploadPhoto: jest.fn().mockResolvedValue({ id: 'photo-1' }),
    ask: jest.fn().mockResolvedValue(undefined),
  };
  const controller = new OrdersController(
    orders as unknown as OrdersService,
    orderPayments as unknown as OrderPaymentsService,
    returns as unknown as ReturnsService,
  );
  return { controller, orders, orderPayments, returns };
}

describe('OrdersController', () => {
  it("prices the caller's own cart, by the ID in the token", async () => {
    const { controller, orders } = setup();

    await expect(controller.quote(USER)).resolves.toEqual({ items: [] });
    expect(orders.quote).toHaveBeenCalledWith('user-1');
  });

  it('places an order for the caller with the Idempotency-Key', async () => {
    const { controller, orders } = setup();

    await expect(controller.place(USER, KEY, body)).resolves.toEqual({
      id: 'order-1',
    });
    expect(orders.place).toHaveBeenCalledWith('user-1', KEY, body);
  });

  it('refuses an order without a UUID as its Idempotency-Key, naming the header', () => {
    const { controller, orders } = setup();

    for (const key of [undefined, 'order-1']) {
      let refusal: unknown;
      try {
        void controller.place(USER, key, body);
      } catch (error) {
        refusal = error;
      }
      expect(refusal).toBeInstanceOf(BadRequestException);
      expect((refusal as BadRequestException).getResponse()).toEqual({
        message: 'Validation failed',
        errors: [
          {
            field: 'Idempotency-Key',
            message:
              'Send an Idempotency-Key header: a new UUID for each order',
          },
        ],
      });
    }
    expect(orders.place).not.toHaveBeenCalled();
  });

  it("lists, shows and cancels the caller's own orders, by the ID in the token", async () => {
    const { controller, orders } = setup();

    await expect(controller.list(USER, { limit: 20 })).resolves.toEqual({
      orders: [],
      nextBefore: null,
    });
    expect(orders.list).toHaveBeenCalledWith('user-1', { limit: 20 });
    await controller.view(USER, 'order-1');
    expect(orders.view).toHaveBeenCalledWith('user-1', 'order-1');
    await controller.cancel(USER, 'order-1');
    expect(orders.cancel).toHaveBeenCalledWith('user-1', 'order-1');
  });

  it("starts paying for the caller's own order, by the ID in the token", async () => {
    const { controller, orderPayments } = setup();

    await expect(controller.pay(USER, 'order-1')).resolves.toEqual({
      razorpayOrderId: 'order_A1',
    });
    expect(orderPayments.start).toHaveBeenCalledWith('user-1', 'order-1');
  });

  it("confirms a payment for the caller's own order, with what Razorpay's page gave", async () => {
    const { controller, orderPayments } = setup();
    const confirmation = {
      razorpayPaymentId: 'pay_G3P9vcIhRs3NV4',
      razorpaySignature: 'a'.repeat(64),
    };

    await expect(
      controller.confirmPayment(USER, 'order-1', confirmation),
    ).resolves.toEqual({ id: 'order-1', status: 'PAID' });
    expect(orderPayments.confirm).toHaveBeenCalledWith(
      'user-1',
      'order-1',
      confirmation,
    );
  });
  describe('returns (part 16A)', () => {
    const input: AskReturnInput = {
      reason: 'DAMAGED',
      note: 'The jar arrived cracked.',
      lines: [{ sku: 'ASH-CAP-60', packs: 1 }],
      photoIds: ['ffffffff-ffff-4fff-8fff-ffffffffffff'],
    };

    it("takes a photo for a return of the caller's own order, from the request body and its type", async () => {
      const { controller, returns } = setup();
      const photo = Buffer.from([0xff, 0xd8, 0xff]);

      await expect(
        controller.uploadReturnPhoto(USER, 'order-1', photo, 'image/jpeg'),
      ).resolves.toEqual({ id: 'photo-1' });
      expect(returns.uploadPhoto).toHaveBeenCalledWith(
        'user-1',
        'order-1',
        photo,
        'image/jpeg',
      );
    });

    it('refuses a body that is not an image with 415, without looking at the order', () => {
      const { controller, returns } = setup();

      expect(() =>
        controller.uploadReturnPhoto(USER, 'order-1', {}, 'application/json'),
      ).toThrow(UnsupportedMediaTypeException);
      expect(returns.uploadPhoto).not.toHaveBeenCalled();
    });

    it('asks for the return for the caller, then answers the order with its returns', async () => {
      const { controller, orders, returns } = setup();

      await expect(
        controller.askReturn(USER, 'order-1', input),
      ).resolves.toEqual({ id: 'order-1' });
      expect(returns.ask).toHaveBeenCalledWith('user-1', 'order-1', input);
      expect(orders.view).toHaveBeenCalledWith('user-1', 'order-1');
      expect(returns.ask.mock.invocationCallOrder[0]).toBeLessThan(
        orders.view.mock.invocationCallOrder[0],
      );
    });

    it('answers nothing when the return is refused', async () => {
      const { controller, orders, returns } = setup();
      const refused = new Error('refused');
      returns.ask.mockRejectedValueOnce(refused);

      await expect(controller.askReturn(USER, 'order-1', input)).rejects.toBe(
        refused,
      );
      expect(orders.view).not.toHaveBeenCalled();
    });
  });
});

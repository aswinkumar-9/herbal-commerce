import { Reflector } from '@nestjs/core';
import { AddressesController } from '../addresses/addresses.controller';
import { CartController } from '../cart/cart.controller';
import { BrandsController } from '../catalog/brands.controller';
import { CategoriesController } from '../catalog/categories.controller';
import { ProductsController } from '../catalog/products.controller';
import { StaffBrandsController } from '../catalog/staff-brands.controller';
import { StaffCategoriesController } from '../catalog/staff-categories.controller';
import { StaffImagesController } from '../catalog/staff-images.controller';
import { StaffStockController } from '../inventory/staff-stock.controller';
import { StaffProductsController } from '../catalog/staff-products.controller';
import { StaffVariantsController } from '../catalog/staff-variants.controller';
import { OrdersController } from '../orders/orders.controller';
import { StaffOrdersController } from '../orders/staff-orders.controller';
import { StaffRefundsController } from '../payments/staff-refunds.controller';
import { RazorpayWebhooksController } from '../orders/razorpay-webhooks.controller';
import { RATE_LIMIT } from '../rate-limit/rate-limit.decorator';
import { StaffAuthController } from '../staff/staff-auth.controller';
import { StaffAdminsController } from '../staff/staff-admins.controller';
import { AccountErasureController } from '../customers/account-erasure.controller';
import { StaffAuditLogController } from '../staff/staff-audit-log.controller';
import { AuthController } from './auth.controller';
import { MeController } from './me.controller';

// The per-IP limit of each handler, read from its @RateLimit() decorator.
function routeLimits(controller: { prototype: object }) {
  const reflector = new Reflector();
  const handlers = controller.prototype as Record<string, () => unknown>;
  return Object.fromEntries(
    Object.getOwnPropertyNames(handlers)
      .filter((name) => name !== 'constructor')
      .map((name) => [
        name,
        reflector.get<string[]>(RATE_LIMIT, handlers[name]),
      ]),
  );
}

describe('rate-limited routes', () => {
  it('give every sign-up, sign-in and password reset endpoint its own per-IP limit', () => {
    expect(routeLimits(AuthController)).toEqual({
      register: ['register'],
      verifyEmail: ['verifyEmail'],
      resendVerification: ['resendByIp'],
      login: ['login'],
      refresh: ['refresh'],
      logout: ['logout'],
      forgotPassword: ['forgotPassword'],
      resetPassword: ['resetPassword'],
    });
    expect(routeLimits(StaffAuthController)).toEqual({
      login: ['staffLogin'],
      refresh: ['refresh'],
      logout: ['logout'],
      acceptInvite: ['acceptInvite'],
      // Opening an emailed link, and setting up the app again with one,
      // share the invitation's limit (ADR 0038).
      setupLink: ['acceptInvite'],
      resetAuthenticator: ['acceptInvite'],
    });
    // Strict, so a handler without a limit must be listed too.
    expect(routeLimits(StaffAdminsController)).toStrictEqual({
      // Inviting and inviting again send an email, so they share a limit.
      // The others only read or change the database: the per-IP baseline
      // is enough.
      list: undefined,
      invite: ['staffInvites'],
      resendInvitation: ['staffInvites'],
      resetAuthenticator: ['staffInvites'],
      setStatus: undefined,
      remove: undefined,
    });
    // Reading the audit log has only the per-IP baseline.
    expect(routeLimits(StaffAuditLogController)).toStrictEqual({
      list: undefined,
    });
    // Changing the password checks the current one, so it has its own limit.
    expect(routeLimits(MeController)).toStrictEqual({
      me: undefined,
      update: undefined,
      changePassword: ['changePassword'],
      signOutEverywhere: undefined,
    });
    // Deleting the account checks the password too (ADR 0053).
    expect(routeLimits(AccountErasureController)).toStrictEqual({
      erase: ['eraseAccount'],
    });
    // At most 10 addresses each, so the per-IP baseline is enough.
    expect(routeLimits(AddressesController)).toStrictEqual({
      list: undefined,
      add: undefined,
      update: undefined,
      remove: undefined,
    });
    // Categories send no email and check no password, so the per-IP
    // baseline is enough, for the public list too.
    expect(routeLimits(StaffCategoriesController)).toStrictEqual({
      list: undefined,
      create: undefined,
      update: undefined,
      remove: undefined,
      reorder: undefined,
    });
    // Brands (part 15A) likewise.
    expect(routeLimits(StaffBrandsController)).toStrictEqual({
      list: undefined,
      create: undefined,
      update: undefined,
      remove: undefined,
    });
    expect(routeLimits(CategoriesController)).toStrictEqual({
      list: undefined,
      listProducts: undefined,
    });
    // The shop's brands (part 15B): one short list, like the categories.
    expect(routeLimits(BrandsController)).toStrictEqual({ list: undefined });
    // Products too: small writes and paged reads. The staff search (part
    // 12B) weighs only names, for signed-in staff, so it needs no limit of
    // its own, unlike the shop's.
    expect(routeLimits(StaffProductsController)).toStrictEqual({
      list: undefined,
      listOrder: undefined,
      findOne: undefined,
      reorder: undefined,
      create: undefined,
      update: undefined,
      remove: undefined,
    });
    // A search weighs every live product: it has its own limit.
    expect(routeLimits(ProductsController)).toStrictEqual({
      search: ['search'],
      detail: undefined,
    });
    // Pack sizes too: a few small writes for each product.
    expect(routeLimits(StaffVariantsController)).toStrictEqual({
      list: undefined,
      create: undefined,
      reorder: undefined,
      update: undefined,
      remove: undefined,
    });
    // An upload is an image to check and re-encode: it has its own limit.
    expect(routeLimits(StaffImagesController)).toStrictEqual({
      list: undefined,
      create: ['imageUploads'],
      reorder: undefined,
      update: undefined,
      remove: undefined,
    });
    // Stock: small writes, each one movement.
    expect(routeLimits(StaffStockController)).toStrictEqual({
      list: undefined,
      listBatches: undefined,
      receive: undefined,
      updateBatch: undefined,
      listMovements: undefined,
      addMovement: undefined,
      count: undefined,
    });
    // The cart: small reads and writes, at most 50 lines each.
    expect(routeLimits(CartController)).toStrictEqual({
      view: undefined,
      setPacks: undefined,
      remove: undefined,
      empty: undefined,
    });
    // Placing an order holds stock, and starting or confirming a payment
    // asks Razorpay, so each has its own limit. The checkout and the orders
    // only read, and cancelling gives stock back. A return's photo is
    // re-encoded, and a return keeps photos (part 16A).
    expect(routeLimits(OrdersController)).toStrictEqual({
      quote: undefined,
      place: ['placeOrder'],
      list: undefined,
      view: undefined,
      cancel: undefined,
      pay: ['startPayment'],
      confirmPayment: ['confirmPayment'],
      uploadReturnPhoto: ['returnPhotos'],
      askReturn: ['askReturn'],
    });
    // Razorpay's webhooks: the per-IP baseline only, so Razorpay is never
    // turned away. One without Razorpay's signature does no work.
    expect(routeLimits(RazorpayWebhooksController)).toStrictEqual({
      receive: undefined,
    });
    // Staff read orders and refunds, paged, and take an order's steps one
    // at a time: the per-IP baseline is enough.
    expect(routeLimits(StaffOrdersController)).toStrictEqual({
      list: undefined,
      view: undefined,
      markPacked: undefined,
      markShipped: undefined,
      correctShipment: undefined,
      markDelivered: undefined,
      cancel: undefined,
    });
    expect(routeLimits(StaffRefundsController)).toStrictEqual({
      list: undefined,
      givenBack: undefined,
    });
  });
});

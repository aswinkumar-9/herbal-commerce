import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import type { AuthUser } from '../auth/auth-user';
import { CurrentUser } from '../auth/current-user.decorator';
import { uploadedImage } from '../catalog/image-upload';
import { validationFailed } from '../catalog/validation-failed';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { RateLimit } from '../rate-limit/rate-limit.decorator';
import { OrderPaymentsService } from './order-payments.service';
import {
  confirmPaymentSchema,
  idempotencyKeySchema,
  orderListQuerySchema,
  placeOrderSchema,
} from './orders.schemas';
import type {
  ConfirmPaymentInput,
  OrderListQuery,
  PlaceOrderInput,
} from './orders.schemas';
import { OrdersService } from './orders.service';
import { askReturnSchema } from './returns.schemas';
import type { AskReturnInput } from './returns.schemas';
import { ReturnsService } from './returns.service';

// The signed-in customer's checkout, orders, their payment (ADR 0026,
// ADR 0027) and their returns (part 16A, ADR 0050). The customer always
// comes from the access token, never from the URL or the body.
@Controller('me')
export class OrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly orderPayments: OrderPaymentsService,
    private readonly returns: ReturnsService,
  ) {}

  // What the cart would cost as an order now.
  @Get('checkout')
  quote(@CurrentUser() user: AuthUser) {
    return this.orders.quote(user.id);
  }

  // Places an order from the cart. The Idempotency-Key header, a new UUID
  // for each order, makes a retried request answer the same order.
  @Post('orders')
  @HttpCode(HttpStatus.CREATED)
  @RateLimit('placeOrder')
  place(
    @CurrentUser() user: AuthUser,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body(new ZodValidationPipe(placeOrderSchema)) body: PlaceOrderInput,
  ) {
    const key = idempotencyKeySchema.safeParse(idempotencyKey);
    if (!key.success) {
      throw validationFailed([
        { field: 'Idempotency-Key', message: key.error.issues[0].message },
      ]);
    }
    return this.orders.place(user.id, key.data, body);
  }

  // The caller's orders, the newest first, one page at a time.
  @Get('orders')
  list(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(orderListQuerySchema)) query: OrderListQuery,
  ) {
    return this.orders.list(user.id, query);
  }

  // The ID only picks one of the caller's own orders: anyone else's gets
  // 404.
  @Get('orders/:id')
  view(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.orders.view(user.id, id);
  }

  // Cancels an order waiting for payment. Its stock goes back at once.
  @Post('orders/:id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.orders.cancel(user.id, id);
  }

  // Starts paying for an order waiting for payment: what the app needs to
  // open Razorpay's payment page. Asking again gives the same Razorpay
  // order.
  @Post('orders/:id/payment')
  @HttpCode(HttpStatus.OK)
  @RateLimit('startPayment')
  pay(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.orderPayments.start(user.id, id);
  }

  // Confirms a payment with what Razorpay's page gave the app. The server
  // checks Razorpay's signature, then asks Razorpay itself, and answers the
  // order: paid, still waiting, or with its money on the way back.
  @Post('orders/:id/payment/confirm')
  @HttpCode(HttpStatus.OK)
  @RateLimit('confirmPayment')
  confirmPayment(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(confirmPaymentSchema))
    body: ConfirmPaymentInput,
  ) {
    return this.orderPayments.confirm(user.id, id, body);
  }

  // Takes one photo for a return of a delivered order, within its 7 days:
  // the request body is the image itself, as with staff's product images
  // (ADR 0023). Answers the photo's ID, for the return that shows it.
  @Post('orders/:id/return-photos')
  @HttpCode(HttpStatus.CREATED)
  @RateLimit('returnPhotos')
  uploadReturnPhoto(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
    @Headers('content-type') contentType: string | undefined,
  ) {
    const { file, type } = uploadedImage(body, contentType);
    return this.returns.uploadPhoto(user.id, id, file, type);
  }

  // Asks to send packs of a delivered order back, within 7 days of its
  // delivery: which packs, why, what is wrong, and the photos uploaded for
  // it. Answers the order, with its returns.
  @Post('orders/:id/returns')
  @HttpCode(HttpStatus.CREATED)
  @RateLimit('askReturn')
  async askReturn(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(askReturnSchema)) body: AskReturnInput,
  ) {
    await this.returns.ask(user.id, id, body);
    return this.orders.view(user.id, id);
  }
}

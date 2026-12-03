import {
  MiddlewareConsumer,
  Module,
  NestModule,
  RequestMethod,
} from '@nestjs/common';
import { AddressesModule } from '../addresses/addresses.module';
import { AuthModule } from '../auth/auth.module';
import { CartModule } from '../cart/cart.module';
import { CatalogModule } from '../catalog/catalog.module';
import { ReturnPhotoParser } from '../catalog/image-upload';
import { InventoryModule } from '../inventory/inventory.module';
import { MediaModule } from '../media/media.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PaymentsModule } from '../payments/payments.module';
import { OrderExpiryScheduler } from './order-expiry.scheduler';
import { OrderPaymentsService } from './order-payments.service';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { RazorpayWebhooksController } from './razorpay-webhooks.controller';
import { RazorpayWebhooksService } from './razorpay-webhooks.service';
import { ReturnsService } from './returns.service';
import { StaffOrdersController } from './staff-orders.controller';
import { StaffOrdersService } from './staff-orders.service';
import { StaffReturnsController } from './staff-returns.controller';
import { StaffReturnsService } from './staff-returns.service';

// Customers' orders (ADR 0026). An order asks the addresses for where it
// goes, the cart for what is in it, the catalog for the packs and their
// prices, the inventory for the stock, and the payments for their Razorpay
// order (ADR 0027). Razorpay's webhooks settle payments too. Unpaid orders
// expire every minute. Staff see every order (ADR 0028). Each change saves
// the email that tells of it (ADR 0029). Customers ask to return packs of
// delivered orders, with photos kept privately (part 16A, ADR 0050), and
// staff handle them, a Super User giving the money back (part 16B, ADR
// 0051).
@Module({
  imports: [
    AddressesModule,
    AuthModule,
    CartModule,
    CatalogModule,
    InventoryModule,
    MediaModule,
    NotificationsModule,
    PaymentsModule,
  ],
  controllers: [
    OrdersController,
    RazorpayWebhooksController,
    StaffOrdersController,
    StaffReturnsController,
  ],
  providers: [
    OrdersService,
    OrderPaymentsService,
    RazorpayWebhooksService,
    OrderExpiryScheduler,
    StaffOrdersService,
    ReturnsService,
    StaffReturnsService,
    ReturnPhotoParser,
  ],
})
export class OrdersModule implements NestModule {
  // Only the return photo route reads an image body here (ADR 0023).
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(ReturnPhotoParser).forRoutes({
      path: 'me/orders/:id/return-photos',
      method: RequestMethod.POST,
    });
  }
}

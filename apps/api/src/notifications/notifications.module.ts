import { Module } from '@nestjs/common';
import { MailModule } from '../mail/mail.module';
import { MyNotificationsController } from './my-notifications.controller';
import { MyNotificationsService } from './my-notifications.service';
import { NotificationSender } from './notification-sender';
import { NotificationsScheduler } from './notifications.scheduler';
import { NotificationsService } from './notifications.service';

// The emails about orders (ADR 0029). The orders and the payments save
// them here, in the transaction of the change each tells of. They are
// written and sent every minute, and tried again when sending fails. Since
// part 18B, customers also read them on the website, with the shop's
// replies to their support requests (ADR 0055).
@Module({
  imports: [MailModule],
  controllers: [MyNotificationsController],
  providers: [
    NotificationsService,
    NotificationSender,
    NotificationsScheduler,
    MyNotificationsService,
  ],
  exports: [NotificationsService],
})
export class NotificationsModule {}

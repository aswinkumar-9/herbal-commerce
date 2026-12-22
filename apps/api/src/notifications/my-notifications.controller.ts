import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
} from '@nestjs/common';
import type { AuthUser } from '../auth/auth-user';
import { CurrentUser } from '../auth/current-user.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import {
  myNotificationsQuerySchema,
  notificationsSeenSchema,
} from './my-notifications.schemas';
import type {
  MyNotificationsQuery,
  NotificationsSeenInput,
} from './my-notifications.schemas';
import { MyNotificationsService } from './my-notifications.service';

// A customer's own notifications (part 18B, ADR 0055): their orders' steps
// and the shop's replies, and which are new. The customer is always the
// one in the token.
@Controller('me/notifications')
export class MyNotificationsController {
  constructor(private readonly notifications: MyNotificationsService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(myNotificationsQuerySchema))
    query: MyNotificationsQuery,
  ) {
    return this.notifications.list(user.id, query);
  }

  @Get('unread')
  unread(@CurrentUser() user: AuthUser) {
    return this.notifications.unread(user.id);
  }

  @Post('seen')
  @HttpCode(HttpStatus.OK)
  markSeen(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(notificationsSeenSchema))
    body: NotificationsSeenInput,
  ) {
    return this.notifications.markSeen(user.id, body);
  }
}

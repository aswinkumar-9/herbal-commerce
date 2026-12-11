import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import type { AuthUser } from '../auth/auth-user';
import { CurrentUser } from '../auth/current-user.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { RateLimit } from '../rate-limit/rate-limit.decorator';
import {
  openTicketSchema,
  ticketListQuerySchema,
  ticketMessageSchema,
} from './tickets.schemas';
import type {
  OpenTicketInput,
  TicketListQuery,
  TicketMessageInput,
} from './tickets.schemas';
import { TicketsService } from './tickets.service';

// A customer's own support requests (part 18A, ADR 0054). The customer is
// always the one in the token.
@Controller('me/tickets')
export class TicketsController {
  constructor(private readonly tickets: TicketsService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(ticketListQuerySchema)) query: TicketListQuery,
  ) {
    return this.tickets.list(user.id, query);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RateLimit('openTicket')
  open(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(openTicketSchema)) body: OpenTicketInput,
  ) {
    return this.tickets.open(user.id, body);
  }

  @Get(':id')
  view(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.tickets.view(user.id, id);
  }

  @Post(':id/messages')
  @HttpCode(HttpStatus.CREATED)
  @RateLimit('ticketMessage')
  reply(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(ticketMessageSchema)) body: TicketMessageInput,
  ) {
    return this.tickets.reply(user.id, id, body);
  }
}

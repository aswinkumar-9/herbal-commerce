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
import type { AuditContext } from '../audit/audit-context';
import { CurrentAuditContext } from '../audit/audit-context.decorator';
import type { AuthUser } from '../auth/auth-user';
import { CurrentUser } from '../auth/current-user.decorator';
import { StaffOnly } from '../auth/staff-only.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import {
  staffTicketListQuerySchema,
  ticketMessageSchema,
} from './tickets.schemas';
import type {
  StaffTicketListQuery,
  TicketMessageInput,
} from './tickets.schemas';
import { StaffTicketsService } from './staff-tickets.service';

// Support requests for staff (part 18A, ADR 0054): Admins and Super Users
// read, reply and resolve.
@StaffOnly()
@Controller('staff/tickets')
export class StaffTicketsController {
  constructor(private readonly tickets: StaffTicketsService) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(staffTicketListQuerySchema))
    query: StaffTicketListQuery,
  ) {
    return this.tickets.list(query);
  }

  @Get(':id')
  view(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.tickets.view(id);
  }

  @Post(':id/messages')
  @HttpCode(HttpStatus.CREATED)
  reply(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(ticketMessageSchema)) body: TicketMessageInput,
    @CurrentAuditContext() context: AuditContext,
  ) {
    return this.tickets.reply(id, user.id, body, context);
  }

  @Post(':id/resolve')
  @HttpCode(HttpStatus.OK)
  resolve(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentAuditContext() context: AuditContext,
  ) {
    return this.tickets.resolve(id, user.id, context);
  }
}

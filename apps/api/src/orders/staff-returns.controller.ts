import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
import type { AuditContext } from '../audit/audit-context';
import { CurrentAuditContext } from '../audit/audit-context.decorator';
import type { AuthUser } from '../auth/auth-user';
import { CurrentUser } from '../auth/current-user.decorator';
import { StaffOnly } from '../auth/staff-only.decorator';
import { SuperUserOnly } from '../auth/super-user-only.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { shipmentCorrectionSchema, shipmentSchema } from './orders.schemas';
import type { ShipmentCorrection, ShipmentInput } from './orders.schemas';
import { MAX_RETURN_PHOTOS } from './return-rules';
import {
  receiveReturnSchema,
  refuseReturnSchema,
  staffReturnListQuerySchema,
} from './staff-returns.schemas';
import type {
  ReceiveReturnInput,
  RefuseReturnInput,
  StaffReturnListQuery,
} from './staff-returns.schemas';
import {
  StaffReturnsService,
  type StaffReturnViewer,
} from './staff-returns.service';

// Returns for staff (part 16B, ADR 0051). Admins and Super Users see every
// return and its photos, accept or refuse it, book the courier's pickup and
// check what arrived; every step is written to the audit log. Only Super
// Users see a return's money and give it back: Admins never handle money.
// Reading is not audited.
@StaffOnly()
@Controller('staff/returns')
export class StaffReturnsController {
  constructor(private readonly returns: StaffReturnsService) {}

  // Every return, one page at a time: ?status=REQUESTED is the work to
  // decide, the oldest first.
  @Get()
  list(
    @Query(new ZodValidationPipe(staffReturnListQuerySchema))
    query: StaffReturnListQuery,
  ) {
    return this.returns.list(query);
  }

  // One return, with its money for a Super User.
  @Get(':id')
  view(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.returns.view(id, viewerOf(user));
  }

  // One of its photos, as WebP: ?size=small for the small file. Never kept
  // by a browser or a proxy.
  @Get(':id/photos/:place')
  @Header('Content-Type', 'image/webp')
  @Header('Cache-Control', 'private, no-store')
  async photo(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('place', new ParseIntPipe()) place: number,
    @Query('size') size: string | undefined,
  ): Promise<StreamableFile> {
    const file = await this.returns.photo(
      id,
      place >= 1 && place <= MAX_RETURN_PHOTOS ? place : 0,
      size === 'small' ? 'small' : 'large',
    );
    return new StreamableFile(file);
  }

  // Accepts a requested return. Each step answers the return as it is now.
  @Post(':id/accept')
  @HttpCode(HttpStatus.OK)
  accept(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
    @CurrentAuditContext() context: AuditContext,
  ) {
    return this.returns.accept(id, context, viewerOf(user));
  }

  // Refuses a requested return, with why, for the customer to read.
  @Post(':id/refuse')
  @HttpCode(HttpStatus.OK)
  refuse(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(refuseReturnSchema)) body: RefuseReturnInput,
    @CurrentUser() user: AuthUser,
    @CurrentAuditContext() context: AuditContext,
  ) {
    return this.returns.refuse(id, body, context, viewerOf(user));
  }

  // Books the courier's pickup, with its tracking number.
  @Post(':id/pickup')
  @HttpCode(HttpStatus.OK)
  bookPickup(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(shipmentSchema)) body: ShipmentInput,
    @CurrentUser() user: AuthUser,
    @CurrentAuditContext() context: AuditContext,
  ) {
    return this.returns.bookPickup(id, body, context, viewerOf(user));
  }

  // Corrects the courier or tracking number while the pickup is on its way.
  @Patch(':id/pickup')
  correctPickup(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(shipmentCorrectionSchema))
    body: ShipmentCorrection,
    @CurrentUser() user: AuthUser,
    @CurrentAuditContext() context: AuditContext,
  ) {
    return this.returns.correctPickup(id, body, context, viewerOf(user));
  }

  // Counts what arrived of each line, and which packs go back on sale.
  @Post(':id/received')
  @HttpCode(HttpStatus.OK)
  receive(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(receiveReturnSchema)) body: ReceiveReturnInput,
    @CurrentUser() user: AuthUser,
    @CurrentAuditContext() context: AuditContext,
  ) {
    return this.returns.receive(id, body, context, viewerOf(user));
  }

  // Gives a received return's money back: only a Super User may, so
  // Admins get 403.
  @SuperUserOnly()
  @Post(':id/refund')
  @HttpCode(HttpStatus.OK)
  refund(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
    @CurrentAuditContext() context: AuditContext,
  ) {
    return this.returns.refund(id, context, viewerOf(user));
  }
}

// Only a Super User sees a return's money.
function viewerOf(user: AuthUser): StaffReturnViewer {
  return { withMoney: user.role === 'SUPER_USER' };
}

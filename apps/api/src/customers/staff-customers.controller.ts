import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
} from '@nestjs/common';
import type { AuditContext } from '../audit/audit-context';
import { CurrentAuditContext } from '../audit/audit-context.decorator';
import { StaffOnly } from '../auth/staff-only.decorator';
import { SuperUserOnly } from '../auth/super-user-only.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import {
  customerStatusSchema,
  staffCustomerListQuerySchema,
} from './staff-customers.schemas';
import type {
  CustomerStatusInput,
  StaffCustomerListQuery,
} from './staff-customers.schemas';
import { StaffCustomersService } from './staff-customers.service';

// Customers for staff (part 17A, ADR 0052). Admins and Super Users find a
// customer and see their account and saved addresses. Only a Super User
// disables or enables an account, saying why, and that is written to the
// audit log. Reading is not audited.
@StaffOnly()
@Controller('staff/customers')
export class StaffCustomersController {
  constructor(private readonly customers: StaffCustomersService) {}

  // Customers, the newest first, one page at a time: ?q= finds them by a
  // part of their name or email, their phone, or an order's reference.
  @Get()
  list(
    @Query(new ZodValidationPipe(staffCustomerListQuerySchema))
    query: StaffCustomerListQuery,
  ) {
    return this.customers.list(query);
  }

  // One customer, or 404. An ID that is not a UUID gets 400 before any
  // database query.
  @Get(':id')
  view(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.customers.view(id);
  }

  // Disables or enables a customer's account, with a reason: only a Super
  // User may, so Admins get 403. Disabling ends every session at once.
  @SuperUserOnly()
  @Patch(':id')
  setStatus(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(customerStatusSchema))
    body: CustomerStatusInput,
    @CurrentAuditContext() context: AuditContext,
  ) {
    return this.customers.setStatus(id, body, context);
  }
}

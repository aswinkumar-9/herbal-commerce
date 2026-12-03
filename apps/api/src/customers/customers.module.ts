import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MailModule } from '../mail/mail.module';
import { AccountErasureController } from './account-erasure.controller';
import { AccountErasureService } from './account-erasure.service';
import { StaffCustomersController } from './staff-customers.controller';
import { StaffCustomersService } from './staff-customers.service';

// Customers for staff (part 17A, ADR 0052): finding a customer, seeing
// their account and saved addresses, and, for a Super User, disabling or
// enabling it. Their orders are listed by the staff orders route. And
// customers deleting their own account (part 17B, ADR 0053).
@Module({
  imports: [AuthModule, MailModule],
  controllers: [StaffCustomersController, AccountErasureController],
  providers: [StaffCustomersService, AccountErasureService],
})
export class CustomersModule {}

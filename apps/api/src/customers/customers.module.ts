import { Module } from '@nestjs/common';
import { StaffCustomersController } from './staff-customers.controller';
import { StaffCustomersService } from './staff-customers.service';

// Customers for staff (part 17A, ADR 0052): finding a customer, seeing
// their account and saved addresses, and, for a Super User, disabling or
// enabling it. Their orders are listed by the staff orders route.
@Module({
  controllers: [StaffCustomersController],
  providers: [StaffCustomersService],
})
export class CustomersModule {}

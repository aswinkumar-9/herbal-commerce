import { Module } from '@nestjs/common';
import { MailModule } from '../mail/mail.module';
import { StaffTicketsController } from './staff-tickets.controller';
import { StaffTicketsService } from './staff-tickets.service';
import { TicketsController } from './tickets.controller';
import { TicketsService } from './tickets.service';

// Support requests (part 18A, ADR 0054): customers ask, staff reply.
@Module({
  imports: [MailModule],
  controllers: [TicketsController, StaffTicketsController],
  providers: [TicketsService, StaffTicketsService],
})
export class SupportModule {}

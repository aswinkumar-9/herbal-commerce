import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AuditContext } from '../audit/audit-context';
import { AuditService } from '../audit/audit.service';
import { live } from '../auth/live-account';
import type { Env } from '../config/env';
import type {
  OrderStatus,
  Prisma,
  TicketStatus,
  TicketTopic,
} from '../generated/prisma/client';
import { MailService } from '../mail/mail.service';
import { ORDER_REFERENCE } from '../orders/order-rules';
import { PrismaService } from '../prisma/prisma.service';
import {
  ALREADY_RESOLVED,
  MAX_MESSAGES,
  TICKET_NOT_FOUND,
  TICKET_REFERENCE,
  TOO_MANY_MESSAGES,
} from './ticket-rules';
import type {
  StaffTicketListQuery,
  TicketMessageInput,
} from './tickets.schemas';

// A support request as staff see it in the list (part 18A, ADR 0054):
// whose turn it is, its customer, and the order it is about.
export interface StaffTicketSummary {
  id: string;
  reference: string;
  topic: TicketTopic;
  subject: string;
  status: TicketStatus;
  customer: { id: string; fullName: string; email: string };
  order: { id: string; reference: string; status: OrderStatus } | null;
  createdAt: Date;
  lastMessageAt: Date;
  answeredAt: Date | null;
  resolvedAt: Date | null;
}

// A message as staff see it: the customer's, or a reply naming who on the
// staff wrote it, or no one once they were removed.
export interface StaffTicketMessage {
  id: string;
  fromStaff: boolean;
  staff: { id: string; fullName: string } | null;
  body: string;
  createdAt: Date;
}

export interface StaffTicketView extends StaffTicketSummary {
  resolvedBy: { id: string; fullName: string } | null;
  messages: StaffTicketMessage[];
}

const STAFF_NAME = { select: { id: true, fullName: true } } as const;

const SUMMARY_FIELDS = {
  id: true,
  reference: true,
  topic: true,
  subject: true,
  status: true,
  createdAt: true,
  lastMessageAt: true,
  answeredAt: true,
  resolvedAt: true,
  user: { select: { id: true, fullName: true, email: true } },
  order: { select: { id: true, reference: true, status: true } },
} satisfies Prisma.SupportTicketSelect;

type SummaryRow = Prisma.SupportTicketGetPayload<{
  select: typeof SUMMARY_FIELDS;
}>;

// Support requests for staff: Admins and Super Users read, reply and
// resolve. Replies and resolving are in the audit log, never the text.
@Injectable()
export class StaffTicketsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly config: ConfigService<Env, true>,
    @InjectPinoLogger(StaffTicketsService.name)
    private readonly logger: PinoLogger,
  ) {}

  // A page of requests. Those waiting for staff come the longest waiting
  // first; any other list the latest message first.
  async list(
    query: StaffTicketListQuery,
  ): Promise<{ tickets: StaffTicketSummary[]; nextAfter: string | null }> {
    const direction = query.status === 'OPEN' ? 'asc' : 'desc';
    const rows = await this.prisma.supportTicket.findMany({
      // A filter left out is undefined, and Prisma ignores it.
      where: {
        status: query.status,
        userId: query.customer,
        OR: query.q === undefined ? undefined : ticketsFoundBy(query.q),
      },
      orderBy: [{ lastMessageAt: direction }, { id: direction }],
      take: query.limit + 1,
      ...(query.after ? { cursor: { id: query.after }, skip: 1 } : {}),
      select: SUMMARY_FIELDS,
    });
    const tickets = rows.slice(0, query.limit).map(toSummary);
    return {
      tickets,
      nextAfter:
        rows.length > query.limit ? tickets[tickets.length - 1].id : null,
    };
  }

  // One request with its messages, the oldest first, or 404.
  async view(id: string): Promise<StaffTicketView> {
    const row = await this.prisma.supportTicket.findUnique({
      where: { id },
      select: {
        ...SUMMARY_FIELDS,
        resolvedBy: STAFF_NAME,
        messages: {
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            fromStaff: true,
            staff: STAFF_NAME,
            body: true,
            createdAt: true,
          },
        },
      },
    });
    if (!row) {
      throw new NotFoundException(TICKET_NOT_FOUND);
    }
    const { resolvedBy, messages, ...summary } = row;
    return {
      ...toSummary(summary),
      resolvedBy: resolvedBy && live(resolvedBy),
      messages: messages.map(({ staff, ...message }) => ({
        ...message,
        staff: staff && live(staff),
      })),
    };
  }

  // A staff reply: the request waits for the customer, who is emailed.
  // A resolved request is the customer's to open again.
  async reply(
    id: string,
    staffId: string,
    { message }: TicketMessageInput,
    context: AuditContext,
  ): Promise<StaffTicketView> {
    const now = new Date();
    const asked = await this.prisma.$transaction(async (tx) => {
      // The customer replying, or the request resolving, waits for this.
      const [ticket] = await tx.$queryRaw<
        { status: TicketStatus; reference: string; userId: string }[]
      >`
        SELECT status, reference, "userId" FROM support_tickets
         WHERE id = ${id}::uuid FOR UPDATE`;
      if (!ticket) {
        throw new NotFoundException(TICKET_NOT_FOUND);
      }
      if (ticket.status === 'RESOLVED') {
        throw new ConflictException({
          message: ALREADY_RESOLVED,
          code: 'TICKET_RESOLVED',
        });
      }
      const written = await tx.supportMessage.count({
        where: { ticketId: id },
      });
      if (written >= MAX_MESSAGES) {
        throw new ConflictException({
          message: TOO_MANY_MESSAGES,
          code: 'TOO_MANY_MESSAGES',
        });
      }
      await tx.supportMessage.create({
        data: { ticketId: id, fromStaff: true, staffId, body: message },
      });
      await tx.supportTicket.update({
        where: { id },
        data: { status: 'ANSWERED', answeredAt: now, lastMessageAt: now },
      });
      await this.audit.record(tx, {
        ...context,
        action: 'ticket.replied',
        targetType: 'ticket',
        targetId: id,
        before: { status: ticket.status },
        after: { status: 'ANSWERED', reference: ticket.reference },
      });
      return ticket;
    });
    this.logger.info(
      { ticketId: id, actorId: context.actorId },
      'Support request replied to by staff',
    );
    void this.tellCustomer(id, asked.userId, asked.reference);
    return this.view(id);
  }

  // Resolves a request. One already resolved stays as it is, and nothing
  // is written to the audit log.
  async resolve(
    id: string,
    staffId: string,
    context: AuditContext,
  ): Promise<StaffTicketView> {
    const resolved = await this.prisma.$transaction(async (tx) => {
      const [ticket] = await tx.$queryRaw<
        { status: TicketStatus; reference: string }[]
      >`
        SELECT status, reference FROM support_tickets
         WHERE id = ${id}::uuid FOR UPDATE`;
      if (!ticket) {
        throw new NotFoundException(TICKET_NOT_FOUND);
      }
      if (ticket.status === 'RESOLVED') {
        return false;
      }
      await tx.supportTicket.update({
        where: { id },
        data: {
          status: 'RESOLVED',
          resolvedAt: new Date(),
          resolvedById: staffId,
        },
      });
      await this.audit.record(tx, {
        ...context,
        action: 'ticket.resolved',
        targetType: 'ticket',
        targetId: id,
        before: { status: ticket.status },
        after: { status: 'RESOLVED', reference: ticket.reference },
      });
      return true;
    });
    if (resolved) {
      this.logger.info(
        { ticketId: id, actorId: context.actorId },
        'Support request resolved',
      );
    }
    return this.view(id);
  }

  // Runs in the background, so a mail failure never undoes the reply. The
  // email says a reply is waiting and links to it; the reply itself stays
  // behind the customer's sign in.
  private async tellCustomer(
    id: string,
    userId: string,
    reference: string,
  ): Promise<void> {
    try {
      const customer = await this.prisma.user.findFirst({
        where: { id: userId, status: { not: 'ERASED' } },
        select: { email: true, fullName: true },
      });
      if (!customer) {
        return;
      }
      const { email, fullName } = live(customer);
      const base = this.config.get('WEB_BASE_URL', { infer: true });
      await this.mail.sendTicketReply(
        email,
        fullName,
        reference,
        `${base}/support/${id}`,
      );
    } catch (error) {
      // Only the error name: messages can contain email addresses.
      this.logger.warn(
        {
          ticketId: id,
          errorName: error instanceof Error ? error.name : 'unknown',
        },
        'Failed to email a support reply',
      );
    }
  }
}

function toSummary({ user, ...row }: SummaryRow): StaffTicketSummary {
  return { ...row, customer: live(user) };
}

// What a search finds: a request's reference, or an order's, a return's
// too, in any case; or a part of the subject, or of the customer's name
// or email.
export function ticketsFoundBy(q: string): Prisma.SupportTicketWhereInput[] {
  const found: Prisma.SupportTicketWhereInput[] = [
    { subject: { contains: q, mode: 'insensitive' } },
    { user: { fullName: { contains: q, mode: 'insensitive' } } },
    { user: { email: { contains: q, mode: 'insensitive' } } },
  ];
  const upper = q.toUpperCase();
  if (TICKET_REFERENCE.test(upper)) {
    found.push({ reference: upper });
  }
  const orderReference = upper.replace(/-R\d{1,2}$/, '');
  if (ORDER_REFERENCE.test(orderReference)) {
    found.push({ order: { reference: orderReference } });
  }
  return found;
}

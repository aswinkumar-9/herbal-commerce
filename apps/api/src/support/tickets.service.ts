import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { validationFailed } from '../catalog/validation-failed';
import type {
  Prisma,
  TicketStatus,
  TicketTopic,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  CLOSED,
  MAX_MESSAGES,
  MAX_OPEN_TICKETS,
  ORDER_NOT_YOURS,
  TICKET_NOT_FOUND,
  TOO_MANY_MESSAGES,
  TOO_MANY_OPEN,
  newTicketReference,
  replyUntil,
} from './ticket-rules';
import type {
  OpenTicketInput,
  TicketListQuery,
  TicketMessageInput,
} from './tickets.schemas';

// A support request as its customer sees it in the list (part 18A, ADR
// 0054): whose turn it is, the order it is about, and until when a
// resolved one may be opened again by replying.
export interface TicketSummary {
  id: string;
  reference: string;
  topic: TicketTopic;
  subject: string;
  status: TicketStatus;
  order: { id: string; reference: string } | null;
  createdAt: Date;
  lastMessageAt: Date;
  resolvedAt: Date | null;
  replyUntil: Date | null;
}

// A message as the customer sees it: theirs, or the shop's. Never who on
// the staff wrote it.
export interface TicketMessage {
  id: string;
  fromStaff: boolean;
  body: string;
  createdAt: Date;
}

export interface TicketView extends TicketSummary {
  messages: TicketMessage[];
}

const SUMMARY_FIELDS = {
  id: true,
  reference: true,
  topic: true,
  subject: true,
  status: true,
  createdAt: true,
  lastMessageAt: true,
  resolvedAt: true,
  order: { select: { id: true, reference: true } },
} satisfies Prisma.SupportTicketSelect;

const MESSAGE_FIELDS = {
  id: true,
  fromStaff: true,
  body: true,
  createdAt: true,
} satisfies Prisma.SupportMessageSelect;

type SummaryRow = Prisma.SupportTicketGetPayload<{
  select: typeof SUMMARY_FIELDS;
}>;

// A customer's own support requests. Every query names the customer, so
// another customer's request answers 404.
@Injectable()
export class TicketsService {
  constructor(
    private readonly prisma: PrismaService,
    @InjectPinoLogger(TicketsService.name)
    private readonly logger: PinoLogger,
  ) {}

  // The customer's requests, the latest message first, a page at a time.
  async list(
    userId: string,
    query: TicketListQuery,
  ): Promise<{ tickets: TicketSummary[]; nextAfter: string | null }> {
    const rows = await this.prisma.supportTicket.findMany({
      where: { userId },
      orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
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

  // One of the customer's requests with its messages, the oldest first.
  async view(userId: string, id: string): Promise<TicketView> {
    const row = await this.prisma.supportTicket.findFirst({
      where: { id, userId },
      select: {
        ...SUMMARY_FIELDS,
        messages: {
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: MESSAGE_FIELDS,
        },
      },
    });
    if (!row) {
      throw new NotFoundException(TICKET_NOT_FOUND);
    }
    const { messages, ...summary } = row;
    return { ...toSummary(summary), messages };
  }

  // Opens a request, with its first message. At most 5 not yet resolved.
  async open(userId: string, input: OpenTicketInput): Promise<TicketView> {
    const now = new Date();
    const id = await this.prisma.$transaction(async (tx) => {
      // A customer's requests take turns behind their account's row lock,
      // so two sent at once never pass the limit together.
      await tx.$queryRaw`
        SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
      if (input.orderId) {
        const theirs = await tx.order.count({
          where: { id: input.orderId, userId },
        });
        if (theirs === 0) {
          throw validationFailed([
            { field: 'orderId', message: ORDER_NOT_YOURS },
          ]);
        }
      }
      const open = await tx.supportTicket.count({
        where: { userId, status: { not: 'RESOLVED' } },
      });
      if (open >= MAX_OPEN_TICKETS) {
        throw new ConflictException({
          message: TOO_MANY_OPEN,
          code: 'TOO_MANY_OPEN_TICKETS',
        });
      }
      const created = await tx.supportTicket.create({
        data: {
          reference: newTicketReference(),
          userId,
          topic: input.topic,
          orderId: input.orderId ?? null,
          subject: input.subject,
          lastMessageAt: now,
          messages: {
            create: { fromStaff: false, body: input.message, createdAt: now },
          },
        },
        select: { id: true },
      });
      return created.id;
    });
    this.logger.info({ userId, ticketId: id }, 'Support request opened');
    return this.view(userId, id);
  }

  // Adds the customer's message. The request is staff's turn again; a
  // resolved one opens again, within 14 days of being resolved.
  async reply(
    userId: string,
    id: string,
    { message }: TicketMessageInput,
  ): Promise<TicketView> {
    const now = new Date();
    const reopened = await this.prisma.$transaction(async (tx) => {
      // Staff replying or resolving at the same moment wait for this.
      const [ticket] = await tx.$queryRaw<
        { status: TicketStatus; resolvedAt: Date | null }[]
      >`
        SELECT status, "resolvedAt" FROM support_tickets
         WHERE id = ${id}::uuid AND "userId" = ${userId}::uuid
           FOR UPDATE`;
      if (!ticket) {
        throw new NotFoundException(TICKET_NOT_FOUND);
      }
      const until = replyUntil(ticket.resolvedAt);
      if (until && now.getTime() >= until.getTime()) {
        throw new ConflictException({ message: CLOSED, code: 'TICKET_CLOSED' });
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
        data: { ticketId: id, fromStaff: false, body: message, createdAt: now },
      });
      await tx.supportTicket.update({
        where: { id },
        data: {
          status: 'OPEN',
          lastMessageAt: now,
          resolvedAt: null,
          resolvedById: null,
        },
      });
      return ticket.status === 'RESOLVED';
    });
    this.logger.info(
      { userId, ticketId: id, reopened },
      'Support request replied to by its customer',
    );
    return this.view(userId, id);
  }
}

function toSummary(row: SummaryRow): TicketSummary {
  return { ...row, replyUntil: replyUntil(row.resolvedAt) };
}

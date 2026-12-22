import { Injectable } from '@nestjs/common';
import type { NotificationKind, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { isUniqueViolation } from '../prisma/prisma-errors';
import type {
  MyNotificationsQuery,
  NotificationsSeenInput,
} from './my-notifications.schemas';

// What a customer's notifications tell of (part 18B, ADR 0055): each step
// of their orders that was emailed to them, and each reply of the shop to
// their support requests. A failed refund is told to the Super Users, not
// to the customer.
export type MyNotificationKind =
  Exclude<NotificationKind, 'REFUND_FAILED'> | 'TICKET_REPLIED';

export interface MyNotification {
  // The order email's ID, or the reply's.
  id: string;
  kind: MyNotificationKind;
  at: Date;
  // Since the customer last opened their notifications.
  unread: boolean;
  order: { id: string; reference: string } | null;
  // For a step of a return.
  orderReturn: { id: string; reference: string } | null;
  // For money given back.
  refund: { amountRupees: number } | null;
  // For a reply: the request, by its reference and subject. Never the text,
  // nor who on the staff wrote it.
  ticket: { id: string; reference: string; subject: string } | null;
}

export interface MyNotificationPage {
  notifications: MyNotification[];
  unread: number;
  seenAt: Date | null;
}

const CUSTOMER_KINDS = { not: 'REFUND_FAILED' } as const;

// The notifications are read from what is already kept, so nothing new is
// written when an order moves on or staff reply: only when the customer
// last looked is.
@Injectable()
export class MyNotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  // The newest notifications, saying which are new, and how many are.
  async list(
    userId: string,
    query: MyNotificationsQuery,
  ): Promise<MyNotificationPage> {
    const seenAt = await this.seenAt(userId);
    const newest = { createdAt: 'desc' as const };
    const [steps, replies, unread] = await Promise.all([
      this.prisma.notification.findMany({
        where: { kind: CUSTOMER_KINDS, order: { userId } },
        orderBy: [newest, { id: 'desc' }],
        take: query.limit,
        select: {
          id: true,
          kind: true,
          createdAt: true,
          order: { select: { id: true, reference: true } },
          orderReturn: { select: { id: true, reference: true } },
          refund: { select: { amountRupees: true } },
        },
      }),
      this.prisma.supportMessage.findMany({
        where: { fromStaff: true, ticket: { userId } },
        orderBy: [newest, { id: 'desc' }],
        take: query.limit,
        select: {
          id: true,
          createdAt: true,
          ticket: { select: { id: true, reference: true, subject: true } },
        },
      }),
      this.countSince(userId, seenAt),
    ]);

    const isNew = (at: Date) => seenAt === null || at > seenAt;
    const all: MyNotification[] = [
      ...steps.map(({ createdAt, kind, ...step }) => ({
        id: step.id,
        // REFUND_FAILED is never asked for.
        kind: kind as MyNotificationKind,
        at: createdAt,
        unread: isNew(createdAt),
        order: step.order,
        orderReturn: step.orderReturn,
        refund: step.refund,
        ticket: null,
      })),
      ...replies.map((reply) => ({
        id: reply.id,
        kind: 'TICKET_REPLIED' as const,
        at: reply.createdAt,
        unread: isNew(reply.createdAt),
        order: null,
        orderReturn: null,
        refund: null,
        ticket: reply.ticket,
      })),
    ];
    // The newest first, then by ID, as each list was read.
    all.sort(
      (a, b) =>
        b.at.getTime() - a.at.getTime() ||
        (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
    );
    return { notifications: all.slice(0, query.limit), unread, seenAt };
  }

  // How many are new, for the bell on every page.
  async unread(userId: string): Promise<{ unread: number }> {
    return { unread: await this.countSince(userId, await this.seenAt(userId)) };
  }

  // Seen up to the newest one shown, never back. Two tabs at once each move
  // it on only if theirs is later.
  async markSeen(
    userId: string,
    input: NotificationsSeenInput,
  ): Promise<{ unread: number }> {
    const now = new Date();
    const asked = input?.upTo ? new Date(input.upTo) : now;
    const upTo = asked < now ? asked : now;
    const moved = await this.prisma.notificationsSeen.updateMany({
      where: { userId, seenAt: { lt: upTo } },
      data: { seenAt: upTo },
    });
    if (moved.count === 0) {
      try {
        await this.prisma.notificationsSeen.create({
          data: { userId, seenAt: upTo },
        });
      } catch (error) {
        // Already seen this far, or another tab saved it just now.
        if (!isUniqueViolation(error)) {
          throw error;
        }
      }
    }
    return this.unread(userId);
  }

  private async seenAt(userId: string): Promise<Date | null> {
    const seen = await this.prisma.notificationsSeen.findUnique({
      where: { userId },
      select: { seenAt: true },
    });
    return seen?.seenAt ?? null;
  }

  private async countSince(userId: string, seenAt: Date | null) {
    const since: Prisma.DateTimeFilter | undefined = seenAt
      ? { gt: seenAt }
      : undefined;
    const [steps, replies] = await Promise.all([
      this.prisma.notification.count({
        where: { kind: CUSTOMER_KINDS, order: { userId }, createdAt: since },
      }),
      this.prisma.supportMessage.count({
        where: { fromStaff: true, ticket: { userId }, createdAt: since },
      }),
    ]);
    return steps + replies;
  }
}

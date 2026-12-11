import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AuditContext } from '../audit/audit-context';
import { AuditService } from '../audit/audit.service';
import { live } from '../auth/live-account';
import type { Prisma, UserStatus } from '../generated/prisma/client';
import { ORDER_REFERENCE } from '../orders/order-rules';
import { PrismaService } from '../prisma/prisma.service';
import type {
  CustomerStatusInput,
  StaffCustomerListQuery,
} from './staff-customers.schemas';

export const CUSTOMER_NOT_FOUND = 'Customer not found';

// A customer as staff see them in the list (part 17A, ADR 0052): who they
// are, whether they confirmed their email and can sign in, and how many
// orders they placed. Never the password hash.
export interface StaffCustomerSummary {
  id: string;
  fullName: string;
  email: string;
  status: UserStatus;
  emailVerifiedAt: Date | null;
  createdAt: Date;
  orderCount: number;
}

// A saved delivery address, as the customer sees it.
export interface StaffCustomerAddress {
  id: string;
  fullName: string;
  phone: string;
  line1: string;
  line2: string | null;
  city: string;
  state: string;
  pincode: string;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}

// One customer: the summary, their saved addresses, and, while the account
// is disabled, when and why, from the audit log. Their orders are listed
// by GET /v1/staff/orders?customer=, a page at a time.
export interface StaffCustomerView extends StaffCustomerSummary {
  addresses: StaffCustomerAddress[];
  disabled: { at: Date; reason: string | null } | null;
}

const SUMMARY_FIELDS = {
  id: true,
  fullName: true,
  email: true,
  status: true,
  emailVerifiedAt: true,
  createdAt: true,
  _count: { select: { orders: true } },
} satisfies Prisma.UserSelect;

const ADDRESS_FIELDS = {
  id: true,
  fullName: true,
  phone: true,
  line1: true,
  line2: true,
  city: true,
  state: true,
  pincode: true,
  isDefault: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.AddressSelect;

type SummaryRow = Prisma.UserGetPayload<{ select: typeof SUMMARY_FIELDS }>;

// Customers for staff (part 17A, ADR 0052). Admins and Super Users find a
// customer and see their account; only a Super User disables or enables
// one, and says why. Every query names the role, so a staff account is
// never found here.
@Injectable()
export class StaffCustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @InjectPinoLogger(StaffCustomersService.name)
    private readonly logger: PinoLogger,
  ) {}

  // Customers, the newest first, one page at a time: all of them, or those
  // found by a search, and those disabled or not. Pages continue after the
  // ID of the last customer shown.
  async list(
    query: StaffCustomerListQuery,
  ): Promise<{ customers: StaffCustomerSummary[]; nextAfter: string | null }> {
    const rows = await this.prisma.user.findMany({
      // A filter left out is undefined, and Prisma ignores it.
      where: {
        role: 'CUSTOMER',
        // An erased account (ADR 0053) is never listed.
        status: query.status ?? { not: 'ERASED' },
        OR: query.q === undefined ? undefined : searchFor(query.q),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      // One more than asked for, to know whether another page exists.
      take: query.limit + 1,
      // Start at the given customer, but skip them: they were on the last
      // page.
      ...(query.after ? { cursor: { id: query.after }, skip: 1 } : {}),
      select: SUMMARY_FIELDS,
    });
    const customers = rows.slice(0, query.limit).map(toSummary);
    return {
      customers,
      nextAfter:
        rows.length > query.limit ? customers[customers.length - 1].id : null,
    };
  }

  // One customer, or 404, with their saved addresses, the default first.
  async view(id: string): Promise<StaffCustomerView> {
    const row = await this.prisma.user.findFirst({
      where: { id, role: 'CUSTOMER', status: { not: 'ERASED' } },
      select: {
        ...SUMMARY_FIELDS,
        addresses: {
          orderBy: [
            { isDefault: 'desc' },
            { createdAt: 'desc' },
            { id: 'desc' },
          ],
          select: ADDRESS_FIELDS,
        },
      },
    });
    if (!row) {
      throw new NotFoundException(CUSTOMER_NOT_FOUND);
    }
    return {
      ...toSummary(row),
      addresses: row.addresses,
      disabled: row.status === 'DISABLED' ? await this.disabledWhy(id) : null,
    };
  }

  // Disables or enables a customer's account, for a Super User. Disabling
  // ends every session at once. Asking for the status the account already
  // has changes nothing and is not audited.
  async setStatus(
    id: string,
    { status, reason }: CustomerStatusInput,
    context: AuditContext,
  ): Promise<StaffCustomerView> {
    const now = new Date();
    const changed = await this.prisma.$transaction(async (tx) => {
      // Atomic: of two requests at the same moment, only one changes it.
      // Only customers: a staff account's ID is answered like an unknown
      // one.
      const update = await tx.user.updateMany({
        where: { id, role: 'CUSTOMER', status: { notIn: [status, 'ERASED'] } },
        data: { status },
      });
      if (update.count === 0) {
        return false;
      }
      if (status === 'DISABLED') {
        // A disabled account is refused at once anyway, but its sessions
        // must also end, or enabling it later would bring them back.
        await tx.session.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: now },
        });
      }
      await this.audit.record(tx, {
        ...context,
        action:
          status === 'DISABLED' ? 'customer.disabled' : 'customer.enabled',
        targetType: 'user',
        targetId: id,
        before: { status: status === 'DISABLED' ? 'ACTIVE' : 'DISABLED' },
        after: { status, reason },
      });
      return true;
    });

    const customer = await this.view(id);
    if (changed) {
      this.logger.info(
        { userId: id, actorId: context.actorId, status },
        'Customer status changed',
      );
    }
    return customer;
  }

  // When and why the account was last disabled, from the audit log. None
  // if no entry says, such as for an account disabled by hand.
  private async disabledWhy(
    id: string,
  ): Promise<StaffCustomerView['disabled']> {
    const entry = await this.prisma.auditLog.findFirst({
      where: { action: 'customer.disabled', targetType: 'user', targetId: id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { createdAt: true, after: true },
    });
    return entry
      ? { at: entry.createdAt, reason: reasonIn(entry.after) }
      : null;
  }
}

function toSummary({ _count, ...row }: SummaryRow): StaffCustomerSummary {
  return { ...live(row), orderCount: _count.orders };
}

// Who a search finds: a part of the name or the email, in any case; a
// phone, saved or on an order; or the order a reference names, a return's
// too, such as 7KQ2M9XDPA-R1.
export function searchFor(q: string): Prisma.UserWhereInput[] {
  const found: Prisma.UserWhereInput[] = [
    { fullName: { contains: q, mode: 'insensitive' } },
    { email: { contains: q, mode: 'insensitive' } },
  ];
  const phone = phoneIn(q);
  if (phone) {
    found.push(
      { addresses: { some: { phone: { contains: phone } } } },
      { orders: { some: { deliveryPhone: { contains: phone } } } },
    );
  }
  const reference = q.toUpperCase().replace(/-R\d{1,2}$/, '');
  if (ORDER_REFERENCE.test(reference)) {
    found.push({ orders: { some: { reference } } });
  }
  return found;
}

// The digits of a phone as addresses keep them: spaces and hyphens
// dropped, and a leading +91, 91 or 0 before ten digits too. At least 4,
// so a few digits of a name or an email don't search every phone.
function phoneIn(q: string): string | null {
  const digits = q.replace(/[\s-]/g, '').replace(/^(\+91|91|0)(?=\d{10}$)/, '');
  return /^\d{4,10}$/.test(digits) ? digits : null;
}

function reasonIn(after: Prisma.JsonValue): string | null {
  const reason =
    after !== null && typeof after === 'object' && !Array.isArray(after)
      ? after.reason
      : undefined;
  return typeof reason === 'string' ? reason : null;
}

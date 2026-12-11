import {
  Boxes,
  ChartColumn,
  FileText,
  LayoutDashboard,
  LifeBuoy,
  Package,
  ScrollText,
  ShoppingBag,
  UserRound,
  Users,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ComponentType } from 'react';
import { ToPackCount } from '../orders/OrderTags';
import { WaitingCount } from '../support/SupportPage';
import type { StaffRole } from '../auth/staff-api';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  // Shown only to this role. The API refuses everyone else either way.
  role?: StaffRole;
  // Not built yet: the page says when it arrives.
  arrives?: string;
  // A small count beside the label, such as the orders to pack.
  badge?: ComponentType;
  summary: string;
}

export const NAV_ITEMS: NavItem[] = [
  {
    to: '/',
    label: 'Overview',
    icon: LayoutDashboard,
    summary: 'Where the console starts.',
  },
  {
    to: '/catalog',
    label: 'Catalog',
    icon: Package,
    summary: 'Categories, products, pack sizes and images.',
  },
  {
    to: '/stock',
    label: 'Stock',
    icon: Boxes,
    summary: 'Batches received, expiry dates and what is in stock.',
  },
  {
    to: '/orders',
    label: 'Orders',
    icon: ShoppingBag,
    badge: ToPackCount,
    summary: 'Packing, shipping, delivery, cancellations and refunds.',
  },
  {
    to: '/customers',
    label: 'Customers',
    icon: UserRound,
    summary: 'Finding a customer, their account, orders and saved addresses.',
  },
  {
    to: '/support',
    label: 'Support',
    icon: LifeBuoy,
    badge: WaitingCount,
    summary: 'Customers’ help requests: replying and resolving.',
  },
  {
    to: '/sales',
    label: 'Sales',
    icon: ChartColumn,
    role: 'SUPER_USER',
    summary: 'Sales over any period, compared with the period before.',
  },
  {
    to: '/admins',
    label: 'Admins',
    icon: Users,
    role: 'SUPER_USER',
    summary: 'Inviting Admins and managing their accounts.',
  },
  {
    to: '/audit-log',
    label: 'Audit log',
    icon: ScrollText,
    role: 'SUPER_USER',
    summary: 'Who did what, and when.',
  },
  {
    to: '/policies',
    label: 'Policy pages',
    icon: FileText,
    role: 'SUPER_USER',
    summary:
      'Privacy, terms, refunds, delivery and contact, as customers read them.',
  },
];

export function navItemsFor(role: StaffRole): NavItem[] {
  return NAV_ITEMS.filter((item) => !item.role || item.role === role);
}

import { Outlet } from 'react-router';
import { useSession } from '../auth/session-context';
import { PageTabs } from '../layout/PageTabs';
import type { PageTab } from '../layout/PageTabs';
import { ToDecideCount } from '../returns/ReturnsPage';

const TABS: readonly PageTab[] = [
  { to: '/orders', label: 'Orders', end: true },
  { to: '/orders/returns', label: 'Returns', badge: ToDecideCount },
];
const WITH_REFUNDS: readonly PageTab[] = [
  ...TABS,
  { to: '/orders/refunds', label: 'Refunds' },
];

// The orders and their returns (ADR 0037, ADR 0051), and for Super Users a
// tab of their refunds. Admins never handle money, so they have no Refunds
// tab, and its address tells them it is for Super Users (App.tsx).
export function OrdersLayout() {
  const { state } = useSession();
  const superUser =
    state.status === 'signed-in' && state.staff.role === 'SUPER_USER';
  return (
    <div>
      <PageTabs
        label={superUser ? 'Orders, returns and refunds' : 'Orders and returns'}
        tabs={superUser ? WITH_REFUNDS : TABS}
        layoutId="orders-tab"
      />
      <Outlet />
    </div>
  );
}

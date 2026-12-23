import { index, layout, route } from '@react-router/dev/routes';
import type { RouteConfig } from '@react-router/dev/routes';

// The website's pages (ADR 0039). Any other address is the "not found"
// page, with the status 404.
export default [
  // Every page sits in one layout, which shows "not found", "short break"
  // and "something went wrong" inside the site's frame (routes/pages.tsx).
  layout('routes/pages.tsx', [
    index('routes/home.tsx'),
    route('shop', 'routes/shop.tsx'),
    route('categories/:slug', 'routes/category.tsx'),
    route('products/:slug', 'routes/product.tsx'),
    // Signing in and out, the account and its emailed links, and the
    // customer's own page (ADR 0041).
    route('sign-in', 'routes/sign-in.tsx'),
    route('sign-out', 'routes/sign-out.tsx'),
    route('sign-up', 'routes/sign-up.tsx'),
    route('verify-email', 'routes/verify-email.tsx'),
    route('forgot-password', 'routes/forgot-password.tsx'),
    route('reset-password', 'routes/reset-password.tsx'),
    route('account', 'routes/account.tsx'),
    route('account/password', 'routes/account-password.tsx'),
    route('account/delete', 'routes/account-delete.tsx'),
    route('account/addresses/new', 'routes/address-new.tsx'),
    route('account/addresses/:id', 'routes/address-edit.tsx'),
    // The cart and checkout (ADR 0042).
    route('cart', 'routes/cart.tsx'),
    route('checkout', 'routes/checkout.tsx'),
    // The customer's orders, and each one's own page (part 14D).
    route('orders', 'routes/orders.tsx'),
    route('orders/:id', 'routes/order.tsx'),
    // Asking to send packs of a delivered order back (part 16A, ADR 0050).
    route('orders/:id/return', 'routes/order-return.tsx'),
    // Back from Razorpay's payment page: confirms the payment, then goes to
    // the order's page. No page of its own, so it answers alone.
    route('orders/:id/payment', 'routes/order-payment.tsx'),
    // The customer's help requests (part 18A, ADR 0054). The shop's emails
    // link to a request's own page.
    route('support', 'routes/support.tsx'),
    route('support/new', 'routes/support-new.tsx'),
    route('support/:id', 'routes/support-ticket.tsx'),
    // What is new with the customer's orders, returns and help requests,
    // behind the bell in the menu (part 18B, ADR 0055).
    route('notifications', 'routes/notifications.tsx'),
    // The policy pages (ADR 0040): /privacy, /terms, /refunds, /shipping and
    // /contact. Any other single word is "not found", from the loader.
    route(':page', 'routes/policy.tsx'),
    // The page the service worker shows while offline (part 21).
    route('offline', 'routes/offline.tsx'),
    route('*', 'routes/not-found.tsx'),
  ]),
] satisfies RouteConfig;

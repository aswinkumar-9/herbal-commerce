// Offline use (part 21): what the website, its server and its service
// worker agree on. The worker keeps pages visited while signed out, and
// shows them again when the network fails; any other page then opens the
// offline page. The cart, the checkout and the account always need the
// internet.

// A page the worker may keep carries this header with the value below. The
// server sends it only for a page anyone may see, made for a visitor who is
// signed out, so nothing in it is personal.
export const SAVED_HEADER = 'X-Herbal-Offline';
export const SAVED_VALUE = 'keep';

// The pages that may be kept: the home page, the shop, a category, a product
// and the policies. Never a form, the cart, the checkout or the account.
export const SAVED_ROUTES: ReadonlySet<string> = new Set([
  'routes/home',
  'routes/shop',
  'routes/category',
  'routes/product',
  'routes/policy',
]);

// The page shown for any other page while offline. The worker keeps it as
// it installs, with the files it needs.
export const OFFLINE_PATH = '/offline';

// The worker, and the one Trusted Types policy the page's security policy
// allows: it accepts the worker's address and nothing else.
export const WORKER_PATH = '/sw.js';
export const WORKER_POLICY_NAME = 'herbal-worker';

// A page the worker answers with as it was kept carries this in its
// Server-Timing header, which the page can read: unlike comparing clocks,
// it is never wrong when the device's clock is.
export const KEPT_TIMING = 'herbal-kept';

// The address the offline page's "Try again" goes back to: a page of the
// shop's own, or the home page.
export function pageToTryAgain(from: string | null): string {
  return from?.startsWith('/') && !from.startsWith('//') && !from.includes('\\')
    ? from
    : '/';
}

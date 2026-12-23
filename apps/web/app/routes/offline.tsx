import { useSyncExternalStore } from 'react';
import { OfflinePage } from '../components/StatusPages.tsx';
import { pageToTryAgain } from '../offline.ts';

const unchanging = () => () => undefined;
const pageAsked = () =>
  pageToTryAgain(new URLSearchParams(location.search).get('from'));
const home = () => '/';

// The offline page (part 21). The service worker keeps it as it installs,
// and sends a visitor here for a page it hasn't kept while the network
// fails, with that page's address in "from": "Try again" goes back to it.
// The kept copy was made without "from", so the page reads it only once it
// has come to life.
export default function Offline() {
  const again = useSyncExternalStore(unchanging, pageAsked, home);
  return <OfflinePage again={again} />;
}

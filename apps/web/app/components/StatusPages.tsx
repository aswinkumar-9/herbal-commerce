import { useSyncExternalStore } from 'react';
import { Link, isRouteErrorResponse, useLocation } from 'react-router';
import { text } from '../text/en.ts';
import { pageTitle } from '../page-title.ts';
import { GOLD_PILL } from './pills.ts';
import { StatusPage } from './StatusPage.tsx';

export function NotFoundPage() {
  return (
    <>
      <title>{pageTitle(text.notFound.title)}</title>
      <StatusPage
        heading={text.notFound.heading}
        body={text.notFound.body}
        action={
          <Link prefetch="intent" to="/" className={GOLD_PILL}>
            {text.notFound.home}
          </Link>
        }
      />
    </>
  );
}

// The API is resting or busy: the same page, a moment later, usually
// works. "Try again" loads the page afresh.
export function UnavailablePage() {
  return (
    <>
      <title>{pageTitle(text.unavailable.title)}</title>
      <StatusPage
        heading={text.unavailable.heading}
        body={text.unavailable.body}
        action={<Again label={text.unavailable.retry} />}
      />
    </>
  );
}

export function FailedPage() {
  return (
    <>
      <title>{pageTitle(text.failed.title)}</title>
      <StatusPage
        heading={text.failed.heading}
        body={text.failed.body}
        action={<Again label={text.failed.retry} />}
      />
    </>
  );
}

// The device is offline (part 21). "Try again" opens the page the customer
// wanted whole, so the service worker can answer with a copy it kept.
export function OfflinePage({ again }: { again: string }) {
  return (
    <>
      <title>{pageTitle(text.offline.title)}</title>
      <meta name="robots" content="noindex" />
      <StatusPage
        heading={text.offline.heading}
        body={text.offline.body}
        action={
          <a href={again} className={GOLD_PILL}>
            {text.offline.retry}
          </a>
        }
      />
    </>
  );
}

function onConnectionChange(listener: () => void): () => void {
  addEventListener('online', listener);
  addEventListener('offline', listener);
  return () => {
    removeEventListener('online', listener);
    removeEventListener('offline', listener);
  };
}
const isOffline = () => !navigator.onLine;
const onTheServer = () => false;

// A page that could not be made: unknown (404), the API resting or busy
// (503), or a failure. Never the failure's details. With the device
// offline, a page the browser couldn't fetch is the offline page.
export function ErrorPage({ error }: { error: unknown }) {
  const offline = useSyncExternalStore(
    onConnectionChange,
    isOffline,
    onTheServer,
  );
  const { pathname, search } = useLocation();
  if (offline && !isRouteErrorResponse(error)) {
    return <OfflinePage again={`${pathname}${search}`} />;
  }
  const status = isRouteErrorResponse(error) ? error.status : 500;
  return status === 404 ? (
    <NotFoundPage />
  ) : status === 503 ? (
    <UnavailablePage />
  ) : (
    <FailedPage />
  );
}

function Again({ label }: { label: string }) {
  const { pathname, search } = useLocation();
  return (
    <a href={`${pathname}${search}`} className={GOLD_PILL}>
      {label}
    </a>
  );
}

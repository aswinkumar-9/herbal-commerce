import { X } from '@phosphor-icons/react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { useLocation, useMatches, useRouteLoaderData } from 'react-router';
import { KEPT_TIMING, OFFLINE_PATH, SAVED_ROUTES } from '../offline.ts';
import { text } from '../text/en.ts';
import {
  isUpdated,
  keepForOffline,
  onUpdate,
  refreshPage,
} from '../worker/worker-client.ts';
import { PILL } from './pills.ts';

// Whether the worker answered with this page as it was kept (worker.ts).
function cameKept(): boolean {
  const opened = performance.getEntriesByType('navigation')[0] as
    PerformanceNavigationTiming | undefined;
  return (
    opened?.serverTiming?.some((entry) => entry.name === KEPT_TIMING) ?? false
  );
}
const unchanging = () => () => undefined;
const never = () => false;

// A day and a time as the customer reads them, in India: 23 December at
// 4:05 pm.
const WHEN = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'long',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
  timeZone: 'Asia/Kolkata',
});

// The service worker's side of every page (part 21):
// - a note when the page is a copy the worker kept, as the network failed:
//   its prices may have changed;
// - each page a signed-out visitor opens that may be kept is passed to the
//   worker;
// - a note when a new version of the website has taken over.
// None of it is drawn by the server: only the browser knows.
export function OfflineNotes() {
  const root = useRouteLoaderData<{ signedIn: boolean; madeAt: number }>(
    'root',
  );
  const { pathname, search } = useLocation();
  const page = useMatches().at(-1)?.id;
  const madeAt = root?.madeAt;
  // The page's data as it came: once the customer moves on, it is new.
  const [cameWith] = useState(madeAt);
  const kept =
    useSyncExternalStore(unchanging, cameKept, never) && madeAt === cameWith;
  const updated = useSyncExternalStore(onUpdate, isUpdated, never);
  const [keptNoteHidden, hideKeptNote] = useState(false);
  const [updateNoteHidden, hideUpdateNote] = useState(false);

  useEffect(() => {
    if (root?.signedIn === false && page && SAVED_ROUTES.has(page)) {
      keepForOffline(`${pathname}${search}`);
    }
  }, [root?.signedIn, page, pathname, search]);

  const keptNote =
    kept &&
    !keptNoteHidden &&
    madeAt !== undefined &&
    pathname !== OFFLINE_PATH;
  const updateNote = updated && !updateNoteHidden;
  return (
    <output className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex flex-col items-center gap-3 p-4">
      {keptNote && (
        <Note onHide={() => hideKeptNote(true)}>
          <p className="body-6 text-ink">
            {text.offline.kept(WHEN.format(madeAt))}
          </p>
        </Note>
      )}
      {updateNote && (
        <Note onHide={() => hideUpdateNote(true)}>
          <p className="body-6 text-ink">{text.offline.updated}</p>
          <button
            type="button"
            onClick={refreshPage}
            className={`${PILL} shrink-0`}
          >
            {text.offline.refresh}
          </button>
        </Note>
      )}
    </output>
  );
}

function Note({
  children,
  onHide,
}: {
  children: ReactNode;
  onHide: () => void;
}) {
  return (
    <div className="glass-strong pointer-events-auto flex w-full max-w-xl items-center gap-4 rounded-3xl py-3 ps-6 pe-3 transition duration-500 ease-settle starting:translate-y-6 starting:opacity-0 motion-reduce:starting:translate-y-0">
      <div className="flex flex-1 flex-wrap items-center gap-x-4 gap-y-3">
        {children}
      </div>
      <button
        type="button"
        aria-label={text.offline.hide}
        onClick={onHide}
        className="shrink-0 rounded-full p-3 text-ink-muted transition-colors duration-300 ease-settle hover:bg-surface-muted hover:text-ink active:scale-98"
      >
        <X aria-hidden="true" className="size-5" />
      </button>
    </div>
  );
}

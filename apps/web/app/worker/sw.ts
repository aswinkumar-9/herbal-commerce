// The website's service worker (part 21), served as /sw.js. It is built on
// its own, with this build's version written in (scripts/worker-plugin.ts),
// so each new build of the website installs a new worker. What it does is
// in worker.ts.
import { createWorker } from './worker.ts';

declare const __HERBAL_WORKER_VERSION__: string;

// The few parts of a service worker's world used here (the DOM's types,
// which the website is checked against, don't have them).
interface ExtendableEvent extends Event {
  waitUntil(work: Promise<unknown>): void;
}
interface FetchEvent extends ExtendableEvent {
  readonly request: Request;
  respondWith(response: Promise<Response>): void;
}
interface MessageFromPage extends ExtendableEvent {
  readonly data: unknown;
}
interface WorkerScope {
  readonly location: Location;
  skipWaiting(): Promise<void>;
  readonly clients: { claim(): Promise<void> };
  addEventListener(
    type: 'install' | 'activate',
    on: (event: ExtendableEvent) => void,
  ): void;
  addEventListener(type: 'fetch', on: (event: FetchEvent) => void): void;
  addEventListener(type: 'message', on: (event: MessageFromPage) => void): void;
}

const scope = globalThis as unknown as WorkerScope;
const worker = createWorker({
  version: __HERBAL_WORKER_VERSION__,
  origin: scope.location.origin,
  caches,
  fetch: (input, init) => fetch(input, init),
  now: () => Date.now(),
});

// A new version takes over at once: the website's pages always come from
// the network first, and the page says a new version is ready.
scope.addEventListener('install', (event) => {
  event.waitUntil(worker.install().then(() => scope.skipWaiting()));
});
scope.addEventListener('activate', (event) => {
  event.waitUntil(worker.activate().then(() => scope.clients.claim()));
});
scope.addEventListener('fetch', (event) => {
  const answer = worker.respond(event.request, (work) =>
    event.waitUntil(work.catch(() => undefined)),
  );
  if (answer) {
    event.respondWith(answer);
  }
});
// A page tells the worker which page it moved to (worker-client.ts).
scope.addEventListener('message', (event) => {
  const data = event.data as { keep?: unknown } | null;
  event.waitUntil(worker.keep(data?.keep).catch(() => undefined));
});

// The page's side of the service worker (part 21). In the built website it
// registers the worker, under the one Trusted Types policy the page's
// security policy allows; in development it removes any worker a build
// left behind, so the two never mix.
import { WORKER_PATH, WORKER_POLICY_NAME } from '../offline.ts';

// The browser's Trusted Types, where it has them (not in TypeScript's own
// types of the browser yet).
interface TrustedTypesFactory {
  createPolicy(
    name: string,
    rules: { createScriptURL(url: string): string },
  ): { createScriptURL(url: string): unknown };
}

let workerAddress: unknown;

// The worker's address, as the policy allows it: the policy accepts that
// address and refuses anything else. It is made once: the page's security
// policy allows no second policy of the same name.
function workerUrl(): unknown {
  const trustedTypes = (globalThis as { trustedTypes?: TrustedTypesFactory })
    .trustedTypes;
  if (!trustedTypes) {
    return WORKER_PATH;
  }
  workerAddress ??= trustedTypes
    .createPolicy(WORKER_POLICY_NAME, {
      createScriptURL(url) {
        if (url !== WORKER_PATH) {
          throw new TypeError(`Only ${WORKER_PATH} may run as a worker`);
        }
        return url;
      },
    })
    .createScriptURL(WORKER_PATH);
  return workerAddress;
}

let updated = false;
const listeners = new Set<() => void>();

// Once the page has loaded, so the worker never slows the first page.
export function startWorker(): void {
  const workers = navigator.serviceWorker as ServiceWorkerContainer | undefined;
  if (!workers) {
    return;
  }
  // A page that had a worker when it opened, and gets a new one: a new
  // version of the website has taken over.
  const hadWorker = workers.controller !== null;
  workers.addEventListener('controllerchange', () => {
    if (hadWorker && !updated) {
      updated = true;
      listeners.forEach((listener) => listener());
    }
  });
  workers
    .register(workerUrl() as string, { scope: '/', updateViaCache: 'none' })
    .catch(() => undefined);
}

export function stopWorkers(): void {
  const workers = navigator.serviceWorker as ServiceWorkerContainer | undefined;
  workers
    ?.getRegistrations()
    .then((registrations) =>
      registrations.forEach((registration) => registration.unregister()),
    )
    .catch(() => undefined);
}

// Whether a new version has taken over since the page opened.
export const isUpdated = (): boolean => updated;
export function onUpdate(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Loads the page afresh, under the new version.
export function refreshPage(): void {
  location.reload();
}

// Asks the worker to keep the page the customer moved to (worker.ts).
export function keepForOffline(path: string): void {
  const workers = navigator.serviceWorker as ServiceWorkerContainer | undefined;
  workers?.ready
    .then((registration) => registration.active?.postMessage({ keep: path }))
    .catch(() => undefined);
}

// For tests: as a page that just opened.
export function forgetUpdate(): void {
  updated = false;
  workerAddress = undefined;
}

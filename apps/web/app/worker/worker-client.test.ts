import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  forgetUpdate,
  isUpdated,
  keepForOffline,
  onUpdate,
  startWorker,
  stopWorkers,
} from './worker-client.ts';

// The browser's service workers, as a page sees them.
function workersOnThePage({ controlled }: { controlled: boolean }) {
  const listeners = new Map<string, () => void>();
  const postMessage = vi.fn();
  const unregister = vi.fn(async () => true);
  const workers = {
    controller: controlled ? {} : null,
    addEventListener: (type: string, listener: () => void) =>
      listeners.set(type, listener),
    register: vi.fn(async () => ({})),
    getRegistrations: vi.fn(async () => [{ unregister }, { unregister }]),
    ready: Promise.resolve({ active: { postMessage } }),
  };
  Object.defineProperty(navigator, 'serviceWorker', {
    value: workers,
    configurable: true,
  });
  return { workers, listeners, postMessage, unregister };
}

// Trusted Types as the page's policy allows them: policies of one name.
function trustedTypesOnThePage() {
  const createPolicy = vi.fn(
    (_name: string, rules: { createScriptURL(url: string): string }) => ({
      createScriptURL: (url: string) => ({
        trusted: rules.createScriptURL(url),
      }),
    }),
  );
  vi.stubGlobal('trustedTypes', { createPolicy });
  return createPolicy;
}

afterEach(() => {
  Reflect.deleteProperty(navigator, 'serviceWorker');
  vi.unstubAllGlobals();
  forgetUpdate();
});

describe('the page’s side of the service worker', () => {
  it('registers /sw.js for the whole website, through the one policy, which refuses any other address', () => {
    const { workers } = workersOnThePage({ controlled: false });
    const createPolicy = trustedTypesOnThePage();
    startWorker();
    expect(createPolicy).toHaveBeenCalledOnce();
    expect(createPolicy.mock.calls[0]?.[0]).toBe('herbal-worker');
    expect(workers.register).toHaveBeenCalledWith(
      { trusted: '/sw.js' },
      { scope: '/', updateViaCache: 'none' },
    );
    const rules = createPolicy.mock.calls[0]![1];
    for (const other of ['/evil.js', 'https://evil.example/sw.js', '']) {
      expect(() => rules.createScriptURL(other)).toThrow(TypeError);
    }
  });

  it('makes the policy only once: the page’s policy allows no second', () => {
    workersOnThePage({ controlled: false });
    const createPolicy = trustedTypesOnThePage();
    startWorker();
    startWorker();
    expect(createPolicy).toHaveBeenCalledOnce();
  });

  it('does nothing in a browser without service workers', () => {
    const createPolicy = trustedTypesOnThePage();
    expect(() => startWorker()).not.toThrow();
    expect(() => keepForOffline('/shop')).not.toThrow();
    expect(createPolicy).not.toHaveBeenCalled();
  });

  it('says a new version took over only on a page that already had a worker', () => {
    const first = workersOnThePage({ controlled: false });
    startWorker();
    first.listeners.get('controllerchange')?.();
    expect(isUpdated()).toBe(false);

    const later = workersOnThePage({ controlled: true });
    const heard = vi.fn();
    const stop = onUpdate(heard);
    startWorker();
    later.listeners.get('controllerchange')?.();
    expect(isUpdated()).toBe(true);
    expect(heard).toHaveBeenCalledOnce();
    stop();
  });

  it('asks the worker to keep a page', async () => {
    const { postMessage } = workersOnThePage({ controlled: true });
    keepForOffline('/products/tulsi-drops');
    await vi.waitFor(() =>
      expect(postMessage).toHaveBeenCalledWith({
        keep: '/products/tulsi-drops',
      }),
    );
  });

  it('removes every worker, in development', async () => {
    const { unregister } = workersOnThePage({ controlled: true });
    stopWorkers();
    await vi.waitFor(() => expect(unregister).toHaveBeenCalledTimes(2));
  });
});

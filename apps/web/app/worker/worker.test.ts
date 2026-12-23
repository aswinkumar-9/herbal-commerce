// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { MOST_PAGES, createWorker, pageOfData } from './worker.ts';

const ORIGIN = 'http://localhost:3001';
const OFFLINE_HTML =
  '<link rel="stylesheet" href="/assets/app-1.css"/><link rel="modulepreload" href="/assets/entry-2.js"/><script type="module" src="/assets/entry-2.js"></script>';
const CSS = '@font-face{src:url(/assets/poppins-3.woff2)}';

// The browser's caches, in memory: entries kept in the order they came.
class MemoryCache {
  readonly entries = new Map<string, Response>();
  private readonly fetchFile: typeof fetch;
  constructor(fetchFile: typeof fetch) {
    this.fetchFile = fetchFile;
  }
  private key(input: RequestInfo | URL): string {
    const url = new URL(
      typeof input === 'string' || input instanceof URL ? input : input.url,
      ORIGIN,
    );
    return url.href;
  }
  async match(input: RequestInfo | URL): Promise<Response | undefined> {
    return this.entries.get(this.key(input))?.clone();
  }
  async put(input: RequestInfo | URL, response: Response): Promise<void> {
    const key = this.key(input);
    this.entries.delete(key);
    this.entries.set(key, response);
  }
  async addAll(inputs: string[]): Promise<void> {
    for (const input of inputs) {
      const response = await this.fetchFile(input);
      if (!response.ok) {
        throw new TypeError(`${input} answered ${response.status}`);
      }
      await this.put(input, response);
    }
  }
  async keys(): Promise<Request[]> {
    return [...this.entries.keys()].map((url) => new Request(url));
  }
  async delete(input: RequestInfo | URL): Promise<boolean> {
    return this.entries.delete(this.key(input));
  }
  paths(): string[] {
    return [...this.entries.keys()].map((url) => {
      const { pathname, search } = new URL(url);
      return pathname + search;
    });
  }
}

class MemoryCaches {
  named = new Map<string, MemoryCache>();
  private readonly fetchFile: typeof fetch;
  constructor(fetchFile: typeof fetch) {
    this.fetchFile = fetchFile;
  }
  async open(name: string): Promise<MemoryCache> {
    if (!this.named.has(name)) {
      this.named.set(name, new MemoryCache(this.fetchFile));
    }
    return this.named.get(name)!;
  }
  async keys(): Promise<string[]> {
    return [...this.named.keys()];
  }
  async delete(name: string): Promise<boolean> {
    return this.named.delete(name);
  }
}

const KEEP = { 'X-Herbal-Offline': 'keep', 'Content-Type': 'text/html' };
const page = (body: string, headers: Record<string, string> = KEEP) =>
  new Response(body, { status: 200, headers });

// A worker over a network that answers these addresses; null: no network.
function setUp(
  network: Record<string, () => Response> | null,
  now = () => 1_000_000,
) {
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = new URL(
        typeof input === 'string' || input instanceof URL ? input : input.url,
        ORIGIN,
      );
      const answer = network?.[url.pathname + url.search];
      if (!network) {
        throw new TypeError('Failed to fetch');
      }
      return answer ? answer() : new Response('not found', { status: 404 });
    },
  );
  const caches = new MemoryCaches(fetchMock as typeof fetch);
  const work: Promise<unknown>[] = [];
  const worker = createWorker({
    version: 'v2',
    origin: ORIGIN,
    caches: caches as unknown as CacheStorage,
    fetch: fetchMock as typeof fetch,
    now,
  });
  const respond = (request: Partial<Request> & { url: string }) =>
    worker.respond(
      { method: 'GET', mode: 'cors', ...request } as Request,
      (promise) => work.push(promise),
    );
  const settle = () => Promise.all(work);
  const pages = async () => (await caches.open('herbal-pages-v2')).paths();
  return { worker, caches, fetchMock, respond, settle, pages };
}

const OFFLINE_SITE = {
  '/offline': () => page(OFFLINE_HTML, { 'Content-Type': 'text/html' }),
  '/assets/app-1.css': () => new Response(CSS),
  '/assets/entry-2.js': () => new Response('export {};'),
  '/assets/poppins-3.woff2': () => new Response('font'),
};

describe('the service worker, as it installs', () => {
  it('keeps the offline page as a signed-out visitor sees it, and every file it needs, the stylesheet’s fonts too', async () => {
    const { worker, caches, fetchMock, pages } = setUp(OFFLINE_SITE);
    await worker.install();
    expect(fetchMock).toHaveBeenCalledWith('/offline', {
      credentials: 'omit',
    });
    expect(await pages()).toEqual(['/offline']);
    expect((await caches.open('herbal-files-v2')).paths()).toEqual([
      '/assets/app-1.css',
      '/assets/entry-2.js',
      '/assets/poppins-3.woff2',
    ]);
  });

  it('isn’t installed when the offline page or a file it needs can’t be had', async () => {
    await expect(setUp({}).worker.install()).rejects.toThrow(
      'the offline page answered 404',
    );
    const { '/assets/entry-2.js': _, ...missingOne } = OFFLINE_SITE;
    await expect(setUp(missingOne).worker.install()).rejects.toThrow(
      '/assets/entry-2.js answered 404',
    );
  });

  it('removes what earlier versions kept once it takes over, and nothing of anyone else’s', async () => {
    const { worker, caches } = setUp(OFFLINE_SITE);
    for (const name of [
      'herbal-pages-v1',
      'herbal-files-v1',
      'herbal-pages-v2',
      'herbal-files-v2',
      'another-app',
    ]) {
      await caches.open(name);
    }
    await worker.activate();
    expect(await caches.keys()).toEqual([
      'herbal-pages-v2',
      'herbal-files-v2',
      'another-app',
    ]);
  });
});

describe('the service worker, answering a page', () => {
  it('answers from the network, keeping a copy only when the server says it may', async () => {
    const { respond, settle, pages } = setUp({
      '/products/tulsi-drops': () => page('<h1>Tulsi Drops</h1>'),
      '/cart': () => page('<h1>Your cart</h1>', {}),
    });
    for (const path of ['/products/tulsi-drops', '/cart']) {
      const response = await respond({ url: ORIGIN + path, mode: 'navigate' });
      expect(response?.status).toBe(200);
    }
    await settle();
    expect(await pages()).toEqual(['/products/tulsi-drops']);
  });

  it('answers with the page as it was kept when the network fails, marked as kept for the page to see', async () => {
    const online = setUp({ '/shop?q=tulsi': () => page('<h1>The shop</h1>') });
    await online.respond({ url: `${ORIGIN}/shop?q=tulsi`, mode: 'navigate' });
    await online.settle();
    const offline = setUp(null);
    offline.caches.named = online.caches.named;
    const response = await offline.respond({
      url: `${ORIGIN}/shop?q=tulsi`,
      mode: 'navigate',
    });
    expect(await response?.text()).toBe('<h1>The shop</h1>');
    expect(response?.headers.get('server-timing')).toBe('herbal-kept');
    expect(response?.headers.get('content-type')).toBe('text/html');
  });

  it('sends a page it hasn’t kept to the offline page, which goes back to it', async () => {
    const response = await setUp(null).respond({
      url: `${ORIGIN}/cart?step=2`,
      mode: 'navigate',
    });
    expect(response?.status).toBe(302);
    expect(response?.headers.get('location')).toBe(
      `${ORIGIN}/offline?from=%2Fcart%3Fstep%3D2`,
    );
  });

  it('answers the offline page itself as it was kept, unmarked, whatever its "from"', async () => {
    const online = setUp(OFFLINE_SITE);
    await online.worker.install();
    const offline = setUp(null);
    offline.caches.named = online.caches.named;
    const response = await offline.respond({
      url: `${ORIGIN}/offline?from=%2Fcart`,
      mode: 'navigate',
    });
    expect(await response?.text()).toBe(OFFLINE_HTML);
    expect(response?.headers.has('server-timing')).toBe(false);
  });
});

describe('the service worker, answering a page’s data', () => {
  it('passes it on while the network works', async () => {
    const response = await setUp({
      '/shop.data': () => new Response('data'),
    }).respond({ url: `${ORIGIN}/shop.data` });
    expect(await response?.text()).toBe('data');
  });

  it('has React Router load the page whole when the network fails, so it can answer as a page', async () => {
    const response = await setUp(null).respond({
      url: `${ORIGIN}/shop.data?q=tulsi&_routes=routes%2Fshop`,
    });
    expect(response?.status).toBe(204);
    expect(response?.headers.get('x-remix-redirect')).toBe('/shop?q=tulsi');
    expect(response?.headers.get('x-remix-reload-document')).toBe('true');
  });

  it('knows the page each data address is for', () => {
    for (const [data, path] of [
      ['/_root.data', '/'],
      ['/_root.data?_routes=root', '/'],
      ['/products/tulsi-drops.data', '/products/tulsi-drops'],
      ['/shop.data?sort=price-asc&q=tulsi', '/shop?sort=price-asc&q=tulsi'],
    ]) {
      expect(pageOfData(new URL(data!, ORIGIN))).toBe(path);
    }
  });
});

describe('the service worker, answering the website’s files', () => {
  it('keeps a file once fetched, and answers with it after, even offline', async () => {
    const online = setUp({ '/assets/entry-2.js': () => new Response('code') });
    const first = await online.respond({ url: `${ORIGIN}/assets/entry-2.js` });
    expect(await first?.text()).toBe('code');
    await online.settle();
    const offline = setUp(null);
    offline.caches.named = online.caches.named;
    const again = await offline.respond({ url: `${ORIGIN}/assets/entry-2.js` });
    expect(await again?.text()).toBe('code');
  });

  it('leaves everything else to the browser', () => {
    const { respond } = setUp(OFFLINE_SITE);
    expect(respond({ url: `${ORIGIN}/favicon.ico` })).toBeNull();
    expect(respond({ url: `${ORIGIN}/manifest.webmanifest` })).toBeNull();
    expect(respond({ url: 'http://127.0.0.1:3000/media/p.webp' })).toBeNull();
    expect(
      respond({ url: `${ORIGIN}/cart`, method: 'POST', mode: 'navigate' }),
    ).toBeNull();
    expect(respond({ url: `${ORIGIN}/cart.data`, method: 'POST' })).toBeNull();
  });
});

describe('the service worker, keeping a page the customer moved to', () => {
  it('fetches it without the visitor’s cookies, and keeps it if the server says it may', async () => {
    const { worker, fetchMock, pages } = setUp({
      '/products/tulsi-drops': () => page('<h1>Tulsi Drops</h1>'),
      '/account': () => page('<h1>Your account</h1>', {}),
    });
    await worker.keep('/products/tulsi-drops');
    await worker.keep('/account');
    expect(fetchMock).toHaveBeenCalledWith('/products/tulsi-drops', {
      credentials: 'omit',
    });
    expect(await pages()).toEqual(['/products/tulsi-drops']);
  });

  it('doesn’t fetch a page it kept within the last minute', async () => {
    let now = 1_000_000;
    const { worker, fetchMock } = setUp(
      { '/shop': () => page('<h1>The shop</h1>') },
      () => now,
    );
    await worker.keep('/shop');
    now += 30_000;
    await worker.keep('/shop');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    now += 60_000;
    await worker.keep('/shop');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('takes only a page of the shop’s own', async () => {
    const { worker, fetchMock } = setUp({});
    for (const asked of [
      '//evil.example/',
      'https://evil.example/',
      '/a\\b',
      42,
      null,
    ]) {
      await worker.keep(asked);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it(`keeps at most ${MOST_PAGES} pages, the oldest going first, and never the offline page`, async () => {
    const network: Record<string, () => Response> = { ...OFFLINE_SITE };
    for (let i = 0; i <= MOST_PAGES; i++) {
      network[`/products/p${i}`] = () => page(`p${i}`);
    }
    const { worker, pages } = setUp(network);
    await worker.install();
    for (let i = 0; i <= MOST_PAGES; i++) {
      await worker.keep(`/products/p${i}`);
    }
    const kept = await pages();
    expect(kept).toHaveLength(MOST_PAGES + 1);
    expect(kept[0]).toBe('/offline');
    expect(kept).not.toContain('/products/p0');
    expect(kept.at(-1)).toBe(`/products/p${MOST_PAGES}`);
  });
});

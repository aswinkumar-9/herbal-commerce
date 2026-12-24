// The service worker's choices (part 21), apart from the browser's events
// so they can be tested (sw.ts wires them up). It answers only:
// - a page: from the network, keeping a copy when the server says it may.
//   When the network fails, the kept copy, or else the offline page;
// - a page's data, as the customer moves on: when the network fails, React
//   Router is told to load the page whole instead, so the worker answers
//   as above. A failed data request would have it draw the whole document
//   anew, which Trusted Types refuses (ADR 0039);
// - the website's own files (/assets): kept once fetched, as their names
//   change with their content.
// Everything else goes to the network as if there were no worker.
import {
  KEPT_TIMING,
  OFFLINE_PATH,
  SAVED_HEADER,
  SAVED_VALUE,
  pageToTryAgain,
} from '../offline.ts';

// The most pages kept; the oldest go first.
export const MOST_PAGES = 50;
// A page kept this recently isn't fetched again when a page asks.
const FRESH_MS = 60_000;
// The website's files, by the address the page and its stylesheet use.
const FILE = /\/assets\/[\w.-]+/g;

// The page a data request is for: React Router asks for /shop.data for
// /shop, /_root.data for the home page, and adds _routes to say which
// parts it needs.
export function pageOfData(url: URL): string {
  const path = url.pathname.replace(/\.data$/, '');
  const params = new URLSearchParams(url.search);
  params.delete('_routes');
  const search = params.toString();
  return `${path === '/_root' ? '/' : path}${search ? `?${search}` : ''}`;
}

// A kept copy says so in its Server-Timing, which the page can read
// (OfflineNotes): its clock may differ from the server's.
function markedKept(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.append('Server-Timing', KEPT_TIMING);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export interface WorkerNeeds {
  // This build's version: each new build of the website is a new worker,
  // which replaces the last one's copies.
  version: string;
  origin: string;
  caches: CacheStorage;
  fetch: typeof fetch;
  now: () => number;
}

export function createWorker({
  version,
  origin,
  caches,
  fetch,
  now,
}: WorkerNeeds) {
  const pagesName = `herbal-pages-${version}`;
  const filesName = `herbal-files-${version}`;
  const keptAt = new Map<string, number>();
  const isKeepable = (response: Response): boolean =>
    response.status === 200 &&
    response.headers.get(SAVED_HEADER) === SAVED_VALUE;

  async function keepPage(key: string, response: Response): Promise<void> {
    keptAt.set(key, now());
    const pages = await caches.open(pagesName);
    await pages.put(key, response);
    const kept = (await pages.keys()).filter(
      (request) => new URL(request.url).pathname !== OFFLINE_PATH,
    );
    for (const old of kept.slice(0, Math.max(0, kept.length - MOST_PAGES))) {
      await pages.delete(old);
    }
  }

  // A page as it was kept, or the offline page, which goes back to it.
  async function offline(url: URL): Promise<Response> {
    const pages = await caches.open(pagesName);
    if (url.pathname === OFFLINE_PATH) {
      return (await pages.match(OFFLINE_PATH)) ?? Response.error();
    }
    const kept = await pages.match(url.pathname + url.search);
    if (kept) {
      return markedKept(kept);
    }
    const back = encodeURIComponent(url.pathname + url.search);
    return Response.redirect(`${origin}${OFFLINE_PATH}?from=${back}`, 302);
  }

  async function page(
    request: Request,
    later: (work: Promise<unknown>) => void,
  ): Promise<Response> {
    const url = new URL(request.url);
    let response: Response;
    try {
      response = await fetch(request);
    } catch {
      return offline(url);
    }
    if (isKeepable(response)) {
      later(keepPage(url.pathname + url.search, response.clone()));
    }
    return response;
  }

  async function pageData(request: Request): Promise<Response> {
    try {
      return await fetch(request);
    } catch {
      // React Router's redirect that reloads the document (204 with
      // X-Remix-Redirect), to the page whose data this was.
      return new Response(null, {
        status: 204,
        headers: {
          'X-Remix-Redirect': pageOfData(new URL(request.url)),
          'X-Remix-Reload-Document': 'true',
        },
      });
    }
  }

  async function file(
    request: Request,
    later: (work: Promise<unknown>) => void,
  ): Promise<Response> {
    const files = await caches.open(filesName);
    const kept = await files.match(request, { ignoreVary: true });
    if (kept) {
      return kept;
    }
    const response = await fetch(request);
    if (response.ok) {
      later(files.put(request, response.clone()));
    }
    return response;
  }

  return {
    // Keeps the offline page, as a visitor who is signed out sees it, and
    // every file it needs, the stylesheet's fonts too. A worker that can't
    // isn't installed.
    async install(): Promise<void> {
      const response = await fetch(OFFLINE_PATH, { credentials: 'omit' });
      if (!response.ok) {
        throw new Error(`the offline page answered ${response.status}`);
      }
      const html = await response.clone().text();
      await (await caches.open(pagesName)).put(OFFLINE_PATH, response);
      const files = await caches.open(filesName);
      const needed = new Set(html.match(FILE));
      await files.addAll([...needed]);
      for (const stylesheet of [...needed].filter((name) =>
        name.endsWith('.css'),
      )) {
        const css = await (await files.match(stylesheet))?.text();
        const fonts = (css?.match(FILE) ?? []).filter(
          (name) => !needed.has(name),
        );
        fonts.forEach((name) => needed.add(name));
        await files.addAll(fonts);
      }
    },

    // Removes what earlier versions kept, and nothing of anyone else's.
    async activate(): Promise<void> {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter(
            (name) =>
              name.startsWith('herbal-') &&
              name !== pagesName &&
              name !== filesName,
          )
          .map((name) => caches.delete(name)),
      );
    },

    // The answer to a request, or null to leave it to the browser. `later`
    // keeps the worker running until a copy is kept.
    respond(
      request: Request,
      later: (work: Promise<unknown>) => void,
    ): Promise<Response> | null {
      const url = new URL(request.url);
      if (request.method !== 'GET' || url.origin !== origin) {
        return null;
      }
      if (request.mode === 'navigate') {
        return page(request, later);
      }
      if (url.pathname.endsWith('.data')) {
        return pageData(request);
      }
      return url.pathname.startsWith('/assets/') ? file(request, later) : null;
    },

    // A page the customer opened while moving through the shop, which the
    // network never handed the worker whole: fetched again, without the
    // visitor's cookies, and kept if the server says it may.
    async keep(path: unknown): Promise<void> {
      if (typeof path !== 'string' || pageToTryAgain(path) !== path) {
        return;
      }
      const url = new URL(path, origin);
      const key = url.pathname + url.search;
      if (now() - (keptAt.get(key) ?? -Infinity) < FRESH_MS) {
        return;
      }
      keptAt.set(key, now());
      const response = await fetch(key, { credentials: 'omit' });
      if (isKeepable(response)) {
        await keepPage(key, response);
      }
    },
  };
}

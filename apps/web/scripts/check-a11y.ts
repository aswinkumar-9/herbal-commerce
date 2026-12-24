// Checks the built website for accessibility (part 21, ADR 0058). Every
// page, signed out and signed in, opens in headless Chrome as a phone and
// as a desktop, light and dark, and axe-core reads it against WCAG 2.2 AA
// and its best practices. Any error a page throws fails the check too.
//
// Run it after `pnpm build`, with `pnpm a11y` (CI runs it after the
// website's build). Chrome is looked for where it is usually installed, or
// at CHROME_PATH. Like check-build.ts, it starts the built website with the
// stand-in for the API (stand-in-api.ts), on spare ports.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { ServerBuild } from 'react-router';
import {
  ADDRESS_ID,
  DELIVERED_ID,
  ORDER_ID,
  ORDER_LIST,
  answers,
} from './stand-in-api.ts';

process.env.NODE_ENV = 'production';
// A built website needs a key for its sign-in cookies: a fresh one here.
process.env['WEB_SESSION_SECRET'] = randomBytes(32).toString('base64url');

// What the stand-in adds for the pages check-build.ts does not open: the
// customer's support requests and notifications.
const TICKET_ID = '3c9d7e2a-5b4f-4c1d-8e6a-7f2b9d0c1e4a';
const TICKET = {
  id: TICKET_ID,
  reference: 'S-8KD4MW2P',
  topic: 'ORDER',
  subject: 'Where is my order',
  status: 'ANSWERED',
  order: { id: ORDER_ID, reference: '7KQ2M9XDPA' },
  createdAt: '2026-11-07T15:02:00.000Z',
  lastMessageAt: '2026-11-07T16:30:00.000Z',
  resolvedAt: null,
  replyUntil: null,
};
const more: Record<string, unknown> = {
  '/v1/me/tickets': { tickets: [TICKET], nextAfter: null },
  [`/v1/me/tickets/${TICKET_ID}`]: {
    ...TICKET,
    messages: [
      {
        id: '5e1f8a3b-2c7d-4b9e-a6f0-1d3c5e7a9b2c',
        fromStaff: false,
        body: 'I paid an hour ago and the order still says it is waiting for payment.',
        createdAt: '2026-11-07T15:02:00.000Z',
      },
      {
        id: '7a2b4c6d-8e0f-4a1b-9c3d-5e7f9a1b3c5d',
        fromStaff: true,
        body: 'Thank you for writing. The payment reached us and the order now shows as paid.',
        createdAt: '2026-11-07T16:30:00.000Z',
      },
    ],
  },
  '/v1/me/notifications': {
    notifications: [
      {
        id: 'a1c3e5f7-9b2d-4f6a-8c0e-2b4d6f8a0c1e',
        kind: 'ORDER_SHIPPED',
        at: '2026-11-08T11:05:00.000Z',
        unread: true,
        order: { id: DELIVERED_ID, reference: 'R4TW8NHB6C' },
        orderReturn: null,
        refund: null,
        ticket: null,
      },
      {
        id: 'b2d4f6a8-0c1e-4a3b-9d5f-7a9c1e3b5d7f',
        kind: 'TICKET_REPLIED',
        at: '2026-11-07T16:30:00.000Z',
        unread: false,
        order: null,
        orderReturn: null,
        refund: null,
        ticket: {
          id: TICKET_ID,
          reference: TICKET.reference,
          subject: TICKET.subject,
        },
      },
    ],
    unread: 1,
    seenAt: '2026-11-07T17:00:00.000Z',
  },
  '/v1/me/notifications/unread': { unread: 1 },
  '/v1/me/notifications/seen': { unread: 0 },
};

// A picture for every product photo, so pages show as they will.
const PICTURE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const STAND_IN_MEDIA = 'http://127.0.0.1:3000/media';
let mediaAt = '';
const api = createServer((request, response) => {
  request.resume();
  request.on('end', () => {
    const path = new URL(request.url ?? '/', 'http://x').pathname;
    if (path.startsWith('/media/')) {
      response.writeHead(200, { 'content-type': 'image/png' });
      response.end(PICTURE);
      return;
    }
    const body =
      request.method === 'GET' && path === '/v1/me/orders'
        ? ORDER_LIST
        : (more[path] ?? answers[path]);
    response.writeHead(body ? 200 : 404, {
      'content-type': 'application/json',
    });
    response.end(
      JSON.stringify(body ?? { message: 'x' }).replaceAll(
        STAND_IN_MEDIA,
        mediaAt,
      ),
    );
  });
});
await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
const apiAt = api.address();
process.env['WEB_API_URL'] =
  `http://127.0.0.1:${typeof apiAt === 'object' && apiAt ? apiAt.port : 0}`;
mediaAt = `${process.env['WEB_API_URL']}/media`;
process.env['WEB_MEDIA_BASE_URL'] = mediaAt;

// The website's own logs (an API answer it refused, say) are kept quiet
// unless the check fails.
const logged: unknown[][] = [];
console.error = (...args: unknown[]) => {
  logged.push(args);
};

const port = await new Promise<number>((resolve) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const at = probe.address();
    probe.close(() => resolve(typeof at === 'object' && at ? at.port : 0));
  });
});
const base = `http://127.0.0.1:${port}`;
process.env['WEB_ORIGIN'] = base;

// This folder as Windows spells it, so React loads once (see server.ts).
const web = realpathSync.native(
  join(dirname(fileURLToPath(import.meta.url)), '..'),
);
const { loadConfig } = await import('../app/config.server.ts');
const { createWebsite } = await import('../server/app.ts');
const build = (await import(
  pathToFileURL(join(web, 'build', 'server', 'index.js')).href
)) as ServerBuild;
const website = createWebsite({
  config: loadConfig(process.env),
  build,
  clientDir: join(web, 'build', 'client'),
});
const server = await new Promise<Server>((resolve) => {
  const listening = website.listen(port, '127.0.0.1', () => resolve(listening));
});

// The pages, signed out and signed in.
const TOKEN = 'Zm9yIGEgdGVzdCBvbmx5IG5vdCBhIHJlYWwgdG9rZW4';
const SIGNED_OUT = [
  '/',
  '/shop',
  '/shop?q=tulsi',
  '/categories/wellness',
  '/products/tulsi-drops',
  '/privacy',
  '/terms',
  '/sign-in',
  '/sign-up',
  '/forgot-password',
  `/reset-password?token=${TOKEN}`,
  `/verify-email?token=${TOKEN}`,
  '/offline',
  '/products/no-such-product',
  '/no-such-page',
];
const SIGNED_IN = [
  '/',
  '/account',
  '/account/password',
  '/account/delete',
  '/account/addresses/new',
  `/account/addresses/${ADDRESS_ID}`,
  '/cart',
  '/checkout',
  '/orders',
  `/orders/${ORDER_ID}`,
  `/orders/${DELIVERED_ID}`,
  `/orders/${DELIVERED_ID}/return`,
  '/support',
  '/support/new',
  `/support/${TICKET_ID}`,
  '/notifications',
];
// Each page as a phone and a desktop, light and dark. Less motion is asked
// for, so the parts that rise into view only fade in.
const LOOKS = [
  { name: 'phone, light', phone: true, dark: false },
  { name: 'phone, dark', phone: true, dark: true },
  { name: 'desktop, light', phone: false, dark: false },
  { name: 'desktop, dark', phone: false, dark: true },
];
const RULES = [
  'wcag2a',
  'wcag2aa',
  'wcag21a',
  'wcag21aa',
  'wcag22aa',
  'best-practice',
];

function findChrome(): string | undefined {
  const folders = ['ProgramW6432', 'ProgramFiles', 'ProgramFiles(x86)']
    .map((name) => process.env[name])
    .concat(process.env['LOCALAPPDATA'])
    .filter((folder): folder is string => Boolean(folder))
    .map((folder) =>
      join(folder, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    );
  return [
    process.env['CHROME_PATH'],
    ...folders,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find((path): path is string => Boolean(path) && existsSync(path ?? ''));
}

interface Finding {
  impact: string;
  help: string;
  helpUrl: string;
  views: Set<string>;
  nodes: Map<string, string>;
}
interface AxeViolation {
  id: string;
  impact: string | null;
  help: string;
  helpUrl: string;
  nodes: { target: string; summary: string }[];
}
interface BehindText {
  index: number;
  name: string;
  colour: number[];
  large: boolean;
}
interface Message {
  id?: number;
  sessionId?: string;
  method?: string;
  params?: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: { message: string };
}

const problems: string[] = [];
const findings = new Map<string, Finding>();
let views = 0;
let measured = 0;

const chromePath = findChrome();
const profile = mkdtempSync(join(tmpdir(), 'hc-a11y-'));
const chrome = chromePath
  ? spawn(
      chromePath,
      [
        '--headless=new',
        '--remote-debugging-port=0',
        `--user-data-dir=${profile}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        '--disable-backgrounding-occluded-windows',
        // A CI machine runs Chrome without its sandbox; it opens only this
        // website, on this machine.
        ...(process.env['CI'] ? ['--no-sandbox'] : []),
        'about:blank',
      ],
      { stdio: 'ignore' },
    )
  : undefined;

try {
  if (!chrome) {
    throw new Error(
      'Chrome was not found: install it, or set CHROME_PATH to it',
    );
  }
  // Chrome says where it listens in its profile folder.
  const activePort = join(profile, 'DevToolsActivePort');
  for (let tries = 0; tries < 100 && !existsSync(activePort); tries++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const [debugPort, browserPath] = readFileSync(activePort, 'utf8').split('\n');
  const socket = new WebSocket(`ws://127.0.0.1:${debugPort}${browserPath}`);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve);
    socket.addEventListener('error', reject);
  });

  let lastId = 0;
  const replies = new Map<number, (message: Message) => void>();
  const listeners = new Set<(message: Message) => void>();
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data)) as Message;
    if (message.id !== undefined) {
      replies.get(message.id)?.(message);
      replies.delete(message.id);
    } else {
      listeners.forEach((listener) => listener(message));
    }
  });
  const send = (
    method: string,
    params: Record<string, unknown> = {},
    sessionId?: string,
  ): Promise<Record<string, unknown>> =>
    new Promise((resolve, reject) => {
      const id = ++lastId;
      replies.set(id, (message) =>
        message.error
          ? reject(new Error(`${method}: ${message.error.message}`))
          : resolve(message.result ?? {}),
      );
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });

  const axe = readFileSync(
    createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
    'utf8',
  );

  // One tab for each look, side by side.
  async function checkLook(
    look: (typeof LOOKS)[number],
    paths: readonly string[],
  ): Promise<void> {
    const { targetId } = await send('Target.createTarget', {
      url: 'about:blank',
      newWindow: true,
    });
    const { sessionId } = (await send('Target.attachToTarget', {
      targetId,
      flatten: true,
    })) as { sessionId: string };
    const page = (method: string, params: Record<string, unknown> = {}) =>
      send(method, params, sessionId);
    const run = async <T>(expression: string): Promise<T> => {
      const { result, exceptionDetails } = (await page('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
      })) as {
        result?: { value?: T };
        exceptionDetails?: { exception?: { description?: string } };
      };
      if (exceptionDetails) {
        throw new Error(exceptionDetails.exception?.description ?? 'failed');
      }
      return result?.value as T;
    };

    // What each page throws, or the browser refuses.
    let showing = '';
    listeners.add(({ method, params, sessionId: from }) => {
      if (from !== sessionId || !params) {
        return;
      }
      if (method === 'Runtime.exceptionThrown') {
        const details = params['exceptionDetails'] as {
          text: string;
          exception?: { description?: string };
        };
        const what = details.exception?.description ?? details.text;
        problems.push(`${showing}: threw ${what.split('\n')[0]}`);
      }
      if (method === 'Log.entryAdded') {
        const entry = params['entry'] as { level: string; source: string };
        const text = (params['entry'] as { text: string }).text;
        if (entry.level === 'error' && entry.source !== 'network') {
          problems.push(`${showing}: ${entry.source} error: ${text}`);
        }
      }
    });
    await page('Page.enable');
    await page('Runtime.enable');
    await page('Log.enable');

    const loaded = (): Promise<void> =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          listeners.delete(listener);
          reject(new Error('did not load in 20 seconds'));
        }, 20_000);
        const listener = ({ method, sessionId: from }: Message) => {
          if (method === 'Page.loadEventFired' && from === sessionId) {
            clearTimeout(timer);
            listeners.delete(listener);
            resolve();
          }
        };
        listeners.add(listener);
      });

    async function checkPage(path: string, look: string): Promise<void> {
      showing = `${path} (${look})`;
      const loading = loaded();
      // Failed to navigate, the wait for the load fails later: not unheard.
      loading.catch(() => undefined);
      await page('Page.navigate', { url: `${base}${path}` });
      await loading;
      // Ready: the fonts in, the page hydrated, and every part that rises
      // into view arrived, by scrolling through it once.
      const landed = await run<string>(`(async () => {
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      await document.fonts.ready;
      for (let i = 0; i < 100 && !window.__reactRouterRouteModules; i++) await wait(50);
      await wait(200);
      for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight * 0.8) {
        scrollTo(0, y);
        await wait(50);
      }
      scrollTo(0, 0);
      await wait(50);
      const moving = () => document.getAnimations().some((animation) =>
        animation.playState === 'running' && animation.effect?.getTiming().iterations !== Infinity);
      for (let i = 0; i < 60 && moving(); i++) await wait(50);
      return location.pathname + location.search;
    })()`);
      if (landed !== path) {
        problems.push(`${showing}: landed on ${landed}`);
        return;
      }
      await run(axe);
      // What axe finds, and the text whose contrast it could not measure.
      const { violations, unmeasured } = await run<{
        violations: AxeViolation[];
        unmeasured: string[];
      }>(`axe.run(document, {
      runOnly: { type: 'tag', values: ${JSON.stringify(RULES)} },
      resultTypes: ['violations', 'incomplete'],
    }).then((results) => ({
      violations: results.violations.map((rule) => ({
        id: rule.id,
        impact: rule.impact,
        help: rule.help,
        helpUrl: rule.helpUrl,
        nodes: rule.nodes.map((node) => ({
          target: node.target.join(' '),
          summary: node.failureSummary.replace(/\\s+/g, ' '),
        })),
      })),
      unmeasured: results.incomplete
        .filter((rule) => rule.id === 'color-contrast')
        .flatMap((rule) => rule.nodes.map((node) => String(node.target[0]))),
    }))`);
      views++;
      await checkBehindText(unmeasured);
      for (const rule of violations) {
        const finding = findings.get(rule.id) ?? {
          impact: rule.impact ?? 'unknown',
          help: rule.help,
          helpUrl: rule.helpUrl,
          views: new Set<string>(),
          nodes: new Map<string, string>(),
        };
        finding.views.add(showing);
        for (const node of rule.nodes) {
          finding.nodes.set(node.target, node.summary);
        }
        findings.set(rule.id, finding);
      }
    }

    // Text axe cannot measure, because it sits on a picture (the home page's
    // hero) or on the glass of the bar at the top, is measured from the
    // pixels behind it: the text hidden, its lines photographed, and its
    // colour set against every pixel there; the worst must still reach 4.5:1,
    // or 3:1 for large text. Gradient text (the hero style) is the design
    // system's to check.
    async function checkBehindText(selectors: string[]): Promise<void> {
      const texts = await run<BehindText[]>(`(() => {
      const texts = [];
      for (const [index, selector] of ${JSON.stringify(selectors)}.entries()) {
        const element = document.querySelector(selector);
        const style = element && getComputedStyle(element);
        const [r, g, b, a = 1] = style?.color.match(/[\\d.]+/g)?.map(Number) ?? [0, 0, 0, 0];
        if (!element || a === 0) continue;
        const size = parseFloat(style.fontSize);
        element.dataset.behind = String(index);
        texts.push({
          index,
          name: element.textContent.trim().replace(/\\s+/g, ' ').slice(0, 40),
          colour: [r, g, b, a],
          large: size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700),
        });
      }
      for (const element of document.querySelectorAll('[data-behind], [data-behind] *')) {
        element.style.setProperty('color', 'transparent', 'important');
        element.style.setProperty('text-shadow', 'none', 'important');
      }
      return texts;
    })()`);
      for (const text of texts) {
        // In view, and where its own lines are, not its children's.
        const box = await run<{
          x: number;
          y: number;
          width: number;
          height: number;
        } | null>(`(async () => {
        const element = document.querySelector('[data-behind="${text.index}"]');
        const was = scrollY;
        element.scrollIntoView({ block: 'center', behavior: 'instant' });
        if (scrollY !== was) await new Promise((resolve) => setTimeout(resolve, 100));
        const rects = [...element.childNodes]
          .filter((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim())
          .flatMap((node) => {
            const range = document.createRange();
            range.selectNodeContents(node);
            return [...range.getClientRects()];
          })
          .filter((rect) => rect.width > 0 && rect.height > 0);
        if (rects.length === 0) return null;
        const left = Math.min(...rects.map((rect) => rect.left));
        const top = Math.min(...rects.map((rect) => rect.top));
        return {
          x: left + scrollX,
          y: top + scrollY,
          width: Math.max(...rects.map((rect) => rect.right)) - left,
          height: Math.max(...rects.map((rect) => rect.bottom)) - top,
        };
      })()`);
        if (!box) {
          continue;
        }
        const { data } = (await page('Page.captureScreenshot', {
          format: 'png',
          clip: { ...box, scale: 1 },
        })) as { data: string };
        const worst = await run<number>(`(async () => {
        const bytes = Uint8Array.from(atob('${data}'), (c) => c.charCodeAt(0));
        const picture = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const canvas = new OffscreenCanvas(picture.width, picture.height);
        const context = canvas.getContext('2d');
        context.drawImage(picture, 0, 0);
        const pixels = context.getImageData(0, 0, picture.width, picture.height).data;
        const linear = [...Array(256).keys()].map((c) => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
        const light = (r, g, b) => 0.2126 * linear[Math.round(r)] + 0.7152 * linear[Math.round(g)] + 0.0722 * linear[Math.round(b)];
        const [r, g, b, a] = ${JSON.stringify(text.colour)};
        let worst = Infinity;
        for (let i = 0; i < pixels.length; i += 4) {
          const behind = light(pixels[i], pixels[i + 1], pixels[i + 2]);
          const shown = light(a * r + (1 - a) * pixels[i], a * g + (1 - a) * pixels[i + 1], a * b + (1 - a) * pixels[i + 2]);
          worst = Math.min(worst, (Math.max(behind, shown) + 0.05) / (Math.min(behind, shown) + 0.05));
        }
        return worst;
      })()`);
        measured++;
        const needed = text.large ? 3 : 4.5;
        if (worst < needed) {
          const finding = findings.get('contrast-behind-text') ?? {
            impact: 'serious',
            help: 'Text on a picture or on glass must reach 4.5:1, or 3:1 when large, against every pixel behind it',
            helpUrl:
              'https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum',
            views: new Set<string>(),
            nodes: new Map<string, string>(),
          };
          finding.views.add(showing);
          finding.nodes.set(
            `"${text.name}"`,
            `${worst.toFixed(2)}:1 at worst, needs ${needed}:1`,
          );
          findings.set('contrast-behind-text', finding);
        }
      }
    }

    await page('Emulation.setDeviceMetricsOverride', {
      width: look.phone ? 390 : 1280,
      height: look.phone ? 844 : 900,
      deviceScaleFactor: look.phone ? 3 : 1,
      mobile: look.phone,
    });
    await page('Emulation.setTouchEmulationEnabled', {
      enabled: look.phone,
    });
    await page('Emulation.setEmulatedMedia', {
      features: [
        { name: 'prefers-color-scheme', value: look.dark ? 'dark' : 'light' },
        { name: 'prefers-reduced-motion', value: 'reduce' },
      ],
    });
    for (const path of paths) {
      await checkPage(path, look.name);
    }
    await send('Target.closeTarget', { targetId });
  }

  await Promise.all(LOOKS.map((look) => checkLook(look, SIGNED_OUT)));
  // Signed in, through the website's own form, as a browser would.
  const signedIn = await fetch(`${base}/sign-in`, {
    method: 'POST',
    redirect: 'manual',
    headers: { origin: base },
    body: new URLSearchParams({
      email: 'asha@example.com',
      password: 'a long password',
    }),
  });
  const cookie = /^herbal_session=([^;]+)/.exec(
    signedIn.headers.get('set-cookie') ?? '',
  );
  if (!cookie?.[1]) {
    throw new Error(`signing in failed (${signedIn.status})`);
  }
  await send('Storage.setCookies', {
    cookies: [
      {
        name: 'herbal_session',
        value: cookie[1],
        url: base,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ],
  });
  await Promise.all(LOOKS.map((look) => checkLook(look, SIGNED_IN)));
  socket.close();
} catch (error) {
  problems.push(error instanceof Error ? error.message : String(error));
} finally {
  // Chrome closed before its profile goes: Windows keeps an open file.
  if (chrome && chrome.exitCode === null) {
    const closed = new Promise((resolve) => chrome.once('exit', resolve));
    chrome.kill();
    await Promise.race([
      closed,
      new Promise((resolve) => setTimeout(resolve, 5000)),
    ]);
  }
  server.close();
  api.close();
  try {
    rmSync(profile, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 200,
    });
  } catch {
    // A folder left in the temporary folder harms nothing.
  }
}

const pages = SIGNED_OUT.length + SIGNED_IN.length;
for (const [id, finding] of findings) {
  const shown = [...finding.views];
  const nodes = [...finding.nodes].slice(0, 5);
  problems.push(
    [
      `${id} (${finding.impact}): ${finding.help}, ${finding.helpUrl}`,
      `  on ${shown.slice(0, 6).join(', ')}${shown.length > 6 ? ` and ${shown.length - 6} more` : ''}`,
      ...nodes.map(([target, summary]) => `  ${target}: ${summary}`),
    ].join('\n'),
  );
}
if (problems.length > 0) {
  process.stderr.write(
    `Accessibility check failed:\n${problems.join('\n')}\n` +
      (logged.length > 0
        ? `The website logged:\n${logged.map((args) => args.join(' ')).join('\n')}\n`
        : ''),
  );
  process.exitCode = 1;
} else {
  process.stdout.write(
    `Accessibility checked: ${pages} pages, each as a phone and a desktop, light and dark (${views} views), with nothing found. Text on pictures or glass, measured from the pixels behind it: ${measured}.\n`,
  );
}

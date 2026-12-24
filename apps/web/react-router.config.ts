import type { Config } from '@react-router/dev/config';

// The customer website (ADR 0039): every page is first made on the server,
// so a shared link and a search engine see the real page, then the browser
// takes over.
export default {
  appDirectory: 'app',
  buildDirectory: 'build',
  ssr: true,
  // Every page knows all of the website's pages from the start (a few kB),
  // never asking the server for them as links come into view. While the
  // network fails (part 21), a link it couldn't ask about would match no
  // page, and the whole document would be drawn anew in the browser, which
  // Trusted Types refuses (ADR 0039).
  routeDiscovery: { mode: 'initial' },
} satisfies Config;

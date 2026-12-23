import { SHOP_CANVAS } from '@herbal/design';
import { SHOP_FONT_FILES } from '@herbal/design/shop-fonts';
import { useContext } from 'react';
import type { ReactNode } from 'react';
import { Links, Meta, Outlet, Scripts, ScrollRestoration } from 'react-router';
import themeStep from 'virtual:herbal-theme-init';
import type { Route } from './+types/root';
import styles from './app.css?url';
import { cartPacks } from './cart.server.ts';
import { NonceContext } from './nonce.ts';
import { unreadCount } from './notifications.server.ts';
import { sessionMiddleware, sessionOf } from './session.server.ts';
import { SiteFrame } from './components/SiteFrame.tsx';
import { ErrorPage } from './components/StatusPages.tsx';
import { text } from './text/en.ts';
import { DEVICE_THEME } from './theme.ts';

// Before every page and data request: the customer's sign-in (ADR 0041).
export const middleware: Route.MiddlewareFunction[] = [sessionMiddleware];

// What every page needs to know, for the menu: whether a customer is
// signed in, how many packs their cart holds (part 14C) and how many of
// their notifications are new (part 18B), and when the page was made
// (part 21). Nothing else of the session ever reaches the browser.
export async function loader({ request, context }: Route.LoaderArgs) {
  const [packs, unread] = await Promise.all([
    cartPacks(request, context),
    unreadCount(request, context),
  ]);
  return {
    signedIn: sessionOf(context).current !== null,
    cartPacks: packs,
    unread,
    // A page that comes to life long after this is a copy the service
    // worker kept (OfflineNotes).
    madeAt: Date.now(),
  };
}

export const links: Route.LinksFunction = () => [
  { rel: 'stylesheet', href: styles },
  // The shop's own fonts (never Google's), fetched alongside the
  // stylesheet instead of after it. A font is always fetched in CORS mode,
  // even from the shop itself, so the preload says so too, or the browser
  // would fetch each file twice.
  ...SHOP_FONT_FILES.map((href) => ({
    rel: 'preload',
    href,
    as: 'font',
    type: 'font/woff2',
    crossOrigin: 'anonymous' as const,
  })),
  // What a browser needs to install the shop as an app (part 21), and the
  // icons a tab, the installed app and an iPhone's Home Screen show.
  { rel: 'manifest', href: '/manifest.webmanifest' },
  { rel: 'icon', href: '/favicon.ico', sizes: '16x16 32x32 48x48' },
  { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
];

// Every page's document. The theme's first step runs before anything is
// drawn and may set data-theme on <html>, which React is told to expect.
export function Layout({ children }: { children: ReactNode }) {
  const nonce = useContext(NonceContext);
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light dark" />
        {/* The browser's bar in the page's colour, as the device is set;
            theme.ts follows the switch once the page comes to life. */}
        <meta
          name="theme-color"
          media={DEVICE_THEME.light}
          content={SHOP_CANVAS.light}
          data-for="light"
        />
        <meta
          name="theme-color"
          media={DEVICE_THEME.dark}
          content={SHOP_CANVAS.dark}
          data-for="dark"
        />
        {/* Added to an iPhone's Home Screen, the shop opens on its own,
            under its name. The manifest tells every other browser. */}
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content={text.shop.name} />
        {/* The theme's first step, inline under the page's nonce: it runs
            before the page is drawn, with no file to fetch first. The
            browser runs it once, as it reads the page; React leaves it be,
            and the browser hides the nonce from it afterwards. */}
        <script nonce={nonce} data-theme-step="" suppressHydrationWarning>
          {themeStep}
        </script>
        <Meta />
        <Links />
      </head>
      <body className="flex min-h-dvh flex-col">
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return (
    <SiteFrame>
      <Outlet />
    </SiteFrame>
  );
}

// Only when the frame itself could not be made. A page that could not be
// made shows inside the frame instead (routes/pages.tsx).
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return (
    <SiteFrame>
      <ErrorPage error={error} />
    </SiteFrame>
  );
}

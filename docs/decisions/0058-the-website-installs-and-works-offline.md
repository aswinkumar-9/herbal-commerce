# 0058. The website installs as an app, works offline, and is checked for accessibility

- Status: Accepted and implemented (part 21)
- Date: 2026-12-23

## Context

The requirements ask for an installable web app, offline where it makes sense, with accessibility kept to WCAG 2.2 AA (`docs/requirements.md`). Until now the website could not be installed, a lost connection showed the browser's own error, and accessibility was checked only by the unit tests and by eye. The shop also needed its name: the owner chose **Herbal Dot**, with the tagline "Habit to herbal", and an app icon.

The owner's choices, on 2026-12-23:
- **"Herbal Dot" everywhere a customer or a member of staff reads the name:** the website, the console, the emails, the reports, the PDFs and the authenticator apps. The code, the repository, the README's title and `.gitleaks.toml` keep "Herbal Commerce";
- **the icons come from the owner's app icon** (`C:\dev\Application_icons`), only resized and placed, never changed;
- **offline: the pages visited while signed out, and an offline page.** Prices may have changed, so a page kept for offline use says so. Nothing personal is kept, and the cart, checkout and account always need the internet;
- **the security policy may change, only for the website's own worker;**
- **accessibility: axe-core, kept as a check**, a dev dependency at least 3 days old.

## Decision

### The name and the icons

- **The name:** every text a person reads says Herbal Dot. Internal names stay the same: packages, containers, cookies (`herbal_session`), the database and the repository.
- **`apps/web/scripts/make-icons.mjs`**, run by hand when the icon changes, uses sharp from the API's packages, so the website gains no dependency. From the owner's file it writes:
  - `favicon.ico` (16, 32 and 48 pixels), and `icon-192.png` and `icon-512.png`, as drawn, with see-through corners;
  - `icon-maskable-192.png`, `icon-maskable-512.png` and `apple-touch-icon.png` (180 pixels): the icon at 80% on a full square of its own green, rgb(34, 119, 67), with no see-through pixels, because Android cuts icons to its own shape and an iPhone can't show see-through corners.
- **The console** gets the same favicon. `favicon.svg` is gone from both, and the server's health check asks for `/favicon.ico`.

### Installing

- **`public/manifest.webmanifest`**, a static file: `id`, `start_url` and `scope` are `/`, `display` is `standalone`, and its colours are the design system's light canvas (`SHOP_CANVAS`, a new export of `@herbal/design`). A test keeps its name, words and colours equal to the website's texts and the design system's.
- **The browser bar's colour** follows the page: two `theme-color` tags, light and dark, whose `media` the theme switch moves along with the page's look.
- **iPhone and iPad:** `apple-mobile-web-app-capable`, `apple-mobile-web-app-title` and the apple touch icon.
- **"Install the app" in the footer:** on Android and desktops, the browser's own prompt (`beforeinstallprompt`); on an iPhone or iPad, the Share and "Add to Home Screen" steps. It is hidden once the website runs as an app, and drawn only in the browser, so the server's page and the browser's always match.

### Offline: the service worker

- **Built with the website:** `scripts/worker-plugin.ts` builds `app/worker/sw.ts` in its own small Vite build and writes it as `build/client/sw.js`, about 2.5 kB. Its version is a hash of the client bundle's file names, so a new build is a new worker. It runs only in the built website: in development, the page removes any worker a build left behind.
- **What it keeps.** The server marks a page as storable with `X-Herbal-Offline: keep` only for:
  - a GET answered 200, with no error;
  - one of the public pages (home, shop, category, product and policy);
  - a visitor who is signed out.
- **How it answers:**
  - **pages:** the network first, keeping a marked page, at most 50, with the offline page never dropped;
  - **without a network:** the kept copy, marked `Server-Timing: herbal-kept`; otherwise a redirect to `/offline?from=<the page>`. Its "Try again" link goes back to the page wanted, only if that is an address on the shop itself;
  - **a page's data (`.data`) that can't be fetched:** a `204` with `X-Remix-Redirect` and `X-Remix-Reload-Document`, so React Router loads the page whole and the worker can answer it. Without this, a failed fetch became an error at the root, which redraws the whole document, and Trusted Types refuses that, leaving the page broken;
  - **the website's files (`/assets/…`):** from the cache first, as their names change with their content.
- **Install and update:**
  - **installing** keeps `/offline`, every file it names, and the fonts its stylesheet names, fetched without cookies;
  - **activating** deletes the older caches;
  - a new worker takes over at once, and the page then offers "A new version of the shop is ready" with Refresh.
- **Pages reached inside the site** are kept too: the page tells the worker its address, and the worker fetches it again without cookies, at most once a minute for each page. Only a signed-out visitor's public pages are sent.
- **On a kept page,** a note says: "You're offline, so this is the page as it was on 23 December at 4:05 pm. Prices may have changed." It shows only when the worker answered with its kept copy, read from the `Server-Timing` mark, never from the device's clock.
- **React Router finds every route at the start** (`routeDiscovery: { mode: 'initial' }`), as asking `/__manifest` later fails offline.
- **A page that fails while the device is offline** shows the offline page inside the site, in place of "Something went wrong".

### The security policy

Only what the worker needs changes:
- **the website's policy** adds `worker-src 'self'`. `trusted-types 'none'` becomes `trusted-types herbal-worker`: one policy, made once, whose only rule accepts the address `/sw.js` and throws for anything else;
- **`/sw.js` has a policy of its own,** `default-src 'none'; connect-src 'self'`, as a worker's policy comes from its own response. It is sent with `Cache-Control: no-cache`, so the browser always asks whether there is a new one.

`pnpm web:build` refuses any other Trusted Types policy or loosening, and checks the worker's headers and the `keep` mark: present on the home page, a product and a policy page; absent on the offline page, sign-in and a missing product.

### Accessibility

- **`pnpm web:a11y`** (`scripts/check-a11y.ts`), after `pnpm web:build`, starts the built website with the same stand-in API as the build check (`scripts/stand-in-api.ts`, moved out of `check-build.ts`). It opens 31 pages in headless Chrome:
  - 15 signed out: home, the shop and a search, a category, a product, a policy page and an unpublished one, the account's forms and emailed links, the offline page, and "not found";
  - 16 signed in: the account and its forms, the cart, checkout, the orders, an order waiting for payment, one delivered and its return form, the help requests, and the notifications.
- **Each page in four looks:** a phone (390 × 844) and a desktop (1280 × 900), light and dark. The four looks run side by side, in about a minute. The check asks for less motion, scrolls through each page so every part that rises into view arrives, and waits for the animations to end.
- **axe-core 4.14.1** reads each page against WCAG 2.0, 2.1 and 2.2 at A and AA, and its best practices. Any error a page throws, or a security policy refusal, fails the check too.
- **Text axe can't measure,** because it sits on a picture (the home page's hero) or on the glass of the top bar, is measured from its pixels:
  - the text is hidden and its own lines are photographed;
  - its colour is set against every pixel behind it;
  - the worst pixel must still reach 4.5:1, or 3:1 for large text.
  Gradient text, the hero style, is checked by the design system's contrast tests.
- **It runs in CI after the website's build,** with Chrome as GitHub's Ubuntu machines have it, without Chrome's sandbox there.
- **The first run found nothing to fix** in 124 views, and the hero's text reached 4.74:1 at worst. Faults planted on purpose were caught: an image without alt text, and the hero without its scrim, measured at 1.0:1.

## The checks

- Website: 52 test files, including the manifest, the worker, its client, the offline notes and page, and the keep mark (`pnpm web:test`). Also typecheck, lint and formatting.
- `pnpm web:build`: the policy as described, the worker's headers and the keep mark.
- `pnpm web:a11y`: 31 pages in 4 looks, with nothing found.
- Headless Chrome against the production build, with the server stopped:
  - the home page and the shop opened from their kept copies, with the note;
  - the cart showed the offline page, with "Try again" pointing at `/cart`;
  - a link to a kept page opened it, with no page error.
  - A second Trusted Types policy, and `/sw.js` registered as a plain string, were both refused.
- Chrome found no manifest or installability errors.

## Consequences

- **The website can be installed** on Android, iPhones and desktops, and browsed offline as far as the visitor went while signed out.
- **A kept page can show old prices,** always under the note. Adding to the cart, checkout and payment always ask the API, which has the real price.
- **Limits:**
  - **iPhones:** Safari may not pass on the worker's `Server-Timing`, so the note may not show there;
  - **a first visit, before the worker is installed,** still breaks if the network fails mid-visit, as before;
  - **"Show more"** on a category page offline goes to the offline page.
- **Every change to the website's policy** must keep the one Trusted Types policy. The build check says so.
- **Each build makes a new worker,** which takes over on its own; open pages offer Refresh.
- **Accessibility is checked on every pull request,** but only for what a machine can see. Keyboard order, focus after a change, and the wording a screen reader speaks are still checked by hand in each part.
- **The check needs Google Chrome** on the laptop, or `CHROME_PATH`.
- **A new icon:** run `make-icons.mjs` with the new file and commit what it writes.

## Alternatives considered

- **Workbox or vite-plugin-pwa:** less code of our own, but more dependencies and generated code to trust under Trusted Types. Our own worker is about 300 lines, with about 450 of tests.
- **Keeping signed-in pages too:** orders and addresses would stay on a shared or lost phone. The requirements rule it out.
- **Pages from the cache first:** faster, but old prices without a network problem to explain them.
- **Allowing every Trusted Types policy (`trusted-types *`), or dropping the requirement:** simpler, but it would give up the protection for one file.
- **axe in the unit tests (jsdom):** no layout and no colours, so no contrast. Lighthouse, pa11y and Playwright are bigger dependencies, and Playwright downloads its own browsers; the check drives Chrome through its DevTools protocol, which Node 24 can reach with no package.
- **Leaving the text on pictures to a person:** a lighter photo from the owner would pass unnoticed. Measuring the pixels catches it.

// The browser takes over the page the server made (ADR 0039).
import { StrictMode, startTransition } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { HydratedRouter } from 'react-router/dom';
import { startWorker, stopWorkers } from './worker/worker-client.ts';

startTransition(() => {
  hydrateRoot(
    document,
    <StrictMode>
      <HydratedRouter />
    </StrictMode>,
  );
});

// The service worker (part 21): in the built website, once the page has
// loaded, so it never slows the first page.
if (import.meta.env.PROD) {
  if (document.readyState === 'complete') {
    startWorker();
  } else {
    addEventListener('load', startWorker, { once: true });
  }
} else {
  stopWorkers();
}

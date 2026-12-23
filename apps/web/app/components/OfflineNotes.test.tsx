import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRoutesStub } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as workerClient from '../worker/worker-client.ts';
import { OfflineNotes } from './OfflineNotes.tsx';

// 4:05 pm in India on 23 December 2026.
const MADE_AT = Date.UTC(2026, 11, 23, 10, 35);
const KEPT_NOTE =
  'You’re offline, so this is the page as it was on 23 December at 4:05 pm. Prices may have changed.';

// The page as the worker answered it: kept, or from the network.
function openedAs(kept: boolean) {
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
    { serverTiming: kept ? [{ name: 'herbal-kept' }] : [] },
  ] as never);
}

function renderAt(
  url: string,
  { signedIn = false, page = 'routes/home' } = {},
) {
  const Stub = createRoutesStub([
    {
      id: 'root',
      path: '/',
      loader: () => ({ signedIn, madeAt: MADE_AT }),
      Component: OfflineNotes,
      children: [
        page === 'routes/home'
          ? { id: page, index: true, Component: () => null }
          : { id: page, path: '*', Component: () => null },
      ],
    },
  ]);
  return render(<Stub initialEntries={[url]} />);
}

function workerOnThePage() {
  const postMessage = vi.fn();
  Object.defineProperty(navigator, 'serviceWorker', {
    value: {
      controller: {},
      ready: Promise.resolve({ active: { postMessage } }),
      addEventListener: vi.fn(),
      register: vi.fn(async () => ({})),
    },
    configurable: true,
  });
  return postMessage;
}

afterEach(() => {
  Reflect.deleteProperty(navigator, 'serviceWorker');
  workerClient.forgetUpdate();
});

describe('a page the service worker kept', () => {
  it('says the customer is offline and the prices may have changed, with when it was kept, until hidden', async () => {
    openedAs(true);
    renderAt('/');
    expect(await screen.findByText(KEPT_NOTE)).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Hide this note' }),
    );
    expect(screen.queryByText(KEPT_NOTE)).toBeNull();
  });

  it('says nothing on a page from the network, nor on the offline page', async () => {
    openedAs(false);
    const fresh = renderAt('/');
    await screen.findByRole('status');
    expect(screen.queryByText(/You’re offline/)).toBeNull();
    fresh.unmount();

    openedAs(true);
    renderAt('/offline', { page: 'routes/offline' });
    await screen.findByRole('status');
    expect(screen.queryByText(/You’re offline/)).toBeNull();
  });
});

describe('keeping pages for offline use', () => {
  it('passes each page a signed-out visitor may keep to the worker', async () => {
    openedAs(false);
    const postMessage = workerOnThePage();
    renderAt('/');
    await vi.waitFor(() =>
      expect(postMessage).toHaveBeenCalledWith({ keep: '/' }),
    );
  });

  it('passes nothing for a signed-in customer, or a page that is never kept', async () => {
    openedAs(false);
    const postMessage = workerOnThePage();
    const signedIn = renderAt('/', { signedIn: true });
    await screen.findByRole('status');
    signedIn.unmount();
    renderAt('/cart', { page: 'routes/cart' });
    await screen.findByRole('status');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(postMessage).not.toHaveBeenCalled();
  });
});

describe('a new version of the website', () => {
  it('says it is ready, and loads the page afresh when asked', async () => {
    openedAs(false);
    workerOnThePage();
    const refresh = vi
      .spyOn(workerClient, 'refreshPage')
      .mockImplementation(() => undefined);
    let tookOver: (() => void) | undefined;
    vi.mocked(navigator.serviceWorker.addEventListener).mockImplementation(
      (_type, listener) => {
        tookOver = listener as () => void;
      },
    );
    workerClient.startWorker();
    renderAt('/');
    await screen.findByRole('status');
    expect(
      screen.queryByText('A new version of the shop is ready.'),
    ).toBeNull();
    act(() => tookOver?.());
    expect(
      screen.getByText('A new version of the shop is ready.'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(refresh).toHaveBeenCalledOnce();
  });
});

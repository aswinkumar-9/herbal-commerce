import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pageToTryAgain } from '../offline.ts';
import { renderPage } from '../test/render.tsx';
import Pages, { ErrorBoundary } from './pages.tsx';
import Offline from './offline.tsx';

afterEach(() => {
  history.replaceState(null, '', '/');
});

describe('the offline page', () => {
  it('says the page needs the internet, and tries again with the page the customer wanted', async () => {
    // The service worker sends the browser here with the page it wanted.
    history.replaceState(null, '', '/offline?from=%2Fcart%3Fstep%3D2');
    renderPage({ path: '/offline', Component: Offline });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'You’re offline' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'This page needs the internet. Pages you have opened before may still open, but the cart, checkout and your account always need it.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute(
      'href',
      '/cart?step=2',
    );
    expect(document.title).toBe('You’re offline · Herbal Dot');
    expect(
      document.querySelector('meta[name="robots"]')?.getAttribute('content'),
    ).toBe('noindex');
  });

  it('tries the home page again for an address that isn’t the shop’s own', () => {
    for (const from of [
      null,
      '',
      'cart',
      '//evil.example/',
      'https://evil.example/',
      '/\\evil.example',
    ]) {
      expect(pageToTryAgain(from)).toBe('/');
    }
    expect(pageToTryAgain('/products/tulsi-drops')).toBe(
      '/products/tulsi-drops',
    );
  });
});

describe('a page the browser couldn’t fetch', () => {
  const unreachable = () => {
    throw new TypeError('Failed to fetch');
  };

  it('is the offline page when the device is offline, trying that page again', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    renderPage({
      path: '/products/:slug',
      url: '/products/tulsi-drops?pack=2',
      Component: Pages,
      loader: unreachable,
      ErrorBoundary,
    });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'You’re offline' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute(
      'href',
      '/products/tulsi-drops?pack=2',
    );
  });

  it('is still "something went wrong" while the device is online', async () => {
    renderPage({
      path: '/shop',
      Component: Pages,
      loader: unreachable,
      ErrorBoundary,
    });
    expect(
      await screen.findByRole('heading', { level: 1 }),
    ).not.toHaveTextContent('You’re offline');
  });
});

import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mediaMatches } from '../test/setup.ts';
import { InstallApp } from './InstallApp.tsx';

const AN_IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
// An iPad says it is a Mac; only its touch screen tells them apart.
const A_MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15';

// The browser's offer to install the shop, as Chrome makes it.
function anOffer() {
  const event = new Event('beforeinstallprompt', { cancelable: true });
  const prompt = vi.fn(async () => ({ outcome: 'accepted' }));
  return { event: Object.assign(event, { prompt }), prompt };
}

function onADevice(agent: string, touchPoints: number) {
  Object.defineProperty(navigator, 'userAgent', {
    value: agent,
    configurable: true,
  });
  Object.defineProperty(navigator, 'maxTouchPoints', {
    value: touchPoints,
    configurable: true,
  });
}

afterEach(() => {
  // Back to jsdom's own.
  Reflect.deleteProperty(navigator, 'userAgent');
  Reflect.deleteProperty(navigator, 'maxTouchPoints');
});

const theButton = () =>
  screen.queryByRole('button', { name: 'Install the app' });

describe('installing the shop as an app', () => {
  it('is never drawn by the server, and shows nothing until the browser offers it', () => {
    expect(renderToString(<InstallApp />)).toBe('');
    render(<InstallApp />);
    expect(theButton()).toBeNull();
  });

  it('asks the browser to install it when the customer chooses to, once for each offer', async () => {
    render(<InstallApp />);
    const { event, prompt } = anOffer();
    act(() => {
      dispatchEvent(event);
    });
    // The browser's own banner is not shown as well.
    expect(event.defaultPrevented).toBe(true);
    await userEvent.click(theButton()!);
    expect(prompt).toHaveBeenCalledOnce();
    expect(theButton()).toBeNull();
  });

  it('goes once the app is installed', () => {
    render(<InstallApp />);
    act(() => {
      dispatchEvent(anOffer().event);
    });
    expect(theButton()).toBeInTheDocument();
    act(() => {
      dispatchEvent(new Event('appinstalled'));
    });
    expect(theButton()).toBeNull();
  });

  it('offers nothing inside the installed app', () => {
    mediaMatches.set('(display-mode: standalone)', true);
    render(<InstallApp />);
    act(() => {
      dispatchEvent(anOffer().event);
    });
    expect(theButton()).toBeNull();
  });

  it.each([
    ['an iPhone', AN_IPHONE, 0],
    ['an iPad', A_MAC, 5],
  ])(
    'on %s, shows the steps in the browser’s Share menu when asked',
    async (_, agent, touchPoints) => {
      onADevice(agent, touchPoints);
      render(<InstallApp />);
      const button = await screen.findByRole('button', {
        name: 'Install the app',
      });
      expect(button).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByRole('list')).toBeNull();
      await userEvent.click(button);
      expect(button).toHaveAttribute('aria-expanded', 'true');
      const steps = screen.getByRole('list');
      expect(button).toHaveAttribute('aria-controls', steps.id);
      expect(
        screen.getAllByRole('listitem').map((step) => step.textContent),
      ).toEqual([
        'Open your browser’s Share menu.',
        'Choose Add to Home Screen, then Add.',
      ]);
      await userEvent.click(button);
      expect(screen.queryByRole('list')).toBeNull();
    },
  );

  it('on an iPhone already on the Home Screen, offers nothing', () => {
    onADevice(AN_IPHONE, 5);
    Object.defineProperty(navigator, 'standalone', {
      value: true,
      configurable: true,
    });
    try {
      render(<InstallApp />);
      expect(theButton()).toBeNull();
    } finally {
      Reflect.deleteProperty(navigator, 'standalone');
    }
  });

  it('on a Mac, waits for the browser’s offer like any other computer', () => {
    onADevice(A_MAC, 0);
    render(<InstallApp />);
    expect(theButton()).toBeNull();
  });
});

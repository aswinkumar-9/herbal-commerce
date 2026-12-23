import { DownloadSimple, Export, PlusSquare } from '@phosphor-icons/react';
import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import { text } from '../text/en.ts';
import { OUTLINE_PILL } from './pills.ts';

// What Chrome, Edge and Samsung Internet hand a page they can install as an
// app. It is not in TypeScript's list of the browser's events yet.
interface InstallOffer extends Event {
  prompt(): Promise<unknown>;
}

// Opened from the Home Screen, or as an installed app: it is installed.
function installed(): boolean {
  return (
    matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

// An iPhone or iPad, where every browser adds a page to the Home Screen from
// its Share menu. An iPad says it is a Mac, but a Mac has no touch screen.
function anIphoneOrIpad(): boolean {
  const agent = navigator.userAgent;
  return (
    /\b(iPhone|iPad|iPod)\b/.test(agent) ||
    (agent.includes('Macintosh') && navigator.maxTouchPoints > 1)
  );
}

// Where nothing that decides it changes while the page is open.
const unchanging = () => () => undefined;
const addedFromShareMenu = () => !installed() && anIphoneOrIpad();
const notOnTheServer = () => false;

// "Install the app", at the foot of every page (part 21): only where the
// browser can install the shop, and never once it is installed. Only the
// browser knows that, so the server never draws it and nothing differs as
// the page comes to life.
export function InstallApp() {
  const [offer, setOffer] = useState<InstallOffer | null>(null);
  const fromShareMenu = useSyncExternalStore(
    unchanging,
    addedFromShareMenu,
    notOnTheServer,
  );
  const [stepsShown, setStepsShown] = useState(false);
  const stepsId = useId();

  useEffect(() => {
    if (installed() || anIphoneOrIpad()) {
      return;
    }
    const offered = (event: Event) => {
      // The browser would show its own banner too: this button is the one.
      event.preventDefault();
      setOffer(event as InstallOffer);
    };
    const done = () => setOffer(null);
    addEventListener('beforeinstallprompt', offered);
    addEventListener('appinstalled', done);
    return () => {
      removeEventListener('beforeinstallprompt', offered);
      removeEventListener('appinstalled', done);
    };
  }, []);

  const label = (
    <>
      <DownloadSimple aria-hidden="true" className="size-5" />
      {text.install.button}
    </>
  );
  if (offer) {
    return (
      <button
        type="button"
        className={`${OUTLINE_PILL} self-start`}
        onClick={() => {
          // An offer asks once. If the customer says no, the browser may
          // offer again on a later visit.
          setOffer(null);
          offer.prompt().catch(() => undefined);
        }}
      >
        {label}
      </button>
    );
  }
  if (!fromShareMenu) {
    return null;
  }
  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        aria-expanded={stepsShown}
        aria-controls={stepsId}
        className={`${OUTLINE_PILL} self-start`}
        onClick={() => setStepsShown((shown) => !shown)}
      >
        {label}
      </button>
      <ol
        id={stepsId}
        hidden={!stepsShown}
        className="body-6 flex list-decimal flex-col gap-2 ps-5 text-ink-muted"
      >
        <li>
          <span className="inline-flex items-center gap-2">
            {text.install.share}
            <Export aria-hidden="true" className="size-5 text-ink" />
          </span>
        </li>
        <li>
          <span className="inline-flex items-center gap-2">
            {text.install.add}
            <PlusSquare aria-hidden="true" className="size-5 text-ink" />
          </span>
        </li>
      </ol>
    </div>
  );
}

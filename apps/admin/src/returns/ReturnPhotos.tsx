import { ImageOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../components/Button';
import { Dialog } from '../components/Dialog';
import type { OrderReturn, PhotoSize } from './returns-api';
import { useReturnPhoto } from './returns-queries';

// The photos the customer sent with a return (ADR 0050), for staff only.
// They are private, read with the staff member's own token, so each is
// drawn on a canvas: the console's security policy shows images only from
// itself and the shop's public media, and stays as it is (ADR 0031).

type Photo = OrderReturn['photos'][number];

// The small copy is at most 400 pixels on its longest side.
const SMALL = 400;

function sizeOf(photo: Photo, size: PhotoSize) {
  const scale =
    size === 'small'
      ? Math.min(1, SMALL / Math.max(photo.width, photo.height))
      : 1;
  return {
    width: Math.max(1, Math.round(photo.width * scale)),
    height: Math.max(1, Math.round(photo.height * scale)),
  };
}

// One photo, drawn once it is read. Without a label it is only a picture
// inside something that names it, such as a button.
function Drawn({
  file,
  photo,
  size,
  label,
  className,
}: {
  file: Blob;
  photo: Photo;
  size: PhotoSize;
  label: string | undefined;
  className: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    createImageBitmap(file).then(
      (bitmap) => {
        const box = canvas.current;
        if (live && box) {
          box.width = bitmap.width;
          box.height = bitmap.height;
          box.getContext('2d')?.drawImage(bitmap, 0, 0);
        }
        bitmap.close();
      },
      () => {
        if (live) {
          setFailed(true);
        }
      },
    );
    return () => {
      live = false;
    };
  }, [file]);
  if (failed) {
    return <Unreadable place={photo.place} className={className} />;
  }
  const { width, height } = sizeOf(photo, size);
  return label ? (
    <canvas
      ref={canvas}
      width={width}
      height={height}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a private photo can't be an <img> (ADR 0031)
      role="img"
      aria-label={label}
      className={className}
    />
  ) : (
    <canvas
      ref={canvas}
      width={width}
      height={height}
      aria-hidden="true"
      className={className}
    />
  );
}

function Unreadable({
  place,
  className,
}: {
  place: number;
  className: string;
}) {
  return (
    <span
      className={`grid place-items-center bg-surface-muted text-ink-muted ${className}`}
    >
      <ImageOff aria-hidden="true" className="size-6" />
      <span className="sr-only">Photo {place} could not be shown</span>
    </span>
  );
}

function PhotoOf({
  value,
  photo,
  size,
  label,
  className,
}: {
  value: OrderReturn;
  photo: Photo;
  size: PhotoSize;
  label: string | undefined;
  className: string;
}) {
  const file = useReturnPhoto(value.id, photo.place, size);
  if (file.isPending) {
    return (
      <span
        className={`block bg-surface-muted motion-safe:animate-pulse ${className}`}
      >
        <span className="sr-only">Loading photo {photo.place}…</span>
      </span>
    );
  }
  if (file.isError) {
    return <Unreadable place={photo.place} className={className} />;
  }
  return (
    <Drawn
      file={file.data}
      photo={photo}
      size={size}
      label={label}
      className={className}
    />
  );
}

export function ReturnPhotos({ value }: { value: OrderReturn }) {
  // The photo open large; kept while the dialog closes, so its title stays.
  const [viewing, setViewing] = useState({ place: 0, open: false });
  const shown = value.photos.find((photo) => photo.place === viewing.place);
  const close = () => setViewing((now) => ({ ...now, open: false }));
  return (
    <section
      aria-label="Photos"
      className="rounded-card border border-line bg-surface p-5 shadow-clay inset-shadow-clay"
    >
      <h2 className="font-semibold">Photos</h2>
      <p className="mt-1 text-sm text-ink-muted">
        As the customer sent them, for staff only. Open one to see it larger.
      </p>
      <ul className="mt-3 flex flex-wrap gap-3">
        {value.photos.map((photo) => (
          <li key={photo.place}>
            <button
              type="button"
              onClick={() => setViewing({ place: photo.place, open: true })}
              className="block overflow-hidden rounded-lg border border-line shadow-clay-sm transition-transform duration-150 hover:scale-[1.02] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none motion-reduce:hover:scale-100"
            >
              <PhotoOf
                value={value}
                photo={photo}
                size="small"
                label={undefined}
                className="size-28 object-cover"
              />
              <span className="sr-only">Open photo {photo.place} larger</span>
            </button>
          </li>
        ))}
      </ul>
      <Dialog
        open={viewing.open && shown !== undefined}
        onClose={close}
        size="lg"
        title={`Photo ${viewing.place} of ${value.photos.length}`}
        actions={<Button onClick={close}>Close</Button>}
      >
        {shown ? (
          <div className="mt-4">
            <PhotoOf
              value={value}
              photo={shown}
              size="large"
              label={`Photo ${shown.place} from the customer`}
              className="mx-auto block h-auto max-h-[70dvh] w-auto max-w-full rounded-lg"
            />
          </div>
        ) : null}
      </Dialog>
    </section>
  );
}

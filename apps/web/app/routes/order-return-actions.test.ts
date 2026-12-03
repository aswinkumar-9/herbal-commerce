// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tooMany } from '../form-checks.server.ts';
import {
  API_NOT_RETURNABLE,
  API_PHOTO_HUGE,
  API_PHOTO_NOT_FOUND,
  API_PHOTO_NOT_ITS_TYPE,
  API_PHOTO_UNREADABLE,
  API_RETURN_DAYS_OVER,
  API_TOO_MANY_RETURNS,
  API_TOO_MANY_WAITING,
  PHOTO_TIMEOUT_MS,
  returnForms,
} from '../returns.server.ts';
import { PHOTO_MOST_BYTES, RETURN_FORM_MOST_BYTES } from '../returns.ts';
import { forgetRenewals } from '../session.server.ts';
import type { CustomerSession } from '../session.server.ts';
import { answer, contextWith, outcome } from '../test/route-calls.ts';
import { text } from '../text/en.ts';
import { action, loader, shouldRevalidate } from './order-return.tsx';
import { loader as orderLoader } from './order.tsx';

// Asking to send packs back (part 16A, ADR 0050), against a stand-in for
// the API.
const SITE = 'http://localhost:3001';
const DAY = 24 * 60 * 60 * 1000;
const SIGNED_IN: CustomerSession = {
  accessToken: 'access.jwt.one',
  refreshToken: 'refresh-token-one-0123456789',
  accessEndsAt: Date.now() + 10 * 60_000,
  endsAt: Date.now() + 20 * DAY,
};
const ORDER_ID = '4f7c2a9e-3b1d-4e8a-9c6f-2d5b8e1a7c30';
const PHOTO_IDS = [
  'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
  'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2',
  'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3',
];
const line = (sku: string, productName: string, packs: number, unit = 'G') => ({
  sku,
  productName,
  quantity: 100,
  unit,
  packs,
  mrpRupees: 300,
  priceRupees: 249,
  gstRate: 5,
  lineTotalRupees: 249 * packs,
  gstRupees: 12 * packs,
});
const delivered = (changes: Record<string, unknown> = {}) => ({
  id: ORDER_ID,
  reference: '7KQ2M9XDPA',
  status: 'DELIVERED',
  holdExpiresAt: '2026-11-07T14:57:38.771Z',
  createdAt: '2026-11-07T14:42:38.771Z',
  packedAt: '2026-11-08T05:30:00.000Z',
  shippedAt: '2026-11-08T11:05:00.000Z',
  courierName: 'Blue Courier',
  trackingNumber: 'BC1234567890',
  deliveredAt: new Date(Date.now() - 2 * DAY).toISOString(),
  itemsTotalRupees: 747,
  itemsGstRupees: 36,
  deliveryChargeRupees: 0,
  totalRupees: 747,
  items: [
    line('ASH-CAP-60', 'Ashwagandha Capsules', 2, 'CAPSULES'),
    line('TUL-TEA-100', 'Tulsi Green Tea', 1),
  ],
  delivery: {
    fullName: 'Asha Verma',
    phone: '9845012345',
    line1: '12 MG Road',
    line2: null,
    city: 'Bengaluru',
    state: 'Karnataka',
    pincode: '560001',
  },
  payment: { paidAt: '2026-11-07T14:45:00.000Z', refunds: [] },
  returnUntil: new Date(Date.now() + 5 * DAY).toISOString(),
  returns: [],
  ...changes,
});
const earlierReturn = (number: number, sku: string, packs: number) => ({
  reference: `7KQ2M9XDPA-R${number}`,
  status: 'REQUESTED',
  reason: 'DAMAGED',
  note: 'The seal was broken.',
  lines: [
    { sku, productName: 'Ashwagandha Capsules', packs, arrivedPacks: null },
  ],
  photos: 1,
  createdAt: new Date(Date.now() - DAY).toISOString(),
  decidedAt: null,
  refusalReason: null,
  pickupBookedAt: null,
  courierName: null,
  trackingNumber: null,
  receivedAt: null,
  checkNote: null,
  refund: null,
});

const fetchMock = vi.fn<typeof fetch>();
const sent = () =>
  fetchMock.mock.calls.map(
    ([url, init]) =>
      `${init?.method ?? 'GET'} ${new URL(String(url)).pathname}`,
  );
const UPLOAD = `POST /v1/me/orders/${ORDER_ID}/return-photos`;
const ASK = `POST /v1/me/orders/${ORDER_ID}/returns`;
// The stand-in API: each route answers in turn, the last answer again.
function api(routes: Record<string, (() => Response)[]>) {
  const turns = new Map<string, number>();
  fetchMock.mockImplementation(async (url, init) => {
    const key = `${init?.method ?? 'GET'} ${new URL(String(url)).pathname}`;
    const answers = routes[key];
    if (!answers) {
      throw new Error(`not expected: ${key}`);
    }
    const turn = turns.get(key) ?? 0;
    turns.set(key, turn + 1);
    const next = answers[Math.min(turn, answers.length - 1)];
    if (!next) {
      throw new Error(`no answer for ${key}`);
    }
    return next();
  });
}
const photosTaken = () => PHOTO_IDS.map((id) => () => answer(201, { id }));
// The last return asked.
const askedWith = () => {
  const call = fetchMock.mock.calls.findLast(([, init]) =>
    String(
      init?.headers ? new Headers(init.headers).get('content-type') : '',
    ).startsWith('application/json'),
  );
  return JSON.parse(String(call?.[1]?.body)) as Record<string, unknown>;
};

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  forgetRenewals();
});
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// The first bytes of each photo type, as the website server reads them.
const SIGNATURES: Record<string, number[]> = {
  'image/jpeg': [0xff, 0xd8, 0xff, 0xe0],
  'image/png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  'image/webp': [...'RIFF\0\0\0\0WEBP'].map((char) => char.charCodeAt(0)),
  'image/heic': [...'\0\0\0\x18ftypheic'].map((char) => char.charCodeAt(0)),
};
// A photo of the type its device gives it, unless its bytes say otherwise.
const photo = (
  name = 'crushed-box.jpg',
  type = 'image/jpeg',
  bytes = 2048,
  really = type,
) => {
  const data = new Uint8Array(bytes).fill(7);
  data.set(SIGNATURES[really] ?? []);
  return new File([data], name, { type });
};
const GOOD: Record<string, string | string[]> = {
  'packs:ASH-CAP-60': '1',
  'packs:TUL-TEA-100': '0',
  reason: 'DAMAGED',
  note: '  The jar arrived cracked, and the capsules spilled.  ',
};

function returnForm(
  fields: Record<string, string | string[]> = GOOD,
  photos: File[] = [photo()],
) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    for (const each of [value].flat()) {
      form.append(name, each);
    }
  }
  for (const file of photos) {
    form.append('photos', file);
  }
  return new Request(`${SITE}/orders/${ORDER_ID}/return`, {
    method: 'POST',
    body: form,
  });
}

function send(
  request: Request = returnForm(),
  {
    id = ORDER_ID,
    session = SIGNED_IN,
  }: { id?: string; session?: CustomerSession | null } = {},
) {
  const { context, handle } = contextWith(session);
  return {
    handle,
    result: outcome(() =>
      action({ request, context, params: { id } } as never),
    ),
  };
}

function open(order: Record<string, unknown> | null, id = ORDER_ID) {
  api({
    [`GET /v1/me/orders/${ORDER_ID}`]: [
      () =>
        order
          ? answer(200, order)
          : answer(404, { message: 'Order not found' }),
    ],
  });
  const { context } = contextWith(SIGNED_IN);
  return outcome(() =>
    loader({
      request: new Request(`${SITE}/orders/${id}/return`),
      context,
      params: { id },
    } as never),
  );
}

const said = text.returnPage.problems;

describe('the return page', () => {
  it('offers each line with packs left, less those its returns asked for, until the order’s returnUntil', async () => {
    const { status, data } = await open(
      delivered({ returns: [earlierReturn(1, 'ASH-CAP-60', 1)] }),
    );
    expect(status).toBe(200);
    expect(data).toMatchObject({
      id: ORDER_ID,
      reference: '7KQ2M9XDPA',
      closed: null,
      lines: [
        {
          sku: 'ASH-CAP-60',
          productName: 'Ashwagandha Capsules',
          packName: '100 capsules',
          delivered: 2,
          left: 1,
        },
        {
          sku: 'TUL-TEA-100',
          productName: 'Tulsi Green Tea',
          packName: '100 g',
          delivered: 1,
          left: 1,
        },
      ],
    });
    expect((data as { until: string }).until).toMatch(/^\d{1,2} \w{3} \d{4}, /);
  });

  it('leaves out a line whose every pack was asked back', async () => {
    const { data } = await open(
      delivered({ returns: [earlierReturn(1, 'ASH-CAP-60', 2)] }),
    );
    expect((data as { lines: { sku: string }[] }).lines).toEqual([
      expect.objectContaining({ sku: 'TUL-TEA-100' }),
    ]);
  });

  it('says why packs can no longer be asked back, as the API decides', async () => {
    const all = [
      earlierReturn(1, 'ASH-CAP-60', 2),
      { ...earlierReturn(2, 'TUL-TEA-100', 1) },
    ];
    for (const [order, closed] of [
      [delivered({ status: 'SHIPPED', returnUntil: null }), 'notDelivered'],
      [
        delivered({ returnUntil: new Date(Date.now() - 1).toISOString() }),
        'over',
      ],
      [
        delivered({
          returns: Array.from({ length: 10 }, (_, n) =>
            earlierReturn(n + 1, 'NONE-SUCH', 1),
          ),
        }),
        'full',
      ],
      [delivered({ returns: all }), 'allAsked'],
    ] as const) {
      expect((await open(order)).data).toMatchObject({ closed });
    }
  });

  it('is not found for an address no order could have, or another customer’s order', async () => {
    expect((await open(delivered(), 'not-an-order')).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
    expect((await open(null)).status).toBe(404);
  });
});

describe('asking to send packs back', () => {
  it('sends each photo as it is, then the return naming them, then goes to the order, saying so', async () => {
    api({ [UPLOAD]: photosTaken(), [ASK]: [() => answer(201, delivered())] });
    const first = photo('crushed-box.jpg', 'image/jpeg', 3000);
    const second = photo('seal.png', 'image/png', 1500);

    const { result } = send(returnForm(GOOD, [first, second]));

    expect(await result).toMatchObject({
      status: 302,
      location: `/orders/${ORDER_ID}?done=returned`,
    });
    expect(sent()).toEqual([UPLOAD, UPLOAD, ASK]);
    for (const [index, file] of [first, second].entries()) {
      const init = fetchMock.mock.calls[index]?.[1] as RequestInit;
      const headers = new Headers(init.headers);
      expect(headers.get('content-type')).toBe(file.type);
      expect(headers.get('authorization')).toBe('Bearer access.jwt.one');
      expect(new Uint8Array(await (init.body as Blob).arrayBuffer())).toEqual(
        new Uint8Array(await file.arrayBuffer()),
      );
    }
    expect(askedWith()).toEqual({
      reason: 'DAMAGED',
      note: 'The jar arrived cracked, and the capsules spilled.',
      lines: [{ sku: 'ASH-CAP-60', packs: 1 }],
      photoIds: [PHOTO_IDS[0], PHOTO_IDS[1]],
    });
  });

  it('gives the API longer for a photo than for a page', async () => {
    api({ [UPLOAD]: photosTaken(), [ASK]: [() => answer(201, delivered())] });
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    await send().result;
    expect(timeout).toHaveBeenCalledWith(PHOTO_TIMEOUT_MS);
    expect(PHOTO_TIMEOUT_MS).toBe(30_000);
  });

  it('says what to fix, beside each field, and sends nothing', async () => {
    const { result } = send(
      returnForm(
        { 'packs:ASH-CAP-60': '0', reason: 'CHANGED_MIND', note: '   ' },
        [],
      ),
    );
    expect(await result).toMatchObject({
      status: 400,
      data: {
        problems: {
          packs: said.packs,
          reason: said.reason,
          note: said.note,
          photos: said.photos,
        },
        kept: [],
        sent: false,
        closed: null,
      },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps what was chosen and typed, for the form again', async () => {
    const { result } = send(returnForm({ ...GOOD, reason: '' }));
    expect((await result).data).toMatchObject({
      typed: {
        packs: [
          { sku: 'ASH-CAP-60', packs: 1 },
          { sku: 'TUL-TEA-100', packs: 0 },
        ],
        reason: '',
        note: GOOD.note,
      },
    });
  });

  it('checks the note’s length, and the packs as a form of the website sends them', async () => {
    const long = await send(returnForm({ ...GOOD, note: 'x'.repeat(1001) }))
      .result;
    expect(long.data).toMatchObject({ problems: { note: said.noteLong } });
    for (const packs of ['5', '-1', '1.5', 'one']) {
      const { data } = await send(
        returnForm({ ...GOOD, 'packs:ASH-CAP-60': packs }),
      ).result;
      expect(data).toMatchObject({ problems: { packs: said.packs } });
    }
    // A line named twice, or more lines than an order has.
    const twice = new FormData();
    for (const [name, value] of [
      ['packs:ASH-CAP-60', '1'],
      ['packs:ASH-CAP-60', '1'],
      ['reason', 'DAMAGED'],
      ['note', 'Cracked.'],
    ] as const) {
      twice.append(name, value);
    }
    twice.append('photos', photo());
    const twiceSent = await send(
      new Request(`${SITE}/orders/${ORDER_ID}/return`, {
        method: 'POST',
        body: twice,
      }),
    ).result;
    expect(twiceSent.data).toMatchObject({ problems: { packs: said.packs } });
    const many = Object.fromEntries(
      Array.from({ length: 50 }, (_, n) => [`packs:SKU-${n}`, '1']),
    );
    const tooMany = await send(returnForm({ ...GOOD, ...many })).result;
    expect(tooMany.data).toMatchObject({ problems: { packs: said.packs } });
    const tooLongSku = await send(
      returnForm({ ...GOOD, [`packs:${'X'.repeat(41)}`]: '1' }),
    ).result;
    expect(tooLongSku.data).toMatchObject({ problems: { packs: said.packs } });
    expect(fetchMock).not.toHaveBeenCalled();
    // 50 lines are as many as an order has: sent.
    api({ [UPLOAD]: photosTaken(), [ASK]: [() => answer(201, delivered())] });
    const fifty = Object.fromEntries(
      Array.from({ length: 49 }, (_, n) => [`packs:SKU-${n}`, '1']),
    );
    expect((await send(returnForm({ ...GOOD, ...fifty })).result).status).toBe(
      302,
    );
  });

  it('checks the photos before any is sent: 1 to 3, each a JPEG, PNG or WebP of at most 10 MB', async () => {
    const cases: [File[], string][] = [
      [[photo('box.heic', 'image/heic')], said.photoType('box.heic')],
      [[photo('notes.pdf', 'application/pdf')], said.photoType('notes.pdf')],
      [
        [photo('big.jpg', 'image/jpeg', PHOTO_MOST_BYTES + 1)],
        said.photoLarge('big.jpg'),
      ],
      [
        [photo('1.jpg'), photo('2.jpg'), photo('3.jpg'), photo('4.jpg')],
        said.tooManyPhotos,
      ],
    ];
    for (const [photos, problem] of cases) {
      const { data } = await send(returnForm(GOOD, photos)).result;
      expect(data).toMatchObject({ problems: { photos: problem } });
    }
    expect(fetchMock).not.toHaveBeenCalled();
    // At most 10 MB is taken.
    api({ [UPLOAD]: photosTaken(), [ASK]: [() => answer(201, delivered())] });
    const { status } = await send(
      returnForm(GOOD, [photo('just.jpg', 'image/jpeg', PHOTO_MOST_BYTES)]),
    ).result;
    expect(status).toBe(302);
  });

  it('tells each photo by its first bytes, whatever its device called it, and sends it as that', async () => {
    api({ [UPLOAD]: photosTaken(), [ASK]: [() => answer(201, delivered())] });
    const photos = [
      // A PNG its device called a JPEG.
      photo('seal.jpg', 'image/jpeg', 1500, 'image/png'),
      // One its device gave no type, nor its name.
      photo('IMG_0042', '', 1500, 'image/jpeg'),
      // One some phones call image/jpg.
      photo('date.jpg', 'image/jpg', 1500, 'image/webp'),
    ];

    const { status } = await send(returnForm(GOOD, photos)).result;

    expect(status).toBe(302);
    expect(
      fetchMock.mock.calls
        .slice(0, 3)
        .map(([, init]) =>
          new Headers((init as RequestInit).headers).get('content-type'),
        ),
    ).toEqual(['image/png', 'image/jpeg', 'image/webp']);
  });

  it('sends no photo when one is none of the photo types by its first bytes, naming it', async () => {
    const photos = [
      photo('crushed-box.jpg'),
      // A HEIC its device called a JPEG.
      photo('seal.jpg', 'image/jpeg', 1500, 'image/heic'),
    ];
    const { data, status } = await send(
      returnForm({ ...GOOD, kept: `${PHOTO_IDS[2]}|first.jpg` }, photos),
    ).result;

    expect(status).toBe(400);
    expect(data).toMatchObject({
      problems: { photos: said.photoType('seal.jpg') },
      kept: [{ id: PHOTO_IDS[2], name: 'first.jpg' }],
      sent: false,
    });
    expect(fetchMock).not.toHaveBeenCalled();
    // And one its device gave no type, which is none either.
    const unsaid = await send(
      returnForm(GOOD, [photo('IMG_0043', '', 1500, 'none')]),
    ).result;
    expect(unsaid.data).toMatchObject({
      problems: { photos: said.photoType('IMG_0043') },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('takes an empty photo box, as a browser sends it, as no photo', async () => {
    // A browser sends a box left empty as a nameless, empty file. A form
    // made here would leave out its name, and it would come as words.
    const boundary = 'nothing-picked';
    const field = (name: string, value: string) =>
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
    const body = [
      field('packs:ASH-CAP-60', '1'),
      field('reason', 'DAMAGED'),
      field('note', 'Cracked.'),
      `--${boundary}\r\nContent-Disposition: form-data; name="photos"; filename=""\r\nContent-Type: application/octet-stream\r\n\r\n\r\n`,
      `--${boundary}--\r\n`,
    ].join('');
    const request = new Request(`${SITE}/orders/${ORDER_ID}/return`, {
      method: 'POST',
      body,
      headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
    });
    const { data } = await send(request).result;
    expect(data).toMatchObject({ problems: { photos: said.photos } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends the photos the API took on an earlier try first, without sending them again', async () => {
    api({
      [UPLOAD]: [() => answer(201, { id: PHOTO_IDS[2] })],
      [ASK]: [() => answer(201, delivered())],
    });
    const { result } = send(
      returnForm(
        {
          ...GOOD,
          kept: [
            `${PHOTO_IDS[0]}|crushed-box.jpg`,
            `${PHOTO_IDS[1]}|seal.png`,
            `${PHOTO_IDS[1]}|seal.png`,
            'not-an-id|odd.jpg',
            'no bar at all',
          ],
        },
        [photo('date.webp', 'image/webp')],
      ),
    );
    expect((await result).status).toBe(302);
    expect(sent()).toEqual([UPLOAD, ASK]);
    expect(askedWith()).toMatchObject({
      photoIds: [PHOTO_IDS[0], PHOTO_IDS[1], PHOTO_IDS[2]],
    });
  });

  it('sends a return with kept photos alone, and counts them against the 3', async () => {
    api({ [ASK]: [() => answer(201, delivered())] });
    const keptOnly = await send(
      returnForm({ ...GOOD, kept: `${PHOTO_IDS[0]}|crushed-box.jpg` }, []),
    ).result;
    expect(keptOnly.status).toBe(302);
    expect(sent()).toEqual([ASK]);

    const kept = PHOTO_IDS.map((id, n) => `${id}|photo-${n}.jpg`);
    const three = await send(returnForm({ ...GOOD, kept }, [])).result;
    expect(three.status).toBe(302);
    expect(askedWith()).toMatchObject({ photoIds: PHOTO_IDS });
    const four = await send(returnForm({ ...GOOD, kept }, [photo()])).result;
    expect(four.data).toMatchObject({
      problems: { photos: said.tooManyPhotos },
    });
    const fourKept = await send(
      returnForm(
        {
          ...GOOD,
          kept: [...kept, 'd4d4d4d4-d4d4-4d4d-8d4d-d4d4d4d4d4d4|4.jpg'],
        },
        [],
      ),
    ).result;
    expect(fourKept.data).toMatchObject({
      problems: { photos: said.tooManyPhotos },
      kept: [],
    });
  });

  it('names the photo the API refused, keeping those it took before', async () => {
    for (const [refusal, problem] of [
      [
        answer(400, {
          message: 'Validation failed',
          errors: [{ field: 'image', message: API_PHOTO_UNREADABLE }],
        }),
        said.photoUnreadable('seal.png'),
      ],
      [
        answer(400, {
          message: 'Validation failed',
          errors: [{ field: 'image', message: 'The file is not a PNG image' }],
        }),
        said.photoType('seal.png'),
      ],
      [
        answer(400, {
          message: 'Validation failed',
          errors: [
            {
              field: 'image',
              message: 'The image may have at most 250 megapixels',
            },
          ],
        }),
        said.photoHuge('seal.png'),
      ],
      [
        answer(400, {
          message: 'Validation failed',
          errors: [{ field: 'image', message: 'Something new' }],
        }),
        said.photoRefused('seal.png'),
      ],
      [
        answer(413, { message: 'Request body too large' }),
        said.photoLarge('seal.png'),
      ],
      [answer(415, { message: 'Invalid request' }), said.photoType('seal.png')],
    ] as const) {
      fetchMock.mockReset();
      api({
        [UPLOAD]: [
          () => answer(201, { id: PHOTO_IDS[0] }),
          () => refusal.clone(),
        ],
      });
      const { data } = await send(
        returnForm(GOOD, [
          photo('crushed-box.jpg'),
          photo('seal.png', 'image/png'),
        ]),
      ).result;
      expect(data).toMatchObject({
        problems: { photos: problem },
        kept: [{ id: PHOTO_IDS[0], name: 'crushed-box.jpg' }],
        sent: true,
        closed: null,
      });
      expect(sent()).toEqual([UPLOAD, UPLOAD]);
    }
  });

  it('says when the order can no longer be returned, or too many photos wait', async () => {
    for (const [message, expected] of [
      [API_RETURN_DAYS_OVER, { closed: 'over', problems: {} }],
      [API_NOT_RETURNABLE, { closed: 'notDelivered', problems: {} }],
      [
        API_TOO_MANY_WAITING,
        { closed: null, problems: { form: said.waiting } },
      ],
    ] as const) {
      fetchMock.mockReset();
      api({ [UPLOAD]: [() => answer(409, { message })] });
      const { status, data } = await send().result;
      expect(status).toBe(409);
      expect(data).toMatchObject({ ...expected, sent: false });
    }
  });

  it('asks to try again later when the API is busy, resting or counting tries', async () => {
    for (const [refusal, problem, status] of [
      [
        answer(503, { code: 'SERVER_BUSY' }, { 'retry-after': '30' }),
        said.busy,
        503,
      ],
      [answer(500, { message: 'Internal server error' }), said.resting, 503],
      [
        answer(429, { code: 'RATE_LIMITED' }, { 'retry-after': '120' }),
        tooMany(120),
        429,
      ],
    ] as const) {
      fetchMock.mockReset();
      api({ [UPLOAD]: [() => refusal.clone()] });
      const result = await send().result;
      expect(result).toMatchObject({
        status,
        data: { problems: { form: problem } },
      });
    }
    fetchMock.mockReset();
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    expect((await send().result).data).toMatchObject({
      problems: { form: said.resting },
    });
  });

  it('is not found for another customer’s order', async () => {
    api({ [UPLOAD]: [() => answer(404, { message: 'Order not found' })] });
    expect((await send().result).status).toBe(404);
    fetchMock.mockReset();
    api({
      [UPLOAD]: photosTaken(),
      [ASK]: [() => answer(404, { message: 'Order not found' })],
    });
    expect((await send().result).status).toBe(404);
    expect(
      (await send(returnForm(), { id: 'not-an-order' }).result).status,
    ).toBe(404);
  });

  it('when the return is refused, says why, keeping the photos the API took', async () => {
    for (const [refusal, expected] of [
      [
        answer(409, {
          message: 'Only 1 pack of Ashwagandha Capsules can still be returned.',
        }),
        {
          status: 409,
          data: { problems: { form: said.changed }, closed: null },
        },
      ],
      [
        answer(409, { message: API_TOO_MANY_RETURNS }),
        { status: 409, data: { problems: {}, closed: 'full' } },
      ],
      [
        answer(409, { message: API_RETURN_DAYS_OVER }),
        { status: 409, data: { problems: {}, closed: 'over' } },
      ],
      [
        answer(400, {
          message: 'Validation failed',
          errors: [
            { field: 'lines', message: 'This order has no line NEEM-75' },
          ],
        }),
        { status: 400, data: { problems: { form: said.changed } } },
      ],
      [
        answer(429, { code: 'RATE_LIMITED' }, { 'retry-after': '90' }),
        { status: 429, data: { problems: { form: tooMany(90) } } },
      ],
    ] as const) {
      fetchMock.mockReset();
      api({ [UPLOAD]: photosTaken(), [ASK]: [() => refusal.clone()] });
      const result = await send().result;
      expect(result).toMatchObject(expected);
      expect(result.data).toMatchObject({
        kept: [{ id: PHOTO_IDS[0], name: 'crushed-box.jpg' }],
        sent: true,
      });
    }
  });

  it('when a kept photo has gone, asks for the photos again', async () => {
    api({
      [ASK]: [
        () =>
          answer(400, {
            message: 'Validation failed',
            errors: [{ field: 'photoIds', message: API_PHOTO_NOT_FOUND }],
          }),
      ],
    });
    const { data } = await send(
      returnForm({ ...GOOD, kept: `${PHOTO_IDS[0]}|crushed-box.jpg` }, []),
    ).result;
    expect(data).toMatchObject({
      problems: { photos: said.photosGone },
      kept: [],
    });
  });

  it('sends a signed-out visitor to sign in, before reading the photos', async () => {
    const request = returnForm();
    const result = await send(request, { session: null }).result;
    expect(result.status).toBe(302);
    expect(result.location).toBe(
      `/sign-in?next=${encodeURIComponent(`/orders/${ORDER_ID}/return`)}`,
    );
    expect(request.bodyUsed).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reads only a few forms at once, asking any more to try again, before reading their photos', async () => {
    const taken: boolean[] = [];
    for (let n = 0; n < returnForms.most; n += 1) {
      taken.push(returnForms.take());
    }
    try {
      expect(taken).toEqual([true, true, true, true]);
      const request = returnForm();
      expect(await send(request).result).toMatchObject({
        status: 503,
        data: { problems: { form: said.busy } },
      });
      expect(request.bodyUsed).toBe(false);
    } finally {
      taken.forEach(() => returnForms.give());
    }
    expect(returnForms.taken).toBe(0);
  });

  it('gives its place back however it ends', async () => {
    api({ [UPLOAD]: photosTaken(), [ASK]: [() => answer(201, delivered())] });
    await send().result;
    expect(returnForms.taken).toBe(0);
    await send(returnForm(GOOD, [])).result;
    expect(returnForms.taken).toBe(0);
    fetchMock.mockReset();
    fetchMock.mockRejectedValue(new Error('the API is down'));
    await send().result;
    expect(returnForms.taken).toBe(0);
  });

  it('renews the session first when its token would end before the photos are sent', async () => {
    api({
      'POST /v1/auth/refresh': [
        () =>
          answer(200, {
            accessToken: 'access.jwt.two',
            tokenType: 'Bearer',
            expiresIn: 900,
            refreshToken: 'refresh-token-two-0123456789',
          }),
      ],
      [UPLOAD]: photosTaken(),
      [ASK]: [() => answer(201, delivered())],
    });
    const { result, handle } = send(returnForm(), {
      session: { ...SIGNED_IN, accessEndsAt: Date.now() + 2 * 60_000 },
    });
    expect((await result).status).toBe(302);
    expect(sent()).toEqual(['POST /v1/auth/refresh', UPLOAD, ASK]);
    for (const [, init] of fetchMock.mock.calls.slice(1)) {
      expect(new Headers(init?.headers).get('authorization')).toBe(
        'Bearer access.jwt.two',
      );
    }
    expect(handle.changed).toBe(true);
  });

  it('says a form it could not read', async () => {
    const request = new Request(`${SITE}/orders/${ORDER_ID}/return`, {
      method: 'POST',
      body: 'not a form at all',
      headers: { 'content-type': 'multipart/form-data; boundary=nothing' },
    });
    expect(await send(request).result).toMatchObject({
      status: 400,
      data: { problems: { form: said.unreadable } },
    });
  });

  it('asks for the page again after sending, even when refused', () => {
    const args = { defaultShouldRevalidate: false } as never;
    expect(
      shouldRevalidate({ ...(args as object), actionStatus: 409 } as never),
    ).toBe(true);
    expect(shouldRevalidate(args)).toBe(false);
  });
});

describe('the order’s page, for its returns', () => {
  const openOrder = (
    order: Record<string, unknown>,
    url = `/orders/${ORDER_ID}`,
  ) => {
    api({ [`GET /v1/me/orders/${ORDER_ID}`]: [() => answer(200, order)] });
    const { context } = contextWith(SIGNED_IN);
    return outcome(() =>
      orderLoader({
        request: new Request(`${SITE}${url}`),
        context,
        params: { id: ORDER_ID },
      } as never),
    );
  };

  it('says until when packs can be asked back, only while they can', async () => {
    const { data } = await openOrder(delivered());
    expect((data as { returnUntil: string }).returnUntil).toMatch(
      /^\d{1,2} \w{3} \d{4}, \d{1,2}:\d{2} [ap]m$/,
    );
    for (const order of [
      delivered({ returnUntil: new Date(Date.now() - 1).toISOString() }),
      delivered({
        returns: [
          earlierReturn(1, 'ASH-CAP-60', 2),
          earlierReturn(2, 'TUL-TEA-100', 1),
        ],
      }),
      delivered({ status: 'SHIPPED', returnUntil: null }),
    ]) {
      expect((await openOrder(order)).data).toMatchObject({
        returnUntil: null,
      });
    }
  });

  it('gives each return with when it was asked, in India', async () => {
    const asked = {
      ...earlierReturn(1, 'ASH-CAP-60', 1),
      createdAt: '2026-11-11T05:00:00.000Z',
    };
    expect(
      (await openOrder(delivered({ returns: [asked] }))).data,
    ).toMatchObject({
      returns: [{ reference: '7KQ2M9XDPA-R1', when: '11 Nov 2026, 10:30 am' }],
    });
  });

  it('gives each return’s steps with when, in India', async () => {
    const collected = {
      ...earlierReturn(1, 'ASH-CAP-60', 1),
      status: 'PICKUP_BOOKED',
      decidedAt: '2026-11-11T09:00:00.000Z',
      pickupBookedAt: '2026-11-12T05:00:00.000Z',
      courierName: 'Delhivery',
      trackingNumber: 'DLV99001',
    };
    expect(
      (await openOrder(delivered({ returns: [collected] }))).data,
    ).toMatchObject({
      returns: [
        {
          steps: [
            {
              step: 'accepted',
              at: '2026-11-11T09:00:00.000Z',
              when: '11 Nov 2026, 2:30 pm',
            },
            {
              step: 'pickupBooked',
              at: '2026-11-12T05:00:00.000Z',
              when: '12 Nov 2026, 10:30 am',
            },
          ],
        },
      ],
    });
  });

  it('lets packs of a refused return be asked back again', async () => {
    const refused = (number: number, sku: string, packs: number) => ({
      ...earlierReturn(number, sku, packs),
      status: 'REFUSED',
      decidedAt: new Date(Date.now() - DAY / 2).toISOString(),
      refusalReason: 'The photos show the seal intact.',
    });
    const order = delivered({
      returns: [
        refused(1, 'ASH-CAP-60', 2),
        earlierReturn(2, 'TUL-TEA-100', 1),
      ],
    });
    expect((await openOrder(order)).data).toMatchObject({
      returnUntil: expect.stringMatching(/ [ap]m$/),
    });
  });

  it('says a return was just asked only when the order has one', async () => {
    const back = `/orders/${ORDER_ID}?done=returned`;
    expect(
      (
        await openOrder(
          delivered({ returns: [earlierReturn(1, 'ASH-CAP-60', 1)] }),
          back,
        )
      ).data,
    ).toMatchObject({ done: 'returned' });
    expect((await openOrder(delivered(), back)).data).toMatchObject({
      done: null,
    });
  });

  it('is unavailable, never wrong, when the API says more than a return can', async () => {
    const odd = delivered({
      returns: [
        { ...earlierReturn(1, 'ASH-CAP-60', 1), status: 'SHIPPED_BACK' },
      ],
    });
    expect((await openOrder(odd)).status).toBe(503);
  });
});

describe('the return’s rules, as the API’s', () => {
  const api = (path: string) =>
    readFileSync(join(import.meta.dirname, '../../../api/src', path), 'utf8');

  it('the same words for why packs can’t be asked back, or a photo is refused', () => {
    const rules = api('orders/return-rules.ts');
    expect(rules).toContain(
      `export const NOT_RETURNABLE = '${API_NOT_RETURNABLE}';`,
    );
    expect(rules).toContain('export const RETURN_DAYS = 7;');
    expect(rules).toContain(
      'export const RETURN_DAYS_OVER = `The ${RETURN_DAYS} days to return packs of this order are over.`;',
    );
    expect(API_RETURN_DAYS_OVER).toBe(
      'The 7 days to return packs of this order are over.',
    );
    expect(rules).toContain('export const MAX_RETURNS_PER_ORDER = 10;');
    expect(rules).toContain(
      'export const TOO_MANY_RETURNS = `An order can have at most ${MAX_RETURNS_PER_ORDER} returns.`;',
    );
    expect(API_TOO_MANY_RETURNS).toBe('An order can have at most 10 returns.');
    expect(rules).toContain('export const MAX_WAITING_PHOTOS = 6;');
    expect(rules).toContain(
      'export const TOO_MANY_WAITING_PHOTOS = `At most ${MAX_WAITING_PHOTOS} photos can wait to be sent. Send the return with those already added.`;',
    );
    expect(API_TOO_MANY_WAITING).toBe(
      'At most 6 photos can wait to be sent. Send the return with those already added.',
    );
    expect(rules).toContain(`'${API_PHOTO_NOT_FOUND}'`);
    expect(rules).toContain('export const MAX_RETURN_PHOTOS = 3;');
    // Any size a phone makes, up to 250 megapixels, as the page says.
    expect(rules).toContain(
      'export const MAX_RETURN_PHOTO_PIXELS = 250_000_000;',
    );
    expect(rules).toContain('mostPixels: MAX_RETURN_PHOTO_PIXELS,\n};');
    expect(rules).not.toContain('leastSide');
    expect(api('orders/returns.service.ts')).toContain(
      'processImage(file, type, RETURN_PHOTO_RULES)',
    );
    expect(said.photoHuge('seal.png')).toContain('250 megapixels');
    expect(rules).toContain('export const MAX_NOTE_LENGTH = 1000;');

    const images = api('catalog/image-processing.ts');
    expect(images).toContain(`const UNREADABLE = '${API_PHOTO_UNREADABLE}';`);
    expect(images).toContain(
      `\`${API_PHOTO_NOT_ITS_TYPE}\${NAMES[declared]} image\``,
    );
    expect(images).toContain(
      `\`${API_PHOTO_HUGE}\${rules.mostPixels / 1_000_000} megapixels\``,
    );
    expect(images).toContain(
      "export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;",
    );
    expect(images).toContain(
      'export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;',
    );
    expect(PHOTO_MOST_BYTES).toBe(10 * 1024 * 1024);
    expect(RETURN_FORM_MOST_BYTES).toBe(3 * PHOTO_MOST_BYTES + 64 * 1024);
  });
});

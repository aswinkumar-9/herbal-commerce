// End-to-end check of customer sign-up, sign-in, the customer's own account,
// cart, orders and payments, and the public shop (categories, products,
// prices, images and stock) against the running API, and that customers can
// never use the staff routes.
// Needs the API (pnpm api:dev) and Mailpit (docker compose) to be running,
// and the internet: paying is started in Razorpay's test mode, so each run
// with a pack in stock adds a test order to the Razorpay dashboard.
// On GitHub (part 19, ADR 0056), SMOKE_WITHOUT_RAZORPAY=1 skips starting a
// payment, so no payment keys are kept there, and every setting comes from
// the environment, as there is no .env.
// Each run creates two throwaway customer accounts in the local database and,
// with a pack in stock, one cancelled order: orders are never deleted.
const { createHmac, randomUUID } = require('node:crypto');
const { existsSync, readFileSync } = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');
// `pnpm api:smoke` clears the local rate limits first, so it can run again at once.
const API = process.env.API_URL ?? 'http://localhost:3000';
const MAILPIT = process.env.MAILPIT_URL ?? 'http://localhost:8025';
const LOGOUT_LIMIT = 120; // per IP per minute, see rate-limits.ts
const EMAILS_PER_ADDRESS = 5; // per hour, see rate-limits.ts

const email = `smoke.${Date.now()}@example.com`;
const password = 'smoke-test-password-1';
const newPassword = 'smoke-new-password-2';
let failures = 0;

function check(name, ok) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) {
    failures += 1;
  }
}

const WITHOUT_RAZORPAY = process.env.SMOKE_WITHOUT_RAZORPAY === '1';
let skipped = 0;

// A check that can't run here: said so, never counted as passed.
function skip(name, why) {
  console.log(`SKIP  ${name} (${why})`);
  skipped += 1;
}

// A setting as the API reads it: from the environment first, then from the
// root .env, which a run on GitHub doesn't have.
function setting(name) {
  if (process.env[name] !== undefined) {
    return process.env[name];
  }
  const file = path.join(__dirname, '..', '..', '..', '.env');
  return existsSync(file)
    ? parseEnv(readFileSync(file, 'utf8'))[name]
    : undefined;
}

async function call(
  method,
  path,
  { json, form, raw, token, headers: extra } = {},
) {
  const headers = { ...extra };
  let body;
  if (json) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  } else if (form) {
    body = new URLSearchParams(form);
  } else if (raw) {
    // A file as the request body itself, such as an image.
    headers['Content-Type'] = raw.type;
    body = raw.data;
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const response = await fetch(API + path, { method, headers, body });
  const text = await response.text();
  return {
    status: response.status,
    headers: response.headers,
    body: text ? JSON.parse(text) : undefined,
  };
}

const pause = () => new Promise((resolve) => setTimeout(resolve, 500));

// Signs a webhook body as Razorpay does: an HMAC-SHA256 of these exact bytes,
// with the webhook secret the API has, which is never printed.
function razorpaySignature(body) {
  const secret = setting('RAZORPAY_WEBHOOK_SECRET');
  if (!secret) {
    throw new Error('RAZORPAY_WEBHOOK_SECRET is missing from .env');
  }
  return createHmac('sha256', secret).update(body).digest('hex');
}

// The admin console's origin, as the API reads it (ADR 0031).
function adminOrigin() {
  return (setting('ADMIN_ORIGIN') || 'http://localhost:5173').replace(
    /\/+$/,
    '',
  );
}

// Sends a webhook as Razorpay would: this exact body, with this signature.
async function webhook(body, signature) {
  const headers = { 'Content-Type': 'application/json' };
  if (signature) {
    headers['X-Razorpay-Signature'] = signature;
  }
  const response = await fetch(`${API}/v1/payments/razorpay/webhook`, {
    method: 'POST',
    headers,
    body,
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : undefined };
}

// The emails Mailpit holds for this address with this subject, newest first.
async function mailSearch(address, subject) {
  const query = encodeURIComponent(`to:${address} subject:"${subject}"`);
  return fetch(`${MAILPIT}/api/v1/search?query=${query}`).then((response) =>
    response.json(),
  );
}

// Waits up to 5 seconds, because some emails are sent in the background, until
// Mailpit holds at least `count` of them.
async function waitForEmail(address, subject, count = 1) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    if (((await mailSearch(address, subject)).messages ?? []).length >= count) {
      return true;
    }
    await pause();
  }
  return false;
}

// Reads the token from the newest email with this subject.
async function emailedToken(address, subject) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const id = (await mailSearch(address, subject)).messages?.[0]?.ID;
    if (id) {
      const message = await fetch(`${MAILPIT}/api/v1/message/${id}`).then(
        (response) => response.json(),
      );
      const match = /token=([A-Za-z0-9_-]+)/.exec(message.Text ?? '');
      if (match) {
        return match[1];
      }
    }
    await pause();
  }
  throw new Error(`no "${subject}" email found in Mailpit`);
}

async function main() {
  const health = await call('GET', '/health/ready');
  check('health is public and ready', health.status === 200);
  check(
    'security headers are set and X-Powered-By is gone',
    health.headers.get('x-content-type-options') === 'nosniff' &&
      health.headers.get('x-powered-by') === null,
  );

  const form = await call('POST', '/v1/auth/register', {
    form: { email, password, fullName: 'Smoke Test' },
  });
  check('a form body is refused (JSON only)', form.status === 400);

  const registered = await call('POST', '/v1/auth/register', {
    json: { email, password, fullName: 'Smoke Test' },
  });
  check('register answers 202', registered.status === 202);

  const early = await call('POST', '/v1/auth/login', { json: { email, password } });
  check('login before verifying the email answers 401', early.status === 401);

  const verified = await call('POST', '/v1/auth/verify-email', {
    json: { token: await emailedToken(email, 'Verify your email address') },
  });
  check('verify-email answers 200', verified.status === 200);

  const login = await call('POST', '/v1/auth/login', { json: { email, password } });
  check(
    'login answers 200 with both tokens',
    login.status === 200 &&
      Boolean(login.body?.accessToken && login.body?.refreshToken),
  );
  check(
    'the login response must not be cached',
    login.headers.get('cache-control') === 'no-store',
  );

  const wrong = await call('POST', '/v1/auth/login', {
    json: { email, password: 'wrong-password-1' },
  });
  const unknown = await call('POST', '/v1/auth/login', {
    json: { email: `nobody.${Date.now()}@example.com`, password },
  });
  check(
    'a wrong password and an unknown email get the same 401',
    wrong.status === 401 &&
      unknown.status === 401 &&
      wrong.body?.message === unknown.body?.message,
  );

  const me = await call('GET', '/v1/me', { token: login.body.accessToken });
  check(
    'GET /v1/me returns the own profile without the password hash',
    me.status === 200 &&
      me.body?.email === email &&
      !('passwordHash' in (me.body ?? {})),
  );
  check(
    'the profile response must not be cached',
    me.headers.get('cache-control') === 'no-store',
  );
  check(
    'GET /v1/me without a token answers 401',
    (await call('GET', '/v1/me')).status === 401,
  );

  // The staff routes are a separate world: a customer's password and tokens
  // never open them. (The staff login itself is tried by hand, with a phone.)
  const staffAsCustomer = await call('POST', '/v1/staff/auth/login', {
    json: { email, password, code: '000000' },
  });
  const staffAsNobody = await call('POST', '/v1/staff/auth/login', {
    json: { email: `nobody.${Date.now()}@example.com`, password, code: '000000' },
  });
  check(
    'the staff login gives a customer and an unknown email the same 401',
    staffAsCustomer.status === 401 &&
      staffAsNobody.status === 401 &&
      staffAsCustomer.body?.message === 'Invalid email, password or code' &&
      staffAsCustomer.body?.message === staffAsNobody.body?.message,
  );
  check(
    'a customer access token is refused on GET /v1/staff/me',
    (await call('GET', '/v1/staff/me', { token: login.body.accessToken }))
      .status === 401,
  );
  check(
    'a customer access token cannot invite an Admin on POST /v1/staff/admins',
    (
      await call('POST', '/v1/staff/admins', {
        json: { email: `smoke.admin.${Date.now()}@example.com`, fullName: 'Smoke Admin' },
        token: login.body.accessToken,
      })
    ).status === 401,
  );
  // The other Admin routes refuse it too. The token is checked before the
  // ID, so any well-formed ID will do.
  const anyId = '00000000-0000-4000-8000-000000000000';
  const adminRoutes = [
    ['GET', '/v1/staff/admins'],
    ['PATCH', `/v1/staff/admins/${anyId}`, { status: 'DISABLED' }],
    ['DELETE', `/v1/staff/admins/${anyId}`],
    ['POST', `/v1/staff/admins/${anyId}/invitation`],
  ];
  const adminAnswers = [];
  for (const [method, path, json] of adminRoutes) {
    const answer = await call(method, path, {
      json,
      token: login.body.accessToken,
    });
    adminAnswers.push(answer.status);
  }
  check(
    'a customer access token cannot list, disable, remove or re-invite Admins',
    adminAnswers.every((status) => status === 401),
  );
  check(
    'a customer access token cannot read the audit log on GET /v1/staff/audit-log',
    (
      await call('GET', '/v1/staff/audit-log', {
        token: login.body.accessToken,
      })
    ).status === 401,
  );
  const salesReport = '/v1/staff/reports/sales?from=2026-11-01&to=2026-11-25';
  check(
    'a customer access token cannot read the sales report on GET /v1/staff/reports/sales',
    (await call('GET', salesReport, { token: login.body.accessToken }))
      .status === 401,
  );
  const salesExport =
    '/v1/staff/reports/sales/export?from=2026-11-01&to=2026-11-25';
  check(
    'a customer access token cannot download the sales report on GET /v1/staff/reports/sales/export',
    (await call('GET', salesExport, { token: login.body.accessToken }))
      .status === 401,
  );
  // The drill-down reports of part 15E, each for Super Users only too.
  for (const report of ['customers', 'orders', 'stock']) {
    const path = `/v1/staff/reports/${report}?from=2026-11-01&to=2026-11-25`;
    check(
      `a customer access token cannot read the ${report} report on GET /v1/staff/reports/${report}`,
      (await call('GET', path, { token: login.body.accessToken })).status ===
        401,
    );
    // And their downloads, since part 15F.
    const download = `/v1/staff/reports/${report}/export?from=2026-11-01&to=2026-11-25&format=csv`;
    check(
      `a customer access token cannot download the ${report} report on GET /v1/staff/reports/${report}/export`,
      (await call('GET', download, { token: login.body.accessToken }))
        .status === 401,
    );
  }

  // Accepting an invitation is public, but only a real link works. (A real
  // invitation is tried by hand: only a signed-in Super User can send one.)
  const madeUpInvite = await call('POST', '/v1/staff/auth/accept-invite', {
    json: { token: 'x'.repeat(43), password: 'smoke-staff-password-1', code: '123456' },
  });
  check(
    'accept-invite refuses a made-up link with 400',
    madeUpInvite.status === 400 &&
      madeUpInvite.body?.message === 'Invalid or expired invitation link',
  );
  // Opening a made-up link, or setting up an authenticator app again with
  // one, gets nothing either (ADR 0038).
  const madeUpKey = await call('POST', '/v1/staff/auth/setup-link', {
    json: { token: 'x'.repeat(43) },
  });
  const madeUpReset = await call('POST', '/v1/staff/auth/reset-authenticator', {
    json: { token: 'x'.repeat(43), password: 'smoke-staff-password-1', code: '123456' },
  });
  check(
    'setup-link and reset-authenticator refuse a made-up link with 400, and show no key',
    madeUpKey.status === 400 &&
      madeUpKey.body?.message === 'Invalid or expired invitation link' &&
      !('key' in (madeUpKey.body ?? {})) &&
      madeUpReset.status === 400 &&
      madeUpReset.body?.message === 'Invalid or expired link',
  );

  // Refused and left alone: the next check still refreshes with this token.
  check(
    'a customer refresh token is refused on the staff refresh',
    (
      await call('POST', '/v1/staff/auth/refresh', {
        json: { refreshToken: login.body.refreshToken },
      })
    ).status === 401,
  );

  // The admin console's staff session (part 12A): from the console's
  // origin, the staff refresh and sign-out use only the HttpOnly cookie, and
  // ignore a token in the body. Without the cookie, refreshing answers 401
  // and signing out 204, and both tell the browser to forget it. A failed
  // sign-in sets no cookie.
  const fromConsole = { Origin: adminOrigin() };
  const consoleRefresh = await call('POST', '/v1/staff/auth/refresh', {
    json: { refreshToken: login.body.refreshToken },
    headers: fromConsole,
  });
  const consoleLogout = await call('POST', '/v1/staff/auth/logout', {
    json: {},
    headers: fromConsole,
  });
  const consoleLogin = await call('POST', '/v1/staff/auth/login', {
    json: {
      email: `nobody.${Date.now()}@example.com`,
      password,
      code: '000000',
    },
    headers: fromConsole,
  });
  const forgetsCookie = (answer) =>
    answer.headers.get('set-cookie') ===
    'herbal_staff_refresh=; Path=/v1/staff/auth; Max-Age=0; HttpOnly; SameSite=Strict' +
      (adminOrigin().startsWith('https://') ? '; Secure' : '');
  check(
    'from the admin console, the staff refresh and sign-out use only the cookie: without one, 401 and 204, and the cookie is forgotten; a failed sign-in sets none',
    consoleRefresh.status === 401 &&
      forgetsCookie(consoleRefresh) &&
      consoleLogout.status === 204 &&
      forgetsCookie(consoleLogout) &&
      consoleLogin.status === 401 &&
      consoleLogin.headers.get('set-cookie') === null,
  );

  const refreshed = await call('POST', '/v1/auth/refresh', {
    json: { refreshToken: login.body.refreshToken },
  });
  check(
    'refresh answers 200 with a new refresh token',
    refreshed.status === 200 &&
      refreshed.body?.refreshToken !== login.body.refreshToken,
  );
  const reused = await call('POST', '/v1/auth/refresh', {
    json: { refreshToken: login.body.refreshToken },
  });
  check('reusing the old refresh token answers 401', reused.status === 401);
  check(
    'after the reuse, even the newest access token is refused',
    (await call('GET', '/v1/me', { token: refreshed.body.accessToken }))
      .status === 401,
  );

  const second = await call('POST', '/v1/auth/login', { json: { email, password } });
  const logout = await call('POST', '/v1/auth/logout', {
    json: { refreshToken: second.body.refreshToken },
  });
  check('logout answers 204', logout.status === 204);
  check(
    'after logout, the access token is refused at once',
    (await call('GET', '/v1/me', { token: second.body.accessToken })).status ===
      401,
  );

  // Rate limits. Two logouts already happened above, the customer's and the
  // admin console's (customers and staff share the limit), so the request
  // number LOGOUT_LIMIT - 1 below is the first one over the limit. Each
  // request claims a different client IP; that must not help, because no
  // proxy is trusted.
  let refused;
  for (let i = 1; i <= LOGOUT_LIMIT + 5 && !refused; i += 1) {
    const response = await call('POST', '/v1/auth/logout', {
      json: { refreshToken: 'x'.repeat(43) },
      headers: { 'X-Forwarded-For': `198.51.100.${i}` },
    });
    if (response.status === 429) {
      refused = { at: i, response };
    }
  }
  check(
    `logout is limited to ${LOGOUT_LIMIT} per minute per IP, even with a faked X-Forwarded-For`,
    refused?.at === LOGOUT_LIMIT - 1,
  );
  check(
    'the 429 says when to try again (Retry-After) and has code RATE_LIMITED',
    Number(refused?.response.headers.get('retry-after')) > 0 &&
      refused?.response.body?.code === 'RATE_LIMITED',
  );

  // A session that is still live, to prove later that a password reset ends it.
  // (It also resets this email and IP to zero failed logins.)
  const live = await call('POST', '/v1/auth/login', { json: { email, password } });

  // Brute-force protection: 5 wrong passwords are allowed, the 6th starts a block.
  const attempts = [];
  for (let i = 0; i < 6; i += 1) {
    const attempt = await call('POST', '/v1/auth/login', {
      json: { email, password: 'wrong-password-1' },
    });
    attempts.push(attempt.status);
  }
  check(
    '5 wrong passwords in a row answer 401, the 6th answers 429',
    attempts.join(',') === '401,401,401,401,401,429',
  );
  const blocked = await call('POST', '/v1/auth/login', { json: { email, password } });
  check(
    'while blocked, even the right password answers 429 (it is not even checked)',
    blocked.status === 429 && Number(blocked.headers.get('retry-after')) > 0,
  );

  // Password recovery: the same answer for every email, a link only for a
  // real account.
  const nobody = `nobody.${Date.now()}@example.com`;
  const forgotUnknown = await call('POST', '/v1/auth/forgot-password', {
    json: { email: nobody },
  });
  const forgotKnown = await call('POST', '/v1/auth/forgot-password', {
    json: { email },
  });
  check(
    'forgot-password answers 202 with the same message for known and unknown emails',
    forgotUnknown.status === 202 &&
      forgotKnown.status === 202 &&
      forgotUnknown.body?.message === forgotKnown.body?.message,
  );
  const resetToken = await emailedToken(email, 'Reset your password').catch(
    () => undefined,
  );
  check('the real account receives a reset link by email', Boolean(resetToken));
  check(
    'an unknown address receives nothing',
    ((await mailSearch(nobody, 'Reset your password')).messages ?? []).length ===
      0,
  );

  // Choosing a new password with the link.
  const reset = await call('POST', '/v1/auth/reset-password', {
    json: { token: resetToken, newPassword },
  });
  check('reset-password answers 200 with the link from the email', reset.status === 200);
  check(
    'the reset ended every session: the live access and refresh tokens are refused',
    (await call('GET', '/v1/me', { token: live.body?.accessToken })).status ===
      401 &&
      (
        await call('POST', '/v1/auth/refresh', {
          json: { refreshToken: live.body?.refreshToken },
        })
      ).status === 401,
  );
  check(
    'the reset lifted the login block: the new password works at once',
    (await call('POST', '/v1/auth/login', { json: { email, password: newPassword } }))
      .status === 200,
  );
  check(
    'the old password no longer works',
    (await call('POST', '/v1/auth/login', { json: { email, password } })).status ===
      401,
  );
  const reusedLink = await call('POST', '/v1/auth/reset-password', {
    json: { token: resetToken, newPassword: 'another-password-3' },
  });
  check('a reset link works only once', reusedLink.status === 400);
  check(
    'the owner is told by email that the password was changed',
    await waitForEmail(email, 'Your password was changed'),
  );

  // At most 5 emails an hour to one address. Register and forgot-password
  // already sent 2, so only 3 more resend requests are allowed. (The
  // "password changed" notice is not counted: nobody can request it.)
  const alreadySent = 2;
  const resends = [];
  for (let i = alreadySent; i <= EMAILS_PER_ADDRESS; i += 1) {
    const resend = await call('POST', '/v1/auth/resend-verification', {
      json: { email },
    });
    resends.push(resend.status);
  }
  check(
    `one address gets at most ${EMAILS_PER_ADDRESS} emails an hour: the next resend answers 429`,
    resends.join(',') === '202,202,202,429',
  );

  // The customer's own account (part 3C-1). The password is newPassword now.
  const mine = await call('POST', '/v1/auth/login', {
    json: { email, password: newPassword },
  });
  const renamed = await call('PATCH', '/v1/me', {
    json: { fullName: ' Smoke Renamed ', role: 'ADMIN', email: `x.${email}` },
    token: mine.body?.accessToken,
  });
  check(
    'PATCH /v1/me changes the name, trimmed, and nothing else',
    renamed.status === 200 &&
      renamed.body?.fullName === 'Smoke Renamed' &&
      renamed.body?.role === 'CUSTOMER' &&
      renamed.body?.email === email,
  );

  // A second device, to prove that a password change signs out everywhere.
  const otherDevice = await call('POST', '/v1/auth/login', {
    json: { email, password: newPassword },
  });
  const changedPassword = 'smoke-changed-password-3';
  const wrongCurrent = await call('POST', '/v1/me/password', {
    json: { currentPassword: 'not-the-password-1', newPassword: changedPassword },
    token: mine.body?.accessToken,
  });
  check(
    'changing the password with a wrong current one answers 400',
    wrongCurrent.status === 400,
  );
  const notices = ((await mailSearch(email, 'Your password was changed'))
    .messages ?? []).length;
  const changed = await call('POST', '/v1/me/password', {
    json: { currentPassword: newPassword, newPassword: changedPassword },
    token: mine.body?.accessToken,
  });
  check(
    'changing the password with the current one answers 200',
    changed.status === 200,
  );
  check(
    'the change ended every session: this device and the other one',
    (await call('GET', '/v1/me', { token: mine.body?.accessToken })).status ===
      401 &&
      (await call('GET', '/v1/me', { token: otherDevice.body?.accessToken }))
        .status === 401,
  );
  const oldOne = await call('POST', '/v1/auth/login', {
    json: { email, password: newPassword },
  });
  const one = await call('POST', '/v1/auth/login', {
    json: { email, password: changedPassword },
  });
  check(
    'after the change, only the new password signs in',
    oldOne.status === 401 && one.status === 200,
  );
  check(
    'the owner is told by email that the password was changed',
    await waitForEmail(email, 'Your password was changed', notices + 1),
  );

  // Sign out everywhere: both live sessions end, refresh tokens included.
  const two = await call('POST', '/v1/auth/login', {
    json: { email, password: changedPassword },
  });
  const everywhere = await call('DELETE', '/v1/me/sessions', {
    token: one.body?.accessToken,
  });
  check('DELETE /v1/me/sessions answers 204', everywhere.status === 204);
  check(
    'after signing out everywhere, both devices are refused, refresh included',
    (await call('GET', '/v1/me', { token: one.body?.accessToken })).status ===
      401 &&
      (await call('GET', '/v1/me', { token: two.body?.accessToken })).status ===
        401 &&
      (
        await call('POST', '/v1/auth/refresh', {
          json: { refreshToken: two.body?.refreshToken },
        })
      ).status === 401,
  );
  // Delivery addresses (part 3C-2). A fresh sign-in: every session ended above.
  const owner = await call('POST', '/v1/auth/login', {
    json: { email, password: changedPassword },
  });
  const ownerToken = owner.body?.accessToken;
  const home = {
    fullName: 'Smoke Home',
    phone: '+91 98450 12345',
    line1: '12, 3rd Cross, Indiranagar',
    city: 'Bengaluru',
    state: 'Karnataka',
    pincode: '560 038',
  };
  // A double tap: two first addresses at the same moment. The row lock makes
  // them take turns, so both are saved and exactly one is the default.
  const [firstA, firstB] = await Promise.all([
    call('POST', '/v1/me/addresses', { json: home, token: ownerToken }),
    call('POST', '/v1/me/addresses', {
      json: { ...home, line1: '14, 3rd Cross, Indiranagar' },
      token: ownerToken,
    }),
  ]);
  check(
    'two addresses added at the same moment are both saved, with exactly one default',
    firstA.status === 201 &&
      firstB.status === 201 &&
      [firstA.body?.isDefault, firstB.body?.isDefault].filter(Boolean)
        .length === 1,
  );
  check(
    'an address is saved with the phone and the PIN code cleaned',
    firstA.body?.phone === '9845012345' && firstA.body?.pincode === '560038',
  );
  const work = await call('POST', '/v1/me/addresses', {
    json: { ...home, fullName: 'Smoke Work', city: 'Mysuru', isDefault: true },
    token: ownerToken,
  });
  const listed = await call('GET', '/v1/me/addresses', { token: ownerToken });
  check(
    'a new default takes over: 3 addresses, one default, listed first',
    work.status === 201 &&
      listed.body?.addresses?.length === 3 &&
      listed.body.addresses[0].id === work.body?.id &&
      listed.body.addresses.filter((address) => address.isDefault).length ===
        1,
  );
  check(
    'an unknown state and a PIN code starting with 0 answer 400',
    (
      await call('POST', '/v1/me/addresses', {
        json: { ...home, state: 'Bangalore', pincode: '060038' },
        token: ownerToken,
      })
    ).status === 400,
  );

  // Another customer must not see, change or remove those addresses (BOLA).
  const strangerEmail = `smoke.other.${Date.now()}@example.com`;
  await call('POST', '/v1/auth/register', {
    json: { email: strangerEmail, password, fullName: 'Smoke Stranger' },
  });
  await call('POST', '/v1/auth/verify-email', {
    json: {
      token: await emailedToken(strangerEmail, 'Verify your email address'),
    },
  });
  const stranger = await call('POST', '/v1/auth/login', {
    json: { email: strangerEmail, password },
  });
  const strangerToken = stranger.body?.accessToken;
  check(
    "another customer's list is empty",
    (await call('GET', '/v1/me/addresses', { token: strangerToken })).body
      ?.addresses?.length === 0,
  );
  const workPath = `/v1/me/addresses/${work.body?.id}`;
  const strangerChange = await call('PATCH', workPath, {
    json: { city: 'Elsewhere' },
    token: strangerToken,
  });
  const strangerRemove = await call('DELETE', workPath, {
    token: strangerToken,
  });
  check(
    "another customer gets 404 when changing or removing someone else's address",
    strangerChange.status === 404 && strangerRemove.status === 404,
  );

  const changedAddress = await call('PATCH', workPath, {
    json: { city: ' Mysuru North ' },
    token: ownerToken,
  });
  check(
    'the owner changes the address: 200, and the stranger changed nothing',
    changedAddress.status === 200 &&
      changedAddress.body?.city === 'Mysuru North',
  );
  const removedDefault = await call('DELETE', workPath, { token: ownerToken });
  const remaining = await call('GET', '/v1/me/addresses', {
    token: ownerToken,
  });
  check(
    'removing the default answers 204, and another address becomes the default',
    removedDefault.status === 204 &&
      remaining.body?.addresses?.length === 2 &&
      remaining.body.addresses.filter((address) => address.isDefault)
        .length === 1 &&
      !remaining.body.addresses.some((address) => address.id === work.body?.id),
  );
  // Product categories (part 4A). Anyone may read the active ones. Staff
  // manage them, which is tried by hand with a phone.
  const shop = await call('GET', '/v1/categories');
  check(
    'GET /v1/categories is public, with only the name, slug, description and subcategories of each',
    shop.status === 200 &&
      Array.isArray(shop.body?.categories) &&
      shop.body.categories.every(
        (category) =>
          Object.keys(category).sort().join() ===
            'description,name,slug,subcategories' &&
          category.subcategories.every(
            (subcategory) =>
              Object.keys(subcategory).sort().join() ===
              'description,name,slug',
          ),
      ),
  );
  const shopSignedIn = await call('GET', '/v1/categories', {
    token: ownerToken,
  });
  check(
    'a signed-in customer gets the same category list',
    shopSignedIn.status === 200 &&
      JSON.stringify(shopSignedIn.body) === JSON.stringify(shop.body),
  );
  // Brands (part 15B): anyone may read those with a live product.
  const brandList = await call('GET', '/v1/brands');
  check(
    'GET /v1/brands is public, with only the name and slug of each',
    brandList.status === 200 &&
      Array.isArray(brandList.body?.brands) &&
      brandList.body.brands.every(
        (brand) => Object.keys(brand).sort().join() === 'name,slug',
      ),
  );
  check(
    'the staff category list without a token answers 401',
    (await call('GET', '/v1/staff/categories')).status === 401,
  );
  const categoryRoutes = [
    ['GET', '/v1/staff/categories'],
    ['POST', '/v1/staff/categories', { name: 'Smoke Category' }],
    ['PATCH', `/v1/staff/categories/${anyId}`, { isActive: true }],
    ['DELETE', `/v1/staff/categories/${anyId}`],
    ['PUT', '/v1/staff/categories/order', { ids: [anyId] }],
  ];
  const categoryAnswers = [];
  for (const [method, path, json] of categoryRoutes) {
    const answer = await call(method, path, { json, token: ownerToken });
    categoryAnswers.push(answer.status);
  }
  check(
    'a customer access token cannot list, create, change, reorder or delete categories',
    categoryAnswers.every((status) => status === 401),
  );
  // Brands (part 15A): staff only, like categories.
  const brandRoutes = [
    ['GET', '/v1/staff/brands'],
    ['POST', '/v1/staff/brands', { name: 'Smoke Brand' }],
    ['PATCH', `/v1/staff/brands/${anyId}`, { name: 'Smoke Brand' }],
    ['DELETE', `/v1/staff/brands/${anyId}`],
  ];
  const brandAnswers = [];
  for (const [method, path, json] of brandRoutes) {
    brandAnswers.push((await call(method, path, { json })).status);
    brandAnswers.push(
      (await call(method, path, { json, token: ownerToken })).status,
    );
  }
  check(
    'brands cannot be listed, created, changed or deleted without a staff token, nor with a customer one',
    brandAnswers.every((status) => status === 401),
  );
  // Products (part 4B). The shop is public: a category's page and a product's
  // page. Staff manage products, which is tried by hand with a phone.
  const missingSlug = `no-such-page-${Date.now()}`;
  const unknownCategory = await call('GET', `/v1/categories/${missingSlug}/products`);
  const unknownProduct = await call('GET', `/v1/products/${missingSlug}`);
  check(
    'an unknown category page and an unknown product page answer 404, without a token',
    unknownCategory.status === 404 &&
      unknownCategory.body?.message === 'Category not found' &&
      unknownProduct.status === 404 &&
      unknownProduct.body?.message === 'Product not found',
  );
  check(
    'a category page refuses more than 50 products at once with 400',
    (await call('GET', `/v1/categories/${missingSlug}/products?limit=51`)).status ===
      400,
  );
  // Every active category's page, its subcategories' too (part 15A), and
  // every product page they link to, show only what a shop needs: no IDs
  // and no staff fields. With an empty shop there is nothing to look at;
  // the manual test fills it.
  const categoryPages = [];
  const shownCategories = (shop.body?.categories ?? []).flatMap((category) => [
    category,
    ...(category.subcategories ?? []),
  ]);
  for (const category of shownCategories) {
    categoryPages.push(
      await call('GET', `/v1/categories/${category.slug}/products`),
    );
  }
  check(
    "each active category's page shows the category, and only the name, slug, summary, from-price and image of its products",
    categoryPages.every(
      (page) =>
        page.status === 200 &&
        Object.keys(page.body).sort().join() === 'category,nextAfter,products' &&
        Object.keys(page.body.category).sort().join() ===
          'description,name,parent,slug,subcategories' &&
        page.body.products.every(
          (product) =>
            Object.keys(product).sort().join() ===
            'fromPriceRupees,imageUrl,name,slug,summary',
        ),
    ),
  );
  // Each card with the page it links to, to compare their prices (part 4C).
  // A product shown in more than one category (part 15A) is read once.
  const productPages = [];
  const read = new Set();
  for (const page of categoryPages) {
    for (const card of page.body?.products ?? []) {
      if (read.has(card.slug)) {
        continue;
      }
      read.add(card.slug);
      productPages.push({
        card,
        page: await call('GET', `/v1/products/${card.slug}`),
      });
    }
  }
  const PAGE_FIELDS = [
    'brand',
    'category',
    'countryOfOrigin',
    'description',
    'images',
    'ingredients',
    'licenceNumber',
    'manufacturerAddress',
    'manufacturerName',
    'name',
    'slug',
    'summary',
    'type',
    'usage',
    'variants',
  ].join();
  check(
    "each product's page shows its licence and maker details, and no IDs or staff fields",
    productPages.every(
      ({ page }) =>
        page.status === 200 &&
        Object.keys(page.body).sort().join() === PAGE_FIELDS &&
        Boolean(page.body.licenceNumber && page.body.manufacturerName),
    ),
  );
  check(
    "each pack on a product's page shows only its SKU, size, prices and whether it is in stock, and never a price above its MRP",
    productPages.every(({ page }) =>
      (page.body?.variants ?? []).every(
        (pack) =>
          Object.keys(pack).sort().join() ===
            'inStock,mrpRupees,priceRupees,quantity,sku,unit' &&
          typeof pack.inStock === 'boolean' &&
          pack.priceRupees <= pack.mrpRupees,
      ),
    ),
  );
  check(
    "each card's from-price is the lowest price on the product's page, or null without a pack on sale",
    productPages.every(({ card, page }) => {
      const prices = (page.body?.variants ?? []).map((pack) => pack.priceRupees);
      const lowest = prices.length > 0 ? Math.min(...prices) : null;
      return card.fromPriceRupees === lowest;
    }),
  );
  // Images (part 4D): a live product has at least one, each shown by the
  // addresses of its two files, never by an ID or a file key.
  check(
    "each product's page shows at least one image, each with only its addresses, size and description",
    productPages.every(({ page }) => {
      const images = page.body?.images ?? [];
      return (
        images.length > 0 &&
        images.every(
          (image) =>
            Object.keys(image).sort().join() ===
              'altText,height,thumbnailUrl,url,width' &&
            typeof image.altText === 'string' &&
            image.altText.length > 0 &&
            /^https?:\/\/.+\.webp$/.test(image.url) &&
            /^https?:\/\/.+\.webp$/.test(image.thumbnailUrl),
        )
      );
    }),
  );
  check(
    "each card's image is the small file of the main photo on its product's page",
    productPages.every(
      ({ card, page }) => card.imageUrl === page.body?.images?.[0]?.thumbnailUrl,
    ),
  );
  // Every image file in the shop, large and small, as a browser would ask.
  const imageFiles = [];
  for (const { page } of productPages) {
    for (const image of page.body?.images ?? []) {
      for (const url of [image.url, image.thumbnailUrl]) {
        const response = await fetch(url);
        await response.arrayBuffer();
        imageFiles.push(response);
      }
    }
  }
  check(
    'every image file is served as WebP, and other sites may show it',
    imageFiles.every(
      (response) =>
        response.status === 200 &&
        response.headers.get('content-type') === 'image/webp' &&
        response.headers.get('cross-origin-resource-policy') === 'cross-origin',
    ),
  );
  // The folders are never listed. Like any address outside /v1, one that
  // does not exist answers a plain 404 page, not JSON.
  const mediaFolders = [];
  for (const folder of ['/media/', '/media/products/']) {
    const response = await fetch(API + folder);
    await response.arrayBuffer();
    mediaFolders.push(response.status);
  }
  check(
    'the image folders are never listed',
    mediaFolders.every((status) => status === 404),
  );
  // Search (part 11): anyone may search the shop, by words and filters.
  // Words of 1 letter, relevance without words, and a lowest price above
  // the highest are refused.
  const searchRefusals = [];
  for (const [query, field] of [
    ['q=a', 'q'],
    ['sort=relevance', 'sort'],
    ['minPriceRupees=500&maxPriceRupees=100', 'minPriceRupees'],
    ['limit=51', 'limit'],
  ]) {
    const answer = await call('GET', `/v1/products?${query}`);
    searchRefusals.push(
      answer.status === 400 && answer.body?.errors?.[0]?.field === field,
    );
  }
  check(
    'the search refuses 1-letter words, relevance without words, a lowest price above the highest, and more than 50 at once (400)',
    searchRefusals.every(Boolean),
  );
  // Every live product, page by page, as the search lists it without words.
  const searched = [];
  let searchPages = 0;
  let searchTotal = 0;
  for (let page = 1; page && searchPages < 100; searchPages += 1) {
    const answer = await call('GET', `/v1/products?limit=50&page=${page}`);
    searched.push(...(answer.body?.products ?? []));
    searchTotal = answer.body?.total ?? -1;
    page = answer.status === 200 ? answer.body.nextPage : null;
  }
  const firstOutOfStock = searched.findIndex((product) => !product.inStock);
  const shopCards = new Map(
    productPages.map(({ card, page }) => [card.slug, { card, page }]),
  );
  check(
    'searching without words lists every live product once, each with only its name, slug, summary, from-price, image and whether it is in stock, those in stock first',
    searchTotal === searched.length &&
      new Set(searched.map((product) => product.slug)).size ===
        searched.length &&
      searched.every(
        (product) =>
          Object.keys(product).sort().join() ===
            'fromPriceRupees,imageUrl,inStock,name,slug,summary' &&
          typeof product.inStock === 'boolean',
      ) &&
      (firstOutOfStock === -1 ||
        searched.slice(firstOutOfStock).every((product) => !product.inStock)) &&
      [...shopCards.keys()].every((slug) =>
        searched.some((product) => product.slug === slug),
      ),
  );
  check(
    "each product's search card has the same from-price and image as its category card, and is in stock exactly when a pack on its page is",
    searched.every((product) => {
      const shown = shopCards.get(product.slug);
      return (
        !shown ||
        (product.fromPriceRupees === shown.card.fromPriceRupees &&
          product.imageUrl === shown.card.imageUrl &&
          product.inStock ===
            (shown.page.body?.variants ?? []).some((pack) => pack.inStock))
      );
    }),
  );
  // A live product is found by part of the longest word in its name, and
  // by that word with a letter missing. With an empty shop there is
  // nothing to find.
  const named = productPages
    .map(({ card }) => ({
      slug: card.slug,
      word: card.name
        .toLowerCase()
        .split(/[^a-z]+/)
        .sort((a, b) => b.length - a.length)[0],
    }))
    .find(({ word }) => word && word.length >= 8);
  const foundBy = async (words) =>
    (
      await call('GET', `/v1/products?limit=50&q=${encodeURIComponent(words)}`)
    ).body?.products?.some((product) => product.slug === named.slug) ?? false;
  check(
    'a live product is found by the start of a word in its name, and by the word with a typo',
    !named ||
      ((await foundBy(named.word.slice(0, 5))) &&
        (await foundBy(named.word.slice(0, -2) + named.word.slice(-1)))),
  );
  // The filters: a category, a brand, a type, and a price. A brand no
  // product has finds nothing, even with an empty shop.
  const noBrand = await call(
    'GET',
    '/v1/products?limit=50&brand=no-such-brand',
  );
  const filterChecks = [noBrand.status === 200 && noBrand.body.total === 0];
  const [firstShown] = productPages;
  if (firstShown) {
    const categorySlug = categoryPages.find((page) =>
      page.body.products.some(
        (product) => product.slug === firstShown.card.slug,
      ),
    ).body.category.slug;
    const inCategory = await call(
      'GET',
      `/v1/products?limit=50&category=${categorySlug}`,
    );
    const ofType = await call(
      'GET',
      `/v1/products?limit=50&type=${firstShown.page.body.type}`,
    );
    const price = firstShown.card.fromPriceRupees;
    const atPrice =
      price === null
        ? null
        : await call(
            'GET',
            `/v1/products?limit=50&minPriceRupees=${price}&maxPriceRupees=${price}`,
          );
    // The category's page, and for a top category its subcategories'
    // pages: its filter finds their products too (part 15A).
    const related = categoryPages.filter(
      (page) =>
        page.body.category.slug === categorySlug ||
        page.body.category.parent?.slug === categorySlug,
    );
    // A product with a brand (part 15B) is found by the brand, and by the
    // brand's name in the search words.
    const brand = firstShown.page.body.brand;
    const ofBrand = brand
      ? await call('GET', `/v1/products?limit=50&brand=${brand.slug}`)
      : null;
    const byBrandName = brand
      ? await call(
          'GET',
          `/v1/products?limit=50&q=${encodeURIComponent(brand.name)}`,
        )
      : null;
    filterChecks.push(
      inCategory.body.products.some((p) => p.slug === firstShown.card.slug) &&
        (related.some((page) => page.body.nextAfter !== null) ||
          inCategory.body.products.every((p) =>
            related.some((page) =>
              page.body.products.some((shown) => shown.slug === p.slug),
            ),
          )),
      ofBrand === null ||
        (brandList.body.brands.some((b) => b.slug === brand.slug) &&
          ofBrand.body.products.some((p) => p.slug === firstShown.card.slug) &&
          ofBrand.body.products.every(
            (p) =>
              !shopCards.has(p.slug) ||
              shopCards.get(p.slug).page.body.brand?.slug === brand.slug,
          )),
      byBrandName === null ||
        brand.name.trim().length < 2 ||
        byBrandName.body.products.some((p) => p.slug === firstShown.card.slug),
      ofType.body.products.some((p) => p.slug === firstShown.card.slug) &&
        ofType.body.products.every(
          (p) =>
            !shopCards.has(p.slug) ||
            shopCards.get(p.slug).page.body.type === firstShown.page.body.type,
        ),
      atPrice === null ||
        (atPrice.body.products.some((p) => p.slug === firstShown.card.slug) &&
          atPrice.body.products.every((p) => p.fromPriceRupees === price)),
    );
  }
  check(
    "filtering by a product's category, brand, type or from-price finds it, and only products that match, and its brand's name finds it",
    filterChecks.every(Boolean),
  );
  const productRoutes = [
    ['GET', '/v1/staff/products'],
    ['GET', '/v1/staff/products?q=ashwa'],
    ['GET', `/v1/staff/products/${anyId}`],
    ['GET', `/v1/staff/products/order?categoryId=${anyId}`],
    ['PUT', '/v1/staff/products/order', { categoryId: anyId, ids: [anyId] }],
    ['POST', '/v1/staff/products', { categoryId: anyId, name: 'Smoke Product' }],
    ['PATCH', `/v1/staff/products/${anyId}`, { name: 'Smoke Product' }],
    ['DELETE', `/v1/staff/products/${anyId}`],
  ];
  const productAnswers = [];
  for (const [method, path, json] of productRoutes) {
    const answer = await call(method, path, { json, token: ownerToken });
    productAnswers.push(answer.status);
  }
  check(
    'a customer access token cannot list, search, read, create, change, reorder or delete products',
    productAnswers.every((status) => status === 401),
  );

  // Pack sizes and prices (part 4C) are for staff only too.
  const packRoutes = [
    ['GET', `/v1/staff/products/${anyId}/variants`],
    [
      'POST',
      `/v1/staff/products/${anyId}/variants`,
      { sku: 'SMOKE-1', quantity: 1, unit: 'PIECES', mrpRupees: 100, priceRupees: 100 },
    ],
    ['PATCH', `/v1/staff/variants/${anyId}`, { priceRupees: 100 }],
    ['DELETE', `/v1/staff/variants/${anyId}`],
    ['PUT', `/v1/staff/products/${anyId}/variants/order`, { ids: [anyId] }],
  ];
  const packAnswers = [];
  for (const [method, path, json] of packRoutes) {
    const answer = await call(method, path, { json, token: ownerToken });
    packAnswers.push(answer.status);
  }
  check(
    'a customer access token cannot list, add, change, reorder or delete pack sizes',
    packAnswers.every((status) => status === 401),
  );

  // Images (part 4D) are for staff only too.
  const imageRoutes = [
    ['GET', `/v1/staff/products/${anyId}/images`],
    ['POST', `/v1/staff/products/${anyId}/images`, { altText: 'Smoke' }],
    ['PATCH', `/v1/staff/images/${anyId}`, { altText: 'Smoke' }],
    ['DELETE', `/v1/staff/images/${anyId}`],
    ['PUT', `/v1/staff/products/${anyId}/images/order`, { ids: [anyId] }],
  ];
  const imageAnswers = [];
  for (const [method, path, json] of imageRoutes) {
    const answer = await call(method, path, { json, token: ownerToken });
    imageAnswers.push(answer.status);
  }
  check(
    'a customer access token cannot list, upload, change, reorder or delete images',
    imageAnswers.every((status) => status === 401),
  );

  // Stock (part 5) is for staff only too: customers see only "in stock".
  const stockRoutes = [
    ['GET', `/v1/staff/variants/${anyId}/batches`],
    [
      'POST',
      `/v1/staff/variants/${anyId}/batches`,
      { batchNumber: 'SMOKE1', manufacturedOn: '2026-01-01', expiresOn: '2030-01-01', quantity: 1 },
    ],
    ['PATCH', `/v1/staff/batches/${anyId}`, { batchNumber: 'SMOKE2' }],
    ['GET', `/v1/staff/batches/${anyId}/movements`],
    ['POST', `/v1/staff/batches/${anyId}/movements`, { change: 1, reason: 'RECEIVED' }],
    // Since part 12D: the Stock page, and a count of a batch's shelf.
    ['GET', '/v1/staff/stock'],
    ['POST', `/v1/staff/batches/${anyId}/count`, { counted: 1, onShelf: 1 }],
  ];
  const stockAnswers = [];
  for (const [method, path, json] of stockRoutes) {
    const answer = await call(method, path, { json, token: ownerToken });
    stockAnswers.push(answer.status);
  }
  check(
    'a customer access token cannot see or change stock',
    stockAnswers.every((status) => status === 401),
  );

  // The cart (part 6): each customer's own, found by the token alone.
  const cartPath = '/v1/me/cart';
  const freshCart = await call('GET', cartPath, { token: strangerToken });
  check(
    'a cart needs a customer token, and a new customer has an empty one',
    (await call('GET', cartPath)).status === 401 &&
      freshCart.status === 200 &&
      Object.keys(freshCart.body).sort().join() ===
        'items,mrpTotalRupees,packs,subtotalRupees' &&
      freshCart.body.items.length === 0 &&
      freshCart.body.subtotalRupees === 0,
  );
  const missingPackPath = `${cartPath}/items/SMOKE-NO-SUCH-PACK`;
  const missingPack = await call('PUT', missingPackPath, {
    json: { packs: 1 },
    token: strangerToken,
  });
  const fivePacks = await call('PUT', missingPackPath, {
    json: { packs: 5 },
    token: strangerToken,
  });
  check(
    'the cart refuses an unknown pack size (404) and more than 4 packs (400)',
    missingPack.status === 404 && fivePacks.status === 400,
  );
  // A pack in stock in the shop goes into one customer's cart, and only
  // there. With nothing in stock there is nothing to add: the manual test
  // fills the shop.
  const packInStock = productPages
    .flatMap(({ page }) => page.body?.variants ?? [])
    .find((pack) => pack.inStock);
  let added;
  let otherCart;
  let removed;
  let afterRemove;
  if (packInStock) {
    const itemPath = `${cartPath}/items/${encodeURIComponent(packInStock.sku)}`;
    added = await call('PUT', itemPath, {
      json: { packs: 1 },
      token: strangerToken,
    });
    otherCart = await call('GET', cartPath, { token: ownerToken });
    removed = await call('DELETE', itemPath, { token: strangerToken });
    afterRemove = await call('GET', cartPath, { token: strangerToken });
  }
  const line = added?.body?.items?.[0];
  check(
    "a pack in stock goes into the cart: its line shows the product, the pack's SKU, size, today's price and status, and no IDs",
    !packInStock ||
      (added.status === 200 &&
        added.body.items.length === 1 &&
        Object.keys(line).sort().join() ===
          'lineTotalRupees,mrpRupees,packs,priceRupees,product,quantity,sku,status,unit' &&
        Object.keys(line.product).sort().join() === 'imageUrl,name,slug' &&
        line.sku === packInStock.sku &&
        line.priceRupees === packInStock.priceRupees &&
        line.status === 'AVAILABLE' &&
        added.body.subtotalRupees === packInStock.priceRupees),
  );
  const emptied = await call('DELETE', cartPath, { token: strangerToken });
  check(
    "another customer's cart stays empty, and removing a pack or emptying the cart answers 204",
    emptied.status === 204 &&
      (!packInStock ||
        (otherCart.body?.items?.length === 0 &&
          removed.status === 204 &&
          afterRemove.body?.items?.length === 0)),
  );

  // Orders (part 7): from the customer's own cart, to one of their own
  // addresses. With a pack in stock, one order is placed and cancelled,
  // which gives its stock back at once.
  const ordersPath = '/v1/me/orders';
  const ownerAddressId = remaining.body?.addresses?.[0]?.id;
  const emptyCheckout = await call('GET', '/v1/me/checkout', {
    token: ownerToken,
  });
  const emptyOrder = await call('POST', ordersPath, {
    json: { addressId: ownerAddressId, totalRupees: 100 },
    token: ownerToken,
    headers: { 'Idempotency-Key': randomUUID() },
  });
  check(
    'checkout needs a customer token, and an empty cart can be neither checked out nor ordered',
    (await call('GET', '/v1/me/checkout')).status === 401 &&
      emptyCheckout.status === 409 &&
      emptyCheckout.body?.message === 'The cart is empty.' &&
      emptyOrder.status === 409 &&
      emptyOrder.body?.message === 'The cart is empty.',
  );
  const noKey = await call('POST', ordersPath, {
    json: { addressId: ownerAddressId, totalRupees: 100 },
    token: ownerToken,
  });
  const badOrder = await call('POST', ordersPath, {
    json: { addressId: 'home', totalRupees: '100' },
    token: ownerToken,
    headers: { 'Idempotency-Key': randomUUID() },
  });
  check(
    'placing an order needs an Idempotency-Key and a valid body (400)',
    noKey.status === 400 &&
      noKey.body?.errors?.[0]?.field === 'Idempotency-Key' &&
      badOrder.status === 400,
  );
  let quote;
  let placed;
  let replayed;
  let cartAfter;
  let orderList;
  let strangerView;
  let cancelled;
  let cancelledAgain;
  let cancelEmail;
  let packAgain;
  let payment;
  let paymentAgain;
  let strangerPayment;
  let wrongConfirm;
  let badConfirm;
  let unpaidView;
  let paymentAfterCancel;
  let returnPhoto;
  let strangerReturnPhoto;
  let returnAsked;
  let strangerReturn;
  let returnWithoutPhotos;
  let returnsSeen;
  if (packInStock) {
    await call(
      'PUT',
      `${cartPath}/items/${encodeURIComponent(packInStock.sku)}`,
      { json: { packs: 1 }, token: ownerToken },
    );
    quote = await call('GET', '/v1/me/checkout', { token: ownerToken });
    const order = {
      json: { addressId: ownerAddressId, totalRupees: quote.body?.totalRupees },
      token: ownerToken,
      headers: { 'Idempotency-Key': randomUUID() },
    };
    placed = await call('POST', ordersPath, order);
    replayed = await call('POST', ordersPath, order);
    cartAfter = await call('GET', cartPath, { token: ownerToken });
    orderList = await call('GET', ordersPath, { token: ownerToken });
    const orderPath = `${ordersPath}/${placed.body?.id}`;
    strangerView = await call('GET', orderPath, { token: strangerToken });
    // Paying (part 8) starts in Razorpay's test mode. Paying itself needs a
    // person on Razorpay's payment page: pnpm api:pay-test.
    const payPath = `${orderPath}/payment`;
    if (!WITHOUT_RAZORPAY) {
      payment = await call('POST', payPath, { token: ownerToken });
      paymentAgain = await call('POST', payPath, { token: ownerToken });
    }
    strangerPayment = await call('POST', payPath, { token: strangerToken });
    wrongConfirm = await call('POST', `${payPath}/confirm`, {
      json: {
        razorpayPaymentId: 'pay_SmokeNotReal01',
        razorpaySignature: '0'.repeat(64),
      },
      token: ownerToken,
    });
    badConfirm = await call('POST', `${payPath}/confirm`, {
      json: {},
      token: ownerToken,
    });
    unpaidView = await call('GET', orderPath, { token: ownerToken });
    cancelled = await call('POST', `${orderPath}/cancel`, {
      token: ownerToken,
    });
    cancelledAgain = await call('POST', `${orderPath}/cancel`, {
      token: ownerToken,
    });
    // The email that tells of it is sent at once (part 10), not by the job
    // that runs every minute.
    cancelEmail = await waitForEmail(
      email,
      `Your order ${placed.body?.reference} is cancelled`,
    );
    paymentAfterCancel = await call('POST', payPath, { token: ownerToken });
    // Returns (part 16A): only a delivered order's packs come back, so the
    // cancelled order refuses a photo, before reading it, and a return.
    // Anyone else's order answers 404, as for none.
    const notAPhoto = { type: 'image/jpeg', data: Buffer.from('not a photo') };
    const photosPath = `${orderPath}/return-photos`;
    returnPhoto = await call('POST', photosPath, {
      raw: notAPhoto,
      token: ownerToken,
    });
    strangerReturnPhoto = await call('POST', photosPath, {
      raw: notAPhoto,
      token: strangerToken,
    });
    const asking = {
      reason: 'DAMAGED',
      note: 'Smoke test: the pack arrived crushed.',
      lines: [{ sku: packInStock.sku, packs: 1 }],
      photoIds: [randomUUID()],
    };
    returnAsked = await call('POST', `${orderPath}/returns`, {
      json: asking,
      token: ownerToken,
    });
    strangerReturn = await call('POST', `${orderPath}/returns`, {
      json: asking,
      token: strangerToken,
    });
    returnWithoutPhotos = await call('POST', `${orderPath}/returns`, {
      json: { ...asking, photoIds: [] },
      token: ownerToken,
    });
    returnsSeen = await call('GET', orderPath, { token: ownerToken });
    const { card } = productPages.find(({ page }) =>
      (page.body?.variants ?? []).some((pack) => pack === packInStock),
    );
    packAgain = (
      await call('GET', `/v1/products/${card.slug}`)
    ).body?.variants?.find((pack) => pack.sku === packInStock.sku);
  }
  const holdMinutes = placed
    ? (new Date(placed.body?.holdExpiresAt) -
        new Date(placed.body?.createdAt)) /
      60_000
    : 0;
  check(
    "an order is placed at the checkout's total: 201, waiting for payment for 15 minutes, its lines without IDs, and the cart emptied",
    !packInStock ||
      (quote.status === 200 &&
        placed.status === 201 &&
        placed.body.status === 'PENDING_PAYMENT' &&
        /^[A-HJ-NP-Z2-9]{10}$/.test(placed.body.reference) &&
        placed.body.totalRupees === quote.body.totalRupees &&
        Math.abs(holdMinutes - 15) < 1 &&
        placed.body.items.length === 1 &&
        Object.keys(placed.body.items[0]).sort().join() ===
          'gstRate,gstRupees,lineTotalRupees,mrpRupees,packs,priceRupees,productName,quantity,sku,unit' &&
        cartAfter.body?.items?.length === 0),
  );
  check(
    'the same Idempotency-Key answers the same order, which only its owner can list, with its first product, and see',
    !packInStock ||
      (replayed.status === 201 &&
        replayed.body.id === placed.body.id &&
        orderList.body?.orders?.[0]?.id === placed.body.id &&
        orderList.body.orders[0].firstProductName ===
          placed.body.items[0].productName &&
        orderList.body.orders[0].moreProducts ===
          new Set(placed.body.items.map((item) => item.productName)).size - 1 &&
        strangerView.status === 404),
  );
  check(
    'cancelling gives the stock back: 200 and CANCELLED, then 409 as it can no longer be cancelled, and the pack is in stock again',
    !packInStock ||
      (cancelled.status === 200 &&
        cancelled.body.status === 'CANCELLED' &&
        cancelledAgain.status === 409 &&
        cancelledAgain.body?.message ===
          'This order can no longer be cancelled.' &&
        packAgain?.inStock === true),
  );
  check(
    'the customer is emailed at once that the order is cancelled',
    !packInStock || cancelEmail === true,
  );
  check(
    'only a delivered order can be returned: the cancelled one refuses a return photo and a return with 409',
    !packInStock ||
      (returnPhoto.status === 409 &&
        returnPhoto.body?.message ===
          'Only a delivered order can be returned.' &&
        returnAsked.status === 409 &&
        returnAsked.body?.message ===
          'Only a delivered order can be returned.'),
  );
  check(
    "another customer gets 404 for a return photo or a return of someone else's order",
    !packInStock ||
      (strangerReturnPhoto.status === 404 && strangerReturn.status === 404),
  );
  check(
    'a return without photos is refused with 400, and the order shows no returns and no day to return by',
    !packInStock ||
      (returnWithoutPhotos.status === 400 &&
        Array.isArray(returnsSeen.body?.returns) &&
        returnsSeen.body.returns.length === 0 &&
        returnsSeen.body.returnUntil === null),
  );
  const startingToPay =
    'starting to pay answers 200 in rupees only, with a Razorpay test key, and the same Razorpay order every time';
  if (WITHOUT_RAZORPAY) {
    skip(startingToPay, 'Razorpay is never called on GitHub');
  } else {
    check(
      startingToPay,
      !packInStock ||
        (payment.status === 200 &&
          Object.keys(payment.body).sort().join() ===
            'holdExpiresAt,razorpayKeyId,razorpayOrderId,reference,totalRupees' &&
          payment.body.razorpayKeyId.startsWith('rzp_test_') &&
          /^order_[A-Za-z0-9]+$/.test(payment.body.razorpayOrderId) &&
          payment.body.reference === placed.body?.reference &&
          payment.body.totalRupees === placed.body?.totalRupees &&
          paymentAgain.status === 200 &&
          paymentAgain.body?.razorpayOrderId === payment.body.razorpayOrderId),
    );
  }
  // Without Razorpay no payment was started, so a confirmation is refused
  // as too early, and the order shows no payment yet.
  check(
    WITHOUT_RAZORPAY
      ? "only the order's owner can pay for it (404), a missing confirmation is refused (400), and one before paying started (409)"
      : "only the order's owner can pay for it (404), and a wrong or missing confirmation is refused (400)",
    !packInStock ||
      (strangerPayment.status === 404 &&
        (WITHOUT_RAZORPAY
          ? wrongConfirm.status === 409
          : wrongConfirm.status === 400 &&
            wrongConfirm.body?.message ===
              'The payment could not be verified.') &&
        badConfirm.status === 400),
  );
  check(
    WITHOUT_RAZORPAY
      ? 'an order shows no payment before paying starts, and once cancelled it can no longer be paid (409)'
      : 'an order shows its payment, unpaid and with no refunds or Razorpay IDs, and once cancelled it can no longer be paid (409)',
    !packInStock ||
      ((WITHOUT_RAZORPAY
        ? unpaidView.body?.payment === null
        : Object.keys(unpaidView.body?.payment ?? {})
            .sort()
            .join() === 'paidAt,refunds' &&
          unpaidView.body.payment.paidAt === null &&
          unpaidView.body.payment.refunds.length === 0) &&
        paymentAfterCancel.status === 409 &&
        paymentAfterCancel.body?.message ===
          'Only an order waiting for payment can be paid.'),
  );

  // Razorpay's webhooks (part 8): only a body signed with the webhook secret,
  // exactly as it was signed, is taken. One the API has no use for, or about
  // a refund it doesn't know, changes nothing.
  const unused = JSON.stringify({ event: 'smoke.test', payload: {} });
  const unknownRefund = JSON.stringify({
    event: 'refund.processed',
    payload: {
      refund: {
        entity: {
          id: 'rfnd_SmokeNotReal01',
          receipt: null,
          status: 'processed',
        },
      },
    },
  });
  const unsigned = await webhook(unused);
  const wronglySigned = await webhook(unused, '0'.repeat(64));
  const respaced = await webhook(
    JSON.stringify(JSON.parse(unused), null, 2),
    razorpaySignature(unused),
  );
  const signedUnused = await webhook(unused, razorpaySignature(unused));
  const signedRefund = await webhook(
    unknownRefund,
    razorpaySignature(unknownRefund),
  );
  check(
    'a webhook without a signature, with a wrong one, or re-spaced after signing is refused (400)',
    unsigned.status === 400 &&
      unsigned.body?.message === 'The webhook could not be verified.' &&
      wronglySigned.status === 400 &&
      respaced.status === 400,
  );
  check(
    'a webhook signed with the webhook secret is taken (200), even an event the API has no use for, or about a refund it does not know',
    signedUnused.status === 200 && signedRefund.status === 200,
  );

  // Orders for staff (part 9): staff take an order through its steps, which
  // is tried by hand with a phone. Its customer sees how far it has come.
  const steps = ['packedAt', 'shippedAt', 'courierName', 'trackingNumber', 'deliveredAt'];
  check(
    'an order shows its customer how far it has come: not packed, shipped or delivered yet, so no courier or tracking number',
    !packInStock || steps.every((step) => unpaidView.body?.[step] === null),
  );
  const staffOrderRoutes = [
    ['GET', '/v1/staff/orders'],
    ['GET', `/v1/staff/orders/${anyId}`],
    ['POST', `/v1/staff/orders/${anyId}/packed`],
    [
      'POST',
      `/v1/staff/orders/${anyId}/shipped`,
      { courierName: 'Smoke Courier', trackingNumber: 'SMOKE1234' },
    ],
    ['PATCH', `/v1/staff/orders/${anyId}/shipment`, { trackingNumber: 'SMOKE1234' }],
    ['POST', `/v1/staff/orders/${anyId}/delivered`],
    ['POST', `/v1/staff/orders/${anyId}/cancel`],
    ['GET', '/v1/staff/refunds'],
    ['POST', `/v1/staff/refunds/${anyId}/given-back`, { note: 'Smoke note' }],
  ];
  // The customer's token still works on their own orders, so each 401 below
  // is a staff route refusing it.
  const ownOrders = await call('GET', ordersPath, { token: ownerToken });
  const staffOrderAnswers = [];
  for (const [method, path, json] of staffOrderRoutes) {
    const withoutToken = await call(method, path, { json });
    const asCustomer = await call(method, path, { json, token: ownerToken });
    staffOrderAnswers.push(withoutToken.status, asCustomer.status);
  }
  check(
    'without a token, or with a customer access token, no one sees orders or refunds as staff, packs, ships, delivers or cancels an order, or marks a refund given back by hand (401)',
    ownOrders.status === 200 &&
      staffOrderAnswers.every((status) => status === 401),
  );

  // Returns for staff (part 16B): staff accept or refuse a return, book its
  // pickup and check what arrived, and a Super User gives its money back,
  // which is tried by hand with a phone. None of it is a customer's.
  const staffReturnRoutes = [
    ['GET', '/v1/staff/returns'],
    ['GET', `/v1/staff/returns/${anyId}`],
    ['GET', `/v1/staff/returns/${anyId}/photos/1`],
    ['POST', `/v1/staff/returns/${anyId}/accept`],
    ['POST', `/v1/staff/returns/${anyId}/refuse`, { reason: 'Smoke reason' }],
    [
      'POST',
      `/v1/staff/returns/${anyId}/pickup`,
      { courierName: 'Smoke Courier', trackingNumber: 'SMOKE1234' },
    ],
    [
      'PATCH',
      `/v1/staff/returns/${anyId}/pickup`,
      { trackingNumber: 'SMOKE1234' },
    ],
    [
      'POST',
      `/v1/staff/returns/${anyId}/received`,
      { lines: [{ sku: 'SMOKE-1', arrivedPacks: 1 }] },
    ],
    ['POST', `/v1/staff/returns/${anyId}/refund`],
  ];
  const staffReturnAnswers = [];
  for (const [method, path, json] of staffReturnRoutes) {
    const withoutToken = await call(method, path, { json });
    const asCustomer = await call(method, path, { json, token: ownerToken });
    staffReturnAnswers.push(withoutToken.status, asCustomer.status);
  }
  check(
    "without a token, or with a customer access token, no one sees returns or their photos as staff, accepts, refuses, books a pickup, checks what arrived or gives a return's money back (401)",
    staffReturnAnswers.every((status) => status === 401),
  );

  // Customers for staff (part 17A): staff find a customer and see their
  // account and orders, and a Super User disables or enables it, which is
  // tried by hand. None of it is a customer's.
  const staffCustomerRoutes = [
    ['GET', '/v1/staff/customers?q=smoke'],
    ['GET', `/v1/staff/customers/${anyId}`],
    [
      'PATCH',
      `/v1/staff/customers/${anyId}`,
      { status: 'DISABLED', reason: 'Smoke reason' },
    ],
    ['GET', `/v1/staff/orders?customer=${anyId}`],
  ];
  const staffCustomerAnswers = [];
  for (const [method, path, json] of staffCustomerRoutes) {
    const withoutToken = await call(method, path, { json });
    const asCustomer = await call(method, path, { json, token: ownerToken });
    staffCustomerAnswers.push(withoutToken.status, asCustomer.status);
  }
  check(
    "without a token, or with a customer access token, no one finds customers, sees an account or a customer's orders as staff, or disables or enables an account (401)",
    staffCustomerAnswers.every((status) => status === 401),
  );

  // Support requests (part 18A): a customer asks, and only they see it.
  // Staff replies are tried by hand. Deleting the account below deletes it.
  const askedHelp = await call('POST', '/v1/me/tickets', {
    token: ownerToken,
    json: {
      topic: 'OTHER',
      subject: 'Smoke question',
      message: 'Do you deliver to Leh?',
    },
  });
  const ticket = askedHelp.body;
  check(
    'a customer opens a support request (201): its S- reference, open, with their message',
    askedHelp.status === 201 &&
      /^S-[A-Z2-9]{8}$/.test(ticket?.reference ?? '') &&
      ticket?.status === 'OPEN' &&
      ticket?.messages?.length === 1 &&
      ticket.messages[0].fromStaff === false,
  );
  const notTheirOrder = await call('POST', '/v1/me/tickets', {
    token: ownerToken,
    json: {
      topic: 'ORDER',
      orderId: anyId,
      subject: 'Smoke question',
      message: 'Where is it?',
    },
  });
  check(
    "a request about an order that is not the customer's is refused (400), as is a blank message",
    notTheirOrder.status === 400 &&
      (
        await call('POST', `/v1/me/tickets/${ticket?.id}/messages`, {
          token: ownerToken,
          json: { message: '   ' },
        })
      ).status === 400,
  );
  const repliedHelp = await call(
    'POST',
    `/v1/me/tickets/${ticket?.id}/messages`,
    { token: ownerToken, json: { message: 'It is for Leh, Ladakh.' } },
  );
  const ownTickets = await call('GET', '/v1/me/tickets', {
    token: ownerToken,
  });
  check(
    'the customer adds a message (201), and lists the request',
    repliedHelp.status === 201 &&
      repliedHelp.body?.messages?.length === 2 &&
      ownTickets.body?.tickets?.[0]?.id === ticket?.id,
  );
  check(
    "another customer gets 404 for someone else's request, and an empty list",
    (
      await call('GET', `/v1/me/tickets/${ticket?.id}`, {
        token: strangerToken,
      })
    ).status === 404 &&
      (
        await call('POST', `/v1/me/tickets/${ticket?.id}/messages`, {
          token: strangerToken,
          json: { message: 'Hello' },
        })
      ).status === 404 &&
      (await call('GET', '/v1/me/tickets', { token: strangerToken })).body
        ?.tickets?.length === 0,
  );
  const staffTicketRoutes = [
    ['GET', '/v1/staff/tickets?status=OPEN'],
    ['GET', `/v1/staff/tickets/${anyId}`],
    ['POST', `/v1/staff/tickets/${anyId}/messages`, { message: 'Hi' }],
    ['POST', `/v1/staff/tickets/${anyId}/resolve`],
  ];
  const staffTicketAnswers = [];
  for (const [method, path, json] of staffTicketRoutes) {
    const withoutToken = await call(method, path, { json });
    const asCustomer = await call(method, path, { json, token: ownerToken });
    staffTicketAnswers.push(withoutToken.status, asCustomer.status);
  }
  check(
    'without a token, or with a customer access token, no one reads, replies to or resolves support requests as staff (401)',
    staffTicketAnswers.every((status) => status === 401),
  );

  // In-app notifications (part 18B): the customer's order steps and the
  // shop's replies, counted as new until they open them.
  const feed = await call('GET', '/v1/me/notifications', {
    token: ownerToken,
  });
  const cancelStep = feed.body?.notifications?.find(
    (item) =>
      item.kind === 'ORDER_CANCELLED' && item.order?.id === placed?.body?.id,
  );
  check(
    'a customer lists their notifications (200): with a pack in stock, the cancelled order among them, new and counted',
    feed.status === 200 &&
      Array.isArray(feed.body?.notifications) &&
      (!packInStock || (cancelStep?.unread === true && feed.body.unread >= 1)),
  );
  const newest = feed.body?.notifications?.[0]?.at;
  const markedSeen = await call('POST', '/v1/me/notifications/seen', {
    token: ownerToken,
    json: newest ? { upTo: newest } : {},
  });
  check(
    'opening them marks them seen (200), none new after, and a time that is not one is refused (400)',
    markedSeen.status === 200 &&
      markedSeen.body?.unread === 0 &&
      (
        await call('GET', '/v1/me/notifications/unread', {
          token: ownerToken,
        })
      ).body?.unread === 0 &&
      (
        await call('POST', '/v1/me/notifications/seen', {
          token: ownerToken,
          json: { upTo: 'yesterday' },
        })
      ).status === 400,
  );
  const strangerFeed = await call('GET', '/v1/me/notifications', {
    token: strangerToken,
  });
  const notificationAnswers = [];
  for (const [method, path, json] of [
    ['GET', '/v1/me/notifications'],
    ['GET', '/v1/me/notifications/unread'],
    ['POST', '/v1/me/notifications/seen', {}],
  ]) {
    notificationAnswers.push((await call(method, path, { json })).status);
  }
  check(
    "another customer sees none of someone else's notifications, and without a token no one reads or marks them (401)",
    strangerFeed.status === 200 &&
      !strangerFeed.body?.notifications?.some(
        (item) => item.order?.id === placed?.body?.id,
      ) &&
      notificationAnswers.every((status) => status === 401),
  );

  // Customers delete their own account (part 17B). A fresh account, with
  // no order, so it goes entirely: the smoke account has used up its 5
  // emails this hour, and could not sign up again before the next.
  const leavingEmail = `smoke.leaving.${Date.now()}@example.com`;
  await call('POST', '/v1/auth/register', {
    json: { email: leavingEmail, password, fullName: 'Smoke Leaving' },
  });
  await call('POST', '/v1/auth/verify-email', {
    json: {
      token: await emailedToken(leavingEmail, 'Verify your email address'),
    },
  });
  const leaving = await call('POST', '/v1/auth/login', {
    json: { email: leavingEmail, password },
  });
  const leavingToken = leaving.body?.accessToken;
  const noTokenErase = await call('DELETE', '/v1/me', {
    json: { password },
  });
  const wrongErase = await call('DELETE', '/v1/me', {
    json: { password: 'not-the-password-1' },
    token: leavingToken,
  });
  check(
    'deleting an account needs a token (401) and its password (400), and a refusal keeps it',
    noTokenErase.status === 401 &&
      wrongErase.status === 400 &&
      (await call('GET', '/v1/me', { token: leavingToken })).status === 200,
  );
  const erased = await call('DELETE', '/v1/me', {
    json: { password },
    token: leavingToken,
  });
  check(
    'deleting an account with its password answers 204',
    erased.status === 204,
  );
  check(
    'once deleted, its token and its password are refused',
    (await call('GET', '/v1/me', { token: leavingToken })).status === 401 &&
      (
        await call('POST', '/v1/auth/login', {
          json: { email: leavingEmail, password },
        })
      ).status === 401,
  );
  check(
    'the customer is told by email that the account was deleted',
    await waitForEmail(leavingEmail, 'Your account was deleted'),
  );
  const verifyEmails = (
    (await mailSearch(leavingEmail, 'Verify your email address')).messages ?? []
  ).length;
  await call('POST', '/v1/auth/register', {
    json: { email: leavingEmail, password, fullName: 'Smoke Again' },
  });
  check(
    'the same email may sign up again: a new account is asked to verify it',
    await waitForEmail(
      leavingEmail,
      'Verify your email address',
      verifyEmails + 1,
    ),
  );
  const notRun = skipped > 0 ? ` ${skipped} skipped.` : '';
  console.log(
    failures === 0
      ? `\nAll checks passed.${notRun}`
      : `\n${failures} check(s) failed.${notRun}`,
  );
  process.exitCode = failures === 0 ? 0 : 1;
}

main().catch((error) => {
  console.error(`\nSmoke test stopped: ${error.message}`);
  console.error('Are the API (pnpm api:dev) and Mailpit (docker compose) running?');
  process.exitCode = 1;
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createAmazonClient,
  normalizeAuthors,
  parseDocumentName,
  parseLibraryItem,
  parseMetadata,
  signDeviceRequest,
} from '../src/amazon/client.ts';
import { createVerify, generateKeyPairSync } from 'node:crypto';
import { AmazonAuthError, AmazonChallengeError, AmazonHttpError, AmazonRateLimitError } from '../src/amazon/http.ts';
import { authorizationCode, newPendingRegistration, registerDevice, signInUrl } from '../src/amazon/register.ts';
import { loadConfig } from '../src/config.ts';
import { type Credentials, loadPollState, openDb } from '../src/db.ts';
import { regionFor } from '../src/regions.ts';
import { nextPollDelayMs, pollOnce } from '../src/tracker.ts';

const es = regionFor('es');
const creds: Credentials = {
  region: 'es',
  serial: 'S',
  deviceName: 'test',
  refreshToken: 'refresh',
  adpToken: 'adp',
  devicePrivateKey: 'key',
  registeredAt: '2026-01-01T00:00:00.000Z',
};

const jsonResponse = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

test('regions accept keys and domains, and reject unknown stores', () => {
  assert.equal(regionFor('amazon.es').marketplace, 'A1RKKUPIHCS9HS');
  assert.equal(regionFor('co.uk').key, 'uk');
  assert.throws(() => regionFor('mars'), /unknown LEIDO_REGION/);
});

test('the sign-in address targets the chosen store with a PKCE challenge', () => {
  const pending = newPendingRegistration(es);
  const url = new URL(signInUrl(es, pending));
  assert.equal(url.origin, 'https://www.amazon.es');
  assert.equal(url.searchParams.get('openid.assoc_handle'), 'amzn_audible_ios_es');
  assert.equal(url.searchParams.get('openid.return_to'), 'https://www.amazon.es/ap/maplanding');
  assert.equal(url.searchParams.get('openid.oa2.client_id'), `device:${pending.clientId}`);
  assert.ok(!url.href.includes(pending.verifier), 'the verifier must never be in the address');
});

test('the landing address must come from the same store and carry a code', () => {
  assert.equal(authorizationCode(es, ' https://www.amazon.es/ap/maplanding?openid.oa2.authorization_code=abc '), 'abc');
  assert.throws(() => authorizationCode(es, 'https://www.amazon.com/ap/maplanding?openid.oa2.authorization_code=abc'), /must start with/);
  assert.throws(() => authorizationCode(es, 'https://www.amazon.es/ap/maplanding'), /no authorization code/);
  assert.throws(() => authorizationCode(es, 'nonsense'), /not a web address/);
});

test('registration stores the device credentials and never echoes the response body on failure', async () => {
  const pending = newPendingRegistration(es);
  let requested = '';
  const ok = await registerDevice(es, pending, 'code', 'my tracker', (async (url: string, init: RequestInit) => {
    requested = url;
    const body = JSON.parse(String(init.body)) as { auth_data: { code_verifier: string }; registration_data: { device_name: string } };
    assert.equal(body.auth_data.code_verifier, pending.verifier);
    assert.equal(body.registration_data.device_name, 'my tracker');
    return jsonResponse({
      response: { success: { tokens: { bearer: { refresh_token: 'r' }, mac_dms: { adp_token: 'a', device_private_key: 'k' } } } },
    });
  }) as typeof fetch);
  assert.equal(requested, 'https://api.amazon.es/auth/register');
  assert.equal(ok.refreshToken, 'r');
  assert.equal(ok.region, 'es');

  await assert.rejects(
    registerDevice(es, pending, 'code', 'x', (async () =>
      jsonResponse({ response: { error: { message: 'Invalid code' } }, secret: 'do-not-print' }, 400)) as typeof fetch),
    (error: Error) => /Invalid code/.test(error.message) && !error.message.includes('do-not-print'),
  );
});

test('authors and metadata are normalized', () => {
  assert.equal(parseLibraryItem({ asin: 'B1', title: 'El extranjero (Spanish Edition)' })?.title, 'El extranjero');
  assert.equal(parseLibraryItem({ asin: 'B1', title: 'Dune (Dune 1)' })?.title, 'Dune (Dune 1)');
  assert.deepEqual(normalizeAuthors(['Herbert, Frank:Anderson, Kevin J.:']), ['Frank Herbert', 'Kevin J. Anderson']);
  assert.deepEqual(normalizeAuthors(['Plato']), ['Plato']);
  assert.deepEqual(parseMetadata('loadMetadata({"startPosition":10,"endPosition":500});'), { startPosition: 10, endPosition: 500 });
  assert.equal(parseMetadata('loadMetadata({"startPosition":10});'), null);
});

// A fake Amazon: cookie exchange, reader host redirect, device token, library.
function fakeAmazon(options: {
  rejectLibraryCall?: number;
  rejectExchange?: boolean;
  respond?: (url: URL) => Response | undefined;
} = {}) {
  const calls: string[] = [];
  let libraryCalls = 0;
  const fetchFn = (async (input: string, init: RequestInit = {}) => {
    const url = new URL(input);
    calls.push(`${url.host}${url.pathname}`);
    const response = options.respond?.(url);
    if (response) return response;
    const headers = (init.headers ?? {}) as Record<string, string>;
    if (url.pathname === '/ap/exchangetoken/cookies') {
      if (options.rejectExchange) return jsonResponse({}, 400);
      return jsonResponse({ response: { tokens: { cookies: { '.amazon.es': [{ Name: 'session-id', Value: '"123"' }, { Name: 'at-acbes', Value: 'tok' }] } } } });
    }
    if (url.host === 'read.amazon.es') return new Response(null, { status: 301, headers: { location: 'https://leer.amazon.es:443/' } });
    assert.equal(url.host, 'leer.amazon.es');
    assert.match(headers.Cookie ?? '', /session-id=123; at-acbes=tok/);
    if (url.pathname.endsWith('/getDeviceToken')) return jsonResponse({ deviceSessionToken: 'device-token' });
    assert.equal(headers['x-adp-session-token'], 'device-token');
    if (url.pathname === '/kindle-library/search') {
      libraryCalls += 1;
      if (libraryCalls === options.rejectLibraryCall) {
        return new Response(null, { status: 302, headers: { location: 'https://www.amazon.es/ap/signin' } });
      }
      const second = url.searchParams.get('paginationToken') === '50';
      return jsonResponse({
        itemsList: [
          second
            ? { asin: 'B2', title: 'Second', authors: ['Eco, Umberto:'], percentageRead: 0, resourceType: 'EBOOK' }
            : { asin: 'B1', title: 'First', authors: ['Lem, Stanisław:'], percentageRead: 12, resourceType: 'EBOOK', productUrl: 'https://m.media-amazon.com/x.jpg' },
        ],
        paginationToken: second ? undefined : '50',
      });
    }
    if (url.pathname === '/service/mobile/reader/startReading') {
      return jsonResponse({ metadataUrl: 'https://cdn.example/meta', lastPageReadData: { deviceName: 'Kindle', position: '4200', syncTime: 1765500000000 } });
    }
    throw new Error(`unexpected request ${url}`);
  }) as typeof fetch;
  return { fetchFn, calls };
}

test('the client finds the localized reader host and reads the library', async () => {
  const { fetchFn, calls } = fakeAmazon();
  const client = createAmazonClient({ region: es, creds, fetchFn });
  const first = await client.library();
  assert.deepEqual(first.map((item) => item.asin), ['B1']);
  assert.equal(first[0]?.percent, 12);
  assert.deepEqual(first[0]?.authors, ['Stanisław Lem']);
  assert.deepEqual((await client.library({ all: true })).map((item) => item.asin), ['B1', 'B2']);
  assert.equal(calls.filter((call) => call.endsWith('/ap/exchangetoken/cookies')).length, 1, 'one session for all calls');

  const detail = await client.detail('B1');
  assert.equal(detail.position, 4200);
  assert.equal(detail.device, 'Kindle');
  assert.equal(detail.syncTime?.toISOString(), '2025-12-12T00:40:00.000Z');
});

test('an expired session is renewed once; a dead one asks for a new sign-in', async () => {
  // The session works, then Amazon bounces it: renewed and retried, transparently.
  const expiring = fakeAmazon({ rejectLibraryCall: 2 });
  const client = createAmazonClient({ region: es, creds, fetchFn: expiring.fetchFn });
  assert.equal((await client.library()).length, 1);
  assert.equal((await client.library()).length, 1);
  assert.equal(expiring.calls.filter((call) => call.endsWith('/ap/exchangetoken/cookies')).length, 2);

  // A brand-new session that is bounced is not retried: that is a real rejection.
  const bounced = createAmazonClient({ region: es, creds, fetchFn: fakeAmazon({ rejectLibraryCall: 1 }).fetchFn });
  await assert.rejects(bounced.library(), AmazonAuthError);

  const dead = createAmazonClient({ region: es, creds, fetchFn: fakeAmazon({ rejectExchange: true }).fetchFn });
  await assert.rejects(dead.library(), AmazonAuthError);
});

test('verification during sign-in, reader discovery or a later library page is never retried', async () => {
  for (const target of ['/ap/exchangetoken/cookies', '/', '/service/web/register/getDeviceToken', '/kindle-library/search']) {
    const { fetchFn, calls } = fakeAmazon({
      respond: (url) => {
        if (url.pathname !== target) return;
        if (target === '/kindle-library/search' && !url.searchParams.has('paginationToken')) return;
        return new Response('<title>ROBOT CHECK</title>', { status: 403 });
      },
    });
    const client = createAmazonClient({ region: es, creds, fetchFn });
    await assert.rejects(client.library({ all: true }), AmazonChallengeError);
    assert.ok(calls.at(-1)?.endsWith(target));
    assert.equal(calls.filter((call) => call.endsWith('/ap/exchangetoken/cookies')).length, 1);
  }
});

test('verification wins over a session rejection on a previously working session', async () => {
  for (const blocked of [
    () => new Response('<form action="/errors/validateCaptcha">', { status: 403 }),
    () => new Response('api-services-support@amazon.com', { status: 503 }),
    () => new Response(null, { status: 302, headers: { location: '/ap/cvf?token=private' } }),
    () => new Response(null, { status: 403, headers: { 'x-amzn-waf-action': 'captcha' } }),
    () => jsonResponse({ error: { code: 'VerificationRequired' } }, 401),
    () => new Response('<html>' + ' '.repeat(5000) + '<title>Robot Check</title>'),
  ]) {
    const { fetchFn, calls } = fakeAmazon({
      respond: (url) => url.pathname.endsWith('/startReading') ? blocked() : undefined,
    });
    const client = createAmazonClient({ region: es, creds, fetchFn });
    await client.library();
    const before = calls.length;
    await assert.rejects(client.detail('private-asin'), AmazonChallengeError);
    assert.equal(calls.length, before + 1, 'no renewal or automatic retry');
  }
});

test('book titles and metadata mentioning captcha or Robot Check do not pause a poll', async () => {
  const { fetchFn } = fakeAmazon({
    respond: (url) => {
      if (url.pathname === '/kindle-library/search') {
        return jsonResponse({ itemsList: [{ asin: 'B1', title: 'Robot Check' }, { asin: 'B2', title: 'captcha' }] });
      }
      if (url.pathname === '/meta') return new Response('loadMetadata({"title":"Robot Check","startPosition":0,"endPosition":5})');
    },
  });
  const client = createAmazonClient({ region: es, creds, fetchFn });
  assert.deepEqual((await client.library()).map((book) => book.title), ['Robot Check', 'captcha']);
  assert.deepEqual(await client.metadata('https://cdn.example/meta'), { startPosition: 0, endPosition: 5 });
});

test('verification on public assets, Reading Insights and the content console is still actionable', async () => {
  const { fetchFn, calls } = fakeAmazon({
    respond: (url) => {
      if (url.pathname === '/meta') return new Response(null, { status: 302, headers: { location: '/errors/validateCaptcha' } });
      if (url.pathname === '/cover') return new Response('<title>Captcha</title>', { headers: { 'content-type': 'image/jpeg' } });
      if (url.pathname === '/missing') return new Response('Not found', { status: 404 });
      if (url.pathname === '/blocked' || url.pathname.startsWith('/kindle/') || url.pathname.startsWith('/hz/')) {
        return new Response('<html>Robot Check</html>', { status: 403 });
      }
    },
  });
  const client = createAmazonClient({ region: es, creds, fetchFn });
  await client.library();
  for (const operation of [
    () => client.cover('https://cdn.example/cover'),
    () => client.cover('https://cdn.example/blocked'),
    () => client.metadata('https://cdn.example/meta'),
    () => client.metadata('https://cdn.example/blocked'),
    () => client.documents(),
    () => client.insights(),
  ]) {
    const before = calls.length;
    await assert.rejects(operation(), AmazonChallengeError);
    assert.equal(calls.length, before + 1);
  }
  assert.equal(await client.cover('https://cdn.example/missing'), null);
  assert.equal(await client.metadata('https://cdn.example/missing'), null);
});

test('reader overrides stay at the same HTTPS store and remote covers must be raster images', async () => {
  const fetchFn: typeof fetch = async () => new Response('<svg/>', { headers: { 'Content-Type': 'image/svg+xml' } });
  for (const bad of ['https://unrelated.example', 'https://read.amazon.es.example', 'https://read.amazon.co.uk',
    'http://leer.amazon.es', 'https://reader@leer.amazon.es', 'https://leer.amazon.es/path', 'https://leer.amazon.es:8080']) {
    assert.throws(() => createAmazonClient({ region: es, creds, fetchFn, readerOrigin: bad }), /HTTPS Amazon/);
  }
  const client = createAmazonClient({ region: es, creds, fetchFn, readerOrigin: 'https://leer.amazon.es/' });
  assert.equal(await client.readerOrigin(), 'https://leer.amazon.es');
  assert.equal(await client.cover('https://cdn.example/cover'), null);
});

test('a temporary cover outage is retryable and a title in binary image data is harmless', async () => {
  const image = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, ...new TextEncoder().encode('Robot Check')]);
  const responses = [
    new Response('Unavailable', { status: 502 }),
    new Response(image, { headers: { 'content-type': 'image/jpeg' } }),
    new Response('Robot Check', { headers: { 'content-type': 'image/jpeg' } }),
  ];
  const { fetchFn } = fakeAmazon({ respond: () => responses.shift() });
  const client = createAmazonClient({ region: es, creds, fetchFn });
  const url = 'https://cdn.example/cover';
  await assert.rejects(client.cover(url), AmazonHttpError);
  assert.deepEqual(await client.cover(url), { contentType: 'image/jpeg', bytes: image });
  await assert.rejects(client.cover(url), AmazonChallengeError);
});

test('a verification page from the document sync service is distinct from a missing position or rejected device', async () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const devicePrivateKey = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
  const responses = [
    new Response('Robot Check', { status: 403 }),
    new Response('CAPTCHA', { status: 404 }),
    new Response(null, { status: 404 }),
    new Response(null, { status: 401 }),
  ];
  const { fetchFn } = fakeAmazon({ respond: () => responses.shift() });
  const client = createAmazonClient({ region: es, creds: { ...creds, devicePrivateKey }, fetchFn });
  await assert.rejects(client.documentPosition('D1'), AmazonChallengeError);
  await assert.rejects(client.documentPosition('D1'), AmazonChallengeError);
  assert.deepEqual(await client.documentPosition('D1'), { position: null, syncTime: null });
  await assert.rejects(client.documentPosition('D1'), AmazonAuthError);
});

test('rate limits honor Retry-After seconds or dates and do not trigger a new login', async () => {
  const now = new Date('2026-12-01T10:00:00Z');
  for (const [status, retryAfter, expected] of [
    [429, '120', '2026-12-01T10:02:00.000Z'],
    [503, 'Tue, 01 Dec 2026 10:30:00 GMT', '2026-12-01T10:30:00.000Z'],
    [429, undefined, '2026-12-01T11:00:00.000Z'],
    [429, 'not a date', '2026-12-01T11:00:00.000Z'],
    [429, '9999999999999999999', '2026-12-01T11:00:00.000Z'],
  ] as const) {
    const { fetchFn, calls } = fakeAmazon({
      respond: () => new Response(null, { status, headers: retryAfter ? { 'Retry-After': retryAfter } : {} }),
    });
    const client = createAmazonClient({ region: es, creds, fetchFn });
    await assert.rejects(client.library(), (error) => {
      assert.ok(error instanceof AmazonRateLimitError);
      assert.equal(error.retryAt(now), expected);
      return true;
    });
    assert.equal(calls.length, 1);
  }
});

test('a verification page with Retry-After enforces both restrictions through the whole poll', async () => {
  const db = openDb(':memory:');
  const config = loadConfig({ LEIDO_REGION: 'es', LEIDO_COVER_LOOKUP: 'off' });
  const { fetchFn, calls } = fakeAmazon({
    respond: (url) => url.pathname === '/meta'
      ? new Response('<title>Robot Check</title>', { status: 429, headers: { 'Retry-After': '900' } })
      : undefined,
  });
  const client = createAmazonClient({ region: es, creds, fetchFn });
  const now = new Date('2026-12-01T10:00:00Z');
  const result = await pollOnce({ db, client, config, now });
  assert.equal(result.ok, false);
  const state = loadPollState(db);
  assert.equal(state.verificationRequired, true);
  assert.equal(state.needsLogin, false);
  assert.equal(state.retryAt, '2026-12-01T10:15:00.000Z');
  assert.equal(nextPollDelayMs(config, state, now), null);
  assert.equal(calls.at(-1), 'cdn.example/meta');
  const count = calls.length;
  assert.equal((await pollOnce({ db, client, config, now, manual: true })).ok, false);
  assert.equal((await pollOnce({ db, client, config, now: new Date(state.retryAt) })).ok, false);
  assert.equal(calls.length, count);
  assert.deepEqual(loadPollState(db), state);
});

test('document file names become readable titles, without the sites they came from', () => {
  assert.deepEqual(parseDocumentName('ROJO Y NEGRO (Stendhal) (z-library.sk, 1lib.sk, z-lib.sk)'), { title: 'ROJO Y NEGRO', authors: ['Stendhal'] });
  assert.deepEqual(parseDocumentName('Crimen_y_castigo_Fiodor_Dostoyevski'), { title: 'Crimen y castigo Fiodor Dostoyevski', authors: [] });
  assert.deepEqual(parseDocumentName('Oblo&#769;mov (Iva&#769;n Goncharov [Goncharov, Iva&#769;n]) (some-site.org)'), { title: 'Oblómov', authors: ['Iván Goncharov'] });
  assert.deepEqual(parseDocumentName('notes.pdf'), { title: 'notes', authors: [] });
});

test('device requests are signed with the device key over method, path, date, body and token', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
  const now = new Date('2026-12-13T10:00:00.123Z');
  const headers = signDeviceRequest({ adpToken: 'adp-token', devicePrivateKey: pem }, 'GET', '/path?x=1', '', now);
  const [signature, date] = (headers['x-adp-signature'] ?? '').split(':2026');
  assert.equal(`2026${date}`, '2026-12-13T10:00:00.123000+00:00Z');
  assert.equal(headers['x-adp-token'], 'adp-token');
  const verified = createVerify('RSA-SHA256')
    .update(`GET\n/path?x=1\n2026-12-13T10:00:00.123000+00:00Z\n\nadp-token`)
    .verify(publicKey, signature ?? '', 'base64');
  assert.ok(verified);
});

test('a cover is looked up by title, preferring the edition that matched over the work in general', async () => {
  const asked: string[] = [];
  const fetchFn = (async (input: string) => {
    const url = new URL(input);
    asked.push(`${url.host}${url.pathname}`);
    if (url.host === 'openlibrary.org') {
      assert.equal(url.searchParams.get('q'), 'Padres e hijos Ivan Turguenev');
      assert.equal(url.searchParams.get('lang'), 'es', 'the language of the store');
      return jsonResponse({ docs: [{ cover_i: 111, editions: { docs: [{ cover_i: 222 }] } }, { cover_i: 333 }] });
    }
    assert.equal(url.pathname, '/b/id/222-M.jpg', 'the Spanish edition, not the Russian original');
    return new Response(new Uint8Array(2000), { status: 200, headers: { 'content-type': 'image/jpeg' } });
  }) as typeof fetch;
  const client = createAmazonClient({ region: es, creds, fetchFn });
  const cover = await client.findCover('Padres e hijos', ['Ivan Turguenev']);
  assert.equal(cover?.contentType, 'image/jpeg');
  assert.equal(cover?.bytes.length, 2000);
  assert.deepEqual(asked, ['openlibrary.org/search.json', 'covers.openlibrary.org/b/id/222-M.jpg'], 'nothing is sent to Amazon');

  // Without edition data, a result with the searched title beats the first result.
  let picked = '';
  const byTitle = createAmazonClient({
    region: es,
    creds,
    fetchFn: (async (input: string) => {
      const url = new URL(input);
      if (url.host === 'openlibrary.org') {
        return jsonResponse({ docs: [{ title: 'To Kill a Mockingbird', cover_i: 1 }, { title: 'Matar a un ruisenor', cover_i: 2 }] });
      }
      picked = url.pathname;
      return new Response(new Uint8Array(2000), { status: 200, headers: { 'content-type': 'image/jpeg' } });
    }) as typeof fetch,
  });
  await byTitle.findCover('Matar a un ruiseñor', ['Harper Lee']);
  assert.equal(picked, '/b/id/2-M.jpg');

  const none = createAmazonClient({ region: es, creds, fetchFn: (async () => jsonResponse({ docs: [{}] })) as typeof fetch });
  assert.equal(await none.findCover('Unknown', []), null);
});

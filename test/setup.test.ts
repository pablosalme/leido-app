import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { loadConfig } from '../src/config.ts';
import { kvGet, loadCredentials, loadPollState, openDb, savePollState } from '../src/db.ts';
import { createApp } from '../src/server.ts';

const db = openDb(':memory:');
// Nothing configured: no store, no time zone.
const config = loadConfig({});
let connected = 0;
let registerRequests = 0;
const fakeAmazon = (async (url: string) => {
  registerRequests += 1;
  assert.equal(url, 'https://api.amazon.es/auth/register');
  return new Response(
    JSON.stringify({ response: { success: { tokens: { bearer: { refresh_token: 'r' }, mac_dms: { adp_token: 'a', device_private_key: 'k' } } } } }),
    { status: 200 },
  );
}) as typeof fetch;

const server = createApp({ db, config, setup: { code: 'the-setup-code', onConnected: () => (connected += 1), fetchFn: fakeAmazon } });
let base = '';
before(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

// The setup page's Spanish for the server's messages, run as the browser runs it.
function setupMessages(html: string): { translate(message: string, lang: string): string } {
  const code = html.match(/<script id="setup-messages">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(code, 'the page keeps its messages in a script of its own');
  return runInNewContext(`${code}\nSetupMessages`) as { translate(message: string, lang: string): string };
}

const post = async (path: string, body: unknown) => {
  const response = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
};

test('settings fall back to what setup saved, and the environment wins', () => {
  assert.equal(loadConfig({}, { region: 'es', timeZone: 'Europe/Madrid' }).region.key, 'es');
  assert.equal(loadConfig({}, { region: 'es', timeZone: 'Europe/Madrid' }).timeZone, 'Europe/Madrid');
  const forced = loadConfig({ LEIDO_REGION: 'de', LEIDO_TZ: 'Europe/Berlin' }, { region: 'es', timeZone: 'Europe/Madrid' });
  assert.deepEqual([forced.region.key, forced.timeZone, forced.regionLocked, forced.timeZoneLocked], ['de', 'Europe/Berlin', true, true]);
  assert.ok(loadConfig({}).timeZone.length > 0, 'defaults to the machine time zone');
});

test('a fresh tracker sends visitors to setup, which needs the code from the terminal', async () => {
  const home = await fetch(`${base}/`, { redirect: 'manual' });
  assert.equal(home.status, 302);
  assert.equal(home.headers.get('location'), '/setup');
  const page = await fetch(`${base}/setup`);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('referrer-policy'), 'no-referrer');
  const html = await page.text();
  assert.ok(html.includes('<meta name="referrer" content="no-referrer">'));
  assert.ok(html.includes("history.replaceState(null, '', location.pathname)"), 'the code leaves the address bar');
  // Without JavaScript the forms cannot send the browser's own way, which
  // would put a typed code in the address: their buttons start disabled and
  // the script enables them once its handlers are in place.
  assert.equal([...html.matchAll(/<button type="submit"[^>]* disabled>/g)].length, 2);
  assert.doesNotMatch(html, /<form[^>]*(?:method|action)=/);
  const script = html.slice(html.lastIndexOf('<script>'));
  const enabled = script.indexOf("form.querySelector('button').disabled = false");
  assert.ok(enabled > script.indexOf("$('start').addEventListener('submit'") && enabled > script.indexOf("$('finish').addEventListener('submit'"));
  assert.ok(html.includes('<noscript>'), 'and the page says why');
  for (const path of ['/api/setup/state', '/api/setup/start', '/api/setup/finish']) assert.ok(html.includes(`'${path}'`), path);
  for (const id of ['step-code', 'code', 'store-field', 'region', 'step-signin', 'signin', 'landing', 'step-done', 'device', 'error']) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
  assert.ok(html.includes('target="_blank" rel="noopener noreferrer"'), 'Amazon gets neither the page nor the code');
  assert.ok(html.includes('role="alert"') && html.includes('<label for="code"') && html.includes('<label for="landing"'));
  assert.ok(!/(?:src|href)=["']?(?:https?:)?\/\/|url\(\s*["']?(?:https?:)?\/\/|@import/i.test(html), 'nothing is loaded from elsewhere');
  assert.ok(!/innerHTML|console\.|localStorage|sessionStorage/.test(html), 'nothing typed here is stored, logged or parsed as markup');

  assert.equal((await post('/api/setup/state', {})).status, 403);
  const wrongCode = await post('/api/setup/start', { code: 'wrong', region: 'es' });
  assert.equal(wrongCode.status, 403);
  const messages = setupMessages(html);
  assert.equal(messages.translate(String(wrongCode.body.error), 'es'), 'Ese código de configuración no es correcto. Aparece en la terminal donde arrancaste Leído.');
  assert.equal(messages.translate(String(wrongCode.body.error), 'en'), wrongCode.body.error, 'English stays as the server wrote it');
  assert.equal(messages.translate('Something new from the server', 'es'), 'Something new from the server', 'unknown messages are shown as they are');
  assert.equal(kvGet(db, 'pendingRegistration'), null, 'a wrong code starts nothing');
  assert.equal((await fetch(`${base}/api/setup/state`)).status, 405);
});

test('both setup languages explain sharing and keep the two confirmations separate', async () => {
  const html = await (await fetch(`${base}/setup`)).text();
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  for (const lang of ['en', 'es']) {
    // Run the page's actual setup code with only the DOM controls it uses.
    const controls = new Map([...html.matchAll(/ id="([^"]+)"/g)].map(([, id]) => [id, {
      hidden: false, required: false, checked: false, value: '', style: {}, addEventListener() {},
      querySelector: () => ({}), replaceChildren() {},
    }]));
    const labels = [...html.matchAll(/data-i18n="([^"]+)"/g)].map(([, i18n]) => ({ dataset: { i18n }, textContent: '' }));
    let replaced = '';
    const browser = {
      document: {
        documentElement: { lang: '' }, getElementById: (id: string) => controls.get(id),
        querySelectorAll: () => labels, querySelector: () => ({ classList: { toggle() {} } }),
      },
      location: { pathname: '/setup', search: `?lang=${lang}`, hash: '#code=local-code' },
      history: { replaceState: (_state: unknown, _title: string, url: string) => { replaced = url; } },
      navigator: {}, URLSearchParams, Option: class {},
      fetch: async (path: string, init: RequestInit) => {
        assert.equal(path, '/api/setup/state');
        assert.deepEqual(JSON.parse(String(init.body)), { code: 'local-code' });
        return Response.json({ regions: [], publicMode: true, needsHistoryConfirmation: true, coverLookup: true });
      },
    };
    const page = runInNewContext(script + '\n({ t, showStores })', browser) as {
      t: Record<string, string>; showStores(state: unknown): void;
    };
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(replaced, '/setup');
    assert.equal(browser.document.documentElement.lang, lang);
    for (const label of labels) assert.ok(label.textContent, `${lang}: ${label.dataset.i18n}`);
    assert.match(page.t.publicWarning!, /LEIDO_PUBLIC=1/);
    assert.match(page.t.covers!, /Open Library/);
    assert.match(page.t.logout!, /node src\/cli.ts logout/);
    assert.match(page.t.erase!, /delete-history --confirm/);
    assert.match(page.t.remove!, /Amazon/);
    for (const id of ['publish', 'reuse']) {
      assert.equal(controls.get(id)?.required, true);
      assert.equal(controls.get(id)?.checked, false);
    }
    assert.equal(controls.get('public')?.hidden, false);
    assert.equal(controls.get('covers')?.hidden, false);
    page.showStores({ regions: [], publicMode: false, needsHistoryConfirmation: true });
    assert.equal(controls.get('local')?.hidden, false);
    assert.equal(controls.get('publish')?.required, false);
    assert.equal(controls.get('reuse')?.required, true);
  }
});

test('the browser flow picks the store, signs in on Amazon and connects', async () => {
  const code = 'the-setup-code';
  const state = await post('/api/setup/state', { code });
  assert.equal(state.status, 200);
  assert.equal((state.body.regions as unknown[]).length, 11);

  assert.equal((await post('/api/setup/start', { code, region: 'mars' })).status, 400);
  const started = await post('/api/setup/start', { code, region: 'es', timeZone: 'Europe/Madrid' });
  assert.equal(started.status, 200);
  assert.equal(started.body.store, 'amazon.es');
  assert.match(String(started.body.signInUrl), /^https:\/\/www\.amazon\.es\/ap\/signin\?/);
  assert.equal(kvGet(db, 'settings'), null, 'unfinished sign-in cannot change the saved settings');
  assert.equal(config.region.key, 'com');

  const wrongStore = await post('/api/setup/finish', { code, landingUrl: 'https://www.amazon.com/ap/maplanding?openid.oa2.authorization_code=x' });
  assert.equal(wrongStore.status, 400);
  assert.match(String(wrongStore.body.error), /must start with https:\/\/www\.amazon\.es/);
  const messages = setupMessages(await (await fetch(`${base}/setup`)).text());
  assert.equal(messages.translate(String(wrongStore.body.error), 'es'), 'La dirección debe empezar por https://www.amazon.es, y esta empieza por https://www.amazon.com.');
  const noStore = await post('/api/setup/start', { code });
  assert.equal(noStore.status, 400);
  assert.equal(messages.translate(String(noStore.body.error), 'es'), 'Elige tu tienda de Amazon.');
  assert.equal(registerRequests, 0, 'a bad address never reaches Amazon');

  const finished = await post('/api/setup/finish', { code, landingUrl: 'https://www.amazon.es/ap/maplanding?openid.oa2.authorization_code=abc' });
  assert.deepEqual(finished.body, { connected: true, deviceName: 'leido' });
  assert.deepEqual(kvGet(db, 'settings'), { region: 'es', timeZone: 'Europe/Madrid' });
  assert.equal(config.timeZone, 'Europe/Madrid');
  assert.equal(loadCredentials(db)?.region, 'es');
  assert.equal(connected, 1);
  assert.ok(!JSON.stringify(finished.body).includes('"r"'), 'credentials are never sent to the browser');
});

test('once connected, setup is gone; it comes back only if Amazon asks to sign in again', async () => {
  assert.equal((await post('/api/setup/start', { code: 'the-setup-code', region: 'com' })).status, 404);
  assert.equal((await fetch(`${base}/setup`, { redirect: 'manual' })).status, 302);
  assert.equal((await fetch(`${base}/`)).status, 200);
  assert.equal(config.region.key, 'es', 'nobody can switch the account afterwards');

  savePollState(db, { ...loadPollState(db), needsLogin: true });
  const code = 'the-setup-code';
  const state = await post('/api/setup/state', { code });
  assert.equal(state.status, 200);
  assert.equal(state.body.needsHistoryConfirmation, true, 'the first registration did not return a customer ID');
  const unconfirmed = await post('/api/setup/start', { code, region: 'es', reuseHistory: 'true' });
  assert.equal(unconfirmed.status, 400);
  assert.equal(kvGet(db, 'pendingRegistration'), null);
  const messages = setupMessages(await (await fetch(`${base}/setup`)).text());
  assert.match(messages.translate(String(unconfirmed.body.error), 'es'), /Confirma que el historial/);
  assert.equal((await post('/api/setup/start', { code, region: 'es', reuseHistory: true })).status, 200);
});

test('guessing the code is cut off', async () => {
  const locked = createApp({ db: openDb(':memory:'), config: loadConfig({}), setup: { code: 'another-code', onConnected: () => {} } });
  await new Promise<void>((resolve) => locked.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(locked.address() as AddressInfo).port}/api/setup/state`;
  const attempt = (code: string) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
  try {
    for (let guess = 0; guess < 10; guess += 1) assert.equal((await attempt(`guess-${guess}`)).status, 403);
    assert.equal((await attempt('another-code')).status, 429, 'even the right code is refused after ten wrong ones');
  } finally {
    locked.close();
  }
});

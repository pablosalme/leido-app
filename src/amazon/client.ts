import { createPrivateKey, createSign, type KeyObject } from 'node:crypto';
import type { Credentials } from '../db.ts';
import { cookieDomain, type Region, wwwOrigin } from '../regions.ts';
import {
  AmazonAuthError,
  amazonFetch,
  AmazonHttpError,
  BROWSER_USER_AGENT,
  checkAmazonResponse,
  CookieJar,
  type FetchFn,
  isAmazonPause,
  readAmazonBody,
  readJson,
  readText,
} from './http.ts';

// Device type the Kindle Cloud Reader web app registers itself with.
const WEB_READER_DEVICE = 'A2CTZ977SKFQZY';
const LIBRARY_PAGE_SIZE = 50;
const MAX_LIBRARY_PAGES = 100;

export type LibraryItem = {
  asin: string;
  title: string;
  authors: string[];
  coverUrl: string | null;
  percent: number | null;
  kind: string | null;
  origin: string | null;
};

export type ReadingDetail = {
  position: number | null;
  syncTime: Date | null;
  device: string | null;
  metadataUrl: string | null;
};

export type BookMetadata = { startPosition: number; endPosition: number };

// A personal document: a file sent to the Kindle (Send to Kindle, email) rather
// than bought. Amazon keeps these apart from the book library.
export type DocumentItem = {
  asin: string;
  title: string;
  authors: string[];
  acquiredAt: Date | null;
  sizeBytes: number | null;
  markedRead: boolean;
};

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeEntities(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&([a-z]+);/gi, (whole, name: string) => ENTITIES[name.toLowerCase()] ?? whole);
}

// Document names are file names: "Rojo_y_negro (Stendhal) (some-site.com, other.org)".
// The result is a readable title, and the author when the name carries one.
export function parseDocumentName(raw: string): { title: string; authors: string[] } {
  let text = decodeEntities(raw).normalize('NFC').replace(/\.(epub|mobi|azw3?|pdf|txt|docx?)$/i, '');
  // Drop notes that name websites, wherever they are.
  text = text.replace(/\s*[([][^()[\]]*\b[\w-]+\.(?:com|org|net|sk|se|io|to|is|cc|ru|me|info|club|xyz)\b[^()[\]]*[)\]]/gi, '');
  text = text.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  const authors: string[] = [];
  const trailing = text.match(/^(.+?)\s*\(([^()]{2,80})\)$/);
  if (trailing?.[1] && trailing[2] && !/^\d+$/.test(trailing[2])) {
    text = trailing[1].trim();
    authors.push(trailing[2].replace(/\s*\[[^\]]*\]\s*/g, ' ').trim());
  }
  return { title: text || raw, authors };
}

export type DocumentPosition = { position: number | null; syncTime: Date | null };

const SYNC_HOST = 'https://cde-ta-g7g.amazon.com';

// Requests to Amazon's device services are signed with the device's own key,
// the way a Kindle app signs them.
export function signDeviceRequest(
  creds: Pick<Credentials, 'adpToken' | 'devicePrivateKey'>,
  method: string,
  path: string,
  body = '',
  now = new Date(),
): Record<string, string> {
  const date = `${now.toISOString().replace('Z', '')}000+00:00Z`;
  const pem = creds.devicePrivateKey;
  const key: KeyObject = createPrivateKey(
    pem.includes('BEGIN') ? pem : { key: Buffer.from(pem, 'base64'), format: 'der', type: 'pkcs8' },
  );
  const signature = createSign('RSA-SHA256').update(`${method}\n${path}\n${date}\n${body}\n${creds.adpToken}`).sign(key, 'base64');
  return {
    'x-adp-token': creds.adpToken,
    'x-adp-alg': 'SHA256withRSA:1.0',
    'x-adp-signature': `${signature}:${date}`,
    'User-Agent': 'leido/0.1',
  };
}

export type AmazonClient = {
  documents(): Promise<DocumentItem[]>;
  documentPosition(asin: string): Promise<DocumentPosition>;
  library(options?: { all?: boolean }): Promise<LibraryItem[]>;
  detail(asin: string): Promise<ReadingDetail>;
  metadata(url: string): Promise<BookMetadata | null>;
  insights(): Promise<unknown>;
  cover(url: string): Promise<{ contentType: string; bytes: Uint8Array } | null>;
  findCover(title: string, authors: string[]): Promise<{ contentType: string; bytes: Uint8Array } | null>;
  readerOrigin(): Promise<string>;
};

// "Herbert, Frank:Anderson, Kevin J.:" -> ["Frank Herbert", "Kevin J. Anderson"]
export function normalizeAuthors(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
  return list
    .flatMap((entry) => String(entry).split(':'))
    .map((name) => name.trim())
    .filter(Boolean)
    .map((name) => {
      const [last, first, ...rest] = name.split(',').map((part) => part.trim());
      return first && rest.length === 0 ? `${first} ${last}` : name;
    });
}

function toNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

function toDate(value: unknown): Date | null {
  const number = toNumber(value);
  if (number !== null) {
    // Milliseconds since the epoch; tolerate seconds.
    const date = new Date(number < 1e11 ? number * 1000 : number);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof value === 'string') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

// The sync service writes times as "2026-12-12 17:46:14.0", in UTC.
function syncDate(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const match = value.match(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)/);
  if (!match) return toDate(value);
  const date = new Date(`${match[1]}T${match[2]}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function parseLibraryItem(raw: Record<string, unknown>): LibraryItem | null {
  if (typeof raw.asin !== 'string' || !raw.asin) return null;
  const cover = typeof raw.productUrl === 'string' && raw.productUrl.startsWith('https://') ? raw.productUrl : null;
  return {
    asin: raw.asin,
    // Amazon appends the edition language to titles: "El extranjero (Spanish Edition)".
    title: typeof raw.title === 'string' ? raw.title.replace(/\s*\([A-Za-z]+ Edition\)\s*$/, '') || raw.title : raw.asin,
    authors: normalizeAuthors(raw.authors),
    coverUrl: cover,
    percent: toNumber(raw.percentageRead),
    kind: typeof raw.resourceType === 'string' ? raw.resourceType : null,
    origin: typeof raw.originType === 'string' ? raw.originType : null,
  };
}

export function parseMetadata(jsonp: string): BookMetadata | null {
  const start = jsonp.indexOf('{');
  const end = jsonp.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const data = JSON.parse(jsonp.slice(start, end + 1)) as Record<string, unknown>;
    const startPosition = toNumber(data.startPosition);
    const endPosition = toNumber(data.endPosition);
    if (startPosition === null || endPosition === null || endPosition <= startPosition) return null;
    return { startPosition, endPosition };
  } catch {
    return null;
  }
}

type Session = { jar: CookieJar; origin: string; deviceToken: string };

export function createAmazonClient(options: {
  region: Region;
  creds: Credentials;
  fetchFn?: FetchFn;
  readerOrigin?: string | null;
}): AmazonClient {
  const { region, creds } = options;
  const fetchFn = options.fetchFn ?? fetch;
  let session: Session | null = null;
  let origin: string | null = null;
  if (options.readerOrigin) {
    // The reader receives session cookies. Even an explicit override must
    // be a bare HTTPS origin at the registered device's Amazon store.
    const host = URL.parse(options.readerOrigin);
    if (!host || host.protocol !== 'https:' || !host.hostname.endsWith('.amazon.' + region.tld)
      || host.port || host.username || host.password || host.pathname !== '/' || host.search || host.hash) {
      throw new Error('LEIDO_READER_ORIGIN must be an HTTPS Amazon reader origin for your store.');
    }
    origin = host.origin;
  }

  // read.amazon.<tld> redirects to the localized reader host in some stores
  // (leer.amazon.es, lesen.amazon.de…). Asked once, without credentials.
  async function readerOrigin(): Promise<string> {
    if (origin) return origin;
    const fallback = `https://read.amazon.${region.tld}`;
    let found = fallback;
    try {
      const response = await fetchFn(`${fallback}/`, {
        redirect: 'manual',
        signal: AbortSignal.timeout(15_000),
        headers: { 'User-Agent': BROWSER_USER_AGENT },
      });
      await readAmazonBody(response);
      const location = response.headers.get('location');
      if (response.status >= 300 && response.status < 400 && location) {
        const target = new URL(location, fallback);
        if (target.protocol === 'https:' && target.hostname.endsWith(`.amazon.${region.tld}`)) {
          found = `https://${target.hostname}`;
        }
      }
    } catch (error) {
      if (isAmazonPause(error)) throw error;
      // Keep the default host; the first real request reports any problem.
    }
    origin = found;
    return found;
  }

  async function exchangeCookies(): Promise<CookieJar> {
    const url = `${wwwOrigin(region)}/ap/exchangetoken/cookies`;
    const response = await fetchFn(url, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(30_000),
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': BROWSER_USER_AGENT,
      },
      body: new URLSearchParams({
        app_name: 'Audible',
        app_version: '3.56.2',
        requested_token_type: 'auth_cookies',
        domain: cookieDomain(region),
        source_token_type: 'refresh_token',
        source_token: creds.refreshToken,
      }).toString(),
    });
    if (response.status >= 300 && response.status < 500) {
      await readAmazonBody(response);
      throw new AmazonAuthError(`Amazon refused to renew the session (HTTP ${response.status}); sign in again`);
    }
    const body = await readJson<{
      response?: { tokens?: { cookies?: Record<string, { Name?: string; Value?: string }[]> } };
    }>(response, url);
    const tokens = body.response?.tokens?.cookies?.[cookieDomain(region)];
    if (!tokens?.length) {
      throw new AmazonAuthError(`Amazon returned no session cookies for ${cookieDomain(region)}`);
    }
    const jar = new CookieJar();
    for (const token of tokens) {
      if (token.Name && typeof token.Value === 'string') {
        jar.set(token.Name, token.Value.replace(/^"|"$/g, ''));
      }
    }
    return jar;
  }

  function headers(current: Pick<Session, 'jar' | 'origin'>, deviceToken?: string): Record<string, string> {
    const result: Record<string, string> = {
      Accept: 'application/json, text/plain, */*',
      'Accept-Language': 'en-US,en;q=0.9',
      'User-Agent': BROWSER_USER_AGENT,
      Referer: `${current.origin}/`,
      Cookie: current.jar.header(),
    };
    const sessionId = current.jar.get('session-id');
    if (sessionId) result['x-amzn-sessionid'] = sessionId;
    if (deviceToken) result['x-adp-session-token'] = deviceToken;
    return result;
  }

  async function openSession(): Promise<Session> {
    const jar = await exchangeCookies();
    const readerHost = await readerOrigin();
    const url = `${readerHost}/service/web/register/getDeviceToken?serialNumber=${WEB_READER_DEVICE}&deviceType=${WEB_READER_DEVICE}`;
    const response = await amazonFetch(fetchFn, url, { headers: headers({ jar, origin: readerHost }) });
    jar.absorb(response);
    const body = await readJson<{ deviceSessionToken?: string }>(response, url);
    if (!body.deviceSessionToken) {
      throw new AmazonAuthError('the Cloud Reader did not return a device session token');
    }
    return { jar, origin: readerHost, deviceToken: body.deviceSessionToken };
  }

  // Session cookies expire. On a rejection the session is renewed from the
  // long-lived device credentials and the call is retried exactly once.
  async function withSession<T>(call: (current: Session) => Promise<T>): Promise<T> {
    const fresh = session === null;
    session ??= await openSession();
    try {
      return await call(session);
    } catch (error) {
      if (!(error instanceof AmazonAuthError) || fresh) {
        if (error instanceof AmazonAuthError) session = null;
        throw error;
      }
      session = await openSession();
      try {
        return await call(session);
      } catch (retryError) {
        if (retryError instanceof AmazonAuthError) session = null;
        throw retryError;
      }
    }
  }

  async function readerJson<T>(current: Session, path: string): Promise<T> {
    const url = `${current.origin}${path}`;
    const response = await amazonFetch(fetchFn, url, { headers: headers(current, current.deviceToken) });
    current.jar.absorb(response);
    return readJson<T>(response, url);
  }

  async function library({ all = false } = {}): Promise<LibraryItem[]> {
    return withSession(async (current) => {
      const items: LibraryItem[] = [];
      const seen = new Set<string>();
      let token: string | null = null;
      for (let page = 0; page < MAX_LIBRARY_PAGES; page += 1) {
        const query = new URLSearchParams({
          query: '',
          libraryType: 'BOOKS',
          sortType: 'recency',
          querySize: String(LIBRARY_PAGE_SIZE),
        });
        if (token) query.set('paginationToken', token);
        const body = await readerJson<{ itemsList?: Record<string, unknown>[]; paginationToken?: unknown }>(
          current,
          `/kindle-library/search?${query}`,
        );
        if (!Array.isArray(body.itemsList)) {
          throw new SyntaxError('the library answer has no itemsList; the Cloud Reader interface may have changed');
        }
        let added = 0;
        for (const raw of body.itemsList) {
          const item = parseLibraryItem(raw);
          if (item && !seen.has(item.asin)) {
            seen.add(item.asin);
            items.push(item);
            added += 1;
          }
        }
        token = body.paginationToken ? String(body.paginationToken) : null;
        if (!all || !token || added === 0) break;
      }
      return items;
    });
  }

  async function detail(asin: string): Promise<ReadingDetail> {
    return withSession(async (current) => {
      const body = await readerJson<{
        metadataUrl?: unknown;
        lastPageReadData?: { deviceName?: unknown; position?: unknown; syncTime?: unknown };
      }>(current, `/service/mobile/reader/startReading?asin=${encodeURIComponent(asin)}&clientVersion=20000100`);
      const last = body.lastPageReadData ?? {};
      return {
        // Amazon answers -1 for a book that was never opened.
        position: (toNumber(last.position) ?? -1) >= 0 ? toNumber(last.position) : null,
        syncTime: toDate(last.syncTime),
        device: typeof last.deviceName === 'string' ? last.deviceName : null,
        metadataUrl:
          typeof body.metadataUrl === 'string' && body.metadataUrl.startsWith('https://') ? body.metadataUrl : null,
      };
    });
  }

  // Public CDN documents: fetched without any credentials.
  async function metadata(url: string): Promise<BookMetadata | null> {
    if (!url.startsWith('https://')) return null;
    const response = await fetchFn(url, { redirect: 'manual', signal: AbortSignal.timeout(30_000) });
    const body = await readAmazonBody(response);
    if (response.status >= 500) throw new AmazonHttpError(response.status);
    return response.ok ? parseMetadata(body) : null;
  }

  // Covers are served again on the dashboard's origin. Only accept raster
  // image types from remote sources. Demo SVGs are compiled into the app.
  function coverType(response: Response): string | null {
    const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
    return type && /^image\/(?:jpeg|jpg|png|gif|webp|avif)$/.test(type) ? type : null;
  }

  async function cover(input: string): Promise<{ contentType: string; bytes: Uint8Array } | null> {
    if (!input.startsWith('https://')) return null;
    // Amazon serves any size on request; a small one keeps the cards light.
    const url = input.replace(/\._S[XY]\d+_\./, '._SY300_.');
    const response = await fetchFn(url, { redirect: 'manual', signal: AbortSignal.timeout(30_000) });
    const contentType = coverType(response);
    if (!response.ok || !contentType) {
      await readAmazonBody(response);
      if (response.status >= 500) throw new AmazonHttpError(response.status);
      return null;
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    checkAmazonResponse(response, bytes);
    if (bytes.length === 0 || bytes.length > 2 * 1024 * 1024) return null;
    return { contentType, bytes };
  }

  // Sent documents have no cover at Amazon, so one is looked up by title at
  // Open Library. This is the only request that leaves for a third party.
  async function findCover(title: string, authors: string[]): Promise<{ contentType: string; bytes: Uint8Array } | null> {
    const query = new URLSearchParams({
      q: [title, ...authors].join(' ').slice(0, 200),
      limit: '5',
      // The edition fields only come back when their keys are asked for too.
      fields: 'key,title,cover_i,editions,editions.key,editions.title,editions.cover_i',
      // Asks for the edition in the reader's language when the book has one.
      lang: region.language,
    });
    const response = await fetchFn(`https://openlibrary.org/search.json?${query}`, {
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
      headers: { 'User-Agent': 'leido/0.1 (self-hosted reading tracker)' },
    });
    if (!response.ok) return null;
    type Found = { title?: unknown; cover_i?: unknown; editions?: { docs?: { cover_i?: unknown }[] } };
    const docs = ((await response.json()) as { docs?: Found[] }).docs ?? [];
    const plain = (value: unknown) =>
      String(value ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
    const wanted = plain(title);
    const sameTitle = (doc: Found) => plain(doc.title) !== '' && (wanted.startsWith(plain(doc.title)) || plain(doc.title).startsWith(wanted));
    // In order of preference: the edition that matched the search (usually the
    // one in the reader's language), a result carrying the title as searched,
    // and only then whatever cover the work has.
    const id = [
      ...docs.flatMap((doc) => (doc.editions?.docs ?? []).map((edition) => edition.cover_i)),
      ...docs.filter(sameTitle).map((doc) => doc.cover_i),
      ...docs.map((doc) => doc.cover_i),
    ].find((value) => typeof value === 'number' && value > 0);
    if (typeof id !== 'number') return null;
    const image = await fetchFn(`https://covers.openlibrary.org/b/id/${id}-M.jpg`, {
      redirect: 'follow',
      signal: AbortSignal.timeout(30_000),
      headers: { 'User-Agent': 'leido/0.1 (self-hosted reading tracker)' },
    });
    const contentType = coverType(image);
    if (!image.ok || !contentType) return null;
    const bytes = new Uint8Array(await image.arrayBuffer());
    if (bytes.length < 1000 || bytes.length > 2 * 1024 * 1024) return null;
    return { contentType, bytes };
  }

  async function insights(): Promise<unknown> {
    return withSession(async (current) => {
      const url = `${wwwOrigin(region)}/kindle/reading/insights/data`;
      const response = await amazonFetch(fetchFn, url, {
        headers: {
          Accept: 'application/json, text/plain, */*',
          'User-Agent': BROWSER_USER_AGENT,
          Referer: `${wwwOrigin(region)}/kindle/reading/insights`,
          Cookie: current.jar.header(),
        },
      });
      return readJson<unknown>(response, url);
    });
  }

  // Personal documents are listed by the "Manage Your Content" console.
  async function documents(): Promise<DocumentItem[]> {
    return withSession(async (current) => {
      const www = wwwOrigin(region);
      const listUrl = `${www}/hz/mycd/digital-console/contentlist/pdocs/dateDsc/`;
      const base = { 'User-Agent': BROWSER_USER_AGENT, 'Accept-Language': 'en-US,en;q=0.9' };
      const page = await amazonFetch(fetchFn, listUrl, { headers: { ...base, Cookie: current.jar.header() } });
      current.jar.absorb(page);
      const html = await readText(page, listUrl);
      const csrfToken =
        // The page carries several tokens for other services; this is the console's own.
        html.match(/var\s+csrfToken\s*=\s*["']([^"']+)["']/)?.[1] ??
        html.match(/name=["']csrfToken["']\s+value=["']([^"']+)["']/)?.[1];
      if (!csrfToken) throw new AmazonAuthError('the content console did not accept the session');

      const items: DocumentItem[] = [];
      const seen = new Set<string>();
      const pageSize = 100;
      for (let startIndex = 0; startIndex < 5000; startIndex += pageSize) {
        const url = `${www}/hz/mycd/digital-console/ajax`;
        const response = await amazonFetch(fetchFn, url, {
          method: 'POST',
          headers: {
            ...base,
            'Content-Type': 'application/x-www-form-urlencoded',
            Referer: listUrl,
            Cookie: current.jar.header(),
          },
          body: new URLSearchParams({
            activity: 'GetContentOwnershipData',
            activityInput: JSON.stringify({
              contentType: 'KindlePDoc',
              contentCategoryReference: 'pdocs',
              itemStatusList: ['Active'],
              fetchCriteria: { sortOrder: 'DESCENDING', sortIndex: 'DATE', startIndex, batchSize: pageSize, totalContentCount: -1 },
              surfaceType: 'LargeDesktop',
            }),
            csrfToken,
            clientId: 'MYCD_WebService',
          }).toString(),
        });
        const body = await readJson<{ GetContentOwnershipData?: { items?: Record<string, unknown>[]; numberOfItems?: number } }>(response, url);
        const batch = body.GetContentOwnershipData?.items;
        if (!Array.isArray(batch)) throw new SyntaxError('the content console answer has no items; its interface may have changed');
        let added = 0;
        for (const raw of batch) {
          if (typeof raw.asin !== 'string' || seen.has(raw.asin)) continue;
          seen.add(raw.asin);
          added += 1;
          const name = parseDocumentName(typeof raw.title === 'string' ? raw.title : raw.asin);
          items.push({
            asin: raw.asin,
            title: name.title,
            authors: name.authors,
            acquiredAt: toDate(raw.acquiredTime),
            sizeBytes: toNumber(raw.numericSize),
            markedRead: raw.readStatus === 'READ',
          });
        }
        const total = body.GetContentOwnershipData?.numberOfItems;
        if (batch.length < pageSize || added === 0 || (typeof total === 'number' && items.length >= total)) break;
      }
      return items;
    });
  }

  async function documentPosition(asin: string): Promise<DocumentPosition> {
    const path = `/FionaCDEServiceEngine/sidecar?type=PDOC&key=${encodeURIComponent(asin)}`;
    const url = `${SYNC_HOST}${path}`;
    let response: Response;
    try {
      response = await amazonFetch(fetchFn, url, { headers: signDeviceRequest(creds, 'GET', path) });
    } catch (error) {
      // 404 means Amazon has no synced position for the document: never opened.
      if (error instanceof AmazonHttpError && error.status === 404) return { position: null, syncTime: null };
      throw error;
    }
    const text = await readText(response, url);
    if (!text.trim()) return { position: null, syncTime: null };
    const body = JSON.parse(text) as {
      payload?: { records?: { type?: unknown; location?: unknown; creationTime?: unknown; lastModificationTime?: unknown }[] };
    };
    const records = body.payload?.records ?? [];
    const furthest = records.find((entry) => entry.type === 'kindle.lpr');
    // The furthest-read record keeps the time it was first created, so the most
    // recent time on any record (a bookmark, a highlight) is the better clue to
    // when the document was last touched.
    let latest: Date | null = null;
    for (const record of records) {
      for (const value of [record.creationTime, record.lastModificationTime]) {
        const time = syncDate(value);
        if (time && (!latest || time > latest)) latest = time;
      }
    }
    return { position: toNumber(furthest?.location), syncTime: latest };
  }

  return { library, detail, metadata, insights, cover, findCover, readerOrigin, documents, documentPosition };
}

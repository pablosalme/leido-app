export type FetchFn = typeof fetch;

export const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';

const TIMEOUT_MS = 30_000;
const MAX_BODY_BYTES = 8 * 1024 * 1024;
const DEFAULT_RETRY_MS = 3600_000;
const CHALLENGE_PREFIX = 64 * 1024;

// Amazon no longer accepts the session: the user has to sign in again.
export class AmazonAuthError extends Error {}
// Amazon answered with a robot check. Never retried in a loop.
export class AmazonChallengeError extends Error {}

export class AmazonHttpError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`Amazon returned HTTP ${status}`);
    this.status = status;
  }
}

export class AmazonRateLimitError extends AmazonHttpError {
  private readonly retryAfter: string | null;

  constructor(retryAfter: string | null = null, status = 429) {
    super(status);
    this.retryAfter = retryAfter;
  }

  retryAt(now: Date): string {
    const value = this.retryAfter?.trim() ?? '';
    // Retry-After is either a number of seconds or an HTTP date.
    const time = /^\d+$/.test(value) ? now.getTime() + Number(value) * 1000 : Date.parse(value);
    const valid = time > now.getTime() && Number.isFinite(new Date(time).getTime());
    return new Date(valid ? time : now.getTime() + DEFAULT_RETRY_MS).toISOString();
  }
}

export function isAmazonPause(error: unknown): error is AmazonChallengeError | AmazonRateLimitError {
  return error instanceof AmazonChallengeError || error instanceof AmazonRateLimitError;
}

function isChallenge(body: string | Uint8Array): boolean {
  // A cover endpoint can send a text challenge with an image content type.
  // Ignore binary image data and its embedded titles.
  if (typeof body !== 'string' && /[\0\uFFFD]/.test(new TextDecoder().decode(body.subarray(0, 64)))) return false;
  const start = (typeof body === 'string'
    ? body.slice(0, CHALLENGE_PREFIX)
    : new TextDecoder().decode(body.subarray(0, CHALLENGE_PREFIX))).trimStart();
  // A library, document or metadata response can include a book called "Robot
  // Check". Only consider error fields in structured data.
  if (/^(?:[\[{]|[\w.]+\s*\()/.test(start)) {
    const message = /"(?:error|code|errorCode|message|type|__type)"\s*:\s*"[^"]*(?:captcha|robot[ _-]*check|(?:verification|challenge)[ _-]*required)/i;
    const flag = /"(?:captcha|captchaRequired|verificationRequired|challengeRequired)"\s*:\s*true/i;
    return message.test(start) || flag.test(start);
  }
  return /robot\s*check|captcha|api-services-support@amazon\.com/i.test(start);
}

// Inspect verification and rate limits before any endpoint-specific handling
// of redirects, expired sessions, missing covers or missing document positions.
export function checkAmazonResponse(response: Response, body: string | Uint8Array): void {
  const { status, headers } = response;
  const retryAfter = headers.get('retry-after');
  const limit = status === 429 || (status === 503 && retryAfter !== null)
    ? new AmazonRateLimitError(retryAfter, status)
    : undefined;
  const redirect = status >= 300 && status < 400 ? headers.get('location')?.split(/[?#]/)[0] : null;
  if (
    /^(captcha|challenge)$/i.test(headers.get('x-amzn-waf-action') ?? '') ||
    /\/(?:errors\/validateCaptcha|ap\/(?:cvf|challenge|mfa)|captcha)(?:\/|$)/i.test(redirect ?? '') ||
    isChallenge(body)
  ) {
    throw new AmazonChallengeError('Amazon requires verification', { cause: limit });
  }
  if (limit) throw limit;
}

export async function readAmazonBody(response: Response): Promise<string> {
  let text: string;
  try {
    text = await response.text();
  } catch (error) {
    // A broken body must not hide a 429 or an explicit challenge header.
    checkAmazonResponse(response, '');
    throw error;
  }
  checkAmazonResponse(response, text);
  if (text.length > MAX_BODY_BYTES) throw new Error('Amazon answered with an unexpectedly large body');
  return text;
}

function describe(url: string): string {
  const parsed = new URL(url);
  return `${parsed.host}${parsed.pathname}`;
}

// Redirects are never followed: credentials must not travel to another host.
export async function amazonFetch(
  fetchFn: FetchFn,
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  const response = await fetchFn(url, {
    ...init,
    redirect: 'manual',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    await readAmazonBody(response);
    if ((response.status >= 300 && response.status < 400) || response.status === 401 || response.status === 403) {
      throw new AmazonAuthError(`${describe(url)} rejected the session (HTTP ${response.status})`);
    }
    throw new AmazonHttpError(response.status);
  }
  return response;
}

export async function readText(response: Response, _url: string): Promise<string> {
  const text = await readAmazonBody(response);
  if (!response.ok) throw new AmazonHttpError(response.status);
  return text;
}

export async function readJson<T>(response: Response, url: string): Promise<T> {
  const text = await readText(response, url);
  if (text.trimStart().startsWith('<')) {
    throw new AmazonAuthError(`${describe(url)} answered with a page instead of data; the session is likely not signed in`);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new SyntaxError(`${describe(url)} answered with invalid JSON`);
  }
}

export class CookieJar {
  private readonly cookies = new Map<string, string>();

  set(name: string, value: string): void {
    this.cookies.set(name, value);
  }

  get(name: string): string | undefined {
    return this.cookies.get(name);
  }

  get size(): number {
    return this.cookies.size;
  }

  absorb(response: Response): void {
    for (const line of response.headers.getSetCookie()) {
      const [pair = ''] = line.split(';');
      const separator = pair.indexOf('=');
      if (separator > 0) {
        this.cookies.set(pair.slice(0, separator).trim(), pair.slice(separator + 1).trim());
      }
    }
  }

  header(): string {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  }

  static fromHeader(header: string): CookieJar {
    const jar = new CookieJar();
    for (const part of header.split(';')) {
      const separator = part.indexOf('=');
      if (separator > 0) {
        jar.set(part.slice(0, separator).trim(), part.slice(separator + 1).trim());
      }
    }
    return jar;
  }
}

import { createHash, randomBytes } from 'node:crypto';
import type { Credentials, PendingRegistration } from '../db.ts';
import { apiOrigin, cookieDomain, type Region, wwwOrigin } from '../regions.ts';
import { type FetchFn, readAmazonBody } from './http.ts';

// Amazon has no public API for reading progress. Like the Kindle apps, the
// service registers itself as a device on the account: the user signs in on
// Amazon's own page (password and 2FA never pass through here) and Amazon hands
// back device credentials that keep working until the device is deregistered.
// The device profile is the one community clients use (the Audible iOS app).
const DEVICE_TYPE = 'A2CZJZGLK2JJVM';

export function newPendingRegistration(region: Region): PendingRegistration {
  const serial = randomBytes(16).toString('hex').toUpperCase();
  return {
    region: region.key,
    serial,
    verifier: randomBytes(32).toString('base64url'),
    clientId: Buffer.from(`${serial}#${DEVICE_TYPE}`).toString('hex'),
  };
}

export function signInUrl(region: Region, pending: PendingRegistration): string {
  const challenge = createHash('sha256').update(pending.verifier).digest('base64url');
  const params = new URLSearchParams({
    'openid.oa2.response_type': 'code',
    'openid.oa2.code_challenge_method': 'S256',
    'openid.oa2.code_challenge': challenge,
    'openid.return_to': `${wwwOrigin(region)}/ap/maplanding`,
    'openid.assoc_handle': `amzn_audible_ios_${region.country}`,
    'openid.identity': 'http://specs.openid.net/auth/2.0/identifier_select',
    pageId: 'amzn_audible_ios',
    accountStatusPolicy: 'P1',
    'openid.claimed_id': 'http://specs.openid.net/auth/2.0/identifier_select',
    'openid.mode': 'checkid_setup',
    'openid.ns.oa2': 'http://www.amazon.com/ap/ext/oauth/2',
    'openid.oa2.client_id': `device:${pending.clientId}`,
    'openid.ns.pape': 'http://specs.openid.net/extensions/pape/1.0',
    marketPlaceId: region.marketplace,
    'openid.oa2.scope': 'device_auth_access',
    forceMobileLayout: 'true',
    'openid.ns': 'http://specs.openid.net/auth/2.0',
    'openid.pape.max_auth_age': '0',
  });
  return `${wwwOrigin(region)}/ap/signin?${params}`;
}

export function authorizationCode(region: Region, landingUrl: string): string {
  let url: URL;
  try {
    url = new URL(landingUrl.trim());
  } catch {
    throw new Error('that is not a web address; copy the whole address of the page Amazon lands on after sign-in');
  }
  if (url.origin !== wwwOrigin(region)) {
    throw new Error(`the address must start with ${wwwOrigin(region)}; got ${url.origin}`);
  }
  const code = url.searchParams.get('openid.oa2.authorization_code');
  if (!code) {
    throw new Error('the address has no authorization code; copy the whole address of the page Amazon lands on after sign-in');
  }
  return code;
}

type CustomerInfo = { user_id?: unknown; customer_id?: unknown };

// Device serials and tokens change on every login. Keep only a fingerprint
// of the stable customer identifier, never the name or email in this extension.
function readerFingerprint(info: CustomerInfo | undefined): string | null {
  const id = info?.user_id ?? info?.customer_id;
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]+$/.test(id) || /^(?:0+|null|unknown|anonymous)$/i.test(id)) return null;
  return createHash('sha256').update(`leido:amazon:${id}`).digest('hex');
}

type RegisterResponse = {
  response?: {
    success?: {
      extensions?: { customer_info?: CustomerInfo };
      customer_info?: CustomerInfo;
      tokens?: {
        bearer?: { refresh_token?: string };
        mac_dms?: { adp_token?: string; device_private_key?: string };
      };
    };
    error?: { code?: string; message?: string };
  };
};

export async function registerDevice(
  region: Region,
  pending: PendingRegistration,
  code: string,
  deviceName: string,
  fetchFn: FetchFn = fetch,
  now = new Date(),
): Promise<Credentials & { readerFingerprint: string | null }> {
  const response = await fetchFn(`${apiOrigin(region)}/auth/register`, {
    method: 'POST',
    redirect: 'manual',
    signal: AbortSignal.timeout(30_000),
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'leido/0.1' },
    body: JSON.stringify({
      requested_token_type: ['bearer', 'mac_dms', 'website_cookies', 'store_authentication_cookie'],
      cookies: { website_cookies: [], domain: cookieDomain(region) },
      registration_data: {
        domain: 'Device',
        app_version: '3.56.2',
        device_serial: pending.serial,
        device_type: DEVICE_TYPE,
        device_name: deviceName,
        os_version: '15.0.0',
        software_version: '35602678',
        device_model: 'iPhone',
        app_name: 'leido',
      },
      auth_data: {
        client_id: pending.clientId,
        authorization_code: code,
        code_verifier: pending.verifier,
        code_algorithm: 'SHA-256',
        client_domain: 'DeviceLegacy',
      },
      requested_extensions: ['device_info', 'customer_info'],
    }),
  });
  const responseText = await readAmazonBody(response);
  let body: RegisterResponse = {};
  try {
    body = JSON.parse(responseText) as RegisterResponse;
  } catch {
    // Reported below with the HTTP status.
  }
  const success = body.response?.success;
  const tokens = success?.tokens;
  const refreshToken = tokens?.bearer?.refresh_token;
  const adpToken = tokens?.mac_dms?.adp_token;
  const devicePrivateKey = tokens?.mac_dms?.device_private_key;
  if (!response.ok || !refreshToken || !adpToken || !devicePrivateKey) {
    // Never echo raw upstream text. It can contain device credentials.
    const reason = body.response?.error?.message === 'Invalid code' ? 'Invalid code' : 'start sign-in again';
    throw new Error(`Amazon refused the registration (HTTP ${response.status}): ${reason}`);
  }
  return {
    readerFingerprint: readerFingerprint(success?.extensions?.customer_info ?? success?.customer_info),
    region: region.key,
    serial: pending.serial,
    deviceName,
    refreshToken,
    adpToken,
    devicePrivateKey,
    registeredAt: now.toISOString(),
  };
}

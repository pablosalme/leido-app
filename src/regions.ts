// Amazon stores. `marketplace` is the retail marketplace id and `country` the
// suffix of the sign-in association handle. The Cloud Reader host differs per
// store (leer.amazon.es, lesen.amazon.de…), so it is discovered at runtime from
// the redirect of read.amazon.<tld> rather than listed here.
export type Region = {
  key: string;
  tld: string;
  country: string;
  marketplace: string;
  // Language most books of this store are read in, used to pick cover editions.
  language: string;
};

export const REGIONS: Region[] = [
  { key: 'com', tld: 'com', country: 'us', marketplace: 'ATVPDKIKX0DER', language: 'en' },
  { key: 'uk', tld: 'co.uk', country: 'uk', marketplace: 'A1F83G8C2ARO7P', language: 'en' },
  { key: 'de', tld: 'de', country: 'de', marketplace: 'A1PA6795UKMFR9', language: 'de' },
  { key: 'fr', tld: 'fr', country: 'fr', marketplace: 'A13V1IB3VIYZZH', language: 'fr' },
  { key: 'es', tld: 'es', country: 'es', marketplace: 'A1RKKUPIHCS9HS', language: 'es' },
  { key: 'it', tld: 'it', country: 'it', marketplace: 'APJ6JRA9NG5V4', language: 'it' },
  { key: 'jp', tld: 'co.jp', country: 'jp', marketplace: 'A1VC38T7YXB528', language: 'ja' },
  { key: 'ca', tld: 'ca', country: 'ca', marketplace: 'A2EUQ1WTGCTBG2', language: 'en' },
  { key: 'au', tld: 'com.au', country: 'au', marketplace: 'A39IBJ37TRP1C6', language: 'en' },
  { key: 'br', tld: 'com.br', country: 'br', marketplace: 'A2Q3Y263D00KWC', language: 'pt' },
  { key: 'in', tld: 'in', country: 'in', marketplace: 'A21TJRUUN4KGV', language: 'en' },
];

export function regionFor(key: string): Region {
  const wanted = key.toLowerCase().replace(/^amazon\./, '');
  const region = REGIONS.find((r) => r.key === wanted || r.tld === wanted);
  if (!region) {
    throw new Error(
      `unknown LEIDO_REGION "${key}". Use one of: ${REGIONS.map((r) => r.key).join(', ')}`,
    );
  }
  return region;
}

export const wwwOrigin = (region: Region) => `https://www.amazon.${region.tld}`;
export const apiOrigin = (region: Region) => `https://api.amazon.${region.tld}`;
export const cookieDomain = (region: Region) => `.amazon.${region.tld}`;

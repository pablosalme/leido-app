import { regionFor, type Region } from './regions.ts';

export type Config = {
  region: Region;
  // True when the environment fixes the value, so the setup page cannot change it.
  regionLocked: boolean;
  timeZoneLocked: boolean;
  dataDir: string;
  port: number;
  host: string;
  publicMode: boolean;
  container: boolean;
  timeZone: string;
  adminToken: string | null;
  deviceName: string;
  pollIdleSec: number;
  pollActiveSec: number;
  activeWindowSec: number;
  sessionGapSec: number;
  finishedPercent: number;
  maxSessionSec: number;
  startedPercent: number;
  coverLookup: boolean;
  readerOrigin: string | null;
  mcpEnabled: boolean;
  mcpToken: string | null;
  mcpAllowedOrigins: string[];
  mcpRatePerMinute: number;
};

function int(env: NodeJS.ProcessEnv, name: string, fallback: number, min: number): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min) {
    throw new Error(`${name} must be a number >= ${min}, got "${raw}"`);
  }
  return value;
}

export type StoredSettings = { region?: string; timeZone?: string };

function allowedOrigins(raw = ''): string[] {
  return raw.split(',').map((item) => item.trim()).filter(Boolean).map((item) => {
    const url = URL.parse(item);
    if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password ||
        url.pathname !== '/' || url.search || url.hash) {
      throw new Error('LEIDO_MCP_ALLOWED_ORIGINS must contain only HTTP or HTTPS origins');
    }
    return url.origin;
  });
}

export function isTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone });
    return true;
  } catch {
    return false;
  }
}

// The environment wins; then what the setup page saved; then sensible defaults
// (the machine's own time zone), so that nothing has to be configured by hand.
export function loadConfig(env: NodeJS.ProcessEnv = process.env, stored: StoredSettings = {}): Config {
  const fromEnv = env.LEIDO_TZ || env.TZ;
  const timeZone = fromEnv || stored.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  if (!isTimeZone(timeZone)) {
    throw new Error(`LEIDO_TZ "${timeZone}" is not a valid IANA time zone`);
  }
  const adminToken = env.LEIDO_ADMIN_TOKEN || null;
  if (adminToken && adminToken.length < 16) {
    throw new Error('LEIDO_ADMIN_TOKEN must be at least 16 characters');
  }
  const mcpToken = env.LEIDO_MCP_TOKEN || null;
  if (mcpToken && mcpToken.length < 16) {
    throw new Error('LEIDO_MCP_TOKEN must be at least 16 characters');
  }
  const port = int(env, 'LEIDO_PORT', 8787, 1);
  if (!Number.isInteger(port) || port > 65535) throw new Error('LEIDO_PORT must be an integer from 1 through 65535');
  const publicMode = env.LEIDO_PUBLIC === '1';
  // The container must listen on its network interface for Docker's loopback
  // port mapping to work. This alone never enables public requests or CORS.
  const container = env.LEIDO_CONTAINER === '1';
  return {
    region: regionFor(env.LEIDO_REGION || stored.region || 'com'),
    regionLocked: Boolean(env.LEIDO_REGION),
    timeZoneLocked: Boolean(fromEnv),
    dataDir: env.LEIDO_DATA_DIR || './data',
    port,
    host: publicMode || container ? '0.0.0.0' : '127.0.0.1',
    publicMode,
    container,
    timeZone,
    adminToken,
    deviceName: env.LEIDO_DEVICE_NAME || 'leido',
    pollIdleSec: int(env, 'LEIDO_POLL_IDLE_SEC', 600, 60),
    pollActiveSec: int(env, 'LEIDO_POLL_ACTIVE_SEC', 90, 45),
    activeWindowSec: int(env, 'LEIDO_ACTIVE_WINDOW_SEC', 1200, 60),
    sessionGapSec: int(env, 'LEIDO_SESSION_GAP_SEC', 1800, 60),
    finishedPercent: int(env, 'LEIDO_FINISHED_PERCENT', 97, 50),
    maxSessionSec: int(env, 'LEIDO_MAX_SESSION_SEC', 4 * 3600, 600),
    startedPercent: int(env, 'LEIDO_STARTED_PERCENT', 5, 0),
    coverLookup: env.LEIDO_COVER_LOOKUP?.toLowerCase() === 'on',
    readerOrigin: env.LEIDO_READER_ORIGIN || null,
    mcpEnabled: !['0', 'off', 'false', 'no'].includes((env.LEIDO_MCP || 'on').toLowerCase()),
    mcpToken,
    mcpAllowedOrigins: allowedOrigins(env.LEIDO_MCP_ALLOWED_ORIGINS),
    mcpRatePerMinute: int(env, 'LEIDO_MCP_RATE_PER_MINUTE', 120, 1),
  };
}

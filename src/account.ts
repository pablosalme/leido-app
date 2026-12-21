import { authorizationCode, newPendingRegistration, registerDevice, signInUrl } from './amazon/register.ts';
import { AmazonChallengeError, AmazonRateLimitError, isAmazonPause } from './amazon/http.ts';
import type { Config } from './config.ts';
import {
  type Db,
  kvDelete,
  kvGet,
  kvSet,
  loadCredentials,
  loadPollState,
  type PendingRegistration,
  saveCredentials,
  savePollState,
} from './db.ts';
import { regionFor } from './regions.ts';

type Pending = PendingRegistration & {
  timeZone: string;
  publicMode: boolean;
  coverLookup: boolean;
  reuseHistory: boolean;
};

function write<T>(db: Db, update: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = update();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

// Older installations and imported histories have no reader identifier.
// Even a hidden book, a cached cover or a streak is part of that history.
export function needsHistoryConfirmation(db: Db): boolean {
  if (kvGet(db, 'readerFingerprint') !== null) return false;
  return Boolean(db.prepare(`SELECT 1 WHERE EXISTS (SELECT 1 FROM books)
    OR EXISTS (SELECT 1 FROM sessions) OR EXISTS (SELECT 1 FROM observations)
    OR EXISTS (SELECT 1 FROM covers)
    OR EXISTS (SELECT 1 FROM kv WHERE key IN ('insights', 'pollState', 'credentials'))`).get());
}

const CONFIRM_HISTORY = 'Confirm that the saved history belongs to this Amazon account.';
const START_AGAIN = 'Start again from the first step.';

function checkRegistrationDelay(db: Db) {
  const retryAt = kvGet<string>(db, 'registrationRetryAt');
  if (retryAt && Date.parse(retryAt) > Date.now()) {
    throw new Error('Amazon asked Leído to wait until ' + retryAt + ' before signing in again.');
  }
}

export function startLogin(db: Db, config: Config, reuseHistory = false): string {
  checkRegistrationDelay(db);
  if (needsHistoryConfirmation(db) && !reuseHistory) throw new Error(CONFIRM_HISTORY);
  const pending: Pending = {
    ...newPendingRegistration(config.region),
    timeZone: config.timeZone,
    publicMode: config.publicMode,
    coverLookup: config.coverLookup,
    reuseHistory,
  };
  kvSet(db, 'pendingRegistration', pending);
  return signInUrl(config.region, pending);
}

export async function finishLogin(db: Db, config: Config, landingUrl: string, fetchFn?: typeof fetch): Promise<void> {
  checkRegistrationDelay(db);
  const pending = kvGet<Pending>(db, 'pendingRegistration');
  if (!pending || pending.publicMode !== config.publicMode || pending.coverLookup !== config.coverLookup ||
      (config.regionLocked && pending.region !== config.region.key)) {
    throw new Error(START_AGAIN);
  }
  if (!pending.reuseHistory && needsHistoryConfirmation(db)) throw new Error(CONFIRM_HISTORY);
  const region = regionFor(pending.region);
  const timeZone = config.timeZoneLocked ? config.timeZone : pending.timeZone;
  const { readerFingerprint, ...credentials } = await registerDevice(
    region, pending, authorizationCode(region, landingUrl), config.deviceName, fetchFn,
  ).catch((error: unknown) => {
    if (!isAmazonPause(error)) throw error;
    const limit = error instanceof AmazonChallengeError ? error.cause : error;
    if (limit instanceof AmazonRateLimitError) {
      const current = kvGet<string>(db, 'registrationRetryAt');
      const retryAt = limit.retryAt(new Date());
      if (!current || retryAt > current) kvSet(db, 'registrationRetryAt', retryAt);
    }
    if (error instanceof AmazonChallengeError) {
      throw new Error('Complete the verification on Amazon, then start sign-in again.');
    }
    checkRegistrationDelay(db);
    throw error;
  });
  // A logout or another sign-in can happen while Amazon is answering. Check
  // again under a write lock, before changing credentials or any settings.
  const reason = write(db, () => {
    if (kvGet<Pending>(db, 'pendingRegistration')?.serial !== pending.serial) return START_AGAIN;
    kvDelete(db, 'pendingRegistration');
    const previous = kvGet<string>(db, 'readerFingerprint');
    if (previous !== null && previous !== readerFingerprint) {
      return readerFingerprint === null
        ? 'Amazon did not identify this reader. The saved history is unchanged.'
        : 'This history belongs to a different Amazon account. Use a separate LEIDO_DATA_DIR for another reader.';
    }
    if (!pending.reuseHistory && needsHistoryConfirmation(db)) return CONFIRM_HISTORY;
    if (readerFingerprint !== null) kvSet(db, 'readerFingerprint', readerFingerprint);
    saveCredentials(db, credentials);
    kvDelete(db, 'signedOut');
    kvDelete(db, 'registrationRetryAt');
    kvSet(db, 'settings', { region: region.key, timeZone });
    savePollState(db, { ...loadPollState(db), needsLogin: false, lastError: null });
    return null;
  });
  if (reason) throw new Error(`${reason} Remove the new device manually in your Amazon account.`);
  config.region = region;
  config.timeZone = timeZone;
}

export function logout(db: Db): void {
  db.exec('PRAGMA secure_delete = ON');
  write(db, () => {
    kvDelete(db, 'credentials');
    kvDelete(db, 'pendingRegistration');
    kvSet(db, 'signedOut', true);
  });
}

export function deleteHistory(db: Db): void {
  // An old poll must not put its reader's books back after deletion. In WAL
  // mode this requires all other Leído connections to have closed first.
  db.exec('PRAGMA locking_mode = EXCLUSIVE; PRAGMA secure_delete = ON');
  try {
    write(db, () => {
      if (loadCredentials(db) || kvGet(db, 'pendingRegistration')) {
        throw new Error('Run logout first to remove local credentials and cancel any sign-in.');
      }
      db.exec('DELETE FROM sessions; DELETE FROM observations; DELETE FROM covers; DELETE FROM books;');
      for (const key of ['readerFingerprint', 'insights', 'pollState']) kvDelete(db, key);
    });
  } catch (error) {
    if ((error as { errcode?: number }).errcode === 5) {
      throw new Error('Stop Leído and any other clients using this data folder before deleting its history.');
    }
    throw error;
  } finally {
    db.exec('PRAGMA locking_mode = NORMAL');
  }
}

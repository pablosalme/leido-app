import type { AmazonClient } from './amazon/client.ts';
import type { Config } from './config.ts';
import { type Db, loadCredentials, loadPollState } from './db.ts';
import { nextPollDelayMs, pollOnce, type PollResult } from './tracker.ts';

// A single timer and a single flight serve startup, the background loop and
// owner retries. An owner retry always replaces the old schedule on completion.
export function createPoller(deps: {
  db: Db;
  config: Config;
  client: () => AmazonClient;
  log: (message: string) => void;
}) {
  const { db, config, log } = deps;
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<PollResult> | undefined;
  let stopped = false;

  function schedule(): void {
    clearTimeout(timer);
    if (stopped || !loadCredentials(db)) return;
    const state = loadPollState(db);
    const delay = nextPollDelayMs(config, state, new Date());
    if (delay === null) {
      // The CLI can complete a manual retry in a separate process. Only check
      // local SQLite until it does so. Never contact Amazon on this timer.
      timer = setTimeout(schedule, 30_000);
    } else {
      timer = setTimeout(() => { void run(); }, delay);
    }
    timer.unref();
  }

  async function attempt(manual: boolean): Promise<PollResult> {
    if (stopped || !loadCredentials(db)) return { ok: false, error: 'Not connected to Amazon.', books: 0, changed: 0 };
    try {
      return await pollOnce({ db, config, client: deps.client(), log, manual });
    } catch {
      const error = 'Could not start the sync. Check the local data folder and account settings.';
      log('[poll] ' + error);
      return { ok: false, error, books: 0, changed: 0 };
    }
  }

  function run(manual = false): Promise<PollResult> {
    if (running) return running;
    clearTimeout(timer);
    running = attempt(manual).finally(() => {
      running = undefined;
      schedule();
    });
    return running;
  }

  return {
    run,
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}

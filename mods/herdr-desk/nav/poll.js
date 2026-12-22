// When the tab row runs `usagebar notify` for the usage toasts: pure, so `node --test` can run it (poll.test.mjs).
// The timer comes every 15 s (every 60 s while the window is out of sight); this says whether that tick asks.

/** How long it waits when asking is pointless: no agent is open, or the collector could not be started. */
export const QUIET_MS = 5 * 60 * 1000;

/**
 * Whether to ask now. st: alerts (false: the person turned the toasts off), agents (how many are open), last (ms
 * of the last ask, 0: never), missingAt (ms when the collector last failed to start, 0: it started).
 * Off: never. No collector: again after 5 minutes. No agent open: nothing here is using a limit, so every
 * 5 minutes is enough; with an agent, every tick.
 */
export function pollDue(st, now) {
  if (st.alerts === false) return false;
  if (st.missingAt && now - st.missingAt < QUIET_MS) return false;
  if (!st.agents && st.last && now - st.last < QUIET_MS) return false;
  return true;
}

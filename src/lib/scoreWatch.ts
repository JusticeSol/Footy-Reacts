import type { Fixture } from "./types";
import { MATCH_DURATION_MS } from "./repo/shared";

/** How far ahead of a kickoff the watcher is willing to wait for it. */
const LOOKAHEAD_MS = 6 * 3_600_000;
/** Past this, a game with no result is the provider's problem, not worth waiting on. */
const GIVE_UP_MS = 4 * 3_600_000;
/** Between refreshes while a game is on. */
const POLL_MS = 5 * 60_000;
/** Longest single wait for a kickoff, so a moved kickoff time is noticed. */
const MAX_WAIT_MS = 30 * 60_000;
/** How long after the whistle new reactions are still worth fetching every round. */
const REACTIONS_AFTER_MS = 3 * 3_600_000;

type Watched = Pick<Fixture, "kickoffUtc" | "status">;

/**
 * How long until scores are worth refreshing again, or null when no game is on
 * or close enough to wait for.
 */
export function nextScoreCheck(fixtures: Watched[], now: number = Date.now()): number | null {
  let wait: number | null = null;
  for (const f of fixtures) {
    if (f.status === "finished" || f.status === "postponed") continue;
    const untilKickoff = Date.parse(f.kickoffUtc) - now;
    if (untilKickoff > LOOKAHEAD_MS || untilKickoff < -GIVE_UP_MS) continue;
    const w = untilKickoff <= 0 ? POLL_MS : Math.min(Math.max(untilKickoff, POLL_MS), MAX_WAIT_MS);
    wait = wait === null ? w : Math.min(wait, w);
  }
  return wait;
}

/**
 * Whether reactions and highlights are worth fetching now: from kickoff until
 * three hours after the whistle, when most creators have posted. Previews come
 * in over days and are left to the daily sync.
 */
export function reactionWindowOpen(fixtures: Watched[], now: number = Date.now()): boolean {
  return fixtures.some((f) => {
    if (f.status === "postponed") return false;
    const kickoff = Date.parse(f.kickoffUtc);
    return now >= kickoff && now <= kickoff + MATCH_DURATION_MS + REACTIONS_AFTER_MS;
  });
}

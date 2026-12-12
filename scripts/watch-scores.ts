import { appendFileSync } from "node:fs";
import { loadEnv } from "./env";
import { runFixturesSync, runHighlightsSync, runTakesSync } from "../src/lib/jobs";
import { getRepo } from "../src/lib/repo";
import { nextScoreCheck, reactionWindowOpen } from "../src/lib/scoreWatch";

loadEnv();

/**
 * Keeps a matchday fresh: scores every five minutes while a game is on, and new
 * reactions and highlights every fifteen from kickoff until three hours after
 * the whistle. Exits when neither is needed.
 *
 * GitHub starts scheduled jobs when it likes (one to three times a day here,
 * against dozens scheduled), so nothing that must happen at full time can rely
 * on a schedule. This stays running instead. GitHub stops a job at six hours,
 * so near that it exits with more=true and the workflow starts a fresh one.
 */
const RUN_FOR_MS = 5.5 * 3_600_000;
const MAX_FAILURES = 6;
const REACTIONS_EVERY_MS = 15 * 60_000;
/** Each round looks back this far, so a missed round is caught by the next. */
const REACTIONS_LOOKBACK_HOURS = 12;

async function fetchReactions() {
  try {
    const t = await runTakesSync({ sinceHours: REACTIONS_LOOKBACK_HOURS });
    console.log(`[takes] saw ${t.videosSeen} uploads, added ${t.takesAdded} takes`);
  } catch (err) {
    console.warn(`[takes] failed: ${(err as Error).message}`);
  }
  try {
    const h = await runHighlightsSync({ sinceHours: REACTIONS_LOOKBACK_HOURS });
    console.log(`[highlights] saw ${h.videosSeen} uploads, added ${h.highlightsAdded} highlights`);
  } catch (err) {
    console.warn(`[highlights] failed: ${(err as Error).message}`);
  }
}

async function main() {
  const deadline = Date.now() + RUN_FOR_MS;
  let failures = 0;
  let lastReactions = 0;

  for (;;) {
    let wait: number | null;
    try {
      await runFixturesSync();
      const fixtures = await getRepo().listFixtures();
      wait = nextScoreCheck(fixtures);
      failures = 0;

      if (reactionWindowOpen(fixtures)) {
        if (Date.now() - lastReactions >= REACTIONS_EVERY_MS) {
          lastReactions = Date.now();
          await fetchReactions();
        }
        const untilReactions = Math.max(60_000, lastReactions + REACTIONS_EVERY_MS - Date.now());
        wait = wait === null ? untilReactions : Math.min(wait, untilReactions);
      }
    } catch (err) {
      failures += 1;
      console.warn(`[scores] failed (${failures}): ${(err as Error).message}`);
      if (failures >= MAX_FAILURES) throw err;
      wait = 60_000;
    }

    if (wait === null) {
      console.log("[scores] no game on or coming up, done");
      return;
    }
    if (Date.now() + wait > deadline) {
      console.log("[scores] time limit, handing over");
      if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, "more=true\n");
      return;
    }
    console.log(`[scores] ${new Date().toISOString()} next check in ${Math.round(wait / 60_000)} min`);
    await new Promise((r) => setTimeout(r, wait));
  }
}

main().catch((err: Error) => {
  console.error(`[scores] failed: ${err.message}`);
  process.exit(1);
});

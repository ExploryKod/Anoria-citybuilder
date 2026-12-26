/**
 * Full simulation tick owned by the game session (not scene.update).
 */

import { getOrCreateAccountingContext } from './createAccountingContext.js';
import { getOrCreateGameplayContext } from './createGameplayContext.js';
import {
  persistGameplayTurn,
  processGameTurnBudget,
} from './runGameTurnEconomy.js';
import { syncSessionHud } from './syncSessionHud.js';
import { isLoseMode } from '../config/loseMode.js';
import { isDeathGameOverReached } from './gameplayMortalityState.js';
import { followFoundersHunger } from './foundersHunger.js';
import { followHouseMoves } from './houseMoves.js';
import { tickPerfEnabled } from '../core/diagnostics/tickPerf.js';
import { createCoalescedRefresh } from './coalescedRefresh.js';

/** The HUD is read at most this often (ms), however many game turns pass. */
const HUD_REFRESH_MS = 750;
const hudRefresh = createCoalescedRefresh({ minIntervalMs: HUD_REFRESH_MS });

/**
 * @param {object} params
 * @param {number} params.time
 * @param {boolean} [params.hosted] the Rust server computed this day: only what it does not compute runs here
 * @param {() => boolean} params.shouldAbort
 * @param {object} params.city
 * @param {object} params.scene
 * @param {{ runSimulation: Function }} params.runtime
 * @param {object} params.housing
 * @param {object} [params.employment]
 * @param {object} params.gameStore
 * @param {{ updateTimeDisplay: Function, showGameOver?: Function }} params.gameUI
 * @param {() => Promise<void>} params.refreshEmploymentPresentation
 * @param {{ enabled?: boolean, checkObjectives: Function }} params.objectivesTracker
 * @param {() => void} [params.onGameOver]
 * @param {() => Promise<void>} [params.presentIncomingNewsEvents] — injected at the edge (presentation owns the modal)
 * @param {(toast: { id: string, kind: string, duration: number, priority: number, text: string }) => void} params.showTutorialToast — injected at the edge (presentation owns the toasts)
 * @param {() => void} params.syncLimitedBuildingButtonsOnHamletChange — sets the buttons of the buildings limited per hamlet (`maxPerHamlet`) when the hamlet is not the one seen before
 * @param {(state: { progress: object | null, justCompleted: object | null }) => void} params.showTutorialObjective — shows the objective counter of the tutorial's current step
 * @param {(allowed: string[] | null) => void} params.applyTutorialAllowedTools — greys out the construction buttons the tutorial's current step does not allow
 * @param {(toastId: string) => void} params.hideTutorialToast — takes a tutorial toast off the screen (the player did what it points at)
 * @param {boolean} [params.silent] — batch-advance interim day (see SPEED_LEVELS_DAYS): runs the
 *   simulation (ECS + economy) exactly as a normal day, but skips scene/HUD/notification
 *   presentation, which a fast-forward batch defers to its last (non-silent) day. Safe because
 *   `city.tiles`/mesh sync inside `scene.update` only mirrors state for rendering — the ECS
 *   contexts (housing, employment, parcels, supply) each read/write their own store, not
 *   `city.tiles` — see project_game_speed_fast_forward_deferred memory for the audit.
 */
export async function runGameTick({
  time,
  shouldAbort,
  city,
  scene,
  runtime,
  housing,
  employment,
  gameStore,
  gameUI,
  refreshEmploymentPresentation,
  objectivesTracker,
  onGameOver,
  presentIncomingNewsEvents,
  showTutorialToast,
  hideTutorialToast,
  applyTutorialAllowedTools,
  showTutorialObjective,
  syncLimitedBuildingButtonsOnHamletChange,
  silent = false,
  hosted = false,
}) {
  if (shouldAbort()) {
    return;
  }

  // Measurement only: the milliseconds each stage of the day took, reported once at the end of a complete tick (dev builds).
  const stageMs = {};
  let lapStartedAt = performance.now();
  const lap = (stage) => {
    const now = performance.now();
    stageMs[stage] = (stageMs[stage] ?? 0) + (now - lapStartedAt);
    lapStartedAt = now;
  };

  if (!silent) {
    gameUI.updateTimeDisplay(time);
  }
  city.update();
  lap('city');

  if (shouldAbort()) {
    return;
  }

  // No scene update before the simulation: the ECS never reads the scene (the interim days of a fast-forward batch run it with no scene update at all), a
  // placement or a demolition by the player runs its own update, and the one after the simulation draws the same day. A second one here only redid the whole city's work.
  try {
    await runtime.runSimulation({ city, time, hosted });
    lap('ecs');
  } catch (err) {
    // The Error object itself, not just its message — `err.stack` is the one thing that says
    // WHERE inside the ECS pipeline this threw (which system, which file/line), and a plain
    // `{error: err.message}` throws that away, leaving only "something failed, no clue where".
    console.error('[Game] ECS simulation error:', err, { time });
  }
  if (shouldAbort()) {
    return;
  }

  if (!silent) {
    await scene.update(city, time);
    lap('sceneAfter');
    if (shouldAbort()) {
      return;
    }
  }

  lapStartedAt = performance.now();
  const { totalPop } = await persistGameplayTurn({ gameStore, housing, time });
  lap('persist');
  await processGameTurnBudget({
    city,
    buildings: scene.buildings,
    time,
    totalPop,
    hosted,
  });
  lap('budget');
  await followHouseMoves(time);
  const foundersEnd = await followFoundersHunger(time);
  if (shouldAbort()) {
    return;
  }

  if (!silent) {
    // Off the turn's path: reading the whole HUD took ~200 ms of every turn (measured, performance.plan.md). It is refreshed at most once per `HUD_REFRESH_MS`, and once more after
    // the last turn, so the screen ends on the latest state.
    hudRefresh.request(async () => {
      await syncSessionHud({ housing, employment, gameUI, includeEmployment: true });
      await refreshEmploymentPresentation();
    });
    lap('hud');
  }

  if (objectivesTracker.enabled) {
    await objectivesTracker.checkObjectives(time);
    lap('objectives');
  }

  if (shouldAbort()) {
    return;
  }

  if (tickPerfEnabled()) {
    const total = Object.values(stageMs).reduce((sum, ms) => sum + ms, 0);
    const stages = Object.entries(stageMs).map(([stage, ms]) => `${stage}=${ms.toFixed(1)}`).join(' ');
    console.info(`[tick-perf] day=${time}${silent ? ' (silent)' : ''} total=${total.toFixed(1)}ms ${stages}`);
  }

  // The tutorial's next instruction and its toasts, once the city has reached them (a no-op outside a tutorial game). Not on a silent day of a
  // batch: its toasts would be spent unseen, and the batch's last day looks at the same city. A failure shows, it never stops the day.
  // The buttons of the buildings a hamlet can hold only so many of are set for a hamlet the first time it is seen (a load, a hamlet switch); after that
  // only a placement or a demolition changes them, so this is one comparison.
  if (!silent) syncLimitedBuildingButtonsOnHamletChange();

  let tutorialToasts = [];
  if (!silent) {
    try {
      const tutorial = await getOrCreateGameplayContext().advanceTutorial.execute();
      applyTutorialAllowedTools(tutorial.allowed);
      showTutorialObjective(tutorial);
      tutorial.dismissed.forEach(hideTutorialToast);
      tutorialToasts = tutorial.toasts;
    } catch (err) {
      console.error('[Game] The tutorial could not advance:', err);
    }
  }

  if (!silent && presentIncomingNewsEvents) {
    try {
      await presentIncomingNewsEvents();
    } catch (err) {
      console.error('[Game] News event presentation error:', err?.message || err);
    }
  }

  // The toasts come after the dépêche is presented: the modal dims the screen, and a toast shown under it would be spent unseen. The edge holds
  // them back until the modal is closed.
  tutorialToasts.forEach(showTutorialToast);

  if (foundersEnd || (isLoseMode() && isDeathGameOverReached())) {
    // With no story of its own, the end is the one written in game.html (the citizens left to die).
    gameUI.showGameOver?.(foundersEnd);
    onGameOver?.();
  }
}

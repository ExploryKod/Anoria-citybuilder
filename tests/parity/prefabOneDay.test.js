import { describe, test, expect } from '@jest/globals';
import db from '../../src/core/persistence/dexie/db.js';
import { loadPrefab } from '../../src/shared/prefabs/prefabCatalog.js';
import { importPrefab } from '../../src/core/persistence/prefab/importPrefab.js';
import { ensureHamletCatalog, listHamlets } from '../../src/core/persistence/hamlet/hamletSession.js';
import { initGameCalendar } from '../../src/config/events.js';
import { bootGameContexts } from '../../src/composition/bootGameContexts.js';

/**
 * First step of the reference bench (docs/perf.language.plan.md, P1): the starter prefab is loaded into the database the way the game's boot does it
 * (GameSessionBootstrap), and the REAL simulation runs one day on it, with no screen.
 */
describe('the reference bench: the prefab runs a day headless', () => {
  test('the prefab loads, the contexts boot, and one day of the simulation runs', async () => {
    const prefab = await loadPrefab('anoria-tour-107');
    await db.open();
    await importPrefab(prefab);
    await initGameCalendar();
    await ensureHamletCatalog({ requestedId: prefab.hamletId });
    const { runtime, accounting, employment } = bootGameContexts();
    await employment.loadSkillPriorities(prefab.hamletId);
    accounting.ensureCustomsDuties();
    await accounting.ensureFederalMonetaryPolicy();
    for (const hamlet of await listHamlets()) await accounting.ensureHamletFiscalRates(hamlet.id);

    const before = await db.journal.count();
    await runtime.runSimulation({ city: { tiles: [] }, time: prefab.turn + 1 });
    const after = await db.journal.count();
    console.info(`[bench] turn ${prefab.turn}: journal ${before} → ${after} lines`);
    expect(after).toBeGreaterThanOrEqual(before);
  }, 120000);
});

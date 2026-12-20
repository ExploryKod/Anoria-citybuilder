import { describe, test, expect } from '@jest/globals';
import db, { createEmptyGameDatabase, deleteGameDatabase } from '../../../src/core/persistence/dexie/db.js';
import { restoreSnapshot, takeSnapshot } from '../../../src/core/persistence/saves/gameSnapshot.js';
import { startPrefabBench } from '../../helpers/prefabBench.js';

const storage = (entries = {}) => {
  const held = new Map(Object.entries(entries));
  return { getItem: (key) => held.get(key) ?? null, setItem: (key, value) => held.set(key, String(value)), removeItem: (key) => held.delete(key) };
};

describe('a saved game', () => {
  test('is loaded as it was: every table, the residents of the houses and the tab', async () => {
    const bench = await startPrefabBench('anoria-tour-107');
    try {
      const tab = storage({ 'anoria.gameMode': 'solo' });
      const given = { db, tab, hamletId: bench.prefab.hamletId, deaths: { famine: 1 } };
      // As the server gives it back: through JSON.
      const saved = JSON.parse(JSON.stringify(await takeSnapshot(given)));
      const residents = (await db.houses.toArray()).map((row) => row.pop);

      await deleteGameDatabase();
      await createEmptyGameDatabase();
      const loadedTab = storage();
      await restoreSnapshot({ snapshot: saved, db, tab: loadedTab });

      expect((await takeSnapshot({ ...given, tab: loadedTab })).tables).toEqual(saved.tables);
      expect((await db.houses.toArray()).map((row) => row.pop)).toEqual(residents);
      expect(loadedTab.getItem('anoria.gameMode')).toBe('solo');
      expect(saved.tables.journal.length).toBeGreaterThan(0);
    } finally {
      bench.stop();
    }
  }, 30000);
});

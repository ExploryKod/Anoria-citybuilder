import 'fake-indexeddb/auto';
import { describe, test, expect, beforeEach } from '@jest/globals';
import db from '../../../src/core/persistence/dexie/db.js';
import { CustomsDutyRepository } from '../../../src/contexts/accounting/infrastructure/persistence/CustomsDutyRepository.js';
import { defaultCustomsDuty, DEFAULT_CUSTOMS_DUTY } from '../../../src/contexts/accounting/domain/catalogs/FiscalRateCatalog.js';
import { listTradedGoods } from '../../../src/shared/trade-catalog/TradeCatalog.js';

/** The city's customs duties: one per traded good and per flow; the hamlets' rates live in their own rows (see hamletFiscalRates.test.js). */
describe('CustomsDutyRepository — customs duties per good', () => {
  let repo;

  beforeEach(async () => {
    await db.gameSettings.clear();
    // The medium level starts with the catalog's own duties.
    await db.gameSettings.put({ name: 'difficulty', level: 'medium' });
    repo = new CustomsDutyRepository(db);
  });

  test('a duty is unknown until boot writes the catalog defaults', async () => {
    await expect(repo.get('anoria', 'import', 'coal', 0)).rejects.toThrow(/not set/);
    await repo.ensure(listTradedGoods());
    expect(await repo.get('anoria', 'import', 'coal', 0)).toBe(defaultCustomsDuty('import', 'coal'));
    expect(await repo.get('anoria', 'export', 'wood', 0)).toBe(defaultCustomsDuty('export', 'wood'));
  });

  test('only Anoria\'s customs exist: another authority throws, and so does a duty asked for no turn', async () => {
    await repo.ensure([{ good: 'coal', flows: ['import'] }]);
    await expect(repo.get('maris', 'import', 'coal', 0)).rejects.toThrow(/not modelled/);
    await expect(repo.get('anoria', 'import', 'coal')).rejects.toThrow(/no turn/);
  });

  test('imports are taxed lightly and exports left free, but for the goods that stand apart', () => {
    expect(defaultCustomsDuty('import', 'coal')).toBeGreaterThan(DEFAULT_CUSTOMS_DUTY.import);
    expect(defaultCustomsDuty('export', 'wood')).toBeGreaterThan(DEFAULT_CUSTOMS_DUTY.export);
    expect(defaultCustomsDuty('export', 'oil')).toBe(DEFAULT_CUSTOMS_DUTY.export);
  });

  test('a good only has the flows the trade catalog gives it', async () => {
    await repo.ensure(listTradedGoods());
    await expect(repo.get('anoria', 'export', 'coal', 0)).rejects.toThrow(/not a good this city trades/);
    await expect(repo.get('anoria', 'import', 'gold', 0)).rejects.toThrow(/not a good this city trades/);
  });

  test('a duty the player set survives the next boot, a good the table lacked gets its default', async () => {
    await repo.ensure(listTradedGoods());
    await repo.set('import', 'coal', 0.45);
    await repo.ensure([...listTradedGoods(), { good: 'olive', flows: ['export'] }]);
    expect(await repo.get('anoria', 'import', 'coal', 0)).toBe(0.45);
    expect(await repo.get('anoria', 'export', 'olive', 0)).toBe(defaultCustomsDuty('export', 'olive'));
  });

  test('refuses a duty out of its bounds or for an unknown flow', async () => {
    await repo.ensure(listTradedGoods());
    await expect(repo.set('import', 'coal', 2)).rejects.toThrow(/between 0 and 1/);
    await expect(repo.set('transit', 'coal', 0.1)).rejects.toThrow(/unknown customs flow/);
  });
});

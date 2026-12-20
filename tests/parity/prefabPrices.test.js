import { describe, test, expect } from '@jest/globals';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { getOrCreateSupplyContext } from '../../src/composition/createSupplyContext.js';
import { getOrCreateTradeContext } from '../../src/composition/createTradeContext.js';
import { getOrCreateAccountingContext } from '../../src/composition/createAccountingContext.js';
import { getOrCreateCitizenRegistry } from '../../src/composition/citizenRegistry.js';
import { createServiceQueuePort } from '../../src/composition/serviceQueuePort.js';
import { getTradeCatalogEntry } from '../../src/shared/trade-catalog/TradeCatalog.js';
import { startPrefabBench } from '../helpers/prefabBench.js';
import { TimeManager } from '../../src/shared/time/TimeManager.js';

/**
 * What the starter city's economy answers at its first turn, no day played, for the Rust server to find the same
 * (`anoria-rs/anoria-core/tests/prefab_prices.rs`): prices, money, purchasing power, service order, lot prices. PREFAB_PRICES_OUT=<file> writes them.
 */
const file = process.env.PREFAB_PRICES_OUT;

(file ? describe : describe.skip)('the economy of the starter city', () => {
  test('writes what it answers at the first turn', async () => {
    const bench = await startPrefabBench('anoria-tour-107');
    try {
      const supply = getOrCreateSupplyContext();
      const accounting = getOrCreateAccountingContext();
      const turn = bench.prefab.turn;
      const period = TimeManager.getTimeInfo(turn);
      const prices = [...(await supply.listSellingPrices(period)), ...(await supply.listServicePrices(period))];
      const rows = await supply.supplyBuildingRepository.listAllBuildingRows();

      const funds = {};
      for (const row of rows.filter((candidate) => candidate.pop > 0)) {
        funds[row.instanceId] = await accounting.getBuildingAccountBalance(row.instanceId, 'particulier');
      }
      const power = {};
      for (const role of ['hub', 'distributor']) {
        for (const building of await supply.supplyBuildingRepository.findByResourceRole(role)) {
          // A service post buys nothing: it has no supplier credit to ask about.
          const spend = await supply.purchasingPowerOf({ buyerId: building.id, period }).catch(() => undefined);
          if (spend !== undefined) power[building.id] = spend === Infinity ? 'Infinity' : spend;
        }
      }
      const queue = await createServiceQueuePort(getOrCreateCitizenRegistry()).order('lowestHealth', Object.keys(funds).map((id) => ({ id, pop: 1 })));

      const worldIndex = await getOrCreateTradeContext().getWorldPrices(period);
      const lots = [];
      const importDuty = {};
      for (const row of rows) {
        for (const [category, byKey] of Object.entries(row.lots ?? {})) {
          for (const lotKey of Object.keys(byKey).filter(Boolean)) {
            if (lotKey.startsWith('city:')) {
              const offer = getTradeCatalogEntry(lotKey.slice('city:'.length).split('|')[0])?.offers.find((candidate) => candidate.good === category);
              if (offer) importDuty[category] = await accounting.getCustomsDutyInForce('anoria', 'import', category, turn);
            }
            lots.push({ lotKey, category, price: await supply.lotUnitPrice({ lotKey, category, turn }) });
          }
        }
      }

      expect(prices.length).toBeGreaterThan(0);
      expect(lots.some((lot) => lot.lotKey.startsWith('city:') && lot.price !== null)).toBe(true);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify({ turn, prices, funds, power, queue: queue.map((house) => house.id), worldIndex, importDuty, lots }));
    } finally {
      bench.stop();
    }
  }, 60000);
});

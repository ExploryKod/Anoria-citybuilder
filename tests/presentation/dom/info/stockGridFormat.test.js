import { describe, test, expect } from '@jest/globals';
import { buildStockSection, cellSizeOf, hubStockPlan, marketStockSections, MAX_CELLS } from '../../../../src/presentation/dom/info/presenters/formats/stockGridFormat.js';
import { createEmptyStocks, getResourceRoles } from '../../../../src/shared/building-catalog/resourceRoleQueries.js';
import { GetHubStorageInfoView } from '../../../../src/contexts/supply/application/queries/GetHubStorageInfoView.js';
import { buildingCatalog } from '../../../../src/shared/building-catalog/index.js';

describe('stock grid', () => {
  test('the cells hold exactly the stock, the last cell of a good partly, and the rest is free', () => {
    const { cells, cellSize } = buildStockSection({
      id: 's', title: 'Stock', capacity: 480, goods: [{ category: 'wheat', amount: 50 }, { category: 'carrot', amount: 20 }, { category: 'cabbage', amount: 0 }],
    });
    expect(cellSize).toBe(20);
    expect(cells).toHaveLength(24);
    expect(cells.filter((cell) => cell.kind === 'good').map((cell) => cell.amount)).toEqual([20, 20, 10, 20]);
  });

  test('every ceiling the catalog declares is cut into whole cells', () => {
    const ceilings = Object.keys(buildingCatalog).flatMap((type) => getResourceRoles(type)).map((entry) => entry.maxStock).filter((max) => max !== undefined);
    expect(ceilings.length).toBeGreaterThan(0);
    for (const ceiling of ceilings) {
      const size = cellSizeOf(ceiling);
      expect(ceiling % size).toBe(0);
      expect(ceiling / size).toBeLessThanOrEqual(MAX_CELLS);
    }
  });

  test('a market has a section per thing it sells, and an amount that is missing throws', () => {
    const vm = { buildingType: 'Market-Stall-Red', supplyView: {}, stocks: createEmptyStocks() };
    expect(marketStockSections(vm).map((section) => section.id)).toEqual(['food', 'goods', 'heat', 'light']);
    expect(() => marketStockSections({ ...vm, stocks: {} })).toThrow('has no amount');
  });

  // Regression: each flow of a trade warehouse was drawn from the first cell, so its deals and its goods seemed to stand in the same places.
  test('a hub has one plan: every flow keeps its own places whichever is picked, and the cells add up to the hub', () => {
    const planOf = (goods, flowId = null) => {
      const stocks = { ...createEmptyStocks(), ...goods, goods: Object.values(goods).reduce((sum, amount) => sum + amount, 0) };
      const view = new GetHubStorageInfoView().execute({ hubKind: 'hub', buildingRow: { id: 'h', type: 'TradeWarehouse', stocks }, stocks, maxStock: 500 });
      return hubStockPlan(view, flowId, []).cells;
    };
    // 13, 7 and 2 fill no cell of 5 exactly.
    const goods = { dealCarrotExport: 13, dealCoal: 130, coal: 248, uranium: 7, petrol: 2 };
    const titles = (cells) => cells.map((cell) => cell.title);
    const all = planOf(goods);
    for (const flow of ['export', 'importDeals', 'import']) {
      const picked = planOf(goods, flow);
      expect(titles(picked)).toEqual(titles(all));
      expect(new Set(picked.filter((cell) => cell.kind === 'good' && !cell.dimmed).map((cell) => cell.flowId))).toEqual(new Set([flow]));
    }
    expect([all.length, all.filter((cell) => cell.kind === 'free').length]).toEqual([100, 20]);
    // Only an import deal keeps an empty place: what is to be exported is there.
    expect(new Set(all.filter((cell) => cell.reserved).map((cell) => cell.flowId))).toEqual(new Set(['importDeals']));

    // Full: no free cell, and a single unit is still seen (what is over its ceiling has cells of its own).
    const full = planOf({ coal: 498, petrol: 1, uranium: 1 });
    expect([full.length, full.some((cell) => cell.kind === 'free'), new Set(full.map((cell) => cell.icon)).size]).toEqual([100, false, 3]);
  });
});

import { expect, test } from '@jest/globals';
import db from '../../src/core/persistence/dexie/db.js';
import { getOrCreateAccountingContext } from '../../src/composition/createAccountingContext.js';
import { getOrCreateConstructionContext } from '../../src/composition/createConstructionContext.js';
import { houseDeedModel } from '../../src/presentation/dom/housing/houseDeedModal.js';
import { bindSessionRuntime } from '../../src/composition/sessionRuntime.js';
import { startPrefabBench } from '../helpers/prefabBench.js';

// The whole chain on the starter city, where one house is put back under canvas: the property company pays with the city's capital, and the money kept aside to lend is spent on nothing else.
test('the city gives the property company what a house costs, and keeps money aside to lend', async () => {
  const bench = await startPrefabBench('anoria-tour-107');
  const shown = [];
  bindSessionRuntime({ gameUI: { updateFunds: (funds) => shown.push(funds) } });
  try {
    const desk = getOrCreateConstructionContext().housingDesk;
    const accounting = getOrCreateAccountingContext();
    const { buildingId: ownerId } = await accounting.housing.companyAccount();
    const house = (await db.houses.toArray()).find(({ type, instanceId }) => type === 'House-Blue' && instanceId !== ownerId);
    await db.houses.update(house.instanceId, { level: 0 });

    const before = await desk.describeCompany();
    expect(before.tents).toHaveLength(1);
    const [tent] = before.tents;
    expect(tent).toMatchObject({ houseId: house.instanceId, price: 21800, building: false });

    // What is kept aside is not the city's to spend any more, and comes back when it is freed.
    const { funds } = await accounting.getSpendableFunds();
    await desk.setSettings({ mortgageFund: 300 });
    expect(await accounting.getSpendableFunds()).toEqual({ funds: funds - 300, blocked: 300 });
    await expect(desk.setSettings({ mortgageFund: Math.ceil(funds) + 10 })).rejects.toThrow('[mortgage]');
    await desk.setSettings({ mortgageFund: 0 });

    const deed = houseDeedModel(await desk.describeHouse(house.instanceId));
    expect(deed.actions.map(({ id }) => id)).toEqual(['lend', 'build']);

    expect(shown).toEqual([funds - 300, funds]);

    expect(await desk.giveCapital(600)).toBe(true);
    const after = await desk.describeCompany();
    expect(after.company.cash - before.company.cash).toBe(60000);
    expect(after.company.origins.capital - before.company.origins.capital).toBe(60000);
    expect(Object.values(after.company.origins).reduce((sum, amount) => sum + amount, 0)).toBe(after.company.cash);

    expect(await desk.orderForCompany(house.instanceId)).toEqual({ ordered: true });
    const ordered = await desk.describeCompany();
    expect(ordered.tents[0].building).toBe(true);
    expect(ordered.company.cash).toBe(after.company.cash - 4000);
  } finally {
    bench.stop();
  }
}, 60000);

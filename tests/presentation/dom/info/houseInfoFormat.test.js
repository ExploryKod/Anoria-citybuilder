/**
 * House Ressources tab — the house's needs (what it used up over what it needed), with the goods of each
 * need one click away.
 */
import { describe, test, expect } from '@jest/globals';
import { formatHouseResourcesModel, formatHouseActivityModel } from '../../../../src/presentation/dom/info/presenters/formats/houseInfoFormat.js';

const needOf = (model, kind) => model.needs.find((need) => need.kind === kind);
const goodOf = (model, needKind, kind) => needOf(model, needKind).details.find((card) => card.kind === kind);

describe('formatHouseResourcesModel — needs first, goods in detail', () => {
  // Services (2026-10-10) sit under their own "Services" need rather than one each — see
  // servicesNeedOf in houseInfoFormat.js. "card" being the basic diet/goods/heat/light needs, "services"
  // the aggregate over the house's 9 service categories (flag or quantity mode alike).
  test('a house has one card per basic need the catalog gives it, the diet first, plus a Services aggregate', () => {
    const model = formatHouseResourcesModel({ buildingType: 'House-Red', lastConsumption: null });
    expect(model.needs.map((need) => need.kind)).toEqual(['food', 'goods', 'heat', 'light', 'services']);
    expect(model.needs[0].kind).toBe('food');
  });

  test('a fully fed house reads 8/8, met', () => {
    const model = formatHouseResourcesModel({
      buildingType: 'House-Red',
      lastConsumption: { demand: 8, taken: 8, totalUnfed: 0, takenByCategory: { wheat: 5, cabbage: 3 } },
    });
    const card = needOf(model, 'food').card;
    expect(card.valueText).toBe('8/8');
    expect(card.met).toBe(true);
  });

  test('a house that could not eat enough reads 4/8, not met', () => {
    const model = formatHouseResourcesModel({
      buildingType: 'House-Red',
      lastConsumption: { demand: 8, taken: 4, totalUnfed: 4, takenByCategory: { wheat: 4 } },
    });
    const card = needOf(model, 'food').card;
    expect(card.valueText).toBe('4/8');
    expect(card.met).toBe(false);
    expect(card.ariaLabel).toContain('4 habitants nourris sur 8');
  });

  test('each need reads its own record: goods used up never show as food', () => {
    const model = formatHouseResourcesModel({
      buildingType: 'House-Red',
      lastConsumption: { demand: 12, taken: 12, totalUnfed: 0, takenByCategory: { wheat: 12 } },
      buildingRow: { lastGoodsConsumption: { demand: 3, taken: 2, totalUnfed: 1, takenByCategory: { pot: 2 } } },
    });
    expect(needOf(model, 'food').card.valueText).toBe('12/12');
    expect(needOf(model, 'goods').card.valueText).toBe('2/3');
    expect(goodOf(model, 'goods', 'pot').valueText).toBe('2');
    expect(needOf(model, 'food').details.some((card) => card.kind === 'pot')).toBe(false);
  });

  test('a house reads every food it ate on the last day, wild ones included, and what it keeps of it', () => {
    const model = formatHouseResourcesModel({
      buildingType: 'House-Red', buildingPop: 6, buildingRow: { stocks: { wheat: 2 } }, lastConsumption: { demand: 6, taken: 6, totalUnfed: 0, takenByCategory: {} },
      houseMeals: { table: { fresh: { fish: [250, 1000] }, reserve: { wheat: 100 }, onTheWay: {}, brought: {}, eaten: { fish: 450, game: 150 }, lastEaten: {}, hunger: {} }, foragers: 2, inReach: {} },
    });
    expect(needOf(model, 'food').card.valueText).toBe('6/6');
    expect(goodOf(model, 'food', 'fish')).toMatchObject({ met: true, valueText: '4,5', detailText: 'Réserve : 12,5 (se garde 2 jours)' });
    expect(goodOf(model, 'food', 'wheat').detailText).toBe('Réserve : 1 + 2 paniers');
    expect(goodOf(model, 'food', 'berries')).toMatchObject({ met: false, valueText: '0' });
  });

  test('before any meal, nothing is claimed', () => {
    const model = formatHouseResourcesModel({ buildingType: 'House-Red', lastConsumption: null });
    expect(needOf(model, 'food').card.valueText).toBe('–');
    expect(needOf(model, 'food').card.met).toBe(false);
  });

  test('each need says how it is worked out: inhabitants × its rate and unit, in the player\'s number format', () => {
    const model = formatHouseResourcesModel({
      buildingType: 'House-Red',
      buildingPop: 12,
      lastConsumption: { demand: 12, taken: 12, totalUnfed: 0, takenByCategory: { wheat: 12 } },
      buildingRow: { lastGoodsConsumption: { demand: 3, taken: 3, totalUnfed: 0, takenByCategory: { pot: 3 } } },
    });
    expect(needOf(model, 'food').card.detailText).toBe('Besoin : un repas par habitant et par jour');
    expect(needOf(model, 'goods').card.detailText).toBe('Besoin : 12 hab. × 0,25 bien');
  });

  test('before any record, the calculation uses the population now', () => {
    const model = formatHouseResourcesModel({ buildingType: 'House-Red', buildingPop: 8, lastConsumption: null });
    expect(needOf(model, 'goods').card.detailText).toBe('Besoin : 8 hab. × 0,25 bien');
  });
});

// Services: flag and quantity mode alike are consumer entries, so both belong on the Ressources tab — a service's
// sub-card is a number where the mechanism is a depleting stock (the tank's water, a plant's energy) and a
// reached/not-reached flag otherwise (doctor, school, ...), under one "Services" aggregate.
describe('formatHouseResourcesModel — the Services need (flag and quantity services alike)', () => {
  test('the aggregate counts how many services (water, energy + 10 flag ones) were served this period', () => {
    const model = formatHouseResourcesModel({
      buildingType: 'House-Red',
      buildingPop: 1,
      servedFlags: { doctor: 4, school: 4 },
      outcomes: { lastWaterConsumption: { month: 4, demand: 4, taken: 4, totalUnfed: 0 } },
      periodKey: 4,
    });
    const services = needOf(model, 'services');
    expect(services.card.valueText).toBe('3/12');
    expect(services.card.met).toBe(false);
  });

  test('a flag service sub-card is a plain ✓, not a count', () => {
    const model = formatHouseResourcesModel({
      buildingType: 'House-Red',
      buildingPop: 1,
      servedFlags: { doctor: 4 },
      periodKey: 4,
    });
    const doctor = goodOf(model, 'services', 'doctor');
    expect(doctor).toMatchObject({ valueText: '✓', met: true });
  });

  test('a flag service not served this period reads "inexistant"', () => {
    const model = formatHouseResourcesModel({
      buildingType: 'House-Red',
      buildingPop: 1,
      servedFlags: null,
      periodKey: 4,
    });
    const doctor = goodOf(model, 'services', 'doctor');
    expect(doctor).toMatchObject({ valueText: 'inexistant', met: false });
  });

  test('the quantity-mode service (water) reads a real count, reusing needOf', () => {
    const model = formatHouseResourcesModel({
      buildingType: 'House-Red',
      buildingPop: 4,
      outcomes: { lastWaterConsumption: { month: 4, demand: 16, taken: 12, totalUnfed: 4 } },
      periodKey: 4,
    });
    const water = goodOf(model, 'services', 'water');
    expect(water).toMatchObject({ valueText: '12/16', met: false, label: 'Eau' });
  });
});

describe('formatHouseActivityModel — a house\'s own business, one block per recipe', () => {
  test('a house without a business gets an empty list, not a thrown error', () => {
    expect(formatHouseActivityModel({}).recipes).toEqual([]);
  });

  test('House-Red has one block per recipe its catalog declares, in order', () => {
    const model = formatHouseActivityModel({ buildingType: 'House-Red', buildingRow: null });
    expect(model.recipes.map((r) => r.category)).toEqual(['decoratedPot', 'decoratedPlate', 'gildedPot', 'gildedPlate', 'carrotCake', 'bread', 'cabbageSoup']);
  });

  // Raw materials collapse to ONE card even for a multi-input recipe (2026-10-10) — the bottleneck
  // ingredient (the smallest "taken" of the last cycle); a good-by-good breakdown was redundant with the
  // step cards' own "waiting for material" wording — see houseInfoFormat.js's materialCardOf.
  test('before any cycle ran, the raw material reads "not yet", not zero', () => {
    const model = formatHouseActivityModel({ buildingType: 'House-Red', buildingRow: null });
    const pot = model.recipes[0];
    expect(pot.material.kind).toBe('materials');
    expect(pot.material.valueText).toBe('–');
    expect(pot.material.met).toBe(false);
    expect(pot.product.valueText).toBe('0');
  });

  test('after a cycle took its inputs, the material reads the amount taken, met once the need is covered', () => {
    const buildingRow = {
      activityInputs: { decoratedPot: { year: 1, monthIndex: 1, takenByCategory: { pot: 10 } } },
      stocks: { decoratedPot: 10 },
    };
    const model = formatHouseActivityModel({ buildingType: 'House-Red', buildingRow });
    const pot = model.recipes[0];
    expect(pot.material.valueText).toBe('10');
    expect(pot.material.met).toBe(true);
    expect(pot.product.valueText).toBe('10');
    expect(pot.product.met).toBe(true);
  });

  test('the cake needs three goods at once: the single material card reads the bottleneck one', () => {
    const buildingRow = {
      activityInputs: { carrotCake: { year: 1, monthIndex: 1, takenByCategory: { wheat: 4, carrot: 0, oil: 2 } } },
    };
    const model = formatHouseActivityModel({ buildingType: 'House-Red', buildingRow });
    const cake = model.recipes.find((recipe) => recipe.category === 'carrotCake');
    expect(cake.material.kind).toBe('materials');
    expect(cake.material.valueText).toBe('0');
    expect(cake.material.met).toBe(false);
  });

  test('a two-step recipe gets two step cards, each named by the catalog (never "Étape N")', () => {
    const model = formatHouseActivityModel({ buildingType: 'House-Red', buildingRow: null });
    const pot = model.recipes[0];
    expect(pot.steps.map((s) => s.label)).toEqual(['Approvisionnement', 'Décoration']);
  });

  test('a step already done this cycle reads done, the one after it in progress', () => {
    const buildingRow = { cycleState: { decoratedPot: { index: 1, value: 2, opened: false } } };
    const model = formatHouseActivityModel({ buildingType: 'House-Red', buildingRow });
    const pot = model.recipes[0];
    expect(pot.steps[0].valueText).toBe('Terminée');
    expect(pot.steps[0].met).toBe(true);
    expect(pot.steps[1].valueText).toBe('En cours');
    expect(pot.steps[1].met).toBe(false);
  });
});

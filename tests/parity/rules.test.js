import { describe, test, expect } from '@jest/globals';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { AdjustWageRates } from '../../src/contexts/accounting/application/services/AdjustWageRates.js';
import { WorldMarket } from '../../src/contexts/geography/application/services/WorldMarket.js';
import { WearBuildings } from '../../src/contexts/gameplay/application/services/WearBuildings.js';
import { wageKey } from '../../src/contexts/accounting/domain/policies/WageRatePolicy.js';
import { drawClimateYear, cropHarvestFactor, isClimateCrop } from '../../src/shared/climate/ClimatePolicy.js';
import { FIRST_CLIMATE_PHASE } from '../../src/shared/climate/ClimateCatalog.js';
import { listTradedGoodIds } from '../../src/shared/trade-catalog/TradeCatalog.js';
import { allWorkplaceEmploymentSkills } from '../../src/contexts/employment/domain/policies/WorkplaceSkillRequirementPolicy.js';

/**
 * Drawn wages, climate years, world prices and collapses, as the JS does them, for the Rust core to play again
 * (`anoria-rs/anoria-core/tests/rules.rs`). RULES_OUT=<file> writes them. Floating figures are written as text: read back exactly.
 */
const file = process.env.RULES_OUT;

function seeded(seed) {
  let state = seed;
  const next = () => {
    state = (state * 48271) % 2147483647;
    return (state - 1) / 2147483646;
  };
  return { next, below: (count) => Math.floor(next() * count) };
}

(file ? describe : describe.skip)('the rules around the city', () => {
  test('writes what drawn months do', async () => {
    const draw = seeded(5);
    let draws = [];
    const random = () => {
      const value = draw.next();
      draws.push(String(value));
      return value;
    };
    const skills = allWorkplaceEmploymentSkills();

    const log = new Map();
    let moved = [];
    let floor = null;
    const wages = new AdjustWageRates({
      wageRateRepository: {
        latestRows: async () => new Map(log),
        append: async (row) => { log.set(wageKey(row.skill, row.level), row); moved.push({ skill: row.skill, level: row.level, amount: Math.round(row.amount * 100), signal: row.signal }); },
      },
      getWageFloor: async () => floor,
      getTimeInfo: (turn) => ({ year: Math.floor(turn / 12), monthIndex: turn % 12 }),
    });
    const months = [];
    for (let month = 0; month < 240; month += 1) {
      const rows = skills.filter(() => draw.below(3) !== 0).map((skill) => {
        const jobs = draw.below(8) === 0 ? 0 : 1 + draw.below(40);
        const vacancies = draw.below(3) === 0 ? draw.below(jobs + 1) : 0;
        return { skill, level: 1, jobs, vacancies, idle: draw.below(2) === 0 ? draw.below(50) : 0 };
      });
      floor = draw.below(3) === 0 ? null : (500 + draw.below(500)) / 100;
      const current = [...log.values()].map((row) => ({ skill: row.skill, level: row.level, amount: Math.round(row.amount * 100), read: row.year === Math.floor(month / 12) && row.month === (month % 12) + 1 }));
      moved = [];
      await wages.execute({ time: month, market: { rows } });
      months.push({ rows, floor: floor === null ? null : Math.round(floor * 100), current, moved });
    }

    let phase = FIRST_CLIMATE_PHASE;
    const years = [];
    for (let year = 0; year < 400; year += 1) {
      draws = [];
      const drawn = drawClimateYear({ previousPhase: phase, random });
      const crops = Object.fromEntries(['wheat', 'carrot', 'cabbage'].filter(isClimateCrop).map((crop) => [crop, String(cropHarvestFactor({ category: crop, yearFactor: drawn.harvestFactor }))]));
      years.push({ previous: phase, draws, phase: drawn.phase, factor: String(drawn.harvestFactor), crops });
      phase = drawn.phase;
    }

    const goods = listTradedGoodIds();
    let state = null;
    let harvest = 1;
    const market = new WorldMarket({
      repository: { get: async () => state, save: async (next) => { state = next; } },
      goods,
      isCrop: isClimateCrop,
      worldClimateOfYear: async () => ({ harvestFactor: harvest }),
      random,
    });
    const prices = [];
    for (let month = 0; month < 240; month += 1) {
      harvest = Number(years[Math.floor(month / 12)].factor);
      draws = [];
      const indices = await market.indicesAt({ year: Math.floor(month / 12), monthIndex: month % 12 });
      prices.push({ harvest: String(harvest), draws, indices: Object.fromEntries(Object.entries(indices).map(([good, index]) => [good, String(index)])) });
    }

    const buildings = Array.from({ length: 60 }, (_, index) => ({ instanceId: `b${String(index).padStart(3, '0')}`, kind: 'other', type: ['Farm-Wheat', 'House-Red', 'Pub', 'NuclearPlant'][index % 4], x: 0, y: 0, solidity: 10 + draw.below(91) }));
    const people = new Map(buildings.map((row) => [row.instanceId, draw.below(7)]));
    let falls = [];
    let standing = buildings;
    const wear = new WearBuildings({
      listAllBuildingRows: async () => [...standing],
      instanceIdFromHouseRow: (row) => row.instanceId,
      updateBuildingFields: async (id, fields) => Object.assign(standing.find((row) => row.instanceId === id), fields),
      citizensInside: async (row) => Array.from({ length: people.get(row.instanceId) }, (_, index) => ({ id: index })),
      killCitizens: async (dead) => { falls.at(-1).dead = dead.map((citizen) => citizen.id); },
      recordAccidentDeaths: () => {},
      bulldozeBuildingAtTile: async ({ meshInstanceId }) => {
        falls.push({ id: meshInstanceId });
        standing = standing.filter((row) => row.instanceId !== meshInstanceId);
        return {};
      },
      getGameCity: () => ({}),
      nameOfRow: (row) => row.instanceId,
      random,
      announce: () => {},
      reportFailure: () => {},
    });
    const start = buildings.map((row) => ({ id: row.instanceId, type: row.type, solidity: row.solidity, people: people.get(row.instanceId) }));
    const wearMonths = [];
    for (let month = 0; month < 36; month += 1) {
      const neglected = standing.filter(() => draw.below(2) === 0).map((row) => row.instanceId);
      draws = [];
      falls = [];
      await wear.execute({ neglected });
      wearMonths.push({ neglected, draws, falls, standing: standing.map((row) => ({ id: row.instanceId, solidity: row.solidity })) });
    }
    expect(wearMonths.some((month) => month.falls.some((fall) => fall.dead.length > 0))).toBe(true);

    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ months, years, goods, prices, start, wearMonths }));
  });
});

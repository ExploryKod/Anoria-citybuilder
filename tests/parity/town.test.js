import 'fake-indexeddb/auto';
import { describe, test, expect } from '@jest/globals';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import db from '../../src/core/persistence/dexie/db.js';
import { DexieHousingBuildingRepository } from '../../src/contexts/housing/infrastructure/dexie/DexieHousingBuildingRepository.js';
import { GrowHousePopulation } from '../../src/contexts/housing/application/commands/growth/GrowHousePopulation.js';
import { GrowAllHousePopulation } from '../../src/contexts/housing/application/commands/growth/GrowAllHousePopulation.js';
import { EvolveHouseBuilding } from '../../src/contexts/housing/application/commands/evolution/EvolveHouseBuilding.js';
import { EvolveAllHouseBuildings } from '../../src/contexts/housing/application/commands/evolution/EvolveAllHouseBuildings.js';
import { EvolveHealthOfHouses } from '../../src/contexts/housing/application/commands/health/EvolveHealthOfHouses.js';
import { RunMonthlyDepartures } from '../../src/contexts/housing/application/commands/departure/RunMonthlyDepartures.js';
import { houseCitizenHasSkillAtLevel, residentialGroupForHouseType } from '../../src/contexts/housing/domain/policies/GroupSkillPolicy.js';
import { isInvalid } from '../../src/contexts/housing/domain/policies/InvalidityPolicy.js';
import { DexieEmploymentBuildingRepository } from '../../src/contexts/employment/infrastructure/dexie/DexieEmploymentBuildingRepository.js';
import { DistributeCityWorkers } from '../../src/contexts/employment/application/commands/DistributeCityWorkers.js';
import { orderSkillsByPriority } from '../../src/contexts/employment/domain/policies/WorkerAllocationPolicy.js';
import { allWorkplaceEmploymentSkills } from '../../src/contexts/employment/domain/policies/WorkplaceSkillRequirementPolicy.js';
import { getDefaultEmployees } from '../../src/contexts/employment/domain/policies/BuildingEmploymentDefaults.js';
import { DescribeActivitySupplyAccess } from '../../src/contexts/supply/application/queries/DescribeActivitySupplyAccess.js';
import { DexieCitizenRegistry } from '../../src/shared/citizens/DexieCitizenRegistry.js';
import { buildingCatalog } from '../../src/shared/building-catalog/buildingCatalog.js';
import { canonicalizeHouseRecord } from '../../src/shared/building-identity/index.js';
import { HEALTH_SICK_BELOW } from '../../src/shared/population/HealthFactorCatalog.js';
import { departureCauses } from '../../src/shared/population/DepartureCauseCatalog.js';
import { houseInvalidityRule } from '../../src/shared/population/workforceQueries.js';
import { TEST_HAMLET_ID } from '../helpers/testHamlet.js';

/**
 * Years of a drawn town played by the JS (growth, tiers, health, workers, departures, in the order of the game's turn), for the Rust core
 * to play again (`anoria-rs/anoria-core/tests/town.rs`). TOWN_OUT=<file> writes it. Floating figures are written as text: read back exactly.
 */
const file = process.env.TOWN_OUT;

const MONTHS = 90;
const OUTCOME_FIELDS = ['lastConsumption', 'lastWaterConsumption', 'lastEnergyConsumption', 'lastGoodsConsumption'];
const SERVICES = ['doctor', 'hospital', 'primarySchool', 'fire', 'police', 'pub', 'library', 'theatre', 'cinema'];

function seeded(seed) {
  let state = seed;
  const next = () => {
    state = (state * 48271) % 2147483647;
    return (state - 1) / 2147483646;
  };
  return { next, below: (count) => Math.floor(next() * count), chance: (p) => next() < p };
}

const uuid = (prefix, n) => `${prefix}-0000-4000-8000-${String(n).padStart(12, '0')}`;

const harnessRow = (row) => ({
  id: row.instanceId,
  type: row.type,
  x: row.x,
  y: row.y,
  roadCount: row.roads,
  pop: row.pop,
  level: row.level,
  worker: row.employees?.worker,
  workerNeed: row.employees?.worker_need,
  stocks: {},
  workerSources: row.employees?.workerSources,
  absentSources: row.employees?.absentSources,
  appointedFrom: row.employees?.appointedFrom,
  servedFlags: row.servedFlags,
  departures: row.departures,
  repopulationBans: row.repopulationBans,
  sickCount: row.sickCount,
  invalidCount: row.invalidCount,
  lastPopulationGrowthMonth: row.lastPopulationGrowthMonth,
  lastFamineDeathMonth: row.lastFamineDeathMonth,
  lastHealthMonth: row.lastHealthMonth,
  ...Object.fromEntries(OUTCOME_FIELDS.filter((field) => row[field]).map((field) => [field, row[field]])),
});

const harnessCitizen = (citizen) => ({
  id: citizen.id,
  arrivalTurn: citizen.arrivalTurn,
  convergence: String(citizen.constitution.convergence),
  sensitivity: String(citizen.constitution.sensitivity),
  workplaceId: citizen.workplaceId,
  health: String(citizen.health),
  mentalHealth: String(citizen.mentalHealth),
  severeMonths: citizen.severeMonths,
  invalid: citizen.invalid,
});

(file ? describe : describe.skip)('the town of the month', () => {
  test('writes what drawn months do', async () => {
    const draw = seeded(11);
    const citizenDraw = seeded(23);
    const deathDraw = seeded(37);
    await db.open();
    await db.houses.clear();
    await db.citizens.clear();

    let month = 0;
    let sequence = 0;
    const registry = new DexieCitizenRegistry({ currentTurn: () => month, random: citizenDraw.next, newId: () => uuid('20000000', (sequence += 1)) });
    let arrivals = [];
    db.citizens.hook('creating', (key, citizen) => { arrivals.push({ house: citizen.houseId, ...harnessCitizen(citizen) }); });

    const houseTypes = Object.keys(buildingCatalog).filter((type) => buildingCatalog[type].residentialGroup);
    const workTypes = Object.keys(buildingCatalog).filter((type) => !buildingCatalog[type].residentialGroup && !buildingCatalog[type].isRoad && getDefaultEmployees(type).worker_need > 0);
    const types = [...Array.from({ length: 4 }, () => houseTypes).flat(), ...workTypes];
    const free = [];
    for (let x = 0; x < 16; x += 1) for (let y = 0; y < 16; y += 1) free.push({ x, y });
    let buildings = 0;
    for (const type of types) {
      const house = Boolean(buildingCatalog[type].residentialGroup);
      const [{ x, y }] = free.splice(draw.below(free.length), 1);
      await db.houses.add(canonicalizeHouseRecord({
        hamletId: TEST_HAMLET_ID,
        instanceId: uuid('10000000', (buildings += 1)),
        type,
        x,
        y,
        price: 10,
        pop: 0,
        stocks: {},
        roads: draw.chance(0.9) ? 1 : 0,
        ...(house ? { level: 1 } : { employees: getDefaultEmployees(type) }),
      }));
    }
    const rows = async () => (await db.houses.toArray()).sort((a, b) => (a.instanceId < b.instanceId ? -1 : 1));
    const citizens = async () => Object.fromEntries([...(await registry.forHamlet(TEST_HAMLET_ID))].map(([house, list]) => [house, list.map(harnessCitizen)]));
    const start = (await rows()).map(harnessRow);
    const houseRows = start.filter((row) => buildingCatalog[row.type].residentialGroup);
    // How well each house is served: the good ones climb the ladder, the neglected fall ill.
    const care = new Map(houseRows.map((row, index) => [row.id, [0.97, 0.8, 0, 0][index % 4]]));
    const distress = new Map();

    const housing = new DexieHousingBuildingRepository({ citizens: registry });
    const growth = new GrowAllHousePopulation(housing, new GrowHousePopulation(housing));
    const evolveOne = new EvolveHouseBuilding(housing);
    // Read once a month, before the ladder: no staff or road moves during that pass.
    let standing = [];
    const holders = async (role, category) => standing
      .filter((row) => (buildingCatalog[row.type].resourceRoles ?? []).some((entry) => entry.role === role && entry.categories.includes(category)))
      .map((row) => ({ id: row.instanceId, type: row.type, x: row.x, y: row.y, roadCount: row.roads, worker: row.employees?.worker ?? 0, workerNeed: row.employees?.worker_need ?? 0 }));
    const access = new DescribeActivitySupplyAccess({ findByResourceRole: holders });
    evolveOne.setActivityAccessCheck(async (house) => !(await access.execute(house)).some((gap) => gap.status === 'no-hub'));
    const evolution = new EvolveAllHouseBuildings(housing, evolveOne);
    let draws = [];
    const health = new EvolveHealthOfHouses(housing, registry, () => {
      const value = deathDraw.next();
      draws.push(String(value));
      return value;
    });
    const workers = new DistributeCityWorkers(new DexieEmploymentBuildingRepository(), {
      citizenProvidesSkillAtLevel: (house, skill, level) => houseCitizenHasSkillAtLevel({ level: house.level, residentialGroup: residentialGroupForHouseType(house.type) }, skill, level),
      citizens: {
        byHouse: () => registry.forHamlet(TEST_HAMLET_ID),
        statusOf: (citizen, type) => {
          if (isInvalid(citizen, houseInvalidityRule(type))) return 'invalid';
          return citizen.health < HEALTH_SICK_BELOW || citizen.mentalHealth < HEALTH_SICK_BELOW ? 'sick' : 'fit';
        },
        assign: (changes) => registry.assignWorkplaces(TEST_HAMLET_ID, changes),
      },
    });
    const departures = new RunMonthlyDepartures(housing);

    const seen = { up: 0, down: 0, famine: 0, health: 0, suicides: 0, departed: 0, invalid: 0, absent: 0, appointed: 0 };
    const steps = [];
    for (month = 0; month < MONTHS; month += 1) {
      const monthIndex = month % 12;
      const patches = [];
      for (const row of await rows()) {
        const patch = {};
        if (draw.chance(0.03)) patch.roads = row.roads > 0 ? 0 : 1;
        if (buildingCatalog[row.type].residentialGroup) {
          const served = () => draw.chance(care.get(row.instanceId));
          patch.servedFlags = Object.fromEntries(SERVICES.filter(served).map((service) => [service, monthIndex - (draw.chance(0.8) ? 0 : draw.below(4))]));
          for (const field of OUTCOME_FIELDS) {
            const fed = served();
            const kinds = fed ? 1 + draw.below(5) : draw.below(2);
            patch[field] = { month: draw.chance(0.95) ? monthIndex : (monthIndex + 11) % 12, demand: 4, taken: fed ? 4 : 1, totalUnfed: fed ? 0 : 3, categoriesTaken: ['a', 'b', 'c', 'd', 'e'].slice(0, kinds), takenByCategory: {} };
          }
        }
        if (Object.keys(patch).length === 0) continue;
        await db.houses.put({ ...row, ...patch });
        patches.push({ id: row.instanceId, ...(patch.roads === undefined ? {} : { roadCount: patch.roads }), ...(patch.servedFlags ? { servedFlags: patch.servedFlags, ...Object.fromEntries(OUTCOME_FIELDS.map((field) => [field, patch[field]])) } : {}) });
      }
      const signals = new Map();
      for (const row of houseRows) {
        const months = draw.chance(care.get(row.id) < 0.5 ? 0.2 : 0.04) ? (distress.get(row.id) ?? 0) + 1 : draw.chance(0.6) ? 0 : distress.get(row.id) ?? 0;
        distress.set(row.id, months);
        if (months > 0) signals.set(row.id, months);
      }
      const famineLimits = draw.chance(0.6);
      const priorities = Object.fromEntries(allWorkplaceEmploymentSkills().filter(() => draw.chance(0.5)).map((skill) => [skill, 1 + draw.below(4)]));
      const skillOrder = orderSkillsByPriority(allWorkplaceEmploymentSkills(), priorities);
      arrivals = [];
      draws = [];

      const grown = await growth.execute({ monthIndex, applyFamineLimits: famineLimits });
      standing = await rows();
      const evolved = await evolution.execute({ periodKey: monthIndex });
      const judged = await health.execute({ monthKey: month, periodKey: monthIndex, deathsEnabled: true });
      const distributed = await workers.execute({ skillPriorities: priorities });
      const left = await departures.execute({ monthKey: month, signals: { rentUnpaid: signals } });

      const after = (await rows()).map(harnessRow);
      const residents = await citizens();
      const changes = evolved.changes.map((change) => ({
        houseId: change.houseId,
        previousLevel: change.previousLevel,
        targetLevel: change.targetLevel,
        previousPop: change.previousPop,
        targetPop: change.targetPop,
        unmet: (change.unmetRequirements ?? []).map(({ kind, category, current, target }) => ({ kind, category, current, target })),
      }));
      seen.up += changes.filter((change) => change.targetLevel > change.previousLevel).length;
      seen.down += changes.filter((change) => change.targetLevel < change.previousLevel).length;
      seen.famine += grown.deaths;
      seen.health += judged.deaths;
      seen.suicides += judged.suicides;
      seen.departed += left.departed;
      seen.invalid += after.reduce((sum, row) => sum + (row.invalidCount ?? 0), 0);
      seen.absent += after.reduce((sum, row) => sum + Object.keys(row.absentSources ?? {}).length, 0);
      seen.appointed += after.reduce((sum, row) => sum + Object.keys(row.appointedFrom ?? {}).length, 0);
      steps.push({
        monthKey: month,
        monthIndex,
        patches,
        famineLimits,
        skillOrder,
        signals: Object.fromEntries(signals),
        arrivals,
        draws,
        expected: {
          famineDeaths: grown.deaths,
          changes,
          judged,
          available: distributed.availableWorkers,
          labourMarket: distributed.labourMarket,
          departed: [left.departed, left.houses],
          rows: after,
          citizens: residents,
        },
      });
    }
    // The scenario reaches every branch it is there for.
    expect(Object.entries(seen).filter(([, count]) => count === 0)).toEqual([]);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ start, causes: departureCauses().map(([id]) => id), steps }));
  }, 120000);
});

import db from '../../../../core/persistence/dexie/db.js';
import { refuseResidentsField } from '../../../../core/persistence/dexie/residentsProjection.js';
import { isActiveHamletRow } from '../../../../core/persistence/hamlet/hamletSession.js';
import { residentsCountOf } from '../../../../shared/population/residentsCount.js';
import { createEmploymentBuildingSnapshot } from '../../domain/EmploymentBuildingSnapshot.js';
import { staffFigureOf } from '../../../../shared/building-catalog/staffingFigures.js';
import { crewFactsOf, crewsOfRow } from '../../../../shared/building-catalog/siteCrewQueries.js';
import { levelOfRow } from '../../../../shared/building-identity/houseLevel.js';
import {
  isHouseType,
  isRoadType,
  isWorkplace,
} from '../../domain/policies/BuildingRolePolicy.js';
import {
  canonicalizeHouseRecord,
  footprintFromRecord,
  instanceIdFromHouseRow,
} from '../../../../shared/building-identity/index.js';

/** Employment port adapter — accès direct Dexie (table `houses`). */
export class DexieEmploymentBuildingRepository {
  #toSnapshot(house) {
    const employees = house.employees || {};
    return createEmploymentBuildingSnapshot({
      id: instanceIdFromHouseRow(house),
      type: house.type || '',
      x: house.x ?? null,
      y: house.y ?? null,
      roadCount: house.roads ?? 0,
      pop: residentsCountOf(house),
      level: levelOfRow(house),
      worker: staffFigureOf(house, 'worker'),
      workerNeed: staffFigureOf(house, 'worker_need'),
      sector: employees.sector ?? 0,
      workerSources: employees.workerSources ?? {},
      appointedFrom: employees.appointedFrom ?? {},
      freeTime: house.freeTime ?? null,
      expedition: house.expedition ?? null,
      wealthy: house.wealthy === true,
      ...(crewFactsOf(house.type) ? { crews: crewsOfRow(house), crewFloor: employees.crewFloor } : {}),
    });
  }

  /**
   * @param {string} instanceId
   * @param {Record<string, unknown>} updates
   */
  async #putFields(instanceId, updates) {
    refuseResidentsField(instanceId, updates);
    const row = await db.houses.get(instanceId);
    if (!row) return;

    const next = { ...row };
    for (const key of Object.keys(updates)) {
      if (updates[key] !== undefined) {
        next[key] = updates[key];
      }
    }

    await db.houses.put(canonicalizeHouseRecord(next));
  }

  async listLaborSources() {
    const rows = await db.houses.toArray();
    return rows
      .filter((row) => isActiveHamletRow(row) && isHouseType(row.type || ''))
      .map((row) => this.#toSnapshot(row));
  }

  async listWorkplaces() {
    const rows = await db.houses.toArray();
    return rows.filter(isActiveHamletRow).map((row) => this.#toSnapshot(row)).filter((snapshot) => isWorkplace(snapshot));
  }

  /** Every construction company by each tile of its footprint (keyed "x,y"), at the level that says how it looks. @returns {Promise<Map<string, { id: string, type: string, level: number }>>} */
  async indexSiteCompaniesByTile() {
    const index = new Map();
    for (const row of (await db.houses.toArray()).filter((one) => isActiveHamletRow(one) && crewFactsOf(one.type))) {
      const company = { id: instanceIdFromHouseRow(row), type: row.type, level: row.employees.crewLevel };
      for (const tile of footprintFromRecord(row).tiles) index.set(`${tile.x},${tile.y}`, company);
    }
    return index;
  }

  async listAllSnapshots() {
    const rows = await db.houses.toArray();
    return rows.filter(isActiveHamletRow).map((row) => this.#toSnapshot(row));
  }

  async resetWorkplaceWorkers() {
    const rows = await db.houses.toArray();
    for (const house of rows) {
      if (!isActiveHamletRow(house)) continue;
      const type = house.type || '';
      if (isHouseType(type) || isRoadType(type)) continue;

      const employees = house.employees || {};
      if (!(employees.worker_need > 0)) continue;

      await this.#putFields(instanceIdFromHouseRow(house), {
        employees: { ...employees, worker: 0, workerSources: {}, absentSources: {}, appointedFrom: {} },
      });
    }
  }

  /** The staff record of a building workers are written to: a building without one is a defect, never completed here. */
  #employeesOf(row) {
    if (!row.employees) throw new Error(`[staffing] ${instanceIdFromHouseRow(row)} (${row.type}) has no employees record`);
    return row.employees;
  }

  async saveWorkers(buildingId, workerCount) {
    if (!buildingId) return;
    const row = await db.houses.get(buildingId);
    if (!row) return;

    if (!Number.isFinite(workerCount)) throw new Error(`[staffing] ${buildingId}: the number of workers to save is not a number (${workerCount})`);
    await this.#putFields(buildingId, {
      employees: { ...this.#employeesOf(row), worker: Math.max(0, Math.floor(workerCount)) },
    });
  }

  /**
   * The houses the workers of a workplace come from: `{ houseId: workers }`, the trace of who is paid by whom.
   * @param {string} buildingId
   * @param {Record<string, number>} sources
   * @param {Record<string, number>} absentSources of those workers, how many are sick (so do not work), by house: `{ houseId: absent }`
   */
  async saveWorkerSources(buildingId, sources, absentSources) {
    if (!buildingId) return;
    if (!absentSources || typeof absentSources !== 'object') throw new Error(`[employment] ${buildingId}: the absent workers must be told, got ${absentSources}`);
    const row = await db.houses.get(buildingId);
    if (!row) return;
    await this.#putFields(buildingId, {
      employees: { ...this.#employeesOf(row), workerSources: sources, absentSources },
    });
  }

  /** How many of a house's people do each free activity. @param {string} houseId @param {Record<string, number>} freeTime */
  async saveFreeTime(houseId, freeTime) {
    await this.#putFields(houseId, { freeTime });
  }

  /** The posts a workplace has open today. @param {string} buildingId @param {number} posts */
  async saveOpenPosts(buildingId, posts) {
    const row = await db.houses.get(buildingId);
    if (!row) return;
    await this.#putFields(buildingId, { employees: { ...this.#employeesOf(row), worker_need: posts } });
  }

  /**
   * What a day leaves of a construction company's staff: its crews, the posts it keeps until the month is paid, its level and its posts in all.
   * @param {string} buildingId
   * @param {{ crews: ReadonlyArray<object>, crewFloor: Record<string, number>, crewLevel: number, workerNeed: number }} staff
   */
  async saveCrews(buildingId, { crews, crewFloor, crewLevel, workerNeed }) {
    const row = await db.houses.get(buildingId);
    if (!row) return;
    await this.#putFields(buildingId, { employees: { ...this.#employeesOf(row), crews, crewFloor, crewLevel, worker_need: workerNeed } });
  }

  /**
   * The residents named to the posts of an appointed workplace: `{ houseId: count }` (see `employment.appointed` in buildingEconomy.js).
   * @param {string} buildingId
   * @param {Record<string, number>} appointedFrom
   */
  async saveAppointed(buildingId, appointedFrom) {
    if (!buildingId) return;
    const row = await db.houses.get(buildingId);
    if (!row) return;
    await this.#putFields(buildingId, {
      employees: { ...this.#employeesOf(row), appointedFrom },
    });
  }
}

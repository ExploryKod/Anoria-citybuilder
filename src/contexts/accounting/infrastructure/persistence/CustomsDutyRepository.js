/**
 * The customs duties: one per traded good and per flow (import / export), for the whole city, kept apart from the hamlets'
 * rates (see HamletFiscalRateRepository). They are part of the game: a row of its database, deleted with it and held by its
 * saved games. Written from the catalog's defaults at boot (a good the table lacks gets its default; a duty already set is
 * kept); a missing good or an out-of-bounds value throws, nothing is guessed at read time.
 */

import db from '../../../../core/persistence/dexie/db.js';
import { CUSTOMS_FLOWS, CUSTOMS_RATE_BOUNDS } from '../../domain/catalogs/FiscalRateCatalog.js';
import { readDifficultyPreset } from './readDifficultyPreset.js';

const SETTING_NAME = 'customsDuties';

/** @typedef {{ import: Record<string, number>, export: Record<string, number> }} CustomsDuties */

function requireFlow(flow) {
  if (!CUSTOMS_FLOWS.includes(flow)) throw new Error(`[fiscal] unknown customs flow "${flow}"`);
}

function dutyOf(duties, authority, flow, good, turn) {
  if (authority !== 'anoria') throw new Error(`[fiscal] the customs of "${authority}" are not modelled: only Anoria's are`);
  if (!Number.isFinite(turn)) throw new Error(`[fiscal] the duty on ${good} is asked for no turn (${turn})`);
  requireFlow(flow);
  const duty = duties[flow][good];
  if (duty === undefined) throw new Error(`[fiscal] no ${flow} duty for "${good}": it is not a good this city trades`);
  return duty;
}

export class CustomsDutyRepository {
  /** @param {import('dexie').Dexie} [database] */
  constructor(database = db) {
    this.db = database;
  }

  /**
   * Boot: gives every traded good the duty of each flow it takes, from the catalog, unless one is already stored.
   * @param {ReadonlyArray<{ good: string, flows: ReadonlyArray<'import' | 'export'> }>} tradedGoods
   */
  async ensure(tradedGoods) {
    const row = (await this.db.gameSettings.get(SETTING_NAME)) ?? { name: SETTING_NAME, import: {}, export: {} };
    const missing = tradedGoods.flatMap(({ good, flows }) => flows.filter((flow) => row[flow][good] === undefined).map((flow) => ({ good, flow })));
    if (missing.length === 0) return;
    // The duties a game starts with depend on its difficulty: the level's general duty, unless it sets a good apart.
    const { customs } = await readDifficultyPreset(this.db);
    for (const { good, flow } of missing) {
      const apart = customs.byGood[good]?.[flow];
      row[flow][good] = apart === undefined ? customs.general[flow] : apart;
    }
    await this.db.gameSettings.put(row);
  }

  /**
   * Every duty read once, for a pass that asks many of them: the answers are those of `get`.
   * @returns {Promise<(authority: string, flow: 'import' | 'export', good: string, turn: number) => number>}
   */
  async reader() {
    const duties = await this.#read();
    return (authority, flow, good, turn) => dutyOf(duties, authority, flow, good, turn);
  }

  /**
   * The duty a customs authority charges on one good for one flow, in force at a turn. Only Anoria's customs exist, and a
   * duty has no history yet (its changes are logged as policy events, see createAccountingContext), so the turn is not read:
   * both arguments are the hooks of the later trade-policy phase (other cities' tariffs, rates that change over time).
   * @param {string} authority whose customs: 'anoria'
   * @param {'import' | 'export'} flow
   * @param {string} good
   * @param {number} turn
   * @returns {Promise<number>} the duty, in [0, 1]
   */
  async get(authority, flow, good, turn) {
    return dutyOf(await this.#read(), authority, flow, good, turn);
  }

  /**
   * @param {'import' | 'export'} flow
   * @param {string} good
   * @param {number} rate
   * @returns {Promise<number>} the duty, once stored
   */
  async set(flow, good, rate) {
    requireFlow(flow);
    if (typeof rate !== 'number' || !Number.isFinite(rate) || rate < CUSTOMS_RATE_BOUNDS.min || rate > CUSTOMS_RATE_BOUNDS.max) {
      throw new Error(`[fiscal] a customs duty must be between ${CUSTOMS_RATE_BOUNDS.min} and ${CUSTOMS_RATE_BOUNDS.max}, got ${rate}`);
    }
    const row = await this.#read();
    if (row[flow][good] === undefined) throw new Error(`[fiscal] no ${flow} duty for "${good}": it is not a good this city trades`);
    row[flow][good] = rate;
    await this.db.gameSettings.put(row);
    return rate;
  }

  /** @returns {Promise<CustomsDuties>} every duty, a copy */
  async list() {
    const duties = await this.#read();
    return { import: { ...duties.import }, export: { ...duties.export } };
  }

  async #read() {
    const row = await this.db.gameSettings.get(SETTING_NAME);
    if (!row) throw new Error('[fiscal] the customs duties are not set: ensureCustomsDuties() must run at boot');
    return row;
  }
}

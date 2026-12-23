import db from '../../../../core/persistence/dexie/db.js';
import { requireActiveHamletId } from '../../../../core/persistence/hamlet/hamletSession.js';

/**
 * What the player changed in the staffing plan, one set per hamlet: it lives on the hamlet's own row (`employmentStaffing`), so it belongs to the game, follows
 * it, and a hamlet's plan never touches another's. The player sets the plan of the hamlet they are in.
 *
 * Read from memory, never from the database at the moment of use: the distribution of the workers reads it on every day. `preload(hamletId)` fills the memory
 * when a hamlet becomes the active one (boot, travel); reading before that throws. No row field yet means the player has changed nothing there.
 */
export class DexieHamletStaffingRepository {
  /** @type {Map<string, Record<string, { priority: number, limit: number | null }>>} */
  #loaded = new Map();

  /** @param {typeof db} [database] */
  constructor(database = db) {
    this.db = database;
  }

  /** @param {string} hamletId */
  async preload(hamletId) {
    const row = await this.db.hamlets.get(hamletId);
    if (!row) throw new Error(`[employment] hamlet ${hamletId} has no row: its staffing plan cannot be read`);
    this.#loaded.set(hamletId, { ...(row.employmentStaffing ?? {}) });
  }

  /** The active hamlet's choices. */
  choices() {
    const hamletId = requireActiveHamletId();
    const choices = this.#loaded.get(hamletId);
    if (!choices) throw new Error(`[employment] the staffing plan of hamlet ${hamletId} is not loaded: preload(hamletId) runs when a hamlet becomes active`);
    return choices;
  }

  /** Changes the active hamlet's choices in memory; `save` keeps them. */
  change(choices) {
    this.#loaded.set(requireActiveHamletId(), choices);
  }

  /** Keeps the active hamlet's choices on its row. */
  async save() {
    await this.db.hamlets.update(requireActiveHamletId(), { employmentStaffing: { ...this.choices() } });
  }
}

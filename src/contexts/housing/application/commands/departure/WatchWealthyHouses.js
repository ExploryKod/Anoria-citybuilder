import { DEPARTURE_CAUSES } from '../../../../../shared/population/DepartureCauseCatalog.js';
import { WEALTHY_FLOOR } from '../../../../../shared/population/ImmigrationCatalog.js';
import { awaitedBy } from '../../../domain/policies/WealthyHomePolicy.js';

/**
 * Command: once a month, how long each rich household has been waiting for what it came for (WealthyHomePolicy.js). `house.awaiting = { stage, since }` remembers what and from which month: the
 * count starts again when it changes. One that waits with its fortune spent waits no longer.
 */
export class WatchWealthyHouses {
  /**
   * @param {import('../../ports/HousingBuildingRepository.js').HousingBuildingRepository} repository
   * @param {() => Promise<Map<string, ReadonlyArray<{ workplaceId: string | null }>>>} citizensByHouse
   */
  constructor(repository, citizensByHouse) {
    this.repository = repository;
    this.citizensByHouse = citizensByHouse;
  }

  /**
   * @param {{ monthKey: number, moneyOf: (houseId: string) => Promise<number> }} params `moneyOf`: a household's account and savings, in centimes
   * @returns {Promise<Map<string, number>>} the months of disappointment by house, the signal of the cause of departure
   */
  async execute({ monthKey, moneyOf }) {
    const citizens = await this.citizensByHouse();
    const months = new Map();
    for (const house of (await this.repository.findResidentialHouses()).filter(({ wealthy }) => wealthy)) {
      const stage = awaitedBy(house, citizens.get(house.id) ?? []);
      const before = house.awaiting ?? null;
      const awaiting = stage === null ? null : before?.stage === stage ? before : { stage, since: monthKey };
      if (awaiting !== before) await this.repository.saveArrivals(house.id, { awaiting });
      if (awaiting === null) continue;
      const poor = (await moneyOf(house.id)) < WEALTHY_FLOOR * 100;
      months.set(house.id, poor ? DEPARTURE_CAUSES.disappointed.threshold : monthKey - awaiting.since);
    }
    return months;
  }
}

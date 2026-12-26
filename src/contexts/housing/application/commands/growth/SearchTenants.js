import { firstCityOf, groupsToFind, startExpedition } from '../../../../../shared/population/ExpeditionPolicy.js';
import { compareIds } from '../../../../../shared/ordering/compareIds.js';
import { houseIsOutsideHealth } from '../../../../../shared/population/workforceQueries.js';
import { isOnOffer } from '../../../domain/policies/HouseCallPolicy.js';

/** Why nobody leaves to look for tenants. */
export const SEARCH_REFUSALS = Object.freeze({
  place: 'cette maison n’a pas de place à proposer en ce moment',
  person: 'personne n’est libre pour faire le voyage',
  food: 'il manque les provisions du voyage',
  money: 'la SCI ne peut pas payer le voyage',
});

/**
 * Command: the founders' property company sends somebody out to find tenants for one of its houses, and pays the journey (docs/gameplay/TENTS_AND_HOUSES.md). He is a citizen without a job,
 * a founder when there is none; his journey is an explorer's (SendExplorers.js brings him to the city and home).
 */
export class SearchTenants {
  /** @param {Pick<import('./SendExplorers.js').SendExplorers['deps'], 'repository' | 'citizensByHouse' | 'isFit' | 'packProvisions' | 'pay'>} deps */
  constructor(deps) {
    this.deps = deps;
  }

  /** @param {{ turn: number, houseId: string }} params @returns {Promise<{ sent: boolean, refusal?: keyof typeof SEARCH_REFUSALS }>} */
  async execute({ turn, houseId }) {
    const refused = (refusal) => ({ sent: false, refusal });
    const houses = [...(await this.deps.repository.findResidentialHouses())].sort((a, b) => Number(houseIsOutsideHealth(a.type)) - Number(houseIsOutsideHealth(b.type)) || compareIds(a.id, b.id));
    const place = houses.find(({ id }) => id === houseId);
    if (!place) throw new Error(`[tenants] there is no house ${houseId}`);
    if (!isOnOffer(place, turn) || houses.some(({ expedition }) => expedition?.placeId === houseId && groupsToFind(expedition) > 0)) return refused('place');
    const residents = await this.deps.citizensByHouse();
    const ready = houses.flatMap((home) => {
      if (home.expedition || home.wealthy) return [];
      const people = residents.get(home.id) ?? [];
      const citizen = people.find((one) => one.workplaceId === null && this.deps.isFit(one, home.type));
      return citizen ? [{ home, citizen, staying: people.length - 1 }] : [];
    });
    if (ready.length === 0) return refused('person');
    for (const { home, citizen, staying } of ready) {
      const packed = await this.deps.packProvisions({ houseId: home.id, turn, groups: 1, staying });
      if (packed === null) continue;
      if (!(await this.deps.pay({ turn, houseId: home.id, cityId: firstCityOf(turn) }))) return refused('money');
      await this.deps.repository.saveArrivals(home.id, { ...packed.fields, expedition: startExpedition({ citizenId: citizen.id, turn, groups: packed.groups, placeId: houseId }) });
      return { sent: true };
    }
    return refused('food');
  }
}

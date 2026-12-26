import { ARRIVAL_DELAY_DAYS, HOUSE_GROUP } from '../../../../../shared/population/HouseMovesCatalog.js';
import { EXPEDITION_DAYS, EXPEDITION_REACH_DAYS, EXPLORER_DESTINATIONS } from '../../../../../shared/population/ImmigrationCatalog.js';
import { compareIds } from '../../../../../shared/ordering/compareIds.js';
import { isOnOffer, roomOf } from '../../../domain/policies/HouseCallPolicy.js';

/**
 * Command: once a day, after the groups of the day have moved in, the explorers (docs/gameplay/IMMIGRATION_AND_PRESTIGE.md). One leaves only when there is a place to offer that no other is
 * already looking to fill, with his provisions and his pay; he reaches a city of the region, where a group books the place, and comes home. One journey at a time per house.
 *
 * `house.expedition` is the journey (ExpeditionPolicy.js); `house.expeditionWait` why somebody who is ready does not leave (`EXPEDITION_WAITS`), or null.
 */
export class SendExplorers {
  /**
   * @param {object} deps
   * @param {import('../../ports/HousingBuildingRepository.js').HousingBuildingRepository} deps.repository
   * @param {() => Promise<Map<string, ReadonlyArray<{ id: string, workplaceId: string | null }>>>} deps.citizensByHouse in each house's own order
   * @param {(citizen: object, houseType: string) => boolean} deps.isFit neither sick nor invalid
   * @param {() => Promise<Map<string, number>>} deps.explorersByHouse who is ready to leave, by house
   * @param {(houseId: string, turn: number) => Promise<object | null>} deps.packProvisions the fields of the house once the provisions are taken; null when it holds too little
   * @param {(params: { turn: number, houseId: string, cityId: string }) => Promise<boolean>} deps.pay false when the Treasury cannot
   */
  constructor(deps) {
    this.deps = deps;
  }

  /** @param {{ turn: number }} params */
  async execute({ turn }) {
    const { repository } = this.deps;
    const residents = await this.deps.citizensByHouse();
    const houses = (await repository.findResidentialHouses()).map((house) => ({ ...house })).sort((a, b) => compareIds(a.id, b.id));
    const save = async (house, fields) => {
      Object.assign(house, fields);
      await repository.saveArrivals(house.id, fields);
    };
    const onOffer = () => houses.filter((house) => isOnOffer(house, turn));

    for (const home of houses) {
      const trip = home.expedition ?? null;
      if (trip === null) continue;
      if (turn >= trip.back || !(residents.get(home.id) ?? []).some(({ id }) => id === trip.citizenId)) {
        await save(home, { expedition: null });
      } else if (trip.found === null && turn >= trip.reaches) {
        const [place] = onOffer();
        if (place) await save(place, { booking: { due: turn + ARRIVAL_DELAY_DAYS, count: Math.min(HOUSE_GROUP, roomOf(place)), by: 'explorer', cityId: trip.cityId, since: turn } });
        await save(home, { expedition: { ...trip, found: place !== undefined } });
      }
    }

    let toFill = onOffer().length - houses.filter(({ expedition }) => expedition?.found === null).length;
    const ready = await this.deps.explorersByHouse();
    for (const home of houses) {
      let wait = null;
      const traveller = !home.expedition && ready.get(home.id) > 0
        ? (residents.get(home.id) ?? []).find((citizen) => citizen.workplaceId === null && this.deps.isFit(citizen, home.type))
        : undefined;
      if (traveller) {
        const cityId = EXPLORER_DESTINATIONS[turn % EXPLORER_DESTINATIONS.length];
        const packed = toFill > 0 ? await this.deps.packProvisions(home.id, turn) : null;
        if (toFill <= 0) wait = 'home';
        else if (packed === null) wait = 'food';
        else if (!(await this.deps.pay({ turn, houseId: home.id, cityId }))) wait = 'money';
        else {
          toFill -= 1;
          await save(home, { ...packed, expedition: { citizenId: traveller.id, cityId, left: turn, reaches: turn + EXPEDITION_REACH_DAYS, back: turn + EXPEDITION_DAYS, found: null } });
        }
      }
      if (wait !== (home.expeditionWait ?? null)) await save(home, { expeditionWait: wait });
    }
  }
}

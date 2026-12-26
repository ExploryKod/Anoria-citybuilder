import { ARRIVAL_DELAY_DAYS, HOUSE_GROUP } from '../../../../../shared/population/HouseMovesCatalog.js';
import { afterCity, firstCityOf, groupsToFind, startExpedition } from '../../../../../shared/population/ExpeditionPolicy.js';
import { EXPEDITION_MAX_GROUPS } from '../../../../../shared/population/ImmigrationCatalog.js';
import { compareIds } from '../../../../../shared/ordering/compareIds.js';
import { isOnOffer, roomOf } from '../../../domain/policies/HouseCallPolicy.js';

/**
 * Command: once a day, after the groups of the day have moved in, the explorers (docs/gameplay/IMMIGRATION_AND_PRESTIGE.md). One leaves only when there is a place to offer that no other is
 * already looking to fill, with his provisions and his pay; he goes to a city of the region for each group he has provisions for, where a group books a place, and comes home. One journey at a
 * time per house.
 *
 * An explorer the founders' property company sent looks for tenants for one house (`expedition.placeId`, SearchTenants.js).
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
   * @param {(params: { houseId: string, turn: number, groups: number, staying: number }) => Promise<{ groups: number, fields: object } | null>} deps.packProvisions how many groups he can go for, and the fields of the house once the provisions are taken; null when it holds too little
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
      } else if (groupsToFind(trip) > 0 && turn >= trip.reaches) {
        const place = onOffer().find(({ id }) => !trip.placeId || id === trip.placeId);
        if (place) await save(place, { booking: { due: turn + ARRIVAL_DELAY_DAYS, count: Math.min(HOUSE_GROUP, roomOf(place)), by: 'explorer', cityId: trip.cityId, since: turn } });
        await save(home, { expedition: afterCity(trip, place !== undefined) });
      }
    }

    let toFill = onOffer().length - houses.reduce((sum, { expedition }) => sum + (expedition ? groupsToFind(expedition) : 0), 0);
    const ready = await this.deps.explorersByHouse();
    for (const home of houses) {
      let wait = null;
      const people = residents.get(home.id) ?? [];
      const traveller = !home.expedition && ready.get(home.id) > 0
        ? people.find((citizen) => citizen.workplaceId === null && this.deps.isFit(citizen, home.type))
        : undefined;
      if (traveller) {
        const packed = toFill > 0
          ? await this.deps.packProvisions({ houseId: home.id, turn, groups: Math.min(toFill, EXPEDITION_MAX_GROUPS), staying: people.length - 1 })
          : null;
        if (toFill <= 0) wait = 'home';
        else if (packed === null) wait = 'food';
        else if (!(await this.deps.pay({ turn, houseId: home.id, cityId: firstCityOf(turn) }))) wait = 'money';
        else {
          toFill -= packed.groups;
          await save(home, { ...packed.fields, expedition: startExpedition({ citizenId: traveller.id, turn, groups: packed.groups }) });
        }
      }
      if (wait !== (home.expeditionWait ?? null)) await save(home, { expeditionWait: wait });
    }
  }
}

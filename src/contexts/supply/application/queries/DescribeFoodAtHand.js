import { listQuantityConsumerNeeds } from '../../../../shared/building-catalog/resourceRoleQueries.js';
import { awayFrom } from '../../../../shared/population/ExpeditionPolicy.js';
import { foodAtHandOf } from '../../../../shared/population/FoodAtHandPolicy.js';
import { freshPortions, mealsOfHouses, portionsIn } from '../../../../shared/population/HouseMealPolicy.js';
import { PORTIONS_PER_MEAL } from '../../../../shared/population/MealCatalog.js';
import { residentsCountOf } from '../../../../shared/population/residentsCount.js';
import { hasResourceRole } from '../../domain/policies/ResourceRolePolicy.js';

const sum = (values) => values.reduce((total, value) => total + value, 0);

/** Query (CQRS read): the food the hamlet holds now, in meals, against the people it has to feed (FoodAtHandPolicy.js). Read from the rows, nothing is kept. */
export class DescribeFoodAtHand {
  /** @param {{ listAllBuildingRows: () => Promise<ReadonlyArray<object>> }} buildings */
  constructor(buildings) {
    this.buildings = buildings;
  }

  /** @param {{ daysPerMonth: number }} params a basket feeds one person for a month: as many meals */
  async execute({ daysPerMonth }) {
    const { categories } = listQuantityConsumerNeeds().find((need) => need.mealByMeal);
    const rows = await this.buildings.listAllBuildingRows();
    const holding = (role) => rows.filter(({ type }) => hasResourceRole(type, role, [...categories]));
    const baskets = (holders) => sum(holders.map(({ stocks }) => sum(categories.map((good) => stocks?.[good] ?? 0)))) * daysPerMonth;
    const houses = holding('consumer');
    const tables = houses.map(({ mealTable }) => mealTable).filter(Boolean);
    return {
      categories,
      ...foodAtHandOf({
        toFeed: sum(houses.map((house) => residentsCountOf(house) - awayFrom(house))),
        inHouses: baskets(houses) + sum(tables.map(({ fresh, reserve }) => portionsIn(freshPortions(fresh)) + portionsIn(reserve))) / PORTIONS_PER_MEAL,
        inMarkets: baskets(holding('distributor')),
        inHubs: baskets(holding('hub')),
        atProducers: baskets(holding('producer').filter((producer) => !houses.includes(producer))),
        gathered: sum(tables.map(({ brought }) => portionsIn(brought))) / PORTIONS_PER_MEAL,
        missing: mealsOfHouses(houses).missing,
      }),
    };
  }
}

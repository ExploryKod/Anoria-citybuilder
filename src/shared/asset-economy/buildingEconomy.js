import { KENNEY_BUILDING_CATALOG_ENTRIES } from '../building-catalog/kenneyCityKitRegistry.generated.js';
import { INSURANCE_COMPANIES } from './insuranceCompanies.js';

/**
 * Economy facts (price, category, employment, accounting, residentialGroup,
 * displayName) for the playable-building theme — houses, farms, industry,
 * markets, infrastructure, public. See buildingCatalog.js for the
 * merged, compat-shaped export every bounded context still reads.
 *
 * Kenney building ids are folded in from their own auto-generated registry
 * (scanned from the real GLB bounding box) — this file is the one place
 * that's allowed to know Kenney exists; buildingCatalog.js isn't. Same
 * pattern as shared/asset-footprint/buildingFootprint.js.
 *
 * Same hard rules as buildingCatalog.js: data only, no behavior, no
 * `src/contexts/**` imports.
 */
/**
 * Goods, declared ONCE. Every list of categories below (a house's diet, a
 * market's stock, the silo's collection) is built from these arrays, so
 * adding a good is one edit here — never a name written in code.
 * Crops are supplied through the farm → silo → market → house chain: a house eats nothing it did not receive.
 */
const SUPPLIED_GOODS = ['wheat', 'carrot', 'cabbage', 'turnip', 'melon', 'pumpkin', 'egg', 'milk', 'bread', 'cabbageSoup'];
/** Aggregate stock field summing every good a citizen can eat. */
const DIET_TOTAL_KEY = 'food';

/**
 * Manufactured and raw goods a goods warehouse stores, and the aggregate they are filed under.
 * A warehouse is a hub like the windmill: what it accepts is only its own `categories`, so one hub
 * can hold the diet's crops and another these goods, side by side.
 */
const RETAIL_GOODS = ['furniture', 'plate', 'pot', 'amphora'];
/** What lights a home. */
const LIGHT_GOODS = ['oil', 'candle'];
/** Raw farm goods that are not eaten: the oil press draws them from a warehouse. */
const RAW_FARM_GOODS = ['olive'];
/**
 * Activité goods: what a house's own little business buys and makes — never the household's own diet/goods/
 * heat/light. Each social group runs its own business, buying raw material from a warehouse and selling its
 * own output back to one, exactly like a workshop; only the merchants' also buys OTHER houses' output.
 */
const ARTISAN_ACTIVITY_GOODS = ['decoratedPot', 'decoratedPlate', 'gildedPot', 'gildedPlate', 'carrotCake'];
const SAVANT_ACTIVITY_GOODS = ['bandwidth', 'book'];
const MERCHANT_ACTIVITY_GOODS = [
  'dealWood', 'dealRock', 'dealIron', 'dealGold',
  'dealDecoratedPot', 'dealDecoratedPlate', 'dealGildedPot', 'dealGildedPlate',
  'dealBook', 'dealCarrotCake',
  // The surplus of the fields, sold abroad: apart from the import deal of the same crop (dealWheat), whose direction is the other.
  'dealWheatExport', 'dealCarrotExport', 'dealPumpkin',
  // What the cooperative makes of the harvest and of the water, sold abroad.
  'dealBread', 'dealCabbageSoup',
];
/**
 * Goods bought from trade cities (see TradeCatalog `offers`): they arrive by import, never from a producer here, so
 * only the trade warehouse holds them — in the same stock as the deal goods, told apart by where they came from.
 */
const IMPORTED_GOODS = ['coal', 'petrol', 'uranium', 'exoticWood'];
// Wheat is imported too, but it is a good the city makes: it is filed in the granaries that hold it, from where the markets sell it (its deal is in the list below).
/** The merchants' deals waiting for those imports (one per imported good): see ResourceCategoryCatalog `importGood`. */
const MERCHANT_IMPORT_DEAL_GOODS = [
  'dealCoal', 'dealPetrol', 'dealUranium', 'dealExoticWood', 'dealWheat',
  // Goods the city makes too, bought abroad when they are cheaper there: they are filed where such goods are kept (a granary, a warehouse).
  'dealCarrot', 'dealCabbage', 'dealPot', 'dealPlate', 'dealAmphora', 'dealWoodImport',
];
const STORED_GOODS = [
  'wood', 'rock', 'iron', 'gold', ...RETAIL_GOODS, ...LIGHT_GOODS, ...RAW_FARM_GOODS,
  ...ARTISAN_ACTIVITY_GOODS, ...SAVANT_ACTIVITY_GOODS,
  // MERCHANT_ACTIVITY_GOODS (deal goods) intentionally excluded: they go to TradeWarehouse only.
];
/**
 * An olive field's single annual harvest (olives): the harvest of any other farm (a worker of an olive field produces as much as one of a wheat
 * field, so its olives do not cost five times a wheat's once the wages are in the price), enough for about five oil presses' year (60 each).
 */
const OLIVE_ANNUAL_YIELD = 288;
const GOODS_TOTAL_KEY = 'goods';
/** Manhattan tiles around a warehouse from which it collects goods, and from which a workshop draws its supplies. */
const WAREHOUSE_RANGE = 12;
const WAREHOUSE_MAX_STOCK = 500;
/** Units of a good a hub gives to the others per tick when ordered to empty it. */
const HUB_EMPTY_RATE = 20;
/** How far a house's own business reaches for its raw material — any warehouse in the city, like the
 * market's own reach: what matters is what it can get, not how far it walks. */
const ACTIVITY_RANGE = Infinity;
/** Tiles between a market and the warehouses it draws its goods from: none (Infinity), like the granaries: the nearest first (HubPriorityPolicy.js), no cost for the distance. */
const MARKET_WAREHOUSE_RANGE = Infinity;
/** Goods one market stall can hold at once. */
const MARKET_GOODS_MAX_STOCK = 120;
/** Units of goods a citizen uses up per month (a quarter: one unit per four citizens). */
const CITIZEN_MONTHLY_GOODS_NEED = 0.25;
/** What a citizen burns to keep warm, per month, and the goods that can supply it (wood today; coal, oil... later). */
const HEAT_GOODS = ['wood'];
const HEAT_TOTAL_KEY = 'heat';
const CITIZEN_MONTHLY_HEAT_NEED = 0.1;
/** Heat one market stall can hold at once. */
const MARKET_HEAT_MAX_STOCK = 60;
/** What a citizen burns to see at night, per month, and what one market stall can hold of it. */
const LIGHT_TOTAL_KEY = 'light';
const CITIZEN_MONTHLY_LIGHT_NEED = 0.1;
const MARKET_LIGHT_MAX_STOCK = 60;

/**
 * A field's year: one harvest, worked for over a whole month (`gatheredOverMonth`: it is the share of the month's hands that were there), and sold the month after, so the
 * granary collects then (see getCollectionSchedule). The fields do not all harvest in the same month: a crew goes from one to the next.
 * @param {{ good: string, harvest: string, sale: string, amount: number, clients?: string[] }} crop the months by their calendar id
 */
const cropRole = ({ good, harvest, sale, amount, clients }) => ({
  role: 'producer',
  categories: [good],
  schedule: { unit: 'month', values: [harvest] },
  gatheredOverMonth: true,
  sale: { schedule: { unit: 'month', values: [sale] } },
  amount,
  yieldFactor: 'climate',
  periodLock: { field: 'lastProductionYear', unit: 'year' },
  ...(clients ? { clients } : {}),
});
/** A field: one farmer all year, seasonal hands in the month of its harvest. */
const FIELD_EMPLOYMENT = { sector: 1, workerNeed: 3, permanentPosts: 1, requiredSkill: 'fermier' };

/** The months an animal has no grass to graze. */
const MONTHS_WITHOUT_GRASS = ['november', 'december', 'january', 'february', 'march'];
/**
 * Animals kept in a pen by one farmer, all year: every month they give `amount` baskets of `good` and eat `fodder` baskets of wheat from a granary, or only in the months
 * `fodderMonths` names. Without their fodder they give nothing, and none of them dies.
 */
const livestock = ({ displayName, price, good, amount, fodder, fodderMonths }) => ({
  displayName,
  requiresRoad: false,
  placementNotice: true,
  construction: { price, category: 'farms' },
  employment: { sector: 1, workerNeed: 1, requiredSkill: 'fermier' },
  resourceRoles: [{
    role: 'producer',
    categories: [good],
    schedule: { unit: 'always' },
    amount,
    inputs: [{ category: 'wheat', amount: fodder, from: { role: 'hub', range: Infinity }, ...(fodderMonths ? { when: { unit: 'month', values: fodderMonths } } : {}) }],
    periodLock: { field: 'lastProductionMonth', unit: 'month' },
    clients: ['Market-Stall-Red'],
  }],
});

/**
 * An industrial cycle of two steps, one a month: the first sets a base, the second multiplies it, and the
 * product is credited when the second is done; it is sold in that same month, once the cycle is complete.
 * The next cycle starts the following month, and selling never holds it up (see ProduceResource `cycle`).
 * Change the numbers, the months or the step names here, one building at a time.
 */
/**
 * The name the player reads for each step of a recipe (its card in the production chain). One entry per step id used below: a step with
 * no name here is a catalog defect and throws where the cycle is declared, never an "Étape 1" put in its place.
 */
const stepEntry = (label, icon) => Object.freeze({ label, icon });
const STEP_LABELS = Object.freeze({
  sourcing: stepEntry('Approvisionnement', '🚚'),
  shaping: stepEntry('Façonnage', '🤲'),
  firing: stepEntry('Cuisson', '🔥'),
  baking: stepEntry('Cuisson', '🥧'),
  simmering: stepEntry('Mijotage', '🍲'),
  pressing: stepEntry('Pressage', '🫒'),
  settling: stepEntry('Décantation', '💧'),
  melting: stepEntry('Fonte', '♨️'),
  moulding: stepEntry('Moulage', '🕯️'),
  installing: stepEntry('Installation', '🔧'),
  broadcasting: stepEntry('Diffusion', '📡'),
  cutting: stepEntry('Découpe', '🪓'),
  assembling: stepEntry('Assemblage', '🔨'),
  decorating: stepEntry('Décoration', '🎨'),
  gilding: stepEntry('Dorure', '✨'),
  browsing: stepEntry('Recherche', '🔎'),
  writing: stepEntry('Rédaction', '✍️'),
  negotiating: stepEntry('Négociation', '🤝'),
  dealing: stepEntry('Transaction', '💱'),
});
const stepNamed = (id) => {
  const named = STEP_LABELS[id];
  if (!named) throw new Error(`[economy] the recipe step "${id}" has no name in STEP_LABELS`);
  return { id, label: named.label, icon: named.icon };
};

const twoMonthCycle = ({ first, second, base, factor, inputs }) => ({
  cycle: [
    { ...stepNamed(first), when: { unit: 'monthIndex', interval: 2, offset: 0 }, amount: base, wait: true, ...(inputs ? { inputs } : {}) },
    { ...stepNamed(second), when: { unit: 'monthIndex', interval: 2, offset: 1 }, factor, wait: true },
  ],
  sale: { schedule: { unit: 'monthIndex', interval: 2, offset: 1 } },
});

/** A raw-material producer of wood from the trees around it; its name and who it serves first vary. */
const lumberjack = ({ displayName, clients, clientsOnly = false, requiredSkill = 'artisanat', pollution }) => ({
  displayName,
  placementNotice: true,
  construction: { price: 45, category: 'industry' },
  employment: { sector: 3, workerNeed: 2, requiredSkill, pollution },
  // When the trees in its range run short, it buys plots the owner's house put up for sale for a forest (`use`, see LandUseCatalog.js), to plant its own.
  // `resource` is what the trees give; it buys when fewer than `buysBelowSources` of them still hold some within its range, and up to `tilesPerPurchase` tiles a month.
  // First values, to tune by playing.
  landPurchase: { use: 'forest', resource: 'wood', buysBelowSources: 2, tilesPerPurchase: 4 },
  resourceRoles: [{
    role: 'producer',
    categories: ['wood'],
    schedule: { unit: 'always' },
    amount: 10,
    source: { resource: 'wood', range: 6, consume: 1 },
    clients,
    ...(clientsOnly ? { clientsOnly: true } : {}),
    periodLock: { field: 'lastProductionMonth', unit: 'month' },
  }],
});

/**
 * A house's own little business: a recipe like any workshop's, except its raw material comes from any
 * warehouse in the city (`ACTIVITY_RANGE`) rather than one nearby — a business does not care how far its
 * supplier is. Sold to a warehouse just like a workshop's output; who may buy it is `clients` on the good's
 * own producer entry, a catalog list, not a rule.
 */
const activityRecipe = (output, steps, inputs, clients) => ({
  role: 'producer',
  categories: [output],
  ...(clients ? { clients } : {}),
  ...twoMonthCycle({ ...steps, base: 2, factor: 5, inputs }),
});

/** One input, drawn from any warehouse in the city. */
const fromWarehouse = (category, amount) => ({ category, amount, from: { role: 'hub', range: ACTIVITY_RANGE } });
/** One input taken from the house's own stock: the water the tank delivered to it, shared with the household (what the cooperative takes, the home does not have). */
const fromHouseStock = (category, amount) => ({ category, amount });

/**
 * Artisans' business: they buy a plain pot and decorate it, or buy the makings of a cake and bake it — two
 * independent recipes, each its own producer entry, on House-Red.
 */
const ARTISAN_ACTIVITY_ROLES = [
  activityRecipe('decoratedPot', { first: 'sourcing', second: 'decorating' }, [fromWarehouse('pot', 10)], ['House-Blue']),
  activityRecipe('decoratedPlate', { first: 'sourcing', second: 'decorating' }, [fromWarehouse('plate', 10)], ['House-Blue']),
  // Setting gold into a decorated piece: it takes the decorated pot (or plate) and some gold from a warehouse, and what it makes is worth far more than the
  // piece and the gold it took (raw < decorated < decorated and set with gold).
  activityRecipe('gildedPot', { first: 'sourcing', second: 'gilding' }, [fromWarehouse('decoratedPot', 10), fromWarehouse('gold', 2)], ['House-Blue']),
  activityRecipe('gildedPlate', { first: 'sourcing', second: 'gilding' }, [fromWarehouse('decoratedPlate', 10), fromWarehouse('gold', 2)], ['House-Blue']),
  activityRecipe('carrotCake', { first: 'sourcing', second: 'baking' }, [
    fromWarehouse('wheat', 4),
    fromWarehouse('carrot', 4),
  ], ['House-Blue']),
  // Bread and cabbage soup: the harvest from a granary, and a share of the clean water the tank delivered to the house (the household's own). They are food: they go to the
  // granaries and the markets sell them to the citizens (the diet, so the variety of what they eat), the citizens first and the merchants' export after.
  activityRecipe('bread', { first: 'sourcing', second: 'baking' }, [fromWarehouse('wheat', 4), fromHouseStock('water', 4)], ['Market-Stall-Red', 'House-Blue']),
  activityRecipe('cabbageSoup', { first: 'sourcing', second: 'simmering' }, [fromWarehouse('cabbage', 4), fromHouseStock('water', 4)], ['Market-Stall-Red', 'House-Blue']),
];

/**
 * Savants' business: they buy bandwidth (an ordinary good to the warehouse that holds it — the player just
 * reads it as "network access") and write books from it. Only the wording says "internet"; the mechanism is
 * a recipe like any other.
 */
const SAVANT_ACTIVITY_ROLES = [
  activityRecipe('book', { first: 'browsing', second: 'writing' }, [fromWarehouse('bandwidth', 10)], ['House-Blue']),
];

/**
 * Merchants' business: buy whatever is sellable — a base good or another house's own output — and turn it
 * into a "deal", 1 for 1 for now (which good becomes which deal, and at what margin, is for when actual trade
 * exists — today `factor` just repeats the input, ready to become a real markup later without changing shape).
 * `clients: ['House-Blue']` on decoratedPot/book (declared with each recipe) is what makes the merchants the
 * only buyer today — a catalog list, so opening it to another house type later is one edit, not a new rule.
 */
const dealRecipe = (sourceGood, dealGood) => ({
  ...activityRecipe(dealGood, { first: 'sourcing', second: 'dealing' }, [fromWarehouse(sourceGood, 10)]),
  // Made only while a city wants the good: the goods it draws from a warehouse are bought, never spent for nothing.
  requiresOpenDeal: true,
});

/**
 * An import deal needs no good to start from: the merchants only negotiate (their time, their staff). It is made
 * only while a trade city that offers the good is open to deal (`requiresOpenDeal`, resolved by the trade context),
 * and what the merchants earn is paid when the city delivers, not when the deal is made (its baseValue is 0).
 */
const importDealRecipe = (dealGood) => ({
  ...activityRecipe(dealGood, { first: 'negotiating', second: 'dealing' }),
  requiresOpenDeal: true,
});

const MERCHANT_ACTIVITY_ROLES = [
  ...MERCHANT_IMPORT_DEAL_GOODS.map(importDealRecipe),
  dealRecipe('wood', 'dealWood'),
  dealRecipe('rock', 'dealRock'),
  dealRecipe('iron', 'dealIron'),
  dealRecipe('gold', 'dealGold'),
  dealRecipe('decoratedPot', 'dealDecoratedPot'),
  dealRecipe('decoratedPlate', 'dealDecoratedPlate'),
  dealRecipe('gildedPot', 'dealGildedPot'),
  dealRecipe('gildedPlate', 'dealGildedPlate'),
  dealRecipe('book', 'dealBook'),
  dealRecipe('carrotCake', 'dealCarrotCake'),
  dealRecipe('bread', 'dealBread'),
  dealRecipe('cabbageSoup', 'dealCabbageSoup'),
  // The surplus of the fields: the merchants buy it from the granary, after the citizens and the artisans (the farm's `clients`), so only what is left goes abroad.
  dealRecipe('wheat', 'dealWheatExport'),
  dealRecipe('carrot', 'dealCarrotExport'),
  dealRecipe('pumpkin', 'dealPumpkin'),
];

/*
 * The food chain's reference numbers. Every capacity and yield below is derived from these
 * few figures, so the chain reads as one ratio (a farm feeds so many citizens, a hub holds
 * so many farms' harvest, a market serves the citizens of one hub) and retuning it is one edit.
 */
/** Units of food a citizen eats per month. */
const CITIZEN_MONTHLY_NEED = 1;
const MONTHS_PER_YEAR = 12;
/** Citizens one farm feeds all year — a tier-4 house (24), or four tier-1 houses (6 each). */
const CITIZENS_FED_PER_FARM = 24;
/** A farm's single annual harvest: exactly what its citizens eat over the year. */
const FARM_ANNUAL_YIELD = CITIZENS_FED_PER_FARM * CITIZEN_MONTHLY_NEED * MONTHS_PER_YEAR;
/** Farms whose harvest one hub can hold at once (a full year of their citizens). */
const FARMS_PER_HUB = 10;
const HUB_MAX_STOCK = FARMS_PER_HUB * FARM_ANNUAL_YIELD;
/**
 * How much longer a good keeps in the place built to keep it than in a field or on a stall (`shelfLifeFactor` of the hub role; the good's own life is
 * in ResourceCategoryCatalog.js). A granary keeps the food four times as long: three months of carrot become a year, enough to hold a harvest until
 * the next. A warehouse keeps the other goods twice as long.
 */
const GRANARY_SHELF_LIFE_FACTOR = 4;
const WAREHOUSE_SHELF_LIFE_FACTOR = 2;

/** A citizen's need: `amount` units per inhabitant per month (see ConsumeResource.js). */
const HOUSE_DIET_CONSUMER = {
  role: 'consumer',
  categories: [...SUPPLIED_GOODS],
  totalKey: DIET_TOTAL_KEY,
  amount: CITIZEN_MONTHLY_NEED,
  // A month of meals ahead, no more: the supply hub stays the one place where the stock lives.
  stockTarget: { periods: 1 },
  // Eaten a meal a day, after what the house gathered (FeedHouses.js), not once a month; what was eaten is told by `lastConsumption`.
  mealByMeal: true,
  outcomeField: 'lastConsumption',
};

/**
 * A second need, wholly parallel to the diet: goods a citizen wears out, drawn from the market like
 * the diet is. Same mechanism, only its goods, rate and fields differ — and all are declared here.
 */
const HOUSE_GOODS_CONSUMER = {
  role: 'consumer',
  categories: [...RETAIL_GOODS],
  totalKey: GOODS_TOTAL_KEY,
  amount: CITIZEN_MONTHLY_GOODS_NEED,
  stockTarget: { periods: 1 },
  schedule: { unit: 'always' },
  periodLock: { field: 'lastGoodsConsumptionMonth', unit: 'month' },
  outcomeField: 'lastGoodsConsumption',
};

/**
 * Water as a real need, not a coverage flag: a quantity of cubic metres per inhabitant per month, same shape as the diet or the goods
 * (ConsumeResource drains it, the water tank's own producer role refills it from the groundwater of the land). The tank's
 * capacity is a flat figure standing for its reservoir: it is not yet derived from its staffing, and the groundwater is not yet
 * a depleting reserve of the map (a later step), so one tank leaves part of the city dry when it serves more than its reservoir.
 */
/** Cubic metres of water a citizen uses in a month (the supply moves one unit at a time: a unit is a cubic metre, not a litre). */
const CITIZEN_MONTHLY_WATER_NEED = 4;
/** Cubic metres a tank draws from the ground and can hand out in a month: the water of 120 citizens. */
const WATER_TANK_M3_PER_MONTH = 480;
const WATER_CONSUMER = {
  role: 'consumer',
  categories: ['water'],
  amount: CITIZEN_MONTHLY_WATER_NEED,
  stockTarget: { periods: 1 },
  schedule: { unit: 'always' },
  periodLock: { field: 'lastWaterMonth', unit: 'month' },
  outcomeField: 'lastWaterConsumption',
};

/**
 * Energy: a quantity of MWh per inhabitant per month, drained from the house's own stock like water. A plant makes it from
 * the coal or the petrol it draws from the trade warehouse (imports) and hands it out to the houses it reaches while it has
 * fuel; with none, it makes none. One plant makes the energy of 120 citizens a month, from `*_PER_MONTH` units of fuel:
 * flat placeholders, not yet derived from the staffing. Factories needing energy too is a later step.
 */
/** MWh a citizen uses in a month (the supply moves one unit at a time, so a unit is a megawatt-hour). */
const CITIZEN_MONTHLY_ENERGY_NEED = 1;
/** MWh one plant makes in a month: the energy of 120 citizens. */
const ENERGY_PLANT_MWH_PER_MONTH = 120;
const ENERGY_CONSUMER = {
  role: 'consumer',
  categories: ['energy'],
  amount: CITIZEN_MONTHLY_ENERGY_NEED,
  stockTarget: { periods: 1 },
  schedule: { unit: 'always' },
  periodLock: { field: 'lastEnergyMonth', unit: 'month' },
  outcomeField: 'lastEnergyConsumption',
};

/**
 * A power plant: burns `fuelPerMonth` of an imported fuel (drawn from a trade warehouse) into a month's energy, and distributes it.
`mwhPerMonth` is its monthly output (the fossil plants make the energy of 120 citizens), `requiredSkill` the energy skill its workers need (thermal energy, or nuclear for the nuclear plant).
 */
const energyPlant = ({ displayName, fuel, fuelPerMonth, price, maintenance, mwhPerMonth = ENERGY_PLANT_MWH_PER_MONTH, workerNeed = 3, requiredSkill = 'energie', pollution }) => ({
  displayName,
  construction: { price, category: 'industry' },
  accounting: { maintenance },
  employment: { sector: 3, workerNeed, requiredSkill, pollution },
  resourceRoles: [
    {
      role: 'producer',
      categories: ['energy'],
      schedule: { unit: 'always' },
      amount: mwhPerMonth,
      // Burning takes the fuel from a warehouse that holds it; with none there, the plant makes nothing this month.
      inputs: [{ category: fuel, amount: fuelPerMonth, from: { role: 'hub', range: Infinity } }],
      periodLock: { field: 'lastEnergyProductionMonth', unit: 'month' },
      // Never reaches a hub: its own 'distributor' role below hands it straight to the houses.
      deliversTo: 'house',
    },
    {
      role: 'distributor',
      categories: ['energy'],
      range: Infinity,
      schedule: { unit: 'always' },
      // One month of the plant's output buffers the two roles; ConsumeResource drains it from the house side.
      maxStock: mwhPerMonth,
    },
  ],
});

/** One coverage-flag consumer per (still-flag) service category (see socialCategoryCatalog.js for which tier needs which). */
const serviceConsumer = (category) => ({
  role: 'consumer',
  categories: [category],
  consumption: 'flag',
  schedule: { unit: 'always' },
  periodLock: { unit: 'month' },
});

/**
 * A third need, parallel to the others: what a citizen burns to keep warm. Wood serves it today; any other
 * good added to `HEAT_GOODS` serves it too — a citizen is warm as soon as ANY of them covers the need.
 */
const HOUSE_HEAT_CONSUMER = {
  role: 'consumer',
  categories: [...HEAT_GOODS],
  totalKey: HEAT_TOTAL_KEY,
  amount: CITIZEN_MONTHLY_HEAT_NEED,
  stockTarget: { periods: 1 },
  schedule: { unit: 'always' },
  periodLock: { field: 'lastHeatConsumptionMonth', unit: 'month' },
  outcomeField: 'lastHeatConsumption',
};

/**
 * A fourth need, parallel to the others: what lights the home. Oil or candles serve it, either one — a home is
 * lit as soon as ANY of them covers the need.
 */
const HOUSE_LIGHT_CONSUMER = {
  role: 'consumer',
  categories: [...LIGHT_GOODS],
  totalKey: LIGHT_TOTAL_KEY,
  amount: CITIZEN_MONTHLY_LIGHT_NEED,
  stockTarget: { periods: 1 },
  schedule: { unit: 'always' },
  periodLock: { field: 'lastLightConsumptionMonth', unit: 'month' },
  outcomeField: 'lastLightConsumption',
};

/** Everything a house-like building holds: diet, goods, heat, light, and every service it can be covered by. */
const HOUSE_RESOURCE_ROLES = [
  HOUSE_DIET_CONSUMER,
  HOUSE_GOODS_CONSUMER,
  HOUSE_HEAT_CONSUMER,
  HOUSE_LIGHT_CONSUMER,
  WATER_CONSUMER,
  ENERGY_CONSUMER,
  serviceConsumer('fire'),
  serviceConsumer('police'),
  serviceConsumer('primarySchool'),
  serviceConsumer('school'),
  serviceConsumer('library'),
  serviceConsumer('doctor'),
  serviceConsumer('hospital'),
  serviceConsumer('theatre'),
  serviceConsumer('cinema'),
  serviceConsumer('pub'),
];

/** Stock ceiling of every market stall: one month of the citizens the farms of one hub feed. */
const MARKET_MAX_STOCK = FARMS_PER_HUB * CITIZENS_FED_PER_FARM * CITIZEN_MONTHLY_NEED;
/**
 * Tiles between a market and the silos it draws on: none (Infinity). Any granary of the hamlet can feed any market, the nearest first (HubPriorityPolicy.js); what limits the markets
 * is how many there are of them (`MARKETS_PER_SILO`), not how far they stand.
 */
const MARKET_SILO_PLACEMENT_RANGE = Infinity;
/**
 * Among granaries equally near a market, the one lying in the first of these orientations (seen from the market, north toward smaller `y`, east toward larger `x`) is drawn on
 * first (HubPriorityPolicy.js). Every orientation, once: a catalog that forgets one throws.
 */
const MARKET_HUB_DIRECTION_ORDER = ['south-east', 'south-west', 'north-east', 'north-west', 'south', 'east', 'west', 'north'];
/** Markets that may stand for each granary, however far apart: one granary feeds a market, and a market may draw on every granary in reach. */
const MARKETS_PER_SILO = 1;

const MARKET_RESOURCE_ROLES = [{
  role: 'distributor',
  categories: [...SUPPLIED_GOODS],
  range: Infinity,
  totalKey: DIET_TOTAL_KEY,
  maxStock: MARKET_MAX_STOCK,
  schedule: { unit: 'always' },
  // Which hubs it draws on: every hub of these goods within this range, the nearest first (then by `directionOrder`), the next when the nearest is empty; its own field remembers
  // the first of them. `selection: 'nearest'` makes the link capacity-free: a granary is not limited to a number of markets.
  hubLink: { sourceLinkField: 'supplyHubId', range: MARKET_SILO_PLACEMENT_RANGE, selection: 'nearest', directionOrder: MARKET_HUB_DIRECTION_ORDER },
},
// The goods it also stocks and hands out, drawn from a warehouse: one more entry, nothing more. Give a
// market other `categories`, a different `hubTypes` (catalog ids of the only hubs it may use) or drop this
// entry, and that market stocks and serves exactly that.
{
  role: 'distributor',
  categories: [...RETAIL_GOODS],
  range: Infinity,
  totalKey: GOODS_TOTAL_KEY,
  maxStock: MARKET_GOODS_MAX_STOCK,
  schedule: { unit: 'always' },
  hubLink: { sourceLinkField: 'goodsHubId', range: MARKET_WAREHOUSE_RANGE, hubTypes: ['Warehouse'], selection: 'nearest', directionOrder: MARKET_HUB_DIRECTION_ORDER },
},
// What keeps the houses warm, drawn from a warehouse like the goods above (its own hub link, ceiling, total).
{
  role: 'distributor',
  categories: [...HEAT_GOODS],
  range: Infinity,
  totalKey: HEAT_TOTAL_KEY,
  maxStock: MARKET_HEAT_MAX_STOCK,
  schedule: { unit: 'always' },
  hubLink: { sourceLinkField: 'heatHubId', range: MARKET_WAREHOUSE_RANGE, hubTypes: ['Warehouse'], selection: 'nearest', directionOrder: MARKET_HUB_DIRECTION_ORDER },
},
// What lights the houses, drawn from a warehouse the same way.
{
  role: 'distributor',
  categories: [...LIGHT_GOODS],
  range: Infinity,
  totalKey: LIGHT_TOTAL_KEY,
  maxStock: MARKET_LIGHT_MAX_STOCK,
  schedule: { unit: 'always' },
  hubLink: { sourceLinkField: 'lightHubId', range: MARKET_WAREHOUSE_RANGE, hubTypes: ['Warehouse'], selection: 'nearest', directionOrder: MARKET_HUB_DIRECTION_ORDER },
}];
const MARKET_PLACEMENT_REQUIRES = [
  { role: 'hub', categories: [...SUPPLIED_GOODS], range: MARKET_SILO_PLACEMENT_RANGE, maxPerHub: MARKETS_PER_SILO, directionOrder: MARKET_HUB_DIRECTION_ORDER },
];

export const BUILDING_ECONOMY = {
  ...KENNEY_BUILDING_CATALOG_ENTRIES,

  // MacadamRoad variants reuse one mesh with different rotations — the
  // paved road tool. The old separate procedural 'roads' tile/mesh (a different,
  // now-retired asset) has been removed entirely, not just hidden — its
  // employment/accounting facts moved here, onto the canonical variant,
  // since "the road" now means MacadamRoad. (Every placed road, whichever
  // variant, still gets its runtime type/name marker set to the string
  // 'roads' for connectivity — see BuildingKind.js /
  // SceneAssetManager#createBuilding — so EmploymentSectorCatalog.js
  // and BuildingMaintenanceBreakdownPolicy.js alias that marker to this
  // entry's facts instead of expecting a 'roads' catalog id.)
  'MacadamRoad-001': {
    isRoad: true,
    roadTool: 'MacadamRoad-001',
    roadGrade: 3,
    // Laying it takes a trade: a house of the class that grants it must stand at the level it comes with (the artisans' second)
    builtWithSkill: 'btp',
    displayName: 'Route en macadam',
    construction: { price: 5, category: 'infrastructure' },
    employment: { sector: 5, workerNeed: 0 },
    accounting: { maintenance: 4 },
  },
  'MacadamRoad-Right-001': {
    isRoad: true,
    roadTool: 'MacadamRoad-001',
    displayName: 'Route en macadam',
    construction: { price: 5, category: 'infrastructure' },
  },
  'MacadamRoad-Left-001': {
    isRoad: true,
    roadTool: 'MacadamRoad-001',
    displayName: 'Route en macadam',
    construction: { price: 5, category: 'infrastructure' },
  },
  'MacadamRoad-Cross-001': {
    isRoad: true,
    roadTool: 'MacadamRoad-001',
    displayName: 'Route en macadam',
    construction: { price: 5, category: 'infrastructure' },
  },
  'MacadamRoad-Tee-001': {
    isRoad: true,
    roadTool: 'MacadamRoad-001',
    displayName: 'Route en macadam',
    construction: { price: 5, category: 'infrastructure' },
  },
  'MacadamRoad-End-001': {
    isRoad: true,
    roadTool: 'MacadamRoad-001',
    displayName: 'Route en macadam',
    construction: { price: 5, category: 'infrastructure' },
  },

  // The stone path, between the dirt path and the macadam: slabs laid by the artisans from their first level, but paid for.
  'StonePath-001': {
    isRoad: true,
    roadTool: 'StonePath-001',
    roadGrade: 2,
    builtWithSkill: 'construction-simple',
    displayName: 'Chemin de pierre',
    construction: { price: 3, category: 'infrastructure' },
    employment: { sector: 5, workerNeed: 0 },
    accounting: { maintenance: 2 },
  },
  'StonePath-Bend-001': {
    isRoad: true,
    roadTool: 'StonePath-001',
    displayName: 'Chemin de pierre',
    construction: { price: 3, category: 'infrastructure' },
  },
  'StonePath-Cross-001': {
    isRoad: true,
    roadTool: 'StonePath-001',
    displayName: 'Chemin de pierre',
    construction: { price: 3, category: 'infrastructure' },
  },
  'StonePath-Tee-001': {
    isRoad: true,
    roadTool: 'StonePath-001',
    displayName: 'Chemin de pierre',
    construction: { price: 3, category: 'infrastructure' },
  },
  'StonePath-End-001': {
    isRoad: true,
    roadTool: 'StonePath-001',
    displayName: 'Chemin de pierre',
    construction: { price: 3, category: 'infrastructure' },
  },

  // The dirt path: the hamlet's first road. It links as well as the others, costs nothing to lay nor to keep up, and gives way to a better road
  // laid over it, never the other way round (`roadGrade`).
  'DirtPath-001': {
    isRoad: true,
    roadTool: 'DirtPath-001',
    roadGrade: 1,
    displayName: 'Chemin de terre',
    construction: { price: 0, category: 'infrastructure' },
    employment: { sector: 5, workerNeed: 0 },
    accounting: { maintenance: 0 },
  },
  'DirtPath-Bend-001': {
    isRoad: true,
    roadTool: 'DirtPath-001',
    displayName: 'Chemin de terre',
    construction: { price: 0, category: 'infrastructure' },
  },
  'DirtPath-Cross-001': {
    isRoad: true,
    roadTool: 'DirtPath-001',
    displayName: 'Chemin de terre',
    construction: { price: 0, category: 'infrastructure' },
  },
  'DirtPath-Tee-001': {
    isRoad: true,
    roadTool: 'DirtPath-001',
    displayName: 'Chemin de terre',
    construction: { price: 0, category: 'infrastructure' },
  },
  'DirtPath-End-001': {
    isRoad: true,
    roadTool: 'DirtPath-001',
    displayName: 'Chemin de terre',
    construction: { price: 0, category: 'infrastructure' },
  },

  // Houses — color = permanent social group (never changes after placement).
  // Mutable progression (autarky vs specialized profession) lives in `level`,
  // a per-instance house row field owned by Housing — not a catalog fact.
  // Every house holds one 'flag' consumer entry per service category:
  // water (the tank) + one per service building (school, library, doctor,
  // hospital, theatre, cinema, pub) — see
  // shared/population/socialCategoryCatalog.js for which tier requires
  // which. Adding a 10th service later means one more line here per house
  // type, never a new field name (see `servedFlags` in PeriodLockPolicy.js).
  // A house is named after the social category living in it (the colour in the id
  // is only how the code tells the three apart) — `displayName` is what the player reads.
  // The mayor's house: the city's administrators live here (a fourth social category, six at most). Its residents are owners
  // and tax collectors by right (see socialCategoryCatalog.js), which is why every other house waits for it (`requiresPlaced`).
  // One per hamlet (`maxPerHamlet`).
  'House-Mayor': {
    displayName: 'Fondateurs',
    construction: { price: 10, category: 'houses' },
    // The founders look after their own house: it costs nobody anything.
    accounting: { maintenance: 0 },
    residentialGroup: 'administrators',
    maxPerHamlet: 1,
    // It holds the property company that owns every other building: it cannot be demolished (to be moved one day, as in Anno).
    undemolishable: true,
    // A new game starts with this one standing, for free, and its founders in it: a camp of tents until it evolves (see shared/gameplay/foundingCamp.js).
    foundingCamp: Object.freeze({ founders: 6 }),
    resourceRoles: HOUSE_RESOURCE_ROLES,
  },
  'House-Blue': {
    displayName: 'Commerçants',
    construction: { price: 10, category: 'houses' },
    accounting: { maintenance: 6 },
    residentialGroup: 'merchants',
    requiresPlaced: ['House-Mayor'],
    // Their own business, on top of the household needs every house shares (see MERCHANT_ACTIVITY_ROLES above).
    resourceRoles: [...HOUSE_RESOURCE_ROLES, ...MERCHANT_ACTIVITY_ROLES],
  },
  'House-Red': {
    displayName: 'Artisans',
    construction: { price: 10, category: 'houses' },
    accounting: { maintenance: 6 },
    residentialGroup: 'artisans',
    requiresPlaced: ['House-Mayor'],
    resourceRoles: [...HOUSE_RESOURCE_ROLES, ...ARTISAN_ACTIVITY_ROLES],
  },
  'House-Purple': {
    displayName: 'Savants',
    construction: { price: 10, category: 'houses' },
    accounting: { maintenance: 6 },
    residentialGroup: 'scholars',
    requiresPlaced: ['House-Mayor'],
    resourceRoles: [...HOUSE_RESOURCE_ROLES, ...SAVANT_ACTIVITY_ROLES],
  },

  // Farms — fields, no road needed (`requiresRoad: false`): they employ, produce
  // and are collected by a hub whether or not a road touches them.
  // Each harvests once a year, in its own month. The yield is
  // FARM_ANNUAL_YIELD: what CITIZENS_FED_PER_FARM citizens eat over a year, no margin.
  // Citizens eat first, then the animals; the cooperatives (House-Red) get what is left over, then the merchants' export deals (House-Blue) what they leave.
  'Farm-Wheat': {
    displayName: 'Champ de blé',
    requiresRoad: false,
    construction: { price: 10, category: 'farms' },
    employment: FIELD_EMPLOYMENT,
    resourceRoles: [cropRole({ good: 'wheat', harvest: 'july', sale: 'august', amount: FARM_ANNUAL_YIELD, clients: ['Market-Stall-Red', 'Farm-Hens', 'Farm-Cows', 'House-Red', 'House-Blue'] })],
  },
  'Farm-Carrot': {
    displayName: 'Champ de carottes',
    requiresRoad: false,
    construction: { price: 20, category: 'farms' },
    employment: FIELD_EMPLOYMENT,
    resourceRoles: [cropRole({ good: 'carrot', harvest: 'september', sale: 'october', amount: FARM_ANNUAL_YIELD, clients: ['Market-Stall-Red', 'House-Red', 'House-Blue'] })],
  },
  'Farm-Cabbage': {
    displayName: 'Champ de choux',
    requiresRoad: false,
    construction: { price: 30, category: 'farms' },
    employment: FIELD_EMPLOYMENT,
    resourceRoles: [cropRole({ good: 'cabbage', harvest: 'december', sale: 'january', amount: FARM_ANNUAL_YIELD, clients: ['Market-Stall-Red', 'House-Red'] })],
  },

  'Farm-Turnip': {
    displayName: 'Champ de navets',
    requiresRoad: false,
    construction: { price: 20, category: 'farms' },
    employment: FIELD_EMPLOYMENT,
    resourceRoles: [cropRole({ good: 'turnip', harvest: 'may', sale: 'june', amount: FARM_ANNUAL_YIELD, clients: ['Market-Stall-Red'] })],
  },
  'Farm-Melon': {
    displayName: 'Champ de melons',
    requiresRoad: false,
    construction: { price: 30, category: 'farms' },
    employment: FIELD_EMPLOYMENT,
    resourceRoles: [cropRole({ good: 'melon', harvest: 'august', sale: 'september', amount: FARM_ANNUAL_YIELD, clients: ['Market-Stall-Red'] })],
  },
  'Farm-Pumpkin': {
    displayName: 'Champ de courges',
    requiresRoad: false,
    construction: { price: 20, category: 'farms' },
    employment: FIELD_EMPLOYMENT,
    resourceRoles: [cropRole({ good: 'pumpkin', harvest: 'october', sale: 'november', amount: FARM_ANNUAL_YIELD, clients: ['Market-Stall-Red', 'House-Blue'] })],
  },

  'Farm-Hens': livestock({ displayName: 'Poulailler', price: 40, good: 'egg', amount: 8, fodder: 4 }),
  'Farm-Cows': livestock({ displayName: 'Étable à vaches', price: 60, good: 'milk', amount: 8, fodder: 4, fodderMonths: MONTHS_WITHOUT_GRASS }),

  // Olive grove: the first field whose harvest is not eaten: what it grows goes to the oil press (Factory-Oil), not to the citizens.
  'Farm-Olive': {
    displayName: 'Champ d\'oliviers',
    requiresRoad: false,
    construction: { price: 30, category: 'farms' },
    employment: FIELD_EMPLOYMENT,
    resourceRoles: [cropRole({ good: 'olive', harvest: 'november', sale: 'december', amount: OLIVE_ANNUAL_YIELD })],
  },

  // Pottery workshops (2026-09-08) — a second independent quantity-good
  // chain, proving `demandMet`/`goodsVariety` (see HouseTierRequirementPolicy.js)
  // and the whole 'producer' role really are food-agnostic. Same pattern as
  // the 3 crop farms above: one category per building, no shared totalKey
  // yet (each factory's own stock is just its own category — see
  // ResourceRolePolicy.getTotalKeyForRole's single-category fallback).
  // A 'pottery' aggregate total only needs to exist once something collects
  // across all 3 (a future kiln/hub, mirroring Windmill for food) — not
  // built now, since nothing needs it yet. `requiredSkill: 'artisanat'`
  // (2026-09-10) — artisans' own tier-2 Industries skill, shared across all
  // 3 pottery workshops (see socialCategoryCatalog.js).
  'Factory-Plate': {
    displayName: 'Atelier de plats',
    construction: { price: 40, category: 'industry' },
    employment: { sector: 3, workerNeed: 2, requiredSkill: 'artisanat', pollution: 2 },
    resourceRoles: [{
      role: 'producer',
      categories: ['plate'],
      // 2 in the first month, x5 in the second: 10 every two months, sold once complete.
      ...twoMonthCycle({ first: 'shaping', second: 'firing', base: 2, factor: 5 }),
    }],
  },
  'Factory-Pot': {
    displayName: 'Atelier de pots',
    construction: { price: 55, category: 'industry' },
    employment: { sector: 3, workerNeed: 2, requiredSkill: 'artisanat', pollution: 2 },
    resourceRoles: [{
      role: 'producer',
      categories: ['pot'],
      // 2 in the first month, x5 in the second: 10 every two months, sold once complete.
      ...twoMonthCycle({ first: 'shaping', second: 'firing', base: 2, factor: 5 }),
      // Households' own goods first; the decorating business (House-Red) only gets what is left over.
      clients: ['Market-Stall-Red', 'House-Red'],
    }],
  },
  'Factory-Amphora': {
    displayName: 'Atelier d\'amphores',
    construction: { price: 70, category: 'industry' },
    employment: { sector: 3, workerNeed: 2, requiredSkill: 'artisanat', pollution: 2 },
    resourceRoles: [{
      role: 'producer',
      categories: ['amphora'],
      // 2 in the first month, x5 in the second: 10 every two months, sold once complete.
      ...twoMonthCycle({ first: 'shaping', second: 'firing', base: 2, factor: 5 }),
    }],
  },

  // Lighting workshops: two more producers of the same shape as the pottery workshops — one good each, a
  // two-month cycle, sold to a warehouse. What they make lights the houses (see HOUSE_LIGHT_CONSUMER).
  'Factory-Oil': {
    displayName: 'Huilerie',
    placementNotice: true,
    construction: { price: 50, category: 'industry' },
    employment: { sector: 3, workerNeed: 2, requiredSkill: 'artisanat', pollution: 1 },
    resourceRoles: [{
      role: 'producer',
      categories: ['oil'],
      // A recipe: pressing takes 10 olives from a warehouse in range (and waits for them if they are late);
      // settling multiplies: 10 oil every two months, sold once complete.
      ...twoMonthCycle({
        first: 'pressing',
        second: 'settling',
        base: 2,
        factor: 5,
        inputs: [{ category: 'olive', amount: 10, from: { role: 'hub', range: WAREHOUSE_RANGE } }],
      }),
      // Households' own lighting first; the cake business (House-Red) only gets what is left over.
      clients: ['Market-Stall-Red', 'House-Red'],
    }],
  },
  'Factory-Candle': {
    displayName: 'Chandellerie',
    construction: { price: 60, category: 'industry' },
    employment: { sector: 3, workerNeed: 2, requiredSkill: 'artisanat-specialise' /* a chain opened at level 3 */, pollution: 1 },
    resourceRoles: [{
      role: 'producer',
      categories: ['candle'],
      ...twoMonthCycle({ first: 'melting', second: 'moulding', base: 2, factor: 5 }),
    }],
  },

  // Raw-material producer (2026-09-23): the first building whose output comes from
  // the map itself. `source` is the whole mechanism — it works only while `range`
  // tiles around it hold a natural resource of that kind (trees are 'wood', see
  // natureEconomy.js), each month's production fells `consume` of them, and the
  // same range gates its placement. Retune or reuse it for any natural resource.
  //
  // Two entries of the same producer that differ in name and in whom its wood goes to (`clients`, which the player
  // can reorder or stop in the Clients tab): the lumberjack is the households' fuel, the industrial one is for
  // workshops. Same mesh and footprint (see buildingAssets.js / buildingFootprint.js).
  // The lumberjack's wood goes to the warehouse each month, and only the markets draw it from there (their heat
  // distributor, HEAT_GOODS) to sell it on to the houses: never to a workshop or to a house's own business.
  'Lumberjack': lumberjack({
    displayName: 'Bûcheron',
    clients: ['Market-Stall-Red'],
    clientsOnly: true,
    pollution: 1,
  }),
  'Lumberjack-Industry': lumberjack({
    displayName: 'Bûcheron industriel',
    // One of the chains opened at level 3 (specialised crafts).
    requiredSkill: 'artisanat-specialise',
    clients: ['Factory-Furniture', 'Market-Stall-Red', 'House-Blue'],
    pollution: 2,
  }),

  // The mine: draws stone, iron and gold out of the rocks around it, each a producer entry of its own (a producer may have several outputs). What a rock holds is
  // declared with its piece (naturePropCatalog.js); the mine takes `amount` a month of each from the stocks of the rocks in range, and a rock left with nothing
  // goes (see ProduceResource `source.draw`). Sold to a warehouse; the merchants export all three, the artisans set the gold into their pots and plates.
  'Mine': {
    displayName: 'Mine',
    placementNotice: true,
    construction: { price: 90, category: 'industry' },
    employment: { sector: 3, workerNeed: 3, requiredSkill: 'artisanat-specialise', pollution: 3 },
    resourceRoles: [
      { resource: 'rock', amount: 8, clients: ['House-Blue'] },
      { resource: 'iron', amount: 4, clients: ['House-Blue'] },
      { resource: 'gold', amount: 2, clients: ['House-Red', 'House-Blue'] },
    ].map(({ resource, amount, clients }) => ({
      role: 'producer',
      categories: [resource],
      schedule: { unit: 'always' },
      amount,
      source: { resource, range: 6, draw: true },
      clients,
      // No `field`: the lock is kept per good (a dedicated field would hold only one of the three)
      periodLock: { unit: 'month' },
    })),
  },

  // Network provider: what the savants' business runs on (see SAVANT_ACTIVITY_ROLES). Produces from nothing but
  // labour, exactly like the pottery workshops — the player reads its output as "network access"; the catalog
  // reads it as an ordinary good sold to a warehouse.
  'Factory-Network': {
    displayName: 'Fournisseur d\'accès',
    placementNotice: true,
    construction: { price: 55, category: 'industry' },
    employment: { sector: 3, workerNeed: 2, requiredSkill: 'telecoms' },
    resourceRoles: [{
      role: 'producer',
      categories: ['bandwidth'],
      // Bandwidth is a stored good: the warehouse collects it automatically. No clients override needed.
      ...twoMonthCycle({ first: 'installing', second: 'broadcasting', base: 2, factor: 5 }),
    }],
  },

  // Furniture workshop (2026-09-23): a recipe — it turns wood into furniture. Its `inputs[].from` says
  // where the wood comes from: a hub (warehouse) within range that holds it, nearest first. With no wood
  // there, it idles and runs again as soon as some arrives. Retune the ratio or the range here.
  // The construction company: the yard where the materials are left and the builders clock in. Its posts are the organisers' (`workerNeed`), always open, and the
  // builders', as many as the open sites ask for (`siteCrews`; the rule is DepotStaffingPolicy.js). It sells its work to the city (docs/gameplay/CONSTRUCTION_SITES.md).
  BuildersYard: {
    displayName: 'Dépôt de chantier',
    construction: { price: 30, category: 'industry' },
    employment: {
      sector: 3,
      // The organisers while there are sites; one keeps the yard when there is none. The builders come on top, as many as the sites take.
      workerNeed: 2,
      permanentPosts: 1,
      foundingPosts: 4,
      requiredSkill: 'construction-simple',
      pollution: 1,
      siteCrews: {
        // The yard is at the highest level whose organisers can be found in the city. Without an organiser at work, none of its sites moves.
        levels: [
          { level: 1, organiserSkill: 'construction-simple', builderSkills: ['construction-simple'] },
          { level: 2, organiserSkill: 'btp', builderSkills: ['construction-simple', 'btp'] },
        ],
        // The most builders of one trade a yard hires, whatever the sites ask for.
        maxBuildersPerSkill: 12,
        // What the organisers keep in the yard, taken from the map around it, and the units each brings in a day.
        yardGoods: { rock: 30, wood: 30 },
        unitsPerOrganiser: 2,
      },
    },
    accounting: { maintenance: 2 },
  },
  'Factory-Furniture': {
    displayName: 'Atelier de meubles',
    placementNotice: true,
    construction: { price: 60, category: 'industry' },
    employment: { sector: 3, workerNeed: 2, requiredSkill: 'artisanat', pollution: 2 },
    resourceRoles: [{
      role: 'producer',
      categories: ['furniture'],
      // Cutting takes the wood (from a warehouse in range) and waits for it if it is late; assembling
      // multiplies: 10 furniture every two months for 10 wood, sold once complete.
      ...twoMonthCycle({
        first: 'cutting',
        second: 'assembling',
        base: 2,
        factor: 5,
        inputs: [{ category: 'wood', amount: 10, from: { role: 'hub', range: WAREHOUSE_RANGE } }],
      }),
    }],
  },

  // Trade warehouse (2026-09-27): a classic hub — same collector mechanism as the regular warehouse,
  // just scoped to deal goods only. Merchant houses reach it exactly like they reach any other hub,
  // through the normal producer→hub routing (now instance-priority aware, see ClientInstancePriority).
  // Several may be placed; each collects and fills independently (a deliberate capacity limit).
  'TradeWarehouse': {
    displayName: 'Entrepôt commercial',
    construction: { price: 120, category: 'industry' },
    // The merchants' own trade: its handlers have the 'negoce' skill, which the merchants hold from their first level (the regular warehouse keeps 'manutention', their second).
    employment: { sector: 2, workerNeed: 4, requiredSkill: 'negoce' },
    accounting: { maintenance: 5 },
    resourceRoles: [
      {
        role: 'collector',
        // Infinity for now (2026-09-27), like ACTIVITY_RANGE: the merchants' pot décoré/wood/book deals
        // were dying in the merchant house's own stock whenever a TradeWarehouse sat further than
        // WAREHOUSE_RANGE away — CollectResourceToHub gates collection on this range city-wide, not
        // just for display. Revisit once trade placement is actually being tuned for distance.
        range: Infinity,
        categories: [...MERCHANT_ACTIVITY_GOODS, ...MERCHANT_IMPORT_DEAL_GOODS],
        totalKey: GOODS_TOTAL_KEY,
        schedule: { unit: 'always' },
      },
      {
        role: 'hub',
        categories: [...MERCHANT_ACTIVITY_GOODS, ...MERCHANT_IMPORT_DEAL_GOODS, ...IMPORTED_GOODS],
        // Three things in one stock, told apart on the one plan of the hub: the goods bought to be sold abroad, the deals to buy from abroad
        // (agreements, not goods yet), and the goods that really arrived.
        storageViews: [
          { id: 'export', label: "Accords d'export", categories: [...MERCHANT_ACTIVITY_GOODS] },
          { id: 'importDeals', label: "Accords d'import", note: 'Biens en devenir : l’accord est conclu, ils prendront ces places en arrivant d’une autre ville.', categories: [...MERCHANT_IMPORT_DEAL_GOODS] },
          { id: 'import', label: 'Biens importés', categories: [...IMPORTED_GOODS] },
        ],
        totalKey: GOODS_TOTAL_KEY,
        maxStock: WAREHOUSE_MAX_STOCK,
        emptyRate: HUB_EMPTY_RATE,
        // No hubLink: nothing distributes deal goods onward to markets, so it takes no distributor link.
        // It buys the merchants' deals and the imports to pass them on abroad: its sales are not in the journal's sales, so its credit is not measured by them.
        unlimitedSupplierCredit: true,
      },
    ],
  },

  'Warehouse': {
    displayName: 'Entrepôt',
    construction: { price: 80, category: 'industry' },
    // Handling goods is trade work, run by the merchants like the market: 4 workers with the 'manutention'
    // skill, which the merchants hold (from their second tier). A skill of its own, so the labour priorities
    // rank storage apart from selling.
    employment: { sector: 2, workerNeed: 4, requiredSkill: 'manutention' },
    accounting: { maintenance: 4 },
    resourceRoles: [
      {
        role: 'collector',
        categories: [...STORED_GOODS],
        totalKey: GOODS_TOTAL_KEY,
        range: WAREHOUSE_RANGE,
        schedule: { unit: 'always' },
      },
      {
        role: 'hub',
        categories: [...STORED_GOODS],
        totalKey: GOODS_TOTAL_KEY,
        emptyRate: HUB_EMPTY_RATE,
        maxStock: WAREHOUSE_MAX_STOCK,
        shelfLifeFactor: WAREHOUSE_SHELF_LIFE_FACTOR,
        hubLink: { linksField: 'linkedDistributors', linkTargetIdField: 'distributorId', allocationField: 'allocatedStocks' },
      },
    ],
  },

  // Industry
  'Windmill-001': {
    displayName: 'Grenier',
    construction: { price: 50, category: 'industry' },
    // One storekeeper opens it; the others come as the hamlet grows.
    employment: { sector: 2, workerNeed: 4, permanentPosts: 1, inhabitantsPerPost: 50, requiredSkill: 'stockage-alimentaire' },
    accounting: { maintenance: 4 },
    // No `range` on 'collector': today it collects city-wide (matches
    // RunHubSurplusCycle passing every source, unfiltered by distance).
    // A future resource can cap this with a range; food doesn't today.
    resourceRoles: [
      {
        role: 'collector',
        categories: [...SUPPLIED_GOODS],
        totalKey: DIET_TOTAL_KEY,
        // No `schedule`: the granary collects in the months the crops it collects are sold in (their `sale` windows, see getCollectionSchedule).
      },
      {
        role: 'hub',
        categories: [...SUPPLIED_GOODS],
        totalKey: DIET_TOTAL_KEY,
        emptyRate: HUB_EMPTY_RATE,
        maxStock: HUB_MAX_STOCK,
        shelfLifeFactor: GRANARY_SHELF_LIFE_FACTOR,
        hubLink: { linksField: 'linkedDistributors', linkTargetIdField: 'distributorId', allocationField: 'allocatedStocks' },
      },
    ],
  },

  // Markets: one placeable market. requiredSkill: 'vente-alimentaire' (merchants' tier-1 skill).
  'Market-Stall-Red': {
    placementNotice: true,
    displayName: 'Marché',
    construction: { price: 10, category: 'markets' },
    employment: { sector: 2, workerNeed: 2, permanentPosts: 1, inhabitantsPerPost: 60, requiredSkill: 'vente-alimentaire' },
    // Unlimited reach (2026-09-11, same reasoning as the water tank below) — a
    // debugging aid so a house's food access is never confounded by tile
    // distance while chasing other bugs; `placementRequires`'s hub range
    // just below is a DIFFERENT mechanic (construction placement gating,
    // not service reach) and is deliberately left untouched.
    resourceRoles: MARKET_RESOURCE_ROLES,
    placementRequires: MARKET_PLACEMENT_REQUIRES,
  },

  // Bank (2026-10-08): a merchants' workplace that produces and stores nothing — it holds and lends money,
  // not goods, so it declares no `resourceRoles` at all (confirmed safe: nothing else in the catalog reads
  // `resourceRoles` to decide whether a type can be built, employed or placed; it only drives the
  // collection/distribution cycle, which a bank has no part in). Its workers hold the 'finance' skill
  // (merchants' tier 2, alongside 'vente-alimentaire' — see socialCategoryCatalog.js), and
  // ProducerChargePolicy.js's isLucrativeBuilding learns to treat a 'finance' requiredSkill
  // as lucrative the same way a resourceRole does, since this building has none to read.
  // One bank per hamlet: a house's savings, the city's loans and the lender are read from "the" bank of the hamlet (findBankBuildingId). Several banks
  // need a choice of bank first (whose savings, which lender), so the construction is greyed once one stands.
  'Bank': {
    displayName: 'Banque',
    construction: { price: 150, category: 'markets' },
    employment: { sector: 2, workerNeed: 3, requiredSkill: 'finance' },
    accounting: { maintenance: 6 },
    maxPerHamlet: 1,
  },

  // The insurance building (see docs/plan/assurances.plan.md): a merchants' workplace (the 'assurance' skill, tier 2 of their houses) that holds no goods and,
  // like the bank, declares no `resourceRoles` and is a company by its skill (ProducerChargePolicy.js). One building is one company of INSURANCE_COMPANIES,
  // chosen when it is placed; the construction is greyed once every company stands (`maxPerHamlet`).
  'Insurance': {
    displayName: 'Assurances',
    construction: { price: 140, category: 'markets' },
    employment: { sector: 2, workerNeed: 3, requiredSkill: 'assurance' },
    accounting: { maintenance: 6 },
    companies: INSURANCE_COMPANIES,
    maxPerHamlet: INSURANCE_COMPANIES.length,
    // An insurer that cannot pay its debts for the grace months in a row is liquidated and demolished (LiquidateInsolventCompanies.js).
    liquidatedWhenInsolvent: true,
  },

  // Central bank: the state's institution of money (the policy rate, the refinancing of the bank, later the liquidity ratio and the crisis operations).
  // It produces and stores nothing and is no company: no wages, no profit. Its two posts are filled by APPOINTMENT (`appointed`): the administrators' house
  // names two of its residents, who are no part of the labour market and stay paid by the city like the other administrators. One per hamlet.
  'CentralBank': {
    displayName: 'Banque centrale',
    construction: { price: 200, category: 'public' },
    employment: { sector: 6, workerNeed: 2, requiredSkill: 'banque-centrale', appointed: true },
    accounting: { maintenance: 8 },
    maxPerHamlet: 1,
  },

  // Water tank: it draws water from the ground of the land (its reservoir) and distributes it straight to the houses,
  // like a market sells food, into each house's own WATER_CONSUMER need. Sector 6 (Services Publics) — savants' workplace,
  // staffed by the `hydraulique` skill their houses hold from the start (a level-1 house needs water to evolve).
  WaterTank: {
    displayName: 'Citerne',
    construction: { price: 60, category: 'public' },
    employment: { sector: 6, workerNeed: 2, requiredSkill: 'hydraulique' },
    resourceRoles: [
      {
        role: 'producer',
        categories: ['water'],
        schedule: { unit: 'always' },
        amount: WATER_TANK_M3_PER_MONTH,
        periodLock: { field: 'lastWaterProductionMonth', unit: 'month' },
        // Never reaches a hub: its own 'distributor' role below hands it straight to the houses.
        deliversTo: 'house',
      },
      {
        role: 'distributor',
        categories: ['water'],
        // Every road-connected house of the map, whatever the tile distance (`isWithinRange` is a plain `<=`).
        range: Infinity,
        schedule: { unit: 'always' },
        // One month of the reservoir buffers the two roles; ConsumeResource drains it from the house side.
        maxStock: WATER_TANK_M3_PER_MONTH,
      },
    ],
  },

  // Service layers (2026-09-08) — same 'flag'-distributor pattern as
  // the water tank's 'water'. Grouped into 3 conceptual layers (education/medical/
  // entertainment — see contexts/housing/docs/service-coverage.md), but
  // each building distributes its OWN category (not a shared per-layer
  // one): the tier ladder needs to tell "a doctor visited" apart from "a
  // public bath is nearby" apart from "a hospital exists", so each gets its
  // own coverage flag. A future building that's truly interchangeable with
  // an existing one (e.g. a second small school) can still share its
  // category — sharing is a per-building catalog choice, not a layer rule.
  // Which category(ies) a house tier actually requires is a
  // socialCategoryCatalog.js decision, not decided here — a tier can
  // require more than one category at once (e.g. 'pub' AND 'school'),
  // that's just two requirement entries, nothing special about this catalog.
  // Meshes borrowed from Kenney's commercial/industrial city kits — see
  // presentation/three/assets/buildingAssets.js for the id/mesh bridge
  // (this economy id is the one stable "game id"; the Kenney mesh id behind
  // it can be swapped freely without touching this file).
  //
  // requiredSkill (2026-09-10) — every service building below is wired to
  // one of scholars' service skills (medical/education/
  // entertainment/hospitality — see socialCategoryCatalog.js), matching
  // `eligibleSectors: [6]` for that group. Where two buildings cover the
  // same need at different scale (Doctor/Hospital, Cinema/Theatre), the bigger
  // one requires the skill's level-2 grant — unless it gates a house tier (School).
  //
  // range: Infinity (2026-09-11, same reasoning as the tank/Market above) —
  // a debugging aid: with distance never a confound, a house failing to
  // reach a tier or hold a skill is provably a REAL bug (allocation order,
  // a missing skill grant, ...), not just "too far from the service." Once
  // gameplay balancing starts, these can get real per-building ranges back
  // one at a time.
  // School gates tier 5 (`serviceCoverage: 'school'`), and a distributor only serves
  // while staffed — so, like Doctor and Cinema (the other tier gates), it needs the
  // skill's level 1, which scholars get at tier 4, one tier AHEAD of the gate. A
  // `requiredSkillLevel: 2` here (granted only from tier 5) deadlocked the ladder:
  // no house could reach tier 5 without a running School, and none could staff it
  // before tier 5. Only buildings that gate NO tier (Hospital, Theatre) take the
  // level-2 grant — see tests/shared/population/serviceStaffingReadiness.test.js.
  // The primary school: the savants' first-tier service. No tier asks for it (nothing gates on it), but it gives the six inhabitants of a first-tier house their
  // third workplace beside the water tank and the dispensary, and it counts for the education of the hamlet (see DevelopmentCatalog.js). Its skill, `instruction`,
  // is granted by the savants' first tier alone.
  PrimarySchool: {
    displayName: 'École primaire',
    construction: { price: 45, category: 'public' },
    employment: { sector: 6, workerNeed: 2, requiredSkill: 'instruction' },
    resourceRoles: [{ role: 'distributor', categories: ['primarySchool'], range: Infinity, schedule: { unit: 'always' }, consumption: 'flag' }],
  },
  School: {
    displayName: 'Collège-Lycée',
    construction: { price: 90, category: 'public' },
    employment: { sector: 6, workerNeed: 3, requiredSkill: 'education' },
    resourceRoles: [{ role: 'distributor', categories: ['school'], range: Infinity, schedule: { unit: 'always' }, consumption: 'flag' }],
  },
  Library: {
    displayName: 'Bibliothèque',
    construction: { price: 50, category: 'public' },
    employment: { sector: 6, workerNeed: 2, requiredSkill: 'education' },
    resourceRoles: [{ role: 'distributor', categories: ['library'], range: Infinity, schedule: { unit: 'always' }, consumption: 'flag' }],
  },
  Doctor: {
    displayName: 'Cabinet médical',
    construction: { price: 55, category: 'public' },
    employment: { sector: 6, workerNeed: 2, requiredSkill: 'medecine-proximite' },
    // A visit reaches the inhabitants its staff can look after (the prevention visit and, one day, care share this capacity); when it cannot
    // reach every house, the lowest health is served first (see HealthFactorCatalog.js for what the visit gives).
    resourceRoles: [{ role: 'distributor', categories: ['doctor'], range: Infinity, schedule: { unit: 'always' }, consumption: 'flag', capacity: { inhabitantsPerWorker: 40, serveFirst: 'lowestHealth' } }],
  },
  Hospital: {
    displayName: 'Hôpital',
    construction: { price: 140, category: 'public' },
    employment: { sector: 6, workerNeed: 4, requiredSkill: 'medecine-hospitaliere' },
    resourceRoles: [{ role: 'distributor', categories: ['hospital'], range: Infinity, schedule: { unit: 'always' }, consumption: 'flag', capacity: { inhabitantsPerWorker: 30, serveFirst: 'lowestHealth' } }],
  },
  Theatre: {
    displayName: 'Théâtre',
    construction: { price: 130, category: 'public' },
    employment: { sector: 6, workerNeed: 4, requiredSkill: 'arts-scene' },
    resourceRoles: [{ role: 'distributor', categories: ['theatre'], range: Infinity, schedule: { unit: 'always' }, consumption: 'flag' }],
  },
  Cinema: {
    displayName: 'Cinéma',
    construction: { price: 95, category: 'public' },
    employment: { sector: 6, workerNeed: 3, requiredSkill: 'entertainment' },
    resourceRoles: [{ role: 'distributor', categories: ['cinema'], range: Infinity, schedule: { unit: 'always' }, consumption: 'flag' }],
  },
  // The café-restaurant (the former Taverne; its id and category stay `Pub`/`pub`) — the merchants' trade of hospitality.
  Pub: {
    displayName: 'Café-restaurant',
    construction: { price: 45, category: 'public' },
    employment: { sector: 2, workerNeed: 2, requiredSkill: 'hospitality' },
    resourceRoles: [{ role: 'distributor', categories: ['pub'], range: Infinity, schedule: { unit: 'always' }, consumption: 'flag' }],
  },
  // Fire and police: coverage services of the savants, from the second and third level.
  FireStation: {
    displayName: 'Caserne de pompiers',
    construction: { price: 100, category: 'public' },
    employment: { sector: 6, workerNeed: 3, requiredSkill: 'incendie' },
    resourceRoles: [{ role: 'distributor', categories: ['fire'], range: Infinity, schedule: { unit: 'always' }, consumption: 'flag' }],
  },
  PoliceStation: {
    displayName: 'Poste de police',
    construction: { price: 90, category: 'public' },
    employment: { sector: 6, workerNeed: 3, requiredSkill: 'securite' },
    resourceRoles: [{ role: 'distributor', categories: ['police'], range: Infinity, schedule: { unit: 'always' }, consumption: 'flag' }],
  },
  // The two power plants: the artisans' energy industry (sector 3), one on coal, one on petrol.
  CoalPlant: energyPlant({ displayName: 'Centrale à charbon', fuel: 'coal', fuelPerMonth: 4, price: 110, maintenance: 5, pollution: 3 }),
  PetrolPlant: energyPlant({ displayName: 'Centrale à pétrole', fuel: 'petrol', fuelPerMonth: 2, price: 120, maintenance: 5, pollution: 2 }),
  // The nuclear plant: four times a fossil plant's output from two drums of imported uranium a month, at the price of a big
  // site and a trained crew (level 2 of the energy skill, which the level-3 houses grant).
  NuclearPlant: energyPlant({ displayName: 'Centrale nucléaire', fuel: 'uranium', fuelPerMonth: 2, price: 600, maintenance: 25, mwhPerMonth: 480, workerNeed: 8, requiredSkill: 'energie-nucleaire', pollution: 1 }),
};

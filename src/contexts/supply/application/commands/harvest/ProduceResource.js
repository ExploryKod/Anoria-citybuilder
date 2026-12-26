import { isOperational, staffedAmountOf, staffingShare } from '../../../domain/policies/OperationalGatePolicy.js';
import { BASIS_POINTS, roundQuotient, toBasisPoints } from '../../../../../shared/money/fixedPoint.js';
import {
  addCategoryAmount,
  getCategoryAmount,
  takeCategoryAmount,
} from '../../../domain/value-objects/ResourceStock.js';
import { matchesSchedule } from '../../../domain/policies/ResourceSchedulePolicy.js';
import { isLockedForPeriod, buildLockUpdate } from '../../../domain/policies/PeriodLockPolicy.js';
import { getResourceRoles, getCategoriesForRole, getTotalKeyForRole, stockShapeFor } from '../../../domain/policies/ResourceRolePolicy.js';
import {
  findNaturalSourcesInRange,
  isWithinRange,
  manhattanDistance,
} from '../../../domain/policies/ResourceRangePolicy.js';
import { getDaysPerMonth } from '../../../../../config/events.js';
import { getBuildingDefinition } from '../../../../../shared/building-catalog/buildingCatalog.js';
import { firstHarvestYearOf } from '../../../../../shared/building-catalog/openPosts.js';
import { getMaxStockForBuilding } from '../../../../../shared/building-catalog/resourceRoleQueries.js';
import { tickPerfEnabled } from '../../../../../core/diagnostics/tickPerf.js';
import { hasMakers } from '../../../../../shared/building-identity/houseLevel.js';
import { compareIds } from '../../../../../shared/ordering/compareIds.js';

/** Measurement only: a production slower than this is detailed in the console (`[tick-perf] produce …`). */
const SLOW_PRODUCTION_MS = 20;

/**
 * Command: a building produces resource units into its own stock, gated by
 * each of its 'producer' entries' declarative `schedule` and `periodLock`
 * (see buildingEconomy.js / ResourceSchedulePolicy.js / PeriodLockPolicy.js).
 * Fully resource-agnostic — every fact about WHAT is produced, HOW MUCH,
 * WHEN, and the once-per-period lock comes from the building's own catalog
 * entries; this command never names a resource or a lock field itself.
 *
 * A simple entry makes what the staff makes: its amount times the workers present over the workers needed (`staffingShare`), the inputs of a transformation
 * scaled with it. A `cycle` entry is still all or nothing: a chain with one worker present runs as with all of them.
 *
 * A building can hold several 'producer' entries (a house that gathers, a
 * workshop with two outputs); each is evaluated independently. Three catalog
 * facts refine an entry:
 *   - `scale: 'building' | 'population'` — an entry declaring `scale` belongs
 *     to inhabitants: it needs at least one, and `'population'` multiplies
 *     `amount` by their number (`'building'` = flat amount per building).
 *   - `requiresOperational: false` — lifts the road/staffing gate.
 *   - `inputs: [{ category, amount }]` — makes the entry a TRANSFORMATION
 *     rather than a source: it first takes those goods from the building's
 *     own stock, and produces nothing at all unless every one of them is
 *     there (a workshop idles without its raw material instead of
 *     half-producing). Which good, how much, and what it becomes are all
 *     catalog facts; this command still names none of them. An input with a
 *     `when` is only asked in the months it names (the fodder of the winter). While one is missing,
 *     `activityShortfall[category]` says so, as for a `cycle`. An input with
 *     `from: { role, range }` is not read from the building's own stock but
 *     drawn from the nearest working buildings of that role (a warehouse hub)
 *     within `range` that hold the good, taken only once every input is there.
 *   - `cycle: [steps]` — the entry is a CHAIN of steps instead of one production. Each step is
 *     `{ id, when, amount | factor, inputs?, missed?, wait? }`: the first sets a base (`amount`), each
 *     next one multiplies the running value (`factor`), and the product is credited to the stock only
 *     when the last step is done. A step is done at the first working tick of its `when` window (an
 *     unstaffed building or a missing input cannot do it). A missed window multiplies by `missed`
 *     (0 voids the cycle, 1 ignores the step, in between degrades it); with `wait: true` the step can
 *     still be done after its window instead. Nothing in it names a good, a season or a building. While a
 *     step with `inputs` is waiting on one because the building could not get it (staffed and connected, the
 *     input just is not there), `activityShortfall[category]` on the building row says so — a live state, read
 *     fresh every tick, not a one-off event: it clears itself the moment the step gets what it needs. The last
 *     time a step's inputs WERE taken, `activityInputs[category]` keeps what was taken, per good — how much
 *     was needed is never stored: it is read straight from this same catalog entry when it is shown.
 *   - `requiresOpenDeal: true` — the entry makes a deal for a trade, so it runs only while the trade context says one
 *     is open for its good (`dealGate.isOpen(category)`): no city to deal with, nothing made. A gate that was never
 *     given throws, it never lets the entry through.
 *   - `source: { resource, range, consume | draw }` — makes the entry a RAW-MATERIAL
 *     producer: it works only while enough natural resources of that kind lie
 *     within `range` tiles, and each production uses `consume` of them up
 *     (the nearest ones, removed from the game). With `draw: true` the entry
 *     instead takes its `amount` out of the stocks of the sources in range (a
 *     rock holds stone, iron, gold), and a source left with nothing is removed.
 *     No natural resource is named here. The player's "no resource" warning is not stored: it is derived
 *     from the same rule (see listNoResourceBuildingIds in createSupplyContext).
 * An entry with a `totalKey` writes through the full set of categories
 * filed under that aggregate, so the aggregate stays consistent and the
 * building's other goods are untouched.
 */
export class ProduceResource {
  /**
   * @param {import('../../ports/SupplyBuildingRepository.js').SupplyBuildingRepository} supplyBuildingRepository
   * @param {{ removeBuilding?: (params: { instanceId: string }) => Promise<unknown> }} [deps]
   *   `removeBuilding` deletes a used-up natural resource from the game (Parcels owns
   *   building removal, so Supply is handed it rather than reaching into it).
   *   `hubServing` says how much of a hub's goods this building may draw (see HubServing).
   */
  constructor(supplyBuildingRepository, { removeBuilding, hubServing, dealGate, recordInputPurchase, yieldFactors } = {}) {
    this.supplyBuildingRepository = supplyBuildingRepository;
    /**
     * What can move an entry's yield, by the name a catalog entry declares (`yieldFactor: 'climate'`): each is given the good and the period and answers the multiplier of the
     * yield. The command knows none of them (the climate is the composition's to give); an entry that names one nobody gave throws.
     * @type {Readonly<Record<string, (params: { category: string, period: object }) => Promise<number>>>}
     */
    this.yieldFactors = yieldFactors ?? {};
    /**
     * What a building draws from a hub for a recipe is bought from it: the supply logs each draw as a sale (hub → building)
     * at the hub's price, and the month's settlement turns it into the two accounts' lines. Without it, inputs would be free.
     * @type {((purchase: { period: object, buyerId: string, hubId: string, category: string, quantity: number }) => Promise<void>) | null}
     */
    this.recordInputPurchase = recordInputPurchase ?? null;
    /** @type {{ isOpen: (category: string) => Promise<boolean> } | null} */
    this.dealGate = dealGate ?? null;
    this.removeBuilding = removeBuilding ?? null;
    // How a hub serves a recipe drawing on it, among the other clients of the same goods.
    this.hubServing = hubServing;
  }

  /** Measurement only (`[tick-perf]`): the milliseconds the building being produced spent in each phase, or null when nothing is measured. */
  #phaseMs = null;

  /** Runs `work` and files its duration under `phase` (measurement only; nested phases each count their own time, so their sum can exceed the total). */
  async #timed(phase, work) {
    if (!this.#phaseMs) return work();
    const startedAt = performance.now();
    try {
      return await work();
    } finally {
      this.#phaseMs[phase] = (this.#phaseMs[phase] ?? 0) + performance.now() - startedAt;
    }
  }


  /**
   * Takes `amount` of `resource` from the nearest sources, one after the other, out of what each of them holds (their record's stocks). A source that holds
   * nothing at all any more (every deposit of the piece spent) is used up: it leaves the game, as a tree does.
   */
  async #drawFromSources(sources, resource, amount) {
    let left = amount;
    for (const source of sources) {
      if (left <= 0) break;
      const held = source.stocks?.[resource] ?? 0;
      const taken = Math.min(held, left);
      if (taken <= 0) continue;
      left -= taken;
      const stocks = { ...source.stocks, [resource]: held - taken };
      await this.supplyBuildingRepository.updateBuildingFields(source.id, { stocks });
      if (Object.values(stocks).every((value) => !(value > 0))) {
        await this.removeBuilding?.({ instanceId: source.id });
      }
    }
  }

  /**
   * Where an input declared with `from` would be drawn from: the nearest working buildings of that role
   * within range holding the good, as `[{ holderId, category, amount }]`, or null when together they
   * cannot cover `need`. Nothing is taken here — the caller commits once every input is covered.
   */
  async #planDraw(building, input, need, turn) {
    const { role, range = Infinity } = input.from;
    const holders = (await this.supplyBuildingRepository.findByResourceRole(role, input.category))
      .filter(
        (holder) =>
          holder.id !== building.id &&
          holder.x != null &&
          holder.y != null &&
          isWithinRange(building, holder, range) &&
          isOperational({
            type: holder.type,
            roadCount: holder.roadCount,
            worker: holder.worker,
            workerNeed: holder.workerNeed,
          })
      )
      .sort(
        (a, b) => manhattanDistance(building, a) - manhattanDistance(building, b) || compareIds(a.id, b.id)
      );

    // Ask the nearest holder: what this recipe wants is remembered there, so a client ranked below it does not
    // take the stock from under it (and what it gets is added when it is taken).
    if (holders[0]) {
      await this.hubServing.recordDemand({ hubId: holders[0].id, category: input.category, client: building.id, turn, wanted: need, served: 0 });
    }

    const draws = [];
    let left = need;
    for (const holder of holders) {
      const amount = Math.min(await this.hubServing.availableTo(holder, input.category, building.id, turn), left);
      if (amount <= 0) continue;
      draws.push({ holderId: holder.id, category: input.category, amount });
      left -= amount;
      if (left <= 0) break;
    }
    return left <= 0 ? draws : null;
  }

  /**
   * Plan a set of recipe inputs: own-stock ones are checked in place, `from` ones drawn from holders in
   * range. All or nothing; nothing is taken here.
   * @returns {Promise<{ missing: boolean, ownInputs: object[], draws: object[] }>}
   */
  async #planInputs(building, inputs, need, turn) {
    const ownInputs = inputs.filter((input) => !input.from);
    const draws = [];
    let missing = ownInputs.some((input) => getCategoryAmount(building.stocks, input.category) < need(input));
    for (const input of inputs.filter((candidate) => candidate.from)) {
      if (missing) break;
      const plan = await this.#planDraw(building, input, need(input), turn);
      if (plan) draws.push(...plan);
      else missing = true;
    }
    return { missing, ownInputs, draws };
  }

  /** Take what #planInputs planned; returns the building's stock without its own inputs. */
  async #takeInputs(building, plan, need, period) {
    const turn = period?.turn ?? 0;
    for (const draw of plan.draws) {
      if (!this.recordInputPurchase) throw new Error(`[supply] ${building.id} draws ${draw.category} from a hub but ProduceResource has no recordInputPurchase: inputs would be free`);
      const holder = await this.supplyBuildingRepository.findById(draw.holderId);
      await this.hubServing.take({ hubId: draw.holderId, category: draw.category, client: building.id, amount: draw.amount, turn });
      await this.hubServing.recordDemand({ hubId: draw.holderId, category: draw.category, client: building.id, turn, wanted: 0, served: draw.amount });
      await this.recordInputPurchase({ period, buyerId: building.id, hubId: draw.holderId, category: draw.category, quantity: draw.amount });
      // The holder's stock is written under the aggregate ITS role files the good under.
      const categories = getCategoriesForRole(holder.type, 'hub', draw.category);
      const totalKey = getTotalKeyForRole(holder.type, 'hub', draw.category);
      await this.supplyBuildingRepository.saveStocks(draw.holderId, {
        ...holder.stocks,
        ...takeCategoryAmount(holder.stocks, draw.category, draw.amount, categories, totalKey),
      });
    }
    let nextStock = building.stocks;
    for (const input of plan.ownInputs) {
      const shape = stockShapeFor(input.category);
      nextStock = {
        ...nextStock,
        ...takeCategoryAmount(nextStock, input.category, need(input), shape.categories, shape.totalKey),
      };
    }
    return nextStock;
  }

  /**
   * Advance a `cycle` entry by whatever this tick allows, and credit the finished product.
   * The state (`cycleState[category]`) is `{ index, value, opened }`: the step awaited, the running
   * product, and whether that step's window has been seen since the previous step was done.
   * @returns {Promise<{ building: object, credited: number }>}
   */
  async #advanceCycle(building, entry, category, period) {
    const steps = entry.cycle;
    const previous = building.cycleState?.[category];
    let state = { index: previous?.index ?? 0, value: previous?.value ?? 0, opened: previous?.opened === true };
    let credited = 0;
    let stock = building.stocks;
    // Live state, not a monthly event like a failed sale: is this recipe CURRENTLY stuck on its own input
    // (a shortage on the buyer's side, not the road/staff gate, which already has its own icon).
    let shortfall = building.activityShortfall?.[category] === true;
    // What a recipe's own inputs took the last time a step succeeded ({ year, monthIndex, takenByCategory }) —
    // "besoin" per material is read straight from the catalog step at display time, so only "consommé" is kept.
    let inputsTaken = building.activityInputs?.[category] ?? null;
    const operational =
      entry.requiresOperational === false ||
      isOperational({
        type: building.type,
        roadCount: building.roadCount,
        worker: building.worker,
        workerNeed: building.workerNeed,
      });

    // A step done can open the next one in the same tick (a late step catching up), never more than one lap.
    for (let guard = 0; guard <= steps.length; guard += 1) {
      const step = steps[state.index];
      const open = !step.when || matchesSchedule(step.when, period);
      if (open) state.opened = true;

      let advanced = false;
      if (open || (step.wait === true && state.opened)) {
        const inputs = step.inputs ?? [];
        const need = (input) => input.amount ?? 0;
        const plan = operational ? await this.#timed('cyclePlan', () => this.#planInputs({ ...building, stocks: stock }, inputs, need, period?.turn ?? 0)) : null;
        if (plan && !plan.missing) {
          stock = await this.#timed('cycleTake', () => this.#takeInputs({ ...building, stocks: stock }, plan, need, period));
          state.value = state.index === 0 ? (step.amount ?? 0) : state.value * (step.factor ?? 1);
          advanced = true;
          if (inputs.length > 0) {
            shortfall = false;
            inputsTaken = {
              year: period?.year ?? 0,
              monthIndex: period?.monthIndex ?? null,
              takenByCategory: Object.fromEntries(inputs.map((input) => [input.category, need(input)])),
            };
          }
        } else if (operational && inputs.length > 0) {
          // Staffed and connected, but what this step needs is not there yet — the recipe waits on it.
          shortfall = true;
        }
      } else if (state.opened && step.wait !== true) {
        // The window closed with the step undone.
        const missed = step.missed ?? 0;
        state.value = state.index === 0 ? (step.amount ?? 0) * missed : state.value * missed;
        advanced = true;
      }

      if (!advanced) break;
      state.index += 1;
      state.opened = false;
      if (state.index >= steps.length) {
        if (state.value > 0) {
          for (const produced of entry.categories) {
            const shape = stockShapeFor(produced, entry.totalKey);
            stock = { ...stock, ...addCategoryAmount(stock, produced, state.value, shape.categories, shape.totalKey) };
          }
          credited += state.value;
        }
        state = { index: 0, value: 0, opened: false };
      }
    }

    const changed =
      state.index !== (previous?.index ?? 0) ||
      state.value !== (previous?.value ?? 0) ||
      state.opened !== (previous?.opened === true);
    let next = building;
    if (stock !== building.stocks) {
      await this.supplyBuildingRepository.saveStocks(building.id, stock);
      next = { ...next, stocks: stock };
    }
    if (changed) {
      const cycleState = { ...building.cycleState, [category]: state };
      await this.supplyBuildingRepository.updateBuildingFields(building.id, { cycleState });
      next = { ...next, cycleState };
    }
    if (shortfall !== (building.activityShortfall?.[category] === true)) {
      const activityShortfall = { ...building.activityShortfall, [category]: shortfall };
      await this.supplyBuildingRepository.updateBuildingFields(building.id, { activityShortfall });
      next = { ...next, activityShortfall };
    }
    if (inputsTaken !== (building.activityInputs?.[category] ?? null)) {
      const activityInputs = { ...building.activityInputs, [category]: inputsTaken };
      await this.supplyBuildingRepository.updateBuildingFields(building.id, { activityInputs });
      next = { ...next, activityInputs };
    }
    return { building: next, credited };
  }

  /**
   * @param {object} params
   * @param {string} params.buildingId
   * @param {object} params.period - time context (season, month, year, monthIndex, ...)
   * @returns {Promise<{
   *   produced: boolean,
   *   reason?: string,
   *   buildingId?: string,
   *   category?: string,
   *   amount?: number,
   * }>}
   */
  async execute({ buildingId, period }) {
    if (!tickPerfEnabled()) return this.#produce({ buildingId, period });
    // Measurement only: a building that takes long says in which phase (the deal gate, a cycle's plan and take, the plain recipes).
    this.#phaseMs = {};
    const startedAt = performance.now();
    try {
      return await this.#produce({ buildingId, period });
    } finally {
      const total = performance.now() - startedAt;
      if (total >= SLOW_PRODUCTION_MS) {
        const phases = Object.entries(this.#phaseMs).map(([phase, ms]) => `${phase}=${ms.toFixed(1)}`).join(' ');
        console.info(`[tick-perf] produce ${buildingId} total=${total.toFixed(1)}ms ${phases}`);
      }
      this.#phaseMs = null;
    }
  }

  async #produce({ buildingId, period }) {
    let building = await this.#timed('findBuilding', () => this.supplyBuildingRepository.findById(buildingId));
    if (!building) {
      return { produced: false, reason: 'building_not_found' };
    }

    // A business needs walls, and people in them.
    if (!hasMakers(building)) return { produced: false, reason: 'no_business_in_this_house' };
    const entries = getResourceRoles(building.type).filter((entry) => entry.role === 'producer');
    if (entries.length === 0 || !entries[0].categories?.[0]) {
      return { produced: false, reason: 'unknown_resource_category' };
    }

    const credited = {};
    let firstFailure = null;

    for (const entry of entries) {
      const category = entry.categories?.[0] ?? null;
      if (!category) {
        firstFailure ??= 'unknown_resource_category';
        continue;
      }

      if (entry.requiresOpenDeal) {
        if (!this.dealGate) throw new Error(`[supply] "${category}" requires an open deal but no dealGate was given to ProduceResource`);
        if (!(await this.#timed('dealGate', () => this.dealGate.isOpen(category)))) {
          firstFailure ??= 'no_open_deal';
          continue;
        }
      }

      // A raw-material producer needs its natural resource in range.
      let sources = [];
      const sourceNeed = entry.source ? (entry.source.consume ?? 1) : 0;
      if (entry.source) {
        sources = findNaturalSourcesInRange(
          building,
          await this.supplyBuildingRepository.listNaturalResources(),
          entry.source
        );
        if (sources.length < sourceNeed) {
          firstFailure ??= 'no_resource';
          continue;
        }
      }

      if (entry.cycle) {
        const outcome = await this.#timed('cycle', () => this.#advanceCycle(building, entry, category, period));
        building = outcome.building;
        if (outcome.credited > 0) {
          for (const produced of entry.categories) credited[produced] = (credited[produced] ?? 0) + outcome.credited;
        } else {
          firstFailure ??= 'cycle_in_progress';
        }
        continue;
      }

      // The first day a field is seen tells its first harvest: it must have grown before.
      if (entry.gatheredOverMonth && building.firstHarvestYear === null) {
        const firstHarvestYear = firstHarvestYearOf(building.type, period);
        await this.supplyBuildingRepository.updateBuildingFields(buildingId, { firstHarvestYear });
        building = { ...building, firstHarvestYear };
      }

      if (!matchesSchedule(entry.schedule, period) || (entry.gatheredOverMonth && period.year < building.firstHarvestYear)) {
        firstFailure ??= 'not_production_period';
        continue;
      }

      if (
        entry.requiresOperational !== false &&
        !entry.gatheredOverMonth &&
        !isOperational({
          type: building.type,
          roadCount: building.roadCount,
          worker: building.worker,
          workerNeed: building.workerNeed,
        })
      ) {
        firstFailure ??= 'not_operational';
        continue;
      }

      // A harvest is worked for over its month: each day's hands count, and it is in on the last one.
      let handsShare = null;
      if (entry.gatheredOverMonth) {
        if (isLockedForPeriod(building, entry.periodLock, period, category)) {
          firstFailure ??= 'already_produced_this_period';
          continue;
        }
        const year = period.year;
        const before = building.harvestWork?.year === year ? building.harvestWork.days : 0;
        const posts = getBuildingDefinition(building.type).employment.workerNeed;
        const harvestWork = { year, days: before + Math.min(building.worker, posts) };
        await this.supplyBuildingRepository.updateBuildingFields(buildingId, { harvestWork });
        building = { ...building, harvestWork };
        const daysPerMonth = getDaysPerMonth();
        if ((period.turn + 1) % daysPerMonth !== 0) {
          firstFailure ??= 'harvest_in_progress';
          continue;
        }
        if (harvestWork.days === 0) {
          firstFailure ??= 'not_operational';
          continue;
        }
        handsShare = [harvestWork.days, posts * daysPerMonth];
      }

      if (isLockedForPeriod(building, entry.periodLock, period, category)) {
        firstFailure ??= 'already_produced_this_period';
        continue;
      }

      let multiplier = 1;
      if (entry.scale) {
        const pop = Number.isFinite(building.pop) ? Math.max(0, Math.floor(building.pop)) : 0;
        if (pop <= 0) {
          firstFailure ??= 'no_population';
          continue;
        }
        if (entry.scale === 'population') multiplier = pop;
      }
      let amount = (entry.amount ?? 0) * multiplier;
      // What the entry declares can move its yield (`yieldFactor`, e.g. the climate of the year for a crop, docs/gameplay/PLAN_CRISES.md).
      if (entry.yieldFactor) {
        const factor = this.yieldFactors[entry.yieldFactor];
        if (!factor) throw new Error(`[supply] ${building.type} declares the yield factor "${entry.yieldFactor}" but the production was not given it`);
        amount = roundQuotient([amount, toBasisPoints(await factor({ category, period }))], [BASIS_POINTS]);
      }

      // A building makes what its staff makes: the workers present (the sick are not) over the workers it needs. A building lifted from the staffing gate makes it all.
      // The share also scales a transformation's inputs, below, so a half-staffed workshop burns half of what it would.
      const staffed = entry.requiresOperational === false ? 1 : staffingShare({ worker: building.worker, workerNeed: building.workerNeed });
      if (handsShare) amount = Math.max(1, roundQuotient([amount, handsShare[0]], [handsShare[1]]));
      else if (staffed < 1 && amount > 0) amount = Math.max(1, staffedAmountOf(amount, { worker: building.worker, workerNeed: building.workerNeed }));

      // A source that is drawn from gives what it holds, no more: the mine takes the month's amount, or what the rocks in range have left of it.
      const drawing = entry.source?.draw === true;
      if (drawing) {
        const available = sources.reduce((sum, source) => sum + (source.stocks?.[entry.source.resource] ?? 0), 0);
        amount = Math.min(amount, available);
      }

      // A reservoir cannot overflow: a building that declares a stock ceiling (a tank, a power plant) makes only what fits
      // under it, and burns only the share of its inputs that makes. Full, it makes nothing and takes nothing.
      let share = staffed;
      const ceiling = getMaxStockForBuilding(building.type);
      if (Number.isFinite(ceiling) && amount > 0) {
        const room = Math.max(0, Math.floor(ceiling - getCategoryAmount(building.stocks, category)));
        if (room <= 0) {
          firstFailure ??= 'stock_full';
          continue;
        }
        if (room < amount) {
          share *= room / amount;
          amount = room;
        }
      }

      // A transformation: this entry turns goods the building already holds
      // into its own output. All or nothing — short of any one input it
      // produces nothing AND stays unlocked for the period, so it runs as
      // soon as it is supplied. The same `multiplier` scales the recipe, so
      // its ratio holds whatever scales the output.
      const inputNeed = (input) => (share < 1 ? Math.max(1, Math.ceil((input.amount ?? 0) * multiplier * share)) : (input.amount ?? 0) * multiplier);
      const inputs = (entry.inputs ?? []).filter((input) => !input.when || matchesSchedule(input.when, period));
      const plan = await this.#planInputs(building, inputs, inputNeed, period?.turn ?? 0);
      if (plan.missing !== (building.activityShortfall?.[category] === true)) {
        const activityShortfall = { ...building.activityShortfall, [category]: plan.missing };
        await this.supplyBuildingRepository.updateBuildingFields(buildingId, { activityShortfall });
        building = { ...building, activityShortfall };
      }
      if (plan.missing) {
        firstFailure ??= 'missing_input';
        continue;
      }

      // Raw material: draw from the nearest sources what the entry takes (a mine), or use up the nearest ones whole (a lumberjack's trees).
      if (drawing) {
        await this.#drawFromSources(sources, entry.source.resource, amount);
      } else {
        for (const used of sources.slice(0, sourceNeed)) {
          await this.removeBuilding?.({ instanceId: used.id });
        }
      }

      // Each write is merged back into the whole row: a write scoped to one
      // aggregate returns only that aggregate's fields, and a building that
      // holds a good outside it (its inputs, another chain's output) would
      // otherwise lose it on every production.
      let nextStock = await this.#takeInputs(building, plan, inputNeed, period);

      for (const produced of entry.categories) {
        const shape = stockShapeFor(produced, entry.totalKey);
        nextStock = {
          ...nextStock,
          ...addCategoryAmount(nextStock, produced, amount, shape.categories, shape.totalKey),
        };
        credited[produced] = (credited[produced] ?? 0) + amount;
      }

      await this.supplyBuildingRepository.saveStocks(buildingId, nextStock);

      const lockUpdate = entry.periodLock
        ? buildLockUpdate(building, entry.periodLock, period, category)
        : null;
      if (lockUpdate) {
        await this.supplyBuildingRepository.updateBuildingFields(buildingId, lockUpdate);
      }

      building = { ...building, stocks: nextStock, ...(lockUpdate ?? {}) };
    }

    const categories = Object.keys(credited);
    if (categories.length === 0) {
      return { produced: false, reason: firstFailure ?? 'unknown_resource_category' };
    }

    return {
      produced: true,
      buildingId,
      category: categories[0],
      amount: credited[categories[0]],
    };
  }
}

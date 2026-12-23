/**
 * A stock as a warehouse seen from above — pure format (no DOM, no I/O). The room is cut into equal cells; each good fills as many as it needs, the last one
 * partly, and what is left is empty cells. For a market and a farm. A hub, which mixes many goods in one room, has a finer grid of its own (`hubStockPlan`).
 */

import { getResourceRoles } from '../../../../../shared/building-catalog/resourceRoleQueries.js';
import { getResourceCategoryColors, getResourceCategoryPresentation, goodOfDeal } from '../../../../../shared/resource-catalog/ResourceCategoryCatalog.js';
import { buildingName, goodAmount, goodIcon, goodLabel } from '../../../shell/CatalogVocabulary.js';

/** The most cells a full stock is cut into: a grid that is still read at a glance on a phone. */
export const MAX_CELLS = 24;

/** What the hub cannot attribute (goods that arrived before it kept track): said as it is, not named. */
const UNKNOWN_ORIGIN = 'Origine inconnue';

/**
 * @typedef {object} StockGood
 * @property {string} category
 * @property {number} amount
 * @property {boolean} [overMax] more of it than the ceiling its storage order allows
 * @property {ReadonlyArray<string>} [origins] who delivered it, in words
 */

/**
 * @typedef {object} StockSection
 * @property {string} id
 * @property {string} title
 * @property {number} total
 * @property {number | null} capacity null for a stock with no ceiling (a farm)
 * @property {number | null} cellSize how many units a full cell holds (null: a cell is all there is of a good)
 * @property {ReadonlyArray<{ kind: 'good', category: string, icon: string, amount: number, fill: number, color: string } | { kind: 'free' }>} cells
 * @property {ReadonlyArray<{ category: string, icon: string, label: string, amountText: string, overMax: boolean, origins: ReadonlyArray<string> }>} held
 * @property {ReadonlyArray<{ category: string, icon: string, label: string }>} missing the goods it can hold and has none of
 */

/**
 * The size of a cell: the smallest divisor of the capacity that cuts it into at most `maxCells` cells, so that the cells add up to the capacity exactly.
 * @param {number} capacity
 * @param {number} [maxCells]
 * @returns {number}
 */
export function cellSizeOf(capacity, maxCells = MAX_CELLS) {
  if (!Number.isInteger(capacity) || capacity <= 0) throw new Error(`[stock grid] a capacity is a whole number above zero, got ${capacity}`);
  let size = Math.ceil(capacity / maxCells);
  while (capacity % size !== 0) size += 1;
  return size;
}

function cellsOf(goods, capacity) {
  const held = goods.filter((good) => good.amount > 0);
  const cellOf = (good, amount, size) => ({
    kind: 'good',
    category: good.category,
    icon: goodIcon(good.category),
    amount,
    fill: amount / size,
    color: getResourceCategoryColors(good.category).pale,
  });
  if (capacity === null) return { cellSize: null, cells: held.map((good) => cellOf(good, good.amount, good.amount)) };

  const cellSize = cellSizeOf(capacity);
  const cells = [];
  for (const good of held) {
    for (let left = good.amount; left > 0; left -= cellSize) cells.push(cellOf(good, Math.min(left, cellSize), cellSize));
  }
  // Several goods in a part-filled cell each can take more cells than the room divides into: the grid then has no empty one, and the bar says what is really left.
  while (cells.length < capacity / cellSize) cells.push({ kind: 'free' });
  return { cellSize, cells };
}

/** What a good looks like in a stock: a deal shows the good it is about (every deal has the same handshake, which says nothing of what is dealt). */
export const stockIcon = (category) => goodIcon(goodOfDeal(category) ?? category);

/** The goods there are some of, in words. @param {ReadonlyArray<StockGood>} goods */
const heldGoods = (goods) =>
  goods
    .filter((good) => good.amount > 0)
    .map((good) => ({
      category: good.category,
      icon: stockIcon(good.category),
      label: goodLabel(good.category),
      amountText: goodAmount(good.category, good.amount),
      overMax: good.overMax === true,
      origins: good.origins ?? [],
    }));

/**
 * @param {{ id: string, title: string, goods: ReadonlyArray<StockGood>, capacity: number | null }} params
 * @returns {StockSection}
 */
export function buildStockSection({ id, title, goods, capacity }) {
  for (const { category, amount } of goods) {
    if (!Number.isFinite(amount) || amount < 0) throw new Error(`[stock grid] the stock "${title}" has no amount for "${category}" (got ${amount})`);
  }
  const { cellSize, cells } = cellsOf(goods, capacity);
  return {
    id,
    title,
    total: goods.reduce((sum, good) => sum + good.amount, 0),
    capacity,
    cellSize,
    cells,
    held: heldGoods(goods),
    missing: goods.filter((good) => good.amount === 0).map(({ category }) => ({ category, icon: goodIcon(category), label: goodLabel(category) })),
  };
}

/**
 * What a market (or a building that hands out its own production, like the water tank) holds: one section per thing it distributes, each with its own ceiling.
 * @param {import('../../buildingInfoTypes.js').BuildingInfoViewModel} vm
 * @returns {ReadonlyArray<StockSection>}
 */
export function marketStockSections(vm) {
  if (!vm.supplyView) return [];
  return getResourceRoles(vm.buildingType)
    .filter((entry) => entry.role === 'distributor')
    .map((entry) => {
      // A single-category entry legally omits `totalKey`: it is its own total (see buildingCatalog.js).
      const totalKey = entry.totalKey ?? entry.categories[0];
      return buildStockSection({
        id: totalKey,
        title: `${goodIcon(totalKey)} ${goodLabel(totalKey)}`,
        capacity: entry.maxStock,
        goods: entry.categories.map((category) => ({ category, amount: vm.stocks[category] })),
      });
    });
}

/**
 * What a farm or a workshop holds of what it makes: no ceiling, so one cell per good.
 * @param {import('../../buildingInfoTypes.js').BuildingInfoViewModel} vm
 * @returns {ReadonlyArray<StockSection>}
 */
export function producerStockSections(vm) {
  if (!vm.supplyView) return [];
  const categories = getResourceRoles(vm.buildingType).filter((entry) => entry.role === 'producer').flatMap((entry) => entry.categories);
  return [buildStockSection({
    id: 'production',
    title: buildingName(vm.buildingType),
    capacity: null,
    goods: categories.map((category) => ({ category, amount: vm.stocks[category] })),
  })];
}

/** Who delivered a part of a good, and through which hub when it was moved from another ("Champ d'oliviers – Entrepôt"). */
function originName({ producerName, producerType, via }) {
  // A trade city that sent the goods is named; a building that made them is named by its catalog type.
  const made = producerName || (producerType ? buildingName(producerType) : UNKNOWN_ORIGIN);
  return via ? `${made} – ${buildingName(via)}` : made;
}

/** The origins worth saying, one line per name (two houses of merchants read the same): nothing when all the hub knows is that it does not know. */
function originTexts(origins) {
  if (!origins.some(({ producerName, producerType, via }) => producerName || producerType || via)) return [];
  const amounts = new Map();
  for (const origin of origins) amounts.set(originName(origin), (amounts.get(originName(origin)) ?? 0) + origin.amount);
  return [...amounts].filter(([, amount]) => amount > 0).map(([name, amount]) => `${name} : ${amount}`);
}

/** The most cells a hub is cut into, and the most a row of a phone holds. */
export const HUB_MAX_CELLS = 100;
const HUB_MAX_COLUMNS = 12;

/**
 * Shares whole cells out over amounts that rarely fill one exactly, so that the cells always add up to the hub: each amount has its whole cells, the last ones go to
 * the largest remainders. Whatever there is some of has one cell at least (taken from the one that has the most), or it could not be seen.
 * @param {ReadonlyArray<number>} amounts above zero, adding up to `count` cells
 * @param {number} cellSize
 * @param {number} count
 * @returns {number[]}
 */
function shareCells(amounts, cellSize, count) {
  const cells = amounts.map((amount) => Math.max(1, Math.floor(amount / cellSize)));
  const owed = (index) => amounts[index] / cellSize - cells[index];
  const indexes = amounts.map((_, index) => index);
  for (let left = count - cells.reduce((sum, n) => sum + n, 0); left !== 0; left -= Math.sign(left)) {
    if (left > 0) cells[indexes.reduce((best, index) => (owed(index) > owed(best) ? index : best))] += 1;
    else cells[indexes.reduce((most, index) => (cells[index] > cells[most] ? index : most))] -= 1;
  }
  return cells;
}

/**
 * @typedef {object} HubStockPlan
 * @property {number} total
 * @property {number} capacity
 * @property {number} cellSize how many places a cell stands for
 * @property {number} columns how many cells a row has on a phone (twice as many on a wide panel): the rows are whole
 * @property {number} kept the free places kept for the ranked goods
 * @property {ReadonlyArray<{ kind: 'good' | 'kept', flowId: string | null, icon: string, title: string, color: string, edge: string, reserved: boolean, leaving: boolean, dimmed: boolean } | { kind: 'free' }>} cells
 *   `reserved`: a place an import deal keeps for a good that is not there yet; `leaving`: a good in a place the player's orders give to another; `kept`: a free place that
 *   waits for a ranked good; `dimmed`: of a flow that is not the one picked
 * @property {ReadonlyArray<{ id: string | null, title: string | null, note: string | null, total: number, held: StockSection['held'] }>} groups what the picked flow holds, or every flow
 * @property {StockSection['missing']} missing told of a picked flow, or of a hub that has a single one
 * @property {ReadonlyArray<string>} lines short facts under the plan
 */

/**
 * The one plan of a hub, seen from above: equal cells side by side, taken by its goods one after the other, flow by flow (a trade warehouse keeps several in one
 * stock: see `storageViews`). What looks free is free: a full hub has no free cell. Picking a flow moves nothing: the others are only dimmed.
 * @param {object} view GetHubStorageInfoView's model
 * @param {string | null} flowId null for all of it
 * @param {ReadonlyArray<string>} lines
 * @param {boolean} [planned] the hub as the player's orders will have it, instead of as it is
 * @returns {HubStockPlan}
 */
export function hubStockPlan(view, flowId, lines, planned = false) {
  const flows = view.storageViews.length > 0 ? view.storageViews : [{ id: null, label: null, note: null, lines: view.lines, total: view.currentTotal }];
  if (flowId !== null && !flows.some((flow) => flow.id === flowId)) throw new Error(`[stock grid] the hub "${view.buildingType}" has no flow "${flowId}"`);
  const cellSize = cellSizeOf(view.totalCapacity, HUB_MAX_CELLS);
  const count = view.totalCapacity / cellSize;
  let columns = Math.min(count, HUB_MAX_COLUMNS);
  while (count % columns !== 0) columns -= 1;

  const cellOf = (productId, kind, units, more = {}) => {
    const { pale, dark } = getResourceCategoryColors(productId);
    const flow = flows.find((candidate) => candidate.lines.some((line) => line.productId === productId));
    return {
      amount: units,
      cell: {
        kind,
        flowId: flow.id,
        icon: stockIcon(productId),
        title: `${goodLabel(productId)} : ${goodAmount(productId, units)}`,
        color: pale,
        edge: dark,
        // A deal to export is a real good, bought and stored; a deal to import only keeps the place of one that is still to come.
        reserved: getResourceCategoryPresentation(productId).kind === 'importDeal',
        leaving: false,
        dimmed: flowId !== null && flow.id !== flowId,
        ...more,
      },
    };
  };
  const amountOf = (productId) => view.lines.find((line) => line.productId === productId).amount;
  /** What each good of a line gives of its surplus: its deals go first. */
  const leavingOf = (line, productId) => {
    const deals = line.deal ? Math.min(amountOf(line.deal), line.surplus) : 0;
    return productId === line.deal ? deals : line.surplus - deals;
  };
  const planLineOf = (productId) => view.plan.lines.find((line) => line.goods.includes(productId));
  const keptOf = (line) => (line.rank === null ? 0 : planned ? line.missing : line.room);
  const keptCell = (line) => cellOf(line.id, 'kept', keptOf(line), { reserved: false });
  const kept = view.plan.lines.reduce((sum, line) => sum + keptOf(line), 0);

  const taken = (planned
    // In the player's order, each ranked good with the places it still waits for.
    ? view.plan.lines.flatMap((line) => [...line.goods.map((productId) => cellOf(productId, 'good', amountOf(productId) - leavingOf(line, productId))), keptCell(line)])
    : [
      ...flows.flatMap((flow) => flow.lines.flatMap(({ productId, amount }) => {
        const leaving = leavingOf(planLineOf(productId), productId);
        return [cellOf(productId, 'good', amount - leaving), cellOf(productId, 'good', leaving, { leaving: true })];
      })),
      ...view.plan.lines.map(keptCell),
    ]).filter(({ amount }) => amount > 0);
  const free = view.totalCapacity - taken.reduce((sum, { amount }) => sum + amount, 0);
  if (free > 0) taken.push({ amount: free, cell: { kind: 'free' } });
  const shares = shareCells(taken.map(({ amount }) => amount), cellSize, count);
  const cells = taken.flatMap(({ cell }, index) => Array(shares[index]).fill(cell));

  const shown = flows.filter((flow) => flowId === null || flow.id === flowId);
  const goodsOf = (flow) => flow.lines.map((line) => ({ category: line.productId, amount: line.amount, overMax: line.overMax, origins: originTexts(line.origins) }));
  return {
    total: view.totalCapacity - free - kept,
    kept,
    capacity: view.totalCapacity,
    cellSize,
    columns,
    cells,
    // What is listed under the plan is what the hub holds now: it has no place under a plan of what is to come.
    groups: planned ? [] : shown.map((flow) => ({ id: flow.id, title: flow.label, note: flow.note, total: flow.total, held: heldGoods(goodsOf(flow)) })).filter((group) => group.held.length > 0 || flowId !== null),
    missing: planned || shown.length > 1 ? [] : shown[0].lines.filter((line) => line.amount === 0).map(({ productId }) => ({ category: productId, icon: stockIcon(productId), label: goodLabel(productId) })),
    lines: planned ? [] : lines,
  };
}

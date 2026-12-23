import { RESOURCE_CATEGORY_PRESENTATION } from '../../../../shared/resource-catalog/ResourceCategoryCatalog.js';
import { getCategoriesForRole } from './ResourceRolePolicy.js';

/** @typedef {'accept'|'refuse'|'fetch'|'empty'} HubStorageMode */

/**
 * accept: takes the good; refuse: takes none; fetch: takes it and is the first choice of whoever has some to place
 * (producers selling, a hub being emptied); empty: gives its stock of that good to the other hubs, a little each
 * tick, and takes none meanwhile.
 */
export const HUB_STORAGE_MODES = Object.freeze(['accept', 'refuse', 'fetch', 'empty']);

export const HUB_STORAGE_MODE_LABELS = Object.freeze({
  accept: 'Accepter',
  refuse: 'Refuser',
  fetch: 'Amener',
  empty: 'Vider',
});

/** Step for +/- on the ceiling, and its bounds (to take none of a good is a mode, not a ceiling of 0). */
export const HUB_STORAGE_PERCENT_STEP = 10;
export const HUB_STORAGE_PERCENT_MIN = 10;
export const HUB_STORAGE_PERCENT_MAX = 100;

/** Default ceiling of a good: a share, not the whole warehouse, so one good filling first never starves the rest. */
export const HUB_STORAGE_PERCENT_DEFAULT = 30;

/**
 * What the player asks of a hub, kept on its row:
 * - `hubStorageOrders`: per line, its mode and its ceiling (`maxPercent` of the whole hub); a line the player never touched has the default ones;
 * - `hubStoragePriority`: the lines he ranked, the first first. Each has a share kept for it: its ceiling, or what the ones above it leave. The lines he did not
 *   rank share the rest, whoever comes first.
 * A line is a good, or an imported good with the deals that wait for it: they are the same units, before and after they arrive.
 *
 * @typedef {{ mode: HubStorageMode, maxPercent: number }} HubStorageOrder
 * @typedef {object} HubStoragePlanLine
 * @property {string} id the good the line is about (a deal, when its good is stored elsewhere)
 * @property {string | null} deal the deals of the line, null when it has none
 * @property {ReadonlyArray<string>} goods what the line holds
 * @property {HubStorageMode} mode
 * @property {number} maxPercent
 * @property {number} ceiling the most units its percentage gives it
 * @property {number | null} rank 1 for the first; null when it is not ranked
 * @property {number} share the units it may hold: its kept share when ranked (0 when it takes none), its ceiling otherwise
 * @property {number} held
 * @property {number} missing what a ranked line still waits for, up to its share
 * @property {number} room what can come in now
 * @property {number} surplus what it holds beyond its place: over its share, or in the place of a ranked line
 */

const units = (stocks, good) => Math.max(0, Math.floor(stocks?.[good] ?? 0));
const isImportDeal = (good) => RESOURCE_CATEGORY_PRESENTATION[good]?.kind === 'importDeal';
const takesIn = (mode) => mode === 'accept' || mode === 'fetch';

/** @type {Map<string, ReadonlyArray<{ id: string, deal: string | null, goods: ReadonlyArray<string> }>>} the catalog does not change */
const linesByType = new Map();

/**
 * The lines of a type of hub, in the order of its catalog entry.
 * @param {string} type
 */
export function hubLinesOf(type) {
  if (!linesByType.has(type)) {
    const goods = getCategoriesForRole(type, 'hub');
    const lines = new Map();
    for (const good of goods) {
      const imported = isImportDeal(good) ? RESOURCE_CATEGORY_PRESENTATION[good].importGood : null;
      const id = imported && goods.includes(imported) ? imported : good;
      const line = lines.get(id) ?? { id, deal: null, goods: [] };
      lines.set(id, { id, deal: imported ? good : line.deal, goods: [...line.goods, good] });
    }
    linesByType.set(type, Object.freeze([...lines.values()].map((line) => Object.freeze(line))));
  }
  return linesByType.get(type);
}

/**
 * The orders of a hub, line by line, the default ones for those the player never touched.
 * @param {string} type
 * @param {Record<string, HubStorageOrder> | null | undefined} raw
 * @returns {Record<string, HubStorageOrder>}
 */
export function hubOrdersOf(type, raw) {
  return Object.fromEntries(hubLinesOf(type).map(({ id }) => {
    const order = raw?.[id];
    if (!order) return [id, { mode: 'accept', maxPercent: HUB_STORAGE_PERCENT_DEFAULT }];
    if (!HUB_STORAGE_MODES.includes(order.mode)) throw new Error(`[hub storage] unknown mode "${order.mode}" for ${id} in a ${type}`);
    if (!(order.maxPercent >= HUB_STORAGE_PERCENT_MIN && order.maxPercent <= HUB_STORAGE_PERCENT_MAX)) {
      throw new Error(`[hub storage] the ceiling of ${id} in a ${type} is ${order.maxPercent} %`);
    }
    return [id, { mode: order.mode, maxPercent: order.maxPercent }];
  }));
}

/** @param {HubStorageMode} mode */
export function cycleHubStorageMode(mode) {
  const index = HUB_STORAGE_MODES.indexOf(mode);
  if (index < 0) throw new Error(`[hub storage] unknown mode "${mode}"`);
  return HUB_STORAGE_MODES[(index + 1) % HUB_STORAGE_MODES.length];
}

/** @param {HubStorageOrder} order @param {number} steps +1 for ten points more @returns {HubStorageOrder} */
export function adjustHubStoragePercent(order, steps) {
  const percent = order.maxPercent + steps * HUB_STORAGE_PERCENT_STEP;
  return { ...order, maxPercent: Math.max(HUB_STORAGE_PERCENT_MIN, Math.min(HUB_STORAGE_PERCENT_MAX, percent)) };
}

/** Cuts the tallest first until the amounts fit in `pool`. @returns {number[]} what each keeps */
function keepWithin(amounts, pool) {
  const kept = [...amounts];
  let left = Math.max(0, pool);
  const smallestFirst = amounts.map((_, index) => index).sort((a, b) => amounts[a] - amounts[b] || a - b);
  smallestFirst.forEach((index, done) => {
    kept[index] = Math.min(amounts[index], Math.floor(left / (amounts.length - done)));
    left -= kept[index];
  });
  return kept;
}

/**
 * How a hub's room is shared out under the player's orders, against what it holds.
 * @param {{ type: string, maxStock: number, hubStorageOrders?: Record<string, HubStorageOrder> | null, hubStoragePriority?: ReadonlyArray<string> | null }} hub
 * @param {Record<string, number>} stocks
 * @returns {{ lines: ReadonlyArray<HubStoragePlanLine>, capacity: number, free: number, shortage: number }} the ranked lines first, in their order;
 *   `shortage`: the places the ranked lines wait for that others still take
 */
export function planHubStorage(hub, stocks) {
  const capacity = Math.max(0, Math.floor(hub.maxStock));
  const orders = hubOrdersOf(hub.type, hub.hubStorageOrders);
  const all = hubLinesOf(hub.type);
  const priority = hub.hubStoragePriority ?? [];
  const ranked = priority.map((id) => {
    const line = all.find((candidate) => candidate.id === id);
    if (!line) throw new Error(`[hub storage] the priority of a ${hub.type} names "${id}", which is none of its lines`);
    return line;
  });

  let unshared = capacity;
  const lines = [...ranked, ...all.filter((line) => !priority.includes(line.id))].map((line, index) => {
    const { mode, maxPercent } = orders[line.id];
    const ceiling = Math.floor((capacity * maxPercent) / 100);
    const isRanked = index < ranked.length;
    let share = takesIn(mode) ? ceiling : 0;
    if (isRanked) {
      share = Math.min(share, unshared);
      unshared -= share;
    }
    return { ...line, mode, maxPercent, ceiling, rank: isRanked ? index + 1 : null, share, held: line.goods.reduce((sum, good) => sum + units(stocks, good), 0) };
  });

  const free = capacity - lines.reduce((sum, line) => sum + line.held, 0);
  // What is free goes to the ranked lines first, in their order: a line finds only what those above it do not wait for.
  let awaited = 0;
  for (const line of lines) {
    line.room = takesIn(line.mode) ? Math.max(0, Math.min(line.share - line.held, free - awaited)) : 0;
    line.missing = line.rank === null ? 0 : Math.max(0, line.share - line.held);
    awaited += line.missing;
  }

  // The lines that are not ranked must fit in what the shares leave: a good the hub no longer takes gives its place first, then the tallest.
  const others = lines.filter((line) => line.rank === null);
  const taking = others.filter((line) => takesIn(line.mode));
  const takingHeld = taking.reduce((sum, line) => sum + line.held, 0);
  const kept = keepWithin(taking.map((line) => line.held), unshared);
  let over = Math.max(0, others.reduce((sum, line) => sum + line.held, 0) - Math.max(unshared, takingHeld));
  for (const line of lines) {
    if (line.rank !== null) line.surplus = Math.max(0, line.held - line.share);
    else if (takesIn(line.mode)) line.surplus = Math.max(0, line.held - Math.min(line.share, kept[taking.indexOf(line)]));
    else {
      line.surplus = Math.min(line.held, over);
      over -= line.surplus;
    }
  }
  return { lines, capacity, free, shortage: Math.max(0, awaited - free) };
}

/**
 * How many units of a good a hub can take in now.
 * @param {Parameters<typeof planHubStorage>[0]} hub
 * @param {string} good
 * @param {Record<string, number>} stocks
 */
export function hubRoomFor(hub, good, stocks) {
  const line = planHubStorage(hub, stocks).lines.find((candidate) => candidate.goods.includes(good));
  if (!line) throw new Error(`[hub storage] a ${hub.type} does not store "${good}"`);
  return line.room;
}

/**
 * The import deals a hub gives up: an agreement cost nothing, so it never keeps the place a real order of the player asks for. Those of a line over its place go,
 * then, while a ranked line still waits for room, those of the lines that are not ranked, the last first.
 * @param {Parameters<typeof planHubStorage>[0]} hub
 * @param {Record<string, number>} stocks
 * @returns {Array<{ deal: string, amount: number }>}
 */
export function dealsToGiveUp(hub, stocks) {
  const { lines, shortage } = planHubStorage(hub, stocks);
  const given = [];
  let left = shortage;
  for (const line of [...lines].reverse()) {
    if (!line.deal) continue;
    const deals = units(stocks, line.deal);
    const over = Math.min(deals, Math.max(0, line.held - line.share));
    given.push({ deal: line.deal, over, more: line.rank === null ? deals - over : 0 });
    left -= over;
  }
  return given
    .map(({ deal, over, more }) => {
      const extra = Math.min(more, Math.max(0, left));
      left -= extra;
      return { deal, amount: over + extra };
    })
    .filter(({ amount }) => amount > 0);
}

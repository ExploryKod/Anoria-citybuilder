import { goodLabel } from '../../../shell/CatalogVocabulary.js';
import { getResourceCategoryColors } from '../../../../../shared/resource-catalog/ResourceCategoryCatalog.js';
import { formatEuro } from '../../../../../contexts/accounting/presentation/formatMoney.js';
import { stockIcon } from './stockGridFormat.js';

/**
 * The orders of a hub, ready to draw: each line of its plan (HubStorageOrdersPolicy.js) with its bar and the one thing worth saying about it.
 *
 * @typedef {object} HubOrderRow
 * @property {string} id
 * @property {number | null} rank
 * @property {string} icon
 * @property {string} name
 * @property {string} mode
 * @property {string} modeLabel
 * @property {number} percent
 * @property {string} figures what it holds, and where it goes when that is elsewhere ("120 → 200")
 * @property {{ held: number, leaving: number, share: number, color: string }} bar parts of the bar, in percent of it: what stays, what has to go, where its place ends
 * @property {{ tone: 'full' | 'cut' | 'none' | 'wait' | 'quiet', icon: string, text: string } | null} state
 * @property {{ units: number, possible: boolean } | null} surplus what could be sent to other hubs
 * @property {{ units: number, state: 'moving' | 'blocked' | 'unpaid', good: string } | null} moving what is on its way to other hubs
 */

const isTaking = (line) => line.mode === 'accept' || line.mode === 'fetch';

/** Several hubs may be buying: it moves as long as one does, and what is told otherwise is the money before the room (the player can act on it). */
const stateOfTransfers = (transfers) => ['moving', 'unpaid', 'blocked'].find((state) => transfers.some((transfer) => transfer.state === state));

function stateOf(line, waits, deals, going) {
  if (line.mode === 'refuse') return { tone: 'quiet', icon: '🚫', text: line.held > 0 ? 'N’entre plus' : 'Refusé' };
  if (line.mode === 'empty') {
    if (line.held === 0) return { tone: 'quiet', icon: '✓', text: 'Vidé' };
    if (line.emptying === 'blocked') return { tone: 'none', icon: '⚠️', text: 'Bloqué : aucun entrepôt n’a de place' };
    if (line.emptying === 'unpaid') return { tone: 'none', icon: '💰', text: 'Bloqué : aucun entrepôt ne peut payer' };
    return { tone: 'wait', icon: '🚚', text: 'Se vide' };
  }
  if (line.surplus > 0) {
    // The deals of a line give their place up by themselves (GiveUpDeals); what is on its way is told apart. The rest is for the player to send.
    const givenUp = Math.min(deals, line.surplus);
    const left = line.surplus - givenUp - going;
    if (left > 0) return { tone: 'cut', icon: '↗', text: `${left} en trop` };
    return givenUp > 0 ? { tone: 'quiet', icon: '↩', text: givenUp > 1 ? `${givenUp} accords cèdent la place` : '1 accord cède la place' } : null;
  }
  if (line.rank === null) {
    if (line.held >= line.ceiling) return { tone: 'full', icon: '✓', text: 'Au plafond' };
    return line.room === 0 ? { tone: 'none', icon: '✕', text: 'Plus de place' } : null;
  }
  if (line.share === 0) return { tone: 'none', icon: '✕', text: 'Plus de place' };
  if (waits > 0) return { tone: 'wait', icon: '⏳', text: `Attend ${waits} places` };
  if (line.share < line.ceiling) return { tone: 'cut', icon: '⤵', text: `Réduit à ${line.share} places` };
  return line.missing === 0 ? { tone: 'full', icon: '✓', text: 'Plein' } : { tone: 'quiet', icon: '', text: `${line.missing} places gardées` };
}

/**
 * @param {object} view GetHubStorageInfoView's model
 * @returns {{ ranked: HubOrderRow[], others: HubOrderRow[], idle: HubOrderRow[], blockers: Array<{ icon: string, name: string, units: number }> }}
 *   `idle`: the lines the hub holds nothing of and that the player never touched; `blockers`: who holds the places the ranked lines wait for
 */
export function formatHubOrders(view) {
  const { lines } = view.plan;
  // One scale for all the bars: the largest place any line has or fills.
  const scale = Math.max(1, ...lines.flatMap((line) => [line.held, line.ceiling]));
  const part = (units) => (units / scale) * 100;

  const rows = lines.map((line) => {
    const waits = Math.max(0, line.missing - line.room);
    const going = line.transfers.reduce((sum, transfer) => sum + transfer.units, 0);
    return {
      line,
      row: {
        id: line.id,
        rank: line.rank,
        icon: stockIcon(line.id),
        name: goodLabel(line.id),
        mode: line.mode,
        modeLabel: line.modeLabel,
        percent: line.maxPercent,
        figures: line.rank !== null && isTaking(line) && line.held !== line.share ? `${line.held} → ${line.share}` : String(line.held),
        bar: { held: part(line.held - line.surplus), leaving: part(line.surplus), share: part(isTaking(line) ? line.share : 0), color: getResourceCategoryColors(line.id).dark },
        state: stateOf(line, waits, line.deal ? view.lines.find((good) => good.productId === line.deal).amount : 0, going),
        surplus: line.move ? { units: line.move.units, possible: line.move.hubs.length > 0 } : null,
        moving: going > 0 ? { units: going, state: stateOfTransfers(line.transfers), good: line.transfers[0].good } : null,
      },
    };
  });
  const untouched = ({ line }) => line.held === 0 && line.mode === 'accept' && line.maxPercent === view.defaultPercent;
  const others = rows.filter(({ line }) => line.rank === null);
  return {
    ranked: rows.filter(({ line }) => line.rank !== null).map(({ row }) => row),
    others: others.filter((entry) => !untouched(entry)).map(({ row }) => row),
    idle: others.filter(untouched).map(({ row }) => row),
    blockers: view.plan.shortage > 0 ? lines.filter((line) => line.surplus > 0).map((line) => ({ icon: stockIcon(line.id), name: goodLabel(line.id), units: line.surplus })) : [],
  };
}

/**
 * The surplus of a line and the free places of the other hubs, all cut in cells of the same size.
 * @param {{ units: number, hubs: ReadonlyArray<{ id: string, type: string, distance: number, room: number }> }} move
 * @param {number} cellSize
 * @returns {{ source: number[], hubs: Array<{ id: string, type: string, distance: number, room: number, cells: number[] }> }} each cell as the units it stands for
 */
export function surplusCells(move, cellSize) {
  const cut = (units) => Array.from({ length: Math.ceil(units / cellSize) }, (_, index) => Math.min(cellSize, units - index * cellSize));
  // More free places than there is to move would only be noise.
  return { source: cut(move.units), hubs: move.hubs.map((hub) => ({ ...hub, cells: cut(Math.min(hub.room, move.units)) })) };
}

/**
 * What a transfer does to each company, in figures to read: the seller is paid and gains (or loses), the buyer pays and sells the good on at another price.
 * @param {{ cash: Record<string, number>, forecast: Function }} quote QuoteHubTransfer's
 * @param {ReadonlyArray<{ toId: string, units: number }>} choices
 * @returns {{ seller: SurplusFigure[], buyers: Record<string, SurplusFigure[]> }}
 * @typedef {{ label: string, value: string, tone?: 'up' | 'down' }} SurplusFigure
 */
export function surplusFigures(quote, choices) {
  const { seller, buyers } = quote.forecast(choices);
  const turned = (before, after) => (before === after ? formatEuro(after) : `${formatEuro(before)} → ${formatEuro(after)}`);
  const buyerOf = (id, { pays, cashAfter, priceBefore, priceAfter }) => {
    const percent = Math.round((priceAfter / priceBefore - 1) * 100);
    const change = percent === 0 ? '' : ` (${percent > 0 ? '+' : '−'}${Math.abs(percent)} %)`;
    return [
      { label: 'Paie', value: formatEuro(pays) },
      { label: 'Caisse', value: turned(quote.cash[id], cashAfter), ...(cashAfter < 0 ? { tone: 'down' } : {}) },
      // What the buyer's own clients will pay: dearer is what the transfer costs the city.
      { label: 'Revendra l’unité', value: `${turned(priceBefore, priceAfter)}${change}`, ...(priceAfter > priceBefore ? { tone: 'down' } : priceAfter < priceBefore ? { tone: 'up' } : {}) },
    ];
  };
  return {
    seller: [
      { label: 'Encaisse', value: formatEuro(seller.revenue) },
      seller.gain < 0 ? { label: 'Perd', value: formatEuro(-seller.gain), tone: 'down' } : { label: 'Gagne', value: formatEuro(seller.gain), ...(seller.gain > 0 ? { tone: 'up' } : {}) },
    ],
    buyers: Object.fromEntries(Object.entries(buyers).map(([id, buyer]) => [id, buyerOf(id, buyer)])),
  };
}

/**
 * What the cells ticked in each hub carry: never more than the surplus, the last hub taking what is left.
 * @param {number} units the surplus
 * @param {ReadonlyArray<{ toId: string, units: number }>} ticked
 */
export function surplusChoices(units, ticked) {
  let left = units;
  return ticked
    .map(({ toId, units: asked }) => {
      const sent = Math.min(asked, left);
      left -= sent;
      return { toId, units: sent };
    })
    .filter((choice) => choice.units > 0);
}

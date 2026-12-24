import { setBuildingInfoTitle } from '../../layout/buildingInfoLayout.js';
import { html } from '../../../shell/safeHtml.js';
import { formatHubStockSummary } from '../../presenters/formats/hubStorageInfoFormat.js';
import { formatHubOrders } from '../../presenters/formats/hubOrdersFormat.js';
import { cellSizeOf, HUB_MAX_CELLS, hubStockPlan } from '../../presenters/formats/stockGridFormat.js';
import { hubStockPlanElement } from '../stockGridView.js';
import { showWarningToast } from '../../../shell/ToastNotifier.js';
import { makeHubOrdersDraggable, renderHubOrdersBoard } from './hubOrdersBoardView.js';
import { askWhereSurplusGoes } from './surplusModal.js';
import '../../../styles/modals/hub-orders.css';

/**
 * The plan of the hub, whole: picking a flow only dims the others.
 * @param {object} view
 * @param {string | null} flowId null for all of it
 * @param {boolean} planned as the player's orders will have it
 */
function stockElementOf(view, flowId, planned) {
  // A hub of deals has no harvest and nothing left from one: those lines are for a hub that stores a crop or a product.
  const summary = view.storageViews.length > 0 ? { ...view, harvestInMonths: null, carryOverTotal: 0 } : view;
  return hubStockPlanElement(hubStockPlan(view, flowId, formatHubStockSummary(summary), planned));
}

/**
 * The buttons that switch from one flow to another (none when the hub holds a single flow).
 * @param {object} view
 * @param {string | null} flowId
 */
function renderFlowTabs(view, flowId) {
  if (!(view.storageViews?.length > 1)) return html``;
  return html`<div class="hub-flow-tabs" role="tablist">${[{ id: null, label: 'Tout' }, ...view.storageViews]
    .map(
      (flow) =>
        html`<button type="button" role="tab" class="hub-flow-tab hub-flow-tab--${flow.id ?? 'all'}${flow.id === flowId ? ' is-active' : ''}" data-flow="${flow.id ?? ''}" aria-selected="${flow.id === flowId}">${flow.label}</button>`
    )}</div>`;
}

/** Marks the flow pill that is picked, and unmarks the others. */
function markActiveFlow(root, flowId) {
  root.querySelectorAll('.hub-flow-tab').forEach((button) => {
    const active = button.dataset.flow === (flowId ?? '');
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-selected', String(active));
  });
}

/**
 * Re-reads the hub from the supply context.
 * @param {object} ctx
 */
async function readFreshHubView(ctx) {
  const { hubKind, buildingId, supply, buildingRow, supplyView } = ctx;
  const freshRow = await supply.getSupplyBuildingRow(buildingId);
  const freshView = await supply.getHubStorageInfoView(hubKind, freshRow ?? buildingRow, {
    stocks: freshRow?.stocks,
    maxStock: supplyView?.maxStock,
    timeContextAhead: ctx.timeContextAhead,
  });
  ctx.buildingRow = freshRow ?? buildingRow;
  ctx.view = freshView;
  return freshView;
}

/** Redraws the grid of the Stockage tab from a fresh view (set while that tab is on screen), so a change made in the Ordres tab shows there too. */
let refreshStorageGrid = null;

/**
 * The Stockage tab: how full the hub is (a grid of cells), what it holds, and when it collects.
 *
 * @param {object} params
 */
export async function renderHubStorageInfoPanel({
  container,
  view,
}) {
  if (!container || !view) return;

  setBuildingInfoTitle(view.title);

  // The flow that stands out, for a hub that holds several (null: all of it).
  const ctx = { view, flowId: null, planned: false };

  container.innerHTML = html`
    <div class="hub-info-panel">
      <div class="hub-when" role="group" aria-label="Le stock">
        <button type="button" class="hub-when__choice" data-planned="no">Maintenant</button>
        <button type="button" class="hub-when__choice" data-planned="yes">Prévu</button>
      </div>
      ${renderFlowTabs(view, ctx.flowId)}
      <div class="hub-stock"></div>
    </div>
  `;

  const stock = container.querySelector('.hub-stock');
  const when = container.querySelector('.hub-when');
  const drawStock = () => {
    // Without an order of the player that changes something, what is planned is what is there.
    when.hidden = !ctx.view.plan.lines.some((line) => line.rank !== null || line.surplus > 0);
    if (when.hidden) ctx.planned = false;
    when.querySelectorAll('button').forEach((choice) => choice.setAttribute('aria-pressed', String((choice.dataset.planned === 'yes') === ctx.planned)));
    stock.replaceChildren(stockElementOf(ctx.view, ctx.flowId, ctx.planned));
  };
  when.addEventListener('click', (event) => {
    const choice = event.target.closest('[data-planned]');
    if (!choice) return;
    ctx.planned = choice.dataset.planned === 'yes';
    drawStock();
  });
  drawStock();

  refreshStorageGrid = (freshView) => {
    ctx.view = freshView;
    drawStock();
  };

  container.querySelector('.hub-flow-tabs')?.addEventListener('click', (event) => {
    const tab = /** @type {HTMLElement} */ (event.target).closest('[data-flow]');
    if (!tab) return;
    ctx.flowId = tab.dataset.flow || null;
    markActiveFlow(container, ctx.flowId);
    drawStock();
  });
}

/**
 * What each mode does, in the player's words (narrative, written here; the names of the modes come from the hub's own view).
 * A mode without a sentence here is a defect, so it throws.
 */
const MODE_DESCRIPTIONS = Object.freeze({
  accept: "L'entrepôt reçoit ce bien, jusqu'au plafond.",
  refuse: "L'entrepôt n'en reçoit plus ; ce qu'il en garde reste en place.",
  fetch: "Les producteurs qui vendent ce bien viennent d'abord ici, avant l'entrepôt le plus proche.",
  empty: "L'entrepôt vend ce bien aux autres, un peu chaque jour (d'abord à ceux en « Amener », puis aux plus proches), et n'en reçoit plus.",
});

/**
 * What each mode does, folded: the board says the rest.
 * @param {ReadonlyArray<{ id: string, label: string }>} modes
 */
function renderOrdersGuide(modes) {
  const described = modes.map((mode) => {
    const description = MODE_DESCRIPTIONS[mode.id];
    if (!description) throw new Error(`[hubStorageInfoPanel] the storage mode "${mode.id}" has no description (MODE_DESCRIPTIONS)`);
    return html`<dt>${mode.label}</dt><dd>${description}</dd>`;
  });
  return html`<details class="hub-orders__guide"><summary>Que fait chaque mode ?</summary><dl>${described}</dl></details>`;
}

/**
 * The Ordres tab: which goods have their place kept and in what order, how much of the hub each may fill, and what the hub does with it.
 *
 * @param {object} params
 */
export async function renderHubStorageOrdersPanel({ container, view, buildingId, supply, buildingRow, supplyView = null, timeContextAhead = null }) {
  if (!container || !view) return;
  const ctx = { view, hubKind: view.hubKind, buildingId, supply, buildingRow, supplyView, timeContextAhead };

  container.innerHTML = html`
    <div class="hub-info-panel">
      <div class="hub-orders"></div>
      ${renderOrdersGuide(view.modes)}
    </div>
  `;
  const board = container.querySelector('.hub-orders');

  /** Does what the player asked, reads the hub again and redraws the board (and the grid of the Stockage tab, which shows the same hub). */
  const change = async (work) => {
    await work();
    const freshView = await readFreshHubView(ctx);
    draw();
    refreshStorageGrid?.(freshView);
  };
  const actions = {
    onRank: (ids) => change(() => supply.setHubStoragePriority(buildingId, ids)),
    onMode: (id) => change(() => supply.cycleHubOrderMode(buildingId, id)),
    onCeiling: (id, steps) => change(() => supply.adjustHubOrderCeiling(buildingId, id, steps)),
    onStop: (good) => change(() => supply.stopHubTransfers(buildingId, good)),
    onSurplus: async (id) => {
      const { move } = ctx.view.plan.lines.find((line) => line.id === id);
      const quote = await supply.quoteHubTransfer(buildingId, move);
      const choices = await askWhereSurplusGoes({ move, cellSize: cellSizeOf(ctx.view.totalCapacity, HUB_MAX_CELLS), quote });
      if (!choices) return;
      await change(async () => {
        const { sent } = await supply.sendHubSurplus(buildingId, id, choices);
        if (!sent) showWarningToast('La place n’est plus libre : les stocks ont changé entre-temps.');
      });
    },
  };
  function draw() {
    renderHubOrdersBoard(board, formatHubOrders(ctx.view), actions);
  }
  draw();
  makeHubOrdersDraggable(board, actions.onRank);
}

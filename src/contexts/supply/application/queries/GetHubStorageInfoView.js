import { getBuildingDefinition } from '../../../../shared/building-catalog/buildingCatalog.js';
import { getResourceRoles } from '../../../../shared/building-catalog/resourceRoleQueries.js';
import { getResourceCategoryPresentation } from '../../../../shared/resource-catalog/ResourceCategoryCatalog.js';
import { HUB_STORAGE_MODES, HUB_STORAGE_PERCENT_DEFAULT, HUB_STORAGE_MODE_LABELS, planHubStorage } from '../../domain/policies/HubStorageOrdersPolicy.js';
import { describeStockOrigins } from '../../domain/policies/HubStockOriginsPolicy.js';
import { getCategoriesForRole, getMaxStockForBuilding, getCollectionSchedule } from '../../domain/policies/ResourceRolePolicy.js';
import { monthsUntilNextMatch } from '../../domain/policies/ResourceSchedulePolicy.js';
import { computeCarryOver, computeAutonomyMonths } from '../../domain/policies/HubCapacityPolicy.js';

/**
 * Read model for windmill hub info overlay (Cesar III inspired).
 */
export class GetHubStorageInfoView {
  /**
   * @param {object} params
   * @param {'hub'} params.hubKind
   * @param {object|null|undefined} params.buildingRow
   * @param {Record<string, number>|null|undefined} [params.stocks]
   * @param {number|null|undefined} [params.maxStock]
   * @param {Awaited<ReturnType<import('./DescribeHubMoves.js').DescribeHubMoves['execute']>>} [params.moves] What of the surplus could go to other hubs
   * @param {((monthsAhead: number) => object)|null} [params.timeContextAhead] Calendar from now, to say when the hub next collects
   * @param {(producerId: string) => string | null} [params.resolveProducerType] Producer instance id →
   *   catalog type, for the origins of each good (see HubStockOriginsPolicy.js) — this view has
   *   no repository of its own, so the caller resolves it (createSupplyContext.js).
   * @param {(producerId: string) => string | null} [params.resolveProducerName] Lot key of a trade city → its name.
   */
  execute({ hubKind, buildingRow, stocks = null, maxStock = null, moves = {}, timeContextAhead = null, resolveProducerType = () => null, resolveProducerName = () => null }) {
    if (!buildingRow) {
      return Object.freeze({ hubKind, lines: Object.freeze([]) });
    }

    const hubStocks = stocks ?? buildingRow.stocks ?? {};
    const totalCapacity = maxStock ?? getMaxStockForBuilding(buildingRow.type);
    const plan = planHubStorage({ ...buildingRow, maxStock: totalCapacity }, hubStocks);
    const productIds = getCategoriesForRole(buildingRow.type, 'hub');
    const currentTotal = totalCapacity - plan.free;

    const carryOver = computeCarryOver(
      hubStocks,
      buildingRow.carryOver?.stocks,
      buildingRow.carryOver?.harvested,
      productIds
    );
    const lines = Object.freeze(
      productIds.map((productId) => {
        const { emoji, label } = getResourceCategoryPresentation(productId);
        const lots = buildingRow.lots?.[productId] ?? {};
        const line = plan.lines.find((candidate) => candidate.goods.includes(productId));
        const amount = Math.max(0, Math.floor(hubStocks[productId] ?? 0));
        return Object.freeze({
          productId,
          amount,
          overMax: line.held > line.ceiling,
          emoji,
          label,
          carryOver: carryOver[productId] ?? 0,
          lots,
          origins: describeStockOrigins({ lots, amount, resolveProducerType, resolveProducerName }),
        });
      })
    );

    // A hub that holds goods of different flows (a trade warehouse: what it sells, what it buys) declares them as
    // `storageViews`: each is told apart, in the one room they share.
    const declaredViews = getResourceRoles(buildingRow.type).find((entry) => entry.role === 'hub')?.storageViews ?? [];
    const storageViews = Object.freeze(
      declaredViews.map((declared) => {
        const viewLines = lines.filter((line) => declared.categories.includes(line.productId));
        return Object.freeze({
          id: declared.id,
          label: declared.label,
          // A sentence under the flow's name when the catalog gives one (what the places of this flow stand for).
          note: declared.note ?? null,
          lines: Object.freeze(viewLines),
          total: viewLines.reduce((sum, line) => sum + line.amount, 0),
        });
      })
    );

    return Object.freeze({
      hubKind,
      buildingType: buildingRow.type,
      title: `Stockage — ${getBuildingDefinition(buildingRow.type)?.displayName ?? '…'}`,
      workers: buildingRow.employees?.worker ?? 0,
      workerNeed: buildingRow.employees?.worker_need ?? 0,
      productIds,
      totalCapacity,
      currentTotal,
      remainingTotal: Math.max(0, plan.free),
      lines,
      // The player's orders and what they make of the room, the ranked lines first (HubStorageOrdersPolicy.js).
      defaultPercent: HUB_STORAGE_PERCENT_DEFAULT,
      plan: Object.freeze({
        shortage: plan.shortage,
        lines: Object.freeze(plan.lines.map((line) => Object.freeze({
          ...line,
          modeLabel: HUB_STORAGE_MODE_LABELS[line.mode],
          // While emptying: 'moving' (goods are leaving), 'blocked' (no other hub has room) or 'unpaid' (none can pay), else null.
          emptying: line.mode === 'empty' ? (buildingRow.hubEmptying?.[line.goods.find((good) => good !== line.deal)] ?? null) : null,
          transfers: (buildingRow.hubTransfers ?? []).filter((transfer) => line.goods.includes(transfer.good)),
          move: moves[line.id] ?? null,
        }))),
      }),
      // The modes an order cycles through, in order, with their names: the orders tab explains them from this.
      modes: Object.freeze(HUB_STORAGE_MODES.map((id) => Object.freeze({ id, label: HUB_STORAGE_MODE_LABELS[id] }))),
      // What is left from before the last harvest, and how long the stock lasts at last month's pace.
      carryOverTotal: lines.reduce((sum, line) => sum + line.carryOver, 0),
      autonomyMonths: computeAutonomyMonths(currentTotal, buildingRow.lastOutflow?.units),
      // Months until the hub's own collection schedule next fires (its harvest), when a calendar is given.
      harvestInMonths: timeContextAhead
        ? monthsUntilNextMatch(getCollectionSchedule(buildingRow.type), timeContextAhead)
        : null,
      storageViews,
      linkedMarkets: Object.freeze(
        (buildingRow.linkedDistributors ?? []).map((entry) =>
          Object.freeze({
            marketId: entry.distributorId,
            x: entry.x,
            y: entry.y,
            allocatedStocks: Object.freeze({ ...entry.allocatedStocks }),
          })
        )
      ),
    });
  }
}

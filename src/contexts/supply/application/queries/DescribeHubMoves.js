import { hubLinesOf, hubRoomFor, planHubStorage } from '../../domain/policies/HubStorageOrdersPolicy.js';
import { isOperational } from '../../domain/policies/OperationalGatePolicy.js';
import { manhattanDistance } from '../../domain/policies/ResourceRangePolicy.js';
import { getRoleEntry } from '../../domain/policies/ResourceRolePolicy.js';
import { compareIds } from '../../../../shared/ordering/compareIds.js';

/**
 * Query: what of a hub's surplus could go to other hubs, good by good: how many units, and the hubs that have room for them, the nearest first. What is already on its
 * way to a hub is counted as there: the same place is not offered twice.
 */
export class DescribeHubMoves {
  /** @param {import('../ports/SupplyBuildingRepository.js').SupplyBuildingRepository} supplyBuildingRepository */
  constructor(supplyBuildingRepository) {
    this.supplyBuildingRepository = supplyBuildingRepository;
  }

  /**
   * @param {{ hubId: string }} params
   * @returns {Promise<Record<string, { good: string, units: number, perDay: number, hubs: Array<{ id: string, type: string, distance: number, room: number, capacity: number }> }>>}
   *   by line, for those with a surplus of real goods
   */
  async execute({ hubId }) {
    const hubs = await this.supplyBuildingRepository.findByResourceRole('hub');
    const hub = hubs.find((candidate) => candidate.id === hubId);
    if (!hub) throw new Error(`[hub storage] no hub ${hubId}`);
    const comingTo = (id) => hubs.flatMap((other) => other.hubTransfers ?? []).filter((transfer) => transfer.toId === id).reduce((sum, transfer) => sum + transfer.units, 0);

    const moves = {};
    for (const line of planHubStorage(hub, hub.stocks ?? {}).lines) {
      const good = line.goods.find((candidate) => candidate !== line.deal);
      if (!good || line.surplus === 0) continue;
      // The deals of a line leave by themselves: only what they do not cover has to be carried away, less what already is.
      const leaving = (hub.hubTransfers ?? []).filter((transfer) => transfer.good === good).reduce((sum, transfer) => sum + transfer.units, 0);
      const units = Math.min(line.surplus - (line.deal ? hub.stocks?.[line.deal] ?? 0 : 0), hub.stocks?.[good] ?? 0) - leaving;
      if (units <= 0) continue;
      moves[line.id] = {
        good,
        units,
        perDay: getRoleEntry(hub.type, 'hub').emptyRate,
        hubs: hubs
          .filter((other) => other.id !== hub.id && hubLinesOf(other.type).some((candidate) => candidate.goods.includes(good)))
          .filter((other) => isOperational({ type: other.type, roadCount: other.roadCount, worker: other.worker, workerNeed: other.workerNeed }))
          .map((other) => ({
            id: other.id, type: other.type, distance: manhattanDistance(hub, other), capacity: other.maxStock,
            room: Math.max(0, hubRoomFor(other, good, other.stocks ?? {}) - comingTo(other.id)),
          }))
          .filter((other) => other.room > 0)
          .sort((a, b) => a.distance - b.distance || compareIds(a.id, b.id)),
      };
    }
    return moves;
  }
}

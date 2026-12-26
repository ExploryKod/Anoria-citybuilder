import * as THREE from 'three';
import { findFarthestRoadPath } from '../../../shared/gameplay/roadNetworkPathfinder.js';
import { WALKER_EVENT_CATALOG } from '../../../shared/gameplay/walkerEventCatalog.js';
import { resolveTileByInstanceId } from '../../../shared/gameplay/resolveTileByInstanceId.js';
import { zoneBordersBuildings } from '../../../contexts/parcels/infrastructure/spatial/sceneNeighborhoodScan.js';

const WALK_SPEED = 2; // units per second, same pace as the legacy citizens

let nextWalkerId = 0;

/**
 * Spawns a walker in reaction to a domain event, per `WALKER_EVENT_CATALOG`
 * (shared/gameplay/walkerEventCatalog.js) — the only source of truth for
 * which events spawn a walker and where its origin/road requirement come
 * from. This controller never scans the map for
 * "walker-capable" buildings and never hardcodes an event type: it
 * subscribes generically to every event type the catalog declares, so a
 * new event-triggered walker is a catalog edit plus the owning bounded
 * context publishing an event — no engine change here.
 *
 * It doesn't run any game mechanic on arrival yet — a walker just
 * despawns when it reaches its target. Wiring an arrival effect is a
 * later step.
 *
 * "Does this building have road access, and through which tile" reuses
 * `zoneBordersBuildings`, a scan of the grid around the tile: a walker's
 * entry road is the nearest road tile it finds.
 */
export function createWalkerEventController({ scene, citizenManager, citizenPathfinding, buildings, city, eventPublisher, getGroundElevation }) {
  if (!eventPublisher) {
    throw new Error('[WalkerEventController] eventPublisher is required — walkers only exist in reaction to domain events.');
  }
  if (typeof getGroundElevation !== 'function') {
    throw new Error('[WalkerEventController] getGroundElevation is required — a walker\'s feet stand on the ground of the tile it is on.');
  }

  /** @type {Map<number, { citizen: object, path: Array<{x:number,y:number}>, index: number, walkerId: number }>} */
  const activeWalkers = new Map();

  /**
   * The nearest actual road tile within the building's road-access
   * neighborhood (same rule the rest of the game uses — see module doc),
   * or null if none is within range.
   */
  function findEntryRoadTile(tile) {
    const neighbors = zoneBordersBuildings({ buildings, city, x: tile.x, y: tile.y });
    const roadNeighbors = neighbors.filter((n) => n.isRoad);
    if (roadNeighbors.length === 0) return null;
    roadNeighbors.sort((a, b) => a.zone - b.zone);
    return { x: roadNeighbors[0].x, y: roadNeighbors[0].y };
  }

  /**
   * Resolves how a walker enters/exits a building tile, per the event
   * descriptor's `requiresRoad` for that side:
   *   - requires road: the nearest road tile within access range, or null
   *     if there isn't one (this endpoint is unusable).
   *   - doesn't require road: the building tile itself — always usable,
   *     and not a road tile, so a leg touching it skips the road network.
   *
   * @returns {{ tile: {x:number,y:number}, isRoadEntry: boolean } | null}
   */
  function resolveEntryPoint(buildingTile, requiresRoad) {
    if (!requiresRoad) {
      return { tile: buildingTile, isRoadEntry: false };
    }
    const road = findEntryRoadTile(buildingTile);
    return road ? { tile: road, isRoadEntry: true } : null;
  }

  // `walkerType` is a key of WALKER_TYPES (assets/walkerAssets.js): the catalog
  // decides which character model this walker gets, and where its feet stand.
  async function spawnWalker(walkerType, path) {
    const citizen = await citizenManager.createCitizenInstance(walkerType);
    if (!citizen) return;

    citizen.character.position.set(path[0].x, citizen.groundY + getGroundElevation(path[0].x, path[0].y), path[0].y);
    citizen.character.visible = true;
    scene.add(citizen.character);

    const walkAnimation = citizenManager.pickAnimationName(citizen, 'walk');
    if (walkAnimation) {
      citizenManager.switchCitizenAnimation(citizen, walkAnimation, true, 0.2);
    }

    const walkerId = nextWalkerId;
    nextWalkerId += 1;
    activeWalkers.set(walkerId, { citizen, path, index: 0, walkerId });
  }

  /**
   * A Caesar 3-style patrol, not a delivery run: leave origin, walk the
   * road network out to its farthest reachable point, then retrace the
   * exact same tiles back to origin (origin doubles as both start and
   * target — see walkerEventCatalog.js's own doc comment for why the
   * route doesn't chain through specific consumers). WHO actually got
   * served this cycle is already a settled economic fact server-side; this
   * only builds the visual path.
   */
  function handleWalkerEvent(eventType, descriptor, event) {
    const originId = event[descriptor.origin.field];

    const origin = resolveTileByInstanceId(city, originId);
    if (!origin) {
      console.debug(`[WalkerEventController] ${eventType}: could not resolve origin tile (origin=${originId}).`);
      return;
    }

    const originEntry = resolveEntryPoint(origin, descriptor.origin.requiresRoad);
    if (!originEntry) {
      console.debug(`[WalkerEventController] ${eventType}: origin (${origin.x},${origin.y}) requires road access but none is within range.`);
      return;
    }

    const isRoadTile = citizenPathfinding.isRoadTile.bind(citizenPathfinding);
    const outbound = findFarthestRoadPath(originEntry.tile, isRoadTile);
    // Retrace the outbound tiles in reverse (dropping the farthest tile's
    // own duplicate) to come back, then step off the road into origin.
    const path = [origin, ...outbound, ...outbound.slice(0, -1).reverse(), origin];

    spawnWalker(descriptor.walkerType, path);
  }

  for (const [eventType, descriptor] of Object.entries(WALKER_EVENT_CATALOG)) {
    eventPublisher.subscribe(eventType, (event) => handleWalkerEvent(eventType, descriptor, event));
  }

  function arriveAndDespawn(walker) {
    const { citizen, walkerId } = walker;
    if (citizen.character.parent) {
      citizen.character.parent.remove(citizen.character);
    }
    activeWalkers.delete(walkerId);
  }

  /** @param {number} deltaTime seconds @param {{ isSeen: (x: number, y: number) => boolean }} around */
  function update(deltaTime, { isSeen }) {
    for (const walker of activeWalkers.values()) {
      const { citizen, path } = walker;
      if (citizen.mixer && isSeen(citizen.character.position.x, citizen.character.position.z)) {
        citizen.mixer.update(deltaTime);
      }

      const target = path[walker.index + 1];
      if (!target) {
        arriveAndDespawn(walker);
        continue;
      }

      const currentPos = citizen.character.position;
      const targetPos = new THREE.Vector3(target.x, citizen.groundY + getGroundElevation(target.x, target.y), target.y);
      const direction = new THREE.Vector3().subVectors(targetPos, currentPos);
      const distance = direction.length();

      if (distance < 0.05) {
        currentPos.copy(targetPos);
        walker.index += 1;
        continue;
      }

      direction.normalize();
      currentPos.add(direction.multiplyScalar(Math.min(WALK_SPEED * deltaTime, distance)));
      citizen.character.rotation.y = Math.atan2(direction.x, direction.z);
    }
  }

  return { update };
}

/**
 * Collision footprint (in tiles) for every building id — see
 * resolveFootprint.js, which only ever imports this (and its nature/terrain
 * siblings) and knows nothing about where any number came from. Explicit
 * for every hand-authored id, no default: changing a building's footprint
 * (e.g. making Windmill-001 bigger) means editing exactly this one line, in
 * this one file, nothing else.
 *
 * Kenney building ids are folded in from their own auto-generated registry
 * (scanned from the real GLB bounding box) — this file is the one place
 * that's allowed to know Kenney exists; resolveFootprint.js isn't.
 *
 * @type {Readonly<Record<string, { width: number, depth: number }>>}
 */

import { KENNEY_BUILDING_CATALOG_ENTRIES } from '../building-catalog/kenneyCityKitRegistry.generated.js';

export const BUILDING_FOOTPRINT = Object.freeze({
  ...Object.fromEntries(
    Object.entries(KENNEY_BUILDING_CATALOG_ENTRIES).map(([id, entry]) => [
      id,
      Object.freeze({ width: entry.construction.footprintWidth, depth: entry.construction.footprintDepth }),
    ])
  ),
  // Service layers reassign their geometry to Kenney commercial/industrial
  // meshes (see buildingAssets.js) — footprint must match that prefab's real
  // size, same reasoning as House-Blue/Purple/Red below.
  'WaterTank': Object.freeze({ width: 2, depth: 2 }),
  'FireStation': Object.freeze({ width: 3, depth: 1 }), // industrial building-s
  'PoliceStation': Object.freeze({ width: 1, depth: 1 }),
  'CoalPlant': Object.freeze({ width: 3, depth: 2 }), // industrial building-l
  'PetrolPlant': Object.freeze({ width: 2, depth: 3 }), // industrial building-c
  // The nuclear plant is several Kenney meshes on one plot (see its `geometry.parts` in buildingAssets.js).
  'NuclearPlant': Object.freeze({ width: 5, depth: 4 }),
  'Cinema': Object.freeze({ width: 2, depth: 2 }),
  'Doctor': Object.freeze({ width: 1, depth: 1 }),
  'Hospital': Object.freeze({ width: 3, depth: 2 }),
  'Library': Object.freeze({ width: 1, depth: 1 }),
  'Pub': Object.freeze({ width: 2, depth: 1 }),
  'PrimarySchool': Object.freeze({ width: 1, depth: 1 }), // commercial building-b
  'School': Object.freeze({ width: 2, depth: 2 }),
  'Theatre': Object.freeze({ width: 3, depth: 2 }),
  'Farm-Cabbage': Object.freeze({ width: 1, depth: 1 }),
  'Farm-Turnip': Object.freeze({ width: 1, depth: 1 }),
  'Farm-Melon': Object.freeze({ width: 1, depth: 1 }),
  'Farm-Pumpkin': Object.freeze({ width: 1, depth: 1 }),
  'Farm-Hens': Object.freeze({ width: 2, depth: 2 }),
  'Farm-Cows': Object.freeze({ width: 2, depth: 2 }),
  'Farm-Carrot': Object.freeze({ width: 1, depth: 1 }),
  'Farm-Wheat': Object.freeze({ width: 1, depth: 1 }),
  'Farm-Olive': Object.freeze({ width: 1, depth: 1 }),
  // Pottery workshops reassign their geometry to Kenney industrial meshes
  // (see buildingAssets.js) — footprint must match that prefab's real size.
  'Factory-Amphora': Object.freeze({ width: 2, depth: 2 }),
  'Factory-Plate': Object.freeze({ width: 1, depth: 2 }),
  'Factory-Pot': Object.freeze({ width: 2, depth: 2 }),
  // Lighting workshops wear Kenney industrial building-i (1x2) and building-m (2x2).
  'Factory-Oil': Object.freeze({ width: 1, depth: 2 }),
  'Factory-Candle': Object.freeze({ width: 2, depth: 2 }),
  // Network provider wears Kenney industrial building-n (1x2).
  'Factory-Network': Object.freeze({ width: 1, depth: 2 }),
  // The mine wears the same building-n (1x2).
  'Mine': Object.freeze({ width: 1, depth: 2 }),
  // Lumberjack reassigns its geometry to Kenney industrial building-o (see buildingAssets.js) — 1x2 there.
  // Furniture workshop / Warehouse reassign to Kenney industrial building-f (2x2) / building-a (3x2).
  BuildersYard: Object.freeze({ width: 2, depth: 2 }),
  'Factory-Furniture': Object.freeze({ width: 2, depth: 2 }),
  'Warehouse': Object.freeze({ width: 3, depth: 2 }),
  'TradeWarehouse': Object.freeze({ width: 2, depth: 2 }), // industrial building-h
  // Bank reassigns its geometry to Kenney commercial building-skyscraper-a (see buildingAssets.js) — 2x2 there.
  'Bank': Object.freeze({ width: 2, depth: 2 }),
  // The central bank wears Kenney commercial building-skyscraper-b (see buildingAssets.js) — 2x2 as well.
  'CentralBank': Object.freeze({ width: 2, depth: 2 }),
  // The insurance building wears Kenney commercial building-skyscraper-c (see buildingAssets.js) — 2x2 as well.
  'Insurance': Object.freeze({ width: 2, depth: 2 }),
  'Lumberjack': Object.freeze({ width: 1, depth: 2 }),
  'Lumberjack-Industry': Object.freeze({ width: 1, depth: 2 }),
  // A house reserves one uniform 2x2 plot — the widest of the house models — whatever model it wears at its
  // level: the plot is the house's land (it is what road access and collision read), and its model sits in the
  // middle of it, so evolving never reaches past the plot.
  'House-Mayor': Object.freeze({ width: 2, depth: 2 }),
  'House-Blue': Object.freeze({ width: 2, depth: 2 }),
  'House-Purple': Object.freeze({ width: 2, depth: 2 }),
  'House-Red': Object.freeze({ width: 2, depth: 2 }),
  // The look of the houses at level 0, on the same plot
  'Tents-Artisans': Object.freeze({ width: 2, depth: 2 }),
  'Tents-Merchants': Object.freeze({ width: 2, depth: 2 }),
  'Tents-Scholars': Object.freeze({ width: 2, depth: 2 }),
  // Market-Stall-Red wears Kenney commercial building-c, whose real bounding box is 1x2 (a 1x1 footprint let a
  // road sit under the far half of the mesh, and never counted a road beside it as touching the market).
  'Market-Stall-Red': Object.freeze({ width: 1, depth: 2 }),
  'StonePath-001': Object.freeze({ width: 1, depth: 1 }),
  'StonePath-Bend-001': Object.freeze({ width: 1, depth: 1 }),
  'StonePath-Cross-001': Object.freeze({ width: 1, depth: 1 }),
  'StonePath-Tee-001': Object.freeze({ width: 1, depth: 1 }),
  'StonePath-End-001': Object.freeze({ width: 1, depth: 1 }),
  'DirtPath-001': Object.freeze({ width: 1, depth: 1 }),
  'DirtPath-Bend-001': Object.freeze({ width: 1, depth: 1 }),
  'DirtPath-Cross-001': Object.freeze({ width: 1, depth: 1 }),
  'DirtPath-Tee-001': Object.freeze({ width: 1, depth: 1 }),
  'DirtPath-End-001': Object.freeze({ width: 1, depth: 1 }),
  'MacadamRoad-001': Object.freeze({ width: 1, depth: 1 }),
  'MacadamRoad-Cross-001': Object.freeze({ width: 1, depth: 1 }),
  'MacadamRoad-Tee-001': Object.freeze({ width: 1, depth: 1 }),
  'MacadamRoad-End-001': Object.freeze({ width: 1, depth: 1 }),
  'MacadamRoad-Left-001': Object.freeze({ width: 1, depth: 1 }),
  'MacadamRoad-Right-001': Object.freeze({ width: 1, depth: 1 }),
  // Windmill-001 wears a Kenney industrial mesh whose real bounding box is 1x2: a mismatch here is what makes the
  // mesh straddle its neighbour tile at placement time.
  'Windmill-001': Object.freeze({ width: 1, depth: 2 }),
});

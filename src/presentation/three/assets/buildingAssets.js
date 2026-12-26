/**
 * DECLARATIVE ASSET DATA — objects only, no functions.
 *
 * Bridges whatever a source package (village_town_assets_v2.glb, a Kenney
 * kit GLB, a Kenney nature-kit GLB) actually is, to what Three.js needs to
 * render it: geometry origin, transform, and presentation.
 *
 * NOT included here (stays separate, per explicit decision): game mechanics
 * (price, employment, maintenance — see
 * src/shared/building-catalog/buildingCatalog.js), collision footprint
 * (single-sourced in src/shared/asset-footprint/resolveFootprint.js), and
 * status-icon anchors
 * (already consolidated separately in
 * src/presentation/three/meshs/statusIconAnchors.js).
 *
 * `button` is the carousel/toolbar entry (group/editorGroup/label/tooltip/
 * icon). A WORKPLACE declares no `group`: its pill is the social class that staffs it (buildingCategories.js's
 * `toolbarGroupOf`, from the skill it requires); `group` is only for what employs nobody (houses, roads). ToolPanel.js's resolveIcon() reads it directly, with NO fallback: a
 * missing entry or `button: null` throws rather than degrading to a default
 * icon — this file is the only place a building's icon/label/category is
 * decided. `button.group` is the REAL in-game gameplay category (one of
 * houses/farms/factories/warehouses/infrastructure/public — the exact keys
 * ToolPanel.js's GROUP_CREATORS route on) and is what actually determines
 * which carousel panel an id appears in; `button.theme` (optional) clusters
 * entries within one group into a thematic sub-group (e.g. every pottery
 * workshop) — same group, visually set apart by a gap (ToolPanel.js's
 * groupIdsByTheme) and, when the theme has one, a color (BUILDING_THEME_COLORS
 * above). `editorGroup` is always `null` here
 * because no building-layer asset is placed via the separate map-editor
 * toolbar (see natureAssets.js/terrainAssets.js, where it isn't). icon.kind
 * is one of 'svg' (inline markup), 'png' (Kenney-style full-color preview
 * tile), 'icon' (a 24px monochrome silhouette PNG, styled like the SVGs —
 * used only where a raster icon predates this catalog, e.g. Windmill-001),
 * or 'emoji'.
 * `button` is `null` for MacadamRoad-Right/Left/Cross-001
 * (rotation variants of MacadamRoad-001, never a distinct carousel button) and
 * Church-002 (legacy save-compat id, not a placeable tool).
 *
 * Field notes:
 *  - transform.rotationDeg: fixed yaw (degrees) declared per entry; the player's R
 *    key adds 90° steps on top. `null` for kenneyCityKit entries (the adapter
 *    derives orientation from the prefab).
 *  - selectableMeshes (optional): ordered array of catalog ids the S key cycles
 *    through while the entry's tool is active — see resolveSelectedMeshId in
 *    resolveBuildingMesh.js. The road tools declare it.
 *  - geometry.atlasBand (optional, kenneyGlb): `[min, max]` across the model's colour atlas (0 to 1): only the triangles painted from that band are drawn
 *    (the path of a piece without the block of grass it is carved in).
 *  - geometry.movedPoints (optional, kenneyGlb): `[{ from: [x, z], to: [x, z] }]`: points of the model seen from above that are drawn elsewhere, at every height
 *  - presentation.matte (optional, kenneyGlb): the Nature Kit declares its materials as metal, which shows black without reflections: drawn matte, in their own colours
 *    (an entry tagged `nature` always is)
 *  - presentation.brightness (optional, kenneyGlb): multiplies the model's colors
 *    (1 = as authored, >1 lighter) — a pure look tweak, tunable without code.
 *  - presentation.ghostStyle (optional): 'tint' (default, flat coloured ghost) or
 *    'preview' (real textured mesh, translucent + state glow) — for pieces too
 *    detailed to read as a flat ghost, e.g. roads.
 *  - kenneyFarmField entries: `geometry.glb` is the ground GLB (tiled per footprint tile) and
 *    `crop` describes the crop planted on it (perTile, stages — one GLB per growth stage —, stageBySeason,
 *    defaultStage, requiresStaff, idleStage, previewStage) — see
 *    kenneyFarmFieldAdapter.js. The game drives it through mesh.userData.applyMonth(monthIndex)
 *    and mesh.userData.applyStaffing(staffed).
 *  - statusIcons (optional): where and how big this building's status icons are (`{ [iconKey]: { position?, scale? } }`,
 *    iconKey as in statusIconAnchors.js). An icon it does not list uses the generic default. Tuned per building,
 *    because it depends on that building's mesh; the /placement.html tool prints the entry to paste.
 *  - cycleGraphics (optional): what a producer shows at each point of its cycle, declared as
 *    `[{ id, when | step, status }]` — `when` is a schedule on the game's time (seasons, months, ...),
 *    `step` names a step of the building's own production cycle (see buildingEconomy.js `cycle`), `status` is a
 *    key of statusIconAnchors.js. `id` is passed to the mesh's `applyPhase` hook, if it has one.
 *    `saleStatus` (optional) picks the icon shown while a hub has collected its goods (default 'sold-to-hub');
 *    `failedSaleStatus` (optional) the one shown right after its sale window closes with goods unsold (default 'failed-sell').
 *  - roadSides (roads only): which tile sides (north/east/south/west) the asphalt reaches on the unturned mesh; the
 *    adaptive road drag chooses each tile's piece and turn from it (roadPaintPlanner.js).
 *  - kenneyGlb entries: geometry.glb is the full public URL of a single-tile GLB (road piece,
 *    nature-kit tree/rock); transform.rotationDeg.y is the base yaw (R adds 90° steps on top).
 *  - kenneyCityKit entries: geometry.glb is intentionally null — the actual
 *    GLB path lives in the single runtime-fetched catalog JSON
 *    (/resources/kenney_city_kits_catalog.json via kenneyCityKitConfig.js),
 *    not duplicated here.
 *  - kenneyNatureProp / kenneyNatureTerrain entries: transform fields beyond
 *    surfaceY are null — actual per-GLB bbox placement offsets are
 *    scanned and generated in
 *    src/shared/editor-catalog/kenneyPlacementProfiles.generated.js; this
 *    file intentionally does not re-duplicate that generated, auto-scanned
 *    data by hand.
 *  - sceneTile 'grass'/'terrain' (see terrainAssets.js) use geometry.sourceKey as a
 *    procedural-material key instead of a GLB mesh name — these three are
 *    procedural THREE geometry
 *    with a shared Lambert material, not cloned GLB meshes.
 */
import { cropCycleGraphicsOf, cropStagesOf, fieldAsset } from './fieldAssets.js';

/**
 * Color for a `button.theme` cluster's carousel buttons (idle/hover/selected) — the ONLY place a
 * theme's color is decided. ToolPanel.js's createToolButton reads this and sets it as the
 * `--theme-color` custom property on the button element itself; compact-toolbar.css never names a
 * theme, it just consumes that variable. A theme with no entry here still clusters into its own
 * slide (see ToolPanel.js's catalogClustersByGroup) — it simply keeps the default button look.
 * @type {Readonly<Record<string, string>>}
 */
export const BUILDING_THEME_COLORS = Object.freeze({
  pottery: '#c1440e',
  wood: '#8b5a2b',
  mining: '#5f6b73',
  lighting: '#d4a017',
  network: '#1a8a8a',
  'food-hub': '#5a7d3a',
  'goods-hub': '#5c5f66',
  commerce: '#b23a6b',
  crops: '#3f8f3f',
  roads: '#7a6652',
  water: '#2f7fb8',
  safety: '#8a2f2f',
  state: '#5e4b8b',
  energy: '#d4a017',
  education: '#2f5fa8',
  health: '#c0392b',
  leisure: '#6a3fa0',
});

/** What the construction bar writes over a theme's group. A theme with no entry here throws where the group is drawn (CompactToolbar.js). @type {Readonly<Record<string, string>>} */
export const BUILDING_THEME_LABELS = Object.freeze({
  pottery: 'Poterie',
  wood: 'Bois',
  mining: 'Mines',
  lighting: 'Éclairage',
  network: 'Télécoms',
  'food-hub': 'Vivres',
  'goods-hub': 'Stockage',
  commerce: 'Commerce',
  crops: 'Cultures',
  roads: 'Routes',
  water: 'Eau',
  safety: 'Sécurité',
  state: 'État',
  energy: 'Énergie',
  education: 'Éducation',
  health: 'Santé',
  leisure: 'Loisirs',
});

/**
 * The color of a level in the construction bar (the dot on a building's card, the legend, the heading of a level): one color per house tier (level) from which the building can be given
 * workers (see workforceQueries.js `lowestHouseTierForWorkers`). A tier with no entry here throws where the pill is drawn (CompactToolbar.js).
 * @type {Readonly<Record<number, string>>}
 */
export const STAFF_LEVEL_COLORS = Object.freeze({
  0: '#8d6e63',
  1: '#3f8f3f',
  2: '#2f7fb8',
  3: '#8a2f6b',
  4: '#c1440e',
  5: '#d4a017',
  6: '#5c5f66',
});

/** The tent of the founders' camp. */
const TENT_GLB = '/resources/kenney_nature-kit/Models/GLTF format/tent_detailedClosed.glb';

const NATURE_KIT = '/resources/kenney_nature-kit';

/** What a social category's dwelling looks like at level 0: two tents on the 2×2 plot, of a shape of its own. @param {string} model a tent of the nature kit */
const tentsOf = (model) => Object.freeze({
  source: 'kenneyGlbGroup',
  geometry: {
    glb: null,
    sourceKey: null,
    aliases: [],
    parts: [
      { glb: `${NATURE_KIT}/Models/GLTF format/${model}.glb`, x: -0.4, z: -0.35, yawDeg: 35, scale: 1 },
      { glb: `${NATURE_KIT}/Models/GLTF format/${model}.glb`, x: 0.45, z: 0.35, yawDeg: -30, scale: 1 },
    ],
  },
  transform: { rotationDeg: null, positionOffsetY: 0.1, scale: null },
  presentation: { mode: 'lit', castShadow: true, receiveShadow: true, renderOrder: null, frustumCulled: true, displayColor: null },
  button: null,
  tags: ['building'],
});
const tentIcon = (model) => Object.freeze({ kind: 'png', value: `${NATURE_KIT}/Isometric/${model}_NE.png` });

/** The models of a fenced yard of two tiles by two. */
const FENCE_GLB = '/resources/kenney_nature-kit/Models/GLTF format/fence_simple.glb';
const FENCE_GATE_GLB = '/resources/kenney_nature-kit/Models/GLTF format/fence_gate.glb';
const FENCED_YARD = Object.freeze([
  { glb: FENCE_GLB, x: -0.5, z: -0.45, yawDeg: 0, scale: 1 },
  { glb: FENCE_GLB, x: 0.5, z: -0.45, yawDeg: 0, scale: 1 },
  { glb: FENCE_GLB, x: -0.45, z: -0.5, yawDeg: 90, scale: 1 },
  { glb: FENCE_GLB, x: -0.45, z: 0.5, yawDeg: 90, scale: 1 },
  { glb: FENCE_GLB, x: 0.45, z: -0.5, yawDeg: -90, scale: 1 },
  { glb: FENCE_GLB, x: 0.45, z: 0.5, yawDeg: -90, scale: 1 },
  { glb: FENCE_GLB, x: -0.5, z: 0.45, yawDeg: 180, scale: 1 },
  { glb: FENCE_GATE_GLB, x: 0.5, z: 0.45, yawDeg: 180, scale: 1 },
]);
const LOG_STACK_GLB = '/resources/kenney_nature-kit/Models/GLTF format/log_stackLarge.glb';
const STONE_GLB = '/resources/kenney_nature-kit/Models/GLTF format/stone_smallA.glb';

/** The pen of a livestock farm: its fence and the fodder in a corner. The animals are drawn by WildlifeController.js (LIVESTOCK in walkerAssets.js). */
const penAsset = ({ type, emoji, inside }) => ({
  source: 'kenneyGlbGroup',
  geometry: { glb: null, sourceKey: null, aliases: [], parts: [...FENCED_YARD, ...inside] },
  transform: { rotationDeg: null, positionOffsetY: 0.1, scale: null },
  presentation: { mode: 'lit', castShadow: true, receiveShadow: true, renderOrder: null, frustumCulled: true, displayColor: null },
  button: { theme: 'crops', editorGroup: null, label: type, tooltip: type, icon: { kind: 'emoji', value: emoji } },
  tags: ['farms', 'building'],
});
const FODDER_GLB = '/resources/kenney_nature-kit/Models/GLTF format/crops_wheatStageB.glb';
const PERCH_GLB = '/resources/kenney_nature-kit/Models/GLTF format/log.glb';

/** The lumberjack's mesh, shared by both lumberjacks (they differ only in the economy catalog). */
const LUMBERJACK_MESH = {
  source: 'kenneyCityKit',
  geometry: {
    glb: null,
    sourceKey: null,
    aliases: [],
    kit: 'industrial',
    buildingId: 'Kenney-Industrial-building-o',
  },
  transform: {
    rotationDeg: null,
    positionOffsetY: 0.2,
    scale: null,
  },
  presentation: {
    mode: 'lit',
    castShadow: true,
    receiveShadow: true,
    renderOrder: null,
    frustumCulled: true,
    displayColor: null,
  },
  button: {
    theme: 'wood',
    editorGroup: null,
    label: 'Bûcheron',
    tooltip: 'Bûcheron',
    icon: { kind: 'png', value: '/resources/kenney_city-kit-industrial_2.0/Previews/building-o.png' },
  },
  tags: ['industry', 'building'],
};

/** The band of the Road Block Kit's colour atlas the dirt of its paths is painted from (the grass is in the third). */
const DIRT_ATLAS_BAND = Object.freeze([0, 0.0625]);
/** Brings the floor of a dirt path (0.152 above the foot of its piece) just above the ground, as the asphalt of the paved roads. */
const DIRT_PATH_OFFSET_Y = -0.1;
/**
 * The edges of a dirt path swing a sixteenth of a tile each way inside its piece: the same zigzag on every tile of a line. The points that swing are put back on the
 * line of the joints, a quarter of a tile from the middle.
 */
const DIRT_STRAIGHT_POINTS = Object.freeze([
  { from: [-0.3125, -0.25], to: [-0.25, -0.25] },
  { from: [0.1875, -0.25], to: [0.25, -0.25] },
  { from: [-0.1875, 0.25], to: [-0.25, 0.25] },
  { from: [0.3125, 0.25], to: [0.25, 0.25] },
]);
const DIRT_END_POINTS = Object.freeze([
  { from: [-0.3125, -0.25], to: [-0.25, -0.25] },
  { from: [0.1875, -0.25], to: [0.25, -0.25] },
]);
const DIRT_TEE_POINTS = Object.freeze([
  { from: [-0.25, 0.3125], to: [-0.25, 0.25] },
  { from: [0.25, 0.1875], to: [0.25, 0.25] },
]);
/** The slabs of the stone path stand 0.05 thick on the ground. */
const STONE_PATH_OFFSET_Y = 0.05;

export const BUILDING_ASSETS = Object.freeze({
  // Champ de blé
  'Farm-Wheat': {
    source: 'kenneyFarmField',
    geometry: {
      glb: '/resources/kenney_nature-kit/Models/GLTF format/crops_dirtDoubleRow.glb',
      sourceKey: null,
      aliases: [],
      kit: null,
      buildingId: null,
    },
    transform: {
      rotationDeg: { x: 0, y: 0, z: 0 },
      // Same clearance as the roads: the ground piece is only 0.05 thick, so it must
      // sit above the terrain surface (a fallow field draws nothing else).
      positionOffsetY: 0.05,
      scale: 1,
    },
    // Assembled field: the ground above + one wheat model per growth stage (nature kit).
    cycleGraphics: cropCycleGraphicsOf('Farm-Wheat'),
    crop: {
      perTile: 2,
      stages: {
        fallow: null,
        growing: { glb: '/resources/kenney_nature-kit/Models/GLTF format/crops_wheatStageA.glb' },
        ripe: { glb: '/resources/kenney_nature-kit/Models/GLTF format/crops_wheatStageB.glb' },
      },
      stageByMonth: cropStagesOf('Farm-Wheat'),
      // No workers → no crop at all (constant fallow); the ghost still previews it.
      requiresStaff: true,
      idleStage: 'fallow',
      previewStage: 'ripe',
    },
    presentation: {
      mode: 'lit',
      castShadow: null,
      receiveShadow: null,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
      instanceable: true,
    },
    button: {
      theme: 'crops',
      editorGroup: null,
      label: 'Farm Wheat',
      tooltip: 'Farm Wheat',
      icon: { kind: 'svg', value: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><path d="M2 22 16 8"/><path d="M3.47 12.53 5 11l1.53 1.53a3.5 3.5 0 0 1 0 4.94L5 19l-1.53-1.53a3.5 3.5 0 0 1 0-4.94Z"/><path d="M7.47 8.53 9 7l1.53 1.53a3.5 3.5 0 0 1 0 4.94L9 15l-1.53-1.53a3.5 3.5 0 0 1 0-4.94Z"/><path d="M11.47 4.53 13 3l1.53 1.53a3.5 3.5 0 0 1 0 4.94L13 11l-1.53-1.53a3.5 3.5 0 0 1 0-4.94Z"/><path d="M20 2h2v2a4 4 0 0 1-4 4h-2V6a4 4 0 0 1 4-4Z"/></svg>' },
    },
    tags: ['farms', 'building'],
  },
  // Champ de carottes
  'Farm-Carrot': {
    source: 'kenneyFarmField',
    geometry: {
      glb: '/resources/kenney_nature-kit/Models/GLTF format/crops_dirtDoubleRow.glb',
      sourceKey: null,
      aliases: [],
      kit: null,
      buildingId: null,
    },
    transform: {
      rotationDeg: { x: 0, y: 0, z: 0 },
      // Same clearance as the wheat field: the ground piece is only 0.05 thick.
      positionOffsetY: 0.05,
      scale: 1,
    },
    // Assembled field like Farm-Wheat. The nature kit has a single (mature) carrot model:
    // the young stage reuses it at half size.
    cycleGraphics: cropCycleGraphicsOf('Farm-Carrot'),
    crop: {
      perTile: 3,
      stages: {
        fallow: null,
        growing: { glb: '/resources/kenney_nature-kit/Models/GLTF format/crop_carrot.glb', scale: 0.5 },
        ripe: { glb: '/resources/kenney_nature-kit/Models/GLTF format/crop_carrot.glb' },
      },
      stageByMonth: cropStagesOf('Farm-Carrot'),
      requiresStaff: true,
      idleStage: 'fallow',
      previewStage: 'ripe',
    },
    presentation: {
      mode: 'lit',
      castShadow: null,
      receiveShadow: null,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
      instanceable: true,
    },
    button: {
      theme: 'crops',
      editorGroup: null,
      label: 'Farm Carrot',
      tooltip: 'Farm Carrot',
      icon: { kind: 'svg', value: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><path d="M2.27 21.7s9.87-3.5 12.73-6.36a4.5 4.5 0 0 0-6.36-6.37C5.77 11.84 2.27 21.7 2.27 21.7zM8.64 14l-2.05-2.04M15.34 15l-2.46-2.46"/><path d="M22 9s-1.33-2-3.5-2C16.86 7 15 9 15 9s1.33 2 3.5 2S22 9 22 9z"/><path d="M15 2s-2 1.33-2 3.5S15 9 15 9s2-1.84 2-3.5C17 3.33 15 2 15 2z"/></svg>' },
    },
    tags: ['farms', 'building'],
  },
  // Champ de choux
  'Farm-Cabbage': {
    source: 'kenneyFarmField',
    geometry: {
      glb: '/resources/kenney_nature-kit/Models/GLTF format/crops_dirtDoubleRow.glb',
      sourceKey: null,
      aliases: [],
      kit: null,
      buildingId: null,
    },
    transform: {
      rotationDeg: { x: 0, y: 0, z: 0 },
      // Same clearance as the other fields: the ground piece is only 0.05 thick.
      positionOffsetY: 0.05,
      scale: 1,
    },
    // Assembled field like Farm-Wheat. The nature kit has no cabbage: the leafy-crop
    // models (2 growth stages) stand in for it.
    cycleGraphics: cropCycleGraphicsOf('Farm-Cabbage'),
    crop: {
      perTile: 2,
      stages: {
        fallow: null,
        growing: { glb: '/resources/kenney_nature-kit/Models/GLTF format/crops_leafsStageA.glb' },
        ripe: { glb: '/resources/kenney_nature-kit/Models/GLTF format/crops_leafsStageB.glb' },
      },
      stageByMonth: cropStagesOf('Farm-Cabbage'),
      requiresStaff: true,
      idleStage: 'fallow',
      previewStage: 'ripe',
    },
    presentation: {
      mode: 'lit',
      castShadow: null,
      receiveShadow: null,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
      instanceable: true,
    },
    button: {
      theme: 'crops',
      editorGroup: null,
      label: 'Farm Cabbage',
      tooltip: 'Farm Cabbage',
      icon: { kind: 'svg', value: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 22c1.25-.987 2.27-1.975 3.9-2.2a5.56 5.56 0 0 1 3.8 1.5 4 4 0 0 0 6.187-2.353 3.5 3.5 0 0 0 3.69-5.116A3.5 3.5 0 0 0 20.95 8 3.5 3.5 0 1 0 16 3.05a3.5 3.5 0 0 0-5.831 1.373 3.5 3.5 0 0 0-5.116 3.69 4 4 0 0 0-2.348 6.155C3.499 15.42 4.409 16.712 4.2 18.1 3.926 19.743 3.014 20.732 2 22"/><path d="M2 22 17 7"/></svg>' },
    },
    tags: ['farms', 'building'],
  },
  // Champ d'oliviers — assembled like the crop fields, but with the nature kit's small trees planted on the dirt
  // rows. No seasonal crop icons: those are the food icons of the crop fields.
  'Farm-Olive': {
    source: 'kenneyFarmField',
    geometry: {
      glb: '/resources/kenney_nature-kit/Models/GLTF format/crops_dirtDoubleRow.glb',
      sourceKey: null,
      aliases: [],
      kit: null,
      buildingId: null,
    },
    transform: {
      rotationDeg: { x: 0, y: 0, z: 0 },
      positionOffsetY: 0.05,
      scale: 1,
    },
    crop: {
      perTile: 1,
      stages: {
        fallow: null,
        growing: { glb: '/resources/kenney_nature-kit/Models/GLTF format/tree_small.glb', scale: 0.5 },
        ripe: { glb: '/resources/kenney_nature-kit/Models/GLTF format/tree_small.glb' },
      },
      // The trees stay: what changes is their fruit's season.
      stageByMonth: cropStagesOf('Farm-Olive', 'ripe'),
      requiresStaff: true,
      idleStage: 'fallow',
      previewStage: 'ripe',
    },
    presentation: {
      mode: 'lit',
      castShadow: null,
      receiveShadow: null,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
      instanceable: true,
    },
    button: {
      theme: 'crops',
      editorGroup: null,
      label: 'Champ d\'oliviers',
      tooltip: 'Champ d\'oliviers',
      icon: { kind: 'emoji', value: '🫒' },
    },
    tags: ['farms', 'building'],
  },
  'Farm-Turnip': fieldAsset({ type: 'Farm-Turnip', perTile: 3, growing: { model: 'crop_turnip', scale: 0.5 }, ripe: { model: 'crop_turnip' }, emoji: '🌱' }),
  'Farm-Melon': fieldAsset({ type: 'Farm-Melon', perTile: 2, growing: { model: 'crop_melon', scale: 0.4 }, ripe: { model: 'crop_melon' }, emoji: '🍈' }),
  'Farm-Pumpkin': fieldAsset({ type: 'Farm-Pumpkin', perTile: 2, growing: { model: 'crop_pumpkin', scale: 0.4 }, ripe: { model: 'crop_pumpkin' }, emoji: '🎃' }),
  'Farm-Hens': penAsset({ type: 'Farm-Hens', emoji: '🐔', inside: [{ glb: FODDER_GLB, x: -0.75, z: -0.75, yawDeg: 0, scale: 0.6 }, { glb: PERCH_GLB, x: 0.7, z: -0.75, yawDeg: 0, scale: 0.6 }] }),
  'Farm-Cows': penAsset({ type: 'Farm-Cows', emoji: '🐄', inside: [{ glb: FODDER_GLB, x: -0.75, z: -0.75, yawDeg: 0, scale: 0.8 }, { glb: FODDER_GLB, x: -0.4, z: -0.75, yawDeg: 90, scale: 0.8 }] }),
  // Grenier (id Windmill-001; taille alignée sur houses, override explicite)
  'Windmill-001': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-j',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: null,
      receiveShadow: null,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      theme: 'food-hub',
      editorGroup: null,
      label: 'Grenier',
      tooltip: 'Stocke les vivres',
      icon: { kind: 'png', value: '/resources/kenney_city-kit-industrial_2.0/Previews/building-j.png' },
    },
    tags: ['industry', 'building'],
  },
  // Marché (red stall) — the one placeable market
  'Market-Stall-Red': {
    source: 'kenneyCityKit',
    // The generic road icon is too big for a market stall's mesh (tune with /placement.html).
    statusIcons: { road: { scale: { x: 0.35, y: 0.35, z: 1 } } },
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-c',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: null,
      receiveShadow: null,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
      instanceable: true,
    },
    button: {
      theme: 'commerce',
      editorGroup: null,
      label: 'Market Stall Red',
      tooltip: 'Market Stall Red',
      icon: { kind: 'png', value: '/resources/kenney_city-kit-commercial_2.1/Previews/building-c.png' },
    },
    tags: ['markets', 'building'],
  },
  // Chemin de terre
  'DirtPath-001': {
    source: 'kenneyGlb',
    geometry: {
      glb: '/resources/kenney_road-block-kit_2.0/Models/GLB format/dirt-path-straight.glb',
      // The piece is a block of grass with the path on it: only the path is drawn, on the game's own ground.
      atlasBand: DIRT_ATLAS_BAND,
      movedPoints: DIRT_STRAIGHT_POINTS,
      sourceKey: null,
      aliases: [],
      kit: null,
      buildingId: null,
    },
    transform: {
      rotationDeg: { x: 0, y: 0, z: 0 },
      positionOffsetY: DIRT_PATH_OFFSET_Y,
      scale: 1,
    },
    presentation: {
      mode: 'lit',
      ghostStyle: 'preview',
      castShadow: null,
      receiveShadow: null,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      group: 'artisans',
      theme: 'roads',
      editorGroup: null,
      label: 'Chemin de terre',
      tooltip: 'Chemin de terre — forme automatique en glissant ; S/R ne servent que pour une case isolée',
      icon: { kind: 'png', value: '/resources/kenney_road-block-kit_2.0/Previews/dirt-path-straight.png' },
    },
    tags: ['infrastructure', 'building', 'road'],
    roadSides: ['north', 'south'],
    selectableMeshes: ['DirtPath-001', 'DirtPath-Bend-001', 'DirtPath-Tee-001', 'DirtPath-Cross-001', 'DirtPath-End-001'],
  },
  // Chemin de terre (virage)
  'DirtPath-Bend-001': {
    source: 'kenneyGlb',
    geometry: {
      glb: '/resources/kenney_road-block-kit_2.0/Models/GLB format/dirt-path-corner.glb',
      // The piece is a block of grass with the path on it: only the path is drawn, on the game's own ground.
      atlasBand: DIRT_ATLAS_BAND,
      sourceKey: null,
      aliases: [],
      kit: null,
      buildingId: null,
    },
    transform: {
      rotationDeg: { x: 0, y: 0, z: 0 },
      positionOffsetY: DIRT_PATH_OFFSET_Y,
      scale: 1,
    },
    presentation: {
      mode: 'lit',
      ghostStyle: 'preview',
      castShadow: null,
      receiveShadow: null,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct entry — selected via the S key on DirtPath-001
    tags: ['infrastructure', 'building', 'road'],
    roadSides: ['east', 'south'],
  },
  // Chemin de terre (croisement)
  'DirtPath-Cross-001': {
    source: 'kenneyGlb',
    geometry: {
      glb: '/resources/kenney_road-block-kit_2.0/Models/GLB format/dirt-path-crossing.glb',
      // The piece is a block of grass with the path on it: only the path is drawn, on the game's own ground.
      atlasBand: DIRT_ATLAS_BAND,
      sourceKey: null,
      aliases: [],
      kit: null,
      buildingId: null,
    },
    transform: {
      rotationDeg: { x: 0, y: 0, z: 0 },
      positionOffsetY: DIRT_PATH_OFFSET_Y,
      scale: 1,
    },
    presentation: {
      mode: 'lit',
      ghostStyle: 'preview',
      castShadow: null,
      receiveShadow: null,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct entry — selected via the S key on DirtPath-001
    tags: ['infrastructure', 'building', 'road'],
    roadSides: ['north', 'east', 'south', 'west'],
  },
  // Chemin de terre (T)
  'DirtPath-Tee-001': {
    source: 'kenneyGlb',
    geometry: {
      glb: '/resources/kenney_road-block-kit_2.0/Models/GLB format/dirt-path-junction.glb',
      // The piece is a block of grass with the path on it: only the path is drawn, on the game's own ground.
      atlasBand: DIRT_ATLAS_BAND,
      movedPoints: DIRT_TEE_POINTS,
      sourceKey: null,
      aliases: [],
      kit: null,
      buildingId: null,
    },
    transform: {
      rotationDeg: { x: 0, y: 0, z: 0 },
      positionOffsetY: DIRT_PATH_OFFSET_Y,
      scale: 1,
    },
    presentation: {
      mode: 'lit',
      ghostStyle: 'preview',
      castShadow: null,
      receiveShadow: null,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct entry — selected via the S key on DirtPath-001
    tags: ['infrastructure', 'building', 'road'],
    roadSides: ['north', 'east', 'west'],
  },
  // Chemin de terre (bout)
  'DirtPath-End-001': {
    source: 'kenneyGlb',
    geometry: {
      glb: '/resources/kenney_road-block-kit_2.0/Models/GLB format/dirt-path-end.glb',
      // The piece is a block of grass with the path on it: only the path is drawn, on the game's own ground.
      atlasBand: DIRT_ATLAS_BAND,
      movedPoints: DIRT_END_POINTS,
      sourceKey: null,
      aliases: [],
      kit: null,
      buildingId: null,
    },
    transform: {
      rotationDeg: { x: 0, y: 0, z: 0 },
      positionOffsetY: DIRT_PATH_OFFSET_Y,
      scale: 1,
    },
    presentation: {
      mode: 'lit',
      ghostStyle: 'preview',
      castShadow: null,
      receiveShadow: null,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct entry — selected via the S key on DirtPath-001
    tags: ['infrastructure', 'building', 'road'],
    roadSides: ['north'],
  },
  // Chemin de pierre
  'StonePath-001': {
    source: 'kenneyGlb',
    geometry: {
      glb: '/resources/kenney_nature-kit/Models/GLTF format/path_stone.glb',
      sourceKey: null,
      aliases: [],
      kit: null,
      buildingId: null,
    },
    transform: {
      rotationDeg: { x: 0, y: 0, z: 0 },
      positionOffsetY: STONE_PATH_OFFSET_Y,
      scale: 1,
    },
    presentation: {
      mode: 'lit',
      matte: true,
      ghostStyle: 'preview',
      castShadow: null,
      receiveShadow: null,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      group: 'artisans',
      theme: 'roads',
      editorGroup: null,
      label: 'Chemin de pierre',
      tooltip: 'Chemin de pierre — forme automatique en glissant ; S/R ne servent que pour une case isolée',
      icon: { kind: 'png', value: '/icons/path-stone.png' },
    },
    tags: ['infrastructure', 'building', 'road'],
    roadSides: ['west', 'east'],
    selectableMeshes: ['StonePath-001', 'StonePath-Bend-001', 'StonePath-Tee-001', 'StonePath-Cross-001', 'StonePath-End-001'],
  },
  // Chemin de pierre (virage)
  'StonePath-Bend-001': {
    source: 'kenneyGlb',
    geometry: {
      glb: '/resources/kenney_nature-kit/Models/GLTF format/path_stoneCorner.glb',
      sourceKey: null,
      aliases: [],
      kit: null,
      buildingId: null,
    },
    transform: {
      rotationDeg: { x: 0, y: 0, z: 0 },
      positionOffsetY: STONE_PATH_OFFSET_Y,
      scale: 1,
    },
    presentation: {
      mode: 'lit',
      matte: true,
      ghostStyle: 'preview',
      castShadow: null,
      receiveShadow: null,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct entry — selected via the S key on StonePath-001
    tags: ['infrastructure', 'building', 'road'],
    roadSides: ['west', 'south'],
  },
  // Chemin de pierre (croisement)
  'StonePath-Cross-001': {
    source: 'kenneyGlb',
    geometry: {
      glb: '/resources/kenney_nature-kit/Models/GLTF format/path_stoneCircle.glb',
      sourceKey: null,
      aliases: [],
      kit: null,
      buildingId: null,
    },
    transform: {
      rotationDeg: { x: 0, y: 0, z: 0 },
      positionOffsetY: STONE_PATH_OFFSET_Y,
      scale: 1,
    },
    presentation: {
      mode: 'lit',
      matte: true,
      ghostStyle: 'preview',
      castShadow: null,
      receiveShadow: null,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct entry — selected via the S key on StonePath-001
    tags: ['infrastructure', 'building', 'road'],
    roadSides: ['north', 'east', 'south', 'west'],
  },
  // Chemin de pierre (T) : le kit n'a pas de T en dalles, le rond de dalles relie les côtés comme au croisement
  'StonePath-Tee-001': {
    source: 'kenneyGlb',
    geometry: {
      glb: '/resources/kenney_nature-kit/Models/GLTF format/path_stoneCircle.glb',
      sourceKey: null,
      aliases: [],
      kit: null,
      buildingId: null,
    },
    transform: {
      rotationDeg: { x: 0, y: 0, z: 0 },
      positionOffsetY: STONE_PATH_OFFSET_Y,
      scale: 1,
    },
    presentation: {
      mode: 'lit',
      matte: true,
      ghostStyle: 'preview',
      castShadow: null,
      receiveShadow: null,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct entry — selected via the S key on StonePath-001
    tags: ['infrastructure', 'building', 'road'],
    roadSides: ['north', 'east', 'west'],
  },
  // Chemin de pierre (bout)
  'StonePath-End-001': {
    source: 'kenneyGlb',
    geometry: {
      glb: '/resources/kenney_nature-kit/Models/GLTF format/path_stoneEnd.glb',
      sourceKey: null,
      aliases: [],
      kit: null,
      buildingId: null,
    },
    transform: {
      rotationDeg: { x: 0, y: 0, z: 0 },
      positionOffsetY: STONE_PATH_OFFSET_Y,
      scale: 1,
    },
    presentation: {
      mode: 'lit',
      matte: true,
      ghostStyle: 'preview',
      castShadow: null,
      receiveShadow: null,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct entry — selected via the S key on StonePath-001
    tags: ['infrastructure', 'building', 'road'],
    roadSides: ['east'],
  },
  // Route en macadam
  'MacadamRoad-001': {
    source: 'kenneyGlb',
    geometry: {
      glb: '/resources/kenney_city-kit-roads/Models/GLB format/road-straight.glb',
      sourceKey: null,
      aliases: [],
      kit: null,
      buildingId: null,
    },
    transform: {
      // Yaw only (degrees): the Kenney road pieces are flat, Y-up, 1×1 tiles.
      rotationDeg: { x: 0, y: 0, z: 0 },
      positionOffsetY: 0.05,
      scale: 1,
    },
    presentation: {
      mode: 'lit',
      ghostStyle: 'preview',
      // The Kenney asphalt is dark and blends with the walkers: >1 lightens the whole piece.
      brightness: 1.5,
      castShadow: null,
      receiveShadow: null,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      group: 'artisans',
      theme: 'roads',
      editorGroup: null,
      label: 'Route en macadam',
      tooltip: 'Route en macadam — forme automatique en glissant ; S/R ne servent que pour une case isolée',
      icon: { kind: 'svg', value: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="2" x2="12" y2="22"/><line x1="8" y1="8" x2="8" y2="10"/><line x1="16" y1="8" x2="16" y2="10"/><line x1="8" y1="14" x2="8" y2="16"/><line x1="16" y1="14" x2="16" y2="16"/></svg>' },
    },
    tags: ['infrastructure', 'building', 'road'],
    // Which sides of its tile the asphalt reaches when the mesh is unturned (north = -y, east = +x, south = +y,
    // west = -x), read off the GLB. Each R step turns them a quarter counter-clockwise (east → north → west → south);
    // `transform.rotationDeg.y` turns them further. What the adaptive road drag picks pieces from.
    roadSides: ['west', 'east'],
    // Ordered catalog ids the S key cycles through while this tool is active
    // (the first one is the default). Each id is a full catalog entry of its
    // own, so the placed tile keeps that id; R still rotates whichever mesh is
    // selected. See resolveBuildingMesh.js's resolveSelectedMeshId.
    selectableMeshes: ['MacadamRoad-001', 'MacadamRoad-Right-001', 'MacadamRoad-Tee-001', 'MacadamRoad-Cross-001', 'MacadamRoad-End-001'],
  },
  // Route en macadam (virage droite, réutilise le mesh MacadamRoad-001)
  'MacadamRoad-Right-001': {
    source: 'kenneyGlb',
    geometry: {
      glb: '/resources/kenney_city-kit-roads/Models/GLB format/road-bend.glb',
      sourceKey: null,
      aliases: [],
      kit: null,
      buildingId: null,
    },
    transform: {
      // Yaw only (degrees): the Kenney road pieces are flat, Y-up, 1×1 tiles.
      rotationDeg: { x: 0, y: 0, z: 0 },
      positionOffsetY: 0.05,
      scale: 1,
    },
    presentation: {
      mode: 'lit',
      ghostStyle: 'preview',
      // The Kenney asphalt is dark and blends with the walkers: >1 lightens the whole piece.
      brightness: 1.5,
      castShadow: null,
      receiveShadow: null,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — right-turn variant of MacadamRoad-001, selected via R-key rotation cycling, never placed directly by clicking a button
    tags: ['infrastructure', 'building', 'road'],
    // Which sides of its tile the asphalt reaches when the mesh is unturned (north = -y, east = +x, south = +y,
    // west = -x), read off the GLB. Each R step turns them a quarter counter-clockwise (east → north → west → south);
    // `transform.rotationDeg.y` turns them further. What the adaptive road drag picks pieces from.
    roadSides: ['west', 'south'],
  },
  // Route en macadam (virage gauche, réutilise le mesh MacadamRoad-001)
  'MacadamRoad-Left-001': {
    source: 'kenneyGlb',
    geometry: {
      glb: '/resources/kenney_city-kit-roads/Models/GLB format/road-bend.glb',
      sourceKey: null,
      aliases: [],
      kit: null,
      buildingId: null,
    },
    transform: {
      // Yaw only (degrees): the Kenney road pieces are flat, Y-up, 1×1 tiles.
      rotationDeg: { x: 0, y: 180, z: 0 },
      positionOffsetY: 0.05,
      scale: 1,
    },
    presentation: {
      mode: 'lit',
      ghostStyle: 'preview',
      // The Kenney asphalt is dark and blends with the walkers: >1 lightens the whole piece.
      brightness: 1.5,
      castShadow: null,
      receiveShadow: null,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — left-turn variant of MacadamRoad-001, selected via R-key rotation cycling, never placed directly by clicking a button
    tags: ['infrastructure', 'building', 'road'],
    // Which sides of its tile the asphalt reaches when the mesh is unturned (north = -y, east = +x, south = +y,
    // west = -x), read off the GLB. Each R step turns them a quarter counter-clockwise (east → north → west → south);
    // `transform.rotationDeg.y` turns them further. What the adaptive road drag picks pieces from.
    roadSides: ['west', 'south'],
  },
  // Croisement (réutilise le mesh MacadamRoad-001)
  'MacadamRoad-Cross-001': {
    source: 'kenneyGlb',
    geometry: {
      glb: '/resources/kenney_city-kit-roads/Models/GLB format/road-crossroad.glb',
      sourceKey: null,
      aliases: [],
      kit: null,
      buildingId: null,
    },
    transform: {
      // Yaw only (degrees): the Kenney road pieces are flat, Y-up, 1×1 tiles.
      rotationDeg: { x: 0, y: 0, z: 0 },
      positionOffsetY: 0.05,
      scale: 1,
    },
    presentation: {
      mode: 'lit',
      ghostStyle: 'preview',
      // The Kenney asphalt is dark and blends with the walkers: >1 lightens the whole piece.
      brightness: 1.5,
      castShadow: null,
      receiveShadow: null,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — crossroad variant of MacadamRoad-001, selected via R-key rotation cycling, never placed directly by clicking a button
    tags: ['infrastructure', 'building', 'road'],
    // Which sides of its tile the asphalt reaches when the mesh is unturned (north = -y, east = +x, south = +y,
    // west = -x), read off the GLB. Each R step turns them a quarter counter-clockwise (east → north → west → south);
    // `transform.rotationDeg.y` turns them further. What the adaptive road drag picks pieces from.
    roadSides: ['north', 'east', 'south', 'west'],
  },
  // Route en macadam (T, variante sélectionnable par S, jamais un bouton à part)
  'MacadamRoad-Tee-001': {
    source: 'kenneyGlb',
    geometry: {
      glb: '/resources/kenney_city-kit-roads/Models/GLB format/road-intersection.glb',
      sourceKey: null,
      aliases: [],
      kit: null,
      buildingId: null,
    },
    transform: {
      rotationDeg: { x: 0, y: 0, z: 0 },
      positionOffsetY: 0.05,
      scale: 1,
    },
    presentation: {
      mode: 'lit',
      ghostStyle: 'preview',
      // The Kenney asphalt is dark and blends with the walkers: >1 lightens the whole piece.
      brightness: 1.5,
      castShadow: null,
      receiveShadow: null,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — selected via the S key on MacadamRoad-001
    tags: ['infrastructure', 'building', 'road'],
    // Which sides of its tile the asphalt reaches when the mesh is unturned (north = -y, east = +x, south = +y,
    // west = -x), read off the GLB. Each R step turns them a quarter counter-clockwise (east → north → west → south);
    // `transform.rotationDeg.y` turns them further. What the adaptive road drag picks pieces from.
    roadSides: ['west', 'east', 'south'],
  },
  // Bout de chemin (variante sélectionnable par S, jamais un bouton à part)
  'MacadamRoad-End-001': {
    source: 'kenneyGlb',
    geometry: {
      glb: '/resources/kenney_city-kit-roads/Models/GLB format/road-end.glb',
      sourceKey: null,
      aliases: [],
      kit: null,
      buildingId: null,
    },
    transform: {
      rotationDeg: { x: 0, y: 0, z: 0 },
      positionOffsetY: 0.05,
      scale: 1,
    },
    presentation: {
      mode: 'lit',
      ghostStyle: 'preview',
      // The Kenney asphalt is dark and blends with the walkers: >1 lightens the whole piece.
      brightness: 1.5,
      castShadow: null,
      receiveShadow: null,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — selected via the S key on MacadamRoad-001
    tags: ['infrastructure', 'building', 'road'],
    // Which sides of its tile the asphalt reaches when the mesh is unturned (north = -y, east = +x, south = +y,
    // west = -x), read off the GLB. Each R step turns them a quarter counter-clockwise (east → north → west → south);
    // `transform.rotationDeg.y` turns them further. What the adaptive road drag picks pieces from.
    roadSides: ['east'],
  },
  // Citerne — the Kenney Industrial detail-tank-large mesh (economy and footprint keyed to 'WaterTank').
  'WaterTank': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-detail-tank-large',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      theme: 'water',
      editorGroup: null,
      label: 'Citerne',
      tooltip: 'Citerne',
      icon: { kind: 'png', value: '/resources/kenney_city-kit-industrial_2.0/Previews/detail-tank-large.png' },
    },
    tags: ['public', 'building'],
  },
  // Fire and police stations, the two power plants (2026-10-11): Kenney meshes borrowed like every service building.
  'FireStation': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-s',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      theme: 'safety',
      editorGroup: null,
      label: 'Caserne de pompiers',
      tooltip: 'Caserne de pompiers',
      icon: { kind: 'png', value: '/resources/kenney_city-kit-industrial_2.0/Previews/building-s.png' },
    },
    tags: ['public', 'building'],
  },
  'PoliceStation': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-h',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      theme: 'safety',
      editorGroup: null,
      label: 'Poste de police',
      tooltip: 'Poste de police',
      icon: { kind: 'png', value: '/resources/kenney_city-kit-commercial_2.1/Previews/building-h.png' },
    },
    tags: ['public', 'building'],
  },
  'CoalPlant': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-l',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      theme: 'energy',
      editorGroup: null,
      label: 'Centrale à charbon',
      tooltip: 'Centrale à charbon',
      icon: { kind: 'png', value: '/resources/kenney_city-kit-industrial_2.0/Previews/building-l.png' },
    },
    tags: ['industrial', 'building'],
  },
  'PetrolPlant': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-c',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      theme: 'energy',
      editorGroup: null,
      label: 'Centrale à pétrole',
      tooltip: 'Centrale à pétrole',
      icon: { kind: 'png', value: '/resources/kenney_city-kit-industrial_2.0/Previews/building-c.png' },
    },
    tags: ['industrial', 'building'],
  },
  // Centrale nucléaire — several Kenney meshes on one 5×4 plot (`geometry.parts`, offsets in tiles from the plot's centre):
  // the main hall (building-b), two cooling stacks (chimney-large, chimney-small ×2) and the tanks (detail-tank-large, detail-tank ×2).
  'NuclearPlant': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-b',
      parts: [
        { buildingId: 'Kenney-Industrial-building-b', x: -1, z: 1 },
        { buildingId: 'Kenney-Industrial-detail-tank-large', x: -1.5, z: -1 },
        { buildingId: 'Kenney-Industrial-chimney-large', x: 1.5, z: -1 },
        { buildingId: 'Kenney-Industrial-chimney-small', x: 0, z: -1.5 },
        { buildingId: 'Kenney-Industrial-detail-tank', x: 0, z: -0.5 },
        { buildingId: 'Kenney-Industrial-chimney-small', x: 1, z: 0.5 },
        { buildingId: 'Kenney-Industrial-detail-tank', x: 2, z: 1.5 },
      ],
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      theme: 'energy',
      editorGroup: null,
      label: 'Centrale nucléaire',
      tooltip: 'Centrale nucléaire',
      icon: { kind: 'png', value: '/resources/kenney_city-kit-industrial_2.0/Previews/building-b.png' },
    },
    tags: ['industrial', 'building'],
  },
  // ---- kenneyCityKit ----
  // Commerce — building-a — kept as its own entry (button: null) so its own
  // economy/footprint facts (auto-folded from kenneyCityKitRegistry.generated.js,
  // unrenameable) always have a renderer. Market-Stall below borrows its
  // geometry (copy, not move) to reassign the transverse "Market-Stall" id.
  'Kenney-Commercial-building-a': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-a',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no placeable id uses this mesh (Market-Stall-Red is the one placeable market)
    tags: ['commercial', 'building'],
  },
  // Commerce — building-b
  'Kenney-Commercial-building-b': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-b',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'building'],
  },
  // École primaire — la geometry de Kenney Commercial building-b (1×1, « no gameplay role yet » jusque-là); economy/footprint keyed to 'PrimarySchool'. Education-layer service,
  // the first one of the savants.
  'PrimarySchool': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-b',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      theme: 'education',
      editorGroup: null,
      label: 'École primaire',
      tooltip: 'École primaire',
      icon: { kind: 'png', value: '/resources/kenney_city-kit-commercial_2.1/Previews/building-b.png' },
    },
    tags: ['public', 'building'],
  },
  // Commerce — building-c
  'Kenney-Commercial-building-c': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-c',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'building'],
  },
  // Commerce — building-d
  // Bibliothèque (below) réassigne cette geometry — plus d'entrée carousel
  // "Commerce" distincte pour building-d, voir Library.
  'Kenney-Commercial-building-d': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-d',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — Library (below) is the placeable id for this mesh
    tags: ['commercial', 'building'],
  },
  // Bibliothèque — RÉASSIGNÉ au kit Kenney Commercial building-d (geometry
  // copied from Kenney-Commercial-building-d above; economy/footprint stay
  // keyed to 'Library', untouched). Education-layer service — see
  // shared/asset-economy/buildingEconomy.js.
  'Library': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-d',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      theme: 'education',
      editorGroup: null,
      label: 'Bibliothèque',
      tooltip: 'Bibliothèque',
      icon: { kind: 'png', value: '/resources/kenney_city-kit-commercial_2.1/Previews/building-d.png' },
    },
    tags: ['public', 'building'],
  },
  // Commerce — building-e
  'Kenney-Commercial-building-e': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-e',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'building'],
  },
  // Cabinet médical (below) réassigne cette geometry — plus d'entrée
  // carousel "Commerce" distincte pour building-f, voir Doctor.
  'Kenney-Commercial-building-f': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-f',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — Doctor (below) is the placeable id for this mesh
    tags: ['commercial', 'building'],
  },
  // Cabinet médical — RÉASSIGNÉ au kit Kenney Commercial building-f
  // (geometry copied from Kenney-Commercial-building-f above; economy/
  // footprint stay keyed to 'Doctor', untouched). Medical-layer service.
  'Doctor': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-f',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      theme: 'health',
      editorGroup: null,
      label: 'Cabinet médical',
      tooltip: 'Cabinet médical',
      icon: { kind: 'png', value: '/resources/kenney_city-kit-commercial_2.1/Previews/building-f.png' },
    },
    tags: ['public', 'building'],
  },
  // Commerce — building-g
  'Kenney-Commercial-building-g': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-g',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'building'],
  },
  // Commerce — building-h
  'Kenney-Commercial-building-h': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-h',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'building'],
  },
  // Collège-Lycée (below) réassigne cette geometry — plus d'entrée carousel
  // "Commerce" distincte pour building-i, voir School.
  'Kenney-Commercial-building-i': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-i',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — School (below) is the placeable id for this mesh
    tags: ['commercial', 'building'],
  },
  // Collège-Lycée (id 'School') — RÉASSIGNÉ au kit Kenney Commercial building-i (geometry copied
  // from Kenney-Commercial-building-i above; economy/footprint stay keyed
  // to 'School', untouched). Education-layer service.
  'School': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-i',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      theme: 'education',
      editorGroup: null,
      label: 'Collège-Lycée',
      tooltip: 'Collège-Lycée',
      icon: { kind: 'png', value: '/resources/kenney_city-kit-commercial_2.1/Previews/building-i.png' },
    },
    tags: ['public', 'building'],
  },
  // Hôpital (below) réassigne cette geometry — plus d'entrée carousel
  // "Commerce" distincte pour building-j, voir Hospital.
  'Kenney-Commercial-building-j': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-j',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — Hospital (below) is the placeable id for this mesh
    tags: ['commercial', 'building'],
  },
  // Hôpital — RÉASSIGNÉ au kit Kenney Commercial building-j (geometry
  // copied from Kenney-Commercial-building-j above; economy/footprint stay
  // keyed to 'Hospital', untouched). Medical-layer service.
  'Hospital': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-j',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      theme: 'health',
      editorGroup: null,
      label: 'Hôpital',
      tooltip: 'Hôpital',
      icon: { kind: 'png', value: '/resources/kenney_city-kit-commercial_2.1/Previews/building-j.png' },
    },
    tags: ['public', 'building'],
  },
  // Commerce — building-k
  'Kenney-Commercial-building-k': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-k',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'building'],
  },
  // Commerce — building-l
  'Kenney-Commercial-building-l': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-l',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'building'],
  },
  // Cinéma (below) réassigne cette geometry — plus d'entrée carousel
  // "Commerce" distincte pour building-m, voir Cinema.
  'Kenney-Commercial-building-m': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-m',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — Cinema (below) is the placeable id for this mesh
    tags: ['commercial', 'building'],
  },
  // Cinéma — RÉASSIGNÉ au kit Kenney Commercial building-m (geometry copied
  // from Kenney-Commercial-building-m above; economy/footprint stay keyed
  // to 'Cinema', untouched). Entertainment-layer service.
  'Cinema': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-m',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      theme: 'leisure',
      editorGroup: null,
      label: 'Cinéma',
      tooltip: 'Cinéma',
      icon: { kind: 'png', value: '/resources/kenney_city-kit-commercial_2.1/Previews/building-m.png' },
    },
    tags: ['public', 'building'],
  },
  // Théâtre (below) réassigne cette geometry — plus d'entrée carousel
  // "Commerce" distincte pour building-n, voir Theatre.
  'Kenney-Commercial-building-n': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-n',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — Theatre (below) is the placeable id for this mesh
    tags: ['commercial', 'building'],
  },
  // Théâtre — RÉASSIGNÉ au kit Kenney Commercial building-n (geometry
  // copied from Kenney-Commercial-building-n above; economy/footprint stay
  // keyed to 'Theatre', untouched). Entertainment-layer service.
  'Theatre': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-n',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      theme: 'leisure',
      editorGroup: null,
      label: 'Théâtre',
      tooltip: 'Théâtre',
      icon: { kind: 'png', value: '/resources/kenney_city-kit-commercial_2.1/Previews/building-n.png' },
    },
    tags: ['public', 'building'],
  },
  // Commerce — building-skyscraper-a
  'Kenney-Commercial-building-skyscraper-a': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-skyscraper-a',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — Bank (below) is the placeable id for this mesh
    tags: ['commercial', 'building'],
  },
  // Banque — reassigned to Kenney Commercial building-skyscraper-a (geometry copied from
  // Kenney-Commercial-building-skyscraper-a above; economy/footprint stay keyed to 'Bank'). A tower, not a
  // shop front — the 5 skyscraper prefabs were all unused, so this one marks the bank apart from the
  // low-rise shop shapes the other commerce buildings already wear.
  'Bank': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-skyscraper-a',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      theme: 'commerce',
      editorGroup: null,
      label: 'Banque',
      tooltip: "Prête à la ville et reçoit l'épargne des habitants",
      icon: { kind: 'png', value: '/resources/kenney_city-kit-commercial_2.1/Previews/building-skyscraper-a.png' },
    },
    tags: ['markets', 'building'],
  },
  // Banque centrale — Kenney Commercial building-skyscraper-b (economy/footprint keyed to 'CentralBank'): a tower like the bank's, the next skyscraper of the
  // kit, so the state's institution of money stands apart from the shop fronts.
  'CentralBank': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-skyscraper-b',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      theme: 'state',
      editorGroup: null,
      label: 'Banque centrale',
      tooltip: "Fixe le taux directeur ; deux fondateurs y sont nommés, payés par la ville",
      icon: { kind: 'png', value: '/resources/kenney_city-kit-commercial_2.1/Previews/building-skyscraper-b.png' },
    },
    tags: ['public', 'building'],
  },
  // Assurances — Kenney Commercial building-skyscraper-c (economy/footprint keyed to 'Insurance'): an office tower, the next skyscraper of the kit after the two banks'.
  // Every insurance company wears this same model; the company is told apart by the id its building keeps (see insuranceCompanies.js).
  'Insurance': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-skyscraper-c',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      theme: 'commerce',
      editorGroup: null,
      label: 'Assurances',
      tooltip: 'Une compagnie d’assurance : indemnise les habitants affiliés pendant un arrêt maladie',
      icon: { kind: 'png', value: '/resources/kenney_city-kit-commercial_2.1/Previews/building-skyscraper-c.png' },
    },
    tags: ['markets', 'building'],
  },
  // Commerce — building-skyscraper-b
  'Kenney-Commercial-building-skyscraper-b': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-skyscraper-b',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'building'],
  },
  // Commerce — building-skyscraper-c
  'Kenney-Commercial-building-skyscraper-c': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-skyscraper-c',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'building'],
  },
  // Commerce — building-skyscraper-d
  'Kenney-Commercial-building-skyscraper-d': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-skyscraper-d',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'building'],
  },
  // Commerce — building-skyscraper-e
  'Kenney-Commercial-building-skyscraper-e': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-skyscraper-e',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'building'],
  },
  // Commerce simplifié — low-detail-building-a (kit commercial — kept as its own entry, no gameplay role yet)
  'Kenney-Commercial-low-detail-building-a': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-low-detail-building-a',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'building'],
  },
  // Commerce simplifié — low-detail-building-b (kit commercial — kept as its own entry, no gameplay role yet)
  'Kenney-Commercial-low-detail-building-b': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-low-detail-building-b',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'building'],
  },
  // Commerce simplifié — low-detail-building-c (kit commercial — kept as its own entry, no gameplay role yet)
  'Kenney-Commercial-low-detail-building-c': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-low-detail-building-c',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'building'],
  },
  // Commerce simplifié — low-detail-building-d (kit commercial — kept as its own entry, no gameplay role yet)
  'Kenney-Commercial-low-detail-building-d': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-low-detail-building-d',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'building'],
  },
  // Commerce simplifié — low-detail-building-e (kit commercial — kept as its own entry, no gameplay role yet)
  'Kenney-Commercial-low-detail-building-e': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-low-detail-building-e',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'building'],
  },
  // Commerce simplifié — low-detail-building-f (kit commercial — kept as its own entry, no gameplay role yet)
  'Kenney-Commercial-low-detail-building-f': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-low-detail-building-f',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'building'],
  },
  // Commerce simplifié — low-detail-building-g (kit commercial — kept as its own entry, no gameplay role yet)
  'Kenney-Commercial-low-detail-building-g': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-low-detail-building-g',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'building'],
  },
  // Commerce simplifié — low-detail-building-h (kit commercial — kept as its own entry, no gameplay role yet)
  'Kenney-Commercial-low-detail-building-h': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-low-detail-building-h',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'building'],
  },
  // Commerce simplifié — low-detail-building-i (kit commercial — kept as its own entry, no gameplay role yet)
  'Kenney-Commercial-low-detail-building-i': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-low-detail-building-i',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'building'],
  },
  // Commerce simplifié — low-detail-building-j (kit commercial — kept as its own entry, no gameplay role yet)
  'Kenney-Commercial-low-detail-building-j': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-low-detail-building-j',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'building'],
  },
  // Commerce simplifié — low-detail-building-k (kit commercial — kept as its own entry, no gameplay role yet)
  'Kenney-Commercial-low-detail-building-k': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-low-detail-building-k',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'building'],
  },
  // Commerce simplifié — low-detail-building-l (kit commercial — kept as its own entry, no gameplay role yet)
  'Kenney-Commercial-low-detail-building-l': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-low-detail-building-l',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'building'],
  },
  // Commerce simplifié — low-detail-building-m (kit commercial — kept as its own entry, no gameplay role yet)
  'Kenney-Commercial-low-detail-building-m': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-low-detail-building-m',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'building'],
  },
  // Commerce simplifié — low-detail-building-n (kit commercial — kept as its own entry, no gameplay role yet)
  'Kenney-Commercial-low-detail-building-n': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-low-detail-building-n',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'building'],
  },
  // Commerce simplifié — low-detail-building-wide-a (kit commercial — kept as its own entry, no gameplay role yet)
  'Kenney-Commercial-low-detail-building-wide-a': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-low-detail-building-wide-a',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'building'],
  },
  // Commerce simplifié — low-detail-building-wide-b (kit commercial — kept as its own entry, no gameplay role yet)
  'Kenney-Commercial-low-detail-building-wide-b': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-low-detail-building-wide-b',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'building'],
  },
  // Commerce (détail) — detail-awning (kit commercial — kept as its own entry, no gameplay role yet)
  'Kenney-Commercial-detail-awning': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-detail-awning',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'prop'],
  },
  // Commerce (détail) — detail-awning-wide (kit commercial — kept as its own entry, no gameplay role yet)
  'Kenney-Commercial-detail-awning-wide': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-detail-awning-wide',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'prop'],
  },
  // Commerce (détail) — detail-overhang (kit commercial — kept as its own entry, no gameplay role yet)
  'Kenney-Commercial-detail-overhang': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-detail-overhang',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'prop'],
  },
  // Commerce (détail) — detail-overhang-wide (kit commercial — kept as its own entry, no gameplay role yet)
  'Kenney-Commercial-detail-overhang-wide': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-detail-overhang-wide',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'prop'],
  },
  // Commerce (détail) — detail-parasol-a (kit commercial — kept as its own entry, no gameplay role yet)
  'Kenney-Commercial-detail-parasol-a': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-detail-parasol-a',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'prop'],
  },
  // Commerce (détail) — detail-parasol-b (kit commercial — kept as its own entry, no gameplay role yet)
  'Kenney-Commercial-detail-parasol-b': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-detail-parasol-b',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['commercial', 'prop'],
  },
  // Industrie — building-a
  'Kenney-Industrial-building-a': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-a',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'building'],
  },
  // Industrie — building-b
  'Kenney-Industrial-building-b': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-b',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'building'],
  },
  // Industrie — building-c
  'Kenney-Industrial-building-c': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-c',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'building'],
  },
  // Industrie — building-d
  // Atelier de plats (below) réassigne cette geometry — plus d'entrée
  // carousel "Industrie" distincte pour building-d, voir Factory-Plate.
  'Kenney-Industrial-building-d': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-d',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — Factory-Plate (below) is the placeable id for this mesh
    tags: ['industrial', 'building'],
  },
  // Atelier de plats — RÉASSIGNÉ au kit Kenney Industrial building-d
  // (geometry copied from Kenney-Industrial-building-d above; economy/
  // footprint stay keyed to 'Factory-Plate', untouched). Pottery workshop
  // (see buildingEconomy.js).
  'Factory-Plate': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-d',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      theme: 'pottery',
      editorGroup: null,
      label: 'Atelier de plats',
      tooltip: 'Atelier de plats',
      icon: { kind: 'png', value: '/resources/kenney_city-kit-industrial_2.0/Previews/building-d.png' },
    },
    tags: ['industry', 'building'],
  },
  // Bûcheron — RÉASSIGNÉ au kit Kenney Industrial building-o (geometry copied
  // from Kenney-Industrial-building-o; economy/footprint keyed to 'Lumberjack').
  // Raw-material producer, see buildingEconomy.js.
  // Its wood is the households' fuel (wood is an energy of the 'housing' consumption group), so it is listed with the power
  // plants (theme 'energy'), after the nuclear plant. The industrial one feeds the workshops and stays with the 'wood' theme.
  'Lumberjack': {
    ...LUMBERJACK_MESH,
    button: { ...LUMBERJACK_MESH.button, theme: 'energy' },
  },
  // Same mesh, another catalog entry (name and clients differ, see buildingEconomy.js).
  'Lumberjack-Industry': {
    ...LUMBERJACK_MESH,
    button: { ...LUMBERJACK_MESH.button, label: 'Bûcheron industriel', tooltip: 'Bûcheron industriel' },
  },
  // Dépôt de chantier — a fenced yard with its wood and stones (level 1); a workshop of the industrial kit once builders of the BTP organise it (level 2)
  'BuildersYard': {
    source: 'kenneyGlbGroup',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      parts: [
        ...FENCED_YARD,
        { glb: LOG_STACK_GLB, x: -0.5, z: -0.35, yawDeg: 90, scale: 1 },
        { glb: STONE_GLB, x: 0.35, z: -0.45, yawDeg: 20, scale: 1 },
        { glb: STONE_GLB, x: 0.6, z: -0.2, yawDeg: 70, scale: 0.8 },
      ],
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.1,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      theme: 'wood',
      editorGroup: null,
      label: 'Dépôt de chantier',
      tooltip: 'Dépôt de chantier',
      icon: { kind: 'png', value: '/resources/kenney_nature-kit/Isometric/log_stackLarge_NE.png' },
    },
    tags: ['industry', 'building'],
    levelVariants: { 2: 'Kenney-Industrial-building-k' },
  },
  // Atelier de meubles — RÉASSIGNÉ au kit Kenney Industrial building-f (economy/footprint keyed to 'Factory-Furniture').
  'Factory-Furniture': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-f',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      theme: 'wood',
      editorGroup: null,
      label: 'Atelier de meubles',
      tooltip: 'Atelier de meubles',
      icon: { kind: 'png', value: '/resources/kenney_city-kit-industrial_2.0/Previews/building-f.png' },
    },
    tags: ['industry', 'building'],
  },
  // Entrepôt commercial — Kenney Industrial building-h (a 2×2 hangar, distinct from the regular
  // warehouse building-a with its loading bays).
  'TradeWarehouse': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-h',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      theme: 'goods-hub',
      editorGroup: null,
      label: 'Entrepôt commercial',
      tooltip: "Stocke les biens d'export des marchands",
      icon: { kind: 'png', value: '/resources/kenney_city-kit-industrial_2.0/Previews/building-h.png' },
    },
    tags: ['industry', 'building', 'trade'],
  },

  // Entrepôt — RÉASSIGNÉ au kit Kenney Industrial building-a (economy/footprint keyed to 'Warehouse').
  'Warehouse': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-a',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      theme: 'goods-hub',
      editorGroup: null,
      label: 'Entrepôt',
      tooltip: 'Entrepôt',
      icon: { kind: 'png', value: '/resources/kenney_city-kit-industrial_2.0/Previews/building-a.png' },
    },
    tags: ['industry', 'building'],
  },
  // Industrie — building-e (the mesh of the oil power plant, which declares it as its own geometry)
  'Kenney-Industrial-building-e': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-e',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — PetrolPlant is the placeable id for this mesh
    tags: ['industrial', 'building'],
  },
  // Industrie — building-f
  'Kenney-Industrial-building-f': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-f',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'building'],
  },
  // Atelier de pots (below) réassigne cette geometry — plus d'entrée
  // carousel "Industrie" distincte pour building-g, voir Factory-Pot.
  'Kenney-Industrial-building-g': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-g',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — Factory-Pot (below) is the placeable id for this mesh
    tags: ['industrial', 'building'],
  },
  // Atelier de pots — RÉASSIGNÉ au kit Kenney Industrial building-g
  // (geometry copied from Kenney-Industrial-building-g above; economy/
  // footprint stay keyed to 'Factory-Pot', untouched). Pottery workshop.
  'Factory-Pot': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-g',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      theme: 'pottery',
      editorGroup: null,
      label: 'Atelier de pots',
      tooltip: 'Atelier de pots',
      icon: { kind: 'png', value: '/resources/kenney_city-kit-industrial_2.0/Previews/building-g.png' },
    },
    tags: ['industry', 'building'],
  },
  // Huilerie / Chandellerie — kit Kenney Industrial building-i / building-m (economy/footprint keyed to their own ids).
  'Factory-Oil': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-i',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      theme: 'lighting',
      editorGroup: null,
      label: 'Huilerie',
      tooltip: 'Huilerie',
      icon: { kind: 'png', value: '/resources/kenney_city-kit-industrial_2.0/Previews/building-i.png' },
    },
    tags: ['industry', 'building'],
  },
  'Factory-Candle': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-m',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      theme: 'lighting',
      editorGroup: null,
      label: 'Chandellerie',
      tooltip: 'Chandellerie',
      icon: { kind: 'png', value: '/resources/kenney_city-kit-industrial_2.0/Previews/building-m.png' },
    },
    tags: ['industry', 'building'],
  },
  // Atelier d'amphores (below) réassigne cette geometry — plus d'entrée
  // carousel "Industrie" distincte pour building-h, voir Factory-Amphora.
  'Kenney-Industrial-building-h': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-h',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — Factory-Amphora (below) is the placeable id for this mesh
    tags: ['industrial', 'building'],
  },
  // Atelier d'amphores — RÉASSIGNÉ au kit Kenney Industrial building-h
  // (geometry copied from Kenney-Industrial-building-h above; economy/
  // footprint stay keyed to 'Factory-Amphora', untouched). Pottery workshop.
  'Factory-Amphora': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-t',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      theme: 'pottery',
      editorGroup: null,
      label: 'Atelier d\'amphores',
      tooltip: 'Atelier d\'amphores',
      icon: { kind: 'png', value: '/resources/kenney_city-kit-industrial_2.0/Previews/building-t.png' },
    },
    tags: ['industry', 'building'],
  },
  // Industrie — building-i
  'Kenney-Industrial-building-i': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-i',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — Factory-Network (below) is the placeable id for this mesh
    tags: ['industrial', 'building'],
  },
  // Fournisseur d'accès — ASSIGNÉ au kit Kenney Industrial building-i
  'Factory-Network': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-n',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      theme: 'network',
      editorGroup: null,
      label: 'Fournisseur d\'accès',
      tooltip: 'Fournisseur d\'accès',
      icon: { kind: 'png', value: '/resources/kenney_city-kit-industrial_2.0/Previews/building-n.png' },
    },
    tags: ['industry', 'building'],
  },
  // Mine — wears Kenney industrial building-n too (as the lumberjacks share building-o): economy and footprint are keyed to 'Mine'.
  'Mine': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-n',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      theme: 'mining',
      editorGroup: null,
      label: 'Mine',
      tooltip: 'Mine',
      icon: { kind: 'png', value: '/resources/kenney_city-kit-industrial_2.0/Previews/building-n.png' },
    },
    tags: ['industry', 'building'],
  },
  // Industrie — building-j
  'Kenney-Industrial-building-j': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-j',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'building'],
  },
  // Industrie — building-k
  // Taverne (below) réassigne cette geometry — plus d'entrée carousel
  // "Industrie" distincte pour building-k, voir Pub.
  'Kenney-Industrial-building-k': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-k',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — Pub (below) is the placeable id for this mesh
    tags: ['industrial', 'building'],
  },
  // Taverne (café-restaurant) — wears Kenney Commercial building-e (a shop front, not a factory roof);
  // economy/footprint stay keyed to 'Pub'. Entertainment-layer service.
  'Pub': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'commercial',
      buildingId: 'Kenney-Commercial-building-e',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: {
      theme: 'leisure',
      editorGroup: null,
      label: 'Taverne',
      tooltip: 'Taverne',
      icon: { kind: 'png', value: '/resources/kenney_city-kit-commercial_2.1/Previews/building-e.png' },
    },
    tags: ['public', 'building'],
  },
  // Industrie — building-l
  // not a distinct carousel entry — WaterTank is the placeable id for this mesh
  'Kenney-Industrial-building-l': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-l',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry
    tags: ['industrial', 'building'],
  },
  // Industrie — building-m
  'Kenney-Industrial-building-m': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-m',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'building'],
  },
  // Industrie — building-n
  'Kenney-Industrial-building-n': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-n',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'building'],
  },
  // Industrie — building-o
  'Kenney-Industrial-building-o': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-o',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'building'],
  },
  // Industrie — building-p
  'Kenney-Industrial-building-p': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-p',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'building'],
  },
  // Industrie — building-q
  'Kenney-Industrial-building-q': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-q',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'building'],
  },
  // Industrie — building-r
  'Kenney-Industrial-building-r': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-r',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'building'],
  },
  // Industrie — building-s
  'Kenney-Industrial-building-s': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-s',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'building'],
  },
  // Industrie — building-t
  'Kenney-Industrial-building-t': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-building-t',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'building'],
  },
  // Industrie — chimney-basic (kit industriel 2.0 — kept as its own entry, no gameplay role yet)
  'Kenney-Industrial-chimney-basic': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-chimney-basic',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'prop'],
  },
  // Industrie — chimney-large (kit industriel 2.0 — kept as its own entry, no gameplay role yet)
  'Kenney-Industrial-chimney-large': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-chimney-large',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'prop'],
  },
  // Industrie — chimney-medium (kit industriel 2.0 — kept as its own entry, no gameplay role yet)
  'Kenney-Industrial-chimney-medium': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-chimney-medium',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'prop'],
  },
  // Industrie — chimney-small (kit industriel 2.0 — kept as its own entry, no gameplay role yet)
  'Kenney-Industrial-chimney-small': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-chimney-small',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'prop'],
  },
  // Industrie — detail-tank (kit industriel 2.0 — kept as its own entry, no gameplay role yet)
  'Kenney-Industrial-detail-tank': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-detail-tank',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'prop'],
  },
  // Industrie — detail-tank-large (kit industriel 2.0 — kept as its own entry, no gameplay role yet)
  'Kenney-Industrial-detail-tank-large': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-detail-tank-large',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'prop'],
  },
  // Industrie — shipping-container-a (kit industriel 2.0 — kept as its own entry, no gameplay role yet)
  'Kenney-Industrial-shipping-container-a': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-shipping-container-a',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'prop'],
  },
  // Industrie — shipping-container-b (kit industriel 2.0 — kept as its own entry, no gameplay role yet)
  'Kenney-Industrial-shipping-container-b': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-shipping-container-b',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'prop'],
  },
  // Industrie — shipping-container-c (kit industriel 2.0 — kept as its own entry, no gameplay role yet)
  'Kenney-Industrial-shipping-container-c': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-shipping-container-c',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'prop'],
  },
  // Industrie — solar-panel-flat (kit industriel 2.0 — kept as its own entry, no gameplay role yet)
  'Kenney-Industrial-solar-panel-flat': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-solar-panel-flat',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'prop'],
  },
  // Industrie — solar-panel-landscape (kit industriel 2.0 — kept as its own entry, no gameplay role yet)
  'Kenney-Industrial-solar-panel-landscape': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-solar-panel-landscape',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'prop'],
  },
  // Industrie — solar-panel-landscape-group (kit industriel 2.0 — kept as its own entry, no gameplay role yet)
  'Kenney-Industrial-solar-panel-landscape-group': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-solar-panel-landscape-group',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'prop'],
  },
  // Industrie — solar-panel-portrait (kit industriel 2.0 — kept as its own entry, no gameplay role yet)
  'Kenney-Industrial-solar-panel-portrait': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-solar-panel-portrait',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'prop'],
  },
  // Industrie — solar-panel-portrait-group (kit industriel 2.0 — kept as its own entry, no gameplay role yet)
  'Kenney-Industrial-solar-panel-portrait-group': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-solar-panel-portrait-group',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'prop'],
  },
  // Industrie — water-tower (kit industriel 2.0 — kept as its own entry, no gameplay role yet)
  'Kenney-Industrial-water-tower': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-water-tower',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'prop'],
  },
  // Industrie — windmill (kit industriel 2.0 — kept as its own entry, no gameplay role yet)
  'Kenney-Industrial-windmill': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-windmill',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'prop'],
  },
  // Industrie — windmill-low (kit industriel 2.0 — kept as its own entry, no gameplay role yet)
  'Kenney-Industrial-windmill-low': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'industrial',
      buildingId: 'Kenney-Industrial-windmill-low',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['industrial', 'prop'],
  },
  // Maison — building-type-a — kept as its own entry (button: null) so its own
  // economy/footprint facts (auto-folded from kenneyCityKitRegistry.generated.js,
  // unrenameable) always have a renderer. House-Red below borrows its geometry
  // (copy, not move) to reassign the transverse "House-Red" id.
  'Kenney-Suburban-building-type-a': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-building-type-a',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — House-Red (below) is the placeable id for this mesh
    tags: ['suburban', 'building'],
  },
  // Maison rouge — RÉASSIGNÉE au kit Kenney Suburban building-type-a (geometry
  // copied from Kenney-Suburban-building-type-a above; economy/footprint stay
  // keyed to 'House-Red', untouched).
  'Tents-Artisans': tentsOf('tent_smallClosed'),
  'Tents-Merchants': tentsOf('tent_smallOpen'),
  'Tents-Scholars': tentsOf('tent_detailedOpen'),
  'House-Red': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-building-type-p',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
      instanceable: true,
    },
    button: {
      group: 'houses',
      editorGroup: null,
      label: 'type-p',
      tooltip: 'Tentes d’artisans (2×2)',
      icon: tentIcon('tent_smallClosed'),
    },
    tags: ['suburban', 'building'],
    // Visible tier evolution for artisans — see HouseLevelPolicy.js/
    // socialCategoryCatalog.js for the gameplay tiers this mirrors. Each
    // entry reuses an existing, otherwise-unused Kenney suburban geometry —
    // see resolveBuildingMesh.js's resolveVisualBuildingId.
    // Every house reserves the same 2×2 plot (see buildingFootprint.js) and its model is centred in it, so any
    // model can serve any level whatever its own size.
    levelVariants: {
      0: 'Tents-Artisans',
      2: 'Kenney-Suburban-building-type-r',
      3: 'Kenney-Suburban-building-type-h',
      4: 'Kenney-Suburban-building-type-a',
      5: 'Kenney-Suburban-building-type-e',
      6: 'Kenney-Suburban-building-type-n',
    },
  },
  // Maison — building-type-b — kept as its own entry (button: null), same reason as type-a above.
  'Kenney-Suburban-building-type-b': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-building-type-b',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — House-Blue (below) is the placeable id for this mesh
    tags: ['suburban', 'building'],
  },
  // Maison bleue — RÉASSIGNÉE au kit Kenney Suburban building-type-b (geometry
  // copied from Kenney-Suburban-building-type-b above; economy/footprint stay
  // keyed to 'House-Blue', untouched).
  'House-Blue': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-building-type-q',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
      instanceable: true,
    },
    button: {
      group: 'houses',
      editorGroup: null,
      label: 'type-q',
      tooltip: 'Tentes de commerçants (2×2)',
      icon: tentIcon('tent_smallOpen'),
    },
    tags: ['suburban', 'building'],
    // Visible tier evolution for merchants; the models sit in the house's 2×2 plot (see House-Red above).
    levelVariants: {
      0: 'Tents-Merchants',
      2: 'Kenney-Suburban-building-type-k',
      3: 'Kenney-Suburban-building-type-b',
      4: 'Kenney-Suburban-building-type-m',
      5: 'Kenney-Suburban-building-type-o',
      6: 'Kenney-Suburban-building-type-t',
    },
  },
  // Maison — building-type-c — kept as its own entry (button: null), same reason as type-a above.
  'Kenney-Suburban-building-type-c': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-building-type-c',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — House-Purple (below) is the placeable id for this mesh
    tags: ['suburban', 'building'],
  },
  // Maison violette — RÉASSIGNÉE au kit Kenney Suburban building-type-c (geometry
  // copied from Kenney-Suburban-building-type-c above; economy/footprint stay
  // keyed to 'House-Purple', untouched).
  'House-Purple': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-building-type-l',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
      instanceable: true,
    },
    button: {
      group: 'houses',
      editorGroup: null,
      label: 'type-l',
      tooltip: 'Tentes de savants (2×2)',
      icon: tentIcon('tent_detailedOpen'),
    },
    tags: ['suburban', 'building'],
    // Visible tier evolution for scholars; the models sit in the house's 2×2 plot (see House-Red above).
    levelVariants: {
      0: 'Tents-Scholars',
      2: 'Kenney-Suburban-building-type-s',
      3: 'Kenney-Suburban-building-type-j',
      4: 'Kenney-Suburban-building-type-i',
      5: 'Kenney-Suburban-building-type-d',
      6: 'Kenney-Suburban-building-type-f',
    },
  },
  // Maison du maire — les fondateurs de la ville. Elle porte les trois modèles de banlieue que les autres maisons n'utilisent pas (g, c, u);
  // économie et empreinte sont celles de 'House-Mayor'.
  'House-Mayor': {
    source: 'kenneyGlbGroup',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      // The founders' camp: three tents on the 2×2 plot (the first level; the next ones are houses, see `levelVariants`).
      parts: [
        { glb: TENT_GLB, x: -0.45, z: -0.45, yawDeg: 45, scale: 1 },
        { glb: TENT_GLB, x: 0.5, z: -0.35, yawDeg: -45, scale: 1 },
        { glb: TENT_GLB, x: 0, z: 0.55, yawDeg: 0, scale: 1 },
      ],
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.1,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    // Its residents are seen standing around it, as long as it is tents.
    idleResidents: { walkerType: 'founder' },
    button: {
      group: 'houses',
      editorGroup: null,
      label: 'Campement',
      tooltip: 'Campement des fondateurs (2×2)',
      icon: { kind: 'png', value: '/resources/kenney_nature-kit/Isometric/tent_detailedClosed_NE.png' },
    },
    tags: ['building'],
    // Visible tier evolution for the administrators (three tiers, see socialCategoryCatalog.js).
    levelVariants: {
      2: 'Kenney-Suburban-building-type-c',
      3: 'Kenney-Suburban-building-type-u',
    },
  },
  // Maison — building-type-d
  'Kenney-Suburban-building-type-d': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-building-type-d',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'building'],
  },
  // Maison — building-type-e
  'Kenney-Suburban-building-type-e': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-building-type-e',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'building'],
  },
  // Maison — building-type-f
  'Kenney-Suburban-building-type-f': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-building-type-f',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'building'],
  },
  // Maison — building-type-g
  'Kenney-Suburban-building-type-g': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-building-type-g',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'building'],
  },
  // Maison — building-type-h
  'Kenney-Suburban-building-type-h': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-building-type-h',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'building'],
  },
  // Maison — building-type-i
  'Kenney-Suburban-building-type-i': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-building-type-i',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'building'],
  },
  // Maison — building-type-j
  'Kenney-Suburban-building-type-j': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-building-type-j',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'building'],
  },
  // Maison — building-type-k
  'Kenney-Suburban-building-type-k': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-building-type-k',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'building'],
  },
  // Maison — building-type-l
  'Kenney-Suburban-building-type-l': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-building-type-l',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'building'],
  },
  // Maison — building-type-m
  'Kenney-Suburban-building-type-m': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-building-type-m',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'building'],
  },
  // Maison — building-type-n
  'Kenney-Suburban-building-type-n': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-building-type-n',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'building'],
  },
  // Maison — building-type-o
  'Kenney-Suburban-building-type-o': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-building-type-o',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'building'],
  },
  // Maison — building-type-p
  'Kenney-Suburban-building-type-p': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-building-type-p',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'building'],
  },
  // Maison — building-type-q
  'Kenney-Suburban-building-type-q': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-building-type-q',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'building'],
  },
  // Maison — building-type-r
  'Kenney-Suburban-building-type-r': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-building-type-r',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'building'],
  },
  // Maison — building-type-s
  'Kenney-Suburban-building-type-s': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-building-type-s',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'building'],
  },
  // Maison — building-type-t
  'Kenney-Suburban-building-type-t': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-building-type-t',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'building'],
  },
  // Maison — building-type-u
  'Kenney-Suburban-building-type-u': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-building-type-u',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'building'],
  },
  // Jardin — driveway-long (kit suburbain — kept as its own entry, no gameplay role yet)
  'Kenney-Suburban-driveway-long': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-driveway-long',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'prop'],
  },
  // Jardin — driveway-short (kit suburbain — kept as its own entry, no gameplay role yet)
  'Kenney-Suburban-driveway-short': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-driveway-short',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'prop'],
  },
  // Jardin — fence (kit suburbain — kept as its own entry, no gameplay role yet)
  'Kenney-Suburban-fence': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-fence',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'prop'],
  },
  // Jardin — fence-1x2 (kit suburbain — kept as its own entry, no gameplay role yet)
  'Kenney-Suburban-fence-1x2': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-fence-1x2',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'prop'],
  },
  // Jardin — fence-1x3 (kit suburbain — kept as its own entry, no gameplay role yet)
  'Kenney-Suburban-fence-1x3': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-fence-1x3',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'prop'],
  },
  // Jardin — fence-1x4 (kit suburbain — kept as its own entry, no gameplay role yet)
  'Kenney-Suburban-fence-1x4': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-fence-1x4',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'prop'],
  },
  // Jardin — fence-2x2 (kit suburbain — kept as its own entry, no gameplay role yet)
  'Kenney-Suburban-fence-2x2': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-fence-2x2',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'prop'],
  },
  // Jardin — fence-2x3 (kit suburbain — kept as its own entry, no gameplay role yet)
  'Kenney-Suburban-fence-2x3': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-fence-2x3',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'prop'],
  },
  // Jardin — fence-3x2 (kit suburbain — kept as its own entry, no gameplay role yet)
  'Kenney-Suburban-fence-3x2': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-fence-3x2',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'prop'],
  },
  // Jardin — fence-3x3 (kit suburbain — kept as its own entry, no gameplay role yet)
  'Kenney-Suburban-fence-3x3': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-fence-3x3',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'prop'],
  },
  // Jardin — fence-low (kit suburbain — kept as its own entry, no gameplay role yet)
  'Kenney-Suburban-fence-low': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-fence-low',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'prop'],
  },
  // Jardin — path-long (kit suburbain — kept as its own entry, no gameplay role yet)
  'Kenney-Suburban-path-long': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-path-long',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'prop'],
  },
  // Jardin — path-short (kit suburbain — kept as its own entry, no gameplay role yet)
  'Kenney-Suburban-path-short': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-path-short',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'prop'],
  },
  // Jardin — path-stones-long (kit suburbain — kept as its own entry, no gameplay role yet)
  'Kenney-Suburban-path-stones-long': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-path-stones-long',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'prop'],
  },
  // Jardin — path-stones-messy (kit suburbain — kept as its own entry, no gameplay role yet)
  'Kenney-Suburban-path-stones-messy': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-path-stones-messy',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'prop'],
  },
  // Jardin — path-stones-short (kit suburbain — kept as its own entry, no gameplay role yet)
  'Kenney-Suburban-path-stones-short': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-path-stones-short',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'prop'],
  },
  // Jardin — planter (kit suburbain — kept as its own entry, no gameplay role yet)
  'Kenney-Suburban-planter': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-planter',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'prop'],
  },
  // Jardin — tree-large (kit suburbain — kept as its own entry, no gameplay role yet)
  'Kenney-Suburban-tree-large': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-tree-large',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'prop'],
  },
  // Jardin — tree-small (kit suburbain — kept as its own entry, no gameplay role yet)
  'Kenney-Suburban-tree-small': {
    source: 'kenneyCityKit',
    geometry: {
      glb: null,
      sourceKey: null,
      aliases: [],
      kit: 'suburban',
      buildingId: 'Kenney-Suburban-tree-small',
    },
    transform: {
      rotationDeg: null,
      positionOffsetY: 0.2,
      scale: null,
    },
    presentation: {
      mode: 'lit',
      castShadow: true,
      receiveShadow: true,
      renderOrder: null,
      frustumCulled: true,
      displayColor: null,
    },
    button: null, // not a distinct carousel entry — no gameplay role yet (raw Kenney prefab)
    tags: ['suburban', 'prop'],
  },
});

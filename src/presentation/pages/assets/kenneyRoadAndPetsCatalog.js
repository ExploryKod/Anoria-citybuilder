/**
 * The Road Block Kit (roads, paths, bridges) and the Cube Pets (animals) of Kenney, for the /assets reference page: what can be picked from, whether the game uses it yet or not.
 * The road pieces' models are all in public/; an animal's model only when the game uses it (they are heavy): its card says so.
 */
import { humanizeKenneyGlbName } from '../../../shared/editor-catalog/classifyKenneyNatureAsset.js';
import { buildingName, goodLabel } from '../../dom/shell/CatalogVocabulary.js';
import { BUILDING_ASSETS } from '../../three/assets/buildingAssets.js';
import { WALKER_ASSETS, WALKER_TYPES, WILDLIFE } from '../../three/assets/walkerAssets.js';

const ROAD_BLOCK_DIR = '/resources/kenney_road-block-kit_2.0';
const CUBE_PETS_DIR = '/resources/kenney_cube-pets_3.0';

export const KENNEY_ROAD_BLOCK_PACK_ID = 'kenney-road-block-kit';
export const KENNEY_ROAD_BLOCK_PACK_LABEL = 'Kenney Road Block Kit';
export const KENNEY_PETS_PACK_ID = 'kenney-cube-pets';
export const KENNEY_PETS_PACK_LABEL = 'Kenney Cube Pets';

const ROAD_BLOCK_FAMILIES = Object.freeze([
  Object.freeze({
    id: 'dirt-path',
    label: 'Chemins de terre',
    pieces: Object.freeze([
      'dirt-path-bump', 'dirt-path-bump-down', 'dirt-path-corner', 'dirt-path-corner-wide', 'dirt-path-crossing', 'dirt-path-end', 'dirt-path-hill',
      'dirt-path-junction', 'dirt-path-straight',
    ]),
  }),
  Object.freeze({
    id: 'grass-road',
    label: 'Routes bordées d\'herbe',
    pieces: Object.freeze([
      'grass-road', 'grass-road-bridge-walls', 'grass-road-bridge-walls-transition', 'grass-road-bump', 'grass-road-corner', 'grass-road-corner-inner-round',
      'grass-road-corner-inner-square', 'grass-road-corner-large', 'grass-road-corner-large-open', 'grass-road-crossing', 'grass-road-end', 'grass-road-end-round',
      'grass-road-hill', 'grass-road-hill-low', 'grass-road-hill-low-open', 'grass-road-hill-open', 'grass-road-hill-variant-a', 'grass-road-hill-variant-b',
      'grass-road-hill-variant-c', 'grass-road-junction', 'grass-road-junction-small', 'grass-road-low', 'grass-road-low-bridge', 'grass-road-low-corner',
      'grass-road-low-hill', 'grass-road-low-transition', 'grass-road-open-corner', 'grass-road-open-corner-round', 'grass-road-open-junction',
      'grass-road-open-side', 'grass-road-overhang', 'grass-road-overhang-open', 'grass-road-overhang-walls', 'grass-road-parking-crossing',
      'grass-road-parking-junction', 'grass-road-pedestrian', 'grass-road-roundabout', 'grass-road-roundabout-assembled', 'grass-road-roundabout-corner',
      'grass-road-roundabout-exit', 'grass-road-small', 'grass-road-small-corner', 'grass-road-small-crossing', 'grass-road-small-end',
      'grass-road-small-end-round', 'grass-road-small-junction', 'grass-road-small-split', 'grass-road-small-split-straight', 'grass-road-transition',
      'grass-road-wall-corner', 'grass-road-wall-corner-inner', 'grass-road-wall-corner-inner-round', 'grass-road-wall-corner-round',
      'grass-road-wall-corner-smooth', 'grass-road-wall-side', 'grass-road-wall-transition',
    ]),
  }),
  Object.freeze({
    id: 'pavement-road',
    label: 'Routes à trottoir',
    pieces: Object.freeze([
      'pavement-road', 'pavement-road-bridge-bridge-block', 'pavement-road-bridge-bridge-overhang', 'pavement-road-bridge-bridge-overhang-large',
      'pavement-road-bridge-walls', 'pavement-road-bridge-walls-transition', 'pavement-road-bump', 'pavement-road-corner', 'pavement-road-corner-inner-round',
      'pavement-road-corner-inner-square', 'pavement-road-corner-large', 'pavement-road-corner-large-open', 'pavement-road-crossing', 'pavement-road-end',
      'pavement-road-end-round', 'pavement-road-hill', 'pavement-road-hill-low', 'pavement-road-hill-low-open', 'pavement-road-hill-open',
      'pavement-road-hill-variant-a', 'pavement-road-hill-variant-b', 'pavement-road-hill-variant-c', 'pavement-road-junction', 'pavement-road-junction-small',
      'pavement-road-low', 'pavement-road-low-bridge', 'pavement-road-low-corner', 'pavement-road-low-hill', 'pavement-road-low-transition',
      'pavement-road-open-corner', 'pavement-road-open-corner-round', 'pavement-road-open-junction', 'pavement-road-open-side', 'pavement-road-overhang',
      'pavement-road-overhang-open', 'pavement-road-overhang-walls', 'pavement-road-parking', 'pavement-road-parking-crossing', 'pavement-road-parking-junction',
      'pavement-road-parking-smooth', 'pavement-road-parkings', 'pavement-road-parkings-smooth', 'pavement-road-pedestrian', 'pavement-road-roundabout',
      'pavement-road-roundabout-assembled', 'pavement-road-roundabout-corner', 'pavement-road-roundabout-exit', 'pavement-road-small', 'pavement-road-small-corner',
      'pavement-road-small-crossing', 'pavement-road-small-end', 'pavement-road-small-end-round', 'pavement-road-small-junction', 'pavement-road-small-split',
      'pavement-road-small-split-straight', 'pavement-road-transition', 'pavement-road-wall-corner', 'pavement-road-wall-corner-inner',
      'pavement-road-wall-corner-inner-round', 'pavement-road-wall-corner-round', 'pavement-road-wall-corner-smooth', 'pavement-road-wall-side',
      'pavement-road-wall-transition',
    ]),
  }),
  Object.freeze({
    id: 'empty-road',
    label: 'Routes sans bas-côté',
    pieces: Object.freeze([
      'empty-road', 'empty-road-bridge-bridge-block', 'empty-road-bridge-bridge-overhang', 'empty-road-bridge-bridge-overhang-large', 'empty-road-bridge-walls',
      'empty-road-bridge-walls-transition', 'empty-road-bump', 'empty-road-corner', 'empty-road-corner-inner-round', 'empty-road-corner-inner-square',
      'empty-road-corner-large', 'empty-road-corner-large-open', 'empty-road-crossing', 'empty-road-end', 'empty-road-end-round', 'empty-road-hill',
      'empty-road-hill-low', 'empty-road-hill-low-open', 'empty-road-hill-open', 'empty-road-hill-variant-a', 'empty-road-hill-variant-b',
      'empty-road-hill-variant-c', 'empty-road-junction', 'empty-road-junction-small', 'empty-road-low', 'empty-road-low-bridge', 'empty-road-low-corner',
      'empty-road-low-hill', 'empty-road-low-transition', 'empty-road-open-corner', 'empty-road-open-corner-round', 'empty-road-open-junction',
      'empty-road-open-side', 'empty-road-overhang', 'empty-road-overhang-open', 'empty-road-overhang-walls', 'empty-road-parking-crossing',
      'empty-road-parking-junction', 'empty-road-pedestrian', 'empty-road-roundabout', 'empty-road-roundabout-assembled', 'empty-road-roundabout-corner',
      'empty-road-roundabout-exit', 'empty-road-small', 'empty-road-small-corner', 'empty-road-small-crossing', 'empty-road-small-end',
      'empty-road-small-end-round', 'empty-road-small-junction', 'empty-road-small-split', 'empty-road-small-split-straight', 'empty-road-transition',
      'empty-road-wall-corner', 'empty-road-wall-corner-inner', 'empty-road-wall-corner-inner-round', 'empty-road-wall-corner-round', 'empty-road-wall-side',
      'empty-road-wall-transition',
    ]),
  }),
  Object.freeze({
    id: 'bridges',
    label: 'Ponts et piliers',
    pieces: Object.freeze([
      'bridge-high', 'bridge-high-corner', 'bridge-long-high', 'bridge-long-high-railing', 'bridge-long-low', 'bridge-long-low-railing', 'bridge-low',
      'bridge-low-corner', 'bridge-short-railing', 'pillar-long', 'pillar-short',
    ]),
  }),
]);

const PET_NAMES = Object.freeze([
  'axolotl', 'beaver', 'bee', 'beetle', 'buffalo', 'bunny', 'cat', 'caterpillar', 'chick', 'cow', 'crab', 'crystal-golem', 'deer', 'dog', 'donkey', 'dragon',
  'eagle', 'elephant', 'fish', 'fox', 'giraffe', 'goat', 'hamster', 'hog', 'hyena', 'jackalope', 'koala', 'lion', 'mallard', 'monkey', 'mouse', 'panda', 'parrot',
  'penguin', 'pig', 'platypus', 'polar', 'raccoon', 'skunk', 'squirrel', 'tapir', 'tiger', 'unicorn', 'yeti', 'zebra',
]);

/** @param {string | null | undefined} glb the URL of a model @returns {boolean} */
export function isRoadBlockModel(glb) {
  return Boolean(glb?.startsWith(`${ROAD_BLOCK_DIR}/`));
}

/** @returns {ReadonlyArray<object>} one section per family of road pieces */
export function buildRoadBlockKitSections() {
  const roadByModel = new Map(Object.entries(BUILDING_ASSETS).filter(([, { geometry }]) => isRoadBlockModel(geometry?.glb)).map(([id, { geometry }]) => [geometry.glb, buildingName(id)]));
  return ROAD_BLOCK_FAMILIES.map(({ id, label, pieces }) => ({
    filterGroup: 'roads',
    packId: KENNEY_ROAD_BLOCK_PACK_ID,
    packLabel: KENNEY_ROAD_BLOCK_PACK_LABEL,
    sectionId: id,
    sectionLabel: label,
    items: Object.freeze(pieces.map((name) => ({ name, glb: `${ROAD_BLOCK_DIR}/Models/GLB format/${name}.glb` })).map(({ name, glb }) => ({
      id: `road-block:${name}`,
      categoryId: id,
      displayName: humanizeKenneyGlbName(name),
      source: 'kenney-road',
      previewUrl: `${ROAD_BLOCK_DIR}/Previews/${name}.png`,
      kenneyGlbFile: `${name}.glb`,
      kenneyGlbPath: glb,
      inGame: roadByModel.get(glb) ?? 'pas encore',
    }))),
  }));
}

/** What an animal's model stands for in the game ("Gibier"), by the URL of the model. */
function wildlifeByModel() {
  return new Map(Object.entries(WILDLIFE).flatMap(([kind, { walkerType }]) => WALKER_TYPES[walkerType].appearances
    .map((appearance) => [WALKER_ASSETS[appearance].geometry.glb, goodLabel(kind)])));
}

/** @returns {ReadonlyArray<object>} the animals, those of the game first */
export function buildCubePetsSections() {
  const usage = wildlifeByModel();
  const items = PET_NAMES.map((name) => {
    const glb = `${CUBE_PETS_DIR}/Models/GLB format/animal-${name}.glb`;
    const used = usage.has(glb);
    return {
      id: `cube-pets:${name}`,
      categoryId: 'animals',
      displayName: humanizeKenneyGlbName(name),
      source: 'kenney-animal',
      previewUrl: `${CUBE_PETS_DIR}/Previews/animal-${name}.png`,
      kenneyGlbFile: `animal-${name}.glb`,
      kenneyGlbPath: used ? glb : null,
      inGame: used ? usage.get(glb) : 'pas encore (modèle à copier du pack)',
    };
  });
  const section = (sectionId, sectionLabel, kept) => ({
    filterGroup: 'animals', packId: KENNEY_PETS_PACK_ID, packLabel: KENNEY_PETS_PACK_LABEL, sectionId, sectionLabel, items: Object.freeze(items.filter(kept)),
  });
  return [
    section('animals-in-game', 'Animaux du jeu', (item) => item.kenneyGlbPath !== null),
    section('animals-available', 'Autres animaux du pack', (item) => item.kenneyGlbPath === null),
  ];
}

import { GROWTH_MONTHS, harvestMonthOf } from '../../../shared/building-catalog/openPosts.js';
import { MONTH_IDS, MONTHS_PER_YEAR } from '../../../shared/time/TimeCalendar.js';

/** How the fields look through the year, worked out from the month the catalog harvests each in. The assets themselves are in buildingAssets.js. */

/** The months of a field's year, by what goes on in it: it grows for the months a harvest asks, is harvested, sells the month after, and rests. */
function fieldYearOf(type) {
  const harvest = harvestMonthOf(type);
  if (harvest === null) throw new Error(`[assets] "${type}" is drawn as a field and has no harvest month`);
  return MONTH_IDS.map((_, month) => {
    const before = (harvest - month + MONTHS_PER_YEAR) % MONTHS_PER_YEAR;
    if (before === 0) return 'harvest';
    if (before <= GROWTH_MONTHS) return 'grow-food';
    return before === MONTHS_PER_YEAR - 1 ? 'sell-food' : 'fallow';
  });
}

/** What a crop field shows through the year: one icon for each part of it. */
export function cropCycleGraphicsOf(type) {
  const year = fieldYearOf(type);
  return Object.freeze(['fallow', 'grow-food', 'harvest', 'sell-food'].map((status) => ({
    id: status,
    when: { unit: 'month', values: MONTH_IDS.filter((_, month) => year[month] === status) },
    status,
  })));
}

/** The crop drawn each month: young while it grows, ripe the month before its harvest and during it, then what `rest` leaves. */
export function cropStagesOf(type, rest = 'fallow') {
  const ripeBefore = (harvestMonthOf(type) + MONTHS_PER_YEAR - 1) % MONTHS_PER_YEAR;
  return Object.freeze(fieldYearOf(type).map((part, month) => {
    if (part === 'harvest' || month === ripeBefore) return 'ripe';
    return part === 'grow-food' ? 'growing' : rest;
  }));
}

/** A field of the nature kit: its ground, its models and its button. */
export function fieldAsset({ type, perTile, growing, ripe, emoji }) {
  const kit = (model) => `/resources/kenney_nature-kit/Models/GLTF format/${model}.glb`;
  return {
    source: 'kenneyFarmField',
    geometry: { glb: kit('crops_dirtDoubleRow'), sourceKey: null, aliases: [], kit: null, buildingId: null },
    transform: { rotationDeg: { x: 0, y: 0, z: 0 }, positionOffsetY: 0.05, scale: 1 },
    cycleGraphics: cropCycleGraphicsOf(type),
    crop: {
      perTile,
      stages: { fallow: null, growing: { ...growing, glb: kit(growing.model) }, ripe: { ...ripe, glb: kit(ripe.model) } },
      stageByMonth: cropStagesOf(type),
      requiresStaff: true,
      idleStage: 'fallow',
      previewStage: 'ripe',
    },
    presentation: { mode: 'lit', castShadow: null, receiveShadow: null, renderOrder: null, frustumCulled: true, displayColor: null, instanceable: true },
    button: { theme: 'crops', editorGroup: null, label: type, tooltip: type, icon: { kind: 'emoji', value: emoji } },
    tags: ['farms', 'building'],
  };
}

import { describe, expect, test } from '@jest/globals';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { buildCubePetsSections, buildRoadBlockKitSections } from '../../../../src/presentation/pages/assets/kenneyRoadAndPetsCatalog.js';
import { buildKenneyNatureKitSections, resolveKenneyNatureFilterGroup } from '../../../../src/presentation/pages/assets/kenneyNatureAssetsCatalog.js';
import { KENNEY_NATURE_KIT_GLB_COUNT, KENNEY_NATURE_ASSETS } from '../../../../src/shared/editor-catalog/kenneyNatureKitManifest.generated.js';
import { buildAssetsPageSections, countAssetsInSections } from '../../../../src/presentation/pages/assets/buildAssetsPageCatalog.js';
import { countAssetsByFilter } from '../../../../src/presentation/pages/assets/assetsPageFilters.js';

describe('kenneyNatureAssetsCatalog', () => {
  test('includes every nature kit GLB with an Isometric preview', () => {
    const sections = buildKenneyNatureKitSections();
    const items = sections.flatMap((section) => section.items);

    expect(items.length).toBe(KENNEY_NATURE_KIT_GLB_COUNT);
    expect(items.length).toBe(KENNEY_NATURE_ASSETS.length);

    for (const item of items) {
      expect(item.previewUrl).toMatch(/\/Isometric\/[^/]+_NE\.png$/);
      expect(item.kenneyGlbPath).toMatch(/\.glb$/);
    }
  });

  test('groups assets into editor sub-sections', () => {
    const sections = buildKenneyNatureKitSections();
    expect(sections.length).toBeGreaterThan(10);
    expect(sections.some((section) => section.sectionId === 'editorTrees')).toBe(true);
    expect(sections.some((section) => section.sectionId === 'editorGround')).toBe(true);
  });

  test('maps cliffs to terrains and props to nature or decoration', () => {
    expect(resolveKenneyNatureFilterGroup({
      categoryId: 'editorCliffRock',
      layer: 'terrain',
      glbName: 'cliff_block_rock',
    })).toBe('terrains');

    expect(resolveKenneyNatureFilterGroup({
      categoryId: 'editorTrees',
      layer: 'prop',
      glbName: 'tree_oak',
    })).toBe('nature');

    expect(resolveKenneyNatureFilterGroup({
      categoryId: 'editorDetails',
      layer: 'prop',
      glbName: 'pot_large',
    })).toBe('decoration');

    expect(resolveKenneyNatureFilterGroup({
      categoryId: 'editorStructures',
      layer: 'prop',
      glbName: 'tent_smallOpen',
    })).toBe('buildings');
  });
});

describe('Road Block Kit and Cube Pets', () => {
  test('every preview and every model the cards name is in public/, and the animals of the game say what they are', () => {
    const items = [...buildRoadBlockKitSections(), ...buildCubePetsSections()].flatMap((section) => section.items);
    const missing = items.flatMap(({ previewUrl, kenneyGlbPath }) => [previewUrl, kenneyGlbPath]).filter((url) => url && !existsSync(join(process.cwd(), 'public', url)));
    expect(missing).toEqual([]);
    expect(items.find(({ id }) => id === 'cube-pets:deer').inGame).toBe('Gibier');
  });
});

describe('buildAssetsPageCatalog', () => {
  test('merges nature kit with playable assets and filter counts', () => {
    const sections = buildAssetsPageSections();
    const total = countAssetsInSections(sections);
    const counts = countAssetsByFilter(sections);

    expect(total).toBeGreaterThan(KENNEY_NATURE_KIT_GLB_COUNT);
    expect(counts.all).toBe(total);
    expect(counts.terrains).toBeGreaterThan(0);
    expect(counts.nature).toBeGreaterThan(0);
    expect(counts.buildings).toBeGreaterThan(0);
    expect(counts.decoration).toBeGreaterThan(0);
    expect(counts.people).toBe(0);
  });

  test('classifies each playable id by the pack its mesh actually comes from', () => {
    const items = buildAssetsPageSections().flatMap((section) => section.items);
    const byId = (id) => items.find((item) => item.id === id);

    // A building worn on a Kenney city kit model has no card of its own: the model's card says who wears it
    expect(byId('Windmill-001')).toBeUndefined();
    const windmillModel = items.find((item) => item.usedBy?.some(({ name }) => name === 'Grenier'));
    expect(windmillModel?.source).toBe('kenney-city');
    // The wheat field is assembled from a ground GLB + one wheat GLB per growth stage
    expect(byId('Farm-Wheat')?.source).toBe('kenney-farm');
    expect(byId('Farm-Wheat')?.cropGlbFile).toBe('crops_wheatStageA.glb, crops_wheatStageB.glb');
    expect(byId('Farm-Carrot')?.source).toBe('kenney-farm');
    expect(byId('Farm-Carrot')?.cropGlbFile).toBe('crop_carrot.glb');
    expect(byId('Farm-Cabbage')?.cropGlbFile).toBe('crops_leafsStageA.glb, crops_leafsStageB.glb');
    // Roads come from the Kenney roads pack
    expect(byId('MacadamRoad-Tee-001')?.source).toBe('kenney-road');
    expect(byId('MacadamRoad-Tee-001')?.kenneyGlbFile).toBe('road-intersection.glb');
    // Still on the village GLB
    // Nature ids come from the Kenney nature kit
    expect(byId('Tree-Pine-001')?.source).toBe('kenney-nature');
    expect(byId('Tree-Pine-001')?.kenneyGlbFile).toBe('tree_pineDefaultA.glb');
    // Only the procedural ground is a scene tile
    expect(byId('grass')?.source).toBe('scene-tile');
  });

  test('each pack header is emitted once (sections are grouped by pack)', () => {
    const sections = buildAssetsPageSections();
    const packOrder = sections.map((section) => section.packId);
    const seenClosed = new Set();
    let previous = null;
    for (const packId of packOrder) {
      if (packId !== previous) {
        expect(seenClosed.has(packId)).toBe(false);
        if (previous) seenClosed.add(previous);
        previous = packId;
      }
    }
  });
});

/**
 * The build-bar pills: a workplace is listed under the social class whose houses staff it, derived from the catalog (the
 * skill it requires, granted by a class) — never from a hand-typed group, so a skill moved to another class moves its
 * buildings with it, and a building cannot be listed twice or nowhere.
 */
import { describe, test, expect } from '@jest/globals';
import { BUILDING_ASSETS } from '../../../src/presentation/three/assets/buildingAssets.js';
import { toolbarGroupOf } from '../../../src/presentation/three/assets/buildingCategories.js';

const tools = Object.entries(BUILDING_ASSETS).filter(([, entry]) => entry.button).map(([id]) => id);

describe('toolbarGroupOf — the pill a building is listed under', () => {
  test('every tool has exactly one pill, and none throws', () => {
    expect(tools.length).toBeGreaterThan(0);
    for (const id of tools) expect(() => toolbarGroupOf(id)).not.toThrow();
  });

  test('a workplace is listed under the social class that staffs it', () => {
    expect(toolbarGroupOf('Farm-Wheat')).toBe('artisans');
    expect(toolbarGroupOf('Factory-Furniture')).toBe('artisans');
    expect(toolbarGroupOf('CoalPlant')).toBe('artisans');
    expect(toolbarGroupOf('PetrolPlant')).toBe('artisans');
    expect(toolbarGroupOf('Market-Stall-Red')).toBe('merchants');
    expect(toolbarGroupOf('Warehouse')).toBe('merchants');
    expect(toolbarGroupOf('TradeWarehouse')).toBe('merchants');
    expect(toolbarGroupOf('Pub')).toBe('merchants');
    expect(toolbarGroupOf('WaterTank')).toBe('scholars');
    expect(toolbarGroupOf('Doctor')).toBe('scholars');
    expect(toolbarGroupOf('FireStation')).toBe('scholars');
    expect(toolbarGroupOf('PoliceStation')).toBe('scholars');
  });

  test('a house is listed with the class that lives in it, and the roads with the artisans who pave them', () => {
    expect(['House-Red', 'House-Blue', 'House-Purple', 'House-Mayor'].map(toolbarGroupOf)).toEqual(['artisans', 'merchants', 'scholars', 'administrators']);
    expect(['DirtPath-001', 'StonePath-001', 'MacadamRoad-001'].map(toolbarGroupOf)).toEqual(['artisans', 'artisans', 'artisans']);
  });

  test('each class pill has buildings to list', () => {
    const groups = new Set(tools.map(toolbarGroupOf));
    for (const group of ['artisans', 'merchants', 'scholars', 'administrators']) expect(groups.has(group)).toBe(true);
  });
});

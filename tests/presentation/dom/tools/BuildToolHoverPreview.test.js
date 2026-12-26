import { describe, expect, test } from '@jest/globals';
import { drawnBounds } from '../../../../src/presentation/dom/tools/trimmedPicture.js';
import {
  resolveToolPreviewProfile,
  resolveToolPreviewUrl,
} from '../../../../src/presentation/dom/tools/BuildToolHoverPreview.js';

test('a picture is cut to what it draws', () => {
  const rgba = new Uint8ClampedArray(5 * 4 * 4);
  for (const [x, y] of [[1, 2], [3, 1]]) rgba[(y * 5 + x) * 4 + 3] = 255;
  expect(drawnBounds(rgba, 5, 4)).toEqual({ x: 1, y: 1, width: 3, height: 2 });
});

describe('BuildToolHoverPreview', () => {
  test('resolves Kenney city kit preview URLs', () => {
    // Library is the reassigned, buttoned id for Kenney-Commercial-building-d
    // — the raw Kenney entry itself stays button: null (fallback only), so
    // it has no preview of its own anymore. (Market-Stall used to be this
    // example, but Market-Stall-Red is now the one placeable market — see
    // buildingAssets.js, user request 2026-09-08 — so Market-Stall's own
    // button, and the raw Kenney-Commercial-building-a it borrows from, are
    // both null now too.)
    const url = resolveToolPreviewUrl('Library');
    expect(url).toMatch(/kenney_city-kit-commercial/);
    expect(url).toMatch(/building-d\.png$/);
  });

  test('uses enlarged upscale profile for city-kit sprites', () => {
    expect(resolveToolPreviewProfile('Kenney-Suburban-building-type-a')).toBe('city-kit');
    expect(resolveToolPreviewProfile('Kenney-Commercial-building-a')).toBe('city-kit');
  });

  test('uses compact profile for high-res isometric previews', () => {
    expect(resolveToolPreviewProfile('nature:ground_grass')).toBe('high-res');
    expect(resolveToolPreviewProfile('MacadamRoad-001')).toBe('high-res');
  });

  test('resolves editor nature preview URLs', () => {
    const url = resolveToolPreviewUrl('nature:ground_grass');
    expect(url).toBe('/resources/kenney_nature-kit/Isometric/ground_grass_NE.png');
  });

  test('returns null for tools without a PNG preview', () => {
    expect(resolveToolPreviewUrl('bulldoze')).toBeNull();
    expect(resolveToolPreviewUrl('roads')).toBeNull();
  });
});

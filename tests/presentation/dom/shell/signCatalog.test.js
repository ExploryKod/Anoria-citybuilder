import { describe, test, expect } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { GROUP_SIGNS, HEALTH_SIGNS, LABOUR_SIGNS } from '../../../../src/presentation/dom/shell/SignCatalog.js';

const page = readFileSync(new URL('../../../../game.html', import.meta.url), 'utf8');
const signs = [GROUP_SIGNS, LABOUR_SIGNS, HEALTH_SIGNS].flatMap(Object.values);

describe('one sign for one thing', () => {
  test('no two things share a sign', () => {
    const drawn = signs.map((sign) => sign.emoji ?? sign.image);
    expect(new Set(drawn).size).toBe(drawn.length);
  });

  // Regression: the merchants had one emoji in the status bar and another in their house.
  test('the status bar shows the signs of the catalog', () => {
    const named = [...page.matchAll(/<span class="pop-detail-emoji" title="([^"]+)" aria-hidden="true">([^<]+)</g)];
    expect(named.length).toBeGreaterThan(0);
    for (const [, name, emoji] of named) expect([name, emoji]).toEqual([name, signs.find((sign) => sign.name === name)?.emoji]);

    const causes = [...page.matchAll(/data-cause="(\w+)">\s*<span class="pop-detail-emoji" aria-hidden="true">([^<]+)</g)];
    expect(causes.length).toBeGreaterThan(0);
    for (const [, cause, emoji] of causes) expect([cause, emoji]).toEqual([cause, LABOUR_SIGNS[cause]?.emoji]);
  });
});

import { describe, test, expect } from '@jest/globals';
import { CATALOG_MODULES, buildCatalogExport, toJsonValue } from '../../scripts/catalog/catalogExport.js';

// The Rust core reads the export, never the JavaScript: the two must say the same thing (docs/perf.language.plan.md §4).
const asLoaded = (value) => {
  if (value === Infinity) return 'Infinity';
  if (value instanceof Set || Array.isArray(value)) return [...value].map(asLoaded);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, asLoaded(item)]));
  return value;
};

describe('catalog export', () => {
  test('the written JSON holds every catalog exactly as loaded', () => {
    const { catalogs } = JSON.parse(JSON.stringify(buildCatalogExport()));
    for (const [name, module] of Object.entries(CATALOG_MODULES)) {
      const data = Object.fromEntries(Object.entries(module).filter(([, value]) => typeof value !== 'function'));
      expect({ [name]: catalogs[name] }).toStrictEqual({ [name]: asLoaded(data) });
    }
  });

  test('a value JSON would lose is refused, naming it', () => {
    expect(() => toJsonValue({ price: undefined }, 'goods')).toThrow('goods.price');
    expect(() => toJsonValue({ price: NaN }, 'goods')).toThrow('goods.price');
  });
});

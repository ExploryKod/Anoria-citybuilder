import { describe, test, expect } from '@jest/globals';
import { difficultyPresetOf } from '../../../src/contexts/accounting/domain/catalogs/DifficultyPresetCatalog.js';
import {
  CUSTOMS_RATE_BOUNDS,
  FEDERAL_MONETARY_POLICY_BOUNDS,
  HAMLET_FISCAL_RATE_BOUNDS,
  SERVICE_SUBSIDY_BOUNDS,
  VAT_RATE_BOUNDS,
} from '../../../src/contexts/accounting/domain/catalogs/FiscalRateCatalog.js';
import { assertCompanyAidPolicy } from '../../../src/contexts/accounting/domain/policies/CompanyAidPolicy.js';
import { DIFFICULTY_LEVELS } from '../../../src/shared/gameplay/difficulty.js';

const inside = (value, { min, max }) => value >= min && value <= max;

describe('difficulty presets', () => {
  // A preset out of bounds would only show in a game of that level, as a refusal at its first reading.
  test.each(DIFFICULTY_LEVELS.map((level) => level.id))('%s starts within the bounds of every setting', (id) => {
    const preset = difficultyPresetOf(id);
    for (const [field, bounds] of Object.entries(HAMLET_FISCAL_RATE_BOUNDS)) {
      expect([field, inside(preset.rates[field], bounds)]).toEqual([field, true]);
      if (bounds.integer) expect([field, Number.isInteger(preset.rates[field])]).toEqual([field, true]);
    }
    for (const [lever, bounds] of Object.entries(FEDERAL_MONETARY_POLICY_BOUNDS)) {
      expect(inside(preset.monetaryPolicy[lever], bounds)).toBe(true);
    }
    expect(inside(preset.serviceSubsidyPercent, SERVICE_SUBSIDY_BOUNDS)).toBe(true);
    expect(inside(preset.essentialVatPercent, VAT_RATE_BOUNDS)).toBe(true);
    for (const duties of [preset.customs.general, ...Object.values(preset.customs.byGood)]) {
      for (const rate of Object.values(duties)) expect(inside(rate, CUSTOMS_RATE_BOUNDS)).toBe(true);
    }
    expect(() => assertCompanyAidPolicy(preset.companyAid)).not.toThrow();
  });

  test('an unknown level throws', () => {
    expect(() => difficultyPresetOf('normal')).toThrow('normal');
  });
});

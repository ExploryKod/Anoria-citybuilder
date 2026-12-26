import { describe, expect, test } from '@jest/globals';
import { founderPlanOf, foundersInOffice } from '../../../src/contexts/employment/domain/policies/FounderPostPolicy.js';
import { TAX_COLLECTOR_POST } from '../../../src/shared/population/FounderPostCatalog.js';

// Regression: every founder was paid a stipend by the hamlet from the first day, while they only gathered their food.
describe('the founders the hamlet pays', () => {
  const camp = { type: 'House-Mayor', pop: 6, appointedFrom: {} };

  test('nobody on the first day, then the tax collectors and those named to the central bank', () => {
    expect(foundersInOffice([camp], founderPlanOf({}))).toBe(0);
    const collecting = founderPlanOf({ [TAX_COLLECTOR_POST]: { priority: 1, limit: 1 }, 'founder-forager': { priority: 2, limit: null } });
    expect(foundersInOffice([camp], collecting)).toBe(1);
    expect(foundersInOffice([camp, { type: 'CentralBank', pop: 0, appointedFrom: { camp: 2 } }], collecting)).toBe(3);
  });
});

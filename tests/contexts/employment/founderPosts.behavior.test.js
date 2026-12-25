import { describe, test, expect } from '@jest/globals';
import { FOUNDER_POSTS, FOUNDER_POST_SEATS, TAX_COLLECTOR_POST } from '../../../src/shared/population/FounderPostCatalog.js';
import { getFoundingCamp } from '../../../src/shared/gameplay/foundingCamp.js';
import { founderPlanOf, foundersByPost, foundersToShare } from '../../../src/contexts/employment/domain/policies/FounderPostPolicy.js';
import { withStaffingRule } from '../../../src/contexts/employment/domain/policies/StaffingPlanPolicy.js';

const { founders } = getFoundingCamp();
const shared = (choices, count = founders) => foundersByPost(count, founderPlanOf(choices));

describe('Employment — the founders\' posts', () => {
  test('a new game has every founder gathering, and each post can hold them all', () => {
    expect(shared({})).toEqual({ 'founder-forager': founders, 'founder-builder': 0, [TAX_COLLECTOR_POST]: 0 });
    expect(FOUNDER_POST_SEATS).toBe(founders);
  });

  test('the boxes are served in order, a box in turn, up to the open posts', () => {
    const collector = withStaffingRule({}, TAX_COLLECTOR_POST, { priority: 1 });
    expect(shared(collector)).toEqual({ 'founder-forager': 3, 'founder-builder': 0, [TAX_COLLECTOR_POST]: 3 });
    expect(shared(withStaffingRule(collector, TAX_COLLECTOR_POST, { limit: 1 }))).toEqual({ 'founder-forager': 5, 'founder-builder': 0, [TAX_COLLECTOR_POST]: 1 });
    const closed = Object.keys(FOUNDER_POSTS).reduce((choices, post) => withStaffingRule(choices, post, { limit: 0 }), {});
    expect(Object.values(shared(closed))).toEqual([0, 0, 0]);
  });

  test('those named to the central bank are not shared out, nor are the other houses\' residents', () => {
    const camp = { type: getFoundingCamp().buildingType, pop: founders, appointedFrom: {} };
    expect(foundersToShare([camp, { type: 'House-Red', pop: 9, appointedFrom: {} }, { type: 'CentralBank', pop: 0, appointedFrom: { camp: 2 } }])).toBe(founders - 2);
  });
});

import 'fake-indexeddb/auto';
import { describe, test, expect } from '@jest/globals';
import { useDaysPerMonthForTests } from '../../../src/config/events.js';
import { PROBE_DAYS_PER_MONTH, playCityYear, describeDifferences } from '../../helpers/supplyCadenceProbe.js';

/**
 * The ground of the cadence work (docs/perf.gameplay.plan.md, L2): to make the supply cycle run less often and call the result "the same", two runs of the same city
 * must be comparable at all. The same city and the same schedule must give the same monthly flows and the same final state, to the cent. If this fails, no parity
 * between two schedules can be read: the difference would be noise.
 *
 * The parity itself (`describeDifferences(daily, candidate)` is empty) is asserted by the change that adds a candidate schedule, with this probe; today the only
 * schedule is "every day".
 */
describe('Supply cycle — the probe city is reproducible', () => {
  test('the same schedule on the same city gives the same monthly flows and the same final state', async () => {
    useDaysPerMonthForTests(PROBE_DAYS_PER_MONTH);
    const first = await playCityYear({ runsOn: () => true });
    const second = await playCityYear({ runsOn: () => true });

    expect(first.runs).toBeGreaterThan(0);
    expect(Object.keys(first.flows).length).toBeGreaterThan(0);
    expect(describeDifferences(first, second)).toEqual([]);
  }, 60000);
});

import { describe, test, expect } from '@jest/globals';
import { describeStockOrigins } from '../../../src/contexts/supply/domain/policies/HubStockOriginsPolicy.js';

/** Regression: the origin of a lot is a producer instance, to be resolved to its type; it used to come back undefined, so every origin was shown as "…". */
describe('describeStockOrigins', () => {
  test('a lot attributed to a producer instance is resolved to its type', () => {
    const origins = describeStockOrigins({ lots: { 'merchant-1': 20 }, amount: 20, resolveProducerType: (id) => (id === 'merchant-1' ? 'House-Blue' : null) });
    expect(origins).toEqual([{ producerId: 'merchant-1', producerName: '', producerType: 'House-Blue', via: '', amount: 20 }]);
  });

  test('a producer that is gone comes back empty, not undefined', () => {
    expect(describeStockOrigins({ lots: { 'deleted-building': 10 }, amount: 10 })[0].producerType).toBe('');
  });
});

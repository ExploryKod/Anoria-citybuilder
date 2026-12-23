import { reconcileLots, lotOrigin } from './HubLotsPolicy.js';

/**
 * What a good in a hub is made of, by who delivered it: one origin per lot (in lot-key order).
 *
 * A lot key is a producer INSTANCE id (see HubLotsPolicy.js), never a catalog type: the caller resolves it, since this policy has no repository. What cannot be
 * resolved comes back with an empty type and name, which the view says as an unknown origin rather than guessing.
 *
 * @param {object} params
 * @param {Record<string, number>} params.lots
 * @param {number} params.amount what the hub holds of the good
 * @param {(producerId: string) => string | null} [params.resolveProducerType] producer instance id → catalog type
 * @param {(producerId: string) => string | null} [params.resolveProducerName] lot key of an outside partner (a trade city, `city:<id>`) → its name
 * @returns {ReadonlyArray<{ producerId: string, producerName: string, producerType: string, via: string, amount: number }>}
 */
export function describeStockOrigins({ lots, amount, resolveProducerType = () => null, resolveProducerName = () => null }) {
  const entries = Object.entries(reconcileLots(lots, amount)).sort(([a], [b]) => a.localeCompare(b));
  return Object.freeze(
    entries.map(([lotKey, lotAmount]) => {
      const { producerId, via } = lotOrigin(lotKey);
      return Object.freeze({
        producerId,
        // An outside partner (a trade city) is not a building: it has a name, not a type.
        producerName: producerId ? resolveProducerName(producerId) ?? '' : '',
        producerType: producerId ? resolveProducerType(producerId) ?? '' : '',
        via,
        amount: lotAmount,
      });
    })
  );
}

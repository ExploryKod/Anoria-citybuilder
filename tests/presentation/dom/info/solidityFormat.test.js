import { describe, test, expect } from '@jest/globals';
import { formatSolidityModel } from '../../../../src/presentation/dom/info/presenters/formats/solidityFormat.js';
import { MONTHLY_REPAIR, SOLIDITY_MAX } from '../../../../src/shared/solidity/SolidityCatalog.js';
import { monthlyWearOf } from '../../../../src/shared/solidity/SolidityPolicy.js';

describe('the solidity of the État tab', () => {
  test('gives the "?" the figures of this building, which the view has no other way to know', () => {
    const model = formatSolidityModel({ buildingRow: { type: 'Windmill-001', kind: 'windmill', solidity: 50 } });
    expect(model.wear).toBe(monthlyWearOf('Windmill-001') / SOLIDITY_MAX);
    expect(model.repair).toBe(MONTHLY_REPAIR / SOLIDITY_MAX);
  });
});

import { HouseSales } from '../../../src/contexts/accounting/application/services/HouseSales.js';

const COMPANY = { buildingId: 'founders', accountKind: 'entreprise:sci' };

/** The lines a sale writes, and the titles it gives. */
function desk({ seller, journal = [] }) {
  const [lines, titles] = [[], []];
  const sales = new HouseSales({
    ownerOf: async () => seller, nameOf: async () => 'Maison', getJournalEntries: async () => journal,
    giveTitle: async (title) => titles.push(title),
    recordLedgerEntry: async (line) => { lines.push(line); return { recorded: true }; },
  });
  return { sales, lines, titles };
}

describe('a house that changes hands', () => {
  it('leaves the books of the company with its ground, and goes to the household that came rich', async () => {
    const ground = { buildingInstanceId: 'h1', accountBuildingId: 'founders', accountKind: 'entreprise:sci', legs: [{ account: '211', debit: 4000, credit: 0 }, { account: '512', debit: 0, credit: 4000 }] };
    const { sales, lines, titles } = desk({ seller: COMPANY, journal: [ground, { ...ground, buildingInstanceId: 'other' }] });
    await sales.welcome({ turn: 9, houseId: 'h1', fortune: 150000, centimes: 21600 });
    expect(lines.map(({ type, amount, accountBuildingId }) => [type, amount, accountBuildingId])).toEqual([
      ['immigration_fortune', 1500, 'h1'], ['house_purchase', 216, 'h1'], ['house_sale', 216, 'founders'], ['od_ground_sold', 40, 'founders'],
    ]);
    expect(titles).toEqual([{ turn: 9, houseId: 'h1', owner: { buildingId: 'h1', accountKind: 'particulier' } }]);
  });

  it('moves no money when the city gives it to the company', async () => {
    const { sales, lines, titles } = desk({ seller: null });
    await sales.sell({ turn: 9, houseId: 'h1', centimes: 0, buyer: COMPANY });
    expect(lines).toEqual([]);
    expect(titles).toEqual([{ turn: 9, houseId: 'h1', owner: COMPANY }]);
  });
});

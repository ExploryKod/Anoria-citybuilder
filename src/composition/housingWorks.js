import { isSiteFinished, billedOf, subsidyOf } from '../contexts/construction/domain/policies/SiteWorkPolicy.js';
import { isTent } from '../shared/building-identity/houseLevel.js';
import { residentsCountOf } from '../shared/population/residentsCount.js';

/** The account of a household. */
const householdAccount = (houseId) => ({ buildingId: houseId, accountKind: 'particulier' });
const isHousehold = ({ accountKind }) => accountKind === 'particulier';

/**
 * Composition: who has a real house built in the place of a tent, and who pays for it (docs/gameplay/TENTS_AND_HOUSES.md). The founders' property company pays out of its own funds; a
 * household borrows from the city. A household that is gone leaves its works to the city: the payer is read each time, never changed on the site.
 * @param {object} deps
 * @param {import('../contexts/construction/application/services/OrderHouseWorks.js').OrderHouseWorks} deps.orderHouseWorks
 * @param {(houseId: string) => Promise<object | null | undefined>} deps.findBuilding
 * @param {() => object} deps.accounting the accounting context, asked when it is needed
 */
export function createHousingWorks({ orderHouseWorks, findBuilding, accounting }) {
  const housing = () => accounting().housing;
  const siteCosts = () => accounting().siteCosts;

  /** Who pays the works now: null for the city. */
  async function payerOf(site) {
    if (site.payer === null || !isHousehold(site.payer)) return site.payer;
    return (await housing().openLoans()).has(site.payer.buildingId) ? site.payer : null;
  }

  return {
    /** Who pays a day of works and with what, in centimes. @param {object} site */
    async purseOf(site) {
      const [payer, city] = [await payerOf(site), await accounting().stateCash()];
      if (payer === null) return { payer, city, own: 0 };
      if (!isHousehold(payer)) return { payer, city, own: await housing().cashOf(payer) };
      const loan = (await housing().openLoans()).get(payer.buildingId);
      return { payer, city, own: loan.principal - loan.drawn };
    },

    /** The books of a site whose building stands. @param {{ turn: number, site: object }} params */
    async recordDelivery({ turn, site }) {
      const payer = await payerOf(site);
      if (payer === null) return siteCosts().deliver({ turn, site });
      await siteCosts().deliverHouse({ turn, site, payer, centimes: billedOf(site) - subsidyOf(site) });
      if (!isHousehold(payer)) return undefined;
      await housing().book.giveTitle({ turn, houseId: site.replaces, owner: payer });
      return housing().book.start({ turn, houseId: site.replaces });
    },

    /** The books of a site that is given up: a household owes nothing for a house it will not have. @param {{ turn: number, site: object }} params */
    async recordAbandon({ turn, site }) {
      const payer = await payerOf(site);
      if (payer === null) return siteCosts().abandon({ turn, site });
      if (isHousehold(payer)) return housing().book.foreclose({ turn, houseId: payer.buildingId, funds: 0 });
      return siteCosts().abandonHouse({ turn, site, payer, centimes: billedOf(site) - subsidyOf(site) });
    },

    /**
     * What a dwelling is and what could be done for it: its works, its owner, its loan, and for a tent what a real house would ask of the property company or of the household.
     * @param {string} houseId
     * @returns {Promise<{ house: object, tent: boolean, works: object | null, owner: 'company' | 'city' | 'household' | null, loan: object | null, quote: { land: number, works: number, subsidy: number, own: number } | null,
     *   company: { missing: number } | null, offer: object | null }>} amounts in centimes; `company`: null without a property company, `missing` is what it lacks to pay it all; `offer`: the loan the city could make (housingLoanOfferOf)
     */
    async describe(houseId) {
      const house = await findBuilding(houseId);
      if (!house) throw new Error(`[housing] there is no house ${houseId}`);
      const tent = isTent(house);
      const [works, loans] = [await orderHouseWorks.worksOf(houseId), await housing().openLoans()];
      const loan = loans.get(houseId) ?? null;
      if (!tent) return { house, tent, works, owner: (await housing().ownersOf())(houseId), loan, quote: null, company: null, offer: null };
      const { constructionSubsidyPercent: subsidyPercent } = await housing().getSettings();
      const quote = await orderHouseWorks.quote({ houseId, subsidyPercent });
      const owner = await housing().companyAccount();
      const company = owner && { missing: Math.max(0, quote.own + (await orderHouseWorks.stillToPay(owner)) - (await housing().cashOf(owner))) };
      const offer = works ? null : await housing().loanOffer({ houseId, principal: quote.own, inhabitants: residentsCountOf(house) });
      return { house, tent, works, owner: null, loan, quote, company, offer };
    },

    /** The property company has a real house built. @param {{ houseId: string, turn: number }} params @returns {Promise<{ ordered: boolean, missing?: number }>} `missing`: what it lacks, in centimes */
    async orderForCompany({ houseId, turn }) {
      const { quote, company } = await this.describe(houseId);
      const payer = await housing().companyAccount();
      if (!payer || !company) throw new Error('[housing] the founders hold no property company: nobody can have a house built');
      if (company.missing > 0) return { ordered: false, missing: company.missing };
      const { constructionSubsidyPercent: subsidyPercent } = await housing().getSettings();
      await housing().sellGround({ turn, houseId, payer, centimes: quote.land });
      await orderHouseWorks.execute({ houseId, payer, subsidyPercent, turn });
      return { ordered: true };
    },

    /** The city lends a household what its house costs, if it accepts. @param {{ houseId: string, turn: number }} params @returns {Promise<{ ordered: boolean, refusal?: string }>} */
    async lendToHousehold({ houseId, turn }) {
      const { quote, offer, works } = await this.describe(houseId);
      if (works) throw new Error(`[housing] a house is already being built in the place of the tent ${houseId}`);
      if (offer.refusal) return { ordered: false, refusal: offer.refusal };
      const payer = householdAccount(houseId);
      const { constructionSubsidyPercent: subsidyPercent } = await housing().getSettings();
      await housing().book.sign({ turn, houseId, principal: quote.own, rate: offer.rate, months: offer.months });
      await siteCosts().lend({ turn, houseId, centimes: quote.land, key: `ground:${houseId}:${turn}`, description: 'Terrain de la maison' });
      await housing().sellGround({ turn, houseId, payer, centimes: quote.land });
      await orderHouseWorks.execute({ houseId, payer, subsidyPercent, turn });
      return { ordered: true };
    },

    /** The works in the place of a tent that is about to be demolished. @param {string} houseId @returns {Promise<object | null>} null when there are none, or when they are finished */
    async openWorksOf(houseId) {
      const site = await orderHouseWorks.worksOf(houseId);
      return site && !isSiteFinished(site) ? site : null;
    },
  };
}

/**
 * Value object — one fiscal year column in the admin city-ledger (César 3).
 *
 * @typedef {object} CityLedgerYearLines
 * @property {number} year
 * @property {number} initialFunds
 * @property {number} incomeTax
 * @property {number} payrollTax
 * @property {number} vat
 * @property {number} corporateTaxRevenue
 * @property {number} companySubsidy
 * @property {number} housingSubsidy
 * @property {number} housingAid
 * @property {number} guarantees
 * @property {number} exports
 * @property {number} customsImport
 * @property {number} socialContributions
 * @property {number} centralBankProfit
 * @property {number} bankPremiums
 * @property {number} landSales
 * @property {number} mortgageInterest
 * @property {number} mortgages
 * @property {number} constructionSubsidies
 * @property {number} benefactorGifts
 * @property {number} loanCapital
 * @property {number} carryForwardIncome
 * @property {number} totalIncome
 * @property {number} construction
 * @property {number} companyFunding
 * @property {number} maintenance
 * @property {number} salary
 * @property {number} unemploymentBenefit
 * @property {number} sicknessBenefit
 * @property {number} serviceSubsidy
 * @property {number} repairs
 * @property {number} commercialRoutes
 * @property {number} contributions
 * @property {number} diplomaticGifts
 * @property {number} explorations
 * @property {number} imports
 * @property {number} loanInterest
 * @property {number} loanRepayment
 * @property {number} stateArrearsPaid
 * @property {number} carryForwardExpense
 * @property {number} totalExpenses
 * @property {number} balance
 * @property {number} netIncome
 * @property {number} netExpenses
 * @property {number} netFlow
 */

/** @param {number} [year] @returns {CityLedgerYearLines} */
export function createEmptyCityLedgerYearLines(year = 0) {
  return Object.freeze({
    year,
    initialFunds: 0,
    incomeTax: 0,
    payrollTax: 0,
    vat: 0,
    exports: 0,
    customsImport: 0,
    socialContributions: 0,
    centralBankProfit: 0,
    bankPremiums: 0,
    landSales: 0,
    mortgageInterest: 0,
    benefactorGifts: 0,
    loanCapital: 0,
    carryForwardIncome: 0,
    totalIncome: 0,
    construction: 0,
    companyFunding: 0,
    mortgages: 0,
    constructionSubsidies: 0,
    maintenance: 0,
    salary: 0,
    unemploymentBenefit: 0,
    sicknessBenefit: 0,
    serviceSubsidy: 0,
    corporateTaxRevenue: 0,
    companySubsidy: 0,
    housingSubsidy: 0,
    housingAid: 0,
    guarantees: 0,
    repairs: 0,
    commercialRoutes: 0,
    contributions: 0,
    diplomaticGifts: 0,
    explorations: 0,
    imports: 0,
    loanInterest: 0,
    loanRepayment: 0,
    stateArrearsPaid: 0,
    carryForwardExpense: 0,
    totalExpenses: 0,
    balance: 0,
    netIncome: 0,
    netExpenses: 0,
    netFlow: 0,
  });
}

/**
 * @param {Partial<CityLedgerYearLines> & { year: number }} fields
 * @returns {CityLedgerYearLines}
 */
export function createCityLedgerYearLines(fields) {
  return Object.freeze({
    ...createEmptyCityLedgerYearLines(fields.year),
    ...fields,
  });
}

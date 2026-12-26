import { goodLabel } from '../../../presentation/dom/shell/CatalogVocabulary.js';

/** @param {object} entry */
/**
 * The words of the trade lines, by journal type prefix. Imports and exports are told apart everywhere: the merchants' own
 * lines (what they bought and sold, the duty they paid, the freight) and the city's (the duty it received, one per flow).
 * `import_` is what our merchants paid a foreign city; `export_` is the city's income from the export duty.
 */
export const TRADE_LINE_WORDS = Object.freeze([
  ['import_', 'Import'],
  ['freight_', 'Transport'],
  ['duty_paid_import_', 'Douane import payée'],
  ['customs_import_', 'Douane import perçue'],
  ['abroad_sale_', 'Vente export'],
  ['duty_paid_export_', 'Douane export payée'],
  ['export_', 'Douane export perçue'],
]);

/**
 * @param {string} type A journal type
 * @returns {string | null} e.g. "Import Charbon", or null when the type is not a trade line
 */
export function tradeLineLabel(type) {
  for (const [prefix, word] of TRADE_LINE_WORDS) {
    if (type.startsWith(prefix)) return `${word} ${goodLabel(type.slice(prefix.length))}`;
  }
  return null;
}

export function journalEntryTypeLabel(entry) {
  const typeLabels = {
    housing_tax: 'Taxe d’habitation',
    payroll_tax: 'Impôt sur le revenu (IR)',
    vat: 'TVA ventes',
    producer_revenue: 'Ventes HT',
    producer_purchase: 'Achats HT',
    producer_wage: 'Salaires des ouvriers',
    household_wage: 'Salaire perçu',
    corporate_tax: 'Impôt sur les sociétés',
    corporate_tax_revenue: 'Impôt sur les sociétés perçu',
    subsidy_companies: 'Subvention entretien entreprise',
    subsidy_housing: 'Subvention entretien habitation',
    capital_funds: 'Capital',
    loan_capital: 'Capital Prêt',
    construction: 'Construction',
    maintenance: 'Maintenance',
    salary: 'Salaires fonctionnaires',
    unemployment_benefit: 'Salaires chômeurs',
    service_subsidy: 'Subventions des services',
    service_sales: 'Ventes de services',
    consumer_purchase: 'Achats des maisons',
    income_tax: 'Impôt sur le revenu retenu',
    income_tax_refund: 'Impôt sur le revenu remboursé',
    payroll_tax_refund: 'Impôt sur le revenu remboursé aux foyers',
    housing_tax_paid: 'Taxe d’habitation retenu',
    public_wage: 'Salaire de fonctionnaire perçu',
    household_benefit: 'Allocation chômage perçue',
    exploration_pay: 'Voyage d’explorateur payé',
    tenant_search_pay: 'Recherche de locataires payée',
    immigration_fortune: 'Fortune apportée de l’étranger',
    house_works: 'Travaux d’une maison payés',
    house_purchase: 'Maison achetée',    house_sale: 'Maison vendue',
    construction_subsidy: 'Subvention à la construction versée',
    mortgage_drawn: 'Prêt immobilier versé',    mortgage_received: 'Prêt immobilier reçu',
    mortgage_repaid: 'Prêt immobilier remboursé',    mortgage_repayment_received: 'Remboursement de prêt immobilier reçu',
    mortgage_interest_paid: 'Intérêts du prêt immobilier payés',    mortgage_interest_received: 'Intérêts des prêts immobiliers reçus',
    household_exploration_pay: 'Voyage d’explorateur perçu',
    emigration_transfer: 'Argent emporté au départ',
    sickness_benefit: 'Indemnités maladie et invalidité versées',
    household_sickness_benefit: 'Indemnités maladie et invalidité perçues',
    insurance_benefit: 'Indemnités d’assurance versées',
    household_insurance_benefit: 'Indemnités d’assurance perçues',
    service_purchase: 'Achats de services',
    service_subsidy_received: 'Subvention reçue',
    subsidy_companies_received: 'Subvention entretien reçue',
    subsidy_housing_received: 'Subvention entretien des maisons reçue',
    employer_contribution: 'Cotisations patronales',
    housing_aid: 'Aide au logement versée',    housing_aid_received: 'Aide au logement reçue de la ville',
    rent_paid: 'Loyer payé',    rent_received: 'Loyer perçu',
    premises_rent_paid: 'Loyer du local payé',    premises_rent_received: 'Loyer du local perçu',
    land_purchase: 'Terrain acheté',    land_sale: 'Terrain vendu',
    company_capital_paid: 'Fonds propres versés',    company_capital_received: 'Fonds propres reçus',
    shareholder_capital_paid: 'Fonds propres versés (actionnaire)',    shareholder_capital_received: 'Fonds propres reçus (ville actionnaire)',
    aid_loan_paid: 'Prêt accordé à une entreprise',    aid_loan_received: 'Prêt reçu de la ville',
    aid_loan_repaid: 'Prêt de la ville remboursé',    aid_loan_repayment_received: 'Prêt à une entreprise remboursé',
    aid_interest_paid: 'Intérêts versés à la ville',    aid_interest_received: 'Intérêts reçus d’une entreprise',
    state_dividend_paid: 'Dividendes versés à la ville',    state_dividend_received: 'Dividendes reçus d’une entreprise',
    liquidation_stock_sale: 'Stock vendu en liquidation',    liquidation_surplus_paid: 'Caisse rendue à la ville',
    liquidation_surplus_received: 'Capital rendu par une entreprise liquidée',    wage_guarantee: 'Salaires avancés par la ville',
    wage_debt_paid: 'Salaires impayés réglés',    contribution_debt_paid: 'Cotisations impayées réglées',
    corporate_tax_debt_paid: 'Impôt impayé réglé',    premises_rent_debt_paid: 'Loyer du local impayé réglé',
    corporate_tax_debt_received: 'Impôt sur les sociétés impayé encaissé', contribution_debt_received: 'Cotisations impayées encaissées',
    premises_rent_debt_received: 'Loyer du local impayé encaissé',
    social_contribution: 'Cotisations sociales perçues',
    enterprise_participation: 'Participation aux résultats versée',
    enterprise_dividend: 'Dividendes versés',
    household_participation: 'Participation aux résultats perçue',
    household_dividend: 'Dividendes perçus',
    exceptional_expenses: 'Réparation',
    commercial_route: 'Commission Négociants',
    contribution: 'Contribution',
    loan_interest: 'Intérêts',
    loan_arrears_interest_paid: 'Intérêts en retard',
    loan_repayment: 'Remboursement',
  };

  // A trade line is named after what it is and after its good, as the catalog names it ("Import Charbon").
  const traded = tradeLineLabel(entry.type);
  if (traded) return traded;

  return typeLabels[entry.type] || entry.type;
}

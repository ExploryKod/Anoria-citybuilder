/**
 * JournalPresenter — rendu HTML du grand livre (données déjà chargées).
 */

import { TimeManager } from '../../../../shared/time/TimeManager.js';
import { html } from '../../shell/safeHtml.js';
import { formatJournalEntryDetails } from './formatJournalEntryDescription.js';
import { goodLabel, unresolvedTerm } from '../../shell/CatalogVocabulary.js';
import { STATE_ARREARS_KINDS, stateArrearsTypesOf } from '../../../../shared/accounting-catalog/StateArrearsCatalog.js';
import { formatEuro } from '../../../../contexts/accounting/presentation/formatMoney.js';
import { tradeLineLabel } from '../../../../contexts/accounting/presentation/JournalExportViewModel.js';
import { accountLabelOf, pcgOfJournalType, planOfAccount } from '../../../../shared/accounting-catalog/PcgJournalCatalog.js';

/** The chart of accounts an entry is booked in, as the player reads it: M57 for the city and the hamlets, the PCG for the others. */
const PLAN_NAMES = Object.freeze({ pcg: 'PCG', m57: 'M57' });

/**
 * The legs of an écriture as an accountant reads them: account, title, debit, credit, and the two totals, which are equal.
 * A line with no legs that is not informative is a defect, not something to draw the old way.
 * @param {object} entry
 * @param {boolean} isInformative
 * @returns {string}
 */
function renderEntryLegs(entry, isInformative) {
  if (isInformative) return html``;
  // A year closed by a purge is shown from its totals per type: a digest of the year, not an écriture.
  if (entry.closed) return html`<div class="journal-entry-legs-note">Total de l’année close : ce n’est pas une écriture</div>`;
  if (!entry.legs) throw new Error(`[journal] the écriture ${entry.id} (${entry.type}) has no legs: it was written before the entries carried them`);
  const money = (centimes) => (centimes > 0 ? formatEuro(centimes / 100) : '');
  const totalDebit = entry.legs.reduce((sum, leg) => sum + leg.debit, 0);
  const totalCredit = entry.legs.reduce((sum, leg) => sum + leg.credit, 0);
  const plan = PLAN_NAMES[planOfAccount(entry.accountBuildingId)];
  const rows = entry.legs
    .map(
      (leg) => html`
        <tr class="${leg.credit > 0 ? 'journal-entry-leg--credit' : ''}">
            <td class="journal-entry-leg-account">${leg.account}</td>
            <td class="journal-entry-leg-label">${accountLabelOf(leg.account)}</td>
            <td class="journal-entry-leg-amount">${money(leg.debit)}</td>
            <td class="journal-entry-leg-amount">${money(leg.credit)}</td>
        </tr>`
    );
  return html`
        <table class="journal-entry-legs" aria-label="Jambes de l’écriture (${plan})">
            <thead><tr><th>Compte ${plan}</th><th>Libellé</th><th class="journal-entry-leg-amount">Débit</th><th class="journal-entry-leg-amount">Crédit</th></tr></thead>
            <tbody>${rows}</tbody>
            <tfoot><tr><td colspan="2">Total</td><td class="journal-entry-leg-amount">${formatEuro(totalDebit / 100)}</td><td class="journal-entry-leg-amount">${formatEuro(totalCredit / 100)}</td></tr></tfoot>
        </table>`;
}

/** "Import Blé" / "Douane export perçue Bois": a trade line is named after what it is and the good the catalog names. */
const tradeLabel = tradeLineLabel;

/**
 * @param {number} amount
 * @returns {string}
 */
function formatSignedEuro(amount) {
  return `${amount >= 0 ? '+' : ''}${formatEuro(amount)}`;
}

/**
 * @param {string} sign
 * @param {number} amount
 * @returns {string}
 */
function formatPrefixedEuro(sign, amount) {
  return `${sign}${formatEuro(amount)}`;
}

/**
 * @param {{ label: string, amountHtml: string, className: string, tooltip: string }} params
 * @returns {string}
 */
function renderSummaryItem({ label, amountHtml, className, tooltip }) {
  return html`
    <div class="journal-summary-item ${className}" title="${tooltip}">
        <span class="label">
            ${label}
            <span class="journal-summary-help" aria-hidden="true">ⓘ</span>
        </span>
        <span class="amount">${amountHtml}</span>
    </div>`;
}

/**
 * @param {import('../../../../contexts/accounting/domain/read-models/GeneralLedgerView.js').GeneralLedgerYear} yearData
 * @returns {string}
 */
function renderYearSummary(yearData) {
  const netClass = yearData.netFlow >= 0 ? 'positive' : 'negative';
  const resultTooltip =
    `Résultat net de l'année : revenus (+${yearData.incomeTotal} €) − dépenses (−${yearData.expensesTotal} €) = ${formatSignedEuro(yearData.netFlow)}. ` +
    'Ne comprend pas le capital de départ ni les soldes des années précédentes.';

  const items = [
    renderSummaryItem({
      label: 'Revenus:',
      amountHtml: formatPrefixedEuro('+', yearData.incomeTotal),
      className: 'income',
      tooltip: 'Total des entrées comptables de l’année (impôts, exports, capital prêt, etc.).',
    }),
    renderSummaryItem({
      label: 'Dépenses:',
      amountHtml: formatPrefixedEuro('-', yearData.expensesTotal),
      className: 'expenses',
      tooltip: 'Total des sorties comptables de l’année (salaires, maintenance, imports, intérêts, etc.).',
    }),
    renderSummaryItem({
      label: 'Résultat:',
      amountHtml: formatSignedEuro(yearData.netFlow),
      className: `netflow ${netClass}`,
      tooltip: resultTooltip,
    }),
  ];

  if (yearData.isCurrentYear && yearData.treasuryBalance != null) {
    const treasuryClass = yearData.treasuryBalance >= 0 ? 'positive' : 'negative';
    const treasuryTooltip =
      `Trésorerie actuelle en caisse : ${formatSignedEuro(yearData.treasuryBalance)}. ` +
      'Cumul depuis le début de la partie (capital initial + résultats de toutes les années jouées). ' +
      `Diffère du résultat de l'année (${formatSignedEuro(yearData.netFlow)}) si des années antérieures ont dégagé un excédent ou un déficit.`;
    items.push(renderSummaryItem({
      label: 'Trésorerie:',
      amountHtml: formatSignedEuro(yearData.treasuryBalance),
      className: `treasury ${treasuryClass}`,
      tooltip: treasuryTooltip,
    }));
  }

  return html`${items}`;
}

/**
 * @param {import('../../../../contexts/accounting/domain/read-models/GeneralLedgerView.js').GeneralLedgerMonth} monthData
 * @returns {string}
 */
function renderMonthSummary(monthData) {
  const monthNetClass = monthData.netFlow >= 0 ? 'positive' : 'negative';
  const monthTooltip =
    `Résultat net du mois : revenus (+${monthData.incomeTotal} €) − dépenses (−${monthData.expensesTotal} €) = ${formatSignedEuro(monthData.netFlow)}.`;

  return html`${[
    renderSummaryItem({
      label: 'Revenus:',
      amountHtml: formatPrefixedEuro('+', monthData.incomeTotal),
      className: 'income',
      tooltip: 'Entrées comptables du mois.',
    }),
    renderSummaryItem({
      label: 'Dépenses:',
      amountHtml: formatPrefixedEuro('-', monthData.expensesTotal),
      className: 'expenses',
      tooltip: 'Sorties comptables du mois.',
    }),
    renderSummaryItem({
      label: 'Résultat:',
      amountHtml: formatSignedEuro(monthData.netFlow),
      className: `netflow ${monthNetClass}`,
      tooltip: monthTooltip,
    }),
  ]}`;
}

/**
 * @param {import('../../../../contexts/accounting/domain/read-models/GeneralLedgerView.js').GeneralLedgerView} ledger
 * @param {{
 *   INFO_JOURNAL_TYPE_LABELS: Record<string, string>,
 *   isInfoPseudoMovementType: (type: string) => boolean,
 *   labelForInfoJournalType: (type: string) => string,
 * }} accounting
 * @param {Map<string, string>} hamletNames
 * @param {string} scopeLabel The hamlet shown in each year header, or "Tous les hameaux".
 * @returns {string}
 */
export function renderJournalList(ledger, accounting, hamletNames, scopeLabel) {
  const sortHint = html`
        <p class="journal-sort-hint">Plus récent en haut — années et mois triés du plus récent au plus ancien.</p>
    `;

  return html`${[
    sortHint,
    ...ledger.years
      .map((yearData) => {
        const yearDisplay = yearData.year === 0 ? '0 JC' : `${yearData.year} ap JC`;

        return html`
            <div class="journal-year-group">
                <div class="journal-year-header">
                    <h3>Année ${yearDisplay} <span class="journal-year-scope">${scopeLabel}</span></h3>
                    <div class="journal-year-summary">
                        ${renderYearSummary(yearData)}
                    </div>
                </div>

                ${yearData.months
                  .map((monthData) => {
                    const yearDisplayMonth =
                      monthData.year === 0 ? '0 JC' : `${monthData.year} ap JC`;

                    return html`
                        <div class="journal-month-group">
                            <div class="journal-month-header">
                                <h4>${monthData.monthName} ${yearDisplayMonth}</h4>
                                <div class="journal-month-summary">
                                    ${renderMonthSummary(monthData)}
                                </div>
                            </div>
                            <div class="journal-month-entries">
                                ${monthData.entries.map((entry) => createJournalEntryHTML(entry, accounting, hamletNames))}
                            </div>
                        </div>
                    `;
                  })}
            </div>
        `;
      }),
  ]}`;
}

/**
 * @param {object} entry
 * @param {{
 *   INFO_JOURNAL_TYPE_LABELS: Record<string, string>,
 *   isInfoPseudoMovementType: (type: string) => boolean,
 *   labelForInfoJournalType: (type: string) => string,
 * }} accounting
 * @returns {string}
 */
function createJournalEntryHTML(entry, accounting, hamletNames) {
  const hamletName = hamletNames.get(entry.hamletId);
  if (hamletName === undefined) {
    throw new Error(`[journal] entry ${entry.id} belongs to an unknown hamlet ${entry.hamletId}`);
  }
  const {
    INFO_JOURNAL_TYPE_LABELS,
    isInfoPseudoMovementType,
    labelForInfoJournalType,
  } = accounting;
  // The date the player reads is the game's: a turn is a day, so the entry is dated by its turn in the calendar.
  const gameDate = TimeManager.formatGameDate(entry.turn);

  let isIncome = false;

  if (
    isInfoPseudoMovementType(entry.type) ||
    entry.type === 'loan_default_repayment'
  ) {
    isIncome = false;
  } else if (
    entry.type === 'housing_tax' ||
    entry.type === 'payroll_tax' ||
    entry.type === 'vat' ||
    entry.type === 'producer_revenue' ||
    entry.type === 'works_revenue' ||
    entry.type === 'corporate_tax_revenue' ||
    entry.type === 'corporate_tax_debt_received' ||
    entry.type === 'contribution_debt_received' ||
    entry.type === 'service_sales' ||
    entry.type === 'service_subsidy_received' ||
    entry.type === 'subsidy_companies_received' ||
    entry.type === 'subsidy_housing_received' ||
    entry.type === 'housing_aid_received' ||
    entry.type === 'social_contribution' ||
    entry.type === 'household_participation' ||
    entry.type === 'household_dividend' ||
    entry.type === 'income_tax_refund' ||
    entry.type === 'household_wage' ||
    entry.type === 'capital_funds' ||
    entry.type === 'loan_capital'
  ) {
    isIncome = true;
  } else if (entry.type.startsWith('export_') || entry.type.startsWith('customs_import_') || entry.type.startsWith('abroad_sale_')) {
    isIncome = true;
  } else if (entry.type.startsWith('import_') || entry.type.startsWith('freight_') || entry.type.startsWith('duty_paid_')) {
    isIncome = false;
  } else if (
    entry.type === 'salary' ||
    entry.type === 'maintenance' ||
    entry.type === 'construction' ||
    entry.type === 'construction_refund' ||
    entry.type === 'exceptional_expenses' ||
    entry.type === 'commercial_route'
  ) {
    isIncome = false;
  }

  const typeClass = isIncome ? 'positive' : 'negative';

  const typeLabels = {
    housing_tax: 'Taxe d’habitation',
    payroll_tax: 'Impôt sur le revenu (IR)',
    vat: 'TVA ventes',
    producer_revenue: 'Ventes HT',
    producer_purchase: 'Achats HT',
    works_revenue: 'Travaux facturés HT',
    producer_wage: 'Salaires des ouvriers',
    household_wage: 'Salaire perçu',
    corporate_tax: 'Impôt sur les sociétés',
    corporate_tax_revenue: 'Impôt sur les sociétés perçu',
    subsidy_companies: 'Aide à l’entretien des entreprises',
    subsidy_housing: 'Aide à l’entretien des maisons',
    capital_funds: 'Capital de départ',
    construction: 'Construction',
    construction_refund: 'Remboursement construction',
    exceptional_expenses: 'Réparation',
    maintenance: 'Maintenance mensuelle',
    salary: 'Salaires fonctionnaires',
    unemployment_benefit: 'Allocations chômage',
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
    commercial_route: 'Commission Négociants',
    contribution: 'Contribution',
    loan_capital: 'Capital Prêt',
    loan_interest: 'Intérêts prêt',
    loan_arrears_interest_paid: 'Intérêts en retard',
    loan_repayment: 'Remboursement prêt',
    ...INFO_JOURNAL_TYPE_LABELS,
    ...Object.fromEntries(Object.entries(STATE_ARREARS_KINDS).map(([kind, facts]) => [stateArrearsTypesOf(kind).settlement, `${facts.label} impayés réglés`])),
    od_loan_interest_due: labelForInfoJournalType('od_loan_interest_due'),
    loan_default_repayment: labelForInfoJournalType('info_loan_repayment'),
  };

  const entryDetails = formatJournalEntryDetails(entry);

  let partnerName = null;
  if (
    entry.partnerId &&
    (entry.type.startsWith('import_') ||
      entry.type.startsWith('export_') ||
      entry.type.startsWith('freight_') ||
      entry.type.startsWith('duty_paid_') ||
      entry.type.startsWith('customs_import_') ||
      entry.type.startsWith('abroad_sale_') ||
      entry.type === 'commercial_route')
  ) {
    try {
      const partnersData = localStorage.getItem('commerce_partners');
      if (partnersData) {
        const partners = JSON.parse(partnersData);
        const partner = partners.find((p) => p.id === entry.partnerId);
        if (partner) {
          partnerName = partner.name;
        }
      }
    } catch (e) {
      console.warn('Failed to get partner name:', e);
    }
  }

  // Where the line sits in the chart of accounts (PcgJournalCatalog.js): its account number, and the colour family that follows.
  const pcg = pcgOfJournalType(entry.type);
  const isInformative = isInfoPseudoMovementType(entry.type) || Object.hasOwn(INFO_JOURNAL_TYPE_LABELS, entry.type) || entry.type.startsWith('loan_default_');
  if (!pcg && !isInformative) unresolvedTerm('journal account', entry.type);
  // The journal code (BQ bank, OD opérations diverses…) the écriture is booked in; its accounts are in the legs below.
  const accountBadge = entry.journal
    ? html`<span class="journal-entry-account" title="Code journal${pcg?.household ? ' (hors PCG : un ménage n\'est pas une entité)' : ''}">${entry.journal}</span>`
    : '';

  return html`
        <div class="journal-entry${isInformative ? ' journal-entry--informative' : ''}">
            <div class="journal-entry-header">
                ${isInformative ? html`<span class="journal-entry-info" role="img" title="Informatif : cette ligne ne déplace aucun argent" aria-label="Informatif : aucun argent déplacé">ℹ️</span>` : ''}
                <span class="journal-entry-type ${entry.type}"${pcg ? html` data-tone="${pcg.tone}"` : ''}>${accountBadge}${typeLabels[entry.type] ?? tradeLabel(entry.type) ?? unresolvedTerm('journal line label', entry.type)}</span>
                <span class="journal-entry-hamlet">${hamletName}</span>
                ${partnerName ? html`<span class="journal-entry-partner">🤝 ${partnerName}</span>` : ''}
                <span class="journal-entry-amount ${typeClass}">
                    ${typeClass === 'positive' ? '+' : '-'}${Math.abs(entry.amount)}€
                </span>
            </div>
            ${renderEntryLegs(entry, isInformative)}
            <div class="journal-entry-details">
                ${
                  entryDetails.length
                    ? html`
                <div class="journal-entry-facts">
                    ${entryDetails
                      .map(
                        ({ label, value }) => html`
                        <span class="journal-entry-fact">
                            <span class="journal-entry-fact-label">${label}:</span>
                            <span class="journal-entry-fact-value">${value}</span>
                        </span>
                    `
                      )}
                </div>
                `
                    : ''
                }
                <div class="journal-entry-meta">
                    ${entry.id != null ? html`<span class="journal-entry-id">N° ${entry.id}</span>` : ''}
                    ${entry.buildingInstanceId ? html`<span class="journal-entry-asset-id" title="${entry.buildingInstanceId}">Id bâtiment: ${entry.buildingInstanceId}</span>` : ''}
                    ${entry.turn !== undefined ? html`<span class="journal-entry-turn-number">Tour: ${entry.turn}</span>` : ''}
                    <span class="journal-entry-date">${gameDate}</span>
                </div>
            </div>
        </div>
    `;
}

import { formatEuro } from '../../../../contexts/accounting/presentation/formatMoney.js';
import { buildingName, goodLabel } from '../../shell/CatalogVocabulary.js';

/** The lines that carry the building they are for ("Building: <type>"): its construction, and what its site does with the goods and the building. */
const BUILDING_LINES = new Set(['construction', 'od_site_materials', 'od_site_delivered', 'od_site_abandoned']);

const MONTH_NAMES =
  'Janvier|Février|Mars|Avril|Mai|Juin|Juillet|Août|Septembre|Octobre|Novembre|Décembre';

/** Remove type label prefix already shown in the entry badge. */
const DESCRIPTION_PREFIX_BY_TYPE = {
  payroll_tax: /^Impôt sur le revenu \(IR\)\s*-\s*/i,
  vat: /^TVA ventes\s*-\s*/i,
  salary: /^Salaires fonctionnaires\s*-\s*/i,
  unemployment_benefit: /^Salaires chômeurs\s*-\s*/i,
  maintenance: /^Maintenance mensuelle\s*-\s*/i,
  housing_tax: /^Taxe d’habitation(?:\s*\([^)]*\))?\s*-\s*/i,
  construction: /^Building:\s*/i,
  capital_funds: /^Capital de départ:\s*/i,
  loan_capital: /^Capital prêt\s*-\s*/i,
  loan_interest: /^Intérêts prêt\s*-\s*/i,
  loan_repayment: /^Remboursement prêt\s*-\s*/i,
  info_loan_repayment: /^\[Informatif\]\s+Capital prêt\s*—\s*/i,
  loan_default_repayment: /^Capital prêt\s+\w+\s+impayé\s*\(/i,
  commercial_route: /^Commission\s*-\s*/i,
  exceptional_expenses: /^Réparation\s*-\s*/i,
};

const PERIOD_LABEL_PATTERN = new RegExp(
  `^(?:${MONTH_NAMES})\\s+(?:\\d+\\s*(?:ap\\s+)?JC|\\d+)(?:\\s*\\((.+)\\))?\\s*$`,
  'i'
);

const MONTH_ONLY_PATTERN = new RegExp(`^(?:${MONTH_NAMES})\\s*$`, 'i');
const YEAR_ONLY_PATTERN = /^Année\s+\d+\s*(?:ap\s+)?JC\s*$/i;

/**
 * @param {string} text
 * @returns {{ remainder: string, parenthetical: string | null }}
 */
function splitPeriodLabel(text) {
  const periodMatch = text.match(PERIOD_LABEL_PATTERN);
  if (periodMatch) {
    return {
      remainder: '',
      parenthetical: periodMatch[1] || null,
    };
  }

  if (MONTH_ONLY_PATTERN.test(text) || YEAR_ONLY_PATTERN.test(text)) {
    return { remainder: '', parenthetical: null };
  }

  const parenMatch = text.match(/^\((.+)\)$/);
  if (parenMatch) {
    return { remainder: '', parenthetical: parenMatch[1] };
  }

  return { remainder: text, parenthetical: null };
}

/**
 * @typedef {{ label: string, value: string }} JournalEntryDetail
 */

/**
 * @param {{ type?: string, description?: string }} entry
 * @returns {JournalEntryDetail[]} Labeled detail rows (month/year omitted — shown in section headers).
 */
export function formatJournalEntryDetails(entry) {
  const raw = (entry.description || '').trim();
  if (!raw) {
    return [];
  }

  if (entry.type === 'payroll_tax') {
    const rate = raw.match(/\((\d+)%[,)]/);
    const assietteTotal = raw.match(/assiette\s+(\d+)€/i);
    const assietteDetail = raw.match(/:\s*(.+)\)$/i);
    const details = [];
    if (rate) {
      details.push({ label: 'Taux', value: `${rate[1]}%` });
    }
    if (assietteTotal) {
      details.push({ label: 'Assiette', value: formatEuro(assietteTotal[1]) });
    }
    if (assietteDetail) {
      details.push({ label: 'Détail assiette', value: assietteDetail[1] });
    }
    return details;
  }

  if (entry.type === 'salary') {
    const calc = raw.match(/\((\d+\s*fonct\.\s*×\s*\d+€)\)/i);
    if (calc) {
      return [{ label: 'Calcul fonctionnaires', value: calc[1] }];
    }
    const legacy = raw.match(/\((\d+\s*hab\.\s*×\s*\d+€(?:\s*÷\s*\d+)?)\)/i);
    return legacy ? [{ label: 'Calcul fonctionnaires', value: legacy[1] }] : [];
  }

  if (entry.type === 'unemployment_benefit') {
    const calc = raw.match(/\((\d+\s*chôm\.\s*×\s*\d+€\s*×\s*\d+%)\)/i);
    return calc ? [{ label: 'Calcul chômeurs', value: calc[1] }] : [];
  }

  if (entry.type === 'housing_tax') {
    const houses = raw.match(/\((\d+)\s*log\.\)/i);
    return houses ? [{ label: 'Logements', value: houses[1] }] : [];
  }

  if (
    entry.type === 'maintenance' ||
    entry.type?.startsWith('import_') ||
    entry.type?.startsWith('export_') ||
    entry.type?.startsWith('freight_') ||
    entry.type?.startsWith('duty_paid_') ||
    entry.type?.startsWith('customs_import_') ||
    entry.type?.startsWith('abroad_sale_')
  ) {
    return [];
  }

  if (BUILDING_LINES.has(entry.type)) {
    const building = raw.replace(/^Building:\s*/i, '').trim();
    if (!building) return [];
    const facts = [{ label: 'Bâtiment', value: buildingName(building) }];
    // A line of its site says what it paid for: the bill of a construction company, or a good.
    if (entry.resource) facts.push({ label: 'Pour', value: entry.resource === 'works' ? 'Facture des travaux' : goodLabel(entry.resource) });
    return facts;
  }

  if (entry.type === 'capital_funds') {
    const amount = raw.replace(/^Capital de départ:\s*/i, '').trim();
    return amount ? [{ label: 'Montant', value: amount }] : [];
  }

  let text = raw;
  const prefix = entry.type ? DESCRIPTION_PREFIX_BY_TYPE[entry.type] : null;
  if (prefix) {
    text = text.replace(prefix, '').trim();
  }

  if (entry.type?.startsWith('import_') || entry.type?.startsWith('export_')) {
    text = text.replace(/^(Import|Export)\s+\S+\s*/i, '').trim();
  }

  const { remainder, parenthetical } = splitPeriodLabel(text);
  const value = parenthetical || remainder;

  if (!value) {
    return [];
  }

  return [{ label: 'Détail', value }];
}

/**
 * @param {{ type?: string, description?: string }} entry
 * @returns {string} Plain-text fallback (e.g. exports).
 */
export function formatJournalEntryDescription(entry) {
  return formatJournalEntryDetails(entry)
    .map(({ label, value }) => `${label}: ${value}`)
    .join(' · ');
}

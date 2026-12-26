import { formatEuro } from '../../../contexts/accounting/presentation/formatMoney.js';
import { DEPARTURE_CAUSES } from '../../../shared/population/DepartureCauseCatalog.js';
import { buildingName } from '../shell/CatalogVocabulary.js';
import { confirmModal } from '../shell/ConfirmModal.js';
import { WEALTHY_HOME_LEVEL } from '../../../shared/population/ImmigrationCatalog.js';
import { showInfoToast, showSuccessToast, showWarningToast } from '../shell/ToastNotifier.js';

/** The instalments missed in a row that make a household leave. */
const MORTGAGE_MISSED_LIMIT = DEPARTURE_CAUSES.mortgageUnpaid.threshold;

const euros = (centimes) => formatEuro(centimes / 100);
const percent = (rate) => `${(rate * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`;

/** Why a household gets no loan. @param {{ refusal: string, incomeMonths: number, instalment: number, highest: number, missingFund: number }} offer */
export function loanRefusalWords(offer) {
  switch (offer.refusal) {
    case 'empty': return 'personne n’habite ici.';
    case 'wage': return `il faut un **salaire** pendant ${offer.incomeMonths} mois de suite.`;
    case 'income': return `la mensualité ne doit pas dépasser **${euros(offer.highest)}** avec leur revenu.`;
    case 'fund': return `il manque **${euros(offer.missingFund)}** dans l’argent réservé aux prêts.\n> administrator > housing`;
    default: throw new Error(`[housing] a loan is refused for "${offer.refusal}", which the screen cannot say`);
  }
}

function tentText({ quote, company, offer, rent }) {
  const price = [
    '## Prix d’une vraie maison',
    `- 🌱 Terrain, versé à la ville : **${euros(quote.land)}**\n- 🔨 Travaux des professionnels : **${euros(quote.works)}**${quote.subsidy > 0 ? `\n- 🏛️ Part de la ville : **−${euros(quote.subsidy)}**` : ''}\n- 🧾 Reste à payer : **${euros(quote.own)}**`,
  ];
  const loan = [
    '## Prêter aux habitants',
    `Ils deviennent **propriétaires** et remboursent **${euros(offer.instalment)}** par mois pendant **${offer.months} mois** (${percent(offer.rate)} par an).`,
    `- 💶 Leur revenu du mois : **${euros(offer.income)}**`,
    offer.refusal ? `**Impossible** : ${loanRefusalWords(offer)}` : `Après **${MORTGAGE_MISSED_LIMIT} mensualités manquées de suite**, ils partent et la ville perd le reste du prêt.`,
  ];
  const build = company === null ? [] : [
    '## Faire bâtir par la SCI',
    `La maison est à la **SCI**, les habitants deviennent **locataires** : au moins **${euros(rent)}** par mois.`,
    ...(company.missing > 0 ? [`**Impossible** : il manque **${euros(company.missing)}** à la SCI.\n> administrator > housing`] : []),
  ];
  return [...price, ...loan, ...build].join('\n\n');
}

function loanText({ loan, works }) {
  if (loan.instalment === null) {
    return `La maison est **en travaux** : les mensualités commencent quand elle est debout.\n\n- 🏦 Prêt accordé : **${euros(loan.principal)}**\n- 🔨 Déjà utilisé : **${euros(loan.drawn)}**${works?.waiting ? '\n\nLe chantier est **arrêté** : sa fiche dit pourquoi.' : ''}`;
  }
  const late = loan.missedInARow > 0
    ? `**${loan.missedInARow} mensualité${loan.missedInARow > 1 ? 's' : ''} manquée${loan.missedInARow > 1 ? 's' : ''} de suite.** À ${MORTGAGE_MISSED_LIMIT}, les habitants partent.`
    : null;
  return [
    ...(late ? [late] : []),
    `- 💶 Mensualité : **${euros(loan.due.total)}**\n- 🏦 Reste dû : **${euros(loan.owed)}**\n- 📅 Mensualités restantes : **${loan.schedule.length}**\n- ✅ Déjà payées : **${loan.paid}**\n- ⚠️ Manquées en tout : **${loan.missed}**\n- 📈 Taux : **${percent(loan.rate)}** par an`,
  ].join('\n\n');
}

const OWNERS = Object.freeze({ company: 'la **SCI des fondateurs**', city: 'la **ville**', household: 'ses **habitants**' });

/** What the sheet says, and what the player can order from it. @param {object} deed the desk's describeHouse (housingDesk.js) */
export function houseDeedModel(deed) {
  const { tent, works, loan, owner, offer, company, household, price, hasCompany, deferralMonths } = deed;
  const parts = [];
  const actions = [];
  if (!tent) parts.push(`Cette maison appartient à ${OWNERS[owner]}.`);
  if (household) parts.push(`Ses habitants vivent de leur **fortune** : **${euros(household.fortune)}**. Sans toucher d’aide, ils n’acceptent que les métiers ouverts par une maison de **niveau ${WEALTHY_HOME_LEVEL}**.`);
  if (loan) parts.push('## Prêt immobilier', loanText(deed));
  if (loan && loan.instalment !== null) actions.push({ id: 'defer', label: `Reporter ${deferralMonths} mensualités`, enabled: true });
  if (tent && works && !loan) parts.push('Une vraie maison est **en travaux** à la place de cette tente.');
  if (tent && !works) {
    parts.push(tentText(deed));
    actions.push({ id: 'lend', label: 'Accorder le prêt', enabled: offer.refusal === null });
    if (company) actions.push({ id: 'build', label: 'Faire bâtir par la SCI', enabled: company.missing === 0 });
  }
  if (!tent && owner === 'city' && hasCompany) {
    parts.push('Tant qu’elle est à la ville, ceux qui y vivent ne paient **pas de loyer**.');
    actions.push({ id: 'sell', label: `Vendre à la SCI (${euros(price)})`, enabled: true }, { id: 'give', label: 'Donner à la SCI', enabled: true });
  }
  return { text: parts.join('\n\n'), actions, schedule: loan?.schedule ?? [] };
}

/** Every instalment to come, folded until asked for. */
function scheduleElement(schedule) {
  const box = document.createElement('details');
  box.className = 'house-deed-schedule';
  const summary = document.createElement('summary');
  summary.textContent = 'Échéancier';
  const table = document.createElement('table');
  const row = (tag, cells) => {
    const line = document.createElement('tr');
    line.append(...cells.map((text) => {
      const cell = document.createElement(tag);
      cell.textContent = text;
      return cell;
    }));
    return line;
  };
  const head = document.createElement('thead');
  head.append(row('th', ['Mois', 'Intérêts', 'Capital', 'Reste']));
  const body = document.createElement('tbody');
  body.append(...schedule.map(({ interest, principal, left }, at) => row('td', [String(at + 1), euros(interest), euros(principal), euros(left)])));
  table.append(head, body);
  box.append(summary, table);
  return box;
}

/** Carries out what the player asked. @returns {Promise<void>} */
async function perform(desk, houseId, action, deed) {
  switch (action) {
    case 'lend': {
      const { ordered } = await desk.lendToHousehold(houseId);
      if (ordered) showSuccessToast('Prêt accordé : le chantier est ouvert.');
      else showWarningToast('Le prêt n’est plus possible.');
      return;
    }
    case 'build': {
      const { ordered, missing } = await desk.orderForCompany(houseId);
      if (ordered) showSuccessToast('La SCI fait bâtir : le chantier est ouvert.');
      else showWarningToast(`Il manque ${euros(missing)} à la SCI.`);
      return;
    }
    case 'defer':
      await desk.defer(houseId);
      showInfoToast(`${deed.deferralMonths} mensualités reportées.`);
      return;
    case 'sell':
    case 'give': {
      const ceded = await desk.cede({ houseId, centimes: action === 'sell' ? deed.price : 0 });
      if (ceded) showSuccessToast('La maison est à la SCI.');
      else showWarningToast('La SCI n’a pas de quoi l’acheter.');
      return;
    }
    default: throw new Error(`[housing] the sheet of a house has no action "${action}"`);
  }
}

/**
 * The walls of a dwelling: who owns them, what a real house would cost and who could pay it, or the loan that runs (docs/gameplay/TENTS_AND_HOUSES.md).
 * @param {ReturnType<import('../../../composition/housingDesk.js').createHousingDesk>} desk
 * @param {string} houseId
 * @returns {Promise<boolean>} whether something was ordered
 */
export async function openHouseDeed(desk, houseId) {
  const deed = await desk.describeHouse(houseId);
  const { text, actions, schedule } = houseDeedModel(deed);
  let asked = null;
  const content = document.createElement('div');
  content.className = 'construction-site';
  const bar = document.createElement('div');
  bar.className = 'construction-site-actions';
  const buttons = actions.map(({ id, label, enabled }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'modal-btn secondary';
    button.dataset.action = id;
    button.disabled = !enabled;
    button.textContent = label;
    return button;
  });
  bar.append(...buttons);
  if (schedule.length > 0) content.append(scheduleElement(schedule));
  if (buttons.length > 0) content.append(bar);
  await confirmModal({
    title: `${buildingName(deed.house.type)}${deed.tent ? ' (tente)' : ''} : ${deed.tent && !deed.loan ? 'une vraie maison' : 'propriété'}`,
    message: text,
    content,
    confirmLabel: 'Fermer',
    cancelLabel: null,
    onOpen: ({ confirm }) => {
      for (const button of buttons) {
        button.addEventListener('click', () => {
          asked = button.dataset.action;
          confirm.click();
        });
      }
    },
  });
  if (asked === null) return false;
  await perform(desk, houseId, asked, deed);
  return true;
}

import { formatEuro } from '../../../contexts/accounting/presentation/formatMoney.js';
import { FOUNDER_POSTS, TAX_COLLECTOR_POST } from '../../../shared/population/FounderPostCatalog.js';

/**
 * What the hamlet pays its founders, as one paragraph: only those who hold a public office. Shown in the admin panel's Wages section and on the founders' house itself.
 * @param {{ stipend: number, paid: number }} status from the accounting's getAdministratorPayStatus
 * @returns {HTMLParagraphElement}
 */
export function administratorPayNotice({ stipend, paid }) {
  const notice = document.createElement('p');
  notice.className = 'commerce-customs-hint';
  const now = paid > 0
    ? `${paid} fondateur${paid > 1 ? 's' : ''} payé${paid > 1 ? 's' : ''} par le hameau : ${formatEuro(paid * stipend)} par mois.`
    : 'Aucun fondateur n’est payé par le hameau.';
  notice.textContent = `${now} Seules les fonctions publiques le sont (${FOUNDER_POSTS[TAX_COLLECTOR_POST].label.toLowerCase()}, banque centrale) ; les autres fondateurs vivent de la cueillette, puis des loyers.`;
  return notice;
}

/**
 * What the player reads of the city's credit rating: each criterion that moved it, in a few words, so he knows what to correct. Read by the panels and by the
 * dépêche of the yearly review.
 */
const CRITERIA = Object.freeze({
  debtWeight: { up: 'Dette nette faible face à la production', down: 'Dette nette lourde face à la production' },
  debtService: { up: 'Échéances légères face aux recettes', down: 'Échéances lourdes face aux recettes' },
  liquidity: { up: 'Trésorerie confortable', down: 'Moins d’un mois de dépenses en caisse' },
  holders: { down: 'Dette surtout due à l’étranger' },
  use: { down: 'Des emprunts ont payé des dépenses courantes' },
  balance: { up: 'Recettes au-dessus des dépenses', down: 'Dépenses au-dessus des recettes' },
  overdueLoans: { down: 'Échéances de prêt impayées' },
  overdueBills: { down: 'Factures de la ville impayées' },
  default: { down: 'Un prêt arrivé à son terme n’est pas remboursé : défaut' },
});

/**
 * @param {{ criteria: Array<{ id: string, notches: number }> }} rating
 * @returns {Array<{ text: string, up: boolean }>} the criteria that moved the rating, the bad news first
 */
export function ratingReasonsOf({ criteria }) {
  return criteria
    .filter(({ notches }) => notches !== 0)
    .sort((a, b) => a.notches - b.notches)
    .map(({ id, notches }) => {
      const up = notches > 0;
      const text = CRITERIA[id]?.[up ? 'up' : 'down'];
      if (!text) throw new Error(`[rating] no wording for the criterion "${id}" (${up ? 'up' : 'down'})`);
      return { text, up };
    });
}

/** Said when nothing moved the rating. */
export const RATING_UNMOVED = 'Rien ne la déplace pour l’instant. Elle est revue chaque année sur les comptes de l’année passée, et dès qu’un paiement manque.';

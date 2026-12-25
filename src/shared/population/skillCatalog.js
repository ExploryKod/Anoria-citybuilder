/**
 * Single source of truth for every citizen skill's DISPLAY metadata
 * (label, emoji).
 *
 * Skill ids themselves are declared elsewhere — as bare strings — by
 * whichever catalog grants or requires them: socialCategoryCatalog.js's
 * tiers, CitizenStatusCatalog.js's per-status skills, buildingEconomy.js's
 * `employment.requiredSkill`. None of those files know or care how a skill
 * looks to a player; this file is the one place that says so, so it's the
 * one place to touch when a skill is added — presentation derives from it
 * instead of keeping its own parallel dictionary that can silently drift
 * out of sync (see presentation/dom/info/population/CitizenStatusPresentation.js,
 * which used to duplicate this and forgot two skills' worth of entries).
 *
 * Key insertion order doubles as preferred display order — no separate
 * order list needed. A skill missing from here still displays (see
 * `getSkillDisplay`'s fallback below), just without a curated
 * label/emoji/position until one is added.
 *
 * Data + one small pure accessor — same shape as this directory's sibling
 * CitizenStatusCatalog.js. No imports from `src/contexts/**`.
 */
export const SKILL_CATALOG = Object.freeze({
  fermier: Object.freeze({ label: 'Fermier', emoji: '🌾' }),
  'construction-simple': Object.freeze({ label: 'Bâtisseur-artisan', emoji: '🔨' }),
  btp: Object.freeze({ label: 'Bâtisseur du BTP', emoji: '👷' }),
  artisanat: Object.freeze({ label: 'Artisanat', emoji: '🏺' }),
  'artisanat-specialise': Object.freeze({ label: 'Artisanat spécialisé', emoji: '🕯️' }),
  energie: Object.freeze({ label: 'Énergie thermique', emoji: '⚡' }),
  'energie-nucleaire': Object.freeze({ label: 'Énergie nucléaire', emoji: '☢️' }),
  manutention: Object.freeze({ label: 'Manutention', emoji: '📦' }),
  telecoms: Object.freeze({ label: 'Télécommunications', emoji: '📡' }),
  'vente-alimentaire': Object.freeze({ label: 'Vente alimentaire', emoji: '🏪' }),
  negoce: Object.freeze({ label: 'Négoce', emoji: '🤝' }),
  finance: Object.freeze({ label: 'Finance', emoji: '🏦' }),
  assurance: Object.freeze({ label: 'Assurance', emoji: '🛡️' }),
  'stockage-alimentaire': Object.freeze({ label: 'Stockage alimentaire', emoji: '🥫' }),
  hydraulique: Object.freeze({ label: 'Hydraulique', emoji: '💧' }),
  'medecine-proximite': Object.freeze({ label: 'Médecine de proximité', emoji: '⚕️' }),
  'medecine-hospitaliere': Object.freeze({ label: 'Médecine hospitalière', emoji: '🏥' }),
  incendie: Object.freeze({ label: 'Lutte contre le feu', emoji: '🚒' }),
  securite: Object.freeze({ label: 'Sécurité', emoji: '🚓' }),
  instruction: Object.freeze({ label: 'Instruction', emoji: '✏️' }),
  education: Object.freeze({ label: 'Éducation', emoji: '📖' }),
  entertainment: Object.freeze({ label: 'Divertissement', emoji: '🎬' }),
  'arts-scene': Object.freeze({ label: 'Arts de la scène', emoji: '🎭' }),
  hospitality: Object.freeze({ label: 'Convivialité', emoji: '🍺' }),
  'employment-eligible': Object.freeze({ label: "Éligibilité à l'emploi", emoji: '💼' }),
  administration: Object.freeze({ label: 'Administration', emoji: '🏛️' }),
  // The founders' skills: living off the wild food, building the first houses, the owner and one collection per tax (see socialCategoryCatalog.js).
  'chasse-cueillette': Object.freeze({ label: 'Chasseur-cueilleur', emoji: '🧺' }),
  'construction-amateur': Object.freeze({ label: 'Bâtisseur-amateur', emoji: '👷' }),
  proprietaire: Object.freeze({ label: 'Propriétaire', emoji: '🔑' }),
  perception_th: Object.freeze({ label: 'Taxe d’habitation', emoji: '🧾' }),
  perception_ir: Object.freeze({ label: 'Impôt sur le revenu', emoji: '🧾' }),
  perception_tva: Object.freeze({ label: 'TVA', emoji: '🧾' }),
  perception_is: Object.freeze({ label: 'Impôt sur les sociétés', emoji: '🧾' }),
  perception_douane: Object.freeze({ label: 'Douanes', emoji: '🛃' }),
  // The central bank's two posts, filled by appointment from the administrators' house (see `employment.appointed`, buildingEconomy.js)
  'banque-centrale': Object.freeze({ label: 'Banque centrale', emoji: '💱' }),
  'elder-wisdom': Object.freeze({ label: 'Sagesse', emoji: '📜' }),
  learning: Object.freeze({ label: 'Apprentissage', emoji: '📚' }),
});

/**
 * The skills that make a workplace a company without any good to make or sell: the trades of money (the bank holds and lends it, an insurance company
 * insures with it). A building asking one of these, and declaring no resource role, is lucrative (ProducerChargePolicy.js).
 */
export const MONEY_SKILLS = Object.freeze(['finance', 'assurance']);

/**
 * @param {string} skillId
 * @returns {{ label: string, emoji: string }} The curated entry, or the "…" marker for a skill the catalog
 *   does not name — never a label made up from its id.
 */
export function getSkillDisplay(skillId) {
  return SKILL_CATALOG[skillId] ?? { label: '…', emoji: '…' };
}

/**
 * A skill's name inside a sentence or a list: without its capital, but an acronym in it (BTP, TVA) stays as it is.
 * @param {string} skillId
 * @returns {string}
 */
export function skillNameInSentence(skillId) {
  const { label } = getSkillDisplay(skillId);
  return label.split(' ').map((word) => (word === word.toUpperCase() ? word : word.toLowerCase())).join(' ');
}

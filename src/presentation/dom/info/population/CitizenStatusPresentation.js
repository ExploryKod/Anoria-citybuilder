/**
 * Presentation — French labels for house info panel (not domain logic).
 */

import { getResidentialGroupLabel } from '../../shell/ResidentialGroupLabels.js';
import { GROUP_SIGNS } from '../../shell/SignCatalog.js';

/**
 * The citizens of one social category: named after the category the catalog gives its house
 * (`Artisans` → "citoyens artisans"), so renaming it there renames it here. Its
 * emoji is the sign it has on every screen.
 * @param {string} group
 */
const citizensOf = (group) =>
  Object.freeze({
    emoji: GROUP_SIGNS[group].emoji,
    get label() {
      return `Citoyens ${getResidentialGroupLabel(group)}`;
    },
    get singular() {
      return `citoyen (${getResidentialGroupLabel(group).toLowerCase()})`;
    },
    get plural() {
      return `citoyens ${getResidentialGroupLabel(group).toLowerCase()}`;
    },
  });

/** @type {Readonly<Record<string, { label: string, emoji: string, singular: string, plural: string }>>} */
export const GROUP_CITIZEN_PRESENTATION = Object.freeze({
  artisans: citizensOf('artisans'),
  merchants: citizensOf('merchants'),
  scholars: citizensOf('scholars'),
  administrators: citizensOf('administrators'),
});

// Skill display (label/emoji + preferred order) lives in
// shared/population/skillCatalog.js — the one source of truth every skill
// id anywhere (socialCategoryCatalog.js, CitizenStatusCatalog.js,
// buildingEconomy.js's requiredSkill) is drawn from, instead of this file
// keeping its own parallel dictionary that can drift out of sync (it used
// to: two skills went missing here after being added to the catalog).
// See formatHousePopulationPresentation.js for the consumer.

export const DEFAULT_RESIDENTIAL_GROUP = 'artisans';

export const PROFILE_DISPLAY_ORDER = Object.freeze(['worker']);

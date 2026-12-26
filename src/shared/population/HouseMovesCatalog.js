/**
 * How people move into a house and out of it: by group, never one by one (docs/gameplay/PLAN_SETTLERS.plan.md). Why a group leaves is in DepartureCauseCatalog.js. The founders' house
 * is outside all of it. A figure changed here is read by the Rust server too (`housing.rs`, `immigration.rs`).
 */

/** How many come, or leave, together (fewer when the house has less room, or fewer people). */
export const HOUSE_GROUP = 6;

/** The days between the moment a group books a house (ImmigrationCatalog.js) and its arrival. */
export const ARRIVAL_DELAY_DAYS = 3;

/** The days a house that lost somebody mourns: nobody moves in (MourningPolicy.js). */
export const MOURNING_DAYS = 10;

/** The free places a house needs for a group to book it: fewer than that, nobody moves for it. */
export const ARRIVAL_MIN_ROOM = 3;

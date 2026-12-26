import { MONTHLY_REPAIR, SOLIDITY_MAX } from '../../../../../shared/solidity/SolidityCatalog.js';
import { monthlyWearOf, solidityOf, solidityStatusOf } from '../../../../../shared/solidity/SolidityPolicy.js';
import { BUILDING_KIND_FARM } from '../../../../../shared/building-identity/BuildingKind.js';

/** How the bar is said of a construction: it stands or it falls. */
const CONSTRUCTION_WORDING = Object.freeze({
  title: 'Solidité',
  helpId: 'building.solidity',
  text: Object.freeze({
    sound: 'Solide : le bâtiment est bien entretenu.',
    warning: 'Fragilisé : sans entretien, il risque de s’effondrer dans les mois qui viennent.',
    'at-risk': 'En danger : il peut s’effondrer à tout moment et tuer ceux qui s’y trouvent.',
  }),
  danger: Object.freeze({ warning: 'il risque de s’effondrer dans les mois qui viennent', 'at-risk': 'il peut s’effondrer à tout moment' }),
});

/** A farm is land that is kept: the same bar and the same rule, but it is lost to fallow, it does not fall down. */
const FARM_WORDING = Object.freeze({
  title: 'Entretien',
  helpId: 'farm.solidity',
  text: Object.freeze({
    sound: 'Bien tenue : l’exploitation est entretenue.',
    warning: 'Négligée : sans entretien, elle risque d’être perdue dans les mois qui viennent.',
    'at-risk': 'À l’abandon : elle peut être perdue à tout moment.',
  }),
  danger: Object.freeze({ warning: 'elle risque d’être perdue dans les mois qui viennent', 'at-risk': 'elle peut être perdue à tout moment' }),
});

/**
 * The solidity bar of a building (docs/gameplay/PLAN_COLLAPSE.md) for the État tab.
 * @param {{ buildingRow: object | null }} vm
 * @returns {{ percent: number, status: 'sound' | 'warning' | 'at-risk', title: string, helpId: string, text: string, danger: string | undefined, wear: number, repair: number } | null}
 *   wear, repair: what a month without upkeep takes and what a paid one gives back, as shares of the bar;
 *   null for a building with no bar (a road, the nature)
 */
export function formatSolidityModel(vm) {
  if (!vm.buildingRow) return null;
  const solidity = solidityOf(vm.buildingRow);
  if (solidity === null) return null;
  const status = solidityStatusOf(solidity);
  const wording = vm.buildingRow.kind === BUILDING_KIND_FARM ? FARM_WORDING : CONSTRUCTION_WORDING;
  return {
    percent: Math.round((solidity / SOLIDITY_MAX) * 100),
    status,
    title: wording.title,
    helpId: wording.helpId,
    text: wording.text[status],
    danger: wording.danger[status],
    wear: monthlyWearOf(vm.buildingRow.type) / SOLIDITY_MAX,
    repair: MONTHLY_REPAIR / SOLIDITY_MAX,
  };
}

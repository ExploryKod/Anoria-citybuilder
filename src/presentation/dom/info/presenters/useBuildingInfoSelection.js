/**
 * Building info presenter — équivalent Anoria de `use-order-page`.
 *
 * Vanilla DOM (pas Next.js) : pas de composant page séparé, le layout HTML
 * existe déjà dans game.html. Ce fichier fait I/O via ports injectés,
 * appelle les formats purs, puis les vues DOM.
 *
 * Tabs: each group declares thematic tabs in the registry; shared tabs
 * (services / messages) resolve via buildingInfoSharedTabs.
 */

import { getResourceRoles, getResourceStockShape } from '../../../../shared/building-catalog/resourceRoleQueries.js';
import { isEditorMode } from '../../../../shared/gameplay/gameMode.js';
import { propRecordSpec } from '../../../../shared/editor-catalog/naturePropCatalog.js';
import { houseEnterprises, houseIsOutsideHealth } from '../../../../shared/population/workforceQueries.js';
import { getSessionGameTime } from '../../../../composition/sessionRuntime.js';
import { TimeManager } from '../../../../shared/time/TimeManager.js';
import { staffFigureOf } from '../../../../shared/building-catalog/staffingFigures.js';
import { supplyTimeContextAhead } from '../../../../composition/supplyTimeLabels.js';
import { buildingsObjects } from '../../../../shared/building-catalog/index.js';
import { infoObjectOverlay } from '../../shell/nodes.js';
import { createBuildingInfoViewModel } from '../buildingInfoTypes.js';
import { resolveBuildingInfoGroup, BUILDING_INFO_GROUPS } from '../resolveBuildingInfoGroup.js';
import { resolveTerrainDisplay } from '../shared/buildingInfoTerrain.js';
import { getBuildingInfoGroupDef } from './buildingInfoGroupRegistry.js';
import { resolveBuildingInfoTabHandler } from '../buildingInfoSharedTabs.js';
import { BUILDING_INFO_TAB_AWAITED, BUILDING_INFO_TAB_IDS } from '../buildingInfoTabCatalog.js';
import { clearLoading, setLoading } from '../../shell/loadingState.js';
import { buildingName } from '../../shell/CatalogVocabulary.js';
import {
  appendStatusMessage,
  applyInfoPanelLayoutOptions,
  closeBuildingInfoOverlay,
  getBuildingInfoTabPanel,
  openBuildingInfoOverlay,
  resetBuildingInfoLayout,
  setBuildingInfoGroupAccent,
  setBuildingInfoMeta,
  setBuildingInfoTitle,
  syncBuildingInfoTabs,
} from '../layout/buildingInfoLayout.js';
import { prependSitesButton, prependWorkButton } from '../views/workButton.js';
import { crewFactsOf } from '../../../../shared/building-catalog/siteCrewQueries.js';
import { playDoorOpenSound } from '../../../audio/SoundEffects.js';

/**
 * @param {import('../buildingInfoTypes.js').BuildingInfoGroupId} groupId
 * @param {import('../buildingInfoTypes.js').BuildingInfoViewModel} vm
 * @param {{ describeHouseHealth: (params: { houseId: string, periodKey: number }) => Promise<object> }} housing
 */
async function enrichBuildingInfoViewModel(groupId, vm, housing) {
  /** @type {Record<string, unknown>} */
  const extra = {};

  // The Shelf-life tab of a stock reads what the stock has left to live.
  if ((groupId === BUILDING_INFO_GROUPS.farm || groupId === BUILDING_INFO_GROUPS.hubStorage) && vm.uniqueId) {
    // What the stock has left to live; the turn is the game's now unless the caller already knows it (the live bars are told it each turn).
    extra.loadShelfLife = async (turn) =>
      vm.supply.describeShelfLife({ buildingId: vm.uniqueId, turn: turn ?? (await vm.accounting.getTreasurySnapshot())?.turn });
  }

  // A company that cannot pay what it owes says so in its problems (the Messages tab); null for a building that is no company.
  if (vm.uniqueId && vm.accounting.hasBuildingAccount(vm.buildingType)) {
    extra.insolvency = await vm.accounting.getInsolvency(vm.uniqueId);
  }

  // What the Problems tab says of the map's alert icons: whether no natural resource is left in range, and the turn the month's alerts are read at.
  if (groupId !== BUILDING_INFO_GROUPS.nature && vm.uniqueId) {
    extra.noResource = (await vm.supply.listNoResourceBuildingIds()).includes(vm.uniqueId);
    extra.turn = (await vm.accounting.getTreasurySnapshot()).turn;
  }

  if (groupId === BUILDING_INFO_GROUPS.nature && vm.uniqueId) {
    if (!vm.stocks && vm.buildingRow?.stocks == null) {
      extra.stocks = await vm.construction.getBuildingField(vm.uniqueId, 'stocks');
    }
  }

  if (groupId === BUILDING_INFO_GROUPS.farm) {
    const budget = await vm.accounting.getTreasurySnapshot();
    if (budget?.turn !== undefined) {
      const timeInfo = TimeManager.getTimeInfo(budget.turn);
      extra.currentYear = timeInfo?.year ?? 0;
    } else {
      extra.currentYear = 0;
    }
    // Structural reason a recipe with a `cycle` cannot even ask for its input — see
    // DescribeActivitySupplyAccess.js. Empty for a plain source (no recipe), harmless to compute.
    extra.activitySupplyGaps = await vm.supply.describeActivitySupplyAccess({
      id: vm.uniqueId,
      type: vm.buildingType,
      x: vm.anchorX,
      y: vm.anchorY,
    });
    // The year ahead of the city's farms against its citizens' meals and its granaries' room: the Messages tab's complaints.
    extra.foodForecast = await vm.supply.describeFoodForecast();
  }

  if (groupId === BUILDING_INFO_GROUPS.house) {
    // Who works where, for the Savoirs tab's employers (the same reading as the Habitants tab).
    try {
      extra.residents = await vm.accounting.getHouseResidents(vm.uniqueId);
    } catch (error) {
      console.error('[BuildingInfo] getHouseResidents failed:', error);
      extra.residents = null;
    }
    // A house that runs a property company (its category's `rental` enterprise) shows what it lets and collects (the Enterprises tab).
    if (houseEnterprises(vm.buildingType).enterprises.some((enterprise) => enterprise.activity === 'rental')) {
      extra.rentalBoard = await vm.accounting.getRentalBoard(vm.uniqueId);
    }
    // The posts left vacant by the last distribution of workers (null before any): they tell why a resident is out of work (the Savoirs tab).
    extra.labourVacancies = vm.employment.getLabourMarket()?.rows.filter((row) => row.vacancies > 0) ?? null;
    // Needed to tell "served THIS period" from a stale flag — see
    // HouseTierRequirementPolicy.js's serviceCoverage descriptor and
    // HouseLevelPolicy.describeRelevantServiceCoverage, the Services tab's
    // Doctor/Fire/... chips.
    extra.servedFlags = vm.buildingRow?.servedFlags ?? null;
    // The needs served as ordinary quantities (water, energy, the retail goods) are covered when their own record says
    // so: one field per need, named by its consumer role in the catalog — see HouseTierRequirementPolicy.js.
    extra.outcomes = Object.fromEntries(
      getResourceRoles(vm.buildingType)
        .filter((entry) => entry.role === 'consumer' && entry.outcomeField)
        .map((entry) => [entry.outcomeField, vm.buildingRow?.[entry.outcomeField] ?? null]),
    );
    const budget = await vm.accounting.getTreasurySnapshot();
    extra.periodKey = budget?.turn !== undefined
      ? (TimeManager.getTimeInfo(budget.turn)?.monthNumber ?? null)
      : null;
    // The house's health environment (the histogram of the Habitants tab), read for the month the records above are read for.
    try {
      extra.houseHealth = await housing.describeHouseHealth({ houseId: vm.uniqueId, periodKey: extra.periodKey });
    } catch (error) {
      console.error('[BuildingInfo] describeHouseHealth failed:', error);
      extra.houseHealth = null;
    }
    extra.currentTurn = getSessionGameTime();
    extra.houseMoves = await housing.listHouseMoves(vm.uniqueId);
    extra.houseMeals = await vm.supply.describeHouseMeals(vm.uniqueId);
    if (houseIsOutsideHealth(vm.buildingType)) {
      extra.foundersByPost = await vm.employment.getFoundersByPost();
    }
    // Same structural check as the farm group — a house's OWN business is a recipe like any workshop's.
    extra.activitySupplyGaps = await vm.supply.describeActivitySupplyAccess({
      id: vm.uniqueId,
      type: vm.buildingType,
      x: vm.anchorX,
      y: vm.anchorY,
    });
    // A level needing a warehouse within reach of the house's business is met when no recipe lacks a hub.
    extra.activityAccess = !extra.activitySupplyGaps.some((gap) => gap.status === 'no-hub');
  }

  if (groupId === BUILDING_INFO_GROUPS.hubStorage) {
    const hubKind = vm.supplyView?.kind === 'hub' ? 'hub' : null;
    if (hubKind) {
      extra.hubKind = hubKind;
      if (hubKind === 'hub' && !Object.hasOwn(vm.stocks || {}, getResourceStockShape().totalKey)) {
        extra.hubView = null;
      } else {
        // The calendar from now, so the hub can say when it next collects.
        const budget = await vm.accounting.getTreasurySnapshot();
        const turn = budget?.turn;
        extra.hubTimeContextAhead = Number.isFinite(turn)
          ? (monthsAhead) => supplyTimeContextAhead(turn, monthsAhead)
          : null;
        extra.hubView = await vm.supply.getHubStorageInfoView(hubKind, vm.buildingRow, {
          stocks: vm.stocks,
          maxStock: vm.supplyView?.maxStock,
          timeContextAhead: extra.hubTimeContextAhead,
        });
      }
    }
  }

  if (Object.keys(extra).length === 0) return vm;
  return { ...vm, ...extra };
}

/**
 * @param {import('../buildingInfoTypes.js').BuildingInfoGroupDefinition} groupDef
 * @param {import('../buildingInfoTypes.js').BuildingInfoViewModel} vm
 */
async function renderGroupTabs(groupDef, vm) {
  const allTabs = groupDef.tabs ?? [];
  // A tab whose handler opts in with `isVisible` (e.g. Clients: only a producer has clients of its
  // own) is dropped from the tab strip itself when it says no — not shown selectable with nothing
  // behind it. Every other, unopted-in tab is unaffected: default true, exactly today's behavior.
  const tabs = allTabs.filter((tabSpec) => {
    const handler = resolveBuildingInfoTabHandler(tabSpec);
    return handler?.isVisible ? handler.isVisible(vm) : true;
  });
  syncBuildingInfoTabs(tabs);

  // The first tab opens the Travail screen (nobody works at a road or a tree).
  const workTab = vm.uniqueId ? vm.employment.getStaffingTab(vm.buildingType) : null;

  // The tabs are drawn one after the other: each says what it waits for until its turn has drawn it.
  const panels = tabs.map((tabSpec) => ({ tabSpec, panel: getBuildingInfoTabPanel(tabSpec.id) })).filter(({ panel }) => panel);
  for (const { tabSpec, panel } of panels) setLoading(panel, BUILDING_INFO_TAB_AWAITED[tabSpec.id]);

  try {
    for (const { tabSpec, panel } of panels) {
      const handler = resolveBuildingInfoTabHandler(tabSpec);
      const model = typeof handler?.format === 'function' ? handler.format(vm) : null;
      const alwaysRender = handler?.alwaysRender === true
        || tabSpec.id === BUILDING_INFO_TAB_IDS.messages;

      if (handler?.render && (model != null || alwaysRender)) await handler.render(panel, model);
      clearLoading(panel);
      if (tabSpec === tabs[0] && crewFactsOf(vm.buildingType)) prependSitesButton(panel);
      if (tabSpec === tabs[0] && workTab) prependWorkButton(panel, workTab);
    }
  } finally {
    // A tab that failed says nothing more about waiting.
    for (const { panel } of panels) clearLoading(panel);
  }
}

/**
 * @param {{ userData: object }} selectedObject
 * @param {object} ctx
 */
export async function useBuildingInfoSelection(selectedObject, ctx) {
  const {
    city, parcels, supply, scene, game, time, runScenePresentationPass,
    construction, employment, accounting, land, housing,
  } = ctx;

  // A piece of nature on the grid is not a building but a record of the hamlet, holding what the catalog says: it has its info panel too
  const { propId } = selectedObject.userData;
  // (the editor has no hamlet records to read it from)
  const holdsResource = !isEditorMode() && typeof propId === 'string' && propRecordSpec(propId) !== null;
  const shouldOpenInfo = buildingsObjects.includes(selectedObject.userData.id) || holdsResource;

  resetBuildingInfoLayout();

  if (shouldOpenInfo) {
    playDoorOpenSound();
    openBuildingInfoOverlay(infoObjectOverlay);
    const canvas = document.querySelector('canvas');
    if (canvas) canvas.classList.add('pointer-events-disabled');
    if (scene.controls) scene.controls.enabled = false;
  } else {
    closeBuildingInfoOverlay(infoObjectOverlay);
    const canvas = document.querySelector('canvas');
    if (canvas) canvas.classList.remove('pointer-events-disabled');
  }

  if (shouldOpenInfo) {
    // The panel is open at once; what it shows is read first.
    const waiting = getBuildingInfoTabPanel(BUILDING_INFO_TAB_IDS.foyer);
    if (waiting) setLoading(waiting, BUILDING_INFO_TAB_AWAITED[BUILDING_INFO_TAB_IDS.foyer]);

    const { x: selX, y: selY } = selectedObject.userData;
    const uniqueId =
      selectedObject.userData.instanceId
      ?? city.tiles?.[selX]?.[selY]?.instanceId
      ?? (await construction.findBuildingAtTile({ x: selX, y: selY }))?.instanceId
      ?? null;
    if (holdsResource && !uniqueId) {
      throw new Error(`[BuildingInfo] the piece of nature "${propId}" at (${selX}, ${selY}) has no record in the hamlet: nothing to say about what it holds`);
    }

    const buildingRow = uniqueId ? await construction.getBuildingById(uniqueId) : null;
    // The panel names the building as soon as its row is read; the group's own header replaces it once everything is.
    if (buildingRow) setBuildingInfoTitle(buildingName(buildingRow.type));
    const { anchorX, anchorY, terrainLabel } = resolveTerrainDisplay(buildingRow, selX, selY);
    const buildingPop = buildingRow?.pop ?? 0;
    const roadAccess = await parcels.getRoadAccess(uniqueId);
    const supplyView = uniqueId ? await supply.getBuildingSupplyView(uniqueId) : null;
    // The persisted building's own `type` (the catalog/economy id every
    // format reads via getBuildingDefinition/residentialGroupForType/etc.,
    // e.g. "Hospital") — NOT `selectedObject.userData.id`, which is the
    // 3D scene object's VISUAL/mesh id and can differ from the logical type
    // for any building borrowing a Kenney mesh under a different id (every
    // service building — Doctor, Hospital, School, ... — see
    // buildingAssets.js's building-id/mesh-id bridge). Falls back to the
    // scene object's id only when there's no tracked building row at all
    // (decorative/nature objects with no economic identity).
    const buildingType = buildingRow?.type ?? selectedObject.userData.id;

    // Only an understaffed workplace needs the city's employment: it tells who could staff it
    const employees = buildingRow?.employees;
    const isUnderstaffed = Boolean(buildingRow) && staffFigureOf(buildingRow, 'worker_need') > staffFigureOf(buildingRow, 'worker');
    let employmentSummary = null;
    if (isUnderstaffed) {
      try {
        employmentSummary = await employment.getCityEmploymentSummary();
      } catch (error) {
        console.warn('[BuildingInfo] Could not read the employment summary:', error);
      }
    }

    let vm = createBuildingInfoViewModel({
      buildingType,
      uniqueId,
      buildingRow,
      selectedObject,
      anchorX,
      anchorY,
      terrainLabel,
      buildingPop,
      roadAccess,
      supplyView,
      stocks: supplyView?.stocks ?? null,
      employment,
      employmentSummary,
      supply,
      accounting,
      construction,
    });

    // What the labour market pays one worker of this building a month (null for a building that pays no wage): its Personnel tab says it.
    vm = {
      ...vm,
      wagePerWorker: buildingRow ? await accounting.getWagePerWorkerOf(buildingType) : null,
      // A construction company pays each of its trades its own wage (null for any other building)
      wagesByTrade: buildingRow ? await accounting.getWagesByTrade(buildingType) : null,
      employerContributionRate: (await accounting.getSocialRates()).employerContributionRate,
      // The owner's house sells the land: its Prix tab sets what the land is sold at
      land,
      isPropertyOwner: uniqueId ? await accounting.isPropertyOwner(uniqueId) : false,
    };

    const groupId = resolveBuildingInfoGroup({ buildingRow, supplyView });
    // The number the cheat MaxPop<n> holds every house at (null without it): the house's panel shows it as its ceiling.
    if (groupId === BUILDING_INFO_GROUPS.house) {
      vm = { ...vm, populationCapOverride: await housing.getPopulationOverride() };
    }
    vm = await enrichBuildingInfoViewModel(groupId, vm, housing);

    const groupDef = getBuildingInfoGroupDef(groupId);
    const layoutHeader = groupDef.formatLayoutHeader(vm);
    const layoutOptions = groupDef.formatLayoutOptions(vm);

    applyInfoPanelLayoutOptions({
      ...layoutOptions,
      accent: layoutHeader?.accent ?? layoutOptions.accent ?? null,
    });

    if (layoutHeader?.title) setBuildingInfoTitle(layoutHeader.title);
    if (layoutHeader?.meta) setBuildingInfoMeta(layoutHeader.meta);
    setBuildingInfoGroupAccent(layoutHeader?.accent ?? null);

    await renderGroupTabs(groupDef, vm);
  }

  if (infoObjectOverlay.classList.contains('active')) {
    const canvas = document.querySelector('canvas');
    if (canvas) canvas.classList.add('pointer-events-disabled');
    game.pause();
  } else {
    const canvas = document.querySelector('canvas');
    if (canvas) canvas.classList.remove('pointer-events-disabled');
    game.play();
  }

  await runScenePresentationPass(time);
}

/** L'appel depuis game.js : un échec ne laisse pas le panneau annoncer une attente sans fin. */
export async function presentBuildingInfoSelection(selectedObject, ctx) {
  try {
    await useBuildingInfoSelection(selectedObject, ctx);
  } catch (error) {
    const foyer = getBuildingInfoTabPanel(BUILDING_INFO_TAB_IDS.foyer);
    if (foyer) {
      clearLoading(foyer);
      appendStatusMessage(foyer, `Les informations du bâtiment ne sont pas disponibles : ${error.message}`, 'error');
    }
    throw error;
  }
}

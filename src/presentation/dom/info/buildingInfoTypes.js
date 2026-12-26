/**
 * Shared types for building info panel.
 *
 * Règles minimales (pas de sur-architecture) :
 * - `useBuildingInfoSelection` : presenter (I/O ports + orchestration)
 * - `formats/*` : VM → modèle d'affichage, sans DOM
 * - `views/*` + `layout/` : DOM (cadre modal + briques)
 * - `buildingInfoGroupRegistry` : chaque ensemble déclare ses `tabs[]`
 * - `buildingInfoSharedTabs` : handlers communs (services / messages)
 */

/**
 * @typedef {import('./resolveBuildingInfoGroup.js').BuildingInfoGroupId} BuildingInfoGroupId
 */

/**
 * @typedef {'centered' | 'sidebar'} BuildingInfoPanelLayoutMode
 */

/**
 * @typedef {object} BuildingInfoLayoutOptions
 * @property {BuildingInfoPanelLayoutMode} [layout]
 * @property {string | null} [accent]
 * @property {'barn' | 'hub' | null} [hubOverlayMode]
 */

/**
 * @typedef {object} InfoKvRow
 * @property {string} label
 * @property {string|number} value
 * @property {string} [subtext]
 */

/**
 * @typedef {object} InfoBannerMessage
 * @property {string} text
 * @property {'neutral'|'success'|'warning'|'error'} [variant]
 */

/**
 * @typedef {object} InfoKvSection
 * @property {string} title
 * @property {ReadonlyArray<InfoKvRow>} rows
 * @property {ReadonlyArray<InfoBannerMessage>} [banners]
 */

/**
 * @typedef {object} InfoKvPanelModel
 * @property {ReadonlyArray<InfoKvSection>} sections
 */

/**
 * @typedef {object} BuildingInfoTabSpec
 * @property {string} id
 * @property {string} [label]
 * @property {(vm: BuildingInfoViewModel) => unknown} [format]
 * @property {(container: HTMLElement, model: unknown) => void | Promise<void>} [render]
 * @property {boolean} [alwaysRender]
 */

/**
 * @typedef {object} BuildingInfoViewModel
 * @property {string} buildingType
 * @property {string | null} uniqueId
 * @property {object | null} buildingRow
 * @property {object} selectedObject
 * @property {number} anchorX
 * @property {number} anchorY
 * @property {string} terrainLabel
 * @property {number} buildingPop
 * @property {object} roadAccess
 * @property {object | null} supplyView
 * @property {object | null} stocks
 * @property {number} houseLevel
 * @property {object | null} lastConsumption
 * @property {object} employment
 * @property {object | null} [employmentSummary] The city's employment, fetched only for an understaffed workplace: it says why the post stays empty.
 * @property {object} supply
 * @property {object} accounting
 * @property {object} construction
 * @property {number} [currentYear]
 * @property {number} [currentTurn] House group only — the day it is, for those who are about to come.
 * @property {ReadonlyArray<import('../../../contexts/housing/infrastructure/dexie/DexieHouseHistoryRepository.js').HouseMove>} [houseMoves] House group only — who came and who left, the latest first.
 * @property {object} [housingDesk] House group only — who owns its walls, its works and its loan (housingDesk.js).
 * @property {'hub' | null} [hubKind]
 * @property {object | null} [hubView]
 * @property {((monthsAhead: number) => object) | null} [hubTimeContextAhead] Calendar from now (Supply time context per month), to date the hub's next harvest
 * @property {Record<string, number> | null} [servedFlags] House group only — see HouseLevelPolicy.describeRelevantServiceCoverage.
 * @property {number | null} [periodKey] House group only — number of the current month (`monthNumberOf`), paired with servedFlags.
 * @property {Record<string, object | null>} [outcomes] House group only — the latest record of each need the house consumes, by its outcomeField (water, energy, goods).
 * @property {boolean} [activityAccess] House group only — a warehouse is within reach of the house's business.
 * @property {ReadonlyArray<{ status: string, workplaceType: string | null }> | null} [residents] House group only — who works where (accounting.getHouseResidents); null when it could not be read.
 * @property {ReadonlyArray<{ skill: string, level: number, vacancies: number }> | null} [labourVacancies] House group only — the vacant posts of the last distribution of workers; null before any.
 * @property {{ months: number, graceMonths: number, display: { icon: string, label: string }, debts: ReadonlyArray<{ label: string, amount: number }> } | null} [insolvency]
 *   A company (or a house's business): what it owes and has not paid, and for how many months in a row — see accounting.getInsolvency; null for a building that is no company.
 * @property {ReadonlyArray<{ category: string, inputCategory: string, role: string, status: 'no-hub' | 'no-supplier' }>} [activitySupplyGaps]
 *   House and farm groups only — see DescribeActivitySupplyAccess.js.
 */

/**
 * @typedef {object} BuildingInfoGroupDefinition
 * @property {(vm: BuildingInfoViewModel) => BuildingInfoLayoutOptions} formatLayoutOptions
 * @property {(vm: BuildingInfoViewModel) => { title?: string, meta?: string, accent?: string | null } | null} formatLayoutHeader
 * @property {ReadonlyArray<BuildingInfoTabSpec>} tabs
 */

/**
 * @param {object} params
 * @returns {BuildingInfoViewModel}
 */
export function createBuildingInfoViewModel(params) {
  const {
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
    stocks,
    employment,
    employmentSummary = null,
    supply,
    accounting,
    construction,
  } = params;

  return {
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
    stocks,
    houseLevel: Number.isFinite(buildingRow?.level) && buildingRow.level >= 0 ? Math.floor(buildingRow.level) : 1,
    lastConsumption: buildingRow?.lastConsumption ?? null,
    employment,
    employmentSummary,
    supply,
    accounting,
    construction,
  };
}

/**
 * Catalog of building-info tabs (presentation).
 * Groups declare which of these tabs they expose — never show all by default.
 */

/** @typedef {keyof typeof BUILDING_INFO_TAB_IDS} BuildingInfoTabId */

export const BUILDING_INFO_TAB_IDS = Object.freeze({
  summary: 'summary',
  foyer: 'foyer',
  state: 'state',
  stocks: 'stocks',
  shelfLife: 'shelfLife',
  orders: 'orders',
  activity: 'activity',
  trade: 'trade',
  staff: 'staff',
  services: 'services',
  clients: 'clients',
  collectors: 'collectors',
  messages: 'messages',
  finance: 'finance',
  residents: 'residents',
  prices: 'prices',
  problems: 'problems',
});

/** Default labels — groups may override per tab. */
export const BUILDING_INFO_TAB_LABELS = Object.freeze({
  [BUILDING_INFO_TAB_IDS.summary]: '👁️ Résumé',
  [BUILDING_INFO_TAB_IDS.foyer]: '🏠 Bâtiment',
  [BUILDING_INFO_TAB_IDS.state]: '🧭 État',
  [BUILDING_INFO_TAB_IDS.stocks]: '📦 Stocks',
  [BUILDING_INFO_TAB_IDS.shelfLife]: '⏳ Durée de vie',
  [BUILDING_INFO_TAB_IDS.orders]: '📋 Ordres',
  [BUILDING_INFO_TAB_IDS.activity]: '🛠️ Entreprises',
  [BUILDING_INFO_TAB_IDS.trade]: '💰 Ventes',
  [BUILDING_INFO_TAB_IDS.staff]: '👷 Personnel',
  [BUILDING_INFO_TAB_IDS.services]: '🔧 Services',
  [BUILDING_INFO_TAB_IDS.clients]: '🤝 Clients',
  [BUILDING_INFO_TAB_IDS.collectors]: '⛏️ Collecteurs',
  [BUILDING_INFO_TAB_IDS.messages]: '💬 Messages',
  [BUILDING_INFO_TAB_IDS.finance]: '💰 Finances',
  [BUILDING_INFO_TAB_IDS.residents]: '👥 Habitants',
  [BUILDING_INFO_TAB_IDS.prices]: '🏷️ Prix',
  [BUILDING_INFO_TAB_IDS.problems]: '⚠️ Problèmes',
});

/** What each tab waits for, said while its data is not there ("Chargement …"). */
export const BUILDING_INFO_TAB_AWAITED = Object.freeze({
  [BUILDING_INFO_TAB_IDS.summary]: 'du résumé',
  [BUILDING_INFO_TAB_IDS.foyer]: 'des informations du bâtiment',
  [BUILDING_INFO_TAB_IDS.state]: 'de l’état du bâtiment',
  [BUILDING_INFO_TAB_IDS.stocks]: 'des stocks',
  [BUILDING_INFO_TAB_IDS.shelfLife]: 'des durées de vie',
  [BUILDING_INFO_TAB_IDS.orders]: 'des ordres',
  [BUILDING_INFO_TAB_IDS.activity]: 'des entreprises',
  [BUILDING_INFO_TAB_IDS.trade]: 'des ventes',
  [BUILDING_INFO_TAB_IDS.staff]: 'du personnel',
  [BUILDING_INFO_TAB_IDS.services]: 'des services',
  [BUILDING_INFO_TAB_IDS.clients]: 'des clients',
  [BUILDING_INFO_TAB_IDS.collectors]: 'des collecteurs',
  [BUILDING_INFO_TAB_IDS.messages]: 'des messages',
  [BUILDING_INFO_TAB_IDS.finance]: 'des finances',
  [BUILDING_INFO_TAB_IDS.residents]: 'des habitants',
  [BUILDING_INFO_TAB_IDS.prices]: 'des prix',
  [BUILDING_INFO_TAB_IDS.problems]: 'des problèmes',
});

/** All known tab ids (stable order for DOM sync). */
export const BUILDING_INFO_TAB_ORDER = Object.freeze([
  BUILDING_INFO_TAB_IDS.summary,
  BUILDING_INFO_TAB_IDS.foyer,
  BUILDING_INFO_TAB_IDS.state,
  BUILDING_INFO_TAB_IDS.stocks,
  BUILDING_INFO_TAB_IDS.shelfLife,
  BUILDING_INFO_TAB_IDS.orders,
  BUILDING_INFO_TAB_IDS.activity,
  BUILDING_INFO_TAB_IDS.trade,
  BUILDING_INFO_TAB_IDS.staff,
  BUILDING_INFO_TAB_IDS.services,
  BUILDING_INFO_TAB_IDS.clients,
  BUILDING_INFO_TAB_IDS.collectors,
  BUILDING_INFO_TAB_IDS.messages,
  BUILDING_INFO_TAB_IDS.finance,
  BUILDING_INFO_TAB_IDS.residents,
  BUILDING_INFO_TAB_IDS.prices,
  BUILDING_INFO_TAB_IDS.problems,
]);

/**
 * @param {string} tabId
 * @param {string} [overrideLabel]
 * @returns {string}
 */
export function resolveBuildingInfoTabLabel(tabId, overrideLabel) {
  if (overrideLabel) return overrideLabel;
  return BUILDING_INFO_TAB_LABELS[tabId] ?? tabId;
}

/**
 * Port — the construction sites of the active hamlet.
 * @typedef {object} ConstructionSiteRepository
 * @property {() => Promise<import('../../domain/policies/SiteWorkPolicy.js').ConstructionSite[]>} list
 * @property {(id: string) => Promise<import('../../domain/policies/SiteWorkPolicy.js').ConstructionSite | undefined>} findById
 * @property {(site: import('../../domain/policies/SiteWorkPolicy.js').ConstructionSite) => Promise<void>} save
 * @property {(id: string, fields: Partial<import('../../domain/policies/SiteWorkPolicy.js').ConstructionSite>) => Promise<boolean>} update false when the site is gone
 * @property {(id: string) => Promise<void>} remove
 */
export {};

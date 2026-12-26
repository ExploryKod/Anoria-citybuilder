/**
 * Port: persistence for employment-relevant building fields.
 */
export class EmploymentBuildingRepository {
  /** Houses that can supply labor (caller filters road access in use case). */
  async listLaborSources() {
    throw new Error('EmploymentBuildingRepository: port not implemented');
  }

  /** Buildings that can employ workers (caller filters road / need). */
  async listWorkplaces() {
    throw new Error('EmploymentBuildingRepository: port not implemented');
  }

  /** Reset all workplace `worker` counts to 0 (preserve workerNeed / sector). */
  async resetWorkplaceWorkers() {
    throw new Error('EmploymentBuildingRepository: port not implemented');
  }

  /**
   * Persist assigned worker count for a workplace.
   * @param {string} buildingId
   * @param {number} workerCount
   */
  async saveWorkers(_buildingId, _workerCount) {
    throw new Error('EmploymentBuildingRepository: port not implemented');
  }

  /**
   * The houses a workplace's workers come from: `{ houseId: workers }`.
   * @param {string} buildingId
   * @param {Record<string, number>} sources
   * @param {Record<string, number>} absentSources of those workers, how many are sick and do not work, by house
   */
  async saveWorkerSources(_buildingId, _sources, _absentSources) {
    throw new Error('EmploymentBuildingRepository: port not implemented');
  }

  /**
   * The staff of a construction company, crew by crew (DepotStaffingPolicy.js).
   * @param {string} buildingId
   * @param {{ crews: ReadonlyArray<object>, crewFloor: Record<string, number>, crewLevel: number, workerNeed: number }} staff
   */
  async saveCrews(_buildingId, _staff) {
    throw new Error('EmploymentBuildingRepository: port not implemented');
  }

  /** The posts a workplace has open today (its seasonal ones, those the population asks for). @param {string} buildingId @param {number} posts */
  async saveOpenPosts(_buildingId, _posts) {
    throw new Error('EmploymentBuildingRepository: port not implemented');
  }

  /** How many of a house's people do each free activity (FreeActivityCatalog.js). @param {string} houseId @param {Record<string, number>} freeTime */
  async saveFreeTime(_houseId, _freeTime) {
    throw new Error('EmploymentBuildingRepository: port not implemented');
  }

  /** All buildings as employment snapshots (single IndexedDB read). */
  async listAllSnapshots() {
    throw new Error('EmploymentBuildingRepository: port not implemented');
  }
}

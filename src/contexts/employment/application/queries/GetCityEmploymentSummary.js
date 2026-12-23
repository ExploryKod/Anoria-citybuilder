import { computeCityEmploymentSummary, openPostsInHamlet } from '../../domain/computeCityEmploymentSummary.js';

/**
 * Query: single read model for employment presentation (status bar, work-section, icons).
 */
export class GetCityEmploymentSummary {
  /**
   * @param {import('../ports/EmploymentBuildingRepository.js').EmploymentBuildingRepository} employmentBuildingRepository
   * @param {() => ReadonlyArray<import('../../domain/policies/StaffingPlanPolicy.js').StaffingRule>} readPlan the active hamlet's staffing plan
   */
  constructor(employmentBuildingRepository, readPlan) {
    this.employmentBuildingRepository = employmentBuildingRepository;
    this.readPlan = readPlan;
  }

  /**
   * @returns {Promise<ReturnType<typeof computeCityEmploymentSummary>>}
   */
  async execute() {
    const buildings = await this.employmentBuildingRepository.listAllSnapshots();
    return computeCityEmploymentSummary(buildings, openPostsInHamlet(buildings, this.readPlan()));
  }
}

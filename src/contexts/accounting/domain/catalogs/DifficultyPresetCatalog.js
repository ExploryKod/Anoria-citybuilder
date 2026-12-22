/**
 * The settings a new game starts with, for each difficulty (see shared/gameplay/difficulty.js). `medium` is the catalogs' own defaults; `easy` is tuned so the
 * city's budget holds; `hard` and `extreme` are badly set on purpose, for the player to put right. First values, to tune with play-throughs.
 */

import {
  DEFAULT_CUSTOMS_DUTY,
  DEFAULT_CUSTOMS_DUTY_BY_GOOD,
  DEFAULT_FEDERAL_MONETARY_POLICY,
  DEFAULT_HAMLET_FISCAL_RATES,
  DEFAULT_MINIMUM_WAGE_MODE,
  DEFAULT_RENT_CONTROL_ENABLED,
  DEFAULT_SERVICE_SUBSIDY_PERCENT,
  DEFAULT_VAT_RATE_PERCENT,
} from './FiscalRateCatalog.js';
import { DEFAULT_COMPANY_AID } from './CompanyAidCatalog.js';
import { DEFAULT_SICKNESS_COVER } from '../../../../shared/accounting-catalog/SicknessCoverCatalog.js';
import { assertDifficulty } from '../../../../shared/gameplay/difficulty.js';

const MEDIUM = {
  /** The city's treasury on the first day, whole euros: the founder's dotation (1021). */
  startingFunds: 4500,
  rates: DEFAULT_HAMLET_FISCAL_RATES,
  minimumWageMode: DEFAULT_MINIMUM_WAGE_MODE,
  sicknessCover: DEFAULT_SICKNESS_COVER,
  insuranceMandatory: false,
  rentControlEnabled: DEFAULT_RENT_CONTROL_ENABLED,
  serviceSubsidyPercent: DEFAULT_SERVICE_SUBSIDY_PERCENT,
  essentialVatPercent: DEFAULT_VAT_RATE_PERCENT,
  companyAid: DEFAULT_COMPANY_AID,
  monetaryPolicy: DEFAULT_FEDERAL_MONETARY_POLICY,
  customs: { general: DEFAULT_CUSTOMS_DUTY, byGood: DEFAULT_CUSTOMS_DUTY_BY_GOOD },
};

/** A preset is the medium one with what the level changes. */
const preset = ({ rates = {}, ...changes }) => Object.freeze({ ...MEDIUM, ...changes, rates: Object.freeze({ ...MEDIUM.rates, ...rates }) });

const PRESETS = Object.freeze({
  easy: preset({
    startingFunds: 6000,
    rates: { citizenTaxPerCapita: 40, salaryTaxThreshold1: 8, unemploymentBenefitRate: 0.6, houseMaintenanceSubsidyRate: 0.5 },
  }),
  medium: preset({}),
  hard: preset({
    startingFunds: 3000,
    rates: {
      citizenTaxPerCapita: 15, salaryTaxThreshold1: 30, salaryTaxThreshold2: 120, unemploymentBenefitRate: 0.9,
      administratorStipend: 14, corporateTaxRate: 0.1,
    },
    serviceSubsidyPercent: 50,
    companyAid: Object.freeze({ ...DEFAULT_COMPANY_AID, workingCapitalShare: 0.6 }),
    monetaryPolicy: Object.freeze({ policyRate: 0.2, reserveRatio: 0.3 }),
    customs: { general: { import: 0.25, export: 0.1 }, byGood: DEFAULT_CUSTOMS_DUTY_BY_GOOD },
  }),
  extreme: preset({
    startingFunds: 2000,
    rates: {
      citizenTaxPerCapita: 5, salaryTaxThreshold1: 80, salaryTaxRate1: 0.05, salaryTaxThreshold2: 300, salaryTaxRate2: 0.1,
      unemploymentBenefitRate: 1, administratorStipend: 25, corporateTaxRate: 0, employerContributionRate: 0.05,
      employeeContributionRate: 0.02, minimumWage: 10, minimumWageBasketRatio: 2.5, rentCapPerHouse: 1,
    },
    minimumWageMode: 'indexed',
    sicknessCover: 'secu',
    rentControlEnabled: true,
    serviceSubsidyPercent: 100,
    essentialVatPercent: 30,
    companyAid: Object.freeze({ ...DEFAULT_COMPANY_AID, workingCapitalShare: 1 }),
    monetaryPolicy: Object.freeze({ policyRate: 0.35, reserveRatio: 0.5 }),
    customs: { general: { import: 0.5, export: 0.3 }, byGood: {} },
  }),
});

/** @param {string} level */
export function difficultyPresetOf(level) {
  return PRESETS[assertDifficulty(level)];
}

//! Parity of the producers' month (`tests/parity/producer.test.js`): the same town must write the same journal, line by line, and leave the same
//! unpaid, neglected and cut off. The scenario and the catalogs are generated
//! (`PRODUCER_OUT=$PWD/tests/parity/reference/producer.json pnpm test tests/parity/producer`, `pnpm catalog:export`).

mod common;

use std::collections::{BTreeMap, VecDeque};

use anoria_core::debts::Payables;
use anoria_core::journal::{Journal, Line};
use anoria_core::ledger::{Chart, Date, LedgerError, Request, record};
use anoria_core::money::to_centimes;
use anoria_core::mortgages::HouseOwner;
use anoria_core::pay::Bands;
use anoria_core::producer::*;
use common::*;
use serde_json::Value;

fn number(value: &Value) -> f64 {
    value.as_f64().unwrap_or_else(|| panic!("not a number: {value}"))
}

fn owned(value: &Value, field: &str) -> String {
    text(value, field).to_owned()
}

fn flag(value: &Value, field: &str) -> bool {
    value[field].as_bool().unwrap_or_else(|| panic!("`{field}` is no flag in {value}"))
}

fn date(value: &Value) -> Date {
    Date { turn: count(&value["turn"]), year: count(&value["year"]), month_index: count(&value["monthIndex"]) as u8 }
}

fn sources(value: &Value) -> Vec<(String, u32)> {
    list(value).iter().map(|pair| (pair[0].as_str().expect("a house").to_owned(), count(&pair[1]))).collect()
}

fn enterprise(value: &Value) -> Enterprise {
    let words = |words: &Value| words.as_object().map(|_| Words { paid: owned(words, "paid"), received: owned(words, "received") });
    Enterprise {
        id: owned(value, "id"),
        label: owned(value, "label"),
        sells: flag(value, "sells"),
        workers_share: number(&value["workersShare"]),
        associates_share: number(&value["associatesShare"]),
        taxed: flag(value, "taxed"),
        participation: words(&value["participation"]),
        dividend: words(&value["dividend"]).expect("a dividend"),
    }
}

fn building(value: &Value) -> Building {
    Building {
        id: owned(value, "id"),
        name: owned(value, "name"),
        nature: match text(value, "nature") {
            "house" => Nature::House,
            "company" => Nature::Company,
            "road" => Nature::Road,
            _ => Nature::Other,
        },
        maintenance: centimes(&value["maintenance"]),
        wage: value["wage"].as_f64(),
        assigned: sources(&value["assigned"]),
        absent: sources(&value["absent"]),
        sick_absent: sources(&value["sickAbsent"]),
        crews: list(&value["crews"])
            .iter()
            .map(|crew| PaidCrew { wage: number(&crew["wage"]), assigned: sources(&crew["assigned"]), absent: sources(&crew["absent"]) })
            .collect(),
        premium_rate: value["premiumRate"].as_f64(),
        enterprises: list(&value["enterprises"]).iter().map(enterprise).collect(),
    }
}

fn month_of(value: &Value) -> Month {
    let table = |field: &str| -> BTreeMap<String, f64> {
        object(&value[field]).iter().map(|(key, figure)| (key.clone(), number(figure))).collect()
    };
    let amounts = |field: &str, id: &str| -> Vec<(String, i64)> {
        list(&value[field]).iter().map(|sale| (owned(sale, id), centimes(&sale["amountHT"]))).collect()
    };
    let bands = &value["bands"];
    let pay = &value["publicPay"];
    Month {
        written: date(&value["written"]),
        delivered: date(&value["delivered"]),
        label: format!("{} {}", text(&value["delivered"], "month"), count(&value["delivered"]["year"])),
        buildings: list(&value["buildings"]).iter().map(building).collect(),
        households: list(&value["households"])
            .iter()
            .map(|house| Household {
                id: owned(house, "id"),
                pop: count(&house["pop"]),
                invalid: count(&house["invalid"]),
                salaried: count(&house["salaried"]),
            })
            .collect(),
        owner: value["owner"].as_object().map(|_| Owner {
            id: owned(&value["owner"], "id"),
            business_account: owned(&value["owner"], "businessAccount"),
            rent_margin: number(&value["owner"]["rentMargin"]),
            // The rents are not this scenario's.
            rent_yield: 0.0,
        }),
        pairs: list(&value["pairs"])
            .iter()
            .map(|pair| GoodsPair {
                seller: owned(pair, "sellerId"),
                buyer: optional_text(pair, "buyerId").map(str::to_owned),
                good: owned(pair, "good"),
                label: owned(pair, "label"),
                amount: centimes(&pair["amountHT"]),
            })
            .collect(),
        services: list(&value["services"])
            .iter()
            .map(|flow| ServiceFlow {
                building: owned(flow, "buildingId"),
                house: owned(flow, "houseId"),
                service: owned(flow, "service"),
                label: owned(flow, "label"),
                units: count(&flow["units"]),
                unit_price: number(&flow["unitPrice"]),
            })
            .collect(),
        subsidies: table("subsidies"),
        vat_rates: table("vatRates"),
        house_sales: amounts("houseSales", "sellerId"),
        bank_interest: amounts("bankInterest", "buildingId"),
        spoilage: list(&value["spoilage"])
            .iter()
            .map(|loss| (owned(loss, "buildingId"), count(&loss["units"]), centimes(&loss["lostRevenue"])))
            .collect(),
        bands: Bands {
            threshold1: number(&bands["threshold1"]),
            rate1: number(&bands["rate1"]),
            threshold2: number(&bands["threshold2"]),
            rate2: number(&bands["rate2"]),
        },
        corporate_tax_rate: number(&value["corporateTaxRate"]),
        house_subsidy_rate: number(&value["houseSubsidyRate"]),
        public_pay: PublicPay {
            benefit_base: number(&pay["benefitBase"]),
            unemployment_rate: number(&pay["unemploymentBenefitRate"]),
            employer_rate: number(&pay["employerContributionRate"]),
            employee_rate: number(&pay["employeeContributionRate"]),
            stipend: number(&pay["administratorStipend"]),
            social_security_covers: text(pay, "sicknessCover") == "secu",
            insurance_mandatory: flag(pay, "insuranceMandatory"),
        },
        house_owners: object(&value["houseOwners"])
            .iter()
            .map(|(house, owner)| (house.clone(), if owner == "city" { HouseOwner::City } else { HouseOwner::Household }))
            .collect(),
    }
}

/// The bank and the statements answer what the JS was answered.
struct Recorded {
    borrowed: VecDeque<i64>,
    household_years: VecDeque<(i64, i64)>,
    company_years: VecDeque<(i64, i64)>,
}

impl Treasurer for Recorded {
    fn borrow(&mut self, _journal: &mut Journal, company: &str, _shortfall: i64) -> Result<i64, LedgerError> {
        Ok(self.borrowed.pop_front().unwrap_or_else(|| panic!("{company} borrows once too often")))
    }

    fn household_year(&mut self, _journal: &Journal, house: &str, _year: u32) -> (i64, i64) {
        self.household_years.pop_front().unwrap_or_else(|| panic!("no year left for {house}"))
    }

    fn company_year(&mut self, _journal: &Journal, building: &str, _account_kind: Option<&str>, _year: u32) -> Result<(i64, i64), LedgerError> {
        Ok(self.company_years.pop_front().unwrap_or_else(|| panic!("no year left for {building}")))
    }
}

fn expected_line(value: &Value) -> Line {
    let mut line = value.clone();
    line["hamletId"] = Value::from("h1");
    line_of(&line)
}

#[test]
#[ignore = "needs the generated scenario and the catalogs"]
fn a_month_of_producers_is_settled_as_in_js() {
    let scenario = read(&format!("{ROOT}/tests/parity/reference/producer.json"));
    let catalogs = catalogs();
    let chart = Chart::from_json(&catalogs).expect("a chart");
    let payables = Payables::from_json(&catalogs).expect("payables");
    let rates = Rates::from_json(&catalogs).expect("rates");
    let lines = list(&scenario["lines"]);
    let mut journal = Journal::default();
    let mut checked = 0;

    for value in list(&scenario["months"]) {
        let month = month_of(value);
        let turn = month.written.turn;
        for event in list(&value["events"]) {
            let request = Request {
                kind: owned(event, "type"),
                amount: centimes(&event["amount"]),
                description: owned(event, "description"),
                account_building_id: optional_text(event, "accountBuildingId").map(str::to_owned),
                account_kind: optional_text(event, "accountKind").map(str::to_owned),
                ..Request::default()
            };
            record(&mut journal, &chart, "h1", month.written, request).expect("a line");
        }
        let pairs = |field: &str, first: &str, second: &str| {
            list(&value[field]).iter().map(|year| (to_centimes(number(&year[first])), to_centimes(number(&year[second])))).collect()
        };
        let mut treasurer = Recorded {
            borrowed: list(&value["borrowed"]).iter().map(whole).collect(),
            household_years: pairs("householdYears", "incomeYearToDate", "taxWithheldYearToDate"),
            company_years: pairs("companyYears", "rcaiYearToDate", "taxPaidYearToDate"),
        };
        let settlement = settle_producer_charges(&mut journal, &chart, &payables, &rates, "h1", &month, &mut treasurer)
            .unwrap_or_else(|error| panic!("month {turn}: {error}"));

        let total = count(&value["lineCount"]) as usize;
        for (at, (line, expected)) in journal.lines()[checked..].iter().zip(&lines[checked..total]).enumerate() {
            assert_eq!(line, &expected_line(expected), "line {at} of month {turn}");
        }
        assert_eq!(journal.lines().len(), total, "lines at the end of month {turn}");
        checked = total;

        let cut_offs: Vec<(String, String)> =
            list(&value["cutOffs"]).iter().map(|cut| (owned(cut, "house"), owned(cut, "service"))).collect();
        assert_eq!(settlement.cut_offs, cut_offs, "cut-offs of month {turn}");
        let neglected: Vec<String> = list(&value["neglected"]).iter().map(|id| id.as_str().expect("an id").to_owned()).collect();
        assert_eq!(settlement.neglected, neglected, "neglected in month {turn}");
        let unpaid: BTreeMap<String, i64> = object(&value["stateUnpaid"]).iter().map(|(kind, amount)| (kind.clone(), centimes(amount))).collect();
        assert_eq!(settlement.state_unpaid, unpaid, "unpaid in month {turn}");
        assert!(treasurer.borrowed.is_empty() && treasurer.household_years.is_empty() && treasurer.company_years.is_empty(), "month {turn} asked less");
    }
    assert_eq!(checked, lines.len());
    assert!(checked > 2000, "only {checked} lines compared");
}

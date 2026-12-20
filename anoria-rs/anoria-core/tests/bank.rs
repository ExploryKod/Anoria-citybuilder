//! Parity of the bank's month (`tests/parity/bank.test.js`): credit to the companies, deposit interest, the city's aid, the households' savings and the
//! central bank must write the same journal, line by line. The scenario and the catalogs are generated
//! (`BANK_OUT=$PWD/tests/parity/reference/bank.json pnpm test tests/parity/bank`, `pnpm catalog:export`).

mod common;

use std::collections::BTreeMap;

use anoria_core::aid::{Company, nominal_share_value, settle_company_aid};
use anoria_core::bank::Banking;
use anoria_core::debts::Payables;
use anoria_core::journal::{Journal, LoanTerms};
use anoria_core::ledger::{Chart, Date, Request, record};
use anoria_core::rates::BankRules;
use anoria_core::savings::{settle_deposit_interest, settle_household_savings};
use common::*;
use serde_json::Value;

const HOUSES: [&str; 5] = ["h01", "h02", "h03", "h04", "h05"];
const COMPANIES: [&str; 5] = ["c01", "c02", "c03", "c04", "bk"];

fn number(value: &Value) -> f64 {
    value.as_f64().unwrap_or_else(|| panic!("not a number: {value}"))
}

fn date(value: &Value) -> Date {
    Date { turn: count(&value["turn"]), year: count(&value["year"]), month_index: count(&value["monthIndex"]) as u8 }
}

fn request(event: &Value) -> Request {
    let owned = |field: &str| optional_text(event, field).map(str::to_owned);
    Request {
        kind: text(event, "type").to_owned(),
        amount: centimes(&event["amount"]),
        description: text(event, "description").to_owned(),
        business_key: owned("businessKey"),
        account_building_id: owned("accountBuildingId"),
        account_kind: owned("accountKind"),
        counterparty: owned("counterpartyBuildingId"),
        loan: event["loan"].as_object().map(|_| LoanTerms {
            interest_rate: number(&event["loan"]["interestRate"]),
            interest_starts_after_months: count(&event["loan"]["interestStartsAfterMonths"]),
        }),
        shares: event["shares"].as_f64().map(|shares| (shares * 1_000_000.0).round() as i64),
        ..Request::default()
    }
}

#[test]
#[ignore = "needs the generated scenario and the catalogs"]
fn a_month_of_the_bank_is_settled_as_in_js() {
    let scenario = read(&format!("{ROOT}/tests/parity/reference/bank.json"));
    let catalogs = catalogs();
    let chart = Chart::from_json(&catalogs).expect("a chart");
    let payables = Payables::from_json(&catalogs).expect("payables");
    let rules = BankRules::from_json(&catalogs).expect("the bank's figures");
    let nominal = nominal_share_value(&catalogs).expect("a share's value");
    let names: BTreeMap<String, String> =
        HOUSES.iter().chain(&COMPANIES).map(|id| ((*id).to_owned(), format!("Bâtiment {id}"))).collect();
    let companies: Vec<Company> = COMPANIES.iter().map(|id| Company { id: (*id).to_owned(), name: names[*id].clone() }).collect();
    let households: Vec<String> = HOUSES.iter().map(|id| (*id).to_owned()).collect();
    let lines = list(&scenario["lines"]);
    let mut journal = Journal::default();
    let mut checked = 0;

    for month in list(&scenario["months"]) {
        let written = date(&month["written"]);
        let turn = written.turn;
        for event in list(&month["events"]) {
            record(&mut journal, &chart, "h1", written, request(event)).expect("a line");
        }
        let rates = &month["rates"];
        let flag = |field: &str| rates[field].as_bool().expect("a flag");
        let bank = optional_text(month, "bank");
        let banking = Banking {
            hamlet_id: "h1",
            rules,
            bank,
            refinancing_available: flag("refinancingAvailable"),
            policy_rate: number(&rates["rate"]),
            reserve_ratio: number(&rates["reserveRatio"]),
            lending_frozen: flag("frozen"),
            month_name: text(&month["written"], "month"),
        };
        let savings_rate = rules.savings_rate(banking.policy_rate);
        for lend in list(&month["lends"]) {
            let company = text(lend, "company");
            let borrowed = banking
                .lend(&mut journal, &chart, written, company, whole(&lend["shortfall"]), lend["need"].as_f64().expect("a need"))
                .unwrap_or_else(|error| panic!("month {turn}: {error}"));
            assert_eq!(borrowed, whole(&lend["borrowed"]), "what {company} borrows in month {turn}");
        }
        settle_deposit_interest(&mut journal, &chart, "h1", date(&month["delivered"]), savings_rate, &names).expect("interest");
        banking.settle_company_credit(&mut journal, &chart, written, &companies).expect("credit");
        settle_company_aid(&mut journal, &chart, "h1", written, banking.month_name, &companies, number(&rates["payoutRate"]), nominal)
            .expect("aid");
        if let Some(bank) = bank {
            settle_household_savings(&mut journal, &chart, &payables, &rules, "h1", written, banking.month_name, bank, savings_rate, &households)
                .expect("savings");
        }
        banking.settle_month(&mut journal, &chart, written).unwrap_or_else(|error| panic!("month {turn}: {error}"));

        let total = count(&month["lineCount"]) as usize;
        for (at, (line, expected)) in journal.lines()[checked..].iter().zip(&lines[checked..total]).enumerate() {
            assert_eq!(line, &line_of(expected), "line {} of month {turn}", checked + at);
        }
        assert_eq!(journal.lines().len(), total, "lines at the end of month {turn}");
        checked = total;
    }
    assert_eq!(checked, lines.len());
    assert!(checked > 2000, "only {checked} lines compared");
}

//! Parity of the lines a month books (`tests/parity/ledger.test.js`): the same requests, rents and new companies must write the same journal, line by line.
//! The scenario and the catalogs are generated (`LEDGER_OUT=$PWD/tests/parity/reference/ledger.json pnpm test tests/parity/ledger`, `pnpm catalog:export`).

mod common;

use std::collections::BTreeMap;

use anoria_core::debts::Payables;
use anoria_core::founding::{AidPolicy, Need, fund_new_companies};
use anoria_core::housing::Leaver;
use anoria_core::immigration::{Emigration, Journey, pay_explorers, settle_emigration};
use anoria_core::journal::{Journal, Line};
use anoria_core::mortgages::Books;
use anoria_core::ledger::{Chart, Date, Outcome, Request, record};
use anoria_core::price::PriceCatalog;
use anoria_core::world::{Building, World};
use anoria_core::rents::{Premises, Rentals, Settled, Tenant, settle_house_rents};
use common::*;
use serde_json::Value;

fn number(value: &Value) -> f64 {
    value.as_f64().unwrap_or_else(|| panic!("not a number: {value}"))
}

/// The line the JS wrote: an écriture's legs are there, an informative line has none.
fn expected_line(value: &Value) -> Line {
    let mut line = value.clone();
    line["hamletId"] = Value::from("h1");
    line_of(&line)
}

#[test]
#[ignore = "needs the generated scenario and the catalogs"]
fn a_month_books_what_the_js_books() {
    let scenario = read(&format!("{ROOT}/tests/parity/reference/ledger.json"));
    let catalogs = catalogs();
    let catalog = PriceCatalog::from_export(&catalogs).expect("a catalog");
    let chart = Chart::from_json(&catalogs).expect("a chart");
    let payables = Payables::from_json(&catalogs).expect("payables");
    let lines = list(&scenario["lines"]);
    let owner = &scenario["owner"];
    let mut journal = Journal::default();
    let mut checked = 0;

    for month in list(&scenario["months"]) {
        let turn = count(&month["time"]);
        let date = Date { turn, year: count(&month["written"]["year"]), month_index: count(&month["written"]["monthIndex"]) as u8 };

        journal.mortgage_fund = whole(&month["fund"]);
        for event in list(&month["events"]) {
            let request = Request {
                kind: text(event, "type").to_owned(),
                amount: centimes(&event["amount"]),
                description: text(event, "description").to_owned(),
                business_key: optional_text(event, "businessKey").map(str::to_owned),
                account_building_id: optional_text(event, "accountBuildingId").map(str::to_owned),
                account_kind: optional_text(event, "accountKind").map(str::to_owned),
                ..Request::default()
            };
            let outcome = match record(&mut journal, &chart, "h1", date, request).expect("a line") {
                Outcome::Written => "written",
                Outcome::Duplicate => "duplicate_business_key",
                Outcome::TreasuryInsufficient => "treasury_insufficient",
            };
            assert_eq!(outcome, text(event, "outcome"), "month {turn}: {event}");
        }

        let needs: Vec<Need> = list(&month["needs"])
            .iter()
            .map(|need| Need {
                building_id: text(need, "buildingId").to_owned(),
                account_kind: optional_text(need, "accountKind").map(str::to_owned),
                monthly_need: number(&need["monthlyNeed"]),
                months: number(&need["months"]),
                stock_value: number(&need["stockValue"]),
                name: text(need, "name").to_owned(),
            })
            .collect();
        let policy = &month["policy"];
        let policy = AidPolicy {
            working_capital_share: number(&policy["workingCapitalShare"]),
            loan_share: number(&policy["loanShare"]),
            shareholder_share: number(&policy["shareholderShare"]),
            loan_interest_rate: number(&policy["loanInterestRate"]),
            interest_starts_after_months: count(&policy["interestStartsAfterMonths"]),
        };
        let label = format!("{} {}", text(&month["written"], "month"), date.year);
        let waiting = fund_new_companies(&mut journal, &chart, "h1", date, &label, policy, &needs).expect("founding");
        assert_eq!(waiting, centimes(&month["waiting"]), "waiting in month {turn}");

        let settled = &month["settled"];
        let settled = Settled {
            year: count(&settled["year"]),
            month_index: count(&settled["monthIndex"]) as u8,
            label: format!("{} {}", text(settled, "month"), count(&settled["year"])),
            first_day: whole(&month["firstDay"]),
        };
        let rentals = Rentals {
            owner_id: text(owner, "ownerId").to_owned(),
            owner_name: text(owner, "ownerName").to_owned(),
            owner_account: text(owner, "ownerAccount").to_owned(),
            tenants: list(&month["tenants"])
                .iter()
                .map(|tenant| Tenant {
                    id: text(tenant, "id").to_owned(),
                    name: text(tenant, "name").to_owned(),
                    rent: centimes(&tenant["rent"]),
                    lived_in_since: tenant["livedInSince"].as_i64(),
                    premises: tenant["premises"].as_object().map(|_| Premises {
                        account_kind: text(&tenant["premises"], "accountKind").to_owned(),
                        label: text(&tenant["premises"], "label").to_owned(),
                        rent: centimes(&tenant["premises"]["rent"]),
                    }),
                })
                .collect(),
        };
        settle_house_rents(&mut journal, &chart, &payables, "h1", date, &settled, &rentals, number(&month["housingAidRate"])).expect("rents");

        // The loans the player signed, then the instalments.
        let orders = list(&month["orders"]);
        for line in &lines[count(&orders[0]) as usize..count(&orders[1]) as usize] {
            assert!(journal.record(expected_line(line)), "an order of the player");
        }
        let lived_names: BTreeMap<String, String> =
            list(&month["lived"]).iter().map(|house| (text(house, "id").to_owned(), text(house, "name").to_owned())).collect();
        Books { chart: &chart, hamlet_id: "h1", date }
            .settle_month(&mut journal, (settled.year, settled.month_index), settled.first_day, &|house| Ok(lived_names[house].clone()))
            .expect("the instalments");

        for line in list(&month["grounds"]) {
            assert!(journal.record(expected_line(line)), "a ground the company bought");
        }
        let company = (text(owner, "ownerId").to_owned(), text(owner, "ownerAccount").to_owned());
        for one in list(&month["bought"]) {
            let house = text(one, "houseId");
            Books { chart: &chart, hamlet_id: "h1", date }
                .welcome_wealthy(&mut journal, house, &lived_names[house], whole(&one["fortune"]), whole(&one["price"]), Some(&company))
                .expect("a rich household");
        }

        let journeys: Vec<Journey> =
            list(&month["journeys"]).iter().map(|one| Journey { house_id: text(one, "houseId").to_owned(), city_id: text(one, "cityId").to_owned() }).collect();
        pay_explorers(&mut journal, &catalogs, &chart, "h1", date, &journeys).expect("the journeys");
        let mut world = World::default();
        let (mut leavers, mut populations) = (Vec::new(), BTreeMap::new());
        for house in list(&month["lived"]) {
            let (id, left) = (text(house, "id").to_owned(), whole(&house["left"]));
            if left > 0 {
                leavers.push(Leaver { house_id: id.clone(), left, before: whole(&house["before"]) });
            }
            populations.insert(id.clone(), whole(&house["pop"]));
            world.buildings.insert(id, Building { kind: text(house, "type").to_owned(), ..Building::default() });
        }
        if let Some(bank) = optional_text(month, "bankId") {
            world.buildings.insert(bank.to_owned(), Building { kind: "Bank".to_owned(), ..Building::default() });
        }
        let gone = Emigration { stage: "month", leavers: &leavers, populations: &populations };
        settle_emigration(&mut journal, &catalog, &chart, "h1", date, &world, &gone).expect("the money of those who leave");

        let total = count(&month["lineCount"]) as usize;
        for (line, expected) in journal.lines()[checked..].iter().zip(&lines[checked..total]) {
            assert_eq!(line, &expected_line(expected), "a line of month {turn}");
        }
        assert_eq!(journal.lines().len(), total, "lines at the end of month {turn}");
        checked = total;
    }
    assert_eq!(checked, lines.len());
    assert!(checked > 1000, "only {checked} lines compared");
}

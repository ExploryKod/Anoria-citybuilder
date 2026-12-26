//! Parity of the State's arrears, the one-off aid, the stake sales, the liquidations and the yearly statements (`tests/parity/liquidation.test.js`):
//! on the same books, the same lines and the same figures. The scenario and the catalogs are generated
//! (`LIQUIDATION_OUT=$PWD/tests/parity/reference/liquidation.json pnpm test tests/parity/liquidation`, `pnpm catalog:export`).

use std::collections::BTreeMap;

use anoria_core::aid::{Buyer, Company, Form, SaleRefusal, SharePrices, inject_company_aid, sell_city_stake};
use anoria_core::arrears::{ArrearsCatalog, settle_state_arrears};
use anoria_core::bank::Banking;
use anoria_core::debts::Payables;
use anoria_core::journal::{Journal, LoanTerms};
use anoria_core::ledger::{Chart, Date, Request, record};
use anoria_core::liquidation::{Account, Demolition, LiquidationRules, liquidate};
use anoria_core::month_closing::{ClosingCatalog, Nature};
use anoria_core::rates::BankRules;
use anoria_core::statements::{IncomeStatement, household_year};
use serde_json::Value;

mod common;
use common::*;

fn closing_catalog(catalogs: &Value) -> ClosingCatalog {
    let share = &catalogs["socialFunds"]["UNEMPLOYMENT_CONTRIBUTION_SHARE"];
    ClosingCatalog {
        operations: object(&catalogs["pcgJournal"]["OPERATIONS_DIVERSES"])
            .iter()
            .map(|(kind, legs)| (kind.clone(), (text(legs, "debit").to_owned(), text(legs, "credit").to_owned())))
            .collect(),
        depreciation_years: object(&catalogs["depreciation"]["DEPRECIATION_YEARS"]).iter().map(|(family, years)| (family.clone(), count(years))).collect(),
        unemployment_share: (whole(&share["parts"]), whole(&share["of"])),
        health_account: text(&catalogs["socialFunds"], "HEALTH_FUND_ACCOUNT").to_owned(),
    }
}

fn millionths(value: &Value) -> i64 {
    (value.as_f64().unwrap_or_else(|| panic!("not a number: {value}")) * 1_000_000.0).round() as i64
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
            interest_rate: event["loan"]["interestRate"].as_f64().expect("a rate"),
            interest_starts_after_months: count(&event["loan"]["interestStartsAfterMonths"]),
        }),
        shares: (!event["shares"].is_null()).then(|| millionths(&event["shares"])),
        loan_id: owned("loanId"),
        legs: event["legs"].as_array().map(|legs| legs_of(legs)),
        ..Request::default()
    }
}

/// The lines written so far are the JS journal's first `op.lineCount`.
fn assert_lines(journal: &Journal, book: &Value, op: &Value, context: &str) {
    let expected = list(&book["lines"]);
    let held = whole(&op["lineCount"]) as usize;
    for (index, (line, js)) in journal.lines().iter().zip(expected).enumerate() {
        assert_eq!(line, &line_of(js), "{context}, line {index}");
    }
    assert_eq!(journal.lines().len(), held, "{context}: the number of lines");
}

#[test]
#[ignore = "needs the generated scenario and the catalogs"]
fn arrears_aid_liquidations_and_statements_are_those_of_js() {
    let scenario = read(&format!("{ROOT}/tests/parity/reference/liquidation.json"));
    let catalogs = catalogs();
    let chart = Chart::from_json(&catalogs).expect("a chart");
    let payables = Payables::from_json(&catalogs).expect("payables");
    let rules = BankRules::from_json(&catalogs).expect("the bank's figures");
    let liquidation = LiquidationRules::from_json(&catalogs).expect("the liquidation's figures");
    let arrears = ArrearsCatalog::from_json(&catalogs).expect("the arrears");
    let prices = SharePrices::from_json(&catalogs).expect("a share's prices");
    let statement = IncomeStatement::from_json(&catalogs).expect("the compte de résultat");
    let closing = closing_catalog(&catalogs);
    let names: BTreeMap<String, String> = object(&scenario["names"]).keys().map(|id| (id.clone(), text(&scenario["names"], id).to_owned())).collect();

    for (number, book) in list(&scenario["cases"]).iter().enumerate() {
        let date = Date { turn: count(&book["turn"]), year: count(&book["month"]["year"]), month_index: count(&book["month"]["monthIndex"]) as u8 };
        let month_name = text(&book["month"], "month");
        let banking = Banking {
            hamlet_id: "h1",
            rules,
            bank: optional_text(book, "bank"),
            refinancing_available: true,
            policy_rate: 0.14,
            reserve_ratio: 0.1,
            lending_frozen: false,
            month_name,
        };
        let mut journal = Journal::default();
        // The buyer's revenue is recorded just before the sale, not with the books.
        for event in list(&book["events"]).iter().filter(|event| optional_text(event, "accountBuildingId") != Some("own")) {
            record(&mut journal, &chart, "h1", date, request(event)).expect("a line");
        }

        for op in list(&book["ops"]) {
            let context = format!("case {number}, {}", text(op, "op"));
            match text(op, "op") {
                "arrears" => {
                    settle_state_arrears(&mut journal, &chart, &arrears, "h1", date, month_name, &names).unwrap_or_else(|error| panic!("{context}: {error}"));
                }
                "aid" => {
                    let id = text(op, "companyId");
                    let company = Company { id: id.to_owned(), name: names[id].clone() };
                    let form = match text(op, "form") {
                        "shareholder" => Form::Shareholder,
                        "loan" => Form::Loan { interest_rate: 0.05, starts_after_months: 3 },
                        "participation" => Form::Participation,
                        other => panic!("aid as \"{other}\""),
                    };
                    let aided = inject_company_aid(&mut journal, &chart, &prices, "h1", date, month_name, &company, centimes(&op["amount"]), form);
                    assert_eq!(aided.is_err(), op["failed"].as_bool().expect("a flag"), "{context}: {aided:?}");
                }
                "sale" => {
                    if !op["funded"].is_null() {
                        record(&mut journal, &chart, "h1", date, request(&op["funded"])).expect("the buyer's revenue");
                    }
                    let buyer = optional_text(&op["buyer"], "id").map(|id| match optional_text(&op["buyer"], "bankId") {
                        Some(bank) => Buyer::Household { id, bank },
                        None => Buyer::Owner { id, account: text(&op["buyer"], "accountKind") },
                    });
                    let refused = sell_city_stake(&mut journal, &chart, &prices, "h1", date, text(op, "companyId"), millionths(&op["shares"]), buyer)
                        .unwrap_or_else(|error| panic!("{context}: {error}"));
                    let result = match refused {
                        None => "sold",
                        Some(SaleRefusal::NotEnoughShares) => "not_enough_shares",
                        Some(SaleRefusal::NoBuyer) => "no_buyer",
                        Some(SaleRefusal::BuyerInsufficientFunds) => "buyer_insufficient_funds",
                    };
                    assert_eq!(result, text(op, "result"), "{context}");
                }
                "liquidation" => {
                    let accounts: Vec<Account> = list(&op["accounts"])
                        .iter()
                        .map(|account| Account {
                            kind: optional_text(account, "accountKind").map(str::to_owned),
                            stock: optional_text(account, "stockNature").map(|nature| {
                                let nature = if nature == "merchandise" { Nature::Merchandise } else { Nature::Production };
                                (nature, centimes(&op["stockValue"]))
                            }),
                        })
                        .collect();
                    let city_loans: Vec<(String, i64, i64)> = list(&op["cityLoans"])
                        .iter()
                        .map(|loan| (text(loan, "loanId").to_owned(), centimes(&loan["amount"]), centimes(&loan["arrearsInterest"])))
                        .collect();
                    let demolition = Demolition {
                        building: text(op, "building"),
                        accounts: &accounts,
                        names: &names,
                        owner: Some(("own", "entreprise:rental")),
                        city_loans: &city_loans,
                    };
                    let done = liquidate(&mut journal, &chart, &payables, &closing, liquidation, prices.nominal, &banking, date, &demolition);
                    assert_eq!(done.is_err(), op["failed"].as_bool().expect("a flag"), "{context}: {done:?}");
                    if let Ok(abandoned) = done {
                        let abandoned: Vec<(&str, &str, i64)> =
                            abandoned.iter().map(|debt| (debt.debtor_id.as_str(), debt.kind.as_str(), debt.amount)).collect();
                        let expected: Vec<(&str, &str, i64)> = list(&op["abandoned"])
                            .iter()
                            .map(|debt| (text(debt, "debtorId"), text(debt, "kind"), centimes(&debt["amount"])))
                            .collect();
                        assert_eq!(abandoned, expected, "{context}");
                    }
                }
                other => panic!("no operation \"{other}\""),
            }
            assert_lines(&journal, book, op, &context);
        }

        for household in list(&book["households"]) {
            let house = text(household, "houseId");
            assert_eq!(
                household_year(&journal, house, date.year),
                (centimes(&household["income"]), centimes(&household["withheld"])),
                "case {number}: the year of {house}"
            );
        }
        for company in list(&book["companies"]) {
            let building = text(company, "buildingId");
            let account = optional_text(company, "accountKind").map_or_else(|| building.to_owned(), |kind| format!("{building}/{kind}"));
            assert_eq!(
                statement.result_of(&journal, &account, date.year).expect("a statement"),
                (centimes(&company["result"]), centimes(&company["tax"])),
                "case {number}: the year of {account}"
            );
        }
    }
}

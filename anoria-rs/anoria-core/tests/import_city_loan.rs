//! A city loan's line carries its contract (amount, duration, lender), not the terms of a company's aid: it is read all the same.

use anoria_core::import::line_from_json;
use serde_json::json;

#[test]
fn a_city_loan_line_with_its_contract_is_read() {
    let line = json!({
        "type": "loan_capital", "turn": 10, "month": 3, "year": 1, "hamletId": "h1", "amount": 1000.0,
        "description": "Prêt external contracté (15 tours)", "loanId": "loan_1",
        "legs": [{ "account": "515", "debit": 100000, "credit": 0 }, { "account": "164", "debit": 0, "credit": 100000 }],
        "loan": { "amount": 1000, "duration": 15, "id": "loan_1", "interest": 63, "interestRate": 0.25, "lenderBuildingId": null, "lenderCityId": "olivea", "type": "external" },
    });
    let read = line_from_json(&line).expect("a city loan line");
    assert_eq!(read.loan, None);
    assert_eq!(read.amount, 100_000);
}

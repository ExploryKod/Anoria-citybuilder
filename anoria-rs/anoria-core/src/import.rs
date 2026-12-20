//! Reads the journal lines the JS writes (amounts in euros, legs in centimes) into the core's. Strict: what is missing is named.
//! An à-nouveaux is refused: its digest is not read yet.

use serde_json::Value;

use crate::closing::YEAR_CLOSING;
use crate::entry::{Entry, Leg, Stamp, account_key};
use crate::journal::{Body, Line, LoanTerms};

pub fn line_from_json(line: &Value) -> Result<Line, String> {
    let missing = |field: &str| format!("`{field}` is missing or wrong in the line {line}");
    let text = |field: &str| line[field].as_str().ok_or_else(|| missing(field));
    let optional = |field: &str| match &line[field] {
        Value::Null => Ok(None),
        _ => text(field).map(|value| Some(value.to_owned())),
    };
    let whole = |value: &Value, field: &str| value.as_i64().ok_or_else(|| missing(field));

    let kind = text("type")?;
    if kind == YEAR_CLOSING {
        return Err(format!("an à-nouveaux cannot be read yet: {line}"));
    }
    let hamlet = text("hamletId")?;
    let year = u32::try_from(whole(&line["year"], "year")?).map_err(|_| missing("year"))?;
    let month = u8::try_from(whole(&line["month"], "month")?).map_err(|_| missing("month"))?;
    let account = account_key(optional("accountBuildingId")?.as_deref(), optional("accountKind")?.as_deref()).map_err(|error| format!("{error:?}: {line}"))?;
    let body = match line["legs"].as_array() {
        Some(legs) => {
            let legs = legs
                .iter()
                .map(|leg| {
                    Ok(Leg {
                        account: leg["account"].as_str().ok_or_else(|| missing("legs.account"))?.to_owned(),
                        debit: whole(&leg["debit"], "legs.debit")?,
                        credit: whole(&leg["credit"], "legs.credit")?,
                    })
                })
                .collect::<Result<Vec<_>, String>>()?;
            Body::Posted(Entry::new(kind, hamlet, account, year, Stamp::Month(month), legs).map_err(|error| format!("{error:?}: {line}"))?)
        }
        None if kind.starts_with("info_") => Body::Informative { hamlet_id: hamlet.to_owned(), account_key: account, year },
        None => return Err(missing("legs")),
    };
    let loan = match &line["loan"] {
        Value::Null => None,
        loan => Some(LoanTerms {
            interest_rate: loan["interestRate"].as_f64().ok_or_else(|| missing("loan.interestRate"))?,
            interest_starts_after_months: u32::try_from(whole(&loan["interestStartsAfterMonths"], "loan.interestStartsAfterMonths")?)
                .map_err(|_| missing("loan.interestStartsAfterMonths"))?,
        }),
    };
    Ok(Line {
        kind: kind.to_owned(),
        turn: u32::try_from(whole(&line["turn"], "turn")?).map_err(|_| missing("turn"))?,
        month: Some(month),
        amount: (line["amount"].as_f64().ok_or_else(|| missing("amount"))? * 100.0).round() as i64,
        description: optional("description")?.unwrap_or_default(),
        building_instance_id: optional("buildingInstanceId")?,
        business_key: optional("businessKey")?,
        counterparty: optional("counterpartyBuildingId")?,
        transaction_id: optional("transactionId")?,
        resource: optional("resource")?,
        shares: line["shares"].as_f64().map(|shares| (shares * 1_000_000.0).round() as i64),
        loan_id: optional("loanId")?,
        loan,
        body,
    })
}

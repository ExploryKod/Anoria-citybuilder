//! Reads the journal lines the JS writes (amounts in euros, legs in centimes) into the core's. Strict: what is missing is named.
//! An à-nouveaux comes with the digest of the year it closed.

use serde_json::Value;

use crate::closing::{Construction, Digest, YEAR_CLOSING};
use crate::entry::{CashFlow, Entry, Leg, Stamp, account_key};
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
    let hamlet = text("hamletId")?;
    let year = u32::try_from(whole(&line["year"], "year")?).map_err(|_| missing("year"))?;
    // An à-nouveaux stands at the opening of its year, in no month.
    let closed = kind == YEAR_CLOSING;
    let month = match closed {
        true => None,
        false => Some(u8::try_from(whole(&line["month"], "month")?).map_err(|_| missing("month"))?),
    };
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
            let failed = |error: crate::entry::EntryError| format!("{error:?}: {line}");
            match month {
                Some(month) => Body::Posted(Entry::new(kind, hamlet, account, year, Stamp::Month(month), legs).map_err(failed)?),
                None => {
                    let digest = &line["closing"];
                    let flows = digest["cashFlows"].as_object().ok_or_else(|| missing("closing.cashFlows"))?;
                    let cash_flows = flows
                        .iter()
                        .map(|(account, flow)| {
                            Ok((account.clone(), CashFlow { r#in: whole(&flow["in"], "closing.cashFlows.in")?, out: whole(&flow["out"], "closing.cashFlows.out")? }))
                        })
                        .collect::<Result<Vec<_>, String>>()?;
                    let entry = Entry::new(kind, hamlet, account, year, Stamp::Opening { cash_flows }, legs).map_err(failed)?;
                    Body::Closed(entry, Box::new(digest_from_json(digest).ok_or_else(|| missing("closing"))?))
                }
            }
        }
        None if kind.starts_with("info_") => Body::Informative { hamlet_id: hamlet.to_owned(), account_key: account, year },
        None => return Err(missing("legs")),
    };
    // The terms an aid loan carries are the company's (`aid.rs`); a city loan's contract on its line (amount, duration, lender) is another shape, read from the legs.
    let loan = match &line["loan"] {
        Value::Null => None,
        // The contract of a household's loan: its duration is in its instalment.
        loan if kind == "info_mortgage_signed" => Some(LoanTerms { interest_rate: loan["interestRate"].as_f64().ok_or_else(|| missing("loan.interestRate"))?, interest_starts_after_months: 0 }),
        _ if !kind.starts_with("aid_loan") => None,
        loan => Some(LoanTerms {
            interest_rate: loan["interestRate"].as_f64().ok_or_else(|| missing("loan.interestRate"))?,
            interest_starts_after_months: u32::try_from(whole(&loan["interestStartsAfterMonths"], "loan.interestStartsAfterMonths")?)
                .map_err(|_| missing("loan.interestStartsAfterMonths"))?,
        }),
    };
    Ok(Line {
        kind: kind.to_owned(),
        turn: u32::try_from(whole(&line["turn"], "turn")?).map_err(|_| missing("turn"))?,
        month,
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

/// What a purged year keeps beside its écriture (`YearClosingPolicy.js`): euros there, centimes here.
fn digest_from_json(digest: &Value) -> Option<Digest> {
    let money = |value: &Value| value.as_f64().map(|euros| (euros * 100.0).round() as i64);
    let by_name = |name: &str| digest[name].as_object()?.iter().map(|(key, value)| Some((key.clone(), money(value)?))).collect::<Option<_>>();
    let constructions = digest["constructions"]
        .as_object()?
        .iter()
        .map(|(id, built)| {
            let built_key = u32::try_from(built["builtKey"].as_u64()?).ok()?;
            let building_type = built["type"].as_str().map(str::to_owned);
            Some((id.clone(), Construction { cost: money(&built["cost"])?, built_key, building_type }))
        })
        .collect::<Option<_>>()?;
    Some(Digest {
        net: money(&digest["net"])?,
        month_count: usize::try_from(digest["monthCount"].as_u64()?).ok()?,
        line_count: usize::try_from(digest["lineCount"].as_u64()?).ok()?,
        by_type: by_name("byType")?,
        result: money(&digest["result"])?,
        assets: by_name("assets")?,
        constructions,
    })
}

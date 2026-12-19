use anoria_core::entry::{CashFlow, Entry, EntryError, Leg, Stamp};
use anoria_core::fold::LegsFold;

fn leg(account: &str, debit: i64, credit: i64) -> Leg {
    Leg { account: account.to_owned(), debit, credit }
}

fn entry(month: u8, legs: Vec<Leg>) -> Result<Entry, EntryError> {
    Entry::new("test", "hamlet", None, 2, Stamp::Month(month), legs)
}

#[test]
fn an_ecriture_that_does_not_balance_is_refused() {
    let refused = entry(1, vec![leg("512", 581, 0), leg("707", 0, 580)]);
    assert_eq!(refused, Err(EntryError::Unbalanced { kind: "test".to_owned(), debit: 581, credit: 580 }));
    assert!(matches!(entry(1, vec![leg("512", 5, 5), leg("707", 0, 0)]), Err(EntryError::OneSideOnly { .. })));
}

#[test]
fn the_fold_gives_the_balance_and_the_cash_flows() {
    let mut fold = LegsFold::default();
    fold.add(&entry(1, vec![leg("515", 1410, 0), leg("707", 0, 1410)]).unwrap());
    fold.add(&entry(2, vec![leg("607", 400, 0), leg("515", 0, 400)]).unwrap());

    assert_eq!(fold.balance_of("515", None, None, None), 1010);
    assert_eq!(fold.balance_of("515", None, Some("hamlet"), Some((2, 1))), 1410);
    let flows = fold.cash_flows_of(None, None, 2);
    assert_eq!(flows.get("707"), Some(&CashFlow { r#in: 1410, out: 0 }));
    assert_eq!(flows.get("607"), Some(&CashFlow { r#in: 0, out: 400 }));
}

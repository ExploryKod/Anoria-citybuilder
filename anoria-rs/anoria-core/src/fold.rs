//! The journal folded into the totals of each compte, in memory, never stored (`LegsFold.js`): for each account of a
//! hamlet, each fiscal year and month, what was debited and credited and what moved the cash. Ordered maps only: the
//! same journal always reads in the same order.

use std::collections::BTreeMap;

use crate::entry::{CashFlow, Entry, Stamp};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Total {
    pub debit: i64,
    pub credit: i64,
}

#[derive(Debug, Default)]
struct MonthFold {
    totals: BTreeMap<String, Total>,
    flows: BTreeMap<String, CashFlow>,
}

/// Year, then month (0 for the à-nouveaux).
type Period = (u32, u8);

/// Which months of the books are read. Months are 1 to 12; the à-nouveaux of a closed year are month 0.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Span {
    All,
    Year(u32),
    /// That fiscal year and every earlier one.
    Until(u32),
    /// One month of a year.
    Month(u32, u8),
}

impl Span {
    fn holds(self, (year, month): Period) -> bool {
        match self {
            Self::All => true,
            Self::Year(of) => year == of,
            Self::Until(limit) => year <= limit,
            Self::Month(of, one) => year == of && month == one,
        }
    }
}

#[derive(Debug, Default)]
pub struct LegsFold {
    scopes: BTreeMap<(Option<String>, String), BTreeMap<Period, MonthFold>>,
}

impl LegsFold {
    pub fn is_empty(&self) -> bool {
        self.scopes.is_empty()
    }

    pub fn add(&mut self, entry: &Entry) {
        let month = match entry.stamp() {
            Stamp::Month(month) => *month,
            Stamp::Opening { .. } => 0,
        };
        let key = (entry.account_key().map(str::to_owned), entry.hamlet_id().to_owned());
        let fold = self.scopes.entry(key).or_default().entry((entry.year(), month)).or_default();
        for leg in entry.legs() {
            let total = fold.totals.entry(leg.account.clone()).or_default();
            total.debit += leg.debit;
            total.credit += leg.credit;
        }
        let flows: Vec<(&str, CashFlow)> = match entry.stamp() {
            Stamp::Month(_) => entry.cash_flows(),
            Stamp::Opening { cash_flows } => cash_flows.iter().map(|(account, flow)| (account.as_str(), *flow)).collect(),
        };
        for (account, flow) in flows {
            let kept = fold.flows.entry(account.to_owned()).or_default();
            kept.r#in += flow.r#in;
            kept.out += flow.out;
        }
    }

    /// The months of one account (`None`: the city's), over one hamlet or all of them.
    fn months<'s, 'f>(
        &'s self,
        account_key: Option<&'f str>,
        hamlet_id: Option<&'f str>,
    ) -> impl Iterator<Item = (&'s Period, &'s MonthFold)> + use<'s, 'f> {
        self.scopes
            .iter()
            .filter(move |((account, hamlet), _)| account.as_deref() == account_key && hamlet_id.is_none_or(|id| id == hamlet))
            .flat_map(|(_, months)| months)
    }

    /// The totals of every compte of one account, up to the end of `until` (year and month), or over everything.
    pub fn totals_of<'s>(&'s self, account_key: Option<&str>, hamlet_id: Option<&str>, until: Option<(u32, u8)>) -> BTreeMap<&'s str, Total> {
        let mut sum: BTreeMap<&str, Total> = BTreeMap::new();
        for (period, fold) in self.months(account_key, hamlet_id) {
            if until.is_some_and(|limit| *period > limit) {
                continue;
            }
            for (account, total) in &fold.totals {
                let running = sum.entry(account.as_str()).or_default();
                running.debit += total.debit;
                running.credit += total.credit;
            }
        }
        sum
    }

    /// The balance of a compte in centimes, debit minus credit.
    pub fn balance_of(&self, account: &str, account_key: Option<&str>, hamlet_id: Option<&str>, until: Option<(u32, u8)>) -> i64 {
        self.totals_of(account_key, hamlet_id, until).get(account).map_or(0, |total| total.debit - total.credit)
    }

    /// The totals of every compte of every account of one hamlet over a span, by account key (`None`: the city's), then by compte.
    pub fn totals_by_account<'s>(&'s self, hamlet_id: &str, span: Span) -> BTreeMap<Option<&'s str>, BTreeMap<&'s str, Total>> {
        let mut by_account: BTreeMap<Option<&str>, BTreeMap<&str, Total>> = BTreeMap::new();
        for ((account, _), months) in self.scopes.iter().filter(|((_, hamlet), _)| hamlet == hamlet_id) {
            let sum = by_account.entry(account.as_deref()).or_default();
            for (period, fold) in months {
                if !span.holds(*period) {
                    continue;
                }
                for (compte, total) in &fold.totals {
                    let running = sum.entry(compte.as_str()).or_default();
                    running.debit += total.debit;
                    running.credit += total.credit;
                }
            }
        }
        by_account
    }

    /// What moved the cash of one account over a span, by the account the money came from or went to.
    pub fn cash_flows_of<'s>(&'s self, account_key: Option<&str>, hamlet_id: Option<&str>, span: Span) -> BTreeMap<&'s str, CashFlow> {
        let mut sum: BTreeMap<&str, CashFlow> = BTreeMap::new();
        for (period, fold) in self.months(account_key, hamlet_id) {
            if !span.holds(*period) {
                continue;
            }
            for (account, flow) in &fold.flows {
                let running = sum.entry(account.as_str()).or_default();
                running.r#in += flow.r#in;
                running.out += flow.out;
            }
        }
        sum
    }
}

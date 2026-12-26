//! The journal: lines added once per business key, folded as they come, and closed year by year by a purge
//! (`SessionLedgerBuffer.js`, `SessionJournalStore.js`).

use std::collections::BTreeSet;

use crate::closing::{self, Digest};
use crate::entry::Entry;
use crate::fold::LegsFold;

/// What a line carries beside its type and figures.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Body {
    /// An informative line moves nothing and has no leg.
    Informative { hamlet_id: String, account_key: Option<String>, year: u32 },
    Posted(Entry),
    /// The à-nouveaux of a closed year, and what it keeps of the year that is gone.
    Closed(Entry, Box<Digest>),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Line {
    /// The line's type in the catalog.
    pub kind: String,
    pub turn: u32,
    /// Month 1 to 12, `None` for a year's closing.
    pub month: Option<u8>,
    /// In centimes.
    pub amount: i64,
    pub description: String,
    pub building_instance_id: Option<String>,
    pub business_key: Option<String>,
    /// The other company or house of a flow.
    pub counterparty: Option<String>,
    /// Ties the écritures of one flow between accounts.
    pub transaction_id: Option<String>,
    /// The terms stamped on a loan of the city's when it was granted.
    pub loan: Option<LoanTerms>,
    /// The good or service a line is about (a household's purchase).
    pub resource: Option<String>,
    /// The shares of a company a capital line issued or a sale of stake moved, in millionths.
    pub shares: Option<i64>,
    /// The city loan a line repays.
    pub loan_id: Option<String>,
    pub body: Body,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LoanTerms {
    pub interest_rate: f64,
    pub interest_starts_after_months: u32,
}

/// Lines compare by what they hold; a rate is never NaN.
impl Eq for LoanTerms {}

impl Line {
    pub fn entry(&self) -> Option<&Entry> {
        match &self.body {
            Body::Informative { .. } => None,
            Body::Posted(entry) | Body::Closed(entry, _) => Some(entry),
        }
    }

    pub fn hamlet_id(&self) -> &str {
        match &self.body {
            Body::Informative { hamlet_id, .. } => hamlet_id,
            Body::Posted(entry) | Body::Closed(entry, _) => entry.hamlet_id(),
        }
    }

    pub fn account_key(&self) -> Option<&str> {
        match &self.body {
            Body::Informative { account_key, .. } => account_key.as_deref(),
            Body::Posted(entry) | Body::Closed(entry, _) => entry.account_key(),
        }
    }

    pub fn year(&self) -> u32 {
        match &self.body {
            Body::Informative { year, .. } => *year,
            Body::Posted(entry) | Body::Closed(entry, _) => entry.year(),
        }
    }
}

#[derive(Debug, Default)]
pub struct Journal {
    lines: Vec<Line>,
    keys: BTreeSet<String>,
    fold: LegsFold,
    /// What the player keeps aside to lend to the households, in centimes (`mortgages.rs`): a setting, not a line.
    pub mortgage_fund: i64,
}

/// The lines as the game reads its journal (`filterAndSortJournalEntries`): the latest turn first, and within a turn the last written
/// first. Who is paid first among equals, and in which order the lines of a settlement are written, follows from it.
pub fn newest_first<'l>(lines: impl IntoIterator<Item = &'l Line>) -> Vec<&'l Line> {
    let mut ordered: Vec<&Line> = lines.into_iter().collect();
    ordered.reverse();
    ordered.sort_by(|a, b| b.turn.cmp(&a.turn));
    ordered
}

impl Journal {
    pub fn lines(&self) -> &[Line] {
        &self.lines
    }

    pub fn fold(&self) -> &LegsFold {
        &self.fold
    }

    pub fn holds_key(&self, key: &str) -> bool {
        self.keys.contains(key)
    }

    /// `false`: a line of this business key is already held, and this one is not written (a month is charged once).
    #[must_use]
    pub fn record(&mut self, line: Line) -> bool {
        if let Some(key) = &line.business_key
            && !self.keys.insert(key.clone())
        {
            return false;
        }
        if let Some(entry) = line.entry() {
            self.fold.add(entry);
        }
        self.lines.push(line);
        true
    }

    /// Writes all of what `work` writes, or nothing when it fails.
    pub fn atomically<T, E>(&mut self, work: impl FnOnce(&mut Self) -> Result<T, E>) -> Result<T, E> {
        let held = self.lines.len();
        let result = work(self);
        if result.is_err() {
            let mut lines = std::mem::take(&mut self.lines);
            lines.truncate(held);
            self.rebuild(lines);
        }
        result
    }

    fn rebuild(&mut self, lines: Vec<Line>) {
        self.keys.clear();
        self.fold = LegsFold::default();
        for line in lines {
            let recorded = self.record(line);
            assert!(recorded, "[journal] two lines of the journal carry the same business key");
        }
    }

    /// Closes every year before `latest - keep_years`, account by account; `kept` are the types a purge never folds. Returns how many closings were written.
    pub fn purge(&mut self, keep_years: u32, kept: &BTreeSet<String>) -> usize {
        let Some(latest) = self.lines.iter().map(Line::year).max() else {
            return 0;
        };
        let cutoff = latest.saturating_sub(keep_years);
        let (folded, mut lines): (Vec<Line>, Vec<Line>) =
            std::mem::take(&mut self.lines).into_iter().partition(|line| line.year() < cutoff && !kept.contains(&line.kind));
        let closings = closing::close(&folded);
        let closed = closings.len();
        lines.extend(closings);

        self.rebuild(lines);
        closed
    }
}

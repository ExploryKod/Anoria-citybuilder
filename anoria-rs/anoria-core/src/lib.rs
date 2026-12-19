//! The simulation core of Anoria (docs/perf.language.plan.md). It starts with the accounting: the double-entry
//! écriture and the fold of the journal, ported from `src/contexts/accounting/domain/policies/` and held to the same
//! results, to the centime.

pub mod entry;
pub mod fold;

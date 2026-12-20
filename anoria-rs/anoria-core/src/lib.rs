//! The simulation core of Anoria (docs/perf.language.plan.md). It starts with the accounting: the double-entry
//! écriture and the fold of the journal, ported from `src/contexts/accounting/domain/policies/` and held to the same
//! results, to the centime.

pub mod ages;
pub mod aid;
pub mod arrears;
pub mod bank;
pub mod book;
pub mod closing;
pub mod collect;
pub mod debts;
pub mod distribute;
pub mod employment;
pub mod health;
pub mod housing;
pub mod import;
pub mod city;
pub mod city_economy;
pub mod city_prices;
pub mod city_row;
pub mod game;
pub mod people;
pub mod entry;
pub mod fold;
pub mod founding;
pub mod harvest;
pub mod journal;
pub mod land;
pub mod ledger;
pub mod links;
pub mod liquidation;
pub mod money;
pub mod month_closing;
pub mod pay;
pub mod price;
pub mod producer;
pub mod rates;
pub mod rents;
pub mod rules;
pub mod savings;
pub mod serving;
pub mod statements;
pub mod surplus;
pub mod transfer;
pub mod turn;
pub mod world;

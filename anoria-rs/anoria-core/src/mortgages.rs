//! The loans the city makes to the households that have their house built, and who owns the houses (`MortgagePolicy.js`, `HouseTitlePolicy.js`, `MortgageBook.js`). All is read from the
//! journal. The player signs, puts off and starts the loans in the game; the instalments of the month and what becomes of the loan of a household that left are played here.

use std::collections::{BTreeMap, BTreeSet};

use crate::entry::account_key;
use crate::journal::Journal;
use crate::ledger::{Chart, Date, LedgerError, Request, cash_of, must_record};
use crate::people::{house_ids, rental_value, skill_level};
use crate::price::{PriceCatalog, PriceError};
use crate::rates::MONTHS_PER_YEAR;
use crate::world::{Building, World};

const PERSONAL_ACCOUNT: &str = "particulier";
/// What the households owe the city, and what will never be repaid.
const MORTGAGE_ACCOUNT: &str = "2748";
const LOSS_ACCOUNT: &str = "6542";
/// A household's savings at its bank.
const SAVINGS_ACCOUNT: &str = "275";
/// The grounds a company bought.
const GROUND_ACCOUNT: &str = "211";
const TITLE: &str = "info_house_title";

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Mortgage {
    /// The most the city lends, in centimes.
    pub principal: i64,
    pub rate: f64,
    pub drawn: i64,
    pub owed: i64,
    /// None until the house stands.
    pub instalment: Option<i64>,
    pub started_turn: i64,
    /// The instalments missed since the last one paid or put off.
    pub missed_in_a_row: i64,
}

impl Mortgage {
    /// The interest of a month on what is owed, in whole numbers.
    fn interest(&self) -> i64 {
        let basis_points = (self.rate * 10_000.0).round() as i64;
        let parts = 10_000 * MONTHS_PER_YEAR;
        (self.owed * basis_points + parts / 2).div_euclid(parts)
    }

    /// An instalment as it falls due: the interest, and what it repays.
    fn due(&self) -> Option<(i64, i64)> {
        let interest = self.interest();
        Some((interest, self.owed.min((self.instalment? - interest).max(1))))
    }
}

/// The loans still running, by house.
pub fn mortgages_of(journal: &Journal) -> BTreeMap<String, Mortgage> {
    let mut loans: BTreeMap<String, Mortgage> = BTreeMap::new();
    for line in journal.lines() {
        let Some(house) = line.account_key().and_then(|key| key.strip_suffix("/particulier")) else { continue };
        if line.kind == "info_mortgage_signed" {
            let rate = line.loan.map_or(0.0, |terms| terms.interest_rate);
            loans.insert(house.to_owned(), Mortgage { principal: line.amount, rate, ..Mortgage::default() });
            continue;
        }
        if line.kind == "info_mortgage_closed" {
            loans.remove(house);
            continue;
        }
        let Some(loan) = loans.get_mut(house) else { continue };
        match line.kind.as_str() {
            "mortgage_received" => (loan.drawn, loan.owed) = (loan.drawn + line.amount, loan.owed + line.amount),
            "info_mortgage_started" => (loan.instalment, loan.started_turn) = (Some(line.amount), i64::from(line.turn)),
            "mortgage_repaid" => (loan.owed, loan.missed_in_a_row) = (loan.owed - line.amount, 0),
            "od_mortgage_abandoned" => loan.owed -= line.amount,
            "info_mortgage_missed" => loan.missed_in_a_row += 1,
            "info_mortgage_deferred" => loan.missed_in_a_row = 0,
            _ => {}
        }
    }
    loans
}

/// How many months in a row each household has missed its instalment.
pub fn mortgage_missed_months(journal: &Journal) -> BTreeMap<String, i64> {
    mortgages_of(journal).into_iter().filter(|(_, loan)| loan.missed_in_a_row > 0).map(|(house, loan)| (house, loan.missed_in_a_row)).collect()
}

/// What of the envelope is not lent: nothing else can spend it.
pub fn fund_left(journal: &Journal, hamlet_id: &str) -> i64 {
    let used: i64 = [MORTGAGE_ACCOUNT, LOSS_ACCOUNT].iter().map(|account| journal.fold().balance_of(account, None, Some(hamlet_id), None)).sum();
    journal.mortgage_fund - used
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HouseOwner {
    City,
    Household,
}

/// The houses that are not the property company's, read from the last title of each.
pub fn house_owners(journal: &Journal) -> BTreeMap<String, HouseOwner> {
    let mut owners = BTreeMap::new();
    let mut lines: Vec<_> = journal.lines().iter().filter(|line| line.kind == TITLE).collect();
    lines.sort_by_key(|line| line.turn);
    for line in lines {
        let Some(house) = &line.building_instance_id else { continue };
        match line.account_key() {
            None => owners.insert(house.clone(), HouseOwner::City),
            Some(key) if key == format!("{house}/{PERSONAL_ACCOUNT}") => owners.insert(house.clone(), HouseOwner::Household),
            Some(_) => owners.remove(house),
        };
    }
    owners
}

/// Who sells a house: the city one it took back, the property company the others; without one they are the city's to bear and to sell.
pub fn seller_of<'c>(journal: &Journal, house: &str, company: Option<&'c (String, String)>) -> Option<&'c (String, String)> {
    company.filter(|_| !house_owners(journal).contains_key(house))
}

/// The account of the founders' property company: the first house whose residents hold the owner skill, whether or not anyone lives there.
pub fn property_company(catalog: &PriceCatalog, world: &World) -> Result<Option<(String, String)>, PriceError> {
    let skill = catalog.figure("socialCategories", "OWNER_SKILL")?.as_str().ok_or_else(|| PriceError::new("the owner skill is no name".to_owned()))?;
    for id in house_ids(catalog, world)? {
        let house = &world.buildings[&id];
        if skill_level(catalog, &Building { level: 1, ..house.clone() }, skill)? < 1 {
            continue;
        }
        let category = catalog.category_of(&house.kind)?.expect("a house");
        let rental = category["enterprises"].as_array().into_iter().flatten().find(|enterprise| enterprise["activity"] == "rental");
        let rental = rental.and_then(|enterprise| enterprise["id"].as_str()).ok_or_else(|| PriceError::new(format!("the owner {id} has no rental enterprise")))?;
        return Ok(Some((id, format!("entreprise:{rental}"))));
    }
    Ok(None)
}

/// What a house that stands is sold, in centimes.
pub fn house_price(catalog: &PriceCatalog, house: &Building) -> Result<i64, PriceError> {
    let percent = catalog.figure("housingFinance", "HOUSE_PRICE_PERCENT")?.as_i64().ok_or_else(|| PriceError::new("HOUSE_PRICE_PERCENT is no whole number".to_owned()))?;
    Ok(rental_value(catalog, &house.kind, house.level)? * percent)
}

/// What a household holds, its savings at the bank included, in centimes.
pub fn household_money(journal: &Journal, hamlet_id: &str, house: &str) -> i64 {
    let account = format!("{house}/{PERSONAL_ACCOUNT}");
    cash_of(journal, hamlet_id, &account) + journal.fold().balance_of(SAVINGS_ACCOUNT, Some(&account), Some(hamlet_id), None)
}

/// Where the lines of the loans are written.
pub struct Books<'a> {
    pub chart: &'a Chart,
    pub hamlet_id: &'a str,
    pub date: Date,
}

impl Books<'_> {
    fn write(&self, journal: &mut Journal, request: Request) -> Result<(), LedgerError> {
        must_record(journal, self.chart, self.hamlet_id, self.date, request)
    }

    fn line(house: &str, name: &str, kind: &str, label: &str, amount: i64, key: String) -> Request {
        Request {
            kind: kind.to_owned(),
            amount,
            description: format!("[Informatif] {label} - {name}"),
            business_key: Some(key),
            building_instance_id: Some(house.to_owned()),
            account_building_id: Some(house.to_owned()),
            account_kind: Some(PERSONAL_ACCOUNT.to_owned()),
            ..Request::default()
        }
    }

    /// Both sides of a payment: the household's, then the city's.
    fn pay(&self, journal: &mut Journal, house: &str, name: &str, interest: bool, amount: i64, key: &str) -> Result<(), LedgerError> {
        if amount <= 0 {
            return Ok(());
        }
        let (paid, received, label, word) = if interest {
            ("mortgage_interest_paid", "mortgage_interest_received", "Intérêts du prêt immobilier", "interest")
        } else {
            ("mortgage_repaid", "mortgage_repayment_received", "Prêt immobilier remboursé", "principal")
        };
        self.pair(journal, house, amount, &format!("{label} - {name}"), &format!("mortgage_{word}:{key}"), [(paid, true), (received, false)], key)
    }

    #[allow(clippy::too_many_arguments)]
    fn pair(&self, journal: &mut Journal, house: &str, amount: i64, description: &str, transaction: &str, sides: [(&str, bool); 2], key: &str) -> Result<(), LedgerError> {
        for (kind, of_household) in sides {
            let request = Request {
                kind: kind.to_owned(),
                amount,
                description: description.to_owned(),
                business_key: Some(format!("{kind}:{key}")),
                building_instance_id: Some(house.to_owned()),
                account_building_id: of_household.then(|| house.to_owned()),
                account_kind: of_household.then(|| PERSONAL_ACCOUNT.to_owned()),
                counterparty: (!of_household).then(|| house.to_owned()),
                transaction_id: Some(transaction.to_owned()),
                ..Request::default()
            };
            self.write(journal, request)?;
        }
        Ok(())
    }

    fn close(&self, journal: &mut Journal, house: &str, name: &str, label: &str) -> Result<(), LedgerError> {
        self.write(journal, Self::line(house, name, "info_mortgage_closed", label, 0, format!("info_mortgage_closed:{house}:{}", self.date.turn)))
    }

    /// The instalments of a month (`settled`: its year and index, `first_day` its first turn): paid whole out of the household's account, or not at all.
    pub fn settle_month(&self, journal: &mut Journal, settled: (u32, u8), first_day: i64, name_of: &dyn Fn(&str) -> Result<String, String>) -> Result<(), String> {
        let failed = |error: LedgerError| format!("{error:?}");
        for (house, loan) in mortgages_of(journal) {
            let Some((interest, principal)) = loan.due() else { continue };
            let month = format!("{house}:{}:{}", settled.0, settled.1);
            if loan.started_turn > first_day || journal.holds_key(&format!("info_mortgage_deferred:{month}")) {
                continue;
            }
            let name = name_of(&house)?;
            let account = account_key(Some(&house), Some(PERSONAL_ACCOUNT)).map_err(|error| format!("{error:?}"))?.expect("a house's account");
            if cash_of(journal, self.hamlet_id, &account) < interest + principal {
                let missed = Self::line(&house, &name, "info_mortgage_missed", "Mensualité impayée", interest + principal, format!("info_mortgage_missed:{month}"));
                self.write(journal, missed).map_err(failed)?;
                continue;
            }
            self.pay(journal, &house, &name, true, interest, &month).map_err(failed)?;
            self.pay(journal, &house, &name, false, principal, &month).map_err(failed)?;
            if principal == loan.owed {
                self.close(journal, &house, &name, "Prêt immobilier remboursé").map_err(failed)?;
            }
        }
        Ok(())
    }

    /// A household comes rich: its fortune enters the city with it, and it buys its house from who owns it (`HouseSales.js`). `company`: the property company's account, none without one.
    pub fn welcome_wealthy(&self, journal: &mut Journal, house: &str, name: &str, fortune: i64, price: i64, company: Option<&(String, String)>) -> Result<(), LedgerError> {
        let mine = |kind: &str, description: String, amount: i64| Request {
            kind: kind.to_owned(),
            amount,
            description,
            business_key: Some(format!("{kind}:{house}:{}", self.date.turn)),
            account_building_id: Some(house.to_owned()),
            account_kind: Some(PERSONAL_ACCOUNT.to_owned()),
            ..Request::default()
        };
        self.write(journal, mine("immigration_fortune", format!("Fortune apportée de l’étranger - {name}"), fortune))?;
        let seller = seller_of(journal, house, company);
        let key = format!("{house}:{}", self.date.turn);
        let sale = Request {
            building_instance_id: Some(house.to_owned()),
            transaction_id: Some(format!("house_sale:{key}")),
            counterparty: seller.map(|(id, _)| id.clone()),
            ..mine("house_purchase", format!("Maison vendue - {name}"), price)
        };
        let of_seller = |request: Request| Request { account_building_id: seller.map(|(id, _)| id.clone()), account_kind: seller.map(|(_, account)| account.clone()), ..request };
        self.write(journal, sale.clone())?;
        self.write(journal, of_seller(Request { kind: "house_sale".to_owned(), counterparty: Some(house.to_owned()), business_key: Some(format!("house_sale:{key}")), ..sale }))?;
        if let Some((id, account)) = seller {
            let account_key = account_key(Some(id), Some(account))?;
            let ground: i64 = journal
                .lines()
                .iter()
                .filter(|line| line.building_instance_id.as_deref() == Some(house) && line.account_key() == account_key.as_deref())
                .filter_map(|line| line.entry())
                .flat_map(|entry| entry.legs())
                .filter(|leg| leg.account == GROUND_ACCOUNT)
                .map(|leg| leg.debit - leg.credit)
                .sum();
            if ground > 0 {
                let sold = mine("od_ground_sold", format!("[OD] Terrain vendu - {name}"), ground);
                self.write(journal, of_seller(Request { building_instance_id: Some(house.to_owned()), ..sold }))?;
            }
        }
        let title = Request {
            business_key: Some(format!("{TITLE}:{house}:{}:{house}", self.date.turn)),
            building_instance_id: Some(house.to_owned()),
            ..mine(TITLE, format!("Titre de propriété - {name}"), 0)
        };
        self.write(journal, title)
    }

    /// A house is empty: its loan is closed with that money, the rest is lost for the city, and the city takes back the house its household owned. Returns what was paid.
    pub fn leave_house(&self, journal: &mut Journal, house: &str, name: &str, funds: i64) -> Result<i64, LedgerError> {
        let mut paid = 0;
        if let Some(loan) = mortgages_of(journal).get(house) {
            paid = loan.owed.min(funds.max(0));
            let key = format!("{house}:closed:{}", self.date.turn);
            self.pay(journal, house, name, false, paid, &key)?;
            let lost = loan.owed - paid;
            if lost > 0 {
                let sides = [("od_mortgage_lost", false), ("od_mortgage_abandoned", true)];
                self.pair(journal, house, lost, &format!("Prêt immobilier perdu - {name}"), &format!("mortgage_lost:{key}"), sides, &key)?;
            }
            self.close(journal, house, name, "Prêt immobilier clos")?;
        }
        if house_owners(journal).get(house) == Some(&HouseOwner::Household) {
            let title = Request {
                kind: TITLE.to_owned(),
                description: format!("Titre de propriété - {name}"),
                business_key: Some(format!("{TITLE}:{house}:{}:city", self.date.turn)),
                building_instance_id: Some(house.to_owned()),
                ..Request::default()
            };
            self.write(journal, title)?;
        }
        Ok(paid)
    }
}

/// The houses the property company does not hold.
pub fn not_the_companys(journal: &Journal) -> BTreeSet<String> {
    house_owners(journal).into_keys().collect()
}

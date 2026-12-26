# Instructions for Claude Code — Anoria

## No silent fallbacks

Never add a fallback that shows or returns a stand-in value when the real input is missing or wrong: a default
texture, an alias id, a guessed type, an implicit footprint, a `?? 'something'`, a default argument that
"keeps things working". Throw an explicit error (naming what is missing) so the real cause is visible right away.
A substitute value misleads: it hides the defect and sends the investigation in the wrong direction.

When you meet an existing silent fallback while working on something, say so and propose making it strict.

## Go straight to the target design: no stopgap path, no "first version"

The game is not on sale: there is no deadline that a half-way version would serve. When the design we mean to reach is known (a mechanism that already exists and that
the feature will end up using, a data shape, a layer), build it **on that target at once**. Never propose, never build, a derived or temporary path "for now"
(a small separate logistics beside the supply chain, a virtual shortcut, a first version to be migrated later): it is a second thing to write, to test and then to
tear down, and it hides the real problems of the target until late. Do not cut a feature into slices to offer one at a time either: lay out the order of the
dependencies, then do the work in that order without asking for permission at each step. Example: if goods will travel on the supply chain, the construction sites
take their goods from the supply chain from the first line, on the JS side and on the Rust side (the server plays the supply), not from a private delivery that is
replaced later.

What stays allowed: cosmetic placeholders that the design itself names (a coloured plot until the 3D asset exists), and a decision the user has to take, asked once.

## Player wording comes from the catalog

Any word the player reads that the catalog decides must be read from the catalog, never written by hand in UI
code: a building's name (`displayName`), a good's name and unit (`ResourceCategoryCatalog`), a social category's
name (the name of its house), a month or season a schedule names, a capacity or range declared on a role. Use
`src/presentation/dom/shell/CatalogVocabulary.js` (`buildingName`, `goodLabel`, `goodAmount`, `namesOfBuildings`,
`scheduleLabel`, ...) so that changing the catalog changes the wording everywhere.

A term the catalog does not give is shown as "…" with a one-time `console.warn('[vocabulary] …')`, on purpose, so
what is still hardcoded or undeclared stands out (`pnpm console:tag vocabulary --follow` while `pnpm dev` runs). This
is the one exception to "no silent fallbacks": it is visible and warned about, never a made-up word.

Still hand-written on purpose: the tutorial and news narrative, generic role nouns ("Fermes"), the chief advisor's
sentences (`advisorThemes.js`; the names in them come from the catalog), accounting labels.

## Ask before creating or changing an icon

Never create an icon, nor change one (its drawing, its colours, its file), without asking the user first, every time: say which icon is missing and where it would go, and
propose the name of an existing one (Lucide first). The user usually supplies the file, in `public/icons/`. Look there before asking. Using an icon that is already there needs no question.

## An icon made by an AI is credited as such

Every icon an AI creates (drawn, or written from memory after an existing set) is listed in `credits.html`, section "Icônes créées par IA", in the same change as the file:
"Créé par IA — <name of the AI> (<company>), modèle <model>, <tool>, <month and year>", then the name of each icon and what it is used for. Name the model that really made it,
never a guess. When the drawing follows an existing icon (Lucide, for example), say so and keep its author and licence: the AI's name never replaces theirs. An icon the user
supplied, or copied as it is from its source, is credited to that source and not to an AI.

## Calendar: days per month has one source and is frozen in a game

A turn is a day. A year lasts `daysPerMonth × MONTHS_PER_YEAR` turns (12 months, fixed), and `daysPerMonth`
is a setting (default `VITE_DAYS_PER_MONTH` in `.env`). Its single source is `src/config/events.js`:
`.env` default → the player's pre-game choice on the settings page → **frozen in IndexedDB when the game is
created** (`initGameCalendar`). It cannot change during a game (the in-game panel only shows it), because a
different value would re-interpret every past turn. Never write a month/year length in code (no `5`, `30`,
`12 *`): use `getDaysPerMonth()` / `TimeManager.DAYS_PER_MONTH`, `turnsPerYear()`, `MONTHS_PER_YEAR`. When
you store a date, keep the year/month stamped at write time rather than recomputing it from the turn.

## Never commit automatically

Never run `git commit` on your own initiative. Never mention committing or suggest the user commit.
Just make the changes and stop.

Exception: when the user explicitly asks for a commit in their message, make it. That permission covers that one request only: it does not
carry over to later changes. Stage only the files you changed, by name (never `git add -A`), and leave the user's other pending changes alone.

## The user installs the dependencies

Never install, add or update an external dependency yourself (`pnpm add`, `cargo add`, a new line in a `package.json` or a `Cargo.toml`, a system package): the user does it.
Say which package is needed, why, and give the command to run; go on with what does not need it.

## Tests: essential and non-regression only

Write few tests, and only for what must not break: the core rules (calendar, journal and treasury agreement,
year and rate labels) and a bug that was just fixed (a regression test). Never write a test that checks a
feature was removed, nor one per UI wording or per small change. A test is not a rule: the rule lives here.

## Checks: as long as the change deserves, no longer

Long checks slow everything down: run each at its moment, not after every step.

- **While working**: only the tests of what is being changed.
- **A rule that changes on both sides (JS and Rust)**: the drawn scenario of that rule (`tests/parity/turn.test.js` and the like, well under a minute), recorded and replayed once.
- **At the end of a feature**: the whole Jest suite, ESLint and the build, once.
- **The whole months of the starter city** (`tests/parity/prefabMonth*.test.js`, several minutes each): only when the change touches the accounting or the month's settlement, or before
  putting the game online. Record only the scenario that goes through the change. Never for a change of interface.

Say which checks were not run, and why.

## Ask before running the game or a long simulation

Always ask the user first, every time, before running the game yourself (a browser that plays it, a script that starts a game, a dev server opened to look at a game) and before
launching a long game test (the simulations: the whole months of the starter city `prefabMonth*`, a recorded scenario replayed over many days). Say what it would check and about how
long it takes. The other tests (the Jest suite without the simulations, ESLint, the build) need no question.

## Never check the rendering by eye without the user's agreement

Never look at how a screen renders (a screenshot, a headless browser, a static mock-up page opened to be looked at) without asking the user first, every time, even when the game itself
does not run. Say in the report that the rendering was not looked at.

## A catalog or default change that moves a building's stored fields updates the prefab too

`src/shared/prefabs/anoria-tour-107/` is a real city exported at a turn, bundled as the game's starter prefab.
When a change to the catalog or to a building's default fields (`employment.workerNeed`, a default `employees`
shape, a stat derived from the catalog, ...) means an existing building's *stored* data no longer matches what
the game would now compute for it, check whether the prefab's `city-*.json` holds that building type and fix its
JSON directly (not a runtime migration — see "No saved games to migrate" below): otherwise the starter city keeps
shipping the old, wrong values forever, exactly like a bug that was fixed in code but not in the save that
exposed it.

## A building wears when its upkeep is not paid, and may collapse

Every building but a road or the nature has a `solidity` bar (`src/shared/solidity/`, row field, strict: a missing bar throws). Each month `WearBuildings` wears the buildings whose
upkeep was not paid that month (`neglected`, told by the settlement; a company's other debts do not count), by what their type declares (`SolidityCatalog`), and repairs the others a little; a worn-out one may collapse: it is demolished as the player would,
and part of the people inside die under the cause `accident`. Plan and figures: `docs/gameplay/PLAN_COLLAPSE.md`.

## Settlers live on what they find, then on their work

Every resident eats a meal a day (`HouseMealPolicy`): what the house gathered first, then the market's baskets. Hunger slows the work and never kills outside the founders' house: people leave, by groups of 6 as they
come (`HouseMovesCatalog`, `DepartureCauseCatalog`). Whoever has no paid job gathers or builds, in the order the player sets per social category (`FreeTimePolicy`). Contributions and unemployment benefits exist only
while a founder collects the taxes. The city pays a share of every rent, the **housing aid** (`housingAidRate`, 100 % at first, `SettleHouseRents`): the house owes the rest only, and an empty Treasury makes the city
the debtor, never the house. Design and reasons: `docs/gameplay/PLAN_SETTLERS.plan.md`.

## Nobody comes to a city nobody knows, and who leaves takes the money along

A group settles only once it has heard of the city: an **explorer** (a founders' post, or a free activity of the citizens without a job) goes and tells it, with provisions and a pay from the city (`SendExplorers`), or
the city's **prestige** does (`PrestigePolicy`: levels 0 to 6, always derived and never stored, all of it can fall; each level is a threshold per factor, all to be met, the inhabitants being one factor among others; from level 4 groups wait for a house to be built). A group first *books* a house
(`booking`), then arrives. A house that lost somebody mourns (`MourningPolicy`, read from `lastDeaths`, never stored): nobody books it nor moves in for `MOURNING_DAYS`. Those who leave take their share of their household's account and savings out of the city (`SettleEmigration`): an empty house keeps only its walls and its business's capital, and a household's
first rent is for the first whole month it lives there (`livedInSince`, on every inhabited house). Figures: `ImmigrationCatalog`; server: `immigration.rs`. Doc: `docs/gameplay/IMMIGRATION_AND_PRESTIGE.md`.

## Who owns what is derived, and a loan names its lender

No row says who owns it: ownership is read (`OwnershipRegisterPolicy`, `getOwnershipRegister`, the admin "Patrimoine" section) from the journal and the buildings, never stored. A city loan
names its lender: a bank of the game (`lenderBuildingId`) or a partner city (`lenderCityId`, `ExternalLenderCatalog`); one that names neither throws. The city may sell the shares it holds to the property company or to a household with savings (`SellCityStake`: `stake_sold`/`stake_bought`, at what they are worth now; the gain or the loss is `od_stake_gain`/`od_stake_loss`; a demolished house's go back to the city); every holder is paid its dividend in January
(`SettleCompanyAid`), and the city has a balance sheet read from its account (`StateBalanceSheetPolicy`, never plugged). Plan: `docs/gameplay/PLAN_OWNERSHIP.md`.

## A tent is free, a real house is paid for

A dwelling starts as a **tent** (level 0, `TENT_LEVEL`; no rent, tax, business nor level 2, only the vital trades). A real house is a professionals' site in its place (`replaces`), paid by whoever its `payer` names: the founders' property company, or its household with
a loan of the city (`mortgages.rs`, `MortgageBook`). Who owns a house is read from the journal (`info_house_title`; no title = the company), never stored on the row. The money kept aside to lend (`mortgageFund`) is not the State's to spend: read
`stateCash` / `getSpendableFunds`, never the raw cash, before letting the city pay. Three instalments missed in a row: the household leaves and the city takes the house back. From prestige level 4 some groups come rich (`wealthy`) and buy an empty house, only where all is there to reach level 3 soon: they take only the trades of that level, draw no benefit, and leave when disappointed (`WealthyHomePolicy.js`). Doc: `docs/gameplay/TENTS_AND_HOUSES.md`.

## A house's rental value sets its rent and its housing tax

A house's level gives its rental value (`rentalValue` in `socialCategoryCatalog.js`, read by `rentalValueOf`, never stored). The owner (the founders' property company) asks a share of it (`rentYield`), and
shares its costs among the tenants by it; the founders pay themselves no rent, and the hamlet pays only those in a public office (`foundersInOffice`). A rent cap is a share of it, and the housing tax (`housing_tax`, November) is levied on it, never on the rent paid nor per head. Doc: `docs/gameplay/RENTAL_VALUE_AND_HOUSING_TAX.md`.

## Prices follow the climate, supply and demand, and the world

A crop's yield is the catalog's times the year's climate (`src/shared/climate/`, drawn once and kept); the retail price of food is moved by how short or plentiful it is (`ScarcityPolicy`, applied by the `PriceBook` at the
shelf); every traded good has a world price index (`WorldMarket`) that multiplies what the cities pay and ask. All three are in the game's settings, read strictly. Figures are first values: `docs/gameplay/PLAN_CRISES.md`.

## Nothing of a game outlives it, but a named save (very important)

Leaving a game deletes all of it, and a new game started without loading one is the first day. So everything a game holds or the player changes **inside** a game (a rate, a duty, a
counter, a flag) is erased with it and held by its named saves, wherever it is stored. The storage is not the point, forgetting to empty it is: what is in the game's database
(`anoriaDb`) goes and is saved by itself, so it is the natural place; anything of a game kept elsewhere (`localStorage`, `sessionStorage`, memory, the server) must be erased on leaving
**and** when a new game starts (a tab closed on a game never went through leaving), and added to the save. Preferences of the device (display, speed, the choices made before a game
on the settings page, the server login) stay. The server keeps a game only when the player saves it under a name.

## No saved games to migrate

There are no saved games to keep. Never write a migration, a compatibility path, or a fallback for data written by an
earlier version of the code (an old stored balance, an old row shape, an old year label). If the data is wrong, fail
loudly; do not patch it at load time.

## Money: one flow, the journal

The journal is the only record of value. The accounting follows the French plan comptable (PCG) as a real double-entry
system. Every movement (cash, income, expense, loan, tax, construction, maintenance, salary, accrual, depreciation) is an
*écriture* in the journal, written to IndexedDB when it is recorded (write-through). An écriture is one record: a journal code
(`BQ` bank, `VT` sales, `AC` purchases, `PA` payroll, `OD` opérations diverses, `AN` à-nouveaux), a date (the turn, with the
year and month stamped at write time), an account (the entity it belongs to) and two or more legs, each
`{ compte, débit, crédit }` in centimes. The legs must balance; the write refuses an unbalanced écriture, naming it. A leg
never guesses its account: the writer names every compte (no implied bank leg, no counter-account looked up afterwards).
The treasury (balance, income, expenses, totals, daily flows, loans, last tax year) is derived from the legs, the cash being
the balance of the cash accounts (`CASH_ACCOUNTS` in `PcgJournalCatalog`: 512 a bank account, 515 a State's account at its central bank, 53 banknotes; never a
copy of the list, never a prefix match): there is no "money direction". The city is a State: its M57 lines book its money on 515. Never store a derived money figure, never write a
balance into a row, never update a second store alongside the journal. Monthly charges are idempotent per hamlet and per month
(business key `type:hamletId:year:month`): a second charge for the same key is refused, not silently recomputed.

## One clock: the turn

The turn is the game clock (`game.time`), saved once per turn in `gameSettings`/`clock`. Nothing stores a copy of it:
the accounting reads it live (`getSessionGameTime`, which throws when no game runs), and the treasury snapshot takes
its turn from that clock.

## Purge closes a year, it never changes the treasury

A purge (keeping the last N full years) never moves the balance. The purge is a performance device, not an accounting
act: it replaces the écritures of the years it drops with the year-end entry of the plan comptable, and nothing else.
For each full year and each account, the year closes into one *à-nouveaux* écriture (journal `AN`, the `year_closing` line): the
balance-sheet accounts' balances (capital, fixed assets, depreciation, stock, debts, receivables, loans, cash) against the carried
result (12), balanced, which the fold, the grand livre and the balance sheet read like any other écriture. A year's per-type totals
(the sub-totals the yearly summary shows), what moved its cash by account (what the city's ledger reads) and what each building
cost are kept in the line's `closing`, a read-only digest of the year dropped, never a leg. (The allocation of the result,
110/119 and dividends, is not written: the dividends are already écritures of the year closed.) Loan écritures are kept whole, since a loan's schedule runs past the purge; deposit écritures too, since a house's savings at a bank
are read from them pair by pair (house, bank) and the à-nouveaux has no counterparty. A purge changes neither
the treasury nor the balance sheet. Regression tests: `tests/contexts/accounting/yearClosing.regression.test.js` and
`tests/contexts/accounting/balanceSheet.test.js`.

## The journal holds écritures only

The journal stores écritures (movements of value) and loan contracts, nothing else but the informative lines (`info_*`): they move
nothing, carry no legs and are no écriture (`isEcriture` is false for them), but the loan schedule and the player's warnings read them. A *total* is never written as a line:
no `cumul_*`, no `carry_forward`, no `balance`. A closing entry or an à-nouveau is not a total: it is an écriture with its
legs, as the plan comptable has it. A year's totals are read from its écritures, or from the à-nouveaux and the `summary` of its
closing once purged; the balance is derived.

The journal code says what kind of écriture it is, not whether money moves: `BQ`/`VT`/`AC`/`PA` are the daily ones, `OD` is
what the closing of a month writes once per account and month (business key), never a turn's code (the variation of stock, the
depreciation, the accruals, the disposals of assets). An écriture moves the treasury only through a leg on a cash account.
Every view reads the same legs: the grand livre, the balance, the compte de résultat, the balance sheet and the city's
ledger are sums of legs by compte. A type of écriture (what a sale, a wage, a depreciation posts, and to which comptes) is one
entry in `PcgJournalCatalog`, not a new rule.

A company that cannot pay a charge that is due to a creditor (wages, social contributions, tax, the rent of its premises) books it all
the same as an écriture against the debt it owes (the charge debited, the debt credited: 421, 431, 444, 401), and pays the debt,
oldest first, when it has the money (`PayableCatalog`, `DebtPolicy`). The debt is derived from those lines, never stored. A company starts with a founding capital the city pays it
once (`FOUNDING_CAPITAL_MONTHS` months of its charges at full staffing, `FundNewCompanies`): the company's equity (101) against the
city's holding in it (261), never repaid, an investment of the city rather than a running expense. A company that carries a stock also
gets a working capital, the share of its full stock the player's aid policy sets (`CompanyAidCatalog`, the admin panel's "Aide aux entreprises"), in three
forms the player splits: **participation** (capital with no return, as the founding capital), **loan** (274 for the city, 164 for the company; interest from a
date the player sets, repaid out of the month's profit by `SettleCompanyAid`; its terms stamped on the line when granted), **State shareholder** (capital that
gives a stake, so a January dividend: stake × payout rate × distributable result). The policy binds the player for 2 to 8 years he chooses; the stake is
computed (the shares it holds over all the shares), never set: capital put in later as a shareholder buys shares at the price of a share then (the company's book equity over its shares, `CompanyAidCatalog`), so a company that has grown costs more to enter, and a participation buys none. A liquidated company repays its loan from its cash before the capital goes back; the rest is abandoned
and lost by the city. The policy is global to the hamlet (one for all the companies); an aid to one company is a one-off contribution (`InjectCompanyAid`), made from the company's own sheet (Finances tab, "Aide de la ville") or from the admin panel's list. A policy per company or per sector is a limit still to lift. Whether a company is funded is read from the journal. A company already in a starter prefab carries its capital lines in the prefab's journal. An account below
nothing shows on the balance sheet as an overdraft (519), a debt.

Each hamlet is a State of one federation with one currency (`docs/gameplay/PLAN_BANK_MONEY.md`): the policy rate and the reserve ratio are the federation's, one
setting for all (`FederalMonetaryPolicyRepository`, never on a hamlet), moved while the central bank of some State works; each State's central bank refinances its
own State's bank only. A State's central bank is an institution, its books under the State (`centralBankAccountOf`), never a building's; it holds no money of its
own (what it is paid comes back to it, 1678; what it pays credits the Treasury's account, 1674), and once a month its Treasury's account is centralised to the
State's money (`BankRefinancing.centraliseTreasury`, from balances). A bank's customers' money (their 512) is its sight deposits (1651), its own money its reserves at
the central bank (5151); its reserves are its own cash plus its customers' money (a payment between customers moves no reserves, a credit to a customer creates the
deposit), read live from the fold, and centralised once a month (`BankRefinancing.centraliseBank`). The bank's constraint is its reserves against the reserve due on
its deposits, never its cash. What the central bank issued and the public holds is banknotes (all its customers' money when the State has no bank, none when it has
one); the difference is money that came from or went abroad, converted against its foreign reserves (2761), once a month (`BankRefinancing.centraliseExternal`). The
starter prefab's city lines are on 515 in its JSON, its private flows (customers' money) on 512. The State may not spend more than its account at its central bank holds: `RecordLedgerEntry` refuses a payment of the State (an écriture with no account) that would take
the Treasury below nothing, with the reason `treasury_insufficient`, after the idempotence check (`stateCanAfford`). A refusal is no defect, and whoever pays decides
what it means: the player is told (`insufficient_funds` on screen), a company waits for its whole founding capital (`FundNewCompanies`, all or nothing), and in the month's
settlement the State leaves the payment unpaid and its other side unwritten (`SettleProducerCharges` writes the State's line of a flow first, `stateFirst`), which is
announced once a month (`state-unpaid`). A payment that must be made (a liquidation's guarantees) stops with a sentence the player reads. The starter city's opening
capital is the founder's treasure (the State's dotation, 1021, money its own central bank created). A later gift is a partner city's: once per game and only in the game's first `firstYears` years, when the city has no
money left and a benefactor of `BenefactorGiftCatalog` (in order of priority) is a commercial partner, that city offers `amount` € and the player accepts or refuses
(`BenefactorGift`, a dépêche) — a last resort: only when the city can no longer borrow (`cityBorrowing`: no bank, lending frozen, no reserves or collateral, or a default; there is no debt ceiling: the State's credit rating, `SovereignRatingPolicy`, derived from the journal and never stored, AAA to CCC and D, BBB for a new city, sets the price, the term and who lends, `docs/gameplay/PLAN_SOVEREIGN_RATING.plan.md`); accepted, it is a `benefactor_gift` écriture (M57 1025), foreign money that the central bank converts against its foreign reserves
(`centraliseExternal`), never a founding endowment. The central bank is the one place money is created: when the bank lacks cash for a withdrawal, or for a loan that leaves it the reserve the
ratio in force asks (`reserveRatio` of its deposits), its State's working central bank lends it the shortfall, only against collateral (its loans, 274, less `COLLATERAL_HAIRCUT`; refused with the reason `collateral` beyond), in a corridor of rates around the policy rate: the **marginal lending** (urgent, to lend; 1648; policy rate + `MARGINAL_LENDING_SPREAD`), the **main refinancing** (the reserve upkeep at the month's close; 1649; the policy rate), and the **deposit facility** (reserves above the reserve due earn the policy rate − `DEPOSIT_FACILITY_SPREAD`, paid by the central bank; `corridorOf`) (bank: 512 against 1648/1649; central bank: 274 against the money
issued, 1678, no cash), and the bank's repayment destroys it again (`BankRefinancing`). What the bank owes is the balance of its 1649, read from the fold. Every
January the central bank pays the city what it earned and holds in cash (457 on its side, 758 for the city: the ledger's own line). What the State cannot pay when its Treasury is empty and owes to a named creditor (a household's pay and benefits, a service's subsidy: `StateArrearsCatalog`) is booked all the same against what it owes
(401, the `od_state_arrears_*` lines) and paid later, the households first (`SettleStateArrears`, before the month's own payments); owed to a building that is gone, it is
abandoned. It counts in the gross public debt, so in the debt ceiling. The upkeep and the subsidies that name no creditor are still dropped, and the arrears are paid without the
withholding of the original payslip: limits to lift. A company short of cash for its
month borrows the shortfall from the bank (its 1643, the bank's 274) up to `COMPANY_CREDIT_CEILING_MONTHS` of its charges, the less of it the dearer the credit,
before any charge becomes a debt (`BankCompanyCredit`). Each month a household keeps a cash buffer (a month of the larger of its income and its spending), saves at
the bank a share of the rest that rises with the savings rate, and draws on its savings when short; one in debt pays before it saves (`SettleHouseholdSavings`).
This is how the policy rate reaches the city: never a hand-written reaction to a rate, always these catalog figures (`BankCatalog`). The supervisor reads the bank's equity against its loans (`capitalStatusOf`): warned under `CAPITAL_WARNING_RATIO` (a monthly dépêche), its lending frozen under
`MIN_CAPITAL_RATIO` (no loan to the State, no credit to a company: the reason `capital`), insolvent below nothing. The player recapitalises it (city capital, as a
founding capital, up to the warning ratio) in any of the three, or liquidates it once insolvent; a liquidated bank collects its loans back, repays its depositors as far
as its cash goes and the city guarantees each saver only up to `DEPOSIT_GUARANTEE_CAP` (`deposit_guarantee`; beyond it the saver loses, `od_deposit_lost`), a guarantee the banks
fund by a monthly premium on their savings (`DEPOSIT_GUARANTEE_PREMIUM_RATE`, `deposit_guarantee_premium`), and the central bank loses the refinancing it cannot repay. Every rate of money is per year (`LoanRatePolicy`, `BankCatalog`).

## The balance sheet is derived, never written

A company's balance sheet (`BalanceSheetPolicy`) is read at display time from the legs of its écritures (the opérations
diverses included), the cash being the balance of its cash accounts, and its stock valued at cost (the supply's `PriceBook`).
No écriture is added for a result or a total. The two sides must balance; a gap throws, it is never plugged. A
household has no balance sheet (it is not an entity of the plan comptable). Regression test:
`tests/contexts/accounting/balanceSheet.test.js`.

## One balance: the treasury derivation, for every scope

Every balance (the city's, a hamlet's, a year's flows) is read from one derivation of the journal's legs, in memory,
never stored: a single fold of the journal into the totals of each compte per account, per year and per month, kept up to date
by folding only the new écritures (the journal is append-only) and rebuilt on load and after a purge. `GetTreasurySnapshot`
with `{ hamletId }` (null = the whole city) reads it. Nothing computes a second balance from the journal, and no view
compares two balances. The city balance equals the sum of the hamlets' balances by construction. The fold never runs
inside a turn's hot path. A view that waits for the journal shows "…", never a stale or a zero figure.

## Two notions in the city ledger, two rows

The ledger's lines are read from the fold of the journal's legs (what moved the city's cash in the year, by M57 account, see
`CityLedgerLineMappingPolicy`): money that moved against an account no line takes throws. Payments of a different nature that rightly share an account (261, 65741) have each their own line, told apart by their type (`TYPES_APART`): the books never change for the sake of a label. A new account the city books against
needs its line there.

"Trésorerie" is the cash in the till: at 31 December for a past year, now for the current one (the snapshot with
`untilYear`). "Résultat de l'année" is the year's net flow, the figure the net columns carry forward. Never show one
under the other's name, and never use the cash as a result.

## A skill belongs to one social category: avoid shared posts

A workplace's required skill is granted by exactly one social category (`groupsForSkill(skill)` has one entry). Do not add a skill that two
categories grant, and do not propose it as a design shortcut. Why, if the user asks (explain it, do not just refuse):

- The player reads who is out of work and which posts stay empty *per category* (the grid under each unemployment rate in the Emploi tab). A vacant
  post is attributed to a category by the skill it asks. With one provider that is exact; with several, nobody can say whose post it is.
- The only way left is a convention: `vacanciesShareOf` splits such a skill's vacant posts equally. The sum over the categories stays exact, but each
  category's figure is not: one shows fewer posts than it could take, so its unemployed look "without a post" when they are in fact one hire away;
  another shows more. The player is misled exactly where the screen is meant to explain.
- The honest fix (share the vacant posts in proportion to who already holds the posts of that skill, from `workerSources`) needs data that does not
  exist before the first hire, so it would need a "no one yet" rule: a fallback or a "…". It is more machinery, to repair something avoidable.
- A shared skill also blurs the staffing reasons ("who holds the skill it asks for") and the priority tabs (`shared`).

If a design truly needs a skill common to several categories, say so first and settle how its posts are attributed before touching the catalog.
Details: `src/contexts/employment/docs/rules.md` §5.6.

## A skill has one level: an advanced trade is a skill of its own

Every skill is granted by the houses and asked by the workplaces at level 1, never higher. A more advanced trade is another skill with its own name (local medicine
`medecine-proximite` for the dispensary, hospital medicine `medecine-hospitaliere` for the hospital; thermal energy `energie`, nuclear energy `energie-nucleaire`; crafts `artisanat`,
specialised crafts `artisanat-specialise`), granted by the house tier that opens it. Why: the "level" the player reads is the house level a skill comes with, the same number a workplace
shows on its card (`houseSkillTier`, `lowestHouseTierForWorkers`); a second scale (the skill's own level 1, 2...) said "niv. 1" on the house for a fire-fighting that the fire station
shows "niv. 2". A more advanced trade that pays more says so in `START_WAGE_BY_SKILL` (LabourMarketCatalog.js). Guarded by `tests/shared/population/socialCategoryCatalog.test.js`.

## UI: think mobile every time

Any screen, panel, table or card you add or change must work on a phone as well as on a desktop, and the change is not done until it does: design for the narrow
width first, then widen. No horizontal page scroll; touch targets of at least 40 px; text that wraps instead of overflowing; a table that cannot fit drops its secondary
columns (keep the essential ones) rather than shrinking everything. Add the `@media` rule in the same change as the markup, never "later". Style in the Material spirit,
"less is more": one level of frame, space and a thin divider to tell sections apart, labels and figures aligned on one grid.

**No border inside a border.** What sits in a framed element takes no frame of its own: a button that already has its border gets none inside it (no inner border, outline drawn as a
border, or raised native style), and the same goes for a card in a panel, a table in a card, a field in a group. Reset the browser's default button style (`border: none`,
`appearance: none`) when the frame is carried elsewhere. The keyboard focus ring stays: it is a state, not a frame.

**No thick accent border on one side.** Never mark a card, a cell, a note or a title with a thick coloured line on a single side (`border-left: 4px solid …`, a `border-top`, or the same
drawn with an inset `box-shadow`), above all with rounded corners: the line bends at the corners and looks bad. To tell a kind or a state apart, use a pale background, a small
coloured dot, an icon, the colour of the text, or a thin border that is the same on all four sides. A flat underline under the selected tab stays allowed.

**A modal has its own size.** Every modal or panel gets a `min-height` (within its `max-height`, so it still fits a phone): the content alone must not decide the height, or the box
jumps while it loads and changes shape from one tab or content to the next. The body scrolls inside it.

## Texts in modals (dépêches, help, questions): structured, short, left-aligned

A text the player reads in a modal is written to be scanned, not read like a novel: short paragraphs that say one thing, **bold** on the words to catch first, a heading
only when a part needs one, and lists for anything that enumerates. One convention for all of them, laid out by `src/presentation/dom/shell/richText.js`: a blank line
starts a block, `## ` is a heading (h3 — the modal's own title is the h2, so the hierarchy is h2 then h3, never skipped), `- ` lines are a list (a grid of left-aligned columns, one
item per line of text, no bullet, no indent, no background; a single column when an item is a sentence) and each starts with an emoji, its icon (`- 🔨 **…**`, the catalog's when it has one), `**…**` is bold. It is built with the DOM (`renderRichText`, text nodes only), never with `innerHTML`: a text that holds markup (a name the player typed)
stays text, so there is no escaping to forget. Do not put a text a player or a catalog wrote into `innerHTML`. Everything reads from the left edge (title, paragraphs, lists), never centred. A new modal reuses `ConfirmModal.js`
(`confirmModal`, `noticeModal`) or the news modal and its classes; it does not write its own text styles. The explanations behind a "?" live in
`src/shared/help-catalog/HelpCatalog.js` (figures are put in bold automatically; shared sentences are `FRAGMENTS`), a dépêche's text in `NewsDraftCatalog.js`.

**A flash message (toast) is one short sentence**, read before it goes away: never a long explanation, a list of conditions or a "how to". What takes longer to say goes behind its "?"
(`showFlashToast` in `flashToast.js`), which opens it in a modal the player reads at leisure. An unexpected error keeps its cause in the message.

**Never explain a gesture the screen already shows** (everywhere: dépêches, hints, toasts, tooltips): no "glissez les postes d'une priorité à l'autre", "limitez leur nombre avec −", "cliquez pour agrandir".
A handle, a − button or a button explains itself. Say what the player cannot see: what a choice causes, and where to go when the screen is not open. **The way to a screen is shown, not told**: a line `> administrator > work` in the
text draws the real buttons to press, icon and name copied from the page (`src/presentation/dom/shell/interfacePath.js`; a new button is one entry there), never "dans la section X du panneau". What stays: the
`aria-label`s (a screen reader has no picture), the controls page, and the tutorial when it teaches a gesture nothing on the screen shows (draw a road, right-click a building).

## What a player types, or another player sends, is text and never markup (XSS)

A profile name, a pseudo, a room or map name, a value read back from storage or the network: it reaches the page with `textContent`, `createElement`, `dataset`,
`replaceChildren`, or the `html` tagged template of `src/presentation/dom/shell/safeHtml.js` (values escaped by default, markup asked for with `raw()`), never concatenated
into `innerHTML`. Toasts go through `ToastNotifier.js`, which escapes (the library puts the message in innerHTML). A name follows `PlayerNamePolicy.js` on the form, on what
is read back, and on the multiplayer server (`isValidName`, which never trusts the client). The native platform is enough: no sanitizing library, because we never need
to render markup a player wrote. The barrier is `pnpm lint:security` (ESLint with `eslint-plugin-no-unsanitized`, `eslint.config.js`): it refuses an `innerHTML` given a value that
did not go through `html` / `escapeHtml`, and `deploy/front.sh` runs it before it builds and publishes. Regression tests: `tests/presentation/dom/shell/xssGuards.test.js`, `richText.test.js`.

## Keep the flow: no commands that make the user wait

The user is often away while a task runs; a command that stops for approval freezes the work. Change files with the Edit
and Write tools, never with `python3 - <<EOF`, `sed -i` or `cat >> file <<EOF`. Read files with Read, not `cat`/`sed`.
Run one simple command at a time (no `;`, `&&` or pipe chains that mix actions). Run the tests once the change is whole,
not after each small step. Never create a placeholder or empty file.

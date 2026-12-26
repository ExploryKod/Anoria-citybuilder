//! The rents of a small city, its costs shared by the rental value of the houses: the same figures as `tests/contexts/accounting/houseRent.regression.test.js`.
//! On demand, it needs the catalogs: `pnpm catalog:export`, then `cargo test -- --ignored`.

mod common;

use anoria_core::month_end_inputs::rentals;
use anoria_core::price::PriceCatalog;
use anoria_core::producer::Owner;
use anoria_core::world::{Building, World};
use common::*;
use serde_json::json;

#[test]
#[ignore = "needs the catalogs"]
fn the_owner_shares_its_costs_by_the_rental_value_of_the_houses() {
    let catalog = PriceCatalog::from_export(&catalogs()).expect("a catalog");
    let mut world = World::default();
    let mut rows = Vec::new();
    // The first is the owner's, who pays itself nothing and looks after its house. The last one is vacant: it pays nothing, and its upkeep is in the others' rents.
    for (id, kind, level, inhabitants) in [("a", "House-Mayor", 1, 6), ("b", "House-Blue", 1, 3), ("c", "House-Red", 2, 8), ("d", "House-Red", 1, 0)] {
        world.buildings.insert(id.to_owned(), Building { kind: kind.to_owned(), level, inhabitants, ..Building::default() });
        rows.push(json!({ "instanceId": id, "type": kind, "kind": "house" }));
    }
    let owner = Owner { id: "a".to_owned(), business_account: "entreprise:sci".to_owned(), rent_margin: 0.0, rent_yield: 0.08 };
    let rents = |cap| {
        let asked = rentals(&catalog, &rows, &world, Some(&owner), 0.5, cap, &Default::default()).expect("rents").expect("an owner");
        asked.tenants.iter().map(|tenant| (tenant.id.clone(), tenant.rent)).collect::<Vec<_>>()
    };
    let of = |b, c| vec![("b".to_owned(), b), ("c".to_owned(), c)];

    assert_eq!(rents(None), of(610, 1220));
    assert_eq!(rents(Some(0.04)), of(200, 400));
}

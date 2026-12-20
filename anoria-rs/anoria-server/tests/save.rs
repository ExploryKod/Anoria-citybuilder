//! The saved games: created, listed, written over, renamed, deleted, and only the account reaches them.

use anoria_server::store::{Store, name_of};

#[test]
fn a_saved_game_is_kept_changed_and_deleted_by_its_account_only() {
    let store = Store::open(":memory:").expect("a store");
    let token = store.login("demo", "demo").expect("read").expect("the demo account");
    assert!(store.resume("demo", &token).expect("read"));
    assert_eq!(store.login("demo", "another").expect("read"), None);
    assert_eq!(store.login("intrus", "demo").expect("read"), None);
    assert!(!store.resume("demo", "not the token").expect("read"));

    let first = store.create("demo", "Première", 3, r#"{"a":1}"#).expect("saved");
    let second = store.create("demo", "Seconde", 4, r#"{"a":2}"#).expect("saved");
    assert_ne!(first, second);
    assert_eq!(store.list("demo").expect("read").len(), 2);
    assert!(store.overwrite("demo", &first, 9, r#"{"a":3}"#).expect("written"));
    assert!(store.rename("demo", &first, "Autre nom").expect("renamed"));
    assert_eq!(store.read("demo", &first).expect("read").as_deref(), Some(r#"{"a":3}"#));
    assert_eq!(store.read("intrus", &first).expect("read"), None);
    assert!(!store.delete("intrus", &first).expect("refused"));
    assert!(store.delete("demo", &second).expect("deleted"));
    let left = store.list("demo").expect("read");
    assert_eq!((left.len(), left[0]["name"].as_str(), left[0]["turn"].as_i64()), (1, Some("Autre nom"), Some(9)));

    // Profiles: the default one at first, one per name, the account's own.
    assert_eq!(store.profiles("demo").expect("read"), ["Alekso"]);
    assert!(store.add_profile("demo", "Cléo").expect("written"));
    assert!(!store.add_profile("demo", "Cléo").expect("kept"));
    assert!(store.profiles("intrus").expect("read").is_empty());
    assert!(store.delete_profile("demo", "Cléo").expect("deleted"));

    assert_eq!(name_of("  Ma ville "), Some("Ma ville"));
    assert_eq!(name_of("   "), None);
    assert_eq!(name_of(&"x".repeat(61)), None);
}

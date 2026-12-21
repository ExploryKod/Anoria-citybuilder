//! The saved games: created, listed, written over, renamed, deleted, and only the account reaches them.

use anoria_server::store::{DEMO_PASSWORD, Store, name_of, password_matches};

#[test]
fn a_saved_game_is_kept_changed_and_deleted_by_its_account_only() {
    let store = Store::open(":memory:").expect("a store");
    let right = |pseudo: &str, password: &str| password_matches(password, store.password_hash(pseudo).expect("read").as_deref()).expect("checked");
    assert!(right("demo", DEMO_PASSWORD));
    assert!(!right("demo", "another"));
    assert!(!right("intrus", DEMO_PASSWORD));
    // Several players try the demonstration account at once: a new session does not close the others, and logging out closes one's own.
    let token = store.open_session("demo").expect("opened");
    let other = store.open_session("demo").expect("opened");
    assert_eq!(store.resume(&token).expect("read").as_deref(), Some("demo"));
    store.close_session(&token).expect("closed");
    assert_eq!(store.resume(&token).expect("read"), None);
    assert_eq!(store.resume(&other).expect("read").as_deref(), Some("demo"));
    assert_eq!(store.resume("not.a token").expect("read"), None);
    store.set_account("Cléo", "un long secret").expect("made");
    assert!(right("Cléo", "un long secret"));
    assert!(store.set_account("Cléo", "court").is_err());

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

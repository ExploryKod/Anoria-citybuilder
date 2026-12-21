//! The saved games: created, listed, written over, renamed, deleted, and only the account reaches them.

use anoria_server::store::{DEMO_PASSWORD, Store, limits_of, name_of, password_matches};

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
    let strong = "k7#Qv!2mZp9@Lr4$Xw8&Nd";
    store.set_account("Cléo", strong).expect("made");
    assert!(right("Cléo", strong));
    // Too short, or long but of letters alone.
    assert!(store.set_account("Cléo", "k7#Qv!2mZp9@").is_err());
    assert!(store.set_account("Cléo", "un long secret sans chiffre ni rien").is_err());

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

    // The room left is for all the accounts together; writing over a saved game gives its place back.
    let used = store.used().expect("counted");
    assert!(used > 0);
    assert!(!store.fits("demo", None, 1, used).expect("counted"));
    assert!(store.fits("demo", Some(&first), 7, used).expect("counted"));
    assert!(!store.fits("intrus", Some(&first), 7, used).expect("counted"));

    // Anyone's account is held tighter than one made for someone.
    let (demo, made) = (limits_of("demo"), limits_of("Cléo"));
    assert!(demo.saves < made.saves && demo.save_bytes < made.save_bytes && demo.message_bytes < made.message_bytes && demo.idle.is_some());

    assert_eq!(name_of("  Ma ville "), Some("Ma ville"));
    assert_eq!(name_of("   "), None);
    assert_eq!(name_of(&"x".repeat(61)), None);
}

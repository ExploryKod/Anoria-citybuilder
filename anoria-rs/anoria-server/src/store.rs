//! What the server keeps in SQLite: the account and its saved games. A saved game is the whole of what the player's browser holds of it: the
//! server keeps it as it is given, under a name and a uuid.

use argon2::{Argon2, PasswordHasher, PasswordVerifier};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};

/// The one account's pseudo and password.
const DEMO: &str = "demo";
/// The profile the account starts with.
const DEFAULT_PROFILE: &str = "Alekso";
/// The longest name a saved game takes, in characters.
const NAME_LENGTH: usize = 60;

pub struct Store(Connection);

fn failed(error: impl ToString) -> String {
    format!("the saves cannot be used: {}", error.to_string())
}

fn random<const N: usize>() -> Result<[u8; N], String> {
    let mut bytes = [0u8; N];
    getrandom::fill(&mut bytes).map_err(failed)?;
    Ok(bytes)
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn uuid() -> Result<String, String> {
    let mut bytes = random::<16>()?;
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    let text = hex(&bytes);
    Ok(format!("{}-{}-{}-{}-{}", &text[..8], &text[8..12], &text[12..16], &text[16..20], &text[20..]))
}

fn hashed(secret: &str) -> Result<String, String> {
    Ok(Argon2::default().hash_password(secret.as_bytes()).map_err(failed)?.to_string())
}

fn matches(secret: &str, hash: &str) -> bool {
    Argon2::default().verify_password(secret.as_bytes(), hash).is_ok()
}

/// A saved game's name as it is kept; none when it is empty or too long.
pub fn name_of(name: &str) -> Option<&str> {
    let name = name.trim();
    (!name.is_empty() && name.chars().count() <= NAME_LENGTH && !name.chars().any(char::is_control)).then_some(name)
}

impl Store {
    pub fn open(path: &str) -> Result<Self, String> {
        let connection = Connection::open(path).map_err(failed)?;
        connection
            .execute_batch(
                "PRAGMA journal_mode = WAL;
                 CREATE TABLE IF NOT EXISTS account (pseudo TEXT PRIMARY KEY, password TEXT NOT NULL, session TEXT);
                 CREATE TABLE IF NOT EXISTS save (id TEXT PRIMARY KEY, pseudo TEXT NOT NULL, name TEXT NOT NULL, turn INTEGER NOT NULL,
                     updated TEXT NOT NULL, data TEXT NOT NULL);
                 CREATE TABLE IF NOT EXISTS profile (pseudo TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY (pseudo, name));",
            )
            .map_err(failed)?;
        // While the game is being built there is one account and no sign-up. Its password is public: the server must stay reachable from
        // this machine only (`main.rs`) until accounts are real.
        let held: i64 = connection.query_row("SELECT COUNT(*) FROM account WHERE pseudo = ?1", [DEMO], |row| row.get(0)).map_err(failed)?;
        if held == 0 {
            connection.execute("INSERT INTO account (pseudo, password) VALUES (?1, ?2)", params![DEMO, hashed(DEMO)?]).map_err(failed)?;
        }
        connection
            .execute("INSERT INTO profile (pseudo, name) SELECT ?1, ?2 WHERE NOT EXISTS (SELECT 1 FROM profile WHERE pseudo = ?1)", [DEMO, DEFAULT_PROFILE])
            .map_err(failed)?;
        Ok(Self(connection))
    }

    /// Opens a session and gives its token; none for a wrong pseudo or password.
    pub fn login(&self, pseudo: &str, password: &str) -> Result<Option<String>, String> {
        if password.len() > 256 {
            return Ok(None);
        }
        let held: Option<String> = self
            .0
            .query_row("SELECT password FROM account WHERE pseudo = ?1", [pseudo], |row| row.get(0))
            .optional()
            .map_err(failed)?;
        if !held.is_some_and(|hash| matches(password, &hash)) {
            return Ok(None);
        }
        let token = hex(&random::<32>()?);
        self.0.execute("UPDATE account SET session = ?2 WHERE pseudo = ?1", params![pseudo, hashed(&token)?]).map_err(failed)?;
        Ok(Some(token))
    }

    /// Whether this token is the account's open session.
    pub fn resume(&self, pseudo: &str, token: &str) -> Result<bool, String> {
        let held: Option<Option<String>> = self
            .0
            .query_row("SELECT session FROM account WHERE pseudo = ?1", [pseudo], |row| row.get(0))
            .optional()
            .map_err(failed)?;
        Ok(held.flatten().is_some_and(|hash| matches(token, &hash)))
    }

    /// The players the account has made, by name.
    pub fn profiles(&self, pseudo: &str) -> Result<Vec<String>, String> {
        let mut query = self.0.prepare("SELECT name FROM profile WHERE pseudo = ?1 ORDER BY name").map_err(failed)?;
        let rows = query.query_map([pseudo], |row| row.get(0)).map_err(failed)?;
        rows.collect::<Result<_, _>>().map_err(failed)
    }

    /// A new profile; false when the account already has one of that name.
    pub fn add_profile(&self, pseudo: &str, name: &str) -> Result<bool, String> {
        let added = self.0.execute("INSERT OR IGNORE INTO profile (pseudo, name) VALUES (?1, ?2)", [pseudo, name]);
        Ok(added.map_err(failed)? == 1)
    }

    pub fn delete_profile(&self, pseudo: &str, name: &str) -> Result<bool, String> {
        Ok(self.0.execute("DELETE FROM profile WHERE pseudo = ?1 AND name = ?2", [pseudo, name]).map_err(failed)? == 1)
    }

    /// The account's saved games, the last written first, without what they hold.
    pub fn list(&self, pseudo: &str) -> Result<Vec<Value>, String> {
        let mut query = self
            .0
            .prepare("SELECT id, name, turn, updated FROM save WHERE pseudo = ?1 ORDER BY updated DESC, rowid DESC")
            .map_err(failed)?;
        let rows = query
            .query_map([pseudo], |row| {
                Ok(json!({ "id": row.get::<_, String>(0)?, "name": row.get::<_, String>(1)?, "turn": row.get::<_, i64>(2)?, "updated": row.get::<_, String>(3)? }))
            })
            .map_err(failed)?;
        rows.collect::<Result<_, _>>().map_err(failed)
    }

    /// A new saved game; returns its uuid.
    pub fn create(&self, pseudo: &str, name: &str, turn: i64, data: &str) -> Result<String, String> {
        let id = uuid()?;
        self.0
            .execute(
                "INSERT INTO save (id, pseudo, name, turn, updated, data) VALUES (?1, ?2, ?3, ?4, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), ?5)",
                params![id, pseudo, name, turn, data],
            )
            .map_err(failed)?;
        Ok(id)
    }

    /// What a saved game holds; none when the account has no such game.
    pub fn read(&self, pseudo: &str, id: &str) -> Result<Option<String>, String> {
        self.0
            .query_row("SELECT data FROM save WHERE id = ?1 AND pseudo = ?2", [id, pseudo], |row| row.get(0))
            .optional()
            .map_err(failed)
    }

    /// Writes over a saved game; false when the account has no such game.
    pub fn overwrite(&self, pseudo: &str, id: &str, turn: i64, data: &str) -> Result<bool, String> {
        let changed = self.0.execute(
            "UPDATE save SET turn = ?3, data = ?4, updated = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?1 AND pseudo = ?2",
            params![id, pseudo, turn, data],
        );
        Ok(changed.map_err(failed)? == 1)
    }

    pub fn rename(&self, pseudo: &str, id: &str, name: &str) -> Result<bool, String> {
        let changed = self.0.execute("UPDATE save SET name = ?3 WHERE id = ?1 AND pseudo = ?2", [id, pseudo, name]);
        Ok(changed.map_err(failed)? == 1)
    }

    pub fn delete(&self, pseudo: &str, id: &str) -> Result<bool, String> {
        Ok(self.0.execute("DELETE FROM save WHERE id = ?1 AND pseudo = ?2", [id, pseudo]).map_err(failed)? == 1)
    }
}

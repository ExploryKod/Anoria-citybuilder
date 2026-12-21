//! What the server keeps in SQLite: the accounts, their sessions and their saved games. A saved game is the whole of what the player's browser
//! holds of it: the server keeps it as it is given, under a name and a uuid. There is no sign-up: whoever runs the server makes the accounts
//! (`main.rs`, `account`), and one demonstration account is open to anyone who wants to try.

use std::sync::LazyLock;
use std::time::Duration;

use argon2::{Algorithm, Argon2, Params, PasswordHasher, PasswordVerifier, Version};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};

/// The demonstration account: its password is public, on purpose.
pub const DEMO: &str = "demo";
pub const DEMO_PASSWORD: &str = "demonstration@1234";
/// The profile an account starts with.
const DEFAULT_PROFILE: &str = "Alekso";
/// The longest name a saved game takes, in characters.
const NAME_LENGTH: usize = 60;
/// The longest pseudo, and the characters it takes: the rule of `PlayerNamePolicy.js`.
const PSEUDO_LENGTH: usize = 32;
/// The shortest password an account is given: with the four kinds of characters, what a password manager draws at random and no one types from memory.
const PASSWORD_LENGTH: usize = 20;

/// What one account may take of the machine.
pub struct Limits {
    /// The saved games it keeps at most.
    pub saves: usize,
    /// The player names it keeps at most.
    pub profiles: usize,
    /// The largest saved game it writes, in bytes.
    pub save_bytes: usize,
    /// The largest game it opens on the server, in bytes.
    pub message_bytes: usize,
    /// How long an open game may say nothing before it is closed (the player's game reconnects by itself at its next day); none: for ever.
    pub idle: Option<Duration>,
}

const MEGABYTE: usize = 1024 * 1024;
/// What all the saved games together may take of the disk. The database file is somewhat larger (its log, the accounts), and a copy of it as much again.
pub const TOTAL_SAVE_BYTES: usize = 2048 * MEGABYTE;

/// The demonstration account is anyone's: it is held tight. The others were made by whoever runs the server.
pub fn limits_of(pseudo: &str) -> Limits {
    if pseudo == DEMO {
        Limits { saves: 3, profiles: 5, save_bytes: 16 * MEGABYTE, message_bytes: 32 * MEGABYTE, idle: Some(Duration::from_secs(10 * 60)) }
    } else {
        Limits { saves: 20, profiles: 20, save_bytes: 64 * MEGABYTE, message_bytes: 256 * MEGABYTE, idle: None }
    }
}
/// The open sessions one account keeps, the oldest closed first.
const SESSIONS_PER_ACCOUNT: i64 = 50;
/// A session nothing has used for this long is over, in seconds.
const SESSION_IDLE_SECONDS: i64 = 30 * 24 * 60 * 60;

pub struct Store(Connection);

/// A pseudo as it is accepted; none when it breaks the rule.
fn pseudo_of(pseudo: &str) -> Option<&str> {
    let first = pseudo.chars().next()?;
    let allowed = |c: char| c.is_alphanumeric() || " ._'’-".contains(c);
    (first.is_alphanumeric() && pseudo.trim() == pseudo && pseudo.chars().count() <= PSEUDO_LENGTH && pseudo.chars().all(allowed)).then_some(pseudo)
}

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

/// A session's secret is 256 random bits, which no one can guess one after another: it is hashed at the least cost, being checked on every
/// request. A password is what a person chose, and keeps the full cost.
fn hashed_secret(secret: &str) -> Result<String, String> {
    let least = Params::new(8, 1, 1, None).map_err(failed)?;
    Ok(Argon2::new(Algorithm::Argon2id, Version::V0x13, least).hash_password(secret.as_bytes()).map_err(failed)?.to_string())
}

/// The cost is read from the hash.
fn matches(secret: &str, hash: &str) -> bool {
    Argon2::default().verify_password(secret.as_bytes(), hash).is_ok()
}

/// What an unknown pseudo is checked against, so that it takes as long as a wrong password and does not tell which accounts exist.
static NOBODY: LazyLock<Result<String, String>> = LazyLock::new(|| hashed("nobody"));

/// Whether `password` is the one of this hash; `None` for an unknown pseudo. Slow on purpose: not to be called while the store is held.
pub fn password_matches(password: &str, hash: Option<&str>) -> Result<bool, String> {
    Ok(match hash {
        Some(hash) => matches(password, hash),
        None => {
            matches(password, NOBODY.as_ref()?);
            false
        }
    })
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
                 CREATE TABLE IF NOT EXISTS account (pseudo TEXT PRIMARY KEY, password TEXT NOT NULL);
                 CREATE TABLE IF NOT EXISTS open_session (id TEXT PRIMARY KEY, pseudo TEXT NOT NULL, secret TEXT NOT NULL, used INTEGER NOT NULL);
                 CREATE TABLE IF NOT EXISTS save (id TEXT PRIMARY KEY, pseudo TEXT NOT NULL, name TEXT NOT NULL, turn INTEGER NOT NULL,
                     updated TEXT NOT NULL, data TEXT NOT NULL);
                 CREATE TABLE IF NOT EXISTS profile (pseudo TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY (pseudo, name));",
            )
            .map_err(failed)?;
        let store = Self(connection);
        if !password_matches(DEMO_PASSWORD, store.password_hash(DEMO)?.as_deref())? {
            store.write_account(DEMO, DEMO_PASSWORD)?;
        }
        Ok(store)
    }

    /// Makes an account, or gives an existing one a new password and closes its sessions.
    pub fn set_account(&self, pseudo: &str, password: &str) -> Result<(), String> {
        if pseudo_of(pseudo) != Some(pseudo) {
            return Err(format!("a pseudo is 1 to {PSEUDO_LENGTH} letters, digits, spaces or . _ ' - and starts with a letter or a digit"));
        }
        if pseudo == DEMO {
            return Err("the demonstration account is set by the server itself".to_owned());
        }
        let kinds: [fn(char) -> bool; 4] = [char::is_lowercase, char::is_uppercase, |c| c.is_ascii_digit(), |c| !c.is_alphanumeric()];
        if password.chars().count() < PASSWORD_LENGTH || password.len() > 256 || !kinds.iter().all(|kind| password.chars().any(kind)) {
            return Err(format!("a password of {PASSWORD_LENGTH} characters at least is needed, with lowercase and uppercase letters, digits and symbols (draw it in a password manager)"));
        }
        self.write_account(pseudo, password)
    }

    fn write_account(&self, pseudo: &str, password: &str) -> Result<(), String> {
        self.0
            .execute(
                "INSERT INTO account (pseudo, password) VALUES (?1, ?2) ON CONFLICT (pseudo) DO UPDATE SET password = ?2",
                params![pseudo, hashed(password)?],
            )
            .map_err(failed)?;
        self.0.execute("DELETE FROM open_session WHERE pseudo = ?1", [pseudo]).map_err(failed)?;
        self.0
            .execute("INSERT INTO profile (pseudo, name) SELECT ?1, ?2 WHERE NOT EXISTS (SELECT 1 FROM profile WHERE pseudo = ?1)", [pseudo, DEFAULT_PROFILE])
            .map_err(failed)?;
        Ok(())
    }

    /// The hash of the account's password; none for an unknown pseudo.
    pub fn password_hash(&self, pseudo: &str) -> Result<Option<String>, String> {
        self.0
            .query_row("SELECT password FROM account WHERE pseudo = ?1", [pseudo], |row| row.get(0))
            .optional()
            .map_err(failed)
    }

    /// Opens a session for an account whose password was checked, and gives its token.
    pub fn open_session(&self, pseudo: &str) -> Result<String, String> {
        // The token names its session, so that one secret only is checked when it comes back.
        let (id, secret) = (hex(&random::<16>()?), hex(&random::<32>()?));
        self.0
            .execute(
                "INSERT INTO open_session (id, pseudo, secret, used) VALUES (?1, ?2, ?3, CAST(strftime('%s', 'now') AS INTEGER))",
                params![id, pseudo, hashed_secret(&secret)?],
            )
            .map_err(failed)?;
        self.0
            .execute(
                "DELETE FROM open_session WHERE pseudo = ?1 AND rowid NOT IN (SELECT rowid FROM open_session WHERE pseudo = ?1 ORDER BY rowid DESC LIMIT ?2)",
                params![pseudo, SESSIONS_PER_ACCOUNT],
            )
            .map_err(failed)?;
        Ok(format!("{id}.{secret}"))
    }

    /// The account whose session this token opens, which this use keeps open; none for a token that is wrong, closed or left unused too long.
    pub fn resume(&self, token: &str) -> Result<Option<String>, String> {
        self.0
            .execute("DELETE FROM open_session WHERE used < CAST(strftime('%s', 'now') AS INTEGER) - ?1", [SESSION_IDLE_SECONDS])
            .map_err(failed)?;
        let Some((id, secret)) = token.split_once('.') else { return Ok(None) };
        let held: Option<(String, String)> = self
            .0
            .query_row("SELECT pseudo, secret FROM open_session WHERE id = ?1", [id], |row| Ok((row.get(0)?, row.get(1)?)))
            .optional()
            .map_err(failed)?;
        let Some((pseudo, hash)) = held else { return Ok(None) };
        if !matches(secret, &hash) {
            return Ok(None);
        }
        self.0.execute("UPDATE open_session SET used = CAST(strftime('%s', 'now') AS INTEGER) WHERE id = ?1", [id]).map_err(failed)?;
        Ok(Some(pseudo))
    }

    /// Ends the session this token opens.
    pub fn close_session(&self, token: &str) -> Result<(), String> {
        if self.resume(token)?.is_some()
            && let Some((id, _)) = token.split_once('.')
        {
            self.0.execute("DELETE FROM open_session WHERE id = ?1", [id]).map_err(failed)?;
        }
        Ok(())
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
            .prepare("SELECT id, name, turn, updated, length(CAST(data AS BLOB)) FROM save WHERE pseudo = ?1 ORDER BY updated DESC, rowid DESC")
            .map_err(failed)?;
        let rows = query
            .query_map([pseudo], |row| {
                Ok(json!({ "id": row.get::<_, String>(0)?, "name": row.get::<_, String>(1)?, "turn": row.get::<_, i64>(2)?, "updated": row.get::<_, String>(3)?, "size": row.get::<_, i64>(4)? }))
            })
            .map_err(failed)?;
        rows.collect::<Result<_, _>>().map_err(failed)
    }

    /// The bytes all the saved games of all the accounts hold.
    pub fn used(&self) -> Result<usize, String> {
        let bytes: i64 = self.0.query_row("SELECT COALESCE(SUM(length(CAST(data AS BLOB))), 0) FROM save", [], |row| row.get(0)).map_err(failed)?;
        usize::try_from(bytes).map_err(failed)
    }

    /// Whether `bytes` still fit under `total`, the account's saved game they would replace being given back.
    pub fn fits(&self, pseudo: &str, replaced: Option<&str>, bytes: usize, total: usize) -> Result<bool, String> {
        let back: i64 = match replaced {
            Some(id) => self
                .0
                .query_row("SELECT length(CAST(data AS BLOB)) FROM save WHERE id = ?1 AND pseudo = ?2", [id, pseudo], |row| row.get(0))
                .optional()
                .map_err(failed)?
                .unwrap_or(0),
            None => 0,
        };
        Ok(self.used()? - usize::try_from(back).map_err(failed)? + bytes <= total)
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

use crate::execution::{self, CreateTask, Task};
use crate::identity::{Identity, IdentityError};
use aes_gcm::{
    aead::{Aead, KeyInit, Payload},
    Aes256Gcm, Nonce,
};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{fs, path::Path};
use tauri::{AppHandle, Manager, State};
use tokio::sync::Mutex;
use uuid::Uuid;

type Result<T> = std::result::Result<T, IdentityError>;
const NONCE_LENGTH: usize = 12;
const REPLAY_LIMIT: usize = 20;

#[derive(Default)]
pub(crate) struct ReplayGate(Mutex<()>);

#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
pub(crate) enum Mutation {
    Create { task: CreateTask },
    Complete { id: Uuid },
}

#[derive(Serialize)]
pub(crate) struct Entry {
    sequence: String,
    mutation: Mutation,
    rejection: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Replay {
    acknowledged: Vec<Task>,
    pending: Vec<Entry>,
    waiting: bool,
}

struct Outbox {
    database: Connection,
    cipher: Aes256Gcm,
    scope: [u8; 32],
}

impl Outbox {
    fn open(directory: &Path, origin: &str, key: &[u8], owner: Uuid) -> Result<Self> {
        fs::create_dir_all(directory).map_err(storage_error)?;
        let database =
            Connection::open(directory.join("task-outbox.sqlite")).map_err(storage_error)?;
        database
            .execute_batch(
                "PRAGMA synchronous = FULL;
                 CREATE TABLE IF NOT EXISTS task_outbox (
                   sequence INTEGER PRIMARY KEY AUTOINCREMENT,
                   scope BLOB NOT NULL,
                   payload BLOB NOT NULL,
                   rejection TEXT
                 );
                 CREATE INDEX IF NOT EXISTS task_outbox_scope_sequence
                    ON task_outbox(scope, sequence);",
            )
            .map_err(storage_error)?;
        let scope = Sha256::new()
            .chain_update(b"almostflow.desktop.task-outbox.v1")
            .chain_update(origin.as_bytes())
            .chain_update(owner.as_bytes())
            .finalize()
            .into();
        let cipher = Aes256Gcm::new_from_slice(key).map_err(storage_error)?;
        Ok(Self {
            database,
            cipher,
            scope,
        })
    }

    fn insert(mut self, mutation: Mutation) -> Result<Entry> {
        let data = serde_json::to_vec(&mutation).map_err(storage_error)?;
        let mut nonce = [0u8; NONCE_LENGTH];
        getrandom::fill(&mut nonce).map_err(storage_error)?;
        let transaction = self.database.transaction().map_err(storage_error)?;
        transaction
            .execute(
                "INSERT INTO task_outbox (scope, payload) VALUES (?1, X'')",
                [self.scope.as_slice()],
            )
            .map_err(storage_error)?;
        let sequence = transaction.last_insert_rowid();
        let aad = record_identity(&self.scope, sequence);
        let encrypted = self
            .cipher
            .encrypt(
                &Nonce::from(nonce),
                Payload {
                    msg: &data,
                    aad: &aad,
                },
            )
            .map_err(storage_error)?;
        let mut payload = nonce.to_vec();
        payload.extend(encrypted);
        transaction
            .execute(
                "UPDATE task_outbox SET payload = ?1 WHERE sequence = ?2",
                params![payload, sequence],
            )
            .map_err(storage_error)?;
        transaction.commit().map_err(storage_error)?;
        Ok(Entry {
            sequence: sequence.to_string(),
            mutation,
            rejection: None,
        })
    }

    fn entries(&self) -> Result<Vec<Entry>> {
        let mut statement = self
            .database
            .prepare(
                "SELECT sequence, payload, rejection FROM task_outbox
             WHERE scope = ?1 ORDER BY sequence",
            )
            .map_err(storage_error)?;
        let rows = statement
            .query_map([self.scope.as_slice()], |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, Vec<u8>>(1)?,
                    row.get::<_, Option<String>>(2)?,
                ))
            })
            .map_err(storage_error)?;
        rows.map(|row| {
            let (sequence, payload, rejection) = row.map_err(storage_error)?;
            let (nonce, encrypted) = payload
                .split_at_checked(NONCE_LENGTH)
                .ok_or(IdentityError::OutboxStorage)?;
            let nonce: [u8; NONCE_LENGTH] = nonce.try_into().map_err(storage_error)?;
            let aad = record_identity(&self.scope, sequence);
            let data = self
                .cipher
                .decrypt(
                    &Nonce::from(nonce),
                    Payload {
                        msg: encrypted,
                        aad: &aad,
                    },
                )
                .map_err(storage_error)?;
            let mutation = serde_json::from_slice(&data).map_err(storage_error)?;
            Ok(Entry {
                sequence: sequence.to_string(),
                mutation,
                rejection,
            })
        })
        .collect()
    }

    fn reject(&self, sequence: &str, reason: &str) -> Result<()> {
        let sequence: i64 = sequence.parse().map_err(storage_error)?;
        self.database
            .execute(
                "UPDATE task_outbox SET rejection = ?3 WHERE scope = ?1 AND sequence = ?2",
                params![self.scope.as_slice(), sequence, reason],
            )
            .map_err(storage_error)?;
        Ok(())
    }

    fn remove_head(&self, sequence: &str, rejected: bool) -> Result<()> {
        let sequence: i64 = sequence.parse().map_err(|_| IdentityError::InvalidInput)?;
        let removed = self
            .database
            .execute(
                "DELETE FROM task_outbox
             WHERE scope = ?1 AND sequence = ?2
               AND sequence = (SELECT min(sequence) FROM task_outbox WHERE scope = ?1)
               AND (rejection IS NOT NULL) = ?3",
                params![self.scope.as_slice(), sequence, rejected],
            )
            .map_err(storage_error)?;
        if removed == 1 {
            Ok(())
        } else {
            Err(IdentityError::Conflict)
        }
    }
}

fn storage_error<T>(_: T) -> IdentityError {
    IdentityError::OutboxStorage
}

fn record_identity(scope: &[u8; 32], sequence: i64) -> [u8; 40] {
    let mut aad = [0; 40];
    aad[..32].copy_from_slice(scope);
    aad[32..].copy_from_slice(&sequence.to_be_bytes());
    aad
}

async fn with_outbox<T>(
    app: &AppHandle,
    identity: &Identity,
    owner: Uuid,
    action: impl FnOnce(Outbox) -> Result<T>,
) -> Result<T> {
    let directory = app.path().app_local_data_dir().map_err(storage_error)?;
    identity
        .with_outbox(owner, |origin, key| {
            action(Outbox::open(&directory, origin, key, owner)?)
        })
        .await
}

#[tauri::command]
pub(crate) async fn list_task_outbox(
    app: AppHandle,
    identity: State<'_, Identity>,
    owner: Uuid,
) -> Result<Vec<Entry>> {
    with_outbox(&app, &identity, owner, |outbox| outbox.entries()).await
}

#[tauri::command]
pub(crate) async fn queue_task_mutation(
    app: AppHandle,
    identity: State<'_, Identity>,
    owner: Uuid,
    mutation: Mutation,
) -> Result<Entry> {
    if matches!(&mutation, Mutation::Create { task } if !task.valid_title()) {
        return Err(IdentityError::InvalidInput);
    }
    with_outbox(&app, &identity, owner, |outbox| outbox.insert(mutation)).await
}

#[tauri::command]
pub(crate) async fn replay_task_outbox(
    app: AppHandle,
    identity: State<'_, Identity>,
    gate: State<'_, ReplayGate>,
    owner: Uuid,
) -> Result<Replay> {
    let _replay = gate.0.lock().await;
    let pending = with_outbox(&app, &identity, owner, |outbox| outbox.entries()).await?;
    let mut acknowledged = Vec::new();
    let mut waiting = false;
    for entry in pending.into_iter().take(REPLAY_LIMIT) {
        if entry.rejection.is_some() {
            break;
        }
        let response = match entry.mutation {
            Mutation::Create { task } => execution::create_task(&identity, owner, task).await,
            Mutation::Complete { id } => execution::complete_task(&identity, owner, id).await,
        };
        let reason = match response {
            Ok(task) => {
                with_outbox(&app, &identity, owner, |outbox| {
                    outbox.remove_head(&entry.sequence, false)
                })
                .await?;
                acknowledged.push(task);
                continue;
            }
            Err(IdentityError::Conflict) => "conflict",
            Err(IdentityError::NotFound) => "not_found",
            Err(IdentityError::InvalidInput) => "invalid_input",
            Err(IdentityError::Forbidden) => "forbidden",
            Err(
                IdentityError::Connection | IdentityError::RateLimited | IdentityError::Unavailable,
            ) => {
                waiting = true;
                break;
            }
            Err(error) => return Err(error),
        };
        with_outbox(&app, &identity, owner, |outbox| {
            outbox.reject(&entry.sequence, reason)
        })
        .await?;
        break;
    }
    let pending = with_outbox(&app, &identity, owner, |outbox| outbox.entries()).await?;
    Ok(Replay {
        acknowledged,
        pending,
        waiting,
    })
}

#[tauri::command]
pub(crate) async fn discard_task_mutation(
    app: AppHandle,
    identity: State<'_, Identity>,
    gate: State<'_, ReplayGate>,
    owner: Uuid,
    sequence: String,
) -> Result<()> {
    let _replay = gate.0.lock().await;
    with_outbox(&app, &identity, owner, |outbox| {
        outbox.remove_head(&sequence, true)
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn create() -> Mutation {
        serde_json::from_value(serde_json::json!({
            "kind": "create",
            "task": {
                "id": "592cfa96-9ce3-47b6-8f7e-27d702bbcdda",
                "title": "private task title",
                "projectId": null,
                "priority": "NORMAL"
            }
        }))
        .unwrap()
    }

    #[test]
    fn entries_survive_reopen_stay_account_scoped_and_require_explicit_discard() {
        let directory = tempfile::tempdir().unwrap();
        let key = [7; 32];
        let first = Uuid::from_u128(1);
        let second = Uuid::from_u128(2);
        let added = Outbox::open(directory.path(), "https://api.example.test", &key, first)
            .unwrap()
            .insert(create())
            .unwrap();
        let later = Outbox::open(directory.path(), "https://api.example.test", &key, first)
            .unwrap()
            .insert(Mutation::Complete {
                id: Uuid::from_u128(3),
            })
            .unwrap();
        let file = fs::read(directory.path().join("task-outbox.sqlite")).unwrap();
        assert!(!file
            .windows(b"private task title".len())
            .any(|window| window == b"private task title"));
        assert!(
            Outbox::open(directory.path(), "https://api.example.test", &key, second)
                .unwrap()
                .entries()
                .unwrap()
                .is_empty()
        );

        let reopened =
            Outbox::open(directory.path(), "https://api.example.test", &key, first).unwrap();
        let entries = reopened.entries().unwrap();
        let wrong_key = Outbox::open(
            directory.path(),
            "https://api.example.test",
            &[7; 32],
            first,
        )
        .unwrap();
        assert!(matches!(
            wrong_key.entries(),
            Err(IdentityError::OutboxStorage)
        ));
        let other_origin =
            Outbox::open(directory.path(), "https://other.example.test", &key, first).unwrap();
        assert!(other_origin.entries().unwrap().is_empty());
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].sequence, added.sequence);
        assert_eq!(entries[1].sequence, later.sequence);
        assert!(reopened.remove_head(&added.sequence, true).is_err());
        reopened.reject(&added.sequence, "conflict").unwrap();
        drop(reopened);
        let reopened =
            Outbox::open(directory.path(), "https://api.example.test", &key, first).unwrap();
        assert_eq!(
            reopened.entries().unwrap()[0].rejection.as_deref(),
            Some("conflict")
        );
        assert!(reopened.remove_head(&later.sequence, false).is_err());
        reopened.remove_head(&added.sequence, true).unwrap();
        reopened.remove_head(&later.sequence, false).unwrap();
        assert!(reopened.entries().unwrap().is_empty());
    }

    #[test]
    fn encrypted_payload_is_bound_to_its_position() {
        let directory = tempfile::tempdir().unwrap();
        let key = [8; 32];
        let owner = Uuid::from_u128(1);
        for _ in 0..2 {
            Outbox::open(directory.path(), "https://api.example.test", &key, owner)
                .unwrap()
                .insert(create())
                .unwrap();
        }
        let outbox =
            Outbox::open(directory.path(), "https://api.example.test", &key, owner).unwrap();
        outbox.database.execute(
            "UPDATE task_outbox SET payload = (SELECT payload FROM task_outbox WHERE sequence = 1)
             WHERE sequence = 2",
            [],
        ).unwrap();
        assert!(matches!(
            outbox.entries(),
            Err(IdentityError::OutboxStorage)
        ));
    }
}

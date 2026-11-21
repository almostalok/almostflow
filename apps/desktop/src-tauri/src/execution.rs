use crate::identity::{Identity, IdentityError};
use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tauri::State;
use uuid::Uuid;

type Result<T> = std::result::Result<T, IdentityError>;

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ExecutionPage<T> {
    items: Vec<T>,
    next_cursor: Option<String>,
}

#[derive(Deserialize, Serialize)]
pub(crate) struct Project {
    id: Uuid,
    title: String,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Task {
    id: Uuid,
    title: String,
    project_id: Option<Uuid>,
    priority: Priority,
    status: TaskStatus,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
enum Priority {
    Low,
    Normal,
    High,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
enum TaskStatus {
    Open,
    Completed,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct CreateTask {
    id: Uuid,
    title: String,
    project_id: Option<Uuid>,
    priority: Priority,
}

impl CreateTask {
    pub(crate) fn valid_title(&self) -> bool {
        !self.title.trim().is_empty() && self.title.encode_utf16().count() <= 200
    }
}

#[tauri::command]
pub(crate) async fn list_tasks(
    identity: State<'_, Identity>,
    owner: Uuid,
    cursor: Option<String>,
) -> Result<ExecutionPage<Task>> {
    identity
        .execution(
            Method::GET,
            "v1/tasks",
            cursor.as_deref(),
            Some(owner),
            None,
        )
        .await
}

#[tauri::command]
pub(crate) async fn list_projects(
    identity: State<'_, Identity>,
    owner: Uuid,
    cursor: Option<String>,
) -> Result<ExecutionPage<Project>> {
    identity
        .execution(
            Method::GET,
            "v1/projects",
            cursor.as_deref(),
            Some(owner),
            None,
        )
        .await
}

pub(crate) async fn create_task(
    identity: &Identity,
    owner: Uuid,
    task: CreateTask,
) -> Result<Task> {
    identity
        .execution(
            Method::POST,
            "v1/tasks",
            None,
            Some(owner),
            Some(json!({
                "id": task.id,
                "title": task.title,
                "projectId": task.project_id,
                "priority": task.priority,
            })),
        )
        .await
}

pub(crate) async fn complete_task(identity: &Identity, owner: Uuid, id: Uuid) -> Result<Task> {
    identity
        .execution(
            Method::POST,
            &format!("v1/tasks/{id}/complete"),
            None,
            Some(owner),
            None,
        )
        .await
}

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod execution;
mod google;
mod identity;
mod outbox;

use tauri::Manager;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(
            tauri_plugin_opener::Builder::new()
                .open_js_links_on_click(false)
                .build(),
        )
        .manage(identity::Identity::new())
        .manage(outbox::ReplayGate::default())
        .setup(|app| {
            google::setup(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            identity::restore_identity,
            identity::authenticate_identity,
            identity::update_identity,
            identity::logout_identity,
            google::google_identity_available,
            google::authenticate_google,
            google::cancel_google_identity,
            execution::list_tasks,
            execution::list_projects,
            outbox::list_task_outbox,
            outbox::queue_task_mutation,
            outbox::replay_task_outbox,
            outbox::discard_task_mutation,
        ])
        .run(tauri::generate_context!())
        .expect("failed to run almostflow desktop");
}

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod identity;

use tauri::Manager;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .manage(identity::Identity::new())
        .invoke_handler(tauri::generate_handler![
            identity::restore_identity,
            identity::authenticate_identity,
            identity::update_identity,
            identity::logout_identity,
        ])
        .run(tauri::generate_context!())
        .expect("failed to run almostflow desktop");
}

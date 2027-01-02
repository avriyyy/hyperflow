#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod download;
mod engine;
mod update;
mod window;

use tauri::Manager;

fn main() {
    let context = tauri::generate_context!();
    let mcp = std::env::args().nth(1).as_deref() == Some("mcp");
    let place = engine::place(context.package_info());
    if mcp {
        std::process::exit(engine::mcp(&place));
    }

    let app = tauri::Builder::default()
        // First, so a second start only shows the window that is there.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| window::show(app)))
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(move |app| {
            update::watch(app.handle());
            window::open(app.handle())?;
            app.manage(engine::Engine::start(app.handle().clone(), place));
            Ok(())
        })
        .build(context)
        .expect("the window system did not start");

    app.run(|app, event| {
        if let tauri::RunEvent::Exit = event {
            app.state::<engine::Engine>().stop();
        }
    });
}

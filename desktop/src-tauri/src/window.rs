//! One window. It shows the page of the engine and nothing else: every other address opens in the
//! browser of the person.
use std::{
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    time::Duration,
};

use tauri::{
    webview::{Cookie, DownloadEvent, NewWindowResponse, PageLoadEvent, WebviewWindowBuilder},
    window::Color,
    AppHandle, Manager, Theme, Url, WebviewUrl, WindowEvent,
};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_window_state::{AppHandleExt, StateFlags};

use crate::engine::Engine;

const NAME: &str = "main";

/// Behind the pages, the same as --w-bg there.
const DAY: Color = Color(0xf3, 0xf2, 0xf5, 0xff);
const NIGHT: Color = Color(0x18, 0x18, 0x1b, 0xff);

/// Where the engine answers, and the page to come back to after it fell over.
#[derive(Default)]
struct Home {
    origin: Mutex<Option<String>>,
    last: Mutex<Option<String>>,
    door: Mutex<Option<Url>>,
    cookie: Mutex<Option<Cookie<'static>>>,
    renderer_failed: AtomicBool,
}

/// The theme from last time, so the window has its color before there is a page.
fn look(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("theme"))
}

pub fn wears(app: &AppHandle, theme: &str) {
    if let (Some(to), true) = (look(app), ["Light", "Dark", "System"].contains(&theme)) {
        let _ = to.parent().map(std::fs::create_dir_all);
        let _ = std::fs::write(to, theme);
    }
}

pub fn open(app: &AppHandle) -> tauri::Result<()> {
    let theme = look(app).and_then(|f| std::fs::read_to_string(f).ok()).filter(|t| t == "Dark" || t == "System").unwrap_or_else(|| "Light".into());
    // A test of the installed app begins on the page it wants to see.
    app.manage(Home { last: Mutex::new(std::env::var("HYPERFLOW_START").ok()), ..Home::default() });
    let (a, b, c) = (app.clone(), app.clone(), app.clone());
    let window = WebviewWindowBuilder::new(app, NAME, WebviewUrl::App("index.html".into()))
        .title("Hyperflow")
        .initialization_script(format!("window.__HYPERFLOW_THEME__='{theme}'"))
        .background_color(if theme == "Dark" { NIGHT } else { DAY })
        .inner_size(1360.0, 860.0)
        .min_inner_size(420.0, 480.0)
        // The OS normally cascades new windows. Even a window sized to the
        // work area can then slip behind the Windows taskbar.
        .center()
        .prevent_overflow_with_margin(tauri::LogicalSize::new(24.0, 24.0))
        // Files are dropped on the page, which knows where they go.
        .disable_drag_drop_handler()
        .on_navigation(move |url| stays(&a, url))
        .on_page_load(|w, event| {
            if matches!(event.event(), PageLoadEvent::Finished) && is_workspace(w.app_handle(), event.url()) {
                crate::update::tell(w.app_handle());
            }
        })
        .on_new_window(move |url, _| {
            if url.scheme() == "hyperflow" {
                asks(&b, &url);
            } else {
                outside(&b, &url);
            }
            NewWindowResponse::Deny
        })
        .on_download(move |_, event| {
            if let DownloadEvent::Requested { destination, .. } = event {
                let name = destination.file_name().map(PathBuf::from).unwrap_or_else(|| "Hyperflow".into());
                if let Ok(dir) = c.path().download_dir() {
                    *destination = free(&dir, &name);
                }
            }
            true
        })
        .build()?;
    if theme == "System" && matches!(window.theme(), Ok(Theme::Dark)) {
        let _ = window.set_background_color(Some(NIGHT));
    }

    #[cfg(target_os = "linux")]
    pinch(&window)?;
    let own = app.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            // What was typed in the last second is still in the page. It sends that when it hears
            // that it goes away.
            api.prevent_close();
            if !crate::update::installing(&own) {
                leave(&own, false);
            }
        }
    });
    Ok(())
}

/// Lets the page send what is left, then ends the app or starts it anew.
pub fn leave(app: &AppHandle, again: bool) {
    static LEAVING: AtomicBool = AtomicBool::new(false);
    if LEAVING.swap(true, Ordering::SeqCst) {
        return;
    }
    run(app, "dispatchEvent(new Event('pagehide'))");
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(500));
        app.state::<Engine>().stop();
        let _ = app.save_window_state(StateFlags::all());
        if again {
            app.restart()
        } else {
            app.exit(0)
        }
    });
}

pub fn run(app: &AppHandle, script: &str) {
    if let Some(w) = app.get_webview_window(NAME) {
        let _ = w.eval(script);
    }
}

fn is_workspace(app: &AppHandle, url: &Url) -> bool {
    app.state::<Home>().origin.lock().unwrap().as_deref() == Some(&url.origin().ascii_serialization())
}

/// The page can ask the shell for these, and for nothing else.
fn asks(app: &AppHandle, url: &Url) {
    match url.host_str() {
        Some("updates") => {
            let Some(w) = app.get_webview_window(NAME) else { return };
            if w.url().is_ok_and(|current| is_workspace(app, &current)) {
                crate::update::request(app, url.path());
            }
        }
        Some("again") => {
            let home = app.state::<Home>();
            if home.renderer_failed.swap(false, Ordering::Relaxed) {
                if let (Some(window), Some(door)) = (app.get_webview_window(NAME), home.door.lock().unwrap().clone()) {
                    let mut door = door;
                    if let Some(last) = home.last.lock().unwrap().as_deref() {
                        door.query_pairs_mut().append_pair("next", last);
                    }
                    let _ = window.navigate(door);
                }
            } else {
                app.state::<Engine>().again();
            }
        }
        Some("reconnect") => {
            let Some(webview) = app.get_webview_window(NAME) else { return };
            let home = app.state::<Home>();
            let current = webview.url().ok().map(|url| url.origin().ascii_serialization());
            if current.is_none() || current.as_ref() != home.origin.lock().unwrap().as_ref() { return }
            let cookie = home.cookie.lock().unwrap().clone();
            let ok = cookie.is_some_and(|value| webview.set_cookie(value).is_ok());
            let _ = webview.eval(format!("window.dispatchEvent(new CustomEvent('hyperflow:window-session',{{detail:{ok}}}))"));
        }

        _ => {}
    }
}

pub fn show(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(NAME) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

fn is_own(url: &Url) -> bool {
    // The pages inside the app. Windows gives them an address of http.
    url.scheme() == "tauri" || url.host_str() == Some("tauri.localhost")
}

fn stays(app: &AppHandle, url: &Url) -> bool {
    match url.scheme() {
        "about" | "blob" | "data" => return true,
        "hyperflow" => {
            asks(app, url);
            return false;
        }
        _ if is_own(url) => return true,
        _ => {}
    }
    let home = app.state::<Home>();
    let ours = home.origin.lock().unwrap().as_deref() == Some(&url.origin().ascii_serialization());
    if ours {
        return true;
    }
    outside(app, url);
    false
}

fn outside(app: &AppHandle, url: &Url) {
    let to = url.to_string();
    if ["http", "https", "mailto"].contains(&url.scheme()) {
        let _ = app.opener().open_url(to, None::<&str>);
    }
}

/// Path, question and anchor of an address.
fn rest(url: &Url) -> &str {
    let whole = url.as_str();
    let after = whole.find("://").map_or(0, |n| n + 3);
    whole[after..].find('/').map_or("/", |n| &whole[after + n..])
}

pub fn go(app: &AppHandle, mut url: Url, cookie: Option<&str>) {
    let home = app.state::<Home>();
    *home.door.lock().unwrap() = Some(url.clone());
    *home.cookie.lock().unwrap() = cookie
        .and_then(|value| Cookie::parse(value.to_owned()).ok())
        .map(|mut cookie| {
            if let Some(host) = url.host_str() { cookie.set_domain(host.to_owned()); }
            cookie
        });
    *home.origin.lock().unwrap() = Some(url.origin().ascii_serialization());
    if let Some(last) = home.last.lock().unwrap().clone() {
        url.query_pairs_mut().append_pair("next", &last);
    }
    if let Some(w) = app.get_webview_window(NAME) {
        let _ = w.navigate(url);
    }
}

pub fn starting(app: &AppHandle) {
    local(app, "")
}

pub fn trouble(app: &AppHandle, words: &str) {
    local(app, words)
}

fn local(app: &AppHandle, words: &str) {
    let Some(w) = app.get_webview_window(NAME) else { return };
    let base = if cfg!(windows) { "http://tauri.localhost/index.html" } else { "tauri://localhost/index.html" };
    // Back to the same page afterwards.
    if let Ok(now) = w.url() {
        let home = app.state::<Home>();
        if home.origin.lock().unwrap().as_deref() == Some(&now.origin().ascii_serialization()) {
            *home.last.lock().unwrap() = Some(rest(&now).into());
        }
    }
    let mut url: Url = base.parse().expect("a fixed address");
    if !words.is_empty() {
        url.set_fragment(Some(words));
    }
    let _ = w.navigate(url);
}

/// The first name that is free: report.docx, report (2).docx …
fn free(dir: &Path, name: &Path) -> PathBuf {
    let (stem, ext) = (name.file_stem().unwrap_or_default().to_string_lossy(), name.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default());
    let mut to = dir.join(name);
    for n in 2..1000 {
        if !to.exists() {
            break;
        }
        to = dir.join(format!("{stem} ({n}){ext}"));
    }
    to
}

/// WebKitGTK enlarges the whole page when two fingers spread, and does not tell the page. The page
/// gets the pinch instead and gives it to the canvas under the fingers: src/work/pinch.ts.
#[cfg(target_os = "linux")]
fn pinch(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    use gtk::prelude::*;
    use std::{cell::Cell, rc::Rc, time::Instant};
    use webkit2gtk::WebViewExt;

    let page = window.clone();
    window.with_webview(move |view| {
        let shell = page.clone();
        let last_crash = Cell::new(None::<Instant>);
        view.inner().connect_web_process_terminated(move |_, _| {
            let recent = last_crash.replace(Some(Instant::now())).is_some_and(|at| at.elapsed() < Duration::from_secs(15));
            let window = shell.clone();
            gtk::glib::idle_add_local_once(move || {
                let app = window.app_handle();
                if recent {
                    app.state::<Home>().renderer_failed.store(true, Ordering::Relaxed);
                    trouble(app, "Hyperflow's window closed unexpectedly. Try again to reopen it.");
                } else {
                    let home = app.state::<Home>();
                    let door = home.door.lock().unwrap().clone();
                    if let Some(mut door) = door {
                        if let Ok(current) = window.url() {
                            if current.origin() == door.origin() && current.path().starts_with("/app") {
                                door.query_pairs_mut().append_pair("next", rest(&current));
                            }
                        }
                        let _ = window.navigate(door);
                    }
                }
            });
        });
        // Claim the sequence on the parent before it reaches WebKit's page zoom.
        let Some(parent) = view.inner().parent() else { return };
        let zoom = gtk::GestureZoom::new(&parent);
        zoom.set_propagation_phase(gtk::PropagationPhase::Capture);
        let last = Rc::new(Cell::new(1.0));
        let first = last.clone();
        zoom.connect_begin(move |gesture, _| {
            first.set(1.0);
            gesture.set_state(gtk::EventSequenceState::Claimed);
        });
        zoom.connect_scale_changed(move |zoom, scale| {
            if let Some((x, y)) = zoom.bounding_box_center() {
                let by = scale / last.replace(scale);
                let _ = page.eval(format!("window.hyperflowPinch?.({by},{x},{y})"));
            }
        });
        // GTK holds only a weak reference to the controller.
        parent.connect_destroy(move |_| { let _ = &zoom; });
    })
}


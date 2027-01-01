//! The engine is a Node process: the same server as on the web, for one person. It lives exactly
//! as long as its standard input is open, so it can never be left behind.
use std::{
    io::{BufRead, BufReader},
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::{Arc, Condvar, Mutex},
    time::{Duration, Instant},
};

use tauri::{AppHandle, Manager, PackageInfo};

use crate::window;

pub struct Place {
    node: PathBuf,
    app: PathBuf,
}

pub fn place(package: &PackageInfo) -> Place {
    let dir = std::env::var_os("HYPERFLOW_ENGINE").map(PathBuf::from).unwrap_or_else(|| {
        tauri::utils::platform::resource_dir(package, &tauri::Env::default()).unwrap_or_default().join("engine")
    });
    Place {
        node: dir.join(if cfg!(windows) { "node.exe" } else { "node" }),
        app: dir.join("app"),
    }
}

/// What agents start to reach the app. An AppImage is somewhere else at every start, so they get its own path.
fn myself() -> Option<PathBuf> {
    std::env::var_os("APPIMAGE").map(PathBuf::from).or_else(|| std::env::current_exe().ok())
}

fn node(place: &Place, script: &str) -> Command {
    let mut c = Command::new(&place.node);
    c.arg(place.app.join(script));
    // A program without a window of its own keeps the terminal of Windows open for these.
    if !cfg!(windows) {
        if let Some(me) = myself() {
            c.env("HYPERFLOW_COMMAND", me);
        }
    }
    c
}

pub fn mcp(place: &Place) -> i32 {
    match node(place, "engine/mcp.mjs").arg("mcp").status() {
        Ok(s) => s.code().unwrap_or(1),
        Err(e) => {
            eprintln!("Hyperflow could not start its engine: {e}");
            1
        }
    }
}

#[derive(Default)]
struct State {
    child: Option<Child>,
    leaving: bool,
    again: bool,
}

#[derive(Clone)]
pub struct Engine(Arc<(Mutex<State>, Condvar)>);

impl Engine {
    pub fn start(app: AppHandle, place: Place) -> Self {
        let engine = Self(Arc::default());
        let own = engine.clone();
        std::thread::spawn(move || own.keep(app, place));
        engine
    }

    /// Runs the engine, and once more when it falls over.
    fn keep(&self, app: AppHandle, place: Place) {
        let mut falls: Vec<Instant> = vec![];
        let mut busy_since: Option<Instant> = None;
        loop {
            let end = self.once(&app, &place);
            if self.0 .0.lock().unwrap().leaving {
                return;
            }
            let trouble = match end {
                // The one from a moment ago is still writing its last things.
                End::Another => {
                    let since = *busy_since.get_or_insert_with(Instant::now);
                    if since.elapsed() < Duration::from_secs(12) {
                        std::thread::sleep(Duration::from_millis(300));
                        continue;
                    }
                    "Hyperflow is running already, without a window. Restart the computer if this stays.".into()
                }
                End::Trouble(words) => words,
                End::Fell => {
                    falls.retain(|t| t.elapsed() < Duration::from_secs(60));
                    falls.push(Instant::now());
                    if falls.len() < 3 {
                        window::starting(&app);
                        continue;
                    }
                    "Hyperflow stopped several times in a row. Your files are safe.".into()
                }
            };
            window::trouble(&app, &trouble);
            // Until the person presses Try again.
            let (state, bell) = &*self.0;
            let mut s = state.lock().unwrap();
            while !s.again && !s.leaving {
                s = bell.wait(s).unwrap();
            }
            if s.leaving {
                return;
            }
            s.again = false;
            drop(s);
            (falls, busy_since) = (vec![], None);
            window::starting(&app);
        }
    }

    fn once(&self, app: &AppHandle, place: &Place) -> End {
        let mut c = node(place, "engine/main.mjs");
        c.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
        if let Ok(dir) = app.path().document_dir() {
            c.env("HYPERFLOW_DOCUMENTS", dir);
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            c.creation_flags(0x0800_0000); // no terminal beside the window
        }
        let mut child = match c.spawn() {
            Ok(c) => c,
            Err(e) => return End::Trouble(format!("A part of Hyperflow is missing. Install it again. ({e})")),
        };
        let lines = BufReader::new(child.stdout.take().expect("piped"));
        {
            let mut s = self.0 .0.lock().unwrap();
            if s.leaving {
                drop(child.stdin.take());
                return End::Fell;
            }
            s.child = Some(child);
        }
        let mut end = End::Fell;
        for line in lines.lines().map_while(Result::ok) {
            let Ok(said) = serde_json::from_str::<serde_json::Value>(&line) else { continue };
            if let Some(theme) = said["theme"].as_str() {
                window::wears(app, theme);
            }
            if let Some(url) = said["open"].as_str().and_then(|u| u.parse().ok()) {
                window::go(app, url, said["windowCookie"].as_str());
            } else if said["front"] == true {
                window::show(app);
            } else if said["runs"] == true {
                end = End::Another;
            } else if let Some(words) = said["trouble"].as_str() {
                end = End::Trouble(words.into());
            }
        }
        let child = self.0 .0.lock().unwrap().child.take();
        if let Some(mut c) = child {
            drop(c.stdin.take());
            let _ = c.wait();
        }
        end
    }

    pub fn again(&self) {
        self.0 .0.lock().unwrap().again = true;
        self.0 .1.notify_all();
    }

    /// Closes its standard input and gives it a moment to write down what is left.
    pub fn stop(&self) {
        let child = {
            let mut s = self.0 .0.lock().unwrap();
            s.leaving = true;
            s.child.take()
        };
        self.0 .1.notify_all();
        let Some(mut c) = child else { return };
        drop(c.stdin.take());
        let until = Instant::now() + Duration::from_secs(5);
        while Instant::now() < until {
            if !matches!(c.try_wait(), Ok(None)) {
                return;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        let _ = c.kill();
    }
}

enum End {
    Another,
    Trouble(String),
    Fell,
}

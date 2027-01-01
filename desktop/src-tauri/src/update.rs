//! The running bundle determines which signed package we accept. The webview
//! can request a check or install, but never supplies a URL, key or package.
use serde_json::{json, Value};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{
    utils::{config::BundleType, platform::bundle_type},
    AppHandle, Manager,
};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::window;

const REPOSITORY: &str = "https://github.com/avriyyy/hyperflow/releases/download";
const INTERVAL: Duration = Duration::from_secs(6 * 3600);
const RETRY: Duration = Duration::from_secs(15 * 60);
const CANCELLED: &str = "cancelled";

fn target(bundle: Option<BundleType>, arch: &str) -> Option<(&'static str, &'static str)> {
    Some(match (bundle?, arch) {
        (BundleType::Deb, "x86_64") => ("linux-x86_64-deb", "_amd64.deb"),
        (BundleType::Rpm, "x86_64") => ("linux-x86_64-rpm", "-1.x86_64.rpm"),
        (BundleType::AppImage, "x86_64") => ("linux-x86_64-appimage", "_amd64.AppImage"),
        (BundleType::Nsis, "x86_64") => ("windows-x86_64-nsis", "_x64-setup.exe"),
        (BundleType::App, "x86_64") => ("darwin-x86_64-app", "_x64.app.tar.gz"),
        (BundleType::App, "aarch64") => ("darwin-aarch64-app", "_aarch64.app.tar.gz"),
        _ => return None,
    })
}

fn expected_url(version: &str, suffix: &str) -> Option<String> {
    if version.split('.').count() != 3
        || !version
            .split('.')
            .all(|n| n.parse::<u32>().is_ok() && n.bytes().all(|b| b.is_ascii_digit()))
    {
        return None;
    }
    let sep = if suffix.starts_with('-') { '-' } else { '_' };
    Some(format!("{REPOSITORY}/v{version}/Hyperflow{sep}{version}{suffix}"))
}

struct News {
    session: String,
    automatic: bool,
    next: Instant,
    checking: bool,
    found: Option<Update>,
    view: Value,
}

type State = Mutex<News>;

fn preference(app: &AppHandle) -> Option<std::path::PathBuf> {
    Some(app.path().app_config_dir().ok()?.join("manual-updates"))
}

pub fn watch(app: &AppHandle) {
    let supported = target(bundle_type(), std::env::consts::ARCH).is_some();
    let automatic = !preference(app).is_some_and(|p| p.exists());
    app.manage(Mutex::new(News {
        session: uuid::Uuid::new_v4().to_string(),
        automatic,
        next: Instant::now() + Duration::from_secs(20),
        checking: false,
        found: None,
        view: json!({"state": if supported { "idle" } else { "unsupported" }}),
    }));
    if !supported {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(20));
        check(&app, false);
    });
}

// Restoring a tab or changing pages must not lose the progress of an update.
pub fn tell(app: &AppHandle) {
    let (data, session) = {
        let state = app.state::<State>();
        let news = state.lock().unwrap();
        let mut view = news.view.clone();
        view["automatic"] = json!(news.automatic);
        view["checking"] = json!(news.checking);
        (view, news.session.clone())
    };
    window::run(
        app,
        &format!("window.hyperflowUpdate=Object.assign({data},{{send:action=>{{location.href='hyperflow://updates/{session}/'+action}}}});dispatchEvent(new Event('hyperflow:update'))"),
    );
}

pub fn installing(app: &AppHandle) -> bool {
    app.state::<State>().lock().unwrap().view["state"] == "installing"
}

pub fn request(app: &AppHandle, path: &str) {
    let Some((token, action)) = path.trim_start_matches('/').split_once('/') else {
        return;
    };
    let state = app.state::<State>();
    if state.lock().unwrap().session != token {
        return;
    }
    match action {
        "check" => check(app, true),
        "enable" | "disable" => {
            let enabled = action == "enable";
            if let Some(path) = preference(app) {
                let saved = if enabled {
                    !path.exists() || std::fs::remove_file(&path).is_ok()
                } else {
                    std::fs::create_dir_all(path.parent().unwrap())
                        .and_then(|_| std::fs::write(&path, ""))
                        .is_ok()
                };
                if saved {
                    state.lock().unwrap().automatic = enabled;
                }
            }
            tell(app);
            if enabled {
                check(app, false);
            }
        }
        _ => {
            if let Some(version) = action.strip_prefix("install/") {
                install(app, version);
            }
        }
    }
}

fn check(app: &AppHandle, manual: bool) {
    let Some((platform, suffix)) = target(bundle_type(), std::env::consts::ARCH) else {
        return;
    };
    {
        let state = app.state::<State>();
        let mut news = state.lock().unwrap();
        if !manual && (!news.automatic || Instant::now() < news.next) {
            return;
        }
        if news.checking || news.view["state"] == "loading" || news.view["state"] == "installing" {
            return;
        }
        news.checking = true;
    }
    tell(app);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let result = async {
            let builder = app.updater_builder().target(platform).timeout(Duration::from_secs(20));
            #[cfg(windows)]
            let builder = {
                let own = app.clone();
                builder.on_before_exit(move || {
                    // The installer must be able to replace the bundled Node executable.
                    own.state::<crate::engine::Engine>().stop();
                    own.cleanup_before_exit();
                })
            };
            builder.build()?.check().await
        }
        .await;
        {
            let state = app.state::<State>();
            let mut news = state.lock().unwrap();
            news.checking = false;
            news.next = Instant::now() + INTERVAL;
            match result {
                Ok(Some(mut item))
                    if expected_url(&item.version, suffix).as_deref() == Some(item.download_url.as_str()) =>
                {
                    item.timeout = Some(Duration::from_secs(900));
                    news.view = json!({"state":"new","version":item.version,"notes":item.body.as_deref().unwrap_or("").chars().take(4000).collect::<String>()});
                    news.found = Some(item);
                }
                Ok(None) => {
                    news.found = None;
                    news.view = json!({"state":"current"});
                }
                _ => {
                    news.next = Instant::now() + RETRY;
                    if news.found.is_none() {
                        news.view = json!({"state":"offline"});
                    }
                }
            }
        }
        tell(&app);
    });
}

fn install(app: &AppHandle, version: &str) {
    let item = {
        let state = app.state::<State>();
        let mut news = state.lock().unwrap();
        if news.checking || news.view["version"] != version {
            return;
        }
        let Some(item) = news.found.take() else { return };
        news.view["state"] = json!("loading");
        news.view["percent"] = json!(0);
        item
    };
    tell(app);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut received = 0u64;
        let mut last = 0;
        // The updater verifies the package and its signed version before this returns.
        let bytes = item
            .download(
                |n, total| {
                    received += n as u64;
                    let percent = total.map_or(0, |size| (received * 100 / size.max(1)).min(99));
                    if percent > last {
                        last = percent;
                        app.state::<State>().lock().unwrap().view["percent"] = json!(percent);
                        tell(&app);
                    }
                },
                || {},
            )
            .await;
        let result = match bytes {
            Ok(bytes) => {
                app.state::<State>().lock().unwrap().view["state"] = json!("installing");
                tell(&app);
                #[cfg(windows)]
                {
                    window::run(&app, "dispatchEvent(new Event('pagehide'))");
                    std::thread::sleep(Duration::from_millis(600));
                }
                put(&item, bytes)
            }
            Err(_) => Err("download".into()),
        };
        match result {
            Ok(()) => window::leave(&app, true),
            Err(reason) => {
                {
                    let state = app.state::<State>();
                    let mut news = state.lock().unwrap();
                    news.view["state"] = json!(if reason == CANCELLED { "new" } else { "failed" });
                    news.view["why"] = json!(reason);
                    news.found = Some(item);
                }
                tell(&app);
            }
        }
    });
}

fn put(item: &Update, bytes: Vec<u8>) -> Result<(), String> {
    // Ask the system once. A dismissed admin prompt must not open another one.
    #[cfg(target_os = "linux")]
    if let Some(kind @ (BundleType::Deb | BundleType::Rpm)) = bundle_type() {
        use std::{fs, os::unix::fs::PermissionsExt, path::Path, process::Command};
        // An unpacked copy is not an installed package. Never turn it into a
        // second installation or overwrite a version already upgraded elsewhere.
        let deb = matches!(kind, BundleType::Deb);
        let installed = |version: &str| {
            let result = if deb {
                Command::new("/usr/bin/dpkg-query")
                    .args(["-W", "-f=${db:Status-Status} ${Version}", "hyperflow"])
                    .output()
            } else {
                Command::new("/usr/bin/rpm")
                    .args(["-q", "--qf", "installed %{VERSION}", "hyperflow"])
                    .output()
            };
            result.is_ok_and(|out| {
                out.status.success() && String::from_utf8_lossy(&out.stdout).trim() == format!("installed {version}")
            })
        };
        if !installed(&item.current_version) {
            return Err("package".into());
        }
        let (file, command, args): (_, _, &[&str]) = match kind {
            BundleType::Deb => ("Hyperflow.deb", "/usr/bin/dpkg", &["--refuse-downgrade", "-i"]),
            BundleType::Rpm if Path::new("/usr/bin/dnf").exists() => {
                // The verified local package needs no network repository refresh.
                ("Hyperflow.rpm", "/usr/bin/dnf", &["-y", "--disablerepo=*", "upgrade"])
            }
            _ => ("Hyperflow.rpm", "/usr/bin/rpm", &["-F"]),
        };
        let mut temp = tempfile::Builder::new();
        temp.prefix("hyperflow-update-")
            .permissions(fs::Permissions::from_mode(0o700));
        let dir = temp.tempdir().map_err(|_| "space")?;
        let path = dir.path().join(file);
        fs::write(&path, bytes).map_err(|_| "space")?;
        let result = Command::new("/usr/bin/pkexec")
            .arg(command)
            .args(args)
            .arg(&path)
            .status()
            .map_err(|_| "install")?;
        return match result.code() {
            Some(0) if installed(&item.version) => Ok(()),
            Some(126) => Err(CANCELLED.into()),
            _ => Err("install".into()),
        };
    }
    item.install(bytes).map_err(|_| "install".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_installer() {
        let items = [
            (
                BundleType::Deb,
                "x86_64",
                "linux-x86_64-deb",
                "Hyperflow_0.6.5_amd64.deb",
            ),
            (
                BundleType::Rpm,
                "x86_64",
                "linux-x86_64-rpm",
                "Hyperflow-0.6.5-1.x86_64.rpm",
            ),
            (
                BundleType::AppImage,
                "x86_64",
                "linux-x86_64-appimage",
                "Hyperflow_0.6.5_amd64.AppImage",
            ),
            (
                BundleType::Nsis,
                "x86_64",
                "windows-x86_64-nsis",
                "Hyperflow_0.6.5_x64-setup.exe",
            ),
            (
                BundleType::App,
                "x86_64",
                "darwin-x86_64-app",
                "Hyperflow_0.6.5_x64.app.tar.gz",
            ),
            (
                BundleType::App,
                "aarch64",
                "darwin-aarch64-app",
                "Hyperflow_0.6.5_aarch64.app.tar.gz",
            ),
        ];
        for (kind, arch, key, file) in items {
            let (target, suffix) = target(Some(kind), arch).unwrap();
            assert_eq!(target, key);
            assert_eq!(
                expected_url("0.6.5", suffix).unwrap(),
                format!("{REPOSITORY}/v0.6.5/{file}")
            );
        }
        assert!(target(None, "x86_64").is_none());
        assert!(target(Some(BundleType::Deb), "aarch64").is_none());
        assert!(expected_url("0.7.0-beta", "_amd64.deb").is_none());
    }
}

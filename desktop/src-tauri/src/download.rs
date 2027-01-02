//! WebKit needs an immediate, unused destination, even when the user will
//! replace a file. Keep exports private until the native Save As panel returns.
use std::{
    fs::File,
    io,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{webview::DownloadEvent, AppHandle, Manager, Url};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
use tempfile::{NamedTempFile, TempDir};

struct Export {
    url: Url,
    name: String,
    temp: TempDir,
}

impl Export {
    fn path(&self) -> PathBuf {
        self.temp.path().join("export")
    }
}

#[derive(Default)]
pub struct Downloads(Mutex<Vec<Export>>);

impl Downloads {
    pub fn handle(&self, app: &AppHandle, event: DownloadEvent<'_>) -> bool {
        match event {
            DownloadEvent::Requested { url, destination } => {
                let Ok(temp) = tempfile::tempdir() else {
                    error(app, "Could not prepare the export. Check the free space on this computer.");
                    return false;
                };
                let name = destination.file_name().unwrap_or_default().to_string_lossy().into_owned();
                let export = Export { url, name, temp };
                *destination = export.path();
                self.0.lock().unwrap().push(export);
            }
            DownloadEvent::Finished { url, path, success } => {
                // macOS only gives us the original URL. Other webviews can
                // finish two requests for the same attachment out of order.
                let mut pending = self.0.lock().unwrap();
                let index = path.as_ref().and_then(|p| pending.iter().position(|e| e.path() == *p))
                    .or_else(|| pending.iter().position(|e| e.url == url));
                if let Some(i) = index {
                    let export = pending.remove(i);
                    drop(pending);
                    if success {
                        choose(app, export);
                    } else {
                        error(app, "The download failed. Try exporting the file again.");
                    }
                }
            }
            _ => {}
        }
        true
    }
}

fn error(app: &AppHandle, message: &str) {
    app.dialog().message(message).title("Could not save file").kind(MessageDialogKind::Error).show(|_| {});
}

fn choose(app: &AppHandle, export: Export) {
    let name = if export.name.is_empty() { "Hyperflow" } else { &export.name };
    let mut dialog = app.dialog().file().set_title("Save As").set_file_name(name);
    if let Some(window) = app.get_webview_window("main") {
        dialog = dialog.set_parent(&window);
    }
    if let Ok(dir) = app.path().download_dir() {
        dialog = dialog.set_directory(dir);
    }
    if let Some(ext) = Path::new(name).extension().and_then(|e| e.to_str()).filter(|e| !e.is_empty() && e.chars().all(|c| c.is_ascii_alphanumeric())) {
        dialog = dialog.add_filter(ext.to_uppercase(), &[ext]);
    }
    let app = app.clone();
    dialog.save_file(move |chosen| {
        // Dropping the export also removes the temporary download on Cancel.
        let Some(chosen) = chosen else { return };
        let Ok(path) = chosen.into_path() else {
            error(&app, "Choose a folder on this computer.");
            return;
        };
        if let Err(e) = save(&export.path(), &path, Path::new(&export.name)) {
            error(&app, &format!("Could not save {}. {e}", path.display()));
        }
    });
}

fn save(from: &Path, selected: &Path, name: &Path) -> io::Result<()> {
    let mut to = selected.to_owned();
    if to.extension().is_none() {
        if let Some(ext) = name.extension() {
            to.set_extension(ext);
        }
    }
    // The OS confirms a replacement only for the exact name it displayed.
    // A missing extension or a newly appeared file must not cause data loss.
    let replace = to == selected && to.is_file();
    let mut source = File::open(from)?;
    let mut staging = NamedTempFile::new_in(to.parent().ok_or(io::ErrorKind::InvalidInput)?)?;
    io::copy(&mut source, staging.as_file_mut())?;
    staging.as_file().sync_all()?;
    if replace {
        staging.persist(to)?;
    } else {
        staging.persist_noclobber(to)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn save_as_preserves_existing_files_until_confirmed() {
        let dir = tempfile::tempdir().unwrap();
        let from = dir.path().join("export");
        let old = dir.path().join("Existing.pdf");
        let name = Path::new("Report.pdf");
        fs::write(&old, "old").unwrap();
        assert!(save(&from, &old, name).is_err());
        fs::write(&from, "new").unwrap();
        assert!(save(&from, &dir.path().join("Existing"), name).is_err());
        assert_eq!(fs::read_to_string(&old).unwrap(), "old");
        save(&from, &old, name).unwrap();
        assert_eq!(fs::read_to_string(&old).unwrap(), "new");
        save(&from, &dir.path().join("Hasil 1"), name).unwrap();
        assert_eq!(fs::read_to_string(dir.path().join("Hasil 1.pdf")).unwrap(), "new");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 3);
    }
}

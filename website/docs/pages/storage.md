# Find your local data

Hyperflow keeps projects, files, conversations and saved templates in a workspace on your computer. The main database is `studio.sqlite`. An export from an editor is a separate file in the format you choose.

## Open the workspace folder

| System | Default data folder | How to open it |
| --- | --- | --- |
| Linux | `~/.local/share/hyperflow` | In the file manager, press [[Ctrl L]], enter the path and press [[Enter]] |
| Windows | `%LOCALAPPDATA%\hyperflow\Data` | Paste the path into the File Explorer address bar |
| macOS | `~/Library/Application Support/hyperflow` | In Finder choose **Go → Go to Folder** and paste the path |

The Linux default changes to `$XDG_DATA_HOME/hyperflow` when that variable contains an absolute path. Windows expands `%LOCALAPPDATA%` to the current user’s local application data directory. The macOS Library folder can be hidden.

## What to keep

Quit Hyperflow on every open window before making a copy. Copy the complete data folder. A workspace can include database side files such as `studio.sqlite-wal`, fonts, agent settings and a `backups` directory. Copying only the database can leave recent changes behind.

The app keeps up to seven daily backups and copies up to three recent database backups to `Documents/hyperflow/Backups`. Your operating system may sync Documents. Keep your own copy of the data folder before changing computers. See [back up and move files](/docs/share-and-sync).

## After an update

Earlier desktop builds used `Hyperflow Local` on macOS and Windows and `hyperflow-local` on Linux. Close older versions before opening an updated build. With default paths, Hyperflow moves the previous desktop workspace to the new location on startup. A workspace from the older account-based edition can be preserved in a separate folder with a `-legacy-` suffix.

If two desktop workspaces already exist, keep both. Hyperflow stops the automatic move to avoid overwriting projects. Back up each folder and select the one you need. A fresh workspace can also mean you started under a different operating system user or changed a folder setting.

## Use a custom path

| Variable | Effect |
| --- | --- |
| `HYPERFLOW_DATA` | Use this exact directory for data. Takes precedence over other data settings |
| `HYPERFLOW_HOME` | Put data in its `data` subfolder, alongside `cache`, `logs`, `run` and `shared` |
| `HYPERFLOW_DOCUMENTS` | Change the parent of the shared `hyperflow` folder when using the default home |

Use absolute local paths. Explicit data or home settings skip automatic migration. Set the same environment for the desktop app and external [MCP clients](/docs/connect-an-agent). Changing a setting selects a location. To move your existing workspace, follow the [copy instructions](/docs/share-and-sync).

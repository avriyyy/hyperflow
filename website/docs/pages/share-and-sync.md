# Back up and move files

Your workspace lives on this computer. Hyperflow does not upload it to a hosted account or synchronize it between devices.

## Send one file

Use **Download** in the editor to export a copy. Choose an editable format if the recipient needs to change it. Choose a PDF or an image if layout matters more. See [Export](/docs/export) and the guide for each editor.

A link to a local file can only identify that file inside the same workspace. It does not give someone on another computer access to it.

## Find the database

See [Find your local data](/docs/storage) for how to open each folder, locate an older workspace and choose a custom data path.

| Operating system | Default folder |
| --- | --- |
| Linux | `~/.local/share/hyperflow` |
| macOS | `~/Library/Application Support/hyperflow` |
| Windows | `%LOCALAPPDATA%\hyperflow\Data` |

Linux uses `$XDG_DATA_HOME/hyperflow` if you set `XDG_DATA_HOME`. Hidden folders may need to be shown in your file manager. An absolute `HYPERFLOW_HOME` points the app and its backups to a separate location.

## Keep a backup

The engine keeps seven daily backups and copies the three newest to `Documents/hyperflow/Backups`. Your OS may sync Documents separately. Hyperflow does not encrypt workspace files.

## Move to another computer

1. Finish pending edits and stop active agent requests. Quit the desktop app on both computers.
2. Copy the complete data folder to a safe location. Keep the original until you have checked the new installation.
3. Preserve any existing destination workspace separately. Copying a database over another one does not merge their projects.
4. Place the copy in the destination data folder, open Hyperflow and check several files and attachments.
5. Install agents and simulator tools as needed. Reconnect external MCP clients using the new executable path.

Avoid opening a shared database from two machines at once. Use an export when you need to collaborate on a single file.

# Hyperflow

[Hyperflow](https://hyperflow.ink) · [Desktop guide](https://hyperflow.ink/docs) · [Download from GitHub Releases](https://github.com/avriyyy/hyperflow/releases)

A desktop workspace for designs, documents, slides, sheets, diagrams, circuits and motion. On first launch, enter your display name and choose a theme. Change the name in Settings → Profile. It is included in each message sent to a panel agent, including resumed conversations. There is no Hyperflow account, hosted workspace, paid tier, or cloud sync.

Opening a new blank tab does not create a saved file. The first edit, including an explicit rename or move, saves it. Closing an untouched tab leaves nothing in Drafts, Recent files or Trash. Imports, templates and files explicitly created by an agent are saved immediately.

This edition keeps its own database. It does not import projects from a hosted Hyperflow account or replace that installation. Export anything you need from the old app before leaving it.

## Run from source

Use Node.js 24 or later and npm. Run these commands from the project root.

```sh
npm ci
npm run build
npm start
```

For development the engine prints a private, temporary loopback URL in the JSON field `open`. Open it on the same computer. Keep the terminal running and stop with Ctrl+C. Treat the URL like a password. The packaged desktop app handles this automatically.

## Build the desktop app

On Linux, install Podman and run the following from the project root after building the source.

```sh
JOBS=1 bash desktop/build.sh
```

Packages are written under `~/.cache/hyperflow-desktop/target/release/bundle`. Set `BUNDLES=rpm`, `BUNDLES=deb`, or `BUNDLES=appimage` to build a single format. Local builds use no production signing keys or remote updater.

For a native build on another platform, install Rust and the Tauri 2 platform prerequisites. Build on the target OS so Node and native dependencies match the machine.

```sh
npm run pack:desktop
cd desktop
npx --yes @tauri-apps/cli@2.13.1 build
```

## Agents

The panel searches your local PATH and common install folders for agent CLIs. Muse Code uses `muse acp` and Google Antigravity uses `agy acp`. Some tools need a separate adapter, such as `pi-acp` or `amp-acp`. Hyperflow does not download these automatically. Use Manage agents to rescan or specify the path and arguments of another ACP agent. ACP agents must support HTTP MCP for Hyperflow tools.

Open a project or Drafts and press **Ctrl+J**. The panel discovers installed agent programs, including Claude Code, Codex, Gemini CLI, OpenCode and compatible ACP programs. Manage agents lets you choose a binary path if your desktop launcher has a different PATH. The panel connects agents through MCP.

When you open an ACP agent’s model list or restore a saved model, Hyperflow can start a session in an empty temporary folder to ask the CLI for its models and reasoning options. It sends no prompt, project files or Hyperflow credentials during this check. The CLI may contact its provider or keep an empty session in its history. Hyperflow caches the result for up to ten minutes per agent setup. Use Manage agents to refresh it after changing accounts. If the CLI provides no model list, you can use its configured default.

Hyperflow keeps your workspace on disk. An agent may use a remote model, require its own login, send it file contents, or incur charges. Choose a provider you trust. Some features, including downloading a font, installing an agent update or preparing a circuit toolchain for the first time, may need internet access.

### Other harnesses

Open **Settings → External access** and choose **Connect** for the agent you use. Restart it to load the Hyperflow MCP server. For other clients, copy the command from **Manual MCP setup** into the client’s stdio MCP configuration. Keep Hyperflow open while the agent works. If a client points to an older portable build, update its MCP command to use the current Hyperflow app.

The desktop Agents panel connects to the same MCP tools with access scoped to the current task. An external MCP connection can read and edit the entire local workspace.

## Storage

| System | Default data folder |
| --- | --- |
| Linux | `${XDG_DATA_HOME:-~/.local/share}/hyperflow` |
| macOS | `~/Library/Application Support/Hyperflow Local` |
| Windows | `%LOCALAPPDATA%\Hyperflow Local\Data` |

The engine uses SQLite. It keeps seven daily backups and copies the three newest to Documents/Hyperflow/Backups on Linux (Documents/Hyperflow Local/Backups on macOS and Windows). Your OS may sync Documents independently. Set `HYPERFLOW_HOME` to an absolute folder for a separate portable workspace, including backups. Give external MCP clients the same environment. Close the app before copying the entire data folder. Workspace files are not encrypted by Hyperflow.

## Tests

```sh
npm run typecheck
npm test
node tests/work/circuit-route.mjs
```

After packing, use `ENGINE=desktop/engine npm test` to test the shipped engine. On Linux, `python3 tests/local_ui.py` additionally exercises the UI with Playwright Chromium and a fake agent, without a paid provider.

## License

Hyperflow is licensed under [GNU AGPL version 3 only](LICENSE). Preserve notices and provide corresponding source when distributing covered binaries. If you modify the program and let people interact with it remotely over a network, prominently offer them the corresponding source of that version at no charge. The license does not require publishing private edits or contributing to this repository. See [NOTICE](NOTICE) and [the library notices](public/library/NOTICE) for third-party material.

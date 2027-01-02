<p align="center">
  <a href="https://hyperflow.ink"><img src="public/art/hyperflow.svg" width="64" height="64" alt="Hyperflow home"></a>
</p>

<h1 align="center">Hyperflow</h1>

<p align="center">
  An open-source desktop workspace with seven editors for Linux, Windows and macOS.<br>
  Keep your projects on your computer. Work offline or bring your own coding agent.
</p>

<p align="center">
  <a href="https://github.com/avriyyy/hyperflow/releases/latest"><img src="https://img.shields.io/github/v/release/avriyyy/hyperflow?color=c92573&amp;label=release" alt="Latest stable release"></a>
  <a href="https://hyperflow.ink/download"><img src="https://img.shields.io/github/downloads/avriyyy/hyperflow/total?label=downloads&amp;color=287d65" alt="Total GitHub release asset downloads"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0--only-52525b" alt="License AGPL-3.0-only"></a>
</p>

<p align="center">
  <a href="https://hyperflow.ink"><img src="website/media/films/work.webp" width="900" alt="The Agents panel beside an editable slide showing the Hyperflow template library"></a>
</p>

## Get started

[Download the desktop app](https://hyperflow.ink/download) or choose a package from [GitHub Releases](https://github.com/avriyyy/hyperflow/releases/latest).

| Platform | Installer |
| --- | --- |
| Linux x64 | `.deb` for Debian and Ubuntu, `.rpm` for Fedora, or `.AppImage` |
| Windows 10 or 11 x64 | `x64-setup.exe` |
| macOS | `aarch64.dmg` for Apple silicon or `x64.dmg` for Intel |

[Verify the SHA-256 checksum](https://hyperflow.ink/docs/desktop-app) against `SHA256SUMS` in the same release. The Windows installer is unsigned. Mac builds use ad hoc signing and have not been notarized.

On first launch, enter a display name and choose a theme. You can start in **Drafts**, create a project or pick a template. You don't need a Hyperflow account or an agent.

### Updates

Starting with 0.6.5, click **Update** above your profile. Hyperflow selects the right package for your installation, verifies the signature and version, updates in place and restarts. Your system may ask for permission. To check manually or turn off automatic checks, open **Settings → General → Updates**.

If you use 0.6.3 or earlier, [download the latest version](https://github.com/avriyyy/hyperflow/releases/latest) once and install it over your existing copy. Keep the same package format and data folder.

## Explore the editors

Start with a [template](https://hyperflow.ink/library#templates) or follow the [editor guides](https://hyperflow.ink/docs). Keep related files in one project. You can [insert a chart from a sheet into a slide](https://hyperflow.ink/docs/brand-and-parts) and refresh it when the numbers change.

| Editor | What you can do | Guides |
| --- | --- | --- |
| [Design](https://hyperflow.ink/docs/canvas-basics) | Draw screens and reuse components. | [Layout](https://hyperflow.ink/docs/layout-and-style) · [Code handoff](https://hyperflow.ink/docs/design-to-code) |
| [Slides](https://hyperflow.ink/docs/slides) | Build a deck, present it and download PowerPoint files. | [Layouts](https://hyperflow.ink/docs/slides-layout) · [Rehearsal](https://hyperflow.ink/docs/slides-present) |
| [Document](https://hyperflow.ink/docs/document) | Write reports with numbered headings, equations and linked references. | [Reports](https://hyperflow.ink/docs/document-academic) · [Templates](https://hyperflow.ink/docs/document-templates) · [Citations](https://hyperflow.ink/docs/document-citations) |
| [Sheet](https://hyperflow.ink/docs/sheet) | Open Excel or CSV files, calculate totals and chart the results. | [Formulas](https://hyperflow.ink/docs/sheet-formulas) · [Charts](https://hyperflow.ink/docs/sheet-charts) |
| [Diagram](https://hyperflow.ink/docs/diagram) | Connect steps and export to draw.io, Mermaid or SVG. | [Connectors](https://hyperflow.ink/docs/diagram-layout) · [File formats](https://hyperflow.ink/docs/diagram-import) |
| [Motion](https://hyperflow.ink/docs/motion) | Animate layers, mix audio and export a video or GIF. | [Timeline](https://hyperflow.ink/docs/motion-timeline) · [Export](https://hyperflow.ink/docs/motion-export) |
| [Circuit](https://hyperflow.ink/docs/circuits) · Beta | Wire a board, edit an Arduino sketch and simulate sensor readings. | [Wiring](https://hyperflow.ink/docs/circuit-wiring) · [Simulation](https://hyperflow.ink/docs/circuit-simulation) |

### Reuse a report format

In builds with **Save as template**, open the document tab menu and review the cover, logo and fields. Save the format to Library. In a blank document, type `#` in Agents to select that template and `@` to point to source files. New chapters reuse the heading styles, numbering, table of contents settings and paragraph indents. The original body and source records stay in the source document.

### Try the parking alarm

1. Open **Library → Templates → Distance alarm** and select **Run**. The first run may need to download the board tools.
2. Select the distance sensor and change **Distance** in **Properties** from 80 cm to 35 cm, then 15 cm.
3. Watch **Serial**. The alarm starts below 50 cm and beeps faster as the distance shrinks.

[Watch the agent build the circuit](https://hyperflow.ink/circuits) · [Read the walkthrough and simulation limits](https://hyperflow.ink/docs/circuits)

## Work with an agent

Hyperflow detects installed agents such as Claude Code, Codex, Gemini CLI, OpenCode and Muse Code. Both ways of connecting use the [Model Context Protocol (MCP)](https://hyperflow.ink/docs/mcp).

- **Inside Hyperflow**, open a file and press **Ctrl+J** (**⌘J** on Mac). Pick a model, check the file beside **Sees** and send a prompt. The [Agents panel](https://hyperflow.ink/docs/flowy) connects the tools for that task automatically.
- **From another app**, choose **Settings → External access → Connect**, restart the client and keep Hyperflow open. For other clients, copy the **Manual MCP setup** command into their stdio configuration. An external connection can read and edit your **entire local workspace**.

Try this with the parking alarm open.

> Change the alarm threshold to 30 cm in this circuit. Run it at 40 cm and 20 cm and show me the Serial output.

Your agent receives your display name and may send prompts, file contents and attachments to its provider. The provider may require a separate sign-in and charge for usage.

<details>
<summary>Agent detection, models and reasoning options</summary>

Use **Manage agents** to rescan or set an executable path if your desktop launcher uses a different `PATH`. [Agent setup](https://hyperflow.ink/docs/connect-an-agent) covers custom Agent Client Protocol (ACP) programs. Muse Code uses `muse acp` and Google Antigravity uses `agy acp`. Install adapters such as `pi-acp` or `amp-acp` separately. ACP agents need HTTP MCP support.

To discover models and reasoning options, Hyperflow may start an empty session in a temporary directory. This check sends no prompt, project files or Hyperflow credentials. The agent may contact its provider or keep an empty history entry. Results are cached for up to ten minutes. Refresh after changing accounts, or use the agent's default model if it supplies no list.

If you move a portable build, update the MCP command in external clients to point to the new location.

</details>

## Local data and backups

Hyperflow saves a new tab on the first edit, rename or move. You can close an untouched tab without leaving a blank file. Imports, templates and files created by an agent are saved immediately.

Projects, documents and saved templates live in `studio.sqlite` inside the [workspace data folder](https://hyperflow.ink/docs/storage). Hyperflow has no cloud sync. If you're moving from a hosted edition, export your files from that installation first.

| System | Default data folder |
| --- | --- |
| Linux | `~/.local/share/hyperflow` or `$XDG_DATA_HOME/hyperflow` |
| macOS | `~/Library/Application Support/hyperflow` |
| Windows | `%LOCALAPPDATA%\hyperflow\Data` |

Quit Hyperflow before [copying your data folder](https://hyperflow.ink/docs/share-and-sync). The app keeps seven daily backups and copies the three newest to `Documents/hyperflow/Backups`. Your operating system may sync Documents. Hyperflow does not encrypt workspace files.

Close earlier desktop versions before upgrading. On first launch, Hyperflow moves the previous desktop data folder into the new location. If two desktop workspaces already exist, back up both and select one. Hyperflow does not merge them.

For a separate workspace set `HYPERFLOW_HOME` to an absolute path. Data goes in its `data` subfolder. To move only the data directory, set `HYPERFLOW_DATA` to its exact path. Custom paths skip automatic migration. Give external MCP clients the same environment.

Local editing works offline. Fonts, simulator setup and agent updates may need internet access. By default, Hyperflow [checks GitHub Releases](https://hyperflow.ink/legal/privacy) at startup and every six hours.

## Run from source

Install Git, Node.js 24 or later and npm.

```sh
git clone https://github.com/avriyyy/hyperflow.git
cd hyperflow
npm ci
npm run build
npm start
```

Open the local URL printed in the `open` field on the same computer. Keep the terminal running and press **Ctrl+C** to stop. Keep the URL and the rest of the startup output private.

<details>
<summary>Build desktop installers</summary>

Run `npm run build` first. On Linux with Podman, run the following from the repository root.

```sh
JOBS=1 bash desktop/build.sh
```

Find the packages under `~/.cache/hyperflow-desktop/target/release/bundle`. Set `BUNDLES=deb`, `BUNDLES=rpm` or `BUNDLES=appimage` to build one format.

For a native build, install Rust and the Tauri 2 prerequisites on the target system. Prepare the engine from the repository root.

```sh
npm run pack:desktop
cd desktop/src-tauri
```

| Target | Build command |
| --- | --- |
| Windows | `npx --yes @tauri-apps/cli@2.13.1 build --bundles nsis` |
| macOS | `npx --yes @tauri-apps/cli@2.13.1 build --bundles app,dmg` |
| Linux | `npx --yes @tauri-apps/cli@2.13.1 build --bundles deb,rpm,appimage` |

The [desktop workflow](.github/workflows/desktop.yml) tests installed packages. The [release guide](desktop/RELEASING.md) explains how official builds sign and verify updates and how to configure a fork.

</details>

## Contributing

[Report a bug](https://github.com/avriyyy/hyperflow/issues) with your operating system, Hyperflow version, steps to reproduce and the result you expected. Remove credentials, private URLs and project data from logs and screenshots.

For a pull request, describe the change and how you tested it. A screenshot helps reviewers check a visual change.

| Area | Start here |
| --- | --- |
| Editors and shared workspace | [src/kinds](src/kinds) · [src/work](src/work) |
| Agent integrations and MCP | [Agent drivers](src/server/runner) · [MCP bridge](engine/mcp.mjs) |
| Desktop and local engine | [desktop](desktop) · [engine](engine) |
| Public website and guides | [Website build and tests](website/README.md) |

### Run tests

After building, run these checks from the repository root.

```sh
npm run typecheck
npm test
node tests/folders.mjs
node tests/work/document-format.mjs
node tests/work/agent-content.mjs
node tests/work/desktop-release.mjs
node tests/work/circuit-route.mjs
node tests/work/circuit-trials.mjs
```

After `npm run pack:desktop`, run `ENGINE=desktop/engine npm test` in a POSIX shell to test the packaged engine. On Linux with Python Playwright and Chromium installed, `python3 tests/local_ui.py` exercises the editors with a simulated agent. `python3 tests/updates_ui.py` exercises the update controls with a simulated desktop bridge.

## License

Hyperflow is licensed under the [GNU Affero General Public License v3.0 only](LICENSE) (`AGPL-3.0-only`).

Preserve notices and provide corresponding source when distributing covered binaries. If you modify Hyperflow and let people interact with it remotely over a network, prominently offer them the corresponding source of that version at no charge. Private edits can stay private.

See [NOTICE](NOTICE) and the [library notices](public/library/NOTICE) for third-party material.

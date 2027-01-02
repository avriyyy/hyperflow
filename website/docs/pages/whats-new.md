# Release notes

See the [GitHub releases](https://github.com/avriyyy/hyperflow/releases) for the latest packages and their checksums.

## Desktop 0.6.7 Beta

This beta may contain bugs. [Report an issue](/support) with your operating system, Hyperflow version and steps to reproduce the problem.

- Choose the folder and file name for each export with **Save As** on Linux, macOS and Windows.
- In [Document](/docs/document), set line spacing by a multiple or in points. The ruler stays visible while you scroll a single page, and text scales with the paper in the multi-page view.
- [Save a report format](/docs/document-templates) with its cover artwork, fields, headings, paragraph settings, list numbering and table styles. Type `#` in the agent panel to choose a saved template.
- Generate a table of contents from headings and follow [citations](/docs/document-citations) back to their sources. Insert firmware from a Circuit as editable code with line numbers.
- Copy tables and code from agent replies. Use the down arrow to return to the latest reply and resume automatic scrolling.
- Diagram connectors take shorter routes and diagram colors adjust to the canvas background.

**Before updating**, close older copies of Hyperflow and [back up your workspace](/docs/share-and-sync). If your workspace is still in the old default folder, Hyperflow moves it to the [standard data folder for your system](/docs/storage) on first launch. Your exported files stay where you saved them.

## Desktop 0.6.6

- Linux packages now run on Debian 12. If the 0.6.5 AppImage fails to open with a `GLIBC` error, [download the latest AppImage](/download), replace the file in place and keep it executable. Your projects stay in the same folder.
- RPM updates use the verified package directly, so future updates can skip refreshing the system's repository metadata.

## Desktop 0.6.5

- Click **Update** in the sidebar to update in place. Hyperflow detects the installed package, checks its signature and version, and restarts with the same workspace.
- Read the release notes or skip a version. [Check for updates](/docs/desktop-app) under **Settings → General → Updates**, even if automatic checks are off.
- Upgrading from 0.6.3 or earlier requires one manual [download](/download).

## Desktop 0.6.3

- Circuit simulation pauses when no window showing the circuit is visible. Bring the window back to resume. A manual pause stays in effect until you press Play.
- The Plant keeper template reports the simulated soil moisture in Serial as you move the slider. Its pump stops as soon as the soil reaches the target.
- Running an unchanged sketch reuses the compiled firmware and cached library information.
- Long simulator tests can continue between agent requests. If `run_circuit` returns `pending`, repeat the same call to collect the result.
- On small screens, new windows open inside the available desktop area so the bottom toolbar stays above the taskbar.

## Desktop 0.6.1

- Open Hyperflow with a display name and a theme. Your projects stay in a local workspace.
- Use seven editors including [Circuits](/docs/circuits). Write sketches alongside the wiring, read build errors and adjust sensor conditions during a simulation.
- Start a blank tab and close it without leaving an empty file. Your first edit saves it.
- Choose an installed coding agent, follow its cursor and review answers in the [Agents panel](/docs/flowy).
- Connect an external agent through local [MCP](/docs/mcp). The desktop must stay open.
- Download Linux packages, a Windows installer or a macOS disk image for Intel or Apple silicon. See [installation](/docs/desktop-app) for the differences.

## Moving from a hosted version

The desktop edition uses its own local database. It does not import projects from a hosted account. Keep exported copies of anything you need from an earlier installation. Review [backups and storage](/docs/share-and-sync).

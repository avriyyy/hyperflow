# Release notes

See the [GitHub releases](https://github.com/avriyyy/hyperflow/releases) for the latest packages and their checksums.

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

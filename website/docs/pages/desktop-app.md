# Install Hyperflow

Choose the installer that matches your operating system and processor. The downloads go to GitHub Releases.

## Choose an installer

| System | Package |
| --- | --- |
| Ubuntu, Debian or Linux Mint on x64 | `.deb` |
| Fedora or other compatible RPM distributions on x64 | `.rpm` |
| Other x64 Linux systems with AppImage support | `.AppImage` |
| Windows 10 or 11 on x64 | `x64-setup.exe` |
| Mac with an Apple chip (M1 or newer) | `aarch64.dmg` |
| Mac with an Intel processor | `x64.dmg` |

Open [Download](/download) to see the file name and checksum. Compare the SHA-256 digest of the file with the entry in `SHA256SUMS` from the same release. On Linux use `sha256sum`, on macOS use `shasum -a 256` and in PowerShell use `Get-FileHash` followed by the file path. If the values differ, discard the download.

## Open the app

On Linux, open a package in your software installer. To use an AppImage, mark the file as executable and open it. Keep it somewhere permanent if you intend to connect external tools.

On Windows, launch the installer. On macOS, open the disk image and drag Hyperflow into Applications. The Windows package is unsigned. The Mac builds are ad hoc signed and have not been notarized. Review any operating system warnings before proceeding.

## First run

1. Enter a display name and choose a theme. The name is included in requests you send from the agent panel.
2. Open **Home** and create a file or pick a template in **Library**.
3. To work with a model, open [Agents](/docs/flowy). Your agent may ask for its own sign-in.

## Update

Close Hyperflow, back up the [data folder](/docs/share-and-sync), and install the newer build from [Releases](https://github.com/avriyyy/hyperflow/releases). Keep the same data folder. If an external agent points at a moved executable, reconnect it under **Settings → External access**.

## Offline use

Local editing works offline. Fetching fonts, setting up a board for the first time, downloading agent updates or using a remote model may need a connection.

# Install Hyperflow

Hyperflow is in beta and may contain bugs. [Back up important files](/docs/share-and-sync) before trying it. You can [report an issue](/support) with your system, app version and steps to reproduce the problem.

## Choose an installer

Choose the installer that matches your operating system and processor on the [download page](/download). The files come from GitHub Releases.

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

The AppImage needs the ALSA audio library, even if you keep sound off. If it fails to open with a `libasound.so.2` error on a minimal Linux installation, install `libasound2` on Debian 12 or `libasound2t64` on Ubuntu 24.04 using your system package manager. Then reopen the same AppImage.

On Windows, launch the installer. On macOS, open the disk image and drag Hyperflow into Applications. The Windows package is unsigned. The Mac builds are ad hoc signed and have not been notarized. Review any operating system warnings before proceeding.

## First run

1. Enter a display name and choose a theme. The name is included in requests you send from the agent panel.
2. Open **Home** and create a file or pick a template in **Library**.
3. To work with a model, open [Agents](/docs/flowy). Your agent may ask for its own sign-in.

Your workspace stays on this computer. [Find your data folder](/docs/storage) for Windows, macOS or Linux, including custom paths and older installations.

## Check for updates

Starting with **0.6.5**, Hyperflow checks GitHub Releases shortly after launch and every six hours. When a newer version is available for your system, a notice appears above your profile.

1. Finish any edits and active agent tasks. Click **Update** in the sidebar. If the sidebar is folded, click the download arrow and then **Update**.
2. Hyperflow downloads the matching package and checks its signature and version. Approve the system prompt if one appears.
3. Hyperflow updates in place and restarts. Check [folder migration](/docs/storage) if you previously used an older desktop version. Check the installed version under **Settings → General → Updates**.

Click the version in the sidebar to read the release notes. **Skip this version** hides that notice until a later release. Use **Check for updates** to check manually. You can turn off **Check automatically** in the same settings.

If the download or verification fails, Hyperflow keeps the current version. Check your connection and select **Retry**.

### If version 0.6.5 cannot open on Linux

If you see a `GLIBC` version error on Debian 12, [download version 0.6.6 or later](/download) in the same format. Update the existing package or replace the AppImage at the same path and mark it executable. Keep your data folder.

### Updating from 0.6.3 or earlier

These versions need a one-time [manual update](/download). Quit the app, [back up your workspace](/docs/share-and-sync) and install the new version over the previous copy. Use the same package format. For an AppImage, replace the file at its existing path and keep it executable. If an external agent points at a moved executable, reconnect it under **Settings → External access**.

## Offline use

Local editing works offline. Fetching fonts, setting up a board for the first time, downloading agent updates or using a remote model may need a connection.

# Desktop releases

The [desktop workflow](../.github/workflows/desktop.yml) builds Linux x64, Windows x64 and both Mac architectures. Branch builds exercise the installed app. A stable version tag also runs the signing and publishing job after every platform passes.

## Prepare a release

1. Set the same version in `package.json`, `package-lock.json`, `engine/version.json`, `desktop/src-tauri/Cargo.toml` and the Hyperflow entry in `desktop/src-tauri/Cargo.lock`. Add a short, plain-text summary to `notes` in `engine/version.json`.
2. Run the [project checks](../README.md#run-tests). In `desktop/src-tauri`, run `cargo test --release update::tests` to check the mapping between installed bundles and update packages.
3. Tag the tested commit with `v` followed by the three-part version. Push that tag to the release repository.
4. Check the published `latest.json` and `SHA256SUMS`. The manifest must reference packages from this tag. Follow the [website release instructions](../website/README.md) to refresh download links and checksums.

## How the app updates

The package type embedded in the running app determines which entry it requests from the GitHub release manifest. Each entry has a unique key. There is no generic Linux fallback.

| Installed app | Manifest entry | Signed payload |
| --- | --- | --- |
| Debian or Ubuntu | `linux-x86_64-deb` | DEB |
| RPM distribution | `linux-x86_64-rpm` | RPM |
| Linux AppImage | `linux-x86_64-appimage` | AppImage |
| Windows | `windows-x86_64-nsis` | NSIS executable |
| Apple silicon Mac | `darwin-aarch64-app` | Compressed app bundle |
| Intel Mac | `darwin-x86_64-app` | Compressed app bundle |

The release job signs each payload with its version. [The manifest builder](updates.mjs) verifies each signature against the public key in [the desktop configuration](src-tauri/tauri.conf.json). The [updater](src-tauri/src/update.rs) checks the package URL, verifies the signed payload and runs the platform update after the user selects **Update**. Mac disk images are for manual installation.

## Maintaining a fork

Before distributing your own app, give it a distinct identifier and configure your own release repository and key pair. Replace the endpoint and public key in `tauri.conf.json`, the repository URL in `src/update.rs` and `updates.mjs`, and the expected endpoint in `tests/work/desktop-release.mjs`. Update package names in both mappings if you rename the app.

Keep your private signing key outside the checkout, retain an offline backup and configure the GitHub Actions secret `HYPERFLOW_UPDATER_KEY` for the release job. Restrict who can publish release tags. Existing builds trust the public key they shipped with. A change of key requires a transition release signed by the previous key.

A local source build or a test run needs no signing secret.

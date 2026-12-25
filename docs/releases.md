# Windows desktop releases

Download [Scold-Setup.exe](https://github.com/realahmad07/Scold/releases/latest/download/Scold-Setup.exe) from the latest GitHub release and run it on Windows 10 or 11.

GitHub releases contain the Electron NSIS installer, its blockmap, and `latest.yml`. The latter two files support automatic updates in packaged installations. GitHub also generates source archive links automatically.

The release workflow builds on a clean Windows runner, installs the new NSIS installer silently into a unique temporary directory, starts the packaged app twice with an isolated profile, and uninstalls it. The offline smoke checks default Groq selection, first-run setup without a key, a placeholder key saved through Windows secure storage, and chat persistence after restart. It does not send provider requests or upgrade from an earlier version. Release jobs on the same branch queue instead of canceling an installer build already in progress.

The latest release can lag behind `main`. To obtain a build of a newer commit, open its **Build and publish Windows installer** workflow run and download the `Scold-Windows-<commit>` artifact. Artifacts expire after 14 days and do not update installed copies automatically.

## Publish a version

1. Update the version in `package.json` and `package-lock.json`.
2. Run `npm ci`, `npm test`, and `npm run dist:win` on Windows.
3. Run `npm run smoke:installed-win -- --installer=dist/Scold-Setup.exe` to test silent installation, packaged first launch and restart. This uses a temporary profile and does not call an AI provider.
4. Push the changes to `main`. The Windows release workflow tests, builds, installs, smoke-checks and publishes the desktop files under the version tag.
5. Check the workflow and download the installer from the new release.

The workflow skips publishing if the version already has a release. Increment the version for each desktop release. It still retains a per-commit installer artifact when a version already exists. Build outputs under `dist/` and local test data under `work/` stay outside Git.

The 0.3.0 publishing run removes the superseded 0.2.0 build release entries after verifying the new desktop assets. Their Git tags remain available. Later releases are not automatically pruned.

Local builds are unsigned unless the distributor supplies signing credentials. Windows may show a publisher warning for unsigned installers.

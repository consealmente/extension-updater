# Roblox Friend Manager — extension and updater

This repository is the official source for the **Roblox Friend Manager** unpacked Chrome/Edge extension. The `extension/` directory contains the extension source (`manifest.json`, `popup.html`, `popup.js`).

## First installation

1. Download the source ZIP (GitHub's **Code → Download ZIP**) and extract it.
2. In Chrome, open `chrome://extensions/`, enable **Developer mode**, then **Load unpacked**.
3. Choose the extracted `extension` folder (the folder containing `manifest.json`).
4. Pin and open Roblox Friend Manager while logged in to Roblox.

## Updating an existing installation (Windows)

1. Download both `Update-RobloxFriendManager.cmd` and `Update-RobloxFriendManager.ps1` into the **same folder**, or download the repository ZIP once to get both.
2. Double-click `Update-RobloxFriendManager.cmd`.
3. On your first run, choose the **actual folder loaded through "Load unpacked"**. The updater remembers this path for future updates.
4. On subsequent runs, double-click the same `.cmd` file to check for updates. No need to uninstall or select a folder again.
5. After an update, click **Reload** on Roblox Friend Manager in `chrome://extensions/` (or `edge://extensions/`).

The updater downloads the current `main` branch over HTTPS, checks the extension identity and version, backs up the previously installed files, and replaces only the three known extension source files. If an update fails during copying, it restores the backup. It stores the chosen installation path locally in `%LOCALAPPDATA%\RobloxFriendManagerUpdater\config.json`. Pass `-InstallPath "C:\path\to\extension"` or `-Force` through the `.cmd` file if needed. No GitHub account, Roblox password, administrator access, or API key is needed.

**Limits:** Unpacked browser extensions cannot silently replace their own installed files. Chrome's automatic Web Store update mechanism is separate. The updater does **not** reload Chrome automatically and does not run in the background. Only run an updater you trust; the script downloads and installs code from this repository.

## Publishing future versions

Edit files under `extension/`, increment the `version` in `extension/manifest.json`, test, and push to `main`. The Windows updater checks that version when you run it. Make sure the repository stays publicly accessible for direct HTTPS downloads. Avoid leaving an active bulk unfriend operation running while applying an update.

## Current state

Version 1.1.0 adds a persistent background removal queue. The existing updater remains compatible: the worker and popup use the same popup.js file, with separate execution paths. No additional files need copying.

## Background queue

Close the popup or switch tabs while a confirmed queue runs. Reopen it to see progress; Pause / Stop preserves the remaining items, Resume continues, and Discard queue cancels pending items. Pause takes effect after the current request finishes. Rate limits use saved cooldowns, and alarms wake the worker after suspension. If an outgoing request was interrupted and its result is unknown, the queue pauses for manual confirmation before retrying. Account changes also pause the queue. Chrome must be running for work to proceed. The queue is kept locally, and pending work can resume when Chrome starts.

Test with `node tests/background.test.cjs` and `node tests/popup.test.cjs`. Tests use simulated Roblox responses and Chrome lifecycle events; no live friendships are changed.

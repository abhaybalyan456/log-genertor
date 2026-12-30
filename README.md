# Logs Folder Generator

A small offline website that builds a Minecraft Fabric `logs` folder zip from the captured sample sessions.

## Run

Open `index.html` directly in a browser. No server, build step, or internet connection is needed.

## Deploy to Cloudflare Pages

This is a pure static site (no build step, no server-side code), so it works on Cloudflare Pages as-is.

**Option A — connect this Git repo**

1. Push this folder to GitHub / GitLab.
2. Cloudflare Dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
3. Select the repo and set:
   - Framework preset: **None** (or **Other**)
   - Build command: `npm run build` (or `echo "static"` — no-op, nothing to compile)
   - Deploy command: `npm run deploy` (or `echo "static"` — Cloudflare publishes the output directory itself)
   - Preview command: `npm run preview` (zero-dependency local static server on port 8787)
   - Build output directory: `/`
   - Root directory: `/`
4. **Save and Deploy**.

**Option B — direct upload from this folder**

```bash
npx wrangler pages deploy . --project-name=logs-folder-generator
```

`wrangler.toml` supplies the project name and `pages_build_output_dir = "."`; `.cfignore` keeps repo files out of the upload.

Both options serve `index.html`, `styles.css`, `404.html`, `_headers`, `manifest.json`, `src/*.js`, and the Pages Functions in `functions/`.

## Machine endpoints (used by the desktop tool)

Cloudflare Pages Functions serve fresh artifacts on demand — no server to run:

- `GET /logs.zip` → freshly generated `logs.zip` with current local date/time and clean `adin` / `echo` logs. Optional query params `?a=adin&b=echo&timing=end&ban=<extra,forbidden,terms>` (added to the default forbidden list).
- `GET /manifest.json` → `{ protocol: "logforge-v1", version: "2.0.0", endpoints, defaults }`.

## Desktop tool (`desktop/LogForge.exe`)

`desktop/LogForge.exe` is a standalone Windows WinForms dashboard (compiled from `desktop/LogCore.cs` + `desktop/LogForge.cs`; source included, no installer or runtime install needed on Windows 10/11).

Dashboard settings, all persisted to `desktop/settings.ini`:

- **Game folder** — defaults to `C:\Users\abhay_balyan\AppData\Roaming\.tlauncher\legacy\Minecraft\game`, with *Browse* and *Auto-detect*.
- **Logs website URL** — defaults to `https://log-genertor.pages.dev/`; change it any time, plus a *Check endpoint* button that reads `/manifest.json`.
- **Cleanup toggles** — clear `logs` (all files including `latest.log` and `.log.gz`), clear `crash-reports`, clear fuzzy-matching configs, remove temporary `logs.zip`.
- **Config name targets & similarity %** — default 70% similarity against `adin, echo, combinedclient, appleskin, mousetweaks`, scanned inside `config` and `defaultconfigs` (editable).
- **Extra forbidden log terms** — appended to the website's default forbidden list via `?ban=` on the download URL, so any additional name's lines are deleted from the generated logs too.
- **Scan / Dry run** and **Run clean & install logs** with a confirmation summary and a timestamped activity log.

Order of operations on run: download and validate `logs.zip` first, clear `logs` and `crash-reports`, delete matching config files/folders, extract the zip into `logs`, then delete the temporary zip. Every path is verified to stay inside the selected game folder; reparse points (symlinks/junctions) and outside paths are skipped.

## What it produces

Clicking **Download logs.zip** saves `logs.zip` containing exactly three files:

- `YYYY-MM-DD-1.log.gz`
- `YYYY-MM-DD-2.log.gz`
- `latest.log`

All three are generated fresh at click time using your current local date and clock: every `[HH:MM:SS]` entry is shifted onto the current timeline (preserving session order and gaps), and both `.log.gz` filenames use the day their session starts.

## Cleaning rules

**Whole-line deletion, no partial edits.** If any line in any of the three files contains any forbidden term (case-insensitive, punctuation-insensitive), that entire line is deleted — along with dependency-tree children and orphaned stack-trace lines.

Default forbidden terms: `combined, client.jar, apple skin, appleskin, mouse tweaks, mousetweaks`.

You can edit the **Forbidden text terms** box in the dashboard to add any other name; every line containing it is removed from all three files. The count removed per term is shown live, and the `CLEAN` badge verifies zero remaining matches. `Loading N mods:` is recounted from the surviving mod tree.

The tool then brands two fresh mods into the Fabric mod list, resource manager list, startup lines, and module keybinds line. Defaults are `adin` and `echo` (`Adin 1.0.0` / `EchoClient 26.2`); change the two inputs to use other names.

A `CLEAN` badge verifies that zero forbidden identifiers remain in the output.

## Custom raw logs

Drop your own `.log`, `.log.gz`, or a `logs.zip` into the upload box to run the same scrubbing, rebranding, and time-shifting pipeline on it. Use **Reset to bundled samples** to return to the captured samples.

## Files

- `index.html`, `styles.css` — interface (paper / graphite themes)
- `src/samples.js` — exact text of the three captured sample logs
- `src/generator.js` — scrubber, rebranding, timeline rewrite, gzip + zip writers, upload reader
- `src/app.js` — UI wiring and live log preview

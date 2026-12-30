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

Both options serve `index.html`, `styles.css`, `404.html`, `_headers`, and `src/*.js`. Everything runs in the visitor's browser, including `.log.gz` and `logs.zip` creation.

## What it produces

Clicking **Download logs.zip** saves `logs.zip` containing exactly three files:

- `YYYY-MM-DD-1.log.gz`
- `YYYY-MM-DD-2.log.gz`
- `latest.log`

All three are generated fresh at click time using your current local date and clock: every `[HH:MM:SS]` entry is shifted onto the current timeline (preserving session order and gaps), and both `.log.gz` filenames use the day their session starts.

## Cleaning rules

Every log line is checked case-insensitively before packaging:

- `combined client`, `combinedclient`, `combined`, `client.jar` — mod entries, dependency trees, mixin/jar paths, stdout lines, and orphaned stack traces are removed.
- `apple-skin`, `appleskin`, `Mouse Tweaks`, `mousetweaks` — removed the same way (the file name hides Mouse Tweaks).
- Comma-separated lists (`Reloading ResourceManager: ...`) are filtered item by item, and `Loading N mods:` is recounted from the surviving mod tree.

The tool then brands two fresh mods into the Fabric mod list, resource manager list, startup lines, and module keybinds line. Defaults are `adin` and `echo` (`Adin 1.0.0` / `EchoClient 26.2`); change the two inputs to use other names.

A `CLEAN` badge verifies that zero forbidden identifiers remain in the output.

## Custom raw logs

Drop your own `.log`, `.log.gz`, or a `logs.zip` into the upload box to run the same scrubbing, rebranding, and time-shifting pipeline on it. Use **Reset to bundled samples** to return to the captured samples.

## Files

- `index.html`, `styles.css` — interface (paper / graphite themes)
- `src/samples.js` — exact text of the three captured sample logs
- `src/generator.js` — scrubber, rebranding, timeline rewrite, gzip + zip writers, upload reader
- `src/app.js` — UI wiring and live log preview

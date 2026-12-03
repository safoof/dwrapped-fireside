# dwrapped — the Discord Wrapped story site

Part 3 of the Discord Wrapped pipeline:

```
bot/ (export history)  →  wrapped/ (compute stats, per-person CSVs)  →  dwrapped-fireside/ (this repo, GitHub Pages)
```

A static website, with no build step and no server code. Each person opens the site and types the code they were sent (e.g. `K7QM-3XPA`). They then watch their year as a Spotify-Wrapped-style story: about 40 animated scenes, each with a teaser line and then the stat reveal, ending on a holographic summary card. You can tap through, hold to pause, and copy every scene as an image.

## What's in here

| path | what it is |
|---|---|
| `index.html` | start screen (code entry) and the story stage |
| `assets/scenes.js` | **the story**: every scene's teaser line, reveal layout, and which CSV columns it shows. Edit this to change the jokes |
| `assets/story.js` | the player: loads the CSV, builds scenes, progress bars, tap/hold/keys, PNG capture and the finale card |
| `assets/style.css` | themes, aurora gradients, grain, kinetic type, the holo card |
| `data/meta.json` | server name + year (written by the publish step) |
| `data/server.csv` | server-wide numbers (written by the publish step) |
| `data/u/<CODE>.csv` | one person's stats, with a header row and one value row (written by the publish step). Award highlights carry their own meaning (`highlight_N_meaning`, `server_awards_meaning`), shown as subtitles in the finale and the awards scene |
| `data/key.json` | tiny map of column → one-line meaning (~20 KB, no personal data), used as subtitles in the "fine print" scenes |
| `emojis/<id>.png\|gif`, `emojis/index.json` | images of the custom Discord emojis that appear in the published stats (copied by the publish step from the bot's emoji cache) |
| `assets/emoji.js` | turns `<:name:id>` / `<a:name:id>` tokens in the CSVs into inline images (local file first, Discord's CDN as a fallback) |
| `robots.txt`, `<meta name="robots" content="noindex">` | asks search engines not to index the site |
| `.nojekyll` | tells GitHub Pages to serve files as they are |

Every non-empty column in a person's CSV appears somewhere in their story. Columns no scene claims go to a "fine print" scene, and zero values go to a "things you never did" scene.

## How data gets here

From the `wrapped/` app, after you generate the Wrapped:

- **UI:** on the results page, click **Publish to your Wrapped website**. The site folder defaults to `../dwrapped-fireside`.
- **CLI:**
  ```bash
  cd ../wrapped
  python3 app.py publish --year 2026 --site ../dwrapped-fireside           # message quotes left out (default)
  python3 app.py publish --year 2026 --site ../dwrapped-fireside --quotes  # also publish quotes & links
  ```

Publishing replaces `data/u/`, `data/server.csv`, `data/meta.json`, `data/key.json` and `emojis/`. The code-to-person list is saved **privately** next to the wrapped outputs (`site_codes.csv`), never in this repo. DM each person their code.

## Preview locally

```bash
cd dwrapped-fireside
python3 -m http.server 8000
# open http://localhost:8000  (or http://localhost:8000/?code=ABCD-1234 to prefill a code)
```

Copy-to-clipboard needs `localhost` or HTTPS. GitHub Pages is HTTPS.

## Deploy to GitHub Pages

1. Create an empty GitHub repo named **`dwrapped-fireside`**. Private repos need a paid plan for Pages, so it will usually be public. Read the privacy note below first.
2. Push this folder. It's already `git init`-ed on `main`, with `origin` set to `https://github.com/safoof/dwrapped-fireside.git`:
   ```bash
   cd dwrapped-fireside
   git add -A
   git commit -m "Discord Wrapped"
   git push -u origin main
   ```
3. On GitHub, go to **Settings → Pages → Build and deployment**. Choose **Deploy from a branch**, then **main** and **/ (root)**, and click Save.
4. After a minute the site is live at `https://safoof.github.io/dwrapped-fireside/`. Send people `https://safoof.github.io/dwrapped-fireside/?code=THEIR-CODE`.

To update it, re-publish from the wrapped app, then commit and push again.

## Privacy

- **The site is public.** A code stops casual visitors, but it **is not security**. Anyone who browses the repo (or guesses a file name) can read every published CSV.
- **Message quotes are off by default.** These include first, last, longest and most-reacted messages, plus links, GIFs and the soundtrack. Only publish with `--quotes` if everyone in the Wrapped is OK with it.
- Avatars load from Discord's CDN. Nothing is sent anywhere else, except fonts from Google Fonts and the capture library from jsDelivr.

## Controls

| action | how |
|---|---|
| next / previous scene | tap the right 70% / left 30%, or press → / ← |
| pause | press and hold, the ❚❚ button, or Space |
| copy the current scene as a PNG | **Copy image**. If the clipboard is blocked, it falls back to sharing on mobile or a download. Pressing `C` also works |
| share | **Share** on phones. It uses the system share sheet |
| finale colors | pick a swatch under the summary card, then copy |
| exit | ✕ or Esc |

Respects `prefers-reduced-motion`.

## Design notes

- **Look.** It follows Spotify Wrapped's structure: one idea per screen, a teaser and then the reveal, oversized condensed numbers, and a shareable summary card. It uses Discord-flavoured palettes (blurple `#5865F2`, fuchsia `#EB459E`, green `#57F287`, yellow `#FEE75C`) and adds film grain so the gloss doesn't look plasticky. There's no Spotify branding.
- **Motion.** The background is drifting gradient blobs, moved by `transform` only and never blurred. Other moving parts:
  - spinning shapes and marquee bands
  - word-by-word teaser reveals and count-up numbers that pop
  - circle wipes from where you tapped
  - shine sweeps and holographic gradient text
- **Reflective finale.** The card has a color-dodge foil and a glare that follows the pointer. With no pointer, the light orbits on its own, and it uses the gyroscope on phones that allow it. On desktop the phone frame casts a mirrored reflection.
- **Capture** uses [SnapDOM](https://github.com/zumerlab/snapdom) 3.9.0, with modern-screenshot 4.7.0 as a fallback. Each scene's PNG is pre-rendered after its reveal, so Copy and Share respond instantly. Each image includes a small `discord wrapped · <year> · <server>` wordmark.
- **The monthly and hourly bar charts.** One series with neutral bars. The peak is in full ink and is the only bar with a direct label. Bars have rounded tops on a shared baseline with 2px gaps. Hover a bar for its exact value.

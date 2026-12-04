# dwrapped — the Discord Wrapped story site

Part 3 of the Discord Wrapped pipeline:

```
bot/ (export history)  →  wrapped/ (compute stats, per-person CSVs)  →  dwrapped-fireside/ (this repo, GitHub Pages)
```

A static website, with no build step and no server code. Each person opens the site and types the code they were sent (e.g. `K7QM-3XPA`). They then watch their year as a Spotify-Wrapped-style story: about 40 scenes, each with a teaser line and then the stat reveal, ending on a shareable summary ticket. You can tap through, hold to pause, and copy every scene as an image.

**The look** follows the [Fireside Recap design kit](https://tracksuitdev90.github.io/firesiderecap/design-kit/): every scene is one glass admission ticket (1000 × 1440 card pixels, perforation, stub, scalloped foot) with the member's hypercolor field, film grain and one accent colour per person, picked from their code and changeable with the 12 swatches under the ticket.

## What's in here

| path | what it is |
|---|---|
| `index.html` | start screen (a blank ticket with the code entry in its stub) and the story stage |
| `assets/scenes.js` | **the story**: every scene's teaser line, reveal layout, stub, fine print and which CSV columns it shows, plus the helpers that emit the ticket's components. The scene contract is documented at the top. Edit this to change the jokes |
| `assets/story.js` | the player: loads the CSV, builds one ticket per scene, fits busy tickets, progress bars, tap/hold/keys, accents, PNG capture and the finale ticket |
| `assets/style.css` | the ticket (layers, type, stub) and its components, built on the kit's tokens |
| `assets/kit/` | vendored from the design kit: `tokens.css`, `fonts/` (woff2 + `fonts.css`), `textures/grain.png`, `tiles/tile-<accent>.png` (glass emoji tiles), `svg/` (ticket outline, perforation, squircle, logo mark) |
| `data/meta.json` | server name + year (written by the publish step) |
| `data/server.csv` | server-wide numbers (written by the publish step) |
| `data/u/<CODE>.csv` | one person's stats, with a header row and one value row (written by the publish step). Award highlights carry their own meaning (`highlight_N_meaning`, `server_awards_meaning`), shown as subtitles in the finale and the awards scene |
| `data/key.json` | tiny map of column → one-line meaning (~20 KB, no personal data), used as subtitles in the "fine print" scenes |
| `emojis/<id>.png\|gif`, `emojis/index.json` | images of the custom Discord emojis that appear in the published stats (copied by the publish step from the bot's emoji cache) |
| `assets/emoji.js` | renders unicode emoji as Twemoji (jsDelivr, native glyph as a fallback) and turns `<:name:id>` / `<a:name:id>` tokens in the CSVs into inline images (local file first, Discord's CDN as a fallback) |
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
- Avatars load from Discord's CDN. Nothing is sent anywhere else, except emoji images (Twemoji) and the capture library from jsDelivr. Fonts are self-hosted.

## Controls

| action | how |
|---|---|
| next / previous scene | tap the right 70% / left 30%, or press → / ← |
| pause | press and hold, the ❚❚ button, or Space |
| copy the current scene as a PNG | **Copy image**. If the clipboard is blocked, it falls back to sharing on mobile or a download. Pressing `C` also works |
| share | **Share** on phones. It uses the system share sheet |
| ticket colour | pick one of the 12 swatches under the ticket. It recolours the whole story and is remembered for your code on this device |
| exit | ✕ or Esc |

Respects `prefers-reduced-motion`.

## Design notes

- **Look.** Each scene is a Fireside Recap ticket: backdrop glows → glass → hero field (a hypercolor gradient in the member's hues whose composition changes per scene and drifts slowly; the hello and finale tickets use the avatar in accent duotone) → sheen → grain → type and stub → glass edge → top grain. Three voices: Unbounded for names and numbers, Inter Tight for labels and lists, Instrument Serif italic for anything said with feeling (teasers, quotes, commentary), JetBrains Mono for counts. One accent per ticket.
- **Stub and fine print.** Below the perforation each ticket has three stub columns (a scene's own, or "Admit one" → name, "No." → scene number, "To be decided"), and the fine print along the foot explains the scene's main stat in plain English (from `data/key.json`).
- **Fit.** Busy tickets scale down together: the body's card pixel is multiplied by a fit factor until it sits between the head and the perforation, so the ratios stay the same. On screen, small type (labels, counts, fine print) is floored at 10–10.5 px.
- **Motion.** Teaser words rise in; on the reveal the teaser settles to the top of the body and the blocks, stub and fine print rise in; numbers count up. Tickets fly off the stack going forward and land back on top going back; the start ticket tears at the perforation; the finale prints in. All of it respects `prefers-reduced-motion`.
- **Charts** are built from the kit's marks: columns of perforation dots with the peak in accent, and the 22 px dot grid.
- **Capture** uses [SnapDOM](https://github.com/zumerlab/snapdom) 3.9.0, with modern-screenshot 4.7.0 as a fallback. The current ticket is cloned off-screen at the kit's native 1000 px width and exported as a 1000 × 1440 PNG of just the ticket: the silhouette is masked again on a canvas, so the corners, notches and scalloped foot are transparent. Each scene's PNG is pre-rendered after its reveal, so Copy and Share respond instantly.

## Credits

Design kit by tracksuitdev90 ([Fireside Recap](https://tracksuitdev90.github.io/firesiderecap/design-kit/)). Fonts (Unbounded, Inter Tight, Instrument Serif, JetBrains Mono) under the SIL Open Font License, via Fontsource. Emoji: [Twemoji](https://github.com/jdecked/twemoji), CC-BY 4.0.

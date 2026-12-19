/* Discord Wrapped — story engine, Fireside Recap edition.
 * Loads data/meta.json, asks for a code, loads data/u/<CODE>.csv, builds one Fireside ticket per
 * scene from scenes.js and plays them like stories: WAAPI progress bars, tap/hold/keyboard controls,
 * teaser → reveal, ticket-native transitions, one fixed colour per person (data/colors.json), PNG capture
 * of just the ticket silhouette (SnapDOM, modern-screenshot fallback). */
(function () {
  "use strict";

  const { SCENES, FINALE_USES, MONTH_NAMES, helpers } = window.WRAPPED_SCENES;
  const { esc, fmt } = helpers;
  const rich = helpers.rich || esc;   // escape + emoji -> <img> (emoji.js)
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Pacing: every scene stays up long enough to read it (~240 wpm), plus time for the reveal
  // animations / count-ups to settle and a beat for each tile, ranked row, chart day, etc.
  const WORD_MS = 250, ITEM_MS = 180;
  const TEASER = reduceMotion ? 900 : 1900, TEASER_MAX = 6000;    // the intro line ("You were pretty expressive…")
  const SETTLE_MS = reduceMotion ? 800 : 2000, BODY_MIN = 5200, BODY_MAX = 16000;
  const COUNT_MS = reduceMotion ? 1 : 1500;
  const MS_URL = "https://cdn.jsdelivr.net/npm/modern-screenshot@4.7.0/dist/index.js";
  const META_COLS = new Set(["display_name", "username", "avatar_url"]);

  // Ticket geometry, in card px (1000 × 1440): the body stacks up from 72 above the perforation
  // and may grow up to just under the head.
  const CARD_W = 1000, CARD_H = 1440, BODY_BOTTOM = 1120 - 72, BODY_TOP = 176, MIN_FIT = 0.5;
  const HERO_VARIANTS = 6;
  const ACCENTS = ["vermilion", "tangerine", "sunflower", "acid", "mint", "aqua", "cobalt", "violet", "orchid", "hot-pink", "blush", "pearl"];
  const DEFAULT_ACCENT = "vermilion";
  const ACCENT_CLASSES = ACCENTS.map((a) => "fs-accent-" + a);

  const stage = $("#stage"), scenesEl = $("#scenes"), barsEl = $("#bars"), ui = $("#ui");
  const actions = $("#actions"), copyBtn = $("#copyBtn"), shareBtn = $("#shareBtn"), replayBtn = $("#replayBtn");
  const pauseBtn = $("#pauseBtn"), toastEl = $("#toast"), whereEl = $("#where");
  const startEl = $("#start");

  let META = { server: "", period: "" };
  let SERVER = {};
  let KEY = {};          // column -> short plain-English meaning (data/key.json, optional)
  let COLORS = {};       // code -> "#rrggbb", each person's fixed colour (data/colors.json, optional)
  let story = [];        // [{def, el, dur, teaser, revealed, counts, blobP, blob}]
  let cur = -1;
  let progress = null;
  let paused = false;    // user pause (button / space / visibility)
  let held = false;      // press-and-hold pause
  let running = false;
  let code = "";
  let accent = DEFAULT_ACCENT;

  // ------------------------------------------------------------------ data
  function parseCSV(text) {
    text = text.replace(/^﻿/, "");
    const rows = [];
    let row = [], field = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; } else q = false;
        } else field += c;
      } else if (c === '"') q = true;
      else if (c === ",") { row.push(field); field = ""; }
      else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
      else if (c !== "\r") field += c;
    }
    if (field !== "" || row.length) { row.push(field); rows.push(row); }
    return rows.filter((r) => r.length > 1 || r[0] !== "");
  }

  function accessor(header, values) {
    const o = {};
    header.forEach((h, i) => (o[h.trim()] = values[i] == null ? "" : values[i]));
    const s = (k) => (o[k] == null ? "" : String(o[k]).trim());
    return {
      raw: o, header,
      s, has: (k) => s(k) !== "",
      n: (k) => { const v = s(k); if (v === "") return null; const x = Number(v.replace(/,/g, "")); return Number.isFinite(x) ? x : null; },
    };
  }

  const recapLine = () => (META.period === "all-time" ? "Recap, all time" : `Recap ${META.period}`);

  async function loadMeta() {
    try {
      const r = await fetch("data/meta.json", { cache: "no-store" });
      if (r.ok) META = await r.json();
    } catch { /* no data yet */ }
    try {
      const r = await fetch("data/key.json", { cache: "no-store" });
      if (r.ok) KEY = await r.json();
    } catch { /* optional */ }
    try {
      const r = await fetch("data/colors.json", { cache: "no-store" });
      if (r.ok) COLORS = await r.json();
    } catch { /* optional: without it everyone gets a kit colour picked from their code */ }
    try {
      const r = await fetch("data/server.csv", { cache: "no-store" });
      if (r.ok) for (const [k, v] of parseCSV(await r.text()).slice(1)) SERVER[k] = v;
    } catch { /* optional */ }
    META.serverStats = SERVER;
    META.period = String(META.period || new Date().getFullYear());
    $("#startTitle").textContent = META.server || "Discord";
    $("#startYear").textContent = recapLine();
    if (META.server) {
      $("#startSub").textContent = `Your year on ${META.server}, one ticket at a time.`;
    } else {
      $("#startSub").textContent = "No recap has been published here yet. Check back soon.";
    }
    document.title = META.server ? `${META.server} · ${recapLine()}` : "Discord Wrapped";
    fitTicket(startEl);
  }

  const normCode = (v) => {
    const raw = String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
    return raw.length > 4 ? raw.slice(0, 4) + "-" + raw.slice(4) : raw;
  };

  async function loadPerson(c) {
    const r = await fetch(`data/u/${encodeURIComponent(c)}.csv`, { cache: "no-store" });
    if (!r.ok) throw new Error(r.status === 404 ? "missing" : `HTTP ${r.status}`);
    const rows = parseCSV(await r.text());
    if (rows.length < 2) throw new Error("empty");
    return accessor(rows[0], rows[1]);
  }

  // ------------------------------------------------------------------ accent (one per person)
  // Each person has a fixed colour (data/colors.json). A kit colour uses its class; any other hex gets
  // the kit's tokens computed with the rule the kit was generated with (hue turns around the accent,
  // deep = accent at 30.2%) and its own recoloured glass tile, kit/tiles/tile-<hex>.png.
  const KIT_HEX = { vermilion: "#ff4d1f", tangerine: "#ff8c1a", sunflower: "#ffd23f", acid: "#c6f432", mint: "#3deb8f",
    aqua: "#3fd9e8", cobalt: "#4f7dff", violet: "#9d5cff", orchid: "#d86bff", "hot-pink": "#ff4fa3", blush: "#ff9ec7", pearl: "#ece5d8" };
  const ACCENT_PROPS = ["accent", "on-accent", "aura-a", "aura-b", "hue-1", "hue-2", "hue-3", "deep"].map((t) => "--fs-" + t)
    .concat("--fs-tile-img", "--sc-accent-name");
  const hexRGB = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
  const rgbHex = (rgb) => "#" + rgb.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0")).join("");
  function toHSL([r, g, b]) {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, dl = mx - mn;
    const s = dl ? dl / (1 - Math.abs(2 * l - 1)) : 0;
    let h = 0;
    if (dl) h = mx === r ? ((g - b) / dl) % 6 : mx === g ? (b - r) / dl + 2 : (r - g) / dl + 4;
    return [(h * 60 + 360) % 360, s * 100, l * 100];
  }
  function fromHSL(h, s, l) {
    h = ((h % 360) + 360) % 360; s = Math.min(100, Math.max(0, s)) / 100; l = Math.min(100, Math.max(0, l)) / 100;
    const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
    const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return rgbHex([r + m, g + m, b + m]);
  }
  const luminance = (hex) => hexRGB(hex).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0);
  const TICKET_LUM = luminance("#131315");
  // Names and big numbers are drawn in the accent on the dark ticket: a colour too dark to read there is
  // lifted (same hue and saturation) to 4:1 contrast, the darkest kit-like level.
  function readable(hex) {
    const [h, s] = toHSL(hexRGB(hex));
    let out = hex, l = toHSL(hexRGB(hex))[2];
    while ((luminance(out) + 0.05) / (TICKET_LUM + 0.05) < 4 && l < 100) out = fromHSL(h, s, ++l);
    return out;
  }
  function accentTokens(hex) {
    const [h, s, l] = toHSL(hexRGB(hex));
    return {
      "--fs-accent": hex, "--fs-on-accent": luminance(hex) < 0.36 ? "#ffffff" : "#0c0c0d",
      "--fs-aura-a": fromHSL(h + 48, s + 10, Math.min(97, l + 8)), "--fs-aura-b": fromHSL(h - 62, s + 10, l),
      "--fs-hue-1": fromHSL(h - 42, s, l), "--fs-hue-2": fromHSL(h + 165, s - 10, l), "--fs-hue-3": fromHSL(h - 85, s, l),
      "--fs-deep": rgbHex(hexRGB(hex).map((v) => v * 0.302)),
    };
  }
  // A kit name, or a "#rrggbb" (a kit colour's hex becomes its name); "" when it's neither.
  function normAccent(a) {
    if (ACCENTS.includes(a)) return a;
    const hex = /^#[0-9a-f]{6}$/i.test(a || "") ? a.toLowerCase() : "";
    return (hex && Object.keys(KIT_HEX).find((k) => KIT_HEX[k] === hex)) || hex;
  }
  function personAccent(c) {
    if (COLORS[c] && normAccent(COLORS[c])) return normAccent(COLORS[c]);
    let h = 2166136261;
    for (const ch of c) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    return ACCENTS[(h >>> 0) % ACCENTS.length];
  }
  function paintAccent(el, a) {
    el.classList.remove(...ACCENT_CLASSES);
    for (const p of ACCENT_PROPS) el.style.removeProperty(p);
    if (ACCENTS.includes(a)) { el.classList.add("fs-accent-" + a); return; }
    for (const [p, v] of Object.entries(accentTokens(readable(a)))) el.style.setProperty(p, v);
    el.style.setProperty("--fs-tile-img", `url("${new URL(`assets/kit/tiles/tile-${a.slice(1)}.png`, document.baseURI).href}")`);
    el.style.setProperty("--sc-accent-name", JSON.stringify(a.toUpperCase()));
  }
  function setAccent(a) {
    accent = normAccent(a) || DEFAULT_ACCENT;
    paintAccent(document.body, accent);
    for (const s of story) { paintAccent(s.el, accent); s.blobP = null; s.blob = null; }
  }

  // ------------------------------------------------------------------ building scenes
  const humanize = (k) => k.replace(/_pct$/, " %").replace(/_/g, " ").replace(/\b(\d+)\b/g, "#$1").replace(/^./, (c) => c.toUpperCase());
  const safe = (fn, fallback = "") => { try { return fn(); } catch (e) { console.warn(e); return fallback; } };
  const pad2 = (n) => String(n).padStart(2, "0");
  const displayName = (d) => d.s("display_name") || d.s("username") || "you";

  function finePrintScenes(d, leftovers) {
    const own = window.WRAPPED_SCENES.leftovers && safe(() => window.WRAPPED_SCENES.leftovers(d, leftovers, KEY), null);   // scenes.js builds these tickets
    if (Array.isArray(own)) return own;
    const isZero = (k) => /^0(\.0+)?$/.test(d.s(k));
    const zeros = leftovers.filter(isZero), rest = leftovers.filter((k) => !isZero(k));
    const out = [];
    const value = (k) => {
      const n = d.n(k);
      return n != null && !/date|year/.test(k) ? fmt(n) + (k.endsWith("_pct") ? "%" : "") : d.s(k);
    };
    const list = (keys) => helpers.specs(keys.map((k) => [esc(humanize(k)), rich(value(k)), KEY[k] ? esc(KEY[k]) : ""]));
    const per = Object.keys(KEY).length ? 7 : 11;          // rows are taller when they carry a meaning
    for (let i = 0; i < rest.length; i += per) {
      const chunk = rest.slice(i, i + per);
      out.push({
        id: "fine-print-" + (i / per + 1), uses: chunk,
        intro: () => (i ? "Still more? You were busy." : "And now, the fine print…"),
        body: () => `${helpers.label("Everything else we counted")}${list(chunk)}`,
        fine: "Every stat we counted shows up somewhere in your recap. These are the rest.",
      });
    }
    for (let i = 0; i < zeros.length; i += 12) {
      const chunk = zeros.slice(i, i + 12);
      out.push({
        id: "never-" + (i / 12 + 1), uses: chunk,
        intro: () => (i ? "…and a few more zeros." : "Things you <i>never</i> did this year…"),
        body: () => `${helpers.label("A perfect zero in")}${list(chunk)}
          ${helpers.line("Mysterious. Restrained. Iconic.", "dim small")}`,
        fine: "Zero is still a number. Non-transferable.",
      });
    }
    return out;
  }

  // ------------------------------------------------------------------ the finale
  // Two tickets close the story (both `finale`, both copyable, both keep their PNG cached):
  //  1. "finale-wins" — where you beat everyone: every highlight_N as a stub-style callout (rank as
  //     the label, the award in Unbounded, the number behind it in serif, what it measures in fine
  //     print). Skipped when the person has no highlights.
  //  2. "finale" — THE ticket, laid out like the kit's own card: name + aura under the photo, "This
  //     year your vibes were", messages sent + two more stats, most mentioned; stub = top emoji, most
  //     active, best at; the kit's fine print, personalised. The wrapped_summary is said first on a
  //     blank ticket, which then tears away at the perforation to show the printed one.
  // Each def lists the columns it actually rendered for this person in `uses` (buildStory counts
  // them as used); scenes.js FINALE_USES holds the ones it always shows.
  const countUp = (n) => `<span data-count="${n}">${fmt(n)}</span>`;
  const deCaps = (s) => String(s).replace(/\b[A-Z]{4,}\b/g, (w) => w[0] + w.slice(1).toLowerCase());   // "LOUDEST MEMBER" → "Loudest Member", "FM BOT MVP" stays
  const noEmoji = (s) => String(s || "").replace(/[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}️‍]/gu, "").trim();
  const STOP = new Set(["the", "most", "and", "with", "of", "in", "a", "an", "to", "their", "your"]);
  const words = (s) => String(s).toLowerCase().split(/[^\p{L}\p{N}#]+/u).filter((w) => w.length > 1 && !STOP.has(w));

  function winsOf(d) {
    const raw = [];
    for (let i = 1; i <= 6; i++) {
      const t = d.s(`highlight_${i}`);
      if (!t) continue;
      const [means = "", where = ""] = d.s(`highlight_${i}_meaning`).split(/\s+—\s+counted in\s+/);
      raw.push({ i, t, detail: d.s(`highlight_${i}_detail`), means, where });
    }
    // the channel most wins were counted in is named once, in the fine print
    const tally = {};
    for (const w of raw) if (w.where) tally[w.where] = (tally[w.where] || 0) + 1;
    const top = Object.keys(tally).sort((a, b) => tally[b] - tally[a])[0];
    const home = top && tally[top] > 1 ? top : "";
    const active = d.n("active_members");
    const wins = raw.map((w) => {
      const m = /^(#\d+|top\s+[\d.]+%)\s+(.+)$/i.exec(w.t);
      const rank = m ? m[1].replace(/^top/i, "Top") : "";
      const title = deCaps(m ? m[2] : w.t);
      let detail = w.detail;
      if (home) detail = detail.split(` in ${home}`).join("");
      detail = detail.split(/\s+·\s+/).filter((p) => !(rank && p.toLowerCase() === rank.toLowerCase())).join(" · ");
      // what it measures, unless the number already says it ("579 questions asked" ≈ "asked the most questions")
      const mw = words(w.means), dw = new Set(words(detail));
      const means = mw.length && mw.filter((x) => dw.has(x)).length / mw.length < 0.6 ? w.means : "";
      // voice ranks only count people with voice hours, a side channel's MVP only its posters: no "of <members>"
      const ownPool = /\bin voice\b/i.test(w.detail) || (/ in #/.test(w.detail) && !(home && w.detail.includes(` in ${home}`)));
      const lbl = /^#/.test(rank) && active && !ownPool ? `${rank} of ${fmt(active)}` : rank;
      return { i: w.i, rank, title, detail, means, label: lbl };
    });
    return { wins, home };
  }

  function finaleDefs(d) {
    const { label, ranked } = helpers;
    const name = displayName(d);
    const W = winsOf(d);
    const out = [];
    const where = META.period === "all-time" ? "over all time" : `in ${esc(META.period)}`;

    // ---- 1. where you beat everyone
    if (W.wins.length) {
      const uses = ["highlight_*", "display_name"];
      const cell = (w, k) => `<div class="fs-stat fin-win" style="--i:${k}">
          ${w.rank ? `<span class="fs-label"><b>${esc(w.rank)}</b>${w.label.slice(w.rank.length) ? esc(w.label.slice(w.rank.length)) : ""}</span>` : ""}
          <span class="fs-stub__value">${rich(w.title)}</span>
          ${w.detail ? `<span class="fs-stub__sub">${rich(w.detail)}</span>` : ""}
          ${w.means ? `<span class="fin-win__means">${rich(w.means)}</span>` : ""}
        </div>`;
      const stub = [];
      if (d.has("active_members")) { uses.push("active_members"); stub.push({ label: "Out of", value: countUp(d.n("active_members")), sub: "members" }); }
      if (d.has("power_level_display") && !W.wins.some((w) => /power level/i.test(w.title))) {
        uses.push("power_level_display", "power_level_top_percent");
        stub.push({ label: "Power level", value: esc(d.s("power_level_display").replace(/^LVL\s*/i, "")), sub: esc(helpers.topPct(d.s("power_level_top_percent")).toLowerCase()) });
      } else if (d.has("messages_rank")) {
        uses.push("messages_rank");
        stub.push({ label: "Server rank", value: `#${esc(d.s("messages_rank"))}`, sub: "by messages" });
      }
      while (stub.length < 3) stub.push({ label: "To be decided", empty: true });
      const n = d.n("active_members");
      out.push({
        id: "finale-wins", finale: true, settle: false, cls: "fin-wins-ticket", uses,
        intro: () => "Before we print your ticket… here’s where you beat <i>everyone</i>.",
        body: () => `<h1 class="fs-name fin-name">${rich(name)}</h1>
          <section class="fin-wins">${label("Where you beat everyone")}
            <div class="fs-stats fin-wins__grid${W.wins.length === 1 ? " fs-stats--1" : ""}">${W.wins.map(cell).join("")}</div>
          </section>`,
        stub: () => stub,
        fine: () => `Ranked against ${n ? fmt(n) + " " : ""}members${META.server ? ` of ${esc(META.server)}` : ""} ${where}.`
          + (W.home ? `<span class="fin-opt"> Counted in ${rich(W.home)} unless it says otherwise.</span>` : ""),
      });
    }

    // ---- 2. the ticket
    const uses = ["display_name", "avatar_url", "wrapped_summary"];
    const blocks = [];
    if (d.has("vibe")) {
      uses.push("vibe");
      blocks.push(`<section>${label("This year your vibes were")}<p class="fs-quote">“${rich(d.s("vibe"))}”</p></section>`);
    } else if (d.has("persona")) {
      uses.push("persona");
      blocks.push(`<section>${label("This year you were")}<p class="fs-quote">“${rich(d.s("persona"))}”</p></section>`);
    }
    // messages sent across the row, then the best two of the rest
    const two = [];
    if (d.n("voice_hours") > 0) two.push(["Voice hours", countUp(Math.round(d.n("voice_hours"))), "voice_hours"]);
    if (d.has("messages_rank")) two.push(["Server rank", `#${esc(d.s("messages_rank"))}`, "messages_rank"]);
    if (d.has("power_level_display")) two.push(["Power level", esc(d.s("power_level_display").replace(/^LVL\s*/i, "")), "power_level_display"]);
    if (d.n("active_days") > 0) two.push(["Days active", countUp(d.n("active_days")), "active_days"]);
    if (d.n("reactions_received") > 0) two.push(["Reactions", countUp(d.n("reactions_received")), "reactions_received"]);
    let row = null;
    if (d.has("messages_sent")) {
      uses.push("messages_sent");
      const top = d.s("top_percent_chatters");
      if (top) uses.push("top_percent_chatters");
      row = ["Messages sent", countUp(d.n("messages_sent")), top ? `${esc(helpers.topPct(top).toLowerCase())} of the server` : ""];
    } else if (two.length) {
      const [l, v, k] = two.shift();
      row = [l, v, ""]; uses.push(k);
    }
    const pair = two.slice(0, 2);
    pair.forEach(([, , k]) => uses.push(k));
    if (row) {
      blocks.push(`<section class="fs-stats">
        <div class="fs-stat fs-stat--row"><span class="fs-label">${row[0]}</span><span class="fs-stat__value">${row[1]}</span>${row[2] ? `<span class="fs-stub__sub">${row[2]}</span>` : ""}</div>
        ${pair.map(([l, v]) => `<div class="fs-stat"><span class="fs-label">${l}</span><span class="fs-stat__value">${v}</span></div>`).join("")}
      </section>`);
    }
    let people = [1, 2, 3].map((i) => ({ name: d.s(`top_mentioned_${i}`), value: d.s(`top_mentioned_${i}_count`), i })).filter((p) => p.name);
    let peopleLabel = "Most mentioned";
    if (people.length) people.forEach((p) => uses.push(`top_mentioned_${p.i}`, `top_mentioned_${p.i}_count`));
    else {
      people = [1, 2, 3].map((i) => ({ name: d.s(`sidekick_${i}`), i })).filter((p) => p.name);
      people.forEach((p) => uses.push(`sidekick_${p.i}`));
      peopleLabel = "Your people";
    }
    if (people.length) blocks.push(`<section>${label(peopleLabel)}${ranked(people, "times", { vertical: false })}</section>`);

    // stub: top emoji · most active · best at (then peak hour, home channel, the kit's "To be decided")
    const stub = [];
    const emo = d.s("top_emoji_1") ? "top_emoji_1" : d.s("favorite_react_1") ? "favorite_react_1" : "";
    if (emo) { uses.push(emo); stub.push({ label: emo === "top_emoji_1" ? "Top emoji" : "Top react", tile: d.s(emo) }); }
    if (d.has("most_active_month")) {
      const m = d.s("most_active_month"), wd = d.s("most_active_weekday");
      uses.push("most_active_month");
      if (wd) uses.push("most_active_weekday");
      stub.push({ label: "Most active", value: esc(MONTH_NAMES[m] || m), sub: wd ? esc(/s$/i.test(wd) ? wd : wd + "s") : "" });
    }
    const best = W.wins[0];
    if (best) stub.push(best.rank ? { label: "Best at", value: esc(best.rank), sub: rich(best.title) } : { label: "Best at", sub: rich(best.title) });
    if (stub.length < 3 && d.has("peak_hour")) {
      uses.push("peak_hour");
      const ct = noEmoji(d.s("chronotype"));
      if (ct) uses.push("chronotype");
      stub.push({ label: "Peak hour", value: esc(d.s("peak_hour")), sub: esc(ct) });
    }
    if (stub.length < 3 && d.has("top_channel_1")) { uses.push("top_channel_1"); stub.push({ label: "Home channel", value: rich(d.s("top_channel_1")) }); }
    if (stub.length < 3 && d.n("longest_streak_days") > 1) { uses.push("longest_streak_days"); stub.push({ label: "Best streak", value: countUp(d.n("longest_streak_days")), sub: "days in a row" }); }
    if (stub.length < 3 && d.n("active_days") > 0 && !uses.includes("active_days")) { uses.push("active_days"); stub.push({ label: "Days active", value: countUp(d.n("active_days")), sub: "this year" }); }
    if (stub.length < 2) stub.push({ label: "Admit one", value: rich(name) });
    while (stub.length < 3) stub.push({ label: "To be decided", empty: true });

    const fire = /fireside/i.test(META.server || "") ? "by the fire" : `on ${esc(META.server || "the server")}`;
    out.push({
      id: "finale", finale: true, print: true, tear: true, photo: true, settle: false, cls: "fin-main", uses,
      intro: () => (d.has("wrapped_summary") ? rich(d.s("wrapped_summary"))
        : `And here it is: your ${META.period === "all-time" ? "all-time" : esc(META.period)} on ${esc(META.server || "the server")}, printed.`),
      body: () => `<h1 class="fs-name fin-name">${rich(name)}</h1>${blocks.join("")}`,
      stub: () => stub.slice(0, 3),
      // the kit's line, personalised. The middle sentence steps aside when it would need a 3rd line.
      fine: () => `Good for one (1) more year ${fire}. <span class="fin-opt">Non-transferable, non-refundable, deeply appreciated. </span>`
        + `Thank you for being here, ${rich(name)}.`,
    });
    return out;
  }

  // Finale fitting (called from fitTicket, the ticket is laid out as revealed):
  // the name stays on one line by shrinking (down to NAME_MIN of the kit size), the photo field is
  // sized so it has faded out where the name starts (the kit's hero fades from 40% of its height,
  // and the name sits below the photo), and the fine print drops its optional words before it
  // would need a third line.
  const NAME_MIN = 0.6;
  function fitNames(el) {
    for (const n of $$(".fin-name", el)) {
      n.style.setProperty("--ns", "1");
      n.classList.add("is-oneline");
      const w = n.clientWidth, sw = n.scrollWidth;
      if (!w || sw <= w + 1) continue;
      const k = Math.max(NAME_MIN, (w / sw) * 0.985);
      n.style.setProperty("--ns", k.toFixed(3));
      if (sw * k > w + 1) n.classList.remove("is-oneline");
    }
  }
  function fitFinale(el) {
    const u = el.clientWidth / CARD_W;
    const hero = $(".fs-hero--photo", el), nm = $(".fin-name", el), body = $(".fs-body", el);
    if (hero && nm && body && u) {
      const top = (body.offsetTop + nm.offsetTop) / u;          // card px; offsets ignore transforms
      hero.style.setProperty("--fs-hero-height", String(Math.round(clamp(top / 0.78, 280, 640))));
    }
    const fine = $(".fs-fineprint", el);
    if (fine) {
      fine.classList.remove("is-short");
      if (fine.scrollHeight > fine.clientHeight + 2) fine.classList.add("is-short");
    }
  }

  // Stub: up to 3 columns. Scene-supplied columns first, the ticket defaults fill the rest in place.
  function stubHTML(def, d, idx, total) {
    const ctx = { index: idx, total, name: displayName(d) };
    const own = def.stub ? safe(() => (typeof def.stub === "function" ? def.stub(d, META, ctx) : def.stub), null) : null;
    if (typeof own === "string" && own.trim()) return { html: own, own: true };
    const defaults = [
      { label: "Admit one", value: esc(ctx.name) },
      { label: "No.", value: pad2(idx + 1), sub: `of ${total}` },
      { label: "To be decided", empty: true },
    ];
    const cols = [0, 1, 2].map((i) => {
      const c = Array.isArray(own) ? own[i] : null;
      return c != null && c !== "" && c !== false ? { c, own: true } : { c: defaults[i], own: false };
    });
    return { html: cols.map(({ c, own: mine }) => stubCol(c, mine)).join(""), own: cols.some((x) => x.own) };
  }

  function stubCol(c, own) {
    const attr = `class="fs-stub__col"${own ? " data-own" : ""}`;
    if (typeof c === "string") return `<div ${attr}>${c}</div>`;
    const lbl = c.label ? `<span class="fs-label">${c.label}</span>` : "";
    if (c.tile) return `<div ${attr}>${lbl}${helpers.tile(c.tile)}</div>`;
    if (c.empty) return `<div ${attr}>${lbl}<span class="fs-stub__empty"></span></div>`;
    const v = typeof c.value === "number" ? fmt(c.value) : c.value;
    return `<div ${attr}>${lbl}${v != null && v !== "" ? `<span class="fs-stub__value">${v}</span>` : ""}${c.sub ? `<span class="fs-stub__sub">${c.sub}</span>` : ""}</div>`;
  }

  // Fine print: the scene's own, else the plain-English meaning of its main stat (data/key.json).
  function fineHTML(def, d) {
    if (def.fine) {
      const f = typeof def.fine === "function" ? safe(() => def.fine(d, META)) : def.fine;
      if (f) return f;
    }
    for (const u of def.uses || []) {
      if (u.endsWith("*")) {
        const p = u.slice(0, -1);
        const k = Object.keys(KEY).find((x) => x.startsWith(p) && d.has(x)) || Object.keys(KEY).find((x) => x.startsWith(p));
        if (k) return esc(KEY[k]);
      } else if (KEY[u]) return esc(KEY[u]);
    }
    return "";
  }

  const bigAvatar = (url) => url.replace(/([?&]size=)\d+/, "$1512");

  function sceneHTML(def, d, idx, total) {
    const intro = safe(() => def.intro(d, META)) || "";
    const body = safe(() => def.body(d, META)) || "";
    const stub = stubHTML(def, d, idx, total);
    const fine = fineHTML(def, d);
    const avatar = def.photo && /^https:\/\//.test(d.s("avatar_url")) ? bigAvatar(d.s("avatar_url")) : "";
    return `
      <div class="fs-layer fs-backdrop"></div>
      <div class="fs-layer fs-glass"></div>
      <div class="fs-layer fs-hero fs-hero--v${idx % HERO_VARIANTS}${avatar ? " fs-hero--photo" : ""}">${avatar
        ? `<img class="fs-hero__img" src="${esc(avatar)}" crossorigin="anonymous" alt="" draggable="false">` : ""}</div>
      <div class="fs-layer fs-sheen"></div>
      <div class="fs-layer fs-grain"></div>
      <div class="fs-layer fs-perforation"></div>
      <header class="fs-head">
        <p class="fs-title">${esc(META.server || "Discord")}</p>
        <p class="fs-subtitle">${esc(recapLine())}</p>
      </header>
      <div class="fs-body">
        ${intro ? `<p class="fs-intro">${intro}</p>` : ""}
        ${body}
      </div>
      <section class="fs-stub${stub.own ? " has-own" : ""}">${stub.html}</section>
      ${fine ? `<p class="fs-fineprint">${fine}</p>` : ""}
      <div class="fs-layer fs-edge"></div>
      <div class="fs-layer fs-grain fs-grain--top"></div>`;
  }

  // Tickets cut from the story. Their stats still count as used, so they don't fall through to "fine print";
  // "never" also cuts the "Things you never did" pages.
  const HIDDEN = new Set(["power", "first-words", "eras", "convos", "twin", "catchphrase", "words", "laughs", "tone",
    "manners", "essay", "soundtrack", "extras", "voice", "never"]);
  const hidden = (id) => HIDDEN.has(id) || HIDDEN.has(String(id).replace(/-\d+$/, ""));

  function buildStory(d) {
    const shown = SCENES.filter((sc) => !hidden(sc.id) && safe(() => sc.when(d, META), false));
    const used = new Set(META_COLS), prefixes = [];
    for (const sc of SCENES.filter((s) => shown.includes(s) || hidden(s.id)))
      for (const u of sc.uses || []) (u.endsWith("*") ? prefixes.push(u.slice(0, -1)) : used.add(u));
    const finale = safe(() => finaleDefs(d), []);
    for (const u of [...FINALE_USES, ...finale.flatMap((f) => f.uses || [])]) (u.endsWith("*") ? prefixes.push(u.slice(0, -1)) : used.add(u));
    const leftovers = d.header.filter((k) => d.has(k) && !used.has(k) && !prefixes.some((p) => k.startsWith(p)));

    const defs = [...shown];
    const fine = finePrintScenes(d, leftovers).filter((s) => !hidden(s.id));
    const at = defs.findIndex((s) => ["awards", "persona", "vibe"].includes(s.id));
    defs.splice(at < 0 ? defs.length : at, 0, ...fine);
    defs.push(...finale);

    scenesEl.innerHTML = "";
    story = defs.map((def, i) => {
      const el = document.createElement("section");
      el.className = `scene is-story fs-ticket${def.finale ? " is-finale" : ""}${def.settle === false ? " no-settle" : ""}${def.cls ? " " + def.cls : ""}`;
      el.dataset.id = def.id;
      paintAccent(el, accent);
      el.setAttribute("aria-roledescription", "ticket");
      el.innerHTML = sceneHTML(def, d, i, defs.length);
      splitWords($(".fs-intro", el));
      $$(".fs-body > :not(.fs-intro)", el).forEach((c, k) => c.style.setProperty("--k", k));
      $$(".fs-stub > *", el).forEach((c, k) => c.style.setProperty("--k", k));
      const items = $$(".fs-stats > .fs-stat, .fs-list li, .fs-emoji, .fs-specs dt, .day, .era, .trophies > span", el).length;
      const intro = $(".fs-intro", el);
      const readable = [...$$(".fs-body > :not(.fs-intro)", el), ...$$(".fs-stub__col[data-own]", el)];
      const words = readable.reduce((n, c) => n + wordCount(c), 0);
      const teaser = clamp(900 + wordCount(intro) * WORD_MS, TEASER, TEASER_MAX);
      const body = clamp(SETTLE_MS + words * WORD_MS + items * ITEM_MS, BODY_MIN, BODY_MAX);
      const dur = Math.max(def.dur || 0, teaser + body);
      scenesEl.appendChild(el);
      return { def, el, dur, teaser, revealed: false, counts: [] };
    });

    barsEl.innerHTML = story.map(() => "<i><b></b></i>").join("");
    barsEl.setAttribute("aria-valuemax", String(story.length));
  }

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  // Words a person actually reads — skips lone rank digits ("1", "2."), emoji and decorative symbols.
  function wordCount(el) {
    if (!el) return 0;
    const parts = [], walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) parts.push(walk.currentNode.nodeValue);   // "271" + "people" stay two words
    return parts.join(" ").split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w) && !/^\d\.?$/.test(w)).length;
  }

  function splitWords(el) {
    if (!el) return;
    let i = 0;
    const walk = (node) => {
      for (const child of [...node.childNodes]) {
        if (child.nodeType === 3) {
          const frag = document.createDocumentFragment();
          const parts = child.textContent.split(/(\s+)/);
          for (const p of parts) {
            if (!p) continue;
            if (/^\s+$/.test(p)) { frag.appendChild(document.createTextNode(" ")); continue; }
            const o = document.createElement("span"), n = document.createElement("span");
            o.className = "w"; n.textContent = p; n.style.setProperty("--i", i++);
            o.appendChild(n); frag.appendChild(o);
          }
          child.replaceWith(frag);
        } else if (child.nodeType === 1 && child.tagName === "IMG") {
          // an emoji image rises in with its place in the sentence instead of showing up first
          const o = document.createElement("span"), n = document.createElement("span");
          o.className = "w"; n.style.setProperty("--i", i++);
          child.replaceWith(o); n.appendChild(child); o.appendChild(n);
        } else if (child.nodeType === 1) walk(child);
      }
    };
    walk(el);
  }

  // ------------------------------------------------------------------ fitting
  // Busy tickets scale down together: the body's card pixel (--u) is multiplied by --fit until the
  // body fits between the head and the perforation. Stat values that are too wide for their column
  // shrink per group (--vs on .fs-stats / .fs-stat / .fs-stub__col), so a grid keeps one size.
  function fitGroup(g, values) {
    g.style.removeProperty("--vs");
    let vs = 1;
    for (const v of values) {
      if (v.clientWidth && v.scrollWidth > v.clientWidth + 1) vs = Math.min(vs, (v.clientWidth / v.scrollWidth) * 0.98);
    }
    if (vs < 1) g.style.setProperty("--vs", Math.max(0.3, vs).toFixed(3));
  }
  function fitValues(el) {
    for (const g of $$(".fs-body .fs-stats", el)) fitGroup(g, $$(".fs-stat__value", g));
    for (const g of $$(".fs-body .fs-stat, .fs-body .fs-callout", el)) {
      if (!g.closest(".fs-stats")) fitGroup(g, $$(".fs-stat__value, .fs-stub__value", g));
    }
  }

  function fitTicket(el) {
    if (!el) return;
    const body = $(".fs-body", el), W = el.clientWidth;
    if (!body || !W) return;
    const u = W / CARD_W;
    el.classList.add("is-measuring");
    body.style.setProperty("--fit", "1");
    fitValues(el);
    const finale = el.classList.contains("is-finale");
    if (finale) fitNames(el);
    const avail = (BODY_BOTTOM - BODY_TOP) * u;
    let fit = 1;
    for (let k = 0; k < 6; k++) {
      const h = body.offsetHeight;
      if (h <= avail + 0.5 || fit <= MIN_FIT) break;
      fit = Math.max(MIN_FIT, fit * (avail / h) * 0.995);
      body.style.setProperty("--fit", fit.toFixed(4));
    }
    el.dataset.fit = fit.toFixed(2);
    for (const g of $$(".fs-stub__col", el)) fitGroup(g, $$(".fs-stub__value", g));
    if (finale) fitFinale(el);
    el.classList.remove("is-measuring");
  }

  // ------------------------------------------------------------------ count-ups
  const nf = (dec) => new Intl.NumberFormat("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  function prepareCounts(sc) {
    sc.counts = $$("[data-count]", sc.el).map((el) => {
      const to = Number(el.dataset.count), dec = Number(el.dataset.decimals || 0);
      const f = nf(dec);
      el.textContent = f.format(0);
      return { el, to, f, done: false };
    });
  }
  function updateCounts(sc, t) {
    for (const c of sc.counts) {
      if (c.done) continue;
      const p = Math.min(1, Math.max(0, (t - 450) / COUNT_MS));
      c.el.textContent = c.f.format(c.to * (p >= 1 ? 1 : 1 - Math.pow(2, -10 * p)));
      if (p >= 1) c.done = true;
    }
  }
  function finishCounts(sc) { for (const c of sc.counts) { c.el.textContent = c.f.format(c.to); c.done = true; } }

  // ------------------------------------------------------------------ playback
  function resetScene(sc) {
    sc.revealed = false;
    sc.el.classList.remove("revealed", "play");
    void sc.el.offsetWidth;          // restart CSS animations
    fitTicket(sc.el);
    prepareCounts(sc);
    sc.el.classList.add("play");
  }

  // Teaser → reveal: the intro (quote size, sitting on the perforation) settles to subtitle size at
  // the top of the body (FLIP), and the body, stub and fine print rise in.
  function reveal(sc) {
    sc.revealed = true;
    // `tear` (the finale): the blank ticket carrying the teaser tears away at the perforation,
    // uncovering the printed ticket underneath (cloned before .revealed, so it shows the teaser state)
    if (sc.def.tear && sc.el.classList.contains("is-active") && !sc.el.classList.contains("is-capture")) tearAway(sc.el);
    const intro = $(".fs-intro", sc.el);
    const settle = intro && !reduceMotion && !sc.el.classList.contains("no-settle") && sc.el.classList.contains("is-active");
    const first = settle ? intro.getBoundingClientRect() : null;
    const fs0 = settle ? parseFloat(getComputedStyle(intro).fontSize) || 1 : 1;
    sc.el.classList.add("revealed");
    if (first && first.height) {
      const last = intro.getBoundingClientRect();
      const fs1 = parseFloat(getComputedStyle(intro).fontSize) || fs0;
      const k = Math.min(2, Math.max(1, fs0 / fs1));
      intro.classList.add("is-settling");
      intro.animate([
        { transform: `translate(${first.left - last.left}px, ${first.top - last.top}px) scale(${k})`, opacity: 0.85 },
        { transform: "none", opacity: 1 },
      ], { duration: 620, easing: "cubic-bezier(.2,.8,.2,1)" }).onfinish = () => intro.classList.remove("is-settling");
    }
  }

  function setCounter(n) {
    if (whereEl) whereEl.textContent = story.length ? `${pad2(n + 1)} / ${pad2(story.length)}` : "";
  }

  // Ticket-native transitions: forward, the top ticket flies off the stack and the next one comes up
  // from underneath; back, the previous ticket lands back on top. The finale prints in.
  const EASE_OUT = "cubic-bezier(.2,.8,.2,1)", EASE_IN = "cubic-bezier(.55,0,.75,.25)";
  function transition(prev, sc, dir) {
    const els = [prev.el, sc.el];
    const done = () => els.forEach((e) => { e.style.zIndex = ""; });
    if (reduceMotion) {
      sc.el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180 });
      const a = prev.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: "forwards" });
      a.onfinish = () => { prev.el.classList.remove("is-leaving"); a.cancel(); done(); };
      return;
    }
    if (sc.def.print && dir > 0) {
      sc.el.style.zIndex = 3; prev.el.style.zIndex = 2;
      sc.el.animate([
        { clipPath: "inset(0 0 100% 0)", transform: "translateY(-7%)" },
        { clipPath: "inset(0 0 0% 0)", transform: "none" },
      ], { duration: 760, easing: "cubic-bezier(.3,.7,.2,1)" });
      const a = prev.el.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(.94) translateY(3%)" }], { duration: 600, easing: EASE_IN, fill: "forwards" });
      a.onfinish = () => { prev.el.classList.remove("is-leaving"); a.cancel(); done(); };
      return;
    }
    if (dir > 0) {
      prev.el.style.zIndex = 3; sc.el.style.zIndex = 2;
      const a = prev.el.animate([
        { transform: "none", opacity: 1 },
        { transform: "translate(-118%, -4%) rotate(-9deg)", opacity: 0.6 },
      ], { duration: 520, easing: EASE_IN, fill: "forwards" });
      sc.el.animate([{ transform: "translateY(2.5%) scale(.94)", opacity: 0.4 }, { transform: "none", opacity: 1 }], { duration: 560, easing: EASE_OUT });
      a.onfinish = () => { prev.el.classList.remove("is-leaving"); a.cancel(); done(); };
    } else {
      sc.el.style.zIndex = 3; prev.el.style.zIndex = 2;
      sc.el.animate([
        { transform: "translate(-118%, -4%) rotate(-9deg)", opacity: 0.6 },
        { transform: "none", opacity: 1 },
      ], { duration: 520, easing: EASE_OUT });
      const a = prev.el.animate([{ transform: "none", opacity: 1 }, { transform: "translateY(2.5%) scale(.94)", opacity: 0 }], { duration: 520, easing: EASE_OUT, fill: "forwards" });
      a.onfinish = () => { prev.el.classList.remove("is-leaving"); a.cancel(); done(); };
    }
  }

  // A ticket tears at the perforation: the body lifts away, the stub drops (the start ticket, and
  // the finale's teaser ticket). The halves are clones laid over the stage.
  function tearAway(el) {
    if (reduceMotion) return;
    const r = 1120 / CARD_H * 100;
    const parts = [
      { clip: `inset(0 0 ${100 - r}% 0)`, to: "translate(-3%, -26%) rotate(-5deg)", dur: 700, ease: "cubic-bezier(.4,0,.6,1)" },
      { clip: `inset(${r}% 0 0 0)`, to: "translate(4%, 34%) rotate(7deg)", dur: 620, ease: EASE_IN },
    ];
    for (const p of parts) {
      const c = el.cloneNode(true);
      c.removeAttribute("id");
      c.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id"));
      c.setAttribute("aria-hidden", "true");
      c.inert = true;
      c.classList.remove("is-active", "is-leaving", "play");   // a still copy: no entrance animations replay
      c.classList.add("is-tearing");
      c.style.zIndex = "";
      c.style.clipPath = p.clip;
      stage.appendChild(c);
      const a = c.animate([{ transform: "none", opacity: 1 }, { transform: p.to, opacity: 0 }], { duration: p.dur, easing: p.ease, fill: "forwards" });
      a.onfinish = () => c.remove();
    }
  }

  function show(n) {
    if (!story.length) return;
    if (paused && !document.hidden) setPaused(false);   // navigating always resumes (story apps do the same)
    n = Math.max(0, Math.min(n, story.length - 1));
    $$(".is-story.is-tearing", stage).forEach((c) => c.remove());   // a finale tear still in flight
    const prevIdx = cur, prev = story[cur], sc = story[n];
    cur = n;
    $$(".bars b").forEach((b, k) => {
      b.getAnimations().forEach((a) => a.cancel());
      b.style.transform = `scaleX(${k < n ? 1 : 0})`;
    });
    progress = $$(".bars b")[n].animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: sc.dur, fill: "forwards" });
    if (paused || held) progress.pause();
    progress.onfinish = () => { if (cur === n && n < story.length - 1) show(n + 1); };
    barsEl.setAttribute("aria-valuenow", String(n + 1));
    setCounter(n);

    story.forEach((s) => {
      if (s !== sc && s !== prev) {
        s.el.classList.remove("is-active", "is-leaving");
        s.el.getAnimations().forEach((a) => a.cancel());
        s.el.style.zIndex = "";
      }
    });
    if (prev && prev !== sc) {
      prev.el.getAnimations().forEach((a) => a.cancel());
      prev.el.classList.remove("is-active");
      prev.el.classList.add("is-leaving");
    }
    sc.el.getAnimations().forEach((a) => a.cancel());
    sc.el.style.zIndex = "";
    sc.el.classList.remove("is-leaving");
    sc.el.classList.add("is-active");
    resetScene(sc);
    if (prev && prev !== sc) transition(prev, sc, n > prevIdx ? 1 : -1);
    updateActions();
    // only keep the current scene's PNG cached (they're big)
    story.forEach((s) => { if (s !== sc && !s.def.finale) { s.blobP = null; s.blob = null; } });
  }

  function next() { if (cur < story.length - 1) show(cur + 1); }
  function back() { show(cur - 1); }

  function tick() {
    const sc = story[cur];
    if (running && sc && progress) {
      const t = progress.currentTime || 0;
      if (!sc.revealed && t >= sc.teaser) reveal(sc);
      if (sc.revealed) updateCounts(sc, t - sc.teaser);
      if (sc.revealed && !sc.blobP && t - sc.teaser > 2900 && !held) precapture(sc);
    }
    requestAnimationFrame(tick);
  }

  const PAUSE_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="2.5" width="3" height="11" rx="1"/><rect x="9.5" y="2.5" width="3" height="11" rx="1"/></svg>';
  const PLAY_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 2.8v10.4a.8.8 0 0 0 1.2.7l8.2-5.2a.8.8 0 0 0 0-1.4L5.7 2.1a.8.8 0 0 0-1.2.7Z"/></svg>';
  function setPaused(p) {
    paused = p;
    if (progress) (p || held ? progress.pause() : progress.play());
    stage.classList.toggle("paused", p);
    pauseBtn.innerHTML = p ? PLAY_ICON : PAUSE_ICON;
    pauseBtn.setAttribute("aria-label", p ? "Play" : "Pause");
  }

  // ------------------------------------------------------------------ capture
  // Exports are transparent PNGs of just the ticket (1000 × 1440, like the kit's). The current
  // ticket is cloned off-screen at the kit's native width (so no on-screen legibility floors kick in),
  // refitted, captured, then masked to the ticket silhouette on a canvas, so the corners, side
  // notches and scalloped foot are transparent whatever the capture library does with CSS masks.
  function loadScript(src) {
    return new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s);
    });
  }

  function settle(sc) {
    for (const a of sc.el.getAnimations({ subtree: true })) {
      const t = a.effect && a.effect.getTiming ? a.effect.getTiming() : null;
      if (t && t.iterations !== Infinity) { try { a.finish(); } catch { /* ignore */ } }
    }
    finishCounts(sc);
    if (!sc.revealed) reveal(sc);
  }

  let ticketPath = null;
  function silhouette() {
    if (ticketPath) return ticketPath;
    const v = getComputedStyle(document.documentElement).getPropertyValue("--fs-ticket-mask");
    const m = /d='([^']+)'/.exec(decodeURIComponent(v.replace(/^url\(["']?|["']?\)$/g, "")));
    ticketPath = new Path2D(m ? m[1] : `M0 0H${CARD_W}V${CARD_H}H0Z`);
    return ticketPath;
  }

  async function maskToTicket(blob) {
    const img = await (window.createImageBitmap ? createImageBitmap(blob) : new Promise((res, rej) => {
      const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(blob);
    }));
    const c = document.createElement("canvas");
    c.width = img.width; c.height = img.height;
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0);
    g.globalCompositeOperation = "destination-in";
    g.scale(c.width / CARD_W, c.height / CARD_H);
    g.fill(silhouette());
    return await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("toBlob failed"))), "image/png"));
  }

  function imagesReady(root, ms = 4000) {
    const imgs = $$("img", root).filter((i) => !i.complete);
    return Promise.race([
      Promise.all(imgs.map((i) => new Promise((r) => { i.addEventListener("load", r, { once: true }); i.addEventListener("error", r, { once: true }); }))),
      new Promise((r) => setTimeout(r, ms)),
    ]);
  }

  async function renderPNG(sc) {
    settle(sc);
    const host = document.createElement("div");
    host.className = "capture-host";
    host.setAttribute("aria-hidden", "true");
    const clone = sc.el.cloneNode(true);
    clone.classList.remove("is-leaving", "play");
    clone.classList.add("is-capture", "is-active", "revealed");
    clone.removeAttribute("style");
    clone.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id"));
    clone.querySelectorAll(".no-capture").forEach((n) => n.remove());
    clone.querySelectorAll(".is-settling").forEach((n) => n.classList.remove("is-settling"));
    paintAccent(clone, accent);
    host.appendChild(clone);
    document.body.appendChild(host);
    try {
      await imagesReady(clone);
      fitTicket(clone);
      let blob = null;
      if (window.snapdom) {
        try {
          blob = await window.snapdom.toBlob(clone, {
            type: "png", format: "png", scale: 1, dpr: 1, embedFonts: true, backgroundColor: null,
            exclude: [".no-capture"], excludeMode: "remove",
          });
        } catch (e) { console.warn("snapdom failed, trying modern-screenshot", e); }
      }
      if (!blob) {
        if (!window.modernScreenshot) await loadScript(MS_URL);
        blob = await window.modernScreenshot.domToBlob(clone, {
          scale: 1, filter: (n) => !(n.classList && n.classList.contains("no-capture")),
        });
      }
      return await maskToTicket(blob);
    } finally {
      host.remove();
    }
  }

  function getBlob(sc) {
    if (!sc.blobP) {
      sc.blobP = renderPNG(sc);
      sc.blobP.then((b) => { sc.blob = b; }, () => { sc.blobP = null; });
    }
    return sc.blobP;
  }

  function precapture(sc) {
    const run = () => { if (story[cur] === sc && !sc.blobP) getBlob(sc); };
    (window.requestIdleCallback || setTimeout)(run, { timeout: 1500 });
  }

  const fileName = () => `discord-wrapped-${META.period}-${(story[cur] && story[cur].def.id) || "card"}.png`;

  function download(blob) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = fileName();
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  async function copyImage() {
    const sc = story[cur];
    if (!sc) return;
    const wasPaused = paused;
    setPaused(true);
    const blobP = getBlob(sc);           // starts synchronously inside the gesture
    try {
      if (!navigator.clipboard || !window.ClipboardItem) throw new Error("no clipboard");
      await Promise.race([
        navigator.clipboard.write([new ClipboardItem({ "image/png": blobP })]),
        new Promise((_, rej) => setTimeout(() => rej(new Error("clipboard timeout")), 6000)),
      ]);
      toast("Copied. Paste it anywhere.");
    } catch (e) {
      try {
        const blob = await blobP;
        const file = new File([blob], fileName(), { type: "image/png" });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          try { await navigator.share({ files: [file] }); return; } catch (err) { if (err.name === "AbortError") return; }
        }
        download(blob);
        toast("Saved as an image.");
      } catch (err) {
        console.error(err);
        toast("Couldn't capture this one.");
      }
    } finally {
      if (!wasPaused) setTimeout(() => setPaused(false), 900);
    }
  }

  async function shareImage() {
    const sc = story[cur];
    if (!sc) return;
    setPaused(true);
    try {
      const blob = sc.blob || (await getBlob(sc));   // pre-rendered blob keeps iOS user activation
      const file = new File([blob], fileName(), { type: "image/png" });
      await navigator.share({ files: [file], title: META.server ? `${META.server} ${recapLine()}` : "My Discord Wrapped" });
    } catch (e) {
      if (e && e.name === "AbortError") return;
      try { download(await getBlob(sc)); toast("Saved as an image."); } catch { toast("Couldn't share this one."); }
    }
  }

  let toastT;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("on");
    clearTimeout(toastT);
    toastT = setTimeout(() => toastEl.classList.remove("on"), 2200);
  }

  function updateActions() {
    const sc = story[cur];
    const fin = !!(sc && sc.def.finale);
    actions.hidden = !running;
    replayBtn.hidden = !fin;
    const canShareFiles = !!(navigator.canShare && navigator.canShare({ files: [new File([new Blob()], "x.png", { type: "image/png" })] }));
    shareBtn.hidden = !(canShareFiles && matchMedia("(pointer: coarse)").matches);
  }

  // ------------------------------------------------------------------ controls
  let holdT = 0, downOn = false;
  stage.addEventListener("pointerdown", (e) => {
    if (!running || e.button > 0 || e.target.closest("button, a, input")) return;
    downOn = true;
    holdT = setTimeout(() => { held = true; stage.classList.add("held"); if (progress) progress.pause(); }, 200);
  });
  stage.addEventListener("pointerup", (e) => {
    if (!downOn) return;
    downOn = false;
    clearTimeout(holdT);
    if (held) {
      held = false; stage.classList.remove("held");
      if (progress && !paused) progress.play();
      return;
    }
    const r = stage.getBoundingClientRect();
    const fx = (e.clientX - r.left) / r.width;
    if (fx < 0.3) back(); else next();
  });
  stage.addEventListener("pointercancel", () => {
    downOn = false; clearTimeout(holdT);
    if (held) { held = false; stage.classList.remove("held"); if (progress && !paused) progress.play(); }
  });
  addEventListener("keydown", (e) => {
    if (!running || e.target.closest("input")) return;
    if (e.key === "ArrowRight") next();
    else if (e.key === "ArrowLeft") back();
    else if (e.key === " ") { e.preventDefault(); setPaused(!paused); }
    else if (e.key === "Escape") closeStory();
    else if (e.key.toLowerCase() === "c" && !e.metaKey && !e.ctrlKey) copyImage();
  });
  let pausedByHide = false;
  document.addEventListener("visibilitychange", () => {
    if (!running) return;
    if (document.hidden) { if (!paused) { pausedByHide = true; setPaused(true); } }
    else if (pausedByHide) { pausedByHide = false; setPaused(false); }
  });
  pauseBtn.addEventListener("click", () => setPaused(!paused));
  $("#closeBtn").addEventListener("click", () => closeStory());
  copyBtn.addEventListener("click", copyImage);
  shareBtn.addEventListener("click", shareImage);
  replayBtn.addEventListener("click", () => { setPaused(false); show(0); });
  let fitRaf = 0;
  const refit = () => {
    cancelAnimationFrame(fitRaf);
    fitRaf = requestAnimationFrame(() => { const sc = story[cur]; if (sc) fitTicket(sc.el); fitTicket(startEl); });
  };
  addEventListener("resize", refit);
  if (document.fonts) document.fonts.addEventListener("loadingdone", refit);
  // An avatar that won't load: fall back to the hypercolor field.
  document.addEventListener("error", (e) => {
    const img = e.target;
    if (img instanceof HTMLImageElement && img.classList.contains("fs-hero__img")) {
      img.parentElement.classList.remove("fs-hero--photo");
      img.remove();
    }
  }, true);

  function closeStory() {
    running = false;
    if (progress) progress.cancel();
    story.forEach((s) => s.el.classList.remove("is-active", "is-leaving"));
    scenesEl.innerHTML = ""; story = []; cur = -1;
    ui.hidden = true; actions.hidden = true;
    setCounter(0);
    setAccent(DEFAULT_ACCENT);
    startEl.classList.add("is-active");
    if (!reduceMotion) startEl.animate([{ opacity: 0, transform: "translateY(2.5%) scale(.96)" }, { opacity: 1, transform: "none" }], { duration: 480, easing: EASE_OUT });
    fitTicket(startEl);
    $("#code").focus();
  }

  // ------------------------------------------------------------------ start
  const codeInput = $("#code"), form = $("#codeForm"), msg = $("#codeMsg");
  codeInput.addEventListener("input", () => {
    const pos = codeInput.selectionStart, before = codeInput.value.length;
    codeInput.value = normCode(codeInput.value);
    const delta = codeInput.value.length - before;
    try { codeInput.setSelectionRange(pos + delta, pos + delta); } catch { /* ignore */ }
    msg.textContent = "";
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const c = normCode(codeInput.value);
    codeInput.value = c;
    if (!/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(c)) return fail("Codes look like ABCD-1234.");
    $("#goBtn").disabled = true;
    msg.textContent = "Printing your tickets…";
    try {
      const d = await loadPerson(c);
      try { await document.fonts.ready; } catch { /* ignore */ }
      try { if (window.WrappedEmoji) await window.WrappedEmoji.ready; } catch { /* emoji index is optional */ }
      code = c;
      setAccent(personAccent(c));
      buildStory(d);
      const url = new URL(location.href);
      url.searchParams.set("code", c);
      history.replaceState(null, "", url);
      start();
    } catch (err) {
      if (err.message !== "missing") console.error(err);
      fail(err.message === "missing" ? "Hmm, that code doesn't exist. Double-check it?" : "Couldn't load your recap. Try again in a moment.");
    } finally {
      $("#goBtn").disabled = false;
    }
  });

  function fail(text) {
    msg.textContent = text;
    const box = $(".start-code", startEl) || form;
    box.classList.remove("shake"); void box.offsetWidth; box.classList.add("shake");
  }

  function start() {
    msg.textContent = "";
    running = true; paused = false; held = false;
    ui.hidden = false;
    show(0);
    if (!reduceMotion) {
      story[0].el.animate([{ transform: "translateY(2.5%) scale(.94)", opacity: 0 }, { transform: "none", opacity: 1 }],
        { duration: 640, delay: 120, easing: EASE_OUT, fill: "backwards" });
    }
    tearAway(startEl);
    startEl.classList.remove("is-active");
    updateActions();
  }

  // ------------------------------------------------------------------ music
  // assets/music.mp3 on loop. Browsers only allow sound once the visitor has interacted with the page,
  // so it starts on load where that's allowed, otherwise on the first tap or key (typing the code).
  // The top-bar button mutes it, remembered per browser; it pauses while the tab is hidden.
  const music = $("#music"), soundBtn = $("#soundBtn");
  const SOUND_ON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 6h2.2L8 3.2v9.6L4.7 10H2.5z" stroke="none"/><path d="M10.6 5.6a3.4 3.4 0 0 1 0 4.8M12.4 3.8a6 6 0 0 1 0 8.4" fill="none" stroke-width="1.5" stroke-linecap="round"/></svg>';
  const SOUND_OFF = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 6h2.2L8 3.2v9.6L4.7 10H2.5z" stroke="none"/><path d="M10.5 6l4 4m0-4l-4 4" fill="none" stroke-width="1.5" stroke-linecap="round"/></svg>';
  const UNLOCK_EVENTS = ["pointerdown", "pointerup", "touchend", "keydown", "click"];
  let muted = false;
  try { muted = localStorage.getItem("fireside-music-muted") === "1"; } catch { /* private mode */ }
  function paintSound() {
    soundBtn.innerHTML = muted ? SOUND_OFF : SOUND_ON;
    soundBtn.setAttribute("aria-label", muted ? "Play music" : "Mute music");
    soundBtn.setAttribute("aria-pressed", String(muted));
  }
  function playMusic() {
    if (!music || muted || document.hidden || !music.paused) return;
    music.volume = 0.6;
    music.play().then(() => UNLOCK_EVENTS.forEach((t) => document.removeEventListener(t, playMusic, true)), () => { /* not allowed yet */ });
  }
  function setMuted(m) {
    muted = m;
    try { localStorage.setItem("fireside-music-muted", m ? "1" : "0"); } catch { /* private mode */ }
    paintSound();
    if (m) music.pause(); else playMusic();
  }
  UNLOCK_EVENTS.forEach((t) => document.addEventListener(t, playMusic, true));
  soundBtn.addEventListener("click", () => setMuted(!muted));
  document.addEventListener("visibilitychange", () => (document.hidden ? music.pause() : playMusic()));

  // ------------------------------------------------------------------ boot
  (async function boot() {
    paintSound();
    playMusic();
    setAccent(DEFAULT_ACCENT);
    setPaused(false);
    fitTicket(startEl);
    await loadMeta();
    const q = new URLSearchParams(location.search).get("code");
    if (q) codeInput.value = normCode(q);
    requestAnimationFrame(tick);
    // test hook: lets automated checks render a capture without clicking
    window.__wrapped = {
      show: (n) => show(n), capture: () => getBlob(story[cur]), get story() { return story; }, get cur() { return cur; },
      setPaused, setAccent, fit: () => story[cur] && fitTicket(story[cur].el), ACCENTS,
    };
  })();
})();

/* Discord Wrapped — story engine.
 * Loads data/meta.json, asks for a code, loads data/u/<CODE>.csv, builds the scenes from
 * scenes.js and plays them like stories: WAAPI progress bars, tap/hold/keyboard controls,
 * two-beat reveals, circle wipes, PNG capture (SnapDOM, modern-screenshot fallback). */
(function () {
  "use strict";

  const { SCENES, FINALE_USES, helpers } = window.WRAPPED_SCENES;
  const { esc, fmt } = helpers;
  const rich = helpers.rich || esc;   // escape + custom emoji tokens -> <img> (emoji.js)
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
  const FINALE_THEMES = ["aurora", "violet", "candy", "gold", "lime", "holo"];

  const stage = $("#stage"), scenesEl = $("#scenes"), barsEl = $("#bars"), ui = $("#ui");
  const actions = $("#actions"), copyBtn = $("#copyBtn"), shareBtn = $("#shareBtn"), replayBtn = $("#replayBtn");
  const pauseBtn = $("#pauseBtn"), swatches = $("#swatches"), toastEl = $("#toast");

  let META = { server: "", period: "" };
  let SERVER = {};
  let KEY = {};          // column -> short plain-English meaning (data/key.json, optional)
  let story = [];          // [{def, el, dur, teaser, revealed, counts, blobP, blob}]
  let cur = -1;
  let progress = null;
  let paused = false;      // user pause (button / space / visibility)
  let held = false;        // press-and-hold pause
  let running = false;
  let gyroOK = false;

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
      const r = await fetch("data/server.csv", { cache: "no-store" });
      if (r.ok) for (const [k, v] of parseCSV(await r.text()).slice(1)) SERVER[k] = v;
    } catch { /* optional */ }
    META.serverStats = SERVER;
    META.period = String(META.period || new Date().getFullYear());
    $("#startYear").textContent = META.period === "all-time" ? "All‑time" : META.period;
    $("#startServer").textContent = META.server ? `discord wrapped · ${META.server}` : "discord wrapped";
    if (!META.server) $("#startSub").textContent = "No Wrapped has been published here yet. Check back soon!";
    $("#where").textContent = [META.server, META.period].filter(Boolean).join(" · ");
  }

  const normCode = (v) => {
    const raw = String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
    return raw.length > 4 ? raw.slice(0, 4) + "-" + raw.slice(4) : raw;
  };

  async function loadPerson(code) {
    const r = await fetch(`data/u/${encodeURIComponent(code)}.csv`, { cache: "no-store" });
    if (!r.ok) throw new Error(r.status === 404 ? "missing" : `HTTP ${r.status}`);
    const rows = parseCSV(await r.text());
    if (rows.length < 2) throw new Error("empty");
    return accessor(rows[0], rows[1]);
  }

  // ------------------------------------------------------------------ building scenes
  const humanize = (k) => k.replace(/_pct$/, " %").replace(/_/g, " ").replace(/\b(\d+)\b/g, "#$1").replace(/^./, (c) => c.toUpperCase());
  const safe = (fn, fallback = "") => { try { return fn(); } catch (e) { console.warn(e); return fallback; } };

  function finePrintScenes(d, leftovers) {
    const isZero = (k) => /^0(\.0+)?$/.test(d.s(k));
    const zeros = leftovers.filter(isZero), rest = leftovers.filter((k) => !isZero(k));
    const out = [];
    const value = (k) => {
      const n = d.n(k);
      return n != null && !/date|year/.test(k) ? fmt(n) + (k.endsWith("_pct") ? "%" : "") : d.s(k);
    };
    const list = (keys) => `<dl class="fine">${keys.map((k) =>
      `<dt title="${esc(KEY[k] || "")}">${esc(humanize(k))}${KEY[k] ? `<small>${esc(KEY[k])}</small>` : ""}</dt>`
      + `<dd title="${esc(d.s(k))}">${rich(value(k))}</dd>`).join("")}</dl>`;
    const per = Object.keys(KEY).length ? 7 : 11;          // rows are taller when they carry a meaning
    for (let i = 0; i < rest.length; i += per) {
      const chunk = rest.slice(i, i + per);
      out.push({
        id: "fine-print-" + (i / per + 1), theme: "chrome", uses: chunk, marquee: "FINE PRINT",
        intro: () => (i ? "Still more? You were busy." : "And now, the fine print…"),
        body: () => `<div class="small-label">everything else we counted</div>${list(chunk)}`,
      });
    }
    for (let i = 0; i < zeros.length; i += 12) {
      const chunk = zeros.slice(i, i + 12);
      out.push({
        id: "never-" + (i / 12 + 1), theme: "ocean", uses: chunk, marquee: "ZERO ✦ NADA ✦ NONE",
        intro: () => (i ? "…and a few more zeros." : "Things you <i>never</i> did this year…"),
        body: () => `<div class="small-label">a perfect zero in</div>${list(chunk)}
          <p class="line small dim">Mysterious. Restrained. Iconic.</p>`,
      });
    }
    return out;
  }

  function finaleDef(d) {
    return {
      id: "finale", theme: "aurora", marquee: "WRAPPED", finale: true,
      intro: () => (d.has("wrapped_summary") ? esc(d.s("wrapped_summary")) : "Here's your year, wrapped."),
      body: () => finaleCard(d),
    };
  }

  function finaleCard(d) {
    const name = d.s("display_name") || d.s("username");
    const av = d.s("avatar_url")
      ? `<img class="hc-av" src="${esc(d.s("avatar_url"))}" crossorigin="anonymous" alt="">`
      : `<span class="hc-av">${esc(name.slice(0, 1).toUpperCase())}</span>`;
    const stats = [];
    if (d.has("messages_sent")) stats.push([fmt(d.n("messages_sent")), `messages${d.has("top_percent_chatters") ? " · " + d.s("top_percent_chatters") : ""}`]);
    if (d.n("voice_hours") > 0) stats.push([`${fmt(d.n("voice_hours"))}h`, "in voice"]);
    if (d.has("power_level_display")) stats.push([d.s("power_level_display"), `power level${d.has("power_level_top_percent") ? " · " + d.s("power_level_top_percent") : ""}`]);
    if (stats.length < 3 && d.has("reactions_received")) stats.push([fmt(d.n("reactions_received")), "reactions received"]);
    if (stats.length < 3 && d.has("active_days")) stats.push([fmt(d.n("active_days")), "days active"]);
    const top3 = stats.slice(0, 3);

    let hl = [];
    // meaning without the "— counted in #channel" tail (the detail already says where)
    const meaningOf = (i) => d.s(`highlight_${i}_meaning`).split(" — counted in ")[0];
    for (let i = 1; i <= 6; i++) if (d.has("highlight_" + i)) hl.push([d.s("highlight_" + i), d.s(`highlight_${i}_detail`), meaningOf(i)]);
    let hlLabel = "where you beat everyone";
    if (!hl.length) {   // tiny / tied servers: fall back to the top stats
      hlLabel = "your year in numbers";
      const cand = [
        ["top_channel_fan_rank", (v) => [v, d.s("top_channel_fan_top_percent")]],
        ["longest_streak_days", (v) => [`${v}-day streak`, "longest run of active days"]],
        ["most_active_month", (v) => [`${v} was your month`, `${fmt(d.n("most_active_month_messages"))} messages`]],
        ["peak_hour", (v) => [`Peak hour: ${v}`, d.s("chronotype")]],
        ["laughs_received", (v) => [`${fmt(Number(v))} laughs caused`, "class clown energy"]],
        ["reactions_given", (v) => [`${fmt(Number(v))} reactions given`, "the hype was real"]],
        ["unique_words", (v) => [`${fmt(Number(v))} different words`, "vocabulary"]],
      ];
      for (const [k, f] of cand) if (d.has(k) && d.s(k) !== "0" && hl.length < 5) hl.push(f(d.s(k)));
    }
    const people = [1, 2, 3].map((i) => d.s("top_mentioned_" + i) || d.s("sidekick_" + i)).filter(Boolean);
    const emojis = [1, 2, 3].map((i) => d.s("top_emoji_" + i)).filter(Boolean).join(" ");
    return `<div class="holo-wrap"><div class="holo-card" id="holoCard">
      <div class="hc">
        <div class="hc-head">${av}<div class="hc-name"><b>${esc(name)}</b><span>${esc(META.period)} wrapped${META.server ? " · " + esc(META.server) : ""}</span></div></div>
        ${d.has("vibe")
          ? `<div class="hc-persona is-vibe${d.s("vibe").length > 22 ? " long" : ""}"><span class="lbl">your vibe</span><b>“${rich(d.s("vibe"))}”</b></div>`
          : d.has("persona") ? `<div class="hc-persona"><span class="lbl">you are</span><b>${esc(d.s("persona"))}</b></div>` : ""}
        ${top3.length ? `<div class="hc-stats" style="--n:${top3.length}">${top3.map(([v, l]) => `<div><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join("")}</div>` : ""}
        ${hl.length ? `<div class="hc-hl"><span class="lbl">${hlLabel}</span><ol>${hl.map(([h, x, m]) =>
          `<li><b>${rich(h)}</b><span>${rich(x || "")}</span>${m ? `<em class="mean">${esc(m)}</em>` : ""}</li>`).join("")}</ol></div>` : ""}
        <div class="hc-cols">
          <div>${people.length ? `<span class="lbl">your people</span><ol>${people.map((p, i) => `<li><span class="num">${i + 1}</span>${rich(p)}</li>`).join("")}</ol>` : ""}</div>
          <div>
            ${d.has("top_channel_1") ? `<span class="lbl">top channel</span><span class="v">${rich(d.s("top_channel_1"))}</span>` : ""}
            ${emojis ? `<span class="lbl">top emoji</span><span class="v">${rich(emojis)}</span>` : ""}
            ${d.has("catchphrase") ? `<span class="lbl">catchphrase</span><span class="v">“${rich(d.s("catchphrase"))}”</span>` : ""}
          </div>
        </div>
      </div>
      <div class="card__shine"></div><div class="card__glare"></div>
    </div></div>`;
  }

  function sceneHTML(def, d, idx) {
    const intro = safe(() => def.intro(d, META)) || "";
    const body = safe(() => def.body(d, META)) || "";
    const word = esc((def.marquee || def.id.replace(/-\d+$/, "").replace(/-/g, " ")).toUpperCase());
    const band = `${word} ✦ `.repeat(6);
    return `
      <div class="bg" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
      <div class="shapes" aria-hidden="true">
        <svg class="star" viewBox="0 0 100 100"><path d="M50 0 61 35 97 30 68 52 85 85 50 66 15 85 32 52 3 30 39 35Z"/></svg>
        <div class="ring"></div>
        <div class="marquee"><div><span>${band}</span><span>${band}</span></div></div>
      </div>
      <div class="grain" aria-hidden="true"></div>
      <div class="content">
        <div class="teaser no-capture"><h2>${intro}</h2></div>
        <div class="intro-small">${intro}</div>
        <div class="reveal">${body}</div>
      </div>
      <div class="wordmark">◐ <b>discord wrapped</b> · ${esc(META.period)}${META.server ? " · " + esc(META.server) : ""}</div>`;
  }

  function buildStory(d) {
    const shown = SCENES.filter((sc) => safe(() => sc.when(d, META), false));
    const used = new Set(META_COLS), prefixes = [];
    for (const sc of shown) for (const u of sc.uses || []) (u.endsWith("*") ? prefixes.push(u.slice(0, -1)) : used.add(u));
    for (const u of FINALE_USES) (u.endsWith("*") ? prefixes.push(u.slice(0, -1)) : used.add(u));
    const leftovers = d.header.filter((k) => d.has(k) && !used.has(k) && !prefixes.some((p) => k.startsWith(p)));

    const defs = [...shown];
    const fine = finePrintScenes(d, leftovers);
    const at = defs.findIndex((s) => ["awards", "persona", "vibe"].includes(s.id));
    defs.splice(at < 0 ? defs.length : at, 0, ...fine);
    defs.push(finaleDef(d));

    scenesEl.innerHTML = "";
    story = defs.map((def, i) => {
      const el = document.createElement("section");
      el.className = `scene theme-${def.theme} v${i % 4}${def.finale ? " finale" : ""}`;
      el.dataset.id = def.id;
      el.innerHTML = sceneHTML(def, d, i);
      if (def.theme === "aura") {
        const cols = d.s("emoji_aura_colors").split(/[,\s]+/).filter((c) => /^#[0-9a-f]{3,8}$/i.test(c));
        if (cols[0]) el.style.setProperty("--c1", cols[0]);
        if (cols[1]) el.style.setProperty("--c2", cols[1]);
      }
      // intro word-split (keeps <i>/<b> markup, text came pre-escaped from scenes.js)
      splitWords($(".teaser h2", el));
      $$(".reveal > *", el).forEach((c, k) => c.style.setProperty("--k", k));
      $$(".tile", el).forEach((t, k) => t.style.setProperty("--t", k));
      const items = $$(".tile, .ranked li, .emo, .day, .era, .trophies > span, .fine dt", el).length;
      const teaser = clamp(900 + wordCount($(".teaser h2", el)) * WORD_MS, TEASER, TEASER_MAX);
      const body = clamp(SETTLE_MS + wordCount($(".reveal", el)) * WORD_MS + items * ITEM_MS, BODY_MIN, BODY_MAX);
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
        } else if (child.nodeType === 1) walk(child);
      }
    };
    walk(el);
  }

  // ------------------------------------------------------------------ fitting text
  function fitBig(sc) {
    const h = sc.el.clientHeight;
    for (const el of $$(".big", sc.el)) {
      el.style.fontSize = "";
      const numeric = !!el.querySelector("[data-count]") || /^[\d.,+\-%×LVK\s]+$/i.test(el.textContent.trim());
      el.classList.toggle("nowrap", numeric);
      let size = parseFloat(getComputedStyle(el).fontSize);
      const maxH = h * (numeric ? 0.24 : 0.3);
      for (let k = 0; k < 14; k++) {
        const over = el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > maxH;
        if (!over) break;
        size *= 0.9;
        el.style.fontSize = size + "px";
      }
    }
    for (const el of $$(".tile b, .ranked .nm, .day span, .hc-stats b", sc.el)) {
      el.style.fontSize = "";
      let size = parseFloat(getComputedStyle(el).fontSize), k = 0;
      const min = size * 0.55;
      while (el.scrollWidth > el.clientWidth + 1 && size > min && k++ < 12) { size *= 0.92; el.style.fontSize = size + "px"; }
    }
    const card = $(".hc", sc.el);
    if (card) {
      let s = 1;
      card.style.setProperty("--s", s);
      while (card.scrollHeight > card.clientHeight + 1 && s > 0.62) {
        s -= 0.04;
        card.style.setProperty("--s", s.toFixed(2));
      }
    }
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
      if (p >= 1) {
        c.done = true;
        const big = c.el.closest(".big") || c.el;
        big.classList.remove("pop"); void big.offsetWidth; big.classList.add("pop");
      }
    }
  }
  function finishCounts(sc) { for (const c of sc.counts) { c.el.textContent = c.f.format(c.to); c.done = true; } }

  // ------------------------------------------------------------------ playback
  function resetScene(sc) {
    sc.revealed = false;
    sc.el.classList.remove("revealed", "play");
    void sc.el.offsetWidth;          // restart CSS animations
    fitBig(sc);
    prepareCounts(sc);
    sc.el.classList.add("play");
  }

  function reveal(sc) {
    sc.revealed = true;
    sc.el.classList.add("revealed");
  }

  function setAmbient(sc) {
    const cs = getComputedStyle(sc.el);
    const pick = (v) => cs.getPropertyValue(v).trim();
    document.body.style.setProperty("--a1", pick("--c1") || "#5865F2");
    document.body.style.setProperty("--a2", pick("--c2") || "#EB459E");
    document.body.style.setProperty("--a3", pick("--c3") || "#57F287");
    stage.style.setProperty("--bar", pick("--bar") || "#fff");
  }

  function show(n, origin) {
    if (!story.length) return;
    if (paused && !document.hidden) setPaused(false);   // navigating always resumes (story apps do the same)
    n = Math.max(0, Math.min(n, story.length - 1));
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

    story.forEach((s) => { if (s !== sc && s !== prev) s.el.classList.remove("is-active", "is-leaving"); });
    if (prev && prev !== sc) { prev.el.classList.remove("is-active"); prev.el.classList.add("is-leaving"); }
    sc.el.classList.add("is-active");
    sc.el.getAnimations().forEach((a) => a.cancel());
    resetScene(sc);
    if (prev && prev !== sc && !reduceMotion) {
      const x = origin ? origin.x : n > prevIdx ? 92 : 8, y = origin ? origin.y : 50;
      const a = sc.el.animate(
        [{ clipPath: `circle(0% at ${x}% ${y}%)` }, { clipPath: `circle(160% at ${x}% ${y}%)` }],
        { duration: 700, easing: "cubic-bezier(.7,0,.2,1)" });
      a.onfinish = () => prev.el.classList.remove("is-leaving");
    } else if (prev && prev !== sc) prev.el.classList.remove("is-leaving");
    setAmbient(sc);
    updateActions();
    // only keep the current scene's PNG cached (they're big)
    story.forEach((s) => { if (s !== sc && !s.def.finale) { s.blobP = null; s.blob = null; } });
    if (sc.def.finale) setupFinale(sc);
  }

  function next(origin) { if (cur < story.length - 1) show(cur + 1, origin); }
  function back(origin) { show(cur - 1, origin); }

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

  function setPaused(p) {
    paused = p;
    if (progress) (p || held ? progress.pause() : progress.play());
    stage.classList.toggle("paused", p);
    pauseBtn.textContent = p ? "▶" : "❚❚";
    pauseBtn.setAttribute("aria-label", p ? "Play" : "Pause");
  }

  // ------------------------------------------------------------------ capture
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

  async function renderPNG(sc) {
    settle(sc);
    stage.classList.add("capturing");
    try {
      if (window.snapdom) {
        try {
          return await window.snapdom.toBlob(sc.el, {
            format: "png", type: "png", scale: 2, embedFonts: true, exclude: [".no-capture"], excludeMode: "remove",
          });
        } catch (e) { console.warn("snapdom failed, trying modern-screenshot", e); }
      }
      if (!window.modernScreenshot) await loadScript(MS_URL);
      return await window.modernScreenshot.domToBlob(sc.el, {
        scale: 2, filter: (n) => !(n.classList && n.classList.contains("no-capture")),
      });
    } finally {
      stage.classList.remove("capturing");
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
      toast("Copied! Paste it anywhere ✨");
    } catch (e) {
      try {
        const blob = await blobP;
        const file = new File([blob], fileName(), { type: "image/png" });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          try { await navigator.share({ files: [file] }); return; } catch (err) { if (err.name === "AbortError") return; }
        }
        download(blob);
        toast("Saved as an image ⬇");
      } catch (err) {
        console.error(err);
        toast("Couldn't capture this one 😢");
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
      await navigator.share({ files: [file], title: "My Discord Wrapped" });
    } catch (e) {
      if (e && e.name === "AbortError") return;
      try { download(await getBlob(sc)); toast("Saved as an image ⬇"); } catch { toast("Couldn't share this one 😢"); }
    }
  }

  let toastT;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("on");
    clearTimeout(toastT);
    toastT = setTimeout(() => toastEl.classList.remove("on"), 2200);
  }

  // ------------------------------------------------------------------ finale: holo tilt + color picker
  function setupFinale(sc) {
    const card = $("#holoCard", sc.el);
    if (!card || card.dataset.ready) return;
    card.dataset.ready = "1";
    let raf = 0;
    card.addEventListener("pointermove", (e) => {
      if (e.pointerType === "touch") return;
      const r = card.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        card.classList.add("tilting");
        card.style.setProperty("--mx", x * 100 + "%");
        card.style.setProperty("--my", y * 100 + "%");
        card.style.setProperty("--rx", (x - 0.5) * 22 + "deg");
        card.style.setProperty("--ry", (0.5 - y) * 22 + "deg");
      });
    });
    card.addEventListener("pointerleave", () => {
      card.classList.remove("tilting");
      ["--mx", "--my", "--rx", "--ry"].forEach((p) => card.style.removeProperty(p));
    });
    if (gyroOK) {
      card.classList.add("gyro");
      window.addEventListener("deviceorientation", (e) => {
        if (e.gamma == null || story[cur] !== sc) return;
        const gx = Math.max(-18, Math.min(18, e.gamma)) / 18, gy = Math.max(-18, Math.min(18, (e.beta || 45) - 45)) / 18;
        card.style.setProperty("--mx", 50 + gx * 40 + "%");
        card.style.setProperty("--my", 50 + gy * 40 + "%");
        card.style.setProperty("--rx", gx * 10 + "deg");
        card.style.setProperty("--ry", -gy * 10 + "deg");
      });
    }
    swatches.innerHTML = FINALE_THEMES.map((t) =>
      `<button class="theme-${t}" style="background:linear-gradient(135deg,var(--c1),var(--c2))" data-theme="${t}" aria-label="${t} colors"></button>`).join("");
    const mark = (t) => $$("button", swatches).forEach((b) => b.classList.toggle("on", b.dataset.theme === t));
    mark("aurora");
    swatches.onclick = (e) => {
      const t = e.target.closest("button") && e.target.closest("button").dataset.theme;
      if (!t) return;
      sc.el.className = sc.el.className.replace(/theme-\S+/, "theme-" + t);
      sc.blobP = null; sc.blob = null;
      mark(t);
      setAmbient(sc);
      setTimeout(() => precapture(sc), 300);
    };
  }

  function updateActions() {
    const sc = story[cur];
    const fin = !!(sc && sc.def.finale);
    actions.hidden = !running;
    swatches.hidden = !fin;
    replayBtn.hidden = !fin;
    const canShareFiles = !!(navigator.canShare && navigator.canShare({ files: [new File([new Blob()], "x.png", { type: "image/png" })] }));
    shareBtn.hidden = !(canShareFiles && matchMedia("(pointer: coarse)").matches);
  }

  // ------------------------------------------------------------------ controls
  let holdT = 0, downOn = false;
  stage.addEventListener("pointerdown", (e) => {
    if (!running || e.button > 0 || e.target.closest("button, a, input, .holo-card")) return;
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
    const fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
    const origin = { x: fx * 100, y: fy * 100 };
    if (fx < 0.3) back(origin); else next(origin);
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
  addEventListener("resize", () => { const sc = story[cur]; if (sc) fitBig(sc); });

  function closeStory() {
    running = false;
    if (progress) progress.cancel();
    story.forEach((s) => s.el.classList.remove("is-active", "is-leaving"));
    scenesEl.innerHTML = ""; story = []; cur = -1;
    ui.hidden = true; actions.hidden = true;
    const start = $("#start");
    start.classList.add("is-active");
    setAmbient({ el: start });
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
    const code = normCode(codeInput.value);
    codeInput.value = code;
    if (!/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) return fail("Codes look like ABCD-1234.");
    // Gyro permission must be requested inside this tap (iOS).
    try {
      if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === "function") {
        DeviceOrientationEvent.requestPermission().then((s) => { gyroOK = s === "granted"; }).catch(() => {});
      } else gyroOK = matchMedia("(pointer: coarse)").matches && "DeviceOrientationEvent" in window;
    } catch { /* ignore */ }
    $("#goBtn").disabled = true;
    msg.textContent = "Unwrapping…";
    try {
      const d = await loadPerson(code);
      try { await document.fonts.ready; } catch { /* ignore */ }
      try { if (window.WrappedEmoji) await window.WrappedEmoji.ready; } catch { /* emoji index is optional */ }
      buildStory(d);
      const url = new URL(location.href);
      url.searchParams.set("code", code);
      history.replaceState(null, "", url);
      start(d);
    } catch (err) {
      fail(err.message === "missing" ? "Hmm, that code doesn't exist. Double-check it?" : "Couldn't load your Wrapped. Try again in a moment.");
    } finally {
      $("#goBtn").disabled = false;
    }
  });

  function fail(text) {
    msg.textContent = text;
    form.classList.remove("shake"); void form.offsetWidth; form.classList.add("shake");
  }

  function start() {
    msg.textContent = "";
    running = true; paused = false; held = false;
    ui.hidden = false;
    const startEl = $("#start");
    show(0);
    if (!reduceMotion) {
      story[0].el.animate([{ clipPath: "circle(0% at 50% 82%)" }, { clipPath: "circle(160% at 50% 82%)" }],
        { duration: 800, easing: "cubic-bezier(.7,0,.2,1)" });
    }
    setTimeout(() => startEl.classList.remove("is-active"), reduceMotion ? 0 : 720);
    // The start screen sits under the first scene during its wipe.
    startEl.classList.add("is-leaving");
    setTimeout(() => startEl.classList.remove("is-leaving"), 760);
    updateActions();
  }

  // ------------------------------------------------------------------ boot
  (async function boot() {
    setAmbient({ el: $("#start") });
    await loadMeta();
    const q = new URLSearchParams(location.search).get("code");
    if (q) codeInput.value = normCode(q);
    requestAnimationFrame(tick);
    // test hook: lets automated checks render a capture without clicking
    window.__wrapped = { show: (n) => show(n), capture: () => getBlob(story[cur]), get story() { return story; }, get cur() { return cur; }, setPaused };
  })();
})();

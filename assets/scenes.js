/* Discord Wrapped — the story, scene by scene. Every scene is one Fireside Recap ticket.
 *
 * ── Scene definition contract ─────────────────────────────────────────────────────────────────
 *   {
 *     id:     "messages",                 unique id (also the PNG file name)
 *     uses:   ["messages_sent", "top_channel_*"],
 *             CSV columns (or "prefix*") this scene displays. Anything no scene claims lands on a
 *             "fine print" scene, so every stat shows up somewhere. The first `uses` column that has
 *             an entry in data/key.json is the default fine print.
 *     when:   (d, m) => bool             show this scene for this person?
 *     intro:  (d, m) => html             the teaser, said with feeling ("You had a <i>lot</i> to say…").
 *                                        Shown big (serif italic, quote size), then settles on top of
 *                                        the body when the reveal comes in.
 *     body:   (d, m) => html             the reveal. Stacks UP from the perforation. Each top-level
 *                                        element is a block (58 card-px apart). Build it from the
 *                                        helpers below. Elements with data-count count up from 0.
 *     stub:   (d, m, ctx) => [...]       OPTIONAL. Up to 3 stub columns below the perforation, each:
 *               { label, value, sub }    value: Unbounded accent (HTML or number), sub: serif italic
 *               { label, tile: "😭" }    a glass emoji tile (unicode emoji or <:custom:id> token)
 *               { label, empty: true }   the kit's "To be decided" dash
 *               "<div>…</div>"           raw HTML for that column
 *             Missing columns fall back to the defaults, in place: "Admit one" → display name,
 *             "No." → 07 "of 43", "To be decided" + dash. ctx = { index, total, name }.
 *     fine:   (d, m) => html | "text"    OPTIONAL fine print along the foot (max 2 lines).
 *                                        Default: the key.json meaning of the scene's main stat.
 *     photo:  true                       OPTIONAL. Hero field shows the avatar in accent duotone.
 *     dur:    ms                         OPTIONAL minimum duration (pacing is otherwise word-based).
 *   }
 * `d` is a row accessor: d.s(col) string, d.n(col) number|null, d.has(col). `m` is META
 * ({ server, period, serverStats }). Strings from the CSV must go through esc() or rich().
 *
 * ── Helpers (window.WRAPPED_SCENES.helpers) → kit components (see style.css + scenes.css) ──────
 *   label(html)                      .fs-label            caps, tracked, muted
 *   name(text)                       .fs-name             the headline voice (Unbounded + aura), shrunk
 *                                                         to fit its longest word (canvas-measured)
 *   big(value, label, {decimals, suffix, sub})           .fs-stat: label + .fs-stat__value
 *        number → counts up · "“…”" string → .fs-quote · other strings → stat value (wraps if long)
 *   stat = big
 *   tiles([[label, value, sub?], …], {cols, row})        .fs-stats grid (2 cols, .fs-stats--3 for 3/5/6)
 *        "X · Y" and "#3 of 571" values split into value + serif sub automatically
 *   stats = tiles
 *   ranked(rows, unit, {vertical})   .fs-list with <sup> counts (rows: [{name, value}])
 *        ≤3 short names → inline like the kit; otherwise .fs-list--rows (one per line)
 *   list = ranked;  listOf(d, prefix, countSuffix) → rows from prefix_1..10 (+ _<countSuffix>)
 *   quote(text, meta, label)         label (meta) + .fs-quote with curly quotes
 *   quotes(rows, {small})            a ranked list said with feeling: serif quotes + mono <sup> counts
 *   line(html, "small dim")          .fs-line             serif italic commentary; <b> in accent
 *   badge(html)                      .fs-badge            accent label ("Top 2% of chatters")
 *   badge(value, sub) / callout(value, sub, label)       .fs-callout: stub-value + serif sub
 *   emojiRow([{name, value}])        .fs-emojis           glass tiles + mono counts
 *   tile(emoji)                      .fs-tile             one glass emoji tile
 *   specs([[dt, dd, note?]])         dl.fs-specs          mono dt / ink-75% dd
 *   dotChart(vals, {ticks, names, label, unit})          perforation-dot column chart, peak in accent
 *   dotGrid(values, {cols, label})   .fs-dotgrid          22-px dot grid lit in accent (calendar)
 *   meter(lit, total, {cols, label}) .sc-dots            22-px dot grid, the first `lit` dots in accent
 *   monthChart(d), hourChart(d)      dot charts for messages_<mon> / messages_hour_<hh>
 *   pct(n) "12.3%", fmt(n) "1,234", topPct(s), link(url, label), pick(d, key, options), esc, rich,
 *   chan(s) "#🫟│general" → "#general" (rich), day(s) "2026-03-14" → "Mar 14", weekday(s) → "Saturday"
 *   Stub columns: col(label, valueHtml, sub) (null when there's no value), tileCol(label, emoji).
 */
(function () {
  "use strict";

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // escape + emoji (Twemoji / custom Discord emoji images, see emoji.js)
  const rich = (s) => (window.WrappedEmoji ? window.WrappedEmoji.rich(s) : esc(s));
  // a name's trailing emoji stays on the name's line ("fraynkenstein🧛" never breaks before the 🧛)
  const richName = (s) => rich(s).replace(/([^\s<>]+)((?:<img[^>]*>)+)/g, '<span class="sc-nw">$1$2</span>');
  const fmt = (n) => (n == null || n === "" || !Number.isFinite(Number(n)) ? "" : Number(n).toLocaleString("en-US", { maximumFractionDigits: 1 }));
  const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const MON3 = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const MONTH_NAMES = { Jan: "January", Feb: "February", Mar: "March", Apr: "April", May: "May", Jun: "June", Jul: "July", Aug: "August", Sep: "September", Oct: "October", Nov: "November", Dec: "December" };
  const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const textOf = (html) => String(html ?? "").replace(/<img[^>]*>/g, "■").replace(/<[^>]*>/g, "").replace(/&[a-z#0-9]+;/gi, "x");

  // deterministic "random" pick per person+scene so replays read the same
  function pick(d, key, options) {
    let h = 2166136261;
    for (const ch of (d.s("username") || "") + key) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    return options[Math.abs(h) % options.length];
  }

  // ---------------------------------------------------------------- small formatters
  const ymd = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s ?? "")); return m ? { y: +m[1], m: +m[2], d: +m[3] } : null; };
  const day = (s) => { const p = ymd(s); return p ? `${MON3[p.m - 1]} ${p.d}` : esc(s); };
  const weekday = (s) => { const p = ymd(s); return p ? WEEKDAYS[new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()] : ""; };
  const yearOf = (s) => { const p = ymd(s); return p ? p.y : null; };
  const aWeekday = (s) => (weekday(s) ? `a ${weekday(s)}` : "");
  // "Mar 14" + sub: the year when it isn't the recap's year, else the weekday
  const dateSub = (s, m) => (yearOf(s) && yearOf(s) !== Number(m.period) ? String(yearOf(s)) : aWeekday(s));
  const span = (a, b) => (a && b && a !== b ? `${day(a)} → ${day(b)}` : day(a || b));
  const daysBetween = (a, b) => { const p = ymd(a), q = ymd(b); return p && q ? Math.round((Date.UTC(q.y, q.m - 1, q.d) - Date.UTC(p.y, p.m - 1, p.d)) / 864e5) : null; };
  const monthName = (s) => MONTH_NAMES[s] || s;
  // percentages that stay honest when they're tiny: 0.03%, 0.2%, 12.1%
  const smartPct = (v) => (v == null || !Number.isFinite(v) ? "" : v === 0 ? "0%" : v >= 1 ? `${fmt(v)}%` : v >= 0.1 ? `${v.toFixed(1)}%` : v >= 0.01 ? `${v.toFixed(2)}%` : "<0.01%");
  const share = (part, whole) => (part != null && whole ? smartPct((100 * part) / whole) : "");
  const times = (x) => (x == null || !Number.isFinite(x) ? "" : `${x >= 10 ? fmt(Math.round(x)) : fmt(x)}×`);
  const oneIn = (part, whole) => (part > 0 && whole ? `1 in ${fmt(Math.round(whole / part))}` : "");
  const pl = (n, one, many) => `${fmt(n)} ${Number(n) === 1 ? one : many || one + "s"}`;   // "1 message", "2 messages"
  const sum = (...xs) => xs.reduce((a, x) => a + (Number(x) || 0), 0);
  const noThe = (s) => String(s ?? "").replace(/^the\s+/i, "");
  // trailing emoji off a label ("Night Owl 🦉" → ["Night Owl", "🦉"])
  const EMOJI_TAIL = /\s*((?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|‍|️)+)\s*$/u;
  const splitEmoji = (s) => { const t = String(s ?? "").trim(); const m = EMOJI_TAIL.exec(t); return m ? [t.slice(0, m.index).trim(), m[1]] : [t, ""]; };
  // Discord channel names carry an emoji + "│" prefix ("#🫟│general"); the short form reads better in
  // Unbounded and in serif. Lists keep the full name.
  const CHAN_PREFIX = /#\s*(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|‍|️)+\s*[│|┃]\s*/gu;
  const chanText = (s) => String(s ?? "").replace(CHAN_PREFIX, "#");
  const chan = (s) => rich(chanText(s));

  // ---------------------------------------------------------------- building blocks (kit components)
  const label = (html) => (html ? `<span class="fs-label">${html}</span>` : "");

  // The name voice (Unbounded 800, 132, accent + chromatic aura). Long words would break mid-word at
  // 132, so the headline shrinks to fit its longest word in the 864-card-px column (fonts are loaded
  // before the story is built, so the canvas measures the real face).
  let measureCtx = null;
  function textWidth(text, font) {
    try {
      measureCtx = measureCtx || document.createElement("canvas").getContext("2d");
      measureCtx.font = font;
      return measureCtx.measureText(text).width;
    } catch { return 0; }
  }
  function nameScale(text, maxW = 864, size = 132) {
    let fam = "Unbounded";
    try { fam = getComputedStyle(document.documentElement).getPropertyValue("--fs-font-display").trim() || fam; } catch { /* ignore */ }
    const plain = String(text ?? "").replace(/<[^>]*>/g, " ");
    let w = 0;
    for (const word of plain.split(/\s+/).filter(Boolean)) {
      const n = [...word].length;
      w = Math.max(w, textWidth(word, `800 ${size}px ${fam}`) - 0.035 * size * Math.max(0, n - 1));
    }
    return w > maxW ? Math.max(0.42, (maxW / w) * 0.97) : 1;
  }
  const name = (text, opts = {}) => {
    const k = nameScale(text, opts.width || 864) * (opts.scale || 1);
    return `<h2 class="fs-name sc-name"${k < 1 ? ` style="--ns:${k.toFixed(3)}"` : ""}>${rich(text)}</h2>`;
  };

  const QUOTES_RE = /^[“"'‘]+|[”"'’]+$/g;
  const quoteText = (html) => `“${html}”`;
  // Short numbers / codes stay on one line ("20,408", "#12", "LVL 19.8K", "+23%", "9 PM", "Mar 14");
  // longer text may wrap.
  const isCompact = (s) => {
    const t = s.trim();
    return /^[#+\-−]?[\d.,]+\s?[%×xKkMhs]?$/.test(t) || /^LVL\s?[\d.,]+[KkM]?$/.test(t) || /^\d{4}-\d{2}(-\d{2})?$/.test(t)
      || /^\d{1,2}(:\d{2})?\s?[AP]M$/i.test(t) || /^[A-Z][a-z]{2} \d{1,2}$/.test(t) || /^Top [\d.]+%$/.test(t)
      || (t.length <= 9 && !/\s/.test(t));
  };

  const big = (value, lbl, opts = {}) => {
    if (value == null || value === "") return "";
    const sub = opts.sub ? `<span class="fs-stub__sub">${opts.sub}</span>` : "";
    if (typeof value === "number") {
      const shown = `<span data-count="${value}" data-decimals="${opts.decimals || 0}">${fmt(value)}</span>${opts.suffix || ""}`;
      return `<div class="fs-stat">${label(lbl)}<span class="fs-stat__value">${shown}</span>${sub}</div>`;
    }
    const s = String(value);
    if (/^[“"]/.test(s.trim())) return quote(s.trim().replace(QUOTES_RE, ""), "", lbl);
    const html = opts.html ? s : richName(s);
    return `<div class="fs-stat">${label(lbl)}<span class="fs-stat__value${isCompact(textOf(html)) ? "" : " fs-stat__value--text"}">${html}</span>${sub}</div>`;
  };

  const LINE_MODS = { small: "fs-line--small", dim: "fs-line--dim" };
  const line = (html, cls = "") => (html ? `<p class="fs-line ${cls.split(/\s+/).map((c) => LINE_MODS[c] || "").join(" ")}">${html}</p>` : "");

  const callout = (value, sub, lbl) => (value || sub
    ? `<div class="fs-callout">${label(lbl)}${value ? `<span class="fs-stub__value">${value}</span>` : ""}${sub ? `<span class="fs-stub__sub">${sub}</span>` : ""}</div>` : "");
  // badge(html): an accent label. badge(value, sub): a stub-value callout.
  const badge = (html, sub) => (sub !== undefined ? callout(html, sub) : html ? `<p class="fs-badge">${html}</p>` : "");

  // "Jan · 3,204" → value "Jan" + sub "3,204"; "#12 of 571" → "#12" + "of 571"
  function splitValue(v) {
    const s = String(v);
    if (/<[a-z]/i.test(s)) return [s, ""];
    let m = s.match(/^(.+?)\s+·\s+(.+)$/);
    if (m) return [m[1], m[2]];
    m = s.match(/^(#?[\d.,]+)\s+((?:of|\/)\s+.+)$/);
    if (m) return [m[1], m[2]];
    m = s.match(/^([#+\-−]?[\d.,]+)\s+([a-z]{1,8}\.?)$/i);      // "5 msgs", "12.3 h" (not "9 PM")
    if (m && !/^[ap]m$/i.test(m[2])) return [m[1], m[2]];
    return [s, ""];
  }

  const tiles = (items, opts = {}) => {
    const ok = items.filter(([, v]) => v !== "" && v != null && !(typeof v === "number" && !Number.isFinite(v)));
    if (!ok.length) return "";
    const n = ok.length;
    const cols = opts.cols || (n === 1 ? 1 : n === 3 || n >= 5 ? 3 : 2);
    return `<div class="fs-stats fs-stats--${cols}">${ok.map(([k, v, sub], i) => {
      let [val, s2] = typeof v === "number" ? [fmt(v), ""] : splitValue(v);
      if (sub) s2 = sub;
      const shown = /<[a-z]/i.test(val) ? val : rich(val);
      // numbers get the stat voice; words ("Pixie Poo", "#general") the stub-value voice, like the kit's "October"
      const cls = opts.voice === "stub" || (opts.voice !== "stat" && !isCompact(textOf(shown))) ? "fs-stub__value" : "fs-stat__value";
      return `<div class="fs-stat${opts.row && i === 0 ? " fs-stat--row" : ""}">${label(esc(k))}<span class="${cls}">${shown}</span>${s2 ? `<span class="fs-stub__sub">${/<[a-z]/i.test(s2) ? s2 : rich(s2)}</span>` : ""}</div>`;
    }).join("")}</div>`;
  };

  const ranked = (rows, unit, opts = {}) => {
    const ok = rows.filter((r) => r.name);
    if (!ok.length) return "";
    const vertical = opts.vertical != null ? opts.vertical : ok.length > 3 || ok.some((r) => textOf(r.name).length > 13);
    return `<ul class="fs-list${vertical ? " fs-list--rows" : ""}${opts.cls ? " " + opts.cls : ""}">${ok.map((r, i) => {
      const v = r.value !== "" && r.value != null ? fmt(r.value) || esc(r.value) : "";
      return `<li style="--i:${i}"${unit && v ? ` title="${esc(v)} ${esc(unit)}"` : ""}>${r.html || richName(r.name)}${v ? `<sup>${v}</sup>` : ""}</li>`;
    }).join("")}</ul>`;
  };
  const listOf = (d, prefix, countSuffix) => {
    const out = [];
    for (let i = 1; i <= 10; i++) {
      if (!d.has(`${prefix}_${i}`)) break;
      out.push({ name: d.s(`${prefix}_${i}`), value: countSuffix ? d.s(`${prefix}_${i}_${countSuffix}`) : "" });
    }
    return out;
  };

  function quote(text, meta, lbl) {
    if (!text) return "";
    const t = String(text).trim().replace(QUOTES_RE, "");
    return `<figure class="fs-quote-block">${label(lbl || (meta ? esc(meta) : ""))}<p class="fs-quote">${quoteText(rich(t))}</p></figure>`;
  }
  // Ranked phrases, said with feeling: one serif quote per row, the count as the list's mono <sup>.
  const quotes = (rows, opts = {}) => {
    const ok = rows.filter((r) => r.name);
    if (!ok.length) return "";
    return `<ul class="fs-list fs-list--rows sc-quotes${opts.small ? " sc-quotes--small" : ""}">${ok.map((r, i) => {
      const v = r.value !== "" && r.value != null ? fmt(r.value) || esc(r.value) : "";
      return `<li style="--i:${i}">${quoteText(rich(String(r.name).trim().replace(QUOTES_RE, "")))}${v ? `<sup>${v}</sup>` : ""}</li>`;
    }).join("")}</ul>`;
  };

  const pct = (v) => (v == null ? "" : `${fmt(v)}%`);
  const safeUrl = (u) => (/^https:\/\//i.test(u || "") ? u : "");
  const link = (url, lbl) => (safeUrl(url) ? `<a class="fs-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(lbl)} ↗</a>` : "");
  const topPct = (s) => (s ? s.replace(/^top /i, "Top ") : "");

  // One glass emoji tile: the accent's pre-rendered tile (CSS) + the emoji image at 58%.
  function tile(emoji) {
    const src = window.WrappedEmoji ? window.WrappedEmoji.src(emoji) : "";
    const inner = src
      ? `<img class="fs-tile__emoji" src="${esc(src)}" alt="${esc(emoji)}" draggable="false" crossorigin="anonymous">`
      : `<span class="fs-tile__emoji fs-tile__emoji--glyph">${rich(emoji)}</span>`;
    return `<div class="fs-tile"><span class="fs-tile__glass" aria-hidden="true"></span>${inner}</div>`;
  }

  const emojiRow = (items) => {
    const ok = items.filter((x) => x.name);
    return ok.length ? `<div class="fs-emojis">${ok.map((x, i) =>
      `<div class="fs-emoji" style="--i:${i}">${tile(x.name)}${x.value !== "" && x.value != null ? `<span class="fs-count">${esc(fmt(x.value) || x.value)}</span>` : ""}</div>`).join("")}</div>` : "";
  };

  const specs = (rows) => {
    const ok = rows.filter(([, v]) => v !== "" && v != null);
    return ok.length ? `<dl class="fs-specs">${ok.map(([dt, dd, note]) => `<dt>${dt}</dt><dd>${dd}${note ? `<small>${note}</small>` : ""}</dd>`).join("")}</dl>` : "";
  };

  // Columns of perforation dots (4 card-px, 13 apart, ink 42%); the peak column in accent with its count.
  const MAX_DOTS = 17;
  function dotChart(vals, opts = {}) {
    const max = Math.max(1, ...vals);
    const peak = vals.indexOf(Math.max(...vals));
    const ticks = opts.ticks || [], names = opts.names || [];
    const unit = opts.unit || "messages";
    return `<figure class="fs-dots" role="img" aria-label="${esc(opts.label || "")}" style="--n:${vals.length};--w:${vals.length > 16 ? 1 : 3}">
      ${vals.map((v, i) => {
        const dots = v > 0 ? Math.max(1, Math.round((MAX_DOTS * v) / max)) : 0;
        return `<div class="fs-dots__col${i === peak && v > 0 ? " is-peak" : ""}" style="--d:${dots};--i:${i}" title="${esc(names[i] || "")}: ${esc(fmt(v))} ${esc(unit)}">
          ${i === peak && v > 0 ? `<span class="fs-count fs-dots__peak">${esc(fmt(v))}</span>` : ""}<i></i><span class="fs-dots__tick">${esc(ticks[i] || "")}</span></div>`;
      }).join("")}
    </figure>`;
  }

  // The kit's 22-px dot grid, lit in accent: values 0..1 (or raw numbers, normalised to the max).
  function dotGrid(values, opts = {}) {
    const max = Math.max(1e-9, ...values.map((v) => Number(v) || 0));
    const norm = values.map((v) => (Number(v) || 0) / (max > 1 ? max : 1));
    return `<figure class="fs-dotgrid" role="img" aria-label="${esc(opts.label || "")}" style="--cols:${opts.cols || 7}">
      ${norm.map((v, i) => `<i class="${v > 0 ? "is-lit" : ""}" style="--v:${v.toFixed(3)};--i:${i}"${opts.titles ? ` title="${esc(opts.titles[i] || "")}"` : ""}></i>`).join("")}
    </figure>`;
  }

  // A meter on the same 22-px dot grid: `total` dots, the first `lit` in accent ("271 of 571 people").
  function meter(lit, total, opts = {}) {
    total = Math.max(1, Math.round(total));
    lit = Math.max(0, Math.min(total, Math.round(lit)));
    return `<figure class="sc-dots" role="img" aria-label="${esc(opts.label || `${lit} of ${total}`)}" style="--cols:${opts.cols || 20}">${
      "<i class=\"is-lit\"></i>".repeat(lit)}${"<i></i>".repeat(total - lit)}</figure>`;
  }

  // The year as a dot grid: one row per month, one dot per day; the longest streak lit in accent,
  // the longest break left out.
  function yearDots(d, m) {
    const y = Number(m.period) || yearOf(d.s("longest_streak_start"));
    if (!y || y < 2000) return "";
    const t = (s) => { const p = ymd(s); return p ? Date.UTC(p.y, p.m - 1, p.d) : null; };
    const s0 = d.n("longest_streak_days") > 0 ? t(d.s("longest_streak_start")) : null, s1 = t(d.s("longest_streak_end"));
    const b0 = d.n("longest_break_days") > 0 ? t(d.s("longest_break_start")) : null, b1 = t(d.s("longest_break_end"));
    let html = "";
    for (let mo = 0; mo < 12; mo++) {
      const len = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
      for (let dd = 1; dd <= 31; dd++) {
        const ts = Date.UTC(y, mo, dd);
        const cls = dd > len ? "is-none" : s0 != null && s1 != null && ts >= s0 && ts <= s1 ? "is-lit" : b0 != null && b1 != null && ts >= b0 && ts <= b1 ? "is-none" : "";
        html += cls ? `<i class="${cls}"></i>` : "<i></i>";
      }
    }
    return `<figure class="sc-dots sc-dots--year" style="--cols:31" role="img" aria-label="${esc(`${y}, one dot per day: your longest streak lit`)}">${html}</figure>`;
  }

  // Twelve months as a row of dots, the months of a range ("Jan–Nov", "Nov–Feb") lit in accent.
  function monthIdx(s) { return MON3.indexOf(String(s).trim().slice(0, 3)); }
  function monthStrip(range) {
    const [a, b] = String(range).split(/\s*[–-]\s*/).map(monthIdx);
    if (a < 0) return "";
    const end = b >= 0 ? b : a, lit = new Set();
    for (let k = a; ; k = (k + 1) % 12) { lit.add(k); if (k === end || lit.size >= 12) break; }
    return `<figure class="sc-strip" role="img" aria-label="${esc(range)}">${MON3.map((mo, i) =>
      `<div class="sc-strip__m${lit.has(i) ? " is-lit" : ""}" style="--i:${i}"><i></i><span class="fs-dots__tick">${mo[0]}</span></div>`).join("")}</figure>`;
  }

  function monthChart(d) {
    const vals = MONTHS.map((m) => d.n("messages_" + m) || 0);
    return dotChart(vals, { ticks: MONTHS.map((m) => m[0].toUpperCase()), names: MONTHS.map((m) => m[0].toUpperCase() + m.slice(1)), label: "Messages per month" });
  }

  const hourLabel = (h) => `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`;
  const hours = (d) => { const v = []; for (let h = 0; h < 24; h++) v.push(d.n("messages_hour_" + String(h).padStart(2, "0")) || 0); return v; };
  function hourChart(d) {
    const vals = hours(d);
    const lab = (h) => `${h % 12 || 12}${h < 12 ? "a" : "p"}`;
    return dotChart(vals, { ticks: vals.map((_, h) => (h % 6 === 0 ? lab(h) : "")), names: vals.map((_, h) => hourLabel(h)), label: "Messages per hour of the day" });
  }

  // Stub columns. col() is null when there's nothing to show, so the ticket default takes the slot.
  const col = (lbl, value, sub) => (value === "" || value == null || (typeof value === "number" && !Number.isFinite(value)) ? null
    : { label: lbl, value: typeof value === "number" ? fmt(value) : value, sub: sub || "" });
  const tileCol = (lbl, emoji) => (emoji ? { label: lbl, tile: emoji } : null);
  const stub = (...cols) => cols.filter(Boolean).slice(0, 3);

  // Emoji-aura colours → the nearest kit accent (by hue), shown as the kit's accent-card swatch dots.
  const KIT_ACCENTS = [["vermilion", "#ff4d1f"], ["tangerine", "#ff8c1a"], ["sunflower", "#ffd23f"], ["acid", "#c6f432"], ["mint", "#3deb8f"], ["aqua", "#3fd9e8"],
    ["cobalt", "#4f7dff"], ["violet", "#9d5cff"], ["orchid", "#d86bff"], ["hot-pink", "#ff4fa3"], ["blush", "#ff9ec7"], ["pearl", "#ece5d8"]];
  function hsl(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
    if (!m) return null;
    const n = parseInt(m[1], 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, dl = mx - mn;
    const s = dl ? dl / (1 - Math.abs(2 * l - 1)) : 0;
    let h = 0;
    if (dl) h = mx === r ? ((g - b) / dl) % 6 : mx === g ? (b - r) / dl + 2 : (r - g) / dl + 4;
    return { h: (h * 60 + 360) % 360, s, l };
  }
  function kitAccent(hex) {
    const c = hsl(hex);
    if (!c) return "";
    let best = "", bd = Infinity;
    for (const [nm, kh] of KIT_ACCENTS) {
      const k = hsl(kh);
      const dh = Math.min(Math.abs(c.h - k.h), 360 - Math.abs(c.h - k.h));
      const dist = c.s < 0.2 || k.s < 0.2 ? (c.s < 0.2 && k.s < 0.2 ? Math.abs(c.l - k.l) * 100 : 999) : dh + Math.abs(c.l - k.l) * 60;
      if (dist < bd) { bd = dist; best = nm; }
    }
    return best;
  }

  const clockEmoji = (t) => (/owl|night/i.test(t) ? "🦉" : /bird|morning|early/i.test(t) ? "🐦" : /afternoon/i.test(t) ? "☀️" : /evening/i.test(t) ? "🌆" : "🕰️");
  const displayName = (d) => d.s("display_name") || d.s("username") || "you";
  const serverName = (m) => m.server || "the server";
  const firstNum = (s) => { const x = /[\d][\d,]*(?:\.\d+)?/.exec(String(s ?? "")); return x ? x[0] : ""; };

  // ---------------------------------------------------------------- scenes
  const SCENES = [
    {
      id: "hello", uses: ["display_name", "username", "avatar_url", "joined_server_date", "first_message_ever_date", "channels_active_on_server"], when: () => true, dur: 5200, photo: true,
      intro: () => "Look who it is.",
      body: (d, m) => {
        const st = m.serverStats || {};
        const total = Number(st.total_messages) || null, people = Number(st.active_members) || d.n("active_members");
        return `${name(displayName(d))}
          ${tiles([[`Messages on ${serverName(m)}`, total], ["People talking", people], ["Channels", d.n("channels_active_on_server")]], { cols: 2, row: true, voice: "stat" })}`;
      },
      stub: (d, m) => stub(
        d.has("username") ? (d.s("username").length <= 12 ? col("Admit one", `@${esc(d.s("username"))}`) : { label: "Admit one", sub: `@${esc(d.s("username"))}` }) : null,
        d.has("joined_server_date") ? col("Member since", day(d.s("joined_server_date")), String(yearOf(d.s("joined_server_date")) || ""))
          : col("Here since", day(d.s("first_message_ever_date")), String(yearOf(d.s("first_message_ever_date")) || "")),
        { label: "To be decided", empty: true },
      ),
      fine: "Some of them were yours. A lot of them, actually. Let's talk about it.",
    },
    {
      id: "messages", uses: ["messages_sent", "messages_rank", "active_members", "top_percent_chatters", "times_the_median_member", "share_of_server_messages_pct", "active_days"],
      when: (d) => d.has("messages_sent"),
      intro: (d) => pick(d, "msg", ["You had a <i>lot</i> to say this year…", "Silence? Never heard of her.", "Your keyboard has been through some things…"]),
      body: (d) => tiles([["Messages sent", d.n("messages_sent")],
        ["Server rank", d.has("messages_rank") ? `#${d.s("messages_rank")}` : "", d.has("active_members") ? `of ${fmt(d.n("active_members"))}` : ""],
        ["Of everything said", smartPct(d.n("share_of_server_messages_pct"))]], { cols: 2, row: true, voice: "stat" }),
      stub: (d) => stub(
        col("Chatters", esc(topPct(d.s("top_percent_chatters"))), "this year"),
        col("Vs. median", times(d.n("times_the_median_member")), "the typical member"),
        d.n("active_days") > 0 ? col("Per day", fmt(Math.round(d.n("messages_sent") / d.n("active_days"))), "per active day") : null,
      ),
    },
    {
      id: "typing", uses: ["minutes_typing", "words_typed", "characters_typed", "hours_typing", "avg_words_per_message", "server_avg_words_per_message"],
      when: (d) => d.has("minutes_typing") || d.has("words_typed"),
      intro: () => "All those keystrokes add up…",
      body: (d) => tiles([d.has("minutes_typing") ? ["Minutes spent typing", d.n("minutes_typing")] : ["Words typed", d.n("words_typed")],
        d.has("minutes_typing") ? ["Words", d.n("words_typed")] : ["", ""], ["Characters", d.n("characters_typed")]], { cols: 2, row: true, voice: "stat" }),
      stub: (d) => stub(
        col("In hours", esc(d.s("hours_typing")), "typing"),
        col("Per message", esc(d.s("avg_words_per_message")), "words"),
        col("Server avg", esc(d.s("server_avg_words_per_message")), "words"),
      ),
      fine: (d) => (d.has("minutes_typing") ? "Estimated from every character you sent. Like minutes listened, but for typing." : ""),
    },
    {
      id: "power", uses: ["power_level_display", "power_level", "power_level_top_percent", "active_days"], when: (d) => d.has("power_level_display"),
      intro: () => "Let's check your power level…",
      body: (d) => `${big(d.s("power_level_display"), "Power level")}
        ${d.has("power_level") ? quote(d.n("power_level") > 9000 ? "It's over 9,000." : "Not over 9,000. Yet.", "", "The scouter says") : ""}`,
      stub: (d) => stub(
        col("Points", d.n("power_level"), "points"),
        col("Server rank", esc(topPct(d.s("power_level_top_percent"))), ""),
        d.n("power_level") && d.n("active_days") ? col("Per day", fmt(Math.round(d.n("power_level") / d.n("active_days"))), "a day") : null,
      ),
      fine: "One activity score: messages, reactions, replies, mentions and memes, all rolled into one number.",
    },
    {
      id: "lastyear", uses: ["messages_change_pct", "messages_last_year"], when: (d) => d.has("messages_change_pct"),
      intro: () => "Compared to last year…",
      body: (d) => {
        const c = d.s("messages_change_pct"), n = Number(c);
        if (isNaN(n)) return `${quote(c, "", "Last year")}`;
        return `${big(`${n > 0 ? "+" : ""}${fmt(n)}%`, "Messages vs last year")}
          ${quote(n > 50 ? "Someone came out of their shell." : n < -30 ? "Touch grass arc?" : "Consistency is a skill.", "", "Our take")}`;
      },
      stub: (d) => {
        const a = d.n("messages_last_year"), b = d.n("messages_sent");
        return stub(col("Last year", a, "messages"), col("This year", b, "messages"),
          a != null && b != null ? col("Difference", `${b >= a ? "+" : "−"}${fmt(Math.abs(b - a))}`, b >= a ? "more messages" : "fewer messages") : null);
      },
    },
    {
      id: "showing-up", uses: ["active_days", "active_days_pct", "longest_streak_days", "longest_streak_start", "longest_streak_end", "longest_break_days", "longest_break_start", "longest_break_end"],
      when: (d) => d.has("active_days"),
      intro: () => "You kept showing up.",
      body: (d, m) => {
        const cal = d.has("longest_streak_start") ? yearDots(d, m) : "";
        return `${big(d.n("active_days"), "Days you showed up")}
          ${cal ? `<section>${label("One dot a day · your longest streak, lit")}${cal}</section>` : ""}`;
      },
      stub: (d) => {
        const brk = d.n("longest_break_days");
        return stub(
          d.n("longest_streak_days") > 0 ? col("Streak", d.n("longest_streak_days"), `days, ${span(d.s("longest_streak_start"), d.s("longest_streak_end"))}`) : null,
          brk > 0 ? col("Longest break", brk, `${brk === 1 ? "day" : "days"}, ${span(d.s("longest_break_start"), d.s("longest_break_end"))}`)
            : brk === 0 ? col("Breaks", "0", "not one day off") : null,
          col("Of the year", smartPct(d.n("active_days_pct")), ""),
        );
      },
      fine: "A day counts when you sent at least one message. A streak is days in a row.",
    },
    {
      id: "first-words", uses: ["first_message_date", "first_message_text", "first_message_channel", "last_message_date", "last_message_text", "joined_server_date", "first_message_ever_date"],
      when: (d) => d.has("first_message_date"),
      intro: () => "Remember how your year started?",
      body: (d, m) => {
        const first = d.has("first_message_text") ? quote(d.s("first_message_text"), "", `Your first words · ${day(d.s("first_message_date"))}`) : "";
        const last = d.has("last_message_text") ? quote(d.s("last_message_text"), "", `And most recently · ${day(d.s("last_message_date"))}`) : "";
        return `${first}${last}
          ${tiles([["First message", first ? "" : day(d.s("first_message_date")), aWeekday(d.s("first_message_date"))],
                   ["Most recent", last ? "" : day(d.s("last_message_date")), dateSub(d.s("last_message_date"), m)]], { cols: 2, voice: "stat" })}`;
      },
      stub: (d, m) => stub(
        col("Channel", chan(d.s("first_message_channel")), ""),
        d.has("joined_server_date") ? col("Joined", day(d.s("joined_server_date")), String(yearOf(d.s("joined_server_date")) || ""))
          : col("Span", daysBetween(d.s("first_message_date"), d.s("last_message_date")), "days, first to latest"),
        col("First ever", day(d.s("first_message_ever_date")), String(yearOf(d.s("first_message_ever_date")) || "")),
      ),
      fine: "Your first message of the year and your latest. “First ever” is the oldest message we have from you.",
    },
    {
      id: "clock", uses: ["chronotype", "peak_hour", "peak_hour_messages", "night_owl_pct", "early_bird_pct", "weekend_pct", "server_weekend_pct", "work_hours_pct"],
      when: (d) => d.has("peak_hour") || d.has("chronotype"),
      intro: (d) => d.n("night_owl_pct") >= 25 ? "The moon is basically your coworker…" : d.n("early_bird_pct") >= 20 ? "Up before the group chat even woke up…" : "Your clock tells a story…",
      body: (d) => {
        const [type] = splitEmoji(d.s("chronotype"));
        return `${type ? quote(type, "", "Your clock type") : ""}
          ${tiles([["Peak hour", esc(d.s("peak_hour")), d.has("peak_hour_messages") ? pl(d.n("peak_hour_messages"), "message") : ""],
                   ["After midnight", pct(d.n("night_owl_pct"))], ["Before 9 AM", pct(d.n("early_bird_pct"))]], { cols: 2, row: true, voice: "stat" })}`;
      },
      stub: (d) => stub(
        tileCol("Clock type", splitEmoji(d.s("chronotype"))[1] || (d.has("chronotype") ? clockEmoji(d.s("chronotype")) : "")),
        col("Weekends", pct(d.n("weekend_pct")), d.has("server_weekend_pct") ? `server: ${pct(d.n("server_weekend_pct"))}` : ""),
        col("Work hours", pct(d.n("work_hours_pct")), "we saw that 👀"),
      ),
      fine: "Shares of your messages sent after midnight, early in the morning, on weekends and during work hours.",
    },
    {
      id: "chat-day", uses: ["morning", "afternoon", "evening", "night"].flatMap((p) => [p + "_pct", p + "_top_channel", p + "_top_emoji"]),
      when: (d) => ["morning", "afternoon", "evening", "night"].some((p) => d.has(p + "_pct")),
      intro: () => "A day in your chat life…",
      body: (d) => `<div class="sc-parts">${["morning", "afternoon", "evening", "night"].filter((p) => d.has(p + "_pct")).map((p, i) =>
        `<div class="sc-part" style="--i:${i}">${label(p)}<div class="sc-part__row">${d.has(p + "_top_emoji") ? tile(d.s(p + "_top_emoji")) : ""}<span class="fs-stat__value">${pct(d.n(p + "_pct"))}</span></div></div>`).join("")}</div>`,
      stub: (d) => {
        const P = { morning: "5 AM – noon", afternoon: "noon – 5 PM", evening: "5 – 10 PM", night: "10 PM – 5 AM" };
        const parts = Object.keys(P).filter((p) => d.has(p + "_pct"));
        if (!parts.length) return [];
        const by = [...parts].sort((a, b) => d.n(b + "_pct") - d.n(a + "_pct"));
        const top = by[0], low = by[by.length - 1];
        const chans = [...new Set(parts.map((p) => d.s(p + "_top_channel")).filter(Boolean))];
        const cap = (s) => s[0].toUpperCase() + s.slice(1);
        return stub(
          col("Prime time", cap(top), P[top]),
          chans.length === 1 ? col("Hangout", chan(chans[0]), "morning to night") : col("Prime channel", chan(d.s(top + "_top_channel")), `in the ${top}`),
          low !== top ? col("Quietest", cap(low), P[low]) : null,
        );
      },
      fine: "Your messages by part of the day, with your go-to emoji for each one.",
    },
    {
      id: "calendar", uses: ["messages_jan", "messages_feb", "messages_mar", "messages_apr", "messages_may", "messages_jun", "messages_jul", "messages_aug", "messages_sep", "messages_oct", "messages_nov", "messages_dec", "most_active_month", "most_active_month_messages", "quietest_month", "most_active_weekday", "most_active_weekday_messages"],
      when: (d) => d.has("most_active_month") || d.has("messages_jan"),
      intro: (d) => d.has("most_active_month") ? `${esc(monthName(d.s("most_active_month")))} was <i>your</i> month.` : "Your year, month by month…",
      body: (d) => (d.has("messages_jan") ? `<section>${label("Messages by month")}${monthChart(d)}</section>` : ""),
      stub: (d) => {
        const q = d.s("quietest_month"), qn = q ? d.n("messages_" + q.toLowerCase().slice(0, 3)) : null;
        return stub(
          col("Most active", esc(monthName(d.s("most_active_month"))), d.has("most_active_month_messages") ? pl(d.n("most_active_month_messages"), "message") : ""),
          col("Favorite day", esc(d.s("most_active_weekday")), d.has("most_active_weekday_messages") ? pl(d.n("most_active_weekday_messages"), "message") : ""),
          col("Quietest", esc(monthName(q)), qn != null ? (qn === 0 ? "not a peep" : pl(qn, "message")) : ""),
        );
      },
      fine: "Messages you sent each month. Favorite day is the day of the week you talked most.",
    },
    {
      id: "hours", uses: ["messages_hour_*"], when: (d) => d.has("messages_hour_00"),
      intro: (d) => {
        const v = hours(d), best = v.indexOf(Math.max(...v));
        return best < 5 ? "3 AM thoughts? You had plenty." : best < 9 ? "Rise and grind… and type." : "Around the clock, this is when you showed up…";
      },
      body: (d) => `<section>${label("Messages by hour")}${hourChart(d)}</section>`,
      stub: (d) => {
        const v = hours(d), hi = v.indexOf(Math.max(...v)), lo = v.indexOf(Math.min(...v));
        const on = v.filter((x) => x > 0).length;
        return stub(
          col("Peak hour", hourLabel(hi), pl(v[hi], "message")),
          col("Quietest", hourLabel(lo), v[lo] ? pl(v[lo], "message") : "not a peep"),
          col("Hours active", `${on}`, "of 24"),
        );
      },
      fine: (d, m) => {
        const tz = ((m.serverStats || {}).timezone || "").split("/").pop().replace(/_/g, " ");
        return `Messages you sent in each hour of the day, all year${tz ? `, in ${esc(tz)} time` : ""}.`;
      },
    },
    {
      id: "big-day", uses: ["biggest_day_messages", "biggest_day_date", "biggest_day_top_message", "biggest_yap_session_messages", "biggest_yap_session_date", "biggest_yap_session_minutes"],
      when: (d) => d.has("biggest_day_date") || d.has("biggest_yap_session_messages"),
      intro: () => "And then there was <i>that</i> day…",
      body: (d) => `${d.has("biggest_day_top_message") ? quote(d.s("biggest_day_top_message"), "", "The highlight of that day") : ""}
        ${tiles([["Messages in one day", d.n("biggest_day_messages")],
                 ["Biggest yap session", d.n("biggest_yap_session_messages") > 1 ? d.n("biggest_yap_session_messages") : "", "in one go"],
                 ["Minutes", d.n("biggest_yap_session_messages") > 1 ? d.n("biggest_yap_session_minutes") : "", "nonstop"]], { cols: 2, row: true, voice: "stat" })}`,
      stub: (d, m) => {
        const msgs = d.n("biggest_yap_session_messages"), mins = d.n("biggest_yap_session_minutes");
        return stub(
          col("The day", day(d.s("biggest_day_date")), dateSub(d.s("biggest_day_date"), m)),
          msgs > 1 ? col("Yap session", day(d.s("biggest_yap_session_date")), dateSub(d.s("biggest_yap_session_date"), m)) : null,
          msgs > 1 && mins > 0 ? col("Pace", fmt(Math.round((msgs / mins) * 10) / 10), "a minute") : null,
        );
      },
      fine: "Your single busiest day, and the most messages you sent in one sitting.",
    },
    {
      id: "channels", uses: ["top_channel_*", "channels_posted_in", "channels_active_on_server", "home_channel_pct"],
      when: (d) => d.has("top_channel_1"),
      intro: () => "You had your favorite hangouts…",
      body: (d) => `${big(pct(d.n("home_channel_pct")), `Of your messages went to ${chan(d.s("top_channel_1"))}`)}
        <section>${label("Your top channels")}${ranked(listOf(d, "top_channel", "messages"), "msgs", { vertical: true })}</section>`,
      stub: (d) => {
        const fr = /^(#\d+)\s+in\s+(.+)$/.exec(d.s("top_channel_fan_rank"));
        return stub(
          fr ? col("Channel rank", esc(fr[1]), `in ${chan(fr[2])}`) : null,
          col("Its fans", esc(topPct(d.s("top_channel_fan_top_percent"))), ""),
          col("Explored", d.n("channels_posted_in"), d.has("channels_active_on_server") ? `of ${fmt(d.n("channels_active_on_server"))} channels` : "channels"),
        );
      },
      fine: (d) => `Channel rank and top % are among everyone who posted in ${chan(d.s("top_channel_1"))}.`,
    },
    {
      id: "eras", uses: ["era_1", "era_1_months", "era_2", "era_2_months", "era_3", "era_3_months"], when: (d) => d.has("era_1"),
      intro: () => "Every year has its eras…",
      body: (d) => [1, 2, 3].filter((i) => d.has("era_" + i)).map((i) =>
        `<section class="sc-era">${label(esc(d.s(`era_${i}_months`)))}<p class="fs-quote">${quoteText(rich(chanText(d.s("era_" + i))))}</p>${monthStrip(d.s(`era_${i}_months`))}</section>`).join(""),
      stub: (d) => {
        const eras = [1, 2, 3].filter((i) => d.has("era_" + i));
        const len = (s) => { const p = String(s).split(/\s*[–-]\s*/).map((x) => MON3.indexOf(x.slice(0, 3))); return p.length === 2 && p[0] >= 0 && p[1] >= 0 ? p[1] - p[0] + 1 : p.length === 1 && p[0] >= 0 ? 1 : null; };
        const longest = eras.map((i) => ({ i, n: len(d.s(`era_${i}_months`)) })).filter((e) => e.n).sort((a, b) => b.n - a.n)[0];
        return stub(
          col("Eras", eras.length, eras.length === 1 ? "one long one" : "this year"),
          longest ? col("Longest", longest.n, `${longest.n === 1 ? "month" : "months"}, ${esc(d.s(`era_${longest.i}_months`))}`) : null,
          { label: "Next era", empty: true },
        );
      },
      fine: (d, m) => {
        const main = (m.serverStats || {}).main_channel;
        return `Your year split into stretches by where you hung out${main ? `, not counting ${chan(main)}, where everyone lives` : ""}. The next one is up to you.`;
      },
    },
    {
      id: "threads", uses: ["threads_started", "biggest_thread", "biggest_thread_messages"], when: (d) => d.n("threads_started") > 0,
      intro: () => "You started some conversations of your own…",
      body: (d) => `${big(d.n("threads_started"), "Threads & forum posts started")}
        ${d.has("biggest_thread") ? `<section>${label("Your biggest one")}${ranked([{ name: chanText(d.s("biggest_thread")), value: d.s("biggest_thread_messages") }], "msgs", { vertical: true })}</section>` : ""}`,
      stub: (d) => {
        const parent = chanText(d.s("biggest_thread")).split(/\s+›\s+/)[0];
        return stub(
          col("Biggest", d.n("biggest_thread_messages"), "messages"),
          parent && parent.startsWith("#") ? { label: "Posted in", sub: rich(parent) } : null,
          d.n("threads_started") > 1 && d.n("biggest_thread_messages") ? col("Per thread", fmt(Math.round(d.n("biggest_thread_messages") / d.n("threads_started"))), "messages, at least") : null,
        );
      },
    },
    {
      id: "talk-about", uses: ["top_mentioned_*", "mentions_sent", "at_mentions_sent", "name_drops_sent"], when: (d) => d.has("top_mentioned_1"),
      intro: () => "You couldn't stop talking about them…",
      body: (d) => `${big(d.n("mentions_sent"), "Messages involving someone")}
        <section>${label("Most mentioned")}${ranked(listOf(d, "top_mentioned", "count"), "times")}</section>`,
      stub: (d) => stub(
        col("@pings", d.n("at_mentions_sent"), ""),
        col("Name drops", d.n("name_drops_sent"), "typed out"),
        d.n("mentions_sent") && d.n("top_mentioned_1_count") ? col("#1 share", share(d.n("top_mentioned_1_count"), d.n("mentions_sent")), `about ${rich(d.s("top_mentioned_1"))}`) : null,
      ),
      fine: "Messages of yours that @mentioned someone, named them or replied to them.",
    },
    {
      id: "talked-about", uses: ["most_mentioned_by_*", "mentions_received", "mentions_sent"], when: (d) => d.has("most_mentioned_by_1"),
      intro: () => "And these people couldn't stop talking about <i>you</i>.",
      body: (d) => {
        const rest = listOf(d, "most_mentioned_by", "count").slice(1);
        return `${big(d.s("most_mentioned_by_1"), "Talks about you most", { sub: d.has("most_mentioned_by_1_count") ? `in ${pl(d.n("most_mentioned_by_1_count"), "message")}` : "" })}
          ${rest.length ? `<section>${label("Close behind")}${ranked(rest, "times")}</section>` : ""}`;
      },
      stub: (d) => stub(
        col("About you", d.n("mentions_received"), "messages"),
        d.n("mentions_received") && d.n("mentions_sent") ? col("Vs. you", times(Math.round((d.n("mentions_received") / d.n("mentions_sent")) * 100) / 100), "you talk") : null,
        col("Top three", sum(...[1, 2, 3].map((i) => d.n(`most_mentioned_by_${i}_count`))) || "", "from them"),
      ),
      fine: "Messages from others that @mentioned you, named you or replied to you.",
    },
    {
      id: "sidekick", uses: ["sidekick_*", "active_days"], when: (d) => d.has("sidekick_1"),
      intro: () => "Every main character needs a sidekick.",
      body: (d) => {
        const rest = listOf(d, "sidekick", "score").slice(1);
        return `${big(d.s("sidekick_1"), "Your sidekick")}
          ${rest.length ? `<section>${label("The rest of the squad")}${ranked(rest, "pts")}</section>` : ""}`;
      },
      stub: (d) => {
        const a = d.n("sidekick_1_score"), b = d.n("sidekick_2_score");
        if (b == null) {
          return stub(col("Bond points", a, `with ${rich(d.s("sidekick_1"))}`), col("Squad", "2", "just you two"),
            a && d.n("active_days") ? col("Per day", fmt(Math.round(a / d.n("active_days"))), "bond points a day") : null);
        }
        return stub(
          col("Bond points", a, `with ${rich(d.s("sidekick_1"))}`),
          col("Lead", `+${fmt(a - b)}`, `over ${rich(d.s("sidekick_2"))}`),
          col("Squad", sum(...[1, 2, 3].map((i) => d.n(`sidekick_${i}_score`))) || "", "points"),
        );
      },
      fine: "Your closest connections on the server, scored in bond points.",
    },
    {
      id: "convos", uses: ["top_replied_to_*", "chat_partner_*", "replies_sent", "replies_received"], when: (d) => d.has("top_replied_to_1") || d.has("chat_partner_1"),
      intro: () => "Your conversations had regulars…",
      body: (d) => `${d.has("top_replied_to_1") ? `<section>${label("You reply to")}${ranked(listOf(d, "top_replied_to", "count"), "replies")}</section>` : ""}
        ${d.has("chat_partner_1") ? `<section>${label("Back-and-forths with")}${ranked(listOf(d, "chat_partner", "exchanges"), "exchanges")}</section>` : ""}`,
      stub: (d) => stub(
        col("Replies sent", d.n("replies_sent"), ""),
        col("Replies got", d.n("replies_received"), ""),
        d.n("replies_sent") && d.n("replies_received") ? col("Give & take", (d.n("replies_sent") / d.n("replies_received")).toFixed(2), "per reply back") : null,
      ),
      fine: "Replies are Discord replies. A back-and-forth is a run of messages you two traded.",
    },
    {
      id: "fans", uses: ["biggest_fan_*", "top_reacted_to_*"], when: (d) => d.has("biggest_fan_1") || d.has("top_reacted_to_1"),
      intro: () => "You have fans. Real ones.",
      body: (d) => `${d.has("biggest_fan_1") ? big(d.s("biggest_fan_1"), "Your biggest fan", { sub: d.has("biggest_fan_1_reactions") ? `${pl(d.n("biggest_fan_1_reactions"), "reaction")} on your messages` : "" }) : ""}
        ${d.has("top_reacted_to_1") ? `<section>${label("You hype up")}${ranked(listOf(d, "top_reacted_to", "reactions"), "reacts")}</section>` : ""}`,
      stub: (d) => {
        const mutual = d.has("biggest_fan_1") && d.s("biggest_fan_1") === d.s("top_reacted_to_1");
        return stub(
          col("Fan no. 2", d.n("biggest_fan_2_reactions"), rich(d.s("biggest_fan_2"))),
          col("Fan no. 3", d.n("biggest_fan_3_reactions"), rich(d.s("biggest_fan_3"))),
          mutual ? col("Mutual", "Yes", `you hype ${rich(d.s("biggest_fan_1"))} back`)
            : col("Top three", sum(...[1, 2, 3].map((i) => d.n(`biggest_fan_${i}_reactions`))) || "", "reactions"),
        );
      },
      fine: "Fans are the people who react to your messages most. Counts are reactions.",
    },
    {
      id: "twin", uses: ["server_twin", "server_twin_similarity_pct", "active_members"], when: (d) => d.has("server_twin"),
      intro: () => "Somewhere on this server is someone… just like you.",
      body: (d) => `${big(d.s("server_twin"), "Your server twin")}
        ${d.has("server_twin_similarity_pct") ? `<section>${label("How alike you are")}${meter(d.n("server_twin_similarity_pct"), 100, { cols: 20, label: `${d.s("server_twin_similarity_pct")}% match` })}</section>` : ""}`,
      stub: (d, m) => {
        const people = Number((m.serverStats || {}).active_members) || d.n("active_members");
        return stub(
          col("Match", pct(d.n("server_twin_similarity_pct")), "similar"),
          people > 1 ? col("Out of", fmt(people - 1), "other members") : null,
          { label: "Matched on", sub: "channels, hours & words" },
        );
      },
      fine: "The member whose channels, hours and words look most like yours. One dot per percent.",
    },
    {
      id: "one-sided", uses: ["one_sided_with", "one_sided_you_sent", "one_sided_they_sent"], when: (d) => d.has("one_sided_with"),
      intro: () => "Not every friendship is equal… 💔",
      body: (d) => `${big(d.s("one_sided_with"), "Your most one-sided friendship")}
        ${tiles([["You reached out", d.n("one_sided_you_sent")], ["They did", d.n("one_sided_they_sent")]], { cols: 2, voice: "stat" })}`,
      stub: (d) => {
        const a = d.n("one_sided_you_sent"), b = d.n("one_sided_they_sent");
        return stub(
          a && b ? col("Ratio", times(Math.round((a / b) * 10) / 10), "you to them") : null,
          a != null && b != null ? col("Unanswered", `+${fmt(a - b)}`, "more from you") : null,
          { label: "Their reply", empty: true },
        );
      },
      fine: "Maybe send them a meme. Or don't. We're not your therapist.",
    },
    {
      id: "social", uses: ["people_interacted_with", "social_rank", "everyone_pings", "newcomers_welcomed", "active_members"],
      when: (d) => d.has("people_interacted_with"),
      intro: () => "Your social life, in numbers…",
      body: (d, m) => {
        const people = Number((m.serverStats || {}).active_members) || d.n("active_members");
        const n = d.n("people_interacted_with");
        return `${big(n, "People you interacted with", { sub: people ? `of ${fmt(people)} on the server` : "" })}
          ${people && n <= people ? meter(n, people, { cols: 39, label: `${n} of ${people} members` }) : ""}`;
      },
      stub: (d) => {
        const ev = d.n("everyone_pings");
        return stub(
          col("Social rank", d.has("social_rank") ? `#${esc(d.s("social_rank"))}` : "", "biggest circle"),
          col("Welcomed", d.n("newcomers_welcomed"), d.n("newcomers_welcomed") === 0 ? "there's always next year" : "newcomers"),
          col("@everyone", ev, ev > 0 ? (ev === 1 ? "ping. Bold." : "pings. Bold.") : "a pillar of restraint"),
        );
      },
      fine: "One dot per member. The lit ones are the people you replied to, mentioned or reacted to.",
    },
    {
      id: "emojis", uses: ["emojis_in_messages", "top_emoji_*", "top_text_emoji_*", "custom_emoji_pct", "messages_sent"],
      when: (d) => d.has("top_emoji_1") || d.has("emojis_in_messages"),
      intro: () => "You were pretty expressive this year…",
      body: (d) => `${big(d.n("emojis_in_messages"), "Emojis in your messages")}
        ${d.has("top_emoji_1") ? `<section>${label("Overall favorites")}${emojiRow(listOf(d, "top_emoji", "count"))}</section>` : ""}
        ${d.has("top_text_emoji_1") ? `<section>${label("Typed most")}${emojiRow(listOf(d, "top_text_emoji", "count"))}</section>` : ""}`,
      stub: (d, m) => {
        const st = m.serverStats || {};
        return stub(
          col("Custom", pct(d.n("custom_emoji_pct")), d.n("custom_emoji_pct") === 0 ? "a purist" : "server emojis"),
          d.n("emojis_in_messages") && d.n("messages_sent") ? col("Per 100", fmt(Math.round((d.n("emojis_in_messages") / d.n("messages_sent")) * 1000) / 10), "messages") : null,
          tileCol(`${serverName(m)}'s #1`.length > 14 ? "Server's #1" : `${esc(serverName(m))}'s #1`, st.emoji_of_the_year_1),
        );
      },
      fine: "Overall counts the emojis in your messages and your reactions. Typed counts messages only.",
    },
    {
      id: "reactions", uses: ["reactions_given", "reactions_received", "favorite_react_*", "reactions_given_rank", "avg_reactions_per_message", "reactions_received_rank", "top_react_received_*", "reactions_given_per_received"],
      when: (d) => d.has("reactions_received") || d.has("favorite_react_1"),
      intro: () => "Reactions: the love language of Discord.",
      body: (d) => `${tiles([["Reactions given", d.n("reactions_given")], ["Received", d.n("reactions_received")]], { cols: 2, voice: "stat" })}
        ${d.has("favorite_react_1") ? `<section>${label("You react with")}${emojiRow(listOf(d, "favorite_react", "count"))}</section>` : ""}
        ${d.has("top_react_received_1") ? `<section>${label("They react to you with")}${emojiRow(listOf(d, "top_react_received", "count"))}</section>` : ""}`,
      stub: (d) => stub(
        col("Giver rank", d.has("reactions_given_rank") ? `#${esc(d.s("reactions_given_rank"))}` : "", "on the server"),
        col("Getter rank", d.has("reactions_received_rank") ? `#${esc(d.s("reactions_received_rank"))}` : "", d.has("avg_reactions_per_message") ? `${esc(d.s("avg_reactions_per_message"))} per message` : "on the server"),
        col("Give & take", esc(d.s("reactions_given_per_received")), "per one back"),
      ),
    },
    {
      id: "aura", uses: ["emoji_aura", "emoji_aura_colors", "top_emoji_1", "top_emoji_2"], when: (d) => d.has("emoji_aura"),
      intro: () => "We read your emoji aura…",
      body: (d) => {
        const moods = d.s("emoji_aura").split(/\s*\+\s*/).filter(Boolean);
        const colors = d.s("emoji_aura_colors").split(/[,\s]+/).filter(Boolean).map(kitAccent);
        return `<section>${label("Your emoji aura")}${name(d.s("emoji_aura"), { scale: 0.82 })}</section>
          ${moods.length ? `<ul class="fs-list sc-swatches">${moods.map((mo, i) => `<li style="--i:${i}">${colors[i]
            ? `<i class="sc-swatch" style="--c:var(--fs-${colors[i]})" aria-hidden="true"></i>` : ""}${esc(mo)}${colors[i] ? `<sup>${colors[i].replace("-", " ")}</sup>` : ""}</li>`).join("")}</ul>` : ""}`;
      },
      stub: (d) => stub(
        tileCol("Read from", d.s("top_emoji_1")),
        tileCol("And", d.s("top_emoji_2")),
        { label: "Your colour", value: `<span class="sc-accent-name"></span>`, sub: "on every ticket" },
      ),
      fine: "Your top two emoji moods, read from the emojis you use most, with the kit colour nearest each.",
    },
    {
      id: "hall-of-fame", uses: ["most_reacted_message_*", "avg_reactions_per_message"], when: (d) => d.has("most_reacted_message_reactions"),
      intro: () => "One message broke the server…",
      body: (d) => `${d.has("most_reacted_message_text") ? quote(d.s("most_reacted_message_text"), "", "It said") : ""}
        ${big(d.n("most_reacted_message_reactions"), "Reactions on one message")}
        ${d.n("most_reacted_message_reactions") > 0 ? `<section>${label("One dot per reaction")}${meter(Math.min(400, d.n("most_reacted_message_reactions")), Math.min(400, d.n("most_reacted_message_reactions")), { cols: Math.min(31, d.n("most_reacted_message_reactions")), label: `${d.s("most_reacted_message_reactions")} reactions` })}</section>` : ""}
        ${link(d.s("most_reacted_message_link"), "open it in Discord")}`,
      stub: (d, m) => {
        const avg = Number(d.s("avg_reactions_per_message"));
        return stub(
          col("Posted", day(d.s("most_reacted_message_date")), dateSub(d.s("most_reacted_message_date"), m)),
          col("In", chan(d.s("most_reacted_message_channel").split(/\s+›\s+/)[0]), d.s("most_reacted_message_channel").split(/\s+›\s+/).slice(1).map(rich).join(" › ")),
          avg > 0 ? col("Vs. usual", times(d.n("most_reacted_message_reactions") / avg), "your average") : null,
        );
      },
      fine: (d) => (d.has("most_reacted_message_text") ? "Your most-reacted message of the year." : "Your most-reacted message of the year. What it said stays between you and the server."),
    },
    {
      id: "self-love", uses: ["self_reactions", "self_replies", "reactions_given", "replies_sent"], when: (d) => d.n("self_reactions") > 0 || d.n("self_replies") > 0,
      intro: () => "Self-love is important…",
      body: (d) => `${tiles([["Reacted to yourself", d.n("self_reactions")], ["Replied to yourself", d.n("self_replies")]], { cols: 2, voice: "stat" })}
        ${quote("Your biggest fan is you. Respect.", "", "The verdict")}`,
      fine: "Times you reacted to your own messages, and replied to yourself.",
      stub: (d) => stub(
        d.n("reactions_given") ? col("Reacts", share(d.n("self_reactions"), d.n("reactions_given")), "of yours, to you") : null,
        d.n("replies_sent") ? col("Replies", share(d.n("self_replies"), d.n("replies_sent")), "of yours, to you") : null,
        col("Self-love", sum(d.n("self_reactions"), d.n("self_replies")), "in total"),
      ),
    },
    {
      id: "catchphrase", uses: ["catchphrase", "catchphrase_count", "most_used_phrase_*", "messages_sent"], when: (d) => d.has("catchphrase") || d.has("most_used_phrase_1"),
      intro: () => "You have a catchphrase. You know you do.",
      body: (d) => `${d.has("catchphrase") ? quote(d.s("catchphrase"), "", "Your catchphrase") : ""}
        ${d.has("most_used_phrase_1") ? `<section>${label("Most used phrases")}${ranked(listOf(d, "most_used_phrase", "count"), "×")}</section>` : ""}`,
      stub: (d) => {
        const c = d.s("catchphrase").toLowerCase();
        const sig = [1, 2, 3].find((i) => d.s("signature_phrase_" + i).toLowerCase() === c && d.has(`signature_phrase_${i}_vs_server`));
        return stub(
          col("Said in", d.n("catchphrase_count"), "messages"),
          col("That's", oneIn(d.n("catchphrase_count"), d.n("messages_sent")), "of messages"),
          sig ? col("Vs. server", times(Number(firstNum(d.s(`signature_phrase_${sig}_vs_server`)).replace(/,/g, ""))), "the server rate")
            : col("Runner-up", d.n("most_used_phrase_2_count"), `“${rich(d.s("most_used_phrase_2"))}”`),
        );
      },
      fine: "Your catchphrase is the phrase you repeat most. Counts are messages that contain it.",
    },
    {
      id: "signature", uses: ["signature_phrase_*", "signature_word_*"], when: (d) => d.has("signature_phrase_1") || d.has("signature_word_1"),
      intro: () => "Some things only <i>you</i> say…",
      body: (d) => `${d.has("signature_phrase_1") ? `<section>${label("Signature phrases")}${quotes(listOf(d, "signature_phrase", "count"))}</section>` : ""}
        ${d.has("signature_word_1") ? `<section>${label("Words that are basically yours")}${ranked(listOf(d, "signature_word", "count"), "×")}</section>` : ""}`,
      stub: (d) => stub(...[1, 2, 3].map((i) => {
        const x = Number(firstNum(d.s(`signature_phrase_${i}_vs_server`)).replace(/,/g, ""));
        return x ? col(`No. ${i}`, times(x), "the server rate") : null;
      })),
      fine: "Phrases and words you say far more than anyone else. × is how much more than the server.",
    },
    {
      id: "words", uses: ["unique_words", "top_word_*", "vocabulary_rank", "words_typed"], when: (d) => d.has("top_word_1") || d.has("unique_words"),
      intro: () => "Your vocabulary, examined…",
      body: (d) => `${big(d.n("unique_words"), "Different words used")}
        ${d.has("top_word_1") ? `<section>${label("Your top words")}${ranked(listOf(d, "top_word", "count"), "×")}</section>` : ""}`,
      stub: (d, m) => {
        const total = Number((m.serverStats || {}).total_words);
        return stub(
          col("Vocab rank", d.has("vocabulary_rank") ? `#${esc(d.s("vocabulary_rank"))}` : "", "on the server"),
          col("Variety", oneIn(d.n("unique_words"), d.n("words_typed")), "words was new"),
          total && d.n("words_typed") ? col("Word share", share(d.n("words_typed"), total), "of the server's words") : null,
        );
      },
    },
    {
      id: "laughs", uses: ["laughs", "laughs_received", "favorite_laugh", "favorite_laugh_count", "laughs_received_rank", "messages_sent"], when: (d) => d.has("laughs") || d.has("laughs_received"),
      intro: (d) => d.s("favorite_laugh") === "💀" ? "You died laughing. Repeatedly." : "Something was always funny…",
      body: (d) => {
        const fav = d.s("favorite_laugh"), isEmoji = window.WrappedEmoji && window.WrappedEmoji.src(fav);
        return `${tiles([["Times you laughed", d.n("laughs")], ["Laughs you caused", d.n("laughs_received")]], { cols: 2, voice: "stat" })}
          ${fav ? (isEmoji ? `<section>${label("Signature laugh")}${emojiRow([{ name: fav, value: d.s("favorite_laugh_count") }])}</section>`
            : `<section>${label("Signature laugh")}${quotes([{ name: fav, value: d.s("favorite_laugh_count") }])}</section>`) : ""}`;
      },
      stub: (d) => stub(
        col("Class clown", d.has("laughs_received_rank") ? `#${esc(d.s("laughs_received_rank"))}` : "", d.s("laughs_received_rank") === "1" ? "the server's funniest" : "on the server"),
        d.n("laughs") && d.n("laughs_received") ? col("Laugh ratio", times(Math.round((d.n("laughs_received") / d.n("laughs")) * 10) / 10), "caused per laugh") : null,
        d.n("laughs") && d.n("messages_sent") ? col("Per 100", fmt(Math.round((d.n("laughs") / d.n("messages_sent")) * 1000) / 10), "messages") : null,
      ),
      fine: "Laughs are lols, lmaos, hahas and crying-laughing emojis. Laughs caused are people laughing at yours.",
    },
    {
      id: "era", uses: ["texting_era_year", "texting_era_label", "era_slang_top"], when: (d) => d.has("texting_era_year"),
      intro: () => "We checked your slang against the archives…",
      body: (d) => {
        const lead = (d.s("texting_era_label") || "You text like it's").replace(d.s("texting_era_year"), "").trim();
        return `${big(d.s("texting_era_year"), esc(lead))}
          ${d.has("era_slang_top") ? quote(d.s("era_slang_top"), "", "The evidence") : ""}`;
      },
      stub: (d, m) => {
        const gap = Number(m.period) - d.n("texting_era_year");
        const slang = d.s("era_slang_top").split(/\s*,\s*/).filter(Boolean);
        return stub(
          Number.isFinite(gap) && gap >= 0 ? col("Behind by", gap, gap === 1 ? "year" : "years") : null,
          slang.length ? col("Exhibits", slang.length, "slang words") : null,
          Number.isFinite(gap) ? col("Verdict", gap >= 6 ? "Vintage" : gap >= 3 ? "Retro" : "Current", gap >= 6 ? "and proud of it" : gap >= 3 ? "a little dated" : "keeping up") : null,
        );
      },
      fine: "The year your slang peaked, judged by the words that dated you.",
    },
    {
      id: "tone", uses: ["positivity_label", "positivity_pct", "all_caps_messages", "all_caps_pct", "no_caps_pct", "questions_asked", "questions_pct", "exclamation_messages", "exclamation_pct"],
      when: (d) => d.has("positivity_label") || d.has("all_caps_pct") || d.has("questions_asked"),
      intro: (d) => d.n("all_caps_pct") >= 10 ? "WHY ARE YOU YELLING" : d.n("no_caps_pct") >= 40 ? "capital letters? never heard of them" : "Let's talk about your tone…",
      body: (d) => `${d.has("positivity_label") ? quote(d.s("positivity_label"), "", d.has("positivity_pct") ? `${pct(d.n("positivity_pct"))} of your feelings were positive` : "Your vibe check") : ""}
        ${tiles([["ALL CAPS", pct(d.n("all_caps_pct"))], ["No caps at all", pct(d.n("no_caps_pct"))]], { cols: 2, voice: "stat" })}`,
      stub: (d) => stub(
        col("Questions", d.n("questions_asked"), d.has("questions_pct") ? `${pct(d.n("questions_pct"))} of messages` : "asked"),
        col("Exclaims!", d.n("exclamation_messages"), d.has("exclamation_pct") ? `${pct(d.n("exclamation_pct"))} of messages` : "messages"),
        col("Yelled", d.n("all_caps_messages"), "in caps"),
      ),
      fine: "Positivity counts your emotional words. ALL CAPS and no caps are shares of your messages.",
    },
    {
      id: "manners", uses: ["swears", "favorite_swear", "swears_per_100_messages", "thanks_said", "sorry_said", "please_said", "good_mornings", "good_nights"],
      when: (d) => ["swears", "thanks_said", "good_mornings"].some((k) => d.has(k)),
      intro: (d) => d.n("swears") > d.n("thanks_said") ? "The swear jar would like a word…" : "Manners check…",
      body: (d) => `${tiles([["Swear jar", d.n("swears"), d.has("swears_per_100_messages") ? `${esc(d.s("swears_per_100_messages"))} per 100 messages` : ""],
          ["Thank-yous", d.n("thanks_said")], ["Sorrys", d.n("sorry_said")]], { cols: 2, row: true, voice: "stat" })}
        ${d.has("favorite_swear") && d.n("swears") > 0 ? quote(d.s("favorite_swear"), "", "Favorite swear") : ""}`,
      stub: (d) => stub(
        col("Pleases", d.n("please_said"), "said"),
        col("Mornings", d.n("good_mornings"), "good mornings"),
        col("Nights", d.n("good_nights"), "good nights"),
      ),
      fine: "The swear jar, plus every thank-you, sorry, please, good morning and good night you sent.",
    },
    {
      id: "essay", uses: ["longest_message_words", "longest_message_text", "longest_message_date", "one_word_messages_pct", "edited_messages", "edited_pct", "avg_words_per_message"],
      when: (d) => d.has("longest_message_words") || d.has("edited_messages"),
      intro: () => "Sometimes you wrote essays. Sometimes… one word.",
      body: (d) => `${d.has("longest_message_text") ? quote(d.s("longest_message_text").slice(0, 160) + (d.s("longest_message_text").length > 160 ? "…" : ""), "", "Your longest message") : ""}
        ${tiles([["Words in one message", d.n("longest_message_words")], ["One-word messages", pct(d.n("one_word_messages_pct"))], ["Edited", d.n("edited_messages"), "after sending"]], { cols: 2, row: true, voice: "stat" })}`,
      stub: (d, m) => {
        const avg = Number(d.s("avg_words_per_message"));
        return stub(
          col("Written", day(d.s("longest_message_date")), dateSub(d.s("longest_message_date"), m)),
          avg > 0 && d.n("longest_message_words") ? col("Vs. usual", times(d.n("longest_message_words") / avg), "your average") : null,
          col("Edit rate", pct(d.n("edited_pct")), "of messages"),
        );
      },
      fine: "Your longest message, by words, and how often you went back to fix one.",
    },
    {
      id: "media", uses: ["images_sent", "gifs_sent", "videos_sent", "files_sent", "voice_notes_sent", "favorite_gif", "stickers_sent", "favorite_sticker", "most_reacted_image_url", "most_reacted_image_reactions"],
      when: (d) => ["images_sent", "gifs_sent", "stickers_sent"].some((k) => d.n(k) > 0),
      intro: (d) => d.n("gifs_sent") > d.n("images_sent") ? "Why use words when a GIF exists?" : "A picture is worth a thousand messages…",
      body: (d) => `${tiles([["Images", d.n("images_sent")], ["GIFs", d.n("gifs_sent")], ["Videos", d.n("videos_sent")], ["Stickers", d.n("stickers_sent")]], { cols: 2, voice: "stat" })}
        ${d.has("favorite_sticker") ? quote(d.s("favorite_sticker"), "", "Favorite sticker") : ""}
        ${link(d.s("favorite_gif"), "your signature GIF")}`,
      stub: (d) => stub(
        col("Voice notes", d.n("voice_notes_sent"), "sent"),
        col("Files", d.n("files_sent"), "everything else"),
        d.has("most_reacted_image_reactions") ? col("Most-loved", d.n("most_reacted_image_reactions"), safeUrl(d.s("most_reacted_image_url")) ? link(d.s("most_reacted_image_url"), d.n("most_reacted_image_reactions") === 1 ? "reaction, one image" : "reactions, one image") : d.n("most_reacted_image_reactions") === 1 ? "reaction on one image" : "reactions on one image") : null,
      ),
      fine: "Images, GIFs, videos, stickers, voice notes and files you posted this year.",
    },
    {
      id: "soundtrack", uses: ["links_shared", "music_links_shared", "spotify_links", "youtube_links", "soundtrack_*", "top_site_*"],
      when: (d) => d.n("music_links_shared") > 0 || d.n("links_shared") > 0,
      intro: (d) => d.n("music_links_shared") > 0 ? "You were the server's DJ…" : "You brought the internet to the server…",
      body: (d) => `${big(d.n("links_shared"), "Links shared")}
        ${d.has("top_site_1") ? `<section>${label("Your top sites")}${ranked(listOf(d, "top_site", "links"), "links", { vertical: true })}</section>` : ""}
        ${d.has("soundtrack_1") ? `<section>${label("Your shared soundtrack")}${ranked(listOf(d, "soundtrack", "").map((t) => {
          const [title, url] = t.name.includes(" — ") ? t.name.split(" — ") : ["", t.name];
          return { name: t.name, html: safeUrl(url) ? `<a class="fs-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(title || url)}</a>` : esc(t.name) };
        }), "", { vertical: true })}</section>` : ""}`,
      stub: (d) => stub(
        col("Songs", d.n("music_links_shared"), d.n("music_links_shared") === 1 ? "song shared" : "songs shared"),
        col("Spotify", d.n("spotify_links"), "links"),
        col("YouTube", d.n("youtube_links"), "links"),
      ),
      fine: "Links you posted, by website. Songs are Spotify, YouTube Music, Apple Music and SoundCloud links.",
    },
    {
      id: "extras", uses: ["commands_used", "favorite_command", "favorite_bot", "polls_created", "messages_forwarded", "messages_pinned"],
      when: (d) => ["polls_created", "messages_forwarded", "messages_pinned", "commands_used"].some((k) => d.n(k) > 0),
      intro: (d) => d.n("commands_used") > 50 ? "You and the bots? Besties." : "The little things…",
      body: (d) => `${big(d.n("commands_used"), "Bot commands run")}
        ${tiles([["Favorite bot", d.s("favorite_bot")], ["Favorite command", d.s("favorite_command")]], { cols: 2, voice: "stub" })}`,
      stub: (d) => stub(
        col("Polls", d.n("polls_created"), "created"),
        col("Forwarded", d.n("messages_forwarded"), "messages"),
        col("Pinned", d.n("messages_pinned"), d.n("messages_pinned") === 1 ? "message of yours" : "messages of yours"),
      ),
      fine: "Bot commands, polls, forwards and pins: the little things that keep a server running.",
    },
    {
      id: "style", uses: ["triple_texts", "conversations_started", "chats_killed", "dead_channels_revived", "conversation_starter_rank", "longest_monologue", "avg_messages_per_turn", "necro_replies"],
      when: (d) => d.has("triple_texts") || d.has("conversations_started"),
      intro: (d) => d.n("triple_texts") > 20 ? "Why send one message when you can send five?" : "Your conversation style, analyzed…",
      body: (d) => tiles([["Triple texts", d.n("triple_texts")], ["Convos started", d.n("conversations_started")],
        ["Chats killed", d.n("chats_killed")], ["Channels revived", d.n("dead_channels_revived")]], { cols: 2, voice: "stat" }),
      stub: (d) => stub(
        col("Starter rank", d.has("conversation_starter_rank") ? `#${esc(d.s("conversation_starter_rank"))}` : "", d.s("conversation_starter_rank") === "1" ? "the server's best" : "on the server"),
        col("Monologue", d.n("longest_monologue"), "in a row"),
        col("Per turn", esc(d.s("avg_messages_per_turn")), "messages"),
      ),
      fine: (d) => `Triple texts: 3+ in a row with nobody answering. Chats killed: you had the last word.${d.has("necro_replies") ? ` Necro replies: ${fmt(d.n("necro_replies"))}.` : ""}`,
    },
    {
      id: "speed", uses: ["median_reply_minutes", "reply_speed_rank", "ratios_given", "ratios_received", "questions_left_on_read", "left_on_read_pct"],
      when: (d) => d.has("median_reply_minutes") || d.has("ratios_given"),
      intro: () => "Speed, ghosts and ratios…",
      body: (d) => {
        const mins = d.n("median_reply_minutes");
        const head = mins == null ? "" : mins < 2 ? big(Math.round(mins * 60), "Median reply time", { suffix: "s" }) : big(mins, "Median reply, in minutes", { decimals: 1 });
        return `${head}
          ${tiles([["Ratios given", d.n("ratios_given")], ["Got ratio'd", d.n("ratios_received")]], { cols: 2, voice: "stat" })}`;
      },
      stub: (d) => stub(
        col("Speed rank", d.has("reply_speed_rank") ? `#${esc(d.s("reply_speed_rank"))}` : "", d.s("reply_speed_rank") === "1" ? "fastest on the server" : "on the server"),
        col("Left on read", d.n("questions_left_on_read"), d.n("questions_left_on_read") === 1 ? "question 👻" : "questions 👻"),
        col("Ghosted", pct(d.n("left_on_read_pct")), "of questions"),
      ),
      fine: "How fast you usually reply to other people, and how often a question of yours went unanswered.",
    },
    {
      id: "voice", uses: ["voice_hours", "voice_rank", "voice_sessions", "longest_voice_session_hours", "top_voice_channel"], when: (d) => d.n("voice_hours") > 0,
      intro: (d) => d.n("voice_hours") > 200 ? "You basically lived in voice chat…" : "You hopped on the call…",
      body: (d) => `${big(d.n("voice_hours"), "Hours in voice chat", { decimals: 1 })}
        ${d.has("top_voice_channel") ? `<section>${label("Favorite channel")}${ranked([{ name: d.s("top_voice_channel") }], "")}</section>` : ""}`,
      stub: (d) => {
        // Hand-filled hours (voice_hours.csv) have no calls or longest call: show what the total adds up to instead.
        const h = d.n("voice_hours");
        return stub(
          col("Voice rank", d.has("voice_rank") ? `#${esc(d.s("voice_rank"))}` : "", d.s("voice_rank") === "1" ? "voice chat landlord" : "in voice chat"),
          d.has("voice_sessions") ? col("Calls", d.n("voice_sessions"), "joined")
            : h >= 24 ? col("Nonstop", h / 24, "days' worth") : col("Minutes", Math.round(h * 60), "in total"),
          d.has("longest_voice_session_hours") ? col("Longest", esc(d.s("longest_voice_session_hours")), "hours, one call")
            : h >= 365 ? col("A day", h / 365, "hours, on average") : h >= 6 ? col("A day", Math.round(h * 60 / 365), "minutes, on average") : null,
        );
      },
      fine: "Hours you spent in voice chat this year. Voice rank is among everyone with voice hours.",
    },
    {
      id: "awards", uses: ["server_awards", "server_awards_meaning", "server_awards_count", "podium_finishes"], when: (d) => d.has("server_awards") || d.has("podium_finishes"),
      intro: (d) => d.n("server_awards_count") > 0 ? "The results are in… 🏆" : "You made the podium…",
      body: (d) => {
        const deCaps = (s) => String(s).replace(/\b[A-Z]{4,}\b/g, (w) => w[0] + w.slice(1).toLowerCase());
        const raw = d.s("server_awards_meaning").split(";").map((x) => x.trim());
        const means = raw.map((x) => x.split(" — counted in ")[0]);
        const awards = d.s("server_awards").split(";").map((a) => a.trim()).filter(Boolean);
        const pods = d.s("podium_finishes").split(";").map((a) => a.trim()).filter(Boolean);
        const maxA = pods.length ? 3 : 4;
        return `${awards.length ? `<section class="sc-awards">${label(awards.length === 1 ? "Server award" : "Server awards")}${awards.slice(0, maxA).map((a, i) =>
            callout(esc(deCaps(a)), means[i] ? esc(means[i]) : "")).join("")}${awards.length > maxA ? `<span class="fs-label">+${awards.length - maxA} more</span>` : ""}</section>` : ""}
          ${pods.length ? `<section>${label("Podium finishes")}${ranked(pods.slice(0, 6).map((p) => {
            const mm = /^(#\d+)\s+(.+)$/.exec(p);
            return { name: mm ? deCaps(mm[2]) : deCaps(p), value: mm ? mm[1] : "" };
          }), "", { vertical: pods.length > 2 })}</section>` : ""}`;
      },
      stub: (d) => {
        const pods = d.s("podium_finishes").split(";").map((a) => a.trim()).filter(Boolean);
        return stub(
          tileCol("Trophy case", "🏆"),
          col("Awards", d.n("server_awards_count") ?? "", d.n("server_awards_count") === 1 ? "first place" : "first places"),
          col("Podiums", pods.length, "2nd & 3rd"),
        );
      },
      fine: (d) => {
        const where = [...new Set(d.s("server_awards_meaning").split(";").map((x) => (x.split(" — counted in ")[1] || "").trim()).filter(Boolean))];
        return `Awards go to whoever finished #1 on the server; the podium is #2 and #3.${where.length === 1 ? ` Most only count ${chan(where[0])}.` : ""}`;
      },
    },
    {
      // When an AI vibe was written, the vibe scene below is the "you are" moment instead.
      id: "persona", uses: ["persona", "persona_description", "persona_reason", "persona_runner_up"], when: (d) => d.has("persona") && !d.has("vibe"),
      intro: () => "After all that, we know exactly who you are.",
      body: (d) => `<section>${label("You are")}${name(d.s("persona"), { scale: 0.82 })}</section>
        ${d.has("persona_description") ? quote(d.s("persona_description"), "", "In a sentence") : ""}`,
      stub: (d) => personaStub(d, false),
      fine: "Your persona is the role your numbers fit best. The runner-up came close.",
    },
    {
      id: "vibe", when: (d) => d.has("vibe"),
      uses: ["vibe", "vibe_reason", "vibe_alternates", "persona", "persona_description", "persona_reason", "persona_runner_up"],
      intro: () => "After all that, we had an AI read your whole year. The verdict…",
      body: (d) => {
        const alts = d.s("vibe_alternates").split(/\s*;\s*/).filter(Boolean).slice(0, 3);
        return `${quote(d.s("vibe"), "", "This year your vibes were")}
          ${alts.length ? `<section>${label("We also considered")}${quotes(alts.map((a) => ({ name: a })), { small: true })}</section>` : ""}`;
      },
      stub: (d) => personaStub(d, true),
      fine: (d) => (d.has("vibe_reason") ? esc(d.s("vibe_reason"))
        : d.has("persona_description") ? `${esc(d.s("persona"))}: ${esc(d.s("persona_description").replace(/^./, (c) => c.toLowerCase()))}` : "Your AI vibe ✨"),
    },
  ];

  // Persona on the stub: what it is (vibe scene), why, and the runner-up.
  function personaStub(d, withName) {
    const parts = d.s("persona_reason").split(/\s*·\s*/).filter(Boolean);
    let why = null;
    if (parts[0]) {
      const m = /^(.*?)([\d][\d,]*(?:\.\d+)?)\s*(.*)$/.exec(parts[0]);
      if (m) {
        const [, pre, n, post] = m;
        const [w1, ...rest] = post.split(/\s+/);
        const sub = pre.trim() ? `${w1} ${pre.trim()} ${rest.join(" ")}` : post;
        why = col("Because", esc(n), chan(sub.trim()));
      }
    }
    const top = parts.find((p) => /^top /i.test(p));
    return stub(
      withName ? col("On paper", esc(noThe(d.s("persona"))), "") : null,
      why,
      !withName && top ? col("That's", esc(topPct(top.replace(/\s+on the server$/i, ""))), "on the server") : null,
      col("Runner-up", esc(noThe(d.s("persona_runner_up"))), ""),
    );
  }

  // ---------------------------------------------------------------- leftovers ("fine print" tickets)
  // Every column no scene claimed: non-zero ones on "fine print" tickets (kit specs: mono name, value,
  // meaning), perfect zeros on "never" tickets. story.js calls this (WRAPPED_SCENES.leftovers) with
  // the leftover columns and data/key.json.
  const humanize = (k) => k.replace(/_pct$/, " %").replace(/_/g, " ").replace(/\b(\d+)\b/g, "#$1").replace(/^./, (c) => c.toUpperCase());
  function leftovers(d, keys, KEY = {}) {
    const isZero = (k) => /^0(\.0+)?$/.test(d.s(k));
    const zeros = keys.filter(isZero), rest = keys.filter((k) => !isZero(k));
    const counted = d.header.filter((k) => d.has(k)).length;
    const value = (k) => { const n = d.n(k); return n != null && !/date|year/.test(k) ? fmt(n) + (k.endsWith("_pct") ? "%" : "") : d.s(k); };
    const list = (ks) => specs(ks.map((k) => [esc(humanize(k)), rich(value(k)), KEY[k] ? esc(KEY[k]) : ""]));
    const out = [];
    const per = Object.keys(KEY).length ? 7 : 11, pages = Math.ceil(rest.length / per);
    for (let i = 0; i < rest.length; i += per) {
      const chunk = rest.slice(i, i + per), page = i / per + 1;
      out.push({
        id: "fine-print-" + page, uses: chunk,
        intro: () => (i ? "Still more? You were busy." : "And now, the fine print…"),
        body: () => `<section>${label("Everything else we counted")}${list(chunk)}</section>`,
        stub: () => stub(
          col("On this ticket", chunk.length, chunk.length === 1 ? "stat" : "stats"),
          pages > 1 ? col("Page", page, `of ${pages}`) : null,
          col("Counted", counted, "in your recap"),
        ),
        fine: "Every stat we counted shows up somewhere in your recap. These are the rest.",
      });
    }
    const zp = 10, zpages = Math.ceil(zeros.length / zp);
    for (let i = 0; i < zeros.length; i += zp) {
      const chunk = zeros.slice(i, i + zp), page = i / zp + 1;
      out.push({
        id: "never-" + page, uses: chunk,
        intro: () => (i ? "…and a few more zeros." : "Things you <i>never</i> did this year…"),
        body: () => `<section>${label("A perfect zero in")}${list(chunk)}</section>
          ${quote(pick(d, "never" + page, ["Mysterious. Restrained. Iconic.", "Some things are better left undone.", "Zero. Zilch. Nada. Respect."]), "", "Our take")}`,
        stub: () => stub(
          col("Zeros", zeros.length, zeros.length === 1 ? "perfect one" : "perfect ones"),
          zpages > 1 ? col("Page", page, `of ${zpages}`) : col("Restraint", "100%", "on these"),
          col("Counted", counted, "in your recap"),
        ),
        fine: "Zero is still a number. Non-transferable.",
      });
    }
    return out;
  }

  // Columns that power the finale (also counted as "used").
  const FINALE_USES = ["highlight_*", "wrapped_summary", "vibe", "messages_sent", "top_percent_chatters", "top_mentioned_1", "top_mentioned_1_count", "top_mentioned_2", "top_mentioned_2_count", "top_mentioned_3", "top_mentioned_3_count", "top_emoji_1", "most_active_month", "most_active_weekday"];   // shown whenever present; story.js adds the rest per person (finale def `uses`)

  window.WRAPPED_SCENES = {
    SCENES, FINALE_USES, MONTH_NAMES, leftovers,
    helpers: { esc, rich, fmt, big, stat: big, line, badge, callout, tiles, stats: tiles, ranked, list: ranked, listOf, quote, quotes, pct,
      emojiRow, tile, specs, dotChart, dotGrid, meter, monthChart, hourChart, label, name, pick, topPct, link,
      chan, chanText, day, weekday, smartPct, col, tileCol },
  };
})();

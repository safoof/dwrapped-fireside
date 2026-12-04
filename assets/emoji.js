/* Emoji, Discord-style.
 *
 * Unicode emoji render as Twemoji (the set Discord uses, CC-BY 4.0) from jsDelivr, which allows
 * cross-origin use, so image capture can inline them. If an image fails, it falls back to the
 * native glyph.
 *
 * Custom Discord emojis arrive in the CSVs as Discord's own markup: <:name:id> (or <a:name:id> when
 * animated). They render from emojis/<id>.<ext> (copied here by the wrapped app's Publish step from
 * the bot's emoji cache); a missing file falls back to Discord's CDN (also CORS-enabled), then text.
 *
 *   WrappedEmoji.rich(text)      escape text; emoji → <img class="emoji">
 *   WrappedEmoji.richHtml(html)  same for already-escaped HTML that may hold escaped tokens
 *   WrappedEmoji.src(text)       image URL when `text` is exactly one emoji (unicode or custom), else ""
 *   WrappedEmoji.twemoji(seq)    Twemoji URL for one unicode emoji sequence
 */
(function () {
  "use strict";

  const TW_BASE = "https://cdn.jsdelivr.net/gh/jdecked/twemoji@16.0.1/assets/svg/";
  const TOKEN_RE = /&lt;(a?):(\w{1,64}):(\d{5,25})&gt;/g;
  const RAW_TOKEN_RE = /^<(a?):(\w{1,64}):(\d{5,25})>$/;
  // flags (pairs of regional indicators), keycaps, then pictographs with modifiers / ZWJ sequences
  const UNICODE_RE = /\p{Regional_Indicator}{2}|[#*0-9]️?⃣|\p{Extended_Pictographic}(?:️|[\u{1F3FB}-\u{1F3FF}]|[\u{E0020}-\u{E007F}])*(?:‍\p{Extended_Pictographic}(?:️|[\u{1F3FB}-\u{1F3FF}])*)*/gu;
  let index = {};

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const cdn = (id, animated) => `https://cdn.discordapp.com/emojis/${id}.${animated ? "gif" : "png"}?size=96`;

  /** Twemoji file name: lowercase hex code points joined by "-", U+FE0F dropped unless it's a ZWJ sequence. */
  function twemoji(seq) {
    const cps = [...seq].map((c) => c.codePointAt(0));
    const keep = cps.includes(0x200d) ? cps : cps.filter((c) => c !== 0xfe0f);
    return TW_BASE + keep.map((c) => c.toString(16)).join("-") + ".svg";
  }

  // Text-default symbols (©, ®, ™, ↔, ‼ …) stay text unless they ask for emoji presentation (U+FE0F).
  const isTextDefault = (seq) => [...seq].length === 1 && seq.codePointAt(0) < 0x2300;

  function customSrc(animated, id) {
    const entry = index[id];
    return entry && entry.file ? `emojis/${entry.file}` : `emojis/${id}.${animated ? "gif" : "png"}`;
  }

  function customImg(animated, name, id) {
    return `<img class="emoji" src="${customSrc(animated, id)}" data-cdn="${cdn(id, animated)}" alt=":${name}:" title=":${name}:" draggable="false" decoding="async">`;
  }

  function twImg(seq) {
    return `<img class="emoji emoji--tw" src="${twemoji(seq)}" alt="${seq}" draggable="false" decoding="async" crossorigin="anonymous">`;
  }

  const unicodeToImg = (html) => html.replace(UNICODE_RE, (m) => (isTextDefault(m) ? m : twImg(m)));

  /** Escape `text`; render unicode emoji as Twemoji and custom-emoji tokens as their images. */
  function rich(text) {
    return unicodeToImg(esc(text)).replace(TOKEN_RE, (_, a, name, id) => customImg(Boolean(a), name, id));
  }

  /** Same, for an already-escaped HTML string. Only touches text between tags. */
  function richHtml(html) {
    return String(html ?? "").split(/(<[^>]*>)/).map((part) => (part.startsWith("<") ? part
      : unicodeToImg(part).replace(TOKEN_RE, (_, a, name, id) => customImg(Boolean(a), name, id)))).join("");
  }

  /** Image URL when `text` is exactly one emoji (unicode or custom token), else "". */
  function src(text) {
    const t = String(text ?? "").trim();
    const m = RAW_TOKEN_RE.exec(t);
    if (m) return customSrc(Boolean(m[1]), m[3]);
    UNICODE_RE.lastIndex = 0;
    const u = t.match(UNICODE_RE);
    return u && u.length === 1 && u[0] === t ? twemoji(t) : "";
  }

  // Missing local file -> Discord CDN (once), then text. Twemoji failure -> the native glyph.
  document.addEventListener("error", (e) => {
    const el = e.target;
    if (!(el instanceof HTMLImageElement) || !(el.classList.contains("emoji") || el.classList.contains("fs-tile__emoji"))) return;
    if (el.dataset.cdn && !el.dataset.triedCdn) {
      el.dataset.triedCdn = "1";
      el.crossOrigin = "anonymous";
      el.src = el.dataset.cdn;
      return;
    }
    const span = document.createElement("span");
    span.className = el.classList.contains("fs-tile__emoji") ? "fs-tile__emoji fs-tile__emoji--glyph" : "ej";
    span.textContent = el.alt;
    el.replaceWith(span);
  }, true);

  const ready = fetch("emojis/index.json", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : {}))
    .then((j) => { index = j || {}; })
    .catch(() => {});

  window.WrappedEmoji = { rich, richHtml, src, twemoji, ready };
})();

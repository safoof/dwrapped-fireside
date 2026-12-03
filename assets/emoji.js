/* Custom Discord emojis.
 *
 * The CSVs carry custom emojis as Discord's own markup: <:name:id> (or <a:name:id> when animated).
 * WrappedEmoji.rich(text) escapes the text and turns those tokens into inline images, served from
 * emojis/<id>.<ext> (copied here by the wrapped app's Publish step from the bot's emoji cache).
 * If a file is missing it falls back to Discord's CDN, which allows cross-origin use, so image
 * capture still works.
 */
(function () {
  "use strict";

  const TOKEN_RE = /&lt;(a?):(\w{1,64}):(\d{5,25})&gt;/g;
  const UNICODE_RE = /(?:\p{Extended_Pictographic}|\p{Regional_Indicator})(?:️|⃣|[\u{1F3FB}-\u{1F3FF}]|‍(?:\p{Extended_Pictographic}))*/gu;
  let index = {};

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const cdn = (id, animated) => `https://cdn.discordapp.com/emojis/${id}.${animated ? "gif" : "png"}?size=96`;

  function img(animated, name, id) {
    const entry = index[id];
    const local = entry && entry.file ? `emojis/${entry.file}` : `emojis/${id}.${animated ? "gif" : "png"}`;
    return `<img class="emoji" src="${local}" data-cdn="${cdn(id, animated)}" alt=":${name}:" title=":${name}:" draggable="false" decoding="async">`;
  }

  /** Escape `text`; render custom-emoji tokens as <img>; wrap unicode emoji so they keep their colors. */
  function rich(text) {
    return esc(text)
      .replace(UNICODE_RE, '<span class="ej">$&</span>')
      .replace(TOKEN_RE, (_, a, name, id) => img(Boolean(a), name, id));
  }

  /** Same, for an already-escaped HTML string that may contain escaped tokens. */
  function richHtml(html) {
    return String(html ?? "").replace(TOKEN_RE, (_, a, name, id) => img(Boolean(a), name, id));
  }

  // Missing local file -> Discord CDN (once), then a text fallback.
  document.addEventListener("error", (e) => {
    const el = e.target;
    if (!(el instanceof HTMLImageElement) || !el.classList.contains("emoji")) return;
    if (el.dataset.cdn && !el.dataset.triedCdn) {
      el.dataset.triedCdn = "1";
      el.crossOrigin = "anonymous";
      el.src = el.dataset.cdn;
    } else {
      el.replaceWith(document.createTextNode(el.alt));
    }
  }, true);

  const ready = fetch("emojis/index.json", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : {}))
    .then((j) => { index = j || {}; })
    .catch(() => {});

  window.WrappedEmoji = { rich, richHtml, ready };
})();

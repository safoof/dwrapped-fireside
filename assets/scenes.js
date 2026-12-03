/* Discord Wrapped — the story, scene by scene.
 *
 * Each scene:  { id, theme, uses, when(d), intro(d), body(d), dur }
 *   uses   column names (or "prefix*") this scene displays — anything not used by any
 *          scene lands on the "everything else" scene, so every CSV stat shows up somewhere.
 *   intro  the teaser line shown first ("You were pretty expressive this year…")
 *   body   the reveal (HTML). Elements with data-count animate from 0.
 * `d` is a row accessor: d.s(col) string, d.n(col) number|null, d.has(col).
 */
(function () {
  "use strict";

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // keep color emoji in full color inside gradient (background-clip:text) headings
  const EMOJI_RE = /(?:\p{Extended_Pictographic}|\p{Regional_Indicator})(?:\uFE0F|\u20E3|[\u{1F3FB}-\u{1F3FF}]|\u200D(?:\p{Extended_Pictographic}))*/gu;
  const emo = (html) => html.replace(EMOJI_RE, '<span class="ej">$&</span>');
  // escape + render custom Discord emoji tokens (<:name:id>) as images (see emoji.js)
  const rich = (s) => (window.WrappedEmoji ? window.WrappedEmoji.rich(s) : emo(esc(s)));
  const fmt = (n) => (n == null ? "" : Number(n).toLocaleString("en-US", { maximumFractionDigits: 1 }));
  const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const MONTH_NAMES = { Jan: "January", Feb: "February", Mar: "March", Apr: "April", May: "May", Jun: "June", Jul: "July", Aug: "August", Sep: "September", Oct: "October", Nov: "November", Dec: "December" };

  // deterministic "random" pick per person+scene so replays read the same
  function pick(d, key, options) {
    let h = 2166136261;
    for (const ch of (d.s("username") || "") + key) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    return options[Math.abs(h) % options.length];
  }

  // ---------------------------------------------------------------- building blocks
  const big = (value, label, opts = {}) => {
    const num = typeof value === "number" ? value : null;
    const shown = num != null ? `<span data-count="${num}" data-decimals="${opts.decimals || 0}">${fmt(num)}</span>${opts.suffix || ""}` : rich(value);
    return `<div class="big holo ${opts.size || ""}">${shown}</div>${label ? `<div class="big-label">${label}</div>` : ""}`;
  };
  const line = (html, cls = "") => `<p class="line ${cls}">${html}</p>`;
  const badge = (html) => html ? `<div class="badge">${html}</div>` : "";
  const tiles = (items) => {
    const ok = items.filter(([, v]) => v !== "" && v != null);
    return ok.length ? `<div class="tiles">${ok.map(([k, v]) => `<div class="tile"><b>${rich(v)}</b><span>${esc(k)}</span></div>`).join("")}</div>` : "";
  };
  const ranked = (rows, unit) => {
    const ok = rows.filter((r) => r.name);
    return `<ol class="ranked">${ok.map((r, i) => `<li style="--i:${i}"><span class="pos">${i + 1}</span><span class="nm">${rich(r.name)}</span>${r.value !== "" && r.value != null ? `<span class="val">${esc(fmt(r.value))}${unit ? " " + unit : ""}</span>` : ""}</li>`).join("")}</ol>`;
  };
  const listOf = (d, prefix, countSuffix) => {
    const out = [];
    for (let i = 1; i <= 10; i++) {
      if (!d.has(`${prefix}_${i}`)) break;
      out.push({ name: d.s(`${prefix}_${i}`), value: countSuffix ? d.s(`${prefix}_${i}_${countSuffix}`) : "" });
    }
    return out;
  };
  const quote = (text, meta) => text ? `<blockquote class="quote"><p>${rich(text)}</p>${meta ? `<cite>${esc(meta)}</cite>` : ""}</blockquote>` : "";
  const pct = (v) => (v == null ? "" : `${fmt(v)}%`);
  const safeUrl = (u) => (/^https:\/\//i.test(u || "") ? u : "");
  const link = (url, label) => safeUrl(url) ? `<a class="lnk" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)} ↗</a>` : "";
  const topPct = (s) => (s ? s.replace(/^top /i, "Top ") : "");
  const emojiRow = (items) => `<div class="emoji-row">${items.filter((x) => x.name).map((x, i) => `<div class="emo" style="--i:${i}"><span class="e">${rich(x.name)}</span><span class="c">${esc(fmt(x.value))}</span></div>`).join("")}</div>`;

  function monthChart(d) {
    const vals = MONTHS.map((m) => d.n("messages_" + m) || 0);
    const max = Math.max(1, ...vals);
    const peak = vals.indexOf(Math.max(...vals));
    return barChart(vals, MONTHS.map((m) => m[0].toUpperCase()), MONTHS.map((m) => m.toUpperCase()), "Messages per month");
  }

  function hourChart(d) {
    const vals = [];
    for (let h = 0; h < 24; h++) vals.push(d.n("messages_hour_" + String(h).padStart(2, "0")) || 0);
    const lab = (h) => `${h % 12 || 12}${h < 12 ? "a" : "p"}`;
    return barChart(vals, vals.map((_, h) => (h % 6 === 0 ? lab(h) : "")), vals.map((_, h) => lab(h).toUpperCase() + "M"), "Messages per hour of the day");
  }

  // One series: neutral bars, the peak in full ink with the only direct label. Tooltip via title.
  function barChart(vals, ticks, names, label) {
    const max = Math.max(1, ...vals);
    const peak = vals.indexOf(Math.max(...vals));
    return `<div class="chart-wrap"><div class="chart" role="img" aria-label="${esc(label)}" style="--cols:${vals.length}">
      ${vals.map((v, i) => `<div class="col ${i === peak && v > 0 ? "peak" : ""}" style="--h:${Math.max(1.5, (100 * v) / max)}%" title="${esc(names[i])}: ${fmt(v)} messages">
        ${i === peak && v > 0 ? `<span class="peak-label">${fmt(v)}</span>` : ""}
        <div class="bar" style="--i:${i}"></div>${ticks[i] ? `<span class="m">${esc(ticks[i])}</span>` : ""}</div>`).join("")}
    </div></div>`;
  }

  // ---------------------------------------------------------------- scenes
  const SCENES = [
    {
      id: "hello", theme: "midnight", uses: ["display_name", "username", "avatar_url"], when: () => true, dur: 5200,
      intro: (d, m) => `Hey ${esc(d.s("display_name"))}.`,
      body: (d, m) => {
        const st = m.serverStats || {};
        const total = Number(st.total_messages), people = Number(st.active_members);
        return `${d.s("avatar_url") ? `<img class="avatar-xl" src="${esc(d.s("avatar_url"))}" crossorigin="anonymous" alt="">` : ""}
          ${big(m.period === "all-time" ? "All time" : m.period, "", { size: "xl" })}${line(`happened on <b>${esc(m.server || "the server")}</b>.`)}
          ${total ? line(`<b>${fmt(total)}</b> messages${people ? ` from <b>${fmt(people)}</b> people` : ""}. Some of them were yours. A <i>lot</i> of them, actually.`, "small") : ""}
          ${line("Let's talk about it.", "dim")}`;
      },
    },
    {
      id: "messages", theme: "lime", uses: ["messages_sent", "messages_rank", "active_members", "top_percent_chatters", "times_the_median_member", "share_of_server_messages_pct"],
      when: (d) => d.has("messages_sent"),
      intro: (d) => pick(d, "msg", ["You had a <i>lot</i> to say this year…", "Silence? Never heard of her.", "Your keyboard has been through some things…"]),
      body: (d) => `${big(d.n("messages_sent"), "messages sent")}
        ${d.has("top_percent_chatters") ? badge(`You're in the <b>${esc(d.s("top_percent_chatters"))}</b> of chatters this year!!`) : ""}
        ${tiles([["server rank", d.has("messages_rank") ? `#${d.s("messages_rank")} of ${d.s("active_members")}` : ""],
                 ["of everything said", pct(d.n("share_of_server_messages_pct"))],
                 ["vs the median member", d.s("times_the_median_member") && d.s("times_the_median_member") + "×"]])}`,
    },
    {
      id: "typing", theme: "ocean", uses: ["words_typed", "characters_typed", "minutes_typing", "hours_typing", "avg_words_per_message", "server_avg_words_per_message"],
      when: (d) => d.has("minutes_typing") || d.has("words_typed"),
      intro: () => "All those keystrokes add up…",
      body: (d) => `${d.has("minutes_typing") ? big(d.n("minutes_typing"), "minutes spent typing") : big(d.n("words_typed"), "words typed")}
        ${d.has("hours_typing") ? line(`That's <b>${esc(d.s("hours_typing"))} hours</b> of pure typing.`) : ""}
        ${tiles([["words", fmt(d.n("words_typed"))], ["characters", fmt(d.n("characters_typed"))],
                 ["words / message", d.s("avg_words_per_message")], ["server average", d.s("server_avg_words_per_message")]])}`,
    },
    {
      id: "power", theme: "chrome", uses: ["power_level", "power_level_display", "power_level_top_percent"], when: (d) => d.has("power_level_display"),
      intro: () => "We measured your server aura…",
      body: (d) => `${big(d.s("power_level_display"), `power level${d.has("power_level") ? ` · ${fmt(d.n("power_level"))} points` : ""}`, { size: "xl" })}
        ${d.has("power_level_top_percent") ? badge(`${esc(topPct(d.s("power_level_top_percent")))} of the server`) : ""}
        ${line("messages, reactions, replies, mentions and memes, all rolled into one number.", "dim small")}`,
    },
    {
      id: "lastyear", theme: "sunset", uses: ["messages_last_year", "messages_change_pct"], when: (d) => d.has("messages_change_pct"),
      intro: () => "Compared to last year…",
      body: (d) => {
        const c = d.s("messages_change_pct");
        const n = Number(c);
        const head = isNaN(n) ? c : `${n > 0 ? "+" : ""}${fmt(n)}%`;
        return `${big(head, isNaN(n) ? "" : "messages vs last year")}
          ${line(isNaN(n) ? "Welcome to the server, rookie." : n > 50 ? "Someone came out of their shell." : n < -30 ? "Touch grass arc?" : "Consistency is a skill.")}
          ${tiles([["last year", fmt(d.n("messages_last_year"))], ["this year", fmt(d.n("messages_sent"))]])}`;
      },
    },
    {
      id: "showing-up", theme: "mint", uses: ["active_days", "active_days_pct", "longest_streak_days", "longest_streak_start", "longest_streak_end", "longest_break_days", "longest_break_start", "longest_break_end"],
      when: (d) => d.has("active_days"),
      intro: () => "You kept showing up.",
      body: (d) => `${big(d.n("active_days"), `days active${d.has("active_days_pct") ? ` · ${pct(d.n("active_days_pct"))} of the year` : ""}`)}
        ${d.n("longest_streak_days") > 1 ? badge(`🔥 <b>${esc(d.s("longest_streak_days"))}-day streak</b> · ${esc(d.s("longest_streak_start"))} → ${esc(d.s("longest_streak_end"))}`) : ""}
        ${d.n("longest_break_days") > 2 ? line(`…then you vanished for <b>${esc(d.s("longest_break_days"))} days</b> (${esc(d.s("longest_break_start"))} → ${esc(d.s("longest_break_end"))}). We noticed.`, "small")
          : d.n("longest_break_days") > 0 ? line(`Longest break: <b>${esc(d.s("longest_break_days"))} day${d.n("longest_break_days") === 1 ? "" : "s"}</b> (${esc(d.s("longest_break_start"))}${d.s("longest_break_end") !== d.s("longest_break_start") ? " → " + esc(d.s("longest_break_end")) : ""}). Commitment.`, "small") : ""}`,
    },
    {
      id: "first-words", theme: "violet", uses: ["first_message_date", "first_message_text", "first_message_channel", "last_message_date", "last_message_text", "joined_server_date", "first_message_ever_date"],
      when: (d) => d.has("first_message_date"),
      intro: () => "Remember how your year started?",
      body: (d) => `${d.has("first_message_text") ? quote(d.s("first_message_text"), `${d.s("first_message_date")} · ${d.s("first_message_channel")}`) : big(d.s("first_message_date"), "your first message of the year")}
        ${d.has("last_message_text") ? `<div class="small-label">and most recently…</div>${quote(d.s("last_message_text"), d.s("last_message_date"))}` : ""}
        ${tiles([["joined the server", d.s("joined_server_date")], ["first message on record", d.s("first_message_ever_date")]])}`,
    },
    {
      id: "clock", theme: "midnight", uses: ["peak_hour", "peak_hour_messages", "chronotype", "night_owl_pct", "early_bird_pct", "weekend_pct", "server_weekend_pct", "work_hours_pct"],
      when: (d) => d.has("peak_hour") || d.has("chronotype"),
      intro: (d) => d.n("night_owl_pct") >= 25 ? "The moon is basically your coworker…" : d.n("early_bird_pct") >= 20 ? "Up before the group chat even woke up…" : "Your clock tells a story…",
      body: (d) => `${d.has("chronotype") ? big(d.s("chronotype"), "", { size: "md" }) : ""}
        ${d.has("peak_hour") ? line(`Your peak hour: <b>${esc(d.s("peak_hour"))}</b>${d.has("peak_hour_messages") ? ` (${fmt(d.n("peak_hour_messages"))} messages)` : ""}`) : ""}
        ${tiles([["after midnight", pct(d.n("night_owl_pct"))], ["before 9 AM", pct(d.n("early_bird_pct"))],
                 ["on weekends", pct(d.n("weekend_pct"))], ["during work hours 👀", pct(d.n("work_hours_pct"))]])}
        ${d.has("server_weekend_pct") ? line(`(server weekend average: ${pct(d.n("server_weekend_pct"))})`, "dim small") : ""}`,
    },
    {
      id: "chat-day", theme: "candy", uses: ["morning", "afternoon", "evening", "night"].flatMap((p) => [p + "_pct", p + "_top_channel", p + "_top_emoji"]),
      when: (d) => ["morning", "afternoon", "evening", "night"].some((p) => d.has(p + "_pct")),
      intro: () => "A day in your chat life…",
      body: (d) => `<div class="day-grid">${[["morning", "🌅"], ["afternoon", "☀️"], ["evening", "🌆"], ["night", "🌙"]].map(([p, icon], i) =>
        `<div class="day" style="--i:${i}"><div class="day-h">${icon} ${p}</div><b>${pct(d.n(p + "_pct"))}</b>
         <span>${esc(d.s(p + "_top_channel"))}</span><span class="e">${rich(d.s(p + "_top_emoji"))}</span></div>`).join("")}</div>`,
    },
    {
      id: "calendar", theme: "gold", uses: ["messages_jan", "messages_feb", "messages_mar", "messages_apr", "messages_may", "messages_jun", "messages_jul", "messages_aug", "messages_sep", "messages_oct", "messages_nov", "messages_dec", "most_active_month", "most_active_month_messages", "quietest_month", "most_active_weekday", "most_active_weekday_messages"],
      when: (d) => d.has("most_active_month") || d.has("messages_jan"),
      intro: (d) => d.has("most_active_month") ? `${esc(MONTH_NAMES[d.s("most_active_month")] || d.s("most_active_month"))} was <i>your</i> month.` : "Your year, month by month…",
      body: (d) => `${d.has("messages_jan") ? monthChart(d) : ""}
        ${tiles([["busiest month", d.s("most_active_month") && `${d.s("most_active_month")} · ${fmt(d.n("most_active_month_messages"))}`],
                 ["favorite day", d.s("most_active_weekday") && `${d.s("most_active_weekday")}${d.has("most_active_weekday_messages") ? " · " + fmt(d.n("most_active_weekday_messages")) : ""}`], ["quietest month", d.s("quietest_month")]])}`,
    },
    {
      id: "hours", theme: "ocean", uses: ["messages_hour_*"], when: (d) => d.has("messages_hour_00"),
      intro: (d) => {
        let best = 0, bv = -1;
        for (let h = 0; h < 24; h++) { const v = d.n("messages_hour_" + String(h).padStart(2, "0")) || 0; if (v > bv) { bv = v; best = h; } }
        return best < 5 ? "3 AM thoughts? You had plenty." : best < 9 ? "Rise and grind… and type." : "Around the clock, this is when you showed up…";
      },
      body: (d) => `<div class="small-label">your messages by hour</div>${hourChart(d)}`,
    },
    {
      id: "big-day", theme: "ember", uses: ["biggest_day_date", "biggest_day_messages", "biggest_day_top_message", "biggest_yap_session_messages", "biggest_yap_session_date", "biggest_yap_session_minutes"],
      when: (d) => d.has("biggest_day_date") || d.has("biggest_yap_session_messages"),
      intro: () => "And then there was <i>that</i> day…",
      body: (d) => `${d.has("biggest_day_messages") ? big(d.n("biggest_day_messages"), `messages on ${esc(d.s("biggest_day_date"))}`) : ""}
        ${d.has("biggest_day_top_message") ? quote(d.s("biggest_day_top_message"), "the highlight of that day") : ""}
        ${d.n("biggest_yap_session_messages") > 1 ? badge(`Biggest yap session: <b>${fmt(d.n("biggest_yap_session_messages"))} messages</b> in ${fmt(d.n("biggest_yap_session_minutes"))} minutes (${esc(d.s("biggest_yap_session_date"))})`) : ""}`,
    },
    {
      id: "channels", theme: "lime", uses: ["top_channel_*", "channels_posted_in", "channels_active_on_server", "home_channel_pct"],
      when: (d) => d.has("top_channel_1"),
      intro: () => "You had your favorite hangouts…",
      body: (d) => `<div class="small-label">your top channels</div>${ranked(listOf(d, "top_channel", "messages"), "msgs")}
        ${d.has("top_channel_fan_rank") ? badge(`You're <b>${esc(d.s("top_channel_fan_rank"))}</b>${d.has("top_channel_fan_top_percent") ? ` · ${esc(d.s("top_channel_fan_top_percent"))} of its fans` : ""}`) : ""}
        ${tiles([["channels you posted in", d.has("channels_posted_in") ? `${d.s("channels_posted_in")} / ${d.s("channels_active_on_server")}` : ""],
                 ["in your #1 channel", pct(d.n("home_channel_pct"))]])}`,
    },
    {
      id: "eras", theme: "violet", uses: ["era_1", "era_1_months", "era_2", "era_2_months", "era_3", "era_3_months"], when: (d) => d.has("era_1"),
      intro: () => "Every year has its eras…",
      body: (d) => `<div class="eras">${[1, 2, 3].filter((i) => d.has("era_" + i)).map((i) =>
        `<div class="era" style="--i:${i}"><span>${esc(d.s(`era_${i}_months`))}</span><b>${esc(d.s("era_" + i))}</b></div>`).join("")}</div>`,
    },
    {
      id: "threads", theme: "ocean", uses: ["threads_started", "biggest_thread", "biggest_thread_messages"], when: (d) => d.n("threads_started") > 0,
      intro: () => "You started some conversations of your own…",
      body: (d) => `${big(d.n("threads_started"), "threads & forum posts started")}
        ${d.has("biggest_thread") ? line(`Biggest one: <b>${esc(d.s("biggest_thread"))}</b> with ${fmt(d.n("biggest_thread_messages"))} messages.`) : ""}`,
    },
    {
      id: "talk-about", theme: "candy", uses: ["top_mentioned_*"], when: (d) => d.has("top_mentioned_1"),
      intro: () => "You couldn't stop talking about them…",
      body: (d) => `<div class="small-label">the people you mention, @, and reply to most</div>${ranked(listOf(d, "top_mentioned", "count"), "times")}`,
    },
    {
      id: "talked-about", theme: "sunset", uses: ["most_mentioned_by_*"], when: (d) => d.has("most_mentioned_by_1"),
      intro: () => "And these people couldn't stop talking about <i>you</i>.",
      body: (d) => `${ranked(listOf(d, "most_mentioned_by", "count"), "times")}`,
    },
    {
      id: "sidekick", theme: "gold", uses: ["sidekick_*"], when: (d) => d.has("sidekick_1"),
      intro: () => "Every main character needs a sidekick.",
      body: (d) => `${big(d.s("sidekick_1"), `your sidekick${d.has("sidekick_1_score") ? ` · ${fmt(d.n("sidekick_1_score"))} bond points` : ""}`, { size: "lg" })}
        ${d.has("sidekick_2") ? `<div class="small-label">the rest of the squad</div>${ranked(listOf(d, "sidekick", "score").slice(1), "pts")}` : ""}`,
    },
    {
      id: "convos", theme: "mint", uses: ["top_replied_to_*", "chat_partner_*"], when: (d) => d.has("top_replied_to_1") || d.has("chat_partner_1"),
      intro: () => "Your conversations had regulars…",
      body: (d) => `${d.has("top_replied_to_1") ? `<div class="small-label">you reply to</div>${ranked(listOf(d, "top_replied_to", "count"), "replies")}` : ""}
        ${d.has("chat_partner_1") ? `<div class="small-label">back-and-forth partners</div>${ranked(listOf(d, "chat_partner", "exchanges"), "exchanges")}` : ""}`,
    },
    {
      id: "fans", theme: "ember", uses: ["biggest_fan_*", "top_reacted_to_*"], when: (d) => d.has("biggest_fan_1") || d.has("top_reacted_to_1"),
      intro: () => "You have fans. Real ones.",
      body: (d) => `${d.has("biggest_fan_1") ? `<div class="small-label">they react to you the most</div>${ranked(listOf(d, "biggest_fan", "reactions"), "reacts")}` : ""}
        ${d.has("top_reacted_to_1") ? `<div class="small-label">you hype up</div>${ranked(listOf(d, "top_reacted_to", "reactions"), "reacts")}` : ""}`,
    },
    {
      id: "twin", theme: "chrome", uses: ["server_twin", "server_twin_similarity_pct"], when: (d) => d.has("server_twin"),
      intro: () => "Somewhere on this server is someone… just like you.",
      body: (d) => `${big(d.s("server_twin"), "your server twin", { size: "lg" })}
        ${d.has("server_twin_similarity_pct") ? badge(`<b>${esc(d.s("server_twin_similarity_pct"))}% match</b> · same channels, same hours, same words`) : ""}`,
    },
    {
      id: "one-sided", theme: "midnight", uses: ["one_sided_with", "one_sided_you_sent", "one_sided_they_sent"], when: (d) => d.has("one_sided_with"),
      intro: () => "Not every friendship is equal… 💔",
      body: (d) => `${big(d.s("one_sided_with"), "your most one-sided friendship", { size: "lg" })}
        ${tiles([["times you reached out", fmt(d.n("one_sided_you_sent"))], ["times they did", fmt(d.n("one_sided_they_sent"))]])}
        ${line("Maybe send them a meme. Or don't. We're not your therapist.", "dim small")}`,
    },
    {
      id: "social", theme: "lime", uses: ["people_interacted_with", "social_rank", "mentions_sent", "mentions_received", "at_mentions_sent", "name_drops_sent", "replies_sent", "replies_received", "everyone_pings", "newcomers_welcomed"],
      when: (d) => d.has("people_interacted_with") || d.has("mentions_sent"),
      intro: () => "Your social life, in numbers…",
      body: (d) => `${d.has("people_interacted_with") ? big(d.n("people_interacted_with"), "different people you interacted with") : ""}
        ${tiles([["mentions sent", fmt(d.n("mentions_sent"))], ["mentions received", fmt(d.n("mentions_received"))],
                 ["@pings", fmt(d.n("at_mentions_sent"))], ["name drops", fmt(d.n("name_drops_sent"))],
                 ["replies sent", fmt(d.n("replies_sent"))], ["replies received", fmt(d.n("replies_received"))]])}
        ${d.n("everyone_pings") > 0 ? line(`…and you pinged <b>@everyone ${fmt(d.n("everyone_pings"))} times</b>. Bold.`, "small") : d.has("everyone_pings") ? line(`@everyone pings: <b>0</b>. A pillar of restraint.`, "small dim") : ""}
        ${d.n("newcomers_welcomed") > 0 ? line(`You welcomed <b>${fmt(d.n("newcomers_welcomed"))} newcomers</b> in their first week. 🫶`, "small") : d.has("newcomers_welcomed") ? line(`Newcomers welcomed: <b>0</b>. (There's always next year.)`, "small dim") : ""}
        ${d.has("social_rank") ? badge(`#${esc(d.s("social_rank"))} biggest social circle on the server`) : ""}`,
    },
    {
      id: "emojis", theme: "gold", uses: ["top_emoji_*", "top_text_emoji_*", "emojis_in_messages", "custom_emoji_pct"],
      when: (d) => d.has("top_emoji_1") || d.has("emojis_in_messages"),
      intro: () => "You were pretty expressive this year…",
      body: (d) => `${d.has("emojis_in_messages") ? big(d.n("emojis_in_messages"), "emojis used in your messages!") : ""}
        ${d.has("top_emoji_1") ? `<div class="small-label">overall favorites</div>${emojiRow(listOf(d, "top_emoji", "count"))}` : ""}
        ${d.has("top_text_emoji_1") ? `<div class="small-label">typed in your messages</div><div class="chips">${listOf(d, "top_text_emoji", "count").map((x) => `<span>${rich(x.name)} ×${esc(fmt(x.value))}</span>`).join("")}</div>` : ""}
        ${d.n("custom_emoji_pct") > 0 ? line(`${pct(d.n("custom_emoji_pct"))} of them were custom server emojis.`, "dim small") : d.has("custom_emoji_pct") ? line("0% custom server emojis. A purist.", "dim small") : ""}`,
    },
    {
      id: "reactions", theme: "candy", uses: ["favorite_react_*", "reactions_given", "reactions_given_rank", "reactions_received", "avg_reactions_per_message", "reactions_received_rank", "top_react_received_*", "reactions_given_per_received"],
      when: (d) => d.has("reactions_received") || d.has("favorite_react_1"),
      intro: () => "Reactions: the love language of Discord.",
      body: (d) => `${d.has("favorite_react_1") ? `<div class="small-label">your go-to reactions</div>${emojiRow(listOf(d, "favorite_react", "count"))}` : ""}
        ${tiles([["reactions given", d.has("reactions_given") ? fmt(d.n("reactions_given")) + (d.has("reactions_given_rank") ? ` · #${d.s("reactions_given_rank")}` : "") : ""],
                 ["reactions received", d.has("reactions_received") ? fmt(d.n("reactions_received")) + (d.has("reactions_received_rank") ? ` · #${d.s("reactions_received_rank")}` : "") : ""],
                 ["per message", d.s("avg_reactions_per_message")], ["given per received", d.s("reactions_given_per_received")]])}
        ${d.has("top_react_received_1") ? `<div class="small-label">people react to you with</div>${emojiRow(listOf(d, "top_react_received", "count"))}` : ""}`,
    },
    {
      id: "aura", theme: "aura", uses: ["emoji_aura", "emoji_aura_colors"], when: (d) => d.has("emoji_aura"),
      intro: () => "We read your emoji aura…",
      body: (d) => `<div class="aura-orb"></div>${big(d.s("emoji_aura"), "your emoji aura", { size: "md" })}
        ${d.has("emoji_aura_colors") ? `<div class="chips">${d.s("emoji_aura_colors").split(/[,\s]+/).filter(Boolean).map((c) => `<span><i class="sw" style="background:${/^#[0-9a-f]{3,8}$/i.test(c) ? c : "transparent"}"></i>${esc(c)}</span>`).join("")}</div>` : ""}`,
    },
    {
      id: "hall-of-fame", theme: "chrome", uses: ["most_reacted_message_*"], when: (d) => d.has("most_reacted_message_reactions"),
      intro: () => "One message broke the server…",
      body: (d) => `${quote(d.s("most_reacted_message_text") || "(the message itself is private 🤫)", `${d.s("most_reacted_message_date")} · ${d.s("most_reacted_message_channel")}`)}
        ${big(d.n("most_reacted_message_reactions"), "reactions")}
        ${link(d.s("most_reacted_message_link"), "open it in Discord")}`,
    },
    {
      id: "self-love", theme: "candy", uses: ["self_reactions", "self_replies"], when: (d) => d.n("self_reactions") > 0 || d.n("self_replies") > 0,
      intro: () => "Self-love is important…",
      body: (d) => `${tiles([["times you reacted to yourself", fmt(d.n("self_reactions"))], ["times you replied to yourself", fmt(d.n("self_replies"))]])}
        ${line("Your biggest fan is you. Respect.", "dim")}`,
    },
    {
      id: "catchphrase", theme: "violet", uses: ["catchphrase", "catchphrase_count", "most_used_phrase_*"], when: (d) => d.has("catchphrase") || d.has("most_used_phrase_1"),
      intro: () => "You have a catchphrase. You know you do.",
      body: (d) => `${d.has("catchphrase") ? big(`“${d.s("catchphrase")}”`, `said in ${fmt(d.n("catchphrase_count"))} messages`, { size: "md" }) : ""}
        ${d.has("most_used_phrase_1") ? `<div class="small-label">your most used phrases</div>${ranked(listOf(d, "most_used_phrase", "count"), "×")}` : ""}`,
    },
    {
      id: "signature", theme: "ocean", uses: ["signature_phrase_*", "signature_word_*"], when: (d) => d.has("signature_phrase_1") || d.has("signature_word_1"),
      intro: () => "Some things only <i>you</i> say…",
      body: (d) => `${d.has("signature_phrase_1") ? `<div class="small-label">signature phrases</div><ol class="ranked">${[1, 2, 3, 4, 5].filter((i) => d.has("signature_phrase_" + i)).map((i, k) =>
          `<li style="--i:${k}"><span class="pos">${k + 1}</span><span class="nm">“${rich(d.s("signature_phrase_" + i))}”</span><span class="val">${esc(fmt(d.n(`signature_phrase_${i}_count`)))}× · ${esc(d.s(`signature_phrase_${i}_vs_server`))}</span></li>`).join("")}</ol>` : ""}
        ${d.has("signature_word_1") ? `<div class="small-label">words that are basically yours</div><div class="chips">${listOf(d, "signature_word", "count").map((w) => `<span>${esc(w.name)} <small>×${esc(fmt(w.value))}</small></span>`).join("")}</div>` : ""}`,
    },
    {
      id: "words", theme: "mint", uses: ["top_word_*", "unique_words", "vocabulary_rank"], when: (d) => d.has("top_word_1") || d.has("unique_words"),
      intro: () => "Your vocabulary, examined…",
      body: (d) => `${d.has("unique_words") ? big(d.n("unique_words"), "different words used") : ""}
        ${d.has("vocabulary_rank") ? badge(`#${esc(d.s("vocabulary_rank"))} biggest vocabulary on the server`) : ""}
        ${d.has("top_word_1") ? `<div class="small-label">your top words</div>${ranked(listOf(d, "top_word", "count"), "×")}` : ""}`,
    },
    {
      id: "laughs", theme: "gold", uses: ["laughs", "favorite_laugh", "favorite_laugh_count", "laughs_received", "laughs_received_rank"], when: (d) => d.has("laughs") || d.has("laughs_received"),
      intro: (d) => d.s("favorite_laugh") === "💀" ? "You died laughing. Repeatedly." : "Something was always funny…",
      body: (d) => `${d.has("laughs") ? big(d.n("laughs"), "times you laughed") : ""}
        ${d.has("favorite_laugh") ? line(`Signature laugh: <b class="xl-inline">${rich(d.s("favorite_laugh"))}</b> (${fmt(d.n("favorite_laugh_count"))}×)`) : ""}
        ${d.n("laughs_received") > 0 ? badge(`You made people laugh <b>${fmt(d.n("laughs_received"))} times</b>${d.s("laughs_received_rank") === "1" ? " — the server's #1 class clown 🤡" : d.has("laughs_received_rank") ? ` · #${esc(d.s("laughs_received_rank"))} on the server` : ""}`) : ""}`,
    },
    {
      id: "era", theme: "sunset", uses: ["texting_era_year", "texting_era_label", "era_slang_top"], when: (d) => d.has("texting_era_year"),
      intro: () => "We checked your slang against the archives…",
      body: (d) => `<div class="small-label">${esc((d.s("texting_era_label") || "you text like it's").replace(d.s("texting_era_year"), "").trim())}</div>${big(d.s("texting_era_year"), "", { size: "xl" })}
        ${d.has("era_slang_top") ? line(`Evidence: <b>${esc(d.s("era_slang_top"))}</b>`) : ""}`,
    },
    {
      id: "tone", theme: "ember", uses: ["all_caps_messages", "all_caps_pct", "no_caps_pct", "questions_asked", "questions_pct", "exclamation_messages", "exclamation_pct", "positivity_pct", "positivity_label"],
      when: (d) => d.has("positivity_label") || d.has("all_caps_pct") || d.has("questions_asked"),
      intro: (d) => d.n("all_caps_pct") >= 10 ? "WHY ARE YOU YELLING" : d.n("no_caps_pct") >= 70 ? "capital letters? never heard of them" : "Let's talk about your tone…",
      body: (d) => `${d.has("positivity_label") ? big(d.s("positivity_label"), d.has("positivity_pct") ? `${pct(d.n("positivity_pct"))} of your feelings were positive` : "", { size: "md" }) : ""}
        ${tiles([["ALL CAPS", d.has("all_caps_pct") ? `${pct(d.n("all_caps_pct"))}${d.n("all_caps_messages") > 0 ? ` · ${fmt(d.n("all_caps_messages"))}` : ""}` : ""], ["no caps at all", pct(d.n("no_caps_pct"))],
                 ["questions asked", d.has("questions_asked") ? `${fmt(d.n("questions_asked"))}${d.n("questions_pct") > 0 ? ` · ${pct(d.n("questions_pct"))}` : ""}` : ""],
                 ["messages with !", d.has("exclamation_messages") ? `${fmt(d.n("exclamation_messages"))}${d.n("exclamation_pct") > 0 ? ` · ${pct(d.n("exclamation_pct"))}` : ""}` : ""]])}`,
    },
    {
      id: "manners", theme: "mint", uses: ["swears", "favorite_swear", "swears_per_100_messages", "thanks_said", "sorry_said", "please_said", "good_mornings", "good_nights"],
      when: (d) => ["swears", "thanks_said", "good_mornings"].some((k) => d.has(k)),
      intro: (d) => d.n("swears") > d.n("thanks_said") ? "The swear jar would like a word…" : "Manners check…",
      body: (d) => `${d.n("swears") > 0 ? big(d.n("swears"), `swears${d.has("favorite_swear") ? ` · favorite: “${esc(d.s("favorite_swear"))}”` : ""}`) : big(d.n("thanks_said") || 0, "thank-yous")}
        ${tiles([["thank-yous", fmt(d.n("thanks_said"))], ["sorrys", fmt(d.n("sorry_said"))], ["pleases", fmt(d.n("please_said"))],
                 ["swears / 100 msgs", d.s("swears_per_100_messages")], ["good mornings", fmt(d.n("good_mornings"))], ["good nights", fmt(d.n("good_nights"))]])}`,
    },
    {
      id: "essay", theme: "chrome", uses: ["longest_message_words", "longest_message_text", "longest_message_date", "one_word_messages_pct", "edited_messages", "edited_pct"],
      when: (d) => d.has("longest_message_words") || d.has("edited_messages"),
      intro: () => "Sometimes you wrote essays. Sometimes… one word.",
      body: (d) => `${d.has("longest_message_words") ? big(d.n("longest_message_words"), `words in your longest message${d.has("longest_message_date") ? ` (${esc(d.s("longest_message_date"))})` : ""}`) : ""}
        ${d.has("longest_message_text") ? quote(d.s("longest_message_text").slice(0, 220) + (d.s("longest_message_text").length > 220 ? "…" : "")) : ""}
        ${tiles([["one-word messages", pct(d.n("one_word_messages_pct"))], ["edited after sending", fmt(d.n("edited_messages"))], ["edit rate", pct(d.n("edited_pct"))]])}`,
    },
    {
      id: "media", theme: "candy", uses: ["images_sent", "videos_sent", "files_sent", "voice_notes_sent", "gifs_sent", "favorite_gif", "stickers_sent", "favorite_sticker", "most_reacted_image_url", "most_reacted_image_reactions"],
      when: (d) => ["images_sent", "gifs_sent", "stickers_sent"].some((k) => d.n(k) > 0),
      intro: (d) => d.n("gifs_sent") > d.n("images_sent") ? "Why use words when a GIF exists?" : "A picture is worth a thousand messages…",
      body: (d) => `${big((d.n("images_sent") || 0) + (d.n("gifs_sent") || 0) + (d.n("videos_sent") || 0), "images, GIFs & videos shared")}
        ${tiles([["images", fmt(d.n("images_sent"))], ["GIFs", fmt(d.n("gifs_sent"))], ["videos", fmt(d.n("videos_sent"))],
                 ["files", fmt(d.n("files_sent"))], ["voice notes", fmt(d.n("voice_notes_sent"))], ["stickers", fmt(d.n("stickers_sent"))]])}
        ${d.has("favorite_sticker") ? line(`Favorite sticker: <b>${esc(d.s("favorite_sticker"))}</b>`, "small") : ""}
        ${d.n("most_reacted_image_reactions") > 0 ? line(`Your most-loved image got <b>${fmt(d.n("most_reacted_image_reactions"))} reactions</b>. ${link(d.s("most_reacted_image_url"), "see it")}`, "small") : ""}
        ${d.has("favorite_gif") ? line(`Your signature GIF: ${link(d.s("favorite_gif"), "this one")}`, "small") : ""}`,
    },
    {
      id: "soundtrack", theme: "lime", uses: ["music_links_shared", "spotify_links", "youtube_links", "soundtrack_*", "links_shared", "top_site_*"],
      when: (d) => d.n("music_links_shared") > 0 || d.n("links_shared") > 0,
      intro: (d) => d.n("music_links_shared") > 0 ? "You were the server's DJ…" : "You brought the internet to the server…",
      body: (d) => `${d.n("music_links_shared") > 0 ? big(d.n("music_links_shared"), "songs shared") : big(d.n("links_shared"), "links shared")}
        ${tiles([["Spotify links", fmt(d.n("spotify_links"))], ["YouTube links", fmt(d.n("youtube_links"))], ["links total", fmt(d.n("links_shared"))]])}
        ${d.has("top_site_1") ? `<div class="small-label">your top sites</div>${ranked(listOf(d, "top_site", "links"), "links")}` : ""}
        ${d.has("soundtrack_1") ? `<div class="small-label">your shared soundtrack</div><ol class="tracks">${listOf(d, "soundtrack", "").map((t) => {
          const [title, url] = t.name.includes(" — ") ? t.name.split(" — ") : ["", t.name];
          return `<li>${safeUrl(url) ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(title || url)}</a>` : esc(t.name)}</li>`;
        }).join("")}</ol>` : ""}`,
    },
    {
      id: "extras", theme: "ocean", uses: ["polls_created", "messages_forwarded", "messages_pinned", "commands_used", "favorite_command", "favorite_bot"],
      when: (d) => ["polls_created", "messages_forwarded", "messages_pinned", "commands_used"].some((k) => d.n(k) > 0),
      intro: (d) => d.n("commands_used") > 50 ? "You and the bots? Besties." : "The little things…",
      body: (d) => `${d.n("commands_used") > 0 ? big(d.n("commands_used"), `bot commands run${d.has("favorite_command") ? ` · mostly <b>${esc(d.s("favorite_command"))}</b>` : ""}`) : ""}
        ${tiles([["favorite bot", d.s("favorite_bot")], ["polls created", fmt(d.n("polls_created"))], ["messages forwarded", fmt(d.n("messages_forwarded"))], ["messages pinned 📌", fmt(d.n("messages_pinned"))]])}`,
    },
    {
      id: "style", theme: "sunset", uses: ["triple_texts", "longest_monologue", "avg_messages_per_turn", "conversations_started", "conversation_starter_rank", "chats_killed", "dead_channels_revived", "necro_replies"],
      when: (d) => d.has("triple_texts") || d.has("conversations_started"),
      intro: (d) => d.n("triple_texts") > 20 ? "Why send one message when you can send five?" : "Your conversation style, analyzed…",
      body: (d) => `${tiles([["triple texts", fmt(d.n("triple_texts"))], ["longest monologue", d.has("longest_monologue") ? `${fmt(d.n("longest_monologue"))} msgs` : ""],
                 ["conversations started", fmt(d.n("conversations_started"))], ["chats killed 💀", fmt(d.n("chats_killed"))],
                 ["dead channels revived", fmt(d.n("dead_channels_revived"))], ["necro replies (30d+)", fmt(d.n("necro_replies"))]])}
        ${d.has("avg_messages_per_turn") ? line(`On average you send <b>${esc(d.s("avg_messages_per_turn"))}</b> messages before anyone else gets a word in.`, "small") : ""}
        ${d.s("conversation_starter_rank") === "1" ? badge("#1 conversation starter on the server") : d.has("conversation_starter_rank") ? badge(`#${esc(d.s("conversation_starter_rank"))} conversation starter on the server`) : ""}`,
    },
    {
      id: "speed", theme: "midnight", uses: ["median_reply_minutes", "reply_speed_rank", "questions_left_on_read", "left_on_read_pct", "ratios_given", "ratios_received"],
      when: (d) => d.has("median_reply_minutes") || d.has("ratios_given"),
      intro: () => "Speed, ghosts and ratios…",
      body: (d) => `${d.has("median_reply_minutes") ? big(d.n("median_reply_minutes"), "minute median reply time", { decimals: 1 }) : ""}
        ${d.s("reply_speed_rank") === "1" ? badge("Fastest replier on the server ⚡") : d.has("reply_speed_rank") ? badge(`#${esc(d.s("reply_speed_rank"))} fastest replier on the server`) : ""}
        ${tiles([["questions left on read 👻", fmt(d.n("questions_left_on_read"))], ["of your questions", pct(d.n("left_on_read_pct"))],
                 ["ratios given", fmt(d.n("ratios_given"))], ["times you got ratio'd", fmt(d.n("ratios_received"))]])}`,
    },
    {
      id: "voice", theme: "aurora", uses: ["voice_hours", "voice_rank", "voice_sessions", "longest_voice_session_hours", "top_voice_channel"], when: (d) => d.n("voice_hours") > 0,
      intro: (d) => d.n("voice_hours") > 200 ? "You basically lived in voice chat…" : "You hopped on the call…",
      body: (d) => `${big(d.n("voice_hours"), "hours in voice chat", { decimals: 1 })}
        ${d.s("voice_rank") === "1" ? badge("#1 on the server. Voice chat landlord. 🏠") : d.has("voice_rank") ? badge(`#${esc(d.s("voice_rank"))} on the server`) : ""}
        ${tiles([["calls joined", fmt(d.n("voice_sessions"))], ["longest call", d.has("longest_voice_session_hours") ? `${d.s("longest_voice_session_hours")} h` : ""], ["favorite channel", d.s("top_voice_channel")]])}`,
    },
    {
      id: "awards", theme: "gold", uses: ["server_awards", "server_awards_meaning", "server_awards_count", "podium_finishes"], when: (d) => d.has("server_awards") || d.has("podium_finishes"),
      intro: (d) => d.n("server_awards_count") > 0 ? "The results are in… 🏆" : "You made the podium…",
      body: (d) => `${d.n("server_awards_count") > 0 ? `${big(d.n("server_awards_count"), `server award${d.n("server_awards_count") === 1 ? "" : "s"} won`)}
        ${(() => {
          // "what it measures — counted in #general": show the measure per award, the channel once
          const raw = d.s("server_awards_meaning").split(";").map((m) => m.trim());
          const where = [...new Set(raw.map((m) => (m.split(" — counted in ")[1] || "").trim()).filter(Boolean))];
          const means = raw.map((m) => m.split(" — counted in ")[0]);
          const awards = d.s("server_awards").split(";").map((a) => a.trim()).filter(Boolean);
          const shown = awards.slice(0, 6);
          return `<div class="trophies ${awards.length > 4 ? "dense" : ""}">${shown.map((a, i) =>
            `<span style="--i:${i}">🏆 ${esc(a)}${means[i] ? `<small>${esc(means[i])}</small>` : ""}</span>`).join("")}`
            + (awards.length > shown.length ? `<span>+${awards.length - shown.length} more</span>` : "") + `</div>`
            + (where.length === 1 ? line(`most awards only count ${esc(where[0])}`, "dim small") : "");
        })()}` : ""}
        ${d.has("podium_finishes") ? (() => {
          const pods = d.s("podium_finishes").split(";").map((a) => a.trim()).filter(Boolean);
          const dense = pods.length > 3 || d.n("server_awards_count") > 3;
          const max = d.n("server_awards_count") > 3 ? 4 : 8;
          const shown = pods.slice(0, max);
          return `<div class="small-label">podium finishes</div><div class="chips ${dense ? "dense" : ""}">${shown.map((a) => `<span>${esc(a)}</span>`).join("")}`
            + (pods.length > shown.length ? `<span>+${pods.length - shown.length} more</span>` : "") + `</div>`;
        })() : ""}`,
    },
    {
      // When an AI vibe was written, the vibe scene below is the "you are" moment instead.
      id: "persona", theme: "aurora", uses: ["persona", "persona_description", "persona_reason", "persona_runner_up"], when: (d) => d.has("persona") && !d.has("vibe"),
      intro: () => "After all that, we know exactly who you are.",
      body: (d) => `<div class="small-label">you are</div>${big(d.s("persona"), "", { size: "lg" })}
        ${line(esc(d.s("persona_description")))}${d.has("persona_reason") ? badge(esc(d.s("persona_reason"))) : ""}
        ${d.has("persona_runner_up") ? line(`(runner-up: ${esc(d.s("persona_runner_up"))})`, "dim small") : ""}`,
    },
    {
      id: "vibe", theme: "holo", when: (d) => d.has("vibe"),
      uses: ["vibe", "vibe_reason", "vibe_alternates", "persona", "persona_description", "persona_reason", "persona_runner_up"],
      intro: () => "After all that, we had an AI read your whole year. The verdict…",
      body: (d, m) => {
        const onPaper = [d.s("persona_description"), d.s("persona_reason"),
          d.has("persona_runner_up") ? `runner-up: ${d.s("persona_runner_up")}` : ""].filter(Boolean).join(" · ");
        return `<div class="small-label">your ${esc(m.period)} vibe</div>${big(`“${d.s("vibe")}”`, "", { size: "md" })}
        ${d.has("vibe_reason") ? line(esc(d.s("vibe_reason")), "small") : ""}
        ${d.has("vibe_alternates") ? line(`also considered: ${esc(d.s("vibe_alternates"))}`, "dim small") : ""}
        ${d.has("persona") ? badge(`by the numbers: ${esc(d.s("persona"))}`) + (onPaper ? line(esc(onPaper), "dim small") : "") : ""}`;
      },
    },
  ];

  // Columns that power the finale (also counted as "used").
  const FINALE_USES = ["highlight_*", "wrapped_summary"];

  window.WRAPPED_SCENES = { SCENES, FINALE_USES, helpers: { esc, rich, fmt, big, line, badge, tiles, ranked, listOf, quote, pct, emojiRow, pick } };
})();

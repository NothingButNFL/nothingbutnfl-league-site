// Discord announcements: posts league news to Discord channels through webhooks.
// Everything Discord-related (the webhook links, which types post automatically, what's already been sent) is kept
// only in this browser (localStorage "nbnfl-discord-v1"), never in the shared league data, so nobody else can read
// the webhook links and post into the league's Discord. It runs for the commissioner: the Admin page's Discord panel
// sets it up, and teams.js loads this file on every page once it's set up, so new items post automatically.
// Types (one webhook each; several types can share a webhook):
//   schedule      the new week's games, once the league week advances
//   news          Media posts (Recent News)
//   insider       Insider Wire reports (automatic ones from the Transaction Log, and written posts)
//   transactions  Transaction Log moves other than trades and waiver claims
//   trades        trades
//   waivers       players placed on waivers, and waiver claims
//   boxscores     a week's box scores, once the league week advances past it (playoff rounds once the next round's
//                 games are logged; the Super Bowl right away)
//   potw          AFC / NFC Offensive and Defensive Players of the Week, once the league week advances past it
//   records       NBNFL single-game records broken, league-wide and each franchise's own (NBNFL games)
//   tweets        NBNFL Twitter posts and replies (twitter.html)
const discordKey = "nbnfl-discord-v1";
// New injuries post to the injury report from this point on (older ones were never announced, so they stay unposted).
const discordPsOffersSince = "2026-12-22T02:50:00.000Z"; // practice squad offer results from before this aren't posted
const discordInjuryReportSince = "2026-12-16T02:30:00.000Z";
// Transactions that were posted folded behind another card with the same link (before discordUniqueUrls): sent again.
const discordRepostTx = ["3f22d13a-eeea-48eb-bfd0-0b648a73f41e", "30b03538-bce6-4718-891d-ae14b92ce602", "59fad59b-b016-476f-b2a6-aa828626aafc", "20b424e0-b5f8-4aa2-bd6b-6bea4bbc2252"];
// Franchise single-game records broken post from this point on (older ones stay unposted, so the channel isn't flooded).
const discordFranchiseRecordsSince = "2026-12-18T05:20:00.000Z";
// "Done" notices to a team (its upgrades or depth chart changes were made) start from this point on, so updates marked
// done before this was added don't all post at once.
const discordDoneNoticesSince = "2026-12-17T00:00:00.000Z";
const discordTypes = [
  ["schedule", "Weekly schedule", 0x1d4ed8],
  ["news", "Recent news", 0xd7ff3f],
  ["insider", "Insider Wire", 0xf59e0b],
  ["transactions", "Recent transactions", 0x64748b],
  ["trades", "Recent trades", 0x8b5cf6],
  ["waivers", "Waivers and claims", 0xef4444],
  ["boxscores", "Box scores", 0x10b981],
  ["potw", "Players of the Week", 0xeab308],
  ["records", "NBNFL and franchise records broken", 0xdc2626],
  ["tweets", "NBNFL Twitter", 0x1d9bf0],
  ["injuries", "Injury report", 0x22c55e]
];
const discordTypeLabel = (type) => discordTypes.find(([t]) => t === type)?.[1] || type;
const discordWebhookPattern = /^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/;

function discordConfig() {
  try {
    const c = JSON.parse(localStorage.getItem(discordKey) || "null");
    if (c && typeof c === "object") return { hooks: {}, auto: {}, sent: {}, ...c };
  } catch { /* fresh */ }
  return null;
}
function discordSaveConfig(c) {
  // Keep the sent lists bounded.
  for (const type of Object.keys(c.sent || {})) c.sent[type] = (c.sent[type] || []).slice(-800);
  localStorage.setItem(discordKey, JSON.stringify(c));
}
const discordSiteBase = () => location.href.replace(/[?#].*$/, "").replace(/[^/]*$/, "");
const discordClip = (text, n) => { const s = String(text ?? ""); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const discordNickname = (id) => String(teamName(id) || id).trim().split(/\s+/).pop();
const discordTeam = (id) => (id && id !== freeAgentTeamId ? teamName(id) : "Free agency");
// The team's logo (the same ESPN image the site uses), or "" for free agency / unknown.
const discordLogo = (id) => { const t = nflTeams.find((x) => x.id === id); return t ? `https://a.espncdn.com/i/teamlogos/nfl/500/${t.logo}.png` : ""; };
// Team name(s) and logo(s) for a move: the first team as the embed's author (name + logo), the second team's logo as
// the thumbnail (one team: its logo both places). Trades join the names with ↔.
function discordTeamsHeader(teamIds, joiner = " · ") {
  const ids = [...new Set((teamIds || []).filter((id) => id && id !== freeAgentTeamId && nflTeams.some((t) => t.id === id)))];
  if (!ids.length) return {};
  return { author: { name: discordClip(ids.map(teamName).join(joiner), 250), icon_url: discordLogo(ids[0]) }, thumbnail: { url: discordLogo(ids[1] || ids[0]) } };
}
// A reporter's picture: their photo if it's a web link, else the site's avatar for the built-in reporters (or a
// league one for the others). Discord can't show pictures stored inside the league data.
function discordReporterImage(reporter, base) {
  if (/^https?:\/\//.test(reporter?.photo || "")) return reporter.photo;
  return `${base}assets/reporters/${["insider", "sources"].includes(reporter?.id) ? reporter.id : "league"}.png`;
}

// Items in order, with the ones sharing a batch id merged into one (in the place of the batch's first one).
// A batch of one stays a normal item.
function discordBatched(list, batchOf, one, many) {
  const groups = new Map();
  for (const x of list) { const b = batchOf(x); if (b) { if (!groups.has(b)) groups.set(b, []); groups.get(b).push(x); } }
  const out = [];
  for (const x of list) {
    const b = batchOf(x);
    const group = b && groups.get(b);
    if (!group || group.length < 2) { out.push(one(x)); continue; }
    if (group[0] === x) out.push(many(group));
  }
  return out;
}

// A News post as a Discord embed: Power Rankings show the top 10 (with movement and each team's average), Mock Drafts
// the first 10 picks, Independent Media its link, others the write-up. Team logos are {{team:XX}} placeholders.
function discordNewsEmbed(data, m, base) {
  const page = `${base}media.html?post=${encodeURIComponent(m.id)}`;
  const web = (u) => typeof u === "string" && /^https?:\/\//.test(u);
  const kind = typeof mediaTypes !== "undefined" ? mediaTypes[m.type] || "News" : "News";
  const icon = { rankings: "📊", mock: "📝", independent: "🎙️", article: "📰", video: "🎬", podcast: "🎧", presser: "🎤", graphic: "🖼️", announcement: "📣" }[m.type] || "📰";
  const intro = String(m.body || "").replace(/\n{3,}/g, "\n\n").trim();
  const lines = [];
  let byline = m.author || "";
  let image;
  if (m.type === "rankings" && m.ballots?.length && typeof mediaRankings === "function") {
    const rows = mediaRankings(m);
    const prev = typeof previousMediaRankings === "function" ? previousMediaRankings(data.media, m) : null;
    const prevPlace = prev ? Object.fromEntries(mediaRankings(prev).map((r) => [r.team, r.place])) : null;
    if (intro) lines.push(discordClip(intro, 600), "");
    for (const r of rows.slice(0, 10)) {
      const d = prevPlace ? prevPlace[r.team] - r.place : 0;
      const move = !prevPlace ? "" : d > 0 ? ` ▲${d}` : d < 0 ? ` ▼${-d}` : " –";
      const rec = (() => { const t = teamRecord(data, r.team); return t.w + t.l + t.t ? ` (${t.w}-${t.l}${t.t ? `-${t.t}` : ""})` : ""; })();
      lines.push(`**${r.place}.** ${discordIcon(r.team)}${discordNick(r.team)}${rec}${move}${m.ballots.length > 1 ? ` · avg ${r.avg.toFixed(2).replace(/\.?0+$/, "")}` : ""}`);
    }
    lines.push("", `[All 32 teams${m.ballots.length > 1 ? ` · ${m.ballots.length} voters` : ""} ›](${page})`);
    if (m.ballots.length > 1) byline = m.ballots.map((b) => b.voter).join(", ");
  } else if (m.type === "mock" && m.picks?.length) {
    if (intro) lines.push(discordClip(intro, 600), "");
    for (const [i, p] of m.picks.slice(0, 10).entries()) {
      const who = p.player ? `**${p.player}**${[p.pos, p.school].filter(Boolean).length ? `, ${[p.pos, p.school].filter(Boolean).join(", ")}` : ""}` : p.pos ? `Best available ${p.pos}` : "Pick to come";
      lines.push(`**${i + 1}.** ${discordIcon(p.team)}${discordNick(p.team)}: ${who}`);
    }
    lines.push("", `[All ${m.picks.length} picks ›](${page})`);
    image = m.picks.find((p) => web(p.image))?.image;
  } else {
    if (intro) lines.push(discordClip(intro, 1500));
    if (web(m.url)) lines.push("", `[${m.type === "video" || m.type === "presser" ? "Watch" : m.type === "podcast" ? "Listen" : "Open"} ›](${m.url})`);
    if (m.type !== "independent" || !web(m.url)) lines.push("", `[Read on the site ›](${page})`);
  }
  return {
    author: { name: `${icon} ${kind}` },
    title: discordClip(m.title || "News", 250),
    description: discordClip(lines.join("\n").trim(), 3800),
    url: m.type === "independent" && web(m.url) ? m.url : page,
    ...(image ? { image: { url: image } } : {}),
    footer: { text: [byline ? `By ${byline}` : "", m.date].filter(Boolean).join(" · ").slice(0, 2000) }
  };
}

// Sneak peeks: Mock Drafts and Power Rankings post as a short teaser message (big type, team logos) that shows a little
// and sends people to the site for the rest. Stays under Discord's 2,000 characters.
const discordClipLine = (text, n) => discordClip(String(text || "").replace(/\s+/g, " ").trim(), n);
const discordPeekMeta = (parts) => `-# ${parts.filter(Boolean).join(" · ")}`;
// "a QB" / "an EDGE" (by how the letters are said).
const discordAn = (pos) => `${/^[AEFHILMNORSX]/i.test(String(pos || "")) ? "an" : "a"} ${pos}`;
const discordPeekDate = (date) => (date ? new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "");

// Mock Draft: the first pick revealed (player, position · school, the writer's note), a glimpse of picks 2–3, the
// position runs, and a link to the rest; the first pick's picture (if the writer added one) underneath.
function discordMockPost(data, m, base) {
  const page = `${base}media.html?post=${encodeURIComponent(m.id)}`;
  const web = (u) => typeof u === "string" && /^https?:\/\//.test(u);
  const picks = m.picks;
  const named = picks.filter((p) => p.player);
  const detail = (p) => [p.pos, p.school].filter(Boolean).join(" · ");
  const lines = [`# 📝 ${discordClip(m.title || "Mock Draft", 120)}`,
    discordPeekMeta([m.author ? `By **${m.author}**` : "", discordPeekDate(m.date), `${picks.length} pick${picks.length === 1 ? "" : "s"}`])];
  if (m.body) lines.push(`> ${discordClipLine(m.body, 220)}`);
  const first = picks[0];
  lines.push("### 🎙️ With the first pick…");
  lines.push(first.player
    ? `## ${discordIcon(first.team)}${discordNick(first.team)} select **${first.player}**${detail(first) ? `\n-# ${detail(first)}` : ""}`
    : `## ${discordIcon(first.team)}${discordNick(first.team)} are on the clock${first.pos ? ` · eyeing ${discordAn(first.pos)}` : ""}`);
  if (first.note) lines.push(`> *“${discordClipLine(first.note, 220)}”*`);
  const next = picks.slice(1, 3).map((p, i) => `**No. ${i + 2}** ${discordIcon(p.team)}${discordNick(p.team)} → ${p.player ? `${p.player}${p.pos ? ` (${p.pos})` : ""}` : p.pos ? discordAn(p.pos) : "?"}`);
  if (next.length) lines.push(`**Right behind them:**\n${next.join("\n")}`);
  // Position runs across the whole mock: "4 QB · 5 EDGE · 3 CB".
  const counts = {};
  for (const p of picks) if (p.pos) counts[p.pos.toUpperCase()] = (counts[p.pos.toUpperCase()] || 0) + 1;
  const runs = Object.entries(counts).sort((x, y) => y[1] - x[1]).slice(0, 4).filter(([, n]) => n > 1).map(([pos, n]) => `${n} ${pos}`);
  if (runs.length) lines.push(`**Position runs:** ${runs.join(" · ")}`);
  const left = picks.length - 1 - next.length;
  lines.push(`**[${left > 0 ? `See the other ${left} picks${named.some((p) => p.note) ? " and the reasoning" : ""}` : "Read the full mock draft"} →](${page})**`);
  const pic = picks.find((p) => web(p.image));
  const attach = pic ? [{ url: page, title: `${discordNick(pic.team)}: ${pic.player || "the pick"}`, ...(detail(pic) ? { description: detail(pic) } : {}), image: { url: pic.image } }] : [];
  return { content: discordFitContent(lines), attach };
}

// Power Rankings: No. 1 revealed with its blurb, the biggest riser and faller since the last edition, the rest of the
// top five in one line, and a link to all 32.
function discordRankingsPost(data, m, base) {
  const page = `${base}media.html?post=${encodeURIComponent(m.id)}`;
  const rows = mediaRankings(m);
  const prev = typeof previousMediaRankings === "function" ? previousMediaRankings(data.media, m) : null;
  const prevPlace = prev ? Object.fromEntries(mediaRankings(prev).map((r) => [r.team, r.place])) : null;
  const rec = (id) => { const t = teamRecord(data, id); return t.w + t.l + t.t ? ` (${t.w}-${t.l}${t.t ? `-${t.t}` : ""})` : ""; };
  const voters = m.ballots.length;
  const lines = [`# 📊 ${discordClip(m.title || "Power Rankings", 120)}`,
    discordPeekMeta([voters > 1 ? `${voters} voters` : m.author ? `By **${m.author}**` : "", discordPeekDate(m.date)])];
  if (m.body) lines.push(`> ${discordClipLine(m.body, 220)}`);
  const top = rows[0];
  const move = (r) => { if (!prevPlace) return ""; const d = prevPlace[r.team] - r.place; return d > 0 ? ` ▲${d}` : d < 0 ? ` ▼${-d}` : ""; };
  lines.push(`## 👑 No. 1: ${discordIcon(top.team)}${discordNick(top.team)}${rec(top.team)}${move(top)}`);
  if (voters > 1) lines.push(`-# ${top.votes.filter((v) => v.rank === 1).length} of ${voters} first-place votes`);
  if (m.blurbs?.[top.team]) lines.push(`> *${discordClipLine(m.blurbs[top.team], 240)}*`);
  if (prevPlace) {
    const moves = rows.map((r) => ({ r, d: prevPlace[r.team] - r.place }));
    const up = moves.reduce((best, x) => (x.d > (best?.d ?? 0) ? x : best), null);
    const down = moves.reduce((worst, x) => (x.d < (worst?.d ?? 0) ? x : worst), null);
    const out = [];
    if (up) out.push(`📈 **Biggest riser:** ${discordIcon(up.r.team)}${discordNick(up.r.team)} ▲${up.d} to No. ${up.r.place}`);
    if (down) out.push(`📉 **Biggest fall:** ${discordIcon(down.r.team)}${discordNick(down.r.team)} ▼${-down.d} to No. ${down.r.place}`);
    if (out.length) lines.push(out.join("\n"));
  }
  lines.push(`**Rounding out the top 5:** ${rows.slice(1, 5).map((r) => `${r.place}. ${discordIcon(r.team)}${discordNick(r.team)}`).join(" · ")}`);
  lines.push(`**[See where all 32 teams landed${voters > 1 ? " and how each voter ranked them" : ""} →](${page})**`);
  return { content: discordFitContent(lines), attach: [] };
}

// Joins a teaser's lines (blank line between) and trims from the end until it fits, keeping the headline and link.
function discordFitContent(lines) {
  const size = (parts) => parts.join("\n\n").replace(/\{\{team:[A-Z]+\}\}/g, "x".repeat(42)).length;
  const list = [...lines];
  while (size(list) > 1950 && list.length > 3) list.splice(list.length - 2, 1);
  return list.join("\n\n");
}

// ---------- What there is to announce ----------
// Each item: { key, embed }. Keys are unique within a type and never change, so nothing posts twice.
// The posts that go to the tweets channel: the members' own, plus the made-up fans' reactions and the Stat Desk's
// milestone watch (worked out from the box scores, fanTweets in fan-voices.js / statDeskTweets) posted after discordFanTweetsSince,
// so the ones from before this was turned on don't all post at once. A liked one is saved under the same id: one copy.
const discordFanTweetsSince = "2026-12-23T00:54:00.000Z";
function discordTweetList(data) {
  const saved = data.tweets || [];
  const ids = new Set(saved.map((t) => t.id));
  let made = [];
  try { if (typeof fanTweets === "function") made.push(...fanTweets(data)); } catch { /* no fans */ }
  try { if (typeof statDeskTweets === "function") made.push(...statDeskTweets(data)); } catch { /* no stat desk */ }
  const since = Date.parse(discordFanTweetsSince);
  // The beat writer, hot takes and player accounts (cast) only from when they were added (fan-voices.js fanCastSince).
  const castSince = Date.parse(typeof fanCastSince === "string" ? fanCastSince : discordFanTweetsSince);
  const fresh = (t) => !t.fan || Date.parse(t.date) >= (t.cast ? Math.max(since, castSince) : since);
  return [...saved.filter(fresh), ...made.filter((t) => !ids.has(t.id) && fresh(t))];
}
function discordItems(data, type) {
  const base = discordSiteBase();
  const season = playoffSeason(data);
  const txLink = `${base}transactions.html`;
  const txEmbed = (t) => ({
    ...discordTeamsHeader(t.teams, t.type === "trade" ? " ↔ " : " · "),
    title: discordClip(`${t.type ? t.type[0].toUpperCase() + t.type.slice(1) : "Move"}${t.player ? `: ${t.player}` : ""}`, 250),
    description: discordClip(String(t.details || "").replace(/\n{3,}/g, "\n\n"), 1800),
    footer: { text: [t.teams?.filter((x) => x !== freeAgentTeamId).map(discordTeam).join(" · "), t.date].filter(Boolean).join(" · ") },
    url: txLink
  });
  switch (type) {
    case "transactions":
      // kind: the transaction's type (signing, release, extension, restructure, other), for per-type channels.
      // Players cut from a practice squad aren't announced (the log says "Practice squad release, no waivers").
      // Moves made together (Waive / release several share a batch id) go out as one post.
      return discordBatched((data.transactions || []).filter((t) => t.type !== "trade" && t.type !== "waiver" &&
        !(t.type === "release" && /practice squad release/i.test(String(t.details || "")))), (t) => t.batch,
        (t) => ({ key: discordRepostTx.includes(t.id) ? `${t.id}-repost` : t.id, kind: t.type || "other", embed: txEmbed(t) }),
        (list) => ({ key: `batch-${list[0].batch}`, kind: list[0].type || "other", embed: {
          ...discordTeamsHeader(list[0].teams),
          title: discordClip(`${list[0].type === "release" ? "Releases" : "Moves"}: ${list.length} players`, 250),
          description: discordClip(list.map((t) => `• ${String(t.details || "").replace(/\s+/g, " ").trim()}`).join("\n"), 3800),
          footer: { text: [list[0].teams?.filter((x) => x !== freeAgentTeamId).map(discordTeam).join(" · "), list[0].date].filter(Boolean).join(" · ") },
          url: txLink } }));
    case "trades":
      return (data.transactions || []).filter((t) => t.type === "trade").map((t) => ({ key: t.id, embed: { ...txEmbed(t), title: t.tradeNumber ? `Trade ${t.tradeNumber}` : "Trade",
        // The log's details already start with "Trade 12:"; it's the title now.
        description: discordClip(String(t.details || "").replace(/^\s*\**Trade\s*#?\d+:?\**\s*/i, "").replace(/\n{3,}/g, "\n\n"), 1800) } }));
    case "waivers": {
      const clears = (w) => w.clearsAt ? new Date(w.clearsAt).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
      const placed = discordBatched(data.waivers || [], (w) => w.batch, (w) => ({ key: `placed-${w.id}`, embed: {
        ...discordTeamsHeader([w.fromTeam]),
        title: discordClip(`On waivers: ${w.playerName}${w.position ? ` (${w.position})` : ""}`, 250),
        description: `Waived by the ${discordTeam(w.fromTeam)}.${w.clearsAt ? ` Clears ${clears(w)}.` : ""}`,
        url: `${base}waiver-wire.html` } }),
        (list) => ({ key: `placed-batch-${list[0].batch}`, embed: {
          ...discordTeamsHeader([list[0].fromTeam]),
          title: discordClip(`On waivers: ${list.length} players`, 250),
          description: discordClip(`Waived by the ${discordTeam(list[0].fromTeam)}${list[0].clearsAt ? `. Clear ${clears(list[0])}` : ""}:\n${list.map((w) => `• ${w.playerName}${w.position ? ` (${w.position})` : ""}`).join("\n")}`, 3800),
          url: `${base}waiver-wire.html` } }));
      const claims = (data.transactions || []).filter((t) => t.type === "waiver").map((t) => ({ key: t.id, embed: { ...txEmbed(t), url: `${base}waiver-wire.html` } }));
      return [...placed, ...claims];
    }
    case "news":
      // kind: the post's type (rankings, mock, article, independent, …), for per-type channels. The bot keeps each
      // post's message up to date (new Power Rankings ballots, edits).
      return (data.media || []).map((m) => {
        const item = { key: m.id, kind: m.type, embed: discordNewsEmbed(data, m, base) };
        // Mock drafts and Power Rankings post as a sneak-peek message (bigger type, team logos) with a link to the rest.
        if (m.type === "mock" && m.picks?.length) Object.assign(item, discordMockPost(data, m, base));
        if (m.type === "rankings" && m.ballots?.length && typeof mediaRankings === "function") Object.assign(item, discordRankingsPost(data, m, base));
        return item;
      });
    case "injuries": {
      // The injury report: new injuries (the injury log's "injured" entries, from when this was added on) and players
      // back from injury ("healthy" entries) this season. Each one tags the team ({{mention:XX}} becomes its Discord
      // role, @Titans) above the card.
      const weeksText = (n) => `${n} ${n === 1 ? "week" : "weeks"}`;
      return (data.injuryLog || []).filter((e) => e.season === currentLeagueYear() &&
        (e.type === "healthy" || (e.type === "injured" && String(e.at || "") >= discordInjuryReportSince))).map((e) => {
        const who = `${e.position ? `${e.position} ` : ""}${e.player}`;
        const embed = e.type === "healthy" ? {
          ...discordTeamsHeader([e.teamId]),
          title: discordClip(`✅ Back from injury: ${who}`, 250),
          description: `The ${discordTeam(e.teamId)} get ${e.player} back${e.injury ? ` from his ${e.injury.toLowerCase()}` : ""}. He's off the injury report and cleared to play${e.week <= regularSeasonWeeks ? ` in Week ${e.week}` : ""}.`,
          url: `${base}injuries.html`,
          footer: { text: [discordTeam(e.teamId), String(e.at || "").slice(0, 10)].filter(Boolean).join(" · ") } } : {
          ...discordTeamsHeader([e.teamId]),
          title: discordClip(`🚑 Injury: ${who}`, 250),
          description: discordClip(`${e.player} of the ${discordTeam(e.teamId)} is out${Number.isInteger(e.weeks) ? ` ${Number.isInteger(e.weeksMax) && e.weeksMax > e.weeks ? injuryWeeksText(e.weeks, e.weeksMax) : weeksText(e.weeks)}` : ""}${e.injury ? ` with ${/^[aeiou]/i.test(e.injury) ? "an" : "a"} ${e.injury.toLowerCase()}` : ""}${e.ir ? " and goes on Injured Reserve" : ""}.${e.week <= regularSeasonWeeks ? ` (Week ${e.week})` : ""}`, 1000),
          url: `${base}injuries.html`,
          footer: { text: [discordTeam(e.teamId), String(e.at || "").slice(0, 10)].filter(Boolean).join(" · ") } };
        return { key: e.id, kind: e.type, content: `{{mention:${e.teamId}}}`, attach: [embed], embed };
      });
    }
    case "tweets":
      return discordTweetList(data).map((t, i, all) => {
        const parent = t.replyTo ? ((data.tweets || []).find((x) => x.id === t.replyTo) || all.find((x) => x.id === t.replyTo)) : null;
        // A made-up account posts under its own @handle and picture (never who runs it).
        const acctOf = (x) => (x?.account ? (data.tweetAccounts || []).find((a) => a.id === x.account) : null);
        const handleOf = (x) => acctOf(x)?.handle || x.handle || (typeof tweetHandle === "function" ? tweetHandle(x.author) : String(x.author).replace(/\W/g, ""));
        const acct = acctOf(t);
        const handle = handleOf(t);
        return { key: t.id, embed: {
          author: { name: discordClip(`${t.author} @${handle}${t.teamId ? ` · ${t.teamId}` : ""}`, 250),
            // The account's own profile picture first (as on the site), else the team's logo.
            ...(acct?.avatar ? { icon_url: acct.avatar }
              : t.teamId ? { icon_url: `https://a.espncdn.com/i/teamlogos/nfl/500/${nflTeams.find((x) => x.id === t.teamId)?.logo || t.teamId.toLowerCase()}.png` } : {}) },
          description: discordClip(`${parent ? `↪ Replying to @${handleOf(parent)}\n` : ""}${t.text || ""}${t.note ? `\n\n📝 **Readers added context:** ${t.note}` : ""}`, 1800),
          // A picture link goes in as the card's image. A GIF site's page (Klipy, Tenor) or a clip isn't a picture Discord
          // can show in a card: nbnflMedia asks the bot to look up the page's GIF (webhooks post the link for Discord to preview).
          ...discordTweetMedia(t.image),
          url: `${base}twitter.html#tw-${encodeURIComponent(t.id)}`,
          footer: { text: "NBNFL Twitter" }, timestamp: t.date } };
      });
    case "insider": {
      // Automatic reports of Transaction Log moves stay on the site's Insider Wire but aren't sent to Discord for now
      // (each move already posts in the transactions channels); set to true to send them again.
      const discordAutoInsider = false;
      const posts = typeof insiderPosts === "function" ? insiderPosts(data, 200).filter((p) => discordAutoInsider || p.custom)
        : (data.insiderPosts || []).map((p) => ({ id: p.id, text: p.text, date: p.date, reporter: (data.insiderReporters || []).find((r) => r.id === p.reporterId) || { name: "League reporter", handle: "@NBNFL" } }));
      return posts.map((p) => ({ key: p.id, embed: {
        author: { name: discordClip(`${p.reporter?.name || "Insider"} ${p.reporter?.handle || ""}`.trim(), 250), icon_url: discordReporterImage(p.reporter, base) },
        description: discordClip(p.text, 1800), url: `${base}media.html?view=insider-wire`, footer: { text: p.date || "" } } }));
    }
    case "boxscores":
    case "boxscores-live":
      // One field per game ("FINAL", both teams with the winner in bold, the player of the game and his line, a link);
      // discordMessages() puts a week's games together in one "Week 14 finals" card, three across.
      // "boxscores" (webhooks): a week's games once the week is over. "boxscores-live" (the bot): every game of this
      // season as soon as it's logged; the bot keeps one card per week and edits it as games come in.
      return allCountedGames(data).concat((data.games || []).filter(isPreseasonGame)).filter((g) => g.teams?.length === 2 &&
        (type === "boxscores-live" ? boxSeason(data, g).season === season : discordWeekIsOver(data, g))).map((g) => {
        const [a, h] = g.teams;
        const week = `${isPreseasonGame(g) ? "Preseason " : ""}${typeof gameWeekLabel === "function" ? gameWeekLabel(g) : `Week ${g.week}`}`.replace(/^Preseason Preseason/, "Preseason");
        const side = (t, other) => { const line = `${discordNick(t.team)} ${t.score}`; return `${discordIcon(t.team)}${t.score > other.score ? `**${line}**` : line}`; };
        const star = discordPlayerOfGame(g);
        const url = `${base}boxscore.html?id=${encodeURIComponent(g.id)}`;
        const value = [side(a, h), side(h, a), star ? `⭐ ${star.name}` : "", star?.line ? `\`${star.line}\`` : "", `[Box score ›](${url})`].filter(Boolean).join("\n");
        return { key: g.id, group: `${week} finals`, field: { name: "FINAL", value: discordClip(value, 1000), inline: true },
          embed: { title: discordClip(`${week} final: ${a.team} ${a.score}, ${h.team} ${h.score}`, 250), description: value, url, footer: { text: g.date || "" } } };
      });
    case "schedule": {
      const week = leagueCurrentWeek(data).week;
      const games = (data.schedule || []).filter((g) => !isPreseasonScheduled(g) && g.season === season && g.week === week)
        .sort((x, y) => String(x.date || "").localeCompare(String(y.date || "")) || String(x.time || "").localeCompare(String(y.time || "")) || teamName(x.away).localeCompare(teamName(y.away)));
      if (!games.length || week > regularSeasonWeeks + 4) return [];
      // Only once the week before is finished: every game it has on the schedule has its box score logged. (The league
      // week moves on as soon as one game of a new week is logged, which would otherwise post the next week too early.)
      if (!discordWeekComplete(data, season, week - 1)) return [];
      // Posted as message text, not an embed, so it can use headings (bigger type): one line per game with logos.
      const record = (id) => { const r = teamRecord(data, id); return `${r.w}-${r.l}${r.t ? `-${r.t}` : ""}`; };
      const title = `${season} ${typeof scheduleWeekName === "function" ? scheduleWeekName(week) : `Week ${week}`} Schedule`;
      // Away team first, home second, each tagged: {{mention:DET}} becomes the team's Discord role (@Lions) when the bot
      // finds one, else the plain name with an @.
      const lines = games.map((g) => `### {{mention:${g.away}}} (${record(g.away)}) vs {{mention:${g.home}}} (${record(g.home)})`);
      return [{ key: `${season}-w${week}`, content: [`## 🏈 ${title}`, ...lines, `-# [Full schedule ›](${base}schedule.html)`].join("\n"),
        embed: { title: `🏈 ${title}`, description: discordClip(lines.map((l) => l.replace(/^### /, "")).join("\n\n"), 4000), url: `${base}schedule.html` } }];
    }
    case "potw":
      // Each winner's team is tagged above the card ({{mention:XX}} becomes its Discord role, @Lions), with its logo in the card.
      return discordPlayersOfWeek(data, season).map(({ week, picks }) => {
        const embed = {
          title: `${season} Week ${week} Players of the Week`,
          description: picks.map((p) => `**${p.label}:** ${discordIcon(p.team)}${p.player} (${p.team}) · ${p.line}`).join("\n"),
          url: `${base}stats.html` };
        return { key: `${season}-w${week}`, embed, attach: [embed],
          content: [`🏆 **${season} Week ${week} Players of the Week**`, ...picks.map((p) => `${p.label}: **${p.player}** {{mention:${p.team}}}`)].join("\n") };
      });
    case "records":
      return discordRecordsBroken(data).map((r) => (r.franchise ? { key: r.key, embed: {
        ...discordTeamsHeader([r.franchise]),
        title: discordClip(`🏈 ${discordTeam(r.franchise)} franchise record: ${r.label}`, 250),
        description: discordClip(`**${r.player}** put up **${r.value}** ${r.label.toLowerCase()} in ${r.when}, breaking the ${discordTeam(r.franchise)}' single-game record of ${r.prevValue} by ${r.prevPlayer} (${r.prevWhen}).`, 1500),
        url: `${base}record-book.html?team=${r.franchise}` } } : { key: r.key, embed: {
        title: discordClip(`🏆 NBNFL record: ${r.label}`, 250),
        description: discordClip(`**${r.player}** (${r.team}) put up **${r.value}** ${r.label.toLowerCase()} in ${r.when}, breaking the single-game record of ${r.prevValue} by ${r.prevPlayer} (${r.prevTeam}, ${r.prevWhen}).`, 1500),
        url: `${base}record-book.html` } }));
    default:
      return [];
  }
}

// True when every game of a week on the schedule has its box score logged (or the week has no scheduled games).
function discordWeekComplete(data, season, week) {
  if (week < 1) return true;
  const scheduled = (data.schedule || []).filter((g) => !isPreseasonScheduled(g) && g.season === season && g.week === week);
  if (!scheduled.length) return true;
  const logged = new Set(allCountedGames(data).filter((g) => Number(g.week) === week && boxSeason(data, g).season === season)
    .map((g) => (g.teams || []).map((t) => t.team).sort().join("|")));
  return scheduled.every((g) => logged.has([g.away, g.home].sort().join("|")));
}

// Whether a box score's week is over, so it can be announced: an earlier season; a regular-season week the league has
// moved past (the current week is later); a preseason or playoff week once a later week of that kind has a game
// logged (or the regular season has started, for the preseason); the Super Bowl as soon as it's logged.
function discordWeekIsOver(data, g) {
  const season = playoffSeason(data);
  const gSeason = boxSeason(data, g).season;
  if (gSeason !== season) return gSeason < season;
  const week = Number(g.week) || 0;
  const sameSeason = (x) => boxSeason(data, x).season === season;
  if (isPreseasonGame(g)) {
    return ["regular", "postseason"].includes(leaguePhase(data).id) || allCountedGames(data).some(sameSeason) ||
      (data.games || []).some((x) => isPreseasonGame(x) && sameSeason(x) && (Number(x.week) || 0) > week);
  }
  if (week >= 22) return true;
  if (week > regularSeasonWeeks) return allCountedGames(data).some((x) => sameSeason(x) && Number(x.week) > week);
  return leagueCurrentWeek(data).week > week;
}

// AFC / NFC Offensive and Defensive Players of the Week for each completed regular-season week of `season`.
// A week is announced once the league week has advanced past it.
// Offense: fantasy-style points (25 passing yds = 1, passing TD 4, INT −2, 10 rushing/receiving yds = 1, rushing or
// receiving TD 6, catch 0.5). Defense: tackle 1, TFL 1, sack 4, INT 5, forced or recovered fumble 3, pass defended 1.5, TD 6.
// Team logos: "{{team:KC}}" in a post's text stands for that team's logo. The Discord bot swaps it for the logo emoji
// it keeps; webhooks can't show those, so discordFillIcons drops it there.
const discordIcon = (id) => (id && nflTeams.some((t) => t.id === id) ? `{{team:${id}}}` : "");
const discordNick = (id) => { const name = teamName(id); return name.split(" ").pop() || name; };
// icons["@roles"] = { DET: "123…" }: team role ids for {{mention:DET}} (the bot finds them in the server).
function discordFillIcons(value, icons = {}) {
  if (typeof value === "string") return value.replace(/\{\{team:([A-Z]{2,3})\}\}/g, (m, id) => (icons[id] ? `${icons[id]} ` : ""))
    .replace(/\{\{mention:([A-Z]{2,3})\}\}/g, (m, id) => (icons["@roles"]?.[id] ? `<@&${icons["@roles"][id]}>` : `@${discordNick(id)}`));
  if (Array.isArray(value)) return value.map((v) => discordFillIcons(v, icons));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, discordFillIcons(v, icons)]));
  return value;
}
// A game's best player, by the same points as the Top Players (Players of the Week): offense or defense, whichever is
// higher, with the winners' bonus. { name: "J. Price", line: "237 RUSH YDS | 28 CAR | 1 TD" } or null.
// The player of the game comes from the team that won (either team after a tie).
function discordPlayerOfGame(g) {
  let best = null;
  try {
    const [a, b] = g.teams || [];
    const winner = a && b && Number(a.score) !== Number(b.score) ? (Number(a.score) > Number(b.score) ? a.team : b.team) : null;
    for (const p of potwGamePerformers(g)) {
      if (winner && p.team !== winner) continue;
      const off = potwOffScore(p.values), def = potwDefScore(p.values);
      if (off <= 0 && def <= 0) continue;
      const side = off >= def ? "offense" : "defense";
      const points = (side === "offense" ? off : def) * (p.won ? 1 + potwWinBonus : 1);
      if (!best || points > best.points) best = { ...p, side, points };
    }
  } catch { return null; }
  if (!best) return null;
  const parts = String(best.name).replace(/\./g, ". ").replace(/\s+/g, " ").trim().split(" ");
  const name = parts.length > 1 && parts[0].replace(".", "").length > 1 ? `${parts[0][0]}. ${parts.slice(1).join(" ")}` : parts.join(" ");
  // A short line, as on a scoreboard: his main stat (passing, rushing or receiving yards; tackles on defense) and the
  // next two that matter.
  const v = best.values || {};
  const n = (x) => (typeof potwNum === "function" ? potwNum(x) : Number(x) || 0);
  const fmt = (x) => (Number.isInteger(x) ? x.toLocaleString("en-US") : x.toFixed(1));
  const parts2 = [];
  const add = (x, label, always = false) => { if (always || n(x)) parts2.push(`${fmt(n(x))} ${label}`); };
  if (best.side === "defense") {
    add(v.tackles, "TKL", true); add(v.sacks, n(v.sacks) === 1 ? "SACK" : "SACKS"); add(v.defInt, "INT"); add(v.ff, "FF"); add(v.defTd, "TD"); add(v.tfl, "TFL"); add(v.pd, "PD");
  } else {
    const main = [["pass", n(v.passYds)], ["rush", n(v.rushYds)], ["rec", n(v.recYds)]].sort((x, y) => y[1] - x[1])[0][0];
    if (main === "pass") { add(v.passYds, "PASS YDS", true); add(v.passTd, "TD"); if (n(v.att)) parts2.push(`${n(v.cmp)}/${n(v.att)}`); add(v.int, "INT"); }
    else if (main === "rush") { add(v.rushYds, "RUSH YDS", true); add(v.rushAtt, "CAR"); add(v.rushTd, "TD"); add(v.recYds, "REC YDS"); }
    else { add(v.recYds, "REC YDS", true); add(v.rec, "REC"); add(v.recTd, "TD"); add(v.rushYds, "RUSH YDS"); }
  }
  return { name, line: parts2.slice(0, 3).join(" | ") };
}
// Player upgrades for the Discord bot: one message per week that grows as teams lock in their picks (Front Office ›
// Ratings › Lock in), team by team in the order they locked, each pick with his change and new overall, plus that
// week's automatic updates (a change of 3 or more, up or down), crossed out once marked done. Automatic updates don't wait for a lock: a team that
// hasn't locked in yet shows them on their own (after the teams that have). { key, week, content } per week of this season.
const upWeekLabel = (w) => { try { return ratingWeekLabel(w); } catch { return `Week ${w}`; } };
function discordUpgradeItems(data) {
  const season = seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0];
  const locks = (data.upgradeLocks || []).filter((u) => u && u.season === season).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  let autos = [];
  try { autos = typeof autoUpgradeEntries === "function" ? autoUpgradeEntries(data, season) : []; } catch { autos = []; }
  const weeks = [...new Set([...locks.map((u) => u.week), ...autos.map((a) => a.week)])].sort((a, b) => a - b);
  const signed = (n) => (n >= 0 ? `+${n}` : String(n));
  // Marked done on Admin › Player Upgrades (made in the game): crossed out, and the bot edits the message to match.
  const struck = (line, done) => (done ? `- ~~${line.slice(2)}~~` : line);
  const autoLine = (p, done) => struck(`- ${p.position ? `${p.position} ` : ""}${p.name} ${signed(p.change)}${p.to !== null ? ` (${p.to})` : ""} (Auto)`, done);
  return weeks.map((week) => {
    const blocks = [];
    const weekAutos = autos.filter((a) => a.week === week);
    const locked = new Set();
    for (const u of locks.filter((x) => x.week === week)) {
      locked.add(u.teamId);
      const picked = new Set(u.players.map((p) => p.id));
      const lines = u.players.map((p) => {
        const change = p.from !== null && p.to !== null ? p.to - p.from : null;
        let free = false;
        try { free = typeof ratingFreePick === "function" && ratingFreePick(data, season, u.teamId, p.id, week); } catch { /* no ratings */ }
        return struck(`- ${p.position ? `${p.position} ` : ""}${p.name}${change !== null ? ` ${signed(change)}` : ""}${p.to !== null ? ` (${p.to})` : ""}${free ? " (New signing)" : ""}`, u.done);
      });
      const teamAutos = weekAutos.find((a) => a.teamId === u.teamId);
      for (const p of teamAutos?.players || []) if (!picked.has(p.id)) lines.push(autoLine(p, teamAutos.done));
      if (lines.length) blocks.push(`**${discordIcon(u.teamId)}${teamName(u.teamId)}:**\n${lines.join("\n")}`);
    }
    // Teams that haven't locked in yet: their automatic updates now.
    for (const a of weekAutos.filter((x) => !locked.has(x.teamId)).sort((x, y) => teamName(x.teamId).localeCompare(teamName(y.teamId)))) {
      blocks.push(`**${discordIcon(a.teamId)}${teamName(a.teamId)}:**\n${a.players.map((p) => autoLine(p, a.done)).join("\n")}`);
    }
    if (!blocks.length) return null;
    return { key: `upgrades-${season}-w${week}`, week, content: [`## ⬆️ ${season} ${ratingWeekLabel(week)} Player Upgrades`, ...blocks].join("\n\n") };
  }).filter(Boolean);
}

// The injury report for the Discord bot, one message per team per week: a team's injuries and returns that week share
// one message that tags the team once and grows (the bot edits it) as more come in, so a team isn't tagged over and
// over. { key, teamId, week, entries: [log id], content: "{{mention:XX}}", embed } per team-week this season.
function discordInjuryGroups(data) {
  const season = currentLeagueYear();
  const base = discordSiteBase();
  const weeksText = (n) => `${n} ${n === 1 ? "week" : "weeks"}`;
  const log = (data.injuryLog || []).filter((e) => e.season === season && e.teamId &&
    (e.type === "healthy" || (e.type === "injured" && String(e.at || "") >= discordInjuryReportSince)));
  const groups = new Map();
  for (const e of log) {
    const week = Number.isInteger(e.week) ? e.week : 0;
    const key = `inj-${season}-w${week}-${e.teamId}`;
    if (!groups.has(key)) groups.set(key, { key, teamId: e.teamId, week, list: [] });
    groups.get(key).list.push(e);
  }
  return [...groups.values()].map((g) => {
    g.list.sort((a, b) => String(a.at || "").localeCompare(String(b.at || "")));
    const lines = g.list.map((e) => {
      const who = `**${e.position ? `${e.position} ` : ""}${e.player}**`;
      if (e.type === "healthy") return `✅ ${who} is back${e.injury ? ` from his ${e.injury.toLowerCase()}` : ""} and cleared to play.`;
      const out = Number.isInteger(e.weeks) ? ` ${Number.isInteger(e.weeksMax) && e.weeksMax > e.weeks ? injuryWeeksText(e.weeks, e.weeksMax) : weeksText(e.weeks)}` : "";
      return `🚑 ${who} is out${out}${e.injury ? ` with ${/^[aeiou]/i.test(e.injury) ? "an" : "a"} ${e.injury.toLowerCase()}` : ""}${e.ir ? " (Injured Reserve)" : ""}.`;
    });
    const hurt = g.list.filter((e) => e.type !== "healthy").length, back = g.list.length - hurt;
    const embed = {
      ...discordTeamsHeader([g.teamId]),
      title: discordClip(`${hurt ? "🚑" : "✅"} ${discordTeam(g.teamId)} injury report${g.week >= 1 && g.week <= regularSeasonWeeks ? ` · Week ${g.week}` : ""}`, 250),
      description: discordClip(lines.join("\n"), 4000),
      url: `${base}injuries.html`,
      footer: { text: [hurt ? `${hurt} injur${hurt === 1 ? "y" : "ies"}` : "", back ? `${back} back` : ""].filter(Boolean).join(" · ") } };
    return { key: g.key, teamId: g.teamId, week: g.week, entries: g.list.map((e) => e.id), content: `{{mention:${g.teamId}}}`, embed };
  });
}

// A tweet's image/GIF for its Discord card (see tweetMedia in league-core.js).
function discordTweetMedia(link) {
  if (!link) return {};
  const media = typeof tweetMedia === "function" ? tweetMedia(link) : { img: link };
  if (media?.img && !media.page) return { image: { url: media.img } };
  if (media?.img) return { image: { url: media.img }, nbnflMedia: link }; // e.g. Giphy: worked out, but the bot double-checks
  return media ? { nbnflMedia: link } : {};
}
// Turns pending items into Discord messages [{ content?, embeds, keys }]: a week's box scores share one card (up to
// 12 games, three across), the schedule is text with headings, everything else is up to 10 embeds per message.
function discordMessages(type, items, icons = {}, color) {
  const out = [];
  const fill = (v) => discordFillIcons(v, icons);
  const withColor = (e) => (color !== undefined && e.color === undefined ? { color, ...e } : e);
  if (type === "boxscores") {
    const groups = [];
    for (const item of items) {
      if (!item.field) { groups.push({ single: item }); continue; }
      // A card holds up to 12 games, and stays under Discord's 6,000 characters per card.
      const size = JSON.stringify(fill(item.field)).length;
      let g = groups.find((x) => x.group === item.group && x.items.length < 12 && x.size + size < 5400);
      if (!g) { g = { group: item.group, items: [], size: 200 }; groups.push(g); }
      g.items.push(item);
      g.size += size;
    }
    for (const g of groups) {
      if (g.single) { out.push({ embeds: [withColor(fill(g.single.embed))], keys: [g.single.key] }); continue; }
      const fields = g.items.map((i) => fill(i.field));
      // Three per row: pad the last row so the games keep their columns.
      while (fields.length % 3) fields.push({ name: "\u200b", value: "\u200b", inline: true });
      const part = groups.filter((x) => x.group === g.group);
      const title = g.group.replace(/^./, (c) => c.toUpperCase()) + (part.length > 1 ? ` (${part.indexOf(g) + 1} of ${part.length})` : "");
      out.push({ embeds: [withColor({ title, fields,
        footer: { text: `${g.items.length} game${g.items.length === 1 ? "" : "s"}` } })], keys: g.items.map((i) => i.key) });
    }
    return out;
  }
  const plain = [];
  for (const item of items) {
    if (item.content) {
      // Discord allows 2000 characters per message: split at line breaks when a schedule runs long.
      const text = fill(item.content);
      const chunks = [];
      for (const line of text.split("\n")) {
        if (chunks.length && (chunks[chunks.length - 1] + "\n" + line).length <= 1950) chunks[chunks.length - 1] += `\n${line}`;
        else chunks.push(line);
      }
      // Embeds that go with the text (e.g. a mock draft's pick pictures) ride on its last part.
      const attach = discordUniqueUrls((item.attach || []).map((e) => withColor(fill(e))));
      chunks.forEach((c, i) => out.push({ content: c, embeds: i === chunks.length - 1 ? attach : [], keys: i === chunks.length - 1 ? [item.key] : [] }));
    } else plain.push(item);
  }
  for (let i = 0; i < plain.length; i += 10) {
    const batch = plain.slice(i, i + 10);
    out.push({ embeds: discordUniqueUrls(batch.map((b) => withColor(fill(b.embed)))), keys: batch.map((b) => b.key) });
  }
  return out;
}
// Discord folds cards in one message that link to the same address into one (showing only the first card's text),
// so each card after the first with an address already used gets its own (#2, #3…, which opens the same page).
function discordUniqueUrls(embeds) {
  const seen = new Map();
  return embeds.map((e) => {
    if (!e?.url) return e;
    const n = (seen.get(e.url) || 0) + 1;
    seen.set(e.url, n);
    return n === 1 ? e : { ...e, url: `${e.url}${e.url.includes("#") ? "-" : "#"}${n}` };
  });
}

function discordPlayersOfWeek(data, season) {
  // The Overview's Top Players (league-core.js weeklyAwardWinners: same points, win bonus and commissioner picks),
  // once the league week has moved past them.
  const current = leagueCurrentWeek(data).week;
  const byWeek = new Map();
  for (const a of weeklyAwardWinners(data)) {
    if (a.season !== season || a.week > regularSeasonWeeks || a.week >= current) continue;
    if (!byWeek.has(a.week)) byWeek.set(a.week, []);
    byWeek.get(a.week).push({ label: `${a.conf} ${a.side === "offense" ? "Offensive" : "Defensive"}`, player: a.name, team: a.team, line: a.line });
  }
  const order = ["AFC Offensive", "NFC Offensive", "AFC Defensive", "NFC Defensive"];
  return [...byWeek.entries()].sort((x, y) => x[0] - y[0])
    .map(([week, picks]) => ({ week, picks: picks.sort((x, y) => order.indexOf(x.label) - order.indexOf(y.label)) }));
}

// Single-game NBNFL records (the Record Book's Game Highs) broken by a box score: each game is compared with every
// game logged before it. Only counted once the league has 16+ games on file, so its first games don't all set records.
function discordRecordsBroken(data) {
  const stats = [["passing", "yds", "Passing Yards"], ["passing", "td", "Passing TDs"], ["rushing", "yds", "Rushing Yards"], ["rushing", "td", "Rushing TDs"],
    ["receiving", "yds", "Receiving Yards"], ["receiving", "td", "Receiving TDs"], ["receiving", "rec", "Receptions"], ["defense", "tackles", "Tackles"],
    ["defense", "sacks", "Sacks"], ["defense", "int", "Interceptions"], ["kicking", "fgm", "Field Goals Made"]];
  const games = allCountedGames(data).filter((g) => g.players).map((g, i) => ({ g, i, s: boxSeason(data, g).season }))
    .sort((a, b) => (a.s - b.s) || ((a.g.week ?? 0) - (b.g.week ?? 0)) || String(a.g.addedAt || "").localeCompare(String(b.g.addedAt || "")) || a.i - b.i);
  const best = {};
  const teamGames = {};
  const out = [];
  // Franchise records start from the Record Book's franchise view: the imported NFL records (nfl-franchise-records.js,
  // through the imported season) and the ones the commissioner typed in, so an NBNFL game only "breaks" a franchise
  // record when it beats those too. The NFL file is big and loads on demand: until it's in, no franchise records post.
  const fr = data.importedFranchiseRecords;
  const nflFile = typeof nflFranchiseRecords !== "undefined" ? nflFranchiseRecords : null;
  if (fr && !nflFile) discordLoadFranchiseFile();
  const franchiseReady = !fr || nflFile;
  const bookKey = { "passing.yds": "passYds", "passing.td": "passTd", "rushing.yds": "rushYds", "rushing.td": "rushTd", "receiving.yds": "recYds",
    "receiving.td": "recTd", "receiving.rec": "rec", "defense.tackles": "tkl", "defense.sacks": "sacks", "defense.int": "int", "kicking.fgm": "fgm" };
  // League records start from the Record Book's Game Highs too: the imported NFL single-game records
  // (data.importedRecords, through the imported season), so a box score only "breaks" a record when it beats those.
  const ir = data.importedRecords;
  for (const [cat, field] of stats) {
    const k = `${cat}.${field}`;
    const top = (ir?.views?.game?.[bookKey[k]] || []).filter((e) => Number.isFinite(Number(e.v)) && (!ir.through || e.y <= ir.through))
      .sort((a, b) => Number(b.v) - Number(a.v))[0];
    if (top) best[k] = { value: Number(top.v), player: top.n, team: top.t || "NFL", when: `${top.y}${top.w ? ` Week ${top.w}` : ""}, NFL` };
  }
  for (const { id: team } of nflTeams) for (const [cat, field] of stats) {
    const k = `${cat}.${field}`, sk = bookKey[k];
    const entries = [
      ...(fr && nflFile ? (nflFile.teams?.[team]?.game?.[sk] || []).filter((e) => e.y <= fr.through) : []),
      ...(data.franchiseLeaders?.[team]?.game?.[sk] || [])
    ].filter((e) => Number.isFinite(Number(e.v)));
    const top = entries.sort((a, b) => Number(b.v) - Number(a.v))[0];
    if (top) best[`${team}.${k}`] = { value: Number(top.v), player: top.n, team, when: `${top.y}${top.w ? ` Week ${top.w}` : ""}${fr && nflFile && !top.id ? ", NFL" : ""}` };
  }
  games.forEach(({ g, s }, n) => {
    const when = `${s} ${typeof gameWeekLabel === "function" ? gameWeekLabel(g) : `Week ${g.week}`}`;
    for (const [cat, field, label] of stats) {
      const top = (g.players[cat] || []).filter((p) => Number.isFinite(Number(p[field]))).sort((a, b) => Number(b[field]) - Number(a[field]))[0];
      if (!top) continue;
      const value = Number(top[field]);
      const k = `${cat}.${field}`;
      const prev = best[k];
      if (prev && value > prev.value && n >= 16) out.push({ key: `${g.id}-${k}`, label, player: top.player, team: top.team, value, when,
        prevValue: prev.value, prevPlayer: prev.player, prevTeam: prev.team, prevWhen: prev.when });
      const leagueRecord = prev && value > prev.value && n >= 16;
      if (!prev || value > prev.value) best[k] = { value, player: top.player, team: top.team, when };
      // Franchise records: each team's own best in NBNFL games. Posted for games added from discordFranchiseRecordsSince
      // on, once the team has 8 games behind it, and not when the same performance already broke the league record.
      for (const team of new Set((g.players[cat] || []).map((p) => p.team).filter(Boolean))) {
        const mine = (g.players[cat] || []).filter((p) => p.team === team && Number.isFinite(Number(p[field]))).sort((a, b) => Number(b[field]) - Number(a[field]))[0];
        if (!mine) continue;
        const v = Number(mine[field]);
        const fk = `${team}.${k}`;
        const fprev = best[fk];
        if (franchiseReady && fprev && v > fprev.value && (teamGames[team] || 0) >= 8 && String(g.addedAt || "") >= discordFranchiseRecordsSince &&
            !(leagueRecord && mine === top)) {
          out.push({ key: `${g.id}-${fk}`, franchise: team, label, player: mine.player, team: mine.team, value: v, when,
            prevValue: fprev.value, prevPlayer: fprev.player, prevTeam: fprev.team, prevWhen: fprev.when });
        }
        if (!fprev || v > fprev.value) best[fk] = { value: v, player: mine.player, team: mine.team, when };
      }
    }
    for (const t of new Set((g.teams || []).map((x) => x.team))) teamGames[t] = (teamGames[t] || 0) + 1;
  });
  return out;
}

// Loads nfl-franchise-records.js once (for the franchise records above), on the page the bot or the commissioner runs.
let discordFranchiseFileLoading = false;
function discordLoadFranchiseFile() {
  if (discordFranchiseFileLoading || typeof document === "undefined") return;
  discordFranchiseFileLoading = true;
  const script = document.createElement("script");
  script.src = "nfl-franchise-records.js?v=203cd724";
  script.onerror = () => { discordFranchiseFileLoading = false; };
  document.head.append(script);
}

// Items of a type not sent yet.
function discordPending(data, cfg, type) {
  const sent = new Set(cfg.sent?.[type] || []);
  try { return discordItems(data, type).filter((item) => !sent.has(item.key)); } catch (error) { console.warn("Discord:", type, error); return []; }
}
// Marks everything that exists now as already posted (so turning a type on doesn't flood the channel with the backlog).
function discordMarkAllSent(data, cfg, types = discordTypes.map(([t]) => t)) {
  for (const type of types) cfg.sent[type] = [...new Set([...(cfg.sent[type] || []), ...discordItems(data, type).map((i) => i.key)])];
}

// Stream updates (depth-chart changes to make in the game) for the bot, which keeps one message per update in the
// admin stream channel and edits it: more changes as the GM keeps editing, then "✅ Done" once it's marked done on the
// site (or deleted, with DISCORD STREAM_DONE=delete). Updates from the last 14 days. { id, done, scope, embed }
function discordStreamItems(data) {
  const base = discordSiteBase();
  const cutoff = Date.now() - 14 * 86400000;
  const label = (c) => c.slot === "scheme:jersey" ? "Jersey" : c.slot.startsWith("scheme:") ? `Scheme (${c.slot.slice(7)})`
    : c.slot.startsWith("sub:") ? `${c.slot.split(":")[1]} ${c.slot.split(":")[2] === "in" ? "in" : "out"}` : `${({ LE: "LEDG", RE: "REDG" })[c.slot] || c.slot} ${(c.index || 0) + 1}`;
  return (data.streamUpdates || []).filter((u) => u && nflTeams.some((t) => t.id === u.teamId) && Date.parse(u.updatedAt || u.createdAt || 0) >= cutoff).map((u) => {
    const changes = u.changes || [];
    const lines = changes.slice(0, 25).map((c) => `• **${label(c)}:** ${c.from || "empty"} → ${c.to || "empty"}`);
    if (changes.length > 25) lines.push(`…and ${changes.length - 25} more`);
    const count = `${changes.length} change${changes.length === 1 ? "" : "s"}`;
    const when = (iso) => { const t = Date.parse(iso || ""); return Number.isFinite(t) ? `<t:${Math.floor(t / 1000)}:R>` : ""; };
    return { id: u.id, done: Boolean(u.done), scope: "admin:stream", embed: {
      ...discordTeamsHeader([u.teamId]),
      title: discordClip(`${u.done ? "✅ Done: " : ""}Depth chart update: ${discordTeam(u.teamId)}`, 250),
      description: discordClip(`${u.done ? `Marked done on the site ${when(u.doneAt)}. ` : ""}${count}${u.done ? "" : " to make before the stream"}.\n${lines.join("\n")}`, 3800),
      url: `${base}stream-updates.html`, color: u.done ? 0x22c55e : 0xf59e0b,
      footer: { text: `Updated ${new Date(u.updatedAt || u.createdAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` } } };
  });
}

// ---------- Alerts (the Discord bot): a front office's own news, and work waiting on an admin page ----------
// Each alert: { key, scope, embed }. scope "team:KC" goes to that front office's private channel; "admin:trades" (or
// fa, extensions, restructures, stream, upgrades, injuries) to that admin page's channel. A key includes the state it
// describes, so the same trade posts again when it moves on (offer received → accepted by everyone → approved).
const discordAlertScopes = [["bod:extensions", "Board of Directors: extension offers to review (offer sheet + thread)"], ["admin:trades", "Trade approvals"], ["admin:fa", "Free agent offers"], ["admin:extensions", "Extensions"],
  ["admin:restructures", "Restructures"], ["admin:stream", "Stream updates (depth charts)"], ["admin:positions", "Position change requests"], ["admin:upgrades", "Player upgrade lock-ins"], ["admin:moves", "Main-roster signings, releases and IR placements (stream channel)"], ["admin:injuries", "Injury returns and IR placements"], ["admin:activity", "Activity check results"], ["admin:roster", "Rosters still over/under 53 or short of the minimums after 48 hours"]];
function discordAlerts(data) {
  const base = discordSiteBase();
  const out = [];
  const real = (id) => id && id !== freeAgentTeamId && nflTeams.some((t) => t.id === id);
  const add = (key, scope, teamIds, title, description, url, color) => out.push({ key, scope, embed: {
    ...discordTeamsHeader(teamIds.filter(real)), title: discordClip(title, 250), description: discordClip(description || "", 1800), url, ...(color ? { color } : {}) } });
  const toTeam = (teamId, key, title, description, url, otherTeams = [], color) => { if (real(teamId)) add(key, `team:${teamId}`, [teamId, ...otherTeams], title, description, url, color); };
  const green = 0x22c55e, red = 0xef4444, amber = 0xf59e0b;
  // Trades
  const tradeText = (trade) => {
    const year = (() => { try { return currentLeagueYear(); } catch { return undefined; } })();
    const byDest = new Map();
    // After a trade goes through, the players and picks belong to the other team, so tradeAssetLabel (which looks on the
    // sending team) finds nothing: name them from wherever they are now.
    const fallback = (assetKey) => {
      const [kind, id] = String(assetKey).split(":");
      if (kind === "pick") {
        const pick = (data.picks || []).find((p) => p.id === id);
        return pick ? `${pick.year} Round ${(() => { try { return pickRoundLabel(pick); } catch { return pick.round; } })()} pick (${pick.originalTeam})` : "A draft pick";
      }
      if (kind === "player") {
        for (const team of Object.values(data.teams || {})) {
          const player = (team.roster || []).find((p) => p.id === id);
          if (player) { let pos = ""; try { pos = seasonEntry(player, year)?.position || ""; } catch { /* no season */ } return `${player.name}${pos ? ` (${pos})` : ""}`; }
        }
        const other = (data.contractPlayers || []).find((p) => p.id === id);
        return other ? other.name : "A player";
      }
      return "Another asset";
    };
    for (const line of trade.lines || []) {
      let label = "";
      try { label = tradeAssetLabel(data, line.assetKey, line.fromTeamId, year) || ""; } catch { /* asset moved */ }
      label = (label || fallback(line.assetKey)).replace(/^(Player|Pick) · /, "");
      if (!byDest.has(line.destinationId)) byDest.set(line.destinationId, []);
      byDest.get(line.destinationId).push(`• ${label}${line.condition ? ` (${line.condition})` : ""}`);
    }
    return [...byDest].map(([dest, items]) => `**${discordTeam(dest)} get:**\n${items.join("\n")}`).join("\n\n") + (trade.note ? `\n\n_${discordClip(trade.note, 300)}_` : "");
  };
  for (const trade of data.pendingTrades || []) {
    const others = (id) => trade.participants.filter((x) => x !== id);
    if (trade.status === "awaiting-teams") {
      for (const id of trade.participants) if (id !== trade.proposedBy && !trade.acceptedBy.includes(id)) {
        toTeam(id, `trade-${trade.id}-offer-${id}`, `Trade offer from the ${discordTeam(trade.proposedBy)}`, `${tradeText(trade)}\n\nAccept or decline it under Front Office › Trades.`, `${base}team.html?team=${id}#trade`, others(id), amber);
      }
    } else if (trade.status === "awaiting-admin") {
      for (const id of trade.participants) toTeam(id, `trade-${trade.id}-accepted-${id}`, "Trade accepted by every team", `${tradeText(trade)}\n\nNow waiting on the commissioner.`, `${base}team.html?team=${id}#trade`, others(id), green);
      add(`admin-trade-${trade.id}`, "admin:trades", trade.participants, `Trade waiting for approval: ${trade.participants.map(discordTeam).join(" ↔ ")}`, tradeText(trade), `${base}admin-trades.html`, amber);
    } else if (["approved", "rejected", "declined", "withdrawn"].includes(trade.status)) {
      const word = { approved: "approved by the commissioner", rejected: "rejected by the commissioner", declined: "declined", withdrawn: "withdrawn" }[trade.status];
      for (const id of trade.participants) {
        if (trade.status === "withdrawn" && id === trade.proposedBy) continue;
        if (trade.status === "declined" && !trade.acceptedBy.includes(id) && id !== trade.proposedBy) continue; // the team that declined knows
        toTeam(id, `trade-${trade.id}-${trade.status}-${id}`, `Trade ${word}`, tradeText(trade), `${base}team.html?team=${id}#trade`, others(id), trade.status === "approved" ? green : red);
      }
    }
  }
  // Practice squad offers: the player's own team hears it right away (match or let him go); both teams hear how it ended.
  for (const o of data.psOffers || []) {
    const who = `${o.position ? `${o.position} ` : ""}${o.playerName}`;
    const until = (() => { const d = new Date(o.expiresAt); return isNaN(d) ? "" : ` by ${d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" })} ET`; })();
    if (o.status === "pending") toTeam(o.fromTeam, `ps-offer-${o.id}`, `Practice squad offer: the ${discordTeam(o.toTeam)} want ${who}`,
      `The ${discordTeam(o.toTeam)} are trying to sign ${o.playerName} off your practice squad. Match it${until} to sign him to your active roster, or let him go. If you do nothing, he signs with them when the time runs out.`,
      `${base}team.html?team=${o.fromTeam}`, [o.toTeam], amber);
    else if (String(o.resolvedAt || "") >= discordPsOffersSince && (o.status === "matched" || o.status === "signed")) {
      const matched = o.status === "matched";
      for (const id of [o.fromTeam, o.toTeam]) toTeam(id, `ps-offer-${o.id}-${o.status}-${id}`,
        matched ? `Practice squad offer matched: ${who}` : `Signed off the practice squad: ${who}`,
        matched ? `The ${discordTeam(o.fromTeam)} matched the ${discordTeam(o.toTeam)}' offer and signed ${o.playerName} to their active roster.`
          : `${o.playerName} left the ${discordTeam(o.fromTeam)} practice squad and signed with the ${discordTeam(o.toTeam)}. He has to stay on their active roster for 3 weeks.`,
        `${base}team.html?team=${id}`, [id === o.fromTeam ? o.toTeam : o.fromTeam], matched === (id === o.fromTeam) ? green : red);
    }
  }
  // Free agent offers
  for (const o of data.faOffers || []) {
    const terms = (() => { try { return faOfferTerms(o); } catch { return ""; } })();
    if (o.status === "pending") add(`admin-fa-${o.id}`, "admin:fa", [o.teamId], `Free agent offer: ${o.playerName} to the ${discordTeam(o.teamId)}`, terms, `${base}admin-fa-offers.html`, amber);
    else if (o.status === "matching" && real(o.matchTeam)) toTeam(o.matchTeam, `fa-${o.id}-matching`, `Right to match: ${o.playerName}`, `The ${discordTeam(o.teamId)} made an offer sheet (${terms}). You can match it.`, `${base}team.html?team=${o.matchTeam}#free-agents`, [o.teamId], amber);
    else if (["accepted", "declined", "matched"].includes(o.status)) {
      const word = { accepted: "accepted", declined: "declined", matched: "matched by the original team" }[o.status];
      toTeam(o.teamId, `fa-${o.id}-${o.status}`, `Free agent offer ${word}: ${o.playerName}`, [terms, o.decisionNote].filter(Boolean).join("\n"), `${base}team.html?team=${o.teamId}#free-agents`, [], o.status === "accepted" ? green : red);
    }
  }
  // Extensions and restructures
  for (const o of data.extensionOffers || []) {
    if (o.status === "pending") {
      add(`admin-ext-${o.id}`, "admin:extensions", [o.teamId], `Extension waiting: ${o.playerName} (${discordTeam(o.teamId)})`, `${o.years} year${o.years === 1 ? "" : "s"}${o.voidYears ? ` + ${o.voidYears} void` : ""}`, `${base}admin-extensions.html`, amber);
      // The Board of Directors' channel (CHANNEL_BOD_EXTENSIONS, else CHANNEL_BOD): the offer sheet as a picture, with a
      // thread "Ravens - Trenton Simpson" to talk it over. The bot draws the picture from extensionSheetHtml.
      const aav = o.years ? Math.round(o.totalValue / o.years) : 0;
      add(`bod-ext-${o.id}`, "bod:extensions", [o.teamId], `${discordNickname(o.teamId)} - ${o.playerName}`,
        `Extension offer: ${o.years} year${o.years === 1 ? "" : "s"}${o.voidYears ? ` + ${o.voidYears} void` : ""}, ${formatCurrency(o.totalValue)} total, ${formatCurrency(aav)} AAV, ${formatCurrency(o.guaranteed || 0)} guaranteed.${o.notes ? `\nNotes: ${o.notes}` : ""}`,
        `${base}admin-extensions.html`, amber);
      Object.assign(out[out.length - 1], { sheet: o.id, thread: discordClip(`${discordNickname(o.teamId)} - ${o.playerName}`, 95) });
    }
    else if (o.status === "approved" || o.status === "declined") {
      const word = o.status === "approved" ? "approved" : o.returned ? "sent back to you" : "declined";
      toTeam(o.teamId, `ext-${o.id}-${o.status}${o.returned ? "-returned" : ""}`, `Extension ${word}: ${o.playerName}`, o.decisionNote || "", `${base}team.html?team=${o.teamId}#extend`, [], o.status === "approved" ? green : red);
    }
  }
  for (const r of data.restructureRequests || []) {
    if (r.status === "pending") add(`admin-rs-${r.id}`, "admin:restructures", [r.teamId], `Restructure waiting: ${r.playerName} (${discordTeam(r.teamId)})`, r.amount ? `${formatCurrency(r.amount)} converted, ${r.year}` : "", `${base}admin-restructures.html`, amber);
    else if (r.status === "approved" || r.status === "declined") toTeam(r.teamId, `rs-${r.id}-${r.status}`, `Restructure ${r.status}: ${r.playerName}`, r.decisionNote || (r.amount ? `${formatCurrency(r.amount)} converted, ${r.year}` : ""), `${base}team.html?team=${r.teamId}#restructure`, [], r.status === "approved" ? green : red);
  }
  // Over the cap: a team whose cap room for the current cap year is below zero hears about it, and again after each new
  // move of theirs that leaves them still over (the key carries their latest transaction).
  try {
    const capYear = faSigningYear(data);
    for (const { id } of nflTeams) {
      if (!data.teams?.[id]) continue;
      const f = seasonCapFigures(id, capYear, data);
      if (f.remaining === null || f.remaining >= 0) continue;
      const last = (data.transactions || []).filter((t) => t.teams?.includes(id)).at(-1);
      // The penalty it would cost (Article 9), with years in a row over.
      const pen = typeof capTeamPlan === "function" ? capTeamPlan(data, id, capYear).penalty : null;
      const penText = pen ? `\n\n**If not fixed:** ${pen.pct}% over = Tier ${pen.tier} (${pen.name}): forfeit ${pen.owed.map((o) => `a ${o.year} ${ordinalRound(o.round)}-round pick`).join(" and ")}.${pen.note ? ` ${pen.note}` : ""} The picks you could lose can't be traded while you're over.` : "";
      toTeam(id, `cap-over-${id}-${capYear}-${last?.id || "start"}`, `Over the ${capYear} salary cap by ${formatCurrency(-f.remaining)}`,
        `The ${discordTeam(id)} are ${formatCurrency(-f.remaining)} over the cap (${formatCurrency(f.payroll + f.deadCap)} committed against a ${formatCurrency(f.totalCap)} cap).\nYou have **48 hours** to get compliant: release, trade or restructure. Being over at the end of the league year also counts.${penText}`,
        `${base}team.html?team=${id}`, [], red);
    }
  } catch { /* cap not set up yet */ }
  // Activity checks: each team that hasn't confirmed gets the notice in its channel, and a reminder in the last 24 hours;
  // when the check is closed (or its deadline passes) the commissioner gets who did and didn't confirm.
  for (const c of data.activityChecks || []) {
    const deadline = Date.parse(c.deadline);
    const ended = Boolean(c.closedAt) || deadline < Date.now();
    const when = (() => { try { return activityDeadlineText(c.deadline); } catch { return c.deadline; } })();
    if (!c.closedAt) for (const { id } of nflTeams) {
      if (c.responses?.[id] || !data.teams?.[id]) continue;
      const owners = typeof teamOwners === "function" ? teamOwners(data, id) : [];
      const who = owners.length ? `${owners.join(" / ")}: ` : "Owner: ";
      if (deadline >= Date.now()) toTeam(id, `activity-${c.id}`, "Activity check: confirm you're active",
        `${who}confirm the ${discordTeam(id)} are still active by **${when}**. Open the site and click **I'm active** on the banner at the top.${c.message ? `\n\n${c.message}` : ""}`,
        `${base}index.html#activity`, [], amber);
      if (deadline - Date.now() <= 24 * 36e5) toTeam(id, `activity-${c.id}-reminder`, deadline < Date.now() ? "Activity check overdue" : "Reminder: activity check due soon",
        `${who}the ${discordTeam(id)} still haven't confirmed. ${deadline < Date.now() ? `The deadline was **${when}**.` : `Due **${when}**.`} Click **I'm active** on the site's banner.`,
        `${base}index.html#activity`, [], red);
    }
    if (ended) {
      const missing = nflTeams.filter(({ id }) => !c.responses?.[id]).map(({ id }) => id);
      add(`admin-activity-${c.id}-${c.closedAt ? "closed" : "deadline"}`, "admin:activity", [], `Activity check ${c.closedAt ? "closed" : "deadline passed"}: ${32 - missing.length} of 32 confirmed`,
        missing.length ? `Didn't confirm: ${missing.map((id) => discordTeam(id)).join(", ")}` : "Every team confirmed.", `${base}admin.html#activity-panel`, missing.length ? red : green);
    }
  }
  // Position change requests (Depth Chart tab): waiting ones go to the commissioner; the team hears the decision.
  for (const r of data.positionRequests || []) {
    const move = `${r.playerName}: ${r.from || "—"} → ${r.to}`;
    if (r.status === "pending") add(`admin-pos-${r.id}`, "admin:positions", [r.teamId], `Position change request: ${r.playerName} (${discordTeam(r.teamId)})`, `${move}${r.note ? `\n${r.note}` : ""}`, `${base}stream-updates.html`, amber);
    else if (r.status === "approved" || r.status === "declined") toTeam(r.teamId, `pos-${r.id}-${r.status}`, `Position change ${r.status}: ${r.playerName}`, `${move}${r.decisionNote ? `\n${r.decisionNote}` : ""}`, `${base}team.html?team=${r.teamId}#depth-chart`, [], r.status === "approved" ? green : red);
  }
  // Waivers: a claim won, and a player you waived who was claimed
  for (const w of data.waivers || []) {
    if (w.status !== "claimed" || !real(w.awardedTo)) continue;
    toTeam(w.awardedTo, `waiver-${w.id}-won`, `Waiver claim won: ${w.playerName}`, `You claimed ${w.playerName}${w.position ? ` (${w.position})` : ""} off waivers from the ${discordTeam(w.fromTeam)}.`, `${base}waiver-wire.html`, [w.fromTeam], green);
    toTeam(w.fromTeam, `waiver-${w.id}-lost`, `${w.playerName} was claimed`, `The ${discordTeam(w.awardedTo)} claimed ${w.playerName} off waivers.`, `${base}waiver-wire.html`, [w.awardedTo]);
  }
  // Admin queues without a team decision
  for (const u of data.streamUpdates || []) if (u && !u.done) add(`admin-stream-${u.id}`, "admin:stream", [u.teamId], `Depth chart update: ${discordTeam(u.teamId)}`, `${(u.changes || []).length} change${(u.changes || []).length === 1 ? "" : "s"} to make before the stream.`, `${base}stream-updates.html`);
  // Player upgrades for the commissioner to apply in the game: one alert per team per week. A team's lock-in carries that
  // week's automatic rating updates (changes of 3+) with it; a team that never locks in gets its automatic updates on
  // their own once the week is over (so a lock-in later that week doesn't make a second alert).
  let autoAll = [];
  try { autoAll = typeof autoUpgradeEntries === "function" ? autoUpgradeEntries(data) : []; } catch { autoAll = []; }
  const upLineAdmin = (p, auto) => `• ${p.position ? `${p.position} ` : ""}${p.name}: ${p.from ?? "—"} → ${p.to ?? "—"}${auto ? " (Auto)" : ""}`;
  const upSeasonNow = (() => { try { return seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0]; } catch { return null; } })();
  for (const u of data.upgradeLocks || []) if (u && !u.done) {
    const picked = new Set((u.players || []).map((p) => p.id));
    const auto = u.season === upSeasonNow ? autoAll.find((a) => a.teamId === u.teamId && a.week === u.week && !a.done) : null;
    const autos = (auto?.players || []).filter((p) => !picked.has(p.id));
    const lines = [...(u.players || []).map((p) => upLineAdmin(p, false)), ...autos.map((p) => upLineAdmin(p, true))];
    // The key names the automatic updates it carries: a lock-in alerted before its automatic updates were added (or
    // before they came in) is sent once more with them.
    add(`admin-upgrade-${u.id}${autos.length ? `-a${autos.map((p) => p.id.slice(0, 6)).join("")}`.slice(0, 80) : ""}`, "admin:upgrades", [u.teamId], `Player upgrades locked in: ${discordTeam(u.teamId)}`,
      `${upWeekLabel(u.week)}: ${(u.players || []).length} picked${autos.length ? ` + ${autos.length} automatic` : ""}.${lines.length ? `\n${lines.slice(0, 25).join("\n")}` : " No upgrades this week."}`,
      `${base}upgrade-updates.html`);
  }
  for (const a of autoAll) {
    if (a.done || a.season !== upSeasonNow) continue;
    if ((data.upgradeLocks || []).some((u) => u && u.season === a.season && u.week === a.week && u.teamId === a.teamId)) continue; // with the lock-in
    let over = false;
    try { over = ratingWeekClosed(data, a.week); } catch { over = false; }
    if (!over) continue; // the team can still lock in this week
    add(`admin-upgrade-${a.id}`, "admin:upgrades", [a.teamId], `Automatic rating updates: ${discordTeam(a.teamId)}`,
      `${upWeekLabel(a.week)}: no lock-in, apply these in the game.\n${a.players.slice(0, 25).map((p) => upLineAdmin(p, true)).join("\n")}`, `${base}upgrade-updates.html`);
  }
  // Done: the commissioner made the team's depth chart changes / player upgrades in the game. Goes to that team's channel.
  const doneSince = Date.parse(discordDoneNoticesSince);
  const doneAfter = (u) => Date.parse(u.doneAt || "") >= doneSince;
  const slotLabel = (c) => c.slot === "scheme:jersey" ? "Jersey" : String(c.slot || "").startsWith("scheme:") ? `Scheme (${c.slot.slice(7)})`
    : String(c.slot || "").startsWith("sub:") ? `${c.slot.split(":")[1]} ${c.slot.split(":")[2] === "in" ? "in" : "out"}` : `${({ LE: "LEDG", RE: "REDG" })[c.slot] || c.slot} ${(c.index || 0) + 1}`;
  for (const u of data.streamUpdates || []) if (u && u.done && doneAfter(u)) {
    const changes = u.changes || [];
    const lines = changes.slice(0, 20).map((c) => `• **${slotLabel(c)}:** ${c.from || "empty"} → ${c.to || "empty"}`);
    if (changes.length > 20) lines.push(`…and ${changes.length - 20} more`);
    toTeam(u.teamId, `team-stream-done-${u.id}-${u.doneAt}`, "✅ Depth chart changes done",
      `The commissioner made your ${changes.length} depth chart change${changes.length === 1 ? "" : "s"} in the game.\n${lines.join("\n")}`, `${base}team.html?team=${u.teamId}#depth-chart`, [], green);
  }
  // Automatic updates (a change of 3 or more) count too: they go with the team's lock-in that week, or on their own
  // once marked done if the team never locked in.
  let autoUps = [];
  try { autoUps = typeof autoUpgradeEntries === "function" ? autoUpgradeEntries(data) : []; } catch { autoUps = []; }
  const upLine = (p, auto) => `• ${p.position ? `${p.position} ` : ""}${p.name}: ${p.from ?? "—"} → ${p.to ?? "—"}${auto ? " (Auto)" : ""}`;
  const upWeek = (w) => { try { return ratingWeekLabel(w); } catch { return `Week ${w}`; } };
  const upSeason = seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0];
  for (const u of data.upgradeLocks || []) if (u && u.done && doneAfter(u)) {
    const players = u.players || [];
    const picked = new Set(players.map((p) => p.id));
    const autos = u.season === upSeason ? (autoUps.find((a) => a.teamId === u.teamId && a.week === u.week)?.players || []).filter((p) => !picked.has(p.id)) : [];
    const lines = [...players.map((p) => upLine(p, false)), ...autos.map((p) => upLine(p, true))];
    const shown = lines.slice(0, 20);
    if (lines.length > 20) shown.push(`…and ${lines.length - 20} more`);
    toTeam(u.teamId, `team-upgrade-done-${u.id}-${u.doneAt}`, `✅ Player upgrades done: ${upWeek(u.week)}`,
      lines.length ? `The commissioner updated your player${lines.length === 1 ? "" : "s"} in the game.\n${shown.join("\n")}` : "Your lock-in (no upgrades this week) was marked done.",
      `${base}team.html?team=${u.teamId}#ratings`, [], green);
  }
  for (const a of autoUps) if (a.done && doneAfter(a) && !(data.upgradeLocks || []).some((u) => u && u.season === a.season && u.week === a.week && u.teamId === a.teamId)) {
    toTeam(a.teamId, `team-upgrade-auto-done-${a.id}-${a.doneAt}`, `✅ Player upgrades done: ${upWeek(a.week)}`,
      `The commissioner updated your player${a.players.length === 1 ? "" : "s"} in the game (automatic rating update${a.players.length === 1 ? "" : "s"}).\n${a.players.slice(0, 20).map((p) => upLine(p, true)).join("\n")}`,
      `${base}team.html?team=${a.teamId}#ratings`, [], green);
  }
  // Invites to work on a consensus Power Rankings or Mock Draft go to the invited member's team channel.
  for (const m of data.media || []) for (const name of m.collaborators || []) {
    const member = (data.members || []).find((x) => String(x.name || "").trim().toLowerCase() === name.trim().toLowerCase());
    if (!member?.teamId) continue;
    const what = m.type === "rankings" ? "Power Rankings" : "Mock Draft";
    toTeam(member.teamId, `team-collab-${m.id}-${name.toLowerCase()}`, `${member.name}, you're invited: ${m.title}`.slice(0, 250),
      `${m.author || "A league member"} invited you to work on this consensus ${what}.${m.type === "rankings" ? " Add your ballot on the post, or edit it together." : " Open it and choose Edit together to add your picks."}`,
      `${base}media.html?post=${encodeURIComponent(m.id)}`);
  }
  // Injury returns: the commissioner hears about players ready to come back (clock at 0, or designated to return from
  // IR by their team); a team hears when one of its IR players is eligible to be designated.
  let ready = [], eligible = [];
  try { ready = injuriesReadyToReturn(data); eligible = injuriesEligibleForReturn(data); } catch { /* no injury clock code */ }
  for (const e of ready) {
    const who = `${e.position ? `${e.position} ` : ""}${e.player || "player"}`;
    if (e.returnRequest) add(`admin-injury-ir-${e.id}-${e.returnRequest.at}`, "admin:injuries", [e.teamId], `Return from IR requested: ${who} (${discordTeam(e.teamId)})`, `The ${discordTeam(e.teamId)} designated him to return from Injured Reserve${e.returnRequest.by ? ` (${e.returnRequest.by})` : ""}. Approve or deny it on Injury Reviews.`, `${base}injury-reviews.html`);
    else add(`admin-injury-${e.id}-${e.clockWeek || 0}-${e.weeks}`, "admin:injuries", [e.teamId], `Ready to return: ${who} (${discordTeam(e.teamId)})`, "His injury weeks have run out; approve his return.", `${base}injury-reviews.html`);
  }
  // A team put a player on Injured Reserve (from its salary sheet): the commissioner hears about it. Only recent ones, so
  // older placements don't all post at once.
  const irSince = Date.now() - 3 * 864e5;
  for (const row of data.injuryLog || []) {
    if (!/^Placed on Injured Reserve/.test(row.note || "") || !(Date.parse(row.at) > irSince)) continue;
    const who = `${row.position ? `${row.position} ` : ""}${row.player || "player"}`;
    add(`admin-ir-placed-${row.id}`, "admin:injuries", [row.teamId], `Placed on IR: ${who} (${discordTeam(row.teamId)})`,
      `The ${discordTeam(row.teamId)} put ${row.player} on Injured Reserve${row.injury ? ` (${row.injury}${Number.isInteger(row.weeks) && row.weeks > 0 ? `, ${row.weeks} ${row.weeks === 1 ? "week" : "weeks"} left` : ""})` : ""}.${row.note.match(/\((.+)\)$/) ? ` By ${row.note.match(/\((.+)\)$/)[1]}.` : ""} Make the move in the game too.`,
      `${base}injuries.html`, red);
  }
  // Offseason Free Agent Bidding (free agent offers channel): a player's bidding closed (48 hours without a bid), with
  // the top 5 bids and their lottery balls; then the lottery result (or the top-bid award when lotteries are off).
  try {
    if (typeof faBidClock === "function") {
      const faYear = faBidYear(data);
      const recent = Date.now() - 7 * 864e5;
      const lotteryOn = faLotteryOn(data);
      for (const key of faClosedKeys(data, faYear)) {
        const draw = faLotteryDraw(data, key, faYear);
        if (!draw.entries.length || !(Date.parse(draw.closesAt) > recent)) continue;
        const name = draw.entries[0].bid.playerName;
        const test = draw.entries.some((x) => x.bid.test) ? "[TEST] " : "";
        const lines = draw.entries.map((x, i) => `${i + 1}. **${discordTeam(x.teamId)}**: ${x.points} pts${lotteryOn ? ` · ${x.balls} ball${x.balls === 1 ? "" : "s"} (${x.pct}%)` : ""}`);
        add(`admin-fab-closed-${faYear}-${key}-${draw.closesAt}`, "admin:fa", draw.entries.map((x) => x.teamId), `${test}Bidding closed: ${name}`,
          `${lotteryOn ? `Top ${draw.entries.length} bid${draw.entries.length === 1 ? "" : "s"} by total points, with lottery balls (${faLotteryBalls} in all, numbers shuffled):` : "Top bids by total points (lottery drawings are off: the top bid wins):"}\n${lines.join("\n")}\n\n${lotteryOn ? "Run the lottery drawing" : "Award him"} on Offseason › Free Agent Bidding.`,
          `${base}fa-bidding.html`, amber);
      }
      for (const l of data.faLotteries || []) {
        if (l.season !== faYear || !(Date.parse(l.at) > recent)) continue;
        const mine = l.balls.find((b) => b.teamId === l.teamId);
        add(`admin-fab-lottery-${l.id}`, "admin:fa", [l.teamId], `${l.test ? "[TEST] " : ""}${l.playerName} → ${discordTeam(l.teamId)}`,
          l.mode === "lottery"
            ? `Lottery number **${l.number}** was drawn: the ${discordTeam(l.teamId)} held ${mine?.balls ?? "?"} of ${faLotteryBalls} balls (${l.balls.map((b) => `${b.teamId} ${b.balls}`).join(", ")}).${l.test ? " Test run: nobody signed." : ` He signs on their bid (${mine?.points ?? "?"} points).`}`
            : `Top bid (${mine?.points ?? "?"} points) with lottery drawings off.${l.test ? " Test run: nobody signed." : " He signs on their bid."}`,
          `${base}fa-bidding.html`, green);
      }
    }
  } catch { /* the site's league-core.js is older than this bot */ }
  // Roster moves to make in the game before the stream (the depth chart / upgrades channel): main-roster signings,
  // releases and IR placements from the last 3 days. Practice squad signings and releases aren't sent.
  const moveSince = Date.now() - 3 * 864e5;
  const psOnly = (t) => t.type === "signing" ? /to (?:their|the) practice squad|\(practice squad\)\.?$/im.test(t.details || "")
    : /Practice squad release/i.test(t.details || "");
  for (const t of data.transactions || []) {
    if (!["signing", "release"].includes(t.type) || !(Date.parse(t.createdAt || t.date) > moveSince) || psOnly(t)) continue;
    const team = t.type === "signing" ? (t.teams || []).find((id) => id !== freeAgentTeamId) : (t.teams || [])[0];
    if (!real(team)) continue;
    add(`admin-move-${t.id}`, "admin:moves", [team], `${t.type === "signing" ? "Signed" : "Released"}: ${t.player || "player"} (${discordTeam(team)})`,
      `${String(t.details || "").split("\n")[0]}\nMake the move in the game too.`, `${base}transactions.html`, t.type === "signing" ? green : amber);
  }
  for (const row of data.injuryLog || []) {
    if (!/^Placed on Injured Reserve/.test(row.note || "") || !(Date.parse(row.at) > moveSince) || !real(row.teamId)) continue;
    add(`admin-move-ir-${row.id}`, "admin:moves", [row.teamId], `Placed on IR: ${row.position ? `${row.position} ` : ""}${row.player || "player"} (${discordTeam(row.teamId)})`,
      `The ${discordTeam(row.teamId)} put ${row.player} on Injured Reserve${row.injury ? ` (${row.injury})` : ""}. Make the move in the game too.`, `${base}injuries.html`, red);
  }
  for (const e of eligible) toTeam(e.teamId, `team-injury-eligible-${e.id}-${e.clockWeek || 0}-${e.weeks ?? "x"}`, `Eligible to return from IR: ${e.position ? `${e.position} ` : ""}${e.player}`,
    "He can come off Injured Reserve. To bring him back, open his ⚙ menu on your salary sheet and choose Designate To Return From IR; the commissioner approves it.", `${base}team.html?team=${e.teamId}`, [], green);
  // Active roster size: over the limit (53 in season, 90 in the offseason) or under 53 in season. Once per team per new count.
  if (typeof rosterOverLimit === "function") {
    for (const t of nflTeams) {
      let over = null;
      try { over = rosterOverLimit(data, t.id); } catch { over = null; }
      if (!over) continue;
      const fix = typeof rosterFixDeadline === "function" ? rosterFixDeadline(data, t.id) : null;
      toTeam(t.id, `team-roster-${over.under ? "under" : "over"}-${currentLeagueYear()}-${over.limit}-${t.id}-${over.count}`,
        over.under ? `⚠ Under the ${over.limit}-man roster (${over.count} players)` : `⚠ Over the ${over.limit}-man roster limit (${over.count} players)`,
        `${rosterOverText(over)}`.replace(/action will be taken\.$/, "**action will be taken.**") +
          (fix ? `\n\n**48-hour notice:** you have until **${rosterDeadlineText(fix.deadline)}** to get to ${over.limit}.` : ""),
        `${base}team.html?team=${t.id}#roster-over`, [], red);
      // Not fixed within 48 hours: the commissioner hears about it (once per time it went wrong).
      if (fix?.overdue) add(`admin-roster-${t.id}-${fix.since}`, "admin:roster", [t.id],
        `${discordTeam(t.id)} still ${over.under ? "under" : "over"} the ${over.limit}-man roster after 48 hours (${over.count} players)`,
        `The ${discordTeam(t.id)} have had ${over.count} active players since ${rosterDeadlineText(fix.since)} and didn't get to ${over.limit} by the deadline (${rosterDeadlineText(fix.deadline)}).`,
        `${base}team.html?team=${t.id}#roster-over`, red);
    }
  }
  // Roster minimums (league-core.js rosterFloorShortfalls): once for each new set of short position groups, in season.
  if (typeof rosterFloorShortfalls === "function" && inRegularSeasonOrLater(data)) {
    for (const t of nflTeams) {
      let short = [];
      try { short = rosterFloorShortfalls(data, t.id); } catch { short = []; }
      if (!short.length) continue;
      const fix = typeof rosterFloorDeadline === "function" ? rosterFloorDeadline(data, t.id) : null;
      toTeam(t.id, `team-roster-floor-${currentLeagueYear()}-${t.id}-${short.map((g) => `${g.label}${g.healthy}of${g.min}`).join("-")}`,
        "⚠ Not enough healthy players to field a team",
        `${short.map((g) => `• ${rosterFloorText(g)}`).join("\n")}\n\nInjured players don't count, on IR or not. Make a roster move (sign or trade) to get back to the minimum. **If you don't take action, Madden will auto-cut a player to fill the positional requirement.**` +
          `\n\n**48-hour notice:**${fix ? ` you have until **${rosterDeadlineText(fix.deadline)}**.` : " you have 48 hours."} ${rosterFloorNotice}`,
        `${base}team.html?team=${t.id}#roster-floor`, [], red);
      if (fix?.overdue) add(`admin-roster-floor-${t.id}-${fix.since}`, "admin:roster", [t.id],
        `${discordTeam(t.id)} still short of the roster minimums after 48 hours`,
        `Short since ${rosterDeadlineText(fix.since)} (deadline ${rosterDeadlineText(fix.deadline)}):\n${short.map((g) => `• ${rosterFloorText(g)}`).join("\n")}\n\nSign the player Madden adds to fill the minimum to their team.`,
        `${base}team.html?team=${t.id}#roster-floor`, red);
    }
  }
  return out;
}

// ---------- Posting ----------
const discordSleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function discordSend(url, embeds, content = "") {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const res = await fetch(`${url}?wait=true`, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "NBNFL", content: content || undefined, embeds, allowed_mentions: { parse: [] } }) });
    if (res.status === 429) { const body = await res.json().catch(() => ({})); await discordSleep(Math.ceil((body.retry_after || 2) * 1000) + 250); continue; }
    if (!res.ok) throw new Error(`Discord said ${res.status}${res.status === 404 ? " (webhook deleted?)" : res.status === 401 ? " (bad webhook link)" : ""}`);
    return true;
  }
  throw new Error("Discord kept asking to slow down; try again in a minute.");
}
// Posts up to `limit` pending items of each given type (oldest first, 10 per message). Returns { sent: {type: n}, errors: [] }.
async function discordPost(data, types, { limit = 30 } = {}) {
  const cfg = discordConfig();
  const result = { sent: {}, errors: [] };
  if (!cfg) return result;
  for (const type of types) {
    const url = cfg.hooks?.[type];
    if (!url || !discordWebhookPattern.test(url)) continue;
    const color = discordTypes.find(([t]) => t === type)?.[2];
    const items = discordPending(data, cfg, type).slice(0, limit);
    for (const message of discordMessages(type, items, {}, color)) {
      try {
        // Discord only accepts http(s) links in an embed (a copy opened from a file has none).
        // Discord previews a GIF page or clip link written in the message (the card itself can only take a picture link).
        const mediaLinks = message.embeds.filter((e) => e.nbnflMedia && !e.image).map((e) => e.nbnflMedia);
        await discordSend(url, message.embeds.map((embed) => {
          const e = { ...embed };
          delete e.nbnflMedia;
          const web = (u) => /^https?:\/\//.test(u || "");
          if (!web(e.url)) delete e.url;
          if (e.author && !web(e.author.icon_url)) delete e.author.icon_url;
          if (e.thumbnail && !web(e.thumbnail.url)) delete e.thumbnail;
          return e;
        }), [message.content || "", ...mediaLinks].filter(Boolean).join("\n"));
        const fresh = discordConfig() || cfg;
        fresh.sent[type] = [...(fresh.sent[type] || []), ...message.keys];
        discordSaveConfig(fresh);
        Object.assign(cfg, fresh);
        result.sent[type] = (result.sent[type] || 0) + message.keys.length;
        await discordSleep(700);
      } catch (error) {
        result.errors.push(`${discordTypeLabel(type)}: ${error.message || error}`);
        break;
      }
    }
  }
  return result;
}

// Automatic posting: on page load (and every 2 minutes while a page is open) for the commissioner, any type switched
// to Auto posts what's new. A short lock stops two open tabs from posting the same thing.
async function discordAutoRun() {
  if (typeof siteIsCommissioner === "function" && !siteIsCommissioner()) return;
  const cfg = discordConfig();
  if (!cfg) return;
  const types = discordTypes.map(([t]) => t).filter((t) => cfg.auto?.[t] && cfg.hooks?.[t]);
  if (!types.length) return;
  try {
    const lock = Number(localStorage.getItem(`${discordKey}-lock`)) || 0;
    if (Date.now() - lock < 90000) return;
    localStorage.setItem(`${discordKey}-lock`, String(Date.now()));
  } catch { return; }
  try {
    const data = readStoredOffice();
    if (!data) return;
    if (types.includes("insider") && typeof insiderPosts !== "function") await discordLoadInsider();
    const r = await discordPost(data, types, { limit: 20 });
    if (r.errors.length) console.warn("Discord announcements:", r.errors.join("; "));
  } catch (error) {
    console.warn("Discord announcements:", error);
  } finally {
    try { localStorage.removeItem(`${discordKey}-lock`); } catch { /* fine */ }
  }
}
function discordLoadInsider() {
  return new Promise((resolve) => {
    if (typeof insiderPosts === "function") { resolve(); return; }
    const s = document.createElement("script");
    s.src = "insider.js";
    s.onload = s.onerror = () => resolve();
    document.head.append(s);
  });
}
if (!document.querySelector("#discord-panel")) {
  setTimeout(discordAutoRun, 4000);
  setInterval(discordAutoRun, 120000);
}


// ---------- The extension offer sheet (Board of Directors channel) ----------
// One HTML page laid out like the league's Contract Extension Template: the player's current deal ("Original") and the
// deal with the extension ("Extension": this season as it stands, then the new seasons). The Discord bot opens it and
// posts a picture of #sheet. Everything is escaped; no scripts.
function extensionSheetHtml(data, offerId) {
  const o = (data.extensionOffers || []).find((x) => x.id === offerId);
  if (!o) return null;
  const esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const money = (v) => formatCurrency(Math.round(v || 0));
  const player = data.teams?.[o.teamId]?.roster.find((p) => p.id === o.playerId) || null;
  const nowYear = seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0];
  const age = player ? playerAge(player) : null;
  const ageIn = (year) => (age === null ? "" : age + year - nowYear);
  const pos = o.position || (player ? seasonEntry(player, nowYear)?.position : "") || "";
  // The current deal, from his salary sheet: this season on.
  const original = player ? player.activeSeasons.filter((y) => y >= nowYear).sort((a, b) => a - b).map((y) => {
    const e = seasonEntry(player, y);
    return { year: y, base: e.baseSalary || 0, bonus: e.proratedBonus || 0, roster: e.rosterBonus || 0, gtd: e.guaranteedSalary || 0, cap: capHitFor(e), isVoid: isVoidSeason(e) };
  }) : [];
  // With the extension: this season as it stands (unless the offer reworks it), then the offer's seasons.
  const ext = contractSeasonBreakdown(o, o.startYear).map((r) => ({ year: r.year, base: r.baseSalary, bonus: r.proratedBonus, roster: r.rosterBonus || 0, gtd: r.guaranteedSalary, cap: breakdownCapHit(r) }));
  const extension = [...(o.includesCurrent ? [] : original.filter((r) => r.year < o.startYear && !r.isVoid)), ...ext];
  const voided = typeof voidBonusFor === "function" ? voidBonusFor(o, o.startYear) : null;
  const sum = (rows, k) => rows.reduce((t, r) => t + (r[k] || 0), 0);
  const origReal = original.filter((r) => !r.isVoid);
  const summary = (rows, length, total, bonus, gtd) => `<tr class="sum"><td>${esc(o.playerName)}</td><td>${esc(pos)}</td><td>${esc(age ?? "")}</td><td>${length}</td><td>${money(total)}</td><td>${money(bonus)}</td><td>${money(gtd)}</td><td>${money(length ? total / length : 0)}</td></tr>`;
  const rowsHtml = (rows, min) => {
    const out = rows.map((r) => `<tr><td>${esc(ageIn(r.year))}</td><td class="in">${r.year}${r.isVoid ? " (void)" : ""}</td><td class="in">${money(r.base)}</td><td class="in">${money(r.bonus)}</td><td class="in">${money(r.roster)}</td><td class="in">${money(r.gtd)}</td><td class="cap">${money(r.cap)}</td><td class="blank"></td></tr>`);
    while (out.length < min) out.push(`<tr><td></td><td class="in"></td><td class="in"></td><td class="in"></td><td class="in"></td><td class="in"></td><td class="cap">$0</td><td class="blank"></td></tr>`);
    return out.join("");
  };
  const totals = (rows) => `<tr class="tot"><td></td><td>Totals:</td><td>${money(sum(rows, "base"))}</td><td>${money(sum(rows, "bonus"))}</td><td>${money(sum(rows, "roster"))}</td><td>${money(sum(rows, "gtd"))}</td><td>${money(sum(rows, "cap"))}</td><td></td></tr>`;
  const sumHead = `<tr class="hd"><th>Name</th><th>Position</th><th>Age</th><th>Contract Length</th><th>Total Value</th><th>Signing Bonus</th><th>Total GTD</th><th>AAV</th></tr>`;
  const yrHead = `<tr class="hd"><th>Age</th><th>Year</th><th>Base Salary</th><th>Signing Bonus</th><th>Roster Bonus</th><th>GTD Salary</th><th>Cap Hit</th><th></th></tr>`;
  const origTotal = sum(origReal, "base") + sum(origReal, "bonus") + sum(origReal, "roster");
  const extBonusTotal = o.signingBonus || 0;
  const created = (() => { try { return new Date(o.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }); } catch { return ""; } })();
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    body { margin: 0; background: #fff; font: 12px/1.25 Arial, Helvetica, sans-serif; color: #111; }
    #sheet { width: 860px; padding: 10px; background: #fff; }
    .title { background: #000; color: #fff; text-align: center; font-size: 26px; padding: 8px 0 4px; letter-spacing: .5px; }
    .team { background: #000; color: #cfd6de; text-align: center; font-size: 12px; padding: 0 0 6px; }
    .band { background: #000; color: #fff; text-align: center; font-weight: 700; padding: 3px 0; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    td, th { border: 1px solid #9aa7b4; padding: 3px 4px; text-align: center; height: 15px; white-space: nowrap; overflow: hidden; }
    tr.hd th { background: #8fa1b3; color: #111; font-weight: 700; font-size: 11px; }
    tr.sum td { background: #fff; }
    td.in { background: #f6d3d6; }
    td.cap { background: #fff; font-weight: 700; }
    td.blank { background: #fff; border-left-color: #fff; border-right-color: #fff; }
    tr.tot td { background: #8fa1b3; font-weight: 700; }
    .note { font-size: 11px; color: #333; padding: 6px 2px 0; white-space: normal; }
  </style></head><body><div id="sheet">
    <div class="title">Contract Extension Template</div>
    <div class="team">${esc(teamName(o.teamId))}${created ? ` · offered ${esc(created)}` : ""}</div>
    <div class="band">Original</div>
    <table>${sumHead}${summary(origReal, origReal.length, origTotal, sum(origReal, "bonus"), sum(origReal, "gtd") + sum(origReal, "bonus"))}${yrHead}${rowsHtml(original, 6)}${totals(original)}</table>
    <div class="band">Extension</div>
    <table>${sumHead}${summary(extension, o.years, o.totalValue, extBonusTotal, o.guaranteed || 0)}${yrHead}${rowsHtml(extension, 8)}${totals(extension)}</table>
    ${o.voidYears ? `<div class="note">${o.voidYears} void year${o.voidYears === 1 ? "" : "s"}${voided ? `: ${esc(money(voided.amount))} of signing bonus sits on void years and becomes ${voided.year} dead cap unless he's extended again.` : "."}</div>` : ""}
    ${o.notes ? `<div class="note"><b>Notes:</b> ${esc(o.notes)}</div>` : ""}
  </div></body></html>`;
}

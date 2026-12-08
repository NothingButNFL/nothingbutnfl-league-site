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
//   records       NBNFL single-game records broken
const discordKey = "nbnfl-discord-v1";
const discordTypes = [
  ["schedule", "Weekly schedule", 0x1d4ed8],
  ["news", "Recent news", 0xd7ff3f],
  ["insider", "Insider Wire", 0xf59e0b],
  ["transactions", "Recent transactions", 0x64748b],
  ["trades", "Recent trades", 0x8b5cf6],
  ["waivers", "Waivers and claims", 0xef4444],
  ["boxscores", "Box scores", 0x10b981],
  ["potw", "Players of the Week", 0xeab308],
  ["records", "NBNFL records broken", 0xdc2626]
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

// ---------- What there is to announce ----------
// Each item: { key, embed }. Keys are unique within a type and never change, so nothing posts twice.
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
      return (data.transactions || []).filter((t) => t.type !== "trade" && t.type !== "waiver").map((t) => ({ key: t.id, embed: txEmbed(t) }));
    case "trades":
      return (data.transactions || []).filter((t) => t.type === "trade").map((t) => ({ key: t.id, embed: { ...txEmbed(t), title: t.tradeNumber ? `Trade ${t.tradeNumber}` : "Trade",
        // The log's details already start with "Trade 12:"; it's the title now.
        description: discordClip(String(t.details || "").replace(/^\s*\**Trade\s*#?\d+:?\**\s*/i, "").replace(/\n{3,}/g, "\n\n"), 1800) } }));
    case "waivers": {
      const placed = (data.waivers || []).map((w) => ({ key: `placed-${w.id}`, embed: {
        ...discordTeamsHeader([w.fromTeam]),
        title: discordClip(`On waivers: ${w.playerName}${w.position ? ` (${w.position})` : ""}`, 250),
        description: `Waived by the ${discordTeam(w.fromTeam)}.${w.clearsAt ? ` Clears ${new Date(w.clearsAt).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}.` : ""}`,
        url: `${base}waiver-wire.html` } }));
      const claims = (data.transactions || []).filter((t) => t.type === "waiver").map((t) => ({ key: t.id, embed: { ...txEmbed(t), url: `${base}waiver-wire.html` } }));
      return [...placed, ...claims];
    }
    case "news":
      return (data.media || []).map((m) => ({ key: m.id, embed: {
        title: discordClip(m.title || "News", 250),
        description: discordClip(m.body || m.url || "", 1500),
        url: m.url && /^https?:\/\//.test(m.url) ? m.url : `${base}media.html#${encodeURIComponent(m.id)}`,
        footer: { text: [m.author, m.date].filter(Boolean).join(" · ") } } }));
    case "insider": {
      const posts = typeof insiderPosts === "function" ? insiderPosts(data, 200)
        : (data.insiderPosts || []).map((p) => ({ id: p.id, text: p.text, date: p.date, reporter: (data.insiderReporters || []).find((r) => r.id === p.reporterId) || { name: "League reporter", handle: "@NBNFL" } }));
      return posts.map((p) => ({ key: p.id, embed: {
        author: { name: discordClip(`${p.reporter?.name || "Insider"} ${p.reporter?.handle || ""}`.trim(), 250), icon_url: discordReporterImage(p.reporter, base) },
        description: discordClip(p.text, 1800), url: `${base}media.html?view=insider-wire`, footer: { text: p.date || "" } } }));
    }
    case "boxscores":
      return allCountedGames(data).concat((data.games || []).filter(isPreseasonGame)).filter((g) => g.teams?.length === 2 && discordWeekIsOver(data, g)).map((g) => {
        const [a, h] = g.teams;
        const top = (cat, field, label) => {
          const best = (g.players?.[cat] || []).filter((p) => Number(p[field]) > 0).sort((x, y) => Number(y[field]) - Number(x[field]))[0];
          return best ? `${label}: ${best.player} (${best.team}) ${best[field]} yds${Number(best.td) ? `, ${best.td} TD` : ""}` : "";
        };
        return { key: g.id, embed: {
          title: discordClip(`${isPreseasonGame(g) ? "Preseason " : ""}${typeof gameWeekLabel === "function" ? gameWeekLabel(g) : `Week ${g.week}`}: ${a.team} ${a.score}, ${h.team} ${h.score}`, 250),
          description: [`**${teamName(a.score >= h.score ? a.team : h.team)}** ${a.score === h.score ? "tie" : "win"} ${Math.max(a.score, h.score)}–${Math.min(a.score, h.score)}`,
            top("passing", "yds", "Passing"), top("rushing", "yds", "Rushing"), top("receiving", "yds", "Receiving")].filter(Boolean).join("\n"),
          url: `${base}boxscore.html?id=${encodeURIComponent(g.id)}`,
          footer: { text: g.date || "" } } };
      });
    case "schedule": {
      const week = leagueCurrentWeek(data).week;
      const games = (data.schedule || []).filter((g) => !isPreseasonScheduled(g) && g.season === season && g.week === week)
        .sort((x, y) => String(x.date || "").localeCompare(String(y.date || "")) || String(x.time || "").localeCompare(String(y.time || "")) || teamName(x.away).localeCompare(teamName(y.away)));
      if (!games.length || week > regularSeasonWeeks + 4) return [];
      // One line per game: "Detroit Lions (1-0) @ Buffalo Bills (1-0)".
      const record = (id) => { const r = teamRecord(data, id); return `${r.w}-${r.l}${r.t ? `-${r.t}` : ""}`; };
      const lines = games.map((g) => `**${teamName(g.away)}** (${record(g.away)}) @ **${teamName(g.home)}** (${record(g.home)})`);
      return [{ key: `${season}-w${week}`, embed: {
        title: `🏈 ${season} ${typeof scheduleWeekName === "function" ? scheduleWeekName(week) : `Week ${week}`} Schedule`,
        description: discordClip(lines.join("\n\n"), 4000), url: `${base}schedule.html` } }];
    }
    case "potw":
      return discordPlayersOfWeek(data, season).map(({ week, picks }) => ({ key: `${season}-w${week}`, embed: {
        title: `${season} Week ${week} Players of the Week`,
        description: picks.map((p) => `**${p.label}:** ${p.player} (${p.team}) · ${p.line}`).join("\n"),
        url: `${base}stats.html` } }));
    case "records":
      return discordRecordsBroken(data).map((r) => ({ key: r.key, embed: {
        title: discordClip(`🏆 NBNFL record: ${r.label}`, 250),
        description: discordClip(`**${r.player}** (${r.team}) put up **${r.value}** ${r.label.toLowerCase()} in ${r.when}, breaking the single-game record of ${r.prevValue} by ${r.prevPlayer} (${r.prevTeam}, ${r.prevWhen}).`, 1500),
        url: `${base}record-book.html` } }));
    default:
      return [];
  }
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
function discordPlayersOfWeek(data, season) {
  const current = leagueCurrentWeek(data).week;
  const games = allCountedGames(data).filter((g) => boxSeason(data, g).season === season && Number.isInteger(g.week) && g.week >= 1 && g.week <= regularSeasonWeeks);
  const weeks = [...new Set(games.map((g) => g.week))].sort((a, b) => a - b);
  const conf = (team) => nflDivisions.find((d) => d.teams.includes(team))?.conference;
  const out = [];
  for (const week of weeks) {
    if (week >= current) continue;
    const off = new Map(), def = new Map();
    const add = (map, p, pts, part) => {
      if (!p?.player || !p.team) return;
      const k = `${p.player}|${p.team}`;
      const e = map.get(k) || { player: p.player, team: p.team, pts: 0, parts: [] };
      e.pts += pts;
      if (part) e.parts.push(part);
      map.set(k, e);
    };
    for (const g of games.filter((x) => x.week === week)) {
      const P = g.players || {};
      for (const p of P.passing || []) add(off, p, (Number(p.yds) || 0) / 25 + (Number(p.td) || 0) * 4 - (Number(p.int) || 0) * 2, `${p.cmp ?? "?"}/${p.att ?? "?"}, ${p.yds || 0} pass yds, ${p.td || 0} TD${Number(p.int) ? `, ${p.int} INT` : ""}`);
      for (const p of P.rushing || []) add(off, p, (Number(p.yds) || 0) / 10 + (Number(p.td) || 0) * 6, Number(p.yds) || Number(p.td) ? `${p.yds || 0} rush yds${Number(p.td) ? `, ${p.td} TD` : ""}` : "");
      for (const p of P.receiving || []) add(off, p, (Number(p.yds) || 0) / 10 + (Number(p.td) || 0) * 6 + (Number(p.rec) || 0) * 0.5, Number(p.rec) ? `${p.rec} rec, ${p.yds || 0} yds${Number(p.td) ? `, ${p.td} TD` : ""}` : "");
      for (const p of P.defense || []) {
        const n = (k) => Number(p[k]) || 0;
        add(def, p, n("tackles") + n("tfl") + n("sacks") * 4 + n("int") * 5 + (n("ff") + n("fr")) * 3 + n("pd") * 1.5 + n("td") * 6,
          [n("tackles") && `${n("tackles")} tkl`, n("sacks") && `${n("sacks")} sacks`, n("int") && `${n("int")} INT`, n("ff") && `${n("ff")} FF`, n("td") && `${n("td")} TD`].filter(Boolean).join(", "));
      }
    }
    const picks = [];
    for (const c of ["AFC", "NFC"]) {
      for (const [map, label] of [[off, "Offensive"], [def, "Defensive"]]) {
        const best = [...map.values()].filter((e) => conf(e.team) === c).sort((a, b) => b.pts - a.pts)[0];
        if (best && best.pts > 0) picks.push({ label: `${c} ${label}`, player: best.player, team: best.team, line: best.parts.filter(Boolean).join(" · ") });
      }
    }
    if (picks.length) out.push({ week, picks });
  }
  return out;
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
  const out = [];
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
      if (!prev || value > prev.value) best[k] = { value, player: top.player, team: top.team, when };
    }
  });
  return out;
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
    for (let i = 0; i < items.length; i += 10) {
      const batch = items.slice(i, i + 10);
      try {
        // Discord only accepts http(s) links in an embed (a copy opened from a file has none).
        await discordSend(url, batch.map((item) => {
          const e = { color, ...item.embed };
          const web = (u) => /^https?:\/\//.test(u || "");
          if (!web(e.url)) delete e.url;
          if (e.author && !web(e.author.icon_url)) delete e.author.icon_url;
          if (e.thumbnail && !web(e.thumbnail.url)) delete e.thumbnail;
          return e;
        }));
        const fresh = discordConfig() || cfg;
        fresh.sent[type] = [...(fresh.sent[type] || []), ...batch.map((b) => b.key)];
        discordSaveConfig(fresh);
        Object.assign(cfg, fresh);
        result.sent[type] = (result.sent[type] || 0) + batch.length;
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

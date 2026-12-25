// Overview "matchday" block, built from the logged box scores (officeData.games) and the schedule:
// - a scrolling score ticker for the most recent week that has results,
// - Game of the Week: next week's biggest matchup (best combined records), or, when nothing is scheduled after the
//   last results, last week's best game with its final score,
// - one preview pane per game that week (three at a time, PREV / NEXT),
// - Top Players: a tab per week with the AFC / NFC offensive and defensive player of the week.
// Uses teams.js / league-core.js / overview.js globals (overviewLogo, teamThemePalettes, playerPortrait ...).

let mdData = emptyOfficeData();
const mdNum = (v) => Number(v) || 0;
const mdNick = (teamId) => (teamName(teamId) || teamId).split(" ").pop();
const mdFmt = (v) => (Number.isInteger(v) ? v.toLocaleString("en-US") : v.toFixed(1));
const mdEl = (tag, className, text) => { const e = document.createElement(tag); if (className) e.className = className; if (text !== undefined) e.textContent = text; return e; };

// Fantasy-style weight of a stat line, used to rank performances.
function mdImpact(v) {
  return mdNum(v.passYds) * 0.04 + mdNum(v.passTd) * 4 - mdNum(v.int) * 2 +
    mdNum(v.rushYds) * 0.1 + mdNum(v.rushTd) * 6 + mdNum(v.recYds) * 0.1 + mdNum(v.recTd) * 6 + mdNum(v.rec) * 0.5 +
    mdNum(v.tackles) * 0.8 + mdNum(v.sacks) * 4 + mdNum(v.defInt) * 5 + mdNum(v.ff) * 3 + mdNum(v.fr) * 3 + mdNum(v.pd) + mdNum(v.defTd) * 6 +
    mdNum(v.fgm) * 3 + mdNum(v.xpm);
}

// "23/34 · 312 YDS · 3 TD" style lines: the one or two stat groups that mattered most.
function mdLines(v, perGame = 0) {
  const per = (n) => (perGame ? mdFmt(Math.round((n / perGame) * 10) / 10) : mdFmt(n));
  const groups = [
    { weight: mdNum(v.passYds) * 0.04 + mdNum(v.passTd) * 4, parts: [[v.passYds, perGame ? "PASS YDS/G" : "PASS YDS", true], [v.passTd, "TD"], [v.int, "INT"]], lead: !perGame && v.att ? `${v.cmp}/${v.att}` : "" },
    { weight: mdNum(v.rushYds) * 0.1 + mdNum(v.rushTd) * 6, parts: [[v.rushYds, perGame ? "RUSH YDS/G" : "RUSH YDS", true], [v.rushTd, "TD"]], lead: !perGame && v.rushAtt ? `${v.rushAtt} CAR` : "" },
    { weight: mdNum(v.recYds) * 0.1 + mdNum(v.recTd) * 6 + mdNum(v.rec) * 0.5, parts: [[v.rec, "REC"], [v.recYds, perGame ? "REC YDS/G" : "REC YDS", true], [v.recTd, "TD"]] },
    { weight: mdNum(v.tackles) * 0.8 + mdNum(v.sacks) * 4 + mdNum(v.defInt) * 5 + mdNum(v.ff) * 3, parts: [[v.tackles, "TKL"], [v.sacks, "SACK"], [v.defInt, "INT"], [v.ff, "FF"], [v.defTd, "TD"]] },
    { weight: mdNum(v.fgm) * 3 + mdNum(v.xpm), parts: [[v.fgm != null ? `${v.fgm}/${v.fga}` : null, "FG"], [v.fgLong, "LONG"]] }
  ].filter((g) => g.weight > 0).sort((a, b) => b.weight - a.weight).slice(0, 2);
  return groups.map((g) => [g.lead, ...g.parts.filter(([n]) => n !== null && n !== undefined && n !== 0 && n !== "0/0")
    .map(([n, label, perStat]) => `${typeof n === "number" ? (perStat ? per(n) : mdFmt(n)) : n} ${label}`)]
    .filter(Boolean).join(" · ")).filter(Boolean);
}

// Every player's line in one game: [{ name, team, values, impact }]
function mdGamePerformers(game) {
  const names = new Map();
  for (const lines of Object.values(game.players || {})) for (const l of lines || []) if (l.player) names.set(normalizePlayerName(l.player), l.player);
  return [...names.values()].map((name) => {
    const found = boxScoreStats(game, name);
    return found ? { name, team: found.team, values: found.values, impact: mdImpact(found.values) } : null;
  }).filter(Boolean);
}

const mdSide = (game, teamId) => game.teams.find((t) => t.team === teamId);
const mdResult = (game, teamId) => {
  const me = mdSide(game, teamId), them = game.teams.find((t) => t.team !== teamId);
  if (!me || !them) return "";
  const r = me.score > them.score ? "W" : me.score < them.score ? "L" : "T";
  return `${r} ${me.score}–${them.score} ${game.teams[0].team === teamId ? "@" : "vs"} ${them.team}`;
};

// Records: the saved standings when they're for this season, else counted from the box scores.
function mdRecords(data) {
  const out = {};
  for (const { id } of nflTeams) out[id] = { w: 0, l: 0, t: 0 };
  const saved = data.standings?.teams;
  if (saved && Object.keys(saved).length) {
    for (const [id, r] of Object.entries(saved)) if (out[id]) out[id] = { w: mdNum(r.w), l: mdNum(r.l), t: mdNum(r.t), streak: r.streak };
    return out;
  }
  for (const g of countedGames(data)) {
    if (g.week > 18 || g.teams.length !== 2) continue;
    const [a, b] = g.teams;
    if (!out[a.team] || !out[b.team]) continue;
    if (a.score === b.score) { out[a.team].t += 1; out[b.team].t += 1; }
    else { out[a.score > b.score ? a.team : b.team].w += 1; out[a.score > b.score ? b.team : a.team].l += 1; }
  }
  return out;
}
const mdRecordText = (r) => r ? `${r.w}-${r.l}${r.t ? `-${r.t}` : ""}` : "0-0";
const mdPct = (r) => { const n = r.w + r.l + r.t; return n ? (r.w + r.t / 2) / n : 0; };

// A team's best player this season (by total impact), with per-game numbers.
function mdTeamStar(data, teamId) {
  const totals = new Map();
  for (const game of countedGames(data)) {
    if (game.week > 18 || !game.teams.some((t) => t.team === teamId)) continue;
    for (const p of mdGamePerformers(game)) {
      if (p.team !== teamId) continue;
      const key = normalizePlayerName(p.name);
      const t = totals.get(key) || { name: p.name, team: teamId, values: {}, games: 0, impact: 0 };
      t.games += 1;
      t.impact += p.impact;
      for (const [k, v] of Object.entries(p.values)) t.values[k] = k === "fgLong" ? Math.max(t.values[k] || 0, v) : (t.values[k] || 0) + v;
      totals.set(key, t);
    }
  }
  return [...totals.values()].sort((a, b) => b.impact - a.impact)[0] || null;
}

function mdPlayerPhoto(name, teamId, className) {
  const found = findPlayerByName(mdData, name, teamId);
  const src = found ? profilePhotoSrc(playerProfile(found.player)) : "";
  const wrap = mdEl("span", className);
  if (src) {
    const img = document.createElement("img");
    img.src = src;
    img.alt = "";
    img.addEventListener("error", () => { img.remove(); wrap.append(overviewLogo(teamId)); wrap.classList.add("is-logo"); }, { once: true });
    wrap.append(img);
  } else { wrap.append(overviewLogo(teamId)); wrap.classList.add("is-logo"); }
  return wrap;
}
function mdPlayerName(name, teamId) {
  const found = findPlayerByName(mdData, name, teamId);
  if (!found) return mdEl("strong", "md-player-name", name);
  const a = mdEl("a", "md-player-name", name);
  a.href = profileUrl(found.player.id);
  return a;
}

// ---------- Ticker ----------
// Last week's scores; before any box scores are logged, the upcoming week's matchups (with records) instead.
function renderTicker(games, week, upcoming = null, records = null) {
  const box = document.querySelector("#md-ticker");
  if (!games.length && !upcoming?.slate?.length) { box.hidden = true; return; }
  box.hidden = false;
  const label = mdEl("span", "md-ticker-label");
  if (!games.length) {
    label.append(mdEl("b", "", upcoming.week > 18 ? "PLAYOFFS" : `WEEK ${upcoming.week}`), " MATCHUPS");
    const items = upcoming.slate.map((s) => {
      const a = mdEl("a", "md-tick");
      a.href = "schedule.html";
      a.title = `${teamName(s.away)} at ${teamName(s.home)}`;
      [s.away, s.home].forEach((id, i) => {
        if (i) a.append(mdEl("span", "md-tick-at", "@"));
        const side = mdEl("span", "md-tick-team is-winner");
        side.append(overviewLogo(id), mdEl("span", "md-tick-code", id), mdEl("b", "md-tick-score md-tick-record", mdRecordText(records?.[id])));
        a.append(side);
      });
      return a;
    });
    return mdFillTicker(box, label, items);
  }
  label.append(mdEl("b", "", week > 18 ? "PLAYOFFS" : `WEEK ${week}`), " SCORES");
  const items = games.map((g) => {
    const a = mdEl("a", "md-tick");
    a.href = `boxscore.html?id=${encodeURIComponent(g.id)}`; // the game's box score
    a.title = `${teamName(g.teams[0].team)} ${g.teams[0].score}, ${teamName(g.teams[1].team)} ${g.teams[1].score}`;
    const top = Math.max(g.teams[0].score, g.teams[1].score);
    g.teams.forEach((t, i) => {
      if (i) a.append(mdEl("span", "md-tick-at", "@"));
      const side = mdEl("span", `md-tick-team${t.score === top && g.teams[0].score !== g.teams[1].score ? " is-winner" : ""}`);
      side.append(overviewLogo(t.team), mdEl("span", "md-tick-code", t.team));
      // The team's record as (W-L-T), from the standings or the box scores.
      const r = records?.[t.team];
      if (r) side.append(mdEl("span", "md-tick-rec", `(${r.w}-${r.l}-${r.t})`));
      side.append(mdEl("b", "md-tick-score", String(t.score)));
      a.append(side);
    });
    return a;
  });
  mdFillTicker(box, label, items);
}
function mdFillTicker(box, label, items) {
  const track = mdEl("div", "md-ticker-track");
  const run = mdEl("div", "md-ticker-run");
  run.append(...items);
  // A second copy makes the loop seamless; screen readers skip it.
  const copy = run.cloneNode(true);
  copy.setAttribute("aria-hidden", "true");
  copy.querySelectorAll("a").forEach((a) => { a.tabIndex = -1; });
  track.append(run, copy);
  track.style.setProperty("--md-ticker-time", `${Math.max(30, items.length * 5)}s`);
  const viewport = mdEl("div", "md-ticker-viewport");
  viewport.append(track);
  box.replaceChildren(label, viewport);
}

// ---------- Game of the Week ----------
// The season the Overview follows: the standings' season, else the latest season on the schedule.
function mdSeason(data) {
  if (data.standings?.season) return data.standings.season;
  const seasons = regularSchedule(data).map((s) => s.season).filter(Number.isInteger);
  return seasons.length ? Math.max(...seasons) : null;
}
// The Game of the Week is picked from the WHOLE week's slate using records from before the week (so it doesn't change,
// or vanish, once some of the week's games are played). Once it's played it shows as a final (recap) until the
// rest of the week is in.
function mdPickUpcoming(data, records, nextWeek) {
  const season = mdSeason(data);
  const slate = regularSchedule(data).filter((s) => s.week === nextWeek && (!season || !s.season || s.season === season));
  const weekGames = countedGames(data).filter((g) => g.week === nextWeek && g.teams?.length === 2);
  const played = new Set(weekGames.flatMap((g) => g.teams.map((t) => t.team)));
  const open = slate.filter((s) => !played.has(s.away) && !played.has(s.home));
  if (!open.length) return null;
  // Records before this week, from the box scores of earlier weeks (saved standings may or may not include this week).
  const before = {};
  for (const { id } of nflTeams) before[id] = { w: 0, l: 0, t: 0 };
  for (const g of countedGames(data)) {
    if (!(g.week < nextWeek) || g.week > 18 || g.teams?.length !== 2 || (season && g.season && g.season !== season)) continue;
    const [a, b] = g.teams;
    if (!before[a.team] || !before[b.team]) continue;
    if (a.score === b.score) { before[a.team].t += 1; before[b.team].t += 1; }
    else { before[a.score > b.score ? a.team : b.team].w += 1; before[a.score > b.score ? b.team : a.team].l += 1; }
  }
  const score = (s) => mdPct(before[s.away]) + mdPct(before[s.home]) - Math.abs(mdPct(before[s.away]) - mdPct(before[s.home])) * 0.5;
  const pick = [...slate].sort((a, b) => score(b) - score(a) || String(a.away).localeCompare(String(b.away)))[0];
  const game = weekGames.find((g) => g.teams.some((t) => t.team === pick.away) && g.teams.some((t) => t.team === pick.home));
  if (game) return { kind: "final", week: nextWeek, game, away: game.teams[0].team, home: game.teams[1].team, date: game.date, weekOpen: open.length };
  return { kind: "upcoming", week: nextWeek, away: pick.away, home: pick.home, date: pick.date, time: pick.time, slate: open.length };
}
function mdPickFinal(games, week) {
  if (!games.length) return null;
  const score = (g) => {
    const [a, b] = g.teams;
    const before = g.standingsBefore || {};
    const pct = (id) => mdPct(before[id] || { w: 0, l: 0, t: 0 });
    return (pct(a.team) + pct(b.team)) * 10 + (a.score + b.score) * 0.15 - Math.abs(a.score - b.score) * 0.6;
  };
  const game = [...games].sort((x, y) => score(y) - score(x))[0];
  return { kind: "final", week, game, away: game.teams[0].team, home: game.teams[1].team, date: game.date };
}

function mdTeamPanel(teamId, record, featured, side) {
  const panel = mdEl("div", `md-gotw-side is-${side}`);
  const [base, accent] = teamThemePalettes[teamId] || ["#0c2b50", "#8fd0ff"];
  panel.style.setProperty("--md-team", base);
  panel.style.setProperty("--md-accent", accent);
  const photo = featured ? mdPlayerPhoto(featured.name, teamId, "md-gotw-photo") : mdEl("span", "md-gotw-photo is-logo");
  if (!featured) photo.append(overviewLogo(teamId));
  const name = mdEl("div", "md-gotw-name");
  if (featured) {
    const side = mdOffImpact(featured.values) >= mdDefImpact(featured.values) ? "offense" : "defense";
    name.append(mdEl("span", "md-gotw-pos", mdPosition(featured.name, teamId, featured.values, side)));
    const link = mdPlayerName(featured.name, teamId);
    link.textContent = featured.name.toUpperCase();
    link.title = featured.name;
    link.classList.add("md-fit-name");
    name.append(link);
    const lines = mdLines(featured.values, featured.games || 0);
    if (lines.length) name.append(mdEl("span", "md-gotw-line", lines[0]));
    if (featured.games) name.append(mdEl("span", "md-gotw-sub", "Season averages"));
  }
  const team = mdEl("a", "md-gotw-team");
  team.href = `team.html?team=${encodeURIComponent(teamId)}`;
  team.append(overviewLogo(teamId), mdEl("b", "", teamId), mdEl("span", "", record));
  panel.append(photo, name, team);
  return panel;
}

function renderGameOfWeek(pick, records) {
  const box = document.querySelector("#md-gotw");
  if (!pick) { box.hidden = true; return; }
  box.hidden = false;
  const final = pick.kind === "final";
  const g = pick.game;
  // Featured players: the top performer in the game (final) or each team's season star (upcoming).
  const perf = final ? mdGamePerformers(g) : [];
  const star = (teamId) => final
    ? perf.filter((p) => p.team === teamId).sort((a, b) => b.impact - a.impact)[0] || null
    : mdTeamStar(mdData, teamId);
  // No dates: the league's streams don't happen on the scheduled game dates.

  // Centered heading: "WEEK 18 | GAME OF THE WEEK", with the status underneath.
  const head = mdEl("div", "md-gotw-head");
  const title = mdEl("strong", "md-gotw-title");
  title.append(mdEl("span", "md-gotw-week", pick.week > 18 ? "PLAYOFFS" : `WEEK ${pick.week}`), mdEl("span", "md-gotw-divider", "|"), mdEl("span", "", "GAME OF THE WEEK"));
  head.append(title, mdEl("span", "md-gotw-date", final ? "FINAL" : `${pick.slate} GAME${pick.slate === 1 ? "" : "S"} THIS WEEK`));
  const center = mdEl("div", "md-gotw-vs");
  if (final) {
    const [a, b] = g.teams;
    center.append(mdEl("strong", "md-gotw-score", `${a.score}–${b.score}`), mdEl("span", "", `${pick.away} @ ${pick.home} · FINAL`));
  } else center.append(mdEl("strong", "md-gotw-vs-text", "VS"), mdEl("span", "", `${pick.away} @ ${pick.home}`));
  const previewButton = mdEl("button", "md-gotw-preview", final ? "GAME RECAP" : "PREVIEW");
  previewButton.type = "button";
  previewButton.addEventListener("click", () => openGamePreview({ away: pick.away, home: pick.home, game: final ? g : null }, pick.week));
  center.append(previewButton);
  const stage = mdEl("div", "md-gotw-stage");
  stage.append(
    mdTeamPanel(pick.away, mdRecordText(records[pick.away]), star(pick.away), "away"),
    center,
    mdTeamPanel(pick.home, mdRecordText(records[pick.home]), star(pick.home), "home")
  );
  // Little storyline strip under the matchup.
  const notes = [];
  for (const id of [pick.away, pick.home]) {
    const r = records[id];
    if (r?.streak && /^W[3-9]|^W\d\d/.test(r.streak)) notes.push(`${teamName(id)} have won ${r.streak.slice(1)} straight`);
  }
  if (final) {
    const [a, b] = g.teams;
    const margin = Math.abs(a.score - b.score);
    if (margin <= 3) notes.push(`Decided by ${margin === 0 ? "a tie" : `${margin} point${margin === 1 ? "" : "s"}`}`);
    const top = perf.sort((x, y) => y.impact - x.impact)[0];
    if (top) notes.push(`${top.name}: ${mdLines(top.values)[0] || ""}`);
  } else {
    for (const id of [pick.away, pick.home]) notes.push(`${mdNick(id)} ${mdRecordText(records[id])}`);
  }
  const strip = mdEl("div", "md-gotw-notes");
  for (const n of notes) strip.append(mdEl("span", "", n.toUpperCase()));
  box.replaceChildren(head, stage, strip);
  mdFitTopNames();
  box.querySelectorAll(".md-gotw-name").forEach((el) => mdFitObserver?.observe(el));
  box.style.setProperty("--md-away", (teamThemePalettes[pick.away] || ["#0c2b50"])[0]);
  box.style.setProperty("--md-home", (teamThemePalettes[pick.home] || ["#0c2b50"])[0]);
}

// ---------- This week's games: one preview pane per game, three at a time ----------
// The same week as the Game of the Week: scheduled games (with the score once it's logged) or, with no schedule,
// the logged results.
function mdWeekSlate(data, pick, games) {
  if (!pick) return [];
  const season = mdSeason(data);
  const results = games.filter((g) => g.week === pick.week);
  const resultFor = (away, home) => results.find((g) => g.teams.some((t) => t.team === away) && g.teams.some((t) => t.team === home));
  const sched = regularSchedule(data).filter((s) => s.week === pick.week && (!season || !s.season || s.season === season));
  const slate = sched.length
    ? sched.map((s) => ({ away: s.away, home: s.home, game: resultFor(s.away, s.home) || null, sched: s }))
    : results.map((g) => ({ away: g.teams[0].team, home: g.teams[1].team, game: g }));
  for (const g of results) if (!slate.some((s) => s.game === g)) slate.push({ away: g.teams[0].team, home: g.teams[1].team, game: g });
  const featured = (s) => (s.away === pick.away && s.home === pick.home) || (s.away === pick.home && s.home === pick.away);
  return [...slate.filter(featured), ...slate.filter((s) => !featured(s))].map((s) => ({ ...s, featured: featured(s) }));
}

function mdSlatePane(item, records) {
  const pane = mdEl("article", `md-slate-pane${item.featured ? " is-featured" : ""}`);
  pane.style.setProperty("--md-away", (teamThemePalettes[item.away] || ["#0c2b50"])[0]);
  pane.style.setProperty("--md-home", (teamThemePalettes[item.home] || ["#0c2b50"])[0]);
  const g = item.game;
  const scoreOf = (id) => g ? g.teams.find((t) => t.team === id)?.score : null;
  const top = g ? Math.max(...g.teams.map((t) => t.score)) : null;
  const tied = g && g.teams[0].score === g.teams[1].score;
  // The tag opens the game preview (or recap, once it's been played).
  const tag = mdEl("button", "md-slate-tag", g ? "FINAL" : "PREVIEW");
  tag.type = "button";
  tag.title = g ? `${item.away} @ ${item.home}: game recap` : `${item.away} @ ${item.home}: game preview`;
  tag.addEventListener("click", () => openGamePreview(item, mdCurrentWeek));
  pane.append(tag);
  const rows = mdEl("div", "md-slate-rows");
  for (const [id, where] of [[item.away, "AWAY"], [item.home, "HOME"]]) {
    const row = mdEl("a", `md-slate-team${g && !tied && scoreOf(id) === top ? " is-winner" : ""}`);
    row.href = `team.html?team=${encodeURIComponent(id)}`;
    const name = mdEl("span", "md-slate-name");
    name.append(mdEl("b", "", teamName(id) || id), mdEl("small", "", `${where} · ${mdRecordText(records[id])}`));
    row.append(overviewLogo(id), name, mdEl("strong", "md-slate-score", g ? String(scoreOf(id)) : ""));
    rows.append(row);
  }
  pane.append(rows);
  let note = "";
  if (g) {
    const best = mdGamePerformers(g).sort((a, b) => b.impact - a.impact)[0];
    if (best) note = `${best.name}: ${mdLines(best.values)[0] || ""}`;
  } else {
    const stars = [item.away, item.home].map((id) => mdTeamStar(mdData, id)).filter(Boolean);
    if (stars.length) note = `Players to watch: ${stars.map((p) => `${p.name} (${p.team})`).join(", ")}`;
  }
  if (note) pane.append(mdEl("p", "md-slate-note", note));
  return pane;
}
let mdCurrentWeek = null;

function renderWeekSlate(slate, pick, records) {
  mdCurrentWeek = pick?.week ?? null;
  const box = document.querySelector("#md-slate");
  box.hidden = false;
  if (!slate.length) {
    const head = mdEl("div", "md-slate-head");
    head.append(mdEl("h3", "md-best-title", `${(pick?.week ?? 1) > 18 ? "Playoffs" : `Week ${pick?.week ?? 1}`} Games`));
    box.replaceChildren(head, mdEl("p", "md-empty-note", pick ? "No other games this week." : "No games scheduled yet. Each game gets a preview card here once the schedule is imported."));
    return;
  }
  const head = mdEl("div", "md-slate-head");
  head.append(mdEl("h3", "md-best-title", `${pick.week > 18 ? "Playoffs" : `Week ${pick.week}`} Games`));
  const prev = mdEl("button", "md-slate-nav", "PREV");
  const next = mdEl("button", "md-slate-nav", "NEXT");
  prev.type = next.type = "button";
  prev.setAttribute("aria-label", "Previous games");
  next.setAttribute("aria-label", "Next games");
  const viewport = mdEl("div", "md-slate-viewport");
  const track = mdEl("div", "md-slate-track");
  track.append(...slate.map((item) => mdSlatePane(item, records)));
  viewport.append(track);
  // Pages of whole panes (3 on desktop, fewer on narrow screens; set in CSS with --md-per).
  let page = 0;
  const perPage = () => Math.max(1, Number(getComputedStyle(viewport).getPropertyValue("--md-per")) || 3);
  const update = () => {
    const per = perPage();
    const pages = Math.max(1, Math.ceil(slate.length / per));
    page = Math.min(page, pages - 1);
    const pane = track.children[page * per];
    track.style.transform = pane ? `translateX(${-pane.offsetLeft}px)` : "";
    prev.disabled = page === 0;
    next.disabled = page >= pages - 1;
    pager.hidden = pages === 1;
    // One dot per page; rebuilt when the page count changes with the screen width.
    if (dots.children.length !== pages) {
      dots.replaceChildren(...Array.from({ length: pages }, (_, i) => {
        const dot = mdEl("button", "md-top-dot");
        dot.type = "button";
        dot.setAttribute("aria-label", `Games page ${i + 1} of ${pages}`);
        dot.addEventListener("click", () => { page = i; update(); });
        return dot;
      }));
    }
    [...dots.children].forEach((dot, i) => {
      dot.classList.toggle("is-active", i === page);
      if (i === page) dot.setAttribute("aria-current", "true"); else dot.removeAttribute("aria-current");
    });
  };
  // PREV · one dot per page · NEXT along the bottom, like Top Players.
  const dots = mdEl("div", "md-top-dots");
  dots.setAttribute("aria-label", "Pages");
  const pager = mdEl("div", "md-top-pager");
  pager.append(prev, dots, next);
  prev.addEventListener("click", () => { page -= 1; update(); });
  next.addEventListener("click", () => { page += 1; update(); });
  box.replaceChildren(head, viewport, pager);
  update();
  box._mdResize?.disconnect();
  box._mdResize = new ResizeObserver(update);
  box._mdResize.observe(viewport);
}

// ---------- Scoreboard (right of the Game of the Week): every game of the week + teams on bye ----------
let mdBoardWeek = null;
function renderScoreboard(data, pick, games, records) {
  const box = document.querySelector("#md-board");
  if (!box) return;
  if (!pick) { box.hidden = true; return; }
  box.hidden = false;
  const thisWeek = pick.week;
  const lastWeek = thisWeek > 1 ? thisWeek - 1 : null;
  if (mdBoardWeek !== thisWeek && mdBoardWeek !== lastWeek) mdBoardWeek = thisWeek;
  const week = mdBoardWeek;
  const label = (w) => (w > 18 ? mdWeekName(w).replace(/\B\w+/g, (m) => m.toLowerCase()) : `Week ${w}`);
  const head = mdEl("div", "md-board-head");
  head.append(mdEl("h3", "md-board-title", "Scoreboard"));
  const toggle = mdEl("div", "md-board-toggle");
  toggle.setAttribute("role", "tablist");
  for (const [w, text] of [[lastWeek, lastWeek ? label(lastWeek) : ""], [thisWeek, `${label(thisWeek)}${pick.kind === "upcoming" || pick.weekOpen ? " · This week" : ""}`]]) {
    if (!w) continue;
    const b = mdEl("button", `md-board-tab${w === week ? " is-active" : ""}`, text);
    b.type = "button";
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", String(w === week));
    b.addEventListener("click", () => { mdBoardWeek = w; renderScoreboard(data, pick, games, records); });
    toggle.append(b);
  }
  head.append(toggle);
  const slate = mdWeekSlate(data, week === thisWeek ? pick : { week, away: "", home: "" }, games);
  // ESPN-style: a date heading when the games have dates, then each game as two team rows (logo, nickname, score or
  // record) with the status on the right: FINAL, or the time slot and streamer (TBD when not set yet).
  const list = mdEl("ol", "md-board-list");
  const dayOf = (item) => item.game?.date || item.sched?.date || "";
  const dayText = (d) => { const t = new Date(`${d}T12:00:00`); return Number.isNaN(t.getTime()) ? "" : t.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" }); };
  // Games still to be played first (so members see them without scrolling), then the finals; by date within each.
  const byDay = (a, b) => (dayOf(a) || "9").localeCompare(dayOf(b) || "9") || (b.featured - a.featured);
  const ordered = [...slate.filter((x) => !x.game).sort(byDay), ...slate.filter((x) => x.game).sort(byDay)];
  let lastDay = null;
  for (const item of ordered) {
    const d = slate.some(dayOf) ? dayOf(item) : null;
    if (d !== null && d !== lastDay) { list.append(mdEl("li", "md-board-day", d ? dayText(d) : "Date TBD")); lastDay = d; }
    const g = item.game;
    const li = mdEl("li", `md-board-game${item.featured ? " is-featured" : ""}${g ? " is-final" : ""}`);
    li.title = item.featured ? "Game of the Week" : "";
    const scoreOf = (id) => g?.teams.find((t) => t.team === id)?.score;
    const winner = g && g.teams[0].score !== g.teams[1].score ? (g.teams[0].score > g.teams[1].score ? g.teams[0].team : g.teams[1].team) : null;
    const teams = mdEl("div", "md-board-teams");
    for (const id of [item.away, item.home]) {
      const a = mdEl("a", `md-board-team${winner === id ? " is-winner" : ""}${winner && winner !== id ? " is-loser" : ""}`);
      a.href = `team.html?team=${encodeURIComponent(id)}`;
      a.title = `${teamName(id)} (${mdRecordText(records[id])})`;
      // The team's record next to its name; the score on the right once it's final.
      const who = mdEl("span", "md-board-who");
      who.append(mdEl("b", "md-board-name", mdNick(id)), mdEl("small", "md-board-rec", mdRecordText(records[id])));
      a.append(overviewLogo(id), who, mdEl("span", "md-board-num", g ? String(scoreOf(id)) : ""));
      const arrow = mdEl("span", "md-board-arrow", winner === id ? "◀" : "");
      arrow.setAttribute("aria-hidden", "true");
      a.append(arrow);
      teams.append(a);
    }
    const status = mdEl("div", "md-board-status");
    if (g) {
      status.append(mdEl("strong", "md-board-final", "FINAL"));
      // Logged with a box score (team or player stats): a link straight to it.
      if (Object.keys(g.teamStats || {}).length || Object.keys(g.players || {}).length) {
        const boxLink = mdEl("a", "md-board-box", "Box Score");
        boxLink.href = `boxscore.html?id=${encodeURIComponent(g.id)}`;
        boxLink.title = `${teamName(item.away)} at ${teamName(item.home)}: box score`;
        status.append(boxLink);
      }
    } else {
      status.append(mdEl("strong", "md-board-time", item.sched?.time || "TBD"), mdEl("span", "md-board-streamer", item.sched?.streamer ? `🎥 ${item.sched.streamer}` : "Streamer TBD"));
    }
    li.append(teams, status);
    list.append(li);
  }
  if (!slate.length) list.append(mdEl("li", "md-board-empty", "No games scheduled."));
  // Teams with no game this week (only when the week has games).
  const playing = new Set(slate.flatMap((s) => [s.away, s.home]));
  const byes = slate.length && week <= 18 ? nflTeams.map(({ id }) => id).filter((id) => !playing.has(id)) : [];
  const parts = [head, list];
  if (byes.length) {
    const bye = mdEl("div", "md-board-byes");
    bye.append(mdEl("span", "md-board-bye-label", "BYE"));
    const teams = mdEl("div", "md-board-bye-teams");
    for (const id of byes) {
      const a = mdEl("a", "md-board-bye-team");
      a.href = `team.html?team=${encodeURIComponent(id)}`;
      a.title = `${teamName(id)} (${mdRecordText(records[id])})`;
      a.append(overviewLogo(id), mdEl("b", "", id));
      teams.append(a);
    }
    bye.append(teams);
    parts.push(bye);
  }
  box.replaceChildren(...parts);
  mdBoardFit(list);
}
// The scoreboard shows 5 games (plus any date headings between them); the rest scroll.
const mdBoardShown = 5;
function mdBoardFit(list) {
  const fit = () => {
    if (!list.isConnected) return;
    const games = list.querySelectorAll(".md-board-game");
    list.style.removeProperty("--md-board-max");
    if (games.length <= mdBoardShown) return;
    const last = games[mdBoardShown - 1];
    const h = last.getBoundingClientRect().bottom - list.getBoundingClientRect().top;
    if (h > 0) list.style.setProperty("--md-board-max", `${Math.ceil(h)}px`);
  };
  requestAnimationFrame(fit);
  if (!mdBoardFit.watching) { mdBoardFit.watching = true; window.addEventListener("resize", () => { const l = document.querySelector(".md-board-list"); if (l) mdBoardFit(l); }); }
}

// ---------- Top Players: one tab per week; AFC / NFC offense and defense player of the week ----------
const mdConference = (teamId) => nflDivisions.find((d) => d.teams.includes(teamId))?.conference || "";
const mdWeekName = (week) => ({ 19: "WILD CARD", 20: "DIVISIONAL", 21: "CONF. CHAMPIONSHIP", 22: "SUPER BOWL" })[week] || `WEEK ${week}`;
const mdOffImpact = potwOffScore; // league-core.js: one formula for Top Players and profile awards
const mdDefImpact = potwDefScore;

// "J.COOK III"
function mdShortName(name) {
  const parts = String(name).trim().split(/\s+/);
  return (parts.length > 1 ? `${parts[0][0]}.${parts.slice(1).join(" ")}` : parts[0]).toUpperCase();
}
function mdPosition(name, teamId, values, side) {
  const found = findPlayerByName(mdData, name, teamId);
  const pos = found ? (found.source === "sheet" ? playerDisplayPosition(found.player) : found.player.position) : "";
  if (pos) return String(pos).toUpperCase();
  if (side === "defense") return "DEF";
  if (values.att) return "QB";
  return mdNum(values.rushYds) > mdNum(values.recYds) ? "HB" : "WR";
}
// Full comma-separated line, e.g. "25 CAR, 206 RUSH YDS, 8.2 RUSH AVG, 2 RUSH TD, 4 REC, 14 REC YDS".
const mdFullLine = (v, side) => potwStatLine(v, side); // league-core.js

function mdTopPlayers(weekGames) { return potwPicks(weekGames, mdData); } // league-core.js

function mdTopCard({ conf, side, player }) {
  const card = mdEl("article", `md-top-card is-${conf.toLowerCase()}`);
  card.append(mdEl("h4", "md-top-label", `${conf} ${side.toUpperCase()}`));
  const body = mdEl("div", "md-top-body");
  const art = mdEl("div", "md-top-art");
  const confLogo = document.createElement("img");
  confLogo.className = "md-top-conf";
  confLogo.src = `assets/${conf.toLowerCase()}.png`;
  confLogo.alt = "";
  art.append(confLogo);
  const info = mdEl("div", "md-top-info");
  if (!player) {
    info.append(mdEl("p", "md-top-empty", "No stats logged"));
    body.append(art, info);
    card.append(body);
    return card;
  }
  const found = findPlayerByName(mdData, player.name, player.team);
  const src = found ? profilePhotoSrc(playerProfile(found.player)) : "";
  if (src) {
    const img = document.createElement("img");
    img.className = "md-top-photo";
    img.src = src;
    img.alt = "";
    img.addEventListener("error", () => img.remove(), { once: true });
    art.append(img);
  }
  const top = mdEl("div", "md-top-head");
  const who = mdEl("div", "md-top-who");
  who.append(mdEl("span", "md-top-pos", mdPosition(player.name, player.team, player.values, side)));
  const name = mdPlayerName(player.name, player.team);
  name.classList.add("md-top-name");
  name.textContent = player.name.toUpperCase();
  name.title = player.name;
  who.append(name);
  const team = mdEl("a", "md-top-team");
  team.href = `team.html?team=${encodeURIComponent(player.team)}`;
  team.title = teamName(player.team);
  team.append(overviewLogo(player.team));
  top.append(who, team);
  // Each stat stays on one line; the list wraps between stats.
  const stats = mdEl("p", "md-top-stats");
  mdFullLine(player.values, side).split(", ").forEach((part, i, all) => stats.append(mdEl("span", "", i < all.length - 1 ? `${part},` : part), i < all.length - 1 ? " " : ""));
  info.append(top, stats);
  body.append(art, info);
  card.append(body);
  return card;
}

// Full names on one line: shrink each name's text until it fits its card (never below 12px).
function mdFitTopNames() {
  for (const el of document.querySelectorAll(".md-top-name, .md-fit-name")) {
    el.style.fontSize = "";
    let size = parseFloat(getComputedStyle(el).fontSize);
    while (el.scrollWidth > el.clientWidth + 1 && size > 12) {
      size -= 1;
      el.style.fontSize = `${size}px`;
    }
  }
}
// Refit whenever the cards change width (window resize, sidebar collapse) and once the web font loads.
const mdFitObserver = typeof ResizeObserver === "function" ? new ResizeObserver(() => requestAnimationFrame(mdFitTopNames)) : null;
document.fonts?.ready.then(mdFitTopNames);

let mdTopWeek = null;
function renderWeeksBest(games, emptyWeek = 1) {
  const box = document.querySelector("#md-best");
  const weeks = [...new Set(games.map((g) => g.week))].sort((a, b) => a - b);
  if (!weeks.length) { // no box scores yet: the four award cards, each "No stats logged"
    box.hidden = false;
    const head = mdEl("div", "md-slate-head md-top-head-row");
    head.append(mdEl("h3", "md-best-title md-top-title", `Top Players: ${mdWeekName(emptyWeek).replace(/\B\w+/g, (m) => m.toLowerCase())}`));
    const grid = mdEl("div", "md-top-grid");
    grid.append(...mdTopPlayers([]).map(mdTopCard));
    // The description goes behind a ? bubble next to the heading (help-bubbles.js).
    const note = mdEl("p", "section-subtitle", "The week's top offensive and defensive players show here once box scores are logged.");
    head.append(note);
    box.replaceChildren(head, grid);
    globalThis.addHelpBubble?.(note);
    return;
  }
  box.hidden = false;
  if (!weeks.includes(mdTopWeek)) mdTopWeek = weeks[weeks.length - 1];
  // Heading, then the cards, then PREV / one dot per week / NEXT.
  const at = weeks.indexOf(mdTopWeek);
  const go = (w) => { mdTopWeek = w; renderWeeksBest(games); box.querySelector(`.md-top-dot[data-week="${w}"], .md-slate-nav:not(:disabled)`)?.focus({ preventScroll: true }); };
  const head = mdEl("div", "md-slate-head md-top-head-row");
  head.append(mdEl("h3", "md-best-title md-top-title", `Top Players: ${mdWeekName(mdTopWeek).replace(/\B\w+/g, (m) => m.toLowerCase())}`));
  const prev = mdEl("button", "md-slate-nav", "PREV");
  const next = mdEl("button", "md-slate-nav", "NEXT");
  prev.type = next.type = "button";
  prev.setAttribute("aria-label", "Previous week");
  next.setAttribute("aria-label", "Next week");
  prev.disabled = at <= 0;
  next.disabled = at >= weeks.length - 1;
  prev.addEventListener("click", () => go(weeks[at - 1]));
  next.addEventListener("click", () => go(weeks[at + 1]));
  const grid = mdEl("div", "md-top-grid");
  grid.setAttribute("aria-live", "polite");
  grid.append(...mdTopPlayers(games.filter((g) => g.week === mdTopWeek)).map(mdTopCard));
  const dots = mdEl("div", "md-top-dots");
  dots.setAttribute("aria-label", "Weeks");
  for (const w of weeks) {
    const dot = mdEl("button", `md-top-dot${w === mdTopWeek ? " is-active" : ""}`);
    dot.type = "button";
    dot.dataset.week = w;
    dot.title = mdWeekName(w).replace(/\B\w+/g, (m) => m.toLowerCase());
    dot.setAttribute("aria-label", dot.title);
    if (w === mdTopWeek) dot.setAttribute("aria-current", "true");
    dot.addEventListener("click", () => go(w));
    dots.append(dot);
  }
  // PREV · dots · NEXT along the bottom.
  const pager = mdEl("div", "md-top-pager");
  pager.hidden = weeks.length === 1;
  pager.append(prev, dots, next);
  box.replaceChildren(head, grid, pager);
  mdFitTopNames();
  mdFitObserver?.disconnect();
  document.querySelectorAll(".md-gotw-name").forEach((el) => mdFitObserver?.observe(el));
  grid.querySelectorAll(".md-top-who").forEach((el) => mdFitObserver?.observe(el));
}

function renderMatchday() {
  const section = document.querySelector("#matchday");
  if (!section) return;
  let data;
  try { data = readStoredOffice() || emptyOfficeData(); } catch { data = emptyOfficeData(); }
  mdData = data;
  const games = countedGames(data).filter((g) => g.teams?.length === 2 && g.week != null);
  const records = mdRecords(data);
  // No box scores yet (start of a season): preview the first scheduled week. Scores and Top Players need box scores.
  const season = mdSeason(data);
  const scheduledWeeks = regularSchedule(data).filter((s) => !season || !s.season || s.season === season).map((s) => s.week);
  // The last week whose games are ALL logged. A week that's only partly scored stays the current week, so its
  // previews keep showing (with recaps for the games already played) until every scheduled game has a score.
  let week = games.length ? Math.max(...games.map((g) => g.week)) : (scheduledWeeks.length ? Math.min(...scheduledWeeks) - 1 : 0);
  const unplayedIn = (w) => {
    const played = new Set(games.filter((g) => g.week === w).flatMap((g) => g.teams.map((t) => t.team)));
    return regularSchedule(data).some((s) => s.week === w && (!season || !s.season || s.season === season) && !played.has(s.away) && !played.has(s.home));
  };
  while (games.length && week >= 1 && unplayedIn(week)) week -= 1;
  const lastWeek = games.filter((g) => g.week === week).sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id)));
  const pick = mdPickUpcoming(data, records, week + 1) || mdPickFinal(lastWeek, week);
  if (!pick) { renderMatchdayEmpty(games); return; }
  section.hidden = false;
  // The ticker shows the newest scores, including a week that's still being filled in.
  const scoreWeek = games.length ? Math.max(...games.map((g) => g.week)) : week;
  const tickerGames = scoreWeek === week ? lastWeek : games.filter((g) => g.week === scoreWeek).sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id)));
  renderTicker(tickerGames, scoreWeek, pick.kind === "upcoming" || pick.weekOpen ? { week: pick.week, slate: mdWeekSlate(data, pick, games) } : null, records);
  renderGameOfWeek(pick, records);
  renderWeekSlate(mdWeekSlate(data, pick, games).filter((item) => !item.featured), pick, records); // the Game of the Week has its own panel
  renderScoreboard(data, pick, games, records);
  // Top Players only covers finished weeks: a week in progress shows up once all its scores are in.
  renderWeeksBest(games.filter((g) => g.week <= week), week + 1);
}

// Nothing scheduled or played yet: the same panels, with placeholders that say what fills them.
function renderMatchdayEmpty(games) {
  document.querySelector("#matchday").hidden = false;
  const link = (href, text) => { const a = mdEl("a", "md-empty-link", text); a.href = href; return a; };
  // Ticker
  const ticker = document.querySelector("#md-ticker");
  ticker.hidden = false;
  const label = mdEl("span", "md-ticker-label");
  label.append(mdEl("b", "", "WEEK 1"), " MATCHUPS");
  const msg = mdEl("div", "md-ticker-viewport md-ticker-empty");
  msg.append("The schedule hasn't been set yet. ", link("admin-schedule.html", "Import it in Admin › Schedule Import"));
  ticker.replaceChildren(label, msg);
  // Game of the Week
  const gotw = document.querySelector("#md-gotw");
  gotw.hidden = false;
  gotw.style.removeProperty("--md-away");
  gotw.style.removeProperty("--md-home");
  const head = mdEl("div", "md-gotw-head");
  const title = mdEl("strong", "md-gotw-title");
  title.append(mdEl("span", "md-gotw-week", "WEEK 1"), mdEl("span", "md-gotw-divider", "|"), mdEl("span", "", "GAME OF THE WEEK"));
  head.append(title, mdEl("span", "md-gotw-date", "TO BE ANNOUNCED"));
  const tbd = (side) => {
    const panel = mdEl("div", `md-gotw-side is-${side} is-tbd`);
    const photo = mdEl("span", "md-gotw-photo is-logo");
    photo.append(mdEl("span", "leader-logo", "?"));
    const team = mdEl("span", "md-gotw-team");
    team.append(mdEl("b", "", "TBD"), mdEl("span", "", "0-0"));
    panel.append(photo, mdEl("div", "md-gotw-name"), team);
    return panel;
  };
  const center = mdEl("div", "md-gotw-vs");
  center.append(mdEl("strong", "md-gotw-vs-text", "VS"), mdEl("span", "", "TBD @ TBD"));
  const stage = mdEl("div", "md-gotw-stage");
  stage.append(tbd("away"), center, tbd("home"));
  const strip = mdEl("div", "md-gotw-notes");
  strip.append(mdEl("span", "", "PICKED FROM THE SCHEDULE ONCE IT'S IMPORTED"));
  gotw.replaceChildren(head, stage, strip);
  // Scoreboard
  const board = document.querySelector("#md-board");
  if (board) {
    board.hidden = false;
    const bhead = mdEl("div", "md-board-head");
    bhead.append(mdEl("h3", "md-board-title", "Scoreboard"));
    const toggle = mdEl("div", "md-board-toggle");
    const tab = mdEl("button", "md-board-tab is-active", "Week 1");
    tab.type = "button";
    tab.disabled = true;
    toggle.append(tab);
    bhead.append(toggle);
    const list = mdEl("ol", "md-board-list");
    const empty = mdEl("li", "md-board-empty", "No games scheduled yet. ");
    empty.append(link("admin-schedule.html", "Import the schedule"));
    list.append(empty);
    board.replaceChildren(bhead, list);
  }
  renderWeekSlate([], null, {});
  renderWeeksBest(games);
}

renderMatchday();
window.addEventListener("storage", (event) => { if (event.key === officeStorageKey) renderMatchday(); });


// ---------- Game preview pop-out (from a Week Games pane) ----------
// Both teams' last 5 games, head to head, and projected starters from each depth chart (falling back to the salary
// sheet by position): away defense vs home offense, with a switch for away offense vs home defense.
const mdOffenseSlots = [["QB", 1], ["HB", 1], ["WR", 3], ["TE", 1], ["LT", 1], ["LG", 1], ["C", 1], ["RG", 1], ["RT", 1]];
const mdDefenseSlots = [["LE", 1], ["DT", 2], ["RE", 1], ["SAM", 1], ["MIKE", 1], ["WILL", 1], ["CB", 2], ["FS", 1], ["SS", 1]];
const mdSlotFits = {
  QB: ["QB"], HB: ["HB", "RB"], WR: ["WR"], TE: ["TE"], LT: ["LT", "OT", "T", "OL"], RT: ["RT", "OT", "T", "OL"],
  LG: ["LG", "OG", "G", "IOL", "OL"], RG: ["RG", "OG", "G", "IOL", "OL"], C: ["C", "IOL", "OL"],
  LE: ["LE", "DE", "EDGE", "ED"], RE: ["RE", "DE", "EDGE", "ED"], DT: ["DT", "NT", "IDL", "DL"],
  SAM: ["SAM", "OLB", "LB"], MIKE: ["MIKE", "MLB", "ILB", "LB"], WILL: ["WILL", "OLB", "LB"],
  CB: ["CB", "DB"], FS: ["FS", "S", "SAF", "DB"], SS: ["SS", "S", "SAF", "DB"]
};

// [{ slot, label, player|null }] for one side of the ball.
function mdStarters(teamId, side) {
  const year = seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0];
  // Another team's depth chart is private: their starters are worked out from positions and cap hits instead.
  const chart = (typeof siteMaySeeDepthChart !== "function" || siteMaySeeDepthChart(teamId)) ? mdData.depthCharts?.[teamId]?.slots || {} : {};
  const roster = (mdData.teams[teamId]?.roster || []).filter((p) => isPlayerOnSeason(p, year) && !(isPracticeSquad(seasonEntry(p, year)) && !isPsElevated(seasonEntry(p, year))));
  const used = new Set();
  const rows = [];
  for (const [slot, count] of side === "offense" ? mdOffenseSlots : mdDefenseSlots) {
    for (let i = 0; i < count; i += 1) {
      let player = null;
      const id = (chart[slot] || [])[i];
      if (id) player = roster.find((p) => p.id === id) || null;
      if (!player) {
        // Not on the depth chart: the best fit by position, highest cap hit first.
        const fits = mdSlotFits[slot] || [slot];
        player = roster.filter((p) => !used.has(p.id) && fits.includes(String(seasonEntry(p, year).position || "").toUpperCase().split(/[\s/,-]+/)[0]))
          .sort((a, b) => fits.indexOf(String(seasonEntry(a, year).position).toUpperCase()) - fits.indexOf(String(seasonEntry(b, year).position).toUpperCase()) ||
            capHitFor(seasonEntry(b, year)) - capHitFor(seasonEntry(a, year)))[0] || null;
      }
      if (player) used.add(player.id);
      rows.push({ slot, label: count > 1 ? `${depthSlotLabel(slot)}${i + 1}` : depthSlotLabel(slot), player, fromChart: Boolean(id && player && player.id === id) });
    }
  }
  return rows;
}

// A team's most recent games (box scores) before a week: [{ game, me, them, home }]
function mdRecentGames(teamId, beforeWeek, limit = 5) {
  return countedGames(mdData).filter((g) => g.teams?.length === 2 && g.teams.some((t) => t.team === teamId) && (beforeWeek == null || (g.week ?? 0) < beforeWeek))
    .sort((a, b) => (b.week ?? 0) - (a.week ?? 0) || String(b.date).localeCompare(String(a.date))).slice(0, limit)
    .map((g) => ({ game: g, me: g.teams.find((t) => t.team === teamId), them: g.teams.find((t) => t.team !== teamId), home: g.teams[1].team === teamId }));
}

function mdPreviewTeamCard(teamId, records, beforeWeek) {
  const [base] = teamThemePalettes[teamId] || ["#0c2b50"];
  const card = mdEl("section", "mdp-team");
  card.style.setProperty("--mdp-team", base);
  const head = mdEl("div", "mdp-team-head");
  const name = mdEl("a", "mdp-team-name");
  name.href = `team.html?team=${encodeURIComponent(teamId)}`;
  name.append(overviewLogo(teamId), mdEl("b", "", (teamName(teamId) || teamId).toUpperCase()));
  head.append(name, mdEl("strong", "mdp-team-record", mdRecordText(records[teamId])));
  card.append(head);
  const recent = mdRecentGames(teamId, beforeWeek);
  if (!recent.length) card.append(mdEl("p", "mdp-muted", "No games played yet."));
  else {
    card.append(mdEl("p", "mdp-sub", `Last ${recent.length} game${recent.length === 1 ? "" : "s"}`));
    const list = mdEl("ol", "mdp-recent");
    for (const r of recent) {
      const result = r.me.score > r.them.score ? "W" : r.me.score < r.them.score ? "L" : "T";
      const li = mdEl("li");
      li.append(mdEl("b", `mdp-result is-${result.toLowerCase()}`, result), mdEl("span", "", `${r.me.score}–${r.them.score} ${r.home ? "vs" : "@"} ${r.them.team}`),
        mdEl("small", "", r.game.week ? (r.game.week > 18 ? mdWeekName(r.game.week) : `Week ${r.game.week}`) : ""));
      list.append(li);
    }
    card.append(list);
  }
  return card;
}

function mdHeadToHead(away, home, beforeWeek) {
  const all = (typeof archivedGames === "function" ? archivedGames(mdData) : [])
    .filter((g) => [g.away, g.home].includes(away) && [g.away, g.home].includes(home) && Number.isFinite(g.awayScore) && Number.isFinite(g.homeScore));
  const wins = { [away]: 0, [home]: 0 }, playoff = { [away]: 0, [home]: 0 };
  for (const g of all) {
    if (g.awayScore === g.homeScore) continue;
    const w = g.awayScore > g.homeScore ? g.away : g.home;
    wins[w] += 1;
    if (g.week > 18) playoff[w] += 1;
  }
  const leads = (r) => r[away] === r[home] ? (r[away] ? `Tied ${r[away]}–${r[home]}` : "No games yet") : r[away] > r[home] ? `${away} leads ${r[away]}–${r[home]}` : `${home} leads ${r[home]}–${r[away]}`;
  const season = mdSeason(mdData);
  const thisSeason = all.filter((g) => (!season || g.season === season) && (beforeWeek == null || (g.week ?? 0) < beforeWeek));
  const last = [...all].sort((a, b) => (b.season - a.season) || ((b.week ?? 0) - (a.week ?? 0)))[0];
  const box = mdEl("section", "mdp-card mdp-h2h");
  box.append(mdEl("h3", "", "HEAD TO HEAD"));
  const dl = mdEl("dl");
  const row = (k, v) => dl.append(mdEl("dt", "", k), mdEl("dd", "", v));
  row("All-time", leads(wins));
  row("Playoffs", playoff[away] + playoff[home] ? leads(playoff) : "No playoff meetings");
  row("This season", thisSeason.length ? thisSeason.map((g) => `${g.away} ${g.awayScore} @ ${g.home} ${g.homeScore}`).join(" · ") : "First meeting");
  row("Last meeting", last ? `${last.season}${last.week ? ` Week ${last.week}` : ""}: ${last.away} ${last.awayScore} @ ${last.home} ${last.homeScore}` : "—");
  box.append(dl);
  return box;
}

// ---------- Matchup breakdown: a short write-up built from this season's numbers ----------
// Records and streaks, the division/conference angle, where each offense meets the other defense (ranks from
// mdTeamProfiles), each team's season star, the head-to-head, and a projected score (each side's points scored and the
// other's points allowed, averaged, plus 1.5 for home field). Same game, same numbers → same words.
function mdMatchupStory(away, home, records, beforeWeek, final) {
  const prof = mdTeamProfiles(beforeWeek);
  const A = prof.avg[away], H = prof.avg[home];
  const seed = [...`${away}${home}${beforeWeek}`].reduce((h, c) => (Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0), 2166136261);
  const pick = (list, salt = 0) => list[(seed + salt * 7919) % list.length];
  const nick = (id) => mdNickname(id);
  const poss = (id) => { const t = nick(id); return /s$/i.test(t) ? `${t}'` : `${t}'s`; };
  const rk = (key, id) => prof.ranks[key]?.ranks?.[id];
  const val = (key, id) => prof.avg[id]?.[key];
  const one = (v) => Number.isFinite(v) ? v.toFixed(1) : "—";
  const paras = [];

  // 1. The setup: records, streaks, division angle.
  const streak = (id) => {
    const rows = mdRecentGames(id, beforeWeek, 20);
    if (!rows.length) return null;
    const res = (r) => (r.me.score > r.them.score ? "W" : r.me.score < r.them.score ? "L" : "T");
    const first = res(rows[0]);
    let n = 0;
    while (n < rows.length && res(rows[n]) === first) n += 1;
    return { kind: first, n };
  };
  const divOf = (id) => nflDivisions.find((d) => d.teams.includes(id));
  const da = divOf(away), dh = divOf(home);
  const divRank = (id) => {
    const d = divOf(id);
    if (!d) return 0;
    return 1 + d.teams.filter((t) => t !== id && mdPct(records[t] || { w: 0, l: 0, t: 0 }) > mdPct(records[id] || { w: 0, l: 0, t: 0 })).length;
  };
  const played = (id) => { const r = records[id]; return r ? r.w + r.l + r.t : 0; };
  const label = (id) => {
    const rec = mdRecordText(records[id]);
    if (played(id) >= 3 && divRank(id) === 1 && divOf(id)) return `the ${rec} ${divOf(id).name}-leading ${nick(id)}`;
    return `the ${rec} ${nick(id)}`;
  };
  let open = final
    ? `${pick(["Coming in", "Before kickoff", "Going in"])}, ${label(away)} ${pick(["were set to visit", "were headed to"], 1)} ${label(home)}.`
    : `${label(away).replace(/^the/, "The")} ${pick(["head to", "visit", "travel to"], 1)} ${label(home)} in ${week2(beforeWeek)}.`;
  if (da && dh && da === dh) open += ` It's an ${da.name} game, so there's more than one win on the line.`;
  else if (da && dh && da.conference === dh.conference) open += ` It's a conference game with tiebreakers on the line.`;
  const sa = streak(away), sh = streak(home);
  const streakText = (id, s) => s && s.n >= 2 && s.kind !== "T" ? `${nick(id)} ${s.kind === "W" ? `have won ${s.n} straight` : `have lost ${s.n} in a row`}` : "";
  const streaks = [streakText(away, sa), streakText(home, sh)].filter(Boolean);
  if (streaks.length === 2) open += ` The ${streaks[0]}, and the ${streaks[1]}.`;
  else if (streaks.length === 1) open += ` The ${streaks[0]}.`;
  paras.push(open);
  if (!A || !H) { paras.push("There aren't enough box scores yet this season to break down how these two match up."); return paras; }

  // 2. Where each offense meets the other defense.
  const units = [
    { off: "pass", def: "passA", offName: "passing game", defName: "pass defense", offVal: (v) => `${one(v)} passing yards a game`, defVal: (v) => `${one(v)} allowed` },
    { off: "rush", def: "rushA", offName: "ground game", defName: "run defense", offVal: (v) => `${one(v)} rushing yards a game`, defVal: (v) => `${one(v)} allowed` },
    { off: "pts", def: "ptsA", offName: "scoring offense", defName: "scoring defense", offVal: (v) => `${one(v)} points a game`, defVal: (v) => `${one(v)} allowed` },
    { off: "sacked", def: "sacks", offName: "pass protection", defName: "pass rush", offVal: (v) => `${one(v)} sacks allowed a game`, defVal: (v) => `${one(v)} sacks a game` }
  ];
  const n = Object.keys(prof.avg).length || 32;
  const bad = Math.max(17, Math.ceil(n * 0.55)), good = Math.min(10, Math.floor(n * 0.33));
  const matchup = (o, d) => {
    const options = units.map((u) => ({ u, ro: rk(u.off, o), rd: rk(u.def, d) })).filter((x) => x.ro && x.rd);
    const strong = options.filter((x) => x.ro <= 8 && x.rd <= 8).sort((a, b) => (a.ro + a.rd) - (b.ro + b.rd))[0];
    const edge = options.sort((a, b) => Math.abs(b.rd - b.ro) - Math.abs(a.rd - a.ro))[0];
    const x = strong && (!edge || Math.abs(edge.rd - edge.ro) < 14) ? strong : edge;
    if (!x) return "";
    const ov = `${x.u.offVal(val(x.u.off, o))}, ${mdOrdinal(x.ro)}`, dv = `${x.u.defVal(val(x.u.def, d))}, ${mdOrdinal(x.rd)}`;
    if (x.ro <= 8 && x.rd <= 8) return pick([
      `Strength meets strength when the ${poss(o)} ${x.u.offName} (${ov}) runs into the ${poss(d)} ${x.u.defName} (${dv}).`,
      `The ${poss(o)} ${x.u.offName} (${ov}) gets its toughest kind of test from the ${poss(d)} ${x.u.defName} (${dv}).`], x.ro);
    if (x.ro <= good && x.rd >= bad) return pick([
      `This is where the ${nick(o)} should do damage: their ${x.u.offName} (${ov}) faces the ${poss(d)} ${x.u.defName}, which ranks ${mdOrdinal(x.rd)} (${x.u.defVal(val(x.u.def, d))}).`,
      `Look for the ${nick(o)} to lean on their ${x.u.offName} (${ov}). The ${poss(d)} ${x.u.defName} has struggled, ranking ${mdOrdinal(x.rd)} (${x.u.defVal(val(x.u.def, d))}).`], x.rd);
    if (x.rd <= good && x.ro >= bad) return pick([
      `The ${poss(d)} ${x.u.defName} (${dv}) is a bad draw for the ${poss(o)} ${x.u.offName}, which ranks ${mdOrdinal(x.ro)} (${x.u.offVal(val(x.u.off, o))}).`,
      `Trouble spot for the ${nick(o)}: their ${x.u.offName} ranks ${mdOrdinal(x.ro)} (${x.u.offVal(val(x.u.off, o))}), and the ${poss(d)} ${x.u.defName} ranks ${mdOrdinal(x.rd)} (${x.u.defVal(val(x.u.def, d))}).`], x.ro);
    return x.ro < x.rd
      ? `The ${poss(o)} ${x.u.offName} (${ov}) has the edge over the ${poss(d)} ${x.u.defName} (${dv}).`
      : `The ${poss(d)} ${x.u.defName} (${dv}) has the edge over the ${poss(o)} ${x.u.offName} (${ov}).`;
  };
  const m = [matchup(away, home), matchup(home, away)].filter(Boolean);
  // Turnovers: a clear gap in giveaways/takeaways.
  const margin = (id) => (val("take", id) ?? 0) - (val("give", id) ?? 0);
  const ma = margin(away), mh = margin(home);
  if (Math.abs(ma - mh) >= 0.8) {
    const [better, worse] = ma > mh ? [away, home] : [home, away];
    m.push(`Watch the turnover battle: the ${nick(better)} are ${margin(better) >= 0 ? "+" : ""}${margin(better).toFixed(1)} a game in takeaways minus giveaways, and the ${nick(worse)} are ${margin(worse) >= 0 ? "+" : ""}${margin(worse).toFixed(1)}.`);
  }
  if (m.length) paras.push(m.join(" "));

  // 3. Players to watch: each team's season star.
  const star = (id) => {
    const s = mdTeamStar(mdData, id);
    if (!s) return null;
    const side = mdOffImpact(s.values) >= mdDefImpact(s.values) ? "offense" : "defense";
    const pos = mdPosition(s.name, id, s.values, side);
    const line = (mdLines(s.values, s.games || 0)[0] || "").replace(/ · /g, ", ").replace(/\/G\b/g, " a game")
      .replace(/PASS YDS/g, "passing yards").replace(/RUSH YDS/g, "rushing yards").replace(/REC YDS/g, "receiving yards")
      .replace(/\bREC\b/g, "catches").replace(/\bTKL\b/g, "tackles").replace(/\bSACK\b/g, "sacks").replace(/\bFF\b/g, "forced fumbles");
    return { name: s.name, pos, line };
  };
  const pa = star(away), ph = star(home);
  if (pa && ph) {
    const lead = pa.pos === "QB" && ph.pos === "QB" ? pick(["It's also a quarterback duel", "The quarterbacks will decide plenty"], 2)
      : pick(["Players to watch", "The names to know"], 2);
    paras.push(`${lead}: ${pa.name} (${pa.pos}${pa.line ? `, ${pa.line}` : ""}) for the ${nick(away)}, and ${ph.name} (${ph.pos}${ph.line ? `, ${ph.line}` : ""}) for the ${nick(home)}.`);
  }

  // 4. History and the projection.
  const tail = [];
  const season = mdSeason(mdData);
  const meetings = (typeof archivedGames === "function" ? archivedGames(mdData) : [])
    .filter((g) => [g.away, g.home].includes(away) && [g.away, g.home].includes(home) && Number.isFinite(g.awayScore) && Number.isFinite(g.homeScore))
    .filter((g) => !(g.season === season && beforeWeek != null && (g.week ?? 0) >= beforeWeek))
    .sort((a, b) => (b.season - a.season) || ((b.week ?? 0) - (a.week ?? 0)));
  const last = meetings[0];
  if (last) {
    const w = last.awayScore > last.homeScore ? last.away : last.home;
    const hi = Math.max(last.awayScore, last.homeScore), lo = Math.min(last.awayScore, last.homeScore);
    const when = last.season === season ? `earlier this season${last.week ? ` (Week ${last.week})` : ""}` : `in ${last.season}${last.week ? ` Week ${last.week}` : ""}`;
    tail.push(last.awayScore === last.homeScore ? `Their last meeting, ${when}, ended in a ${hi}–${lo} tie.` : `When they last met ${when}, the ${nick(w)} won ${hi}–${lo}.`);
  } else tail.push("These two haven't met yet in league play.");
  let pa2 = ((A.pts ?? 0) + (H.ptsA ?? 0)) / 2 - 0.75, ph2 = ((H.pts ?? 0) + (A.ptsA ?? 0)) / 2 + 0.75;
  let ra = Math.round(pa2), rh = Math.round(ph2);
  if (ra === rh) { if (ph2 >= pa2) rh += 1; else ra += 1; }
  const [wId, wPts, lId, lPts] = rh > ra ? [home, rh, away, ra] : [away, ra, home, rh];
  tail.push(`${pick(["By the numbers", "On paper", "The projection"], 3)}: ${nick(wId)} ${wPts}, ${nick(lId)} ${lPts}${wPts - lPts <= 3 ? `, ${pick(["close enough to come down to one drive", "basically a coin flip", "a one-score game"], 4)}` : wPts - lPts >= 10 ? `, ${pick(["a comfortable edge", "and it isn't especially close"], 4)}` : ""}.`);
  if (final) {
    const side = (id) => final.teams.find((t) => t.team === id)?.score ?? 0;
    const fa = side(away), fh = side(home);
    const fw = fa === fh ? null : fa > fh ? away : home;
    tail.push(fw ? `Final: ${nick(fw)} ${Math.max(fa, fh)}, ${nick(fw === away ? home : away)} ${Math.min(fa, fh)}${fw === wId ? ", as the numbers expected." : ", an upset by the numbers."}` : `Final: a ${fa}–${fh} tie.`);
  }
  paras.push(tail.join(" "));
  return paras;
}
const week2 = (w) => (w > 18 ? mdWeekName(w).toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : `Week ${w}`);
function mdMatchupCard(away, home, records, beforeWeek, final) {
  const box = mdEl("section", "mdp-card mdp-story");
  box.append(mdEl("h3", "", "MATCHUP BREAKDOWN"));
  let paras = [];
  try { paras = mdMatchupStory(away, home, records, beforeWeek, final); } catch { paras = []; }
  if (!paras.length) { box.append(mdEl("p", "mdp-muted", "No breakdown yet.")); return box; }
  for (const t of paras) box.append(mdEl("p", "", t));
  box.append(mdEl("p", "mdp-story-note", "Written automatically from this season's box scores."));
  return box;
}

function mdStarterColumn(teamId, side) {
  const col = mdEl("section", "mdp-card mdp-starters");
  const [base] = teamThemePalettes[teamId] || ["#0c2b50"];
  col.style.setProperty("--mdp-team", base);
  const h = mdEl("h3");
  h.append(overviewLogo(teamId), `${teamId} ${side === "offense" ? "OFFENSE" : "DEFENSE"}`);
  col.append(h);
  const rows = mdStarters(teamId, side);
  const list = mdEl("ol", "mdp-starter-list");
  for (const r of rows) {
    const li = mdEl("li");
    li.append(mdEl("span", "mdp-pos", r.label));
    if (r.player) {
      const a = mdEl("a", "mdp-player", r.player.name);
      a.href = profileUrl(r.player.id);
      // His season so far, from the logged box scores (regular season).
      const totals = typeof seasonBoxScoreStats === "function" ? seasonBoxScoreStats(mdData, r.player.name) : null;
      const lines = totals ? mdLines(totals.values) : [];
      const lineman = ["LT", "LG", "C", "RG", "RT"].includes(r.slot); // box scores don't track offensive linemen
      const who = mdEl("div", "mdp-who");
      const stats = mdEl("span", "mdp-stats", lines[0] || (lineman ? "" : "No stats yet"));
      if (lines.length) stats.title = `${lines.join(" · ")}${totals.games ? ` (${totals.games} game${totals.games === 1 ? "" : "s"})` : ""}`;
      who.append(a, stats);
      li.append(typeof playerPortrait === "function" ? playerPortrait(r.player) : "", who);
      // His league overall (Player Ratings: Madden changes count once his team has updated him).
      const season = seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0];
      const ovr = typeof ratingCurrent === "function" ? ratingCurrent(mdData, season, r.player.id) : null;
      if (ovr !== null && ovr !== undefined) {
        const badge = mdEl("span", "mdp-ovr", String(ovr));
        badge.title = "League overall";
        li.append(badge);
      }
    } else li.append(mdEl("span"), mdEl("span", "mdp-muted", "—"));
    list.append(li);
  }
  col.append(list);
  if (!rows.some((r) => r.fromChart)) col.append(mdEl("p", "mdp-note", "No depth chart set: picked from the salary sheet by position."));
  return col;
}

// ---------- Team stats (per game this season, with league ranks) ----------
// Each team's per-game averages from the box scores logged this season before the week, ranked 1–32 (lower is better
// for what a team allows, its sacks allowed and its giveaways).
const mdTeamStatRows = [
  ["OFFENSE", [["pts", "Points per game"], ["yds", "Yards per game"], ["pass", "Passing yards per game"], ["rush", "Rushing yards per game"],
    ["sacked", "Sacks allowed per game", true], ["give", "Giveaways per game", true]]],
  ["DEFENSE", [["ptsA", "Points allowed per game", true], ["ydsA", "Yards allowed per game", true], ["passA", "Passing yards allowed", true],
    ["rushA", "Rushing yards allowed", true], ["sacks", "Sacks per game"], ["take", "Takeaways per game"]]]
];
function mdTeamProfiles(beforeWeek) {
  const season = mdSeason(mdData);
  const sums = {};
  const add = (team, key, v) => {
    if (!Number.isFinite(v)) return;
    const t = (sums[team] ||= {});
    (t[key] ||= { total: 0, n: 0 }).total += v;
    t[key].n += 1;
  };
  for (const g of countedGames(mdData)) {
    if (g.teams?.length !== 2 || (season && boxSeason(mdData, g).season !== season) || (beforeWeek != null && (g.week ?? 0) >= beforeWeek)) continue;
    // Sacks: from the defense lines (each team's sacks), else from the passers (times each team was sacked).
    const sackedBy = {};
    const defSacks = (g.players?.defense || []).filter((r) => Number.isFinite(r.sacks));
    const passSacks = (g.players?.passing || []).filter((r) => Number.isFinite(r.sacks));
    const haveSacks = defSacks.length > 0 || passSacks.length > 0;
    if (defSacks.length) for (const r of defSacks) { const opp = g.teams.find((t) => t.team !== r.team)?.team; if (opp) sackedBy[opp] = (sackedBy[opp] || 0) + r.sacks; }
    else for (const r of passSacks) sackedBy[r.team] = (sackedBy[r.team] || 0) + r.sacks;
    for (const [me, them] of [[g.teams[0], g.teams[1]], [g.teams[1], g.teams[0]]]) {
      const ts = g.teamStats?.[me.team] || {}, os = g.teamStats?.[them.team] || {};
      const yds = (s) => Number.isFinite(s.totalOffense) ? s.totalOffense : Number.isFinite(s.passYds) && Number.isFinite(s.rushYds) ? s.passYds + s.rushYds : NaN;
      add(me.team, "pts", me.score); add(me.team, "ptsA", them.score);
      add(me.team, "yds", yds(ts)); add(me.team, "ydsA", yds(os));
      add(me.team, "pass", ts.passYds); add(me.team, "passA", os.passYds);
      add(me.team, "rush", ts.rushYds); add(me.team, "rushA", os.rushYds);
      add(me.team, "give", ts.turnovers); add(me.team, "take", os.turnovers);
      if (haveSacks) { add(me.team, "sacked", sackedBy[me.team] || 0); add(me.team, "sacks", sackedBy[them.team] || 0); }
      if (Number.isFinite(ts.rushAtt) && Number.isFinite(ts.att)) { add(me.team, "runs", ts.rushAtt); add(me.team, "dropbacks", ts.att + (sackedBy[me.team] || 0)); }
    }
  }
  const avg = Object.fromEntries(Object.entries(sums).map(([team, t]) => [team, Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v.total / v.n]))]));
  const rank = (key, lowerBetter) => {
    const list = Object.entries(avg).filter(([, a]) => Number.isFinite(a[key])).sort((x, y) => lowerBetter ? x[1][key] - y[1][key] : y[1][key] - x[1][key]);
    const out = {};
    list.forEach(([team, a], i) => { out[team] = i > 0 && a[key] === list[i - 1][1][key] ? out[list[i - 1][0]] : i + 1; });
    return { ranks: out, n: list.length };
  };
  const ranks = {};
  for (const [, rows] of mdTeamStatRows) for (const [key, , lowerBetter] of rows) ranks[key] = rank(key, lowerBetter);
  // Run share, most run-heavy first
  const runShare = Object.fromEntries(Object.entries(avg).filter(([, a]) => a.runs + a.dropbacks > 0).map(([t, a]) => [t, a.runs / (a.runs + a.dropbacks)]));
  const runOrder = Object.entries(runShare).sort((a, b) => b[1] - a[1]).map(([t]) => t);
  return { avg, ranks, runShare, runOrder };
}
// The team's brightest color, so its bars show on the dark card (Atlanta's black → its red).
function mdBrightTeamColor(team) {
  const lum = (hex) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(hex)); if (!m) return 0; const n = parseInt(m[1], 16); return 0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255); };
  const usable = (teamThemePalettes[team] || []).filter((c) => { const l = lum(c); return l > 45 && l < 235; });
  return usable.sort((a, b) => lum(b) - lum(a))[0] || "#4f7cff";
}
// "Los Angeles Rams" → "Rams"
const mdNickname = (id) => String(teamName(id) || id).trim().split(/\s+/).pop();
const mdOrdinal = (n) => { const v = n % 100; return `${n}${v >= 11 && v <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th"}`; };
function mdTeamStatsCard(away, home, beforeWeek) {
  const prof = mdTeamProfiles(beforeWeek);
  const box = mdEl("section", "mdp-card mdp-tstats");
  box.append(mdEl("h3", "", "TEAM STATS"));
  if (!prof.avg[away] && !prof.avg[home]) { box.append(mdEl("p", "mdp-muted", "No box scores yet this season.")); return box; }
  const head = mdEl("div", "mdp-ts-head");
  for (const id of [away, home]) { const t = mdEl("span", "mdp-ts-team"); t.append(overviewLogo(id), mdEl("b", "", mdNickname(id))); head.append(t); }
  head.insertBefore(mdEl("span", "mdp-ts-mid", "Per game · league rank"), head.children[1]);
  box.append(head);
  const side = (team, key) => {
    const cell = mdEl("div", "mdp-ts-side");
    const v = prof.avg[team]?.[key];
    const { ranks, n } = prof.ranks[key];
    const r = ranks[team];
    cell.style.setProperty("--mdp-team", mdBrightTeamColor(team));
    const bar = mdEl("span", "mdp-ts-bar");
    const fill = mdEl("i");
    fill.style.width = r ? `${Math.round(((n - r + 1) / n) * 100)}%` : "0%";
    bar.append(fill);
    const pill = mdEl("span", `mdp-ts-rank${r && r <= 10 ? " is-good" : r && r > n - 10 ? " is-bad" : ""}`, r ? mdOrdinal(r) : "—");
    cell.append(mdEl("strong", "", Number.isFinite(v) ? v.toFixed(1) : "—"), bar, pill);
    return cell;
  };
  for (const [group, rows] of mdTeamStatRows) {
    box.append(mdEl("p", "mdp-ts-group", group));
    for (const [key, label] of rows) {
      const row = mdEl("div", "mdp-ts-row");
      row.append(side(away, key), mdEl("span", "mdp-ts-label", label), side(home, key));
      box.append(row);
    }
  }
  const mix = (team) => {
    const share = prof.runShare[team];
    if (!Number.isFinite(share)) return "";
    const runs = Math.round(share * 100);
    return `${mdNickname(team)}: ${runs}% runs, ${100 - runs}% passes (${mdOrdinal(prof.runOrder.indexOf(team) + 1)} most run-heavy)`;
  };
  const mixes = [mix(away), mix(home)].filter(Boolean);
  if (mixes.length) box.append(mdEl("p", "mdp-note", `Play mix: ${mixes.join(" · ")}.`));
  return box;
}

function openGamePreview(item, week) {
  document.querySelector("#md-preview")?.remove();
  const records = mdRecords(mdData);
  const { away, home } = item;
  const g = item.game;
  const dialog = document.createElement("dialog");
  dialog.id = "md-preview";
  dialog.className = "md-preview";
  dialog.setAttribute("aria-label", `${away} at ${home} preview`);
  const close = mdEl("button", "mdp-close", "×");
  close.type = "button";
  close.setAttribute("aria-label", "Close preview");
  close.addEventListener("click", () => dialog.close());
  // Title: logos, AWAY @ HOME (with the final score once played)
  const title = mdEl("header", "mdp-title");
  const h = mdEl("h2");
  const score = (id) => g ? ` ${g.teams.find((t) => t.team === id)?.score}` : "";
  h.append(overviewLogo(away), mdEl("b", "", `${away}${score(away)}`), mdEl("span", "mdp-at", "@"), overviewLogo(home), mdEl("b", "", `${home}${score(home)}`));
  const sched = regularSchedule(mdData).find((s) => s.week === week && s.away === away && s.home === home);
  title.append(h, mdEl("p", "mdp-sub", [week ? (week > 18 ? mdWeekName(week) : `Week ${week}`) : "", g ? "Final" : "Preview", sched?.note || ""].filter(Boolean).join(" · ")));
  // Team cards with the last 5 games
  const teams = mdEl("div", "mdp-grid");
  teams.append(mdPreviewTeamCard(away, records, g ? g.week : week), mdPreviewTeamCard(home, records, g ? g.week : week));
  // Projected starters with the matchup switch
  const startersHead = mdEl("div", "mdp-starters-head");
  startersHead.append(mdEl("h3", "", "PROJECTED STARTERS"));
  const toggle = mdEl("label", "mdp-switch");
  const input = document.createElement("input");
  input.type = "checkbox";
  input.setAttribute("role", "switch");
  const caption = mdEl("span", "mdp-switch-text");
  toggle.append(input, mdEl("span", "mdp-switch-track"), caption);
  startersHead.append(toggle);
  const starters = mdEl("div", "mdp-grid");
  const drawStarters = () => {
    const swapped = input.checked;
    caption.textContent = swapped ? `${away} offense vs ${home} defense` : `${away} defense vs ${home} offense`;
    starters.replaceChildren(mdStarterColumn(away, swapped ? "offense" : "defense"), mdStarterColumn(home, swapped ? "defense" : "offense"));
  };
  input.addEventListener("change", drawStarters);
  drawStarters();
  const body = mdEl("div", "mdp-body");
  body.append(title, teams, mdMatchupCard(away, home, records, g ? g.week : week, g || null), mdTeamStatsCard(away, home, g ? g.week : week), mdHeadToHead(away, home, g ? g.week : week), startersHead, starters);
  dialog.append(close, body);
  dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

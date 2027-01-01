// Season Information › Award Race: live favorites for every league award (worked out from this season's box scores,
// overalls, contracts, records and trades), member voting once the regular season ends (one vote per award), and
// Pro Bowl ballots. Votes live in data.awardVotes (league-core.js validAwardVotes); closing the vote names the winners
// on the Awards page.
let officeData = emptyOfficeData();
let arCanSave = siteMayEditPage();
try { officeData = readStoredOffice() || officeData; } catch { arCanSave = false; }
const arEl = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const arStatus = document.querySelector("#ar-status");
const arSeason = () => seasonInPlay(officeData) || currentLeagueYear();
const arNum = (v) => Number(v) || 0;
const arPct = (x) => `${Math.round(x * 100)}%`;
const arMoney = (n) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2).replace(/\.?0+$/, "")}M` : `$${Math.round(n / 1000)}K`);
// Some players (the Player Contracts list, free agents) have no per-season sheet: never assume one.
const arEntry = (player, year) => player?.seasons?.[year] || null;
const arOn = (player, year) => Array.isArray(player?.activeSeasons) ? player.activeSeasons.includes(year) : false;
const arConf = (teamId) => nflDivisions.find((d) => d.teams.includes(teamId))?.conference || "";

// Who's voting: the signed-in member (their Members entry), or "local" when the site is opened from files.
function arVoter() {
  if (typeof siteHosted === "function" && siteHosted()) {
    const id = window.nbnfl?.member?.id || "";
    return (officeData.members || []).some((m) => m.id === id) ? id : "";
  }
  return "local";
}
const arMemberName = (id) => (id === "local" ? "You (this computer)" : (officeData.members || []).find((m) => m.id === id)?.name || "A former member");

// ---------------------------------------------------------------- the model
// Built once per page view (and again after a save): every candidate for every award, best first.
let arModel = null;
function arBuild() {
  const data = officeData, season = arSeason();
  const totals = futuresPlayerTotals(data);
  const pGames = playoffGamesFor(data, season);
  const games = countedGames(data).filter((g) => g.week == null || (g.week >= 1 && g.week <= 18));
  const record = (id) => regularSeasonRecord(data, id, pGames);
  const winPct = (id) => { const r = record(id); const n = r.w + r.l + r.t; return n ? (r.w + r.t / 2) / n : 0.5; };
  const recText = (id) => { const r = record(id); return `${r.w}-${r.l}${r.t ? `-${r.t}` : ""}`; };
  const off = (v) => potwOffScore(v), def = (v) => potwDefScore(v);
  const kick = (v) => arNum(v.fgm) * 3 + arNum(v.xpm) - (arNum(v.fga) - arNum(v.fgm)) * 1.5;

  // Each stat line's player: his roster entry (position, overall, contract), when he can be found.
  const rows = [];
  for (const [key, t] of totals) {
    const found = findPlayerByName(data, t.name, t.team);
    const player = found?.player || null;
    const pos = String(player?.seasons?.[season]?.position || player?.position || "").toUpperCase();
    const v = t.values;
    const prod = off(v) + def(v) + kick(v);
    rows.push({ key, name: t.name, team: t.team || found?.teamId || "", v, games: Math.max(1, t.games || 1), player, playerId: player?.id || null, pos, prod });
  }
  const ovr = currentOveralls(data, rows.map((r) => r.playerId).filter(Boolean));
  for (const r of rows) r.ovr = r.playerId ? ovr[r.playerId] ?? null : null;

  // The season line ("off" or "def" side), without the per-carry / per-catch averages.
  const statLine = (r, side) => {
    try { return (potwStatLine(r.v, side === "def" ? "defense" : "offense") || "").split(", ").filter((x) => !/ AVG$/.test(x)).join(", "); } catch { return ""; }
  };
  const playerCand = (r, score, detail) => ({ id: `p:${r.key}`, label: r.name, team: r.team, score, detail, pos: r.pos });
  const top = (list, n = 15) => list.filter((c) => c.score > 0).sort((a, b) => b.score - a.score).slice(0, n);
  const out = {};

  // MVP: the most meaningful impact on winning: production, weighted toward quarterbacks, times team success.
  out.MVP = top(rows.map((r) => {
    const base = arNum(r.v.att) >= 10 ? off(r.v) * 1.15 : off(r.v) * 0.75 + def(r.v) * 0.6;
    return playerCand(r, base * (0.55 + winPct(r.team)), `${statLine(r, "off") || statLine(r, "def")} · ${r.team} ${recText(r.team)}`);
  }));
  // OPOY: the most dominant offensive player (quarterbacks' passing counts for less, so skill players can win it).
  out.OPOY = top(rows.map((r) => playerCand(r, arNum(r.v.att) >= 10 ? off(r.v) * 0.6 : off(r.v), statLine(r, "off"))));
  out.DPOY = top(rows.map((r) => playerCand(r, def(r.v), statLine(r, "def"))));

  // Rookies: 0 accrued seasons on his sheet, or taken in this season's draft, or a rookie on the NFL's roster feed.
  const drafted = new Set((data.draftHistory || []).filter((d) => d.year === season && d.player).map((d) => normalizePlayerName(d.player)));
  const isRookie = (r) => {
    if (drafted.has(r.key)) return true;
    const exp = r.player ? (Number.isInteger(arEntry(r.player, season)?.experience) ? arEntry(r.player, season).experience : r.player.experience) : null;
    if (Number.isInteger(exp)) return exp === 0;
    try { return typeof matchNflExperience === "function" && matchNflExperience(r.name, r.pos, r.team || null).experience === 0; } catch { return false; }
  };
  const rookies = rows.filter(isRookie);
  out.OROY = top(rookies.map((r) => playerCand(r, off(r.v), statLine(r, "off"))));
  out.DROY = top(rookies.map((r) => playerCand(r, def(r.v), statLine(r, "def"))));

  // Comeback: played under half of last season (injury) or not at all (retired / out), and producing now.
  const lastYear = season - 1;
  const careerIndex = new Map();
  if (typeof nflCareerStats !== "undefined") {
    for (const [k, list] of Object.entries(nflCareerStats.players || {})) {
      const name = normalizePlayerName(k.split("|")[0]);
      const by = careerIndex.get(name) || {};
      for (const [year, , , gp] of list) by[year] = Math.max(by[year] || 0, Number(gp) || 0);
      careerIndex.set(name, by);
    }
  }
  const leagueGames = (name) => {
    try {
      const c = careerForPlayer(data, name);
      return Math.max(0, ...Object.values(c).flatMap((cat) => (cat.seasons || []).filter((s) => Number(s.year) === lastYear).map((s) => Number(s.t?.gp) || 0)));
    } catch { return 0; }
  };
  out.CPOY = top(rows.map((r) => {
    const history = careerIndex.get(r.key) || {};
    const earlier = Object.keys(history).map(Number).filter((y) => y < lastYear);
    const last = Math.max(history[lastYear] || 0, typeof careerForPlayer === "function" ? leagueGames(r.name) : 0);
    if (!earlier.length && !last) return { score: 0 }; // a rookie, or no history to come back from
    if (last >= 9) return { score: 0 };
    const why = last ? `Played ${last} game${last === 1 ? "" : "s"} in ${lastYear}` : `Didn't play in ${lastYear}`;
    return playerCand(r, (off(r.v) + def(r.v) + kick(r.v)) * (last ? 1 : 1.1), `${why} · ${statLine(r, off(r.v) >= def(r.v) ? "off" : "def")}`);
  }));

  // Teams: points for and against, from this season's regular-season box scores.
  const pts = Object.fromEntries(nflTeams.map(({ id }) => [id, { pf: 0, pa: 0, g: 0 }]));
  for (const g of games) {
    if (g.teams?.length !== 2) continue;
    const [a, b] = g.teams;
    if (pts[a.team]) { pts[a.team].pf += arNum(a.score); pts[a.team].pa += arNum(b.score); pts[a.team].g += 1; }
    if (pts[b.team]) { pts[b.team].pf += arNum(b.score); pts[b.team].pa += arNum(a.score); pts[b.team].g += 1; }
  }
  const staffNames = (id, role) => {
    const people = (data.members || []).filter((m) => m.teamId === id);
    const match = people.filter((m) => memberHasRole(m, role));
    return (match.length ? match : people.filter((m) => memberHasRole(m, /owner|general manager|commissioner/i) || !m.role)).map((m) => m.name);
  };
  // COTY: the best-performing team on both sides of the ball (points per game scored minus allowed), and its record.
  out.COTY = nflTeams.map(({ id, name }) => {
    const p = pts[id];
    if (!p.g) return { score: 0 };
    const ppg = p.pf / p.g, papg = p.pa / p.g;
    const coaches = staffNames(id, /coach/i);
    return { id: `t:${id}`, label: coaches.length ? coaches.join(" & ") : name, team: id, score: 50 + (ppg - papg) * 1.5 + winPct(id) * 25,
      detail: `${name} · ${ppg.toFixed(1)} PPG · ${papg.toFixed(1)} allowed · ${recText(id)}` };
  }).filter((c) => c.score > 0).sort((a, b) => b.score - a.score);
  // GMOY: the best roster on paper: the average overall of each team's best 22 players.
  out.GMOY = nflTeams.map(({ id, name }) => {
    const roster = (data.teams?.[id]?.roster || []).filter((p) => arOn(p, season));
    const o = currentOveralls(data, roster.map((p) => p.id));
    const best = Object.values(o).filter((x) => Number.isFinite(x)).sort((a, b) => b - a).slice(0, 22);
    if (best.length < 11) return { score: 0 };
    const avg = best.reduce((t, x) => t + x, 0) / best.length;
    const owners = staffNames(id, /^owner$/i);
    return { id: `t:${id}`, label: owners.length ? owners.join(" & ") : name, team: id, score: avg, detail: `${name} · best-22 average ${avg.toFixed(1)} OVR · ${recText(id)}` };
  }).filter((c) => c.score > 0).sort((a, b) => b.score - a.score);

  // Players still on their rookie deals (drafted in the last 4 drafts, or undrafted in the last 3) can't win the Kurt
  // Warner or Shaq Barrett awards: cheap rookie pay and low rookie overalls would hand them both to first-year players.
  const rookieDeal = (r) => {
    if (!r.player) return false;
    let info = null;
    try { info = fifthYearDraftInfo(r.player, r.team); } catch { info = null; }
    let year = Number(info?.year) || Number(r.player.profile?.draftYear) || null;
    let undrafted = Boolean(info?.undrafted || (!info?.round && r.player.profile?.undrafted));
    if (!year) {
      // Undrafted in the NFL: the year he came into the league, from the NFL experience list.
      try {
        const rec = matchNflExperience(r.player.name, r.pos || r.player.position || "", r.team)?.record;
        if (rec?.entryYear && !rec.draftRound) { year = Number(rec.entryYear); undrafted = true; }
      } catch { /* no experience list on this page */ }
    }
    if (!year) return false;
    return season - year >= 0 && season - year <= (undrafted ? 2 : 3);
  };
  const veterans = rows.filter((r) => !rookieDeal(r));

  // Kurt Warner: production well above what his overall says, against players of his own kind (4+ games). No rookie deals.
  const byFamily = new Map();
  for (const r of veterans) {
    const fam = positionFamily(r.pos);
    if (fam === -1 || r.ovr == null || r.games < 4 || r.prod <= 0) continue;
    if (!byFamily.has(fam)) byFamily.set(fam, []);
    byFamily.get(fam).push(r);
  }
  const kw = [];
  for (const list of byFamily.values()) {
    if (list.length < 5) continue;
    const per = (r) => r.prod / r.games;
    const prodRank = [...list].sort((a, b) => per(b) - per(a));
    const ovrRank = [...list].sort((a, b) => b.ovr - a.ovr);
    for (const r of list) {
      const pp = 1 - prodRank.indexOf(r) / list.length, op = 1 - ovrRank.indexOf(r) / list.length;
      if (pp < 0.6) continue;
      kw.push(playerCand(r, (pp - op) * 100 + pp * 10, `${r.ovr} OVR · production top ${arPct(1 - pp + 1 / list.length)} of ${r.pos || "his position"}s`));
    }
  }
  out.KW = top(kw);
  // Shaq Barrett: the most production for the money (this season's cap hit; 6+ games). No rookie deals.
  out.SB = top(veterans.map((r) => {
    if (!r.player || r.games < 6 || r.prod <= 0) return { score: 0 };
    let hit = 0;
    try { const e = arEntry(r.player, season); hit = e ? capHitFor(e) : 0; } catch { hit = 0; }
    if (!hit) return { score: 0 };
    return playerCand(r, r.prod / Math.max(0.75, hit / 1e6), `${arMoney(hit)} cap hit · ${statLine(r, off(r.v) >= def(r.v) ? "off" : "def")}`);
  }));

  // Hershel Walker: this season's most lopsided trade. Each side is worth what it got: players' production for their
  // new team since the trade plus their overall, and picks by round.
  const pickValue = [0, 25, 12, 6, 3, 2, 1, 0.5];
  const trades = (data.transactions || []).filter((t) => t.type === "trade" && t.sides?.length >= 2 &&
    String(t.date) >= `${season}-03-01` && String(t.date) < `${season + 1}-03-01`);
  out.HW = trades.map((t) => {
    const sides = t.sides.map((side) => {
      let value = 0;
      const got = [];
      for (const item of side.items || []) {
        // Picks: "2027 Round 1 pick (BUF)" or "2027 5th (CAR)". Players: "Kam Curl (S)" or "S Kam Curl".
        const pick = String(item).match(/\b(\d{4})\s+(?:round\s*)?([1-7])(?:st|nd|rd|th)?\b/i);
        if (pick) { value += pickValue[Number(pick[2])] || 1; got.push(item); continue; }
        let name = String(item).replace(/\s*\(.*$/, "").trim();
        let found = findPlayerByName(data, name, side.teamId);
        const bare = name.replace(/^[A-Z]{1,4}\s+/, "");
        if (!found && bare !== name) { name = bare; found = findPlayerByName(data, name, side.teamId); }
        else if (!found && /^[A-Z]{1,4}\s+/.test(name)) name = bare;
        let v = 0;
        for (const g of games) {
          if (String(g.date || "") < String(t.date)) continue;
          const st = boxScoreStats(g, name);
          if (st && (!st.team || st.team === side.teamId)) v += off(st.values) + def(st.values) + kick(st.values);
        }
        const o = found ? currentOveralls(data, [found.player.id])[found.player.id] : null;
        value += v * 0.5 + (Number.isFinite(o) ? Math.max(0, o - 60) : 0);
        got.push(name);
      }
      return { teamId: side.teamId, value, got };
    }).sort((a, b) => b.value - a.value);
    const [win, lose] = [sides[0], sides[sides.length - 1]];
    const gap = win.value - lose.value;
    return { id: `x:${t.id}`, label: `Trade ${t.tradeNumber || ""}: ${win.teamId} over ${lose.teamId}`.replace("Trade : ", "Trade: "), team: win.teamId,
      score: gap, detail: sides.map((s) => `${s.teamId} got ${s.got.join(", ") || "nothing"}`).join(" · ") };
  }).filter((c) => c.score > 0).sort((a, b) => b.score - a.score);

  // Kick / punt return totals this regular season from box scores: name|team → { ret, yds, td }.
  const retCache = {};
  const arReturns = (cat) => (retCache[cat] ||= (() => {
    const m = new Map();
    for (const g of data.games || []) {
      if (isPreseasonGame(g) || !(g.week <= 18) || boxSeason(data, g).season !== season) continue;
      for (const r of g.players?.[cat] || []) {
        const k = `${normalizePlayerName(r.player || "")}|${r.team}`;
        const t = m.get(k) || { ret: 0, yds: 0, td: 0 };
        t.ret += Number(r.ret) || 0; t.yds += Number(r.yds) || 0; t.td += Number(r.td) || 0;
        m.set(k, t);
      }
    }
    return m;
  })());
  // Pro Bowl pools: everyone on a team in each conference, by Pro Bowl position, best first.
  const slotOf = (pos) => {
    const p = String(pos || "").toUpperCase();
    const map = { QB: "QB", RB: "RB", HB: "RB", PWHB: "RB", "3DRB": "RB", FB: "FB", WR: "WR", SLWR: "WR", TE: "TE", OT: "OT", T: "OT", LT: "OT", RT: "OT",
      OG: "IOL", G: "IOL", LG: "IOL", RG: "IOL", C: "IOL", IOL: "IOL", OL: "IOL",
      DE: "EDGE", EDGE: "EDGE", LEDG: "EDGE", REDG: "EDGE", LE: "EDGE", RE: "EDGE", OLB: "EDGE", LOLB: "EDGE", ROLB: "EDGE",
      DT: "DL", NT: "DL", DL: "DL", IDL: "DL", RDT: "DL", LB: "LB", ILB: "LB", MLB: "LB", MIKE: "LB", SAM: "LB", WILL: "LB", SUBLB: "LB",
      CB: "CB", NB: "CB", SLCB: "CB", S: "S", FS: "S", SS: "S", SAF: "S", DB: "S", K: "K", PK: "K", P: "P", LS: "LS" };
    return map[p] || "";
  };
  const prodByName = new Map(rows.map((r) => [`${r.key}|${r.team}`, r]));
  const pool = {};
  for (const { id: teamId } of nflTeams) {
    const conf = arConf(teamId);
    const roster = (data.teams?.[teamId]?.roster || []).filter((p) => arOn(p, season));
    const o = currentOveralls(data, roster.map((p) => p.id));
    for (const p of roster) {
      const pos = String(p.seasons?.[season]?.position || p.position || "").toUpperCase();
      const slot = slotOf(pos);
      if (!slot) continue;
      const r = prodByName.get(`${normalizePlayerName(p.name)}|${teamId}`);
      const prod = r ? r.prod : 0;
      const over = Number.isFinite(o[p.id]) ? o[p.id] : null;
      const key = `${conf}-${slot}`;
      (pool[key] ||= []).push({ id: `p:${normalizePlayerName(p.name)}`, playerId: p.id, label: p.name, team: teamId, pos, score: (over ?? 60) + prod * 0.25,
        detail: [over != null ? `${over} OVR` : "", r ? statLine(r, ["EDGE", "DL", "LB", "CB", "S"].includes(slot) ? "def" : "off") : ""].filter(Boolean).join(" · ") });
      // Return specialists: anyone with kick / punt returns this season (yards + 50 a touchdown), any position.
      for (const [slotKey, cat] of [["KR", "kickReturn"], ["PR", "puntReturn"]]) {
        const ret = arReturns(cat).get(`${normalizePlayerName(p.name)}|${teamId}`);
        if (!ret) continue;
        (pool[`${conf}-${slotKey}`] ||= []).push({ id: `p:${normalizePlayerName(p.name)}`, playerId: p.id, label: p.name, team: teamId, pos, score: ret.yds + ret.td * 50,
          detail: [over != null ? `${over} OVR` : "", `${ret.ret} ret · ${ret.yds} yds · ${ret.td} TD`].filter(Boolean).join(" · ") });
      }
    }
  }
  // No return stats in the box scores yet: list the usual returners (receivers, backs, corners, safeties) by overall.
  for (const conf of ["AFC", "NFC"]) for (const slotKey of ["KR", "PR"]) {
    if (pool[`${conf}-${slotKey}`]?.length) continue;
    pool[`${conf}-${slotKey}`] = ["WR", "RB", "CB", "S"].flatMap((g) => pool[`${conf}-${g}`] || [])
      .map((c) => ({ ...c, detail: `${c.detail}${c.detail ? " · " : ""}no return stats in the box scores` }));
  }
  for (const list of Object.values(pool)) list.sort((a, b) => b.score - a.score);
  arModel = { season, awards: out, pool };
  return arModel;
}

// ---------------------------------------------------------------- awards shown
const arAwards = [
  ["MVP", "Most Valuable Player", "The player with the most meaningful impact on helping his team win."],
  ["OPOY", "Offensive Player Of The Year", "The most dominant offensive player."],
  ["DPOY", "Defensive Player Of The Year", "The most dominant defensive player."],
  ["OROY", "Offensive Rookie Of The Year", "The best offensive rookie."],
  ["DROY", "Defensive Rookie Of The Year", "The best defensive rookie."],
  ["CPOY", "Comeback Player Of The Year", "The best season after coming back from injury or retirement (under 9 games last season)."],
  ["COTY", "Coach Of The Year", "The best-performing coach: points scored against points allowed per game, and the record."],
  ["GMOY", "General Manager Of The Year", "The owner who put together the best roster on paper (average overall of his best 22)."],
  ["KW", "Kurt Warner Award", "The biggest overachiever for his rating: production well above his overall. Players on rookie contracts aren't eligible."],
  ["SB", "Shaq Barrett Award", "The best performance on the cheapest deal: production per $1M of cap hit. Players on rookie contracts aren't eligible."],
  ["HW", "Hershel Walker Award", "The most lopsided trade of the year."]
];

// ---------------------------------------------------------------- votes
const arVotes = () => officeData.awardVotes?.[arSeason()] || { ballots: {} };
const arRegularSeasonOver = () => { try { return futuresRegularSeasonOver(officeData, arSeason()); } catch { return false; } };
// open | closed | waiting (regular season still going)
function arState() {
  const s = officeData.awardVotes?.[arSeason()]?.status;
  if (s === "closed") return "closed";
  if (s === "open" || arRegularSeasonOver()) return "open";
  return "waiting";
}
const arIsCommish = () => arCanSave && typeof siteIsCommissioner === "function" && siteIsCommissioner();
function arMyBallot() { return arVotes().ballots?.[arVoter()] || {}; }
function arSave(change, message) {
  if (!arCanSave) { arStatus.textContent = "Sign in as a league member to vote."; return false; }
  const season = arSeason();
  const before = JSON.stringify(officeData.awardVotes || null);
  officeData.awardVotes = { ...(officeData.awardVotes || {}) };
  const s = officeData.awardVotes[season] = { ballots: {}, ...(officeData.awardVotes[season] || {}) };
  s.ballots = { ...s.ballots };
  change(s);
  try { if (writeStoredOffice(officeData) === false) throw new Error("you can't save here"); }
  catch (error) { officeData.awardVotes = JSON.parse(before) || undefined; arStatus.textContent = `Could not save: ${error.message}.`; return false; }
  arStatus.textContent = message;
  return true;
}
function arCastAward(key, cand) {
  const voter = arVoter();
  if (!voter) { arStatus.textContent = "Your sign-in isn't linked to a Members entry, so you can't vote. Ask the commissioner."; return; }
  arSave((s) => {
    const b = { ...(s.ballots[voter] || {}) };
    b.awards = { ...(b.awards || {}) };
    if (cand) b.awards[key] = [cand.id, cand.label.slice(0, 160)]; else delete b.awards[key];
    s.ballots[voter] = b;
  }, cand ? `Your ${key} vote: ${cand.label}.` : `Your ${key} vote was removed.`);
  arRender();
}
function arTally(key) {
  const counts = new Map();
  for (const b of Object.values(arVotes().ballots || {})) {
    const v = b.awards?.[key];
    if (!v) continue;
    const c = counts.get(v[0]) || { id: v[0], label: v[1], votes: 0 };
    c.votes += 1;
    counts.set(v[0], c);
  }
  const model = arModel.awards[key] || [];
  const rank = (id) => { const i = model.findIndex((c) => c.id === id); return i === -1 ? 999 : i; };
  return [...counts.values()].sort((a, b) => b.votes - a.votes || rank(a.id) - rank(b.id));
}

// ---------------------------------------------------------------- page
// The team's logo in a fixed-size box (its code if the logo doesn't load), so rows keep their columns.
function arLogo(teamId) {
  const box = arEl("span", "ar-logo");
  if (!teamId) return box;
  const img = arEl("img");
  img.alt = ""; img.loading = "lazy";
  try { img.src = themeLogoUrl(teamId); } catch { /* none */ }
  img.addEventListener("error", () => { box.textContent = teamId; }, { once: true });
  box.append(img);
  return box;
}
function arRenderBanner() {
  const banner = document.querySelector("#ar-banner");
  const state = arState(), n = Object.keys(arVotes().ballots || {}).length;
  const mine = arMyBallot();
  const voted = Object.keys(mine.awards || {}).length;
  banner.className = `ar-banner is-${state}`;
  banner.textContent = state === "waiting" ? `${arModel.season} season · Voting opens when the regular season ends. Until then, this is the live race.`
    : state === "open" ? `Voting is open · ${n} member${n === 1 ? "" : "s"} have voted${arVoter() ? ` · you've voted for ${voted} of ${arAwards.length} awards` : ""}.`
      : `Voting is closed · ${n} ballot${n === 1 ? "" : "s"}. The winners are on the Awards page.`;
}
function arRenderCommish() {
  const box = document.querySelector("#ar-commish");
  box.hidden = !arIsCommish();
  if (box.hidden) return;
  const state = arState();
  box.replaceChildren(arEl("strong", "", "Commissioner"));
  const button = (text, cls, onClick) => { const b = arEl("button", cls, text); b.type = "button"; b.addEventListener("click", onClick); box.append(b); return b; };
  if (state === "waiting") button("Open voting now", "workspace-button", () => { if (arSave((s) => { s.status = "open"; }, "Voting is open.")) arRender(); });
  if (state === "open") {
    button("Close voting & name the winners", "button button-lime", arClose);
    if (officeData.awardVotes?.[arSeason()]?.status === "open" && !arRegularSeasonOver()) button("Back to the live race", "workspace-button", () => { if (arSave((s) => { delete s.status; }, "Voting is closed again until the regular season ends.")) arRender(); });
  }
  if (state === "closed") button("Reopen voting", "workspace-button", () => { if (arSave((s) => { s.status = "open"; }, "Voting is open again.")) arRender(); });
  box.append(arEl("small", "", state === "closed" ? "Reopening lets members change their votes; close it again to update the winners." : "Vote counts show here for you while voting is open; members see them once it closes."));
}
async function arClose() {
  const season = arSeason();
  const winners = arAwards.map(([key, name]) => {
    const t = arTally(key)[0];
    if (!t) return null;
    const cand = (arModel.awards[key] || []).find((c) => c.id === t.id);
    return { key, name, label: t.label, team: cand?.team || "", pos: cand?.pos || "", detail: cand?.detail || "" };
  }).filter(Boolean);
  // Pro Bowl rosters: the most votes at each position (ties go to the higher-ranked player).
  const pbIn = [];
  for (const conf of ["AFC", "NFC"]) for (const [pos, spots] of proBowlSlots) {
    const key = `${conf}-${pos}`, pool = arModel.pool[key] || [], tally = arPbTally(key);
    pool.filter((c) => tally.has(c.id)).sort((a, b) => tally.get(b.id).votes - tally.get(a.id).votes || b.score - a.score)
      .slice(0, spots).forEach((c) => { if (c.playerId) pbIn.push(c); });
  }
  const replacing = winners.filter((w) => (officeData.awards || []).some((a) => a.season === season && a.award === w.name));
  const text = `Close voting, name ${winners.length} winner${winners.length === 1 ? "" : "s"} on the Awards page and name ${pbIn.length} Pro Bowler${pbIn.length === 1 ? "" : "s"} (Awards page, Proven Performance Escalators and 5th-year option tiers)?${replacing.length ? ` This replaces the ${season} ${replacing.map((w) => w.key).join(", ")} already entered.` : ""}`;
  if (typeof confirmAction === "function" && !(await confirmAction(text, { confirmLabel: "Close voting" }))) return;
  const ok = arSave((s) => {
    s.status = "closed";
    officeData.awards = (officeData.awards || []).filter((a) => !(a.season === season && winners.some((w) => w.name === a.award)));
    // Pro Bowlers also go on the Awards page as "Pro Bowl" (they count for 5th-year option tiers); this vote's earlier
    // entries are replaced, ones entered by hand stay.
    const pbNote = "Pro Bowl vote (Award Race)";
    officeData.awards = officeData.awards.filter((a) => !(a.season === season && /pro\s*bowl/i.test(a.award) && a.notes === pbNote));
    for (const c of pbIn) {
      if ((officeData.awards || []).some((a) => a.season === season && /pro\s*bowl/i.test(a.award) && normalizePlayerName(a.winner) === normalizePlayerName(c.label))) continue;
      officeData.awards.push({ id: newRecordId("award"), season, award: "Pro Bowl", winner: c.label.slice(0, awardTextLimits.winner), ...(c.team ? { teamId: c.team } : {}),
        ...(c.pos ? { position: c.pos.slice(0, awardTextLimits.position) } : {}), notes: pbNote });
    }
    for (const w of winners) {
      const entry = { id: newRecordId("award"), season, award: w.name, winner: w.label.slice(0, awardTextLimits.winner) };
      if (w.team) entry.teamId = w.team;
      if (w.pos) entry.position = w.pos.slice(0, awardTextLimits.position);
      if (w.key === "HW" && w.detail) entry.notes = w.detail.slice(0, awardTextLimits.notes);
      officeData.awards.push(entry);
    }
    // Pro Bowlers count for the Proven Performance Escalators (Admin): mark "made a Pro Bowl" on each. Ones this vote
    // marked before (closing again after reopening) and who dropped out are unmarked; marks entered by hand stay.
    const inputs = { ...(officeData.ppe?.inputs || {}) };
    const now = new Set(pbIn.map((c) => c.playerId));
    for (const id of s.marked || []) if (!now.has(id) && inputs[id]?.proBowl) {
      const { proBowl, ...rest } = inputs[id];
      if (Object.keys(rest).length) inputs[id] = rest; else delete inputs[id];
    }
    const newlyMarked = [];
    for (const id of now) {
      if (!inputs[id]?.proBowl) newlyMarked.push(id);
      inputs[id] = { ...(inputs[id] || {}), proBowl: true };
    }
    s.marked = [...new Set([...(s.marked || []).filter((id) => now.has(id)), ...newlyMarked])];
    if (!s.marked.length) delete s.marked;
    officeData.ppe = { ...(officeData.ppe || {}), inputs };
    if (!Object.keys(inputs).length) delete officeData.ppe.inputs;
  }, `Voting closed: ${winners.map((w) => `${w.key} ${w.label}`).join(" · ") || "no award votes were cast"}.${pbIn.length ? ` ${pbIn.length} Pro Bowler${pbIn.length === 1 ? "" : "s"} marked for the escalators.` : ""}`);
  if (ok) arRender();
}
function arRenderAwards() {
  const grid = document.querySelector("#ar-grid");
  const state = arState(), mine = arMyBallot(), showVotes = state === "closed" || arIsCommish();
  grid.replaceChildren(...arAwards.map(([key, name, about]) => {
    const card = arEl("article", "management-panel ar-card");
    const head = arEl("div", "ar-card-head");
    head.append(arEl("span", "ar-key", key === "KW" ? "OVERACHIEVER" : key === "SB" ? "BEST VALUE" : key === "HW" ? "FLEECE" : key), arEl("h3", "", name), arEl("p", "", about));
    card.append(head);
    const list = arModel.awards[key] || [];
    const tally = showVotes && state !== "waiting" ? arTally(key) : [];
    const votesFor = (id) => tally.find((t) => t.id === id)?.votes || 0;
    if (!list.length) card.append(arEl("p", "empty-state", key === "HW" ? "No trades this season yet." : "Not enough box scores yet this season."));
    const ol = arEl("ol", "ar-list");
    const best = list[0]?.score || 1;
    for (const [i, c] of list.slice(0, 5).entries()) {
      const li = arEl("li", `ar-row${i === 0 ? " is-leader" : ""}`);
      li.append(arEl("span", "ar-rank", String(i + 1)), arLogo(c.team));
      const who = arEl("span", "ar-who");
      const label = arEl("strong", "");
      if (c.id.startsWith("p:")) label.append(...playerLinkNodes(officeData, c.label, [c.team])); else label.textContent = c.label;
      who.append(label, arEl("small", "", c.detail));
      li.append(who);
      const bar = arEl("span", "ar-bar"); bar.style.setProperty("--w", `${Math.max(6, Math.round((c.score / best) * 100))}%`);
      li.append(bar);
      if (tally.length) li.append(arEl("span", "ar-votes", `${votesFor(c.id)} vote${votesFor(c.id) === 1 ? "" : "s"}`));
      ol.append(li);
    }
    card.append(ol);
    // Votes for someone outside the top 5 (still counted).
    const extra = tally.filter((t) => !list.slice(0, 5).some((c) => c.id === t.id));
    if (extra.length) card.append(arEl("p", "ar-extra", `Also got votes: ${extra.map((t) => `${t.label} (${t.votes})`).join(", ")}`));
    if (state === "open" && arVoter()) {
      const row = arEl("label", "ar-vote");
      row.append(arEl("span", "", "Your vote"));
      const select = arEl("select");
      select.append(new Option("— Pick one —", ""));
      for (const c of list.slice(0, 15)) select.append(new Option(`${c.label}${c.team && !c.label.includes(c.team) ? ` (${c.team})` : ""}`, c.id));
      const current = mine.awards?.[key];
      if (current && !list.some((c) => c.id === current[0])) select.append(new Option(current[1], current[0]));
      select.value = current?.[0] || "";
      select.disabled = !arCanSave;
      select.addEventListener("change", () => {
        const cand = list.find((c) => c.id === select.value) || (current && current[0] === select.value ? { id: current[0], label: current[1] } : null);
        arCastAward(key, cand);
      });
      row.append(select);
      card.append(row);
    } else if (state === "closed" && tally[0]) {
      card.append(arEl("p", "ar-winner", `🏆 ${tally[0].label} · ${tally[0].votes} vote${tally[0].votes === 1 ? "" : "s"}`));
    }
    return card;
  }));
}

// Pro Bowl ballot
let arPbConf = "AFC", arPbPos = "QB", arPbAll = false;
function arPbTally(key) {
  const counts = new Map();
  for (const b of Object.values(arVotes().ballots || {})) for (const [id, label] of b.proBowl?.[key] || []) {
    const c = counts.get(id) || { id, label, votes: 0 }; c.votes += 1; counts.set(id, c);
  }
  return counts;
}
function arRenderProBowl() {
  const state = arState(), mine = arMyBallot();
  const confs = document.querySelector("#ar-pb-confs"), positions = document.querySelector("#ar-pb-positions"), listBox = document.querySelector("#ar-pb-list");
  const tab = (text, active, onClick) => { const b = arEl("button", `ar-tab${active ? " is-active" : ""}`, text); b.type = "button"; b.setAttribute("aria-selected", String(active)); b.addEventListener("click", onClick); return b; };
  confs.replaceChildren(...["AFC", "NFC"].map((c) => tab(c, c === arPbConf, () => { arPbConf = c; arPbAll = false; arRenderProBowl(); })));
  positions.replaceChildren(...proBowlSlots.map(([pos, n]) => {
    const picked = (mine.proBowl?.[`${arPbConf}-${pos}`] || []).length;
    return tab(`${pos}${state === "open" && picked ? ` ${picked}/${n}` : ""}`, pos === arPbPos, () => { arPbPos = pos; arPbAll = false; arRenderProBowl(); });
  }));
  const key = `${arPbConf}-${arPbPos}`, spots = proBowlSlots.find(([p]) => p === arPbPos)[1];
  const pool = arModel.pool[key] || [];
  const myPicks = mine.proBowl?.[key] || [];
  const tally = arPbTally(key), showVotes = state === "closed" || arIsCommish();
  document.querySelector("#ar-pb-help").textContent = state === "waiting"
    ? "Pro Bowl voting opens with the award vote when the regular season ends. Until then, here's who's in line at each position."
    : state === "open" ? `Pick up to ${spots} ${arPbConf} ${arPbPos}${spots === 1 ? "" : "s"}. The ${spots} with the most votes at each position make the roster.`
      : "Voting is closed: the Pro Bowl rosters are the players with the most votes at each position.";
  const rows = state === "closed" ? pool.filter((c) => tally.has(c.id)).sort((a, b) => tally.get(b.id).votes - tally.get(a.id).votes || b.score - a.score) : pool;
  const shown = arPbAll ? rows : rows.slice(0, 12);
  if (!shown.length) { listBox.replaceChildren(arEl("p", "empty-state", state === "closed" ? "No votes at this position." : `No ${arPbConf} players listed at ${arPbPos}.`)); return; }
  const ul = arEl("ul", "ar-pb-rows");
  for (const [i, c] of shown.entries()) {
    const li = arEl("li", `ar-pb-row${state === "closed" && i < spots ? " is-in" : ""}`);
    if (state === "open" && arVoter()) {
      const box = arEl("input");
      box.type = "checkbox";
      box.checked = myPicks.some(([id]) => id === c.id);
      box.disabled = !arCanSave || (!box.checked && myPicks.length >= spots);
      box.setAttribute("aria-label", `Vote for ${c.label}`);
      box.addEventListener("change", () => {
        const voter = arVoter();
        arSave((s) => {
          const b = { ...(s.ballots[voter] || {}) };
          b.proBowl = { ...(b.proBowl || {}) };
          const now = (b.proBowl[key] || []).filter(([id]) => id !== c.id);
          if (box.checked) now.push([c.id, `${c.label} (${c.team})`.slice(0, 160)]);
          if (now.length) b.proBowl[key] = now.slice(0, spots); else delete b.proBowl[key];
          s.ballots[voter] = b;
        }, `${arPbConf} ${arPbPos}: ${box.checked ? "added" : "removed"} ${c.label}.`);
        arRenderProBowl(); arRenderBanner();
      });
      li.append(box);
    } else if (state === "closed" && i < spots) li.append(arEl("span", "ar-pb-in", "PRO BOWL"));
    else li.append(arEl("span", "ar-rank", String(i + 1))); // keeps the columns lined up when there's no checkbox
    li.append(arLogo(c.team));
    const who = arEl("span", "ar-who");
    const name = arEl("strong", "");
    name.append(...playerLinkNodes(officeData, c.label, [c.team]));
    who.append(name, arEl("small", "", [c.team, c.pos, c.detail].filter(Boolean).join(" · ")));
    li.append(who);
    if (showVotes && state !== "waiting") li.append(arEl("span", "ar-votes", `${tally.get(c.id)?.votes || 0} vote${(tally.get(c.id)?.votes || 0) === 1 ? "" : "s"}`));
    ul.append(li);
  }
  listBox.replaceChildren(ul);
  if (rows.length > shown.length) {
    const more = arEl("button", "workspace-button ar-more", `Show all ${rows.length}`);
    more.type = "button";
    more.addEventListener("click", () => { arPbAll = true; arRenderProBowl(); });
    listBox.append(more);
  }
}

function arRender() {
  try { arBuild(); } catch (error) { arStatus.textContent = `Couldn't work out the race: ${error.message}`; return; }
  arRenderBanner();
  arRenderCommish();
  arRenderAwards();
  arRenderProBowl();
}
arRender();
window.addEventListener("storage", (event) => {
  if (event.key !== officeStorageKey || !event.newValue) return;
  try { officeData = readStoredOffice() || officeData; arRender(); } catch { /* keep what's shown */ }
});

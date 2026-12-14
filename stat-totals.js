// Season totals built from the game log (box scores), plus small helpers for
// reading stat tables. Shared by the Stats page and the Overview leaders.
// ---------- season totals from the game log ----------
const sum = (values) => values.reduce((total, value) => total + (value ?? 0), 0);
const anyValue = (values) => values.some((value) => value !== null && value !== undefined);
// Plain comma grouping: toLocaleString is very slow when called thousands of times.
const int = (n) => {
  if (n === null || n === undefined || !Number.isFinite(n)) return n === null || n === undefined ? "" : String(n);
  const r = Math.round(n);
  return Math.abs(r) < 1000 ? String(r) : String(r).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
};
const one = (n) => (n === null || !Number.isFinite(n) ? "" : n.toFixed(1));
const pctText = (made, tries) => (tries ? `${((made / tries) * 100).toFixed(1)}%` : "");
const toSeconds = (text) => {
  const match = String(text || "").match(/^(\d+):(\d{2})$/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};
const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

function passerRating(cmp, att, yds, td, ints) {
  if (!att) return null;
  const clamp = (x) => Math.max(0, Math.min(2.375, x));
  const a = clamp((cmp / att - 0.3) * 5);
  const b = clamp((yds / att - 3) * 0.25);
  const c = clamp((td / att) * 20);
  const d = clamp(2.375 - (ints / att) * 25);
  return ((a + b + c + d) / 6) * 100;
}

// Season totals are rebuilt only when the games change: the result is kept per league object and its game list, so
// switching tabs, sorting and searching reuse it. A signature of the game list catches games added, edited or removed.
const gameTablesCache = new WeakMap();
function gameTablesSignature(data) {
  const games = data.games || [];
  let sig = `${games.length}|${data.currentSeason ?? ""}|${data.stats?.season ?? ""}`;
  for (const g of games) {
    sig += `|${g.id ?? ""}:${g.week ?? ""}:${g.preseason ? 1 : 0}:${g.season ?? ""}:${(g.teams || []).map((t) => `${t.team}${t.score}`).join("")}`;
    for (const k in g.players || {}) sig += `${k[0]}${g.players[k]?.length || 0}`;
    if (g.editedAt || g.updatedAt) sig += String(g.editedAt || g.updatedAt);
  }
  for (const [k, t] of Object.entries(data.stats?.tables || {})) sig += `|${k}:${t?.throughWeek ?? ""}:${t?.updatedAt ?? ""}:${t?.rows?.length ?? 0}`;
  return sig;
}
function gameTables(data = officeData) {
  if (!data || typeof data !== "object") return gameTablesUncached(data);
  const sig = gameTablesSignature(data);
  const hit = gameTablesCache.get(data);
  if (hit && hit.games === data.games && hit.links === data.stats?.links && hit.sig === sig) return hit.tables;
  const tables = gameTablesUncached(data);
  gameTablesCache.set(data, { games: data.games, links: data.stats?.links, sig, tables });
  return tables;
}
function invalidateGameTables(data = officeData) { if (data && typeof data === "object") gameTablesCache.delete(data); }

function gameTablesUncached(data = officeData) {
  const games = countedGames(data);
  // Starting totals per category (a pasted table marked "through week N"; see statBaselineLines in league-core.js).
  const bases = {};
  for (const k of [...boxScoreCategories, "team"]) { const b = statBaselineLines(data, k); if (b) bases[k] = b; }
  if (!games.length && !Object.keys(bases).length) return {};
  const tables = {};
  const gamesFor = (k) => games.filter((game) => gameAfterBaseline(game, bases[k]));
  const usedGames = {};

  // Team totals, laid out like Madden's Team Stats pages (stats.js shows one page at a time: Offense, Defense,
  // Conversions, Red Zone, Penalties, Turnovers). Games played, wins, losses and points come from every game played;
  // the stat columns from pasted starting totals plus the box scores after them.
  const byTeam = new Map();
  const teamEntry = (id) => { if (!byTeam.has(id)) byTeam.set(id, { gp: 0, w: 0, l: 0, t: 0, pf: 0, pa: 0, stats: [] }); return byTeam.get(id); };
  for (const game of games) {
    game.teams.forEach((side, index) => {
      const other = game.teams[1 - index];
      if (!side?.team || !other) return;
      const e = teamEntry(side.team);
      e.gp += 1;
      e[side.score > other.score ? "w" : side.score < other.score ? "l" : "t"] += 1;
      e.pf += side.score;
      e.pa += other.score;
    });
  }
  for (const line of bases.team?.lines || []) if (line.team) teamEntry(line.team).stats.push(line);
  const teamGames = gamesFor("team");
  usedGames.team = teamGames.length;
  const n = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  // Red zone trips aren't in a box score: work them out from touchdowns and the TD rate (else TDs + field goals).
  const rzTrips = (s) => (n(s.redZoneTd) === null ? null : n(s.redZonePct) ? Math.round((s.redZoneTd * 100) / s.redZonePct) : s.redZoneTd + (n(s.redZoneFg) || 0));
  for (const game of teamGames) {
    if (!game.teamStats) continue;
    game.teams.forEach((side, index) => {
      const other = game.teams[1 - index];
      const own = game.teamStats[side.team] || {}, opp = game.teamStats[other?.team] || {};
      if (!Object.keys(own).length && !Object.keys(opp).length) return;
      const sacked = (game.players?.passing || []).filter((r) => r.team === other?.team).map((r) => n(r.sacks)).filter((v) => v !== null);
      const give = n(own.turnovers) ?? (n(own.interceptions) !== null || n(own.fumblesLost) !== null ? (own.interceptions || 0) + (own.fumblesLost || 0) : null);
      const take = n(opp.turnovers) ?? (n(opp.interceptions) !== null || n(opp.fumblesLost) !== null ? (opp.interceptions || 0) + (opp.fumblesLost || 0) : null);
      teamEntry(side.team).stats.push({
        totalYds: n(own.totalYds), totalOffense: n(own.totalOffense) ?? (n(own.passYds) !== null ? own.passYds + (own.rushYds || 0) : null),
        passYds: n(own.passYds), rushYds: n(own.rushYds), passTd: n(own.passTd), rushTd: n(own.rushTd), firstDowns: n(own.firstDowns),
        dTotal: n(opp.totalOffense) ?? (n(opp.passYds) !== null ? opp.passYds + (opp.rushYds || 0) : null), dPass: n(opp.passYds), dRush: n(opp.rushYds),
        dSack: sacked.length ? sum(sacked) : null, dFum: n(opp.fumblesLost), dInt: n(opp.interceptions),
        thirdConv: n(own.thirdConv), thirdAtt: n(own.thirdAtt), fourthConv: n(own.fourthConv), fourthAtt: n(own.fourthAtt), twoPtConv: n(own.twoPtConv), twoPtAtt: n(own.twoPtAtt),
        rzAtt: rzTrips(own), redZoneTd: n(own.redZoneTd), redZoneFg: n(own.redZoneFg), dRzAtt: rzTrips(opp), dRzTd: n(opp.redZoneTd), dRzFg: n(opp.redZoneFg),
        penalties: n(own.penalties), penaltyYds: n(own.penaltyYds),
        give, interceptions: n(own.interceptions), fumblesLost: n(own.fumblesLost), take, takeInt: n(opp.interceptions), fumRec: n(opp.fumblesLost)
      });
    });
  }
  const field = (entry, key) => (anyValue(entry.stats.map((s) => s[key])) ? sum(entry.stats.map((s) => s[key] ?? 0)) : null);
  const pctOf = (a, b) => (a === null || !b ? "" : `${Math.floor((a / b) * 100)}%`); // Madden rounds percentages down
  tables.team = {
    headers: ["Team", "GP", "W", "L", "T", "PF", "PA", "Diff",
      "Total Yds", "Off Yds", "Pass Yds", "Rush Yds", "PPG", "Pass TD", "Rush TD", "1st Downs",
      "Def Total", "Def Pass", "Def Rush", "Pts Allowed", "Sacks", "Def Fum", "Def Int",
      "3DC", "3DA", "3D%", "4DC", "4DA", "4D%", "2PC", "2PA", "2P%",
      "RZ Att", "RZ TD", "RZ FG", "RZ Off%", "Def RZ Att", "Def RZ TD", "Def RZ FG", "RZ Def%",
      "Pen", "Pen Yds",
      "TO Diff", "Give", "Int Thrown", "Fum Lost", "Take", "Take Int", "Fum Rec"],
    rows: [...byTeam.entries()].filter(([team]) => nflTeams.some((t) => t.id === team)).sort((x, y) => teamName(x[0]).localeCompare(teamName(y[0]))).map(([team, e]) => {
      const f = (k) => field(e, k);
      const give = f("give"), take = f("take");
      return [teamName(team), e.gp, e.w, e.l, e.t, e.pf, e.pa, e.gp ? `${e.pf - e.pa > 0 ? "+" : ""}${e.pf - e.pa}` : "",
        f("totalYds"), f("totalOffense"), f("passYds"), f("rushYds"), e.gp ? one(e.pf / e.gp) : "", f("passTd"), f("rushTd"), f("firstDowns"),
        f("dTotal"), f("dPass"), f("dRush"), e.pa, f("dSack"), f("dFum"), f("dInt"),
        f("thirdConv"), f("thirdAtt"), pctOf(f("thirdConv"), f("thirdAtt")), f("fourthConv"), f("fourthAtt"), pctOf(f("fourthConv"), f("fourthAtt")),
        f("twoPtConv"), f("twoPtAtt"), pctOf(f("twoPtConv"), f("twoPtAtt")),
        f("rzAtt"), f("redZoneTd"), f("redZoneFg"), pctOf(f("redZoneTd"), f("rzAtt")), f("dRzAtt"), f("dRzTd"), f("dRzFg"), pctOf(f("dRzTd"), f("dRzAtt")),
        f("penalties"), f("penaltyYds"),
        give !== null && take !== null ? `${take - give > 0 ? "+" : ""}${take - give}` : "", give, f("interceptions"), f("fumblesLost"), take, f("takeInt"), f("fumRec")
      ].map((value) => (typeof value === "number" ? int(value) : String(value ?? "")));
    })
  };
  if (!tables.team.rows.length) delete tables.team;

  // Player totals per category: starting totals first, then the box scores after them. A player is matched by his
  // linked profile when there is one (so "Josh Allen" from a pasted table and "J.Allen" from a box score add up), else by name.
  const idFor = (line) => line.playerId || (typeof findPlayerByName === "function" ? findPlayerByName(data, line.player, line.team)?.player?.id : null);
  for (const categoryKey of boxScoreCategories) {
    const players = new Map();
    const add = (line, gp) => {
      const id = idFor(line);
      const key = `${id || normalizePlayerName(line.player)}|${line.team}${!id && line.dup ? `#${line.dup}` : ""}`;
      const entry = players.get(key) || { player: line.player, team: line.team, id, gp: 0, lines: [] };
      entry.gp += gp;
      entry.lines.push(line);
      players.set(key, entry);
    };
    for (const line of bases[categoryKey]?.lines || []) add(line, line.gp || 0);
    const categoryGames = gamesFor(categoryKey);
    usedGames[categoryKey] = categoryGames.length;
    for (const game of categoryGames) {
      for (const line of game.players?.[categoryKey] || []) add(line, 1);
    }
    if (!players.size) continue;
    const total = (entry, key) => sum(entry.lines.map((line) => line[key]));
    const longest = (entry) => (anyValue(entry.lines.map((line) => line.long)) ? Math.max(...entry.lines.map((line) => line.long ?? 0)) : null);
    const list = [...players.values()];
    // Columns follow the Madden season stats pages (and the pasted tables), then a few averages.
    // DP (downs played) comes from pasted totals; box scores don't carry it.
    const opt = (entry, key) => (anyValue(entry.lines.map((line) => line[key])) ? total(entry, key) : null);
    const half = (n) => (n === null ? "" : one(n).replace(/\.0$/, ""));
    const dp = (entry) => int(opt(entry, "dp"));
    if (categoryKey === "passing") {
      tables.passing = { headers: ["Player", "Team", "GP", "Cmp", "Att", "Yds", "TD", "Int", "Lng", "Sacks", "DP", "Cmp%", "Avg", "Rate"], rows: list.map((e) => {
        const [cmp, att, yds, td, ints] = ["cmp", "att", "yds", "td", "int"].map((k) => total(e, k));
        return [e.player, e.team, int(e.gp), int(cmp), int(att), int(yds), int(td), int(ints), int(longest(e)), int(opt(e, "sacks")), dp(e),
          pctText(cmp, att), att ? one(yds / att) : "", one(passerRating(cmp, att, yds, td, ints))];
      }) };
    } else if (categoryKey === "rushing") {
      tables.rushing = { headers: ["Player", "Team", "GP", "Att", "Yds", "TD", "Fum", "BTK", "YAC", "Lng", "DP", "Avg"], rows: list.map((e) => {
        const [att, yds] = [total(e, "att"), total(e, "yds")];
        return [e.player, e.team, int(e.gp), int(att), int(yds), int(total(e, "td")), int(opt(e, "fumb")), int(opt(e, "btk")), int(opt(e, "yac")), int(longest(e)), dp(e), att ? one(yds / att) : ""];
      }) };
    } else if (categoryKey === "receiving") {
      tables.receiving = { headers: ["Player", "Team", "GP", "Rec", "Yds", "TD", "RAC", "Lng", "DP", "Avg"], rows: list.map((e) => {
        const [rec, yds] = [total(e, "rec"), total(e, "yds")];
        return [e.player, e.team, int(e.gp), int(rec), int(yds), int(total(e, "td")), int(opt(e, "rac")), int(longest(e)), dp(e), rec ? one(yds / rec) : ""];
      }) };
    } else if (categoryKey === "blocking") {
      // Pancakes aren't on the Madden page; the column stays only while some box score has them.
      const pancakes = list.some((e) => opt(e, "pancakes"));
      tables.blocking = { headers: ["Player", "Team", "GP", "Sacks Allowed", "DP", ...(pancakes ? ["Pancakes"] : [])], rows: list.map((e) =>
        [e.player, e.team, int(e.gp), half(total(e, "sacks")), dp(e), ...(pancakes ? [int(opt(e, "pancakes"))] : [])]) };
    } else if (categoryKey === "defense") {
      const intLong = (e) => (anyValue(e.lines.map((line) => line.intLong)) ? Math.max(...e.lines.map((line) => line.intLong ?? 0)) : null);
      tables.defense = { headers: ["Player", "Team", "GP", "Solo", "Ast", "Tkl", "TFL", "Sack", "Int", "Int Yds", "Int Lng", "PD", "FF", "FR", "FR Yds", "Blk", "Sfty", "TD", "DP"], rows: list.map((e) =>
        [e.player, e.team, int(e.gp), int(opt(e, "solo")), int(opt(e, "ast")), int(total(e, "tackles")), half(total(e, "tfl")), half(total(e, "sacks")), int(total(e, "int")),
          int(opt(e, "intYds")), int(intLong(e)), int(total(e, "pd")), int(total(e, "ff")), int(total(e, "fr")), int(opt(e, "frYds")), int(opt(e, "blk")), int(opt(e, "sfty")), int(total(e, "td")), dp(e)]) };
    } else if (categoryKey === "kicking") {
      const split = (e, range) => (anyValue(e.lines.map((line) => line[`fga${range}`])) ? `${total(e, `fgm${range}`)}/${total(e, `fga${range}`)}` : "");
      tables.kicking = { headers: ["Player", "Team", "GP", "FGM", "FGA", "Lng", "XPM", "XPA", "0-29", "30-39", "40-49", "50+", "KO", "KO TB", "DP", "FG%", "Pts"], rows: list.map((e) => {
        const [fgm, fga, xpm, xpa] = ["fgm", "fga", "xpm", "xpa"].map((k) => total(e, k));
        return [e.player, e.team, int(e.gp), int(fgm), int(fga), int(longest(e)), int(xpm), int(xpa), split(e, 29), split(e, 39), split(e, 49), split(e, 50),
          int(opt(e, "ko")), int(opt(e, "koTb")), dp(e), pctText(fgm, fga), int(fgm * 3 + xpm)];
      }) };
    } else if (categoryKey === "punting") {
      const rows = list.filter((e) => total(e, "punts") > 0);
      if (rows.length) tables.punting = { headers: ["Player", "Team", "GP", "Punts", "Yds", "Net Yds", "Blk", "In20", "TB", "Lng", "DP", "Avg", "Net Avg"], rows: rows.map((e) => {
        const [punts, yds] = ["punts", "yds"].map((k) => total(e, k));
        const net = opt(e, "netYds");
        return [e.player, e.team, int(e.gp), int(punts), int(yds), int(net), int(total(e, "blk")), int(total(e, "in20")), int(total(e, "tb")), int(longest(e)), dp(e),
          punts ? one(yds / punts) : "", net !== null && punts ? one(net / punts) : ""];
      }) };
    } else if (categoryKey === "kickReturn" || categoryKey === "puntReturn") {
      const rows = list.filter((e) => total(e, "ret") > 0);
      if (rows.length) tables[categoryKey] = { headers: ["Player", "Team", "GP", categoryKey === "kickReturn" ? "KR" : "PR", "Yds", "TD", "Lng", "DP", "Avg"], rows: rows.map((e) => {
        const [ret, yds] = [total(e, "ret"), total(e, "yds")];
        return [e.player, e.team, int(e.gp), int(ret), int(yds), int(total(e, "td")), int(longest(e)), dp(e), ret ? one(yds / ret) : ""];
      }) };
    } else if (categoryKey === "general") {
      const rows = list.filter((e) => total(e, "snaps") > 0);
      if (rows.length) tables.general = { headers: ["Player", "Team", "GP", "Snaps", "Snaps Per Game"], rows: rows.map((e) => {
        const snaps = total(e, "snaps");
        return [e.player, e.team, int(e.gp), int(snaps), e.gp ? one(snaps / e.gp) : ""];
      }) };
    }
    // Which profile each row is (the name column alone can't tell two same-named players apart).
    if (tables[categoryKey]) tables[categoryKey].playerIds = Object.fromEntries(list.filter((e) => e.id).map((e) => [`${e.player}|${e.team}`, e.id]));
  }
  for (const [k, table] of Object.entries(tables)) {
    table.fromGames = usedGames[k] ?? games.length;
    if (bases[k]) table.throughWeek = bases[k].throughWeek;
  }
  return tables;
}

// The table a stat category shows: box-score totals once games exist, otherwise the pasted table.
function statTableFor(data, key) {
  return gameTables(data)[key] || data.stats?.tables?.[key] || null;
}

const statHeaderKey = (header) => String(header).toUpperCase().replace(/[^A-Z0-9]/g, "");

function statColumn(table, pattern) {
  return table.headers.findIndex((header) => pattern.test(statHeaderKey(header)));
}

function statNameColumn(table) {
  const player = statColumn(table, /^(PLAYER|NAME|PLAYERNAME|FULLNAME)$/);
  if (player !== -1) return player;
  const team = statColumn(table, /^(TEAM|TM|CLUB)$/);
  return team !== -1 ? team : 0;
}

function statTeamColumn(table) {
  return statColumn(table, /^(TEAM|TM|CLUB)$/);
}

function statNumber(text) {
  const cleaned = String(text ?? "").trim().replace(/[,%+]/g, "");
  return cleaned !== "" && /^-?\d*\.?\d+$/.test(cleaned) ? Number(cleaned) : null;
}

// Top players for one stat column: [{name, team, value, display}].
function statLeaders(data, key, pattern, count = 5) {
  const table = statTableFor(data, key);
  if (!table || !table.rows.length) return null;
  const valueIndex = statColumn(table, pattern);
  if (valueIndex === -1) return [];
  const nameIndex = statNameColumn(table);
  const teamIndex = statTeamColumn(table);
  return table.rows
    .map((row) => ({ row, value: statNumber(row[valueIndex]) }))
    .filter(({ value }) => value !== null && value > 0) // a leader needs at least one
    .sort((a, b) => b.value - a.value)
    .slice(0, count)
    .map(({ row, value }) => ({
      name: row[nameIndex] || "—",
      team: teamIndex !== -1 && teamIndex !== nameIndex ? (lookupTeamId(row[teamIndex]) || row[teamIndex] || "") : "",
      value,
      display: row[valueIndex]
    }));
}

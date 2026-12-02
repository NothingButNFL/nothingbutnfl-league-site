// Fills in players' NFL careers before the league (1999 up to the season before the league year) from
// nfl-careers.js (built by tools/build_nfl_careers.py from nflverse). Each season goes into the record book
// (data.careerSeasons) as a row in that season's table, the same as one typed in on the player's Career Stats tab,
// so it can be corrected or removed there. A player is filled once (profile.careerFilled); after that only
// "Fill missing seasons" adds seasons, and it never overwrites one that's already there.
// Uses league-core.js and career-core.js; loads nfl-experience.js and nfl-careers.js when they're needed.
function ncfReady() {
  const load = (src) => new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.onload = resolve;
    script.onerror = () => reject(new Error(`Couldn't load ${src.split("?")[0]}`));
    document.head.append(script);
  });
  return Promise.resolve()
    .then(() => (typeof nflExperienceSnapshot !== "undefined" ? undefined : load("nfl-experience.js?v=fa36c2d5")))
    .then(() => (typeof nflCareerStats !== "undefined" ? undefined : load("nfl-careers.js?v=9f854387")));
}
const ncfLastSeason = () => Math.min(currentLeagueYear() - 1, typeof nflCareerStats !== "undefined" ? nflCareerStats.through : 9999);

// His NFL seasons from the data: [{ year, team, category, values: { key: number } }], or null when he isn't in it.
function ncfLinesFor(player, teamId, position) {
  if (typeof nflCareerStats === "undefined" || typeof matchNflExperience !== "function") return null;
  const record = matchNflExperience(player.name, position || "", teamId && teamId !== freeAgentTeamId ? teamId : null).record;
  const rows = record && nflCareerStats.players[`${record.fullName}|${record.birthDate}`];
  if (!rows) return null;
  const last = ncfLastSeason();
  return rows.filter((r) => r[0] <= last).map(([year, team, category, ...vals]) => {
    const values = {};
    crSpec[category].filter((c) => c.re).forEach((c, i) => { if (vals[i] !== null && vals[i] !== undefined) values[c.key] = vals[i]; });
    return { year: String(year), team: lookupTeamId(team) || team, category, values };
  });
}

// Adds one season row for a player unless the season already has one for him. Works on the record book in place.
function ncfAddRow(data, name, line) {
  const all = data.careerSeasons || (data.careerSeasons = {});
  const season = all[line.year] || (all[line.year] = { tables: {} });
  const spec = crSpec[line.category].filter((c) => c.re);
  let table = season.tables[line.category];
  if (!table) table = season.tables[line.category] = { headers: ["Player", "Team", ...spec.map((c) => c.label)], rows: [] };
  const nameAt = statNameColumn(table);
  const key = normalizePlayerName(name);
  if (table.rows.some((row) => normalizePlayerName(String(row[nameAt] || "")) === key)) return false;
  if (table.rows.length >= 5000) return false;
  if (statTeamColumn(table) === -1 || statTeamColumn(table) === nameAt) { table.headers.push("Team"); table.rows.forEach((r) => r.push("")); }
  for (const c of spec) if (statColumn(table, c.re) === -1) { table.headers.push(c.label); table.rows.forEach((r) => r.push("")); }
  const row = table.headers.map(() => "");
  row[statNameColumn(table)] = name;
  row[statTeamColumn(table)] = String(line.team || "").slice(0, 30);
  for (const c of spec) if (line.values[c.key] !== undefined) row[statColumn(table, c.re)] = String(line.values[c.key]);
  table.rows.push(row);
  return true;
}

// Fills one player. Returns { found, added, years: [first, last] }.
function ncfFillPlayer(data, player, teamId, position, { force = false } = {}) {
  if (!force && player.profile?.careerFilled) return { found: true, added: 0, skipped: true };
  const lines = ncfLinesFor(player, teamId, position);
  if (!lines) return { found: false, added: 0 };
  let added = 0;
  for (const line of lines) if (ncfAddRow(data, player.name, line)) added += 1;
  player.profile = { ...(player.profile || {}), careerFilled: true };
  const years = lines.map((l) => Number(l.year));
  return { found: true, added, years: years.length ? [Math.min(...years), Math.max(...years)] : null };
}

// Every player on a roster or in Player Contracts who hasn't been filled yet.
function ncfFillEveryone(data) {
  const year = currentLeagueYear();
  let players = 0, seasons = 0;
  const everyone = [
    ...nflTeams.flatMap(({ id }) => data.teams[id].roster.map((player) => ({ player, teamId: id, position: seasonEntry(player, year)?.position || "" }))),
    ...(data.contractPlayers || []).map((player) => ({ player, teamId: player.team, position: player.position || "" })),
  ];
  for (const { player, teamId, position } of everyone) {
    if (player.profile?.retired) continue;
    const result = ncfFillPlayer(data, player, teamId, position);
    if (result.added) { players += 1; seasons += result.added; }
  }
  return { players, seasons };
}

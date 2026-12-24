// NBNFL Twitter "Stat Desk": an automated reporter account (not a member) that posts, after each week's box scores,
// which active players are close to a season or career milestone, or about to pass someone on the all-time list.
// Worked out from the stats each time (not saved), like the fans' reactions (fanTweets); a liked one is saved into
// data.tweets under the same id. Each: { id, author, text, date, likes: [], fan: true, reporter: true }.
// Uses league-core.js, stat-totals.js and career-core.js (crTotals, crLiveTables), and nfl-history-leaders.js for the
// all-time lists (without it, they rank league players only).
const statDeskAccount = { name: "NBNFL Stat Desk", handle: "NBNFLStatDesk" };
const statDeskMaxPerWeek = 8;
// [category, key, label, season marks, career marks, "close" = within this much (one good game)]
const statDeskStats = [
  ["passing", "yds", "passing yards", [3000, 4000, 5000], [10000, 20000, 30000, 40000, 50000, 60000, 70000, 80000], 300],
  ["passing", "td", "TD passes", [25, 30, 40, 50], [50, 100, 150, 200, 250, 300, 400, 500], 3],
  ["rushing", "yds", "rushing yards", [1000, 1500, 2000], [5000, 7500, 10000, 12500, 15000], 120],
  ["rushing", "td", "rushing TDs", [10, 15, 20], [25, 50, 75, 100], 2],
  ["receiving", "rec", "catches", [75, 100, 125], [250, 500, 750, 1000], 7],
  ["receiving", "yds", "receiving yards", [1000, 1500, 2000], [5000, 7500, 10000, 12500, 15000], 110],
  ["receiving", "td", "receiving TDs", [10, 15], [25, 50, 75, 100], 2],
  ["defense", "sacks", "sacks", [10, 15, 20], [25, 50, 75, 100, 125, 150], 1.5],
  ["defense", "int", "interceptions", [5, 8, 10], [10, 20, 30, 40, 50], 1],
  ["defense", "tkl", "tackles", [100, 150], [250, 500, 750, 1000, 1250, 1500], 12]
];
// Career totals the way Career Stats adds them up: a player's NFL career before the league (nfl-history-leaders.js,
// the all-time leaders through its last season) plus his league seasons after it; everyone else, the league's own
// total. Retired leaders the league doesn't have are added too.
function statDeskCareers(data, cat, key, career) {
  const book = typeof nflHistoryLeaders !== "undefined" ? nflHistoryLeaders : null;
  const list = book?.leaders?.[cat]?.[key];
  if (!list) return career;
  const recentSeasons = Object.fromEntries(Object.entries(data.careerSeasons || {}).filter(([y]) => Number(y) > book.through));
  let recent = [];
  try { recent = crTotals({ ...data, careerSeasons: recentSeasons }, cat); } catch { recent = []; }
  const after = new Map(recent.map((p) => [p.key, p.t[key] || 0]));
  const out = new Map(career.map((p) => [p.key, p]));
  for (const [name, total] of list) {
    const k = normalizePlayerName(name);
    const sum = total + (after.get(k) || 0);
    const p = out.get(k);
    out.set(k, p ? { ...p, t: { ...p.t, [key]: Math.max(sum, p.t[key] || 0) } } : { key: k, name, t: { [key]: sum } });
  }
  return [...out.values()];
}
function statDeskTweets(data) {
  if (typeof crTotals !== "function" || typeof crLiveTables !== "function") return [];
  const games = (typeof allCountedGames === "function" ? allCountedGames(data) : data.games || [])
    .filter((g) => Array.isArray(g.teams) && g.teams.length === 2 && Number.isInteger(Number(g.week)) && Number(g.week) >= 1);
  const season = playoffSeason(data);
  const thisSeason = games.filter((g) => { try { return boxSeason(data, g).season === season; } catch { return true; } });
  if (!thisSeason.length) return [];
  const week = Math.max(...thisSeason.map((g) => Number(g.week)));
  const weekGames = thisSeason.filter((g) => Number(g.week) === week);
  const last = Math.max(...weekGames.map((g) => Date.parse(g.addedAt || "") || Date.parse(`${g.date || localDateString()}T23:00:00`) || 0));
  // Posted 45 minutes after the week's last box score went in, so a week entered in one sitting is read as a whole.
  const at = (last || Date.now()) + 45 * 60000;
  if (Date.now() < at) return [];
  const date = new Date(at).toISOString();
  const left = Math.max(0, regularSeasonWeeks - Math.min(week, regularSeasonWeeks));
  // Active players: on a roster (or a free agent) and not retired.
  const active = new Map();
  for (const { id } of nflTeams) for (const p of data.teams?.[id]?.roster || []) if (!p.profile?.retired) active.set(normalizePlayerName(p.name), id);
  const fmt = (v, key) => (key === "sacks" ? String(Math.round(v * 2) / 2) : Math.round(v).toLocaleString("en-US"));
  const pretty = (name) => String(name).replace(/^([A-Z])\.(?=[A-Za-z]{2})/, "$1. "); // J.Allen → J. Allen
  const one = { "TD passes": "TD pass", "rushing TDs": "rushing TD", "receiving TDs": "receiving TD", catches: "catch", sacks: "sack", interceptions: "interception", tackles: "tackle" };
  const unit = (label, n) => (n === 1 ? one[label] || label : label);
  const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th"}`;
  const hash = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  // This season's totals: the season in progress alone.
  const seasonOnly = { ...data, careerSeasons: {} };
  const items = [];
  for (const [cat, key, label, seasonMarks, careerMarks, close] of statDeskStats) {
    let career = [], now = [];
    try { career = crTotals(data, cat); now = crTotals(seasonOnly, cat); } catch { continue; }
    career = statDeskCareers(data, cat, key, career);
    // Season milestones (only while there are games left).
    if (left > 0) for (const p of now) {
      const team = active.get(p.key);
      const cur = p.t[key] || 0;
      if (!team || !cur) continue;
      const mark = seasonMarks.find((m) => cur < m);
      if (!mark || mark - cur > close) continue;
      const gap = mark - cur;
      const id = `sd-${season}-w${week}-s-${cat}-${key}-${p.key}`;
      const v = hash(id) % 3;
      const text = [
        `📈 ${pretty(p.name)} is ${fmt(gap, key)} ${unit(label, gap)} away from ${fmt(mark, key)} on the season (${fmt(cur, key)} through Week ${week}). ${left} game${left === 1 ? "" : "s"} left. #${team}`,
        `Milestone watch: ${pretty(p.name)} needs ${fmt(gap, key)} more ${unit(label, gap)} to hit ${fmt(mark, key)} this year. He's at ${fmt(cur, key)}. #${team}`,
        `${fmt(mark, key)} ${label} is in sight for ${pretty(p.name)}: ${fmt(gap, key)} to go with ${left} game${left === 1 ? "" : "s"} left. #${team} 👀`
      ][v];
      items.push({ id, kind: id.split("-")[3], who: `${p.key}|${cat}|${key}`, team, text, score: 1 - gap / close + (mark / seasonMarks[seasonMarks.length - 1]) * 0.3 });
    }
    // Career milestones.
    for (const p of career) {
      const team = active.get(p.key);
      const cur = p.t[key] || 0;
      if (!team || !cur) continue;
      const mark = careerMarks.find((m) => cur < m);
      if (!mark || mark - cur > close) continue;
      const gap = mark - cur;
      const id = `sd-${season}-w${week}-c-${cat}-${key}-${p.key}`;
      const v = hash(id) % 2;
      const text = [
        `🏈 Career watch: ${pretty(p.name)} is ${fmt(gap, key)} ${unit(label, gap)} shy of ${fmt(mark, key)} for his career (${fmt(cur, key)}). #${team}`,
        `${pretty(p.name)} can reach ${fmt(mark, key)} career ${label} with ${fmt(gap, key)} more. He's at ${fmt(cur, key)}. #${team} 📊`
      ][v];
      items.push({ id, kind: id.split("-")[3], who: `${p.key}|${cat}|${key}`, team, text, score: 1.2 - gap / close + Math.min(0.5, mark / careerMarks[careerMarks.length - 1]) });
    }
    // Passing someone on the all-time list (top 50): the player right ahead, within a game's worth. The whole NFL, as
    // on Career Stats (statDeskCareers).
    const pool = career.filter((p) => (p.t[key] || 0) > 0);
    const ranked = pool.sort((a, b) => b.t[key] - a.t[key]).slice(0, 50);
    // Among active players: the same list, active players only.
    const activeRanked = pool.filter((p) => active.has(p.key)).sort((a, b) => b.t[key] - a.t[key]);
    const activeRank = new Map(activeRanked.map((p, i) => [p.key, i + 1]));
    const amongActive = (p) => { const r = activeRank.get(p.key); return r ? ` He's ${ordinal(r)} among active players.` : ""; };
    for (let i = 1; i < ranked.length; i += 1) {
      const p = ranked[i], ahead = ranked[i - 1];
      const team = active.get(p.key);
      if (!team) continue;
      const gap = ahead.t[key] - p.t[key];
      if (gap <= 0 || gap > close) continue;
      const id = `sd-${season}-w${week}-p-${cat}-${key}-${p.key}`;
      const aheadTeam = active.get(ahead.key);
      const v = hash(id) % 2;
      const text = [
        `📊 All-time chase: ${pretty(p.name)} (${fmt(p.t[key], key)}) is ${fmt(gap, key)} ${unit(label, gap)} behind ${pretty(ahead.name)} (${fmt(ahead.t[key], key)}) for ${ordinal(i)} on the career list.${amongActive(p)} #${team}${aheadTeam && aheadTeam !== team ? ` #${aheadTeam}` : ""}`,
        `${pretty(p.name)} is ${fmt(gap, key)} ${unit(label, gap)} from passing ${pretty(ahead.name)} for ${ordinal(i)} all-time (${fmt(p.t[key], key)} to ${fmt(ahead.t[key], key)}).${amongActive(p)} #${team}`
      ][v];
      items.push({ id, kind: id.split("-")[3], who: `${p.key}|${cat}|${key}`, team, text, score: 1.1 - gap / close + (50 - i) / 50 });
    }
    // Passing someone among active players (top 25): the active player right ahead, within a game's worth.
    for (let i = 1; i < Math.min(activeRanked.length, 25); i += 1) {
      const p = activeRanked[i], ahead = activeRanked[i - 1];
      const team = active.get(p.key), aheadTeam = active.get(ahead.key);
      const gap = ahead.t[key] - p.t[key];
      if (gap <= 0 || gap > close) continue;
      const id = `sd-${season}-w${week}-a-${cat}-${key}-${p.key}`;
      const v = hash(id) % 2;
      const text = [
        `🏃 Active leaders: ${pretty(p.name)} (${fmt(p.t[key], key)}) is ${fmt(gap, key)} ${unit(label, gap)} behind ${pretty(ahead.name)} (${fmt(ahead.t[key], key)}) for ${ordinal(i)} among active players in career ${label}. #${team}${aheadTeam && aheadTeam !== team ? ` #${aheadTeam}` : ""}`,
        `${pretty(p.name)} can pass ${pretty(ahead.name)} for ${ordinal(i)} in career ${label} among active players with ${fmt(gap, key)} more (${fmt(p.t[key], key)} to ${fmt(ahead.t[key], key)}). #${team}`
      ][v];
      items.push({ id, kind: "a", who: `${p.key}|${cat}|${key}`, team, text, score: 1.05 - gap / close + (25 - i) / 25 });
    }
  }
  // The best few each week, one per player and stat.
  // A mix: at most 3 of each kind (season mark, career mark, all-time chase, active-players chase).
  const seen = new Set(), kinds = {};
  return items.sort((a, b) => b.score - a.score).filter((it) => {
    if (seen.has(it.who) || (kinds[it.kind] || 0) >= 3) return false;
    seen.add(it.who);
    kinds[it.kind] = (kinds[it.kind] || 0) + 1;
    return true;
  }).slice(0, statDeskMaxPerWeek).map((it, i) => ({
    id: it.id.slice(0, 80), author: statDeskAccount.name,
    text: it.text.replace(/\s+/g, " ").trim().slice(0, tweetLimits.text), date: new Date(Date.parse(date) + i * 60000).toISOString(),
    likes: [], fan: true, reporter: true
  }));
}

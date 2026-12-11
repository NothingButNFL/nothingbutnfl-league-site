// Admin: Top Players. Shows every player's Top Players points for a week (league-core.js potwRanked) and the four
// picks, and lets the commissioner replace a points leader with his own pick (data.potwOverrides).
const tpSeason = document.querySelector("#tp-season");
const tpWeek = document.querySelector("#tp-week");
const tpShow = document.querySelector("#tp-show");
const tpPicksBox = document.querySelector("#tp-picks");
const tpTables = document.querySelector("#tp-tables");
const tpStatus = document.querySelector("#tp-status");
const tpNotice = document.querySelector("#tp-notice");
const tpNote = document.querySelector("#tp-week-note");

let officeData = emptyOfficeData();
let tpCanSave = siteMayEditPage();
try {
  officeData = readStoredOffice() || emptyOfficeData();
} catch (error) {
  tpCanSave = false;
  tpNotice.hidden = false;
  tpNotice.textContent = error instanceof SyntaxError
    ? "Saved league data could not be read, so picks can't be changed. It has not been overwritten."
    : `${error.message || "Browser storage is unavailable."} Picks can't be changed.`;
}
if (!tpCanSave && tpNotice.hidden) {
  tpNotice.hidden = false;
  tpNotice.textContent = "Only commissioners can change the picks. You can still look at the points.";
}

const tpEl = (tag, className, text) => { const e = document.createElement(tag); if (className) e.className = className; if (text !== undefined) e.textContent = text; return e; };
const tpSlots = [["AFC", "offense"], ["NFC", "offense"], ["AFC", "defense"], ["NFC", "defense"]];
const tpSlotName = (conf, side) => `${conf} ${side === "offense" ? "Offense" : "Defense"}`;

// Box scores grouped by season and week.
function tpGroups() {
  const groups = new Map();
  for (const g of allCountedGames(officeData)) {
    if (g.teams?.length !== 2 || !Number.isInteger(g.week) || g.week < 1 || g.week > 22) continue;
    const season = boxSeason(officeData, g).season;
    if (!groups.has(season)) groups.set(season, new Map());
    const weeks = groups.get(season);
    if (!weeks.has(g.week)) weeks.set(g.week, []);
    weeks.get(g.week).push(g);
  }
  return groups;
}

function tpFillSelects(keepSeason, keepWeek) {
  const groups = tpGroups();
  const seasons = [...groups.keys()].sort((a, b) => b - a);
  tpSeason.replaceChildren(...seasons.map((s) => new Option(String(s), String(s))));
  if (!seasons.length) return false;
  tpSeason.value = String(seasons.includes(keepSeason) ? keepSeason : seasons[0]);
  const weeks = [...groups.get(Number(tpSeason.value)).keys()].sort((a, b) => a - b);
  tpWeek.replaceChildren(...weeks.map((w) => new Option(potwWeekName(w), String(w))));
  tpWeek.value = String(weeks.includes(keepWeek) ? keepWeek : weeks[weeks.length - 1]);
  return true;
}

function tpSave(message) {
  try {
    writeStoredOffice(officeData);
    tpStatus.textContent = message;
    return true;
  } catch (error) {
    tpStatus.textContent = `Could not save: ${error.message}. Nothing was changed.`;
    officeData = readStoredOffice() || emptyOfficeData();
    return false;
  }
}

function tpSetPick(season, week, conf, side, player) {
  const list = (officeData.potwOverrides || []).filter((o) => !(o.season === season && o.week === week && o.conf === conf && o.side === side));
  if (player) {
    const entry = { season, week, conf, side, name: player.name, team: player.team };
    if (player.playerId) entry.playerId = player.playerId;
    list.push(entry);
  }
  const before = officeData.potwOverrides;
  officeData.potwOverrides = list;
  const label = `${tpSlotName(conf, side)}, ${season} ${potwWeekName(week)}`;
  if (!tpSave(player ? `${player.name} is now the ${label} Top Player.` : `${label} is back to the points leader.`)) officeData.potwOverrides = before;
  tpRender();
}

// Is this week shown on the Overview yet? (the season in play only shows weeks whose games are all logged)
function tpWeekShown(season, week) {
  return weeklyAwardWinners(officeData).some((a) => a.season === season && a.week === week);
}

function tpRender() {
  if (!tpFillSelects(Number(tpSeason.value), Number(tpWeek.value))) {
    tpNote.textContent = "No box scores yet. Points show up here once box scores are added under Season Stats.";
    tpPicksBox.replaceChildren();
    tpTables.replaceChildren();
    return;
  }
  const season = Number(tpSeason.value), week = Number(tpWeek.value);
  const games = tpGroups().get(season).get(week);
  const ranked = potwRanked(games);
  const picks = potwPicks(games, officeData);
  tpNote.textContent = `${season} ${potwWeekName(week)} · ${games.length} game${games.length === 1 ? "" : "s"}. ` +
    (tpWeekShown(season, week) ? "These picks show on the Overview and player profiles."
      : "This week isn't on the Overview yet: it shows once every scheduled game for the week has a box score.");

  // The four picks.
  tpPicksBox.replaceChildren(...picks.map(({ conf, side, player, manual }) => {
    const card = tpEl("article", `tp-pick${manual ? " is-manual" : ""}`);
    const head = tpEl("div", "tp-pick-head");
    head.append(tpEl("span", "tp-pick-slot", tpSlotName(conf, side).toUpperCase()), tpEl("span", `tp-pick-tag${manual ? " is-manual" : ""}`, manual ? "YOUR PICK" : "POINTS LEADER"));
    card.append(head);
    if (!player) { card.append(tpEl("p", "tp-pick-empty", "No eligible players this week")); return card; }
    const list = ranked[conf][side];
    const pts = list.find((p) => normalizePlayerName(p.name) === normalizePlayerName(player.name) && p.team === player.team)?.points;
    const name = tpEl("p", "tp-pick-name");
    name.append(tpEl("strong", "", player.name), ` ${player.team}`);
    card.append(name, tpEl("p", "tp-pick-line", potwStatLine(player.values, side)));
    const foot = tpEl("div", "tp-pick-foot");
    foot.append(tpEl("span", "tp-pick-points", pts !== undefined ? `${pts.toFixed(1)} pts` : ""));
    if (manual && list[0]) {
      foot.append(tpEl("span", "tp-pick-leader", `Leader: ${list[0].name} (${list[0].points.toFixed(1)})`));
      if (tpCanSave) {
        const reset = tpEl("button", "workspace-button", "Use points leader");
        reset.type = "button";
        reset.addEventListener("click", () => tpSetPick(season, week, conf, side, null));
        foot.append(reset);
      }
    }
    card.append(foot);
    return card;
  }));

  // Ranked points tables.
  const limit = tpShow.value === "all" ? Infinity : Number(tpShow.value);
  tpTables.replaceChildren(...tpSlots.map(([conf, side]) => {
    const pick = picks.find((p) => p.conf === conf && p.side === side)?.player;
    const isPick = (p) => pick && normalizePlayerName(p.name) === normalizePlayerName(pick.name) && p.team === pick.team;
    const panel = tpEl("div", "tp-table-panel");
    const list = ranked[conf][side];
    panel.append(tpEl("h3", "tp-table-title", `${tpSlotName(conf, side)} · ${list.length} player${list.length === 1 ? "" : "s"}`));
    if (!list.length) { panel.append(tpEl("p", "empty-state", "No players.")); return panel; }
    const table = tpEl("table", "tp-table");
    const thead = table.createTHead().insertRow();
    for (const h of ["#", "Player", "Team", "Base", "Win +10%", "Points", "Stats", ""]) thead.append(tpEl("th", "", h));
    const body = table.createTBody();
    list.slice(0, limit).forEach((p, i) => {
      const row = body.insertRow();
      if (isPick(p)) row.className = "is-pick";
      row.insertCell().textContent = String(i + 1);
      const nameCell = row.insertCell();
      const found = p.playerId ? findPlayerById(officeData, p.playerId) : findPlayerByName(officeData, p.name, p.team);
      if (found?.player?.id) {
        const a = tpEl("a", "", p.name);
        a.href = `player.html?id=${encodeURIComponent(found.player.id)}`;
        nameCell.append(a);
      } else nameCell.textContent = p.name;
      row.insertCell().textContent = p.team;
      row.insertCell().textContent = p.base.toFixed(1);
      row.insertCell().textContent = p.won ? `+${(p.points - p.base).toFixed(1)}` : "—";
      row.insertCell().textContent = p.points.toFixed(1);
      row.insertCell().textContent = potwStatLine(p.values, side);
      const act = row.insertCell();
      if (isPick(p)) act.append(tpEl("span", "tp-current", "Top Player"));
      else if (tpCanSave) {
        const btn = tpEl("button", "workspace-button", "Make Top Player");
        btn.type = "button";
        btn.addEventListener("click", () => tpSetPick(season, week, conf, side, i === 0 ? null : p));
        act.append(btn);
      }
    });
    const wrap = tpEl("div", "table-scroll");
    wrap.append(table);
    panel.append(wrap);
    return panel;
  }));
}

tpSeason.addEventListener("change", () => { tpWeek.value = ""; tpRender(); });
tpWeek.addEventListener("change", tpRender);
tpShow.addEventListener("change", tpRender);
tpRender();

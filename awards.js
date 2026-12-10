// League Awards. Entries live in officeData.awards (league-core.js).
const awardsGrid = document.querySelector("#awards-grid");
const awardsRows = document.querySelector("#awards-rows");
const awardsStatus = document.querySelector("#awards-status");
const awardsNotice = document.querySelector("#awards-storage-notice");
const awardsEmpty = document.querySelector("#awards-empty");
const awardsSeasonSelect = document.querySelector("#awards-season");
const awardsForm = document.querySelector("#awards-form");

let officeData = emptyOfficeData();
let canSave = siteMayEditPage(); // nfl.nbn.today: who may change this page (teams.js)
try {
  officeData = readStoredOffice() || emptyOfficeData();
} catch (error) {
  canSave = false;
  awardsNotice.textContent = error instanceof SyntaxError
    ? "Saved front-office data could not be read. It has not been overwritten; restore a valid backup from a team sheet."
    : `${error.message || "Browser storage is unavailable."} No saved data was changed.`;
}
if (!Array.isArray(officeData.awards)) officeData.awards = [];

const thisSeason = () => officeData.standings?.season || currentLeagueYear();
let viewSeason = thisSeason();

function save(message) {
  try {
    writeStoredOffice(officeData);
    awardsStatus.textContent = message;
  } catch (error) {
    awardsStatus.textContent = `Could not save: ${error.message}.`;
  }
}

const presetRank = (award) => { const i = awardPresets.indexOf(award); return i === -1 ? awardPresets.length : i; };

// Every season from now back ten years (or to the oldest saved award) is listed, so past winners can be set.
function fillSeasons() {
  const now = thisSeason();
  const saved = officeData.awards.map((a) => a.season);
  const oldest = Math.min(now - 10, viewSeason, ...saved);
  const newest = Math.max(now, viewSeason, ...saved);
  const years = [];
  for (let year = newest; year >= oldest; year -= 1) years.push(year);
  awardsSeasonSelect.replaceChildren(...years.map((year) => {
    const set = officeData.awards.filter((a) => a.season === year && awardPresets.includes(a.award)).length;
    const label = `${year}${year === now ? " (current)" : ""}${set ? ` · ${set} of ${awardPresets.length} set` : ""}`;
    return new Option(label, String(year));
  }));
  awardsSeasonSelect.value = String(viewSeason);
}

function teamTag(teamId, teamText = "") {
  // A team from earlier NFL history shows as written (linked to today's franchise when there is one).
  if (teamText) {
    if (!teamId) return Object.assign(document.createElement("span"), { className: "txn-team award-old-team", textContent: teamText });
    const old = document.createElement("a");
    old.className = "txn-team award-old-team";
    old.href = `team.html?team=${encodeURIComponent(teamId)}`;
    old.title = `Now the ${teamName(teamId)}`;
    old.textContent = teamText;
    return old;
  }
  if (!teamId) return document.createTextNode("");
  const link = document.createElement("a");
  link.className = "txn-team";
  link.href = `team.html?team=${encodeURIComponent(teamId)}`;
  link.title = teamName(teamId);
  link.textContent = teamId;
  return link;
}

function winnerNode(entry) {
  const found = findPlayerByName(officeData, entry.winner, entry.teamId || undefined);
  if (found) {
    const link = document.createElement("a");
    link.className = "player-name-link";
    link.href = profileUrl(found.player.id);
    link.textContent = entry.winner;
    return link;
  }
  return document.createTextNode(entry.winner);
}

function renderAwards() {
  if (typeof renderOldTeams === "function") queueMicrotask(renderOldTeams);
  fillSeasons();
  const seasonLabel = document.querySelector("#awards-season-label"); if (seasonLabel) seasonLabel.textContent = String(viewSeason);
  document.querySelector("#awards-prev").disabled = viewSeason <= 1920;
  document.querySelector("#awards-next").disabled = viewSeason >= thisSeason();
  const past = document.querySelector("#awards-past-note");
  past.hidden = viewSeason >= thisSeason();
  past.textContent = `You're viewing the ${viewSeason} season. Click any award to set its ${viewSeason} winner.`;
  const seasonAwards = officeData.awards.filter((a) => a.season === viewSeason);
  const names = [...new Set([...awardPresets, ...seasonAwards.map((a) => a.award)])].sort((a, b) => presetRank(a) - presetRank(b));
  awardsGrid.replaceChildren(...names.map((award) => {
    const entry = seasonAwards.find((a) => a.award === award);
    const card = document.createElement("button");
    card.type = "button";
    const info = awardDetails(award);
    card.className = `award-card${entry ? "" : " is-open"}${info?.about ? " is-named" : ""}`;
    card.dataset.award = award;
    card.title = entry ? `Change the ${award} winner` : `Set the ${viewSeason} ${award}`;
    const label = document.createElement("span");
    label.className = "award-name";
    if (info && !info.about) {
      const short = document.createElement("b");
      short.className = "award-short";
      short.textContent = info.short;
      label.append(short, award);
    } else {
      label.textContent = award;
    }
    if (info?.about) {
      const about = document.createElement("span");
      about.className = "award-about";
      about.textContent = info.about;
      label.append(about);
    }
    const winner = document.createElement("strong");
    winner.className = "award-winner";
    winner.textContent = entry ? entry.winner : "To be announced";
    const meta = document.createElement("span");
    meta.className = "award-meta";
    meta.textContent = entry ? [entry.position, entry.teamText || (entry.teamId ? teamName(entry.teamId) : "")].filter(Boolean).join(" · ") : "Click to set the winner";
    card.append(label, winner, meta);
    if (entry && statTiles(entry.line).length) card.append(statTilesNode(entry.line));
    else if (entry?.notes) {
      const notes = document.createElement("span");
      notes.className = "award-notes";
      notes.textContent = entry.notes;
      card.append(notes);
    }
    return card;
  }));

  // History table.
  const sortedAll = [...officeData.awards].sort((a, b) => b.season - a.season || presetRank(a.award) - presetRank(b.award) || a.award.localeCompare(b.award));
  fillFilters();
  const all = sortedAll.filter((a) => (!filterSeason.value || a.season === Number(filterSeason.value)) && (!filterAward.value || a.award === filterAward.value));
  const filtering = Boolean(filterSeason.value || filterAward.value);
  document.querySelector("#awards-filter-clear").hidden = !filtering;
  document.querySelector("#awards-filter-count").textContent = filtering ? `${all.length} of ${sortedAll.length} award${sortedAll.length === 1 ? "" : "s"}` : `${sortedAll.length} award${sortedAll.length === 1 ? "" : "s"}`;
  awardsRows.replaceChildren(...all.map((entry) => {
    const tr = document.createElement("tr");
    tr.dataset.awardId = entry.id;
    tr.insertCell().textContent = String(entry.season);
    const award = tr.insertCell();
    award.className = "award-cell-name";
    const details = awardDetails(entry.award);
    award.textContent = details ? `${entry.award} (${details.about || details.short})` : entry.award;
    const winner = tr.insertCell();
    winner.className = "award-cell-winner";
    winner.append(winnerNode(entry));
    if (entry.position) {
      const pos = document.createElement("small");
      pos.textContent = ` ${entry.position}`;
      winner.append(pos);
    }
    tr.insertCell().append(teamTag(entry.teamId, entry.teamText));
    const stats = tr.insertCell();
    stats.className = "award-cell-stats";
    if (statTiles(entry.line).length) stats.append(statTilesNode(entry.line));
    else stats.textContent = entry.notes || "—";
    const actions = tr.insertCell();
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "row-delete";
    remove.dataset.action = "remove";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `Remove the ${entry.season} ${entry.award}`);
    remove.disabled = !canSave;
    actions.append(remove);
    return tr;
  }));
  awardsEmpty.hidden = all.length > 0;
  awardsEmpty.textContent = sortedAll.length ? "No awards match these filters." : "No awards yet. Click an award above to name its first winner.";
}

// ---- History filters ----
const filterSeason = document.querySelector("#awards-filter-season");
const filterAward = document.querySelector("#awards-filter-award");
function fillFilters() {
  const keepSeason = filterSeason.value, keepAward = filterAward.value;
  const years = [...new Set(officeData.awards.map((a) => a.season))].sort((a, b) => b - a);
  filterSeason.replaceChildren(new Option("All seasons", ""), ...years.map((y) => new Option(String(y), String(y))));
  filterSeason.value = years.includes(Number(keepSeason)) ? keepSeason : "";
  const names = [...new Set([...awardPresets, ...officeData.awards.map((a) => a.award)])].sort((a, b) => presetRank(a) - presetRank(b) || a.localeCompare(b));
  filterAward.replaceChildren(new Option("All awards", ""), ...names.map((name) => {
    const info = awardDetails(name);
    return new Option(info ? `${name} (${info.about || info.short})` : name, name);
  }));
  filterAward.value = names.includes(keepAward) ? keepAward : "";
}
filterSeason.addEventListener("change", renderAwards);
filterAward.addEventListener("change", renderAwards);
document.querySelector("#awards-filter-clear").addEventListener("click", () => { filterSeason.value = ""; filterAward.value = ""; renderAwards(); });

function showSeason(year) {
  viewSeason = year;
  awardsForm.elements.season.value = String(year);
  renderAwards();
}
awardsSeasonSelect.addEventListener("change", () => showSeason(Number(awardsSeasonSelect.value)));
document.querySelector("#awards-step").addEventListener("click", (event) => {
  const button = event.target.closest("[data-step]");
  if (button) showSeason(viewSeason + Number(button.dataset.step));
});
document.querySelector("#awards-jump").addEventListener("submit", (event) => {
  event.preventDefault();
  const input = document.querySelector("#awards-jump-year");
  if (!input.reportValidity()) return;
  showSeason(Number(input.value));
  input.value = "";
});

function openForm(award, entry) {
  const f = awardsForm.elements;
  f.season.value = String(viewSeason);
  f.award.value = award;
  f.winner.value = entry?.winner || "";
  f.team.value = entry?.teamId || "";
  f.position.value = entry?.position || "";
  showStatBoxes(award);
  writeStatInputs(awardsForm, allStatKeys, entry?.line);
  f.tradeDetails.value = isTradeAward(award) ? entry?.notes || "" : "";
  document.querySelector("#awards-form-title").textContent = entry ? `Change the ${viewSeason} ${award}` : `Set the ${viewSeason} ${award}`;
  document.querySelector("#awards-editor").scrollIntoView({ behavior: "smooth", block: "center" });
  f.winner.focus({ preventScroll: true });
}

awardsGrid.addEventListener("click", (event) => {
  const card = event.target.closest("[data-award]");
  if (!card || !canSave) return;
  const award = card.dataset.award;
  openForm(award, officeData.awards.find((a) => a.season === viewSeason && a.award === award));
});

awardsRows.addEventListener("click", async (event) => {
  const button = event.target.closest('[data-action="remove"]');
  const tr = button?.closest("tr");
  const entry = tr && officeData.awards.find(({ id }) => id === tr.dataset.awardId);
  if (!entry || !canSave) return;
  const ok = await confirmAction(`Remove ${entry.winner} as the ${entry.season} ${entry.award}?`, { confirmLabel: "Remove award", danger: true });
  if (!ok) return;
  officeData.awards = officeData.awards.filter(({ id }) => id !== entry.id);
  save(`${entry.season} ${entry.award} removed.`);
  renderAwards();
});

// ---- Form ----
document.querySelector("#award-presets").append(...awardInfo.map(({ name, short, about }) => {
  const option = document.createElement("option");
  option.value = name;
  option.label = about || short;
  return option;
}));
awardsForm.elements.team.append(new Option("No team", ""), ...nflTeams.map(({ id, name }) => new Option(`${name} (${id})`, id)));

function fillPlayerSuggestions() {
  const year = currentLeagueYear();
  const people = [];
  for (const { id } of nflTeams) {
    for (const player of officeData.teams[id].roster) people.push({ name: player.name, teamId: id, position: (player.seasons[year] || {}).position || "" });
  }
  for (const player of officeData.contractPlayers || []) people.push({ name: player.name, teamId: player.team, position: player.position || "" });
  for (const member of officeData.members || []) people.push({ name: member.name, teamId: member.teamId, position: member.role || "" });
  const seen = new Set();
  document.querySelector("#award-players").replaceChildren(...people.filter((p) => !seen.has(p.name) && seen.add(p.name)).map((p) => {
    const option = document.createElement("option");
    option.value = p.name;
    option.label = [p.position, p.teamId && p.teamId !== freeAgentTeamId ? p.teamId : ""].filter(Boolean).join(" · ");
    return option;
  }));
  return people;
}
let suggestionPeople = fillPlayerSuggestions();

// Picking a known player fills team and position.
awardsForm.elements.winner.addEventListener("change", () => {
  const key = normalizePlayerName(awardsForm.elements.winner.value);
  const matches = suggestionPeople.filter((p) => normalizePlayerName(p.name) === key);
  if (matches.length !== 1) return;
  const [match] = matches;
  if (match.teamId && nflTeams.some(({ id }) => id === match.teamId)) awardsForm.elements.team.value = match.teamId;
  if (!awardsForm.elements.position.value && match.position && match.position.length <= 10) awardsForm.elements.position.value = match.position;
});

// ---- Stat boxes ----
// Coach and GM awards record the team's season; every other award records the player's season.
const allStatKeys = [...playerStatKeys, ...recordStatKeys];
const isTeamAward = (award) => awardDetails(award)?.kind === "team";
const statKeysFor = (award) => isTeamAward(award) ? recordStatKeys : playerStatKeys;
const statFill = document.querySelector("#award-stats-fill");
let shownKind = null;

// The Hershel Walker Award (Fleece Of The Year) is for a trade: trade details instead of stat boxes.
const isTradeAward = (award) => awardDetails(award)?.kind === "trade";
const tradeFields = document.querySelector("#award-trade-fields");
const tradePick = document.querySelector("#award-trade-pick");
function fillTradePicker() {
  const trades = (officeData.transactions || []).filter((t) => t.type === "trade")
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || (b.tradeNumber || 0) - (a.tradeNumber || 0)).slice(0, 300);
  tradePick.replaceChildren(new Option(trades.length ? "Choose a trade…" : "No trades logged yet", ""),
    ...trades.map((t) => new Option(`${t.tradeNumber ? `Trade ${t.tradeNumber}` : "Trade"} · ${t.date} · ${(t.teams || []).join(", ")}`, t.id)));
  tradePick.disabled = !trades.length || !canSave;
}
tradePick.addEventListener("change", () => {
  const t = (officeData.transactions || []).find((x) => x.id === tradePick.value);
  if (!t) return;
  const text = t.sides?.length ? tradeDetailsText(t) : t.details || "";
  awardsForm.elements.tradeDetails.value = text.slice(0, awardTextLimits.notes);
  if (!awardsForm.elements.team.value && t.teams?.length === 1) awardsForm.elements.team.value = t.teams[0];
  awardsStatus.textContent = `Trade details filled from ${t.tradeNumber ? `Trade ${t.tradeNumber}` : "the trade"}. Edit them if you like.`;
  tradePick.value = "";
});

function showStatBoxes(award) {
  const trade = isTradeAward(award);
  tradeFields.hidden = !trade;
  document.querySelector(".award-stats-fields:not(.award-trade-fields)").hidden = trade;
  if (trade) fillTradePicker();
  const kind = isTeamAward(award) ? "team" : "player";
  if (kind !== shownKind) {
    const keep = readStatInputs(awardsForm, allStatKeys);
    document.querySelector("#award-stat-inputs").replaceChildren(statInputsNode(kind === "team" ? recordStatGroups : playerStatGroups));
    writeStatInputs(awardsForm, allStatKeys, keep);
    shownKind = kind;
  }
  document.querySelector("#award-stats-legend").textContent = kind === "team" ? "Team record" : "Season stats";
  updateStatFill();
}

// What "Fill" can use: this season's standings (team awards) or logged box scores (player awards).
function fillSource() {
  const f = awardsForm.elements;
  const season = Number(f.season.value);
  if (shownKind === "team") {
    const record = f.team.value && officeData.standings?.season === season ? officeData.standings.teams?.[f.team.value] : null;
    return record ? { label: `Fill from ${season} standings`, values: Object.fromEntries(recordStatKeys.filter((k) => record[k] !== undefined).map((k) => [k, record[k]])) } : null;
  }
  if (season !== thisSeason() || !f.winner.value.trim()) return null;
  const found = seasonBoxScoreStats(officeData, f.winner.value);
  return found ? { label: `Fill from ${found.games} box score${found.games === 1 ? "" : "s"}`, values: found.values } : null;
}

function updateStatFill() {
  const source = canSave ? fillSource() : null;
  statFill.hidden = !source;
  if (source) statFill.textContent = source.label;
}

statFill.addEventListener("click", () => {
  const source = fillSource();
  if (!source) return;
  writeStatInputs(awardsForm, allStatKeys, source.values);
  awardsStatus.textContent = shownKind === "team" ? "Record filled from the standings." : "Season totals filled from the logged box scores. Check them against your league's stats.";
});
awardsForm.elements.award.addEventListener("input", () => showStatBoxes(awardsForm.elements.award.value.trim()));
for (const name of ["winner", "team", "season"]) {
  awardsForm.elements[name].addEventListener("input", updateStatFill);
  awardsForm.elements[name].addEventListener("change", updateStatFill);
}

awardsForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!canSave || !awardsForm.reportValidity()) return;
  const f = awardsForm.elements;
  const season = Number(f.season.value);
  const award = f.award.value.trim().slice(0, awardTextLimits.award);
  const existing = officeData.awards.find((a) => a.season === season && a.award.toLowerCase() === award.toLowerCase());
  if (!existing && officeData.awards.length >= 2000) { awardsStatus.textContent = "The awards list has reached its limit."; return; }
  const entry = existing || { id: newRecordId("award"), season, award };
  entry.winner = f.winner.value.trim().slice(0, awardTextLimits.winner);
  if (f.team.value !== (entry.teamId || "")) delete entry.teamText; // a team picked here replaces an imported old name
  entry.teamId = f.team.value;
  const position = f.position.value.trim();
  if (position) entry.position = position.slice(0, awardTextLimits.position); else delete entry.position;
  if (isTradeAward(award)) {
    // A trade award keeps the trade details (in notes), not stats.
    const details = f.tradeDetails.value.trim().slice(0, awardTextLimits.notes);
    if (details) entry.notes = details; else delete entry.notes;
    delete entry.line;
  } else {
    const line = readStatInputs(awardsForm, statKeysFor(award));
    if (line) { entry.line = line; delete entry.notes; } else delete entry.line;
  }
  if (!existing) officeData.awards.push(entry);
  viewSeason = season;
  save(`${entry.winner} named the ${season} ${entry.award}.`);
  awardsForm.reset();
  f.season.value = String(viewSeason);
  showStatBoxes("");
  document.querySelector("#awards-form-title").textContent = "Add An Award";
  renderAwards();
});

window.addEventListener("storage", (event) => {
  if (event.key !== officeStorageKey) return;
  try {
    officeData = event.newValue ? loadStoredOfficeData(JSON.parse(event.newValue)) : emptyOfficeData();
    if (!Array.isArray(officeData.awards)) officeData.awards = [];
    suggestionPeople = fillPlayerSuggestions();
    renderAwards();
  } catch {
    awardsStatus.textContent = "An update from another tab could not be read.";
  }
});

// ---- Import past winners (pasted lines: Season, Award, Winner, Team, Position) ----
function showSkipped(box, errors) {
  box.hidden = !errors.length;
  if (!errors.length) return;
  box.querySelector("summary").textContent = `${errors.length} line${errors.length === 1 ? "" : "s"} skipped`;
  box.querySelector("ul").replaceChildren(...errors.map(({ line, text, why }) => {
    const li = document.createElement("li");
    const b = document.createElement("strong");
    b.textContent = `Line ${line}: ${why}. `;
    const code = document.createElement("code");
    code.textContent = text;
    li.append(b, code);
    return li;
  }));
}
function parseAwardLines(text) {
  const rows = [];
  const errors = [];
  String(text || "").split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const [season, award, winner, team = "", position = ""] = splitPastedRow(line);
    const year = Number(season);
    if (!isIntegerInRange(year, 1920, 2100)) { if (rows.length || errors.length || i > 0) errors.push({ line: i + 1, text: line, why: "the first column isn't a season" }); return; }
    if (!award) { errors.push({ line: i + 1, text: line, why: "no award" }); return; }
    if (!winner) { errors.push({ line: i + 1, text: line, why: "no winner" }); return; }
    // Any team name is fine: today's teams match as usual; an older name (Houston Oilers, Baltimore Colts…) is kept as
    // written and linked to today's franchise when there is one.
    const current = team ? lookupTeamId(team) : "";
    const teamId = current || (team ? franchiseForTeamText(team, officeData) || "" : "");
    const teamText = team && !current ? team.slice(0, awardTextLimits.teamText) : "";
    rows.push({ season: year, award: awardFromText(award), winner: winner.slice(0, awardTextLimits.winner), teamId, teamText, position: position.slice(0, awardTextLimits.position) });
  });
  return { rows, errors };
}
document.querySelector("#awards-import-save").addEventListener("click", async () => {
  if (!canSave) return;
  const box = document.querySelector("#awards-paste");
  const { rows, errors } = parseAwardLines(box.value);
  showSkipped(document.querySelector("#awards-skipped"), errors);
  if (!rows.length) { awardsStatus.textContent = errors.length ? "No awards could be read; the lines are listed under the box with the reason." : "Paste the awards first."; return; }
  const key = (season, award) => `${season}|${award.toLowerCase()}`;
  const unique = [...new Map(rows.map((r) => [key(r.season, r.award), r])).values()];
  const replacing = unique.filter((r) => officeData.awards.some((a) => key(a.season, a.award) === key(r.season, r.award))).length;
  if (officeData.awards.length + unique.length - replacing > 2000) { awardsStatus.textContent = "That's more awards than the list can hold (2,000)."; return; }
  if (replacing && !(await confirmAction(`Import ${unique.length} award${unique.length === 1 ? "" : "s"}? ${replacing} replace${replacing === 1 ? "s a winner" : " winners"} already saved.`, { confirmLabel: "Import awards" }))) return;
  for (const r of unique) {
    const existing = officeData.awards.find((a) => key(a.season, a.award) === key(r.season, r.award));
    const entry = existing || { id: newRecordId("award"), season: r.season, award: r.award };
    entry.award = r.award;
    entry.winner = r.winner;
    entry.teamId = r.teamId;
    if (r.teamText) entry.teamText = r.teamText; else delete entry.teamText;
    if (r.position) entry.position = r.position; else delete entry.position;
    if (!existing) officeData.awards.push(entry);
  }
  const seasons = unique.map((r) => r.season);
  viewSeason = Math.max(...seasons);
  save(`Imported ${unique.length} award${unique.length === 1 ? "" : "s"} (${Math.min(...seasons)}–${Math.max(...seasons)}).${errors.length ? ` ${errors.length} line${errors.length === 1 ? " was" : "s were"} skipped; they're listed under the box.` : ""}`);
  if (!errors.length) box.value = "";
  renderAwards();
});

// ---- Older team names: link each to today's franchise (or to none) by hand ----
const teamKey = (text) => String(text || "").trim().toLowerCase().replace(/\s+/g, " ").replace(/\.$/, "");
function renderOldTeams() {
  const box = document.querySelector("#awards-old-teams");
  const names = new Map();
  for (const a of officeData.awards) if (a.teamText) {
    const key = teamKey(a.teamText);
    const item = names.get(key) || { text: a.teamText, teamId: a.teamId || "", count: 0 };
    item.count += 1;
    if (!item.teamId && a.teamId) item.teamId = a.teamId;
    names.set(key, item);
  }
  box.hidden = !canSave || !names.size;
  if (box.hidden) return;
  const list = [...names.entries()].sort((a, b) => Number(Boolean(a[1].teamId)) - Number(Boolean(b[1].teamId)) || a[1].text.localeCompare(b[1].text));
  const unlinked = list.filter(([, v]) => !v.teamId).length;
  document.querySelector("#awards-old-count").textContent = unlinked ? `${unlinked} not linked` : "All linked";
  document.querySelector("#awards-old-rows").replaceChildren(...list.map(([key, item]) => {
    const tr = document.createElement("tr");
    tr.insertCell().textContent = item.text;
    tr.insertCell().textContent = String(item.count);
    const select = document.createElement("select");
    select.setAttribute("aria-label", `Today's franchise for the ${item.text}`);
    select.append(new Option("No franchise today", ""), ...[...nflTeams].sort((a, b) => a.name.localeCompare(b.name)).map(({ id, name }) => new Option(name, id)));
    select.value = item.teamId;
    select.addEventListener("change", () => {
      for (const a of officeData.awards) if (a.teamText && teamKey(a.teamText) === key) a.teamId = select.value;
      officeData.teamNameLinks = { ...(officeData.teamNameLinks || {}), [key]: select.value };
      save(select.value ? `The ${item.text} are linked to the ${teamName(select.value)}: their ${item.count} award${item.count === 1 ? "" : "s"} count in that team's Franchise History.` : `The ${item.text} aren't linked to a franchise.`);
      renderAwards();
    });
    tr.insertCell().append(select);
    return tr;
  }));
}

if (!canSave) for (const element of awardsForm.elements) element.disabled = true;
if (!canSave) document.querySelector("#awards-import").hidden = true;
awardsForm.elements.season.value = String(viewSeason);
showStatBoxes("");
renderAwards();

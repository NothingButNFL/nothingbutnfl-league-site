// Player profile › Stats › Career: his season-by-season record from the record book (data.careerSeasons, the same
// one League History › Career Stats adds up) with career totals, and a form to fill in seasons he played before the
// league started (up to the season before the current league year). A season entered here is a row in that season's
// table in the record book, so it counts on Career Stats and Retired Players too. Uses league-core.js,
// stat-totals.js and career-core.js; player.js calls renderPlayerCareer(entry) and provides officeData, canSave
// and save().
const pcLastPastSeason = () => currentLeagueYear() - 1;
let pcEditing = null; // { year, category } being edited
let pcFilling = false;

// "Fill missing seasons": adds his NFL seasons before the league from NFL stats (nfl-career-fill.js), then redraws.
// Only when the button is pressed; seasons already there, including corrected ones, aren't changed.
function pcAutoFill(entry, { force = false } = {}) {
  if (pcFilling || !canSave || entry.source === "prospect" || typeof ncfReady !== "function") return;
  if (!force && entry.player.profile?.careerFilled) return;
  pcFilling = true;
  ncfReady().then(() => {
    const position = seasonEntry(entry.player, currentLeagueYear())?.position || entry.player.position || "";
    const result = ncfFillPlayer(officeData, entry.player, entry.teamId, position, { force });
    pcFilling = false;
    if (!result.found) {
      if (force) statusEl.textContent = `${entry.player.name} isn't in the NFL stats (1999–${ncfLastSeason()}), so there was nothing to fill in.`;
      return;
    }
    save(result.added
      ? `Filled in ${result.added} NFL season${result.added === 1 ? "" : "s"} from NFL stats${result.years ? ` (${result.years[0]}–${result.years[1]})` : ""}. Edit any season to correct it.`
      : force ? "Every NFL season is already filled in. Seasons you edited were left alone." : "");
    renderPlayerCareer(entry);
  }).catch((error) => { pcFilling = false; if (force) statusEl.textContent = `${error.message}.`; });
}

// The player's row in a season's table, by name (and team when two players share the name).
function pcRowIndex(table, name) {
  const nameAt = statNameColumn(table);
  const key = normalizePlayerName(name);
  return table.rows.findIndex((row) => normalizePlayerName(String(row[nameAt] || "")) === key);
}

// Puts one season for one player into the record book: updates his row if the season already has one,
// otherwise adds it. Columns the table doesn't have yet are added (other players' cells stay blank).
function pcSaveSeason(data, name, year, category, team, values) {
  const all = { ...(data.careerSeasons || {}) };
  const tables = { ...(all[year]?.tables || {}) };
  const spec = crSpec[category].filter((c) => c.re);
  let table = tables[category] ? { headers: [...tables[category].headers], rows: tables[category].rows.map((r) => [...r]) } : null;
  if (!table) table = { headers: ["Player", "Team", ...spec.map((c) => c.label)], rows: [] };
  if (statTeamColumn(table) === -1 || statTeamColumn(table) === statNameColumn(table)) { table.headers.push("Team"); table.rows.forEach((r) => r.push("")); }
  for (const c of spec) if (statColumn(table, c.re) === -1) { table.headers.push(c.label); table.rows.forEach((r) => r.push("")); }
  let at = pcRowIndex(table, name);
  if (at === -1) { table.rows.push(table.headers.map(() => "")); at = table.rows.length - 1; }
  const row = table.rows[at];
  while (row.length < table.headers.length) row.push("");
  row[statNameColumn(table)] = name;
  row[statTeamColumn(table)] = team;
  for (const c of spec) row[statColumn(table, c.re)] = values[c.key] === undefined || values[c.key] === null ? "" : String(values[c.key]);
  tables[category] = table;
  all[year] = { tables };
  data.careerSeasons = all;
}

function pcRemoveSeason(data, name, year, category) {
  const table = data.careerSeasons?.[year]?.tables?.[category];
  if (!table) return false;
  const at = pcRowIndex(table, name);
  if (at === -1) return false;
  const rows = table.rows.filter((_, i) => i !== at);
  const tables = { ...data.careerSeasons[year].tables };
  if (rows.length) tables[category] = { headers: table.headers, rows }; else delete tables[category];
  const all = { ...data.careerSeasons };
  if (Object.keys(tables).length) all[year] = { tables }; else delete all[year];
  if (Object.keys(all).length) data.careerSeasons = all; else delete data.careerSeasons;
  return true;
}

function pcEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderPlayerCareer(entry) {
  const box = document.querySelector("#player-career");
  if (!box || typeof careerForPlayer !== "function") return;
  const name = entry.player.name;
  const career = careerForPlayer(officeData, name);
  const last = pcLastPastSeason();
  box.replaceChildren();

  const head = pcEl("div", "pc-head");
  head.append(pcEl("span", "pc-hint", canSave ? `Press Fill missing seasons to add his NFL seasons up to ${last} from NFL stats (regular season, 1999 on). Edit, add or remove any season here; league seasons come from Season Stats.` : ""));
  const buttons = pcEl("div", "pc-head-actions");
  const fillBtn = pcEl("button", "workspace-button", "Fill missing seasons");
  fillBtn.type = "button";
  fillBtn.title = "Adds any NFL season he's missing. Seasons already here, including ones you corrected, aren't changed.";
  fillBtn.hidden = !canSave || entry.source === "prospect";
  fillBtn.addEventListener("click", () => pcAutoFill(entry, { force: true }));
  const addBtn = pcEl("button", "workspace-button", `Add a season (up to ${last})`);
  addBtn.type = "button";
  addBtn.hidden = !canSave;
  buttons.append(fillBtn, addBtn);
  head.append(buttons);
  box.append(head);

  const cats = Object.keys(crCats).filter((c) => career[c]);
  if (!cats.length) box.append(pcEl("p", "empty-state", pcFilling ? "Filling in his NFL career…" : `No career stats yet. Press Fill missing seasons to add his NFL seasons up to ${last}, or add them by hand. League seasons are added from Season Stats as they're played.`));
  for (const category of cats) {
    const { totals, seasons } = career[category];
    const spec = crSpec[category];
    box.append(pcEl("h4", "player-subhead", crCats[category]));
    const t = pcEl("table", "management-table player-stat-table pc-table");
    const hr = t.createTHead().insertRow();
    for (const label of ["Season", "Team", ...spec.map((c) => c.label), ""]) hr.append(pcEl("th", "", label));
    const body = t.createTBody();
    for (const line of seasons) {
      const tr = body.insertRow();
      const past = Number(line.year) <= last;
      tr.insertCell().textContent = line.year;
      const teamCell = tr.insertCell();
      if (nflTeams.some(({ id }) => id === line.team)) teamCell.append(Object.assign(document.createElement("a"), { href: `team.html?team=${encodeURIComponent(line.team)}`, textContent: line.team }));
      else teamCell.textContent = line.team || "—";
      for (const c of spec) tr.insertCell().textContent = crFormat(c, line.t[c.key]);
      const act = tr.insertCell();
      act.className = "pc-actions";
      if (past && canSave) {
        const edit = pcEl("button", "pc-link", "Edit");
        edit.type = "button";
        edit.addEventListener("click", () => pcOpenForm(entry, { year: line.year, category, team: line.team, values: line.t }));
        const rm = pcEl("button", "pc-link is-danger", "Remove");
        rm.type = "button";
        rm.addEventListener("click", async () => {
          if (!(await confirmAction(`Remove ${name}'s ${line.year} ${crCats[category].toLowerCase()} stats?`, { confirmLabel: "Remove", danger: true }))) return;
          pcRemoveSeason(officeData, name, line.year, category);
          save(`${line.year} ${crCats[category].toLowerCase()} removed.`);
          renderPlayerCareer(entry);
        });
        act.append(edit, rm);
      } else if (!past) act.append(pcEl("span", "pc-from", "From Season Stats"));
    }
    {
      const foot = t.createTFoot().insertRow();
      foot.className = "pc-total";
      foot.insertCell().textContent = "Career";
      const n = new Set(seasons.map((s) => s.year)).size;
      foot.insertCell().textContent = `${n} season${n === 1 ? "" : "s"}`;
      for (const c of spec) foot.insertCell().textContent = crFormat(c, totals[c.key]);
      foot.insertCell();
    }
    const wrap = pcEl("div", "management-table-wrap");
    wrap.append(t);
    box.append(wrap);
  }

  const form = pcEl("form", "pc-form");
  form.id = "pc-form";
  form.hidden = true;
  box.append(form);
  addBtn.addEventListener("click", () => pcOpenForm(entry, null));
  if (pcEditing) pcOpenForm(entry, pcEditing);
}

function pcOpenForm(entry, preset) {
  const form = document.querySelector("#pc-form");
  const last = pcLastPastSeason();
  const lastTeam = entry.teamId && entry.teamId !== freeAgentTeamId ? entry.teamId : "";
  const state = { year: String(preset?.year || last), category: preset?.category || pcGuessCategory(entry), team: preset?.team || lastTeam, values: preset?.values || {} };
  pcEditing = preset ? state : null;
  form.hidden = false;
  form.replaceChildren();
  form.append(pcEl("p", "pc-form-title", preset ? `Edit ${state.year} ${crCats[state.category].toLowerCase()}` : "Add a season"));
  const grid = pcEl("div", "pc-grid");
  const field = (label, input) => { const l = pcEl("label"); l.append(label, input); grid.append(l); return input; };
  const year = field("Season", document.createElement("select"));
  for (let y = last; y >= 1960; y -= 1) year.append(new Option(String(y), String(y)));
  year.value = state.year;
  const cat = field("Category", document.createElement("select"));
  for (const [k, v] of Object.entries(crCats)) cat.append(new Option(v, k));
  cat.value = state.category;
  const team = field("Team", document.createElement("input"));
  team.maxLength = 30;
  team.placeholder = "e.g. BAL";
  team.value = state.team;
  team.setAttribute("list", "pc-teams");
  const teams = pcEl("datalist");
  teams.id = "pc-teams";
  for (const t of nflTeams) teams.append(new Option(t.name, t.id));
  form.append(grid, teams);
  const stats = pcEl("div", "pc-grid pc-stats");
  form.append(stats);
  const drawStats = () => {
    stats.replaceChildren();
    for (const c of crSpec[cat.value].filter((s) => s.re)) {
      const l = pcEl("label");
      const input = document.createElement("input");
      input.type = "number";
      input.name = c.key;
      input.step = c.fmt === "half" ? "0.5" : "1";
      input.min = c.key === "lng" ? "-99" : "0";
      input.inputMode = "decimal";
      if (state.values[c.key] !== undefined && cat.value === state.category) input.value = String(state.values[c.key]);
      l.append(c.label, input);
      stats.append(l);
    }
  };
  drawStats();
  cat.addEventListener("change", drawStats);
  const actions = pcEl("div", "pc-form-actions");
  const saveBtn = pcEl("button", "button button-lime", "Save season");
  saveBtn.type = "submit";
  const cancel = pcEl("button", "workspace-button", "Cancel");
  cancel.type = "button";
  cancel.addEventListener("click", () => { pcEditing = null; form.hidden = true; });
  actions.append(saveBtn, cancel);
  form.append(actions);
  form.onsubmit = (event) => {
    event.preventDefault();
    if (!canSave) return;
    const values = {};
    for (const c of crSpec[cat.value].filter((s) => s.re)) {
      const raw = form.elements[c.key].value.trim();
      if (raw === "") continue;
      const n = Number(raw);
      if (!Number.isFinite(n) || Math.abs(n) > 100000) { statusEl.textContent = `${c.label} must be a number.`; return; }
      values[c.key] = n;
    }
    if (!Object.keys(values).length) { statusEl.textContent = "Enter at least one stat."; return; }
    const y = year.value;
    const teamText = (lookupTeamId(team.value) || team.value.trim()).slice(0, 30);
    if (preset && (preset.year !== y || preset.category !== cat.value)) pcRemoveSeason(officeData, entry.player.name, preset.year, preset.category);
    pcSaveSeason(officeData, entry.player.name, y, cat.value, teamText, values);
    pcEditing = null;
    save(`${y} ${crCats[cat.value].toLowerCase()} saved to ${entry.player.name}'s career. It counts on Career Stats too.`);
    renderPlayerCareer(entry);
  };
  form.scrollIntoView({ behavior: "smooth", block: "nearest" });
  year.focus();
}

// The category that fits his position, for a new season.
function pcGuessCategory(entry) {
  const pos = String(seasonEntry(entry.player, currentLeagueYear())?.position || entry.player.position || "").toUpperCase();
  if (/^QB/.test(pos)) return "passing";
  if (/^(RB|HB|FB)/.test(pos)) return "rushing";
  if (/^(WR|TE)/.test(pos)) return "receiving";
  if (/^(K|P)$/.test(pos)) return "kicking";
  if (/^(DE|DT|LB|MLB|OLB|ILB|CB|S|FS|SS|DB|EDGE|LEDG|REDG|MIKE|WILL|SAM|NT)/.test(pos)) return "defense";
  return "passing";
}

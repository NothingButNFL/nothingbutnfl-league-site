// League-wide Player Contracts directory. Data model lives in league-core.js.
// Rows come from two places:
//  - "sheet" players: on a team salary sheet (cap hits come from the sheet)
//  - "directory" players: added on this page; they need no salary sheet
const contractsRows = document.querySelector("#contracts-rows");
const contractsHeader = document.querySelector("#contracts-header");
const contractsStatus = document.querySelector("#contracts-status");
const contractsNotice = document.querySelector("#contracts-storage-notice");
const contractsCount = document.querySelector("#contracts-count");
const contractsEmpty = document.querySelector("#contracts-empty");
const searchInput = document.querySelector("#contracts-search");
const teamFilter = document.querySelector("#contracts-team");
const positionFilter = document.querySelector("#contracts-position");
const faFilter = document.querySelector("#contracts-fa");
// Only players with no Years of Experience, to fix their names or fill it in by hand.
const sourceFilter = document.querySelector("#contracts-source");
const bioMissingFilter = document.querySelector("#contracts-bio-missing");
const dupOnlyFilter = document.querySelector("#contracts-dup-only");
// What's blank on a player's bio (Madden ID and the draft year, round and pick aren't counted).
function bioMissing(row) {
  const profile = playerProfile(row.player);
  const missing = [];
  if (!profile.positions && !row.position) missing.push("position");
  if (!row.player.birthDate) missing.push("date of birth");
  if (!profile.college) missing.push("college");
  if (!profile.height) missing.push("height");
  if (!profile.weight) missing.push("weight");
  if (!profile.photoUrl && !profile.photoData) missing.push("photo");
  return missing;
}
const blankExpFilter = document.querySelector("#contracts-blank-exp");
const blankExp = (row) => row.experience === null || row.experience === undefined || row.experience === "";
const addForm = document.querySelector("#contracts-add-form");

let officeData = emptyOfficeData();
let canSave = siteMayEditPage(); // nfl.nbn.today: who may change this page (teams.js)
let sortState = { key: "aav", direction: -1 }; // highest AAV first; players without an AAV go last

try {
  officeData = readStoredOffice() || emptyOfficeData();
} catch (error) {
  canSave = false;
  contractsNotice.textContent = error instanceof SyntaxError
    ? "Saved front-office data could not be read. It has not been overwritten; restore a valid backup from a team sheet."
    : `${error.message || "Browser storage is unavailable."} No saved data was changed.`;
}

const columns = [
  { key: "name", label: "PLAYER NAME" },
  { key: "team", label: "TEAM" },
  { key: "position", label: "POS" },
  { key: "age", label: "AGE" },
  { key: "experience", label: "YRS EXP", title: "Accrued seasons: completed NFL seasons, rookies = 0" },
  { key: "faType", label: "FA TYPE", title: "Worked out automatically from years of experience and when his deal ends: under 3 accrued seasons at that point = ERFA, 3 = RFA, 4+ = UFA. The box beside it is for a tag or note (Franchise Tag…)." },
  { key: "fifthYear", label: "5TH YEAR OPTION", title: "The season that is this player's 5th-year option (first-round rookies). It's added to his team salary sheet with a 5th Year badge." },
  { key: "length", label: "LENGTH (YRS)" },
  { key: "totalValue", label: "TOTAL VALUE" },
  { key: "signingBonus", label: "TOTAL SIGNING BONUS" },
  { key: "guaranteed", label: "TOTAL GUARANTEED" },
  { key: "aav", label: "AAV" },
  ...seasons.map((year) => ({ key: `cap${year}`, label: String(year), title: `${year} cap hit from the team salary sheet` })),
  { key: null, label: "" }
];

const teamOptions = [
  ["", "—"],
  ...nflTeams.map(({ id }) => [id, id]),
  [freeAgentTeamId, "FA"]
];

function contractFields(player) {
  const contract = playerContract(player);
  return {
    age: playerAge(player),
    faType: faTypeInfo(player).text,
    length: contract.length,
    totalValue: contract.totalValue,
    signingBonus: contract.signingBonus,
    guaranteed: contract.guaranteed,
    aav: contractAav(contract)
  };
}

function allPlayers() {
  const year = currentLeagueYear();
  // Retired players (Player bio › Status) aren't listed; they're under League History › Retired Players.
  // A player whose contract has run out (no season from this league year on) and who is in the free agent pool is
  // listed once, as a free agent, not again under his old team.
  const poolNames = new Set((officeData.contractPlayers || []).filter((p) => p.team === "FA").map((p) => p.name.trim().toLowerCase()));
  const sheetRows = nflTeams.flatMap(({ id: teamId }) => officeData.teams[teamId].roster.filter((player) => !isRetiredPlayer(player) &&
    (player.activeSeasons.some((y) => y >= year) || !poolNames.has(player.name.trim().toLowerCase()))).map((player) => {
    const row = {
      source: "sheet",
      sheetTeamId: teamId,
      player,
      name: player.name,
      team: teamId,
      position: playerDisplayPosition(player, year),
      experience: player.experience ?? null,
      fifthYear: seasons.find((season) => isPlayerOnSeason(player, season) && isFifthYearOption(seasonEntry(player, season))) ?? null,
      ...contractFields(player)
    };
    for (const season of seasons) {
      row[`cap${season}`] = isPlayerOnSeason(player, season) ? capHitFor(seasonEntry(player, season)) : null;
    }
    return row;
  }));
  const directoryRows = officeData.contractPlayers.filter((player) => !isRetiredPlayer(player)).map((player) => {
    const row = {
      source: "directory",
      sheetTeamId: "",
      player,
      name: player.name,
      team: player.team,
      position: player.position || "",
      experience: player.experience ?? null,
      fifthYear: null,
      ...contractFields(player)
    };
    for (const season of seasons) row[`cap${season}`] = null;
    return row;
  });
  return sheetRows.concat(directoryRows);
}

function fillFilterOptions(rows) {
  const team = teamFilter.value;
  const position = positionFilter.value;
  const fa = faFilter.value;
  teamFilter.replaceChildren(new Option("All teams", ""), ...nflTeams.map(({ id, name }) => new Option(`${name} (${id})`, id)),
    new Option("Free agents (FA)", freeAgentTeamId), new Option("No team", "__none"));
  const positions = [...new Set(rows.map((row) => row.position).filter(Boolean))].sort();
  positionFilter.replaceChildren(new Option("All positions", ""), ...positions.map((p) => new Option(p, p)));
  const faTypes = [...new Set(rows.map((row) => row.faType).filter(Boolean))].sort();
  faFilter.replaceChildren(new Option("All types", ""), new Option("Not set", "__none"), ...faTypes.map((t) => new Option(t, t)));
  teamFilter.value = team;
  positionFilter.value = positions.includes(position) ? position : "";
  faFilter.value = fa === "__none" || faTypes.includes(fa) ? fa : "";
}

function renderHeader() {
  contractsHeader.replaceChildren(...columns.map((column) => {
    const th = document.createElement("th");
    th.scope = "col";
    if (!column.key) {
      th.innerHTML = '<span class="sr-only">Actions</span>';
      return th;
    }
    const button = document.createElement("button");
    button.type = "button";
    button.className = "contracts-sort";
    button.dataset.sortKey = column.key;
    if (column.title) button.title = column.title;
    const active = sortState.key === column.key;
    button.textContent = `${column.label}${active ? (sortState.direction === 1 ? " ▲" : " ▼") : ""}`;
    th.setAttribute("aria-sort", active ? (sortState.direction === 1 ? "ascending" : "descending") : "none");
    th.append(button);
    return th;
  }));
}

function compareRows(a, b) {
  const { key, direction } = sortState;
  const av = a[key];
  const bv = b[key];
  const blankA = av === null || av === "";
  const blankB = bv === null || bv === "";
  if (blankA !== blankB) return blankA ? 1 : -1; // blanks always last
  let result = 0;
  if (!blankA) result = typeof av === "number" ? av - bv : String(av).localeCompare(String(bv));
  return result * direction || a.team.localeCompare(b.team) || a.name.localeCompare(b.name);
}

function numberInput(value, field, label, { min = 0, max = 60 } = {}) {
  const input = document.createElement("input");
  input.type = "number";
  input.min = String(min);
  input.max = String(max);
  input.step = "1";
  input.inputMode = "numeric";
  input.value = value ?? "";
  input.placeholder = "—";
  input.dataset.field = field;
  input.setAttribute("aria-label", label);
  return input;
}

function textField(value, field, label, maxLength) {
  const input = document.createElement("input");
  input.type = "text";
  input.maxLength = maxLength;
  input.value = value;
  input.placeholder = "—";
  input.dataset.field = field;
  input.setAttribute("aria-label", label);
  return input;
}

function moneyInput(value, field, label) {
  const input = textField(value === null || value === undefined ? "" : formatCurrency(value), field, label, 16);
  input.inputMode = "decimal";
  input.dataset.money = "true";
  return input;
}

function parseMoney(text) {
  const raw = String(text).trim().replace(/[$,\s]/g, "").toUpperCase();
  if (!raw) return null;
  const match = raw.match(/^(\d+(?:\.\d+)?)([KM]?)$/);
  if (!match) return undefined;
  const value = Math.round(Number(match[1]) * (match[2] === "M" ? 1e6 : match[2] === "K" ? 1e3 : 1));
  return isIntegerInRange(value, 0, maxContractDollars) ? value : undefined;
}

const contractsPage = 100;
let contractsShown = contractsPage, contractsFilterKey = "", contractsFiltered = [];
// Builds rows [from, to) of the current filtered list and adds them to the table.
function appendContractRows(from, to) {
  const year = currentLeagueYear();
  const fragment = document.createDocumentFragment();
  for (const row of contractsFiltered.slice(from, to)) {
    const tr = document.createElement("tr");
    tr.dataset.source = row.source;
    tr.dataset.teamId = row.sheetTeamId;
    tr.dataset.playerId = row.player.id;
    const directory = row.source === "directory";

    const nameCell = tr.insertCell();
    nameCell.className = "contracts-name";
    if (directory) {
      const link = document.createElement("a");
      link.href = profileUrl(row.player.id);
      link.textContent = row.name;
      link.title = `Open ${row.name}'s profile`;
      nameCell.append(link);
    } else {
      const link = document.createElement("a");
      link.href = profileUrl(row.player.id);
      link.textContent = row.name;
      link.title = `Open ${row.name}'s profile`;
      nameCell.append(link);
    }
    if (directory && !row.dupFlag) {
      const tag = document.createElement("span");
      tag.className = "contracts-source-tag";
      tag.textContent = "Not on a team sheet";
      tag.title = "Entered on this page only (not on a team salary sheet).";
      nameCell.append(" ", tag);
    }
    if (row.dupFlag) {
      const others = contractsAllRows.filter((o) => o !== row && normalizePlayerName(o.name) === normalizePlayerName(row.name));
      const where = others.map((o) => o.source === "sheet" ? `${o.sheetTeamId} salary sheet` : `entered here${o.team ? ` (${o.team})` : ""}`);
      const tag = document.createElement("span");
      tag.className = "contracts-source-tag is-duplicate";
      tag.textContent = "Duplicate";
      tag.title = `Also listed: ${where.join("; ")}.${row.duplicate ? " Deleting this row (entered on this page) leaves the team sheet player alone." : ""}`;
      nameCell.append(" ", tag);
      if (canSave) {
        const clear = document.createElement("button");
        clear.type = "button";
        clear.className = "contracts-not-dup";
        clear.dataset.action = "not-duplicate";
        clear.textContent = "Not a duplicate";
        clear.title = `These are different players: stop flagging ${row.name}`;
        nameCell.append(" ", clear);
      }
    }
    // Same team sheet, different seasons (e.g. 2026 on one, 2027–2028 on the other): one player, so merge them.
    // Shown whether or not the rows are flagged as duplicates (e.g. after "Not a duplicate", or copied rows).
    if (row.source === "sheet" && siteIsCommissioner()) {
      const roster = officeData.teams[row.sheetTeamId].roster;
      const twin = sameTeamTwins(officeData, row.sheetTeamId, row.player)[0];
      if (twin) {
        const merge = document.createElement("button");
        merge.type = "button";
        merge.className = "contracts-not-dup";
        merge.dataset.action = "merge-duplicate";
        merge.dataset.team = row.sheetTeamId;
        merge.dataset.a = String(roster.indexOf(row.player));
        merge.dataset.b = String(roster.indexOf(twin));
        merge.textContent = "Merge into one";
        merge.title = `Same player on the ${row.sheetTeamId} sheet twice (seasons ${row.player.activeSeasons.join(", ")} and ${twin.activeSeasons.join(", ")}): combine them into one player`;
        nameCell.append(" ", merge);
      }
    }
    if (bioMissingFilter.checked && row.bioMissing.length) {
      const gap = document.createElement("span");
      gap.className = "contracts-bio-gap";
      gap.textContent = `Missing: ${row.bioMissing.join(", ")}`;
      nameCell.append(gap);
    }
    // Look him up on Spotrac (age, service time, college, draft) in a new tab.
    const spotrac = document.createElement("a");
    spotrac.className = `contracts-spotrac${blankExp(row) ? " is-needed" : ""}`;
    spotrac.href = `https://www.spotrac.com/search?q=${encodeURIComponent(row.name)}`;
    spotrac.target = "_blank";
    spotrac.rel = "noopener";
    spotrac.textContent = "Spotrac ↗";
    spotrac.title = `Search Spotrac for ${row.name}${row.position ? ` (pick the ${row.position} in the results)` : ""}`;
    nameCell.append(spotrac);

    const teamCell = tr.insertCell();
    if (directory) {
      const select = document.createElement("select");
      select.dataset.field = "team";
      select.setAttribute("aria-label", `${row.name} team`);
      for (const [value, label] of teamOptions) select.add(new Option(label, value));
      select.value = row.team;
      teamCell.append(select);
    } else {
      teamCell.textContent = row.team;
      teamCell.className = "contracts-sheet-team";
      teamCell.title = "Team comes from the salary sheet";
    }

    const positionCell = tr.insertCell();
    if (directory) positionCell.append(textField(row.position, "position", `${row.name} position`, 8));
    else positionCell.textContent = row.position || "—";

    tr.insertCell().append(numberInput(row.age, "age", `${row.name} age`, { min: 15, max: 60 }));
    const expCell = tr.insertCell();
    expCell.append(numberInput(row.experience, "experience", `${row.name} years of experience (${year})`, { max: 40 }));
    const faInfo = faTypeInfo(row.player);
    const faCell = tr.insertCell();
    faCell.className = "contracts-fa-cell";
    const faAuto = document.createElement("span");
    faAuto.className = `fa-auto${faInfo.type ? ` is-${faInfo.type.toLowerCase()}` : ""}`;
    faAuto.textContent = faInfo.type || "—";
    faAuto.title = faInfo.why || "Not under contract";
    const faInput = textField(faInfo.note, "faType", `${row.name} free agent tag or note`, 24);
    faInput.setAttribute("list", "fa-type-options");
    faInput.placeholder = "Tag / note";
    faCell.append(faAuto, faInput);

    const fifthCell = tr.insertCell();
    if (directory) {
      fifthCell.textContent = "—";
      fifthCell.title = "Add him to his team's salary sheet to set a 5th-year option";
    } else {
      const select = document.createElement("select");
      select.className = "contracts-fifth-year";
      select.dataset.fifthYear = "true";
      select.setAttribute("aria-label", `${row.name} 5th-year option season`);
      select.append(new Option("None", ""), ...seasons.map((season) => new Option(String(season), String(season))));
      select.value = row.fifthYear === null ? "" : String(row.fifthYear);
      if (row.fifthYear !== null) select.classList.add("is-set");
      fifthCell.append(select);
    }

    tr.insertCell().append(numberInput(row.length, "length", `${row.name} original contract length in years`, { max: 15 }));
    for (const [field, label] of [["totalValue", "total value"], ["signingBonus", "total signing bonus"], ["guaranteed", "total guaranteed"]]) {
      tr.insertCell().append(moneyInput(row[field], field, `${row.name} original contract ${label}`));
    }
    const aavCell = tr.insertCell();
    aavCell.className = "contracts-money contracts-aav";
    aavCell.textContent = row.aav === null ? "—" : formatCurrency(row.aav);

    for (const season of seasons) {
      const cell = tr.insertCell();
      cell.className = "contracts-money";
      const value = row[`cap${season}`];
      cell.textContent = value === null ? "—" : formatCurrency(value);
      if (row.fifthYear === season) {
        const tag = document.createElement("span");
        tag.className = "vmb-mark fifth-year-mark";
        tag.textContent = "5th Year";
        cell.append(" ", tag);
      }
      if (directory && season === firstSeason) cell.title = "Cap hits appear once this player is added to his team's salary sheet";
    }
    const actionCell = tr.insertCell();
    if (directory) {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "row-delete";
      remove.dataset.action = "delete";
      remove.textContent = "×";
      remove.setAttribute("aria-label", `Remove ${row.name} from Player Contracts`);
      actionCell.append(remove);
    } else if (siteIsCommissioner()) {
      // Commissioner: delete a team-sheet player from the site (e.g. listed on the wrong team by mistake).
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "row-delete";
      remove.dataset.action = "delete-sheet";
      remove.dataset.team = row.sheetTeamId;
      remove.dataset.index = String(officeData.teams[row.sheetTeamId].roster.indexOf(row.player));
      remove.textContent = "×";
      remove.title = `Delete ${row.name} from the ${row.sheetTeamId} salary sheet (and the site)`;
      remove.setAttribute("aria-label", `Delete ${row.name} from the ${row.sheetTeamId} salary sheet`);
      actionCell.append(remove);
    }
    fragment.append(tr);
  }
  contractsRows.append(fragment);
  if (!canSave) contractsRows.querySelectorAll("input, select, button").forEach((input) => { input.disabled = true; });
  updateContractsMore();
}
function updateContractsMore() {
  const shown = contractsRows.children.length, total = contractsFiltered.length;
  contractsShown = Math.max(contractsShown, shown);
  const box = document.querySelector("#contracts-more");
  if (!box) return;
  box.hidden = shown >= total;
  document.querySelector("#contracts-more-count").textContent = `Showing ${shown.toLocaleString("en-US")} of ${total.toLocaleString("en-US")}`;
}
function showMoreContracts(all = false) {
  const shown = contractsRows.children.length;
  const to = all ? contractsFiltered.length : Math.min(contractsFiltered.length, shown + contractsPage);
  if (to > shown) appendContractRows(shown, to);
}

// Players entered on this page (not on a team salary sheet) whose name is also on a team sheet: duplicates.
function sheetNameSet() {
  return new Set(nflTeams.flatMap(({ id }) => officeData.teams[id].roster.map((player) => normalizePlayerName(player.name))));
}
const isDuplicateRow = (row, names) => row.source === "directory" && names.has(normalizePlayerName(row.name));

// Same-name rows are flagged as duplicates unless they were marked "Not a duplicate" together:
// data.notDuplicates = [[playerId, …], …], each the players sharing a name when one of them was marked.
function flagDuplicates(rows) {
  const cleared = (officeData.notDuplicates || []).map((ids) => new Set(ids));
  const byName = new Map();
  for (const row of rows) {
    const key = normalizePlayerName(row.name);
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(row);
  }
  for (const group of byName.values()) for (const row of group) {
    row.dupFlag = group.some((o) => o !== row && (o.player.id !== row.player.id || (o.player !== row.player && o.source === "sheet" && row.source === "sheet")) &&
      !cleared.some((set) => set.has(row.player.id) && set.has(o.player.id) && o.player.id !== row.player.id));
    row.dupGroup = group.map((o) => o.player.id);
  }
}

let contractsAllRows = [];
function renderContracts() {
  const rows = allPlayers();
  contractsAllRows = rows;
  const sheetNames = sheetNameSet();
  flagDuplicates(rows);
  for (const row of rows) { row.duplicate = row.dupFlag && isDuplicateRow(row, sheetNames); row.bioMissing = bioMissing(row); }
  fillFilterOptions(rows);
  renderHeader();
  const query = normalizePlayerName(searchInput.value);
  const filtered = rows.filter((row) =>
    (!query || normalizePlayerName(row.name).includes(query)) &&
    (!teamFilter.value || (teamFilter.value === "__none" ? !row.team : row.team === teamFilter.value)) &&
    (!positionFilter.value || row.position === positionFilter.value) &&
    (!faFilter.value || (faFilter.value === "__none" ? !row.faType : row.faType === faFilter.value)) &&
    (!blankExpFilter.checked || blankExp(row)) &&
    (!bioMissingFilter.checked || row.bioMissing.length > 0) &&
    (!dupOnlyFilter.checked || row.dupFlag) &&
    (!sourceFilter.value || (sourceFilter.value === "duplicate" ? row.duplicate : row.source === sourceFilter.value))
  ).sort(compareRows);
  const duplicates = rows.filter((row) => row.duplicate).length;
  const shownDirectory = filtered.filter((row) => row.source === "directory").length;
  const dupButton = document.querySelector("#delete-duplicates");
  dupButton.textContent = `Delete duplicates (${duplicates.toLocaleString("en-US")})`;
  dupButton.disabled = !canSave || !duplicates;
  const shownButton = document.querySelector("#delete-shown-directory");
  shownButton.textContent = `Delete shown players not on team sheets (${shownDirectory.toLocaleString("en-US")})`;
  shownButton.disabled = !canSave || !shownDirectory;
  const blanks = rows.filter(blankExp).length;
  document.querySelector("#contracts-bio-missing-count").textContent = `(${rows.filter((row) => row.bioMissing.length).length.toLocaleString("en-US")})`;
  document.querySelector("#contracts-dup-count").textContent = `(${rows.filter((row) => row.dupFlag).length.toLocaleString("en-US")})`;
  document.querySelector("#contracts-blank-exp-count").textContent = `(${blanks.toLocaleString("en-US")})`;

  // Only the first rows are built (a full league is ~2,000 players and ~85,000 page elements, which is what made
  // the page slow); more are added as you scroll down. Filters, search and sort still cover every player.
  const filterKey = JSON.stringify([searchInput.value, teamFilter.value, positionFilter.value, faFilter.value, blankExpFilter.checked, bioMissingFilter.checked, dupOnlyFilter.checked, sourceFilter.value, sortState]);
  if (filterKey !== contractsFilterKey) { contractsShown = contractsPage; contractsFilterKey = filterKey; }
  contractsFiltered = filtered;
  contractsRows.replaceChildren();
  appendContractRows(0, Math.min(filtered.length, contractsShown));

  document.querySelector("#contracts-total").textContent = rows.length.toLocaleString("en-US");
  contractsCount.textContent = `${filtered.length} of ${rows.length} ${rows.length === 1 ? "player" : "players"}`;
  contractsEmpty.hidden = filtered.length > 0;
  contractsEmpty.textContent = rows.length
    ? "No players match these filters."
    : "No players yet. Add one above, paste rows from your spreadsheet, or add players on a team salary sheet.";
}

function save(message) {
  try {
    writeStoredOffice(officeData);
    contractsStatus.textContent = message;
  } catch (error) {
    contractsStatus.textContent = `Could not save: ${error.message}.`;
  }
}

function findRowPlayer(tr) {
  if (tr.dataset.source === "directory") return officeData.contractPlayers.find(({ id }) => id === tr.dataset.playerId);
  return officeData.teams[tr.dataset.teamId]?.roster.find(({ id }) => id === tr.dataset.playerId);
}

// After a directory player's name or team changes, fold them into a matching
// salary-sheet player if one now exists.
function mergeAndReport(player) {
  if (mergeDirectoryIntoRosters(officeData)) {
    save(`${player.name} matches a player on the ${teamName(player.team)} salary sheet, so the two rows were combined and cap hits now show.`);
    renderContracts();
    return true;
  }
  return false;
}

// 5th-year option: marks the chosen season on his team salary sheet (adding it at $0 if he isn't on that season yet)
// and clears any other season he had marked.
contractsRows.addEventListener("change", (event) => {
  const select = event.target.closest("[data-fifth-year]");
  const tr = select?.closest("tr");
  if (!select || !tr || !canSave || tr.dataset.source === "directory") return;
  const player = findRowPlayer(tr);
  if (!player) return;
  const year = select.value ? Number(select.value) : null;
  const latest = [...player.activeSeasons].sort((a, b) => b - a)[0];
  for (const season of seasons) {
    const entry = seasonEntry(player, season);
    if (!isFifthYearOption(entry) || season === year) continue;
    delete entry.fifthYearOption;
    // A season that only existed for the option (all $0) comes off his sheet again.
    const money = entry.baseSalary + entry.proratedBonus + entry.rosterBonus + entry.guaranteedSalary;
    if (!money && player.activeSeasons.length > 1) player.activeSeasons = player.activeSeasons.filter((s) => s !== season);
  }
  let added = false;
  if (year !== null) {
    if (!isPlayerOnSeason(player, year)) {
      const source = seasonEntry(player, latest);
      player.seasons[year] = emptySeasonData(source.position, source.rosterType || "Active");
      player.activeSeasons.push(year);
      added = true;
    }
    seasonEntry(player, year).fifthYearOption = true;
  }
  save(year === null
    ? `${player.name} no longer has a 5th-year option.`
    : `${year} set as ${player.name}'s 5th-year option${added ? ` and added to his ${year} ${tr.dataset.teamId} salary sheet at $0` : ""}.`);
  renderContracts();
});

contractsRows.addEventListener("change", (event) => {
  const input = event.target.closest("[data-field]");
  const tr = input?.closest("tr");
  if (!input || !tr || !canSave) return;
  const player = findRowPlayer(tr);
  if (!player) return;
  const directory = tr.dataset.source === "directory";
  const field = input.dataset.field;
  const raw = input.value.trim();
  const fail = (message) => {
    input.setCustomValidity(message);
    input.reportValidity();
    input.setCustomValidity("");
    renderContracts();
  };

  if (directory && field === "name") {
    if (!raw || raw.length > 70) return fail("Enter a player name up to 70 characters.");
    player.name = raw;
    if (!mergeAndReport(player)) save(`Renamed to ${raw}.`);
    return;
  }
  if (directory && field === "team") {
    player.team = input.value;
    if (!mergeAndReport(player)) {
      save(`${player.name} moved to ${input.value === freeAgentTeamId ? "free agency" : input.value ? teamName(input.value) : "no team"}.`);
    }
    return;
  }
  if (directory && field === "position") {
    player.position = raw.toUpperCase().slice(0, 8);
    input.value = player.position;
    save(`${player.name}'s position updated.`);
    return;
  }
  if (field === "faType") {
    if (faTypeLevels.includes(raw.toUpperCase())) {
      input.value = faTypeInfo(player).note;
      contractsStatus.textContent = `${player.name}'s free agent type (${faTypeInfo(player).type || "not set"}) is worked out automatically from his experience and contract. This box is for tags and notes such as Franchise Tag.`;
      return;
    }
    player.faType = raw;
    save(`${player.name}'s free agent note ${raw ? "set to " + raw : "cleared"}.`);
    return;
  }
  if (field === "age" || field === "experience" || field === "length") {
    const value = raw === "" ? null : Number(raw);
    const [min, max] = field === "age" ? [15, 60] : field === "experience" ? [0, 40] : [0, 15];
    if (value !== null && !isIntegerInRange(value, min, max)) return fail(`Enter a whole number from ${min} to ${max}, or leave it blank.`);
    if (field === "age") {
      player.age = value;
      player.birthDate = null; // a typed age replaces the NFL birth date
    } else if (field === "experience") {
      player.experience = value;
    } else {
      player.contract = { ...playerContract(player), length: value };
    }
  } else if (contractMoneyFields.includes(field)) {
    const value = parseMoney(raw);
    if (value === undefined) return fail("Enter a whole dollar amount, such as $45,000,000 or 45M.");
    player.contract = { ...playerContract(player), [field]: value };
  } else {
    return;
  }
  save(`${player.name} updated.`);
  // Update this row in place so keyboard focus moves on to the next cell normally.
  if (input.dataset.money) {
    const value = playerContract(player)[field];
    input.value = value === null ? "" : formatCurrency(value);
  }
  const aav = contractAav(playerContract(player));
  tr.querySelector(".contracts-aav").textContent = aav === null ? "—" : formatCurrency(aav);
});

contractsRows.addEventListener("click", async (event) => {
  const merge = event.target.closest('[data-action="merge-duplicate"]');
  if (merge && siteIsCommissioner()) {
    const teamId = merge.dataset.team, a = Number(merge.dataset.a), b = Number(merge.dataset.b);
    const roster = officeData.teams[teamId]?.roster || [];
    if (!sameTeamMergeable(officeData, teamId, a, b)) { renderContracts(); return; }
    const name = roster[a].name;
    const ok = await confirmAction(`Merge the two ${name} entries on the ${teamId} salary sheet (seasons ${roster[a].activeSeasons.join(", ")} and ${roster[b].activeSeasons.join(", ")}) into one player? His transactions, ratings and depth chart spots follow the merged player.`, { confirmLabel: "Merge" });
    if (!ok) return;
    const result = mergeSameTeamPlayers(officeData, teamId, a, b);
    if (result.error) { contractsStatus.textContent = result.error; return; }
    officeData = result.data;
    save(`${name}: the two ${teamId} entries are now one player (seasons ${officeData.teams[teamId].roster.find((p) => p.id === result.kept).activeSeasons.join(", ")}).`);
    renderContracts();
    return;
  }
  const notDup = event.target.closest('[data-action="not-duplicate"]');
  if (notDup && canSave) {
    const id = notDup.closest("tr")?.dataset.playerId;
    const row = contractsAllRows.find((r) => r.player.id === id);
    if (!row) return;
    const ids = [...new Set(row.dupGroup)];
    officeData.notDuplicates = [...(officeData.notDuplicates || []).filter((g) => !g.every((x) => ids.includes(x))), ids];
    save(`${row.name}: marked as different players. The duplicate flag is cleared.`);
    renderContracts();
    return;
  }
});
contractsRows.addEventListener("click", async (event) => {
  const sheetDelete = event.target.closest('[data-action="delete-sheet"]');
  if (!sheetDelete || !siteIsCommissioner()) return;
  const teamId = sheetDelete.dataset.team;
  const roster = officeData.teams[teamId]?.roster || [];
  const player = roster[Number(sheetDelete.dataset.index)];
  if (!player) return;
  const years = player.activeSeasons.join(", ") || "no seasons";
  const ok = await confirmAction(`Delete ${player.name} (${teamId}, seasons ${years}) from the site? He comes off the ${teamName(teamId)} salary sheet and the depth chart, and his cap hits go with him. Past transactions and stats stay. This can't be undone.`,
    { confirmLabel: "Delete player", danger: true });
  if (!ok) return;
  const before = JSON.stringify(officeData);
  officeData.teams[teamId].roster = roster.filter((p) => p !== player);
  // Take him off depth charts (any team) so no spot points at a player who isn't there.
  const stillThere = nflTeams.some(({ id }) => officeData.teams[id].roster.some((p) => p.id === player.id));
  if (!stillThere && officeData.depthCharts) {
    const scrub = (v) => Array.isArray(v) ? v.map((x) => (x === player.id ? null : scrub(x))) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x === player.id ? null : scrub(x)])) : v;
    const cleaned = scrub(officeData.depthCharts);
    const trial = { ...officeData, depthCharts: cleaned };
    if (validateOfficeData(trial)) officeData.depthCharts = cleaned;
  }
  if (!validateOfficeData(officeData)) {
    officeData = JSON.parse(before);
    contractsStatus.textContent = `${player.name} couldn't be deleted (the league data wouldn't be valid without him). Nothing was changed.`;
    return;
  }
  save(`${player.name} deleted from the ${teamId} salary sheet.`);
  renderContracts();
  renderDraftDupes();
});
contractsRows.addEventListener("click", (event) => {
  const button = event.target.closest('[data-action="delete"]');
  const tr = button?.closest("tr");
  if (!tr || !canSave) return;
  const player = findRowPlayer(tr);
  if (!player) return;
  if (!button.classList.contains("is-armed")) {
    button.classList.add("is-armed");
    button.textContent = "Remove?";
    setTimeout(() => {
      if (!button.isConnected) return;
      button.classList.remove("is-armed");
      button.textContent = "×";
    }, 4000);
    return;
  }
  officeData.contractPlayers = officeData.contractPlayers.filter(({ id }) => id !== player.id);
  save(`${player.name} removed from Player Contracts.`);
  renderContracts();
});

contractsRows.addEventListener("focusin", (event) => {
  const input = event.target.closest("[data-money]");
  if (input) input.value = input.value.replace(/[$,\s]/g, "");
});

contractsRows.addEventListener("focusout", (event) => {
  const input = event.target.closest("[data-money]");
  const value = input && parseMoney(input.value);
  if (input && typeof value === "number") input.value = formatCurrency(value);
});

contractsHeader.addEventListener("click", (event) => {
  const button = event.target.closest("[data-sort-key]");
  if (!button) return;
  const key = button.dataset.sortKey;
  sortState = sortState.key === key ? { key, direction: -sortState.direction } : { key, direction: 1 };
  renderContracts();
});

for (const control of [teamFilter, positionFilter, faFilter]) control.addEventListener("change", renderContracts);
searchInput.addEventListener("input", renderContracts);
blankExpFilter.addEventListener("change", renderContracts);
sourceFilter.addEventListener("change", renderContracts);
bioMissingFilter.addEventListener("change", renderContracts);
dupOnlyFilter.addEventListener("change", renderContracts);

// ---- Delete players entered on this page (never team salary sheet players) ----
async function deleteDirectoryPlayers(ids, what) {
  if (!canSave || !ids.size) return;
  const ok = await confirmAction(`Delete ${ids.size.toLocaleString("en-US")} ${what}? Only players entered on this page are deleted. Players on team salary sheets aren't touched. This can't be undone.`,
    { confirmLabel: `Delete ${ids.size.toLocaleString("en-US")}`, danger: true });
  if (!ok) return;
  officeData.contractPlayers = officeData.contractPlayers.filter(({ id }) => !ids.has(id));
  save(`Deleted ${ids.size.toLocaleString("en-US")} ${what}.`);
  renderContracts();
}
document.querySelector("#delete-duplicates").addEventListener("click", () => {
  const names = sheetNameSet();
  const ids = new Set(officeData.contractPlayers.filter((player) => names.has(normalizePlayerName(player.name))).map(({ id }) => id));
  deleteDirectoryPlayers(ids, `duplicate ${ids.size === 1 ? "player" : "players"} (also on a team salary sheet)`);
});
document.querySelector("#delete-shown-directory").addEventListener("click", () => {
  const ids = new Set(contractsFiltered.filter((row) => row.source === "directory").map((row) => row.player.id));
  deleteDirectoryPlayers(ids, `${ids.size === 1 ? "player" : "players"} not on a team sheet`);
});

// ---- Add a single player ----
const addTeamSelect = addForm.elements.team;
for (const [value] of teamOptions) {
  addTeamSelect.add(new Option(value ? (value === freeAgentTeamId ? "Free agent (FA)" : `${teamName(value)} (${value})`) : "No team", value));
}
addTeamSelect.value = freeAgentTeamId;

addForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!canSave || !addForm.reportValidity()) return;
  const name = addForm.elements.name.value.trim();
  const team = addTeamSelect.value;
  if (!name) return;
  if (officeData.contractPlayers.length >= 10000) {
    contractsStatus.textContent = "Player Contracts has reached its 10,000-player limit.";
    return;
  }
  const player = { id: newRecordId("contract"), name, team, position: addForm.elements.position.value.trim().toUpperCase().slice(0, 8), experience: null };
  officeData.contractPlayers.push(player);
  addForm.elements.name.value = "";
  addForm.elements.position.value = "";
  if (!mergeAndReport(player)) {
    save(`${name} added${team ? ` to ${team === freeAgentTeamId ? "free agency" : teamName(team)}` : ""}.`);
    renderContracts();
  }
  addForm.elements.name.focus();
});

// ---- Fill age and experience from the NFL roster snapshot ----
document.querySelector("#fill-ages").addEventListener("click", () => {
  if (!canSave) return;
  if (typeof nflExperienceSnapshot === "undefined") {
    contractsStatus.textContent = "NFL roster data could not be loaded. No changes were made.";
    return;
  }
  const year = currentLeagueYear();
  const yearOffset = Math.max(0, year - nflExperienceSnapshot.season);
  let ages = 0;
  let experiences = 0;
  let bios = 0;
  const overwrite = document.querySelector("#fill-overwrite").checked;
  const missed = [];
  const people = [
    ...nflTeams.flatMap(({ id }) => officeData.teams[id].roster.map((player) => ({ player, team: id, sheet: true }))),
    ...officeData.contractPlayers.map((player) => ({ player, team: player.team, sheet: false }))
  ];
  if (!people.length) {
    contractsStatus.textContent = "No players yet.";
    return;
  }
  for (const { player, team, sheet } of people) {
    const position = sheet ? playerDisplayPosition(player, year) : player.position;
    const match = matchNflExperience(player.name, position, team || null);
    if (!match.record) {
      // Same name but a different kind of player (an LS vs the OL Aaron Brewer): say so, so it can be checked.
      missed.push(match.error === "position-mismatch" ? `${player.name} (${position || "?"}; NFL has ${[...new Set(match.candidates.map((c) => c.position))].join("/")})` : player.name);
      continue;
    }
    if (match.record.birthDate) {
      player.birthDate = match.record.birthDate;
      player.age = null;
      ages += 1;
    }
    // Bio blanks for the player profile (college, size, draft) — never overwrites.
    const profile = playerProfile(player);
    let bioChanged = false;
    if (!profile.college && match.record.college) { profile.college = match.record.college; bioChanged = true; }
    if (!profile.height && match.record.height) { profile.height = formatHeight(match.record.height); bioChanged = true; }
    if (!profile.weight && match.record.weight) { profile.weight = match.record.weight; bioChanged = true; }
    if (!profile.draftYear && match.record.draftYear) {
      Object.assign(profile, { draftYear: match.record.draftYear, draftRound: match.record.draftRound || null, draftPick: match.record.draftPick || null });
      bioChanged = true;
    }
    if (bioChanged) { player.profile = profile; bios += 1; }
    const experience = Math.min(40, match.experience + yearOffset);
    if (overwrite || player.experience == null) {
      player.experience = experience;
      experiences += 1;
    }
  }
  const missedText = missed.length
    ? ` No NFL match for ${missed.length}: ${missed.slice(0, 12).join(", ")}${missed.length > 12 ? ", …" : ""}.`
    : "";
  save(`Set ${ages} ages from NFL birth dates (they stay current automatically) and ${overwrite ? "set" : "filled"} ${experiences} ${overwrite ? "" : "blank "}experience values (completed seasons, rookies = 0). Filled profile bios (college, height, weight, draft) for ${bios} ${bios === 1 ? "player" : "players"}.${missedText}`);
  renderContracts();
});

// ---- Paste import ----
// Header text → field. Exact names first, then looser "contains" rules so
// headers like "Original Contract Length" or "Total Signing Bonus" still match.
function pasteFieldForHeader(header) {
  const h = header.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!h || /^20\d\d$/.test(h) || h.includes("caphit") || h === "aav" || h.includes("averageannual")) return null;
  const exact = {
    playername: "name", player: "name", name: "name", fullname: "name",
    team: "team", tm: "team", currentteam: "team",
    pos: "position", position: "position",
    age: "age",
    exp: "experience", yrsexp: "experience", yearsexp: "experience", experience: "experience",
    yearsofexperience: "experience", yearsexperience: "experience",
    fatype: "faType", freeagenttype: "faType", fa: "faType", fastatus: "faType", freeagent: "faType", freeagency: "faType",
    length: "length", years: "length", yrs: "length", contractlength: "length", contractyears: "length",
    totalvalue: "totalValue", value: "totalValue", contractvalue: "totalValue",
    signingbonus: "signingBonus", totalsigningbonus: "signingBonus", bonus: "signingBonus",
    guaranteed: "guaranteed", totalguaranteed: "guaranteed", gtd: "guaranteed", guarantees: "guaranteed", totalgtd: "guaranteed"
  };
  if (exact[h]) return exact[h];
  if (h.includes("signing")) return "signingBonus";
  if (h.includes("guarant") || h.endsWith("gtd")) return "guaranteed";
  if (h.includes("length") || h.endsWith("years")) return "length";
  if (h.includes("totalvalue") || h.endsWith("value")) return "totalValue";
  if (h.includes("freeagent") || h.includes("fatype")) return "faType";
  if (h.includes("experience")) return "experience";
  if (h.includes("playername")) return "name";
  return null;
}

function teamIdFromText(text) {
  const value = text.trim().toLowerCase();
  if (!value) return null;
  if (isFreeAgentText(value)) return freeAgentTeamId;
  return lookupTeamId(value) || undefined;
}

const blankCell = (text) => text === undefined || /^(|-|–|—|n\/?a|none)$/i.test(text.trim());

// Parses one pasted row. Returns { changes } or { error }.
function parseContractRow(cell) {
  const changes = {};
  const age = cell("age");
  if (!blankCell(age)) {
    const value = Math.floor(Number(age));
    if (!isIntegerInRange(value, 15, 60)) return { error: `age "${age}" isn't a number from 15 to 60` };
    changes.age = value;
  }
  const experience = cell("experience");
  if (!blankCell(experience)) {
    const value = /^r(ookie)?$/i.test(experience.trim()) ? 1 : Number(experience);
    if (!isIntegerInRange(value, 0, 40)) return { error: `experience "${experience}" isn't whole years from 0 to 40` };
    changes.experience = value;
  }
  const faType = cell("faType");
  if (!blankCell(faType)) {
    if (faType.trim().length > 24) return { error: "free agent type is longer than 24 characters" };
    changes.faType = faType.trim();
  }
  const position = cell("position");
  if (!blankCell(position)) changes.position = position.trim().toUpperCase().slice(0, 8);
  const length = cell("length");
  if (!blankCell(length)) {
    const value = Number(length.replace(/\s*(yrs?|years?)$/i, ""));
    if (!isIntegerInRange(value, 0, 15)) return { error: `length "${length}" isn't whole years from 0 to 15` };
    changes.length = value;
  }
  for (const field of contractMoneyFields) {
    const text = cell(field);
    if (blankCell(text)) continue;
    const value = parseMoney(text);
    if (value === undefined || value === null) return { error: `"${text}" isn't a dollar amount` };
    changes[field] = value;
  }
  return { changes };
}

function applyContractChanges(player, source, changes) {
  if (changes.age !== undefined) {
    player.age = changes.age;
    player.birthDate = null;
  }
  if (changes.faType !== undefined) player.faType = changes.faType;
  if (changes.experience !== undefined) {
    player.experience = changes.experience;
  }
  if (changes.position !== undefined && source === "directory") player.position = changes.position;
  const contractChanges = Object.fromEntries(["length", ...contractMoneyFields]
    .filter((field) => changes[field] !== undefined).map((field) => [field, changes[field]]));
  if (Object.keys(contractChanges).length) player.contract = { ...playerContract(player), ...contractChanges };
}

// Names from a contract-details paste that matched nobody, with the closest players on the site to check spelling.
function nameDistance(a, b) {
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > 6) return 99;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i += 1) {
    const cur = [i];
    for (let j = 1; j <= n; j += 1) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
let notFoundList = [];
function renderNotFound(list, byName) {
  notFoundList = list;
  const box = document.querySelector("#contracts-notfound");
  box.hidden = !list.length;
  if (!list.length) return;
  document.querySelector("#contracts-notfound-title").textContent = `${list.length} ${list.length === 1 ? "name" : "names"} not found`;
  const everyone = [...byName.values()].flat();
  document.querySelector("#contracts-notfound-rows").replaceChildren(...list.map((row) => {
    const key = normalizePlayerName(row.name);
    const last = key.split(" ").pop();
    const close = everyone.map((entry) => {
      const other = normalizePlayerName(entry.player.name);
      let score = nameDistance(key, other);
      if (other.split(" ").pop() === last) score -= 2; // same last name
      if (row.team && entry.team === row.team) score -= 1; // same team
      return { entry, score };
    }).filter(({ score }) => score <= 3).sort((a, b) => a.score - b.score).slice(0, 3);
    row.suggestions = close.map(({ entry }) => `${entry.player.name} (${entry.team || "—"})`);
    const tr = document.createElement("tr");
    tr.insertCell().textContent = row.name;
    tr.insertCell().textContent = row.team || "—";
    tr.insertCell().textContent = row.suggestions.join(" · ") || "No close match";
    return tr;
  }));
}
document.querySelector("#contracts-notfound-copy").addEventListener("click", async () => {
  const text = ["Name\tTeam\tClosest on the site", ...notFoundList.map((r) => `${r.name}\t${r.team || ""}\t${(r.suggestions || []).join("; ")}`)].join("\n");
  try { await navigator.clipboard.writeText(text); contractsStatus.textContent = "Not-found list copied: paste it into your spreadsheet."; }
  catch { contractsStatus.textContent = "Couldn't copy from this browser. Select the table and copy it instead."; }
});

const listNames = (names) => `${names.slice(0, 10).join(", ")}${names.length > 10 ? `, and ${names.length - 10} more` : ""}`;

document.querySelector("#contracts-paste-import").addEventListener("click", () => {
  if (!canSave) return;
  const lines = document.querySelector("#contracts-paste-input").value.replace(/^﻿/, "").split(/\r?\n/)
    .filter((line) => line.trim());
  if (lines.length < 2) {
    contractsStatus.textContent = "Paste a header row and at least one player row.";
    return;
  }
  // Use the first line that has a Player Name column as the header row.
  const headerIndex = lines.findIndex((line) => line.split("\t").some((cell) => pasteFieldForHeader(cell) === "name"));
  if (headerIndex === -1) {
    contractsStatus.textContent = "Couldn't find a header row with a Player Name column. Include your spreadsheet's header row when you copy. No changes were made.";
    return;
  }
  const columnsFound = new Map();
  lines[headerIndex].split("\t").forEach((cell, index) => {
    const field = pasteFieldForHeader(cell);
    if (field && !columnsFound.has(field)) columnsFound.set(field, index);
  });

  // Every existing player, from salary sheets and from this page's directory.
  const byName = new Map();
  const remember = (entry) => {
    const key = normalizePlayerName(entry.player.name);
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(entry);
  };
  for (const { id } of nflTeams) officeData.teams[id].roster.forEach((player) => remember({ source: "sheet", team: id, player }));
  officeData.contractPlayers.forEach((player) => remember({ source: "directory", team: player.team, player }));

  const contractOnly = document.querySelector("#contracts-paste-only").checked;
  const notFound = [];
  let updated = 0;
  const added = [];
  const unknownTeams = [];
  const ambiguous = [];
  const badRows = [];
  for (let index = headerIndex + 1; index < lines.length; index += 1) {
    const cells = lines[index].split("\t");
    const cell = (field) => (columnsFound.has(field) ? (cells[columnsFound.get(field)] ?? "").trim() : undefined);
    const name = (cell("name") || "").trim();
    if (!name) continue; // blank or subtotal rows
    if (name.length > 70) {
      badRows.push(`row ${index + 1} (name too long)`);
      continue;
    }
    const parsed = parseContractRow(cell);
    if (parsed.error) {
      badRows.push(`${name}: ${parsed.error}`);
      continue;
    }
    const teamText = cell("team") || "";
    const teamId = teamIdFromText(teamText);
    if (teamId === undefined) {
      unknownTeams.push(`${name} (${teamText})`);
      continue;
    }
    const sameName = byName.get(normalizePlayerName(name)) || [];
    let match = null;
    if (teamId) {
      const onTeam = sameName.filter((entry) => entry.team === teamId);
      if (onTeam.length > 1) {
        ambiguous.push(name);
        continue;
      }
      if (onTeam.length === 1) {
        match = onTeam[0];
      } else {
        // Only this page knows him, under another team: treat it as a move.
        const movable = sameName.filter((entry) => entry.source === "directory");
        if (movable.length === 1 && !sameName.some((entry) => entry.source === "sheet")) {
          match = movable[0];
          if (!contractOnly) { match.player.team = teamId; match.team = teamId; }
        }
      }
    } else if (sameName.length > 1) {
      ambiguous.push(name);
      continue;
    } else if (sameName.length === 1) {
      match = sameName[0];
    }
    if (match) {
      // Contract details only: just the original contract fields; age, experience, FA type and position stay.
      const changes = contractOnly ? Object.fromEntries(Object.entries(parsed.changes).filter(([field]) => field === "length" || contractMoneyFields.includes(field))) : parsed.changes;
      applyContractChanges(match.player, match.source, changes);
      updated += 1;
      continue;
    }
    if (contractOnly) { notFound.push({ name, team: teamId || teamText || "" }); continue; }
    if (officeData.contractPlayers.length >= 10000) {
      badRows.push(`${name}: Player Contracts is full`);
      continue;
    }
    const player = { id: newRecordId("contract"), name, team: teamId || "", position: "", experience: null };
    applyContractChanges(player, "directory", parsed.changes);
    officeData.contractPlayers.push(player);
    remember({ source: "directory", team: player.team, player });
    added.push(name);
  }

  const merged = contractOnly ? 0 : mergeDirectoryIntoRosters(officeData);
  renderNotFound(notFound, byName);
  const parts = [contractOnly
    ? `Updated the contract details of ${updated} ${updated === 1 ? "player" : "players"}.${notFound.length ? ` ${notFound.length} ${notFound.length === 1 ? "name wasn't" : "names weren't"} found; they're listed under the box with the closest names on the site.` : ""}`
    : `Updated ${updated} and added ${added.length} ${updated + added.length === 1 ? "player" : "players"}.`];
  if (merged) parts.push(`${merged} matched players already on their team's salary sheet and were combined with them.`);
  if (unknownTeams.length) parts.push(`Team not recognized, so skipped: ${listNames(unknownTeams)}.`);
  if (ambiguous.length) parts.push(`More than one player has this name, add a Team column: ${listNames(ambiguous)}.`);
  if (badRows.length) parts.push(`Skipped rows with problems: ${listNames(badRows)}.`);
  if (updated || added.length) {
    // Keep the box (and the panel open) when names weren't found, so they can be fixed and pasted again.
    if (!notFound.length) {
      document.querySelector("#contracts-paste-input").value = "";
      document.querySelector("#contracts-import-panel").open = false;
    }
    save(parts.join(" "));
  } else {
    contractsStatus.textContent = parts.join(" ");
  }
  renderContracts();
  contractsStatus.scrollIntoView({ behavior: "smooth", block: "center" });
});

window.addEventListener("storage", (event) => {
  if (event.key !== officeStorageKey) return;
  try {
    officeData = event.newValue ? loadStoredOfficeData(JSON.parse(event.newValue)) : emptyOfficeData();
    renderContracts();
  } catch {
    contractsStatus.textContent = "An update from another tab could not be read.";
  }
});

// Commissioner: fix contracts of players signed from a practice squad before the contract was set on promotion.
try {
  if (siteIsCommissioner() && siteMayEditPage()) {
    const fixed = repairPsActiveContracts(officeData);
    if (fixed.length) save(`Fixed the contract total for ${fixed.length} player${fixed.length === 1 ? "" : "s"} signed from a practice squad to an active roster (now the 1-year minimum): ${fixed.join(", ")}.`);
  }
} catch { /* nothing to fix */ }

renderContracts();

// ---- Draft slot duplicates (commissioner): players sharing a draft year, round and pick. Fix them right here, or open
// a player's profile in a pop-up. Same check as the 5th-year options page (draftSlotDuplicates).
function renderDraftDupes() {
  const box = document.querySelector("#draft-dupes");
  if (!box) return;
  const dupes = siteIsCommissioner() ? draftSlotDuplicates(officeData) : [];
  box.hidden = !dupes.length;
  if (!dupes.length) { box.replaceChildren(); return; }
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const title = el("h3", "", `⚠ ${dupes.length} draft slot${dupes.length === 1 ? "" : "s"} shared by more than one player`);
  title.id = "draft-dupes-title";
  box.replaceChildren(title, el("p", "hub-note", "One player in each group has the wrong draft details. Fix his year, round or pick and save, or click his name to open his profile. 5th-year options use these."));
  for (const g of dupes) {
    const group = el("div", "draft-dupes-group");
    group.append(el("strong", "", `${g.year} · Round ${g.round} · Pick ${g.pick}`));
    for (const { player, teamId } of g.players) {
      const row = el("div", "draft-dupes-row");
      row.dataset.playerId = player.id;
      row.dataset.teamId = teamId;
      const name = el("button", "player-name-link", player.name);
      name.type = "button";
      name.dataset.dupeOpen = "1";
      name.title = "Open his profile";
      const p = playerProfile(player);
      const num = (field, value, min, max, label) => { const i = el("input"); i.type = "number"; i.min = min; i.max = max; i.value = value ?? ""; i.name = field; i.setAttribute("aria-label", `${player.name} ${label}`); return i; };
      const saveBtn = el("button", "workspace-button", "Save");
      saveBtn.type = "button";
      saveBtn.dataset.dupeSave = "1";
      row.append(name, el("span", "", `${teamName(teamId)} · ${player.position || seasonEntry(player, currentLeagueYear())?.position || ""}`),
        el("label", "", "Year "), num("draftYear", p.draftYear ?? g.year, 1936, 2100, "draft year"),
        el("label", "", "Rd "), num("draftRound", p.draftRound ?? g.round, 1, 20, "draft round"),
        el("label", "", "Pick "), num("draftPick", p.draftPick ?? g.pick, 1, 400, "draft pick"), saveBtn);
      group.append(row);
    }
    box.append(group);
  }
}
document.querySelector("#draft-dupes")?.addEventListener("click", (event) => {
  const row = event.target.closest(".draft-dupes-row");
  if (!row) return;
  const player = officeData.teams[row.dataset.teamId]?.roster.find(({ id }) => id === row.dataset.playerId);
  if (!player) return;
  if (event.target.closest("[data-dupe-open]")) {
    openPlayerPopup(player.id, () => { officeData = readStoredOffice() || officeData; renderContracts(); renderDraftDupes(); });
    return;
  }
  if (!event.target.closest("[data-dupe-save]") || !siteIsCommissioner()) return;
  const v = (name) => { const x = row.querySelector(`[name="${name}"]`).value.trim(); return x === "" ? null : Number(x); };
  const draftYear = v("draftYear"), draftRound = v("draftRound"), draftPick = v("draftPick");
  if ([draftYear, draftRound, draftPick].some((x) => x !== null && !Number.isInteger(x))) { contractsStatus.textContent = "Year, round and pick must be whole numbers."; return; }
  // Year with no round or pick: went undrafted in the league (keeps the NFL's own draft round from filling in).
  player.profile = { ...playerProfile(player), draftYear, draftRound, draftPick, undrafted: Boolean(draftYear && !draftRound && !draftPick) };
  if (!validateOfficeData(officeData)) { officeData = readStoredOffice() || officeData; contractsStatus.textContent = "Those draft details aren't valid (year 1936–2100, round 1–20, pick 1–400)."; renderDraftDupes(); return; }
  save(player.profile.undrafted ? `${player.name}: undrafted (${draftYear}).` : `${player.name}: drafted ${draftYear ?? "?"}, round ${draftRound ?? "?"}, pick ${draftPick ?? "?"}.`);
  renderDraftDupes();
});
renderDraftDupes();

// "Show more": also loads the next rows on its own when you scroll near the bottom of the list.
document.querySelector("#contracts-more-button")?.addEventListener("click", () => showMoreContracts());
document.querySelector("#contracts-all-button")?.addEventListener("click", () => showMoreContracts(true));
// The table scrolls inside its own box: load the next rows when that box nears its bottom.
document.querySelector(".contracts-table-wrap")?.addEventListener("scroll", (event) => {
  const box = event.currentTarget;
  if (box.scrollTop + box.clientHeight > box.scrollHeight - 900) showMoreContracts();
}, { passive: true });

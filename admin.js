// League Cap Directory. Data model, validation and migrations live in league-core.js.
const adminCapRows = document.querySelector("#admin-cap-rows");
const adminStorageNotice = document.querySelector("#admin-storage-notice");
const adminStatus = document.querySelector("#admin-status");

function renderAdminCaps(data) {
  adminCapRows.replaceChildren();
  for (const year of seasons) {
    const row = adminCapRows.insertRow();
    row.insertCell().textContent = String(year);
    const capCell = row.insertCell();
    capCell.className = "admin-cap-cell";
    const input = document.createElement("input");
    input.type = "text";
    input.maxLength = 12;
    input.inputMode = "decimal";
    input.value = data.leagueCaps[year] === null ? "" : formatCurrency(data.leagueCaps[year]);
    input.placeholder = "Set base cap";
    input.dataset.year = String(year);
    input.dataset.currency = "true";
    input.setAttribute("aria-label", `${year} league-wide base salary cap in dollars`);
    capCell.append(input);
  }
}

function parseAdminCurrency(input) {
  const rawValue = input.value.trim().replace(/[$,\s]/g, "");
  if (!/^\d+$/.test(rawValue)) return null;
  const value = Number(rawValue);
  return isIntegerInRange(value) ? value : null;
}

let officeData = emptyOfficeData();
let safeToSave = siteMayEditPage(); // commissioners only on nfl.nbn.today
let storageAvailable = true;
try {
  const saved = localStorage.getItem(officeStorageKey);
  if (saved) {
    const parsed = JSON.parse(saved);
    officeData = loadStoredOfficeData(parsed);
    if (parsed.version !== officeData.version) writeStoredOffice(officeData);
  }
} catch (error) {
  storageAvailable = false;
  safeToSave = false;
  adminStorageNotice.textContent = error instanceof SyntaxError
    ? "Saved front-office data could not be read. It has not been overwritten; correct the saved data or restore a valid backup from a team sheet."
    : `${error.message || "Browser storage is unavailable."} No saved data was changed.`;
}

renderAdminCaps(officeData);
if (!safeToSave) {
  adminCapRows.querySelectorAll("input").forEach((input) => { input.disabled = true; });
}

adminCapRows.addEventListener("change", (event) => {
  const input = event.target.closest("[data-year]");
  if (!input) return;
  const year = Number(input.dataset.year);
  const value = input.value.trim() ? parseAdminCurrency(input) : null;
  if (input.value.trim() && (value === null || !input.validity.valid)) {
    input.setCustomValidity("Enter a whole dollar amount, such as $1,000,000.");
    input.reportValidity();
    input.setCustomValidity("");
    input.value = officeData.leagueCaps[year] === null ? "" : formatCurrency(officeData.leagueCaps[year]);
    return;
  }

  const updatedData = { ...officeData, leagueCaps: { ...officeData.leagueCaps, [year]: value } };
  if (storageAvailable) {
    try {
      writeStoredOffice(updatedData);
    } catch (error) {
      storageAvailable = false;
      adminStorageNotice.textContent = `Could not save this data in browser storage: ${error.message}. Changes are only in memory until storage is available.`;
      input.value = officeData.leagueCaps[year] === null ? "" : formatCurrency(officeData.leagueCaps[year]);
      return;
    }
  }
  officeData = updatedData;
  input.value = value === null ? "" : formatCurrency(value);
  adminStatus.textContent = `${year} league-wide base salary cap ${value === null ? "cleared" : "updated"}.`;
});

adminCapRows.addEventListener("focusin", (event) => {
  const input = event.target.closest("[data-currency='true']");
  if (input) input.value = input.value.replace(/[$,\s]/g, "");
});

adminCapRows.addEventListener("focusout", (event) => {
  const input = event.target.closest("[data-currency='true']");
  const value = input && parseAdminCurrency(input);
  if (input && value !== null) input.value = formatCurrency(value);
});

window.addEventListener("storage", (event) => {
  if (event.key !== officeStorageKey) return;
  try {
    officeData = event.newValue ? loadStoredOfficeData(JSON.parse(event.newValue)) : emptyOfficeData();
    renderAdminCaps(officeData);
    adminStatus.textContent = "Front-office updates synced from another tab.";
  } catch (error) {
    adminStatus.textContent = `${error.message || "The update from another tab could not be read."} Current values were not changed.`;
  }
});

// ---- Minimum player salaries ----
const adminMinHead = document.querySelector("#admin-min-head");
const adminMinRows = document.querySelector("#admin-min-rows");
const minimumYear = () => seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0];
const minimumSeasons = seasons.filter((year) => year !== 2033); // the table stops at 2032

function renderMinimums(data) {
  const head = document.createElement("tr");
  for (const label of ["YEARS OF EXPERIENCE", ...minimumSeasons.map(String)]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = label;
    if (label === String(minimumYear())) th.className = "is-current";
    head.append(th);
  }
  adminMinHead.replaceChildren(head);
  adminMinRows.replaceChildren(...minimumTiers.map((tier) => {
    const row = document.createElement("tr");
    const th = document.createElement("th");
    th.scope = "row";
    th.textContent = tier === "0" ? "0 (rookies)" : tier === "7+" ? "7+" : tier;
    row.append(th);
    for (const year of minimumSeasons) {
      const cell = row.insertCell();
      cell.className = `admin-cap-cell${year === minimumYear() ? " is-current" : ""}`;
      const input = document.createElement("input");
      input.type = "text";
      input.maxLength = 14;
      input.inputMode = "decimal";
      const value = data.minimumSalaries?.[year]?.[tier];
      input.value = value === null || value === undefined ? "" : formatCurrency(value);
      input.placeholder = "—";
      input.dataset.minYear = String(year);
      input.dataset.minTier = tier;
      input.disabled = !safeToSave;
      input.setAttribute("aria-label", `${year} minimum salary for ${minimumTierLabel(tier)} of experience`);
      cell.append(input);
    }
    return row;
  }));
  document.querySelector("#admin-min-copy").disabled = !safeToSave;
}

function saveMinimums(updated, message) {
  if (storageAvailable) {
    try { writeStoredOffice(updated); } catch (error) {
      storageAvailable = false;
      adminStorageNotice.textContent = `Could not save this data in browser storage: ${error.message}. Changes are only in memory until storage is available.`;
      renderMinimums(officeData);
      return false;
    }
  }
  officeData = updated;
  adminStatus.textContent = message;
  return true;
}

adminMinRows.addEventListener("change", (event) => {
  const input = event.target.closest("[data-min-tier]");
  if (!input || !safeToSave) return;
  const year = Number(input.dataset.minYear), tier = input.dataset.minTier;
  const value = input.value.trim() ? parseMoneyText(input.value) : null;
  if (value === undefined) {
    input.setCustomValidity("Enter a whole dollar amount, such as $840,000 or 0.84M.");
    input.reportValidity();
    input.setCustomValidity("");
    const old = officeData.minimumSalaries?.[year]?.[tier];
    input.value = old === null || old === undefined ? "" : formatCurrency(old);
    return;
  }
  const table = JSON.parse(JSON.stringify(officeData.minimumSalaries || {}));
  table[year] = { ...(table[year] || {}), [tier]: value };
  if (saveMinimums({ ...officeData, minimumSalaries: table }, `${year} minimum for ${minimumTierLabel(tier)} of experience ${value === null ? "cleared" : `set to ${formatCurrency(value)}`}.`)) {
    input.value = value === null ? "" : formatCurrency(value);
  }
});
adminMinRows.addEventListener("focusin", (event) => {
  const input = event.target.closest("[data-min-tier]");
  if (input) input.value = input.value.replace(/[$,\s]/g, "");
});
adminMinRows.addEventListener("focusout", (event) => {
  const input = event.target.closest("[data-min-tier]");
  const value = input && parseMoneyText(input.value);
  if (input && value) input.value = formatCurrency(value);
});

// Paste a block of cells from Excel / Google Sheets. Plain values fill right and down from the box you pasted into.
// If the block includes the header row (years) or the experience column, those are used to place each value.
function minimumTierFromLabel(text) {
  const t = String(text || "").trim().toLowerCase().replace(/\s+/g, "").replace(/[–—]/g, "-");
  const m = t.match(/^(0|1|2|3|4-6|7\+)(\(.*\)|yrs?|years?)?$/) || t.match(/^(0|1|2|3|4-6|7\+)(?![\d,.kKmM])/);
  return m && minimumTiers.includes(m[1]) ? m[1] : null;
}
adminMinRows.addEventListener("paste", (event) => {
  const input = event.target.closest("[data-min-tier]");
  const text = event.clipboardData?.getData("text/plain") || "";
  if (!input || !safeToSave || !/[\t\n]/.test(text.trim())) return; // a single value pastes normally
  event.preventDefault();
  let grid = text.replace(/\r/g, "").split("\n").map((line) => line.split("\t"));
  while (grid.length && grid[grid.length - 1].every((c) => !c.trim())) grid.pop();
  // Header row: cells that are seasons in this table.
  let years = null;
  const headerYears = grid[0].map((c) => (/^\s*\d{4}\s*$/.test(c) && minimumSeasons.includes(Number(c)) ? Number(c) : null));
  if (headerYears.some(Boolean)) { years = headerYears; grid = grid.slice(1); }
  else if (grid[0].every((c) => parseMoneyText(c) === undefined || !c.trim())) grid = grid.slice(1); // text-only header
  // Experience column: every row starts with a bracket label and there's more than one column.
  const labelled = grid.length > 0 && grid.every((r) => r.length > 1 && minimumTierFromLabel(r[0]))
    && (years ? years[0] === null : grid.some((r) => /[-+(a-z]/i.test(r[0])) || grid.length === minimumTiers.length);
  const startYearIdx = minimumSeasons.indexOf(Number(input.dataset.minYear));
  const startTierIdx = minimumTiers.indexOf(input.dataset.minTier);
  const table = JSON.parse(JSON.stringify(officeData.minimumSalaries || {}));
  let filled = 0, skipped = 0;
  grid.forEach((row, r) => {
    const tier = labelled ? minimumTierFromLabel(row[0]) : minimumTiers[startTierIdx + r];
    const cells = labelled ? row.slice(1) : row;
    cells.forEach((cell, c) => {
      const col = labelled ? c + 1 : c;
      const year = years ? years[col] : minimumSeasons[startYearIdx + c];
      if (!tier || !year) { if (cell.trim()) skipped += 1; return; }
      const value = parseMoneyText(cell);
      if (value === undefined) { skipped += 1; return; }
      table[year] = { ...(table[year] || {}), [tier]: value };
      filled += 1;
    });
  });
  if (!filled) { adminStatus.textContent = "Nothing to paste: no dollar amounts were found in the copied cells."; return; }
  const extra = skipped ? ` ${skipped} cell${skipped === 1 ? " was" : "s were"} skipped (not a dollar amount, or outside the table).` : "";
  if (saveMinimums({ ...officeData, minimumSalaries: table }, `Pasted ${filled} minimum salar${filled === 1 ? "y" : "ies"}.${extra}`)) renderMinimums(officeData);
});

document.querySelector("#admin-min-copy").addEventListener("click", () => {
  const from = minimumYear();
  const source = officeData.minimumSalaries?.[from] || {};
  if (!minimumTiers.some((tier) => source[tier] != null)) { adminStatus.textContent = `Enter the ${from} minimums first.`; return; }
  const table = JSON.parse(JSON.stringify(officeData.minimumSalaries || {}));
  let filled = 0;
  for (const year of minimumSeasons.filter((y) => y > from)) {
    table[year] = { ...(table[year] || {}) };
    for (const tier of minimumTiers) {
      if (table[year][tier] == null && source[tier] != null) { table[year][tier] = source[tier]; filled += 1; }
    }
  }
  if (!filled) { adminStatus.textContent = "Every later season already has its minimums."; return; }
  if (saveMinimums({ ...officeData, minimumSalaries: table }, `Copied the ${from} minimums into ${filled} blank box${filled === 1 ? "" : "es"} for later seasons.`)) renderMinimums(officeData);
});

renderMinimums(officeData);
window.addEventListener("storage", (event) => {
  if (event.key === officeStorageKey) renderMinimums(officeData);
});

// ---- Veteran Minimum Benefit bonus limits ----
const adminVmbHead = document.querySelector("#admin-vmb-head");
const adminVmbRows = document.querySelector("#admin-vmb-rows");
function renderVmbLimits(data) {
  const head = document.createElement("tr");
  for (const label of ["", `${minimumYear()} BONUS LIMIT`]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = label;
    if (label) th.className = "is-current";
    head.append(th);
  }
  adminVmbHead.replaceChildren(head);
  const row = document.createElement("tr");
  const th = document.createElement("th");
  th.scope = "row";
  th.textContent = "Bonus limit";
  row.append(th);
  for (const year of [minimumYear()]) {  // only the current league year
    const cell = row.insertCell();
    cell.className = `admin-cap-cell${year === minimumYear() ? " is-current" : ""}`;
    const input = document.createElement("input");
    input.type = "text";
    input.inputMode = "decimal";
    input.maxLength = 14;
    const value = vmbBonusLimitFor(data, year);
    input.value = value === null ? "" : formatCurrency(value);
    input.placeholder = "No limit";
    input.dataset.vmbYear = String(year);
    input.disabled = !safeToSave;
    input.setAttribute("aria-label", `${year} Veteran Minimum Benefit bonus limit`);
    cell.append(input);
  }
  adminVmbRows.replaceChildren(row);
}
adminVmbRows.addEventListener("change", (event) => {
  const input = event.target.closest("[data-vmb-year]");
  if (!input || !safeToSave) return;
  const year = Number(input.dataset.vmbYear);
  const value = input.value.trim() ? parseMoneyText(input.value) : null;
  if (value === undefined) {
    input.setCustomValidity("Enter a whole dollar amount, such as $187,500.");
    input.reportValidity();
    input.setCustomValidity("");
    const old = vmbBonusLimitFor(officeData, year);
    input.value = old === null ? "" : formatCurrency(old);
    return;
  }
  const updated = { ...officeData, vmbBonusLimits: { ...(officeData.vmbBonusLimits || {}), [year]: value } };
  if (saveMinimums(updated, `${year} Veteran Minimum Benefit bonus limit ${value === null ? "removed" : `set to ${formatCurrency(value)}`}.`)) input.value = value === null ? "" : formatCurrency(value);
});
adminVmbRows.addEventListener("focusin", (event) => {
  const input = event.target.closest("[data-vmb-year]");
  if (input) input.value = input.value.replace(/[$,\s]/g, "");
});
adminVmbRows.addEventListener("focusout", (event) => {
  const input = event.target.closest("[data-vmb-year]");
  const value = input && parseMoneyText(input.value);
  if (input && value) input.value = formatCurrency(value);
});
renderVmbLimits(officeData);
window.addEventListener("storage", (event) => {
  if (event.key === officeStorageKey) renderVmbLimits(officeData);
});


// ---- Practice squad weekly salaries (by experience tier and season) and the current week ----
const adminPsHead = document.querySelector("#admin-ps-head");
const adminPsRows = document.querySelector("#admin-ps-rows");
const adminPsWeek = document.querySelector("#admin-ps-week");
const adminPhase = document.querySelector("#admin-phase");
function renderPsSalaries(data) {
  const head = document.createElement("tr");
  for (const label of ["EXPERIENCE", `${minimumYear()} WEEKLY SALARY`]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = label;
    if (label !== "EXPERIENCE") th.className = "is-current";
    head.append(th);
  }
  adminPsHead.replaceChildren(head);
  adminPsRows.replaceChildren(...psSalaryTiers.map(([tier, label]) => {
    const row = document.createElement("tr");
    const th = document.createElement("th");
    th.scope = "row";
    th.textContent = label;
    row.append(th);
    for (const year of [minimumYear()]) {  // only the current league year is needed
      const cell = row.insertCell();
      cell.className = `admin-cap-cell${year === minimumYear() ? " is-current" : ""}`;
      const input = document.createElement("input");
      input.type = "text";
      input.inputMode = "decimal";
      input.maxLength = 12;
      const value = data.psWeeklySalaries?.[year]?.[tier];
      input.value = value === null || value === undefined ? "" : formatCurrency(value);
      input.placeholder = "Not set";
      input.dataset.psYear = String(year);
      input.dataset.psTier = tier;
      input.disabled = !safeToSave;
      input.setAttribute("aria-label", `${year} practice squad weekly salary, ${label} of experience`);
      cell.append(input);
    }
    return row;
  }));
  // League phase
  const phase = leaguePhase(data);
  const auto = leaguePhase({ ...data, leaguePhase: undefined });
  adminPhase.replaceChildren(new Option(`Automatic (now ${auto.label})`, ""), ...leaguePhases.map(([id, label]) => new Option(label, id)));
  adminPhase.value = phase.source === "set" ? phase.id : "";
  adminPhase.disabled = !safeToSave;
  document.querySelector("#admin-phase-note").textContent = `The league is in the ${phase.label.toLowerCase()}${phase.source === "auto" ? ` (${phase.why})` : ""}. ` +
    "Contract and cap rules that depend on the time of year use this. Week 1 roster bonuses become guaranteed once it's the regular season, and before the regular season the current week is Week 1.";
  // Current week
  const { week, source } = leagueCurrentWeek(data);
  adminPsWeek.replaceChildren(new Option("Automatic (from box scores)", ""),
    ...Array.from({ length: regularSeasonWeeks }, (_, i) => new Option(`Week ${i + 1}`, String(i + 1))),
    new Option("Regular season over", String(regularSeasonWeeks + 1)));
  adminPsWeek.value = source === "set" ? String(week) : "";
  adminPsWeek.disabled = !safeToSave;
  const left = psWeeksRemaining(data);
  document.querySelector("#admin-ps-week-note").textContent =
    `${week > regularSeasonWeeks ? "The regular season is over" : `It's week ${week}`}${source === "games" ? " (the week after the last logged box score)" : source === "default" ? " (no box scores logged yet)" : source === "phase" ? ` (the regular season hasn't started)` : ""}: ` +
    `a player joining a practice squad now is paid for ${left} week${left === 1 ? "" : "s"}.`;
}
adminPsRows.addEventListener("change", (event) => {
  const input = event.target.closest("[data-ps-tier]");
  if (!input || !safeToSave) return;
  const year = Number(input.dataset.psYear), tier = input.dataset.psTier;
  const value = input.value.trim() ? parseMoneyText(input.value) : null;
  const old = officeData.psWeeklySalaries?.[year]?.[tier];
  if (value === undefined || (value !== null && value > 9999999)) {
    input.setCustomValidity("Enter a whole dollar amount per week, such as $14,000.");
    input.reportValidity();
    input.setCustomValidity("");
    input.value = old === null || old === undefined ? "" : formatCurrency(old);
    return;
  }
  const table = JSON.parse(JSON.stringify(officeData.psWeeklySalaries || {}));
  table[year] = { ...(table[year] || {}), [tier]: value };
  const label = psSalaryTiers.find(([t]) => t === tier)[1];
  if (saveMinimums({ ...officeData, psWeeklySalaries: table }, `${year} practice squad pay for ${label} ${value === null ? "cleared" : `set to ${formatCurrency(value)} a week`}.`)) {
    input.value = value === null ? "" : formatCurrency(value);
  }
});
adminPsRows.addEventListener("focusin", (event) => {
  const input = event.target.closest("[data-ps-tier]");
  if (input) input.value = input.value.replace(/[$,\s]/g, "");
});
adminPsRows.addEventListener("focusout", (event) => {
  const input = event.target.closest("[data-ps-tier]");
  const value = input && parseMoneyText(input.value);
  if (input && value) input.value = formatCurrency(value);
});
adminPhase.addEventListener("change", () => {
  if (!safeToSave) return;
  const updated = { ...officeData };
  if (adminPhase.value) updated.leaguePhase = adminPhase.value; else delete updated.leaguePhase;
  guaranteeDueRosterBonuses(updated); // e.g. moving to the regular season guarantees Week 1 roster bonuses now
  if (saveMinimums(updated, adminPhase.value ? `League phase set to ${leaguePhaseLabel(adminPhase.value)}.` : `League phase is automatic (now ${leaguePhase(updated).label}).`)) renderPsSalaries(officeData);
});
adminPsWeek.addEventListener("change", () => {
  if (!safeToSave) return;
  const updated = { ...officeData };
  if (adminPsWeek.value) updated.currentWeek = Number(adminPsWeek.value); else delete updated.currentWeek;
  if (saveMinimums(updated, adminPsWeek.value ? `Current week set to ${adminPsWeek.selectedOptions[0].textContent}.` : "Current week now follows the logged box scores.")) renderPsSalaries(officeData);
});
renderPsSalaries(officeData);
window.addEventListener("storage", (event) => {
  if (event.key === officeStorageKey) renderPsSalaries(officeData);
});

// ---- Commissioner's Exempt List: every CEL player, with Remove (commissioner only) ----
function renderCelAdmin() {
  const body = document.querySelector("#admin-cel-rows");
  if (!body) return;
  const year = currentLeagueYear();
  let data;
  try { data = readStoredOffice() || emptyOfficeData(); } catch { data = emptyOfficeData(); }
  const list = celPlayers(data, year);
  if (!list.length) {
    const tr = body.insertRow();
    body.replaceChildren(tr);
    const td = tr.insertCell();
    td.colSpan = 5;
    td.className = "empty-state";
    td.textContent = `No players are on the ${year} CEL.`;
    return;
  }
  body.replaceChildren(...list.map(({ teamId, player, entry }) => {
    const tr = document.createElement("tr");
    const team = tr.insertCell();
    const link = Object.assign(document.createElement("a"), { href: `team.html?team=${encodeURIComponent(teamId)}`, textContent: teamName(teamId) });
    team.append(link);
    const name = tr.insertCell();
    name.append(Object.assign(document.createElement("a"), { href: profileUrl(player.id), textContent: player.name }));
    tr.insertCell().textContent = entry.position || "—";
    tr.insertCell().textContent = formatCurrency(capHitFor(entry));
    const act = tr.insertCell();
    const btn = Object.assign(document.createElement("button"), { type: "button", className: "workspace-button dk-danger", textContent: "Remove from CEL" });
    btn.dataset.team = teamId;
    btn.dataset.player = player.id;
    act.append(btn);
    return tr;
  }));
}
document.querySelector("#admin-cel-rows")?.addEventListener("click", async (event) => {
  const btn = event.target.closest("button[data-player]");
  if (!btn) return;
  const status = document.querySelector("#admin-cel-status");
  let data;
  try { data = readStoredOffice() || emptyOfficeData(); } catch { status.textContent = "Saved league data couldn't be read."; return; }
  const year = currentLeagueYear();
  const player = data.teams[btn.dataset.team]?.roster.find((p) => p.id === btn.dataset.player);
  if (!player) return;
  if (!(await confirmAction(`Remove ${player.name} from the ${teamName(btn.dataset.team)} Commissioner's Exempt List for ${year}? He'll count toward their active roster again.`, { confirmLabel: "Remove from CEL", danger: true }))) return;
  const result = removeFromCel(data, btn.dataset.team, player, year);
  if (result.error) { status.textContent = result.error; return; }
  try { writeStoredOffice(data); } catch (error) { status.textContent = `Could not save: ${error.message}.`; return; }
  officeData = data; // keep this page's copy current, so the cap and salary boxes above don't save over it
  status.textContent = `${player.name} is off the CEL and back on the ${teamName(btn.dataset.team)} active roster count.`;
  renderCelAdmin();
});
window.addEventListener("storage", (event) => { if (event.key === officeStorageKey) renderCelAdmin(); });
renderCelAdmin();

// ---- League switches: trades and extensions on/off ----
const adminTradesOpen = document.querySelector("#admin-trades-open");
const adminExtensionsOpen = document.querySelector("#admin-extensions-open");
function renderSwitches(data) {
  const waitingTrades = (data.pendingTrades || []).filter((t) => t.status === "awaiting-teams" || t.status === "awaiting-admin").length;
  const waitingExt = (data.extensionOffers || []).filter((o) => o.status === "pending").length;
  adminTradesOpen.checked = tradesOpen(data);
  adminExtensionsOpen.checked = extensionsOpen(data);
  adminTradesOpen.disabled = adminExtensionsOpen.disabled = !safeToSave;
  document.querySelector("#admin-trades-state").textContent = tradesOpen(data) ? "Open: teams can propose and accept trades" : `Closed${waitingTrades ? ` · ${waitingTrades} still waiting` : ""}`;
  document.querySelector("#admin-extensions-state").textContent = extensionsOpen(data) ? "Open: teams can send extension offers" : `Closed${waitingExt ? ` · ${waitingExt} still waiting` : ""}`;
}
function flipSwitch(key, open, label) {
  if (!safeToSave) return;
  const updated = { ...officeData };
  if (open) delete updated[key]; else updated[key] = true;
  saveMinimums(updated, `${label} ${open ? "opened" : "closed"} for every team.`);
  renderSwitches(officeData);
}
adminTradesOpen.addEventListener("change", () => flipSwitch("tradesClosed", adminTradesOpen.checked, "Trades"));
adminExtensionsOpen.addEventListener("change", () => flipSwitch("extensionsClosed", adminExtensionsOpen.checked, "Extensions"));
renderSwitches(officeData);

// ---- Start the new league year (expiring contracts, tenders, fresh standings and stats) ----
const nyPlanBox = document.querySelector("#ny-plan");
const nyStart = document.querySelector("#ny-start");
const nyInputs = { first: document.querySelector("#ny-first"), second: document.querySelector("#ny-second"), original: document.querySelector("#ny-original") };
function renderNewYear(data) {
  const plan = leagueYearPlan(data);
  document.querySelector("#ny-title").textContent = plan.started ? `The ${plan.next} league year has started` : `Start the ${plan.next} league year`;
  document.querySelector("#ny-tender-title").textContent = `${plan.next} RFA tender amounts`;
  for (const [level, input] of Object.entries(nyInputs)) {
    input.value = formatCurrency(rfaTenderAmount(data, plan.next, level));
    input.disabled = !safeToSave || plan.started;
  }
  nyStart.textContent = `Start the ${plan.next} league year`;
  nyStart.disabled = !safeToSave || plan.started || !plan.inRange || !plan.ready;
  if (!plan.ready) {
    const last = Math.max(...(data.leagueYearsStarted || [plan.year]));
    document.querySelector("#ny-title").textContent = `The ${last} league year has started`;
    nyStart.textContent = `Start the ${plan.next} league year`;
    for (const input of Object.values(nyInputs)) input.disabled = !safeToSave;
  }
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const items = [];
  if (!plan.inRange) items.push(el("p", "ny-warn", `The ${plan.next} salary sheet isn't part of this site yet.`));
  else if (!plan.ready) items.push(el("p", "", `Standings and Season Stats are on ${plan.year}. Starting ${plan.next} opens once the ${plan.year} league year begins on March 1, ${plan.year}; teams can tender for ${plan.next} from then too.`));
  else if (plan.started) items.push(el("p", "", `Done. Standings and Season Stats are on ${plan.next}; ${plan.year} is in the record book and history pages.`));
  else {
    if (currentLeagueYear() < plan.next) items.push(el("p", "ny-warn", `Heads up: the site's calendar still says the ${plan.year} league year until March 1, so salary sheets keep opening on ${plan.year} until then. Free agent signings after you start go on the ${plan.next} sheet either way.`));
    const list = el("ul", "ny-list");
    const li = (text) => list.append(el("li", "", text));
    li(`${plan.expiring.length} contract${plan.expiring.length === 1 ? "" : "s"} end after ${plan.year}. All of them go into the free agent pool: ${plan.tendered.length} as restricted free agents (tendered or tagged; ERFAs and exclusive franchise tags can only sign with their team, RFAs, franchise and transition tags can get offer sheets their team can match) and ${plan.toFreeAgency.length} as unrestricted free agents.`);
    li("Restricted free agency runs on Admin › Free Agent Offers: offer sheets, matches, and a button to sign everyone left to his tender.");
    li(plan.archiveStandings ? `${plan.year} standings saved as team records; Season Stats saved to the record book (Career Stats).` : `Season Stats saved to the record book (Career Stats). The standings aren't for ${plan.year}, so team records aren't copied.`);
    li(`Standings and Season Stats start fresh for ${plan.next}; the playoff seeds, current week and league phase go back to automatic. ${plan.year} box scores stay on file for the game log and record book.`);
    li("Trades and extensions switches stay as they are.");
    items.push(list);
    if (plan.tendered.length) {
      const d = el("details", "ny-details");
      d.append(el("summary", "", `Tendered players (${plan.tendered.length})`), el("p", "", plan.tendered.map((t) => `${t.teamId} ${t.player.name}: ${tenderLabel(t.tender)}, ${formatCurrency(t.tender.amount)}`).join(" · ")));
      items.push(d);
    }
    if (plan.toFreeAgency.length) {
      const d = el("details", "ny-details");
      const byTeam = {};
      for (const e of plan.toFreeAgency) (byTeam[e.teamId] ||= []).push(`${e.player.name}${e.status !== "ufa" ? ` (${e.status.toUpperCase()}, not tendered)` : ""}`);
      d.append(el("summary", "", `Going to free agency (${plan.toFreeAgency.length})`), ...Object.entries(byTeam).sort().map(([id, names]) => el("p", "", `${id}: ${names.join(", ")}`)));
      items.push(d);
    }
  }
  nyPlanBox.replaceChildren(...items);
}
for (const [level, input] of Object.entries(nyInputs)) {
  input.addEventListener("change", () => {
    if (!safeToSave) return;
    const plan = leagueYearPlan(officeData);
    const value = parseMoneyText(input.value);
    if (!Number.isFinite(value) || value < 0) { renderNewYear(officeData); return; }
    const updated = { ...officeData, rfaTenderAmounts: { ...(officeData.rfaTenderAmounts || {}), [plan.next]: { ...defaultRfaTenderAmounts, ...(officeData.rfaTenderAmounts?.[plan.next] || {}), [level]: Math.round(value) } } };
    saveMinimums(updated, `${plan.next} ${rfaTenderLevels[level].toLowerCase()} set to ${formatCurrency(Math.round(value))}. Tenders already put in keep their amount; teams can re-tender to update.`);
    renderNewYear(officeData);
  });
}
nyStart.addEventListener("click", async () => {
  if (!safeToSave) return;
  const plan = leagueYearPlan(officeData);
  const ok = await confirmAction(`Start the ${plan.next} league year? ${plan.tendered.length} tendered player${plan.tendered.length === 1 ? "" : "s"} become restricted free agents and ${plan.toFreeAgency.length} become unrestricted free agents; standings and Season Stats start fresh. This can't be undone from here (an earlier save can be restored).`, { confirmLabel: `Start ${plan.next}`, danger: true });
  if (!ok) return;
  const updated = structuredClone(officeData);
  let tables = null;
  try {
    if (typeof statTableFor === "function") {
      tables = {};
      for (const key of ["passing", "rushing", "receiving", "defense", "kicking"]) {
        const t = statTableFor(updated, key);
        if (t?.rows?.length) tables[key] = { headers: [...t.headers], rows: t.rows.map((r) => r.map((c) => String(c ?? "").slice(0, 80))).slice(0, 5000) };
      }
    }
  } catch { tables = null; }
  const result = startNextLeagueYear(updated, { tables });
  if (result.error) { adminStatus.textContent = result.error; return; }
  if (saveMinimums(updated, `The ${result.next} league year has started: ${result.tendered.length} restricted and ${result.freeAgents.length} unrestricted free agents${result.archived.length ? `; saved ${result.archived.join(", ")}` : ""}.`)) {
    renderNewYear(officeData);
    renderSwitches(officeData);
    renderPsSalaries(officeData);
  }
});
renderNewYear(officeData);

// ---- 5th-year option amounts (league-core.js fifthYearAmounts) ----
const fyoRows = document.querySelector("#fyo-amount-rows");
function renderFyoAmounts(data) {
  if (!fyoRows) return;
  fyoRows.replaceChildren(...fifthYearGroups.map(([group, label]) => {
    const tr = document.createElement("tr");
    tr.insertCell().textContent = label;
    const amounts = fifthYearAmounts(data, group);
    for (const tier of Object.keys(fifthYearTiers)) {
      const input = document.createElement("input");
      input.inputMode = "numeric";
      input.autocomplete = "off";
      input.value = formatCurrency(amounts[tier]);
      input.dataset.group = group;
      input.dataset.tier = tier;
      input.disabled = !safeToSave;
      input.setAttribute("aria-label", `${label} ${fifthYearTiers[tier]} option amount`);
      if (Number.isInteger(data.fifthYearAmounts?.[group]?.[tier])) input.classList.add("is-set");
      tr.insertCell().append(input);
    }
    tr.insertCell().textContent = data.fifthYearAmounts?.[group] ? "Set by you" : fifthYearDefaultSource(group);
    return tr;
  }));
  document.querySelector("#fyo-reset").disabled = !safeToSave || !Object.keys(data.fifthYearAmounts || {}).length;
  const deadline = document.querySelector("#fyo-deadline");
  deadline.value = data.fifthYearDeadline || fifthYearDeadlineDefault;
  deadline.disabled = !safeToSave;
}
fyoRows?.addEventListener("change", (event) => {
  const input = event.target.closest("input[data-group]");
  if (!input || !safeToSave) return;
  const value = parseMoneyText(input.value);
  if (!Number.isFinite(value) || value < 0) { renderFyoAmounts(officeData); return; }
  const { group, tier } = input.dataset;
  const current = officeData.fifthYearAmounts || {};
  const updated = { ...officeData, fifthYearAmounts: { ...current, [group]: { ...fifthYearAmounts(officeData, group), ...(current[group] || {}), [tier]: Math.round(value) } } };
  saveMinimums(updated, `${fifthYearGroups.find(([g]) => g === group)[1]} ${fifthYearTiers[tier]} 5th-year option set to ${formatCurrency(Math.round(value))}. Options already exercised keep their amount.`);
  renderFyoAmounts(officeData);
});
document.querySelector("#fyo-reset")?.addEventListener("click", async () => {
  if (!safeToSave) return;
  if (!await confirmAction("Reset every 5th-year option amount to the defaults (overthecap.com, or league salaries for positions it doesn't list)? Options already exercised keep their amount.", { confirmLabel: "Reset amounts" })) return;
  const updated = { ...officeData };
  delete updated.fifthYearAmounts;
  saveMinimums(updated, "5th-year option amounts reset to the defaults.");
  renderFyoAmounts(officeData);
});
renderFyoAmounts(officeData);

// ---- Franchise / transition tag amounts (league-core.js tagPositionAmounts) ----
const tagRows = document.querySelector("#tag-amount-rows");
function renderTagAmounts(data) {
  if (!tagRows) return;
  const next = closingLeagueYear(data) + 1;
  document.querySelector("#tag-title").textContent = `Franchise & transition tag amounts (${next})`;
  tagRows.replaceChildren(...tagGroups.map(([group, label]) => {
    const tr = document.createElement("tr");
    tr.insertCell().textContent = label;
    const amounts = tagPositionAmounts(data, group, next);
    for (const level of Object.keys(tagLevels)) {
      const input = document.createElement("input");
      input.inputMode = "numeric";
      input.autocomplete = "off";
      input.value = formatCurrency(amounts[level]);
      input.dataset.group = group;
      input.dataset.level = level;
      input.disabled = !safeToSave;
      input.setAttribute("aria-label", `${label} ${tagLevels[level]} amount for ${next}`);
      if (Number.isInteger(data.tagAmounts?.[next]?.[group]?.[level])) input.classList.add("is-set");
      tr.insertCell().append(input);
    }
    tr.insertCell().textContent = data.tagAmounts?.[next]?.[group] ? "Set by you" : "League salaries";
    return tr;
  }));
  document.querySelector("#tag-reset").disabled = !safeToSave || !Object.keys(data.tagAmounts?.[next] || {}).length;
}
tagRows?.addEventListener("change", (event) => {
  const input = event.target.closest("input[data-group]");
  if (!input || !safeToSave) return;
  const value = parseMoneyText(input.value);
  const next = closingLeagueYear(officeData) + 1;
  if (!Number.isFinite(value) || value < 0) { renderTagAmounts(officeData); return; }
  const { group, level } = input.dataset;
  const year = { ...(officeData.tagAmounts?.[next] || {}) };
  year[group] = { ...(year[group] || {}), [level]: Math.round(value) };
  const updated = { ...officeData, tagAmounts: { ...(officeData.tagAmounts || {}), [next]: year } };
  saveMinimums(updated, `${next} ${tagGroups.find(([g]) => g === group)[1].toLowerCase()} ${tagLevels[level].toLowerCase()} set to ${formatCurrency(Math.round(value))}. Tags already put in keep their amount; teams can re-tag to update.`);
  renderTagAmounts(officeData);
});
document.querySelector("#tag-reset")?.addEventListener("click", async () => {
  if (!safeToSave) return;
  const next = closingLeagueYear(officeData) + 1;
  if (!await confirmAction(`Reset the ${next} tag amounts to the league-salary defaults? Tags already put in keep their amount.`, { confirmLabel: "Reset amounts" })) return;
  const tagAmounts = { ...(officeData.tagAmounts || {}) };
  delete tagAmounts[next];
  const updated = { ...officeData, tagAmounts };
  if (!Object.keys(tagAmounts).length) delete updated.tagAmounts;
  saveMinimums(updated, `${next} tag amounts reset to the league-salary defaults.`);
  renderTagAmounts(officeData);
});
renderTagAmounts(officeData);

document.querySelector("#fyo-deadline")?.addEventListener("change", (event) => {
  if (!safeToSave) return;
  const raw = event.target.value.trim().replace(/\//g, "-");
  const m = raw.match(/^(\d{1,2})-(\d{1,2})$/);
  const value = m ? `${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : "";
  if (!value || !validFifthYearDeadline(value)) { adminStatus.textContent = "Enter the deadline as MM-DD, for example 05-01."; renderFyoAmounts(officeData); return; }
  const updated = { ...officeData, fifthYearDeadline: value };
  if (value === fifthYearDeadlineDefault) delete updated.fifthYearDeadline;
  saveMinimums(updated, `5th-year option deadline set to ${value} (month-day).`);
  renderFyoAmounts(officeData);
});

// ---- Tabs: one group of cards at a time (?tab=league|offseason|salaries|cel|data, or a #panel link opens its tab) ----
(function adminTabs() {
  const bar = document.querySelector(".admin-tabs");
  if (!bar) return;
  const panels = [...document.querySelectorAll("[data-admin-tab]")];
  const names = [...bar.querySelectorAll("[data-tab]")].map((b) => b.dataset.tab);
  const show = (tab, push) => {
    if (!names.includes(tab)) tab = names[0];
    for (const b of bar.querySelectorAll("[data-tab]")) { const on = b.dataset.tab === tab; b.classList.toggle("is-active", on); b.setAttribute("aria-selected", String(on)); }
    for (const p of panels) p.hidden = p.dataset.adminTab !== tab;
    if (push) { const url = new URL(location.href); url.searchParams.set("tab", tab); url.hash = ""; history.replaceState(null, "", url); }
  };
  bar.addEventListener("click", (e) => { const b = e.target.closest("[data-tab]"); if (b) show(b.dataset.tab, true); });
  const fromHash = () => { let target = null; try { target = location.hash.length > 1 ? document.querySelector(location.hash) : null; } catch { target = null; } return target?.closest("[data-admin-tab]")?.dataset.adminTab || null; };
  show(fromHash() || new URLSearchParams(location.search).get("tab") || "league", false);
  if (fromHash()) document.querySelector(location.hash).scrollIntoView();
  window.addEventListener("hashchange", () => { const t = fromHash(); if (t) show(t, false); });
})();

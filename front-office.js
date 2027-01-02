const deadCapRows = document.querySelector("#dead-cap-rows");
const deadCapPasteInput = document.querySelector("#dead-cap-paste-input");
const salaryRows = document.querySelector("#salary-rows");
const picksRows = document.querySelector("#pick-rows");
const salaryPasteInput = document.querySelector("#salary-paste-input");
const salaryImportPanel = document.querySelector("#salary-import-panel");
const storageNotice = document.querySelector("#storage-notice");
const workspaceStatus = document.querySelector("#workspace-status");
const salaryEmpty = document.querySelector("#salary-empty");
const requestedTeamId = new URLSearchParams(window.location.search).get("team")?.toUpperCase();
let activeTeamId = nflTeams.some(({ id }) => id === requestedTeamId) ? requestedTeamId : nflTeams[0].id;
let activeSeason = firstSeason;
let activeTab = location.hash === "#depth-chart" ? "depth-chart" : location.hash === "#player-hub" ? "player-hub" : location.hash === "#free-agents" ? "free-agents" : location.hash === "#restructure" ? "restructure" : location.hash === "#extend" ? "extend" : location.hash === "#ratings" ? "ratings" : location.hash === "#trade-block" ? "trade-block" : location.hash === "#trade" ? "trade" : location.hash === "#fifth-year" ? "fifth-year" : "salary"; // #depth-chart opens that tab (links from Stream Updates)
let officeData = emptyOfficeData(activeTeamId);
let storageIsAvailable = true;
let tradePartnerIds = ["", ""];
let tradeLines = {};
let tradeLineCounter = 0;
const playerCogSvg = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';



// { toPracticeSquad: true }: "Waive / Release To Practice Squad". He's released under the same dead-cap rules
// (pre/post June 1); a vested veteran then signs straight to the practice squad, anyone else goes on waivers first.
// rosterMovePlan works out the numbers; applyRosterMove makes the change (no confirm, render or save), so the
// multi-player release (Waive / Release Several) can run several moves under one confirm and one save.
function rosterMovePlan(player, transaction) {
  const year = currentLeagueYear();
  const locked = transaction === "release" ? psProtectionBlock(officeData, player, year) : "";
  if (locked) return { error: locked };
  const penalties = calculatedPenaltiesFor(player, year);
  if (!penalties) return { error: `Could not calculate ${transaction} dead cap for ${player.name} in ${year}.` };
  const currentAmount = penalties[transaction === "trade" ? "tradePenalty" : "releasePenalty"];
  const futureAmount = penalties[transaction === "trade" ? "futureTradeDeadCap" : "futureReleaseDeadCap"];
  const nextYear = year + 1;
  const futureIsTrackable = futureAmount > 0 && deadCapSeasons.includes(nextYear);
  const team = selectedTeamData();
  if (team.deadCap[year].length >= 5000 || (futureIsTrackable && team.deadCap[nextYear].length >= 5000))
    return { error: "The dead-cap table has reached its 5,000-entry limit." };
  const claimBack = transaction === "release" && !skipsWaivers(player, year) ? (penalties.claimRelief || 0) + (futureIsTrackable ? penalties.futureClaimRelief || 0 : 0) : 0;
  const capHit = capHitFor(seasonEntry(player, year));
  return { year, penalties, currentAmount, futureAmount, nextYear, futureIsTrackable, claimBack, capHit,
    verb: transaction === "trade" ? "Trade" : releaseVerb(player) };
}

function applyRosterMove(player, transaction, plan, { toPracticeSquad = false, batch = "" } = {}) {
  const { year, penalties, currentAmount, futureAmount, nextYear, futureIsTrackable } = plan;
  const team = selectedTeamData();
  const date = new Date().toISOString();
  const makeRecord = (amount) => ({
    id: globalThis.crypto?.randomUUID?.() || `dead-cap-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    playerName: player.name,
    position: seasonEntry(player, year).position,
    transaction,
    transactionYear: year,
    amount,
    date
  });
  const currentRecord = makeRecord(currentAmount);
  team.deadCap[year].push(currentRecord);
  const futureRecord = futureIsTrackable ? makeRecord(futureAmount) : null;
  if (futureRecord) team.deadCap[nextYear].push(futureRecord);
  accelerateVoidDeadCap(team, player, year);
  // A released player goes on the Waiver Wire (or straight to free agency if he's a vested veteran).
  const waiverOutcome = transaction === "release" ? releaseToWaiversOrFreeAgency(officeData, player, activeTeamId, year, { practiceSquad: toPracticeSquad }) : null;
  // If he's claimed, the guaranteed salary he hasn't been paid yet comes back off these dead-cap entries.
  if (waiverOutcome?.waived) {
    const relief = [];
    if (penalties.claimRelief > 0) relief.push({ year, recordId: currentRecord.id, amount: Math.min(currentAmount, penalties.claimRelief) });
    if (futureRecord && penalties.futureClaimRelief > 0) relief.push({ year: nextYear, recordId: futureRecord.id, amount: Math.min(futureAmount, penalties.futureClaimRelief) });
    if (relief.length) waiverOutcome.entry.claimRelief = relief;
    if (batch) waiverOutcome.entry.batch = batch;
  }
  const position = seasonEntry(player, year).position;
  player.activeSeasons = player.activeSeasons.filter((season) => season < year);
  if (!player.activeSeasons.length) {
    team.roster = team.roster.filter(({ id }) => id !== player.id);
  }
  if (toPracticeSquad && waiverOutcome && !waiverOutcome.waived) {
    delete player.seasons[year].psElevated;
    signToPracticeSquad(officeData, activeTeamId, player, { playerName: player.name, position, experience: player.experience }, year);
  }
  if (transaction === "release") {
    logTransaction(officeData, {
      type: "release",
      teams: [activeTeamId],
      player: player.name,
      batch,
      details: `${player.name}${seasonEntry(player, year).position ? ` (${seasonEntry(player, year).position})` : ""} released. Dead cap: ${formatCurrency(currentAmount)} in ${year}` +
        (futureIsTrackable ? ` and ${formatCurrency(futureAmount)} in ${nextYear}.` : ".") +
        (waiverOutcome?.waived ? ` Placed on waivers${toPracticeSquad ? " (to the practice squad if he clears)" : ""}.` : waiverOutcome ? `${waiverOutcome.reason === "As a practice squad player" ? " Practice squad release, no waivers" : " Vested veteran"}: ${toPracticeSquad ? "signed to the practice squad" : "now a free agent"}.` : ""),
      auto: true
    });
  }
  return waiverOutcome;
}

// ---- Waive: Returned To School (admins) ----
// For a player who went back to college (usually caught late, like a UDFA on a CEL spot). The only dead cap is his
// signing bonus: whatever of it hasn't already counted in earlier seasons (this season's proration plus every later
// season's, void years included), all on this season's dead cap whenever it happens (no June 1 split). No base salary
// or guarantees. Then he's removed from the league completely (salary sheet, Player Contracts, trade block, pending
// offers) so he can be drafted as a new player when he declares; his career stats stay in the record book by name.
function returnedToSchoolDeadCap(player, year) {
  return seasons.filter((y) => y >= year && isPlayerOnSeason(player, y)).reduce((t, y) => t + (seasonEntry(player, y).proratedBonus || 0), 0);
}
async function waiveReturnedToSchool(player) {
  const year = currentLeagueYear();
  if (!siteIsCommissioner()) { workspaceStatus.textContent = "Only the commissioner or a co-commissioner can do this."; return; }
  if (activeSeason !== year || !isPlayerOnSeason(player, year)) { workspaceStatus.textContent = `Open the ${year} salary sheet to do this.`; return; }
  const team = selectedTeamData();
  const amount = returnedToSchoolDeadCap(player, year);
  const position = seasonEntry(player, year).position || "";
  const voids = seasons.filter((y) => y > year).reduce((t, y) => t + team.deadCap[y].filter((r) => r.transaction === "void" && r.voidFor === player.id).reduce((s, r) => s + r.amount, 0), 0);
  const ok = await confirmAction(`${player.name} returned to school? He'll be waived and removed from the league entirely: off the ${teamName(activeTeamId)} salary sheet, Player Contracts and the trade block, with no waivers, so he can be drafted as a new player when he declares. ` +
    `Dead cap: ${formatCurrency(amount + voids)} on the ${year} dead-cap table (his signing bonus not yet counted in earlier seasons; no base salary or guarantees), no matter the date. His career stats stay in the record book. This can't be undone.`,
    { confirmLabel: `Waive ${player.name} (school)`, danger: true });
  if (!ok) { workspaceStatus.textContent = "Canceled. No changes were made."; return; }
  if (amount > 0) team.deadCap[year].push({ id: newRecordId("dead-cap"), playerName: player.name.slice(0, 70), position: String(position).slice(0, 8), transaction: "release",
    transactionYear: year, amount, date: new Date().toISOString() });
  // Void-year proration already on later dead-cap tables moves to this season too.
  for (const y of seasons) {
    if (y <= year) continue;
    const keep = [];
    for (const r of team.deadCap[y]) {
      if (r.transaction === "void" && r.voidFor === player.id) team.deadCap[year].push({ ...r, transactionYear: year }); else keep.push(r);
    }
    team.deadCap[y] = keep;
  }
  team.roster = team.roster.filter(({ id }) => id !== player.id);
  officeData.contractPlayers = (officeData.contractPlayers || []).filter((p) => p.id !== player.id);
  if (Array.isArray(officeData.tradeBlock)) officeData.tradeBlock = officeData.tradeBlock.filter((e) => e.playerId !== player.id);
  for (const key of ["extensionOffers", "restructureRequests", "positionRequests"]) {
    if (Array.isArray(officeData[key])) officeData[key] = officeData[key].filter((r) => r.playerId !== player.id || r.status !== "pending");
  }
  logTransaction(officeData, { type: "release", teams: [activeTeamId], player: player.name,
    details: `${player.name}${position ? ` (${position})` : ""} waived: returned to school. Dead cap: ${formatCurrency(amount + voids)} in ${year} (signing bonus only). Removed from the league; draft eligible when he declares.`, auto: true });
  renderFrontOffice();
  saveOfficeData(`${player.name} waived (returned to school): ${formatCurrency(amount + voids)} dead cap in ${year}, and he's been removed from the league.`);
}

async function recordRosterTransaction(player, transaction, { toPracticeSquad = false } = {}) {
  const year = currentLeagueYear();
  if (activeSeason !== year || !seasons.includes(year)) {
    workspaceStatus.textContent = `Trade or release actions are available only on the current league year's (${year}) salary sheet.`;
    return;
  }
  const plan = rosterMovePlan(player, transaction);
  if (plan.error) { workspaceStatus.textContent = `${plan.error} No changes were made.`; return; }
  const { currentAmount, futureAmount, nextYear, futureIsTrackable, claimBack, verb } = plan;
  const summary = `${player.name} will be recorded as ${transaction === "trade" ? "traded" : "released"} with ${formatCurrency(currentAmount)} on the ${year} dead-cap table` +
    (futureIsTrackable ? ` and ${formatCurrency(futureAmount)} on the ${nextYear} dead-cap table` :
      futureAmount > 0 ? `; future dead cap is not tracked because the ledger covers only ${deadCapSeasons.join(" and ")}` : "") +
    `. Their ${year} and later salary sheets will be removed.` +
    (claimBack ? ` If another team claims him off waivers, ${formatCurrency(claimBack)} of that (guaranteed salary not yet paid) comes back off your dead cap. His prorated bonus and the base salary already paid for the weeks played would stay; the claiming team only takes on what's left of his base salary.` : "");
  const question = transaction === "release" ? `Are you sure you want to ${verb.toLowerCase()} ${player.name}${toPracticeSquad ? " to the practice squad" : ""}? ` : "";
  let psNote = "";
  if (toPracticeSquad) {
    const weekly = psWeeklySalaryFor(officeData, year, player.experience ?? null);
    const weeks = psWeeksRemaining(officeData);
    const pay = weekly === null ? `Practice squad pay for his experience isn't set yet (Admin › League Cap Directory), so it starts at $0.`
      : `Practice squad pay: ${formatCurrency(weekly)} a week × ${weeks} week${weeks === 1 ? "" : "s"} left = ${formatCurrency(weekly * weeks)}.`;
    psNote = verb === "Waive"
      ? ` He goes on the Waiver Wire for ${waiverPeriodHours} hours. If no team claims him, he joins your practice squad. ${pay}`
      : ` ${waiverSkipReason(player, year)} he skips waivers and signs to your practice squad right away. ${pay}`;
  }
  const confirmed = await confirmAction(question + summary.replace(" released ", verb === "Waive" ? " waived " : " released ") + psNote,
    { confirmLabel: `${verb} ${player.name}${toPracticeSquad ? " to PS" : ""}`, danger: true });
  if (!confirmed) {
    workspaceStatus.textContent = `${verb === "Waive" ? "Waiver" : verb === "Trade" ? "Trade" : "Release"} canceled. No changes were made.`;
    return;
  }
  const waiverOutcome = applyRosterMove(player, transaction, plan, { toPracticeSquad });
  renderFrontOffice();
  saveOfficeData(`${player.name} ${transaction === "trade" ? "traded" : waiverOutcome?.waived ? "waived" : "released"}; dead cap recorded for ${year}${futureIsTrackable ? ` and ${nextYear}` : ""}.` +
    (waiverOutcome ? (waiverOutcome.waived ? ` He's on the Waiver Wire for ${waiverPeriodHours} hours${toPracticeSquad ? " and joins the practice squad if nobody claims him" : ""}.`
      : ` ${waiverOutcome.reason || "As a vested veteran"} he skips waivers and is ${toPracticeSquad ? "on the practice squad now" : "now a free agent"}.`) : ""));
}

// ---- Waive / Release Several: pick players from a list, one confirm, one save. Each is logged as its own
// transaction with a shared batch id, so Discord and the Insider Wire report them together. ----
async function releaseSeveral() {
  const year = currentLeagueYear();
  if (activeSeason !== year || !seasons.includes(year)) {
    workspaceStatus.textContent = `Releases are available only on the current league year's (${year}) salary sheet.`;
    return;
  }
  const players = selectedTeamData().roster.filter((p) => isPlayerOnSeason(p, year))
    .map((p) => ({ player: p, entry: seasonEntry(p, year), plan: rosterMovePlan(p, "release") }))
    .sort((a, b) => Number(isPracticeSquad(a.entry)) - Number(isPracticeSquad(b.entry)) || capHitFor(b.entry) - capHitFor(a.entry) || a.player.name.localeCompare(b.player.name));
  const chosen = await new Promise((resolve) => {
    const previousFocus = document.activeElement;
    const overlay = document.createElement("div");
    overlay.className = "confirm-overlay";
    const box = document.createElement("div");
    box.className = "confirm-box multi-release-box";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-labelledby", "multi-release-title");
    const h = document.createElement("h3");
    h.id = "multi-release-title";
    h.textContent = `Waive / release players (${year})`;
    const help = document.createElement("p");
    help.className = "multi-release-help";
    help.textContent = "Tick everyone you're letting go. Each one is recorded on its own, with the same dead-cap rules as a single release; Discord and the Insider Wire report them together.";
    const filter = document.createElement("input");
    filter.type = "search";
    filter.placeholder = "Filter by name or position";
    filter.className = "multi-release-filter";
    filter.setAttribute("aria-label", "Filter players");
    const table = document.createElement("table");
    table.className = "multi-release-table";
    table.innerHTML = "<thead><tr><th></th><th>Player</th><th>Pos</th><th>Move</th><th>Cap hit</th><th>Dead cap</th><th>Savings</th></tr></thead>";
    const body = table.createTBody();
    let section = null;
    for (const row of players) {
      const ps = isPracticeSquad(row.entry);
      const label = ps ? "Practice squad" : "Active roster";
      if (section !== label) {
        section = label;
        const head = body.insertRow();
        head.className = "multi-release-section";
        const cell = head.insertCell();
        cell.colSpan = 7;
        cell.textContent = label;
      }
      const tr = body.insertRow();
      tr.dataset.name = `${row.player.name} ${row.entry.position || ""}`.toLowerCase();
      const box1 = document.createElement("input");
      box1.type = "checkbox";
      box1.value = row.player.id;
      box1.disabled = Boolean(row.plan.error);
      box1.setAttribute("aria-label", `${row.plan.verb || "Release"} ${row.player.name}`);
      const c0 = tr.insertCell(); c0.append(box1);
      const name = tr.insertCell();
      const lab = document.createElement("label");
      lab.textContent = row.player.name;
      lab.addEventListener("click", () => { if (!box1.disabled) { box1.checked = !box1.checked; box1.dispatchEvent(new Event("change", { bubbles: true })); } });
      name.append(lab);
      tr.insertCell().textContent = row.entry.position || "";
      tr.insertCell().textContent = row.plan.error ? "—" : ps ? "Release (no waivers)" : row.plan.verb === "Waive" ? "Waive" : "Release (vested)";
      tr.insertCell().textContent = formatCurrency(capHitFor(row.entry));
      const dead = row.plan.error ? null : row.plan.currentAmount;
      tr.insertCell().textContent = dead === null ? row.plan.error : `${formatCurrency(dead)}${row.plan.futureIsTrackable ? ` + ${formatCurrency(row.plan.futureAmount)} in ${row.plan.nextYear}` : ""}`;
      tr.insertCell().textContent = dead === null ? "" : formatCurrency(capHitFor(row.entry) - dead);
    }
    const wrap = document.createElement("div");
    wrap.className = "multi-release-scroll";
    wrap.append(table);
    const total = document.createElement("p");
    total.className = "multi-release-total";
    total.setAttribute("aria-live", "polite");
    const actions = document.createElement("div");
    actions.className = "confirm-actions";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "workspace-button";
    cancel.textContent = "Cancel";
    const ok = document.createElement("button");
    ok.type = "button";
    ok.className = "workspace-button confirm-ok is-danger";
    actions.append(cancel, ok);
    const picked = () => [...body.querySelectorAll("input:checked")].map((b) => players.find((r) => r.player.id === b.value));
    const sync = () => {
      const list = picked();
      const dead = list.reduce((sum, r) => sum + r.plan.currentAmount, 0);
      const saved = list.reduce((sum, r) => sum + capHitFor(r.entry) - r.plan.currentAmount, 0);
      total.textContent = list.length ? `${list.length} selected · ${formatCurrency(dead)} dead cap in ${year} · ${formatCurrency(saved)} in cap savings` : "Nobody selected yet.";
      ok.disabled = !list.length;
      ok.textContent = list.length ? `Waive / release ${list.length} player${list.length === 1 ? "" : "s"}` : "Waive / release";
    };
    body.addEventListener("change", sync);
    filter.addEventListener("input", () => {
      const q = filter.value.trim().toLowerCase();
      for (const tr of body.rows) if (tr.dataset.name !== undefined) tr.hidden = Boolean(q) && !tr.dataset.name.includes(q);
    });
    box.append(h, help, filter, wrap, total, actions);
    overlay.append(box);
    const finish = (answer) => {
      document.removeEventListener("keydown", onKey, true);
      overlay.remove();
      previousFocus?.focus?.();
      resolve(answer);
    };
    const onKey = (event) => { if (event.key === "Escape") { event.preventDefault(); finish(null); } };
    cancel.addEventListener("click", () => finish(null));
    ok.addEventListener("click", () => finish(picked()));
    overlay.addEventListener("click", (event) => { if (event.target === overlay) finish(null); });
    document.addEventListener("keydown", onKey, true);
    document.body.append(overlay);
    sync();
    filter.focus();
  });
  if (!chosen?.length) { workspaceStatus.textContent = "No players were released."; return; }
  const names = chosen.map((r) => r.player.name);
  const sure = await confirmAction(`Waive / release ${chosen.length} player${chosen.length === 1 ? "" : "s"}: ${names.join(", ")}? ` +
    `This records ${formatCurrency(chosen.reduce((sum, r) => sum + r.plan.currentAmount, 0))} of ${year} dead cap. Players without 4 accrued seasons go on the Waiver Wire for ${waiverPeriodHours} hours; vested veterans and practice squad players become free agents.`,
    { confirmLabel: `Release ${chosen.length}`, danger: true });
  if (!sure) { workspaceStatus.textContent = "Release canceled. No changes were made."; return; }
  const batch = newRecordId("batch");
  let waived = 0;
  for (const row of chosen) {
    const plan = rosterMovePlan(row.player, "release"); // fresh numbers (the dead-cap table grows as we go)
    if (plan.error) continue;
    if (applyRosterMove(row.player, "release", plan, { batch })?.waived) waived += 1;
  }
  renderFrontOffice();
  saveOfficeData(`${chosen.length} player${chosen.length === 1 ? "" : "s"} let go: ${names.join(", ")}.${waived ? ` ${waived} on the Waiver Wire for ${waiverPeriodHours} hours.` : ""}`);
}

function selectedTeam() {
  return nflTeams.find(({ id }) => id === activeTeamId);
}

function selectedTeamData() {
  return officeData.teams[activeTeamId];
}

function updateSavingsAppearance(cell, value) {
  cell.classList.toggle("is-positive-savings", value > 0);
  cell.classList.toggle("is-negative-savings", value < 0);
}

// ---- What If mode: try roster moves without saving. Everything on the team page works as usual, but nothing is
// written; leaving What If reloads the page from what's saved, so every change made in it is thrown away.
let whatIfActive = false;
function setWhatIf(on) {
  if (!on) { whatIfActive = false; location.reload(); return; }
  whatIfActive = true;
  document.body.classList.add("what-if");
  const bar = document.querySelector("#what-if-bar");
  if (bar) {
    bar.querySelector("#what-if-toggle").textContent = "Exit What If (discard changes)";
    bar.querySelector("#what-if-note").textContent = "WHAT IF MODE: release, trade, sign, restructure or extend players to see your cap in future years. Nothing is saved, and it's all thrown away when you exit.";
  }
  workspaceStatus.textContent = "What If mode is on. Nothing you change now is saved.";
}
document.querySelector("#what-if-toggle")?.addEventListener("click", async () => {
  if (!whatIfActive) { setWhatIf(true); return; }
  if (await confirmAction("Leave What If mode? Every change you made in it is thrown away (nothing was saved).", { confirmLabel: "Exit What If" })) setWhatIf(false);
});
window.addEventListener("beforeunload", (event) => { if (whatIfActive) { event.preventDefault(); event.returnValue = ""; } });
function saveOfficeData(statusMessage) {
  if (whatIfActive) { // What If: show it, don't save it
    if (statusMessage) workspaceStatus.textContent = `What If (not saved): ${statusMessage}`;
    return;
  }
  if (storageIsAvailable) {
    try {
      officeData.selectedTeam = activeTeamId;
      if (writeStoredOffice(officeData) === false) {
        // Not this person's team (nfl.nbn.today): put the page back to what's saved.
        try { officeData = loadStoredOfficeData(JSON.parse(localStorage.getItem(officeStorageKey))); } catch { /* keep what's shown */ }
        renderFrontOffice();
        workspaceStatus.textContent = "You can only make changes on your own team's page. Nothing was saved.";
        return;
      }
    } catch (error) {
      storageIsAvailable = false;
      storageNotice.textContent = `Could not save this data in browser storage: ${error.message}. Changes are only in memory until you export a backup.`;
    }
  }
  if (statusMessage) workspaceStatus.textContent = statusMessage;
  try { window.renderRosterFloor?.(); } catch { /* warning only */ }
}

function textInput(value, label, field, type = "text", options = {}) {
  const input = document.createElement("input");
  input.type = type;
  input.value = value;
  input.dataset.field = field;
  input.setAttribute("aria-label", label);
  if (type === "number") {
    input.min = String(options.min ?? 0);
    input.max = String(options.max ?? 999999999);
    input.step = "1";
    input.inputMode = "numeric";
  } else {
    input.maxLength = options.maxLength ?? 70;
  }
  return input;
}

function currencyInput(value, label, field, allowNegative = false, signedDisplay = false) {
  const input = textInput(signedDisplay ? formatSignedCurrency(value) : formatCurrency(value), label, field, "text", { maxLength: 15 });
  input.inputMode = "decimal";
  input.dataset.currency = "true";
  input.dataset.allowNegative = String(allowNegative);
  input.dataset.signedDisplay = String(signedDisplay);
  return input;
}

function parseCurrencyInput(input) {
  const rawValue = input.value.trim().replace(/[$,\s]/g, "");
  if (!/^-?\d+$/.test(rawValue)) return null;
  const value = Number(rawValue);
  const minimum = input.dataset.allowNegative === "true" ? -999999999 : 0;
  return isIntegerInRange(value, minimum) ? value : null;
}

function deleteButton(label) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "row-delete";
  button.textContent = "×";
  button.setAttribute("aria-label", label);
  return button;
}

function transactionButton(player, transaction) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "row-transaction";
  button.dataset.transaction = transaction;
  const verb = transaction === "trade" ? "Trade" : releaseVerb(player);
  button.textContent = verb;
  button.setAttribute("aria-label", `${verb} ${player.name}`);
  if (transaction === "release") button.title = verb === "Waive" ? "Fewer than 4 accrued seasons: he goes on the Waiver Wire for 24 hours." : "Vested veteran (4+ accrued seasons): he skips waivers and becomes a free agent.";
  return button;
}

// Team actions live under one "Team Actions" dropdown, next to Draft Picks in the tab row.
const teamActionItems = [
  { id: "trade", label: "Trade Center" },
  { id: "trade-block", label: "Trade Block" },
  { id: "restructure", label: "Restructure" },
  { id: "extend", label: "Extensions" },
  { id: "expiring", label: "Expiring Contracts" },
  { id: "fifth-year", label: "5th-Year Options" },
  { id: "free-agents", label: "Free Agents" },
  { id: "franchise", label: "Franchise History" }
];
// Team actions anyone can open (the rest need edit rights on this team).
const teamViewActions = new Set(["franchise"]);
const teamActionIds = teamActionItems.map((item) => item.id);
const tabPanelFor = (id) => ({ "player-hub": "player-hub-panel", "depth-chart": "depth-chart-panel", "multi-year": "multi-year-panel", "free-agents": "team-fa-panel", restructure: "restructure-panel", extend: "extend-panel", expiring: "expiring-panel", "fifth-year": "fifth-year-panel", ratings: "ratings-panel", franchise: "franchise-panel", "trade-block": "team-block-panel", "draft-picks": "draft-picks-panel", trade: "trade-panel" })[id] || "salary-year-content";

function countBadge(count, label) {
  if (!count) return null;
  const badge = document.createElement("span");
  badge.className = "nav-badge tab-badge";
  badge.textContent = count > 99 ? "99+" : String(count);
  badge.setAttribute("aria-label", label);
  badge.title = label;
  return badge;
}
const extensionsBadge = () => { const n = returnedExtensions(officeData, activeTeamId).length; return countBadge(n, `${n} ${n === 1 ? "extension was" : "extensions were"} sent back by the commissioner with comments`); };
// The Team Actions tab adds up trades waiting on us and extensions sent back.
function actionsBadge() {
  const trades = tradesAwaitingTeam(officeData, activeTeamId).length;
  const ext = returnedExtensions(officeData, activeTeamId).length;
  return countBadge(trades + ext, [trades ? `${trades} pending ${trades === 1 ? "trade needs" : "trades need"} your response` : "", ext ? `${ext} ${ext === 1 ? "extension" : "extensions"} sent back with comments` : ""].filter(Boolean).join(", "));
}
function tradeBadge() {
  const waiting = tradesAwaitingTeam(officeData, activeTeamId).length;
  if (!waiting) return null;
  const badge = document.createElement("span");
  badge.className = "nav-badge tab-badge";
  badge.textContent = waiting > 99 ? "99+" : String(waiting);
  badge.setAttribute("aria-label", `${waiting} pending ${waiting === 1 ? "trade needs" : "trades need"} your response`);
  badge.title = badge.getAttribute("aria-label");
  return badge;
}

function openTeamTab(id) {
  if (!siteMayEditPage() && teamActionIds.includes(id) && !teamViewActions.has(id)) id = "salary";
  if (id === "depth-chart" && !siteMaySeeDepthChart(activeTeamId)) id = "salary";
  activeTab = ["draft-picks", "player-hub", "ratings", "depth-chart", "multi-year", ...teamActionIds].includes(id) ? id : "salary";
  if (activeTab === "salary" && id !== "salary") activeSeason = Number(id);
  renderFrontOffice();
}

function closeActionsMenu(focusButton = false) {
  const menu = document.querySelector("#team-actions-menu");
  const button = document.querySelector("#season-tab-actions");
  if (!menu || menu.hidden) return;
  menu.hidden = true;
  button?.setAttribute("aria-expanded", "false");
  if (focusButton) button?.focus();
}

function openActionsMenu(focusIndex = null) {
  const menu = document.querySelector("#team-actions-menu");
  const button = document.querySelector("#season-tab-actions");
  if (!menu || !button) return;
  menu.hidden = false;
  button.setAttribute("aria-expanded", "true");
  button.scrollIntoView({ block: "nearest", inline: "nearest" });
  placeActionsMenu(); // fixed position, so the tab row's horizontal scroll doesn't clip it
  const items = [...menu.querySelectorAll("[role=menuitem]")];
  const current = items.findIndex((item) => item.dataset.tab === activeTab);
  if (focusIndex !== null) items[focusIndex === -1 ? items.length - 1 : focusIndex]?.focus();
  else (items[current] || items[0])?.focus();
}

function renderSeasonTabs() {
  if (activeTab === "depth-chart" && !siteMaySeeDepthChart(activeTeamId)) activeTab = "salary";
  const tabs = document.querySelector("#season-tabs");
  tabs.replaceChildren();
  document.querySelector("#team-actions-menu")?.remove();
  // One Salaries tab with a season picker beside it, instead of a tab for every season.
  const tabItems = [{ id: "salary", label: "SALARIES" }, { id: "multi-year", label: "MULTI-YEAR" }, { id: "depth-chart", label: "DEPTH CHART" }, {
    id: "draft-picks",
    label: "DRAFT PICKS"
  }, { id: "player-hub", label: "PLAYER HUB" }, { id: "ratings", label: "PLAYER RATINGS" }, { id: "actions", label: "TEAM ACTIONS" }].filter(({ id }) => id !== "depth-chart" || siteMaySeeDepthChart(activeTeamId));
  const isActive = (id) => id === "actions" ? teamActionIds.includes(activeTab) : activeTab === id;
  for (const { id, label } of tabItems) {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.id = `season-tab-${id}`;
    tab.className = "season-tab";
    tab.setAttribute("role", "tab");
    const active = isActive(id);
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
    if (id === "actions") {
      tab.classList.add("season-tab-actions");
      tab.setAttribute("aria-haspopup", "menu");
      tab.setAttribute("aria-expanded", "false");
      tab.setAttribute("aria-controls", "team-actions-menu");
      const text = document.createElement("span");
      text.className = "season-tab-actions-label";
      const chevron = document.createElement("span");
      chevron.className = "season-tab-chevron";
      chevron.setAttribute("aria-hidden", "true");
      chevron.textContent = "▾";
      tab.append(text, chevron);
      const badge = actionsBadge();
      if (badge) tab.append(badge);
      tab.addEventListener("click", (event) => {
        event.stopPropagation();
        const menu = document.querySelector("#team-actions-menu");
        if (menu && !menu.hidden) closeActionsMenu();
        else openActionsMenu();
      });
    } else {
      tab.setAttribute("aria-controls", tabPanelFor(id));
      tab.textContent = label;
      // Red badge on the Salaries tab when another team is trying to sign one of our practice squad players.
      if (id === "salary") {
        const waiting = pendingPsOffers(officeData).filter((o) => o.fromTeam === activeTeamId).length;
        if (waiting) {
          tab.classList.add("season-tab-with-badge"); // sits beside the year like the Team Actions trade badge
          const badge = document.createElement("span");
          badge.className = "nav-badge tab-badge ps-tab-badge";
          badge.textContent = String(waiting);
          badge.setAttribute("aria-label", `${waiting} practice squad ${waiting === 1 ? "offer needs" : "offers need"} a match decision`);
          badge.title = badge.getAttribute("aria-label");
          tab.append(badge);
        }
      }
      tab.addEventListener("click", () => openTeamTab(id));
    }
    tab.addEventListener("keydown", (event) => {
      if (id === "actions" && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
        event.preventDefault();
        openActionsMenu(event.key === "ArrowDown" ? 0 : -1);
        return;
      }
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const direction = event.key === "ArrowRight" ? 1 : -1;
      const currentIndex = tabItems.findIndex((item) => item.id === id);
      const nextTab = tabItems[(currentIndex + direction + tabItems.length) % tabItems.length];
      if (nextTab.id === "actions") { document.querySelector("#season-tab-actions").focus(); return; }
      openTeamTab(nextTab.id);
      document.querySelector(`#season-tab-${nextTab.id}`).focus();
    });
    if (id === "salary") {
      const wrap = document.createElement("span");
      wrap.className = "season-tab-group";
      const pick = document.createElement("select");
      pick.className = "season-picker";
      pick.id = "season-picker";
      pick.setAttribute("aria-label", "Salary season");
      for (const year of seasons) pick.append(new Option(`${year}${year === currentLeagueYear() ? " · current" : ""}`, String(year)));
      pick.value = String(activeSeason);
      pick.addEventListener("change", () => openTeamTab(pick.value));
      wrap.append(tab, pick);
      tabs.append(wrap);
    } else {
      tabs.append(tab);
    }
  }

  const menu = document.createElement("div");
  menu.id = "team-actions-menu";
  menu.className = "team-actions-menu";
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", "Team actions");
  menu.hidden = true;
  for (const { id, label } of teamActionItems) {
    if (!siteMayEditPage() && !teamViewActions.has(id)) continue; // view only: no trading, signing or contract actions
    const item = document.createElement("button");
    item.type = "button";
    item.id = `season-tab-${id}`; // the action panels are labelled by these
    item.className = "team-actions-item";
    item.setAttribute("role", "menuitem");
    item.dataset.tab = id;
    item.tabIndex = -1;
    const text = document.createElement("span");
    text.textContent = label;
    item.append(text);
    if (id === "trade") { const badge = tradeBadge(); if (badge) item.append(badge); }
    if (id === "extend") { const badge = extensionsBadge(); if (badge) item.append(badge); }
    item.addEventListener("click", () => {
      closeActionsMenu();
      openTeamTab(id);
      document.querySelector("#season-tab-actions")?.focus();
    });
    item.addEventListener("keydown", (event) => {
      const items = [...menu.querySelectorAll("[role=menuitem]")];
      const index = items.indexOf(item);
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        items[(index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
      } else if (event.key === "Home" || event.key === "End") {
        event.preventDefault();
        items[event.key === "Home" ? 0 : items.length - 1].focus();
      } else if (event.key === "Escape") {
        event.preventDefault();
        closeActionsMenu(true);
      } else if (event.key === "Tab") closeActionsMenu();
    });
    menu.append(item);
  }
  document.body.append(menu);
  updateActionsTab();
}

// The Team Actions tab shows which action is open ("TEAM ACTIONS · TRADE").
function updateActionsTab() {
  const label = document.querySelector("#season-tab-actions .season-tab-actions-label");
  const current = teamActionItems.find((item) => item.id === activeTab);
  if (label) label.textContent = current ? `TEAM ACTIONS · ${current.label.toUpperCase()}` : "TEAM ACTIONS";
  document.querySelectorAll("#team-actions-menu .team-actions-item").forEach((item) => {
    const active = item.dataset.tab === activeTab;
    item.classList.toggle("is-active", active);
    if (active) item.setAttribute("aria-current", "page"); else item.removeAttribute("aria-current");
  });
}

document.addEventListener("click", (event) => {
  if (!event.target.closest("#team-actions-menu, #season-tab-actions")) closeActionsMenu();
});
window.addEventListener("resize", () => closeActionsMenu());
// Keep the open menu under its button while the page or the tab row scrolls.
function placeActionsMenu() {
  const menu = document.querySelector("#team-actions-menu");
  const button = document.querySelector("#season-tab-actions");
  if (!menu || menu.hidden || !button) return;
  const rect = button.getBoundingClientRect();
  const width = Math.max(rect.width, 200);
  menu.style.minWidth = `${width}px`;
  menu.style.top = `${rect.bottom + 4}px`;
  menu.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))}px`;
}
document.addEventListener("scroll", placeActionsMenu, true);

function updateCapOverview() {
  if (activeTab === "depth-chart" && !siteMaySeeDepthChart(activeTeamId)) activeTab = "salary";
  document.querySelector("#salary-year-content").hidden = activeTab !== "salary";
  document.querySelector("#draft-picks-panel").hidden = activeTab !== "draft-picks";
  document.querySelector("#trade-panel").hidden = activeTab !== "trade";
  const depthPanel = document.querySelector("#depth-chart-panel");
  if (depthPanel) {
    depthPanel.hidden = activeTab !== "depth-chart";
    // The cap cards and salary tables belong to the salary-year tabs only.
    if (activeTab === "depth-chart") globalThis.renderDepthChart?.();
  }
  const playerHubPanel = document.querySelector("#player-hub-panel");
  if (playerHubPanel) {
    playerHubPanel.hidden = activeTab !== "player-hub";
    if (activeTab === "player-hub") globalThis.renderPlayerHub?.();
  }
  const multiYearPanel = document.querySelector("#multi-year-panel");
  if (multiYearPanel) {
    multiYearPanel.hidden = activeTab !== "multi-year";
    if (activeTab === "multi-year") globalThis.renderMultiYear?.();
  }
  const restructurePanel = document.querySelector("#restructure-panel");
  if (restructurePanel) {
    restructurePanel.hidden = activeTab !== "restructure";
    if (activeTab === "restructure") globalThis.renderRestructure?.();
  }
  const ratingsPanel = document.querySelector("#ratings-panel");
  if (ratingsPanel) {
    ratingsPanel.hidden = activeTab !== "ratings";
    if (activeTab === "ratings") globalThis.renderRatings?.();
  }
  const expiringPanel = document.querySelector("#expiring-panel");
  if (expiringPanel) {
    expiringPanel.hidden = activeTab !== "expiring";
    if (activeTab === "expiring") globalThis.renderExpiring?.();
  }
  const franchisePanel = document.querySelector("#franchise-panel");
  if (franchisePanel) {
    franchisePanel.hidden = activeTab !== "franchise";
    if (activeTab === "franchise") globalThis.renderFranchiseHistory?.();
  }
  const fyoPanel = document.querySelector("#fifth-year-panel");
  if (fyoPanel) {
    fyoPanel.hidden = activeTab !== "fifth-year";
    if (activeTab === "fifth-year") globalThis.renderFifthYear?.();
  }
  const extendPanel = document.querySelector("#extend-panel");
  if (extendPanel) {
    extendPanel.hidden = activeTab !== "extend";
    if (activeTab === "extend") globalThis.renderExtensions?.();
  }
  const teamBlockPanel = document.querySelector("#team-block-panel");
  if (teamBlockPanel) {
    teamBlockPanel.hidden = activeTab !== "trade-block";
    if (activeTab === "trade-block") globalThis.renderTeamBlock?.();
  }
  const teamFaPanel = document.querySelector("#team-fa-panel");
  if (teamFaPanel) {
    teamFaPanel.hidden = activeTab !== "free-agents";
    if (activeTab === "free-agents") globalThis.renderTeamFreeAgents?.();
  }
  const team = selectedTeamData();
  const figures = seasonCapFigures(activeTeamId, activeSeason);
  document.querySelector("#dead-cap-card-total").textContent = formatCurrency(figures.deadCap);
  document.querySelector("#dead-cap-card-year").textContent = String(activeSeason);
  document.querySelector("#base-cap-value").textContent = figures.baseCap === null ? "Not set" : formatCurrency(figures.baseCap);
  document.querySelector("#cap-rollover").textContent = formatCurrency(figures.rollover);
  const adjustment = document.querySelector("#cap-adjustment");
  adjustment.value = formatCurrency(team.seasons[activeSeason].manualAdjustment);
  // Only the commissioner sets manual adjustments.
  adjustment.disabled = !siteIsCommissioner() || !siteMayEditPage();
  adjustment.title = siteIsCommissioner() ? "" : "Only the commissioner can change the manual adjustment.";
  document.querySelector("#cap-adjustment-note").textContent = siteIsCommissioner() ? "Fines, rewards, or league corrections" : "Fines, rewards, or league corrections · set by the commissioner";
  const top51 = document.querySelector("#top51-room");
  const top51Card = document.querySelector(".top51-stat");
  if (figures.top51Remaining === null) {
    top51.textContent = "Set base cap";
    top51Card.classList.remove("is-over", "is-under");
  } else {
    top51.textContent = `${figures.top51Remaining < 0 ? "−" : ""}${formatCurrency(Math.abs(figures.top51Remaining))}`;
    top51Card.classList.toggle("is-over", figures.top51Remaining < 0);
    top51Card.classList.toggle("is-under", figures.top51Remaining > 0);
  }
  document.querySelector("#top51-note").textContent = `Total cap space minus dead cap and the ${figures.top51Count} largest cap hits (${formatCurrency(figures.top51)})${figures.top51Count < 51 ? `; only ${figures.top51Count} under contract` : ""}`;
  document.querySelector("#total-cap-space").textContent = figures.totalCap === null ? "Not set" : formatCurrency(figures.totalCap);
  const room = document.querySelector("#cap-room");
  const roomCard = document.querySelector(".cap-room-stat");
  if (figures.remaining === null) {
    room.textContent = "Set base cap";
    roomCard.classList.remove("is-over", "is-under");
  } else {
    room.textContent = `${figures.remaining < 0 ? "−" : ""}${formatCurrency(Math.abs(figures.remaining))}`;
    roomCard.classList.toggle("is-over", figures.remaining < 0);
    roomCard.classList.toggle("is-under", figures.remaining > 0);
  }
  document.querySelector("#salary-season-heading").textContent = String(activeSeason);
  const phaseChip = document.querySelector("#salary-phase");
  if (phaseChip) {
    // The league's phase only applies to the current league year's sheet.
    const phase = leaguePhase(officeData);
    phaseChip.hidden = activeSeason !== currentLeagueYear();
    phaseChip.textContent = phase.label;
    phaseChip.dataset.phase = phase.id;
    phaseChip.title = `League phase: ${phase.label}${phase.source === "auto" ? ` (automatic: ${phase.why})` : " (set by the commissioner)"}`;
  }
  const picker = document.querySelector("#season-picker");
  if (picker) picker.value = String(activeSeason);
  document.querySelector("#salary-import-season")?.replaceChildren(String(activeSeason));
  document.querySelector("#salary-import-button-season")?.replaceChildren(String(activeSeason));
  document.querySelector("#salary-panel-index").textContent = `${String(activeSeason - firstSeason + 1).padStart(2, "0")} / CONTRACTS`;
  document.querySelectorAll(".season-tab").forEach((tab) => {
    const active = tab.id === "season-tab-actions" ? teamActionIds.includes(activeTab)
      : tab.id === `season-tab-${activeTab}`;
    tab.classList.toggle("is-active", active);
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
  });
  updateActionsTab();
}

function normalizeSpreadsheetHeader(value) {
  return value.toLowerCase().replace(/^\uFEFF/, "").replace(/[^a-z0-9]/g, "");
}

function spreadsheetColumnMap(cells) {
  const indexes = new Map();
  const ambiguous = new Map();
  const aliases = new Map([
    ["playername", "name"], ["player", "name"], ["name", "name"],
    ["position", "position"], ["pos", "position"],
    ["rostertype", "rosterType"], ["roletype", "rosterType"],
    ["basesalary", "baseSalary"], ["proratedbonus", "proratedBonus"],
    ["rosterbonus", "rosterBonus"], ["guaranteedsalary", "guaranteedSalary"],
    ["gtdsalary", "guaranteedSalary"], ["guaranteed", "guaranteedSalary"],
    ["yearsremaining", "yearsRemaining"], ["yearsleft", "yearsRemaining"],
    ["yearleft", "yearsRemaining"], ["tradepenalty", "tradePenalty"],
    ["tradenetsavings", "tradeNetSavings"],
    ["releasepenalty", "releasePenalty"], ["releasenetsavings", "releaseNetSavings"]
  ]);
  for (const [index, cell] of cells.entries()) {
    const header = normalizeSpreadsheetHeader(cell);
    const field = aliases.get(header);
    if (field) {
      indexes.set(field, index);
    } else if (header === "penalty" || header === "netsavings") {
      const current = ambiguous.get(header) || [];
      current.push(index);
      ambiguous.set(header, current);
    }
  }
  const penalties = ambiguous.get("penalty") || [];
  const savings = ambiguous.get("netsavings") || [];
  if (penalties[0] !== undefined && !indexes.has("tradePenalty")) indexes.set("tradePenalty", penalties[0]);
  if (penalties[1] !== undefined && !indexes.has("releasePenalty")) indexes.set("releasePenalty", penalties[1]);
  if (savings[0] !== undefined && !indexes.has("tradeNetSavings")) indexes.set("tradeNetSavings", savings[0]);
  if (savings[1] !== undefined && !indexes.has("releaseNetSavings")) indexes.set("releaseNetSavings", savings[1]);
  return indexes;
}

function headerHasPlayerName(cells) {
  return cells.some((cell) => ["playername", "player", "name"].includes(normalizeSpreadsheetHeader(cell)));
}

function parsePastedAmount(value, field, lineNumber) {
  const trimmed = value.trim();
  if (!trimmed) return 0;
  const parenthesized = /^\(.*\)$/.test(trimmed);
  const normalized = trimmed.replace(/[$,\s()]/g, "");
  if (!/^-?\d+$/.test(normalized)) {
    throw new Error(`Row ${lineNumber}: "${value}" is not a whole-dollar amount.`);
  }
  const amount = Number(normalized) * (parenthesized ? -1 : 1);
  const minimum = field.endsWith("NetSavings") ? -999999999 : 0;
  const maximum = field === "yearsRemaining" ? 8 : 999999999;
  if (!isIntegerInRange(amount, minimum, maximum)) {
    throw new Error(`Row ${lineNumber}: "${value}" is outside the allowed range for ${field === "yearsRemaining" ? "years remaining" : "salary values"}.`);
  }
  return amount;
}

function parseSalaryPaste(text) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  let columnMap;
  let hasHeader = false;
  let firstDataLine = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const cells = lines[index].split("\t");
    if (headerHasPlayerName(cells)) {
      columnMap = spreadsheetColumnMap(cells);
      hasHeader = true;
      firstDataLine = index + 1;
      break;
    }
  }
  // Cap hit, cap %, years remaining, trade/release penalties and net savings are calculated, so those columns are
  // optional and ignored if they're in the paste.
  const requiredColumns = ["name", "position", "rosterType", "baseSalary", "proratedBonus", "rosterBonus", "guaranteedSalary"];
  const missingColumns = hasHeader ? requiredColumns.filter((field) => !columnMap.has(field)) : [];
  if (missingColumns.length) {
    throw new Error(`The header row is missing: ${missingColumns.join(", ")}.`);
  }

  const importedRows = [];
  for (let index = firstDataLine; index < lines.length; index += 1) {
    const cells = lines[index].split("\t");
    if (cells.every((cell) => !cell.trim())) continue;
    const lineNumber = index + 1;
    const rowColumns = hasHeader ? columnMap : new Map([
      ["name", 0], ["position", 1], ["rosterType", 2], ["baseSalary", 3],
      ["proratedBonus", 4], ["rosterBonus", 5], ["guaranteedSalary", 6]
    ]);
    if (!hasHeader && cells.length < 7) {
      throw new Error(`Row ${lineNumber}: expected at least 7 tab-separated columns: player name, position, roster type, base salary, prorated bonus, roster bonus and guaranteed salary.`);
    }
    const name = (cells[rowColumns.get("name")] || "").trim();
    if (!name) throw new Error(`Row ${lineNumber}: player name is required.`);
    if (name.length > 70) throw new Error(`Row ${lineNumber}: player name must be 70 characters or fewer.`);
    const position = (cells[rowColumns.get("position")] || "").trim().toUpperCase();
    const rosterType = (cells[rowColumns.get("rosterType")] || "").trim();
    if (position.length > 8) throw new Error(`Row ${lineNumber}: position must be 8 characters or fewer.`);
    if (rosterType.length > 30) throw new Error(`Row ${lineNumber}: roster type must be 30 characters or fewer.`);

    const entry = emptySeasonData(position, rosterType);
    for (const field of ["baseSalary", "proratedBonus", "rosterBonus", "guaranteedSalary"]) {
      entry[field] = parsePastedAmount(cells[rowColumns.get(field)] || "", field, lineNumber);
    }
    importedRows.push({ name, entry, lineNumber });
  }
  if (!importedRows.length) throw new Error("No player rows found. Paste spreadsheet rows and try again.");
  if (importedRows.length > 5000) throw new Error("Paste 5,000 player rows or fewer at a time.");
  const pastedNames = new Set();
  for (const row of importedRows) {
    const key = row.name.toLocaleLowerCase();
    if (pastedNames.has(key)) throw new Error(`Row ${row.lineNumber}: "${row.name}" appears more than once in the pasted data.`);
    pastedNames.add(key);
  }
  return importedRows;
}

// Reads "VMB"/"Vet Ben" and "5YO"/"5th Year Option" out of a season's roster type and sets the matching flags.
// Returns a status message when something was tagged, else "".
function applyRosterTypeTags(player, year) {
  const entry = seasonEntry(player, year);
  const type = entry.rosterType || "";
  const notes = [];
  vmbRosterTypePattern.lastIndex = 0;
  fifthYearRosterTypePattern.lastIndex = 0;
  const wantsVmb = new RegExp(vmbRosterTypePattern.source, "i").test(type);
  const wantsFifth = new RegExp(fifthYearRosterTypePattern.source, "i").test(type);
  if (!wantsVmb && !wantsFifth) return "";
  entry.rosterType = type.replace(vmbRosterTypePattern, " ").replace(fifthYearRosterTypePattern, " ").replace(/\s+/g, " ").trim() || "Active";
  if (wantsFifth) {
    entry.fifthYearOption = true;
    if (!isPlayerOnSeason(player, year)) player.activeSeasons.push(year);
    notes.push(`${player.name}'s ${year} season is marked as his 5th-year option.`);
  }
  if (wantsVmb && !isVmbSeason(entry)) {
    const capBase = officeData.minimumSalaries?.[year]?.["2"];
    if (capBase === null || capBase === undefined) notes.push(`Set the ${year} minimum for 2 years of experience on Admin › League Cap Directory to charge ${player.name} as a Veteran Minimum Benefit player.`);
    else {
      entry.vmbCapBase = capBase;
      notes.push(`${player.name} is on a Veteran Minimum Benefit deal for ${year}: his cap hit counts ${formatCurrency(capBase)} (the 2-year minimum) instead of his base salary.`);
    }
  }
  return notes.join(" ") || `${player.name}'s roster type updated.`;
}

function importSalaryPaste() {
  if (!siteIsCommissioner()) { workspaceStatus.textContent = "Only the commissioner can import roster rows."; return; }
  let importedRows;
  try {
    importedRows = parseSalaryPaste(salaryPasteInput.value);
  } catch (error) {
    workspaceStatus.textContent = error.message;
    return;
  }

  const roster = selectedTeamData().roster;
  const stagedRoster = roster.map((player) => ({
    ...player,
    activeSeasons: [...player.activeSeasons],
    seasons: { ...player.seasons, [activeSeason]: { ...player.seasons[activeSeason] } }
  }));
  let updatedCount = 0;
  let addedCount = 0;
  for (const { name, entry } of importedRows) {
    // Same player when the names match ignoring case, punctuation, accents and Jr./III (so "Connor McGovern" and
    // "Connor McGovern Jr." don't become two players).
    // A different position family is a different player with the same name (Lamar Jackson QB / CB).
    const matches = stagedRoster.filter((player) => normalizePlayerName(player.name) === normalizePlayerName(name) &&
      !differentPlayersByPosition(latestListedPosition(player), entry.position));
    if (matches.length > 1) {
      workspaceStatus.textContent = `"${name}" matches multiple players already on this roster. Rename the duplicate before importing.`;
      return;
    }
    if (matches.length === 1) {
      matches[0].seasons[activeSeason] = entry;
      if (!isPlayerOnSeason(matches[0], activeSeason)) matches[0].activeSeasons.push(activeSeason);
      updatedCount += 1;
    } else {
      stagedRoster.push({
        id: globalThis.crypto?.randomUUID?.() || `entry-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        name,
        activeSeasons: [activeSeason],
        seasons: Object.fromEntries(seasons.map((year) => [year, year === activeSeason ? entry : emptySeasonData()]))
      });
      addedCount += 1;
    }
  }
  if (stagedRoster.length > 5000) {
    workspaceStatus.textContent = "This import would exceed the 5,000-player roster limit. No changes were made.";
    return;
  }

  selectedTeamData().roster = stagedRoster;
  for (const player of stagedRoster) applyRosterTypeTags(player, activeSeason);
  salaryPasteInput.value = "";
  renderFrontOffice();
  salaryImportPanel.open = false;
  saveOfficeData(`Imported ${importedRows.length} ${importedRows.length === 1 ? "player" : "players"} for ${activeSeason}: ${addedCount} added, ${updatedCount} updated.`);
}

const contractFields = [
  ["baseSalary", "Base salary", false],
  ["proratedBonus", "Prorated bonus", false],
  ["rosterBonus", "Roster bonus", false],
  ["guaranteedSalary", "Guaranteed salary", false],
  ["capHit", "Cap hit", "computed"],
  ["capPercent", "Cap percentage", "computed"],
  ["yearsRemaining", "Years remaining", false],
  ["tradePenalty", "Trade penalty", "computed"],
  ["tradeNetSavings", "Trade net savings", "computed"],
  ["releasePenalty", "Release penalty", "computed"],
  ["releaseNetSavings", "Release net savings", "computed"]
];

// Click a salary-table heading to sort by it; click again to flip the order, a third time to go back to sheet order.
const salarySortKeys = ["name", "position", "rosterType", "experience", ...contractFields.map(([field]) => field)];
const salaryTextKeys = new Set(["name", "position", "rosterType"]);
let salarySort = { key: "capHit", direction: -1 }; // { key, direction: 1 | -1 }; largest cap hit first by default

function salarySortValue(player, key) {
  const entry = seasonEntry(player, activeSeason);
  if (key === "name") return player.name;
  if (key === "position" || key === "rosterType") return entry[key] || "";
  if (key === "experience") return projectedExperience(player, activeSeason) ?? -1;
  if (key === "capHit" || key === "capPercent") return capHitFor(entry);
  if (key === "yearsRemaining") return yearsRemainingFor(player, activeSeason);
  if (["tradePenalty", "releasePenalty", "tradeNetSavings", "releaseNetSavings"].includes(key)) return sheetPenaltiesFor(player, activeSeason)[key];
  return entry[key] ?? 0;
}

function sortedSalaryRoster(roster) {
  if (!salarySort) return roster;
  const { key, direction } = salarySort;
  return [...roster].sort((a, b) => {
    const av = salarySortValue(a, key), bv = salarySortValue(b, key);
    const diff = typeof av === "string" ? av.localeCompare(bv, undefined, { sensitivity: "base" }) : av - bv;
    return direction * diff || a.name.localeCompare(b.name);
  });
}

function setupSalarySortHeaders() {
  const headers = document.querySelectorAll(".salary-table thead tr:not(.salary-groups) th");
  headers.forEach((th, index) => {
    const key = salarySortKeys[index];
    if (!key || th.querySelector(".salary-sort")) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "salary-sort";
    button.dataset.sortKey = key;
    const label = document.createElement("span");
    label.textContent = th.textContent.trim();
    const arrow = document.createElement("span");
    arrow.className = "salary-sort-arrow";
    arrow.setAttribute("aria-hidden", "true");
    button.append(label, arrow);
    if (th.title) button.title = `${th.title}. Click to sort.`;
    else button.title = "Click to sort";
    th.replaceChildren(button);
    button.addEventListener("click", () => {
      const startDirection = salaryTextKeys.has(key) ? 1 : -1;
      if (!salarySort || salarySort.key !== key) salarySort = { key, direction: startDirection };
      else if (salarySort.direction === startDirection) salarySort = { key, direction: -startDirection };
      else salarySort = null;
      renderSalaryRows();
    });
  });
}

// Narrow screens show the table as cards with no headings, so a menu does the same sorting.
function setupSalarySortSelect() {
  if (document.querySelector("#salary-sort-select")) return;
  const wrap = document.querySelector(".salary-table")?.closest(".management-table-wrap");
  if (!wrap) return;
  const box = document.createElement("div");
  box.className = "salary-sort-select";
  const label = document.createElement("label");
  label.textContent = "Sort by";
  const select = document.createElement("select");
  select.id = "salary-sort-select";
  const headers = [...document.querySelectorAll(".salary-table thead tr:not(.salary-groups) th")].map((th) => th.textContent.trim().replace(/[↑↓]/g, "").trim());
  select.append(new Option("Sheet order", ""));
  salarySortKeys.forEach((key, i) => {
    const name = (headers[i] || key).toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
    const [first, second] = salaryTextKeys.has(key) ? [" (A–Z)", " (Z–A)"] : [" (high–low)", " (low–high)"];
    select.append(new Option(name + first, `${key}:${salaryTextKeys.has(key) ? 1 : -1}`), new Option(name + second, `${key}:${salaryTextKeys.has(key) ? -1 : 1}`));
  });
  select.addEventListener("change", () => {
    const [key, direction] = select.value.split(":");
    salarySort = key ? { key, direction: Number(direction) } : null;
    renderSalaryRows();
  });
  label.append(select);
  box.append(label);
  wrap.before(box);
}

function updateSalarySortHeaders() {
  const select = document.querySelector("#salary-sort-select");
  if (select) select.value = salarySort ? `${salarySort.key}:${salarySort.direction}` : "";
  document.querySelectorAll(".salary-table .salary-sort").forEach((button) => {
    const th = button.closest("th");
    const active = salarySort?.key === button.dataset.sortKey;
    th.setAttribute("aria-sort", active ? (salarySort.direction === 1 ? "ascending" : "descending") : "none");
    th.classList.toggle("is-sorted", active);
    button.querySelector(".salary-sort-arrow").textContent = active ? (salarySort.direction === 1 ? "↑" : "↓") : "";
  });
}

function renderSalaryRows() {
  closePlayerMenu();
  setupSalarySortHeaders();
  setupSalarySortSelect();
  updateSalarySortHeaders();
  const roster = sortedSalaryRoster(selectedTeamData().roster.filter((player) => isPlayerOnSeason(player, activeSeason)));
  salaryRows.replaceChildren();
  salaryEmpty.hidden = roster.length > 0;
  // Two sections: the 53-man active roster, then the practice squad (roster type "Practice Squad").
  const onPs = (player) => isPracticeSquad(seasonEntry(player, activeSeason));
  const active = roster.filter((player) => !onPs(player)), practice = roster.filter(onPs);
  // The practice squad (its counter and table) only shows for the current league year.
  const showPracticeSquad = activeSeason === currentLeagueYear();
  // The practice squad section shows even when it's empty.
  // The practice squad has its own table below (renderPracticeSquadRows); the counters for both sit on top here.
  const sequence = roster.length ? [{ section: "active" }, ...active] : [];
  for (const item of sequence) {
    if (item.section) {
      const exempt = irExempt(officeData, activeSeason);
      const cel = active.filter((p) => isOnCel(seasonEntry(p, activeSeason)));
      const ir = active.filter((p) => !isOnCel(seasonEntry(p, activeSeason)) && isOnIrNow(officeData, p, activeTeamId, activeSeason, exempt));
      salaryRows.append(salarySectionRow(item.section, active.length - cel.length - ir.length, showPracticeSquad ? practice.length : null, cel.length, exempt ? ir.length : null));
      continue;
    }
    const player = item;
    const entry = seasonEntry(player, activeSeason);
    const row = salaryRows.insertRow();
    row.dataset.playerId = player.id;
    const nameCell = row.insertCell();
    nameCell.dataset.label = "Player name";
    const expand = document.createElement("button");
    expand.type = "button";
    expand.className = "salary-expand";
    expand.textContent = "▾";
    expand.setAttribute("aria-expanded", "false");
    expand.setAttribute("aria-label", `More for ${player.name}`);
    nameCell.classList.add("salary-name-cell");
    // The name links to the player's profile (rename the player there).
    const nameLink = document.createElement("a");
    nameLink.className = "player-name-link";
    nameLink.href = profileUrl(player.id);
    nameLink.textContent = player.name;
    nameLink.title = `Open ${player.name}'s profile`;
    const cog = document.createElement("button");
    cog.type = "button";
    cog.className = "player-cog";
    cog.dataset.action = "player-menu";
    cog.setAttribute("aria-haspopup", "menu");
    cog.setAttribute("aria-expanded", "false");
    cog.setAttribute("aria-label", `Actions for ${player.name}`);
    cog.title = `Actions for ${player.name}`;
    cog.innerHTML = playerCogSvg;
    nameCell.append(cog, playerPortrait(player), nameLink);
    // Signed off another team's practice squad: locked on the active roster for 3 weeks.
    const psLock = (() => { try { return psProtectionBlock(officeData, player, activeSeason); } catch { return ""; } })();
    if (psLock) {
      const lock = document.createElement("span");
      lock.className = "vmb-mark ps-lock-mark";
      lock.textContent = `Locked thru Wk ${entry.psProtectedUntil - 1}`;
      lock.title = psLock;
      nameCell.append(lock);
    }
    if (isVmbSeason(entry)) {
      const vmb = document.createElement("button");
      vmb.type = "button";
      vmb.className = "vmb-mark";
      vmb.dataset.action = "remove-vmb";
      vmb.textContent = "Vet Ben";
      vmb.title = `Veteran Minimum Benefit: paid ${formatCurrency(entry.baseSalary)} in base salary, charged ${formatCurrency(entry.vmbCapBase)} (the 2-year minimum) against the cap. Click to remove.`;
      vmb.setAttribute("aria-label", `${player.name}: Veteran Minimum Benefit. Click to remove`);
      nameCell.append(vmb);
    }
    if (isFifthYearOption(entry)) {
      const fifth = document.createElement("button");
      fifth.type = "button";
      fifth.className = "vmb-mark fifth-year-mark";
      fifth.dataset.action = "remove-5yo";
      fifth.textContent = "5th Year";
      fifth.title = `${activeSeason} is ${player.name}'s 5th-year option. Click to remove the tag.`;
      fifth.setAttribute("aria-label", `${player.name}: 5th-year option. Click to remove`);
      nameCell.append(fifth);
    }
    if (isReserveFuture(entry)) {
      const rf = document.createElement("span");
      rf.className = "vmb-mark rf-mark";
      rf.textContent = "R/F";
      rf.title = `${player.name} signed a reserve/future contract for ${activeSeason}: 1 year at the minimum, no signing bonus, nothing guaranteed.`;
      nameCell.append(rf);
    }
    if (isOnCel(entry)) {
      const cel = document.createElement("span");
      cel.className = "vmb-mark cel-mark";
      cel.textContent = "CEL";
      cel.title = `${player.name} is on the Commissioner's Exempt List for ${activeSeason}: under contract, not counted on the active roster. He comes off automatically at the start of the next league year.`;
      nameCell.append(cel);
    }
    if (isPsElevated(entry)) {
      const up = document.createElement("button");
      up.type = "button";
      up.className = "vmb-mark ps-elevated-mark";
      up.dataset.action = "remove-elevation";
      up.textContent = "Elevated";
      up.title = `${player.name} is elevated from the practice squad for game day (he can go on the depth chart). Click to send him back.`;
      up.setAttribute("aria-label", `${player.name}: elevated for game day. Click to remove`);
      nameCell.append(up);
    }
    const injury = injuryForPlayer(officeData, player, activeTeamId);
    if (injury) {
      const mark = document.createElement("a");
      mark.className = "injury-mark";
      mark.href = "injuries.html";
      mark.innerHTML = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" focusable="false"><rect width="16" height="16" rx="4" fill="#e5383b"/><path d="M6.4 3.2h3.2v3.2h3.2v3.2H9.6v3.2H6.4V9.6H3.2V6.4h3.2z" fill="#fff"/></svg>';
      const summary = [injury.ir ? "Injured Reserve" : "Injured", injury.injury, injury.returnRequest ? "Designated to return: waiting for the commissioner"
        : injury.ir && injuryReturnEligible(officeData, injury) ? "Eligible to return: designate him in the ⚙ menu" : injuryDurationText(officeData, injury)].filter(Boolean).join(" · ");
      mark.title = `On the injury report: ${summary}`;
      mark.setAttribute("aria-label", `${player.name} is on the injury report: ${summary}`);
      if (injury.ir) {
        mark.classList.add("is-ir");
        const ir = document.createElement("span");
        ir.className = "injury-ir";
        ir.setAttribute("aria-hidden", "true");
        ir.textContent = injury.returnRequest ? "IR ↩" : injuryReturnEligible(officeData, injury) ? "IR ✓" : "IR";
        mark.append(ir);
      }
      nameCell.append(mark);
    }
    nameCell.append(expand);
    const positionCell = row.insertCell();
    positionCell.dataset.label = "Position";
    positionCell.append(textInput(entry.position, `${player.name} position for ${activeSeason}`, "position", "text", { maxLength: 8 }));
    const rosterCell = row.insertCell();
    rosterCell.dataset.label = "Roster type";
    rosterCell.append(textInput(entry.rosterType, `${player.name} roster type for ${activeSeason}`, "rosterType", "text", { maxLength: 30 }));
    const experienceCell = row.insertCell();
    experienceCell.dataset.label = "Experience";
    experienceCell.className = "experience-cell";
    const experience = projectedExperience(player, activeSeason);
    const experienceLink = document.createElement("a");
    experienceLink.href = "contracts.html";
    experienceLink.className = "experience-value";
    experienceLink.textContent = experience === null ? "—" : String(experience);
    experienceLink.title = activeSeason === currentLeagueYear()
      ? "Entered on the Player Contracts page. Click to edit there"
      : `Projected for ${activeSeason} from the Player Contracts value. Click to edit there`;
    experienceCell.append(experienceLink);
    for (const [field, label, signed] of contractFields) {
      const cell = row.insertCell();
      cell.dataset.label = label;
      if (signed === "computed") {
        cell.className = "computed-cell";
        cell.dataset.computed = field;
        continue;
      }
      if (field === "yearsRemaining") cell.className = "years-cell";
      const ariaLabel = `${player.name} ${label} for ${activeSeason}`;
      if (field === "yearsRemaining") {
        const input = textInput(yearsRemainingFor(player, activeSeason), ariaLabel, field, "number", { max: 8 });
        input.readOnly = true;
        input.title = "Count of this and future seasons with a base salary above $0.";
        cell.append(input);
      } else {
        const money = currencyInput(entry[field], ariaLabel, field, signed === true, false);
        // Contract values are the commissioner's (and co-commissioner's) to change.
        if (!siteIsCommissioner()) {
          money.readOnly = true;
          money.classList.add("is-commish-only");
          money.title = money.title || "Only the commissioner can edit contract values.";
        }
        cell.append(money);
        if (field === "rosterBonus" && entry.rosterBonus > 0 && entry.rosterBonusDue) {
          // Guarantee date pops up on hover (or focus) over the amount instead of sitting under it.
          cell.classList.add("has-rb-due");
          cell.dataset.rbDue = entry.rosterBonusGuaranteed
            ? `Guaranteed (${entry.rosterBonusDue === "week-1" ? "made the main roster for Week 1" : `${rosterBonusDueLabel(entry.rosterBonusDue)} passed`}). Now included in his guaranteed salary.`
            : `Guaranteed at ${rosterBonusDueLabel(entry.rosterBonusDue)}`;
        }
      }
    }
    if (entry.psEarned) {
      const base = row.querySelector('[data-field="baseSalary"]');
      if (base) base.title = `Signed from the practice squad: prorated 1-year minimum plus ${formatCurrency(entry.psEarned)} of practice squad pay already earned.`;
    }
    if (entry.psWeekly !== undefined && isPracticeSquad(entry)) {
      const base = row.querySelector('[data-field="baseSalary"]');
      if (base) base.title = `Practice squad pay: ${formatCurrency(entry.psWeekly)} a week × ${entry.psWeeks ?? 0} week${entry.psWeeks === 1 ? "" : "s"} left when he joined.`;
    }
    const actionCell = row.insertCell();
    actionCell.dataset.label = "Actions";
    const actions = document.createElement("div");
    actions.className = "salary-row-actions";
    if (activeSeason === currentLeagueYear()) {
      actions.append(transactionButton(player, "release"));
    }
    actions.append(deleteButton(`Remove ${player.name} from the ${activeSeason} salary sheet`));
    actionCell.append(actions);
  }
  updateComputedCells();
  const psPanel = document.querySelector("#ps-panel");
  if (psPanel) psPanel.hidden = !showPracticeSquad;
  if (showPracticeSquad) renderPracticeSquadRows(practice);
}

// The team's practice squad for the selected salary year, in its own table (like the dead-cap table).
function renderPracticeSquadRows(practice) {
  const body = document.querySelector("#ps-rows");
  if (!body) return;
  const { totalCap } = seasonCapFigures(activeTeamId, activeSeason);
  document.querySelector("#ps-ledger-year").textContent = activeSeason;
  const count = document.querySelector("#ps-ledger-count");
  count.textContent = `${practice.length} / ${practiceSquadLimit}`;
  count.classList.toggle("is-over", practice.length > practiceSquadLimit + 1);
  document.querySelector("#ps-empty").hidden = practice.length > 0;
  renderPsOfferNotices();
  const offerFor = (playerId) => pendingPsOffers(officeData).find((o) => o.fromTeam === activeTeamId && o.playerId === playerId);
  body.replaceChildren(...[...practice].sort((a, b) => capHitFor(seasonEntry(b, activeSeason)) - capHitFor(seasonEntry(a, activeSeason)) || a.name.localeCompare(b.name)).map((player) => {
    const entry = seasonEntry(player, activeSeason);
    const row = document.createElement("tr");
    row.dataset.playerId = player.id;
    const cell = (label, text) => { const td = row.insertCell(); td.dataset.label = label; if (text !== undefined) td.textContent = text; return td; };
    const nameCell = cell("Player");
    nameCell.className = "ps-name-cell";
    const cog = document.createElement("button");
    cog.type = "button";
    cog.className = "player-cog";
    cog.dataset.action = "player-menu";
    cog.setAttribute("aria-haspopup", "menu");
    cog.setAttribute("aria-expanded", "false");
    cog.setAttribute("aria-label", `Actions for ${player.name}`);
    cog.title = `Actions for ${player.name}`;
    cog.innerHTML = playerCogSvg;
    const link = document.createElement("a");
    link.className = "player-name-link";
    link.href = profileUrl(player.id);
    link.textContent = player.name;
    const nameWrap = document.createElement("span");
    nameWrap.className = "ps-name";
    nameWrap.append(cog, playerPortrait(player), link);
    nameCell.append(nameWrap);
    cell("Position", entry.position || "—");
    const exp = projectedExperience(player, activeSeason);
    cell("Yrs exp", exp === null ? "—" : String(exp));
    cell("Weekly salary", entry.psWeekly !== undefined ? formatCurrency(entry.psWeekly) : "—");
    cell("Weeks", entry.psWeeks !== undefined ? String(entry.psWeeks) : "—");
    const hit = capHitFor(entry);
    const hitCell = cell("Cap hit", formatCurrency(hit));
    hitCell.className = "ps-hit";
    cell("Cap %", totalCap > 0 ? `${((hit / totalCap) * 100).toFixed(2)}%` : "—");
    const status = cell("Status");
    if (isPsElevated(entry)) {
      const up = document.createElement("button");
      up.type = "button";
      up.className = "vmb-mark ps-elevated-mark";
      up.dataset.action = "remove-elevation";
      up.textContent = "Elevated";
      up.title = `${player.name} is elevated for game day. Click to send him back.`;
      status.append(up);
    } else status.textContent = "Practice squad";
    const offer = offerFor(player.id);
    if (offer) {
      const tag = document.createElement("span");
      tag.className = "ps-offer-tag";
      tag.textContent = `Offer from ${offer.toTeam} · ${psOfferTimeLeft(offer) || "time's up"}`;
      tag.title = `The ${teamName(offer.toTeam)} want to sign him. Match it in the notice above the table.`;
      status.append(tag);
    }
    const actions = cell("Actions");
    const promote = document.createElement("button");
    promote.type = "button";
    promote.className = "row-transaction";
    promote.dataset.psAction = "ps-promote";
    promote.textContent = "Sign To Active Roster";
    promote.title = `Sign ${player.name} to the active roster`;
    promote.disabled = !storageIsAvailable;
    actions.append(promote);
    return row;
  }));
}

// Notices above the practice squad table: other teams trying to sign this team's practice squad players (match or let
// him go), and this team's own offers to other teams' practice squad players (withdraw).
function renderPsOfferNotices() {
  const box = document.querySelector("#ps-offer-notices");
  if (!box) return;
  const incoming = pendingPsOffers(officeData).filter((o) => o.fromTeam === activeTeamId);
  const outgoing = pendingPsOffers(officeData).filter((o) => o.toTeam === activeTeamId);
  box.hidden = !incoming.length && !outgoing.length;
  box.replaceChildren(...incoming.map((o) => {
    const card = document.createElement("div");
    card.className = "ps-offer-notice is-incoming";
    card.dataset.offer = o.id;
    const text = document.createElement("p");
    const left = psOfferTimeLeft(o);
    text.append(Object.assign(document.createElement("strong"), { textContent: `The ${teamName(o.toTeam)} want to sign ${o.playerName}${o.position ? ` (${o.position})` : ""} off your practice squad.` }),
      ` You have ${left || "no time"} left to match: he'd sign to your active roster on a 1-year minimum prorated to the weeks left. If you don't, he joins the ${teamName(o.toTeam)} active roster on the same terms.`);
    const actions = document.createElement("div");
    actions.className = "ps-offer-actions";
    for (const [action, label, cls] of [["match", "Match offer", "button button-lime"], ["release", "Let him go", "workspace-button"]]) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = cls;
      b.dataset.offerAction = action;
      b.textContent = label;
      b.disabled = !storageIsAvailable;
      actions.append(b);
    }
    card.append(text, actions);
    return card;
  }), ...outgoing.map((o) => {
    const card = document.createElement("div");
    card.className = "ps-offer-notice is-outgoing";
    card.dataset.offer = o.id;
    const text = document.createElement("p");
    text.append(Object.assign(document.createElement("strong"), { textContent: `Your offer to ${o.playerName} (${teamName(o.fromTeam)} practice squad)` }),
      ` is waiting: they have ${psOfferTimeLeft(o) || "no time"} left to match.`);
    const b = document.createElement("button");
    b.type = "button";
    b.className = "workspace-button";
    b.dataset.offerAction = "withdraw";
    b.textContent = "Withdraw offer";
    b.disabled = !storageIsAvailable;
    card.append(text, b);
    return card;
  }));
}

document.querySelector("#ps-offer-notices")?.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-offer-action]");
  const offer = button && (officeData.psOffers || []).find((o) => o.id === button.closest("[data-offer]")?.dataset.offer && o.status === "pending");
  if (!offer || !storageIsAvailable) return;
  const action = button.dataset.offerAction;
  if (action === "match") {
    const found = psOfferPlayer(officeData, offer);
    const contract = found && psActiveContract(officeData, found.player, found.entry, found.year);
    if (!await confirmAction(`Match the ${teamName(offer.toTeam)}' offer? ${offer.playerName} signs to your active roster on a 1-year minimum: ${contract ? contract.math : "his prorated minimum"}.` +
      (contract?.earned ? ` His ${formatCurrency(contract.earned)} of practice squad pay already earned stays on your cap.` : ""), { confirmLabel: "Match offer" })) return;
    const message = matchPsOffer(officeData, offer);
    renderFrontOffice();
    saveOfficeData(message);
  } else if (action === "release") {
    if (!await confirmAction(`Let ${offer.playerName} go? He signs with the ${teamName(offer.toTeam)} now instead of when the 24 hours are up.`, { confirmLabel: "Let him go", danger: true })) return;
    const message = completePsOffer(officeData, offer);
    renderFrontOffice();
    saveOfficeData(message);
  } else if (action === "withdraw") {
    offer.status = "withdrawn";
    offer.resolvedAt = new Date().toISOString();
    renderFrontOffice();
    saveOfficeData(`Offer to ${offer.playerName} withdrawn.`);
  }
});

document.querySelector("#ps-rows")?.addEventListener("click", (event) => {
  const row = event.target.closest("[data-player-id]");
  const player = row && selectedTeamData().roster.find(({ id }) => id === row.dataset.playerId);
  if (!player) return;
  const cog = event.target.closest('[data-action="player-menu"]');
  if (cog) {
    if (cog.getAttribute("aria-expanded") === "true") closePlayerMenu();
    else openPlayerMenu(cog, player);
    return;
  }
  if (event.target.closest('[data-action="remove-elevation"]')) { runPlayerMenuAction("ps-elevate", player); return; }
  const button = event.target.closest("[data-ps-action]");
  if (button) runPlayerMenuAction(button.dataset.psAction, player);
});

// Section header rows on the salary sheet. The top one carries both counters ("ACTIVE ROSTER 52 / 53" and
// "PRACTICE SQUAD 4 / 16"); the practice squad section below has its own heading, and a note when it's empty.
function salarySectionRow(section, activeCount, psCount, celCount = 0, irCount = null) {
  const row = document.createElement("tr");
  row.className = `salary-section-row is-${section === "ps-empty" ? "ps-empty" : section}`;
  const cell = document.createElement(section === "ps-empty" ? "td" : "th");
  if (section !== "ps-empty") cell.scope = "colgroup";
  cell.colSpan = 16;
  const counter = (name, count, limit, overAt, title) => {
    const label = document.createElement("span");
    label.className = `salary-section-label${name === "PRACTICE SQUAD" ? " is-ps" : ""}`;
    label.title = title;
    label.append(Object.assign(document.createElement("b"), { textContent: name }),
      Object.assign(document.createElement("span"), { className: `salary-section-count${count > overAt ? " is-over" : ""}`, textContent: `${count} / ${limit}` }));
    return label;
  };
  const psTitle = `Practice squad limit: ${practiceSquadLimit} players (${practiceSquadLimit + 1} with an International Player Pathway exemption). Their cap hits count against the cap.`;
  if (section === "active") {
    const wrap = document.createElement("div");
    wrap.className = "salary-section-counters";
    wrap.append(
      ((limit) => counter("ACTIVE ROSTER", activeCount, limit, limit, `Active roster limit: ${limit} players (${activeRosterLimit} during the season, ${offseasonRosterLimit} in the offseason). Practice squad, Commissioner's Exempt List and (during the season) Injured Reserve players aren't counted here.`))(activeRosterLimitFor(officeData, activeSeason)),
      ...(psCount === null ? [] : [counter("PRACTICE SQUAD", psCount, practiceSquadLimit, practiceSquadLimit + 1, psTitle)]),
      counter("CEL", celCount, celLimit, celLimit, `Commissioner's Exempt List: up to ${celLimit} players with 0 years of experience. They keep their contracts but don't count toward the active roster, until the next league year.`));
    if (irCount !== null) {
      const ir = document.createElement("span");
      ir.className = "salary-section-label";
      ir.title = "Injured Reserve (from the Injury Report): during the season these players don't count toward the active roster until they come off IR.";
      ir.append(Object.assign(document.createElement("b"), { textContent: "IR" }),
        Object.assign(document.createElement("span"), { className: "salary-section-count", textContent: String(irCount) }));
      wrap.append(ir);
    }
    cell.append(wrap);
  } else if (section === "ps") {
    const label = document.createElement("span");
    label.className = "salary-section-label is-ps";
    label.title = psTitle;
    label.append(Object.assign(document.createElement("b"), { textContent: "PRACTICE SQUAD" }));
    cell.append(label);
  } else {
    cell.className = "salary-section-empty";
    cell.textContent = "No one is on the practice squad. Use a player's ⚙ menu → Waive / Release To Practice Squad, or type \"Practice Squad\" as his roster type.";
  }
  row.append(cell);
  return row;
}

// Hover text for the calculated dead-cap and net-savings cells.
function penaltyCellTitle(field, rule) {
  if (field.endsWith("NetSavings")) {
    return `Cap hit minus the ${field === "tradeNetSavings" ? "trade" : "release"} penalty: what this season's cap gains if he's ${field === "tradeNetSavings" ? "traded" : "released"}.`;
  }
  const what = field === "tradePenalty" ? "prorated signing bonus (plus, mid-season, the base salary already paid for the weeks played; the new team takes on only what's left)" : "prorated signing bonus and guaranteed salary";
  if (rule === "projected") return `As a March 1 – May 31 move in ${activeSeason}: this season's and later seasons' ${what}.`;
  if (rule === "current-early") return `March 1 – May 31 rules: this season's and later seasons' ${what} all count now.`;
  return `After June 1: only this season's ${what} counts now; later seasons' lands on next year's dead cap.`;
}

function updateComputedCells() {
  const { totalCap } = seasonCapFigures(activeTeamId, activeSeason);
  for (const row of salaryRows.rows) {
    const player = selectedTeamData().roster.find(({ id }) => id === row.dataset.playerId);
    if (!player) continue;
    const entry = seasonEntry(player, activeSeason);
    const capHit = capHitFor(entry);
    const capCell = row.querySelector('[data-computed="capHit"]');
    capCell.textContent = formatCurrency(capHit);
    capCell.classList.toggle("is-vmb", isVmbSeason(entry));
    capCell.title = isVmbSeason(entry) ? `Veteran Minimum Benefit: ${formatCurrency(entry.vmbCapBase)} (2-year minimum) + bonuses, not his ${formatCurrency(entry.baseSalary)} base salary.` : "";
    row.querySelector('[data-computed="capPercent"]').textContent = totalCap > 0
      ? `${((capHit / totalCap) * 100).toFixed(2)}%`
      : "—";
    row.querySelector('[data-field="yearsRemaining"]').value = String(yearsRemainingFor(player, activeSeason));
    // Trade / release penalties and net savings are always calculated (sheetPenaltiesFor in league-core.js).
    const sheet = sheetPenaltiesFor(player, activeSeason);
    for (const field of ["tradePenalty", "tradeNetSavings", "releasePenalty", "releaseNetSavings"]) {
      const cell = row.querySelector(`[data-computed="${field}"]`);
      const savings = field.endsWith("NetSavings");
      cell.textContent = savings ? formatSignedCurrency(sheet[field]) : formatCurrency(sheet[field]);
      cell.title = penaltyCellTitle(field, sheet.rule);
      if (field === "releasePenalty") {
        // Base salary already paid this season counts if he's released (cashPaidFor in league-core.js).
        const paid = cashPaidFor(officeData, entry, activeSeason);
        const counted = paid ? releaseCashFor(officeData, entry, activeSeason) : 0;
        cell.classList.toggle("has-cash-paid", Boolean(paid));
        if (paid) cell.title += ` ${isPracticeSquad(entry) ? "Practice squad pay" : "Base salary"} already paid: ${formatCurrency(paid.cash)} (${paid.weeks} of ${paid.of} week${paid.of === 1 ? "" : "s"}). ` +
          (counted === paid.cash ? `It's included in this penalty, and if he's traded it stays here as dead cap (the new team takes on only what's left).`
            : counted ? `Only ${formatCurrency(counted)} of it counts on top of his guaranteed salary: the part of his base salary that isn't guaranteed.`
            : `His base salary is fully guaranteed, so it doesn't add anything on top of the guarantee.`) +
          (skipsWaivers(player, activeSeason) ? "" : " If he's waived and claimed, only his unpaid guaranteed salary comes off your dead cap; the cash already paid stays.");
      }
      if (savings) updateSavingsAppearance(cell, sheet[field]);
    }
  }
}

function makeTeamSelect(selectedId, ariaLabel) {
  const select = document.createElement("select");
  select.setAttribute("aria-label", ariaLabel);
  for (const { id, name } of nflTeams) select.add(new Option(name, id));
  select.value = selectedId;
  return select;
}

// Read-only: picks are created and edited on Admin › Draft Pick Manager. One tab per draft year.
let pickYearTab = null;
function renderPickRows() {
  const allOwned = officeData.picks
    .filter((pick) => pick.currentOwner === activeTeamId)
    .sort(comparePicks);
  document.querySelector("#owned-pick-count").textContent = String(allOwned.length);
  const allOwed = officeData.picks.filter((pick) => pick.condition?.status === "pending" && pick.condition.fromTeam === activeTeamId &&
    pick.currentOwner !== activeTeamId && pick.condition.outcome !== "round").sort(comparePicks);
  const years = [...new Set([...allOwned, ...allOwed].map((pick) => pick.year))].sort((a, b) => a - b);
  if (!years.includes(pickYearTab)) pickYearTab = years[0] ?? null;
  const tabs = document.querySelector("#pick-year-tabs");
  if (tabs) {
    tabs.hidden = years.length < 2;
    tabs.replaceChildren(...years.map((year) => {
      const count = allOwned.filter((pick) => pick.year === year).length;
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("role", "tab");
      button.dataset.pickYear = String(year);
      button.className = `pick-year-tab${year === pickYearTab ? " is-active" : ""}`;
      button.setAttribute("aria-selected", String(year === pickYearTab));
      button.innerHTML = "";
      button.append(String(year), Object.assign(document.createElement("small"), { textContent: ` ${count} pick${count === 1 ? "" : "s"}` }));
      return button;
    }));
  }
  const ownedPicks = allOwned.filter((pick) => pick.year === pickYearTab);
  picksRows.replaceChildren();
  document.querySelector("#picks-empty").hidden = allOwned.length > 0 || allOwed.length > 0;
  for (const pick of ownedPicks) {
    const row = picksRows.insertRow();
    row.dataset.pickId = pick.id;
    row.insertCell().textContent = String(pick.year);
    row.insertCell().textContent = `${teamName(pick.currentOwner)} (${pick.currentOwner})`;
    const roundCell = row.insertCell();
    roundCell.textContent = `Round ${pickRoundLabel(pick)}`;
    if (pick.compensatory) roundCell.title = "Compensatory pick (bottom of the round)";
    const originalCell = row.insertCell();
    originalCell.textContent = `${teamName(pick.originalTeam)} (${pick.originalTeam})`;
    if (pick.originalTeam === activeTeamId) originalCell.className = "pick-own";
    const noteCell = row.insertCell();
    noteCell.textContent = pick.note || (pick.condition ? "" : "—");
    if (pick.condition) noteCell.append(pickConditionBlock(officeData, pick));
  }
  // Picks this team traded away that can still come back to it.
  const owed = allOwed.filter((pick) => pick.year === pickYearTab);
  for (const pick of owed) {
    const row = picksRows.insertRow();
    row.className = "is-conditional-return";
    row.insertCell().textContent = String(pick.year);
    row.insertCell().textContent = `${teamName(pick.currentOwner)} (${pick.currentOwner})`;
    row.insertCell().textContent = `Round ${pickRoundLabel(pick)}`;
    row.insertCell().textContent = `${teamName(pick.originalTeam)} (${pick.originalTeam})`;
    const noteCell = row.insertCell();
    noteCell.append(Object.assign(document.createElement("strong"), { textContent: "Could come back to you · " }), pickConditionBlock(officeData, pick));
  }
}

function tradeParticipants() {
    return [activeTeamId, ...tradePartnerIds.filter((id) => nflTeams.some((team) => team.id === id) && id !== activeTeamId)]
      .filter((id, index, ids) => ids.indexOf(id) === index)
      .slice(0, 3);
  }

function readTradeLines() {
    for (const section of document.querySelectorAll(".trade-team-section")) {
      tradeLines[section.dataset.teamId] = [...section.querySelectorAll(".trade-asset-row")].map((row) => {
        const assetKey = row.querySelector("[data-trade-asset]").value;
        const editor = row.querySelector(".trade-condition");
        const line = { id: row.dataset.lineId, assetKey, destinationId: row.querySelector("[data-trade-destination]").value };
        if (editor && assetKey.startsWith("pick:")) line.condition = readConditionEditor(editor);
        return line;
      });
    }
  }

function tradeSelect(options, label, dataAttribute) {
    const select = document.createElement("select");
    select.setAttribute("aria-label", label);
    select.dataset[dataAttribute] = "true";
    for (const [value, text] of options) select.add(new Option(text, value));
    return select;
  }

function renderTradePanel() {
    const participants = tradeParticipants();
    const partnerSelects = [
      document.querySelector("#trade-partner-one"),
      document.querySelector("#trade-partner-two")
    ];
    for (const [index, select] of partnerSelects.entries()) {
      const selected = tradePartnerIds[index];
      select.replaceChildren(new Option(index === 0 ? "Choose a team" : "No second partner", ""));
      for (const team of nflTeams) {
        if (team.id === activeTeamId) continue;
        const option = new Option(`${team.name} (${team.id})`, team.id);
        if ((index === 0 && team.id === tradePartnerIds[1]) ||
            (index === 1 && team.id === tradePartnerIds[0])) option.disabled = true;
        select.add(option);
      }
      select.value = selected;
    }

    const sections = document.querySelector("#trade-team-sections");
    sections.replaceChildren();
    const year = currentLeagueYear();
    for (const teamId of participants) {
      const team = nflTeams.find(({ id }) => id === teamId);
      const section = document.createElement("section");
      section.className = "trade-team-section";
      section.dataset.teamId = teamId;
      const heading = document.createElement("div");
      heading.className = "trade-team-heading";
      const title = document.createElement("h4");
      title.textContent = `${team.name} (${team.id}) sends`;
      const helper = document.createElement("span");
      helper.textContent = "Players and picks owned by this team";
      heading.append(title, helper);
      section.append(heading);

      const lines = tradeLines[teamId] || [];
      for (const line of lines) {
        const row = document.createElement("div");
        row.className = "trade-asset-row";
        row.dataset.lineId = line.id;
        const availableAssets = [
          ...officeData.teams[teamId].roster
            .filter((player) => isPlayerOnSeason(player, year))
            .map((player) => [`player:${player.id}`, tradeAssetLabel(officeData, `player:${player.id}`, teamId, year)]),
          ...officeData.picks
            .filter((pick) => pick.currentOwner === teamId)
            .sort(comparePicks)
            .map((pick) => [`pick:${pick.id}`, tradeAssetLabel(officeData, `pick:${pick.id}`, teamId, year)])
        ].filter(([, label]) => label);
        const assetOptions = [["", "Choose a player or draft pick"], ...availableAssets];
        const assetSelect = tradeSelect(assetOptions, `Asset sent by ${team.name}`, "tradeAsset");
        assetSelect.value = line.assetKey;
        if (line.assetKey && !assetOptions.some(([value]) => value === line.assetKey)) assetSelect.value = "";
        const destinationOptions = participants.filter((id) => id !== teamId)
          .map((id) => [id, `${nflTeams.find(({ id: teamIdForName }) => teamIdForName === id).name} (${id})`]);
        const destinationSelect = tradeSelect(destinationOptions, `Destination for asset from ${team.name}`, "tradeDestination");
        destinationSelect.value = line.destinationId;
        if (!destinationOptions.some(([value]) => value === line.destinationId)) {
          destinationSelect.value = destinationOptions[0]?.[0] || "";
        }
        const remove = deleteButton(`Remove trade asset from ${team.name}`);
        row.append(assetSelect, destinationSelect, remove);
        // Picks can carry a condition (player or team performance).
        if (assetSelect.value.startsWith("pick:")) {
          const pick = officeData.picks.find(({ id }) => `pick:${id}` === assetSelect.value);
          const toggle = document.createElement("button");
          toggle.type = "button";
          toggle.className = `workspace-button trade-condition-toggle${line.condition ? " is-active" : ""}`;
          toggle.dataset.conditionToggle = "true";
          toggle.textContent = line.condition ? "Remove condition" : "＋ Condition";
          toggle.disabled = pick?.condition?.status === "pending";
          if (toggle.disabled) toggle.title = "This pick already has a condition that hasn't been decided.";
          row.append(toggle);
          if (line.condition) row.append(conditionEditor(line.condition, teamId, participants, pick));
        }
        section.append(row);
      }
      const addButton = document.createElement("button");
      addButton.type = "button";
      addButton.className = "workspace-button trade-add-asset";
      addButton.dataset.teamId = teamId;
      addButton.textContent = "＋ Add asset";
      section.append(addButton);
      sections.append(section);
    }
    document.querySelector("#trade-empty").hidden = participants.length > 1;
    updateTradeSummary();
  }

// ---- Conditional pick editor (inside a pick's trade row) ----
function conditionEditor(condition, fromTeamId, participants, pick) {
  const year = currentLeagueYear();
  const box = document.createElement("div");
  box.className = "trade-condition";
  const field = (label, control, key) => {
    const wrap = document.createElement("label");
    wrap.dataset.condField = key;
    wrap.append(Object.assign(document.createElement("span"), { textContent: label }), control);
    return wrap;
  };
  const select = (name, options, value) => {
    const s = document.createElement("select");
    s.dataset.cond = name;
    s.append(...options.map(([v, t]) => new Option(t, v)));
    if (value !== undefined && value !== null) s.value = String(value);
    return s;
  };
  const number = (name, value, min, max) => Object.assign(document.createElement("input"), { type: "number", min: String(min), max: String(max), step: "1", value: value ?? "", inputMode: "numeric" });
  const allTeams = nflTeams.map(({ id, name }) => [id, `${name} (${id})`]);
  // Players: everyone on the trading teams this season, plus anyone else by typing a name.
  const players = participants.flatMap((teamId) => officeData.teams[teamId].roster.filter((p) => isPlayerOnSeason(p, year))
    .map((p) => [p.id, `${p.name} (${seasonEntry(p, year).position || "—"}, ${teamId})`])).sort((a, b) => a[1].localeCompare(b[1]));
  const kind = select("kind", Object.entries(pickConditionKinds), condition.kind);
  const season = number("season", condition.season ?? year, 2000, 2100); season.dataset.cond = "season";
  const player = select("playerId", [["", "Choose a player"], ...players], condition.playerId || "");
  const stat = select("stat", pickConditionStats(), condition.stat || "games");
  const value = number("value", condition.value, 0, 20000); value.dataset.cond = "value";
  const team = select("team", allTeams, condition.team || participants.find((id) => id !== fromTeamId) || fromTeamId);
  const op = select("op", [["gte", "at least"], ["lte", "at most"]], condition.op || "gte");
  const reach = select("reach", Object.entries(pickConditionReach).map(([k, v]) => [k, v.replace(/^./, (c) => c.toUpperCase())]), condition.reach || "playoffs");
  const outcome = select("outcome", [["round", "Becomes a different round if met"], ["return", `Goes back to ${fromTeamId} if met`], ["convey", `Only conveys if met (else back to ${fromTeamId})`]], condition.outcome || "round");
  const newRound = select("newRound", Array.from({ length: 7 }, (_, i) => [String(i + 1), `Round ${i + 1}`]), condition.newRound || Math.max(1, (pick?.round || 2) - 1));
  const text = Object.assign(document.createElement("input"), { type: "text", maxLength: 200, value: condition.text || "", placeholder: "e.g. plays 50% of offensive snaps" });
  text.dataset.cond = "text";
  const preview = document.createElement("p");
  preview.className = "trade-condition-preview";
  box.append(
    field("Based on", kind, "kind"), field("Season", season, "season"),
    field("Player", player, "player"), field("Stat", stat, "stat"), field("At least", value, "value"),
    field("Team", team, "team"), field("Wins", op, "op"), field("Must", reach, "reach"),
    field("Description", text, "text"), field("Outcome", outcome, "outcome"), field("New round", newRound, "newRound"), preview
  );
  updateConditionEditor(box, fromTeamId);
  return box;
}

function readConditionEditor(box) {
  const v = (name) => box.querySelector(`[data-cond="${name}"]`)?.value ?? "";
  const kind = v("kind");
  const c = { kind, season: Number(v("season")), outcome: v("outcome") };
  if (c.outcome === "round") c.newRound = Number(v("newRound"));
  const text = v("text").trim();
  if (text) c.text = text;
  if (kind === "player-stat") {
    const id = v("playerId");
    const option = box.querySelector('[data-cond="playerId"]').selectedOptions[0];
    if (id) { c.playerId = id; c.playerName = option.textContent.replace(/ \(.*$/, ""); }
    c.stat = v("stat");
    c.value = Number(v("value"));
  } else if (kind === "team-wins") {
    c.team = v("team"); c.op = v("op"); c.value = Number(v("value"));
  } else if (kind === "team-playoffs") {
    c.team = v("team"); c.reach = v("reach");
  }
  return c;
}

// Shows only the fields the chosen condition needs, and the rule in plain words.
function updateConditionEditor(box, fromTeamId) {
  const kind = box.querySelector('[data-cond="kind"]').value;
  const show = { player: kind === "player-stat", stat: kind === "player-stat", value: kind === "player-stat" || kind === "team-wins",
    team: kind === "team-wins" || kind === "team-playoffs", op: kind === "team-wins", reach: kind === "team-playoffs",
    newRound: box.querySelector('[data-cond="outcome"]').value === "round" };
  for (const [key, on] of Object.entries(show)) box.querySelector(`[data-cond-field="${key}"]`).hidden = !on;
  box.querySelector('[data-cond-field="value"] span').textContent = kind === "team-wins" ? "Wins" : "At least";
  box.querySelector('[data-cond-field="op"] span').textContent = "Wins needed";
  box.querySelector('[data-cond-field="text"] span').textContent = kind === "custom" ? "Condition" : "Notes (optional)";
  const c = { ...readConditionEditor(box), fromTeam: fromTeamId };
  const ok = validPickCondition(c);
  const preview = box.querySelector(".trade-condition-preview");
  preview.textContent = ok ? describePickCondition(c) + "." : kind === "player-stat" ? "Choose a player and a number to reach." : kind === "custom" ? "Describe the condition." : "Fill in the condition.";
  preview.classList.toggle("is-incomplete", !ok);
}

function tradeAssetEntries() {
    return Object.entries(tradeLines).flatMap(([fromTeamId, lines]) =>
      lines.map((line) => ({ ...line, fromTeamId }))
    );
  }

function updateTradeSummary() {
    const impactContainer = document.querySelector("#trade-impact");
    impactContainer.replaceChildren();
    const participants = tradeParticipants();
    const lines = tradeAssetEntries();
    const validLines = lines.filter((line) => line.assetKey && line.destinationId);
  const badCondition = lines.some((line) => line.condition && !validPickCondition(line.condition));
    const impacts = calculateTradeImpacts(officeData, validLines, participants);
    const year = currentLeagueYear();
    const heading = document.createElement("h4");
    heading.textContent = `${year} cap-space impact`;
    impactContainer.append(heading);
    for (const teamId of participants) {
      const team = nflTeams.find(({ id }) => id === teamId);
      const impact = impacts[teamId];
      const card = document.createElement("article");
      card.className = "trade-impact-card";
      const title = document.createElement("h5");
      title.textContent = `${team.name} (${team.id})`;
      const details = document.createElement("dl");
      for (const [label, value] of [
        ["Incoming cap (reduces room)", -impact.incoming],
        ["Outgoing cap (frees room)", impact.outgoing],
        ["Trade dead cap", -impact.deadCap],
        ["Net cap-space change", impact.net]
      ]) {
        const row = document.createElement("div");
        const term = document.createElement("dt");
        term.textContent = label;
        const amount = document.createElement("dd");
        amount.textContent = formatSignedCurrency(value);
        if (label === "Net cap-space change") amount.className = value > 0 ? "is-positive-savings" : value < 0 ? "is-negative-savings" : "";
        row.append(term, amount);
        details.append(row);
      }
      const remaining = document.createElement("p");
      remaining.className = "trade-projected-room";
      remaining.textContent = impact.remaining === null
        ? "Projected cap room: base cap not set"
        : `Projected cap room: ${formatSignedCurrency(impact.remaining + impact.net)}`;
      if (impact.remaining !== null && impact.remaining + impact.net < 0) remaining.classList.add("is-negative-room");
      if (impact.remaining !== null && impact.remaining + impact.net > 0) remaining.classList.add("is-positive-room");
      card.append(title, details, remaining);
      impactContainer.append(card);
    }
    const duplicateAsset = new Set();
    let hasDuplicate = false;
    for (const line of validLines) {
      const key = `${line.fromTeamId}:${line.assetKey}`;
      if (duplicateAsset.has(key)) hasDuplicate = true;
      duplicateAsset.add(key);
    }
    const execute = document.querySelector("#propose-trade");
    const validation = document.querySelector("#trade-validation");
    const invalid = validLines.length !== lines.length;
    execute.disabled = !tradesOpen(officeData) || participants.length < 2 || !validLines.length || invalid || hasDuplicate || badCondition || lines.length > 100;
    validation.textContent = participants.length < 2
      ? "Choose at least one partner team to start a trade."
      : lines.length > 100
        ? "A trade can include up to 100 assets."
        : hasDuplicate
          ? "Each player or draft pick can only appear once in a trade."
          : invalid
            ? "Choose an asset and destination for every trade row."
            : badCondition
              ? "Finish each pick condition (or remove it)."
              : "";
}

function renderDeadCapRows() {
  const year = activeSeason;
  // The first two salary sheets always have a dead-cap table; a later year shows one when it has dead cap
  // (void-year bonus from a free agent deal or restructure lands on the season after the player's last real year).
  const ledgerRecords = selectedTeamData().deadCap[year] || [];
  const tracked = deadCapSeasons.includes(year) || ledgerRecords.length > 0;
  // The dead-cap table shows only for the current league year and the next one. Any dead cap recorded for another
  // year still counts against that year's cap (the Dead Cap card on top shows its total).
  const tableYear = year === currentLeagueYear() || year === currentLeagueYear() + 1;
  document.querySelector("#dead-cap-panel").hidden = !(tracked && tableYear);
  document.querySelector("#dead-cap-card").hidden = !(tableYear || ledgerRecords.length > 0);
  const records = tracked ? ledgerRecords : [];
  const body = deadCapRows;
  body.replaceChildren();
  const emptyMessage = document.querySelector("#dead-cap-empty");
  emptyMessage.textContent = deadCapSeasons.includes(year)
    ? `No trade or release dead cap recorded for ${year}.`
    : `Dead-cap tracking is available for the ${deadCapSeasons.join(" and ")} salary tables.`;
  emptyMessage.hidden = records.length > 0;
  document.querySelector("#dead-cap-ledger-year").textContent = String(year);
  document.querySelector("#dead-cap-ledger-year-button")?.replaceChildren(String(year));
  for (const record of records) {
    const row = body.insertRow();
    row.dataset.deadCapId = record.id;
    const typeCell = row.insertCell();
    typeCell.textContent = record.transaction === "trade" ? "Trade" : record.transaction === "release" ? "Release" : record.transaction === "void" ? "Void year" : "Import";
    const playerCell = row.insertCell();
    playerCell.textContent = record.playerName;
    const positionCell = row.insertCell();
    positionCell.textContent = record.position || "—";
    const sourceCell = row.insertCell();
    sourceCell.textContent = String(record.transactionYear);
    const amountCell = row.insertCell();
    amountCell.className = "dead-cap-amount";
    amountCell.textContent = formatCurrency(record.amount);
    const dateCell = row.insertCell();
    dateCell.textContent = new Date(record.date).toLocaleDateString();
    const actionCell = row.insertCell();
    if (siteIsCommissioner()) actionCell.append(deleteButton(`Remove ${record.playerName}'s ${year} dead-cap record`));
  }
}

function importDeadCapPaste() {
  if (!siteIsCommissioner()) { workspaceStatus.textContent = "Only the commissioner can import dead cap."; return; }
  if (!deadCapSeasons.includes(activeSeason)) {
    workspaceStatus.textContent = `Dead-cap imports are available only for ${deadCapSeasons.join(" and ")}. Select one of those salary tabs first.`;
    return;
  }
  const lines = deadCapPasteInput.value.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim());
  if (!lines.length) {
    workspaceStatus.textContent = "Paste Player Name, Position, and Cap Hit rows before importing.";
    return;
  }
  const normalize = (value) => value.toLowerCase().replace(/^\uFEFF/, "").replace(/[^a-z0-9]/g, "");
  const firstCells = lines[0].split("\t");
  const headers = firstCells.map(normalize);
  const hasHeader = ["playername", "player", "name"].includes(headers[0]) &&
    ["position", "pos"].includes(headers[1]) && ["caphit", "deadcap"].includes(headers[2]);
  const columns = hasHeader ? {
    name: headers.findIndex((header) => ["playername", "player", "name"].includes(header)),
    position: headers.findIndex((header) => ["position", "pos"].includes(header)),
    amount: headers.findIndex((header) => ["caphit", "deadcap"].includes(header))
  } : { name: 0, position: 1, amount: 2 };
  const rows = [];
  const names = new Set();
  for (let index = hasHeader ? 1 : 0; index < lines.length; index += 1) {
    const cells = lines[index].split("\t");
    const lineNumber = index + 1;
    const playerName = (cells[columns.name] || "").trim();
    const position = (cells[columns.position] || "").trim().toUpperCase();
    if (!playerName || playerName.length > 70) {
      workspaceStatus.textContent = `Row ${lineNumber}: enter a player name up to 70 characters. No changes were made.`;
      return;
    }
    if (position.length > 8) {
      workspaceStatus.textContent = `Row ${lineNumber}: position must be 8 characters or fewer. No changes were made.`;
      return;
    }
    let amount;
    try {
      amount = parsePastedAmount(cells[columns.amount] || "", "baseSalary", lineNumber);
    } catch (error) {
      workspaceStatus.textContent = `${error.message} No changes were made.`;
      return;
    }
    const key = playerName.toLocaleLowerCase();
    if (names.has(key)) {
      workspaceStatus.textContent = `Row ${lineNumber}: "${playerName}" appears more than once in the pasted data. No changes were made.`;
      return;
    }
    names.add(key);
    rows.push({ playerName, position, amount });
  }
  if (!rows.length) {
    workspaceStatus.textContent = "No dead-cap rows found. Paste data and try again.";
    return;
  }
  const ledger = selectedTeamData().deadCap[activeSeason];
  if (ledger.length + rows.length > 5000) {
    workspaceStatus.textContent = "This import would exceed the 5,000-entry dead-cap limit. No changes were made.";
    return;
  }
  const date = new Date().toISOString();
  for (const row of rows) {
    ledger.push({
      id: globalThis.crypto?.randomUUID?.() || `dead-cap-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      playerName: row.playerName,
      position: row.position,
      transaction: "import",
      transactionYear: activeSeason,
      amount: row.amount,
      date
    });
  }
  deadCapPasteInput.value = "";
  renderFrontOffice();
  saveOfficeData(`Imported ${rows.length} dead-cap ${rows.length === 1 ? "row" : "rows"} for ${activeSeason}.`);
}

// "Closed" notes on the Trade Center and Extensions when the commissioner has switched them off (Admin).
function renderWindowNotes() {
  for (const [panelId, open, text] of [["trade-panel", tradesOpen(officeData), tradesClosedText], ["extend-panel", extensionsOpen(officeData), extensionsClosedText]]) {
    const panel = document.getElementById(panelId);
    if (!panel) continue;
    let note = panel.querySelector(".window-closed-note");
    if (!note) {
      note = document.createElement("p");
      note.className = "window-closed-note";
      note.setAttribute("role", "note");
      panel.querySelector(".panel-heading")?.after(note);
    }
    note.textContent = text;
    note.hidden = open;
    panel.classList.toggle("is-window-closed", !open);
  }
}

function renderFrontOffice() {
  document.body.classList.toggle("site-view-only", !siteMayEditPage());
  const several = document.querySelector("#release-several");
  if (several) several.hidden = !siteMayEditPage() || !storageIsAvailable || activeSeason !== currentLeagueYear();
  renderWindowNotes();
  renderSeasonTabs();
  renderSalaryRows();
  renderDeadCapRows();
  renderPickRows();
  updateCapOverview();
  renderTradePanel();
  renderTradeOffers();
}

function addTradeAssetRow(teamId) {
  readTradeLines();
  const participants = tradeParticipants();
  const destinationId = participants.find((id) => id !== teamId) || "";
  tradeLines[teamId] ||= [];
  tradeLines[teamId].push({
    id: `trade-line-${++tradeLineCounter}`,
    assetKey: "",
    destinationId
  });
  renderTradePanel();
  document.querySelector(`#trade-team-sections [data-team-id="${teamId}"] .trade-asset-row:last-of-type [data-trade-asset]`)?.focus();
}

function proposeTrade() {
  if (!tradesOpen(officeData)) { workspaceStatus.textContent = `${tradesClosedText} The trade was not proposed.`; return; }
  readTradeLines();
  const participants = tradeParticipants();
  const lines = tradeAssetEntries().map(({ fromTeamId, destinationId, assetKey, condition }) =>
    ({ fromTeamId, destinationId, assetKey, ...(condition && assetKey.startsWith("pick:") ? { condition } : {}) }));
  const check = validateTradeAssets(officeData, lines, participants);
  if (check.error) {
    workspaceStatus.textContent = `${check.error} The trade was not proposed.`;
    return;
  }
  if (officeData.pendingTrades.length >= 2000) {
    workspaceStatus.textContent = "The trade log has reached its 2,000-trade limit. The trade was not proposed.";
    return;
  }
  officeData.pendingTrades.push({
    id: newRecordId("trade"),
    status: "awaiting-teams",
    proposedBy: activeTeamId,
    participants,
    acceptedBy: [activeTeamId],
    lines,
    createdAt: new Date().toISOString()
  });
  const partners = participants.filter((id) => id !== activeTeamId).map(teamName).join(" and ");
  tradeLines = {};
  tradePartnerIds = ["", ""];
  renderFrontOffice();
  saveOfficeData(`Trade proposed to ${partners}. Once every team accepts, it goes to the commissioner for approval.`);
}

function respondToTrade(tradeId, action) {
  const trade = officeData.pendingTrades.find(({ id }) => id === tradeId);
  if (!trade || !trade.participants.includes(activeTeamId)) return;
  const now = new Date().toISOString();
  if (action === "accept") {
    if (trade.status !== "awaiting-teams" || trade.acceptedBy.includes(activeTeamId)) return;
    if (!tradesOpen(officeData)) { workspaceStatus.textContent = `${tradesClosedText} You can still decline.`; return; }
    const check = validateTradeAssets(officeData, trade.lines, trade.participants);
    if (check.error) {
      workspaceStatus.textContent = `${check.error} This trade can no longer be accepted; decline it instead.`;
      return;
    }
    trade.acceptedBy.push(activeTeamId);
    if (trade.participants.every((id) => trade.acceptedBy.includes(id))) trade.status = "awaiting-admin";
    renderFrontOffice();
    saveOfficeData(trade.status === "awaiting-admin"
      ? "Trade accepted. All teams have agreed, so it is now waiting for commissioner approval."
      : "Trade accepted. Waiting on the other partner team.");
  } else if (action === "decline") {
    if (trade.status !== "awaiting-teams" || trade.acceptedBy.includes(activeTeamId)) return;
    Object.assign(trade, { status: "declined", resolvedAt: now, note: `Declined by ${teamName(activeTeamId)}.` });
    renderFrontOffice();
    saveOfficeData("Trade declined.");
  } else if (action === "withdraw") {
    if (trade.proposedBy !== activeTeamId || !["awaiting-teams", "awaiting-admin"].includes(trade.status)) return;
    Object.assign(trade, { status: "withdrawn", resolvedAt: now, note: `Withdrawn by ${teamName(activeTeamId)}.` });
    renderFrontOffice();
    saveOfficeData("Trade proposal withdrawn.");
  }
}

function renderTradeOffers() {
  const container = document.querySelector("#trade-offers");
  container.replaceChildren();
  const isOpen = (trade) => ["awaiting-teams", "awaiting-admin"].includes(trade.status);
  const needsMe = (trade) => trade.status === "awaiting-teams" && !trade.acceptedBy.includes(activeTeamId);
  const mine = officeData.pendingTrades.filter((trade) => trade.participants.includes(activeTeamId));
  const open = mine.filter(isOpen)
    .sort((a, b) => Number(needsMe(b)) - Number(needsMe(a)) || b.createdAt.localeCompare(a.createdAt));
  const recent = mine.filter((trade) => !isOpen(trade))
    .sort((a, b) => (b.resolvedAt || b.createdAt).localeCompare(a.resolvedAt || a.createdAt)).slice(0, 5);
  const heading = document.createElement("h4");
  heading.className = "trade-offers-heading";
  heading.textContent = "Pending trades";
  container.append(heading);
  if (!open.length) {
    const empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = "No pending trades involve this team.";
    container.append(empty);
  }
  for (const trade of open) {
    const card = buildTradeCard(officeData, trade);
    const actions = card.querySelector(".trade-offer-actions");
    if (needsMe(trade)) {
      actions.append(tradeActionButton("Accept trade", "accept", true), tradeActionButton("Decline", "decline"));
    }
    if (trade.proposedBy === activeTeamId) actions.append(tradeActionButton("Withdraw proposal", "withdraw"));
    container.append(card);
  }
  if (recent.length) {
    const recentHeading = document.createElement("h4");
    recentHeading.className = "trade-offers-heading";
    recentHeading.textContent = "Recent trade decisions";
    container.append(recentHeading);
    for (const trade of recent) container.append(buildTradeCard(officeData, trade));
  }
}

document.querySelector("#trade-partner-one").addEventListener("change", (event) => {
  readTradeLines();
  tradePartnerIds[0] = event.currentTarget.value;
  if (tradePartnerIds[0] && tradePartnerIds[0] === tradePartnerIds[1]) tradePartnerIds[1] = "";
  const activeParticipants = tradeParticipants();
  tradeLines = Object.fromEntries(Object.entries(tradeLines).filter(([teamId]) => activeParticipants.includes(teamId)));
  renderTradePanel();
});

document.querySelector("#trade-partner-two").addEventListener("change", (event) => {
  readTradeLines();
  tradePartnerIds[1] = event.currentTarget.value;
  if (tradePartnerIds[1] && tradePartnerIds[1] === tradePartnerIds[0]) tradePartnerIds[1] = "";
  const activeParticipants = tradeParticipants();
  tradeLines = Object.fromEntries(Object.entries(tradeLines).filter(([teamId]) => activeParticipants.includes(teamId)));
  renderTradePanel();
});

document.querySelector("#trade-team-sections").addEventListener("change", (event) => {
  if (event.target.matches("[data-trade-asset]")) { readTradeLines(); renderTradePanel(); return; } // picks get a condition button
  const condBox = event.target.closest(".trade-condition");
  if (condBox) {
    updateConditionEditor(condBox, condBox.closest(".trade-team-section").dataset.teamId);
    readTradeLines();
    updateTradeSummary();
    return;
  }
  if (!event.target.matches("[data-trade-destination]")) return;
  readTradeLines();
  updateTradeSummary();
});
document.querySelector("#trade-team-sections").addEventListener("input", (event) => {
  const condBox = event.target.closest(".trade-condition");
  if (!condBox) return;
  updateConditionEditor(condBox, condBox.closest(".trade-team-section").dataset.teamId);
  readTradeLines();
  updateTradeSummary();
});

document.querySelector("#trade-team-sections").addEventListener("click", (event) => {
  const addButton = event.target.closest(".trade-add-asset");
  if (addButton) {
    addTradeAssetRow(addButton.dataset.teamId);
    return;
  }
  const condToggle = event.target.closest("[data-condition-toggle]");
  if (condToggle) {
    readTradeLines();
    const row = condToggle.closest(".trade-asset-row");
    const line = tradeLines[row.closest(".trade-team-section").dataset.teamId].find((l) => l.id === row.dataset.lineId);
    if (line.condition) delete line.condition;
    else {
      const pick = officeData.picks.find(({ id }) => `pick:${id}` === line.assetKey);
      line.condition = { kind: "player-stat", season: currentLeagueYear(), outcome: "round", newRound: Math.max(1, (pick?.round || 2) - 1), stat: "games" };
    }
    renderTradePanel();
    return;
  }
  const removeButton = event.target.closest(".row-delete");
  const row = removeButton?.closest(".trade-asset-row");
  if (!row) return;
  readTradeLines();
  const section = row.closest(".trade-team-section");
  tradeLines[section.dataset.teamId] = tradeLines[section.dataset.teamId]
    .filter((line) => line.id !== row.dataset.lineId);
  renderTradePanel();
});

document.querySelector("#propose-trade").addEventListener("click", proposeTrade);

document.querySelector("#trade-offers").addEventListener("click", (event) => {
  const button = event.target.closest("[data-trade-action]");
  const card = button?.closest("[data-trade-id]");
  if (card) respondToTrade(card.dataset.tradeId, button.dataset.tradeAction);
});

document.querySelector("#import-dead-cap-paste")?.addEventListener("click", importDeadCapPaste);

deadCapRows.addEventListener("click", (event) => {
  const button = event.target.closest(".row-delete");
  const row = button?.closest("[data-dead-cap-id]");
  if (!row) return;
  if (!siteIsCommissioner()) { workspaceStatus.textContent = "Only the commissioner can remove dead-cap records."; return; }
  const ledger = selectedTeamData().deadCap[activeSeason];
  const recordIndex = ledger.findIndex(({ id }) => id === row.dataset.deadCapId);
  if (recordIndex === -1) return;
  const [removedRecord] = ledger.splice(recordIndex, 1);
  renderFrontOffice();
  saveOfficeData(`${removedRecord.playerName}'s ${activeSeason} dead-cap record removed.`);
});

try {
  const savedData = localStorage.getItem(officeStorageKey);
  if (savedData) {
    officeData = loadStoredOfficeData(JSON.parse(savedData));
    officeData.selectedTeam = activeTeamId;
    if (siteMayEditPage() && !siteHosted()) localStorage.setItem(officeStorageKey, JSON.stringify(officeData)); // shared league: don't save just for opening a page
  }
} catch (error) {
  storageIsAvailable = false;
  storageNotice.textContent = error instanceof SyntaxError
    ? "Saved front-office data could not be read. Your current browser data has not been overwritten; import a backup or reset local data to start fresh."
    : `${error.message || "Browser storage is unavailable."} Changes will not persist after you close this page.`;
}

const currentTeam = selectedTeam();
document.title = `${currentTeam.name} Salary Sheet — Nothing But NFL`;
{
  // GM(s) sit in the Team Salary Sheet card (the old page header was removed).
  const managers = teamManagers(officeData, currentTeam.id);
  const gmBox = document.querySelector("#team-page-gm");
  if (gmBox && managers.length) {
    const gm = document.createElement("a");
    gm.className = "team-gm-link";
    gm.href = "members.html";
    // Staff by role, in the Members page's order (Owner, General Manager, Coach, Consultant…).
    const rank = (m) => { const i = memberRoles.indexOf(m.role); return i === -1 ? memberRoles.length : i; };
    const byRole = new Map();
    for (const m of [...managers].sort((a, b) => rank(a) - rank(b))) {
      const role = memberRoleText(m) || "General Manager";
      byRole.set(role, [...(byRole.get(role) || []), m.name]);
    }
    gm.textContent = [...byRole].map(([role, names]) => `${role} ${names.join(" & ")}`).join(" · ");
    gmBox.append(gm);
  }
}
document.querySelector("#team-heading-name").textContent = currentTeam.name;
document.querySelector("#selected-team-name").textContent = currentTeam.name;
// Team colors on the salary sheet header.
{
  const colors = typeof teamThemePalettes !== "undefined" ? teamThemePalettes[currentTeam.id] : null;
  const bar = document.querySelector(".workspace-toolbar");
  if (colors && bar) { bar.classList.add("has-team-colors"); bar.style.setProperty("--team-base", colors[0]); bar.style.setProperty("--team-accent", colors[1]); }
}
document.querySelector("#release-several")?.addEventListener("click", releaseSeveral);
// "Edit roster" shows the add-player form and the spreadsheet paste.
{
  const toggle = document.querySelector("#roster-edit-toggle");
  const editor = document.querySelector("#roster-editor");
  // Adding players and importing rows (both set contract values) is for the Commissioner and Co-Commissioner.
  if (!siteIsCommissioner()) {
    toggle?.remove();
    editor?.remove();
    document.querySelector(".dead-cap-import-panel")?.remove();
  }
  toggle?.addEventListener("click", () => {
    editor.hidden = !editor.hidden;
    toggle.setAttribute("aria-expanded", String(!editor.hidden));
    toggle.classList.toggle("is-active", !editor.hidden);
    toggle.firstChild.textContent = editor.hidden ? "Edit roster " : "Done editing ";
    toggle.lastElementChild.textContent = editor.hidden ? "+" : "✓";
    if (!editor.hidden) editor.querySelector("input[name=name]")?.focus();
  });
}
// Phones: each salary row shows name, position and cap hit; tap ▾ for the rest.
document.querySelector("#salary-rows")?.addEventListener("click", (event) => {
  const button = event.target.closest(".salary-expand");
  if (!button) return;
  const row = button.closest("tr");
  row.classList.toggle("is-open");
  button.setAttribute("aria-expanded", String(row.classList.contains("is-open")));
  button.textContent = row.classList.contains("is-open") ? "▴" : "▾";
});
const teamLogo = document.querySelector("#team-page-logo");
teamLogo.src = `https://a.espncdn.com/i/teamlogos/nfl/500/${currentTeam.logo}.png`;
teamLogo.alt = `${currentTeam.name} logo`;
teamLogo.addEventListener("error", () => {
  teamLogo.hidden = true;
  const fallback = document.querySelector("#team-page-fallback");
  fallback.textContent = currentTeam.id;
  fallback.hidden = false;
}, { once: true });

document.querySelector("#cap-adjustment").addEventListener("change", (event) => {
  const input = event.currentTarget;
  if (!siteIsCommissioner()) {
    input.value = formatCurrency(selectedTeamData().seasons[activeSeason].manualAdjustment);
    workspaceStatus.textContent = "Only the commissioner can change the manual adjustment.";
    return;
  }
  const value = parseCurrencyInput(input);
  if (value === null) {
    input.setCustomValidity("Enter a whole dollar amount, such as $1,000,000 or -$1,000,000.");
    input.reportValidity();
    input.setCustomValidity("");
    input.value = formatCurrency(selectedTeamData().seasons[activeSeason].manualAdjustment);
    return;
  }
  selectedTeamData().seasons[activeSeason].manualAdjustment = value;
  input.value = formatCurrency(value);
  updateCapOverview();
  updateComputedCells();
  updateTradeSummary();
  saveOfficeData(`${currentTeam.name} ${activeSeason} manual cap adjustment updated.`);
});

document.querySelector("#add-player-form")?.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!siteIsCommissioner()) { workspaceStatus.textContent = "Only the commissioner can add players to a salary sheet."; return; }
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const values = new FormData(form);
  const player = {
    id: globalThis.crypto?.randomUUID?.() || `entry-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    name: values.get("name").trim(),
    activeSeasons: [activeSeason],
    seasons: Object.fromEntries(seasons.map((year) => [year, year === activeSeason
      ? emptySeasonData(values.get("position").trim().toUpperCase(), values.get("rosterType").trim())
      : emptySeasonData()]))
  };
  if (!player.name || !values.get("position").trim() || !values.get("rosterType").trim()) return;
  selectedTeamData().roster.push(player);
  form.reset();
  renderFrontOffice();
  saveOfficeData(`${player.name} added to the ${currentTeam.name} roster.`);
});

document.querySelector("#import-salary-paste")?.addEventListener("click", importSalaryPaste);

salaryRows.addEventListener("click", async (event) => {
  const elevated = event.target.closest('[data-action="remove-elevation"]');
  const elevatedRow = elevated?.closest("[data-player-id]");
  const elevatedPlayer = elevatedRow && selectedTeamData().roster.find(({ id }) => id === elevatedRow.dataset.playerId);
  if (elevatedPlayer) { runPlayerMenuAction("ps-elevate", elevatedPlayer); return; }
  const fifth = event.target.closest('[data-action="remove-5yo"]');
  const fifthRow = fifth?.closest("[data-player-id]");
  const fifthPlayer = fifthRow && selectedTeamData().roster.find(({ id }) => id === fifthRow.dataset.playerId);
  if (fifthPlayer) {
    const ok = await confirmAction(`Remove the 5th-year option tag from ${fifthPlayer.name}'s ${activeSeason} season?`, { confirmLabel: "Remove tag" });
    if (!ok) return;
    delete seasonEntry(fifthPlayer, activeSeason).fifthYearOption;
    renderSalaryRows();
    saveOfficeData(`${fifthPlayer.name}'s ${activeSeason} season is no longer marked as a 5th-year option.`);
    return;
  }
  const badge = event.target.closest('[data-action="remove-vmb"]');
  const row = badge?.closest("[data-player-id]");
  const player = row && selectedTeamData().roster.find(({ id }) => id === row.dataset.playerId);
  if (!player) return;
  const entry = seasonEntry(player, activeSeason);
  const ok = await confirmAction(`Remove the Veteran Minimum Benefit from ${player.name}'s ${activeSeason} season? His cap hit will use his ${formatCurrency(entry.baseSalary)} base salary again.`, { confirmLabel: "Remove VMB" });
  if (!ok) return;
  delete entry.vmbCapBase;
  renderSalaryRows();
  updateCapOverview();
  updateTradeSummary();
  saveOfficeData(`${player.name}'s ${activeSeason} cap hit now uses his base salary (no longer Veteran Minimum Benefit).`);
});

salaryRows.addEventListener("change", (event) => {
  const input = event.target.closest("[data-field]");
  const row = input?.closest("[data-player-id]");
  if (!input || !row) return;
  const player = selectedTeamData().roster.find(({ id }) => id === row.dataset.playerId);
  if (!player) return;
  const field = input.dataset.field;
  if (field === "yearsRemaining") return;
  if (contractFields.some(([f, , kind]) => f === field && kind !== "computed") && !siteIsCommissioner()) {
    workspaceStatus.textContent = "Only the commissioner can edit contract values.";
    renderSalaryRows();
    return;
  }
  if (field === "name" || field === "position" || field === "rosterType") {
    const value = input.value.trim();
    const maxLength = field === "name" ? 70 : field === "position" ? 8 : 30;
    if (!value || value.length > maxLength) {
      input.reportValidity();
      renderSalaryRows();
      return;
    }
    const wasPs = isPracticeSquad(seasonEntry(player, activeSeason));
    if (field === "rosterType" && !wasPs && isPracticeSquad({ rosterType: value })) {
      const locked = psProtectionBlock(officeData, player, activeSeason);
      if (locked) { workspaceStatus.textContent = locked; renderSalaryRows(); return; }
    }
    if (field === "name") player.name = value;
    else seasonEntry(player, activeSeason)[field] = field === "position" ? value.toUpperCase() : value;
    // Typing "Practice Squad" (or "Active") in Roster Type moves him between the two sections.
    if (field === "rosterType" && wasPs !== isPracticeSquad(seasonEntry(player, activeSeason))) {
      delete seasonEntry(player, activeSeason).psElevated;
      applyRosterTypeTags(player, activeSeason);
      renderSalaryRows();
      updateCapOverview();
      if (typeof renderDepthChart === "function") renderDepthChart();
      saveOfficeData(`${player.name} ${wasPs ? "moved to the active roster" : "moved to the practice squad"} for ${activeSeason}.`);
      return;
    }
    // Roster-type tags: "VMB"/"Vet Ben" marks a Veteran Minimum Benefit season and "5YO"/"5th Year Option" a 5th-year option.
    // The tag text is taken out of the roster type and shown as a badge instead (click the badge to remove it).
    if (field === "rosterType") {
      const message = applyRosterTypeTags(player, activeSeason);
      if (message) {
        renderSalaryRows();
        updateCapOverview();
        updateTradeSummary();
        saveOfficeData(message);
        return;
      }
    }
  } else {
    const min = field.endsWith("NetSavings") ? -999999999 : 0;
    const value = input.dataset.currency === "true" ? parseCurrencyInput(input) : input.valueAsNumber;
    if (value === null || !input.validity.valid ||
        !isIntegerInRange(value, min, field === "yearsRemaining" ? 8 : 999999999)) {
      input.setCustomValidity(input.dataset.currency === "true"
        ? "Enter a whole dollar amount, such as $1,000,000."
        : "");
      input.reportValidity();
      input.setCustomValidity("");
      renderSalaryRows();
      return;
    }
    seasonEntry(player, activeSeason)[field] = value;
    if (input.dataset.currency === "true") {
      input.value = input.dataset.signedDisplay === "true" ? formatSignedCurrency(value) : formatCurrency(value);
    }
    if (field === "tradeNetSavings" || field === "releaseNetSavings") {
      updateSavingsAppearance(input.closest("td"), value);
    }
  }
  updateCapOverview();
  updateComputedCells();
  updateTradeSummary();
  saveOfficeData(`${player.name}'s ${field} updated for ${activeSeason}.`);
});

salaryRows.addEventListener("focusin", (event) => {
  const input = event.target.closest("[data-currency='true']");
  if (input) input.value = input.value.replace(/[$,\s]/g, "");
});

salaryRows.addEventListener("focusout", (event) => {
  const input = event.target.closest("[data-currency='true']");
  const value = input && parseCurrencyInput(input);
  if (input && value !== null) {
    input.value = input.dataset.signedDisplay === "true" ? formatSignedCurrency(value) : formatCurrency(value);
  }
});

document.querySelector("#cap-adjustment").addEventListener("focus", (event) => {
  event.currentTarget.value = event.currentTarget.value.replace(/[$,\s]/g, "");
});

document.querySelector("#cap-adjustment").addEventListener("blur", (event) => {
  const input = event.currentTarget;
  const value = parseCurrencyInput(input);
  if (value !== null) input.value = formatCurrency(value);
});

// ---- Player cog menu (salary sheet): Release, Offer Extension, Restructure Contract, Add To Trade Block, Trade Player ----
function closePlayerMenu(focusCog = false) {
  const menu = document.querySelector("#player-menu");
  if (!menu) return;
  const cog = document.querySelector(`.player-cog[aria-expanded="true"]`);
  cog?.setAttribute("aria-expanded", "false");
  menu.remove();
  if (focusCog) cog?.focus();
}

function placePlayerMenu() {
  const menu = document.querySelector("#player-menu");
  const cog = document.querySelector(`.player-cog[aria-expanded="true"]`);
  if (!menu || !cog) return;
  const rect = cog.getBoundingClientRect();
  const height = menu.offsetHeight, width = menu.offsetWidth;
  const below = rect.bottom + 6 + height <= window.innerHeight;
  menu.style.top = `${below ? rect.bottom + 6 : Math.max(8, rect.top - 6 - height)}px`;
  menu.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))}px`;
}

function openPlayerMenu(cog, player) {
  closePlayerMenu();
  const year = currentLeagueYear();
  const thisYear = activeSeason === year;
  const menu = document.createElement("div");
  menu.id = "player-menu";
  menu.className = "player-menu";
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", `Actions for ${player.name}`);
  const title = document.createElement("p");
  title.className = "player-menu-title";
  title.textContent = player.name;
  menu.append(title);
  const add = (action, label, problem = "", danger = false) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = `player-menu-item${danger ? " is-danger" : ""}`;
    item.setAttribute("role", "menuitem");
    item.dataset.menuAction = action;
    item.textContent = label;
    if (problem) { item.disabled = true; item.title = problem; item.append(Object.assign(document.createElement("small"), { textContent: problem })); }
    menu.append(item);
  };
  const onCurrent = isPlayerOnSeason(player, year);
  const notCurrent = thisYear ? "" : `Open the ${year} sheet to do this.`;
  add("release", releaseVerb(player), !storageIsAvailable ? "Saving is unavailable." : notCurrent || (!onCurrent ? `Not on the ${year} sheet.` : ""), true);
  if (onCurrent && isExtensionEligible(player)) add("extend", "Offer Extension", storageIsAvailable ? "" : "Saving is unavailable.");
  add("restructure", "Restructure Contract", onCurrent ? "" : `Not on the ${year} sheet.`);
  const blockProblem = typeof tbkProblem === "function" ? tbkProblem(player) : "";
  add("trade-block", (officeData.tradeBlock || []).some((e) => e.playerId === player.id && e.teamId === activeTeamId) ? "On the Trade Block ✓" : "Add To Trade Block",
    !storageIsAvailable ? "Saving is unavailable." : blockProblem.replace(/^.*already on the trade block\.$/, "Already listed."));
  add("trade", "Trade Player", onCurrent ? "" : `Not on the ${year} sheet.`);
  // Injured Reserve: once he's eligible to come back, his team designates him to return; the commissioner approves.
  const injury = injuryForPlayer(officeData, player, activeTeamId);
  // On the injury report but not on IR: the team can place him on Injured Reserve (off the 53 during the season).
  if (injury && !injury.ir) add("ir-place", "Place On Injured Reserve", storageIsAvailable ? "" : "Saving is unavailable.");
  if (injury?.ir) {
    if (injury.returnRequest) add("ir-return-cancel", "Cancel Return Designation", storageIsAvailable ? "" : "Saving is unavailable.");
    else {
      const left = injuryWeeksLeft(officeData, injury);
      add("ir-return", "Designate To Return From IR", !storageIsAvailable ? "Saving is unavailable." : injuryReturnEligible(officeData, injury) ? "" : `Not eligible yet: ${left} week${left === 1 ? "" : "s"} left.`);
    }
  }
  // Practice squad moves apply to the season on screen.
  const entry = isPlayerOnSeason(player, activeSeason) ? seasonEntry(player, activeSeason) : null;
  const noSave = storageIsAvailable ? "" : "Saving is unavailable.";
  if (entry && isPracticeSquad(entry)) {
    add("ps-promote", "Sign To Active Roster", noSave);
    // Reserve/future: after the regular season, a 1-year deal for next year at his minimum (only on this year's sheet).
    if (reserveFutureSigned(player, activeSeason)) add("reserve-future", `Reserve/Future Signed (${activeSeason + 1}) ✓`, `On a ${activeSeason + 1} reserve/future contract.`);
    else add("reserve-future", "Sign Reserve/Future Contract", noSave || notCurrent || reserveFutureProblem(officeData, activeTeamId, player, activeSeason));
    // No game-day elevations: Madden can't elevate a practice squad player without cutting someone, so a player only
    // comes up by being signed to the active roster. One elevated before this rule can still be sent back.
    if (isPsElevated(entry)) add("ps-elevate", "Remove Game-Day Elevation", noSave);
  } else if (entry) {
    const { practiceSquad } = rosterCounts(activeTeamId, activeSeason);
    add("ps-move", `${releaseVerb(player)} To Practice Squad`, noSave || notCurrent || (practiceSquad >= practiceSquadLimit + 1 ? `The practice squad is full (${practiceSquad}).` : ""));
    if (isOnCel(entry)) add("cel-remove", "Remove From CEL (Commissioner)", noSave, true);
    else add("cel", "Place On Commissioner's Exempt List", noSave || celProblem(officeData, activeTeamId, player, activeSeason));
  }
  // Admins only: he went back to college. Dead cap is just his signing bonus; he's taken out of the league entirely.
  if (siteIsCommissioner() && onCurrent) add("school", "Waive: Returned To School (Admin)", noSave || notCurrent, true);
  menu.addEventListener("click", (event) => {
    const item = event.target.closest("[data-menu-action]");
    if (!item || item.disabled) return;
    closePlayerMenu();
    runPlayerMenuAction(item.dataset.menuAction, player);
  });
  menu.addEventListener("keydown", (event) => {
    const items = [...menu.querySelectorAll(".player-menu-item:not(:disabled)")];
    const index = items.indexOf(document.activeElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      items[(index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
    } else if (event.key === "Escape") { event.preventDefault(); closePlayerMenu(true); }
    else if (event.key === "Tab") closePlayerMenu();
  });
  document.body.append(menu);
  cog.setAttribute("aria-expanded", "true");
  placePlayerMenu();
  menu.querySelector(".player-menu-item:not(:disabled)")?.focus();
}

// Promotion: he signs a 1-year minimum deal for his years of experience, prorated to the regular-season weeks left
// (counting the current week). Practice squad pay he's already earned (weeks served × weekly rate) stays on the cap.
async function promoteFromPracticeSquad(player) {
  const year = activeSeason;
  const entry = seasonEntry(player, year);
  // There has to be room on the active roster first: with it full, the team releases or waives someone, then signs him.
  const limit = activeRosterLimitFor(officeData, year);
  const before = rosterCounts(activeTeamId, year).active;
  if (before >= limit) {
    workspaceStatus.textContent = `The active roster is full (${before} / ${limit}). Release or waive a player first to make room, then sign ${player.name} from the practice squad.`;
    await confirmAction(`The ${year} active roster is full (${before} / ${limit}). To sign ${player.name} from the practice squad, release or waive a player first to make room.`, { confirmLabel: "OK", cancelLabel: "Close" });
    return;
  }
  const contract = psActiveContract(officeData, player, entry, year);
  if (contract.amount === null) {
    // The minimum isn't set: say so in a dialog (the status line is easy to miss) and offer to sign at $0.
    const anyway = await confirmAction(`${player.name} can't be put on a minimum deal yet: the ${year} minimum salary for ${minimumTierLabel(contract.tier)} of experience isn't set. ` +
      `Set it on Admin › League Cap Directory, then sign him again, or sign him now at a $0 salary and fix his base salary on the sheet.`,
      { confirmLabel: "Sign at $0", cancelLabel: "Cancel" });
    if (!anyway) { workspaceStatus.textContent = `${player.name} wasn't signed to the active roster. Set the ${year} minimum for ${minimumTierLabel(contract.tier)} on Admin › League Cap Directory.`; return; }
  }
  const { earned, served, math } = contract;
  const ok = contract.amount === null || await confirmAction(`Sign ${player.name} to the active roster? He signs a 1-year minimum deal: ${math}.` +
    (earned ? ` His ${formatCurrency(earned)} of practice squad pay already earned (${served} week${served === 1 ? "" : "s"} × ${formatCurrency(entry.psWeekly)}) stays on the cap, for a ${year} cap hit of ${formatCurrency(contract.prorated + earned)}.` : ""),
    { confirmLabel: `Sign ${player.name}` });
  if (!ok) return;
  // An open offer from another team is settled by this: it counts as a match.
  const offer = pendingPsOffers(officeData, activeTeamId).find((o) => o.playerId === player.id && o.fromTeam === activeTeamId);
  if (offer) { const message = matchPsOffer(officeData, offer); renderFrontOffice(); saveOfficeData(message); return; }
  applyActiveMinimum(player, entry, year, contract);
  const { active } = rosterCounts(activeTeamId, year);
  logTransaction(officeData, { type: "signing", teams: [activeTeamId], player: player.name, auto: true,
    details: `${player.name}${entry.position ? ` (${entry.position})` : ""} signed from the practice squad to the active roster: 1-year minimum, ${math}.` +
      (earned ? ` Plus ${formatCurrency(earned)} practice squad pay already earned.` : "") });
  renderSalaryRows();
  updateCapOverview();
  if (typeof renderDepthChart === "function") renderDepthChart();
  saveOfficeData(`${player.name} signed to the ${year} active roster on a 1-year minimum: ${formatCurrency(contract.prorated + earned)} cap hit (${active} / ${limit}).`);
}

async function signReserveFutureContract(player) {
  const year = activeSeason;
  const problem = reserveFutureProblem(officeData, activeTeamId, player, year);
  if (problem) { workspaceStatus.textContent = problem; return; }
  const terms = reserveFutureTerms(officeData, player, year);
  if (terms.error) { await confirmAction(terms.error, { confirmLabel: "OK", cancelLabel: "Close" }); workspaceStatus.textContent = terms.error; return; }
  const ok = await confirmAction(`Sign ${player.name} to a reserve/future contract? He signs a 1-year deal for ${year + 1} at the minimum for ${minimumTierLabel(terms.tier)} ` +
    `(${formatCurrency(terms.amount)}), with no signing bonus and nothing guaranteed. He stays on your ${year} practice squad (not on the 53) and other teams can't sign him away.`,
    { confirmLabel: "Sign reserve/future" });
  if (!ok) return;
  const result = signReserveFuture(officeData, activeTeamId, player, year);
  if (result.error) { workspaceStatus.textContent = result.error; return; }
  renderSalaryRows();
  updateCapOverview();
  saveOfficeData(`${player.name} is signed to a ${result.year} reserve/future contract: 1 year, ${formatCurrency(result.amount)}.`);
}

async function placePlayerOnCel(player) {
  const year = activeSeason;
  const locked = psProtectionBlock(officeData, player, year);
  if (locked) { workspaceStatus.textContent = locked; return; }
  const ok = await confirmAction(`Place ${player.name} on the Commissioner's Exempt List for ${year}? He keeps his contract and cap hit but stops counting toward the ${activeRosterLimit}-man active roster. This can't be undone: he stays on the CEL until the next league year starts.`,
    { confirmLabel: "Place on CEL", danger: true });
  if (!ok) return;
  const result = placeOnCel(officeData, activeTeamId, player, year);
  if (result.error) { workspaceStatus.textContent = result.error; return; }
  renderSalaryRows();
  updateCapOverview();
  if (typeof renderDepthChart === "function") renderDepthChart();
  saveOfficeData(`${player.name} is on the Commissioner's Exempt List for ${year} (${result.cel} of ${celLimit} spots used). He no longer counts toward the active roster.`);
}

// Commissioner only (teams can't undo a CEL placement): the confirm says so.
async function removePlayerFromCel(player) {
  const year = activeSeason;
  const ok = await confirmAction(`Commissioner only: remove ${player.name} from the Commissioner's Exempt List for ${year}? Teams can't take players off the CEL. He'll count toward the active roster again.`,
    { confirmLabel: "Remove from CEL", danger: true });
  if (!ok) return;
  const result = removeFromCel(officeData, activeTeamId, player, year);
  if (result.error) { workspaceStatus.textContent = result.error; return; }
  renderSalaryRows();
  updateCapOverview();
  if (typeof renderDepthChart === "function") renderDepthChart();
  saveOfficeData(`${player.name} was removed from the Commissioner's Exempt List and counts toward the active roster again.`);
}

async function designateIrReturn(player, cancel = false) {
  const injury = injuryForPlayer(officeData, player, activeTeamId);
  if (!injury?.ir) { workspaceStatus.textContent = `${player.name} isn't on Injured Reserve.`; return; }
  if (cancel) {
    delete injury.returnRequest;
    logInjury(officeData, "updated", injury, "Return designation canceled by the team");
    renderFrontOffice();
    saveOfficeData(`${player.name}'s return designation was canceled. He stays on Injured Reserve.`);
    return;
  }
  if (!injuryReturnEligible(officeData, injury)) { workspaceStatus.textContent = `${player.name} isn't eligible to return yet.`; return; }
  if (!await confirmAction(`Designate ${player.name} to return from Injured Reserve? The commissioner reviews it; once approved he's off the injury report and counts on the 53 again.`,
    { confirmLabel: "Designate to return" })) return;
  injury.returnRequest = { at: new Date().toISOString(), by: String(siteMe().name || activeTeamId).slice(0, 70) };
  injury.updatedAt = injury.returnRequest.at;
  logInjury(officeData, "updated", injury, "Designated to return from IR by the team");
  renderFrontOffice();
  saveOfficeData(`${player.name} is designated to return from IR. It's waiting for the commissioner's approval.`);
}

// The team places an injured player on Injured Reserve (the Injury Report's IR box, done from the salary sheet).
async function placeOnInjuredReserve(player) {
  const injury = injuryForPlayer(officeData, player, activeTeamId);
  if (!injury) { workspaceStatus.textContent = `${player.name} isn't on the injury report, so he can't go on Injured Reserve.`; return; }
  if (injury.ir) { workspaceStatus.textContent = `${player.name} is already on Injured Reserve.`; return; }
  const out = (() => { try { const left = injuryWeeksLeft(officeData, injury); return Number.isInteger(left) ? ` (${left} ${left === 1 ? "week" : "weeks"} left)` : ""; } catch { return ""; } })();
  if (!await confirmAction(`Place ${player.name} on Injured Reserve${out}? During the season he stops counting toward the ${activeRosterLimit}-man active roster. To bring him back once he's healthy, choose Designate To Return From IR; the commissioner approves it.`,
    { confirmLabel: "Place on IR" })) return;
  injury.ir = true;
  injury.updatedAt = new Date().toISOString();
  logInjury(officeData, "updated", injury, `Placed on Injured Reserve by the team${siteMe().name ? ` (${String(siteMe().name).slice(0, 60)})` : ""}`);
  renderFrontOffice();
  saveOfficeData(`${player.name} is on Injured Reserve.`);
}

function runPlayerMenuAction(action, player) {
  if (action === "ir-place") { placeOnInjuredReserve(player); return; }
  if (action === "ir-return") { designateIrReturn(player); return; }
  if (action === "ir-return-cancel") { designateIrReturn(player, true); return; }
  if (action === "cel") { placePlayerOnCel(player); return; }
  if (action === "cel-remove") { removePlayerFromCel(player); return; }
  if (action === "release") { recordRosterTransaction(player, "release"); return; }
  if (action === "school") { waiveReturnedToSchool(player); return; }
  if (action === "ps-move") { recordRosterTransaction(player, "release", { toPracticeSquad: true }); return; }
  if (action === "ps-promote") { promoteFromPracticeSquad(player); return; }
  if (action === "reserve-future") { signReserveFutureContract(player); return; }
  if (action === "ps-elevate") {
    const entry = seasonEntry(player, activeSeason);
    let message;
    if (entry.psElevated) {
      delete entry.psElevated;
      message = `${player.name} is back on the practice squad (no longer elevated for game day).`;
    } else {
      workspaceStatus.textContent = `Practice squad players can't be elevated for game day (Madden doesn't allow it without cutting a player). Sign ${player.name} to the active roster instead.`;
      return;
    }
    renderSalaryRows();
    updateCapOverview();
    if (typeof renderDepthChart === "function") renderDepthChart();
    saveOfficeData(message);
    return;
  }
  if (action === "trade-block") {
    const problem = tbkAdd(player);
    if (problem) { workspaceStatus.textContent = problem; return; }
    saveOfficeData(`${player.name} is on the trade block. Add a note under Team Actions › Trade Block.`);
    return;
  }
  if (action === "extend") {
    openTeamTab("extend");
    document.querySelector(`#ext-rows tr[data-player-id="${CSS.escape(player.id)}"] [data-action="extend"]`)?.click();
    return;
  }
  if (action === "restructure") {
    openTeamTab("restructure");
    const select = document.querySelector("#rs-player");
    if ([...select.options].some((o) => o.value === player.id)) {
      select.value = player.id;
      select.dispatchEvent(new Event("change"));
    }
    document.querySelector("#restructure-panel").scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }
  if (action === "trade") {
    if (document.querySelector(".trade-team-section")) readTradeLines();
    const key = `player:${player.id}`;
    tradeLines[activeTeamId] ||= [];
    if (!tradeLines[activeTeamId].some((line) => line.assetKey === key)) {
      tradeLines[activeTeamId] = tradeLines[activeTeamId].filter((line) => line.assetKey);
      tradeLines[activeTeamId].push({ id: `trade-line-${++tradeLineCounter}`, assetKey: key, destinationId: tradeParticipants().find((id) => id !== activeTeamId) || "" });
    }
    openTeamTab("trade");
    document.querySelector("#trade-panel").scrollIntoView({ behavior: "smooth", block: "start" });
    const partner = document.querySelector("#trade-partner-one");
    if (!partner.value) { partner.focus({ preventScroll: true }); workspaceStatus.textContent = `${player.name} is in the trade. Choose a trade partner.`; }
  }
}

document.addEventListener("click", (event) => {
  if (!event.target.closest("#player-menu, .player-cog")) closePlayerMenu();
});
window.addEventListener("resize", () => closePlayerMenu());
document.addEventListener("scroll", (event) => { if (!event.target.closest?.("#player-menu")) placePlayerMenu(); }, true);

salaryRows.addEventListener("click", (event) => {
  const cog = event.target.closest('[data-action="player-menu"]');
  if (cog) {
    const player = selectedTeamData().roster.find(({ id }) => id === cog.closest("[data-player-id]")?.dataset.playerId);
    if (cog.getAttribute("aria-expanded") === "true") closePlayerMenu();
    else if (player) openPlayerMenu(cog, player);
    return;
  }
  const transactionButton = event.target.closest("[data-transaction]");
  const row = transactionButton?.closest("[data-player-id]");
  if (transactionButton && row) {
    const player = selectedTeamData().roster.find(({ id }) => id === row.dataset.playerId);
    if (player) recordRosterTransaction(player, transactionButton.dataset.transaction);
    return;
  }
  const button = event.target.closest(".row-delete");
  const deleteRow = button?.closest("[data-player-id]");
  if (!deleteRow) return;
  const roster = selectedTeamData().roster;
  const removedPlayer = roster.find(({ id }) => id === deleteRow.dataset.playerId);
  if (removedPlayer) {
    removedPlayer.activeSeasons = removedPlayer.activeSeasons.filter((year) => year !== activeSeason);
    if (!removedPlayer.activeSeasons.length) {
      selectedTeamData().roster = roster.filter(({ id }) => id !== deleteRow.dataset.playerId);
    }
  }
  renderFrontOffice();
  saveOfficeData(`${removedPlayer?.name || "Player"} removed from the ${activeSeason} salary sheet.`);
});


window.addEventListener("storage", (event) => {
  if (whatIfActive) return; // keep the What If scenario on screen
  if (event.key !== officeStorageKey) return;
  if (event.newValue === null) {
    officeData = emptyOfficeData(activeTeamId);
    renderFrontOffice();
    workspaceStatus.textContent = "Local front-office data was reset in another tab.";
    return;
  }
  try {
    officeData = loadStoredOfficeData(JSON.parse(event.newValue));
    renderFrontOffice();
    workspaceStatus.textContent = "Front-office updates synced from another tab.";
  } catch (error) {
    workspaceStatus.textContent = `Could not sync changes from another tab: ${error.message}`;
  }
});

// Practice squad offers whose 24 hours ran out without a match go through now.
if (storageIsAvailable) {
  const finished = processExpiredPsOffers(officeData);
  if (finished.length) saveOfficeData(finished.join(" "));
}
renderFrontOffice();
// Keep the match countdowns current (skipped while a menu or dialog is open).
setInterval(() => {
  if (document.hidden || document.querySelector("#player-menu, .confirm-overlay")) return;
  const finished = storageIsAvailable ? processExpiredPsOffers(officeData) : [];
  if (finished.length) { saveOfficeData(finished.join(" ")); renderFrontOffice(); }
  else if (pendingPsOffers(officeData, activeTeamId).length) renderPracticeSquadRows(selectedTeamData().roster.filter((p) => isPlayerOnSeason(p, activeSeason) && isPracticeSquad(seasonEntry(p, activeSeason))));
}, 60000);

// Following a #depth-chart link while already on the sheet switches to that tab.
window.addEventListener("hashchange", () => {
  if (location.hash === "#depth-chart" && activeTab !== "depth-chart" && siteMaySeeDepthChart(activeTeamId)) { activeTab = "depth-chart"; renderFrontOffice(); }
});

// ---- View only (nfl.nbn.today: someone else's team page) ----
// Every edit control on the sheet is switched off; tabs, the season picker, search boxes and filters keep working.
(() => {
  const main = document.querySelector("main") || document.body;
  const safe = (el) => el.matches(".tab-button, .season-picker, .hub-view-btn, .salary-expand, .team-actions-trigger, [data-view-safe], [type=search]") ||
    /search|filter|sort|season-picker|pos$/i.test(el.id || "") || el.closest("nav, header, .season-tabs, .site-header");
  const apply = () => {
    if (!document.body.classList.contains("site-view-only")) return;
    main.querySelectorAll("input, select, textarea, button").forEach((el) => {
      if (safe(el) || el.disabled) return;
      el.disabled = true;
      el.dataset.siteLocked = "true";
    });
  };
  new MutationObserver(apply).observe(main, { childList: true, subtree: true });
  apply();
})();

document.querySelector("#pick-year-tabs")?.addEventListener("click", (event) => {
  const tab = event.target.closest("[data-pick-year]");
  if (!tab) return;
  pickYearTab = Number(tab.dataset.pickYear);
  renderPickRows();
});

// Expired waivers: processed on their own (league-core.js waiverAutoProcess), then shown here.
if (typeof waiverAutoProcess === "function") waiverAutoProcess((data, messages) => {
  officeData = loadStoredOfficeData(JSON.parse(JSON.stringify(data)));
  renderFrontOffice();
  workspaceStatus.textContent = `Waivers processed automatically: ${messages.join(" ")}`;
});
// New EA ratings: applied on their own when they're out (league-core.js eaAutoApply), then shown here.
if (typeof eaAutoApply === "function") eaAutoApply((data) => {
  officeData = loadStoredOfficeData(JSON.parse(JSON.stringify(data)));
  renderFrontOffice();
  workspaceStatus.textContent = `New Madden ratings are in (${data.ratings?.[seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0]]?.ea?.labels?.slice(-1)[0] || "EA"}): ready for upgrades.`;
});

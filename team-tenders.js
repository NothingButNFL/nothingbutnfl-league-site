// Team page › Expiring Contracts: this team's players whose contracts end after this season, with ERFA / RFA tenders.
// The rules and the rollover live in league-core.js (expiringContracts, submitTender, startNextLeagueYear).
const expRows = document.querySelector("#expiring-rows");

function expEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
const expStatusText = { erfa: "Exclusive rights (ERFA)", rfa: "Restricted (RFA)", ufa: "Unrestricted (UFA)" };

// Restricted free agents this team tendered (in the free agent pool since the league year started).
function renderRestrictedBox() {
  const box = document.querySelector("#rfa-team-box");
  if (!box) return;
  const list = restrictedFreeAgents(officeData, activeTeamId).sort((a, b) => a.name.localeCompare(b.name));
  box.hidden = !list.length;
  const editable = siteMayEditPage();
  document.querySelector("#rfa-team-list").replaceChildren(...list.map((p) => {
    const r = p.restricted, sheet = matchingOfferFor(officeData, p.id);
    const row = expEl("article", `rfa-row${sheet ? " has-sheet" : ""}`);
    row.dataset.playerId = p.id;
    const body = expEl("div", "rfa-row-body");
    const link = expEl("a", "player-name-link", p.name);
    link.href = profileUrl(p.id);
    const offers = pendingFaOffers(officeData).filter((o) => o.playerId === p.id && o.teamId !== activeTeamId).length;
    body.append(link, expEl("span", "fao-group-meta", p.position || ""), expEl("span", `fa-restricted is-${r.kind}`, restrictedLabel(r)), expEl("span", "rfa-amount", `Tender ${formatCurrency(r.amount)}`),
      expEl("p", "fa-offer-meta", sheet ? `${teamName(sheet.teamId)} offer sheet: ${faOfferTerms(sheet)}. Match it to keep him on these terms, or let him go and get ${rfaCompensationText(p)}.`
        : r.kind === "rfa" ? (offers ? `Other teams have ${offers} open offer${offers === 1 ? "" : "s"} for him with the commissioner.` : "No offer sheets.") : "Only you can sign him."));
    row.append(body);
    if (editable) {
      const actions = expEl("div", "fao-actions");
      const btn = (label, action, cls) => { const b = expEl("button", cls, label); b.type = "button"; b.dataset.rfaAction = action; return b; };
      if (sheet) actions.append(btn("Match", "match", "button button-lime"), btn("Don't match", "nomatch", "workspace-button"));
      else actions.append(btn("Withdraw tender", "release", "workspace-button"));
      row.append(actions);
    }
    return row;
  }));
}

document.querySelector("#rfa-team-list")?.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-rfa-action]");
  if (!button || !siteMayEditPage()) return;
  const p = restrictedFreeAgents(officeData, activeTeamId).find((x) => x.id === button.closest("[data-player-id]").dataset.playerId);
  if (!p) return;
  const action = button.dataset.rfaAction;
  if (action === "release") {
    const ok = await confirmAction(`Withdraw ${p.name}'s tender? He becomes an unrestricted free agent and any team can sign him.`, { confirmLabel: "Withdraw tender", danger: true });
    if (!ok) return;
    const result = releaseRestrictedRights(officeData, p.id, activeTeamId);
    if (result.error) { workspaceStatus.textContent = result.error; return; }
    saveOfficeData(`${p.name}'s tender was withdrawn. He's an unrestricted free agent now.`);
  } else {
    const sheet = matchingOfferFor(officeData, p.id);
    if (!sheet) return;
    const match = action === "match";
    const ok = await confirmAction(match ? `Match the ${teamName(sheet.teamId)} offer sheet? ${p.name} signs with you: ${faOfferTerms(sheet)}.`
      : `Let ${p.name} go? He signs with the ${teamName(sheet.teamId)} (${faOfferTerms(sheet)}) and you get ${rfaCompensationText(p)}.`, { confirmLabel: match ? "Match" : "Let him go", danger: !match });
    if (!ok) return;
    const result = resolveOfferSheet(officeData, sheet.id, match);
    if (result.error) { workspaceStatus.textContent = result.error; return; }
    saveOfficeData(match ? `You matched: ${p.name} is on your salary sheet (${faOfferTerms(sheet)}).` : `${p.name} signed with the ${teamName(result.teamId)}; ${result.pickNote}.`);
  }
  renderFrontOffice();
  renderExpiring();
});

function renderExpiring() {
  if (!expRows) return;
  renderRestrictedBox();
  const year = closingLeagueYear(officeData), next = year + 1;
  const started = isLeagueYearStarted(officeData, next);
  const ready = leagueYearReady(officeData);
  const editable = siteMayEditPage() && !started && ready;
  document.querySelector("#expiring-intro").textContent = !ready
    ? `The ${year} league year starts March 1, ${year}. You can tender players whose contracts end after ${year} from then until the commissioner starts the ${next} league year.`
    : started
    ? `The ${next} league year has started: everyone whose contract ended is in the free agent pool, with your tendered players as restricted free agents (above).`
    : `Players whose contracts end after ${year}. Tender your exclusive-rights (ERFA) and restricted (RFA) free agents before the commissioner starts the ${next} league year; anyone you don't tender or re-sign becomes a free agent then.`;
  const list = expiringContracts(officeData, year, activeTeamId).sort((a, b) => a.player.name.localeCompare(b.player.name));
  if (!list.length) {
    const tr = expRows.insertRow();
    expRows.replaceChildren(tr);
    const td = tr.insertCell();
    td.colSpan = 6;
    td.className = "empty-row";
    td.textContent = `No contracts end after ${year}.`;
    return;
  }
  expRows.replaceChildren(...list.map(({ player, status, accrued }) => {
    const tr = document.createElement("tr");
    tr.dataset.playerId = player.id;
    const link = expEl("a", "", player.name);
    link.href = `player.html?id=${encodeURIComponent(player.id)}`;
    tr.insertCell().append(link);
    tr.insertCell().textContent = seasonEntry(player, year).position || "—";
    tr.insertCell().textContent = accrued === null ? "Unknown" : String(accrued);
    tr.insertCell().append(expEl("span", `exp-status exp-${status}`, expStatusText[status]));
    const nextCell = tr.insertCell(), action = tr.insertCell();
    action.className = "exp-actions";
    const tender = tenderFor(officeData, player.id, next);
    if (status === "ufa") {
      nextCell.textContent = accrued === null ? "Free agent (set his experience to tender him)" : "Free agent unless re-signed";
      if (editable && extensionsOpen(officeData)) {
        const extend = expEl("button", "workspace-button", "Extend");
        extend.type = "button";
        extend.dataset.expAction = "extend";
        action.append(extend);
      }
      return tr;
    }
    if (tender) nextCell.append(expEl("strong", "", `${tenderLabel(tender)} · 1 year, ${formatCurrency(tender.amount)}`));
    else nextCell.textContent = "Free agent unless tendered";
    if (!editable) return tr;
    if (status === "rfa") {
      const select = document.createElement("select");
      select.dataset.expLevel = "true";
      select.setAttribute("aria-label", `Tender level for ${player.name}`);
      select.append(...Object.entries(rfaTenderLevels).map(([level, label]) => new Option(`${label} · ${formatCurrency(rfaTenderAmount(officeData, next, level))}`, level)));
      if (tender) select.value = tender.level;
      action.append(select);
    }
    const go = expEl("button", "button button-lime", tender ? (status === "rfa" ? "Change tender" : "Tendered ✓") : (status === "rfa" ? "Tender" : "Offer ERFA tender"));
    go.type = "button";
    go.dataset.expAction = "tender";
    if (tender && status === "erfa") go.disabled = true;
    action.append(go);
    if (tender) {
      const undo = expEl("button", "workspace-button", "Withdraw");
      undo.type = "button";
      undo.dataset.expAction = "withdraw";
      undo.dataset.tenderId = tender.id;
      action.append(undo);
    }
    return tr;
  }));
}

expRows?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-exp-action]");
  if (!button) return;
  const tr = button.closest("tr");
  const player = officeData.teams[activeTeamId].roster.find(({ id }) => id === tr.dataset.playerId);
  if (!player) return;
  if (button.dataset.expAction === "extend") { openTeamTab("extend"); return; }
  if (button.dataset.expAction === "withdraw") {
    withdrawTender(officeData, button.dataset.tenderId);
    saveOfficeData(`Tender for ${player.name} withdrawn. He'll be a free agent unless you tender or re-sign him.`);
    renderExpiring();
    return;
  }
  const level = tr.querySelector("[data-exp-level]")?.value || "erfa";
  const result = submitTender(officeData, activeTeamId, player, level);
  if (result.error) { workspaceStatus.textContent = result.error; return; }
  const t = result.tender;
  saveOfficeData(`${player.name}: ${tenderLabel(t)} for ${t.year}, 1 year at ${formatCurrency(t.amount)}. When the commissioner starts the ${t.year} league year he becomes a restricted free agent (${t.kind === "erfa" ? "only you can sign him" : "you can match any offer sheet"}).`);
  renderExpiring();
});

globalThis.renderExpiring = renderExpiring;
if (document.querySelector("#expiring-panel") && !document.querySelector("#expiring-panel").hidden) renderExpiring();

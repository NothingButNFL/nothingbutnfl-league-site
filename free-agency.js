// Free Agency: directory players on team "FA" (Player Contracts), and signing them.
const faRows = document.querySelector("#fa-rows");
const faStatus = document.querySelector("#fa-status");
const faNotice = document.querySelector("#fa-storage-notice");
const faEmpty = document.querySelector("#fa-empty");
const faSearch = document.querySelector("#fa-search");
const faFilterPos = document.querySelector("#fa-filter-pos");
const faFilterType = document.querySelector("#fa-filter-type");
const signPanel = document.querySelector("#fa-sign-panel");
const signForm = document.querySelector("#fa-sign-form");

let officeData = emptyOfficeData();
let canSave = siteMayEditPage(); // nfl.nbn.today: who may change this page (teams.js)
try {
  officeData = readStoredOffice() || emptyOfficeData();
} catch (error) {
  canSave = false;
  faNotice.textContent = error instanceof SyntaxError
    ? "Saved front-office data could not be read. It has not been overwritten; restore a valid backup from a team sheet."
    : `${error.message || "Browser storage is unavailable."} No saved data was changed.`;
}
// The offseason (Super Bowl to June 1): in-season free agency is closed (league-core.js offseasonWindow).
const faOffseason = offseasonWindow(officeData);
if (faOffseason) {
  canSave = false;
  document.querySelector("#fa-offseason-lock").hidden = false;
  document.querySelector("#fa-offseason-text").textContent = freeAgencyLockText(faOffseason);
  document.querySelector(".front-office-section.admin-section").hidden = true;
}
let signingId = null;
const faEditor = createContractEditor(document.querySelector("#fa-contract"), { getData: () => officeData });

function save(message) {
  try {
    writeStoredOffice(officeData);
    faStatus.textContent = message;
    return true;
  } catch (error) {
    faStatus.textContent = `Could not save: ${error.message}.`;
    return false;
  }
}

const money = parseMoneyText;
const shortMoney = (v) => (v >= 1e6 ? `$${String(Number((v / 1e6).toFixed(2)))}M` : formatCurrency(v));

// "RFA · KC 2nd-round tender" badge for a restricted free agent.
function restrictedBadge(p) {
  const badge = document.createElement("span");
  badge.className = `fa-restricted is-${p.restricted.kind}`;
  badge.textContent = restrictedLabel(p.restricted);
  badge.title = isExclusiveRestricted(p.restricted) ? `Only the ${teamName(p.restricted.teamId)} can sign him. ${p.restricted.kind === "tag" ? "Tag" : "Tender"}: ${formatCurrency(p.restricted.amount)}.`
    : `${p.restricted.kind === "tag" ? "Tag" : "Tender"}: ${formatCurrency(p.restricted.amount)}. The ${teamName(p.restricted.teamId)} can match any offer sheet; if they don't, the signing team sends them ${rfaCompensationText(p)}.`;
  return badge;
}
const freeAgents = () => (officeData.contractPlayers || []).filter((p) => p.team === freeAgentTeamId && !isRetiredPlayer(p)); // retired players aren't free agents

function lastContract(player) {
  const c = playerContract(player);
  if (!c.length && c.totalValue === null) return "—";
  const aav = contractAav(c);
  return [c.length ? `${c.length} yr${c.length === 1 ? "" : "s"}` : "", c.totalValue !== null ? shortMoney(c.totalValue) : "", aav !== null ? `${shortMoney(aav)} AAV` : ""].filter(Boolean).join(" · ");
}

// Column sort (click a heading); starts with the highest overall first.
const faSort = { key: "ovr", dir: -1 };
function faSortValue(p, key, ovr) {
  switch (key) {
    case "name": return p.name;
    case "pos": return p.position || "";
    case "ovr": return ovr[p.id] ?? null;
    case "age": return playerAge(p);
    case "exp": return p.experience ?? null;
    case "type": return p.restricted ? restrictedLabel(p.restricted) : faTypeInfo(p).text || "";
    case "contract": return contractAav(playerContract(p));
    case "offers": return matchingOfferFor(officeData, p.id) ? 1000 : pendingFaOffers(officeData).filter((o) => o.playerId === p.id).length;
    default: return null;
  }
}
function renderFreeAgents() {
  const all = freeAgents();
  // Practice squad players (free-agency-ps.js) are listed in the same table with a PS badge.
  const psPlayers = typeof psMarketPlayers === "function" ? psMarketPlayers() : [];
  const psOnly = document.querySelector("#fa-ps-only")?.checked;
  const keep = [faFilterPos.value, faFilterType.value];
  const groups = [...new Set([...all.map((p) => positionGroupFor(p.position)), ...psPlayers.map(({ entry }) => positionGroupFor(entry.position))])];
  faFilterPos.replaceChildren(new Option("All positions", ""), ...rosterPositionGroups.filter(([k]) => groups.includes(k)).map(([k, label]) => new Option(label, k)), ...(groups.includes("OTHER") ? [new Option("Other / not set", "OTHER")] : []));
  const types = [...new Set(all.map((p) => faTypeInfo(p).type).filter(Boolean))].sort();
  faFilterType.replaceChildren(new Option("All types", ""), ...types.map((t) => new Option(t, t)));
  faFilterPos.value = groups.includes(keep[0]) ? keep[0] : "";
  faFilterType.value = types.includes(keep[1]) ? keep[1] : "";
  const query = faSearch.value.trim().toLowerCase();
  const shown = all.filter((p) => (!faFilterPos.value || positionGroupFor(p.position) === faFilterPos.value) &&
    (!faFilterType.value || faTypeInfo(p).type === faFilterType.value) && (!query || p.name.toLowerCase().includes(query)))
    .filter(() => !psOnly);
  const shownPs = faFilterType.value ? [] : psPlayers.filter(({ player, entry }) => (!faFilterPos.value || positionGroupFor(entry.position) === faFilterPos.value) &&
    (!query || player.name.toLowerCase().includes(query)));
  const ovr = currentOveralls(officeData, [...shown.map((p) => p.id), ...shownPs.map(({ player }) => player.id)]);
  shown.sort((a, b) => sortValues(faSortValue(a, faSort.key, ovr), faSortValue(b, faSort.key, ovr), faSort.dir) || a.name.localeCompare(b.name));
  // Practice squad players (listed after the free agents) sort by the columns they have.
  const psValue = ({ player, entry }) => ({ name: player.name, pos: entry.position || "", ovr: ovr[player.id] ?? null, age: playerAge(player), exp: player.experience ?? null })[faSort.key] ?? null;
  shownPs.sort((a, b) => sortValues(psValue(a), psValue(b), faSort.dir) || a.player.name.localeCompare(b.player.name));
  sortableHeads(document.querySelector(".fa-table"), faSort, renderFreeAgents);
  faRows.replaceChildren(...shown.map((p) => {
    const tr = document.createElement("tr");
    tr.dataset.playerId = p.id;
    const action = tr.insertCell();
    action.className = "fa-action-cell";
    const name = tr.insertCell();
    const link = document.createElement("a");
    link.className = "player-name-link";
    link.href = profileUrl(p.id);
    link.textContent = p.name;
    name.append(link);
    tr.insertCell().textContent = p.position || "—";
    const ovrCell = tr.insertCell();
    ovrCell.className = "fa-ovr";
    ovrCell.textContent = ovr[p.id] ?? "—";
    const age = playerAge(p);
    tr.insertCell().textContent = age === null ? "—" : String(age);
    tr.insertCell().textContent = p.experience == null ? "—" : String(p.experience);
    const typeCell = tr.insertCell();
    typeCell.textContent = p.restricted ? "" : faTypeInfo(p).text;
    if (p.restricted) typeCell.append(restrictedBadge(p));
    tr.insertCell().textContent = lastContract(p);
    const offers = pendingFaOffers(officeData).filter((o) => o.playerId === p.id);
    const offerCell = tr.insertCell();
    const sheet = matchingOfferFor(officeData, p.id);
    if (sheet) {
      const badge = document.createElement("span");
      badge.className = "fa-offer-count is-sheet";
      badge.textContent = `${sheet.teamId} offer sheet · ${sheet.matchTeam} deciding`;
      offerCell.append(badge);
    } else if (offers.length) {
      const badge = document.createElement("span");
      badge.className = "fa-offer-count";
      badge.textContent = `${offers.length} open`;
      badge.title = offers.map((o) => o.teamId).join(", ");
      offerCell.append(badge);
    } else offerCell.textContent = "—";
    const sign = document.createElement("button");
    sign.type = "button";
    sign.className = "row-transaction";
    sign.dataset.action = "sign";
    sign.textContent = "Make offer";
    sign.setAttribute("aria-label", `Make an offer to ${p.name}`);
    const myTeam = siteIsCommissioner() ? "" : String(siteMe().teamId || "").toUpperCase();
    const blocked = restrictedOfferError(officeData, p, myTeam || p.restricted?.teamId);
    sign.disabled = !canSave || Boolean(blocked);
    if (blocked) sign.title = blocked;
    action.append(sign);
    return tr;
  }), ...(typeof psMarketRow === "function" ? shownPs.map(psMarketRow) : []));
  const total = shown.length + shownPs.length;
  document.querySelector("#fa-count").textContent = String(total);
  document.querySelector("#fa-count-label").textContent = psOnly ? "ON PRACTICE SQUADS" : "PLAYERS";
  faEmpty.hidden = total > 0;
  faEmpty.textContent = psOnly ? (psPlayers.length ? "No practice squad players match these filters." : "No players are on practice squads right now.")
    : all.length || psPlayers.length ? "No players match these filters." : "No free agents yet. On Player Contracts, set a player's team to FA to list him here.";

  renderOffers();
  if (typeof renderPsOffers === "function") renderPsOffers();

  // Recent signings from the Transaction Log.
  const signings = [...(officeData.transactions || [])].filter((t) => t.type === "signing")
    .sort((a, b) => b.date.localeCompare(a.date) || String(b.createdAt || "").localeCompare(String(a.createdAt || ""))).slice(0, 10);
  const list = document.querySelector("#fa-signings");
  if (!signings.length) {
    const li = document.createElement("li");
    li.className = "recent-empty";
    li.textContent = "No signings yet.";
    list.replaceChildren(li);
  } else {
    list.replaceChildren(...signings.map((t) => {
      const li = document.createElement("li");
      li.className = "recent-item txn-signing fa-signing";
      const [y, m, d] = t.date.split("-").map(Number);
      const when = document.createElement("time");
      when.className = "tb-date";
      when.textContent = new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
      const team = t.teams.find((id) => id !== freeAgentTeamId);
      const who = document.createElement("strong");
      who.textContent = t.player || "Signing";
      const body = document.createElement("div");
      body.className = "recent-body";
      const detail = document.createElement("p");
      detail.textContent = `${team ? `${teamName(team)} · ` : ""}${String(t.details || "").replace(/\*\*/g, "")}`;
      body.append(who, detail);
      li.append(when, body);
      return li;
    }));
  }
}

faSearch.addEventListener("input", renderFreeAgents);
faFilterPos.addEventListener("change", renderFreeAgents);
faFilterType.addEventListener("change", renderFreeAgents);
document.querySelector("#fa-ps-only")?.addEventListener("change", renderFreeAgents);

faRows.addEventListener("click", (event) => {
  const button = event.target.closest('[data-action="sign"]');
  const tr = button?.closest("tr");
  const player = tr && freeAgents().find((p) => p.id === tr.dataset.playerId);
  if (!player || !canSave) return;
  signingId = player.id;
  document.querySelector("#fa-sign-title").textContent = `Offer ${player.name} a contract`;
  signForm.reset();
  faEditor.reset(player);
  applyContractType(signForm, officeData, player, faEditor);
  const home = new URLSearchParams(location.search).get("team");
  if (nflTeams.some(({ id }) => id === home)) signForm.elements.team.value = home;
  if (!signForm.elements.team.value && signForm.elements.team.options.length === 2) signForm.elements.team.selectedIndex = 1;
  siteDefaultTeamSelect(signForm.elements.team); // the team you're listed under, for commissioners who can sign for anyone
  updatePsQuote();
  if (player.restricted) faStatus.textContent = isExclusiveRestricted(player.restricted)
    ? `${player.name} is ${player.restricted.kind === "tag" ? `on the ${teamName(player.restricted.teamId)}' exclusive franchise tag: only they` : `an exclusive-rights free agent: only the ${teamName(player.restricted.teamId)}`} can make him an offer. If he doesn't sign one, he plays ${player.restricted.year} on his ${player.restricted.kind === "tag" ? "tag" : "tender"} (${formatCurrency(player.restricted.amount)}).`
    : `${player.name} is ${player.restricted.kind === "tag" ? "tagged" : "a restricted free agent"} (${restrictedLabel(player.restricted)}, ${formatCurrency(player.restricted.amount)}). If the commissioner accepts another team's offer, it's an offer sheet: the ${player.restricted.teamId} can match it, or let him go and get ${rfaCompensationText(player)} from that team.`;
  signPanel.hidden = false;
  signPanel.scrollIntoView({ behavior: "smooth", block: "center" });
  signForm.elements.team.focus({ preventScroll: true });
});

signForm.elements.contractType.addEventListener("change", () => {
  const player = freeAgents().find((p) => p.id === signingId);
  const result = applyContractType(signForm, officeData, player, faEditor);
  if (result?.error) faStatus.textContent = result.error;
});

// Practice squad: no offer to the commissioner, he signs at the practice squad rate (experience tier × weeks left).
function updatePsQuote() {
  const note = document.querySelector("#fa-ps-quote");
  const player = freeAgents().find((p) => p.id === signingId);
  const teamId = signForm.elements.team.value;
  if (!player || !teamId) { note.textContent = player ? "Or choose a team to sign him straight to its practice squad." : ""; return; }
  const q = psSigningQuote(officeData, player, teamId);
  note.textContent = q.error ? `Practice squad: ${q.error}` : `Practice squad: ${formatCurrency(q.weekly)} a week × ${q.weeks} week${q.weeks === 1 ? "" : "s"} left = ${formatCurrency(q.total)} (${q.year}). No commissioner approval needed.`;
  document.querySelector("#fa-sign-ps").disabled = Boolean(q.error);
}
signForm.elements.team.addEventListener("change", updatePsQuote);
document.querySelector("#fa-sign-ps").addEventListener("click", async () => {
  if (!canSave) return;
  try { officeData = readStoredOffice() || officeData; } catch { /* keep the copy we have */ }
  const player = freeAgents().find((p) => p.id === signingId);
  const teamId = signForm.elements.team.value;
  if (!player) { faStatus.textContent = "That player is no longer a free agent."; signPanel.hidden = true; renderFreeAgents(); return; }
  if (!teamId) { faStatus.textContent = "Choose a team first."; signForm.elements.team.focus(); return; }
  const q = psSigningQuote(officeData, player, teamId);
  if (q.error) { faStatus.textContent = q.error; return; }
  const ok = await confirmAction(`Sign ${player.name} to the ${teamName(teamId)} practice squad for ${formatCurrency(q.total)} (${formatCurrency(q.weekly)} a week × ${q.weeks} weeks)?`, { confirmLabel: "Sign to practice squad" });
  if (!ok) return;
  const before = JSON.stringify(officeData);
  const result = signFreeAgentToPracticeSquad(officeData, player.id, teamId);
  if (result.error) { faStatus.textContent = result.error; return; }
  if (!save(`${player.name} signed to the ${teamName(teamId)} practice squad: ${formatCurrency(result.total)}.`)) { officeData = JSON.parse(before); return; }
  refreshNavNotifications();
  signPanel.hidden = true;
  signingId = null;
  renderFreeAgents();
});

document.querySelector("#fa-sign-cancel").addEventListener("click", () => { signPanel.hidden = true; signingId = null; });

signForm.elements.team.append(new Option("Choose a team", ""), ...nflTeams.map(({ id, name }) => new Option(`${name} (${id})`, id)));
siteLimitTeamSelect(signForm.elements.team); // GMs sign for their own team only

signForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!canSave || !signForm.reportValidity()) return;
  try { officeData = readStoredOffice() || officeData; } catch { /* keep the copy we have */ }
  const player = freeAgents().find((p) => p.id === signingId);
  if (!player) { faStatus.textContent = "That player is no longer a free agent."; signPanel.hidden = true; renderFreeAgents(); return; }
  const terms = readOfferForm(signForm, officeData, player, faEditor);
  if (terms.error) { faStatus.textContent = terms.error; return; }
  const teamId = signForm.elements.team.value;
  const result = submitFaOffer(officeData, player, teamId, terms);
  if (result.error) { faStatus.textContent = result.error; return; }
  if (!save(`${result.replaced ? "Updated offer" : "Offer"} sent: the ${teamName(teamId)} offered ${player.name} ${faOfferTerms(result.offer)}. It's waiting for the commissioner.`)) {
    undoFaOffer(officeData, result);
    return;
  }
  refreshNavNotifications();
  signPanel.hidden = true;
  signingId = null;
  renderFreeAgents();
});

function offerCard(offer, { withdraw = false } = {}) {
  const card = document.createElement("article");
  card.className = `fa-offer is-${offer.status}`;
  card.dataset.offerId = offer.id;
  const head = document.createElement("div");
  head.className = "fa-offer-head";
  const who = document.createElement("strong");
  const link = document.createElement("a");
  link.className = "player-name-link";
  link.href = profileUrl(offer.playerId);
  link.textContent = offer.playerName;
  who.append(link);
  const team = document.createElement("a");
  team.className = "txn-team";
  team.href = `team.html?team=${encodeURIComponent(offer.teamId)}`;
  team.textContent = offer.teamId;
  team.title = teamName(offer.teamId);
  const status = document.createElement("span");
  status.className = "fa-offer-status";
  status.textContent = ({ pending: "Waiting", accepted: "Accepted", declined: "Declined", withdrawn: "Withdrawn", matching: `Offer sheet · ${offer.matchTeam} deciding`, matched: "Matched" })[offer.status];
  head.append(who, team, status);
  const terms = document.createElement("p");
  terms.className = "fa-offer-terms";
  terms.textContent = faOfferTerms(offer);
  const meta = document.createElement("p");
  meta.className = "fa-offer-meta";
  const when = new Date(offer.decidedAt || offer.createdAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  meta.textContent = [`${offer.status === "pending" ? "Sent" : "Decided"} ${when}`, offer.decisionNote || ""].filter(Boolean).join(" · ");
  card.append(head, terms);
  if (offer.notes) {
    const notes = document.createElement("p");
    notes.className = "fa-offer-notes-text";
    notes.textContent = `“${offer.notes}”`;
    card.append(notes);
  }
  card.append(meta);
  if (withdraw && canSave) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "workspace-button fa-offer-withdraw";
    button.dataset.action = "withdraw";
    button.textContent = "Withdraw";
    button.setAttribute("aria-label", `Withdraw the ${offer.teamId} offer to ${offer.playerName}`);
    card.append(button);
  }
  return card;
}

function renderOffers() {
  const open = pendingFaOffers(officeData).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const openBox = document.querySelector("#fa-open-offers");
  openBox.replaceChildren(...open.map((o) => offerCard(o, { withdraw: true })));
  if (!open.length) { const p = document.createElement("p"); p.className = "empty-state"; p.textContent = "No open offers."; openBox.append(p); }
  const decided = (officeData.faOffers || []).filter((o) => o.status !== "pending")
    .sort((a, b) => (b.decidedAt || b.createdAt).localeCompare(a.decidedAt || a.createdAt)).slice(0, 15);
  const decidedBox = document.querySelector("#fa-decided-offers");
  decidedBox.replaceChildren(...decided.map((o) => offerCard(o)));
  if (!decided.length) { const p = document.createElement("p"); p.className = "empty-state"; p.textContent = "No decisions yet."; decidedBox.append(p); }
}

document.querySelector("#fa-open-offers").addEventListener("click", async (event) => {
  const button = event.target.closest('[data-action="withdraw"]');
  const id = button?.closest("[data-offer-id]")?.dataset.offerId;
  if (!id || !canSave) return;
  try { officeData = readStoredOffice() || officeData; } catch { /* keep the copy we have */ }
  const offer = pendingFaOffers(officeData).find((o) => o.id === id);
  if (!offer) { faStatus.textContent = "That offer has already been decided."; renderFreeAgents(); return; }
  const ok = await confirmAction(`Withdraw the ${teamName(offer.teamId)} offer to ${offer.playerName}?`, { confirmLabel: "Withdraw offer", danger: true });
  if (!ok) return;
  withdrawFaOffer(offer);
  save(`The ${teamName(offer.teamId)} offer to ${offer.playerName} was withdrawn.`);
  refreshNavNotifications();
  renderFreeAgents();
});

window.addEventListener("storage", (event) => {
  if (event.key !== officeStorageKey) return;
  try {
    officeData = event.newValue ? loadStoredOfficeData(JSON.parse(event.newValue)) : emptyOfficeData();
    renderFreeAgents();
  } catch {
    faStatus.textContent = "An update from another tab could not be read.";
  }
});

renderFreeAgents();

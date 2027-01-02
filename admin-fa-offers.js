// Admin › Free Agent Offers. Offers live in officeData.faOffers (league-core.js); accepting one signs the player.
const faoOpen = document.querySelector("#fao-open");
const faoHistory = document.querySelector("#fao-history");
const faoStatus = document.querySelector("#fao-status");
const faoNotice = document.querySelector("#fao-storage-notice");

let officeData = emptyOfficeData();
let canSave = siteMayEditPage(); // nfl.nbn.today: who may change this page (teams.js)
try {
  officeData = readStoredOffice() || emptyOfficeData();
} catch (error) {
  canSave = false;
  faoNotice.textContent = error instanceof SyntaxError
    ? "Saved front-office data could not be read. It has not been overwritten; restore a valid backup from a team sheet."
    : `${error.message || "Browser storage is unavailable."} No saved data was changed.`;
}

const capYear = () => faSigningYear(officeData);
const signedMoney = (v) => v < 0 ? `−${formatCurrency(Math.abs(v))}` : formatCurrency(v);
const when = (iso) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function emptyNote(text) {
  const note = document.createElement("p");
  note.className = "empty-state";
  note.textContent = text;
  return note;
}

function textEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  el.textContent = text;
  return el;
}

// Year-by-year view of an offer, like the Contract Offer Template.
function contractTable(offer) {
  const start = faSigningYear(officeData);
  const table = document.createElement("table");
  table.className = "fao-contract";
  const head = table.createTHead().insertRow();
  for (const label of ["YEAR", "BASE SALARY", "SIGNING BONUS", "ROSTER BONUS", "GTD SALARY", "CAP HIT"]) head.append(textEl("th", "", label));
  const body = table.createTBody();
  const rows = faSigningBreakdown(officeData, offer, start);
  for (const r of rows) {
    const tr = body.insertRow();
    tr.insertCell().textContent = String(r.year);
    for (const v of [r.baseSalary, r.proratedBonus, r.rosterBonus || 0, r.guaranteedSalary, breakdownCapHit(r)]) tr.insertCell().textContent = formatCurrency(v);
    if (r.proratedWeeks) tr.cells[1].append(textEl("small", "rb-due-note", `Prorated: ${r.proratedWeeks} of ${regularSeasonWeeks} weeks of ${formatCurrency(r.fullBaseSalary)}`));
    if (r.rosterBonus > 0 && r.rosterBonusDue) tr.cells[3].append(textEl("small", "rb-due-note", `Guaranteed at ${rosterBonusDueLabel(r.rosterBonusDue)}`));
    if (offer.vmbCapBase !== undefined) tr.cells[1].textContent = `${formatCurrency(r.baseSalary)} paid · ${formatCurrency(r.capBase)} on the cap`;
  }
  if (offer.voidYears && Array.isArray(offer.yearsDetail)) {
    const shares = prorationShares(Math.min(offer.signingBonus || 0, offer.totalValue), offer.years + offer.voidYears);
    for (let i = offer.years; i < offer.years + offer.voidYears; i++) {
      const tr = body.insertRow();
      tr.className = "is-void";
      tr.insertCell().textContent = `${start + i} VOID`;
      for (const v of ["—", formatCurrency(shares[i] || 0), "—", "—", "—"]) tr.insertCell().textContent = v;
    }
    const voided = voidBonusFor(offer, start);
    if (voided) {
      const tr = body.insertRow();
      tr.className = "fao-void-note";
      const cell = tr.insertCell();
      cell.colSpan = 6;
      cell.textContent = `${formatCurrency(voided.amount)} on void years sits on Void Year seasons, then becomes ${voided.year} dead cap when that league year starts unless he's extended.`;
    }
  }
  return table;
}

function offerRow(offer) {
  const row = document.createElement("article");
  row.className = "fao-offer";
  row.dataset.offerId = offer.id;
  const team = document.createElement("a");
  team.className = "fao-team";
  team.href = `team.html?team=${encodeURIComponent(offer.teamId)}`;
  team.append(textEl("b", "", offer.teamId), teamName(offer.teamId));
  const terms = textEl("p", "fa-offer-terms", faOfferTerms(offer));
  const aav = Math.round(offer.totalValue / offer.years);
  const first = faSigningBreakdown(officeData, offer, faSigningYear(officeData))[0];
  const firstHit = first ? breakdownCapHit(first) : aav;
  const facts = document.createElement("p");
  facts.className = "fa-offer-meta";
  const year = capYear();
  const room = seasonCapFigures(offer.teamId, year, officeData).remaining;
  facts.textContent = [`${formatCurrency(aav)} per year`, `Sent ${when(offer.createdAt)}`,
    `${year} cap hit ${formatCurrency(firstHit)}`,
    room === null ? `${year} cap room: base cap not set` : `${year} cap room ${signedMoney(room)} → ${signedMoney(room - firstHit)} after`].join(" · ");
  if (room !== null && room - firstHit < 0) facts.classList.add("is-over");
  const body = document.createElement("div");
  body.className = "fao-offer-body";
  body.append(team, terms);
  if (offer.notes) body.append(textEl("p", "fa-offer-notes-text", `“${offer.notes}”`));
  body.append(facts, contractTable(offer));
  row.append(body);
  if (canSave) {
    const actions = document.createElement("div");
    actions.className = "fao-actions";
    const accept = textEl("button", "button button-lime", "Accept");
    accept.type = "button";
    accept.dataset.action = "accept";
    accept.setAttribute("aria-label", `Accept the ${offer.teamId} offer to ${offer.playerName}`);
    const decline = textEl("button", "workspace-button", "Decline");
    decline.type = "button";
    decline.dataset.action = "decline";
    decline.setAttribute("aria-label", `Decline the ${offer.teamId} offer to ${offer.playerName}`);
    actions.append(accept, decline);
    row.append(actions);
  }
  return row;
}

function render() {
  const open = pendingFaOffers(officeData);
  // Group by player, oldest offer first.
  const groups = new Map();
  for (const offer of [...open].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    if (!groups.has(offer.playerId)) groups.set(offer.playerId, []);
    groups.get(offer.playerId).push(offer);
  }
  faoOpen.replaceChildren(...[...groups.entries()].map(([playerId, offers]) => {
    const player = (officeData.contractPlayers || []).find((p) => p.id === playerId);
    const group = document.createElement("section");
    group.className = "fao-group";
    const head = document.createElement("div");
    head.className = "fao-group-head";
    const name = document.createElement("a");
    name.className = "player-name-link";
    name.href = profileUrl(playerId);
    name.textContent = offers[0].playerName;
    const details = [player?.position, player && playerAge(player) !== null ? `Age ${playerAge(player)}` : "", player && !player.restricted ? faTypeInfo(player).text : ""].filter(Boolean).join(" · ");
    head.append(name, textEl("span", "fao-group-meta", details), textEl("span", "fa-offer-count", `${offers.length} offer${offers.length === 1 ? "" : "s"}`));
    if (player && player.team !== freeAgentTeamId) head.append(textEl("span", "fao-warning", `No longer a free agent (now ${player.team})`));
    if (player?.restricted) head.append(textEl("span", `fa-restricted is-${player.restricted.kind}`, restrictedLabel(player.restricted)));
    group.append(head, ...offers.map(offerRow));
    return group;
  }));
  if (!groups.size) faoOpen.append(emptyNote("No free agent offers are waiting."));

  renderRestricted();
  const history = (officeData.faOffers || []).filter((o) => o.status !== "pending" && o.status !== "matching")
    .sort((a, b) => (b.decidedAt || b.createdAt).localeCompare(a.decidedAt || a.createdAt)).slice(0, 30);
  faoHistory.replaceChildren(...history.map((offer) => {
    const card = document.createElement("article");
    card.className = `fa-offer is-${offer.status}`;
    const head = document.createElement("div");
    head.className = "fa-offer-head";
    const who = document.createElement("strong");
    const link = document.createElement("a");
    link.className = "player-name-link";
    link.href = profileUrl(offer.playerId);
    link.textContent = offer.playerName;
    who.append(link);
    const team = textEl("span", "txn-team", offer.teamId);
    team.title = teamName(offer.teamId);
    head.append(who, team, textEl("span", "fa-offer-status", { accepted: "Accepted", declined: "Declined", withdrawn: "Withdrawn", matched: "Matched" }[offer.status]));
    card.dataset.offerId = offer.id;
    card.append(head, textEl("p", "fa-offer-terms", faOfferTerms(offer)),
      textEl("p", "fa-offer-meta", [`Decided ${when(offer.decidedAt || offer.createdAt)}`, offer.decisionNote || ""].filter(Boolean).join(" · ")));
    if (offer.status === "accepted" || offer.status === "matched") {
      const copy = textEl("button", "workspace-button fa-offer-withdraw", "Copy announcement");
      copy.type = "button";
      copy.dataset.action = "copy-announcement";
      card.append(copy);
    }
    return card;
  }));
  if (!history.length) faoHistory.append(emptyNote("No decisions yet."));
  refreshNavNotifications();
}

faoOpen.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-action]");
  const id = button?.closest("[data-offer-id]")?.dataset.offerId;
  if (!id || !canSave) return;
  // Re-read storage so a decision never overwrites changes made in another tab.
  try { officeData = readStoredOffice() || officeData; } catch { faoStatus.textContent = "Saved data could not be read. No changes were made."; return; }
  const offer = pendingFaOffers(officeData).find((o) => o.id === id);
  if (!offer) { faoStatus.textContent = "That offer was already decided or withdrawn."; render(); return; }
  const now = new Date().toISOString();

  if (button.dataset.action === "decline") {
    const ok = await confirmAction(`Decline the ${teamName(offer.teamId)} offer to ${offer.playerName}?`, { confirmLabel: "Decline offer", danger: true });
    if (!ok) return;
    Object.assign(offer, { status: "declined", decidedAt: now, decisionNote: "Declined by the commissioner" });
    save(`The ${teamName(offer.teamId)} offer to ${offer.playerName} was declined.`);
    render();
    return;
  }

  const others = pendingFaOffers(officeData).filter((o) => o.playerId === offer.playerId && o.id !== offer.id);
  const entry = (officeData.contractPlayers || []).find((p) => p.id === offer.playerId && p.team === freeAgentTeamId);
  if (entry?.restricted && entry.restricted.teamId !== offer.teamId) {
    const r = entry.restricted;
    if (isExclusiveRestricted(r) && offer.teamId !== r.teamId) { faoStatus.textContent = `${offer.playerName} is ${r.kind === "tag" ? "on an exclusive franchise tag" : "an exclusive-rights free agent"}; only the ${teamName(r.teamId)} can sign him. Decline this offer.`; return; }
    const sure = await confirmAction(`Accept the ${teamName(offer.teamId)} offer sheet for ${offer.playerName} (${faOfferTerms(offer)})? He's ${r.kind === "tag" ? `on a ${tagLevels[r.level].toLowerCase()}` : "a restricted free agent"}, so the ${teamName(r.teamId)} then get to match it. If they don't, he signs with ${offer.teamId} and ${offer.teamId} sends ${r.teamId} ${rfaCompensationText(entry)}.${others.length ? ` ${others.length} other open offer${others.length === 1 ? "" : "s"} for him will be declined.` : ""}`, { confirmLabel: "Accept offer sheet" });
    if (!sure) return;
    startOfferSheet(officeData, offer, entry);
    save(`${offer.playerName} signed the ${offer.teamId} offer sheet. The ${teamName(r.teamId)} can match it on their team page (Expiring Contracts) or you can decide below.`);
    render();
    return;
  }
  const ok = await confirmAction(`Accept the ${teamName(offer.teamId)} offer and sign ${offer.playerName} (${faOfferTerms(offer)})?${others.length ? ` ${others.length} other open offer${others.length === 1 ? "" : "s"} for him will be declined.` : ""}`, { confirmLabel: "Accept and sign" });
  if (!ok) return;
  const before = JSON.stringify(officeData);
  const signedPosition = (officeData.contractPlayers || []).find((p) => p.id === offer.playerId)?.position || "";
  const txn = signFreeAgent(officeData, offer.playerId, offer.teamId, offer, localDateString(), " · free agent offer accepted");
  if (!txn) {
    faoStatus.textContent = `${offer.playerName} is no longer a free agent, so the offer can't be accepted. Decline it instead.`;
    officeData = JSON.parse(before);
    return;
  }
  Object.assign(offer, { status: "accepted", decidedAt: now, decisionNote: "Accepted by the commissioner", position: String(signedPosition).slice(0, 8) || undefined });
  if (!offer.position) delete offer.position;
  for (const other of others) Object.assign(other, { status: "declined", decidedAt: now, decisionNote: `${offer.playerName} signed with ${offer.teamId}` });
  if (!save(`${offer.playerName} signed with the ${teamName(offer.teamId)}: ${faOfferTerms(offer)}.${others.length ? ` ${others.length} other offer${others.length === 1 ? " was" : "s were"} declined.` : ""} He's on the ${offer.teamId} salary sheet with these cap hits: ${contractSeasonBreakdown(offer, faSigningYear(officeData)).map((b) => `${b.year} ${formatCurrency(breakdownCapHit(b))}`).join(", ")}${voidBonusFor(offer, faSigningYear(officeData)) ? `, plus ${formatCurrency(voidBonusFor(offer, faSigningYear(officeData)).amount)} on void years from ${voidBonusFor(offer, faSigningYear(officeData)).year} (dead cap then unless he's extended)` : ""}.`)) {
    officeData = loadStoredOfficeData(JSON.parse(before));
    render();
    return;
  }
  render();
  showAnnouncement(offer);
});

// Restricted free agents (tendered ERFAs / RFAs), offer sheets waiting on a match, and signing tenders.
function renderRestricted() {
  const panel = document.querySelector("#rfa-admin-panel");
  const list = restrictedFreeAgents(officeData).sort((a, b) => a.restricted.teamId.localeCompare(b.restricted.teamId) || a.name.localeCompare(b.name));
  panel.hidden = !list.length;
  document.querySelector("#rfa-sign-all").disabled = !canSave || !list.some((p) => !matchingOfferFor(officeData, p.id));
  document.querySelector("#rfa-admin-list").replaceChildren(...list.map((p) => {
    const r = p.restricted, sheet = matchingOfferFor(officeData, p.id);
    const row = document.createElement("article");
    row.className = `rfa-row${sheet ? " has-sheet" : ""}`;
    row.dataset.playerId = p.id;
    const name = document.createElement("a");
    name.className = "player-name-link";
    name.href = profileUrl(p.id);
    name.textContent = p.name;
    const body = document.createElement("div");
    body.className = "rfa-row-body";
    body.append(name, textEl("span", "fao-group-meta", [p.position, playerAge(p) !== null ? `Age ${playerAge(p)}` : ""].filter(Boolean).join(" · ")),
      textEl("span", `fa-restricted is-${r.kind}`, restrictedLabel(r)), textEl("span", "rfa-amount", `Tender ${formatCurrency(r.amount)}`));
    const offers = pendingFaOffers(officeData).filter((o) => o.playerId === p.id).length;
    body.append(textEl("p", "fa-offer-meta", sheet ? `Offer sheet from ${sheet.teamId}: ${faOfferTerms(sheet)}. If ${r.teamId} doesn't match, ${sheet.teamId} sends ${rfaCompensationText(p)}.`
      : offers ? `${offers} open offer${offers === 1 ? "" : "s"} in the inbox below.` : "No offers."));
    row.append(body);
    if (canSave) {
      const actions = document.createElement("div");
      actions.className = "fao-actions";
      const btn = (label, action, cls) => { const b = textEl("button", cls, label); b.type = "button"; b.dataset.rfa = action; if (sheet) b.dataset.offerId = sheet.id; return b; };
      if (sheet) actions.append(btn(`${r.teamId} matches`, "match", "button button-lime"), btn(`${r.teamId} doesn't match`, "nomatch", "workspace-button"));
      else actions.append(btn("Sign tender", "tender", "button button-lime"));
      row.append(actions);
    }
    return row;
  }));
}

document.querySelector("#rfa-admin-list").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-rfa]");
  if (!button || !canSave) return;
  try { officeData = readStoredOffice() || officeData; } catch { faoStatus.textContent = "Saved data could not be read. No changes were made."; return; }
  const playerId = button.closest("[data-player-id]").dataset.playerId;
  const p = restrictedFreeAgents(officeData).find((x) => x.id === playerId);
  if (!p) { render(); return; }
  const action = button.dataset.rfa;
  if (action === "tender") {
    const ok = await confirmAction(`Sign ${p.name} to his tender with the ${teamName(p.restricted.teamId)} (1 year, ${formatCurrency(p.restricted.amount)})?`, { confirmLabel: "Sign tender" });
    if (!ok) return;
    const result = signTender(officeData, playerId);
    if (result.error) { faoStatus.textContent = result.error; return; }
    save(`${result.name} signed his tender with the ${teamName(result.teamId)}: 1 year, ${formatCurrency(result.amount)}.`);
  } else {
    const sheet = matchingOfferFor(officeData, playerId);
    const match = action === "match";
    const ok = await confirmAction(match ? `The ${teamName(p.restricted.teamId)} match the ${sheet.teamId} offer sheet: ${p.name} signs with ${p.restricted.teamId} (${faOfferTerms(sheet)}).`
      : `The ${teamName(p.restricted.teamId)} don't match: ${p.name} signs with ${sheet.teamId} (${faOfferTerms(sheet)}), and ${sheet.teamId} sends ${p.restricted.teamId} ${rfaCompensationText(p)}.`, { confirmLabel: match ? "Match" : "Don't match" });
    if (!ok) return;
    const result = resolveOfferSheet(officeData, sheet.id, match);
    if (result.error) { faoStatus.textContent = result.error; return; }
    save(match ? `${p.name} stays: the ${teamName(result.teamId)} matched the offer sheet.` : `${p.name} signed with the ${teamName(result.teamId)}; ${result.pickNote}.`);
    if (!match) showAnnouncement(sheet);
  }
  render();
});

document.querySelector("#rfa-sign-all").addEventListener("click", async () => {
  if (!canSave) return;
  try { officeData = readStoredOffice() || officeData; } catch { return; }
  const left = restrictedFreeAgents(officeData).filter((p) => !matchingOfferFor(officeData, p.id));
  if (!left.length) return;
  const ok = await confirmAction(`End restricted free agency? ${left.length} player${left.length === 1 ? "" : "s"} sign${left.length === 1 ? "s" : ""} his tender with the team that tendered him. Their open offers are declined. Offer sheets still waiting on a match aren't touched.`, { confirmLabel: "Sign all tenders" });
  if (!ok) return;
  const signed = signAllTenders(officeData);
  save(`${signed.length} player${signed.length === 1 ? "" : "s"} signed ${signed.length === 1 ? "his tender" : "their tenders"}: ${signed.map((s) => `${s.name} (${s.teamId})`).join(", ")}.`);
  render();
});

function announcementFor(offer) {
  return signingAnnouncement(offer.teamId, offer.position, offer.playerName, offer);
}

// After accepting, the announcement is shown ready to copy into the league's channel.
function showAnnouncement(offer) {
  const box = document.querySelector("#fao-announcement");
  box.hidden = false;
  box.querySelector("pre").textContent = announcementFor(offer);
  box.dataset.offerId = offer.id;
  box.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

document.addEventListener("click", async (event) => {
  const button = event.target.closest('[data-action="copy-announcement"]');
  if (!button) return;
  const id = button.closest("[data-offer-id]")?.dataset.offerId;
  const offer = (officeData.faOffers || []).find((o) => o.id === id);
  if (!offer) return;
  const ok = await copyText(announcementFor(offer));
  const label = button.textContent;
  button.textContent = ok ? "Copied ✓" : "Couldn't copy";
  setTimeout(() => { button.textContent = label; }, 1800);
  if (!ok) faoStatus.textContent = "Your browser blocked copying. Select the announcement text and copy it yourself.";
});

function save(message) {
  try {
    writeStoredOffice(officeData);
    faoStatus.textContent = message;
    return true;
  } catch (error) {
    faoStatus.textContent = `Could not save: ${error.message}.`;
    return false;
  }
}

window.addEventListener("storage", (event) => {
  if (event.key !== officeStorageKey) return;
  try {
    officeData = event.newValue ? loadStoredOfficeData(JSON.parse(event.newValue)) : emptyOfficeData();
    render();
  } catch {
    faoStatus.textContent = "An update from another tab could not be read.";
  }
});

render();

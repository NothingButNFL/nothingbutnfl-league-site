// Waiver Wire (Front Office). Players a team releases (fewer than 4 accrued seasons) sit here for 24 hours;
// teams put in claims and the claim from the team highest in the waiver order wins. Logic lives in league-core.js
// (releaseToWaiversOrFreeAgency, waiverPriority, processWaiver).
const wwStatus = document.querySelector("#ww-status");
const wwNotice = document.querySelector("#ww-notice");
const wwOpen = document.querySelector("#ww-open");

let officeData = emptyOfficeData();
let canSave = siteMayEditPage(); // nfl.nbn.today: who may change this page (teams.js)
try {
  officeData = readStoredOffice() || emptyOfficeData();
} catch (error) {
  canSave = false;
  wwNotice.hidden = false;
  wwNotice.textContent = error instanceof SyntaxError
    ? "Saved league data could not be read, so claims can't be saved. It has not been overwritten."
    : `${error.message || "Browser storage is unavailable."} Claims can't be saved.`;
}
if (!Array.isArray(officeData.waivers)) officeData.waivers = [];

const wwEl = (tag, className, text) => { const e = document.createElement(tag); if (className) e.className = className; if (text !== undefined) e.textContent = text; return e; };

function wwSave(message) {
  try {
    writeStoredOffice(officeData);
    wwStatus.textContent = message;
    return true;
  } catch (error) {
    wwStatus.textContent = `Could not save: ${error.message}. Nothing was changed.`;
    officeData = readStoredOffice() || emptyOfficeData();
    if (!Array.isArray(officeData.waivers)) officeData.waivers = [];
    return false;
  }
}

function wwLogo(teamId) {
  const team = nflTeams.find(({ id }) => id === teamId);
  const wrap = wwEl("span", "leader-logo");
  if (!team) return wrap;
  const img = document.createElement("img");
  img.src = `https://a.espncdn.com/i/teamlogos/nfl/500/${team.logo}.png`;
  img.alt = "";
  img.loading = "lazy";
  img.addEventListener("error", () => { img.remove(); wrap.textContent = teamId; }, { once: true });
  wrap.append(img);
  return wrap;
}

function wwTimeLeft(entry) {
  const ms = Date.parse(entry.clearsAt) - Date.now();
  if (ms <= 0) return null;
  const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000);
  return h ? `${h}h ${m}m` : `${Math.max(1, m)}m`;
}

function wwCard(entry, order) {
  const card = wwEl("article", "management-panel ww-card");
  card.dataset.waiver = entry.id;
  // Head: photo, name, position / experience, waived by
  const head = wwEl("div", "ww-card-head");
  const photo = wwEl("span", "ww-photo");
  const src = entry.profile ? profilePhotoSrc(playerProfile({ profile: entry.profile })) : "";
  if (src) { const img = document.createElement("img"); img.src = src; img.alt = ""; img.addEventListener("error", () => { img.remove(); photo.append(wwLogo(entry.fromTeam)); }, { once: true }); photo.append(img); }
  else photo.append(wwLogo(entry.fromTeam));
  const who = wwEl("div", "ww-who");
  who.append(wwEl("strong", "ww-name", entry.playerName));
  const meta = [entry.position, entry.experience === null || entry.experience === undefined ? "" : `${entry.experience} accrued season${entry.experience === 1 ? "" : "s"}`].filter(Boolean).join(" · ");
  if (meta) who.append(wwEl("span", "ww-meta", meta));
  const by = wwEl("span", "ww-by");
  by.append("Waived by ", wwLogo(entry.fromTeam), ` ${teamName(entry.fromTeam)}`);
  who.append(by);
  const left = wwTimeLeft(entry);
  const clock = wwEl("span", `ww-clock${left ? "" : " is-ready"}`, left ? `Clears in ${left}` : "Waiver period over");
  clock.title = `Released ${new Date(entry.releasedAt).toLocaleString()} · clears ${new Date(entry.clearsAt).toLocaleString()}`;
  head.append(photo, who, clock);
  if (entry.psTeam) {
    const ps = wwEl("p", "ww-ps-note");
    ps.append(wwEl("b", "", "Waived to the practice squad. "), `If no team claims him, he signs to the ${teamName(entry.psTeam)} practice squad.`);
    head.append(ps);
  }

  // Contract a claiming team takes on
  const contract = wwEl("div", "ww-contract");
  const rows = entry.seasons.filter((s) => s.baseSalary || s.rosterBonus);
  if (rows.length) {
    const table = wwEl("table", "ww-contract-table");
    const thead = table.createTHead().insertRow();
    for (const label of ["SEASON", "BASE SALARY", "ROSTER BONUS", "CAP HIT FOR CLAIMER"]) thead.append(wwEl("th", "", label));
    const body = table.createTBody();
    for (const s of rows) {
      const tr = body.insertRow();
      for (const v of [String(s.year), formatCurrency(s.baseSalary), formatCurrency(s.rosterBonus), formatCurrency(s.baseSalary + s.rosterBonus)]) tr.insertCell().textContent = v;
    }
    contract.append(wwEl("p", "ww-contract-note", `A claiming team takes on only his base salary and roster bonuses for the seasons he has left. His dead cap (prorated bonus and guarantees) stays with ${teamName(entry.fromTeam)}.`), table);
  } else contract.append(wwEl("p", "ww-contract-note", "No salary left on his contract."));

  // Claims, in waiver order. Only the Commissioner sees every team's claims; everyone else (Co-Commissioners too)
  // sees just their own team's (wwVisibleClaims).
  const claimsBox = wwEl("div", "ww-claims");
  const allSorted = [...entry.claims].sort((a, b) => order.indexOf(a.teamId) - order.indexOf(b.teamId));
  const sorted = wwVisibleClaims(allSorted);
  claimsBox.append(wwEl("h4", "", wwSeesAllClaims ? `Claims (${sorted.length})` : "Your claim"));
  if (!wwSeesAllClaims) claimsBox.append(wwEl("p", "ww-claims-private", "Claims are private: only the Commissioner sees which teams have claimed a player. The highest team in the waiver order gets him."));
  if (sorted.length) {
    const list = wwEl("ol", "ww-claim-list");
    sorted.forEach((c, i) => {
      const li = wwEl("li", i === 0 ? "is-leading" : "");
      li.append(wwEl("b", "ww-claim-rank", `#${order.indexOf(c.teamId) + 1}`), wwLogo(c.teamId), wwEl("span", "", teamName(c.teamId)));
      if (i === 0 && wwSeesAllClaims) li.append(wwEl("small", "ww-lead-tag", "LEADING"));
      const remove = wwEl("button", "ww-claim-remove", "×");
      remove.type = "button";
      remove.dataset.action = "withdraw";
      remove.dataset.team = c.teamId;
      remove.title = `Withdraw ${c.teamId}'s claim`;
      remove.setAttribute("aria-label", remove.title);
      remove.disabled = !canSave;
      li.append(remove);
      list.append(li);
    });
    claimsBox.append(list);
  } else claimsBox.append(wwEl("p", "ww-no-claims", wwSeesAllClaims ? "No claims yet." : "You haven't put in a claim."));
  // Put in a claim
  const form = wwEl("div", "ww-claim-form");
  const select = document.createElement("select");
  select.className = "ww-team-select";
  select.setAttribute("aria-label", `Team claiming ${entry.playerName}`);
  select.append(new Option("Choose your team", ""), ...order.filter((id) => id !== entry.fromTeam && !sorted.some((c) => c.teamId === id))
    .map((id) => new Option(`#${order.indexOf(id) + 1} · ${teamName(id)}`, id)));
  siteLimitTeamSelect(select); // GMs claim for their own team only
  const claim = wwEl("button", "button button-lime", "Put in claim");
  claim.type = "button";
  claim.dataset.action = "claim";
  claim.disabled = !canSave;
  form.append(select, claim);
  claimsBox.append(form);

  // Commissioner
  const admin = wwEl("div", "ww-admin");
  // A Co-Commissioner runs waivers too, but without seeing the claims: the button doesn't name the leading team.
  const process = wwEl("button", "workspace-button", !wwSeesAllClaims ? "Process waiver"
    : sorted.length ? `Award to ${sorted[0].teamId}` : entry.psTeam ? `Sign to ${entry.psTeam} practice squad` : "Clear to free agency");
  process.type = "button";
  process.dataset.action = "process";
  process.disabled = !canSave;
  process.title = left ? `The waiver period has ${left} left. You can still process it now.` : "";
  const cancel = wwEl("button", "workspace-button ww-cancel", "Remove from wire");
  cancel.type = "button";
  cancel.dataset.action = "remove";
  cancel.disabled = !canSave;
  cancel.title = "Takes him off waivers without sending him anywhere (e.g. the release was a mistake).";
  admin.append(wwEl("span", "panel-index", "COMMISSIONER"), process, cancel);

  card.append(head, contract, claimsBox);
  if (siteIsCommissioner()) card.append(admin); // Commissioner and Co-Commissioner only
  return card;
}

// Who may see every team's waiver claims: the Commissioner only (not a Co-Commissioner). Others see their own team's.
const wwSeesAllClaims = typeof siteIsHeadCommissioner === "function" ? siteIsHeadCommissioner() : siteIsCommissioner();
function wwVisibleClaims(claims) {
  if (wwSeesAllClaims) return claims;
  const mine = String(siteMe().teamId || "").toUpperCase();
  return mine ? claims.filter((c) => c.teamId === mine) : [];
}

function wwRender() {
  const order = waiverPriority(officeData).map(({ id }) => id);
  const open = openWaivers(officeData).sort((a, b) => Date.parse(a.clearsAt) - Date.parse(b.clearsAt));
  wwOpen.replaceChildren(...open.map((entry) => wwCard(entry, order)));
  document.querySelector("#ww-empty").hidden = open.length > 0;
  const expired = open.filter((w) => waiverExpired(w));
  const all = document.querySelector("#ww-process-all");
  all.hidden = !expired.length || !canSave || !siteIsCommissioner();
  all.textContent = `Process all expired waivers (${expired.length})`;
  // Claims from before the "remaining base salary" rule (commissioners)
  const reprice = siteIsCommissioner() && canSave ? earlierClaimsToReprice(officeData) : [];
  document.querySelector("#ww-reprice").hidden = !reprice.length;
  document.querySelector("#ww-reprice-go").hidden = !reprice.some((i) => !i.skip);
  document.querySelector("#ww-reprice-list").replaceChildren(...reprice.map((i) => wwEl("li", i.skip ? "is-skip" : "",
    i.skip ? `${i.name} (${i.from} → ${i.to}): can't re-price, ${i.skip}.`
      : `${i.name} (${i.from} → ${i.to}): waived after ${i.weeks} week${i.weeks === 1 ? "" : "s"} paid. ${i.to} cap hit ${formatCurrency(i.waiver.seasons.find((x) => x.year === i.year).baseSalary)} → ${formatCurrency(i.newSeason.baseSalary)}; ${formatCurrency(i.paid)} goes on the ${i.from} dead cap.`)));

  // Waiver order
  const claimsFor = new Map();
  for (const w of open) for (const c of wwVisibleClaims(w.claims)) claimsFor.set(c.teamId, (claimsFor.get(c.teamId) || 0) + 1);
  const basis = waiverBasis(officeData);
  document.querySelector("#ww-order-basis").textContent = basis.kind === "draft"
    ? `Weeks 1–${waiverDraftWeeks}: the ${basis.year} draft order (the team that picked first claims first). From week ${waiverDraftWeeks + 1}, worst record first. It's week ${basis.week}.`
    : basis.missingDraft
      ? `Weeks 1–${waiverDraftWeeks} use the ${basis.year} draft order, but it isn't set yet (Season Information › Draft), so this is worst record first for now.`
      : `From week ${waiverDraftWeeks + 1}: worst record first in the current standings. (Weeks 1–${waiverDraftWeeks} follow the ${basis.year} draft order.)`;
  document.querySelector("#ww-order").replaceChildren(...waiverPriority(officeData).map(({ id, record }, i) => {
    const li = wwEl("li");
    li.append(wwEl("b", "ww-order-rank", String(i + 1)), wwLogo(id), wwEl("span", "ww-order-team", teamName(id)), wwEl("span", "ww-order-record", `${record.w}-${record.l}${record.t ? `-${record.t}` : ""}`));
    if (claimsFor.get(id)) li.append(wwEl("small", "ww-order-claims", `${claimsFor.get(id)} claim${claimsFor.get(id) === 1 ? "" : "s"}`));
    return li;
  }));

  // History
  const done = officeData.waivers.filter((w) => w.status === "claimed" || w.status === "cleared" || w.status === "practice-squad")
    .sort((a, b) => String(b.processedAt).localeCompare(String(a.processedAt))).slice(0, 25);
  const history = document.querySelector("#ww-history");
  history.replaceChildren(...done.map((w) => {
    const li = wwEl("li", `is-${w.status}`);
    li.append(wwLogo(w.status === "claimed" ? w.awardedTo : w.fromTeam));
    const text = wwEl("span");
    text.append(wwEl("b", "", w.playerName), w.position ? ` (${w.position})` : "",
      w.status === "claimed" ? ` claimed by ${teamName(w.awardedTo)} from ${w.fromTeam}`
        : w.status === "practice-squad" ? ` cleared waivers · signed to the ${teamName(w.fromTeam)} practice squad`
        : ` cleared waivers (released by ${w.fromTeam}) · free agent`);
    li.append(text, wwEl("small", "", w.processedAt ? new Date(w.processedAt).toLocaleDateString() : ""));
    return li;
  }));
  if (!done.length) history.append(wwEl("li", "ww-none", "No waiver results yet."));
}

wwOpen.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-action]");
  const card = button?.closest("[data-waiver]");
  if (!button || !card || !canSave) return;
  const entry = officeData.waivers.find((w) => w.id === card.dataset.waiver && w.status === "open");
  if (!entry) return;
  const action = button.dataset.action;
  if (action === "claim") {
    const teamId = card.querySelector(".ww-team-select").value;
    if (!teamId) { wwStatus.textContent = "Choose the team putting in the claim."; card.querySelector(".ww-team-select").focus(); return; }
    // A team that already claimed him (not shown to non-Commissioners) isn't added twice.
    if (!entry.claims.some((c) => c.teamId === teamId)) entry.claims.push({ teamId, at: new Date().toISOString() });
    const order = waiverPriority(officeData).map(({ id }) => id);
    wwSave(`${teamName(teamId)} put in a claim for ${entry.playerName} (#${order.indexOf(teamId) + 1} in the waiver order).`);
  } else if (action === "withdraw") {
    entry.claims = entry.claims.filter((c) => c.teamId !== button.dataset.team);
    wwSave(`${teamName(button.dataset.team)} withdrew their claim for ${entry.playerName}.`);
  } else if (action === "process") {
    const left = wwTimeLeft(entry);
    const leader = [...entry.claims].sort((a, b) => { const o = waiverPriority(officeData).map(({ id }) => id); return o.indexOf(a.teamId) - o.indexOf(b.teamId); })[0];
    const what = !wwSeesAllClaims ? `Process the waiver for ${entry.playerName}? He goes to the claiming team highest in the waiver order${entry.psTeam ? `; with no claims he signs to the ${teamName(entry.psTeam)} practice squad` : "; with no claims he becomes a free agent"}.`
      : leader ? `Award ${entry.playerName} to the ${teamName(leader.teamId)}? He goes on their salary sheet with his remaining base salary and roster bonuses; the dead cap stays with ${teamName(entry.fromTeam)}.`
      : entry.psTeam ? `No team claimed ${entry.playerName}. Sign him to the ${teamName(entry.psTeam)} practice squad?` : `No team claimed ${entry.playerName}. Clear him to free agency?`;
    if (!await confirmAction(`${what}${left ? ` His waiver period still has ${left} left.` : ""}`, { confirmLabel: !wwSeesAllClaims ? "Process waiver" : leader ? `Award to ${leader.teamId}` : entry.psTeam ? "Sign to practice squad" : "Clear to free agency" })) return;
    wwSave(processWaiver(officeData, entry));
  } else if (action === "remove") {
    if (!await confirmAction(`Take ${entry.playerName} off waivers? He won't go to any team or to free agency. His release (and its dead cap) stays recorded.`, { confirmLabel: "Remove from wire", danger: true })) return;
    entry.status = "removed";
    entry.processedAt = new Date().toISOString();
    wwSave(`${entry.playerName} was taken off waivers.`);
  }
  wwRender();
});

document.querySelector("#ww-reprice-go").addEventListener("click", async () => {
  const items = earlierClaimsToReprice(officeData).filter((i) => !i.skip);
  if (!items.length || !canSave) return;
  if (!await confirmAction(`Re-price ${items.length} earlier waiver claim${items.length === 1 ? "" : "s"}? Each claiming team keeps only what's left of the player's base salary, and the salary already paid goes on the waiving team's dead cap. Each one is logged as a transaction.`, { confirmLabel: "Re-price" })) return;
  const done = repriceEarlierClaims(officeData);
  wwSave(`Re-priced ${done.length} waiver claim${done.length === 1 ? "" : "s"}.`);
  wwRender();
});

document.querySelector("#ww-process-all").addEventListener("click", async () => {
  const expired = openWaivers(officeData).filter((w) => waiverExpired(w));
  if (!expired.length || !canSave) return;
  if (!await confirmAction(`Process ${expired.length} expired waiver${expired.length === 1 ? "" : "s"}? Each goes to the claiming team highest in the waiver order, or clears to free agency.`, { confirmLabel: "Process all" })) return;
  const messages = expired.map((w) => processWaiver(officeData, w));
  wwSave(messages.join(" "));
  wwRender();
});

window.addEventListener("storage", (event) => {
  if (event.key !== officeStorageKey) return;
  try {
    officeData = event.newValue ? loadStoredOfficeData(JSON.parse(event.newValue)) : emptyOfficeData();
    if (!Array.isArray(officeData.waivers)) officeData.waivers = [];
    wwRender();
  } catch { wwStatus.textContent = "An update from another tab could not be read."; }
});

// Keep the countdowns current.
// Skipped while someone is choosing a team, so a half-made claim isn't wiped.
setInterval(() => {
  const busy = wwOpen.contains(document.activeElement) || [...wwOpen.querySelectorAll(".ww-team-select")].some((s) => s.value) || document.querySelector("dialog[open]");
  if (!document.hidden && !busy) wwRender();
}, 60000);
wwRender();

// Expired waivers process on their own (league-core.js waiverAutoProcess): now, and the moment a timer runs out while
// this page is open.
function wwAutoProcess() {
  waiverAutoProcess((data, messages) => {
    officeData = data;
    if (!Array.isArray(officeData.waivers)) officeData.waivers = [];
    wwStatus.textContent = `Waiver period over, processed automatically: ${messages.join(" ")}`;
    wwRender();
  });
}
wwAutoProcess();
setInterval(wwAutoProcess, 15000);

// Free Agency › Upcoming free agents: everyone on a roster whose contract ends after the season being played
// (expiringContracts in league-core.js), with his free agent type when it ends, this season's cap hit, and whether
// he's been tendered or has an extension offer in. Uses free-agency.js (officeData) and league-core.js.
const fauRows = document.querySelector("#fau-rows");
const fauSort = { key: "ovr", dir: -1 };
const fauTypeText = { ufa: "UFA", rfa: "RFA", erfa: "ERFA" };
const fauTypeTitle = { ufa: "Unrestricted: any team can sign him", rfa: "Restricted: his team can tender him and match offer sheets", erfa: "Exclusive rights: if tendered, only his team can sign him" };
const fauEl = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

function fauStatus(player, status, next) {
  const tender = tenderFor(officeData, player.id, next);
  if (tender) return { text: `${tenderLabel(tender)} · ${formatCurrency(tender.amount)}`, rank: 3, cls: "is-tendered" };
  const ext = (officeData.extensionOffers || []).find((o) => o.playerId === player.id && o.status === "pending");
  if (ext) return { text: `Extension offer in (${ext.years} yr${ext.years === 1 ? "" : "s"})`, rank: 2, cls: "is-extension" };
  return { text: status === "ufa" ? "Not re-signed" : "Not tendered", rank: 1, cls: "",
    title: status === "ufa" ? "He becomes a free agent unless his team re-signs him" : "He becomes a free agent unless his team tenders or re-signs him" };
}

function renderUpcoming() {
  if (!fauRows) return;
  const year = closingLeagueYear(officeData), next = year + 1;
  const started = isLeagueYearStarted(officeData, next);
  document.querySelector("#fau-intro").textContent = started
    ? `The ${next} league year has started, so these players are already in the free agent pool (Free agents tab).`
    : `Players whose contracts end after the ${year} season. Unless they're re-signed (or tendered, for ERFAs and RFAs), they become free agents when the commissioner starts the ${next} league year.`;
  const all = expiringContracts(officeData, year).map((e) => {
    const entry = seasonEntry(e.player, year) || {};
    return { ...e, pos: entry.position || e.player.position || "", cap: entry.baseSalary !== undefined ? capHitFor(entry) : null, st: fauStatus(e.player, e.status, next) };
  });
  // Filters (kept across renders).
  const teamSel = document.querySelector("#fau-team"), posSel = document.querySelector("#fau-pos"), typeSel = document.querySelector("#fau-type");
  const keep = [teamSel.value, posSel.value];
  const teams = [...new Set(all.map((e) => e.teamId))].sort();
  teamSel.replaceChildren(new Option("All teams", ""), ...teams.map((id) => new Option(`${id} · ${teamName(id)}`, id)));
  const groups = [...new Set(all.map((e) => positionGroupFor(e.pos)))];
  posSel.replaceChildren(new Option("All positions", ""), ...rosterPositionGroups.filter(([k]) => groups.includes(k)).map(([k, label]) => new Option(label, k)), ...(groups.includes("OTHER") ? [new Option("Other / not set", "OTHER")] : []));
  teamSel.value = teams.includes(keep[0]) ? keep[0] : "";
  posSel.value = groups.includes(keep[1]) ? keep[1] : "";
  const query = document.querySelector("#fau-search").value.trim().toLowerCase();
  const shown = all.filter((e) => (!teamSel.value || e.teamId === teamSel.value) && (!posSel.value || positionGroupFor(e.pos) === posSel.value) &&
    (!typeSel.value || e.status === typeSel.value) && (!query || e.player.name.toLowerCase().includes(query)));
  const ovr = currentOveralls(officeData, shown.map((e) => e.player.id));
  const value = (e) => ({ name: e.player.name, team: e.teamId, pos: e.pos, ovr: ovr[e.player.id] ?? null, age: playerAge(e.player), accrued: e.accrued,
    type: fauTypeText[e.status], cap: e.cap, status: e.st.rank })[fauSort.key] ?? null;
  shown.sort((a, b) => sortValues(value(a), value(b), fauSort.dir) || a.player.name.localeCompare(b.player.name));
  sortableHeads(document.querySelector(".fau-table"), fauSort, renderUpcoming);
  document.querySelector("#fau-count").textContent = String(shown.length);
  const empty = document.querySelector("#fau-empty");
  empty.hidden = shown.length > 0;
  empty.textContent = all.length ? "No upcoming free agents match these filters." : `No contracts end after ${year}.`;
  fauRows.replaceChildren(...shown.map((e) => {
    const tr = document.createElement("tr");
    tr.dataset.playerId = e.player.id;
    const link = fauEl("a", "player-name-link", e.player.name);
    link.href = profileUrl(e.player.id);
    tr.insertCell().append(link);
    const team = fauEl("a", "fau-team-link", e.teamId);
    team.href = `team.html?team=${encodeURIComponent(e.teamId)}`;
    team.title = teamName(e.teamId);
    tr.insertCell().append(team);
    tr.insertCell().textContent = e.pos || "—";
    const o = tr.insertCell(); o.className = "fa-ovr"; o.textContent = ovr[e.player.id] ?? "—";
    const age = playerAge(e.player);
    tr.insertCell().textContent = age === null ? "—" : String(age);
    tr.insertCell().textContent = e.accrued === null ? "—" : String(e.accrued);
    const type = fauEl("span", `exp-status exp-${e.status}`, fauTypeText[e.status]);
    type.title = e.accrued === null ? "Set his years of experience to work out his type" : fauTypeTitle[e.status];
    tr.insertCell().append(type);
    tr.insertCell().textContent = e.cap === null ? "—" : shortMoney(e.cap);
    const st = fauEl("span", `fau-status ${e.st.cls}`.trim(), e.st.text);
    if (e.st.title) st.title = e.st.title;
    tr.insertCell().append(st);
    return tr;
  }));
}

// Tabs: Free agents (the market) and Upcoming free agents; #upcoming in the address opens the second.
function faShowView(view) {
  document.querySelectorAll(".fa-view-tabs [data-fa-view]").forEach((t) => { const on = t.dataset.faView === view; t.classList.toggle("is-active", on); t.setAttribute("aria-selected", String(on)); });
  document.querySelector("#fa-view-market").hidden = view !== "market";
  document.querySelector("#fa-view-upcoming").hidden = view !== "upcoming";
  if (view === "upcoming") renderUpcoming();
}
document.querySelector(".fa-view-tabs")?.addEventListener("click", (event) => {
  const tab = event.target.closest("[data-fa-view]");
  if (!tab) return;
  faShowView(tab.dataset.faView);
  history.replaceState(null, "", tab.dataset.faView === "upcoming" ? "#upcoming" : location.pathname + location.search);
});
for (const id of ["#fau-search", "#fau-team", "#fau-pos", "#fau-type"]) document.querySelector(id)?.addEventListener(id === "#fau-search" ? "input" : "change", renderUpcoming);
window.addEventListener("storage", () => { if (!document.querySelector("#fa-view-upcoming").hidden) renderUpcoming(); });
if (location.hash === "#upcoming") faShowView("upcoming");

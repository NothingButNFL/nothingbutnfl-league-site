// Season Information › Draft: the Draft Order panel.
// Which draft: until the regular season begins it's this league year's draft (the one just held, or about to be);
// once the regular season begins it switches to the next draft.
// Where the order comes from: the draft order the commissioner set in the draft room when there is one (with the
// selections made), else the picks recorded for that draft, else it's worked out from the standings (NFL rules):
//  - Teams outside the playoffs pick 1–18, worst record first; teams in the playoffs pick 19–32 by how far they went
//    (Wild Card losers, then Divisional, then Conference Championship losers, Super Bowl loser 31st, champion 32nd).
//    Before the playoffs start, the current playoff seeds are the playoff teams.
//  - Ties: lower strength of schedule (opponents' combined win %) picks first, then alphabetical (coin toss).
//  - Every round follows the round-1 order. Each pick shows its current owner from Draft Pick Manager.
// It updates on its own as box scores, scores and standings change (the page re-renders when the league data changes).

const doRoundsShown = 7;
let doRound = 1;

function doTeamCell(owner, original) {
  const td = document.createElement("td");
  const cell = document.createElement("div");
  cell.className = "do-team";
  td.append(cell);
  cell.append(drTeamTag(owner));
  const name = document.createElement("span");
  name.className = "do-team-name";
  name.textContent = teamName(owner);
  cell.append(name);
  if (original && original !== owner) {
    const via = document.createElement("small");
    via.className = "do-via";
    via.textContent = `via ${original}`;
    cell.append(via);
  }
  return td;
}

function renderDraftOrder() {
  const box = document.querySelector("#do-section");
  if (!box) return;
  const data = readStoredOffice() || officeData;
  if (!data) return;
  const year = draftOrderYear(data);
  const title = box.querySelector("#do-title");
  const note = box.querySelector("#do-note");
  const tabs = box.querySelector("#do-rounds");
  const body = box.querySelector("#do-body");
  const head = box.querySelector("#do-head");
  title.textContent = `${year} Draft Order`;

  const official = draftOrderFor(data, year);
  const history = (data.draftHistory || []).filter((d) => d.year === year);
  let rounds, rowsFor, columns;
  if (official.length || history.length) {
    // The order set in the draft room (or the recorded picks), with the selections made so far.
    const made = new Map(history.map((d) => [d.pick, d]));
    const slots = official.length ? official : [...history].sort((a, b) => a.pick - b.pick);
    rounds = [...new Set(slots.map((s) => s.round))].sort((a, b) => a - b);
    columns = ["Pick", "Team", "Selection"];
    rowsFor = (round) => slots.filter((s) => s.round === round).map((s) => {
      const tr = document.createElement("tr");
      const pick = document.createElement("td");
      pick.className = "do-pick";
      pick.textContent = `${s.pick}${s.compensatory ? "*" : ""}`;
      const d = made.get(s.pick);
      const sel = document.createElement("td");
      sel.className = "do-sel";
      sel.textContent = d ? [d.player, d.position, d.college].filter(Boolean).join(" · ") : "—";
      tr.append(pick, doTeamCell(d?.teamId || s.teamId, d?.fromTeam || s.fromTeam), sel);
      return tr;
    });
    note.textContent = inRegularSeasonOrLater(data)
      ? "The draft order set in the draft room."
      : history.length >= (official.length || 1) && history.length
        ? `The ${year} draft, as it went. The next draft's order shows here once the regular season begins.`
        : "The draft order set in the draft room. Picks fill in as they're made.";
  } else {
    const order = draftProjectedOrder(data);
    const anyPlayed = order.some((r) => r.rec.w + r.rec.l + r.rec.t > 0);
    rounds = Array.from({ length: doRoundsShown }, (_, i) => i + 1);
    columns = ["Pick", "Team", "Record", "SOS", ""];
    rowsFor = (round) => order.map((r, i) => {
      const tr = document.createElement("tr");
      if (round === 1 && i === 18) tr.classList.add("do-split");
      const pick = document.createElement("td");
      pick.className = "do-pick";
      pick.textContent = String((round - 1) * 32 + i + 1);
      const record = document.createElement("td");
      record.textContent = `${r.rec.w}-${r.rec.l}${r.rec.t ? `-${r.rec.t}` : ""}`;
      const sos = document.createElement("td");
      sos.className = "do-sos";
      sos.textContent = r.sos.toFixed(3).replace(/^0/, "");
      const tag = document.createElement("td");
      tag.className = "do-note";
      tag.textContent = round === 1 ? r.note : "";
      tr.append(pick, doTeamCell(draftPickOwner(data, year, round, r.team), r.team), record, sos, tag);
      return tr;
    });
    note.textContent = !anyPlayed
      ? "No games yet this season. The order fills in from the standings once games are played."
      : !inRegularSeasonOrLater(data)
        ? "From last season's final standings and playoffs (non-playoff teams 1–18, worst record first, then playoff teams by how far they went), until the commissioner sets the order in the draft room. The next draft's order shows here once the regular season begins."
      : leaguePhase(data).id === "postseason"
        ? "From the final standings and the playoffs: non-playoff teams pick 1–18 (worst record first), then playoff teams by how far they went. Ties go to the lower strength of schedule (SOS). Updates as results come in."
        : "Projected from the current standings: teams outside the playoff picture pick 1–18 (worst record first), the current playoff seeds 19–32. Ties go to the lower strength of schedule (SOS). Updates as games are logged.";
  }

  if (!rounds.includes(doRound)) doRound = rounds[0] || 1;
  tabs.replaceChildren(...rounds.map((r) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `do-round${r === doRound ? " is-active" : ""}`;
    b.dataset.round = String(r);
    b.textContent = `Round ${r}`;
    b.setAttribute("aria-pressed", String(r === doRound));
    return b;
  }));
  head.replaceChildren(...columns.map((c) => { const th = document.createElement("th"); th.textContent = c; return th; }));
  const rows = rowsFor(doRound);
  if (!rows.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = columns.length;
    td.className = "empty-state";
    td.textContent = "No picks in this round.";
    tr.append(td);
    body.replaceChildren(tr);
  } else body.replaceChildren(...rows);
}

document.querySelector("#do-rounds")?.addEventListener("click", (event) => {
  const b = event.target.closest("[data-round]");
  if (!b) return;
  doRound = Number(b.dataset.round);
  renderDraftOrder();
});
window.addEventListener("storage", (event) => { if (event.key === officeStorageKey) renderDraftOrder(); });
// Saves made on this page (the draft room) don't fire "storage", so check for changes every few seconds too.
let doLastSaved = localStorage.getItem(officeStorageKey);
setInterval(() => {
  if (document.hidden) return;
  const now = localStorage.getItem(officeStorageKey);
  if (now !== doLastSaved) { doLastSaved = now; renderDraftOrder(); }
}, 4000);
renderDraftOrder();

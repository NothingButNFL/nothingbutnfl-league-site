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

function doTargetYear(data) {
  return inRegularSeasonOrLater(data) ? currentLeagueYear() + 1 : currentLeagueYear();
}

// [{ team, rec, sos, stage, note }] in draft order, worked out from the standings.
function doProjectedOrder(data) {
  const season = playoffSeason(data);
  const playoffGames = playoffGamesFor(data, season);
  const rec = Object.fromEntries(nflTeams.map(({ id }) => [id, regularSeasonRecord(data, id, playoffGames)]));
  const played = (id) => rec[id].w + rec[id].l + rec[id].t;
  const pct = (id) => (played(id) ? (rec[id].w + rec[id].t / 2) / played(id) : 0.5);

  // Strength of schedule: the season's full schedule when it's there, else the games played.
  const opps = Object.fromEntries(nflTeams.map(({ id }) => [id, []]));
  const sched = regularSchedule(data).filter((s) => (s.season == null || s.season === season) && Number.isInteger(s.week) && s.week >= 1 && s.week <= 18);
  if (sched.length >= 100) for (const s of sched) { if (opps[s.away] && opps[s.home]) { opps[s.away].push(s.home); opps[s.home].push(s.away); } }
  else for (const g of countedGames(data)) {
    if (g.teams?.length !== 2 || !Number.isInteger(g.week) || g.week > 18 || isPreseasonGame(g)) continue;
    const [a, b] = g.teams.map((t) => t.team);
    if (opps[a] && opps[b]) { opps[a].push(b); opps[b].push(a); }
  }
  const sos = (id) => {
    let w = 0, n = 0;
    for (const o of opps[id]) { const r = rec[o]; w += r.w + r.t / 2; n += r.w + r.l + r.t; }
    return n ? w / n : 0.5;
  };

  // Playoff teams and how far they got.
  const anyPlayed = nflTeams.some(({ id }) => played(id) > 0);
  const seeds = anyPlayed ? playoffSeeds(data) : { AFC: [], NFC: [] };
  const inPlayoffs = new Set([...(seeds.AFC || []), ...(seeds.NFC || [])]);
  const out = {}; // team → week it was knocked out (23 = won the Super Bowl)
  for (const g of playoffGames) {
    const [a, b] = g.teams;
    if (a.score === b.score) continue;
    const loser = a.score > b.score ? b.team : a.team;
    out[loser] = Math.min(out[loser] ?? 99, g.week);
    inPlayoffs.add(a.team); inPlayoffs.add(b.team);
    if (g.week === 22) out[a.score > b.score ? a.team : b.team] = 23;
  }
  const started = playoffGames.length > 0;
  const stageNames = { 19: "Lost in the Wild Card round", 20: "Lost in the Divisional round", 21: "Lost in the Conference Championship", 22: "Lost the Super Bowl", 23: "Won the Super Bowl" };
  const rows = nflTeams.map(({ id }) => {
    let stage = 0, note = "";
    if (inPlayoffs.has(id)) {
      if (out[id]) { stage = out[id]; note = stageNames[out[id]]; }
      else if (started) { stage = 24; note = "Still in the playoffs"; }
      else { stage = 18.5; note = "Playoff team"; }
    }
    return { team: id, rec: rec[id], pct: pct(id), sos: sos(id), stage, note };
  });
  // Teams still alive go after everyone knocked out; between them, the team that's gone furthest picks later.
  return rows.sort((a, b) => a.stage - b.stage || a.pct - b.pct || a.sos - b.sos || teamName(a.team).localeCompare(teamName(b.team)));
}

function doOwner(data, year, round, original) {
  const p = (data.picks || []).find((x) => x.year === year && x.round === round && x.originalTeam === original && !x.compensatory);
  return p ? p.currentOwner : original;
}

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
  const year = doTargetYear(data);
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
    const order = doProjectedOrder(data);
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
      tr.append(pick, doTeamCell(doOwner(data, year, round, r.team), r.team), record, sos, tag);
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

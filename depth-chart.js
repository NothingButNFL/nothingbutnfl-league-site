// Team sheet "Depth Chart" tab. Uses officeData / activeTeamId / saveOfficeData from front-office.js.
// Saved in officeData.depthCharts[teamId] (league-core.js validDepthCharts).
const depthPanel = document.querySelector("#depth-chart-panel");

// League rules: which positions may play each depth-chart slot, best fit first. Nobody else is offered for that slot.
const posQB = ["QB"], posRB = ["RB", "HB"], posFB = ["FB"], posWR = ["WR"], posTE = ["TE"];
const posOT = ["LT", "RT", "OT", "T"], posIOL = ["LG", "RG", "OG", "G", "C", "IOL"], posOL = [...posOT, ...posIOL, "OL"];
const posDT = ["DT", "NT", "IDL", "DL"], posEdge = ["LEDG", "REDG", "EDGE", "DE", "LE", "RE", "ED", "DL"];
const posOLB = ["SAM", "WILL", "OLB", "SLB", "WLB", "LOLB", "ROLB"], posILB = ["MIKE", "MLB", "ILB"], posLB = [...posILB, ...posOLB, "LB"];
const posCB = ["CB", "NB"], posS = ["FS", "SS", "S", "SAF"], posDB = [...posCB, ...posS, "DB"];
const posK = ["K", "PK"], posP = ["P"];
const posSkill = [...posRB, ...posFB, ...posWR, ...posTE, ...posDB]; // ball-handling / return positions (no QBs)
const uniq = (list) => [...new Set(list)];
// League rules, in priority tiers: primary positions first, then the secondary positions allowed at that slot.
// Fill / Best lineup and the dropdowns use the best primary-position players until there are none left, then secondary.
const posOLB2 = posOLB, posLBall = posLB, posDL = posDT;
// The league's list (Dec 2026): the slot's own position first, then every other position allowed there.
const depthTiers = {
  QB: [posQB, [...posK, ...posP]],
  HB: [posRB, posFB],
  FB: [posFB, [...posRB, ...posTE, ...posDL]],
  WR: [posWR, [...posTE, ...posCB, ...posQB]],
  TE: [posTE, [...posFB, ...posOT]],
  LT: [posOT, [...posIOL, "OL", ...posTE]], RT: [posOT, [...posIOL, "OL", ...posTE]],
  LG: [["LG", "RG", "OG", "G", "IOL"], ["C", ...posOT, "OL", ...posTE]], RG: [["LG", "RG", "OG", "G", "IOL"], ["C", ...posOT, "OL", ...posTE]],
  C: [["C"], [...posIOL, ...posOT, "OL", ...posTE]],
  LE: [posEdge, [...posDL, ...posLBall]], RE: [posEdge, [...posDL, ...posLBall]],
  DT: [posDL, posEdge],
  // Linebacker spots: edge rushers can stand up at SAM / WILL, but no DL (league rule).
  SAM: [posOLB2, [...posLBall, ...posEdge.filter((p) => p !== "DL")]], MIKE: [[...posILB, "LB"], posLBall], WILL: [posOLB2, [...posLBall, ...posEdge.filter((p) => p !== "DL")]],
  CB: [posCB, ["FS", "SS", "S", "SAF", "DB", ...posWR]],
  FS: [posS, [...posCB, "DB"]], SS: [posS, [...posCB, "DB"]],
  K: [posK, posP], P: [posP, posK],
  LS: [["LS"], [...posIOL, ...posTE]],
  KR: [[...posWR, ...posRB, ...posCB, "FS"], posQB],
  PR: [[...posWR, ...posRB, ...posCB, "SS", "FS", "S", "SAF"]],
  KOS: [[...posK, ...posP], uniq([...posCB, ...posLBall, ...posTE, ...posIOL, ...posQB, ...posDL, ...posS, ...posEdge, ...posOT, "OL", ...posWR])],
  "3DRB": [posRB, posFB], PWHB: [posRB, posFB],
  GAD: [posRB, [...posWR, ...posCB, "FS", ...posTE]],
  SLWR: [posWR, [...posRB, ...posTE, ...posCB]],
  RLE: [posEdge, posLBall], RRE: [posEdge, posLBall],
  RDT: [posDL, posEdge], NT: [["NT", ...posDL]],
  SUBLB: [posLBall, posS], SLCB: [posCB, [...posS, "DB"]]
};
// Specialist slots (RLE, RRE, RDT, SUBLB, SLCB, SLWR, 3DRB, PWHB, KR, PR, LS): only positions specialist-config.js
// lists as eligible, so the formulas and the dropdowns agree (tiers keep their order).
if (typeof specialistFormulaConfig !== "undefined") {
  for (const [slot, cfg] of Object.entries(specialistFormulaConfig.slots)) {
    const allowed = new Set(cfg.eligible_positions);
    const tiers = (depthTiers[slot] || [cfg.eligible_positions]).map((t) => t.filter((p) => allowed.has(p)));
    const covered = new Set(tiers.flat());
    const rest = cfg.eligible_positions.filter((p) => !covered.has(p));
    depthTiers[slot] = [...tiers, ...(rest.length ? [rest] : [])].filter((t) => t.length);
  }
}
const depthFits = Object.fromEntries(Object.entries(depthTiers).map(([slot, tiers]) => [slot, uniq(tiers.flat())]));

// ---- Specialist overalls (specialist-engine.js): EA attributes are loaded once, rankings rebuilt each render ----
const dcSpec = { state: "idle", ratings: new Map(), rankings: {}, bySlot: {} };
function dcSpecPlayers() {
  const season = seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0];
  return depthRoster().map((p) => {
    const found = findPlayerById(officeData, p.id);
    const maddenId = found?.player.profile?.maddenId;
    return { player_id: p.id, name: p.name, base_position: p.position || found?.player.seasons?.[season]?.position || "",
      base_ovr: dcOverall(p.id), ratings: maddenId ? dcSpec.ratings.get(String(maddenId)) : undefined };
  }).filter((p) => p.ratings);
}
function dcSpecRefresh() {
  if (typeof rankAllSpecialistSlots !== "function" || dcSpec.state !== "ready") return;
  const players = dcSpecPlayers();
  dcSpec.byPlayer = new Map(players.map((p) => [p.player_id, p]));
  dcSpec.posCache = new Map();
  dcSpec.rankings = rankAllSpecialistSlots(players);
  dcSpec.bySlot = Object.fromEntries(Object.entries(dcSpec.rankings).map(([slot, list]) => [slot, new Map(list.map((r) => [r.player.player_id, r]))]));
}
function dcSpecEnsure() {
  if (typeof loadSpecialistRatings !== "function" || dcSpec.state !== "idle") return;
  dcSpec.state = "loading";
  const ids = depthRoster().map((p) => findPlayerById(officeData, p.id)?.player.profile?.maddenId).filter(Boolean);
  loadSpecialistRatings(ids).then((map) => {
    dcSpec.ratings = map;
    dcSpec.state = map.size ? "ready" : "none";
    renderDepthChart();
  }).catch(() => { dcSpec.state = "none"; renderDepthChart(); });
}
// The overall to show/sort by in a slot: the specialist overall where there's a formula, else league overall.
function slotOvr(slot, id) {
  const r = dcSpec.bySlot[slot]?.get(id);
  if (r) return r.specialist_ovr;
  // Base positions: out-of-position players rate by position-formulas.js (in position: his league overall).
  const player = dcSpec.byPlayer?.get(id);
  if (player && typeof slotPositionOverall === "function") {
    const key = `${slot}:${id}`;
    if (!dcSpec.posCache.has(key)) dcSpec.posCache.set(key, slotPositionOverall(player, slot)?.ovr ?? null);
    const v = dcSpec.posCache.get(key);
    if (v != null) return v;
  }
  return dcOverall(id);
}

// The league's Madden scheme lists.
const offenseSchemes = ["Multiple Power Run", "Multiple Zone Run", "Vertical Zone Run", "Vertical Power Run", "Spread", "Run And Shoot", "Air Raid", "Pistol", "West Coast Spread", "West Coast Zone Run", "West Coast Power Run"];
// Playbooks are the NFL teams' own (Madden names each playbook after its team), A to Z.
const teamPlaybooks = () => nflTeams.map(({ name }) => name).sort((a, b) => a.localeCompare(b));
const defenseSchemes = ["3-4 Under", "Tampa 2", "4-3 Quarters", "Disguise 3-4", "3-4 Storm", "4-3 Cover 3", "46 Defense", "Base 4-3", "4-3 Under", "Base 3-4"];

function depthChartFor(teamId) {
  if (!officeData.depthCharts) officeData.depthCharts = {};
  if (!officeData.depthCharts[teamId]) officeData.depthCharts[teamId] = { slots: {}, schemes: {} };
  const chart = officeData.depthCharts[teamId];
  chart.slots = chart.slots || {};
  chart.schemes = chart.schemes || {};
  return chart;
}

// Why a player can't be on the depth chart right now ("" when he can): injured (on the injury report) or on the CEL.
function dcUnavailable(p, year = currentLeagueYear()) {
  if (isOnCel(p.seasons?.[year])) return "CEL";
  if (injuryForPlayer(officeData, p, activeTeamId)) return "injured";
  return "";
}

// Practice squad players stay off the depth chart unless they're elevated for game day. Injured and CEL players stay off too.
function depthRoster() {
  const year = currentLeagueYear();
  return selectedTeamData().roster
    .filter((p) => !p.activeSeasons.length || p.activeSeasons.some((season) => season >= year))
    .filter((p) => { const entry = p.seasons[year]; return !isPracticeSquad(entry) || isPsElevated(entry); })
    .filter((p) => !dcUnavailable(p, year))
    .map((p) => {
      const season = p.seasons[year] || p.seasons[p.activeSeasons[0]] || {};
      return { id: p.id, name: p.name, position: String(playerDisplayPosition(p, year) || "").toUpperCase(), cap: season.baseSalary !== undefined ? capHitFor(season) : 0 };
    });
}

// Best rank among the player's listed positions ("CB / S" counts as either); 99 = not allowed in this slot.
const fitRank = (slot, position) => {
  const tiers = depthTiers[slot] || [];
  const tokens = String(position || "").toUpperCase().split(/[\s/,-]+/).filter(Boolean);
  const ranks = tokens.map((p) => tiers.findIndex((t) => t.includes(p))).filter((r) => r >= 0);
  return ranks.length ? Math.min(...ranks) : 99; // 0 = primary, 1 = secondary, 99 = not allowed
};

// League overall right now, cached per render (null when he has no starting overall yet).
let dcOverallCache = new Map();
function dcOverall(id) {
  if (!dcOverallCache.has(id)) {
    const season = seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0];
    dcOverallCache.set(id, typeof ratingCurrent === "function" ? ratingCurrent(officeData, season, id) : null);
  }
  return dcOverallCache.get(id);
}

// ---- Lineup view: the depth chart laid out like Madden's Lineup screen ----
// A card per starter, placed in formation, with that spot's backups listed under it. A slot with several starters
// (DT in a 4-3, MIKE in a 3-4, CB, WR) splits its depth: card 1 gets spots 1, k+1, 2k+1…, card 2 gets 2, k+2… (k = cards).
// The defense's front follows the team's Defensive Scheme: 3-4 schemes show three DTs with the edges at linebacker.
let dcTab = "madden"; // the first tab shown
const dcTabs = [["madden", "Madden Depth Chart"], ["overview", "Overview"], ["offense", "Offense"], ["defense", "Defense"], ["special", "Special Teams"], ["specialist", "Specialist"]];
const isThreeFour = (scheme) => /3-4/.test(scheme || "");
// [label, slot, card #, cards for this slot, column, row] on a 16-column grid (each card spans 2 columns), laid out
// like Madden's Lineup screens. headers: [text, column, row, span] group titles (Specialist tab).
function dcFormation(tab, chart) {
  if (tab === "offense") return { cols: 16, cards: [
    ["LT", "LT", 0, 1, 3, 1], ["LG", "LG", 0, 1, 5, 1], ["C", "C", 0, 1, 7, 1], ["RG", "RG", 0, 1, 9, 1], ["RT", "RT", 0, 1, 11, 1], ["TE", "TE", 0, 1, 13, 1],
    ["WR1", "WR", 0, 2, 1, 2], ["HB", "HB", 0, 1, 5, 2], ["QB", "QB", 0, 1, 7, 2], ["FB", "FB", 0, 1, 9, 2], ["WR2", "WR", 1, 2, 14, 2]] };
  if (tab === "defense") return isThreeFour(chart.schemes.defense)
    ? { cols: 16, cards: [
      // Madden's 3-4: the edges stand up at linebacker (REDG, LEDG) beside MIKE and WILL; three DTs on the line.
      ["FS", "FS", 0, 1, 2, 1], ["REDG", "RE", 0, 1, 5, 1], ["MIKE", "MIKE", 0, 1, 7, 1], ["WILL", "WILL", 0, 1, 9, 1], ["LEDG", "LE", 0, 1, 11, 1], ["SS", "SS", 0, 1, 14, 1],
      ["CB1", "CB", 0, 2, 1, 2], ["DT3", "DT", 2, 3, 6, 2], ["DT1", "DT", 0, 3, 8, 2], ["DT2", "DT", 1, 3, 10, 2], ["CB2", "CB", 1, 2, 15, 2]] }
    : { cols: 16, cards: [
      ["FS", "FS", 0, 1, 2, 1], ["WILL", "WILL", 0, 1, 6, 1], ["MIKE", "MIKE", 0, 1, 8, 1], ["SAM", "SAM", 0, 1, 10, 1], ["SS", "SS", 0, 1, 14, 1],
      ["CB1", "CB", 0, 2, 1, 2], ["REDG", "RE", 0, 1, 5, 2], ["DT1", "DT", 0, 2, 7, 2], ["DT2", "DT", 1, 2, 9, 2], ["LEDG", "LE", 0, 1, 11, 2], ["CB2", "CB", 1, 2, 15, 2]] };
  if (tab === "special") return { cols: 16, cards: [
    ["P", "P", 0, 1, 4, 1], ["K", "K", 0, 1, 6, 1], ["LS", "LS", 0, 1, 9, 1, "is-dropped"], ["KR", "KR", 0, 1, 11, 1, "is-dropped"],
    ["KOS", "KOS", 0, 1, 4, 2], ["PR", "PR", 0, 1, 6, 2]] };
  return { cols: 16, headers: [["Nickel & Dime Defenses", 4, 1, 6], ["Offensive Specialist", 4, 3, 6]], cards: [
    ["NT", "NT", 0, 1, 2, 2], ["SUBLB", "SUBLB", 0, 1, 4, 2], ["SLCB", "SLCB", 0, 1, 6, 2], ["RRE", "RRE", 0, 1, 8, 2], ["RLE", "RLE", 0, 1, 10, 2], ["RDT", "RDT", 0, 1, 12, 2],
    ["PWHB", "PWHB", 0, 1, 4, 4], ["3DRB", "3DRB", 0, 1, 6, 4], ["GAD", "GAD", 0, 1, 8, 4], ["SLWR", "SLWR", 0, 1, 10, 4]] };
}

// Starting spots on the Offense and Defense tabs (the first spot on each card), as "SLOT:index" → card label.
// The defense's starters depend on the scheme (a 3-4 starts three DTs, a 4-3 starts SAM).
function dcStarterSpots(chart) {
  const spots = new Map();
  for (const tab of ["offense", "defense"]) for (const [label, slot, card] of dcFormation(tab, chart).cards) spots.set(`${slot}:${card}`, label);
  return spots;
}
// Who starts where on offense/defense: playerId → card label (a player may start at only one of these).
function dcStartersById(chart) {
  const byId = new Map();
  for (const [key, label] of dcStarterSpots(chart)) {
    const [slot, index] = key.split(":");
    const id = (chart.slots[slot] || [])[Number(index)];
    if (id && !byId.has(id)) byId.set(id, label);
  }
  return byId;
}

function dcPhoto(id) {
  const found = id ? findPlayerById(officeData, id) : null;
  const src = found ? profilePhotoSrc(playerProfile(found.player)) : "";
  const box = document.createElement("div");
  box.className = "dc-photo";
  if (src) {
    const img = document.createElement("img");
    img.src = src;
    img.alt = "";
    img.loading = "lazy";
    img.referrerPolicy = "no-referrer";
    img.addEventListener("error", () => img.remove());
    box.append(img);
  } else if (found) {
    box.append(Object.assign(document.createElement("span"), { className: "dc-initials", textContent: found.player.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("") }));
  }
  return box;
}
const dcTier = (ovr) => (ovr === null ? "is-none" : ovr >= 90 ? "is-elite" : ovr >= 80 ? "is-good" : ovr >= 70 ? "is-mid" : "is-low");

// Specialist ratings table for the tab's specialist slots: Rank, Player, Base Pos, Base OVR, Specialist OVR, OVR Delta.
let dcSpecSlot = "";
function dcSpecialistTable(tabSlots) {
  const box = document.createElement("section");
  box.className = "dc-spec";
  const slots = tabSlots.filter((slot) => typeof specialistFormulaConfig !== "undefined" && specialistFormulaConfig.slots[slot]);
  if (!slots.length) return box;
  dcSpecEnsure();
  const h = document.createElement("h4");
  h.textContent = "Specialist overalls";
  box.append(h);
  if (dcSpec.state !== "ready") {
    const p = document.createElement("p");
    p.className = "dc-spec-note";
    p.textContent = dcSpec.state === "loading" ? "Loading Madden attributes…"
      : location.protocol === "file:" ? "Specialist overalls need the EA attribute files, which can't be read when the site is opened from files on your computer. Open it from the GitHub Pages site."
      : "No Madden attributes found for this roster yet. Players need a Madden ID (Admin › Player Details › Madden ratings).";
    box.append(p);
    return box;
  }
  const conflicts = specialistConflicts(Object.fromEntries(slots.map((s) => [s, dcSpec.rankings[s] || []])));
  if (conflicts.length) {
    const warn = document.createElement("p");
    warn.className = "dc-spec-warn";
    warn.textContent = `⚠ Ranked #1 in more than one spot: ${conflicts.map((c) => `${c.player.name} (${c.slots.join(", ")})`).join(" · ")}. Using him in all of them can wear him down in sub packages.`;
    box.append(warn);
  }
  if (!slots.includes(dcSpecSlot)) dcSpecSlot = slots[0];
  const pick = document.createElement("div");
  pick.className = "dc-spec-slots";
  for (const slot of slots) {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.specSlot = slot;
    b.className = "dc-spec-slot";
    b.setAttribute("aria-pressed", String(slot === dcSpecSlot));
    b.textContent = slot;
    b.title = specialistFormulaConfig.slots[slot].label;
    pick.append(b);
  }
  box.append(pick);
  const cfg = specialistSlotConfig(dcSpecSlot);
  const note = document.createElement("p");
  note.className = "dc-spec-note";
  note.textContent = `${cfg.label}: ${Object.entries(cfg.weights).sort((a, b) => b[1] - a[1]).map(([k, w]) => `${k} ${Math.round(w * 100)}%`).join(" · ")}`;
  box.append(note);
  const table = document.createElement("table");
  table.className = "dc-spec-table";
  table.innerHTML = "<thead><tr><th>Rank</th><th>Player</th><th>Base Pos</th><th>Base OVR</th><th>Specialist OVR</th><th>OVR Delta</th></tr></thead>";
  const body = table.createTBody();
  const list = dcSpec.rankings[dcSpecSlot] || [];
  list.slice(0, 15).forEach((r, i) => {
    const tr = body.insertRow();
    const d = r.ovr_delta;
    tr.innerHTML = `<td>${i + 1}</td><td></td><td>${r.player.base_position || "—"}</td><td>${r.player.base_ovr ?? "—"}</td><td><strong>${r.specialist_ovr}</strong></td><td class="${d > 0 ? "is-up" : d < 0 ? "is-down" : ""}">${d == null ? "—" : d > 0 ? `+${d}` : d}</td>`;
    const a = document.createElement("a");
    a.className = "player-name-link";
    a.href = profileUrl(r.player.player_id);
    a.textContent = r.player.name;
    tr.cells[1].append(a);
  });
  if (!list.length) body.innerHTML = '<tr><td colspan="6" class="empty-state">No eligible players with Madden attributes.</td></tr>';
  box.append(table);
  return box;
}

function formationView(chart, roster) {
  const wrap = document.createElement("div");
  wrap.className = "dc-lineup";
  const tabs = document.createElement("div");
  tabs.className = "dc-tabs";
  tabs.setAttribute("role", "tablist");
  for (const [id, label] of dcTabs) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "dc-tab";
    b.dataset.dcTab = id;
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", String(dcTab === id));
    b.textContent = label;
    tabs.append(b);
  }
  wrap.append(tabs);
  if (dcTab === "overview") { wrap.append(dcOverviewField(chart, roster)); return wrap; }
  if (dcTab === "madden") { wrap.append(dcMaddenView(chart, roster)); return wrap; }
  if (dcTab === "defense") {
    const note = document.createElement("p");
    note.className = "dc-scheme-note";
    note.textContent = chart.schemes.defense
      ? `${chart.schemes.defense}: ${isThreeFour(chart.schemes.defense) ? "3-4 front (DT1-DT3 on the line; REDG, MIKE, WILL, LEDG at linebacker)" : "4-3 front (4 down linemen, 3 linebackers)"}.`
      : "No Defensive Scheme chosen yet, so this shows a 4-3 front. Pick the scheme on the right.";
    wrap.append(note);
  }
  const { cols, cards, headers = [] } = dcFormation(dcTab, chart);
  const startingAt = dcStartersById(chart);
  const starterSpots = dcStarterSpots(chart);
  const field = document.createElement("div");
  field.className = `dc-field dc-field-${dcTab}`;
  field.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
  for (const [text, col, row, span] of headers) {
    const h = document.createElement("h5");
    h.className = "dc-group";
    h.textContent = text;
    h.style.gridColumn = `${col} / span ${span}`;
    h.style.gridRow = String(row);
    field.append(h);
  }
  for (const [label, slot, card, count, col, row, extra = ""] of cards) {
    const size = depthSlotSizes[slot];
    const ids = chart.slots[slot] || [];
    const spots = [];
    for (let i = card; i < size; i += count) spots.push(i);
    const starter = ids[spots[0]] || "";
    const ovr = starter ? slotOvr(slot, starter) : null;
    const el = document.createElement("div");
    el.className = `dc-card ${dcTier(ovr)} ${extra}`.trim();
    el.style.gridColumn = `${col} / span 2`;
    el.style.gridRow = String(row);
    const top = document.createElement("div");
    top.className = "dc-card-top";
    top.append(dcPhoto(starter));
    if (ovr !== null) top.append(Object.assign(document.createElement("span"), { className: "dc-ovr", textContent: String(ovr), title: "League overall" }));
    el.append(top);
    spots.forEach((index, n) => {
      const line = document.createElement("label");
      line.className = n === 0 ? "dc-line is-starter" : "dc-line";
      // A starting spot on Offense/Defense can't take someone already starting at another position there.
      const taken = starterSpots.has(`${slot}:${index}`) ? new Map([...startingAt].filter(([id]) => id !== ids[index])) : null;
      const select = slotSelect(slot, index, ids[index], roster, true, taken);
      select.setAttribute("aria-label", `${label} ${n === 0 ? "starter" : `backup ${n}`}`);
      // The card shows just "J.ALLEN"; the (invisible) dropdown on top of it lists everyone with position and overall.
      const chosen = ids[index] ? findPlayerById(officeData, ids[index]) : null;
      const shown = document.createElement("span");
      shown.className = `dc-name${chosen ? "" : " is-empty"}${select.classList.contains("is-stale") ? " is-stale" : ""}`;
      shown.textContent = chosen ? dcShortName(chosen.player.name) : ids[index] ? "Removed player" : "—";
      if (select.classList.contains("is-changed")) { line.classList.add("is-changed"); line.title = select.title; }
      line.append(shown, select);
      const r = ids[index] ? slotOvr(slot, ids[index]) : null;
      if (n > 0 && r !== null) line.append(Object.assign(document.createElement("span"), { className: "dc-line-ovr", textContent: String(r) }));
      el.append(line);
    });
    const tag = document.createElement("span");
    tag.className = "dc-pos";
    tag.textContent = label;
    tag.title = { "3DRB": "Third-down back", GAD: "Gadget", PWHB: "Power back", SLWR: "Slot receiver", RLE: "Rush left end", RRE: "Rush right end", RDT: "Rush defensive tackle", NT: "Nose tackle", SUBLB: "Sub linebacker", SLCB: "Slot corner", KOS: "Kickoff specialist", ROLB: "SAM linebacker", LOLB: "WILL linebacker", MLB: "MIKE linebacker", MLB1: "MIKE linebacker", MLB2: "MIKE linebacker (2nd)", REDG: "Right edge (RE)", LEDG: "Left edge (LE)" }[label] || slot;
    el.append(tag);
    field.append(el);
  }
  wrap.append(field);
  if (dcTab === "specialist" || dcTab === "special") wrap.append(dcSpecialistTable(cards.map((c) => c[1])));
  return wrap;
}

// ---- Overview: both starting units on one field ----
// The defense (laid out as on the Defense tab, so it follows the Defensive Scheme: 3-4 or 4-3 front) faces the offense
// (as on the Offense tab) across the line of scrimmage, like Madden's matchup screen. Each spot is that card's starter;
// picking a name in a spot changes the starter there, the same as on the Offense and Defense tabs.
// The team's colors for one unit (defense: primary, offense: secondary), tuned so they read on the green field:
// near-black is lifted to a charcoal, rings and labels are lightened (or darkened for white/silver), and badge text
// is dark or light by contrast.
function dcUnitColors(hex) {
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const toHex = (c) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("")}`;
  const mix = (h, to, t) => toHex(rgb(h).map((v, i) => v + (rgb(to)[i] - v) * t));
  const lum = (h) => { const [r, g, b] = rgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const L = lum(hex);
  const base = L < 0.02 ? mix(hex, "#ffffff", 0.1) : hex;
  const badge = L < 0.02 ? mix(hex, "#ffffff", 0.16) : hex;
  return {
    base,
    hi: L > 0.55 ? mix(hex, "#ffffff", 0.5) : mix(base, "#ffffff", 0.3),
    low: L > 0.55 ? mix(hex, "#000000", 0.22) : mix(base, "#000000", 0.35),
    ring: L > 0.55 ? mix(hex, "#000000", 0.28) : mix(base, "#ffffff", L < 0.06 ? 0.5 : 0.4),
    badge,
    ink: lum(badge) > 0.4 ? "#141414" : "#ffffff",
    label: L < 0.2 ? mix(hex, "#ffffff", 0.6) : hex
  };
}
// The Overview's layout (the league's base looks): offense in an I-formation (FB and HB stacked behind the QB) with a TE
// on the right, the slot receiver (SLWR) off the line and one WR split wide right. Defense: 3-4 has five across the
// line (REDG, DT, NT, DT, LEDG) with MIKE and WILL behind; 4-3 has four (REDG, DT, NT, LEDG) with WILL, MIKE and SAM.
// Both have the slot corner (SLCB) over the SLWR, a CB over the WR and two safeties deep. NT, SLWR and SLCB are those
// depth chart slots (Specialist tab).
// [label, slot, depth index, x (% of field width), top (px)]; the line of scrimmage is at dcOvLos px.
const dcOvLos = 410;
function dcOverviewLayout(side, threeFour) {
  const line = dcOvLos + 8, qb = line + 112, fb = qb + 112, hb = fb + 112;
  const dl = dcOvLos - 134, lb = dl - 124, safe = lb - 122;
  if (side === "offense") return [
    ["LT", "LT", 0, 30, line], ["LG", "LG", 0, 40, line], ["C", "C", 0, 50, line], ["RG", "RG", 0, 60, line], ["RT", "RT", 0, 70, line],
    ["TE", "TE", 0, 80, line], ["SLWR", "SLWR", 0, 86, line + 116], ["WR", "WR", 0, 95, line],
    ["QB", "QB", 0, 50, qb], ["FB", "FB", 0, 50, fb], ["HB", "HB", 0, 50, hb]];
  const front = threeFour
    ? [["REDG", "RE", 0, 31, dl], ["DT", "DT", 0, 41, dl], ["NT", "NT", 0, 51, dl], ["DT", "DT", 1, 61, dl], ["LEDG", "LE", 0, 71, dl],
      ["MIKE", "MIKE", 0, 46, lb], ["WILL", "WILL", 0, 57, lb]]
    : [["REDG", "RE", 0, 36, dl], ["DT", "DT", 0, 47, dl], ["NT", "NT", 0, 58, dl], ["LEDG", "LE", 0, 70, dl],
      ["WILL", "WILL", 0, 41, lb], ["MIKE", "MIKE", 0, 52, lb], ["SAM", "SAM", 0, 63, lb]];
  return [...front, ["SLCB", "SLCB", 0, 80, lb + 28], ["CB", "CB", 0, 94, lb], ["FS", "FS", 0, 35, safe - 14], ["SS", "SS", 0, 79, safe]];
}

function dcOverviewField(chart, roster) {
  const team = nflTeams.find(({ id }) => id === activeTeamId);
  const field = document.createElement("div");
  field.className = "dc-ov";
  // Defense in the team's primary color, offense in its secondary (theme palettes in teams.js).
  const [primary, secondary] = (typeof teamThemePalettes !== "undefined" && teamThemePalettes[activeTeamId]) || ["#1d4f9b", "#f5c542"];
  for (const [unit, hex] of [["def", primary], ["off", secondary]]) {
    for (const [k, v] of Object.entries(dcUnitColors(hex))) field.style.setProperty(`--${unit}-${k}`, v);
  }
  field.setAttribute("role", "group");
  // Field markings: yard numbers down each sideline, the team logo at midfield, the ball on the line of scrimmage.
  for (const [num, top] of [["50", dcOvLos]]) for (const side of ["left", "right"]) {
    const n = document.createElement("span");
    n.className = `dc-ov-num is-${side}`;
    n.textContent = num;
    n.style.top = `${top}px`;
    field.append(n);
  }
  if (team?.logo) {
    const logo = document.createElement("img");
    logo.className = "dc-ov-logo";
    logo.src = `https://a.espncdn.com/i/teamlogos/nfl/500/${team.logo}.png`;
    logo.alt = "";
    logo.addEventListener("error", () => logo.remove());
    field.append(logo);
  }
  for (const side of ["left", "right"]) field.append(Object.assign(document.createElement("span"), { className: `dc-ov-hash is-${side}` }));
  field.append(Object.assign(document.createElement("span"), { className: "dc-ov-los" }), Object.assign(document.createElement("span"), { className: "dc-ov-ball", textContent: "🏈" }));
  const unit = (side, title, sub) => {
    const box = document.createElement("div");
    box.className = `dc-ov-unit is-${side}`;
    const eyebrow = document.createElement("span");
    eyebrow.className = "dc-ov-eyebrow";
    eyebrow.textContent = side === "defense" ? "Defense" : "Offense";
    const h = document.createElement("strong");
    h.textContent = title;
    const small = document.createElement("span");
    small.textContent = sub;
    box.append(eyebrow, h, small);
    return box;
  };
  const threeFour = isThreeFour(chart.schemes.defense);
  field.append(
    unit("defense", chart.schemes.defense || "4-3 front", [chart.schemes.defPlaybook, chart.schemes.defense ? (threeFour ? "3-4 front" : "4-3 front") : "No scheme chosen"].filter(Boolean).join(" · ")),
    unit("offense", chart.schemes.offense || "Offense", chart.schemes.offPlaybook || (chart.schemes.offense ? "" : "No scheme chosen")));
  const startingAt = dcStartersById(chart);
  const starterSpots = dcStarterSpots(chart);
  const named = [];
  for (const side of ["defense", "offense"]) {
    for (const [label, slot, card, x, top] of dcOverviewLayout(side, threeFour)) {
      const id = (chart.slots[slot] || [])[card] || "";
      const found = id ? findPlayerById(officeData, id) : null;
      const ovr = found ? slotOvr(slot, id) : null;
      const spot = document.createElement("label");
      spot.className = `dc-ov-spot is-${side}${found ? "" : " is-empty"}`;
      spot.style.left = `${x}%`;
      spot.style.top = `${top}px`;
      const photo = dcPhoto(id);
      photo.className = "dc-ov-photo";
      const badge = document.createElement("span");
      badge.className = "dc-ov-badge";
      badge.append(Object.assign(document.createElement("b"), { textContent: label }),
        Object.assign(document.createElement("i"), { className: ovr === null ? "is-none" : "", textContent: ovr === null ? "XX" : String(ovr), title: "League overall" }));
      const name = document.createElement("span");
      name.className = "dc-ov-name";
      name.textContent = found ? found.player.name : id ? "Removed player" : "Pick a starter";
      // The whole spot is the dropdown (invisible, on top), as on the lineup cards.
      const taken = starterSpots.has(`${slot}:${card}`) ? new Map([...startingAt].filter(([pid]) => pid !== id)) : null;
      const select = slotSelect(slot, card, id, roster, false, taken);
      select.setAttribute("aria-label", `${label} starter`);
      if (select.classList.contains("is-stale")) spot.classList.add("is-stale");
      if (select.classList.contains("is-changed")) { spot.classList.add("is-changed"); spot.title = select.title; }
      spot.append(photo, badge, name, select);
      field.append(spot);
      named.push(`${label} ${found ? found.player.name : "empty"}${ovr !== null ? ` ${ovr}` : ""}`);
    }
  }
  field.setAttribute("aria-label", `${team?.name || ""} starters. ${named.join(", ")}`);
  const wrap = document.createElement("div");
  wrap.className = "dc-ov-wrap";
  const note = document.createElement("p");
  note.className = "dc-scheme-note";
  note.textContent = `Click a player to change who starts there. The offense is shown in an I-formation with one TE, the slot receiver (SLWR) and one WR. The defense follows the Defensive Scheme (${threeFour ? "3-4: REDG, DT, NT, DT and LEDG on the line, MIKE and WILL behind" : "4-3: REDG, DT, NT and LEDG on the line, WILL, MIKE and SAM behind"}), with the slot corner (SLCB) and one CB. NT, SLWR and SLCB are the same spots as on the Specialist tab; backups are set on the other tabs.`;
  wrap.append(field, note);
  return wrap;
}

// ---- Madden Depth Chart: the depth chart as a list, like Madden's Depth Chart screen ----
// Left: the unit (Offense / Defense / Special Teams / Specialists) and its positions, each with its starter. Right: the
// chosen position's depth order, one row per spot (#1 first), with the player's position, overall and the Madden
// attributes that matter there. Click a name to change him; ▲/▼ move him up or down the order (same saving and stream
// updates as the other tabs).
let dcmSide = "Offense", dcmSlot = "QB";
// Kicking ratings for K/P/KOS columns (the attribute files have them; the specialist formulas just don't use them).
if (typeof specialistFormulaConfig !== "undefined") {
  specialistFormulaConfig.attributeCodes.KPW ??= "kickPower";
  specialistFormulaConfig.attributeCodes.KAC ??= "kickAccuracy";
}
const dcmAttrSets = {
  QB: ["THP", "SAC", "MAC", "DAC", "TUP", "TOR", "AWR"],
  RB: ["SPD", "ACC", "AGI", "CAR", "BCV", "BTK", "TRK", "JKM"],
  RB3: ["SPD", "ACC", "AGI", "CTH", "CIT", "SRR", "MRR", "AWR"], // third-down back: hands and routes
  FB: ["RBK", "LBK", "IBL", "STR", "CAR", "TRK", "CTH"],
  WR: ["SPD", "CTH", "CIT", "SPC", "SRR", "MRR", "DRR", "REL"],
  TE: ["CTH", "CIT", "SRR", "MRR", "RBK", "PBK", "SPD", "STR"],
  OL: ["PBK", "PBP", "PBF", "RBK", "RBP", "RBF", "IBL", "STR"],
  DL: ["SPD", "STR", "PMV", "FMV", "BSH", "TAK", "PUR", "PRC"],
  LB: ["SPD", "TAK", "PUR", "PRC", "BSH", "ZON", "MAN", "POW"],
  CB: ["SPD", "MAN", "ZON", "PRS", "AGI", "PRC", "CTH", "TAK"],
  S: ["SPD", "ZON", "MAN", "PRC", "TAK", "POW", "PUR", "CTH"],
  K: ["KPW", "KAC", "AWR"],
  RET: ["SPD", "ACC", "AGI", "RET", "CTH", "BCV", "CAR"],
  LS: ["PBK", "RBK", "STR", "AWR"]
};
const dcmGroup = {
  QB: "QB", HB: "RB", "3DRB": "RB3", PWHB: "RB", GAD: "RB", FB: "FB", WR: "WR", SLWR: "WR", TE: "TE",
  LT: "OL", LG: "OL", C: "OL", RG: "OL", RT: "OL", LS: "LS",
  LE: "DL", RE: "DL", DT: "DL", NT: "DL", RLE: "DL", RRE: "DL", RDT: "DL",
  SAM: "LB", MIKE: "LB", WILL: "LB", SUBLB: "LB", CB: "CB", SLCB: "CB", FS: "S", SS: "S",
  K: "K", P: "K", KOS: "K", KR: "RET", PR: "RET"
};
const dcmNames = {
  QB: "Quarterback", HB: "Halfback", FB: "Fullback", WR: "Wide Receiver", TE: "Tight End", LT: "Left Tackle", LG: "Left Guard",
  C: "Center", RG: "Right Guard", RT: "Right Tackle", LE: "Left Edge", DT: "Defensive Tackle", RE: "Right Edge",
  SAM: "Strongside Linebacker", MIKE: "Middle Linebacker", WILL: "Weakside Linebacker", CB: "Cornerback", FS: "Free Safety",
  SS: "Strong Safety", K: "Kicker", P: "Punter", LS: "Long Snapper", KR: "Kick Returner", PR: "Punt Returner",
  KOS: "Kickoff Specialist", "3DRB": "Third-Down Back", GAD: "Gadget", PWHB: "Power Back", SLWR: "Slot Receiver",
  RLE: "Rush Left End", RRE: "Rush Right End", RDT: "Rush Defensive Tackle", NT: "Nose Tackle", SUBLB: "Sub Linebacker",
  SLCB: "Slot Corner"
};
const dcmSideLabels = { Offense: "Offense", Defense: "Defense", "Special Teams": "Special Teams", Specialists: "Specialists" };

function dcMaddenView(chart, roster) {
  const sections = Object.fromEntries(depthChartSections);
  if (!sections[dcmSide]) dcmSide = "Offense";
  if (!sections[dcmSide].some(([slot]) => slot === dcmSlot)) dcmSlot = sections[dcmSide][0][0];
  const startingAt = dcStartersById(chart);
  const starterSpots = dcStarterSpots(chart);
  const startSlots = new Set([...starterSpots.keys()].map((k) => k.split(":")[0]));
  const isStarter = (slot, i) => (startSlots.has(slot) ? starterSpots.has(`${slot}:${i}`) : i === 0);

  const box = document.createElement("div");
  box.className = "dcm";
  // Unit switcher (Madden's bumpers).
  const sides = document.createElement("div");
  sides.className = "dcm-sides";
  sides.setAttribute("role", "tablist");
  for (const [side] of depthChartSections) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "dcm-side";
    b.dataset.dcmSide = side;
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", String(side === dcmSide));
    b.textContent = dcmSideLabels[side] || side;
    sides.append(b);
  }
  box.append(sides);

  const body = document.createElement("div");
  body.className = "dcm-body";
  // Position list with each position's starter.
  const list = document.createElement("ul");
  list.className = "dcm-positions";
  for (const [slot] of sections[dcmSide]) {
    const id = (chart.slots[slot] || [])[0] || "";
    const found = id ? findPlayerById(officeData, id) : null;
    const ovr = found ? slotOvr(slot, id) : null;
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.className = "dcm-pos";
    b.dataset.dcmSlot = slot;
    b.setAttribute("aria-pressed", String(slot === dcmSlot));
    b.title = dcmNames[slot] || slot;
    b.append(Object.assign(document.createElement("b"), { textContent: depthSlotLabel(slot) }),
      Object.assign(document.createElement("span"), { className: `dcm-pos-name${found ? "" : " is-empty"}`, textContent: found ? dcShortName(found.player.name) : "—" }),
      Object.assign(document.createElement("i"), { className: dcTier(ovr), textContent: ovr === null ? "" : String(ovr) }));
    li.append(b);
    list.append(li);
  }
  body.append(list);

  // The chosen position's depth order.
  const slot = dcmSlot;
  const size = depthSlotSizes[slot];
  const ids = chart.slots[slot] || [];
  const attrs = dcmAttrSets[dcmGroup[slot]] || [];
  const haveRatings = dcSpec.state === "ready";
  const panel = document.createElement("section");
  panel.className = "dcm-panel";
  const head = document.createElement("header");
  head.className = "dcm-head";
  const starterId = ids[0] || "";
  head.append(dcPhoto(starterId));
  const titles = document.createElement("div");
  titles.append(Object.assign(document.createElement("span"), { className: "dcm-eyebrow", textContent: `${dcmSideLabels[dcmSide]} · ${depthSlotLabel(slot)}` }),
    Object.assign(document.createElement("h4"), { textContent: dcmNames[slot] || slot }),
    Object.assign(document.createElement("span"), { className: "dcm-sub", textContent: `${ids.filter(Boolean).length} of ${size} spots filled` }));
  head.append(titles);
  panel.append(head);

  const table = document.createElement("table");
  table.className = "dcm-table";
  const hr = table.createTHead().insertRow();
  for (const [text, cls] of [["#", "dcm-num"], ["Player", "dcm-player"], ["POS", ""], ["OVR", "dcm-ovr-col"], ...(haveRatings ? attrs.map((a) => [a, "dcm-attr"]) : []), ["", "dcm-move-col"]]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = text;
    if (cls) th.className = cls;
    if (cls === "dcm-attr") th.title = specialistFormulaConfig?.attributeCodes?.[text] || text;
    hr.append(th);
  }
  const tb = table.createTBody();
  for (let i = 0; i < size; i += 1) {
    const id = ids[i] || "";
    const found = id ? findPlayerById(officeData, id) : null;
    const rosterEntry = id ? roster.find((p) => p.id === id) : null;
    const ovr = id ? slotOvr(slot, id) : null;
    const tr = tb.insertRow();
    tr.className = `${isStarter(slot, i) ? "is-starter" : ""}${id ? "" : " is-empty"}`.trim();
    const num = tr.insertCell();
    num.className = "dcm-num";
    num.textContent = String(i + 1);
    // Name: the (invisible) dropdown sits on top, as on the lineup cards.
    const nameCell = tr.insertCell();
    nameCell.className = "dcm-player";
    const taken = starterSpots.has(`${slot}:${i}`) ? new Map([...startingAt].filter(([pid]) => pid !== id)) : null;
    const select = slotSelect(slot, i, id, roster, false, taken);
    select.setAttribute("aria-label", `${depthSlotLabel(slot)} ${i + 1}`);
    const label = document.createElement("label");
    label.className = "dcm-name";
    const shown = document.createElement("span");
    shown.className = `dcm-name-text${found ? "" : " is-empty"}${select.classList.contains("is-stale") ? " is-stale" : ""}`;
    shown.textContent = found ? found.player.name : id ? "Removed player" : "Empty — pick a player";
    if (select.classList.contains("is-changed")) { tr.classList.add("is-changed"); tr.title = select.title; }
    label.append(shown, select);
    nameCell.append(label);
    tr.insertCell().textContent = rosterEntry?.position || (found ? String(playerDisplayPosition(found.player, currentLeagueYear()) || "").toUpperCase() : "");
    const ovrCell = tr.insertCell();
    ovrCell.className = "dcm-ovr-col";
    if (ovr !== null) ovrCell.append(Object.assign(document.createElement("span"), { className: `dcm-ovr ${dcTier(ovr)}`, textContent: String(ovr) }));
    if (haveRatings) {
      const ratings = id ? dcSpec.byPlayer?.get(id)?.ratings : null;
      for (const a of attrs) {
        const td = tr.insertCell();
        td.className = "dcm-attr";
        const v = ratings?.[a];
        td.textContent = typeof v === "number" ? String(v) : "";
        if (typeof v === "number") td.classList.add(v >= 90 ? "is-elite" : v >= 80 ? "is-good" : v < 60 ? "is-low" : "is-mid");
      }
    }
    const move = tr.insertCell();
    move.className = "dcm-move-col";
    for (const [dir, text, ok] of [[-1, "▲", i > 0], [1, "▼", i < size - 1]]) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "dcm-move";
      b.dataset.dcmMove = String(dir);
      b.dataset.dcmIndex = String(i);
      b.textContent = text;
      b.disabled = !storageIsAvailable || !ok || (!id && !(ids[i + dir]));
      b.setAttribute("aria-label", `Move ${depthSlotLabel(slot)} ${i + 1} ${dir < 0 ? "up" : "down"}`);
      move.append(b);
    }
  }
  const scroller = document.createElement("div");
  scroller.className = "dcm-scroll";
  scroller.append(table);
  panel.append(scroller);
  const note = document.createElement("p");
  note.className = "dc-scheme-note";
  note.textContent = haveRatings
    ? "Click a name to change who's in that spot; ▲/▼ move a player up or down the order. Highlighted rows are starters. Attribute columns are his latest Madden ratings."
    : `Click a name to change who's in that spot; ▲/▼ move a player up or down the order. Highlighted rows are starters.${dcSpec.state === "loading" ? " Loading Madden attributes…" : " Madden attribute columns show once players have Madden IDs and the attribute files can be read."}`;
  panel.append(note);
  body.append(panel);
  box.append(body);
  return box;
}

// "Josh Allen" → "J.Allen" (Madden lineup style; "Jr."/"III" kept).
const dcShortName = (name) => { const parts = String(name).trim().split(/\s+/); return parts.length < 2 ? name : `${parts[0][0]}.${parts.slice(1).join(" ")}`; };

function slotSelect(slot, index, chosen, roster, short = false, taken = null) {
  const select = document.createElement("select");
  select.className = "depth-select";
  select.dataset.slot = slot;
  select.dataset.index = String(index);
  select.setAttribute("aria-label", `${depthSlotLabel(slot)} ${index + 1}`);
  const pending = dcPendingMap.get(`${slot}:${index}`);
  if (pending) { select.classList.add("is-changed"); select.title = dcChangedTitle(pending); }
  select.append(new Option("—", ""));
  // Each name shows his league overall (Player Ratings: Madden changes count only once the team has updated him).
  const ovr = (id) => slotOvr(slot, id);
  const spec = dcSpec.bySlot[slot];
  const fits = roster.filter((p) => fitRank(slot, p.position) < 99).sort((a, b) => fitRank(slot, a.position) - fitRank(slot, b.position) || (ovr(b.id) ?? -1) - (ovr(a.id) ?? -1) || (dcOverall(b.id) ?? -1) - (dcOverall(a.id) ?? -1) || b.cap - a.cap || a.name.localeCompare(b.name));
  const label = (p) => `${short ? dcShortName(p.name) : p.name}${p.position ? ` (${p.position})` : ""}${ovr(p.id) !== null ? ` · ${ovr(p.id)}` : ""}`;
  // Only positions the league allows here (see depthFits).
  // A player already listed at this position (starter or backup) is never listed there twice: picking him swaps.
  const sameSlot = new Map((depthChartFor(activeTeamId).slots[slot] || []).map((id, i) => [id, i]).filter(([id, i]) => id && i !== index && id !== chosen));
  select.append(...fits.map((p) => {
    const option = new Option(label(p), p.id);
    // Picking someone already listed swaps the two players (see the change handler).
    if (sameSlot.has(p.id)) option.textContent += ` — ${depthSlotLabel(slot)} ${sameSlot.get(p.id) + 1} (swap)`;
    else if (taken?.has(p.id)) option.textContent += ` — starts at ${taken.get(p.id)} (swap)`;
    return option;
  }));
  const saved = chosen && roster.find((p) => p.id === chosen);
  if (saved && fitRank(slot, saved.position) === 99) {
    // Saved before the position rules (or his position changed): kept, but flagged.
    select.append(new Option(`${label(saved)} — not allowed at ${slot}`, saved.id));
    select.classList.add("is-stale");
  }
  if (chosen && !roster.some((p) => p.id === chosen)) {
    const found = findPlayerById(officeData, chosen);
    const onPs = found && isPracticeSquad(found.player.seasons?.[currentLeagueYear()]);
    const out = found && found.teamId === activeTeamId ? dcUnavailable(found.player) : "";
    select.append(new Option(`${found ? found.player.name : "Removed player"} (${out === "CEL" ? "on the CEL" : out === "injured" ? "injured" : onPs ? "practice squad, not elevated" : "not on roster"})${dcOverall(chosen) !== null ? ` · ${dcOverall(chosen)}` : ""}`, chosen));
    select.classList.add("is-stale");
  }
  select.value = chosen || "";
  select.classList.toggle("is-empty", !chosen);
  select.disabled = !storageIsAvailable;
  return select;
}

// Changes this team made that the commissioner hasn't marked done on Stream Updates yet, by "SLOT:index" (or the scheme /
// auto-sub key): highlighted on the chart until they're done. A team's first depth chart isn't highlighted (nothing
// was set in the game before it): only when it already had one done before, or a change replaced something.
let dcPendingMap = new Map();
let dcPendingSince = null;
function dcPendingChanges() {
  const all = (officeData.streamUpdates || []).filter((u) => u && u.teamId === activeTeamId);
  const open = all.filter((u) => !u.done).sort((a, b) => Date.parse(a.createdAt || 0) - Date.parse(b.createdAt || 0));
  const map = new Map();
  for (const u of open) for (const c of u.changes || []) map.set(c.index >= 0 ? `${c.slot}:${c.index}` : c.slot, c);
  const hadOne = all.some((u) => u.done) || [...map.values()].some((c) => c.from);
  dcPendingSince = open.length ? open[0].createdAt : null;
  return hadOne ? map : new Map();
}
const dcChangedTitle = (c) => `Changed from ${c.from || "empty"}: waiting for the commissioner to make it in the game.`;
function renderDepthChart() {
  if (!depthPanel) return;
  if (!siteMaySeeDepthChart(activeTeamId)) { depthPanel.replaceChildren(); depthPanel.hidden = true; return; }
  dcPendingMap = dcPendingChanges();
  dcOverallCache = new Map(); // picks or rating changes since the last render show up
  dcSpecEnsure();
  dcSpecRefresh();
  const chart = depthChartFor(activeTeamId);
  const roster = depthRoster();
  const team = nflTeams.find(({ id }) => id === activeTeamId);

  const head = document.createElement("div");
  head.className = "depth-head";
  const title = document.createElement("div");
  title.innerHTML = '<span class="panel-index">DEPTH CHART</span>';
  const h3 = document.createElement("h3");
  h3.textContent = `${team.name} Depth Chart`;
  title.append(h3);
  const actions = document.createElement("div");
  actions.className = "depth-actions";
  const auto = document.createElement("button");
  auto.type = "button";
  auto.className = "workspace-button";
  auto.dataset.action = "autofill";
  auto.textContent = "Fill empty spots by position";
  auto.title = "Fills only the empty spots: best-fitting positions first, then highest overall";
  const clear = document.createElement("button");
  clear.type = "button";
  clear.className = "workspace-button";
  clear.dataset.action = "clear";
  clear.textContent = "Clear depth chart";
  const bestBtn = document.createElement("button");
  bestBtn.type = "button";
  bestBtn.className = "button button-lime";
  bestBtn.dataset.action = "best";
  bestBtn.textContent = "Generate best lineup";
  bestBtn.title = "Puts the best available player (highest league overall) at every spot; no one starts at two offensive/defensive positions";
  actions.append(bestBtn, auto, clear);
  // Commissioner: mark this team's waiting changes done right here (same as Stream Updates › Mark done).
  const openUpdates = (officeData.streamUpdates || []).filter((u) => u && u.teamId === activeTeamId && !u.done);
  if (siteIsCommissioner() && openUpdates.length) {
    const n = openUpdates.reduce((t, u) => t + (u.changes?.length || 0), 0);
    const doneBtn = document.createElement("button");
    doneBtn.type = "button";
    doneBtn.className = "button button-lime";
    doneBtn.dataset.action = "stream-done";
    doneBtn.textContent = `Mark ${n} change${n === 1 ? "" : "s"} done ✓`;
    doneBtn.title = "Made in the game: clears the highlights and the waiting update on Stream Updates";
    actions.prepend(doneBtn);
  }
  head.append(title, actions);
  // Unsaved edits: Save & submit / Discard. Another team's draft (team switched) is undone first.
  if (dcDraftBase && dcDraftBase.team !== activeTeamId) {
    if (officeData.depthCharts) officeData.depthCharts[dcDraftBase.team] = JSON.parse(JSON.stringify(dcDraftBase.chart));
    dcDraftBase = null;
  }
  const draftN = dcDraftChanges().length;
  if (storageIsAvailable) {
    const bar = document.createElement("div");
    bar.className = `dc-submit-bar${draftN ? " has-changes" : ""}`;
    const label = document.createElement("span");
    label.className = "dc-submit-label";
    label.textContent = draftN ? `${draftN} unsaved change${draftN === 1 ? "" : "s"}. Press Save & submit when your depth chart is ready.` : "Make your changes, then press Save & submit to send them to the commissioner.";
    const submit = document.createElement("button");
    submit.type = "button";
    submit.className = "button button-lime";
    submit.dataset.action = "dc-submit";
    submit.textContent = "Save & submit depth chart";
    submit.disabled = !draftN;
    bar.append(label, submit);
    if (draftN) {
      const discard = document.createElement("button");
      discard.type = "button";
      discard.className = "workspace-button";
      discard.dataset.action = "dc-discard";
      discard.textContent = "Discard changes";
      bar.append(discard);
    }
    title.append(bar);
  }
  if (dcPendingMap.size) {
    const note = document.createElement("p");
    note.className = "dc-pending-note";
    const when = dcPendingSince ? new Date(dcPendingSince).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
    note.textContent = `${dcPendingMap.size} change${dcPendingMap.size === 1 ? "" : "s"}${when ? ` since ${when}` : ""} waiting for the commissioner to make in the game: highlighted until they're marked done.`;
    title.append(note);
  }

  const layout = document.createElement("div");
  layout.className = "depth-layout";
  const sections = document.createElement("div");
  sections.className = "depth-sections";
  sections.append(formationView(chart, roster));
  const schemes = document.createElement("aside");
  schemes.className = "depth-schemes";
  const sh = document.createElement("h4");
  sh.textContent = "Team Schemes:";
  schemes.append(sh);
  for (const [field, label, list] of [["offense", "Offensive Scheme:", offenseSchemes], ["defense", "Defensive Scheme:", defenseSchemes], ["offPlaybook", "Offensive Playbook:", teamPlaybooks()], ["defPlaybook", "Defensive Playbook:", teamPlaybooks()]]) {
    const row = document.createElement("label");
    row.className = "depth-scheme-row";
    const span = document.createElement("span");
    span.textContent = label;
    let input;
    if (list) {
      // Dropdown of the league's schemes (an older typed value outside the list is kept as its own choice).
      input = document.createElement("select");
      input.className = "depth-scheme-select";
      const current = chart.schemes[field] || "";
      input.append(new Option(field.endsWith("Playbook") ? "Choose a playbook" : "Choose a scheme", ""), ...list.map((v) => new Option(v, v)));
      if (current && !list.includes(current)) input.append(new Option(`${current} (not in list)`, current));
      input.value = current;
      input.classList.toggle("is-empty", !current);
    } else {
      input = document.createElement("input");
      input.maxLength = depthSchemeFields[field];
      input.value = chart.schemes[field] || "";
      input.placeholder = "Team Name";
    }
    input.dataset.scheme = field;
    input.disabled = !storageIsAvailable;
    const schemeChange = dcPendingMap.get(`scheme:${field}`);
    if (schemeChange) { row.classList.add("is-changed"); row.title = dcChangedTitle(schemeChange); }
    input.setAttribute("aria-label", label.replace(":", ""));
    row.append(span, input);
    schemes.append(row);
  }
  schemes.append(jerseyPicker(chart), positionRequestBox());
  const counts = document.createElement("p");
  counts.className = "depth-count";
  const filled = Object.values(chart.slots).reduce((t, ids) => t + ids.filter(Boolean).length, 0);
  const total = Object.values(depthSlotSizes).reduce((a, b) => a + b, 0);
  counts.textContent = roster.length
    ? `${filled} of ${total} spots filled · ${roster.length} players on the ${currentLeagueYear()} roster`
    : `No players on this team's ${currentLeagueYear()} salary sheet yet. Add players on the ${currentLeagueYear()} tab to build the depth chart.`;
  schemes.append(counts);

  sections.append(autoSubsSection(chart));
  layout.append(sections, schemes);
  depthPanel.replaceChildren(head, layout);
}
globalThis.renderDepthChart = renderDepthChart;

// ---- Jersey for the next game: the team's jerseys for that game's side (home or away, plus any marked "either"),
// uploaded by the commissioner in Site Appearance. The pick is saved as schemes.jersey and goes in with Save & submit.
function jerseyPicker(chart) {
  const box = document.createElement("div");
  box.className = "depth-jersey";
  const h = document.createElement("h5");
  h.textContent = "Jersey for next game:";
  box.append(h);
  const game = typeof teamNextUnplayedGame === "function" ? teamNextUnplayedGame(officeData, activeTeamId) : null;
  const note = (text) => { const p = document.createElement("p"); p.className = "depth-jersey-note"; p.textContent = text; box.append(p); };
  if (!game) { note("No unplayed game on the schedule."); return box; }
  const where = document.createElement("p");
  where.className = "depth-jersey-game";
  where.textContent = `Week ${game.week} ${game.home ? "vs" : "@"} ${teamName(game.opponent)} · ${game.home ? "Home" : "Away"}`;
  box.append(where);
  const current = chart.schemes.jersey || "";
  const suffix = ` · Week ${game.week} ${game.home ? "home" : "away"}`;
  const list = teamJerseysFor(officeData, activeTeamId, game.home);
  if (!list.length) { note(`No ${game.home ? "home" : "away"} jerseys uploaded for this team yet. The commissioner adds them in Site Appearance › Team jerseys.`); return box; }
  const pending = dcPendingMap.get("scheme:jersey");
  if (pending) { box.classList.add("is-changed"); box.title = dcChangedTitle(pending); }
  const grid = document.createElement("div");
  grid.className = "depth-jersey-grid";
  for (const j of list) {
    const value = jerseyChoiceText(j, game);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `depth-jersey-card${current === value ? " is-picked" : ""}`;
    btn.dataset.jersey = value;
    btn.disabled = !storageIsAvailable;
    btn.setAttribute("aria-pressed", String(current === value));
    btn.title = current === value ? `${j.name} (picked; click again to clear)` : `Wear the ${j.name} jersey`;
    const img = document.createElement("img");
    img.src = j.image; img.alt = ""; img.loading = "lazy";
    const name = document.createElement("span");
    name.textContent = j.name;
    btn.append(img, name);
    // A bigger look at it, without picking it.
    const zoom = document.createElement("button");
    zoom.type = "button";
    zoom.className = "depth-jersey-zoom";
    zoom.dataset.jerseyZoom = j.id;
    zoom.textContent = "⤢";
    zoom.title = `See the ${j.name} jersey bigger`;
    zoom.setAttribute("aria-label", zoom.title);
    const item = document.createElement("div");
    item.className = "depth-jersey-item";
    item.append(btn, zoom);
    grid.append(item);
  }
  box.append(grid);
  if (current && !current.endsWith(suffix)) note(`Last pick: ${current}. Choose one for this game.`);
  else if (!current) note("Nothing picked: the game uses its default.");
  return box;
}

// ---- Position change requests: ask the commissioner to move a player to another position. Saved right away (on their
// own, not with the depth chart's Save & submit); the commissioner approves or declines them here or on Stream Updates.
const dcPcr = { player: "", to: "", note: "" };
const pcrStatusText = { pending: "Waiting for the commissioner", approved: "Approved", declined: "Declined", withdrawn: "Withdrawn" };
function positionRequestBox() {
  const box = document.createElement("div");
  box.className = "depth-pcr";
  const h = document.createElement("h5");
  h.textContent = "Position change request:";
  box.append(h);
  const year = currentLeagueYear();
  const roster = selectedTeamData().roster
    .filter((p) => !p.activeSeasons.length || p.activeSeasons.includes(year))
    .map((p) => ({ id: p.id, name: p.name, pos: String(playerDisplayPosition(p, year) || "").toUpperCase() }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const canSubmit = storageIsAvailable && (typeof siteMayEditPage !== "function" || siteMayEditPage());
  if (canSubmit && roster.length) {
    const form = document.createElement("div");
    form.className = "depth-pcr-form";
    const field = (label, control) => { const l = document.createElement("label"); const span = document.createElement("span"); span.textContent = label; l.append(span, control); return l; };
    const player = document.createElement("select");
    player.dataset.pcrField = "player";
    player.append(new Option("Choose a player", ""), ...roster.map((p) => new Option(`${p.name}${p.pos ? ` (${p.pos})` : ""}`, p.id)));
    if (!roster.some((p) => p.id === dcPcr.player)) dcPcr.player = "";
    player.value = dcPcr.player;
    const current = roster.find((p) => p.id === dcPcr.player)?.pos || "";
    const to = document.createElement("select");
    to.dataset.pcrField = "to";
    to.append(new Option("New position", ""), ...positionRequestChoices(officeData).filter((p) => p !== current).map((p) => new Option(p, p)));
    if (dcPcr.to === current) dcPcr.to = "";
    to.value = dcPcr.to;
    const note = document.createElement("input");
    note.type = "text";
    note.maxLength = 300;
    note.placeholder = "Why? (optional)";
    note.dataset.pcrField = "note";
    note.value = dcPcr.note;
    const send = document.createElement("button");
    send.type = "button";
    send.className = "button button-lime";
    send.dataset.pcr = "submit";
    send.textContent = "Submit request";
    send.disabled = !dcPcr.player || !dcPcr.to;
    form.append(field("Player", player), field("Move to", to), field("Note", note), send);
    box.append(form);
  } else if (!roster.length) {
    const p = document.createElement("p"); p.className = "depth-jersey-note"; p.textContent = `No players on the ${year} roster yet.`; box.append(p);
  }
  // This team's requests: waiting ones first, then the latest decisions.
  const mine = (officeData.positionRequests || []).filter((r) => r.teamId === activeTeamId && r.status !== "withdrawn")
    .sort((a, b) => (a.status === "pending") - (b.status === "pending") || String(a.decidedAt || a.createdAt).localeCompare(String(b.decidedAt || b.createdAt))).reverse().slice(0, 8);
  if (mine.length) {
    const list = document.createElement("ul");
    list.className = "depth-pcr-list";
    for (const r of mine) {
      const li = document.createElement("li");
      li.className = `depth-pcr-item is-${r.status}`;
      const what = document.createElement("strong");
      what.textContent = `${r.playerName}: ${r.from || "—"} → ${r.to}`;
      const status = document.createElement("span");
      status.className = "depth-pcr-status";
      const day = new Date(r.decidedAt || r.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" });
      status.textContent = `${pcrStatusText[r.status]} · ${day}`;
      li.append(what, status);
      for (const [label, text] of [["Note", r.note], ["Commissioner", r.decisionNote]]) if (text) {
        const n = document.createElement("span"); n.className = "depth-pcr-note"; n.textContent = `${label}: ${text}`; li.append(n);
      }
      if (r.status === "pending" && storageIsAvailable) {
        const actions = document.createElement("div");
        actions.className = "depth-pcr-actions";
        const btn = (action, label, cls) => { const b = document.createElement("button"); b.type = "button"; b.className = cls; b.dataset.pcr = action; b.dataset.pcrId = r.id; b.textContent = label; return b; };
        if (siteIsCommissioner()) actions.append(btn("approve", "Approve ✓", "button button-lime"), btn("decline", "Decline", "workspace-button"));
        if (canSubmit) actions.append(btn("withdraw", "Withdraw", "workspace-button"));
        li.append(actions);
      }
      list.append(li);
    }
    box.append(list);
  }
  return box;
}
// Saved on its own: the change goes into the league as saved (not this page's unsaved depth chart edits), then into the page.
function pcrSave(change, message) {
  if (typeof whatIfActive !== "undefined" && whatIfActive) { workspaceStatus.textContent = "Position change requests can't be sent in What If mode."; return false; }
  let stored = null;
  try { stored = readStoredOffice(); } catch { stored = null; }
  if (!stored) { if (!change(officeData)) return false; saveOfficeData(message); return true; }
  const result = change(stored);
  if (!result) { workspaceStatus.textContent = "That request is no longer waiting. Reload the page to see the latest."; return false; }
  if (writeStoredOffice(stored) === false) { workspaceStatus.textContent = "You can only make changes on your own team's page. Nothing was saved."; return false; }
  officeData.positionRequests = JSON.parse(JSON.stringify(stored.positionRequests || []));
  if (result.status === "approved") applyPositionChange(officeData, result);
  workspaceStatus.textContent = message;
  return true;
}
async function pcrAction(button) {
  const action = button.dataset.pcr, id = button.dataset.pcrId;
  if (action === "submit") {
    const p = selectedTeamData().roster.find((x) => x.id === dcPcr.player);
    if (!p || !dcPcr.to) return;
    const from = String(playerDisplayPosition(p) || "").toUpperCase();
    if (pcrSave((d) => { const found = findPlayerById(d, p.id, { waivers: false }); return found && submitPositionRequest(d, activeTeamId, found.player, dcPcr.to, dcPcr.note); },
      `Position change request sent: ${p.name}, ${from || "—"} → ${dcPcr.to}. The commissioner will approve or decline it.`)) Object.assign(dcPcr, { player: "", to: "", note: "" });
  } else if (action === "withdraw") {
    if (!await confirmAction("Withdraw this position change request?", { confirmLabel: "Withdraw" })) return;
    pcrSave((d) => { const r = pendingPositionRequests(d).find((x) => x.id === id); if (!r) return null; Object.assign(r, { status: "withdrawn", decidedAt: new Date().toISOString() }); return r; }, "Position change request withdrawn.");
  } else if ((action === "approve" || action === "decline") && siteIsCommissioner()) {
    const r = pendingPositionRequests(officeData).find((x) => x.id === id);
    if (!r) return;
    if (!await confirmAction(action === "approve" ? `Move ${r.playerName} from ${r.from || "—"} to ${r.to}? His position changes on the site from this season on.` : `Decline moving ${r.playerName} to ${r.to}?`,
      { confirmLabel: action === "approve" ? "Approve" : "Decline", danger: action === "decline" })) return;
    pcrSave((d) => decidePositionRequest(d, id, action === "approve"),
      action === "approve" ? `${r.playerName} is now listed at ${r.to}. Make the change in the game too.` : `${r.playerName}'s position change declined.`);
  }
  renderDepthChart();
}

// ---- Auto subs: In / Out thresholds (0–100) per position group, like Madden's auto-sub sliders. ----
// Not set = the league default (In 80, Out 60), shown on the slider and in the box (dimmed) without being saved.
const autoSubDefaults = { in: 80, out: 60 };
function autoSubsSection(chart) {
  chart.autoSubs = chart.autoSubs || {};
  const section = document.createElement("section");
  section.className = "depth-section depth-subs";
  const h4 = document.createElement("h4");
  h4.textContent = "Auto Subs";
  const note = document.createElement("p");
  note.className = "depth-subs-note";
  note.textContent = `Drag a slider or type a number from 0 to 100. Not set uses the default: In ${autoSubDefaults.in}, Out ${autoSubDefaults.out} (clear a box to put that one back, or use Reset to defaults for all of them). In can't be lower than Out.`;
  const tables = document.createElement("div");
  tables.className = "depth-subs-tables";
  for (const [side, groups] of autoSubGroups) {
    const table = document.createElement("table");
    table.className = "depth-subs-table";
    const cap = document.createElement("caption");
    cap.textContent = side;
    const head = table.createTHead().insertRow();
    for (const label of ["Position", "In (0-100)", "Out (0-100)"]) {
      const th = document.createElement("th");
      th.scope = "col";
      th.textContent = label;
      head.append(th);
    }
    const body = table.createTBody();
    for (const group of groups) {
      const row = body.insertRow();
      const th = document.createElement("th");
      th.scope = "row";
      th.textContent = group;
      row.append(th);
      // Saved before the In ≥ Out rule: flag it so it gets fixed.
      const effIn = chart.autoSubs[group]?.in ?? autoSubDefaults.in, effOut = chart.autoSubs[group]?.out ?? autoSubDefaults.out;
      if (effIn < effOut) { row.classList.add("is-invalid"); th.title = `In (${effIn}) is lower than Out (${effOut}). Raise In or lower Out.`; th.textContent = `${group} ⚠`; }
      for (const dir of ["in", "out"]) {
        const cell = row.insertCell();
        const value = chart.autoSubs[group]?.[dir];
        const wrap = document.createElement("div");
        wrap.className = `depth-sub${value == null ? " is-unset" : ""}`;
        const subChange = dcPendingMap.get(`sub:${group}:${dir}`);
        if (subChange) { wrap.classList.add("is-changed"); wrap.title = dcChangedTitle(subChange); }
        const range = document.createElement("input");
        range.type = "range";
        range.min = "0";
        range.max = "100";
        range.step = "1";
        range.value = String(value ?? autoSubDefaults[dir]);
        range.dataset.sub = group;
        range.dataset.dir = dir;
        range.setAttribute("aria-label", `${group} auto sub ${dir}`);
        range.disabled = !storageIsAvailable;
        const number = document.createElement("input");
        number.type = "number";
        number.min = "0";
        number.max = "100";
        number.step = "1";
        number.inputMode = "numeric";
        number.value = value == null ? "" : String(value);
        number.placeholder = String(autoSubDefaults[dir]);
        if (value == null) number.title = `Default (${autoSubDefaults[dir]})`;
        number.dataset.sub = group;
        number.dataset.dir = dir;
        number.setAttribute("aria-label", `${group} auto sub ${dir} value`);
        number.disabled = !storageIsAvailable;
        wrap.append(range, number);
        cell.append(wrap);
      }
    }
    table.prepend(cap);
    tables.append(table);
  }
  const head = document.createElement("div");
  head.className = "depth-subs-head";
  const reset = document.createElement("button");
  reset.type = "button";
  reset.className = "workspace-button depth-subs-reset";
  reset.dataset.action = "subs-reset";
  reset.textContent = "Reset to defaults";
  reset.title = `Set every position back to the default: In ${autoSubDefaults.in}, Out ${autoSubDefaults.out}`;
  reset.disabled = !storageIsAvailable || !Object.keys(chart.autoSubs).length;
  head.append(h4, reset);
  section.append(head, note, tables);
  return section;
}

// Live readout while dragging; saved on release (the change event).
depthPanel?.addEventListener("input", (event) => {
  if (event.target.dataset?.pcrField === "note") { dcPcr.note = event.target.value; return; }
  const range = event.target.closest('input[type="range"][data-sub]');
  if (!range) return;
  const wrap = range.parentElement;
  // Keep In ≥ Out while dragging: stop at the other side's value.
  const chart = depthChartFor(activeTeamId);
  const other = range.dataset.dir === "in" ? "out" : "in";
  const otherValue = chart.autoSubs?.[range.dataset.sub]?.[other] ?? autoSubDefaults[other];
  if (range.dataset.dir === "in" && Number(range.value) < otherValue) range.value = String(otherValue);
  if (range.dataset.dir === "out" && Number(range.value) > otherValue) range.value = String(otherValue);
  wrap.classList.remove("is-unset");
  wrap.querySelector('input[type="number"]').value = range.value;
});

// ---- Stream updates: every depth chart change is queued for the commissioner (Admin → Stream Updates). ----
function depthName(id) {
  if (!id) return "";
  const found = findPlayerById(officeData, id);
  return found ? found.player.name : "Removed player";
}
const copySlots = (chart) => JSON.parse(JSON.stringify(chart.slots || {}));
function slotChanges(before, after) {
  const changes = [];
  for (const [, rows] of depthChartSections) {
    for (const [slot, size] of rows) {
      for (let i = 0; i < size; i += 1) {
        const from = (before[slot] || [])[i] || "";
        const to = (after[slot] || [])[i] || "";
        if (from !== to) changes.push({ slot, index: i, from: depthName(from), to: depthName(to) });
      }
    }
  }
  return changes;
}
// ---- Save & submit: edits stay on this page until the member presses Save & submit. Then the whole difference from
// the depth chart as it was (spots, auto subs, schemes) is saved and sent to the commissioner's stream updates at once.
let dcDraftBase = null; // { team, chart } as last saved, taken before the first edit
function dcDraftStart() {
  if (!dcDraftBase || dcDraftBase.team !== activeTeamId) dcDraftBase = { team: activeTeamId, chart: JSON.parse(JSON.stringify(depthChartFor(activeTeamId))) };
}
function dcDraftChanges() {
  if (!dcDraftBase || dcDraftBase.team !== activeTeamId) return [];
  const before = dcDraftBase.chart, after = depthChartFor(activeTeamId);
  const changes = slotChanges(before.slots || {}, after.slots || {});
  const groups = new Set([...Object.keys(before.autoSubs || {}), ...Object.keys(after.autoSubs || {})]);
  for (const group of groups) for (const dir of ["in", "out"]) {
    const from = before.autoSubs?.[group]?.[dir], to = after.autoSubs?.[group]?.[dir];
    if ((from ?? null) !== (to ?? null)) changes.push({ slot: `sub:${group}:${dir}`, index: -1, from: from == null ? "" : String(from), to: to == null ? "" : String(to) });
  }
  for (const key of new Set([...Object.keys(before.schemes || {}), ...Object.keys(after.schemes || {})])) {
    const from = before.schemes?.[key] || "", to = after.schemes?.[key] || "";
    if (from !== to) changes.push({ slot: `scheme:${key}`, index: -1, from, to });
  }
  return changes;
}
// An edit made on the page: kept here (not saved) until Save & submit.
function dcHold(message) {
  const n = dcDraftChanges().length;
  workspaceStatus.textContent = `${String(message).replace(/ ?Sent to the commissioner's stream updates\./, "")}${n ? ` Not submitted yet: press Save & submit (${n} change${n === 1 ? "" : "s"}).` : ""}`;
}
function dcDraftSubmit() {
  const changes = dcDraftChanges();
  if (!changes.length) { dcDraftBase = null; workspaceStatus.textContent = "No depth chart changes to submit."; renderDepthChart(); return; }
  if (typeof recordStreamUpdate === "function") recordStreamUpdate(officeData, activeTeamId, changes);
  dcDraftBase = null;
  saveOfficeData(`Depth chart saved and submitted: ${changes.length} change${changes.length === 1 ? "" : "s"} sent to the commissioner's stream updates.`);
  renderDepthChart();
}
async function dcDraftDiscard() {
  const n = dcDraftChanges().length;
  if (n && !await confirmAction(`Undo your ${n} unsaved depth chart change${n === 1 ? "" : "s"}?`, { confirmLabel: "Discard changes", danger: true })) return;
  if (dcDraftBase) officeData.depthCharts[dcDraftBase.team] = JSON.parse(JSON.stringify(dcDraftBase.chart));
  dcDraftBase = null;
  workspaceStatus.textContent = "Unsaved depth chart changes discarded.";
  renderDepthChart();
}
window.addEventListener("beforeunload", (event) => {
  if (!dcDraftChanges().length) return;
  event.preventDefault();
  event.returnValue = "";
});
function queueStream() { /* sent at Save & submit (dcDraftSubmit) */ }

depthPanel?.addEventListener("change", (event) => {
  const pcrField = event.target.closest("[data-pcr-field]");
  if (pcrField) { dcPcr[pcrField.dataset.pcrField] = pcrField.value; if (pcrField.dataset.pcrField !== "note") renderDepthChart(); return; }
  dcDraftStart();
  const chart = depthChartFor(activeTeamId);
  const select = event.target.closest("[data-slot]");
  if (select) {
    const slot = select.dataset.slot;
    const before = copySlots(chart);
    const index = Number(select.dataset.index);
    const list = (name) => { const ids = [...(chart.slots[name] || [])]; while (ids.length < depthSlotSizes[name]) ids.push(""); return ids; };
    const store = (name, ids) => { while (ids.length && !ids[ids.length - 1]) ids.pop(); if (ids.length) chart.slots[name] = ids; else delete chart.slots[name]; };
    const ids = list(slot);
    const picked = select.value;
    const replaced = ids[index] || "";
    const nameOf = (id) => findPlayerById(officeData, id)?.player.name || "";
    let swapped = "";
    // Already listed at this position: the two swap places.
    const j = picked ? ids.findIndex((id, i) => id === picked && i !== index) : -1;
    if (j >= 0) {
      ids[j] = replaced;
      swapped = replaced ? ` ${nameOf(replaced)} moves to ${depthSlotLabel(slot)} ${j + 1}.` : ` ${depthSlotLabel(slot)} ${j + 1} is now empty.`;
    }
    ids[index] = picked;
    store(slot, ids);
    // A starting spot taking someone who starts at another Offense/Defense spot: the one replaced here takes his old spot
    // (if his position is allowed there; otherwise that spot is left empty).
    const starterSpots = dcStarterSpots(chart);
    if (picked && j < 0 && starterSpots.has(`${slot}:${index}`)) {
      for (const [key, label] of starterSpots) {
        const [other, k] = key.split(":");
        if (key === `${slot}:${index}`) continue;
        const otherIds = list(other);
        if (otherIds[Number(k)] !== picked) continue;
        const roster = depthRoster();
        const fits = replaced && roster.some((p) => p.id === replaced && fitRank(other, p.position) < 99);
        otherIds[Number(k)] = fits ? replaced : "";
        store(other, otherIds);
        swapped += fits ? ` ${nameOf(replaced)} moves to ${label}.` : ` ${label} is now empty${replaced ? ` (${nameOf(replaced)} can't play there)` : ""}.`;
      }
    }
    const player = picked ? (nameOf(picked) || select.selectedOptions[0].textContent.replace(/ · \d+$/, "")) : "empty";
    queueStream(slotChanges(before, chart.slots));
    dcHold(`${depthSlotLabel(slot)} ${index + 1}: ${player}.${swapped} Sent to the commissioner's stream updates.`);
    renderDepthChart();
    return;
  }
  const sub = event.target.closest("[data-sub]");
  if (sub) {
    const group = sub.dataset.sub;
    const dir = sub.dataset.dir;
    chart.autoSubs = chart.autoSubs || {};
    const raw = sub.value.trim();
    const previous = chart.autoSubs[group]?.[dir];
    let value = raw === "" ? null : Math.round(Number(raw));
    if (value !== null && (!Number.isFinite(value) || value < 0 || value > 100)) {
      dcHold("Auto sub values go from 0 to 100.");
      renderDepthChart();
      return;
    }
    // In can't be lower than Out (an unset side counts as its default).
    const other = dir === "in" ? "out" : "in";
    const otherValue = chart.autoSubs[group]?.[other] ?? autoSubDefaults[other];
    let clamped = "";
    if (value !== null && dir === "in" && value < otherValue) { value = otherValue; clamped = ` In can't be lower than Out (${otherValue}), so it's ${otherValue}.`; }
    if (value !== null && dir === "out" && value > otherValue) { value = otherValue; clamped = ` Out can't be higher than In (${otherValue}), so it's ${otherValue}.`; }
    if (value === null && autoSubDefaults[dir] !== undefined && (dir === "in" ? autoSubDefaults.in < otherValue : autoSubDefaults.out > otherValue)) {
      dcHold(`${group}: the default ${dir === "in" ? "In" : "Out"} (${autoSubDefaults[dir]}) would be ${dir === "in" ? "lower than Out" : "higher than In"} (${otherValue}). Change the ${other === "in" ? "In" : "Out"} first, or use Reset to defaults.`);
      renderDepthChart();
      return;
    }
    const entry = { ...(chart.autoSubs[group] || {}) };
    if (value === null) delete entry[dir]; else entry[dir] = value;
    if (Object.keys(entry).length) chart.autoSubs[group] = entry; else delete chart.autoSubs[group];
    if ((previous ?? null) !== value) queueStream([{ slot: `sub:${group}:${dir}`, index: -1, from: previous == null ? "" : String(previous), to: value === null ? "" : String(value) }]);
    dcHold(`${group} auto sub ${dir === "in" ? "In" : "Out"}: ${value === null ? `default (${autoSubDefaults[dir]})` : value}.${clamped}`);
    renderDepthChart();
    return;
  }
  const input = event.target.closest("[data-scheme]");
  if (input) {
    const value = input.value.trim().slice(0, depthSchemeFields[input.dataset.scheme]);
    const previous = chart.schemes[input.dataset.scheme] || "";
    if (value) chart.schemes[input.dataset.scheme] = value; else delete chart.schemes[input.dataset.scheme];
    input.classList.toggle("is-empty", !value);
    if (previous !== value) queueStream([{ slot: `scheme:${input.dataset.scheme}`, index: -1, from: previous, to: value }]);
    // Redraw so the Save & submit bar turns on (its button stays disabled until there's a change to submit).
    if (input.dataset.scheme === "defense" && value !== previous && dcTab !== "overview" && dcTab !== "madden") dcTab = "defense"; // the front follows the scheme
    renderDepthChart();
    dcHold(`${{ offense: "Offensive scheme", defense: "Defensive scheme", offPlaybook: "Offensive playbook", defPlaybook: "Defensive playbook" }[input.dataset.scheme] || "Scheme"}: ${value || "cleared"}.`);
  }
});

depthPanel?.addEventListener("click", async (event) => {
  const pcrBtn = event.target.closest("[data-pcr]");
  if (pcrBtn) { await pcrAction(pcrBtn); return; }
  const specBtn = event.target.closest("[data-spec-slot]");
  if (specBtn) { dcSpecSlot = specBtn.dataset.specSlot; renderDepthChart(); return; }
  const tab = event.target.closest("[data-dc-tab]");
  if (tab) { dcTab = tab.dataset.dcTab; renderDepthChart(); return; }
  const dcmSideBtn = event.target.closest("[data-dcm-side]");
  if (dcmSideBtn) { dcmSide = dcmSideBtn.dataset.dcmSide; renderDepthChart(); return; }
  const dcmSlotBtn = event.target.closest("[data-dcm-slot]");
  if (dcmSlotBtn) { dcmSlot = dcmSlotBtn.dataset.dcmSlot; renderDepthChart(); return; }
  const dcmMoveBtn = event.target.closest("[data-dcm-move]");
  if (dcmMoveBtn) {
    if (!storageIsAvailable) return;
    dcDraftStart();
    const chart = depthChartFor(activeTeamId);
    const slot = dcmSlot;
    const i = Number(dcmMoveBtn.dataset.dcmIndex);
    const j = i + Number(dcmMoveBtn.dataset.dcmMove);
    const size = depthSlotSizes[slot];
    if (j < 0 || j >= size) return;
    const before = copySlots(chart);
    const ids = [...(chart.slots[slot] || [])];
    while (ids.length < size) ids.push("");
    [ids[i], ids[j]] = [ids[j], ids[i]];
    // A player may start at only one Offense/Defense spot: don't move someone into a starting spot he already starts elsewhere.
    const spots = dcStarterSpots(chart);
    for (const k of [i, j]) {
      const label = spots.get(`${slot}:${k}`);
      const pid = ids[k];
      if (!label || !pid) continue;
      const elsewhere = dcStartersById({ ...chart, slots: { ...chart.slots, [slot]: [] } }).get(pid);
      if (elsewhere) { dcHold(`${depthName(pid)} already starts at ${elsewhere}, so he can't also start at ${label}. Pick someone else there.`); renderDepthChart(); return; }
    }
    while (ids.length && !ids[ids.length - 1]) ids.pop();
    if (ids.length) chart.slots[slot] = ids; else delete chart.slots[slot];
    const moved = depthName(ids[j]) || "Empty spot";
    queueStream(slotChanges(before, chart.slots));
    dcHold(`${moved} moved to ${depthSlotLabel(slot)} ${j + 1}. Sent to the commissioner's stream updates.`);
    renderDepthChart();
    return;
  }
  const zoom = event.target.closest("[data-jersey-zoom]");
  if (zoom) {
    const j = (officeData.teamJerseys?.[activeTeamId] || []).find((x) => x.id === zoom.dataset.jerseyZoom);
    if (j && typeof siteImagePopup === "function") siteImagePopup(j.image, `${teamName(activeTeamId)} · ${j.name}`);
    return;
  }
  const jersey = event.target.closest("[data-jersey]");
  if (jersey && storageIsAvailable) {
    dcDraftStart();
    const chart = depthChartFor(activeTeamId);
    chart.schemes = chart.schemes || {};
    const value = jersey.dataset.jersey.slice(0, depthSchemeFields.jersey);
    if (chart.schemes.jersey === value) delete chart.schemes.jersey; else chart.schemes.jersey = value;
    dcHold(chart.schemes.jersey ? `Jersey: ${value}.` : "Jersey pick cleared.");
    renderDepthChart();
    return;
  }
  const button = event.target.closest("[data-action]");
  if (!button || !storageIsAvailable) return;
  if (button.dataset.action === "dc-submit") { dcDraftSubmit(); return; }
  if (button.dataset.action === "dc-discard") { dcDraftDiscard(); return; }
  if (button.dataset.action === "stream-done") {
    if (!siteIsCommissioner()) return;
    const now = new Date().toISOString();
    const open = (officeData.streamUpdates || []).filter((u) => u && u.teamId === activeTeamId && !u.done);
    open.forEach((u) => { u.done = true; u.doneAt = now; });
    saveOfficeData(`${teamName(activeTeamId)} depth chart changes marked done.`);
    renderDepthChart();
    return;
  }
  dcDraftStart();
  const chart = depthChartFor(activeTeamId);
  if (button.dataset.action === "subs-reset") {
    if (!await confirmAction(`Set every auto sub back to the default (In ${autoSubDefaults.in}, Out ${autoSubDefaults.out})?`, { confirmLabel: "Reset auto subs" })) return;
    chart.autoSubs = {};
    dcHold("Auto subs reset to the defaults.");
    renderDepthChart();
    return;
  }
  if (button.dataset.action === "clear") {
    if (!await confirmAction("Clear every spot on this depth chart? Team schemes are kept.", { confirmLabel: "Clear depth chart", danger: true })) return;
    const before = copySlots(chart);
    chart.slots = {};
    queueStream(slotChanges(before, chart.slots));
    dcHold("Depth chart cleared.");
    renderDepthChart();
    return;
  }
  // "Fill empty spots" keeps what's there; "Best lineup" starts over. Both: starters on Offense/Defense first (each
  // player starts at one spot only), then backups and Special Teams/Specialists (which may repeat players, as Madden allows).
  const best = button.dataset.action === "best";
  if (best && !await confirmAction("Replace this whole depth chart with the best available player at every spot (by league overall)? Team schemes and auto subs are kept.", { confirmLabel: "Set best lineup" })) return;
  const roster = depthRoster();
  const beforeFill = copySlots(chart);
  const ovr = (p, slot) => (slot ? slotOvr(slot, p.id) : dcOverall(p.id)) ?? -1;
  const slotList = depthChartSections.flatMap(([, rows]) => rows.map(([slot, size]) => ({ slot, size })));
  const ids = Object.fromEntries(slotList.map(({ slot, size }) => {
    const list = best ? [] : [...(chart.slots[slot] || [])];
    while (list.length < size) list.push("");
    return [slot, list];
  }));
  const starterSpots = [...dcStarterSpots(chart).keys()].map((key) => { const [slot, index] = key.split(":"); return { slot, index: Number(index) }; });
  const isStarterSpot = new Set(starterSpots.map(({ slot, index }) => `${slot}:${index}`));
  const starters = new Set(starterSpots.map(({ slot, index }) => ids[slot][index]).filter(Boolean));
  // Primary position beats secondary; then the higher overall; then the bigger cap hit.
  const score = (slot, p) => (99 - fitRank(slot, p.position)) * 100000 + ovr(p, slot) * 1000 + Math.min(9, p.cap / 5e6);
  // Primary positions first (best overall), then secondary positions (best overall).
  const ranked = (slot) => roster.filter((p) => fitRank(slot, p.position) < 99).sort((x, y) => score(slot, y) - score(slot, x));
  let added = 0;
  // Starters: the best player/spot pairs first, across every starting spot at once.
  const pairs = [];
  for (const { slot, index } of starterSpots) {
    if (ids[slot][index]) continue;
    for (const p of ranked(slot)) pairs.push({ slot, index, p, value: score(slot, p) });
  }
  pairs.sort((a, b) => b.value - a.value);
  for (const { slot, index, p } of pairs) {
    if (ids[slot][index] || starters.has(p.id)) continue;
    ids[slot][index] = p.id;
    starters.add(p.id);
    added += 1;
  }
  // Everything else, spot by spot: best available not already listed in that slot (a starter at one spot can back up another).
  for (const { slot, size } of slotList) {
    for (let i = 0; i < size; i += 1) {
      if (ids[slot][i] || isStarterSpot.has(`${slot}:${i}`)) continue;
      const pool = ranked(slot).filter((p) => !ids[slot].includes(p.id));
      const pick = pool[0]; // starters elsewhere can be 2nd string here
      if (!pick) continue;
      ids[slot][i] = pick.id;
      added += 1;
    }
  }
  for (const { slot } of slotList) {
    const list = ids[slot];
    while (list.length && !list[list.length - 1]) list.pop();
    if (list.length) chart.slots[slot] = list; else delete chart.slots[slot];
  }
  queueStream(slotChanges(beforeFill, chart.slots));
  dcHold(best ? `Best lineup set: ${added} spots filled by league overall. Change any of them with the dropdowns.`
    : added ? `Filled ${added} empty ${added === 1 ? "spot" : "spots"} by position. Change any of them with the dropdowns.` : "No empty spots could be filled: no more players fit those positions.");
  renderDepthChart();
});

// The team sheet may already be on this tab (team.html#depth-chart) before this script loaded.
if (depthPanel && !depthPanel.hidden) renderDepthChart();

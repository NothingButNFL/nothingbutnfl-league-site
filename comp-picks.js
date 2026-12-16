// Compensatory Picks (Season Information): the commissioner lists last offseason's unrestricted free agents who changed
// teams; compCalc (league-core.js) values them, cancels them team by team and projects the comp picks.
let officeData = emptyOfficeData();
let cpCanSave = siteMayEditPage();
try { officeData = readStoredOffice() || officeData; } catch { cpCanSave = false; }
const cpStatus = document.querySelector("#cp-status");
const cpEl = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const cpMoney = (n) => (n >= 1e6 ? `$${(n / 1e6).toFixed(n % 1e6 === 0 ? 0 : 2).replace(/\.?0+$/, "")}M` : formatCurrency(n));
const cpOrdinal = (n) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;
// Only the Commissioner (not a Co-Commissioner or anyone else) can change this page.
const cpCommish = () => cpCanSave && typeof siteIsHeadCommissioner === "function" && siteIsHeadCommissioner();
let cpYear = null;
let cpEditing = null;

function cpDefaultYear() {
  // The next draft: the season being played + 1 (a draft that's done is past).
  const season = seasonInPlay(officeData) || currentLeagueYear();
  return season + 1;
}
function cpYears() {
  const set = new Set([cpDefaultYear(), ...Object.keys(officeData.compPicks || {}).map(Number)]);
  return [...set].sort((a, b) => b - a);
}
function cpLogo(teamId) {
  const img = cpEl("img", "cp-logo");
  img.alt = "";
  img.loading = "lazy";
  try { img.src = themeLogoUrl(teamId); } catch { /* unknown team */ }
  return img;
}
function cpTeam(teamId, short = false) {
  const span = cpEl("span", "cp-team");
  span.append(cpLogo(teamId), cpEl("span", "", short ? teamId : teamName(teamId)));
  return span;
}
function cpSave(message) {
  if (!cpCommish()) { cpStatus.textContent = "Only the Commissioner can change this page."; return false; }
  try { writeStoredOffice(officeData); } catch (error) { cpStatus.textContent = `Could not save: ${error.message}.`; return false; }
  if (message) cpStatus.textContent = message;
  return true;
}
const cpList = () => (officeData.compPicks?.[cpYear]?.cfas || []);
function cpSetList(list) {
  officeData.compPicks = { ...(officeData.compPicks || {}) };
  if (list.length) officeData.compPicks[cpYear] = { cfas: list };
  else delete officeData.compPicks[cpYear];
  if (!Object.keys(officeData.compPicks).length) delete officeData.compPicks;
}
const cpRoundLabel = (r) => (r ? cpOrdinal(r) : "—");

function renderTiles(calc) {
  const counted = calc.rows.filter((r) => r.qualifies).length;
  const awarded = calc.picks.filter((p) => p.awarded).length;
  const tiles = [
    [String(calc.rows.length), "free agents listed"],
    [String(counted), "count as CFAs"],
    [String(awarded + calc.supplemental.length), `comp picks (${calc.supplemental.length ? `${calc.supplemental.length} supplemental` : `${calc.picks.length - awarded} over the 32 cap`})`],
    [formatDeadline(calc.deadline), "signing deadline"]
  ];
  document.querySelector("#cp-tiles").replaceChildren(...tiles.map(([big, small]) => { const d = cpEl("div", "cp-tile"); d.append(cpEl("strong", "", big), cpEl("small", "", small)); return d; }));
  document.querySelector("#cp-line").textContent = `${formatCurrency(calc.line)} for ${calc.season}`;
}
function renderPicks(calc) {
  const rows = [];
  let n = 0;
  for (const p of calc.picks) {
    const tr = document.createElement("tr");
    if (!p.awarded) tr.className = "is-out";
    tr.insertCell().textContent = p.awarded ? String(++n) : "—";
    tr.insertCell().textContent = cpOrdinal(p.round);
    tr.insertCell().append(cpTeam(p.teamId));
    const who = tr.insertCell();
    if (p.kind === "net") who.textContent = `Net value (lost ${p.fnv} more points than gained)`;
    else { who.append(cpEl("strong", "", p.cfa.player), cpEl("small", "", ` to ${p.cfa.gainedBy} · ${cpMoney(p.cfa.apy)} APY`)); }
    tr.insertCell().textContent = p.kind === "net" ? "—" : `${p.cfa.fnv} · ${p.cfa.pct.toFixed(1)}%`;
    tr.insertCell().append(cpEl("span", `cp-tag${p.awarded ? "" : " is-out"}`, !p.awarded ? "Past 32" : p.kind === "net" ? "Net value 7th" : p.cfa.capped ? "10-yr vet: 5th max" : ""));
    rows.push(tr);
  }
  if (calc.supplemental.length) {
    // Supplemental picks (fewer than 32 earned): one row, teams in draft order.
    const tr = document.createElement("tr");
    tr.className = "is-supp";
    tr.insertCell().textContent = `${n + 1}–${n + calc.supplemental.length}`;
    n += calc.supplemental.length;
    tr.insertCell().textContent = "7th+";
    const teams = tr.insertCell();
    teams.colSpan = 3;
    teams.append(cpEl("strong", "", `${calc.supplemental.length} supplemental pick${calc.supplemental.length === 1 ? "" : "s"}, after the other comp picks, in draft order: `),
      cpEl("span", "", calc.supplemental.map((x) => x.teamId).join(", ")));
    tr.insertCell().append(cpEl("span", "cp-tag", "Supplemental"));
    rows.push(tr);
  }
  // Teams over 4
  for (const t of Object.values(calc.teams)) for (const p of t.picks.filter((x) => x.over4)) {
    const tr = document.createElement("tr");
    tr.className = "is-out";
    tr.insertCell().textContent = "—";
    tr.insertCell().textContent = cpOrdinal(p.round);
    tr.insertCell().append(cpTeam(p.teamId));
    const who = tr.insertCell();
    who.append(cpEl("strong", "", p.cfa.player), cpEl("small", "", ` to ${p.cfa.gainedBy}`));
    tr.insertCell().textContent = `${p.cfa.fnv} · ${p.cfa.pct.toFixed(1)}%`;
    tr.insertCell().append(cpEl("span", "cp-tag is-out", "Over 4 for team"));
    rows.push(tr);
  }
  if (!rows.length) {
    const tr = document.createElement("tr");
    const td = tr.insertCell();
    td.colSpan = 6;
    td.className = "empty-state";
    td.textContent = calc.rows.length ? "No team has a net loss of CFAs yet." : "No free agents listed for this draft yet.";
    rows.push(tr);
  }
  document.querySelector("#cp-picks").replaceChildren(...rows);
}
function renderTeams(calc) {
  const teams = Object.values(calc.teams).filter((t) => t.lost.length || t.gained.length)
    .sort((a, b) => b.picks.filter((p) => !p.over4).length - a.picks.filter((p) => !p.over4).length || teamName(a.teamId).localeCompare(teamName(b.teamId)));
  const box = document.querySelector("#cp-teams");
  if (!teams.length) { box.replaceChildren(cpEl("p", "empty-state", "Once free agents are listed, each team's lost and gained CFAs show here, with what cancels what.")); return; }
  box.replaceChildren(...teams.map((t) => {
    const card = cpEl("article", "cp-team-card");
    const head = cpEl("header", "cp-team-head");
    head.append(cpTeam(t.teamId), cpEl("span", "cp-team-count", `Lost ${t.lost.length} · Gained ${t.gained.length}`));
    card.append(head);
    const cancelledLost = new Map(t.cancels.map((c) => [c.lost, c.gained]));
    const cancelledGained = new Map(t.cancels.map((c) => [c.gained, c.lost]));
    const col = (title, list, map, side) => {
      const c = cpEl("div", "cp-col");
      c.append(cpEl("h4", "", title));
      const ul = cpEl("ul", "cp-cfa-list");
      for (const r of list) {
        const li = cpEl("li", map.has(r) ? "is-cancelled" : side === "lost" ? "is-open" : "");
        li.append(cpEl("b", `cp-round r${r.round}`, cpRoundLabel(r.round)), cpEl("span", "", r.player), cpEl("small", "", `${side === "lost" ? `to ${r.gainedBy}` : `from ${r.lostBy}`} · ${r.fnv}`));
        if (map.has(r)) li.title = side === "lost" ? `Cancelled by signing ${map.get(r).player}` : `Cancels ${map.get(r).player}`;
        ul.append(li);
      }
      if (!list.length) ul.append(cpEl("li", "cp-none", "None"));
      c.append(ul);
      return c;
    };
    const cols = cpEl("div", "cp-cols");
    cols.append(col("Lost", t.lost, cancelledLost, "lost"), col("Gained", t.gained, cancelledGained, "gained"));
    card.append(cols);
    const picks = t.picks.filter((p) => !p.over4);
    const foot = cpEl("p", "cp-team-foot");
    if (picks.length) foot.textContent = `Projected: ${picks.map((p) => (p.kind === "net" ? "7th (net value)" : `${cpOrdinal(p.round)} for ${p.cfa.player}`)).join(", ")}${t.picks.some((p) => p.over4) ? " · 4-pick limit reached" : ""}`;
    else if (t.netValue !== null) foot.textContent = `Equal lost and gained: net value ${t.netValue > 0 ? "+" : ""}${t.netValue} points (needs more than +${compNetValueGap}), no pick.`;
    else foot.textContent = t.lost.length ? "Every loss is cancelled: no pick." : "Only signings: no pick.";
    card.append(foot);
    return card;
  }));
}
function renderCfas(calc) {
  const rows = calc.rows.slice().sort((a, b) => (b.qualifies - a.qualifies) || b.fnv - a.fnv);
  const body = document.querySelector("#cp-cfas");
  if (!rows.length) {
    const tr = document.createElement("tr");
    const td = tr.insertCell();
    td.colSpan = 10;
    td.className = "empty-state";
    td.textContent = cpCommish() ? "None yet. Add them under \u201cAdd free agents\u201d below, one at a time or by pasting your list." : "None listed yet.";
    body.replaceChildren(tr);
    return;
  }
  body.replaceChildren(...rows.map((r) => {
    const tr = document.createElement("tr");
    if (!r.qualifies) tr.className = "is-out";
    const name = tr.insertCell();
    const found = r.playerId ? findPlayerById(officeData, r.playerId) : findPlayerByName(officeData, r.player);
    if (found) { const a = cpEl("a", "", r.player); a.href = profileUrl(found.player.id); name.append(a); } else name.append(cpEl("strong", "", r.player));
    if (r.pos) name.append(cpEl("small", "", ` ${r.pos}`));
    tr.insertCell().append(cpTeam(r.lostBy, true));
    tr.insertCell().append(cpTeam(r.gainedBy, true));
    tr.insertCell().textContent = `${cpMoney(r.apy)} × ${r.years} yr${r.years === 1 ? "" : "s"}`;
    tr.insertCell().textContent = r.signed ? new Date(`${r.signed}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—";
    tr.insertCell().textContent = r.play.kicker ? `K: ${r.play.points} pts` : `${r.play.pct}%${r.play.entered ? " (snaps)" : ` (${r.play.games} gm)`}${r.play.points ? "" : " · <25%"}`;
    const v = tr.insertCell();
    v.textContent = String(r.fnv);
    v.title = `APY rank ${r.rank} + playing time ${r.play.points}${r.honors ? ` + honors ${r.honors}` : ""}`;
    tr.insertCell().textContent = `${r.pct.toFixed(1)}%`;
    const st = tr.insertCell();
    if (r.qualifies) st.append(cpEl("b", `cp-round r${r.round}`, cpOrdinal(r.round)), r.capped ? cpEl("small", "", " 10-yr vet") : "");
    else st.append(cpEl("small", "cp-why", r.why));
    const act = tr.insertCell();
    if (cpCommish()) {
      const e = cpEl("button", "workspace-button cp-mini", "Edit");
      e.type = "button";
      e.addEventListener("click", () => cpStartEdit(r.id));
      const x = cpEl("button", "workspace-button cp-mini", "Remove");
      x.type = "button";
      x.addEventListener("click", () => { cpSetList(cpList().filter((c) => c.id !== r.id)); if (cpSave(`Removed ${r.player}.`)) render(); });
      act.append(e, x);
    }
    return tr;
  }));
}
function render() {
  const sel = document.querySelector("#cp-year");
  const years = cpYears();
  if (cpYear === null || !years.includes(cpYear)) cpYear = cpDefaultYear();
  sel.replaceChildren(...years.map((y) => new Option(`${y} draft (${y - 1} signings)`, String(y))));
  sel.value = String(cpYear);
  const calc = compCalc(officeData, cpYear);
  renderTiles(calc);
  renderPicks(calc);
  renderTeams(calc);
  renderCfas(calc);
  document.querySelector("#cp-edit").hidden = !cpCommish();
  const wrap = document.querySelector("#cp-apply-wrap");
  wrap.hidden = !cpCommish() || !calc.rows.length;
  const y = officeData.compPicks?.[cpYear];
  const live = (y?.added || []).filter((id) => (officeData.picks || []).some((p) => p.id === id)).length;
  document.querySelector("#cp-apply").textContent = live ? "Update Draft Pick Manager" : "Add to Draft Pick Manager";
  document.querySelector("#cp-apply-note").textContent = live ? `${live} comp pick${live === 1 ? "" : "s"} in Draft Pick Manager${y.addedAt ? ` since ${new Date(y.addedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : ""}` : "";
}
document.querySelector("#cp-apply").addEventListener("click", async () => {
  if (!cpCommish()) return;
  const calc = compCalc(officeData, cpYear);
  const n = calc.picks.filter((p) => p.awarded).length + calc.supplemental.length;
  const again = (officeData.compPicks?.[cpYear]?.added || []).length > 0;
  const mine = new Set(officeData.compPicks?.[cpYear]?.added || []);
  const byHand = (officeData.picks || []).filter((p) => p.year === cpYear && p.compensatory && !mine.has(p.id)).length;
  const handNote = byHand ? ` Note: Draft Pick Manager already has ${byHand} other ${cpYear} comp pick${byHand === 1 ? "" : "s"} entered by hand; those stay, so remove any that these replace.` : "";
  const ok = await confirmAction((again
    ? `Update the ${cpYear} comp picks in Draft Pick Manager to match this projection (${n} picks)? Picks that still match stay as they are (a traded one keeps its new owner); picks no longer earned are removed.`
    : `Add these ${n} comp picks to Draft Pick Manager for the ${cpYear} draft? Each goes to the team that earned it, marked as compensatory (bottom of its round).`) + handNote, { confirmLabel: again ? "Update" : "Add picks" });
  if (!ok) return;
  const r = applyCompPicksToManager(officeData, cpYear);
  const parts = [`${r.total} comp picks in Draft Pick Manager for ${cpYear}`];
  if (again) parts.push(`${r.added} added, ${r.kept} unchanged, ${r.removed} removed`);
  if (r.stuck.length) parts.push(`${r.stuck.length} no longer earned but kept because ${r.stuck.length === 1 ? "it was" : "they were"} traded or already in the draft order (${r.stuck.map((p) => `${cpOrdinal(p.round)}, ${p.originalTeam}`).join("; ")}): remove by hand if needed`);
  if (cpSave(`${parts.join(". ")}.`)) render();
});

// ---- Commissioner form ----
const form = document.querySelector("#cp-form");
function cpFillTeams() {
  for (const name of ["lostBy", "gainedBy"]) {
    form[name].replaceChildren(new Option("Team", ""), ...nflTeams.slice().sort((a, b) => teamName(a.id).localeCompare(teamName(b.id))).map(({ id }) => new Option(`${teamName(id)} (${id})`, id)));
  }
  const list = playerPickList(officeData);
  document.querySelector("#cp-players").replaceChildren(...list.map((p) => new Option(p.label, p.label)));
}
// What the league knows about a player: position, team, contract, accrued seasons.
function cpLookup(text) {
  const list = playerPickList(officeData);
  const pick = list.find((p) => p.label === text) || list.find((p) => normalizePlayerName(p.name) === normalizePlayerName(text));
  if (!pick) return null;
  const found = findPlayerById(officeData, pick.id);
  if (!found) return null;
  const season = cpYear - 1;
  const p = found.player;
  const entry = p.seasons?.[season] || p.seasons?.[currentLeagueYear()] || {};
  const pos = entry.position || playerDisplayPosition(p) || "";
  const c = playerContract(p);
  const aav = contractAav(c);
  let accrued = p.experience ?? null;
  if (accrued == null && typeof matchNflExperience === "function") {
    const m = matchNflExperience(p.name, pos, found.teamId);
    // Accrued seasons when he signed: his experience now, less any season played since.
    if (Number.isInteger(m.experience)) accrued = Math.max(0, m.experience - Math.max(0, currentLeagueYear() - season));
  }
  return { id: p.id, name: p.name, teamId: found.teamId, pos, apy: aav > 0 ? aav : null, years: c.length || null, accrued };
}
form.player.addEventListener("change", () => {
  const info = cpLookup(form.player.value);
  if (!info) return;
  form.player.value = info.name;
  form.player.dataset.playerId = info.id;
  if (info.pos) form.pos.value = info.pos;
  if (nflTeams.some((t) => t.id === info.teamId)) form.gainedBy.value = info.teamId;
  if (info.apy) form.apy.value = cpMoney(info.apy).replace("$", "");
  if (info.years) form.years.value = String(info.years);
  if (Number.isInteger(info.accrued)) form.accrued.value = String(info.accrued);
});
function cpReadForm() {
  const apy = parseMoneyText(form.apy.value);
  if (!apy) return { error: "Enter the contract's APY, like 12.5M." };
  const years = Number(form.years.value);
  if (!isIntegerInRange(years, 1, 10)) return { error: "Years: 1 to 10." };
  if (!form.lostBy.value || !form.gainedBy.value) return { error: "Pick the team he left and the team he signed with." };
  const c = { id: form.id.value || newRecordId("cfa"), player: form.player.value.trim().slice(0, 80), lostBy: form.lostBy.value, gainedBy: form.gainedBy.value, apy, years };
  if (!c.player) return { error: "Enter the player's name." };
  if (form.player.dataset.playerId) c.playerId = form.player.dataset.playerId;
  if (form.pos.value.trim()) c.pos = form.pos.value.trim().toUpperCase().slice(0, 10);
  if (form.signed.value) c.signed = form.signed.value;
  if (form.accrued.value !== "") { const a = Number(form.accrued.value); if (!isIntegerInRange(a, 0, 30)) return { error: "Accrued seasons: 0 to 30." }; c.accrued = a; }
  if (form.snaps.value !== "") { const s = Number(form.snaps.value); if (!(s >= 0 && s <= 100)) return { error: "Snap %: 0 to 100." }; c.snaps = s; }
  if (Number(form.honors.value)) c.honors = Number(form.honors.value);
  if (form.exclude.value.trim()) c.exclude = form.exclude.value.trim().slice(0, 160);
  return { cfa: c };
}
function cpResetForm() {
  form.reset();
  form.id.value = "";
  delete form.player.dataset.playerId;
  cpEditing = null;
  document.querySelector("#cp-save").textContent = "Add player";
  document.querySelector("#cp-cancel").hidden = true;
}
function cpStartEdit(id) {
  const c = cpList().find((x) => x.id === id);
  if (!c) return;
  cpEditing = id;
  document.querySelector("#cp-edit").open = true;
  form.id.value = c.id;
  form.player.value = c.player;
  if (c.playerId) form.player.dataset.playerId = c.playerId; else delete form.player.dataset.playerId;
  form.pos.value = c.pos || "";
  form.lostBy.value = c.lostBy;
  form.gainedBy.value = c.gainedBy;
  form.apy.value = cpMoney(c.apy).replace("$", "");
  form.years.value = String(c.years);
  form.signed.value = c.signed || "";
  form.accrued.value = c.accrued ?? "";
  form.snaps.value = c.snaps ?? "";
  form.honors.value = String(c.honors || 0);
  form.exclude.value = c.exclude || "";
  document.querySelector("#cp-save").textContent = "Save changes";
  document.querySelector("#cp-cancel").hidden = false;
  form.scrollIntoView({ behavior: "smooth", block: "center" });
}
document.querySelector("#cp-cancel").addEventListener("click", cpResetForm);
form.addEventListener("submit", (event) => {
  event.preventDefault();
  const { cfa, error } = cpReadForm();
  if (error) { cpStatus.textContent = error; return; }
  const list = cpList();
  const dup = list.find((c) => c.id !== cfa.id && normalizePlayerName(c.player) === normalizePlayerName(cfa.player));
  if (dup) { cpStatus.textContent = `${cfa.player} is already listed. Edit that entry instead.`; return; }
  const next = list.some((c) => c.id === cfa.id) ? list.map((c) => (c.id === cfa.id ? cfa : c)) : [...list, cfa];
  cpSetList(next);
  if (cpSave(`${cpEditing ? "Saved" : "Added"} ${cfa.player}.`)) { cpResetForm(); render(); }
});
// Paste: either the league's comp spreadsheet with its header row (PLAYER, POS, AGE, EXP, TYPE, PREV, NEW, … PREV AAV,
// NEW AAV; columns found by name, any order, tabs or commas), or plain lines: Player, Lost by, Signed with, APY, Years, Date.
function cpSplit(line) { return (line.includes("\t") ? line.split("\t") : line.split(/,(?![^"]*")/)).map((x) => x.trim().replace(/^"|"$/g, "")); }
function cpHeaderMap(cells) {
  const norm = cells.map((c) => c.toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim());
  const find = (...names) => norm.findIndex((h) => names.includes(h));
  const map = { player: find("PLAYER", "NAME"), pos: find("POS", "POSITION"), exp: find("EXP", "ACCRUED", "ACCRUED SEASONS"), type: find("TYPE", "FA TYPE"),
    lost: find("PREV", "PREVIOUS", "PREV TEAM", "LOST BY", "OLD", "FROM"), gained: find("NEW", "NEW TEAM", "SIGNED WITH", "TO"),
    apy: find("NEW AAV", "NEW APY", "AAV", "APY"), years: find("YEARS", "YRS", "LENGTH"), signed: find("SIGNED", "DATE", "DATE SIGNED") };
  return map.player >= 0 && map.lost >= 0 && map.gained >= 0 ? map : null;
}
document.querySelector("#cp-paste-add").addEventListener("click", () => {
  const lines = document.querySelector("#cp-paste").value.split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) { cpStatus.textContent = "Paste at least one line."; return; }
  const header = cpHeaderMap(cpSplit(lines[0]));
  const body = header ? lines.slice(1) : lines;
  const list = [...cpList()];
  const problems = [];
  let added = 0, left = 0;
  for (const line of body) {
    const parts = cpSplit(line);
    const col = (k) => (header && header[k] >= 0 ? parts[header[k]] ?? "" : "");
    const player = header ? col("player") : parts[0];
    if (!player || /^player$/i.test(player)) continue;
    const lostText = header ? col("lost") : parts[1], gainedText = header ? col("gained") : parts[2];
    const apyText = header ? col("apy") : parts[3], yearsText = header ? col("years") : parts[4], dateText = header ? col("signed") : parts[5];
    const lostBy = teamIdFromTyped(lostText || ""), gainedBy = teamIdFromTyped(gainedText || "");
    if (!lostBy) { problems.push(`${player}: couldn't read the team he left ("${lostText || ""}")`); continue; }
    if (!gainedBy) { problems.push(`${player}: no new team ("${gainedText || ""}"), so not added`); continue; }
    if (list.some((c) => normalizePlayerName(c.player) === normalizePlayerName(player))) { problems.push(`${player}: already listed`); continue; }
    const info = cpLookup(player);
    const apy = apyText ? parseMoneyText(apyText) : info?.apy;
    if (!apy) { problems.push(`${player}: no APY given and no league contract found`); continue; }
    const years = yearsText ? Number(yearsText) : info?.years || 1;
    if (!isIntegerInRange(years, 1, 10)) { problems.push(`${player}: years must be 1 to 10`); continue; }
    const c = { id: newRecordId("cfa"), player: (info?.name || player).slice(0, 80), lostBy, gainedBy, apy, years };
    if (info?.id) c.playerId = info.id;
    const pos = (header ? col("pos") : "") || info?.pos;
    if (pos) c.pos = String(pos).toUpperCase().slice(0, 10);
    const exp = header ? col("exp") : "";
    if (exp !== "" && isIntegerInRange(Number(exp), 0, 30)) c.accrued = Number(exp);
    else if (Number.isInteger(info?.accrued)) c.accrued = info.accrued;
    // Only unrestricted free agents count; anything else on the sheet is kept but left out, with the reason.
    const type = header ? col("type").toUpperCase() : "";
    if (type && !/^U/.test(type)) { c.exclude = `${type}: only unrestricted free agents count`; left += 1; }
    if (dateText) {
      const d = new Date(dateText);
      if (Number.isNaN(d.getTime())) { problems.push(`${player}: couldn't read the date "${dateText}"`); continue; }
      c.signed = /^\d{4}-\d{2}-\d{2}$/.test(dateText) ? dateText : localDateString(d);
    }
    list.push(c);
    added += 1;
  }
  if (added) {
    cpSetList(list);
    if (!cpSave(`Added ${added} player${added === 1 ? "" : "s"}${left ? ` (${left} left out as not unrestricted free agents)` : ""}.${problems.length ? ` Skipped: ${problems.join("; ")}.` : ""}`)) return;
    document.querySelector("#cp-paste").value = "";
    render();
  } else cpStatus.textContent = `Nothing added. ${problems.join("; ")}.`;
});
document.querySelector("#cp-clear").addEventListener("click", async () => {
  if (!cpList().length) return;
  if (!(await confirmAction(`Remove all ${cpList().length} free agents listed for the ${cpYear} draft?`, { confirmLabel: "Remove all", danger: true }))) return;
  cpSetList([]);
  if (cpSave(`Removed every free agent for the ${cpYear} draft.`)) { cpResetForm(); render(); }
});
document.querySelector("#cp-year").addEventListener("change", (event) => { cpYear = Number(event.target.value); cpResetForm(); render(); });
window.addEventListener("storage", (event) => {
  if (event.key !== officeStorageKey) return;
  try { officeData = readStoredOffice() || emptyOfficeData(); render(); } catch { /* keep the last view */ }
});
cpFillTeams();
render();

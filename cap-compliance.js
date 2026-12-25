// Season Information › Salary Cap Compliance (Article 9). Teams over the cap for a league year, the tier, and the picks
// they forfeit; the commissioner can change the picks, apply the penalty, or undo it. Uses league-core.js and teams.js.
let officeData = emptyOfficeData();
let ccCanSave = siteMayEditPage();
try { officeData = readStoredOffice() || emptyOfficeData(); } catch { ccCanSave = false; }
const ccEl = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const ccYearLabel = (y) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
const ccCommish = () => ccCanSave && (typeof siteHosted !== "function" || !siteHosted() || siteIsCommissioner());
let ccYear = currentLeagueYear();
function ccYears() {
  const set = new Set(capReviewYears(officeData));
  for (const y of Object.keys(officeData.capPenalties || {}).map(Number)) set.add(y);
  return [...set].filter((y) => seasons.includes(y)).sort((a, b) => a - b);
}
function ccPickText(pick) {
  const slot = draftSlotForPick(officeData, pick);
  return `${pick.year} ${ordinalRound(pick.round)}${pick.compensatory ? "*" : ""}${slot ? ` (No. ${slot.pick})` : ""}${pick.originalTeam !== pick.currentOwner ? ` · from ${pick.originalTeam}` : ""}`;
}
function ccTeamCell(id) {
  const td = ccEl("td", "msf-team");
  const pal = typeof teamThemePalettes === "object" ? teamThemePalettes[id] : null;
  const tag = ccEl("a", "msf-team-tag", id);
  tag.href = `team.html?team=${encodeURIComponent(id)}`;
  tag.title = teamName(id);
  if (pal) { tag.style.background = pal[0]; tag.style.color = pal[1]; }
  td.append(tag);
  return td;
}
function ccSave(change, message) {
  const status = document.querySelector("#cc-status");
  const before = JSON.stringify(officeData);
  const result = change(officeData);
  if (result?.error) { status.textContent = result.error; return false; }
  try { writeStoredOffice(officeData); } catch (error) { officeData = JSON.parse(before); status.textContent = `Could not save: ${error.message}.`; return false; }
  status.textContent = typeof message === "function" ? message(result) : message;
  ccRender();
  return true;
}
function ccSetPlanned(teamId, pickIds) {
  officeData.capPenalties = officeData.capPenalties || {};
  officeData.capPenalties[ccYear] = officeData.capPenalties[ccYear] || {};
  officeData.capPenalties[ccYear][teamId] = { status: "planned", pickIds };
}
function ccRender() {
  const years = ccYears();
  if (!years.includes(ccYear)) ccYear = years.at(-1) ?? currentLeagueYear();
  const tabs = document.querySelector("#cc-years");
  tabs.replaceChildren(...years.map((y) => {
    const b = ccEl("button", `tab-button${y === ccYear ? " active" : ""}`, ccYearLabel(y));
    b.type = "button";
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", String(y === ccYear));
    b.addEventListener("click", () => { ccYear = y; ccRender(); });
    return b;
  }));
  tabs.hidden = years.length < 2;
  const done = capYearDone(ccYear);
  const commish = ccCommish();
  document.querySelector("#cc-label").textContent = `${ccYearLabel(ccYear)} LEAGUE YEAR · ${capDraftYear(ccYear)} DRAFT${done ? "" : " · LIVE"}`;
  const plans = nflTeams.map(({ id }) => ({ id, plan: capTeamPlan(officeData, id, ccYear) })).filter(({ plan }) => plan.penalty || plan.applied);
  document.querySelector("#cc-empty").hidden = plans.length > 0;
  const pending = plans.filter(({ plan }) => !plan.applied);
  const all = document.querySelector("#cc-apply-all");
  all.hidden = !commish || !pending.length;
  all.textContent = `Apply all penalties (${pending.length})`;
  document.querySelector("#cc-rows").replaceChildren(...plans.map(({ id, plan }) => {
    const tr = document.createElement("tr");
    tr.append(ccTeamCell(id));
    const pen = plan.penalty;
    const over = plan.applied ? plan.applied.overspend : plan.standing.overspend;
    tr.insertCell().textContent = `${formatCurrency(over)} (${pen.pct}%)`;
    tr.insertCell().textContent = `Tier ${pen.tier} · ${pen.name}`;
    const owedCell = tr.insertCell();
    owedCell.textContent = (pen.owed || []).map((o) => `${o.year} ${ordinalRound(o.round)}`).join(" + ");
    const cons = plan.applied ? plan.applied.consecutive : plan.consecutive;
    if (cons > 1) owedCell.append(ccEl("small", "msf-apply-note", `${cons} years in a row over`));
    if (plan.debt?.points) owedCell.append(ccEl("small", "msf-apply-note", `+ ${plan.debt.points} points still owed from before`));
    const td = tr.insertCell();
    td.className = "msf-apply-picks-cell";
    const cell = ccEl("div", "msf-apply-picks");
    td.append(cell);
    const list = plan.applied ? plan.applied.forfeited || [] : plan.pickIds.map((pid) => officeData.picks.find((p) => p.id === pid)).filter(Boolean);
    for (const pick of list) {
      const chip = ccEl("span", `msf-pick-chip${plan.applied ? " is-applied" : ""}`, ccPickText(pick));
      if (commish && !plan.applied) {
        const x = ccEl("button", "msf-pick-x", "×");
        x.type = "button";
        x.title = "Don't forfeit this pick";
        x.addEventListener("click", () => ccSave(() => ccSetPlanned(id, plan.pickIds.filter((p) => p !== pick.id)), `${teamName(id)}: ${ccPickText(pick)} taken off the penalty.`));
        chip.append(x);
      }
      cell.append(chip);
    }
    if (!list.length) cell.append(ccEl("span", "msf-none", plan.applied ? "No picks" : "No pick available"));
    const carry = plan.applied ? plan.applied.carryPoints : plan.carryPoints;
    if (carry) cell.append(ccEl("small", "msf-apply-note", `${carry} points carried to the next draft (Pick Value Obligation)${plan.applied?.carryPaid ? ", since paid" : ""}.`));
    for (const n of plan.notes || []) cell.append(ccEl("small", "msf-apply-note", n));
    if (pen.note) cell.append(ccEl("small", "msf-apply-note", pen.note));
    if (commish && !plan.applied) {
      const add = document.createElement("select");
      add.className = "msf-pick-add";
      add.setAttribute("aria-label", `Add a pick to ${teamName(id)}'s penalty`);
      const options = (officeData.picks || []).filter((p) => p.currentOwner === id && !plan.pickIds.includes(p.id) && spendingPickFree(officeData, p)).sort(spendingPickOrder(officeData));
      add.append(new Option(options.length ? "Add a pick…" : "No other picks", ""), ...options.map((p) => new Option(ccPickText(p), p.id)));
      add.disabled = !options.length;
      add.addEventListener("change", () => { if (add.value) ccSave(() => ccSetPlanned(id, [...plan.pickIds, add.value]), `${teamName(id)}: pick added to the penalty.`); });
      cell.append(add);
    }
    const st = tr.insertCell();
    st.className = "msf-apply-status";
    if (plan.applied) {
      st.append(ccEl("b", "msf-flag is-short", "APPLIED"), ` ${new Date(plan.applied.appliedAt).toLocaleDateString("en-US")}`);
      if (commish) {
        const undo = ccEl("button", "workspace-button", "Undo");
        undo.type = "button";
        undo.addEventListener("click", async () => {
          if (!(await confirmAction(`Undo the ${ccYearLabel(ccYear)} cap penalty for the ${teamName(id)}? Their ${(plan.applied.forfeited || []).length} forfeited pick(s) go back to it. If that draft's order is already set, rebuild it from Draft Pick Manager.`, { confirmLabel: "Undo penalty" }))) return;
          ccSave((d) => undoCapPenalty(d, id, ccYear), (res) => `Penalty undone for the ${teamName(id)}: ${res.count} pick(s) returned.`);
        });
        st.append(" ", undo);
      }
    } else {
      st.append(ccEl("b", "msf-flag is-short", done ? "NOT APPLIED" : "OVER THE CAP"), plan.manual ? " · picks changed by hand" : "", ccEl("small", "msf-apply-note", "Picks locked from trades"));
      if (commish) {
        if (plan.manual) {
          const reset = ccEl("button", "workspace-button", "Use the rules");
          reset.type = "button";
          reset.addEventListener("click", () => ccSave((d) => { delete d.capPenalties[ccYear][id]; }, `${teamName(id)}: back to the picks the rules choose.`));
          st.append(" ", reset);
        }
        const apply = ccEl("button", "button button-lime", "Apply");
        apply.type = "button";
        apply.title = done ? "" : "The league year isn't over: apply only if the team missed its 48-hour compliance window.";
        apply.addEventListener("click", async () => {
          if (!(await confirmAction(`Apply the ${ccYearLabel(ccYear)} cap penalty for the ${teamName(id)}?${done ? "" : " The league year isn't over, so only do this if they missed the 48-hour compliance window."} ${list.length ? `They forfeit: ${list.map(ccPickText).join(", ")}.` : "They have no picks to forfeit."}${plan.carryPoints ? ` ${plan.carryPoints} points carry to the next draft.` : ""} It's logged as a transaction; you can undo it here.`, { confirmLabel: "Apply penalty", danger: true }))) return;
          ccSave((d) => applyCapPenalty(d, id, ccYear, siteMe?.().name || "Commissioner"), (res) => `Penalty applied to the ${teamName(id)}: ${res.picks.length} pick(s) forfeited.`);
        });
        st.append(" ", apply);
      }
    }
    return tr;
  }));
}
document.querySelector("#cc-apply-all").addEventListener("click", async () => {
  const teams = nflTeams.map(({ id }) => id).filter((id) => { const p = capTeamPlan(officeData, id, ccYear); return p.penalty && !p.applied; });
  if (!teams.length) return;
  if (!(await confirmAction(`Apply the ${ccYearLabel(ccYear)} cap penalties for ${teams.length} team${teams.length === 1 ? "" : "s"} (${teams.join(", ")})?${capYearDone(ccYear) ? "" : " The league year isn't over: only do this for teams that missed their 48-hour window."} Each is logged as a transaction; you can undo any of them here.`, { confirmLabel: "Apply all", danger: true }))) return;
  ccSave((d) => {
    let n = 0;
    for (const id of teams) { const r = applyCapPenalty(d, id, ccYear, siteMe?.().name || "Commissioner"); if (r.ok) n += r.picks.length; }
    return { n };
  }, (res) => `Penalties applied for ${teams.length} team${teams.length === 1 ? "" : "s"}: ${res.n} pick(s) forfeited.`);
});
window.addEventListener("storage", (event) => {
  if (event.key !== officeStorageKey) return;
  try { officeData = readStoredOffice() || emptyOfficeData(); ccRender(); } catch { /* keep the last view */ }
});
ccRender();

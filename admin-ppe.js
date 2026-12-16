// Proven Performance Escalators (Admin): rules and amounts in league-core.js (ppeCandidates, decidePpe, undoPpe).
let officeData = emptyOfficeData();
let ppeCanSave = siteMayEditPage();
try { officeData = readStoredOffice() || officeData; } catch { ppeCanSave = false; }
const ppeStatus = document.querySelector("#ppe-status");
const ppeEl = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
// Only the Commissioner (not a Co-Commissioner or anyone else) can change this page.
const ppeCommish = () => ppeCanSave && typeof siteIsHeadCommissioner === "function" && siteIsHeadCommissioner();
let ppeYear = null;

function ppeSave(message) {
  if (!ppeCommish()) { ppeStatus.textContent = "Only the Commissioner can change this page."; return false; }
  try { writeStoredOffice(officeData); } catch (error) { ppeStatus.textContent = `Could not save: ${error.message}.`; return false; }
  if (message) ppeStatus.textContent = message;
  return true;
}
// The escalation year: next league year's 4th-year players (their 3rd season is the one being played), or this one's.
function ppeYears() {
  const now = seasonInPlay(officeData) || currentLeagueYear();
  return [now + 1, now].filter((y) => seasons.includes(y) || y === now + 1);
}
function ppeSetInput(playerId, patch) {
  const inputs = { ...(officeData.ppe?.inputs || {}) };
  const cur = { snaps: [null, null, null], ...(inputs[playerId] || {}) };
  const next = { ...cur, ...patch };
  if (next.snaps.every((n) => n === null)) delete next.snaps;
  if (!next.proBowl) delete next.proBowl;
  if (Object.keys(next).length) inputs[playerId] = next; else delete inputs[playerId];
  officeData.ppe = { ...(officeData.ppe || {}), inputs };
  if (!Object.keys(inputs).length) delete officeData.ppe.inputs;
}
function renderRules() {
  const y = ppeYear;
  const orig = rfaTenderAmount(officeData, y, "original"), second = rfaTenderAmount(officeData, y, "second");
  document.querySelector("#ppe-rules").replaceChildren(...[
    ["Who:", "players drafted in rounds 2–7 (not 1st-rounders or undrafted players), in the 4th league year of their rookie deal."],
    ["Level One:", `Round 2: 60%+ of his team's offensive or defensive plays in 2 of his first 3 regular seasons, or a 60%+ average over the 3. Rounds 3–7: the same at 35%. Raised to the original-round RFA tender (${formatCurrency(orig)} for ${y}).`],
    ["Level Two:", `55%+ in each of his first 3 seasons: the original-round tender + $250,000 (${formatCurrency(orig + ppeLevelTwoBump)}).`],
    ["Level Three:", `a Pro Bowl (original ballot) in any of his first 3 seasons: the 2nd-round RFA tender (${formatCurrency(second)}).`],
    ["The raise:", "that amount minus his 4th-year salary (base + roster bonus, not signing bonus), added to his base salary. Only the highest level counts, once, and none of it is guaranteed. Tender amounts are set on Admin › League Cap Directory."]
  ].map(([b, t]) => { const li = ppeEl("li"); li.append(ppeEl("b", "", `${b} `), t); return li; }));
}
function render() {
  const years = ppeYears();
  if (ppeYear === null || !years.includes(ppeYear)) ppeYear = years[0];
  const sel = document.querySelector("#ppe-year");
  sel.replaceChildren(...years.map((y) => new Option(`${y} (${y - 3} draft class)`, String(y))));
  sel.value = String(ppeYear);
  const draftYear = ppeYear - 3;
  document.querySelector("#ppe-class").textContent = `${draftYear} DRAFT CLASS · ROUNDS 2–7`;
  [0, 1, 2].forEach((i) => { document.querySelector(`#ppe-s${i + 1}`).textContent = `${draftYear + i} SNAP %`; });
  renderRules();
  const all = ppeCandidates(officeData, ppeYear);
  const qualified = all.filter((c) => c.level && c.amount > 0);
  const pending = qualified.filter((c) => !c.decision);
  const applied = all.filter((c) => c.decision?.status === "applied");
  const tiles = [[String(all.length), "eligible players"], [String(qualified.length), "qualify for a raise"], [String(pending.length), "waiting for approval"],
    [formatCurrency(applied.reduce((t, c) => t + c.decision.amount, 0)), `approved (${applied.length})`]];
  document.querySelector("#ppe-tiles").replaceChildren(...tiles.map(([big, small]) => { const d = ppeEl("div", "cp-tile"); d.append(ppeEl("strong", "", big), ppeEl("small", "", small)); return d; }));
  const approveAll = document.querySelector("#ppe-approve-all");
  approveAll.hidden = !ppeCommish();
  approveAll.disabled = !pending.length;
  approveAll.textContent = pending.length ? `Approve all ${pending.length} qualified` : "Approve all qualified";
  const only = document.querySelector("#ppe-only").checked;
  const q = document.querySelector("#ppe-search").value.trim().toLowerCase();
  const shown = all.filter((c) => (!only || c.level || c.decision) && (!q || c.player.name.toLowerCase().includes(q) || c.teamId.toLowerCase() === q || teamName(c.teamId).toLowerCase().includes(q)));
  const body = document.querySelector("#ppe-rows");
  if (!shown.length) {
    const tr = document.createElement("tr");
    const td = tr.insertCell();
    td.colSpan = 11;
    td.className = "empty-state";
    td.textContent = all.length ? (only ? "Nobody qualifies yet. Uncheck \u201cOnly players who qualify\u201d to enter snap % for everyone." : "No match.") : `No players from the ${draftYear} draft (rounds 2–7) are on a ${ppeYear} salary sheet.`;
    body.replaceChildren(tr);
    return;
  }
  body.replaceChildren(...shown.map((c) => {
    const tr = document.createElement("tr");
    if (c.decision) tr.className = `is-${c.decision.status}`;
    const name = tr.insertCell();
    const a = ppeEl("a", "", c.player.name);
    a.href = profileUrl(c.player.id);
    name.append(a, ppeEl("small", "", ` ${c.position}`));
    tr.insertCell().textContent = c.teamId;
    tr.insertCell().textContent = String(c.draft.round);
    for (const i of [0, 1, 2]) {
      const td = tr.insertCell();
      const input = ppeEl("input", "ppe-snap");
      input.type = "number";
      input.min = "0";
      input.max = "100";
      input.step = "0.1";
      input.value = c.snaps[i] ?? "";
      input.placeholder = c.est[i] ? `${c.est[i].pct}` : "—";
      input.title = c.est[i] ? `Estimate: in ${c.est[i].games} of his team's ${c.est[i].of} games in the box scores` : "No box scores that season";
      input.disabled = !ppeCommish() || Boolean(c.decision);
      input.setAttribute("aria-label", `${c.player.name} ${draftYear + i} snap %`);
      input.addEventListener("change", () => {
        const v = input.value === "" ? null : Number(input.value);
        if (v !== null && !(v >= 0 && v <= 100)) { ppeStatus.textContent = "Snap %: 0 to 100."; return; }
        const snaps = [...(officeData.ppe?.inputs?.[c.player.id]?.snaps || [null, null, null])];
        snaps[i] = v;
        ppeSetInput(c.player.id, { snaps });
        if (ppeSave(`${c.player.name}: ${draftYear + i} snap % ${v === null ? "cleared" : `set to ${v}%`}.`)) render();
      });
      td.append(input);
    }
    const pb = tr.insertCell();
    const box = ppeEl("input");
    box.type = "checkbox";
    box.checked = Boolean(c.input.proBowl);
    box.disabled = !ppeCommish() || Boolean(c.decision);
    box.setAttribute("aria-label", `${c.player.name} made a Pro Bowl`);
    box.addEventListener("change", () => { ppeSetInput(c.player.id, { proBowl: box.checked }); if (ppeSave(`${c.player.name}: Pro Bowl ${box.checked ? "checked" : "unchecked"}.`)) render(); });
    pb.append(box);
    const lv = tr.insertCell();
    lv.append(c.level ? ppeEl("b", `ppe-level l${c.level}`, ppeLevels[c.level]) : ppeEl("small", "cp-why", c.missing ? "Needs snap %" : "Doesn't qualify"));
    if (c.level && c.missing) lv.append(ppeEl("small", "", " (with estimates)"));
    tr.insertCell().textContent = formatCurrency(c.rookie);
    const raise = tr.insertCell();
    raise.textContent = c.level ? (c.amount > 0 ? `+${formatCurrency(c.amount)}` : "Already above") : "—";
    if (c.level) raise.title = `${ppeLevels[c.level]} amount ${formatCurrency(c.tender)} − 4th-year salary ${formatCurrency(c.rookie)}`;
    const act = tr.insertCell();
    if (c.decision) {
      act.append(ppeEl("span", "cp-tag", c.decision.status === "applied" ? `Approved ${c.decision.date}` : "Denied"));
      if (ppeCommish()) {
        const u = ppeEl("button", "workspace-button cp-mini", "Undo");
        u.type = "button";
        u.addEventListener("click", () => {
          const r = undoPpe(officeData, c.decision.id);
          if (r.error) { ppeStatus.textContent = r.error; return; }
          if (ppeSave(c.decision.status === "applied" ? `Took back ${c.player.name}'s escalator: his ${ppeYear} base salary is ${formatCurrency(c.decision.base)} again.` : `${c.player.name}'s denial undone.`)) render();
        });
        act.append(u);
      }
    } else if (ppeCommish() && c.level && c.amount > 0) {
      const ok = ppeEl("button", "button button-lime cp-mini", "Approve");
      ok.type = "button";
      ok.addEventListener("click", () => ppeDecide(c, true));
      const no = ppeEl("button", "workspace-button cp-mini", "Deny");
      no.type = "button";
      no.addEventListener("click", () => ppeDecide(c, false));
      act.append(ok, no);
    }
    return tr;
  }));
}
async function ppeDecide(c, approve) {
  if (approve && c.missing && !(await confirmAction(`${c.player.name}'s level uses box-score estimates for ${c.missing} season${c.missing === 1 ? "" : "s"} without a snap % entered. Approve anyway?`, { confirmLabel: "Approve" }))) return;
  const r = decidePpe(officeData, c.player.id, ppeYear, approve);
  if (r.error) { ppeStatus.textContent = r.error; return; }
  if (ppeSave(approve ? `Approved: ${c.player.name} (${c.teamId}) ${ppeLevels[c.level]}, ${ppeYear} base salary +${formatCurrency(c.amount)}. Logged in Transactions.` : `Denied ${c.player.name}'s escalator.`)) render();
}
document.querySelector("#ppe-approve-all").addEventListener("click", async () => {
  const pending = ppeCandidates(officeData, ppeYear).filter((c) => c.level && c.amount > 0 && !c.decision);
  if (!pending.length) return;
  const est = pending.filter((c) => c.missing).length;
  const total = pending.reduce((t, c) => t + c.amount, 0);
  if (!(await confirmAction(`Approve ${pending.length} Proven Performance Escalators for ${ppeYear} (${formatCurrency(total)} in raises)?${est ? ` ${est} of them use box-score estimates for a missing snap %.` : ""} Each player's ${ppeYear} base salary goes up and it's logged in Transactions.`, { confirmLabel: "Approve all" }))) return;
  let n = 0;
  for (const c of pending) if (!decidePpe(officeData, c.player.id, ppeYear, true).error) n += 1;
  if (ppeSave(`Approved ${n} escalators (${formatCurrency(total)}).`)) render();
});
document.querySelector("#ppe-year").addEventListener("change", (e) => { ppeYear = Number(e.target.value); render(); });
document.querySelector("#ppe-only").addEventListener("change", render);
document.querySelector("#ppe-search").addEventListener("input", render);
window.addEventListener("storage", (event) => {
  if (event.key !== officeStorageKey) return;
  try { officeData = readStoredOffice() || emptyOfficeData(); render(); } catch { /* keep the last view */ }
});
render();

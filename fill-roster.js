// Admin → Stream Updates → Fill Roster: teams that missed a 48-hour roster deadline (league-core.js fillRosterItems):
// still short of the position minimums (the commissioner signs the player Madden adds to fill it to that team), or
// still under the 53-man roster, or still over the active roster limit (players get cut). Marking one done keeps a copy
// (officeData.fillRosterDone).
const suList = document.querySelector("#su-list");
const suStatus = document.querySelector("#su-status");
const suNotice = document.querySelector("#su-storage-notice");
const suEmpty = document.querySelector("#su-empty");
const suState = document.querySelector("#su-filter-state");
const suTeam = document.querySelector("#su-filter-team");

let officeData = emptyOfficeData();
let canSave = siteMayEditPage();
try {
  officeData = readStoredOffice() || emptyOfficeData();
} catch (error) {
  canSave = false;
  suNotice.textContent = error instanceof SyntaxError
    ? "Saved front-office data could not be read. It has not been overwritten; restore a valid backup from a team sheet."
    : `${error.message || "Browser storage is unavailable."} No saved data was changed.`;
}

function save(message) {
  try {
    writeStoredOffice(officeData);
    suStatus.textContent = message;
    if (typeof refreshNavNotifications === "function") refreshNavNotifications();
  } catch (error) {
    suStatus.textContent = `Could not save: ${error.message}.`;
  }
}
const when = (iso) => rosterDeadlineText(iso);
const late = (iso) => {
  const h = Math.max(0, (Date.now() - Date.parse(iso)) / 36e5);
  return h >= 24 ? `${Math.floor(h / 24)}d ${Math.floor(h % 24)}h late` : `${Math.max(1, Math.floor(h))}h late`;
};
const headline = (it) => (it.kind === "floor" ? "Short of the roster minimums after 48 hours"
  : it.kind === "over" ? `Still over the ${it.limit || 53}-man limit after 48 hours` : "Still under the 53-man roster after 48 hours");
const instruction = (it) => (it.kind === "floor"
  ? "Sign the player Madden adds to fill the minimum to this team (Free Agency, or the team's Free Agents tab)."
  : it.kind === "over"
  ? "The team didn't get down to the limit. Cut the extra players (in Madden, then release them on the team's salary sheet so the cap and roster match)."
  : "The team didn't get back to 53. Fill the open spots (sign the players Madden adds, or follow league rules).");
const itemText = (it) => `${teamName(it.teamId)} (${it.teamId}): ${headline(it)}\n${it.details.map((d) => `• ${d}`).join("\n")}\n${it.kind === "over" ? "Over" : "Short"} since ${when(it.since)}, deadline ${when(it.deadline)}.`;

function items() {
  const live = fillRosterItems(officeData);
  const liveIds = new Set(live.map((x) => x.id));
  // Done ones no longer overdue (the team is fixed now) still show under Done.
  const past = (officeData.fillRosterDone || []).filter((r) => !liveIds.has(r.id)).map((r) => ({ ...r, done: r, resolved: true }));
  return [...live, ...past];
}

function render() {
  const keep = suTeam.value;
  suTeam.replaceChildren(new Option("All teams", ""), ...nflTeams.map(({ id, name }) => new Option(`${name} (${id})`, id)));
  suTeam.value = keep;
  const state = suState.value;
  const all = items();
  const shown = all.filter((it) => (state === "all" || (state === "done") === Boolean(it.done)) && (!suTeam.value || it.teamId === suTeam.value))
    .sort((a, b) => String(a.done?.doneAt || a.deadline).localeCompare(String(b.done?.doneAt || b.deadline)) * (state === "done" ? -1 : 1));
  suList.replaceChildren(...shown.map((it) => {
    const card = document.createElement("article");
    card.className = `su-card fr-card${it.done ? " is-done" : ""}`;
    const head = document.createElement("header");
    const team = document.createElement("a");
    team.className = "su-team";
    team.href = `team.html?team=${encodeURIComponent(it.teamId)}#roster-floor`;
    const code = document.createElement("b");
    code.textContent = it.teamId;
    team.append(code, teamName(it.teamId));
    const meta = document.createElement("span");
    meta.className = "su-meta";
    const gm = teamManagers(officeData, it.teamId).map((m) => m.name).join(" & ");
    meta.textContent = [`Deadline ${when(it.deadline)}`, it.done ? "" : late(it.deadline), gm ? `GM ${gm}` : "",
      it.done ? `done ${when(it.done.doneAt)}${it.done.by ? ` by ${it.done.by}` : ""}` : "", it.resolved ? "roster fixed since" : ""].filter(Boolean).join(" · ");
    head.append(team, meta);
    const body = document.createElement("div");
    body.className = "su-groups";
    const block = document.createElement("div");
    block.className = "su-group";
    const h = document.createElement("h4");
    h.textContent = headline(it);
    const list = document.createElement("ul");
    for (const d of it.details) { const li = document.createElement("li"); li.textContent = d; list.append(li); }
    const note = document.createElement("p");
    note.className = "fr-note";
    note.textContent = `${it.kind === "over" ? "Over" : "Short"} since ${when(it.since)}. ${instruction(it)}`;
    block.append(h, list, note);
    body.append(block);
    const actions = document.createElement("div");
    actions.className = "su-actions";
    const open = document.createElement("a");
    open.className = "workspace-button";
    open.href = `team.html?team=${encodeURIComponent(it.teamId)}#roster-floor`;
    open.textContent = "Open team ↗";
    const fa = document.createElement("a");
    fa.className = "workspace-button";
    fa.href = "free-agency.html";
    fa.textContent = "Free Agency ↗";
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "workspace-button";
    copy.textContent = "Copy";
    copy.addEventListener("click", () => copyText(itemText(it), "Copied."));
    const done = document.createElement("button");
    done.type = "button";
    done.className = it.done ? "workspace-button" : "button button-lime";
    done.textContent = it.done ? "Move back to waiting" : "Mark done ✓";
    done.disabled = !canSave || (it.done && it.resolved);
    if (it.done && it.resolved) done.title = "The team's roster is fixed now, so there's nothing to wait on.";
    done.addEventListener("click", () => {
      if (it.done) { unmarkFillRosterDone(officeData, it.id); save(`${teamName(it.teamId)} moved back to waiting.`); }
      else { markFillRosterDone(officeData, it, siteMe().name || ""); save(`${teamName(it.teamId)} marked done.`); }
      render();
    });
    actions.append(open, ...(it.kind === "over" ? [] : [fa]), copy, done); // over the limit: nothing to sign, players get cut
    card.append(head, body, actions);
    return card;
  }));
  const waiting = all.filter((it) => !it.done);
  document.querySelector("#su-count").textContent = String(waiting.length);
  const copyAll = document.querySelector("#su-copy-all");
  copyAll.disabled = !waiting.length;
  copyAll.onclick = () => copyText(waiting.map(itemText).join("\n\n"), `Copied ${waiting.length} team${waiting.length === 1 ? "" : "s"}.`);
  suEmpty.hidden = shown.length > 0;
  suEmpty.textContent = state === "open"
    ? "All caught up. When a team misses its 48-hour roster deadline (short of the position minimums, under 53, or over the roster limit), it shows up here."
    : "Nothing matches these filters.";
}

async function copyText(text, doneText) {
  try {
    await navigator.clipboard.writeText(text);
    suStatus.textContent = doneText;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.className = "su-copy-fallback";
    area.setAttribute("aria-label", "Text to copy");
    suStatus.replaceChildren("Copying isn't allowed here. Select the text below and copy it yourself.", area);
    area.select();
  }
}

suState.addEventListener("change", render);
suTeam.addEventListener("change", render);
window.addEventListener("storage", (event) => {
  if (event.key !== officeStorageKey && event.key !== null) return;
  try { officeData = readStoredOffice() || officeData; render(); } catch { suStatus.textContent = "An update from another tab could not be read."; }
});
// Deadlines pass while the page is open: check again every minute.
setInterval(render, 60000);
render();

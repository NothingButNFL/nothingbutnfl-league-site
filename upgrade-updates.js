// Admin → Stream Updates → Player Upgrades: upgrades teams have locked in (officeData.upgradeLocks, league-core.js), and
// each week's automatic updates (±3 or more), which don't wait for a lock.
const suList = document.querySelector("#su-list");
const suStatus = document.querySelector("#su-status");
const suNotice = document.querySelector("#su-storage-notice");
const suEmpty = document.querySelector("#su-empty");
const suState = document.querySelector("#su-filter-state");
const suTeam = document.querySelector("#su-filter-team");
const suWeek = document.querySelector("#su-filter-week");
const suSort = document.querySelector("#su-sort");

let officeData = emptyOfficeData();
let canSave = siteMayEditPage(); // nfl.nbn.today: who may change this page (teams.js)
try {
  officeData = readStoredOffice() || emptyOfficeData();
} catch (error) {
  canSave = false;
  suNotice.textContent = error instanceof SyntaxError
    ? "Saved front-office data could not be read. It has not been overwritten; restore a valid backup from a team sheet."
    : `${error.message || "Browser storage is unavailable."} No saved data was changed.`;
}
if (!Array.isArray(officeData.upgradeLocks)) officeData.upgradeLocks = [];

function save(message) {
  try {
    writeStoredOffice(officeData);
    suStatus.textContent = message;
    if (typeof refreshNavNotifications === "function") refreshNavNotifications();
  } catch (error) {
    suStatus.textContent = `Could not save: ${error.message}.`;
  }
}

function when(iso) {
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return sameDay ? `Today, ${time}` : `${d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}, ${time}`;
}

const gmOf = (teamId) => teamManagers(officeData, teamId).map((m) => m.name).join(" & ");
const ovrText = (p) => (p.from === null && p.to === null ? "no Madden overall" : `${p.from ?? "—"} → ${p.to ?? "—"}`);

// Locked-in picks plus each team-week's automatic updates (a change of 3 or more, league-core.js autoUpgradeEntries),
// which are queued as soon as the ratings are in, without waiting for a lock.
function allEntries() {
  let autos = [];
  try { autos = autoUpgradeEntries(officeData); } catch { autos = []; }
  return [...officeData.upgradeLocks, ...autos];
}
const changeText = (p) => (p.from !== null && p.to !== null ? ` (${p.to - p.from >= 0 ? "+" : ""}${p.to - p.from})` : "");

function lockAsText(u) {
  const gm = gmOf(u.teamId);
  const lines = u.players.length ? u.players.map((p) => `${p.position ? `${p.position} ` : ""}${p.name}: ${ovrText(p)}${u.auto ? changeText(p) : ""}`) : ["No upgrades this week"];
  return [`${teamName(u.teamId)} ${u.auto ? "automatic rating updates" : "player upgrades"}, ${u.season} ${ratingWeekLabel(u.week)}${gm ? ` (${gm})` : ""} · ${when(u.createdAt)}`, ...lines].join("\n");
}

function renderLocks() {
  const keep = suTeam.value;
  suTeam.replaceChildren(new Option("All teams", ""), ...nflTeams.map(({ id, name }) => new Option(`${name} (${id})`, id)));
  suTeam.value = keep;
  const state = suState.value;
  const entries = allEntries();
  // Week filter: every season-week with upgrades, latest first.
  const weekKey = (u) => `${u.season}-${String(u.week).padStart(2, "0")}`;
  const keepWeek = suWeek.value;
  const weeks = [...new Set(entries.map(weekKey))].sort().reverse();
  suWeek.replaceChildren(new Option("All weeks", ""), ...weeks.map((k) => { const [s, w] = k.split("-"); return new Option(`${s} ${ratingWeekLabel(Number(w))}`, k); }));
  suWeek.value = weeks.includes(keepWeek) ? keepWeek : "";
  const byWeek = (a, b) => a.season - b.season || a.week - b.week;
  const sorts = {
    "week-desc": (a, b) => byWeek(b, a) || teamName(a.teamId).localeCompare(teamName(b.teamId)),
    "week-asc": (a, b) => byWeek(a, b) || teamName(a.teamId).localeCompare(teamName(b.teamId)),
    recent: (a, b) => String(b.createdAt).localeCompare(String(a.createdAt)),
    team: (a, b) => teamName(a.teamId).localeCompare(teamName(b.teamId)) || byWeek(b, a)
  };
  const shown = entries
    .filter((u) => (state === "all" || (state === "done") === u.done) && (!suTeam.value || u.teamId === suTeam.value) && (!suWeek.value || weekKey(u) === suWeek.value))
    .sort(sorts[suSort.value] || sorts["week-desc"]);
  suList.replaceChildren(...shown.map((u) => {
    const card = document.createElement("article");
    card.className = `su-card${u.done ? " is-done" : ""}`;
    card.dataset.lockId = u.id;
    const head = document.createElement("header");
    const team = document.createElement("a");
    team.className = "su-team";
    team.href = `team.html?team=${encodeURIComponent(u.teamId)}#ratings`;
    const code = document.createElement("b");
    code.textContent = u.teamId;
    team.append(code, teamName(u.teamId));
    const meta = document.createElement("span");
    meta.className = "su-meta";
    const gm = gmOf(u.teamId);
    meta.textContent = [`${u.season} ${ratingWeekLabel(u.week)}`, u.auto ? "automatic (±3 or more)" : `locked ${when(u.createdAt)}`, gm ? `GM ${gm}` : "",
      `${u.players.length} ${u.auto ? (u.players.length === 1 ? "change" : "changes") : u.players.length === 1 ? "upgrade" : "upgrades"}`, u.done && u.doneAt ? `done ${when(u.doneAt)}` : ""].filter(Boolean).join(" · ");
    if (u.auto) card.classList.add("is-auto");
    head.append(team, meta);
    const body = document.createElement("div");
    body.className = "su-groups";
    const block = document.createElement("div");
    block.className = "su-group";
    const h = document.createElement("h4");
    h.textContent = u.auto ? "Automatic updates (no lock needed)" : "Players to upgrade";
    const list = document.createElement("ul");
    list.className = "su-up-list";
    if (!u.players.length) {
      const li = document.createElement("li");
      li.textContent = "The team locked in no upgrades this week.";
      list.append(li);
    }
    for (const p of u.players) {
      const li = document.createElement("li");
      const label = document.createElement("span");
      label.className = "su-slot";
      label.textContent = p.position || "—";
      const name = document.createElement("a");
      name.className = "su-up-name";
      name.href = `player.html?id=${encodeURIComponent(p.id)}`;
      name.textContent = u.auto && p.change ? `${p.name} (${p.change > 0 ? "+" : ""}${p.change})` : p.name;
      const from = document.createElement("span");
      from.className = "su-up-from";
      from.textContent = p.from ?? "—";
      const arrow = document.createElement("span");
      arrow.className = "su-arrow";
      arrow.textContent = "→";
      const to = document.createElement("strong");
      to.className = "su-to";
      to.textContent = p.to ?? "—";
      li.append(label, name, from, arrow, to);
      list.append(li);
    }
    block.append(h, list);
    body.append(block);
    const actions = document.createElement("div");
    actions.className = "su-actions";
    const open = document.createElement("a");
    open.className = "workspace-button";
    open.href = team.href;
    open.textContent = "Open player ratings ↗";
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "workspace-button";
    copy.dataset.action = "copy";
    copy.textContent = "Copy";
    const unlock = document.createElement("button");
    unlock.type = "button";
    unlock.className = "workspace-button";
    unlock.dataset.action = "unlock";
    unlock.textContent = "Unlock week";
    unlock.title = "Removes this lock so the team can change its picks and lock in again.";
    unlock.disabled = !canSave;
    const done = document.createElement("button");
    done.type = "button";
    done.className = u.done ? "workspace-button" : "button button-lime";
    done.dataset.action = u.done ? "reopen" : "done";
    done.textContent = u.done ? "Move back to waiting" : "Mark done ✓";
    done.disabled = !canSave;
    actions.append(open, copy, ...(u.auto ? [] : [unlock]), done);
    card.append(head, body, actions);
    return card;
  }));
  const waiting = allEntries().filter((u) => !u.done).length;
  document.querySelector("#su-count").textContent = String(waiting);
  document.querySelector("#su-done-all").disabled = !canSave || !waiting;
  document.querySelector("#su-copy-all").disabled = !waiting;
  suEmpty.hidden = shown.length > 0;
  suEmpty.textContent = state === "open"
    ? "All caught up. When a team locks in its upgrades on its Player Ratings tab, they show up here."
    : "No upgrades match these filters.";
}

async function copyText(text, done) {
  try {
    await navigator.clipboard.writeText(text);
    suStatus.textContent = done;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.className = "su-copy-fallback";
    area.setAttribute("aria-label", "Upgrades to copy");
    suStatus.replaceChildren("Copying isn't allowed here. Select the text below and copy it yourself.", area);
    area.select();
  }
}

suState.addEventListener("change", renderLocks);
suTeam.addEventListener("change", renderLocks);
suWeek.addEventListener("change", renderLocks);
suSort.addEventListener("change", renderLocks);

suList.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-action]");
  const card = button?.closest("[data-lock-id]");
  const u = card && allEntries().find(({ id }) => id === card.dataset.lockId);
  if (!u) return;
  const label = `${teamName(u.teamId)} ${ratingWeekLabel(u.week)}`;
  if (button.dataset.action === "copy") { copyText(lockAsText(u), `${label} upgrades copied.`); return; }
  if (!canSave) return;
  if (button.dataset.action === "unlock") {
    if (!await confirmAction(`Unlock ${label} upgrades? The team can change its picks and lock in again; this entry is removed.`, { confirmLabel: "Unlock" })) return;
    officeData.upgradeLocks = officeData.upgradeLocks.filter((x) => x !== u);
    save(`${label} unlocked.`);
  } else if (u.auto) { setAutoUpgradeDone(officeData, u, button.dataset.action === "done"); save(`${label} automatic updates ${button.dataset.action === "done" ? "marked done" : "moved back to waiting"}.`); }
  else if (button.dataset.action === "done") { u.done = true; u.doneAt = new Date().toISOString(); save(`${label} upgrades marked done.`); }
  else { u.done = false; delete u.doneAt; save(`${label} upgrades moved back to waiting.`); }
  renderLocks();
});

document.querySelector("#su-done-all").addEventListener("click", async () => {
  const waiting = allEntries().filter((u) => !u.done);
  if (!waiting.length || !canSave) return;
  if (!await confirmAction(`Mark all ${waiting.length} waiting ${waiting.length === 1 ? "lock-in" : "lock-ins"} done?`, { confirmLabel: "Mark all done" })) return;
  const now = new Date().toISOString();
  waiting.forEach((u) => { if (u.auto) setAutoUpgradeDone(officeData, u, true); else { u.done = true; u.doneAt = now; } });
  save(`${waiting.length} ${waiting.length === 1 ? "lock-in" : "lock-ins"} marked done.`);
  renderLocks();
});

document.querySelector("#su-copy-all").addEventListener("click", () => {
  const waiting = allEntries().filter((u) => !u.done).sort((a, b) => teamName(a.teamId).localeCompare(teamName(b.teamId)) || a.week - b.week);
  if (!waiting.length) return;
  copyText(waiting.map(lockAsText).join("\n\n"), `${waiting.length} waiting ${waiting.length === 1 ? "lock-in" : "lock-ins"} copied.`);
});

window.addEventListener("storage", (event) => {
  if (event.key !== officeStorageKey) return;
  try {
    officeData = event.newValue ? loadStoredOfficeData(JSON.parse(event.newValue)) : emptyOfficeData();
    if (!Array.isArray(officeData.upgradeLocks)) officeData.upgradeLocks = [];
    renderLocks();
  } catch {
    suStatus.textContent = "An update from another tab could not be read.";
  }
});

renderLocks();

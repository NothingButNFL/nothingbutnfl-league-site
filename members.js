// League Members. Entries live in officeData.members (league-core.js).
const memRows = document.querySelector("#mem-rows");
const memStatus = document.querySelector("#mem-status");
const memNotice = document.querySelector("#mem-storage-notice");
const memEmpty = document.querySelector("#mem-empty");
const memSearch = document.querySelector("#mem-search");
const memFilterRole = document.querySelector("#mem-filter-role");
const memForm = document.querySelector("#mem-add-form");

let officeData = emptyOfficeData();
let canSave = siteMayEditPage(); // nfl.nbn.today: who may change this page (teams.js)
try {
  officeData = readStoredOffice() || emptyOfficeData();
} catch (error) {
  canSave = false;
  memNotice.textContent = error instanceof SyntaxError
    ? "Saved front-office data could not be read. It has not been overwritten; restore a valid backup from a team sheet."
    : `${error.message || "Browser storage is unavailable."} No saved data was changed.`;
}
if (!Array.isArray(officeData.members)) officeData.members = [];

function save(message) {
  try {
    writeStoredOffice(officeData);
    memStatus.textContent = message;
  } catch (error) {
    memStatus.textContent = `Could not save: ${error.message}.`;
  }
}

// ---- nbn.today sign-ins (nfl.nbn.today only) ----
// Members sign in here with their nbn.today account, matched by name (capitals and outer spaces don't matter).
// Commissioners can make an account for someone who doesn't have one yet, and give an account made here a new token.
// Off the hosted site (a local copy, GitHub Pages) none of this shows.
const signinsHere = siteHosted() && siteIsCommissioner() && typeof window.nbnfl?.createAccount === "function";
let nbnNames = null; // lowercased name → the exact nbn.today name, once loaded
const nbnName = (name) => nbnNames?.get(String(name || "").trim().toLowerCase()) || null;
const signinCheck = document.querySelector("#mem-signin-check");
const signinNote = document.querySelector("#mem-signin-note");
const signinMakeField = document.querySelector("#mem-signin-make-field");
const tokenPanel = document.querySelector("#mem-token");

function updateSigninCheck() {
  const name = memForm.elements.name.value.trim();
  signinCheck.hidden = !signinsHere || !nbnNames || !name;
  if (signinCheck.hidden) return;
  const existing = nbnName(name);
  signinNote.textContent = existing ? `✓ ${existing} has an nbn.today account.` : `${name} isn't on nbn.today yet.`;
  signinCheck.classList.toggle("is-match", Boolean(existing));
  signinMakeField.hidden = Boolean(existing);
}

function showToken(name, token) {
  document.querySelector("#mem-token-name").textContent = name;
  document.querySelector("#mem-token-value").textContent = token;
  tokenPanel.hidden = false;
  tokenPanel.scrollIntoView({ behavior: "smooth", block: "center" });
}

const teamOptions = () => [new Option("No team", ""), ...nflTeams.map(({ id, name }) => new Option(`${name} (${id})`, id))];
const formatJoined = (date) => {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};

function sortedMembers() {
  const roleRank = (role) => { const i = memberRoles.indexOf(role); return i === -1 ? memberRoles.length : i; };
  return [...officeData.members].sort((a, b) =>
    (a.teamId ? 1 : 0) - (b.teamId ? 1 : 0) ||
    (a.teamId && b.teamId ? teamName(a.teamId).localeCompare(teamName(b.teamId)) : 0) ||
    roleRank(a.role) - roleRank(b.role) || a.name.localeCompare(b.name));
}

function textCell(member, field, label, placeholder = "—") {
  const input = document.createElement("input");
  input.type = "text";
  input.value = member[field] || "";
  input.maxLength = memberTextLimits[field];
  input.dataset.field = field;
  input.placeholder = placeholder;
  if (field === "role") input.setAttribute("list", "mem-role-list");
  input.setAttribute("aria-label", `${label} for ${member.name}`);
  input.disabled = !canSave;
  return input;
}

// Role cell: the main role (what the sign-in server reads), then any other roles as chips with an "Add role" picker.
// Commissioners and Co-Commissioners count as owners, shown as an "Owner" chip they can't remove.
function roleCell(member) {
  const wrap = document.createElement("div");
  wrap.className = "mem-roles";
  wrap.append(textCell(member, "role", "Main role", "General Manager"));
  const chips = document.createElement("div");
  chips.className = "mem-role-chips";
  for (const role of member.roles || []) {
    const chip = document.createElement("span");
    chip.className = "mem-role-chip";
    chip.append(role);
    if (canSave) {
      const x = document.createElement("button");
      x.type = "button"; x.dataset.action = "remove-role"; x.dataset.role = role; x.textContent = "×";
      x.setAttribute("aria-label", `Remove the ${role} role from ${member.name}`);
      chip.append(x);
    }
    chips.append(chip);
  }
  const all = memberRoleList(member);
  if (all.includes("Owner") && ![member.role, ...(member.roles || [])].some((r) => /^owner$/i.test(r || ""))) {
    const implied = document.createElement("span");
    implied.className = "mem-role-chip is-implied";
    implied.textContent = "Owner";
    implied.title = "Commissioners and Co-Commissioners are owners too";
    chips.append(implied);
  }
  if (canSave) {
    const add = document.createElement("select");
    add.className = "mem-role-add";
    add.dataset.action = "add-role";
    add.setAttribute("aria-label", `Add a role for ${member.name}`);
    add.append(new Option("+ Role", ""), ...memberRoles.filter((r) => !all.includes(r)).map((r) => new Option(r, r)));
    chips.append(add);
  }
  wrap.append(chips);
  return wrap;
}

function fillRoleFilter() {
  const keep = memFilterRole.value;
  const roles = [...new Set([...memberRoles, ...officeData.members.flatMap((m) => memberRoleList(m))])];
  memFilterRole.replaceChildren(new Option("All roles", ""), ...roles.map((role) => new Option(role, role)));
  memFilterRole.value = roles.includes(keep) ? keep : "";
}

function renderMembers() {
  fillRoleFilter();
  const query = memSearch.value.trim().toLowerCase();
  const shown = sortedMembers().filter((m) =>
    (!memFilterRole.value || memberRoleList(m).includes(memFilterRole.value)) &&
    (!query || `${m.name} ${m.contact || ""} ${m.notes || ""} ${m.teamId ? `${m.teamId} ${teamName(m.teamId)}` : ""}`.toLowerCase().includes(query)));

  const fragment = document.createDocumentFragment();
  for (const member of shown) {
    const tr = document.createElement("tr");
    tr.dataset.memberId = member.id;
    const teamCell = tr.insertCell();
    teamCell.className = "mem-team";
    const select = document.createElement("select");
    select.dataset.field = "teamId";
    select.setAttribute("aria-label", `Team for ${member.name}`);
    select.append(...teamOptions());
    select.value = member.teamId || "";
    select.disabled = !canSave;
    teamCell.append(select);
    if (member.teamId) {
      const link = document.createElement("a");
      link.className = "mem-sheet-link";
      link.href = `team.html?team=${encodeURIComponent(member.teamId)}`;
      link.textContent = "Sheet ↗";
      link.title = `Open the ${teamName(member.teamId)} salary sheet`;
      teamCell.append(link);
    }
    const nameCell = tr.insertCell();
    nameCell.className = "mem-name";
    const name = textCell(member, "name", "Name", "");
    name.required = true;
    nameCell.append(name);
    if (signinsHere && nbnNames) {
      if (nbnName(member.name)) {
        const ok = document.createElement("span");
        ok.className = "mem-signin-ok";
        ok.textContent = "✓ nbn.today";
        ok.title = `Signs in as ${nbnName(member.name)}`;
        const reset = document.createElement("button");
        reset.type = "button";
        reset.className = "mem-signin-reset";
        reset.dataset.action = "reset-signin";
        reset.textContent = "new token";
        reset.setAttribute("aria-label", `New nbn.today sign-in token for ${member.name}`);
        ok.append(reset);
        nameCell.append(ok);
      } else {
        const make = document.createElement("button");
        make.type = "button";
        make.className = "mem-signin-make";
        make.dataset.action = "make-signin";
        make.textContent = "Make nbn.today sign-in";
        make.title = `${member.name} has no nbn.today account, so they can't sign in here yet`;
        nameCell.append(make);
      }
    }
    tr.insertCell().append(roleCell(member));
    tr.insertCell().append(textCell(member, "contact", "Contact"));
    const joinedCell = tr.insertCell();
    const joined = document.createElement("input");
    joined.type = "date";
    joined.value = member.joined || "";
    joined.dataset.field = "joined";
    joined.setAttribute("aria-label", `Joined date for ${member.name}`);
    joined.disabled = !canSave;
    joinedCell.append(joined);
    const notesCell = tr.insertCell();
    notesCell.className = "mem-notes";
    notesCell.append(textCell(member, "notes", "Notes"));
    const actions = tr.insertCell();
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "row-delete";
    remove.dataset.action = "remove";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `Remove ${member.name} from the members list`);
    remove.disabled = !canSave;
    // Only the Commissioner (not a Co-Commissioner) removes members.
    if (siteIsHeadCommissioner()) actions.append(remove);
    fragment.append(tr);
  }
  memRows.replaceChildren(fragment);
  document.querySelector("#mem-count").textContent = String(officeData.members.length);
  const filled = new Set(officeData.members.map((m) => m.teamId).filter(Boolean));
  document.querySelector("#mem-filled").textContent = `${filled.size} / ${nflTeams.length}`;
  memEmpty.hidden = shown.length > 0;
  memEmpty.textContent = officeData.members.length ? "No members match these filters." : "No members yet. Add the commissioner and each team's staff above.";

  // Open teams, by division.
  const open = document.querySelector("#mem-open");
  const openTeams = nflDivisions.flatMap((division) => division.teams.filter((id) => !filled.has(id)).map((id) => ({ id, division: division.name })));
  if (!openTeams.length) {
    open.textContent = "Every team has someone.";
    open.className = "mem-open is-full";
  } else {
    open.className = "mem-open";
    open.replaceChildren(...openTeams.map(({ id, division }) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "mem-open-team";
      chip.dataset.team = id;
      chip.title = `Add a member to the ${teamName(id)}`;
      const code = document.createElement("strong");
      code.textContent = id;
      const label = document.createElement("span");
      label.textContent = `${teamName(id)} · ${division}`;
      chip.append(code, label);
      return chip;
    }));
  }
}

memSearch.addEventListener("input", renderMembers);
memFilterRole.addEventListener("change", renderMembers);

// Adding and removing extra roles.
memRows.addEventListener("change", (event) => {
  const add = event.target.closest('[data-action="add-role"]');
  const tr = add?.closest("tr");
  const member = tr && officeData.members.find(({ id }) => id === tr.dataset.memberId);
  if (!member || !canSave || !add.value) return;
  const role = add.value;
  if (!member.role) member.role = role; else member.roles = [...new Set([...(member.roles || []), role])].slice(0, 6);
  save(`${member.name} is now also ${/^[aeiou]/i.test(role) ? "an" : "a"} ${role}.`);
  renderMembers();
  renderOwners();
});
memRows.addEventListener("click", (event) => {
  const x = event.target.closest('[data-action="remove-role"]');
  const tr = x?.closest("tr");
  const member = tr && officeData.members.find(({ id }) => id === tr.dataset.memberId);
  if (!member || !canSave) return;
  member.roles = (member.roles || []).filter((r) => r !== x.dataset.role);
  if (!member.roles.length) delete member.roles;
  save(`${member.name} is no longer ${/^[aeiou]/i.test(x.dataset.role) ? "an" : "a"} ${x.dataset.role}.`);
  renderMembers();
  renderOwners();
});
memRows.addEventListener("change", (event) => {
  const input = event.target.closest("[data-field]");
  const tr = input?.closest("tr");
  const member = tr && officeData.members.find(({ id }) => id === tr.dataset.memberId);
  if (!member || !canSave) return;
  const field = input.dataset.field;
  const value = input.value.trim();
  if (field === "name") {
    if (!value) { input.value = member.name; memStatus.textContent = "A member needs a name."; return; }
    member.name = value.slice(0, memberTextLimits.name);
  } else if (field === "teamId") {
    const taken = value && officeData.members.find((m) => m !== member && m.teamId === value && (m.role || "") === (member.role || ""));
    member.teamId = value;
    save(`${member.name} ${value ? `is now with the ${teamName(value)}${member.role ? ` (${member.role})` : ""}` : "has no team"}.${taken ? ` ${taken.name} is also the ${teamName(value)}'s ${member.role || "member"}; change one of their roles if that's not right.` : ""}`);
    renderMembers();
    return;
  } else if (field === "joined") {
    if (value) member.joined = value; else delete member.joined;
  } else {
    if (value) member[field] = value.slice(0, memberTextLimits[field]); else delete member[field];
  }
  save(`${member.name}: ${field} updated.`);
  if (field === "role") { renderMembers(); renderOwners(); }
});

memRows.addEventListener("click", async (event) => {
  const button = event.target.closest('[data-action="remove"]');
  const tr = button?.closest("tr");
  const member = tr && officeData.members.find(({ id }) => id === tr.dataset.memberId);
  if (!member || !canSave) return;
  if (!siteIsHeadCommissioner()) { memStatus.textContent = "Only the Commissioner can remove members."; return; }
  const ok = await confirmAction(`Remove ${member.name}${member.teamId ? ` (${member.teamId})` : ""} from the members list?`, { confirmLabel: "Remove member", danger: true });
  if (!ok) return;
  officeData.members = officeData.members.filter(({ id }) => id !== member.id);
  save(`${member.name} removed from the members list.${member.teamId ? ` The ${teamName(member.teamId)} are open.` : ""}`);
  renderMembers();
});

memRows.addEventListener("click", async (event) => {
  const button = event.target.closest('[data-action="make-signin"], [data-action="reset-signin"]');
  const tr = button?.closest("tr");
  const member = tr && officeData.members.find(({ id }) => id === tr.dataset.memberId);
  if (!member || !signinsHere) return;
  const making = button.dataset.action === "make-signin";
  const ok = await confirmAction(making
    ? `Make an nbn.today account for ${member.name}? You'll get a sign-in token to send them.`
    : `Give ${member.name} a new sign-in token? Their old one stops working and they're signed out everywhere.`,
    { confirmLabel: making ? "Make sign-in" : "New token" });
  if (!ok) return;
  button.disabled = true;
  try {
    const { name, token } = making ? await window.nbnfl.createAccount(member.name) : await window.nbnfl.resetToken(nbnName(member.name));
    nbnNames.set(name.toLowerCase(), name);
    if (member.name !== name) { member.name = name; save(`${name} now has an nbn.today sign-in.`); } // nbn.today tidied the spacing
    else memStatus.textContent = making ? `${name} now has an nbn.today sign-in.` : `${name} has a new sign-in token.`;
    renderMembers();
    showToken(name, token);
  } catch (error) {
    memStatus.textContent = error.message;
    button.disabled = false;
  }
});

document.querySelector("#mem-token-copy").addEventListener("click", async () => {
  memStatus.textContent = await copyText(document.querySelector("#mem-token-value").textContent) ? "Token copied." : "Couldn't copy; select the token and copy it.";
});
document.querySelector("#mem-token-done").addEventListener("click", () => {
  tokenPanel.hidden = true;
  document.querySelector("#mem-token-value").textContent = "";
});

document.querySelector("#mem-open").addEventListener("click", (event) => {
  const chip = event.target.closest("[data-team]");
  if (!chip) return;
  memForm.elements.team.value = chip.dataset.team;
  if (!memForm.elements.role.value) memForm.elements.role.value = "General Manager";
  memForm.scrollIntoView({ behavior: "smooth", block: "center" });
  memForm.elements.name.focus({ preventScroll: true });
});

// ---- Add ----
memForm.elements.team.append(...teamOptions());
document.querySelector("#mem-role-list").append(...memberRoles.map((role) => new Option(role, role)));

memForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!canSave || !memForm.reportValidity()) return;
  if (officeData.members.length >= 500) { memStatus.textContent = "The members list has reached its 500-person limit."; return; }
  const f = memForm.elements;
  let name = f.name.value.trim().slice(0, memberTextLimits.name);
  let token = null;
  if (signinsHere && nbnNames) {
    if (nbnName(name)) name = nbnName(name); // the exact spelling they sign in with
    else if (f.account.checked) {
      const submit = memForm.querySelector('[type="submit"]');
      submit.disabled = true;
      memStatus.textContent = `Making ${name}'s nbn.today sign-in…`;
      try {
        ({ name, token } = await window.nbnfl.createAccount(name));
        nbnNames.set(name.toLowerCase(), name);
      } catch (error) {
        memStatus.textContent = `${error.message} ${name} wasn't added.`;
        return;
      } finally {
        submit.disabled = false;
      }
    }
  }
  const member = { id: newRecordId("member"), name, teamId: f.team.value };
  const role = f.role.value.trim() || (member.teamId ? "General Manager" : "");
  if (role) member.role = role.slice(0, memberTextLimits.role);
  for (const field of ["contact", "notes"]) if (f[field].value.trim()) member[field] = f[field].value.trim().slice(0, memberTextLimits[field]);
  if (f.joined.value) member.joined = f.joined.value;
  const taken = member.teamId && officeData.members.find((m) => m.teamId === member.teamId && (m.role || "") === (member.role || ""));
  officeData.members.push(member);
  memForm.reset();
  save(`${member.name} added${member.teamId ? ` as ${member.role} of the ${teamName(member.teamId)}` : ""}.${taken ? ` ${taken.name} is also the ${teamName(member.teamId)}'s ${member.role || "member"}.` : ""}`);
  renderMembers();
  updateSigninCheck();
  if (token) showToken(member.name, token);
  else f.name.focus();
});

memForm.elements.name.addEventListener("input", updateSigninCheck);

window.addEventListener("storage", (event) => {
  if (event.key !== officeStorageKey) return;
  try {
    officeData = event.newValue ? loadStoredOfficeData(JSON.parse(event.newValue)) : emptyOfficeData();
    if (!Array.isArray(officeData.members)) officeData.members = [];
    renderMembers();
    renderOwners();
  } catch {
    memStatus.textContent = "An update from another tab could not be read.";
  }
});

if (!canSave) for (const element of memForm.elements) element.disabled = true;
renderMembers();
if (signinsHere) {
  window.nbnfl.nbnMembers().then((names) => {
    nbnNames = new Map(names.map((n) => [n.trim().toLowerCase(), n]));
    renderMembers();
    updateSigninCheck();
  }).catch(() => { /* the sign-in markers just don't show */ });
}

// ---- Owner records (league-core.js ownerRecords) and who ran each team (data.ownerHistory) ----
const ownRows = document.querySelector("#own-rows");
const ownTable = document.querySelector("#own-table");
const ownSort = { key: "titles", dir: -1 };
const ownOpen = new Set();
const ownPct = (r) => (r.w + r.l + r.t ? (r.w + r.t / 2) / (r.w + r.l + r.t) : null);
const ownRec = (r) => `${r.w}-${r.l}${r.t ? `-${r.t}` : ""}`;
function ownCell(tr, text, className = "") {
  const td = tr.insertCell();
  if (className) td.className = className;
  if (text instanceof Node) td.append(text); else td.textContent = text;
  return td;
}
function renderOwners() {
  const first = leagueFirstSeason(officeData), last = leagueCurrentSeason(officeData);
  document.querySelector("#own-span").textContent = first === last ? String(first) : `${first}–${last}`;
  const rows = ownerRecords(officeData);
  const value = (r) => ({ name: r.name, teams: [...r.teams].join(" "), seasons: r.seasons.size, record: r.w, pct: ownPct(r), playoffs: r.pw * 100 - r.pl + r.trips / 100, bowls: r.bowls, titles: r.titles })[ownSort.key];
  rows.sort((a, b) => sortValues(value(a), value(b), ownSort.dir) || b.titles - a.titles || b.trips - a.trips || b.w - a.w || a.name.localeCompare(b.name));
  sortableHeads(ownTable, ownSort, renderOwners);
  const fragment = document.createDocumentFragment();
  for (const r of rows) {
    const tr = document.createElement("tr");
    const name = document.createElement("button");
    name.type = "button"; name.className = "own-name"; name.textContent = r.name;
    name.setAttribute("aria-expanded", String(ownOpen.has(r.name)));
    name.addEventListener("click", () => { if (ownOpen.has(r.name)) ownOpen.delete(r.name); else ownOpen.add(r.name); renderOwners(); });
    const nameCell = ownCell(tr, name);
    // Deleting an owner's records: takes them off every past season they're credited with (the current season follows
    // the roster above, so change or remove the member there).
    const past = r.log.filter((e) => ownRemovable(e.season, e.teamId)).map((e) => [e.season, e.teamId]);
    if (canSave && past.length) nameCell.append(" ", ownRemoveButton(`Delete ${r.name}'s records (${past.length} season${past.length === 1 ? "" : "s"})`, () => ownRemove(r.name, past)));
    const teams = document.createElement("span");
    for (const id of r.teams) { const a = document.createElement("a"); a.href = `team.html?team=${id}`; a.textContent = id; a.className = "own-team"; teams.append(a, " "); }
    ownCell(tr, teams);
    ownCell(tr, String(r.seasons.size), "num");
    ownCell(tr, ownRec(r), "num");
    const pct = ownPct(r);
    ownCell(tr, pct === null ? "—" : pct.toFixed(3).replace(/^0/, ""), "num");
    const po = ownCell(tr, r.trips ? `${r.pw}-${r.pl}` : "—", "num");
    po.title = `${r.trips} playoff trip${r.trips === 1 ? "" : "s"}`;
    ownCell(tr, String(r.bowls), "num");
    const titles = ownCell(tr, r.titles ? `${r.titles} 🏆` : "0", "num");
    if (r.titleYears.length) titles.title = r.titleYears.sort((a, b) => a - b).join(", ");
    fragment.append(tr);
    if (ownOpen.has(r.name)) {
      const detail = document.createElement("tr");
      detail.className = "own-detail";
      const td = detail.insertCell(); td.colSpan = 8;
      const list = document.createElement("ul");
      for (const e of [...r.log].sort((a, b) => b.season - a.season)) {
        const li = document.createElement("li");
        const marks = e.playoffs ? [`Playoffs${e.playoffRecord ? ` ${e.playoffRecord.w}-${e.playoffRecord.l}` : ""}`, e.title ? "Super Bowl champion" : e.bowl ? "lost Super Bowl" : ""].filter(Boolean).join(" · ") : "";
        li.textContent = `${e.season} · ${teamName(e.teamId)}${e.weeks ? ` (${e.weeks})` : ""} · ${e.noRecord ? "record not entered" : ownRec(e)}${marks ? ` · ${marks}` : ""}`;
        if (canSave && ownRemovable(e.season, e.teamId)) li.append(" ", ownRemoveButton(`Remove ${r.name} from the ${e.season} ${teamName(e.teamId)}`, () => ownRemove(r.name, [[e.season, e.teamId]])));
        list.append(li);
      }
      if (!r.log.length) list.append(Object.assign(document.createElement("li"), { textContent: `Credited with the ${r.titleYears.join(", ")} Super Bowl as GM.` }));
      td.append(list);
      fragment.append(detail);
    }
  }
  ownRows.replaceChildren(fragment);
  document.querySelector("#own-empty").hidden = rows.length > 0;
  renderOwnerHistory();
  renderSeasonRecords();
}

// Past seasons only; the current season's staff comes from the roster.
const ownRemovable = (season) => season < leagueCurrentSeason(officeData);
function ownRemoveButton(label, onClick) {
  const b = document.createElement("button");
  b.type = "button"; b.className = "own-remove"; b.textContent = "✕";
  b.title = label; b.setAttribute("aria-label", label);
  b.addEventListener("click", (event) => { event.stopPropagation(); onClick(); });
  return b;
}
// Takes a person off the given [season, team] pairs in data.ownerHistory (saving that season's staff if it was only the
// current roster). The team's own record isn't touched.
async function ownRemove(name, pairs) {
  const what = pairs.length === 1 ? `the ${pairs[0][0]} ${teamName(pairs[0][1])}` : `${pairs.length} seasons`;
  if (typeof confirmAction === "function" && !(await confirmAction(`Remove ${name} from ${what}? Their record there is deleted; the team's record stays.`, { confirmLabel: "Remove", danger: true }))) return;
  const key = name.trim().toLowerCase();
  officeData.ownerHistory = { ...(officeData.ownerHistory || {}) };
  for (const [season, teamId] of pairs) {
    const rest = teamStaffEntries(officeData, teamId, season).filter((e) => staffEntryName(e).trim().toLowerCase() !== key);
    officeData.ownerHistory[season] = { ...(officeData.ownerHistory[season] || {}), [teamId]: rest };
  }
  const gm = (officeData.championships || []).filter((c) => c.gm && c.gm.trim().toLowerCase() === key && pairs.some(([s]) => s === c.season));
  save(`Removed ${name} from ${what}.${gm.length ? ` They're still named as GM of the ${gm.map((c) => c.season).join(", ")} champion on the Super Bowls page.` : ""}`);
  renderOwners();
}

const ownSeason = document.querySelector("#own-season");
const ownGrid = document.querySelector("#own-grid");
const ownStatus = document.querySelector("#own-status");
function renderOwnerHistory() {
  const panel = document.querySelector("#own-history-panel");
  panel.hidden = !canSave;
  if (!canSave) return;
  const first = leagueFirstSeason(officeData), last = leagueCurrentSeason(officeData);
  const picked = Number(ownSeason.value) || last;
  ownSeason.replaceChildren(...Array.from({ length: last - first + 1 }, (_, i) => last - i).map((y) => new Option(`${y}${officeData.ownerHistory?.[y] ? "" : " (current staff)"}`, String(y))));
  ownSeason.value = String(Math.min(Math.max(picked, first), last));
  const season = Number(ownSeason.value);
  ownGrid.replaceChildren(...[...nflTeams].sort((a, b) => a.name.localeCompare(b.name)).map(({ id, name }) => {
    const label = document.createElement("label");
    label.className = "own-grid-item";
    const input = document.createElement("input");
    input.type = "text"; input.maxLength = 200; input.dataset.team = id;
    input.value = teamStaffEntries(officeData, id, season).map(staffEntryText).join(", ");
    input.placeholder = "Nobody";
    label.append(Object.assign(document.createElement("span"), { textContent: name }), input);
    return label;
  }));
}
ownSeason.addEventListener("change", renderOwnerHistory);
document.querySelector("#own-save").addEventListener("click", () => {
  const season = Number(ownSeason.value);
  const row = {};
  for (const input of ownGrid.querySelectorAll("input[data-team]")) {
    const parts = input.value.split(",").map((n) => n.trim()).filter(Boolean);
    const names = parts.map(parseStaffEntry);
    if (names.length > 6 || names.some((n) => !n || !validStaffEntry(n))) { ownStatus.textContent = `${teamName(input.dataset.team)}: up to 6 people, like "Name", "Name wk 1-6 3-3" or "Name 12-5 po 2-1".`; return; }
    row[input.dataset.team] = names; // an empty box: nobody ran it that season
  }
  officeData.ownerHistory = { ...(officeData.ownerHistory || {}), [season]: row };
  save(`Saved who ran each team in ${season}.`);
  ownStatus.textContent = `${season} saved.`;
  renderOwners();
});
document.querySelector("#own-reset").addEventListener("click", () => {
  const season = Number(ownSeason.value);
  if (officeData.ownerHistory?.[season]) {
    delete officeData.ownerHistory[season];
    if (!Object.keys(officeData.ownerHistory).length) delete officeData.ownerHistory;
    save(`${season} now uses each team's current staff.`);
  }
  ownStatus.textContent = `${season} uses each team's current staff.`;
  renderOwners();
});
// ---- Season records & playoff teams for past league seasons (data.seasonRecords, data.playoffTeams) ----
const recSeason = document.querySelector("#rec-season");
const recText = document.querySelector("#rec-text");
const recPlayoffs = document.querySelector("#rec-playoffs");
const recStatus = document.querySelector("#rec-status");
const recLine = (r) => `${r.w}-${r.l}${r.t ? `-${r.t}` : ""}`;
function renderSeasonRecords() {
  const panel = document.querySelector("#own-records-panel");
  // Past league seasons only: the current season's record comes from the standings.
  const first = leagueFirstSeason(officeData), last = leagueCurrentSeason(officeData) - 1;
  panel.hidden = !canSave || last < first;
  if (panel.hidden) return;
  const picked = Number(recSeason.value) || last;
  recSeason.replaceChildren(...Array.from({ length: last - first + 1 }, (_, i) => last - i).map((y) => {
    const n = Object.keys(officeData.seasonRecords?.[y] || {}).length;
    return new Option(`${y}${n ? ` (${n} teams entered)` : ""}`, String(y));
  }));
  recSeason.value = String(Math.min(Math.max(picked, first), last));
  const season = Number(recSeason.value);
  // Shows what the site has for that season now: entered records, else the standings or box scores.
  recText.value = [...nflTeams].sort((a, b) => a.name.localeCompare(b.name))
    .map(({ id, name }) => { const r = seasonRecordFor(officeData, id, season); return r ? `${name}, ${recLine(r)}` : null; })
    .filter(Boolean).join("\n");
  recPlayoffs.value = [...leaguePlayoffTeams(officeData, season)].sort().map((id) => {
    const r = officeData.playoffResults?.[season]?.[id]; // only what was entered here (not worked out from other data)
    return r ? `${id} ${r.w}-${r.l}` : id;
  }).join(", ");
}
recSeason.addEventListener("change", () => { recStatus.textContent = ""; renderSeasonRecords(); });
document.querySelector("#rec-save").addEventListener("click", () => {
  const season = Number(recSeason.value);
  const rows = {}, skipped = [];
  for (const line of recText.value.split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    const m = t.match(/^(.*?)[\s,\t]+(\d{1,2})\s*[-–\s,\t]\s*(\d{1,2})(?:\s*[-–\s,\t]\s*(\d{1,2}))?\b/);
    const id = m && teamIdFromText(m[1]);
    if (!id) { if (!/^(team|rk|#)/i.test(t)) skipped.push(t.slice(0, 30)); continue; }
    const r = { w: Number(m[2]), l: Number(m[3]), t: Number(m[4] || 0) };
    if ([r.w, r.l, r.t].some((n) => n > 20)) { skipped.push(t.slice(0, 30)); continue; }
    rows[id] = r;
  }
  const playoffs = [], badPlayoff = [];
  const results = {};
  for (const token of recPlayoffs.value.split(/[,\n;]+/).map((x) => x.trim()).filter(Boolean)) {
    const m = token.match(/^(.*?)(?:[\s\t]+(\d)\s*[-–\s\t]\s*(\d))?$/);
    const id = m && teamIdFromText(m[1]);
    if (!id || (m[2] && (Number(m[2]) > 4 || Number(m[3]) > 1))) { badPlayoff.push(token); continue; }
    if (!playoffs.includes(id)) playoffs.push(id);
    if (m[2]) results[id] = { w: Number(m[2]), l: Number(m[3]) };
  }
  if (skipped.length || badPlayoff.length) {
    recStatus.textContent = `Not saved. Couldn't read: ${[...skipped, ...badPlayoff].join("; ")}. Use a team name or code and a record like 12-5.`;
    return;
  }
  officeData.seasonRecords = { ...(officeData.seasonRecords || {}) };
  if (Object.keys(rows).length) officeData.seasonRecords[season] = rows; else delete officeData.seasonRecords[season];
  if (!Object.keys(officeData.seasonRecords).length) delete officeData.seasonRecords;
  officeData.playoffTeams = { ...(officeData.playoffTeams || {}) };
  if (playoffs.length) officeData.playoffTeams[season] = playoffs; else delete officeData.playoffTeams[season];
  if (!Object.keys(officeData.playoffTeams).length) delete officeData.playoffTeams;
  officeData.playoffResults = { ...(officeData.playoffResults || {}) };
  if (Object.keys(results).length) officeData.playoffResults[season] = results; else delete officeData.playoffResults[season];
  if (!Object.keys(officeData.playoffResults).length) delete officeData.playoffResults;
  save(`Saved ${season}: ${Object.keys(rows).length} team records, ${playoffs.length} playoff teams.`);
  recStatus.textContent = `${season} saved: ${Object.keys(rows).length} records, ${playoffs.length} playoff teams.`;
  renderOwners();
});
document.querySelector("#rec-clear").addEventListener("click", async () => {
  const season = Number(recSeason.value);
  if (typeof confirmAction === "function" && !(await confirmAction(`Remove the ${season} records and playoff teams entered here?`, { confirmLabel: "Clear season", danger: true }))) return;
  if (officeData.seasonRecords?.[season]) { delete officeData.seasonRecords[season]; if (!Object.keys(officeData.seasonRecords).length) delete officeData.seasonRecords; }
  if (officeData.playoffTeams?.[season]) { delete officeData.playoffTeams[season]; if (!Object.keys(officeData.playoffTeams).length) delete officeData.playoffTeams; }
  if (officeData.playoffResults?.[season]) { delete officeData.playoffResults[season]; if (!Object.keys(officeData.playoffResults).length) delete officeData.playoffResults; }
  save(`${season} records and playoff teams cleared.`);
  recStatus.textContent = `${season} cleared.`;
  renderOwners();
});
renderOwners();

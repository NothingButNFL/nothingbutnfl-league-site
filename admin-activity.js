// Admin › Activity check panel (admin.html): start a check, see which teams' Owners have confirmed, mark a team active
// by hand, close the check, and look back at earlier ones. Data and the owners' banner: league-core.js (activityChecks).
let actData = readStoredOffice() || emptyOfficeData();
const actBody = document.querySelector("#activity-body");
const actEl = (tag, className, text) => { const e = document.createElement(tag); if (className) e.className = className; if (text !== undefined) e.textContent = text; return e; };

function actSave(change, message) {
  const fresh = readStoredOffice() || actData;
  change(fresh);
  if (writeStoredOffice(fresh) === false) return;
  actData = readStoredOffice() || fresh;
  const status = document.querySelector("#admin-status");
  if (status && message) status.textContent = message;
  actRender();
}

function actRender() {
  if (!actBody) return;
  const check = openActivityCheck(actData);
  actBody.replaceChildren();
  if (!check) {
    const form = actEl("form", "activity-start");
    const hours = actEl("select");
    hours.name = "hours";
    for (const [h, label] of [[24, "24 hours"], [48, "48 hours"], [72, "3 days"], [120, "5 days"], [168, "7 days"]]) hours.add(new Option(label, String(h)));
    hours.value = "48";
    const msg = actEl("input");
    msg.name = "message"; msg.maxLength = 300; msg.placeholder = "Optional note to owners (e.g. Week 13 sims Friday)";
    const go = actEl("button", "button button-lime", "Start activity check");
    go.type = "submit";
    const l1 = actEl("label", "", "Deadline"); l1.append(hours);
    const l2 = actEl("label", "activity-msg", "Message"); l2.append(msg);
    form.append(l1, l2, go);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const by = siteHosted() ? siteMe().name : "";
      actSave((d) => startActivityCheck(d, { hours: Number(hours.value), message: msg.value, by }), "Activity check started. Owners will see it on the site, and the Discord bot will post it to each team.");
    });
    actBody.append(form);
  } else {
    const done = nflTeams.filter(({ id }) => check.responses[id]).length;
    const overdue = activityCheckOverdue(check);
    const head = actEl("div", "activity-head");
    head.append(actEl("strong", "", `${done} of 32 teams confirmed`),
      actEl("span", overdue ? "activity-overdue" : "", `${overdue ? "Deadline passed" : "Deadline"}: ${activityDeadlineText(check.deadline)}`),
      actEl("span", "activity-muted", `Started ${activityDeadlineText(check.startedAt)}${check.startedBy ? ` by ${check.startedBy}` : ""}`));
    const close = actEl("button", "workspace-button", "Close check");
    close.type = "button";
    close.addEventListener("click", async () => {
      const missing = 32 - done;
      if (!(await confirmAction(`Close this activity check?${missing ? ` ${missing} team${missing === 1 ? " hasn't" : "s haven't"} confirmed.` : ""}`, { confirmLabel: "Close check" }))) return;
      actSave((d) => { const c = (d.activityChecks || []).find((x) => x.id === check.id); if (c) c.closedAt = new Date().toISOString(); }, "Activity check closed.");
    });
    head.append(close);
    if (check.message) head.append(actEl("p", "activity-muted", `Message: ${check.message}`));
    const table = actEl("table", "activity-table");
    const thead = actEl("thead");
    const hr = actEl("tr");
    for (const t of ["Team", "Owner", "Status", ""]) hr.append(actEl("th", "", t));
    thead.append(hr);
    const tbody = actEl("tbody");
    const rows = [...nflTeams].sort((a, b) => Number(Boolean(check.responses[a.id])) - Number(Boolean(check.responses[b.id])) || a.name.localeCompare(b.name));
    for (const { id, name } of rows) {
      const r = check.responses[id];
      const tr = actEl("tr", r ? "is-done" : "");
      const owners = teamOwners(actData, id);
      tr.append(actEl("td", "", name), actEl("td", owners.length ? "" : "activity-muted", owners.join(", ") || "No Owner listed"),
        actEl("td", r ? "activity-yes" : overdue ? "activity-overdue" : "activity-muted",
          r ? `✓ ${r.name}${r.byAdmin ? " (marked by admin)" : ""} · ${activityDeadlineText(r.at)}` : overdue ? "Not confirmed (overdue)" : "Waiting"));
      const cell = actEl("td");
      const b = actEl("button", "workspace-button activity-mark", r ? "Undo" : "Mark active");
      b.type = "button";
      b.addEventListener("click", () => actSave((d) => {
        const c = (d.activityChecks || []).find((x) => x.id === check.id);
        if (!c) return;
        if (r) delete c.responses[id];
        else respondActivityCheck(d, check.id, id, siteHosted() ? siteMe().name || "Commissioner" : "Commissioner", true);
      }, r ? `${name} set back to waiting.` : `${name} marked active.`));
      cell.append(b);
      tr.append(cell);
      tbody.append(tr);
    }
    table.append(thead, tbody);
    const wrap = actEl("div", "table-wrap activity-table-wrap");
    wrap.append(table);
    actBody.append(head, wrap);
  }
  // Earlier checks
  const past = (actData.activityChecks || []).filter((c) => c.closedAt).slice(-5).reverse();
  if (past.length) {
    const box = actEl("details", "activity-past");
    box.append(actEl("summary", "", `Earlier checks (${past.length})`));
    const list = actEl("ul");
    for (const c of past) {
      const missing = nflTeams.filter(({ id }) => !c.responses[id]).map(({ id }) => id);
      list.append(actEl("li", "", `${activityDeadlineText(c.startedAt)}: ${32 - missing.length} of 32 confirmed${missing.length ? ` · didn't confirm: ${missing.join(", ")}` : ""}`));
    }
    box.append(list);
    actBody.append(box);
  }
}

window.addEventListener("storage", (event) => { if (event.key === officeStorageKey) { actData = readStoredOffice() || actData; actRender(); } });
actRender();

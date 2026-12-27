// Team page: roster moves by this team's General Manager or Coach that wait for the Owner, a Co-Commissioner or the
// Commissioner (see holdRosterMoves in league-core.js). Approvers get Approve / Decline; the person who asked can cancel.
(() => {
  const box = document.querySelector("#move-approvals");
  if (!box) return;
  const list = box.querySelector("#move-approvals-list");
  const status = box.querySelector("#move-approvals-status");
  const teamId = () => (typeof activeTeamId !== "undefined" && activeTeamId) || new URLSearchParams(location.search).get("team")?.toUpperCase();
  const savedLeague = () => { try { return JSON.parse(localStorage.getItem(officeStorageKey) || "null"); } catch { return null; } };
  const when = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); };
  // Approved, declined and cancelled requests stay on the team page for a day after they're decided; pending ones stay until decided.
  const shownFor = 24 * 36e5;

  function render() {
    const team = teamId();
    const data = savedLeague();
    const all = (Array.isArray(data?.teamMoveRequests) ? data.teamMoveRequests : []).filter((r) => r?.teamId === team);
    const approver = siteMayApproveMoves(team);
    const member = siteCanManageTeam(team);
    const shown = all.filter((r) => !r.cleared && (r.status === "pending" || (member && Date.parse(r.decidedAt || r.updatedAt || 0) > Date.now() - shownFor))).reverse();
    box.hidden = !(approver || member) || !shown.length;
    if (box.hidden) return;
    const pending = shown.filter((r) => r.status === "pending").length;
    box.querySelector("#move-approvals-count").textContent = String(pending);
    box.classList.toggle("has-pending", pending > 0);
    box.querySelector("#move-approvals-note").textContent = approver
      ? "Your General Manager or Coach asked for these moves. Nothing happens until you approve."
      : "These moves happen once your Owner or a commissioner approves them.";
    // Approvers: clear the decided requests and extra copies of the same pending moves (the newest copy stays).
    const extra = shown.filter((r) => r.status !== "pending").length + shown.filter((r) => r.status === "pending").length - new Set(shown.filter((r) => r.status === "pending").map((r) => JSON.stringify(r.summary || []))).size;
    let clear = box.querySelector("#move-approvals-clear");
    if (!clear) {
      clear = document.createElement("button");
      clear.type = "button"; clear.id = "move-approvals-clear"; clear.className = "workspace-button move-approvals-clear";
      clear.addEventListener("click", clearDone);
      box.querySelector("#move-approvals-note").after(clear);
    }
    clear.hidden = !approver || !extra;
    clear.textContent = `Clear decided and duplicate requests (${extra})`;
    list.replaceChildren(...shown.map((r) => {
      const card = document.createElement("article");
      card.className = `move-request is-${r.status}`;
      const head = document.createElement("div");
      head.className = "move-request-head";
      const who = document.createElement("strong");
      who.textContent = `${r.requestedBy || "A team member"}${r.role ? ` (${r.role})` : ""}`;
      const tag = document.createElement("span");
      tag.className = "move-request-status";
      tag.textContent = moveRequestStatusLabels[r.status] || r.status;
      const time = document.createElement("span");
      time.className = "move-request-time";
      time.textContent = when(r.updatedAt || r.createdAt);
      head.append(who, time, tag);
      const ul = document.createElement("ul");
      for (const line of (r.summary || []).slice(0, 8)) { const li = document.createElement("li"); li.textContent = line; ul.append(li); }
      card.append(head, ul);
      if (r.status !== "pending" && r.decidedBy) {
        const by = document.createElement("p");
        by.className = "move-request-by";
        by.textContent = `${moveRequestStatusLabels[r.status]} by ${r.decidedBy}${r.decidedAt ? `, ${when(r.decidedAt)}` : ""}`;
        card.append(by);
      }
      if (r.status === "pending") {
        const actions = document.createElement("div");
        actions.className = "move-request-actions";
        const button = (text, action, cls) => {
          const b = document.createElement("button");
          b.type = "button"; b.className = cls; b.textContent = text; b.dataset.moveAction = action; b.dataset.id = r.id;
          return b;
        };
        if (approver) actions.append(button("Approve", "approve", "button button-lime trade-offer-button"), button("Decline", "decline", "workspace-button trade-offer-button"));
        else if (member && r.requestedBy === (siteMe().name || "A team member")) actions.append(button("Cancel request", "cancel", "workspace-button trade-offer-button"));
        if (actions.children.length) card.append(actions);
      }
      return card;
    }));
  }

  // Marks them cleared (not deleted) so another browser's copy of the league can't bring them back when it saves.
  function clearDone() {
    const team = teamId();
    if (!siteMayApproveMoves(team)) return;
    const data = savedLeague();
    if (!data || !Array.isArray(data.teamMoveRequests)) return;
    const now = new Date().toISOString();
    const keep = new Set();
    let n = 0;
    for (const r of data.teamMoveRequests.slice().reverse()) {
      if (r?.teamId !== team || r.cleared) continue;
      if (r.status === "pending") {
        const key = JSON.stringify(r.summary || []);
        if (!keep.has(key)) { keep.add(key); continue; }
        r.status = "cancelled"; r.decidedBy = "Duplicate (cleared)"; r.decidedAt = now; delete r.ops;
      }
      r.cleared = true; r.updatedAt = now; n += 1;
    }
    if (!n) { render(); return; }
    localStorage.setItem(officeStorageKey, JSON.stringify(data));
    globalThis.refreshNavNotifications?.();
    status.textContent = `Cleared ${n} request${n === 1 ? "" : "s"}.`;
    render();
  }

  list.addEventListener("click", (event) => {
    const b = event.target.closest("[data-move-action]");
    if (!b) return;
    const data = savedLeague();
    if (!data) return;
    const action = b.dataset.moveAction;
    if (action === "cancel") {
      const r = (data.teamMoveRequests || []).find((x) => x.id === b.dataset.id);
      if (!r || r.status !== "pending") { render(); return; }
      r.status = "cancelled"; r.decidedBy = siteMe().name || "Requester"; r.decidedAt = new Date().toISOString(); delete r.ops;
      localStorage.setItem(officeStorageKey, JSON.stringify(data));
      status.textContent = "Request cancelled.";
      render();
      return;
    }
    if (!siteMayApproveMoves(teamId())) return;
    const result = decideMoveRequest(data, b.dataset.id, action === "approve");
    if (!result.ok) { status.textContent = result.message; return; }
    if (writeStoredOffice(data) === false) { status.textContent = "Couldn't save. Nothing changed."; return; }
    status.textContent = action === "approve" ? "Approved. Updating the page…" : "Declined.";
    if (action === "approve") setTimeout(() => location.reload(), 400); else render();
  });

  document.addEventListener("DOMContentLoaded", () => {
    render();
    if (location.hash === "#move-approvals" && !box.hidden) box.scrollIntoView({ block: "start" });
  });
  window.addEventListener("storage", (event) => { if (event.key === officeStorageKey) render(); });
  window.renderMoveApprovals = render;
})();

// Team page: position groups below the roster minimums (rosterFloorShortfalls in league-core.js).
(() => {
  const box = document.querySelector("#roster-floor");
  if (!box) return;
  const render = () => {
    const team = (typeof activeTeamId !== "undefined" && activeTeamId) || new URLSearchParams(location.search).get("team")?.toUpperCase();
    let short = [];
    try { short = rosterFloorShortfalls(JSON.parse(localStorage.getItem(officeStorageKey) || "null"), team); } catch { short = []; }
    box.hidden = !short.length;
    const dl = document.querySelector("#roster-floor-deadline");
    if (dl) {
      let fix = null;
      try { fix = rosterFloorDeadline(JSON.parse(localStorage.getItem(officeStorageKey) || "null"), team); } catch { fix = null; }
      dl.replaceChildren();
      const b = document.createElement("strong");
      b.textContent = fix ? (fix.overdue ? `The 48-hour deadline passed ${rosterDeadlineText(fix.deadline)}; the commissioner has been told.` : `48-hour notice: you have until ${rosterDeadlineText(fix.deadline)}.`) : "48-hour notice:";
      dl.append(b, ` ${rosterFloorNotice}`);
    }
    const overBox = document.querySelector("#roster-over");
    if (overBox) {
      let over = null;
      try { over = rosterOverLimit(JSON.parse(localStorage.getItem(officeStorageKey) || "null"), team); } catch { over = null; }
      overBox.hidden = !over;
      if (over) {
        let fix = null;
        try { fix = rosterFixDeadline(JSON.parse(localStorage.getItem(officeStorageKey) || "null"), team); } catch { fix = null; }
        document.querySelector("#roster-over-text").textContent = rosterOverText(over) +
          (fix ? (fix.overdue ? ` The 48-hour deadline passed ${rosterDeadlineText(fix.deadline)}; the commissioner has been told.` : ` Deadline: ${rosterDeadlineText(fix.deadline)} (48 hours from when it happened).`) : "");
        document.querySelector("#roster-over-title").textContent = over.under ? `⚠ Under the ${over.limit}-man roster (${over.count} players)` : `⚠ Over the ${over.limit}-man roster limit (${over.count} players)`;
      }
    }
    box.querySelector("#roster-floor-list").replaceChildren(...short.map((g) => {
      const li = document.createElement("li");
      const b = document.createElement("strong");
      b.textContent = `${g.label}: ${g.healthy} / ${g.min}`;
      li.append(b, ` healthy${g.note ? ` (${g.note})` : ""}`);
      if (g.injured.length) li.append(` · injured: ${g.injured.join(", ")}`);
      return li;
    }));
  };
  document.addEventListener("DOMContentLoaded", () => {
    render();
    if (location.hash === "#roster-floor" && !box.hidden) box.scrollIntoView({ block: "start" });
    if (location.hash === "#roster-over" && !document.querySelector("#roster-over").hidden) document.querySelector("#roster-over").scrollIntoView({ block: "start" });
  });
  window.addEventListener("storage", (event) => { if (event.key === officeStorageKey) render(); });
  window.renderRosterFloor = render;
})();

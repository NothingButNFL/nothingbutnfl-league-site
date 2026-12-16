// Admin › Player Details › Retirements & School: reports of players retiring from the NFL or going back to school
// (from the NFL roster feed in nfl-experience.js, or added here), for the commissioner to apply or dismiss.
(() => {
  const status = document.querySelector("#av-status");
  const openList = document.querySelector("#av-open");
  const doneList = document.querySelector("#av-done");
  const form = document.querySelector("#av-form");
  if (!openList) return;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const mayEdit = () => typeof siteIsCommissioner !== "function" || siteIsCommissioner();
  const load = () => { try { return readStoredOffice() || emptyOfficeData(); } catch { return null; } };
  const save = (data, message) => {
    try { writeStoredOffice(data); status.textContent = message; } catch (error) { status.textContent = `Couldn't save: ${error.message}.`; return false; }
    if (typeof refreshNavNotifications === "function") refreshNavNotifications();
    return true;
  };
  const when = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric" }); };
  const kindText = (k) => (k === "retired" ? "Retired from the NFL" : "Returning to school");
  const where = (data, r) => {
    const f = availabilityFind(data, r);
    if (!f) return "Not on the league's rosters any more";
    return f.source === "prospect" ? `${f.ref.year} Draft Pool${f.position ? ` · ${f.position}` : ""}` : `${f.teamId === freeAgentTeamId || !f.teamId ? "Free agent" : `${f.teamId} salary sheet`}${f.position ? ` · ${f.position}` : ""}`;
  };

  // Bring in new retirements from the NFL roster feed as open reports (commissioners only, so they're saved once).
  function syncFeed() {
    if (!mayEdit()) return;
    const data = load();
    if (!data) return;
    const fresh = availabilityFeedAlerts(data);
    if (!fresh.length) return;
    data.availabilityReports = [...(data.availabilityReports || []), ...fresh.map((a) => ({ id: newRecordId("avail"), ...a, at: new Date().toISOString(), status: "open" }))];
    save(data, `${fresh.length} new ${fresh.length === 1 ? "retirement" : "retirements"} from the NFL roster feed to review.`);
  }

  function render() {
    const data = load();
    if (!data) { status.textContent = "Saved league data couldn't be read."; return; }
    const reports = data.availabilityReports || [];
    const feed = typeof nflExperienceSnapshot !== "undefined" ? nflExperienceSnapshot.asOf || String(nflExperienceSnapshot.season) : "";
    document.querySelector("#av-feed-note").textContent = feed ? `Checked against the NFL roster feed (${feed}) each time this page opens.` : "The NFL roster feed couldn't be loaded, so only reports added here show.";
    const open = reports.filter((r) => r.status === "open");
    openList.replaceChildren(...(open.length ? open.map((r) => {
      const li = el("li", `av-item is-${r.kind}`);
      const head = el("div", "av-item-head");
      head.append(el("strong", "", r.name), el("span", `av-kind is-${r.kind}`, kindText(r.kind)));
      li.append(head, el("small", "", `${where(data, r)} · ${r.source || "Reported"}${r.at ? ` · ${when(r.at)}` : ""}`));
      if (r.note) li.append(el("p", "av-note", r.note));
      if (r.url) { const a = el("a", "av-link", "Source ↗"); a.href = r.url; a.target = "_blank"; a.rel = "noopener noreferrer"; li.append(a); }
      if (mayEdit()) {
        const actions = el("div", "av-actions");
        const apply = el("button", "button button-lime", r.kind === "retired" ? "Mark retired" : "Mark back at school");
        apply.type = "button";
        apply.addEventListener("click", async () => {
          const f = availabilityFind(data, r);
          const sure = r.kind === "retired"
            ? `Mark ${r.name} retired? He comes off Free Agency and Player Contracts and can't be signed by any team.${f?.source === "sheet" ? ` He stays on the ${f.teamId} salary sheet until you release him.` : ""}`
            : `Mark ${r.name} as going back to school? ${f?.source === "prospect" ? "He comes off the draft board." : "He's taken out of Player Contracts and Free Agency."}`;
          if (typeof confirmAction === "function" && !await confirmAction(sure, { confirmLabel: apply.textContent })) return;
          const fresh = load();
          const rep = (fresh.availabilityReports || []).find((x) => x.id === r.id);
          if (!rep) return;
          const result = applyAvailabilityReport(fresh, rep);
          if (result?.error) { status.textContent = result.error; return; }
          if (save(fresh, result)) render();
        });
        const keep = el("button", "workspace-button", "Keep available");
        keep.type = "button";
        keep.addEventListener("click", () => {
          const fresh = load();
          const rep = (fresh.availabilityReports || []).find((x) => x.id === r.id);
          if (!rep) return;
          Object.assign(rep, { status: "dismissed", decidedAt: new Date().toISOString() });
          if (save(fresh, `${r.name} stays available. This report won't come back.`)) render();
        });
        actions.append(apply, keep);
        li.append(actions);
      }
      return li;
    }) : [el("li", "empty-state", "Nothing to review. Every reported player has been decided.")]));
    const done = reports.filter((r) => r.status !== "open").sort((a, b) => String(b.decidedAt || "").localeCompare(String(a.decidedAt || ""))).slice(0, 25);
    doneList.replaceChildren(...(done.length ? done.map((r) => el("li", `av-item is-done`, `${r.name}: ${r.status === "applied" ? (r.kind === "retired" ? "marked retired" : "back at school") : "kept available"}${r.decidedAt ? ` (${when(r.decidedAt)})` : ""}`)) : [el("li", "empty-state", "No decisions yet.")]));
    // The report form's name list: everyone the league could roster.
    const names = [...new Set(availabilityPlayers(data).map((p) => p.name))].sort();
    document.querySelector("#av-players").replaceChildren(...names.map((n) => Object.assign(document.createElement("option"), { value: n })));
    for (const input of form.elements) input.disabled = !mayEdit();
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!mayEdit()) return;
    const data = load();
    const name = form.elements.player.value.trim();
    const player = availabilityPlayers(data).find((p) => normalizePlayerName(p.name) === normalizePlayerName(name));
    if (!player) { status.textContent = `${name} isn't on a salary sheet, in Player Contracts or in the Draft Pool.`; return; }
    const kind = form.elements.kind.value;
    if (kind === "school" && player.source === "sheet") { status.textContent = `${player.name} is on the ${player.teamId} salary sheet, so he can't be reported as going back to school.`; return; }
    const key = availabilityKey(player.name, player.teamId);
    if ((data.availabilityReports || []).some((r) => r.status === "open" && r.key === key && r.kind === kind)) { status.textContent = `${player.name} is already waiting for review.`; return; }
    const url = form.elements.url.value.trim();
    const note = form.elements.note.value.trim();
    const report = { id: newRecordId("avail"), kind, key, name: player.name, source: `Reported by ${typeof siteMe === "function" ? siteMe().name || "the commissioner" : "the commissioner"}`.slice(0, 80),
      at: new Date().toISOString(), status: "open" };
    if (player.teamId) report.teamId = player.teamId;
    if (url) report.url = url;
    if (note) report.note = note.slice(0, 500);
    data.availabilityReports = [...(data.availabilityReports || []), report];
    if (save(data, `${player.name} added for review.`)) { form.reset(); render(); }
  });

  syncFeed();
  render();
  window.addEventListener("storage", (event) => { if (event.key === officeStorageKey) render(); });
})();

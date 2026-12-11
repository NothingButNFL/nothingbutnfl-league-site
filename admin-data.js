// Admin › League data: export / import a JSON backup of all league data, or clear what this browser has saved.
// Commissioners and co-commissioners only (Admin pages are commissioner-only; checked again here).
(() => {
  const status = document.querySelector("#admin-data-status");
  const panel = document.querySelector(".admin-data-panel");
  const allowed = () => siteIsCommissioner();
  const showPanel = () => { if (panel) panel.hidden = !allowed(); };
  showPanel();
  window.addEventListener("load", showPanel);

  document.querySelector("#export-data").addEventListener("click", () => {
    if (!allowed()) return;
    let data;
    try { data = readStoredOffice() || emptyOfficeData(); } catch (error) { status.textContent = `Could not read league data: ${error.message}`; return; }
    const backup = { ...data, exportedAt: new Date().toISOString() };
    const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `nothing-but-football-front-office-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    status.textContent = "League backup exported as JSON.";
  });

  document.querySelector("#import-data").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    if (!file || !allowed()) { event.target.value = ""; return; }
    try {
      const data = loadStoredOfficeData(JSON.parse(await file.text()));
      if (!await confirmAction(`Replace the league data with "${file.name}"? Everything saved now is overwritten. Export a backup first if you want to keep it.`, { confirmLabel: "Import backup", danger: true })) return;
      writeStoredOffice(data);
      const players = nflTeams.reduce((sum, { id }) => sum + (data.teams[id]?.roster?.length || 0), 0);
      status.textContent = `Imported backup with ${data.picks.length} picks and ${players} players. Reloading…`;
      setTimeout(() => location.reload(), 900);
    } catch (error) {
      status.textContent = error instanceof SyntaxError ? "Could not read that file as JSON. No changes were made." : `${error.message} No changes were made.`;
    } finally {
      event.target.value = "";
    }
  });

  document.querySelector("#reset-data").addEventListener("click", async () => {
    if (!allowed()) return;
    if (!await confirmAction("Reset all locally saved contracts, league-wide cap settings, and draft picks for all NFL teams? Export a backup first if you want to keep them.", { confirmLabel: "Reset all data", danger: true })) return;
    try {
      localStorage.removeItem(officeStorageKey);
      writeStoredOffice(emptyOfficeData());
      status.textContent = "Local league data reset. All team ledgers are blank. Reloading…";
      setTimeout(() => location.reload(), 900);
    } catch (error) {
      status.textContent = `Could not reset browser storage: ${error.message}.`;
    }
  });
})();

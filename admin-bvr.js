// Admin › Site Appearance › Beers v Rodney: set the running score (data.beersVsRodney, validBeersVsRodney in
// league-core.js) to match the real one from Discord. @BeersVRodney (fan-voices.js fanBeersTally) counts Detroit games
// added after the save on top of it.
(() => {
  const panel = document.querySelector("#admin-bvr-panel");
  if (!panel) return;
  const beersInput = panel.querySelector("#admin-bvr-beers");
  const rodneyInput = panel.querySelector("#admin-bvr-rodney");
  const now = panel.querySelector("#admin-bvr-now");
  const status = panel.querySelector("#admin-bvr-status");
  const read = () => { try { return readStoredOffice() || emptyOfficeData(); } catch { return null; } };
  // The score right now: the last Detroit game's, or the one typed in.
  function current(data) {
    let latest = null;
    try {
      const tally = fanBeersTally(data, fanGames(data, playoffSeason(data)));
      for (const t of tally.values()) latest = t;
    } catch { /* fan-voices.js missing */ }
    return latest || { beers: data.beersVsRodney?.beers || 0, rodney: data.beersVsRodney?.rodney || 0 };
  }
  function render() {
    const data = read();
    if (!data) return;
    const c = current(data);
    now.textContent = `Right now: Beers ${c.beers}, Rodney ${c.rodney}${data.beersVsRodney ? ` (set to ${data.beersVsRodney.beers}-${data.beersVsRodney.rodney} on ${new Date(data.beersVsRodney.from).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })})` : " (counted from 0-0 this season)"}.`;
    if (document.activeElement !== beersInput && document.activeElement !== rodneyInput) { beersInput.value = c.beers; rodneyInput.value = c.rodney; }
  }
  panel.querySelector("#admin-bvr-save").addEventListener("click", () => {
    const beers = Number(beersInput.value), rodney = Number(rodneyInput.value);
    if (![beers, rodney].every((n) => Number.isInteger(n) && n >= 0 && n <= 9999)) { status.textContent = "Enter whole numbers from 0 to 9,999."; return; }
    const data = read();
    if (!data) { status.textContent = "Saved league data couldn't be read, so nothing can be saved here."; return; }
    data.beersVsRodney = { beers, rodney, from: new Date().toISOString() };
    try { if (writeStoredOffice(data) === false) { status.textContent = "Only commissioners can set the score."; return; } }
    catch (error) { status.textContent = `Could not save: ${error.message}.`; return; }
    status.textContent = `Score set: Beers ${beers}, Rodney ${rodney}. Detroit games from now on count on top of it.`;
    render();
  });
  window.addEventListener("storage", render);
  render();
})();

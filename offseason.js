// Offseason pages (Offseason › Free Agent Bidding, Undrafted Free Agents): status of the offseason window and the draft.
(function () {
  const box = document.querySelector("#os-status");
  if (!box) return;
  let data = null;
  try { data = readStoredOffice(); } catch { data = null; }
  data ||= emptyOfficeData();
  const page = document.body.dataset.offseasonPage;
  const show = (open, title, text) => {
    box.className = `offseason-status ${open ? "is-open" : "is-closed"}`;
    box.replaceChildren(Object.assign(document.createElement("strong"), { textContent: title }), Object.assign(document.createElement("p"), { textContent: text }));
  };
  if (page === "fa-bidding") {
    const off = offseasonWindow(data);
    if (off) show(true, "Offseason free agency is on", `The ${off.season} season is over. In-season free agency is closed until ${offseasonUntilText(off)}; offseason signings go through bidding here.`);
    else show(false, "Not open yet", "Free agent bidding opens when the playoffs end (a Super Bowl winner is crowned) and runs until June 1. Until then, free agents sign through Front Office › Free Agency.");
  } else if (page === "undrafted-free-agents") {
    const year = currentLeagueYear();
    const order = draftOrderFor(data, year);
    const made = (data.draftHistory || []).filter((d) => d.year === year).length;
    const done = draftFinalized(data, year);
    document.querySelector("#udfa-body").hidden = !done;
    if (done) show(true, `The ${year} draft is finished`, `All ${order.length} picks are in. Undrafted free agents are open.`);
    else show(false, "Opens after the draft", order.length
      ? `The ${year} draft has ${made} of ${order.length} picks made. Undrafted free agents open once every pick is in.`
      : `Undrafted free agents open once the ${year} draft is finished (its order set in the Draft room and every pick made).`);
  }
})();

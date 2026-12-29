// Offseason › Free Agent Bidding: Madden-style "Free Agent Offers" screen. The pool is every player whose contract ends
// after the season being played (league-core.js expiringContracts), i.e. next league year's free agents.
// Bidding itself (placing, top bids, signings) is added once the league's process is set; this is the board.
(function () {
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  let data = null;
  try { data = readStoredOffice(); } catch { data = null; }
  data ||= emptyOfficeData();
  const money = (v) => (v === null || v === undefined ? "—" : Math.abs(v) >= 1e6 ? `${v < 0 ? "-" : ""}$${Number((Math.abs(v) / 1e6).toFixed(Math.abs(v) >= 1e8 ? 0 : 1))}M` : formatCurrency(v));

  const year = closingLeagueYear(data);
  const faYear = year + 1;
  const typeText = { ufa: "UFA", rfa: "RFA", erfa: "ERFA" };
  const pool = expiringContracts(data, year).map((e) => {
    const entry = seasonEntry(e.player, year) || {};
    return { ...e, pos: entry.position || e.player.position || "" };
  });
  const ovr = currentOveralls(data, pool.map((e) => e.player.id));
  pool.sort((a, b) => (ovr[b.player.id] ?? -1) - (ovr[a.player.id] ?? -1) || a.player.name.localeCompare(b.player.name));

  // My team: the signed-in member's; a commissioner (or this browser without a host) picks one.
  const me = typeof siteMe === "function" ? siteMe() : {};
  const teamKey = "nbnfl-fab-team";
  let myTeam = nflTeams.some((t) => t.id === me.teamId) ? me.teamId : null;
  const chooseTeam = !myTeam;
  if (chooseTeam) { try { myTeam = localStorage.getItem(teamKey) || null; } catch { /* none */ } }
  if (!nflTeams.some((t) => t.id === myTeam)) myTeam = nflTeams[0].id;

  // Fair offer: what the league pays rostered players at his position group with a similar overall (±3) this season,
  // by contract APY (else cap hit); years by age. An estimate until the bidding rules set one.
  const leagueRows = Object.entries(data.teams || {}).flatMap(([teamId, t]) => (t.roster || [])
    .filter((p) => isContractSeason(p, year) && !isPracticeSquad(seasonEntry(p, year)))
    .map((p) => ({ id: p.id, teamId, group: positionGroupFor(seasonEntry(p, year).position || p.position), apy: contractAav(playerContract(p)) || capHitFor(seasonEntry(p, year)) })));
  const leagueOvr = currentOveralls(data, leagueRows.map((r) => r.id));
  function fairOffer(e) {
    const o = ovr[e.player.id];
    const group = positionGroupFor(e.pos);
    const same = leagueRows.filter((r) => r.group === group && r.apy > 0 && leagueOvr[r.id] !== null && leagueOvr[r.id] !== undefined);
    let near = o === null || o === undefined ? [] : same.filter((r) => Math.abs(leagueOvr[r.id] - o) <= 3);
    if (near.length < 3 && o !== null && o !== undefined) near = same.filter((r) => Math.abs(leagueOvr[r.id] - o) <= 6);
    if (!near.length) return null;
    const apys = near.map((r) => r.apy).sort((a, b) => a - b);
    const apy = Math.round(apys[Math.floor(apys.length / 2)] / 1e5) * 1e5;
    const age = playerAge(e.player);
    const years = age === null ? 3 : age <= 25 ? 5 : age <= 27 ? 4 : age <= 29 ? 3 : age <= 31 ? 2 : 1;
    const total = apy * years;
    return { apy, years, bonus: Math.round(total * 0.45 / 1e5) * 1e5, total };
  }

  const photoOf = (player) => profilePhotoSrc(playerProfile(player));
  function portrait(player, className) {
    const wrap = el("div", className);
    const src = photoOf(player);
    const initials = () => { wrap.textContent = player.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join(""); wrap.classList.add("is-initials"); };
    if (src) {
      const img = document.createElement("img");
      img.src = src; img.alt = "";
      img.addEventListener("error", () => { img.remove(); initials(); }, { once: true });
      wrap.append(img);
    } else initials();
    return wrap;
  }
  const shortName = (name) => { const parts = name.split(/\s+/); return parts.length > 1 ? `${parts[0][0]}.${parts.slice(1).join(" ")}` : name; };

  // ---- Header and team ----
  function renderMe() {
    const box = document.querySelector("#fab-me");
    const room = seasonCapFigures(myTeam, faYear, data).remaining;
    const text = el("div", "fab-me-text");
    text.append(el("strong", "", me.name || teamName(myTeam)), el("span", "", `${me.role || "Front office"} · ${teamName(myTeam)} · ${faYear} cap room ${money(room)}`));
    const logo = el("img", "fab-me-logo");
    logo.src = themeLogoUrl(myTeam); logo.alt = "";
    logo.addEventListener("error", () => logo.remove(), { once: true });
    box.replaceChildren(text, logo);
    if (chooseTeam) {
      const sel = el("select", "fab-team-pick");
      sel.setAttribute("aria-label", "Team");
      sel.append(...nflTeams.map((t) => new Option(`${t.id} · ${teamName(t.id)}`, t.id)));
      sel.value = myTeam;
      sel.addEventListener("change", () => { myTeam = sel.value; try { localStorage.setItem(teamKey, myTeam); } catch { /* fine */ } renderAll(); });
      box.append(sel);
    }
  }
  // Bidding opens March 3 (league-core.js faBiddingStatus), once the playoffs are over; until then the board is a preview.
  const bidding = faBiddingStatus(data);
  function renderWindow() {
    const off = bidding.window;
    const p = document.querySelector("#fab-window");
    p.className = `fab-window ${bidding.open ? "is-open" : "is-closed"}`;
    p.textContent = bidding.open
      ? `Bidding is open. Offseason free agency runs until ${offseasonUntilText(off)}.`
      : off
        ? `The season is over. Bidding opens on ${dateLongText(bidding.opensOn)}; in-season free agency is closed until ${offseasonUntilText(off)}.`
        : `Preview: the ${faYear} free agent class. Bidding opens on ${dateLongText(bidding.opensOn)} (once the playoffs are over) and runs until June 1.`;
  }
  function renderFunds() {
    const figures = seasonCapFigures(myTeam, faYear, data);
    const signed = (data.teams[myTeam]?.roster || []).filter((p) => isContractSeason(p, faYear) && !isPracticeSquad(seasonEntry(p, faYear))).length;
    const box = document.querySelector("#fab-funds");
    const cell = (label, value, tone = "") => { const d = el("div", `fab-fund ${tone}`.trim()); d.append(el("span", "", label), el("strong", "", value)); return d; };
    box.replaceChildren(cell(`${faYear} cap room`, money(figures.remaining), figures.remaining !== null && figures.remaining < 0 ? "is-negative" : ""), cell(`Under contract ${faYear}`, String(signed)));
  }

  // ---- Player list ----
  const filterSel = document.querySelector("#fab-filter");
  const search = document.querySelector("#fab-search");
  const groups = [...new Set(pool.map((e) => positionGroupFor(e.pos)))];
  filterSel.append(new Option("Top 100", "top"), new Option(`All (${pool.length})`, "all"),
    ...rosterPositionGroups.filter(([k]) => groups.includes(k)).map(([k, label]) => new Option(label, k)));
  let selectedId = pool[0]?.player.id || null;
  function shownPlayers() {
    const q = search.value.trim().toLowerCase();
    let list = pool.filter((e) => !q || e.player.name.toLowerCase().includes(q));
    if (filterSel.value === "top") list = list.slice(0, 100);
    else if (filterSel.value !== "all") list = list.filter((e) => positionGroupFor(e.pos) === filterSel.value);
    return list;
  }
  function renderList() {
    const list = shownPlayers();
    const box = document.querySelector("#fab-list");
    if (!list.some((e) => e.player.id === selectedId)) selectedId = list[0]?.player.id || null;
    box.replaceChildren(...list.map((e) => {
      const b = el("button", `fab-card${e.player.id === selectedId ? " is-selected" : ""}`);
      b.type = "button";
      b.setAttribute("role", "option");
      b.setAttribute("aria-selected", String(e.player.id === selectedId));
      const icon = el("span", "fab-card-icon", "$");
      const main = el("span", "fab-card-main");
      main.append(el("strong", "", shortName(e.player.name)), el("small", "", `${e.pos || "?"} Overall ${ovr[e.player.id] ?? "—"}`));
      const side = el("span", "fab-card-side");
      side.append(el("span", `fab-type is-${e.status}`, typeText[e.status] || ""), el("small", "", "Bids 0"));
      b.append(icon, main, side);
      b.addEventListener("click", () => { selectedId = e.player.id; renderList(); renderDetail(); });
      return b;
    }));
    if (!list.length) box.append(el("p", "fab-none", pool.length ? "No players match." : `No contracts end after ${year}.`));
    box.querySelector(".is-selected")?.scrollIntoView({ block: "nearest" });
  }

  // ---- Detail ----
  function depthRows(e) {
    const pos = String(e.pos || "").toUpperCase();
    const chart = data.depthCharts?.[myTeam]?.slots?.[pos] || [];
    const roster = data.teams[myTeam]?.roster || [];
    const onTeam = (id) => roster.find((p) => p.id === id && isContractSeason(p, faYear));
    let players = chart.map(onTeam).filter(Boolean);
    if (!players.length) {
      const group = positionGroupFor(pos);
      const same = roster.filter((p) => isContractSeason(p, faYear) && !isPracticeSquad(seasonEntry(p, faYear)) && positionGroupFor(seasonEntry(p, faYear).position || p.position) === group);
      const o = currentOveralls(data, same.map((p) => p.id));
      players = same.sort((a, b) => (o[b.id] ?? -1) - (o[a.id] ?? -1));
    }
    return players.slice(0, 2);
  }
  const grade = (avg) => (avg === null ? "—" : avg >= 90 ? "A" : avg >= 86 ? "A-" : avg >= 83 ? "B+" : avg >= 80 ? "B" : avg >= 77 ? "C+" : avg >= 73 ? "C" : avg >= 68 ? "D" : "F");
  function renderDetail() {
    const box = document.querySelector("#fab-detail");
    const e = pool.find((x) => x.player.id === selectedId);
    if (!e) { box.replaceChildren(el("p", "fab-none", "Pick a player.")); return; }
    const { player } = e;
    const profile = playerProfile(player);
    const o = ovr[player.id];
    const head = el("div", "fab-head");
    head.append(portrait(player, "fab-photo"));
    const who = el("div", "fab-who");
    const parts = player.name.split(/\s+/);
    const nameEl = el("a", "fab-name");
    nameEl.href = profileUrl(player.id);
    nameEl.append(el("span", "fab-first", parts.length > 1 ? parts[0] : ""), el("span", "fab-last", parts.length > 1 ? parts.slice(1).join(" ") : player.name));
    const age = playerAge(player);
    const facts = [age !== null ? `Age ${age}` : "", profile.height ? `Height ${profile.height}` : "", profile.weight ? `Weight ${profile.weight} lbs` : "",
      e.accrued !== null && e.accrued !== undefined ? `${e.accrued} accrued season${e.accrued === 1 ? "" : "s"}` : ""].filter(Boolean);
    who.append(el("span", "fab-pos", `${e.pos || "?"} · ${typeText[e.status] || ""} · from ${e.teamId}`), nameEl, el("span", "fab-facts", facts.join("  |  ")));
    const ring = el("div", "fab-ovr");
    ring.style.setProperty("--ovr", String(o ?? 0));
    ring.append(el("strong", "", o === null || o === undefined ? "—" : String(o)), el("small", "", "OVR"));
    head.append(who, ring);

    // Your bid / fair offer
    const bidRow = el("div", "fab-row");
    const bid = el("section", "fab-block");
    bid.append(el("h3", "fab-h", "Your bid"));
    const btn = el("button", "button button-lime fab-bid", "Place bid");
    btn.type = "button";
    btn.disabled = true; // no bid can be placed before faBiddingStatus(data).open (March 3)
    bid.append(btn, el("p", "fab-sub", bidding.open ? "Bidding goes live once the bidding rules are set up." : `Bidding opens on ${dateLongText(bidding.opensOn)}.`));
    const fair = el("section", "fab-block");
    fair.append(el("h3", "fab-h", "Fair offer"));
    const f = fairOffer(e);
    const fairRow = el("div", "fab-fair");
    const fc = (big, small) => { const d = el("div", "fab-fair-cell"); d.append(el("strong", "", big), el("small", "", small)); return d; };
    if (f) fairRow.append(fc(money(f.apy), `over ${f.years} year${f.years === 1 ? "" : "s"}`), fc(money(f.bonus), "Bonus"), fc(money(f.total), "Total"));
    else fairRow.append(el("p", "fab-sub", "Not enough league contracts at his position and overall to estimate."));
    fair.append(fairRow);
    if (f) fair.append(el("p", "fab-sub", "Estimate: what the league pays players at his position within a few overall points."));
    bidRow.append(bid, fair);

    // Your depth chart / top bids
    const lowRow = el("div", "fab-row");
    const depth = el("section", "fab-block");
    const rows = depthRows(e);
    const dOvr = currentOveralls(data, rows.map((p) => p.id));
    const vals = rows.map((p) => dOvr[p.id]).filter((v) => v !== null && v !== undefined);
    const h = el("h3", "fab-h");
    h.append(`Your depth chart — ${e.pos || "?"} `, el("span", "fab-grade", grade(vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null)));
    depth.append(h);
    if (!rows.length) depth.append(el("p", "fab-sub", `No ${e.pos || "players at that position"} under contract for ${faYear}.`));
    for (const p of rows) {
      const card = el("div", "fab-depth");
      card.append(portrait(p, "fab-depth-photo"));
      const info = el("div", "fab-depth-info");
      const a = el("a", "", p.name);
      a.href = profileUrl(p.id);
      const pa = playerAge(p);
      info.append(el("small", "", seasonEntry(p, faYear).position || p.position || ""), a, el("small", "", `${pa !== null ? `Age ${pa}  |  ` : ""}OVR ${dOvr[p.id] ?? "—"}`));
      const c = playerContract(p);
      const left = p.activeSeasons.filter((y) => y >= faYear && isContractSeason(p, y)).length;
      const contract = el("div", "fab-depth-contract");
      contract.append(el("small", "", "Contract"), el("strong", "", money(contractAav(c) ?? capHitFor(seasonEntry(p, faYear)))), el("small", "", `${left} year${left === 1 ? "" : "s"} left`));
      card.append(info, contract);
      depth.append(card);
    }
    const top = el("section", "fab-block fab-topbids");
    top.append(el("h3", "fab-h", "Top bids"), el("p", "fab-nobids", "No bids have been made for this player."));
    lowRow.append(depth, top);
    box.replaceChildren(head, bidRow, lowRow);
  }

  // ---- Tabs ----
  const otherText = {
    negotiations: "Your open bids will show here once bidding is live.",
    signings: "Players you sign in offseason free agency will show here.",
    league: "Every offseason free agent signing around the league will show here."
  };
  document.querySelectorAll("[data-fab-tab]").forEach((tab) => tab.addEventListener("click", () => {
    const which = tab.dataset.fabTab;
    document.querySelectorAll("[data-fab-tab]").forEach((t) => { const on = t === tab; t.classList.toggle("is-active", on); t.setAttribute("aria-selected", String(on)); });
    document.querySelector("#fab-board").hidden = which !== "available";
    const other = document.querySelector("#fab-other");
    other.hidden = which === "available";
    other.textContent = otherText[which] || "";
  }));

  filterSel.addEventListener("change", () => { renderList(); renderDetail(); });
  search.addEventListener("input", () => { renderList(); renderDetail(); });
  function renderAll() { renderMe(); renderWindow(); renderFunds(); renderList(); renderDetail(); }
  renderAll();
})();

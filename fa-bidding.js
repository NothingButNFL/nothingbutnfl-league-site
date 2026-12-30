// Offseason › Free Agent Bidding: Madden-style "Free Agent Offers" board with offer points (rules in league-core.js:
// faBidPool, faFairOffer, faBidPoints, placeFaBid, faBidClock, faLotteryDraw, runFaLottery). Bidding opens March 3
// (faBiddingStatus), or now during a commissioner's test run.
(function () {
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const money = (v) => (v === null || v === undefined ? "—" : Math.abs(v) >= 1e6 ? `${v < 0 ? "-" : ""}$${Number((Math.abs(v) / 1e6).toFixed(Math.abs(v) >= 1e8 ? 0 : 2))}M` : formatCurrency(v));
  const typeText = { ufa: "UFA", rfa: "RFA", erfa: "ERFA" };
  const nth = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th")}`;
  const shortName = (name) => { const parts = name.split(/\s+/); return parts.length > 1 ? `${parts[0][0]}.${parts.slice(1).join(" ")}` : name; };

  let data, faYear, lastYear, pool, ovr, bidding;
  function load() {
    try { data = readStoredOffice(); } catch { data = null; }
    data ||= emptyOfficeData();
    bidding = faBiddingStatus(data);
    faYear = faBidYear(data);
    lastYear = faYear - 1;
    pool = faBidPool(data, faYear).map((x) => ({ ...x, season: lastYear }));
    ovr = currentOveralls(data, pool.map((e) => e.player.id));
    pool.sort((a, b) => (ovr[b.player.id] ?? -1) - (ovr[a.player.id] ?? -1) || a.player.name.localeCompare(b.player.name));
  }
  load();

  // My team: the signed-in member's; a commissioner (or this browser without a host) picks one.
  const me = typeof siteMe === "function" ? siteMe() : {};
  const teamKey = "nbnfl-fab-team";
  let myTeam = nflTeams.some((t) => t.id === me.teamId) ? me.teamId : null;
  const isCommish = typeof siteIsCommissioner === "function" && siteIsCommissioner();
  // Commissioners can bid as any team (handy for a test run).
  const chooseTeam = !myTeam || isCommish;
  if (chooseTeam) { try { myTeam = localStorage.getItem(teamKey) || myTeam; } catch { /* none */ } }
  if (!nflTeams.some((t) => t.id === myTeam)) myTeam = nflTeams[0].id;
  const mayEdit = () => (typeof siteMayEditPage !== "function" || siteMayEditPage()) && (typeof siteCanManageTeam !== "function" || siteCanManageTeam(myTeam));

  function save(okText, msgEl) {
    try {
      writeStoredOffice(data);
      if (msgEl) { msgEl.textContent = okText; msgEl.className = "fab-msg is-ok"; }
      return true;
    } catch (error) {
      if (msgEl) { msgEl.textContent = `Could not save: ${error.message}.`; msgEl.className = "fab-msg is-error"; }
      load();
      return false;
    }
  }

  const fairCache = new Map();
  const factorCache = new Map();
  const factorsFor = (e) => { const k = `${myTeam}|${e.key}`; if (!factorCache.has(k)) factorCache.set(k, faMotivationFactors(data, e, myTeam)); return factorCache.get(k); };
  const gradeClass = (g) => `is-${g[0].toLowerCase()}`;
  const pctText = (v) => `${v > 0 ? "+" : ""}${Math.round(v * 1000) / 10}%`;
  function gradeBadges(factors, className = "fab-grades") {
    const wrap = el("span", className);
    for (const f of factors) {
      const b = el("span", `fab-gbadge ${gradeClass(f.grade)}`);
      b.append(el("small", "", f.short), el("b", "", f.grade));
      b.title = `${f.label}: ${f.grade} (${pctText(f.pct)}) · ${f.why}`;
      wrap.append(b);
    }
    return wrap;
  }
  const fairFor = (e) => { if (!fairCache.has(e.key)) fairCache.set(e.key, faFairOffer(data, e, ovr)); return fairCache.get(e.key); };

  function portrait(player, className) {
    const wrap = el("div", className);
    const src = profilePhotoSrc(playerProfile(player));
    const initials = () => { wrap.textContent = player.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join(""); wrap.classList.add("is-initials"); };
    if (src) {
      const img = document.createElement("img");
      img.src = src; img.alt = "";
      img.addEventListener("error", () => { img.remove(); initials(); }, { once: true });
      wrap.append(img);
    } else initials();
    return wrap;
  }

  // ---- Header ----
  function renderMe() {
    const box = document.querySelector("#fab-me");
    const room = faBidCapRoom(data, myTeam, faYear);
    const text = el("div", "fab-me-text");
    text.append(el("strong", "", me.name || teamName(myTeam)), el("span", "", `${me.role || "Front office"} · ${teamName(myTeam)} · ${faYear} Top 51 cap room ${money(room)}`));
    const logo = el("img", "fab-me-logo");
    logo.src = themeLogoUrl(myTeam); logo.alt = "";
    logo.addEventListener("error", () => logo.remove(), { once: true });
    box.replaceChildren(text, logo);
    if (chooseTeam) {
      const sel = el("select", "fab-team-pick");
      sel.setAttribute("aria-label", "Team");
      sel.append(...nflTeams.map((t) => new Option(`${t.id} · ${teamName(t.id)}`, t.id)));
      sel.value = myTeam;
      sel.addEventListener("change", () => { myTeam = sel.value; try { localStorage.setItem(teamKey, myTeam); } catch { /* fine */ } factorCache.clear(); renderAll(); });
      box.append(sel);
    }
  }
  function renderWindow() {
    const off = bidding.window;
    const p = document.querySelector("#fab-window");
    p.className = `fab-window ${bidding.open ? "is-open" : "is-closed"}`;
    const lotteryText = faLotteryOn(data) ? `the top ${faLotteryTeams} bids go into a lottery (${faLotteryBalls} balls, by points)` : "the top bid wins (lottery drawings are off)";
    p.replaceChildren(bidding.test
      ? `Test run: bidding is open now for testing. Bids are marked as test bids and nothing signs. A player's bidding closes after ${faBidQuietHours} hours without a new bid; then ${lotteryText}.`
      : bidding.open
        ? `Bidding is open until ${offseasonUntilText(off)}. A player's bidding closes after ${faBidQuietHours} hours without a new bid; then ${lotteryText}.`
        : off
          ? `The season is over. Bidding opens on ${dateLongText(bidding.opensOn)}; in-season free agency is closed until ${offseasonUntilText(off)}.`
          : `Preview: the ${faYear} free agent class. Bidding opens on ${dateLongText(bidding.opensOn)} (once the playoffs are over) and runs until June 1.`);
    document.querySelector("#fab-admin")?.remove();
    if (!isCommish) return;
    const box = el("div", "fab-admin");
    box.id = "fab-admin";
    const msg = el("span", "fab-msg");
    const check = (label, on, title, change) => {
      const l = el("label", "fab-check"); const c = el("input"); c.type = "checkbox"; c.checked = on;
      c.addEventListener("change", () => change(c.checked, c)); l.title = title; l.append(c, ` ${label}`); return l;
    };
    const setSetting = (patch, text) => {
      const next = { ...faBidSettings(data), ...patch };
      for (const [k, v] of Object.entries(next)) if (v === false || v === undefined) delete next[k];
      data.faBidSettings = next;
      if (save(text, msg)) { load(); renderAll(); showFlash(text); }
    };
    box.append(el("strong", "", "Commissioner"),
      check("Test run", bidding.test, "Opens bidding now so you can test it. Bids are marked as test bids and nothing signs; clear the test run when you're done.", async (on, c) => {
        if (on && !(await confirmAction("Start a test run? Bidding opens now for every team. Test bids and lottery results are saved like real ones but nobody signs, and Clear test run removes them all.", { confirmLabel: "Start test run" }))) { c.checked = false; return; }
        setSetting({ test: on }, on ? "Test run started: bidding is open." : "Test run stopped (test bids are kept until you clear them).");
      }),
      check("Lottery drawings", faLotteryOn(data), `On: when a player's bidding closes, the top ${faLotteryTeams} bids get lottery balls by points and an admin draws the winner. Off (free-for-all): the top bid wins.`,
        (on) => setSetting({ lotteryOff: !on }, on ? "Lottery drawings are on." : "Lottery drawings are off: the top bid wins when bidding closes.")));
    const tests = (data.faBids || []).filter((b) => b.test).length;
    if (tests || (data.faLotteries || []).some((l) => l.test)) {
      const clear = el("button", "workspace-button", `Clear test run (${tests} test bid${tests === 1 ? "" : "s"})`);
      clear.type = "button";
      clear.addEventListener("click", async () => {
        if (!(await confirmAction("Clear the test run? Every test bid and test lottery result is deleted, and bidding goes back to its real dates.", { confirmLabel: "Clear test run", danger: true }))) return;
        const n = clearFaBidTest(data);
        if (save(`Test run cleared (${n} test bids removed).`, msg)) { load(); renderAll(); showFlash(`Test run cleared (${n} test bids removed).`); }
      });
      box.append(clear);
    }
    const waiting = faClosedKeys(data, faYear).length;
    if (waiting) box.append(el("span", "fab-admin-note", `${waiting} player${waiting === 1 ? "" : "s"} closed and waiting for ${faLotteryOn(data) ? "a lottery drawing" : "the award"}.`));
    box.append(msg);
    p.after(box);
  }
  function showFlash(text) {
    const p = document.querySelector("#fab-window");
    const m = el("p", "fab-msg is-ok fab-flash", text);
    p.after(m);
    setTimeout(() => m.remove(), 15000);
  }
  function renderFunds() {
    const room = faBidCapRoom(data, myTeam, faYear);
    const signed = (data.teams[myTeam]?.roster || []).filter((p) => isContractSeason(p, faYear) && !isPracticeSquad(seasonEntry(p, faYear))).length;
    const box = document.querySelector("#fab-funds");
    const cell = (label, value, tone = "") => { const d = el("div", `fab-fund ${tone}`.trim()); d.append(el("span", "", label), el("strong", "", value)); return d; };
    box.replaceChildren(cell(`${faYear} cap room (Top 51)`, money(room), room !== null && room < 0 ? "is-negative" : ""), cell(`Under contract ${faYear}`, String(signed)));
    box.title = "Offseason (Top 51) cap room: only your 51 largest cap hits count, plus dead money. It's after the first-year cap hits of your open bids.";
  }

  // ---- Player list ----
  const filterSel = document.querySelector("#fab-filter");
  const search = document.querySelector("#fab-search");
  function fillFilter() {
    const keep = filterSel.value;
    const count = (g) => pool.filter((e) => faStarterGroupFor(e.pos)?.[0] === g).length;
    filterSel.replaceChildren(new Option("Top 100", "top"), new Option(`All (${pool.length})`, "all"),
      ...faStarterGroups.map(([g]) => new Option(`${g} (${count(g)})`, g)));
    if ([...filterSel.options].some((o) => o.value === keep)) filterSel.value = keep;
  }
  let selectedKey = null;
  function shownPlayers() {
    const q = search.value.trim().toLowerCase();
    let list = pool.filter((e) => !q || e.player.name.toLowerCase().includes(q));
    if (filterSel.value === "top") list = list.slice(0, 100);
    else if (filterSel.value !== "all") list = list.filter((e) => faStarterGroupFor(e.pos)?.[0] === filterSel.value);
    return list;
  }
  function renderList() {
    const list = shownPlayers();
    const box = document.querySelector("#fab-list");
    if (!list.some((e) => e.key === selectedKey)) selectedKey = list[0]?.key || null;
    box.replaceChildren(...list.map((e) => {
      const bids = faBidsOn(data, e.key, faYear);
      const mineAt = bids.findIndex((b) => b.teamId === myTeam);
      const b = el("button", `fab-card${e.key === selectedKey ? " is-selected" : ""}`);
      b.type = "button";
      b.setAttribute("role", "option");
      b.setAttribute("aria-selected", String(e.key === selectedKey));
      const main = el("span", "fab-card-main");
      main.append(el("strong", "", e.player.name), el("small", "", `${e.pos || "?"} Overall ${ovr[e.player.id] ?? "—"}${faIsVeteran(e) ? " · 32+" : ""}`), gradeBadges(factorsFor(e)));
      const side = el("span", "fab-card-side");
      const tags = el("span", "fab-card-tags");
      const clock = faBidClock(data, e.key, faYear);
      if (clock?.closed) tags.append(el("span", "fab-type is-closed", faLotteryOn(data) ? "LOTTERY" : "CLOSED"));
      else if (clock) { const tm = el("span", "fab-type is-timer", ""); tm.dataset.closes = clock.closesAt; tm.dataset.fmt = "short"; tm.title = "Bidding closes when this runs out (it restarts on every new bid)."; tags.append(tm); }
      if (mineAt === 0) tags.append(el("span", "fab-type is-top", "TOP BID"));
      else if (mineAt > 0) tags.append(el("span", "fab-type is-outbid", "OUTBID"));
      tags.append(el("span", `fab-type is-${e.status}`, typeText[e.status] || ""));
      side.append(tags, el("small", "", `Bids ${bids.length}`));
      b.append(el("span", "fab-card-icon", "$"), main, side);
      b.addEventListener("click", () => { selectedKey = e.key; renderList(); renderDetail(); tickTimers(); });
      return b;
    }));
    if (!list.length) box.append(el("p", "fab-none", pool.length ? "No players match." : `No free agents for ${faYear} yet.`));
    box.querySelector(".is-selected")?.scrollIntoView({ block: "nearest" });
  }

  // ---- Detail ----
  // The bidding team's players in his starter group (faStarterGroups: EDGE is only edge rushers, not DL), best first,
  // as many as the group starts. Unknown positions fall back to the depth chart, then the broad position group.
  function depthRows(e) {
    const pos = String(e.pos || "").toUpperCase();
    const roster = (data.teams[myTeam]?.roster || []).filter((p) => p.id !== e.player.id && isContractSeason(p, faYear) && !isPracticeSquad(seasonEntry(p, faYear)));
    const posOf = (p) => String(seasonEntry(p, faYear).position || p.position || "").toUpperCase();
    const byOvr = (list) => { const o = currentOveralls(data, list.map((p) => p.id)); return list.sort((a, b) => (o[b.id] ?? -1) - (o[a.id] ?? -1)); };
    const group = faStarterGroupFor(pos);
    if (group) return byOvr(roster.filter((p) => group[2].includes(posOf(p)))).slice(0, Math.max(group[1], 1));
    const chart = (data.depthCharts?.[myTeam]?.slots?.[pos] || []).map((id) => roster.find((p) => p.id === id)).filter(Boolean);
    if (chart.length) return chart.slice(0, 2);
    return byOvr(roster.filter((p) => positionGroupFor(posOf(p)) === positionGroupFor(pos))).slice(0, 2);
  }
  const grade = (avg) => (avg === null ? "—" : avg >= 90 ? "A" : avg >= 86 ? "A-" : avg >= 83 ? "B+" : avg >= 80 ? "B" : avg >= 77 ? "C+" : avg >= 73 ? "C" : avg >= 68 ? "D" : "F");
  // The bid form is the league's Contract Offer Template (contract-editor.js), starting in the free agency league year.
  const editorBox = el("div", "fab-contract");
  const editor = createContractEditor(editorBox, { getData: () => data, startYear: () => faYear, title: "Contract Offer" });
  let bidOpen = true; // kept while the board redraws
  function bidBlock(e, fair) {
    const block = el("details", "fab-block fab-bid-block");
    block.open = bidOpen;
    block.addEventListener("toggle", () => { bidOpen = block.open; });
    const summary = el("summary", "fab-bid-summary");
    const sumPts = el("span", "fab-bid-summary-pts");
    summary.append(el("h3", "fab-h", "Your bid"), sumPts);
    block.append(summary);
    const mine = faBidsOn(data, e.key, faYear).find((b) => b.teamId === myTeam);
    const closed = Boolean(faBidClock(data, e.key, faYear)?.closed);
    const canBid = bidding.open && mayEdit() && !closed;
    editor.reset(e.player);
    if (mine?.yearsDetail) editor.load({ years: mine.years, voidYears: mine.voidYears || 0, signingBonus: mine.bonus, yearsDetail: mine.yearsDetail });
    else if (mine) editor.load({ years: mine.years, signingBonus: mine.bonus, totalValue: mine.salary * mine.years + mine.bonus });
    else if (fair) editor.load({ years: fair.years, signingBonus: fair.bonus, totalValue: fair.total });
    // Promises (up to 3): win games, a playoff round, games played, a stat milestone, no better player, or custom.
    let promises = (mine?.promises || []).map((t) => ({ ...t }));
    const promBox = el("div", "fab-promises");
    const renderPromises = () => {
      const head = el("div", "fab-promises-head");
      head.append(el("strong", "", "Promises"), el("span", "fab-sub", ` optional, up to ${promiseMax}. Each adds +${Math.round(promiseBidBonus * 100)}% (times your trust, ${teamTrust(data, myTeam).trust}%). Break one and your trust drops ${promiseBrokenCost}%.`));
      const rows = promises.map((t, i) => {
        const row = el("div", "fab-promise-row");
        const type = el("select");
        type.append(...Object.entries(promiseTypes).map(([k, v]) => new Option(v.label, k)));
        type.value = t.type;
        type.addEventListener("change", () => { promises[i] = { type: type.value, ...(promiseTypes[type.value].needs === "target" || type.value === "milestone" ? { target: type.value === "wins" ? 10 : type.value === "games" ? 14 : 1000 } : {}), ...(type.value === "round" ? { round: "playoffs" } : {}), ...(type.value === "milestone" ? { stat: "rushYds" } : {}) }; renderPromises(); update(); });
        row.append(type);
        const need = promiseTypes[t.type].needs;
        if (need === "target" || need === "stat") {
          const n = el("input"); n.type = "number"; n.min = "1"; n.max = need === "stat" ? "9999" : "22"; n.value = t.target ?? ""; n.setAttribute("aria-label", "Number");
          n.addEventListener("input", () => { promises[i].target = n.value === "" ? "" : Number(n.value); update(); });
          row.append(n);
        }
        if (need === "stat") {
          const st = el("select"); st.append(...Object.entries(promiseStats).map(([k, v]) => new Option(v, k))); st.value = t.stat || "rushYds";
          st.addEventListener("change", () => { promises[i].stat = st.value; update(); });
          row.append(st);
        }
        if (need === "round") {
          const r = el("select"); r.append(...Object.entries(promiseRounds).map(([k, v]) => new Option(v[1], k))); r.value = t.round || "playoffs";
          r.addEventListener("change", () => { promises[i].round = r.value; update(); });
          row.append(r);
        }
        if (need === "text") {
          const tx = el("input"); tx.type = "text"; tx.maxLength = 160; tx.placeholder = "e.g. Starts at slot WR all season"; tx.value = t.text || "";
          tx.addEventListener("input", () => { promises[i].text = tx.value; update(); });
          row.append(tx);
        }
        const rm = el("button", "workspace-button", "Remove"); rm.type = "button";
        rm.addEventListener("click", () => { promises.splice(i, 1); renderPromises(); update(); });
        row.append(rm);
        return row;
      });
      const add = el("button", "workspace-button", "+ Add a promise"); add.type = "button";
      add.disabled = promises.length >= promiseMax;
      add.addEventListener("click", () => { promises.push({ type: "wins", target: 10 }); renderPromises(); update(); });
      promBox.replaceChildren(head, ...rows, add);
      promBox.inert = !canBid;
    };
    editorBox.inert = !canBid;
    editorBox.classList.toggle("is-locked", !canBid);
    const live = el("div", "fab-points");
    const msg = el("p", "fab-msg");
    const update = () => {
      const terms = editor.peek();
      const pts = faBidPoints(data, e, myTeam, { ...terms, bonus: terms.signingBonus, promises }, fair, factorsFor(e));
      const room = faBidCapRoom(data, myTeam, faYear, e.key);
      const hit = editor.firstYearCapHit();
      const big = el("div", "fab-points-big");
      big.append(el("strong", "", String(pts.total)), el("small", "", "Offer points"));
      const parts = el("div", "fab-points-parts");
      parts.append(el("span", "", `APY ${pts.salary}`), el("span", "", `Bonus ${pts.bonus}`), el("span", pts.length < 0 ? "is-minus" : "", `Length ${pts.length > 0 ? "+" : ""}${pts.length}`),
        ...(pts.promisePct ? [el("span", "", `Promises +${Math.round(pts.promisePct * 1000) / 10}%`)] : []), el("span", "fab-factor", `Contract ${pts.contract} × ${pts.factor}`));
      const whyList = el("ul", "fab-why");
      for (const f of pts.factors) {
        const li = el("li");
        li.append(el("span", `fab-gbadge ${gradeClass(f.grade)}`, f.grade), ` ${f.label} ${pctText(f.pct)}: ${f.why}`);
        whyList.append(li);
      }
      const over = room !== null && hit > room;
      const cap = el("p", `fab-sub${over ? " is-error" : ""}`, `${faYear} cap hit ${money(hit)} · Top 51 cap room for it ${money(room)}${terms.years > faBidMaxYears ? ` · bids are ${faBidMaxYears} years at most` : ""}`);
      const low = fair && pts.apy < pts.minApy;
      const floor = fair ? el("p", `fab-sub${low ? " is-error" : ""}`, low ? `Too low: this averages ${money(pts.apy)} a year. He won't sign for less than ${money(pts.minApy)} a year.` : `Averages ${money(pts.apy)} a year (his minimum is ${money(pts.minApy)}).`) : null;
      live.replaceChildren(big, parts, whyList, ...(floor ? [floor] : []), cap);
      place.disabled = !canBid || Boolean(low);
      sumPts.textContent = `${mine ? "Your bid" : "Offer"}: ${pts.total} pts`;
    };
    editorBox.addEventListener("contractchange", update);
    editorBox.addEventListener("input", update);
    const actions = el("div", "fab-actions");
    const place = el("button", "button button-lime fab-bid", mine ? "Update bid" : "Place bid");
    place.type = "button";
    place.disabled = !canBid;
    actions.append(place);
    if (mine && canBid) {
      const withdraw = el("button", "workspace-button", "Withdraw");
      withdraw.type = "button";
      withdraw.addEventListener("click", async () => {
        if (!(await confirmAction(`Withdraw your bid on ${e.player.name}?`, { confirmLabel: "Withdraw", danger: true }))) return;
        const r = withdrawFaBid(data, myTeam, e.key, faYear);
        if (r.error) { msg.textContent = r.error; msg.className = "fab-msg is-error"; return; }
        if (save("Bid withdrawn.", msg)) renderAll(`Bid on ${e.player.name} withdrawn.`);
      });
      actions.append(withdraw);
    }
    place.addEventListener("click", () => {
      if (!canBid) return;
      if (typeof siteCanManageTeam === "function" && !siteCanManageTeam(myTeam)) { msg.textContent = `You can only bid for your own team.`; msg.className = "fab-msg is-error"; return; }
      const terms = editor.read();
      if (terms.error) { msg.textContent = terms.error; msg.className = "fab-msg is-error"; return; }
      if (terms.years > faBidMaxYears) { msg.textContent = `Bids are ${faBidMaxYears} years at most.`; msg.className = "fab-msg is-error"; return; }
      const bad = promises.map(promiseTermsProblem).find(Boolean);
      if (bad) { msg.textContent = `Promise: ${bad}`; msg.className = "fab-msg is-error"; return; }
      const r = placeFaBid(data, myTeam, e.key, { ...terms, promises: promises.map(cleanPromiseTerms) }, me.name || "");
      if (r.error) { msg.textContent = r.error; msg.className = "fab-msg is-error"; return; }
      if (save("Saved.", msg)) renderAll(`${r.updated ? "Bid updated" : "Bid placed"} on ${e.player.name}: ${r.bid.points} points.`);
    });
    renderPromises();
    block.append(editorBox, promBox, live, actions, msg);
    update();
    if (closed) block.append(el("p", "fab-sub", `Bidding on him has closed (${faBidQuietHours} hours without a new bid).`));
    else if (!bidding.open) block.append(el("p", "fab-sub", `Bidding opens on ${dateLongText(bidding.opensOn)}.`));
    else if (!mayEdit()) block.append(el("p", "fab-sub", `Only the ${teamName(myTeam)}' front office can bid for them.`));
    return block;
  }

  function renderDetail(flash = "") {
    const box = document.querySelector("#fab-detail");
    const e = pool.find((x) => x.key === selectedKey);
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
    const motives = el("div", "fab-motives");
    motives.append(el("span", "fab-motives-label", `${faIsVeteran(e) ? `Veteran (${faVeteranAge}+) priorities` : "Priorities"} for the ${myTeam}`));
    for (const f of factorsFor(e)) {
      const m = el("span", `fab-motive ${gradeClass(f.grade)}`);
      m.append(el("b", "", f.grade), ` ${f.short || f.label}`);
      m.title = `${f.label}: ${f.grade} (${pctText(f.pct)}) · ${f.why}`;
      m.setAttribute("aria-label", m.title);
      motives.append(m);
    }
    who.append(el("span", "fab-pos", `${e.pos || "?"} · ${typeText[e.status] || ""} · last with ${e.teamId}`), nameEl, el("span", "fab-facts", facts.join("  |  ")), motives);
    const headClock = faBidClock(data, e.key, faYear);
    if (headClock) {
      const c = el("span", `fab-head-clock${headClock.closed ? " is-closed" : ""}`);
      if (headClock.closed) c.textContent = faLotteryOn(data) ? "Bidding closed · waiting for the lottery" : "Bidding closed · waiting for the award";
      else { const left = el("b"); left.dataset.closes = headClock.closesAt; c.append("Bidding closes in ", left); }
      who.append(c);
    }
    const ring = el("div", "fab-ovr");
    ring.style.setProperty("--ovr", String(o ?? 0));
    ring.append(el("strong", "", o === null || o === undefined ? "—" : String(o)), el("small", "", "OVR"));
    head.append(who, ring);

    const fair = fairFor(e);
    const bidRow = el("div", "fab-row");
    const fairBlock = el("section", "fab-block");
    fairBlock.append(el("h3", "fab-h", "Fair offer"));
    const fairRow = el("div", "fab-fair");
    const fc = (big, small) => { const d = el("div", "fab-fair-cell"); d.append(el("strong", "", big), el("small", "", small)); return d; };
    if (fair) fairRow.append(fc(money(fair.apy), `over ${fair.years} year${fair.years === 1 ? "" : "s"}`), fc(money(fair.bonus), "Bonus"), fc(money(fair.total), "Total"));
    else fairRow.append(el("p", "fab-sub", "Not enough league contracts at his position to estimate."));
    fairBlock.append(fairRow, ...(fair?.rank ? [el("p", "fab-sub", `${nth(fair.rank)} of ${fair.of} ${fair.group}s by overall${age !== null ? `, age ${age}` : ""}: paid like the ${nth(fair.payRank)}-highest ${fair.group} contract.`)] : []), el("p", "fab-sub", `Points: contract (yearly pay counts, not the total: 25 at his fair APY, more for more; signing bonus up to 12 at the fair bonus; +10 at the length he wants, −4 a year off it; he won't take less than 75% of his fair APY) × his priorities after money, graded for your team, in order: ${faPriorityText(faIsVeteran(e)).join(", ")}. The most points wins when bidding closes.`));
    bidRow.append(fairBlock);

    const lowRow = el("div", "fab-row");
    const depth = el("section", "fab-block");
    const rows = depthRows(e);
    const dOvr = currentOveralls(data, rows.map((p) => p.id));
    const vals = rows.map((p) => dOvr[p.id]).filter((v) => v !== null && v !== undefined);
    const h = el("h3", "fab-h");
    h.append(`Your depth chart — ${faStarterGroupFor(e.pos)?.[0] || e.pos || "?"} `, el("span", "fab-grade", grade(vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null)));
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
      const left = p.activeSeasons.filter((y) => y >= faYear && isContractSeason(p, y)).length;
      const contract = el("div", "fab-depth-contract");
      contract.append(el("small", "", "Contract"), el("strong", "", money(contractAav(playerContract(p)) ?? capHitFor(seasonEntry(p, faYear)))), el("small", "", `${left} year${left === 1 ? "" : "s"} left`));
      card.append(info, contract);
      depth.append(card);
    }

    const top = el("section", "fab-block fab-topbids");
    top.append(el("h3", "fab-h", "Top bids"));
    const bids = faBidsOn(data, e.key, faYear);
    if (!bids.length) top.append(el("p", "fab-nobids", "No bids have been made for this player."));
    else {
      const ol = el("ol", "fab-bidlist");
      (isCommish ? bids : bids.slice(0, 5)).forEach((b, i) => {
        const li = el("li", `${b.teamId === myTeam ? "is-mine" : ""}${isCommish ? " is-openable" : ""}`.trim());
        const logo = el("img", "fab-bid-logo"); logo.src = themeLogoUrl(b.teamId); logo.alt = "";
        logo.addEventListener("error", () => { logo.style.visibility = "hidden"; }, { once: true });
        li.append(el("span", "fab-bid-rank", `#${i + 1}`), logo, el("span", "fab-bid-team", teamName(b.teamId)), el("strong", "", `${b.points} pts`));
        if (isCommish) {
          // Commissioners: click a bid to see the offer.
          li.tabIndex = 0; li.setAttribute("role", "button"); li.setAttribute("aria-expanded", "false"); li.title = "Show this offer";
          const info = el("div", "fab-offer");
          info.hidden = true;
          const row = (k, v) => { const d = el("div", "fab-offer-row"); d.append(el("span", "", k), el("b", "", v)); return d; };
          const total = faBidSalaryTotal(b) + b.bonus;
          info.append(row("Length", `${b.years} year${b.years === 1 ? "" : "s"}`), row("Base salary", b.yearsDetail ? `${money(b.salary)} a year on average` : `${money(b.salary)} a year`), row("Signing bonus", money(b.bonus)),
            row("Total", money(total)), row("APY", money(Math.round(total / b.years))), row(`${faYear} cap hit`, money(faBidCapHit(b))),
            row("Points", String(b.points)), row("Placed", `${new Date(b.at).toLocaleString()}${b.by ? ` by ${b.by}` : ""}`), ...(b.test ? [row("Test run", "Yes")] : []),
            ...(b.guaranteed !== undefined ? [row("Total guaranteed", money(b.guaranteed))] : []), ...(b.voidYears ? [row("Void years", String(b.voidYears))] : []),
            ...(b.promises?.length ? [row("Promises", b.promises.map(promiseText).join(" · "))] : []));
          if (b.yearsDetail) {
            const t = el("table", "fab-offer-years");
            const hr = el("tr"); hr.append(...["Year", "Base", "Bonus (prorated)", "Roster bonus", "Gtd salary", "Cap hit"].map((x) => el("th", "", x)));
            t.append(hr);
            for (const y of contractSeasonBreakdown(faBidContract(b, faYear), faYear)) {
              const tr = el("tr");
              tr.append(...[String(y.year), money(y.baseSalary), money(y.proratedBonus), money(y.rosterBonus), money(y.guaranteedSalary), money(y.baseSalary + y.proratedBonus + y.rosterBonus)].map((x) => el("td", "", x)));
              t.append(tr);
            }
            info.append(t);
          }
          const toggle = () => { info.hidden = !info.hidden; li.setAttribute("aria-expanded", String(!info.hidden)); li.classList.toggle("is-open", !info.hidden); };
          li.addEventListener("click", toggle);
          li.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); toggle(); } });
          ol.append(li, info);
        } else ol.append(li);
      });
      top.append(ol);
      if (!isCommish && bids.length > 5) top.append(el("p", "fab-sub", `+${bids.length - 5} more bid${bids.length - 5 === 1 ? "" : "s"}.`));
      top.append(el("p", "fab-sub", isCommish ? "Click a bid to see the offer (only admins can). Teams see points only until he signs." : "Points only; the money in each bid stays private until he signs."));
      top.append(lotteryBlock(e));
    }
    lowRow.append(depth, top);
    box.replaceChildren(head, bidBlock(e, fair), bidRow, lowRow);
    if (flash) { const m = box.querySelector(".fab-bid-block .fab-msg"); if (m) { m.textContent = flash; m.className = "fab-msg is-ok"; } }
  }

  const whenText = (iso) => new Date(iso).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const inText = (iso) => { const m = Math.max(1, Math.round((Date.parse(iso) - Date.now()) / 60000)); return m >= 60 ? `in ${Math.floor(m / 60)}h ${m % 60}m` : `in ${m}m`; };
  // The clock, and once bidding closes the lottery (balls, numbers, the drawing) or the top-bid award.
  function lotteryBlock(e) {
    const wrap = el("div", "fab-lottery");
    const clock = faBidClock(data, e.key, faYear);
    if (!clock) return wrap;
    const msg = el("p", "fab-msg");
    if (!clock.closed) {
      const timer = el("div", "fab-timer");
      const left = el("strong", "fab-timer-left"); left.dataset.closes = clock.closesAt;
      timer.append(el("small", "", "Bidding closes in"), left);
      wrap.append(timer, el("p", "fab-clock", `${whenText(clock.closesAt)}, unless a new bid comes in. Every new or updated bid restarts the ${faBidQuietHours}-hour clock.`));
      if (isCommish) {
        const btn = el("button", "workspace-button", "Close bidding now");
        btn.type = "button";
        btn.addEventListener("click", async () => {
          if (!(await confirmAction(`Close bidding on ${e.player.name} now? No more bids can be placed or withdrawn${faLotteryOn(data) ? `, and the top ${faLotteryTeams} bids go into the lottery` : ""}.`, { confirmLabel: "Close bidding" }))) return;
          closeFaBidding(data, e.key, faYear);
          if (save("Bidding closed.", msg)) { load(); renderAll(`Bidding on ${e.player.name} closed.`); }
        });
        wrap.append(btn, msg);
      }
      return wrap;
    }
    const draw = faLotteryDraw(data, e.key, faYear);
    const on = faLotteryOn(data);
    wrap.append(el("h4", "fab-h", on ? `Lottery: ${faLotteryBalls} balls` : "Bidding closed: top bid wins"));
    wrap.append(el("p", "fab-sub", `Closed ${whenText(clock.closesAt)}.${on ? ` The top ${draw.entries.length} bid${draw.entries.length === 1 ? "" : "s"} (teams with the cap room) get balls by points; the numbers are shuffled.` : ""}`));
    if (!draw.entries.length) { wrap.append(el("p", "fab-msg is-error", "None of the top bidders has the cap room for his bid any more.")); return wrap; }
    const table = el("table", "management-table fab-lottery-table");
    const head = el("tr"); head.append(...["Team", "Points", ...(on ? ["Balls", "Odds"] : [])].map((t) => el("th", "", t)));
    table.append(el("thead"), el("tbody")); table.tHead.append(head);
    for (const x of draw.entries) {
      const tr = el("tr", x.teamId === myTeam ? "is-mine" : "");
      tr.append(el("td", "", teamName(x.teamId)), el("td", "", String(x.points)), ...(on ? [el("td", "", String(x.balls)), el("td", "", `${x.pct}%`)] : []));
      table.tBodies[0].append(tr);
    }
    wrap.append(table);
    if (on) {
      const det = el("details", "fab-numbers");
      det.append(el("summary", "", "Each team's lottery numbers"));
      for (const x of draw.entries) det.append(el("p", "fab-sub", `${x.teamId} (${x.balls}): ${x.numbers.join(", ")}`));
      wrap.append(det);
    }
    if (isCommish) {
      const btn = el("button", "button button-lime", on ? "Run lottery drawing" : `Award to the ${draw.entries[0].teamId}`);
      btn.type = "button";
      btn.addEventListener("click", async () => {
        if (!isCommish) return;
        const test = draw.entries.some((x) => x.bid.test);
        if (!(await confirmAction(on ? `Draw the lottery for ${e.player.name}? One number from 1 to ${faLotteryBalls} is drawn at random and that team ${test ? "wins (test run: nobody signs)" : "signs him on its bid"}.`
          : `Award ${e.player.name} to the ${teamName(draw.entries[0].teamId)} (top bid, ${draw.entries[0].points} points)?${test ? " Test run: nobody signs." : ""}`, { confirmLabel: on ? "Draw" : "Award" }))) return;
        const r = runFaLottery(data, e.key, me.name || "", faYear);
        if (r.error) { msg.textContent = r.error; msg.className = "fab-msg is-error"; return; }
        const l = r.lottery;
        const text = `${l.test ? "[Test] " : ""}${e.player.name} → ${teamName(l.teamId)}${l.mode === "lottery" ? ` (lottery number ${l.number}, ${l.balls.find((b) => b.teamId === l.teamId).balls} of ${faLotteryBalls} balls)` : " (top bid)"}${l.test ? ": nothing signed." : "."}`;
        if (!save(text, msg)) return;
        const done = () => { load(); fairCache.clear(); renderAll(); showFlash(text); };
        if (l.mode === "lottery") playDrawing(l, done); else done();
      });
      wrap.append(btn, msg);
    } else wrap.append(el("p", "fab-sub", on ? "Waiting for an admin (commissioner or co-commissioner) to run the lottery drawing." : "Waiting for an admin to award him."));
    return wrap;
  }

  // Live countdowns: every [data-closes] element; when one runs out the board redraws (that player is now closed).
  const pad = (n) => String(n).padStart(2, "0");
  function tickTimers() {
    let expired = false;
    for (const node of document.querySelectorAll("[data-closes]")) {
      const ms = Date.parse(node.dataset.closes) - Date.now();
      if (ms <= 0) { expired = true; node.textContent = "0:00:00"; continue; }
      const sec = Math.floor(ms / 1000), h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), x = sec % 60;
      node.textContent = node.dataset.fmt === "short" ? `⏱ ${h}h ${pad(m)}m` : `${h}:${pad(m)}:${pad(x)}`;
      node.classList.toggle("is-soon", ms < 6 * 3600000);
    }
    if (expired && !document.querySelector(".fab-draw-overlay")) { load(); renderAll(); }
  }
  setInterval(tickTimers, 1000);

  // The lottery drawing, shown as it happens: numbers spin and slow down, landing on the drawn number and its team.
  // The result is already saved before this plays, so closing the page can't change it.
  function playDrawing(l, done = () => {}) {
    const byTeam = faLotteryRecordNumbers(l);
    const owner = new Map();
    for (const [team, nums] of Object.entries(byTeam)) for (const n of nums) owner.set(n, team);
    const overlay = el("div", "fab-draw-overlay");
    overlay.setAttribute("role", "dialog"); overlay.setAttribute("aria-modal", "true"); overlay.setAttribute("aria-label", `Lottery drawing: ${l.playerName}`);
    const card = el("div", "fab-draw-card");
    const odds = el("div", "fab-draw-odds");
    for (const b of l.balls) {
      const d = el("div", "fab-draw-team"); d.dataset.team = b.teamId;
      const logo = el("img"); logo.src = themeLogoUrl(b.teamId); logo.alt = ""; logo.addEventListener("error", () => { logo.style.visibility = "hidden"; }, { once: true });
      d.append(logo, el("b", "", b.teamId), el("small", "", `${b.balls} balls · ${(b.balls / 10).toFixed(1)}%`));
      odds.append(d);
    }
    const ball = el("div", "fab-draw-ball", "—");
    const holder = el("div", "fab-draw-holder", "Drawing…");
    const close = el("button", "button button-lime fab-draw-close", "Close");
    close.type = "button"; close.hidden = true;
    card.append(el("small", "fab-draw-kicker", `${l.test ? "TEST · " : ""}LOTTERY DRAWING · 1 TO ${faLotteryBalls}`), el("h3", "", l.playerName), ball, holder, odds, close);
    overlay.append(card);
    document.body.append(overlay);
    const highlight = (team) => odds.querySelectorAll(".fab-draw-team").forEach((d) => d.classList.toggle("is-lit", d.dataset.team === team));
    const finish = () => { overlay.remove(); done(); };
    close.addEventListener("click", finish);
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const steps = reduce ? 1 : 46;
    let i = 0;
    const spin = () => {
      i += 1;
      const last = i >= steps;
      const n = last ? l.number : 1 + Math.floor(Math.random() * faLotteryBalls);
      ball.textContent = String(n);
      highlight(owner.get(n));
      if (!last) { holder.textContent = owner.get(n) ? `${owner.get(n)}'s ball` : ""; setTimeout(spin, 40 + Math.pow(i / steps, 3) * 520); return; }
      ball.classList.add("is-final");
      holder.replaceChildren(el("span", "", "Number "), el("b", "", String(l.number)), el("span", "", ` belongs to the ${teamName(l.teamId)}`));
      card.classList.add("is-done");
      close.hidden = false; close.focus();
    };
    setTimeout(spin, reduce ? 0 : 400);
  }

  // ---- Other tabs ----
  let tab = "available";
  function bidTable(rows, cols) {
    if (!rows.length) return null;
    const table = el("table", "management-table fab-table");
    const thead = el("thead"); const tr = el("tr");
    tr.append(...cols.map(([label]) => el("th", "", label)));
    thead.append(tr);
    const tbody = el("tbody");
    for (const r of rows) { const row = el("tr"); row.append(...cols.map(([, fn]) => { const td = el("td"); const v = fn(r); if (v instanceof Node) td.append(v); else td.textContent = v; return td; })); tbody.append(row); }
    table.append(thead, tbody);
    const wrap = el("div", "management-table-wrap");
    wrap.append(table);
    return wrap;
  }
  const contractText = (b) => `${b.years} yr · ${money(faBidSalaryTotal(b) + b.bonus)} total · ${money(b.bonus)} bonus${b.guaranteed !== undefined ? ` · ${money(b.guaranteed)} gtd` : ""}`;
  function goTo(key) {
    const a = el("button", "workspace-button", "View");
    a.type = "button";
    a.addEventListener("click", () => { selectedKey = key; filterSel.value = "all"; search.value = ""; showTab("available"); renderList(); renderDetail(); });
    return a;
  }
  function renderOther() {
    const box = document.querySelector("#fab-other");
    const season = (data.faBids || []).filter((b) => b.season === faYear);
    if (tab === "negotiations") {
      const mine = season.filter((b) => b.teamId === myTeam && b.status === "active").map((b) => { const all = faBidsOn(data, b.key, faYear); return { ...b, rank: all.findIndex((x) => x.id === b.id) + 1, count: all.length }; });
      const t = bidTable(mine, [["Player", (b) => b.playerName], ["Offer", contractText], ["Points", (b) => String(b.points)], ["Standing", (b) => (b.rank === 1 ? `Top bid (of ${b.count})` : `#${b.rank} of ${b.count}`)], ["", (b) => goTo(b.key)]]);
      box.replaceChildren(el("h3", "fab-h", `${teamName(myTeam)} open bids`), t || el("p", "fab-none", "No open bids."));
    } else if (tab === "signings") {
      const won = season.filter((b) => b.teamId === myTeam && b.status === "won");
      const t = bidTable(won, [["Player", (b) => `${b.test ? "[Test] " : ""}${b.playerName}`], ["Contract", contractText], ["Points", (b) => String(b.points)], ["Bid placed", (b) => String(b.at).slice(0, 10)]]);
      box.replaceChildren(el("h3", "fab-h", `${teamName(myTeam)} signings`), t || el("p", "fab-none", "No offseason signings yet."));
    } else if (tab === "league") {
      const won = season.filter((b) => b.status === "won").sort((a, b) => String(b.at).localeCompare(String(a.at)));
      const how = (b) => {
        const l = (data.faLotteries || []).find((x) => x.bidId === b.id);
        const text = `${b.test ? "Test · " : ""}${!l ? "Awarded" : l.mode === "lottery" ? `Lottery #${l.number} (${l.balls.find((x) => x.teamId === b.teamId)?.balls ?? "?"} of ${faLotteryBalls} balls)` : "Top bid"}`;
        if (!l || l.mode !== "lottery") return text;
        const wrap = el("span", "fab-how", `${text} `);
        const watch = el("button", "workspace-button", "Watch the drawing");
        watch.type = "button";
        watch.addEventListener("click", () => playDrawing(l));
        wrap.append(watch);
        return wrap;
      };
      const t = bidTable(won, [["Player", (b) => b.playerName], ["Team", (b) => b.teamId], ["Contract", contractText], ["Points", (b) => String(b.points)], ["How", how]]);
      box.replaceChildren(el("h3", "fab-h", `${faYear} offseason signings`), t || el("p", "fab-none", "No offseason signings yet."));
    }
  }
  function showTab(which) {
    tab = which;
    document.querySelectorAll("[data-fab-tab]").forEach((t) => { const on = t.dataset.fabTab === which; t.classList.toggle("is-active", on); t.setAttribute("aria-selected", String(on)); });
    document.querySelector("#fab-board").hidden = which !== "available";
    document.querySelector("#fab-other").hidden = which === "available";
    if (which !== "available") renderOther();
  }
  document.querySelectorAll("[data-fab-tab]").forEach((t) => t.addEventListener("click", () => showTab(t.dataset.fabTab)));

  filterSel.addEventListener("change", () => { renderList(); renderDetail(); });
  search.addEventListener("input", () => { renderList(); renderDetail(); });
  function renderAll(flash = "") { factorCache.clear(); renderMe(); renderWindow(); renderFunds(); fillFilter(); renderList(); renderDetail(flash); if (tab !== "available") renderOther(); tickTimers(); }
  renderAll();
})();

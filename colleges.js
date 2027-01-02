// League History › Colleges: every player on a league roster this season, grouped by college (from his profile, or
// the NFL roster snapshot when the profile doesn't say), with his team, current league overall and career stats
// (the record book: league seasons plus the NFL history, as on Career Stats).
(function collegesPage() {
  const view = document.querySelector("#col-view");
  if (!view) return;
  const status = document.querySelector("#col-status");
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const num = (v) => (Number.isFinite(v) && v ? Math.round(v).toLocaleString("en-US") : "");
  // Stat columns: [key, label, category, stat key, title]
  const statCols = [
    ["gp", "GP", null, null, "Games played (most in any category)"],
    ["passYds", "Pass Yds", "passing", "yds", "Career passing yards"], ["passTd", "Pass TD", "passing", "td", "Career passing touchdowns"],
    ["rushYds", "Rush Yds", "rushing", "yds", "Career rushing yards"], ["rushTd", "Rush TD", "rushing", "td", "Career rushing touchdowns"],
    ["rec", "Rec", "receiving", "rec", "Career receptions"], ["recYds", "Rec Yds", "receiving", "yds", "Career receiving yards"], ["recTd", "Rec TD", "receiving", "td", "Career receiving touchdowns"],
    ["tkl", "Tkl", "defense", "tkl", "Career tackles"], ["sacks", "Sacks", "defense", "sacks", "Career sacks"], ["int", "INT", "defense", "int", "Career interceptions"],
    ["fgm", "FGM", "kicking", "fgm", "Career field goals made"],
  ];
  let state = { fa: localStorage.getItem("nbnfl-colleges-fa") !== "0", college: new URLSearchParams(location.search).get("college") || "", q: "", sort: "players", dir: -1, psort: "ovr", pdir: -1 };
  let cache = null;

  const schoolName = (c) => String(c || "").replace(/\s+/g, " ").trim();
  function build() {
    const d = readStoredOffice() || {};
    const year = seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0];
    const players = [];
    for (const { id: team } of nflTeams) {
      for (const p of d.teams?.[team]?.roster || []) {
        if (!isPlayerOnSeason(p, year) || (typeof isRetiredPlayer === "function" && isRetiredPlayer(p))) continue;
        const entry = seasonEntry(p, year);
        if (!entry || isVoidSeason(entry)) continue;
        let college = schoolName(p.profile?.college);
        if (!college) { try { college = schoolName(matchNflExperience(p.name, entry.position, team)?.record?.college); } catch { college = ""; } }
        players.push({ id: p.id, name: p.name, team, pos: String(entry.position || "").toUpperCase(), ps: isPracticeSquad(entry), college: college || "Unknown" });
      }
    }
    // League free agents (the pool), shown as team "FA".
    for (const p of d.contractPlayers || []) {
      if (p.team !== freeAgentTeamId || (typeof isRetiredPlayer === "function" && isRetiredPlayer(p))) continue;
      const pos = String(p.position || "").toUpperCase();
      let college = schoolName(p.profile?.college);
      if (!college) { try { college = schoolName(matchNflExperience(p.name, pos, "")?.record?.college); } catch { college = ""; } }
      players.push({ id: p.id, name: p.name, team: "FA", pos, ps: false, fa: true, college: college || "Unknown" });
    }
    const ovr = currentOveralls(d, players.map((p) => p.id));
    // Career totals, one pass per category.
    const totals = {};
    for (const cat of ["passing", "rushing", "receiving", "defense", "kicking"]) {
      try { totals[cat] = new Map(crTotals(d, cat).map((r) => [r.key, r.t || {}])); } catch { totals[cat] = new Map(); }
    }
    for (const p of players) {
      p.ovr = ovr[p.id] ?? null;
      const key = normalizePlayerName(p.name);
      p.stats = {};
      let gp = 0;
      // Career stats are filed by name, so only his side of the ball counts (two players can share a name).
      const group = positionGroupFor(p.pos);
      const cats = ["QB", "RB", "WR", "TE", "OL"].includes(group) || p.pos === "FB" ? ["passing", "rushing", "receiving"]
        : group === "ST" ? ["kicking", "passing", "rushing"] : group === "OTHER" ? ["passing", "rushing", "receiving", "defense", "kicking"] : ["defense"];
      for (const [k, , cat, stat] of statCols) {
        if (!cat || !cats.includes(cat)) continue;
        const t = totals[cat].get(key);
        if (t) { p.stats[k] = t[stat] ?? null; gp = Math.max(gp, t.gp || 0); }
      }
      p.stats.gp = gp || null;
    }
    const byCollege = new Map();
    for (const p of players.filter((x) => state.fa || !x.fa)) { if (!byCollege.has(p.college)) byCollege.set(p.college, []); byCollege.get(p.college).push(p); }
    const colleges = [...byCollege.entries()].map(([name, list]) => {
      const rated = list.filter((p) => p.ovr !== null);
      const best = [...rated].sort((a, b) => b.ovr - a.ovr)[0] || list[0];
      return { name, list, count: list.length, fas: list.filter((p) => p.fa).length, avg: rated.length ? rated.reduce((s, p) => s + p.ovr, 0) / rated.length : null, best, teams: new Set(list.filter((p) => !p.fa).map((p) => p.team)).size };
    });
    cache = { year, players: players.filter((x) => state.fa || !x.fa), colleges, faCount: players.filter((x) => x.fa).length };
    return cache;
  }

  function sortBtn(label, key, current, dir, onSort, title) {
    const th = el("th");
    const b = el("button", `col-sort${current === key ? " is-active" : ""}`, `${label}${current === key ? (dir < 0 ? " ▾" : " ▴") : ""}`);
    b.type = "button"; if (title) b.title = title;
    b.addEventListener("click", () => onSort(key));
    th.append(b);
    if (current === key) th.setAttribute("aria-sort", dir < 0 ? "descending" : "ascending");
    return th;
  }

  function renderList() {
    const { colleges, players, year } = cache || build();
    const q = state.q.toLowerCase();
    const shown = colleges.filter((c) => !q || c.name.toLowerCase().includes(q) || c.list.some((p) => p.name.toLowerCase().includes(q)));
    const key = { name: (c) => c.name, players: (c) => c.count, avg: (c) => c.avg ?? -1, teams: (c) => c.teams }[state.sort];
    shown.sort((a, b) => { if ((a.name === "Unknown") !== (b.name === "Unknown")) return a.name === "Unknown" ? 1 : -1; const x = key(a), y = key(b); return (typeof x === "string" ? x.localeCompare(y) : x - y) * state.dir || b.count - a.count || a.name.localeCompare(b.name); });
    const wrap = el("div");
    const { faCount } = cache;
    wrap.append(el("p", "col-intro", `${players.length} players${state.fa && faCount ? ` (${faCount} of them free agents)` : ""} on ${year} rosters${state.fa ? " and in free agency" : ""}, from ${colleges.length} colleges. Pick a school to see its players.`));
    const table = el("table", "data-table col-table");
    const tr = el("tr");
    const onSort = (k) => { state.dir = state.sort === k ? -state.dir : (k === "name" ? 1 : -1); state.sort = k; render(); };
    tr.append(sortBtn("College", "name", state.sort, state.dir, onSort), sortBtn("Players", "players", state.sort, state.dir, onSort), sortBtn("Avg OVR", "avg", state.sort, state.dir, onSort, "Average current league overall"),
      sortBtn("Teams", "teams", state.sort, state.dir, onSort, "How many teams have a player from here"), ...(state.fa ? [el("th", "", "FAs")] : []), el("th", "", "Top player"));
    const thead = el("thead"); thead.append(tr); table.append(thead);
    const body = el("tbody");
    for (const c of shown) {
      const row = el("tr");
      const a = el("a", "col-link", c.name === "Unknown" ? "Unknown (no college on file)" : c.name); a.href = `?college=${encodeURIComponent(c.name)}`;
      a.addEventListener("click", (e) => { e.preventDefault(); open(c.name); });
      row.append(el("td"), el("td", "", String(c.count)), el("td", "", c.avg === null ? "—" : c.avg.toFixed(1)), el("td", "", String(c.teams)), ...(state.fa ? [el("td", "", c.fas ? String(c.fas) : "—")] : []),
        el("td", "", c.best ? `${c.best.name} (${c.best.team} ${c.best.pos}${c.best.ovr !== null ? `, ${c.best.ovr}` : ""})` : ""));
      row.firstChild.append(a);
      body.append(row);
    }
    table.append(body);
    const scroll = el("div", "table-scroll"); scroll.append(table);
    wrap.append(scroll);
    if (!shown.length) wrap.append(el("p", "empty-state", "No college or player matches that."));
    return wrap;
  }

  function renderCollege(name) {
    const { colleges } = cache || build();
    const c = colleges.find((x) => x.name === name);
    const wrap = el("div");
    const back = el("button", "workspace-button col-back", "← All colleges");
    back.type = "button"; back.addEventListener("click", () => open(""));
    wrap.append(back);
    if (!c) { wrap.append(el("p", "empty-state", `No players on this season's rosters from ${name}.`)); return wrap; }
    wrap.append(el("h2", "col-h2", c.name), el("p", "col-intro", `${c.count} player${c.count === 1 ? "" : "s"} on ${c.teams} team${c.teams === 1 ? "" : "s"}${c.fas ? ` and ${c.fas} in free agency` : ""}${c.avg !== null ? ` · average overall ${c.avg.toFixed(1)}` : ""}. Career stats include this league's seasons and the NFL history, as on Career Stats (each player's side of the ball).`));
    const get = { name: (p) => p.name, team: (p) => p.team, pos: (p) => p.pos, ovr: (p) => p.ovr ?? -1 };
    for (const [k] of statCols) get[k] = (p) => p.stats[k] ?? -1;
    const list = [...c.list].sort((a, b) => { const x = get[state.psort](a), y = get[state.psort](b); return (typeof x === "string" ? x.localeCompare(y) : x - y) * state.pdir || a.name.localeCompare(b.name); });
    const onSort = (k) => { state.pdir = state.psort === k ? -state.pdir : (["name", "team", "pos"].includes(k) ? 1 : -1); state.psort = k; render(); };
    const table = el("table", "data-table col-table col-players");
    const tr = el("tr");
    tr.append(sortBtn("Player", "name", state.psort, state.pdir, onSort), sortBtn("Team", "team", state.psort, state.pdir, onSort), sortBtn("Pos", "pos", state.psort, state.pdir, onSort),
      sortBtn("OVR", "ovr", state.psort, state.pdir, onSort, "Current league overall"), ...statCols.map(([k, label, , , title]) => sortBtn(label, k, state.psort, state.pdir, onSort, title)));
    const thead = el("thead"); thead.append(tr); table.append(thead);
    const body = el("tbody");
    for (const p of list) {
      const row = el("tr");
      const a = el("a", "player-name-link", p.name); a.href = `player.html?id=${encodeURIComponent(p.id)}`;
      const nameCell = el("td"); nameCell.append(a); if (p.ps) nameCell.append(el("span", "col-ps", " PS"));
      const teamCell = el("td"); const t = el("a", p.fa ? "col-fa" : "", p.team);
      t.href = p.fa ? "free-agency.html" : `team.html?team=${p.team}`; t.title = p.fa ? "League free agent" : teamName(p.team); teamCell.append(t);
      row.append(nameCell, teamCell, el("td", "", p.pos), el("td", "col-ovr", p.ovr === null ? "—" : String(p.ovr)), ...statCols.map(([k]) => el("td", "col-num", num(p.stats[k]))));
      body.append(row);
    }
    table.append(body);
    const scroll = el("div", "table-scroll"); scroll.append(table);
    wrap.append(scroll);
    return wrap;
  }

  function open(name) {
    state.college = name;
    const url = new URL(location.href);
    if (name) url.searchParams.set("college", name); else url.searchParams.delete("college");
    history.pushState(null, "", url);
    render();
    window.scrollTo({ top: document.querySelector(".col-section")?.offsetTop - 20 || 0 });
  }

  function render() {
    if (!cache) build();
    const search = document.querySelector("#col-search");
    search.closest(".col-tools").classList.toggle("is-hidden", Boolean(state.college));
    view.replaceChildren(state.college ? renderCollege(state.college) : renderList());
  }
  function start() {
    if (typeof readStoredOffice !== "function") return;
    const search = document.querySelector("#col-search");
    search.addEventListener("input", () => { state.q = search.value.trim(); render(); });
    const fa = document.querySelector("#col-fa");
    fa.checked = state.fa;
    fa.addEventListener("change", () => { state.fa = fa.checked; try { localStorage.setItem("nbnfl-colleges-fa", fa.checked ? "1" : "0"); } catch { /* private mode */ } cache = null; render(); });
    try { render(); } catch (error) { status.textContent = `Couldn't build the college list: ${error.message}`; }
  }
  window.addEventListener("popstate", () => { state.college = new URLSearchParams(location.search).get("college") || ""; render(); });
  window.addEventListener("storage", (e) => { if (e.key === officeStorageKey) { cache = null; render(); } });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();

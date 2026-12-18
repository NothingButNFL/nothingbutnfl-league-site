// League History › NBNFL Record Book (record-book.html): the top performances in league history.
//   • Game highs and Rookie game highs: every player line in the logged box scores (Season Stats).
//   • Season highs and Rookie season highs: every season's stat tables in the Career Stats record book
//     (data.careerSeasons, plus the season in progress).
//   • Career highs: those seasons added up (career-core.js), plus the longest field goal made.
// A rookie season is a player's first NFL season: this league year minus his years of experience, else his
// profile's draft year, else the NFL roster snapshot's entry year.
// Uses league-core.js, stat-totals.js and career-core.js.
(function recordBook() {
  let data = emptyOfficeData();
  let canSave = siteMayEditPage();
  try { data = readStoredOffice() || emptyOfficeData(); } catch { canSave = false; /* empty book */ }
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const TOP = 5;

  // [key, label, box-score category + field, season-table category + spec key, decimals]
  const stats = [
    ["passYds", "Passing Yards", "passing", "yds", "passing", "yds"],
    ["passTd", "Passing TDs", "passing", "td", "passing", "td"],
    ["rushYds", "Rushing Yards", "rushing", "yds", "rushing", "yds"],
    ["rushTd", "Rushing TDs", "rushing", "td", "rushing", "td"],
    ["recYds", "Receiving Yards", "receiving", "yds", "receiving", "yds"],
    ["recTd", "Receiving TDs", "receiving", "td", "receiving", "td"],
    ["rec", "Receptions", "receiving", "rec", "receiving", "rec"],
    ["tkl", "Tackles", "defense", "tackles", "defense", "tkl"],
    ["tfl", "Tackles For Loss", "defense", "tfl", "defense", "tfl", true],
    ["sacks", "Sacks", "defense", "sacks", "defense", "sacks", true],
    ["int", "Interceptions", "defense", "int", "defense", "int"],
    ["fgm", "Field Goals Made", "kicking", "fgm", "kicking", "fgm"],
  ];
  const views = [
    ["game", "Game Highs"], ["season", "Season Highs"], ["career", "Career Highs"], ["rookie-season", "Rookie Season Highs"], ["rookie-game", "Rookie Game Highs"],
  ];
  let view = "game";
  // Franchise view: one team's records (league games and seasons for that team, its NFL franchise records if imported).
  let franchise = (new URLSearchParams(location.search).get("team") || "").toUpperCase();
  if (!nflTeams.some((t) => t.id === franchise)) franchise = "";
  try { const v = localStorage.getItem("nbf-record-view"); if (views.some(([k]) => k === v)) view = v; } catch { /* default */ }
  const fmt = (v, half) => (half ? String(Math.round(v * 2) / 2) : Math.round(v).toLocaleString("en-US"));

  // ---------- Who's who ----------
  const rookieCache = new Map();
  function rookieYear(name, team) {
    const key = `${normalizePlayerName(name)}|${team || ""}`;
    if (rookieCache.has(key)) return rookieCache.get(key);
    let year = null;
    const found = findPlayerByName(data, name, team);
    const p = found?.player;
    if (p && Number.isInteger(p.experience)) year = currentLeagueYear() - p.experience;
    else if (p?.profile?.draftYear) year = p.profile.draftYear;
    else if (typeof matchNflExperience === "function") {
      const m = matchNflExperience(name, p ? playerDisplayPosition?.(p, currentLeagueYear()) || "" : "", team || null);
      if (m.record?.entryYear) year = m.record.entryYear;
      else if (m.record?.draftYear) year = m.record.draftYear;
    }
    rookieCache.set(key, year);
    return year;
  }
  function playerName(name, team) {
    const found = findPlayerByName(data, name, team);
    if (!found) return el("span", "", name);
    const a = el("a", "", name);
    a.href = profileUrl(found.player.id);
    return a;
  }
  const gameSeason = (g) => (/^\d{4}-\d{2}-\d{2}/.test(g.date || "") ? currentLeagueYear(new Date(`${g.date.slice(0, 10)}T12:00:00`)) : (data.standings?.season || currentLeagueYear()));

  // ---------- Collecting entries: { name, team, value, context, link } ----------
  function gameEntries(stat, rookiesOnly) {
    const [, , cat, field] = stat;
    const out = [];
    for (const g of allCountedGames(data)) {
      const season = gameSeason(g);
      for (const line of g.players?.[cat] || []) {
        if (franchise && line.team !== franchise) continue;
        const v = Number(line[field]);
        if (!Number.isFinite(v) || v <= 0) continue;
        if (rookiesOnly && rookieYear(line.player, line.team) !== season) continue;
        const opp = g.teams.find((t) => t.team !== line.team);
        const home = g.teams[1]?.team === line.team;
        out.push({ name: line.player, team: line.team, value: v,
          context: `${season}${g.week ? ` · ${g.week > 18 ? "Playoffs" : `Wk ${g.week}`}` : ""} ${home ? "vs" : "@"} ${opp?.team || ""}`.trim(),
          link: `boxscore.html?id=${encodeURIComponent(g.id)}` });
      }
    }
    return out;
  }
  function seasonEntries(stat, rookiesOnly) {
    const [, , , , cat, key] = stat;
    const spec = crSpec[cat];
    const col = spec.find((c) => c.key === key);
    const out = [];
    for (const [year, tables] of Object.entries(crSeasons(data))) {
      const table = tables[cat];
      if (!table?.rows?.length) continue;
      const at = statColumn(table, col.re);
      if (at === -1) continue;
      const nameAt = statNameColumn(table), teamAt = statTeamColumn(table);
      for (const row of table.rows) {
        const v = statNumber(row[at]);
        if (v === null || v <= 0) continue;
        const name = String(row[nameAt] || "").trim();
        if (!name) continue;
        const team = teamAt !== -1 && teamAt !== nameAt ? (lookupTeamId(row[teamAt]) || String(row[teamAt] || "").trim()) : "";
        if (franchise && team !== franchise) continue;
        if (rookiesOnly && rookieYear(name, team) !== Number(year)) continue;
        out.push({ name, team, value: v, context: `${year}${team ? ` · ${team}` : ""}` });
      }
    }
    return out;
  }
  function careerEntries(cat, key) {
    if (franchise) return franchiseCareerEntries(cat, key);
    return crTotals(data, cat).filter((p) => (p.t[key] ?? 0) > 0).map((p) => {
      const years = [...p.seasons].sort();
      return { name: p.name, team: p.teams[p.teams.length - 1] || "", value: p.t[key],
        context: `${years[0]}${years.length > 1 ? `–${years[years.length - 1]}` : ""} · ${years.length} season${years.length === 1 ? "" : "s"}` };
    });
  }

  // A franchise's careers: each player's seasons for that team added up (a career with several teams counts only here).
  function franchiseCareerEntries(cat, key) {
    const spec = crSpec[cat];
    const col = spec.find((c) => c.key === key);
    const by = new Map();
    for (const [year, tables] of Object.entries(crSeasons(data))) {
      const table = tables[cat];
      if (!table?.rows?.length || !col?.re) continue;
      const at = statColumn(table, col.re);
      if (at === -1) continue;
      const nameAt = statNameColumn(table), teamAt = statTeamColumn(table);
      if (teamAt === -1 || teamAt === nameAt) continue;
      for (const row of table.rows) {
        const team = lookupTeamId(row[teamAt]) || "";
        if (team !== franchise) continue;
        const v = statNumber(row[at]);
        const name = String(row[nameAt] || "").trim();
        if (v === null || v <= 0 || !name) continue;
        const k = normalizePlayerName(name);
        const e = by.get(k) || { name, team, value: 0, years: new Set(), byYear: {} };
        e.value = col.max ? Math.max(e.value, v) : e.value + v;
        e.years.add(Number(year));
        e.byYear[year] = col.max ? Math.max(e.byYear[year] || 0, v) : (e.byYear[year] || 0) + v;
        by.set(k, e);
      }
    }
    return [...by.values()].map((e) => {
      const years = [...e.years].sort();
      return { name: e.name, team: e.team, value: e.value, byYear: e.byYear, max: Boolean(col.max),
        context: `${years[0]}${years.length > 1 ? `–${years[years.length - 1]}` : ""} · ${years.length} season${years.length === 1 ? "" : "s"}` };
    });
  }

  // ---------- Imported NFL records (data.importedRecords, from nfl-records.js) ----------
  // Shown alongside the league's own, marked NFL. A season or career the league already has for the same player
  // (e.g. his NFL career filled in on Career Stats) isn't shown twice: the bigger number stays.
  const nflKey = { fgLong: "fgLong" };
  function importedEntries(viewKey, statKey) {
    // Franchise view: the team's NFL franchise records (nfl-franchise-records.js, loaded once they're imported).
    const fr = data.importedFranchiseRecords;
    const list = franchise
      ? (fr && typeof nflFranchiseRecords !== "undefined" ? (nflFranchiseRecords.teams[franchise]?.[viewKey]?.[statKey] || []).filter((e) => e.y <= fr.through && (!e.y2 || e.y2 <= fr.through)).map((e) => ({ ...e, t: franchise })) : [])
      : data.importedRecords?.views?.[viewKey]?.[statKey] || [];
    // Typed-in franchise records (data.franchiseLeaders) win over an imported line for the same player (and season).
    const typed = franchise ? (data.franchiseLeaders?.[franchise]?.[viewKey]?.[statKey] || []).map((e) => ({ ...e, t: franchise, ns: e.y2 ? e.y2 - e.y + 1 : 1, typed: true })) : [];
    const sameAs = (a, b) => normalizePlayerName(a.n) === normalizePlayerName(b.n) && (viewKey === "career" || a.y === b.y);
    const merged = [...typed, ...list.filter((e) => !typed.some((t) => sameAs(t, e)))];
    return merged.map((e) => {
      let context;
      if (viewKey === "game" || viewKey === "rookie-game") context = `${e.y}${e.w ? ` · Wk ${e.w}` : ""}${e.o ? ` ${e.h === false ? "@" : "vs"} ${e.o}` : ""}`;
      else if (viewKey === "career") context = statKey === "fgLong" ? `${e.y}${e.t ? ` · ${e.t}` : ""}` : `${e.y}${e.y2 && e.y2 !== e.y ? `–${e.y2}` : ""} · ${e.ns || 1} season${e.ns === 1 ? "" : "s"}`;
      else context = `${e.y}${e.t ? ` · ${e.t}` : ""}`;
      if (e.typed && viewKey === "career") context = `${e.y}${e.y2 && e.y2 !== e.y ? `–${e.y2}` : ""}`;
      return { name: e.n, team: e.t, value: e.v, context, nfl: true, year: String(e.y), y: e.y, y2: e.y2 || e.y, ns: e.ns || 1, typed: Boolean(e.typed) };
    });
  }
  function withImported(entries, viewKey, statKey) {
    const extra = importedEntries(viewKey, statKey);
    if (!extra.length) return entries;
    const out = [...entries];
    for (const e of extra) {
      const key = normalizePlayerName(e.name);
      const same = viewKey === "season" || viewKey === "rookie-season"
        ? out.find((x) => !x.nfl && normalizePlayerName(x.name) === key && x.context.startsWith(e.year))
        : viewKey === "career" ? out.find((x) => !x.nfl && normalizePlayerName(x.name) === key) : null;
      // A franchise career typed in or imported (up to its last season) carries on with the player's league seasons
      // for the team after that, so a current player's total keeps growing (and can pass the old leader).
      if (same && viewKey === "career" && same.byYear && !same.max) {
        const later = Object.entries(same.byYear).filter(([y]) => Number(y) > e.y2);
        if (later.length) {
          const last = Math.max(...later.map(([y]) => Number(y)));
          const seasons = e.ns + later.length;
          out.splice(out.indexOf(same), 1, { ...e, value: e.value + later.reduce((t, [, v]) => t + v, 0),
            context: `${e.y}–${last} · ${seasons} season${seasons === 1 ? "" : "s"} (with NBNFL seasons)` });
          continue;
        }
      }
      if (same) { if (e.value > same.value) out.splice(out.indexOf(same), 1, e); continue; }
      out.push(e);
    }
    return out;
  }

  // ---------- Drawing ----------
  function card(label, entries, half, suffix = "") {
    const box = el("article", "record-card");
    box.append(el("h3", "", label));
    const ranked = entries.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name)).slice(0, TOP);
    if (!ranked.length) { box.append(el("p", "record-empty", "No record yet.")); return box; }
    const [best, ...rest] = ranked;
    const top = el("div", "record-top");
    const who = el("div", "record-who");
    const name = el("strong");
    name.append(playerName(best.name, best.team));
    if (best.nfl) name.append(el("span", "record-nfl", "NFL"));
    who.append(name, el("small", "", best.context));
    const value = el(best.link ? "a" : "span", "record-value", `${fmt(best.value, half)}${suffix}`);
    if (best.link) { value.href = best.link; value.title = "Open the box score"; }
    top.append(who, value);
    box.append(top);
    if (rest.length) {
      const ol = el("ol", "record-list");
      ol.start = 2;
      for (const e of rest) {
        const li = el("li");
        const n = el("span", "record-name");
        n.append(playerName(e.name, e.team));
        if (e.nfl) n.append(el("span", "record-nfl", "NFL"));
        n.append(el("small", "", ` ${e.context}`));
        const v = el(e.link ? "a" : "b", "record-num", `${fmt(e.value, half)}${suffix}`);
        if (e.link) { v.href = e.link; v.title = "Open the box score"; }
        li.append(n, v);
        ol.append(li);
      }
      box.append(ol);
    }
    return box;
  }

  function renderFranchisePicker() {
    const select = document.querySelector("#records-team");
    if (!select.options.length) {
      select.append(new Option("All teams (league records)", ""), ...[...nflTeams].sort((a, b) => a.name.localeCompare(b.name)).map((t) => new Option(t.name, t.id)));
      select.addEventListener("change", () => {
        franchise = select.value;
        const url = new URL(location.href);
        if (franchise) url.searchParams.set("team", franchise); else url.searchParams.delete("team");
        history.replaceState(null, "", url);
        ensureFranchiseFile().then(render);
      });
    }
    select.value = franchise;
    const team = nflTeams.find((t) => t.id === franchise);
    document.querySelector("#records-title").textContent = team ? `${team.name} Records` : "NBNFL Record Book";
    document.querySelector("#records-subtitle").textContent = team
      ? `The best single games, seasons and careers for the ${team.name.split(" ").pop()} franchise.`
      : "The best single games, seasons and careers in league history.";
  }
  // The franchise records file is big, so it loads only when a team's records are shown (and they're imported).
  let franchiseFileLoading = null;
  function ensureFranchiseFile() {
    if (typeof nflFranchiseRecords !== "undefined" || !franchise || !data.importedFranchiseRecords) return Promise.resolve();
    franchiseFileLoading ||= new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "nfl-franchise-records.js?v=203cd724";
      script.onload = resolve;
      script.onerror = () => { franchiseFileLoading = null; reject(new Error("Couldn't load the NFL franchise records file")); };
      document.head.append(script);
    });
    return franchiseFileLoading.catch((error) => { status.textContent = `${error.message}.`; });
  }

  function render() {
    renderFranchisePicker();
    const tabs = document.querySelector("#records-tabs");
    tabs.replaceChildren(...views.map(([key, label]) => {
      const b = el("button", `tab-button${key === view ? " is-active" : ""}`, label);
      b.type = "button";
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", String(key === view));
      b.addEventListener("click", () => { view = key; try { localStorage.setItem("nbf-record-view", key); } catch { /* fine */ } render(); });
      return b;
    }));
    const notes = {
      game: "Best single games, from every box score logged on Season Stats. Click a number to open the box score.",
      season: "Best single seasons, from every season in League History › Career Stats (the season in progress counts as it's played).",
      career: "Career totals across every season in League History › Career Stats.",
      "rookie-season": "Best seasons by a player in his first NFL season (from his years of experience, else his draft year).",
      "rookie-game": "Best single games by a player in his first NFL season. Click a number to open the box score.",
    };
    document.querySelector("#records-note").textContent = notes[view] + (franchise
      ? ` Only games and seasons played for the ${teamName(franchise)} count${view === "career" ? ", and a career counts only his seasons with them" : ""}.` : "");
    const grid = document.querySelector("#records-grid");
    const cards = stats.map((stat) => {
      const [, label, , , cat, key, half] = stat;
      const entries = view === "game" ? gameEntries(stat, false)
        : view === "rookie-game" ? gameEntries(stat, true)
        : view === "season" ? seasonEntries(stat, false)
        : view === "rookie-season" ? seasonEntries(stat, true)
        : careerEntries(cat, key);
      return card(label, withImported(entries, view, stat[0]), half);
    });
    // Career: longest field goal made (best single-season long across a career).
    if (view === "career") cards.push(card("Longest Field Goal Made", withImported(careerEntries("kicking", "lng"), "career", "fgLong"), false, " yds"));
    renderImport();
    grid.replaceChildren(...cards);
    renderLeaderEditor();
  }

  // ---------- Typing in franchise records (commissioner, team view) ----------
  // For the years the NFL files don't cover (before 1999): one line per record, "Name, season(s), value[, opponent]",
  // e.g. "Barry Sanders, 1989-1998, 15269" for a career or "Barry Sanders, 1997, 2053" for a season.
  const editor = document.querySelector("#records-typed");
  function typedList(view_, stat) { return data.franchiseLeaders?.[franchise]?.[view_]?.[stat] || []; }
  function parseTypedLine(line, isCareer) {
    const parts = line.split(/\s*[|,\t]\s*/).map((x) => x.trim()).filter(Boolean);
    let name, years, value, opp;
    if (parts.length >= 3) [name, years, value, opp] = parts;
    else {
      const m = /^(.+?)\s+(\d{4}(?:\s*[-–]\s*\d{4})?)\s+([\d,.]+)(?:\s+(?:vs\.?|@)?\s*(\S+))?$/i.exec(line.trim());
      if (!m) return { error: "use Name, season(s), value" };
      [, name, years, value, opp] = m;
    }
    const ym = /^(\d{4})(?:\s*[-–]\s*(\d{4}))?$/.exec(String(years || "").trim());
    if (!ym) return { error: "the season isn't a year (e.g. 1997, or 1989-1998 for a career)" };
    const y = Number(ym[1]);
    const y2 = ym[2] ? Number(ym[2]) : undefined;
    if (y < 1920 || y > 2100 || (y2 !== undefined && (y2 < y || y2 > 2100))) return { error: "the season is out of range" };
    if (y2 !== undefined && !isCareer) return { error: "one season only (a range is for careers)" };
    const v = Number(String(value || "").replace(/,/g, ""));
    if (!Number.isFinite(v) || v < 0 || v > 100000) return { error: "the value isn't a number" };
    const entry = { id: newRecordId("fl"), n: name.replace(/^["']|["']$/g, "").slice(0, 80), y, v };
    if (isCareer && y2 !== undefined) entry.y2 = y2;
    if (opp && !isCareer) entry.o = String(opp).replace(/^(vs\.?|@)\s*/i, "").slice(0, 30);
    return { entry };
  }
  function renderLeaderEditor() {
    if (!editor) return;
    editor.hidden = !franchise || !canSave;
    if (editor.hidden) return;
    const statSel = editor.querySelector("#records-typed-stat");
    if (!statSel.options.length) {
      statSel.append(...stats.map(([k, label]) => new Option(label, k)), new Option("Longest Field Goal Made", "fgLong"));
      statSel.addEventListener("change", renderLeaderEditor);
    }
    const isCareer = view === "career";
    if (!isCareer && statSel.value === "fgLong") statSel.value = "passYds";
    statSel.querySelector('option[value="fgLong"]').hidden = !isCareer;
    const viewLabel = views.find(([k]) => k === view)[1];
    editor.querySelector("#records-typed-title").textContent = `Type in ${teamName(franchise)} records: ${viewLabel}`;
    editor.querySelector("#records-typed-help").textContent = isCareer
      ? "One per line: Name, first–last season with the team, career total. e.g. Barry Sanders, 1989-1998, 15269"
      : view.endsWith("game") ? "One per line: Name, season, value, opponent (optional). e.g. Barry Sanders, 1997, 216, TB"
      : "One per line: Name, season, value. e.g. Barry Sanders, 1997, 2053";
    editor.querySelector("#records-typed-input").placeholder = isCareer ? "Barry Sanders, 1989-1998, 15269" : view.endsWith("game") ? "Barry Sanders, 1997, 216, TB" : "Barry Sanders, 1997, 2053";
    const list = editor.querySelector("#records-typed-list");
    const entries = [...typedList(view, statSel.value)].sort((a, b) => b.v - a.v);
    list.replaceChildren(...entries.map((e) => {
      const li = el("li");
      li.append(el("span", "", `${e.n} · ${e.y}${e.y2 && e.y2 !== e.y ? `–${e.y2}` : ""}${e.o ? ` vs ${e.o}` : ""} · `), el("b", "", fmt(e.v, true)));
      const x = el("button", "records-typed-remove", "✕");
      x.type = "button";
      x.title = `Remove ${e.n}`;
      x.setAttribute("aria-label", `Remove ${e.n}`);
      x.addEventListener("click", () => {
        try { data = readStoredOffice() || data; } catch { /* keep */ }
        const all = data.franchiseLeaders?.[franchise]?.[view];
        if (!all?.[statSel.value]) return;
        all[statSel.value] = all[statSel.value].filter((y) => y.id !== e.id);
        cleanLeaders();
        saveData(`Removed ${e.n}.`);
      });
      li.append(x);
      return li;
    }));
    if (!entries.length) list.append(el("li", "record-empty", "None typed in yet for this stat."));
  }
  function cleanLeaders() {
    const fl = data.franchiseLeaders || {};
    for (const [team, byView] of Object.entries(fl)) {
      for (const [v, byStat] of Object.entries(byView)) {
        for (const [k, list] of Object.entries(byStat)) if (!list.length) delete byStat[k];
        if (!Object.keys(byStat).length) delete byView[v];
      }
      if (!Object.keys(byView).length) delete fl[team];
    }
    if (!Object.keys(fl).length) delete data.franchiseLeaders;
  }
  editor?.querySelector("#records-typed-form").addEventListener("submit", (event) => {
    event.preventDefault();
    if (!canSave || !franchise) return;
    const box = editor.querySelector("#records-typed-input");
    const stat = editor.querySelector("#records-typed-stat").value;
    const lines = box.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) { status.textContent = "Type a record first."; return; }
    const added = [];
    const bad = [];
    for (const line of lines) {
      const r = parseTypedLine(line, view === "career");
      if (r.error) bad.push(`"${line}": ${r.error}`); else added.push(r.entry);
    }
    if (bad.length) { status.textContent = `Nothing added. Fix ${bad.length === 1 ? "this line" : "these lines"}: ${bad.join("; ")}.`; return; }
    try { data = readStoredOffice() || data; } catch { /* keep */ }
    const byStat = ((data.franchiseLeaders ||= {})[franchise] ||= {})[view] ||= {};
    // The same player (and season) typed again replaces the old line.
    const list = (byStat[stat] || []).filter((e) => !added.some((a) => normalizePlayerName(a.n) === normalizePlayerName(e.n) && (view === "career" || a.y === e.y)));
    byStat[stat] = [...list, ...added].sort((a, b) => b.v - a.v).slice(0, 50);
    box.value = "";
    saveData(`Added ${added.length} ${teamName(franchise)} record${added.length === 1 ? "" : "s"}. They show marked NFL.`);
  });

  // ---------- Import NFL records button ----------
  const importBtn = document.querySelector("#records-import");
  const status = document.querySelector("#records-status");
  function renderImport() {
    if (franchise) {
      const fr = data.importedFranchiseRecords;
      importBtn.hidden = !canSave;
      importBtn.textContent = fr ? `Remove NFL franchise records (${fr.from}–${fr.through})` : `Import NFL franchise records (to ${Math.min(currentLeagueYear() - 1, 2025)})`;
      importBtn.title = fr ? "Takes the imported NFL franchise records back out (for every team)." : "Adds every franchise's NFL regular-season records (games, seasons, careers with the team) to its team view, marked NFL.";
      if (fr) document.querySelector("#records-note").textContent += ` Includes the franchise's NFL records ${fr.from}–${fr.through} (regular season, marked NFL). Careers with the team count from ${fr.from}; record seasons and games from before then are included where known.`;
      return;
    }
    const imp = data.importedRecords;
    importBtn.hidden = !canSave;
    importBtn.textContent = imp ? `Remove NFL records (${imp.from}–${imp.through})` : `Import NFL records (to ${currentLeagueYear() - 1})`;
    importBtn.title = imp ? "Takes the imported NFL records back out of the record book." : "Adds the NFL's top regular-season games, seasons and careers (since 1920) to the record book, marked NFL.";
    const note = document.querySelector("#records-note");
    if (imp) note.textContent += imp.from < 1999
      ? ` Includes NFL records ${imp.from}–${imp.through} (regular season, marked NFL). Before 1999 the single-game and rookie lists hold the record performances; tackles and tackles for loss count from 1999, sacks from 1982 (when they became official).`
      : ` Includes NFL records ${imp.from}–${imp.through} (regular season, marked NFL; careers count from ${imp.from}). Remove and import them again to get the records back to 1920.`;
  }
  function saveData(message) {
    try { writeStoredOffice(data); status.textContent = message; }
    catch (error) { status.textContent = /quota/i.test(`${error.name} ${error.message}`) ? "Browser storage is full, so that wasn't saved." : `Couldn't save: ${error.message}.`; try { data = readStoredOffice() || data; } catch { /* keep */ } }
    render();
  }
  importBtn.addEventListener("click", async () => {
    if (!canSave) return;
    try { data = readStoredOffice() || data; } catch { /* keep */ }
    if (franchise) {
      if (data.importedFranchiseRecords) {
        if (!(await confirmAction("Remove the imported NFL franchise records (for every team)? The league's own records stay.", { confirmLabel: "Remove franchise records", danger: true }))) return;
        delete data.importedFranchiseRecords;
        saveData("NFL franchise records removed. The league's own records are unchanged.");
        return;
      }
      importBtn.disabled = true;
      status.textContent = "Loading NFL franchise records…";
      try {
        data.importedFranchiseRecords = { from: 1999, through: 2025, importedAt: new Date().toISOString() }; // so the file loads
        await ensureFranchiseFile();
        if (typeof nflFranchiseRecords === "undefined") throw new Error("Couldn't load the NFL franchise records file");
        const last = Math.min(currentLeagueYear() - 1, nflFranchiseRecords.through);
        data.importedFranchiseRecords = { from: nflFranchiseRecords.from, through: last, importedAt: new Date().toISOString() };
        saveData(`Imported every franchise's NFL records ${nflFranchiseRecords.from}–${last} (with record seasons and games from before then). They're marked NFL; the league's own records still count.`);
      } catch (error) {
        delete data.importedFranchiseRecords;
        status.textContent = `${error.message}.`;
      }
      importBtn.disabled = false;
      return;
    }
    if (data.importedRecords) {
      if (!(await confirmAction("Remove the imported NFL records from the record book? The league's own records stay.", { confirmLabel: "Remove NFL records", danger: true }))) return;
      delete data.importedRecords;
      saveData("NFL records removed. The league's own records are unchanged.");
      return;
    }
    importBtn.disabled = true;
    status.textContent = "Loading NFL records…";
    try {
      if (typeof nflRecordBook === "undefined") {
        await new Promise((resolve, reject) => {
          const script = document.createElement("script");
          script.src = "nfl-records.js?v=71ba2383";
          script.onload = resolve;
          script.onerror = () => reject(new Error("Couldn't load the NFL records file"));
          document.head.append(script);
        });
      }
      const last = Math.min(currentLeagueYear() - 1, nflRecordBook.through);
      const views = {};
      for (const [v, byStat] of Object.entries(nflRecordBook.views)) {
        views[v] = {};
        for (const [k, list] of Object.entries(byStat)) views[v][k] = list.filter((e) => e.y <= last && (!e.y2 || e.y2 <= last));
      }
      data.importedRecords = { from: nflRecordBook.from, through: last, source: nflRecordBook.source, importedAt: new Date().toISOString(), views };
      saveData(`Imported NFL records ${nflRecordBook.from}–${last}. They're marked NFL; the league's own records still count.`);
    } catch (error) {
      status.textContent = `${error.message}.`;
    }
    importBtn.disabled = false;
  });

  window.addEventListener("storage", (event) => {
    if (event.key !== officeStorageKey) return;
    try { data = readStoredOffice() || data; rookieCache.clear(); ensureFranchiseFile().then(render); } catch { /* keep */ }
  });
  render();
  ensureFranchiseFile().then(render);
})();

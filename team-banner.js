// Team page banner: team colors, logo and name, staff, all-time record, playoff trips and Super Bowl titles; this
// season's record, division place, streak and point differential; the next game; arrows to the teams on either side.
(() => {
  const el = (id) => document.querySelector(`#${id}`);
  const ordinal = (n) => `${n}${(n % 100 >= 11 && n % 100 <= 13) ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th")}`;
  const recText = (r) => `${r.w}-${r.l}${r.t ? `-${r.t}` : ""}`;

  function render() {
    const team = typeof activeTeamId !== "undefined" ? activeTeamId : new URLSearchParams(location.search).get("team");
    const info = nflTeams.find(({ id }) => id === team);
    if (!info) return;
    const data = officeData;
    const banner = document.querySelector(".team-banner");
    const colors = typeof teamThemePalettes !== "undefined" ? teamThemePalettes[team] : null;
    if (colors) { banner.style.setProperty("--team-base", colors[0]); banner.style.setProperty("--team-accent", colors[1]); }
    // Watermark: the team's uploaded image (Admin › Banner watermarks), else its nickname.
    const mark = el("tb-watermark");
    const icon = data.teamBannerIcons?.[team];
    mark.classList.toggle("has-image", Boolean(icon));
    if (icon) mark.replaceChildren(Object.assign(document.createElement("img"), { src: icon, alt: "" }));
    else mark.textContent = info.name.split(" ").pop().toUpperCase();

    // Arrows: the teams before and after this one, alphabetically.
    const sorted = [...nflTeams].sort((a, b) => a.name.localeCompare(b.name));
    const at = sorted.findIndex(({ id }) => id === team);
    const prev = sorted[(at - 1 + sorted.length) % sorted.length], next = sorted[(at + 1) % sorted.length];
    Object.assign(el("tb-prev"), { href: `team.html?team=${prev.id}`, title: prev.name });
    Object.assign(el("tb-nextteam"), { href: `team.html?team=${next.id}`, title: next.name });

    // All-time (regular season) record and playoff trips: the real NFL seasons before the league began (nfl-team-history.js,
    // Super Bowl era), then the league's own seasons. Titles: every Super Bowl on the Super Bowls page.
    const first = leagueFirstSeason(data);
    const nfl = { w: 0, l: 0, t: 0, trips: 0, from: null, to: null };
    for (const [year, [w, l, t, po]] of Object.entries((typeof nflTeamHistory !== "undefined" && nflTeamHistory.teams[team]) || {})) {
      if (Number(year) >= first) continue;
      nfl.w += w; nfl.l += l; nfl.t += t; if (po) nfl.trips += 1;
      nfl.from = Math.min(nfl.from ?? Number(year), Number(year)); nfl.to = Math.max(nfl.to ?? 0, Number(year));
    }
    const league = { w: 0, l: 0, t: 0 };
    const seasonsSeen = new Set([...Object.keys(data.seasonRecords || {}).map(Number), data.standings?.season].filter(Boolean));
    let games = [];
    try { games = archivedGames(data); } catch { games = []; }
    for (const g of games) if (g.season) seasonsSeen.add(g.season);
    for (const season of seasonsSeen) {
      if (season < first) continue;
      const r = seasonRecordFor(data, team, season);
      if (r) { league.w += r.w; league.l += r.l; league.t += r.t; }
    }
    const all = { w: nfl.w + league.w, l: nfl.l + league.l, t: nfl.t + league.t };
    el("tb-alltime").textContent = all.w + all.l + all.t ? recText(all) : "0-0";
    const trips = new Set();
    for (let season = first; season <= leagueCurrentSeason(data); season += 1) if (leaguePlayoffTeams(data, season, games).has(team)) trips.add(season);
    el("tb-trips").textContent = String(nfl.trips + trips.size);
    const span = nfl.from ? `NFL ${nfl.from}–${nfl.to}: ` : "";
    el("tb-alltime").parentElement.title = `${span}${nfl.from ? `${recText(nfl)} · ` : ""}League (${first} on): ${recText(league)}. Regular season only.`;
    el("tb-trips").parentElement.title = `${span}${nfl.from ? `${nfl.trips} · ` : ""}League (${first} on): ${trips.size}`;
    el("tb-records").href = `record-book.html?team=${team}`;
    el("tb-titles").textContent = String((data.championships || []).filter((c) => c.champion === team).length);

    // This season.
    const rec = teamRecord(data, team);
    el("tb-record").textContent = recText(rec);
    const division = teamDivision(team);
    if (division) {
      const order = division.teams.map((id) => ({ teamId: id, record: teamRecord(data, id) })).sort(compareRecords);
      el("tb-rank").textContent = ordinal(order.findIndex((o) => o.teamId === team) + 1);
      el("tb-rank-label").textContent = `IN THE ${division.name.toUpperCase()}`;
    }
    el("tb-streak").textContent = rec.streak || "—";
    const played = rec.w + rec.l + rec.t;
    const diff = played ? (rec.pf - rec.pa) / played : null;
    el("tb-diff").textContent = diff === null ? "—" : `${diff > 0 ? "+" : ""}${diff.toFixed(1)}`;

    // Next game: this team's first scheduled game without a result.
    const season = data.standings?.season || currentLeagueYear();
    const upcoming = (data.schedule || []).filter((g) => g.season === season && !g.preseason && (g.away === team || g.home === team) && !resultForScheduled(data, g))
      .sort((a, b) => a.week - b.week || String(a.date || "").localeCompare(String(b.date || "")))[0];
    const match = el("tb-next-match");
    const when = el("tb-next-when");
    if (upcoming) {
      const home = upcoming.home === team;
      const opp = home ? upcoming.away : upcoming.home;
      const logo = document.createElement("img");
      logo.src = themeLogoUrl(opp);
      logo.alt = "";
      logo.width = 30; logo.height = 30;
      logo.addEventListener("error", () => logo.remove(), { once: true });
      match.replaceChildren(Object.assign(document.createElement("span"), { textContent: home ? "vs" : "@" }), logo, Object.assign(document.createElement("strong"), { textContent: opp }));
      const date = upcoming.date ? new Date(`${upcoming.date}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) : "";
      const week = upcoming.week > 18 ? ({ 19: "Wild Card", 20: "Divisional", 21: "Conference", 22: "Super Bowl" })[upcoming.week] : `Week ${upcoming.week}`;
      when.textContent = [week, date, upcoming.time].filter(Boolean).join(" · ");
      el("tb-next-game").title = `${teamName(team)} ${home ? "vs" : "at"} ${teamName(opp)}`;
    } else {
      match.textContent = "No game scheduled";
      when.textContent = "";
    }
  }
  document.addEventListener("DOMContentLoaded", render);
  window.addEventListener("storage", (event) => { if (event.key === officeStorageKey) setTimeout(render, 50); });
  globalThis.renderTeamBanner = render;
})();

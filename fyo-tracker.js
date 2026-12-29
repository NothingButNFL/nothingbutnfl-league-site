// Offseason › 5th-Year Options: every team's first-round picks with an option to decide this cycle, and past decisions.
// Rules, tiers and amounts come from league-core.js (fifthYearCandidates); teams decide on their team page.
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
  const statusSelect = document.querySelector("#fyt-status");
  const rowsBody = document.querySelector("#fyt-rows");

  const classYear = fifthYearClassYear(data);
  const gather = () => nflTeams.flatMap(({ id }) => fifthYearCandidates(data, id).map((c) => ({ ...c, teamId: id })));
  let items = gather();
  const statusOf = (c) => c.decision?.status || "pending";
  const statusText = { pending: "Pending", exercised: "Exercised", declined: "Declined" };

  function playerCell(player) {
    const td = el("td");
    const a = el("a", "player-name-link", player.name);
    a.href = profileUrl(player.id);
    td.append(a);
    return td;
  }
  function teamCell(teamId) {
    const td = el("td");
    const a = el("a", "", teamId);
    a.href = `team.html?team=${teamId}`;
    a.title = teamName(teamId);
    td.append(a);
    return td;
  }

  function render() {
    items = gather();
    const want = statusSelect.value;
    const counts = { pending: 0, exercised: 0, declined: 0 };
    for (const c of items) counts[statusOf(c)] += 1;
    const window = items[0]?.window || fifthYearWindow(data, classYear + 3);
    document.querySelector("#fyt-class").textContent = `${classYear} FIRST ROUND · OPTIONS FOR ${classYear + 4}`;
    const windowText = window.state === "open" ? `Open · decide by ${window.deadlineText}` : window.state === "early" ? `Opens after the ${classYear + 2} regular season` : `Closed ${window.deadlineText}`;
    const committed = items.filter((c) => c.decision?.status === "exercised").reduce((t, c) => t + (c.amount || 0), 0);
    const tiles = [[String(items.length), "Eligible players"], [String(counts.pending), "Pending"], [String(counts.exercised), "Exercised"],
      [String(counts.declined), "Declined"], [committed ? formatCurrency(committed) : "$0", `Guaranteed in ${classYear + 4}`], [window.deadlineText, windowText]];
    document.querySelector("#fyt-tiles").replaceChildren(...tiles.map(([big, small]) => { const d = el("div", "cp-tile"); d.append(el("strong", "", big), el("small", "", small)); return d; }));

    const shown = items.filter((c) => !want || statusOf(c) === want)
      .sort((a, b) => (Number(a.draft.pick) || 99) - (Number(b.draft.pick) || 99) || a.player.name.localeCompare(b.player.name));
    rowsBody.replaceChildren(...shown.map((c) => {
      const tr = el("tr", `fyt-row is-${statusOf(c)}`);
      const pos = String(seasonEntry(c.player, c.lastYear).position || c.player.position || "");
      const tierTd = el("td");
      tierTd.append(el("span", "", fifthYearTiers[c.tier]));
      if (!c.decision && c.projection) tierTd.title = `Projected ${fifthYearTiers[c.projection.tier]}: ${c.projection.why}`;
      const status = el("td");
      status.append(el("span", `fyt-badge is-${statusOf(c)}`, statusText[statusOf(c)]));
      if (c.decision?.date) status.append(el("small", "fyt-date", ` ${c.decision.date}`));
      const action = el("td");
      if (!c.decision && (siteCanManageTeam(c.teamId) || siteIsCommissioner())) {
        const a = el("a", "workspace-button", "Decide");
        a.href = `team.html?team=${c.teamId}#fifth-year`;
        action.append(a);
      }
      tr.append(playerCell(c.player), teamCell(c.teamId), el("td", "", pos),
        el("td", "", c.draft.pick ? `${c.draft.year} · Rd 1, #${c.draft.pick}` : `${c.draft.year || classYear} · Rd 1`),
        el("td", "", String(c.optionYear)), tierTd, el("td", "", Number.isInteger(c.amount) ? formatCurrency(c.amount) : "Set his position"), status, action);
      return tr;
    }));
    if (!shown.length) {
      const tr = el("tr");
      const td = el("td", "empty-state", items.length ? "No players with that status." : `No ${classYear} first-round picks found on any roster. Draft rounds come from player profiles (or the NFL roster data).`);
      td.colSpan = 9;
      tr.append(td);
      rowsBody.append(tr);
    }
    document.querySelector("#fyt-note").textContent = "Tier: a decision's tier, else the commissioner's choice, else the projection from his first three seasons (Pro Bowls and snap share; hover a tier to see why). Exercising makes the option season and his 4th-year base salary fully guaranteed.";

    const current = new Set(items.filter((c) => c.decision).map((c) => c.decision.id));
    const past = (data.fifthYearOptions || []).filter((o) => !current.has(o.id)).sort((a, b) => b.year - a.year || a.playerName.localeCompare(b.playerName));
    const history = document.querySelector("#fyt-history");
    history.replaceChildren(...past.map((o) => {
      const tr = el("tr");
      const name = el("td");
      if (o.playerId) { const a = el("a", "player-name-link", o.playerName); a.href = profileUrl(o.playerId); name.append(a); } else name.textContent = o.playerName;
      const decision = el("td");
      decision.append(el("span", `fyt-badge is-${o.status}`, statusText[o.status]));
      tr.append(name, teamCell(o.teamId), el("td", "", String(o.year)), el("td", "", fifthYearTiers[o.tier] || ""), el("td", "", formatCurrency(o.amount)), decision, el("td", "", o.date));
      return tr;
    }));
    if (!past.length) {
      const tr = el("tr");
      const td = el("td", "empty-state", "No earlier 5th-year option decisions yet.");
      td.colSpan = 7;
      tr.append(td);
      history.append(tr);
    }
  }
  // ---- Pro Bowl selections (commissioner): one checkbox per first-round pick per season of his first three ----
  const pbPanel = document.querySelector("#fyt-pb-panel");
  const pbClass = document.querySelector("#fyt-pb-class");
  const pbMsg = document.querySelector("#fyt-pb-msg");
  const isPb = (a) => /pro\s*bowl/i.test(a.award);
  function firstRounders(year) {
    return nflTeams.flatMap(({ id }) => (data.teams[id]?.roster || []).filter((p) => !isRetiredPlayer(p))
      .map((player) => ({ player, teamId: id, draft: fifthYearDraftInfo(player, id) })).filter((x) => x.draft.round === 1 && x.draft.year === year))
      .sort((a, b) => (Number(a.draft.pick) || 99) - (Number(b.draft.pick) || 99) || a.player.name.localeCompare(b.player.name));
  }
  function renderProBowls() {
    const year = Number(pbClass.value);
    const now = currentLeagueYear();
    const cols = [year, year + 1, year + 2].filter((y) => y <= now);
    const head = el("tr");
    head.append(...["PLAYER", "TEAM", "POS", "PICK", ...cols.map((y) => `${y} PRO BOWL`), "PROJECTED TIER"].map((t) => el("th", "", t)));
    document.querySelector("#fyt-pb-head").replaceChildren(head);
    const list = firstRounders(year);
    const cache = {};
    document.querySelector("#fyt-pb-rows").replaceChildren(...list.map(({ player, teamId, draft }) => {
      const tr = el("tr");
      const name = normalizePlayerName(player.name);
      const pos = String(seasonEntry(player, player.activeSeasons.at(-1))?.position || player.position || "");
      const proj = fifthYearProjection(data, player, year, cache);
      const tierTd = el("td", "", fifthYearTiers[proj.tier]);
      tierTd.title = proj.why;
      tr.append(playerCell(player), teamCell(teamId), el("td", "", pos), el("td", "", draft.pick ? `#${draft.pick}` : "Rd 1"));
      for (const season of cols) {
        const td = el("td");
        const box = el("input");
        box.type = "checkbox";
        box.checked = (data.awards || []).some((a) => isPb(a) && a.season === season && normalizePlayerName(a.winner) === name);
        box.setAttribute("aria-label", `${player.name}: ${season} Pro Bowl`);
        box.addEventListener("change", () => {
          if (box.checked) {
            data.awards = [...(data.awards || []), { id: newRecordId("award"), season, award: "Pro Bowl", winner: player.name.slice(0, awardTextLimits.winner), teamId,
              ...(pos ? { position: pos.slice(0, awardTextLimits.position) } : {}), notes: "Original ballot (entered on 5th-Year Options)" }];
          } else data.awards = (data.awards || []).filter((a) => !(isPb(a) && a.season === season && normalizePlayerName(a.winner) === name));
          try {
            writeStoredOffice(data);
            pbMsg.textContent = `${player.name}: ${box.checked ? "made" : "removed from"} the ${season} Pro Bowl. Projected tier: ${fifthYearTiers[fifthYearProjection(data, player, year, {}).tier]}.`;
            pbMsg.className = "fab-msg is-ok";
          } catch (error) {
            pbMsg.textContent = `Could not save: ${error.message}.`; pbMsg.className = "fab-msg is-error";
            try { data = readStoredOffice() || data; } catch { /* keep */ }
          }
          renderProBowls(); render();
        });
        td.append(box);
        tr.append(td);
      }
      tr.append(tierTd);
      return tr;
    }));
    if (!list.length) {
      const tr = el("tr"); const td = el("td", "empty-state", `No ${year} first-round picks found on any roster.`); td.colSpan = 5 + cols.length; tr.append(td);
      document.querySelector("#fyt-pb-rows").append(tr);
    }
  }
  if (typeof siteIsCommissioner === "function" && siteIsCommissioner()) {
    pbPanel.hidden = false;
    pbClass.append(...[classYear, classYear + 1].map((y) => new Option(`${y} draft`, String(y))));
    pbClass.addEventListener("change", renderProBowls);
    renderProBowls();
  }

  statusSelect.addEventListener("change", render);
  render();
})();

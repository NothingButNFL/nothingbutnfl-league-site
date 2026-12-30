// League History → Promise Tracker: every team's contract promises (league-core.js promiseStatus, checked against the
// season) and its trust % (teamTrust). Commissioners can add promises from other contracts, set a promise kept /
// broken / void by hand (custom promises need it), or delete one.
(() => {
  const ptTeam = document.querySelector("#pt-team");
  const ptFilter = document.querySelector("#pt-filter");
  const ptStatus = document.querySelector("#pt-status");
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  let data;
  const load = () => { try { data = readStoredOffice() || emptyOfficeData(); } catch { data = emptyOfficeData(); ptStatus.textContent = "Saved league data could not be read."; } };
  load();
  const me = typeof siteMe === "function" ? siteMe() : {};
  const isCommish = typeof siteIsCommissioner === "function" && siteIsCommissioner();
  const canSave = typeof siteMayEditPage === "function" ? siteMayEditPage() : true;
  const save = (text) => {
    try { writeStoredOffice(data); load(); ptStatus.textContent = text; render(); return true; }
    catch (error) { ptStatus.textContent = `Could not save: ${error.message}.`; return false; }
  };
  const statusText = { active: "Open", kept: "Kept", broken: "Broken", void: "Void", review: "Needs a ruling" };
  const trustClass = (t) => (t >= 90 ? "is-high" : t >= 70 ? "is-mid" : "is-low");

  ptTeam.append(...nflTeams.map(({ id, name }) => new Option(`${name} (${id})`, id)));
  ptTeam.value = nflTeams.some((t) => t.id === me.teamId) ? me.teamId : nflTeams[0].id;
  try { const want = new URLSearchParams(location.search).get("team"); if (nflTeams.some((t) => t.id === want)) ptTeam.value = want; } catch { /* none */ }

  function render() {
    const team = ptTeam.value;
    const tr = teamTrust(data, team);
    const trust = document.querySelector("#pt-trust");
    const ring = el("div", `pt-trust-ring ${trustClass(tr.trust)}`);
    ring.style.setProperty("--pct", tr.trust);
    ring.append(el("strong", "", `${tr.trust}%`), el("small", "", "TRUST"));
    const facts = el("div", "pt-trust-facts");
    facts.append(el("h3", "", teamName(team)), el("p", "", `${tr.kept} kept · ${tr.broken} broken · ${tr.active} open`),
      el("p", "fab-sub", tr.trust >= 100 ? "Spotless. Free agents trust this front office fully." : tr.trust >= 80 ? "Mostly trusted. A broken promise or two." : "Players have heard this before. Trust is hurting this team in free agency."));
    trust.replaceChildren(ring, facts);

    const want = ptFilter.value;
    const list = (data.promises || []).filter((p) => p.teamId === team).map((p) => ({ p, s: promiseStatus(data, p) }))
      .filter(({ s }) => want === "all" || (want === "open" ? ["active", "review"].includes(s.status) : s.status === want))
      .sort((a, b) => b.p.season - a.p.season || String(b.p.createdAt).localeCompare(String(a.p.createdAt)));
    document.querySelector("#pt-list").replaceChildren(...list.map(({ p, s }) => {
      const card = el("article", `pt-card is-${s.status}`);
      const top = el("div", "pt-card-top");
      top.append(el("span", `pt-chip is-${s.status}`, statusText[s.status] || s.status), el("strong", "", promiseText(p)));
      const who = el("p", "pt-who", `${p.playerName} · ${p.season} season · ${p.source === "bid" ? "free agent bid" : "added by the commissioner"}${p.by ? ` · ${p.by}` : ""}`);
      const prog = el("p", "pt-progress", s.progress);
      card.append(top, who, prog);
      if (s.pct !== undefined && s.status === "active") {
        const bar = el("div", "pt-bar"); const fill = el("i"); fill.style.width = `${Math.round(s.pct * 100)}%`; bar.append(fill); card.append(bar);
      }
      if (isCommish && canSave) {
        const tools = el("div", "pt-tools");
        const sel = el("select");
        sel.append(new Option(`Automatic (${statusText[promiseStatus(data, { ...p, status: undefined }).status]})`, ""), new Option("Kept", "kept"), new Option("Broken", "broken"), new Option("Void (doesn't count)", "void"));
        sel.value = p.status || "";
        sel.setAttribute("aria-label", "Set this promise");
        sel.addEventListener("change", () => {
          const rec = (data.promises || []).find((x) => x.id === p.id);
          if (!rec) return;
          if (sel.value) Object.assign(rec, { status: sel.value, setBy: String(me.name || "Commissioner").slice(0, 70), setAt: new Date().toISOString() });
          else { delete rec.status; delete rec.setBy; delete rec.setAt; delete rec.note; }
          save(`${promiseText(p)} (${p.playerName}): ${sel.value ? statusText[sel.value].toLowerCase() : "back to automatic"}.`);
        });
        const del = el("button", "workspace-button", "Delete");
        del.type = "button";
        del.addEventListener("click", async () => {
          if (!(await confirmAction(`Delete the promise "${promiseText(p)}" to ${p.playerName}? It stops counting toward the ${teamName(p.teamId)}' trust.`, { confirmLabel: "Delete", danger: true }))) return;
          data.promises = (data.promises || []).filter((x) => x.id !== p.id);
          save("Promise deleted.");
        });
        tools.append(sel, del);
        card.append(tools);
      }
      return card;
    }));
    const empty = document.querySelector("#pt-empty");
    empty.hidden = list.length > 0;
    empty.textContent = (data.promises || []).some((p) => p.teamId === team) ? "No promises match this filter." : `The ${teamName(team)} haven't made any promises yet.`;

    const rows = nflTeams.map(({ id }) => ({ id, ...teamTrust(data, id) })).sort((a, b) => b.trust - a.trust || b.kept - a.kept || a.id.localeCompare(b.id));
    document.querySelector("#pt-league").replaceChildren(...rows.map((r) => {
      const tr = el("tr", r.id === team ? "is-mine" : "");
      const name = el("td"); const a = el("a", "", teamName(r.id)); a.href = `?team=${r.id}`;
      a.addEventListener("click", (ev) => { ev.preventDefault(); ptTeam.value = r.id; render(); });
      name.append(a);
      tr.append(name, el("td", `pt-pct ${trustClass(r.trust)}`, `${r.trust}%`), el("td", "", String(r.kept)), el("td", "", String(r.broken)), el("td", "", String(r.active)));
      return tr;
    }));
  }

  // Commissioner: add a promise by hand.
  function renderAdd() {
    const box = document.querySelector("#pt-add");
    const f = { team: ptTeam.value, player: "", season: currentLeagueYear(), type: "wins", target: 10, round: "playoffs", stat: "rushYds", text: "" };
    const draw = () => {
      const row = el("div", "pt-add-row");
      const team = el("select"); team.append(...nflTeams.map(({ id }) => new Option(id, id))); team.value = f.team;
      team.addEventListener("change", () => { f.team = team.value; f.player = ""; draw(); });
      const pl = el("select");
      const roster = (data.teams[f.team]?.roster || []).filter((p) => !isRetiredPlayer(p)).sort((a, b) => a.name.localeCompare(b.name));
      pl.append(new Option("Player…", ""), ...roster.map((p) => new Option(p.name, p.id))); pl.value = f.player;
      pl.addEventListener("change", () => { f.player = pl.value; });
      const season = el("input"); season.type = "number"; season.min = "2020"; season.max = "2100"; season.value = f.season; season.setAttribute("aria-label", "Season");
      season.addEventListener("input", () => { f.season = Number(season.value); });
      const type = el("select"); type.append(...Object.entries(promiseTypes).map(([k, v]) => new Option(v.label, k))); type.value = f.type;
      type.addEventListener("change", () => { f.type = type.value; draw(); });
      row.append(label("Team", team), label("Player", pl), label("Season", season), label("Promise", type));
      const need = promiseTypes[f.type].needs;
      if (need === "target" || need === "stat") { const n = el("input"); n.type = "number"; n.min = "1"; n.value = f.target; n.addEventListener("input", () => { f.target = Number(n.value); }); row.append(label(need === "stat" ? "Number" : f.type === "wins" ? "Wins" : "Games", n)); }
      if (need === "stat") { const st = el("select"); st.append(...Object.entries(promiseStats).map(([k, v]) => new Option(v, k))); st.value = f.stat; st.addEventListener("change", () => { f.stat = st.value; }); row.append(label("Stat", st)); }
      if (need === "round") { const r = el("select"); r.append(...Object.entries(promiseRounds).map(([k, v]) => new Option(v[1], k))); r.value = f.round; r.addEventListener("change", () => { f.round = r.value; }); row.append(label("Round", r)); }
      if (need === "text") { const t = el("input"); t.type = "text"; t.maxLength = 160; t.value = f.text; t.addEventListener("input", () => { f.text = t.value; }); row.append(label("Promise", t)); }
      const add = el("button", "button button-lime", "Add promise"); add.type = "button";
      const msg = el("p", "fab-msg");
      add.addEventListener("click", () => {
        const player = roster.find((p) => p.id === f.player);
        if (!player) { msg.textContent = "Pick a player."; msg.className = "fab-msg is-error"; return; }
        if (!isIntegerInRange(f.season, 2000, 2100)) { msg.textContent = "Enter the season."; msg.className = "fab-msg is-error"; return; }
        const terms = cleanPromiseTerms({ type: f.type, ...(need === "target" || need === "stat" ? { target: f.target } : {}), ...(need === "stat" ? { stat: f.stat } : {}), ...(need === "round" ? { round: f.round } : {}), ...(need === "text" ? { text: f.text } : {}) });
        const bad = promiseTermsProblem(terms);
        if (bad) { msg.textContent = bad; msg.className = "fab-msg is-error"; return; }
        data.promises = [...(data.promises || []), { id: newRecordId("promise"), season: f.season, teamId: f.team, playerName: player.name.slice(0, 70), playerId: player.id, ...terms,
          createdAt: new Date().toISOString(), by: String(me.name || "Commissioner").slice(0, 70), source: "manual" }];
        if (save(`Promise added: ${promiseText(terms)} (${player.name}, ${teamName(f.team)}).`)) { ptTeam.value = f.team; render(); }
      });
      box.replaceChildren(row, add, msg);
    };
    const label = (text, input) => { const l = el("label", "", text); l.append(input); return l; };
    draw();
  }

  ptTeam.addEventListener("change", render);
  ptFilter.addEventListener("change", render);
  if (isCommish && canSave) { document.querySelector("#pt-add-panel").hidden = false; renderAdd(); }
  window.addEventListener("storage", (ev) => { if (ev.key === officeStorageKey || ev.key === null) { load(); render(); } });
  render();
})();

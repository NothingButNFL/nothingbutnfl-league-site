// Playoff bracket (Standings › Playoffs). The bracket itself is worked out in league-core.js (playoffBracket);
// this draws it: AFC on the left, NFC on the right, the Super Bowl in the middle. Admins can set the seeds by hand.
let pbEditingSeeds = false;
let pbStatus = ""; // shown once at the top of the bracket after a save

function pbEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function pbLogo(teamId) {
  const logo = pbEl("span", "team-monogram pb-logo");
  const team = nflTeams.find(({ id }) => id === teamId);
  const image = document.createElement("img");
  image.src = `https://a.espncdn.com/i/teamlogos/nfl/500/${team?.logo || ""}.png`;
  image.alt = "";
  image.loading = "lazy";
  image.addEventListener("error", () => { image.remove(); logo.textContent = teamId; }, { once: true });
  logo.append(image);
  return logo;
}

const pbShortName = (teamId) => teamName(teamId).split(" ").slice(-1)[0];

function pbTeamRow(side, m, placeholder) {
  const row = pbEl("div", "pb-team");
  if (!side) {
    row.classList.add("is-tbd");
    row.append(pbEl("span", "pb-seed", ""), pbEl("span", "pb-tbd", placeholder || "TBD"));
    return row;
  }
  if (m?.winner) row.classList.add(m.winner.team === side.team ? "is-winner" : "is-loser");
  const name = pbEl("a", "pb-name");
  name.href = `team.html?team=${encodeURIComponent(side.team)}`;
  name.append(pbEl("b", "", side.team), pbEl("span", "pb-nick", pbShortName(side.team)));
  row.append(pbEl("span", "pb-seed", String(side.seed)), pbLogo(side.team), name);
  if (m?.game) row.append(pbEl("strong", "pb-score", String(m.game.teams.find((t) => t.team === side.team)?.score ?? "")));
  return row;
}

function pbMatch(m, { label, placeholderTop, placeholderBottom } = {}) {
  const card = pbEl("article", `pb-match${m.winner ? " is-final" : ""}`);
  const meta = pbEl("div", "pb-meta");
  const when = m.scheduled?.date ? new Date(`${m.scheduled.date}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) : "";
  meta.append(pbEl("span", "", label || playoffRoundNames[m.week]));
  if (m.game) {
    const link = pbEl("a", "pb-box", m.winner ? "Final" : "Box score");
    link.href = `boxscore.html?id=${encodeURIComponent(m.game.id)}`;
    meta.append(link);
  } else if (when || m.scheduled?.time) meta.append(pbEl("span", "pb-when", [when, m.scheduled?.time].filter(Boolean).join(" · ")));
  card.append(meta, pbTeamRow(m.top, m, placeholderTop), pbTeamRow(m.bottom, m, placeholderBottom));
  return card;
}

function pbBye(side) {
  const card = pbEl("article", "pb-match pb-bye");
  card.append(pbEl("div", "pb-meta", "First-round bye"), pbTeamRow(side, null));
  return card;
}

function pbColumn(title, cards, className = "") {
  const col = pbEl("div", `pb-col ${className}`.trim());
  col.append(pbEl("h4", "pb-col-title", title), ...cards.map((c) => { const slot = pbEl("div", "pb-slot"); slot.append(c); return slot; }));
  return col;
}

function pbConferenceColumns(conf, b) {
  const c = b[conf];
  const wc = pbColumn("Wild Card", [pbBye(c.bye), ...c.wildCard.map((m) => pbMatch(m))], "pb-wc");
  const div = pbColumn("Divisional", [
    pbMatch(c.divisional[0], { placeholderBottom: "Lowest seed left" }),
    pbMatch(c.divisional[1], { placeholderTop: "Wild Card winner", placeholderBottom: "Wild Card winner" })
  ], "pb-div");
  const champ = pbColumn(`${conf} Championship`, [pbMatch(c.championship, { label: `${conf} Championship`, placeholderTop: "Divisional winner", placeholderBottom: "Divisional winner" })], "pb-conf");
  return conf === "AFC" ? [wc, div, champ] : [champ, div, wc];
}

function pbSeedEditor(b) {
  const panel = pbEl("div", "pb-seed-editor management-panel");
  panel.append(pbEl("p", "pb-seed-help", "Pick each conference's seven playoff teams in seed order. Seeds 1–4 are normally the division winners and 5–7 the wild cards."));
  const grid = pbEl("div", "pb-seed-grid");
  for (const conf of ["AFC", "NFC"]) {
    const col = pbEl("fieldset", "pb-seed-col");
    col.append(pbEl("legend", "", conf));
    const ids = nflDivisions.filter((d) => d.conference === conf).flatMap((d) => d.teams).sort((x, y) => teamName(x).localeCompare(teamName(y)));
    b.seeds[conf].forEach((teamId, i) => {
      const label = pbEl("label", "", `${i + 1}`);
      const select = document.createElement("select");
      select.dataset.conf = conf;
      select.dataset.seed = String(i);
      select.append(...ids.map((id) => new Option(`${teamName(id)} (${id})`, id)));
      select.value = teamId;
      label.append(select);
      col.append(label);
    });
    grid.append(col);
  }
  const actions = pbEl("div", "pb-seed-actions");
  const save = pbEl("button", "button button-lime", "Save seeds");
  save.type = "button";
  save.dataset.pb = "save-seeds";
  const auto = pbEl("button", "workspace-button", "Use the standings");
  auto.type = "button";
  auto.dataset.pb = "auto-seeds";
  auto.hidden = b.seeds.source === "standings";
  const cancel = pbEl("button", "workspace-button", "Cancel");
  cancel.type = "button";
  cancel.dataset.pb = "cancel-seeds";
  actions.append(save, auto, cancel);
  panel.append(grid, actions);
  return panel;
}

function renderPlayoffBracket(panel, data, canSave) {
  const b = playoffBracket(data);
  const wrap = pbEl("div", "pb-wrap");
  const head = pbEl("div", "pb-head");
  const phase = leaguePhase(data).id;
  const projected = b.seeds.source !== "set" && !b.games && phase !== "postseason";
  head.append(pbEl("p", "pb-sub", projected
    ? `${b.season} playoff picture if the season ended today. Seeds follow the standings.`
    : `${b.season} playoffs · seeds ${b.seeds.source === "set" ? "set by the commissioner" : b.seeds.source === "locked" ? "locked from the standings when the playoffs began" : "from the regular-season standings"}.`));
  if (canSave) {
    const edit = pbEl("button", `workspace-button${pbEditingSeeds ? " is-active" : ""}`, pbEditingSeeds ? "Close seeds" : "Set seeds");
    edit.type = "button";
    edit.dataset.pb = "toggle-seeds";
    head.append(edit);
  }
  wrap.append(head);
  if (pbStatus) { wrap.append(pbEl("p", "workspace-status pb-status", pbStatus)); pbStatus = ""; }
  if (pbEditingSeeds && canSave) wrap.append(pbSeedEditor(b));
  if (b.champion) {
    const banner = pbEl("div", "pb-champion");
    banner.append(pbLogo(b.champion.team), pbEl("div", "", ""));
    banner.lastChild.append(pbEl("span", "pb-champion-kicker", `${b.season} Super Bowl Champions`), pbEl("strong", "", teamName(b.champion.team)));
    wrap.append(banner);
  }
  const grid = pbEl("div", "pb-grid");
  const sb = pbColumn("Super Bowl", [pbMatch(b.superBowl, { placeholderTop: "AFC champion", placeholderBottom: "NFC champion" })], "pb-sb");
  const confLabel = (conf) => { const l = pbEl("div", `pb-conf-label pb-conf-${conf.toLowerCase()}`, conf === "AFC" ? "American Football Conference" : "National Football Conference"); return l; };
  const afc = pbEl("div", "pb-half pb-half-afc");
  afc.append(confLabel("AFC"), ...pbConferenceColumns("AFC", b));
  const nfc = pbEl("div", "pb-half pb-half-nfc");
  nfc.append(confLabel("NFC"), ...pbConferenceColumns("NFC", b));
  grid.append(afc, sb, nfc);
  wrap.append(grid);
  panel.append(wrap);
}

// Seed editor actions (delegated from the standings panel).
function handlePlayoffClick(event, data, save, rerender) {
  const button = event.target.closest("[data-pb]");
  if (!button) return false;
  const action = button.dataset.pb;
  if (action === "toggle-seeds" || action === "cancel-seeds") { pbEditingSeeds = action === "toggle-seeds" ? !pbEditingSeeds : false; rerender(); return true; }
  if (action === "auto-seeds") {
    delete data.playoffSeeds;
    pbEditingSeeds = false;
    save("Playoff seeds now follow the standings.");
    rerender();
    return true;
  }
  if (action === "save-seeds") {
    const seeds = { season: playoffSeason(data), AFC: [], NFC: [] };
    document.querySelectorAll(".pb-seed-editor select[data-conf]").forEach((s) => { seeds[s.dataset.conf][Number(s.dataset.seed)] = s.value; });
    const dupe = ["AFC", "NFC"].find((c) => new Set(seeds[c]).size !== 7);
    if (dupe) { pbStatus = `Each ${dupe} team can only have one seed. Nothing was saved.`; rerender(); return true; }
    data.playoffSeeds = seeds;
    pbEditingSeeds = false;
    save(`Playoff seeds saved for ${seeds.season}.`);
    rerender();
    return true;
  }
  return false;
}

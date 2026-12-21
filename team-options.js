// Team page › 5th-Year Options: this team's first-round picks with an option to exercise or decline.
// Rules and amounts live in league-core.js (fifthYearCandidates, fifthYearAmounts, decideFifthYearOption).
function fyoEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Draft rounds for players without one in their profile come from the NFL roster snapshot, loaded the first time
// this tab opens (it's large, so team pages don't load it up front).
let fyoSnapshot = typeof nflExperienceSnapshot !== "undefined" ? "ready" : "";
function fyoLoadSnapshot() {
  if (fyoSnapshot) return;
  fyoSnapshot = "loading";
  const script = document.createElement("script");
  script.src = "nfl-experience.js";
  script.onload = () => { fyoSnapshot = "ready"; nflExperienceIndex = null; renderFifthYear(); };
  script.onerror = () => { fyoSnapshot = "failed"; renderFifthYear(); };
  document.head.append(script);
}

function renderFifthYear() {
  const list = document.querySelector("#fyo-list");
  if (!list) return;
  fyoLoadSnapshot();
  if (fyoSnapshot === "loading") { list.replaceChildren(fyoEl("p", "empty-state", "Loading draft details…")); return; }
  const items = fifthYearCandidates(officeData, activeTeamId);
  const editable = siteMayEditPage();
  const commissioner = siteIsCommissioner();
  const classYear = fifthYearClassYear(officeData);
  const head = fyoEl("p", "fa-offer-meta", `This cycle: ${classYear} first-round picks (options for ${classYear + 4}).`);
  // Two players with the same draft year, round and pick: one has the wrong draft details (fix it on his profile).
  const dupes = draftSlotDuplicates(officeData);
  const warn = [];
  if (dupes.length && (editable || commissioner)) {
    const box = fyoEl("div", "fyo-dupes");
    box.append(fyoEl("strong", "", `⚠ ${dupes.length} draft slot${dupes.length === 1 ? " is" : "s are"} shared by more than one player. Fix the draft year, round or pick on the wrong player's profile:`));
    const ul = fyoEl("ul", "");
    for (const g of dupes) {
      const li = fyoEl("li", "", `${g.year} round ${g.round}, pick ${g.pick}: `);
      g.players.forEach(({ player, teamId }, i) => {
        const a = fyoEl("a", "player-name-link", `${player.name} (${teamId})`);
        a.href = profileUrl(player.id);
        a.addEventListener("click", (event) => { event.preventDefault(); openPlayerPopup(player.id, () => { officeData = readStoredOffice() || officeData; renderFifthYear(); }); });
        li.append(...(i ? [", ", a] : [a]));
      });
      ul.append(li);
    }
    box.append(ul);
    warn.push(box);
  }
  if (!items.length) {
    list.replaceChildren(head, ...warn, fyoEl("p", "empty-state", `No ${classYear} first-round picks on this roster. Only the ${classYear} draft's first round is eligible this cycle.`));
    return;
  }
  list.replaceChildren(head, ...warn, ...items.map((c) => {
    const { player, decision } = c;
    const row = fyoEl("article", `rfa-row fyo-row${decision ? ` is-${decision.status}` : ""}`);
    row.dataset.playerId = player.id;
    const body = fyoEl("div", "rfa-row-body");
    const link = fyoEl("a", "player-name-link", player.name);
    link.href = profileUrl(player.id);
    const pos = seasonEntry(player, c.lastYear).position || player.position || "";
    const draft = c.draft?.round ? `${c.draft.year ? `${c.draft.year} ` : ""}round ${c.draft.round}${c.draft.pick ? `, pick ${c.draft.pick}` : ""}` : "";
    body.append(link, fyoEl("span", "fao-group-meta", [pos, draft].filter(Boolean).join(" · ")));
    // Tier: the commissioner picks it; everyone else sees it.
    if (commissioner && editable && !decision) {
      const select = fyoEl("select", "fyo-tier");
      select.setAttribute("aria-label", `${player.name} 5th-year option tier`);
      for (const [key, label] of Object.entries(fifthYearTiers)) {
        const amount = c.group ? fifthYearAmounts(officeData, c.group)[key] : null;
        select.append(new Option(`${label}${amount !== null ? ` · ${formatCurrency(amount)}` : ""}`, key));
      }
      select.value = c.tier;
      select.dataset.fyoTier = "1";
      body.append(select);
    } else body.append(fyoEl("span", "fa-restricted is-rfa", fifthYearTiers[c.tier]));
    // Projection from his first three seasons (Pro Bowls, snap %).
    const pr = c.projection;
    if (pr && !decision) {
      const proj = fyoEl("p", "fa-offer-meta fyo-projection");
      proj.append(fyoEl("strong", "", `Projected: ${fifthYearTiers[pr.tier]}${c.projectedAmount !== null ? ` · ${formatCurrency(c.projectedAmount)}` : ""}`),
        ` — ${pr.why}${pr.estimated.some(Boolean) ? " (* estimated from the games he played in the box scores; enter real snap % on Proven Performance Escalators)" : ""}${c.tierSet && c.tier !== pr.tier ? `. The commissioner set ${fifthYearTiers[c.tier]}.` : ""}`);
      body.append(proj);
    }
    body.append(fyoEl("span", "rfa-amount", c.amount !== null ? `${c.optionYear} option ${formatCurrency(c.amount)}` : "Set his position to work out the amount"));
    body.append(fyoEl("p", "fa-offer-meta", decision
      ? (decision.status === "exercised" ? `Exercised ${decision.date}: on the ${decision.year} salary sheet, fully guaranteed.` : `Declined ${decision.date}: he becomes a free agent after ${decision.year - 1}.`)
      : `His rookie deal ends after ${c.lastYear}. Exercising adds ${c.optionYear} at ${c.amount !== null ? formatCurrency(c.amount) : "his tier's amount"}, fully guaranteed, and guarantees his ${c.lastYear} base salary.${commissioner ? "" : " The commissioner sets his tier."}`));
    if (!decision) body.append(fyoEl("p", `fyo-window is-${c.window.state}`, c.window.state === "closed" ? `${c.window.text} The option wasn't exercised, so he becomes a free agent after ${c.lastYear}.` : c.window.text));
    row.append(body);
    if (editable && !decision) {
      const actions = fyoEl("div", "fao-actions");
      const outside = c.window.state !== "open";
      const btn = (label, action, cls) => {
        const b = fyoEl("button", cls, label); b.type = "button"; b.dataset.fyoAction = action;
        b.disabled = c.amount === null || (outside && !commissioner);
        if (outside) b.title = commissioner ? `Outside the window (${c.window.text}) — as commissioner you can still decide it.` : c.window.text;
        return b;
      };
      actions.append(btn("Exercise option", "exercise", "button button-lime"), btn("Decline", "decline", "workspace-button"));
      row.append(actions);
    }
    return row;
  }));
}
globalThis.renderFifthYear = renderFifthYear;

document.querySelector("#fyo-list")?.addEventListener("change", (event) => {
  const select = event.target.closest("[data-fyo-tier]");
  if (!select || !siteIsCommissioner() || !siteMayEditPage()) return;
  const playerId = select.closest("[data-player-id]").dataset.playerId;
  officeData.fifthYearTiers = { ...(officeData.fifthYearTiers || {}), [playerId]: select.value };
  if (select.value === "basic") delete officeData.fifthYearTiers[playerId];
  const player = officeData.teams[activeTeamId].roster.find((p) => p.id === playerId);
  saveOfficeData(`${player?.name || "Player"}: 5th-year option tier set to ${fifthYearTiers[select.value]}.`);
  renderFifthYear();
});

document.querySelector("#fyo-list")?.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-fyo-action]");
  if (!button || !siteMayEditPage()) return;
  const playerId = button.closest("[data-player-id]").dataset.playerId;
  const c = fifthYearCandidates(officeData, activeTeamId).find((x) => x.player.id === playerId);
  if (!c) return;
  const exercise = button.dataset.fyoAction === "exercise";
  const override = c.window.state !== "open";
  if (override && !siteIsCommissioner()) { workspaceStatus.textContent = c.window.text; return; }
  const ok = await confirmAction((override ? `Outside the 5th-year option window (${c.window.text}) — you're deciding this as commissioner. ` : "") + (exercise
    ? `Exercise ${c.player.name}'s 5th-year option? He's on your ${c.optionYear} salary sheet at ${formatCurrency(c.amount)} (${fifthYearTiers[c.tier]} tier), fully guaranteed, and his ${c.lastYear} base salary becomes guaranteed. This can't be undone here.`
    : `Decline ${c.player.name}'s 5th-year option? He becomes a free agent after the ${c.lastYear} season (you can still extend him before then).`),
    { confirmLabel: exercise ? "Exercise option" : "Decline option", danger: !exercise });
  if (!ok) return;
  const result = decideFifthYearOption(officeData, activeTeamId, playerId, exercise, localDateString(), { override });
  if (result.error) { workspaceStatus.textContent = result.error; return; }
  saveOfficeData(exercise ? `${c.player.name}'s ${c.optionYear} option exercised: ${formatCurrency(c.amount)}, fully guaranteed.` : `${c.player.name}'s 5th-year option declined.`);
  renderFrontOffice();
});

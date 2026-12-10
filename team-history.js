// Team page › Team Actions › Franchise History: how many times this franchise has won each award (League History ›
// Awards, under today's name or an older one linked to it), and every winner, newest first.
function fhEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderFranchiseHistory() {
  const totals = document.querySelector("#fh-totals");
  const box = document.querySelector("#fh-awards");
  if (!totals || !box) return;
  const team = activeTeamId;
  const won = (officeData.awards || []).filter((a) => a.teamId === team);
  const titles = (officeData.championships || []).filter((c) => c.champion === team).map((c) => c.season).sort((a, b) => b - a);
  // The league's awards in their usual order, then any others by name.
  const order = (name) => { const i = awardPresets.indexOf(name); return i === -1 ? awardPresets.length : i; };
  const groups = new Map();
  for (const a of won) {
    if (!groups.has(a.award)) groups.set(a.award, []);
    groups.get(a.award).push(a);
  }
  const awards = [...groups.keys()].sort((a, b) => order(a) - order(b) || a.localeCompare(b));

  const chip = (label, count, title) => {
    const card = fhEl("article", "cap-stat fh-total");
    card.append(fhEl("span", "", label.toUpperCase()), fhEl("strong", "", String(count)));
    if (title) card.title = title;
    return card;
  };
  totals.replaceChildren(
    chip("Super Bowl titles", titles.length, titles.length ? titles.join(", ") : "None yet"),
    chip("Awards won", won.length),
    ...awards.map((name) => chip(awardDetails(name)?.short || name, groups.get(name).length, name))
  );

  if (!won.length) {
    box.replaceChildren(fhEl("p", "empty-state", `No awards recorded for the ${teamName(team)} yet. Awards are added under League History › Awards.`));
    return;
  }
  box.replaceChildren(...awards.map((name) => {
    const list = groups.get(name).sort((a, b) => b.season - a.season);
    const section = fhEl("section", "fh-award");
    const head = fhEl("h4", "fh-award-head");
    head.append(fhEl("span", "", name), fhEl("span", "fa-offer-count", String(list.length)));
    const about = awardDetails(name)?.about;
    section.append(head);
    if (about) section.append(fhEl("p", "fh-award-about", about));
    const ul = fhEl("ul", "fh-winners");
    for (const a of list) {
      const li = fhEl("li", "fh-winner");
      li.append(fhEl("span", "fh-season", String(a.season)));
      const found = findPlayerByName(officeData, a.winner, team);
      if (found?.player?.id) li.append(Object.assign(fhEl("a", "fh-name", a.winner), { href: profileUrl(found.player.id) }));
      else li.append(fhEl("span", "fh-name", a.winner));
      const meta = [a.position, a.teamText].filter(Boolean).join(" · ");
      if (meta) li.append(fhEl("small", `fh-meta${a.teamText ? " award-old-team" : ""}`, meta));
      ul.append(li);
    }
    section.append(ul);
    return section;
  }));
}
globalThis.renderFranchiseHistory = renderFranchiseHistory;

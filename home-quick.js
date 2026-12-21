// Home page Quick Links: for a signed-in member with a team, a card for their team (its colors and logo, linking to
// the team page) and buttons to its Depth Chart and Player Ratings tabs.
(function renderHomeQuick() {
  const box = document.querySelector("#home-quick");
  if (!box || typeof siteMe !== "function") return;
  const teamId = String(siteMe().teamId || "").toUpperCase();
  const team = nflTeams.find((t) => t.id === teamId);
  if (!team) { box.hidden = true; return; }
  const el = (tag, className, text) => { const n = document.createElement(tag); if (className) n.className = className; if (text != null) n.textContent = text; return n; };
  const head = el("h3", "home-quick-title", "Quick links");
  head.id = "home-quick-title";
  const card = el("a", "home-quick-team");
  card.href = `team.html?team=${teamId}`;
  const colors = typeof teamThemePalettes !== "undefined" ? teamThemePalettes[teamId] : null;
  if (colors) { box.style.setProperty("--team-base", colors[0]); box.style.setProperty("--team-accent", colors[1]); }
  const logo = el("span", "home-quick-logo");
  const img = el("img");
  img.src = themeLogoUrl(teamId); img.alt = ""; img.width = 44; img.height = 44;
  img.addEventListener("error", () => { logo.textContent = teamId; img.remove(); }, { once: true });
  logo.append(img);
  const words = el("span", "home-quick-words");
  words.append(el("small", "", "Your team"), el("strong", "", team.name));
  const nick = el("span", "home-quick-nick", team.name.split(" ").pop());
  nick.setAttribute("aria-hidden", "true");
  card.append(logo, words, nick);
  const tile = (hash, title, sub, icon) => {
    const a = el("a", "home-quick-tile");
    a.href = `team.html?team=${teamId}#${hash}`;
    const i = el("span", "home-quick-icon");
    i.innerHTML = icon; // fixed inline SVG, no data
    a.append(i, el("strong", "", title), el("span", "", sub));
    return a;
  };
  const depthIcon = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M4 4h16v3H4zm0 6.5h11v3H4zM4 17h7v3H4z"/></svg>';
  const ratingsIcon = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z"/></svg>';
  const tiles = el("div", "home-quick-tiles");
  tiles.append(tile("depth-chart", "Depth Chart", "Starters & backups", depthIcon), tile("ratings", "Player Ratings", "Ratings & upgrades", ratingsIcon));
  box.replaceChildren(head, card, tiles);
  box.hidden = false;
})();

// Applies new EA ratings when they're out (league-core.js eaAutoApply).
if (typeof eaAutoApply === "function") eaAutoApply();
// Expired waivers are processed on their own (league-core.js waiverAutoProcess); the page reloads to show the moves.
if (typeof waiverAutoProcess === "function") waiverAutoProcess(() => setTimeout(() => location.reload(), 300));

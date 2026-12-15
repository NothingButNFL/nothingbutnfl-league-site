// News views on media.html (?view=…). Runs before media.js. One News page lists every post with tag chips; the News
// dropdown's Power Rankings / Mock Drafts / Independent Media items open it filtered to that tag (window.mediaViewType),
// with matching headings. media.js switches views in place when a chip is clicked (window.applyNewsView).
// "insider-wire" and "reporters" show those sections instead of the feed. ?post=<id> shows one article (media.js).
(function newsView() {
  const views = {
    "": { type: "", h1: "News", kicker: "LEAGUE NEWS", title: ["Around The", "League"], compose: "Write A Post",
      subtitle: "Articles, power rankings, mock drafts, videos, podcasts and independent media from around the league. Newest first.",
      placeholder: "e.g. Halfway there: Chiefs and Lions set the pace" },
    "power-rankings": { type: "rankings", h1: "Power Rankings", kicker: "POWER RANKINGS", title: ["Power", "Rankings"], compose: "Write Power Rankings",
      subtitle: "Panel power rankings: each voter ranks all 32 teams, the site averages the ballots, and ▲▼ shows movement from the previous edition.",
      placeholder: "e.g. Week 10 Power Rankings: Chiefs stay perfect" },
    "mock-drafts": { type: "mock", h1: "Mock Drafts", kicker: "MOCK DRAFTS", title: ["Mock", "Drafts"], compose: "Write A Mock Draft",
      subtitle: "Pick-by-pick mock drafts for the upcoming draft, using the real draft order and the Draft Pool.",
      placeholder: "e.g. Mock Draft 2.0: QB run in the top five" },
    "independent-media": { type: "independent", h1: "Independent Media", kicker: "INDEPENDENT MEDIA", title: ["Independent", "Media"], compose: "Share Independent Media",
      subtitle: "Shows, channels, podcasts, columns and blogs made by league members.",
      placeholder: "e.g. The Cap Space Podcast, Ep. 12" }
  };
  const typeViews = { rankings: "power-rankings", mock: "mock-drafts", independent: "independent-media" };
  window.newsViewForType = (type) => typeViews[type] || "";

  const markMenu = (target) => document.querySelectorAll("#news-dropdown .admin-menu-link").forEach((link) => {
    if (link.getAttribute("href") === target) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });

  window.applyNewsView = (id) => {
    const view = views[id] || views[""];
    window.mediaViewType = view.type;
    markMenu(id && views[id] ? `media.html?view=${id}` : "media.html");
    document.title = `${view.h1} | Nothing But NFL`;
    document.querySelector(".team-page-intro h1").textContent = view.h1;
    document.querySelector(".team-page-intro .team-page-subtitle").textContent = view.subtitle;
    document.querySelector("#media-kicker").replaceChildren(Object.assign(document.createElement("span"), { textContent: "01" }), ` ${view.kicker}`);
    document.querySelector("#media-title").replaceChildren(`${view.title[0]} `, Object.assign(document.createElement("span"), { textContent: view.title[1] }));
    document.querySelector("#media-subtitle").textContent = view.subtitle;
    document.querySelector("#media-compose-title").textContent = view.compose;
    document.querySelector("#media-title-input").placeholder = view.placeholder;
  };

  const id = new URLSearchParams(location.search).get("view") || "";
  if (id === "insider-wire" || id === "reporters") {
    markMenu(`media.html?view=${id}`);
    const h1 = id === "reporters" ? "Manage Reporters" : "Insider Wire";
    document.title = `${h1} | Nothing But NFL`;
    document.querySelector(".team-page-intro h1").textContent = h1;
    document.querySelector(".team-page-intro .team-page-subtitle").textContent = id === "reporters"
      ? "The reporters who post on the Overview's Insider Wire."
      : "Every Insider Wire report: the automatic ones from the Transaction Log and the posts written by the league.";
    document.querySelector("#news-feed").hidden = true;
    document.querySelector(id === "reporters" ? "#reporters" : "#insider-page").hidden = false;
    window.mediaFeedOff = true;
    return;
  }
  window.applyNewsView(views[id] ? id : "");

  // Posts often cover the whole league: one button ticks (or clears) all 32 teams.
  const button = document.querySelector("#media-select-all");
  const boxes = () => [...document.querySelectorAll('#media-team-picks input[name="teams"]')];
  const sync = () => { const all = boxes(); button.textContent = all.length && all.every((b) => b.checked) ? "Clear all" : "Select all"; };
  window.syncMediaSelectAll = sync;
  button.hidden = false;
  button.addEventListener("click", () => {
    const all = boxes();
    const check = !all.every((b) => b.checked);
    for (const box of all) box.checked = check;
    sync();
  });
  document.querySelector("#media-team-picks").addEventListener("change", sync);
  document.querySelector("#media-form").addEventListener("reset", () => setTimeout(sync));
})();

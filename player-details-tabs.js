// Player Details (admin-headshots.html): Headshots and Madden Ratings are tabs on one page (#madden opens ratings).
(() => {
  const links = [...document.querySelectorAll("[data-pd-tab]")];
  const panels = [...document.querySelectorAll("[data-pd-panel]")];
  if (!links.length) return;
  const show = (tab) => {
    if (!panels.some((p) => p.dataset.pdPanel === tab)) tab = "headshots";
    for (const panel of panels) panel.hidden = panel.dataset.pdPanel !== tab;
    for (const link of links) {
      if (link.dataset.pdTab === tab) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
  };
  for (const link of links) link.addEventListener("click", (event) => {
    event.preventDefault();
    const tab = link.dataset.pdTab;
    history.replaceState(null, "", tab === "headshots" ? location.pathname + location.search : `#${tab}`);
    show(tab);
  });
  window.addEventListener("hashchange", () => show(location.hash.slice(1)));
  show(location.hash.slice(1));
})();

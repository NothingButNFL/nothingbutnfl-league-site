// Player profile tabs: one card (Bio, Combine, Contract, Overall, Stats, Game Log, Transactions) at a time.
// The open tab is kept in the address (#stats) so a link or a reload opens the same one. A card player.js hides
// (the Madden overall for a draft prospect) hides its tab too.
(() => {
  const bar = document.querySelector("#player-tabs");
  if (!bar) return;
  const tabs = [...bar.querySelectorAll("[data-tab]")];
  const panels = [...document.querySelectorAll("#player-body > .management-panel[data-tab]")];
  const aliases = { career: "stats" }; // the Career Stats tab is now part of Stats
  const panelFor = (name) => panels.find((p) => p.dataset.tab === (aliases[name] || name));
  const usable = () => tabs.filter((t) => !panelFor(t.dataset.tab)?.hidden);
  let current = null;

  function show(name, { focus = false, remember = true } = {}) {
    const open = usable();
    const tab = open.find((t) => t.dataset.tab === (aliases[name] || name)) || open[0];
    if (!tab) return;
    current = tab.dataset.tab;
    for (const t of tabs) {
      const on = t === tab;
      t.hidden = Boolean(panelFor(t.dataset.tab)?.hidden);
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      t.classList.toggle("is-active", on);
    }
    for (const p of panels) p.classList.toggle("is-tab-off", p.dataset.tab !== current);
    if (focus) tab.focus();
    if (remember && location.hash.slice(1) !== current) history.replaceState(null, "", `${location.pathname}${location.search}#${current}`);
  }

  bar.addEventListener("click", (event) => {
    const tab = event.target.closest("[data-tab]");
    if (tab) show(tab.dataset.tab);
  });
  bar.addEventListener("keydown", (event) => {
    const open = usable();
    const at = open.findIndex((t) => t.dataset.tab === current);
    const next = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: open.length - 1 }[event.key];
    if (next === undefined || !open.length) return;
    event.preventDefault();
    show(open[(next + open.length) % open.length].dataset.tab, { focus: true });
  });
  window.addEventListener("hashchange", () => show(location.hash.slice(1), { remember: false }));
  // player.js may hide or show a card after it loads the player.
  const watch = new MutationObserver(() => show(current, { remember: false }));
  for (const p of panels) watch.observe(p, { attributes: true, attributeFilter: ["hidden"] });

  show(location.hash.slice(1) || "bio", { remember: Boolean(location.hash) });
})();

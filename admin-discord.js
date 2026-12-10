// Admin › Notification Settings: webhook links per announcement type (this browser only), Auto switches, what's waiting, Post now.
// The posting itself is in discord.js.
(function adminDiscord() {
  const rows = document.querySelector("#discord-rows");
  const status = document.querySelector("#discord-status");
  if (!rows) return;
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const data = () => { try { return readStoredOffice() || emptyOfficeData(); } catch { return emptyOfficeData(); } };
  const cfg = () => discordConfig() || { hooks: {}, auto: {}, sent: {} };
  const allowed = siteIsCommissioner();
  let busy = false;

  function render() {
    const c = cfg(), d = data();
    rows.replaceChildren(...discordTypes.map(([type, label]) => {
      const tr = el("tr");
      tr.dataset.type = type;
      tr.insertCell().append(el("strong", "", label));
      const link = el("input", "discord-hook");
      link.type = "password";
      link.autocomplete = "off";
      link.spellcheck = false;
      link.placeholder = "https://discord.com/api/webhooks/…";
      link.value = c.hooks[type] || "";
      link.disabled = !allowed;
      link.setAttribute("aria-label", `${label} webhook link`);
      link.addEventListener("focus", () => { link.type = "text"; });
      link.addEventListener("blur", () => { link.type = "password"; });
      tr.insertCell().append(link);
      const auto = el("input");
      auto.type = "checkbox";
      auto.className = "discord-auto";
      auto.checked = Boolean(c.auto[type]);
      auto.disabled = !allowed || !c.hooks[type];
      auto.setAttribute("aria-label", `Post ${label} automatically`);
      tr.insertCell().append(auto);
      const waiting = c.hooks[type] ? discordPending(d, c, type).length : null;
      tr.insertCell().textContent = waiting === null ? "—" : String(waiting);
      const actions = el("div", "fao-actions");
      const post = el("button", "workspace-button", "Post now");
      post.type = "button"; post.dataset.discord = "post"; post.disabled = !allowed || !c.hooks[type] || !waiting || busy;
      const test = el("button", "workspace-button", "Test");
      test.type = "button"; test.dataset.discord = "test"; test.disabled = !allowed || !c.hooks[type] || busy;
      actions.append(post, test);
      tr.insertCell().append(actions);
      return tr;
    }));
    const any = discordTypes.some(([t]) => c.hooks[t]);
    document.querySelector("#discord-post-all").disabled = !allowed || !any || busy;
    document.querySelector("#discord-skip").disabled = !allowed || !any || busy;
    document.querySelector("#discord-forget").disabled = !allowed || !discordConfig();
  }

  rows.addEventListener("change", (event) => {
    if (!allowed) return;
    const tr = event.target.closest("tr[data-type]");
    if (!tr) return;
    const type = tr.dataset.type;
    const c = cfg();
    if (event.target.matches(".discord-hook")) {
      const url = event.target.value.trim();
      if (url && !discordWebhookPattern.test(url)) { status.textContent = "That doesn't look like a Discord webhook link. It should start with https://discord.com/api/webhooks/"; render(); return; }
      const wasSet = Boolean(c.hooks[type]);
      if (url) c.hooks[type] = url; else { delete c.hooks[type]; delete c.auto[type]; }
      // A new link starts from now: what already exists counts as posted (this week's schedule too: schedules post
      // when the week advances), so the channel isn't flooded with the league's whole history.
      if (url && !wasSet) discordMarkAllSent(data(), c, [type]);
      discordSaveConfig(c);
      status.textContent = url ? `${discordTypeLabel(type)} link saved in this browser.${!wasSet ? (["schedule", "boxscores", "potw"].includes(type) ? " It posts when the league week advances." : " Earlier items count as already posted; new ones post from now on.") : ""}` : `${discordTypeLabel(type)} link removed.`;
    } else if (event.target.matches(".discord-auto")) {
      c.auto[type] = event.target.checked;
      discordSaveConfig(c);
      status.textContent = `${discordTypeLabel(type)}: ${event.target.checked ? "posts automatically while the site is open in this browser" : "posts only when you click Post now"}.`;
    }
    render();
  });

  async function run(types, label) {
    busy = true; render();
    status.textContent = `Posting ${label}…`;
    if (types.includes("insider")) await discordLoadInsider();
    const r = await discordPost(data(), types, { limit: 50 });
    busy = false;
    const total = Object.values(r.sent).reduce((a, b) => a + b, 0);
    const more = types.some((t) => discordPending(data(), cfg(), t).length);
    status.textContent = `${total ? `Posted ${total} item${total === 1 ? "" : "s"} to Discord.` : "Nothing was posted."}${r.errors.length ? ` Problem: ${r.errors.join("; ")}` : ""}${total && more ? " More are waiting; click again to send the next batch." : ""}`;
    render();
  }

  rows.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-discord]");
    if (!button || !allowed || busy) return;
    const type = button.closest("tr").dataset.type;
    if (button.dataset.discord === "post") { await run([type], discordTypeLabel(type)); return; }
    busy = true; render();
    try {
      await discordSend(cfg().hooks[type], [{ color: discordTypes.find(([t]) => t === type)[2], title: `NBNFL test: ${discordTypeLabel(type)}`, description: `This channel will get the league's ${discordTypeLabel(type).toLowerCase()} from ${discordSiteBase()}` }]);
      status.textContent = `Test message sent to the ${discordTypeLabel(type)} channel. Check Discord.`;
    } catch (error) {
      status.textContent = `The test didn't go through: ${error.message || error}. If the link is right, the site may not be allowed to reach Discord from this page.`;
    }
    busy = false; render();
  });

  document.querySelector("#discord-post-all").addEventListener("click", () => { if (!busy) run(discordTypes.map(([t]) => t).filter((t) => cfg().hooks[t]), "everything waiting"); });
  document.querySelector("#discord-skip").addEventListener("click", async () => {
    if (!allowed || !await confirmAction("Count everything waiting as already posted? Nothing is sent now; only new items post from here on.", { confirmLabel: "Skip what's waiting" })) return;
    const c = cfg();
    discordMarkAllSent(data(), c, discordTypes.map(([t]) => t).filter((t) => c.hooks[t]));
    discordSaveConfig(c);
    status.textContent = "Done. Only new items will post from now on.";
    render();
  });
  document.querySelector("#discord-forget").addEventListener("click", async () => {
    if (!allowed || !await confirmAction("Remove every Discord webhook link and setting from this browser? Nothing in Discord or the league data changes.", { confirmLabel: "Remove", danger: true })) return;
    localStorage.removeItem(discordKey);
    status.textContent = "Discord setup removed from this browser.";
    render();
  });
  render();
})();

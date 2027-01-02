// NB¥ Corner › NB¥ Payouts: what each member has won in Daily Trivia and Gridle and hasn't been paid yet. Until the
// server can pay game rewards itself (nby.earn), the commissioner sends each member their NB¥ on NBN and marks it
// paid here (entry.paidAt / paidBy on data.dailyGames). Unpaid winnings are kept past the 45-day trim.
(function nbyPayouts() {
  const view = document.querySelector("#pay-view");
  if (!view) return;
  const status = document.querySelector("#pay-status");
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const yen = (n) => `NB¥${Number(n || 0).toLocaleString("en-US")}`;
  const data = () => readStoredOffice() || {};
  const me = () => (typeof siteMe === "function" ? siteMe() : {}) || {};
  const hosted = () => typeof siteHosted === "function" && siteHosted();
  const isAdmin = () => !hosted() || (typeof siteIsCommissioner === "function" && siteIsCommissioner());
  const myName = () => (hosted() ? me().name || "" : (localStorage.getItem("nbnfl-cards-name") || "Local tester"));
  const gameName = (g) => (g === "trivia" ? "Daily Trivia" : "Gridle");
  const result = (e) => (e.game === "trivia" ? `${e.score}/10` : e.guesses <= 8 ? `${e.guesses}/8` : "X");
  const owedEntry = (e) => e.reward > 0 && !e.receipt && !e.paidAt;
  const fmtDay = (day) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const fmtWhen = (iso) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  let open = new Set();

  function rows(d) {
    const by = new Map();
    const get = (name) => { if (!by.has(name)) by.set(name, { name, owed: 0, owedPlays: [], earned: 0 }); return by.get(name); };
    for (const e of d.dailyGames || []) if (owedEntry(e)) { const r = get(e.name); r.owed += e.reward; r.owedPlays.push(e); }
    for (const [name, t] of Object.entries(d.dailyGameTotals || {})) get(name).earned = (t.trivia?.y || 0) + (t.gridle?.y || 0);
    for (const r of by.values()) { r.earned = Math.max(r.earned, r.owed); r.paid = r.earned - r.owed; r.owedPlays.sort((a, b) => a.day.localeCompare(b.day) || a.game.localeCompare(b.game)); }
    return [...by.values()].sort((a, b) => b.owed - a.owed || b.earned - a.earned || a.name.localeCompare(b.name));
  }

  function save(d, message) {
    try {
      if (writeStoredOffice(d) === false) { status.textContent = "Only commissioners can mark payouts."; return false; }
    } catch (error) { status.textContent = `Couldn't save: ${error.message}`; return false; }
    status.textContent = message;
    render();
    return true;
  }

  async function markPaid(name) {
    const d = data();
    const list = (d.dailyGames || []).filter((e) => e.name === name && owedEntry(e));
    const total = list.reduce((s, e) => s + e.reward, 0);
    if (!list.length) return;
    if (!await confirmAction(`Mark ${yen(total)} for ${name} as paid (${list.length} win${list.length === 1 ? "" : "s"})? Do this after you've sent it to them on NBN.`, { confirmLabel: `Mark ${yen(total)} paid` })) return;
    const now = new Date().toISOString(), by = (myName() || "Commissioner").slice(0, 80);
    for (const e of list) { e.paidAt = now; e.paidBy = by; }
    save(d, `Marked ${yen(total)} paid for ${name}.`);
  }
  async function markAll(list) {
    const total = list.reduce((s, r) => s + r.owed, 0);
    if (!await confirmAction(`Mark everything owed as paid: ${yen(total)} to ${list.length} member${list.length === 1 ? "" : "s"}? Do this after you've sent it all on NBN.`, { confirmLabel: "Mark all paid" })) return;
    const d = data(), now = new Date().toISOString(), by = (myName() || "Commissioner").slice(0, 80);
    for (const e of d.dailyGames || []) if (owedEntry(e)) { e.paidAt = now; e.paidBy = by; }
    save(d, `Marked ${yen(total)} paid to ${list.length} member${list.length === 1 ? "" : "s"}.`);
  }
  async function undo(name, paidAt) {
    const d = data();
    const list = (d.dailyGames || []).filter((e) => e.name === name && e.paidAt === paidAt);
    const total = list.reduce((s, e) => s + e.reward, 0);
    if (!await confirmAction(`Undo the ${yen(total)} payout to ${name}? It goes back to owed.`, { confirmLabel: "Undo payout", danger: true })) return;
    for (const e of list) { delete e.paidAt; delete e.paidBy; }
    save(d, `${yen(total)} for ${name} is back to owed.`);
  }

  function render() {
    const d = data();
    const admin = isAdmin();
    const list = rows(d);
    const owing = list.filter((r) => r.owed > 0);
    const totalOwed = owing.reduce((s, r) => s + r.owed, 0);
    view.replaceChildren();

    const head = el("div", "pay-summary");
    head.append(el("div", "pay-big", yen(totalOwed)), el("p", "", owing.length ? `owed to ${owing.length} member${owing.length === 1 ? "" : "s"}` : "Nothing owed right now."));
    if (admin && owing.length) {
      const tools = el("div", "pay-tools");
      const copy = el("button", "workspace-button", "Copy payout list");
      copy.type = "button";
      copy.addEventListener("click", async () => {
        const text = owing.map((r) => `${r.name}: ${yen(r.owed)}`).join("\n");
        try { await navigator.clipboard.writeText(text); copy.textContent = "Copied"; } catch { status.textContent = text; }
      });
      const all = el("button", "button button-lime", "Mark all paid");
      all.type = "button";
      all.addEventListener("click", () => markAll(owing));
      tools.append(copy, all);
      head.append(tools);
    }
    view.append(head);

    if (!list.length) { view.append(el("p", "empty-state", "No one has played Daily Trivia or Gridle yet.")); return; }
    const table = el("table", "data-table pay-table");
    const thead = el("thead"); const hr = el("tr");
    for (const h of ["Member", "Owed", "Unpaid wins", "Paid so far", "Earned all time", ""]) hr.append(el("th", "", h));
    thead.append(hr); table.append(thead);
    const body = el("tbody");
    const mine = myName();
    for (const r of list) {
      const tr = el("tr", `${r.owed ? "is-owed" : ""}${r.name === mine ? " is-me" : ""}`);
      const nameCell = el("td");
      if (r.owedPlays.length) {
        const btn = el("button", "pay-expand", `${open.has(r.name) ? "▾" : "▸"} ${r.name}`);
        btn.type = "button"; btn.setAttribute("aria-expanded", String(open.has(r.name)));
        btn.addEventListener("click", () => { open.has(r.name) ? open.delete(r.name) : open.add(r.name); render(); });
        nameCell.append(btn);
      } else nameCell.textContent = r.name;
      tr.append(nameCell, el("td", "pay-owed", r.owed ? yen(r.owed) : "—"), el("td", "", String(r.owedPlays.length || "—")), el("td", "", yen(r.paid)), el("td", "", yen(r.earned)));
      const act = el("td", "pay-actions");
      if (admin && r.owed) { const b = el("button", "workspace-button", "Mark paid"); b.type = "button"; b.addEventListener("click", () => markPaid(r.name)); act.append(b); }
      tr.append(act);
      body.append(tr);
      if (open.has(r.name) && r.owedPlays.length) {
        const sub = el("tr", "pay-detail"); const td = el("td"); td.colSpan = 6;
        const ul = el("ul", "pay-plays");
        for (const e of r.owedPlays) ul.append(el("li", "", `${fmtDay(e.day)} · ${gameName(e.game)} ${result(e)} · ${yen(e.reward)}`));
        td.append(ul); sub.append(td); body.append(sub);
      }
    }
    table.append(body);
    const wrap = el("div", "table-scroll"); wrap.append(table); view.append(wrap);

    // Recent payouts (grouped by member and when they were marked), with undo for commissioners.
    const groups = new Map();
    for (const e of d.dailyGames || []) if (e.paidAt) {
      const k = `${e.name}|${e.paidAt}`;
      if (!groups.has(k)) groups.set(k, { name: e.name, paidAt: e.paidAt, by: e.paidBy || "", total: 0, n: 0 });
      const g = groups.get(k); g.total += e.reward; g.n++;
    }
    const recent = [...groups.values()].sort((a, b) => b.paidAt.localeCompare(a.paidAt)).slice(0, 25);
    if (recent.length) {
      view.append(el("h2", "pay-h2", "Recent payouts"));
      const ul = el("ul", "pay-recent");
      for (const g of recent) {
        const li = el("li");
        li.append(el("strong", "", g.name), el("span", "", ` ${yen(g.total)} · ${g.n} win${g.n === 1 ? "" : "s"} · marked ${fmtWhen(g.paidAt)}${g.by ? ` by ${g.by}` : ""}`));
        if (admin) { const b = el("button", "pay-undo", "Undo"); b.type = "button"; b.addEventListener("click", () => undo(g.name, g.paidAt)); li.append(b); }
        ul.append(li);
      }
      view.append(ul);
    }
  }
  const start = () => { if (typeof readStoredOffice === "function") render(); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
  window.addEventListener("storage", (e) => { if (e.key === officeStorageKey) render(); });
})();

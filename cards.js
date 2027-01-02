// ---- NBNFL Trading Cards (cards.html) ----
// Packs of 5 cards from one season: player-season cards for each team's top players that season (from the box scores),
// in Base (unlimited), Silver (99 of each) and Gold (10 of each), plus Moments: the season's 10 biggest single games
// (10 of each). Silver is 1 in 4 packs, Gold 1 in 40, a Moment 1 in 30 (the tenth card; the other nine are Base).
// Each team's first pack is free (its owner opens it). After that a pack costs 500 NB¥, charged by the site's server
// (window.nbnfl.nby.spend; until the server has it, paid packs show as coming soon).
// A pack's cards come from a seeded draw on its id (the NB¥ charge id, or free-<team>), so a pack can't be re-rolled.
// Saved in data.cardPacks (validCardPacks in league-core.js). Tabs: Packs, Binder, Stock, Collectors.
(() => {
  const packPrice = 500;
  const perPack = 10; // cards in a pack: the last one can be Silver, Gold or a Moment
  const perTeam = 14; // player cards per team per season
  const copies = { silver: 99, gold: 10, moment: 10 };
  const odds = { moment: 1 / 30, gold: 1 / 40, silver: 1 / 4 };
  const points = { base: 1, silver: 5, gold: 25, moment: 25 };
  const tierName = { base: "Base", silver: "Silver", gold: "Gold", moment: "Moment" };

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const hosted = () => typeof siteHosted === "function" && siteHosted();
  const me = () => (typeof siteMe === "function" ? siteMe() : {}) || {};
  const data = () => readStoredOffice() || {};
  const packs = (d = data()) => d.cardPacks || [];
  const status = document.querySelector("#cards-status");
  const view = document.querySelector("#cards-view");
  let tab = new URLSearchParams(location.search).get("tab") || "packs";

  // ---------- seeded randomness ----------
  const hash = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  const rng = (seed) => { let a = hash(seed) || 1; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

  // ---------- the card pool, from the box scores ----------
  const seasonGames = (d) => {
    const by = new Map();
    for (const g of allCountedGames(d)) {
      if (!Array.isArray(g.teams) || g.teams.length !== 2 || (typeof isPreseasonGame === "function" && isPreseasonGame(g))) continue;
      const season = boxSeason(d, g).season;
      if (!by.has(season)) by.set(season, []);
      by.get(season).push(g);
    }
    return by;
  };
  const playerKey = (p) => p.playerId || `${normalizePlayerName(p.name)}|${p.team}`;
  const fullName = (d, p) => {
    try { const f = p.playerId ? findPlayerById(d, p.playerId) : findPlayerByName(d, p.name, p.team); if (f?.player?.name) return f; } catch { /* keep the box score name */ }
    return null;
  };
  const posOf = (f, season) => { try { return (seasonEntry(f.player, season)?.position || f.player.position || "").toUpperCase().slice(0, 8); } catch { return ""; } };
  const scoreOf = (v) => Math.max(potwOffScore(v), potwDefScore(v));
  const sideOf = (v) => (potwOffScore(v) >= potwDefScore(v) ? "offense" : "defense");
  const opp = (g, team) => g.teams.find((t) => t.team !== team);
  let poolCache = null;
  function pools(d) {
    const sig = `${(d.games || []).length}|${(d.games || []).at?.(-1)?.id || ""}`;
    if (poolCache?.sig === sig) return poolCache.pools;
    const out = new Map();
    for (const [season, games] of seasonGames(d)) {
      const totals = new Map(), moments = [];
      for (const g of games) {
        for (const p of potwGamePerformers(g)) {
          const key = playerKey(p);
          const row = totals.get(key) || { name: p.name, team: p.team, playerId: p.playerId, values: {} };
          row.team = p.team; // latest team
          for (const [k, v] of Object.entries(p.values)) row.values[k] = (row.values[k] || 0) + (Number(v) || 0);
          totals.set(key, row);
          const pts = scoreOf(p.values);
          if (pts > 0) moments.push({ p, g, pts });
        }
      }
      const byTeam = new Map();
      for (const [key, row] of totals) {
        const pts = scoreOf(row.values);
        if (pts <= 0) continue;
        if (!byTeam.has(row.team)) byTeam.set(row.team, []);
        byTeam.get(row.team).push({ key, row, pts });
      }
      const cards = [];
      for (const [team, list] of byTeam) {
        list.sort((a, b) => b.pts - a.pts);
        for (const { key, row, pts } of list.slice(0, perTeam)) {
          const f = fullName(d, row);
          cards.push({ k: `s:${season}:${key}`, n: (f?.player.name || row.name).slice(0, 80), tm: team, pos: f ? posOf(f, season) : "",
            line: potwStatLine(row.values, sideOf(row.values)).slice(0, 160), pts, pid: f?.player.id || row.playerId || "" });
        }
      }
      moments.sort((a, b) => b.pts - a.pts);
      const momentCards = moments.slice(0, 10).map(({ p, g, pts }) => {
        const f = fullName(d, p), o = opp(g, p.team), mine = g.teams.find((t) => t.team === p.team);
        const at = g.teams[1]?.team === p.team ? "vs" : "@";
        const sub = `${typeof potwWeekName === "function" ? potwWeekName(g.week) : `Week ${g.week}`} ${at} ${o?.team || ""}, ${mine?.score ?? ""}-${o?.score ?? ""}`;
        return { k: `m:${g.id}:${playerKey(p)}`, n: (f?.player.name || p.name).slice(0, 80), tm: p.team, pos: f ? posOf(f, season) : "",
          line: potwStatLine(p.values, sideOf(p.values)).slice(0, 160), sub: sub.slice(0, 160), pts, pid: f?.player.id || p.playerId || "" };
      });
      if (cards.length) out.set(season, { cards, moments: momentCards });
    }
    poolCache = { sig, pools: out };
    return out;
  }
  const pulled = (d, k, t) => packs(d).reduce((n, p) => n + p.cards.filter((c) => c.k === k && c.t === t).length, 0);

  // Draws a pack's 10 cards for one season from its seed. Silver/Gold/Moment only while copies are left.
  function drawPack(d, season, seed) {
    const pool = pools(d).get(season);
    if (!pool) return null;
    const r = rng(`${seed}|${season}`);
    const pick = (list) => list[Math.floor(r() * list.length)];
    const out = [];
    const used = new Set();
    const base = () => { let c = pick(pool.cards); for (let i = 0; i < 20 && used.has(c.k); i++) c = pick(pool.cards); used.add(c.k); return c; };
    for (let i = 0; i < perPack - 1; i++) out.push({ ...base(), t: "base" });
    const roll = r();
    const left = (t, list) => list.filter((c) => pulled(d, c.k, t) < copies[t] && !used.has(c.k));
    let fifth = null;
    if (roll < odds.moment && left("moment", pool.moments).length) fifth = { ...pick(left("moment", pool.moments)), t: "moment" };
    else if (roll < odds.moment + odds.gold && left("gold", pool.cards).length) fifth = { ...pick(left("gold", pool.cards)), t: "gold" };
    else if (roll < odds.moment + odds.gold + odds.silver && left("silver", pool.cards).length) fifth = { ...pick(left("silver", pool.cards)), t: "silver" };
    out.push(fifth || { ...base(), t: "base" });
    return out.map((c) => {
      const card = { k: c.k, t: c.t, n: c.n, tm: c.tm, line: c.line };
      if (c.pos) card.pos = c.pos;
      if (c.sub) card.sub = c.sub;
      if (c.t !== "base") card.s = pulled(d, c.k, c.t) + 1;
      return card;
    });
  }

  // ---------- who can open ----------
  const myName = () => (hosted() ? me().name || "" : (localStorage.getItem("nbnfl-cards-name") || "Local tester"));
  const myTeam = () => (hosted() ? String(me().teamId || "").toUpperCase() : "");
  const canOpen = () => !hosted() || (["member", "commissioner"].includes(me().access) && (typeof siteMayEditPage !== "function" || siteMayEditPage()));
  const freeUsed = (d, team) => packs(d).some((p) => p.free && p.teamId === team);
  const nbySpend = () => (hosted() && typeof window.nbnfl?.nby?.spend === "function" ? window.nbnfl.nby.spend : null);

  async function openPack(season, free) {
    if (!canOpen()) { status.textContent = "Sign in to the league site to open packs."; return; }
    let d = data();
    const owner = myName(), team = myTeam();
    let id, receipt, paid;
    if (free) {
      if (!team) { status.textContent = "The free pack is for team owners: your account isn't linked to a team."; return; }
      if (freeUsed(d, team)) { status.textContent = `The ${teamName(team)} already opened their free pack.`; return; }
      id = `free-${team}`;
    } else if (hosted()) {
      const spend = nbySpend();
      if (!spend) { status.textContent = "Buying packs with NB¥ is coming soon."; return; }
      if (!await confirmAction(`Open a ${season} pack for NB¥${packPrice}?`, { confirmLabel: `Pay NB¥${packPrice}` })) return;
      status.textContent = "Paying…";
      try {
        const res = await spend({ amount: packPrice, memo: `NBNFL trading card pack (${season})`, context: `nbnfl:cards:${season}` });
        receipt = String(res?.id || "").slice(0, 80);
        if (!receipt) throw new Error("no receipt");
      } catch (error) { status.textContent = `The NB¥ payment didn't go through: ${error?.message || error}`; return; }
      id = `pack-${receipt}`; paid = packPrice;
      d = data();
    } else {
      id = newRecordId("pack"); // local testing: free, unlimited
    }
    const cards = drawPack(d, season, id);
    if (!cards) { status.textContent = `No ${season} cards yet: they come from that season's box scores.`; return; }
    const pack = { id: id.slice(0, 80), owner: owner.slice(0, 80), season, openedAt: new Date().toISOString(), cards };
    if (team) pack.teamId = team;
    if (free) pack.free = true;
    if (paid) { pack.paid = paid; pack.receipt = receipt; }
    d.cardPacks = [...packs(d), pack];
    if (writeStoredOffice(d) === false || !packs().some((p) => p.id === pack.id)) {
      status.textContent = receipt ? `The pack couldn't be saved. Tell the commissioner (NB¥ receipt ${receipt}) so it can be added.` : "The pack couldn't be saved. Try again.";
      return;
    }
    status.textContent = "";
    reveal(pack);
  }

  // ---------- drawing a card ----------
  const momentPhoto = (d, k) => (d.cardMomentPhotos && typeof d.cardMomentPhotos[k] === "string" ? d.cardMomentPhotos[k] : "");
  const photoFor = (c) => {
    const d = data();
    try {
      if (c.t === "moment" || c.k.startsWith("m:")) { const m = momentPhoto(d, c.k); if (m) return m; }
      const f = findPlayerByName(d, c.n, c.tm);
      const src = f ? profilePhotoSrc(f.player.profile || {}) : "";
      if (src) return src;
      const rec = typeof matchNflExperience === "function" ? matchNflExperience(c.n, c.pos || "", c.tm)?.record : null;
      return rec && typeof nflHeadshotUrl === "function" ? nflHeadshotUrl(rec) : "";
    } catch { return ""; }
  };
  const seasonOfKey = (k) => (k.startsWith("s:") ? k.split(":")[1] : "");
  function cardEl(c, opts = {}) {
    const card = el("div", `nc-card nc-${c.t}`);
    const [base, accent] = (typeof teamThemePalettes === "object" && teamThemePalettes[c.tm]) || ["#0c2b50", "#f5c542"];
    card.style.setProperty("--nc-team", base); card.style.setProperty("--nc-accent", accent);
    const top = el("div", "nc-top");
    const logo = el("img", "nc-logo"); logo.alt = ""; logo.loading = "lazy";
    try { logo.src = themeLogoUrl(c.tm); } catch { /* no logo */ }
    logo.onerror = () => logo.remove();
    top.append(logo, el("span", "nc-tier", c.t === "base" ? (seasonOfKey(c.k) || "") : tierName[c.t].toUpperCase()));
    const photo = el("div", "nc-photo");
    const src = photoFor(c);
    if (src && c.t === "moment" && momentPhoto(data(), c.k) === src) photo.classList.add("nc-photo-scene");
    if (src) { const img = el("img"); img.alt = ""; img.loading = "lazy"; img.src = src; img.onerror = () => { img.remove(); photo.textContent = c.n.split(/\s+/).map((w) => w[0]).slice(0, 2).join(""); }; photo.append(img); }
    else photo.textContent = c.n.split(/\s+/).map((w) => w[0]).slice(0, 2).join("");
    const name = el("div", "nc-name", c.n);
    const meta = el("div", "nc-meta", [c.pos, c.tm, c.t === "moment" ? "" : seasonOfKey(c.k)].filter(Boolean).join(" · "));
    const line = el("div", "nc-line", c.line);
    card.append(top, photo, name, meta);
    if (c.sub) card.append(el("div", "nc-sub", c.sub));
    card.append(line);
    if (c.s) card.append(el("div", "nc-serial", `${c.s}/${copies[c.t]}`));
    if (opts.count > 1) card.append(el("div", "nc-count", `×${opts.count}`));
    card.title = `${tierName[c.t]}: ${c.n} (${c.tm})${c.sub ? `, ${c.sub}` : ""}. ${c.line}${c.s ? `. #${c.s} of ${copies[c.t]}` : ""}`;
    return card;
  }

  // The opening: the pack, then each card flips over in turn, the rare one last.
  function reveal(pack) {
    const overlay = el("div", "nc-overlay");
    const box = el("div", "nc-reveal");
    box.append(el("h2", "", `${pack.season} pack`));
    const row = el("div", "nc-reveal-row");
    pack.cards.forEach((c, i) => {
      const slot = el("div", "nc-flip");
      slot.append(el("div", "nc-back"), cardEl(c));
      row.append(slot);
      const last = pack.cards.length - 1;
      setTimeout(() => slot.classList.add("is-open"), 500 + i * 300 + (i === last ? 700 : 0));
    });
    const rare = pack.cards.find((c) => c.t !== "base");
    const note = el("p", "nc-reveal-note", rare ? `${tierName[rare.t]}! ${rare.n}, #${rare.s} of ${copies[rare.t]}.` : "All Base this time. Silver is 1 in 4 packs.");
    note.style.opacity = "0";
    setTimeout(() => { note.style.opacity = "1"; }, 500 + (pack.cards.length - 1) * 300 + 900);
    const close = el("button", "button button-lime", "Done");
    close.type = "button";
    close.addEventListener("click", () => { overlay.remove(); render(); });
    box.append(row, note, close);
    overlay.append(box);
    document.body.append(overlay);
    close.focus();
  }

  // ---------- tabs ----------
  function packsTab() {
    const d = data(), wrap = el("div");
    const seasons = [...pools(d).keys()].sort((a, b) => b - a);
    const team = myTeam();
    const intro = el("p", "nc-intro");
    const free = team && !freeUsed(d, team);
    intro.textContent = `A pack is ${perPack} cards from one season: ${perPack - 1} Base and a last card that's Silver 1 in 4 packs, Gold 1 in 40 or a Moment 1 in 30. ` +
      (free ? `Your team's first pack is free: pick a season.` : `Packs are NB¥${packPrice}.`) +
      (hosted() && !nbySpend() ? " (Buying with NB¥ is coming soon.)" : "");
    wrap.append(intro);
    if (!seasons.length) { wrap.append(el("p", "empty-state", "No cards yet. Cards come from the season's box scores.")); return wrap; }
    const grid = el("div", "nc-packs");
    for (const season of seasons) {
      const pool = pools(d).get(season);
      const top = [...pool.cards].sort((a, b) => b.pts - a.pts)[0];
      const packEl = el("div", "nc-pack");
      const [c1] = (typeof teamThemePalettes === "object" && teamThemePalettes[top.tm]) || ["#0c2b50"];
      packEl.style.setProperty("--nc-team", c1);
      const face = el("div", "nc-pack-face");
      const src = photoFor(top);
      if (src) { const img = el("img"); img.alt = ""; img.src = src; img.onerror = () => img.remove(); face.append(img); }
      face.append(el("div", "nc-pack-brand", "NBNFL TRADING CARDS"), el("div", "nc-pack-year", String(season)), el("div", "nc-pack-star", `${top.n}, ${top.tm}`));
      const buttons = el("div", "nc-pack-buttons");
      if (free) { const b = el("button", "button button-lime", "Open free pack"); b.type = "button"; b.addEventListener("click", () => openPack(season, true)); buttons.append(b); }
      const buy = el("button", "workspace-button", hosted() ? `Open for NB¥${packPrice}` : "Open (local test)");
      buy.type = "button";
      buy.disabled = hosted() && (!nbySpend() || !canOpen());
      if (buy.disabled) buy.title = !canOpen() ? "Sign in to open packs" : "Buying packs with NB¥ is coming soon";
      buy.addEventListener("click", () => openPack(season, false));
      buttons.append(buy);
      packEl.append(face, el("div", "nc-pack-info", `${pool.cards.length} players · ${pool.moments.length} Moments`), buttons);
      grid.append(packEl);
    }
    wrap.append(grid);
    return wrap;
  }

  function ownersList(d) { return [...new Set(packs(d).map((p) => p.owner))].sort((a, b) => a.localeCompare(b)); }
  let binderOwner = "";
  function binderTab() {
    const d = data(), wrap = el("div");
    const owners = ownersList(d);
    if (!binderOwner) binderOwner = owners.includes(myName()) ? myName() : owners[0] || "";
    const bar = el("div", "nc-bar");
    const sel = el("select"); sel.setAttribute("aria-label", "Whose binder");
    for (const o of owners) sel.append(new Option(o === myName() ? `${o} (you)` : o, o));
    sel.value = binderOwner;
    sel.addEventListener("change", () => { binderOwner = sel.value; render(); });
    const tierSel = el("select"); tierSel.setAttribute("aria-label", "Tier");
    for (const [v, t] of [["", "All tiers"], ["base", "Base"], ["silver", "Silver"], ["gold", "Gold"], ["moment", "Moments"]]) tierSel.append(new Option(t, v));
    tierSel.value = binderTier;
    tierSel.addEventListener("change", () => { binderTier = tierSel.value; render(); });
    bar.append(el("label", "", "Binder "), sel, tierSel);
    wrap.append(bar);
    if (!owners.length) { wrap.append(el("p", "empty-state", "Nobody has opened a pack yet.")); return wrap; }
    const mine = packs(d).filter((p) => p.owner === binderOwner).flatMap((p) => p.cards);
    const grouped = new Map();
    for (const c of mine) { if (binderTier && c.t !== binderTier) continue; const k = `${c.k}|${c.t}`; const g = grouped.get(k) || { c, n: 0 }; g.n++; if (c.s && (!g.c.s || c.s < g.c.s)) g.c = c; grouped.set(k, g); }
    const order = { moment: 0, gold: 1, silver: 2, base: 3 };
    const list = [...grouped.values()].sort((a, b) => order[a.c.t] - order[b.c.t] || a.c.tm.localeCompare(b.c.tm) || a.c.n.localeCompare(b.c.n));
    const total = mine.length, unique = new Set(mine.map((c) => c.k)).size, score = mine.reduce((s, c) => s + points[c.t], 0);
    wrap.append(el("p", "nc-summary", `${total} cards · ${unique} different players/moments · ${score} collector points`));
    const grid = el("div", "nc-grid");
    for (const { c, n } of list) grid.append(cardEl(c, { count: n }));
    wrap.append(grid);
    return wrap;
  }
  let binderTier = "";

  function stockTab() {
    const d = data(), wrap = el("div");
    for (const [season, pool] of [...pools(d).entries()].sort((a, b) => b[0] - a[0])) {
      const sec = el("section", "nc-stock");
      const silverLeft = pool.cards.reduce((n, c) => n + Math.max(0, copies.silver - pulled(d, c.k, "silver")), 0);
      const goldLeft = pool.cards.reduce((n, c) => n + Math.max(0, copies.gold - pulled(d, c.k, "gold")), 0);
      const momLeft = pool.moments.reduce((n, c) => n + Math.max(0, copies.moment - pulled(d, c.k, "moment")), 0);
      sec.append(el("h2", "", String(season)));
      const stats = el("div", "nc-stock-stats");
      for (const [label, left, of] of [["Silver left", silverLeft, pool.cards.length * copies.silver], ["Gold left", goldLeft, pool.cards.length * copies.gold], ["Moments left", momLeft, pool.moments.length * copies.moment]]) {
        const b = el("div", "nc-stock-stat"); b.append(el("strong", "", `${left.toLocaleString("en-US")}`), el("span", "", ` of ${of.toLocaleString("en-US")}`), el("small", "", label)); stats.append(b);
      }
      sec.append(stats);
      const moms = el("div", "nc-stock-moments");
      moms.append(el("h3", "", "Moments (10 of each)"));
      for (const m of pool.moments) {
        const row = el("div", "nc-stock-row");
        const label = el("span", "nc-moment-label");
        const pic = momentPhoto(d, m.k);
        if (pic) { const img = el("img", "nc-moment-thumb"); img.alt = ""; img.src = pic; label.append(img); }
        label.append(document.createTextNode(`${m.n} (${m.tm}) · ${m.sub}`));
        row.append(label);
        if (canEditLeague()) row.append(momentPhotoButtons(m, pic));
        row.append(el("span", "nc-left", `${copies.moment - pulled(d, m.k, "moment")} left`));
        moms.append(row);
      }
      sec.append(moms);
      const teams = el("div", "nc-stock-teams");
      const byTeam = new Map();
      for (const c of pool.cards) { if (!byTeam.has(c.tm)) byTeam.set(c.tm, []); byTeam.get(c.tm).push(c); }
      for (const [tm, cards] of [...byTeam.entries()].sort((a, b) => teamName(a[0]).localeCompare(teamName(b[0])))) {
        const box = el("div", "nc-stock-team");
        const s = cards.reduce((n, c) => n + pulled(d, c.k, "silver"), 0), g = cards.reduce((n, c) => n + pulled(d, c.k, "gold"), 0);
        box.append(el("strong", "", teamName(tm)), el("small", "", ` ${s} Silver, ${g} Gold pulled`));
        box.append(el("p", "", cards.map((c) => fanLastName(c.n)).join(" · ")));
        teams.append(box);
      }
      sec.append(teams);
      wrap.append(sec);
    }
    if (!wrap.children.length) wrap.append(el("p", "empty-state", "No cards yet."));
    return wrap;
  }
  // Commissioners can give a Moment its own photo (a play from the stream, say). It's shrunk to 480px and
  // kept in data.cardMomentPhotos[key]; every copy of that Moment shows it, already pulled ones too.
  const canEditLeague = () => { try { return typeof siteIsCommissioner === "function" ? siteIsCommissioner() || !hosted() : !hosted(); } catch { return false; } };
  function shrinkPhoto(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("the file couldn't be read"));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("that isn't an image the browser can open"));
        img.onload = () => {
          const scale = Math.min(1, 480 / img.width, 480 / img.height);
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
          let q = 0.8, url = canvas.toDataURL("image/jpeg", q);
          while (url.length > 110000 && q > 0.35) { q -= 0.1; url = canvas.toDataURL("image/jpeg", q); }
          resolve(url);
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }
  function saveMomentPhoto(k, url) {
    const d = data();
    d.cardMomentPhotos = { ...(d.cardMomentPhotos || {}) };
    if (url) d.cardMomentPhotos[k] = url; else delete d.cardMomentPhotos[k];
    if (!Object.keys(d.cardMomentPhotos).length) delete d.cardMomentPhotos;
    try { if (writeStoredOffice(d) === false) return "Only commissioners can change Moment photos."; }
    catch (error) { return `Could not save: ${error.message}.`; }
    return "";
  }
  function momentPhotoButtons(m, pic) {
    const box = el("span", "nc-moment-tools");
    const input = el("input"); input.type = "file"; input.accept = "image/*"; input.hidden = true;
    const add = el("button", "workspace-button", pic ? "Change photo" : "Add photo"); add.type = "button";
    add.addEventListener("click", () => input.click());
    input.addEventListener("change", async () => {
      const file = input.files[0];
      if (!file) return;
      const status = document.getElementById("cards-status");
      status.textContent = "Working on the photo…";
      try {
        const url = await shrinkPhoto(file);
        if (url.length > 150000) { status.textContent = "That photo is still too big after shrinking. Try a smaller one."; return; }
        const err = saveMomentPhoto(m.k, url);
        status.textContent = err || `Photo saved for ${m.n}'s Moment (${m.sub}).`;
        render();
      } catch (error) { status.textContent = `Couldn't use that photo: ${error.message}.`; }
    });
    box.append(add, input);
    if (pic) {
      const rm = el("button", "workspace-button", "Remove"); rm.type = "button";
      rm.addEventListener("click", () => { const err = saveMomentPhoto(m.k, ""); document.getElementById("cards-status").textContent = err || "Photo removed; the Moment shows his portrait again."; render(); });
      box.append(rm);
    }
    return box;
  }
  const fanLastName = (full) => String(full).replace(/\s+(Jr\.?|Sr\.?|II|III|IV|V)$/i, "").split(/\s+/).pop();

  function collectorsTab() {
    const d = data(), wrap = el("div");
    const rows = ownersList(d).map((o) => {
      const mine = packs(d).filter((p) => p.owner === o);
      const cards = mine.flatMap((p) => p.cards);
      const count = (t) => cards.filter((c) => c.t === t).length;
      return { o, team: mine.find((p) => p.teamId)?.teamId || "", packs: mine.length, cards: cards.length, unique: new Set(cards.map((c) => c.k)).size,
        silver: count("silver"), gold: count("gold"), moment: count("moment"), score: cards.reduce((s, c) => s + points[c.t], 0) };
    }).sort((a, b) => b.score - a.score || b.unique - a.unique);
    wrap.append(el("p", "nc-intro", "Collector points: Base 1, Silver 5, Gold 25, Moment 25."));
    if (!rows.length) { wrap.append(el("p", "empty-state", "Nobody has opened a pack yet.")); return wrap; }
    const table = el("table", "nc-table");
    table.innerHTML = "<thead><tr><th>#</th><th>Collector</th><th>Packs</th><th>Cards</th><th>Different</th><th>Silver</th><th>Gold</th><th>Moments</th><th>Points</th></tr></thead>";
    const body = el("tbody");
    rows.forEach((r, i) => {
      const tr = el("tr");
      for (const v of [i + 1, `${r.o}${r.team ? ` (${r.team})` : ""}`, r.packs, r.cards, r.unique, r.silver, r.gold, r.moment, r.score]) tr.append(el("td", "", String(v)));
      tr.addEventListener("click", () => { binderOwner = r.o; tab = "binder"; render(); });
      body.append(tr);
    });
    table.append(body);
    const tw = el("div", "table-wrap"); tw.append(table); wrap.append(tw);
    return wrap;
  }

  // Trading Cards are paused while the commissioner fleshes them out: the page shows a notice, nobody can open
  // packs, and the link is out of the NB¥ Corner menu. Set cardsPaused to false to bring them back.
  const cardsPaused = true;
  function render() {
    if (cardsPaused) {
      document.querySelector(".nc-tabs")?.setAttribute("hidden", "");
      const note = el("div", "empty-state nc-paused");
      note.append(el("strong", "", "Trading Cards are on pause."), el("p", "", "The commissioner is working out the details. Packs, binders and the rest will be back here when they're ready."));
      view.replaceChildren(note);
      return;
    }
    document.querySelectorAll(".nc-tab").forEach((b) => b.classList.toggle("is-active", b.dataset.tab === tab));
    const body = { packs: packsTab, binder: binderTab, stock: stockTab, collectors: collectorsTab }[tab] || packsTab;
    view.replaceChildren(body());
  }
  document.querySelectorAll(".nc-tab").forEach((b) => b.addEventListener("click", () => {
    tab = b.dataset.tab;
    history.replaceState(null, "", `?tab=${tab}`);
    render();
  }));
  window.addEventListener("storage", (e) => { if (e.key === officeStorageKey) render(); });
  render();
  // Exposed for the test page and for commissioners checking a pack.
  window.nbnflCards = { pools: () => pools(data()), drawPack: (season, seed) => drawPack(data(), season, seed) };
})();

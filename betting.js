// Sidebar › Betting: the week's odds board (spread, moneyline, total from league-core bettingOdds), bets that settle
// from the box scores, pick'em, and leaderboards. Uses league-core.js and teams.js.
//
// On nfl.nbn.today the bets are real NB¥ (window.nbnfl.nby): the signed-in person bets their own nbn.today balance,
// and the server prices each bet with bettingOdds and settles it with bettingSettle from the saved league, so a bet
// can't be priced or settled from the page. Anywhere else (GitHub Pages, a local copy) they're play money kept in
// the league data: bettors are the Members, the person betting is picked at the top and remembered in this browser.
let officeData = emptyOfficeData();
let betCanSave = siteMayEditPage();
try { officeData = readStoredOffice() || emptyOfficeData(); } catch { betCanSave = false; }

const betMemberKey = "nbf-bet-member";
// NB¥ mode: { name, balance, max_stake, season, bets } from the server, or null until loaded / off nfl.nbn.today.
const betNbyApi = window.nbnfl?.nby || null;
let betNby = null;
let betNbyError = "";
function betNbyLoad() {
  return betNbyApi.load().then((r) => { betNby = r; betNbyError = ""; }, (error) => { betNbyError = error.message; }).then(renderAll);
}
// A week stays open until the league moves past it, which happens once every game of the week has its box score
// (leagueCurrentWeek). Within the week, each game closes on its own as soon as its box score is in (renderBoard).
const betNbyWeekClosed = (week) => Boolean(betNbyApi) && week < leagueCurrentWeek(officeData).week;
const betNbyMine = () => (betNby && betNby.name ? betNby.bets.filter((b) => b.member === betNby.name) : []);
// A server bet's status in the play-money shape ({ status, profit }).
const betNbyResult = (b) => ({ status: b.status === "cancel" ? "push" : b.status, refunded: b.status === "cancel", profit: b.status === "won" ? b.to_win : b.status === "lost" ? -b.stake : 0 });
// Refunds and blocks are the head commissioner's.
const betIsCommish = () => typeof siteIsHeadCommissioner === "function" ? siteIsHeadCommissioner() : true;
// Games whose stream has started (live or over) close for betting: the league's YouTube channel, checked every 2 minutes
// with its API key (Home › Latest Stream › Set channel). Without a key nothing closes this way.
let betStreams = null; // [{ title, startedAt, live }] or null before the first check
const betStreamCache = "nbf-bet-streams";
async function betLoadStreams() {
  const yt = officeData.youtubeChannel;
  if (!yt?.id || !yt.apiKey) return;
  try {
    const cached = JSON.parse(sessionStorage.getItem(betStreamCache) || "null");
    if (cached && cached.id === yt.id && Date.now() - cached.at < 2 * 60e3) { betStreams = cached.list; return; }
  } catch { /* no cache */ }
  const api = (path) => fetch(`https://www.googleapis.com/youtube/v3/${path}&key=${encodeURIComponent(yt.apiKey)}`).then(async (res) => {
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body?.error?.message || `YouTube ${res.status}`);
    return body;
  });
  try {
    const list = await api(`playlistItems?part=contentDetails&maxResults=15&playlistId=UULV${yt.id.slice(2)}`);
    const ids = (list.items || []).map((i) => i.contentDetails?.videoId).filter(Boolean);
    const vids = ids.length ? (await api(`videos?part=snippet,liveStreamingDetails&id=${ids.join(",")}`)).items || [] : [];
    betStreams = vids.map((v) => ({ title: v.snippet?.title || "", startedAt: v.liveStreamingDetails?.actualStartTime || null, live: v.snippet?.liveBroadcastContent === "live" }));
    try { sessionStorage.setItem(betStreamCache, JSON.stringify({ id: yt.id, at: Date.now(), list: betStreams })); } catch { /* fine */ }
  } catch { /* keep the last list; betting stays as it was */ }
}
function betStreamedNow(week) {
  if (!betStreams) return { closed: new Set(), live: new Set() };
  const games = betGames(week);
  return { closed: bettingStreamedGames(betStreams, week, games), live: bettingStreamedGames(betStreams.filter((x) => x.live), week, games) };
}
const betStreamWhy = (game, week) => (betStreamedNow(week).closed.has(game) ? `${game.replace("@", " @ ")} is being streamed${betStreamedNow(week).live.has(game) ? " now" : ""}: betting on it closed when the stream started.` : "");
const betBlocked = (bet) => {
  const week = bet.week ?? betWeek;
  for (const g of [bet.game, ...(bet.legs || []).map((l) => l.game)].filter(Boolean)) { const why = betStreamWhy(g, week); if (why) return why; }
  return bettingBlocked(officeData, { season: betSeason(), ...bet });
};
const betEl = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const betStatus = document.querySelector("#bet-status");
const betMoneyNby = (n) => `NB¥${Math.round(n).toLocaleString("en-US")}`; // Pick'em prizes are always NB¥
const betMoney = (n) => `${n < 0 ? "−" : ""}${betNbyApi ? "NB¥" : "$"}${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
const betPrice = (o) => (o > 0 ? `+${o}` : String(o));
const betLine = (l) => (l > 0 ? `+${l}` : l === 0 ? "PK" : String(l));
let betView = "board";
let betMode = "single"; // the slip: "single" bets or a "parlay" of legs from different games
let betLegs = []; // parlay legs: [{ game, week, type, side, line, odds, label }]
let betWeek = null;
let betSlip = null; // { game, type, side, line, odds, label }

function betSeason() { return officeData.standings?.season || currentLeagueYear(); }
function betMembers() { return (officeData.members || []).slice().sort((a, b) => a.name.localeCompare(b.name)); }
function betMe() {
  // On nfl.nbn.today Pick'em lineups (and their NB¥ prizes) belong to the signed-in person's Members entry.
  if (betNbyApi) { const id = window.nbnfl?.member?.id || ""; return betMembers().some((m) => m.id === id) ? id : ""; }
  let id = "";
  try { id = localStorage.getItem(betMemberKey) || ""; } catch { /* fine */ }
  return betMembers().some((m) => m.id === id) ? id : "";
}
function betSave(message) {
  if (!betCanSave) { betStatus.textContent = "Saved league data couldn't be read, so nothing can be saved here."; return false; }
  try { writeStoredOffice(officeData); } catch (error) { betStatus.textContent = `Could not save: ${error.message}.`; return false; }
  if (message) betStatus.textContent = message;
  return true;
}
// Scheduled games for a week of the season (from the schedule, else the box scores for that week).
function betGames(week) {
  const season = betSeason();
  const sched = regularSchedule(officeData).filter((g) => g.season === season && g.week === week);
  if (sched.length) return sched.map((g) => ({ away: g.away, home: g.home, date: g.date, time: g.time }));
  return archivedGames(officeData).filter((g) => g.season === season && g.week === week).map((g) => ({ away: g.away, home: g.home, date: g.date }));
}
function betWeeks() {
  const season = betSeason();
  const set = new Set(regularSchedule(officeData).filter((g) => g.season === season).map((g) => g.week));
  for (const g of archivedGames(officeData)) if (g.season === season && g.week) set.add(g.week);
  return [...set].sort((a, b) => a - b);
}
function betLogo(teamId, size = "") {
  const team = nflTeams.find(({ id }) => id === teamId);
  const wrap = betEl("span", `bet-logo${size ? ` is-${size}` : ""}`);
  const img = document.createElement("img");
  img.src = `https://a.espncdn.com/i/teamlogos/nfl/500/${team?.logo || teamId.toLowerCase()}.png`;
  img.alt = "";
  img.loading = "lazy";
  img.addEventListener("error", () => { img.remove(); wrap.textContent = teamId; }, { once: true });
  wrap.append(img);
  return wrap;
}
function betRecord(teamId) {
  const r = seasonRecordFor(officeData, teamId, betSeason());
  return r ? `${r.w}-${r.l}${r.t ? `-${r.t}` : ""}` : "0-0";
}
const betLocked = (week, g) => Boolean(bettingResult(officeData, betSeason(), week, g.away, g.home));

// ---------- Odds board ----------
function renderBoard() {
  const week = betWeek;
  const season = betSeason();
  const me = betMe();
  const games = betGames(week);
  const box = document.querySelector("#bet-games");
  if (!games.length) { box.replaceChildren(betEl("p", "empty-state", `No games for week ${week}. Import the schedule under Admin › Schedule Import.`)); renderSlip(); return; }
  box.replaceChildren(...games.map((g) => {
    const key = bettingGameKey(g.away, g.home);
    const odds = bettingOdds(officeData, season, week, g.away, g.home);
    const res = bettingResult(officeData, season, week, g.away, g.home);
    const card = betEl("article", `bet-game${res ? " is-final" : ""}`);
    const head = betEl("div", "bet-game-head");
    head.append(betEl("span", "", res ? "FINAL" : [g.date ? new Date(`${g.date}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) : "", g.time || ""].filter(Boolean).join(" · ") || `WEEK ${week}`),
      betEl("span", "bet-cols", ""));
    const cols = head.lastChild;
    cols.append(betEl("b", "", "SPREAD"), betEl("b", "", "MONEY"), betEl("b", "", "TOTAL"));
    card.append(head);
    if (!res && betStreamedNow(week).closed.has(key)) {
      const live = betStreamedNow(week).live.has(key);
      const bar = betEl("div", "bet-block-bar");
      bar.append(betEl("span", `bet-block-tag${live ? " is-live" : ""}`, live ? "● LIVE: betting closed" : "Streamed: betting closed"));
      card.append(bar);
    }
    const gameBlocked = (officeData.bettingSettings?.blocks?.games || []).includes(bettingGameBlockKey(season, week, key));
    if (gameBlocked || (betIsCommish() && !res)) {
      const bar = betEl("div", "bet-block-bar");
      if (gameBlocked) bar.append(betEl("span", "bet-block-tag", "Betting blocked on this game"));
      if (betIsCommish() && !res) {
        const t = betEl("button", "bet-block-toggle", gameBlocked ? "Unblock game" : "Block game");
        t.type = "button";
        t.addEventListener("click", () => betToggleBlock("games", bettingGameBlockKey(season, week, key), `${g.away} @ ${g.home}`));
        bar.append(t);
      }
      card.append(bar);
    }
    const sides = [[g.away, -odds.spread, odds.mlAway, "over", res?.awayScore], [g.home, odds.spread, odds.mlHome, "under", res?.homeScore]];
    sides.forEach(([team, spread, ml, ou, score], i) => {
      const row = betEl("div", "bet-row");
      const who = betEl("a", "bet-team");
      who.href = `team.html?team=${encodeURIComponent(team)}`;
      const nm = betEl("span", "bet-team-name");
      nm.append(betEl("strong", "", teamName(team)), betEl("small", "", `${betRecord(team)}${i ? " · Home" : ""}`));
      who.append(betLogo(team), nm);
      if (res) who.append(betEl("b", `bet-score${score > (i ? res.awayScore : res.homeScore) ? " is-win" : ""}`, String(score)));
      row.append(who);
      const btn = (type, side, line, price, label, top) => {
        const b = betEl("button", "bet-price");
        b.type = "button";
        const why = betBlocked(betMode === "parlay" ? { type: "parlay", week, legs: [{ type, game: key }] } : { type, week, game: key });
        b.disabled = Boolean(res) || betNbyWeekClosed(week) || Boolean(why);
        if (why && !res) b.title = why;
        b.append(betEl("strong", "", top), betEl("small", "", betPrice(price)));
        const picked = betMode === "parlay" ? betLegs.some((l) => l.game === key && l.type === type && l.side === side)
          : betSlip && betSlip.game === key && betSlip.type === type && betSlip.side === side;
        if (picked) b.classList.add("is-picked");
        b.addEventListener("click", () => {
          if (betMode === "parlay") {
            // One leg per game: picking another price in the same game replaces it; picking the same one removes it.
            const same = betLegs.find((l) => l.game === key);
            betLegs = betLegs.filter((l) => l.game !== key);
            if (!(same && same.type === type && same.side === side)) {
              if (betLegs.length >= parlayMaxLegs) { betStatus.textContent = `A parlay can have at most ${parlayMaxLegs} legs.`; renderBoard(); return; }
              betLegs.push({ game: key, week, type, side, line, odds: price, label });
            }
            renderBoard();
            return;
          }
          betSlip = { game: key, week, type, side, line, odds: price, label }; renderBoard(); document.querySelector("#bet-stake")?.focus();
        });
        return b;
      };
      row.append(
        btn("spread", team, spread, -110, `${teamName(team)} ${betLine(spread)}`, betLine(spread)),
        btn("ml", team, undefined, ml, `${teamName(team)} to win`, "ML"),
        btn("total", ou, odds.total, -110, `${ou === "over" ? "Over" : "Under"} ${odds.total} (${g.away} @ ${g.home})`, `${ou === "over" ? "O" : "U"} ${odds.total}`));
      card.append(row);
    });
    // My bets on this game
    const mine = betNbyApi ? betNbyMine().filter((b) => b.season === season && b.week === week && b.game === key && b.status !== "cancel")
      : (officeData.bets || []).filter((b) => b.member === me && b.season === season && b.week === week && b.game === key);
    if (mine.length) card.append(betEl("p", "bet-game-mine", `Your bets: ${mine.map((b) => `${betDescribe(b)} (${betMoney(b.stake)})`).join(" · ")}`));
    return card;
  }));
  renderSlip();
}
function betDescribe(b) {
  const [away, home] = b.game.split("@");
  if (b.type === "total") return `${b.side === "over" ? "Over" : "Under"} ${b.line} ${away}@${home}`;
  if (b.type === "ml") return `${b.side} ML ${betPrice(b.odds)}`;
  return `${b.side} ${betLine(b.line)}`;
}
// Bets are capped at NB¥200 per game per member: every bet on one game counts toward it together (spread, moneyline
// and total; cancelled bets don't). On nfl.nbn.today the server sets the cap (max_stake) and enforces it.
const betGameCap = () => (betNbyApi && Number.isFinite(betNby?.max_stake) ? betNby.max_stake : 200);
function betGameStaked(game, week) {
  const list = betNbyApi ? betNbyMine() : (officeData.bets || []).filter((b) => b.member === betMe() && b.season === betSeason());
  return list.filter((b) => b.game === game && b.week === week && b.status !== "cancel" && !b.refunded).reduce((t, b) => t + (b.stake || 0), 0);
}
const betGameLeft = (slip) => Math.max(0, betGameCap() - betGameStaked(slip.game, slip.week));

// The Single / Parlay switch above the slip.
function renderSlipMode() {
  const holder = document.querySelector("#bet-slip-mode");
  const mk = (mode, text) => {
    const b = betEl("button", `bet-mode${betMode === mode ? " is-active" : ""}`, text);
    b.type = "button";
    b.setAttribute("aria-pressed", String(betMode === mode));
    b.addEventListener("click", () => { betMode = mode; betSlip = null; renderBoard(); });
    return b;
  };
  holder.replaceChildren(mk("single", "Single"), mk("parlay", `Parlay${betLegs.length ? ` (${betLegs.length})` : ""}`));
}
// Parlays this week (play money, or NB¥ from the server).
function betMyParlays() {
  if (betNbyApi) return betNbyMine().filter((b) => b.type === "parlay" && b.week === betWeek && b.status !== "cancel");
  const me = betMe();
  return (officeData.parlays || []).filter((p) => p.member === me && p.season === betSeason() && p.week === betWeek && !p.refunded);
}
function renderParlaySlip(body) {
  const me = betNbyApi ? betNby?.name : betMe();
  if (!me) { body.replaceChildren(betEl("p", "empty-state", betNbyApi ? "Sign in on nbn.today to bet NB¥." : "Choose who you are at the top to place bets.")); return; }
  const legs = betLegs.filter((l) => l.week === betWeek);
  if (legs.length !== betLegs.length) betLegs = legs;
  if (!legs.length) {
    body.replaceChildren(betEl("p", "empty-state", `Click prices in ${parlayMinLegs} to ${parlayMaxLegs} different games to build a parlay. Every leg has to win (a pushed leg drops out). Pays up to +${parlayMaxOdds}; up to ${betMoney(parlayWeeklyStake)} a week in parlays.`));
    return;
  }
  const list = betEl("ol", "bet-legs");
  for (const l of legs) {
    const li = betEl("li");
    li.append(betEl("span", "", l.label), betEl("small", "", betPrice(l.odds)));
    const x = betEl("button", "bet-cancel", "×");
    x.type = "button";
    x.setAttribute("aria-label", `Remove ${l.label}`);
    x.addEventListener("click", () => { betLegs = betLegs.filter((y) => y !== l); renderBoard(); });
    li.append(x);
    list.append(li);
  }
  const odds = parlayOdds(legs);
  const capped = legs.reduce((t, l) => t * bettingDecimal(l.odds), 1) - 1 > parlayMaxOdds / 100;
  const used = betMyParlays().reduce((t, p) => t + (p.stake || 0), 0);
  const left = Math.max(0, parlayWeeklyStake - used);
  const summary = betEl("div", "bet-slip-pick");
  summary.append(betEl("strong", "", `${legs.length}-leg parlay · ${legs.length >= parlayMinLegs ? betPrice(odds) : "add another game"}`),
    betEl("small", "bet-cap-left", `${capped ? `Capped at +${parlayMaxOdds}. ` : ""}${left ? `${betMoney(left)} left for parlays this week` : `You've put the ${betMoney(parlayWeeklyStake)} weekly limit into parlays.`}`));
  const form = betEl("form", "bet-slip-form");
  const input = betEl("input");
  input.id = "bet-stake";
  input.inputMode = "numeric";
  input.placeholder = betNbyApi ? "NB¥" : "Stake";
  input.setAttribute("aria-label", "Parlay stake");
  const parse = () => Math.floor(Number(input.value.replace(/[$¥,\s]/g, "").replace(/^NB/i, "")));
  const towin = betEl("span", "bet-towin", "To win —");
  input.addEventListener("input", () => { const v = parse(); towin.textContent = v > 0 && legs.length >= parlayMinLegs ? `To win ${betMoney(bettingProfit(v, odds))}` : "To win —"; });
  const place = betEl("button", "button button-lime", "Place parlay");
  place.type = "submit";
  place.disabled = legs.length < parlayMinLegs;
  const clear = betEl("button", "workspace-button", "Clear");
  clear.type = "button";
  clear.addEventListener("click", () => { betLegs = []; renderBoard(); });
  form.append(input, towin, place, clear);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const stake = parse();
    if (legs.length < parlayMinLegs) { betStatus.textContent = `A parlay needs at least ${parlayMinLegs} games.`; return; }
    const blockedWhy = betBlocked({ type: "parlay", week: betWeek, legs: legs.map(({ type, game }) => ({ type, game })) });
    if (blockedWhy) { betStatus.textContent = blockedWhy; return; }
    if (!(stake > 0)) { betStatus.textContent = "Enter how much to bet."; return; }
    if (stake > left) { betStatus.textContent = left ? `That's over the ${betMoney(parlayWeeklyStake)} weekly parlay limit: you can put in up to ${betMoney(left)}.` : `You've already put the ${betMoney(parlayWeeklyStake)} weekly limit into parlays.`; return; }
    const season = betSeason();
    for (const l of legs) {
      const [away, home] = l.game.split("@");
      if (bettingResult(officeData, season, l.week, away, home)) { betStatus.textContent = `${l.game.replace("@", " @ ")} is final, so it can't be in a parlay. Take that leg out.`; return; }
    }
    if (betNbyApi) {
      if (stake > (betNby?.balance || 0)) { betStatus.textContent = `You only have ${betMoney(betNby.balance)}.`; return; }
      place.disabled = true;
      betNbyApi.place({ type: "parlay", week: betWeek, legs: legs.map(({ game, type, side }) => ({ game, type, side })), stake }).then((bet) => {
        betStatus.textContent = `Parlay placed: ${legs.length} legs for ${betMoney(bet.stake ?? stake)} at ${betPrice(bet.odds ?? odds)}.`;
        betLegs = [];
        return betNbyLoad();
      }, (error) => { betStatus.textContent = `Not placed: ${error.message}.`; place.disabled = false; });
      return;
    }
    const bal = bettingBalance(officeData, betMe(), season);
    if (stake > bal.balance) { betStatus.textContent = `You only have ${betMoney(bal.balance)} available.`; return; }
    officeData.parlays = [...(officeData.parlays || []), { id: newRecordId("parlay"), season, week: betWeek, member: betMe(),
      legs: legs.map(({ game, type, side, line, odds: o }) => (line === undefined ? { game, type, side, odds: o } : { game, type, side, line, odds: o })),
      stake, odds, placedAt: new Date().toISOString() }];
    if (betSave(`Parlay placed: ${legs.length} legs for ${betMoney(stake)} at ${betPrice(odds)} (to win ${betMoney(bettingProfit(stake, odds))}).`)) { betLegs = []; renderAll(); }
  });
  body.replaceChildren(list, summary, form);
}
// This week's parlays under "My bets".
function betParlayItems() {
  return betMyParlays().map((p) => {
    const s = betNbyApi ? betNbyResult(p) : parlaySettle(officeData, p);
    const li = betEl("li", `is-${s.status} bet-parlay-item`);
    const legs = (p.legs || []).map((l, i) => `${betDescribe({ ...l, week: p.week })}${s.legs ? ` (${s.legs[i]})` : ""}`).join(" + ");
    li.append(betEl("span", "", `Parlay: ${p.label || legs}`), betEl("small", "", `${betMoney(p.stake)} · ${betPrice(p.odds)}`),
      betEl("b", "", s.status === "open" ? "OPEN" : s.status === "push" ? (s.refunded ? "REFUNDED" : "PUSH") : `${s.status === "won" ? "WON" : "LOST"} ${betMoney(s.profit)}`));
    if (!betNbyApi && s.status === "open" && (s.legs || []).every((x) => x === "open")) {
      const x = betEl("button", "bet-cancel", "×");
      x.type = "button";
      x.title = "Cancel this parlay (only before any of its games is played)";
      x.setAttribute("aria-label", x.title);
      x.addEventListener("click", () => { officeData.parlays = officeData.parlays.filter((y) => y.id !== p.id); if (betSave("Parlay cancelled.")) renderAll(); });
      li.append(x);
    }
    return li;
  });
}

function renderSlip() {
  renderSlipMode();
  if (betMode === "parlay") {
    renderParlaySlip(document.querySelector("#bet-slip-body"));
    renderMyWeekBets();
    return;
  }
  if (betNbyApi) return renderNbySlip();
  const body = document.querySelector("#bet-slip-body");
  const me = betMe();
  const season = betSeason();
  if (!me) { body.replaceChildren(betEl("p", "empty-state", betMembers().length ? "Choose who you are at the top to place bets." : "Add people on the Members page first; they're the bettors.")); }
  else if (!betSlip) { body.replaceChildren(betEl("p", "empty-state", `Click a spread, moneyline or total to add it here. Up to ${betMoney(betGameCap())} a game, all your bets on it together.`)); }
  else {
    const wrap = betEl("div", "bet-slip-pick");
    wrap.append(betEl("strong", "", betSlip.label), betEl("span", "", `${betSlip.type === "ml" ? "Moneyline" : betSlip.type === "spread" ? "Spread" : "Total"} · ${betPrice(betSlip.odds)}`));
    const bal = bettingBalance(officeData, me, season);
    const left = betGameLeft(betSlip);
    wrap.append(betEl("small", "bet-cap-left", left > 0 ? `${betMoney(left)} left to bet on this game (${betMoney(betGameCap())} a game)` : `You've bet the ${betMoney(betGameCap())} limit on this game.`));
    const form = betEl("form", "bet-slip-form");
    const input = betEl("input");
    input.id = "bet-stake";
    input.inputMode = "numeric";
    input.placeholder = "Stake";
    input.setAttribute("aria-label", "Stake");
    const towin = betEl("span", "bet-towin", "To win —");
    input.addEventListener("input", () => {
      const v = Math.floor(Number(input.value.replace(/[$,\s]/g, "")));
      towin.textContent = v > 0 ? `To win ${betMoney(bettingProfit(v, betSlip.odds))}` : "To win —";
    });
    const place = betEl("button", "button button-lime", "Place bet");
    place.type = "submit";
    const cancel = betEl("button", "workspace-button", "Clear");
    cancel.type = "button";
    cancel.addEventListener("click", () => { betSlip = null; renderBoard(); });
    form.append(input, towin, place, cancel);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const stake = Math.floor(Number(input.value.replace(/[$,\s]/g, "")));
      if (!(stake > 0)) { betStatus.textContent = "Enter how much to bet."; return; }
      if (stake > bal.balance) { betStatus.textContent = `You only have ${betMoney(bal.balance)} available.`; return; }
      if (stake > betGameLeft(betSlip)) { betStatus.textContent = betGameLeft(betSlip) ? `That's over the ${betMoney(betGameCap())} limit for this game: you can add up to ${betMoney(betGameLeft(betSlip))}.` : `You've already bet the ${betMoney(betGameCap())} limit on this game.`; return; }
      const [away, home] = betSlip.game.split("@");
      if (bettingResult(officeData, season, betSlip.week, away, home)) { betStatus.textContent = "That game is final; betting is closed."; return; }
      const blockedWhy = betBlocked({ type: betSlip.type, week: betSlip.week, game: betSlip.game });
      if (blockedWhy) { betStatus.textContent = blockedWhy; return; }
      const bet = { id: newRecordId("bet"), season, week: betSlip.week, game: betSlip.game, member: me, type: betSlip.type, side: betSlip.side, odds: betSlip.odds, stake, placedAt: new Date().toISOString() };
      if (betSlip.line !== undefined) bet.line = betSlip.line;
      officeData.bets = [...(officeData.bets || []), bet];
      const label = betSlip.label;
      if (betSave(`Bet placed: ${label} for ${betMoney(stake)} (to win ${betMoney(bettingProfit(stake, bet.odds))}).`)) { betSlip = null; renderAll(); }
    });
    body.replaceChildren(wrap, form);
  }
  renderMyWeekBets();
}
function renderMyWeekBets() {
  if (betNbyApi) return renderNbyMine();
  const me = betMe();
  const season = betSeason();
  const list = document.querySelector("#bet-mine");
  const mine = me ? (officeData.bets || []).filter((b) => b.member === me && b.season === season && b.week === betWeek) : [];
  const parlays = me ? betParlayItems() : [];
  list.replaceChildren(...(mine.length || parlays.length ? [...mine.map((b) => {
    const s = bettingSettle(officeData, b);
    const li = betEl("li", `is-${s.status}`);
    li.append(betEl("span", "", betDescribe(b)), betEl("small", "", `${betMoney(b.stake)} · ${betPrice(b.odds)}`),
      betEl("b", "", s.status === "open" ? "OPEN" : s.status === "push" ? (s.refunded ? "REFUNDED" : "PUSH") : `${s.status === "won" ? "WON" : "LOST"} ${betMoney(s.profit)}`));
    if (s.status === "open") {
      const x = betEl("button", "bet-cancel", "×");
      x.type = "button";
      x.title = "Cancel this bet (only while the game hasn't been played)";
      x.setAttribute("aria-label", x.title);
      x.addEventListener("click", () => { officeData.bets = officeData.bets.filter((y) => y.id !== b.id); if (betSave("Bet cancelled.")) renderAll(); });
      li.append(x);
    }
    return li;
  }), ...parlays] : [betEl("li", "bet-none", me ? "No bets this week." : "—")]));
}

// The bet slip in NB¥ mode: the server places the bet at its own price, from the signed-in person's NB¥.
function renderNbySlip() {
  const body = document.querySelector("#bet-slip-body");
  const name = betNby?.name;
  if (betNbyError) body.replaceChildren(betEl("p", "empty-state", `Couldn't load NB¥ betting: ${betNbyError}.`));
  else if (!betNby) body.replaceChildren(betEl("p", "empty-state", "Loading your NB¥…"));
  else if (!name) {
    const p = betEl("p", "empty-state", "Bets here are real NB¥, from your nbn.today balance. ");
    const a = betEl("a", "", "Sign in on nbn.today");
    a.href = window.nbnfl.signInUrl || "https://nbn.today/";
    a.target = "_blank";
    a.rel = "noopener";
    p.append(a, " to bet.");
    body.replaceChildren(p);
  } else if (!betSlip) body.replaceChildren(betEl("p", "empty-state", `Click a spread, moneyline or total to add it here. Up to ${betMoney(betGameCap())} a game, all your bets on it together.`));
  else {
    const wrap = betEl("div", "bet-slip-pick");
    wrap.append(betEl("strong", "", betSlip.label), betEl("span", "", `${betSlip.type === "ml" ? "Moneyline" : betSlip.type === "spread" ? "Spread" : "Total"} · ${betPrice(betSlip.odds)}`));
    const leftNby = betGameLeft(betSlip);
    wrap.append(betEl("small", "bet-cap-left", leftNby > 0 ? `${betMoney(leftNby)} left to bet on this game (${betMoney(betGameCap())} a game, all your bets on it together)` : `You've bet the ${betMoney(betGameCap())} limit on this game.`));
    const form = betEl("form", "bet-slip-form");
    const input = betEl("input");
    input.id = "bet-stake";
    input.inputMode = "numeric";
    input.placeholder = "NB¥";
    input.setAttribute("aria-label", "Stake in NB¥");
    const towin = betEl("span", "bet-towin", "To win —");
    input.addEventListener("input", () => {
      const v = Math.floor(Number(input.value.replace(/[$¥,\s]/g, "").replace(/^NB/i, "")));
      towin.textContent = v > 0 ? `To win ${betMoney(bettingProfit(v, betSlip.odds))}` : "To win —";
    });
    const place = betEl("button", "button button-lime", "Place bet");
    place.type = "submit";
    const cancel = betEl("button", "workspace-button", "Clear");
    cancel.type = "button";
    cancel.addEventListener("click", () => { betSlip = null; renderBoard(); });
    form.append(input, towin, place, cancel);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const stake = Math.floor(Number(input.value.replace(/[$¥,\s]/g, "").replace(/^NB/i, "")));
      if (!(stake > 0)) { betStatus.textContent = "Enter how much NB¥ to bet."; return; }
      const blockedWhy = betBlocked({ type: betSlip.type, week: betSlip.week, game: betSlip.game });
      if (blockedWhy) { betStatus.textContent = blockedWhy; return; }
      if (stake > betNby.balance) { betStatus.textContent = `You only have ${betMoney(betNby.balance)}.`; return; }
      if (stake > betGameLeft(betSlip)) { betStatus.textContent = betGameLeft(betSlip) ? `That's over the ${betMoney(betGameCap())} limit for this game: you can add up to ${betMoney(betGameLeft(betSlip))}.` : `You've already bet the ${betMoney(betGameCap())} limit on this game.`; return; }
      const slip = betSlip;
      place.disabled = true;
      betNbyApi.place({ week: slip.week, game: slip.game, type: slip.type, side: slip.side, stake }).then((bet) => {
        // The server's price can differ from the page's if the league changed since it loaded.
        betStatus.textContent = `Bet placed: ${bet.label} for ${betMoney(bet.stake)} at ${betPrice(bet.odds)} (to win ${betMoney(bet.to_win)}).`;
        betSlip = null;
        return betNbyLoad();
      }, (error) => { betStatus.textContent = `Not placed: ${error.message}.`; place.disabled = false; });
    });
    body.replaceChildren(wrap, form);
  }
  renderNbyMine();
}
function renderNbyMine() {
  const name = betNby?.name;
  const list = document.querySelector("#bet-mine");
  const mine = betNbyMine().filter((b) => b.week === betWeek && b.status !== "cancel" && b.type !== "parlay" && b.type !== "future");
  const parlays = betParlayItems();
  list.replaceChildren(...(mine.length ? mine.map((b) => {
    const s = betNbyResult(b);
    const li = betEl("li", `is-${s.status}`);
    li.append(betEl("span", "", b.label || betDescribe(b)), betEl("small", "", `${betMoney(b.stake)} · ${betPrice(b.odds)}`),
      betEl("b", "", s.status === "open" ? "OPEN" : s.status === "push" ? (s.refunded ? "REFUNDED" : "PUSH") : `${s.status === "won" ? "WON" : "LOST"} ${betMoney(s.profit)}`));
    if (s.status === "open") {
      const x = betEl("button", "bet-cancel", "×");
      x.type = "button";
      x.title = "Cancel this bet and get your NB¥ back (only while betting on its week is open)";
      x.setAttribute("aria-label", x.title);
      x.addEventListener("click", () => {
        x.disabled = true;
        betNbyApi.cancel(b.id).then(() => { betStatus.textContent = "Bet cancelled, NB¥ refunded."; return betNbyLoad(); },
          (error) => { betStatus.textContent = `Not cancelled: ${error.message}.`; x.disabled = false; });
      });
      li.append(x);
    }
    return li;
  }).concat(parlays) : parlays.length ? parlays : [betEl("li", "bet-none", name ? "No bets this week." : "—")]));
}

// ---------- Pick'em: a weekly lineup (QB, RB, WR, TE, FLEX, D/ST) scored from the box scores ----------
const pickemLabels = { QB: "QB", RB: "RB", WR: "WR", TE: "TE", FLEX: "FLEX", DST: "D/ST" };
const pickemFirstPos = (pos) => String(pos || "").toUpperCase().split(/[\s/,-]+/).find(Boolean) || "";
// Everyone who can fill a slot this week: main-roster players on teams playing, by position.
function pickemPool(week) {
  const season = betSeason();
  const playing = new Map();
  for (const g of betGames(week)) { playing.set(g.away, g.home); playing.set(g.home, g.away); }
  const pool = [];
  // Players on the injury report can't be picked.
  const hurtIds = new Set((officeData.injuries || []).map((e) => e.playerId).filter(Boolean));
  const hurtNames = new Set((officeData.injuries || []).map((e) => `${normalizePlayerName(e.player)}|${e.teamId}`));
  for (const [team, opp] of playing) {
    for (const player of officeData.teams[team]?.roster || []) {
      if (!isPlayerOnSeason(player, season)) continue;
      if (hurtIds.has(player.id) || hurtNames.has(`${normalizePlayerName(player.name)}|${team}`)) continue;
      const entry = seasonEntry(player, season);
      if (isOnCel(entry) || (isPracticeSquad(entry) && !isPsElevated(entry))) continue;
      const pos = pickemFirstPos(entry.position);
      if (["QB", "RB", "HB", "FB", "WR", "TE"].includes(pos)) pool.push({ name: player.name, team, pos, opp, cap: capHitFor(entry) });
    }
  }
  return pool.sort((a, b) => b.cap - a.cap);
}
// Each player's (and D/ST's) average Pick'em score this season, over the games he has stats in, for the pick lists.
// { "name|team": { avg, games } }, worked out once per box-score count.
let pickemAvgCache = null;
function pickemAverages(pool) {
  const season = betSeason();
  const games = countedGames(officeData).filter((g) => boxSeason(officeData, g).season === season && Number.isInteger(g.week));
  const stamp = `${season}|${games.length}|${pool.length}`;
  if (pickemAvgCache?.stamp === stamp) return pickemAvgCache.map;
  const map = new Map();
  const add = (key, pts) => { const r = map.get(key) || { total: 0, games: 0 }; r.total += pts; r.games += 1; map.set(key, r); };
  const byTeam = new Map();
  for (const p of pool) { if (!byTeam.has(p.team)) byTeam.set(p.team, []); byTeam.get(p.team).push(p); }
  for (const g of games) {
    for (const { team } of g.teams || []) {
      add(`DST|${team}`, pickemDefensePoints(officeData, season, g.week, team).points);
      for (const p of byTeam.get(team) || []) {
        const s = pickemPlayerPoints(officeData, season, g.week, p);
        if (s.played && s.line !== "No stats") add(`${normalizePlayerName(p.name)}|${team}`, s.points);
      }
    }
  }
  for (const r of map.values()) r.avg = pickemRound(r.total / r.games);
  pickemAvgCache = { stamp, map };
  return map;
}
const pickemAvgText = (r) => (r ? ` · avg ${r.avg.toFixed(1)}` : " · avg —");
function pickemLineup(member, week) {
  return (officeData.lineups || []).find((l) => l.member === member && l.season === betSeason() && l.week === week) || null;
}
const pickemFinal = (week, team) => Boolean(team && pickemGame(officeData, betSeason(), week, team));
function renderPickem() {
  const week = betWeek, season = betSeason(), me = betMe();
  const grid = document.querySelector("#bet-pick-grid");
  if (!betGames(week).length) { grid.replaceChildren(betEl("p", "empty-state", `No games for week ${week}.`)); return; }
  if (!me) { grid.replaceChildren(betEl("p", "empty-state", betNbyApi ? (window.nbnfl?.name ? "Your nbn.today account isn't on the league's Members list yet, so you can't set a Pick'em lineup. Ask the commissioner to add you." : "Sign in on nbn.today to set your Pick'em lineup.")
    : betMembers().length ? "Choose who you are at the top to set your lineup." : "Add people on the Members page first; they set the lineups.")); return; }
  const lineup = pickemLineup(me, week);
  const scored = pickemLineupPoints(officeData, lineup || { season, week, slots: {} });
  const avgs = pickemAverages(pickemPool(week));
  // Pick lists run from the highest season average down; players with no games yet go last (by cap hit).
  const avgOf = (key) => avgs.get(key)?.avg ?? -Infinity;
  const pool = pickemPool(week).sort((a, b) => avgOf(`${normalizePlayerName(b.name)}|${b.team}`) - avgOf(`${normalizePlayerName(a.name)}|${a.team}`) || b.cap - a.cap);
  const used = new Set(Object.entries(lineup?.slots || {}).filter(([k]) => k !== "DST").map(([, v]) => `${normalizePlayerName(v.name)}|${v.team}`));
  const card = betEl("div", "management-panel pk-card");
  const head = betEl("div", "pk-head");
  head.append(betEl("h3", "", `Week ${week} lineup`), betEl("strong", "pk-total", `${scored.total.toFixed(2)} pts`));
  // Lock in: once a lineup is locked in for the week, none of its spots can change (the commissioner can unlock it).
  const lockedIn = Boolean(lineup?.lockedAt);
  const lockBar = betEl("div", "pk-lockbar");
  if (lockedIn) {
    lockBar.append(betEl("span", "pk-lockedin", `🔒 Picks locked in ${new Date(lineup.lockedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`));
    if (siteIsCommissioner()) {
      const un = betEl("button", "workspace-button", "Unlock (commissioner)");
      un.type = "button";
      un.addEventListener("click", () => {
        const l = pickemLineup(me, week);
        if (!l) return;
        delete l.lockedAt;
        if (betSave("Lineup unlocked.")) renderPickem();
      });
      lockBar.append(un);
    }
  } else if (lineup && Object.keys(lineup.slots || {}).length) {
    const lock = betEl("button", "button button-lime", "Lock in picks");
    lock.type = "button";
    lock.addEventListener("click", async () => {
      const empty = pickemSlots.filter(([k]) => !lineup.slots?.[k]).map(([k]) => pickemLabels[k]);
      if (!await confirmAction(`Lock in your Week ${week} picks? You won't be able to change them this week.${empty.length ? ` ${empty.join(", ")} ${empty.length === 1 ? "is" : "are"} still empty and will stay empty.` : ""}`, { confirmLabel: "Lock in" })) return;
      const l = pickemLineup(me, week);
      if (!l) return;
      l.lockedAt = new Date().toISOString();
      if (betSave(`Week ${week} picks locked in.`)) renderPickem();
    });
    lockBar.append(lock, betEl("small", "", "Once locked in, your lineup can't be changed this week."));
  }
  head.append(lockBar);
  card.append(head, betEl("p", "hs-help", "Pick 1 QB, 1 RB, 1 WR, 1 TE, 1 FLEX (RB, WR or TE) and 1 D/ST from teams playing this week. Each spot locks once that player's game is final. Scoring: half-point PPR (passing yard 0.04, TD 4, INT −2; rushing/receiving yard 0.1, TD 6, catch 0.5); D/ST: points allowed (0 = 14 down to 35+ = −4), yards allowed (under 100 = 17 down to 550+ = −7), sack 1, INT 2, fumble recovery 2, forced fumble 1, safety 2, blocked kick 2, defensive or return TD 6, 0.1 per INT/fumble return yard."));
  const list = betEl("div", "pk-slots");
  for (const [slot, positions] of pickemSlots) {
    const row = betEl("div", "pk-slot");
    row.append(betEl("b", "pk-slot-label", pickemLabels[slot]));
    const pick = lineup?.slots?.[slot];
    const pickTeam = slot === "DST" ? pick : pick?.team;
    const locked = lockedIn || pickemFinal(week, pickTeam);
    const info = betEl("div", "pk-slot-info");
    if (pick) {
      const s = scored.slots[slot];
      const name = slot === "DST" ? `${teamName(pick)} D/ST` : `${pick.name}`;
      info.append(betLogo(pickTeam), betEl("span", "pk-slot-name", name), betEl("small", "", slot === "DST" ? "" : `${pick.pos || ""} · ${pick.team}`));
      if (s?.played) info.append(betEl("small", "pk-slot-line", s.line));
      row.append(info, betEl("strong", `pk-slot-pts${s?.played ? "" : " is-pending"}`, s?.played ? s.points.toFixed(2) : "—"));
    } else { info.append(betEl("span", "pk-slot-empty", "Empty")); row.append(info, betEl("strong", "pk-slot-pts is-pending", "—")); }
    if (!locked) {
      const sel = betEl("select", "pk-select");
      sel.setAttribute("aria-label", `Choose your ${pickemLabels[slot]}`);
      sel.append(new Option(pick ? "Change…" : "Choose…", ""));
      const playedOpts = document.createElement("optgroup");
      playedOpts.label = "Game already played";
      playedOpts.className = "pk-played";
      if (slot === "DST") {
        // Teams whose game is already final stay in the list, grayed out, so it's clear why they can't be picked.
        const dst = betGames(week).flatMap((g) => [[g.away, g.home], [g.home, g.away]]).sort((a, b) => avgOf(`DST|${b[0]}`) - avgOf(`DST|${a[0]}`));
        for (const [t, o] of dst) {
          const done = pickemFinal(week, t);
          const opt = new Option(`${teamName(t)} D/ST (vs ${o})${pickemAvgText(avgs.get(`DST|${t}`))}${done ? " · played" : ""}`, `DST|${t}`);
          opt.disabled = done;
          (done ? playedOpts : sel).append(opt);
        }
      } else {
        for (const p of pool) {
          if (!positions.includes(p.pos)) continue;
          const key = `${normalizePlayerName(p.name)}|${p.team}`;
          if (used.has(key) && !(pick && normalizePlayerName(pick.name) === normalizePlayerName(p.name) && pick.team === p.team)) continue;
          const done = pickemFinal(week, p.team);
          const opt = new Option(`${p.name} · ${p.pos} · ${p.team} vs ${p.opp}${pickemAvgText(avgs.get(key))}${done ? " · played" : ""}`, `${p.team}|${p.pos}|${p.name}`);
          opt.disabled = done;
          (done ? playedOpts : sel).append(opt);
        }
      }
      if (playedOpts.children.length) sel.append(playedOpts);
      sel.addEventListener("change", () => {
        if (!sel.value || sel.selectedOptions[0]?.disabled) return;
        const all = (officeData.lineups || []).filter((l) => !(l.member === me && l.season === season && l.week === week));
        const slots = { ...(lineup?.slots || {}) };
        if (slot === "DST") slots.DST = sel.value.split("|")[1];
        else { const [team, pos, ...rest] = sel.value.split("|"); slots[slot] = { name: rest.join("|"), team, pos }; }
        officeData.lineups = [...all, { season, week, member: me, slots }];
        if (betSave(`${pickemLabels[slot]}: ${slot === "DST" ? `${teamName(slots.DST)} D/ST` : slots[slot].name}.`)) renderPickem();
      });
      row.append(sel);
    } else row.append(betEl("span", "pk-lock", "LOCKED"));
    list.append(row);
  }
  card.append(list);
  // This week's scores for everyone
  const others = betMembers().map((m) => ({ m, l: pickemLineup(m.id, week) })).filter((x) => x.l)
    .map((x) => ({ ...x, pts: pickemLineupPoints(officeData, x.l).total })).sort((a, b) => b.pts - a.pts);
  const side = betEl("div", "management-panel pk-week");
  side.append(betEl("h3", "", `Week ${week} scores`));
  const ol = betEl("ol", "pk-week-list");
  ol.append(...(others.length ? others.map((x) => { const li = betEl("li", x.m.id === me ? "is-me" : ""); li.append(betEl("span", "", x.m.name), betEl("b", "", x.pts.toFixed(2))); return li; }) : [betEl("li", "bet-none", "No lineups yet.")]));
  side.append(ol);
  const winners = pickemPrizes(officeData, season).filter((p) => p.kind === "week" && p.week === week);
  side.append(betEl("p", "pk-prize", winners.length
    ? `🏆 ${winners.map((p) => p.memberName).join(" & ")} ${winners.length > 1 ? "tie and each win" : "wins"} ${betMoneyNby(pickemWeeklyPrize)}.`
    : `This week's top score wins ${betMoneyNby(pickemWeeklyPrize)} once all of the week's box scores are in.`));
  grid.replaceChildren(card, side);
}

// ---------- Weekly net: how a bettor did last week and is doing this week ----------
// Game bets and parlays carry their week; futures are season-long and aren't counted. Weeks are the league's (the
// current week, and the one before it).
function betWeekPair() {
  const cur = leagueCurrentWeek(officeData).week;
  return { cur, prev: cur > 1 ? cur - 1 : null };
}
// A bettor's game bets and parlays this season: [{ week, s, stake }]. key: the member id (play money) or NB¥ name.
function betWeekRows(key) {
  const season = betSeason();
  if (betNbyApi) return (betNby?.bets || []).filter((b) => b.member === key && b.season === season && b.type !== "future" && b.status !== "cancel")
    .map((b) => ({ week: b.week, s: betNbyResult(b), stake: b.stake }));
  return [...(officeData.bets || []).filter((b) => b.member === key && b.season === season).map((b) => ({ week: b.week, s: bettingSettle(officeData, b), stake: b.stake })),
    ...(officeData.parlays || []).filter((p) => p.member === key && p.season === season).map((p) => ({ week: p.week, s: parlaySettle(officeData, p), stake: p.stake }))];
}
// { net, won, lost, pushes, open, bets } for one week.
function betWeekNet(rows, week) {
  const r = { net: 0, won: 0, lost: 0, pushes: 0, open: 0, bets: 0 };
  for (const x of rows) {
    if (x.week !== week || x.s.refunded) continue;
    r.bets += 1;
    if (x.s.status === "open") { r.open += x.stake; continue; }
    r.net += x.s.profit;
    r[x.s.status === "won" ? "won" : x.s.status === "lost" ? "lost" : "pushes"] += 1;
  }
  return r;
}
const betSigned = (n) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${betMoney(Math.abs(n))}`;
const betNetCell = (tr, r) => {
  const td = tr.insertCell();
  if (!r.bets) { td.textContent = "—"; return; }
  td.textContent = r.won + r.lost + r.pushes ? betSigned(r.net) : "Open";
  td.className = r.won + r.lost + r.pushes ? (r.net > 0 ? "bet-up" : r.net < 0 ? "bet-down" : "") : "";
  td.title = `${r.won}-${r.lost}-${r.pushes}${r.open ? ` · ${betMoney(r.open)} riding` : ""}`;
};
// Two small cards under the balance: last week and this week.
function betWeekCards(key) {
  if (!key) return [];
  const rows = betWeekRows(key);
  const { cur, prev } = betWeekPair();
  const card = (label, week) => {
    const r = betWeekNet(rows, week);
    const el = betEl("div", `bet-week-net${r.won + r.lost + r.pushes ? (r.net > 0 ? " is-up" : r.net < 0 ? " is-down" : "") : ""}`);
    el.append(betEl("span", "", `${label} · Wk ${week}`),
      betEl("b", "", r.bets ? (r.won + r.lost + r.pushes ? betSigned(r.net) : "$0") : "No bets"),
      betEl("small", "", r.bets ? `${r.won}-${r.lost}-${r.pushes}${r.open ? ` · ${betMoney(r.open)} riding` : ""}` : ""));
    return el;
  };
  const wrap = betEl("div", "bet-week-nets");
  if (prev) wrap.append(card("Last week", prev));
  wrap.append(card("This week", cur));
  return [wrap];
}

// ---------- Leaderboards ----------
// NB¥ mode's bankroll board: everyone who bet NB¥ this season, by what they've won or lost.
function renderNbyLeaders() {
  const rows = new Map();
  for (const b of betNby?.bets || []) {
    if (b.status === "cancel") continue;
    const r = rows.get(b.member) || { name: b.member, net: 0, won: 0, lost: 0, pushes: 0, open: 0 };
    if (b.status === "open") r.open += b.stake;
    else { r.net += betNbyResult(b).profit; r[b.status === "won" ? "won" : b.status === "lost" ? "lost" : "pushes"] += 1; }
    rows.set(b.member, r);
  }
  const sorted = [...rows.values()].sort((a, b) => b.net - a.net);
  document.querySelector("#bet-lb-money").replaceChildren(...(sorted.length ? sorted.map((r, i) => {
    const tr = document.createElement("tr");
    if (r.name === betNby.name) tr.className = "is-me";
    for (const v of [String(i + 1), r.name, `${r.net > 0 ? "+" : ""}${betMoney(r.net)}`, `${r.won}-${r.lost}-${r.pushes}`]) tr.insertCell().textContent = v;
    tr.cells[2].className = r.net >= 0 ? "bet-up" : "bet-down";
    const wk = betWeekRows(r.name), { cur, prev } = betWeekPair();
    betNetCell(tr, prev ? betWeekNet(wk, prev) : { bets: 0 });
    betNetCell(tr, betWeekNet(wk, cur));
    tr.insertCell().textContent = r.open ? betMoney(r.open) : "—";
    return tr;
  }) : [Object.assign(document.createElement("tr"), { innerHTML: '<td colspan="7" class="empty-state">No NB¥ bets this season yet.</td>' })]));
}
function renderLeaders() {
  const season = betSeason();
  const me = betMe();
  const members = betMembers();
  if (betNbyApi) renderNbyLeaders();
  else {
    const money = members.map((m) => ({ m, ...bettingBalance(officeData, m.id, season) })).sort((a, b) => b.balance + b.open - (a.balance + a.open));
    document.querySelector("#bet-lb-money").replaceChildren(...(money.length ? money.map((r, i) => {
      const tr = document.createElement("tr");
      for (const v of [String(i + 1), r.m.name, betMoney(r.settled), `${r.won}-${r.lost}-${r.pushes}`]) tr.insertCell().textContent = v;
      tr.cells[2].className = r.settled >= r.start ? "bet-up" : "bet-down";
      const wk = betWeekRows(r.m.id), { cur, prev } = betWeekPair();
      betNetCell(tr, prev ? betWeekNet(wk, prev) : { bets: 0 });
      betNetCell(tr, betWeekNet(wk, cur));
      tr.insertCell().textContent = r.open ? betMoney(r.open) : "—";
      if (r.m.id === me) tr.className = "is-me";
      return tr;
    }) : [Object.assign(document.createElement("tr"), { innerHTML: '<td colspan="7" class="empty-state">No members yet.</td>' })]));
  }
  const picks = members.map((m) => {
    let total = 0, weeks = 0, week = 0;
    for (const l of (officeData.lineups || []).filter((x) => x.member === m.id && x.season === season)) {
      const pts = pickemLineupPoints(officeData, l).total;
      total += pts;
      if (Object.values(pickemLineupPoints(officeData, l).slots).some((x) => x.played)) weeks += 1;
      if (l.week === betWeek) week = pts;
    }
    return { m, total: Math.round(total * 100) / 100, weeks, week };
  }).sort((a, b) => b.total - a.total);
  const prizes = pickemPrizes(officeData, season);
  const seasonDone = prizes.some((p) => p.kind === "season");
  const prizeRows = prizes.slice().sort((a, b) => (a.kind === "season" ? -1 : b.kind === "season" ? 1 : b.week - a.week)).map((p) => {
    const tr = document.createElement("tr");
    for (const v of [p.kind === "season" ? `${season} season` : `Week ${p.week}`, `${p.memberName}${p.tied ? " (tie)" : ""}`, p.points.toFixed(2), betMoneyNby(p.amount)]) tr.insertCell().textContent = v;
    if (p.member === me) tr.className = "is-me";
    return tr;
  });
  if (!seasonDone) {
    const tr = document.createElement("tr");
    for (const v of [`${season} season`, "Decided once the Super Bowl is logged", "—", betMoneyNby(pickemSeasonPrize)]) tr.insertCell().textContent = v;
    prizeRows.unshift(tr);
  }
  document.querySelector("#bet-lb-prizes").replaceChildren(...prizeRows);
  document.querySelector("#bet-lb-picks").replaceChildren(...(picks.length ? picks.map((r, i) => {
    const tr = document.createElement("tr");
    for (const v of [String(i + 1), r.m.name, r.total.toFixed(2), String(r.weeks), r.week ? r.week.toFixed(2) : "—"]) tr.insertCell().textContent = v;
    return tr;
  }) : [Object.assign(document.createElement("tr"), { innerHTML: '<td colspan="5" class="empty-state">No members yet.</td>' })]));
}

// ---------- Futures ----------
let futSlip = null; // { market, marketTitle, option, label, odds, side }
let futCache = null;
function futMarkets() {
  const stamp = `${betSeason()}|${countedGames(officeData).length}|${(officeData.gameArchive || []).length}|${(officeData.awards || []).length}|${leagueCurrentWeek(officeData).week}`;
  if (futCache?.stamp !== stamp) futCache = { stamp, data: futuresMarkets(officeData, betSeason()) };
  return futCache.data;
}
function futMyBets() {
  if (betNbyApi) return betNbyMine().filter((b) => b.type === "future").map((b) => ({ ...b, settle: betNbyResult(b) }));
  const me = betMe();
  return (officeData.futureBets || []).filter((b) => b.member === me && b.season === betSeason()).map((b) => ({ ...b, settle: futuresSettle(officeData, b) }));
}
function futStakedOn(market) { return futMyBets().filter((b) => b.market === market && b.status !== "cancel" && !b.refunded).reduce((t, b) => t + b.stake, 0); }
function futMarketTitle(id) { return futMarkets().markets.find((m) => m.id === id)?.title || id; }
function futSideLabel(b) {
  const m = futMarkets().markets.find((x) => x.id === b.market);
  if (String(b.side).startsWith("field")) return "Anyone else";
  return m?.options.find((o) => o.id === b.side)?.label || b.label || b.side;
}
function renderFutures() {
  const box = document.querySelector("#fut-markets");
  const fm = futMarkets();
  const head = betEl("div", "fut-head");
  head.append(betEl("p", fm.open ? "fut-open" : "fut-closed", fm.open ? `${fm.season} futures are open. Prices lock in when you place the bet.` : fm.reason));
  const groups = ["Team", "Division", "Award", "Stat leader"];
  const sections = groups.map((g) => {
    const markets = fm.markets.filter((m) => m.group === g);
    if (!markets.length) return null;
    const sec = betEl("section", "fut-group");
    sec.append(betEl("h3", "fut-group-title", g === "Team" ? "Champions" : g === "Division" ? "Division winners" : g === "Award" ? "Awards" : "Stat leaders"));
    const grid = betEl("div", "fut-grid");
    for (const m of markets) {
      const card = betEl("article", "fut-card");
      const h = betEl("header", "fut-card-head");
      h.append(betEl("h4", "", m.title));
      const mWhy = betBlocked({ type: "future", market: m.id });
      if (m.suspended) h.append(betEl("span", "fut-tag", "Paused"));
      else if (mWhy) h.append(betEl("span", "fut-tag", "Blocked"));
      if (betIsCommish() && fm.open) {
        const on = (officeData.bettingSettings?.blocks?.markets || []).includes(m.id);
        const t = betEl("button", "bet-block-toggle", on ? "Unblock" : "Block");
        t.type = "button";
        t.title = on ? "Let members bet on this market again" : "Stop new bets on this market";
        t.addEventListener("click", () => betToggleBlock("markets", m.id, m.title));
        h.append(t);
      }
      card.append(h);
      const list = betEl("ol", "fut-options");
      for (const o of m.options.slice(0, m.group === "Division" ? 4 : 14)) {
        const li = betEl("li");
        const who = betEl("span", "fut-who");
        if (o.team && typeof overviewLogo === "function") who.append(overviewLogo(o.team));
        who.append(betEl("span", "", o.label));
        if (o.detail) who.append(betEl("small", "", o.detail));
        const btn = betEl("button", "bet-price fut-price", betPrice(o.odds));
        btn.type = "button";
        btn.disabled = !fm.open || m.suspended || Boolean(mWhy);
        if (mWhy) btn.title = mWhy;
        if (futSlip?.market === m.id && futSlip?.option === o.id) btn.classList.add("is-picked");
        btn.addEventListener("click", () => {
          const listed = m.options.filter((x) => x.id !== "field").map((x) => x.id);
          futSlip = { market: m.id, marketTitle: m.title, option: o.id, label: o.label, odds: o.odds, side: o.id === "field" ? `field:${listed.join("|")}` : o.id };
          renderFutures();
          document.querySelector("#fut-stake")?.focus();
        });
        li.append(who, btn);
        list.append(li);
      }
      card.append(list);
      if (m.settleText) card.append(betEl("p", "fut-settle", m.settleText));
      grid.append(card);
    }
    sec.append(grid);
    return sec;
  }).filter(Boolean);
  box.replaceChildren(head, ...sections);
  renderFutSlip();
}
function renderFutSlip() {
  const body = document.querySelector("#fut-slip-body");
  const fm = futMarkets();
  const me = betNbyApi ? betNby?.name : betMe();
  if (!me) body.replaceChildren(betEl("p", "empty-state", betNbyApi ? "Sign in on nbn.today to bet NB¥." : "Choose who you are at the top to bet."));
  else if (!futSlip) body.replaceChildren(betEl("p", "empty-state", `Pick a price to add it here. Up to ${betMoney(futuresMaxStake)} a market.`));
  else {
    const left = Math.max(0, futuresMaxStake - futStakedOn(futSlip.market));
    const wrap = betEl("div", "bet-slip-pick");
    wrap.append(betEl("strong", "", futSlip.label), betEl("span", "", `${futSlip.marketTitle} · ${betPrice(futSlip.odds)}`),
      betEl("small", "bet-cap-left", left ? `${betMoney(left)} left on this market (${betMoney(futuresMaxStake)} a market)` : `You've bet the ${betMoney(futuresMaxStake)} limit on this market.`));
    const form = betEl("form", "bet-slip-form");
    const input = betEl("input");
    input.id = "fut-stake";
    input.inputMode = "numeric";
    input.placeholder = betNbyApi ? "NB¥" : "Stake";
    input.setAttribute("aria-label", "Stake");
    const towin = betEl("span", "bet-towin", "To win —");
    const parse = () => Math.floor(Number(input.value.replace(/[$¥,\s]/g, "").replace(/^NB/i, "")));
    input.addEventListener("input", () => { const v = parse(); towin.textContent = v > 0 ? `To win ${betMoney(bettingProfit(v, futSlip.odds))}` : "To win —"; });
    const place = betEl("button", "button button-lime", "Place bet");
    place.type = "submit";
    const clear = betEl("button", "workspace-button", "Clear");
    clear.type = "button";
    clear.addEventListener("click", () => { futSlip = null; renderFutures(); });
    form.append(input, towin, place, clear);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const stake = parse();
      if (!(stake > 0)) { betStatus.textContent = "Enter how much to bet."; return; }
      if (stake > Math.max(0, futuresMaxStake - futStakedOn(futSlip.market))) { betStatus.textContent = `That's over the ${betMoney(futuresMaxStake)} limit for this market.`; return; }
      // Re-price right before placing: the price must still be on offer.
      const m = futMarkets().markets.find((x) => x.id === futSlip.market);
      const o = m?.options.find((x) => x.id === futSlip.option);
      if (!futMarkets().open || !m || m.suspended || !o) { betStatus.textContent = "That market isn't open any more."; futSlip = null; renderFutures(); return; }
      const blockedWhy = betBlocked({ type: "future", market: m.id });
      if (blockedWhy) { betStatus.textContent = blockedWhy; futSlip = null; renderFutures(); return; }
      if (o.odds !== futSlip.odds) { betStatus.textContent = `The price moved to ${betPrice(o.odds)}. Check it and place again.`; futSlip.odds = o.odds; renderFutures(); return; }
      if (betNbyApi) {
        if (stake > (betNby?.balance || 0)) { betStatus.textContent = `You only have ${betMoney(betNby.balance)}.`; return; }
        place.disabled = true;
        betNbyApi.place({ type: "future", season: betSeason(), market: futSlip.market, side: futSlip.side, stake }).then((bet) => {
          betStatus.textContent = `Bet placed: ${futSlip.label} (${futSlip.marketTitle}) for ${betMoney(bet.stake ?? stake)}.`;
          futSlip = null;
          return betNbyLoad();
        }, (error) => { betStatus.textContent = `Not placed: ${error.message}.`; place.disabled = false; });
        return;
      }
      const bal = bettingBalance(officeData, betMe(), betSeason());
      if (stake > bal.balance) { betStatus.textContent = `You only have ${betMoney(bal.balance)} available.`; return; }
      officeData.futureBets = [...(officeData.futureBets || []), { id: newRecordId("future"), season: betSeason(), member: betMe(), market: futSlip.market,
        side: futSlip.side, odds: futSlip.odds, stake, placedAt: new Date().toISOString() }];
      const label = `${futSlip.label} (${futSlip.marketTitle})`;
      if (betSave(`Futures bet placed: ${label} for ${betMoney(stake)} at ${betPrice(futSlip.odds)} (to win ${betMoney(bettingProfit(stake, futSlip.odds))}).`)) { futSlip = null; renderAll(); }
    });
    body.replaceChildren(wrap, form);
  }
  const mine = futMyBets();
  document.querySelector("#fut-mine").replaceChildren(...(mine.length ? mine.map((b) => {
    const s = b.settle;
    const li = betEl("li", `is-${s.status}`);
    li.append(betEl("span", "", `${futSideLabel(b)} · ${futMarketTitle(b.market)}`), betEl("small", "", `${betMoney(b.stake)} · ${betPrice(b.odds)}`),
      betEl("b", "", s.status === "open" ? "OPEN" : s.status === "push" ? (s.refunded ? "REFUNDED" : "PUSH") : `${s.status === "won" ? "WON" : "LOST"} ${betMoney(s.profit)}`));
    return li;
  }) : [betEl("li", "empty-state", "No futures bets yet.")]));
}

// ---------- Commissioner: block kinds of bets, games and markets; refund bets ----------
function betBlocks() { return officeData.bettingSettings?.blocks || {}; }
function betSetBlocks(blocks) {
  const clean = Object.fromEntries(Object.entries(blocks).filter(([, v]) => Array.isArray(v) && v.length));
  const settings = { ...(officeData.bettingSettings || {}) };
  if (Object.keys(clean).length) settings.blocks = clean; else delete settings.blocks;
  officeData.bettingSettings = settings;
}
function betToggleBlock(kind, id, label) {
  if (!betIsCommish()) return;
  const blocks = { ...betBlocks() };
  const list = new Set(blocks[kind] || []);
  const on = !list.has(id);
  if (on) list.add(id); else list.delete(id);
  blocks[kind] = [...list];
  betSetBlocks(blocks);
  if (betSave(on ? `Blocked new bets on ${label}. Bets already placed stand.` : `${label} is open for betting again.`)) renderAll();
}
const betMemberName = (id) => (officeData.members || []).find((m) => m.id === id)?.name || id;
// Every bet this season, play money or NB¥, as rows the commissioner can refund.
function betAllRows() {
  const season = betSeason();
  if (betNbyApi) {
    return (betNby?.bets || []).filter((b) => b.season === season).map((b) => {
      const s = betNbyResult(b);
      const what = b.type === "future" ? `Future: ${futSideLabel(b)} · ${futMarketTitle(b.market)}` : b.type === "parlay" ? `Parlay: ${b.label || `${(b.legs || []).length} legs`}` : (b.label || betDescribe(b));
      return { key: `nby:${b.id}`, nby: b, member: b.member, week: b.week, what, stake: b.stake, odds: b.odds, s, canRefund: b.status === "open" };
    });
  }
  const rows = [];
  for (const b of (officeData.bets || []).filter((x) => x.season === season)) rows.push({ key: `bets:${b.id}`, list: "bets", rec: b, week: b.week, what: betDescribe(b), s: bettingSettle(officeData, b) });
  for (const p of (officeData.parlays || []).filter((x) => x.season === season)) rows.push({ key: `parlays:${p.id}`, list: "parlays", rec: p, week: p.week, what: `Parlay: ${p.legs.map((l) => betDescribe(l)).join(" + ")}`, s: parlaySettle(officeData, p) });
  for (const f of (officeData.futureBets || []).filter((x) => x.season === season)) rows.push({ key: `futureBets:${f.id}`, list: "futureBets", rec: f, week: null, what: `Future: ${futSideLabel(f)} · ${futMarketTitle(f.market)}`, s: futuresSettle(officeData, f) });
  return rows.map((r) => ({ ...r, member: betMemberName(r.rec.member), stake: r.rec.stake, odds: r.rec.odds, canRefund: !r.rec.refunded }));
}
async function betRefund(row) {
  const ok = await confirmAction(`Refund ${row.member}'s bet: ${row.what} (${betMoney(row.stake)})? ${row.s.status === "open" ? "The stake goes back to them." : `It was already ${row.s.status.toUpperCase()}: that result is undone and the stake goes back.`}`, { confirmLabel: "Refund" });
  if (!ok) return;
  if (row.nby) {
    try { await betNbyApi.cancel(row.nby.id); } catch (error) { betStatus.textContent = `Not refunded: ${error.message}. (The nbn.today server decides whether a commissioner may cancel someone else's NB¥ bet.)`; return; }
    betStatus.textContent = `Refunded ${row.member}'s bet: ${row.what}.`;
    await betNbyLoad();
    return;
  }
  officeData[row.list] = (officeData[row.list] || []).map((x) => (x.id === row.rec.id ? { ...x, refunded: new Date().toISOString(), refundedBy: siteMe().name || "Commissioner" } : x));
  if (betSave(`Refunded ${row.member}'s bet: ${row.what} (${betMoney(row.stake)}).`)) renderAll();
}
function renderManage() {
  const panel = document.querySelector("#bet-manage");
  if (!panel) return;
  panel.hidden = !betIsCommish();
  if (panel.hidden) return;
  const blocks = betBlocks();
  const types = new Set(blocks.types || []);
  const typeBox = document.querySelector("#bet-block-types");
  typeBox.replaceChildren(...bettingBlockTypes.map(([id, label, group]) => {
    const l = betEl("label", `bet-block-type${id === "all" ? " is-all" : ""}`);
    const c = betEl("input");
    c.type = "checkbox";
    c.checked = types.has(id);
    c.addEventListener("change", () => {
      const next = new Set(betBlocks().types || []);
      if (c.checked) next.add(id); else next.delete(id);
      betSetBlocks({ ...betBlocks(), types: [...next] });
      if (betSave(c.checked ? `Blocked new ${id === "all" ? "bets of every kind" : label.toLowerCase()}. Bets already placed stand.` : `${label} open again.`)) renderAll();
    });
    l.append(c, betEl("span", "", label), betEl("small", "", group));
    return l;
  }));
  const listed = [...(blocks.games || []).map((g) => ["games", g, (() => { const [season, week, game] = g.split(":"); return `${game.replace("@", " @ ")} · Week ${week}${Number(season) !== betSeason() ? ` (${season})` : ""}`; })()]),
    ...(blocks.markets || []).map((m) => ["markets", m, `Futures: ${futMarketTitle(m)}`])];
  document.querySelector("#bet-block-list").replaceChildren(...(listed.length ? listed.map(([kind, id, label]) => {
    const li = betEl("li");
    const b = betEl("button", "bet-block-toggle", "Unblock");
    b.type = "button";
    b.addEventListener("click", () => betToggleBlock(kind, id, label));
    li.append(betEl("span", "", label), b);
    return li;
  }) : [betEl("li", "empty-state", "No single games or futures markets blocked. Use \u201cBlock game\u201d on a game or \u201cBlock\u201d on a futures market.")]));
  // Refunds
  const openOnly = document.querySelector("#bet-refund-open").checked;
  const who = document.querySelector("#bet-refund-member");
  const rows = betAllRows();
  const names = [...new Set(rows.map((r) => r.member))].sort((a, b) => a.localeCompare(b));
  const keep = who.value;
  who.replaceChildren(new Option("Everyone", ""), ...names.map((n) => new Option(n, n)));
  who.value = names.includes(keep) ? keep : "";
  const shown = rows.filter((r) => (!openOnly || r.s.status === "open") && (!who.value || r.member === who.value))
    .sort((a, b) => (b.week ?? 99) - (a.week ?? 99) || a.member.localeCompare(b.member));
  document.querySelector("#bet-refund-rows").replaceChildren(...(shown.length ? shown.map((r) => {
    const tr = document.createElement("tr");
    const st = r.s.status === "open" ? "OPEN" : r.s.refunded ? "REFUNDED" : r.s.status.toUpperCase();
    for (const t of [r.member, r.week ? `Wk ${r.week}` : "Season", r.what, `${betMoney(r.stake)} · ${betPrice(r.odds)}`, st]) tr.insertCell().textContent = t;
    const cell = tr.insertCell();
    if (r.canRefund) {
      const b = betEl("button", "workspace-button bet-refund-btn", "Refund");
      b.type = "button";
      b.addEventListener("click", () => betRefund(r));
      cell.append(b);
    }
    return tr;
  }) : [(() => { const tr = document.createElement("tr"); const td = tr.insertCell(); td.colSpan = 6; td.className = "empty-state"; td.textContent = betNbyApi && !betNby ? "Loading NB¥ bets…" : "No bets to show."; return tr; })()]));
}
document.querySelector("#bet-refund-open")?.addEventListener("change", renderManage);
document.querySelector("#bet-refund-member")?.addEventListener("change", renderManage);

// ---------- Page ----------
function renderAll() {
  const members = betMembers();
  const sel = document.querySelector("#bet-member");
  const me = betMe();
  sel.replaceChildren(new Option(members.length ? "Choose your name" : "No members yet", ""), ...members.map((m) => new Option(`${m.name}${m.teamId ? ` (${m.teamId})` : ""}`, m.id)));
  sel.value = me;
  sel.disabled = Boolean(betNbyApi); // nfl.nbn.today: you are who you're signed in as
  const balance = document.querySelector("#bet-balance");
  if (betNbyApi) {
    const riding = betNbyMine().filter((b) => b.status === "open").reduce((t, b) => t + b.stake, 0);
    balance.replaceChildren(...(betNby?.name ? [betEl("strong", "", betMoney(betNby.balance)),
      betEl("small", "", `${betNby.name}'s NB¥${riding ? ` · ${betMoney(riding)} riding` : ""}`), ...betWeekCards(betNby.name)] : []));
  } else if (me) {
    const b = bettingBalance(officeData, me, betSeason());
    balance.replaceChildren(betEl("strong", "", betMoney(b.balance)), betEl("small", "", `available${b.open ? ` · ${betMoney(b.open)} riding` : ""}`), ...betWeekCards(me));
  } else balance.replaceChildren();
  const weeks = betWeeks();
  const current = leagueCurrentWeek(officeData).week;
  if (betWeek === null) betWeek = weeks.includes(current) ? current : weeks.find((w) => w >= current) ?? weeks[weeks.length - 1] ?? current;
  const wk = document.querySelector("#bet-week");
  const list = weeks.length ? weeks : [betWeek];
  wk.replaceChildren(...list.map((w) => new Option(`${w > 18 ? "Playoffs " : "Week "}${w}${w === current ? " (this week)" : ""}`, String(w))));
  wk.value = String(betWeek);
  document.querySelector("#bet-start").value = (officeData.bettingSettings?.startingBalance ?? bettingDefaultBalance).toLocaleString("en-US");
  if (betView === "board") renderBoard();
  if (betView === "pickem") renderPickem();
  if (betView === "leaders") renderLeaders();
  if (betView === "futures") renderFutures();
  renderManage();
}
document.querySelector("#bet-member").addEventListener("change", (event) => {
  try { if (event.target.value) localStorage.setItem(betMemberKey, event.target.value); else localStorage.removeItem(betMemberKey); } catch { /* fine */ }
  betSlip = null;
  renderAll();
});
document.querySelector("#bet-week").addEventListener("change", (event) => { betWeek = Number(event.target.value); betSlip = null; betLegs = []; renderAll(); });
document.querySelector(".bet-tabs").addEventListener("click", (event) => {
  const tab = event.target.closest("[data-view]");
  if (!tab) return;
  betView = tab.dataset.view;
  document.querySelectorAll(".bet-tabs [data-view]").forEach((t) => { t.classList.toggle("is-active", t === tab); t.setAttribute("aria-selected", String(t === tab)); });
  for (const v of ["board", "futures", "pickem", "leaders"]) document.querySelector(`#bet-view-${v}`).hidden = v !== betView;
  renderAll();
});
document.querySelector("#bet-start-save").addEventListener("click", () => {
  const v = Math.floor(Number(document.querySelector("#bet-start").value.replace(/[$,\s]/g, "")));
  if (!Number.isFinite(v) || v < 0) { betStatus.textContent = "Enter a whole dollar amount, like 1,000."; return; }
  officeData.bettingSettings = { ...(officeData.bettingSettings || {}), startingBalance: v };
  if (betSave(`Starting balance set to ${betMoney(v)}.`)) renderAll();
});
window.addEventListener("storage", (event) => {
  if (event.key !== officeStorageKey) return;
  try { officeData = readStoredOffice() || emptyOfficeData(); renderAll(); } catch { /* keep the last view */ }
  if (betNbyApi) betNbyLoad(); // a new box score may have settled bets
});
if (betNbyApi) {
  document.querySelector(".bet-setup").hidden = true; // no starting balance: it's everyone's own NB¥
  document.querySelector("#bet-lb-money").closest(".management-panel").querySelector(".panel-index").textContent = "NB¥";
  document.querySelector("#bet-lb-money").closest("table").querySelector("th:nth-child(3)").textContent = "WON/LOST";
  document.querySelector(".section-subtitle").textContent = "Lines for every game this week, worked out from this season's box scores (points scored and allowed per game, plus 1.5 points for home field). Bets are real NB¥ from your nbn.today balance, up to NB¥200 a game, and settle by themselves once the game's box score is entered. Each game's betting closes once its box score is in; the rest of the week stays open until every game of the week is logged. Pick'em is separate: set a weekly lineup of 1 QB, 1 RB, 1 WR, 1 TE, 1 FLEX and 1 D/ST, scored from the box scores, for a season leaderboard.";
  betNbyLoad();
}
renderAll();
// Close games whose stream has started: check now and every 2 minutes.
// Only redraw when a game's state changed, so a bet being typed isn't wiped.
const betStreamStamp = () => { const s = betStreamedNow(betWeek); return `${[...s.closed].sort()}|${[...s.live].sort()}`; };
const betCheckStreams = () => { const before = betStreamStamp(); return betLoadStreams().then(() => { if (betStreamStamp() !== before) renderAll(); }); };
betCheckStreams();
setInterval(betCheckStreams, 2 * 60e3);

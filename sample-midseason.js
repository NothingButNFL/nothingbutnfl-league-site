// Overview › Sample league: turns the full-season sample (sample-league.js) into a league 8 weeks into its season,
// and fills every other feature with made-up but consistent data: practice squads, draft picks, trade block, pending
// trades, waivers, practice-squad offers, admin queues (FA offers, extensions, restructures), members, media, Insider
// Wire posts, depth-chart stream updates, last season's awards and Super Bowl, minimum and practice-squad salaries.
// Uses league-core.js helpers (signToPracticeSquad, releaseToWaiversOrFreeAgency, makePsOffer, …).
const sampleWeeksPlayed = 8;
const sampleVersion = 2; // 1 = the full 18-week season (before this file existed)

function buildMidseasonSample(copy, data) {
  // Seeded random numbers, so the sample comes out the same every time.
  let seed = 20260908;
  const rand = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const pickOne = (list) => list[Math.floor(rand() * list.length)];
  const teamIds = nflTeams.map(({ id }) => id);
  const year = copy.season; // 2026
  const now = Date.now();
  const iso = (offsetHours) => new Date(now + offsetHours * 3600000).toISOString();
  const lastPlayed = copy.games.filter((g) => g.week === sampleWeeksPlayed).map((g) => g.date).sort().pop() || `${year}-11-01`;

  // ---------- Games, standings, schedule ----------
  data.games = copy.games.filter((g) => g.week <= sampleWeeksPlayed);
  sampleAddBlocking(data, copy.depthCharts, copy.teams);
  const records = Object.fromEntries(teamIds.map((id) => [id, { w: 0, l: 0, t: 0, pf: 0, pa: 0, results: [] }]));
  for (const g of [...data.games].sort((a, b) => a.week - b.week)) {
    const [a, b] = g.teams;
    for (const [me, them] of [[a, b], [b, a]]) {
      const r = records[me.team];
      r.pf += me.score; r.pa += them.score;
      const res = me.score > them.score ? "W" : me.score < them.score ? "L" : "T";
      r[res.toLowerCase()] += 1;
      r.results.push(res);
    }
  }
  const streak = (results) => {
    if (!results.length) return "";
    const last = results[results.length - 1];
    let n = 0;
    for (let i = results.length - 1; i >= 0 && results[i] === last; i -= 1) n += 1;
    return `${last}${n}`;
  };
  data.standings = { season: year, teams: Object.fromEntries(teamIds.map((id) => {
    const { results, ...r } = records[id];
    return [id, { ...r, streak: streak(results) }];
  })) };
  data.schedule = copy.schedule || [];
  data.currentWeek = sampleWeeksPlayed + 1;
  const ranked = [...teamIds].sort((x, y) => {
    const a = data.standings.teams[x], b = data.standings.teams[y];
    return winPct(b) - winPct(a) || (b.pf - b.pa) - (a.pf - a.pa);
  });
  const recordText = (id) => { const r = data.standings.teams[id]; return `${r.w}-${r.l}${r.t ? `-${r.t}` : ""}`; };

  // ---------- Rosters, caps, contracts, depth charts ----------
  for (const id of teamIds) data.teams[id] = copy.teams[id];
  data.leagueCaps = copy.leagueCaps;
  data.contractPlayers = copy.contractPlayers;
  data.depthCharts = copy.depthCharts || {};
  data.stats = { season: copy.season, tables: {} };
  data.minimumSalaries = Object.fromEntries([[year, 885000, 1020000, 1095000, 1170000, 1320000, 1395000], [year + 1, 930000, 1065000, 1140000, 1215000, 1365000, 1440000],
    [year + 2, 975000, 1110000, 1185000, 1260000, 1410000, 1485000]].map(([y, ...v]) => [y, Object.fromEntries(minimumTiers.map((t, i) => [t, v[i]]))]));
  data.psWeeklySalaries = { [year]: { "0-1": 14500, 2: 16100, "3+": 23200 } };

  // Practice squads: 8 made-up young players per team on the weekly practice-squad salary.
  const firsts = ["Jalen", "Marcus", "Tyler", "Devin", "Isaiah", "Caleb", "Jordan", "Malik", "Trey", "Darius", "Cole", "Bryce", "Quentin", "Xavier", "Elijah", "Nate", "Andre", "Zion", "Kobe", "Reggie", "Damon", "Grant", "Luke", "Omar", "Tavion", "Cam", "Jaylen", "Brock", "Keon", "Rashad"];
  const lasts = ["Holloway", "Pruitt", "Okafor", "Castellanos", "Whitfield", "Banks", "Delacroix", "Merriweather", "Stroud-Ellis", "Abernathy", "Kowalski", "Fontenot", "Greer", "Mabry", "Thibodeaux", "Ashby", "Vance", "Oyelaran", "Pettigrew", "Hargrove", "Lockett-Ruiz", "Sowell", "Bramlett", "Nwachukwu", "Toliver", "Kearse", "Dunlap", "Fairbanks", "Rhodes", "Calloway"];
  const psPositions = ["QB", "HB", "WR", "WR", "TE", "OT", "OG", "DT", "EDGE", "LB", "CB", "CB", "S"];
  const usedNames = new Set(teamIds.flatMap((id) => data.teams[id].roster.map((p) => p.name)));
  const psPlayers = {};
  for (const id of teamIds) {
    psPlayers[id] = [];
    for (let i = 0; i < 8; i += 1) {
      let name;
      do { name = `${pickOne(firsts)} ${pickOne(lasts)}`; } while (usedNames.has(name));
      usedNames.add(name);
      const experience = Math.floor(rand() * 4);
      const birthYear = year - 22 - experience - Math.floor(rand() * 2);
      const player = signToPracticeSquad(data, id, null, { playerName: name, position: pickOne(psPositions), experience,
        birthDate: `${birthYear}-${String(1 + Math.floor(rand() * 12)).padStart(2, "0")}-${String(1 + Math.floor(rand() * 28)).padStart(2, "0")}` }, year);
      player.id = `sample-ps-${id}-${i}`;
      psPlayers[id].push(player);
    }
  }

  // ---------- Transactions, injuries, key dates ----------
  // Moves after week 8 in the full-season sample are moved into the week after it, so rosters still match the log.
  const late = ["2026-11-05", "2026-11-06", "2026-11-09", "2026-11-10"];
  let lateIndex = 0;
  data.transactions = copy.transactions.map((t) => {
    if (t.date <= "2026-11-04") return t;
    const date = late[Math.min(lateIndex++, late.length - 1)];
    return { ...t, date, createdAt: `${date}T15:00:00.000Z` };
  });
  data.tradeNumberNext = copy.tradeNumberNext;
  data.injuries = copy.injuries.map((inj, i) => ({ ...inj, date: `2026-11-0${2 + (i % 4)}`, updatedAt: `2026-11-0${2 + (i % 4)}T20:00:00.000Z` }));
  sampleAddInjuryClocks(data);
  data.keyDates = [
    { id: "sample-date-deadline", date: "2026-11-17", label: "Trade deadline", note: "4:00 PM ET · trades must be approved by then" },
    { id: "sample-date-thanksgiving", date: "2026-11-26", label: "Thanksgiving games", note: "Week 12" },
    { id: "sample-date-season-end", date: "2027-01-10", label: "Regular season ends", note: "Week 18" },
    ...copy.keyDates
  ];

  // ---------- Last season: awards and the Super Bowl ----------
  // The full-season sample's award winners become last season's, without this season's stat notes.
  data.awards = (copy.awards || []).filter((a) => !/rookie/i.test(a.award)).map(({ notes, line, ...a }) => ({ ...a, id: `${a.id}-${year - 1}`, season: year - 1 }));
  data.championships = [{ id: `sample-sb-${year - 1}`, season: year - 1, champion: ranked[1], runnerUp: ranked[4], championScore: 27, runnerUpScore: 20 }];

  // ---------- Draft picks: 2027–2029, rounds 1–7, with traded and compensatory picks ----------
  const picks = [];
  const pickFor = (y, round, team) => picks.find((p) => p.year === y && p.round === round && p.originalTeam === team && !p.compensatory);
  for (const y of [year + 1, year + 2, year + 3]) {
    for (let round = 1; round <= 7; round += 1) {
      for (const id of teamIds) picks.push({ id: `sample-pick-${y}-${round}-${id}`, year: y, round, originalTeam: id, currentOwner: id });
    }
  }
  // Picks moved in the logged trades.
  const move = (y, round, from, to, note) => { const p = pickFor(y, round, from); if (p) { p.currentOwner = to; p.note = note; } };
  move(year + 1, 4, "PIT", "NYJ", "From PIT (Trade 1, WR Malik McClain)");
  move(year + 1, 3, "DAL", "HOU", "From DAL (Trade 2, LB Henry To'oTo'o)");
  move(year + 2, 6, "DAL", "HOU", "From DAL (Trade 2, LB Henry To'oTo'o)");
  // Earlier trades (before this season).
  for (let i = 0; i < 24; i += 1) {
    const y = pickOne([year + 1, year + 1, year + 2, year + 3]);
    const round = 1 + Math.floor(rand() * 7);
    const from = pickOne(teamIds);
    const p = pickFor(y, round, from);
    if (!p || p.currentOwner !== from) continue;
    const to = pickOne(teamIds.filter((id) => id !== from));
    p.currentOwner = to;
    p.note = `From ${from} (offseason trade)`;
  }
  // Compensatory picks for next year's draft.
  for (let i = 0; i < 10; i += 1) {
    const team = pickOne(teamIds);
    const round = 3 + Math.floor(rand() * 5);
    picks.push({ id: `sample-pick-comp-${i}`, year: year + 1, round, originalTeam: team, currentOwner: team, compensatory: true, note: "Compensatory pick" });
  }
  data.picks = picks;

  // ---------- Trade block ----------
  const rosterOf = (id) => data.teams[id].roster.filter((p) => isPlayerOnSeason(p, year) && !isPracticeSquad(seasonEntry(p, year)));
  const capHit = (p) => capHitFor(seasonEntry(p, year));
  const asks = ["A 3rd-round pick", "Day 2 pick", "A starting-caliber CB", "Late-round pick swap", "Open to offers", "2027 2nd or better", "Cap relief + a 5th", "Young OL with upside"];
  const blockNotes = ["Rebuilding; willing to eat some salary.", "Wants a contender. Healthy and playing well.", "Surplus at the position after the draft.", "Will listen on anything before the deadline.", "Contract runs through 2028; team wants younger.", ""];
  data.tradeBlock = [];
  for (const id of ranked.slice(-10)) {
    const players = rosterOf(id).sort((a, b) => capHit(b) - capHit(a)).slice(3, 15);
    for (const p of [pickOne(players), pickOne(players)]) {
      if (!p || data.tradeBlock.some((e) => e.playerId === p.id)) continue;
      const entry = { id: `sample-block-${p.id}`, player: p.name, playerId: p.id, teamId: id, date: `2026-11-0${3 + Math.floor(rand() * 7)}`,
        position: (seasonEntry(p, year).position || "").slice(0, tradeBlockLimits.position), asking: pickOne(asks) };
      const note = pickOne(blockNotes);
      if (note) entry.notes = note;
      data.tradeBlock.push(entry);
    }
  }

  // ---------- Pending trades: one waiting on a team, one waiting on the commissioner ----------
  const midPlayer = (id) => rosterOf(id).sort((a, b) => capHit(b) - capHit(a))[8];
  const ownPick = (team, y, round) => picks.find((p) => p.currentOwner === team && p.year === y && p.round === round);
  data.pendingTrades = [];
  const tradeUp = (from, to, pickYear, pickRound, status, hoursAgo) => {
    const player = midPlayer(from);
    const pick = ownPick(to, pickYear, pickRound);
    if (!player || !pick) return;
    data.pendingTrades.push({ id: `sample-trade-${from}-${to}`, status, proposedBy: to, participants: [to, from],
      acceptedBy: status === "awaiting-admin" ? [to, from] : [to],
      lines: [{ fromTeamId: from, destinationId: to, assetKey: `player:${player.id}` }, { fromTeamId: to, destinationId: from, assetKey: `pick:${pick.id}` }],
      createdAt: iso(-hoursAgo) });
  };
  tradeUp(ranked[30], ranked[0], year + 1, 3, "awaiting-teams", 5);
  tradeUp(ranked[28], ranked[2], year + 1, 4, "awaiting-admin", 20);

  // ---------- Waivers: a player waived this week with a claim in ----------
  data.waivers = [];
  const waiveTeam = ranked[26];
  const waived = rosterOf(waiveTeam).filter((p) => (p.experience ?? 9) < 4 && p.activeSeasons.length <= 2).sort((a, b) => capHit(a) - capHit(b))[0];
  if (waived) {
    const result = releaseToWaiversOrFreeAgency(data, waived, waiveTeam, year);
    data.teams[waiveTeam].roster = data.teams[waiveTeam].roster.filter((p) => p !== waived);
    if (result.waived) {
      result.entry.id = "sample-waiver-1";
      result.entry.releasedAt = iso(-6);
      result.entry.clearsAt = iso(18);
      result.entry.claims = [{ teamId: ranked[20], at: iso(-2) }];
    }
    data.transactions.push({ id: "sample-txn-waive", date: localDateString(), createdAt: iso(-6), type: "release", teams: [waiveTeam],
      details: `Waived. On waivers until ${new Date(now + 18 * 3600000).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" })}.`, auto: false, player: waived.name });
  }

  // ---------- Practice squad: another team trying to sign one ----------
  data.psOffers = [];
  const offer = makePsOffer(data, ranked[12], psPlayers[ranked[12]][2].id, ranked[5]);
  if (!offer.error) { offer.id = "sample-psoffer-1"; offer.createdAt = iso(-4); offer.expiresAt = iso(20); }

  // ---------- Admin queues: a free-agent offer, an extension and a restructure ----------
  const fa = copy.contractPlayers.find((p) => p.team === freeAgentTeamId);
  data.faOffers = fa ? [{ id: "sample-faoffer-1", playerId: fa.id, playerName: fa.name, teamId: ranked[7], years: 2, totalValue: 6400000,
    signingBonus: 1000000, guaranteed: 2500000, status: "pending", createdAt: iso(-3), startYear: year, notes: "Depth for the stretch run." }] : [];
  const expiring = rosterOf(ranked[3]).filter((p) => !p.activeSeasons.some((y) => y > year)).sort((a, b) => capHit(b) - capHit(a))[0];
  data.extensionOffers = expiring ? [{ id: "sample-ext-1", teamId: ranked[3], playerId: expiring.id, playerName: expiring.name,
    position: seasonEntry(expiring, year).position || undefined, years: 3, voidYears: 0, signingBonus: 9000000, totalValue: 36000000, guaranteed: 18000000,
    yearsDetail: [{ baseSalary: 7000000, rosterBonus: 0, guaranteedSalary: 7000000 }, { baseSalary: 9000000, rosterBonus: 0, guaranteedSalary: 2000000 }, { baseSalary: 11000000, rosterBonus: 0, guaranteedSalary: 0 }],
    startYear: year + 1, status: "pending", createdAt: iso(-8), notes: "Locking him up before free agency." }] : [];
  const big = rosterOf(ranked[9]).filter((p) => p.activeSeasons.filter((y) => y >= year).length >= 3).sort((a, b) => (seasonEntry(b, year).baseSalary || 0) - (seasonEntry(a, year).baseSalary || 0))[0];
  data.restructureRequests = [];
  if (big) {
    const e = seasonEntry(big, year);
    const amount = Math.round(((e.baseSalary || 0) - 1395000) * 0.5 / 1000) * 1000;
    const spread = Math.min(5, big.activeSeasons.filter((y) => y >= year).length);
    if (amount > 0) data.restructureRequests.push({ id: "sample-restructure-1", teamId: ranked[9], playerId: big.id, playerName: big.name,
      position: (e.position || "").slice(0, 8), year, newBase: e.baseSalary - amount, newRoster: e.rosterBonus || 0, addVoid: 0, amount,
      capSavings: amount - Math.round(amount / spread), spread, status: "pending", createdAt: iso(-12), notes: "Need room for a waiver claim." });
  }
  for (const o of data.extensionOffers) if (o.position === undefined) delete o.position;

  // ---------- League members ----------
  const handles = ["Gridiron", "BlitzKing", "RedZone", "Audible", "TwoMinute", "Hashmark", "Playaction", "Pylon", "Shotgun", "Nickel", "Dime", "Spy", "Cover2", "Tampa2", "Wildcat", "Pistol"];
  data.members = teamIds.map((id, i) => ({ id: `sample-member-${id}`, name: `${handles[i % handles.length]}${id}${i % 3 ? "" : "_GM"}`, teamId: id,
    role: i === 0 ? "Commissioner" : i === 1 ? "Co-Commissioner" : "General Manager", joined: `${year - 1 - (i % 3)}-0${1 + (i % 8)}-1${i % 10}` }));

  // ---------- Media: power rankings, a mock draft, independent media, an article ----------
  const nick = (id) => teamName(id).split(" ").pop();
  const blurbs = ["Rolling on both sides of the ball.", "Finding ways to win close ones.", "The defense is carrying them.", "The offense hasn't slowed down.", "Tough schedule ahead, but the talent is there.", "Banged up, still dangerous.", "Can't string wins together.", "Turnovers keep killing drives.", "Searching for answers at quarterback.", "Already thinking about the draft."];
  const needs = ["QB", "EDGE", "OT", "CB", "WR", "DT", "S", "LB", "OG", "TE", "HB", "C"];
  const at = (h) => iso(-h);
  // Panel ballots: the writer's order is the standings; the other voters shuffle a few neighbours.
  const shuffle = (seed) => { const o = [...ranked]; for (let i = seed % 3; i < o.length - 1; i += 3 + (seed % 2)) [o[i], o[i + 1]] = [o[i + 1], o[i]]; return o; };
  const voters = [data.members[1].name, data.members[4].name, data.members[7].name, data.members[12].name];
  const rankBlurbs = Object.fromEntries(ranked.map((id, i) => [id, `${teamName(id)} (${recordText(id)}). ${blurbs[Math.min(blurbs.length - 1, Math.floor(i / 3.3))]}${i < 3 ? " Nobody wants to see them in January, and the schedule sets up well the rest of the way." : ""}`]));
  const prevOrder = [...ranked].reverse().map((id, i) => [id, i]).sort((a, b) => ((a[1] * 7) % 11) - ((b[1] * 7) % 11) || a[1] - b[1]).map(([id]) => id);
  const prevBallots = [{ voter: voters[0], order: [...ranked.slice(0, 4).reverse(), ...ranked.slice(4, 20), ...prevOrder.filter((id) => !ranked.slice(0, 20).includes(id))] }];
  const draftYear = (data.draftOrder || []).length ? Math.min(...data.draftOrder.map((d) => d.year)) : year + 1;
  const orderTeams = draftOrderFor(data, draftYear).filter((d) => d.round === 1).map((d) => d.teamId);
  const pool = (data.draftPool || []).filter((p) => p.year === draftYear).sort((a, b) => (a.rank || 999) - (b.rank || 999));
  const mockPicks = (orderTeams.length ? orderTeams : [...ranked].reverse()).map((team, i) => {
    const p = pool[i];
    return p ? { team, player: p.name, ...(p.position ? { pos: p.position.slice(0, 10) } : {}), ...(p.college ? { school: p.college.slice(0, 80) } : {}), ...(i < 5 ? { note: `Fills the ${team}'s biggest need and is the best player left on most boards.` } : {}) }
      : { team, pos: needs[(i * 5 + team.length) % needs.length] };
  });
  data.media = [
    { id: "sample-media-rankings-prev", title: `Week ${sampleWeeksPlayed - 1} Power Rankings`, type: "rankings", date: "2026-10-27", author: voters[0],
      teams: [...teamIds], ballots: prevBallots, createdAt: at(330) },
    { id: "sample-media-rankings", title: `Week ${sampleWeeksPlayed} Power Rankings: ${nick(ranked[0])} on top`, type: "rankings", date: "2026-11-03", author: data.members[1].name,
      teams: [...teamIds], body: `Four voters this week. ${teamName(ranked[0])} stay on top; the middle of the pack keeps shuffling.`,
      ballots: voters.map((voter, i) => ({ voter, order: i ? shuffle(i) : [...ranked] })), blurbs: rankBlurbs, createdAt: at(170) },
    { id: "sample-media-mock", title: "Midseason Mock Draft 1.0: needs for all 32 picks", type: "mock", date: "2026-11-05", author: data.members[5].name,
      teams: [...teamIds], body: `Round one, using the ${draftYear} draft order${pool.length ? " and the Draft Pool" : ""}.`, picks: mockPicks, createdAt: at(120) },
    { id: "sample-media-indie", title: "The Cap Space Podcast, Ep. 8: Deadline buyers and sellers", type: "independent", date: "2026-11-07", author: data.members[9].name,
      teams: [ranked[0], ranked[2], ranked[30], ranked[28]], body: `Who should buy before the deadline (${teamName(ranked[0])}, ${teamName(ranked[2])}) and who should sell (${teamName(ranked[30])}, ${teamName(ranked[28])}). Plus the waiver claims worth making this week.`, createdAt: at(80) },
    { id: "sample-media-article", title: `Halfway there: ${nick(ranked[0])} and ${nick(ranked[1])} set the pace`, type: "article", date: "2026-11-02", author: data.members[0].name,
      teams: [ranked[0], ranked[1]], body: `Eight weeks in, the ${teamName(ranked[0])} (${recordText(ranked[0])}) and ${teamName(ranked[1])} (${recordText(ranked[1])}) lead the league.\n\nAt the other end, the ${teamName(ranked[31])} (${recordText(ranked[31])}) are on the clock for the first pick.`, createdAt: at(190) },
    { id: "sample-media-announce", title: "Trade deadline is November 17 at 4:00 PM ET", type: "announcement", date: "2026-11-04", author: data.members[0].name, teams: [],
      body: "All trades must be accepted by every team and approved by the commissioner before the deadline. Waiver claims continue through the end of the season.", createdAt: at(150) }
  ];

  // ---------- Insider Wire: a league reporter and two posts ----------
  data.insiderReporters = [{ id: "sample-reporter-1", name: "Gridiron Gossip", handle: "@GridironGossip", color: "#c0392b" }];
  data.insiderPosts = [
    { id: "sample-insider-1", reporterId: "sample-reporter-1", text: `Hearing the #${nick(ranked[30])} are open for business ahead of the deadline. Several veterans available for the right price.`, teams: [ranked[30]], createdAt: at(30), date: localDateString(new Date(now - 30 * 3600000)) },
    { id: "sample-insider-2", reporterId: "insider", text: `The #${nick(ranked[0])} have checked in on pass rushers, per sources. They'd like to add before November 17.`, teams: [ranked[0]], createdAt: at(10), date: localDateString(new Date(now - 10 * 3600000)) }
  ];

  // ---------- Stream updates: depth-chart changes waiting to be made in the game ----------
  data.streamUpdates = [];
  for (const id of [ranked[4], ranked[15]]) {
    const slots = data.depthCharts[id]?.slots;
    const nameOf = (pid) => data.teams[id].roster.find((p) => p.id === pid)?.name || "";
    if (!slots?.WR?.[1] || !slots?.WR?.[2]) continue;
    data.streamUpdates.push({ id: `sample-stream-${id}`, teamId: id, createdAt: at(26), updatedAt: at(26), done: false,
      changes: [{ slot: "WR", index: 1, from: nameOf(slots.WR[1]), to: nameOf(slots.WR[2]) }, { slot: "WR", index: 2, from: nameOf(slots.WR[2]), to: nameOf(slots.WR[1]) }] });
    [slots.WR[1], slots.WR[2]] = [slots.WR[2], slots.WR[1]];
  }
  // ---------- Last season's remaining awards (the full sample only had MVP, OPOY and DPOY) ----------
  const offense = ["QB", "HB", "RB", "WR", "TE"], defense = ["DE", "DT", "EDGE", "OLB", "ILB", "MLB", "LB", "CB", "S", "FS", "SS"];
  const everyone = teamIds.flatMap((id) => rosterOf(id).map((p) => ({ p, id, pos: seasonEntry(p, year).position || "" })));
  const taken = new Set(data.awards.map((a) => a.winner));
  const choose = (test) => {
    const pool = everyone.filter((x) => !taken.has(x.p.name) && test(x)).sort((a, b) => capHit(b.p) - capHit(a.p)).slice(0, 6);
    const pick = pool.length ? pickOne(pool) : null;
    if (pick) taken.add(pick.p.name);
    return pick;
  };
  const playerAward = (award, test) => {
    if (data.awards.some((a) => a.award === award)) return;
    const x = choose(test);
    if (x) data.awards.push({ id: `sample-award-${award.replace(/\W/g, "")}-${year - 1}`, season: year - 1, award, winner: x.p.name, teamId: x.id, position: x.pos.slice(0, 10) });
  };
  playerAward("Offensive Rookie Of The Year", (x) => x.p.experience === 1 && offense.includes(x.pos));
  playerAward("Defensive Rookie Of The Year", (x) => x.p.experience === 1 && defense.includes(x.pos));
  playerAward("Comeback Player Of The Year", (x) => (x.p.experience ?? 0) >= 6);
  playerAward("Kurt Warner Award", (x) => (x.p.experience ?? 0) >= 3 && capHit(x.p) < 3000000 && offense.includes(x.pos));
  playerAward("Shaq Barrett Award", (x) => (x.p.experience ?? 0) >= 4 && capHit(x.p) < 5000000 && defense.includes(x.pos));
  const memberAward = (award, teamId) => {
    if (data.awards.some((a) => a.award === award)) return;
    const member = data.members.find((m) => m.teamId === teamId);
    data.awards.push({ id: `sample-award-${award.replace(/\W/g, "")}-${year - 1}`, season: year - 1, award, winner: member.name, teamId });
  };
  memberAward("Coach Of The Year", ranked[3]);
  memberAward("General Manager Of The Year", ranked[1]);
  memberAward("Hershel Walker Award", ranked[6]);
  data.awards.sort((a, b) => awardPresets.indexOf(a.award) - awardPresets.indexOf(b.award));
  sampleAddRatings(data);

  return { games: data.games.length, lastPlayed };
}

// Blocking lines (pancakes, sacks allowed) for every sample box score: each team's starting LT, LG, C, RG and RT.
// Sacks allowed add up to the sacks the other team's defense recorded in that game. Has its own seeded random
// numbers so the rest of the sample comes out the same as before. Returns how many games got blocking lines.
function sampleAddBlocking(data, depthCharts = data.depthCharts, teams = data.teams) {
  let seed = 4242;
  const rand = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const nameOf = new Map(Object.values(teams || {}).flatMap((t) => t.roster || []).map((p) => [p.id, p.name]));
  const linemen = (team) => {
    const slots = depthCharts?.[team]?.slots || {};
    const names = [];
    for (const slot of ["LT", "LG", "C", "RG", "RT"]) {
      const name = (slots[slot] || []).map((id) => nameOf.get(id)).find((n) => n && !names.includes(n));
      if (name) names.push(name);
    }
    return names;
  };
  let added = 0;
  for (const game of data.games || []) {
    if (!game.players || game.players.blocking?.length) continue;
    const lines = [];
    for (const side of game.teams) {
      const ol = linemen(side.team);
      if (!ol.length) continue;
      const other = game.teams.find((t) => t !== side)?.team;
      const sacked = (game.players.defense || []).filter((l) => l.team === other).reduce((t, l) => t + (Number(l.sacks) || 0), 0);
      const rushYds = Number(game.teamStats?.[side.team]?.rushYds) || 90;
      const rows = ol.map((player) => ({ player, team: side.team, pancakes: Math.floor(rand() * (rushYds >= 120 ? 5 : 4)), sacks: 0 }));
      for (let half = 0; half < Math.round(sacked * 2); half += 1) rows[Math.floor(rand() * rows.length)].sacks += 0.5;
      lines.push(...rows);
    }
    if (lines.length) { game.players.blocking = lines; added += 1; }
  }
  return added;
}

// Madden overalls for every player on a sample team: a starting overall, a weekly change for each week played (mostly 0,
// sometimes ±1/±2, now and then ±3 or more), and each team using some of its 3 updates a week on players with an
// upgrade waiting. Own seeded random numbers, so the rest of the sample is unchanged. Returns true if ratings were added.
// Injury clocks and an injury log for the sample: a few players' clocks have run out (Injury Reviews), the rest
// count down, and the log has when each got hurt plus some players who are already back.
function sampleAddInjuryClocks(data) {
  const now = sampleWeeksPlayed + 1;
  const year = currentLeagueYear();
  data.injuryLog = [];
  const stamp = (week, hour) => new Date(Date.UTC(2026, 8, 10 + (week - 1) * 7, hour)).toISOString();
  (data.injuries || []).forEach((inj, i) => {
    const typed = Number((String(inj.duration || "").match(/(\d{1,2})/) || [])[1]);
    if (/season/i.test(inj.duration || "")) { inj.weeks = 12; inj.clockWeek = now - 1; }
    else if (i % 5 === 0) { inj.weeks = 2; inj.clockWeek = now - 2; }
    else { inj.weeks = typed || 2 + (i % 5); inj.clockWeek = now - (i % 3); }
    inj.weeks = Math.min(52, inj.weeks);
    inj.clockWeek = Math.max(1, inj.clockWeek);
    data.injuryLog.push({ id: `sample-injlog-${i}`, at: stamp(inj.clockWeek, 18), season: year, week: inj.clockWeek, type: "injured",
      player: inj.player, teamId: inj.teamId, ...(inj.playerId ? { playerId: inj.playerId } : {}), ...(inj.position ? { position: inj.position } : {}),
      ...(inj.injury ? { injury: inj.injury } : {}), weeks: inj.weeks, ir: Boolean(inj.ir) });
  });
  // A few players who were hurt earlier and are already back.
  const backups = nflTeams.slice(0, 6).map(({ id }, i) => {
    const player = data.teams[id].roster[(i * 7) % Math.max(1, data.teams[id].roster.length)];
    return player && { player, teamId: id, position: seasonEntry(player, year)?.position || "", injury: ["Hamstring", "Ankle", "Concussion", "Shoulder", "Knee sprain", "Groin"][i] };
  }).filter(Boolean);
  backups.forEach(({ player, teamId, position, injury }, i) => {
    const hurt = 2 + (i % 4);
    const weeks = 1 + (i % 3);
    const base = { player: player.name, playerId: player.id, teamId, ...(position ? { position } : {}), injury, ir: false };
    data.injuryLog.push({ id: `sample-injlog-b${i}a`, at: stamp(hurt, 17), season: year, week: hurt, type: "injured", ...base, weeks });
    data.injuryLog.push({ id: `sample-injlog-b${i}b`, at: stamp(hurt + weeks, 15), season: year, week: hurt + weeks, type: "healthy", ...base, note: "Return approved by the commissioner" });
  });
}

function sampleAddRatings(data) {
  const year = seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0];
  if (data.ratings?.[year]) return false;
  let seed = 9001;
  const rand = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const season = ratingsSeason(data, year, true);
  const notes = { QB: ["Throw Accuracy Short", "Throw Power", "Throw Under Pressure"], RB: ["Carrying", "Break Tackle", "Juke Move"], HB: ["Carrying", "Break Tackle", "Juke Move"],
    WR: ["Route Running", "Catch In Traffic", "Release"], TE: ["Catching", "Run Block", "Route Running"], OL: ["Pass Block", "Run Block Power", "Pass Block Finesse"],
    DL: ["Power Moves", "Block Shedding", "Finesse Moves"], LB: ["Pursuit", "Tackle", "Zone Coverage"], DB: ["Man Coverage", "Zone Coverage", "Play Recognition"], K: ["Kick Accuracy", "Kick Power"], P: ["Kick Accuracy", "Kick Power"] };
  const group = (pos) => /^(QB)$/.test(pos) ? "QB" : /^(RB|HB|FB)$/.test(pos) ? "RB" : /^WR$/.test(pos) ? "WR" : /^TE$/.test(pos) ? "TE"
    : /^(LT|LG|C|RG|RT|T|G|OT|OG|OL|LS)$/.test(pos) ? "OL" : /^(DE|DT|NT|DL|EDGE|LEDG|REDG|IDL)$/.test(pos) ? "DL"
    : /^(LB|ILB|OLB|MLB|MIKE|WILL|SAM)$/.test(pos) ? "LB" : /^(CB|S|FS|SS|DB|NB)$/.test(pos) ? "DB" : /^K$/.test(pos) ? "K" : /^P$/.test(pos) ? "P" : "DB";
  const changeRoll = () => {
    const r = rand();
    return r < 0.68 ? 0 : r < 0.81 ? 1 : r < 0.89 ? -1 : r < 0.93 ? 2 : r < 0.96 ? -2 : r < 0.98 ? 3 : r < 0.99 ? -3 : 4;
  };
  const sign = (v) => (v > 0 ? "+" : "-");
  for (const [teamId, team] of Object.entries(data.teams)) {
    const roster = team.roster.filter((p) => isPlayerOnSeason(p, year));
    roster.forEach((p, i) => {
      const pos = seasonEntry(p, year).position || "";
      const cap = capHitFor(seasonEntry(p, year));
      const r = (season.players[p.id] = { base: Math.max(55, Math.min(97, Math.round(62 + Math.min(28, cap / 1.2e6) + rand() * 8 - 4))), d: {}, n: {} });
      for (let w = 1; w <= sampleWeeksPlayed; w += 1) {
        const c = changeRoll();
        if (!c) continue;
        r.d[w] = c;
        const pool = notes[group(pos)];
        r.n[w] = Array.from({ length: Math.min(3, Math.abs(c)) }, (_, k) => `${sign(c)}1 ${pool[(i + w + k) % pool.length]}`).join(", ");
      }
    });
    // Each week the team updates up to 3 players with the biggest upgrade waiting (sometimes fewer).
    for (let w = 1; w <= sampleWeeksPlayed; w += 1) {
      const waiting = roster.map((p) => {
        const rows = ratingTimeline(data, year, p.id);
        return { p, net: rows[w - 1].pending + rows[w].change, auto: Math.abs(rows[w].change) >= ratingAutoThreshold };
      }).filter((x) => x.net > 0 && !x.auto).sort((a, b) => b.net - a.net || a.p.name.localeCompare(b.p.name));
      const take = Math.min(waiting.length, rand() < 0.15 ? 2 : 3);
      for (const { p } of waiting.slice(0, take)) toggleRatingUpgrade(data, year, teamId, p.id, w);
    }
  }
  return true;
}

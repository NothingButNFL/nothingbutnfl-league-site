// NB¥ Corner daily games: Daily Trivia (trivia.html) and Gridle (gridle.html), one play a day each for every member,
// the same puzzle for everyone (days run on New York time). Results go in data.dailyGames (the last 45 days) and
// data.dailyGameTotals (all time). Rewards are paid in NB¥ through window.nbnfl.nby.earn once the server has it;
// until then the games still count and show what they'd have paid.
(function dailyGames() {
  const view = document.querySelector("#dg-view");
  if (!view) return;
  const game = view.dataset.game;
  const status = document.querySelector("#dg-status");
  const board = document.querySelector("#dg-board");

  const rewards = {
    trivia: { perRight: 15, perfect: 50, questions: 10, seconds: 20 },
    gridle: { byGuess: [150, 120, 90, 60, 40, 25] }, // solved on guess 1..6
  };
  const keepDays = 45;

  // ---------- shared ----------
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const me = () => (typeof siteMe === "function" ? siteMe() : {}) || {};
  const hosted = () => typeof siteHosted === "function" && siteHosted();
  const data = () => readStoredOffice() || {};
  const myName = () => (hosted() ? me().name || "" : (localStorage.getItem("nbnfl-cards-name") || "Local tester"));
  const myTeam = () => (hosted() ? String(me().teamId || "").toUpperCase() : "");
  const canPlay = () => !hosted() || (["member", "commissioner"].includes(me().access) && (typeof siteMayEditPage !== "function" || siteMayEditPage()));
  const nbyEarn = () => (hosted() && typeof window.nbnfl?.nby?.earn === "function" ? window.nbnfl.nby.earn : null);
  const dayKey = (date = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  const today = dayKey();
  const puzzleNo = (day) => Math.round((Date.parse(`${day}T12:00:00Z`) - Date.parse("2027-01-01T12:00:00Z")) / 86400000) + 1;
  const hash = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  const rng = (seed) => { let a = hash(seed) || 1; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const shuffle = (list, r) => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const yen = (n) => `NB¥${Number(n || 0).toLocaleString("en-US")}`;
  const entries = (d = data()) => d.dailyGames || [];
  const myEntry = (d = data()) => entries(d).find((e) => e.game === game && e.day === today && e.name === myName());
  const progressKey = () => `nbnfl-dg-${game}-${today}-${myName()}`;
  const readProgress = () => { try { return JSON.parse(localStorage.getItem(progressKey()) || "null"); } catch { return null; } };
  const writeProgress = (p) => { try { localStorage.setItem(progressKey(), JSON.stringify(p)); } catch { /* private mode */ } };
  const snapshot = () => (typeof nflExperienceSnapshot === "object" && Array.isArray(nflExperienceSnapshot.players) ? nflExperienceSnapshot.players : []);
  const rec = (p) => ({ name: p[0], team: p[2], pos: p[3], exp: p[4], status: p[5], college: p[7], draftYear: p[10], round: p[11], pick: p[12] });
  const lastName = (full) => String(full).replace(/\s+(Jr\.?|Sr\.?|II|III|IV|V)$/i, "").trim().split(/\s+/).pop();

  // Saves the finished game, pays the NB¥ (when the server can), and updates the all-time totals.
  async function finish(result) {
    const name = myName();
    if (myEntry()) return;
    let receipt = "";
    const earn = nbyEarn();
    if (result.reward > 0 && earn) {
      status.textContent = "Paying your NB¥…";
      try {
        const res = await earn({ amount: result.reward, game, day: today, memo: `NBNFL ${game === "trivia" ? "Daily Trivia" : "Gridle"} ${today}`, context: `nbnfl-${game}:${today}` });
        receipt = String(res?.id || "").slice(0, 80);
      } catch (error) { status.textContent = `Your result is saved, but the NB¥ didn't go through: ${error?.message || error}`; }
    }
    const d = data();
    const entry = { id: newRecordId("dg"), game, day: today, name: name.slice(0, 80), at: new Date().toISOString(), reward: result.reward, ...result.fields };
    if (myTeam()) entry.teamId = myTeam();
    if (receipt) entry.receipt = receipt;
    const cutoff = dayKey(new Date(Date.now() - keepDays * 86400000));
    d.dailyGames = [...entries(d).filter((e) => e.day >= cutoff), entry];
    const totals = { ...(d.dailyGameTotals || {}) };
    const t = { ...(totals[entry.name] || {}) };
    const paid = receipt || !hosted() ? result.reward : 0;
    if (game === "trivia") {
      const g = { p: 0, c: 0, y: 0, ...(t.trivia || {}) };
      g.p++; g.c += result.fields.score; g.y += paid; if (result.fields.score === rewards.trivia.questions) g.perfect = (g.perfect || 0) + 1;
      t.trivia = g;
    } else {
      const g = { p: 0, w: 0, y: 0, s: 0, b: 0, last: "", ...(t.gridle || {}) };
      const won = result.fields.guesses <= 6;
      const yesterday = dayKey(new Date(Date.now() - 86400000));
      g.p++; g.y += paid;
      if (won) { g.w++; g.s = g.last === yesterday ? g.s + 1 : 1; g.b = Math.max(g.b, g.s); } else g.s = 0;
      g.last = today;
      t.gridle = g;
    }
    totals[entry.name] = t;
    d.dailyGameTotals = totals;
    if (writeStoredOffice(d) === false || !myEntry()) {
      status.textContent = receipt ? `Your result couldn't be saved. Tell the commissioner (NB¥ receipt ${receipt}).` : "Your result couldn't be saved. Try again later.";
      return;
    }
    if (!receipt) {
      if (result.reward <= 0) status.textContent = "";
      else if (!hosted()) status.textContent = `Local test: this would pay ${yen(result.reward)}.`;
      else if (!earn) status.textContent = `You'd have earned ${yen(result.reward)}. NB¥ payouts for games are coming soon.`;
    } else status.textContent = `${yen(result.reward)} added to your NB¥ balance.`;
    renderBoard();
  }

  function renderBoard() {
    const d = data();
    board.replaceChildren();
    const todays = entries(d).filter((e) => e.game === game && e.day === today);
    const sec = el("section", "dg-board");
    sec.append(el("h2", "", "Today"));
    if (!todays.length) sec.append(el("p", "empty-state", "Nobody has played today's yet."));
    else {
      const order = game === "trivia" ? (a, b) => b.score - a.score || a.at.localeCompare(b.at) : (a, b) => a.guesses - b.guesses || a.at.localeCompare(b.at);
      const list = el("ol", "dg-today");
      for (const e of [...todays].sort(order)) {
        const li = el("li");
        li.append(el("strong", "", e.name), el("span", "", game === "trivia" ? ` ${e.score}/${rewards.trivia.questions}` : ` ${e.guesses <= 6 ? `${e.guesses}/6` : "X/6"}`));
        li.append(el("small", "", ` ${yen(e.reward)}${e.receipt || !hosted() ? "" : " (not paid)"}`));
        list.append(li);
      }
      sec.append(list);
    }
    const totals = Object.entries(d.dailyGameTotals || {}).filter(([, t]) => t[game]);
    if (totals.length) {
      sec.append(el("h2", "", "All time"));
      const table = el("table", "data-table dg-table");
      const head = game === "trivia" ? ["Member", "Played", "Right", "Avg", "Perfect", "NB¥ earned"] : ["Member", "Played", "Solved", "Streak", "Best", "NB¥ earned"];
      table.append(el("thead")); table.tHead.append(el("tr"));
      for (const h of head) table.tHead.rows[0].append(el("th", "", h));
      const body = el("tbody");
      const rows = totals.map(([name, t]) => [name, t[game]]).sort((a, b) => b[1].y - a[1].y || a[0].localeCompare(b[0]));
      for (const [name, g] of rows) {
        const tr = el("tr");
        const cells = game === "trivia" ? [name, g.p, g.c, (g.c / Math.max(1, g.p)).toFixed(1), g.perfect || 0, yen(g.y)]
          : [name, g.p, `${g.w} (${Math.round((100 * g.w) / Math.max(1, g.p))}%)`, g.last >= dayKey(new Date(Date.now() - 86400000)) ? g.s : 0, g.b, yen(g.y)];
        for (const c of cells) tr.append(el("td", "", String(c)));
        body.append(tr);
      }
      table.append(body);
      const wrap = el("div", "table-scroll"); wrap.append(table);
      sec.append(wrap);
    }
    board.append(sec);
  }

  const rewardsLine = () => (game === "trivia"
    ? `${yen(rewards.trivia.perRight)} a right answer, plus ${yen(rewards.trivia.perfect)} for a perfect ${rewards.trivia.questions}/${rewards.trivia.questions}.`
    : `Solve it in 1 guess: ${yen(rewards.gridle.byGuess[0])}, 2: ${yen(rewards.gridle.byGuess[1])}, 3: ${yen(rewards.gridle.byGuess[2])}, 4: ${yen(rewards.gridle.byGuess[3])}, 5: ${yen(rewards.gridle.byGuess[4])}, 6: ${yen(rewards.gridle.byGuess[5])}.`) +
    (hosted() && !nbyEarn() ? " (NB¥ payouts are coming soon.)" : "");

  // ================= Daily Trivia =================
  // [question, right answer, three wrong answers]
  const classic = [
    ["Which team won Super Bowl I?", "Green Bay Packers", "Kansas City Chiefs", "Dallas Cowboys", "Baltimore Colts"],
    ["Who was named MVP of the first two Super Bowls?", "Bart Starr", "Joe Namath", "Johnny Unitas", "Len Dawson"],
    ["Which team finished the NFL's only perfect season, in 1972?", "Miami Dolphins", "Pittsburgh Steelers", "Washington", "Dallas Cowboys"],
    ["Which AFL team upset the Baltimore Colts in Super Bowl III?", "New York Jets", "Kansas City Chiefs", "Oakland Raiders", "Buffalo Bills"],
    ["Who has won the most Super Bowls as a player?", "Tom Brady", "Charles Haley", "Joe Montana", "Terry Bradshaw"],
    ["Who is the NFL's career rushing yards leader?", "Emmitt Smith", "Walter Payton", "Barry Sanders", "Frank Gore"],
    ["Who is the NFL's career receiving yards leader?", "Jerry Rice", "Larry Fitzgerald", "Terrell Owens", "Randy Moss"],
    ["Who ran for 2,105 yards in 1984, still the single-season record?", "Eric Dickerson", "Adrian Peterson", "Barry Sanders", "O.J. Simpson"],
    ["Who threw 55 touchdown passes in 2013, the single-season record?", "Peyton Manning", "Tom Brady", "Patrick Mahomes", "Dan Marino"],
    ["Who was the first quarterback to throw for 5,000 yards in a season?", "Dan Marino", "Dan Fouts", "Drew Brees", "Warren Moon"],
    ["Which team plays its home games at Lambeau Field?", "Green Bay Packers", "Chicago Bears", "Minnesota Vikings", "Detroit Lions"],
    ["Which team's defense was known as the \"Steel Curtain\"?", "Pittsburgh Steelers", "Chicago Bears", "Minnesota Vikings", "Los Angeles Rams"],
    ["Who made the \"Immaculate Reception\" in 1972?", "Franco Harris", "Lynn Swann", "John Stallworth", "Rocky Bleier"],
    ["Who made \"The Catch\" to beat Dallas in the 1981 season's NFC Championship Game?", "Dwight Clark", "Jerry Rice", "Roger Craig", "Freddie Solomon"],
    ["Which team lost four Super Bowls in a row after the 1990–93 seasons?", "Buffalo Bills", "Minnesota Vikings", "Denver Broncos", "Cincinnati Bengals"],
    ["The Super Bowl trophy is named after which coach?", "Vince Lombardi", "George Halas", "Paul Brown", "Don Shula"],
    ["Which head coach has the most wins in NFL history?", "Don Shula", "George Halas", "Bill Belichick", "Tom Landry"],
    ["Who is the NFL's career interceptions leader, with 81?", "Paul Krause", "Rod Woodson", "Night Train Lane", "Ed Reed"],
    ["Who is the NFL's official career sacks leader, with 200?", "Bruce Smith", "Reggie White", "Kevin Greene", "Julius Peppers"],
    ["Who is the NFL's career scoring leader?", "Adam Vinatieri", "Morten Andersen", "Gary Anderson", "Jason Hanson"],
    ["Who made the \"Helmet Catch\" in Super Bowl XLII?", "David Tyree", "Plaxico Burress", "Amani Toomer", "Steve Smith"],
    ["Which team ended the Patriots' bid for a 19–0 season in Super Bowl XLII?", "New York Giants", "Philadelphia Eagles", "Arizona Cardinals", "Seattle Seahawks"],
    ["Who caught the \"Philly Special\" touchdown pass in Super Bowl LII?", "Nick Foles", "Zach Ertz", "Alshon Jeffery", "Trey Burton"],
    ["Which team came back from 28–3 down to win Super Bowl LI?", "New England Patriots", "Atlanta Falcons", "Denver Broncos", "Seattle Seahawks"],
    ["Who intercepted Russell Wilson at the goal line to seal Super Bowl XLIX?", "Malcolm Butler", "Darrelle Revis", "Devin McCourty", "Brandon Browner"],
    ["Who was the MVP of Super Bowl 50?", "Von Miller", "Peyton Manning", "DeMarcus Ware", "Cam Newton"],
    ["Which running back was nicknamed \"Beast Mode\"?", "Marshawn Lynch", "Derrick Henry", "Jerome Bettis", "Earl Campbell"],
    ["Which running back was nicknamed \"Sweetness\"?", "Walter Payton", "Gale Sayers", "Tony Dorsett", "Marcus Allen"],
    ["Which running back was nicknamed \"The Bus\"?", "Jerome Bettis", "Earl Campbell", "Larry Csonka", "John Riggins"],
    ["Which team recorded \"The Super Bowl Shuffle\" in the 1985 season?", "Chicago Bears", "New York Giants", "San Francisco 49ers", "Washington"],
    ["Which team's defensive line was called the \"Purple People Eaters\"?", "Minnesota Vikings", "Baltimore Ravens", "Los Angeles Rams", "Kansas City Chiefs"],
    ["Which team's defensive line was called the \"Fearsome Foursome\"?", "Los Angeles Rams", "Dallas Cowboys", "Chicago Bears", "Miami Dolphins"],
    ["Which team's secondary was known as the \"Legion of Boom\"?", "Seattle Seahawks", "Denver Broncos", "Baltimore Ravens", "Pittsburgh Steelers"],
    ["Who led \"The Drive\" in the 1986 season's AFC Championship Game?", "John Elway", "Dan Marino", "Bernie Kosar", "Jim Kelly"],
    ["Whose last-second field goal try went wide right in Super Bowl XXV?", "Scott Norwood", "Gary Anderson", "Nick Lowery", "Matt Bahr"],
    ["Which team won the \"Ice Bowl\" in December 1967?", "Green Bay Packers", "Dallas Cowboys", "Chicago Bears", "Cleveland Browns"],
    ["Which team won the \"Music City Miracle\" playoff game?", "Tennessee Titans", "Buffalo Bills", "Jacksonville Jaguars", "Indianapolis Colts"],
    ["Which team scored 55 points in Super Bowl XXIV, the most ever in a Super Bowl?", "San Francisco 49ers", "Dallas Cowboys", "Chicago Bears", "Washington"],
    ["In which city was the first Super Bowl played?", "Los Angeles", "Miami", "New Orleans", "Houston"],
    ["Which city is home to the Pro Football Hall of Fame?", "Canton, Ohio", "Green Bay, Wisconsin", "Chicago, Illinois", "Akron, Ohio"],
    ["Before moving to Tennessee, the Titans were the…", "Houston Oilers", "Memphis Showboats", "Houston Gamblers", "St. Louis Cardinals"],
    ["The Baltimore Ravens began in 1996 when which franchise moved?", "Cleveland Browns", "Baltimore Colts", "Houston Oilers", "St. Louis Cardinals"],
    ["The Colts moved to Indianapolis in 1984 from which city?", "Baltimore", "St. Louis", "Cleveland", "Los Angeles"],
    ["Which team drafted Peyton Manning first overall in 1998?", "Indianapolis Colts", "San Diego Chargers", "Tennessee Oilers", "Arizona Cardinals"],
    ["In which round was Tom Brady drafted in 2000?", "6th round", "3rd round", "4th round", "7th round"],
    ["Who holds the NFL record for career touchdown passes?", "Tom Brady", "Drew Brees", "Peyton Manning", "Brett Favre"],
    ["Which NFL franchise is owned by its fans?", "Green Bay Packers", "Chicago Bears", "Kansas City Chiefs", "Pittsburgh Steelers"],
    ["Which team wears its logo on only one side of the helmet?", "Pittsburgh Steelers", "Dallas Cowboys", "Las Vegas Raiders", "Kansas City Chiefs"],
    ["How many points is a safety worth?", "2", "1", "3", "6"],
    ["How many players does each team have on the field at once?", "11", "10", "12", "9"],
    ["How long is an NFL quarter?", "15 minutes", "12 minutes", "20 minutes", "10 minutes"],
    ["How many yards is the field from goal line to goal line?", "100", "110", "120", "90"],
    ["How wide is an NFL field?", "53⅓ yards", "50 yards", "55 yards", "60 yards"],
    ["In what year did the AFL–NFL merger take full effect?", "1970", "1966", "1967", "1972"],
    ["Which stadium hosted the first indoor Super Bowl, Super Bowl XII?", "Louisiana Superdome", "Astrodome", "Pontiac Silverdome", "Metrodome"],
    ["Which coach built the \"West Coast offense\" with the 49ers?", "Bill Walsh", "George Seifert", "Sid Gillman", "Don Coryell"],
    ["Which defensive tackle, \"The Refrigerator\", ran for a touchdown in Super Bowl XX?", "William Perry", "Dan Hampton", "Steve McMichael", "Richard Dent"],
    ["Who holds the NFL record with 197 career receiving touchdowns?", "Jerry Rice", "Randy Moss", "Terrell Owens", "Cris Carter"],
    ["Which Lions running back retired in 1999, just before training camp?", "Barry Sanders", "Billy Sims", "Kevin Jones", "Jahvid Best"],
    ["Jim Brown played his whole career for which team?", "Cleveland Browns", "Pittsburgh Steelers", "Chicago Bears", "New York Giants"],
    ["Who threw the original \"Hail Mary\" pass, in a 1975 playoff game?", "Roger Staubach", "Terry Bradshaw", "Fran Tarkenton", "Ken Stabler"],
    ["What's an interception returned for a touchdown called?", "Pick-six", "Strip-sack", "Scoop and score", "Coffin corner"],
    ["How many points is a field goal worth?", "3", "2", "4", "1"],
    ["Which team has appeared in the most Super Bowls?", "New England Patriots", "Dallas Cowboys", "Pittsburgh Steelers", "Denver Broncos"],
    ["Which Cowboys linebacker was Super Bowl V MVP even though Dallas lost?", "Chuck Howley", "Lee Roy Jordan", "Bob Lilly", "Mel Renfro"],
    ["Which team did Joe Montana finish his career with?", "Kansas City Chiefs", "Miami Dolphins", "Denver Broncos", "San Diego Chargers"],
    ["Which quarterback was nicknamed \"Broadway Joe\"?", "Joe Namath", "Joe Montana", "Joe Theismann", "Joe Ferguson"],
    ["Who was the first overall pick in the famous 1983 quarterback draft class?", "John Elway", "Dan Marino", "Jim Kelly", "Todd Blackledge"],
    ["Which team drafted John Elway before trading him to Denver?", "Baltimore Colts", "Los Angeles Rams", "New York Jets", "San Diego Chargers"],
    ["How many points is a touchdown worth?", "6", "7", "5", "8"],
    ["Which team plays its home games at Arrowhead Stadium?", "Kansas City Chiefs", "Denver Broncos", "Las Vegas Raiders", "Los Angeles Chargers"],
    ["Which team plays its home games at Soldier Field?", "Chicago Bears", "Detroit Lions", "Green Bay Packers", "Minnesota Vikings"],
    ["Who caught the \"Minneapolis Miracle\" touchdown in January 2018?", "Stefon Diggs", "Adam Thielen", "Kyle Rudolph", "Jarius Wright"],
    ["Which team won Super Bowl LVIII in overtime?", "Kansas City Chiefs", "San Francisco 49ers", "Philadelphia Eagles", "Baltimore Ravens"],
    ["Which team won Super Bowl LIX, in February 2025?", "Philadelphia Eagles", "Kansas City Chiefs", "Buffalo Bills", "Washington Commanders"],
    ["Who was the MVP of Super Bowl LIX?", "Jalen Hurts", "Saquon Barkley", "Josh Sweat", "A.J. Brown"],
    ["Who ran for 2,005 yards in the 2024 season?", "Saquon Barkley", "Derrick Henry", "Jahmyr Gibbs", "Bijan Robinson"],
  ];
  const ordinal = (n) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;

  // Questions from the NFL roster snapshot: colleges, No. 1 picks, draft rounds.
  function snapshotQuestions(r) {
    const players = snapshot().map(rec).filter((p) => ["ACT", "RES", "INA"].includes(p.status));
    const firsts = players.filter((p) => p.round === 1 && p.exp >= 2 && p.college);
    const colleges = [...new Set(firsts.map((p) => p.college))];
    const out = [];
    const pick = (list) => list[Math.floor(r() * list.length)];
    const others = (list, right, n = 3) => shuffle(list.filter((x) => x !== right), r).slice(0, n);
    for (let i = 0; i < 6 && firsts.length && colleges.length > 4; i++) {
      const p = pick(firsts);
      out.push([`Where did ${p.name} play college football?`, p.college, ...others(colleges, p.college)]);
    }
    const ones = players.filter((p) => p.round === 1 && p.pick === 1 && p.draftYear >= 2010);
    for (let i = 0; i < 3 && ones.length; i++) {
      const p = pick(ones);
      const sameYear = players.filter((q) => q.round === 1 && q.draftYear === p.draftYear && q.name !== p.name).map((q) => q.name);
      const pool = sameYear.length >= 3 ? sameYear : firsts.map((q) => q.name).filter((n) => n !== p.name);
      out.push([`Who was the No. 1 overall pick in the ${p.draftYear} NFL Draft?`, p.name, ...others(pool, p.name)]);
    }
    const late = players.filter((p) => p.round >= 3 && p.round <= 7 && p.exp >= 6);
    for (let i = 0; i < 3 && late.length; i++) {
      const p = pick(late);
      const rounds = [1, 2, 3, 4, 5, 6, 7].map((n) => `${ordinal(n)} round`);
      out.push([`In which round was ${p.name} drafted (${p.draftYear})?`, `${ordinal(p.round)} round`, ...others(rounds, `${ordinal(p.round)} round`)]);
    }
    return shuffle(out, r);
  }

  // Questions from this league's own history: champions and award winners.
  function leagueQuestions(d, r) {
    const out = [];
    const champs = (d.championships || []).filter((c) => c.champion && typeof teamName === "function");
    const teams = nflTeams.map(({ id }) => id);
    for (const c of shuffle(champs, r).slice(0, 2)) {
      out.push([`Which team won the ${c.season} NBNFL championship?`, teamName(c.champion), ...shuffle(teams.filter((t) => t !== c.champion && t !== c.runnerUp), r).slice(0, 3).map(teamName)]);
    }
    const awards = (d.awards || []).filter((a) => a.winner && a.award);
    for (const a of shuffle(awards, r).slice(0, 4)) {
      const same = [...new Set(awards.filter((b) => b.award === a.award && b.winner !== a.winner).map((b) => b.winner))];
      const pool = same.length >= 3 ? same : [...new Set(awards.map((b) => b.winner).filter((w) => w !== a.winner))];
      if (pool.length < 3) continue;
      out.push([`Who won the ${a.season} NBNFL ${a.award}?`, a.winner, ...shuffle(pool, r).slice(0, 3)]);
    }
    return shuffle(out, r).slice(0, 3);
  }

  function todaysQuestions() {
    const r = rng(`trivia|${today}`);
    const n = puzzleNo(today);
    const order = shuffle(classic, rng("trivia-classic-v1"));
    const classicToday = Array.from({ length: 10 }, (_, i) => order[((n - 1) * 4 + i) % order.length]);
    const league = leagueQuestions(data(), r);
    const snap = snapshotQuestions(r).slice(0, 3);
    const list = [...league, ...snap];
    const seen = new Set(list.map((q) => q[0]));
    for (const q of classicToday) { if (list.length >= rewards.trivia.questions) break; if (!seen.has(q[0])) { seen.add(q[0]); list.push(q); } }
    return shuffle(list.slice(0, rewards.trivia.questions), r).map(([q, right, ...wrong]) => {
      const options = shuffle([right, ...wrong], r);
      return { q, options, right: options.indexOf(right) };
    });
  }

  let timer = null;
  function renderTrivia() {
    clearInterval(timer);
    view.replaceChildren();
    const intro = el("p", "dg-intro", `Puzzle #${puzzleNo(today)} · ${rewards.trivia.questions} questions, ${rewards.trivia.seconds} seconds each. ${rewardsLine()}`);
    view.append(intro);
    const done = myEntry();
    if (done) { view.append(triviaSummary(done.score, done.answers || "")); return; }
    if (!canPlay()) { view.append(el("p", "empty-state", "Sign in to the league site to play.")); return; }
    const qs = todaysQuestions();
    let prog = readProgress() || { answers: [], startedAt: null };
    // Reloading during a question counts it as missed, so a reload can't buy more time or a new look.
    if (prog.startedAt && prog.answers.length < qs.length) { prog.answers.push(-1); prog.startedAt = null; writeProgress(prog); }
    if (prog.answers.length >= qs.length) { finishTrivia(qs, prog); return; }
    if (!prog.answers.length) {
      const start = el("button", "button button-lime", "Start today's trivia");
      start.type = "button";
      start.addEventListener("click", () => ask(qs, prog));
      view.append(start);
    } else ask(qs, prog);
  }

  function ask(qs, prog) {
    const i = prog.answers.length;
    const q = qs[i];
    prog.startedAt = Date.now(); writeProgress(prog);
    view.replaceChildren();
    const card = el("div", "dg-question");
    const top = el("div", "dg-q-top");
    top.append(el("span", "", `Question ${i + 1} of ${qs.length}`), el("span", "dg-score", `${prog.answers.filter((a, k) => a === qs[k].right).length} right`));
    const bar = el("div", "dg-timer"); const fill = el("span"); bar.append(fill);
    card.append(top, bar, el("h2", "dg-q", q.q));
    const opts = el("div", "dg-options");
    let answered = false;
    const answer = (k) => {
      if (answered) return;
      answered = true; clearInterval(timer);
      prog.answers.push(k); prog.startedAt = null; writeProgress(prog);
      [...opts.children].forEach((b, j) => { b.disabled = true; if (j === q.right) b.classList.add("is-right"); else if (j === k) b.classList.add("is-wrong"); });
      const note = el("p", "dg-feedback", k === q.right ? "Right!" : k === -1 ? `Time's up. It was ${q.options[q.right]}.` : `Not quite: it was ${q.options[q.right]}.`);
      const next = el("button", "button button-lime", i + 1 < qs.length ? "Next question" : "See your score");
      next.type = "button";
      next.addEventListener("click", () => (prog.answers.length < qs.length ? ask(qs, prog) : finishTrivia(qs, prog)));
      card.append(note, next);
      next.focus();
    };
    q.options.forEach((o, k) => { const b = el("button", "dg-option", o); b.type = "button"; b.addEventListener("click", () => answer(k)); opts.append(b); });
    card.append(opts);
    view.append(card);
    const ms = rewards.trivia.seconds * 1000;
    timer = setInterval(() => {
      const left = Math.max(0, ms - (Date.now() - prog.startedAt));
      fill.style.width = `${(100 * left) / ms}%`;
      bar.classList.toggle("is-low", left < 5000);
      if (!left) answer(-1);
    }, 100);
    opts.firstChild?.focus();
  }

  function finishTrivia(qs, prog) {
    const score = prog.answers.filter((a, k) => a === qs[k].right).length;
    const reward = score * rewards.trivia.perRight + (score === qs.length ? rewards.trivia.perfect : 0);
    const answers = prog.answers.map((a, k) => (a === qs[k].right ? "1" : "0")).join("");
    view.replaceChildren(el("p", "dg-intro", `Puzzle #${puzzleNo(today)}`), triviaSummary(score, answers, reward));
    finish({ reward, fields: { score, answers } });
  }

  function triviaSummary(score, answers, reward) {
    const box = el("div", "dg-result");
    box.append(el("div", "dg-big", `${score}/${rewards.trivia.questions}`));
    box.append(el("p", "", reward !== undefined ? `Worth ${yen(reward)}.` : "You've played today's trivia."));
    if (answers) box.append(el("p", "dg-dots", [...answers].map((c) => (c === "1" ? "🟩" : "🟥")).join("")));
    box.append(el("p", "dg-next", "New questions every day at midnight (New York time)."));
    return box;
  }

  // ================= Gridle =================
  const footballWords = ["BLITZ", "SCORE", "DRIVE", "FIELD", "CATCH", "THROW", "SNAPS", "PUNTS", "KICKS", "YARDS", "COACH", "SQUAD", "ROUTE", "SLANT", "SWEEP", "TRICK", "SPIKE", "DRAFT", "TRADE", "BENCH", "CLEAT", "PYLON", "GOALS", "CHAIN", "FLAGS", "CHIEF", "BILLS", "BEARS", "COLTS", "LIONS", "RAMS", "JETS"];
  const answerPool = () => {
    const seen = new Map();
    for (const p of snapshot().map(rec)) {
      if (!["ACT", "RES", "INA"].includes(p.status)) continue;
      if (!((p.round >= 1 && p.round <= 3 && p.exp >= 2) || p.exp >= 5)) continue;
      const w = lastName(p.name).toUpperCase();
      if (!/^[A-Z]{5}$/.test(w)) continue;
      const best = seen.get(w);
      if (!best || p.exp + (p.round === 1 ? 4 : 0) > best.exp + (best.round === 1 ? 4 : 0)) seen.set(w, p);
    }
    return [...seen.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  };
  let dictionary = null;
  const validWords = () => {
    if (dictionary) return dictionary;
    dictionary = new Set(footballWords.filter((w) => w.length === 5));
    for (const p of snapshot()) { const w = lastName(p[0]).toUpperCase(); if (/^[A-Z]{5}$/.test(w)) dictionary.add(w); }
    try { const d = data(); for (const { id } of nflTeams) for (const p of d.teams?.[id]?.roster || []) { const w = lastName(p.name || "").toUpperCase(); if (/^[A-Z]{5}$/.test(w)) dictionary.add(w); } } catch { /* no rosters */ }
    return dictionary;
  };
  const todaysAnswer = () => {
    const pool = answerPool();
    if (!pool.length) return null;
    const order = shuffle(pool, rng("gridle-v1"));
    const [word, p] = order[(puzzleNo(today) - 1 + order.length * 1000) % order.length];
    return { word, p };
  };
  // "2" right spot, "1" in the word elsewhere, "0" not in it (letters counted, like Wordle).
  function score(guess, word) {
    const res = Array(5).fill("0");
    const left = {};
    for (let i = 0; i < 5; i++) { if (guess[i] === word[i]) res[i] = "2"; else left[word[i]] = (left[word[i]] || 0) + 1; }
    for (let i = 0; i < 5; i++) { if (res[i] === "0" && left[guess[i]]) { res[i] = "1"; left[guess[i]]--; } }
    return res.join("");
  }
  const gridEmoji = (grid) => String(grid).split("/").map((row) => [...row].map((c) => (c === "2" ? "🟩" : c === "1" ? "🟨" : "⬛")).join("")).join("\n");

  function renderGridle() {
    view.replaceChildren();
    const ans = todaysAnswer();
    view.append(el("p", "dg-intro", `Puzzle #${puzzleNo(today)} · Guess today's NFL player's last name (5 letters) in six tries. Green: right letter, right spot. Yellow: in the name, wrong spot. ${rewardsLine()}`));
    if (!ans) { view.append(el("p", "empty-state", "The NFL player list didn't load, so there's no puzzle.")); return; }
    const done = myEntry();
    const playing = !done && canPlay();
    if (!done && !canPlay()) view.append(el("p", "empty-state", "Sign in to the league site to play."));
    const prog = readProgress() || { guesses: [] };
    const doneRows = done?.grid ? done.grid.split("/") : [];
    let current = "";
    const gridEl = el("div", "dg-grid");
    const hint = el("p", "dg-hint");
    const kb = el("div", "dg-keys");
    const keyState = {};
    const paint = () => {
      gridEl.replaceChildren();
      const rows = done ? doneRows : prog.guesses.map((g) => score(g, ans.word));
      for (let r = 0; r < 6; r++) {
        const row = el("div", "dg-row");
        const word = prog.guesses[r] || (!done && r === prog.guesses.length ? current : "");
        for (let c = 0; c < 5; c++) {
          const s = rows[r]?.[c];
          const tile = el("div", `dg-tile${s === "2" ? " is-green" : s === "1" ? " is-yellow" : s === "0" ? " is-gray" : ""}${word[c] ? " is-filled" : ""}`, word[c] || "");
          row.append(tile);
        }
        row.setAttribute("aria-label", word ? `${word}: ${rows[r] ? [...rows[r]].map((x) => (x === "2" ? "green" : x === "1" ? "yellow" : "gray")).join(", ") : "typing"}` : "empty row");
        gridEl.append(row);
      }
      for (const g of prog.guesses) { const s = score(g, ans.word); [...g].forEach((ch, i) => { keyState[ch] = Math.max(keyState[ch] ?? -1, Number(s[i])); }); }
      for (const b of kb.querySelectorAll("button[data-k]")) { const v = keyState[b.dataset.k]; b.className = `dg-key${v === 2 ? " is-green" : v === 1 ? " is-yellow" : v === 0 ? " is-gray" : ""}`; }
      const misses = prog.guesses.length;
      const solved = prog.guesses.includes(ans.word);
      const hints = [];
      if (misses >= 3 || solved || done) hints.push(`Plays ${ans.p.pos}`);
      if (misses >= 5 || solved || done) hints.push(`${teamName(ans.p.team)}, from ${ans.p.college}`);
      hint.textContent = hints.length ? `Hint: ${hints.join(" · ")}` : "Hints: his position after 3 guesses, his team and college after 5.";
    };
    const finishGridle = () => {
      const won = prog.guesses.includes(ans.word);
      const guesses = won ? prog.guesses.indexOf(ans.word) + 1 : 7;
      const grid = prog.guesses.map((g) => score(g, ans.word)).join("/");
      const reward = won ? rewards.gridle.byGuess[guesses - 1] : 0;
      view.append(gridleResult(won, guesses, grid, ans, reward));
      finish({ reward, fields: { guesses, grid } });
    };
    const submit = () => {
      if (current.length < 5) { status.textContent = "Five letters, please."; return; }
      if (!validWords().has(current)) { status.textContent = `${current} isn't an NFL player's last name we know.`; return; }
      status.textContent = "";
      prog.guesses.push(current); current = "";
      writeProgress(prog);
      paint();
      if (prog.guesses.at(-1) === ans.word || prog.guesses.length >= 6) { kb.remove(); finishGridle(); }
    };
    const press = (k) => {
      if (!playing || prog.guesses.length >= 6 || prog.guesses.includes(ans.word)) return;
      if (k === "ENTER") submit();
      else if (k === "BACK") current = current.slice(0, -1);
      else if (/^[A-Z]$/.test(k) && current.length < 5) current += k;
      paint();
    };
    for (const row of ["QWERTYUIOP", "ASDFGHJKL", "+ZXCVBNM-"]) {
      const r = el("div", "dg-key-row");
      for (const ch of row) {
        const k = ch === "+" ? "ENTER" : ch === "-" ? "BACK" : ch;
        const b = el("button", "dg-key", ch === "+" ? "Enter" : ch === "-" ? "⌫" : ch);
        b.type = "button"; if (k.length === 1) b.dataset.k = k; else b.classList.add("is-wide");
        b.setAttribute("aria-label", k === "BACK" ? "Delete letter" : k === "ENTER" ? "Enter guess" : k);
        b.addEventListener("click", () => press(k));
        r.append(b);
      }
      kb.append(r);
    }
    view.append(gridEl, hint);
    if (playing && prog.guesses.length < 6 && !prog.guesses.includes(ans.word)) {
      view.append(kb);
      document.onkeydown = (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.("input, textarea, select")) return;
        const k = e.key === "Enter" ? "ENTER" : e.key === "Backspace" ? "BACK" : e.key.length === 1 ? e.key.toUpperCase() : "";
        if (k) { e.preventDefault(); press(k); }
      };
    }
    paint();
    if (playing && (prog.guesses.includes(ans.word) || prog.guesses.length >= 6)) finishGridle();
    if (done) view.append(gridleResult(done.guesses <= 6, done.guesses, done.grid, ans, done.reward));
  }

  function gridleResult(won, guesses, grid, ans, reward) {
    const box = el("div", "dg-result");
    box.append(el("div", "dg-big", won ? `${guesses}/6` : "X/6"));
    box.append(el("p", "", `${won ? "Got it!" : "Not today."} It was ${ans.word}: ${ans.p.name}, ${ans.p.pos}, ${teamName(ans.p.team)}.${reward ? ` Worth ${yen(reward)}.` : ""}`));
    const share = `NBNFL Gridle #${puzzleNo(today)} ${won ? guesses : "X"}/6\n${gridEmoji(grid)}`;
    box.append(el("pre", "dg-share", share));
    const copy = el("button", "workspace-button", "Copy result");
    copy.type = "button";
    copy.addEventListener("click", async () => { try { await navigator.clipboard.writeText(share); copy.textContent = "Copied"; } catch { copy.textContent = "Couldn't copy"; } });
    box.append(copy, el("p", "dg-next", "A new player every day at midnight (New York time)."));
    return box;
  }

  function render() {
    if (game === "trivia") renderTrivia(); else renderGridle();
    renderBoard();
  }
  const start = () => { if (typeof readStoredOffice === "function") render(); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
  window.addEventListener("storage", (e) => { if (e.key === officeStorageKey) renderBoard(); });
  window.nbnflDailyGames = { todaysQuestions: () => (game === "trivia" ? todaysQuestions() : null), todaysAnswer: () => (game === "gridle" ? todaysAnswer() : null), score, validWords, answerPool };
})();

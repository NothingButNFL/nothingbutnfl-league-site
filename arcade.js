// NBNFL Arcade › Electric Football: one drive from your own 10 against a CPU defense, played like the vibrating
// tabletop game (Tudor-style Electric Football rules), with a top-10 leaderboard kept in the league data.
//
// Rules (as the tabletop game):
//  - 11 a side. The offense has 7 on the line (the ends are eligible; tackles, guards and center aren't), the QB within
//    10 yards behind the center. Four downs to gain 10 yards.
//  - Each player is "set" with a direction (his base's prongs); when the board is on, everyone buzzes that way at his
//    own speed and drifts, bumping and pushing whoever he runs into.
//  - The board runs until the ball carrier is touched by a defender's base (tackle), goes out of bounds, turns around,
//    or scores. A hit from behind is a coin flip: tails, he fumbles and the defense recovers.
//  - RUN: the runner is a back set behind the QB (or the QB himself). PASS: pause the board before a defender reaches
//    the QB (if one touches him first, it's a sack), then flick the ball. The first player it hits decides it: an
//    unblocked eligible receiver catches it (then runs with the board back on), an unblocked defender intercepts it,
//    a blocked player or the turf is incomplete, an ineligible lineman is 5 yards and loss of down.
//  - The drive ends on a touchdown, an interception, a lost fumble, a safety or a turnover on downs.
// Scoring: 1 point per yard gained on a play (lost yards count against you), 10 per first down, a bonus for a play of
// 20+ yards (10), 30+ (20), 40+ (30) or 50+ (50), and 7 for the touchdown.

const ef = (() => {
  const canvas = document.querySelector("#ef-canvas");
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  const W = 120, H = 53.3;          // yards: 0–10 your end zone, 10–110 the field, 110–120 theirs
  const R = 1.05;                   // base radius (yards)
  const GOAL = 110, OWN_GOAL = 10;
  const bonusTiers = [[50, 50], [40, 30], [30, 20], [20, 10]];
  const S = { pxPerYard: 10 };
  const ui = {
    status: document.querySelector("#ef-status"), down: document.querySelector("#ef-down"), score: document.querySelector("#ef-score"),
    log: document.querySelector("#ef-log"), formation: document.querySelector("#ef-formation"), runner: document.querySelector("#ef-runner"),
    run: document.querySelector("#ef-run"), pass: document.querySelector("#ef-pass"), action: document.querySelector("#ef-action"),
    newGame: document.querySelector("#ef-new"), board: document.querySelector("#ef-board"), saveNote: document.querySelector("#ef-save-note")
  };

  // ---------- game state ----------
  let g = null;
  function newGame() {
    g = { los: 20, firstDownAt: 30, down: 1, score: 0, yards: 0, firstDowns: 0, plays: 0, over: false, result: "", log: [],
      phase: "setup", call: null, players: [], ball: null, carrier: null, selected: null, drag: null, aim: null, t: 0, flight: null,
      longest: 0, startSpot: 20 };
    setupFormation();
    render(); renderBoard();
    ui.saveNote.textContent = "";
  }

  // Speeds and drift differ per base, like real figures: some run true, some wander.
  const baseQuality = () => ({ speed: 3.2 + Math.random() * 1.6, wander: 0.25 + Math.random() * 0.6 });
  const mk = (side, role, x, y, heading, extra = {}) => ({ side, role, x, y, heading, set: heading, ...baseQuality(), blocked: false, down: false, ...extra });

  const formations = {
    pro: { name: "Pro Set", backs: [["QB", -1.6, 0], ["FB", -5, -2.4], ["HB", -5, 2.4]], wide: [["SE", 0, -20, true], ["FL", -1.5, 18, false]], te: 1 },
    i: { name: "I-Formation", backs: [["QB", -1.6, 0], ["FB", -4.2, 0], ["HB", -7, 0]], wide: [["SE", 0, -19, true], ["FL", -1.5, 17, false]], te: 1 },
    gun: { name: "Shotgun Spread", backs: [["QB", -5.5, 0], ["HB", -5.5, 2.6]], wide: [["SE", 0, -21, true], ["SL", -1.5, -12, false], ["FL", -1.5, 13, false], ["WR", 0, 21, true]], te: 0 },
    goal: { name: "Heavy (goal line)", backs: [["QB", -1.6, 0], ["FB", -4, -1.6], ["HB", -6.5, 0]], wide: [["TE2", 0, -6.9, true]], te: 1, wing: true }
  };

  function setupFormation() {
    const f = formations[ui.formation.value] || formations.pro;
    const x0 = g.los, mid = H / 2;
    const off = [];
    // The line: tackle, guard, center, guard, tackle, 2.3 yards apart (more than a base width).
    [["LT", -4.6], ["LG", -2.3], ["C", 0], ["RG", 2.3], ["RT", 4.6]].forEach(([r, dy]) => off.push(mk("O", r, x0 - R, mid + dy, 0, { eligible: false, lineman: true })));
    if (f.te) off.push(mk("O", "TE", x0 - R, mid + 6.9, 0, { eligible: true, lineman: true }));
    for (const [r, dx, dy, onLine] of f.wide) off.push(mk("O", r, x0 - R + dx, mid + dy, 0, { eligible: true, lineman: onLine }));
    for (const [r, dx, dy] of f.backs) off.push(mk("O", r, x0 - R + dx, mid + dy, 0, { eligible: r !== "QB", back: true }));
    if (f.wing) off.push(mk("O", "WB", x0 - R - 1.6, mid + 9, 0, { eligible: true, back: true }));
    // 11 exactly: drop extra backs or add a slot if short.
    while (off.length > 11) off.splice(off.findIndex((p) => p.back && p.role !== "QB"), 1);
    while (off.length < 11) off.push(mk("O", "SL", x0 - R - 1.5, mid - 12 + off.length, 0, { eligible: true }));
    // Line up the way the last play was set (spots relative to the line of scrimmage, and set directions), unless the
    // formation was changed.
    const saved = g.layout && g.layout.formation === ui.formation.value ? g.layout.players : null;
    if (saved) for (const p of off) {
      const s = saved.find((q) => q.role === p.role);
      if (s) { p.x = x0 + s.dx; p.y = s.y; p.set = p.heading = s.set; }
    }
    clampToField(off);
    g.players = [...off, ...cpuDefense(off)];
    g.ball = null; g.carrier = null; g.flight = null; g.aim = null; g.selected = null; g.call = null;
    fillRunnerChoices();
  }
  function clampToField(list) { for (const p of list) p.y = Math.max(R + 0.3, Math.min(H - R - 0.3, p.y)); }

  // ---------- CPU defense ----------
  // Reads down and distance: long yardage → more coverage (nickel, deep safeties, DBs backpedal), short → a heavy
  // front that crashes the backfield. Each defender's set direction aims at a spot with some randomness, like a coach
  // who guesses.
  function cpuDefense(off) {
    const x0 = g.los, mid = H / 2, togo = g.firstDownAt - g.los;
    const passy = (g.down >= 3 && togo >= 6) || togo >= 12;
    const shortYd = togo <= 2;
    const qb = off.find((p) => p.role === "QB");
    const def = [];
    const aimAt = (p, tx, ty, spread = 0.5) => { p.heading = p.set = Math.atan2(ty - p.y, tx - p.x) + (Math.random() - 0.5) * spread; };
    // Front: 4 down linemen (5 on short yardage) over the guards/tackles, 1.2 yards off the ball.
    // Head up on the blockers (a shade inside or outside at random).
    const front = shortYd ? [-4.6, -2.3, 0, 2.3, 4.6, 6.9] : [-4.6, -2.3, 2.3, 4.6];
    for (const dy of front) { const p = mk("D", "DL", x0 + R + 0.3, mid + dy + (Math.random() - 0.5) * 0.6); aimAt(p, qb.x - 2, qb.y + dy * 0.4, 0.5); def.push(p); }
    // Linebackers: 5 yards deep, flowing toward a guessed run side or dropping a bit on passing downs.
    const lbs = shortYd ? [-3.5, 3.5] : passy ? [-5, 5] : [-5, 0, 5];
    const guess = Math.random() < 0.5 ? -1 : 1;
    for (const dy of lbs) {
      const p = mk("D", "LB", x0 + 5 + Math.random(), mid + dy);
      if (passy && Math.random() < 0.6) aimAt(p, x0 + 12, mid + dy * 1.6, 0.6);
      else aimAt(p, x0 - 3, mid + guess * 4 + dy * 0.5, 0.7);
      def.push(p);
    }
    // Corners on the widest receivers; nickel back on a slot on passing downs.
    const wides = off.filter((p) => p.eligible && !p.back && Math.abs(p.y - mid) > 9).sort((a, b) => Math.abs(b.y - mid) - Math.abs(a.y - mid));
    const coverCount = 11 - def.length - 2;
    for (let i = 0; i < coverCount; i += 1) {
      const target = wides[i] || { y: mid + (i % 2 ? 12 : -12), x: x0 };
      const p = mk("D", i < 2 ? "CB" : "NB", x0 + (passy ? 7 : 4.5) + Math.random() * 2, target.y + (Math.random() - 0.5) * 2);
      // Backpedal into a zone, or come up and squeeze.
      if (passy || Math.random() < 0.5) aimAt(p, x0 + 25, target.y + (target.y > mid ? 2 : -2), 0.5);
      else aimAt(p, x0 - 2, target.y + (target.y > mid ? -6 : 6), 0.6);
      def.push(p);
    }
    // Safeties deep.
    for (const dy of [-8, 8]) {
      const p = mk("D", "S", x0 + (passy ? 16 : 11) + Math.random() * 2, mid + dy + (Math.random() - 0.5) * 3);
      if (passy || Math.random() < 0.4) aimAt(p, x0 + 35, mid + dy * 1.8, 0.4);
      else aimAt(p, x0, mid + dy * 0.3, 0.6);
      def.push(p);
    }
    clampToField(def);
    // Keep bases at least a base width apart (no stacking).
    for (let k = 0; k < 4; k += 1) separate(def, 0.2, true);
    return def;
  }

  function fillRunnerChoices() {
    const backs = g.players.filter((p) => p.side === "O" && p.back);
    const qb = backs.find((p) => p.role === "QB");
    const keep = ui.runner.value;
    ui.runner.replaceChildren(...backs.filter((p) => p.role === "QB" || p.x <= qb.x + 0.01 || p.role === "HB" || p.role === "FB")
      .map((p) => new Option(p.role === "QB" ? "QB keeper" : p.role, p.role)));
    if ([...ui.runner.options].some((o) => o.value === keep)) ui.runner.value = keep;
    else if ([...ui.runner.options].some((o) => o.value === "HB")) ui.runner.value = "HB";
  }

  // ---------- physics ----------
  function separate(list, push = 0.5, sameOnly = false) {
    for (let i = 0; i < list.length; i += 1) for (let j = i + 1; j < list.length; j += 1) {
      const a = list[i], b = list[j];
      if (sameOnly && a.side !== b.side) continue;
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.001, min = 2 * R + 0.15;
      if (d < min) {
        // Heavier bases (linemen) give less ground.
        const ma = massOf(a), mb = massOf(b), o = min - d, ux = dx / d, uy = dy / d;
        const fa = mb / (ma + mb), fb = ma / (ma + mb);
        a.x -= ux * o * fa; a.y -= uy * o * fa;
        b.x += ux * o * fb; b.y += uy * o * fb;
      }
    }
  }
  const massOf = (p) => (p.lineman && !p.eligible ? 2.2 : p.role === "DL" ? 1.5 : p.role === "TE" ? 1.5 : p.role === "LB" || p.role === "FB" ? 1.2 : 1);
  const touching = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) <= 2 * R + 0.2;

  function step(dt) {
    const ps = g.players;
    for (const p of ps) p.blocked = false;
    // Contact between opponents: both are "blocked" (engaged) and slow down; the stronger push wins ground.
    for (const a of ps) for (const b of ps) {
      if (a.side === "O" && b.side === "D" && touching(a, b)) { a.blocked = true; b.blocked = true; }
    }
    for (const p of ps) {
      if (p.down) continue;
      // Drift: the set direction wanders like a buzzing base, pulled back toward where it was set.
      const w = p === g.carrier ? p.wander * 0.5 : p.wander;
      p.heading += (Math.random() - 0.5) * w * 2.2 * dt * 6 + (p.set - p.heading) * 0.6 * dt;
      // Ball carriers are the league's best bases (they buzz true and fast); linemen are the slow, heavy ones.
      const role = p === g.carrier && g.phase === "live" && !(g.call === "pass" && !g.thrown) ? 1.4 : p.role === "DL" ? 0.78 : p.role === "LB" ? 0.92 : 1;
      const sp = p.speed * role * (p.blocked ? (p.side === "D" ? 0.12 : 0.45) : 1) * (0.85 + Math.random() * 0.3);
      p.x += Math.cos(p.heading) * sp * dt;
      p.y += Math.sin(p.heading) * sp * dt;
    }
    // Bumping: bases push each other apart; a blocked runner's set direction gets knocked around a little.
    for (let k = 0; k < 2; k += 1) separate(ps);
    for (const p of ps) if (p.blocked && Math.random() < dt * 2) p.heading += (Math.random() - 0.5) * 0.9;
    // Players leaving the field stop at the sideline (the runner is checked below).
    for (const p of ps) if (p !== g.carrier) { p.y = Math.max(R, Math.min(H - R, p.y)); p.x = Math.max(R, Math.min(W - R, p.x)); }
    g.t += dt;
  }

  // ---------- play flow ----------
  function snap(call) {
    if (g.over || g.phase !== "setup") return;
    g.call = call;
    // Remember how the offense was set for the next play.
    g.layout = { formation: ui.formation.value, players: g.players.filter((p) => p.side === "O").map((p) => ({ role: p.role, dx: p.x - g.los, y: p.y, set: p.set })) };
    g.phase = "live";
    g.t = 0;
    const qb = g.players.find((p) => p.role === "QB");
    if (call === "run") {
      g.carrier = g.players.find((p) => p.side === "O" && p.role === ui.runner.value) || qb;
    } else g.carrier = qb;
    g.snapX = g.los;
    renderBoard();
    loop();
  }

  let last = 0, raf = 0;
  function loop() {
    cancelAnimationFrame(raf);
    last = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (g.phase === "live") {
        for (let i = 0; i < 3; i += 1) { step(dt / 3); if (checkLive()) break; }
      } else if (g.phase === "flight") flightStep(dt);
      draw();
      if (g.phase === "live" || g.phase === "flight") raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }

  // Ends the down when the ball carrier is touched, out of bounds, turned around or in the end zone.
  function checkLive() {
    const c = g.carrier;
    const passing = g.call === "pass" && !g.thrown;
    // Touchdown.
    if (!passing && c.x >= GOAL) return endPlay(GOAL, "touchdown");
    // Out of bounds.
    if (c.y - R <= 0 || c.y + R >= H || c.x - R <= 0) return endPlay(c.x, passing ? "sack-oob" : "oob");
    // Turned around (a runner facing his own goal is down where he is).
    if (!passing && g.t > 0.6 && Math.cos(c.heading) < -0.35) return endPlay(c.x, "turned");
    // Tackle: a defender's base touches the runner's.
    for (const d of g.players) {
      if (d.side !== "D" || !touching(c, d)) continue;
      if (passing) return endPlay(c.x, "sack");
      // From behind: a defender behind the runner's direction → coin flip for a fumble.
      const ang = Math.atan2(d.y - c.y, d.x - c.x);
      const behind = Math.cos(ang - c.heading) < -0.5;
      if (behind && Math.random() < 0.5) return endPlay(c.x, "fumble");
      return endPlay(c.x, "tackle");
    }
    if (g.t > 14) return endPlay(c.x, "stalled");
    return false;
  }

  function pauseToPass() {
    if (g.phase !== "live" || g.call !== "pass" || g.thrown) return;
    g.phase = "aim";
    ui.status.textContent = "Board paused. Drag from the QB to aim and flick the ball: the farther you drag, the farther it goes. Then let go.";
    renderBoard();
    draw();
  }

  function throwBall(tx, ty) {
    const qb = g.carrier;
    const dist = Math.min(55, Math.hypot(tx - qb.x, ty - qb.y));
    const ang = Math.atan2(ty - qb.y, tx - qb.x);
    // A flick is never perfect: the miss grows with distance.
    const err = 0.7 + dist * 0.07;
    const gx = qb.x + Math.cos(ang) * dist + (Math.random() - 0.5) * 2 * err;
    const gy = qb.y + Math.sin(ang) * dist + (Math.random() - 0.5) * 2 * err;
    g.thrown = true;
    g.flight = { sx: qb.x, sy: qb.y, tx: gx, ty: gy, t: 0, dur: 0.35 + dist / 32, dist };
    g.phase = "flight";
    renderBoard();
    loop();
  }

  // The felt ball flies over everyone in the middle of its flight; near the QB (batted) and near the end it can hit
  // whoever's there. The first base it touches decides the pass.
  function flightStep(dt) {
    const f = g.flight;
    const prev = f.t;
    f.t = Math.min(1, f.t + dt / f.dur);
    for (let s = 1; s <= 6; s += 1) {
      const u = prev + (f.t - prev) * (s / 6);
      // Low (can hit someone) for the first yard and a half out of the QB's hand, and over the last ~30% of the flight.
      const low = u > 0.75; // the felt ball arcs over everyone until it comes down
      if (!low) continue;
      const bx = f.sx + (f.tx - f.sx) * u, by = f.sy + (f.ty - f.sy) * u;
      if (by < 0 || by > H || bx < 0 || bx > W) return passResult("incomplete", null, "out of bounds");
      for (const p of g.players) {
        if (p === g.carrier) continue;
        if (Math.hypot(p.x - bx, p.y - by) > R + 0.35) continue;
        if (p.blocked) return passResult("incomplete", p, "hit a blocked player");
        if (p.side === "D") return passResult("interception", p);
        if (!p.eligible) return passResult("ineligible", p);
        return passResult("complete", p);
      }
    }
    if (f.t >= 1) passResult("incomplete", null, "hit the turf");
  }

  function passResult(kind, p, why) {
    g.flight.done = true;
    if (kind === "complete") {
      // He catches it and the board comes back on: he runs until he's down.
      g.carrier = p;
      g.call = "catch";
      g.phase = "live";
      g.t = 0.7;
      ui.status.textContent = `Caught by the ${p.role}! Board on.`;
      g.flight = null;
      renderBoard();
      loop();
      return;
    }
    g.flight.result = kind;
    if (kind === "interception") return endPlay(g.los, "interception", p);
    if (kind === "ineligible") return endPlay(g.los - 5, "ineligible", p);
    return endPlay(g.los, "incomplete", null, why);
  }

  function addLog(text, pts) {
    g.log.unshift({ text, pts });
    ui.log.replaceChildren(...g.log.slice(0, 40).map((l) => {
      const li = document.createElement("li");
      li.textContent = l.text;
      if (l.pts) { const b = document.createElement("b"); b.textContent = `${l.pts > 0 ? "+" : ""}${l.pts}`; li.append(b); }
      return li;
    }));
  }

  const spotName = (x) => {
    const yd = Math.round(x) - 10;
    if (yd <= 0) return "your end zone";
    if (yd >= 100) return "the end zone";
    return yd === 50 ? "midfield" : yd < 50 ? `your ${yd}` : `their ${100 - yd}`;
  };

  function endPlay(x, how, who, why) {
    cancelAnimationFrame(raf);
    g.phase = "result";
    g.plays += 1;
    const from = g.los;
    let spot = Math.round(Math.max(0, Math.min(GOAL, x)));
    let gained = spot - from;
    let pts = 0;
    let text = "";
    const label = { tackle: "tackled", oob: "out of bounds", turned: "turned around and was down", stalled: "stopped", fumble: "fumbled" }[how];
    const carrierName = g.carrier?.role === "QB" ? "QB" : g.carrier?.role || "";
    let endDrive = "";
    if (how === "incomplete") { gained = 0; spot = from; text = `Pass incomplete (${why}).`; }
    else if (how === "ineligible") { gained = 0; spot = Math.max(OWN_GOAL + 1, from - 5); text = `Pass hit the ${who.role}, an ineligible receiver: 5-yard penalty and loss of down.`; }
    else if (how === "interception") { gained = 0; text = `INTERCEPTED by the ${who.role}. The drive is over.`; endDrive = "Interception"; }
    else if (how === "sack" || how === "sack-oob") { text = `SACKED at ${spotName(spot)} (${gained} yards).`; }
    else if (how === "touchdown") { spot = GOAL; gained = GOAL - from; text = `TOUCHDOWN! ${carrierName} ${g.call === "catch" ? "catch and run" : "run"} of ${gained} yards.`; }
    else if (how === "fumble") { text = `${carrierName} FUMBLED at ${spotName(spot)} (hit from behind, coin flip lost). The defense recovers.`; endDrive = "Fumble"; }
    else text = `${carrierName} ${g.call === "catch" ? "catch, " : g.call === "pass" ? "" : "run, "}${label} at ${spotName(spot)}: ${gained >= 0 ? `${gained}-yard gain` : `${-gained}-yard loss`}.`;

    // Points: yards (lost yards count against you), long-play bonus, first down, touchdown.
    if (how !== "ineligible") pts += gained;
    g.yards += how === "ineligible" ? 0 : gained;
    g.longest = Math.max(g.longest, gained);
    const tier = bonusTiers.find(([y]) => gained >= y);
    if (tier) { pts += tier[1]; text += ` ${tier[0]}+ yard play bonus.`; }
    if (how === "touchdown") { pts += 7; }

    // Safety: down behind his own goal line.
    if (!endDrive && how !== "touchdown" && spot <= OWN_GOAL) { text += " SAFETY. The drive is over."; endDrive = "Safety"; }

    // Downs.
    if (!endDrive && how !== "touchdown") {
      if (how === "ineligible") { g.los = spot; g.down += 1; }
      else {
        g.los = spot;
        if (spot >= g.firstDownAt) {
          g.firstDowns += 1; pts += 10; text += " FIRST DOWN!";
          g.down = 1; g.firstDownAt = Math.min(GOAL, spot + 10);
        } else g.down += 1;
      }
      if (g.down > 4) { text += " Turnover on downs. The drive is over."; endDrive = "Turnover on downs"; }
    }
    g.score += pts;
    addLog(text, pts);
    if (how === "touchdown") endDrive = "Touchdown";
    if (endDrive) return finish(endDrive);
    ui.status.textContent = text;
    setTimeout(() => { if (!g.over && g.phase === "result") { g.phase = "setup"; setupFormation(); g.thrown = false; render(); renderBoard(); } }, 1300);
    render(); renderBoard(); draw();
    return true;
  }

  function finish(result) {
    g.over = true;
    g.result = result;
    g.phase = "over";
    render(); renderBoard(); draw();
    ui.status.textContent = `Drive over (${result}). Final score: ${g.score} points.`;
    saveScore();
    return true;
  }

  // ---------- leaderboard ----------
  function saveScore() {
    const data = readStoredOffice();
    const hosted = typeof siteHosted === "function" && siteHosted();
    const me = hosted ? siteMe() : {};
    // Members and commissioners who can save go on the board; visitors (not signed in) can play but aren't ranked.
    if (hosted && (!["member", "commissioner"].includes(me.access) || !siteMayEditPage())) { ui.saveNote.textContent = "Sign in to the league site to put your scores on the leaderboard."; renderBoardList(); return; }
    let name = me.name || "";
    if (!name) name = (localStorage.getItem("nbnfl-arcade-name") || "").trim();
    if (!name) { name = (prompt("Name for the leaderboard:") || "").trim().slice(0, 40); if (name) localStorage.setItem("nbnfl-arcade-name", name); }
    if (!name || !data) { ui.saveNote.textContent = "Score not saved: no name for the leaderboard."; renderBoardList(); return; }
    const entry = { id: newRecordId("ef"), name: name.slice(0, 70), score: g.score, yards: g.yards, firstDowns: g.firstDowns, plays: g.plays,
      result: g.result, at: new Date().toISOString(), ...(me.teamId ? { teamId: String(me.teamId).toUpperCase() } : {}) };
    const list = [...(data.arcadeScores || []), entry].sort((a, b) => b.score - a.score || a.at.localeCompare(b.at)).slice(0, 10);
    const made = list.some((e) => e.id === entry.id);
    if (!made) { ui.saveNote.textContent = `${g.score} points didn't make the top 10.`; renderBoardList(); return; }
    data.arcadeScores = list;
    if (writeStoredOffice(data) === false || !(readStoredOffice()?.arcadeScores || []).some((e) => e.id === entry.id)) {
      ui.saveNote.textContent = "Your score couldn't be saved. Try again, and tell the commissioner if it keeps happening.";
      renderBoardList();
      return;
    }
    ui.saveNote.textContent = `You made the leaderboard: #${list.findIndex((e) => e.id === entry.id) + 1}!`;
    renderBoardList(entry.id);
  }
  function renderBoardList(highlight) {
    const data = readStoredOffice() || {};
    const list = (data.arcadeScores || []).slice(0, 10);
    const body = document.querySelector("#ef-leaders");
    if (!list.length) { body.innerHTML = '<tr><td colspan="5" class="empty-state">No scores yet. Be the first.</td></tr>'; return; }
    body.replaceChildren(...list.map((e, i) => {
      const tr = document.createElement("tr");
      if (e.id === highlight) tr.className = "is-new";
      const cell = (t, c) => { const td = document.createElement("td"); td.textContent = t; if (c) td.className = c; return td; };
      tr.append(cell(String(i + 1), "ef-rank"), cell(`${e.name}${e.teamId ? ` · ${e.teamId}` : ""}`), cell(String(e.score), "ef-pts"),
        cell(`${e.result || ""}${Number.isFinite(e.yards) ? ` · ${e.yards} yds` : ""}`, "ef-muted"),
        cell(new Date(e.at).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }), "ef-muted"));
      return tr;
    }));
  }

  // ---------- drawing ----------
  function resize() {
    const w = canvas.parentElement.clientWidth - 2;
    const px = Math.max(2.5, Math.min(18, Math.floor((w / W) * 100) / 100));
    S.pxPerYard = px;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(W * px * dpr); canvas.height = Math.round(H * px * dpr);
    canvas.style.width = `${W * px}px`; canvas.style.height = `${H * px}px`;
    ctx.setTransform(dpr * px, 0, 0, dpr * px, 0, 0);
    draw();
  }
  function draw() {
    if (!g) return;
    ctx.clearRect(0, 0, W, H);
    // Metal board look: green field with a slight sheen, end zones, yard lines and numbers.
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, "#2f7d3a"); grad.addColorStop(0.5, "#378a43"); grad.addColorStop(1, "#2c7536");
    ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#1f4fa0"; ctx.fillRect(0, 0, 10, H);
    ctx.fillStyle = "#a3262a"; ctx.fillRect(110, 0, 10, H);
    ctx.strokeStyle = "rgba(255,255,255,.75)"; ctx.lineWidth = 0.18;
    for (let x = 10; x <= 110; x += 5) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    ctx.fillStyle = "rgba(255,255,255,.7)";
    for (let x = 10; x < 110; x += 1) { ctx.fillRect(x - 0.05, 17.8, 0.1, 0.8); ctx.fillRect(x - 0.05, H - 18.6, 0.1, 0.8); }
    ctx.font = "bold 3px sans-serif"; ctx.textAlign = "center"; ctx.fillStyle = "rgba(255,255,255,.55)";
    for (let x = 20; x <= 100; x += 10) { const n = x - 10 <= 50 ? x - 10 : 110 - x; ctx.fillText(String(n), x, 6.5); ctx.fillText(String(n), x, H - 4); }
    ctx.save(); ctx.font = "bold 4px sans-serif"; ctx.fillStyle = "rgba(255,255,255,.35)";
    ctx.translate(5, H / 2); ctx.rotate(-Math.PI / 2); ctx.fillText("NBNFL", 0, 1.4); ctx.restore();
    ctx.save(); ctx.font = "bold 4px sans-serif"; ctx.fillStyle = "rgba(255,255,255,.35)";
    ctx.translate(115, H / 2); ctx.rotate(Math.PI / 2); ctx.fillText("CPU", 0, 1.4); ctx.restore();
    // Line of scrimmage and line to gain.
    if (!g.over) {
      ctx.strokeStyle = "#60a5fa"; ctx.lineWidth = 0.35; ctx.beginPath(); ctx.moveTo(g.los, 0); ctx.lineTo(g.los, H); ctx.stroke();
      if (g.firstDownAt < GOAL) { ctx.strokeStyle = "#facc15"; ctx.beginPath(); ctx.moveTo(g.firstDownAt, 0); ctx.lineTo(g.firstDownAt, H); ctx.stroke(); }
    }
    // Aim line.
    if (g.phase === "aim" && g.aim) {
      const qb = g.carrier;
      ctx.strokeStyle = "rgba(255,255,255,.85)"; ctx.setLineDash([0.8, 0.6]); ctx.lineWidth = 0.25;
      ctx.beginPath(); ctx.moveTo(qb.x, qb.y); ctx.lineTo(g.aim.x, g.aim.y); ctx.stroke(); ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(g.aim.x, g.aim.y, 0.9 + Math.hypot(g.aim.x - qb.x, g.aim.y - qb.y) * 0.07, 0, Math.PI * 2); ctx.stroke();
    }
    // Players: bases with a direction tick, numbers by role.
    for (const p of g.players) {
      const isC = p === g.carrier && g.phase !== "flight";
      ctx.save(); ctx.translate(p.x, p.y);
      ctx.fillStyle = "rgba(0,0,0,.28)"; ctx.beginPath(); ctx.ellipse(0.25, 0.3, R, R, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = p.side === "O" ? (p.eligible ? "#1d4ed8" : "#1e3a8a") : "#b91c1c";
      ctx.strokeStyle = isC ? "#facc15" : p === g.selected ? "#fff" : p.side === "O" ? "#93c5fd" : "#fca5a5";
      ctx.lineWidth = isC || p === g.selected ? 0.4 : 0.18;
      ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.rotate(p.phase === undefined ? p.heading : p.heading);
      ctx.fillStyle = "rgba(255,255,255,.9)"; ctx.beginPath(); ctx.moveTo(R + 0.55, 0); ctx.lineTo(R - 0.1, -0.45); ctx.lineTo(R - 0.1, 0.45); ctx.fill();
      ctx.restore();
      ctx.fillStyle = "#fff"; ctx.font = "bold 0.85px sans-serif"; ctx.textAlign = "center"; ctx.fillText(p.role, p.x, p.y + 0.3);
      if (isC) { ctx.fillStyle = "#7c3f12"; ctx.beginPath(); ctx.ellipse(p.x, p.y - R - 0.5, 0.55, 0.32, 0, 0, Math.PI * 2); ctx.fill(); }
    }
    // Set-direction handles in setup.
    if (g.phase === "setup") for (const p of g.players) if (p.side === "O") {
      const hx = p.x + Math.cos(p.set) * (R + 1.6), hy = p.y + Math.sin(p.set) * (R + 1.6);
      ctx.strokeStyle = "rgba(255,255,255,.5)"; ctx.lineWidth = 0.12;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(hx, hy); ctx.stroke();
      ctx.fillStyle = p === g.selected ? "#facc15" : "rgba(255,255,255,.8)"; ctx.beginPath(); ctx.arc(hx, hy, 0.5, 0, Math.PI * 2); ctx.fill();
    }
    // Ball in flight.
    if (g.flight && !g.flight.done) {
      const f = g.flight, u = f.t;
      const bx = f.sx + (f.tx - f.sx) * u, by = f.sy + (f.ty - f.sy) * u, h = Math.sin(Math.PI * u) * (1.5 + f.dist * 0.05);
      ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.beginPath(); ctx.ellipse(bx, by, 0.5, 0.3, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#8b4513"; ctx.beginPath(); ctx.ellipse(bx, by - h, 0.65 + h * 0.06, 0.4 + h * 0.04, 0, 0, Math.PI * 2); ctx.fill();
    }
    if (g.phase === "live") {
      ctx.fillStyle = "rgba(250,204,21,.9)"; ctx.font = "bold 1.6px sans-serif"; ctx.textAlign = "left";
      ctx.fillText("BZZZZZ…", 11, 2.2);
    }
  }

  // ---------- controls ----------
  const toYards = (ev) => {
    const r = canvas.getBoundingClientRect();
    const t = ev.touches?.[0] || ev.changedTouches?.[0] || ev;
    return { x: (t.clientX - r.left) / S.pxPerYard, y: (t.clientY - r.top) / S.pxPerYard };
  };
  function onDown(ev) {
    if (!g) return;
    const pt = toYards(ev);
    if (g.phase === "aim") { g.aim = pt; ev.preventDefault(); draw(); return; }
    if (g.phase !== "setup") return;
    // Grab a direction handle (sets the base's direction) or a player (moves him, within the formation rules).
    for (const p of g.players) {
      if (p.side !== "O") continue;
      const hx = p.x + Math.cos(p.set) * (R + 1.6), hy = p.y + Math.sin(p.set) * (R + 1.6);
      if (Math.hypot(pt.x - hx, pt.y - hy) < 1.1) { g.drag = { p, kind: "turn" }; g.selected = p; ev.preventDefault(); draw(); return; }
    }
    const hit = g.players.find((p) => p.side === "O" && Math.hypot(pt.x - p.x, pt.y - p.y) < R + 0.2);
    if (hit) { g.drag = { p: hit, kind: "move", ox: pt.x - hit.x, oy: pt.y - hit.y }; g.selected = hit; ev.preventDefault(); draw(); }
  }
  function onMove(ev) {
    if (!g) return;
    const pt = toYards(ev);
    if (g.phase === "aim" && g.aim) { g.aim = pt; ev.preventDefault(); draw(); return; }
    if (!g.drag) return;
    ev.preventDefault();
    const p = g.drag.p;
    if (g.drag.kind === "turn") { p.set = p.heading = Math.atan2(pt.y - p.y, pt.x - p.x); }
    else {
      const qb = g.players.find((q) => q.role === "QB");
      let x = pt.x - g.drag.ox, y = pt.y - g.drag.oy;
      if (p.lineman) x = g.los - R;                           // linemen stay on the line
      else if (p.role === "QB") { x = Math.max(g.los - 10, Math.min(g.los - R - 0.4, x)); y = Math.max(H / 2 - 1.2, Math.min(H / 2 + 1.2, y)); } // behind the center, within 10
      else x = Math.max(g.los - 12, Math.min(g.los - R - 1.2, x)); // backs and flankers off the line
      y = Math.max(R + 0.3, Math.min(H - R - 0.3, y));
      // Keep at least a base width from teammates.
      const clear = g.players.every((q) => q === p || q.side !== "O" || Math.hypot(q.x - x, q.y - y) >= 2 * R + 0.15);
      if (clear) { p.x = x; p.y = y; }
      if (p !== qb) fillRunnerChoices();
    }
    draw();
  }
  function onUp(ev) {
    if (!g) return;
    if (g.phase === "aim" && g.aim) { const a = g.aim; g.aim = null; throwBall(a.x, a.y); return; }
    g.drag = null;
  }
  canvas.addEventListener("mousedown", onDown); window.addEventListener("mousemove", onMove); window.addEventListener("mouseup", onUp);
  canvas.addEventListener("touchstart", onDown, { passive: false }); canvas.addEventListener("touchmove", onMove, { passive: false }); canvas.addEventListener("touchend", onUp);

  function render() {
    const togo = g.firstDownAt >= GOAL ? "Goal" : String(g.firstDownAt - g.los);
    ui.down.textContent = g.over ? `Drive over: ${g.result}` : `${["1st", "2nd", "3rd", "4th"][g.down - 1] || "4th"} & ${togo} at ${spotName(g.los)}`;
    ui.score.textContent = `${g.score} pts`;
  }
  function renderBoard() {
    const setup = g.phase === "setup" && !g.over;
    ui.run.disabled = !setup; ui.pass.disabled = !setup; ui.formation.disabled = !setup; ui.runner.disabled = !setup;
    ui.action.hidden = !(g.phase === "live" && g.call === "pass" && !g.thrown);
    if (setup) ui.status.textContent = "Set your players: drag a player to move him, drag the white dot to set his direction. Then call RUN (pick the runner) or PASS.";
    if (g.phase === "live" && g.call === "pass" && !g.thrown) ui.status.textContent = "Board on! Hit PAUSE & PASS before a defender touches your QB.";
    if (g.phase === "live" && g.call === "run") ui.status.textContent = "Board on! Your runner goes until he's touched, goes out, turns around or scores.";
  }

  ui.formation.addEventListener("change", () => { if (g.phase === "setup") { setupFormation(); draw(); } });
  ui.run.addEventListener("click", () => snap("run"));
  ui.pass.addEventListener("click", () => snap("pass"));
  ui.action.addEventListener("click", pauseToPass);
  ui.newGame.addEventListener("click", () => { cancelAnimationFrame(raf); newGame(); });
  window.addEventListener("keydown", (e) => { if (e.code === "Space" && g?.phase === "live" && g.call === "pass" && !g.thrown) { e.preventDefault(); pauseToPass(); } });
  window.addEventListener("resize", resize);
  if (typeof ResizeObserver === "function") { let lastW = 0; new ResizeObserver(() => { const w = canvas.parentElement.clientWidth; if (w !== lastW) { lastW = w; resize(); } }).observe(canvas.parentElement); }
  window.addEventListener("storage", (e) => { if (e.key === officeStorageKey) renderBoardList(); });
  newGame();
  resize();
  renderBoardList();
  return { get state() { return g; }, snap, throwBall, pauseToPass, newGame };
})();

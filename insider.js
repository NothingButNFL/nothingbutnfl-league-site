// Insider Wire (Overview): breaking-news style posts written automatically from the Transaction Log, in the voice of
// two made-up league insiders. Nothing is sent anywhere: each post is built in the browser from the transaction's
// type, teams, player and details, and the wording is picked from a set of templates (the same transaction always
// gets the same post). Uses teams.js / league-core.js globals.

const insiderReporters = [
  { id: "insider", name: "NBNFL Insider", handle: "@NBNFL_Insider", initials: "NI", color: "#e5322d" },
  { id: "sources", name: "Huddle Sources", handle: "@HuddleSources", initials: "HS", color: "#1f6fc5" }
];

// Small, stable hash so a transaction always gets the same reporter and wording.
function insiderHash(text) {
  let h = 2166136261;
  for (const ch of String(text)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
const insiderPick = (list, seed, salt = 0) => list[(seed + salt * 7919) % list.length];

const insiderNickname = (teamId) => {
  if (teamId === freeAgentTeamId) return "free agency";
  const name = teamName(teamId) || teamId;
  return name.split(" ").pop();
};
const insiderTag = (teamId) => teamId === freeAgentTeamId ? "" : `#${insiderNickname(teamId)}`;
const insiderThe = (teamId) => `The ${insiderTag(teamId)}`;

// $84,000,000 -> $84M · $1,255,000 -> $1.255M · $450,000 -> $450K
function insiderMoney(amount) {
  if (!Number.isFinite(amount)) return "";
  if (amount >= 1e6) return `$${String(Number((amount / 1e6).toFixed(amount % 1e5 ? 3 : 1))).replace(/\.0$/, "")}M`;
  if (amount >= 1e3) return `$${Math.round(amount / 1e3)}K`;
  return `$${amount}`;
}
// "M"/"K" only as a unit on its own ("$1.5M", "$450 K"), not the first letter of the next word ("$1,075,000 minimum").
const insiderDollars = (text) => [...String(text).matchAll(/\$\s?([\d,]+(?:\.\d+)?)\s*(?:([MK])(?![a-z]))?/gi)]
  .map(([, n, unit]) => Number(n.replace(/,/g, "")) * (unit?.toUpperCase() === "M" ? 1e6 : unit?.toUpperCase() === "K" ? 1e3 : 1));
const insiderPlain = (text) => String(text || "").replace(/\*\*/g, "").replace(/^[•\-]\s*/gm, "").replace(/\s+/g, " ").trim();

// Reads length / value / bonus / guarantees out of a signing or extension's details text.
function insiderContract(details) {
  const text = insiderPlain(details);
  const years = Number(text.match(/(\d+)[\s-]*years?/i)?.[1]) || null;
  const money = insiderDollars(text);
  const after = (word) => {
    const m = text.match(new RegExp(`\\$\\s?([\\d,]+(?:\\.\\d+)?)\\s*(?:([MK])(?![a-z]))?\\s*(?:in\\s+)?(?:total\\s+)?${word}`, "i"));
    return m ? Number(m[1].replace(/,/g, "")) * (m[2]?.toUpperCase() === "M" ? 1e6 : m[2]?.toUpperCase() === "K" ? 1e3 : 1) : null;
  };
  return {
    years,
    total: money[0] ?? null,
    bonus: after("signing bonus"),
    guaranteed: after("(?:total\\s+)?guarantee(?:s|d)"),
    minimum: /minimum/i.test(text),
    vmb: /veteran minimum benefit/i.test(text)
  };
}
// "WR Malik McClain" -> { pos: "WR", name: "Malik McClain" }; also finds the position in a signing announcement.
function insiderPlayer(entry) {
  const text = insiderPlain(entry.details);
  const name = entry.player || "";
  const pos = name && text.match(new RegExp(`\\b([A-Z]{1,4})\\s+${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`))?.[1];
  return { name, pos: pos && !/^(NFL|THE|AND)$/.test(pos) ? pos : "" };
}
const insiderWho = ({ pos, name }) => [pos, name].filter(Boolean).join(" ") || "a player";

// "2027 4th (PIT)" -> "a 2027 4th-round pick" · "WR Malik McClain" stays as is
function insiderAsset(item) {
  const pick = String(item).match(/^(\d{4})\s+(\d+(?:st|nd|rd|th))(?:\s*round)?\b/i);
  if (pick) return `a ${pick[1]} ${pick[2].toLowerCase()}-round pick`;
  return String(item).replace(/\s*\([A-Z]{2,3}\)\s*$/, "");
}
const insiderList = (items) => items.length <= 1 ? (items[0] || "future considerations")
  : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

// Two voices, so the two insiders don't read alike:
//   "insider" (NBNFL Insider): plain and to the point. Full team names, no hashtags, the facts first and the money
//     second, "sources tell NBNFL" / "per sources". Short, matter-of-fact closers.
//   "sources" (Huddle Sources): conversational. Team hashtags, "per me" / "sources say", a "The terms:" breakdown
//     of the money, and a line of context or a take at the end.
const insiderFull = (teamId) => (teamId === freeAgentTeamId ? "free agency" : teamName(teamId) || teamId);
const insiderCap = (text) => (text ? `${text[0].toUpperCase()}${text.slice(1)}` : text);
const insiderTidy = (text) => text.replace(/\s+/g, " ").replace(/\s+([.,])/g, "$1").trim();

function insiderTradeText(entry, seed, voice = "insider") {
  const sides = (entry.sides || []).filter((s) => s.teamId !== freeAgentTeamId);
  if (sides.length < 2) {
    const rest = insiderPlain(entry.details).replace(/^trade\s*\d*:?\s*/i, "");
    return voice === "sources" ? `Trade: ${rest} Per me.` : `Trade: ${rest} Sources tell NBNFL.`;
  }
  const players = (side) => side.items.filter((i) => !/^\d{4}\s+\d+(st|nd|rd|th)/i.test(i));
  if (sides.length === 2) {
    // Lead with the team getting the player(s).
    const [a, b] = players(sides[1]).length >= players(sides[0]).length ? [sides[0], sides[1]] : [sides[1], sides[0]];
    const gets = insiderList(b.items.map(insiderAsset));
    const gives = insiderList(a.items.map(insiderAsset));
    if (voice === "sources") return insiderTidy(insiderPick([
      `The ${insiderTag(a.teamId)} are trading for ${gets}, per me. The ${insiderTag(b.teamId)} get ${gives} in return. ${insiderPick(["A big swing.", "Aggressive move.", "They wanted him badly."], seed, 1)}`,
      `Sources say the ${insiderTag(b.teamId)} have agreed to send ${gets} to the ${insiderTag(a.teamId)}. The return: ${gives}. ${insiderPick(["This one came together fast.", "Talks heated up this week.", "Done, pending paperwork."], seed, 1)}`,
      `Trade: ${gets} to the ${insiderTag(a.teamId)}. ${insiderCap(gives)} to the ${insiderTag(b.teamId)}. Per me. ${insiderPick(["#" + insiderNickname(a.teamId) + " go all in.", "A fresh start.", "Wow."], seed, 2)}`
    ], seed));
    return insiderTidy(insiderPick([
      `Trade: The ${insiderFull(b.teamId)} are trading ${gets} to the ${insiderFull(a.teamId)} for ${gives}, sources tell NBNFL.`,
      `The ${insiderFull(a.teamId)} are acquiring ${gets} from the ${insiderFull(b.teamId)}, per sources. ${insiderCap(gives)} goes back to the ${insiderFull(b.teamId)}.`,
      `${insiderCap(gets)} is being traded to the ${insiderFull(a.teamId)}, sources tell NBNFL. The ${insiderFull(b.teamId)} receive ${gives}.`
    ], seed));
  }
  const lines = sides.map((s) => voice === "sources" ? `${insiderTag(s.teamId)} send ${insiderList(s.items.map(insiderAsset))}` : `the ${insiderFull(s.teamId)} send ${insiderList(s.items.map(insiderAsset))}`);
  return voice === "sources"
    ? `Three-team trade, per me: ${lines.join("; ")}. ${insiderPick(["A lot of moving parts.", "Took a while to line up."], seed)}`
    : `Three-team trade: ${insiderCap(lines.join("; "))}, sources tell NBNFL.`;
}

function insiderSigningText(entry, seed, voice = "insider") {
  const team = entry.teams.find((t) => t !== freeAgentTeamId) || entry.teams[0];
  const who = insiderWho(insiderPlayer(entry));
  const ps = insiderPracticeSquadText(entry, team, who, seed, voice);
  if (ps) return ps;
  const c = insiderContract(entry.details);
  const deal = [c.years ? `${c.years}-year` : "", c.total ? insiderMoney(c.total) : ""].filter(Boolean).join(", ");
  const kind = c.vmb ? " veteran minimum benefit" : c.minimum ? " minimum" : "";
  const gtd = c.guaranteed ? `${insiderMoney(c.guaranteed)} guaranteed` : "";
  const bonus = c.bonus ? `${insiderMoney(c.bonus)} signing bonus` : "";
  if (voice === "sources") {
    const terms = [deal, bonus, gtd].filter(Boolean).join(", ");
    return insiderTidy(insiderPick([
      `The ${insiderTag(team)} are signing ${who}, per me.${terms ? ` The terms: ${terms}.` : ""} ${insiderPick(["A nice add.", "Filling a need.", "Good get."], seed, 1)}`,
      `Sources say ${who} is headed to the ${insiderTag(team)}${deal ? ` on a ${deal}${kind} deal` : ""}.${gtd ? ` ${insiderCap(gtd)}.` : ""} ${c.total >= 40e6 ? "Big money." : insiderPick(["He had other interest.", "Quick decision."], seed, 2)}`,
      `#${insiderNickname(team)} land ${who}.${terms ? ` The terms: ${terms}.` : ""} Per me.`
    ], seed));
  }
  return insiderTidy(insiderPick([
    `${insiderCap(who)} is signing a ${deal || "new"}${kind} deal with the ${insiderFull(team)}, sources tell NBNFL.${gtd ? ` Deal includes ${gtd}.` : ""}`,
    `The ${insiderFull(team)} are signing ${who}${deal ? ` to a ${deal}${kind} deal` : ""}, per sources.${bonus ? ` ${insiderCap(bonus)}.` : ""}`,
    `${insiderCap(who)} has agreed to terms with the ${insiderFull(team)}${deal ? ` on a ${deal}${kind} contract` : ""}, per sources.${gtd ? ` ${insiderCap(gtd)}.` : ""}${c.total >= 40e6 ? " Big payday." : ""}`
  ], seed));
}

// Practice squad moves: a free agent signed to a practice squad, a practice squad player promoted to his team's active
// roster, or one signed off another team's practice squad. Returns "" for any other signing.
function insiderPracticeSquadText(entry, team, who, seed, voice) {
  const text = insiderPlain(entry.details);
  const R = voice === "sources";
  const name = R ? `the ${insiderTag(team)}` : `the ${insiderFull(team)}`;
  const weekly = text.match(/\$\s?([\d,]+) a week/i);
  const pay = weekly ? `${insiderMoney(Number(weekly[1].replace(/,/g, "")))} a week` : "";
  const poached = text.match(/off the (.+?) practice squad/i);
  if (poached) {
    const from = nflTeams.find((t) => t.name.toLowerCase() === poached[1].trim().toLowerCase())?.id;
    const fromName = from ? (R ? `the ${insiderTag(from)}` : `the ${insiderFull(from)}`) : "another team";
    const to = entry.teams.find((t) => t !== from && t !== freeAgentTeamId) || team;
    const name = R ? `the ${insiderTag(to)}` : `the ${insiderFull(to)}`;
    return insiderTidy(R
      ? insiderPick([`${insiderCap(name)} are signing ${who} off the practice squad of ${fromName}, per me. Straight to the 53.`, `Sources say ${who} is leaving ${fromName}' practice squad for the active roster of ${name}.`], seed)
      : insiderPick([`${insiderCap(name)} are signing ${who} off the practice squad of ${fromName} to their active roster, sources tell NBNFL.`, `${insiderCap(who)} is signing with ${name} off the practice squad of ${fromName}, per sources.`], seed));
  }
  if (/from (the|their) practice squad to the active roster/i.test(text)) return insiderTidy(R
    ? insiderPick([`${insiderCap(name)} are promoting ${who} from the practice squad to the 53, per me. ${insiderPick(["Earned it.", "Next man up."], seed, 1)}`, `Sources say ${who} is getting the call-up to the active roster of ${name}.`], seed)
    : insiderPick([`${insiderCap(name)} are signing ${who} from their practice squad to the active roster, sources tell NBNFL.`, `${insiderCap(who)} is being promoted to the active roster of ${name}, per sources.`], seed));
  if (/practice squad/i.test(text)) return insiderTidy(R
    ? insiderPick([`${insiderCap(name)} are signing ${who} to the practice squad, per me.${pay ? ` ${insiderCap(pay)}.` : ""}`, `#${insiderNickname(team)} add ${who} to the practice squad.${pay ? ` ${insiderCap(pay)}.` : ""} Per me.`], seed)
    : insiderPick([`${insiderCap(name)} are signing ${who} to their practice squad, sources tell NBNFL.${pay ? ` He'll make ${pay}.` : ""}`, `${insiderCap(who)} is signing with the practice squad of ${name}, per sources.`], seed));
  return "";
}

function insiderExtensionText(entry, seed, voice = "insider") {
  const team = entry.teams[0];
  const who = insiderWho(insiderPlayer(entry));
  const c = insiderContract(entry.details);
  const deal = [c.years ? `${c.years}-year` : "", c.total ? insiderMoney(c.total) : ""].filter(Boolean).join(", ");
  const gtd = c.guaranteed ? `${insiderMoney(c.guaranteed)} guaranteed` : "";
  const aav = c.years && c.total ? insiderMoney(Math.round(c.total / c.years)) : "";
  if (voice === "sources") return insiderTidy(insiderPick([
    `The ${insiderTag(team)} are locking up ${who}, per me.${deal ? ` The terms: ${[deal, gtd].filter(Boolean).join(", ")}.` : ""}${aav ? ` That's ${aav} a year.` : ""} ${insiderPick(["He bet on himself and won.", "A cornerstone piece.", "Long overdue."], seed, 1)}`,
    `Sources say ${who} and the ${insiderTag(team)} have a deal on an extension${deal ? `: ${deal}` : ""}.${gtd ? ` ${insiderCap(gtd)}.` : ""} ${insiderPick(["Not going anywhere.", "Huge day for him."], seed, 2)}`,
    `#${insiderNickname(team)} extend ${who}.${deal ? ` The terms: ${[deal, gtd].filter(Boolean).join(", ")}.` : ""} Per me.`
  ], seed));
  return insiderTidy(insiderPick([
    `The ${insiderFull(team)} and ${who} have agreed to a ${deal || "contract"} extension, sources tell NBNFL.${gtd ? ` It includes ${gtd}.` : ""}`,
    `${insiderCap(who)} is signing a ${deal || "new"} extension with the ${insiderFull(team)}, per sources.${aav ? ` It averages ${aav} per year.` : ""}`,
    `Extension: ${insiderCap(who)} and the ${insiderFull(team)}, ${deal || "terms agreed"}${gtd ? `, ${gtd}` : ""}, per sources.`
  ], seed));
}
const big = (c) => c.total >= 40e6;

function insiderReleaseText(entry, seed, voice = "insider") {
  const team = entry.teams[0];
  const who = insiderWho(insiderPlayer(entry));
  const R = voice === "sources";
  const name = R ? `the ${insiderTag(team)}` : `the ${insiderFull(team)}`;
  if (/signed to the practice squad/i.test(entry.details)) return insiderTidy(R
    ? insiderPick([`${insiderCap(name)} are releasing ${who} and bringing him back on the practice squad, per me.`, `Sources say ${who} stays with ${name}, just on the practice squad now.`], seed)
    : insiderPick([`${insiderCap(name)} are releasing ${who} and re-signing him to the practice squad, per sources.`, `${insiderCap(who)} is moving to the practice squad of ${name}, sources tell NBNFL.`], seed));
  if (/placed on waivers \(to the practice squad/i.test(entry.details)) return insiderTidy(R
    ? `${insiderCap(name)} are waiving ${who}, per me, hoping he clears so they can bring him back on the practice squad.`
    : `${insiderCap(name)} are waiving ${who} with the plan to re-sign him to the practice squad, per sources.`);
  if (/placed on waivers/i.test(entry.details)) return insiderTidy(R
    ? insiderPick([`${insiderCap(name)} are waiving ${who}, per me. He's on the wire for 24 hours.`, `Sources say ${name} have waived ${who}. Someone may take a shot.`], seed)
    : insiderPick([`${insiderCap(name)} are waiving ${who}, sources tell NBNFL.`, `${insiderCap(who)} has been waived by ${name}, per sources.`], seed));
  const dead = insiderDollars(entry.details)[0];
  const deadText = dead ? `${insiderMoney(dead)} in dead cap` : "";
  return insiderTidy(R
    ? insiderPick([
      `${insiderCap(name)} are releasing ${who}, per me.${deadText ? ` They'll eat ${deadText}.` : ""} ${insiderPick(["He'll have suitors.", "Surprising timing.", "A tough call."], seed, 1)}`,
      `Sources say ${name} have cut ${who}.${deadText ? ` ${insiderCap(deadText)} on the books.` : ""} Expect interest.`
    ], seed)
    : insiderPick([
      `${insiderCap(name)} are releasing ${who}, sources tell NBNFL.${deadText ? ` The move leaves ${deadText}.` : ""}`,
      `${insiderCap(who)} has been released by ${name}, per sources.${deadText ? ` ${insiderCap(deadText)}.` : ""} He's a free agent.`
    ], seed));
}

function insiderWaiverText(entry, seed, voice = "insider") {
  const team = entry.teams[0];
  const who = insiderWho(insiderPlayer(entry));
  const R = voice === "sources";
  const name = R ? `the ${insiderTag(team)}` : `the ${insiderFull(team)}`;
  if (/cleared waivers and signed to the .* practice squad/i.test(entry.details)) return insiderTidy(R
    ? `${insiderCap(who)} went unclaimed and is back with ${name} on the practice squad, per me.`
    : `${insiderCap(who)} cleared waivers and is signing to the practice squad of ${name}, per sources.`);
  if (/cleared waivers/i.test(entry.details)) return insiderTidy(R
    ? insiderPick([`No takers. ${insiderCap(who)} cleared waivers and is a free agent, per me.`, `Sources say ${who} went unclaimed. Open market now.`], seed)
    : insiderPick([`${insiderCap(who)} has cleared waivers and is now a free agent, per sources.`, `${insiderCap(who)} cleared waivers, sources tell NBNFL.`], seed));
  return insiderTidy(R
    ? insiderPick([`${insiderCap(name)} claimed ${who} off waivers, per me. ${insiderPick(["Low-risk add.", "Worth a look."], seed, 1)}`, `Sources say ${who} is headed to ${name} on a waiver claim.`], seed)
    : insiderPick([`${insiderCap(name)} have claimed ${who} off waivers, sources tell NBNFL.`, `${insiderCap(who)} was awarded to ${name} on waivers, per sources.`], seed));
}

function insiderRestructureText(entry, seed, voice = "insider") {
  const team = entry.teams[0];
  const who = insiderWho(insiderPlayer(entry));
  const text = insiderPlain(entry.details);
  const [converted] = insiderDollars(text);
  const space = text.match(/creating\s+\$\s?([\d,]+)/i);
  const room = space ? insiderMoney(Number(space[1].replace(/,/g, ""))) : "";
  if (voice === "sources") return insiderTidy(insiderPick([
    `The ${insiderTag(team)} restructured ${who}, per me${converted ? `, turning ${insiderMoney(converted)} into a signing bonus` : ""}.${room ? ` That frees up ${room}.` : ""} ${insiderPick(["Keep an eye on what's next.", "Setting up another move?"], seed, 1)}`,
    `Sources say ${who} agreed to a restructure with the ${insiderTag(team)}.${room ? ` The result: ${room} in cap space.` : ""}`
  ], seed));
  return insiderTidy(insiderPick([
    `The ${insiderFull(team)} have restructured the contract of ${who}, sources tell NBNFL${converted ? `, converting ${insiderMoney(converted)} into a signing bonus` : ""}.${room ? ` The move creates ${room} in cap space.` : ""}`,
    `${insiderCap(who)} has restructured his deal with the ${insiderFull(team)}, per sources.${room ? ` It clears ${room} in cap space.` : ""}`
  ], seed));
}

function insiderPostFor(entry, builtins = insiderReporters) {
  const seed = insiderHash(entry.id);
  const reporter = builtins[seed % builtins.length];
  const voice = reporter.id === "sources" ? "sources" : "insider";
  const text = entry.type === "trade" ? insiderTradeText(entry, seed, voice)
    : entry.type === "signing" ? insiderSigningText(entry, seed, voice)
    : entry.type === "extension" ? insiderExtensionText(entry, seed, voice)
    : entry.type === "release" ? insiderReleaseText(entry, seed, voice)
    : entry.type === "waiver" ? insiderWaiverText(entry, seed, voice)
    : entry.type === "restructure" ? insiderRestructureText(entry, seed, voice)
    : `Roster note${entry.teams[0] ? ` from the ${insiderTag(entry.teams[0])}` : ""}: ${entry.player ? `${entry.player} — ` : ""}${insiderPlain(entry.details)}`;
  return { id: entry.id, reporter, text, date: entry.date, createdAt: entry.createdAt, teams: entry.teams.filter((t) => t !== freeAgentTeamId), type: entry.type };
}

// One report for several moves made together (Waive / release several): "The Chiefs are waiving A and B and
// releasing C, sources tell NBNFL." Other kinds of moves are listed one after another.
function insiderBatchPostFor(entries, builtins = insiderReporters) {
  const first = entries[0];
  const seed = insiderHash(first.id);
  const reporter = builtins[seed % builtins.length];
  const R = reporter.id === "sources";
  const team = first.teams.find((t) => t !== freeAgentTeamId) || first.teams[0];
  const name = R ? `the ${insiderTag(team)}` : `the ${insiderFull(team)}`;
  let text;
  if (entries.every((e) => e.type === "release")) {
    const who = (e) => insiderWho(insiderPlayer(e));
    const waived = entries.filter((e) => /placed on waivers/i.test(e.details)).map(who);
    const released = entries.filter((e) => !/placed on waivers/i.test(e.details)).map(who);
    const parts = [waived.length ? `waiving ${insiderList(waived)}` : "", released.length ? `releasing ${insiderList(released)}` : ""].filter(Boolean).join(" and ");
    text = R
      ? insiderPick([`${insiderCap(name)} are ${parts}, per me. ${insiderPick(["Roster shake-up.", "Clearing space.", "Changes coming."], seed, 1)}`,
        `Sources say ${name} are ${parts}.`], seed)
      : insiderPick([`${insiderCap(name)} are ${parts}, sources tell NBNFL.`, `Roster moves: ${insiderCap(name)} are ${parts}, per sources.`], seed);
  } else {
    text = entries.map((e) => insiderPostFor(e, [reporter]).text).join(" ");
  }
  return { id: first.id, reporter, text: insiderTidy(text), date: first.date, createdAt: first.createdAt,
    teams: [...new Set(entries.flatMap((e) => e.teams).filter((t) => t !== freeAgentTeamId))], type: first.type };
}

// The newest reports are the moves most recently added to the Transaction Log (entries are appended as they're
// recorded), not the latest dates: a move made today should lead even if the log already has later-dated entries
// (the sample league's season runs into December).
function insiderPosts(data, limit = 4) {
  // Automatic posts in Transaction Log order (newest recorded first) and the league's own posts, merged by when they
  // were made. Log entries without a creation time (e.g. imported ones) count as older than any written post.
  const builtins = insiderBuiltinReporters(data);
  // Moves made together (a shared batch id, e.g. Waive / release several) make one report.
  const units = [];
  const byBatch = new Map();
  (data.transactions || []).forEach((entry, index) => {
    const unit = entry.batch && byBatch.get(entry.batch);
    if (unit) { unit.entries.push(entry); unit.index = index; return; }
    const fresh = { entries: [entry], index };
    if (entry.batch) byBatch.set(entry.batch, fresh);
    units.push(fresh);
  });
  const auto = units.sort((a, b) => b.index - a.index).slice(0, limit)
    .map(({ entries }, order) => {
      const entry = entries[0];
      // A creation time in the future (e.g. the sample league's made-up dates) can't be compared, so it counts as older.
      const t = Date.parse(entry.createdAt || "");
      return { post: entries.length > 1 ? insiderBatchPostFor(entries, builtins) : insiderPostFor(entry, builtins),
        time: Number.isFinite(t) && t <= Date.now() + 60000 ? t : -Infinity, order };
    });
  const reporters = insiderAllReporters(data);
  const custom = (data.insiderPosts || []).map((p) => ({
    post: { id: p.id, custom: true, reporter: reporters.find((r) => r.id === p.reporterId) || { id: "?", name: "League reporter", handle: "@NBNFL", initials: "NB", color: "#6b7f99" },
      text: p.text, date: p.date, createdAt: p.createdAt, teams: p.teams, type: "custom" },
    time: Date.parse(p.createdAt) || 0, order: -1 }));
  return [...custom, ...auto].sort((a, b) => b.time - a.time || a.order - b.order).slice(0, limit).map(({ post }) => post);
}

// Built-in reporters plus the league's own.
// The two automatic-report insiders, with any admin edits (News › Manage Reporters) applied.
function insiderBuiltinReporters(data) {
  const edits = data?.insiderBuiltinEdits || {};
  return insiderReporters.map((r) => {
    const e = edits[r.id];
    return e ? { ...r, ...e, initials: insiderInitials(e.name), edited: true } : r;
  });
}

function insiderAllReporters(data) {
  return [...insiderBuiltinReporters(data), ...(data.insiderReporters || []).map((r) => ({ ...r, initials: insiderInitials(r.name), custom: true }))];
}
const insiderInitials = (name) => String(name).trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || "").join("") || "?";

function insiderWhen(post) {
  const [y, m, d] = post.date.split("-").map(Number);
  const day = new Date(y, m - 1, d);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const days = Math.round((today - day) / 86400000);
  if (days === 0) return "Today";
  if (days === 1) return "1d";
  if (days > 1 && days < 7) return `${days}d`;
  return day.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(day.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}) });
}

function renderInsiderWire() {
  const list = document.querySelector("#insider-list");
  if (!list) return;
  let data = emptyOfficeData();
  try { data = readStoredOffice() || data; } catch { /* show the empty state */ }
  const posts = insiderPosts(data, Number(list.dataset.limit) || 4); // Overview shows 4; News › Insider Wire shows more
  if (!posts.length) {
    const empty = document.createElement("p");
    empty.className = "recent-empty";
    empty.textContent = "Quiet out there. Trades, signings, extensions, restructures and releases get reported here as soon as they hit the Transaction Log, along with posts written by the league.";
    list.replaceChildren(empty);
    return;
  }
  list.replaceChildren(...posts.map((post) => {
    const card = document.createElement("article");
    card.className = `insider-post txn-${post.type}`;
    const head = document.createElement("div");
    head.className = "insider-head";
    const avatar = document.createElement("span");
    avatar.className = "insider-avatar";
    avatar.style.background = post.reporter.color;
    if (post.reporter.photo) {
      const img = document.createElement("img");
      img.src = post.reporter.photo;
      img.alt = "";
      img.addEventListener("error", () => { img.remove(); avatar.textContent = post.reporter.initials; }, { once: true });
      avatar.append(img);
    } else avatar.textContent = post.reporter.initials;
    avatar.setAttribute("aria-hidden", "true");
    const who = document.createElement("div");
    who.className = "insider-who";
    const name = document.createElement("strong");
    name.textContent = post.reporter.name;
    const check = document.createElement("span");
    check.className = "insider-check";
    check.setAttribute("aria-label", "League account");
    check.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" focusable="false"><path fill="currentColor" d="M22.5 12.5c0-1.6-.9-3-2.2-3.7.2-.4.2-.9.2-1.3 0-2.2-1.8-4-4-4-.5 0-.9.1-1.3.2C14.5 2.4 13.2 1.5 11.6 1.5S8.7 2.4 8 3.7c-.4-.1-.9-.2-1.3-.2-2.2 0-4 1.8-4 4 0 .5.1.9.2 1.3C1.6 9.5.7 10.9.7 12.5s.9 3 2.2 3.7c-.1.4-.2.9-.2 1.3 0 2.2 1.8 4 4 4 .5 0 .9-.1 1.3-.2.7 1.3 2 2.2 3.6 2.2s3-.9 3.6-2.2c.4.1.9.2 1.3.2 2.2 0 4-1.8 4-4 0-.5-.1-.9-.2-1.3 1.3-.7 2.2-2.1 2.2-3.7zm-12.2 4.4-4-4 1.4-1.4 2.6 2.6 5.8-5.8 1.4 1.4-7.2 7.2z"/></svg>';
    name.append(check);
    const handle = document.createElement("span");
    handle.className = "insider-handle";
    handle.textContent = `${post.reporter.handle} · ${insiderWhen(post)}`;
    who.append(name, handle);
    head.append(avatar, who);
    const text = document.createElement("p");
    text.className = "insider-text";
    // Hashtags in the accent color; player names link to their profiles.
    for (const part of post.text.split(/(#[A-Za-z0-9]+)/)) {
      if (/^#[A-Za-z0-9]+$/.test(part)) { const tag = document.createElement("span"); tag.className = "insider-tag"; tag.textContent = part; text.append(tag); }
      else text.append(...playerLinkNodes(data, part, post.teams || []));
    }
    const foot = document.createElement("div");
    foot.className = "insider-foot";
    const teams = document.createElement("span");
    teams.className = "insider-teams";
    for (const id of post.teams) {
      const link = document.createElement("a");
      link.href = `team.html?team=${encodeURIComponent(id)}`;
      link.title = teamName(id);
      link.append(typeof overviewLogo === "function" ? overviewLogo(id) : id);
      teams.append(link);
    }
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "workspace-button insider-copy";
    copy.textContent = "Copy";
    copy.setAttribute("aria-label", `Copy this ${post.reporter.name} post`);
    copy.addEventListener("click", async () => {
      const ok = await copyText(`${post.reporter.name} (${post.reporter.handle}): ${post.text}`);
      copy.textContent = ok ? "Copied ✓" : "Couldn't copy";
      setTimeout(() => { copy.textContent = "Copy"; }, 1600);
    });
    const tools = document.createElement("span");
    tools.className = "insider-tools";
    tools.append(copy);
    if (post.custom) {
      const del = document.createElement("button");
      del.type = "button";
      del.className = "workspace-button insider-copy";
      del.textContent = "Delete";
      del.dataset.deletePost = post.id;
      del.setAttribute("aria-label", `Delete this ${post.reporter.name} post`);
      tools.append(del);
    }
    foot.append(teams, tools);
    card.append(head, text, foot);
    return card;
  }));
}

// ---- Writing posts and managing the league's own reporters ----
function insiderSaveData(mutate, message) {
  const status = document.querySelector("#insider-status");
  let data;
  try { data = readStoredOffice() || emptyOfficeData(); } catch (error) { status.textContent = "Saved league data couldn't be read, so nothing was saved."; return false; }
  mutate(data);
  try { writeStoredOffice(data); } catch (error) { status.textContent = `Couldn't save: ${error.message}.`; return false; }
  status.textContent = message;
  renderInsiderWire();
  renderInsiderComposer(data);
  return true;
}

function renderInsiderComposer(data) {
  const form = document.querySelector("#insider-compose");
  if (!form) return;
  const select = form.elements.reporter;
  const keep = select.value;
  // Reporters the commissioner locked (data.insiderLocked) can't be posted as; commissioners still see them, marked.
  const locked = new Set(data.insiderLocked || []);
  const commish = typeof siteIsCommissioner === "function" && siteIsCommissioner();
  select.replaceChildren(...insiderAllReporters(data).filter((r) => commish || !locked.has(r.id))
    .map((r) => new Option(`${r.name} (${r.handle})${locked.has(r.id) ? " · locked" : ""}`, r.id)), new Option("+ New reporter…", "__new"));
  select.value = [...select.options].some((o) => o.value === keep) ? keep : select.options[0].value;
  for (const name of ["team1", "team2"]) {
    const t = form.elements[name];
    const was = t.value;
    if (t.options.length !== nflTeams.length + 1) t.replaceChildren(new Option("No team", ""), ...nflTeams.map(({ id, name: n }) => new Option(n, id)));
    t.value = was;
  }
  document.querySelector("#insider-new-reporter").hidden = select.value !== "__new";
}

function insiderAvatarEl(reporter) {
  const avatar = document.createElement("span");
  avatar.className = "insider-avatar";
  avatar.style.background = reporter.color;
  if (reporter.photo) { const img = document.createElement("img"); img.src = reporter.photo; img.alt = ""; avatar.append(img); }
  else avatar.textContent = reporter.initials;
  return avatar;
}

// Shrinks an uploaded picture to a 128px square (cropped to the center) so it fits in browser storage.
function insiderResizePhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("couldn't read the picture"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("that file isn't a picture the browser can open"));
      img.onload = () => {
        const size = 128, side = Math.min(img.width, img.height);
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = size;
        canvas.getContext("2d").drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
        resolve(canvas.toDataURL("image/jpeg", 0.85));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

(function setupInsiderComposer() {
  const form = document.querySelector("#insider-compose");
  const toggle = document.querySelector("#insider-compose-toggle");
  if (!form || !toggle) return;
  // Only commissioners write Insider Wire posts; members post on NBNFL Twitter and in News (rankings, mock drafts,
  // independent media).
  if (!(typeof siteIsCommissioner === "function" && siteIsCommissioner())) { toggle.remove(); form.remove(); return; }
  let pendingPhoto = "";
  const status = document.querySelector("#insider-status");
  const preview = document.querySelector("#insider-avatar-preview");
  const showPreview = () => {
    const name = form.elements.rName.value.trim() || "New Reporter";
    preview.replaceChildren(insiderAvatarEl({ name, initials: insiderInitials(name), color: form.elements.rColor.value, photo: pendingPhoto || (form.elements.rPhotoUrl.value.startsWith("https://") ? form.elements.rPhotoUrl.value : "") }));
  };
  const open = (yes) => {
    form.hidden = !yes;
    toggle.setAttribute("aria-expanded", String(yes));
    if (yes) { let data = emptyOfficeData(); try { data = readStoredOffice() || data; } catch { /* empty */ } renderInsiderComposer(data); showPreview(); form.elements.text.focus(); }
  };
  toggle.addEventListener("click", () => open(form.hidden));
  document.querySelector("#insider-cancel").addEventListener("click", () => { form.reset(); pendingPhoto = ""; status.textContent = ""; open(false); });
  form.elements.reporter.addEventListener("change", () => { document.querySelector("#insider-new-reporter").hidden = form.elements.reporter.value !== "__new"; showPreview(); });
  for (const name of ["rName", "rColor", "rPhotoUrl"]) form.elements[name].addEventListener("input", showPreview);
  form.elements.rPhoto.addEventListener("change", async () => {
    const file = form.elements.rPhoto.files[0];
    if (!file) { pendingPhoto = ""; showPreview(); return; }
    try { pendingPhoto = await insiderResizePhoto(file); status.textContent = ""; }
    catch (error) { pendingPhoto = ""; status.textContent = `Profile picture not used: ${error.message}.`; }
    showPreview();
  });
  const count = document.querySelector("#insider-count");
  form.elements.text.addEventListener("input", () => { count.textContent = `${form.elements.text.value.length} / 600`; });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = form.elements.text.value.trim();
    if (!text) { status.textContent = "Write the post first."; form.elements.text.focus(); return; }
    let reporterId = form.elements.reporter.value;
    let newReporter = null;
    if (reporterId === "__new") {
      const name = form.elements.rName.value.trim();
      const handle = form.elements.rHandle.value.trim().replace(/^@+/, "").replace(/\s+/g, "");
      if (!name || !handle) { status.textContent = "Give the new reporter a name and a handle."; (name ? form.elements.rHandle : form.elements.rName).focus(); return; }
      const url = form.elements.rPhotoUrl.value.trim();
      newReporter = { id: newRecordId("reporter"), name, handle: `@${handle}`.slice(0, 30), color: form.elements.rColor.value };
      if (pendingPhoto) newReporter.photo = pendingPhoto; else if (url.startsWith("https://")) newReporter.photo = url;
      reporterId = newReporter.id;
    }
    const teams = [...new Set([form.elements.team1.value, form.elements.team2.value].filter(Boolean))];
    if (!newReporter && !(typeof siteIsCommissioner === "function" && siteIsCommissioner()) && (readStoredOffice()?.insiderLocked || []).includes(reporterId)) {
      status.textContent = "That reporter isn't available to post as. Choose another.";
      return;
    }
    const ok = insiderSaveData((data) => {
      if (newReporter) data.insiderReporters = [...(data.insiderReporters || []), newReporter];
      data.insiderPosts = [...(data.insiderPosts || []), { id: newRecordId("post"), reporterId, text, teams, createdAt: new Date().toISOString(), date: localDateString() }].slice(-2000);
    }, "Posted to the Insider Wire.");
    if (ok) {
      form.elements.text.value = "";
      count.textContent = "0 / 600";
      if (newReporter) { form.elements.reporter.value = newReporter.id; document.querySelector("#insider-new-reporter").hidden = true; for (const n of ["rName", "rHandle", "rPhotoUrl"]) form.elements[n].value = ""; form.elements.rPhoto.value = ""; pendingPhoto = ""; }
    }
  });
})();

document.querySelector("#insider-list")?.addEventListener("click", async (event) => {
  const id = event.target.closest("[data-delete-post]")?.dataset.deletePost;
  if (!id) return;
  if (!await confirmAction("Delete this post from the Insider Wire?", { confirmLabel: "Delete post", danger: true })) return;
  insiderSaveData((data) => { data.insiderPosts = (data.insiderPosts || []).filter((p) => p.id !== id); }, "Post deleted.");
});

renderInsiderWire();
window.addEventListener("storage", (event) => { if (event.key === officeStorageKey) renderInsiderWire(); });

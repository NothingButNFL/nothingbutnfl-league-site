// Player profile page: player.html?id=<player id>. Works for salary-sheet players
// and players added on Player Contracts. Data model lives in league-core.js.
const playerId = new URLSearchParams(window.location.search).get("id") || "";
const heroEl = document.querySelector("#player-hero");
const statusEl = document.querySelector("#player-status");
const bioForm = document.querySelector("#player-bio");

let officeData = emptyOfficeData();
let canSave = siteMayEditPage(); // nfl.nbn.today: who may change this page (teams.js)
try {
  officeData = readStoredOffice() || emptyOfficeData();
} catch {
  canSave = false;
}

function located() {
  return findPlayerById(officeData, playerId);
}

function save(message) {
  try {
    writeStoredOffice(officeData);
    statusEl.textContent = message;
  } catch (error) {
    statusEl.textContent = `Could not save: ${error.message}.`;
  }
}

const lastFirst = (name) => {
  const parts = String(name).trim().split(/\s+/);
  if (parts.length < 2) return name;
  // Keep suffixes with the last name: "Odell Beckham Jr." → "Beckham Jr., Odell".
  const suffix = /^(jr\.?|sr\.?|ii|iii|iv|v)$/i.test(parts[parts.length - 1]) ? ` ${parts.pop()}` : "";
  const last = parts.pop();
  return `${last}${suffix}, ${parts.join(" ")}`;
};
const firstLast = (text) => {
  const [last, first] = String(text).split(",").map((part) => part.trim());
  return first ? `${first} ${last}` : String(text).trim();
};
const initials = (name) => String(name).split(/\s+/).filter(Boolean).map((word) => word[0]).slice(0, 2).join("").toUpperCase();

// Draft prospects: the pool's college, the combine's height and weight, and the pick that took them fill any
// blanks in the profile (what's typed into the bio form wins).
function combineFor(entry) {
  return combineResultsFor(officeData, entry.player.name, entry.source === "prospect" ? entry.player.year : (playerProfile(entry.player).draftYear || null));
}
// A prospect's date of birth: typed in, or from the NFL's official roster feed (nfl-experience.js) once he's signed.
function shownBirthDate(entry) {
  if (entry.player.birthDate || entry.source !== "prospect") return entry.player.birthDate || "";
  return nflRecordFor(entry)?.birthDate || "";
}
function shownProfile(entry) {
  const profile = playerProfile(entry.player);
  if (entry.source !== "prospect") return profile;
  const c = combineFor(entry);
  const record = nflRecordFor(entry);
  const shown = { ...profile };
  if (!shown.height && !c?.ht && record?.height) shown.height = formatHeight(record.height);
  if (!shown.weight && !c?.wt && record?.weight) shown.weight = record.weight;
  if (!shown.positions && entry.player.position) shown.positions = entry.player.position;
  if (!shown.college && entry.player.college) shown.college = entry.player.college;
  if (!shown.height && c?.ht) shown.height = c.ht;
  if (!shown.weight && c?.wt && isIntegerInRange(Number(c.wt), 100, 500)) shown.weight = Number(c.wt);
  if (entry.pick) { shown.draftYear = entry.pick.year; shown.draftRound = entry.pick.round; shown.draftPick = entry.pick.pick; } // the league's own pick wins
  return shown;
}

function currentPosition(entry) {
  if (entry.source === "sheet") return playerDisplayPosition(entry.player);
  return entry.player.position || "";
}

// Experience (accrued seasons): what's been entered, or else filled in automatically from the NFL's roster data, or
// else from his draft year (a player drafted last season has 1). A Draft Pool prospect is a rookie-to-be: none.
function shownExperience(entry) {
  const { player } = entry;
  if (player.experience != null) return { value: player.experience, auto: false };
  if (entry.source === "prospect") return { value: null, auto: false };
  const record = typeof nflExperienceSnapshot !== "undefined" ? nflRecordFor(entry) : null;
  if (record?.experience != null) return { value: record.experience, auto: "NFL roster data" };
  const draftYear = shownProfile(entry).draftYear;
  if (Number.isInteger(draftYear) && draftYear <= currentLeagueYear()) return { value: Math.max(0, currentLeagueYear() - draftYear), auto: "his draft year" };
  return { value: null, auto: false };
}
const experienceText = (n) => (n === 0 ? "Rookie" : `${n} accrued ${n === 1 ? "season" : "seasons"}`);

function nflRecordFor(entry) {
  if (entry.source === "prospect") return matchNflProspect(entry.player);
  const match = matchNflExperience(entry.player.name, currentPosition(entry), entry.teamId && entry.teamId !== freeAgentTeamId ? entry.teamId : null);
  return match.record || null;
}

function teamLabel(teamId) {
  if (!teamId) return "No team";
  if (teamId === freeAgentTeamId) return "Free agent";
  return teamName(teamId);
}

// ---------- header ----------
function renderHero(entry) {
  heroEl.replaceChildren();
  const { player, teamId } = entry;
  const profile = shownProfile(entry);
  const avatar = document.createElement("div");
  avatar.className = "player-avatar";
  const fallback = () => {
    avatar.replaceChildren();
    avatar.textContent = initials(player.name);
  };
  if (profilePhotoSrc(profile)) {
    const img = document.createElement("img");
    img.src = profilePhotoSrc(profile);
    img.alt = `${player.name}`;
    img.referrerPolicy = "no-referrer";
    img.addEventListener("error", fallback, { once: true });
    avatar.append(img);
  } else {
    fallback();
  }

  const text = document.createElement("div");
  const eyebrow = document.createElement("p");
  eyebrow.className = "eyebrow";
  eyebrow.innerHTML = '<span class="eyebrow-dot"></span> ';
  eyebrow.append(entry.source === "prospect" ? (entry.pick ? "DRAFT PROSPECT · DRAFTED" : "DRAFT PROSPECT") : `PLAYER PROFILE${profile.retired ? " · RETIRED" : ""}`);
  const name = document.createElement("h1");
  name.textContent = player.name;
  const facts = document.createElement("p");
  facts.className = "player-facts";
  const birth = shownBirthDate(entry);
  const age = birth ? ageFromBirthDate(birth) : playerAge(player);
  const position = profile.positions || currentPosition(entry);
  const ovrSeason = seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0];
  const ovr = entry.source === "prospect" ? null : ratingCurrent(officeData, ovrSeason, player.id);
  const bits = [
    position,
    ovr !== null ? `${ovr} OVR` : "",
    age !== null ? `Age ${age}` : "",
    shownExperience(entry).value != null ? experienceText(shownExperience(entry).value) : "",
    profile.height, profile.weight ? `${profile.weight} lbs` : "", profile.college
  ].filter(Boolean);
  facts.textContent = bits.join(" · ");
  const team = document.createElement("p");
  team.className = "player-team-line";
  if (teamId && teamId !== freeAgentTeamId) {
    const link = document.createElement("a");
    link.href = `team.html?team=${encodeURIComponent(teamId)}`;
    link.textContent = teamName(teamId);
    team.append(link);
  } else {
    team.textContent = teamLabel(teamId);
  }
  if (entry.source === "prospect" && !entry.pick) {
    team.textContent = `${player.year} draft prospect${player.rank ? ` · Ranked No. ${player.rank} in the Draft Pool` : ""}`;
  } else if (entry.source === "prospect") {
    team.append(` · Drafted ${entry.pick.year}, round ${entry.pick.round}, pick ${entry.pick.pick}${entry.pick.compensatory ? "*" : ""}`);
  } else if (profile.draftYear && profile.undrafted) {
    team.append(` · Undrafted (${profile.draftYear})`);
  } else if (profile.draftYear) {
    team.append(` · Drafted ${profile.draftYear}${profile.draftRound ? `, round ${profile.draftRound}` : ""}${profile.draftPick ? `, pick ${profile.draftPick}` : ""}`);
  } else if (profile.college || bits.length > 2) {
    // nothing to add
  }
  text.append(eyebrow, name, team, facts);
  const injury = injuryForPlayer(officeData, player, teamId);
  if (injury) {
    const tag = document.createElement("a");
    tag.className = `player-injury${injury.ir ? " is-ir" : ""}`;
    tag.href = "injuries.html";
    const status = document.createElement("strong");
    status.textContent = injury.ir ? "Injured Reserve" : "Injured";
    tag.append(status, [injury.injury, injuryDurationText(officeData, injury)].filter(Boolean).map((bit) => ` · ${bit}`).join(""));
    text.append(tag);
  }
  if (profile.retired && entry.source !== "prospect") {
    const tag = document.createElement("p");
    tag.className = "player-retired-tag";
    tag.append(Object.assign(document.createElement("strong"), { textContent: "Retired" }), profile.retiredYear ? ` · ${profile.retiredYear}` : "");
    text.append(tag);
    avatar.classList.add("is-retired");
  }
  heroEl.append(avatar, text);
  const strip = heroStatStrip(entry, ovr);
  if (strip) heroEl.append(strip);
  // Team colors behind the header.
  const intro = document.querySelector(".player-intro");
  const colors = teamId && typeof teamThemePalettes !== "undefined" ? teamThemePalettes[teamId] : null;
  intro.classList.toggle("has-team-colors", Boolean(colors));
  if (colors) { intro.style.setProperty("--team-base", colors[0]); intro.style.setProperty("--team-accent", colors[1]); }
  else { intro.style.removeProperty("--team-base"); intro.style.removeProperty("--team-accent"); }
  document.title = `${player.name} — Nothing But NFL`;
}

// The header's stat line: this season's main numbers for his position (from Season Stats), plus his overall.
function heroStatStrip(entry, ovr) {
  if (entry.source === "prospect" || typeof careerForPlayer !== "function") return null;
  const year = String(currentLeagueYear());
  const career = careerForPlayer(officeData, entry.player.name);
  const season = (cat) => career[cat]?.seasons.filter((l) => String(l.year) === year).reduce((t, l) => {
    for (const [k, v] of Object.entries(l.t)) if (typeof v === "number") t[k] = (t[k] || 0) + v;
    return t;
  }, {}) || null;
  const pos = String(currentPosition(entry) || "").toUpperCase();
  const order = /^QB/.test(pos) ? ["passing", "rushing"] : /^(RB|HB|FB)/.test(pos) ? ["rushing", "receiving"] : /^(WR|TE)/.test(pos) ? ["receiving", "rushing"]
    : /^(K|P)$/.test(pos) ? ["kicking"] : ["defense", "receiving", "rushing", "passing", "kicking"];
  const fmt = (n, d = 0) => (n === undefined || n === null || !Number.isFinite(n) ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d }));
  const chips = [];
  const cat = [...order, "passing", "rushing", "receiving", "defense", "kicking"].find((c) => { const t = season(c); return t && Object.keys(t).length; });
  if (cat) {
    const t = season(cat);
    const sets = {
      passing: [["Pass Yds", fmt(t.yds)], ["TD", fmt(t.td)], ["INT", fmt(t.int)], ["Cmp%", t.att ? fmt((t.cmp / t.att) * 100, 1) : "—"]],
      rushing: [["Rush Yds", fmt(t.yds)], ["TD", fmt(t.td)], ["YPC", t.att ? fmt(t.yds / t.att, 1) : "—"], ["Att", fmt(t.att)]],
      receiving: [["Rec", fmt(t.rec)], ["Rec Yds", fmt(t.yds)], ["TD", fmt(t.td)], ["Avg", t.rec ? fmt(t.yds / t.rec, 1) : "—"]],
      defense: [["Tkl", fmt(t.tkl)], ["Sacks", fmt(t.sacks, t.sacks % 1 ? 1 : 0)], ["INT", fmt(t.int)], ["TFL", fmt(t.tfl, t.tfl % 1 ? 1 : 0)]],
      kicking: [["FG", `${fmt(t.fgm)}/${fmt(t.fga)}`], ["FG%", t.fga ? fmt((t.fgm / t.fga) * 100, 1) : "—"], ["XP", `${fmt(t.xpm)}/${fmt(t.xpa)}`], ["Lng", fmt(t.lng)]],
    };
    chips.push(...sets[cat]);
  }
  if (ovr !== null && ovr !== undefined) chips.push(["OVR", String(ovr)]);
  if (!chips.length) return null;
  const box = document.createElement("div");
  box.className = "player-statline";
  const label = document.createElement("span");
  label.className = "player-statline-label";
  label.textContent = cat ? `${year} ${crCats[cat]}` : `${year}`;
  box.append(label);
  for (const [k, v] of chips) {
    const chip = document.createElement("div");
    chip.className = "player-statline-chip";
    const value = document.createElement("strong");
    value.textContent = v;
    const name = document.createElement("span");
    name.textContent = k;
    chip.append(value, name);
    box.append(chip);
  }
  return box;
}

// ---------- bio card (read view) ----------
const bioCard = document.querySelector("#player-bio-card");
const bioEditBtn = document.querySelector("#player-bio-edit");
const fillBtn = document.querySelector("#player-fill");
function setBioEditing(on) {
  bioForm.hidden = !on;
  bioCard.hidden = on;
  fillBtn.hidden = !on;
  bioEditBtn.textContent = on ? "Done" : "Edit bio";
  bioEditBtn.setAttribute("aria-expanded", String(on));
  bioEditBtn.classList.toggle("button-lime", on);
}
bioEditBtn.addEventListener("click", () => {
  const editing = bioForm.hidden;
  setBioEditing(editing);
  if (!editing) { const entry = located(); if (entry) { renderBioCard(entry); renderHero(entry); } }
});
function renderBioCard(entry) {
  const { player } = entry;
  const profile = shownProfile(entry);
  const birth = shownBirthDate(entry);
  const age = birth ? ageFromBirthDate(birth) : playerAge(player);
  const fmtDate = (iso) => { const d = new Date(`${iso}T12:00:00`); return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }); };
  const draft = entry.source === "prospect" && entry.pick ? `${entry.pick.year} · Round ${entry.pick.round}, pick ${entry.pick.pick}`
    : profile.draftYear && profile.undrafted ? `Undrafted (${profile.draftYear})`
    : profile.draftYear ? `${profile.draftYear}${profile.draftRound ? ` · Round ${profile.draftRound}` : ""}${profile.draftPick ? `, pick ${profile.draftPick}` : ""}` : "";
  const rows = [
    ["Position", profile.positions || currentPosition(entry) || ""],
    ["Age", age !== null ? `${age}${birth ? ` (born ${fmtDate(birth)})` : ""}` : ""],
    ["Height", profile.height || ""],
    ["Weight", profile.weight ? `${profile.weight} lbs` : ""],
    ["College", profile.college || ""],
    ["Draft", draft],
    ["Experience", (() => { const x = shownExperience(entry); return x.value == null ? "" : `${experienceText(x.value)}${x.auto ? ` (from ${x.auto})` : ""}`; })()],
    ["Team", entry.teamId && entry.teamId !== freeAgentTeamId ? teamName(entry.teamId) : teamLabel(entry.teamId)],
    ["Status", profile.retired ? `Retired${profile.retiredYear ? ` (${profile.retiredYear})` : ""}` : "Active"],
    ["Madden ID", profile.maddenId || ""],
  ];
  bioCard.replaceChildren();
  for (const [k, v] of rows) {
    const item = document.createElement("div");
    item.className = "player-bio-item";
    const dt = document.createElement("dt");
    dt.textContent = k;
    const dd = document.createElement("dd");
    dd.textContent = v || "—";
    if (!v) dd.classList.add("is-empty");
    item.append(dt, dd);
    bioCard.append(item);
  }
  if (profile.notes) {
    const item = document.createElement("div");
    item.className = "player-bio-item is-wide";
    const dt = document.createElement("dt");
    dt.textContent = "Notes";
    const dd = document.createElement("dd");
    dd.textContent = profile.notes;
    item.append(dt, dd);
    bioCard.append(item);
  }
  bioEditBtn.hidden = !canSave;
}

// ---------- bio form ----------
function fillBioForm(entry) {
  const { player } = entry;
  const profile = shownProfile(entry);
  const f = bioForm.elements;
  f.name.value = lastFirst(player.name);
  f.positions.value = profile.positions;
  f.positions.placeholder = currentPosition(entry) ? `${currentPosition(entry)} (from ${entry.source === "sheet" ? "the salary sheet" : entry.source === "prospect" ? "the Draft Pool" : "Player Contracts"})` : "e.g. QB or CB / S";
  f.birthDate.value = shownBirthDate(entry);
  f.college.value = profile.college;
  const exp = shownExperience(entry);
  f.experience.value = player.experience ?? "";
  f.experience.placeholder = exp.auto ? `${exp.value} (from ${exp.auto})` : entry.source === "prospect" ? "Rookie once he's drafted" : "0 for a rookie";
  f.maddenId.value = profile.maddenId || "";
  f.draftYear.value = profile.draftYear ?? "";
  f.draftRound.value = profile.draftRound ?? "";
  f.draftPick.value = profile.draftPick ?? "";
  f.height.value = profile.height;
  f.weight.value = profile.weight ?? "";
  f.photoUrl.value = profile.photoUrl;
  document.querySelector("#photo-remove").hidden = !profile.photoData;
  f.retired.value = profile.retired ? "1" : "";
  f.retiredYear.value = profile.retiredYear ?? "";
  f.retiredYear.closest("label").hidden = !profile.retired;
  f.notes.value = profile.notes;
  for (const element of bioForm.elements) element.disabled = !canSave;
  f.experience.disabled = !canSave || entry.source === "prospect"; // a prospect is a rookie once he's drafted
}

bioForm.addEventListener("change", (event) => {
  const entry = located();
  if (!entry || !canSave) return;
  const input = event.target;
  const { player } = entry;
  const profile = playerProfile(player);
  const value = input.type === "checkbox" ? input.checked : input.value.trim();
  const fail = (message) => {
    input.setCustomValidity(message);
    input.reportValidity();
    input.setCustomValidity("");
    fillBioForm(entry);
  };
  switch (input.name) {
    case "name": {
      const name = firstLast(value);
      if (!name || name.length > 70) return fail("Enter the name as Last, First.");
      player.name = name;
      break;
    }
    case "birthDate":
      if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return fail("Pick a date.");
      player.birthDate = value || null;
      if (value) player.age = null;
      break;
    case "draftYear": case "draftRound": case "draftPick": case "weight": case "retiredYear": {
      const ranges = { draftYear: [1936, 2100], draftRound: [1, 20], draftPick: [1, 400], weight: [100, 500], retiredYear: [1936, 2100] };
      const number = value === "" ? null : Number(value);
      if (number !== null && !isIntegerInRange(number, ...ranges[input.name])) return fail(`Enter a whole number from ${ranges[input.name][0]} to ${ranges[input.name][1]}, or leave it blank.`);
      profile[input.name] = number;
      // A draft year with round and pick blank: went undrafted in the league (the NFL's draft round isn't used).
      if (input.name.startsWith("draft")) profile.undrafted = Boolean(profile.draftYear && !profile.draftRound && !profile.draftPick);
      break;
    }
    case "height":
      if (value && !/^\d'\s?\d{1,2}"?$/.test(value)) return fail(`Enter a height like 6'2".`);
      profile.height = value ? value.replace(/\s/g, "").replace(/"?$/, '"') : "";
      break;
    case "photoUrl":
      if (value && !/^https?:\/\//i.test(value)) return fail("Enter a full image link starting with https://");
      profile.photoUrl = value;
      delete profile.photoSource; // set by hand: Admin › Player Headshots won't replace it unless asked
      break;
    case "retired":
      // Retired: marked on his profile, Career Stats and searches; his contract and roster spot are left as they are.
      profile.retired = value === "1";
      if (profile.retired && !profile.retiredYear) profile.retiredYear = currentLeagueYear();
      if (!profile.retired) delete profile.retiredYear;
      break;
    case "maddenId":
      if (value && !/^\d{1,20}$/.test(value)) return fail("A Madden ID is the number in the player's EA ratings page.");
      if (value) profile.maddenId = value; else delete profile.maddenId;
      break;
    case "experience": {
      // Accrued seasons, typed in; blank goes back to filling it in automatically.
      const n = value === "" ? null : Number(value);
      if (n !== null && !isIntegerInRange(n, 0, 30)) return fail("Enter the accrued seasons as a whole number from 0 (rookie) to 30, or leave it blank to fill it in automatically.");
      player.experience = n;
      break;
    }
    case "positions": case "college": case "notes":
      profile[input.name] = value.slice(0, profileTextLimits[input.name]);
      if (entry.source === "prospect" && input.name === "college") { if (value) player.college = value.slice(0, 80); else delete player.college; }
      break;
    default:
      return;
  }
  player.profile = profile;
  save(input.name === "retired" ? (profile.retired ? `${player.name} is marked as retired (${profile.retiredYear}).` : `${player.name} is marked as active again.`) : `${player.name}'s profile saved.`);
  renderHero(entry);
  if (input.name === "name" || input.name === "retired" || input.name === "experience") fillBioForm(entry);
  if (input.name === "experience") renderBioCard(entry);
});

// ---------- uploaded photo (older saves) ----------
document.querySelector("#photo-remove").addEventListener("click", () => {
  const entry = located();
  if (!entry || !canSave) return;
  const profile = playerProfile(entry.player);
  profile.photoData = "";
  entry.player.profile = profile;
  save(`Uploaded photo removed for ${entry.player.name}.`);
  renderHero(entry);
  fillBioForm(entry);
  renderBioCard(entry);
});

document.querySelector("#player-fill").addEventListener("click", () => {
  const entry = located();
  if (!entry || !canSave) return;
  if (typeof nflExperienceSnapshot === "undefined") {
    statusEl.textContent = "NFL roster data could not be loaded.";
    return;
  }
  const record = nflRecordFor(entry);
  if (!record) {
    statusEl.textContent = `No NFL roster match for ${entry.player.name}, so nothing was filled. Enter the bio by hand.`;
    return;
  }
  const { player } = entry;
  const profile = playerProfile(player);
  const filled = [];
  if (!player.birthDate && record.birthDate) { player.birthDate = record.birthDate; player.age = null; filled.push("date of birth"); }
  if (!profile.college && record.college) { profile.college = record.college; filled.push("college"); }
  if (!profile.height && record.height) { profile.height = formatHeight(record.height); filled.push("height"); }
  if (!profile.weight && record.weight) { profile.weight = record.weight; filled.push("weight"); }
  // Draft year/round/pick for a Draft Pool prospect come only from this league's draft, never the NFL's.
  if (entry.source !== "prospect" && !profile.draftYear && record.draftYear) {
    profile.draftYear = record.draftYear;
    profile.draftRound = record.draftRound || null;
    profile.draftPick = record.draftPick || null;
    filled.push("draft year, round and pick");
  }
  if (entry.source !== "prospect" && player.experience == null && record.experience != null) { player.experience = record.experience; filled.push("experience"); }
  player.profile = profile;
  save(filled.length
    ? `Filled ${filled.join(", ")} from NFL roster data (${record.fullName}, ${record.team}). Fields you'd already entered were kept.`
    : "Every field NFL data covers is already filled in; nothing was changed.");
  render();
});

// ---------- contract ----------
function renderContract(entry) {
  const box = document.querySelector("#player-contract");
  box.replaceChildren();
  const { player } = entry;
  const contract = playerContract(player);
  const aav = contractAav(contract);
  const money = (value) => (value === null || value === undefined ? "—" : formatCurrency(value));
  const summary = document.createElement("dl");
  summary.className = "player-contract-summary";
  for (const [label, value] of [
    ["FA type", faTypeInfo(player).text || "—"], ["Length", contract.length ? `${contract.length} ${contract.length === 1 ? "year" : "years"}` : "—"],
    ["Total value", money(contract.totalValue)], ["Signing bonus", money(contract.signingBonus)],
    ["Guaranteed", money(contract.guaranteed)], ["AAV", money(aav)]
  ]) {
    const item = document.createElement("div");
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    dd.textContent = value;
    item.append(dt, dd);
    summary.append(item);
  }
  if (entry.source === "prospect") {
    const note = document.createElement("p");
    note.className = "empty-state";
    note.textContent = entry.pick
      ? `Drafted by the ${teamName(entry.pick.teamId)}. His contract shows here once he's added to their salary sheet or Player Contracts.`
      : "A draft prospect: no contract yet.";
    box.append(note);
    return;
  }
  box.append(summary);
  if (entry.source !== "sheet") {
    const note = document.createElement("p");
    note.className = "empty-state";
    note.textContent = "Cap hits appear once this player is on his team's salary sheet.";
    box.append(note);
    return;
  }
  const table = document.createElement("table");
  table.className = "management-table player-cap-table";
  const head = table.createTHead().insertRow();
  const body = table.createTBody().insertRow();
  for (const year of seasons) {
    const th = document.createElement("th");
    th.textContent = String(year);
    head.append(th);
    body.insertCell().textContent = isPlayerOnSeason(player, year) ? formatCurrency(capHitFor(seasonEntry(player, year))) : "—";
  }
  const wrap = document.createElement("div");
  wrap.className = "management-table-wrap";
  const caption = document.createElement("h4");
  caption.className = "player-subhead";
  caption.textContent = "Cap hits";
  wrap.append(table);
  box.append(caption, wrap);
}

// ---------- combine ----------
function renderCombine(entry) {
  const box = document.querySelector("#player-combine");
  box.replaceChildren();
  const c = combineFor(entry);
  const note = document.querySelector("#player-combine-note");
  if (!c) {
    note.textContent = "From the NFL Scouting Combine.";
    const empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = entry.source === "prospect"
      ? "No combine results on file for this prospect. Add them under Season Information › Draft › Draft setup › Combine results."
      : "No combine results on file for this player.";
    box.append(empty);
    return;
  }
  note.textContent = `${c.year} NFL Scouting Combine · ${c.source || "entered under Draft setup"}`;
  const grid = document.createElement("dl");
  grid.className = "player-combine-grid";
  for (const key of Object.keys(combineLabels)) {
    const item = document.createElement("div");
    if (!c[key]) item.className = "is-empty";
    const dt = document.createElement("dt");
    dt.textContent = combineLabels[key];
    const dd = document.createElement("dd");
    dd.textContent = c[key] ? `${c[key]}${key === "wt" && /^\d+$/.test(c[key]) ? " lbs" : key === "bench" && /^\d+$/.test(c[key]) ? " reps" : /^(forty|cone|shuttle)$/.test(key) && /^\d+(\.\d+)?$/.test(c[key]) ? " s" : ""}` : "—";
    item.append(dt, dd);
    if (c[key] || !["arm", "hand"].includes(key)) grid.append(item);
  }
  box.append(grid);
}

// ---------- stats ----------
// Teams a player has box score lines linked to him for (by playerId), so a season row on a team he has since left
// is still his.
function linkedStatTeams(player) {
  const teams = new Set();
  for (const game of officeData.games || []) for (const lines of Object.values(game.players || {}))
    for (const line of lines || []) if (line?.playerId === player.id) teams.add(line.team);
  return teams;
}
function rowsForPlayer(table, player, teamId) {
  const nameIndex = statNameColumn(table);
  const teamIndex = statTeamColumn(table);
  const key = normalizePlayerName(player.name);
  const linked = linkedStatTeams(player);
  return table.rows.filter((row) => normalizePlayerName(row[nameIndex] || "") === key &&
    (teamIndex === -1 || !teamId || teamId === freeAgentTeamId || !lookupTeamId(row[teamIndex] || "") || lookupTeamId(row[teamIndex] || "") === teamId ||
      linked.has(lookupTeamId(row[teamIndex] || "")) ||
      // A player traded mid-season can have rows for other teams too; keep them when the name is unique.
      !table.rows.some((other) => other !== row && normalizePlayerName(other[nameIndex] || "") === key && lookupTeamId(other[teamIndex] || "") === teamId)));
}

function renderStatsPanel(entry) {
  const box = document.querySelector("#player-stats");
  box.replaceChildren();
  let found = 0;
  for (const key of ["passing", "rushing", "receiving", "defense", "kicking"]) {
    const table = statTableFor(officeData, key);
    if (!table) continue;
    const rows = rowsForPlayer(table, entry.player, entry.teamId);
    if (!rows.length) continue;
    found += 1;
    const heading = document.createElement("h4");
    heading.className = "player-subhead";
    heading.textContent = statCategories[key];
    const t = document.createElement("table");
    t.className = "management-table player-stat-table";
    const headRow = t.createTHead().insertRow();
    const nameIndex = statNameColumn(table);
    table.headers.forEach((header, index) => {
      if (index === nameIndex) return;
      const th = document.createElement("th");
      th.textContent = header;
      headRow.append(th);
    });
    const tbody = t.createTBody();
    for (const row of rows) {
      const tr = tbody.insertRow();
      table.headers.forEach((_, index) => {
        if (index === nameIndex) return;
        tr.insertCell().textContent = row[index] ?? "";
      });
    }
    const wrap = document.createElement("div");
    wrap.className = "management-table-wrap";
    wrap.append(t);
    box.append(heading, wrap);
  }
  if (!found) {
    const empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = "No stats for this player yet.";
    box.append(empty);
  }
}

// ---------- earnings ----------
// Cash paid in this league, from the salary sheet: base salary + signing bonus (as prorated on the sheet) + roster bonus.
// Seasons up to this league year count as earned; later ones are still owed under his contract.
function renderEarnings(entry) {
  const panel = document.querySelector("#ppanel-earnings");
  const box = document.querySelector("#player-earnings");
  panel.hidden = entry.source === "prospect";
  box.replaceChildren();
  if (panel.hidden) return;
  const empty = (text) => box.append(Object.assign(document.createElement("p"), { className: "empty-state", textContent: text }));
  if (entry.source !== "sheet") {
    const contract = playerContract(entry.player);
    empty(`Earnings are added up from a salary sheet, and this player isn't on one${contract.totalValue ? ` (his contract on Player Contracts is worth ${formatCurrency(contract.totalValue)})` : ""}.`);
    return;
  }
  const { player } = entry;
  const now = currentLeagueYear();
  const rows = seasons.filter((year) => isPlayerOnSeason(player, year)).map((year) => {
    const e = seasonEntry(player, year);
    const base = e.baseSalary || 0, bonus = e.proratedBonus || 0, roster = e.rosterBonus || 0;
    return { year, base, bonus, roster, due: roster > 0 ? e.rosterBonusDue : undefined, dueMet: Boolean(e.rosterBonusGuaranteed), total: base + bonus + roster, status: year < now ? "Earned" : year === now ? "This season" : "Still owed" };
  }).filter((r) => r.total > 0);
  if (!rows.length) { empty("No salary on his sheet yet."); return; }
  const sum = (list) => list.reduce((t, r) => t + r.total, 0);
  const earned = sum(rows.filter((r) => r.year <= now));
  const owed = sum(rows.filter((r) => r.year > now));
  const summary = document.createElement("dl");
  summary.className = "player-contract-summary";
  for (const [label, value] of [
    ["Career earnings", formatCurrency(earned)],
    [`${now} season`, formatCurrency(rows.find((r) => r.year === now)?.total || 0)],
    ["Still owed", formatCurrency(owed)],
    ["Earned + owed", formatCurrency(earned + owed)],
  ]) {
    const item = document.createElement("div");
    item.append(Object.assign(document.createElement("dt"), { textContent: label }), Object.assign(document.createElement("dd"), { textContent: value }));
    summary.append(item);
  }
  const table = document.createElement("table");
  table.className = "management-table player-cap-table player-earn-table";
  const head = table.createTHead().insertRow();
  for (const label of ["SEASON", "BASE SALARY", "SIGNING BONUS", "ROSTER BONUS", "TOTAL", "STATUS"]) {
    const th = document.createElement("th");
    th.textContent = label;
    head.append(th);
  }
  const body = table.createTBody();
  for (const r of rows) {
    const tr = body.insertRow();
    tr.insertCell().textContent = String(r.year);
    for (const v of [r.base, r.bonus, r.roster]) tr.insertCell().textContent = v ? formatCurrency(v) : "—";
    if (r.due) { const note = document.createElement("small"); note.className = "rb-due-note"; note.textContent = r.dueMet ? `Guaranteed (${rosterBonusDueLabel(r.due, true)} passed)` : `Guaranteed at ${rosterBonusDueLabel(r.due)}`; tr.cells[3].append(note); }
    tr.insertCell().append(Object.assign(document.createElement("strong"), { textContent: formatCurrency(r.total) }));
    tr.insertCell().textContent = r.status;
  }
  const foot = table.createTFoot().insertRow();
  foot.insertCell().append(Object.assign(document.createElement("strong"), { textContent: "Career" }));
  for (const key of ["base", "bonus", "roster"]) foot.insertCell().textContent = formatCurrency(rows.filter((r) => r.year <= now).reduce((t, r) => t + r[key], 0));
  foot.insertCell().append(Object.assign(document.createElement("strong"), { textContent: formatCurrency(earned) }));
  foot.insertCell().textContent = `through ${now}`;
  const wrap = document.createElement("div");
  wrap.className = "management-table-wrap";
  wrap.append(table);
  const note = Object.assign(document.createElement("p"), { className: "empty-state", textContent: "Signing bonus is counted the way the salary sheet spreads it over the contract (prorated), so the totals match his cap figures. Money from a team that released or traded him stays with that team's dead cap and isn't counted here." });
  box.append(summary, Object.assign(document.createElement("h4"), { className: "player-subhead", textContent: "Season by season" }), wrap, note);
}

// ---------- career stats ----------
// His league career from the Career Stats record book (career-core.js): one table per category, a row per season and a Career total.
function renderCareer(entry) {
  // player-career.js adds editing (seasons before the league) on top of the same tables.
  if (typeof renderPlayerCareer === "function") { renderPlayerCareer(entry); return; }
  const box = document.querySelector("#player-career");
  box.replaceChildren();
  const career = typeof careerForPlayer === "function" ? careerForPlayer(officeData, entry.player.name) : {};
  const cats = Object.keys(typeof crCats === "object" ? crCats : {}).filter((c) => career[c]);
  if (!cats.length) {
    box.append(Object.assign(document.createElement("p"), { className: "empty-state", textContent: "No career stats for this player yet. They come from Season Stats as the season is played and from past seasons added on Career Stats." }));
    return;
  }
  for (const c of cats) {
    const spec = crSpec[c];
    const table = document.createElement("table");
    table.className = "management-table player-stat-table player-career-table";
    const head = table.createTHead().insertRow();
    for (const label of ["SEASON", "TEAM", ...spec.map((x) => x.label.toUpperCase())]) {
      const th = document.createElement("th");
      th.textContent = label;
      head.append(th);
    }
    const body = table.createTBody();
    for (const s of career[c].seasons) {
      const tr = body.insertRow();
      tr.insertCell().textContent = s.year;
      const team = tr.insertCell();
      if (nflTeams.some(({ id }) => id === s.team)) team.append(Object.assign(document.createElement("a"), { href: `team.html?team=${encodeURIComponent(s.team)}`, textContent: s.team }));
      else team.textContent = s.team || "—";
      for (const col of spec) tr.insertCell().textContent = crFormat(col, s.t[col.key]);
    }
    const foot = table.createTFoot().insertRow();
    foot.insertCell().append(Object.assign(document.createElement("strong"), { textContent: "Career" }));
    const n = career[c].seasons.length;
    foot.insertCell().textContent = `${n} season${n === 1 ? "" : "s"}`;
    for (const col of spec) foot.insertCell().append(Object.assign(document.createElement("strong"), { textContent: crFormat(col, career[c].totals[col.key]) }));
    const wrap = document.createElement("div");
    wrap.className = "management-table-wrap";
    wrap.append(table);
    box.append(Object.assign(document.createElement("h4"), { className: "player-subhead", textContent: crCats[c] }), wrap);
  }
}

// ---------- game log ----------
function renderGames(entry) {
  const box = document.querySelector("#player-games");
  box.replaceChildren();
  const key = normalizePlayerName(entry.player.name);
  const games = (officeData.games || []).filter((game) =>
    Object.values(game.players || {}).some((lines) => lines.some((line) => normalizePlayerName(line.player) === key)))
    .sort((a, b) => (isPreseasonGame(b) ? -10 : b.week ?? -1) - (isPreseasonGame(a) ? -10 : a.week ?? -1) || b.date.localeCompare(a.date));
  if (!games.length) {
    const empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = "No box scores with this player yet.";
    box.append(empty);
    return;
  }
  const summaries = {
    passing: (l) => `${l.cmp ?? 0}/${l.att ?? 0}, ${l.yds ?? 0} yds, ${l.td ?? 0} TD, ${l.int ?? 0} INT`,
    rushing: (l) => `${l.att ?? 0} car, ${l.yds ?? 0} yds, ${l.td ?? 0} TD`,
    receiving: (l) => `${l.rec ?? 0} rec, ${l.yds ?? 0} yds, ${l.td ?? 0} TD`,
    blocking: (l) => `${l.pancakes ?? 0} pancakes, ${l.sacks ?? 0} sacks allowed`,
    defense: (l) => [l.tackles ? `${l.tackles} tkl` : "", l.sacks ? `${l.sacks} sk` : "", l.int ? `${l.int} INT` : "", l.ff ? `${l.ff} FF` : "", l.pd ? `${l.pd} PD` : ""].filter(Boolean).join(", ") || "0 tkl",
    kicking: (l) => `${l.fgm ?? 0}/${l.fga ?? 0} FG, ${l.xpm ?? 0}/${l.xpa ?? 0} XP`
  };
  const table = document.createElement("table");
  table.className = "management-table player-game-table";
  const head = table.createTHead().insertRow();
  for (const label of ["WEEK", "DATE", "OPPONENT", "RESULT", "STAT LINE"]) {
    const th = document.createElement("th");
    th.textContent = label;
    head.append(th);
  }
  const body = table.createTBody();
  for (const game of games) {
    const lines = Object.entries(game.players).flatMap(([category, list]) =>
      list.filter((line) => normalizePlayerName(line.player) === key).map((line) => ({ category, line })));
    const team = lines[0]?.line.team;
    const mine = game.teams.find((side) => side.team === team) || game.teams[0];
    const theirs = game.teams.find((side) => side !== mine);
    const row = body.insertRow();
    row.insertCell().textContent = isPreseasonGame(game) ? `Pre${game.week ? ` ${game.week}` : ""}` : (game.week ?? "—");
    if (isPreseasonGame(game)) { row.classList.add("is-preseason"); row.title = "Preseason: not counted in his stats"; }
    row.insertCell().textContent = game.date;
    row.insertCell().textContent = theirs.team;
    row.insertCell().textContent = `${mine.score > theirs.score ? "W" : mine.score < theirs.score ? "L" : "T"} ${mine.score}-${theirs.score}`;
    row.insertCell().textContent = lines.map(({ category, line }) => summaries[category]?.(line) || "").join(" · ");
  }
  const wrap = document.createElement("div");
  wrap.className = "management-table-wrap";
  wrap.append(table);
  box.append(wrap);
}

// ---------- transactions ----------
// Awards tab: every award this player won (matched by name), plus Super Bowl MVPs, newest first.
function renderAwardsTab(entry) {
  const totals = document.querySelector("#player-award-totals");
  const box = document.querySelector("#player-awards");
  if (!totals || !box) return;
  const key = normalizePlayerName(entry.player.name);
  const won = (officeData.awards || []).filter((a) => normalizePlayerName(a.winner) === key)
    .map((a) => ({ season: a.season, award: a.award, teamId: a.teamId, teamText: a.teamText, line: a.line, notes: a.notes }));
  for (const c of officeData.championships || []) {
    if (c.mvp && normalizePlayerName(c.mvp) === key) won.push({ season: c.season, award: "Super Bowl MVP", teamId: c.champion, teamText: c.championText, line: c.mvpLine });
  }
  // Weekly awards (the Overview's Top Players), worked out from the box scores.
  for (const w of playerWeeklyAwards(officeData, entry.player)) {
    won.push({ season: w.season, week: w.week, award: w.award, teamId: w.team, notes: w.line, countAs: "Player of the Week", weekly: true });
  }
  won.sort((a, b) => b.season - a.season || (b.week || 99) - (a.week || 99) || a.award.localeCompare(b.award));
  const tab = document.querySelector("#ptab-awards");
  if (tab) tab.textContent = won.length ? `Awards (${won.length})` : "Awards";
  const counts = new Map();
  for (const a of won) counts.set(a.countAs || a.award, (counts.get(a.countAs || a.award) || 0) + 1);
  totals.replaceChildren(...[...counts.entries()].map(([name, n]) => {
    const card = document.createElement("article");
    card.className = "cap-stat fh-total";
    card.title = name;
    card.append(Object.assign(document.createElement("span"), { textContent: (name === "Player of the Week" ? "POTW" : awardDetails(name)?.short || name).toUpperCase() }),
      Object.assign(document.createElement("strong"), { textContent: String(n) }));
    return card;
  }));
  if (!won.length) {
    box.replaceChildren(Object.assign(document.createElement("p"), { className: "empty-state", textContent: "No awards won yet." }));
    return;
  }
  box.replaceChildren(...won.map((a) => {
    const row = document.createElement("article");
    row.className = "player-award";
    const head = document.createElement("div");
    head.className = "player-award-head";
    if (a.weekly) row.classList.add("is-weekly");
    head.append(Object.assign(document.createElement("span"), { className: "fh-season", textContent: a.weekly ? `${a.season} · ${potwWeekName(a.week)}` : String(a.season) }),
      Object.assign(document.createElement("strong"), { textContent: a.award }));
    const teamLabel = a.teamText || (a.teamId ? teamName(a.teamId) : "");
    if (teamLabel) {
      const team = document.createElement(a.teamId ? "a" : "span");
      team.className = `player-award-team${a.teamText ? " award-old-team" : ""}`;
      if (a.teamId) team.href = `team.html?team=${encodeURIComponent(a.teamId)}`;
      team.textContent = teamLabel;
      head.append(team);
    }
    row.append(head);
    if (statTiles(a.line).length) row.append(statTilesNode(a.line));
    else if (a.notes) row.append(Object.assign(document.createElement("p"), { className: "award-notes", textContent: a.notes }));
    return row;
  }));
}

function renderTransactions(entry) {
  const box = document.querySelector("#player-transactions");
  box.replaceChildren();
  const key = normalizePlayerName(entry.player.name);
  const mentions = (text) => normalizePlayerName(text || "").includes(key);
  const list = (officeData.transactions || []).filter((t) =>
    mentions(t.player) || mentions(t.details) || (t.sides || []).some((side) => side.items.some(mentions)))
    .sort((a, b) => b.date.localeCompare(a.date));
  if (!list.length) {
    const empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = "No transactions for this player in the log.";
    box.append(empty);
    return;
  }
  const ul = document.createElement("ul");
  ul.className = "player-transactions";
  for (const t of list) {
    const li = document.createElement("li");
    const badge = document.createElement("span");
    badge.className = `txn-badge txn-${t.type}`;
    badge.textContent = transactionTypes[t.type];
    const date = document.createElement("small");
    date.textContent = t.date;
    const text = document.createElement("span");
    text.textContent = t.type === "trade" && t.tradeNumber ? `Trade ${t.tradeNumber}: ${t.teams.join(" ⇄ ")}` : (t.details || t.player || "");
    li.append(badge, date, text);
    ul.append(li);
  }
  box.append(ul);
}

function render() {
  const entry = located();
  if (!entry) {
    heroEl.innerHTML = "";
    const title = document.createElement("h1");
    title.textContent = "Player not found";
    const note = document.createElement("p");
    note.className = "team-page-subtitle";
    note.textContent = "This player isn't on a salary sheet, Player Contracts or the Draft Pool in this browser. Open a profile from Player Contracts, the Season Stats page or the Draft.";
    heroEl.append(title, note);
    document.querySelector("#player-body").hidden = true;
    return;
  }
  renderHero(entry);
  fillBioForm(entry);
  renderBioCard(entry);
  renderCombine(entry);
  renderContract(entry);
  renderEarnings(entry);
  const back = document.querySelector(".team-back-link");
  if (entry.source === "prospect") { back.href = "draft.html"; back.lastChild.textContent = " DRAFT"; }
  renderOverall(entry);
  renderStatsPanel(entry);
  renderCareer(entry);
  renderGames(entry);
  renderAwardsTab(entry);
  renderTransactions(entry);
}

window.addEventListener("storage", (event) => {
  if (event.key !== officeStorageKey) return;
  try {
    officeData = event.newValue ? loadStoredOfficeData(JSON.parse(event.newValue)) : emptyOfficeData();
    render();
  } catch {
    // keep the current view
  }
});

render();

function escapeHtml(t) { return String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]); }

// Madden overall chart: league overall (solid) and Madden overall (dashed) from the start of the season to the latest week.
function renderOverall(entry) {
  const box = document.querySelector("#player-ovr");
  const panel = document.querySelector("#player-ovr-panel");
  panel.hidden = entry.source === "prospect";
  if (panel.hidden) return;
  const season = seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0];
  const link = document.querySelector("#player-ovr-link");
  link.href = entry.teamId && entry.teamId !== freeAgentTeamId ? `team.html?team=${encodeURIComponent(entry.teamId)}#ratings` : "team.html#ratings";
  renderOverallEdit(entry, season);
  const all = ratingTimeline(officeData, season, entry.player.id);
  if (all[0].overall === null) {
    box.innerHTML = '<p class="empty-state">No starting overall yet for this season.</p>';
    return;
  }
  const last = Math.max(1, ratingLatestWeek(officeData, season));
  const rows = all.slice(0, last + 1);
  const now = rows[rows.length - 1];
  const values = rows.flatMap((r) => [r.overall, r.madden]);
  const lo = Math.max(0, Math.min(...values) - 2), hi = Math.min(99, Math.max(...values) + 2);
  const W = 720, H = 220, L = 34, R = 12, T = 12, B = 26;
  // The axis always runs Launch → W18 (and on into the playoffs once those releases are in); the line stops at the latest release.
  const slots = Math.max(regularSeasonWeeks, last);
  const axisLabel = (w) => (w === 0 ? "Launch" : ratingWeekLabel(w, true));
  const x = (i) => L + (i * (W - L - R)) / slots;
  const y = (v) => T + ((hi - v) * (H - T - B)) / Math.max(1, hi - lo);
  const step = hi - lo > 12 ? 4 : 2;
  const ticks = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ticks.push(v);
  const path = (key) => rows.map((r, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(r[key]).toFixed(1)}`).join("");
  const showMadden = rows.some((r) => r.madden !== r.overall);
  const net = now.overall - rows[0].overall;
  box.innerHTML = `<p class="ovr-summary"><span><strong>${now.overall}</strong>league overall after ${last ? ratingWeekLabel(last) : "launch"}</span>
      <span><strong>${net > 0 ? "+" : ""}${net}</strong>since launch (${rows[0].overall})</span>
      ${now.pending ? `<span><strong>${now.pending > 0 ? "+" : ""}${now.pending}</strong>waiting (Madden ${now.madden})</span>` : ""}</p>
    <div class="ovr-chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(entry.player.name)} overall by week: ${rows.map((r) => `${ratingWeekLabel(r.week)} ${r.overall}`).join(", ")}">
      ${ticks.map((v) => `<line class="ovr-grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="ovr-axis" x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join("")}
      ${Array.from({ length: slots + 1 }, (_, i) => `<text class="ovr-axis${i > last ? " is-future" : ""}" x="${x(i)}" y="${H - 6}" text-anchor="middle">${axisLabel(i)}</text>`).join("")}
      ${showMadden ? `<path class="ovr-madden" d="${path("madden")}"/>` : ""}
      <path class="ovr-line" d="${path("overall")}"/>
      <line class="ovr-cross" x1="0" x2="0" y1="${T}" y2="${H - B}" visibility="hidden"/>
      ${rows.map((r, i) => `<circle class="ovr-dot${r.state === "auto" ? " is-auto" : ""}" cx="${x(i)}" cy="${y(r.overall)}" r="4"/>`).join("")}
    </svg><div class="ovr-tip" hidden></div></div>
    ${showMadden ? '<div class="ovr-legend"><span>League overall</span><span class="is-madden">Madden overall</span></div>' : ""}`;
  const svg = box.querySelector("svg"), tip = box.querySelector(".ovr-tip"), cross = box.querySelector(".ovr-cross");
  svg.addEventListener("pointermove", (event) => {
    const rect = svg.getBoundingClientRect();
    const px = ((event.clientX - rect.left) / rect.width) * W;
    const i = Math.max(0, Math.min(slots, Math.round(((px - L) / (W - L - R)) * slots)));
    const r = rows[i];
    if (!r) { // a week EA hasn't released yet
      cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); cross.setAttribute("visibility", "visible");
      tip.innerHTML = `<strong>${ratingWeekLabel(i)}</strong><br>Not released yet`;
      tip.hidden = false;
      tip.style.left = `${(x(i) / W) * 100}%`;
      return;
    }
    cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); cross.setAttribute("visibility", "visible");
    const sign = (v) => (v > 0 ? `+${v}` : String(v));
    tip.innerHTML = `<strong>${r.week ? ratingWeekLabel(r.week) : "Launch ratings"}</strong><br>League overall ${r.overall}` +
      (r.madden !== r.overall ? `<br>Madden ${r.madden} (${sign(r.madden - r.overall)} waiting)` : "") +
      (r.change ? `<br>Change ${sign(r.change)}${r.state === "auto" ? " · updated automatically" : r.state === "elected" ? " · updated" : " · waiting"}` : "") +
      (r.note ? `<br>${escapeHtml(r.note)}` : "");
    tip.hidden = false;
    tip.style.left = `${(x(i) / W) * 100}%`;
  });
  svg.addEventListener("pointerleave", () => { tip.hidden = true; cross.setAttribute("visibility", "hidden"); });
  // Click a week on the chart to see his attributes that week.
  svg.style.cursor = "pointer";
  svg.addEventListener("click", (event) => {
    const rect = svg.getBoundingClientRect();
    const i = Math.max(0, Math.min(slots, Math.round(((((event.clientX - rect.left) / rect.width) * W - L) / (W - L - R)) * slots)));
    if (i <= last) openAttributes(entry, i);
  });
  renderAttributesBar(entry, box, rows.map((r) => r.week));
}

// ---- Madden attributes by week (ea-attributes/<id % 64>.json, written by tools/ea_ratings.py) ----
const attrShards = new Map();
async function attributesFor(maddenId) {
  const n = Number(maddenId) % 64;
  if (!attrShards.has(n)) attrShards.set(n, fetch(`ea-attributes/${n}.json`, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null));
  const shard = await attrShards.get(n);
  if (!shard) return null;
  return { keys: shard.keys, labels: shard.labels, weeks: shard.players?.[String(maddenId)] || {} };
}

function renderAttributesBar(entry, box, weeks) {
  const id = entry.player.profile?.maddenId;
  const bar = document.createElement("div");
  bar.className = "ovr-attr-bar";
  if (!id) {
    bar.innerHTML = '<p class="ovr-attr-note">No Madden ID on his profile yet, so his attributes can\'t be looked up. It\'s filled in by Admin › Player Details › Madden ratings, or type it in his bio.</p>';
    box.append(bar);
    return;
  }
  const label = document.createElement("label");
  label.textContent = "Attributes for ";
  const select = document.createElement("select");
  select.id = "ovr-attr-week";
  for (const w of [...weeks].reverse()) select.append(new Option(w === 0 ? "Launch" : ratingWeekLabel(w), String(w)));
  label.append(select);
  const button = document.createElement("button");
  button.type = "button";
  button.className = "workspace-button";
  button.textContent = "View attributes";
  button.addEventListener("click", () => openAttributes(entry, Number(select.value)));
  const hint = document.createElement("span");
  hint.className = "ovr-attr-note";
  hint.textContent = "or click a week on the chart";
  bar.append(label, button, hint);
  box.append(bar);
}

async function openAttributes(entry, week) {
  let dialog = document.querySelector("#ovr-attr-dialog");
  if (!dialog) {
    dialog = document.createElement("dialog");
    dialog.id = "ovr-attr-dialog";
    dialog.className = "ovr-attr-dialog";
    dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
    document.body.append(dialog);
  }
  const title = `${entry.player.name} · ${week === 0 ? "Launch" : ratingWeekLabel(week)} attributes`;
  dialog.innerHTML = `<div class="ovr-attr-head"><h3>${escapeHtml(title)}</h3><button type="button" class="workspace-button" data-close>Close</button></div><p class="ovr-attr-note">Loading…</p>`;
  dialog.querySelector("[data-close]").addEventListener("click", () => dialog.close());
  if (!dialog.open) dialog.showModal();
  const data = await attributesFor(entry.player.profile?.maddenId);
  const now = data?.weeks?.[String(week)];
  const body = dialog.querySelector(".ovr-attr-note");
  if (!now) {
    body.textContent = location.protocol === "file:" ? "Attributes can't be read when the site is opened from files on your computer; open it from the GitHub Pages site."
      : data ? "EA has no attributes for him in that release." : "The attribute files aren't on the site yet. Run the EA Madden ratings fetch (Admin › Player Details).";
    return;
  }
  // Compare with the release before this one that has him.
  const earlier = Object.keys(data.weeks).map(Number).filter((w) => w < week).sort((a, b) => b - a)[0];
  const before = earlier === undefined ? null : data.weeks[String(earlier)];
  const at = (key) => { const i = data.keys.indexOf(key); return i < 0 ? null : { value: now[i], change: before && now[i] != null && before[i] != null ? now[i] - before[i] : 0 }; };
  const changed = data.keys.filter((k) => !["overall", "runningStyle"].includes(k) && at(k)?.change).length;
  const weekName = week === 0 ? "Launch Ratings" : `${ratingWeekLabel(week)} Ratings`;
  const [first, ...rest] = entry.player.name.split(" ");
  const profile = playerProfile(entry.player);
  const season = seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0];
  const position = entry.player.seasons?.[season]?.position || profile.positions || "";
  const team = entry.teamId && entry.teamId !== freeAgentTeamId ? nflTeams.find((t) => t.id === entry.teamId)?.name : "Free agent";
  const ovr = at("overall")?.value ?? ratingTimeline(officeData, season, entry.player.id)[week]?.madden;
  const photo = profilePhotoSrc(profile);
  // EA's own groups and order (Madden ratings page).
  const groups = [
    [["General", ["speed", "acceleration", "strength", "agility", "awareness", "jumping", "injury", "stamina", "toughness"]],
     ["Defense", ["tackle", "powerMoves", "finesseMoves", "blockShedding", "pursuit", "playRecognition", "manCoverage", "zoneCoverage", "hitPower", "press"]]],
    [["Ballcarrier", ["carrying", "breakTackle", "trucking", "changeOfDirection", "bCVision", "stiffArm", "spinMove", "jukeMove", "breakSack"]],
     ["Receiving", ["catching", "spectacularCatch", "catchInTraffic", "shortRouteRunning", "mediumRouteRunning", "deepRouteRunning", "release"]]],
    [["Blocking", ["runBlock", "passBlock", "impactBlocking", "runBlockPower", "runBlockFinesse", "passBlockPower", "passBlockFinesse", "leadBlock"]],
     ["Kicking", ["kickPower", "kickAccuracy", "kickReturn"]]],
    [["Passing", ["throwPower", "throwUnderPressure", "throwAccuracyShort", "throwAccuracyMid", "throwAccuracyDeep", "throwOnTheRun", "playAction"]]]
  ];
  const labelOf = (k) => ({ bCVision: "BC Vision", throwOnTheRun: "Throw on the Run" })[k] || data.labels[data.keys.indexOf(k)] || k;
  const tone = (v) => (v >= 70 ? "is-high" : v >= 50 ? "is-mid" : "is-low");
  dialog.innerHTML = `<button type="button" class="ovr-attr-close" data-close aria-label="Close">×</button>
    <div class="ea-card-layout">
      <aside class="ea-side">
        <div class="ea-card">${photo ? `<img src="${escapeHtml(photo)}" alt="" referrerpolicy="no-referrer">` : `<span class="ea-card-initials">${escapeHtml(entry.player.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join(""))}</span>`}
          <span class="ea-card-ovr">${ovr ?? "—"}<small>OVR</small></span></div>
        <dl class="ea-facts">
          ${position ? `<div><dt>Position</dt><dd>${escapeHtml(position)}</dd></div>` : ""}
          <div><dt>Team</dt><dd>${escapeHtml(team || "—")}</dd></div>
          ${profile.height ? `<div><dt>Height</dt><dd>${escapeHtml(profile.height)}</dd></div>` : ""}
          ${profile.weight ? `<div><dt>Weight</dt><dd>${profile.weight} lb</dd></div>` : ""}
        </dl>
      </aside>
      <div class="ea-main">
        <p class="ea-week">${escapeHtml(weekName)}</p>
        <h3 class="ea-name"><span>${escapeHtml(first)}</span>${escapeHtml(rest.join(" ") || "")}</h3>
        <div class="ea-tools"><p class="ovr-attr-note">${before ? `${changed ? `${changed} attribute${changed === 1 ? "" : "s"} changed` : "No attributes changed"} since ${earlier === 0 ? "Launch" : ratingWeekLabel(earlier)}.` : "Launch ratings (nothing earlier to compare)."}</p>
          <label class="ovr-attr-toggle"><input type="checkbox"> Only show changes</label></div>
        <div class="ea-panel">${groups.map((col) => `<div class="ea-col">${col.map(([title, keys]) => `<section class="ea-group"><h4>${title}</h4>${keys.map((k) => {
          const r = at(k);
          if (!r || r.value == null) return "";
          const delta = r.change ? `<em class="${r.change > 0 ? "is-up" : "is-down"}">${r.change > 0 ? "+" : "−"}${Math.abs(r.change)}</em>` : "";
          return `<div class="ea-row${r.change ? " is-changed" : ""}"><span>${escapeHtml(labelOf(k))}</span>${delta}<strong>${r.value}</strong><i class="${tone(r.value)}" style="width:${Math.max(2, Math.min(100, r.value))}%"></i></div>`;
        }).join("")}</section>`).join("")}</div>`).join("")}</div>
      </div>
    </div>`;
  dialog.querySelector("[data-close]").addEventListener("click", () => dialog.close());
  dialog.querySelector(".ovr-attr-toggle input").addEventListener("change", (e) => dialog.querySelector(".ea-panel").classList.toggle("only-changed", e.target.checked));
}

// Commissioner: type a player's overall by hand (players the Madden ratings site doesn't list, but who are in the game).
function renderOverallEdit(entry, season) {
  let form = document.querySelector("#player-ovr-edit");
  const allowed = canSave && typeof siteIsCommissioner === "function" && siteIsCommissioner();
  if (!allowed) { form?.remove(); return; }
  if (!form) {
    form = document.createElement("form");
    form.id = "player-ovr-edit";
    form.className = "ovr-edit";
    document.querySelector("#player-ovr").after(form);
  }
  const week = ratingLatestWeek(officeData, season);
  const now = ratingTimeline(officeData, season, entry.player.id)[week];
  const notInMadden = ratingsSeason(officeData, season)?.links?.[entry.player.id] === "";
  form.innerHTML = `<label><span>Set overall</span><input type="number" min="0" max="99" step="1" required name="ovr" value="${now.madden ?? ""}" aria-label="Overall"></label>
    <button type="submit" class="workspace-button">Save overall</button>
    <p class="ovr-edit-note">Commissioner only. ${now.overall === null ? "Sets his starting overall." : week ? `Counts right away as of ${ratingWeekLabel(week)} (no upgrade pick needed).` : "Sets his starting overall."}${notInMadden ? " He's marked not in Madden, so the EA ratings import won't change him." : now.overall !== null ? " If he's in the EA ratings file, the next import can change it back." : ""}</p>`;
  form.onsubmit = (event) => {
    event.preventDefault();
    const value = Math.round(Number(form.ovr.value));
    const result = setManualOverall(officeData, season, entry.player.id, value);
    if (result.error) { statusEl.textContent = result.error; return; }
    save(`${entry.player.name}: ${result.text}`);
    render(); // header OVR, stat line and chart
  };
}

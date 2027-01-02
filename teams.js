const officeStorageKey = "nothingbutfootball-front-office-v1";
const nflTeams = [
  { id: "ARI", name: "Arizona Cardinals", logo: "ari" },
  { id: "ATL", name: "Atlanta Falcons", logo: "atl" },
  { id: "BAL", name: "Baltimore Ravens", logo: "bal" },
  { id: "BUF", name: "Buffalo Bills", logo: "buf" },
  { id: "CAR", name: "Carolina Panthers", logo: "car" },
  { id: "CHI", name: "Chicago Bears", logo: "chi" },
  { id: "CIN", name: "Cincinnati Bengals", logo: "cin" },
  { id: "CLE", name: "Cleveland Browns", logo: "cle" },
  { id: "DAL", name: "Dallas Cowboys", logo: "dal" },
  { id: "DEN", name: "Denver Broncos", logo: "den" },
  { id: "DET", name: "Detroit Lions", logo: "det" },
  { id: "GB", name: "Green Bay Packers", logo: "gb" },
  { id: "HOU", name: "Houston Texans", logo: "hou" },
  { id: "IND", name: "Indianapolis Colts", logo: "ind" },
  { id: "JAX", name: "Jacksonville Jaguars", logo: "jax" },
  { id: "KC", name: "Kansas City Chiefs", logo: "kc" },
  { id: "LV", name: "Las Vegas Raiders", logo: "lv" },
  { id: "LAC", name: "Los Angeles Chargers", logo: "lac" },
  { id: "LAR", name: "Los Angeles Rams", logo: "lar" },
  { id: "MIA", name: "Miami Dolphins", logo: "mia" },
  { id: "MIN", name: "Minnesota Vikings", logo: "min" },
  { id: "NE", name: "New England Patriots", logo: "ne" },
  { id: "NO", name: "New Orleans Saints", logo: "no" },
  { id: "NYG", name: "New York Giants", logo: "nyg" },
  { id: "NYJ", name: "New York Jets", logo: "nyj" },
  { id: "PHI", name: "Philadelphia Eagles", logo: "phi" },
  { id: "PIT", name: "Pittsburgh Steelers", logo: "pit" },
  { id: "SF", name: "San Francisco 49ers", logo: "sf" },
  { id: "SEA", name: "Seattle Seahawks", logo: "sea" },
  { id: "TB", name: "Tampa Bay Buccaneers", logo: "tb" },
  { id: "TEN", name: "Tennessee Titans", logo: "ten" },
  { id: "WAS", name: "Washington Commanders", logo: "wsh" }
];

// ---- Who's signed in, and what they may change (nfl.nbn.today) ----
// On nfl.nbn.today the host sets window.nbnfl: { name, access: "commissioner" | "member" | "viewer", canEdit,
// isCommissioner, member, teamId, role, signInUrl }. Anywhere else (a local copy, GitHub Pages, Claude) there's no
// sign-in, so everyone has full access.
// Who may save on each page:
//   commissioners — everything;
//   GMs ("member") — their own team's page (team.html?team=XXX) and the member pages (free agency, waivers, trade block,
//     draft room, betting, media, home page); their own team only in "which team" pickers;
//   viewers — nothing.
// Admin pages and league-wide pages (stats, standings, schedule, awards, records…) are commissioner-only.
const siteLocalMe = { name: null, access: "commissioner", isCommissioner: true, canEdit: true, teamId: null, role: null, local: true };
const siteMe = () => window.nbnfl || siteLocalMe;
const siteHosted = () => Boolean(window.nbnfl);
// Commissioners: whoever the sign-in server marks as one, plus Co-Commissioners (the server signs them in as members
// with the Co-Commissioner role, either from nbn.today or on their Members entry). They see and use the Admin pages.
// Edit access isn't required to see the Admin pages: the sign-in server may give a Co-Commissioner view-only access,
// and siteMayEditPage still checks canEdit before anything can be saved.
const siteIsCoCommissioner = () => !siteMe().isCommissioner && Boolean(siteMe().name) &&
  siteMyRoles().some((r) => /^co[\s-]*commish|^co[\s-]*commissioner$/i.test(r));
const siteIsCommissioner = () => Boolean(siteMe().isCommissioner) || siteIsCoCommissioner();
// The Commissioner proper (not a Co-Commissioner): the site owner, or a member whose role is Commissioner.
const siteIsHeadCommissioner = () => Boolean(siteMe().isCommissioner) && !/co[\s-]*commissioner/i.test(siteMe().role || "");
const siteCanManageTeam = (teamId) => siteIsCommissioner() ||
  (siteMe().access === "member" && siteMe().canEdit !== false && Boolean(teamId) && String(siteMe().teamId || "").toUpperCase() === String(teamId).toUpperCase());
// Roster moves by a team's General Manager or Coach wait for an OK from that team's Owner, a Co-Commissioner or the
// Commissioner (see holdRosterMoves in league-core.js). Consultants and Owners save as before.
// The signed-in person's roles: the one the sign-in server gives, plus any others on their Members entry (a member can
// have several, e.g. General Manager and Owner).
function siteMyRoles() {
  const roles = [String(siteMe().role || "").trim()].filter(Boolean);
  try {
    // Their Members entry: by the member id the sign-in server sends, else by their sign-in name.
    const id = window.nbnfl?.member?.id;
    const name = String(siteMe().name || window.nbnfl?.member?.name || "").trim().toLowerCase();
    const list = siteStoredOfficeRaw()?.members || [];
    const entry = (id && list.find((m) => m.id === id)) || (name && list.find((m) => String(m.name || "").trim().toLowerCase() === name)) || null;
    for (const r of [entry?.role, ...(Array.isArray(entry?.roles) ? entry.roles : [])]) if (r && !roles.includes(String(r).trim())) roles.push(String(r).trim());
  } catch { /* just the server's role */ }
  return roles;
}
const siteRoleIs = (pattern) => siteMyRoles().some((r) => pattern.test(r));
// A GM or Coach's roster moves wait for an Owner's OK, unless they're an Owner (or a commissioner) themselves.
const siteNeedsMoveApproval = () => siteHosted() && !siteIsCommissioner() && siteMe().access === "member" &&
  siteRoleIs(/^(general\s*manager|gm|coach)$/i) && !siteRoleIs(/^owner$/i);
const siteMayApproveMoves = (teamId) => siteIsCommissioner() ||
  (siteMe().access === "member" && siteMe().canEdit !== false && siteRoleIs(/^owner$/i) && Boolean(teamId) &&
   String(siteMe().teamId || "").toUpperCase() === String(teamId).toUpperCase());
// A team's depth chart is private: only its own GMs and the commissioner can see it.
const siteMaySeeDepthChart = (teamId) => siteCanManageTeam(teamId);
const sitePage = (location.pathname.split("/").pop() || "index.html").toLowerCase();
const siteAdminPages = new Set(["admin.html", "admin-trades.html", "admin-fa-offers.html", "admin-restructures.html", "admin-extensions.html",
  "admin-schedule.html", "notifications.html", "site-appearance.html", "admin-headshots.html", "injury-reviews.html", "draft-picks.html", "stream-updates.html", "upgrade-updates.html", "fill-roster.html", "members.html", "admin-top-players.html", "admin-ppe.html"]);
const siteCommissionerPages = new Set([...siteAdminPages, "stats.html", "standings.html", "schedule.html", "awards.html", "record-book.html",
  "game-log.html", "boxscore.html", "transactions.html", "injuries.html", "contracts.html", "career-stats.html", "drafts.html", "retired.html",
  "super-bowls.html", "minimum-spending.html", "cap-compliance.html", "player.html", "cap-summary.html", "roster-breakdown.html", "draft.html", "comp-picks.html"]);
const siteTeamOnPage = () => {
  try { if (typeof activeTeamId !== "undefined" && activeTeamId) return activeTeamId; } catch { /* not the team page */ }
  return new URLSearchParams(location.search).get("team")?.toUpperCase() || null;
};
function siteMayEditPage() {
  const me = siteMe();
  if (me.canEdit === false) return false;
  if (siteIsCommissioner()) return true;
  // The draft room: members save there too (an Owner's pick, a GM's or Coach's suggestion); draft-room.js decides
  // what each role can do. Running the draft stays with the commissioners.
  if (sitePage === "draft.html") return me.access === "member";
  if (siteCommissionerPages.has(sitePage)) return false;
  if (sitePage === "team.html") return siteCanManageTeam(siteTeamOnPage());
  return me.access === "member";
}
// Members only get their own team in "which team" pickers (claims, signings, trade block posts).
function siteLimitTeamSelect(select) {
  if (!select) return;
  // Commissioners can pick any team, but start on the team they're listed under (when nothing else is picked).
  if (siteIsCommissioner()) { siteDefaultTeamSelect(select); return; }
  const mine = String(siteMe().teamId || "").toUpperCase();
  for (const option of [...select.options]) if (option.value && option.value !== mine) option.remove();
  if ([...select.options].some((o) => o.value === mine)) select.value = mine;
}
// A picture shown big in a popup (a jersey, …): click outside it, the × or press Esc to close.
function siteImagePopup(src, caption = "") {
  let dialog = document.querySelector("#site-image-popup");
  if (!dialog) {
    dialog = document.createElement("dialog");
    dialog.id = "site-image-popup";
    dialog.className = "site-image-popup";
    const close = document.createElement("button");
    close.type = "button";
    close.className = "site-image-popup-close";
    close.textContent = "×";
    close.setAttribute("aria-label", "Close");
    close.addEventListener("click", () => dialog.close());
    const img = document.createElement("img");
    const cap = document.createElement("p");
    dialog.append(close, img, cap);
    dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
    document.body.append(dialog);
  }
  dialog.querySelector("img").src = src;
  dialog.querySelector("img").alt = caption;
  dialog.querySelector("p").textContent = caption;
  dialog.querySelector("p").hidden = !caption;
  if (!dialog.open) dialog.showModal();
}
// Picks the signed-in member's own team in a team dropdown, unless another team is already picked.
function siteDefaultTeamSelect(select) {
  if (!select || select.value) return;
  const mine = String(siteMe().teamId || "").toUpperCase();
  if (mine && [...select.options].some((o) => o.value === mine)) select.value = mine;
}
// A short note when a change couldn't be saved because this person can't edit here.
let siteBlockedNoteTimer = null;
function siteNoteBlocked() {
  let note = document.querySelector("#site-blocked-note");
  if (!note) {
    note = document.createElement("div");
    note.id = "site-blocked-note";
    note.className = "site-blocked-note";
    note.setAttribute("role", "status");
    document.body.append(note);
  }
  const me = siteMe();
  note.textContent = me.access === "viewer" || me.canEdit === false
    ? `View only: ${me.name ? "your account" : "you're signed out, so"} can't make changes. Nothing was saved.`
    : sitePage === "team.html" ? "You can only make changes on your own team's page. Nothing was saved." : "Only the commissioner can change this page. Nothing was saved.";
  note.hidden = false;
  clearTimeout(siteBlockedNoteTimer);
  siteBlockedNoteTimer = setTimeout(() => { note.hidden = true; }, 6000);
}
// If the host's answer about who's signed in changes what this page allows, reload so every control matches.
(() => {
  const key = () => `${siteMe().access}|${siteMe().canEdit}|${siteMe().teamId}`;
  let before = key();
  window.addEventListener("nbnfl-identity", () => { if (key() !== before) { before = key(); location.reload(); } });
})();
if (siteHosted() && !siteIsCommissioner()) document.documentElement.classList.add("site-not-commissioner");
if (siteHosted() && !siteMayEditPage()) document.documentElement.classList.add("site-cannot-edit");


const teamsDropdown = document.querySelector("#teams-dropdown");
if (teamsDropdown) {
  for (const team of nflTeams) {
    const link = document.createElement("a");
    link.className = "team-menu-link";
    link.href = `team.html?team=${encodeURIComponent(team.id)}`;
    link.setAttribute("role", "menuitem");

    const logoWrap = document.createElement("span");
    logoWrap.className = "team-menu-logo";
    logoWrap.setAttribute("aria-hidden", "true");
    const initials = document.createElement("span");
    initials.className = "team-menu-fallback";
    initials.textContent = team.id;
    const image = document.createElement("img");
    image.src = `https://a.espncdn.com/i/teamlogos/nfl/500/${team.logo}.png`;
    image.alt = "";
    image.loading = "lazy";
    image.addEventListener("error", () => {
      image.hidden = true;
      initials.hidden = false;
    }, { once: true });
    initials.hidden = true;
    logoWrap.append(image, initials);

    const name = document.createElement("span");
    name.textContent = team.name.slice(team.name.lastIndexOf(" ") + 1);
    const abbreviation = document.createElement("small");
    abbreviation.textContent = team.id;
    link.append(logoWrap, name, abbreviation);
    teamsDropdown.append(link);
  }
}

const teamsMenu = document.querySelector(".teams-menu");
const teamsTrigger = document.querySelector(".teams-trigger");
// In the desktop sidebar, menu groups stay open until their own button is clicked again.
const sidebarLayout = window.matchMedia("(min-width: 1181px)");
const adminMenu = document.querySelector(".admin-menu:not(.season-menu)");
// The Admin menu is for commissioners and co-commissioners. Checked again once this script has run (a Co-Commissioner
// role on a Members entry is read from the saved league) and when the league data changes.
if (adminMenu) {
  const showAdminMenu = () => { adminMenu.hidden = !siteIsCommissioner(); };
  showAdminMenu();
  // Again once the league data has loaded from the server (a Members-page role is read from it).
  for (const ms of [0, 1500, 5000]) setTimeout(showAdminMenu, ms);
  window.addEventListener("storage", (event) => { if (event.key === officeStorageKey) showAdminMenu(); });
}
const adminTrigger = adminMenu?.querySelector(".admin-trigger");
const adminDropdown = document.querySelector("#admin-dropdown");
const mobileMenuToggle = document.querySelector(".menu-toggle");
const siteNavigation = document.querySelector("#primary-nav");

function closeTeamsMenu() {
  if (!teamsMenu || !teamsTrigger) return;
  teamsMenu.classList.remove("is-open");
  teamsTrigger.setAttribute("aria-expanded", "false");
}

if (teamsMenu && teamsTrigger) {
  teamsTrigger.addEventListener("click", () => {
    const open = teamsTrigger.getAttribute("aria-expanded") === "true";
    teamsTrigger.setAttribute("aria-expanded", String(!open));
    teamsMenu.classList.toggle("is-open", !open);
  });
  teamsDropdown.setAttribute("role", "menu");
  teamsTrigger.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      teamsTrigger.setAttribute("aria-expanded", "true");
      teamsMenu.classList.add("is-open");
      teamsDropdown.querySelector("a")?.focus();
    }
  });
  teamsMenu.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeTeamsMenu();
      teamsTrigger.focus();
    }
  });
  document.addEventListener("click", (event) => {
    if (!teamsMenu.contains(event.target)) closeTeamsMenu();
  });
}

function closeAdminMenu() {
  if (!adminMenu || !adminTrigger) return;
  adminMenu.classList.remove("is-open");
  adminTrigger.setAttribute("aria-expanded", "false");
}

if (adminMenu && adminTrigger && adminDropdown) {
  adminTrigger.addEventListener("click", () => {
    const open = adminTrigger.getAttribute("aria-expanded") === "true";
    adminTrigger.setAttribute("aria-expanded", String(!open));
    adminMenu.classList.toggle("is-open", !open);
  });
  adminDropdown.setAttribute("role", "menu");
  adminTrigger.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      adminTrigger.setAttribute("aria-expanded", "true");
      adminMenu.classList.add("is-open");
      adminDropdown.querySelector("a")?.focus();
    }
  });
  adminMenu.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeAdminMenu();
      adminTrigger.focus();
    }
  });
  document.addEventListener("click", (event) => {
    if (!adminMenu.contains(event.target) && !sidebarLayout.matches) closeAdminMenu();
  });
}

// Grouped dropdowns ("Front Office", "Season Information", "League History"): every .season-menu works the same way.
const groupMenus = [...document.querySelectorAll(".season-menu")].map((menu) => ({
  menu, trigger: menu.querySelector(".season-trigger"), dropdown: menu.querySelector(".season-dropdown")
})).filter(({ trigger, dropdown }) => trigger && dropdown);
function closeGroupMenu({ menu, trigger }) {
  menu.classList.remove("is-open");
  trigger.setAttribute("aria-expanded", "false");
}
function closeSeasonMenu() { groupMenus.forEach(closeGroupMenu); }
for (const group of groupMenus) {
  const { menu, trigger, dropdown } = group;
  dropdown.setAttribute("role", "menu");
  trigger.addEventListener("click", () => {
    const open = trigger.getAttribute("aria-expanded") === "true";
    if (!sidebarLayout.matches) groupMenus.forEach((other) => { if (other !== group) closeGroupMenu(other); });
    trigger.setAttribute("aria-expanded", String(!open));
    menu.classList.toggle("is-open", !open);
  });
  trigger.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      trigger.setAttribute("aria-expanded", "true");
      menu.classList.add("is-open");
      dropdown.querySelector("a")?.focus();
    }
  });
  menu.addEventListener("keydown", (event) => {
    if (event.key === "Escape") { closeGroupMenu(group); trigger.focus(); }
  });
  document.addEventListener("click", (event) => {
    if (!menu.contains(event.target) && !sidebarLayout.matches) closeGroupMenu(group);
  });
}
// Collapse button for the desktop sidebar (icons only when collapsed). Remembered in this browser.
const collapseKey = "nbf-sidebar-collapsed";
const siteHeader = document.querySelector(".site-header");
function setSidebarCollapsed(collapsed, remember = true) {
  document.documentElement.classList.toggle("nav-collapsed", collapsed);
  const button = document.querySelector(".sidebar-collapse");
  if (button) {
    button.setAttribute("aria-expanded", String(!collapsed));
    button.setAttribute("aria-label", collapsed ? "Expand sidebar" : "Collapse sidebar");
    button.title = collapsed ? "Expand sidebar" : "Collapse sidebar";
    button.querySelector(".sidebar-collapse-label").textContent = collapsed ? "Expand" : "Collapse";
  }
  if (remember) { try { localStorage.setItem(collapseKey, collapsed ? "1" : "0"); } catch { /* storage unavailable */ } }
}
if (siteHeader) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "sidebar-collapse";
  button.setAttribute("aria-controls", "primary-nav");
  const icon = document.createElement("span");
  icon.className = "sidebar-collapse-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = "«";
  const label = document.createElement("span");
  label.className = "sidebar-collapse-label";
  button.append(icon, label);
  // One quiet "saved in this browser" note in the sidebar instead of a notice on every page.
  const local = document.createElement("span");
  local.className = "sidebar-local-note";
  local.tabIndex = 0;
  const me = siteMe();
  const labelText = !siteHosted() ? "Saved in this browser"
    : !me.name ? "Signed out · view only"
    : me.canEdit === false ? `${me.name} · view only`
    : `${me.name} · ${siteIsCoCommissioner() ? "Co-Commissioner" : me.isCommissioner ? "Commissioner" : me.teamId ? `${me.teamId} ${me.role || "GM"}` : me.role || "Member"}`;
  local.title = !siteHosted()
    ? "Edits are saved in this browser only. This workspace has no league sync or live NFL data. Use Export backup in Admin to keep a copy."
    : !me.name ? "Sign in at nbn.today to make changes. Everything here is the shared league."
    : me.canEdit === false ? "You can look at everything, but your account can't make changes. Ask a commissioner to add you on the Members page."
    : siteIsCommissioner() ? `${siteIsCoCommissioner() ? "Co-Commissioner" : "Commissioner"}: you can change everything. Changes are saved for the whole league.`
    : `You can manage the ${me.teamId || "your"} team page, put in claims and offers, and use the member pages. Admin and league-wide pages are view only. Changes are saved for the whole league.`;
  local.setAttribute("aria-label", local.title);
  local.classList.toggle("is-shared", siteHosted());
  local.classList.toggle("is-view-only", siteHosted() && (!me.name || me.canEdit === false));
  local.innerHTML = '<i aria-hidden="true"></i><span class="sidebar-local-label"></span>';
  local.querySelector(".sidebar-local-label").textContent = labelText;
  if (siteHosted() && !me.name && me.signInUrl) { local.style.cursor = "pointer"; local.addEventListener("click", () => { location.href = me.signInUrl; }); }
  // Log in (signed out) / Account (signed in) at nbn.today, at the bottom of the sidebar.
  const login = document.createElement("a");
  const signedIn = siteHosted() && Boolean(me.name);
  login.className = `sidebar-login${signedIn ? " is-signed-in" : ""}`;
  login.href = me.signInUrl || "https://nbn.today/";
  login.innerHTML = '<span class="sidebar-login-icon" aria-hidden="true"></span><span class="nav-label"></span>';
  login.querySelector(".nav-label").textContent = signedIn ? "Account" : "Log in";
  login.title = signedIn ? `Signed in as ${me.name}. Manage your account at nbn.today.` : "Log in at nbn.today to make changes for your team.";
  siteHeader.append(local, login, button);
  button.addEventListener("click", () => setSidebarCollapsed(!document.documentElement.classList.contains("nav-collapsed")));
  // Hover names for icons while collapsed.
  siteHeader.querySelectorAll(".primary-nav > a, .teams-trigger, .admin-trigger").forEach((item) => {
    const name = item.querySelector(".nav-label")?.textContent.trim();
    if (name && !item.title) item.title = name;
  });
  let saved = false;
  try { saved = localStorage.getItem(collapseKey) === "1"; } catch { /* storage unavailable */ }
  setSidebarCollapsed(saved, false);
  // Opening a group (not Teams) from the collapsed sidebar expands it first.
  siteHeader.addEventListener("click", (event) => {
    if (!sidebarLayout.matches || !document.documentElement.classList.contains("nav-collapsed")) return;
    if (event.target.closest(".admin-trigger")) setSidebarCollapsed(false);
  }, true);
}

// Site theme picker (bottom of the sidebar / mobile bar): NBNFL (navy), Dark (gray), Light, Neon, the seasonal
// themes, then the 32 NFL team themes. Remembered in this browser. Team themes use theme-team.css, where every NBNFL blue is a --tm-RRGGBB
// variable; the variables are worked out here from the team's colors and also saved so each page's head script
// can apply them before it paints.
const themeKey = "nbf-theme";
const themeVarsKey = "nbf-theme-vars";
const themeModes = [
  { id: "dark", label: "NBNFL", color: "#071a33", swatch: ["#071a33", "#8fd0ff"] },
  { id: "gray", label: "Dark", color: "#18191b", swatch: ["#18191b", "#d5d7db"] },
  { id: "light", label: "Light", color: "#ffffff", swatch: ["#ffffff", "#0c2b50"] },
  // ESPN: ESPN.com's look (gray page, white cards, near-black text, red accents, dark sidebar); theme-espn.css.
  { id: "espn", label: "ESPN", color: "#121213", swatch: ["#ffffff", "#dd0000"] },
  // Neon: violet-black surfaces, hot pink accents, cyan secondary text; theme-neon.css adds the glow and haze.
  { id: "neon", label: "Neon", color: "#0b0318", swatch: ["#ff2bd6", "#00e5ff"],
    palette: { base: "#2a0a5e", accent: "#ff3fd8", textHue: 186, textSat: 1.5, surfaceLight: 0.72 } }
];
// Seasonal themes: holiday colors (same --tm- variables as team themes); theme-seasonal.css adds the decorations
// (falling snow, leaves, bats, confetti, twinkling lights) and a little holiday mark by the logo.
const seasonalThemes = [
  { id: "season-halloween", label: "Halloween", color: "#140a1f", swatch: ["#2a1240", "#ff7518"],
    palette: { base: "#2a1240", accent: "#ff7518", textHue: 28, textSat: 0.55, surfaceLight: 0.8 } },
  { id: "season-thanksgiving", label: "Thanksgiving", color: "#1f1208", swatch: ["#5a3214", "#f0a830"],
    palette: { base: "#5a3214", accent: "#f0a830", textHue: 36, textSat: 0.5, surfaceLight: 0.85 } },
  { id: "season-hanukkah", label: "Hanukkah", color: "#06183a", swatch: ["#0d3b8c", "#dbe8ff"],
    palette: { base: "#0d3b8c", accent: "#bcd6ff" } },
  { id: "season-christmas", label: "Christmas", color: "#06210f", swatch: ["#0f5a32", "#ff4d4d"],
    palette: { base: "#0f5a32", accent: "#ff5a5a", textHue: 140, textSat: 0.45 } },
  { id: "season-newyear", label: "New Year", color: "#0b0b1c", swatch: ["#1b1b3a", "#f5c542"],
    palette: { base: "#1b1b3a", accent: "#f5c542", textHue: 46, textSat: 0.35, surfaceLight: 0.8 } }
];
// base: the color the page surfaces are tinted with; accent: links, highlights and active states.
const teamThemePalettes = {
  ARI: ["#97233f", "#ffb612"], ATL: ["#121212", "#e0283c"], BAL: ["#241773", "#c9a227"], BUF: ["#00338d", "#e0283c"],
  CAR: ["#121212", "#0085ca"], CHI: ["#0b162a", "#e8590c"], CIN: ["#121212", "#fb4f14"], CLE: ["#311d00", "#ff3c00"],
  DAL: ["#003594", "#b0b7bc"], DEN: ["#002244", "#fb4f14"], DET: ["#0076b6", "#b0b7bc"], GB: ["#203731", "#ffb612"],
  HOU: ["#03202f", "#e0283c"], IND: ["#002c5f", "#a2aaad"], JAX: ["#006778", "#d7a22a"], KC: ["#e31837", "#ffb81c"],
  LV: ["#121212", "#a5acaf"], LAC: ["#0080c6", "#ffc20e"], LAR: ["#003594", "#ffd100"], MIA: ["#008e97", "#fc4c02"],
  MIN: ["#4f2683", "#ffc62f"], NE: ["#002244", "#e0283c"], NO: ["#121212", "#d3bc8d"], NYG: ["#0b2265", "#e0283c"],
  NYJ: ["#125740", "#ffffff"], PHI: ["#004c54", "#a5acad"], PIT: ["#121212", "#ffb612"], SF: ["#aa0000", "#b3995d"],
  SEA: ["#002244", "#69be28"], TB: ["#d50a0a", "#b1babf"], TEN: ["#0c2340", "#4b92db"], WAS: ["#5a1414", "#ffb612"]
};
const teamThemeColors = {"103261":[215,0.717,0.222,"s"],"142129":[203,0.344,0.12,"s"],"174477":[212,0.676,0.278,"s"],"334149":[202,0.177,0.243,"s"],"405057":[198,0.152,0.296,"s"],"013369":[211,0.981,0.208,"a"],"030c1a":[217,0.793,0.057,"s"],"06111f":[214,0.676,0.073,"s"],"071528":[215,0.702,0.092,"s"],"07162b":[215,0.72,0.098,"s"],"071a33":[214,0.759,0.114,"s"],"071d38":[213,0.778,0.124,"s"],"071f3c":[213,0.791,0.131,"s"],"081830":[216,0.714,0.11,"s"],"0a1424":[217,0.565,0.09,"s"],"0a1a30":[215,0.655,0.114,"s"],"0a2140":[214,0.73,0.145,"s"],"0a2647":[212,0.753,0.159,"s"],"0b1c33":[215,0.645,0.122,"s"],"0b1d36":[215,0.662,0.127,"s"],"0b1f3a":[214,0.681,0.135,"s"],"0b2342":[214,0.714,0.151,"s"],"0b2447":[215,0.732,0.161,"s"],"0b2645":[212,0.725,0.157,"s"],"0b2848":[211,0.735,0.163,"s"],"0c0f14":[218,0.25,0.063,"s"],"0c151b":[204,0.385,0.076,"s"],"0c2b50":[213,0.739,0.18,"s"],"0d1a2b":[214,0.536,0.11,"s"],"0d2344":[216,0.679,0.159,"s"],"0d2a4f":[214,0.717,0.18,"s"],"0d2d52":[212,0.726,0.186,"s"],"0e2548":[216,0.674,0.169,"s"],"0f1d33":[217,0.545,0.129,"s"],"0f3460":[213,0.73,0.218,"s"],"101a22":[207,0.36,0.098,"s"],"10233f":[216,0.595,0.155,"s"],"10335c":[212,0.704,0.212,"s"],"10335d":[213,0.706,0.214,"s"],"111b22":[205,0.333,0.1,"s"],"12294a":[215,0.609,0.18,"s"],"123f73":[212,0.729,0.261,"s"],"13284a":[217,0.591,0.182,"s"],"13305a":[215,0.651,0.214,"s"],"163a66":[213,0.645,0.243,"s"],"18262d":[200,0.304,0.135,"s"],"1b2a32":[201,0.299,0.151,"s"],"1b3e6e":[215,0.606,0.269,"s"],"1c3558":[215,0.517,0.227,"s"],"1c4d85":[212,0.652,0.316,"s"],"1d3152":[217,0.477,0.218,"s"],"1d3a5f":[214,0.532,0.243,"s"],"1d3d63":[213,0.547,0.251,"s"],"1d3d68":[214,0.564,0.261,"s"],"1d3f68":[213,0.564,0.261,"s"],"1d9bf0":[204,0.876,0.527,"s"],"1f3355":[218,0.466,0.227,"s"],"1f6fc5":[211,0.728,0.447,"s"],"22385c":[217,0.46,0.247,"s"],"23406a":[215,0.504,0.276,"s"],"23456c":[212,0.51,0.28,"s"],"24476f":[212,0.51,0.288,"s"],"263a5c":[218,0.415,0.255,"s"],"264a75":[213,0.51,0.304,"s"],"27466e":[214,0.477,0.292,"s"],"29363b":[197,0.18,0.196,"s"],"29363e":[203,0.204,0.202,"s"],"2a3647":[215,0.257,0.222,"s"],"2a4066":[218,0.417,0.282,"s"],"2f507c":[214,0.45,0.335,"s"],"31527a":[213,0.427,0.335,"s"],"39474e":[200,0.156,0.265,"s"],"3a4452":[215,0.171,0.275,"s"],"3a4658":[216,0.205,0.286,"s"],"3a4f6b":[214,0.297,0.324,"s"],"3b74d6":[218,0.654,0.535,"s"],"4f6b8f":[214,0.288,0.435,"s"],"4fa3ff":[211,1,0.655,"a"],"4fb4ff":[206,1,0.655,"a"],"54749b":[213,0.297,0.469,"s"],"56647a":[217,0.173,0.408,"s"],"5b8bd0":[215,0.555,0.586,"t"],"5f7fa6":[213,0.285,0.512,"s"],"6b7f99":[214,0.184,0.51,"s"],"6d8197":[211,0.168,0.51,"s"],"6d84a3":[214,0.227,0.533,"s"],"6f9fd8":[213,0.574,0.641,"t"],"7f93aa":[212,0.202,0.582,"t"],"7f93ad":[214,0.219,0.588,"t"],"7fb4ff":[215,1,0.749,"a"],"8aa0bd":[214,0.279,0.641,"t"],"8ba3c2":[214,0.311,0.653,"t"],"8ca5c5":[214,0.329,0.661,"t"],"8fa3bf":[215,0.273,0.655,"t"],"8fa6c4":[214,0.31,0.665,"t"],"8fc1ff":[213,1,0.78,"a"],"8fd0ff":[205,1,0.78,"a"],"9fb0c8":[215,0.272,0.704,"t"],"9fb3c8":[211,0.272,0.704,"t"],"9fb3cc":[213,0.306,0.712,"t"],"9fb4cf":[214,0.333,0.718,"t"],"9fb4d0":[214,0.343,0.72,"t"],"9fb6d4":[214,0.381,0.727,"t"],"9fd3ff":[208,1,0.812,"a"],"a7bdd7":[213,0.375,0.749,"t"],"b5c4d8":[214,0.31,0.778,"t"],"b8c7da":[214,0.315,0.788,"t"],"b9c6dc":[218,0.333,0.794,"t"],"b9c9de":[214,0.359,0.798,"t"],"c5d3e6":[215,0.398,0.837,"t"],"c5d5e8":[213,0.432,0.841,"t"],"c8d3e3":[216,0.325,0.837,"t"],"c9d1dc":[215,0.213,0.825,"t"],"c9d6e6":[213,0.367,0.845,"t"],"c9d6e8":[215,0.403,0.849,"t"],"c9d7ea":[215,0.44,0.853,"t"],"c9d8ea":[213,0.44,0.853,"t"],"cfd8e6":[217,0.315,0.857,"t"],"cfe0f3":[212,0.6,0.882,"t"],"d7e8ff":[215,1,0.922,"t"],"d8e4f2":[212,0.5,0.898,"t"],"d9dee5":[215,0.188,0.875,"t"],"dbe6f3":[213,0.5,0.906,"t"],"dbe6f5":[215,0.565,0.91,"t"],"dbe7f5":[212,0.565,0.91,"t"],"dce7f5":[214,0.556,0.912,"t"],"dfe5ee":[216,0.306,0.904,"t"],"e3ecf7":[213,0.556,0.929,"t"],"e4e9f0":[215,0.286,0.918,"t"],"e6eef9":[215,0.613,0.939,"t"],"e8edf3":[213,0.314,0.931,"t"],"e8eef8":[218,0.533,0.941,"t"],"e9ecef":[210,0.158,0.925,"t"],"eef1f5":[214,0.259,0.947,"t"],"eef1f6":[218,0.308,0.949,"t"],"f3f6fb":[217,0.5,0.969,"t"]}; // generated by tools/build-themes.js
const teamThemes = nflTeams.map(({ id, name }) => ({ id: `team-${id}`, teamId: id, label: name, swatch: teamThemePalettes[id] }))
  .sort((a, b) => a.label.localeCompare(b.label));
const allThemes = [...themeModes, ...seasonalThemes, ...teamThemes];

function hexToHsl(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return [0, 0, l, 0];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l, d];
}
function hslToRgb(h, s, l) {
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))));
  return [f(0), f(8), f(4)];
}
// The --tm-RRGGBB values ("r g b") for a palette: base tints the surfaces, accent is links and highlights.
// Optional: textHue/textSat give muted text its own hue; surfaceLight darkens (<1) the surfaces.
function paletteThemeVars({ base, accent, textHue = null, textSat = 0.8, surfaceLight = 1 }) {
  const [bh, , , chroma] = hexToHsl(base);
  const tint = Math.min(1, chroma / 0.17); // black-based teams get neutral grays
  const [ah, as, al] = hexToHsl(accent);
  const vars = {};
  for (const [key, [, s, l, kind]] of Object.entries(teamThemeColors)) {
    let rgb;
    if (kind === "a") rgb = hslToRgb(ah, as, Math.min(0.88, Math.max(0.64, al) - (0.78 - l)));
    else if (kind === "t") rgb = hslToRgb(textHue ?? bh, Math.min(1, s * (textHue === null ? tint : 1) * textSat), l);
    else rgb = hslToRgb(bh, s * tint, l * surfaceLight);
    vars[`--tm-${key}`] = rgb.join(" ");
  }
  return vars;
}
const teamThemeVars = (teamId) => paletteThemeVars({ base: teamThemePalettes[teamId][0], accent: teamThemePalettes[teamId][1] });
const themeVarsFor = (choice) => choice.teamId ? teamThemeVars(choice.teamId) : choice.palette ? paletteThemeVars(choice.palette) : null;
const findTheme = (id) => allThemes.find((t) => t.id === id);
function currentTheme() {
  const t = document.documentElement.dataset.theme;
  return findTheme(t) ? t : "dark";
}
function applyThemeVars(theme) {
  const style = document.documentElement.style;
  for (const prop of [...style]) if (prop.startsWith("--tm-")) style.removeProperty(prop);
  const choice = findTheme(theme);
  const vars = choice && themeVarsFor(choice);
  if (!vars) { try { localStorage.removeItem(themeVarsKey); } catch { /* storage unavailable */ } return null; }
  for (const [prop, value] of Object.entries(vars)) style.setProperty(prop, value);
  try { localStorage.setItem(themeVarsKey, Object.entries(vars).map(([p, v]) => `${p}:${v}`).join(";")); } catch { /* storage unavailable */ }
  return vars;
}
const themeLogoUrl = (teamId) => `https://a.espncdn.com/i/teamlogos/nfl/500/${nflTeams.find(({ id }) => id === teamId).logo}.png`;
// A round swatch in the theme's two colors; team themes also show the team logo on top (the colors stay if it can't load).
function fillThemeSwatch(swatch, choice) {
  swatch.style.background = `linear-gradient(135deg, ${choice.swatch[0]} 0 50%, ${choice.swatch[1]} 50% 100%)`;
  swatch.classList.toggle("has-logo", Boolean(choice.teamId));
  let logo = swatch.querySelector("img");
  if (!choice.teamId) { logo?.remove(); return; }
  if (!logo) {
    logo = document.createElement("img");
    logo.alt = "";
    logo.addEventListener("error", () => { logo.remove(); swatch.classList.remove("has-logo"); });
    swatch.append(logo);
  }
  logo.src = themeLogoUrl(choice.teamId);
}

function setTheme(theme) {
  const choice = findTheme(theme) || themeModes[0];
  document.documentElement.dataset.theme = choice.id;
  try { localStorage.setItem(themeKey, choice.id); } catch { /* storage unavailable */ }
  const vars = applyThemeVars(choice.id);
  const pageColor = vars ? `rgb(${vars["--tm-071a33"].replace(/ /g, ", ")})` : choice.color;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", pageColor);
  document.querySelectorAll(".theme-picker").forEach((picker) => {
    picker.querySelector(".theme-picker-name").textContent = choice.label;
    picker.title = `Theme: ${choice.label}`;
    picker.setAttribute("aria-label", `Site theme: ${choice.label}`);
    fillThemeSwatch(picker.querySelector(".theme-picker-swatch"), choice);
  });
  document.querySelectorAll("#theme-menu [role=option]").forEach((option) => {
    const selected = option.dataset.theme === choice.id;
    option.setAttribute("aria-selected", String(selected));
    option.classList.toggle("is-selected", selected);
  });
}

// The theme dropdown: a list with each theme's swatch (and team logos), opened from the picker button.
function buildThemeMenu(button) {
  const menu = document.createElement("div");
  menu.id = "theme-menu";
  menu.className = "theme-menu";
  menu.setAttribute("role", "listbox");
  menu.setAttribute("aria-label", "Site theme");
  menu.tabIndex = -1;
  menu.hidden = true;
  const option = (choice) => {
    const item = document.createElement("div");
    item.className = "theme-option";
    item.id = `theme-option-${choice.id}`;
    item.setAttribute("role", "option");
    item.dataset.theme = choice.id;
    const swatch = document.createElement("span");
    swatch.className = "theme-picker-swatch";
    swatch.setAttribute("aria-hidden", "true");
    fillThemeSwatch(swatch, choice);
    const label = document.createElement("span");
    label.className = "theme-option-label";
    label.textContent = choice.label;
    const check = document.createElement("span");
    check.className = "theme-option-check";
    check.setAttribute("aria-hidden", "true");
    check.textContent = "✓";
    item.append(swatch, label, check);
    return item;
  };
  const heading = (text) => {
    const h = document.createElement("div");
    h.className = "theme-menu-heading";
    h.setAttribute("role", "presentation");
    h.textContent = text;
    return h;
  };
  menu.append(...themeModes.map(option), heading("Seasonal"), ...seasonalThemes.map(option), heading("NFL teams"), ...teamThemes.map(option));
  const options = () => [...menu.querySelectorAll("[role=option]")];
  let active = null;
  const setActive = (item) => {
    active?.classList.remove("is-active");
    active = item;
    if (!item) { menu.removeAttribute("aria-activedescendant"); return; }
    item.classList.add("is-active");
    menu.setAttribute("aria-activedescendant", item.id);
    item.scrollIntoView({ block: "nearest" });
  };
  const place = () => {
    if (menu.hidden) return;
    const rect = button.getBoundingClientRect();
    const width = Math.max(240, Math.min(300, window.innerWidth - 16));
    menu.style.width = `${width}px`;
    const room = { below: window.innerHeight - rect.bottom - 12, above: rect.top - 12 };
    const collapsedSidebar = rect.width < 60 && rect.left < 100 && window.innerWidth > 1180;
    const maxHeight = Math.min(520, Math.max(room.below, room.above, 200));
    menu.style.maxHeight = `${maxHeight}px`;
    const height = Math.min(menu.scrollHeight, maxHeight);
    let top, left;
    if (collapsedSidebar) { left = rect.right + 8; top = Math.min(rect.bottom - height, window.innerHeight - height - 8); }
    else {
      left = Math.min(rect.left, window.innerWidth - width - 8);
      top = room.below >= height || room.below >= room.above ? rect.bottom + 6 : rect.top - 6 - height;
    }
    menu.style.left = `${Math.max(8, left)}px`;
    menu.style.top = `${Math.max(8, top)}px`;
  };
  const open = () => {
    menu.hidden = false;
    button.setAttribute("aria-expanded", "true");
    place();
    setActive(options().find((o) => o.dataset.theme === currentTheme()) || options()[0]);
    menu.focus({ preventScroll: true });
  };
  const close = (focusButton = true) => {
    if (menu.hidden) return;
    menu.hidden = true;
    button.setAttribute("aria-expanded", "false");
    setActive(null);
    if (focusButton) button.focus();
  };
  const choose = (item) => { if (item) setTheme(item.dataset.theme); close(); };
  button.addEventListener("click", () => (menu.hidden ? open() : close()));
  button.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); open(); }
  });
  menu.addEventListener("click", (event) => choose(event.target.closest("[role=option]")));
  menu.addEventListener("mousemove", (event) => { const item = event.target.closest("[role=option]"); if (item && item !== active) setActive(item); });
  let typed = "", typedAt = 0;
  menu.addEventListener("keydown", (event) => {
    const list = options();
    const index = list.indexOf(active);
    if (event.key === "ArrowDown") { event.preventDefault(); setActive(list[Math.min(list.length - 1, index + 1)]); }
    else if (event.key === "ArrowUp") { event.preventDefault(); setActive(list[Math.max(0, index - 1)]); }
    else if (event.key === "Home" || event.key === "End") { event.preventDefault(); setActive(event.key === "Home" ? list[0] : list[list.length - 1]); }
    else if (event.key === "Enter" || event.key === " ") { event.preventDefault(); choose(active); }
    else if (event.key === "Escape") { event.preventDefault(); close(); }
    else if (event.key === "Tab") close(false);
    else if (event.key.length === 1 && /\S/.test(event.key)) {
      // Type a team name to jump to it.
      typed = Date.now() - typedAt < 700 ? typed + event.key.toLowerCase() : event.key.toLowerCase();
      typedAt = Date.now();
      const match = list.find((o) => o.textContent.toLowerCase().startsWith(typed))
        || list.find((o) => o.textContent.toLowerCase().split(" ").some((w) => w.startsWith(typed)));
      if (match) setActive(match);
    }
  });
  document.addEventListener("click", (event) => {
    if (!menu.hidden && !event.target.closest("#theme-menu, .theme-picker")) close(false);
  });
  window.addEventListener("resize", () => close(false));
  document.addEventListener("scroll", (event) => { if (!menu.contains(event.target)) place(); }, true);
  document.body.append(menu);
}

if (siteHeader) {
  const picker = document.createElement("button");
  picker.type = "button";
  picker.className = "theme-picker";
  picker.setAttribute("aria-haspopup", "listbox");
  picker.setAttribute("aria-expanded", "false");
  picker.setAttribute("aria-controls", "theme-menu");
  picker.innerHTML = '<span class="theme-picker-swatch" aria-hidden="true"></span><span class="theme-picker-text"><small>Theme</small><span class="theme-picker-name"></span></span><span class="theme-picker-chevron" aria-hidden="true">▾</span>';
  const collapse = siteHeader.querySelector(".sidebar-collapse");
  if (collapse) collapse.before(picker); else siteHeader.append(picker);
  buildThemeMenu(picker);
  setTheme(currentTheme());
}

// The sidebar opens the group holding the current page.
function openCurrentGroup() {
  if (!sidebarLayout.matches) return;
  for (const { menu, trigger } of groupMenus) {
    if (menu.classList.contains("is-current") || menu.querySelector('[aria-current="page"]')) {
      menu.classList.add("is-open");
      trigger.setAttribute("aria-expanded", "true");
    }
  }
  if (adminMenu?.querySelector('[aria-current="page"]')) {
    adminMenu.classList.add("is-open");
    adminTrigger?.setAttribute("aria-expanded", "true");
  }
}
openCurrentGroup();

if (mobileMenuToggle && siteNavigation) {
  mobileMenuToggle.addEventListener("click", () => {
    const isExpanded = mobileMenuToggle.getAttribute("aria-expanded") === "true";
    mobileMenuToggle.setAttribute("aria-expanded", String(!isExpanded));
    mobileMenuToggle.setAttribute("aria-label", isExpanded ? "Expand navigation" : "Collapse navigation");
    document.querySelector(".site-header")?.classList.toggle("is-open", !isExpanded);
  });
  siteNavigation.addEventListener("click", (event) => {
    if (event.target.closest("a")) {
      mobileMenuToggle.setAttribute("aria-expanded", "false");
      mobileMenuToggle.setAttribute("aria-label", "Expand navigation");
      document.querySelector(".site-header")?.classList.remove("is-open");
      closeTeamsMenu();
      closeAdminMenu();
      closeSeasonMenu();
    }
  });
}

// Red counters for trades awaiting commissioner approval. They sit on the Admin
// trigger (visible even when the menu is closed) and on the Pending Trades link.
// The default "saved in this browser" notices step aside (the sidebar says it once); a notice that carries a real
// message, such as storage being unavailable, still shows.
(function quietStorageNotices() {
  const isDefault = (el) => /^Edits are saved in this browser only/i.test(el.textContent.trim());
  const apply = (el) => el.classList.toggle("is-default-notice", isDefault(el));
  const run = () => document.querySelectorAll(".storage-notice").forEach((el) => {
    apply(el);
    if (!el.dataset.quietWatch) { el.dataset.quietWatch = "1"; new MutationObserver(() => apply(el)).observe(el, { childList: true, characterData: true, subtree: true }); }
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run); else run();
})();

// The saved league, parsed once per saved version for read-only checks on every page (menu badges, draft ticker), so a
// page doesn't parse the whole league several times while it loads. Keyed by the saved text, so it is never stale.
let siteRawOfficeCache = { text: null, data: null };
function siteStoredOfficeRaw() {
  const text = localStorage.getItem(officeStorageKey);
  if (text !== siteRawOfficeCache.text) {
    let data = null;
    try { data = JSON.parse(text || "null"); } catch { data = null; }
    siteRawOfficeCache = { text, data };
  }
  return siteRawOfficeCache.data;
}

function refreshNavNotifications() {
  let trades = 0;
  let stream = 0;
  let fa = 0;
  let restructures = 0;
  let extensions = 0;
  let upgrades = 0;
  let injuries = 0;
  let availability = 0;
  let fill = 0;
  try {
    const data = siteStoredOfficeRaw();
    if (Array.isArray(data?.pendingTrades)) trades = data.pendingTrades.filter((trade) => trade?.status === "awaiting-admin").length;
    if (Array.isArray(data?.streamUpdates)) stream = data.streamUpdates.filter((update) => update && !update.done).length;
    // Position change requests (Depth Chart tab) wait on the same page.
    if (Array.isArray(data?.positionRequests)) stream += data.positionRequests.filter((r) => r?.status === "pending").length;
    if (Array.isArray(data?.faOffers)) fa = data.faOffers.filter((offer) => offer?.status === "pending").length;
    if (Array.isArray(data?.restructureRequests)) restructures = data.restructureRequests.filter((r) => r?.status === "pending").length;
    if (Array.isArray(data?.injuries)) {
      // Same list as Injury Reviews (league-core.js injuriesReadyToReturn). teams.js runs before league-core.js, so
      // until it has loaded only designated IR returns count; the badge is redrawn once every script has run.
      injuries = typeof injuriesReadyToReturn === "function" ? injuriesReadyToReturn(data).length
        : data.injuries.filter((e) => e && e.returnRequest).length;
    }
    if (Array.isArray(data?.availabilityReports)) availability = data.availabilityReports.filter((r) => r?.status === "open").length;
    if (Array.isArray(data?.upgradeLocks)) upgrades = data.upgradeLocks.filter((u) => u && !u.done).length;
    // Automatic rating updates (±3 or more) waiting for the stream (league-core.js; counted once it has loaded).
    try { if (typeof autoUpgradeEntries === "function") upgrades += autoUpgradeEntries(data).filter((u) => !u.done).length; } catch { /* just the locks */ }
    if (Array.isArray(data?.extensionOffers)) extensions = data.extensionOffers.filter((o) => o?.status === "pending").length;
    // Teams past a 48-hour roster deadline (league-core.js; counted once it has loaded).
    try { if (typeof fillRosterItems === "function") fill = fillRosterItems(data).filter((x) => !x.done).length; } catch { fill = 0; }
  } catch {
    trades = 0;
    stream = 0;
    fa = 0;
    restructures = 0;
    extensions = 0;
    upgrades = 0;
    injuries = 0;
  }
  const show = (key, count, label) => document.querySelectorAll(`[data-badge="${key}"]`).forEach((badge) => {
    badge.textContent = count > 99 ? "99+" : String(count);
    badge.hidden = count === 0;
    badge.setAttribute("aria-label", label);
    badge.title = label;
  });
  show("admin-trades", trades, `${trades} ${trades === 1 ? "trade" : "trades"} awaiting admin approval`);
  show("admin-stream", stream, `${stream} depth chart ${stream === 1 ? "update or position request" : "updates and position requests"} for the stream`);
  show("admin-fa", fa, `${fa} free agent ${fa === 1 ? "offer" : "offers"} waiting`);
  show("admin-restructure", restructures, `${restructures} ${restructures === 1 ? "restructure" : "restructures"} waiting`);
  show("admin-extension", extensions, `${extensions} ${extensions === 1 ? "extension" : "extensions"} waiting`);
  // The Admin menu's Stream Updates link counts both of its tabs (depth chart updates and player upgrades).
  show("admin-stream-all", stream + upgrades + fill, [stream ? `${stream} depth chart ${stream === 1 ? "update" : "updates"}` : "", upgrades ? `${upgrades} player upgrade ${upgrades === 1 ? "lock-in" : "lock-ins"}` : "", fill ? `${fill} ${fill === 1 ? "team" : "teams"} to fill (missed the 48-hour roster deadline)` : ""].filter(Boolean).join(", ") + " for the stream");
  show("admin-fill-roster", fill, `${fill} ${fill === 1 ? "team" : "teams"} missed the 48-hour roster deadline`);
  show("admin-upgrades", upgrades, `${upgrades} player upgrade ${upgrades === 1 ? "lock-in" : "lock-ins"} for the stream`);
  show("admin-injuries", injuries, `${injuries} injured ${injuries === 1 ? "player is" : "players are"} ready to return and waiting for approval`);
  show("admin-availability", availability, `${availability} ${availability === 1 ? "player" : "players"} reported retired or back at school, to review`);
  show("admin-player-details", injuries + availability, [injuries ? `${injuries} injury ${injuries === 1 ? "return" : "returns"} to approve` : "", availability ? `${availability} retirement/school ${availability === 1 ? "report" : "reports"} to review` : ""].filter(Boolean).join(", ") || "Nothing waiting");
  const total = trades + stream + fa + restructures + extensions + upgrades + injuries + availability + fill;
  show("admin-total", total, [trades ? `${trades} ${trades === 1 ? "trade" : "trades"} awaiting approval` : "", fa ? `${fa} free agent ${fa === 1 ? "offer" : "offers"}` : "", restructures ? `${restructures} ${restructures === 1 ? "restructure" : "restructures"}` : "", extensions ? `${extensions} ${extensions === 1 ? "extension" : "extensions"}` : "", stream ? `${stream} stream ${stream === 1 ? "update" : "updates"}` : "", upgrades ? `${upgrades} player upgrade ${upgrades === 1 ? "lock-in" : "lock-ins"}` : "", injuries ? `${injuries} injury ${injuries === 1 ? "return" : "returns"} to approve` : "", availability ? `${availability} retirement/school ${availability === 1 ? "report" : "reports"}` : ""].filter(Boolean).join(", ") || "Nothing waiting");
}

window.addEventListener("storage", (event) => {
  if (event.key === officeStorageKey || event.key === null) refreshNavNotifications();
});
refreshNavNotifications();
document.addEventListener("DOMContentLoaded", refreshNavNotifications); // again with league-core.js loaded

// ---- nfl.nbn.today: send GMs to their own team sheet, and say when a page is view only ----
(() => {
  if (!siteHosted()) return;
  const me = siteMe();
  const params = new URLSearchParams(location.search);
  if (sitePage === "team.html" && !params.get("team") && me.teamId && !siteIsCommissioner()) {
    params.set("team", String(me.teamId).toUpperCase());
    location.replace(`team.html?${params}${location.hash}`);
    return;
  }
  if (siteMayEditPage()) return;
  const main = document.querySelector("main");
  if (!main) return;
  const banner = document.createElement("p");
  banner.className = "site-view-only-banner";
  banner.setAttribute("role", "note");
  const viewer = !me.name || me.canEdit === false;
  if (viewer) {
    banner.append(me.name ? "View only: your account can't make changes. A commissioner can add you on the Members page." : "View only: you're signed out. ");
    if (!me.name && me.signInUrl) { const a = document.createElement("a"); a.href = me.signInUrl; a.textContent = "Sign in at nbn.today"; banner.append(a, " to make changes."); }
  } else if (sitePage === "team.html") {
    banner.append("View only: this isn't your team. ");
    if (me.teamId) { const a = document.createElement("a"); a.href = `team.html?team=${encodeURIComponent(String(me.teamId).toUpperCase())}`; a.textContent = "Go to your team"; banner.append(a, "."); }
  } else {
    banner.append("View only: only the commissioner can change this page.");
  }
  main.prepend(banner);
})();

// ---- View-only pages (nfl.nbn.today): switch off the buttons that change things ----
(() => {
  if (!document.documentElement.classList.contains("site-cannot-edit") || sitePage === "team.html") return; // team.html does its own
  const main = document.querySelector("main");
  if (!main) return;
  const targets = "button.button-lime, button[type=submit], .row-transaction, input[type=file], textarea, [data-action=delete], [data-action=remove]";
  const apply = () => main.querySelectorAll(targets).forEach((el) => {
    if (el.disabled || el.closest("[data-view-safe], nav")) return;
    el.disabled = true;
    el.dataset.siteLocked = "true";
    el.title = el.title || "View only";
  });
  new MutationObserver(apply).observe(main, { childList: true, subtree: true });
  apply();
})();

// ---- Discord announcements: once the commissioner sets them up (Admin › Notification Settings, saved in this browser only),
// load discord.js on every page so new items post automatically. ----
(() => {
  try {
    if (!siteIsCommissioner() || !localStorage.getItem("nbnfl-discord-v1") || document.querySelector('script[src^="discord.js"]')) return;
    const s = document.createElement("script");
    s.src = "discord.js";
    s.defer = true;
    document.head.append(s);
  } catch { /* storage off */ }
})();

// ---- nfl.nbn.today's "Signed in as …" notice: show it once, not on every page ----
// The hosting adds it on each page load. After it has been seen, hide it on later pages for 12 hours.
// Only that notice is matched (text starting "Signed in as"); the hosting's "saved" notes are left alone.
(() => {
  if (!siteHosted()) return;
  const key = "nbnfl-signin-note-seen";
  let seenRecently = false;
  try {
    const last = Number(localStorage.getItem(key)) || 0;
    seenRecently = Date.now() - last < 12 * 60 * 60 * 1000;
    if (!seenRecently) localStorage.setItem(key, String(Date.now()));
  } catch { return; }
  if (!seenRecently) return;
  const isNotice = (el) => el instanceof HTMLElement && /^\s*Signed in as\b/.test(el.textContent || "") && (el.textContent || "").length < 300;
  const hideIn = (root) => {
    if (!(root instanceof HTMLElement)) return;
    const found = [root, ...root.querySelectorAll("*")].filter(isNotice);
    // Hide the outermost match (the notice box itself, not just its text).
    for (const el of found) if (!found.some((other) => other !== el && other.contains(el))) el.style.setProperty("display", "none", "important");
  };
  hideIn(document.body);
  const observer = new MutationObserver((records) => { for (const r of records) for (const n of r.addedNodes) { hideIn(n); if (n.parentElement && isNotice(n.parentElement)) hideIn(n.parentElement); } });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  setTimeout(() => observer.disconnect(), 15000);
})();

// NBNFL Discord bot.
// Reads the league from the site (SITE_URL, normally https://nfl.nbn.today) in a hidden browser, the same way any
// visitor's browser does, so it needs nothing special from the hosting. It reuses the site's own code: the
// announcements come from the site's discord.js (the same posts the Admin › Notification Settings webhooks make), and the commands
// use the site's league functions. Every few minutes it checks for new items and posts them to their channels.
//   npm run setup    install (once)
//   npm start        run the bot
//   npm run check    read the league once and print what would be posted, without touching Discord
try { require("dotenv").config({ path: require("path").join(__dirname, ".env") }); } catch { /* settings from the environment instead */ }
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const SITE_URL = process.env.SITE_URL || "https://nfl.nbn.today/index.html";
const POLL_MS = Math.max(1, Number(process.env.POLL_MINUTES) || 1) * 60 * 1000;
const STATE_FILE = path.join(__dirname, "state.json");
const CHECK_ONLY = process.argv.includes("--check");
const TYPES = ["schedule", "news", "insider", "transactions", "trades", "waivers", "boxscores", "potw", "records", "tweets", "injuries"];
const env = (name) => (process.env[name] || "").trim();
const channelFor = (type) => env(`CHANNEL_${type.toUpperCase()}`) || env("CHANNEL_DEFAULT");
// Transactions by kind (CHANNEL_TX_SIGNING, _RELEASE, _EXTENSION, _RESTRUCTURE, _OTHER), else CHANNEL_TRANSACTIONS.
const txChannelFor = (kind) => env(`CHANNEL_TX_${String(kind || "other").toUpperCase()}`) || channelFor("transactions");
// News posts by type (CHANNEL_NEWS_RANKINGS, _MOCK, _ARTICLE, _INDEPENDENT, …), else CHANNEL_NEWS. A few spellings of
// each name work (CHANNEL_NEWS_MOCK_DRAFTS, CHANNEL_NEWS_POWER_RANKINGS, …).
const newsChannelNames = {
  rankings: ["RANKINGS", "POWER_RANKINGS", "POWERRANKINGS", "PR"], mock: ["MOCK", "MOCKS", "MOCK_DRAFT", "MOCK_DRAFTS", "MOCKDRAFT", "MOCKDRAFTS"],
  article: ["ARTICLE", "ARTICLES"], independent: ["INDEPENDENT", "INDEPENDENT_MEDIA", "INDEPENDENTMEDIA", "INDIE"]
};
const newsChannelFor = (kind) => {
  const names = newsChannelNames[kind] || (kind ? [String(kind).toUpperCase()] : []);
  for (const n of names) if (env(`CHANNEL_NEWS_${n}`)) return env(`CHANNEL_NEWS_${n}`);
  return channelFor("news");
};
// Alerts: "team:KC" → CHANNEL_TEAM_KC (that front office's private channel); "admin:trades" → CHANNEL_ADMIN_TRADES, else CHANNEL_ADMIN.
const alertChannelFor = (scope) => {
  const [kind, which] = scope.split(":");
  if (kind === "team") return env(`CHANNEL_TEAM_${which}`);
  // Board of Directors: extension offers to review → CHANNEL_BOD_EXTENSIONS, else CHANNEL_BOD.
  if (kind === "bod") return env(`CHANNEL_BOD_${which.toUpperCase()}`) || env("CHANNEL_BOD");
  // Position change requests go to the stream channel unless they have their own.
  if (which === "positions") return env("CHANNEL_ADMIN_POSITIONS") || env("CHANNEL_ADMIN_STREAM") || env("CHANNEL_ADMIN");
  // Main-roster signings, releases and IR placements go to the stream (depth chart) channel unless they have their own.
  if (which === "moves") return env("CHANNEL_ADMIN_MOVES") || env("CHANNEL_ADMIN_STREAM") || env("CHANNEL_ADMIN");
  return env(`CHANNEL_ADMIN_${which.toUpperCase()}`) || env("CHANNEL_ADMIN");
};
const log = (...a) => console.log(new Date().toLocaleTimeString(), ...a);

// ---------- What's been posted (kept next to this file) ----------
function loadState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, "utf8")); } catch { return { sent: {}, initialized: false }; }
}
function saveState(state) {
  for (const t of Object.keys(state.sent)) state.sent[t] = state.sent[t].slice(t === "alerts" ? -20000 : -2000);
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 1));
}

// ---------- The league, through a hidden browser ----------
let browser, page;
async function openSite() {
  if (!browser) browser = await chromium.launch({ headless: true });
  if (page) await page.close().catch(() => {});
  page = await browser.newPage();
  page.on("pageerror", () => {}); // the site's own page errors don't matter here
  await page.goto(SITE_URL, { waitUntil: "load", timeout: 60000 });
  // --sample (testing): fill the page with the site's sample league first.
  if (process.argv.includes("--sample")) {
    await page.evaluate(async () => { await sampleLoadFiles(); const d = emptyOfficeData(); buildMidseasonSample(JSON.parse(JSON.stringify(sampleLeague)), d); writeStoredOffice(d); });
  }
  await waitForLeague();
}
async function waitForLeague() {
  await page.waitForFunction(() => {
    try { return typeof readStoredOffice === "function" && Boolean(readStoredOffice()?.teams); } catch { return false; }
  }, null, { timeout: 60000 });
  // The announcement code (discord.js) and the Insider Wire (insider.js): this folder's copies (the ones you git pull),
  // so the bot's posts follow the newest code even before the live site has it. Without a local copy, the site's.
  for (const file of ["insider.js", "discord.js"]) {
    const local = path.join(__dirname, "..", file);
    if (fs.existsSync(local)) {
      try { await page.addScriptTag({ content: wrapLocalScript(fs.readFileSync(local, "utf8")) }); continue; }
      catch (error) { log(`Couldn't load the local ${file} (${error.message}); using the site's.`); }
    }
    const ready = await page.evaluate((f) => (f === "discord.js" ? typeof discordItems === "function" : typeof insiderPosts === "function"), file);
    if (!ready) await page.addScriptTag({ url: new URL(file, SITE_URL).href });
  }
}
// The page may already have an older copy of the file (its const names can't be declared twice), so the local copy
// runs inside its own function and then puts every top-level name on window, replacing the old ones.
function wrapLocalScript(code) {
  const names = [...new Set([...code.matchAll(/^(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)|^(?:const|let|var)\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1] || m[2]))];
  const exportsList = names.map((n) => `${JSON.stringify(n)}: typeof ${n} === "undefined" ? undefined : ${n}`).join(", ");
  return `(function () {\n${code}\n;Object.assign(window, { ${exportsList} });\n})();`;
}
async function refreshSite() {
  try {
    await page.reload({ waitUntil: "load", timeout: 60000 });
    await waitForLeague();
  } catch {
    await openSite();
  }
}
// Everything there is to announce now, per type: { type: [{ key, embed }] }.
async function readItems() {
  return page.evaluate((types) => {
    const data = readStoredOffice();
    const out = {};
    for (const t of types) { try { out[t] = discordItems(data, t); } catch (e) { out[t] = []; } }
    try { out.alerts = typeof discordAlerts === "function" ? discordAlerts(data) : []; } catch (e) { out.alerts = []; }
    try { out.upgrades = typeof discordUpgradeItems === "function" ? discordUpgradeItems(data) : []; } catch (e) { out.upgrades = []; }
    try { out.injuryGroups = typeof discordInjuryGroups === "function" ? discordInjuryGroups(data) : null; } catch (e) { out.injuryGroups = null; }
    try { out.boxLive = discordItems(data, "boxscores-live"); } catch (e) { out.boxLive = null; }
    // Each News post's type straight from the league data (an older discord.js on the site doesn't tag them).
    for (const item of out.news || []) if (!item.kind) item.kind = (data.media || []).find((m) => m.id === item.key)?.type || "";
    try { out.stream = typeof discordStreamItems === "function" ? discordStreamItems(data) : null; } catch (e) { out.stream = null; }
    // The league's YouTube channel (Home › Latest Stream › Set channel) and this week's games, for "we're live" posts.
    out.youtube = data.youtubeChannel || null;
    try {
      const week = leagueCurrentWeek(data).week, season = playoffSeason(data);
      out.currentWeek = week;
      out.seasonGames = (data.schedule || []).filter((g) => g.season === season && !isPreseasonScheduled(g)).map((g) => ({ week: g.week, away: g.away, home: g.home }));
    } catch (e) { out.seasonGames = []; }
    out.teamNames = nflTeams.map((t) => ({ id: t.id, name: t.name }));
    try { out.scheduleWeek = { season: playoffSeason(data), week: leagueCurrentWeek(data).week }; } catch (e) { out.scheduleWeek = null; }
    return out;
  }, TYPES);
}
// Discord only accepts web links in an embed.
function cleanEmbed(embed, color) {
  const e = JSON.parse(JSON.stringify({ color, ...embed }));
  const web = (u) => /^https?:\/\//.test(u || "");
  if (!web(e.url)) delete e.url;
  if (e.author && !web(e.author.icon_url)) delete e.author.icon_url;
  if (e.thumbnail && !web(e.thumbnail.url)) delete e.thumbnail;
  if (e.image && !web(e.image.url)) delete e.image;
  delete e.nbnflMedia;
  return e;
}
// A tweet's GIF given as a page link (Klipy, Tenor, Giphy…): Discord cards only show a picture link, so read the page's
// preview picture (og:image) and use that. Remembered per link. Falls back to null (the link is then posted as text,
// which Discord previews itself).
const mediaCache = new Map();
async function resolveMediaPage(link) {
  if (mediaCache.has(link)) return mediaCache.get(link);
  let found = null;
  // Klipy pages sit behind a browser check; its public lookup by slug gives the GIF instead.
  const klipy = String(link).match(/^https:\/\/(?:www\.)?klipy\.com\/(gifs|stickers|clips)\/([\w-]+)/);
  if (klipy) {
    try {
      const j = await (await fetch(`https://api.klipy.com/api/v1/${klipy[1]}/${klipy[2]}`, { signal: AbortSignal.timeout(8000) })).json();
      const f = j?.data?.file || {};
      found = ["md", "hd", "sm"].map((size) => f[size]?.gif?.url).find(Boolean) || null;
    } catch { /* fall back to Discord's own preview */ }
    mediaCache.set(link, found);
    return found;
  }
  try {
    const res = await fetch(link, { headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120 Safari/537.36", accept: "text/html" }, signal: AbortSignal.timeout(8000) });
    const type = res.headers.get("content-type") || "";
    if (res.ok && type.startsWith("image/")) found = link;
    else if (res.ok) {
      const html = (await res.text()).slice(0, 400000);
      const meta = (prop) => html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']+)["']`, "i"))?.[1]
        || html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${prop}["']`, "i"))?.[1];
      const pic = meta("og:image") || meta("twitter:image") || meta("og:image:url");
      if (pic && /^https:\/\//.test(pic)) found = pic.replace(/&amp;/g, "&");
    }
  } catch { /* unreachable page: leave it to Discord's own preview */ }
  mediaCache.set(link, found);
  return found;
}
// Fills in tweet cards' GIFs; returns the links Discord should preview itself (ones that couldn't be looked up).
async function resolveMessageMedia(message) {
  const leftovers = [];
  for (const e of message.embeds) {
    if (!e.nbnflMedia) continue;
    const pic = await resolveMediaPage(e.nbnflMedia);
    if (pic) e.image = { url: pic };
    else if (!e.image) leftovers.push(e.nbnflMedia);
  }
  return leftovers;
}
const typeColors = { alerts: 0x64748b, schedule: 0x1d4ed8, news: 0xd7ff3f, insider: 0xf59e0b, transactions: 0x64748b, trades: 0x8b5cf6, waivers: 0xef4444, boxscores: 0x10b981, potw: 0xeab308, records: 0xdc2626, tweets: 0x1d9bf0 };

// ---------- Team logo emojis ----------
// The bot keeps each team's logo as one of its own (application) emojis, named nbnfl_KC etc., so posts can show logos
// beside team names. Made once from the logos the site uses; teamIcons maps "KC" → "<:nbnfl_KC:123…>".
let teamIcons = {};
// Each team's role in a server, for tagging (@Lions): ROLE_DET=<role id> in .env, else a role named for the team —
// "Lions", "Detroit Lions", "DET" or "Detroit" (any case). { DET: "role id", … }
const roleWarned = new Set();
async function teamRolesFor(channel) {
  const out = {};
  try {
    const roles = channel?.guild ? await channel.guild.roles.fetch() : null;
    // A role tag only notifies its members if the role is mentionable or the bot may mention all roles.
    const me = channel?.guild?.members?.me;
    const canAll = me?.permissionsIn?.(channel)?.has?.("MentionEveryone");
    const byName = new Map();
    for (const r of roles?.values?.() || []) byName.set(r.name.trim().toLowerCase().replace(/^@/, ""), r.id);
    const teams = await page.evaluate(() => nflTeams.map((t) => ({ id: t.id, name: t.name })));
    for (const t of teams) {
      const nick = t.name.split(" ").pop(), city = t.name.split(" ").slice(0, -1).join(" ");
      const id = env(`ROLE_${t.id}`) || [nick, t.name, t.id, city].map((n) => byName.get(n.toLowerCase())).find(Boolean);
      if (id) out[t.id] = id;
      const role = id && roles?.get?.(id);
      if (role && !role.mentionable && !canAll && !roleWarned.has(id)) {
        roleWarned.add(id);
        log(`Tagging @${role.name} won't notify anyone: turn on "Allow anyone to @mention this role" for it, or give the bot's role the "Mention @everyone, @here, and All Roles" permission (in ${channel.name ? `#${channel.name}` : "this channel"}).`);
      }
    }
  } catch (error) {
    log(`Couldn't read the server's roles for tagging teams: ${error.message}`);
  }
  return out;
}

async function setupTeamEmojis() {
  try {
    const { REST } = require("discord.js");
    const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_TOKEN);
    const appId = process.env.CLIENT_ID;
    const have = (await rest.get(`/applications/${appId}/emojis`))?.items || [];
    const teams = await page.evaluate(() => nflTeams.map((t) => [t.id, t.logo]));
    const icons = {};
    for (const [id, logo] of teams) {
      const name = `nbnfl_${id}`;
      let emoji = have.find((e) => e.name === name);
      if (!emoji) {
        const res = await fetch(`https://a.espncdn.com/combiner/i?img=/i/teamlogos/nfl/500/${logo}.png&w=128&h=128`);
        if (!res.ok) throw new Error(`couldn't download the ${id} logo (${res.status})`);
        const image = `data:image/png;base64,${Buffer.from(await res.arrayBuffer()).toString("base64")}`;
        emoji = await rest.post(`/applications/${appId}/emojis`, { body: { name, image } });
        log(`Added the ${id} logo emoji`);
      }
      icons[id] = `<:${emoji.name}:${emoji.id}>`;
    }
    teamIcons = icons;
  } catch (error) {
    log(`Team logos won't show in posts: ${error.message}`);
  }
}

// ---------- Posting ----------
async function postNew(client, state) {
  await refreshSite();
  const items = await readItems();
  // First run: everything that exists now counts as posted, so the channels aren't flooded with the league's history.
  if (!state.initialized) {
    for (const t of [...TYPES, "alerts"]) state.sent[t] = items[t].map((i) => i.key);
    state.sent.boxscores = [...new Set([...state.sent.boxscores, ...(items.boxLive || []).map((i) => i.key)])];
    state.initialized = true;
    saveState(state);
    log("First run: the league's existing items count as already posted. New ones post from now on.");
    return;
  }
  await postStreamLive(client, state, items);
  // Board of Directors: each extension offer as a picture of its offer sheet, with a thread (posted here, not below).
  const bod = items.alerts.filter((a) => String(a.scope).startsWith("bod:"));
  items.alerts = items.alerts.filter((a) => !String(a.scope).startsWith("bod:"));
  if (state.sent.alerts) await postBodSheets(client, state, bod);
  await postUpgrades(client, state, items.upgrades);
  if (items.injuryGroups) await postInjuryGroups(client, state, items.injuryGroups, items.injuries || []);
  if (items.boxLive) await postBoxScoresLive(client, state, items.boxLive);
  await postNewsLive(client, state, items.news);
  if (items.stream) {
    await postStreamUpdates(client, state, items.stream);
    items.alerts = items.alerts.filter((a) => a.scope !== "admin:stream"); // posted (and kept up to date) above
  }
  // An alerts state written by an older bot version: count today's alerts as posted rather than flooding the channels.
  if (!state.sent.alerts) { state.sent.alerts = items.alerts.map((i) => i.key); saveState(state); }
  // A kind of post added after the bot first ran starts from now: what's already there isn't posted.
  for (const t of TYPES) if (!state.sent[t] && items[t]) { state.sent[t] = items[t].map((i) => i.key); saveState(state); }
  // A week's schedule waits until the week before has every box score logged. While it's waiting, forget any schedule
  // post for this week or later (one an older bot version posted too early), so it posts again at the right time.
  if (!items.schedule.length && items.scheduleWeek) {
    const { season, week } = items.scheduleWeek;
    const early = (key) => { const m = /^(\d{4})-w(\d+)$/.exec(key); return m && Number(m[1]) === season && Number(m[2]) >= week; };
    const before = (state.sent.schedule || []).length;
    state.sent.schedule = (state.sent.schedule || []).filter((key) => !early(key));
    if (state.sent.schedule.length !== before) saveState(state);
  }
  for (const type of [...TYPES, "alerts"]) {
    if ((type === "boxscores" && items.boxLive) || type === "news") continue; // posted live, above
    if (type === "injuries" && items.injuryGroups) continue; // one message per team per week, above
    const sent = new Set(state.sent[type] || []);
    const fresh = items[type].filter((i) => !sent.has(i.key));
    if (!fresh.length) continue;
    // Each item goes to its own channel: transactions by kind, alerts by front office / admin page.
    const groups = new Map();
    for (const item of fresh) {
      const channelId = type === "transactions" ? txChannelFor(item.kind) : type === "alerts" ? alertChannelFor(item.scope) : channelFor(type);
      if (!groups.has(channelId)) groups.set(channelId, []);
      groups.get(channelId).push(item);
    }
    for (const [channelId, list] of groups) {
      const label = type === "alerts" ? `alerts (${[...new Set(list.map((i) => i.scope))].join(", ")})` : type;
      if (!channelId) { // not posting these: no channel set for them
        state.sent[type] = [...(state.sent[type] || []), ...list.map((i) => i.key)]; saveState(state);
        log(`Skipped ${list.length} ${label}: no channel set (${type === "alerts" ? "CHANNEL_ADMIN / CHANNEL_TEAM_…" : `CHANNEL_${type.toUpperCase()}`} in .env).`);
        continue;
      }
      const channel = await client.channels.fetch(channelId).catch(() => null);
      if (!channel?.isTextBased()) { log(`Can't post ${label}: channel ${channelId} not found or the bot can't see it.`); continue; }
      // The site's discordMessages lays them out (a week's box scores in one card, the schedule as text) and puts in the logos.
      // The schedule tags each team's role (@Lions); the roles come from this channel's server.
      // Front office alerts (trade offers, roster warnings…) go to the team's private channel without tagging its role:
      // only that front office is in the channel.
      const pings = ["schedule", "injuries", "potw"].includes(type);
      const roles = pings ? await teamRolesFor(channel) : {};
      const outgoing = list;
      const messages = await page.evaluate(([t, items, icons]) => (typeof discordMessages === "function" ? discordMessages(t, items, icons)
        : items.map((i) => ({ embeds: [i.embed], keys: [i.key] }))), [type, outgoing, { ...teamIcons, "@roles": roles }]);
      for (const message of messages) {
        try {
          const mediaLinks = await resolveMessageMedia(message);
          const content = [message.content || "", ...mediaLinks].filter(Boolean).join("\n");
          await channel.send({ content: content || undefined, embeds: message.embeds.map((e) => cleanEmbed(e, typeColors[type])),
            allowedMentions: pings ? { parse: [], roles: Object.values(roles) } : { parse: [] } });
          state.sent[type] = [...(state.sent[type] || []), ...message.keys];
          saveState(state);
          log(`Posted ${message.keys.length} ${label}`);
        } catch (error) {
          log(`Couldn't post ${label}: ${error.message}`);
          break;
        }
      }
    }
  }
}

// Board of Directors (CHANNEL_BOD_EXTENSIONS, else CHANNEL_BOD): a new extension offer posts as a picture of its offer
// sheet (laid out like the Contract Extension Template, drawn from extensionSheetHtml in discord.js) with the offer's
// summary, and opens a thread named "Ravens - Trenton Simpson" for the board to talk it over. No channel set = skipped.
async function postBodSheets(client, state, list) {
  const sent = new Set(state.sent.alerts || []);
  const fresh = list.filter((i) => !sent.has(i.key));
  for (const item of fresh) {
    const markSent = () => { state.sent.alerts = [...(state.sent.alerts || []), item.key]; saveState(state); };
    const channelId = alertChannelFor(item.scope);
    if (!channelId) { markSent(); log("Skipped an extension offer for the board: no channel set (CHANNEL_BOD_EXTENSIONS or CHANNEL_BOD in .env)."); continue; }
    const channel = await client.channels.fetch(channelId).catch(() => null);
    if (!channel?.isTextBased()) { log(`Can't post an extension offer for the board: channel ${channelId} not found or the bot can't see it.`); continue; }
    let png = null;
    try {
      const html = await page.evaluate((id) => (typeof extensionSheetHtml === "function" ? extensionSheetHtml(readStoredOffice(), id) : null), item.sheet);
      if (html) {
        const sheetPage = await browser.newPage({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 2 });
        try {
          await sheetPage.setContent(html, { waitUntil: "load" });
          png = await sheetPage.locator("#sheet").screenshot({ type: "png" });
        } finally { await sheetPage.close().catch(() => {}); }
      }
    } catch (error) { log(`Couldn't draw the offer sheet for ${item.thread}: ${error.message}`); }
    try {
      const embed = cleanEmbed(item.embed, 0xf59e0b);
      if (png) embed.image = { url: "attachment://extension-offer.png" };
      const message = await channel.send({ embeds: [embed], files: png ? [{ attachment: png, name: "extension-offer.png" }] : [], allowedMentions: { parse: [] } });
      markSent();
      log(`Posted an extension offer for the board: ${item.thread}`);
      if (item.thread && typeof message.startThread === "function") {
        await message.startThread({ name: item.thread, autoArchiveDuration: 10080 })
          .catch((error) => log(`Posted, but couldn't open the thread (the bot needs Create Public Threads in that channel): ${error.message}`));
      }
    } catch (error) {
      log(`Couldn't post an extension offer for the board: ${error.message}`);
    }
  }
}

// The injury report: one message per team per week in CHANNEL_INJURIES. The first injury tags the team's role; more
// that week are added to the same message by editing it (an edit doesn't tag anyone again). Injuries posted one by one
// by an older bot version (state.sent.injuries) aren't posted again.
async function postInjuryGroups(client, state, groups, singles) {
  const channelId = channelFor("injuries");
  state.msgs ||= {};
  state.sent.injuries ||= singles.map((i) => i.key); // first run: what's there now counts as posted
  const already = new Set(state.sent.injuries);
  if (!channelId) return;
  let channel = null, roles = null;
  for (const g of groups) {
    const record = state.msgs[g.key];
    if (!record && !g.entries.some((id) => !already.has(id))) continue; // all posted before this
    // A message only lists its own entries: ones an older bot posted on their own stay out of it.
    const skip = new Set(record?.skip || g.entries.filter((id) => already.has(id) && !record?.entries?.includes(id)));
    const show = g.entries.filter((id) => !skip.has(id));
    if (!show.length) continue;
    if (!channel) channel = await client.channels.fetch(channelId).catch(() => null);
    if (!channel?.isTextBased()) { log(`Can't post injuries: channel ${channelId} not found or the bot can't see it.`); return; }
    if (!roles) roles = await teamRolesFor(channel);
    const embed = await page.evaluate(([group, keep, icons]) => {
      const lines = String(group.embed.description).split("\n");
      const e = { ...group.embed, description: lines.filter((_, i) => keep.includes(group.entries[i])).join("\n") };
      return discordFillIcons(e, icons);
    }, [g, show, teamIcons]);
    const content = await page.evaluate(([c, icons]) => discordFillIcons(c, icons), [g.content, { ...teamIcons, "@roles": roles }]);
    const text = JSON.stringify(embed);
    if (record && record.text === text) continue;
    try {
      const old = record?.id ? await channel.messages.fetch(record.id).catch(() => null) : null;
      if (old) await old.edit({ content, embeds: [cleanEmbed(embed, 0x22c55e)], allowedMentions: { parse: [] } });
      else {
        const sent = await channel.send({ content, embeds: [cleanEmbed(embed, 0x22c55e)], allowedMentions: { parse: [], roles: Object.values(roles) } });
        state.msgs[g.key] = { id: sent.id };
      }
      state.msgs[g.key] = { ...state.msgs[g.key], text, entries: show, skip: [...skip] };
      state.sent.injuries = [...new Set([...state.sent.injuries, ...show])];
      saveState(state);
      log(`${old ? "Updated" : "Posted"} injuries ${g.key} (${show.length})`);
    } catch (error) {
      log(`Couldn't post injuries: ${error.message}`);
    }
  }
}

// Player upgrades: one message per week in CHANNEL_UPGRADES, edited as more teams lock in (it grows). Past weeks
// that existed before the bot started aren't posted; the newest week is, then kept up to date.
async function postUpgrades(client, state, items) {
  const channelId = env("CHANNEL_UPGRADES");
  state.msgs ||= {};
  if (!state.sent.upgrades) { state.sent.upgrades = items.slice(0, -1).map((i) => i.key); saveState(state); }
  if (!channelId || !items.length) return;
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased()) { log(`Can't post upgrades: channel ${channelId} not found or the bot can't see it.`); return; }
  for (const item of items) {
    const record = state.msgs[item.key];
    if (!record && state.sent.upgrades.includes(item.key)) continue;
    const chunks = (await page.evaluate(([it, icons]) => discordMessages("upgrades", [it], icons), [item, teamIcons])).map((m) => m.content);
    const text = chunks.join("\n");
    if (record && record.text === text) continue;
    try {
      const ids = [...(record?.ids || [])];
      for (let i = 0; i < chunks.length; i += 1) {
        const old = ids[i] ? await channel.messages.fetch(ids[i]).catch(() => null) : null;
        if (old) await old.edit({ content: chunks[i], allowedMentions: { parse: [] } });
        else ids[i] = (await channel.send({ content: chunks[i], allowedMentions: { parse: [] } })).id;
      }
      for (const extra of ids.splice(chunks.length)) await channel.messages.fetch(extra).then((m) => m.delete()).catch(() => {});
      state.msgs[item.key] = { ids, text };
      if (!state.sent.upgrades.includes(item.key)) state.sent.upgrades.push(item.key);
      saveState(state);
      log(`${record ? "Updated" : "Posted"} ${item.key}`);
    } catch (error) {
      log(`Couldn't post upgrades: ${error.message}`);
    }
  }
}

// ---------- Going live ----------
// When the league's YouTube channel starts a live stream, the stream log channel (CHANNEL_STREAM_LOG) gets one post:
// "🔴 LIVE NOW", the stream's title and link, and the roles of the teams in it (@Lions @Packers). Teams come from the
// stream's title (and description): their names, nicknames or abbreviations ("Lions vs Packers", "DET @ GB"). A game on
// this week's schedule counts as both of its teams when one of them is named. With a YouTube API key (Set channel on
// Home, or YOUTUBE_API_KEY in .env) the bot asks YouTube; without one it reads the channel's public /live page.
let lastLiveCheck = 0;
let youtubeKeyProblem = "";
async function youtubeLiveNow(channelId, apiKey) {
  // The API key first; if YouTube turns it down (e.g. "Permission denied on the service": the key is limited to the
  // website, or the YouTube Data API isn't turned on for it), the channel's public page instead. Said once in the log.
  if (apiKey) {
    try { return await youtubeLiveByApi(channelId, apiKey); }
    catch (error) {
      if (youtubeKeyProblem !== error.message) {
        youtubeKeyProblem = error.message;
        log(`The YouTube API key didn't work (${error.message}); checking the channel's public page instead. Set YOUTUBE_API_KEY=off in .env to skip the key.`);
      }
    }
  }
  return youtubeLiveByPage(channelId);
}
async function youtubeLiveByApi(channelId, apiKey) {
  {
    const api = async (path) => {
      // Sent as from the league site, so a key limited to the website (as the home page's Latest Stream uses it) works.
      const res = await fetch(`https://www.googleapis.com/youtube/v3/${path}&key=${encodeURIComponent(apiKey)}`, { headers: { referer: new URL("/", SITE_URL).href } });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error?.message || `YouTube ${res.status}`);
      return body;
    };
    const list = await api(`playlistItems?part=contentDetails&maxResults=1&playlistId=UULV${channelId.slice(2)}`);
    const videoId = list.items?.[0]?.contentDetails?.videoId;
    if (!videoId) return null;
    const video = (await api(`videos?part=snippet&id=${videoId}`)).items?.[0];
    return video?.snippet?.liveBroadcastContent === "live" ? { videoId, title: video.snippet.title || "", description: video.snippet.description || "" } : null;
  }
}
async function youtubeLiveByPage(channelId) {
  const res = await fetch(`https://www.youtube.com/channel/${channelId}/live`, { headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120 Safari/537.36", "accept-language": "en-US,en" } });
  if (!res.ok) return null;
  const html = await res.text();
  if (!/"isLiveNow":true/.test(html)) return null; // (a scheduled stream that hasn't started says false)
  const videoId = (html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})"/) || html.match(/"videoId":"([\w-]{11})"/) || [])[1];
  const unescape = (t) => String(t || "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
  const title = unescape((html.match(/<meta name="title" content="([^"]*)"/) || [])[1]);
  const description = unescape((html.match(/<meta name="description" content="([^"]*)"/) || [])[1]);
  return videoId ? { videoId, title, description } : null;
}
// Teams named in a stream's title/description, in the order they appear, paired into games: [[away, home], …] (a team
// named alone is [team]). Only when a single team is named is his opponent added, from that week's schedule (the
// "Week N" in the title, else the league's current week).
function teamsInText(text, teams, seasonGames, currentWeek) {
  const found = [];
  const hay = ` ${String(text || "")} `;
  for (const t of teams) {
    const words = t.name.split(" ");
    const nick = words[words.length - 1], city = words.slice(0, -1).join(" ");
    // Cities two teams share (New York, Los Angeles) don't count on their own.
    const shared = teams.some((o) => o.id !== t.id && o.name.startsWith(`${city} `));
    const names = [t.name, nick, ...(shared ? [] : [city])].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const word = new RegExp(`(?<![A-Za-z])(${names.join("|")})(?![A-Za-z])`, "i");
    const abbr = new RegExp(`(?<![A-Za-z])${t.id}(?![A-Za-z])`); // DET, GB (capitals only)
    const m = word.exec(hay) || abbr.exec(hay);
    if (m) found.push({ id: t.id, at: m.index });
  }
  const ids = found.sort((a, b) => a.at - b.at).map((f) => f.id);
  if (ids.length === 1) {
    const wk = Number((String(text).match(/\bweek\s*(\d{1,2})\b/i) || [])[1]) || currentWeek;
    const game = (seasonGames || []).find((g) => g.week === wk && (g.away === ids[0] || g.home === ids[0]));
    return [game ? [game.away, game.home] : ids];
  }
  const games = [];
  for (let i = 0; i < ids.length; i += 2) games.push(ids.slice(i, i + 2));
  return games;
}
async function postStreamLive(client, state, items) {
  const channelId = env("CHANNEL_STREAM_LOG");
  const yt = items.youtube;
  if (!channelId || !yt?.id) return;
  if (Date.now() - lastLiveCheck < 60 * 1000) return;
  lastLiveCheck = Date.now();
  let live = null;
  const keySetting = String(env("YOUTUBE_API_KEY") || "").trim();
  try { live = await youtubeLiveNow(yt.id, keySetting.toLowerCase() === "off" ? "" : keySetting || yt.apiKey || ""); }
  catch (error) { log(`Couldn't check the YouTube channel: ${error.message}`); return; }
  state.liveAnnounced ||= [];
  if (!live || state.liveAnnounced.includes(live.videoId)) return;
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased()) { log(`Can't post the live stream: channel ${channelId} not found or the bot can't see it.`); return; }
  // The title first: "Jaguars @ Titans" is the game. The description only counts when the title names no team.
  let games = teamsInText(live.title, items.teamNames, items.seasonGames, items.currentWeek);
  if (!games.length) games = teamsInText(live.description, items.teamNames, items.seasonGames, items.currentWeek);
  const teams = games.flat();
  const roles = await teamRolesFor(channel);
  const nick = (id) => (items.teamNames.find((t) => t.id === id)?.name || id).split(" ").pop();
  const tag = (id) => (roles[id] ? `<@&${roles[id]}>` : `@${nick(id)}`);
  const lines = games.map((g) => g.map(tag).join(" vs "));
  const content = [`## 🔴 LIVE NOW: ${live.title || "League stream"}`, lines.join("\n"), `https://www.youtube.com/watch?v=${live.videoId}`].filter(Boolean).join("\n");
  try {
    await channel.send({ content: content.slice(0, 2000), allowedMentions: { parse: [], roles: teams.map((id) => roles[id]).filter(Boolean) } });
    state.liveAnnounced = [...state.liveAnnounced, live.videoId].slice(-200);
    saveState(state);
    log(`Posted the live stream${teams.length ? ` (${teams.join(", ")})` : ""}: ${live.title}`);
  } catch (error) {
    log(`Couldn't post the live stream: ${error.message}`);
  }
}

// Box scores, live: one "Week 10 finals" card per week in CHANNEL_BOXSCORES, posted with the week's first logged game
// and edited as each game after it is logged (a week with more than 12 games grows a second card). Weeks the bot
// already posted in full before this (all their games marked sent) are left alone.
async function postBoxScoresLive(client, state, items) {
  const channelId = channelFor("boxscores");
  state.msgs ||= {};
  state.sent.boxscores ||= [];
  const sent = new Set(state.sent.boxscores);
  const weeks = new Map();
  for (const item of items) {
    if (!weeks.has(item.group)) weeks.set(item.group, []);
    weeks.get(item.group).push(item);
  }
  if (!weeks.size) return;
  let channel = null;
  for (const [group, list] of weeks) {
    const key = `box:${group}`;
    const record = state.msgs[key];
    if (!record && list.every((i) => sent.has(i.key))) continue;
    if (!channelId) { state.sent.boxscores.push(...list.map((i) => i.key).filter((k) => !sent.has(k))); saveState(state); continue; } // not posting these
    channel ||= await client.channels.fetch(channelId).catch(() => null);
    if (!channel?.isTextBased()) { log(`Can't post box scores: channel ${channelId} not found or the bot can't see it.`); return; }
    const messages = await page.evaluate(([list, icons]) => discordMessages("boxscores", list, icons), [list, teamIcons]);
    const payloads = messages.map((m) => ({ embeds: m.embeds.map((e) => cleanEmbed(e, typeColors.boxscores)) }));
    const text = JSON.stringify(payloads);
    if (record && record.text === text) continue;
    try {
      const ids = [...(record?.ids || [])];
      for (let i = 0; i < payloads.length; i += 1) {
        const old = ids[i] ? await channel.messages.fetch(ids[i]).catch(() => null) : null;
        if (old) await old.edit({ content: null, embeds: payloads[i].embeds, allowedMentions: { parse: [] } });
        else ids[i] = (await channel.send({ embeds: payloads[i].embeds, allowedMentions: { parse: [] } })).id;
      }
      for (const extra of ids.splice(payloads.length)) await channel.messages.fetch(extra).then((m) => m.delete()).catch(() => {});
      state.msgs[key] = { ids, text };
      for (const i of list) if (!sent.has(i.key)) { sent.add(i.key); state.sent.boxscores.push(i.key); }
      saveState(state);
      log(`${record ? "Updated" : "Posted"} ${group} (${list.length} game${list.length === 1 ? "" : "s"})`);
    } catch (error) {
      log(`Couldn't post box scores: ${error.message}`);
    }
  }
}

// News (Power Rankings, Mock Drafts, Articles, Independent Media, …): one message per post in its type's channel,
// edited when the post changes (a new Power Rankings ballot, a fix to a mock draft). Posts the bot sent before this
// version stay as they were.
async function postNewsLive(client, state, items) {
  state.newsMsgs ||= {};
  state.sent.news ||= [];
  const sentBefore = new Set(state.sent.news);
  const channels = new Map();
  for (const item of items) {
    let rec = state.newsMsgs[item.key];
    if (!rec && sentBefore.has(item.key)) continue;
    const channelId = newsChannelFor(item.kind);
    // Posted to another channel (a different setting then, or the post's type changed): move it.
    if (rec && rec.channelId !== channelId) {
      const was = await client.channels.fetch(rec.channelId).catch(() => null);
      const old = was?.isTextBased() && rec.msgId ? await was.messages.fetch(rec.msgId).catch(() => null) : null;
      if (old) await old.delete().catch(() => {});
      log(`Moving news ${item.key} from ${rec.channelId} to ${channelId || "(not posted)"}`);
      delete state.newsMsgs[item.key];
      rec = null;
    }
    if (!channelId) { state.sent.news.push(item.key); saveState(state); continue; } // not posting these
    const [message] = await page.evaluate(([it, icons]) => discordMessages("news", [it], icons), [item, teamIcons]);
    const embeds = message.embeds.map((e) => cleanEmbed(e, typeColors.news));
    const content = message.content ? String(message.content).slice(0, 2000) : null;
    const text = JSON.stringify([content, embeds]);
    if (rec && rec.text === text) continue;
    if (!channels.has(channelId)) channels.set(channelId, await client.channels.fetch(channelId).catch(() => null));
    const channel = channels.get(channelId);
    if (!channel?.isTextBased()) { log(`Can't post news: channel ${channelId} not found or the bot can't see it.`); continue; }
    try {
      const old = rec?.msgId ? await channel.messages.fetch(rec.msgId).catch(() => null) : null;
      const msg = old ? await old.edit({ content, embeds }) : await channel.send({ content: content || undefined, embeds, allowedMentions: { parse: [] } });
      state.newsMsgs[item.key] = { channelId, msgId: msg.id, text };
      if (!sentBefore.has(item.key)) { sentBefore.add(item.key); state.sent.news.push(item.key); }
      saveState(state);
      log(`${old ? "Updated" : "Posted"} news (${item.kind || "?"} → ${channelId}): ${embeds[0]?.title || (content || "").split("\n")[0].replace(/^#+\s*/, "") || item.key}`);
    } catch (error) {
      log(`Couldn't post news: ${error.message}`);
    }
  }
  // Keep the record list from growing forever: forget posts that are gone from the site.
  const live = new Set(items.map((i) => i.key));
  for (const key of Object.keys(state.newsMsgs)) if (!live.has(key)) delete state.newsMsgs[key];
}

// Stream updates: one message per depth-chart update in the stream channel (CHANNEL_ADMIN_STREAM, else CHANNEL_ADMIN).
// It's edited as the GM adds changes, and when the update is marked done (or deleted) on the site the message is
// deleted (STREAM_DONE=mark in .env turns it into "✅ Done" instead). Moved back to waiting: it's posted again.
async function postStreamUpdates(client, state, items) {
  state.streamMsgs ||= {};
  const channelId = alertChannelFor("admin:stream");
  const sentBefore = new Set(state.sent.alerts || []);
  // Done updates are deleted from Discord; STREAM_DONE=mark keeps them as a green "✅ Done" message instead.
  const deleteDone = String(env("STREAM_DONE") || "").toLowerCase() !== "mark";
  let channel = null;
  const getChannel = async () => {
    channel ||= await client.channels.fetch(channelId).catch(() => null);
    return channel?.isTextBased() ? channel : null;
  };
  const live = new Set(items.map((i) => i.id));
  // Deleted on the site: treat like done.
  for (const [id, rec] of Object.entries(state.streamMsgs)) {
    if (live.has(id)) continue;
    const ch = await getChannel();
    const msg = ch && rec.msgId ? await ch.messages.fetch(rec.msgId).catch(() => null) : null;
    if (msg) {
      if (deleteDone) await msg.delete().catch(() => {});
      else if (!rec.done) await msg.edit({ embeds: [cleanEmbed({ ...rec.embed, title: `✅ Done: ${String(rec.embed?.title || "Depth chart update").replace(/^✅ Done: /, "")}`, color: 0x22c55e }, 0x22c55e)] }).catch(() => {});
    }
    delete state.streamMsgs[id];
    saveState(state);
  }
  if (!channelId) return;
  for (const item of items) {
    const rec = state.streamMsgs[item.id];
    // Never posted here: an update that's already done, or one an older bot version posted, stays as it is.
    if (!rec && (item.done || sentBefore.has(`admin-stream-${item.id}`))) continue;
    const embed = cleanEmbed(item.embed, item.embed.color);
    const text = JSON.stringify(embed);
    if (rec && rec.text === text && !(item.done && deleteDone && rec.msgId)) continue;
    const ch = await getChannel();
    if (!ch) { log(`Can't post stream updates: channel ${channelId} not found or the bot can't see it.`); return; }
    try {
      const old = rec?.msgId ? await ch.messages.fetch(rec.msgId).catch(() => null) : null;
      if (item.done && deleteDone) {
        if (old) await old.delete().catch(() => {});
        state.streamMsgs[item.id] = { msgId: null, text, embed: item.embed, done: true };
        log(`Deleted the done stream update for ${item.embed.title}`);
      } else if (old) {
        await old.edit({ embeds: [embed] });
        state.streamMsgs[item.id] = { msgId: old.id, text, embed: item.embed, done: item.done };
        log(`Updated ${item.embed.title}`);
      } else {
        const sent = await ch.send({ embeds: [embed], allowedMentions: { parse: [] } });
        state.streamMsgs[item.id] = { msgId: sent.id, text, embed: item.embed, done: item.done };
        log(`Posted ${item.embed.title}`);
      }
      state.sent.alerts = [...(state.sent.alerts || []), `admin-stream-${item.id}`];
      saveState(state);
    } catch (error) {
      log(`Couldn't post a stream update: ${error.message}`);
    }
  }
}

// ---------- Commands ----------
const commandDefs = [
  { name: "standings", description: "Division standings", options: [{ type: 3, name: "conference", description: "AFC or NFC", required: false, choices: [{ name: "AFC", value: "AFC" }, { name: "NFC", value: "NFC" }] }] },
  { name: "schedule", description: "A week's games (and scores once played)", options: [{ type: 4, name: "week", description: "Week 1–18 (default: this week)", required: false, min_value: 1, max_value: 22 }] },
  { name: "team", description: "A team's record, cap room, playoff chances and staff", options: [{ type: 3, name: "team", description: "Team name or abbreviation, e.g. KC or Chiefs", required: true }] },
  { name: "picks", description: "Draft picks a team owns", options: [{ type: 3, name: "team", description: "Team name or abbreviation", required: true }] },
  { name: "playoffs", description: "Playoff chances", options: [{ type: 3, name: "conference", description: "AFC or NFC", required: false, choices: [{ name: "AFC", value: "AFC" }, { name: "NFC", value: "NFC" }] }] }
];

// Each command is answered in the site's page with the site's own functions. Returns an embed or { error }.
async function answer(name, opts) {
  return page.evaluate(([name, opts]) => {
    const data = readStoredOffice();
    const base = location.href.replace(/[?#].*$/, "").replace(/[^/]*$/, "");
    const rec = (id) => { const r = teamRecord(data, id); return `${r.w}-${r.l}${r.t ? `-${r.t}` : ""}`; };
    const logo = (id) => { const t = nflTeams.find((x) => x.id === id); return t ? `https://a.espncdn.com/i/teamlogos/nfl/500/${t.logo}.png` : undefined; };
    const team = () => { const id = lookupTeamId(opts.team || ""); return id && nflTeams.some((t) => t.id === id) ? id : null; };
    const season = playoffSeason(data);
    if (name === "standings") {
      const confs = opts.conference ? [opts.conference] : ["AFC", "NFC"];
      const fields = nflDivisions.filter((d) => confs.includes(d.conference)).map((d) => ({
        name: d.name, inline: true,
        value: d.teams.map((id) => ({ teamId: id, record: teamRecord(data, id) })).sort(compareRecords)
          .map((e, i) => `${i + 1}. ${teamName(e.teamId)} **${rec(e.teamId)}**`).join("\n")
      }));
      return { title: `${season} Standings${opts.conference ? ` · ${opts.conference}` : ""}`, fields, url: `${base}standings.html` };
    }
    if (name === "schedule") {
      const week = opts.week || leagueCurrentWeek(data).week;
      const games = (data.schedule || []).filter((g) => !isPreseasonScheduled(g) && g.season === season && g.week === week);
      if (!games.length) return { error: `No ${season} Week ${week} games on the schedule.` };
      // Same look as the schedule post: headings (bigger type) with team logos.
      const icon = (id) => `{{team:${id}}}`;
      const nick = (id) => teamName(id).split(" ").pop();
      const lines = games.map((g) => {
        const r = resultForScheduled(data, g);
        if (r) {
          const a = r.teams.find((t) => t.team === g.away), h = r.teams.find((t) => t.team === g.home);
          return `### ${icon(g.away)}${nick(g.away)} ${a?.score ?? "?"}  @  ${icon(g.home)}${nick(g.home)} ${h?.score ?? "?"} · Final`;
        }
        return `### {{mention:${g.away}}} (${rec(g.away)}) vs {{mention:${g.home}}} (${rec(g.home)})`;
      });
      return { content: [`## 🏈 ${season} ${scheduleWeekName(week)}`, ...lines, `-# [Full schedule ›](${base}schedule.html)`].join("\n") };
    }
    if (name === "team") {
      const id = team();
      if (!id) return { error: `I don't know the team "${opts.team}". Try an abbreviation like KC or a name like Chiefs.` };
      const year = faSigningYear(data);
      const cap = seasonCapFigures(id, year, data);
      let chance = "";
      try { const c = playoffChances(data, { sims: 1500 }).teams[id]; chance = playoffChanceText(c); } catch { /* no chances */ }
      const staff = teamManagers(data, id).map((m) => `${m.role || "Member"}: ${m.name}`).join("\n");
      return {
        author: { name: teamName(id), icon_url: logo(id) }, thumbnail: { url: logo(id) },
        title: `${teamName(id)} · ${rec(id)}`,
        fields: [
          { name: `${year} cap room`, value: cap.remaining === null ? "Base cap not set" : `${cap.remaining < 0 ? "−" : ""}${formatCurrency(Math.abs(cap.remaining))}`, inline: true },
          { name: "Top 51 cap room", value: cap.top51Remaining === null ? "—" : `${cap.top51Remaining < 0 ? "−" : ""}${formatCurrency(Math.abs(cap.top51Remaining))}`, inline: true },
          { name: "Playoff chances", value: chance || "—", inline: true },
          ...(staff ? [{ name: "Staff", value: staff.slice(0, 1024), inline: false }] : [])
        ],
        url: `${base}team.html?team=${id}`
      };
    }
    if (name === "picks") {
      const id = team();
      if (!id) return { error: `I don't know the team "${opts.team}".` };
      const picks = (data.picks || []).filter((p) => p.currentOwner === id).sort(comparePicks);
      if (!picks.length) return { error: `The ${teamName(id)} don't own any draft picks right now.` };
      const years = [...new Set(picks.map((p) => p.year))];
      return {
        author: { name: teamName(id), icon_url: logo(id) }, title: "Owned draft picks",
        fields: years.slice(0, 25).map((y) => ({ name: String(y), inline: true,
          value: picks.filter((p) => p.year === y).map((p) => `Rd ${pickRoundLabel(p)}${p.originalTeam !== id ? ` (from ${p.originalTeam})` : ""}`).join("\n").slice(0, 1024) })),
        url: `${base}team.html?team=${id}#draft-picks`
      };
    }
    if (name === "playoffs") {
      const chances = playoffChances(data, { sims: 2000 });
      const confs = opts.conference ? [opts.conference] : ["AFC", "NFC"];
      const fields = confs.map((c) => {
        const ids = nflDivisions.filter((d) => d.conference === c).flatMap((d) => d.teams)
          .sort((a, b) => chances.teams[b].pct - chances.teams[a].pct || compareRecords({ teamId: a, record: teamRecord(data, a) }, { teamId: b, record: teamRecord(data, b) }));
        return { name: c, inline: true, value: ids.map((id) => `${teamName(id)} (${rec(id)}) **${playoffChanceText(chances.teams[id])}**`).join("\n").slice(0, 1024) };
      });
      return { title: `${season} playoff chances`, fields, url: `${base}standings.html` };
    }
    return { error: "Unknown command." };
  }, [name, opts]);
}

// ---------- Run ----------
(async () => {
  if (CHECK_ONLY) {
    await openSite();
    const items = await readItems();
    for (const t of TYPES) console.log(`${t}: ${items[t].length} item(s)${items[t].length ? ` · newest: ${items[t].at(-1).embed.title || items[t].at(-1).embed.author?.name || ""}` : ""}`);
    const kinds = {};
    for (const i of items.transactions) kinds[i.kind] = (kinds[i.kind] || 0) + 1;
    console.log("transactions by kind:", Object.entries(kinds).map(([k, n]) => `${k} ${n} → ${txChannelFor(k) || "(not posted)"}`).join(" · ") || "none");
    const newsKinds = {};
    for (const i of items.news) newsKinds[i.kind] = (newsKinds[i.kind] || 0) + 1;
    console.log("news by kind:", Object.entries(newsKinds).map(([k, n]) => `${k || "?"} ${n} → ${newsChannelFor(k) || "(not posted)"}`).join(" · ") || "none");
    const scopes = {};
    for (const i of items.alerts) scopes[i.scope] = (scopes[i.scope] || 0) + 1;
    console.log(`alerts: ${items.alerts.length} open right now`);
    for (const [scope, n] of Object.entries(scopes)) console.log(`  ${scope}: ${n} → ${alertChannelFor(scope) || "(no channel set)"}`);
    if (items.alerts.length) console.log("  e.g.", JSON.stringify(items.alerts[0].embed).slice(0, 300));
    for (const [name, opts] of [["standings", {}], ["schedule", {}], ["team", { team: "chiefs" }], ["picks", { team: "BUF" }], ["playoffs", { conference: "AFC" }], ["team", { team: "zzz" }]]) console.log(`/${name}:`, JSON.stringify(await answer(name, opts)).slice(0, 220));
    await browser.close();
    return;
  }
  for (const key of ["DISCORD_TOKEN", "CLIENT_ID", "GUILD_ID"]) {
    if (!process.env[key] || /paste-your/.test(process.env[key])) { console.error(`Fill in ${key} in bot/.env first (see .env.example).`); process.exit(1); }
  }
  const { Client, GatewayIntentBits, REST, Routes, Events } = require("discord.js");
  const client = new Client({ intents: [GatewayIntentBits.Guilds] });
  const state = loadState();
  log(`News channels: ${["rankings", "mock", "article", "independent"].map((k) => `${k} → ${newsChannelFor(k) || "not posted"}`).join(", ")}`);
  log(`Opening ${SITE_URL}…`);
  await openSite();
  client.once(Events.ClientReady, async () => {
    log(`Logged in as ${client.user.tag}.`);
    // Kinds of posts with no channel set aren't posted at all (and are skipped for good), so say which.
    const off = TYPES.filter((t) => !channelFor(t));
    if (off.length) log(`Not posting (no channel in .env): ${off.map((t) => `${t} (CHANNEL_${t.toUpperCase()})`).join(", ")}.`);
    try {
      await new REST({ version: "10" }).setToken(process.env.DISCORD_TOKEN)
        .put(Routes.applicationGuildCommands(process.env.CLIENT_ID, process.env.GUILD_ID), { body: commandDefs });
      log("Commands ready: /standings /schedule /team /picks /playoffs");
    } catch (error) { log(`Couldn't register commands: ${error.message}`); }
    await setupTeamEmojis();
    let busy = false;
    const tick = async () => {
      if (busy) return;
      busy = true;
      try { await postNew(client, state); } catch (error) { log(`Check failed: ${error.message}`); }
      busy = false;
    };
    await tick();
    setInterval(tick, POLL_MS);
  });
  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isChatInputCommand()) return;
    await interaction.deferReply();
    try {
      await refreshSite();
      const opts = Object.fromEntries(interaction.options.data.map((o) => [o.name, o.value]));
      const result = await answer(interaction.commandName, opts);
      if (result.error) await interaction.editReply(result.error);
      else if (result.content) {
        const roles = await teamRolesFor(interaction.channel);
        const nickOf = await page.evaluate(() => Object.fromEntries(nflTeams.map((t) => [t.id, t.name.split(" ").pop()])));
        const content = result.content.replace(/\{\{team:([A-Z]{2,3})\}\}/g, (m, id) => (teamIcons[id] ? `${teamIcons[id]} ` : ""))
          .replace(/\{\{mention:([A-Z]{2,3})\}\}/g, (m, id) => (roles[id] ? `<@&${roles[id]}>` : `@${nickOf[id] || id}`));
        await interaction.editReply({ content: content.slice(0, 2000), allowedMentions: { parse: [] } }); // shown as tags, no pings
      }
      else await interaction.editReply({ embeds: [cleanEmbed(result, 0x1d4ed8)] });
    } catch (error) {
      await interaction.editReply(`Something went wrong reading the league: ${error.message}`).catch(() => {});
    }
  });
  process.on("SIGINT", async () => { log("Stopping."); await browser?.close().catch(() => {}); client.destroy(); process.exit(0); });
  await client.login(process.env.DISCORD_TOKEN);
})().catch((error) => { console.error(error); process.exit(1); });

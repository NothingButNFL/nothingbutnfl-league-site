// NBNFL Twitter: short posts (280 characters) by the league's GMs and commissioners, with likes, replies,
// image/GIF links, #TEAM tags and @Name mentions. Stored in data.tweets (see validTweets in league-core.js).
// Who can post: anyone who can save on this page (siteMayEditPage: commissioners and GMs; viewers just read).
// Delete: your own posts; commissioners can delete any. New posts go to Discord as the "NBNFL Twitter" type.
const twFeed = document.querySelector("#tw-feed");
const twForm = document.querySelector("#tw-compose");
const twText = document.querySelector("#tw-text");
const twImage = document.querySelector("#tw-image");
const twCount = document.querySelector("#tw-count");
const twStatus = document.querySelector("#tw-status");
const twNotice = document.querySelector("#tw-notice");
const twReplyNote = document.querySelector("#tw-reply-note");
const twTeam = document.querySelector("#tw-team");
const twMore = document.querySelector("#tw-more");
const twPageSize = 30;

let twData = emptyOfficeData();
let twFilter = "all";
let twShown = twPageSize;
let twReplyTo = null;
const twOpenThreads = new Set();
try {
  twData = readStoredOffice() || emptyOfficeData();
} catch (error) {
  twNotice.hidden = false;
  twNotice.textContent = "Saved league data could not be read, so posting is off. It has not been overwritten.";
}

// Who's posting: the signed-in member on nfl.nbn.today; "Commissioner" in a local copy.
const twMe = () => {
  const me = siteMe();
  return { name: me.name || (me.isCommissioner ? "Commissioner" : "Member"), teamId: me.teamId || "" };
};
const twEl = (tag, className, text) => { const e = document.createElement(tag); if (className) e.className = className; if (text !== undefined) e.textContent = text; return e; };
const twLogo = (teamId) => `https://a.espncdn.com/i/teamlogos/nfl/500/${nflTeams.find((t) => t.id === teamId)?.logo || String(teamId).toLowerCase()}.png`;
// Posts: the saved ones plus the fans' reactions to the box scores (fanTweets in league-core.js, worked out each time;
// a liked one is saved under the same id and replaces the worked-out copy).
let twFanCache = null;
const twTweets = () => {
  const saved = twData.tweets || [];
  if (!twFanCache || twFanCache.games !== twData.games) {
    let fans = [];
    try { fans = typeof fanTweets === "function" ? fanTweets(twData) : []; } catch { fans = []; }
    twFanCache = { games: twData.games, fans };
  }
  const ids = new Set(saved.map((t) => t.id));
  return [...saved, ...twFanCache.fans.filter((t) => !ids.has(t.id))];
};

function twAgo(iso) {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: new Date(iso).getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}

// Known @handles: league members and anyone who has posted.
function twHandles() {
  const map = new Map();
  for (const name of [...(twData.members || []).map((m) => m.name), ...twTweets().map((t) => t.author)]) {
    const h = tweetHandle(name).toLowerCase();
    if (h && !map.has(h)) map.set(h, name);
  }
  return map;
}
const twTeamIds = new Set(nflTeams.map((t) => t.id));
const twTagsIn = (text) => [...String(text).matchAll(/#([A-Za-z]{2,3})\b/g)].map((m) => m[1].toUpperCase()).filter((id) => twTeamIds.has(id));
const twMentions = (text) => [...String(text).matchAll(/@([A-Za-z0-9_]+)/g)].map((m) => m[1].toLowerCase());

// Post text with #TEAM links, @mentions and plain links (built with DOM nodes, never HTML).
function twBody(text) {
  const p = twEl("p", "tw-text");
  const handles = twHandles();
  const re = /(#[A-Za-z]{2,3}\b|@[A-Za-z0-9_]+|https?:\/\/[^\s]+)/g;
  let last = 0;
  for (const m of String(text).matchAll(re)) {
    if (m.index > last) p.append(text.slice(last, m.index));
    const tok = m[0];
    if (tok[0] === "#" && twTeamIds.has(tok.slice(1).toUpperCase())) {
      const a = twEl("a", "tw-tag", tok.toUpperCase());
      a.href = `team.html?team=${tok.slice(1).toUpperCase()}`;
      p.append(a);
    } else if (tok[0] === "@" && handles.has(tok.slice(1).toLowerCase())) {
      const b = twEl("button", "tw-mention", tok);
      b.type = "button";
      b.title = handles.get(tok.slice(1).toLowerCase());
      b.addEventListener("click", () => { twFilter = "search:" + handles.get(tok.slice(1).toLowerCase()); twRender(); });
      p.append(b);
    } else if (/^https?:\/\//.test(tok)) {
      const a = twEl("a", "tw-link", tok.length > 40 ? `${tok.slice(0, 38)}…` : tok);
      a.href = tok; a.target = "_blank"; a.rel = "noopener noreferrer";
      p.append(a);
    } else p.append(tok);
    last = m.index + tok.length;
  }
  if (last < text.length) p.append(text.slice(last));
  return p;
}

// Save a change made to the latest stored data (re-read first so others' new posts aren't lost).
function twChange(mutate, message) {
  if (!siteMayEditPage()) { siteNoteBlocked?.(); return false; }
  let data;
  try { data = readStoredOffice() || emptyOfficeData(); } catch (error) { twStatus.textContent = `Could not read league data: ${error.message}`; return false; }
  data.tweets = data.tweets || [];
  if (mutate(data) === false) return false;
  // Keep the newest posts if the feed ever fills up.
  if (data.tweets.length > tweetLimits.count) data.tweets = data.tweets.sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).slice(0, tweetLimits.count);
  try {
    const result = writeStoredOffice(data);
    if (result === false) return false;
    twData = readStoredOffice() || data;
    if (message) twStatus.textContent = message;
    twRender();
    return true;
  } catch (error) {
    twStatus.textContent = `Could not save: ${error.message}. Nothing was changed.`;
    return false;
  }
}

function twSetReply(tweet) {
  twReplyTo = tweet ? tweet.id : null;
  twReplyNote.hidden = !tweet;
  twReplyNote.replaceChildren();
  if (tweet) {
    const cancel = twEl("button", "tw-reply-cancel", "Cancel");
    cancel.type = "button";
    cancel.addEventListener("click", () => twSetReply(null));
    twReplyNote.append(`Replying to @${tweetHandle(tweet.author)} `, cancel);
    if (!twText.value.includes(`@${tweetHandle(tweet.author)}`)) twText.value = `@${tweetHandle(tweet.author)} ${twText.value}`;
    twText.focus();
    twForm.scrollIntoView({ behavior: "smooth", block: "center" });
    twUpdateCount();
  }
}

function twCard(t, { reply = false } = {}) {
  const me = twMe();
  const card = twEl("article", `tw-card${reply ? " is-reply" : ""}`);
  card.id = `tw-${t.id}`;
  const avatar = twEl("div", "tw-avatar");
  if (t.teamId) {
    const img = twEl("img"); img.src = twLogo(t.teamId); img.alt = ""; img.loading = "lazy";
    avatar.append(img);
  } else avatar.textContent = (t.author.match(/\b\w/g) || ["?"]).slice(0, 2).join("").toUpperCase();
  const main = twEl("div", "tw-main");
  const head = twEl("div", "tw-head");
  head.append(twEl("strong", "tw-name", t.author), twEl("span", "tw-handle", `@${tweetHandle(t.author)}`));
  if (t.teamId) head.append(twEl("span", "tw-team", t.teamId));
  if (t.fan) { const badge = twEl("span", "tw-fan", "FAN"); badge.title = "A made-up fan reacting to the box score"; head.append(badge); }
  const when = twEl("time", "tw-time", `· ${twAgo(t.date)}`);
  when.dateTime = t.date; when.title = new Date(t.date).toLocaleString();
  head.append(when);
  main.append(head);
  if (t.replyTo) {
    const parent = twTweets().find((x) => x.id === t.replyTo);
    if (parent && !reply) main.append(twEl("p", "tw-replying", `Replying to @${tweetHandle(parent.author)}`));
  }
  if (t.text) main.append(twBody(t.text));
  if (t.image) {
    const a = twEl("a", "tw-image"); a.href = t.image; a.target = "_blank"; a.rel = "noopener noreferrer";
    const img = twEl("img"); img.src = t.image; img.alt = "Posted image"; img.loading = "lazy";
    img.addEventListener("error", () => { a.replaceChildren(twEl("span", "tw-image-broken", "Image couldn't load: open link")); });
    a.append(img);
    main.append(a);
  }
  const replies = twTweets().filter((x) => x.replyTo === t.id).sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  const actions = twEl("div", "tw-actions");
  const canAct = siteMayEditPage();
  const replyBtn = twEl("button", "tw-action", `💬 ${replies.length || ""}`.trim());
  replyBtn.type = "button"; replyBtn.title = "Reply";
  replyBtn.disabled = !canAct;
  replyBtn.addEventListener("click", () => twSetReply(t));
  const liked = (t.likes || []).includes(me.name);
  const likeBtn = twEl("button", `tw-action tw-like${liked ? " is-liked" : ""}`, `${liked ? "♥" : "♡"} ${(t.likes || []).length || ""}`.trim());
  likeBtn.type = "button"; likeBtn.title = (t.likes || []).length ? `Liked by ${t.likes.join(", ")}` : "Like";
  likeBtn.setAttribute("aria-pressed", String(liked));
  likeBtn.disabled = !canAct;
  likeBtn.addEventListener("click", () => twChange((data) => {
    if (t.fan && !data.tweets.some((y) => y.id === t.id)) data.tweets.push({ ...t, likes: [] });
    const x = data.tweets.find((y) => y.id === t.id);
    if (!x) return false;
    x.likes = x.likes || [];
    x.likes = x.likes.includes(me.name) ? x.likes.filter((n) => n !== me.name) : [...x.likes, me.name];
  }));
  actions.append(replyBtn, likeBtn);
  if (replies.length && !reply) {
    const open = twOpenThreads.has(t.id);
    const toggle = twEl("button", "tw-action tw-thread", open ? "Hide replies" : `Show ${replies.length} repl${replies.length === 1 ? "y" : "ies"}`);
    toggle.type = "button";
    toggle.addEventListener("click", () => { open ? twOpenThreads.delete(t.id) : twOpenThreads.add(t.id); twRender(); });
    actions.append(toggle);
  }
  if (canAct && !t.fan && (siteIsCommissioner() || t.author === me.name)) {
    const del = twEl("button", "tw-action tw-delete", "Delete");
    del.type = "button";
    del.addEventListener("click", async () => {
      if (!await confirmAction(`Delete this post${replies.length ? " and its replies" : ""}?`, { confirmLabel: "Delete", danger: true })) return;
      twChange((data) => {
        const gone = new Set([t.id]);
        let grew = true;
        while (grew) { grew = false; for (const y of data.tweets) if (y.replyTo && gone.has(y.replyTo) && !gone.has(y.id)) { gone.add(y.id); grew = true; } }
        data.tweets = data.tweets.filter((y) => !gone.has(y.id));
      }, "Post deleted.");
    });
    actions.append(del);
  }
  main.append(actions);
  card.append(avatar, main);
  if (replies.length && !reply && twOpenThreads.has(t.id)) {
    const thread = twEl("div", "tw-thread-list");
    const walk = (id, depth) => {
      for (const r of twTweets().filter((x) => x.replyTo === id).sort((a, b) => Date.parse(a.date) - Date.parse(b.date))) {
        thread.append(twCard(r, { reply: true }));
        if (depth < 20) walk(r.id, depth + 1);
      }
    };
    walk(t.id, 0);
    const wrap = twEl("div", "tw-card-wrap");
    wrap.append(card, thread);
    return wrap;
  }
  return card;
}

function twRender() {
  const me = twMe();
  twData.tweets = twData.tweets || [];
  // Top-level posts only in the timeline; replies live in their thread (and in Mentions / My posts).
  let list = twTweets();
  const team = twTeam.value;
  const myHandle = tweetHandle(me.name).toLowerCase();
  if (twFilter === "mentions") list = list.filter((t) => twMentions(t.text).includes(myHandle));
  else if (twFilter === "mine") list = list.filter((t) => t.author === me.name);
  else if (twFilter.startsWith("search:")) { const who = twFilter.slice(7); list = list.filter((t) => t.author === who || twMentions(t.text).includes(tweetHandle(who).toLowerCase())); }
  else list = list.filter((t) => !t.replyTo || !twTweets().some((p) => p.id === t.replyTo));
  if (team) list = list.filter((t) => t.teamId === team || twTagsIn(t.text).includes(team));
  list = [...list].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  for (const b of document.querySelectorAll(".tw-filter")) b.classList.toggle("is-active", b.dataset.filter === twFilter);
  const items = list.slice(0, twShown).map((t) => twCard(t));
  if (twFilter.startsWith("search:")) {
    const clear = twEl("button", "tw-filter is-active", `Posts with ${twFilter.slice(7)} ✕`);
    clear.type = "button";
    clear.addEventListener("click", () => { twFilter = "all"; twRender(); });
    items.unshift(clear);
  }
  twFeed.replaceChildren(...(items.length ? items : [twEl("p", "empty-state",
    twFilter === "mentions" ? "Nobody has mentioned you yet." : twFilter === "mine" ? "You haven't posted yet." : "No posts yet. Be the first!")]));
  twMore.hidden = list.length <= twShown;
  // Who you're posting as.
  const who = document.querySelector("#tw-who");
  who.replaceChildren();
  if (siteMayEditPage()) {
    who.append("Posting as ", twEl("strong", "", me.name), ` @${tweetHandle(me.name)}`, me.teamId ? ` · ${me.teamId}` : "");
  }
}

function twUpdateCount() {
  const left = 280 - twText.value.length;
  twCount.textContent = String(left);
  twCount.classList.toggle("is-low", left < 20);
}

twText.addEventListener("input", twUpdateCount);
twForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = twText.value.trim();
  const image = twImage.value.trim();
  if (!text && !image) { twStatus.textContent = "Write something or add an image link first."; return; }
  if (text.length > 280) { twStatus.textContent = "Posts are limited to 280 characters."; return; }
  if (image && (!/^https:\/\/\S+$/i.test(image) || image.length > tweetLimits.image)) { twStatus.textContent = "Image links must start with https:// (Giphy, Tenor, Imgur, Discord…)."; return; }
  const me = twMe();
  const tweet = { id: `tw-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, author: me.name, text, date: new Date().toISOString(), likes: [] };
  if (me.teamId && nflTeams.some((t) => t.id === me.teamId)) tweet.teamId = me.teamId;
  if (image) tweet.image = image;
  const replyTo = twReplyTo;
  if (replyTo) tweet.replyTo = replyTo;
  if (twChange((data) => { data.tweets.push(tweet); }, replyTo ? "Reply posted." : "Posted.")) {
    twText.value = ""; twImage.value = "";
    if (replyTo) {
      let root = twTweets().find((t) => t.id === replyTo);
      while (root?.replyTo && twTweets().some((t) => t.id === root.replyTo)) root = twTweets().find((t) => t.id === root.replyTo);
      if (root) twOpenThreads.add(root.id);
      twSetReply(null);
      twRender();
    }
    twUpdateCount();
  }
});
for (const b of document.querySelectorAll(".tw-filter")) b.addEventListener("click", () => { twFilter = b.dataset.filter; twShown = twPageSize; twRender(); });
twTeam.append(...[...nflTeams].sort((a, b) => a.id.localeCompare(b.id)).map((t) => new Option(`${t.id} · ${teamName(t.id)}`, t.id)));
twTeam.addEventListener("change", () => { twShown = twPageSize; twRender(); });
twMore.addEventListener("click", () => { twShown += twPageSize; twRender(); });

// Viewers (and anyone who can't save here) just read.
if (!siteMayEditPage()) {
  twForm.hidden = true;
  if (twNotice.hidden) { twNotice.hidden = false; twNotice.textContent = "Only GMs and commissioners can post. You can still read the feed."; }
}
// Refresh when league data changes (another tab, or a sync from nfl.nbn.today).
window.addEventListener("storage", (event) => {
  if (event.key !== officeStorageKey) return;
  try { twData = readStoredOffice() || twData; twRender(); } catch { /* keep what's shown */ }
});
setInterval(() => { for (const t of document.querySelectorAll(".tw-time")) { const iso = t.dateTime; if (iso) t.textContent = `· ${twAgo(iso)}`; } }, 60000);
twUpdateCount();
twRender();
// Open a linked post's thread (twitter.html#tw-ID).
if (location.hash.startsWith("#tw-")) {
  const id = decodeURIComponent(location.hash.slice(4));
  let root = twTweets().find((t) => t.id === id);
  while (root?.replyTo && twTweets().some((t) => t.id === root.replyTo)) root = twTweets().find((t) => t.id === root.replyTo);
  if (root) { twOpenThreads.add(root.id); twRender(); document.getElementById(`tw-${id}`)?.scrollIntoView({ block: "center" }); }
}

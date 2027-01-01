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
  return { name: me.name || (typeof siteIsCommissioner === "function" && siteIsCommissioner() ? "Commissioner" : "Member"), teamId: me.teamId || "" };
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
    try { if (typeof statDeskTweets === "function") fans = [...fans, ...statDeskTweets(twData)]; } catch { /* no stat desk */ }
    twFanCache = { games: twData.games, fans };
  }
  const ids = new Set(saved.map((t) => t.id));
  return [...saved, ...twFanCache.fans.filter((t) => !ids.has(t.id))];
};

// ---- Made-up accounts (data.tweetAccounts; see validTweetAccounts in league-core.js) ----
let twPostAs = ""; // "" = yourself, else one of your accounts' ids
const twAccounts = () => twData.tweetAccounts || [];
const twAccount = (id) => twAccounts().find((a) => a.id === id) || null;
const twMyAccounts = () => twAccounts().filter((a) => a.owner === twMe().name);
// A post's @handle: its account's own handle, else made from the author's name.
const twHandleOf = (t) => (t.account && twAccount(t.account)?.handle) || t.handle || tweetHandle(t.author);
// Who wrote a post, for "My posts" and delete rights: the member who runs the account, else the author.
const twWriter = (t) => t.by || t.author;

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
  for (const a of twAccounts()) map.set(a.handle.toLowerCase(), a.name);
  for (const name of [...(twData.members || []).map((m) => m.name), ...twTweets().filter((t) => !t.account).map((t) => t.author)]) {
    const h = tweetHandle(name).toLowerCase();
    if (h && !map.has(h)) map.set(h, name);
  }
  return map;
}
const twTeamIds = new Set(nflTeams.map((t) => t.id));
const twTagsIn = (text) => [...String(text).matchAll(/#([A-Za-z]{2,3})\b/g)].map((m) => m[1].toUpperCase()).filter((id) => twTeamIds.has(id));
const twMentions = (text) => [...String(text).matchAll(/@([A-Za-z0-9_]+)/g)].map((m) => m[1].toLowerCase());

const twPlayerLinks = (segment, tags) => playerLinkNodes(twData, segment, tags, "tw-player");
// A post's image/GIF: a picture, a looping clip, or a GIF site's own player (Klipy, Tenor page links), with the link under it.
function twMediaBlock(link) {
  const media = tweetMedia(link) || { img: link };
  const box = twEl("div", "tw-image");
  const open = twEl("a", "tw-image-link"); open.href = link; open.target = "_blank"; open.rel = "noopener noreferrer";
  const broken = () => { open.textContent = "Image couldn't load: open link"; open.className = "tw-image-broken"; box.replaceChildren(open); };
  if (media.klipy) {
    // A Klipy page link (posts made before links were looked up when posting): fetch its GIF now.
    open.textContent = "Loading GIF…"; open.className = "tw-image-source";
    box.append(open);
    klipyMediaUrl(media.klipy.kind, media.klipy.slug).then((url) => {
      if (!url) { broken(); return; }
      const shown = /\.(mp4|webm)$/i.test(url) ? Object.assign(twEl("video"), { src: url, autoplay: true, loop: true, muted: true, playsInline: true }) : Object.assign(twEl("img"), { src: url, alt: "Posted GIF" });
      shown.addEventListener("error", broken);
      open.className = "tw-image-link"; open.replaceChildren(shown);
    });
    return box;
  }
  if (media.frame) {
    const frame = twEl("iframe", "tw-image-frame");
    frame.src = media.frame; frame.title = "Posted GIF"; frame.loading = "lazy";
    frame.setAttribute("allowfullscreen", ""); frame.referrerPolicy = "no-referrer-when-downgrade";
    frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups");
    open.textContent = "Open GIF ↗"; open.className = "tw-image-source";
    box.append(frame, open);
    return box;
  }
  if (media.video) {
    const v = twEl("video"); v.src = media.video; v.autoplay = true; v.loop = true; v.muted = true; v.playsInline = true; v.preload = "metadata";
    v.addEventListener("error", broken);
    open.append(v); box.append(open);
    return box;
  }
  const img = twEl("img"); img.src = media.img; img.alt = "Posted image"; img.loading = "lazy";
  img.addEventListener("error", broken);
  open.append(img); box.append(open);
  return box;
}
// Post text with #TEAM links, @mentions, player links and plain links (built with DOM nodes, never HTML).
function twBody(text) {
  const p = twEl("p", "tw-text");
  const handles = twHandles();
  const tags = twTagsIn(text);
  const plain = (segment) => p.append(...twPlayerLinks(segment, tags));
  const re = /(#[A-Za-z]{2,3}\b|@[A-Za-z0-9_]+|https?:\/\/[^\s]+)/g;
  let last = 0;
  for (const m of String(text).matchAll(re)) {
    if (m.index > last) plain(text.slice(last, m.index));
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
  if (last < text.length) plain(text.slice(last));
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
    twReplyNote.append(`Replying to @${twHandleOf(tweet)} `, cancel);
    if (!twText.value.includes(`@${twHandleOf(tweet)}`)) twText.value = `@${twHandleOf(tweet)} ${twText.value}`;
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
  const acct = t.account ? twAccount(t.account) : null;
  if (acct?.avatar) {
    const img = twEl("img"); img.src = acct.avatar; img.alt = ""; img.loading = "lazy";
    img.addEventListener("error", () => { avatar.textContent = (t.author.match(/\b\w/g) || ["?"]).slice(0, 2).join("").toUpperCase(); });
    avatar.append(img);
  } else if (t.teamId && !t.account) {
    const img = twEl("img"); img.src = twLogo(t.teamId); img.alt = ""; img.loading = "lazy";
    avatar.append(img);
  } else avatar.textContent = (t.author.match(/\b\w/g) || ["?"]).slice(0, 2).join("").toUpperCase();
  if (t.account) avatar.classList.add("is-account");
  const main = twEl("div", "tw-main");
  const head = twEl("div", "tw-head");
  const nameEl = twEl("strong", "tw-name", t.author);
  if (acct?.bio) nameEl.title = acct.bio;
  head.append(nameEl, twEl("span", "tw-handle", `@${twHandleOf(t)}`));
  if (t.teamId && !t.account) head.append(twEl("span", "tw-team", t.teamId));
  // Who runs a made-up account is for commissioners only.
  if (t.account && t.by && siteIsCommissioner()) { const run = twEl("span", "tw-runby", `run by ${t.by}`); run.title = "Only commissioners see who runs an account"; head.append(run); }
  if (t.reporter) { const badge = twEl("span", "tw-fan", "STATS"); badge.title = "The league's automated stats reporter"; head.append(badge); }
  else if (t.fan) {
    const badge = twEl("span", "tw-fan", t.badge || "FAN");
    badge.title = { MEDIA: "A made-up media account reacting to the box scores", PLAYER: "A made-up post in this player's voice", SCORE: "League lore: the running Beers v Rodney score" }[t.badge] || "A made-up fan reacting to the box score";
    head.append(badge);
  }
  const when = twEl("time", "tw-time", `· ${twAgo(t.date)}`);
  when.dateTime = t.date; when.title = new Date(t.date).toLocaleString();
  head.append(when);
  main.append(head);
  if (t.replyTo) {
    const parent = twTweets().find((x) => x.id === t.replyTo);
    if (parent && !reply) main.append(twEl("p", "tw-replying", `Replying to @${twHandleOf(parent)}`));
  }
  if (t.text) main.append(twBody(t.text));
  if (t.image) main.append(twMediaBlock(t.image));
  // Readers added context (a cast post that gets something wrong on purpose).
  if (t.note) { const note = twEl("div", "tw-note"); note.append(twEl("strong", "", "Readers added context"), twEl("p", "", t.note)); main.append(note); }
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
  if (canAct && !t.fan && (siteIsCommissioner() || twWriter(t) === me.name)) {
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
  const myHandles = [tweetHandle(me.name), ...twMyAccounts().map((a) => a.handle)].map((h) => h.toLowerCase());
  if (twFilter === "mentions") list = list.filter((t) => twMentions(t.text).some((h) => myHandles.includes(h)));
  else if (twFilter === "mine") list = list.filter((t) => twWriter(t) === me.name);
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
    const mine = twMyAccounts();
    if (twPostAs && !mine.some((a) => a.id === twPostAs)) twPostAs = "";
    const sel = twEl("select", "tw-postas");
    sel.setAttribute("aria-label", "Post as");
    sel.append(new Option(`${me.name} @${tweetHandle(me.name)}${me.teamId ? ` · ${me.teamId}` : ""}`, ""), ...mine.map((a) => new Option(`${a.name} @${a.handle}`, a.id)));
    sel.value = twPostAs;
    sel.addEventListener("change", () => { twPostAs = sel.value; });
    const manage = twEl("button", "tw-manage", mine.length ? "Your accounts" : "+ Make an account");
    manage.type = "button";
    manage.addEventListener("click", () => { const panel = document.querySelector("#tw-accounts"); panel.hidden = !panel.hidden; twRenderAccounts(); });
    who.append("Posting as ", sel, manage);
  }
  twRenderAccounts();
}

// Your made-up accounts: make one (up to 3), or delete one (its posts stay, under its name).
function twRenderAccounts() {
  const panel = document.querySelector("#tw-accounts");
  if (!panel || panel.hidden) return;
  const me = twMe();
  const mine = twMyAccounts();
  const list = twEl("ul", "tw-acct-list");
  for (const a of mine) {
    const li = twEl("li");
    const who = twEl("span", "");
    who.append(twEl("strong", "", a.name), ` @${a.handle}`);
    if (a.bio) who.append(twEl("small", "", a.bio));
    const del = twEl("button", "tw-action tw-delete", "Delete");
    del.type = "button";
    del.addEventListener("click", async () => {
      if (!await confirmAction(`Delete @${a.handle}? Its posts stay up under its name.`, { confirmLabel: "Delete", danger: true })) return;
      twChange((data) => { data.tweetAccounts = (data.tweetAccounts || []).filter((x) => x.id !== a.id); }, `@${a.handle} deleted.`);
    });
    li.append(who, del);
    list.append(li);
  }
  const form = twEl("form", "tw-acct-form");
  form.noValidate = true;
  const field = (name, label, attrs = {}) => { const l = twEl("label", "", label); const i = twEl("input"); i.name = name; Object.assign(i, attrs); l.append(i); return l; };
  form.append(
    field("name", "Display name", { maxLength: tweetAccountLimits.name, placeholder: "e.g. Bills Mafia Mike", required: true }),
    field("handle", "@handle", { maxLength: tweetAccountLimits.handle, placeholder: "letters, numbers, _", required: true }),
    field("avatar", "Profile picture link (optional)", { type: "url", maxLength: tweetAccountLimits.avatar, placeholder: "https://…" }),
    field("bio", "Bio (optional)", { maxLength: tweetAccountLimits.bio }));
  const make = twEl("button", "workspace-button", "Make account");
  make.type = "submit";
  make.disabled = mine.length >= tweetAccountLimits.perMember;
  form.append(make);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const name = form.elements.name.value.trim().replace(/\s+/g, " ");
    const handle = form.elements.handle.value.trim().replace(/^@/, "");
    const avatar = form.elements.avatar.value.trim();
    const bio = form.elements.bio.value.trim();
    if (!name) { twStatus.textContent = "Give the account a display name."; return; }
    if (!/^[A-Za-z0-9_]{2,20}$/.test(handle)) { twStatus.textContent = "A @handle is 2–20 letters, numbers or underscores."; return; }
    if (avatar && !/^https:\/\/\S+$/i.test(avatar)) { twStatus.textContent = "The profile picture link has to start with https://."; return; }
    const members = (twData.members || []).map((m) => m.name);
    const taken = (h) => twAccounts().some((a) => a.handle.toLowerCase() === h.toLowerCase()) || members.some((m) => tweetHandle(m).toLowerCase() === h.toLowerCase());
    if (taken(handle)) { twStatus.textContent = `@${handle} is taken.`; return; }
    if (members.some((m) => m.toLowerCase() === name.toLowerCase()) || twAccounts().some((a) => a.name.toLowerCase() === name.toLowerCase())) { twStatus.textContent = `"${name}" is already someone's name. Pick another.`; return; }
    if (twMyAccounts().length >= tweetAccountLimits.perMember) { twStatus.textContent = `You can have up to ${tweetAccountLimits.perMember} accounts.`; return; }
    const account = { id: `acct-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, owner: me.name, name, handle, createdAt: new Date().toISOString() };
    if (avatar) account.avatar = avatar;
    if (bio) account.bio = bio;
    if (twChange((data) => { data.tweetAccounts = [...(data.tweetAccounts || []), account]; }, `@${handle} is ready. Pick it under "Posting as" to post from it.`)) twPostAs = account.id;
    twRender();
  });
  const note = twEl("p", "tw-acct-note", `Make up to ${tweetAccountLimits.perMember} accounts to post from: a fan account, a parody, a burner. Other members see only the account; commissioners can see who runs it. Likes are always yours.`);
  panel.replaceChildren(twEl("h3", "", "Your accounts"), note, ...(mine.length ? [list] : []), form);
}

function twUpdateCount() {
  const left = 280 - twText.value.length;
  twCount.textContent = String(left);
  twCount.classList.toggle("is-low", left < 20);
}

twText.addEventListener("input", twUpdateCount);
twForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const text = twText.value.trim();
  const image = twImage.value.trim();
  if (!text && !image) { twStatus.textContent = "Write something or add an image link first."; return; }
  if (text.length > 280) { twStatus.textContent = "Posts are limited to 280 characters."; return; }
  if (image && (!/^https:\/\/\S+$/i.test(image) || image.length > tweetLimits.image)) { twStatus.textContent = "Image links must start with https:// (Klipy, Giphy, Tenor, Imgur, Discord…)."; return; }
  const me = twMe();
  const acct = twPostAs ? twMyAccounts().find((a) => a.id === twPostAs) : null;
  const tweet = { id: `tw-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, author: acct ? acct.name : me.name, text, date: new Date().toISOString(), likes: [] };
  if (acct) { tweet.account = acct.id; tweet.by = me.name; }
  else if (me.teamId && nflTeams.some((t) => t.id === me.teamId)) tweet.teamId = me.teamId;
  if (image) {
    twStatus.textContent = "Getting the GIF…";
    const direct = await resolveTweetImage(image);
    tweet.image = direct.length <= tweetLimits.image ? direct : image;
  }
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


// Commissioners: the last 10 days of posts as plain text (oldest first), to paste to Claude when it writes the next
// games' tweets (the nbnfl-tweets skill), so the cast doesn't repeat itself.
{
  const copyButton = document.querySelector("#tw-copy-recent");
  if (copyButton && typeof siteIsCommissioner === "function" && siteIsCommissioner()) {
    copyButton.hidden = false;
    copyButton.addEventListener("click", async () => {
      const since = Date.now() - 10 * 86400000;
      const list = twTweets().filter((t) => Date.parse(t.date) >= since && Date.parse(t.date) <= Date.now() + 3600000)
        .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
      const byId = new Map(list.map((t) => [t.id, t]));
      const text = [`NBNFL Twitter, last 10 days (${list.length} posts), oldest first:`, ...list.map((t) => {
        const day = new Date(t.date).toLocaleDateString("en-US", { month: "short", day: "numeric" });
        const parent = t.replyTo ? byId.get(t.replyTo) : null;
        return `[${day}] ${t.author} @${twHandleOf(t)}${t.teamId ? ` (${t.teamId})` : ""}${parent ? ` replying to @${twHandleOf(parent)}` : ""}: ${String(t.text || "").replace(/\s+/g, " ")}${t.note ? ` [context: ${t.note}]` : ""}`;
      })].join("\n");
      try { await navigator.clipboard.writeText(text); twStatus.textContent = `Copied ${list.length} posts from the last 10 days. Paste them to Claude with the next box scores.`; }
      catch { twStatus.textContent = "Couldn't copy to the clipboard in this browser."; }
    });
  }
}

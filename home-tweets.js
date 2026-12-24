// Home page: the latest NBNFL Twitter posts (not replies), beside Recent News and the Insider Wire. Read-only here;
// each post opens on the NBNFL Twitter page, where people like, reply and post. Same data as twitter.js: data.tweets
// plus the fans' reactions to the box scores (fanTweets in league-core.js).
(function renderHomeTweets() {
  const box = document.querySelector("#home-tweets");
  const list = document.querySelector("#home-tweets-list");
  if (!box || !list) return;
  const show = 5;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const ago = (iso) => {
    const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
    if (s < 60) return "now";
    if (s < 3600) return `${Math.floor(s / 60)}m`;
    if (s < 86400) return `${Math.floor(s / 3600)}h`;
    if (s < 86400 * 7) return `${Math.floor(s / 86400)}d`;
    return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  };

  function render() {
    let data;
    try { data = readStoredOffice() || emptyOfficeData(); } catch { box.hidden = true; return; }
    const saved = data.tweets || [];
    let fans = [];
    try { fans = typeof fanTweets === "function" ? fanTweets(data) : []; } catch { fans = []; }
    try { if (typeof statDeskTweets === "function") fans = [...fans, ...statDeskTweets(data)]; } catch { /* no stat desk */ }
    const ids = new Set(saved.map((t) => t.id));
    const all = [...saved, ...fans.filter((t) => !ids.has(t.id))];
    const top = all.filter((t) => !t.replyTo && t.date).sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).slice(0, show);
    box.hidden = false;
    if (!top.length) {
      const empty = el("p", "home-tweets-empty", "No posts yet. ");
      const a = el("a", "", "Be the first →");
      a.href = "twitter.html";
      empty.append(a);
      list.replaceChildren(empty);
      return;
    }
    const accounts = data.tweetAccounts || [];
    const handleOf = (t) => (t.account && accounts.find((a) => a.id === t.account)?.handle) || t.handle || tweetHandle(t.author);
    list.replaceChildren(...top.map((t) => {
      const acct = t.account ? accounts.find((a) => a.id === t.account) : null;
      const card = el("article", "home-tweet");
      const avatar = el("div", `tw-avatar${t.account ? " is-account" : ""}`);
      const initials = (String(t.author).match(/\b\w/g) || ["?"]).slice(0, 2).join("").toUpperCase();
      const pic = acct?.avatar || (t.teamId && !t.account ? themeLogoUrl(t.teamId) : "");
      if (pic) {
        const img = el("img"); img.src = pic; img.alt = ""; img.loading = "lazy";
        img.addEventListener("error", () => { avatar.textContent = initials; }, { once: true });
        avatar.append(img);
      } else avatar.textContent = initials;
      const main = el("div", "home-tweet-main");
      const head = el("div", "tw-head");
      head.append(el("strong", "tw-name", t.author), el("span", "tw-handle", `@${handleOf(t)}`));
      if (t.fan) head.append(el("span", "tw-fan", t.reporter ? "STATS" : t.badge || "FAN"));
      const when = el("time", "tw-time", `· ${ago(t.date)}`);
      when.dateTime = t.date;
      head.append(when);
      main.append(head);
      if (t.text) {
        const p = el("p", "home-tweet-text");
        p.append(...playerLinkNodes(data, t.text, t.teamId ? [t.teamId] : []));
        main.append(p);
      }
      // A picture or GIF that can be shown directly (Klipy and Tenor pages open on the feed).
      const media = t.image ? tweetMedia(t.image) : null;
      if (media?.img) {
        const img = el("img", "home-tweet-img"); img.src = media.img; img.alt = "Posted image"; img.loading = "lazy";
        img.addEventListener("error", () => img.remove(), { once: true });
        main.append(img);
      } else if (t.image) main.append(el("span", "home-tweet-media", "🖼 Image / GIF"));
      const likes = (t.likes || []).length;
      const replies = all.filter((x) => x.replyTo === t.id).length;
      if (likes || replies) main.append(el("div", "home-tweet-stats", [replies ? `💬 ${replies}` : "", likes ? `♥ ${likes}` : ""].filter(Boolean).join("  ")));
      const open = el("a", "home-tweet-open");
      open.href = `twitter.html#tw-${t.id}`;
      open.setAttribute("aria-label", `Open ${t.author}'s post on NBNFL Twitter`);
      card.append(open, avatar, main);
      return card;
    }));
  }
  render();
  window.addEventListener("storage", (event) => { if (event.key === officeStorageKey) render(); });
})();

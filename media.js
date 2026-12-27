// League News (media.html). Posts live in officeData.media (league-core.js).
// The list: tag chips (All, Power Rankings, Mock Drafts, …), search and a team filter; each card opens its article
// (media.html?post=<id>). Power Rankings posts carry a panel of ballots (averaged by mediaRankings); Mock Draft posts carry
// picks. Writing and editing happen in the compose panel above the list (media.html?edit=<id> opens a post there).
const mediaFeed = document.querySelector("#media-feed");
const mediaStatus = document.querySelector("#media-status");
const mediaNotice = document.querySelector("#media-storage-notice");
const mediaEmpty = document.querySelector("#media-empty");
const mediaForm = document.querySelector("#media-form");
const mediaCompose = document.querySelector("#media-compose");
const mediaSearch = document.querySelector("#media-search");
const mediaFilterType = document.querySelector("#media-filter-type");
const mediaFilterTeam = document.querySelector("#media-filter-team");
const imagePreview = document.querySelector("#media-image-preview");
const imageClear = document.querySelector("#media-image-clear");
const mediaParams = new URLSearchParams(location.search);

let officeData = emptyOfficeData();
let canSave = siteMayEditPage(); // nfl.nbn.today: who may change this page (teams.js)
try {
  officeData = readStoredOffice() || emptyOfficeData();
} catch (error) {
  canSave = false;
  mediaNotice.textContent = error instanceof SyntaxError
    ? "Saved front-office data could not be read. It has not been overwritten; restore a valid backup from a team sheet."
    : `${error.message || "Browser storage is unavailable."} No saved data was changed.`;
}
if (!Array.isArray(officeData.media)) officeData.media = [];

let pendingImage = "";
let editingId = null;
let draftId = null; // the draft open in the form (Save draft)
let draftDirty = false;

function save(message, status = mediaStatus) {
  try {
    writeStoredOffice(officeData);
    status.textContent = message;
    return true;
  } catch (error) {
    status.textContent = /quota/i.test(error.name + error.message)
      ? "Browser storage is full, so this post wasn't saved. Remove an older post's image or use a smaller one."
      : `Could not save: ${error.message}.`;
    return false;
  }
}

const formatDate = (date) => {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const nickname = (id) => teamName(id).split(" ").pop();
const recordOf = (id) => { const r = teamRecord(officeData, id); return r.w + r.l + r.t ? `${r.w}-${r.l}${r.t ? `-${r.t}` : ""}` : ""; };
function logo(id, className = "news-logo") {
  const team = nflTeams.find((t) => t.id === id);
  const wrap = el("span", className);
  if (!team) return wrap;
  const img = document.createElement("img");
  img.src = `https://a.espncdn.com/i/teamlogos/nfl/500/${team.logo}.png`;
  img.alt = "";
  img.loading = "lazy";
  img.addEventListener("error", () => { img.remove(); wrap.textContent = id; }, { once: true });
  wrap.append(img);
  return wrap;
}
const sortedPosts = () => [...officeData.media]
  .sort((a, b) => b.date.localeCompare(a.date) || String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
const postUrl = (post) => `media.html?post=${encodeURIComponent(post.id)}`;
const byRecord = () => nflTeams.map(({ id }) => ({ teamId: id, record: teamRecord(officeData, id) })).sort(compareRecords).map((r) => r.teamId);
const myName = () => siteMe().name || (officeData.members || []).find((m) => m.teamId && m.teamId === siteMe().teamId)?.name || "";

// ---------- Ballot editor (Power Rankings) ----------
// Rows 1–32, each a team. Choosing a team in a slot swaps it with the slot that had it, so the ballot always has all 32.
function ballotEditor(list, { order, blurbs = {}, withBlurbs = true }) {
  let state = [...order];
  const notes = { ...blurbs };
  const move = (i, j, focusSelector) => {
    if (j < 0 || j >= state.length) return;
    [state[i], state[j]] = [state[j], state[i]];
    render();
    list.children[j]?.querySelector(focusSelector)?.focus();
  };
  function render() {
    list.replaceChildren(...state.map((team, i) => {
      const row = el("li", "ballot-row");
      const select = document.createElement("select");
      select.setAttribute("aria-label", `Rank ${i + 1}`);
      for (const t of nflTeams) select.add(new Option(t.name, t.id));
      select.value = team;
      select.addEventListener("change", () => move(i, state.indexOf(select.value), "select"));
      const up = el("button", "ballot-move", "↑");
      up.type = "button"; up.disabled = i === 0; up.setAttribute("aria-label", `Move the ${nickname(team)} up`);
      up.addEventListener("click", () => move(i, i - 1, ".ballot-move"));
      const down = el("button", "ballot-move", "↓");
      down.type = "button"; down.disabled = i === state.length - 1; down.setAttribute("aria-label", `Move the ${nickname(team)} down`);
      down.addEventListener("click", () => move(i, i + 1, ".ballot-move:last-of-type"));
      const head = el("div", "ballot-head");
      head.append(el("span", "ballot-rank", String(i + 1)), logo(team, "news-logo is-small"), select, el("span", "ballot-record", recordOf(team)), up, down);
      row.append(head);
      if (withBlurbs) {
        const text = document.createElement("textarea");
        text.rows = 3;
        text.maxLength = mediaTextLimits.blurb;
        text.placeholder = `Blurb for the ${nickname(team)} (optional)`;
        text.setAttribute("aria-label", `Blurb for the ${teamName(team)}`);
        text.value = notes[team] || "";
        text.addEventListener("input", () => { notes[team] = text.value; });
        row.append(text);
      }
      return row;
    }));
  }
  render();
  return {
    order: () => [...state],
    blurbs: () => Object.fromEntries(Object.entries(notes).map(([k, v]) => [k, String(v).trim()]).filter(([, v]) => v)),
    setOrder(next) { state = [...next]; render(); }
  };
}

// ---------- Picks editor (Mock Drafts) ----------
const draftYears = () => [...new Set([draftOrderYear(officeData), ...(officeData.draftOrder || []).map((d) => d.year), ...(officeData.draftPool || []).map((p) => p.year)])]
  .filter((y) => y >= currentLeagueYear()).sort((a, b) => a - b);
// The draft to mock: the one the Draft page shows (this year's until the regular season, then the next), unless it's
// already finished, then the first one that isn't.
function upcomingDraftYear() {
  const years = draftYears();
  const done = (y) => {
    const slots = (officeData.draftOrder || []).filter((d) => d.year === y).length;
    return slots > 0 && (officeData.draftHistory || []).filter((d) => d.year === y).length >= slots;
  };
  if (!done(draftOrderYear(officeData))) return draftOrderYear(officeData);
  return years.find((y) => {
    const slots = (officeData.draftOrder || []).filter((d) => d.year === y).length;
    const made = (officeData.draftHistory || []).filter((d) => d.year === y).length;
    return !slots || made < slots;
  }) || years[years.length - 1];
}
// The teams in pick order for the mock: the current draft order (Draft page): the order set in the draft room, else the
// standings order with traded picks going to the team that holds them now.
function draftTeams(year, rounds) {
  return currentDraftSlots(officeData, year, rounds).map((d) => d.teamId);
}
function picksEditor(list) {
  let state = [];
  const pool = () => (officeData.draftPool || []).filter((p) => p.year === Number(document.querySelector("#media-picks-year").value));
  function render() {
    list.replaceChildren(...state.map((pick, i) => {
      const row = el("li", "mock-edit-row");
      if (i % 32 === 0 && state.length > 32) row.dataset.round = `Round ${i / 32 + 1}`;
      const team = document.createElement("select");
      team.setAttribute("aria-label", `Pick ${i + 1} team`);
      for (const t of nflTeams) team.add(new Option(t.id, t.id));
      team.value = pick.team;
      team.addEventListener("change", () => { pick.team = team.value; row.querySelector(".news-logo")?.replaceWith(logo(pick.team, "news-logo is-small")); });
      const field = (key, label, max, extra = {}) => {
        const input = document.createElement("input");
        Object.assign(input, { value: pick[key] || "", maxLength: max, placeholder: label, ...extra });
        input.setAttribute("aria-label", `Pick ${i + 1} ${label.toLowerCase()}`);
        input.className = `mock-in-${key}`;
        input.addEventListener("input", () => { pick[key] = input.value; });
        return input;
      };
      const player = field("player", "Player", mediaTextLimits.player);
      player.setAttribute("list", "media-prospects");
      const pos = field("pos", "Pos", mediaTextLimits.pos);
      const school = field("school", "School", mediaTextLimits.school);
      player.addEventListener("change", () => {
        const found = pool().find((p) => normalizePlayerName(p.name) === normalizePlayerName(player.value));
        if (!found) return;
        if (found.position) { pick.pos = pos.value = found.position.slice(0, mediaTextLimits.pos); }
        if (found.college) { pick.school = school.value = found.college.slice(0, mediaTextLimits.school); }
      });
      const remove = el("button", "row-delete", "×");
      remove.type = "button";
      remove.setAttribute("aria-label", `Remove pick ${i + 1}`);
      remove.addEventListener("click", () => { state.splice(i, 1); render(); });
      const image = field("image", "Image URL (optional)", 500, { type: "url" });
      row.append(el("span", "ballot-rank", String(i + 1)), logo(pick.team, "news-logo is-small"), team, player, pos, school,
        field("note", "Why this pick (optional)", mediaTextLimits.note), remove, image);
      return row;
    }));
    document.querySelector("#media-prospects").replaceChildren(...pool().sort((a, b) => (a.rank || 9999) - (b.rank || 9999))
      .map((p) => new Option(`${p.position || ""}${p.college ? ` · ${p.college}` : ""}`, p.name)));
  }
  return {
    picks: () => state.map((p) => {
      const out = { team: p.team };
      for (const k of ["player", "pos", "school", "note"]) if (String(p[k] || "").trim()) out[k] = String(p[k]).trim().slice(0, mediaTextLimits[k]);
      const image = String(p.image || "").trim();
      if (/^https?:\/\//i.test(image) && image.length <= 500) out.image = image;
      return out;
    }),
    set(picks) { state = picks.map((p) => ({ ...p })); render(); },
    fillTeams(teams) {
      state = teams.map((team, i) => ({ ...(state[i] || {}), team }));
      render();
    },
    add() { state.push({ team: state.length ? state[state.length - 1].team : nflTeams[0].id }); render(); list.lastElementChild?.querySelector(".mock-in-player")?.focus(); },
    render
  };
}

// ---------- compose form ----------
// Members (not commissioners) post only Power Rankings, Mock Drafts and Independent Media here (and tweets on NBNFL
// Twitter); they can edit and delete only those kinds of posts. Commissioners can post anything.
const mediaCommish = siteIsCommissioner();
const memberMediaTypes = ["rankings", "mock", "independent"];
const mayPostType = (type) => mediaCommish || memberMediaTypes.includes(type);
// Who may edit a post: commissioners; for members, the writer and the members he invited (or anyone, for a post with
// no writer named). Only the writer (or a commissioner) deletes it.
const mayEditPost = (post) => mediaCommish || (mayPostType(post.type) && (!post.author || !myName() || mediaIsCollaborator(post, myName())));
const mayDeletePost = (post) => mediaCommish || (mayPostType(post.type) && (!post.author || !myName() || mediaSameName(post.author, myName())));
for (const [id, label] of Object.entries(mediaTypes)) if (mayPostType(id)) mediaForm.elements.type.add(new Option(label, id));
const teamPicks = document.querySelector("#media-team-picks");
teamPicks.append(...nflTeams.map(({ id, name }) => {
  const label = document.createElement("label");
  label.className = "media-team-pick";
  label.title = name;
  const box = document.createElement("input");
  box.type = "checkbox";
  box.value = id;
  box.name = "teams";
  label.append(box, id);
  return label;
}));

let formBallot = ballotEditor(document.querySelector("#media-ballot"), { order: byRecord() });
const formPicks = picksEditor(document.querySelector("#media-picks"));
const picksYear = document.querySelector("#media-picks-year");
picksYear.replaceChildren(...draftYears().map((y) => new Option(`${y} draft`, y)));
const freshPicks = () => {
  picksYear.value = upcomingDraftYear();
  formPicks.set(draftTeams(Number(picksYear.value), Number(document.querySelector("#media-picks-rounds").value)).map((team) => ({ team })));
};
picksYear.addEventListener("change", () => formPicks.render());
document.querySelector("#media-picks-fill").addEventListener("click", () =>
  formPicks.fillTeams(draftTeams(Number(picksYear.value), Number(document.querySelector("#media-picks-rounds").value))));
document.querySelector("#media-picks-add").addEventListener("click", () => {
  if (formPicks.picks().length >= mediaPickLimit) return;
  formPicks.add();
});
document.querySelector("#media-ballot-field").addEventListener("click", (event) => {
  const which = event.target.closest("[data-ballot-fill]")?.dataset.ballotFill;
  if (!which) return;
  if (which === "record") formBallot.setOrder(byRecord());
  const last = sortedPosts().find((p) => p.type === "rankings" && p.ballots?.length && p.id !== editingId);
  if (which === "previous") {
    if (last) formBallot.setOrder(mediaRankings(last).map((r) => r.team));
    else mediaStatus.textContent = "There's no earlier Power Rankings edition with ballots yet.";
  }
});

// Limits come from mediaTextLimits (league-core.js); the write-up shows how much room is left.
mediaForm.elements.title.maxLength = mediaTextLimits.title;
mediaForm.elements.body.maxLength = mediaTextLimits.body;
const bodyCount = document.querySelector("#media-body-count");
const syncBodyCount = () => {
  const n = mediaForm.elements.body.value.length;
  bodyCount.textContent = `${n.toLocaleString()} / ${mediaTextLimits.body.toLocaleString()} characters`;
  bodyCount.classList.toggle("is-near", n > mediaTextLimits.body * 0.9);
};
mediaForm.elements.body.addEventListener("input", syncBodyCount);
mediaForm.addEventListener("reset", () => setTimeout(syncBodyCount));

// ---- Invited collaborators (consensus Power Rankings and Mock Drafts) ----
let collaborators = [];
const memberNames = () => [...new Set((officeData.members || []).map((m) => m.name).filter(Boolean))].sort((a, b) => a.localeCompare(b));
function renderCollaborators() {
  document.querySelector("#media-collab-list").replaceChildren(...memberNames().filter((n) => !collaborators.some((c) => mediaSameName(c, n))).map((n) => new Option(n, n)));
  document.querySelector("#media-collab-chips").replaceChildren(...collaborators.map((name) => {
    const li = el("li", "media-collab-chip");
    const remove = el("button", "", "×");
    remove.type = "button";
    remove.setAttribute("aria-label", `Remove ${name}`);
    remove.addEventListener("click", () => { collaborators = collaborators.filter((c) => c !== name); renderCollaborators(); });
    li.append(name, remove);
    return li;
  }));
}
function inviteCollaborator() {
  const input = document.querySelector("#media-collab-input");
  const name = input.value.trim().slice(0, 60);
  if (!name) return;
  const member = memberNames().find((n) => mediaSameName(n, name));
  if (!member) { mediaStatus.textContent = `${name} isn't on the Members list. Pick a name from the list.`; return; }
  if (mediaSameName(member, mediaForm.elements.author.value)) { mediaStatus.textContent = `${member} is the writer already.`; return; }
  if (!collaborators.some((c) => mediaSameName(c, member)) && collaborators.length < mediaCollaboratorLimit) collaborators.push(member);
  input.value = "";
  renderCollaborators();
}
document.querySelector("#media-collab-add").addEventListener("click", inviteCollaborator);
document.querySelector("#media-collab-input").addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); inviteCollaborator(); } });

function syncPanels() {
  const type = mediaForm.elements.type.value;
  document.querySelector("#media-ballot-field").hidden = type !== "rankings";
  document.querySelector("#media-picks-field").hidden = type !== "mock";
  document.querySelector("#media-collab-field").hidden = type !== "rankings" && type !== "mock";
  document.querySelector("#media-body-label").textContent = type === "rankings" || type === "mock" ? "Intro (optional)" : "Write-up";
  mediaForm.elements.body.placeholder = type === "rankings" ? "Set the scene for this edition: what changed, who's rising, who's falling."
    : type === "mock" ? "How you built it: the order you used, the needs you weighed, any trades you projected."
    : "The story, the quotes, the takeaways… Blank lines start a new paragraph. **bold**, *italic*.";
}
mediaForm.elements.type.addEventListener("change", syncPanels);

function fillAuthors() {
  const names = [...new Set([...(officeData.members || []).map((m) => m.name), ...officeData.media.map((p) => p.author).filter(Boolean)])];
  document.querySelector("#media-author-list").replaceChildren(...names.map((name) => new Option(name, name)));
}

function resetForm() {
  mediaForm.reset();
  mediaForm.elements.date.value = localDateString();
  mediaForm.elements.type.value = mayPostType(window.mediaViewType || "article") ? window.mediaViewType || "article" : "rankings";
  if (siteHosted() && myName()) mediaForm.elements.author.value = myName();
  setImage("");
  editingId = null;
  formBallot = ballotEditor(document.querySelector("#media-ballot"), { order: byRecord() });
  collaborators = [];
  renderCollaborators();
  freshPicks();
  document.querySelector("#media-submit").firstChild.textContent = "Publish post ";
  document.querySelector("#media-cancel").hidden = true;
  syncPanels();
  draftId = null;
  draftDirty = false;
  renderDrafts();
}

function setImage(data) {
  pendingImage = data;
  imagePreview.hidden = !data;
  if (data) imagePreview.src = data; else imagePreview.removeAttribute("src");
  imageClear.hidden = !data;
  document.querySelector("#media-image-label").textContent = data ? "Replace image" : "Add an image";
}

// Shrinks the picture to 1000px on its long side, saved as JPEG.
function shrinkImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#071a33";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      let quality = 0.82;
      let data = canvas.toDataURL("image/jpeg", quality);
      while (data.length > 560000 && quality > 0.4) { quality -= 0.1; data = canvas.toDataURL("image/jpeg", quality); }
      resolve(data);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("unreadable")); };
    img.src = url;
  });
}

document.querySelector("#media-image").addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  if (!file.type.startsWith("image/")) { mediaStatus.textContent = "That file isn't an image. Choose a JPG, PNG or WebP."; return; }
  try {
    setImage(await shrinkImage(file));
  } catch {
    mediaStatus.textContent = "That image couldn't be read. Try a JPG or PNG.";
  }
});
imageClear.addEventListener("click", () => setImage(""));
document.querySelector("#media-cancel").addEventListener("click", () => { resetForm(); mediaStatus.textContent = "Editing canceled."; });

mediaForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!canSave || !mediaForm.reportValidity()) return;
  const f = mediaForm.elements;
  if (!mayPostType(f.type.value)) { mediaStatus.textContent = "Members can post Power Rankings, Mock Drafts and Independent Media."; return; }
  const editingPost = editingId && officeData.media.find(({ id }) => id === editingId);
  if (editingPost && !mayEditPost(editingPost)) { mediaStatus.textContent = "Only the writer and the members he invited can edit this post."; return; }
  // A collaborator saving doesn't take over the byline: the writer stays the writer.
  if (editingPost && !mediaCommish && !mediaSameName(editingPost.author, myName()) && editingPost.author) f.author.value = editingPost.author;
  const url = f.url.value.trim();
  if (url && !/^https?:\/\//i.test(url)) { mediaStatus.textContent = "Links need to start with https://"; return; }
  const existing = editingId && officeData.media.find(({ id }) => id === editingId);
  if (!existing && officeData.media.length >= 1000) { mediaStatus.textContent = "The media feed has reached its 1,000-post limit."; return; }
  const post = existing || { id: newRecordId("media"), createdAt: new Date().toISOString() };
  const before = existing ? JSON.parse(JSON.stringify(existing)) : null;
  post.title = f.title.value.trim().slice(0, mediaTextLimits.title);
  post.type = f.type.value;
  post.date = f.date.value;
  post.teams = [...mediaForm.querySelectorAll('input[name="teams"]:checked')].map((box) => box.value);
  for (const [field, value] of [["author", f.author.value.trim()], ["url", url], ["body", f.body.value.trim()]]) {
    if (value) post[field] = value.slice(0, mediaTextLimits[field]); else delete post[field];
  }
  if (pendingImage) post.image = pendingImage; else delete post.image;
  // The writer's ballot is the first one; ballots other members added stay.
  if (post.type === "rankings") {
    const voter = (post.author || "Writer").slice(0, mediaTextLimits.voter);
    const others = (existing?.ballots || []).slice(1).filter((b) => b.voter.toLowerCase() !== voter.toLowerCase());
    post.ballots = [{ voter, order: formBallot.order(), at: new Date().toISOString() }, ...others];
    const blurbs = formBallot.blurbs();
    if (Object.keys(blurbs).length) post.blurbs = blurbs; else delete post.blurbs;
    if (!post.teams.length) post.teams = nflTeams.map((t) => t.id);
  } else { delete post.ballots; delete post.blurbs; }
  if ((post.type === "rankings" || post.type === "mock") && collaborators.length) post.collaborators = collaborators.filter((c) => !mediaSameName(c, post.author)).slice(0, mediaCollaboratorLimit);
  else delete post.collaborators;
  if (post.type === "mock") {
    post.picks = formPicks.picks();
    if (!post.teams.length) post.teams = [...new Set(post.picks.map((p) => p.team))];
  } else delete post.picks;
  if (!existing) officeData.media.push(post);
  if (!save(existing ? `“${post.title}” updated.` : `“${post.title}” published.`)) {
    if (existing) { for (const key of Object.keys(existing)) delete existing[key]; Object.assign(existing, before); } else officeData.media.pop();
    return;
  }
  if (draftId) { officeData.mediaDrafts = (officeData.mediaDrafts || []).filter((d) => d.id !== draftId); save(`“${post.title}” ${existing ? "updated" : "published"}. Its draft was removed.`); }
  resetForm();
  mediaCompose.open = false;
  renderFeed();
  mediaStatus.append(" ", Object.assign(el("a", "media-card-link", "Read it ›"), { href: postUrl(post) }));
});

function startEdit(post) {
  const f = mediaForm.elements;
  f.title.value = post.title;
  f.type.value = post.type;
  f.date.value = post.date;
  f.author.value = post.author || "";
  f.url.value = post.url || "";
  f.body.value = post.body || "";
  syncBodyCount();
  for (const box of mediaForm.querySelectorAll('input[name="teams"]')) box.checked = post.teams.includes(box.value);
  setImage(post.image || "");
  editingId = post.id;
  syncPanels();
  if (post.type === "rankings") {
    formBallot = ballotEditor(document.querySelector("#media-ballot"), { order: post.ballots?.[0]?.order || byRecord(), blurbs: post.blurbs || {} });
  }
  if (post.type === "mock" && post.picks) formPicks.set(post.picks);
  collaborators = [...(post.collaborators || [])];
  renderCollaborators();
  window.syncMediaSelectAll?.();
  document.querySelector("#media-submit").firstChild.textContent = "Save changes ";
  document.querySelector("#media-cancel").hidden = false;
  mediaCompose.open = true;
  mediaCompose.scrollIntoView({ behavior: "smooth", block: "start" });
  f.title.focus({ preventScroll: true });
}

async function deletePost(post, status = mediaStatus) {
  const ok = await confirmAction(`Delete “${post.title}”? This can't be undone.`, { confirmLabel: "Delete post", danger: true });
  if (!ok) return false;
  const keep = officeData.media;
  officeData.media = officeData.media.filter(({ id }) => id !== post.id);
  if (!save(`“${post.title}” deleted.`, status)) { officeData.media = keep; return false; }
  if (editingId === post.id) resetForm();
  return true;
}

// ---------- the list ----------
function fillFilters() {
  const keep = mediaFilterTeam.value;
  if (!mediaFilterType.options.length) mediaFilterType.replaceChildren(new Option("All", ""), ...Object.entries(mediaTypes).map(([id, label]) => new Option(label, id)));
  mediaFilterTeam.replaceChildren(new Option("All teams", ""), ...nflTeams.map(({ id, name }) => new Option(`${name} (${id})`, id)));
  mediaFilterTeam.value = keep;
}

function renderChips() {
  const counts = {};
  for (const p of officeData.media) counts[p.type] = (counts[p.type] || 0) + 1;
  const always = ["rankings", "mock", "independent", "article"];
  const types = Object.keys(mediaTypes).filter((t) => always.includes(t) || counts[t]);
  document.querySelector("#news-chips").replaceChildren(...[["", "All"], ...types.map((t) => [t, mediaTypes[t]])].map(([type, label]) => {
    const chip = el("button", `news-chip${type ? ` media-${type}` : ""}`);
    chip.type = "button";
    chip.dataset.type = type;
    chip.setAttribute("aria-pressed", String(mediaFilterType.value === type));
    chip.append(label, el("span", "news-chip-count", String(type ? counts[type] || 0 : officeData.media.length)));
    return chip;
  }));
}
document.querySelector("#news-chips").addEventListener("click", (event) => {
  const chip = event.target.closest(".news-chip");
  if (!chip) return;
  const type = chip.dataset.type;
  mediaFilterType.value = type;
  const view = window.newsViewForType(type);
  window.applyNewsView(view);
  window.mediaViewType = type;
  history.replaceState(null, "", view ? `media.html?view=${view}` : type ? `media.html?type=${type}` : "media.html");
  if (!editingId) { mediaForm.elements.type.value = mayPostType(type || "article") ? type || "article" : "rankings"; syncPanels(); }
  renderFeed();
});

// A card's teaser: the intro, else the top of the rankings / the first picks.
function teaser(post) {
  if (post.type === "rankings" && post.ballots?.length) {
    const top = mediaRankings(post).slice(0, 5);
    const list = el("ol", "news-teaser-ranks");
    list.append(...top.map((r) => { const li = el("li"); li.append(logo(r.team, "news-logo is-tiny"), nickname(r.team)); return li; }));
    return list;
  }
  if (post.type === "mock" && post.picks?.length && !post.body) {
    const list = el("ol", "news-teaser-ranks");
    list.append(...post.picks.slice(0, 3).map((p) => { const li = el("li"); li.append(logo(p.team, "news-logo is-tiny"), p.player ? `${p.player}${p.pos ? `, ${p.pos}` : ""}` : nickname(p.team)); return li; }));
    return list;
  }
  if (!post.body) return null;
  return el("p", "news-card-excerpt", stripFormatting(post.body).replace(/\s+/g, " ").trim());
}
function byline(post) {
  const team = [post.author, ...(post.collaborators || [])].filter(Boolean);
  const voters = post.type === "rankings" && post.ballots?.length > 1 ? [...new Set([...post.ballots.map((b) => b.voter), ...(post.collaborators || [])])]
    : team.length > 1 ? team : null;
  if (voters) return voters.length > 4 ? `${voters.slice(0, 3).join(", ")} + ${voters.length - 3} more` : voters.join(", ");
  return post.author || "";
}

function renderFeed() {
  fillFilters();
  fillAuthors();
  renderChips();
  const query = mediaSearch.value.trim().toLowerCase();
  const posts = sortedPosts()
    .filter((post) => (!mediaFilterType.value || post.type === mediaFilterType.value) &&
      (!mediaFilterTeam.value || post.teams.includes(mediaFilterTeam.value)) &&
      (!query || `${post.title} ${post.author || ""} ${post.body || ""} ${(post.ballots || []).map((b) => b.voter).join(" ")} ${(post.picks || []).map((p) => p.player || "").join(" ")}`.toLowerCase().includes(query)));
  mediaFeed.replaceChildren(...posts.map((post, index) => {
    const card = el("article", `media-card news-card media-${post.type}${index === 0 && !query && !mediaFilterTeam.value ? " is-lead" : ""}`);
    card.dataset.postId = post.id;
    card.id = post.id;
    if (post.image) {
      const figure = el("a", "media-card-image");
      figure.href = postUrl(post);
      figure.tabIndex = -1;
      figure.setAttribute("aria-hidden", "true");
      const img = document.createElement("img");
      img.src = post.image;
      img.alt = "";
      img.loading = "lazy";
      figure.append(img);
      card.append(figure);
    }
    const body = el("div", "media-card-body");
    const tags = el("p", "media-card-meta");
    tags.append(el("span", "media-type-tag", mediaTypes[post.type]));
    if (post.type === "rankings" && post.ballots?.length > 1) tags.append(el("span", "news-tag-plain", `${post.ballots.length} voters`));
    if (post.type === "mock" && post.picks?.length) tags.append(el("span", "news-tag-plain", `${post.picks.length} picks`));
    const title = el("h3");
    const link = el("a", "news-card-title", post.title);
    link.href = postUrl(post);
    title.append(link);
    body.append(tags, title);
    const t = teaser(post);
    if (t) body.append(t);
    const foot = el("div", "media-card-foot");
    const who = el("p", "news-card-byline");
    const name = byline(post);
    if (name) who.append(el("strong", "", name), " · ");
    who.append(formatDate(post.date));
    const tips = mediaTipTotals(officeData, post.id);
    if (tips.total) who.append(" · ", Object.assign(el("span", "media-card-tips", `💰 ${mediaNby(tips.total)}`), { title: `${tips.count} tip${tips.count === 1 ? "" : "s"} for the author` }));
    foot.append(who);
    const actions = el("div", "media-card-actions");
    if (post.url) {
      const out = el("a", "media-card-link", linkLabel(post.url, post.type));
      Object.assign(out, { href: post.url, target: "_blank", rel: "noopener noreferrer" });
      actions.append(out);
    }
    const read = el("a", "media-card-link", post.type === "rankings" ? "See rankings ›" : post.type === "mock" ? "See the picks ›" : "Read ›");
    read.href = postUrl(post);
    actions.append(read);
    if (canSave && mayEditPost(post)) {
      const edit = el("button", "workspace-button media-edit", "Edit");
      edit.type = "button";
      edit.dataset.action = "edit";
      actions.append(edit);
    }
    if (canSave && mayDeletePost(post)) {
      const remove = el("button", "row-delete", "×");
      remove.type = "button";
      remove.dataset.action = "delete";
      remove.setAttribute("aria-label", `Delete “${post.title}”`);
      actions.append(remove);
    }
    foot.append(actions);
    body.append(foot);
    card.append(body);
    return card;
  }));
  document.querySelector("#media-count").textContent = String(posts.length);
  mediaEmpty.hidden = posts.length > 0;
  mediaEmpty.textContent = officeData.media.length
    ? "No posts match these filters."
    : "No posts yet. Write the first article, power rankings or mock draft.";
}

// Paragraphs with player names linked to their profiles (teams: the post's teams, to tell apart players who share a name).
// **bold** and *italic* (player names inside still link to their profiles).
function formattedNodes(chunk, teams = []) {
  const out = [];
  let last = 0;
  for (const m of chunk.matchAll(/\*\*(?=\S)([^*\n]*?\S)\*\*|\*(?=\S)([^*\n]*?\S)\*/g)) {
    if (m.index > last) out.push(...playerLinkNodes(officeData, chunk.slice(last, m.index), teams));
    const tag = document.createElement(m[1] !== undefined ? "strong" : "em");
    tag.append(...playerLinkNodes(officeData, m[1] ?? m[2], teams));
    out.push(tag);
    last = m.index + m[0].length;
  }
  if (last < chunk.length) out.push(...playerLinkNodes(officeData, chunk.slice(last), teams));
  return out;
}
const stripFormatting = (text) => String(text).replace(/\*\*(?=\S)([^*\n]*?\S)\*\*/g, "$1").replace(/\*(?=\S)([^*\n]*?\S)\*/g, "$1");
function paragraphs(text, teams = []) {
  return String(text).split(/\n\s*\n/).map((chunk) => chunk.trim()).filter(Boolean).map((chunk) => {
    const p = el("p", "");
    p.append(...formattedNodes(chunk, teams));
    return p;
  });
}
function linkLabel(url, type) {
  let host = "";
  try { host = new URL(url).hostname.replace(/^www\./, ""); } catch { host = ""; }
  const verb = { video: "Watch", podcast: "Listen", presser: "Watch", independent: "Open" }[type] || "Open";
  return `${verb}${host ? ` on ${host}` : ""} ↗`;
}

mediaFilterTeam.addEventListener("change", renderFeed);
mediaSearch.addEventListener("input", renderFeed);
mediaFeed.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-action]");
  const card = button?.closest("[data-post-id]");
  const post = card && officeData.media.find(({ id }) => id === card.dataset.postId);
  if (!post || !canSave) return;
  if (button.dataset.action === "edit") { if (mayEditPost(post)) startEdit(post); return; }
  if (!mayDeletePost(post)) return;
  if (await deletePost(post)) renderFeed();
});

// ---------- one article (media.html?post=<id>) ----------
const articleBox = document.querySelector("#media-article-body");
const articleStatus = document.querySelector("#media-article-status");

function rankingsBlock(post) {
  const rows = mediaRankings(post);
  const panel = post.ballots.length > 1;
  const prev = previousMediaRankings(officeData.media, post);
  const prevPlace = prev ? Object.fromEntries(mediaRankings(prev).map((r) => [r.team, r.place])) : null;
  const wrap = el("section", "pr-block");
  if (prevPlace) {
    const note = el("p", "pr-note");
    const link = el("a", "", prev.title);
    link.href = postUrl(prev);
    note.append("▲▼ is movement from the previous edition, ", link, ".");
    wrap.append(note);
  }
  const list = el("ol", "pr-list");
  list.append(...rows.map((row) => {
    const li = el("li", "pr-row");
    const move = el("span", "pr-move");
    if (prevPlace) {
      const delta = prevPlace[row.team] - row.place;
      move.textContent = delta > 0 ? `▲${delta}` : delta < 0 ? `▼${-delta}` : "–";
      move.classList.add(delta > 0 ? "is-up" : delta < 0 ? "is-down" : "is-same");
      move.title = delta ? `Was ${prevPlace[row.team]}` : "No change";
    }
    const name = el("div", "pr-team");
    const a = el("a", "pr-team-name", teamName(row.team));
    a.href = `team.html?team=${encodeURIComponent(row.team)}`;
    name.append(a);
    const rec = recordOf(row.team);
    if (rec) name.append(el("span", "pr-record", rec));
    const head = el("div", "pr-head");
    head.append(el("span", "pr-place", String(row.place)), move, logo(row.team, "news-logo"), name);
    if (panel) head.append(el("span", "pr-avg", `avg ${row.avg.toFixed(2).replace(/\.?0+$/, "")}`));
    li.append(head);
    if (panel) {
      const votes = el("p", "pr-votes");
      votes.setAttribute("aria-label", "Each voter's rank");
      votes.append(...row.votes.map((v) => {
        const chip = el("span", `pr-vote${v.rank < row.place ? " is-high" : v.rank > row.place ? " is-low" : ""}`);
        chip.append(el("span", "pr-voter", v.voter), el("b", "", String(v.rank)));
        return chip;
      }));
      li.append(votes);
    }
    const blurb = post.blurbs?.[row.team];
    if (blurb) {
      const text = el("div", "pr-blurb");
      text.append(...paragraphs(blurb.replace(/\n/g, "\n\n"), [row.team]));
      li.append(text);
      if (blurb.length > 280) {
        text.classList.add("is-clamped");
        const more = el("button", "pr-more", "More");
        more.type = "button";
        more.setAttribute("aria-expanded", "false");
        more.addEventListener("click", () => {
          const open = text.classList.toggle("is-clamped") === false;
          more.textContent = open ? "Less" : "More";
          more.setAttribute("aria-expanded", String(open));
        });
        li.append(more);
      }
    }
    return li;
  }));
  wrap.append(list);
  return wrap;
}

// "Add your ballot": any member who can post ranks all 32; the site re-averages. Their name keys the ballot.
function ballotPanel(post) {
  const box = el("section", "pr-ballot-box management-panel");
  const head = el("div", "pr-ballot-head");
  head.append(el("h2", "", "Your ballot"), el("p", "", "Rank all 32 teams. Your ballot is averaged in with the panel's; save again to change it."));
  const nameLabel = el("label", "pr-ballot-name");
  const nameInput = document.createElement("input");
  nameInput.maxLength = mediaTextLimits.voter;
  nameInput.value = myName();
  nameInput.placeholder = "Your name";
  nameInput.readOnly = siteHosted() && !siteIsCommissioner() && Boolean(myName());
  nameLabel.append("Voter", nameInput);
  const mine = () => post.ballots.find((b) => b.voter.toLowerCase() === nameInput.value.trim().toLowerCase());
  const list = el("ol", "ballot-editor");
  const editor = ballotEditor(list, { order: mine()?.order || mediaRankings(post).map((r) => r.team), withBlurbs: false });
  const actions = el("div", "media-form-actions");
  const saveButton = el("button", "button button-lime", "Save my ballot");
  saveButton.type = "button";
  const remove = el("button", "workspace-button", "Remove my ballot");
  remove.type = "button";
  const syncRemove = () => { remove.hidden = !mine() || post.ballots.indexOf(mine()) === 0; };
  nameInput.addEventListener("change", () => { const m = mine(); if (m) editor.setOrder(m.order); syncRemove(); });
  saveButton.addEventListener("click", () => {
    const voter = nameInput.value.trim().slice(0, mediaTextLimits.voter);
    if (!voter) { articleStatus.textContent = "Add your name first."; nameInput.focus(); return; }
    const before = post.ballots.map((b) => ({ ...b }));
    const existing = mine();
    if (existing) Object.assign(existing, { order: editor.order(), at: new Date().toISOString() });
    else if (post.ballots.length >= mediaBallotLimit) { articleStatus.textContent = `This edition already has ${mediaBallotLimit} ballots.`; return; }
    else post.ballots.push({ voter, order: editor.order(), at: new Date().toISOString() });
    if (!save(existing ? `${voter}'s ballot updated.` : `${voter}'s ballot added.`, articleStatus)) { post.ballots = before; return; }
    renderArticle(post);
  });
  remove.addEventListener("click", async () => {
    const m = mine();
    if (!m || !(await confirmAction(`Remove ${m.voter}'s ballot from this edition?`, { confirmLabel: "Remove ballot", danger: true }))) return;
    const before = post.ballots;
    post.ballots = post.ballots.filter((b) => b !== m);
    if (!save(`${m.voter}'s ballot removed.`, articleStatus)) { post.ballots = before; return; }
    renderArticle(post);
  });
  syncRemove();
  actions.append(saveButton, remove);
  box.append(head, nameLabel, list, actions);
  return box;
}

function mockBlock(post) {
  const list = el("ol", "mock-list");
  list.append(...post.picks.map((pick, i) => {
    const li = el("li", "mock-pick");
    if (i % 32 === 0 && post.picks.length > 32) li.dataset.round = `Round ${i / 32 + 1}`;
    const info = el("div", "mock-info");
    const team = el("a", "mock-team", teamName(pick.team));
    team.href = `team.html?team=${encodeURIComponent(pick.team)}`;
    info.append(team, el("strong", "mock-player", pick.player || (pick.pos ? `Best available ${pick.pos}` : "Pick to come")));
    const meta = pick.player ? [pick.pos, pick.school].filter(Boolean).join(" · ") : "";
    if (meta) info.append(el("span", "mock-meta", meta));
    if (pick.note) info.append(el("p", "mock-note", pick.note));
    li.append(el("span", "mock-no", String(i + 1)), logo(pick.team, "news-logo"), info);
    if (pick.image) {
      // The writer's image for this pick (a link they added); dropped quietly if it doesn't load.
      const fig = el("a", "mock-image");
      Object.assign(fig, { href: pick.image, target: "_blank", rel: "noopener noreferrer" });
      fig.setAttribute("aria-label", `Image for pick ${i + 1}${pick.player ? `, ${pick.player}` : ""} (opens in a new tab)`);
      const img = document.createElement("img");
      Object.assign(img, { src: pick.image, alt: pick.player ? `${pick.player}` : "", loading: "lazy", referrerPolicy: "no-referrer" });
      img.addEventListener("error", () => { fig.remove(); li.classList.remove("has-image"); }, { once: true });
      fig.append(img);
      li.append(fig);
      li.classList.add("has-image");
    }
    return li;
  }));
  return list;
}

// ---- Tips: NBN's own tip system (nbn.today /api/tips), the same one its News articles use ----
// On nfl.nbn.today the host passes it through as window.nbnfl.nby.tip (POST /api/tips) and window.nbnfl.nby.tips
// (GET /api/tips/context/<key>). Tips on a post use the context "nbnfl:<post id>" and go to the author's nbn.today
// account (matched by name to the Members list). Each tip the server accepts is also noted in data.mediaTips so the
// News cards can show a total without asking the server for every post.
const mediaNby = (n) => `NB¥${Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const mediaTipFns = () => ({ send: typeof window.nbnfl?.nby?.tip === "function" ? window.nbnfl.nby.tip : null,
  list: typeof window.nbnfl?.nby?.tips === "function" ? window.nbnfl.nby.tips : null });
const mediaTipContext = (post) => `nbnfl:${post.id}`;
let mediaNbnNames = null; // lowercased → nbn.today account name
async function mediaTipAccount(name) {
  if (!mediaNbnNames && typeof window.nbnfl?.nbnMembers === "function") {
    try { mediaNbnNames = new Map((await window.nbnfl.nbnMembers()).map((n) => [String(n).toLowerCase(), n])); } catch { mediaNbnNames = new Map(); }
  }
  return mediaNbnNames?.get(String(name || "").trim().toLowerCase()) || name;
}
function tipPanel(post) {
  const box = el("section", "media-tips");
  box.append(el("h3", "media-tips-title", "Tips"));
  const member = mediaTipRecipient(officeData, post);
  const me = siteHosted() ? window.nbnfl?.name : null;
  const { send, list } = mediaTipFns();
  const summary = el("p", "media-tips-total");
  const tipsList = el("div", "media-tips-list");
  const local = mediaTipTotals(officeData, post.id);
  summary.textContent = local.total ? `${mediaNby(local.total)} tipped to ${post.author} for this piece · ${local.count} tip${local.count === 1 ? "" : "s"}` : "";
  box.append(summary);
  // The server's list, when the host passes it through.
  if (list) list(mediaTipContext(post)).then((data) => {
    const tips = data?.tips || [];
    summary.textContent = data?.total > 0 ? `${mediaNby(data.total)} tipped to ${post.author} for this piece · ${tips.length} tip${tips.length === 1 ? "" : "s"}` : "";
    tipsList.replaceChildren(...tips.map((t) => {
      const item = el("div", "media-tip-item");
      const head = el("div", "media-tip-head");
      head.append(el("strong", "", t.from || "Someone"), el("span", "media-tip-amt", mediaNby(t.amount)), el("span", "media-tip-time", t.ts ? new Date(t.ts).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : ""));
      item.append(head);
      if (t.message) item.append(el("p", "media-tip-msg", t.message));
      return item;
    }));
  }).catch(() => {});
  const note = (text) => { box.append(el("p", "media-tips-note", text), tipsList); return box; };
  if (!member) return note(post.author ? `${post.author} isn't on the league's Members list, so this piece can't be tipped.` : "This piece has no author to tip.");
  if (!siteHosted()) return note(`Tips are sent in NB¥ on nfl.nbn.today, through NBN's tips, and go to ${member.name}.`);
  if (!me) return note(`Sign in on nbn.today to tip ${member.name}.`);
  if (mediaSameName(me, member.name)) return note("This is your piece: tips from other members show up here.");
  if (!send) return note(`Tipping here is coming soon: nfl.nbn.today needs to pass NBN's tips through. You can tip ${member.name} on nbn.today in the meantime.`);
  const form = el("div", "media-tip-form");
  form.append(el("p", "media-tip-form-title", `Tip ${member.name}`));
  const presets = el("div", "media-tips-row");
  const amount = el("input", "media-tip-custom");
  amount.type = "number"; amount.min = "1"; amount.step = "1"; amount.placeholder = "Custom";
  amount.setAttribute("aria-label", "Tip amount in NB¥");
  const msgWrap = el("div", "media-tip-msg-wrap");
  const msg = el("textarea", "media-tip-message");
  msg.maxLength = 280; msg.placeholder = "Add a message…";
  msgWrap.append(msg, el("p", "media-tips-note", "Publicly visible on this piece."));
  msgWrap.hidden = true;
  const sync = () => { msgWrap.hidden = !(Number(amount.value) >= 25); presets.querySelectorAll(".media-tip-amount").forEach((b) => b.classList.toggle("is-selected", b.dataset.amt === amount.value)); };
  for (const amt of [100, 500, 1000]) {
    const b = el("button", "workspace-button media-tip-amount", mediaNby(amt));
    b.type = "button"; b.dataset.amt = String(amt);
    b.addEventListener("click", () => { amount.value = String(amt); sync(); });
    presets.append(b);
  }
  amount.addEventListener("input", sync);
  const go = el("button", "button button-lime", "Send Tip");
  go.type = "button";
  const status = el("p", "media-tips-status");
  status.setAttribute("role", "status");
  go.addEventListener("click", async () => {
    const amt = Number(amount.value);
    if (!(amt > 0)) { status.textContent = "Enter a valid amount."; return; }
    go.disabled = true; go.textContent = "Sending…"; status.textContent = "";
    try {
      const to = await mediaTipAccount(member.name);
      const res = await send({ to, amount: amt, message: msg.value.trim(), context: mediaTipContext(post) });
      try { officeData = readStoredOffice() || officeData; } catch { /* keep */ }
      officeData.mediaTips = [...(officeData.mediaTips || []), { id: newRecordId("tip"), mediaId: post.id, from: me, to: member.name, amount: Math.round(amt),
        at: new Date().toISOString(), ...(res?.id ? { ref: String(res.id).slice(0, 80) } : {}) }];
      try { writeStoredOffice(officeData); } catch { /* the tip went through; the card total just won't show it */ }
      status.textContent = `Sent ${mediaNby(amt)} to ${member.name}!`;
      setTimeout(() => renderArticle(post), 1200);
    } catch (error) {
      status.textContent = error?.message || "The tip didn't go through.";
    } finally { go.disabled = false; go.textContent = "Send Tip"; }
  });
  presets.append(amount, go);
  form.append(presets, msgWrap, status);
  box.append(form, tipsList);
  return box;
}

function renderArticle(post) {
  document.title = `${post.title} | Nothing But NFL`;
  const back = el("a", "team-back-link", "");
  const view = window.newsViewForType(post.type);
  back.href = view ? `media.html?view=${view}` : "media.html";
  back.append(Object.assign(el("span", "", "←"), { ariaHidden: "true" }), view ? ` ${mediaTypes[post.type].toUpperCase()}` : " NEWS");
  const tags = el("p", `media-card-meta media-${post.type}`);
  tags.append(el("span", "media-type-tag", mediaTypes[post.type]));
  for (const id of post.teams.length < 32 ? post.teams : []) {
    const tag = el("a", "txn-team", id);
    tag.href = `team.html?team=${encodeURIComponent(id)}`;
    tag.title = teamName(id);
    tags.append(tag);
  }
  const h1 = el("h1", "news-article-title", post.title);
  const by = el("div", "news-byline");
  const names = [...new Set([...(post.type === "rankings" && post.ballots?.length ? post.ballots.map((b) => b.voter) : post.author ? [post.author] : []),
    ...(post.collaborators || [])].map((n) => n.trim()))];
  const who = el("p", "news-byline-names");
  if (names.length) { who.append("By "); names.forEach((n, i) => { if (i) who.append(i === names.length - 1 ? " & " : ", "); who.append(el("strong", "", n)); }); }
  const when = el("span", "news-byline-date", formatDate(post.date));
  const share = el("button", "workspace-button news-share", "Share");
  share.type = "button";
  share.addEventListener("click", async () => {
    const url = new URL(postUrl(post), location.href).href;
    try {
      if (navigator.share) await navigator.share({ title: post.title, url });
      else { await navigator.clipboard.writeText(url); share.textContent = "Link copied"; setTimeout(() => { share.textContent = "Share"; }, 2000); }
    } catch { /* closed the share sheet */ }
  });
  by.append(who, when, share);
  if (canSave && mayEditPost(post)) {
    const edit = el("a", "workspace-button", (post.collaborators || []).length ? "Edit together" : "Edit");
    edit.href = `media.html?edit=${encodeURIComponent(post.id)}`;
    by.append(edit);
  }
  if (canSave && mayDeletePost(post)) {
    const del = el("button", "row-delete", "×");
    del.type = "button";
    del.setAttribute("aria-label", `Delete “${post.title}”`);
    del.addEventListener("click", async () => { if (await deletePost(post, articleStatus)) location.href = back.href; });
    by.append(del);
  }
  const parts = [back, tags, h1, by];
  if (post.image) {
    const fig = el("figure", "news-article-image");
    const img = document.createElement("img");
    img.src = post.image;
    img.alt = "";
    fig.append(img);
    parts.push(fig);
  }
  if (post.body) { const body = el("div", "news-article-text"); body.append(...paragraphs(post.body, post.teams || [])); parts.push(body); }
  if (post.url) {
    const out = el("a", "button button-lime news-article-link", linkLabel(post.url, post.type));
    Object.assign(out, { href: post.url, target: "_blank", rel: "noopener noreferrer" });
    parts.push(out);
  }
  if (post.type === "rankings" && post.ballots?.length) {
    parts.push(rankingsBlock(post));
    // An invite-only panel: once the writer invites members, only they and the writer add ballots.
    if (canSave && (mediaCommish || !(post.collaborators || []).length || !myName() || mediaIsCollaborator(post, myName()))) parts.push(ballotPanel(post));
    else if (canSave) parts.push(el("p", "pr-note", `This is an invite-only panel: ${[post.author, ...post.collaborators].filter(Boolean).join(", ")}.`));
  }
  if (post.type === "mock" && post.picks?.length) parts.push(mockBlock(post));
  parts.push(tipPanel(post));
  articleBox.replaceChildren(...parts);
}

window.addEventListener("storage", (event) => {
  if (event.key !== officeStorageKey) return;
  try {
    officeData = event.newValue ? loadStoredOfficeData(JSON.parse(event.newValue)) : emptyOfficeData();
    if (!Array.isArray(officeData.media)) officeData.media = [];
    const open = mediaParams.get("post") && officeData.media.find((p) => p.id === mediaParams.get("post"));
    if (open) renderArticle(open); else if (!window.mediaFeedOff) renderFeed();
  } catch {
    mediaStatus.textContent = "An update from another tab could not be read.";
  }
});

// ---------- start ----------
if (!canSave) mediaCompose.hidden = true;
fillFilters();
// Old links (media.html#<post id>, from the Overview and Discord) open the article.
const hashId = decodeURIComponent(location.hash.slice(1));
if (hashId && officeData.media.some((p) => p.id === hashId)) location.replace(`media.html?post=${encodeURIComponent(hashId)}`);
const openPost = mediaParams.get("post") && officeData.media.find((p) => p.id === mediaParams.get("post"));
if (openPost) {
  document.querySelector("#news-feed").hidden = true;
  document.querySelector(".team-page-intro").hidden = true;
  document.querySelector("#media-article").hidden = false;
  renderArticle(openPost);
} else if (!window.mediaFeedOff) {
  const type = window.mediaViewType || (Object.hasOwn(mediaTypes, mediaParams.get("type")) ? mediaParams.get("type") : "");
  mediaFilterType.value = type;
  window.mediaViewType = type;
  resetForm();
  renderFeed();
  if (mediaParams.get("post")) mediaStatus.textContent = "That post isn't here any more.";
  const toEdit = canSave && mediaParams.get("edit") && officeData.media.find((p) => p.id === mediaParams.get("edit") && mayEditPost(p));
  if (toEdit) startEdit(toEdit);
}


// ---------- drafts (Save draft): a post you're still writing, kept with the league so you can finish it later on
// any device. Only you see your drafts (the commissioner too, for drafts saved without a name). ----------
function draftOwner() { return (myName() || (siteIsCommissioner() ? "Commissioner" : "")).slice(0, 60); }
function myDrafts() {
  return (officeData.mediaDrafts || []).filter((d) => mediaSameName(d.owner, draftOwner()))
    .sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
}
function renderDrafts() {
  const box = document.querySelector("#media-drafts");
  if (!box) return;
  let list = [];
  try { list = canSave && draftOwner() ? myDrafts() : []; } catch { return; } // still loading
  box.hidden = !list.length;
  document.querySelector("#media-drafts-list").replaceChildren(...list.map((d) => {
    const li = el("li", `media-draft${d.id === draftId ? " is-open" : ""}`);
    li.dataset.draftId = d.id;
    const when = new Date(d.savedAt);
    li.append(el("strong", "", d.title || "Untitled draft"),
      el("span", "media-draft-meta", `${mediaTypes[d.type] || "Post"}${d.editingId ? " · changes to a published post" : ""} · saved ${isNaN(when) ? "" : when.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`));
    const open = el("button", "workspace-button", d.id === draftId ? "Open ✓" : "Open"); open.type = "button"; open.dataset.draftAction = "open";
    const del = el("button", "workspace-button", "Delete"); del.type = "button"; del.dataset.draftAction = "delete";
    li.append(open, del);
    return li;
  }));
  const note = document.querySelector("#media-draft-note");
  const cur = draftId && list.find((d) => d.id === draftId);
  if (note) note.textContent = cur ? `Draft saved ${new Date(cur.savedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}${draftDirty ? " · unsaved changes" : ""}` : draftDirty ? "Unsaved changes" : "";
  const btn = document.querySelector("#media-draft-save");
  if (btn) btn.hidden = !canSave;
}
function saveDraft({ quiet = false } = {}) {
  if (!canSave) return false;
  const owner = draftOwner();
  if (!owner) { mediaStatus.textContent = "Sign in to save drafts."; return false; }
  const f = mediaForm.elements;
  if (!Array.isArray(officeData.mediaDrafts)) officeData.mediaDrafts = [];
  let d = draftId && officeData.mediaDrafts.find((x) => x.id === draftId);
  if (!d) {
    if (officeData.mediaDrafts.length >= 300) { mediaStatus.textContent = "There are too many saved drafts in the league (300). Delete some first."; return false; }
    d = { id: newRecordId("draft"), owner };
    officeData.mediaDrafts.push(d);
    draftId = d.id;
  }
  const keep = JSON.parse(JSON.stringify(d));
  for (const k of Object.keys(d)) if (!["id", "owner"].includes(k)) delete d[k];
  d.savedAt = new Date().toISOString();
  const put = (k, v) => { if (v !== undefined && v !== "" && !(Array.isArray(v) && !v.length)) d[k] = v; };
  put("title", f.title.value.trim().slice(0, 200));
  put("type", f.type.value);
  put("date", f.date.value);
  put("author", f.author.value.trim().slice(0, 60));
  put("url", f.url.value.trim().slice(0, 500));
  put("body", f.body.value.slice(0, 25000));
  put("teams", [...mediaForm.querySelectorAll('input[name="teams"]:checked')].map((b) => b.value));
  put("image", pendingImage || undefined);
  if (f.type.value === "rankings") {
    try { put("ballotOrder", formBallot.order()); const b = formBallot.blurbs(); if (Object.keys(b).length) d.blurbs = b; } catch { /* no ballot */ }
  }
  if (f.type.value === "mock") { try { put("picks", formPicks.picks()); } catch { /* no picks */ } }
  if (collaborators.length) d.collaborators = collaborators.slice(0, 20);
  if (editingId) d.editingId = editingId;
  if (!save(quiet ? mediaStatus.textContent : `Draft saved${d.title ? `: “${d.title}”` : ""}. Finish it any time from Your drafts.`)) {
    Object.keys(d).forEach((k) => delete d[k]); Object.assign(d, keep);
    return false;
  }
  draftDirty = false;
  renderDrafts();
  return true;
}
function openDraft(d) {
  resetForm();
  const f = mediaForm.elements;
  const target = d.editingId && officeData.media.find(({ id }) => id === d.editingId);
  if (target && mayEditPost(target)) startEdit(target); // brings in the post's ballots, picks, etc.
  f.title.value = d.title || "";
  if (d.type && mayPostType(d.type)) f.type.value = d.type;
  f.date.value = d.date || localDateString();
  f.author.value = d.author || f.author.value;
  f.url.value = d.url || "";
  f.body.value = d.body || "";
  syncBodyCount();
  for (const box of mediaForm.querySelectorAll('input[name="teams"]')) box.checked = (d.teams || []).includes(box.value);
  setImage(d.image || "");
  syncPanels();
  if (f.type.value === "rankings" && d.ballotOrder?.length === nflTeams.length) formBallot = ballotEditor(document.querySelector("#media-ballot"), { order: d.ballotOrder, blurbs: d.blurbs || {} });
  if (f.type.value === "mock" && d.picks) formPicks.set(d.picks);
  collaborators = [...(d.collaborators || [])];
  renderCollaborators();
  window.syncMediaSelectAll?.();
  draftId = d.id;
  draftDirty = false;
  mediaCompose.open = true;
  renderDrafts();
  mediaStatus.textContent = `Opened your draft${d.title ? ` “${d.title}”` : ""}.`;
  f.body.focus({ preventScroll: true });
}
document.querySelector("#media-draft-save")?.addEventListener("click", () => saveDraft());
document.querySelector("#media-drafts")?.addEventListener("click", async (event) => {
  const btn = event.target.closest("[data-draft-action]");
  const li = btn?.closest("[data-draft-id]");
  const d = li && (officeData.mediaDrafts || []).find((x) => x.id === li.dataset.draftId);
  if (!d) return;
  if (btn.dataset.draftAction === "open") {
    if (draftDirty && !await confirmAction("You have unsaved changes in the form. Open this draft anyway?", { confirmLabel: "Open draft" })) return;
    openDraft(d);
    return;
  }
  if (!await confirmAction(`Delete the draft “${d.title || "Untitled draft"}”? This can't be undone.`, { confirmLabel: "Delete draft", danger: true })) return;
  const keep = officeData.mediaDrafts;
  officeData.mediaDrafts = keep.filter((x) => x.id !== d.id);
  if (!save("Draft deleted.")) { officeData.mediaDrafts = keep; return; }
  if (draftId === d.id) draftId = null;
  renderDrafts();
});
// Unsaved changes: noted beside the button, saved to the draft every 2 minutes once it's been saved once, and a
// warning before leaving the page.
mediaForm.addEventListener("input", () => { draftDirty = true; renderDrafts(); });
mediaForm.addEventListener("change", () => { draftDirty = true; renderDrafts(); });
setInterval(() => { if (draftDirty && draftId) saveDraft({ quiet: true }); }, 120000);
window.addEventListener("beforeunload", (event) => {
  if (!draftDirty || !(mediaForm.elements.title.value.trim() || mediaForm.elements.body.value.trim())) return;
  event.preventDefault();
  event.returnValue = "";
});
renderDrafts();

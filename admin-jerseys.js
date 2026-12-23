// Admin › Site Appearance › Team jerseys: screenshots of the jerseys each team can wear, tagged Home, Away or Either.
// GMs pick one on their depth chart for their next unplayed game (only that game's side). data.teamJerseys
// (validTeamJerseys in league-core.js); uploads are shrunk to 720 pixels so the league data stays small.
(() => {
  const panel = document.querySelector("#admin-jersey-panel");
  if (!panel) return;
  const teamSelect = panel.querySelector("#admin-jersey-team");
  const nameInput = panel.querySelector("#admin-jersey-name");
  const sideSelect = panel.querySelector("#admin-jersey-side");
  const fileInput = panel.querySelector("#admin-jersey-file");
  const linkInput = panel.querySelector("#admin-jersey-link");
  const addButton = panel.querySelector("#admin-jersey-add");
  const grid = panel.querySelector("#admin-jersey-grid");
  const status = panel.querySelector("#admin-jersey-status");
  const sideLabel = { home: "Home", away: "Away", either: "Home or away" };
  const read = () => { try { return readStoredOffice() || emptyOfficeData(); } catch { return null; } };

  teamSelect.replaceChildren(...[...nflTeams].sort((a, b) => a.name.localeCompare(b.name)).map(({ id, name }) => new Option(name, id)));
  try { const last = localStorage.getItem("nbnfl-jersey-team"); if (last && nflTeams.some((t) => t.id === last)) teamSelect.value = last; } catch { /* no storage */ }

  function render() {
    const data = read();
    const list = data?.teamJerseys?.[teamSelect.value] || [];
    if (!list.length) {
      grid.replaceChildren(Object.assign(document.createElement("p"), { className: "admin-jersey-empty", textContent: `No jerseys for the ${teamName(teamSelect.value)} yet.` }));
      return;
    }
    grid.replaceChildren(...list.map((j) => {
      const card = document.createElement("div");
      card.className = "admin-jersey-card";
      const pic = Object.assign(document.createElement("img"), { src: j.image, alt: `${j.name} jersey`, loading: "lazy", title: "Click to see it bigger" });
      pic.addEventListener("click", () => siteImagePopup(j.image, `${teamName(teamSelect.value)} · ${j.name}`));
      card.append(pic);
      card.append(Object.assign(document.createElement("strong"), { textContent: j.name }));
      const side = document.createElement("select");
      side.setAttribute("aria-label", `${j.name}: side`);
      side.append(...Object.entries(sideLabel).map(([v, l]) => new Option(l, v)));
      side.value = j.side;
      side.addEventListener("change", () => change((arr) => { const x = arr.find((y) => y.id === j.id); if (x) x.side = side.value; }, `${j.name} is now ${sideLabel[side.value].toLowerCase()}.`));
      const rm = Object.assign(document.createElement("button"), { type: "button", className: "workspace-button", textContent: "Remove" });
      rm.addEventListener("click", async () => {
        if (!await confirmAction(`Remove the ${j.name} jersey from the ${teamName(teamSelect.value)}?`, { confirmLabel: "Remove", danger: true })) return;
        change((arr) => arr.filter((y) => y.id !== j.id), `${j.name} removed.`);
      });
      const actions = document.createElement("div");
      actions.className = "admin-jersey-actions";
      actions.append(side, rm);
      card.append(actions);
      return card;
    }));
  }

  // Changes the selected team's list; fn may change it in place or return a new one.
  function change(fn, message) {
    const data = read();
    if (!data) { status.textContent = "Saved league data couldn't be read, so nothing can be saved here."; return false; }
    const team = teamSelect.value;
    data.teamJerseys = { ...(data.teamJerseys || {}) };
    const arr = [...(data.teamJerseys[team] || [])].map((j) => ({ ...j }));
    const next = fn(arr) || arr;
    if (next.length) data.teamJerseys[team] = next; else delete data.teamJerseys[team];
    if (!Object.keys(data.teamJerseys).length) delete data.teamJerseys;
    try { if (writeStoredOffice(data) === false) { status.textContent = "Only commissioners can change team jerseys."; return false; } }
    catch (error) { status.textContent = `Could not save: ${error.message}.`; return false; }
    status.textContent = message;
    render();
    return true;
  }

  function shrink(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("the file couldn't be read"));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("that isn't an image the browser can open"));
        img.onload = () => {
          const scale = Math.min(1, 720 / img.width, 720 / img.height);
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
          let url = canvas.toDataURL("image/webp", 0.8);
          if (!url.startsWith("data:image/webp")) url = canvas.toDataURL("image/jpeg", 0.8);
          resolve(url);
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  addButton.addEventListener("click", async () => {
    const name = nameInput.value.trim().slice(0, teamJerseyLimits.name);
    const file = fileInput.files[0];
    const link = linkInput.value.trim();
    if (!name) { status.textContent = "Give the jersey a name (e.g. Home Purple, Color Rush)."; nameInput.focus(); return; }
    if (!file && !link) { status.textContent = "Choose a screenshot, or paste an https link to one."; return; }
    if (!file && !/^https:\/\/\S+$/i.test(link)) { status.textContent = "The link must start with https://."; return; }
    const data = read();
    const team = teamSelect.value;
    const have = data?.teamJerseys?.[team] || [];
    if (have.length >= teamJerseyLimits.perTeam) { status.textContent = `A team can have up to ${teamJerseyLimits.perTeam} jerseys. Remove one first.`; return; }
    if (have.some((j) => j.name.toLowerCase() === name.toLowerCase())) { status.textContent = `The ${teamName(team)} already have a jersey called ${name}.`; return; }
    let image = link;
    if (file) {
      status.textContent = "Working on the image…";
      try { image = await shrink(file); } catch (error) { status.textContent = `Couldn't use that image: ${error.message}.`; return; }
      if (image.length > teamJerseyLimits.image) { status.textContent = "That image is still too big after shrinking. Try cropping it to the jersey."; return; }
    }
    const id = `jersey-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    if (change((arr) => { arr.push({ id, name, side: sideSelect.value, image }); }, `${name} (${sideLabel[sideSelect.value].toLowerCase()}) added for the ${teamName(team)}.`)) {
      nameInput.value = ""; fileInput.value = ""; linkInput.value = "";
    }
  });
  teamSelect.addEventListener("change", () => { try { localStorage.setItem("nbnfl-jersey-team", teamSelect.value); } catch { /* no storage */ } status.textContent = ""; render(); });
  document.addEventListener("DOMContentLoaded", render);
  window.addEventListener("storage", (event) => { if (event.key === officeStorageKey) render(); });
  render();
})();

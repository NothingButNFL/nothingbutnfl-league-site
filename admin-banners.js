// Admin › League Cap Directory › Banner watermarks: an image per team, shown faintly behind its team page banner.
// data.teamBannerIcons = { [teamId]: "data:image/…" } (shrunk to 600px wide, kept with the league).
(() => {
  const grid = document.querySelector("#admin-banner-grid");
  if (!grid) return;
  const fileInput = document.querySelector("#admin-banner-file");
  const status = document.querySelector("#admin-banner-status");
  let forTeam = null;
  const read = () => { try { return readStoredOffice() || emptyOfficeData(); } catch { return null; } };

  function render() {
    const data = read();
    const icons = data?.teamBannerIcons || {};
    grid.replaceChildren(...[...nflTeams].sort((a, b) => a.name.localeCompare(b.name)).map(({ id, name }) => {
      const card = document.createElement("div");
      card.className = "admin-banner-card";
      const pal = typeof teamThemePalettes === "object" ? teamThemePalettes[id] : null;
      const preview = document.createElement("div");
      preview.className = "admin-banner-preview";
      if (pal) preview.style.background = pal[0];
      if (icons[id]) preview.append(Object.assign(document.createElement("img"), { src: icons[id], alt: `${name} watermark` }));
      else preview.append(Object.assign(document.createElement("span"), { textContent: name.split(" ").pop().toUpperCase() }));
      const label = Object.assign(document.createElement("strong"), { textContent: name });
      const actions = document.createElement("div");
      actions.className = "admin-banner-actions";
      const up = Object.assign(document.createElement("button"), { type: "button", className: "workspace-button", textContent: icons[id] ? "Replace" : "Upload" });
      up.addEventListener("click", () => { forTeam = id; fileInput.value = ""; fileInput.click(); });
      actions.append(up);
      if (icons[id]) {
        const rm = Object.assign(document.createElement("button"), { type: "button", className: "workspace-button", textContent: "Remove" });
        rm.addEventListener("click", () => save(id, null));
        actions.append(rm);
      }
      card.append(preview, label, actions);
      return card;
    }));
  }

  function save(teamId, url) {
    const data = read();
    if (!data) { status.textContent = "Saved league data couldn't be read, so nothing can be saved here."; return; }
    data.teamBannerIcons = { ...(data.teamBannerIcons || {}) };
    if (url) data.teamBannerIcons[teamId] = url; else delete data.teamBannerIcons[teamId];
    if (!Object.keys(data.teamBannerIcons).length) delete data.teamBannerIcons;
    try { if (writeStoredOffice(data) === false) { status.textContent = "Only commissioners can change banner watermarks."; return; } }
    catch (error) { status.textContent = `Could not save: ${error.message}.`; return; }
    status.textContent = url ? `Watermark saved for the ${teamName(teamId)}.` : `Watermark removed for the ${teamName(teamId)}; the banner shows the nickname again.`;
    render();
  }

  // Shrink to at most 600px wide (keeping transparency) so the league data stays small.
  function shrink(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("the file couldn't be read"));
      reader.onload = () => {
        if (file.type === "image/svg+xml" && reader.result.length < 150000) { resolve(reader.result); return; }
        const img = new Image();
        img.onerror = () => reject(new Error("that isn't an image the browser can open"));
        img.onload = () => {
          const scale = Math.min(1, 600 / img.width, 600 / img.height);
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
          let url = canvas.toDataURL("image/webp", 0.85);
          if (!url.startsWith("data:image/webp")) url = canvas.toDataURL("image/png");
          resolve(url);
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files[0];
    if (!file || !forTeam) return;
    status.textContent = "Working on the image…";
    try {
      const url = await shrink(file);
      if (url.length > 400000) { status.textContent = "That image is still too big after shrinking. Try a simpler PNG or SVG."; return; }
      save(forTeam, url);
    } catch (error) { status.textContent = `Couldn't use that image: ${error.message}.`; }
  });
  document.addEventListener("DOMContentLoaded", render);
  window.addEventListener("storage", (event) => { if (event.key === officeStorageKey) render(); });
})();

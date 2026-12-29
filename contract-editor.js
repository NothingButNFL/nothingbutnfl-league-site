// Contract offer builder (Free Agency page and the team sheet's Offer Free Agent tab), laid out like the league's
// Contract Offer Template: a summary row, then one row per season with base salary, prorated signing bonus,
// roster bonus, guaranteed salary and cap hit. Signing bonus prorates over up to 5 seasons; deals shorter than
// 5 years can add void years. Needs league-core.js.
// Extension mode (extension: true): like the Contract Extension Template. The player's current season is reworked too:
// row one is this season (prefilled from his salary sheet), then the new years. The signing bonus prorates over this
// season plus the new years (up to 5, void years allowed), and the summary shows new money only: total value and
// guarantees minus what his current season already paid, with AAV over the extension years.
function createContractEditor(container, { getData = () => null, startYear: startYearOption = null, title = "Contract Offer", extension = false } = {}) {
  // The league year now (players' ages and experience are as of this season). Extensions start a later season.
  const refYear = () => seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0];
  const startYear = () => extension ? refYear() : startYearOption ? startYearOption() : refYear();
  // In extension mode "years" counts the new years only; the rows also include this season.
  const extra = extension ? 1 : 0;
  const rowCount = () => years + extra;
  const maxYears = () => seasons.length - seasons.indexOf(startYear()) - extra;
  let current = { baseSalary: 0, rosterBonus: 0, guaranteedSalary: 0, proratedBonus: 0, rosterBonusDue: undefined };
  const defaultDue = rosterBonusDeadlines[0].id;
  let player = null;
  let locked = false;
  let vmb = null; // { salary, capBase, limit } when building a Veteran Minimum Benefit deal
  let rows = [];
  let years = 1, voidYears = 0, signingBonus = 0;

  container.classList.add("contract-editor");
  container.innerHTML = `
    <div class="ce-original" hidden></div>
    <div class="ce-title ce-main-title${extension ? " is-section" : ""}"><strong>${extension ? "" : title}</strong><span class="ce-subtitle"></span></div>
    <div class="management-table-wrap"><table class="ce-summary"><thead><tr>
      <th>NAME</th><th>POSITION</th><th>AGE</th><th>CONTRACT LENGTH</th><th>TOTAL VALUE</th><th>SIGNING BONUS</th><th>TOTAL GTD</th><th>AAV</th>
    </tr></thead><tbody><tr>
      <td data-out="name"></td><td data-out="position"></td><td data-out="age"></td><td data-out="length"></td>
      <td data-out="total"></td><td class="ce-input-cell"><input data-ce="signingBonus" inputmode="decimal" placeholder="$0" aria-label="Signing bonus"></td>
      <td data-out="gtd"></td><td data-out="aav"></td>
    </tr></tbody></table></div>
    <div class="ce-controls">
      <label>${extension ? "Extension years" : "Contract years"}<select data-ce="years"></select></label>
      <label>Void years<select data-ce="voidYears"></select></label>
      <p class="ce-proration"></p>
    </div>
    <div class="management-table-wrap"><table class="ce-years"><thead><tr>
      <th>AGE</th><th>YEAR</th><th>BASE SALARY</th><th>SIGNING BONUS</th><th>ROSTER BONUS</th><th>GTD SALARY</th><th>CAP HIT</th>
    </tr></thead><tbody></tbody><tfoot><tr>
      <th colspan="2" scope="row">TOTALS:</th><td data-out="tBase"></td><td data-out="tBonus"></td><td data-out="tRoster"></td><td data-out="tGtd"></td><td data-out="tCap"></td>
    </tr></tfoot></table></div>
    <p class="ce-void-note" aria-live="polite"></p>`;

  const $ = (sel) => container.querySelector(sel);
  const out = (name, text) => { $(`[data-out="${name}"]`).textContent = text; };
  const yearsSelect = $('[data-ce="years"]');
  const voidSelect = $('[data-ce="voidYears"]');
  const bonusInput = $('[data-ce="signingBonus"]');
  const tbody = $(".ce-years tbody");

  const money = (v) => formatCurrency(v || 0);
  const parse = (text) => { const v = parseMoneyText(text); return v === null ? 0 : v; };

  function fillSelects() {
    yearsSelect.replaceChildren(...Array.from({ length: maxYears() }, (_, i) => new Option(`${i + 1} year${i ? "s" : ""}`, String(i + 1))));
    yearsSelect.value = String(years);
    const maxVoid = Math.max(0, maxProrationSeasons - rowCount());
    if (voidYears > maxVoid) voidYears = maxVoid;
    voidSelect.replaceChildren(...Array.from({ length: maxVoid + 1 }, (_, i) => new Option(i ? `${i} void year${i === 1 ? "" : "s"}` : "None", String(i))));
    voidSelect.value = String(voidYears);
    voidSelect.disabled = locked || vmb || maxVoid === 0;
    yearsSelect.disabled = locked || vmb;
    bonusInput.readOnly = locked;
  }

  function buildRows() {
    if (extension && !rows.length) rows.push({ baseSalary: current.baseSalary, rosterBonus: current.rosterBonus, guaranteedSalary: current.guaranteedSalary, rosterBonusDue: current.rosterBonusDue || defaultDue });
    while (rows.length < rowCount()) rows.push({ baseSalary: 0, rosterBonus: 0, guaranteedSalary: 0, rosterBonusDue: defaultDue });
    rows.forEach((r) => { if (!validRosterBonusDue(r.rosterBonusDue)) r.rosterBonusDue = defaultDue; });
    rows = rows.slice(0, rowCount());
    const age = player ? playerAge(player) : null;
    const start = startYear();
    const trs = [];
    for (let i = 0; i < rowCount() + voidYears; i++) {
      const tr = document.createElement("tr");
      const isVoid = i >= rowCount();
      if (isVoid) tr.className = "is-void";
      tr.insertCell().textContent = age === null ? "—" : String(age + (start - refYear()) + i);
      const yearCell = tr.insertCell();
      yearCell.textContent = String(start + i);
      if (isVoid) { const tag = document.createElement("span"); tag.className = "ce-void-tag"; tag.textContent = "VOID"; yearCell.append(" ", tag); }
      for (const field of ["baseSalary", "bonus", "rosterBonus", "guaranteedSalary", "cap"]) {
        const cell = tr.insertCell();
        if (field === "bonus" || field === "cap") { cell.dataset.cell = `${field}-${i}`; cell.className = "ce-computed"; continue; }
        if (isVoid) { cell.textContent = "—"; cell.className = "ce-computed"; continue; }
        const input = document.createElement("input");
        input.inputMode = "decimal";
        input.placeholder = "$0";
        input.dataset.row = String(i);
        input.dataset.field = field;
        input.value = rows[i][field] ? formatCurrency(rows[i][field]) : "";
        input.readOnly = locked || (vmb && field === "baseSalary");
        input.setAttribute("aria-label", `${start + i} ${field === "baseSalary" ? "base salary" : field === "rosterBonus" ? "roster bonus" : "guaranteed salary"}`);
        cell.className = "ce-input-cell";
        cell.append(input);
        if (field === "rosterBonus") {
          // Each year's roster bonus is guaranteed on its own date within that league year.
          const due = document.createElement("select");
          due.className = "ce-rb-due";
          due.dataset.dueRow = String(i);
          due.setAttribute("aria-label", `${start + i} roster bonus guaranteed at`);
          due.append(...rosterBonusDeadlines.map(({ id, label }) => new Option(id === "week-1" ? "Week 1 (makes main roster)" : label, id)));
          due.title = `When the ${start + i} roster bonus becomes guaranteed. Week 1: only if he makes the main roster at the end of the preseason.`;
          due.value = rows[i].rosterBonusDue;
          due.disabled = locked;
          const wrap = document.createElement("label");
          wrap.className = "ce-rb-due-wrap";
          wrap.dataset.dueWrap = String(i);
          wrap.append(Object.assign(document.createElement("small"), { textContent: "Guaranteed at" }), due);
          cell.append(wrap);
        }
        if (field === "baseSalary") {
          const hint = document.createElement("small");
          hint.className = "ce-min-hint";
          hint.dataset.minHint = String(i);
          cell.append(hint);
        }
      }
      trs.push(tr);
    }
    tbody.replaceChildren(...trs);
  }

  function totals() {
    const shares = prorationShares(signingBonus, rowCount() + voidYears);
    let total = signingBonus + rows.reduce((s, r) => s + r.baseSalary + r.rosterBonus, 0);
    let gtd = signingBonus + rows.reduce((s, r) => s + r.guaranteedSalary, 0);
    // Extensions: new money only (what his current season already owed him isn't new).
    if (extension) { total -= current.baseSalary + current.rosterBonus; gtd -= current.guaranteedSalary; }
    return { shares, total: Math.max(0, total), gtd: Math.max(0, gtd) };
  }
  // Extensions: his current signing-bonus proration is re-spread over this season + the next (extension years − 1) seasons.
  const existingBonus = (i) => extension ? (extensionOriginalShares(current.proratedBonus, years)[i] || 0) : 0;

  function renderOriginal() {
    const box = $(".ce-original");
    box.hidden = !extension || !player;
    if (box.hidden) return;
    const year = refYear();
    const age = playerAge(player);
    const position = (player.seasons && isPlayerOnSeason(player, year) ? seasonEntry(player, year).position : player.position) || "—";
    const cap = current.baseSalary + current.proratedBonus + current.rosterBonus;
    const value = cap;
    box.innerHTML = `<div class="ce-title"><strong>${title}</strong><span class="ce-subtitle">Original</span></div>
      <div class="management-table-wrap"><table class="ce-summary"><thead><tr><th>NAME</th><th>POSITION</th><th>AGE</th><th>CONTRACT LENGTH</th><th>TOTAL VALUE</th><th>SIGNING BONUS</th><th>TOTAL GTD</th><th>AAV</th></tr></thead>
      <tbody><tr><td></td><td></td><td>${age === null ? "—" : age}</td><td>1</td><td>${money(value)}</td><td>${money(current.proratedBonus)}</td><td>${money(current.guaranteedSalary + current.proratedBonus)}</td><td>${money(value)}</td></tr></tbody></table></div>
      <div class="management-table-wrap"><table class="ce-years"><thead><tr><th>AGE</th><th>YEAR</th><th>BASE SALARY</th><th>SIGNING BONUS</th><th>ROSTER BONUS</th><th>GTD SALARY</th><th>CAP HIT</th></tr></thead>
      <tbody><tr><td>${age === null ? "—" : age}</td><td>${year}</td><td>${money(current.baseSalary)}</td><td>${money(current.proratedBonus)}</td><td>${money(current.rosterBonus)}</td><td>${money(current.guaranteedSalary)}</td><td><strong>${money(cap)}</strong></td></tr></tbody>
      <tfoot><tr><th colspan="2" scope="row">TOTALS:</th><td>${money(current.baseSalary)}</td><td>${money(current.proratedBonus)}</td><td>${money(current.rosterBonus)}</td><td>${money(current.guaranteedSalary)}</td><td>${money(cap)}</td></tr></tfoot></table></div>`;
    const cells = box.querySelectorAll(".ce-summary tbody td");
    cells[0].textContent = player.name;
    cells[1].textContent = position;
  }

  function update() {
    const { shares, total, gtd } = totals();
    out("name", player?.name || "—");
    out("position", player?.position || (player?.seasons && isPlayerOnSeason(player, refYear()) ? seasonEntry(player, refYear()).position : "") || "—");
    const age = player ? playerAge(player) : null;
    out("age", age === null ? "—" : String(age));
    out("length", voidYears ? `${years} + ${voidYears} void` : String(years));
    renderOriginal();
    out("total", money(total));
    out("gtd", money(gtd));
    out("aav", money(Math.round(total / years)));
    let tCap = 0, tBonusReal = 0;
    for (let i = 0; i < rowCount() + voidYears; i++) {
      const share = (shares[i] || 0) + existingBonus(i);
      container.querySelector(`[data-cell="bonus-${i}"]`).textContent = money(share);
      const capCell = container.querySelector(`[data-cell="cap-${i}"]`);
      if (i < rowCount()) {
        const cap = (vmb ? vmb.capBase : rows[i].baseSalary) + share + rows[i].rosterBonus;
        capCell.textContent = money(cap);
        tCap += cap;
        tBonusReal += share;
      } else capCell.textContent = "—";
    }
    for (let i = 0; i < rowCount(); i++) {
      const wrap = container.querySelector(`[data-due-wrap="${i}"]`);
      if (wrap) wrap.hidden = !(rows[i].rosterBonus > 0);
    }
    const data = getData();
    for (let i = 0; i < rowCount(); i++) {
      const hint = container.querySelector(`[data-min-hint="${i}"]`);
      if (!hint) continue;
      const min = data && player ? minimumForSeason(data, player, startYear() + i, refYear()) : null;
      hint.textContent = min ? `Min ${formatCurrency(min.amount)} (${min.experience} yrs)` : "";
      hint.classList.toggle("is-below", Boolean(min) && rows[i].baseSalary < min.amount);
      hint.closest("td").classList.toggle("is-below", Boolean(min) && rows[i].baseSalary < min.amount);
    }
    out("tBase", money(rows.reduce((s, r) => s + r.baseSalary, 0)));
    out("tBonus", money(shares.reduce((s, v) => s + v, 0) + (extension ? current.proratedBonus : 0)));
    out("tRoster", money(rows.reduce((s, r) => s + r.rosterBonus, 0)));
    out("tGtd", money(rows.reduce((s, r) => s + r.guaranteedSalary, 0)));
    out("tCap", money(tCap));
    const seasonsSpread = Math.min(rowCount() + voidYears, maxProrationSeasons);
    const origSpread = Math.min(years, maxProrationSeasons);
    const origNote = extension && current.proratedBonus
      ? ` His original ${money(current.proratedBonus)} of ${refYear()} signing bonus is spread over ${origSpread} season${origSpread === 1 ? "" : "s"} (${refYear()}${origSpread > 1 ? `–${refYear() + origSpread - 1}` : ""}).` : "";
    $(".ce-proration").textContent = (signingBonus
      ? `Signing bonus spread over ${seasonsSpread} season${seasonsSpread === 1 ? "" : "s"}${extension ? ` (this season and the extension)` : ""}${rowCount() > maxProrationSeasons ? ` (the most allowed); later years carry none` : ""}.`
      : rowCount() < maxProrationSeasons ? "Void years only matter when there's a signing bonus." : "") + origNote;
    const voidAmount = shares.slice(rowCount()).reduce((s, v) => s + v, 0);
    const voidSeason = startYear() + rowCount();
    $(".ce-void-note").textContent = voidYears && voidAmount
      ? `${money(voidAmount)} of signing bonus sits on the void year${voidYears === 1 ? "" : "s"}. The player isn't under contract then: it shows on his salary sheet as Void Year seasons, and when the ${voidSeason} league year starts it accelerates onto the ${voidSeason} dead-cap table, unless he's extended first${seasons.includes(voidSeason) ? "" : " (past the last salary sheet, so it isn't tracked)"}.`
      : "";
    const sub = $(".ce-main-title .ce-subtitle");
    sub.textContent = vmb ? "Veteran Minimum Benefit" : locked ? "League minimum" : extension ? "Extension" : "Original";
    if (vmb) {
      const extras = signingBonus + rows.reduce((s, r) => s + r.rosterBonus + r.guaranteedSalary, 0);
      const over = vmb.limit !== null && extras > vmb.limit;
      $(".ce-proration").textContent = `Cap charge uses the ${formatCurrency(vmb.capBase)} 2-year minimum instead of his ${formatCurrency(vmb.salary)} salary.${vmb.limit === null ? "" : ` Bonuses + guarantees: ${formatCurrency(extras)} of ${formatCurrency(vmb.limit)} allowed.`}`;
      $(".ce-proration").classList.toggle("is-over", over);
    } else $(".ce-proration").classList.remove("is-over");
  }

  function render() { fillSelects(); buildRows(); update(); }

  yearsSelect.addEventListener("change", () => { years = Number(yearsSelect.value); render(); container.dispatchEvent(new Event("contractchange", { bubbles: true })); });
  voidSelect.addEventListener("change", () => { voidYears = Number(voidSelect.value); render(); container.dispatchEvent(new Event("contractchange", { bubbles: true })); });
  bonusInput.addEventListener("input", () => { signingBonus = parse(bonusInput.value); update(); });
  bonusInput.addEventListener("change", () => { const v = parseMoneyText(bonusInput.value); bonusInput.value = v ? formatCurrency(v) : ""; });
  tbody.addEventListener("change", (event) => {
    const due = event.target.closest("[data-due-row]");
    if (!due) return;
    rows[Number(due.dataset.dueRow)].rosterBonusDue = due.value;
    container.dispatchEvent(new Event("contractchange", { bubbles: true }));
  });
  tbody.addEventListener("input", (event) => {
    const input = event.target.closest("[data-field]");
    if (!input) return;
    const i = Number(input.dataset.row);
    rows[i][input.dataset.field] = parse(input.value);
    // Guaranteed salary can't be more than that year's base salary: cap it as it's typed (or when base drops below it).
    if (rows[i].guaranteedSalary > rows[i].baseSalary) {
      rows[i].guaranteedSalary = rows[i].baseSalary;
      const gtdInput = tbody.querySelector(`[data-row="${i}"][data-field="guaranteedSalary"]`);
      if (gtdInput && gtdInput !== input) gtdInput.value = rows[i].baseSalary ? formatCurrency(rows[i].baseSalary) : "";
      gtdInput?.classList.add("is-capped");
      gtdInput?.setAttribute("title", "Guaranteed salary can't be more than that year's base salary, so it was lowered to match.");
    } else tbody.querySelector(`[data-row="${i}"][data-field="guaranteedSalary"]`)?.classList.remove("is-capped");
    update();
  });
  tbody.addEventListener("change", (event) => {
    const input = event.target.closest("[data-field]");
    if (!input) return;
    const v = parseMoneyText(input.value);
    // A guaranteed salary typed above base shows the capped amount once the box is left.
    const shown = input.dataset.field === "guaranteedSalary" ? Math.min(v || 0, rows[Number(input.dataset.row)].baseSalary) : v;
    input.value = shown ? formatCurrency(shown) : "";
  });
  container.addEventListener("input", () => container.dispatchEvent(new Event("contractchange", { bubbles: true })));

  return {
    reset(forPlayer) {
      player = forPlayer || null;
      locked = false; vmb = null; years = 1; voidYears = 0; signingBonus = 0; rows = [];
      if (extension && player?.seasons && isPlayerOnSeason(player, refYear())) {
        const e = seasonEntry(player, refYear());
        // The offer sheet only deals in guaranteed *base* salary; a roster bonus that's already guaranteed is kept aside
        // (rbGtd) and added back to this season's guarantee when the offer is read.
        const rbGtd = e.rosterBonusGuaranteed ? e.rosterBonus || 0 : 0;
        current = { baseSalary: e.baseSalary, rosterBonus: e.rosterBonus, guaranteedSalary: Math.min(e.baseSalary, Math.max(0, e.guaranteedSalary - rbGtd)), proratedBonus: e.proratedBonus,
          rosterBonusDue: e.rosterBonusDue, rosterBonusGuaranteed: Boolean(e.rosterBonusGuaranteed), rbGtd };
      }
      bonusInput.value = "";
      render();
    },
    load(offer) {
      // An older extension offer lists only the new years: keep this season's row from his sheet in front of them.
      const kept = extension && !offer.includesCurrent && rows[0] ? [{ ...rows[0] }] : [];
      years = offer.years; voidYears = offer.voidYears || 0; signingBonus = offer.signingBonus || 0;
      if (years > maxYears()) years = maxYears();
      rows = Array.isArray(offer.yearsDetail) ? [...kept, ...offer.yearsDetail.map((r, i) => ({ ...r,
        // this season's already-guaranteed roster bonus was added on when the offer was read: take it back off here
        guaranteedSalary: Math.min(r.baseSalary, Math.max(0, r.guaranteedSalary - (extension && i === 0 && !kept.length ? current.rbGtd || 0 : 0))) }))]
        : contractSeasonBreakdown(offer, startYear()).map(({ baseSalary, rosterBonus, guaranteedSalary, rosterBonusDue }) => ({ baseSalary, rosterBonus, guaranteedSalary, rosterBonusDue }));
      bonusInput.value = signingBonus ? formatCurrency(signingBonus) : "";
      render();
    },
    setVmb(terms) {
      locked = false; vmb = { salary: terms.salary, capBase: terms.capBase, limit: terms.limit };
      years = 1; voidYears = 0;
      rows = [{ baseSalary: terms.salary, rosterBonus: rows[0]?.rosterBonus || 0, guaranteedSalary: Math.min(rows[0]?.guaranteedSalary || 0, terms.salary) }];
      render();
    },
    setMinimum(amount) {
      locked = true; vmb = null; years = 1; voidYears = 0; signingBonus = 0;
      rows = [{ baseSalary: amount, rosterBonus: 0, guaranteedSalary: 0 }];
      bonusInput.value = "";
      render();
    },
    unlock() { locked = false; vmb = null; render(); },
    isLocked: () => locked || Boolean(vmb),
    // The offer terms, or { error }.
    read() {
      const raw = [bonusInput, ...tbody.querySelectorAll("input")];
      const bad = raw.find((input) => parseMoneyText(input.value) === undefined);
      if (bad) { bad.focus(); return { error: "Enter amounts as dollars, like 12,500,000 or 12.5M." }; }
      const over = rows.findIndex((r) => r.guaranteedSalary > r.baseSalary);
      if (over !== -1) return { error: `${startYear() + over}: guaranteed salary can't be more than that year's base salary.` };
      const { total, gtd } = totals();
      // Extensions need money in the new years (their "new money" total can be small next to the old season).
      const newMoney = signingBonus + rows.slice(extra).reduce((s, r) => s + r.baseSalary + r.rosterBonus, 0);
      if (extension ? !newMoney : !total) return { error: extension ? "Enter a base salary (or signing bonus) for the extension years." : "Enter a base salary or signing bonus." };
      const data = getData();
      if (data && player) {
        for (let i = 0; i < rowCount(); i++) {
          const min = minimumForSeason(data, player, startYear() + i, refYear());
          if (min && rows[i].baseSalary < min.amount) {
            tbody.querySelector(`input[data-row="${i}"][data-field="baseSalary"]`)?.focus();
            return { error: `${startYear() + i}: base salary must be at least the ${formatCurrency(min.amount)} minimum for ${minimumTierLabel(min.tier)} of experience (${player.name} will have ${min.experience}).` };
          }
        }
      }
      const terms = { years, voidYears, signingBonus, startYear: startYear(), totalValue: total, guaranteed: gtd,
        yearsDetail: rows.map((r, i) => offerYearDetail({ ...r, guaranteedSalary: r.guaranteedSalary + (extension && i === 0 ? current.rbGtd || 0 : 0) })) };
      if (extension) { terms.includesCurrent = true; terms.currentProrated = current.proratedBonus; }
      return terms;
    },
    // The terms as typed so far, without checks or moving the cursor (for live previews such as bid points).
    peek() {
      const { total, gtd } = totals();
      return { years, voidYears, signingBonus, startYear: startYear(), totalValue: total, guaranteed: gtd, yearsDetail: rows.slice(0, rowCount()).map((r) => offerYearDetail({ ...r })) };
    },
    firstYearCapHit() {
      const { shares } = totals();
      return rows[0] ? (vmb ? vmb.capBase : rows[0].baseSalary) + (shares[0] || 0) + existingBonus(0) + rows[0].rosterBonus : 0;
    }
  };
}

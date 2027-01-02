// Shared Nothing But NFL front-office data model, cap math and trade logic.
// Loaded after teams.js on team.html, admin.html and admin-trades.html.
const firstSeason = 2026;
const seasonCount = 8;
const seasons = Array.from({ length: seasonCount }, (_, index) => firstSeason + index);
const deadCapSeasons = seasons; // every salary sheet has its own dead-cap table
const pendingTradeStatuses = ["awaiting-teams", "awaiting-admin", "approved", "rejected", "declined", "withdrawn"];

function emptySeasonData(position = "", rosterType = "") {
  return {
    position,
    rosterType,
    experience: null,
    baseSalary: 0,
    proratedBonus: 0,
    rosterBonus: 0,
    guaranteedSalary: 0,
    yearsRemaining: 0,
    tradePenalty: 0,
    tradeNetSavings: 0,
    releasePenalty: 0,
    releaseNetSavings: 0
  };
}

// When a roster bonus becomes guaranteed. Each year's bonus picks its own date within that league year.
const rosterBonusDeadlines = [
  { id: "league-year", label: "Start of league year", short: "League year" },
  { id: "june-1", label: "June 1st", short: "June 1" },
  // Week 1: only guaranteed if he makes the main roster when the preseason ends (cut before then, it's never owed).
  { id: "week-1", label: "Week 1 of regular season (if he makes the main roster after the preseason)", short: "Week 1 roster" }
];
const validRosterBonusDue = (v) => rosterBonusDeadlines.some(({ id }) => id === v);
const rosterBonusDueLabel = (v, short = false) => { const d = rosterBonusDeadlines.find(({ id }) => id === v); return d ? (short ? d.short : d.label) : ""; };
// The fields an offer keeps for each contract year (the deadline only when that year has a roster bonus).
function offerYearDetail({ baseSalary, rosterBonus, guaranteedSalary, rosterBonusDue }) {
  const y = { baseSalary, rosterBonus, guaranteedSalary };
  if (rosterBonus > 0) y.rosterBonusDue = validRosterBonusDue(rosterBonusDue) ? rosterBonusDue : rosterBonusDeadlines[0].id;
  return y;
}
const badOfferYear = (y) => !y || ["baseSalary", "rosterBonus", "guaranteedSalary"].some((k) => !isIntegerInRange(y[k], 0, 999999999)) ||
  (y.rosterBonusDue !== undefined && !validRosterBonusDue(y.rosterBonusDue));
// Has a roster bonus deadline passed for that season? Start of league year = March 1, June 1st = June 1, Week 1 = the
// league is in the regular season (see leaguePhase).
function rosterBonusDeadlinePassed(data, year, due, now = new Date()) {
  const current = currentLeagueYear(now);
  if (year < current) return true;
  if (year > current) return false;
  if (due === "june-1") return now >= new Date(year, 5, 1);
  // Week 1: once the league is in the regular season (League phase in Admin, or worked out from box scores), or once the
  // calendar has reached January–February of that league year.
  if (due === "week-1") return inRegularSeasonOrLater(data, now) || now.getFullYear() > year;
  return true; // start of league year
}
// Once a roster bonus's deadline passes it's added to that season's guaranteed salary (it can go past the base salary).
// The bonus stays in the roster bonus column too, since it still counts toward the cap hit. rosterBonusGuaranteed marks it
// done so it's only added once. Week 1 bonuses only guarantee for players on the main roster (not the practice squad).
// Returns the number of bonuses newly guaranteed.
function guaranteeDueRosterBonuses(data, now = new Date()) {
  let count = 0;
  for (const team of Object.values(data.teams || {})) {
    for (const player of team.roster || []) {
      for (const year of player.activeSeasons || []) {
        const e = player.seasons?.[year];
        if (!e || !(e.rosterBonus > 0) || !validRosterBonusDue(e.rosterBonusDue) || e.rosterBonusGuaranteed) continue;
        if (!rosterBonusDeadlinePassed(data, year, e.rosterBonusDue, now)) continue;
        if (e.rosterBonusDue === "week-1" && isPracticeSquad(e)) continue;
        e.guaranteedSalary = Math.min(999999999, (e.guaranteedSalary || 0) + e.rosterBonus);
        e.rosterBonusGuaranteed = true;
        count += 1;
      }
    }
  }
  return count;
}
// Copies a contract year's roster bonus (and its guarantee deadline) onto a salary-sheet season.
function setSeasonRosterBonus(season, rosterBonus, due) {
  season.rosterBonus = rosterBonus || 0;
  if (season.rosterBonus > 0 && validRosterBonusDue(due)) season.rosterBonusDue = due; else delete season.rosterBonusDue;
  if (season.rosterBonusGuaranteed && !season.rosterBonusDue) delete season.rosterBonusGuaranteed;
}

function seasonHasPlayerData(entry) {
  return Boolean(entry.position.trim() || entry.rosterType.trim() ||
    entry.baseSalary || entry.proratedBonus || entry.rosterBonus || entry.guaranteedSalary ||
    entry.yearsRemaining || entry.tradePenalty || entry.tradeNetSavings ||
    entry.releasePenalty || entry.releaseNetSavings);
}

function emptyOfficeData(selectedTeam = nflTeams[0].id) {
  return {
    schema: "nbf-front-office",
    version: 5,
    selectedTeam,
    leagueCaps: Object.fromEntries(seasons.map((year) => [year, null])),
    teams: Object.fromEntries(nflTeams.map(({ id }) => [id, {
      roster: [],
      deadCap: Object.fromEntries(seasons.map((year) => [year, []])),
      seasons: Object.fromEntries(seasons.map((year) => [year, { manualAdjustment: 0 }]))
    }])),
    picks: [],
    pendingTrades: [],
    contractPlayers: [],
    transactions: [],
    injuries: []
  };
}

function isIntegerInRange(value, min = 0, max = 999999999) {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}

function validateOfficeData(data) {
  if (!data || data.schema !== "nbf-front-office" || data.version !== 5 ||
      !data.leagueCaps || !data.teams || typeof data.teams !== "object" || !Array.isArray(data.picks) ||
      (data.selectedTeam !== undefined && !nflTeams.some(({ id }) => id === data.selectedTeam)) ||
      Object.keys(data.teams).length !== nflTeams.length || data.picks.length > 5000) return false;

  for (const year of seasons) {
    const cap = data.leagueCaps[year];
    if (cap !== null && !isIntegerInRange(cap)) return false;
  }

  const playerIds = new Set();
  for (const { id } of nflTeams) {
    const team = data.teams[id];
    if (!team || !Array.isArray(team.roster) || team.roster.length > 5000 || !team.seasons || !team.deadCap) return false;
    for (const year of seasons) {
      const adjustment = team.seasons[year]?.manualAdjustment;
      if (!Number.isSafeInteger(adjustment) || Math.abs(adjustment) > 999999999 ||
          !Array.isArray(team.deadCap[year]) || team.deadCap[year].length > 5000) return false;
      for (const record of team.deadCap[year]) {
        if (!record || typeof record.id !== "string" || !record.id ||
            typeof record.playerName !== "string" || !record.playerName.trim() || record.playerName.length > 70 ||
            (record.position !== undefined && (typeof record.position !== "string" || record.position.length > 8)) ||
            !["trade", "release", "import", "void"].includes(record.transaction) ||
            (record.voidFor !== undefined && typeof record.voidFor !== "string") ||
            !Number.isInteger(record.transactionYear) || !seasons.includes(record.transactionYear) ||
            !Number.isSafeInteger(record.amount) || record.amount < 0 ||
            typeof record.date !== "string" || !record.date) return false;
      }
    }
    for (const player of team.roster) {
      if (!player || typeof player.id !== "string" || !player.id || playerIds.has(player.id) ||
          typeof player.name !== "string" || !player.name.trim() || player.name.length > 70 ||
          !player.seasons || !Array.isArray(player.activeSeasons) || !player.activeSeasons.length ||
          player.activeSeasons.some((year) => !seasons.includes(year)) ||
          new Set(player.activeSeasons).size !== player.activeSeasons.length) return false;
      if (!validPlayerContractFields(player)) return false;
      playerIds.add(player.id);
      for (const year of seasons) {
        const entry = player.seasons[year];
        if (!entry || typeof entry.position !== "string" || entry.position.length > 8 ||
            typeof entry.rosterType !== "string" || entry.rosterType.length > 30 ||
            (entry.experience !== undefined && entry.experience !== null && !isIntegerInRange(entry.experience, 0, 40)) ||
            !isIntegerInRange(entry.baseSalary) || !isIntegerInRange(entry.proratedBonus) ||
            !isIntegerInRange(entry.rosterBonus) || !isIntegerInRange(entry.guaranteedSalary) ||
            !isIntegerInRange(entry.yearsRemaining, 0, 8) ||
            !isIntegerInRange(entry.tradePenalty) || !Number.isSafeInteger(entry.tradeNetSavings) ||
            Math.abs(entry.tradeNetSavings) > 999999999 || !isIntegerInRange(entry.releasePenalty) ||
            !Number.isSafeInteger(entry.releaseNetSavings) || Math.abs(entry.releaseNetSavings) > 999999999 ||
            (entry.vmbCapBase !== undefined && !isIntegerInRange(entry.vmbCapBase, 0, 999999999)) ||
            (entry.voidCapHit !== undefined && !isIntegerInRange(entry.voidCapHit, 0, 999999999)) ||
            (entry.rosterBonusDue !== undefined && !validRosterBonusDue(entry.rosterBonusDue)) ||
            (entry.rosterBonusGuaranteed !== undefined && typeof entry.rosterBonusGuaranteed !== "boolean") ||
            (entry.fifthYearOption !== undefined && typeof entry.fifthYearOption !== "boolean") ||
            (entry.psElevated !== undefined && typeof entry.psElevated !== "boolean") ||
            (entry.cel !== undefined && typeof entry.cel !== "boolean") ||
            (entry.reserveFuture !== undefined && typeof entry.reserveFuture !== "boolean") ||
            (entry.psWeekly !== undefined && !isIntegerInRange(entry.psWeekly, 0, 9999999)) ||
            (entry.psWeeks !== undefined && !isIntegerInRange(entry.psWeeks, 0, regularSeasonWeeks)) ||
            (entry.psEarned !== undefined && !isIntegerInRange(entry.psEarned, 0, 99999999)) ||
            (entry.joinedWeek !== undefined && !isIntegerInRange(entry.joinedWeek, 1, regularSeasonWeeks)) ||
            (entry.psProtectedUntil !== undefined && !isIntegerInRange(entry.psProtectedUntil, 1, 40))) return false;
      }
    }
  }

  const pickIds = new Set();
  for (const pick of data.picks) {
    if (!pick || typeof pick.id !== "string" || !pick.id || pickIds.has(pick.id) ||
        !Number.isInteger(pick.year) || pick.year < 2000 || pick.year > 2100 ||
        !Number.isInteger(pick.round) || pick.round < 1 || pick.round > 20 ||
        !nflTeams.some(({ id }) => id === pick.originalTeam) ||
        !nflTeams.some(({ id }) => id === pick.currentOwner) ||
        (pick.note !== undefined && (typeof pick.note !== "string" || pick.note.length > pickNoteMaxLength)) ||
        (pick.compensatory !== undefined && typeof pick.compensatory !== "boolean") ||
        !validPickCondition(pick.condition, true)) return false;
    pickIds.add(pick.id);
  }
  return validPendingTrades(data.pendingTrades) && validFreeAgents(data.freeAgents) &&
    validContractPlayers(data.contractPlayers) && validTransactions(data.transactions) && validStandings(data.standings) && validStats(data.stats) && validGames(data.games) && validInjuries(data.injuries) && validInjuryLog(data.injuryLog) && validKeyDates(data.keyDates) && validMembers(data.members) && validMedia(data.media) && validMediaTips(data.mediaTips) && validMediaDrafts(data.mediaDrafts) && validAwards(data.awards) && validChampionships(data.championships) && validSchedule(data.schedule) && validTradeBlock(data.tradeBlock) && validDepthCharts(data.depthCharts) && validTeamJerseys(data.teamJerseys) && validBeersVsRodney(data.beersVsRodney) && validStreamUpdates(data.streamUpdates) && validUpgradeLocks(data.upgradeLocks) && validFaOffers(data.faOffers) && validGameArchive(data.gameArchive) && validMinimumSalaries(data.minimumSalaries) && validVmbLimits(data.vmbBonusLimits) && validRestructureRequests(data.restructureRequests) && validPositionRequests(data.positionRequests) && validActivityChecks(data.activityChecks) && validRosterSizeIssues(data.rosterSizeIssues) && validArcadeScores(data.arcadeScores) && validCardPacks(data.cardPacks) && validCardMomentPhotos(data.cardMomentPhotos) && validDailyGames(data.dailyGames) && validDailyGameTotals(data.dailyGameTotals) && validFaBids(data.faBids) && validPromises(data.promises) && validFaBidSettings(data.faBidSettings) && validFaLotteries(data.faLotteries) && validRosterFloorIssues(data.rosterFloorIssues) && validFillRosterDone(data.fillRosterDone) && validExtensionOffers(data.extensionOffers) && validWaivers(data.waivers) && validPsOffers(data.psOffers) && validInsiderCustom(data) && validDraftHistory(data.draftHistory) && validDraftOrder(data.draftOrder) && validDraftPool(data.draftPool) && validDraftTrades(data.draftTrades) && validDraftCombine(data.draftCombine) && validYoutubeChannel(data.youtubeChannel) && validSpendingHistory(data.spendingHistory) && validSeasonRecords(data.seasonRecords) && validBetting(data) && validFutureBets(data.futureBets) && validParlays(data.parlays) && validAvailabilityReports(data.availabilityReports) && validLineups(data.lineups) && validDraftQueues(data.draftQueues) && validCareerSeasons(data.careerSeasons) && validImportedRecords(data.importedRecords) && validRatings(data.ratings) && (data.draftLive === undefined || data.draftLive === null || isIntegerInRange(data.draftLive, 1936, 2100)) && validPsWeeklySalaries(data.psWeeklySalaries) && validPlayoffSeeds(data.playoffSeeds) && validPotwOverrides(data.potwOverrides) && validTweets(data.tweets) && validTweetAccounts(data.tweetAccounts) && validCompPicks(data.compPicks) && validPpe(data.ppe) && validOwnerHistory(data.ownerHistory) && validPlayoffTeams(data.playoffTeams) && validPlayoffResults(data.playoffResults) && validAwardVotes(data.awardVotes) && validImportedFranchiseRecords(data.importedFranchiseRecords) && validAutoUpgradeDone(data.autoUpgradeDone) && validFranchiseLeaders(data.franchiseLeaders) &&
    [data.tradesClosed, data.extensionsClosed].every((v) => v === undefined || typeof v === "boolean") &&
    validTenders(data.tenders) && validFifthYearData(data) && validFifthYearDeadline(data.fifthYearDeadline) && validRfaTenderAmounts(data.rfaTenderAmounts) && validTagAmounts(data.tagAmounts) && validYearsStarted(data.leagueYearsStarted) && (data.leaguePhase === undefined || leaguePhases.some(([id]) => id === data.leaguePhase)) && (data.currentWeek === undefined || data.currentWeek === null || isIntegerInRange(data.currentWeek, 1, regularSeasonWeeks + 1));
}

function migrateLegacyData(data) {
  if (!data || data.schema !== "nbf-front-office" || data.version !== 1 || !data.teams ||
      !Array.isArray(data.picks) || Object.keys(data.teams).length !== nflTeams.length) {
    throw new Error("This file is not a valid front-office backup. No changes were made.");
  }

  const migrated = emptyOfficeData();
  migrated.picks = data.picks;
  const oldCaps = nflTeams.map(({ id }) => data.teams[id]?.salaryCap).filter((cap) => Number.isSafeInteger(cap));
  const sharedLegacyCap = oldCaps.length ? Math.max(...oldCaps) : null;
  migrated.leagueCaps[firstSeason] = sharedLegacyCap;

  for (const { id } of nflTeams) {
    const oldTeam = data.teams[id];
    if (!oldTeam || !Array.isArray(oldTeam.roster)) {
      throw new Error("This file is not a valid front-office backup. No changes were made.");
    }
    const team = migrated.teams[id];
    if (oldTeam.salaryCap !== null && Number.isSafeInteger(oldTeam.salaryCap)) {
      team.seasons[firstSeason].manualAdjustment = oldTeam.salaryCap - sharedLegacyCap;
    }
    team.roster = oldTeam.roster.map((oldPlayer) => {
      if (!oldPlayer || typeof oldPlayer.name !== "string" || typeof oldPlayer.position !== "string" ||
          !Number.isSafeInteger(oldPlayer.capHit) || !Number.isInteger(oldPlayer.years)) {
        throw new Error("This file is not a valid front-office backup. No changes were made.");
      }
      const player = {
        id: oldPlayer.id,
        name: oldPlayer.name,
        activeSeasons: [firstSeason],
        seasons: Object.fromEntries(seasons.map((year) => [year, emptySeasonData(oldPlayer.position, "Active")]))
      };
      player.seasons[firstSeason].baseSalary = oldPlayer.capHit;
      player.seasons[firstSeason].yearsRemaining = Math.max(0, Math.min(8, oldPlayer.years));
      return player;
    });
  }
  if (!validateOfficeData(migrated)) {
    throw new Error("This file is not a valid front-office backup. No changes were made.");
  }
  return migrated;
}

function migrateVersionThreeData(data) {
  if (!data || data.schema !== "nbf-front-office" || data.version !== 3 || !data.teams ||
      !Array.isArray(data.picks) || Object.keys(data.teams).length !== nflTeams.length) {
    throw new Error("This file is not a valid front-office backup. No changes were made.");
  }

  const migrated = {
    ...data,
    version: 4,
    teams: Object.fromEntries(nflTeams.map(({ id }) => {
      const oldTeam = data.teams[id];
      if (!oldTeam || !Array.isArray(oldTeam.roster)) {
        throw new Error("This file is not a valid front-office backup. No changes were made.");
      }
      return [id, {
        ...oldTeam,
        roster: oldTeam.roster.map((oldPlayer) => {
          if (!oldPlayer?.seasons) {
            throw new Error("This file is not a valid front-office backup. No changes were made.");
          }
          const activeSeasons = seasons.filter((year) => {
            const entry = oldPlayer.seasons[year];
            return entry && seasonHasPlayerData(entry);
          });
          return {
            ...oldPlayer,
            activeSeasons: activeSeasons.length ? activeSeasons : [firstSeason]
          };
        })
      }];
    }))
  };
  return migrateVersionFourData(migrated);
}

function migrateVersionFourData(data) {
  if (!data || data.schema !== "nbf-front-office" || data.version !== 4 || !data.teams ||
      !Array.isArray(data.picks) || Object.keys(data.teams).length !== nflTeams.length) {
    throw new Error("This file is not a valid front-office backup. No changes were made.");
  }
  const migrated = {
    ...data,
    version: 5,
    teams: Object.fromEntries(nflTeams.map(({ id }) => {
      const oldTeam = data.teams[id];
      if (!oldTeam || !Array.isArray(oldTeam.roster) || !oldTeam.seasons) {
        throw new Error("This file is not a valid front-office backup. No changes were made.");
      }
      return [id, {
        ...oldTeam,
        deadCap: Object.fromEntries(seasons.map((year) => [year, []]))
      }];
    }))
  };
  if (!validateOfficeData(migrated)) {
    throw new Error("This file is not a valid front-office backup. No changes were made.");
  }
  return migrated;
}

function migrateVersionTwoData(data) {
  if (!data || data.schema !== "nbf-front-office" || data.version !== 2 || !data.teams ||
      !Array.isArray(data.picks) || Object.keys(data.teams).length !== nflTeams.length) {
    throw new Error("This file is not a valid front-office backup. No changes were made.");
  }

  const migrated = emptyOfficeData();
  migrated.selectedTeam = data.selectedTeam;
  migrated.leagueCaps = data.leagueCaps;
  migrated.picks = data.picks;
  for (const { id } of nflTeams) {
    const oldTeam = data.teams[id];
    if (!oldTeam || !Array.isArray(oldTeam.roster) || !oldTeam.seasons) {
      throw new Error("This file is not a valid front-office backup. No changes were made.");
    }
    migrated.teams[id] = {
      roster: oldTeam.roster.map((oldPlayer) => {
        if (!oldPlayer || typeof oldPlayer.position !== "string" || typeof oldPlayer.rosterType !== "string" ||
            !oldPlayer.seasons) {
          throw new Error("This file is not a valid front-office backup. No changes were made.");
        }
        const player = {
          id: oldPlayer.id,
          name: oldPlayer.name,
          seasons: Object.fromEntries(seasons.map((year) => [year, {
            ...oldPlayer.seasons[year],
            position: oldPlayer.position,
            rosterType: oldPlayer.rosterType
          }]))
        };
        player.activeSeasons = seasons.filter((year) => seasonHasPlayerData(player.seasons[year]));
        if (!player.activeSeasons.length) player.activeSeasons = [firstSeason];
        return player;
      }),
      deadCap: Object.fromEntries(seasons.map((year) => [year, []])),
      seasons: Object.fromEntries(seasons.map((year) => [year, oldTeam.seasons[year]]))
    };
  }
  if (!validateOfficeData(migrated)) {
    throw new Error("This file is not a valid front-office backup. No changes were made.");
  }
  return migrated;
}

function seasonEntry(player, year) {
  return player.seasons[year];
}

function isPlayerOnSeason(player, year) {
  // Waiver-wire and free-agent entries carry no seasons: they aren't on anyone's roster.
  return Array.isArray(player?.activeSeasons) && player.activeSeasons.includes(year);
}

function currentLeagueYear(date = new Date()) {
  const year = date.getFullYear();
  return date.getMonth() >= 2 ? year : year - 1;
}

function isEarlyLeagueWindow(date = new Date()) {
  return date.getMonth() >= 2 && date.getMonth() <= 4;
}

function yearsRemainingFor(player, year) {
  return seasons.filter((season) =>
    season >= year && isPlayerOnSeason(player, season) && seasonEntry(player, season).baseSalary > 0
  ).length;
}

// ---- Cash paid (base salary already paid this season) ----
// Base salary is paid weekly over the 18 regular-season weeks. Weeks paid = regular-season weeks finished (the current
// week minus 1; none in the offseason/preseason, all 18 once the regular season is over), counted from the week he
// joined if he signed mid-season (entry.joinedWeek). Practice squad pay counts the weeks served (psWeekly × weeks).
// Cash paid stays with the player's contract, so a traded player brings it to his new team.
// Returns { cash, weeks, of } or null when nothing has been paid.
const fallbackOfficeData = () => { try { return typeof officeData !== "undefined" ? officeData : null; } catch { return null; } };
function regularSeasonWeeksPaid(data) {
  if (!data || !inRegularSeasonOrLater(data)) return 0;
  return Math.max(0, Math.min(regularSeasonWeeks, leagueCurrentWeek(data).week - 1));
}
function cashPaidFor(data, entry, year) {
  if (!data || !entry || year !== currentLeagueYear()) return null;
  const done = regularSeasonWeeksPaid(data);
  if (!done) return null;
  if (isPracticeSquad(entry) && entry.psWeeks !== undefined) {
    const served = Math.max(0, Math.min(entry.psWeeks, entry.psWeeks - psWeeksRemainingAfter(done)));
    return served ? { cash: (entry.psWeekly || 0) * served, weeks: served, of: entry.psWeeks } : null;
  }
  const joined = isIntegerInRange(entry.joinedWeek, 1, regularSeasonWeeks) ? entry.joinedWeek : 1;
  const of = regularSeasonWeeks - joined + 1;
  const weeks = Math.max(0, Math.min(of, done - joined + 1));
  if (!weeks || !(entry.baseSalary > 0)) return null;
  const upfront = Math.min(entry.psEarned || 0, entry.baseSalary); // practice squad pay earned before a promotion
  return { cash: upfront + Math.round(((entry.baseSalary - upfront) * weeks) / of), weeks, of };
}
const psWeeksRemainingAfter = (done) => Math.max(0, regularSeasonWeeks - done);
// Marks a season as starting mid-season (signed during the regular season), so cash paid counts from that week.
function stampJoinedWeek(data, entry) {
  if (!entry) return;
  const done = regularSeasonWeeksPaid(data);
  if (done >= 1 && done < regularSeasonWeeks) entry.joinedWeek = done + 1; else delete entry.joinedWeek;
}
// The salary that counts if he's released now: his guaranteed salary (including a roster bonus that's already
// guaranteed) plus the cash already paid on the part of his base salary that isn't guaranteed. Cash paid can never be
// more than that non-guaranteed part.
function releaseBaseFor(data, entry, year) {
  return (entry.guaranteedSalary || 0) + releaseCashFor(data, entry, year);
}
function releaseCashFor(data, entry, year) {
  const rb = entry.rosterBonusGuaranteed ? entry.rosterBonus || 0 : 0;
  const baseGtd = Math.max(0, (entry.guaranteedSalary || 0) - rb);
  const paid = cashPaidFor(data, entry, year)?.cash || 0;
  return Math.min(paid, Math.max(0, (entry.baseSalary || 0) - baseGtd));
}

// Base salary already paid this season that stays behind if he's traded (not practice squad pay, which is weekly).
function tradeCashPaid(data, entry, year) {
  if (!entry || isPracticeSquad(entry)) return 0;
  return Math.min(cashPaidFor(data, entry, year)?.cash || 0, entry.baseSalary || 0);
}
// His season after the weeks already paid: what's left of his base salary (and of its guarantee), counted from the
// next week. Used when he's traded or claimed mid-season.
function remainingSeasonAfterPaid(data, entry, year) {
  const cash = !isPracticeSquad(entry) ? cashPaidFor(data, entry, year) : null;
  const paid = Math.min(cash?.cash || 0, entry.baseSalary || 0);
  if (!paid) return null;
  const rbGtd = entry.rosterBonusGuaranteed ? entry.rosterBonus || 0 : 0;
  const baseGtd = Math.max(0, (entry.guaranteedSalary || 0) - rbGtd);
  const gtdPaid = Math.max(0, paid - Math.max(0, (entry.baseSalary || 0) - baseGtd));
  const joined = isIntegerInRange(entry.joinedWeek, 1, regularSeasonWeeks) ? entry.joinedWeek : 1;
  const through = Math.min(regularSeasonWeeks, joined + cash.weeks - 1);
  return { paid, weeks: cash.weeks, baseSalary: entry.baseSalary - paid, guaranteedSalary: Math.max(0, (entry.guaranteedSalary || 0) - gtdPaid),
    joinedWeek: through < regularSeasonWeeks ? through + 1 : undefined };
}

function calculatedPenaltiesFor(player, year, date = new Date(), data = fallbackOfficeData()) {
  if (year !== currentLeagueYear(date)) return null;
  const currentEntry = seasonEntry(player, year);
  const futureSeasons = seasons.filter((season) =>
    season > year && isPlayerOnSeason(player, season)
  );
  const includeFutureInCurrent = isEarlyLeagueWindow(date);
  // Traded mid-season: the base salary already paid for the weeks played stays with the team that trades him (dead
  // cap), and the team that gets him only takes on what's left of it (applyTradeAssets).
  const tradePaid = tradeCashPaid(data, currentEntry, year);
  return {
    tradeCashPaid: tradePaid,
    tradePenalty: currentEntry.proratedBonus + tradePaid + (includeFutureInCurrent
      ? futureSeasons.reduce((total, season) => total + seasonEntry(player, season).proratedBonus, 0)
      : 0),
    releasePenalty: currentEntry.proratedBonus + releaseBaseFor(data, currentEntry, year) + (includeFutureInCurrent
      ? futureSeasons.reduce((total, season) => {
        const entry = seasonEntry(player, season);
        return total + entry.proratedBonus + entry.guaranteedSalary;
      }, 0)
      : 0),
    futureTradeDeadCap: includeFutureInCurrent ? 0 : futureSeasons.reduce((total, season) =>
      total + seasonEntry(player, season).proratedBonus, 0),
    futureReleaseDeadCap: includeFutureInCurrent ? 0 : futureSeasons.reduce((total, season) => {
      const entry = seasonEntry(player, season);
      return total + entry.proratedBonus + entry.guaranteedSalary;
    }, 0),
    // The part of the release dead cap that goes away if he's waived and claimed: the guaranteed salary he hasn't been
    // paid yet (the claiming team takes that on). The base salary already paid for the weeks played and the prorated
    // bonus stay with the team that let him go.
    claimRelief: Math.max(0, releaseBaseFor(data, currentEntry, year) - (cashPaidFor(data, currentEntry, year)?.cash || 0)) + (includeFutureInCurrent ? futureSeasons.reduce((t, s) => t + seasonEntry(player, s).guaranteedSalary, 0) : 0),
    futureClaimRelief: includeFutureInCurrent ? 0 : futureSeasons.reduce((t, s) => t + seasonEntry(player, s).guaranteedSalary, 0)
  };
}

// Dead cap and net savings shown on a salary sheet for one season (always calculated, never typed in).
// - This league year: the live rules (calculatedPenaltiesFor: March 1 – May 31 everything accelerates, later only this
//   season's money counts now and the rest lands on next year's dead cap).
// - Any other season: as a March 1 – May 31 move in that league year (that season's and every later season's
//   prorated bonus, plus guaranteed salary for a release).
// Net savings = that season's cap hit minus the dead cap it would leave in that season.
function sheetPenaltiesFor(player, year, date = new Date(), data = fallbackOfficeData()) {
  const entry = seasonEntry(player, year);
  let tradePenalty, releasePenalty, rule;
  if (year === currentLeagueYear(date)) {
    ({ tradePenalty, releasePenalty } = calculatedPenaltiesFor(player, year, date, data));
    rule = isEarlyLeagueWindow(date) ? "current-early" : "current-late";
  } else {
    const remaining = seasons.filter((season) => season === year || (season > year && isPlayerOnSeason(player, season)));
    tradePenalty = remaining.reduce((total, season) => total + seasonEntry(player, season).proratedBonus, 0);
    releasePenalty = remaining.reduce((total, season) => total + seasonEntry(player, season).proratedBonus + seasonEntry(player, season).guaranteedSalary, 0);
    rule = "projected";
  }
  const capHit = capHitFor(entry);
  return { rule, tradePenalty, releasePenalty, tradeNetSavings: capHit - tradePenalty, releaseNetSavings: capHit - releasePenalty };
}

function formatCurrency(value) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0
  }).format(value);
}

function formatSignedCurrency(value) {
  if (value === 0) return formatCurrency(0);
  return value > 0 ? `+${formatCurrency(value)}` : formatCurrency(value);
}

// Cap hit for one season. A Veteran Minimum Benefit season (vmbCapBase set) counts the 2-year minimum instead of the base salary paid.
function capHitFor(entry) {
  // Void years: the first one carries all of his void-year bonus (what it'd be as dead cap); the rest carry $0.
  if (Number.isSafeInteger(entry.voidCapHit)) return entry.voidCapHit;
  const base = Number.isSafeInteger(entry.vmbCapBase) ? entry.vmbCapBase : entry.baseSalary;
  return base + entry.proratedBonus + entry.rosterBonus;
}
const isVmbSeason = (entry) => Number.isSafeInteger(entry?.vmbCapBase);
// A first-round rookie's 5th-year option season (often all $0 until it's exercised).
const isFifthYearOption = (entry) => entry?.fifthYearOption === true;
// A void year: a season on the salary sheet whose roster type says "Void Year" (or "Void"). It holds only that year's
// share of the signing bonus; it isn't a contract year (no roster spot, doesn't stop him expiring or being extended).
const isVoidSeason = (entry) => /\bvoid\b/i.test(entry?.rosterType || "");
const isContractSeason = (player, year) => isPlayerOnSeason(player, year) && !isVoidSeason(seasonEntry(player, year));

// ---- Practice squad ----
// A season is on the practice squad when its roster type says so ("Practice Squad", "PS", "P-Squad").
// Practice squad cap hits still count against the cap (as in the NFL); they're kept apart from the 53-man roster
// counts and off the depth chart unless elevated for game day (psElevated on that season).
const activeRosterLimit = 53;
const offseasonRosterLimit = 90;
// The active roster limit for a league year: 53 during the regular season (and after), 90 in the offseason before
// Week 1. Future league years are offseason; past ones were played at 53.
function activeRosterLimitFor(data, year = currentLeagueYear()) {
  const current = currentLeagueYear();
  if (year > current) return offseasonRosterLimit;
  if (year < current) return activeRosterLimit;
  try { return inRegularSeasonOrLater(data) ? activeRosterLimit : offseasonRosterLimit; } catch { return activeRosterLimit; }
}
// { count, limit, under } when the team's active roster is the wrong size right now, else null: over the limit (53 in
// season, 90 in the offseason), or under 53 during the season (teams must field a full 53-man roster).
function rosterOverLimit(data, teamId, year = currentLeagueYear()) {
  if (!data?.teams?.[teamId] || teamId === freeAgentTeamId) return null;
  const limit = activeRosterLimitFor(data, year);
  const count = rosterCounts(teamId, year, data).active;
  if (count > limit) return { count, limit, under: false };
  if (limit === activeRosterLimit && year === currentLeagueYear() && count < limit) return { count, limit, under: true };
  return null;
}
// When each team's active roster went off the required size: data.rosterSizeIssues = { [teamId]: { since, under, count } }.
// Updated on every save (writeStoredOffice): a team that goes over or under gets the time it happened; a team that's
// back to the right size is removed. Teams get 48 hours to fix it (rosterFixHours); after that the commissioner's
// Discord channel hears about it.
const rosterFixHours = 48;
function validRosterSizeIssues(v) {
  if (v === undefined) return true;
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  return Object.entries(v).every(([id, r]) => nflTeams.some((t) => t.id === id) && r && typeof r.since === "string" && r.since.length <= 40 &&
    typeof r.under === "boolean" && isIntegerInRange(r.count, 0, 300));
}
// Same 48-hour clock for the roster minimums (not enough healthy players at a position group, rosterFloorShortfalls):
// data.rosterFloorIssues = { [teamId]: { since } }, from when the team first went short until it's back above them.
function validRosterFloorIssues(v) {
  if (v === undefined) return true;
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  return Object.entries(v).every(([id, r]) => nflTeams.some((t) => t.id === id) && r && typeof r.since === "string" && r.since.length <= 40);
}
const rosterFloorNotice = "The player Madden signs to fill the minimum requirement will be signed to your team once the timer expires.";
function rosterFloorDeadline(data, teamId) {
  const r = data?.rosterFloorIssues?.[teamId];
  if (!r || !inRegularSeasonOrLater(data) || !rosterFloorShortfalls(data, teamId).length) return null;
  const deadline = new Date(Date.parse(r.since) + rosterFixHours * 36e5);
  return { since: r.since, deadline: deadline.toISOString(), overdue: deadline.getTime() < Date.now() };
}
function syncRosterSizeIssues(data) {
  const floor = data.rosterFloorIssues && typeof data.rosterFloorIssues === "object" ? data.rosterFloorIssues : {};
  const inSeason = inRegularSeasonOrLater(data);
  for (const { id } of nflTeams) {
    if (id === freeAgentTeamId || !data.teams?.[id]) continue;
    const short = inSeason ? rosterFloorShortfalls(data, id) : [];
    if (!short.length) delete floor[id];
    else if (!floor[id]) floor[id] = { since: new Date().toISOString() };
  }
  data.rosterFloorIssues = floor;
  const issues = data.rosterSizeIssues && typeof data.rosterSizeIssues === "object" ? data.rosterSizeIssues : {};
  const now = new Date().toISOString();
  for (const { id } of nflTeams) {
    if (id === freeAgentTeamId || !data.teams?.[id]) continue;
    const o = rosterOverLimit(data, id);
    if (!o) { delete issues[id]; continue; }
    if (!issues[id] || issues[id].under !== o.under) issues[id] = { since: now, under: o.under, count: o.count };
    else issues[id].count = o.count;
  }
  data.rosterSizeIssues = issues;
}
// { since, deadline, overdue } for a team that's off the required roster size, else null.
function rosterFixDeadline(data, teamId) {
  const r = data?.rosterSizeIssues?.[teamId];
  if (!r || !rosterOverLimit(data, teamId)) return null;
  const deadline = new Date(Date.parse(r.since) + rosterFixHours * 36e5);
  return { since: r.since, deadline: deadline.toISOString(), overdue: deadline.getTime() < Date.now() };
}
// ---- Fill Roster (Admin › Stream Updates › Fill Roster) ----
// Teams that missed a 48-hour roster deadline: still short of the position minimums (the player Madden adds gets signed
// to them), still under the 53-man roster in season, or still over the active roster limit (53 in season, 90 in the
// offseason), so players get cut. Worked out live; marking one done keeps a copy here:
// data.fillRosterDone = [{ id, teamId, kind: "floor" | "under" | "over", since, deadline, details: [text], doneAt, by? }].
function validFillRosterDone(list) {
  if (list === undefined) return true;
  if (!Array.isArray(list) || list.length > 500) return false;
  const ids = new Set();
  return list.every((r) => {
    const ok = r && typeof r.id === "string" && r.id.length <= 120 && !ids.has(r.id) && nflTeams.some((t) => t.id === r.teamId) && ["floor", "under", "over"].includes(r.kind) &&
      typeof r.since === "string" && r.since.length <= 40 && typeof r.deadline === "string" && r.deadline.length <= 40 && typeof r.doneAt === "string" && r.doneAt.length <= 40 &&
      Array.isArray(r.details) && r.details.length <= 30 && r.details.every((d) => typeof d === "string" && d.length <= 300) && (r.by === undefined || (typeof r.by === "string" && r.by.length <= 70));
    ids.add(r?.id);
    return ok;
  });
}
// The overdue teams right now: [{ id, teamId, kind, since, deadline, details, done (record or null) }].
function fillRosterItems(data) {
  const out = [];
  const done = new Map((data.fillRosterDone || []).map((r) => [r.id, r]));
  for (const { id } of nflTeams) {
    if (id === freeAgentTeamId || !data.teams?.[id]) continue;
    let floor = null, size = null, short = [], over = null;
    try { floor = rosterFloorDeadline(data, id); short = floor ? rosterFloorShortfalls(data, id) : []; } catch { floor = null; }
    try { size = rosterFixDeadline(data, id); over = size ? rosterOverLimit(data, id) : null; } catch { size = null; }
    if (floor?.overdue && short.length) {
      const key = `floor-${id}-${floor.since}`;
      out.push({ id: key, teamId: id, kind: "floor", since: floor.since, deadline: floor.deadline, details: short.map(rosterFloorText), done: done.get(key) || null });
    }
    if (size?.overdue && over?.under) {
      const key = `under-${id}-${size.since}`;
      out.push({ id: key, teamId: id, kind: "under", since: size.since, deadline: size.deadline, details: [`${over.count} active players, needs ${over.limit}`], done: done.get(key) || null });
    }
    if (size?.overdue && over && !over.under) {
      const key = `over-${id}-${size.since}`;
      out.push({ id: key, teamId: id, kind: "over", since: size.since, deadline: size.deadline, limit: over.limit,
        details: [`${over.count} active players, limit ${over.limit}: ${over.count - over.limit} to cut`], done: done.get(key) || null });
    }
  }
  return out;
}
function markFillRosterDone(data, item, by = "", now = new Date()) {
  const list = (data.fillRosterDone || []).filter((r) => r.id !== item.id);
  list.push({ id: item.id, teamId: item.teamId, kind: item.kind, since: item.since, deadline: item.deadline, details: item.details.map((d) => String(d).slice(0, 300)).slice(0, 30),
    doneAt: now.toISOString(), ...(by ? { by: String(by).slice(0, 70) } : {}) });
  data.fillRosterDone = list.slice(-500);
}
const unmarkFillRosterDone = (data, id) => { data.fillRosterDone = (data.fillRosterDone || []).filter((r) => r.id !== id); };
const rosterDeadlineText = (iso) => new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const rosterOverText = (o) => o.under
  ? `Your active roster has ${o.count} players, under the required ${o.limit}. Teams must field a full ${o.limit}-man roster during the season: sign, trade for or bring back players to get to ${o.limit} or action will be taken.`
  : `Your active roster has ${o.count} players, over the ${o.limit}-man limit${o.limit === activeRosterLimit ? " during the season" : ""}. You must get back down to ${o.limit} (release, trade, or move players to the practice squad or IR) or action will be taken.`;
const practiceSquadLimit = 16; // 17 with an International Player Pathway exemption
const practiceSquadRosterType = "Practice Squad";
const isPracticeSquad = (entry) => /practice|^\s*p[\s.-]*s(?:quad)?\b/i.test(entry?.rosterType || "");
const isPsElevated = (entry) => isPracticeSquad(entry) && entry?.psElevated === true;
// ---- Commissioner's Exempt List (CEL) ----
// A league exception for a player with 0 years of experience: he stays on the team and his contract (and cap hit)
// stays, but he doesn't count toward the 53-man active roster. Once placed he can't be taken off; it ends on its own at
// the start of the next league year, because the flag lives on that one season (entry.cel). Up to 5 per team.
const celLimit = 5;
const isOnCel = (entry) => entry?.cel === true && !isPracticeSquad(entry);
// Why a player can't go on the CEL for a season ("" when he can).
function celProblem(data, teamId, player, year) {
  if (!isPlayerOnSeason(player, year)) return `Not on the ${year} sheet.`;
  const entry = seasonEntry(player, year);
  if (isOnCel(entry)) return "Already on the CEL.";
  if (isPracticeSquad(entry)) return "Practice squad players can't go on the CEL.";
  const exp = projectedExperience(player, year);
  if (exp === null) return "His years of experience aren't set (Player Contracts).";
  if (exp !== 0) return `Only players with 0 years of experience (he has ${exp}).`;
  const used = rosterCounts(teamId, year, data).cel;
  if (used >= celLimit) return `All ${celLimit} CEL spots are used.`;
  return "";
}
function placeOnCel(data, teamId, player, year) {
  const problem = celProblem(data, teamId, player, year);
  if (problem) return { error: problem };
  const entry = seasonEntry(player, year);
  entry.cel = true;
  const { cel } = rosterCounts(teamId, year, data);
  logTransaction(data, { type: "other", teams: [teamId], player: player.name, auto: true,
    details: `${player.name}${entry.position ? ` (${entry.position})` : ""} placed on the Commissioner's Exempt List for ${year}. He stays under contract but doesn't count toward the active roster (${cel} of ${celLimit} CEL spots used).` });
  return { ok: true, cel };
}

// Commissioner only: takes a player off the CEL (teams can't). He counts toward the active roster again.
function removeFromCel(data, teamId, player, year) {
  if (!isPlayerOnSeason(player, year) || !isOnCel(seasonEntry(player, year))) return { error: `${player.name} isn't on the ${year} CEL.` };
  const entry = seasonEntry(player, year);
  delete entry.cel;
  logTransaction(data, { type: "other", teams: [teamId], player: player.name, auto: true,
    details: `${player.name}${entry.position ? ` (${entry.position})` : ""} removed from the Commissioner's Exempt List by the commissioner for ${year}. He counts toward the active roster again.` });
  return { ok: true };
}
// Every CEL player for a season: [{ teamId, player, entry }].
function celPlayers(data, year) {
  return nflTeams.flatMap(({ id }) => (data.teams[id]?.roster || [])
    .filter((p) => isPlayerOnSeason(p, year) && isOnCel(seasonEntry(p, year)))
    .map((player) => ({ teamId: id, player, entry: seasonEntry(player, year) })));
}

// { active, practiceSquad, elevated, cel, ir } for one team and season. CEL and in-season IR players aren't in "active".
// Injured Reserve: during the season (regular season and playoffs of the current league year), a player marked IR on the
// Injury Report doesn't count toward the 53-man active roster until he comes off IR. irExempt(data, year) says whether
// that applies to a season; isOnIrNow checks one player (pass the result of irExempt to skip working it out again).
function irExempt(data, year) {
  return year === currentLeagueYear() && inRegularSeasonOrLater(data);
}
function isOnIrNow(data, player, teamId, year, exempt = irExempt(data, year)) {
  return Boolean(exempt && injuryForPlayer(data, player, teamId)?.ir);
}

function rosterCounts(teamId, year, data = officeData) {
  const counts = { active: 0, practiceSquad: 0, elevated: 0, cel: 0, ir: 0 };
  const exempt = irExempt(data, year);
  for (const player of data.teams[teamId]?.roster || []) {
    if (!isContractSeason(player, year)) continue;
    const entry = seasonEntry(player, year);
    if (isPracticeSquad(entry)) { counts.practiceSquad += 1; if (isPsElevated(entry)) counts.elevated += 1; }
    else if (isOnCel(entry)) counts.cel += 1;
    else if (isOnIrNow(data, player, teamId, year, exempt)) counts.ir += 1;
    else counts.active += 1;
  }
  return counts;
}
const vmbRosterTypePattern = /\(?\s*\b(vmb|vet\s*ben|veteran minimum( benefit)?)\b\s*\)?/ig;
const fifthYearRosterTypePattern = /\(?\s*\b(5\s*yo|5th[\s-]*year( option)?|fifth[\s-]*year( option)?)\b\s*\)?/ig;

function seasonCapFigures(teamId, year, data = officeData) {
  const team = data.teams[teamId];
  const payroll = team.roster.reduce((sum, player) =>
    sum + (isPlayerOnSeason(player, year) ? capHitFor(seasonEntry(player, year)) : 0), 0);
  const deadCap = team.deadCap[year].reduce((sum, record) => sum + record.amount, 0);
  const previous = year > firstSeason ? seasonCapFigures(teamId, year - 1, data) : null;
  const rollover = previous?.remaining ?? 0;
  const baseCap = data.leagueCaps[year];
  const totalCap = baseCap === null ? null : baseCap + rollover + team.seasons[year].manualAdjustment;
  // Top 51 (the NFL's offseason rule): only the 51 largest cap hits count, practice squad aside.
  const hits = team.roster.filter((player) => isContractSeason(player, year) && !isPracticeSquad(seasonEntry(player, year)))
    .map((player) => capHitFor(seasonEntry(player, year))).sort((a, b) => b - a);
  // Void-year bonus counts like dead money, outside the 51.
  const voidCap = team.roster.filter((player) => isPlayerOnSeason(player, year) && isVoidSeason(seasonEntry(player, year)))
    .reduce((sum, player) => sum + capHitFor(seasonEntry(player, year)), 0);
  const top51 = hits.slice(0, 51).reduce((sum, hit) => sum + hit, 0) + voidCap;
  return {
    payroll,
    top51,
    top51Count: Math.min(51, hits.length),
    top51Remaining: totalCap === null ? null : totalCap - top51 - deadCap,
    deadCap,
    baseCap,
    rollover,
    totalCap,
    remaining: totalCap === null ? null : totalCap - payroll - deadCap
  };
}

function loadOfficeData(data) {
  if (data?.version === 1) return migrateLegacyData(data);
  if (data?.version === 2) return migrateVersionTwoData(data);
  if (data?.version === 3) return migrateVersionThreeData(data);
  if (data?.version === 4) return migrateVersionFourData(data);
  if (!validateOfficeData(data)) {
    throw new Error("The saved front-office data is invalid. Import a valid backup or reset local data to start fresh.");
  }
  return data;
}

function validPendingTrades(trades) {
  if (trades === undefined) return true;
  if (!Array.isArray(trades) || trades.length > 2000) return false;
  const teamIds = new Set(nflTeams.map(({ id }) => id));
  const tradeIds = new Set();
  for (const trade of trades) {
    if (!trade || typeof trade.id !== "string" || !trade.id || tradeIds.has(trade.id) ||
        !pendingTradeStatuses.includes(trade.status) || !teamIds.has(trade.proposedBy) ||
        !Array.isArray(trade.participants) || trade.participants.length < 2 || trade.participants.length > 3 ||
        trade.participants.some((id) => !teamIds.has(id)) ||
        new Set(trade.participants).size !== trade.participants.length ||
        !trade.participants.includes(trade.proposedBy) ||
        !Array.isArray(trade.acceptedBy) || trade.acceptedBy.some((id) => !trade.participants.includes(id)) ||
        !Array.isArray(trade.lines) || !trade.lines.length || trade.lines.length > 100 ||
        typeof trade.createdAt !== "string" ||
        (trade.resolvedAt !== undefined && typeof trade.resolvedAt !== "string") ||
        (trade.note !== undefined && (typeof trade.note !== "string" || trade.note.length > 300)) ||
        (trade.pickMoves !== undefined && (!Array.isArray(trade.pickMoves) || trade.pickMoves.some((move) => typeof move !== "string")))) return false;
    for (const line of trade.lines) {
      if (!line || !trade.participants.includes(line.fromTeamId) || !trade.participants.includes(line.destinationId) ||
          line.fromTeamId === line.destinationId || typeof line.assetKey !== "string" ||
          !/^(player|pick):.+/.test(line.assetKey) ||
          (line.condition !== undefined && (!line.assetKey.startsWith("pick:") || !validPickCondition(line.condition)))) return false;
    }
    tradeIds.add(trade.id);
  }
  return true;
}

function loadStoredOfficeData(raw) {
  const data = loadOfficeData(raw);
  if (!Array.isArray(data.pendingTrades)) data.pendingTrades = [];
  if (!Array.isArray(data.contractPlayers)) data.contractPlayers = [];
  // Older saves kept free agents in their own list; they are now directory players on team "FA".
  if (Array.isArray(data.freeAgents)) {
    data.contractPlayers.push(...data.freeAgents.map((player) => ({ ...player, team: freeAgentTeamId })));
    delete data.freeAgents;
  }
  moveExperienceToPlayers(data);
  if (!Array.isArray(data.transactions)) data.transactions = transactionsFromTradeHistory(data);
  upgradeTradeLogEntries(data);
  upgradeInjuries(data);
  guaranteeDueRosterBonuses(data);
  upgradeVoidDeadCap(data);
  accelerateDueVoidYears(data);
  syncAllVoidCapHits(data);
  try { evaluateConditionalPicks(data); } catch { /* never block loading the league */ }
  upgradeAwards(data);
  moveSuperBowlAwards(data);
  mergeDirectoryIntoRosters(data);
  // Once: the league drafts already entered set the draft round and pick on those players' bios.
  if ((data.draftProfilesSynced || 0) < 1) {
    try { syncDraftProfiles(data); data.draftProfilesSynced = 1; } catch { /* never block loading the league */ }
  }
  return data;
}

function newRecordId(prefix) {
  return globalThis.crypto?.randomUUID?.() || `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function teamName(teamId) {
  return nflTeams.find(({ id }) => id === teamId)?.name || teamId;
}

function tradeAssetLabel(data, assetKey, teamId, year) {
  const [kind, id] = assetKey.split(":");
  if (kind === "player") {
    const player = data.teams[teamId].roster.find((item) => item.id === id);
    if (!player || !isPlayerOnSeason(player, year)) return null;
    const entry = seasonEntry(player, year);
    return `Player · ${player.name} (${entry.position || "—"}) · ${formatCurrency(capHitFor(entry))}${psProtectionBlock(data, player, year) ? " · locked (signed off a practice squad)" : ""}`;
  }
  if (kind === "pick") {
    const pick = data.picks.find((item) => item.id === id);
    if (!pick || pick.currentOwner !== teamId || pickUsedInDraft(data, pick)) return null;
    const slot = draftSlotForPick(data, pick);
    return `Pick · ${pick.year} Round ${pickRoundLabel(pick)}${slot ? ` (No. ${slot.pick})` : ""} · ${pick.originalTeam}${pick.condition?.status === "pending" ? " · conditional" : ""}${pick.note ? ` (${pick.note})` : ""}${spendingLockedPicks(data).has(pick.id) ? " · locked (spending floor)" : capLockedPicks(data).has(pick.id) ? " · locked (salary cap)" : ""}`;
  }
  return null;
}

// Cap-space impact of a trade for each participant in the given league year.
// Prorated bonuses stay with the sending team as dead cap, so the receiving
// team only takes on the remaining (non-prorated) cap hit.
function calculateTradeImpacts(data, lines, participants, year = currentLeagueYear()) {
  const impacts = Object.fromEntries(participants.map((teamId) => [teamId, {
    incoming: 0,
    outgoing: 0,
    deadCap: 0,
    net: 0,
    remaining: seasonCapFigures(teamId, year, data).remaining
  }]));
  for (const line of lines) {
    if (!line.assetKey || !impacts[line.fromTeamId] || !impacts[line.destinationId]) continue;
    const [kind, id] = line.assetKey.split(":");
    if (kind !== "player") continue;
    const player = data.teams[line.fromTeamId].roster.find((item) => item.id === id);
    if (!player || !isPlayerOnSeason(player, year)) continue;
    const entry = seasonEntry(player, year);
    const capHit = capHitFor(entry);
    const pens = calculatedPenaltiesFor(player, year, new Date(), data);
    const penalty = pens?.tradePenalty || 0;
    impacts[line.fromTeamId].outgoing += capHit;
    impacts[line.fromTeamId].deadCap += penalty;
    impacts[line.destinationId].incoming += capHit - entry.proratedBonus - (pens?.tradeCashPaid || 0);
  }
  for (const impact of Object.values(impacts)) {
    impact.net = impact.outgoing - impact.deadCap - impact.incoming;
  }
  return impacts;
}

// Checks that every asset in a trade is still owned by its sending team.
// Returns { assets } on success or { error } describing the first problem.
function validateTradeAssets(data, lines, participants, year = currentLeagueYear()) {
  if (participants.length < 2 || participants.length > 3 || !lines.length || lines.length > 100) {
    return { error: "A trade needs one or two partner teams and between 1 and 100 assets." };
  }
  const seenAssets = new Set();
  const assets = [];
  const incomingPlayers = Object.fromEntries(participants.map((id) => [id, 0]));
  const deadCapAdds = Object.fromEntries(participants.map((id) => [id, { current: 0, next: 0 }]));
  for (const line of lines) {
    if (!line.assetKey || !participants.includes(line.fromTeamId) ||
        !participants.includes(line.destinationId) || line.fromTeamId === line.destinationId) {
      return { error: "Each trade item needs a valid asset and a different destination team." };
    }
    const key = `${line.fromTeamId}:${line.assetKey}`;
    if (seenAssets.has(key)) return { error: "An asset can only be included once in a trade." };
    seenAssets.add(key);
    const [kind, id] = line.assetKey.split(":");
    if (kind === "player") {
      const player = data.teams[line.fromTeamId].roster.find((item) => item.id === id);
      if (!player || !isPlayerOnSeason(player, year)) {
        return { error: `A player sent by ${teamName(line.fromTeamId)} is no longer on its ${year} salary sheet.` };
      }
      if (psProtectionBlock(data, player, year)) {
        return { error: `${player.name} was signed off another team's practice squad, so he has to stay on the ${teamName(line.fromTeamId)} roster for 3 weeks. He can be traded starting Week ${seasonEntry(player, year).psProtectedUntil}.` };
      }
      const penalties = calculatedPenaltiesFor(player, year, new Date(), data);
      if (!penalties) return { error: `Could not calculate trade dead cap for ${player.name}.` };
      incomingPlayers[line.destinationId] += 1;
      deadCapAdds[line.fromTeamId].current += 1;
      if (penalties.futureTradeDeadCap > 0 && deadCapSeasons.includes(year + 1)) deadCapAdds[line.fromTeamId].next += 1;
      assets.push({ ...line, kind, id, player, penalties });
    } else if (kind === "pick") {
      const pick = data.picks.find((item) => item.id === id && item.currentOwner === line.fromTeamId);
      if (!pick) return { error: `A draft pick sent by ${teamName(line.fromTeamId)} is no longer owned by that team.` };
      if (pickUsedInDraft(data, pick)) return { error: `${teamName(line.fromTeamId)} already used that ${pick.year} pick in the draft.` };
      const spendingLock = spendingLockedPicks(data).get(pick.id) || capLockedPicks(data).get(pick.id);
      if (spendingLock) return { error: `${teamName(line.fromTeamId)}'s ${pick.year} ${ordinalRound(pick.round)}-round pick can't be traded right now. ${spendingLock}` };
      if (line.condition !== undefined && !validPickCondition(line.condition)) return { error: `The condition on ${teamName(line.fromTeamId)}'s ${pick.year} pick is incomplete.` };
      if (line.condition && pick.condition?.status === "pending") return { error: `${teamName(line.fromTeamId)}'s ${pick.year} pick already has a condition that hasn't been decided, so it can't get another one.` };
      assets.push({ ...line, kind, id, pick });
    } else {
      return { error: "A selected trade asset is invalid." };
    }
  }
  if (participants.some((id) => data.teams[id].roster.length + incomingPlayers[id] > 5000)) {
    return { error: "This trade would exceed a team's 5,000-player roster limit." };
  }
  if (participants.some((id) =>
    data.teams[id].deadCap[year].length + deadCapAdds[id].current > 5000 ||
    (seasons.includes(year + 1) && data.teams[id].deadCap[year + 1].length + deadCapAdds[id].next > 5000)
  )) {
    return { error: "This trade would exceed a team's 5,000-entry dead-cap limit." };
  }
  return { assets };
}

// Moves players and picks between teams. The sending team keeps all remaining
// prorated bonus money as dead cap (Mar 1–May 31: all of it this year;
// Jun 1–Feb 28: this year's portion now, future portions on next year's ledger).
function applyTradeAssets(data, assets, year = currentLeagueYear()) {
  const date = new Date().toISOString();
  // What each team gets in this trade, for the draft ticker's TRADE header (worked out before anything moves).
  const gets = {};
  for (const asset of assets) {
    let label;
    if (asset.kind === "pick") {
      const slot = draftSlotForPick(data, asset.pick);
      label = `${asset.pick.year} Rd ${pickRoundLabel(asset.pick)}${slot ? ` · No. ${slot.pick}` : ""}${asset.pick.originalTeam !== asset.fromTeamId ? ` (${asset.pick.originalTeam})` : ""}`;
    } else {
      const position = seasonEntry(asset.player, year)?.position;
      label = `${asset.player.name}${position ? `, ${position}` : ""}`;
    }
    (gets[asset.destinationId] = gets[asset.destinationId] || []).push(label.slice(0, 60));
  }
  for (const asset of assets) {
    const sourceTeam = data.teams[asset.fromTeamId];
    const destinationTeam = data.teams[asset.destinationId];
    if (asset.kind === "pick") {
      // If this pick is in a draft order that's been set (e.g. a trade during the draft), move it there too.
      const slot = (data.draftOrder || []).find((d) => d.pickId === asset.pick.id) ||
        (data.draftOrder || []).find((d) => !d.pickId && d.year === asset.pick.year && d.round === asset.pick.round &&
        (d.fromTeam || d.teamId) === asset.pick.originalTeam && Boolean(d.compensatory) === Boolean(asset.pick.compensatory));
      if (slot && slot.teamId !== asset.destinationId) tradeDraftOrderPick(data, slot.year, slot.pick, asset.destinationId, gets);
      asset.pick.currentOwner = asset.destinationId;
      asset.pick.note = withTradeNote(asset.pick.note, asset.fromTeamId);
      if (asset.condition) asset.pick.condition = { ...asset.condition, fromTeam: asset.fromTeamId, status: "pending" };
      continue;
    }
    sourceTeam.roster = sourceTeam.roster.filter(({ id }) => id !== asset.id);
    const position = seasonEntry(asset.player, year).position;
    // Mid-season: the new team takes on only what's left of this season's base salary (the paid part is in the trade
    // penalty, so it's dead cap for the team that traded him).
    if (isPlayerOnSeason(asset.player, year) && (asset.penalties.tradeCashPaid || 0) > 0) {
      const cur = asset.player.seasons[year];
      const left = remainingSeasonAfterPaid(data, cur, year);
      if (left) {
        cur.baseSalary = left.baseSalary;
        cur.guaranteedSalary = left.guaranteedSalary;
        if (left.joinedWeek) cur.joinedWeek = left.joinedWeek; else delete cur.joinedWeek;
        delete cur.psEarned;
      }
    }
    for (const season of seasons) {
      if (season >= year && isPlayerOnSeason(asset.player, season)) {
        asset.player.seasons[season].proratedBonus = 0;
      }
    }
    destinationTeam.roster.push(asset.player);
    const record = (amount) => ({
      id: newRecordId("dead-cap"),
      playerName: asset.player.name,
      position,
      transaction: "trade",
      transactionYear: year,
      amount,
      date
    });
    sourceTeam.deadCap[year].push(record(asset.penalties.tradePenalty));
    accelerateVoidDeadCap(sourceTeam, asset.player, year);
    if (asset.penalties.futureTradeDeadCap > 0 && deadCapSeasons.includes(year + 1)) {
      sourceTeam.deadCap[year + 1].push(record(asset.penalties.futureTradeDeadCap));
    }
  }
}

function tradesAwaitingTeam(data, teamId) {
  return (data.pendingTrades || []).filter((trade) =>
    trade.status === "awaiting-teams" && trade.participants.includes(teamId) && !trade.acceptedBy.includes(teamId));
}

function tradesAwaitingAdmin(data) {
  return (data.pendingTrades || []).filter((trade) => trade.status === "awaiting-admin");
}

function readStoredOffice() {
  const saved = localStorage.getItem(officeStorageKey);
  return saved ? loadStoredOfficeData(JSON.parse(saved)) : null;
}

function writeStoredOffice(data) {
  // On nfl.nbn.today, people who can't edit this page (see siteMayEditPage in teams.js) don't save at all.
  if (typeof siteMayEditPage === "function" && !siteMayEditPage()) { globalThis.siteNoteBlocked?.(); return false; }
  try { syncGameArchive(data); } catch { /* the archive copy is a convenience; never block a save */ }
  try { syncAllVoidCapHits(data); } catch { /* never block a save */ }
  try { syncRosterSizeIssues(data); } catch { /* the 48-hour clock is a convenience; never block a save */ }
  mergeMoveRequests(data);
  mergeTransactionUndo(data);
  if (typeof siteNeedsMoveApproval === "function" && siteNeedsMoveApproval()) {
    const held = holdRosterMoves(data);
    if (held) return held;
  }
  try { captureTransactionUndo(data); } catch { /* reversal info is optional; never block a save */ }
  localStorage.setItem(officeStorageKey, JSON.stringify(data));
  globalThis.invalidateGameTables?.(data); // season totals (stat-totals.js) are rebuilt after any save
  globalThis.refreshNavNotifications?.();
  globalThis.renderDraftTicker?.(); // a save on this page (e.g. approving a trade with a pick in the draft) updates the ticker
}

// ---- Roster moves that wait for approval ----
// When a General Manager or Coach saves, the roster-move part of the change (rosters, dead cap, picks, trades, offers,
// waivers, tenders, options, transactions…) isn't applied. It's stored as a request in data.teamMoveRequests: a list of
// exact changes ("ops") against the saved league. The team's Owner, a Co-Commissioner or the Commissioner approves it
// (the ops are applied to the league as it is then) or declines it. Everything else in the save (depth charts, media,
// trade block posts…) saves as usual.
const moveApprovalKeys = new Set(["picks", "pendingTrades", "contractPlayers", "transactions", "extensionOffers", "waivers",
  "faOffers", "restructureRequests", "psOffers", "tenders", "fifthYearOptions", "draftTrades", "tradeNumberNext"]);
const moveRequestStatusLabels = { pending: "Waiting for approval", approved: "Approved", declined: "Declined", cancelled: "Cancelled" };
const isPlainRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isKeyedList = (list) => Array.isArray(list) && list.every((item) => isPlainRecord(item) && typeof item.id === "string" && item.id) &&
  new Set(list.map((item) => item.id)).size === list.length;
function sameJson(a, b) {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}
// The exact changes from one league snapshot to another. Lists of records with ids are compared record by record,
// so a request still applies after other records are added or removed elsewhere in the same list.
function officeDiff(before, after, path = [], ops = []) {
  if (sameJson(before, after)) return ops;
  if (isKeyedList(before) && isKeyedList(after)) {
    const was = new Map(before.map((item) => [item.id, item]));
    const kept = new Set(after.map((item) => item.id));
    for (const item of before) if (!kept.has(item.id)) ops.push({ path: [...path, { id: item.id }], before: item });
    for (const item of after) {
      const old = was.get(item.id);
      if (old === undefined) ops.push({ path: [...path, { id: item.id }], after: item });
      else officeDiff(old, item, [...path, { id: item.id }], ops);
    }
    return ops;
  }
  if (isPlainRecord(before) && isPlainRecord(after)) {
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) officeDiff(before[key], after[key], [...path, key], ops);
    return ops;
  }
  const op = { path };
  if (before !== undefined) op.before = before;
  if (after !== undefined) op.after = after;
  ops.push(op);
  return ops;
}
function officePathGet(root, path) {
  let here = root;
  for (const step of path) {
    if (here === null || typeof here !== "object") return undefined;
    here = typeof step === "object" ? (Array.isArray(here) ? here.find((item) => item?.id === step.id) : undefined) : here[step];
  }
  return here;
}
function officePathSet(root, path, value) {
  const parent = officePathGet(root, path.slice(0, -1));
  const step = path[path.length - 1];
  if (parent === null || typeof parent !== "object") return false;
  if (typeof step === "object") {
    if (!Array.isArray(parent)) return false;
    const at = parent.findIndex((item) => item?.id === step.id);
    if (value === undefined) { if (at >= 0) parent.splice(at, 1); }
    else if (at >= 0) parent[at] = value;
    else parent.push(value);
    return true;
  }
  if (value === undefined) delete parent[step];
  else parent[step] = value;
  return true;
}
// A player's bio (profile) isn't a roster move.
const isRosterMoveOp = (op) => !op.path.includes("profile") && op.path[0] !== "draftProfilesSynced" && (moveApprovalKeys.has(op.path[0]) ||
  (op.path[0] === "teams" && (op.path[2] === "roster" || op.path[2] === "deadCap")));
// Apply a request's ops to the league as it is now. Anything someone else changed since (a value that's neither what
// it was nor what the request sets) is a conflict, and nothing is applied.
function applyOfficeOps(data, ops) {
  const conflicts = [];
  const todo = [];
  for (const op of ops) {
    const now = officePathGet(data, op.path);
    if (sameJson(now, op.after)) continue;
    if (!sameJson(now, op.before)) { conflicts.push(op); continue; }
    todo.push(op);
  }
  if (conflicts.length) return { ok: false, conflicts };
  for (const op of todo) if (!officePathSet(data, op.path, op.after)) return { ok: false, conflicts: [op] };
  return { ok: true };
}
// A plain-English list of what a request does, read from the records it adds and changes.
function moveRequestSummary(ops, data) {
  const lines = [];
  const add = (line) => { if (line && !lines.includes(line) && lines.length < 12) lines.push(line); };
  const playerName = (op) => {
    const team = op.path[1];
    const id = op.path[3]?.id;
    return (op.after || op.before)?.name || officePathGet(data, ["teams", team, "roster", { id }])?.name || "a player";
  };
  for (const op of ops) {
    const [key] = op.path;
    const added = op.path.length === 2 && op.after && !op.before;
    const removed = op.path.length === 2 && op.before && !op.after;
    const item = op.after || op.before || {};
    if (key === "transactions" && added) add(`${({ signing: "Signing", release: "Release", waiver: "Waivers", trade: "Trade", restructure: "Restructure", extension: "Extension" })[item.type] || "Move"}: ${item.player || ""}${item.details ? " — " + String(item.details).slice(0, 160) : ""}`.trim());
    else if (key === "faOffers" && added) add(`Free agent offer: ${item.playerName || "player"} (${item.years || "?"} yr, ${formatCurrency(item.totalValue || 0)})`);
    else if (key === "faOffers") add(`Free agent offer updated: ${officePathGet(data, op.path.slice(0, 2))?.playerName || item.playerName || "player"}`);
    else if (key === "pendingTrades" && added) add(`Trade proposal with ${(item.participants || []).filter((t) => t !== item.proposedBy).map(teamName).join(", ") || "another team"}`);
    else if (key === "pendingTrades") add("Trade response (accept, decline, withdraw or counter)");
    else if (key === "waivers" && added) add(`Released to waivers: ${item.playerName || "player"}`);
    else if (key === "waivers") add(`Waiver claim: ${officePathGet(data, op.path.slice(0, 2))?.playerName || item.playerName || "player"}`);
    else if (key === "restructureRequests" && added) add(`Restructure request: ${item.playerName || "player"}`);
    else if (key === "extensionOffers" && added) add(`Extension offer: ${item.playerName || "player"}`);
    else if (key === "extensionOffers") add(`Extension offer updated: ${officePathGet(data, op.path.slice(0, 2))?.playerName || "player"}`);
    else if (key === "psOffers" && added) add(`Practice squad offer: ${item.playerName || "player"}`);
    else if (key === "psOffers") add("Practice squad offer response");
    else if (key === "tenders") add("RFA/ERFA tender change");
    else if (key === "fifthYearOptions") add("5th-year option decision");
    else if (key === "picks") add("Draft pick change");
    else if (key === "contractPlayers" && removed) add(`Free agent signed: ${item.name || "player"}`);
    else if (key === "teams" && op.path[2] === "roster" && op.path.length === 4) add(`${op.after ? "Added to" : "Removed from"} the ${teamName(op.path[1])} roster: ${playerName(op)}`);
    else if (key === "teams" && op.path[2] === "roster" && op.path.includes("rosterType")) add(`${playerName(op)}: ${op.before || "—"} → ${op.after || "—"}`);
    else if (key === "teams" && op.path[2] === "roster") add(`Contract change: ${playerName(op)}`);
    else if (key === "teams" && op.path[2] === "deadCap") add(`Dead cap change (${teamName(op.path[1])})`);
  }
  if (!lines.length) add(`${ops.length} roster ${ops.length === 1 ? "change" : "changes"}`);
  return lines;
}
// Keep requests saved by someone else since this page loaded (a page's copy may be older than what's saved).
function mergeMoveRequests(data) {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(officeStorageKey) || "null")?.teamMoveRequests; } catch { /* nothing saved */ }
  if (!Array.isArray(saved) || !saved.length) return;
  const mine = Array.isArray(data.teamMoveRequests) ? data.teamMoveRequests : [];
  const byId = new Map(saved.map((r) => [r.id, r]));
  for (const r of mine) {
    const other = byId.get(r.id);
    // A decided request wins over a pending copy of it; otherwise the newer copy.
    if (!other || (other.status === "pending" && r.status !== "pending") ||
        (other.status === r.status && String(r.updatedAt || r.decidedAt || "") > String(other.updatedAt || other.decidedAt || ""))) byId.set(r.id, r);
  }
  data.teamMoveRequests = [...byId.values()].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
}
// ---- Reversing a transaction (commissioner) ----
// When a save logs new transactions, the exact roster changes that save made (players, contracts, dead cap, picks,
// offers, waivers, tenders, options…) are kept in data.transactionUndo as the way back:
// [{ id, txnIds: [...], ops: [{ path, before, after }], at, reversedAt?, reversedBy? }] (the newest 300).
// Reversing applies them; anything changed again since (a later move on the same player, pick or offer) stops it.
const transactionUndoLimit = 300;
function captureTransactionUndo(data) {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(officeStorageKey) || "null"); } catch { return; }
  if (!saved || !Array.isArray(data.transactions)) return;
  const oldIds = new Set((saved.transactions || []).map((t) => t.id));
  const added = data.transactions.filter((t) => !oldIds.has(t.id));
  if (!added.length || added.length > 25) return; // nothing new, or a bulk import
  const strip = (league) => { const copy = { ...league }; for (const k of ["teamMoveRequests", "transactionUndo", "transactions", "tradeNumberNext"]) delete copy[k]; return copy; };
  const ops = officeDiff(strip(saved), JSON.parse(JSON.stringify(strip(data)))).filter(isRosterMoveOp);
  if (!ops.length) return;
  const back = ops.map((op) => { const o = { path: op.path }; if (op.after !== undefined) o.before = op.after; if (op.before !== undefined) o.after = op.before; return o; });
  if (JSON.stringify(back).length > 400000) return; // too big to keep
  data.transactionUndo = [...(Array.isArray(data.transactionUndo) ? data.transactionUndo : []),
    { id: newRecordId("undo"), txnIds: added.map((t) => t.id), ops: back, at: new Date().toISOString() }].slice(-transactionUndoLimit);
}
function mergeTransactionUndo(data) {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(officeStorageKey) || "null")?.transactionUndo; } catch { /* nothing saved */ }
  if (!Array.isArray(saved) || !saved.length) return;
  const byId = new Map(saved.map((u) => [u.id, u]));
  for (const u of Array.isArray(data.transactionUndo) ? data.transactionUndo : []) {
    const other = byId.get(u.id);
    if (!other || (u.reversedAt && !other.reversedAt)) byId.set(u.id, u);
  }
  data.transactionUndo = [...byId.values()].sort((a, b) => String(a.at).localeCompare(String(b.at))).slice(-transactionUndoLimit);
}
const transactionUndoFor = (data, txnId) => (Array.isArray(data.transactionUndo) ? data.transactionUndo : []).find((u) => u.txnIds?.includes(txnId)) || null;
function reverseTransaction(data, txnId, by = "Commissioner") {
  const undo = transactionUndoFor(data, txnId);
  if (!undo) return { error: "This transaction was logged before reversing was possible (or by a bulk import), so the site doesn't know exactly what it changed. Undo it by hand." };
  if (undo.reversedAt) return { error: "This transaction was already reversed." };
  const result = applyOfficeOps(data, undo.ops);
  if (!result.ok) return { error: `Can't reverse it: ${result.conflicts.length} of the things it changed ${result.conflicts.length === 1 ? "has" : "have"} changed again since (a later move on the same player, pick or offer). Reverse the later transactions first, newest first.` };
  undo.reversedAt = new Date().toISOString();
  undo.reversedBy = by;
  const originals = data.transactions.filter((t) => undo.txnIds.includes(t.id));
  const teams = [...new Set(originals.flatMap((t) => t.teams))].slice(0, 3);
  logTransaction(data, { type: "other", teams, player: originals[0]?.player || "",
    details: `Reversed by the commissioner: ${originals.map((t) => `${transactionTypes[t.type] || t.type}${t.tradeNumber ? ` ${t.tradeNumber}` : ""} (${t.date}) ${t.details}`).join(" / ")}`.slice(0, 1000) });
  return { ok: true, count: originals.length };
}

// One request per page visit: several saves in a row (or a save that continues a move) update the same request.
const moveRequestPageId = `move-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
function holdRosterMoves(data) {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(officeStorageKey) || "null"); } catch { saved = null; }
  if (!saved || typeof saved !== "object") return false;
  const requests = Array.isArray(saved.teamMoveRequests) ? saved.teamMoveRequests : [];
  const strip = (league) => { const copy = { ...league }; delete copy.teamMoveRequests; return copy; };
  const ops = officeDiff(strip(saved), JSON.parse(JSON.stringify(strip(data))));
  const moves = ops.filter(isRosterMoveOp);
  data.teamMoveRequests = requests;
  if (!moves.length) return false; // nothing that needs approval: a normal save
  for (const op of ops) if (!isRosterMoveOp(op)) officePathSet(saved, op.path, op.after);
  const me = siteMe();
  const teamId = String(me.teamId || "").toUpperCase() || null;
  const summary = moveRequestSummary(moves, saved);
  const same = JSON.stringify(summary);
  // The same moves already waiting for this team (e.g. saved again from another page) update that request instead of
  // adding another copy.
  let request = requests.find((r) => r.id === moveRequestPageId && r.status === "pending") ||
    requests.find((r) => r.status === "pending" && r.teamId === teamId && JSON.stringify(r.summary || []) === same);
  if (!request) {
    request = { id: moveRequestPageId, teamId, status: "pending", requestedBy: me.name || "A team member", role: me.role || "",
      createdAt: new Date().toISOString(), page: sitePage };
    requests.push(request);
  }
  request.ops = moves;
  request.summary = summary;
  request.updatedAt = new Date().toISOString();
  // Decided requests are dropped from the league data after 30 days.
  const monthAgo = Date.now() - 30 * 864e5;
  for (let i = requests.length - 1; i >= 0; i -= 1) {
    const r = requests[i];
    if (r.status !== "pending" && Date.parse(r.decidedAt || r.updatedAt || 0) < monthAgo) requests.splice(i, 1);
  }
  if (requests.length > 500) requests.splice(0, requests.length - 500);
  saved.teamMoveRequests = requests;
  localStorage.setItem(officeStorageKey, JSON.stringify(saved));
  globalThis.refreshNavNotifications?.();
  // Put the page back to the saved league (the move hasn't happened yet) and say where it went.
  try { sessionStorage.setItem("nbnfl-move-held", JSON.stringify(request.summary)); } catch { /* the note is optional */ }
  clearTimeout(holdRosterMoves.timer);
  holdRosterMoves.timer = setTimeout(() => location.reload(), 60);
  return "held";
}
// Approve or decline a request (Owner of that team, a Co-Commissioner or the Commissioner).
function decideMoveRequest(data, requestId, approve) {
  const request = (data.teamMoveRequests || []).find((r) => r.id === requestId);
  if (!request || request.status !== "pending") return { ok: false, message: "That request was already handled." };
  if (approve) {
    const result = applyOfficeOps(data, request.ops || []);
    if (!result.ok) return { ok: false, message: `Can't approve: ${result.conflicts.length} of the things this move changes ${result.conflicts.length === 1 ? "has" : "have"} changed since it was asked (another move got there first). Decline it and ask them to make the move again.` };
  }
  request.status = approve ? "approved" : "declined";
  request.decidedBy = siteMe().name || (siteIsCommissioner() ? "Commissioner" : "Owner");
  request.decidedAt = new Date().toISOString();
  delete request.ops;
  return { ok: true };
}
function pendingMoveRequests(data, teamId = null) {
  return (Array.isArray(data?.teamMoveRequests) ? data.teamMoveRequests : [])
    .filter((r) => r?.status === "pending" && (!teamId || r.teamId === teamId));
}
// On any page: after a held save, say it went for approval; for approvers, a link to moves waiting on them.
document.addEventListener("DOMContentLoaded", () => {
  let held = null;
  try { held = JSON.parse(sessionStorage.getItem("nbnfl-move-held") || "null"); sessionStorage.removeItem("nbnfl-move-held"); } catch { /* none */ }
  const note = (text, href) => {
    const box = document.createElement(href ? "a" : "div");
    box.className = "site-blocked-note move-approval-note";
    box.setAttribute("role", "status");
    if (href) box.href = href;
    box.textContent = text;
    const close = document.createElement("button");
    close.type = "button";
    close.className = "move-approval-close";
    close.setAttribute("aria-label", "Dismiss");
    close.textContent = "×";
    close.addEventListener("click", (event) => { event.preventDefault(); box.remove(); });
    box.append(close);
    document.body.append(box);
    return box;
  };
  if (Array.isArray(held)) {
    const box = note(`Sent for approval: ${held.slice(0, 3).join("; ")}${held.length > 3 ? "…" : ""}. It happens once your Owner or a commissioner approves it.`);
    setTimeout(() => box.remove(), 12000);
    return;
  }
  if (typeof siteHosted !== "function" || !siteHosted()) return;
  let data = null;
  try { data = JSON.parse(localStorage.getItem(officeStorageKey) || "null"); } catch { return; }
  const waiting = pendingMoveRequests(data).filter((r) => siteMayApproveMoves(r.teamId));
  const onTeamPage = sitePage === "team.html";
  if (!waiting.length || onTeamPage) return;
  if (sessionStorage.getItem("nbnfl-move-nudge") === String(waiting.length)) return; // once per visit
  try { sessionStorage.setItem("nbnfl-move-nudge", String(waiting.length)); } catch { /* fine */ }
  const team = waiting[0].teamId;
  note(`${waiting.length} roster ${waiting.length === 1 ? "move is" : "moves are"} waiting for your approval. Review →`, `team.html?team=${team}#move-approvals`);
});

// ---- Roster minimums: enough healthy players at each position to field a playable team ----
// Counts the active roster plus elevated practice squad players, and leaves out anyone on the injury report (on IR or
// not). The defensive front follows the team's Defensive Scheme on its depth chart: a 3-4 needs more DL, a 4-3 more LB.
function rosterFloorRules(data, teamId) {
  const threeFour = /3-4/.test(data?.depthCharts?.[teamId]?.schemes?.defense || "");
  return [
    { label: "QB", positions: ["QB"], min: 2 },
    { label: "RB", positions: ["RB", "HB"], min: 2 },
    { label: "WR", positions: ["WR"], min: 4 },
    { label: "TE", positions: ["TE"], min: 2 },
    { label: "OT", positions: ["OT", "T", "LT", "RT"], min: 2, note: "one each at LT and RT" },
    { label: "IOL", positions: ["IOL", "OG", "G", "LG", "RG", "C"], min: 3, note: "one each at LG, C and RG" },
    { label: "OL", positions: ["OT", "T", "LT", "RT", "IOL", "OG", "G", "LG", "RG", "C", "OL"], min: 8, note: "total offensive line" },
    { label: "DL", positions: ["DL", "DT", "NT", "IDL"], min: threeFour ? 4 : 3, note: threeFour ? "3-4 front" : "4-3 front" },
    { label: "EDGE", positions: ["EDGE", "DE", "LE", "RE", "LEDG", "REDG"], min: 3 },
    { label: "LB", positions: ["LB", "ILB", "OLB", "MLB", "MIKE", "WILL", "SAM"], min: threeFour ? 3 : 4, note: threeFour ? "3-4 front" : "4-3 front" },
    { label: "CB", positions: ["CB"], min: 4 },
    { label: "S", positions: ["S", "FS", "SS"], min: 3 },
    { label: "K", positions: ["K", "PK"], min: 1 },
    { label: "P", positions: ["P"], min: 1 }
  ];
}
// [{ label, min, healthy, injured: [names], note }] for each position group below its minimum.
function rosterFloorShortfalls(data, teamId, year = currentLeagueYear()) {
  const team = data?.teams?.[teamId];
  if (!team || teamId === freeAgentTeamId) return [];
  const players = [];
  for (const player of team.roster || []) {
    if (!isContractSeason(player, year)) continue;
    const entry = seasonEntry(player, year);
    if (isPracticeSquad(entry) ? !isPsElevated(entry) : isOnCel(entry)) continue;
    const position = String(entry?.position || latestListedPosition(player) || "").toUpperCase().trim();
    players.push({ name: player.name, position, injured: Boolean(injuryForPlayer(data, player, teamId)) });
  }
  return rosterFloorRules(data, teamId).map((rule) => {
    const group = players.filter((p) => rule.positions.includes(p.position));
    const healthy = group.filter((p) => !p.injured).length;
    return { label: rule.label, min: rule.min, note: rule.note || "", healthy, injured: group.filter((p) => p.injured).map((p) => p.name) };
  }).filter((g) => g.healthy < g.min);
}
const rosterFloorText = (g) => `${g.label}: ${g.healthy} healthy, needs ${g.min}${g.injured.length ? ` (injured: ${g.injured.join(", ")})` : ""}`;
// On any page but the team sheet: tell the team's own GM/staff when their roster is short, once per visit per shortfall.
document.addEventListener("DOMContentLoaded", () => {
  if (typeof siteHosted !== "function" || !siteHosted() || sitePage === "team.html") return;
  const team = String(siteMe().teamId || "").toUpperCase();
  if (!team || !siteCanManageTeam(team)) return;
  let data = null;
  try { data = JSON.parse(localStorage.getItem(officeStorageKey) || "null"); } catch { return; }
  let short = [], over = null;
  try { short = rosterFloorShortfalls(data, team); over = rosterOverLimit(data, team); } catch { return; }
  if (!short.length && !over) return;
  const key = short.map((g) => `${g.label}${g.healthy}`).join(",") + (over ? `|size${over.count}` : "");
  if (sessionStorage.getItem("nbnfl-floor-nudge") === key) return;
  try { sessionStorage.setItem("nbnfl-floor-nudge", key); } catch { /* fine */ }
  const box = document.createElement("a");
  box.className = "site-blocked-note move-approval-note roster-floor-nudge";
  box.setAttribute("role", "status");
  box.href = `team.html?team=${team}#roster-floor`;
  box.textContent = [
    over ? (over.under ? `⚠ Only ${over.count} players on your active roster: you must field a full ${over.limit} or action will be taken.`
      : `⚠ ${over.count} players on your active roster, over the ${over.limit}-man limit: get back down to ${over.limit} or action will be taken.`) : "",
    short.length ? `⚠ Your roster can't field a playable team: short at ${short.map((g) => `${g.label} (${g.healthy}/${g.min})`).join(", ")}. Make a roster move, or Madden will auto-cut a player to fill it.` : ""
  ].filter(Boolean).join(" ") + " →";
  const close = document.createElement("button");
  close.type = "button";
  close.className = "move-approval-close";
  close.setAttribute("aria-label", "Dismiss");
  close.textContent = "×";
  close.addEventListener("click", (event) => { event.preventDefault(); box.remove(); });
  box.append(close);
  document.body.append(box);
});

const tradeStatusLabels = {
  "awaiting-teams": "Waiting on teams",
  "awaiting-admin": "Awaiting admin approval",
  approved: "Approved",
  rejected: "Rejected by admin",
  declined: "Declined",
  withdrawn: "Withdrawn"
};

function tradeActionButton(text, action, primary = false) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = primary ? "button button-lime trade-offer-button" : "workspace-button trade-offer-button";
  button.dataset.tradeAction = action;
  button.textContent = text;
  return button;
}

// Card summarising one proposed trade: who sends what, where it is in the
// approval process and (optionally) each team's cap-space impact.
function buildTradeCard(data, trade, { showImpact = false, year = currentLeagueYear() } = {}) {
  const card = document.createElement("article");
  card.className = `trade-offer is-${trade.status}`;
  card.dataset.tradeId = trade.id;

  const head = document.createElement("div");
  head.className = "trade-offer-head";
  const title = document.createElement("h5");
  title.textContent = trade.participants.map((id) => id).join(" ⇄ ");
  const status = document.createElement("span");
  status.className = "trade-offer-status";
  status.textContent = tradeStatusLabels[trade.status] || trade.status;
  head.append(title, status);

  const meta = document.createElement("p");
  meta.className = "trade-offer-meta";
  meta.textContent = `Proposed by ${teamName(trade.proposedBy)} · ${new Date(trade.createdAt).toLocaleDateString()}`;

  const sides = document.createElement("div");
  sides.className = "trade-offer-sides";
  const isOpen = ["awaiting-teams", "awaiting-admin"].includes(trade.status);
  for (const teamId of trade.participants) {
    const side = document.createElement("div");
    side.className = "trade-offer-side";
    const sideTitle = document.createElement("h6");
    sideTitle.textContent = `${teamName(teamId)} sends`;
    const list = document.createElement("ul");
    const outgoing = trade.lines.filter((line) => line.fromTeamId === teamId);
    if (!outgoing.length) {
      const item = document.createElement("li");
      item.textContent = "Nothing";
      list.append(item);
    }
    for (const line of outgoing) {
      const item = document.createElement("li");
      const label = isOpen ? tradeAssetLabel(data, line.assetKey, teamId, year) : null;
      item.textContent = `${label || (isOpen ? "No longer available" : "Asset")} → ${line.destinationId}`;
      if (isOpen && !label) item.className = "is-unavailable";
      if (line.condition) {
        const cond = document.createElement("small");
        cond.className = "trade-condition-note";
        cond.textContent = `Condition: ${describePickCondition({ ...line.condition, fromTeam: line.fromTeamId })}`;
        item.append(cond);
      }
      list.append(item);
    }
    side.append(sideTitle, list);
    sides.append(side);
  }

  const progress = document.createElement("p");
  progress.className = "trade-offer-progress";
  if (trade.status === "awaiting-teams") {
    const waitingOn = trade.participants.filter((id) => !trade.acceptedBy.includes(id)).map(teamName);
    progress.textContent = `Waiting on: ${waitingOn.join(", ")}`;
  } else if (trade.status === "awaiting-admin") {
    progress.textContent = "All teams accepted · waiting for commissioner approval";
  } else {
    progress.textContent = [trade.note, trade.resolvedAt ? new Date(trade.resolvedAt).toLocaleDateString() : ""]
      .filter(Boolean).join(" · ");
    if (trade.pickMoves?.length) progress.textContent += ` · Picks moved: ${trade.pickMoves.join("; ")}`;
  }

  card.append(head, meta, sides, progress);

  if (showImpact && isOpen) {
    const impacts = calculateTradeImpacts(data, trade.lines, trade.participants, year);
    const impactList = document.createElement("dl");
    impactList.className = "trade-offer-impact";
    for (const teamId of trade.participants) {
      const impact = impacts[teamId];
      const row = document.createElement("div");
      const term = document.createElement("dt");
      term.textContent = `${teamName(teamId)} · ${year} cap change`;
      const value = document.createElement("dd");
      value.textContent = `${formatSignedCurrency(impact.net)}` +
        (impact.remaining === null ? " · base cap not set" : ` · room after: ${formatSignedCurrency(impact.remaining + impact.net)}`);
      value.className = impact.net > 0 ? "is-positive-savings" : impact.net < 0 ? "is-negative-savings" : "";
      row.append(term, value);
      impactList.append(row);
    }
    card.append(impactList);
  }

  const actions = document.createElement("div");
  actions.className = "trade-offer-actions";
  card.append(actions);
  return card;
}

// ---- NFL experience lookup (data in nfl-experience.js) ----
const normalizedNameCache = new Map();
function normalizePlayerName(name) {
  const key = String(name);
  let hit = normalizedNameCache.get(key);
  if (hit === undefined) {
    hit = normalizePlayerNameUncached(key);
    if (normalizedNameCache.size > 20000) normalizedNameCache.clear();
    normalizedNameCache.set(key, hit);
  }
  return hit;
}
function normalizePlayerNameUncached(name) {
  return String(name).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[.'’`]/g, "").replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(jr|sr|ii|iii|iv|v)\b/g, " ").replace(/\s+/g, " ").trim();
}

let nflExperienceIndex = null;
function experienceIndex() {
  if (nflExperienceIndex || typeof nflExperienceSnapshot === "undefined") return nflExperienceIndex;
  nflExperienceIndex = new Map();
  for (const [fullName, altName, team, position, experience, status, birthDate, college, height, weight, draftYear, draftRound, draftPick, entryYear, espnId = "", nflPhoto = ""] of nflExperienceSnapshot.players) {
    const record = { fullName, team, position, experience, status, birthDate, college, height, weight, draftYear, draftRound, draftPick, entryYear, espnId, nflPhoto };
    for (const key of new Set([normalizePlayerName(fullName), altName && normalizePlayerName(altName)].filter(Boolean))) {
      if (!nflExperienceIndex.has(key)) nflExperienceIndex.set(key, []);
      nflExperienceIndex.get(key).push(record);
    }
  }
  return nflExperienceIndex;
}

const positionGroups = [
  ["QB"], ["RB", "HB", "FB"], ["WR"], ["TE"],
  ["OT", "T", "LT", "RT", "OG", "G", "LG", "RG", "C", "OL", "IOL"],
  ["DE", "DT", "NT", "DL", "IDL", "EDGE"], ["LB", "ILB", "OLB", "MLB", "EDGE"],
  ["CB", "S", "FS", "SS", "DB", "SAF"], ["K", "PK"], ["P"], ["LS"]
];
function samePositionGroup(a, b) {
  a = String(a || "").toUpperCase(); b = String(b || "").toUpperCase();
  return a === b || positionGroups.some((group) => group.includes(a) && group.includes(b));
}

// Finds a player's NFL experience by name, using position and team only to
// break ties between players who share a name.
// Broad position families: a player is never matched to an NFL player from a different one (an LS named Aaron
// Brewer must not get the OL Aaron Brewer's details). DL and LB count as one family (EDGE/OLB are listed either way).
// Madden's own labels are included (LEDG/REDG, MIKE/WILL/SAM, LE/RE, LOLB/ROLB).
const positionFamilies = [["QB"], ["RB", "HB", "FB"], ["WR"], ["TE"], ["OT", "T", "LT", "RT", "OG", "G", "LG", "RG", "C", "OL", "IOL"],
  ["DE", "DT", "NT", "DL", "IDL", "EDGE", "LB", "ILB", "OLB", "MLB", "LEDG", "REDG", "LE", "RE", "MIKE", "WILL", "SAM", "LOLB", "ROLB"], ["CB", "S", "FS", "SS", "DB", "SAF", "NB"], ["K", "PK"], ["P"], ["LS"]];
const positionFamily = (pos) => positionFamilies.findIndex((f) => f.includes(String(pos || "").toUpperCase().trim()));
function matchNflExperience(name, position, teamId) {
  const index = experienceIndex();
  if (!index) return { error: "unavailable" };
  let candidates = index.get(normalizePlayerName(name)) || [];
  if (!candidates.length) return { error: "not-found" };
  // Same name, different kind of player: no match.
  const family = positionFamily(position);
  if (family !== -1) {
    const fits = candidates.filter((p) => positionFamily(p.position) === -1 || positionFamily(p.position) === family);
    if (!fits.length) return { error: "position-mismatch", candidates };
    candidates = fits;
  }
  for (const narrow of [
    (c) => c.filter((p) => samePositionGroup(p.position, position)),
    (c) => c.filter((p) => p.team === teamId),
    (c) => c.filter((p) => !["CUT", "RET"].includes(p.status))
  ]) {
    if (candidates.length === 1) break;
    const narrowed = narrow(candidates);
    if (narrowed.length) candidates = narrowed;
  }
  if (new Set(candidates.map((p) => `${p.experience}|${p.birthDate}`)).size > 1) return { error: "ambiguous", candidates };
  return { experience: candidates[0].experience, record: candidates[0] };
}

// His headshot from the snapshot: ESPN's when he has an ESPN id, else NFL.com's; "" when neither.
const nflHeadshotUrl = (record) => (record?.espnId ? `https://a.espncdn.com/i/headshots/nfl/players/full/${record.espnId}.png`
  : record?.nflPhoto ? `https://static.www.nfl.com/image/upload/f_auto,q_auto/league/${record.nflPhoto}` : "");

// A Draft Pool prospect in the NFL roster snapshot: players who entered the league in his draft year, narrowed by
// college and position. Only an unambiguous match counts.
function matchNflProspect(prospect) {
  const index = experienceIndex();
  if (!index) return null;
  let candidates = (index.get(normalizePlayerName(prospect.name)) || []).filter((p) => p.entryYear === prospect.year || p.draftYear === prospect.year);
  const school = (s) => String(s || "").toLowerCase().replace(/\bst\.?(?=\s|$)/g, "state").replace(/[^a-z]/g, "");
  for (const narrow of [
    (c) => c.filter((p) => prospect.college && school(p.college) === school(prospect.college)),
    (c) => c.filter((p) => samePositionGroup(p.position, prospect.position)),
  ]) {
    if (candidates.length <= 1) break;
    const narrowed = narrow(candidates);
    if (narrowed.length) candidates = narrowed;
  }
  return candidates.length && new Set(candidates.map((p) => p.birthDate)).size === 1 ? candidates[0] : null;
}

// ---- Player-level contract details (Player Contracts page) ----
const contractMoneyFields = ["totalValue", "signingBonus", "guaranteed"];
const maxContractDollars = 9999999999;

function validPlayerContractFields(player) {
  if (player.age !== undefined && player.age !== null && !isIntegerInRange(player.age, 15, 60)) return false;
  if (player.birthDate !== undefined && player.birthDate !== null &&
      (typeof player.birthDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(player.birthDate))) return false;
  if (player.faType !== undefined && (typeof player.faType !== "string" || player.faType.length > 24)) return false;
  if (player.experience !== undefined && player.experience !== null && !isIntegerInRange(player.experience, 0, 40)) return false;
  if (player.profile !== undefined && !validPlayerProfile(player.profile)) return false;
  if (player.contract !== undefined) {
    const contract = player.contract;
    if (!contract || typeof contract !== "object") return false;
    if (contract.length !== null && contract.length !== undefined && !isIntegerInRange(contract.length, 0, 15)) return false;
    for (const field of contractMoneyFields) {
      const value = contract[field];
      if (value !== null && value !== undefined && !isIntegerInRange(value, 0, maxContractDollars)) return false;
    }
  }
  return true;
}

function ageFromBirthDate(birthDate, today = new Date()) {
  const [year, month, day] = birthDate.split("-").map(Number);
  let age = today.getFullYear() - year;
  if (today.getMonth() + 1 < month || (today.getMonth() + 1 === month && today.getDate() < day)) age -= 1;
  return age;
}

function playerAge(player) {
  if (player.birthDate) return ageFromBirthDate(player.birthDate);
  return player.age ?? null;
}

function playerContract(player) {
  return { length: null, totalValue: null, signingBonus: null, guaranteed: null, ...(player.contract || {}) };
}

function contractAav(contract) {
  return contract.length > 0 && contract.totalValue !== null ? Math.round(contract.totalValue / contract.length) : null;
}

// Position shown for a player: the current league year's entry, else the latest season they are on.
function playerDisplayPosition(player, year = currentLeagueYear()) {
  const order = isPlayerOnSeason(player, year) ? [year] : [];
  order.push(...[...(player?.activeSeasons || [])].sort((a, b) => b - a));
  for (const season of order) {
    const position = player.seasons?.[season]?.position;
    if (position) return position;
  }
  return player?.position || "";
}

// Free agents live outside the 32 team rosters, so they have no salary seasons.
const freeAgentTeamId = "FA";

function validFreeAgents(freeAgents) {
  if (freeAgents === undefined) return true;
  if (!Array.isArray(freeAgents) || freeAgents.length > 10000) return false;
  const ids = new Set();
  for (const player of freeAgents) {
    if (!player || typeof player.id !== "string" || !player.id || ids.has(player.id) ||
        typeof player.name !== "string" || !player.name.trim() || player.name.length > 70 ||
        (player.position !== undefined && (typeof player.position !== "string" || player.position.length > 8)) ||
        (player.experience !== undefined && player.experience !== null && !isIntegerInRange(player.experience, 0, 40)) ||
        (player.restricted !== undefined && !validRestricted(player.restricted)) ||
        !validPlayerContractFields(player)) return false;
    ids.add(player.id);
  }
  return true;
}

function isFreeAgentText(text) {
  return ["fa", "freeagent", "freeagents", "free"].includes(String(text).toLowerCase().replace(/[^a-z]/g, ""));
}

// ---- Contract directory: players added on the Player Contracts page ----
// They need no team salary sheet. team is an NFL team id, "FA" or "" (unassigned).
function validContractPlayers(players) {
  if (players === undefined) return true;
  if (!Array.isArray(players) || players.length > 10000) return false;
  const teamIds = new Set(["", freeAgentTeamId, ...nflTeams.map(({ id }) => id)]);
  const ids = new Set();
  for (const player of players) {
    if (!player || typeof player.id !== "string" || !player.id || ids.has(player.id) ||
        typeof player.name !== "string" || !player.name.trim() || player.name.length > 70 ||
        typeof player.team !== "string" || !teamIds.has(player.team) ||
        (player.position !== undefined && (typeof player.position !== "string" || player.position.length > 8)) ||
        (player.experience !== undefined && player.experience !== null && !isIntegerInRange(player.experience, 0, 40)) ||
        (player.restricted !== undefined && !validRestricted(player.restricted)) ||
        !validPlayerContractFields(player)) return false;
    ids.add(player.id);
  }
  return true;
}

// When a directory player's team now has a salary-sheet player with the same
// name, fold the directory details into that sheet player (keeping any values
// already on the sheet player) so each person has one row.
function mergeDirectoryIntoRosters(data) {
  const year = currentLeagueYear();
  let merged = 0;
  data.contractPlayers = data.contractPlayers.filter((entry) => {
    const team = data.teams[entry.team];
    if (!team) return true;
    const matches = team.roster.filter((player) => normalizePlayerName(player.name) === normalizePlayerName(entry.name));
    if (matches.length !== 1) return true;
    const player = matches[0];
    if (playerAge(player) === null) {
      if (entry.birthDate) player.birthDate = entry.birthDate;
      else if (entry.age !== null && entry.age !== undefined) player.age = entry.age;
    }
    if (!player.faType && entry.faType) player.faType = entry.faType;
    const contract = playerContract(player);
    const incoming = playerContract(entry);
    for (const field of ["length", ...contractMoneyFields]) {
      if (contract[field] === null && incoming[field] !== null) contract[field] = incoming[field];
    }
    player.contract = contract;
    if (player.experience == null && entry.experience != null) player.experience = entry.experience;
    merged += 1;
    return false;
  });
  return merged;
}

// Experience is entered once per player on the Player Contracts page and is the
// value for the current league year. Earlier versions stored it per salary
// season on the team sheets; copy that into the player the first time.
function moveExperienceToPlayers(data) {
  const year = currentLeagueYear();
  for (const { id } of nflTeams) {
    for (const player of data.teams[id].roster) {
      if (player.experience !== undefined) continue;
      const current = player.seasons[year]?.experience;
      if (current !== null && current !== undefined) {
        player.experience = current;
        continue;
      }
      const known = seasons.filter((season) => player.seasons[season]?.experience != null);
      player.experience = known.length
        ? Math.max(0, Math.min(40, player.seasons[known[0]].experience + (year - known[0])))
        : null;
    }
  }
}

// Experience shown on a salary-year tab: the Player Contracts value, moved
// forward or back one year per season from the current league year.
function projectedExperience(player, year) {
  if (player.experience === null || player.experience === undefined) return null;
  const value = player.experience + (year - currentLeagueYear());
  return value >= 0 ? Math.min(value, 40) : null;
}

// ---- Draft pick rounds ----
// An asterisk marks a compensatory pick ("5*"), which sits at the bottom of its round.
function pickRoundLabel(pick) {
  return `${pick.round}${pick.compensatory ? "*" : ""}`;
}

// Reads "5", "5*", "Round 5*", "5th*" or "R5*". Returns { round, compensatory } or null.
function parsePickRound(text) {
  const raw = String(text).trim();
  const compensatory = raw.includes("*");
  const digits = raw.replace(/\*/g, "").replace(/^(round|rnd|rd|r)\s*/i, "").replace(/(st|nd|rd|th)$/i, "").trim();
  if (!/^\d+$/.test(digits)) return null;
  const round = Number(digits);
  return round >= 1 && round <= 20 ? { round, compensatory } : null;
}

// Draft order within a year: by round, regular picks before compensatory ones.
function comparePicks(a, b) {
  return a.year - b.year || a.round - b.round || Number(Boolean(a.compensatory)) - Number(Boolean(b.compensatory)) ||
    teamName(a.originalTeam).localeCompare(teamName(b.originalTeam));
}

const pickNoteMaxLength = 160;
const tradeNotePrefix = "Acquired via trade from";

// Adds "Acquired via trade from KC (10/29/2026)" to a pick's notes, keeping the
// commissioner's own notes and replacing the line left by any earlier trade.
function withTradeNote(note, fromTeamId, date = new Date()) {
  const tradeLine = `${tradeNotePrefix} ${fromTeamId} (${date.toLocaleDateString("en-US")})`;
  const kept = String(note || "").split(" · ").map((part) => part.trim())
    .filter((part) => part && !part.startsWith(tradeNotePrefix)).join(" · ");
  const room = pickNoteMaxLength - tradeLine.length - 3;
  return kept ? `${kept.slice(0, Math.max(0, room))} · ${tradeLine}` : tradeLine;
}

// ---- Conditional picks ----
// A pick in a trade can carry a condition based on a player's or a team's season. When the condition is decided the
// outcome is applied to the pick: it moves up/down to another round, goes back to the team that traded it, or only
// conveys if the condition is met. The condition travels on the trade line (line.condition) and, once the trade is
// approved, on the pick (pick.condition) with status "pending" | "met" | "not-met". It's checked every time the league
// loads (box scores, standings, the playoff bracket); the commissioner can also mark it by hand on the Draft Pick Manager.
// condition = { kind, season, playerId?, playerName?, stat?, team?, op?, value?, reach?, text?, outcome, newRound?,
//   fromTeam?, status?, resolved?: "auto" | "admin", resolvedAt?, applied?, before?: { round, currentOwner }, note? }
const pickConditionKinds = {
  "player-stat": "Player stat",
  "team-wins": "Team wins",
  "team-playoffs": "Team playoff run",
  custom: "Other (described in words)"
};
// (A function: playerStatGroups is defined further down this file.)
const pickConditionStats = () => [["games", "Games played"], ...playerStatGroups.flatMap((g) => g.stats.map(([key, label]) => [key, `${g.name}: ${label.toLowerCase()}`]))];
const pickConditionReach = { playoffs: "make the playoffs", divisional: "reach the Divisional round", conference: "reach the Conference Championship", superbowl: "reach the Super Bowl", champion: "win the Super Bowl" };
const pickConditionReachLevel = { playoffs: 1, divisional: 2, conference: 3, superbowl: 4, champion: 5 };
const pickConditionOutcomes = { round: "Moves to another round if met", return: "Goes back to the team that traded it if met", convey: "Only conveys if met (otherwise goes back)" };
const pickConditionStatuses = ["pending", "met", "not-met"];

function validPickCondition(c, onPick = false) {
  if (c === undefined) return true;
  const teamIds = nflTeams.map(({ id }) => id);
  if (!c || typeof c !== "object" || !Object.hasOwn(pickConditionKinds, c.kind) || !isIntegerInRange(c.season, 2000, 2100) ||
      !Object.hasOwn(pickConditionOutcomes, c.outcome)) return false;
  if (c.outcome === "round" && !isIntegerInRange(c.newRound, 1, 20)) return false;
  if (c.text !== undefined && (typeof c.text !== "string" || c.text.length > 200)) return false;
  if (c.kind === "player-stat" && (typeof c.playerName !== "string" || !c.playerName || c.playerName.length > 70 ||
      !pickConditionStats().some(([k]) => k === c.stat) || !isIntegerInRange(c.value, 1, 20000) ||
      (c.playerId !== undefined && typeof c.playerId !== "string"))) return false;
  if (c.kind === "team-wins" && (!teamIds.includes(c.team) || !["gte", "lte"].includes(c.op) || !isIntegerInRange(c.value, 0, 17))) return false;
  if (c.kind === "team-playoffs" && (!teamIds.includes(c.team) || !Object.hasOwn(pickConditionReach, c.reach))) return false;
  if (c.kind === "custom" && !c.text?.trim()) return false;
  if (c.fromTeam !== undefined && !teamIds.includes(c.fromTeam)) return false;
  if (!onPick) return true;
  return pickConditionStatuses.includes(c.status) && (c.resolved === undefined || ["auto", "admin"].includes(c.resolved)) &&
    (c.resolvedAt === undefined || typeof c.resolvedAt === "string") && (c.applied === undefined || typeof c.applied === "boolean") &&
    (c.note === undefined || (typeof c.note === "string" && c.note.length <= 200)) &&
    (c.before === undefined || (c.before && isIntegerInRange(c.before.round, 1, 20) && teamIds.includes(c.before.currentOwner)));
}

const formatConditionNumber = (n) => Number(n).toLocaleString("en-US");
const conditionStatLabel = (key) => (key === "games" ? "games played" : (pickConditionStats().find(([k]) => k === key)?.[1] || key).split(": ").pop());
// "Patrick Mahomes has 4,000+ pass yds in 2027" / "the Chiefs win 10+ games in 2027" / custom text.
function pickConditionTest(c) {
  if (c.kind === "player-stat") return `${c.playerName} has ${formatConditionNumber(c.value)}+ ${conditionStatLabel(c.stat)} in ${c.season}`;
  if (c.kind === "team-wins") return `the ${teamName(c.team)} win ${c.op === "lte" ? `${c.value} or fewer` : `${c.value}+`} regular-season games in ${c.season}`;
  if (c.kind === "team-playoffs") return `the ${teamName(c.team)} ${pickConditionReach[c.reach]} in the ${c.season} season`;
  return c.text || "the condition is met";
}
// The whole rule in a sentence, e.g. "Becomes a 2nd-round pick if …".
function describePickCondition(c) {
  if (!c) return "";
  const test = pickConditionTest(c);
  const back = c.fromTeam ? teamName(c.fromTeam) : "the team that traded it";
  const extra = c.kind !== "custom" && c.text ? ` (${c.text})` : "";
  if (c.outcome === "round") return `Becomes a ${ordinalRound(c.newRound)}-round pick if ${test}${extra}`;
  if (c.outcome === "return") return `Goes back to ${back} if ${test}${extra}`;
  return `Only conveys if ${test}; otherwise it goes back to ${back}${extra}`;
}

// A player's totals for one season from that season's regular-season box scores.
function playerSeasonTotals(data, playerName, season) {
  const total = { games: 0 };
  for (const game of allCountedGames(data)) {
    if (game.week != null && (game.week < 1 || game.week > 18)) continue;
    if (boxSeason(data, game).season !== season) continue;
    const found = boxScoreStats(game, playerName);
    if (!found) continue;
    total.games += 1;
    for (const [key, value] of Object.entries(found.values)) total[key] = key === "fgLong" ? Math.max(total[key] || 0, value) : (total[key] || 0) + value;
  }
  return total;
}
// Is that season's regular season finished? (A past season, or the postseason of the current one.)
function regularSeasonOver(data, season) {
  const current = playoffSeason(data);
  return season < current || season < currentLeagueYear() || (season === current && leaguePhase(data).id === "postseason");
}
// How far a team got: { level, out } — level 1 = made the playoffs … 5 = won the Super Bowl; out = eliminated.
function teamPlayoffRun(data, teamId) {
  const b = playoffBracket(data);
  const conf = nflDivisions.find((d) => d.teams.includes(teamId))?.conference;
  const seeded = conf && b.seeds[conf].includes(teamId);
  const seedsFinal = b.seeds.source !== "standings" || leaguePhase(data).id === "postseason";
  if (!seedsFinal) return { level: 0, out: false, decided: false }; // still the regular season: only a projection
  if (!seeded) return { level: 0, out: true, decided: true };
  const c = b[conf];
  const all = [...c.wildCard, ...c.divisional, c.championship, b.superBowl];
  const lost = all.some((m) => m.winner && [m.top?.team, m.bottom?.team].includes(teamId) && m.winner.team !== teamId);
  let level = 1;
  if (c.bye.team === teamId || c.wildCard.some((m) => m.winner?.team === teamId)) level = 2;
  if (c.divisional.some((m) => m.winner?.team === teamId)) level = 3;
  if (c.championship.winner?.team === teamId) level = 4;
  if (b.superBowl.winner?.team === teamId) level = 5;
  return { level, out: lost, decided: seedsFinal };
}
// { status: "met" | "not-met" | null (not decided yet), progress: "3,214 of 4,000 pass yds" }
function pickConditionCheck(data, c) {
  if (c.kind === "custom") return { status: null, progress: "Decided by the commissioner" };
  const over = regularSeasonOver(data, c.season);
  if (c.kind === "player-stat") {
    if (c.season > playoffSeason(data) && c.season > currentLeagueYear()) return { status: null, progress: `The ${c.season} season hasn't started` };
    const have = Math.round((playerSeasonTotals(data, c.playerName, c.season)[c.stat] || 0) * 10) / 10;
    const progress = `${formatConditionNumber(have)} of ${formatConditionNumber(c.value)} ${conditionStatLabel(c.stat)}`;
    return { status: have >= c.value ? "met" : over ? "not-met" : null, progress };
  }
  if (c.season !== playoffSeason(data)) return { status: null, progress: c.season > playoffSeason(data) ? `The ${c.season} season hasn't started` : "Needs the commissioner (that season's standings aren't loaded)" };
  if (c.kind === "team-wins") {
    const wins = regularSeasonRecord(data, c.team).w;
    const progress = `${wins} win${wins === 1 ? "" : "s"} so far`;
    if (c.op === "gte") return { status: wins >= c.value ? "met" : over ? "not-met" : null, progress };
    return { status: wins > c.value ? "not-met" : over ? "met" : null, progress };
  }
  const run = teamPlayoffRun(data, c.team);
  const target = pickConditionReachLevel[c.reach];
  const names = ["Not in the playoffs", "In the playoffs", "In the Divisional round", "In the Conference Championship", "In the Super Bowl", "Won the Super Bowl"];
  const progress = run.level === 0 && !run.decided ? "Season in progress" : names[run.level];
  return { status: run.level >= target ? "met" : (run.out || (run.decided && run.level === 0)) ? "not-met" : null, progress };
}

// Puts a pick back the way it was before its condition was applied.
function undoPickCondition(data, pick) {
  const c = pick.condition;
  if (!c?.applied || !c.before) return;
  if (c.before.currentOwner !== pick.currentOwner) moveConditionalPick(data, pick, c.before.currentOwner);
  pick.round = c.before.round;
  delete c.before;
  c.applied = false;
}
function moveConditionalPick(data, pick, toTeam) {
  const slot = (data.draftOrder || []).find((d) => d.pickId === pick.id);
  if (slot && slot.teamId !== toTeam) tradeDraftOrderPick(data, slot.year, slot.pick, toTeam);
  pick.currentOwner = toTeam;
}
// Marks a condition met / not met (or back to "pending") and applies the outcome to the pick.
function setPickConditionStatus(data, pick, status, by = "auto") {
  const c = pick.condition;
  if (!c) return false;
  undoPickCondition(data, pick);
  c.status = status;
  delete c.note;
  if (status === "pending") { delete c.resolved; delete c.resolvedAt; return true; }
  c.resolved = by;
  c.resolvedAt = new Date().toISOString();
  const back = c.fromTeam;
  const change = c.outcome === "round" ? (status === "met" ? { round: c.newRound } : null)
    : c.outcome === "return" ? (status === "met" && back ? { owner: back } : null)
    : (status === "not-met" && back ? { owner: back } : null);
  if (change && pickUsedInDraft(data, pick)) { c.note = "Already used in the draft, so the pick wasn't changed."; return true; }
  if (change) {
    c.before = { round: pick.round, currentOwner: pick.currentOwner };
    if (change.round) pick.round = change.round;
    if (change.owner && change.owner !== pick.currentOwner) moveConditionalPick(data, pick, change.owner);
    c.applied = true;
  }
  const what = !change ? "the pick stays as it is" : change.round ? `it's now a ${ordinalRound(change.round)}-round pick` : `it goes back to ${teamName(change.owner)}`;
  logTransaction(data, {
    type: "other", auto: true, teams: [...new Set([pick.currentOwner, c.before?.currentOwner, back].filter(Boolean))].slice(0, 3),
    player: `${pick.year} ${ordinalRound(c.before?.round || pick.round)}-round pick (${pick.originalTeam})`,
    details: `Conditional pick ${status === "met" ? "condition met" : "condition not met"}${by === "admin" ? " (set by the commissioner)" : ""}: ${describePickCondition(c)}. So ${what}.`
  });
  return true;
}
// A small block for pick tables: the rule, where it stands, and (for the commissioner) controls to settle it.
function pickConditionBlock(data, pick, { admin = false } = {}) {
  const c = pick.condition;
  const box = document.createElement("div");
  box.className = `pick-condition is-${c.status}`;
  const tag = document.createElement("span");
  tag.className = "pick-condition-tag";
  tag.textContent = c.status === "met" ? "Condition met" : c.status === "not-met" ? "Condition not met" : "Conditional";
  const rule = document.createElement("span");
  rule.className = "pick-condition-rule";
  rule.textContent = describePickCondition(c);
  box.append(tag, rule);
  const info = document.createElement("small");
  info.className = "pick-condition-progress";
  if (c.status === "pending") { try { info.textContent = pickConditionCheck(data, c).progress; } catch { info.textContent = ""; } }
  else info.textContent = `${c.resolved === "admin" ? "Set by the commissioner" : "Decided automatically"}${c.resolvedAt ? ` · ${new Date(c.resolvedAt).toLocaleDateString()}` : ""}${c.note ? ` · ${c.note}` : ""}`;
  if (info.textContent) box.append(info);
  if (admin) {
    const controls = document.createElement("span");
    controls.className = "pick-condition-controls";
    const status = document.createElement("select");
    status.dataset.field = "conditionStatus";
    status.setAttribute("aria-label", "Condition status");
    status.append(new Option(c.status === "pending" ? "Automatic (not decided yet)" : "Back to automatic", ""), new Option("Mark met", "met"), new Option("Mark not met", "not-met"));
    status.value = c.resolved === "admin" ? c.status : "";
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "workspace-button";
    remove.dataset.action = "remove-condition";
    remove.textContent = "Remove condition";
    controls.append(status, remove);
    box.append(controls);
  }
  return box;
}
// Removes a pick's condition, undoing anything it changed.
function removePickCondition(data, pick) {
  undoPickCondition(data, pick);
  delete pick.condition;
}

// Checks every pending conditional pick and settles the ones that are decided. Returns how many changed.
function evaluateConditionalPicks(data) {
  let count = 0;
  for (const pick of data.picks || []) {
    const c = pick.condition;
    if (!c || c.status !== "pending") continue;
    let result;
    try { result = pickConditionCheck(data, c); } catch { continue; }
    if (result.status && setPickConditionStatus(data, pick, result.status, "auto")) count += 1;
  }
  return count;
}

// ---- New league year: expiring contracts, RFA / ERFA tenders, rollover ----
// When a contract ends after season Y the player is (by accrued seasons once Y is over = his experience in Y + 1):
//   ERFA (fewer than 3): his team can offer an exclusive-rights tender, a 1-year deal at the Y+1 minimum for him;
//   RFA (exactly 3): his team can tender him at a level (1st round, 2nd round, original round) for a 1-year deal at that
//     level's amount (Admin sets the amounts for each league year);
//   UFA (4 or more, or experience unknown): no tender; re-sign him with an extension or he becomes a free agent.
// Teams put in tenders on their team page (Expiring Contracts) any time before the commissioner starts the new league
// year on the Admin page. Then tendered players get their Y+1 season, and everyone else whose contract ended goes into
// the free agent pool. data.tenders = [{ id, teamId, playerId, playerName, year (Y+1), kind: "erfa" | "rfa",
//   level: "erfa" | "first" | "second" | "original", amount, createdAt, status: "pending" | "applied" | "withdrawn" }]
// data.rfaTenderAmounts = { [year]: { first, second, original } }; data.leagueYearsStarted = [years rolled into].
const rfaTenderLevels = { first: "1st-round tender", second: "2nd-round tender", original: "Original-round tender" };
// Starting points only (close to the NFL's recent amounts); the commissioner sets each year's on the Admin page.
const defaultRfaTenderAmounts = { first: 7458000, second: 5346000, original: 3263000 };
const tenderStatuses = ["pending", "applied", "withdrawn"];
const tenderLevelOk = (kind, level) => (kind === "erfa" ? level === "erfa" : kind === "tag" ? Object.hasOwn(tagLevels, level) : Object.hasOwn(rfaTenderLevels, level));

// ---- Franchise and transition tags (CBA Article 10, overthecap.com/collective-bargaining-agreement/article/10) ----
// Each team can tag ONE of its players who'd otherwise be an unrestricted free agent each league year (a franchise OR a
// transition tag), in the same window as tenders (Expiring Contracts, until the commissioner starts the new league year).
// A tag is a tender with kind "tag" and level:
//   franchise  (non-exclusive franchise): 1 year at the greater of the top-5 cap hits at his position last season
//              (averaged) or 120% of his own last-season cap hit. Other teams can sign him to an offer sheet; his team
//              can match, or gets two 1st-round picks (this draft's and next year's) from the signing team.
//   exclusive  (exclusive franchise): the greater of the top-5 average for the new league year's cap hits or the
//              franchise amount. Only his team can negotiate with him.
//   transition: the greater of the top-10 average at his position or 120% of his last-season cap hit. Other teams can
//              make offer sheets; his team has a right of first refusal (match it), with no draft pick compensation.
// Third franchise tag on the same player by the same team (three years running): the greater of 144% of his last cap hit
// or the highest top-5 average at any position (the QB number, in practice).
// A tag can be withdrawn any time before he signs; he's then an unrestricted free agent. A tagged player can sign a
// multi-year deal with his team until July 15 (the Monday after, if that's a weekend); after that, only the 1-year tag.
// The tag amount is fully guaranteed when he signs it. Commissioners can override the position amounts on Admin
// (data.tagAmounts = { [year]: { [group]: { franchise?, exclusive?, transition? } } }).
const tagLevels = { franchise: "Franchise tag", exclusive: "Exclusive franchise tag", transition: "Transition tag" };
const tagGroups = [
  ["QB", "Quarterback", ["QB"]], ["RB", "Running back", ["RB", "HB", "FB"]], ["WR", "Wide receiver", ["WR"]], ["TE", "Tight end", ["TE"]],
  ["OL", "Offensive line", ["OL", "OT", "T", "LT", "RT", "OG", "G", "LG", "RG", "C", "IOL"]],
  ["DE", "Defensive end", ["DE", "LE", "RE", "EDGE", "ED", "LEDG", "REDG"]], ["DT", "Interior defensive line", ["DT", "NT", "IDL", "DL"]],
  ["LB", "Linebacker", ["LB", "OLB", "LOLB", "ROLB", "ILB", "MLB", "MIKE", "WILL", "SAM", "SLB", "WLB"]],
  ["CB", "Cornerback", ["CB", "DB", "NB"]], ["S", "Safety", ["S", "FS", "SS", "SAF"]], ["KP", "Kicker / punter", ["K", "P", "PK", "LS"]]
];
function tagGroupFor(position) {
  const first = String(position || "").toUpperCase().split(/[\s/,-]+/).find(Boolean) || "";
  return tagGroups.find(([, , list]) => list.includes(first))?.[0] || null;
}
function validTagAmounts(amounts) {
  if (amounts === undefined) return true;
  if (!amounts || typeof amounts !== "object" || Array.isArray(amounts)) return false;
  return Object.entries(amounts).every(([year, row]) => isIntegerInRange(Number(year), 2000, 2100) && row && typeof row === "object" && !Array.isArray(row) &&
    Object.entries(row).every(([g, v]) => tagGroups.some(([id]) => id === g) && v && typeof v === "object" &&
      Object.entries(v).every(([lvl, n]) => Object.hasOwn(tagLevels, lvl) && isIntegerInRange(n, 0, 999999999))));
}
// Average of the top `n` cap hits in `group` on the league's rosters for `year` (rounded to $1,000).
function tagTopAverage(data, group, year, n) {
  const hits = Object.values(data.teams || {}).flatMap((t) => t.roster || [])
    .filter((p) => isPlayerOnSeason(p, year) && !isVoidSeason(seasonEntry(p, year)) && tagGroupFor(seasonEntry(p, year)?.position || p.position) === group)
    .map((p) => capHitFor(seasonEntry(p, year))).filter((v) => v > 0).sort((a, b) => b - a).slice(0, n);
  return hits.length ? Math.round(hits.reduce((a, b) => a + b, 0) / hits.length / 1000) * 1000 : 0;
}
// The position amounts for tags applied for league year `next` (from the season before it): { franchise, exclusive, transition }.
function tagPositionAmounts(data, group, next) {
  const prior = next - 1;
  const franchise = tagTopAverage(data, group, prior, 5);
  const base = { franchise, exclusive: Math.max(franchise, seasons.includes(next) ? tagTopAverage(data, group, next, 5) : 0), transition: tagTopAverage(data, group, prior, 10) };
  const set = data.tagAmounts?.[next]?.[group] || {};
  return Object.fromEntries(Object.keys(tagLevels).map((k) => [k, Number.isInteger(set[k]) ? set[k] : base[k]]));
}
// How many times running this team has tagged him, counting this one (1 = first tag).
function tagCountFor(data, teamId, playerName, next) {
  const key = normalizePlayerName(playerName);
  let count = 1;
  for (let y = next - 1; y >= next - 5; y--) {
    const prev = (data.tenders || []).find((t) => t.kind === "tag" && t.status === "applied" && t.teamId === teamId && t.year === y && normalizePlayerName(t.playerName) === key);
    if (!prev) break;
    count++;
  }
  return count;
}
// What tagging `player` at `level` for league year `next` costs: { amount, group, position, prior, count, why } or { error }.
function tagAmountFor(data, player, teamId, level, next = closingLeagueYear(data) + 1) {
  const prior = next - 1;
  const entry = seasonEntry(player, prior);
  const group = tagGroupFor(entry?.position || player.position);
  if (!group) return { error: `${player.name}'s position (${entry?.position || "none"}) isn't one the tag covers.` };
  const pos = tagPositionAmounts(data, group, next);
  const last = capHitFor(entry);
  const count = tagCountFor(data, teamId, player.name, next);
  const r = (v) => Math.round(v / 1000) * 1000;
  const label = tagGroups.find(([id]) => id === group)[1];
  if (count >= 3 && level !== "transition") {
    const top = Math.max(...tagGroups.map(([g]) => tagPositionAmounts(data, g, next).franchise));
    const amount = Math.max(top, r(last * 1.44));
    return { amount, group, prior: last, count, why: `Third tag in a row: the greater of 144% of his ${prior} cap hit (${formatCurrency(r(last * 1.44))}) or the highest top-5 position average (${formatCurrency(top)}).` };
  }
  const posAmount = pos[level];
  const raise = r(last * 1.2);
  const amount = Math.max(posAmount, raise);
  const what = level === "transition" ? "top-10" : level === "exclusive" ? `top-5 (${next})` : "top-5";
  return { amount, group, prior: last, count, why: `The greater of the ${label.toLowerCase()} ${what} average (${formatCurrency(posAmount)}) or 120% of his ${prior} cap hit (${formatCurrency(raise)})${count === 2 ? "; second tag in a row" : ""}.` };
}
const teamTagFor = (data, teamId, year) => pendingTenders(data, year).find((t) => t.kind === "tag" && t.teamId === teamId) || null;
// A tagged player's multi-year deadline for league year `year`: July 15, or the Monday after if that's a weekend.
function tagLongTermDeadline(year) {
  const d = new Date(`${year}-07-15T12:00:00`);
  const day = d.getDay();
  if (day === 6) d.setDate(d.getDate() + 2); else if (day === 0) d.setDate(d.getDate() + 1);
  return localDateString(d);
}
const isExclusiveRestricted = (r) => Boolean(r) && (r.kind === "erfa" || (r.kind === "tag" && r.level === "exclusive"));
function validTenders(tenders) {
  if (tenders === undefined) return true;
  if (!Array.isArray(tenders) || tenders.length > 3000) return false;
  const teamIds = new Set(nflTeams.map(({ id }) => id));
  return tenders.every((t) => t && typeof t.id === "string" && teamIds.has(t.teamId) && typeof t.playerId === "string" &&
    typeof t.playerName === "string" && t.playerName.length <= 70 && isIntegerInRange(t.year, 2000, 2100) &&
    ["erfa", "rfa", "tag"].includes(t.kind) && tenderLevelOk(t.kind, t.level) &&
    isIntegerInRange(t.amount, 0, 999999999) && typeof t.createdAt === "string" && tenderStatuses.includes(t.status) &&
    (t.tagCount === undefined || isIntegerInRange(t.tagCount, 1, 10)));
}
function validRfaTenderAmounts(amounts) {
  if (amounts === undefined) return true;
  if (!amounts || typeof amounts !== "object" || Array.isArray(amounts)) return false;
  return Object.entries(amounts).every(([year, row]) => isIntegerInRange(Number(year), 2000, 2100) && row && typeof row === "object" &&
    Object.entries(row).every(([level, v]) => Object.hasOwn(rfaTenderLevels, level) && (v === null || isIntegerInRange(v, 0, 999999999))));
}
const validYearsStarted = (list) => list === undefined || (Array.isArray(list) && list.length <= 100 && list.every((y) => isIntegerInRange(y, 2000, 2100)));

// The season whose contracts are ending (the one being played or just finished) and the next one.
const closingLeagueYear = (data) => seasonInPlay(data) ?? currentLeagueYear();
const rfaTenderAmount = (data, year, level) => data.rfaTenderAmounts?.[year]?.[level] ?? defaultRfaTenderAmounts[level];
// { status: "erfa" | "rfa" | "ufa", accrued } for a player whose contract ends after `year`.
function expiringStatus(player, year) {
  const exp = projectedExperience(player, year) ?? seasonEntry(player, year)?.experience ?? player.experience;
  if (exp === null || exp === undefined || !Number.isFinite(Number(exp))) return { status: "ufa", accrued: null };
  const accrued = Number(exp) + 1;
  return { status: accrued <= 2 ? "erfa" : accrued === 3 ? "rfa" : "ufa", accrued };
}
// A player's free agent type, worked out automatically: { type: "ERFA" | "RFA" | "UFA" | null, accrued, lastYear, note, text, why }.
// Under contract: accrued seasons when his deal ends = his experience in its last season + 1 (experience now plus one per
// season left), so a rookie (0 years) on a 4-year deal is a UFA (4) and a UDFA on a 3-year deal an RFA (3), 2 years an ERFA.
// In the free agent pool: a tendered player is an ERFA / RFA for his team; everyone else is unrestricted (UFA).
// A hand-entered designation that isn't ERFA / RFA / UFA (Franchise Tag, Transition Tag…) is kept as a note.
const faTypeLevels = ["ERFA", "RFA", "UFA"];
const faTypeFromAccrued = (accrued) => (accrued <= 2 ? "ERFA" : accrued === 3 ? "RFA" : "UFA");
function faTypeInfo(player) {
  const manual = String(player?.faType || "").trim();
  const note = manual && !faTypeLevels.includes(manual.toUpperCase()) ? manual : "";
  const done = (type, accrued, lastYear, why) => ({ type, accrued, lastYear, note, why, text: type ? `${type}${note ? ` · ${note}` : ""}` : note });
  if (!player) return done(null, null, null, "");
  if (player.restricted) return player.restricted.kind === "tag" ? done("UFA", player.experience ?? null, null, `${tagLevels[player.restricted.level]} by ${player.restricted.teamId}`)
    : done(player.restricted.kind.toUpperCase(), player.experience ?? null, null, `Tendered by ${player.restricted.teamId}`);
  if (player.team === freeAgentTeamId) return done("UFA", player.experience ?? null, null, "Free agent without a tender: any team can sign him");
  const years = Array.isArray(player.activeSeasons) ? player.activeSeasons.filter((y) => seasons.includes(y) && !isVoidSeason(seasonEntry(player, y))) : [];
  if (!years.length) return done(null, null, null, "");
  const lastYear = Math.max(...years);
  const exp = projectedExperience(player, lastYear);
  if (exp === null || exp === undefined || !Number.isFinite(Number(exp))) return done(null, null, lastYear, "Set his years of experience to work out his free agent type");
  const accrued = Number(exp) + 1;
  return done(faTypeFromAccrued(accrued), accrued, lastYear, `${accrued} accrued season${accrued === 1 ? "" : "s"} when his deal ends after ${lastYear}`);
}

// Players under contract for `year` but not `year + 1` (not retired): [{ teamId, player, status, accrued }].
function expiringContracts(data, year = closingLeagueYear(data), teamId = null) {
  const out = [];
  for (const [id, team] of Object.entries(data.teams || {})) {
    if (teamId && id !== teamId) continue;
    for (const player of team.roster || []) {
      if (!isContractSeason(player, year) || isContractSeason(player, year + 1) || isRetiredPlayer(player)) continue;
      out.push({ teamId: id, player, ...expiringStatus(player, year) });
    }
  }
  return out;
}
const pendingTenders = (data, year = null) => (data.tenders || []).filter((t) => t.status === "pending" && (year === null || t.year === year));
const tenderFor = (data, playerId, year) => pendingTenders(data, year).find((t) => t.playerId === playerId) || null;
// The ERFA tender: the next year's minimum for his accrued seasons. { amount } or { error }.
function erfaTenderAmount(data, player, year) {
  const accrued = expiringStatus(player, year - 1).accrued;
  const tier = minimumTierFor(accrued);
  const amount = tier ? data.minimumSalaries?.[year]?.[tier] : null;
  if (amount === null || amount === undefined) return { error: `The ${year} minimum salary for ${tier ? minimumTierLabel(tier) : "his experience"} isn't set, so the ERFA tender can't be priced. The commissioner sets it on Admin › League Cap Directory.` };
  return { amount };
}
// A team tenders one of its expiring players for next season. Returns { tender } or { error }.
function submitTender(data, teamId, player, level) {
  const year = closingLeagueYear(data) + 1;
  if (!seasons.includes(year)) return { error: `The ${year} salary sheet isn't part of this site yet.` };
  if (isLeagueYearStarted(data, year)) return { error: `The ${year} league year has already started.` };
  if (!leagueYearReady(data)) return { error: `Tenders for ${year} open during the ${year - 1} league year.` };
  const expiring = expiringContracts(data, year - 1, teamId).find((e) => e.player.id === player.id);
  if (!expiring) return { error: `${player.name}'s contract doesn't end after ${year - 1}.` };
  const isTag = Object.hasOwn(tagLevels, level);
  if (isTag) {
    if (expiring.status !== "ufa") return { error: `Only players who'd be unrestricted free agents can be tagged; ${player.name} would be an ${expiring.status.toUpperCase()}, so tender him instead.` };
    const used = teamTagFor(data, teamId, year);
    if (used && used.playerId !== player.id) return { error: `The ${teamName(teamId)} already tagged ${used.playerName} for ${year}. A team gets one tag a year: remove that one first.` };
    const priced = tagAmountFor(data, player, teamId, level, year);
    if (priced.error) return priced;
    if (!Array.isArray(data.tenders)) data.tenders = [];
    const old = tenderFor(data, player.id, year);
    if (old) old.status = "withdrawn";
    const tender = { id: newRecordId("tender"), teamId, playerId: player.id, playerName: player.name.slice(0, 70), year, kind: "tag", level, amount: priced.amount, tagCount: Math.min(10, priced.count), createdAt: new Date().toISOString(), status: "pending" };
    data.tenders.push(tender);
    return { tender, replaced: Boolean(old), why: priced.why };
  }
  if (expiring.status === "ufa") return { error: `${player.name} will be an unrestricted free agent, so he can't be tendered. Re-sign him with an extension, or tag him.` };
  const kind = expiring.status;
  if (kind === "erfa" && level !== "erfa") level = "erfa";
  if (kind === "rfa" && !Object.hasOwn(rfaTenderLevels, level)) return { error: "Choose a tender level." };
  let amount;
  if (kind === "erfa") { const r = erfaTenderAmount(data, player, year); if (r.error) return r; amount = r.amount; }
  else amount = rfaTenderAmount(data, year, level);
  if (!Array.isArray(data.tenders)) data.tenders = [];
  const old = tenderFor(data, player.id, year);
  if (old) old.status = "withdrawn";
  const tender = { id: newRecordId("tender"), teamId, playerId: player.id, playerName: player.name.slice(0, 70), year, kind, level, amount, createdAt: new Date().toISOString(), status: "pending" };
  data.tenders.push(tender);
  if (data.tenders.length > 3000) data.tenders = data.tenders.filter((t) => t.status === "pending").concat(data.tenders.filter((t) => t.status !== "pending").slice(-2000));
  return { tender, replaced: Boolean(old) };
}
function withdrawTender(data, tenderId) {
  const t = (data.tenders || []).find((x) => x.id === tenderId && x.status === "pending");
  if (t) t.status = "withdrawn";
  return t || null;
}
const tenderLabel = (t) => (t.kind === "erfa" ? "ERFA tender" : t.kind === "tag" ? `${tagLevels[t.level]}${t.tagCount > 1 ? ` (${ordinalNumber(t.tagCount)} year)` : ""}` : rfaTenderLevels[t.level]);
const ordinalNumber = (n) => `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;
const isLeagueYearStarted = (data, year) => (data.leagueYearsStarted || []).includes(year);
// The next league year can be started (and tendered for) once the season ending is the calendar's league year or
// earlier: e.g. 2027 can be started any time from the 2026 league year on, but 2028 not until the 2027 one.
const leagueYearReady = (data) => closingLeagueYear(data) <= currentLeagueYear();

// What starting the next league year will do (for the Admin preview), without changing anything.
function leagueYearPlan(data) {
  const year = closingLeagueYear(data), next = year + 1;
  const expiring = expiringContracts(data, year);
  const tendered = [], toFreeAgency = [];
  for (const e of expiring) {
    const t = tenderFor(data, e.player.id, next);
    if (t && t.teamId === e.teamId) tendered.push({ ...e, tender: t }); else toFreeAgency.push(e);
  }
  return { year, next, expiring, tendered, toFreeAgency, started: isLeagueYearStarted(data, next), ready: leagueYearReady(data), inRange: seasons.includes(next),
    archiveStandings: data.standings?.season === year && Object.keys(data.standings?.teams || {}).length > 0 };
}

// Starts the next league year. tables = this season's stat tables (from Season Stats) to save to the record book.
// Returns { error } or a summary { year, next, tendered, freeAgents, archived }.
function startNextLeagueYear(data, { tables = null } = {}) {
  const plan = leagueYearPlan(data);
  const { year, next } = plan;
  if (!plan.inRange) return { error: `The ${next} salary sheet isn't part of this site yet.` };
  if (plan.started) return { error: `The ${next} league year has already been started.` };
  if (!plan.ready) return { error: `The ${next} league year can't be started until the ${year} league year (March 1, ${year}).` };
  // 1. Every box score keeps the season it belongs to.
  for (const g of data.games || []) if (!isIntegerInRange(g.season, 2000, 2100)) g.season = boxSeason(data, g).season;
  // 2. History: this season's records and stats.
  const archived = [];
  if (plan.archiveStandings) {
    const rows = {};
    for (const { id } of nflTeams) { const r = regularSeasonRecord(data, id); rows[id] = { w: Math.min(20, r.w || 0), l: Math.min(20, r.l || 0), t: Math.min(20, r.t || 0) }; }
    data.seasonRecords = { ...(data.seasonRecords || {}), [year]: { ...rows, ...(data.seasonRecords?.[year] || {}) } };
    archived.push("team records");
  }
  // Who ran each team this season (kept so later staff changes don't rewrite it).
  if (!data.ownerHistory?.[year]) {
    const row = {};
    for (const { id } of nflTeams) { const staff = currentTeamStaff(data, id).slice(0, 6); if (staff.length) row[id] = staff; }
    if (Object.keys(row).length) { data.ownerHistory = { ...(data.ownerHistory || {}), [year]: row }; archived.push("team owners"); }
  }
  if (tables && Object.keys(tables).length) {
    const saved = data.careerSeasons?.[year]?.tables || {};
    data.careerSeasons = { ...(data.careerSeasons || {}), [year]: { tables: { ...saved, ...tables } } };
    archived.push("season stats");
  }
  if (data.playoffSeeds?.season === year || !data.playoffSeeds) archived.push("the playoff bracket (kept with its box scores)");
  // 3. Expiring contracts: tenders become next season's deal; everyone else becomes a free agent.
  const tenderedNames = [], freeAgents = [];
  // Everyone goes into the free agent pool; tendered players are marked restricted (ERFA / RFA) for their team.
  const poolEntries = new Map((data.contractPlayers || []).filter((p) => p.team === freeAgentTeamId).map((p) => [normalizePlayerName(p.name), p]));
  const toPool = (player) => {
    const key = normalizePlayerName(player.name);
    if (!poolEntries.has(key)) {
      const prev = seasonEntry(player, year);
      const exp = prev.experience ?? player.experience;
      poolEntries.set(key, addFreeAgent(data, { playerName: player.name, position: prev.position || player.position, experience: exp == null ? null : Math.min(40, exp + 1), profile: player.profile, birthDate: player.birthDate }));
    }
    return poolEntries.get(key);
  };
  for (const { teamId, player, tender } of plan.tendered) {
    const entry = toPool(player);
    entry.restricted = { kind: tender.kind, teamId, level: tender.level, amount: tender.amount, year: next, tenderId: tender.id };
    if (tender.kind === "tag" && tender.tagCount) entry.restricted.tagCount = tender.tagCount;
    tender.status = "applied";
    tenderedNames.push({ teamId, name: player.name, label: tenderLabel(tender), amount: tender.amount });
  }
  for (const { teamId, player } of plan.toFreeAgency) {
    const entry = toPool(player);
    delete entry.restricted;
    freeAgents.push({ teamId, name: player.name });
  }
  // Tenders for players who weren't expiring any more (extended, released) just lapse.
  for (const t of pendingTenders(data, next)) t.status = "withdrawn";
  // 4. Fresh season: standings and Season Stats for the new year; the current week and phase go back to automatic.
  data.standings = { season: next, teams: {} };
  data.stats = { season: next, tables: {} };
  delete data.playoffSeeds;
  delete data.currentWeek;
  delete data.leaguePhase;
  data.leagueYearsStarted = [...new Set([...(data.leagueYearsStarted || []), next])].sort((a, b) => a - b).slice(-100);
  // Void years reaching the new league year (deals not extended) become its dead cap.
  accelerateDueVoidYears(data, next);
  // 5. Log it, team by team.
  for (const { id } of nflTeams) {
    const t = tenderedNames.filter((x) => x.teamId === id), f = freeAgents.filter((x) => x.teamId === id);
    if (!t.length && !f.length) continue;
    logTransaction(data, { type: "other", auto: true, teams: [id], player: `${next} league year`,
      details: [t.length ? `Tendered or tagged, now restricted free agents: ${t.map((x) => `${x.name} (${x.label}, ${formatCurrency(x.amount)})`).join("; ")}.` : "",
        f.length ? `Contracts ended, now free agents: ${f.map((x) => x.name).join(", ")}.` : ""].filter(Boolean).join(" ").slice(0, 1900) });
  }
  return { year, next, tendered: tenderedNames, freeAgents, archived };
}

// ---- Restricted free agents: tendered ERFAs / RFAs in the free agent pool ----
// When the league year starts, tendered players go into the pool with entry.restricted =
//   { kind: "erfa" | "rfa", teamId (who tendered him), level, amount, year, tenderId? }.
// ERFA: only his team may make him an offer. RFA: any team may; when the commissioner accepts another team's offer it
// becomes an offer sheet (offer.status "matching", offer.matchTeam). His team matches (he signs with them on those terms,
// "matched") or declines (he signs with the offering team, "accepted", and that team sends draft-pick compensation:
// 1st-round tender → its 1st, 2nd-round → its 2nd, original-round → the round he was drafted in; none if undrafted).
// Anyone still unsigned signs his tender with his team (signTender / signAllTenders, on Admin › Free Agent Offers).
function validRestricted(r) {
  return Boolean(r) && typeof r === "object" && ["erfa", "rfa", "tag"].includes(r.kind) && nflTeams.some(({ id }) => id === r.teamId) &&
    tenderLevelOk(r.kind, r.level) && isIntegerInRange(r.amount, 0, 999999999) &&
    isIntegerInRange(r.year, 2000, 2100) && (r.tenderId === undefined || typeof r.tenderId === "string") && (r.tagCount === undefined || isIntegerInRange(r.tagCount, 1, 10));
}
const restrictedLabel = (r) => (r.kind === "erfa" ? `ERFA · ${r.teamId} exclusive rights` : r.kind === "tag" ? `${tagLevels[r.level]} · ${r.teamId}` : `RFA · ${r.teamId} ${rfaTenderLevels[r.level].toLowerCase()}`);
const restrictedFreeAgents = (data, teamId = null) => (data.contractPlayers || [])
  .filter((p) => p.team === freeAgentTeamId && p.restricted && !isRetiredPlayer(p) && (!teamId || p.restricted.teamId === teamId));
const matchingOffers = (data, teamId = null) => (data.faOffers || []).filter((o) => o.status === "matching" && (!teamId || o.matchTeam === teamId));
const matchingOfferFor = (data, playerId) => matchingOffers(data).find((o) => o.playerId === playerId) || null;
// Why `teamId` can't make `player` an offer right now, or null.
function restrictedOfferError(data, player, teamId, terms = null) {
  const r = player?.restricted;
  if (!r) return null;
  if (matchingOfferFor(data, player.id)) return `${player.name} has signed an offer sheet; the ${teamName(r.teamId)} are deciding whether to match it.`;
  if (r.kind === "erfa" && teamId !== r.teamId) return `${player.name} is an exclusive-rights free agent: only the ${teamName(r.teamId)} can make him an offer.`;
  if (r.kind === "tag" && r.level === "exclusive" && teamId !== r.teamId) return `${player.name} has the ${teamName(r.teamId)}' exclusive franchise tag: only they can negotiate with him.`;
  if (r.kind === "tag" && teamId === r.teamId && terms && Number(terms.years) > 1 && localDateString() > tagLongTermDeadline(r.year))
    return `Tagged players can only sign a multi-year deal until ${tagLongTermDeadline(r.year)}. After that, ${player.name} can only sign his 1-year tag.`;
  return null;
}
// The draft round owed when an RFA offer sheet isn't matched, or null (original-round tender on an undrafted player).
function rfaCompensationRound(entry) {
  const r = entry.restricted;
  if (!r || r.kind !== "rfa") return null;
  if (r.level === "first") return 1;
  if (r.level === "second") return 2;
  const round = Number(entry.profile?.draftRound);
  return Number.isInteger(round) && round >= 1 && round <= 7 ? round : null;
}
// Picks owed when an offer sheet isn't matched: [{ round, year }] (RFA: one pick; franchise tag: two 1sts; transition: none).
function offerSheetCompensation(entry) {
  const r = entry.restricted;
  if (!r) return [];
  if (r.kind === "tag") return r.level === "franchise" ? [{ round: 1, year: r.year }, { round: 1, year: r.year + 1 }] : [];
  const round = rfaCompensationRound(entry);
  return round ? [{ round, year: r.year }] : [];
}
const rfaCompensationText = (entry) => {
  if (entry.restricted?.kind === "tag") return entry.restricted.level === "franchise"
    ? `two 1st-round picks (${entry.restricted.year} and ${entry.restricted.year + 1})` : "no draft picks (a transition tag is a right to match only)";
  const round = rfaCompensationRound(entry);
  return round ? `a ${entry.restricted.year} round ${round} pick` : "no draft pick (undrafted, original-round tender)";
};
// The offering team's own pick in that round of the league year's draft (or the next one) that it can still send.
function compensationPick(data, teamId, year, round) {
  for (const y of [year, year + 1]) {
    const pick = (data.picks || []).find((p) => p.currentOwner === teamId && p.year === y && p.round === round && !p.compensatory &&
      p.condition?.status !== "pending" && !pickUsedInDraft(data, p));
    if (pick) return pick;
  }
  return null;
}
// Commissioner accepted another team's offer for an RFA: it becomes an offer sheet his team can match.
function startOfferSheet(data, offer, entry) {
  const now = new Date().toISOString();
  Object.assign(offer, { status: "matching", matchTeam: entry.restricted.teamId, decidedAt: now, decisionNote: `Offer sheet signed; the ${entry.restricted.teamId} can match it` });
  for (const other of pendingFaOffers(data).filter((o) => o.playerId === offer.playerId && o.id !== offer.id))
    Object.assign(other, { status: "declined", decidedAt: now, decisionNote: `${offer.playerName} signed an offer sheet with ${offer.teamId}` });
}
// His team matches (match = true) or lets him go. Returns { error } or { match, teamId, pickNote }.
function resolveOfferSheet(data, offerId, match) {
  const offer = matchingOffers(data).find((o) => o.id === offerId);
  if (!offer) return { error: "That offer sheet was already decided." };
  const entry = (data.contractPlayers || []).find((p) => p.id === offer.playerId && p.team === freeAgentTeamId);
  if (!entry) return { error: `${offer.playerName} is no longer a free agent.` };
  const holder = entry.restricted?.teamId || offer.matchTeam;
  const year = entry.restricted?.year || faSigningYear(data);
  const owed = match ? [] : offerSheetCompensation(entry);
  const round = owed[0]?.round ?? null;
  const position = String(entry.position || "").slice(0, 8);
  const signTo = match ? holder : offer.teamId;
  const kindText = entry.restricted?.kind === "tag" ? tagLevels[entry.restricted.level].toLowerCase() : "RFA";
  const txn = signFreeAgent(data, entry.id, signTo, offer, localDateString(), match ? ` · matched the ${offer.teamId} offer sheet (${kindText})` : ` · ${kindText} offer sheet; the ${holder} didn't match`);
  if (!txn) return { error: `${offer.playerName} couldn't be signed.` };
  let pickNote = "";
  if (!match) {
    if (owed.length) {
      const notes = [];
      const sent = new Set();
      for (const o of owed) {
        const pick = [o.year, o.year + 1].map((y) => (data.picks || []).find((p) => p.currentOwner === offer.teamId && p.year === y && p.round === o.round && !p.compensatory &&
          p.condition?.status !== "pending" && !pickUsedInDraft(data, p) && !sent.has(p))).find(Boolean);
        if (pick) {
          sent.add(pick);
          pick.currentOwner = holder;
          pick.note = `${kindText === "RFA" ? "RFA" : "Tag"} compensation for ${offer.playerName}`.slice(0, pickNoteMaxLength);
          notes.push(`its ${pick.year} round ${o.round} pick`);
        } else notes.push(`a round ${o.round} pick it doesn't have (move one on Draft Picks)`);
      }
      pickNote = `${offer.teamId} sent ${holder} ${notes.join(" and ")}`;
    } else pickNote = entry.restricted?.kind === "tag" ? "no draft pick compensation (transition tag)" : "no draft pick compensation (undrafted, original-round tender)";
    logTransaction(data, { type: "other", teams: [offer.teamId, holder], player: offer.playerName, details: `${kindText === "RFA" ? "RFA" : "Tag"} compensation: ${pickNote}.` });
  }
  Object.assign(offer, { status: match ? "matched" : "accepted", decidedAt: new Date().toISOString(),
    decisionNote: (match ? `Matched by ${holder}` : `${holder} didn't match; ${pickNote}`).slice(0, faOfferLimits.decisionNote) });
  if (position) offer.position = position;
  return { match, teamId: signTo, pickNote };
}
// Signs a restricted free agent to his tender with the team that tendered him. Returns { error } or { teamId, amount, name }.
function signTender(data, playerId, date = localDateString()) {
  const entry = restrictedFreeAgents(data).find((p) => p.id === playerId);
  if (!entry) return { error: "He's no longer a restricted free agent." };
  if (matchingOfferFor(data, playerId)) return { error: `${entry.name} has an offer sheet waiting; his team has to match it or let him go first.` };
  const r = entry.restricted, name = entry.name;
  const label = r.kind === "erfa" ? "ERFA tender" : r.kind === "tag" ? tagLevels[r.level] : rfaTenderLevels[r.level];
  // A signed tag is fully guaranteed (Article 10 §2(c), §4(c)).
  const terms = r.kind === "tag" ? { years: 1, totalValue: r.amount, guaranteed: r.amount } : { years: 1, totalValue: r.amount };
  if (!signFreeAgent(data, playerId, r.teamId, terms, date, ` · signed his ${label.toLowerCase()}`)) return { error: `${name} couldn't be signed.` };
  const now = new Date().toISOString();
  for (const o of pendingFaOffers(data).filter((x) => x.playerId === playerId))
    Object.assign(o, { status: "declined", decidedAt: now, decisionNote: `${name} signed his tender with ${r.teamId}` });
  return { teamId: r.teamId, amount: r.amount, name };
}
// Every restricted free agent without an offer sheet waiting signs his tender. Returns [{ teamId, amount, name }].
function signAllTenders(data) {
  return restrictedFreeAgents(data).filter((p) => !matchingOfferFor(data, p.id)).map((p) => signTender(data, p.id)).filter((r) => !r.error);
}
// His team pulls the tender: he stays in the pool as an unrestricted free agent.
function releaseRestrictedRights(data, playerId, teamId) {
  const entry = restrictedFreeAgents(data, teamId).find((p) => p.id === playerId);
  if (!entry) return { error: "He's no longer your restricted free agent." };
  if (matchingOfferFor(data, playerId)) return { error: `${entry.name} has an offer sheet waiting; match it or let him go instead.` };
  delete entry.restricted;
  return { name: entry.name };
}
// The season a signing starts: this league year, or the new one if the commissioner has started it early.
function faSigningYear(data) {
  const year = Math.max(currentLeagueYear(), ...((data?.leagueYearsStarted || []).filter((y) => seasons.includes(y))));
  return seasons.includes(year) ? year : seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0];
}

// ---- 5th-year options (first-round picks) ----
// A first-round pick's rookie deal can be extended one season by his team. The amount depends on his tier, which the
// commissioner sets from his first three seasons (overthecap.com/fifth-year-option-projections):
//   basic     — none of the below: avg of the 3rd–25th highest salaries at his position
//   playtime  — 75%+ snaps in 2 of 3 seasons, 75%+ average, or 50%+ in all three: avg of the 3rd–20th highest
//   proBowl1  — one Pro Bowl on the original ballot: the transition tender
//   proBowl2  — two or three original-ballot Pro Bowls: the franchise tender
// Exercising makes the option season fully guaranteed, and his 4th-year base salary becomes guaranteed too.
// data.fifthYearAmounts = { [group]: { basic, playtime, proBowl1, proBowl2 } } (commissioner overrides of the defaults)
// data.fifthYearTiers = { [playerId]: tier }
// data.fifthYearOptions = [{ id, playerId, playerName, teamId, year (option season), tier, amount, status: "exercised" | "declined", date }]
const fifthYearTiers = { basic: "Basic", playtime: "Playtime", proBowl1: "1 Pro Bowl", proBowl2: "2+ Pro Bowls" };
const fifthYearGroups = [
  ["QB", "QB", ["QB"]], ["RB", "RB", ["RB", "HB", "FB"]], ["WR", "WR", ["WR"]], ["TE", "TE", ["TE"]],
  ["OL", "OL", ["OL", "OT", "T", "LT", "RT", "OG", "G", "LG", "RG", "C", "IOL"]],
  ["DE", "DE / EDGE", ["DE", "LE", "RE", "EDGE", "ED"]], ["DT", "DT / IDL", ["DT", "NT", "IDL", "DL"]],
  ["OLB", "OLB", ["OLB", "LOLB", "ROLB", "SAM", "WILL", "SLB", "WLB"]], ["ILB", "ILB", ["ILB", "MLB", "MIKE", "LB", "WLB"]],
  ["CB", "CB", ["CB", "DB", "NB"]], ["S", "Safety", ["S", "FS", "SS", "SAF"]], ["ST", "K / P", ["K", "P", "LS", "PK"]]
];
// overthecap.com's projections (2024 first-round class); groups it doesn't list come from this league's salaries.
const fifthYearOtc = {
  QB: [25532000, 29684000, 43761000, 50308000], WR: [17164000, 18920000, 26544000, 30914000], OL: [20910000, 22156000, 27302000, 30076000],
  TE: [9346000, 10376000, 14630000, 17350000], DE: [14244000, 15972000, 23367000, 27958000], DT: [14776000, 16378000, 24137000, 29521000],
  OLB: [16390000, 17882000, 25003000, 29902000], CB: [13052000, 14254000, 19569000, 23132000]
};
function fifthYearGroupFor(position) {
  const first = String(position || "").toUpperCase().split(/[\s/,-]+/).find(Boolean) || "";
  return fifthYearGroups.find(([, , list]) => list.includes(first))?.[0] || null;
}
// From the league's own cap hits this season at that position: 3rd–25th avg, 3rd–20th avg, top-10 avg, top-5 avg.
function fifthYearFromLeague(data, group, year = faSigningYear(data)) {
  const hits = Object.values(data.teams || {}).flatMap((t) => t.roster || [])
    .filter((p) => isPlayerOnSeason(p, year) && fifthYearGroupFor(seasonEntry(p, year).position || p.position) === group)
    .map((p) => capHitFor(seasonEntry(p, year))).sort((a, b) => b - a);
  const avg = (from, to) => { const s = hits.slice(from - 1, to); return s.length ? Math.round(s.reduce((a, b) => a + b, 0) / s.length / 1000) * 1000 : 0; };
  return [avg(3, 25), avg(3, 20), avg(1, 10), avg(1, 5)];
}
function fifthYearAmounts(data, group) {
  const base = fifthYearOtc[group] || fifthYearFromLeague(data, group);
  const keys = Object.keys(fifthYearTiers);
  const set = data.fifthYearAmounts?.[group] || {};
  return Object.fromEntries(keys.map((k, i) => [k, Number.isInteger(set[k]) ? set[k] : base[i]]));
}
const fifthYearDefaultSource = (group) => (fifthYearOtc[group] ? "overthecap.com" : "league salaries");
function validFifthYearData(data) {
  const a = data.fifthYearAmounts, t = data.fifthYearTiers, o = data.fifthYearOptions;
  if (a !== undefined && (!a || typeof a !== "object" || Array.isArray(a) || !Object.entries(a).every(([g, row]) => fifthYearGroups.some(([id]) => id === g) && row && typeof row === "object" &&
    Object.entries(row).every(([k, v]) => Object.hasOwn(fifthYearTiers, k) && isIntegerInRange(v, 0, 999999999))))) return false;
  if (t !== undefined && (!t || typeof t !== "object" || Array.isArray(t) || Object.keys(t).length > 5000 || !Object.values(t).every((v) => Object.hasOwn(fifthYearTiers, v)))) return false;
  if (o !== undefined && (!Array.isArray(o) || o.length > 5000 || !o.every((x) => x && typeof x.id === "string" && typeof x.playerId === "string" &&
    typeof x.playerName === "string" && x.playerName.length <= 80 && nflTeams.some(({ id }) => id === x.teamId) && isIntegerInRange(x.year, 2000, 2100) &&
    Object.hasOwn(fifthYearTiers, x.tier) && isIntegerInRange(x.amount, 0, 999999999) && ["exercised", "declined"].includes(x.status) && typeof x.date === "string"))) return false;
  return true;
}
// His draft year and round: the profile, else the NFL roster snapshot (nfl-experience.js) by name.
function fifthYearDraftInfo(player, teamId) {
  const profile = player.profile || {};
  if (Number.isInteger(Number(profile.draftRound)) && profile.draftRound) return { year: Number(profile.draftYear) || null, round: Number(profile.draftRound), pick: profile.draftPick || null };
  // Went undrafted in the league: a draft year with the round and pick left blank on purpose (not the NFL's draft).
  if (profile.undrafted) return { year: Number(profile.draftYear) || null, round: null, pick: null, undrafted: true };
  try {
    const match = matchNflExperience(player.name, player.position || "", teamId);
    const r = match?.record;
    if (r && r.draftRound) return { year: Number(r.draftYear) || null, round: Number(r.draftRound), pick: r.draftPick || null };
  } catch { /* no snapshot on this page */ }
  return { year: Number(profile.draftYear) || null, round: null, pick: null };
}
// The decision window for a player whose rookie deal ends after `lastYear` (his 4th season): it opens once his 3rd
// regular season (lastYear − 1) is over and closes on the deadline (data.fifthYearDeadline "MM-DD", default May 1) of
// the offseason heading into year 4 (the deadline day is the last day to decide). Returns { state: "early" | "open" | "closed", deadline: "YYYY-MM-DD", text }.
const fifthYearDeadlineDefault = "05-01";
const validFifthYearDeadline = (v) => v === undefined || (typeof v === "string" && /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v));
function regularSeasonOver(data, season, now = new Date()) {
  if (faSigningYear(data) > season || currentLeagueYear(now) > season) return true;
  if (playoffSeason(data) !== season) return false;
  if (leaguePhase(data, now).id === "postseason") return true;
  return nflTeams.every(({ id }) => { const r = regularSeasonRecord(data, id); return r.w + r.l + r.t >= regularSeasonGames; });
}
function fifthYearWindow(data, lastYear, now = new Date()) {
  const deadline = `${lastYear}-${validFifthYearDeadline(data.fifthYearDeadline) && data.fifthYearDeadline ? data.fifthYearDeadline : fifthYearDeadlineDefault}`;
  const deadlineText = new Date(`${deadline}T12:00:00`).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
  if (localDateString(now) > deadline) return { state: "closed", deadline, deadlineText, text: `The deadline (${deadlineText}) has passed.` };
  if (!regularSeasonOver(data, lastYear - 1, now)) return { state: "early", deadline, deadlineText, text: `Opens when the ${lastYear - 1} regular season ends (his 3rd season); decide by ${deadlineText}.` };
  return { state: "open", deadline, deadlineText, text: `Decide by ${deadlineText}.` };
}
const fifthYearDecision = (data, playerId) => (data.fifthYearOptions || []).find((o) => o.playerId === playerId) || null;
const fifthYearTierFor = (data, playerId) => data.fifthYearTiers?.[playerId] || "basic";
// His projected tier from his first three seasons (draftYear … draftYear + 2), by the rules above:
//   Pro Bowls: League History › Awards entries named "Pro Bowl" for him in those seasons (plus the Pro Bowl mark on
//     PPE / Award Race), and snap %: the ones entered on Proven Performance Escalators, else the share of his team's
//     games he appears in the box scores (an estimate; real snap counts aren't tracked).
// { tier, proBowls, snaps: [3 × pct|null], estimated: [3 × bool], why }
function fifthYearProjection(data, player, draftYear, cache = {}) {
  const years = [draftYear, draftYear + 1, draftYear + 2];
  const name = normalizePlayerName(player.name);
  const pbSeasons = new Set((data.awards || []).filter((a) => /pro\s*bowl/i.test(a.award) && years.includes(a.season) && normalizePlayerName(a.winner) === name).map((a) => a.season));
  let proBowls = pbSeasons.size;
  if (!proBowls && data.ppe?.inputs?.[player.id]?.proBowl) proBowls = 1;
  const entered = data.ppe?.inputs?.[player.id]?.snaps || [];
  const snaps = [], estimated = [];
  years.forEach((y, i) => {
    if (typeof entered[i] === "number") { snaps.push(entered[i]); estimated.push(false); return; }
    let est = null;
    try { est = ppeGamesShare(data, player.name, y, cache)?.pct ?? null; } catch { /* no box scores */ }
    snaps.push(est); estimated.push(est !== null);
  });
  const known = snaps.filter((n) => typeof n === "number");
  const playtime = known.filter((n) => n >= 75).length >= 2 || (known.length === 3 && known.reduce((a, b) => a + b, 0) / 3 >= 75) ||
    (known.length === 3 && known.every((n) => n >= 50));
  const tier = proBowls >= 2 ? "proBowl2" : proBowls === 1 ? "proBowl1" : playtime ? "playtime" : "basic";
  const snapText = snaps.map((n, i) => (n === null ? "–" : `${n}%${estimated[i] ? "*" : ""}`)).join(" / ");
  const why = `${proBowls ? `${proBowls} Pro Bowl${proBowls === 1 ? "" : "s"}${pbSeasons.size ? ` (${[...pbSeasons].sort().join(", ")})` : ""}` : "No Pro Bowls"} · snaps ${years.join("/")}: ${snapText}`;
  return { tier, proBowls, snaps, estimated, why };
}
// The draft class whose options are being decided now: the window closes on the deadline (default May 1) of year O,
// for the class drafted in O − 3 (their 3rd season ended the fall before). Dec 2026 → O = 2027 → the 2024 class.
function fifthYearClassYear(data, now = new Date()) {
  const mmdd = validFifthYearDeadline(data.fifthYearDeadline) && data.fifthYearDeadline ? data.fifthYearDeadline : fifthYearDeadlineDefault;
  const y = now.getFullYear();
  return (localDateString(now) <= `${y}-${mmdd}` ? y : y + 1) - 3;
}
// Players sharing a draft slot (same year, round and pick): one of them has the wrong draft details.
// [{ year, round, pick, players: [{ player, teamId }] }]
function draftSlotDuplicates(data) {
  const by = new Map();
  for (const t of nflTeams) for (const player of data.teams[t.id]?.roster || []) {
    if (isRetiredPlayer(player)) continue;
    const d = fifthYearDraftInfo(player, t.id);
    if (!d.year || !d.round || !d.pick) continue;
    const key = `${d.year}-${d.round}-${d.pick}`;
    if (!by.has(key)) by.set(key, { year: d.year, round: d.round, pick: Number(d.pick), players: [] });
    by.get(key).players.push({ player, teamId: t.id });
  }
  return [...by.values()].filter((g) => g.players.length > 1).sort((a, b) => b.year - a.year || a.round - b.round || a.pick - b.pick);
}
// This team's players with a 5th-year option to decide (or decided): this cycle's class only (fifthYearClassYear),
// first-round picks, plus any decision already made for that class.
// [{ player, lastYear, optionYear, group, tier, amount, decision, placeholder }]
function fifthYearCandidates(data, teamId) {
  const classYear = fifthYearClassYear(data);
  const out = [];
  const projCache = {};
  for (const player of data.teams[teamId]?.roster || []) {
    if (isRetiredPlayer(player)) continue;
    const real = player.activeSeasons.filter((y) => !isFifthYearOption(seasonEntry(player, y)) && !isVoidSeason(seasonEntry(player, y)));
    const placeholder = player.activeSeasons.find((y) => isFifthYearOption(seasonEntry(player, y))) ?? null;
    if (!real.length) continue;
    const lastYear = Math.max(...real);
    const optionYear = lastYear + 1;
    const decision = fifthYearDecision(data, player.id);
    const draft = fifthYearDraftInfo(player, teamId);
    const eligible = draft.round === 1 && draft.year === classYear;
    if (!eligible && !(decision && decision.year === classYear + 4)) continue;
    if (decision && decision.teamId !== teamId) continue;
    if (!seasons.includes(decision?.year ?? optionYear)) continue;
    const group = fifthYearGroupFor(seasonEntry(player, lastYear).position || player.position);
    // Tier: the decision's, else the commissioner's choice, else the projection from his first three seasons.
    const projection = fifthYearProjection(data, player, draft.year || classYear, projCache);
    const tier = decision?.tier || data.fifthYearTiers?.[player.id] || projection.tier;
    const amount = decision?.amount ?? (group ? fifthYearAmounts(data, group)[tier] : null);
    const projectedAmount = group ? fifthYearAmounts(data, group)[projection.tier] : null;
    const window = fifthYearWindow(data, decision ? decision.year - 1 : lastYear);
    out.push({ player, lastYear: decision ? decision.year - 1 : lastYear, optionYear: decision?.year ?? optionYear, group, tier, amount, decision, placeholder, draft, window,
      projection, projectedAmount, tierSet: Boolean(data.fifthYearTiers?.[player.id]) });
  }
  return out.sort((a, b) => a.player.name.localeCompare(b.player.name));
}
// Exercise or decline. Returns { error } or { record }.
// override: the commissioner deciding outside the window (corrections).
function decideFifthYearOption(data, teamId, playerId, exercise, date = localDateString(), { override = false } = {}) {
  const c = fifthYearCandidates(data, teamId).find((x) => x.player.id === playerId);
  if (!c) return { error: "He doesn't have a 5th-year option to decide." };
  if (c.decision) return { error: `His option was already ${c.decision.status}.` };
  if (c.window.state !== "open" && !override) return { error: `${c.player.name}'s option can't be decided now. ${c.window.text}` };
  if (!c.group || !Number.isInteger(c.amount)) return { error: "Set his position so the option amount can be worked out." };
  const { player, lastYear, optionYear, amount, tier } = c;
  const position = String(seasonEntry(player, lastYear).position || player.position || "").slice(0, 8);
  if (exercise) {
    const prev = seasonEntry(player, lastYear);
    const season = player.seasons[optionYear] && isPlayerOnSeason(player, optionYear) ? player.seasons[optionYear] : { ...emptySeasonData(position, prev.rosterType && !isPracticeSquad(prev) ? prev.rosterType : "Active") };
    Object.assign(season, { baseSalary: amount, guaranteedSalary: amount, fifthYearOption: true });
    player.seasons[optionYear] = season;
    if (!isPlayerOnSeason(player, optionYear)) player.activeSeasons = [...player.activeSeasons, optionYear].sort((a, b) => a - b);
    if (prev.guaranteedSalary < prev.baseSalary) prev.guaranteedSalary = prev.baseSalary;
  } else if (c.placeholder !== null) {
    player.activeSeasons = player.activeSeasons.filter((y) => y !== c.placeholder);
    player.seasons[c.placeholder] = emptySeasonData();
  }
  if (!Array.isArray(data.fifthYearOptions)) data.fifthYearOptions = [];
  const record = { id: newRecordId("fyo"), playerId, playerName: player.name.slice(0, 80), teamId, year: optionYear, tier, amount, status: exercise ? "exercised" : "declined", date };
  data.fifthYearOptions.push(record);
  logTransaction(data, { date, type: "other", teams: [teamId], player: player.name,
    details: exercise
      ? `**${teamName(teamId)} Exercise 5th-Year Option:**\n• ${position} ${player.name}: ${optionYear} option at ${formatCurrency(amount)}, fully guaranteed (${fifthYearTiers[tier]} tier). His ${lastYear} base salary is now fully guaranteed too.`
      : `**${teamName(teamId)} Decline 5th-Year Option:**\n• ${position} ${player.name} becomes a free agent after the ${lastYear} season (option would have been ${formatCurrency(amount)}, ${fifthYearTiers[tier]} tier).` });
  return { record };
}

// ---- Transaction log ----
const transactionTypes = {
  trade: "Trade",
  release: "Release",
  waiver: "Waiver",
  extension: "Extension",
  signing: "Free Agent Signing",
  restructure: "Restructure",
  other: "Other"
};

function validTransactions(transactions) {
  if (transactions === undefined) return true;
  if (!Array.isArray(transactions) || transactions.length > 20000) return false;
  const teamIds = new Set([freeAgentTeamId, ...nflTeams.map(({ id }) => id)]);
  const ids = new Set();
  for (const entry of transactions) {
    if (!entry || typeof entry.id !== "string" || !entry.id || ids.has(entry.id) ||
        !Object.hasOwn(transactionTypes, entry.type) ||
        typeof entry.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date) ||
        !Array.isArray(entry.teams) || entry.teams.length > 3 || entry.teams.some((id) => !teamIds.has(id)) ||
        (entry.player !== undefined && (typeof entry.player !== "string" || entry.player.length > 200)) ||
        typeof entry.details !== "string" || entry.details.length > 1000 ||
        (entry.tradeId !== undefined && typeof entry.tradeId !== "string") ||
        (entry.batch !== undefined && (typeof entry.batch !== "string" || entry.batch.length > 80)) ||
        (entry.tradeNumber !== undefined && !isIntegerInRange(entry.tradeNumber, 1, 1000000)) ||
        (entry.sides !== undefined && !validTradeSides(entry.sides, teamIds))) return false;
    ids.add(entry.id);
  }
  return true;
}

function localDateString(date = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function logTransaction(data, entry) {
  if (!Array.isArray(data.transactions)) data.transactions = [];
  if (data.transactions.length >= 20000) return null;
  const record = {
    id: newRecordId("txn"),
    date: entry.date || localDateString(),
    createdAt: new Date().toISOString(),
    type: entry.type,
    teams: entry.teams || [],
    details: String(entry.details || "").slice(0, 1000),
    auto: Boolean(entry.auto)
  };
  if (entry.player) record.player = String(entry.player).slice(0, 200);
  if (entry.tradeId) record.tradeId = entry.tradeId;
  if (entry.batch) record.batch = String(entry.batch).slice(0, 80); // moves made together (Waive / release several)
  if (entry.sides) record.sides = entry.sides;
  if (record.type === "trade") {
    record.tradeNumber = entry.tradeNumber || nextTradeNumber(data);
    data.tradeNumberNext = Math.max(data.tradeNumberNext || 1, record.tradeNumber + 1);
    if (record.sides) record.details = tradeDetailsText(record);
  }
  data.transactions.push(record);
  return record;
}

// "KC receives Player X (QB), 2027 Round 1 (BUF) · BUF receives …" for an approved trade.
function tradeTransactionDetails(assets, participants) {
  return participants.map((teamId) => {
    const incoming = assets.filter((asset) => asset.destinationId === teamId).map((asset) =>
      asset.kind === "player"
        ? `${asset.player.name}${asset.player.seasons?.[currentLeagueYear()]?.position ? ` (${asset.player.seasons[currentLeagueYear()].position})` : ""}`
        : `${asset.pick.year} Round ${pickRoundLabel(asset.pick)} pick (${asset.pick.originalTeam})`);
    return `${teamId} receives ${incoming.length ? incoming.join(", ") : "nothing"}`;
  }).join(" · ");
}

// First load after the log was added: record trades that were already approved.
function transactionsFromTradeHistory(data) {
  return (data.pendingTrades || []).filter((trade) => trade.status === "approved").map((trade) => ({
    id: newRecordId("txn"),
    date: localDateString(new Date(trade.resolvedAt || trade.createdAt)),
    createdAt: trade.resolvedAt || trade.createdAt,
    type: "trade",
    teams: [...trade.participants],
    details: trade.pickMoves?.length
      ? `Approved trade among ${trade.participants.join(", ")}. Picks: ${trade.pickMoves.join("; ")}`
      : `Approved trade among ${trade.participants.join(", ")}.`,
    auto: true,
    tradeId: trade.id
  }));
}

// ---- Trade log format ----
// Trade 112:
// New York Giants Trade:
// - 2028 3rd (NYG)
// Pittsburgh Steelers Trade:
// - RB Jaylen Warren
function validTradeSides(sides, teamIds) {
  return Array.isArray(sides) && sides.length <= 3 && sides.every((side) =>
    side && teamIds.has(side.teamId) && Array.isArray(side.items) && side.items.length <= 100 &&
    side.items.every((item) => typeof item === "string" && item.length <= 200));
}

function ordinalRound(round) {
  const tens = round % 100;
  const suffix = tens >= 11 && tens <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[round % 10] || "th");
  return `${round}${suffix}`;
}

function tradePickText(pick) {
  return `${pick.year} ${ordinalRound(pick.round)}${pick.compensatory ? "*" : ""} (${pick.originalTeam})`;
}

function tradePlayerText(player) {
  const year = currentLeagueYear();
  const position = player.seasons?.[year]?.position || playerDisplayPosition(player, year);
  return `${position ? `${position} ` : ""}${player.name}`;
}

// What each team sent, in participant order.
function tradeSides(assets, participants) {
  return participants.map((teamId) => ({
    teamId,
    items: assets.filter((asset) => asset.fromTeamId === teamId)
      .map((asset) => (asset.kind === "player" ? tradePlayerText(asset.player)
        : `${tradePickText(asset.pick)}${asset.condition ? ` (conditional: ${describePickCondition({ ...asset.condition, fromTeam: asset.fromTeamId })})` : ""}`.slice(0, 200)))
  }));
}

function tradeDetailsText(entry) {
  const sections = (entry.sides || []).map((side) =>
    `${teamName(side.teamId)} Trade:\n${side.items.length ? side.items.map((item) => `- ${item}`).join("\n") : "- Nothing"}`);
  return [`Trade ${entry.tradeNumber}:`, ...sections].join("\n\n");
}

function nextTradeNumber(data) {
  const highest = (data.transactions || []).reduce((max, entry) => Math.max(max, entry.tradeNumber || 0), 0);
  return Math.max(data.tradeNumberNext || 1, highest + 1);
}

// Trades logged before the numbered format: number them in date order and,
// for trades approved on this site, rebuild each team's side from the trade.
function upgradeTradeLogEntries(data) {
  const trades = data.transactions.filter((entry) => entry.type === "trade")
    .sort((a, b) => a.date.localeCompare(b.date) || String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
  for (const entry of trades) {
    if (!entry.tradeNumber) {
      entry.tradeNumber = nextTradeNumber(data);
      data.tradeNumberNext = entry.tradeNumber + 1;
    }
    if (entry.sides || !entry.tradeId) continue;
    const trade = (data.pendingTrades || []).find(({ id }) => id === entry.tradeId);
    if (!trade) continue;
    const findPlayer = (id) => nflTeams.map(({ id: teamId }) => data.teams[teamId].roster.find((player) => player.id === id)).find(Boolean);
    entry.sides = trade.participants.map((teamId) => ({
      teamId,
      items: trade.lines.filter((line) => line.fromTeamId === teamId).map((line) => {
        const [kind, id] = line.assetKey.split(":");
        if (kind === "player") {
          const player = findPlayer(id);
          return player ? tradePlayerText(player) : "Player";
        }
        const pick = data.picks.find((item) => item.id === id);
        return pick ? tradePickText(pick) : "Draft pick";
      })
    }));
    entry.details = tradeDetailsText(entry);
  }
}

// ---- Standings ----
const nflDivisions = [
  { conference: "AFC", name: "AFC East", teams: ["BUF", "MIA", "NE", "NYJ"] },
  { conference: "AFC", name: "AFC North", teams: ["BAL", "CIN", "CLE", "PIT"] },
  { conference: "AFC", name: "AFC South", teams: ["HOU", "IND", "JAX", "TEN"] },
  { conference: "AFC", name: "AFC West", teams: ["DEN", "KC", "LV", "LAC"] },
  { conference: "NFC", name: "NFC East", teams: ["DAL", "NYG", "PHI", "WAS"] },
  { conference: "NFC", name: "NFC North", teams: ["CHI", "DET", "GB", "MIN"] },
  { conference: "NFC", name: "NFC South", teams: ["ATL", "CAR", "NO", "TB"] },
  { conference: "NFC", name: "NFC West", teams: ["ARI", "LAR", "SF", "SEA"] }
];

function teamDivision(teamId) {
  return nflDivisions.find((division) => division.teams.includes(teamId));
}

function validStandings(standings) {
  if (standings === undefined) return true;
  if (!standings || typeof standings !== "object" || !isIntegerInRange(standings.season, 2000, 2100) ||
      !standings.teams || typeof standings.teams !== "object") return false;
  return Object.entries(standings.teams).every(([id, record]) =>
    nflTeams.some((team) => team.id === id) && record && typeof record === "object" &&
    ["w", "l", "t"].every((key) => isIntegerInRange(record[key] ?? 0, 0, 30)) &&
    ["pf", "pa"].every((key) => isIntegerInRange(record[key] ?? 0, 0, 2000)) &&
    (record.streak === undefined || (typeof record.streak === "string" && record.streak.length <= 8)));
}

function teamRecord(data, teamId) {
  return { w: 0, l: 0, t: 0, pf: 0, pa: 0, streak: "", ...(data.standings?.teams?.[teamId] || {}) };
}

function winPct({ w, l, t }) {
  const games = w + l + t;
  return games ? (w + t / 2) / games : 0;
}

// Simplified ordering: win percentage, then wins, then point differential (quick sorts; the standings and playoff
// seeds use the NFL tiebreakers below).
function compareRecords(a, b) {
  return winPct(b.record) - winPct(a.record) || b.record.w - a.record.w ||
    (b.record.pf - b.record.pa) - (a.record.pf - a.record.pa) || teamName(a.teamId).localeCompare(teamName(b.teamId));
}

// Common short names people use in spreadsheets, plus old abbreviations.
const teamNameAliases = {
  la: "LAR", wsh: "WAS", jac: "JAX", lvr: "LV", oak: "LV", sd: "LAC", stl: "LAR", gnb: "GB", kan: "KC",
  nwe: "NE", nor: "NO", sfo: "SF", tam: "TB", ari: "ARI", arz: "ARI", hst: "HOU", clv: "CLE", blt: "BAL",
  bucs: "TB", niners: "SF", "9ers": "SF", pats: "NE", jags: "JAX", commies: "WAS", skins: "WAS", redskins: "WAS",
  "football team": "WAS", phins: "MIA", fins: "MIA", birds: "PHI", pack: "GB", hawks: "SEA", bolts: "LAC",
  cards: "ARI", "g-men": "NYG", gmen: "NYG", vikes: "MIN", "las vegas": "LV", oakland: "LV"
};

// Abbreviation, nickname or full name (and aliases above) → team id, or null.
// ---- Type-to-pick team boxes and a remembered entry week (score entry) ----
// A team from what was typed: "Kansas City Chiefs (KC)" (a picked suggestion), "KC", "Chiefs", "Kansas City", "NY Jets".
function teamIdFromTyped(text) {
  const t = String(text || "").trim();
  const code = t.match(/\(([A-Za-z]{2,3})\)\s*$/);
  if (code && nflTeams.some(({ id }) => id === code[1].toUpperCase())) return code[1].toUpperCase();
  return lookupTeamId(t);
}
const teamTypeaheadLabel = (id) => { const team = nflTeams.find((x) => x.id === id); return team ? `${team.name} (${team.id})` : ""; };
// A text box that suggests teams as you type (shared <datalist>). Its .teamId is the team picked, or "" if none.
// On leaving the box, what was typed is matched to a team and shown in full; anything else is flagged invalid.
function teamTypeahead(name, { required = false, value = "", placeholder = "Type a team" } = {}) {
  let list = document.querySelector("#nbnfl-team-list");
  if (!list) {
    list = document.createElement("datalist");
    list.id = "nbnfl-team-list";
    list.append(...nflTeams.map(({ id }) => new Option(teamTypeaheadLabel(id))));
    document.body.append(list);
  }
  const input = document.createElement("input");
  input.type = "text";
  input.name = name;
  input.className = "team-typeahead";
  input.setAttribute("list", list.id);
  input.autocomplete = "off";
  input.spellcheck = false;
  input.placeholder = placeholder;
  input.required = required;
  input.value = teamTypeaheadLabel(value);
  const check = (final) => {
    const id = teamIdFromTyped(input.value) || "";
    input.dataset.teamId = id;
    if (final && id) input.value = teamTypeaheadLabel(id);
    input.setCustomValidity(input.value.trim() && !id ? "Pick a team from the list (a name, city, nickname or abbreviation)." : "");
  };
  input.addEventListener("input", () => check(false));
  input.addEventListener("change", () => check(true));
  input.addEventListener("blur", () => check(true));
  check(false);
  Object.defineProperty(input, "teamId", { get: () => teamIdFromTyped(input.value) || "" });
  return input;
}
// The week last used when entering a score, so it doesn't have to be typed for every game. Falls back to the
// league's current week. { week, preseason }
const entryWeekKey = "nbnfl-entry-week-v1";
function rememberedEntryWeek(data) {
  try {
    const saved = JSON.parse(localStorage.getItem(entryWeekKey) || "null");
    if (saved && Number.isInteger(saved.week) && Date.now() - (saved.at || 0) < 21 * 864e5) return { week: saved.week, preseason: saved.preseason === true };
  } catch { /* not stored */ }
  const week = data ? leagueCurrentWeek(data).week : null;
  return { week: Number.isInteger(week) && week <= regularSeasonWeeks ? week : null, preseason: false };
}
function rememberEntryWeek(week, preseason = false) {
  if (!Number.isInteger(week)) return;
  try { localStorage.setItem(entryWeekKey, JSON.stringify({ week, preseason: preseason === true, at: Date.now() })); } catch { /* fine */ }
}

function lookupTeamId(text) {
  let value = String(text || "").trim().toLowerCase().replace(/\s+/g, " ").replace(/\.$/, "");
  if (!value) return null;
  // "NY Jets", "N.Y. Giants", "LA Rams", "L.A. Chargers"
  value = value.replace(/^n\.?\s?y\.?\s/, "new york ").replace(/^l\.?\s?a\.?\s/, "los angeles ");
  const team = nflTeams.find(({ id, name }) =>
    id.toLowerCase() === value || name.toLowerCase() === value || name.toLowerCase().endsWith(` ${value}`));
  if (team) return team.id;
  if (teamNameAliases[value]) return teamNameAliases[value];
  // City alone ("Miami", "Green Bay", "Kansas City"), when only one team plays there.
  const byCity = nflTeams.filter(({ name }) => name.toLowerCase().startsWith(`${value} `));
  return byCity.length === 1 ? byCity[0].id : null;
}

// ---- Stats (pasted tables, one per category) ----
const statCategories = {
  passing: "Passing", rushing: "Rushing", receiving: "Receiving", blocking: "Blocking", defense: "Defense", kicking: "Kicking",
  punting: "Punting", kickReturn: "Kick Return", puntReturn: "Punt Return", general: "General", team: "Team"
};

function validStats(stats) {
  if (stats === undefined) return true;
  if (!stats || typeof stats !== "object" || (stats.season !== undefined && !isIntegerInRange(stats.season, 2000, 2100)) ||
      !stats.tables || typeof stats.tables !== "object") return false;
  return Object.entries(stats.tables).every(([key, table]) =>
    Object.hasOwn(statCategories, key) && table && Array.isArray(table.headers) && table.headers.length <= 60 &&
    table.headers.every((h) => typeof h === "string" && h.length <= 40) &&
    Array.isArray(table.rows) && table.rows.length <= 5000 &&
    table.rows.every((row) => Array.isArray(row) && row.length <= 60 && row.every((cell) => typeof cell === "string" && cell.length <= 80)) &&
    (table.throughWeek === undefined || isIntegerInRange(table.throughWeek, 1, 22))) && validStatLinks(stats.links);
}
// data.stats.links: which player a pasted stat row counts for. Keys are "<normalized name>|<TEAM>" (every category) or
// "<category>:<normalized name>|<TEAM>" (one category, for a short name two players on a team share); values are player ids.
function validStatLinks(links) {
  if (links === undefined) return true;
  if (!links || typeof links !== "object" || Array.isArray(links)) return false;
  const entries = Object.entries(links);
  return entries.length <= 20000 && entries.every(([k, v]) => k.length <= 140 && typeof v === "string" && v.length > 0 && v.length <= 100);
}

// ---- Game log (box scores read on the Stats page) ----
const boxScoreCategories = ["passing", "rushing", "receiving", "blocking", "defense", "kicking", "punting", "kickReturn", "puntReturn", "general"];
const boxScoreCategoryTitles = { passing: "Passing", rushing: "Rushing", receiving: "Receiving", blocking: "Blocking", defense: "Defense", kicking: "Kicking",
  punting: "Punting", kickReturn: "Kick Return", puntReturn: "Punt Return", general: "General" };

function validGames(games) {
  if (games === undefined) return true;
  if (!Array.isArray(games) || games.length > 3000) return false;
  const teamIds = new Set(nflTeams.map(({ id }) => id));
  const okNumber = (value) => value === null || value === undefined || (typeof value === "number" && Number.isFinite(value) && Math.abs(value) < 100000);
  const ids = new Set();
  for (const game of games) {
    if (!game || typeof game.id !== "string" || ids.has(game.id) || typeof game.date !== "string" ||
        (game.week !== undefined && game.week !== null && !isIntegerInRange(game.week, 0, 30)) ||
        (game.preseason !== undefined && typeof game.preseason !== "boolean") ||
        (game.season !== undefined && !isIntegerInRange(game.season, 2000, 2100)) ||
        !Array.isArray(game.teams) || game.teams.length !== 2 ||
        game.teams.some((side) => !side || !teamIds.has(side.team) || !isIntegerInRange(side.score, 0, 200)) ||
        game.teams[0].team === game.teams[1].team ||
        !game.teamStats || typeof game.teamStats !== "object" ||
        Object.entries(game.teamStats).some(([team, stats]) => !teamIds.has(team) || !stats || typeof stats !== "object" ||
          Object.entries(stats).some(([key, value]) => key === "possession" ? (value !== null && value !== undefined && typeof value !== "string") : !okNumber(value))) ||
        !game.players || typeof game.players !== "object" ||
        Object.entries(game.players).some(([category, lines]) => !boxScoreCategories.includes(category) || !Array.isArray(lines) || lines.length > 200 ||
          lines.some((line) => !line || typeof line.player !== "string" || !line.player || line.player.length > 70 || !teamIds.has(line.team) ||
            (line.playerId !== undefined && (typeof line.playerId !== "string" || line.playerId.length > 120)) ||
            Object.entries(line).some(([key, value]) => !["player", "team", "rawName", "playerId"].includes(key) && !okNumber(value))))) return false;
    ids.add(game.id);
  }
  return true;
}

// ---- Player profiles ----
// undrafted: true when the commissioner left the round and pick blank (went undrafted in the league), so the NFL
// roster snapshot's draft round isn't used in their place.
// player.profile = { positions, college, draftYear, draftRound, draftPick, height, weight, photoUrl, retired, retiredYear, notes, maddenId,
//   careerFilled (his NFL career before the league was filled in from nfl-careers.js; nfl-career-fill.js) }
// maddenId: the player's id on EA's Madden ratings site (filled in by Admin › Player Details › Madden ratings, or by hand).
const profileTextLimits = { positions: 40, college: 80, height: 10, photoUrl: 500, notes: 1000, maddenId: 20 };

function validPlayerProfile(profile) {
  if (!profile || typeof profile !== "object") return false;
  for (const [field, max] of Object.entries(profileTextLimits)) {
    const value = profile[field];
    if (value !== undefined && value !== null && (typeof value !== "string" || value.length > max)) return false;
  }
  if (profile.photoUrl && !/^https?:\/\//i.test(profile.photoUrl)) return false;
  if (profile.maddenId && !/^\d{1,20}$/.test(profile.maddenId)) return false;
  if (profile.photoData !== undefined && profile.photoData !== null && profile.photoData !== ""
    && (typeof profile.photoData !== "string" || profile.photoData.length > 400000 || !/^data:image\/(jpeg|png|webp);base64,/.test(profile.photoData))) return false;
  for (const [field, min, max] of [["draftYear", 1936, 2100], ["draftRound", 1, 20], ["draftPick", 1, 400], ["weight", 100, 500], ["retiredYear", 1936, 2100]]) {
    const value = profile[field];
    if (value !== undefined && value !== null && !isIntegerInRange(value, min, max)) return false;
  }
  if (profile.careerFilled !== undefined && typeof profile.careerFilled !== "boolean") return false;
  if (profile.undrafted !== undefined && typeof profile.undrafted !== "boolean") return false;
  return profile.retired === undefined || typeof profile.retired === "boolean";
}

// Marked retired on his profile (Player bio › Status): off Player Contracts and Free Agency, on League History › Retired Players.
const isRetiredPlayer = (player) => Boolean(player?.profile?.retired);

// ---- Retirements and returns to school (Admin › Player Details › Retirements & School) ----
// data.availabilityReports = [{ id, kind: "retired" | "school", key (name|team), name, teamId?, source ("NFL roster feed" or
// who reported it), note?, url?, at, status: "open" | "applied" | "dismissed", decidedAt? }]. Open reports are the
// commissioner's to decide: "applied" marks the player retired (off Free Agency and Player Contracts, can't be signed)
// or, for a Draft Pool prospect, back at school (off the draft board); "dismissed" keeps him available and stops the
// same alert coming back.
function validAvailabilityReports(list) {
  if (list === undefined) return true;
  const str = (v, max) => v === undefined || (typeof v === "string" && v.length <= max);
  return Array.isArray(list) && list.length <= 5000 && list.every((r) => r && typeof r.id === "string" && ["retired", "school"].includes(r.kind) &&
    typeof r.key === "string" && r.key.length <= 120 && typeof r.name === "string" && r.name.length <= 70 && str(r.teamId, 4) && str(r.source, 80) &&
    str(r.note, 500) && (r.url === undefined || (typeof r.url === "string" && r.url.length <= 500 && /^https?:\/\//i.test(r.url))) && str(r.at, 40) &&
    ["open", "applied", "dismissed"].includes(r.status) && str(r.decidedAt, 40));
}
const availabilityKey = (name, teamId) => `${normalizePlayerName(name)}|${teamId || ""}`;
// Every player the league could roster: salary sheets (this season), Player Contracts (incl. free agents), and Draft Pool
// prospects still undrafted. [{ name, teamId, position, source: "sheet" | "directory" | "prospect", ref }]
function availabilityPlayers(data) {
  const year = seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0];
  const out = [];
  for (const { id } of nflTeams) for (const p of data.teams?.[id]?.roster || []) {
    if (!isPlayerOnSeason(p, year) || isRetiredPlayer(p)) continue;
    out.push({ name: p.name, teamId: id, position: seasonEntry(p, year).position || "", source: "sheet", ref: p });
  }
  for (const p of data.contractPlayers || []) if (!isRetiredPlayer(p)) out.push({ name: p.name, teamId: p.team || "", position: p.position || "", source: "directory", ref: p });
  const drafted = new Set((data.draftHistory || []).map((d) => `${d.year}|${normalizePlayerName(d.player || "")}`));
  for (const p of data.draftPool || []) if (!p.unavailable && !drafted.has(`${p.year}|${normalizePlayerName(p.name)}`))
    out.push({ name: p.name, teamId: "", position: p.position || "", source: "prospect", ref: p });
  return out;
}
// New alerts from the NFL roster feed (nfl-experience.js): league players the feed lists as retired (status RET) that
// haven't been reported yet. Returns [{ kind, key, name, teamId, source, note }].
function availabilityFeedAlerts(data) {
  if (typeof nflExperienceSnapshot === "undefined") return [];
  const seen = new Set((data.availabilityReports || []).map((r) => `${r.kind}|${r.key}`));
  const out = [];
  for (const p of availabilityPlayers(data)) {
    if (p.source === "prospect") continue;
    const m = matchNflExperience(p.name, p.position, p.teamId && p.teamId !== freeAgentTeamId ? p.teamId : null);
    if (m.record?.status !== "RET") continue;
    const key = availabilityKey(p.name, p.teamId);
    if (seen.has(`retired|${key}`)) continue;
    seen.add(`retired|${key}`);
    out.push({ kind: "retired", key, name: p.name, teamId: p.teamId || undefined, source: "NFL roster feed",
      note: `Listed as retired on the NFL's roster feed (${nflExperienceSnapshot.asOf || nflExperienceSnapshot.season}).` });
  }
  return out;
}
// The league player a report is about (first match by name and team, then by name alone).
function availabilityFind(data, report) {
  const all = availabilityPlayers(data);
  const name = report.key.split("|")[0];
  return all.find((p) => availabilityKey(p.name, p.teamId) === report.key) || all.find((p) => normalizePlayerName(p.name) === name) || null;
}
// Applies a report: "retired" marks the player retired; "school" takes a Draft Pool prospect off the board (or a free
// agent out of Player Contracts). Returns a message, or { error }.
function applyAvailabilityReport(data, report) {
  const found = availabilityFind(data, report);
  if (!found) return { error: `${report.name} isn't on a salary sheet, in Player Contracts or in the Draft Pool any more.` };
  const now = new Date().toISOString();
  let message;
  if (report.kind === "retired") {
    if (found.source === "prospect") return { error: `${report.name} is a Draft Pool prospect: use Returned to school instead.` };
    const profile = { ...(found.ref.profile || {}) };
    profile.retired = true;
    profile.retiredYear = profile.retiredYear || currentLeagueYear();
    found.ref.profile = profile;
    message = `${report.name} is marked retired: he's off Free Agency and Player Contracts and can't be signed.${found.source === "sheet" ? ` He's still on the ${found.teamId} salary sheet: release him there if his contract should come off.` : ""}`;
    logTransaction(data, { type: "other", teams: found.teamId && found.teamId !== freeAgentTeamId ? [found.teamId] : [], player: report.name,
      details: `**Retirement:**\n• ${found.position ? `${found.position} ` : ""}${report.name}${found.teamId && found.teamId !== freeAgentTeamId ? ` (${found.teamId})` : ""} has retired from the NFL.` });
  } else {
    if (found.source === "sheet") return { error: `${report.name} is on the ${found.teamId} salary sheet, so he can't go back to school. Release him or mark him retired.` };
    if (found.source === "prospect") { found.ref.unavailable = "school"; message = `${report.name} is back at school: he's off the ${found.ref.year} draft board.`; }
    else { data.contractPlayers = data.contractPlayers.filter((p) => p !== found.ref); message = `${report.name} is back at school: he's out of Player Contracts and Free Agency.`; }
    logTransaction(data, { type: "other", teams: [], player: report.name,
      details: `**Returns to school:**\n• ${found.position ? `${found.position} ` : ""}${report.name} is returning to school and won't be available this year.` });
  }
  Object.assign(report, { status: "applied", decidedAt: now });
  return message;
}

// An uploaded photo wins over a Photo URL (links to other sites can be blocked, e.g. in the live preview).
function profilePhotoSrc(profile) {
  return profile.photoData || profile.photoUrl || "";
}

// A small round portrait for name cells (team pages). Blank (an empty circle) when the player has no photo
// or it fails to load.
function playerPortrait(player) {
  const wrap = document.createElement("span");
  wrap.className = "player-portrait";
  wrap.setAttribute("aria-hidden", "true");
  const src = profilePhotoSrc(playerProfile(player));
  if (src) {
    const img = document.createElement("img");
    img.alt = "";
    img.loading = "lazy";
    img.decoding = "async";
    img.src = src;
    img.addEventListener("error", () => img.remove());
    wrap.append(img);
  }
  return wrap;
}

function playerProfile(player) {
  return { positions: "", college: "", draftYear: null, draftRound: null, draftPick: null, height: "", weight: null,
    photoUrl: "", photoData: "", retired: false, notes: "", ...(player.profile || {}) };
}

// Every player the site knows: salary sheets first, then Player Contracts.
function findPlayerById(data, id, { waivers = true } = {}) {
  for (const { id: teamId } of nflTeams) {
    const player = data.teams[teamId].roster.find((item) => item.id === id);
    if (player) return { player, source: "sheet", teamId };
  }
  const player = (data.contractPlayers || []).find((item) => item.id === id);
  if (player) return { player, source: "directory", teamId: player.team };
  // A player on the Waiver Wire right now (released, not yet claimed or cleared).
  const waived = waivers ? (data.waivers || []).find((w) => w.status === "open" && waiverPlayerId(w) === id) : null;
  if (waived) return { player: waiverPlayer(waived), source: "waivers", teamId: freeAgentTeamId, waiver: waived };
  // Draft Pool prospects (Season Information › Draft) have profiles too; once drafted, teamId is the team that took them.
  const prospect = (data.draftPool || []).find((item) => item.id === id);
  if (!prospect) return null;
  const pick = draftPickForProspect(data, prospect);
  return { player: prospect, source: "prospect", teamId: pick?.teamId || null, pick };
}

// The draft pick that took a Draft Pool prospect, if any (linked by poolId, else the same name in that draft).
function draftPickForProspect(data, prospect) {
  const key = normalizePlayerName(prospect.name);
  const picks = (data.draftHistory || []).filter((d) => d.year === prospect.year);
  return picks.find((d) => d.poolId === prospect.id) || picks.find((d) => !d.poolId && normalizePlayerName(d.player) === key) || null;
}

// ---- Combine results ----
// Pasted under Draft setup (data.draftCombine) first, then the built-in results (combine-data.js, nflCombineData, from
// Pro Football Reference) when that file is loaded. year = the draft year; without it, the most recent year found.
const combineNameKey = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\b(jr|sr|ii|iii|iv|v)\b\.?/g, "").replace(/[^a-z]/g, "");
const combineInchesToFeet = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? `${Math.floor(n / 12)}'${String(n % 12).replace(/\.0$/, "")}"` : v; };
const combineLabels = { ht: "Height", wt: "Weight", forty: "40-yard dash", bench: "Bench press", vert: "Vertical jump", broad: "Broad jump", cone: "3-cone drill", shuttle: "20-yard shuttle", arm: "Arm length", hand: "Hand size" };
const combineShortLabels = { ht: "HT", wt: "WT", forty: "40 YD", bench: "BENCH", vert: "VERT", broad: "BROAD", cone: "3-CONE", shuttle: "SHUTTLE", arm: "ARM", hand: "HAND" };
function combineResultsFor(data, name, year = null) {
  const key = combineNameKey(name);
  if (!key) return null;
  const pasted = (data.draftCombine || []).filter((c) => (!year || c.year === year) && combineNameKey(c.name) === key).sort((a, b) => b.year - a.year)[0];
  if (pasted) return pasted;
  const built = typeof nflCombineData === "object" ? nflCombineData : {};
  for (const y of Object.keys(built).map(Number).filter((y) => !year || y === year).sort((a, b) => b - a)) {
    const row = built[y].find((r) => combineNameKey(r[0]) === key);
    if (!row) continue;
    const [rowName, ht, wt, forty, vert, bench, broad, cone, shuttle] = row;
    const c = { year: y, name: rowName, source: "Pro Football Reference" };
    if (ht) c.ht = ht.replace(/^(\d+)-(\d+)$/, "$1'$2\""); if (wt) c.wt = wt; if (forty) c.forty = forty; if (bench) c.bench = bench;
    if (vert) c.vert = `${vert}"`; if (broad) c.broad = combineInchesToFeet(broad); if (cone) c.cone = cone; if (shuttle) c.shuttle = shuttle;
    return c;
  }
  return null;
}

// Find a player by name (and team when given), for linking stat rows to profiles.
// The name index is built once per league object and rebuilt when a roster or the directory changes size or a name
// changes (checked through a cheap signature), instead of scanning every player for every stat row.
const playerNameIndexCache = new WeakMap();
function playerNameIndex(data) {
  const lists = [...nflTeams.map(({ id }) => data.teams[id].roster), data.contractPlayers || []];
  let sig = "";
  for (const list of lists) { sig += `${list.length},`; for (const p of list) sig += `${p.name}|${p.team ?? ""};`; }
  const hit = playerNameIndexCache.get(data);
  if (hit && hit.sig === sig) return hit.index;
  const index = new Map();
  const add = (entry) => {
    const key = normalizePlayerName(entry.player.name);
    const list = index.get(key);
    if (list) list.push(entry); else index.set(key, [entry]);
  };
  for (const { id } of nflTeams) for (const player of data.teams[id].roster) add({ player, source: "sheet", teamId: id });
  for (const player of data.contractPlayers || []) add({ player, source: "directory", teamId: player.team });
  playerNameIndexCache.set(data, { sig, index });
  return index;
}

// Player names in plain text become links to their profiles (tweets, news articles, Insider Wire posts): 2–4 words in
// a row that are a league player's full name ("Patrick Mahomes", "Mahomes's" works too). A name two players share links
// only when teamIds (the post's teams) pick one. Returns text and <a> nodes to append; never builds HTML.
function playerLinkNodes(data, segment, teamIds = [], className = "player-link-inline") {
  segment = String(segment);
  let index;
  try { index = playerNameIndex(data); } catch { return [segment]; }
  const words = [...segment.matchAll(/[\p{L}\p{N}][\p{L}\p{N}.'’-]*/gu)];
  const out = [];
  let last = 0;
  for (let i = 0; i < words.length; i += 1) {
    let hit = null;
    for (let n = Math.min(4, words.length - i); n >= 2 && !hit; n -= 1) {
      const start = words[i].index, endWord = words[i + n - 1];
      let end = endWord.index + endWord[0].length;
      let raw = segment.slice(start, end);
      const poss = raw.match(/['’]s?$/);
      if (poss) { raw = raw.slice(0, -poss[0].length); end -= poss[0].length; }
      raw = raw.replace(/[.,-]+$/, (x) => { end -= x.length; return ""; });
      if (/\s{2,}|[\n]/.test(raw)) continue;
      const list = index.get(normalizePlayerName(raw)) || [];
      const ids = [...new Set(list.map((e) => e.player.id))];
      let pick = ids.length === 1 ? list[0] : null;
      if (!pick && ids.length > 1 && teamIds.length) { const by = list.filter((e) => teamIds.includes(e.teamId)); if (new Set(by.map((e) => e.player.id)).size === 1) pick = by[0]; }
      if (pick) hit = { start, end, entry: pick, n };
    }
    if (!hit) continue;
    if (hit.start > last) out.push(segment.slice(last, hit.start));
    const a = document.createElement("a");
    a.className = className;
    a.textContent = segment.slice(hit.start, hit.end);
    a.href = profileUrl(hit.entry.player.id);
    out.push(a);
    last = hit.end;
    i += hit.n - 1;
  }
  if (last < segment.length) out.push(segment.slice(last));
  return out;
}

function findPlayerByName(data, name, teamId) {
  const key = normalizePlayerName(name);
  if (!key) return null;
  const all = playerNameIndex(data).get(key) || [];
  if (all.length <= 1) return all[0] || null;
  return all.filter((entry) => entry.teamId === teamId).length === 1 ? all.find((entry) => entry.teamId === teamId) : null;
}

// ---- Linking box score lines to player profiles ----
// A box score line can carry playerId, so a player's stats reach his profile even when he has since left the team he
// played for (or is a free agent or retired). Every player in the league can be picked: team sheets, then the Player
// Contracts list. Labels are "Full Name (TEAM, POS)"; a repeated label gets " #2".
function playerPickList(data) {
  const pos = (player) => String(player.position || Object.values(player.seasons || {}).map((s) => s?.position).filter(Boolean).pop() || "").toUpperCase().slice(0, 6);
  const seen = new Set(), labels = new Map(), out = [];
  const add = (player, teamId) => {
    if (!player?.id || !player.name || seen.has(player.id)) return;
    seen.add(player.id);
    const where = isRetiredPlayer(player) ? "Retired" : teamId === freeAgentTeamId || !teamId ? "FA" : teamId;
    teamId = teamId === "Waivers" ? freeAgentTeamId : teamId;
    let label = `${player.name} (${[where, pos(player)].filter(Boolean).join(", ")})`;
    const n = (labels.get(label) || 0) + 1;
    labels.set(label, n);
    if (n > 1) label += ` #${n}`;
    out.push({ id: player.id, name: player.name, teamId: teamId || "", label });
  };
  for (const { id } of nflTeams) for (const player of data.teams[id]?.roster || []) add(player, id);
  for (const player of data.contractPlayers || []) add(player, player.team);
  // Players released this week who are still on the Waiver Wire: "(Waivers, WR)".
  for (const w of data.waivers || []) if (w.status === "open") add(waiverPlayer(w), "Waivers");
  return out;
}
// The player a box score line belongs to: the one it was linked to, else the only player by that name (on that team).
function boxLinePlayer(data, line, teamId = line?.team) {
  if (line?.playerId) { const found = findPlayerById(data, line.playerId); if (found) return found; }
  return line?.player ? findPlayerByName(data, line.player, teamId) : null;
}
// Turns a text box into a player picker: typing shows every player in the league; picking one fills in his name and
// remembers him (input.dataset.playerId). Typing a different name afterwards drops the link. onChange(entry|null).
// sameAs(): other boxes for the same name (same team), which a pick also links, so one pick covers every category.
// How many players on a team a box score name fits ("J.Campbell" → Jack and Jihaad Campbell = 2).
function teamNameFits(data, raw, teamId) {
  const parts = normalizePlayerName(String(raw || "").replace(/\./g, ". ")).split(" ").filter(Boolean);
  if (!parts.length || !teamId) return 0;
  const last = parts[parts.length - 1], first = parts.length > 1 ? parts[0] : "";
  const names = new Set();
  const consider = (name) => {
    const words = normalizePlayerName(name).split(" ");
    if (words[words.length - 1] !== last) return;
    if (first && !(first.length === 1 ? words[0].startsWith(first) : words[0] === first)) return;
    names.add(normalizePlayerName(name));
  };
  for (const player of data.teams[teamId]?.roster || []) consider(player.name);
  for (const player of data.contractPlayers || []) if (player.team === teamId) consider(player.name);
  return names.size;
}
function attachPlayerPicker(input, data, { onChange, sameAs, teamId } = {}) {
  let list = document.querySelector("#nbnfl-player-list");
  if (!list || list._data !== data) {
    list?.remove();
    list = document.createElement("datalist");
    list.id = "nbnfl-player-list";
    list._data = data;
    list._entries = new Map(playerPickList(data).map((e) => [e.label, e]));
    list.append(...[...list._entries.keys()].map((label) => new Option(label)));
    document.body.append(list);
  }
  input.setAttribute("list", list.id);
  input.autocomplete = "off";
  const linkedName = () => { const f = input.dataset.playerId ? findPlayerById(data, input.dataset.playerId) : null; return f?.player.name || ""; };
  input.addEventListener("focus", () => { input._before = input.value; });
  input.addEventListener("input", () => {
    const entry = list._entries.get(input.value);
    if (entry) {
      const before = normalizePlayerName(input._before ?? "");
      input.value = entry.name;
      input.dataset.playerId = entry.id;
      input.title = `Linked to ${entry.label}`;
      onChange?.(entry);
      // A short name two players on the team share (J.Campbell: Jack and Jihaad) is linked one line at a time.
      if (before && sameAs && teamNameFits(data, input._before, teamId) < 2) for (const other of sameAs()) {
        if (other === input || normalizePlayerName(other.value) !== before || other.dataset.playerId) continue;
        other.value = entry.name;
        other.dataset.playerId = entry.id;
        other.title = `Linked to ${entry.label}`;
        other.dispatchEvent(new Event("change", { bubbles: true }));
      }
      input._before = input.value;
    } else if (input.dataset.playerId && normalizePlayerName(input.value) !== normalizePlayerName(linkedName())) {
      delete input.dataset.playerId;
      input.title = "";
      onChange?.(null);
    }
  });
}

// The league's own drafts (League History › Previous Drafts) set the draft year, round and pick on each drafted
// player's bio, replacing whatever was there. Players are matched by name; if two players share the name, the one at
// the drafted position (then on the drafting team) is used, and a name that still can't be told apart is skipped.
function syncDraftProfiles(data, years = null) {
  const wanted = years ? new Set(years) : null;
  const picks = (data.draftHistory || []).filter((d) => d && d.player && (!wanted || wanted.has(d.year)));
  if (!picks.length) return 0;
  const byName = new Map();
  const add = (player, teamId) => {
    const key = normalizePlayerName(player.name);
    if (!key) return;
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push({ player, teamId });
  };
  for (const { id } of nflTeams) for (const player of data.teams[id]?.roster || []) add(player, id);
  for (const player of data.contractPlayers || []) add(player, player.team);
  const position = (player) => String(player.position || Object.values(player.seasons || {})[0]?.position || player.profile?.positions || "").toUpperCase();
  let changed = 0;
  for (const d of picks) {
    let found = byName.get(normalizePlayerName(d.player)) || [];
    if (found.length > 1 && d.position) {
      const pos = found.filter((f) => position(f.player).split(/[\s,/]+/).includes(String(d.position).toUpperCase()));
      if (pos.length) found = pos;
    }
    if (found.length > 1) found = found.filter((f) => f.teamId === d.teamId);
    if (found.length !== 1) continue;
    const { player } = found[0];
    const round = isIntegerInRange(Number(d.round), 1, 20) ? Number(d.round) : null;
    const pick = isIntegerInRange(Number(d.pick), 1, 400) ? Number(d.pick) : null;
    const profile = player.profile || (player.profile = {});
    if (profile.draftYear === d.year && profile.draftRound === round && profile.draftPick === pick) continue;
    profile.draftYear = d.year;
    profile.draftRound = round;
    profile.draftPick = pick;
    changed += 1;
  }
  return changed;
}

function profileUrl(playerId) {
  return `player.html?id=${encodeURIComponent(playerId)}`;
}
// Two entries for the same player on one team's salary sheet (e.g. one with 2026, one with 2027–2028, from a sheet
// whose name was typed a little differently). Mergeable when no season has a contract on both.
// A player's listed position (his latest season that has one).
function latestListedPosition(player) {
  for (const y of [...(player.activeSeasons || [])].sort((a, b) => b - a)) { const p = player.seasons?.[y]?.position; if (p) return p; }
  return player.position || "";
}
// Same name but different position families (Lamar Jackson QB vs Lamar Jackson CB): different players.
function differentPlayersByPosition(a, b) {
  const fa = positionFamily(a), fb = positionFamily(b);
  return fa >= 0 && fb >= 0 && fa !== fb;
}
// a, b: the two roster entries (objects, or their index on the team's roster). Two entries can even share an id
// (copied rows), so they're told apart by position on the roster, not by id.
function sameTeamMergeable(data, teamId, a, b) {
  const roster = data.teams[teamId]?.roster || [];
  if (typeof a === "number") a = roster[a];
  if (typeof b === "number") b = roster[b];
  if (!a || !b || a === b || !roster.includes(a) || !roster.includes(b) || normalizePlayerName(a.name) !== normalizePlayerName(b.name)) return false;
  if (differentPlayersByPosition(latestListedPosition(a), latestListedPosition(b))) return false;
  return !a.activeSeasons.some((y) => b.activeSeasons.includes(y));
}
// Other entries on the same team sheet that are the same player as this one (mergeable).
function sameTeamTwins(data, teamId, player) {
  return (data.teams[teamId]?.roster || []).filter((o) => o !== player && sameTeamMergeable(data, teamId, player, o));
}
// Merge b into a (keeps the one with the earliest season): b's seasons move onto a, a's blank profile fields are
// filled from b, b is removed, and everything that pointed at b (transactions, ratings, depth charts…) points at a.
// a, b: roster indexes. Returns { data (a new object), kept } or { error }.
function mergeSameTeamPlayers(data, teamId, aIndex, bIndex) {
  if (!sameTeamMergeable(data, teamId, aIndex, bIndex)) return { error: "Those two can't be merged (a season has a contract on both, or they're at different positions)." };
  const roster = data.teams[teamId].roster;
  let keep = roster[aIndex], drop = roster[bIndex];
  if (Math.min(...drop.activeSeasons) < Math.min(...keep.activeSeasons)) [keep, drop] = [drop, keep];
  for (const y of drop.activeSeasons) { keep.seasons[y] = drop.seasons[y]; keep.activeSeasons.push(y); }
  keep.activeSeasons.sort((x, y) => x - y);
  if (drop.profile) {
    const kp = keep.profile || (keep.profile = {});
    for (const [k, v] of Object.entries(drop.profile)) if ((kp[k] === undefined || kp[k] === null || kp[k] === "") && v !== null && v !== "") kp[k] = v;
  }
  data.teams[teamId].roster = roster.filter((p) => p !== drop);
  // Ids are unique, so repointing every reference is a plain text swap (nothing to do when they shared one).
  const merged = drop.id === keep.id ? JSON.parse(JSON.stringify(data)) : JSON.parse(JSON.stringify(data).split(JSON.stringify(drop.id)).join(JSON.stringify(keep.id)));
  if (!validateOfficeData(merged)) return { error: "The merge didn't produce valid league data, so nothing was changed." };
  return { data: merged, kept: keep.id };
}
// A player's profile in a pop-up (the profile page in a frame, without the site header/footer) instead of a new page.
// onClose runs when it's closed (re-read the league: edits made in the pop-up are saved like on the page).
function openPlayerPopup(playerId, onClose) {
  const dialog = document.createElement("dialog");
  dialog.className = "player-popup";
  const close = document.createElement("button");
  close.type = "button";
  close.className = "player-popup-close";
  close.textContent = "✕";
  close.setAttribute("aria-label", "Close");
  close.addEventListener("click", () => dialog.close());
  const frame = document.createElement("iframe");
  frame.src = `${profileUrl(playerId)}&popup=1`;
  frame.title = "Player profile";
  dialog.append(close, frame);
  dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); }); // click outside
  dialog.addEventListener("close", () => { dialog.remove(); try { onClose?.(); } catch { /* page refresh is best effort */ } });
  document.body.append(dialog);
  dialog.showModal();
}
if (typeof location !== "undefined" && new URLSearchParams(location.search).get("popup") === "1") document.documentElement.classList.add("in-popup");

function formatHeight(inches) {
  return inches ? `${Math.floor(inches / 12)}'${inches % 12}"` : "";
}


// ---- Injury report ----
// data.injuries = [{ id, player, playerId?, teamId, position, injury, duration, ir (Injured Reserve), date, notes, updatedAt,
//   weeks?, clockWeek?, returnRequest? ({ at, by }: his team designated him to return from IR) }]
// Injury clock: weeks = weeks out counted from league week clockWeek. Each time the league week moves on
// (leagueCurrentWeek), one week comes off. At 0 the player waits in Admin › Player Details › Injury Reviews for the
// commissioner to approve his return. No weeks = no clock (the free-text duration is shown instead).
const injuryTextLimits = { player: 70, position: 10, injury: 80, duration: 40, notes: 300 };
// Older saves had a status (Questionable … IR) and an estimated return; IR becomes the checkbox, the return becomes the duration.
const legacyInjuryStatuses = ["questionable", "doubtful", "out", "ir", "pup", "dtd"];

function upgradeInjuries(data) {
  for (const entry of data.injuries || []) {
    if (entry.status !== undefined) {
      if (entry.ir === undefined) entry.ir = entry.status === "ir";
      delete entry.status;
    }
    if (entry.returnText !== undefined) {
      if (!entry.duration) entry.duration = entry.returnText;
      delete entry.returnText;
    }
  }
}

function validInjuries(injuries) {
  if (injuries === undefined) return true;
  if (!Array.isArray(injuries) || injuries.length > 5000) return false;
  const ids = new Set();
  for (const entry of injuries) {
    if (!entry || typeof entry.id !== "string" || !entry.id || ids.has(entry.id) ||
        !nflTeams.some(({ id }) => id === entry.teamId) ||
        (entry.status !== undefined && !legacyInjuryStatuses.includes(entry.status)) ||
        (entry.returnText !== undefined && (typeof entry.returnText !== "string" || entry.returnText.length > 40)) ||
        (entry.ir !== undefined && typeof entry.ir !== "boolean") ||
        typeof entry.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date)) return false;
    for (const [field, max] of Object.entries(injuryTextLimits)) {
      const value = entry[field];
      if (field === "player" ? (typeof value !== "string" || !value || value.length > max)
        : (value !== undefined && (typeof value !== "string" || value.length > max))) return false;
    }
    if (entry.playerId !== undefined && typeof entry.playerId !== "string") return false;
    if (entry.returnRequest !== undefined && (!entry.returnRequest || typeof entry.returnRequest.at !== "string" || entry.returnRequest.at.length > 40 ||
        (entry.returnRequest.by !== undefined && (typeof entry.returnRequest.by !== "string" || entry.returnRequest.by.length > 70)))) return false;
    if ((entry.weeks !== undefined && !isIntegerInRange(entry.weeks, 0, 52)) || (entry.weeksExtra !== undefined && !isIntegerInRange(entry.weeksExtra, 1, 52)) ||
        (entry.clockWeek !== undefined && !isIntegerInRange(entry.clockWeek, 1, regularSeasonWeeks + 1))) return false;
    ids.add(entry.id);
  }
  return true;
}

// The week the injury clock is on. The league week moves on as soon as one box score of the next week is logged, but a
// week only comes off an injury once the week before is finished (every scheduled game of it logged), so a player out
// "1 week" isn't counted back after the first game of the week.
function injuryClockWeek(data) {
  return leagueCurrentWeek(data).week; // which already waits for a week to be finished
}
// Weeks still to sit out on the injury clock (0 = ready to return), or null when the injury has no clock.
function injuryWeeksLeft(data, entry) {
  if (!Number.isInteger(entry?.weeks)) return null;
  const week = injuryClockWeek(data);
  const passed = Math.max(0, week - (entry.clockWeek || week));
  return Math.max(0, entry.weeks - passed);
}
// Injured Reserve returns: a player on IR whose clock has run out (or who has no clock) is eligible to come back, but
// stays on IR until his team designates him to return (entry.returnRequest = { at, by }) and the commissioner approves.
// Players not on IR are ready as soon as their clock reaches 0.
function injuryReturnEligible(data, entry) {
  if (!entry?.ir) return false;
  const left = injuryWeeksLeft(data, entry);
  return left === null || left === 0;
}
// Starts (or restarts) the clock: the player sits out `weeks` more weeks from this league week.
// weeksMax: a range like Madden's "2-4 weeks" (weeks = the least, weeksMax = the most; kept as entry.weeksExtra, the
// difference, so it travels with the clock). undefined keeps the current range; null or ≤ weeks clears it.
function setInjuryClock(data, entry, weeks, weeksMax) {
  if (weeks === null || weeks === undefined || weeks === "") { delete entry.weeks; delete entry.clockWeek; delete entry.weeksExtra; return; }
  entry.weeks = Math.max(0, Math.min(52, Math.round(Number(weeks))));
  entry.clockWeek = injuryClockWeek(data);
  if (weeksMax !== undefined) {
    const max = weeksMax === null || weeksMax === "" ? null : Math.min(52, Math.round(Number(weeksMax)));
    if (Number.isInteger(max) && max > entry.weeks) entry.weeksExtra = Math.min(52, max - entry.weeks); else delete entry.weeksExtra;
  }
  entry.duration = injuryWeeksText(entry.weeks, entry.weeksExtra ? entry.weeks + entry.weeksExtra : null);
}
// "3 weeks", or "2–4 weeks" for a range.
const injuryWeeksText = (min, max) => (Number.isInteger(max) && max > min ? `${min}–${max} weeks` : `${min} ${min === 1 ? "week" : "weeks"}`);
// The most weeks left (the range's top), or null.
function injuryWeeksLeftMax(data, entry) {
  const left = injuryWeeksLeft(data, entry);
  return left === null ? null : left + (entry.weeksExtra || 0);
}
// Text for the duration everywhere the injury shows: the clock when there is one, else the typed duration.
function injuryDurationText(data, entry) {
  const left = injuryWeeksLeft(data, entry);
  if (left === null) return entry.duration || "";
  if (entry.returnRequest) return "Designated to return";
  if (left === 0 && entry.ir) return "Eligible to return";
  const most = left + (entry.weeksExtra || 0);
  if (left === 0) return entry.weeksExtra ? `Could return (up to ${most} more ${most === 1 ? "week" : "weeks"})` : "Pending - Needs Verification";
  return most > left ? `${left}–${most} weeks left` : `${left} ${left === 1 ? "week" : "weeks"} left`;
}
// Waiting on the commissioner: non-IR players whose clock is at 0, and IR players their team designated to return.
const injuriesReadyToReturn = (data) => (data.injuries || []).filter((entry) => entry.returnRequest || (!entry.ir && injuryWeeksLeft(data, entry) === 0));
// IR players who could come back but their team hasn't designated them yet.
const injuriesEligibleForReturn = (data) => (data.injuries || []).filter((entry) => !entry.returnRequest && injuryReturnEligible(data, entry));
// Gives an injury typed before the clock existed ("3 weeks", "2-4 wks", "4") a clock from this week. Returns how many.
function startLegacyInjuryClocks(data) {
  let started = 0;
  for (const entry of data.injuries || []) {
    if (Number.isInteger(entry.weeks)) continue;
    const match = String(entry.duration || "").match(/^\s*(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?\s*(?:w|wk|wks|week|weeks)?\s*$/i);
    if (!match) continue;
    const text = entry.duration;
    setInjuryClock(data, entry, Number(match[2] || match[1]));
    entry.duration = text;
    started += 1;
  }
  return started;
}

// ---- Injury log ----
// data.injuryLog = [{ id, at, season, week, type, player, playerId?, teamId, position?, injury?, weeks?, ir?, note? }]
// type: injured (added to the report) · healthy (back from injury) · extended (kept out longer) · updated (weeks/IR changed)
const injuryLogTypes = ["injured", "healthy", "extended", "updated"];
function validInjuryLog(log) {
  if (log === undefined) return true;
  if (!Array.isArray(log) || log.length > 5000) return false;
  const ids = new Set();
  for (const e of log) {
    if (!e || typeof e.id !== "string" || !e.id || ids.has(e.id) || typeof e.at !== "string" || !injuryLogTypes.includes(e.type) ||
        !nflTeams.some(({ id }) => id === e.teamId) || typeof e.player !== "string" || !e.player || e.player.length > 70 ||
        !isIntegerInRange(e.season, 1936, 2100) || !isIntegerInRange(e.week, 1, regularSeasonWeeks + 1) ||
        (e.weeks !== undefined && e.weeks !== null && !isIntegerInRange(e.weeks, 0, 52)) || (e.weeksMax !== undefined && !isIntegerInRange(e.weeksMax, 0, 104)) || (e.ir !== undefined && typeof e.ir !== "boolean") ||
        ["playerId", "position", "injury", "note"].some((k) => e[k] !== undefined && (typeof e[k] !== "string" || e[k].length > 300))) return false;
    ids.add(e.id);
  }
  return true;
}
function logInjury(data, type, entry, note = "") {
  if (!Array.isArray(data.injuryLog)) data.injuryLog = [];
  const row = { id: newRecordId("injlog"), at: new Date().toISOString(), season: currentLeagueYear(), week: leagueCurrentWeek(data).week, type,
    player: entry.player, teamId: entry.teamId };
  if (entry.playerId) row.playerId = entry.playerId;
  if (entry.position) row.position = entry.position;
  if (entry.injury) row.injury = entry.injury;
  const left = injuryWeeksLeft(data, entry);
  if (left !== null && type !== "healthy") { row.weeks = left; if (entry.weeksExtra) row.weeksMax = left + entry.weeksExtra; }
  if (entry.ir !== undefined) row.ir = Boolean(entry.ir);
  if (note) row.note = String(note).slice(0, 300);
  data.injuryLog.push(row);
  if (data.injuryLog.length > 5000) data.injuryLog.splice(0, data.injuryLog.length - 5000);
  return row;
}

// The current injury for a player (by id, else by name + team), or null.
function injuryForPlayer(data, player, teamId) {
  const key = normalizePlayerName(player.name);
  return (data.injuries || []).find((entry) => (entry.playerId && entry.playerId === player.id) ||
    (!entry.playerId && normalizePlayerName(entry.player) === key && (!teamId || entry.teamId === teamId))) || null;
}

// ---- League members ----
// data.members = [{ id, name, teamId ("" = no team), role, contact?, joined?, notes? }]
// Team staff roles: any role without "Commissioner" in it can save everything but the Members list on nfl.nbn.today.
const memberRoles = ["Commissioner", "Co-Commissioner", "Owner", "General Manager", "Coach", "Consultant", "Waitlist"];
const memberTextLimits = { name: 60, role: 30, contact: 80, notes: 200 };
// A member's roles: role (the main one, which the sign-in server reads) plus roles (any others, e.g. a General Manager
// who is also an Owner). Commissioners and Co-Commissioners are owners too.
function memberRoleList(member) {
  const list = [member?.role || "", ...(Array.isArray(member?.roles) ? member.roles : [])].map((r) => String(r).trim()).filter(Boolean);
  if (list.some((r) => /^(co[\s-]*)?commissioner$/i.test(r)) && !list.some((r) => /^owner$/i.test(r))) list.push("Owner");
  return [...new Set(list)];
}
const memberHasRole = (member, pattern) => memberRoleList(member).some((r) => pattern.test(r));
// "Commissioner & Owner": the roles as entered (an implied Owner isn't repeated).
const memberRoleText = (member) => [member?.role, ...(member?.roles || [])].filter(Boolean).join(" & ");

function validMembers(members) {
  if (members === undefined) return true;
  if (!Array.isArray(members) || members.length > 500) return false;
  const ids = new Set();
  for (const member of members) {
    if (!member || typeof member.id !== "string" || !member.id || ids.has(member.id) ||
        typeof member.name !== "string" || !member.name.trim() || member.name.length > memberTextLimits.name ||
        typeof member.teamId !== "string" || (member.teamId && !nflTeams.some(({ id }) => id === member.teamId)) ||
        (member.joined !== undefined && (typeof member.joined !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(member.joined)))) return false;
    for (const field of ["role", "contact", "notes"]) {
      if (member[field] !== undefined && (typeof member[field] !== "string" || member[field].length > memberTextLimits[field])) return false;
    }
    if (member.roles !== undefined && (!Array.isArray(member.roles) || member.roles.length > 6 ||
        !member.roles.every((r) => typeof r === "string" && r.trim() && r.length <= memberTextLimits.role))) return false;
    ids.add(member.id);
  }
  return true;
}

function teamManagers(data, teamId) {
  return (data.members || []).filter((member) => member.teamId === teamId);
}

// ---- Media posts ----
// data.media = [{ id, title, type, date, author?, teams: [], url?, image? (data URI), body?, createdAt }]
const mediaTypes = { article: "Article", video: "Video", podcast: "Podcast", presser: "Press Conference", rankings: "Power Rankings", mock: "Mock Draft", independent: "Independent Media", graphic: "Graphic", announcement: "Announcement" };
const mediaTextLimits = { title: 200, author: 60, url: 500, body: 25000, voter: 60, blurb: 2000, player: 70, pos: 10, school: 80, note: 1500 };
// Power Rankings posts can carry a panel: ballots = [{ voter, order: [all 32 team ids, 1st first] }] (the first ballot is
// the writer's) and blurbs = { [teamId]: text }. The site averages the ballots into the published order (mediaRankings).
// Mock Draft posts can carry picks = [{ team, player?, pos?, school?, note?, image? (https link) }] in pick order (pick 1 first).
const mediaBallotLimit = 40, mediaPickLimit = 260;
// collaborators = [member names]: members the writer invited to work on a consensus Power Rankings or Mock Draft. They
// can edit the post with the writer, and on Power Rankings only the writer and they add ballots.
const mediaCollaboratorLimit = 20;
const mediaSameName = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase() && String(a || "").trim() !== "";
const mediaIsCollaborator = (post, name) => mediaSameName(post?.author, name) || (post?.collaborators || []).some((c) => mediaSameName(c, name));
function validMediaPanel(post) {
  if (post.collaborators !== undefined && (!Array.isArray(post.collaborators) || post.collaborators.length > mediaCollaboratorLimit ||
      !post.collaborators.every((c) => typeof c === "string" && c.trim() && c.length <= 60))) return false;
  const team = (id) => nflTeams.some((t) => t.id === id);
  const str = (v, max) => v === undefined || (typeof v === "string" && v.length <= max);
  if (post.ballots !== undefined) {
    if (!Array.isArray(post.ballots) || post.ballots.length > mediaBallotLimit) return false;
    for (const b of post.ballots) {
      if (!b || typeof b.voter !== "string" || !b.voter.trim() || b.voter.length > mediaTextLimits.voter || !Array.isArray(b.order) ||
          b.order.length !== nflTeams.length || new Set(b.order).size !== nflTeams.length || !b.order.every(team) || !str(b.at, 40)) return false;
    }
  }
  if (post.blurbs !== undefined && (!post.blurbs || typeof post.blurbs !== "object" || Array.isArray(post.blurbs) ||
      !Object.entries(post.blurbs).every(([id, text]) => team(id) && typeof text === "string" && text.length <= mediaTextLimits.blurb))) return false;
  if (post.picks !== undefined) {
    if (!Array.isArray(post.picks) || post.picks.length > mediaPickLimit) return false;
    for (const pick of post.picks) {
      if (!pick || !team(pick.team) || !["player", "pos", "school", "note"].every((k) => str(pick[k], mediaTextLimits[k])) ||
          (pick.image !== undefined && (typeof pick.image !== "string" || pick.image.length > 500 || !/^https?:\/\//i.test(pick.image)))) return false;
    }
  }
  return true;
}

// A Power Rankings post's published order: each team's average rank across the ballots (ties: more top votes, then name).
// Returns null when the post has no ballots. Each row: { team, place, avg, votes: [{ voter, rank }] }.
function mediaRankings(post) {
  const ballots = post?.ballots || [];
  if (!ballots.length) return null;
  const rows = nflTeams.map(({ id }) => {
    const votes = ballots.map((b) => ({ voter: b.voter, rank: b.order.indexOf(id) + 1 }));
    return { team: id, votes, avg: votes.reduce((sum, v) => sum + v.rank, 0) / votes.length, best: Math.min(...votes.map((v) => v.rank)) };
  });
  rows.sort((a, b) => a.avg - b.avg || a.best - b.best || teamName(a.team).localeCompare(teamName(b.team)));
  rows.forEach((row, i) => { row.place = i + 1; });
  return rows;
}
// The Power Rankings post with ballots published just before this one (by date, then when it was created), or null.
function previousMediaRankings(media, post) {
  const key = (p) => `${p.date}|${p.createdAt || ""}`;
  return (media || []).filter((p) => p.type === "rankings" && p.id !== post.id && p.ballots?.length && key(p) < key(post))
    .sort((a, b) => key(b).localeCompare(key(a)))[0] || null;
}

// NBNFL Twitter (twitter.html): short posts by GMs and commissioners.
// data.tweets = [{ id, author, teamId?, text, image?, date (ISO time), likes: [names], replyTo? }]
// What a tweet's image/GIF link shows. A direct picture or clip ({ img } / { video }) shows as is; a GIF site's page link
// becomes that site's own picture link where it can be worked out (Giphy), { klipy } for a Klipy page (its GIF is looked
// up with klipyMediaUrl), else the site's embeddable player ({ frame }: Tenor). page: true when the link is a page, not the picture itself (Discord then needs the picture looked up).
function tweetMedia(link) {
  let u;
  try { u = new URL(String(link || "")); } catch { return null; }
  if (u.protocol !== "https:") return null;
  const host = u.hostname.replace(/^www\./, "").toLowerCase();
  const path = u.pathname;
  if (/\.(gif|png|jpe?g|webp|avif)$/i.test(path)) return { img: u.href };
  if (/\.(mp4|webm)$/i.test(path)) return { video: u.href };
  if (host === "giphy.com" || host === "media.giphy.com") {
    const id = path.match(/^\/(?:gifs|stickers|embed)\/(?:[\w-]*-)?([A-Za-z0-9]{6,})\/?$/)?.[1] || path.match(/^\/media\/([A-Za-z0-9]+)/)?.[1];
    if (id) return { img: `https://media.giphy.com/media/${id}/giphy.gif`, page: !/\.gif$/.test(path) };
  }
  if (host === "klipy.com") {
    const m = path.match(/^\/(gifs|stickers|clips)\/([\w-]+)/);
    if (m) return { klipy: { kind: m[1], slug: m[2] }, page: true }; // looked up with klipyMediaUrl
  }
  if (host === "tenor.com") {
    const id = path.match(/-(\d{5,})\/?$/)?.[1] || path.match(/^\/embed\/(\d+)/)?.[1];
    if (id) return { frame: `https://tenor.com/embed/${id}`, page: true };
  }
  if (host === "imgur.com") {
    const id = path.match(/^\/([A-Za-z0-9]{5,8})$/)?.[1];
    if (id) return { img: `https://i.imgur.com/${id}.gif`, page: true };
  }
  return { img: u.href }; // anything else: try it as a picture (the post links to it if it doesn't load)
}

// A Klipy page's GIF (or, for a clip, its MP4), from Klipy's public lookup by slug. Remembered per page; null if not found.
const klipyMediaCache = new Map();
function klipyMediaUrl(kind, slug) {
  const key = `${kind}/${slug}`;
  if (!klipyMediaCache.has(key)) {
    klipyMediaCache.set(key, fetch(`https://api.klipy.com/api/v1/${kind}/${encodeURIComponent(slug)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        const f = j?.data?.file || {};
        const pick = (fmt) => ["md", "hd", "sm", "xs"].map((size) => f[size]?.[fmt]?.url).find((u) => /^https:\/\//.test(u || ""));
        return pick("gif") || pick("webp") || pick("mp4") || null;
      })
      .catch(() => null));
  }
  return klipyMediaCache.get(key);
}
// The link to store for a tweet's image: a Klipy page link becomes its GIF's own link (so it shows on the site and in
// Discord); any other link stays as typed.
async function resolveTweetImage(link) {
  const media = tweetMedia(link);
  if (media?.klipy) return (await klipyMediaUrl(media.klipy.kind, media.klipy.slug)) || link;
  return link;
}

const tweetLimits = { text: 280, author: 80, image: 500, count: 3000 };
function validTweets(list) {
  if (list === undefined) return true;
  if (!Array.isArray(list) || list.length > tweetLimits.count) return false;
  const ids = new Set();
  for (const t of list) {
    if (!t || typeof t.id !== "string" || !t.id || t.id.length > 80 || ids.has(t.id) ||
        typeof t.author !== "string" || !t.author.trim() || t.author.length > tweetLimits.author ||
        (t.teamId !== undefined && t.teamId !== "" && !nflTeams.some(({ id }) => id === t.teamId)) ||
        typeof t.text !== "string" || t.text.length > tweetLimits.text || (!t.text.trim() && !t.image) ||
        (t.image !== undefined && (typeof t.image !== "string" || t.image.length > tweetLimits.image || !/^https:\/\//i.test(t.image))) ||
        typeof t.date !== "string" || Number.isNaN(Date.parse(t.date)) ||
        !Array.isArray(t.likes) || t.likes.length > 500 || t.likes.some((n) => typeof n !== "string" || n.length > tweetLimits.author) ||
        (t.replyTo !== undefined && (typeof t.replyTo !== "string" || t.replyTo.length > 80)) ||
        (t.account !== undefined && (typeof t.account !== "string" || t.account.length > 80)) ||
        (t.by !== undefined && (typeof t.by !== "string" || t.by.length > tweetLimits.author))) return false;
    ids.add(t.id);
  }
  return true;
}
// Made-up NBNFL Twitter accounts members post from (a fan account, a parody, a burner…):
// data.tweetAccounts = [{ id, owner (member name), name, handle, avatar? (https image), bio?, createdAt }].
// A post from one has author = the account's name, account = its id and by = the member who runs it (shown only to
// commissioners). Up to 3 accounts per member; names and @handles are unique and can't be a member's own.
const tweetAccountLimits = { perMember: 3, name: 40, handle: 20, bio: 160, avatar: 500, count: 500 };
function validTweetAccounts(list) {
  if (list === undefined) return true;
  if (!Array.isArray(list) || list.length > tweetAccountLimits.count) return false;
  const ids = new Set(), handles = new Set();
  for (const a of list) {
    if (!a || typeof a.id !== "string" || !a.id || a.id.length > 80 || ids.has(a.id) ||
        typeof a.owner !== "string" || !a.owner || a.owner.length > tweetLimits.author ||
        typeof a.name !== "string" || !a.name.trim() || a.name.length > tweetAccountLimits.name ||
        typeof a.handle !== "string" || !/^[A-Za-z0-9_]{2,20}$/.test(a.handle) || handles.has(a.handle.toLowerCase()) ||
        (a.avatar !== undefined && (typeof a.avatar !== "string" || a.avatar.length > tweetAccountLimits.avatar || !/^https:\/\//i.test(a.avatar))) ||
        (a.bio !== undefined && (typeof a.bio !== "string" || a.bio.length > tweetAccountLimits.bio)) ||
        (a.createdAt !== undefined && typeof a.createdAt !== "string")) return false;
    ids.add(a.id); handles.add(a.handle.toLowerCase());
  }
  return true;
}
// "@JaneDoe" style handle for a display name.
const tweetHandle = (name) => String(name || "").replace(/[^A-Za-z0-9_]/g, "");

// News drafts (Media › Save draft): a post being written, kept until it's published or deleted. Only its writer sees
// it. [{ id, owner, savedAt, title?, type?, date?, author?, url?, body?, teams?, image?, ballotOrder?, blurbs?, picks?,
// collaborators?, editingId? (the published post it changes) }]
function validMediaDrafts(list) {
  if (list === undefined) return true;
  if (!Array.isArray(list) || list.length > 300) return false;
  const ids = new Set();
  const str = (v, max) => v === undefined || (typeof v === "string" && v.length <= max);
  return list.every((d) => {
    if (!d || typeof d.id !== "string" || !d.id || ids.has(d.id) || typeof d.owner !== "string" || d.owner.length > 60 || typeof d.savedAt !== "string") return false;
    ids.add(d.id);
    if (!str(d.title, 200) || !str(d.type, 30) || !str(d.date, 10) || !str(d.author, 60) || !str(d.url, 500) || !str(d.body, 25000) || !str(d.editingId, 80)) return false;
    if (d.image !== undefined && (typeof d.image !== "string" || d.image.length > 600000 || !/^data:image\/(jpeg|png|webp);base64,/.test(d.image))) return false;
    if (d.teams !== undefined && (!Array.isArray(d.teams) || !d.teams.every((t) => nflTeams.some(({ id }) => id === t)))) return false;
    if (d.ballotOrder !== undefined && (!Array.isArray(d.ballotOrder) || !d.ballotOrder.every((t) => nflTeams.some(({ id }) => id === t)))) return false;
    if (d.collaborators !== undefined && (!Array.isArray(d.collaborators) || d.collaborators.length > 20 || !d.collaborators.every((c) => typeof c === "string" && c.length <= 60))) return false;
    if (d.blurbs !== undefined && (!d.blurbs || typeof d.blurbs !== "object" || Array.isArray(d.blurbs) || JSON.stringify(d.blurbs).length > 100000)) return false;
    if (d.picks !== undefined && (!Array.isArray(d.picks) || d.picks.length > 300 || JSON.stringify(d.picks).length > 200000)) return false;
    return true;
  });
}
function validMedia(media) {
  if (media === undefined) return true;
  if (!Array.isArray(media) || media.length > 1000) return false;
  const ids = new Set();
  for (const post of media) {
    if (!post || typeof post.id !== "string" || !post.id || ids.has(post.id) ||
        typeof post.title !== "string" || !post.title.trim() || post.title.length > mediaTextLimits.title ||
        !Object.hasOwn(mediaTypes, post.type) || typeof post.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(post.date) ||
        !Array.isArray(post.teams) || post.teams.length > 32 || post.teams.some((id) => !nflTeams.some((team) => team.id === id)) ||
        (post.url !== undefined && (typeof post.url !== "string" || post.url.length > mediaTextLimits.url || !/^https?:\/\//i.test(post.url))) ||
        (post.image !== undefined && (typeof post.image !== "string" || post.image.length > 600000 || !/^data:image\/(jpeg|png|webp);base64,/.test(post.image)))) return false;
    for (const field of ["author", "body"]) {
      if (post[field] !== undefined && (typeof post[field] !== "string" || post[field].length > mediaTextLimits[field])) return false;
    }
    if (!validMediaPanel(post)) return false;
    ids.add(post.id);
  }
  return true;
}

// ---- Tips on League News posts ----
// A member tips a post's author in NB¥ on nfl.nbn.today (window.nbnfl.nby.tip moves the NB¥ on the nbn.today server);
// each tip the server accepts is logged here so the post can show its total.
// data.mediaTips = [{ id, mediaId, from, to, amount, at, ref? }]
function validMediaTips(list) {
  if (list === undefined) return true;
  if (!Array.isArray(list) || list.length > 20000) return false;
  const ids = new Set();
  return list.every((t) => {
    if (!t || typeof t.id !== "string" || !t.id || ids.has(t.id)) return false;
    ids.add(t.id);
    return typeof t.mediaId === "string" && ["from", "to"].every((k) => typeof t[k] === "string" && t[k].trim() && t[k].length <= 60) &&
      Number.isInteger(t.amount) && t.amount > 0 && t.amount <= 1000000 && typeof t.at === "string" && (t.ref === undefined || (typeof t.ref === "string" && t.ref.length <= 80));
  });
}
// The member who gets a post's tips: the one whose name matches the author.
const mediaTipRecipient = (data, post) => (data.members || []).find((m) => mediaSameName(m.name, post?.author)) || null;
function mediaTipTotals(data, mediaId) {
  const tips = (data.mediaTips || []).filter((t) => t.mediaId === mediaId);
  return { total: tips.reduce((a, t) => a + t.amount, 0), count: tips.length, tippers: [...new Set(tips.map((t) => t.from))], tips };
}

// ---- Awards ----
// data.awards = [{ id, season, award, winner, teamId?, teamText? (the team as written, for a name from earlier NFL history), position?, line? (stat boxes), notes? (older saves) }]
// The league's own awards, in display order. short = abbreviation; about = what a named award honors.
const awardInfo = [
  { name: "Most Valuable Player", short: "MVP" },
  { name: "Offensive Player Of The Year", short: "OPOY" },
  { name: "Defensive Player Of The Year", short: "DPOY" },
  { name: "Offensive Rookie Of The Year", short: "OROY" },
  { name: "Defensive Rookie Of The Year", short: "DROY" },
  { name: "Comeback Player Of The Year", short: "CPOY" },
  { name: "Coach Of The Year", short: "COTY", kind: "team" },
  { name: "General Manager Of The Year", short: "GMOY", kind: "team" },
  { name: "Kurt Warner Award", short: "Overachiever", about: "Overachiever Of The Year" },
  { name: "Shaq Barrett Award", short: "Best Value", about: "Best Value Signing" },
  { name: "Hershel Walker Award", short: "Fleece", about: "Fleece Of The Year", kind: "trade" }
];
const awardPresets = awardInfo.map(({ name }) => name);
const awardDetails = (name) => awardInfo.find((a) => a.name === name) || null;

// Older saves used other spellings ("Offensive Player of the Year", "GM of the Year"): match them to the league's names.
function upgradeAwards(data) {
  const aliases = { "gm of the year": "General Manager Of The Year", "comeback player": "Comeback Player Of The Year" };
  for (const entry of data.awards || []) {
    const key = String(entry.award).trim().toLowerCase();
    const match = awardPresets.find((name) => name.toLowerCase() === key) || aliases[key];
    if (match) entry.award = match;
  }
}
// notes: older saves' free text, and the trade details for a trade award (the Hershel Walker Award).
const awardTextLimits = { award: 60, winner: 70, position: 10, notes: 1200, teamText: 60 };
// Team names from earlier in NFL history → today's franchise (used when importing past award winners).
const historicTeamNames = {
  "baltimore colts": "IND", "boston patriots": "NE", "boston yanks": null, "houston oilers": "TEN", "tennessee oilers": "TEN", "oilers": "TEN",
  "los angeles raiders": "LV", "oakland raiders": "LV", "san diego chargers": "LAC", "st louis rams": "LAR", "st. louis rams": "LAR",
  "los angeles rams": "LAR", "cleveland rams": "LAR", "st louis cardinals": "ARI", "st. louis cardinals": "ARI", "phoenix cardinals": "ARI",
  "chicago cardinals": "ARI", "washington redskins": "WAS", "boston redskins": "WAS", "washington football team": "WAS", "redskins": "WAS",
  "decatur staleys": "CHI", "chicago staleys": "CHI", "portsmouth spartans": "DET", "pittsburgh pirates": "PIT", "phil-pitt": "PIT",
  "card-pitt": "PIT", "dallas texans": "KC", "new york titans": "NYJ", "titans of new york": "NYJ", "boston patriots ": "NE",
  "los angeles chargers ": "LAC", "baltimore ravens": "BAL", "cleveland browns": "CLE"
};
// Older team names used in Awards and Super Bowls (as imported), with today's franchise each is linked to, and how
// many records use it. Linking one (Older team names, on either page) updates every record with that name.
const oldTeamKey = (text) => String(text || "").trim().toLowerCase().replace(/\s+/g, " ").replace(/\.$/, "");
function oldTeamNames(data) {
  const names = new Map();
  const add = (text, teamId) => {
    if (!text) return;
    const key = oldTeamKey(text);
    const item = names.get(key) || { key, text, teamId: "", count: 0 };
    item.count += 1;
    if (!item.teamId && teamId) item.teamId = teamId;
    names.set(key, item);
  };
  for (const a of data.awards || []) add(a.teamText, a.teamId);
  for (const c of data.championships || []) { add(c.championText, c.champion); add(c.runnerUpText, c.runnerUp); }
  return [...names.values()];
}
function linkOldTeamName(data, key, teamId) {
  for (const a of data.awards || []) if (a.teamText && oldTeamKey(a.teamText) === key) a.teamId = teamId;
  for (const c of data.championships || []) {
    if (c.championText && oldTeamKey(c.championText) === key) c.champion = teamId;
    if (c.runnerUpText && oldTeamKey(c.runnerUpText) === key) c.runnerUp = teamId;
  }
  data.teamNameLinks = { ...(data.teamNameLinks || {}), [key]: teamId };
}
// The "Older team names" table (Awards and Super Bowls pages): box holds #…-old-count and a tbody.
function renderOldTeamPanel(box, data, editable, saved) {
  if (!box) return;
  const list = oldTeamNames(data).sort((a, b) => Number(Boolean(a.teamId)) - Number(Boolean(b.teamId)) || a.text.localeCompare(b.text));
  box.hidden = !editable || !list.length;
  if (box.hidden) return;
  const unlinked = list.filter((v) => !v.teamId).length;
  box.querySelector("[data-old-count]").textContent = unlinked ? `${unlinked} not linked` : "All linked";
  box.querySelector("tbody").replaceChildren(...list.map((item) => {
    const tr = document.createElement("tr");
    tr.insertCell().textContent = item.text;
    tr.insertCell().textContent = String(item.count);
    const select = document.createElement("select");
    select.setAttribute("aria-label", `Today's franchise for the ${item.text}`);
    select.append(new Option("No franchise today", ""), ...[...nflTeams].sort((a, b) => a.name.localeCompare(b.name)).map(({ id, name }) => new Option(name, id)));
    select.value = item.teamId;
    select.addEventListener("change", () => {
      linkOldTeamName(data, item.key, select.value);
      saved(select.value ? `The ${item.text} are linked to the ${teamName(select.value)}: their awards and Super Bowls count for that franchise.` : `The ${item.text} aren't linked to a franchise.`);
    });
    tr.insertCell().append(select);
    return tr;
  }));
}
// Today's franchise for a team name from any era, or null when there isn't one (a defunct team, or a typo).
// data.teamNameLinks = { "duluth eskimos": "" | teamId }: links the commissioner set by hand (Awards › Older team names).
function franchiseForTeamText(text, data = null) {
  const current = lookupTeamId(text);
  if (current) return current;
  const key = String(text || "").trim().toLowerCase().replace(/\s+/g, " ").replace(/\.$/, "");
  const manual = data?.teamNameLinks?.[key];
  if (manual && nflTeams.some(({ id }) => id === manual)) return manual;
  return historicTeamNames[key] || historicTeamNames[key.replace(/\./g, "")] || null;
}

// Pasted history (League History › Awards and Super Bowls): one row per line, columns split by tabs (pasted from a
// spreadsheet) or commas ("quoted, text" keeps its comma).
function splitPastedRow(line) {
  if (line.includes("\t")) return line.split("\t").map((cell) => cell.trim());
  const cells = [];
  let cell = "";
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (ch === "," && !quoted) { cells.push(cell.trim()); cell = ""; }
    else cell += ch;
  }
  cells.push(cell.trim());
  return cells;
}
// "MVP", "opoy", "Offensive Player of the Year", "Coach of the Year", "Kurt Warner"… → the league's award name.
// Anything else is kept as typed (a custom award).
function awardFromText(text) {
  const value = String(text || "").trim().replace(/\s+/g, " ");
  const key = value.toLowerCase().replace(/[.']/g, "");
  if (!key) return "";
  const aliases = { "coy": "Coach Of The Year", "gm of the year": "General Manager Of The Year", "gmoty": "General Manager Of The Year",
    "comeback player": "Comeback Player Of The Year", "cpoty": "Comeback Player Of The Year", "most valuable player": "Most Valuable Player",
    "overachiever of the year": "Kurt Warner Award", "best value signing": "Shaq Barrett Award", "fleece of the year": "Hershel Walker Award" };
  const found = awardInfo.find((a) => a.name.toLowerCase() === key || a.short.toLowerCase() === key ||
    a.name.toLowerCase().replace(/ award$/, "") === key || (a.about && a.about.toLowerCase() === key));
  return found?.name || aliases[key] || value.slice(0, awardTextLimits.award);
}

// ---- Award voting and Pro Bowl ballots (Season Information › Award Race) ----
// data.awardVotes = { [season]: { status?: "open" | "closed", ballots: { [memberId]: { awards?: { [award short]: [id, label] },
//   proBowl?: { ["AFC-QB"]: [[id, label], ...] } } } } }. One vote per award and up to a position's spots per Pro Bowl
// position, per member. Voting opens when the regular season ends (or when the commissioner opens it). marked: the Pro
// Bowlers whose "made a Pro Bowl" box (data.ppe.inputs) the vote checked, so closing again can take it back.
const awardVoteKeys = ["MVP", "OPOY", "DPOY", "OROY", "DROY", "CPOY", "COTY", "GMOY", "KW", "SB", "HW"];
// Spots per conference. IOL = guards and centers; EDGE = ends and outside linebackers; DL = interior linemen; LB = all
// other linebackers; KR / PR = return specialists (any position).
const proBowlSlots = [["QB", 3], ["RB", 3], ["FB", 1], ["WR", 4], ["TE", 2], ["OT", 3], ["IOL", 5], ["EDGE", 3], ["DL", 3],
  ["LB", 5], ["CB", 4], ["S", 3], ["K", 1], ["P", 1], ["KR", 1], ["PR", 1], ["LS", 1]];
// Positions on ballots saved before the change (still valid so old seasons load).
const proBowlLegacySlots = [["OG", 3], ["C", 2], ["DE", 3], ["DT", 3], ["OLB", 3], ["ILB", 2]];
function validAwardVotes(votes) {
  if (votes === undefined) return true;
  if (!votes || typeof votes !== "object" || Array.isArray(votes)) return false;
  const pair = (v) => Array.isArray(v) && v.length === 2 && typeof v[0] === "string" && v[0].length <= 80 && typeof v[1] === "string" && v[1].length <= 160;
  return Object.entries(votes).every(([year, s]) => isIntegerInRange(Number(year), 1990, 2100) && s && typeof s === "object" &&
    (s.status === undefined || s.status === "open" || s.status === "closed") &&
    (s.marked === undefined || (Array.isArray(s.marked) && s.marked.length <= 200 && s.marked.every((id) => typeof id === "string" && id.length <= 80))) &&
    s.ballots && typeof s.ballots === "object" && !Array.isArray(s.ballots) && Object.keys(s.ballots).length <= 300 &&
    Object.entries(s.ballots).every(([who, b]) => who.length <= 80 && b && typeof b === "object" &&
      (b.awards === undefined || (typeof b.awards === "object" && Object.entries(b.awards).every(([k, v]) => awardVoteKeys.includes(k) && pair(v)))) &&
      (b.proBowl === undefined || (typeof b.proBowl === "object" && Object.entries(b.proBowl).every(([k, list]) => {
        const [conf, pos] = k.split("-");
        const slot = proBowlSlots.find(([p]) => p === pos) || proBowlLegacySlots.find(([p]) => p === pos);
        return (conf === "AFC" || conf === "NFC") && slot && Array.isArray(list) && list.length <= slot[1] && list.every(pair);
      })))));
}
function validAwards(awards) {
  if (awards === undefined) return true;
  if (!Array.isArray(awards) || awards.length > 6000) return false;
  const ids = new Set();
  for (const entry of awards) {
    if (!entry || typeof entry.id !== "string" || !entry.id || ids.has(entry.id) || !isIntegerInRange(entry.season, 1920, 2100) ||
        typeof entry.award !== "string" || !entry.award.trim() || entry.award.length > awardTextLimits.award ||
        typeof entry.winner !== "string" || !entry.winner.trim() || entry.winner.length > awardTextLimits.winner ||
        (entry.teamId !== undefined && entry.teamId !== "" && !nflTeams.some(({ id }) => id === entry.teamId))) return false;
    for (const field of ["position", "notes", "teamText"]) {
      if (entry[field] !== undefined && (typeof entry[field] !== "string" || entry[field].length > awardTextLimits[field])) return false;
    }
    if (!validStatLine(entry.line, [...playerStatKeys, ...recordStatKeys])) return false;
    ids.add(entry.id);
  }
  return true;
}

// ---- Stat boxes (Awards and Super Bowl MVP) ----
// A stat line is a plain object of numbers, e.g. { passYds: 4812, passTd: 41 }.
const playerStatGroups = [
  { name: "Passing", stats: [["cmp", "CMP"], ["att", "ATT"], ["passYds", "PASS YDS"], ["passTd", "PASS TD"], ["int", "INT"]] },
  { name: "Rushing", stats: [["rushAtt", "CAR"], ["rushYds", "RUSH YDS"], ["rushTd", "RUSH TD"]] },
  { name: "Receiving", stats: [["rec", "REC"], ["recYds", "REC YDS"], ["recTd", "REC TD"]] },
  { name: "Defense", stats: [["tackles", "TKL"], ["tfl", "TFL"], ["sacks", "SACKS"], ["defInt", "INT"], ["ff", "FF"], ["fr", "FR"], ["pd", "PD"], ["defTd", "DEF TD"]] },
  { name: "Kicking", stats: [["fgm", "FGM"], ["fga", "FGA"], ["fgLong", "FG LONG"], ["xpm", "XPM"], ["xpa", "XPA"]] }
];
const playerStatKeys = playerStatGroups.flatMap((group) => group.stats.map(([key]) => key));
// Coach and GM awards record the team's season instead.
const recordStatGroups = [{ name: "Record", stats: [["w", "W"], ["l", "L"], ["t", "T"], ["pf", "PF"], ["pa", "PA"]] }];
const recordStatKeys = recordStatGroups.flatMap((group) => group.stats.map(([key]) => key));

function validStatLine(line, keys) {
  return line === undefined || (!!line && typeof line === "object" && !Array.isArray(line) &&
    Object.entries(line).every(([key, value]) => keys.includes(key) && typeof value === "number" && Number.isFinite(value) && value >= -200 && value <= 20000));
}

// Boxes to show, in order: [value, label]. Pairs (CMP/ATT, FGM/FGA, XPM/XPA, W-L-T) share one box.
function statTiles(line) {
  if (!line) return [];
  const has = (key) => line[key] !== undefined;
  const tiles = [];
  if (["w", "l", "t"].some(has)) tiles.push([`${line.w ?? 0}-${line.l ?? 0}${line.t ? `-${line.t}` : ""}`, "RECORD"]);
  if (has("pf")) tiles.push([String(line.pf), "PF"]);
  if (has("pa")) tiles.push([String(line.pa), "PA"]);
  const pairs = { cmp: ["att", "C/ATT"], fgm: ["fga", "FG"], xpm: ["xpa", "XP"] };
  const paired = new Set(Object.values(pairs).map(([key]) => key));
  for (const group of playerStatGroups) {
    for (const [key, label] of group.stats) {
      if (pairs[key]) {
        const [other, pairLabel] = pairs[key];
        if (has(key) && has(other)) tiles.push([`${line[key]}/${line[other]}`, pairLabel]);
        else if (has(key)) tiles.push([String(line[key]), label]);
        else if (has(other)) tiles.push([String(line[other]), group.stats.find(([k]) => k === other)[1]]);
      } else if (!paired.has(key) && has(key)) tiles.push([String(line[key]), label]);
    }
  }
  return tiles.map(([value, label]) => [/^-?\d+$/.test(value) && Math.abs(Number(value)) >= 1000 ? Number(value).toLocaleString("en-US") : value, label]);
}

function statTilesNode(line) {
  const grid = document.createElement("span");
  grid.className = "stat-tiles";
  grid.append(...statTiles(line).map(([value, label]) => {
    const tile = document.createElement("span");
    tile.className = "stat-tile";
    const v = document.createElement("b");
    v.textContent = value;
    const l = document.createElement("span");
    l.textContent = label;
    tile.append(v, l);
    return tile;
  }));
  return grid;
}

// Number inputs for a set of stat groups, named "stat-<key>".
function statInputsNode(groups, labelPrefix = "") {
  const wrap = document.createDocumentFragment();
  for (const group of groups) {
    const row = document.createElement("div");
    row.className = "stat-input-group";
    const title = document.createElement("span");
    title.className = "stat-input-group-name";
    title.textContent = group.name;
    row.append(title, ...group.stats.map(([key, label]) => {
      const field = document.createElement("label");
      field.textContent = label;
      const input = document.createElement("input");
      input.type = "number";
      input.name = `stat-${key}`;
      input.step = key === "sacks" ? "0.5" : "1";
      input.min = /Yds$/.test(key) ? "-200" : "0";
      input.max = "20000";
      input.inputMode = "decimal";
      input.setAttribute("aria-label", `${labelPrefix}${group.name.toLowerCase()} ${label}`);
      field.append(input);
      return field;
    }));
    wrap.append(row);
  }
  return wrap;
}

function readStatInputs(form, keys) {
  const line = {};
  for (const key of keys) {
    const input = form.elements[`stat-${key}`];
    const raw = input ? input.value.trim() : "";
    if (raw !== "" && Number.isFinite(Number(raw))) line[key] = Number(raw);
  }
  return Object.keys(line).length ? line : null;
}

function writeStatInputs(form, keys, line) {
  for (const key of keys) {
    const input = form.elements[`stat-${key}`];
    if (input) input.value = line?.[key] ?? "";
  }
}

// A player's numbers in one box score, as stat-box values.
function boxScoreStats(game, playerName) {
  const key = normalizePlayerName(playerName);
  const line = (category) => (game.players?.[category] || []).find((l) => normalizePlayerName(l.player) === key);
  const n = (v) => Number(v) || 0;
  const values = {};
  let team = "";
  const p = line("passing");
  if (p) { team = p.team; Object.assign(values, { cmp: n(p.cmp), att: n(p.att), passYds: n(p.yds), passTd: n(p.td), int: n(p.int) }); }
  const r = line("rushing");
  if (r && (n(r.att) || n(r.yds))) { team ||= r.team; Object.assign(values, { rushAtt: n(r.att), rushYds: n(r.yds), rushTd: n(r.td) }); }
  const c = line("receiving");
  if (c) { team ||= c.team; Object.assign(values, { rec: n(c.rec), recYds: n(c.yds), recTd: n(c.td) }); }
  const d = line("defense");
  if (d) {
    team ||= d.team;
    values.tackles = n(d.tackles);
    for (const [from, to] of [["tfl", "tfl"], ["sacks", "sacks"], ["int", "defInt"], ["intYds", "intYds"], ["ff", "ff"], ["fr", "fr"], ["frYds", "frYds"], ["pd", "pd"], ["sfty", "sfty"], ["blk", "blk"], ["td", "defTd"]]) if (n(d[from])) values[to] = n(d[from]);
  }
  const k = line("kicking");
  if (k) { team ||= k.team; Object.assign(values, { fgm: n(k.fgm), fga: n(k.fga), xpm: n(k.xpm), xpa: n(k.xpa) }); if (k.long) values.fgLong = n(k.long); }
  return Object.keys(values).length ? { values, team, position: p ? "QB" : k ? "K" : "" } : null;
}

// ---- Weekly awards (Top Players / Player of the Week) ----
// One shared formula for the Overview's Top Players and the Awards tab on player profiles.
const potwNum = (v) => Number(v) || 0;
const potwOffScore = (v) => potwNum(v.passYds) * 0.04 + potwNum(v.passTd) * 6 - potwNum(v.int) * 2 + potwNum(v.rushYds) * 0.1 + potwNum(v.rushTd) * 6 +
  potwNum(v.recYds) * 0.1 + potwNum(v.recTd) * 6 + potwNum(v.rec) * 0.5;
const potwDefScore = (v) => potwNum(v.tackles) * 0.5 + potwNum(v.tfl) + potwNum(v.sacks) * 5 + potwNum(v.defInt) * 4 + potwNum(v.intYds) * 0.1 +
  potwNum(v.ff) * 3 + potwNum(v.fr) * 3 + potwNum(v.frYds) * 0.1 + potwNum(v.pd) + potwNum(v.sfty) * 2 + potwNum(v.blk) * 2 + potwNum(v.defTd) * 6;
const potwConference = (teamId) => nflDivisions.find((d) => d.teams.includes(teamId))?.conference || "";
const potwWeekName = (week) => ({ 19: "Wild Card", 20: "Divisional", 21: "Conf. Championship", 22: "Super Bowl" })[week] || `Week ${week}`;
// "25 CAR, 206 RUSH YDS, 8.2 RUSH AVG, 2 RUSH TD, 4 REC, 14 REC YDS"
function potwStatLine(v, side) {
  const out = [];
  const fmt = (x) => (Number.isInteger(x) ? x.toLocaleString("en-US") : x.toFixed(1));
  const add = (n, label, always = false) => { if (always || potwNum(n)) out.push(`${fmt(potwNum(n))} ${label}`); };
  const avg = (yds, n) => (Math.round((potwNum(yds) / n) * 10) / 10).toFixed(1);
  if (side === "defense") {
    add(v.tackles, "TKL", true); add(v.tfl, "TFL"); add(v.sacks, potwNum(v.sacks) === 1 ? "SACK" : "SACKS"); add(v.defInt, "INT");
    if (potwNum(v.defInt) && potwNum(v.intYds)) add(v.intYds, "INT YDS");
    add(v.ff, "FF"); add(v.fr, "FR"); if (potwNum(v.fr) && potwNum(v.frYds)) add(v.frYds, "FR YDS");
    add(v.pd, "PD"); add(v.sfty, "SFTY"); add(v.blk, "BLK"); add(v.defTd, "TD");
    return out.join(", ");
  }
  if (potwNum(v.att)) { out.push(`${potwNum(v.cmp)}-${potwNum(v.att)}`); add(v.passYds, "PASS YDS", true); add(v.passTd, "PASS TD"); add(v.int, "INT"); }
  if (potwNum(v.rushAtt) || potwNum(v.rushYds)) {
    add(v.rushAtt, "CAR"); add(v.rushYds, "RUSH YDS", true);
    if (!potwNum(v.att) && potwNum(v.rushAtt) >= 5) out.push(`${avg(v.rushYds, potwNum(v.rushAtt))} RUSH AVG`);
    add(v.rushTd, "RUSH TD");
  }
  if (potwNum(v.rec)) { add(v.rec, "REC"); add(v.recYds, "REC YDS", true); if (potwNum(v.rec) >= 2) out.push(`${avg(v.recYds, potwNum(v.rec))} REC AVG`); add(v.recTd, "REC TD"); }
  return out.join(", ");
}
// Every player's combined line in one game: [{ name, team, values, playerId }]
function potwGamePerformers(game) {
  const names = new Map();
  for (const lines of Object.values(game.players || {})) for (const l of lines || []) {
    if (!l.player) continue;
    const key = normalizePlayerName(l.player);
    if (!names.has(key)) names.set(key, { name: l.player, playerId: "" });
    if (l.playerId && !names.get(key).playerId) names.get(key).playerId = l.playerId;
  }
  return [...names.values()].map(({ name, playerId }) => {
    const found = boxScoreStats(game, name);
    if (!found) return null;
    const mine = game.teams.find((t) => t.team === found.team), other = game.teams.find((t) => t.team !== found.team);
    const won = !!(mine && other && Number(mine.score) > Number(other.score));
    return { name, team: found.team, values: found.values, playerId, won };
  }).filter(Boolean);
}
// Players whose team won the game get this much extra (10%) on their Top Players points. Ties get nothing.
const potwWinBonus = 0.1;
// Every eligible player for one week's games, ranked: { AFC: { offense: [...], defense: [...] }, NFC: {...} }.
// Each entry: { name, team, playerId, values, points }. A player counts on the side where his points are higher.
function potwRanked(weekGames) {
  const out = { AFC: { offense: [], defense: [] }, NFC: { offense: [], defense: [] } };
  for (const p of weekGames.flatMap((g) => potwGamePerformers(g))) {
    const conf = potwConference(p.team);
    if (!out[conf]) continue;
    const off = potwOffScore(p.values), def = potwDefScore(p.values);
    if (off <= 0 && def <= 0) continue; // snaps-only lines (linemen, special teamers) have no points
    const side = off >= def ? "offense" : "defense";
    const base = Math.round((side === "offense" ? off : def) * 100) / 100;
    const points = Math.round(base * (p.won ? 1 + potwWinBonus : 1) * 100) / 100;
    out[conf][side].push({ ...p, base, points });
  }
  for (const conf of ["AFC", "NFC"]) for (const side of ["offense", "defense"]) out[conf][side].sort((a, b) => b.points - a.points);
  return out;
}
// data.potwOverrides = [{ season, week, conf: "AFC"|"NFC", side: "offense"|"defense", name, team, playerId? }]:
// the commissioner's own pick for a Top Players slot (Admin › Top Players), replacing the points leader.
function potwOverride(data, season, week, conf, side) {
  return (data?.potwOverrides || []).find((o) => o.season === season && o.week === week && o.conf === conf && o.side === side) || null;
}
function validPotwOverrides(list) {
  if (list === undefined) return true;
  if (!Array.isArray(list) || list.length > 2000) return false;
  const keys = new Set();
  for (const o of list) {
    if (!o || !isIntegerInRange(o.season, 1920, 2100) || !isIntegerInRange(o.week, 1, 22) || !["AFC", "NFC"].includes(o.conf) ||
        !["offense", "defense"].includes(o.side) || typeof o.name !== "string" || !o.name.trim() || o.name.length > 80 ||
        !nflTeams.some(({ id }) => id === o.team) || (o.playerId !== undefined && (typeof o.playerId !== "string" || o.playerId.length > 120))) return false;
    const key = `${o.season}|${o.week}|${o.conf}|${o.side}`;
    if (keys.has(key)) return false;
    keys.add(key);
  }
  return true;
}
// The four picks for one week's games: [{ conf, side, player|null, manual }], AFC/NFC offense then defense.
// With data, a commissioner override for that week replaces the points leader.
function potwPicks(weekGames, data = null) {
  const ranked = potwRanked(weekGames);
  const season = data && weekGames.length ? boxSeason(data, weekGames[0]).season : null;
  const week = weekGames[0]?.week;
  return [["AFC", "offense"], ["NFC", "offense"], ["AFC", "defense"], ["NFC", "defense"]].map(([conf, side]) => {
    const o = data ? potwOverride(data, season, week, conf, side) : null;
    if (o) {
      const key = normalizePlayerName(o.name);
      const hit = weekGames.flatMap((g) => potwGamePerformers(g)).find((p) => normalizePlayerName(p.name) === key && p.team === o.team);
      if (hit) return { conf, side, player: { ...hit, playerId: hit.playerId || o.playerId || "" }, manual: true };
    }
    return { conf, side, player: ranked[conf][side][0] || null, manual: false };
  });
}
// Every weekly award ever won: [{ season, week, conf, side, award, name, team, playerId, values, line }].
// Past seasons count every week; the season in play only counts weeks whose scheduled games are all logged.
function weeklyAwardWinners(data) {
  const games = allCountedGames(data).filter((g) => g.teams?.length === 2 && Number.isInteger(g.week) && g.week >= 1 && g.week <= 22);
  const groups = new Map();
  for (const g of games) {
    const season = boxSeason(data, g).season;
    const key = `${season}|${g.week}`;
    if (!groups.has(key)) groups.set(key, { season, week: g.week, games: [] });
    groups.get(key).games.push(g);
  }
  const current = seasonInPlay(data);
  let lastDone = Infinity;
  if (current !== null) {
    const now = games.filter((g) => boxSeason(data, g).season === current);
    const sched = regularSchedule(data).filter((s) => !s.season || s.season === current);
    let week = now.length ? Math.max(...now.map((g) => g.week)) : 0;
    const unplayed = (w) => {
      const played = new Set(now.filter((g) => g.week === w).flatMap((g) => g.teams.map((t) => t.team)));
      return sched.some((s) => s.week === w && !played.has(s.away) && !played.has(s.home));
    };
    while (week >= 1 && unplayed(week)) week -= 1;
    lastDone = week;
  }
  const out = [];
  for (const { season, week, games: list } of groups.values()) {
    if (season === current && week > lastDone) continue;
    for (const { conf, side, player, manual } of potwPicks(list, data)) {
      if (!player) continue;
      out.push({ season, week, conf, side, award: `${conf} ${side === "offense" ? "Offensive" : "Defensive"} Player of the Week`,
        name: player.name, team: player.team, playerId: player.playerId, values: player.values, line: potwStatLine(player.values, side), manual });
    }
  }
  return out.sort((a, b) => b.season - a.season || b.week - a.week);
}
// Weekly awards won by one profile player (linked lines first, else the name on that team).
function playerWeeklyAwards(data, player) {
  return weeklyAwardWinners(data).filter((a) => {
    if (a.playerId) return a.playerId === player.id;
    const found = findPlayerByName(data, a.name, a.team);
    return found ? found.player.id === player.id : false;
  });
}

// Preseason box scores (game.preseason === true) are kept and shown, but never count toward standings, season or career
// stats, the record book, leaders or the current week.
const isPreseasonGame = (game) => game?.preseason === true;
// "Week 3", "Preseason Week 2", "Playoffs"… for showing a box score's week.
const gameWeekLabel = (game) => isPreseasonGame(game) ? (game.week ? `Preseason Week ${game.week}` : "Preseason")
  : game?.week ? (game.week > 18 ? "Playoffs" : `Week ${game.week}`) : "";
// The season being played: the standings' season (or Season Stats'). null = not set, so every game counts.
const seasonInPlay = (data) => data?.standings?.season ?? data?.stats?.season ?? null;
// Box scores that count toward this season's stats, leaders and week: regular season and playoffs of the season in play
// (once the league year rolls over, last season's games stay on file for the record book, game log and history).
const countedGames = (data) => {
  const season = seasonInPlay(data);
  return (data?.games || []).filter((game) => !isPreseasonGame(game) && (season === null || boxSeason(data, game).season === season));
};
// Every season's non-preseason box scores (record book, game history, schedule results).
const allCountedGames = (data) => (data?.games || []).filter((game) => !isPreseasonGame(game));

// ---- Offseason (the Super Bowl to June 1) ----
// Seasons whose Super Bowl (a Week 22 box score) has been logged: { [season]: true }. Cached per games list.
const crownedCache = new WeakMap();
function crownedSeasons(data) {
  const games = data?.games || [];
  const hit = crownedCache.get(games);
  if (hit && hit.n === games.length) return hit.seasons;
  const seasonsDone = {};
  for (const g of games) if (!isPreseasonGame(g) && g.week === 22) seasonsDone[boxSeason(data, g).season] = true;
  crownedCache.set(games, { n: games.length, seasons: seasonsDone });
  return seasonsDone;
}
const seasonCrowned = (data, season) => Boolean(crownedSeasons(data)[season]);
// League rule: once a Super Bowl winner is crowned, the offseason runs until June 1 of the next calendar year. In that
// window in-season free agency (Front Office › Free Agency, team sheet › Free Agents) is closed: offseason signings go
// through Offseason › Free Agent Bidding. Returns { season, until: "YYYY-MM-DD" } while it's on, else null.
function offseasonWindow(data, now = new Date()) {
  const done = Object.keys(crownedSeasons(data)).map(Number).filter(Number.isInteger);
  if (!done.length) return null;
  const season = Math.max(...done);
  const until = `${season + 1}-06-01`;
  return localDateString(now) < until ? { season, until } : null;
}
// Offseason free agent bidding (Offseason › Free Agent Bidding) opens March 3, two days into the new league year, and
// runs through the offseason window. Returns { open, opensOn: "YYYY-MM-DD", window } (opensOn: next March 3 if no window).
function faBiddingStatus(data, now = new Date()) {
  const window = offseasonWindow(data, now);
  const today = localDateString(now);
  const season = window ? window.season : seasonInPlay(data) ?? currentLeagueYear(now);
  const opensOn = `${season + 1}-03-03`;
  const test = data.faBidSettings?.test === true;
  return { open: test || (Boolean(window) && today >= opensOn), opensOn, window, test };
}
const dateLongText = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
const offseasonUntilText = (w) => new Date(`${w.until}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
function freeAgencyLockText(w) {
  return `Free agency is closed for the offseason. The ${w.season} season is over, and in-season free agency reopens on ${offseasonUntilText(w)}. Offseason signings go through Offseason › Free Agent Bidding (bidding opens March 3).`;
}
// A league year's draft is finished when its draft-room order is set and every pick in it has been made.
function draftFinalized(data, year) {
  const order = draftOrderFor(data, year);
  if (!order.length) return false;
  const made = new Set((data.draftHistory || []).filter((d) => d.year === year).map((d) => d.pick));
  return order.every((slot) => made.has(slot.pick));
}

// ---- Starting totals (season to date) ----
// A pasted Season Stats table can be marked "season totals through week N" (table.throughWeek). Its numbers become each
// player's starting totals, and only box scores after week N add to them, so a league can start logging box scores
// partway through a season. Columns are matched by header; anything else in the table (averages, ratings) is recomputed.
const statBaselineFields = (() => {
  const GP = /^(GP|G|GMS|GAMES|GAMESPLAYED)$/, DP = /^(DP|DOWNSPLAYED)$/, LONG = /^(LNG|LONG|LG)$/, TD = /^(TD|TDS|TOUCHDOWNS)$/, YDS = /^(YDS|YARDS)$/;
  return {
    passing: { gp: GP, cmp: /^(CMP|COMP|COMPLETIONS|PASSCMP)$/, att: /^(ATT|ATTEMPTS|PASSATT)$/, yds: /^(YDS|YARDS|PASSYDS|PASSINGYARDS)$/,
      td: /^(TD|TDS|PASSTD|PASSTDS)$/, int: /^(INT|INTS|INTERCEPTIONS)$/, long: LONG, sacks: /^(SACKS|SACKED|SCK|SK|TIMESSACKED)$/, dp: DP },
    rushing: { gp: GP, att: /^(ATT|CAR|CARRIES|RUSH|RUSHES|RUSHATT|ATTEMPTS)$/, yds: /^(YDS|YARDS|RUSHYDS|RUSHINGYARDS)$/, td: /^(TD|TDS|RUSHTD|RUSHTDS)$/,
      fumb: /^(FUM|FUMB|FUMBLES)$/, btk: /^(BTK|BRKTKL|BROKENTACKLES)$/, yac: /^(YAC|YCO|YARDSAFTERCONTACT)$/, long: LONG, dp: DP },
    receiving: { gp: GP, rec: /^(REC|RECEPTIONS|CATCHES)$/, yds: /^(YDS|YARDS|RECYDS|RECEIVINGYARDS)$/, td: /^(TD|TDS|RECTD|RECTDS)$/,
      rac: /^(RAC|YAC|YARDSAFTERCATCH)$/, long: LONG, dp: DP },
    blocking: { gp: GP, pancakes: /^(PANCAKES?|PNK|PAN)$/, sacks: /^(SACKSALLOWED|SACKALLOWED|SA|SACKS?)$/, dp: DP },
    defense: { gp: GP, solo: /^(SOLO)$/, ast: /^(AST|ASST|ASSISTS?)$/, tackles: /^(TKL|TACKLES|TAK|TOT|TOTAL|COMB|TOTALTACKLES)$/, tfl: /^(TFL)$/,
      sacks: /^(SACKS?|SCK|SK)$/, int: /^(INT|INTS|INTERCEPTIONS)$/, intYds: /^(INTYDS|INTYARDS)$/, intLong: /^(INTLNG|INTLG|INTLONG)$/, pd: /^(PD|DEFL|PDEF|PASSDEF|PASSESDEFENDED)$/,
      ff: /^(FF|FFUMB|FORCEDFUMBLES?)$/, fr: /^(FR|FMREC|FUMREC|FUMBLERECOVERIES?)$/, frYds: /^(FRYDS|FMYDS|FUMYDS)$/,
      blk: /^(BLK|BLOCK|BLOCKS|BLOCKEDKICKS)$/, sfty: /^(SFTY|SAF|SAFETY|SAFETIES)$/, td: /^(TD|TDS|DEFTD)$/, dp: DP },
    kicking: { gp: GP, fgm: /^(FGM|FG)$/, fga: /^(FGA)$/, xpm: /^(XPM|XP)$/, xpa: /^(XPA)$/, long: /^(LNG|LONG|LG|FGLNG|FGLONG)$/,
      ko: /^(KO|KICKOFFS)$/, koTb: /^(KOTB|KICKOFFTB|TBKO)$/, dp: DP },
    punting: { gp: GP, punts: /^(PUNTS?|NO)$/, yds: /^(YDS|YARDS|PUNTYDS)$/, netYds: /^(NETYDS|NET)$/, in20: /^(IN20|INSIDE20|I20)$/,
      tb: /^(TB|TOUCHBACKS)$/, blk: /^(BLK|BLOCK|BLOCKED)$/, long: LONG, dp: DP },
    kickReturn: { gp: GP, ret: /^(KR|RET|RETURNS|ATT|NO)$/, yds: YDS, td: TD, long: LONG, dp: DP },
    puntReturn: { gp: GP, ret: /^(PR|RET|RETURNS|ATT|NO)$/, yds: YDS, td: TD, long: LONG, dp: DP },
    general: { gp: GP, snaps: /^(SNAPS|DP|DOWNSPLAYED)$/ },
    // Team stats, as on Madden's Team Stats pages (Offense, Defense, Conversions, Red Zone, Penalties, Turnovers).
    // Wins, losses and points come from the games themselves (see gameTables); these are the stat columns.
    team: { gp: GP, w: /^(W|WINS)$/, l: /^(L|LOSSES)$/, t: /^(T|TIES)$/, pf: /^(PF|PTSFOR|POINTSFOR)$/,
      pa: /^(PA|PTSAGAINST|POINTSAGAINST|POINTSALLOWED|PTSALLOWED)$/, firstDowns: /^(1STD|1STDOWNS|FIRSTDOWNS|FD)$/,
      totalYds: /^(TOTALYDS|TOTAL)$/, totalOffense: /^(TOTYDS|OFFYDS|OFF|TOTALOFFENSE|YDS)$/, totalPlays: /^(PLAYS|TOTALPLAYS)$/, rushAtt: /^(RUSHATT|RUSHES)$/,
      rushYds: /^(RUSHYDS|RUSH)$/, rushTd: /^(RUSHTD|RTD)$/, cmp: /^(CMP|COMP)$/, att: /^(ATT|PASSATT)$/, passYds: /^(PASSYDS|PASS)$/, passTd: /^(PASSTD|PTD)$/,
      dTotal: /^(DEFTOTAL|DEFYDS|YDSALLOWED)$/, dPass: /^(DEFPASS|PASSALLOWED)$/, dRush: /^(DEFRUSH|RUSHALLOWED)$/, dSack: /^(SACKS|SACK|DEFSACKS)$/,
      dFum: /^(DEFFUM)$/, dInt: /^(DEFINT)$/,
      thirdConv: /^(3DC)$/, thirdAtt: /^(3DA)$/, fourthConv: /^(4DC)$/, fourthAtt: /^(4DA)$/, twoPtConv: /^(2PC)$/, twoPtAtt: /^(2PA)$/,
      redZoneTd: /^(RZTD)$/, redZoneFg: /^(RZFG)$/, dRzTd: /^(DEFRZTD)$/, dRzFg: /^(DEFRZFG)$/,
      give: /^(GIVE|GIVEAWAYS|TO|TURNOVERS)$/, interceptions: /^(INTTHROWN|INT|INTS)$/, fumblesLost: /^(FUMLOST|FUMBLESLOST)$/,
      take: /^(TAKE|TAKEAWAYS)$/, takeInt: /^(TAKEINT|DINT)$/, fumRec: /^(FUMREC)$/,
      puntReturnYds: /^(PRYDS)$/, kickReturnYds: /^(KRYDS)$/, penalties: /^(PEN|PENALTIES)$/, penaltyYds: /^(PENYDS)$/ }
  };
})();
const statKickSplits = { 29: /^(029|FG029|0TO29|U30|129|FG129)$/, 39: /^(3039|FG3039|30TO39)$/, 49: /^(4049|FG4049|40TO49)$/, 50: /^(50|FG50|50PLUS|50UP)$/ };
const statBaselineHeaderKey = (header) => String(header).toUpperCase().replace(/[^A-Z0-9]/g, "");
const statBaselineNumber = (text) => {
  const cleaned = String(text ?? "").trim().replace(/[,+]/g, "");
  return cleaned !== "" && /^-?\d*\.?\d+$/.test(cleaned) ? Number(cleaned) : null;
};
// { throughWeek, lines: [{ player, team, gp, ...box score fields }] } for a category with starting totals, else null.
// Madden has no General page: downs played (DP) sit on the Passing, Rushing, Receiving and Defense pages. So when General
// has no starting totals of its own, its snaps come from a DP/Snaps column on those tables, once per player (a QB on both
// Passing and Rushing shows the same downs played twice).
const statSnapSources = ["passing", "rushing", "receiving", "defense", "blocking", "kicking", "punting"];
function statBaselineLines(data, key) {
  if (key === "general" && !Number.isInteger(data?.stats?.tables?.general?.throughWeek)) return statBaselineSnapsFromPages(data);
  return statBaselineLinesFromTable(data, key);
}
function statBaselineSnapsFromPages(data) {
  const byPlayer = new Map();
  let throughWeek = 0;
  for (const source of statSnapSources) {
    const table = data?.stats?.tables?.[source];
    if (!table || !Number.isInteger(table.throughWeek)) continue;
    const snapsIdx = table.headers.map(statBaselineHeaderKey).findIndex((h) => statBaselineFields.general.snaps.test(h));
    if (snapsIdx === -1) continue;
    const headers = table.headers.map(statBaselineHeaderKey);
    const nameIdx = statBaselineNameIndex(table, source);
    const teamIdx = headers.findIndex((h) => /^(TEAM|TM|CLUB)$/.test(h));
    const gpIdx = headers.findIndex((h) => statBaselineFields.general.gp.test(h));
    throughWeek = Math.max(throughWeek, table.throughWeek);
    const resolve = statRowResolver(data);
    const occs = statRowOccurrences(table, nameIdx, teamIdx);
    for (const [rowIndex, row] of table.rows.entries()) {
      const raw = String(row[nameIdx] ?? "").trim();
      const occ = occs[rowIndex];
      const snaps = statBaselineNumber(row[snapsIdx]);
      if (!raw || snaps == null) continue;
      const teamText = teamIdx === -1 ? "" : String(row[teamIdx] ?? "").trim();
      const team = lookupTeamId(teamText) || teamText;
      const gp = (gpIdx === -1 ? null : statBaselineNumber(row[gpIdx])) || 0;
      const found = resolve(source, raw, team, occ).entry;
      const player = found ? found.player.name : raw;
      // Unlinked repeats of one name can't be told apart across pages, so they share a key (as before).
      const k = `${found ? found.player.id : normalizePlayerName(raw)}|${team}`;
      const had = byPlayer.get(k);
      if (!had) byPlayer.set(k, { player, team, gp, snaps, ...(found ? { playerId: found.player.id, rawName: raw } : {}) });
      else { had.snaps = Math.max(had.snaps, snaps); had.gp = Math.max(had.gp, gp); }
    }
  }
  return byPlayer.size ? { throughWeek, lines: [...byPlayer.values()], fromPages: true } : null;
}
function statBaselineNameIndex(table, key) {
  const headers = table.headers.map(statBaselineHeaderKey);
  const col = (re) => headers.findIndex((h) => re.test(h));
  const idx = key === "team" ? col(/^(TEAM|TM|CLUB)$/) : col(/^(PLAYER|NAME|PLAYERNAME|FULLNAME)$/);
  return idx === -1 ? 0 : idx;
}
function statBaselineLinesFromTable(data, key) {
  const table = data?.stats?.tables?.[key];
  const fields = statBaselineFields[key];
  if (!table || !fields || !Number.isInteger(table.throughWeek) || !Array.isArray(table.rows)) return null;
  const headers = table.headers.map(statBaselineHeaderKey);
  const col = (re) => headers.findIndex((h) => re.test(h));
  const teamIdx = col(/^(TEAM|TM|CLUB)$/);
  const nameIdx = statBaselineNameIndex(table, key);
  const idx = Object.fromEntries(Object.entries(fields).map(([field, re]) => [field, col(re)]));
  const resolve = statRowResolver(data);
  const occs = statRowOccurrences(table, nameIdx, teamIdx);
  const kickSplitIdx = key === "kicking" ? Object.entries(statKickSplits).map(([range, re]) => [range, col(re)]).filter(([, i]) => i !== -1) : [];
  const lines = [];
  for (const [rowIndex, row] of table.rows.entries()) {
    const name = String(row[nameIdx] ?? "").trim();
    if (!name) continue;
    const occ = occs[rowIndex];
    const teamText = String(row[teamIdx] ?? "").trim();
    const team = key === "team" ? lookupTeamId(name) || name : teamIdx === -1 ? "" : lookupTeamId(teamText) || teamText;
    const line = { player: name, team };
    const found = key === "team" ? null : resolve(key, name, team, occ).entry;
    if (found) Object.assign(line, { player: found.player.name, playerId: found.player.id, rawName: name });
    else if (occ) line.dup = occ; // kept apart from the other row with this name
    for (const [field, i] of Object.entries(idx)) if (i !== -1) line[field] = statBaselineNumber(row[i]);
    // Field goals by distance, written made/attempted ("7/9") under 0-29, 30-39, 40-49 and 50+.
    if (key === "kicking") for (const [range, i] of kickSplitIdx) {
      const m = String(row[i] ?? "").match(/^\s*(\d+)\s*\/\s*(\d+)\s*$/);
      if (m) { line[`fgm${range}`] = Number(m[1]); line[`fga${range}`] = Number(m[2]); }
    }
    if (key === "defense" && line.tackles == null && (line.solo != null || line.ast != null)) line.tackles = (line.solo || 0) + (line.ast || 0);
    line.gp = Number.isFinite(line.gp) ? line.gp : key === "team" ? (line.w || 0) + (line.l || 0) + (line.t || 0) : 0;
    lines.push(line);
  }
  return { throughWeek: table.throughWeek, lines };
}
// ---- Linking pasted stat rows to players ----
// A pasted row ("J.Allen", BUF) counts for the player the commissioner linked it to, else the one player it fits:
// the exact name, else first initial + last name on that team, else the only such player in the league.
const statLinkKey = (name, team) => `${normalizePlayerName(name)}|${team || ""}`;
const statRowResolverCache = new WeakMap();
function statRowResolver(data) {
  const index = playerNameIndex(data);
  const links = data?.stats?.links || null;
  const hit = statRowResolverCache.get(data);
  if (hit && hit.index === index && hit.links === links) return hit.resolve;
  const byLast = new Map(), byId = new Map();
  for (const list of index.values()) for (const entry of list) {
    if (!byId.has(entry.player.id)) byId.set(entry.player.id, entry);
    const words = normalizePlayerName(entry.player.name).split(" ");
    const last = words[words.length - 1];
    if (!byLast.has(last)) byLast.set(last, []);
    byLast.get(last).push({ entry, first: words[0] });
  }
  const auto = (name, team) => {
    const exact = index.get(normalizePlayerName(name)) || [];
    const pick = (list) => {
      const people = [...new Map(list.map((e) => [e.player.id, e])).values()];
      const onTeam = people.filter((e) => e.teamId === team);
      if (onTeam.length) return onTeam.length === 1 ? onTeam[0] : null;
      return people.length === 1 ? people[0] : null;
    };
    if (exact.length) return pick(exact);
    const parts = normalizePlayerName(String(name).replace(/\./g, ". ")).split(" ").filter(Boolean);
    if (parts.length < 2) return null;
    const first = parts[0], last = parts[parts.length - 1];
    return pick((byLast.get(last) || []).filter((c) => (first.length === 1 ? c.first.startsWith(first) : c.first === first)).map((c) => c.entry));
  };
  const memo = new Map();
  // → { entry: { player, teamId } | null, how: "linked" | "auto" | null }
  // occ: for a name and team that appear on more than one row of a table (two J.Campbells on DET), which row this is
  // (1, 2, ...). Each such row is linked on its own, in its own category, and is never matched automatically.
  const resolve = (category, name, team, occ = 0) => {
    const key = statLinkKey(name, team) + (occ ? `#${occ}` : "");
    const id = links?.[`${category}:${key}`] ?? (occ ? undefined : links?.[key]);
    if (id) {
      const linked = byId.get(id) || findPlayerById(data, id);
      if (linked) return { entry: linked, how: "linked" };
    }
    if (occ) return { entry: null, how: null };
    if (!memo.has(key)) memo.set(key, auto(name, team));
    const entry = memo.get(key);
    return { entry, how: entry ? "auto" : null };
  };
  statRowResolverCache.set(data, { index, links, resolve });
  return resolve;
}
function statRowPlayer(data, category, name, team, occ = 0) { return statRowResolver(data)(category, name, team, occ); }
// For each row of a pasted table: 0 when its name and team appear once, else which of the repeats it is (1, 2, ...).
function statRowOccurrences(table, nameIdx, teamIdx) {
  const keyOf = (row) => statLinkKey(String(row[nameIdx] ?? "").trim(), teamIdx === -1 ? "" : lookupTeamId(String(row[teamIdx] ?? "").trim()) || String(row[teamIdx] ?? "").trim());
  const counts = new Map();
  for (const row of table.rows) { const k = keyOf(row); counts.set(k, (counts.get(k) || 0) + 1); }
  const seen = new Map();
  return table.rows.map((row) => {
    const k = keyOf(row);
    if (counts.get(k) < 2) return 0;
    const n = (seen.get(k) || 0) + 1;
    seen.set(k, n);
    return n;
  });
}

// A box score counts toward a category unless that category's starting totals already cover its week.
const gameAfterBaseline = (game, baseline) => !baseline || !(Number.isInteger(game.week) && game.week >= 1 && game.week <= baseline.throughWeek);

// A player's regular-season totals: starting totals (if any) plus every logged box score after them (weeks 1–18).
function seasonBoxScoreStats(data, playerName) {
  let total = null;
  const bases = {};
  for (const k of boxScoreCategories) { const b = statBaselineLines(data, k); if (b) bases[k] = b; }
  const sources = [];
  let coveredWeek = 0; // his games up to this week are already in his starting totals' GP
  if (Object.keys(bases).length) {
    const key = normalizePlayerName(playerName);
    const players = Object.fromEntries(Object.entries(bases).map(([k, b]) => [k, b.lines]));
    const mine = Object.values(bases).flatMap((b) => b.lines.filter((l) => normalizePlayerName(l.player) === key).map((l) => ({ gp: l.gp || 0, week: b.throughWeek })));
    sources.push({ game: { players }, games: Math.max(0, ...mine.map((m) => m.gp)) });
    coveredWeek = Math.max(0, ...mine.map((m) => m.week));
  }
  for (const game of countedGames(data)) {
    if (game.week != null && (game.week < 1 || game.week > 18)) continue;
    const players = {};
    for (const [k, lines] of Object.entries(game.players || {})) if (gameAfterBaseline(game, bases[k])) players[k] = lines;
    sources.push({ game: { ...game, players }, games: coveredWeek && Number.isInteger(game.week) && game.week <= coveredWeek ? 0 : 1 });
  }
  for (const source of sources) {
    const found = boxScoreStats(source.game, playerName);
    if (!found) continue;
    if (!total) total = { values: {}, team: found.team, position: found.position, games: 0 };
    total.games += source.games;
    for (const [key, value] of Object.entries(found.values)) {
      total.values[key] = key === "fgLong" ? Math.max(total.values[key] || 0, value) : Math.round(((total.values[key] || 0) + value) * 10) / 10;
    }
  }
  return total;
}

// ---- Super Bowl champions ----
// data.championships = [{ id, season, champion, runnerUp?, championText?, runnerUpText? (a team as written, for a name from
// earlier NFL history; champion is "" when it has no franchise today), championScore?, runnerUpScore?, mvp?, mvpPosition?, mvpLine?, gm? }]
// mvpLine = { passYds: 281, passTd: 2, ... } — the MVP's individual stat boxes (keys from mvpStatGroups).
// Older entries may also carry mvpStats (a typed stat line) and notes.
const championshipLimits = { mvp: 70, mvpPosition: 10, gm: 70 };
const championshipLegacyLimits = { mvpStats: 200, notes: 300 };
const mvpStatGroups = playerStatGroups;
const mvpStatKeys = playerStatKeys;

function validChampionships(list) {
  if (list === undefined) return true;
  if (!Array.isArray(list) || list.length > 500) return false;
  const teamIds = new Set(nflTeams.map(({ id }) => id));
  const ids = new Set();
  const seasonsSeen = new Set();
  for (const entry of list) {
    if (!entry || typeof entry.id !== "string" || !entry.id || ids.has(entry.id) ||
        !isIntegerInRange(entry.season, 1920, 2100) || seasonsSeen.has(entry.season)) return false;
    // A team is one of today's 32, or (for a team that folded) "" with its name in championText / runnerUpText.
    const teamOk = (id, text) => teamIds.has(id) || (id === "" && typeof text === "string" && text.trim() !== "");
    if (!teamOk(entry.champion, entry.championText) ||
        (entry.runnerUp !== undefined && (!teamOk(entry.runnerUp, entry.runnerUpText) || (entry.runnerUp && entry.runnerUp === entry.champion)))) return false;
    for (const field of ["championText", "runnerUpText"]) {
      if (entry[field] !== undefined && (typeof entry[field] !== "string" || entry[field].length > 60)) return false;
    }
    for (const field of ["championScore", "runnerUpScore"]) {
      if (entry[field] !== undefined && !isIntegerInRange(entry[field], 0, 200)) return false;
    }
    for (const [field, limit] of Object.entries({ ...championshipLimits, ...championshipLegacyLimits })) {
      if (entry[field] !== undefined && (typeof entry[field] !== "string" || entry[field].length > limit)) return false;
    }
    if (!validStatLine(entry.mvpLine, playerStatKeys)) return false;
    ids.add(entry.id);
    seasonsSeen.add(entry.season);
  }
  return true;
}

// Older saves kept "Super Bowl Champion" and "Super Bowl MVP" as awards; they now live on the Super Bowl Champions page.
function moveSuperBowlAwards(data) {
  if (!Array.isArray(data.championships)) data.championships = [];
  if (!Array.isArray(data.awards)) return;
  const teamIds = new Set(nflTeams.map(({ id }) => id));
  const isName = (entry, name) => String(entry.award).trim().toLowerCase() === name;
  const moved = new Set();
  for (const entry of data.awards) {
    if (!isName(entry, "super bowl champion")) continue;
    const team = teamIds.has(entry.teamId) ? entry.teamId : nflTeams.find(({ id, name }) => [id, name].some((v) => v.toLowerCase() === entry.winner.trim().toLowerCase()))?.id;
    if (!team || data.championships.some((c) => c.season === entry.season)) continue;
    const record = { id: newRecordId("title"), season: entry.season, champion: team };
    if (entry.notes) record.notes = entry.notes.slice(0, championshipLegacyLimits.notes);
    data.championships.push(record);
    moved.add(entry);
  }
  for (const entry of data.awards) {
    if (!isName(entry, "super bowl mvp")) continue;
    const record = data.championships.find((c) => c.season === entry.season);
    if (!record || record.mvp) continue;
    record.mvp = entry.winner.slice(0, championshipLimits.mvp);
    moved.add(entry);
  }
  if (moved.size) data.awards = data.awards.filter((entry) => !moved.has(entry));
}

// ---- Schedule ----
// data.schedule = [{ id, season, week (1–18 regular season, 19 Wild Card, 20 Divisional, 21 Conference, 22 Super Bowl), away, home, date?, time?, note? }]
const scheduleWeekLabels = { 19: "Wild Card", 20: "Divisional", 21: "Conference Championships", 22: "Super Bowl" };
const scheduleWeekName = (week) => scheduleWeekLabels[week] || `Week ${week}`;
// Preseason games are on the schedule too (preseason: true, week 0 = Hall of Fame Game, 1–4 = preseason weeks). They
// show on the Schedule page but stay out of the regular-season slate, betting, Game of the Week and so on.
const preseasonWeeks = [0, 1, 2, 3, 4];
const isPreseasonScheduled = (game) => game?.preseason === true;
const regularSchedule = (data) => (data?.schedule || []).filter((game) => !isPreseasonScheduled(game));
const preseasonWeekName = (week) => (week === 0 ? "Hall of Fame Game" : `Preseason Week ${week}`);
const scheduledWeekName = (game) => (isPreseasonScheduled(game) ? preseasonWeekName(game.week) : scheduleWeekName(game.week));
// Week keys for menus and tabs: "P0"–"P4" for preseason, "1"–"22" otherwise.
const scheduleWeekKey = (game) => (isPreseasonScheduled(game) ? `P${game.week}` : String(game.week));
const parseScheduleWeekKey = (key) => (String(key).startsWith("P") ? { preseason: true, week: Number(String(key).slice(1)) } : { preseason: false, week: Number(key) });
const scheduleWeekKeyName = (key) => scheduledWeekName(parseScheduleWeekKey(key));
// Reads a week cell: "Pre 2", "Preseason Week 2", "P2", "HOF" / "Hall of Fame" (preseason), or a regular week / playoff
// round. With preseasonMode, plain numbers 0–4 are preseason weeks. Returns { week, preseason } or null.
function scheduleWeekFromText(text, preseasonMode = false) {
  const t = String(text).trim().toLowerCase();
  if (/hall\s*of\s*fame|^hof$/.test(t)) return { week: 0, preseason: true };
  const pre = t.match(/^(?:p|pre|preseason|pre-season|ps)\s*(?:week|wk)?\s*(\d)$/);
  if (pre) return preseasonWeeks.includes(Number(pre[1])) ? { week: Number(pre[1]), preseason: true } : null;
  const n = Number(t.replace(/^(week|wk)\s*/, ""));
  if (preseasonMode) return Number.isInteger(n) && preseasonWeeks.includes(n) && t !== "" ? { week: n, preseason: true } : null;
  if (Number.isInteger(n) && n >= 1 && n <= 22) return { week: n, preseason: false };
  if (/wild/.test(t)) return { week: 19, preseason: false };
  if (/divisional/.test(t)) return { week: 20, preseason: false };
  if (/conf|championship/.test(t)) return { week: 21, preseason: false };
  if (/super/.test(t)) return { week: 22, preseason: false };
  return null;
}

function validSchedule(schedule) {
  if (schedule === undefined) return true;
  if (!Array.isArray(schedule) || schedule.length > 3000) return false;
  const teamIds = new Set(nflTeams.map(({ id }) => id));
  const ids = new Set();
  for (const game of schedule) {
    if (!game || typeof game.id !== "string" || !game.id || ids.has(game.id) || !isIntegerInRange(game.season, 2000, 2100) ||
        (game.preseason !== undefined && game.preseason !== true) ||
        !(isPreseasonScheduled(game) ? preseasonWeeks.includes(game.week) : isIntegerInRange(game.week, 1, 22)) || !teamIds.has(game.away) || !teamIds.has(game.home) || game.away === game.home ||
        (game.date !== undefined && (typeof game.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(game.date))) ||
        (game.time !== undefined && (typeof game.time !== "string" || game.time.length > 20)) ||
        (game.note !== undefined && (typeof game.note !== "string" || game.note.length > 80)) ||
        (game.streamer !== undefined && (typeof game.streamer !== "string" || game.streamer.length > 60))) return false;
    ids.add(game.id);
  }
  return true;
}

// The box score (from the Season Stats page) for a scheduled game, if one was added.
function resultForScheduled(data, game) {
  const pool = isPreseasonScheduled(game) ? (data.games || []).filter(isPreseasonGame) : allCountedGames(data);
  return pool.find((played) => {
    const teams = played.teams.map(({ team }) => team);
    return teams.includes(game.away) && teams.includes(game.home) &&
      (played.week == null || played.week === game.week);
  }) || null;
}

// ---- Trade block ----
// data.tradeBlock = [{ id, player, playerId?, teamId, position?, asking?, notes?, date }]
const tradeBlockLimits = { player: 70, position: 10, asking: 120, notes: 300 };

function validTradeBlock(list) {
  if (list === undefined) return true;
  if (!Array.isArray(list) || list.length > 2000) return false;
  const ids = new Set();
  for (const entry of list) {
    if (!entry || typeof entry.id !== "string" || !entry.id || ids.has(entry.id) ||
        typeof entry.player !== "string" || !entry.player.trim() || entry.player.length > tradeBlockLimits.player ||
        !nflTeams.some(({ id }) => id === entry.teamId) ||
        typeof entry.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date) ||
        (entry.playerId !== undefined && typeof entry.playerId !== "string")) return false;
    for (const field of ["position", "asking", "notes"]) {
      if (entry[field] !== undefined && (typeof entry[field] !== "string" || entry[field].length > tradeBlockLimits[field])) return false;
    }
    ids.add(entry.id);
  }
  return true;
}

// ---- Position groups (Roster Breakdown) ----
const rosterPositionGroups = [
  ["QB", "Quarterbacks", ["QB"]],
  ["RB", "Running backs", ["RB", "HB", "FB"]],
  ["WR", "Wide receivers", ["WR"]],
  ["TE", "Tight ends", ["TE"]],
  ["OL", "Offensive line", ["OL", "OT", "T", "LT", "RT", "OG", "G", "LG", "RG", "C", "IOL"]],
  ["DL", "Defensive line", ["DL", "DE", "DT", "NT", "EDGE", "ED", "IDL"]],
  ["LB", "Linebackers", ["LB", "OLB", "ILB", "MLB", "WLB", "SLB"]],
  ["DB", "Defensive backs", ["DB", "CB", "S", "FS", "SS", "NB", "SAF"]],
  ["ST", "Special teams", ["K", "P", "LS", "PK"]]
];

function positionGroupFor(position) {
  const first = String(position || "").toUpperCase().split(/[\s/,-]+/).find(Boolean) || "";
  const group = rosterPositionGroups.find(([, , list]) => list.includes(first));
  return group ? group[0] : "OTHER";
}

// ---- Depth charts (team sheet "Depth Chart" tab) ----
// data.depthCharts = { [teamId]: { slots: { QB: [playerId or "", …], … }, schemes: { offense, defense, offPlaybook, defPlaybook } } }
// LE/RE stay the stored slot keys; Madden calls them LEDG/REDG, so that's what the site shows.
const depthSlotLabel = (slot) => ({ LE: "LEDG", RE: "REDG" })[slot] || slot;
const depthChartSections = [
  ["Offense", [["QB", 3], ["HB", 4], ["FB", 3], ["WR", 6], ["TE", 4], ["LT", 3], ["LG", 3], ["C", 3], ["RG", 3], ["RT", 3]]],
  ["Defense", [["LE", 3], ["DT", 6], ["RE", 3], ["SAM", 3], ["MIKE", 4], ["WILL", 3], ["CB", 6], ["FS", 3], ["SS", 3]]],
  ["Special Teams", [["K", 3], ["P", 3], ["LS", 3], ["KR", 5], ["PR", 5], ["KOS", 3]]],
  ["Specialists", [["3DRB", 3], ["GAD", 3], ["PWHB", 3], ["SLWR", 3], ["RLE", 3], ["RRE", 3], ["RDT", 3], ["NT", 3], ["SUBLB", 3], ["SLCB", 3]]]
];
const depthSlotSizes = Object.fromEntries(depthChartSections.flatMap(([, rows]) => rows));
const depthSchemeFields = { offense: 60, defense: 60, offPlaybook: 60, defPlaybook: 60, jersey: 120 };
// Jerseys a team can wear (Admin › Site Appearance › Team jerseys): data.teamJerseys = { [teamId]: [{ id, name,
// side: "home" | "away" | "either", image (a shrunk data:image/… or an https link) }] }. A GM picks one on the depth
// chart for the team's next unplayed game, from the ones for that game's side; it goes in with the depth chart changes
// as schemes.jersey = "<name> · Week N home|away".
const teamJerseyLimits = { perTeam: 24, name: 40, image: 200000 };
// Beers v Rodney (league lore, fan-voices.js): the score the commissioner typed in on Site Appearance, and when.
// Detroit games added after "from" count on top of it. { beers, rodney, from: ISO time }.
function validBeersVsRodney(t) {
  if (t === undefined) return true;
  return !!t && typeof t === "object" && !Array.isArray(t) && isIntegerInRange(t.beers, 0, 9999) && isIntegerInRange(t.rodney, 0, 9999) &&
    typeof t.from === "string" && !Number.isNaN(Date.parse(t.from)) && Object.keys(t).every((k) => ["beers", "rodney", "from"].includes(k));
}
function validTeamJerseys(map) {
  if (map === undefined) return true;
  if (!map || typeof map !== "object" || Array.isArray(map)) return false;
  for (const [teamId, list] of Object.entries(map)) {
    if (!nflTeams.some(({ id }) => id === teamId) || !Array.isArray(list) || list.length > teamJerseyLimits.perTeam) return false;
    const ids = new Set();
    for (const j of list) {
      if (!j || typeof j.id !== "string" || !j.id || j.id.length > 80 || ids.has(j.id) ||
          typeof j.name !== "string" || !j.name.trim() || j.name.length > teamJerseyLimits.name ||
          !["home", "away", "either"].includes(j.side) ||
          typeof j.image !== "string" || j.image.length > teamJerseyLimits.image || !/^(data:image\/(png|jpeg|webp|gif);base64,|https:\/\/)/i.test(j.image)) return false;
      ids.add(j.id);
    }
  }
  return true;
}
// A team's next game on the schedule that hasn't been played (no box score for that week and matchup):
// { week, season, home (bool), opponent } or null.
function teamNextUnplayedGame(data, teamId) {
  const season = seasonInPlay(data);
  const logged = new Set(countedGames(data).map((g) => `${g.week}|${(g.teams || []).map((t) => t.team).sort().join("|")}`));
  const next = (data.schedule || [])
    .filter((g) => (g.away === teamId || g.home === teamId) && !isPreseasonScheduled(g) && Number.isInteger(g.week) && (season === null || g.season === season))
    .filter((g) => !logged.has(`${g.week}|${[g.away, g.home].sort().join("|")}`))
    .sort((a, b) => a.week - b.week)[0];
  return next ? { week: next.week, season: next.season, home: next.home === teamId, opponent: next.home === teamId ? next.away : next.home } : null;
}
// Jerseys a team may pick for that game: its side's plus the ones marked "either".
const teamJerseysFor = (data, teamId, home) => (data.teamJerseys?.[teamId] || []).filter((j) => j.side === "either" || j.side === (home ? "home" : "away"));
const jerseyChoiceText = (jersey, game) => `${jersey.name} · Week ${game.week} ${game.home ? "home" : "away"}`;
const autoSubGroups = [["Offense", ["QB", "HB", "WR", "TE/FB", "OL"]], ["Defense", ["DE", "DT", "LB", "CB", "S"]]];
const autoSubKeys = autoSubGroups.flatMap(([, groups]) => groups);

function validDepthCharts(charts) {
  if (charts === undefined) return true;
  if (!charts || typeof charts !== "object" || Array.isArray(charts)) return false;
  for (const [teamId, chart] of Object.entries(charts)) {
    if (!nflTeams.some(({ id }) => id === teamId) || !chart || typeof chart !== "object") return false;
    if (chart.slots !== undefined) {
      if (!chart.slots || typeof chart.slots !== "object") return false;
      for (const [slot, ids] of Object.entries(chart.slots)) {
        if (!Object.hasOwn(depthSlotSizes, slot) || !Array.isArray(ids) || ids.length > depthSlotSizes[slot] ||
            ids.some((id) => typeof id !== "string" || id.length > 100)) return false;
      }
    }
    if (chart.autoSubs !== undefined) {
      if (!chart.autoSubs || typeof chart.autoSubs !== "object") return false;
      for (const [group, values] of Object.entries(chart.autoSubs)) {
        if (!autoSubKeys.includes(group) || !values || typeof values !== "object") return false;
        for (const [dir, value] of Object.entries(values)) {
          if (!["in", "out"].includes(dir) || !isIntegerInRange(value, 0, 100)) return false;
        }
      }
    }
    if (chart.schemes !== undefined) {
      if (!chart.schemes || typeof chart.schemes !== "object") return false;
      for (const [field, value] of Object.entries(chart.schemes)) {
        if (!Object.hasOwn(depthSchemeFields, field) || typeof value !== "string" || value.length > depthSchemeFields[field]) return false;
      }
    }
  }
  return true;
}

// ---- Stream updates (Admin → Stream Updates) ----
// When a team changes its depth chart, the changes are queued here for the commissioner to apply in Madden.
// data.streamUpdates = [{ id, teamId, createdAt, updatedAt, done, doneAt?, changes: [{ slot, index, from, to }] }]
// slot is a depth chart spot (QB, WR, …) with index 0-based, or "scheme:<field>" for Team Schemes (index -1).
function validStreamUpdates(list) {
  if (list === undefined) return true;
  if (!Array.isArray(list) || list.length > 3000) return false;
  const ids = new Set();
  for (const u of list) {
    if (!u || typeof u.id !== "string" || !u.id || ids.has(u.id) || !nflTeams.some(({ id }) => id === u.teamId) ||
        typeof u.createdAt !== "string" || typeof u.done !== "boolean" || !Array.isArray(u.changes) || u.changes.length > 400 ||
        u.changes.some((c) => !c || typeof c.slot !== "string" || c.slot.length > 40 || !Number.isInteger(c.index) ||
          typeof c.from !== "string" || typeof c.to !== "string" || c.from.length > 100 || c.to.length > 100)) return false;
    ids.add(u.id);
  }
  return true;
}

// Player upgrades locked in by teams (team sheet › Player Ratings › "Lock in"), for the commissioner to make in Madden
// (Admin › Stream Updates › Player Upgrades). A team's week stays locked while its entry exists; the commissioner
// unlocks it by removing the entry.
// data.upgradeLocks = [{ id, teamId, season, week, createdAt, done, doneAt?, players: [{ id, name, position, from, to }] }]
function validUpgradeLocks(list) {
  if (list === undefined) return true;
  if (!Array.isArray(list) || list.length > 3000) return false;
  const ids = new Set();
  for (const u of list) {
    if (!u || typeof u.id !== "string" || !u.id || ids.has(u.id) || !nflTeams.some(({ id }) => id === u.teamId) ||
        !isIntegerInRange(u.season, 1936, 2100) || !isIntegerInRange(u.week, 1, ratingWeeks) || typeof u.createdAt !== "string" ||
        typeof u.done !== "boolean" || !Array.isArray(u.players) || u.players.length > 10 ||
        u.players.some((p) => !p || typeof p.id !== "string" || typeof p.name !== "string" || p.name.length > 80 ||
          (p.position !== undefined && typeof p.position !== "string") || !(p.from === null || isIntegerInRange(p.from, 0, 99)) ||
          !(p.to === null || isIntegerInRange(p.to, 0, 99)))) return false;
    ids.add(u.id);
  }
  return true;
}
const upgradeLockFor = (data, season, teamId, week) => (data.upgradeLocks || []).find((u) => u.teamId === teamId && u.season === season && u.week === week) || null;
// A week's upgrades close for teams once the league has moved past that week (the current week is later); the
// commissioner can still pick and lock earlier weeks.
const ratingWeekClosed = (data, week) => { try { return week < leagueCurrentWeek(data).week; } catch { return false; } };
// A week the league hasn't reached yet (Madden can release ratings ahead of the league's schedule): not open to teams yet.
const ratingWeekAhead = (data, week) => { try { const now = leagueCurrentWeek(data).week; return Number.isInteger(now) && week > now; } catch { return false; } };
// Teams pick and lock in upgrades for the league's current week only; earlier weeks are over and later ones aren't open
// yet. The commissioner can change any week.
const ratingMayEditWeek = (data, week) => (!ratingWeekClosed(data, week) && !ratingWeekAhead(data, week)) ||
  (typeof siteIsCommissioner === "function" ? siteIsCommissioner() : true);
const ratingWeekClosedText = (week, data = typeof officeData !== "undefined" ? officeData : null) => data && ratingWeekAhead(data, week)
  ? `${ratingWeekLabel(week)} upgrades open when the league reaches Week ${week}. Right now it's Week ${leagueCurrentWeek(data).week}.`
  : `${ratingWeekLabel(week)} is over, so its upgrades are closed. Ask the commissioner if something needs changing.`;
// ---- Automatic rating updates (a change of 3 or more, up or down) ----
// They apply on their own (ratingTimeline), so they don't wait for a team to lock in: they're queued for the stream
// (Admin › Player Upgrades) and posted to Discord as soon as the ratings are in. Weeks before autoUpgradeSince (when
// this started) aren't queued. data.autoUpgradeDone = { [season]: { [week]: { [teamId]: doneAt } } }.
const autoUpgradeSince = { 2026: 11 };
function validAutoUpgradeDone(v) {
  if (v === undefined) return true;
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  return Object.entries(v).every(([year, weeks]) => isIntegerInRange(Number(year), 1990, 2100) && weeks && typeof weeks === "object" &&
    Object.entries(weeks).every(([w, teams]) => isIntegerInRange(Number(w), 1, ratingWeeks) && teams && typeof teams === "object" &&
      Object.entries(teams).every(([id, at]) => nflTeams.some((t) => t.id === id) && typeof at === "string" && at.length <= 40)));
}
// [{ id, teamId, season, week, auto: true, done, doneAt?, createdAt, players: [{ id, name, position, from, to }] }] for each
// team-week with automatic changes (from autoUpgradeSince on), in the same shape as an upgrade lock.
function autoUpgradeEntries(data, season = seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0]) {
  const since = autoUpgradeSince[season] ?? 1;
  const latest = ratingLatestWeek(data, season);
  if (latest < since) return [];
  const createdAt = data.ratings?.[season]?.ea?.updatedAt || new Date().toISOString();
  const out = new Map();
  for (const { id: teamId } of nflTeams) {
    for (const player of data.teams?.[teamId]?.roster || []) {
      if (!isPlayerOnSeason(player, season) || isPracticeSquad(seasonEntry(player, season))) continue;
      let rows;
      try { rows = ratingTimeline(data, season, player.id); } catch { continue; }
      for (let w = since; w <= latest; w += 1) {
        const row = rows[w];
        if (!row || Math.abs(row.change) < ratingAutoThreshold || row.overall === null) continue;
        const key = `${w}-${teamId}`;
        if (!out.has(key)) {
          const doneAt = data.autoUpgradeDone?.[season]?.[w]?.[teamId];
          out.set(key, { id: `auto-${season}-${w}-${teamId}`, teamId, season, week: w, auto: true, done: Boolean(doneAt), ...(doneAt ? { doneAt } : {}), createdAt, players: [] });
        }
        out.get(key).players.push({ id: player.id, name: player.name, position: String(player.seasons?.[season]?.position || "").slice(0, 12),
          from: rows[w - 1]?.overall ?? null, to: row.overall, change: row.change });
      }
    }
  }
  return [...out.values()];
}
function setAutoUpgradeDone(data, entry, done) {
  const all = { ...(data.autoUpgradeDone || {}) };
  const season = { ...(all[entry.season] || {}) };
  const week = { ...(season[entry.week] || {}) };
  if (done) week[entry.teamId] = new Date().toISOString(); else delete week[entry.teamId];
  if (Object.keys(week).length) season[entry.week] = week; else delete season[entry.week];
  if (Object.keys(season).length) all[entry.season] = season; else delete all[entry.season];
  if (Object.keys(all).length) data.autoUpgradeDone = all; else delete data.autoUpgradeDone;
}

// Lock a team's picks for a week and queue them for the stream. Returns the entry, or { error }.
function lockRatingUpgrades(data, season, teamId, week) {
  if (upgradeLockFor(data, season, teamId, week)) return { error: `${ratingWeekLabel(week)} is already locked in.` };
  if (!ratingMayEditWeek(data, week)) return { error: ratingWeekClosedText(week, data) };
  const picks = ratingTeamPicks(data, season, teamId, week);
  const players = picks.map((id) => {
    const found = findPlayerById(data, id);
    const rows = ratingTimeline(data, season, id);
    return { id, name: found?.player.name || "Unknown player", position: String(found?.player.seasons?.[season]?.position || "").slice(0, 12),
      from: rows[week - 1]?.overall ?? null, to: rows[week]?.overall ?? null };
  });
  if (!Array.isArray(data.upgradeLocks)) data.upgradeLocks = [];
  const entry = { id: newRecordId("upgrade"), teamId, season, week, createdAt: new Date().toISOString(), done: false, players };
  data.upgradeLocks.push(entry);
  return entry;
}

// Adds depth chart changes for a team to the stream queue. Every change goes into the team's one open (not done)
// update, so a team has a single depth chart message until the commissioner marks it done (keeping each spot's
// original "from"; a spot changed back is dropped). After it's done, the next change starts a new one.
function recordStreamUpdate(data, teamId, changes) {
  if (!changes.length) return null;
  if (!Array.isArray(data.streamUpdates)) data.streamUpdates = [];
  const now = new Date();
  let update = data.streamUpdates.filter((u) => u.teamId === teamId && !u.done).sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)))[0];
  if (!update) {
    if (data.streamUpdates.length >= 3000) data.streamUpdates = data.streamUpdates.filter((u) => !u.done).slice(-2500);
    update = { id: newRecordId("stream"), teamId, createdAt: now.toISOString(), done: false, changes: [] };
    data.streamUpdates.push(update);
  }
  for (const change of changes) {
    const existing = update.changes.find((c) => c.slot === change.slot && c.index === change.index);
    if (existing) existing.to = change.to;
    else update.changes.push({ ...change });
  }
  update.changes = update.changes.filter((c) => c.from !== c.to).slice(0, 400);
  update.updatedAt = now.toISOString();
  if (!update.changes.length) data.streamUpdates = data.streamUpdates.filter((u) => u !== update);
  return update;
}

// ---- Key dates (Overview card) ----
// data.keyDates = [{ id, date: "YYYY-MM-DD", label, note? }]. Undefined means "never edited": show the defaults.
function validKeyDates(keyDates) {
  if (keyDates === undefined) return true;
  if (!Array.isArray(keyDates) || keyDates.length > 200) return false;
  const ids = new Set();
  for (const entry of keyDates) {
    if (!entry || typeof entry.id !== "string" || !entry.id || ids.has(entry.id) ||
        typeof entry.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date) ||
        typeof entry.label !== "string" || !entry.label || entry.label.length > 80 ||
        (entry.note !== undefined && (typeof entry.note !== "string" || entry.note.length > 140))) return false;
    ids.add(entry.id);
  }
  return true;
}

// The league's own contract-year rules: the league year starts March 1, and June 1 starts the post-June 1 window.
function defaultKeyDates(today = new Date()) {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const next = (month, day) => (new Date(start.getFullYear(), month - 1, day) >= start ? start.getFullYear() : start.getFullYear() + 1);
  const march = next(3, 1);
  const june = next(6, 1);
  return [
    { id: "default-march1", date: `${march}-03-01`, label: `${march} league year begins`, note: "Dead cap rules switch to the March 1 – May 31 window" },
    { id: "default-june1", date: `${june}-06-01`, label: "Post-June 1 window opens", note: "Dead cap rules switch to the June 1 – Feb 28 window" }
  ];
}

// ---- In-page confirmation ----
// Browser confirm() boxes are blocked in some places (the live preview returns "Cancel" without asking),
// so confirmations are drawn on the page. Resolves true for the confirm button, false otherwise.
function confirmAction(message, { confirmLabel = "Continue", cancelLabel = "Cancel", danger = false } = {}) {
  return new Promise((resolve) => {
    const previousFocus = document.activeElement;
    const overlay = document.createElement("div");
    overlay.className = "confirm-overlay";
    const box = document.createElement("div");
    box.className = "confirm-box";
    box.setAttribute("role", "alertdialog");
    box.setAttribute("aria-modal", "true");
    const text = document.createElement("p");
    text.id = `confirm-text-${Date.now()}`;
    text.textContent = message;
    box.setAttribute("aria-describedby", text.id);
    const actions = document.createElement("div");
    actions.className = "confirm-actions";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "workspace-button";
    cancel.textContent = cancelLabel;
    const ok = document.createElement("button");
    ok.type = "button";
    ok.className = `workspace-button confirm-ok${danger ? " is-danger" : ""}`;
    ok.textContent = confirmLabel;
    actions.append(cancel, ok);
    box.append(text, actions);
    overlay.append(box);
    const finish = (answer) => {
      document.removeEventListener("keydown", onKey, true);
      overlay.remove();
      if (previousFocus && typeof previousFocus.focus === "function") previousFocus.focus();
      resolve(answer);
    };
    const onKey = (event) => {
      if (event.key === "Escape") { event.preventDefault(); finish(false); }
      if (event.key === "Tab") {
        event.preventDefault();
        (document.activeElement === ok ? cancel : ok).focus();
      }
    };
    cancel.addEventListener("click", () => finish(false));
    ok.addEventListener("click", () => finish(true));
    overlay.addEventListener("click", (event) => { if (event.target === overlay) finish(false); });
    document.addEventListener("keydown", onKey, true);
    document.body.append(overlay);
    ok.focus();
  });
}

// ---- Sample league (loaded from Admin) ----
const sampleBackupKey = `${officeStorageKey}-before-sample`;
const sampleNoDataMarker = "__no-saved-data__";

function isSampleLeagueActive() {
  return Boolean(localStorage.getItem(sampleBackupKey)) && String(localStorage.getItem(officeStorageKey) || "").includes('"sampleLeague":true');
}

// The copy of the user's data is kept in IndexedDB (lots of room), with a small marker in localStorage.
// The full sample league is about 4 MB, so a second copy in localStorage would not fit.
const sampleBackupInDb = "__in-indexeddb__";
function sampleBackupDb() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) { reject(new Error("this browser can't keep a backup copy")); return; }
    const request = indexedDB.open("nbf-sample-backup", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("backup");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("the backup store couldn't be opened"));
  });
}
async function sampleBackupDo(mode, value) {
  const db = await sampleBackupDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("backup", mode === "get" ? "readonly" : "readwrite");
    const store = tx.objectStore("backup");
    const request = mode === "get" ? store.get("office") : mode === "put" ? store.put(value, "office") : store.delete("office");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    tx.oncomplete = () => db.close();
  });
}

// Saves the current data (or "no data") before the sample is loaded.
async function saveSampleBackup(raw) {
  await sampleBackupDo("put", raw === null ? sampleNoDataMarker : raw);
  const check = await sampleBackupDo("get");
  if (check !== (raw === null ? sampleNoDataMarker : raw)) throw new Error("the backup copy couldn't be checked");
  localStorage.setItem(sampleBackupKey, sampleBackupInDb);
}

async function restoreFromSampleBackup() {
  const marker = localStorage.getItem(sampleBackupKey);
  if (marker === null) throw new Error("no saved copy was found");
  const backup = marker === sampleBackupInDb ? await sampleBackupDo("get") : marker;
  if (backup === undefined || backup === null) throw new Error("the saved copy is missing");
  localStorage.removeItem(officeStorageKey); // free the room the sample used before putting the copy back
  if (backup !== sampleNoDataMarker) localStorage.setItem(officeStorageKey, backup);
  localStorage.removeItem(sampleBackupKey);
  if (marker === sampleBackupInDb) await sampleBackupDo("delete").catch(() => {});
  globalThis.refreshNavNotifications?.();
}

// A notice at the top of every page while the sample is loaded.
function showSampleBanner() {
  let active = false;
  try { active = isSampleLeagueActive(); } catch { active = false; }
  let banner = document.querySelector(".sample-banner");
  if (!active) { banner?.remove(); return; }
  if (banner) return;
  banner = document.createElement("div");
  banner.className = "sample-banner";
  banner.setAttribute("role", "note");
  const text = document.createElement("span");
  text.innerHTML = "<strong>Sample league.</strong> You're looking at a made-up league 8 weeks into its season, with made-up contracts and moves. ";
  const link = document.createElement("a");
  link.href = "#";
  link.textContent = "Remove Sample League";
  link.addEventListener("click", (event) => { event.preventDefault(); if (typeof removeSampleLeague === "function") removeSampleLeague(); });
  text.append("Use ", link, " (bottom of the menu) to get your own data back.");
  banner.append(text);
  (document.querySelector("main") || document.body).prepend(banner);
}
if (typeof document !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", showSampleBanner);
  else showSampleBanner();
  window.addEventListener("storage", (event) => { if (event.key === officeStorageKey || event.key === sampleBackupKey) showSampleBanner(); });
}

// ---- Free agent offers ----
// data.faOffers = [{ id, playerId, playerName, teamId, years, totalValue, signingBonus?, guaranteed?, notes?,
//   status: "pending" | "accepted" | "declined" | "withdrawn", createdAt, decidedAt?, decisionNote? }]
// Teams make offers on Free Agency; the commissioner accepts or declines them on Admin › Free Agent Offers.
const faOfferStatuses = ["pending", "accepted", "declined", "withdrawn", "matching", "matched"];
const faOfferLimits = { playerName: 70, notes: 300, decisionNote: 200 };

function validFaOffers(list) {
  if (list === undefined) return true;
  if (!Array.isArray(list) || list.length > 3000) return false;
  const ids = new Set();
  for (const o of list) {
    if (!o || typeof o.id !== "string" || !o.id || ids.has(o.id) || typeof o.playerId !== "string" || !o.playerId ||
        typeof o.playerName !== "string" || !o.playerName || o.playerName.length > faOfferLimits.playerName ||
        !nflTeams.some(({ id }) => id === o.teamId) || !isIntegerInRange(o.years, 1, 10) || !isIntegerInRange(o.totalValue, 0, 999999999) ||
        ["signingBonus", "guaranteed"].some((k) => o[k] !== undefined && o[k] !== null && !isIntegerInRange(o[k], 0, 999999999)) ||
        !faOfferStatuses.includes(o.status) || typeof o.createdAt !== "string" ||
        (o.decidedAt !== undefined && typeof o.decidedAt !== "string") ||
        ["notes", "decisionNote"].some((k) => o[k] !== undefined && (typeof o[k] !== "string" || o[k].length > faOfferLimits[k])) ||
        (o.minimum !== undefined && typeof o.minimum !== "string") || (o.minimum && o.minimum.length > 10) ||
        (o.voidYears !== undefined && (!isIntegerInRange(o.voidYears, 0, 4) || o.years + o.voidYears > 5)) ||
        (o.startYear !== undefined && !seasons.includes(o.startYear)) ||
        (o.matchTeam !== undefined && !nflTeams.some(({ id }) => id === o.matchTeam)) ||
        (o.vmbCapBase !== undefined && !isIntegerInRange(o.vmbCapBase, 0, 999999999)) ||
        (o.yearsDetail !== undefined && (!Array.isArray(o.yearsDetail) || o.yearsDetail.length !== o.years ||
          o.yearsDetail.some(badOfferYear)))) return false;
    ids.add(o.id);
  }
  return true;
}

// Open offers, leaving out any for a player who has since retired (he can't be signed).
const pendingFaOffers = (data) => {
  const retired = new Set((data.contractPlayers || []).filter(isRetiredPlayer).map((p) => p.id));
  return (data.faOffers || []).filter((o) => o.status === "pending" && !retired.has(o.playerId));
};

function faOfferTerms(offer) {
  return [`${offer.years} year${offer.years === 1 ? "" : "s"}${offer.voidYears ? ` + ${offer.voidYears} void` : ""}, ${formatCurrency(offer.totalValue)}${offer.vmbCapBase !== undefined ? ` (Veteran Minimum Benefit, ${formatCurrency(offer.vmbCapBase)} cap charge)` : offer.minimum ? ` (minimum, ${minimumTierLabel(offer.minimum)})` : ""}`,
    offer.signingBonus ? `${formatCurrency(offer.signingBonus)} signing bonus` : "",
    offer.guaranteed ? `${formatCurrency(offer.guaranteed)} guaranteed` : ""].filter(Boolean).join(", ");
}

// "12.5M", "750K" or "12,500,000" → dollars; "" → null; anything else → undefined.
function parseMoneyText(text) {
  const raw = String(text || "").trim().replace(/[$,\s]/g, "").toUpperCase();
  if (!raw) return null;
  const match = raw.match(/^(\d+(?:\.\d+)?)([KM]?)$/);
  if (!match) return undefined;
  const value = Math.round(Number(match[1]) * (match[2] === "M" ? 1e6 : match[2] === "K" ? 1e3 : 1));
  return isIntegerInRange(value, 0, 999999999) ? value : undefined;
}

// Adds a team's offer for a free agent. A team's newer offer for the same player replaces its open one.
// Returns { offer, replaced } (call undoFaOffer with it if saving fails).
function submitFaOffer(data, player, teamId, terms) {
  const blocked = restrictedOfferError(data, player, teamId, terms);
  if (blocked) return { error: blocked };
  if (!Array.isArray(data.faOffers)) data.faOffers = [];
  const now = new Date().toISOString();
  const replaced = pendingFaOffers(data).find((o) => o.playerId === player.id && o.teamId === teamId) || null;
  if (replaced) Object.assign(replaced, { status: "withdrawn", decidedAt: now, decisionNote: "Replaced by a newer offer" });
  if (data.faOffers.length >= 3000) data.faOffers = data.faOffers.filter((o) => o.status === "pending").concat(data.faOffers.filter((o) => o.status !== "pending").slice(-2000));
  const offer = { id: newRecordId("faoffer"), playerId: player.id, playerName: player.name.slice(0, faOfferLimits.playerName), teamId,
    years: terms.years, totalValue: terms.totalValue, status: "pending", createdAt: now };
  if (terms.signingBonus) offer.signingBonus = terms.signingBonus;
  if (terms.guaranteed) offer.guaranteed = terms.guaranteed;
  if (terms.notes) offer.notes = String(terms.notes).trim().slice(0, faOfferLimits.notes);
  if (terms.minimum) offer.minimum = terms.minimum;
  if (terms.vmbCapBase !== undefined) offer.vmbCapBase = terms.vmbCapBase;
  if (Array.isArray(terms.yearsDetail)) {
    offer.yearsDetail = terms.yearsDetail.map(offerYearDetail);
    offer.voidYears = terms.voidYears || 0;
    offer.startYear = terms.startYear;
  }
  data.faOffers.push(offer);
  return { offer, replaced };
}
function undoFaOffer(data, { offer, replaced }) {
  data.faOffers = data.faOffers.filter((o) => o !== offer);
  if (replaced) { replaced.status = "pending"; delete replaced.decidedAt; delete replaced.decisionNote; }
}

function withdrawFaOffer(offer, note = "Withdrawn by the team") {
  Object.assign(offer, { status: "withdrawn", decidedAt: new Date().toISOString(), decisionNote: note });
}

// Signing bonuses are spread evenly over the contract, up to 5 seasons. A deal shorter than 5 years can add void years:
// phantom seasons that carry part of the bonus while the player isn't under contract.
const maxProrationSeasons = 5;
function prorationShares(bonus, seasonCount) {
  const count = Math.max(1, Math.min(seasonCount, maxProrationSeasons));
  const each = Math.floor(bonus / count);
  return Array.from({ length: count }, (_, i) => each + (i === count - 1 ? bonus - each * count : 0));
}

// Extensions: the original deal's signing bonus still on this season is re-spread evenly over this season and the
// following ones, as many seasons as the extension adds (3-year extension → this season and the next 2), up to 5.
// The extension's own signing bonus is spread over this season plus every extension year, also up to 5.
const extensionOriginalShares = (currentProrated, extensionYears) => prorationShares(currentProrated || 0, Math.max(1, extensionYears || 1));

// Contract → salary-sheet seasons starting with startYear: [{ year, baseSalary, proratedBonus, rosterBonus, guaranteedSalary }].
// Offers built year by year (yearsDetail) use their own numbers; older offers split evenly. Years past the last salary sheet are left off.
function contractSeasonBreakdown(contract, startYear = contract.startYear ?? currentLeagueYear()) {
  const years = Math.max(1, contract.years);
  const bonus = contract.includesCurrent ? (contract.signingBonus || 0) : Math.min(contract.signingBonus || 0, contract.totalValue);
  if (Array.isArray(contract.yearsDetail)) {
    // Extensions that rework the current season list it first (includesCurrent) and keep its existing proration.
    const realCount = contract.yearsDetail.length;
    const shares = prorationShares(bonus, realCount + (contract.voidYears || 0));
    const original = contract.includesCurrent ? extensionOriginalShares(contract.currentProrated, contract.years) : [];
    const existing = (i) => original[i] || 0;
    // Veteran Minimum Benefit: the salary sheet charges the 2-year minimum as base salary; the player is paid his own minimum.
    const vmb = contract.vmbCapBase !== undefined;
    return contract.yearsDetail.map((y, i) => ({ year: startYear + i, baseSalary: y.baseSalary, capBase: vmb ? contract.vmbCapBase : y.baseSalary,
      proratedBonus: (shares[i] || 0) + existing(i), rosterBonus: y.rosterBonus, rosterBonusDue: y.rosterBonus > 0 ? y.rosterBonusDue : undefined, guaranteedSalary: y.guaranteedSalary }))
      .filter(({ year }) => seasons.includes(year));
  }
  const baseTotal = contract.totalValue - bonus;
  const split = (amount) => {
    const each = Math.floor(amount / years);
    return Array.from({ length: years }, (_, i) => each + (i === years - 1 ? amount - each * years : 0));
  };
  const prorated = split(bonus);
  const base = split(baseTotal);
  let guaranteedLeft = Math.max(0, Math.min((contract.guaranteed || 0) - bonus, baseTotal));
  return base.map((baseSalary, i) => {
    const guaranteedSalary = Math.min(baseSalary, guaranteedLeft);
    guaranteedLeft -= guaranteedSalary;
    return { year: startYear + i, baseSalary, proratedBonus: prorated[i], rosterBonus: 0, guaranteedSalary };
  }).filter(({ year }) => seasons.includes(year));
}

// A free agent signed mid-season: year 1's base salary (and its cap figure) is prorated by the
// regular-season weeks left, counting the week he signs (Week 10 of 18 → 9/18), and its guarantee is capped at that
// prorated salary. Later years are full. Then he's paid
// that prorated salary week by week from the week he joined (cashPaidFor).
function midSeasonWeeksLeft(data, year) {
  if (year !== currentLeagueYear()) return null;
  const done = regularSeasonWeeksPaid(data);
  return done >= 1 && done < regularSeasonWeeks ? regularSeasonWeeks - done : null;
}
function faSigningBreakdown(data, contract, start = contract.startYear ?? currentLeagueYear()) {
  const rows = contractSeasonBreakdown(contract, start);
  const left = midSeasonWeeksLeft(data, start);
  const r = rows[0];
  if (left && r && r.year === start) {
    const part = (n) => Math.round(((n || 0) * left) / regularSeasonWeeks);
    const baseGtd = Math.min(r.guaranteedSalary || 0, r.baseSalary || 0);
    r.fullBaseSalary = r.baseSalary;
    r.proratedWeeks = left;
    r.baseSalary = part(r.baseSalary);
    // The guarantee on year 1's base salary stays whole unless it's more than the prorated salary; then it's capped there.
    r.guaranteedSalary = (r.guaranteedSalary || 0) - baseGtd + Math.min(baseGtd, r.baseSalary);
    if (r.capBase !== undefined) r.capBase = part(r.capBase);
  }
  return rows;
}
const breakdownCapHit = (b) => (b.capBase ?? b.baseSalary) + b.proratedBonus + (b.rosterBonus || 0);

// The signing bonus sitting on void years, and the season it accelerates into (the season after the last real year).
function voidBonusFor(contract, startYear = contract.startYear ?? currentLeagueYear()) {
  if (!contract.voidYears || !Array.isArray(contract.yearsDetail)) return null;
  const realCount = contract.yearsDetail.length;
  const bonus = contract.includesCurrent ? (contract.signingBonus || 0) : Math.min(contract.signingBonus || 0, contract.totalValue);
  const shares = prorationShares(bonus, realCount + contract.voidYears);
  const amount = shares.slice(realCount).reduce((sum, v) => sum + v, 0);
  return amount > 0 ? { amount, year: startYear + realCount, voidYears: contract.voidYears, shares: shares.slice(realCount) } : null;
}

// Puts void-year bonus on the player's salary sheet as "Void Year" seasons from `firstYear` on, one share per year
// (added to a void season already there). Shares past the last tracked season are left off. Returns the amount placed.
function addVoidSeasons(player, firstYear, shares, position = "") {
  let placed = 0;
  shares.forEach((share, i) => {
    const year = firstYear + i;
    if (!seasons.includes(year) || !share) return;
    if (isPlayerOnSeason(player, year) && isVoidSeason(seasonEntry(player, year))) player.seasons[year].proratedBonus += share;
    else if (!isPlayerOnSeason(player, year)) {
      player.seasons[year] = { ...emptySeasonData(position || player.position || "", "Void Year"), proratedBonus: share };
      player.activeSeasons = [...player.activeSeasons, year].sort((a, b) => a - b);
    } else return;
    placed += share;
  });
  syncVoidCapHits(player);
  return placed;
}
const voidSeasonsOf = (player) => player.activeSeasons.filter((y) => isVoidSeason(seasonEntry(player, y))).sort((a, b) => a - b);
// Cap hits on void years: the first void season's cap hit is all his void-year bonus combined (what would become dead
// cap then), even though its prorated bonus column still shows just its own share; later void seasons count $0.
// Seasons that aren't void years lose the override. Kept in step on load and on every save.
function syncVoidCapHits(player) {
  const voids = voidSeasonsOf(player);
  const total = voids.reduce((sum, y) => sum + (seasonEntry(player, y).proratedBonus || 0), 0);
  for (const y of seasons) {
    const entry = player.seasons?.[y];
    if (!entry) continue;
    if (voids.includes(y)) entry.voidCapHit = y === voids[0] ? total : 0;
    else delete entry.voidCapHit;
  }
}
function syncAllVoidCapHits(data) {
  for (const team of Object.values(data?.teams || {})) for (const player of team.roster || []) syncVoidCapHits(player);
}
function clearVoidSeasons(player) {
  const gone = voidSeasonsOf(player);
  for (const y of gone) player.seasons[y] = emptySeasonData();
  player.activeSeasons = player.activeSeasons.filter((y) => !gone.includes(y));
  syncVoidCapHits(player);
  return gone;
}

// When a void year's league year arrives and he wasn't extended through it, the bonus on all his void years
// accelerates into that year's dead cap. Runs when the league loads and when a new league year starts.
function accelerateDueVoidYears(data, year = faSigningYear(data)) {
  const moved = [];
  for (const [teamId, team] of Object.entries(data.teams || {})) {
    for (const player of team.roster || []) {
      const voids = voidSeasonsOf(player);
      if (!voids.length || voids[0] > year) continue;
      const target = voids[0];
      const amount = voids.reduce((sum, y) => sum + (seasonEntry(player, y).proratedBonus || 0), 0);
      const position = seasonEntry(player, target).position || player.position || "";
      clearVoidSeasons(player);
      if (amount > 0 && team.deadCap?.[target]) {
        team.deadCap[target].push({ id: newRecordId("dead-cap"), playerName: player.name.slice(0, 70), position: String(position).slice(0, 8), transaction: "void",
          transactionYear: target, amount, date: new Date().toISOString(), voidFor: player.id, voidYears: voids.length });
        moved.push({ teamId, player: player.name, amount, year: target });
        logTransaction(data, { type: "other", teams: [teamId], player: player.name,
          details: `**${teamName(teamId)} Void Years:**\n• ${position ? `${position} ` : ""}${player.name}: his contract voided, so ${formatCurrency(amount)} of signing bonus from ${voids.length} void year${voids.length === 1 ? "" : "s"} is now ${target} dead cap.` });
      }
    }
  }
  return moved;
}

// Earlier versions put void-year bonus straight into dead cap on the first void season. Move any of those still in a
// future season back onto the player's sheet as Void Year seasons (it accelerates when that league year comes).
function upgradeVoidDeadCap(data) {
  const now = faSigningYear(data);
  for (const team of Object.values(data.teams || {})) {
    for (const season of seasons.filter((y) => y > now)) {
      const ledger = team.deadCap?.[season];
      if (!Array.isArray(ledger)) continue;
      team.deadCap[season] = ledger.filter((record) => {
        if (record.transaction !== "void" || !record.voidFor) return true;
        const player = (team.roster || []).find((p) => p.id === record.voidFor);
        if (!player || isPlayerOnSeason(player, season)) return true;
        addVoidSeasons(player, season, prorationShares(record.amount, Math.max(1, record.voidYears || 1)), record.position);
        return false;
      });
    }
  }
}

// When a player with void years is released or traded early, his void-year bonus accelerates now:
// into this season (March 1–May 31) or next season (June 1–February 28), like other prorated bonuses.
function accelerateVoidDeadCap(team, player, year, date = new Date()) {
  // Void Year seasons on his sheet were counted with his other future proration in the release/trade dead cap.
  clearVoidSeasons(player);
  const target = isEarlyLeagueWindow(date) || !seasons.includes(year + 1) ? year : year + 1;
  let moved = 0;
  for (const season of seasons) {
    if (season === target) continue;
    const keep = [];
    for (const record of team.deadCap[season]) {
      if (record.transaction === "void" && record.voidFor === player.id && season > target) {
        team.deadCap[target].push({ ...record, transactionYear: target });
        moved += record.amount;
      } else keep.push(record);
    }
    team.deadCap[season] = keep;
  }
  return moved;
}

// Signs a free agent: puts him on the team's salary sheet with the contract's season-by-season cap hits
// (taking his age, experience and profile from Player Contracts) and logs the signing.
// Returns the transaction, or null if he isn't a free agent any more.
function signFreeAgent(data, playerId, teamId, contract, date = localDateString(), extraDetails = "") {
  const entry = (data.contractPlayers || []).find((p) => p.id === playerId && p.team === freeAgentTeamId);
  if (!entry || isRetiredPlayer(entry) || !data.teams[teamId]) return null;
  const start = faSigningYear(data);
  const breakdown = faSigningBreakdown(data, contract, start);
  const midSeason = breakdown[0]?.proratedWeeks ? breakdown[0] : null;
  const position = String(entry.position || "").trim().toUpperCase().slice(0, 8);
  const { team, position: _position, faType, restricted: _restricted, ...details } = entry;
  const player = {
    ...details,
    contract: { length: contract.years, totalValue: contract.totalValue, signingBonus: contract.signingBonus ?? null, guaranteed: contract.guaranteed ?? null },
    activeSeasons: breakdown.length ? breakdown.map(({ year }) => year) : [start],
    seasons: Object.fromEntries(seasons.map((year) => {
      const row = breakdown.find((b) => b.year === year);
      const season = row || year === start ? emptySeasonData(position, "Active") : emptySeasonData();
      if (row) { Object.assign(season, { baseSalary: row.baseSalary, proratedBonus: row.proratedBonus, guaranteedSalary: row.guaranteedSalary }); setSeasonRosterBonus(season, row.rosterBonus, row.rosterBonusDue); }
      if (row && contract.vmbCapBase !== undefined) season.vmbCapBase = row.capBase ?? contract.vmbCapBase;
      return [year, season];
    }))
  };
  if (player.seasons[start]) stampJoinedWeek(data, player.seasons[start]);
  data.teams[teamId].roster.push(player);
  data.contractPlayers = data.contractPlayers.filter((p) => p !== entry);
  const lastYear = breakdown.length ? breakdown[breakdown.length - 1].year : start;
  // Void-year bonus: Void Year seasons on his sheet; it becomes dead cap when the first one's league year comes.
  const voided = voidBonusFor(contract, start);
  let voidNote = "";
  if (voided && seasons.includes(voided.year)) {
    addVoidSeasons(player, voided.year, voided.shares, position);
    voidNote = `; ${formatCurrency(voided.amount)} of signing bonus on ${voided.voidYears} void year${voided.voidYears === 1 ? "" : "s"} (from ${voided.year}), dead cap then unless he's extended`;
  }
  return logTransaction(data, { date, type: "signing", teams: [freeAgentTeamId, teamId], player: entry.name,
    details: `${signingAnnouncement(teamId, position, entry.name, contract)}\nOn the ${teamId} salary sheet ${start}${lastYear > start ? `–${lastYear}` : ""}${voidNote}${midSeason ? `; signed mid-season, so his ${start} base salary is prorated to ${formatCurrency(midSeason.baseSalary)} (${midSeason.proratedWeeks} of ${regularSeasonWeeks} weeks of ${formatCurrency(midSeason.fullBaseSalary)})` : ""}${extraDetails}.` });
}

// ---- Game Log Archives ----
// data.gameArchive = [{ id, season, week (1–22), away, home, awayScore, homeScore, date?, note?, boxId? }]
// Games entered by hand (or pasted) for League History. Every box score from Season Stats is also copied in (boxId =
// its game id) each time league data is saved, so its final score stays on record even after the box score is deleted.
function validGameArchive(list) {
  if (list === undefined) return true;
  if (!Array.isArray(list) || list.length > 10000) return false;
  const teamIds = new Set(nflTeams.map(({ id }) => id));
  const ids = new Set();
  for (const g of list) {
    if (!g || typeof g.id !== "string" || !g.id || ids.has(g.id) || !isIntegerInRange(g.season, 1920, 2100) || !isIntegerInRange(g.week, 1, 22) ||
        !teamIds.has(g.away) || !teamIds.has(g.home) || g.away === g.home ||
        !isIntegerInRange(g.awayScore, 0, 200) || !isIntegerInRange(g.homeScore, 0, 200) ||
        (g.date !== undefined && (typeof g.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(g.date))) ||
        (g.note !== undefined && (typeof g.note !== "string" || g.note.length > 80)) ||
        (g.boxId !== undefined && (typeof g.boxId !== "string" || !g.boxId || g.boxId.length > 80))) return false;
    ids.add(g.id);
  }
  return true;
}

// A box score's season: the season it was logged for (game.season, set when it's added), else worked out from its date.
const boxSeason = (data, played) => {
  const date = /^\d{4}-\d{2}-\d{2}/.test(played.date || "") ? played.date.slice(0, 10) : undefined;
  if (isIntegerInRange(played.season, 2000, 2100)) return { date, season: played.season };
  return { date, season: date ? currentLeagueYear(new Date(`${date}T12:00:00`)) : (data.standings?.season || currentLeagueYear()) };
};
// ---- Playoff bracket (NFL format) ----
// 7 teams per conference: the 4 division winners are seeds 1–4 (by record), the 3 best other records are 5–7.
// Wild Card: 2 v 7, 3 v 6, 4 v 5 (1 has a bye). Divisional: 1 hosts the lowest seed left, the other two play.
// Conference Championship: the higher seed hosts. Super Bowl: AFC v NFC. Results come from playoff box scores
// (weeks 19–22) of that season. data.playoffSeeds = { season, AFC: [7 team ids], NFC: [7 team ids] } overrides the seeds.
const playoffRoundNames = { 19: "Wild Card", 20: "Divisional", 21: "Conference Championship", 22: "Super Bowl" };
function validPlayoffSeeds(seeds) {
  if (seeds === undefined) return true;
  if (!seeds || typeof seeds !== "object" || !isIntegerInRange(seeds.season, 2000, 2100) || (seeds.auto !== undefined && seeds.auto !== true)) return false;
  return ["AFC", "NFC"].every((conf) => Array.isArray(seeds[conf]) && seeds[conf].length === 7 && new Set(seeds[conf]).size === 7 &&
    seeds[conf].every((id) => nflDivisions.some((d) => d.conference === conf && d.teams.includes(id))));
}
const playoffSeason = (data) => data.standings?.season || currentLeagueYear();
const playoffGamesFor = (data, season = playoffSeason(data)) => allCountedGames(data)
  .filter((g) => Number.isInteger(g.week) && g.week >= 19 && g.week <= 22 && g.teams?.length === 2 && boxSeason(data, g).season === season);
// A team's regular-season record: the standings minus any playoff box scores already counted into them.
function regularSeasonRecord(data, teamId, playoffGames = playoffGamesFor(data)) {
  const r = { ...teamRecord(data, teamId) };
  for (const g of playoffGames) {
    const me = g.teams.find((t) => t.team === teamId), them = g.teams.find((t) => t.team !== teamId);
    if (!me || !them) continue;
    const k = me.score > them.score ? "w" : me.score < them.score ? "l" : "t";
    r[k] = Math.max(0, r[k] - 1);
    r.pf = Math.max(0, r.pf - me.score);
    r.pa = Math.max(0, r.pa - them.score);
  }
  return r;
}
// { AFC: [...7], NFC: [...7], source: "set" | "standings" }
function playoffSeeds(data) {
  const season = playoffSeason(data);
  if (validPlayoffSeeds(data.playoffSeeds) && data.playoffSeeds?.season === season)
    return { AFC: [...data.playoffSeeds.AFC], NFC: [...data.playoffSeeds.NFC], source: data.playoffSeeds.auto ? "locked" : "set" };
  const games = playoffGamesFor(data, season);
  const records = Object.fromEntries(nflTeams.map(({ id }) => [id, regularSeasonRecord(data, id, games)]));
  const seeds = nflSeedsFromRecords(data, records, season);
  return { source: "standings", AFC: seeds.AFC, NFC: seeds.NFC };
}
// ---- NFL tiebreakers ----
// Ties in win percentage are broken the NFL's way, from this season's regular-season results (box scores and logged
// scores, weeks 1–18) and the standings records:
//  Division:  head-to-head · division record · common games · conference record · strength of victory · strength of
//             schedule · combined rank in points scored and allowed (conference, then league) · net points in common
//             games · net points in all games · net touchdowns in all games · coin toss (here: alphabetical).
//  Wild card and seeding: first only the top club of each division stays in (the division tiebreak), then
//             head-to-head (two clubs who played; with three or more, only a sweep) · conference record · common games
//             (at least 4) · strength of victory · strength of schedule · points ranks · net points in conference
//             games · net points in all games · net touchdowns in all games · coin toss.
// (NFL procedure: https://www.nfl.com/standings/tie-breaking-procedures.) Strength of victory/schedule are the combined
// records of the opponents, one entry per game. Net touchdowns count only when every game of the tied clubs has a box
// score (touchdowns = extra points tried + two-point tries). Each step names one club; once a step separates any club,
// the procedure starts over for the clubs still tied (two-club or three-club format, as the NFL does).
function nflTiebreakContext(data, records, season = playoffSeason(data)) {
  const games = archivedGames(data).filter((g) => g.season === season && Number.isInteger(g.week) && g.week >= 1 && g.week <= 18 &&
    Number.isFinite(g.awayScore) && Number.isFinite(g.homeScore) && g.away !== g.home);
  const byTeam = {};
  const boxById = new Map((data.games || []).map((b) => [b.id, b]));
  const touchdowns = (box, team) => { // extra points tried + two-point tries, else the players' touchdowns
    if (!box?.players) return null;
    const kicks = (box.players.kicking || []).filter((k) => k.team === team);
    const two = Number(box.teamStats?.[team]?.twoPtAtt ?? box.teamStats?.[team]?.twoPtConv ?? 0) || 0;
    if (kicks.length) return kicks.reduce((n, k) => n + (Number(k.xpa) || 0), 0) + two;
    const sum = (cat) => (box.players[cat] || []).filter((r) => r.team === team).reduce((n, r) => n + (Number(r.td) || 0), 0);
    return sum("rushing") + sum("receiving") + sum("defense");
  };
  for (const g of games) {
    const box = g.boxId ? boxById.get(g.boxId) : null;
    for (const [me, them, mine, theirs] of [[g.away, g.home, g.awayScore, g.homeScore], [g.home, g.away, g.homeScore, g.awayScore]]) {
      const tdFor = touchdowns(box, me), tdAgainst = touchdowns(box, them);
      (byTeam[me] ||= []).push({ opp: them, pf: mine, pa: theirs, r: mine > theirs ? 1 : mine < theirs ? 0 : 0.5,
        netTd: tdFor === null || tdAgainst === null ? null : tdFor - tdAgainst });
    }
  }
  const divOf = {}, confOf = {};
  for (const d of nflDivisions) for (const t of d.teams) { divOf[t] = d.name; confOf[t] = d.conference; }
  const ctx = { records, byTeam, divOf, confOf, divRank: {} };
  for (const d of nflDivisions) nflRankGroup(ctx, d.teams, "division").forEach((t, i) => { ctx.divRank[t] = i; });
  return ctx;
}
function nflRankGroup(ctx, teams, kind) {
  const pct = (t) => winPct(ctx.records[t] || { w: 0, l: 0, t: 0 });
  const left = [...teams].sort((a, b) => pct(b) - pct(a));
  const out = [];
  while (left.length) {
    const tied = left.filter((t) => Math.abs(pct(t) - pct(left[0])) < 1e-9);
    const best = nflPickBest(ctx, tied, kind);
    out.push(best);
    left.splice(left.indexOf(best), 1);
  }
  return out;
}
function nflPickBest(ctx, group, kind) {
  if (group.length === 1) return group[0];
  if (kind === "wildcard") {
    // Only the highest-ranked club of each division stays in.
    const top = {};
    for (const t of group) if (!(ctx.divOf[t] in top) || ctx.divRank[t] < ctx.divRank[top[ctx.divOf[t]]]) top[ctx.divOf[t]] = t;
    const kept = group.filter((t) => top[ctx.divOf[t]] === t);
    if (kept.length < group.length) return nflPickBest(ctx, kept, kind);
  }
  const games = (t, oppOk) => (ctx.byTeam[t] || []).filter((g) => oppOk(g.opp));
  const pctIn = (list) => list.length ? list.reduce((n, g) => n + g.r, 0) / list.length : null;
  const net = (list) => list.reduce((n, g) => n + g.pf - g.pa, 0);
  const combined = (opps) => { // opponents' combined record, one entry per game
    let won = 0, played = 0;
    for (const o of opps) { const r = ctx.records[o] || { w: 0, l: 0, t: 0 }; won += r.w + r.t / 2; played += r.w + r.l + r.t; }
    return played ? won / played : 0;
  };
  const inGroup = new Set(group);
  const commonOpps = (() => {
    const sets = group.map((t) => new Set((ctx.byTeam[t] || []).map((g) => g.opp).filter((o) => !inGroup.has(o))));
    return new Set([...sets[0]].filter((o) => sets.every((s) => s.has(o))));
  })();
  const ptsRank = (pool) => {
    const ids = pool.filter((t) => ctx.records[t]);
    const rankBy = (f, asc) => { const sorted = [...ids].sort((a, b) => asc ? f(a) - f(b) : f(b) - f(a)); return (t) => sorted.findIndex((x) => f(x) === f(t)) + 1; };
    const pfR = rankBy((t) => ctx.records[t].pf || 0, false), paR = rankBy((t) => ctx.records[t].pa || 0, true);
    return (t) => -(pfR(t) + paR(t)); // higher is better
  };
  const confPool = Object.keys(ctx.confOf).filter((t) => ctx.confOf[t] === ctx.confOf[group[0]]);
  const leaguePool = Object.keys(ctx.confOf);
  const steps = [];
  // Head-to-head
  if (kind === "division" || group.length === 2) {
    steps.push((t) => pctIn(games(t, (o) => inGroup.has(o) && o !== t)));
  } else {
    // Three or more wild-card clubs: only a sweep counts (one beat all the others, or one lost to all the others).
    const sweep = (t, want) => group.every((o) => o === t || ((ctx.byTeam[t] || []).some((g) => g.opp === o) && (ctx.byTeam[t] || []).filter((g) => g.opp === o).every((g) => g.r === want)));
    const winner = group.find((t) => sweep(t, 1));
    if (winner) return winner;
    const loser = group.find((t) => sweep(t, 0));
    if (loser) return nflPickBest(ctx, group.filter((t) => t !== loser), kind);
  }
  const division = (t) => pctIn(games(t, (o) => ctx.divOf[o] === ctx.divOf[t]));
  const conference = (t) => pctIn(games(t, (o) => ctx.confOf[o] === ctx.confOf[t]));
  const common = (min) => (t) => { const l = games(t, (o) => commonOpps.has(o)); return l.length >= min ? pctIn(l) : null; };
  const sov = (t) => combined((ctx.byTeam[t] || []).filter((g) => g.r === 1).map((g) => g.opp));
  const sos = (t) => { const l = ctx.byTeam[t] || []; return l.length ? combined(l.map((g) => g.opp)) : null; };
  const netTd = (t) => { const l = ctx.byTeam[t] || []; return l.every((g) => g.netTd !== null) ? l.reduce((n, g) => n + g.netTd, 0) : null; };
  if (kind === "division") steps.push(division, common(1), conference);
  else steps.push(conference, common(4));
  steps.push(sov, sos, ptsRank(confPool), ptsRank(leaguePool));
  if (kind === "division") steps.push((t) => commonOpps.size ? net(games(t, (o) => commonOpps.has(o))) : null);
  else steps.push((t) => net(games(t, (o) => ctx.confOf[o] === ctx.confOf[t])));
  steps.push((t) => net(ctx.byTeam[t] || []), netTd);
  for (const step of steps) {
    const vals = group.map((t) => step(t));
    if (vals.some((v) => v === null || v === undefined || !Number.isFinite(v))) continue; // the step doesn't apply to everyone
    const best = Math.max(...vals);
    const survivors = group.filter((t, i) => Math.abs(vals[i] - best) < 1e-9);
    if (survivors.length < group.length) return survivors.length === 1 ? survivors[0] : nflPickBest(ctx, survivors, kind);
  }
  return [...group].sort((a, b) => teamName(a).localeCompare(teamName(b)))[0]; // coin toss
}
// Seeds 1–7 per conference with NFL tiebreakers: { AFC: [...], NFC: [...], order: { AFC: all 16 in seed order, NFC } }.
function nflSeedsFromRecords(data, records, season = playoffSeason(data)) {
  const ctx = nflTiebreakContext(data, records, season);
  const out = { order: {} };
  for (const conf of ["AFC", "NFC"]) {
    const divisions = nflDivisions.filter((d) => d.conference === conf);
    const winners = nflRankGroup(ctx, divisions.map((d) => d.teams.find((t) => ctx.divRank[t] === 0)), "wildcard");
    const others = nflRankGroup(ctx, divisions.flatMap((d) => d.teams).filter((t) => !winners.includes(t)), "wildcard");
    out[conf] = [...winners, ...others.slice(0, 3)];
    out.order[conf] = [...winners, ...others];
  }
  out.ctx = ctx;
  return out;
}

// ---- Playoff chances ----
// Seeds from a { teamId: record } map, the same way as playoffSeeds (division winners 1–4, then the best 3 others).
function seedsFromRecords(records) {
  const ranked = (ids) => ids.map((teamId) => ({ teamId, record: records[teamId] })).sort(compareRecords);
  const out = {};
  for (const conf of ["AFC", "NFC"]) {
    const divisions = nflDivisions.filter((d) => d.conference === conf);
    const winners = ranked(divisions.map((d) => ranked(d.teams)[0].teamId));
    const winnerIds = new Set(winners.map(({ teamId }) => teamId));
    const others = ranked(divisions.flatMap((d) => d.teams)).filter(({ teamId }) => !winnerIds.has(teamId));
    out[conf] = [...winners, ...others.slice(0, 3)].map(({ teamId }) => teamId);
  }
  return out;
}
const regularSeasonGames = 17;
// Each team's chance of making the playoffs, from simulating the rest of the regular season `sims` times.
// Remaining games: unplayed regular-season games on the schedule (at most 17 minus games played per team); any games a
// team is still short (no schedule) are played against a league-average opponent. Each game's expected margin is the
// betting line (points for/against per game, shrunk toward even early in the season, plus home field), with NFL-size
// randomness. "eliminated" and "clinched" are proven from the records (every remaining game going the best / worst way),
// not from the simulation, so they're never shown by chance.
// Returns { season, final, sims, teams: { [id]: { pct, division, topSeed, eliminated, clinched, clinchedDivision, remaining } } }.
function playoffChances(data, { sims = 4000 } = {}) {
  const season = playoffSeason(data);
  const pGames = playoffGamesFor(data, season);
  const base = Object.fromEntries(nflTeams.map(({ id }) => [id, regularSeasonRecord(data, id, pGames)]));
  const played = (r) => r.w + r.l + r.t;
  const quota = Object.fromEntries(nflTeams.map(({ id }) => [id, Math.max(0, regularSeasonGames - played(base[id]))]));
  const teams = {};
  // Season over (or playoffs under way): the field is set.
  const locked = data.playoffSeeds?.season === season || pGames.length > 0 || nflTeams.every(({ id }) => quota[id] === 0);
  if (locked) {
    const seeds = playoffSeeds(data);
    for (const { id } of nflTeams) {
      const conf = nflDivisions.find((d) => d.teams.includes(id)).conference;
      const i = seeds[conf].indexOf(id);
      teams[id] = { pct: i >= 0 ? 1 : 0, division: i >= 0 && i < 4 ? 1 : 0, topSeed: i === 0 ? 1 : 0, eliminated: i < 0, clinched: i >= 0, clinchedDivision: i >= 0 && i < 4, remaining: 0 };
    }
    return { season, final: true, sims: 0, teams };
  }
  // Remaining games, latest first so hand-entered standings don't double count games without box scores.
  const left = { ...quota };
  const games = [];
  const unplayed = (data.schedule || []).filter((g) => !isPreseasonScheduled(g) && g.season === season && g.week >= 1 && g.week <= regularSeasonWeeks && !resultForScheduled(data, g))
    .sort((a, b) => b.week - a.week);
  for (const g of unplayed) if (left[g.away] > 0 && left[g.home] > 0) { games.push([g.away, g.home]); left[g.away] -= 1; left[g.home] -= 1; }
  for (const { id } of nflTeams) for (let i = 0; i < left[id]; i += 1) games.push([id, null]); // vs an average team, neutral site
  // Ratings: point differential per game, shrunk toward 0 with few games.
  const rating = Object.fromEntries(nflTeams.map(({ id }) => { const r = base[id], g = played(r); return [id, g ? ((r.pf - r.pa) / g) * (g / (g + 3)) : 0]; }));
  const expected = games.map(([a, h]) => (h ? (rating[h] - rating[a]) / 2 + bettingHomeEdge : rating[a] / 2));
  // Seeded random numbers so the numbers don't change on every page load.
  let seed = 0x9e3779b9 ^ games.length ^ nflTeams.reduce((n, { id }) => n + base[id].w * 7 + base[id].l * 13 + base[id].pf, 0);
  const rand = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const gauss = () => Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand());
  const count = Object.fromEntries(nflTeams.map(({ id }) => [id, { in: 0, div: 0, top: 0 }]));
  for (let s = 0; s < sims; s += 1) {
    const rec = Object.fromEntries(nflTeams.map(({ id }) => [id, { ...base[id] }]));
    games.forEach(([a, h], i) => {
      let m = Math.round(expected[i] + gauss() * bettingSpreadSd); // home (or a's opponent) minus a
      if (m === 0) m = rand() < 0.5 ? 1 : -1;
      const first = h || a; // the team whose margin m is measured for
      if (h) {
        rec[h][m > 0 ? "w" : "l"] += 1; rec[a][m > 0 ? "l" : "w"] += 1;
        rec[h].pf += 21 + Math.max(0, m); rec[h].pa += 21 + Math.max(0, -m);
        rec[a].pf += 21 + Math.max(0, -m); rec[a].pa += 21 + Math.max(0, m);
      } else {
        const won = -m > 0; // m is the average team's margin
        rec[first][won ? "w" : "l"] += 1; rec[first].pf += 21 + Math.max(0, -m); rec[first].pa += 21 + Math.max(0, m);
      }
    });
    const seeds = seedsFromRecords(rec);
    for (const conf of ["AFC", "NFC"]) seeds[conf].forEach((id, i) => { count[id].in += 1; if (i < 4) count[id].div += 1; if (i === 0) count[id].top += 1; });
  }
  // Proven clinch / elimination (records only): best case = win every remaining game, worst case = lose them all.
  const remaining = Object.fromEntries(nflTeams.map(({ id }) => [id, games.filter(([a, h]) => a === id || h === id).length]));
  const finalGames = (id) => played(base[id]) + remaining[id];
  const pts = (id) => base[id].w + base[id].t / 2;
  const best = (id) => (finalGames(id) ? (pts(id) + remaining[id]) / finalGames(id) : 0);
  const worst = (id) => (finalGames(id) ? pts(id) / finalGames(id) : 0);
  for (const { id } of nflTeams) {
    const division = nflDivisions.find((d) => d.teams.includes(id));
    const confTeams = nflDivisions.filter((d) => d.conference === division.conference).flatMap((d) => d.teams).filter((t) => t !== id);
    // Teams sure to finish with a better record no matter what.
    const surelyAhead = new Set(confTeams.filter((t) => worst(t) > best(id)));
    const canWinDivision = !division.teams.some((t) => t !== id && surelyAhead.has(t));
    const otherDivisionsWithoutOne = nflDivisions.filter((d) => d.conference === division.conference && d !== division && !d.teams.some((t) => surelyAhead.has(t))).length;
    const eliminated = !canWinDivision && surelyAhead.size + otherDivisionsWithoutOne >= 7;
    // Teams that could still finish level or better.
    const couldCatch = confTeams.filter((t) => best(t) >= worst(id)).length;
    const clinchedDivision = division.teams.every((t) => t === id || best(t) < worst(id));
    const clinched = clinchedDivision || couldCatch <= 3;
    const c = count[id];
    teams[id] = { pct: eliminated ? 0 : clinched ? 1 : c.in / sims, division: c.div / sims, topSeed: c.top / sims, eliminated, clinched, clinchedDivision, remaining: remaining[id] };
  }
  return { season, final: false, sims, teams };
}
// "63%", "<1%", ">99%", "Clinched", "Eliminated".
function playoffChanceText(c) {
  if (c.eliminated) return "Eliminated";
  if (c.clinched) return c.clinchedDivision ? "Clinched division" : "Clinched";
  if (c.pct < 0.005) return "<1%";
  if (c.pct > 0.995) return ">99%";
  return `${Math.round(c.pct * 100)}%`;
}

// Freezes the seeds (from the regular-season standings) when the season's first playoff box score is logged, so
// later standings edits can't reshuffle a bracket that's already being played. Call before the game is added.
function lockPlayoffSeedsBeforeGame(data, game) {
  if (isPreseasonGame(game) || !Number.isInteger(game.week) || game.week < 19 || game.week > 22) return;
  const season = playoffSeason(data);
  if (boxSeason(data, game).season !== season || data.playoffSeeds?.season === season) return;
  const seeds = playoffSeeds(data);
  data.playoffSeeds = { season, AFC: seeds.AFC, NFC: seeds.NFC, auto: true };
}
// The whole bracket: { season, seeds, AFC: { wildCard: [3], divisional: [2], championship }, NFC: {...}, superBowl, champion }.
// Each matchup: { week, top, bottom, game, winner } where top/bottom are { team, seed, conf } or null (not decided yet).
function playoffBracket(data) {
  const season = playoffSeason(data);
  const seeds = playoffSeeds(data);
  const games = playoffGamesFor(data, season);
  const scheduled = (data.schedule || []).filter((g) => !isPreseasonScheduled(g) && g.season === season && g.week >= 19);
  const findGame = (week, a, b) => {
    const both = (g) => g.teams.some((t) => t.team === a) && g.teams.some((t) => t.team === b);
    return games.find((g) => g.week === week && both(g)) || games.find(both) || null;
  };
  const match = (week, top, bottom) => {
    const m = { week, top, bottom, game: null, winner: null, scheduled: null };
    if (!top || !bottom) return m;
    m.game = findGame(week, top.team, bottom.team);
    m.scheduled = scheduled.find((g) => g.week === week && [g.away, g.home].includes(top.team) && [g.away, g.home].includes(bottom.team)) || null;
    if (m.game) {
      const score = (team) => m.game.teams.find((t) => t.team === team).score;
      if (score(top.team) !== score(bottom.team)) m.winner = score(top.team) > score(bottom.team) ? top : bottom;
    }
    return m;
  };
  const higherFirst = (a, b) => (a.seed <= b.seed ? [a, b] : [b, a]);
  const bracket = { season, seeds, games: games.length };
  for (const conf of ["AFC", "NFC"]) {
    const s = (n) => ({ team: seeds[conf][n - 1], seed: n, conf });
    const wildCard = [[2, 7], [3, 6], [4, 5]].map(([h, a]) => match(19, s(h), s(a)));
    const left = wildCard.map((m) => m.winner);
    let divisional;
    if (left.every(Boolean)) {
      const [hi, mid, low] = [...left].sort((a, b) => a.seed - b.seed);
      divisional = [match(20, s(1), low), match(20, hi, mid)];
    } else divisional = [match(20, s(1), null), match(20, null, null)];
    const divWinners = divisional.map((m) => m.winner);
    const championship = divWinners.every(Boolean) ? match(21, ...higherFirst(divWinners[0], divWinners[1])) : match(21, null, null);
    bracket[conf] = { bye: s(1), wildCard, divisional, championship };
  }
  bracket.superBowl = match(22, bracket.AFC.championship.winner, bracket.NFC.championship.winner);
  bracket.champion = bracket.superBowl.winner;
  return bracket;
}

// Copies every logged box score's final score into data.gameArchive (one entry per box score, kept up to date).
function syncGameArchive(data) {
  if (!Array.isArray(data.games) || !data.games.length) return;
  if (!Array.isArray(data.gameArchive)) data.gameArchive = [];
  const ids = new Set(nflTeams.map(({ id }) => id));
  const byBox = new Map(data.gameArchive.filter((g) => g.boxId).map((g) => [g.boxId, g]));
  const key = (g) => `${g.season}|${g.week}|${[g.away, g.home].sort().join("-")}`;
  const byKey = new Map(data.gameArchive.filter((g) => !g.boxId).map((g) => [key(g), g]));
  for (const played of data.games) {
    if (isPreseasonGame(played)) { // not part of the season's results; drop a copy made before it was marked preseason
      const i = data.gameArchive.findIndex((g) => g.boxId === played.id);
      if (i !== -1) data.gameArchive.splice(i, 1);
      continue;
    }
    const [away, home] = played.teams || [];
    if (!away || !home || !ids.has(away.team) || !ids.has(home.team) || away.team === home.team) continue;
    if (!Number.isInteger(played.week) || played.week < 1 || played.week > 22) continue;
    if (!isIntegerInRange(away.score, 0, 200) || !isIntegerInRange(home.score, 0, 200)) continue;
    const { date, season } = boxSeason(data, played);
    const fields = { season, week: played.week, away: away.team, home: home.team, awayScore: away.score, homeScore: home.score, ...(date ? { date } : {}) };
    const existing = byBox.get(played.id) || byKey.get(key(fields));
    if (existing) { Object.assign(existing, fields, { boxId: played.id }); if (!date) delete existing.date; continue; }
    if (data.gameArchive.length >= 10000) return;
    const id = `box-${played.id}`.slice(0, 80);
    if (data.gameArchive.some((g) => g.id === id)) continue;
    data.gameArchive.push({ id, ...fields, boxId: played.id });
  }
}

// Every game on record: archived games plus logged box scores (season taken from the game date). source is
// "boxscore" while the game's box score still exists (so it can be opened), else "archive".
function archivedGames(data) {
  const live = new Set((data.games || []).map((g) => g.id));
  const games = (data.gameArchive || []).map((g) => ({ ...g, source: g.boxId && live.has(g.boxId) ? "boxscore" : "archive" }));
  const linked = new Set(games.map((g) => g.boxId).filter(Boolean));
  const key = (g) => `${g.season}|${g.week}|${[g.away, g.home].sort().join("-")}`;
  const seen = new Set(games.map(key));
  for (const played of allCountedGames(data)) {
    if (linked.has(played.id)) continue;
    const [away, home] = played.teams;
    const { date, season } = boxSeason(data, played);
    const game = { id: `box-${played.id}`, boxId: played.id, season, week: Number.isInteger(played.week) && played.week >= 1 && played.week <= 22 ? played.week : null,
      away: away.team, home: home.team, awayScore: away.score, homeScore: home.score, date, source: "boxscore" };
    if (game.week !== null && seen.has(key(game))) continue;
    games.push(game);
  }
  return games;
}

// ---- Minimum salaries (Admin › League Cap Directory) ----
// data.minimumSalaries = { [season]: { "0": dollars|null, "1": …, "2": …, "3": …, "4-6": …, "7+": … } }
const minimumTiers = ["0", "1", "2", "3", "4-6", "7+"];
const minimumTierLabel = (tier) => tier === "7+" ? "7+ years" : tier === "4-6" ? "4–6 years" : tier === "1" ? "1 year" : `${tier} years`;

function validMinimumSalaries(table) {
  if (table === undefined) return true;
  if (!table || typeof table !== "object" || Array.isArray(table)) return false;
  return Object.entries(table).every(([year, row]) => seasons.includes(Number(year)) && row && typeof row === "object" &&
    Object.entries(row).every(([tier, value]) => minimumTiers.includes(tier) && (value === null || isIntegerInRange(value, 0, 999999999))));
}

function minimumTierFor(experience) {
  if (experience === null || experience === undefined || !Number.isFinite(Number(experience))) return null;
  const e = Number(experience);
  return e <= 0 ? "0" : e <= 3 ? String(e) : e <= 6 ? "4-6" : "7+";
}

// The minimum salary for a player this league year, from his years of experience on Player Contracts.
// Returns { amount, tier, experience, year } or { error }.
function minimumSalaryFor(data, player, year = (seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0])) {
  const experience = player.experience;
  const tier = minimumTierFor(experience);
  if (!tier) return { error: `${player.name} has no years of experience set. Add it on Player Contracts to use the minimum.` };
  const amount = data.minimumSalaries?.[year]?.[tier];
  if (amount === null || amount === undefined) return { error: `The ${year} minimum salary for ${minimumTierLabel(tier)} of experience isn't set. The commissioner sets it on Admin › League Cap Directory.` };
  return { amount, tier, experience, year };
}

// Offer forms: a "Contract" menu (Custom / Minimum / Veteran Minimum Benefit). Minimum locks the builder to a 1-year deal at the
// player's minimum; VMB locks it to 1 year at his minimum (charged at the 2-year rate) with bonuses up to the league limit.
// Returns the applied terms, or { error } and switches back to Custom.
function applyContractType(form, data, player, editor) {
  const f = form.elements;
  const note = form.querySelector(".minimum-note");
  const type = f.contractType.value;
  if (type === "custom") {
    if (editor.isLocked()) editor.reset(player);
    if (note) note.textContent = "";
    return null;
  }
  const result = type === "vmb" ? vmbTermsFor(data, player) : player ? minimumSalaryFor(data, player) : { error: "Choose a player first." };
  if (result.error) {
    f.contractType.value = "custom";
    if (editor.isLocked()) editor.reset(player);
    if (note) note.textContent = result.error;
    return result;
  }
  if (type === "vmb") {
    editor.setVmb(result);
    if (note) note.textContent = `Veteran Minimum Benefit: ${player.name} (${result.experience} credited seasons) is paid the ${result.year} minimum of ${formatCurrency(result.salary)}, but it counts as ${formatCurrency(result.capBase)} (the 2-year minimum) against the cap. 1 league year only.${result.limit === null ? "" : ` Signing bonus + roster bonus + guaranteed money can't total more than ${formatCurrency(result.limit)}.`}`;
  } else {
    editor.setMinimum(result.amount);
    if (note) note.textContent = `${result.year} minimum for ${minimumTierLabel(result.tier)} of experience (${player.name} has ${result.experience}).`;
  }
  return result;
}

// Reads an offer form's terms (contract builder + Minimum menu). Returns terms for submitFaOffer, or { error }.
function readOfferForm(form, data, player, editor) {
  const terms = editor.read();
  if (terms.error) return terms;
  terms.notes = form.elements.notes.value;
  terms.minimum = "";
  if (form.elements.contractType.value === "minimum") {
    const minimum = minimumSalaryFor(data, player);
    if (minimum.error) return minimum;
    terms.minimum = minimum.tier;
  }
  if (form.elements.contractType.value === "vmb") {
    const vmb = vmbTermsFor(data, player);
    if (vmb.error) return vmb;
    const extras = terms.signingBonus + terms.yearsDetail.reduce((s, y) => s + y.rosterBonus + y.guaranteedSalary, 0);
    if (vmb.limit !== null && extras > vmb.limit) return { error: `Veteran Minimum Benefit: signing bonus, roster bonus and guaranteed salary total ${formatCurrency(extras)}, more than the ${vmb.year} limit of ${formatCurrency(vmb.limit)}.` };
    terms.vmbCapBase = vmb.capBase;
  }
  return terms;
}

// The minimum base salary for a player in a given season: his years of experience now, plus one for each later season.
// Returns { amount, tier, experience } or null when his experience or that minimum isn't set.
function minimumForSeason(data, player, year, startYear = (seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0])) {
  if (player?.experience === null || player?.experience === undefined) return null;
  const experience = Number(player.experience) + (year - startYear);
  const tier = minimumTierFor(experience);
  const amount = tier ? data.minimumSalaries?.[year]?.[tier] : null;
  return amount === null || amount === undefined ? null : { amount, tier, experience };
}

// ---- Veteran Minimum Benefit ----
// Players with 4+ credited seasons can sign a 1-year deal at their own league minimum that counts against the cap only
// as the 2-year minimum. Signing bonus + roster bonus + guaranteed money is capped per league year (Admin › League Cap Directory).
// data.vmbBonusLimits = { [season]: dollars|null }
const vmbMinimumExperience = 4;
const vmbDefaultLimits = { 2026: 187500 };
function validVmbLimits(table) {
  if (table === undefined) return true;
  return !!table && typeof table === "object" && !Array.isArray(table) &&
    Object.entries(table).every(([year, value]) => seasons.includes(Number(year)) && (value === null || isIntegerInRange(value, 0, 999999999)));
}
function vmbBonusLimitFor(data, year) {
  const table = { ...vmbDefaultLimits, ...(data.vmbBonusLimits || {}) };
  const value = table[year];
  return value === undefined ? null : value;
}

// Returns { salary, capBase, limit, year, experience } or { error }.
function vmbTermsFor(data, player, year = (seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0])) {
  if (!player) return { error: "Choose a player first." };
  const experience = player.experience;
  if (experience === null || experience === undefined) return { error: `${player.name} has no years of experience set. Add it on Player Contracts to check Veteran Minimum Benefit eligibility.` };
  if (experience < vmbMinimumExperience) return { error: `${player.name} isn't eligible for the Veteran Minimum Benefit: it needs at least ${vmbMinimumExperience} credited seasons and he has ${experience}.` };
  const own = minimumSalaryFor(data, player, year);
  if (own.error) return own;
  const capBase = data.minimumSalaries?.[year]?.["2"];
  if (capBase === null || capBase === undefined) return { error: `The ${year} minimum for 2 years of experience isn't set, and a Veteran Minimum Benefit deal is charged at that rate. Set it on Admin › League Cap Directory.` };
  return { salary: own.amount, capBase, limit: vmbBonusLimitFor(data, year), year, experience, tier: own.tier };
}

// ---- Transaction announcements ----
// The league announces signings as:
//   **Cincinnati Bengals Sign:**
//   • RB Chase Brown to a 4 year, $52,000,000 deal with a $15,000,000 signing bonus and $38,145,000 in total guarantees.
// Length, total value, signing bonus and total guarantees are always included.
function signingAnnouncement(teamId, position, playerName, contract, verb = "Sign") {
  const kind = contract.vmbCapBase !== undefined ? " Veteran Minimum Benefit" : contract.minimum ? " minimum" : "";
  const length = `${contract.years} year${contract.voidYears ? ` (+${contract.voidYears} void)` : ""}`;
  const who = [String(position || "").toUpperCase(), playerName].filter(Boolean).join(" ");
  return `**${teamName(teamId)} ${verb}:**\n• ${who} to a ${length}, ${formatCurrency(contract.totalValue)}${kind} deal with a ${formatCurrency(contract.signingBonus || 0)} signing bonus and ${formatCurrency(contract.guaranteed || 0)} in total guarantees.`;
}

// Copies text to the clipboard (falls back to a hidden text box). Resolves true when it worked.
async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* fall through */ }
  const box = document.createElement("textarea");
  box.value = text;
  box.setAttribute("readonly", "");
  box.style.position = "fixed";
  box.style.opacity = "0";
  document.body.append(box);
  box.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { ok = false; }
  box.remove();
  return ok;
}

// ---- Contract restructures ----
// A team can lower a player's current-year base salary (down to his league minimum) and roster bonus and turn that
// money into signing bonus. It's spread evenly over the rest of the deal including this season, up to 5 seasons;
// void years (new or already on the contract) can stretch it to 5. Bonus on void years sits as "Void year" dead cap
// on the first void season, like a free agent deal.
// His Void Year seasons from `year` on: { season (the first), years, amount }, or null.
function voidRecordFor(player, year = currentLeagueYear()) {
  const years = voidSeasonsOf(player).filter((y) => y >= year);
  if (!years.length) return null;
  return { season: years[0], years, voidYears: years.length, amount: years.reduce((s, y) => s + (seasonEntry(player, y).proratedBonus || 0), 0) };
}

// Returns the restructure, or { error }. terms = { newBase, newRoster, addVoid }.
function restructurePlan(data, teamId, player, terms) {
  const year = seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0];
  if (!isPlayerOnSeason(player, year)) return { error: `${player.name} isn't on the ${year} salary sheet.` };
  const team = data.teams[teamId];
  const entry = seasonEntry(player, year);
  const minimum = minimumSalaryFor(data, player, year);
  const floor = minimum.error ? 0 : minimum.amount;
  const newBase = terms.newBase, newRoster = terms.newRoster;
  if (!Number.isSafeInteger(newBase) || !Number.isSafeInteger(newRoster) || newBase < 0 || newRoster < 0) return { error: "Enter the new amounts in whole dollars." };
  if (newBase > entry.baseSalary) return { error: `A restructure can only lower ${year} base salary (now ${formatCurrency(entry.baseSalary)}).` };
  if (newRoster > entry.rosterBonus) return { error: `A restructure can only lower the ${year} roster bonus (now ${formatCurrency(entry.rosterBonus)}).` };
  if (newBase < Math.min(floor, entry.baseSalary)) return { error: `${year} base salary can't go below ${player.name}'s league minimum of ${formatCurrency(floor)} (${minimumTierLabel(minimum.tier)} of experience).` };
  const amount = (entry.baseSalary - newBase) + (entry.rosterBonus - newRoster);
  const real = player.activeSeasons.filter((s) => s >= year && !isFifthYearOption(seasonEntry(player, s)) && !isVoidSeason(seasonEntry(player, s))).sort((a, b) => a - b);
  const existingVoid = voidRecordFor(player, year);
  const voidHave = existingVoid ? existingVoid.voidYears : 0;
  const maxAddVoid = Math.max(0, maxProrationSeasons - real.length - voidHave);
  const addVoid = Math.min(Math.max(0, terms.addVoid || 0), maxAddVoid);
  const spread = Math.min(maxProrationSeasons, real.length + voidHave + addVoid);
  const shares = prorationShares(amount, spread);
  const lastReal = real[real.length - 1];
  const voidSeason = existingVoid ? existingVoid.season : lastReal + 1;
  const voidAdded = shares.slice(real.length).reduce((s, v) => s + v, 0);
  const rows = real.map((season, i) => {
    const e = seasonEntry(player, season);
    const before = { baseSalary: e.baseSalary, proratedBonus: e.proratedBonus, rosterBonus: e.rosterBonus, guaranteedSalary: e.guaranteedSalary, capHit: capHitFor(e) };
    const after = { ...before };
    if (season === year) { after.baseSalary = newBase; after.rosterBonus = newRoster; 
      // A roster bonus already guaranteed sits inside guaranteed salary: cap the salary part at the new base, then re-add the bonus.
      const rbGtd = e.rosterBonusGuaranteed ? e.rosterBonus : 0;
      after.guaranteedSalary = Math.min(Math.max(0, e.guaranteedSalary - rbGtd), newBase) + (rbGtd ? newRoster : 0); }
    after.proratedBonus += i < spread ? shares[i] : 0;
    after.capHit = (isVmbSeason(e) ? e.vmbCapBase : after.baseSalary) + after.proratedBonus + after.rosterBonus;
    return { season, before, after };
  });
  const voidBefore = existingVoid ? existingVoid.amount : 0;
  return {
    year, amount, floor, spread, shares, addVoid, maxAddVoid, voidHave, voidSeason, voidBefore, voidAfter: voidBefore + voidAdded, voidAdded,
    rows, capSavings: rows[0].before.capHit - rows[0].after.capHit, position: entry.position,
    voidShares: shares.slice(real.length), voidTracked: seasons.includes(voidSeason)
  };
}

function applyRestructure(data, teamId, player, plan) {
  const team = data.teams[teamId];
  for (const row of plan.rows) {
    const e = seasonEntry(player, row.season);
    Object.assign(e, { baseSalary: row.after.baseSalary, proratedBonus: row.after.proratedBonus, rosterBonus: row.after.rosterBonus, guaranteedSalary: row.after.guaranteedSalary });
    if (!e.rosterBonus) { delete e.rosterBonusDue; delete e.rosterBonusGuaranteed; }
  }
  // New bonus on void years: onto his Void Year seasons (existing ones first, then new ones after them).
  if (plan.voidAdded > 0 && plan.voidTracked) addVoidSeasons(player, plan.voidSeason, plan.voidShares, plan.position);
  if (player.contract) {
    const contract = playerContract(player);
    contract.signingBonus = (contract.signingBonus || 0) + plan.amount;
    contract.guaranteed = (contract.guaranteed || 0) + plan.amount;
    player.contract = contract;
  }
  return logTransaction(data, { type: "restructure", teams: [teamId], player: player.name, details: restructureAnnouncement(teamId, player, plan) });
}

function restructureAnnouncement(teamId, player, plan) {
  const who = [String(plan.position || "").toUpperCase(), player.name].filter(Boolean).join(" ");
  const voidText = plan.addVoid ? ` and adds ${plan.addVoid} void year${plan.addVoid === 1 ? "" : "s"}` : "";
  return `**${teamName(teamId)} Restructure:**\n• ${who} converts ${formatCurrency(plan.amount)} of ${plan.year} salary into signing bonus, spread over ${plan.spread} season${plan.spread === 1 ? "" : "s"}${voidText}, creating ${formatCurrency(plan.capSavings)} in ${plan.year} cap space.`;
}

// ---- Restructure requests (Admin › Restructure Requests) ----
// data.restructureRequests = [{ id, teamId, playerId, playerName, position, year, newBase, newRoster, addVoid,
//   amount, capSavings, spread, status: "pending" | "approved" | "declined" | "withdrawn", createdAt, decidedAt?, decisionNote?, notes? }]
// A team asks for a restructure on its sheet; the commissioner approves (which applies it) or declines it.
const restructureStatuses = ["pending", "approved", "declined", "withdrawn"];
function validRestructureRequests(list) {
  if (list === undefined) return true;
  if (!Array.isArray(list) || list.length > 3000) return false;
  const ids = new Set();
  for (const r of list) {
    if (!r || typeof r.id !== "string" || !r.id || ids.has(r.id) || !nflTeams.some(({ id }) => id === r.teamId) ||
        typeof r.playerId !== "string" || typeof r.playerName !== "string" || !r.playerName || r.playerName.length > 70 ||
        !seasons.includes(r.year) || ["newBase", "newRoster", "amount", "capSavings"].some((k) => !isIntegerInRange(r[k], 0, 999999999)) ||
        !isIntegerInRange(r.addVoid, 0, 4) || !isIntegerInRange(r.spread, 1, 5) || !restructureStatuses.includes(r.status) ||
        typeof r.createdAt !== "string" || (r.decidedAt !== undefined && typeof r.decidedAt !== "string") ||
        ["decisionNote", "notes", "position"].some((k) => r[k] !== undefined && (typeof r[k] !== "string" || r[k].length > 300))) return false;
    ids.add(r.id);
  }
  return true;
}
// ---- Position change requests (team sheet › Depth Chart) ----
// data.positionRequests = [{ id, teamId, playerId, playerName, from, to, note?, status, createdAt, decidedAt?, decisionNote? }]
// A team asks to move a player to another position; the commissioner approves it (his position changes on the site from
// this season on, and gets made in the game) or declines it.
const positionRequestStatuses = ["pending", "approved", "declined", "withdrawn"];
const positionRequestOrder = ["QB", "HB", "RB", "FB", "WR", "TE", "LT", "RT", "T", "OT", "LG", "RG", "G", "OG", "C", "OL", "LEDG", "REDG", "LE", "RE", "DE", "EDGE",
  "DT", "NT", "DL", "SAM", "WILL", "OLB", "MIKE", "MLB", "ILB", "LB", "CB", "NB", "FS", "SS", "S", "DB", "K", "P", "LS"];
function validPositionRequests(list) {
  if (list === undefined) return true;
  if (!Array.isArray(list) || list.length > 3000) return false;
  const ids = new Set();
  for (const r of list) {
    if (!r || typeof r.id !== "string" || !r.id || ids.has(r.id) || !nflTeams.some(({ id }) => id === r.teamId) ||
        typeof r.playerId !== "string" || typeof r.playerName !== "string" || !r.playerName || r.playerName.length > 70 ||
        typeof r.from !== "string" || r.from.length > 12 || typeof r.to !== "string" || !r.to || r.to.length > 12 ||
        !positionRequestStatuses.includes(r.status) || typeof r.createdAt !== "string" || (r.decidedAt !== undefined && typeof r.decidedAt !== "string") ||
        ["note", "decisionNote"].some((k) => r[k] !== undefined && (typeof r[k] !== "string" || r[k].length > 300))) return false;
    ids.add(r.id);
  }
  return true;
}
// ---- Draft order (Draft page, Mock Draft builder) ----
// Which draft: until the regular season begins it's this league year's draft; once it begins, the next one.
function draftOrderYear(data) {
  return inRegularSeasonOrLater(data) ? currentLeagueYear() + 1 : currentLeagueYear();
}

// [{ team, rec, sos, stage, note }] in draft order, worked out from the standings (NFL rules; see draft-order.js).
function draftProjectedOrder(data) {
  const season = playoffSeason(data);
  const playoffGames = playoffGamesFor(data, season);
  const rec = Object.fromEntries(nflTeams.map(({ id }) => [id, regularSeasonRecord(data, id, playoffGames)]));
  const played = (id) => rec[id].w + rec[id].l + rec[id].t;
  const pct = (id) => (played(id) ? (rec[id].w + rec[id].t / 2) / played(id) : 0.5);

  // Strength of schedule: the season's full schedule when it's there, else the games played.
  const opps = Object.fromEntries(nflTeams.map(({ id }) => [id, []]));
  const sched = regularSchedule(data).filter((s) => (s.season == null || s.season === season) && Number.isInteger(s.week) && s.week >= 1 && s.week <= 18);
  if (sched.length >= 100) for (const s of sched) { if (opps[s.away] && opps[s.home]) { opps[s.away].push(s.home); opps[s.home].push(s.away); } }
  else for (const g of countedGames(data)) {
    if (g.teams?.length !== 2 || !Number.isInteger(g.week) || g.week > 18 || isPreseasonGame(g)) continue;
    const [a, b] = g.teams.map((t) => t.team);
    if (opps[a] && opps[b]) { opps[a].push(b); opps[b].push(a); }
  }
  const sos = (id) => {
    let w = 0, n = 0;
    for (const o of opps[id]) { const r = rec[o]; w += r.w + r.t / 2; n += r.w + r.l + r.t; }
    return n ? w / n : 0.5;
  };

  // Playoff teams and how far they got.
  const anyPlayed = nflTeams.some(({ id }) => played(id) > 0);
  const seeds = anyPlayed ? playoffSeeds(data) : { AFC: [], NFC: [] };
  const inPlayoffs = new Set([...(seeds.AFC || []), ...(seeds.NFC || [])]);
  const out = {}; // team → week it was knocked out (23 = won the Super Bowl)
  for (const g of playoffGames) {
    const [a, b] = g.teams;
    if (a.score === b.score) continue;
    const loser = a.score > b.score ? b.team : a.team;
    out[loser] = Math.min(out[loser] ?? 99, g.week);
    inPlayoffs.add(a.team); inPlayoffs.add(b.team);
    if (g.week === 22) out[a.score > b.score ? a.team : b.team] = 23;
  }
  const started = playoffGames.length > 0;
  const stageNames = { 19: "Lost in the Wild Card round", 20: "Lost in the Divisional round", 21: "Lost in the Conference Championship", 22: "Lost the Super Bowl", 23: "Won the Super Bowl" };
  const rows = nflTeams.map(({ id }) => {
    let stage = 0, note = "";
    if (inPlayoffs.has(id)) {
      if (out[id]) { stage = out[id]; note = stageNames[out[id]]; }
      else if (started) { stage = 24; note = "Still in the playoffs"; }
      else { stage = 18.5; note = "Playoff team"; }
    }
    return { team: id, rec: rec[id], pct: pct(id), sos: sos(id), stage, note };
  });
  // Teams still alive go after everyone knocked out; between them, the team that's gone furthest picks later.
  return rows.sort((a, b) => a.stage - b.stage || a.pct - b.pct || a.sos - b.sos || teamName(a.team).localeCompare(teamName(b.team)));
}

function draftPickOwner(data, year, round, original) {
  const p = (data.picks || []).find((x) => x.year === year && x.round === round && x.originalTeam === original && !x.compensatory);
  return p ? p.currentOwner : original;
}

// The current order for a draft, every round: [{ round, pick, teamId (who holds it now), fromTeam? }]. The order set in
// the draft room when there is one, else the standings order (draftProjectedOrder) with each pick's current owner.
// Used by the Draft page and the Mock Draft builder (media.js).
function currentDraftSlots(data, year = draftOrderYear(data), rounds = 7) {
  const set = draftOrderFor(data, year).filter((d) => !d.round || d.round <= rounds);
  if (set.length) return set.map((d) => ({ round: d.round, pick: d.pick, teamId: d.teamId, ...(d.fromTeam ? { fromTeam: d.fromTeam } : {}) }));
  const order = draftProjectedOrder(data);
  const out = [];
  for (let r = 1; r <= rounds; r += 1) order.forEach((row, i) => {
    const owner = draftPickOwner(data, year, r, row.team);
    out.push({ round: r, pick: (r - 1) * order.length + i + 1, teamId: owner, ...(owner !== row.team ? { fromTeam: row.team } : {}) });
  });
  return out;
}

// ---- Arcade (arcade.html): the Electric Football top 10 ----
// Trading cards (cards.html, cards.js): data.cardPacks = [{ id, owner (member name), teamId?, season, free?, paid? (NB¥),
// receipt? (the NB¥ charge id), openedAt, cards: [{ k (card key), t: "base"|"silver"|"gold"|"moment", s? (serial),
// n (name), tm (team), pos?, line (stat line), sub? (moment: the game) }] }]. One free pack per team (free: true).
const cardPackLimits = { count: 20000, perPack: 10, text: 160 };
const cardTiers = ["base", "silver", "gold", "moment"];
function validCardPacks(list) {
  if (list === undefined) return true;
  if (!Array.isArray(list) || list.length > cardPackLimits.count) return false;
  const ids = new Set();
  const str = (v, n) => typeof v === "string" && v.length <= n;
  for (const p of list) {
    if (!p || !str(p.id, 80) || !p.id || ids.has(p.id) || !str(p.owner, 80) || !p.owner.trim() ||
        (p.teamId !== undefined && p.teamId !== "" && !nflTeams.some(({ id }) => id === p.teamId)) ||
        !isIntegerInRange(p.season, 1920, 2100) || (p.free !== undefined && typeof p.free !== "boolean") ||
        (p.paid !== undefined && !isIntegerInRange(p.paid, 0, 1000000)) || (p.receipt !== undefined && !str(p.receipt, 80)) ||
        !str(p.openedAt, 40) || Number.isNaN(Date.parse(p.openedAt)) || !Array.isArray(p.cards) || !p.cards.length || p.cards.length > cardPackLimits.perPack) return false;
    for (const c of p.cards) {
      if (!c || !str(c.k, 120) || !c.k || !cardTiers.includes(c.t) || (c.s !== undefined && !isIntegerInRange(c.s, 1, 1000)) ||
          !str(c.n, 80) || !str(c.tm, 4) || (c.pos !== undefined && !str(c.pos, 8)) || !str(c.line, cardPackLimits.text) ||
          (c.sub !== undefined && !str(c.sub, cardPackLimits.text))) return false;
    }
    ids.add(p.id);
  }
  return true;
}
// NB¥ Corner daily games (daily-games.js). data.dailyGames = [{ id, game: "trivia"|"gridle", day: "YYYY-MM-DD", name,
// teamId?, at, reward, receipt?, score? (trivia, 0-10), answers? ("1011…"), guesses? (gridle, 1-6 or 7 for a miss),
// paidAt?, paidBy? (commissioner marked the winnings paid by hand on nby-payouts.html),
// grid? ("001020/222222": Team, Conf, Division, Side, Position, Age per guess; older ones have 5) }], guesses 1-8 or 9 for a miss, the last 45 days; one per member, game and day.
function validDailyGames(list) {
  if (list === undefined) return true;
  if (!Array.isArray(list) || list.length > 20000) return false;
  const ids = new Set(), plays = new Set();
  const str = (v, n) => typeof v === "string" && v.length <= n;
  for (const e of list) {
    if (!e || !str(e.id, 80) || !e.id || ids.has(e.id) || !["trivia", "gridle"].includes(e.game) || !/^\d{4}-\d{2}-\d{2}$/.test(e.day || "") ||
        !str(e.name, 80) || !e.name.trim() || (e.teamId !== undefined && !nflTeams.some(({ id }) => id === e.teamId)) ||
        !str(e.at, 40) || Number.isNaN(Date.parse(e.at)) || !isIntegerInRange(e.reward, 0, 1000) || (e.receipt !== undefined && !str(e.receipt, 80)) ||
        (e.paidAt !== undefined && (!str(e.paidAt, 40) || Number.isNaN(Date.parse(e.paidAt)))) || (e.paidBy !== undefined && !str(e.paidBy, 80))) return false;
    if (e.game === "trivia" && (!isIntegerInRange(e.score, 0, 10) || (e.answers !== undefined && !/^[01]{0,10}$/.test(e.answers)))) return false;
    if (e.game === "gridle" && (!isIntegerInRange(e.guesses, 1, 9) || (e.grid !== undefined && !/^([012]{5,6}(\/[012]{5,6}){0,7})?$/.test(e.grid)))) return false;
    const play = `${e.game}|${e.day}|${e.name}`;
    if (plays.has(play)) return false;
    ids.add(e.id); plays.add(play);
  }
  return true;
}
// data.dailyGameTotals = { [member name]: { trivia?: { p, c, y, perfect? }, gridle?: { p, w, y, s, b, last } } }, all time.
function validDailyGameTotals(map) {
  if (map === undefined) return true;
  if (!map || typeof map !== "object" || Array.isArray(map) || Object.keys(map).length > 500) return false;
  const n = (v) => isIntegerInRange(v, 0, 100000000);
  return Object.entries(map).every(([name, t]) => name.length <= 80 && t && typeof t === "object" &&
    (t.trivia === undefined || (n(t.trivia.p) && n(t.trivia.c) && n(t.trivia.y) && (t.trivia.perfect === undefined || n(t.trivia.perfect)))) &&
    (t.gridle === undefined || (n(t.gridle.p) && n(t.gridle.w) && n(t.gridle.y) && n(t.gridle.s) && n(t.gridle.b) && typeof t.gridle.last === "string" && t.gridle.last.length <= 10)));
}
// data.cardMomentPhotos = { "m:<game id>:<player key>": "data:image/jpeg;base64,…" }, uploaded by commissioners.
function validCardMomentPhotos(map) {
  if (map === undefined) return true;
  if (!map || typeof map !== "object" || Array.isArray(map)) return false;
  const entries = Object.entries(map);
  return entries.length <= 400 && entries.every(([k, v]) => k.startsWith("m:") && k.length <= 120 &&
    typeof v === "string" && v.length <= 150000 && /^data:image\/(jpeg|png|webp);base64,/.test(v));
}
// data.arcadeScores = [{ id, name, teamId?, score, yards?, firstDowns?, plays?, result?, at }], best first, at most 10.
function validArcadeScores(list) {
  if (list === undefined) return true;
  if (!Array.isArray(list) || list.length > 10) return false;
  return list.every((e) => e && typeof e.id === "string" && e.id.length <= 60 && typeof e.name === "string" && e.name.length > 0 && e.name.length <= 70 &&
    Number.isInteger(e.score) && Math.abs(e.score) <= 100000 && typeof e.at === "string" && e.at.length <= 40 &&
    (e.teamId === undefined || nflTeams.some((t) => t.id === e.teamId)) && (e.result === undefined || (typeof e.result === "string" && e.result.length <= 40)) &&
    ["yards", "firstDowns", "plays"].every((k) => e[k] === undefined || (Number.isInteger(e[k]) && Math.abs(e[k]) <= 10000)));
}

// ---- Offseason free agent bidding (Offseason › Free Agent Bidding) ----
// Madden-style "offer points": each bid scores points from its signing bonus (most per dollar), base salary and length
// (against the player's fair offer), plus the player's two motivations (a boost or penalty by team). When the commissioner
// closes bidding on a player, the highest-point bid that still fits its team's cap wins and he signs on those terms.
// data.faBids = [{ id, season (the free agency league year), key (normalized name), playerName, teamId, years (1–5),
//   salary (base per year), bonus (signing bonus), points, at, by?, status: "active" | "withdrawn" | "won" | "lost" | "void", note? }]
const faBidStatuses = ["active", "withdrawn", "won", "lost", "void"];
const faBidMaxYears = 5;
function validFaBids(list) {
  if (list === undefined) return true;
  if (!Array.isArray(list) || list.length > 6000) return false;
  const ids = new Set();
  for (const b of list) {
    if (!b || typeof b.id !== "string" || !b.id || b.id.length > 80 || ids.has(b.id) || !isIntegerInRange(b.season, 2000, 2100) ||
        typeof b.key !== "string" || !b.key || b.key.length > 100 || typeof b.playerName !== "string" || !b.playerName || b.playerName.length > 70 ||
        !nflTeams.some((t) => t.id === b.teamId) || !isIntegerInRange(b.years, 1, faBidMaxYears) ||
        !isIntegerInRange(b.salary, 0, 200000000) || !isIntegerInRange(b.bonus, 0, 300000000) ||
        typeof b.points !== "number" || !Number.isFinite(b.points) || Math.abs(b.points) > 100000 ||
        typeof b.at !== "string" || b.at.length > 40 || !faBidStatuses.includes(b.status) ||
        (b.by !== undefined && (typeof b.by !== "string" || b.by.length > 70)) ||
        (b.note !== undefined && (typeof b.note !== "string" || b.note.length > 200)) || (b.test !== undefined && typeof b.test !== "boolean") ||
        (b.voidYears !== undefined && !isIntegerInRange(b.voidYears, 0, 4)) || (b.capHit !== undefined && !isIntegerInRange(b.capHit, 0, 999999999)) ||
        (b.guaranteed !== undefined && !isIntegerInRange(b.guaranteed, 0, 999999999)) ||
        (b.yearsDetail !== undefined && (!Array.isArray(b.yearsDetail) || b.yearsDetail.length !== b.years || b.yearsDetail.some(badOfferYear))) || !validPromiseTermsList(b.promises)) return false;
    ids.add(b.id);
  }
  return true;
}
// Teams in states with no state income tax.
const noIncomeTaxTeams = new Set(["DAL", "HOU", "MIA", "JAX", "TB", "TEN", "SEA", "LV"]);
// The league year this offseason's free agency is for: the year after the season that just ended (or is being played).
function faBidYear(data, now = new Date()) {
  const w = offseasonWindow(data, now);
  return w ? w.season + 1 : closingLeagueYear(data) + 1;
}
// Who's in the bidding: every player whose contract ended after the last season (tendered ERFAs/RFAs stay with the
// tender process instead). Before the new league year starts they're still on their team's sheet; after, each one is
// matched to his entry in the free agent pool (needed to sign him). [{ key, player, entry, teamId, pos, status, accrued }]
function faBidPool(data, faYear = faBidYear(data)) {
  const lastYear = faYear - 1;
  const started = isLeagueYearStarted(data, faYear);
  const pool = new Map((data.contractPlayers || []).filter((p) => p.team === freeAgentTeamId && !isRetiredPlayer(p)).map((p) => [normalizePlayerName(p.name), p]));
  const won = new Set((data.faBids || []).filter((b) => b.season === faYear && b.status === "won").map((b) => b.key));
  const out = [];
  for (const e of expiringContracts(data, lastYear)) {
    const key = normalizePlayerName(e.player.name);
    if (won.has(key)) continue;
    const entry = pool.get(key) || null;
    if (started ? !entry || entry.restricted : tenderFor(data, e.player.id, faYear)) continue;
    out.push({ key, player: e.player, entry, teamId: e.teamId, pos: seasonEntry(e.player, lastYear).position || e.player.position || "", status: e.status, accrued: e.accrued });
  }
  return out;
}
// Fair offer: where his overall ranks among every rostered player in his position group (ties count in his favor),
// shifted by age (27 and under move up, 30 and over move down), then the pay at that same rank in the group's
// contracts (APY, else cap hit). A 99 overall in his prime gets a top-of-market deal even if nobody near his overall
// is paid that. Years by age. { apy, years, bonus, total, rank, of, payRank } or null.
// Players still on their rookie deals in `year` (drafted in the last 4 drafts): left out of the fair-offer pay scale,
// since rookie-scale pay would drag every young free agent's number down. Set of player ids.
function faRookieDealIds(data, year) {
  return faCached(data, `rookie-deals-${year}`, () => {
    const out = new Set();
    for (const [teamId, t] of Object.entries(data.teams || {})) for (const p of t.roster || []) {
      let draftYear = Number(p.profile?.draftYear) || null;
      if (!draftYear) { try { draftYear = fifthYearDraftInfo(p, teamId).year; } catch { draftYear = null; } }
      if (draftYear && year - draftYear >= 0 && year - draftYear <= 3) out.add(p.id);
    }
    return out;
  });
}
// The least a free agent will take a year: 75% of his fair offer's APY. Bids below it are turned down.
const faMinApyShare = 0.75;
function faFairOffer(data, info, ovrs = null) {
  const year = info.season ?? faBidYear(data) - 1;
  const o = (ovrs || currentOveralls(data, [info.player.id]))[info.player.id];
  if (o === null || o === undefined) return null;
  const starterGroup = faStarterGroupFor(info.pos);
  const inGroup = (pos) => (starterGroup ? starterGroup[2].includes(String(pos || "").toUpperCase()) : positionGroupFor(pos) === positionGroupFor(info.pos));
  const rows = [];
  for (const t of Object.values(data.teams || {})) for (const p of t.roster || []) {
    if (p.id === info.player.id || !isContractSeason(p, year) || isPracticeSquad(seasonEntry(p, year)) || !inGroup(seasonEntry(p, year).position || p.position)) continue;
    rows.push(p);
  }
  // Ranks are by everyone's overall; the pay scale is veteran contracts only (no rookie deals).
  const rookies = faRookieDealIds(data, year);
  const lo = currentOveralls(data, rows.map((p) => p.id));
  const apyOf = (p) => contractAav(playerContract(p)) || capHitFor(seasonEntry(p, year));
  const groupOvrs = rows.map((p) => lo[p.id]).filter((v) => v !== null && v !== undefined);
  let apys = rows.filter((p) => !rookies.has(p.id)).map(apyOf).filter((v) => v > 0).sort((a, b) => b - a);
  if (apys.length < 3) apys = rows.map(apyOf).filter((v) => v > 0).sort((a, b) => b - a);
  if (apys.length < 3 || !groupOvrs.length) return null;
  const age = playerAge(info.player);
  // His rank by overall (0 = best), as a share of the group.
  const better = groupOvrs.filter((v) => v > o).length;
  const share = better / (groupOvrs.length + 1);
  const ageShift = age === null ? 1 : age <= 25 ? 0.8 : age <= 27 ? 0.9 : age <= 29 ? 1 : age <= 31 ? 1.25 : age <= 33 ? 1.6 : 2;
  const at = Math.min(apys.length - 1, Math.floor(share * ageShift * apys.length));
  const apy = Math.max(100000, Math.round(apys[at] / 1e5) * 1e5);
  const years = age === null ? 3 : age <= 25 ? 5 : age <= 27 ? 4 : age <= 29 ? 3 : age <= 31 ? 2 : 1;
  const total = apy * years;
  return { apy, years, bonus: Math.round((total * 0.45) / 1e5) * 1e5, total, rank: better + 1, of: groupOvrs.length + 1, payRank: at + 1, group: starterGroup?.[0] || positionGroupFor(info.pos) };
}
// ---- Player priorities: contract first, then five multipliers, in each age group's order of weight ----
// Every factor is graded for the bidding team (A+ … F) and its percentage multiplies the contract points.
//   Playing Time: his overall vs the team's last starter in his group (faStarterGroups), a % per point.
//   Championship Contender: last season's finish (title, Super Bowl, conference, divisional, wild card, missed by
//     record), how much of last season's core (top 22 by overall) returns, and the team's overall vs the league.
//   Head Coach Prestige: the record over the last 2 seasons of whoever runs the team (whichever team they had).
//   Scheme Fit: what his position group values (faSchemeRecipes), from the team's box scores last season and its
//     starters next season.
//   Loyalty: a bonus from the team he played for last season.
//   No State Income Tax: always last.
const faVeteranAge = 32;
// Each age group's order and weights: playing [% a point, cap], contender (scale of the full −23%…+33%),
// coach / scheme (cap), tax (bonus).
const faFactorInfo = { playing: ["Playing Time", "PT"], contender: ["Championship Contender", "WIN"], coach: ["Head Coach Prestige", "HC"], scheme: ["Scheme Fit", "FIT"], trust: ["Team Trust", "TRU"], loyalty: ["Loyalty", "LOY"], tax: ["No State Income Tax", "TAX"] };
const faPriorityProfiles = {
  young: { order: ["playing", "scheme", "coach", "trust", "contender", "loyalty", "tax"], playing: [0.02, 0.2], contender: 0.27, coach: 0.1, scheme: 0.12, trust: 0.09, loyalty: 0.05, tax: 0.03 },
  veteran: { order: ["playing", "contender", "coach", "trust", "scheme", "loyalty", "tax"], playing: [0.025, 0.25], contender: 1, coach: 0.1, scheme: 0.08, trust: 0.09, loyalty: 0.05, tax: 0.03 }
};
const faPct = (v) => `${Math.round(v * 1000) / 10}%`;
// The priority list with ranges, for the help text: ["Playing Time (±20%)", …].
function faPriorityText(veteran) {
  const prof = faPriorityProfiles[veteran ? "veteran" : "young"];
  const range = { playing: `±${faPct(prof.playing[1])}`, contender: `${faPct(-0.23 * prof.contender)} to +${faPct(0.33 * prof.contender)}`, coach: `±${faPct(prof.coach)}`, scheme: `±${faPct(prof.scheme)}`, trust: `±${faPct(prof.trust)} by promises kept and broken`, loyalty: `+${faPct(prof.loyalty)} from his last team`, tax: `+${faPct(prof.tax)}` };
  return prof.order.map((id) => `${faFactorInfo[id][0]} (${range[id]})`);
}
const clampPct = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const faCache = new WeakMap();
function faCached(data, key, make) {
  let m = faCache.get(data);
  if (!m) { m = new Map(); faCache.set(data, m); }
  if (!m.has(key)) m.set(key, make());
  return m.get(key);
}
// Top-22 overall of a team's players under contract in a season, and the league average.
function faTeamStrength(data, year) {
  return faCached(data, `strength-${year}`, () => {
    const byTeam = {};
    for (const { id } of nflTeams) {
      const roster = (data.teams[id]?.roster || []).filter((p) => isContractSeason(p, year) && !isPracticeSquad(seasonEntry(p, year)));
      const o = currentOveralls(data, roster.map((p) => p.id));
      const top = roster.map((p) => ({ id: p.id, ovr: o[p.id] })).filter((x) => x.ovr !== null && x.ovr !== undefined).sort((a, b) => b.ovr - a.ovr).slice(0, 22);
      byTeam[id] = { avg: top.length ? top.reduce((t, x) => t + x.ovr, 0) / top.length : null, ids: top.map((x) => x.id) };
    }
    const vals = Object.values(byTeam).map((x) => x.avg).filter((v) => v !== null);
    return { byTeam, league: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null };
  });
}
// Each team's style last season from its regular-season box scores, as z-scores vs the league (0 = average, + = better
// for the player who values it). Missing: fewer than 3 box scores. Keys (per game unless noted):
//   passY / passTd / passInt (fewer interceptions thrown) · rushY / rushTd / ypc (yards per carry) · recY / recTd ·
//   protect (fewer sacks allowed) · defSacks / tfl / tackles / pd / defInt · passD / rushD / totD (fewer yards allowed) ·
//   fga (field goal attempts) / fgDist (average of each game's longest field goal: box scores don't list every kick) ·
//   puntRate (fewer punts per offensive play) / netPunt (gross punt average minus the opponent's punt return yards per
//   punt). Punts aren't in the box scores, so they're estimated: failed 3rd downs − 4th-down tries − field goal tries.
function faTeamStyles(data, season) {
  return faCached(data, `styles-${season}`, () => {
    const tot = {};
    const keys = ["games", "passAtt", "passYds", "passTd", "intThrown", "sacked", "rushAtt", "rushYds", "rushTd", "recYds", "recTd", "defSacks", "tfl", "tackles",
      "pd", "defInt", "oppPass", "oppRush", "fga", "fgLong", "fgLongGames", "puntAvg", "puntAvgGames", "punts", "puntGames", "plays", "oppPuntRet"];
    for (const g of data.games || []) {
      if (isPreseasonGame(g) || !(g.week <= 18) || boxSeason(data, g).season !== season || !g.players) continue;
      const ids = (g.teams || []).map((t) => t.team);
      if (ids.length !== 2) continue;
      for (const [me, them] of [[ids[0], ids[1]], [ids[1], ids[0]]]) {
        const sum = (cat, field, team) => (g.players[cat] || []).filter((r) => r.team === team).reduce((t, r) => t + (Number(r[field]) || 0), 0);
        const max = (cat, field, team) => Math.max(0, ...(g.players[cat] || []).filter((r) => r.team === team).map((r) => Number(r[field]) || 0));
        const t = (tot[me] ||= Object.fromEntries(keys.map((k) => [k, 0])));
        const ts = g.teamStats?.[me] || {}, os = g.teamStats?.[them] || {};
        const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
        t.games += 1;
        const passAtt = sum("passing", "att", me), rushAtt = sum("rushing", "att", me);
        t.passAtt += passAtt; t.rushAtt += rushAtt; t.plays += passAtt + rushAtt;
        t.passYds += sum("passing", "yds", me); t.passTd += sum("passing", "td", me); t.intThrown += sum("passing", "int", me); t.sacked += sum("passing", "sacks", me);
        t.rushYds += sum("rushing", "yds", me); t.rushTd += sum("rushing", "td", me);
        t.recYds += sum("receiving", "yds", me); t.recTd += sum("receiving", "td", me);
        t.defSacks += sum("defense", "sacks", me); t.tfl += sum("defense", "tfl", me); t.pd += sum("defense", "pd", me); t.defInt += sum("defense", "int", me);
        t.tackles += (g.players.defense || []).filter((r) => r.team === me).reduce((x, r) => x + (Number(r.tackles) || (Number(r.solo) || 0) + (Number(r.ast) || 0)), 0);
        t.oppPass += sum("passing", "yds", them); t.oppRush += sum("rushing", "yds", them);
        const fga = sum("kicking", "fga", me);
        t.fga += fga;
        if (fga) { t.fgLong += max("kicking", "long", me); t.fgLongGames += 1; }
        if (num(ts.puntAvg) !== null) { t.puntAvg += num(ts.puntAvg); t.puntAvgGames += 1; }
        if (num(ts.thirdAtt) !== null && num(ts.thirdConv) !== null) {
          const punts = Math.max(0, num(ts.thirdAtt) - num(ts.thirdConv) - (num(ts.fourthAtt) || 0) - fga);
          t.punts += punts; t.puntGames += 1;
          t.oppPuntRet += num(os.puntReturnYds) || 0;
        }
      }
    }
    const raw = {};
    for (const [id, t] of Object.entries(tot)) {
      if (t.games < 3) continue;
      const g = t.games;
      raw[id] = { passY: t.passYds / g, passTd: t.passTd / g, passInt: -t.intThrown / g, rushY: t.rushYds / g, rushTd: t.rushTd / g, ypc: t.rushAtt ? t.rushYds / t.rushAtt : null,
        recY: t.recYds / g, recTd: t.recTd / g, protect: -t.sacked / g, defSacks: t.defSacks / g, tfl: t.tfl / g, tackles: t.tackles / g, pd: t.pd / g, defInt: t.defInt / g,
        passD: -t.oppPass / g, rushD: -t.oppRush / g, totD: -(t.oppPass + t.oppRush) / g, fga: t.fga / g, fgDist: t.fgLongGames ? t.fgLong / t.fgLongGames : null,
        puntRate: t.puntGames >= 3 && t.plays ? -t.punts / t.plays : null,
        netPunt: t.puntAvgGames >= 3 && t.puntGames >= 3 ? t.puntAvg / t.puntAvgGames - (t.punts ? t.oppPuntRet / t.punts : 0) : null,
        pass: t.passAtt / Math.max(1, t.passAtt + t.rushAtt) };
    }
    return faZScores(raw);
  });
}
// z-scores per key across teams ({ team: { key: number|null } } → same shape; null stays null).
function faZScores(raw) {
  const out = {};
  const keys = new Set(Object.values(raw).flatMap((x) => Object.keys(x)));
  for (const k of keys) {
    const v = Object.values(raw).map((x) => x[k]).filter((n) => typeof n === "number" && Number.isFinite(n));
    const mean = v.reduce((a, b) => a + b, 0) / (v.length || 1);
    const sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / (v.length || 1)) || 1;
    for (const [id, x] of Object.entries(raw)) (out[id] ||= {})[k] = typeof x[k] === "number" && Number.isFinite(x[k]) && v.length >= 4 ? (x[k] - mean) / sd : null;
  }
  return out;
}
// Each team's starters for next season (players under contract for faYear), as z-scores vs the league:
// { [teamId]: { QB, RB, WR (top 2), OL (top 2 OT + top 3 IOL) } }.
function faStarterStrength(data, faYear) {
  return faCached(data, `starters-${faYear}`, () => {
    const raw = {};
    for (const { id } of nflTeams) {
      const roster = (data.teams[id]?.roster || []).filter((p) => isContractSeason(p, faYear) && !isPracticeSquad(seasonEntry(p, faYear)));
      const o = currentOveralls(data, roster.map((p) => p.id));
      const top = (group, n) => {
        const def = faStarterGroups.find(([g]) => g === group);
        const v = roster.filter((p) => def[2].includes(String(seasonEntry(p, faYear).position || p.position || "").toUpperCase())).map((p) => o[p.id])
          .filter((x) => typeof x === "number").sort((a, b) => b - a).slice(0, n);
        return v.length ? v : null;
      };
      const avg = (list) => (list ? list.reduce((a, b) => a + b, 0) / list.length : null);
      const ol = [...(top("OT", 2) || []), ...(top("IOL", 3) || [])];
      raw[id] = { QB: avg(top("QB", 1)), RB: avg(top("RB", 1)), WR: avg(top("WR", 2)), OL: ol.length ? avg(ol) : null };
    }
    return faZScores(raw);
  });
}
// What each starter group values for Scheme Fit: [key, label] (keys from faTeamStyles, or "st:X" for next season's starters).
const faSchemeRecipes = {
  QB: [["passY", "passing yards"], ["passTd", "passing TDs"], ["passInt", "few interceptions"], ["st:WR", "starting WR overalls"]],
  RB: [["rushY", "rushing yards"], ["rushTd", "rushing TDs"], ["ypc", "yards per carry"], ["st:OL", "starting OL overalls"]],
  FB: [["rushY", "rushing yards"], ["rushTd", "rushing TDs"], ["ypc", "yards per carry"], ["st:OL", "starting OL overalls"]],
  WR: [["recY", "receiving yards"], ["recTd", "receiving TDs"], ["st:QB", "starting QB overall"]],
  TE: [["recY", "receiving yards"], ["recTd", "receiving TDs"], ["st:QB", "starting QB overall"]],
  OT: [["st:QB", "starting QB overall"], ["st:RB", "starting RB overall"], ["protect", "few sacks allowed"], ["ypc", "yards per carry"]],
  IOL: [["st:QB", "starting QB overall"], ["st:RB", "starting RB overall"], ["protect", "few sacks allowed"], ["ypc", "yards per carry"]],
  EDGE: [["defSacks", "sacks"], ["tfl", "tackles for loss"], ["passD", "few pass yards allowed"]],
  DL: [["defSacks", "sacks"], ["tfl", "tackles for loss"], ["rushD", "few rush yards allowed"]],
  LB: [["tackles", "tackles"], ["tfl", "tackles for loss"], ["totD", "few total yards allowed"]],
  CB: [["pd", "passes defensed"], ["defInt", "interceptions"], ["passD", "few pass yards allowed"]],
  S: [["tackles", "tackles"], ["pd", "passes defensed"], ["defInt", "interceptions"], ["passD", "few pass yards allowed"]],
  K: [["fga", "field goal attempts"], ["fgDist", "field goal distance"]],
  P: [["puntRate", "a low punt rate"], ["netPunt", "net punt average"]]
};
// Scheme Fit for one player and team: { z (average of the recipe's z-scores) | null, parts: [{ label, z }] }.
function faSchemeFit(data, pos, teamId, lastYear) {
  const group = faStarterGroupFor(pos)?.[0];
  const recipe = group ? faSchemeRecipes[group] : null;
  if (!recipe) return { z: null, parts: [], why: "No scheme effect for his position" };
  const style = faTeamStyles(data, lastYear)[teamId] || {};
  const st = faStarterStrength(data, lastYear + 1)[teamId] || {};
  const parts = recipe.map(([k, label]) => ({ label, z: k.startsWith("st:") ? st[k.slice(3)] ?? null : style[k] ?? null })).filter((x) => typeof x.z === "number");
  if (!parts.length) return { z: null, parts, why: "Not enough box scores from last season" };
  const z = parts.reduce((t, x) => t + x.z, 0) / parts.length;
  const word = (v) => (v >= 0.75 ? "great" : v >= 0.25 ? "good" : v > -0.25 ? "average" : v > -0.75 ? "weak" : "poor");
  const missing = recipe.length - parts.length;
  return { z, parts, why: `${parts.map((x) => `${x.label} ${word(x.z)}`).join(", ")}${missing ? ` (${missing} not tracked)` : ""}: ${z >= 0.5 ? "a strong fit" : z <= -0.5 ? "a poor fit" : "about average"}` };
}
// How a team's last season ended: { stage: "champion" | "superbowl" | "conference" | "divisional" | "wildcard" | "playoffs" | "missed", record }.
function faSeasonFinish(data, teamId, season) {
  return faCached(data, `finish-${teamId}-${season}`, () => {
    const record = seasonRecordFor(data, teamId, season) || { w: 0, l: 0, t: 0 };
    const bowl = (data.championships || []).find((c) => c.season === season);
    if (bowl?.champion === teamId) return { stage: "champion", record };
    let games = [];
    try { games = archivedGames(data); } catch { games = []; }
    const po = games.filter((g) => g.season === season && g.week > 18 && (g.away === teamId || g.home === teamId)).sort((a, b) => a.week - b.week);
    const last = po[po.length - 1];
    if (last) {
      const won = (last.away === teamId ? last.awayScore : last.homeScore) > (last.away === teamId ? last.homeScore : last.awayScore);
      if (last.week === 22) return { stage: won ? "champion" : "superbowl", record };
      if (!won) return { stage: { 21: "conference", 20: "divisional", 19: "wildcard" }[last.week] || "playoffs", record };
      return { stage: "playoffs", record };
    }
    if (bowl?.runnerUp === teamId) return { stage: "superbowl", record };
    return { stage: leaguePlayoffTeams(data, season, games).has(teamId) ? "playoffs" : "missed", record };
  });
}
const faStageText = { champion: "won the Super Bowl", superbowl: "lost the Super Bowl", conference: "lost the conference title game", divisional: "lost in the divisional round", wildcard: "lost in the wild card round", playoffs: "made the playoffs", missed: "missed the playoffs" };
// Free agent bidding position groups (the position menu) and how many starters each has: a player is compared with the
// last starter in his group (the highest overall for one-starter groups, the 2nd-best for two, the 3rd-best IOL).
const faStarterGroups = [
  ["QB", 1, ["QB"]],
  ["RB", 1, ["HB", "RB", "PWHB", "3DRB"]],
  ["FB", 1, ["FB"]],
  ["WR", 2, ["WR", "SLWR"]],
  ["TE", 1, ["TE"]],
  ["OT", 2, ["LT", "RT", "OT", "T"]],
  ["IOL", 3, ["LG", "C", "RG", "OG", "G", "IOL", "OL"]],
  ["EDGE", 2, ["LE", "RE", "LEDG", "REDG", "DE", "EDGE", "LOLB", "ROLB", "OLB"]],
  ["DL", 2, ["DT", "NT", "DL", "RDT"]],
  ["LB", 2, ["MIKE", "WILL", "SAM", "MLB", "ILB", "LB", "SUBLB"]],
  ["CB", 2, ["CB", "SLCB", "DB"]],
  ["S", 2, ["FS", "SS", "S"]],
  ["K", 1, ["K"]],
  ["P", 1, ["P"]],
  ["LS", 1, ["LS"]]
];
const faStarterGroupFor = (pos) => faStarterGroups.find(([, , list]) => list.includes(String(pos || "").toUpperCase())) || null;
// The position filter used on the free agent lists: the 15 groups above (QB … LS), plus OTHER for a position not in them.
const faFilterGroupOf = (pos) => faStarterGroupFor(pos)?.[0] || "OTHER";
function faFilterOptions(positions) {
  const count = (g) => positions.filter((p) => faFilterGroupOf(p) === g).length;
  const other = count("OTHER");
  return [new Option(`All positions (${positions.length})`, ""), ...faStarterGroups.map(([g]) => new Option(`${g} (${count(g)})`, g)),
    ...(other ? [new Option(`Other / not set (${other})`, "OTHER")] : [])];
}
const faOrdinal = (n) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;
// The bidding team's projected starter he has to beat next season. In a multi-starter group (above): the Nth-best player
// in the group under contract (null if they have fewer than N, so he'd start). Otherwise: the depth chart starter at his
// slot, else the best at his exact position, else in his position group. { player, ovr, label } or null.
function faProjectedStarter(data, info, teamId) {
  const faYear = (info.season ?? faBidYear(data) - 1) + 1;
  const pos = String(info.pos || "").toUpperCase();
  const roster = (data.teams[teamId]?.roster || []).filter((p) => p.id !== info.player.id && isContractSeason(p, faYear) && !isPracticeSquad(seasonEntry(p, faYear)));
  const posOf = (p) => String(seasonEntry(p, faYear).position || p.position || "").toUpperCase();
  const ranked = (list) => { const o = currentOveralls(data, list.map((p) => p.id)); return list.filter((p) => o[p.id] !== null && o[p.id] !== undefined).map((p) => ({ player: p, ovr: o[p.id] })).sort((a, b) => b.ovr - a.ovr); };
  const group = faStarterGroupFor(pos);
  if (group) {
    const [name, count, list] = group;
    const top = ranked(roster.filter((p) => list.includes(posOf(p))));
    if (top.length < count) return null;
    return { ...top[count - 1], label: count === 1 ? `the top ${name}` : `the ${faOrdinal(count)}-best ${name}` };
  }
  const chart = (data.depthCharts?.[teamId]?.slots?.[pos] || []).map((id) => roster.find((p) => p.id === id)).find(Boolean);
  const same = roster.filter((p) => posOf(p) === pos);
  const best = ranked(chart ? [chart] : same.length ? same : roster.filter((p) => positionGroupFor(posOf(p)) === positionGroupFor(pos)))[0];
  return best ? { ...best, label: `the starting ${pos || "player"}` } : null;
}
// The veteran multipliers for one team: [{ id, label, pct, why }].
// The raw factors for one bidding team (before the age group's weights).
function faFactorInputs(data, info, teamId) {
  const lastYear = info.season ?? faBidYear(data) - 1;
  const faYear = lastYear + 1;
  const pos = String(info.pos || "").toUpperCase();
  const mine = currentOveralls(data, [info.player.id])[info.player.id] ?? null;
  const out = {};
  // Playing Time: the overall gap to the team's last starter in his group.
  const starter = faProjectedStarter(data, { ...info, season: lastYear }, teamId);
  const grp = faStarterGroupFor(pos);
  if (!starter) out.playing = { diff: null, why: grp ? `Fewer than ${grp[1]} ${grp[0]} under contract: he'd start` : `No ${pos || "player"} under contract: he'd start` };
  else if (mine === null) out.playing = { diff: 0, why: "His overall isn't known" };
  else {
    const diff = mine - starter.ovr;
    out.playing = { diff, why: `${diff > 0 ? "+" : ""}${diff} vs ${starter.player.name} (${starter.ovr}), ${starter.label}${diff > 0 ? ": he'd start" : diff < 0 ? ": he'd back up" : ""}` };
  }
  // Championship Contender (full scale −23% … +33%).
  const roster = (data.teams[teamId]?.roster || []).filter((p) => p.id !== info.player.id && isContractSeason(p, faYear) && !isPracticeSquad(seasonEntry(p, faYear)));
  const finish = faSeasonFinish(data, teamId, lastYear);
  const r = finish.record;
  const games = r.w + r.l + r.t;
  const pctWin = games ? (r.w + r.t / 2) / games : 0.5;
  let c = { champion: 0.2, superbowl: 0.15, conference: 0.1, divisional: 0.06, wildcard: 0.03, playoffs: 0.03 }[finish.stage];
  if (c === undefined) c = clampPct((pctWin - 0.5) * 0.3 - 0.05, -0.15, 0);
  const last = faTeamStrength(data, lastYear).byTeam[teamId];
  const next = faTeamStrength(data, faYear);
  const returning = last?.ids.length ? last.ids.filter((id) => roster.some((p) => p.id === id)).length / last.ids.length : null;
  const core = returning === null ? 0 : clampPct((returning - 0.7) * 0.1, -0.03, 0.03);
  const teamAvg = next.byTeam[teamId]?.avg;
  const level = teamAvg === null || teamAvg === undefined || next.league === null ? 0 : clampPct((teamAvg - next.league) * 0.01, -0.05, 0.05);
  out.contender = { pct: c + core + level, why: `${r.w}-${r.l}${r.t ? `-${r.t}` : ""}, ${faStageText[finish.stage]}${returning === null ? "" : `; ${Math.round(returning * 100)}% of last year's core returns`}${teamAvg ? `; team overall ${teamAvg.toFixed(1)}` : ""}` };
  // Head Coach Prestige: whoever runs the team now, their record the last 2 seasons (−1 … +1 of the cap).
  const coach = (data.members || []).find((m) => m.teamId === teamId && memberRoleList(m).includes("Coach"))?.name || currentTeamStaff(data, teamId)[0] || null;
  let w = 0, l = 0, t = 0, found = false;
  for (const season of [lastYear - 1, lastYear]) {
    for (const { id } of nflTeams) {
      const ran = coach ? teamStaffFor(data, id, season).some((n) => n.trim().toLowerCase() === coach.trim().toLowerCase()) : id === teamId;
      if (!ran) continue;
      const sr = seasonRecordFor(data, id, season);
      if (!sr) continue;
      w += sr.w; l += sr.l; t += sr.t; found = true;
    }
  }
  const cg = w + l + t;
  out.coach = { share: found && cg ? clampPct(((w + t / 2) / cg - 0.5) * 4, -1, 1) : 0,
    why: found && cg ? `${coach || "The team"}: ${w}-${l}${t ? `-${t}` : ""} the last 2 seasons` : `${coach || "The team"}: no record the last 2 seasons (neutral)` };
  // Scheme Fit (−1 … +1 of the cap): his position group's recipe (faSchemeRecipes) from last season and next season's starters.
  const fit = faSchemeFit(data, pos, teamId, lastYear);
  out.scheme = { share: fit.z === null ? 0 : clampPct(fit.z / 2, -1, 1), why: fit.why };
  // Team Trust: 100% → the full bonus, 80% → neutral, 60% or lower → the full penalty.
  const tr = teamTrust(data, teamId);
  out.trust = { share: clampPct((tr.trust - 80) / 20, -1, 1), why: `Trust ${tr.trust}%${tr.total ? ` (${tr.kept} kept, ${tr.broken} broken${tr.active ? `, ${tr.active} open` : ""})` : " (no promises yet)"}` };
  out.loyalty = { yes: !!info.teamId && info.teamId === teamId, why: info.teamId === teamId ? "He played for you last season" : info.teamId && info.teamId !== "FA" ? `He played for the ${info.teamId} last season` : "No team last season" };
  out.tax = { yes: noIncomeTaxTeams.has(teamId), why: noIncomeTaxTeams.has(teamId) ? "No state income tax" : "State income tax" };
  return out;
}
const faIsVeteran = (info) => (playerAge(info.player) ?? 0) >= faVeteranAge;
function faGrade(pct, [lo, hi]) {
  if (pct >= 0) {
    if (!hi) return "C";
    const r = pct / hi;
    return r >= 0.85 ? "A+" : r >= 0.65 ? "A" : r >= 0.45 ? "B+" : r >= 0.25 ? "B" : r >= 0.08 ? "C+" : "C";
  }
  const r = lo ? pct / -lo : -1;
  return r >= -0.08 ? "C" : r >= -0.3 ? "C-" : r >= -0.55 ? "D" : r >= -0.8 ? "D-" : "F";
}
// The priority multipliers for one bidding team, in his age group's order, each graded for that team:
// [{ id, label, short, pct, why, grade }].
function faMotivationFactors(data, info, teamId) {
  const prof = faPriorityProfiles[faIsVeteran(info) ? "veteran" : "young"];
  const x = faFactorInputs(data, info, teamId);
  const calc = {
    playing: () => [x.playing.diff === null ? prof.playing[1] : clampPct(x.playing.diff * prof.playing[0], -prof.playing[1], prof.playing[1]), [-prof.playing[1], prof.playing[1]]],
    contender: () => [x.contender.pct * prof.contender, [-0.23 * prof.contender, 0.33 * prof.contender]],
    coach: () => [x.coach.share * prof.coach, [-prof.coach, prof.coach]],
    scheme: () => [x.scheme.share * prof.scheme, [-prof.scheme, prof.scheme]],
    trust: () => [x.trust.share * prof.trust, [-prof.trust, prof.trust]],
    loyalty: () => [x.loyalty.yes ? prof.loyalty : 0, [0, prof.loyalty]],
    tax: () => [x.tax.yes ? prof.tax : 0, [0, prof.tax]]
  };
  return prof.order.map((id) => {
    const [raw, range] = calc[id]();
    const pct = Math.round(raw * 1000) / 1000;
    return { id, label: faFactorInfo[id][0], short: faFactorInfo[id][1], pct, why: x[id].why, grade: faGrade(pct, range) };
  });
}

// A bid's points: contract points (bonus + salary + length) × (1 + the motivation multipliers).
// { total, bonus, salary, length, contract, factor, factors: [...], veteran }.
function faBidPoints(data, info, teamId, offer, fair = faFairOffer(data, info), factors = null) {
  const years = Math.max(1, offer.years || 1);
  const ideal = fair?.years ?? 3;
  const fairTotal = Math.max(1, fair?.total ?? 1e6 * ideal);
  // Yearly pay counts, not the total: 25 points at his fair APY (more for more), so a long, cheap deal can't pile up
  // points. Signing bonus: 12 at the fair offer's bonus. Length: +10 at the length he wants, −4 a year off it.
  const fairApy = Math.max(1, fair?.apy ?? fairTotal / ideal);
  const fairBonus = Math.max(1, fair?.bonus ?? fairTotal * 0.45);
  const apy = (faBidSalaryTotal(offer) + (offer.bonus || 0)) / years;
  const salary = 25 * apy / fairApy;
  const bonus = 12 * (offer.bonus || 0) / fairBonus;
  const length = 10 - 4 * Math.abs(years - ideal);
  factors ||= faMotivationFactors(data, info, teamId);
  const contract = bonus + salary + length;
  // Promises: +2% each (up to 3), scaled by how much players trust the team.
  const promises = Array.isArray(offer.promises) ? offer.promises.filter((t) => !promiseTermsProblem(t)).slice(0, promiseMax) : [];
  const promisePct = Math.round(promises.length * promiseBidBonus * (teamTrust(data, teamId).trust / 100) * 1000) / 1000;
  const factor = 1 + factors.reduce((t, m) => t + m.pct, 0) + promisePct;
  const r1 = (v) => Math.round(v * 10) / 10;
  return { total: r1(contract * factor), bonus: r1(bonus), salary: r1(salary), apy: Math.round(apy), minApy: Math.round(fairApy * faMinApyShare), length, contract: r1(contract), factor: Math.round(factor * 1000) / 1000, factors, promisePct, veteran: faIsVeteran(info) };
}
// Base salary + roster bonuses over the whole deal (year-by-year offers), or salary × years (older bids).
const faBidSalaryTotal = (o) => (Array.isArray(o.yearsDetail) ? o.yearsDetail.reduce((t, y) => t + (y.baseSalary || 0) + (y.rosterBonus || 0), 0) : (o.salary || 0) * Math.max(1, o.years || 1));
const faBidCapHit = (bid) => bid.capHit ?? (bid.salary || 0) + Math.round((bid.bonus || 0) / Math.min(5, Math.max(1, bid.years || 1)));
// A bid as a contract for signFreeAgent / the salary sheet.
const faBidContract = (b, faYear) => Array.isArray(b.yearsDetail)
  ? { years: b.years, voidYears: b.voidYears || 0, signingBonus: b.bonus, startYear: faYear, totalValue: faBidSalaryTotal(b) + b.bonus, guaranteed: b.guaranteed ?? b.bonus, yearsDetail: b.yearsDetail.map(offerYearDetail) }
  : { years: b.years, totalValue: b.salary * b.years + b.bonus, signingBonus: b.bonus, guaranteed: b.bonus };
const activeFaBids = (data, faYear = faBidYear(data)) => (data.faBids || []).filter((b) => b.season === faYear && b.status === "active");
// A team's cap room for bidding: next league year's room minus the first-year cap hits of its other active bids.
function faBidCapRoom(data, teamId, faYear = faBidYear(data), exceptKey = null) {
  // Offseason accounting is Top 51: only the 51 largest cap hits count (plus dead money and void-year bonus).
  const room = seasonCapFigures(teamId, faYear, data).top51Remaining;
  if (room === null) return null;
  return room - activeFaBids(data, faYear).filter((b) => b.teamId === teamId && b.key !== exceptKey).reduce((t, b) => t + faBidCapHit(b), 0);
}
// Ranked active bids on one player (most points first; ties: the earlier bid).
const faBidsOn = (data, key, faYear = faBidYear(data)) => activeFaBids(data, faYear).filter((b) => b.key === key)
  .sort((a, b) => b.points - a.points || String(a.at).localeCompare(String(b.at)));
// A team bids on (or updates its bid on) a player. Returns { bid } or { error }.
function placeFaBid(data, teamId, key, offer, by = "", now = new Date()) {
  if (!faBiddingStatus(data, now).open) return { error: `Bidding opens on ${dateLongText(faBiddingStatus(data, now).opensOn)}.` };
  const faYear = faBidYear(data, now);
  const info = faBidPool(data, faYear).find((x) => x.key === key);
  if (!info) return { error: "He isn't in the bidding any more." };
  if (faLotteryFor(data, key, faYear)) return { error: `${info.player.name} has already been awarded.` };
  if (faBidClock(data, key, faYear, now)?.closed) return { error: `Bidding on ${info.player.name} has closed (${faBidQuietHours} hours without a new bid).` };
  // Offers come from the contract template (year by year: base salary, roster bonus, guaranteed salary, signing bonus,
  // void years) or, for older callers, as { years, salary, bonus }.
  const years = Number(offer.years);
  if (!isIntegerInRange(years, 1, faBidMaxYears)) return { error: `Contracts are 1 to ${faBidMaxYears} years.` };
  const detail = Array.isArray(offer.yearsDetail) ? offer.yearsDetail.map(offerYearDetail) : null;
  if (detail && (detail.length !== years || detail.some(badOfferYear))) return { error: "Fill in every year of the contract." };
  const bonus = Math.round(Number(offer.signingBonus ?? offer.bonus ?? 0));
  const salary = detail ? Math.round(detail.reduce((t, y) => t + y.baseSalary, 0) / years) : Math.round(Number(offer.salary));
  if (!Number.isFinite(salary) || salary <= 0) return { error: "Enter a base salary." };
  if (!Number.isFinite(bonus) || bonus < 0) return { error: "The signing bonus can't be negative." };
  const voidYears = detail ? Math.max(0, Math.min(4, Number(offer.voidYears) || 0)) : 0;
  const min = minimumSalaryFor(data, { name: info.player.name, experience: info.accrued ?? seasonEntry(info.player, faYear - 1).experience ?? info.player.experience }, faYear);
  const firstBase = detail ? detail[0].baseSalary : salary;
  if (!min.error && firstBase < min.amount) return { error: `His ${faYear} minimum base salary is ${formatCurrency(min.amount)}.` };
  const bid = { years, salary, bonus };
  if (Array.isArray(offer.promises) && offer.promises.length) {
    if (offer.promises.length > promiseMax) return { error: `Up to ${promiseMax} promises.` };
    const bad = offer.promises.map(promiseTermsProblem).find(Boolean);
    if (bad) return { error: `Promise: ${bad}` };
    bid.promises = offer.promises.map(cleanPromiseTerms);
  }
  if (detail) {
    const gtd = Math.round(Number(offer.guaranteed));
    Object.assign(bid, { voidYears, yearsDetail: detail, guaranteed: Number.isFinite(gtd) && gtd >= 0 ? gtd : bonus + detail.reduce((t, y) => t + y.guaranteedSalary, 0) });
    const first = contractSeasonBreakdown(faBidContract(bid, faYear), faYear)[0];
    bid.capHit = first ? first.baseSalary + (first.proratedBonus || 0) + (first.rosterBonus || 0) : salary;
  }
  const room = faBidCapRoom(data, teamId, faYear, key);
  if (room !== null && faBidCapHit(bid) > room) return { error: `That's a ${formatCurrency(faBidCapHit(bid))} cap hit in ${faYear}, but the ${teamId} have ${formatCurrency(Math.max(0, room))} of cap room left after their other bids.` };
  const scored = faBidPoints(data, { ...info, season: faYear - 1 }, teamId, bid);
  const fairNow = faFairOffer(data, { ...info, season: faYear - 1 });
  if (fairNow && scored.apy < scored.minApy) return { error: `${info.player.name} won't sign for less than ${formatCurrency(scored.minApy)} a year (75% of his fair offer). This bid averages ${formatCurrency(scored.apy)}.` };
  const points = scored.total;
  if (!Array.isArray(data.faBids)) data.faBids = [];
  const old = data.faBids.find((b) => b.season === faYear && b.key === key && b.teamId === teamId && b.status === "active");
  const test = faBidTestMode(data) ? { test: true } : {};
  if (old) { for (const k of ["voidYears", "yearsDetail", "guaranteed", "capHit", "promises"]) delete old[k]; Object.assign(old, bid, test, { points, at: now.toISOString() }); if (by) old.by = String(by).slice(0, 70); else delete old.by; }
  else data.faBids.push({ id: newRecordId("fa-bid"), season: faYear, key, playerName: info.player.name.slice(0, 70), teamId, ...bid, points, at: now.toISOString(), ...(by ? { by: String(by).slice(0, 70) } : {}), status: "active", ...test });
  if (data.faBids.length > 5500) data.faBids = data.faBids.filter((b) => b.status === "active" || b.status === "won").concat(data.faBids.filter((b) => b.status !== "active" && b.status !== "won").slice(-2000));
  return { bid: old || data.faBids[data.faBids.length - 1], updated: Boolean(old) };
}
function withdrawFaBid(data, teamId, key, faYear = faBidYear(data), now = new Date()) {
  const bid = (data.faBids || []).find((b) => b.season === faYear && b.key === key && b.teamId === teamId && b.status === "active");
  if (!bid) return { error: "No open bid to withdraw." };
  if (faBidClock(data, key, faYear, now)?.closed) return { error: "Bidding on him has closed, so bids can't be withdrawn." };
  bid.status = "withdrawn";
  return { bid };
}
// Commissioner: close bidding on players (keys; null = every player with a bid). The top bid whose team still has the
// cap room wins: he signs that contract (base salary each year, bonus prorated, bonus guaranteed). Needs the new league
// year started (players in the free agent pool). Returns { signed: [...], skipped: [{ name, reason }] }.
function awardFaBids(data, keys = null, faYear = faBidYear(data)) {
  const pool = new Map(faBidPool(data, faYear).map((x) => [x.key, x]));
  const want = keys ? new Set(keys) : new Set(activeFaBids(data, faYear).map((b) => b.key));
  const signed = [], skipped = [];
  for (const key of want) {
    const bids = faBidsOn(data, key, faYear);
    if (!bids.length) continue;
    const info = pool.get(key);
    if (!info?.entry) { skipped.push({ name: bids[0].playerName, reason: isLeagueYearStarted(data, faYear) ? "he isn't in the free agent pool" : `start the ${faYear} league year first (Admin), so he's in the free agent pool` }); continue; }
    let winner = null;
    for (const b of bids) {
      const room = faBidCapRoom(data, b.teamId, faYear, key);
      if (room === null || faBidCapHit(b) <= room) { winner = b; break; }
      b.status = "void"; b.note = "Not enough cap room when bidding closed.";
    }
    if (!winner) { skipped.push({ name: bids[0].playerName, reason: "no bidding team had the cap room left" }); continue; }
    const contract = faBidContract(winner, faYear);
    const tx = signFreeAgent(data, info.entry.id, winner.teamId, contract, localDateString(), ` (offseason bidding: ${winner.points} points, beat ${bids.filter((b) => b !== winner && b.status === "active").length} other bid${bids.length === 2 ? "" : "s"})`);
    if (!tx) { skipped.push({ name: winner.playerName, reason: "he couldn't be signed (no longer a free agent?)" }); continue; }
    winner.status = "won";
    for (const b of bids) if (b !== winner && b.status === "active") b.status = "lost";
    signed.push({ name: winner.playerName, teamId: winner.teamId, points: winner.points, contract });
  }
  return { signed, skipped };
}

// ---- Bidding clock, test runs and the lottery ----
// A player's bidding closes once he goes faBidQuietHours without a new or updated bid (or when the commissioner closes
// it). Then the top faLotteryTeams bids (teams that still have the cap room) get lottery balls in proportion to their
// points, faLotteryBalls in all, numbered 1…1000 in a shuffled order (seeded by the player and the close time, so the
// site and the Discord bot show the same numbers). An admin draws one number and that team signs him. With the lottery
// turned off (data.faBidSettings.lotteryOff, for the free-for-all once the big names are gone), the top bid wins.
// data.faBidSettings = { test?: true (a test run: bidding open now, nothing signs; bids are marked test), lotteryOff?,
//   closed?: { "season|key": ISO time closed by the commissioner } }
// data.faLotteries = [{ id, season, key, playerName, closedAt, at, by?, mode: "lottery" | "top", number?, teamId, bidId,
//   balls: [{ teamId, bidId, points, balls }], test? }]
const faBidQuietHours = 48;
const faLotteryBalls = 1000;
const faLotteryTeams = 5;
function validFaBidSettings(s) {
  if (s === undefined) return true;
  if (!s || typeof s !== "object" || Array.isArray(s)) return false;
  if (s.test !== undefined && typeof s.test !== "boolean") return false;
  if (s.lotteryOff !== undefined && typeof s.lotteryOff !== "boolean") return false;
  if (s.closed !== undefined) {
    if (!s.closed || typeof s.closed !== "object" || Array.isArray(s.closed) || Object.keys(s.closed).length > 3000) return false;
    if (!Object.entries(s.closed).every(([k, v]) => k.length <= 120 && typeof v === "string" && v.length <= 40)) return false;
  }
  return true;
}
function validFaLotteries(list) {
  if (list === undefined) return true;
  if (!Array.isArray(list) || list.length > 3000) return false;
  const team = (id) => nflTeams.some((t) => t.id === id);
  const ids = new Set();
  for (const l of list) {
    if (!l || typeof l.id !== "string" || !l.id || l.id.length > 80 || ids.has(l.id) || !isIntegerInRange(l.season, 2000, 2100) ||
        typeof l.key !== "string" || !l.key || l.key.length > 100 || typeof l.playerName !== "string" || l.playerName.length > 70 ||
        typeof l.closedAt !== "string" || l.closedAt.length > 40 || typeof l.at !== "string" || l.at.length > 40 ||
        (l.by !== undefined && (typeof l.by !== "string" || l.by.length > 70)) || !["lottery", "top"].includes(l.mode) ||
        (l.number !== undefined && !isIntegerInRange(l.number, 1, faLotteryBalls)) || !team(l.teamId) || typeof l.bidId !== "string" ||
        (l.test !== undefined && typeof l.test !== "boolean") || !Array.isArray(l.balls) || l.balls.length > faLotteryTeams ||
        !l.balls.every((b) => b && team(b.teamId) && typeof b.bidId === "string" && typeof b.points === "number" && Number.isFinite(b.points) && isIntegerInRange(b.balls, 0, faLotteryBalls))) return false;
    ids.add(l.id);
  }
  return true;
}
const faBidSettings = (data) => data.faBidSettings || {};
const faBidTestMode = (data) => faBidSettings(data).test === true;
const faLotteryOn = (data) => faBidSettings(data).lotteryOff !== true;
const faLotteryFor = (data, key, faYear = faBidYear(data)) => (data.faLotteries || []).find((l) => l.season === faYear && l.key === key) || null;
// When his bidding closes: { lastAt, closesAt (ISO), closed, forced } or null (no open bids, or already decided).
function faBidClock(data, key, faYear = faBidYear(data), now = new Date()) {
  if (faLotteryFor(data, key, faYear)) return null;
  const mine = (data.faBids || []).filter((b) => b.season === faYear && b.key === key);
  if (!mine.some((b) => b.status === "active")) return null;
  const lastAt = mine.map((b) => b.at).sort().at(-1);
  const forced = faBidSettings(data).closed?.[`${faYear}|${key}`] || null;
  const closesAt = forced || new Date(Date.parse(lastAt) + faBidQuietHours * 3600000).toISOString();
  return { lastAt, closesAt, closed: now.getTime() >= Date.parse(closesAt), forced: Boolean(forced) };
}
// Players whose bidding has closed and who are waiting for the lottery (or the top-bid award).
function faClosedKeys(data, faYear = faBidYear(data), now = new Date()) {
  return [...new Set(activeFaBids(data, faYear).map((b) => b.key))].filter((key) => faBidClock(data, key, faYear, now)?.closed);
}
// The commissioner closes a player's bidding now.
function closeFaBidding(data, key, faYear = faBidYear(data), now = new Date()) {
  data.faBidSettings = { ...faBidSettings(data), closed: { ...(faBidSettings(data).closed || {}), [`${faYear}|${key}`]: now.toISOString() } };
}
// A small seeded random number generator (the shuffle has to come out the same everywhere).
function faSeededRandom(text) {
  let h = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i += 1) { h = Math.imul(h ^ text.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// The lottery for a closed player: the top bids (teams with the cap room), each team's balls (1000 in all, by points,
// at least 1 each) and its numbers. { closesAt, entries: [{ bid, teamId, points, balls, pct, numbers: [sorted] }] }.
function faLotteryDraw(data, key, faYear = faBidYear(data), now = new Date()) {
  const clock = faBidClock(data, key, faYear, now);
  const bids = faBidsOn(data, key, faYear);
  const eligible = [];
  for (const b of bids) {
    const room = faBidCapRoom(data, b.teamId, faYear, key);
    if (room === null || faBidCapHit(b) <= room) eligible.push(b);
    if (eligible.length >= faLotteryTeams) break;
  }
  if (!eligible.length) return { closesAt: clock?.closesAt || null, entries: [] };
  const weights = eligible.map((b) => Math.max(0.1, b.points));
  const sum = weights.reduce((t, w) => t + w, 0);
  const spare = faLotteryBalls - eligible.length; // everyone gets 1, the rest by points
  const raw = weights.map((w) => (w / sum) * spare);
  const balls = raw.map((r) => 1 + Math.floor(r));
  let left = faLotteryBalls - balls.reduce((t, n) => t + n, 0);
  raw.map((r, i) => [r - Math.floor(r), i]).sort((x, y) => y[0] - x[0]).forEach(([, i]) => { if (left > 0) { balls[i] += 1; left -= 1; } });
  const nums = faLotteryNumbers(faYear, key, clock?.closesAt || "", balls);
  const entries = eligible.map((b, i) => ({ bid: b, teamId: b.teamId, points: b.points, balls: balls[i], pct: Math.round((balls[i] / faLotteryBalls) * 1000) / 10, numbers: nums[i] }));
  return { closesAt: clock?.closesAt || null, entries };
}
// The shuffled numbers for each team, in the order of the balls list ([[sorted numbers], ...]).
function faLotteryNumbers(faYear, key, closesAt, balls) {
  const numbers = Array.from({ length: faLotteryBalls }, (_, i) => i + 1);
  const rand = faSeededRandom(`${faYear}|${key}|${closesAt}`);
  for (let i = numbers.length - 1; i > 0; i -= 1) { const j = Math.floor(rand() * (i + 1)); [numbers[i], numbers[j]] = [numbers[j], numbers[i]]; }
  let at = 0;
  return balls.map((n) => { const mine = numbers.slice(at, at + n).sort((x, y) => x - y); at += n; return mine; });
}
// A finished lottery's numbers by team ({ teamId: [numbers] }), for replaying the drawing.
const faLotteryRecordNumbers = (l) => { const nums = faLotteryNumbers(l.season, l.key, l.closedAt, l.balls.map((b) => b.balls)); return Object.fromEntries(l.balls.map((b, i) => [b.teamId, nums[i]])); };
// Sign a winning bid (or, in a test run, only mark it won). Returns { name, teamId, points, contract, test } or { error }.
function faSignWinner(data, key, winner, faYear, extra = "") {
  const bids = faBidsOn(data, key, faYear);
  if (!winner.test) {
    const info = faBidPool(data, faYear).find((x) => x.key === key);
    if (!info?.entry) return { error: isLeagueYearStarted(data, faYear) ? `${winner.playerName} isn't in the free agent pool.` : `Start the ${faYear} league year first (Admin), so ${winner.playerName} is in the free agent pool.` };
    const contract = faBidContract(winner, faYear);
    const tx = signFreeAgent(data, info.entry.id, winner.teamId, contract, localDateString(), ` (offseason bidding: ${winner.points} points${extra})`);
    if (!tx) return { error: `${winner.playerName} couldn't be signed (no longer a free agent?).` };
    addBidPromises(data, winner, faYear);
  }
  winner.status = "won";
  for (const b of bids) if (b !== winner && b.status === "active") b.status = "lost";
  return { name: winner.playerName, teamId: winner.teamId, points: winner.points, test: Boolean(winner.test),
    contract: { years: winner.years, totalValue: faBidSalaryTotal(winner) + winner.bonus, signingBonus: winner.bonus } };
}
// An admin runs the lottery for a closed player (or, with the lottery off, awards the top bid). rand() → [0, 1).
// Returns { lottery, signed } or { error }.
function runFaLottery(data, key, by = "", faYear = faBidYear(data), now = new Date(), rand = null) {
  const clock = faBidClock(data, key, faYear, now);
  if (!clock) return { error: faLotteryFor(data, key, faYear) ? "He has already been awarded." : "No open bids on him." };
  if (!clock.closed) return { error: `His bidding is still open (it closes ${new Date(clock.closesAt).toLocaleString()}).` };
  const draw = faLotteryDraw(data, key, faYear, now);
  if (!draw.entries.length) return { error: "None of the top bidders has the cap room for his bid any more." };
  const lotteryMode = faLotteryOn(data);
  let number, pick;
  if (lotteryMode) {
    const r = rand ? rand() : (() => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 4294967296; })();
    number = 1 + Math.floor(r * faLotteryBalls);
    pick = draw.entries.find((x) => x.numbers.includes(number));
  } else pick = draw.entries[0];
  const others = draw.entries.length - 1;
  const signed = faSignWinner(data, key, pick.bid, faYear, lotteryMode ? `, won the lottery with number ${number} of ${faLotteryBalls} (${pick.balls} balls)` : others ? `, the top bid` : "");
  if (signed.error) return signed;
  const lottery = { id: newRecordId("fa-lottery"), season: faYear, key, playerName: pick.bid.playerName, closedAt: clock.closesAt, at: now.toISOString(),
    ...(by ? { by: String(by).slice(0, 70) } : {}), mode: lotteryMode ? "lottery" : "top", ...(lotteryMode ? { number } : {}), teamId: pick.teamId, bidId: pick.bid.id,
    balls: draw.entries.map((x) => ({ teamId: x.teamId, bidId: x.bid.id, points: x.points, balls: x.balls })), ...(pick.bid.test ? { test: true } : {}) };
  if (!Array.isArray(data.faLotteries)) data.faLotteries = [];
  data.faLotteries.push(lottery);
  return { lottery, signed };
}
// End a test run: test bids, test lotteries and commissioner closes go; bidding goes back to its real dates.
function clearFaBidTest(data) {
  const before = (data.faBids || []).length;
  const testKeys = new Set((data.faBids || []).filter((b) => b.test).map((b) => `${b.season}|${b.key}`));
  data.faBids = (data.faBids || []).filter((b) => !b.test);
  data.faLotteries = (data.faLotteries || []).filter((l) => !l.test);
  const s = { ...faBidSettings(data) };
  delete s.test;
  if (s.closed) { s.closed = Object.fromEntries(Object.entries(s.closed).filter(([k]) => !testKeys.has(k))); if (!Object.keys(s.closed).length) delete s.closed; }
  data.faBidSettings = s;
  return before - data.faBids.length;
}

// ---- Contract promises and team trust (League History › Promise Tracker) ----
// A team can attach up to 3 promises to a free agent bid. When the player signs, they become data.promises records
// for his first contract season. Each one is checked against that season automatically (the commissioner can set it
// by hand, and must for "custom"). A broken promise costs the team trust; a kept one wins a little back.
// Trust starts at 100% and is a priority for free agents (faPriorityProfiles: "trust"), and promises themselves add a
// little to a bid's points (more from a team players trust).
// data.promises = [{ id, season, teamId, playerName, playerId?, type, target?, round?, stat?, text?, createdAt, by?,
//   source: "bid" | "manual", bidId?, status?: "kept" | "broken" | "void" (set by the commissioner), note?, setBy?, setAt? }]
const promiseMax = 3;
const promiseTrustStart = 100;
const promiseBrokenCost = 10;
const promiseKeptGain = 2;
const promiseBidBonus = 0.02; // each promise on a bid: +2% points, times the team's trust
const promiseTypes = {
  wins: { label: "Win games", needs: "target" },
  round: { label: "Reach a playoff round", needs: "round" },
  games: { label: "Play in games", needs: "target" },
  milestone: { label: "Reach a stat milestone", needs: "stat" },
  noBetter: { label: "Won't bring in a better player at his position" },
  custom: { label: "Custom promise", needs: "text" }
};
const promiseRounds = { playoffs: [1, "make the playoffs"], divisional: [2, "reach the divisional round"], conference: [3, "reach the conference championship"],
  superbowl: [4, "reach the Super Bowl"], champion: [5, "win the Super Bowl"] };
const promiseStats = { passYds: "passing yards", passTd: "passing TDs", rushYds: "rushing yards", rushTd: "rushing TDs", rec: "catches", recYds: "receiving yards",
  recTd: "receiving TDs", sacks: "sacks", defInt: "interceptions", tackles: "tackles" };
// One promise's terms, as on a bid: { type, target?, round?, stat?, text? } → error text or "".
function promiseTermsProblem(t) {
  if (!t || !promiseTypes[t.type]) return "Pick a promise.";
  const need = promiseTypes[t.type].needs;
  if ((need === "target" || need === "stat") && !isIntegerInRange(t.target, 1, need === "stat" ? 9999 : 22)) return t.type === "wins" ? "Wins: 1 to 22." : t.type === "games" ? "Games: 1 to 22." : "Enter the milestone number.";
  if (need === "stat" && !promiseStats[t.stat]) return "Pick a stat.";
  if (need === "round" && !promiseRounds[t.round]) return "Pick a playoff round.";
  if (need === "text" && (typeof t.text !== "string" || !t.text.trim() || t.text.length > 160)) return "Write the promise (up to 160 characters).";
  return "";
}
const cleanPromiseTerms = (t) => ({ type: t.type, ...(t.target !== undefined && t.target !== null && t.target !== "" ? { target: Number(t.target) } : {}),
  ...(t.round ? { round: t.round } : {}), ...(t.stat ? { stat: t.stat } : {}), ...(t.text ? { text: String(t.text).trim().slice(0, 160) } : {}) });
const validPromiseTermsList = (list) => list === undefined || (Array.isArray(list) && list.length <= promiseMax && list.every((t) => !promiseTermsProblem(t)));
function validPromises(list) {
  if (list === undefined) return true;
  if (!Array.isArray(list) || list.length > 3000) return false;
  const ids = new Set();
  return list.every((p) => {
    const ok = p && typeof p.id === "string" && p.id.length <= 80 && !ids.has(p.id) && isIntegerInRange(p.season, 2000, 2100) && nflTeams.some((t) => t.id === p.teamId) &&
      typeof p.playerName === "string" && p.playerName.length <= 70 && (p.playerId === undefined || (typeof p.playerId === "string" && p.playerId.length <= 80)) &&
      !promiseTermsProblem(p) && typeof p.createdAt === "string" && p.createdAt.length <= 40 && ["bid", "manual"].includes(p.source) &&
      (p.bidId === undefined || typeof p.bidId === "string") && (p.by === undefined || (typeof p.by === "string" && p.by.length <= 70)) &&
      (p.status === undefined || ["kept", "broken", "void"].includes(p.status)) && (p.note === undefined || (typeof p.note === "string" && p.note.length <= 200)) &&
      (p.setBy === undefined || (typeof p.setBy === "string" && p.setBy.length <= 70)) && (p.setAt === undefined || (typeof p.setAt === "string" && p.setAt.length <= 40));
    ids.add(p?.id);
    return ok;
  });
}
// "Win 10 games", "Reach the Super Bowl", "1,000 rushing yards"…
function promiseText(p) {
  if (p.type === "wins") return `Win ${p.target}+ games`;
  if (p.type === "round") return promiseRounds[p.round]?.[1].replace(/^./, (c) => c.toUpperCase()) || "Playoffs";
  if (p.type === "games") return `Play in ${p.target}+ games`;
  if (p.type === "milestone") return `${Number(p.target).toLocaleString("en-US")}+ ${promiseStats[p.stat] || p.stat}`;
  if (p.type === "noBetter") return "No better player brought in at his position";
  return p.text || "Custom promise";
}
// How far a team got in the playoffs (0 missed … 5 won the Super Bowl) and whether it's still alive.
function promisePlayoffLevel(data, teamId, season) {
  let games = [];
  try { games = archivedGames(data); } catch { games = []; }
  if ((data.championships || []).some((c) => c.season === season && c.champion === teamId)) return { level: 5, alive: false };
  const po = games.filter((g) => g.season === season && g.week > 18 && (g.away === teamId || g.home === teamId)).sort((a, b) => a.week - b.week);
  const last = po.at(-1);
  if (last) {
    const won = (last.away === teamId ? last.awayScore : last.homeScore) > (last.away === teamId ? last.homeScore : last.awayScore);
    const base = { 19: 1, 20: 2, 21: 3, 22: 4 }[last.week] || 1;
    return { level: base + (won ? 1 : 0), alive: won && last.week < 22 };
  }
  const inField = leaguePlayoffTeams(data, season, games).has(teamId);
  return { level: inField ? 1 : 0, alive: inField || !regularSeasonOver(data, season) };
}
// His season so far for this team: { games, totals: { passYds, ... } } from the box scores (regular season + playoffs).
function promisePlayerSeason(data, p) {
  return faCached(data, `promise-stats-${p.season}-${p.teamId}-${normalizePlayerName(p.playerName)}`, () => {
    const key = normalizePlayerName(p.playerName);
    const totals = {};
    let games = 0;
    for (const g of allCountedGames(data)) {
      if (boxSeason(data, g).season !== p.season || !g.teams?.some((t) => t.team === p.teamId)) continue;
      let perf = [];
      try { perf = potwGamePerformers(g); } catch { perf = []; }
      const me = perf.find((x) => x.team === p.teamId && normalizePlayerName(x.name) === key);
      if (!me) continue;
      if (Number(g.week) <= regularSeasonWeeks) games += 1;
      for (const k of Object.keys(promiseStats)) totals[k] = (totals[k] || 0) + (Number(me.values[k]) || 0);
    }
    return { games, totals };
  });
}
// Where a promise stands: { status: "active" | "kept" | "broken" | "void" | "review", progress, auto }.
// "review" = the season's over but only the commissioner can decide (custom promises).
function promiseStatus(data, p) {
  if (p.status) return { status: p.status, progress: p.note || "Set by the commissioner", auto: false };
  const over = regularSeasonOver(data, p.season);
  const done = Boolean(crownedSeasons(data)[p.season]);
  const roster = data.teams?.[p.teamId]?.roster || [];
  const mine = roster.find((x) => (p.playerId && x.id === p.playerId) || normalizePlayerName(x.name) === normalizePlayerName(p.playerName));
  const onTeam = mine && isPlayerOnSeason(mine, p.season);
  if (!onTeam && p.season <= currentLeagueYear()) return { status: "broken", progress: `${p.playerName} is no longer on the ${teamName(p.teamId)}`, auto: true };
  if (p.type === "wins") {
    const r = seasonRecordFor(data, p.teamId, p.season) || { w: 0, l: 0, t: 0 };
    if (r.w >= p.target) return { status: "kept", progress: `${r.w}-${r.l}${r.t ? `-${r.t}` : ""}: ${p.target} wins reached`, auto: true };
    return { status: over ? "broken" : "active", progress: `${r.w} of ${p.target} wins (${r.w}-${r.l}${r.t ? `-${r.t}` : ""})`, auto: true };
  }
  if (p.type === "round") {
    const want = promiseRounds[p.round][0];
    const pl = promisePlayoffLevel(data, p.teamId, p.season);
    const names = ["missed the playoffs", "made the playoffs", "reached the divisional round", "reached the conference championship", "reached the Super Bowl", "won the Super Bowl"];
    if (pl.level >= want) return { status: "kept", progress: `${teamName(p.teamId).split(" ").pop()} ${names[pl.level]}`, auto: true };
    return { status: pl.alive ? "active" : "broken", progress: pl.alive ? (pl.level ? `Still alive (${names[pl.level]})` : "Season in progress") : `Season over: ${names[pl.level]}`, auto: true };
  }
  if (p.type === "games" || p.type === "milestone") {
    const s = promisePlayerSeason(data, p);
    const have = p.type === "games" ? s.games : s.totals[p.stat] || 0;
    const what = p.type === "games" ? "games" : promiseStats[p.stat];
    const txt = `${Number(have).toLocaleString("en-US")} of ${Number(p.target).toLocaleString("en-US")} ${what}`;
    if (have >= p.target) return { status: "kept", progress: txt, auto: true };
    return { status: (p.type === "games" ? over : done || over) ? "broken" : "active", progress: txt, auto: true, pct: Math.min(1, have / p.target) };
  }
  if (p.type === "noBetter") {
    // Broken when the team adds a player in his position group with a higher overall after the promise.
    const group = faStarterGroupFor(String(mine ? seasonEntry(mine, p.season).position || mine.position : ""));
    if (group && mine) {
      const after = Date.parse(p.createdAt) || 0;
      const added = new Set((data.transactions || []).filter((t) => Date.parse(t.date || t.at || "") >= after - 864e5 && (t.teams || []).includes(p.teamId) && /sign|trade|claim/i.test(t.type || ""))
        .map((t) => normalizePlayerName(t.player || "")).filter(Boolean));
      const o = currentOveralls(data, roster.map((x) => x.id));
      const me = o[mine.id] ?? -1;
      const better = roster.find((x) => x.id !== mine.id && added.has(normalizePlayerName(x.name)) && isPlayerOnSeason(x, p.season) &&
        group[2].includes(String(seasonEntry(x, p.season).position || x.position || "").toUpperCase()) && (o[x.id] ?? -1) > me);
      if (better) return { status: "broken", progress: `Brought in ${better.name} (${o[better.id]} OVR) at ${group[0]}`, auto: true };
    }
    return { status: done ? "kept" : "active", progress: done ? "Season over: nobody better brought in" : "So far, so good", auto: true };
  }
  return { status: over ? "review" : "active", progress: over ? "Season over: waiting for the commissioner" : "In progress (the commissioner decides)", auto: false };
}
// A team's trust: 100% less 10 for each broken promise, plus 2 for each kept one (never above 100), in order.
function teamTrust(data, teamId) {
  return faCached(data, `trust-${teamId}`, () => {
    let trust = promiseTrustStart, kept = 0, broken = 0, active = 0;
    const list = (data.promises || []).filter((p) => p.teamId === teamId).sort((a, b) => a.season - b.season || String(a.createdAt).localeCompare(String(b.createdAt)));
    for (const p of list) {
      const s = promiseStatus(data, p).status;
      if (s === "broken") { trust = Math.max(0, trust - promiseBrokenCost); broken += 1; }
      else if (s === "kept") { trust = Math.min(100, trust + promiseKeptGain); kept += 1; }
      else if (s === "active" || s === "review") active += 1;
    }
    return { trust, kept, broken, active, total: list.length };
  });
}
// Turn a winning bid's promises into promise records.
function addBidPromises(data, bid, season, now = new Date()) {
  if (!Array.isArray(bid.promises) || !bid.promises.length) return 0;
  if (!Array.isArray(data.promises)) data.promises = [];
  const info = faBidPool(data, season).find((x) => x.key === bid.key);
  for (const t of bid.promises) data.promises.push({ id: newRecordId("promise"), season, teamId: bid.teamId, playerName: bid.playerName,
    ...(info?.player?.id ? { playerId: info.player.id } : {}), ...cleanPromiseTerms(t), createdAt: now.toISOString(), ...(bid.by ? { by: bid.by } : {}), source: "bid", bidId: bid.id });
  return bid.promises.length;
}

// ---- Activity checks ----
// The commissioner starts one on the Admin page; every team's Owner confirms they're active before the deadline (a
// banner on every page, plus a Discord alert in the team's channel). data.activityChecks = [{ id, startedAt, startedBy?,
// deadline, message?, closedAt?, responses: { [teamId]: { name, at, byAdmin? } } }], newest last.
function validActivityChecks(list) {
  if (list === undefined) return true;
  if (!Array.isArray(list) || list.length > 100) return false;
  const ids = new Set();
  const str = (v, n) => typeof v === "string" && v.length <= n;
  for (const c of list) {
    if (!c || !str(c.id, 60) || !c.id || ids.has(c.id) || !str(c.startedAt, 40) || !str(c.deadline, 40) ||
        (c.startedBy !== undefined && !str(c.startedBy, 70)) || (c.message !== undefined && !str(c.message, 300)) ||
        (c.closedAt !== undefined && !str(c.closedAt, 40)) || !c.responses || typeof c.responses !== "object" || Array.isArray(c.responses)) return false;
    for (const [team, r] of Object.entries(c.responses)) {
      if (!nflTeams.some(({ id }) => id === team) || !r || !str(r.name, 70) || !str(r.at, 40) || (r.byAdmin !== undefined && typeof r.byAdmin !== "boolean")) return false;
    }
    ids.add(c.id);
  }
  return true;
}
// The check that's running (not closed; past its deadline it still shows as overdue until the commissioner closes it).
const openActivityCheck = (data) => (data?.activityChecks || []).filter((c) => !c.closedAt).at(-1) || null;
const activityCheckOverdue = (check, now = Date.now()) => Boolean(check && !check.closedAt && Date.parse(check.deadline) < now);
// Each team's Owners from the Members list (role or extra roles "Owner").
function teamOwners(data, teamId) {
  return (data?.members || []).filter((m) => m.teamId === teamId &&
    [m.role, ...(Array.isArray(m.roles) ? m.roles : [])].some((r) => /^owner$/i.test(String(r || "").trim()))).map((m) => m.name);
}
function startActivityCheck(data, { hours, message, by }) {
  data.activityChecks = (data.activityChecks || []).map((c) => (c.closedAt ? c : { ...c, closedAt: new Date().toISOString() }));
  const now = Date.now();
  const check = { id: newRecordId("act"), startedAt: new Date(now).toISOString(), deadline: new Date(now + hours * 36e5).toISOString(), responses: {} };
  const text = String(message || "").trim().slice(0, 300);
  if (text) check.message = text;
  if (by) check.startedBy = String(by).slice(0, 70);
  data.activityChecks.push(check);
  if (data.activityChecks.length > 100) data.activityChecks = data.activityChecks.slice(-100);
  return check;
}
function respondActivityCheck(data, checkId, teamId, name, byAdmin = false) {
  const check = (data.activityChecks || []).find((c) => c.id === checkId);
  if (!check || check.closedAt || !nflTeams.some(({ id }) => id === teamId)) return false;
  check.responses[teamId] = { name: String(name || "Owner").slice(0, 70), at: new Date().toISOString(), ...(byAdmin ? { byAdmin: true } : {}) };
  return true;
}
const activityDeadlineText = (iso) => new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

// The banner on every page for an Owner whose team hasn't confirmed yet.
function renderActivityBanner() {
  document.querySelector("#activity-banner")?.remove();
  if (typeof siteMe !== "function" || !siteHosted()) return;
  const me = siteMe();
  const team = String(me.teamId || "").toUpperCase();
  if (!team || me.access !== "member" || !siteRoleIs(/^owner$/i)) return;
  let data;
  try { data = readStoredOffice(); } catch { return; }
  const check = openActivityCheck(data);
  if (!check || check.responses[team]) return;
  const bar = document.createElement("div");
  bar.id = "activity-banner";
  bar.className = `activity-banner${activityCheckOverdue(check) ? " is-overdue" : ""}`;
  bar.setAttribute("role", "alert");
  const text = document.createElement("div");
  const title = document.createElement("strong");
  title.textContent = activityCheckOverdue(check) ? "Activity check overdue" : "Activity check";
  const body = document.createElement("span");
  body.textContent = `Confirm the ${teamName(team)} are still active by ${activityDeadlineText(check.deadline)}.${check.message ? ` ${check.message}` : ""}`;
  text.append(title, body);
  const button = document.createElement(siteMayEditPage() ? "button" : "a");
  button.className = "activity-banner-button";
  if (button.tagName === "A") { button.href = "index.html#activity"; button.textContent = "Confirm on the home page →"; }
  else {
    button.type = "button";
    button.textContent = "I'm active ✓";
    button.addEventListener("click", () => {
      const fresh = readStoredOffice();
      if (!fresh || !respondActivityCheck(fresh, check.id, team, me.name || "Owner")) return;
      writeStoredOffice(fresh);
      bar.classList.add("is-done");
      bar.replaceChildren(Object.assign(document.createElement("strong"), { textContent: `Thanks, ${me.name || "Owner"}. The ${teamName(team)} are confirmed active.` }));
      setTimeout(() => bar.remove(), 4000);
    });
  }
  bar.append(text, button);
  (document.querySelector("main") || document.body).prepend(bar);
}
if (typeof document !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", renderActivityBanner);
  else setTimeout(renderActivityBanner, 0);
  window.addEventListener("storage", (event) => { if (event.key === officeStorageKey) renderActivityBanner(); });
}

const pendingPositionRequests = (data) => (data.positionRequests || []).filter((r) => r.status === "pending");
// The positions a request can ask for: the ones on the league's rosters, in depth-chart order.
function positionRequestChoices(data) {
  const used = new Set();
  for (const { id } of nflTeams) for (const p of data.teams?.[id]?.roster || []) for (const e of Object.values(p.seasons || {})) if (e?.position) used.add(String(e.position).toUpperCase());
  const list = positionRequestOrder.filter((p) => used.has(p));
  const rest = [...used].filter((p) => !positionRequestOrder.includes(p) && /^[A-Z0-9]{1,6}$/.test(p)).sort();
  return list.length ? [...list, ...rest] : ["QB", "HB", "FB", "WR", "TE", "LT", "LG", "C", "RG", "RT", "LEDG", "REDG", "DT", "SAM", "MIKE", "WILL", "CB", "FS", "SS", "K", "P", "LS"];
}
// A team's request; a newer one for the same player replaces his open one. Returns the request.
function submitPositionRequest(data, teamId, player, to, note = "") {
  if (!Array.isArray(data.positionRequests)) data.positionRequests = [];
  const now = new Date().toISOString();
  for (const r of pendingPositionRequests(data)) if (r.teamId === teamId && r.playerId === player.id) Object.assign(r, { status: "withdrawn", decidedAt: now, decisionNote: "Replaced by a newer request" });
  if (data.positionRequests.length >= 3000) data.positionRequests = data.positionRequests.filter((r) => r.status === "pending").concat(data.positionRequests.filter((r) => r.status !== "pending").slice(-2000));
  const request = { id: newRecordId("pos"), teamId, playerId: player.id, playerName: String(player.name).slice(0, 70),
    from: String(playerDisplayPosition(player) || "").toUpperCase().slice(0, 12), to: String(to).toUpperCase().slice(0, 12), status: "pending", createdAt: now };
  const text = String(note || "").trim().slice(0, 300);
  if (text) request.note = text;
  data.positionRequests.push(request);
  return request;
}
// His position from this season on (every season sheet he has from now, or his latest one).
function applyPositionChange(data, request) {
  const found = findPlayerById(data, request.playerId, { waivers: false });
  if (!found?.player?.seasons) return false;
  const year = currentLeagueYear();
  const years = Object.keys(found.player.seasons).map(Number).filter((y) => y >= year);
  const latest = Math.max(...Object.keys(found.player.seasons).map(Number));
  const targets = years.length ? years : Number.isFinite(latest) ? [latest] : [];
  for (const y of targets) if (found.player.seasons[y]) found.player.seasons[y].position = request.to;
  return targets.length > 0;
}
// Approve (changes his position) or decline a waiting request. Returns the request, or null.
function decidePositionRequest(data, id, approve, note = "") {
  const request = (data.positionRequests || []).find((r) => r.id === id && r.status === "pending");
  if (!request) return null;
  if (approve && !applyPositionChange(data, request)) return null;
  request.status = approve ? "approved" : "declined";
  request.decidedAt = new Date().toISOString();
  const text = String(note || "").trim().slice(0, 300);
  if (text) request.decisionNote = text; else delete request.decisionNote;
  return request;
}
const pendingRestructures = (data) => (data.restructureRequests || []).filter((r) => r.status === "pending");

// Adds a team's restructure request; a newer one for the same player replaces its open one. Returns { request, replaced }.
function submitRestructure(data, teamId, player, plan, terms, notes = "") {
  if (!Array.isArray(data.restructureRequests)) data.restructureRequests = [];
  const now = new Date().toISOString();
  const replaced = pendingRestructures(data).find((r) => r.teamId === teamId && r.playerId === player.id) || null;
  if (replaced) Object.assign(replaced, { status: "withdrawn", decidedAt: now, decisionNote: "Replaced by a newer request" });
  if (data.restructureRequests.length >= 3000) data.restructureRequests = data.restructureRequests.filter((r) => r.status === "pending").concat(data.restructureRequests.filter((r) => r.status !== "pending").slice(-2000));
  const request = { id: newRecordId("restructure"), teamId, playerId: player.id, playerName: player.name.slice(0, 70), year: plan.year,
    newBase: terms.newBase, newRoster: terms.newRoster, addVoid: plan.addVoid, amount: plan.amount, capSavings: plan.capSavings, spread: plan.spread,
    status: "pending", createdAt: now };
  if (plan.position) request.position = String(plan.position).slice(0, 8);
  if (notes.trim()) request.notes = notes.trim().slice(0, 300);
  data.restructureRequests.push(request);
  return { request, replaced };
}
function undoRestructure(data, { request, replaced }) {
  data.restructureRequests = data.restructureRequests.filter((r) => r !== request);
  if (replaced) { replaced.status = "pending"; delete replaced.decidedAt; delete replaced.decisionNote; }
}
const restructureSummary = (r) => `${formatCurrency(r.amount)} of ${r.year} salary to signing bonus over ${r.spread} season${r.spread === 1 ? "" : "s"}${r.addVoid ? ` (+${r.addVoid} void)` : ""} · ${formatCurrency(r.capSavings)} cap space`;

// ---- Contract extensions (team sheet › Extend, Admin › Extension Offers) ----
// Players in the final year of their deal can be offered an extension that starts next season.
// data.extensionOffers = [{ id, teamId, playerId, playerName, position?, years, voidYears, signingBonus, totalValue, guaranteed,
//   yearsDetail, startYear, status: "pending" | "approved" | "declined" | "withdrawn", createdAt, decidedAt?, decisionNote?, notes? }]
function validExtensionOffers(list) {
  if (list === undefined) return true;
  if (!Array.isArray(list) || list.length > 3000) return false;
  const ids = new Set();
  for (const o of list) {
    if (!o || typeof o.id !== "string" || !o.id || ids.has(o.id) || !nflTeams.some(({ id }) => id === o.teamId) ||
        typeof o.playerId !== "string" || typeof o.playerName !== "string" || !o.playerName || o.playerName.length > 70 ||
        !isIntegerInRange(o.years, 1, 10) || !isIntegerInRange(o.voidYears || 0, 0, 4) || !seasons.includes(o.startYear) ||
        ["signingBonus", "totalValue", "guaranteed"].some((k) => !isIntegerInRange(o[k] || 0, 0, 999999999)) ||
        !Array.isArray(o.yearsDetail) || o.yearsDetail.length !== o.years + (o.includesCurrent ? 1 : 0) ||
        (o.currentProrated !== undefined && !isIntegerInRange(o.currentProrated, 0, 999999999)) ||
        o.yearsDetail.some(badOfferYear) ||
        !restructureStatuses.includes(o.status) || typeof o.createdAt !== "string" ||
        ["decisionNote", "notes", "position"].some((k) => o[k] !== undefined && (typeof o[k] !== "string" || o[k].length > 300)) ||
        (o.adminComment !== undefined && (typeof o.adminComment !== "string" || o.adminComment.length > 1000)) ||
        (o.returned !== undefined && typeof o.returned !== "boolean")) return false;
    ids.add(o.id);
  }
  return true;
}
// "Decline with Comments": the commissioner declines with a comment and the offer goes back to the team to edit
// (returned: true until the team sends a new offer for that player or dismisses it).
const returnedExtensions = (data, teamId) => (data.extensionOffers || []).filter((o) => o.returned && o.status === "declined" && (!teamId || o.teamId === teamId));
const pendingExtensions = (data) => (data.extensionOffers || []).filter((o) => o.status === "pending");
const extensionStartYear = () => (seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0]) + 1; // first new season

// Players on a team sheet whose deal ends this season (nothing on later sheets) can be extended.
function isExtensionEligible(player) {
  const year = seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0];
  return isPlayerOnSeason(player, year) && seasons.includes(year + 1) && !player.activeSeasons.some((s) => s > year && !isVoidSeason(seasonEntry(player, s)));
}

// League switches (Admin): the commissioner can close trading and/or extensions. Closed = no new proposals or
// acceptances from teams; offers already waiting can still be withdrawn, declined or decided by the commissioner.
const tradesOpen = (data) => data?.tradesClosed !== true;
const extensionsOpen = (data) => data?.extensionsClosed !== true;
const tradesClosedText = "Trades are closed right now. The commissioner can open them again on the Admin page.";
const extensionsClosedText = "Extensions are closed right now. The commissioner can open them again on the Admin page.";

function submitExtension(data, teamId, player, terms) {
  if (!Array.isArray(data.extensionOffers)) data.extensionOffers = [];
  const now = new Date().toISOString();
  const replaced = pendingExtensions(data).find((o) => o.teamId === teamId && o.playerId === player.id) || null;
  if (replaced) Object.assign(replaced, { status: "withdrawn", decidedAt: now, decisionNote: "Replaced by a newer offer" });
  const sentBack = returnedExtensions(data, teamId).filter((o) => o.playerId === player.id);
  sentBack.forEach((o) => { o.returned = false; });
  if (data.extensionOffers.length >= 3000) data.extensionOffers = data.extensionOffers.filter((o) => o.status === "pending").concat(data.extensionOffers.filter((o) => o.status !== "pending").slice(-2000));
  const year = seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0];
  const offer = { id: newRecordId("extension"), teamId, playerId: player.id, playerName: player.name.slice(0, 70),
    years: terms.years, voidYears: terms.voidYears || 0, signingBonus: terms.signingBonus || 0, totalValue: terms.totalValue, guaranteed: terms.guaranteed || 0,
    yearsDetail: terms.yearsDetail.map(offerYearDetail),
    startYear: terms.startYear, status: "pending", createdAt: now };
  if (terms.includesCurrent) { offer.includesCurrent = true; offer.currentProrated = terms.currentProrated || 0; }
  const position = seasonEntry(player, year).position;
  if (position) offer.position = String(position).slice(0, 8);
  if (terms.notes && terms.notes.trim()) offer.notes = terms.notes.trim().slice(0, 300);
  data.extensionOffers.push(offer);
  return { offer, replaced, sentBack };
}
function undoExtension(data, { offer, replaced, sentBack = [] }) {
  data.extensionOffers = data.extensionOffers.filter((o) => o !== offer);
  sentBack.forEach((o) => { o.returned = true; });
  if (replaced) { replaced.status = "pending"; delete replaced.decidedAt; delete replaced.decisionNote; }
}

// Applies an approved extension: adds the new seasons to his salary sheet, any void-year bonus to dead cap,
// updates his contract and logs it. Returns the transaction or { error }.
function applyExtension(data, offer) {
  const team = data.teams[offer.teamId];
  const player = team?.roster.find((p) => p.id === offer.playerId);
  if (!player) return { error: `${offer.playerName} is no longer on the ${offer.teamId} salary sheet.` };
  if (!isExtensionEligible(player)) return { error: `${offer.playerName} already has seasons after this one on his sheet, so he can't be extended.` };
  const belowMinimum = minimumProblem(data, player, offer, offer.startYear);
  if (belowMinimum) return { error: belowMinimum };
  const thisYear = seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0];
  const current = seasonEntry(player, thisYear);
  const rows = contractSeasonBreakdown(offer, offer.startYear);
  // Void years the new deal now covers become real years: their bonus stays, on top of the new deal's.
  for (const row of rows) {
    if (row.year !== thisYear && isPlayerOnSeason(player, row.year) && isVoidSeason(seasonEntry(player, row.year))) {
      row.proratedBonus += seasonEntry(player, row.year).proratedBonus || 0;
      player.seasons[row.year] = emptySeasonData();
      player.activeSeasons = player.activeSeasons.filter((y) => y !== row.year);
    }
  }
  for (const row of rows) {
    if (row.year === thisYear && offer.includesCurrent) {
      // The current season is reworked in place (keeping position, roster type and tags).
      Object.assign(current, { baseSalary: row.baseSalary, proratedBonus: row.proratedBonus, guaranteedSalary: row.guaranteedSalary });
      setSeasonRosterBonus(current, row.rosterBonus, row.rosterBonusDue);
      continue;
    }
    player.seasons[row.year] = { ...emptySeasonData(current.position, current.rosterType || "Active"),
      baseSalary: row.baseSalary, proratedBonus: row.proratedBonus, guaranteedSalary: row.guaranteedSalary };
    setSeasonRosterBonus(player.seasons[row.year], row.rosterBonus, row.rosterBonusDue);
    if (!player.activeSeasons.includes(row.year)) player.activeSeasons.push(row.year);
  }
  player.activeSeasons.sort((a, b) => a - b);
  const voided = voidBonusFor(offer, offer.startYear);
  let voidNote = "";
  if (voided && seasons.includes(voided.year)) {
    addVoidSeasons(player, voided.year, voided.shares, current.position);
    voidNote = `; ${formatCurrency(voided.amount)} of signing bonus on ${voided.voidYears} void year${voided.voidYears === 1 ? "" : "s"} (from ${voided.year}), dead cap then unless he's extended again`;
  }
  player.contract = { length: offer.years, totalValue: offer.totalValue, signingBonus: offer.signingBonus || null, guaranteed: offer.guaranteed || null };
  const last = rows.length ? rows[rows.length - 1].year : offer.startYear;
  const first = offer.includesCurrent ? thisYear + 1 : offer.startYear;
  return logTransaction(data, { type: "extension", teams: [offer.teamId], player: player.name,
    details: `${extensionAnnouncement(offer)}\nAdds ${first}${last > first ? `–${last}` : ""} to the ${offer.teamId} salary sheet${offer.includesCurrent ? ` and reworks ${thisYear}` : ""}${voidNote}.` });
}

function extensionAnnouncement(offer) {
  return signingAnnouncement(offer.teamId, offer.position, offer.playerName, offer, "Extend");
}

// Checks every season of an offer's base salary against the league minimum for the player's experience that season
// (his experience now plus one per later season). Returns "" or a message. Seasons without a minimum set aren't checked.
function minimumProblem(data, player, contract, startYear) {
  const ref = seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0];
  for (const [i, row] of (contract.yearsDetail || []).entries()) {
    const year = startYear + i;
    const min = minimumForSeason(data, player, year, ref);
    if (min && row.baseSalary < min.amount) return `${year}: base salary ${formatCurrency(row.baseSalary)} is below the ${formatCurrency(min.amount)} minimum for ${minimumTierLabel(min.tier)} of experience (${player.name} will have ${min.experience}).`;
  }
  return "";
}



// ---- Waiver wire ----
// Released players with fewer than 4 accrued seasons go on waivers; vested veterans (4+) become free agents at once.
// data.waivers = [{ id, playerName, position, fromTeam, experience, releasedAt, clearsAt (ISO), profile?, birthDate?,
//   seasons: [{ year, baseSalary, rosterBonus, guaranteedSalary, proratedBonus }], claims: [{ teamId, at }],
//   status: "open" | "claimed" | "cleared" | "removed", awardedTo?, processedAt? }]
// A claiming team takes on only his remaining base salaries and roster bonuses (this season and later). Everything else
// (prorated signing bonus, guarantees) stays with the old team as the dead cap recorded when he was released.
const waiverPeriodHours = 24;
const vestedVeteranSeasons = 4;
const waiverStatuses = ["open", "claimed", "cleared", "practice-squad", "removed"];

function validWaivers(waivers) {
  if (waivers === undefined) return true;
  if (!Array.isArray(waivers) || waivers.length > 3000) return false;
  const teamIds = new Set(nflTeams.map(({ id }) => id));
  const ids = new Set();
  return waivers.every((w) => {
    if (!w || typeof w.id !== "string" || !w.id || ids.has(w.id) || typeof w.playerName !== "string" || !w.playerName.trim() || w.playerName.length > 70 ||
        typeof w.position !== "string" || w.position.length > 8 || !teamIds.has(w.fromTeam) || !waiverStatuses.includes(w.status) ||
        typeof w.releasedAt !== "string" || typeof w.clearsAt !== "string" ||
        (w.experience !== null && w.experience !== undefined && !isIntegerInRange(w.experience, 0, 40)) ||
        (w.profile !== undefined && !validPlayerProfile(w.profile)) ||
        (w.birthDate !== undefined && (typeof w.birthDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(w.birthDate))) ||
        (w.awardedTo !== undefined && !teamIds.has(w.awardedTo)) ||
        (w.psTeam !== undefined && w.psTeam !== w.fromTeam) || (w.playerId !== undefined && typeof w.playerId !== "string") ||
        !Array.isArray(w.seasons) || w.seasons.length > seasonCount ||
        !w.seasons.every((x) => x && isIntegerInRange(x.year, 2000, 2100) && ["baseSalary", "rosterBonus", "guaranteedSalary", "proratedBonus"].every((k) => isIntegerInRange(x[k] ?? 0)) &&
          (x.rosterBonusDue === undefined || validRosterBonusDue(x.rosterBonusDue)) && (x.rosterBonusGuaranteed === undefined || x.rosterBonusGuaranteed === true) &&
          (x.joinedWeek === undefined || isIntegerInRange(x.joinedWeek, 1, regularSeasonWeeks)) &&
          (x.paid === undefined || isIntegerInRange(x.paid, 0, x.baseSalary || 0)) && (x.paidThrough === undefined || isIntegerInRange(x.paidThrough, 1, regularSeasonWeeks))) ||
        (w.repriced !== undefined && w.repriced !== true) ||
        (w.claimRelief !== undefined && (!Array.isArray(w.claimRelief) || w.claimRelief.length > 2 ||
          !w.claimRelief.every((r) => r && isIntegerInRange(r.year, 2000, 2100) && typeof r.recordId === "string" && isIntegerInRange(r.amount, 0, 999999999)))) ||
        !Array.isArray(w.claims) || w.claims.length > 32 || new Set(w.claims.map((c) => c?.teamId)).size !== w.claims.length ||
        !w.claims.every((c) => c && teamIds.has(c.teamId) && c.teamId !== w.fromTeam && typeof c.at === "string")) return false;
    ids.add(w.id);
    return true;
  });
}

// "Waive" for players who'd go on waivers (fewer than 4 accrued seasons, or unknown), "Release" for vested veterans.
const isVestedVeteran = (player) => player?.experience !== null && player?.experience !== undefined && player.experience >= vestedVeteranSeasons;
// Released without waivers: a vested veteran, or a player cut from the practice squad (that season).
const isPracticeSquadOn = (player, year) => isPlayerOnSeason(player, year) && isPracticeSquad(seasonEntry(player, year));
const skipsWaivers = (player, year = currentLeagueYear()) => isVestedVeteran(player) || isPracticeSquadOn(player, year);
const waiverSkipReason = (player, year = currentLeagueYear()) => isPracticeSquadOn(player, year) ? "As a practice squad player" : "As a vested veteran";
const releaseVerb = (player, year = currentLeagueYear()) => (skipsWaivers(player, year) ? "Release" : "Waive");
const openWaivers = (data) => (data.waivers || []).filter((w) => w.status === "open");
const waiverExpired = (entry, now = Date.now()) => Date.parse(entry.clearsAt) <= now;

// Called when a team releases a player (before his seasons are taken off the sheet).
// Returns { waived: true, entry } or { waived: false } (vested veteran, added to free agency).
// With { practiceSquad: true } the team means to keep him on its practice squad: a vested veteran signs to it right
// away (the caller does that once his old contract is off the sheet); anyone else goes on waivers and only joins the
// practice squad if nobody claims him.
function releaseToWaiversOrFreeAgency(data, player, teamId, year, { practiceSquad = false } = {}) {
  const entry = seasonEntry(player, year);
  const experience = player.experience ?? null;
  const base = { playerName: player.name, position: entry.position || "", experience };
  if (skipsWaivers(player, year)) {
    if (!practiceSquad) addFreeAgent(data, { ...base, profile: player.profile, birthDate: player.birthDate, id: player.id });
    return { waived: false, practiceSquad, reason: waiverSkipReason(player, year) };
  }
  const now = new Date();
  const waiver = {
    id: newRecordId("waiver"), ...base, fromTeam: teamId,
    releasedAt: now.toISOString(),
    clearsAt: new Date(now.getTime() + waiverPeriodHours * 3600 * 1000).toISOString(),
    seasons: player.activeSeasons.filter((y) => y >= year).sort((a, b) => a - b).map((y) => {
      const s = seasonEntry(player, y);
      const out = { year: y, baseSalary: s.baseSalary || 0, rosterBonus: s.rosterBonus || 0, guaranteedSalary: s.guaranteedSalary || 0, proratedBonus: s.proratedBonus || 0 };
      if (s.rosterBonus > 0 && validRosterBonusDue(s.rosterBonusDue)) out.rosterBonusDue = s.rosterBonusDue;
      if (s.rosterBonusGuaranteed) out.rosterBonusGuaranteed = true;
      if (isIntegerInRange(s.joinedWeek, 1, regularSeasonWeeks)) out.joinedWeek = s.joinedWeek;
      // Base salary already paid this season (weeks played); a claiming team only takes on what's left of it.
      const cash = !practiceSquad ? cashPaidFor(data, s, y) : null;
      if (cash?.cash > 0) { out.paid = Math.min(cash.cash, out.baseSalary); out.paidThrough = Math.min(regularSeasonWeeks, (out.joinedWeek || 1) + cash.weeks - 1); }
      return out;
    }),
    claims: [], status: "open"
  };
  // His id goes with him (to the team that claims him, or the free-agent pool), so stats linked to him stay linked.
  waiver.playerId = player.id;
  if (practiceSquad) waiver.psTeam = teamId;
  // A claiming team takes on his contract, so its totals (Player Contracts' contract columns) go with him.
  if (player.contract && Object.values(player.contract).some((v) => v !== null && v !== undefined)) waiver.contract = playerContract(player);
  if (player.profile && validPlayerProfile(player.profile)) waiver.profile = player.profile;
  if (typeof player.birthDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(player.birthDate)) waiver.birthDate = player.birthDate;
  if (!Array.isArray(data.waivers)) data.waivers = [];
  if (data.waivers.length >= 3000) data.waivers = data.waivers.filter((w) => w.status === "open").concat(data.waivers.filter((w) => w.status !== "open").slice(-2000));
  data.waivers.push(waiver);
  return { waived: true, entry: waiver };
}

// A waived player's id: the id he had on the team that released him (older waivers without one: the waiver's own id).
const waiverPlayerId = (w) => w?.playerId || w?.id || "";
// A Waiver Wire entry as a player, for pickers and links.
const waiverPlayer = (w) => ({ id: waiverPlayerId(w), name: w.playerName, position: w.position || "", experience: w.experience ?? undefined, profile: w.profile });

// Puts a player in the free-agent pool (Player Contracts / Free Agency, team "FA").
// id: keep the player's id (a released player stays the same person, so his stats and links follow him) unless
// another record already uses it.
function addFreeAgent(data, { playerName, position, experience, profile, birthDate, id }) {
  if (!Array.isArray(data.contractPlayers)) data.contractPlayers = [];
  const keep = typeof id === "string" && id && id.length <= 100 && !findPlayerById(data, id, { waivers: false });
  const fa = { id: keep ? id : newRecordId("fa"), name: playerName, team: freeAgentTeamId, position: String(position || "").slice(0, 8) };
  if (experience !== null && experience !== undefined) fa.experience = experience;
  if (profile && validPlayerProfile(profile)) fa.profile = profile;
  if (typeof birthDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(birthDate)) fa.birthDate = birthDate;
  data.contractPlayers.push(fa);
  return fa;
}

// Waiver order. Weeks 1–3 of the regular season: the order of this league year's draft (the team that picked first is
// first; traded picks don't change it, it's the original order). From week 4: worst record first in this season's
// standings (win %, then fewer wins), from the standings or the logged box scores. waiverBasis(data) says which.
const waiverDraftWeeks = 3;
function waiverRecords(data) {
  const rec = Object.fromEntries(nflTeams.map(({ id }) => [id, { w: 0, l: 0, t: 0 }]));
  const saved = data.standings?.teams;
  if (saved && Object.values(saved).some((r) => (Number(r.w) || 0) + (Number(r.l) || 0) + (Number(r.t) || 0) > 0)) {
    for (const [id, r] of Object.entries(saved)) if (rec[id]) rec[id] = { w: Number(r.w) || 0, l: Number(r.l) || 0, t: Number(r.t) || 0 };
  } else {
    for (const g of countedGames(data)) {
      if (!Array.isArray(g.teams) || g.teams.length !== 2 || (g.week != null && g.week > 18)) continue;
      const [a, b] = g.teams;
      if (!rec[a.team] || !rec[b.team]) continue;
      if (a.score === b.score) { rec[a.team].t += 1; rec[b.team].t += 1; }
      else { rec[a.score > b.score ? a.team : b.team].w += 1; rec[a.score > b.score ? b.team : a.team].l += 1; }
    }
  }
  return rec;
}
// The original first-round order of a draft ([teamId], pick 1 first): from its draft order, else its recorded picks.
function draftFirstRoundOrder(data, year) {
  const fromOrder = (data.draftOrder || []).filter((s) => s.year === year && s.round === 1 && !s.compensatory);
  const fromHistory = (data.draftHistory || []).filter((d) => d.year === year && d.round === 1 && !d.compensatory);
  const slots = fromOrder.length >= fromHistory.length ? fromOrder : fromHistory;
  const order = [];
  for (const s of [...slots].sort((a, b) => a.pick - b.pick)) {
    const team = s.fromTeam || s.teamId;
    if (nflTeams.some(({ id }) => id === team) && !order.includes(team)) order.push(team);
  }
  return order;
}
function waiverBasis(data) {
  const week = leagueCurrentWeek(data).week;
  const year = currentLeagueYear();
  const draft = draftFirstRoundOrder(data, year);
  if (week <= waiverDraftWeeks && draft.length) return { kind: "draft", week, year, draft };
  return { kind: "standings", week, year, missingDraft: week <= waiverDraftWeeks };
}
function waiverPriority(data) {
  const rec = waiverRecords(data);
  const pct = (r) => { const n = r.w + r.l + r.t; return n ? (r.w + r.t / 2) / n : 0; };
  const rows = nflTeams.map(({ id }) => ({ id, record: rec[id], pct: pct(rec[id]) }));
  const basis = waiverBasis(data);
  if (basis.kind === "draft") {
    // Teams missing from the draft's first round (it shouldn't happen) go last, worst record first.
    const at = (id) => { const i = basis.draft.indexOf(id); return i === -1 ? 999 : i; };
    return rows.sort((x, y) => at(x.id) - at(y.id) || x.pct - y.pct || x.record.w - y.record.w || teamName(x.id).localeCompare(teamName(y.id)));
  }
  return rows.sort((x, y) => x.pct - y.pct || x.record.w - y.record.w || teamName(x.id).localeCompare(teamName(y.id)));
}

// Awards an open waiver to the highest-priority claimant, or clears him to free agency. Returns a status message.
// A claimed player's season on his new team: the same base salary, roster bonus and guarantees (his prorated bonus stays
// with the team that waived him). The week he joined his old team carries over, so base salary already paid follows him.
// The season a claiming team takes on. Mid-season it's only what's left of his base salary (the weeks already played
// were paid by, and stay on the cap of, the team that waived him), with the guarantee on what's left; the rest of the
// contract comes over whole.
function claimedSeason(waiver, s) {
  const paid = Math.min(s?.paid || 0, s?.baseSalary || 0);
  const rbGtd = s?.rosterBonusGuaranteed ? s?.rosterBonus || 0 : 0;
  const baseGtd = Math.max(0, (s?.guaranteedSalary || 0) - rbGtd);
  const gtdPaid = Math.max(0, paid - Math.max(0, (s?.baseSalary || 0) - baseGtd)); // paid out of the guaranteed part
  const season = { ...emptySeasonData(waiver.position, "Active"), baseSalary: (s?.baseSalary || 0) - paid, guaranteedSalary: Math.max(0, (s?.guaranteedSalary || 0) - gtdPaid) };
  setSeasonRosterBonus(season, s?.rosterBonus || 0, s?.rosterBonusDue);
  if (season.rosterBonusDue && s?.rosterBonusGuaranteed) season.rosterBonusGuaranteed = true;
  if (paid > 0 && s?.paidThrough < regularSeasonWeeks) season.joinedWeek = s.paidThrough + 1;
  else if (s?.joinedWeek) season.joinedWeek = s.joinedWeek;
  return season;
}

// ---- Re-pricing claims made before the "remaining base salary" rule ----
// Weeks of the regular season already paid at a moment in the past: the league week then, from the box scores logged
// by that time (a box score with no logged time counts as earlier).
function regularSeasonWeeksPaidAt(data, iso) {
  const then = { ...data, games: (data.games || []).filter((g) => !g.addedAt || String(g.addedAt) <= iso) };
  return regularSeasonWeeksPaid(then);
}
// This season's claims made under the old rule (the claiming team took his whole base salary). Each item says what
// re-pricing it would change; `skip` says why one can't be (he has since moved on, or his salary was changed).
function earlierClaimsToReprice(data) {
  const year = currentLeagueYear();
  const out = [];
  for (const w of data.waivers || []) {
    if (w.status !== "claimed" || !w.awardedTo || w.repriced) continue;
    const snap = (w.seasons || []).find((x) => x.year === year);
    if (!snap || snap.paid !== undefined || !(snap.baseSalary > 0)) continue;
    const done = regularSeasonWeeksPaidAt(data, w.releasedAt);
    const joined = isIntegerInRange(snap.joinedWeek, 1, regularSeasonWeeks) ? snap.joinedWeek : 1;
    const of = regularSeasonWeeks - joined + 1;
    const weeks = Math.max(0, Math.min(of, done - joined + 1));
    if (!weeks) continue;
    const paid = Math.round((snap.baseSalary * weeks) / of);
    const item = { waiver: w, year, paid, paidThrough: joined + weeks - 1, weeks, from: w.fromTeam, to: w.awardedTo, name: w.playerName };
    const roster = data.teams[w.awardedTo]?.roster || [];
    const player = roster.find((p) => w.playerId && p.id === w.playerId) ||
      roster.find((p) => normalizePlayerName(p.name) === normalizePlayerName(w.playerName) && isPlayerOnSeason(p, year));
    const entry = player && isPlayerOnSeason(player, year) ? seasonEntry(player, year) : null;
    if (!entry) item.skip = `he's no longer on the ${w.awardedTo} roster`;
    else if (entry.baseSalary !== snap.baseSalary || entry.joinedWeek !== undefined) item.skip = "his salary has been changed since the claim";
    else { item.player = player; item.newSeason = claimedSeason(w, { ...snap, paid, paidThrough: item.paidThrough }); }
    out.push(item);
  }
  return out;
}
// Applies the re-pricing to every claim it can: the claiming team's season becomes what's left of his base salary
// (from the week after the last one paid), and the base salary already paid goes back on the waiving team's dead cap.
function repriceEarlierClaims(data) {
  const done = [];
  for (const item of earlierClaimsToReprice(data)) {
    if (item.skip) continue;
    const entry = item.player.seasons[item.year];
    entry.baseSalary = item.newSeason.baseSalary;
    entry.guaranteedSalary = item.newSeason.guaranteedSalary;
    entry.joinedWeek = item.newSeason.joinedWeek;
    const from = data.teams[item.from];
    if (from) {
      from.deadCap ||= {};
      (from.deadCap[item.year] ||= []).push({ id: newRecordId("dead-cap"), playerName: item.name.slice(0, 70), position: String(item.waiver.position || "").slice(0, 8),
        transaction: "release", transactionYear: item.year, amount: item.paid, date: new Date().toISOString() });
    }
    item.waiver.repriced = true;
    logTransaction(data, { type: "other", teams: [item.to, item.from], player: item.name,
      details: `Waiver claim re-priced: ${teamName(item.to)} now carry only what's left of ${item.name}'s base salary after ${item.weeks} week${item.weeks === 1 ? "" : "s"} (${formatCurrency(entry.baseSalary)} in ${item.year}); the ${formatCurrency(item.paid)} already paid is back on the ${item.from} dead cap.` });
    done.push(item);
  }
  return done;
}

function processWaiver(data, waiver) {
  const order = waiverPriority(data).map(({ id }) => id);
  const claims = [...waiver.claims].sort((a, b) => order.indexOf(a.teamId) - order.indexOf(b.teamId));
  waiver.processedAt = new Date().toISOString();
  const pos = waiver.position ? ` (${waiver.position})` : "";
  if (!claims.length && waiver.psTeam) {
    const year = seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0];
    const existing = data.teams[waiver.psTeam].roster.find((p) => p.id === waiver.playerId) || null;
    const signed = signToPracticeSquad(data, waiver.psTeam, existing, waiver, year);
    waiver.status = "practice-squad";
    const s0 = seasonEntry(signed, year);
    logTransaction(data, { type: "waiver", teams: [waiver.psTeam], player: waiver.playerName, auto: true,
      details: `${waiver.playerName}${pos} cleared waivers and signed to the ${teamName(waiver.psTeam)} practice squad (${formatCurrency(s0.psWeekly || 0)} a week for ${s0.psWeeks ?? 0} weeks).` });
    return `${waiver.playerName} cleared waivers and joined the ${teamName(waiver.psTeam)} practice squad.`;
  }
  if (!claims.length) {
    waiver.status = "cleared";
    addFreeAgent(data, { ...waiver, id: waiverPlayerId(waiver) });
    logTransaction(data, { type: "waiver", teams: [waiver.fromTeam], player: waiver.playerName, auto: true,
      details: `${waiver.playerName}${pos} cleared waivers after his release by ${waiver.fromTeam} and is now a free agent.` });
    return `${waiver.playerName} cleared waivers and is now a free agent.`;
  }
  const to = claims[0].teamId;
  const years = waiver.seasons.filter((s) => seasons.includes(s.year)).map((s) => s.year);
  if (!years.length) years.push(seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0]);
  const byYear = Object.fromEntries(waiver.seasons.map((s) => [s.year, s]));
  const keepId = waiverPlayerId(waiver);
  const player = {
    id: keepId && !findPlayerById(data, keepId, { waivers: false }) ? keepId : newRecordId("player"), name: waiver.playerName, activeSeasons: years,
    seasons: Object.fromEntries(seasons.map((y) => [y, years.includes(y)
      ? claimedSeason(waiver, byYear[y])
      : emptySeasonData()]))
  };
  if (waiver.experience !== null && waiver.experience !== undefined) player.experience = waiver.experience;
  if (waiver.profile) player.profile = waiver.profile;
  if (waiver.birthDate) player.birthDate = waiver.birthDate;
  if (waiver.contract) player.contract = { ...waiver.contract };
  data.teams[to].roster.push(player);
  // Claimed: the team that waived him has no dead cap for his guaranteed salary or the base salary already paid (the
  // claiming team takes on his contract). Only his prorated bonus stays with the waiving team.
  let relieved = 0;
  for (const r of waiver.claimRelief || []) {
    const list = data.teams[waiver.fromTeam]?.deadCap?.[r.year];
    const rec = Array.isArray(list) ? list.find((d) => d.id === r.recordId) : null;
    if (!rec) continue;
    const cut = Math.min(rec.amount, r.amount);
    rec.amount -= cut;
    relieved += cut;
    if (rec.amount <= 0) list.splice(list.indexOf(rec), 1);
  }
  delete waiver.claimRelief;
  waiver.status = "claimed";
  waiver.awardedTo = to;
  const first = byYear[years[0]];
  const firstClaimed = first ? claimedSeason(waiver, first) : null;
  const hit = firstClaimed ? firstClaimed.baseSalary + firstClaimed.rosterBonus : 0;
  const paidNote = first?.paid > 0 ? ` (what's left of his ${formatCurrency(first.baseSalary)} base salary after ${first.paidThrough} week${first.paidThrough === 1 ? "" : "s"}; the ${formatCurrency(first.paid)} already paid stays on the ${waiver.fromTeam} cap)` : "";
  const others = claims.length > 1 ? ` Other claims: ${claims.slice(1).map((c) => c.teamId).join(", ")}.` : "";
  logTransaction(data, { type: "waiver", teams: [to, waiver.fromTeam], player: waiver.playerName, auto: true,
    details: `${teamName(to)} claimed ${waiver.playerName}${pos} off waivers from ${teamName(waiver.fromTeam)}. Takes on his remaining base salary, roster bonuses and guarantees for ${years.length} season${years.length === 1 ? "" : "s"}: ${formatCurrency(hit)} cap hit in ${years[0]}${paidNote}. ${relieved ? `${formatCurrency(relieved)} of unpaid guaranteed salary came off the ${waiver.fromTeam} dead cap; his prorated bonus and the base salary already paid stay there.` : `His prorated bonus${first?.paid > 0 ? " and the base salary already paid stay" : " stays"} with ${waiver.fromTeam} as dead cap.`}${others}` });
  return `${teamName(to)} were awarded ${waiver.playerName} off waivers${claims.length > 1 ? ` (${claims.length} claims)` : ""}.`;
}


// ---- Practice squad salaries ----
// data.psWeeklySalaries = { [year]: { "0-1": n, "2": n, "3+": n } } (League Cap Directory). A practice squad player's
// salary is that weekly amount times the regular-season weeks left, counting the current week, when he joins.
// data.currentWeek (optional, 1–19; 19 = regular season over) overrides the week worked out from the box scores.
const regularSeasonWeeks = 18;
const psSalaryTiers = [["0-1", "0–1 yrs"], ["2", "2 yrs"], ["3+", "3+ yrs"]];
function validPsWeeklySalaries(table) {
  if (table === undefined) return true;
  if (!table || typeof table !== "object" || Array.isArray(table)) return false;
  return Object.entries(table).every(([year, row]) => seasons.includes(Number(year)) && row && typeof row === "object" && !Array.isArray(row) &&
    Object.entries(row).every(([tier, value]) => psSalaryTiers.some(([t]) => t === tier) && (value === null || isIntegerInRange(value, 0, 9999999))));
}
const psTierFor = (experience) => (experience === null || experience === undefined || experience <= 1 ? "0-1" : experience === 2 ? "2" : "3+");
function psWeeklySalaryFor(data, year, experience) {
  const value = data.psWeeklySalaries?.[year]?.[psTierFor(experience)];
  return value === undefined ? null : value;
}
// ---- League phase ----
// data.leaguePhase (optional): "offseason" | "preseason" | "regular" | "postseason", set by the commissioner in Admin.
// Unset means automatic, worked out from this league year's box scores, the current week setting and the preseason
// schedule. Contract and cap rules that depend on the time of year (e.g. Week 1 roster bonuses) read it from here.
const leaguePhases = [["offseason", "Offseason"], ["preseason", "Preseason"], ["regular", "Regular season"], ["postseason", "Postseason"]];
const leaguePhaseLabel = (id) => leaguePhases.find(([p]) => p === id)?.[1] || "";
function leaguePhase(data, now = new Date()) {
  const result = (id, source, why = "") => ({ id, label: leaguePhaseLabel(id), source, why });
  if (leaguePhases.some(([id]) => id === data?.leaguePhase)) return result(data.leaguePhase, "set", "set by the commissioner");
  const year = currentLeagueYear(now);
  const inYear = (g) => !/^\d{4}-\d{2}-\d{2}/.test(g.date || "") || currentLeagueYear(new Date(`${g.date.slice(0, 10)}T12:00:00`)) === year;
  const games = (data?.games || []).filter(inYear);
  const regular = games.filter((g) => !isPreseasonGame(g) && Number.isInteger(g.week));
  if (regular.some((g) => g.week > regularSeasonWeeks)) return result("postseason", "auto", "a playoff box score has been logged");
  if (isIntegerInRange(data?.currentWeek, 1, regularSeasonWeeks + 1)) return data.currentWeek > regularSeasonWeeks
    ? result("postseason", "auto", "the current week is set to after the regular season") : result("regular", "auto", `the current week is set to Week ${data.currentWeek}`);
  if (regular.some((g) => g.week >= 1)) return result("regular", "auto", "regular-season box scores have been logged");
  const today = localDateString(now);
  if (games.some(isPreseasonGame) || (data?.schedule || []).some((s) => isPreseasonScheduled(s) && s.season === year && s.date && s.date <= today))
    return result("preseason", "auto", "preseason games have started");
  return result("offseason", "auto", "no preseason or regular-season games yet this league year");
}
const inRegularSeasonOrLater = (data, now = new Date()) => ["regular", "postseason"].includes(leaguePhase(data, now).id);

// { week, source }: the commissioner's setting, else the week after the last one with a logged regular-season box score.
// Before the regular season (phase set to offseason or preseason) it's Week 1.
// The league week. From the box scores: the latest week with a game logged, until every game of it on the schedule is
// logged; then the week after. (One Week 10 game in: still Week 10. All of Week 10 in: Week 11.)
const leagueWeekCache = new WeakMap();
function leagueCurrentWeek(data) {
  if (isIntegerInRange(data.currentWeek, 1, regularSeasonWeeks + 1)) return { week: data.currentWeek, source: "set" };
  if (data.leaguePhase === "offseason" || data.leaguePhase === "preseason") return { week: 1, source: "phase" };
  const games = data.games || [], schedule = data.schedule || [];
  const hit = leagueWeekCache.get(data);
  if (hit && hit.games === games && hit.gameCount === games.length && hit.schedule === schedule && hit.scheduleCount === schedule.length) return hit.result;
  const counted = countedGames(data);
  const played = counted.map((g) => g.week).filter((w) => Number.isInteger(w) && w >= 1 && w <= regularSeasonWeeks);
  let result;
  if (!played.length) result = { week: 1, source: "default" };
  else {
    const last = Math.max(...played);
    const season = seasonInPlay(data);
    const scheduled = schedule.filter((g) => !isPreseasonScheduled(g) && g.week === last && (season === null || g.season === season));
    const logged = new Set(counted.filter((g) => g.week === last).map((g) => (g.teams || []).map((t) => t.team).sort().join("|")));
    const finished = !scheduled.length || scheduled.every((g) => logged.has([g.away, g.home].sort().join("|")));
    result = { week: Math.min(regularSeasonWeeks + 1, finished ? last + 1 : last), source: "games" };
  }
  leagueWeekCache.set(data, { games, gameCount: games.length, schedule, scheduleCount: schedule.length, result });
  return result;
}
const psWeeksRemaining = (data) => Math.max(0, regularSeasonWeeks - leagueCurrentWeek(data).week + 1);

// Signing a player from the free agent pool straight to a practice squad: his weekly rate (League Cap Directory, by
// years of experience) times the regular-season weeks left. Returns { year, weekly, weeks, total } or { error }.
function psSigningQuote(data, entry, teamId) {
  if (!entry || entry.team !== freeAgentTeamId || isRetiredPlayer(entry)) return { error: "He's no longer a free agent." };
  if (!data.teams[teamId]) return { error: "Choose a team." };
  if (entry.restricted && entry.restricted.teamId !== teamId)
    return { error: `${entry.name} is a restricted free agent: only the ${entry.restricted.teamId} can put him on their practice squad.` };
  const year = faSigningYear(data);
  const weekly = psWeeklySalaryFor(data, year, entry.experience ?? null);
  if (weekly === null) return { error: `No ${year} practice squad weekly salary is set for his experience. The commissioner sets them in the League Cap Directory.` };
  const weeks = psWeeksRemaining(data);
  if (!weeks) return { error: "The regular season is over: there are no weeks left to pay a practice squad player for." };
  const count = rosterCounts(teamId, year, data).practiceSquad;
  if (count >= practiceSquadLimit + 1) return { error: `The ${teamId} practice squad is full (${count}).` };
  return { year, weekly, weeks, total: weekly * weeks, count };
}
function signFreeAgentToPracticeSquad(data, playerId, teamId, date = localDateString()) {
  const entry = (data.contractPlayers || []).find((p) => p.id === playerId && p.team === freeAgentTeamId);
  const quote = psSigningQuote(data, entry, teamId);
  if (quote.error) return quote;
  const position = String(entry.position || "").trim().toUpperCase().slice(0, 8);
  const { team: _team, position: _position, faType: _faType, restricted: _restricted, contract: _contract, ...details } = entry;
  const player = { ...details, activeSeasons: [], seasons: Object.fromEntries(seasons.map((y) => [y, emptySeasonData()])) };
  signToPracticeSquad(data, teamId, player, { playerName: entry.name, position, experience: entry.experience ?? null }, quote.year);
  stampJoinedWeek(data, player.seasons[quote.year]);
  data.contractPlayers = data.contractPlayers.filter((p) => p !== entry);
  for (const o of pendingFaOffers(data).filter((x) => x.playerId === playerId))
    Object.assign(o, { status: "declined", decidedAt: new Date().toISOString(), decisionNote: `${entry.name} signed to the ${teamId} practice squad` });
  logTransaction(data, { date, type: "signing", teams: [freeAgentTeamId, teamId], player: entry.name,
    details: `The ${teamName(teamId)} signed ${position ? `${position} ` : ""}${entry.name} to their practice squad: ${formatCurrency(quote.weekly)} a week for ${quote.weeks} week${quote.weeks === 1 ? "" : "s"} (${formatCurrency(quote.total)}).\nOn the ${teamId} salary sheet ${quote.year} (practice squad).` });
  return { ...quote, name: entry.name, player };
}

// Puts a player on a team's practice squad for one season at the practice squad rate. Reuses his roster record when
// he still has one (e.g. earlier seasons on the sheet). Returns the player.
function signToPracticeSquad(data, teamId, existing, info, year) {
  const team = data.teams[teamId];
  const player = existing || {
    id: newRecordId("player"), name: info.playerName, activeSeasons: [],
    seasons: Object.fromEntries(seasons.map((y) => [y, emptySeasonData()]))
  };
  if (!existing) {
    if (info.experience !== null && info.experience !== undefined) player.experience = info.experience;
    if (info.profile && validPlayerProfile(info.profile)) player.profile = info.profile;
    if (typeof info.birthDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(info.birthDate)) player.birthDate = info.birthDate;
  }
  const weekly = psWeeklySalaryFor(data, year, player.experience ?? info.experience ?? null) || 0;
  const weeks = psWeeksRemaining(data);
  player.seasons[year] = { ...emptySeasonData(info.position || "", practiceSquadRosterType), baseSalary: weekly * weeks, psWeekly: weekly, psWeeks: weeks };
  // A practice squad deal is its own contract: one season at the weekly pay for the weeks left.
  player.contract = { length: 1, totalValue: weekly * weeks, signingBonus: null, guaranteed: null };
  if (!player.activeSeasons.includes(year)) player.activeSeasons = [...player.activeSeasons, year].sort((a, b) => a - b);
  if (!team.roster.includes(player)) team.roster.push(player);
  return player;
}


// ---- Signing a player off another team's practice squad ----
// data.psOffers = [{ id, playerId, playerName, position, fromTeam (his practice squad), toTeam (the team signing him),
//   createdAt, expiresAt, status: "pending" | "matched" | "signed" | "withdrawn", resolvedAt? }]
// His team has 24 hours to match. If it doesn't, he joins the other team's active roster on a 1-year minimum
// prorated to the regular-season weeks left. Matching signs him to his own team's active roster on the same terms.
const psMatchHours = 24;
// A player signed off another team's practice squad must stay on the active roster for this many weeks (entry.psProtectedUntil
// = the first league week he can be released, waived, traded, sent to a practice squad or put on the CEL).
const psProtectionWeeks = 3;
function psProtectionBlock(data, player, year) {
  const until = seasonEntry(player, year)?.psProtectedUntil;
  if (!until || year !== currentLeagueYear()) return "";
  const week = leagueCurrentWeek(data).week;
  if (week >= until) return "";
  return `${player.name} was signed off another team's practice squad, so he has to stay on your active roster for 3 weeks. He can be moved starting Week ${until}.`;
}
// ---- Reserve/future contracts ----
// Once the regular season ends, a team can sign its own practice squad players to reserve/future contracts: a 1-year
// deal for next league year at the minimum for his experience, with no signing bonus and nothing guaranteed. He stays
// on this year's practice squad (off the 53) but can't be signed away by another team. The next-year season is marked
// reserveFuture.
const isReserveFuture = (entry) => entry?.reserveFuture === true;
const reserveFutureSigned = (player, year = currentLeagueYear()) => isPlayerOnSeason(player, year + 1) && isReserveFuture(seasonEntry(player, year + 1));
// Why he can't be signed to one now ("" = he can).
function reserveFutureProblem(data, teamId, player, year = currentLeagueYear()) {
  const entry = isPlayerOnSeason(player, year) ? seasonEntry(player, year) : null;
  if (!entry || !isPracticeSquad(entry)) return `Only for players on the ${year} practice squad.`;
  if (reserveFutureSigned(player, year)) return `Already signed to a ${year + 1} reserve/future contract.`;
  if (isPlayerOnSeason(player, year + 1)) return `Already under contract for ${year + 1}.`;
  if (!seasons.includes(year + 1)) return `${year + 1} isn't on the salary sheets.`;
  if (!regularSeasonOver(data, year)) return `Opens when the ${year} regular season ends.`;
  if (pendingPsOffers(data).some((o) => o.playerId === player.id && o.fromTeam === teamId)) return "Another team has an offer out to him: match it or let it run out first.";
  return "";
}
// His reserve/future salary: next year's minimum for his experience ({ amount, tier, year } or { error }).
function reserveFutureTerms(data, player, year = currentLeagueYear()) {
  return minimumSalaryFor(data, player, year + 1);
}
function signReserveFuture(data, teamId, player, year = currentLeagueYear()) {
  const problem = reserveFutureProblem(data, teamId, player, year);
  if (problem) return { error: problem };
  const terms = reserveFutureTerms(data, player, year);
  if (terms.error) return terms;
  const entry = seasonEntry(player, year);
  const next = year + 1;
  player.seasons[next] = { ...emptySeasonData(entry.position, "Active"), experience: entry.experience ?? null, baseSalary: terms.amount, yearsRemaining: 0, reserveFuture: true };
  player.activeSeasons = [...player.activeSeasons, next].sort((a, b) => a - b);
  player.contract = { length: 1, totalValue: terms.amount, signingBonus: 0, guaranteed: 0 };
  const pos = entry.position ? ` (${entry.position})` : "";
  logTransaction(data, { type: "signing", teams: [teamId], player: player.name, auto: true,
    details: `${teamName(teamId)} signed ${player.name}${pos} to a reserve/future contract for ${next}: 1 year, ${formatCurrency(terms.amount)} (the ${next} minimum for ${minimumTierLabel(terms.tier)}), no signing bonus, nothing guaranteed.` });
  return { amount: terms.amount, year: next };
}
const psOfferStatuses = ["pending", "matched", "signed", "withdrawn"];
function validPsOffers(offers) {
  if (offers === undefined) return true;
  if (!Array.isArray(offers) || offers.length > 3000) return false;
  const teamIds = new Set(nflTeams.map(({ id }) => id));
  const ids = new Set();
  return offers.every((o) => {
    if (!o || typeof o.id !== "string" || !o.id || ids.has(o.id) || typeof o.playerId !== "string" ||
        typeof o.playerName !== "string" || !o.playerName.trim() || o.playerName.length > 70 ||
        (o.position !== undefined && (typeof o.position !== "string" || o.position.length > 8)) ||
        !teamIds.has(o.fromTeam) || !teamIds.has(o.toTeam) || o.fromTeam === o.toTeam || !psOfferStatuses.includes(o.status) ||
        typeof o.createdAt !== "string" || typeof o.expiresAt !== "string" || (o.resolvedAt !== undefined && typeof o.resolvedAt !== "string")) return false;
    ids.add(o.id);
    return true;
  });
}
const pendingPsOffers = (data, teamId = null) => (data.psOffers || []).filter((o) => o.status === "pending" && (!teamId || o.fromTeam === teamId || o.toTeam === teamId));
const psOfferHoursLeft = (offer, now = Date.now()) => Math.max(0, (Date.parse(offer.expiresAt) - now) / 3600000);
function psOfferTimeLeft(offer) {
  const ms = Date.parse(offer.expiresAt) - Date.now();
  if (ms <= 0) return "";
  const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000);
  return h ? `${h}h ${m}m` : `${Math.max(1, m)}m`;
}

// The 1-year prorated minimum a practice squad player signs onto an active roster.
// { amount (minimum or null if unset), tier, noExperience, weeks, prorated, served, earned (PS pay already earned; only
// counts for the team he's on), math (text) }
function psActiveContract(data, player, entry, year, { includeEarned = true } = {}) {
  const noExperience = player.experience === null || player.experience === undefined;
  const tier = noExperience ? "0" : minimumTierFor(player.experience);
  const raw = data.minimumSalaries?.[year]?.[tier];
  const amount = raw === undefined ? null : raw;
  const weeks = psWeeksRemaining(data);
  const prorated = Math.round(((amount || 0) * weeks) / regularSeasonWeeks);
  const served = includeEarned && entry?.psWeeks !== undefined ? Math.max(0, entry.psWeeks - weeks) : 0;
  const earned = includeEarned ? (entry?.psWeekly || 0) * served : 0;
  const math = amount === null ? "minimum not set, $0 for now"
    : `${formatCurrency(amount)} ${year} minimum (${minimumTierLabel(tier)}${noExperience ? ", no experience on file" : ""}) × ${weeks}/${regularSeasonWeeks} weeks left = ${formatCurrency(prorated)}`;
  return { amount, tier, noExperience, weeks, prorated, served, earned, math };
}
// Puts the contract on his sheet as an active-roster season.
function applyActiveMinimum(player, entry, year, contract, data = fallbackOfficeData()) {
  player.seasons[year] = { ...emptySeasonData(entry.position, "Active"), experience: entry.experience ?? null, baseSalary: contract.prorated + contract.earned };
  // His contract is now the 1-year minimum (full-season value; the cap hit above is prorated), not the practice squad deal.
  player.contract = { length: 1, totalValue: contract.amount ?? contract.prorated, signingBonus: null, guaranteed: null };
  if (contract.earned) player.seasons[year].psEarned = contract.earned;
  stampJoinedWeek(data, player.seasons[year]);
  if (!player.activeSeasons.includes(year)) player.activeSeasons = [...player.activeSeasons, year].sort((a, b) => a - b);
}

// Players signed from a practice squad to an active roster before that set their contract still show the practice
// squad deal as their contract (a total below this season's cap hit). Sets it to the 1-year minimum. Returns the names.
function repairPsActiveContracts(data) {
  const year = currentLeagueYear();
  const fixed = [];
  for (const team of Object.values(data.teams || {})) for (const player of team.roster || []) {
    const entry = seasonEntry(player, year);
    const c = player.contract;
    if (!entry || !isPlayerOnSeason(player, year) || isPracticeSquad(entry) || !c || c.length !== 1) continue;
    if (!(entry.psEarned !== undefined || entry.joinedWeek !== undefined)) continue;
    if (!(Number(c.totalValue) > 0 && c.totalValue < (entry.baseSalary || 0)) || c.signingBonus || c.guaranteed) continue;
    const amount = psActiveContract(data, player, entry, year, { includeEarned: false }).amount;
    if (!(amount > c.totalValue)) continue;
    player.contract = { ...c, totalValue: amount };
    fixed.push(player.name);
  }
  return fixed;
}
const psOfferYear = () => (seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0]);
function psOfferPlayer(data, offer) {
  const year = psOfferYear();
  const player = data.teams[offer.fromTeam]?.roster.find((p) => p.id === offer.playerId);
  if (!player || !isPlayerOnSeason(player, year) || !isPracticeSquad(seasonEntry(player, year))) return null;
  return { player, entry: seasonEntry(player, year), year };
}

// A team tries to sign another team's practice squad player. Returns the offer or { error }.
function makePsOffer(data, fromTeam, playerId, toTeam) {
  if (fromTeam === toTeam) return { error: "A team can't sign its own practice squad player this way. Use Sign To Active Roster on its sheet." };
  const year = psOfferYear();
  const player = data.teams[fromTeam]?.roster.find((p) => p.id === playerId);
  if (!player || !isPlayerOnSeason(player, year) || !isPracticeSquad(seasonEntry(player, year))) return { error: "That player isn't on a practice squad anymore." };
  if (reserveFutureSigned(player, year)) return { error: `${player.name} is signed to a ${year + 1} reserve/future contract with the ${teamName(fromTeam)}, so he can't be signed away.` };
  const open = pendingPsOffers(data).find((o) => o.playerId === playerId && o.fromTeam === fromTeam);
  if (open) return { error: `The ${teamName(open.toTeam)} already have an offer out to ${player.name}. ${teamName(fromTeam)} have until it runs out to match.` };
  if (!Array.isArray(data.psOffers)) data.psOffers = [];
  if (data.psOffers.length >= 3000) data.psOffers = data.psOffers.filter((o) => o.status === "pending").concat(data.psOffers.filter((o) => o.status !== "pending").slice(-2000));
  const now = new Date();
  const offer = { id: newRecordId("psoffer"), playerId, playerName: player.name, position: seasonEntry(player, year).position || "", fromTeam, toTeam,
    createdAt: now.toISOString(), expiresAt: new Date(now.getTime() + psMatchHours * 3600000).toISOString(), status: "pending" };
  data.psOffers.push(offer);
  return offer;
}

// His team matches: he signs to its active roster on the 1-year prorated minimum (plus PS pay already earned).
function matchPsOffer(data, offer) {
  const found = psOfferPlayer(data, offer);
  offer.resolvedAt = new Date().toISOString();
  if (!found) { offer.status = "withdrawn"; return `${offer.playerName} isn't on the ${offer.fromTeam} practice squad anymore, so the offer was closed.`; }
  const { player, entry, year } = found;
  const contract = psActiveContract(data, player, entry, year);
  applyActiveMinimum(player, entry, year, contract, data);
  offer.status = "matched";
  const pos = entry.position ? ` (${entry.position})` : "";
  logTransaction(data, { type: "signing", teams: [offer.fromTeam], player: player.name, auto: true,
    details: `${teamName(offer.fromTeam)} matched the ${teamName(offer.toTeam)}' offer and signed ${player.name}${pos} from their practice squad to the active roster: 1-year minimum, ${contract.math}.` });
  return `${teamName(offer.fromTeam)} matched and signed ${player.name} to their active roster.`;
}

// Not matched (time ran out, or his team let him go): he leaves the practice squad for the other team's active roster.
// The practice squad pay his old team already paid stays on its books as dead cap.
function completePsOffer(data, offer) {
  const found = psOfferPlayer(data, offer);
  offer.resolvedAt = new Date().toISOString();
  if (!found) { offer.status = "withdrawn"; return `${offer.playerName} isn't on the ${offer.fromTeam} practice squad anymore, so the offer was closed.`; }
  const { player, entry, year } = found;
  const oldTeam = data.teams[offer.fromTeam];
  const earned = psActiveContract(data, player, entry, year).earned;
  if (earned && Array.isArray(oldTeam.deadCap[year])) {
    oldTeam.deadCap[year].push({ id: newRecordId("dead-cap"), playerName: player.name, position: entry.position || "", transaction: "release",
      transactionYear: year, amount: earned, date: new Date().toISOString() });
  }
  player.activeSeasons = player.activeSeasons.filter((y) => y !== year);
  if (!player.activeSeasons.length) oldTeam.roster = oldTeam.roster.filter((p) => p !== player);
  const signed = { id: newRecordId("player"), name: player.name, activeSeasons: [],
    seasons: Object.fromEntries(seasons.map((y) => [y, emptySeasonData()])) };
  if (player.experience !== null && player.experience !== undefined) signed.experience = player.experience;
  if (player.profile) signed.profile = player.profile;
  if (player.birthDate) signed.birthDate = player.birthDate;
  const contract = psActiveContract(data, signed, entry, year, { includeEarned: false });
  applyActiveMinimum(signed, entry, year, contract, data);
  // Signed off another team's practice squad: he stays on the new team's active roster for 3 weeks (this one counts).
  if (inRegularSeasonOrLater(data)) signed.seasons[year].psProtectedUntil = leagueCurrentWeek(data).week + psProtectionWeeks;
  data.teams[offer.toTeam].roster.push(signed);
  offer.status = "signed";
  const pos = entry.position ? ` (${entry.position})` : "";
  logTransaction(data, { type: "signing", teams: [offer.toTeam, offer.fromTeam], player: player.name, auto: true,
    details: `${teamName(offer.toTeam)} signed ${player.name}${pos} off the ${teamName(offer.fromTeam)} practice squad: 1-year minimum, ${contract.math}.` });
  return `${player.name} signed with the ${teamName(offer.toTeam)} off the ${teamName(offer.fromTeam)} practice squad.`;
}

// Offers whose 24 hours are up and weren't matched go through. Run when a page with practice squads loads.
function processExpiredPsOffers(data, now = Date.now()) {
  return pendingPsOffers(data).filter((o) => Date.parse(o.expiresAt) <= now).map((o) => completePsOffer(data, o));
}


// ---- Insider Wire: custom reporters and posts (on top of the automatic ones) ----
// data.insiderReporters = [{ id, name, handle, color, photo? (small data: URL or https URL) }]
// data.insiderPosts = [{ id, reporterId, text, teams: [teamId], createdAt, date }]
const validReporterFields = (r) => r && typeof r.name === "string" && r.name.trim() && r.name.length <= 40 &&
  typeof r.handle === "string" && r.handle.length <= 30 && typeof r.color === "string" && /^#[0-9a-f]{6}$/i.test(r.color) &&
  (r.photo === undefined || (typeof r.photo === "string" && r.photo.length <= 200000 && /^(data:image\/(png|jpeg|webp);base64,|https:\/\/)/.test(r.photo)));

// League History › Previous Drafts: the league's own draft results, by year (a year without any falls back to the real
// NFL draft in nfl-drafts.js). [{ id, year, round, pick, teamId, player, position?, college?, compensatory?, roundManual?, fromTeam? }] (fromTeam: the team a traded pick came from)
function validDraftHistory(list) {
  if (list === undefined) return true;
  return Array.isArray(list) && list.length <= 6000 && list.every((d) => d && typeof d.id === "string" && d.id &&
    isIntegerInRange(d.year, 1936, 2100) && isIntegerInRange(d.round, 1, 20) && isIntegerInRange(d.pick, 1, 400) &&
    nflTeams.some(({ id }) => id === d.teamId) && typeof d.player === "string" && d.player.trim() && d.player.length <= 70 &&
    (d.position === undefined || (typeof d.position === "string" && d.position.length <= 10)) &&
    (d.college === undefined || (typeof d.college === "string" && d.college.length <= 80)) &&
    (d.compensatory === undefined || typeof d.compensatory === "boolean") && (d.roundManual === undefined || typeof d.roundManual === "boolean") &&
    (d.fromTeam === undefined || nflTeams.some(({ id }) => id === d.fromTeam)) && (d.poolId === undefined || typeof d.poolId === "string") &&
    (d.collegeStats === undefined || (typeof d.collegeStats === "string" && d.collegeStats.length <= 200)));
}

// Season Information › Draft: the order of picks for a draft and the pool of prospects to pick from.
// draftLive = the year whose draft is live (shows the draft ticker on every page, draft-ticker.js).
// draftOrder = [{ year, pick, round, teamId, fromTeam?, compensatory?, skipped? }] (skipped: ran out the pick clock); draftPool = [{ id, year, name, position?, college?, rank? }]
function validDraftOrder(list) {
  if (list === undefined) return true;
  const team = (id) => nflTeams.some((t) => t.id === id);
  return Array.isArray(list) && list.length <= 2000 && list.every((d) => d && isIntegerInRange(d.year, 1936, 2100) &&
    isIntegerInRange(d.pick, 1, 400) && isIntegerInRange(d.round, 1, 20) && team(d.teamId) &&
    (d.fromTeam === undefined || team(d.fromTeam)) && (d.compensatory === undefined || typeof d.compensatory === "boolean") &&
    (d.skipped === undefined || typeof d.skipped === "boolean") && (d.pickId === undefined || typeof d.pickId === "string"));
}
// Draft-day trades of picks in a draft's order: [{ id, year, pick, round, fromTeam, toTeam, at }] (fromTeam = the team
// that gave the pick up). The draft ticker shows each one as a TRADE header for a few seconds.
function validDraftTrades(list) {
  if (list === undefined) return true;
  const team = (id) => nflTeams.some((t) => t.id === id);
  return Array.isArray(list) && list.length <= 2000 && list.every((t) => t && typeof t.id === "string" && isIntegerInRange(t.year, 1936, 2100) &&
    isIntegerInRange(t.pick, 1, 400) && isIntegerInRange(t.round, 1, 20) && team(t.fromTeam) && team(t.toTeam) && typeof t.at === "string" &&
    (t.gets === undefined || (t.gets && typeof t.gets === "object" && Object.entries(t.gets).every(([id, list]) => team(id) && Array.isArray(list) && list.length <= 6 && list.every((x) => typeof x === "string" && x.length <= 60)))));
}

// A draft's order, with each open pick's team taken from Draft Pick Manager (the linked pick's current owner), so trades
// made anywhere — a team's trade builder, Pending Trades, Draft Pick Manager or the draft room — show up in the draft.
// Picks already made keep the team that made them.
function draftOrderFor(data, year) {
  const made = new Set((data.draftHistory || []).filter((d) => d.year === year).map((d) => d.pick));
  return (data.draftOrder || []).filter((d) => d.year === year).sort((a, b) => a.pick - b.pick).map((slot) => {
    const asset = slot.pickId && !made.has(slot.pick) ? (data.picks || []).find((p) => p.id === slot.pickId) : null;
    if (!asset) return { ...slot };
    const out = { ...slot, teamId: asset.currentOwner };
    if (asset.currentOwner !== asset.originalTeam) out.fromTeam = asset.originalTeam; else delete out.fromTeam;
    return out;
  });
}

// Ties every pick in a draft's order to its Draft Pick Manager pick (data.picks), creating any that don't exist yet,
// and makes each pick's owner match the order. Run after the order is set.
function linkDraftOrderToPicks(data, year) {
  data.picks = data.picks || [];
  const used = new Set();
  for (const slot of (data.draftOrder || []).filter((d) => d.year === year).sort((a, b) => a.pick - b.pick)) {
    const original = slot.fromTeam || slot.teamId;
    let asset = slot.pickId && data.picks.find((p) => p.id === slot.pickId && p.year === year);
    if (!asset) asset = data.picks.find((p) => !used.has(p.id) && p.year === year && p.round === slot.round && p.originalTeam === original && Boolean(p.compensatory) === Boolean(slot.compensatory));
    if (!asset) {
      asset = { id: newRecordId("pick"), year, round: slot.round, originalTeam: original, currentOwner: slot.teamId };
      if (slot.compensatory) asset.compensatory = true;
      data.picks.push(asset);
    }
    used.add(asset.id);
    slot.pickId = asset.id;
    asset.currentOwner = slot.teamId;
  }
}

// True once a Draft Pick Manager pick has been used to make a selection in the draft (it can't be traded after that).
function pickUsedInDraft(data, pick) {
  const slot = (data.draftOrder || []).find((d) => d.pickId === pick.id);
  return Boolean(slot && (data.draftHistory || []).some((d) => d.year === slot.year && d.pick === slot.pick));
}
// The overall pick number of a Draft Pick Manager pick, once it has a place in a draft order.
function draftSlotForPick(data, pick) {
  return (data.draftOrder || []).find((d) => d.pickId === pick.id) || null;
}

// Moves a not-yet-made pick in a draft's order to another team and logs it as a draft-day trade. Also keeps the
// matching Draft Pick Manager pick (data.picks) in step. Returns the trade, or null if there's no such open pick.
function tradeDraftOrderPick(data, year, pickNumber, toTeam, gets = null) {
  const slot = (data.draftOrder || []).find((d) => d.year === year && d.pick === pickNumber);
  const linked = slot?.pickId && (data.picks || []).find((p) => p.id === slot.pickId);
  if (slot && linked) { slot.teamId = linked.currentOwner; if (linked.currentOwner !== linked.originalTeam) slot.fromTeam = linked.originalTeam; else delete slot.fromTeam; }
  if (!slot || slot.teamId === toTeam || (data.draftHistory || []).some((d) => d.year === year && d.pick === pickNumber)) return null;
  const original = slot.fromTeam || slot.teamId;
  const trade = { id: newRecordId("draft-trade"), year, pick: slot.pick, round: slot.round, fromTeam: slot.teamId, toTeam, at: new Date().toISOString() };
  // What each side gets: the whole trade when it came through Pending Trades, otherwise just this pick.
  trade.gets = gets ? Object.fromEntries(Object.entries(gets).map(([team, list]) => [team, list.slice(0, 6)])) :
    { [toTeam]: [`${year} Rd ${slot.round}${slot.compensatory ? "*" : ""} · No. ${slot.pick}`] };
  slot.teamId = toTeam;
  if (toTeam === original) delete slot.fromTeam; else slot.fromTeam = original;
  const asset = (slot.pickId && (data.picks || []).find((p) => p.id === slot.pickId)) ||
    (data.picks || []).find((p) => p.year === year && p.round === slot.round && p.originalTeam === original && Boolean(p.compensatory) === Boolean(slot.compensatory));
  if (asset) asset.currentOwner = toTeam;
  data.draftTrades = [...(data.draftTrades || []), trade].slice(-2000);
  return trade;
}

// Final regular-season records entered by hand (Season Information › Draft › Draft setup): { [year]: { [teamId]: { w, l, t } } }.
function validSeasonRecords(records) {
  if (records === undefined) return true;
  if (!records || typeof records !== "object" || Array.isArray(records)) return false;
  return Object.entries(records).every(([year, row]) => isIntegerInRange(Number(year), 1990, 2100) && row && typeof row === "object" && !Array.isArray(row) &&
    Object.entries(row).every(([id, r]) => nflTeams.some((t) => t.id === id) && r && ["w", "l", "t"].every((k) => isIntegerInRange(r[k] ?? 0, 0, 20))));
}
// The league's first season: the earliest season it has its own history for (salary-spending records, a Super Bowl
// entered with its GM, entered season records or the standings). Seasons before it are real NFL history.
function leagueFirstSeason(data) {
  const years = [
    ...Object.keys(data.spendingHistory || {}).map(Number),
    ...(data.championships || []).filter((c) => c.gm).map((c) => c.season),
    ...Object.keys(data.seasonRecords || {}).map(Number),
    data.standings?.season,
  ].filter((y) => Number.isInteger(y) && y >= 1990);
  return years.length ? Math.min(...years) : currentLeagueYear();
}
// ---- Owner history: who ran each team each league season, and each owner's all-time totals ----
// data.ownerHistory = { [season]: { [teamId]: [names] } }: the people who ran a team that season (owners, GMs and
// commissioners with that team). A season with nothing entered for a team uses the team's current staff (League
// Members). Starting the next league year saves the finished season's staff here, so later changes don't rewrite it.
const ownerRoles = ["Commissioner", "Co-Commissioner", "Owner", "General Manager"];
function validOwnerHistory(history) {
  if (history === undefined) return true;
  if (!history || typeof history !== "object" || Array.isArray(history)) return false;
  return Object.entries(history).every(([year, row]) => isIntegerInRange(Number(year), 1990, 2100) && row && typeof row === "object" && !Array.isArray(row) &&
    Object.entries(row).every(([id, names]) => nflTeams.some((t) => t.id === id) && Array.isArray(names) && names.length <= 6 &&
      names.every(validStaffEntry)));
}
// A name, or { name, from, to, w, l, t } for someone who ran the team for part of a season (weeks from–to, and their
// record over those weeks if the site has no box scores for them).
function validStaffEntry(e) {
  if (typeof e === "string") return Boolean(e.trim()) && e.length <= memberTextLimits.name;
  if (!e || typeof e !== "object" || typeof e.name !== "string" || !e.name.trim() || e.name.length > memberTextLimits.name) return false;
  if ((e.from !== undefined && !isIntegerInRange(e.from, 1, 22)) || (e.to !== undefined && !isIntegerInRange(e.to, 1, 22)) || (e.from && e.to && e.from > e.to)) return false;
  return ["w", "l", "t"].every((k) => e[k] === undefined || isIntegerInRange(e[k], 0, 20)) &&
    (e.pw === undefined || isIntegerInRange(e.pw, 0, 4)) && (e.pl === undefined || isIntegerInRange(e.pl, 0, 1));
}
const staffEntryObject = (e) => (typeof e === "string" ? { name: e } : e);
const staffEntryName = (e) => staffEntryObject(e).name;
// For the Members page box: "Name", "Name wk 1-6", "Name wk 1-6 3-3", "Name 12-5 po 2-1" (po: their playoff record).
function staffEntryText(e) {
  const o = staffEntryObject(e);
  const weeks = o.from || o.to ? ` wk ${o.from || 1}-${o.to || 18}` : "";
  const rec = o.w !== undefined ? ` ${o.w}-${o.l || 0}${o.t ? `-${o.t}` : ""}` : "";
  const po = o.pw !== undefined ? ` po ${o.pw}-${o.pl || 0}` : "";
  return `${o.name}${weeks}${rec}${po}`;
}
function parseStaffEntry(text) {
  let t = String(text).trim(), po = null;
  const pm = t.match(/\s+(?:po|playoffs?)\s*:?\s*(\d)\s*[-–]\s*(\d)\s*$/i);
  if (pm) { po = { pw: Number(pm[1]), pl: Number(pm[2]) }; t = t.slice(0, pm.index); }
  const m = t.match(/^(.*?)(?:\s+(?:wk|wks|week|weeks)\.?\s*(\d{1,2})\s*[-–]\s*(\d{1,2}))?(?:\s+(\d{1,2})\s*[-–]\s*(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?)?$/i);
  if (!m || !m[1].trim()) return null;
  const e = { name: m[1].trim() };
  if (m[2]) { e.from = Number(m[2]); e.to = Number(m[3]); }
  if (m[4]) { e.w = Number(m[4]); e.l = Number(m[5]); e.t = Number(m[6] || 0); }
  if (po) Object.assign(e, po);
  return Object.keys(e).length === 1 ? e.name : e;
}
// data.playoffTeams = { [season]: [teamIds] }: the playoff field for a past league season, entered on the Members page.
function validPlayoffTeams(list) {
  if (list === undefined) return true;
  if (!list || typeof list !== "object" || Array.isArray(list)) return false;
  return Object.entries(list).every(([year, ids]) => isIntegerInRange(Number(year), 1990, 2100) && Array.isArray(ids) && ids.length <= 32 &&
    new Set(ids).size === ids.length && ids.every((id) => nflTeams.some((t) => t.id === id)));
}
// data.playoffResults = { [season]: { [teamId]: { w, l } } }: a past league season's playoff wins and losses, entered on
// the Members page when the site has no playoff box scores for it.
function validPlayoffResults(list) {
  if (list === undefined) return true;
  if (!list || typeof list !== "object" || Array.isArray(list)) return false;
  return Object.entries(list).every(([year, row]) => isIntegerInRange(Number(year), 1990, 2100) && row && typeof row === "object" && !Array.isArray(row) &&
    Object.entries(row).every(([id, r]) => nflTeams.some((t) => t.id === id) && r && isIntegerInRange(r.w ?? 0, 0, 4) && isIntegerInRange(r.l ?? 0, 0, 1)));
}
// A team's playoff record for a league season: entered results, else its playoff box scores, plus the Super Bowl from
// the Super Bowls page when there's no box score for it. null when the team has no playoff games on record.
function teamPlayoffRecord(data, teamId, season, games = null) {
  const entered = data.playoffResults?.[season]?.[teamId];
  if (entered) return { w: entered.w || 0, l: entered.l || 0 };
  if (!games) { try { games = archivedGames(data); } catch { games = []; } }
  let r = null, hadBowlGame = false;
  for (const g of games) {
    if (g.season !== season || !(g.week > 18) || (g.away !== teamId && g.home !== teamId)) continue;
    r ||= { w: 0, l: 0 };
    const mine = g.away === teamId ? g.awayScore : g.homeScore, theirs = g.away === teamId ? g.homeScore : g.awayScore;
    if (mine > theirs) r.w += 1; else if (mine < theirs) r.l += 1;
    if (g.week === 22) hadBowlGame = true;
  }
  const bowl = (data.championships || []).find((c) => c.season === season && (c.champion === teamId || c.runnerUp === teamId));
  if (bowl && !hadBowlGame) { r ||= { w: 0, l: 0 }; if (bowl.champion === teamId) r.w += 1; else r.l += 1; }
  return r;
}
// A team from pasted text: its code (DET), full name (Detroit Lions), nickname (Lions) or city (Detroit).
function teamIdFromText(text) {
  const t = String(text || "").trim().toLowerCase().replace(/[^a-z0-9 .]/g, "").replace(/\s+/g, " ");
  if (!t) return null;
  const aliases = { lar: "LAR", la: "LAR", stl: "LAR", oak: "LV", sd: "LAC", wsh: "WAS", jac: "JAX", gnb: "GB", kan: "KC", nwe: "NE", nor: "NO", sfo: "SF", tam: "TB", lvr: "LV" };
  const byId = nflTeams.find((x) => x.id.toLowerCase() === t)?.id || aliases[t];
  if (byId) return byId;
  const full = nflTeams.find((x) => x.name.toLowerCase() === t);
  if (full) return full.id;
  const nick = nflTeams.filter((x) => x.name.toLowerCase().split(" ").pop() === t.split(" ").pop());
  if (nick.length === 1) return nick[0].id;
  const city = nflTeams.filter((x) => x.name.toLowerCase().startsWith(`${t} `));
  return city.length === 1 ? city[0].id : null;
}
function currentTeamStaff(data, teamId) {
  return (data.members || []).filter((m) => m.teamId === teamId && (m.role || m.roles?.length ? memberRoleList(m).some((r) => ownerRoles.includes(r)) : true)).map((m) => m.name);
}
// Entries (names or part-season objects) for a team's season; teamStaffFor gives just the names.
function teamStaffEntries(data, teamId, season) {
  return data.ownerHistory?.[season]?.[teamId] || currentTeamStaff(data, teamId);
}
function teamStaffFor(data, teamId, season) {
  return teamStaffEntries(data, teamId, season).map(staffEntryName);
}
// The league's current season (the standings', else the league year).
const leagueCurrentSeason = (data) => data.standings?.season || currentLeagueYear();
// Teams that made the playoffs in a league season: a playoff box score, a Super Bowl entry, or this season's seeds.
function leaguePlayoffTeams(data, season, games = null) {
  if (!games) { try { games = archivedGames(data); } catch { games = []; } }
  const teams = new Set();
  for (const g of games) if (g.season === season && g.week > 18) { teams.add(g.away); teams.add(g.home); }
  for (const c of data.championships || []) if (c.season === season) { teams.add(c.champion); if (c.runnerUp) teams.add(c.runnerUp); }
  for (const id of data.playoffTeams?.[season] || []) teams.add(id);
  for (const id of Object.keys(data.playoffResults?.[season] || {})) teams.add(id);
  if (data.playoffSeeds?.season === season) for (const id of [...(data.playoffSeeds.AFC || []), ...(data.playoffSeeds.NFC || [])]) teams.add(id);
  teams.delete(undefined);
  return teams;
}
// Every owner's league totals (league seasons only): regular-season record, playoff trips, Super Bowl trips and titles.
// A Super Bowl entered with its GM also credits that GM's title if they aren't on the team's staff for that season.
function ownerRecords(data) {
  const first = leagueFirstSeason(data), last = leagueCurrentSeason(data);
  let games = [];
  try { games = archivedGames(data); } catch { games = []; }
  const byName = new Map();
  const rowFor = (name) => {
    const key = name.trim().toLowerCase();
    if (!byName.has(key)) byName.set(key, { name: name.trim(), teams: new Set(), seasons: new Set(), w: 0, l: 0, t: 0, trips: 0, pw: 0, pl: 0, bowls: 0, titles: 0, titleYears: [], log: [] });
    return byName.get(key);
  };
  for (let season = first; season <= last; season += 1) {
    const playoff = leaguePlayoffTeams(data, season, games);
    const bowl = (data.championships || []).find((c) => c.season === season);
    for (const { id } of nflTeams) {
      const staff = teamStaffEntries(data, id, season).map(staffEntryObject);
      if (!staff.length) continue;
      const teamRecord = seasonRecordFor(data, id, season);
      for (const entry of staff) {
        const { name } = entry;
        const part = entry.from || entry.to;
        // Someone who ran the team for part of the season: their entered record, else the box scores in their weeks.
        let found = teamRecord;
        if (entry.w !== undefined) found = { w: entry.w, l: entry.l || 0, t: entry.t || 0 };
        else if (part) {
          found = null;
          for (const g of games) {
            if (g.season !== season || !(g.week >= (entry.from || 1) && g.week <= Math.min(entry.to || 18, 18)) || (g.away !== id && g.home !== id)) continue;
            found ||= { w: 0, l: 0, t: 0 };
            const mine = g.away === id ? g.awayScore : g.homeScore, theirs = g.away === id ? g.homeScore : g.awayScore;
            found[mine > theirs ? "w" : mine < theirs ? "l" : "t"] += 1;
          }
        }
        const r = found || { w: 0, l: 0, t: 0 };
        const row = rowFor(name);
        row.teams.add(id); row.seasons.add(season);
        row.w += r.w; row.l += r.l; row.t += r.t;
        // Playoffs and Super Bowls go to whoever had the team at the end of the regular season.
        const atEnd = !part || (entry.to || 18) >= 18;
        // A playoff record typed for the person ("po 2-1") is theirs; otherwise the team's goes to its week-18 staff.
        const ownPo = entry.pw !== undefined ? { w: entry.pw, l: entry.pl || 0 } : null;
        const made = Boolean(ownPo) || (atEnd && playoff.has(id)), inBowl = atEnd && bowl && (bowl.champion === id || bowl.runnerUp === id), won = atEnd && bowl?.champion === id;
        const pr = ownPo || (made ? teamPlayoffRecord(data, id, season, games) : null);
        if (made) { row.trips += 1; if (pr) { row.pw += pr.w; row.pl += pr.l; } }
        if (inBowl) row.bowls += 1;
        if (won) { row.titles += 1; row.titleYears.push(season); }
        row.log.push({ season, teamId: id, ...r, noRecord: !found, playoffRecord: pr, weeks: part ? `wk ${entry.from || 1}-${entry.to || 18}` : "", playoffs: made, bowl: Boolean(inBowl), title: Boolean(won) });
      }
    }
    if (bowl?.gm && !teamStaffFor(data, bowl.champion, season).some((n) => n.trim().toLowerCase() === bowl.gm.trim().toLowerCase())) {
      const row = rowFor(bowl.gm);
      row.teams.add(bowl.champion); row.titles += 1; row.titleYears.push(season); row.bowls += 1; row.trips += 1; row.pw += 1;
    }
  }
  return [...byName.values()];
}

// A team's record for a season: entered records, else the standings if they're for that season, else its games on record.
function seasonRecordFor(data, teamId, season) {
  const entered = data.seasonRecords?.[season]?.[teamId];
  if (entered) return { w: entered.w || 0, l: entered.l || 0, t: entered.t || 0 };
  if (data.standings?.season === season && data.standings.teams?.[teamId]) { const r = data.standings.teams[teamId]; return { w: r.w || 0, l: r.l || 0, t: r.t || 0 }; }
  let r = null;
  try {
    for (const g of archivedGames(data)) {
      if (g.season !== season || (g.week && g.week > 18) || (g.away !== teamId && g.home !== teamId)) continue;
      r ||= { w: 0, l: 0, t: 0 };
      const mine = g.away === teamId ? g.awayScore : g.homeScore, theirs = g.away === teamId ? g.homeScore : g.awayScore;
      r[mine > theirs ? "w" : mine < theirs ? "l" : "t"] += 1;
    }
  } catch { r = null; }
  return r;
}

// ---- Betting (sidebar › Betting): odds board, play-money bets and pick'em ----
// Odds are worked out from this season's box scores: each team's points for/against per game, with 1.5 points for home
// field. data.bets = [{ id, season, week, game: "AWAY@HOME", member, type: "spread"|"ml"|"total", side: teamId|"over"|"under",
// line?, odds, stake, placedAt }] (the line and price at the time of the bet); data.pickem = [{ season, week, game, member,
// pick: teamId }]; data.bettingSettings = { startingBalance }. Bets and picks settle from the box score of that game.
const bettingDefaultBalance = 1000;
const bettingHomeEdge = 1.5;
const bettingSpreadSd = 13.5; // points: how much NFL results vary around the spread
function validBetting(data) {
  const team = (id) => nflTeams.some((t) => t.id === id);
  const gameKey = (g) => typeof g === "string" && /^[A-Z]{2,3}@[A-Z]{2,3}$/.test(g);
  if (data.bets !== undefined && !(Array.isArray(data.bets) && data.bets.length <= 20000 && data.bets.every((b) => b && typeof b.id === "string" &&
      isIntegerInRange(b.season, 2000, 2100) && isIntegerInRange(b.week, 1, 22) && gameKey(b.game) && typeof b.member === "string" &&
      ["spread", "ml", "total"].includes(b.type) && (team(b.side) || b.side === "over" || b.side === "under") &&
      (b.line === undefined || (typeof b.line === "number" && Math.abs(b.line) <= 200)) && Number.isInteger(b.odds) && Math.abs(b.odds) >= 100 && Math.abs(b.odds) <= 100000 &&
      isIntegerInRange(b.stake, 1, 100000000) && validBetRefund(b)))) return false;
  if (data.pickem !== undefined && !(Array.isArray(data.pickem) && data.pickem.length <= 50000 && data.pickem.every((p) => p &&
      isIntegerInRange(p.season, 2000, 2100) && isIntegerInRange(p.week, 1, 22) && gameKey(p.game) && typeof p.member === "string" && team(p.pick)))) return false;
  if (data.bettingSettings !== undefined && !(data.bettingSettings && typeof data.bettingSettings === "object" &&
      (data.bettingSettings.startingBalance === undefined || isIntegerInRange(data.bettingSettings.startingBalance, 0, 100000000)) &&
      validBettingBlocks(data.bettingSettings.blocks))) return false;
  return true;
}
// ---- Commissioner controls: refunds and blocked bets ----
// A refunded bet (play money) keeps its record with refunded: ISO time (and refundedBy: name); it settles as a push, so
// the stake comes back and it counts for nothing. NB¥ bets are refunded by the nbn.today server (cancel).
const validBetRefund = (b) => (b.refunded === undefined || (typeof b.refunded === "string" && b.refunded.length <= 40)) &&
  (b.refundedBy === undefined || (typeof b.refundedBy === "string" && b.refundedBy.length <= 80));
// data.bettingSettings.blocks = { types: [type ids], games: ["season:week:AWAY@HOME"], markets: [futures market ids] }:
// the commissioner can stop new bets of a kind, on one game, or on one futures market. Bets already placed stand.
const bettingBlockTypes = [
  ["all", "All betting", "Every kind of bet below"],
  ["spread", "Spreads", "Weekly games"],
  ["ml", "Moneylines", "Weekly games"],
  ["total", "Totals (over/under)", "Weekly games"],
  ["parlay", "Parlays", "Weekly games"],
  ["fut-team", "Futures: Super Bowl & conference champions", "Team futures"],
  ["fut-div", "Futures: division winners", "Team futures"],
  ["fut-award", "Futures: awards (MVP, OPOY, DPOY)", "Player futures"],
  ["fut-leader", "Futures: stat leaders (yards, sacks)", "Player futures"]
];
function validBettingBlocks(b) {
  if (b === undefined) return true;
  const ids = new Set(bettingBlockTypes.map(([id]) => id));
  const list = (x, ok, max) => x === undefined || (Array.isArray(x) && x.length <= max && x.every(ok));
  return Boolean(b) && typeof b === "object" && !Array.isArray(b) &&
    list(b.types, (t) => ids.has(t), 20) &&
    list(b.games, (g) => typeof g === "string" && /^\d{4}:\d{1,2}:[A-Z]{2,3}@[A-Z]{2,3}$/.test(g), 2000) &&
    list(b.markets, (m) => typeof m === "string" && m.length <= 60, 200);
}
const bettingGameBlockKey = (season, week, game) => `${season}:${week}:${game}`;
const futuresMarketType = (market) => (market === "sb" || market.startsWith("conf-") ? "fut-team" : market.startsWith("div-") ? "fut-div" :
  market.startsWith("award-") ? "fut-award" : market.startsWith("lead-") ? "fut-leader" : "");
// Why a new bet isn't allowed ("" when it is). bet: { type: spread|ml|total|parlay|future, season, week, game, market }.
// A parlay is checked as "parlay" and leg by leg (each leg's type and game).
function bettingBlocked(data, bet) {
  const b = data.bettingSettings?.blocks;
  if (!b) return "";
  const label = (id) => bettingBlockTypes.find(([t]) => t === id)?.[1] || id;
  const types = new Set(b.types || []);
  if (types.has("all")) return "The commissioner has paused all betting.";
  if (bet.type === "future") {
    const kind = futuresMarketType(bet.market || "");
    if (types.has(kind)) return `The commissioner has blocked ${label(kind).replace(/^Futures: /, "futures on ")}.`;
    if ((b.markets || []).includes(bet.market)) return "The commissioner has blocked this market.";
    return "";
  }
  if (types.has(bet.type)) return `The commissioner has blocked ${label(bet.type).toLowerCase()}.`;
  if (bet.game && (b.games || []).includes(bettingGameBlockKey(bet.season, bet.week, bet.game))) return `The commissioner has blocked betting on ${bet.game.replace("@", " @ ")}.`;
  for (const l of bet.legs || []) {
    const why = bettingBlocked(data, { ...l, season: bet.season, week: bet.week });
    if (why) return why;
  }
  return "";
}
const bettingGameKey = (away, home) => `${away}@${home}`;
// Points for/against per game for each team this season, from games before the given week.
function bettingRatings(data, season, beforeWeek) {
  const r = Object.fromEntries(nflTeams.map(({ id }) => [id, { pf: 0, pa: 0, g: 0 }]));
  for (const g of archivedGames(data)) {
    if (g.season !== season || !g.week || g.week >= beforeWeek || g.week > 18) continue;
    if (r[g.away]) { r[g.away].pf += g.awayScore; r[g.away].pa += g.homeScore; r[g.away].g += 1; }
    if (r[g.home]) { r[g.home].pf += g.homeScore; r[g.home].pa += g.awayScore; r[g.home].g += 1; }
  }
  return r;
}
const bettingNormal = (z) => { // standard normal CDF
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp(-z * z / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
};
const bettingAmerican = (p) => { // a fair price with a little house edge, rounded to 5
  const q = Math.min(0.97, Math.max(0.03, p * 1.025));
  const odds = q >= 0.5 ? -(100 * q) / (1 - q) : (100 * (1 - q)) / q;
  const r = Math.round(odds / 5) * 5;
  return Math.abs(r) < 105 ? (r < 0 ? -105 : 105) : r;
};
// { spread (home's line, negative = home favored), total, mlAway, mlHome, pHome } for one matchup.
function bettingOdds(data, season, week, away, home) {
  const r = bettingRatings(data, season, week);
  const per = (t, k, fallback) => (r[t].g ? r[t][k] / r[t].g : fallback);
  const net = (t) => per(t, "pf", 22) - per(t, "pa", 22);
  const margin = (net(home) - net(away)) / 2 + bettingHomeEdge; // expected home margin
  const spread = -Math.round(margin * 2) / 2 || -0.5;
  const total = Math.max(30, Math.round(((per(home, "pf", 22) + per(away, "pa", 22)) / 2 + (per(away, "pf", 22) + per(home, "pa", 22)) / 2) * 2) / 2);
  const pHome = bettingNormal(margin / bettingSpreadSd);
  return { spread, total, mlHome: bettingAmerican(pHome), mlAway: bettingAmerican(1 - pHome), pHome };
}
// The final score of a matchup ({ away, home, awayScore, homeScore }), or null if it hasn't been logged.
function bettingResult(data, season, week, away, home) {
  const g = archivedGames(data).find((x) => x.season === season && x.week === week &&
    ((x.away === away && x.home === home) || (x.away === home && x.home === away)));
  if (!g) return null;
  return g.away === away ? { awayScore: g.awayScore, homeScore: g.homeScore } : { awayScore: g.homeScore, homeScore: g.awayScore };
}
const bettingProfit = (stake, odds) => Math.floor(odds > 0 ? (stake * odds) / 100 : (stake * 100) / -odds);
// "won" | "lost" | "push" | "open" for a bet, with its profit (negative when lost).
function bettingSettle(data, bet) {
  if (bet.refunded) return { status: "push", profit: 0, refunded: true };
  const [away, home] = bet.game.split("@");
  const res = bettingResult(data, bet.season, bet.week, away, home);
  if (!res) return { status: "open", profit: 0 };
  const score = { [away]: res.awayScore, [home]: res.homeScore };
  let outcome;
  if (bet.type === "total") {
    const sum = res.awayScore + res.homeScore;
    outcome = sum === bet.line ? "push" : (sum > bet.line) === (bet.side === "over") ? "won" : "lost";
  } else {
    const opp = bet.side === away ? home : away;
    const diff = score[bet.side] + (bet.type === "spread" ? bet.line : 0) - score[opp];
    outcome = diff === 0 ? "push" : diff > 0 ? "won" : "lost";
  }
  return { status: outcome, profit: outcome === "won" ? bettingProfit(bet.stake, bet.odds) : outcome === "lost" ? -bet.stake : 0 };
}
// ---- Pick'em lineups: each member picks 1 QB, 1 RB, 1 WR, 1 TE, 1 FLEX (RB/WR/TE) and 1 D/ST a week ----
// data.lineups = [{ season, week, member, slots: { QB|RB|WR|TE|FLEX: { name, team, pos }, DST: teamId } }]. Scored from the
// box scores (half-point PPR): pass yd 0.04, pass TD 4, INT −2, rush/rec yd 0.1, rush/rec TD 6, reception 0.5.
// D/ST: see pickemDefensePoints (points and yards allowed, sacks, takeaways, TDs).
const pickemSlots = [["QB", ["QB"]], ["RB", ["RB", "HB", "FB"]], ["WR", ["WR"]], ["TE", ["TE"]], ["FLEX", ["RB", "HB", "FB", "WR", "TE"]], ["DST", []]];
function validLineups(list) {
  if (list === undefined) return true;
  const team = (id) => nflTeams.some((t) => t.id === id);
  return Array.isArray(list) && list.length <= 20000 && list.every((l) => l && isIntegerInRange(l.season, 2000, 2100) && isIntegerInRange(l.week, 1, 22) &&
    typeof l.member === "string" && (l.lockedAt === undefined || (typeof l.lockedAt === "string" && l.lockedAt.length <= 40)) && l.slots && typeof l.slots === "object" && Object.entries(l.slots).every(([slot, v]) =>
      slot === "DST" ? team(v) : pickemSlots.some(([k]) => k === slot) && v && typeof v.name === "string" && v.name.length <= 70 && team(v.team) && (v.pos === undefined || (typeof v.pos === "string" && v.pos.length <= 10))));
}
// The box-score game a team played in a week of a season (data.games), or null.
function pickemGame(data, season, week, teamId) {
  return countedGames(data).find((g) => g.week === week && g.teams?.some((t) => t.team === teamId) &&
    (/^\d{4}-\d{2}-\d{2}/.test(g.date || "") ? currentLeagueYear(new Date(`${g.date.slice(0, 10)}T12:00:00`)) : (data.standings?.season || currentLeagueYear())) === season) || null;
}
const pickemRound = (n) => Math.round(n * 100) / 100;
// { points, played, line } for one player slot ({ name, team }).
function pickemPlayerPoints(data, season, week, pick) {
  const game = pickemGame(data, season, week, pick.team);
  if (!game) return { points: 0, played: false, line: "" };
  const found = boxScoreStats(game, pick.name);
  if (!found) return { points: 0, played: true, line: "No stats" };
  const v = found.values, n = (x) => Number(x) || 0;
  const points = n(v.passYds) * 0.04 + n(v.passTd) * 4 - n(v.int) * 2 + n(v.rushYds) * 0.1 + n(v.rushTd) * 6 + n(v.recYds) * 0.1 + n(v.recTd) * 6 + n(v.rec) * 0.5;
  const bits = [];
  if (v.att) bits.push(`${v.cmp}/${v.att}, ${v.passYds} yds, ${v.passTd} TD${v.int ? `, ${v.int} INT` : ""}`);
  if (v.rushYds || v.rushTd) bits.push(`${v.rushYds} rush yds${v.rushTd ? `, ${v.rushTd} TD` : ""}`);
  if (v.rec || v.recYds) bits.push(`${v.rec} rec, ${v.recYds} yds${v.recTd ? `, ${v.recTd} TD` : ""}`);
  return { points: pickemRound(points), played: true, line: bits.join(" · ") };
}
// { points, played, line } for a team defense.
// League D/ST scoring: points allowed (0: 14, 1–6: 10, 7–13: 6, 14–20: 4, 21–27: 2, 28–34: −2, 35+: −4) + total yards
// allowed (under 100: 17, 100–199: 8, 200–299: 3, 300–349: 0, 350–399: −1, 400–449: −3, 450–499: −5, 500–549: −6,
// 550+: −7) + sack 1, INT 2, fumble recovery 2, forced fumble 1, safety 2, blocked kick 2, defensive TD 6, special
// teams (kick/punt return) TD 6, INT and fumble return yards 0.1 each. Tackles and passes defended score 0.
const pickemDstPointsAllowed = [[0, 14], [6, 10], [13, 6], [20, 4], [27, 2], [34, -2], [Infinity, -4]];
const pickemDstYardsAllowed = [[99, 17], [199, 8], [299, 3], [349, 0], [399, -1], [449, -3], [499, -5], [549, -6], [Infinity, -7]];
function pickemDefensePoints(data, season, week, teamId) {
  const game = pickemGame(data, season, week, teamId);
  if (!game) return { points: 0, played: false, line: "" };
  const opp = game.teams.find((t) => t.team !== teamId);
  const lines = (game.players?.defense || []).filter((l) => l.team === teamId);
  const sum = (k, list = lines) => list.reduce((t, l) => t + (Number(l[k]) || 0), 0);
  const sacks = sum("sacks"), ints = sum("int"), fr = sum("fr"), ff = sum("ff"), sfty = sum("sfty"), blk = sum("blk"), tds = sum("td");
  const retYds = sum("intYds") + sum("frYds");
  const stTds = ["kickReturn", "puntReturn"].reduce((t, k) => t + sum("td", (game.players?.[k] || []).filter((l) => l.team === teamId)), 0);
  const pa = opp ? opp.score : 0;
  const paPts = pickemDstPointsAllowed.find(([max]) => pa <= max)[1];
  // Total yards allowed: the opponent's offensive yards from the team stats (passing + rushing when that's all there is).
  const os = opp ? game.teamStats?.[opp.team] : null;
  const ya = Number.isFinite(Number(os?.totalOffense)) && os?.totalOffense !== null ? Number(os.totalOffense)
    : os && Number.isFinite(Number(os.passYds)) && Number.isFinite(Number(os.rushYds)) && os.passYds !== null && os.rushYds !== null ? Number(os.passYds) + Number(os.rushYds) : null;
  const yaPts = ya === null ? 0 : pickemDstYardsAllowed.find(([max]) => ya <= max)[1];
  const points = paPts + yaPts + sacks + ints * 2 + fr * 2 + ff + sfty * 2 + blk * 2 + (tds + stTds) * 6 + retYds * 0.1;
  const bits = [`${pa} pts allowed`, ya === null ? "" : `${ya} yds allowed`, sacks ? `${sacks} sk` : "", ints ? `${ints} INT` : "", fr ? `${fr} FR` : "",
    ff ? `${ff} FF` : "", sfty ? `${sfty} safety` : "", blk ? `${blk} blk` : "", tds ? `${tds} def TD` : "", stTds ? `${stTds} ST TD` : ""].filter(Boolean);
  return { points: pickemRound(points), played: true, line: bits.join(", ") };
}
// A lineup's total and each slot's score.
function pickemLineupPoints(data, lineup) {
  const slots = {};
  let total = 0;
  for (const [slot] of pickemSlots) {
    const pick = lineup?.slots?.[slot];
    if (!pick) continue;
    const s = slot === "DST" ? pickemDefensePoints(data, lineup.season, lineup.week, pick) : pickemPlayerPoints(data, lineup.season, lineup.week, pick);
    slots[slot] = s;
    total += s.points;
  }
  return { total: pickemRound(total), slots };
}

// ---- Pick'em prizes ----
// NB¥100 to each week's top Pick'em score once every game of that week has its box score, and NB¥1,000 to the
// season's top total (the Pick'em season standings, every week) once the Super Bowl's box score is in. Tied winners
// each get the full prize. A score of 0 wins nothing. Each prize has a key that never changes, so whatever pays it
// (the nfl.nbn.today server, which already prices and settles bets with league-core.js) pays each key once.
const pickemWeeklyPrize = 100;
const pickemSeasonPrize = 1000;
const pickemSuperBowlWeek = 22;
// Every game of a week of a season has its box score: all the games on the schedule, or (with no schedule for the
// week) the league has moved past it.
function pickemWeekComplete(data, season, week) {
  const games = allCountedGames(data).filter((g) => Number(g.week) === week && boxSeason(data, g).season === season);
  const scheduled = regularSchedule(data).filter((g) => g.season === season && g.week === week);
  if (!scheduled.length) return games.length > 0 && (season < (data.standings?.season || currentLeagueYear()) || week < leagueCurrentWeek(data).week);
  const logged = new Set(games.map((g) => (g.teams || []).map((t) => t.team).sort().join("|")));
  return scheduled.every((g) => logged.has([g.away, g.home].sort().join("|")));
}
function pickemPrizes(data, season = data.standings?.season || currentLeagueYear()) {
  const lineups = (data.lineups || []).filter((l) => l.season === season);
  const memberName = (id) => (data.members || []).find((m) => m.id === id)?.name || id;
  const top = (rows) => { const best = Math.max(0, ...rows.map((r) => r.points)); return best > 0 ? rows.filter((r) => r.points === best) : []; };
  const prizes = [];
  const totals = new Map();
  for (const week of [...new Set(lineups.map((l) => l.week))].sort((a, b) => a - b)) {
    const rows = lineups.filter((l) => l.week === week).map((l) => ({ member: l.member, points: pickemLineupPoints(data, l).total }));
    for (const r of rows) totals.set(r.member, pickemRound((totals.get(r.member) || 0) + r.points));
    if (!pickemWeekComplete(data, season, week)) continue;
    for (const r of top(rows)) prizes.push({ key: `pickem-${season}-w${week}-${r.member}`, kind: "week", season, week, member: r.member,
      memberName: memberName(r.member), points: r.points, amount: pickemWeeklyPrize, tied: top(rows).length > 1 });
  }
  const seasonOver = allCountedGames(data).some((g) => Number(g.week) === pickemSuperBowlWeek && boxSeason(data, g).season === season);
  if (seasonOver) {
    const rows = [...totals].map(([member, points]) => ({ member, points }));
    const winners = top(rows);
    for (const r of winners) prizes.push({ key: `pickem-${season}-season-${r.member}`, kind: "season", season, week: null, member: r.member,
      memberName: memberName(r.member), points: r.points, amount: pickemSeasonPrize, tied: winners.length > 1 });
  }
  return prizes;
}

// ---- Parlays ----
// data.parlays = [{ id, season, week, member, legs: [{ game, type, side, line?, odds }], stake, odds, placedAt }]: 2–6
// legs from different games of one week, each at its own price (so each carries its own margin, and the house's edge
// compounds with every leg). One leg per game (no same-game parlays: those legs move together, which the prices
// don't account for). The payout is capped at +2000, and a member can put at most 200 a week into parlays. A pushed leg
// drops out (the parlay pays on the legs left); any lost leg loses it.
const parlayMinLegs = 2, parlayMaxLegs = 6, parlayMaxOdds = 2000, parlayWeeklyStake = 50; // $50 a week in parlays, all parlays together
const bettingDecimal = (o) => (o > 0 ? 1 + o / 100 : 1 + 100 / -o);
// The parlay's American price from its legs' prices (rounded down, capped).
function parlayOdds(legs) {
  const d = legs.reduce((t, l) => t * bettingDecimal(l.odds), 1);
  return Math.max(100, Math.min(parlayMaxOdds, Math.floor((d - 1) * 100)));
}
function validParlays(list) {
  if (list === undefined) return true;
  const team = (id) => nflTeams.some((t) => t.id === id);
  const gameKey = (g) => typeof g === "string" && /^[A-Z]{2,3}@[A-Z]{2,3}$/.test(g);
  return Array.isArray(list) && list.length <= 20000 && list.every((p) => p && typeof p.id === "string" && isIntegerInRange(p.season, 2000, 2100) &&
    isIntegerInRange(p.week, 1, 22) && typeof p.member === "string" && Array.isArray(p.legs) && p.legs.length >= parlayMinLegs && p.legs.length <= parlayMaxLegs &&
    new Set(p.legs.map((l) => l?.game)).size === p.legs.length &&
    p.legs.every((l) => l && gameKey(l.game) && ["spread", "ml", "total"].includes(l.type) && (team(l.side) || l.side === "over" || l.side === "under") &&
      (l.line === undefined || (typeof l.line === "number" && Math.abs(l.line) <= 200)) && Number.isInteger(l.odds) && Math.abs(l.odds) >= 100 && Math.abs(l.odds) <= 100000) &&
    Number.isInteger(p.odds) && p.odds >= 100 && p.odds <= 100000 && isIntegerInRange(p.stake, 1, 100000000) && validBetRefund(p));
}
function parlaySettle(data, p) {
  if (p.refunded) return { status: "push", profit: 0, refunded: true, legs: p.legs.map(() => "refunded") };
  const results = p.legs.map((l) => bettingSettle(data, { ...l, season: p.season, week: p.week, stake: 1 }).status);
  if (results.includes("lost")) return { status: "lost", profit: -p.stake, legs: results };
  if (results.includes("open")) return { status: "open", profit: 0, legs: results };
  const won = p.legs.filter((l, i) => results[i] === "won");
  if (!won.length) return { status: "push", profit: 0, legs: results };
  const odds = won.length === p.legs.length ? p.odds : won.length === 1 ? won[0].odds : Math.min(p.odds, parlayOdds(won));
  return { status: "won", profit: bettingProfit(p.stake, odds), legs: results };
}

// ---- Futures (season-long bets: Super Bowl, conferences, divisions, awards, stat leaders) ----
// data.futureBets = [{ id, season, member, market, side, odds, stake, placedAt }]: the price is locked when the bet is
// placed. How the prices are made, and why they hold up:
//  • Fair chances come from simulating the rest of the season 3,000 times from this season's logged results (each
//    team's point differential per game, shrunk toward average early on, 1.5 points for home field, NFL-size game to
//    game randomness), then the playoffs. Player markets project each candidate's season totals from his per-game pace
//    with week-to-week randomness. The simulation is seeded from the logged results, so the odds only move when a new
//    result is logged: refreshing the page can't fish for a better price.
//  • The house margin is built in: every option's price includes 15% (team markets) or 25% (player markets, which
//    are harder to model) on top of its fair chance, so a market's prices always add up to more than 100%: backing
//    every option always loses. Long shots carry the most margin (a floor of about 3% per option, which also caps the
//    payout at +3000), as at a real sportsbook.
//  • A market closes before its answer is close to known: all futures close when Week 18 starts, and a market is
//    suspended as soon as any option is at 95% or more. An option that can no longer win isn't offered.
//  • Each member can stake at most 200 per market (all options in it together), like the per-game limit.
// Markets settle from the league: division winners when the regular season ends (NFL tiebreakers), conference and
// Super Bowl winners from the playoff bracket, stat leaders from the regular-season totals (a tie for the lead is a
// push), and awards when the commissioner enters the winner on the Awards page.
const futuresMaxStake = 200;
const futuresMaxOdds = 3000;
const futuresMargin = { team: 0.15, player: 0.10 };
const futuresSims = 3000;
const futuresLeaderStats = [
  ["passYds", "Most passing yards", "passing yards"], ["rushYds", "Most rushing yards", "rushing yards"],
  ["recYds", "Most receiving yards", "receiving yards"], ["sacks", "Most sacks", "sacks"]
];
const futuresAwards = [
  ["Most Valuable Player", "MVP", "mvp"], ["Offensive Player Of The Year", "Offensive Player of the Year", "opoy"],
  ["Defensive Player Of The Year", "Defensive Player of the Year", "dpoy"]
];
function validFutureBets(list) {
  if (list === undefined) return true;
  return Array.isArray(list) && list.length <= 20000 && list.every((b) => b && typeof b.id === "string" && b.id.length <= 80 &&
    isIntegerInRange(b.season, 2000, 2100) && typeof b.member === "string" && b.member.length <= 80 &&
    typeof b.market === "string" && b.market.length <= 60 && typeof b.side === "string" && b.side.length <= 1500 &&
    Number.isInteger(b.odds) && Math.abs(b.odds) >= 100 && Math.abs(b.odds) <= 100000 && isIntegerInRange(b.stake, 1, 100000000) &&
    (b.placedAt === undefined || (typeof b.placedAt === "string" && b.placedAt.length <= 40)) && validBetRefund(b));
}
// Every player's regular-season totals this season (box scores plus any season-to-date baseline), by name.
function futuresPlayerTotals(data) {
  const bases = {};
  for (const k of boxScoreCategories) { const b = statBaselineLines(data, k); if (b) bases[k] = b; }
  const sources = [];
  if (Object.keys(bases).length) sources.push({ players: Object.fromEntries(Object.entries(bases).map(([k, b]) => [k, b.lines])), baseline: true });
  for (const game of countedGames(data)) {
    if (game.week != null && (game.week < 1 || game.week > 18)) continue;
    const players = {};
    for (const [k, lines] of Object.entries(game.players || {})) if (gameAfterBaseline(game, bases[k])) players[k] = lines;
    sources.push({ players, teams: game.teams });
  }
  const totals = new Map();
  for (const src of sources) {
    const names = new Set();
    for (const lines of Object.values(src.players)) for (const l of lines || []) if (l?.player) names.add(l.player);
    for (const name of names) {
      const found = boxScoreStats({ players: src.players }, name);
      if (!found) continue;
      const key = normalizePlayerName(name);
      const t = totals.get(key) || { name, team: found.team, values: {}, games: 0 };
      if (!src.baseline) { t.games += 1; t.team = found.team || t.team; }
      else {
        const gp = Math.max(0, ...Object.values(src.players).flat().filter((l) => l && normalizePlayerName(l.player) === key).map((l) => Number(l.gp) || 0));
        t.games += gp;
        if (!gp) t.noGp = true; // season-to-date numbers entered without games played
      }
      for (const [k, v] of Object.entries(found.values)) t.values[k] = (t.values[k] || 0) + v;
      totals.set(key, t);
    }
  }
  return totals;
}
// Is the regular season over (every team has 17 games, or the league is past Week 18, or the playoffs have begun)?
function futuresRegularSeasonOver(data, season) {
  if (playoffGamesFor(data, season).length) return true;
  if (leagueCurrentWeek(data).week > regularSeasonWeeks) return true;
  const pGames = playoffGamesFor(data, season);
  return nflTeams.every(({ id }) => { const r = regularSeasonRecord(data, id, pGames); return r.w + r.l + r.t >= regularSeasonGames; });
}
// American odds from the house's price (implied chance q), rounded in the house's favor.
function futuresAmerican(q) {
  if (q >= 0.5) { const o = (100 * q) / (1 - q); return -Math.max(105, Math.ceil(o / 5) * 5); }
  const o = (100 * (1 - q)) / q;
  const step = o >= 1000 ? 50 : o >= 500 ? 25 : 5;
  return Math.max(105, Math.min(futuresMaxOdds, Math.floor(o / step) * step));
}
// All markets for a season: { season, open, reason, markets: [{ id, title, group, kind, suspended, options: [{ id, label,
// team?, fair, odds, detail? }] }] }. Worked out fresh from the league (it takes a moment: cache it per page view).
function futuresMarkets(data, season = playoffSeason(data)) {
  const over = futuresRegularSeasonOver(data, season);
  const week = leagueCurrentWeek(data).week;
  const open = !over && week < regularSeasonWeeks;
  const out = { season, open, reason: over ? "The regular season is over: futures are closed." : week >= regularSeasonWeeks ? "Futures closed when Week 18 started." : "", markets: [] };
  // ---- Team simulation: rest of the regular season, then the playoffs ----
  const pGames = playoffGamesFor(data, season);
  const base = Object.fromEntries(nflTeams.map(({ id }) => [id, regularSeasonRecord(data, id, pGames)]));
  const played = (r) => r.w + r.l + r.t;
  const left = Object.fromEntries(nflTeams.map(({ id }) => [id, Math.max(0, regularSeasonGames - played(base[id]))]));
  const games = [];
  const unplayed = (data.schedule || []).filter((g) => !isPreseasonScheduled(g) && g.season === season && g.week >= 1 && g.week <= regularSeasonWeeks && !resultForScheduled(data, g));
  for (const g of unplayed) if (left[g.away] > 0 && left[g.home] > 0) { games.push([g.away, g.home]); left[g.away] -= 1; left[g.home] -= 1; }
  for (const { id } of nflTeams) for (let i = 0; i < left[id]; i += 1) games.push([id, null]);
  const rating = Object.fromEntries(nflTeams.map(({ id }) => { const r = base[id], g = played(r); return [id, g ? ((r.pf - r.pa) / g) * (g / (g + 4)) : 0]; }));
  let seed = 0x51ed27 ^ (season * 2654435761) ^ nflTeams.reduce((n, { id }) => n + base[id].w * 31 + base[id].l * 17 + base[id].pf * 3 + base[id].pa, 0);
  const rand = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const gauss = () => Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand());
  const beats = (a, b, homeTeam) => { // does a beat b? (home field to homeTeam, none on a neutral field)
    const m = (rating[a] - rating[b]) / 2 + (homeTeam === a ? bettingHomeEdge : homeTeam === b ? -bettingHomeEdge : 0) + gauss() * bettingSpreadSd;
    return m === 0 ? rand() < 0.5 : m > 0;
  };
  const count = { div: {}, conf: {}, sb: {} };
  const bump = (k, id) => { count[k][id] = (count[k][id] || 0) + 1; };
  for (let s = 0; s < futuresSims; s += 1) {
    const rec = Object.fromEntries(nflTeams.map(({ id }) => [id, { ...base[id] }]));
    for (const [a, h] of games) {
      if (h) {
        const hw = beats(h, a, h);
        rec[h][hw ? "w" : "l"] += 1; rec[a][hw ? "l" : "w"] += 1;
        rec[h].pf += hw ? 24 : 17; rec[h].pa += hw ? 17 : 24; rec[a].pf += hw ? 17 : 24; rec[a].pa += hw ? 24 : 17;
      } else {
        const m = rating[a] / 2 + gauss() * bettingSpreadSd;
        rec[a][m > 0 ? "w" : "l"] += 1; rec[a].pf += m > 0 ? 24 : 17; rec[a].pa += m > 0 ? 17 : 24;
      }
    }
    const seeds = seedsFromRecords(rec);
    const champ = {};
    for (const conf of ["AFC", "NFC"]) {
      const sd = seeds[conf];
      sd.slice(0, 4).forEach((id) => bump("div", id));
      // Wild Card: 2v7, 3v6, 4v5 (1 rests); Divisional: 1 hosts the lowest seed left; Conference: higher seed hosts.
      let alive = [sd[0]];
      for (const [hi, lo] of [[1, 6], [2, 5], [3, 4]]) alive.push(beats(sd[hi], sd[lo], sd[hi]) ? sd[hi] : sd[lo]);
      alive.sort((a, b) => sd.indexOf(a) - sd.indexOf(b));
      const d1 = beats(alive[0], alive[3], alive[0]) ? alive[0] : alive[3];
      const d2 = beats(alive[1], alive[2], alive[1]) ? alive[1] : alive[2];
      const [top, bottom] = [d1, d2].sort((a, b) => sd.indexOf(a) - sd.indexOf(b));
      champ[conf] = beats(top, bottom, top) ? top : bottom;
      bump("conf", champ[conf]);
    }
    bump("sb", beats(champ.AFC, champ.NFC, null) ? champ.AFC : champ.NFC);
  }
  const teamLabel = (id) => teamName(id) || id;
  const priced = (id, title, group, kind, raw, extra = {}) => {
    // raw: [{ id, label, count|fair, ... }] → smoothed fair chance, then the house price.
    const n = raw.length;
    const total = raw.reduce((t, o) => t + (o.count ?? 0), 0);
    const floor = 1 / (futuresMaxOdds / 100 + 1); // the longest price offered (+3000)
    let withFair = raw.map((o) => ({ ...o, fair: o.fair ?? (o.count + 0.5) / (Math.max(total, 1) + 0.5 * n) }));
    // Player markets: a long shot whose price would sit below the +3000 floor isn't listed on his own (pinning him at
    // +3000 would overcharge badly); he's part of "Anyone else" instead, which takes his chance.
    if (kind === "player") {
      const field = withFair.find((o) => o.id === "field");
      const tiny = withFair.filter((o) => o.id !== "field" && o.fair * (1 + futuresMargin[kind]) < floor);
      if (field && tiny.length && withFair.length - tiny.length >= 2) {
        field.fair += tiny.reduce((t, o) => t + o.fair, 0);
        field.possible = true;
        withFair = withFair.filter((o) => !tiny.includes(o));
      }
    }
    const options = withFair.map((o) => {
      const q = Math.min(0.97, Math.max(floor, o.fair * (1 + futuresMargin[kind])));
      return { ...o, odds: futuresAmerican(q) };
    }).filter((o) => o.possible !== false).sort((a, b) => b.fair - a.fair);
    const suspended = options.some((o) => o.fair >= 0.95);
    out.markets.push({ id, title, group, kind, suspended, options, ...extra });
    return total;
  };
  // Super Bowl and conferences: every team still alive in the simulation (one that never won in 3,000 runs isn't offered).
  priced("sb", "Super Bowl winner", "Team", "team", nflTeams.map(({ id }) => ({ id, label: teamLabel(id), team: id, count: count.sb[id] || 0, possible: (count.sb[id] || 0) > 0 })));
  for (const conf of ["AFC", "NFC"]) {
    const ids = nflDivisions.filter((d) => d.conference === conf).flatMap((d) => d.teams);
    priced(`conf-${conf}`, `${conf} champion`, "Team", "team", ids.map((id) => ({ id, label: teamLabel(id), team: id, count: count.conf[id] || 0, possible: (count.conf[id] || 0) > 0 })));
  }
  for (const d of nflDivisions) {
    priced(`div-${d.name.replace(/\s+/g, "-")}`, `${d.name} winner`, "Division", "team", d.teams.map((id) => ({ id, label: teamLabel(id), team: id, count: count.div[id] || 0, possible: (count.div[id] || 0) > 0 })));
  }
  // ---- Player markets: project each candidate's season from his pace ----
  const totals = futuresPlayerTotals(data);
  const teamLeft = (team) => (base[team] ? Math.max(0, regularSeasonGames - played(base[team])) : 0);
  // Games behind his totals: counted games, or his team's games played when his season-to-date numbers came without a
  // games-played count (else a whole season's total would read as one game's pace).
  const gamesOf = (t) => (t.noGp || !t.games) && base[t.team] ? Math.max(t.games, played(base[t.team])) : t.games;
  const simulateMax = (cands, scoreOf, sdShare) => {
    // cands: [{ key, label, team, now, perGame, left }]; returns counts of who finishes on top.
    const wins = Object.fromEntries(cands.map((c) => [c.key, 0]));
    for (let s = 0; s < futuresSims; s += 1) {
      let best = -Infinity, who = null;
      for (const c of cands) {
        const mean = c.now + c.perGame * c.left;
        const v = mean + gauss() * Math.sqrt(c.left) * Math.max(1, c.perGame) * sdShare;
        if (v > best) { best = v; who = c.key; }
      }
      if (who) wins[who] += 1;
    }
    return wins;
  };
  const candidates = (score, minGames = 1) => [...totals.entries()].map(([key, t]) => ({ key, label: t.name, team: t.team, now: score(t.values), games: gamesOf(t) }))
    .filter((c) => c.games >= minGames && c.now > 0).map((c) => ({ ...c, perGame: c.now / Math.max(1, c.games), left: teamLeft(c.team) }))
    .sort((a, b) => (b.now + b.perGame * b.left) - (a.now + a.perGame * a.left));
  const playerMarket = (id, title, group, score, sdShare, settleText) => {
    const cands = candidates(score).slice(0, 25);
    if (cands.length < 2) return;
    const wins = simulateMax(cands, score, sdShare);
    const shown = cands.slice(0, 12);
    const field = cands.slice(12).reduce((t, c) => t + wins[c.key], 0);
    const raw = shown.map((c) => ({ id: c.key, label: c.label, team: c.team, count: wins[c.key], detail: `${Math.round(c.now).toLocaleString("en-US")} so far`, possible: wins[c.key] > 0 }));
    raw.push({ id: "field", label: "Anyone else", count: field, possible: field > 0, detail: "Every player not listed" });
    priced(id, title, group, "player", raw, { settleText });
  };
  for (const [stat, title, what] of futuresLeaderStats) {
    playerMarket(`lead-${stat}`, title, "Stat leader", (v) => Number(v[stat]) || 0, 0.55, `Settles on the regular-season ${what} leader once the regular season is over (a tie for the lead is a push).`);
  }
  // Awards: a projected award score (production, plus team success for MVP) stands in for the vote.
  const winPctOf = (team) => (base[team] && played(base[team]) ? winPct(base[team]) : 0.5);
  const off = (v) => potwOffScore(v);
  const scores = {
    mvp: (v, team) => (Number(v.att) >= 10 ? off(v) * 1.15 : off(v) * 0.75) * (0.55 + winPctOf(team)),
    opoy: (v) => (Number(v.att) >= 10 ? off(v) * 0.6 : off(v)),
    dpoy: (v) => potwDefScore(v)
  };
  for (const [award, title, key] of futuresAwards) {
    const fn = scores[key];
    const cands = [...totals.entries()].map(([k, t]) => ({ key: k, label: t.name, team: t.team, now: fn(t.values, t.team), games: gamesOf(t) }))
      .filter((c) => c.now > 0).map((c) => ({ ...c, perGame: c.now / Math.max(1, c.games), left: teamLeft(c.team) }))
      .sort((a, b) => (b.now + b.perGame * b.left) - (a.now + a.perGame * a.left)).slice(0, 25);
    if (cands.length < 2) continue;
    const wins = simulateMax(cands, null, 0.9); // awards are a vote: much more uncertainty than a stat
    const shown = cands.slice(0, 12);
    const field = cands.slice(12).reduce((t, c) => t + wins[c.key], 0) + Math.round(futuresSims * 0.04); // voters surprise
    const raw = shown.map((c) => ({ id: c.key, label: c.label, team: c.team, count: wins[c.key], possible: wins[c.key] > 0 }));
    raw.push({ id: "field", label: "Anyone else", count: field, possible: true, detail: "Every player not listed" });
    priced(`award-${key}`, title, "Award", "player", raw, { award, settleText: `Settles when the commissioner enters the ${season} ${award} on the Awards page.` });
  }
  return out;
}
// The winning option ids of a market once it's decided: { done: true, winners: [ids], push?: true } or { done: false }.
function futuresOutcome(data, season, marketId) {
  const pGames = playoffGamesFor(data, season);
  if (marketId === "sb" || marketId.startsWith("conf-")) {
    if (season !== playoffSeason(data)) return { done: false };
    const bracket = playoffBracket(data);
    if (marketId === "sb") return bracket.champion ? { done: true, winners: [bracket.champion.team || bracket.champion] } : { done: false };
    const conf = marketId.slice(5);
    const w = bracket[conf]?.championship?.winner;
    return w ? { done: true, winners: [w.team] } : { done: false };
  }
  if (marketId.startsWith("div-")) {
    if (!futuresRegularSeasonOver(data, season)) return { done: false };
    const name = marketId.slice(4).replace(/-/g, " ");
    const div = nflDivisions.find((d) => d.name === name);
    if (!div) return { done: false };
    const records = Object.fromEntries(nflTeams.map(({ id }) => [id, regularSeasonRecord(data, id, pGames)]));
    const ctx = nflTiebreakContext(data, records, season);
    return { done: true, winners: div.teams.filter((t) => ctx.divRank[t] === 0) };
  }
  if (marketId.startsWith("lead-")) {
    if (!futuresRegularSeasonOver(data, season)) return { done: false };
    const stat = marketId.slice(5);
    const totals = futuresPlayerTotals(data);
    let best = -Infinity, leaders = [];
    for (const [key, t] of totals) { const v = Number(t.values[stat]) || 0; if (v > best) { best = v; leaders = [key]; } else if (v === best) leaders.push(key); }
    return leaders.length > 1 ? { done: true, winners: [], push: true } : { done: true, winners: leaders, field: true };
  }
  if (marketId.startsWith("award-")) {
    const info = futuresAwards.find(([, , k]) => `award-${k}` === marketId);
    const a = info && (data.awards || []).find((x) => x.season === season && x.award === info[0] && x.winner);
    return a ? { done: true, winners: [normalizePlayerName(a.winner)], field: true } : { done: false };
  }
  return { done: false };
}
// "won" | "lost" | "push" | "open" with profit. "Anyone else" wins when the winner isn't a listed option at the time of the
// bet: a field bet records the players listed then, in bet.side as "field:name1|name2…".
function futuresSettle(data, bet) {
  if (bet.refunded) return { status: "push", profit: 0, refunded: true };
  const o = futuresOutcome(data, bet.season, bet.market);
  if (!o.done) return { status: "open", profit: 0 };
  if (o.push) return { status: "push", profit: 0 };
  let won;
  if (bet.side.startsWith("field")) {
    const listed = new Set(bet.side.slice(6).split("|").filter(Boolean));
    won = o.winners.length > 0 && o.winners.every((w) => !listed.has(w));
  } else won = o.winners.includes(bet.side);
  return { status: won ? "won" : "lost", profit: won ? bettingProfit(bet.stake, bet.odds) : -bet.stake };
}
// How much a member has staked on a market (all options together).
const futuresStaked = (data, member, season, market) => (data.futureBets || [])
  .filter((b) => b.member === member && b.season === season && b.market === market && !b.refunded).reduce((t, b) => t + b.stake, 0);

// A member's play-money balance for a season: the starting balance + settled results − stakes still riding.
function bettingBalance(data, member, season) {
  const start = data.bettingSettings?.startingBalance ?? bettingDefaultBalance;
  let balance = start, open = 0, won = 0, lost = 0, pushes = 0;
  const all = [...(data.bets || []).filter((x) => x.member === member && x.season === season).map((b) => [b, bettingSettle]),
    ...(data.futureBets || []).filter((x) => x.member === member && x.season === season).map((b) => [b, futuresSettle]),
    ...(data.parlays || []).filter((x) => x.member === member && x.season === season).map((b) => [b, parlaySettle])];
  for (const [b, settle] of all) {
    const s = settle(data, b);
    if (s.status === "open") { open += b.stake; continue; }
    balance += s.profit;
    if (s.status === "won") won += 1; else if (s.status === "lost") lost += 1; else pushes += 1;
  }
  return { start, balance: balance - open, settled: balance, open, won, lost, pushes };
}

// ---- Minimum Spending Floor (Article 8) ----
// Each team must spend 76.5% of its cap space (total cap: base + rollover + adjustment) in rostered cap hits every
// league year (active, CEL, practice squad, IR; dead cap excluded). data.spendingHistory = { [year]: { [teamId]: percent } }
// holds league years entered by hand (before the salary sheets); site seasons are worked out from the sheets.
const spendingFloorPct = 76.5;
function validSpendingHistory(history) {
  if (history === undefined) return true;
  if (!history || typeof history !== "object" || Array.isArray(history)) return false;
  return Object.entries(history).every(([year, row]) => isIntegerInRange(Number(year), 1990, 2100) && row && typeof row === "object" && !Array.isArray(row) &&
    Object.entries(row).every(([id, pct]) => nflTeams.some((t) => t.id === id) && typeof pct === "number" && Number.isFinite(pct) && pct >= 0 && pct <= 500));
}
// { pct, spent, cap, source: "entered" | "sheets" } or null for one team and league year.
function spendingFor(data, teamId, year) {
  const entered = data.spendingHistory?.[year]?.[teamId];
  if (typeof entered === "number") return { pct: entered, source: "entered" };
  if (!seasons.includes(year)) return null;
  const f = seasonCapFigures(teamId, year, data);
  if (!f.totalCap) return null;
  return { pct: (f.payroll / f.totalCap) * 100, spent: f.payroll, cap: f.totalCap, source: "sheets" };
}
// Compliance windows: 3 league years each, starting with 2024-25 (2024–2026, 2027–2029, …). A team is measured on its
// average across the window's league years.
const spendingWindowStart = 2024, spendingWindowYears = 3;
const spendingWindowFor = (year) => spendingWindowStart + Math.floor((year - spendingWindowStart) / spendingWindowYears) * spendingWindowYears;
// The forfeited pick for a shortfall (percentage points below the floor), per Section 4.
function spendingPenalty(shortfall) {
  if (!(shortfall > 0)) return null;
  return shortfall <= 2 ? "4th-round pick" : shortfall <= 5 ? "3rd-round pick" : shortfall <= 10 ? "2nd-round pick" : "1st-round pick";
}

// ---- Article 8 penalties: which picks a team forfeits, applying them, and the trading lock (Sections 4–7) ----
// data.spendingPenalties = { [windowStart]: { [teamId]: { status: "planned" | "applied", pickIds?: [...] (the
//   commissioner's own choice of picks, planned), forfeited?: [pick records as they were] (applied), owed?: [...],
//   shortfall, repeat, notes: [...], appliedAt?, by? } } }
const spendingDraftYear = (windowStart) => windowStart + spendingWindowYears; // 2024–26 window → 2027 Draft
const spendingWindowDone = (windowStart) => windowStart + spendingWindowYears - 1 < currentLeagueYear();
function spendingWindowAverage(data, teamId, windowStart) {
  const now = currentLeagueYear();
  const vals = [];
  for (let y = windowStart; y < windowStart + spendingWindowYears && y <= now; y += 1) {
    const s = spendingFor(data, teamId, y);
    if (s) vals.push(s.pct);
  }
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}
// { avg, shortfall, short, repeat, done } for one team and window (repeat: it also missed the window before).
function spendingWindowResult(data, teamId, windowStart) {
  const avg = spendingWindowAverage(data, teamId, windowStart);
  const prev = windowStart - spendingWindowYears >= spendingWindowStart ? spendingWindowAverage(data, teamId, windowStart - spendingWindowYears) : null;
  const shortfall = avg === null ? 0 : spendingFloorPct - avg;
  return { avg, shortfall, short: shortfall > 0, repeat: shortfall > 0 && prev !== null && prev < spendingFloorPct, done: spendingWindowDone(windowStart) };
}
// What's owed: [{ round, year }] (Section 4, or Section 5 for a repeat).
function spendingPenaltyOwed(result, windowStart) {
  if (!result.short) return [];
  const draft = spendingDraftYear(windowStart);
  if (result.repeat) return [{ round: 1, year: draft }, { round: 3, year: draft + 1 }];
  const s = result.shortfall;
  return [{ round: s <= 2 ? 4 : s <= 5 ? 3 : s <= 10 ? 2 : 1, year: draft }];
}
// Earlier picks first: the draft order when it's set, otherwise the original team's record (worst record picks first).
function spendingPickOrder(data) {
  const rec = waiverRecords(data);
  const pct = (id) => { const r = rec[id] || { w: 0, l: 0, t: 0 }; const n = r.w + r.l + r.t; return n ? (r.w + r.t / 2) / n : 0.5; };
  return (a, b) => {
    const sa = draftSlotForPick(data, a), sb = draftSlotForPick(data, b);
    if (sa && sb) return sa.pick - sb.pick;
    return a.round - b.round || Number(Boolean(a.compensatory)) - Number(Boolean(b.compensatory)) || pct(a.originalTeam) - pct(b.originalTeam) ||
      teamName(a.originalTeam).localeCompare(teamName(b.originalTeam));
  };
}
const spendingPickFree = (data, pick) => !pickUsedInDraft(data, pick) && pick.condition?.status !== "pending";
// Section 7: lesser picks that can stand in for a round's pick.
const spendingEquivalents = { 1: [[2, 2], [2, 3, 3]], 2: [[3, 3], [3, 4, 4]], 3: [[4, 4], [4, 5, 5]], 4: [[5, 5]], 5: [[6, 6]], 6: [[7, 7]], 7: [] };
// The picks a team forfeits for what it owes. Per item: the highest pick it owns in that round (6a); if it has none,
// lesser picks worth the same (Section 7); if not, the next-highest pick it owns (6c escalation); if it owns nothing
// usable in that draft, the next draft (6c, up to three drafts on). Returns { pickIds, notes, unpaid }.
function spendingForfeitPlan(data, teamId, owed) {
  const order = spendingPickOrder(data);
  const taken = new Set();
  const pickIds = [];
  const notes = [];
  const unpaid = [];
  const owned = (year) => (data.picks || []).filter((p) => p.currentOwner === teamId && p.year === year && !taken.has(p.id) && spendingPickFree(data, p)).sort(order);
  const take = (list) => { for (const p of list) { taken.add(p.id); pickIds.push(p.id); } };
  for (const item of owed) {
    let done = false;
    for (let year = item.year; year <= item.year + 3 && !done; year += 1) {
      const own = owned(year);
      const label = `${ordinalRound(item.round)}-round pick`;
      const exact = own.find((p) => p.round === item.round);
      if (exact) {
        take([exact]);
        if (year !== item.year) notes.push(`${label} carried over to the ${year} Draft (none owned in ${item.year}, Section 6c).`);
        done = true;
        break;
      }
      for (const combo of spendingEquivalents[item.round] || []) {
        const picked = [];
        const left = [...own];
        const ok = combo.every((round) => { const at = left.findIndex((p) => p.round === round); if (at < 0) return false; picked.push(left.splice(at, 1)[0]); return true; });
        if (ok) {
          take(picked);
          notes.push(`No ${year} ${label}: ${combo.map((r) => ordinalRound(r)).join(" + ")} instead (Section 7).`);
          done = true;
          break;
        }
      }
      if (done) break;
      if (item.round !== 7) {
        const higher = own.filter((p) => p.round < item.round).sort((a, b) => b.round - a.round || order(a, b))[0];
        if (higher) {
          take([higher]);
          notes.push(`No ${year} ${label}: escalated to a ${ordinalRound(higher.round)}-round pick (Section 6c).`);
          done = true;
          break;
        }
      }
    }
    if (!done) {
      unpaid.push(item);
      notes.push(`No ${ordinalRound(item.round)}-round pick (or substitute) owned in ${item.year}–${item.year + 3}: the league may impose a roster or cap penalty instead (Section 6c).`);
    }
  }
  return { pickIds, notes, unpaid };
}
// The plan the site uses for a team and window: the commissioner's own pick choice when he made one, else the rules.
function spendingTeamPlan(data, teamId, windowStart) {
  const result = spendingWindowResult(data, teamId, windowStart);
  const owed = spendingPenaltyOwed(result, windowStart);
  const saved = data.spendingPenalties?.[windowStart]?.[teamId];
  if (saved?.status === "applied") return { result, owed, applied: saved, pickIds: [], notes: saved.notes || [], unpaid: saved.unpaid || [] };
  const auto = spendingForfeitPlan(data, teamId, owed);
  if (saved?.status === "planned" && Array.isArray(saved.pickIds)) {
    const ids = saved.pickIds.filter((id) => (data.picks || []).some((p) => p.id === id && p.currentOwner === teamId && spendingPickFree(data, p)));
    return { result, owed, pickIds: ids, notes: ["Picks chosen by the commissioner."], unpaid: [], manual: true };
  }
  return { result, owed, ...auto };
}
// Section 6(b): picks a team could lose can't be traded while it's under review (short in the current window, or a
// finished window whose penalty hasn't been applied).
const spendingLockCache = new WeakMap(); // data → { at, locked }: worked out at most once a second per league copy
function spendingLockedPicks(data) {
  const hit = spendingLockCache.get(data);
  if (hit && Date.now() - hit.at < 1000) return hit.locked;
  const locked = new Map();
  spendingLockCache.set(data, { at: Date.now(), locked });
  const now = currentLeagueYear();
  const current = spendingWindowFor(now);
  for (const w of [current, current - spendingWindowYears]) {
    if (w < spendingWindowStart) continue;
    for (const { id } of nflTeams) {
      const plan = spendingTeamPlan(data, id, w);
      if (!plan.result.short || plan.applied) continue;
      for (const pickId of plan.pickIds) locked.set(pickId, `${teamName(id)} is under review for the minimum spending floor (Article 8): this pick could be forfeited.`);
    }
  }
  return locked;
}
// Apply a team's plan: the picks leave the Draft Pick Manager (and any unmade spot in that draft's order), and it's
// logged as a transaction. Undo puts them back.
function applySpendingPenalty(data, teamId, windowStart, by = "Commissioner") {
  const plan = spendingTeamPlan(data, teamId, windowStart);
  if (plan.applied) return { error: `The ${teamName(teamId)} penalty for this window is already applied.` };
  if (!plan.result.short) return { error: `The ${teamName(teamId)} met the floor in this window.` };
  const picks = plan.pickIds.map((id) => data.picks.find((p) => p.id === id)).filter(Boolean);
  for (const pick of picks) {
    data.picks = data.picks.filter((p) => p.id !== pick.id);
    const made = new Set((data.draftHistory || []).filter((d) => d.year === pick.year).map((d) => d.pick));
    data.draftOrder = (data.draftOrder || []).filter((slot) => !(slot.pickId === pick.id && !made.has(slot.pick)));
  }
  const what = picks.length ? picks.map((p) => `${p.year} ${ordinalRound(p.round)}-round pick${p.originalTeam !== teamId ? ` (from ${p.originalTeam})` : ""}`).join(", ") : "no picks";
  const windowLabel = `${windowStart}-${String((windowStart + 1) % 100).padStart(2, "0")} to ${windowStart + spendingWindowYears - 1}-${String((windowStart + spendingWindowYears) % 100).padStart(2, "0")}`;
  logTransaction(data, { type: "other", teams: [teamId], player: "Minimum spending floor",
    details: `Article 8 penalty for the ${windowLabel} window (${plan.result.avg.toFixed(2)}% spent, ${plan.result.shortfall.toFixed(2)}% short${plan.result.repeat ? ", repeat" : ""}): forfeits ${what}.${plan.unpaid.length ? ` Still owed: ${plan.unpaid.map((u) => `${ordinalRound(u.round)}-round pick`).join(", ")}.` : ""}` });
  data.spendingPenalties = data.spendingPenalties || {};
  data.spendingPenalties[windowStart] = data.spendingPenalties[windowStart] || {};
  data.spendingPenalties[windowStart][teamId] = { status: "applied", forfeited: JSON.parse(JSON.stringify(picks)), unpaid: plan.unpaid,
    notes: plan.notes, shortfall: Math.round(plan.result.shortfall * 100) / 100, repeat: plan.result.repeat, appliedAt: new Date().toISOString(), by };
  return { ok: true, picks };
}
function undoSpendingPenalty(data, teamId, windowStart) {
  const saved = data.spendingPenalties?.[windowStart]?.[teamId];
  if (saved?.status !== "applied") return { error: "There's nothing applied to undo." };
  for (const pick of saved.forfeited || []) if (!data.picks.some((p) => p.id === pick.id)) data.picks.push(pick);
  delete data.spendingPenalties[windowStart][teamId];
  if (!Object.keys(data.spendingPenalties[windowStart]).length) delete data.spendingPenalties[windowStart];
  logTransaction(data, { type: "other", teams: [teamId], player: "Minimum spending floor",
    details: `Article 8 penalty reversed by the commissioner: ${(saved.forfeited || []).length} pick${(saved.forfeited || []).length === 1 ? "" : "s"} returned.` });
  return { ok: true, count: (saved.forfeited || []).length };
}

// ---- Salary Cap Compliance (Article 9) ----
// A team over its cap for a league year (at the end of the league year, or past the 48-hour compliance window) forfeits
// a pick in the next draft, by how far over it is as a share of its total salary cap after rollover (Section 2). Two years in a row over moves
// it up a round; three in a row costs the next two first-rounders (Section 3). Without the pick, lesser picks of the
// same value go (Section 4a); without enough, the league takes what's needed by points (Appendix A) and the rest carries
// to the next draft as a Pick Value Obligation (4c, 5). While a team is over (or its penalty hasn't been applied), the
// picks it could lose can't be traded, nor any of its picks in a draft with an unpaid obligation (4c).
// data.capPenalties = { [year]: { [teamId]: { status: "planned", pickIds } | { status: "applied", forfeited: [...], owedPoints,
//   carryPoints, carryYear, notes, pct, tier, round, consecutive, appliedAt, by } } }
const capPenaltyTiers = [
  { max: 1, tier: 1, name: "Minimal", round: 7 }, { max: 2, tier: 2, name: "Minor", round: 6 },
  { max: 3.5, tier: 3, name: "Noticeable", round: 5 }, { max: 5, tier: 4, name: "Moderate", round: 4 },
  { max: 7, tier: 5, name: "Significant", round: 3 }, { max: 10, tier: 6, name: "Major", round: 2 },
  { max: Infinity, tier: 7, name: "Severe", round: 1 }];
const capPickValue = { 1: 128, 2: 64, 3: 32, 4: 16, 5: 8, 6: 4, 7: 2 };
const capEquivalents = { 1: [[2, 2], [2, 3, 3]], 2: [[3, 3], [3, 4, 4]], 3: [[4, 4], [4, 5, 5]], 4: [[5, 5], [5, 6, 6]], 5: [[6, 6], [6, 7, 7]], 6: [[7, 7]], 7: [] };
const capDraftYear = (year) => year + 1;
// The league years that can still be under review: the current one(s) and the one before.
function capReviewYears(data) {
  const now = currentLeagueYear();
  let fa = now;
  try { fa = faSigningYear(data); } catch { /* keep now */ }
  return [...new Set([fa, now, now - 1])].filter((y) => seasons.includes(y)).sort((a, b) => a - b);
}
const capYearDone = (year) => year < currentLeagueYear();
// { over, overspend, cap, pct } for a team's league year, from the salary sheets.
function capStanding(data, teamId, year) {
  if (!seasons.includes(year) || !data.teams?.[teamId]) return null;
  const f = seasonCapFigures(teamId, year, data);
  if (f.remaining === null) return null;
  const cap = f.totalCap; // the team's total cap: base + rollover + adjustments
  const overspend = Math.max(0, -f.remaining);
  return { over: overspend > 0, overspend, cap, pct: cap > 0 ? Math.round(overspend / cap * 1000) / 10 : 0, figures: f };
}
// Years in a row over the cap, ending with this one (an applied penalty counts as a year over).
function capConsecutive(data, teamId, year) {
  let n = 0;
  for (let y = year; y >= firstSeason; y -= 1) {
    const applied = data.capPenalties?.[y]?.[teamId]?.status === "applied";
    if (applied || capStanding(data, teamId, y)?.over) n += 1; else break;
  }
  return n;
}
// The penalty for an overspend: { tier, name, pct, round, owed: [{ round, year }], note }.
function capPenaltyFor(overspend, cap, consecutive = 1, year = null) {
  if (!(overspend > 0) || !(cap > 0)) return null;
  const pct = Math.round(overspend / cap * 1000) / 10;
  const t = capPenaltyTiers.find((x) => pct <= x.max);
  const draft = year === null ? null : capDraftYear(year);
  if (consecutive >= 3) return { ...t, pct, round: 1, owed: [{ round: 1, year: draft }, { round: 1, year: draft === null ? null : draft + 1 }], note: "Three straight years over the cap: the next two first-round picks (Section 3b)." };
  const round = consecutive === 2 ? Math.max(1, t.round - 1) : t.round;
  return { ...t, pct, round, owed: [{ round, year: draft }], note: consecutive === 2 && t.round > 1 ? `Two straight years over: up one round from the ${ordinalRound(t.round)} (Section 3a).` : "" };
}
// Picks a team forfeits for what it owes (Section 4, Appendix A). Returns { pickIds, notes, carryPoints, carryYear }.
function capForfeitPlan(data, teamId, owed, extraPoints = 0, extraYear = null) {
  const order = spendingPickOrder(data);
  const taken = new Set();
  const pickIds = [], notes = [];
  const owned = (year) => (data.picks || []).filter((p) => p.currentOwner === teamId && p.year === year && !taken.has(p.id) && spendingPickFree(data, p)).sort(order);
  const take = (list) => { for (const p of list) { taken.add(p.id); pickIds.push(p.id); } };
  // Points owed in a draft: picks worth no more than what's left, the most valuable first (4c: no more than needed).
  // What they can't cover waits for the next draft; the commissioner can add a bigger pick by hand.
  const byPoints = (year, points) => {
    let left = points;
    while (left > 0) {
      const pick = owned(year).filter((p) => capPickValue[p.round] <= left).sort((a, b) => a.round - b.round || order(a, b))[0];
      if (!pick) break;
      take([pick]);
      left -= capPickValue[pick.round];
    }
    return left;
  };
  let carry = 0, carryYear = null;
  const settle = (year, points, label) => {
    for (let y = year; y <= year + 3; y += 1) {
      const left = byPoints(y, points);
      if (left < points) notes.push(`${label}: ${points - left} of ${points} points taken from the ${y} Draft.`);
      points = left;
      if (!points) return;
    }
    carry += points; carryYear = year + 4;
    notes.push(`${label}: ${points} points still owed after the ${year + 3} Draft (Pick Value Obligation).`);
  };
  if (extraPoints > 0 && extraYear) settle(extraYear, extraPoints, "Earlier obligation (paid first, 4c)");
  for (const item of owed) {
    const own = owned(item.year);
    const label = `${ordinalRound(item.round)}-round pick`;
    const exact = own.find((p) => p.round === item.round);
    if (exact) { take([exact]); continue; }
    let done = false;
    for (const combo of capEquivalents[item.round] || []) {
      const left = [...own], picked = [];
      if (combo.every((r) => { const at = left.findIndex((p) => p.round === r); if (at < 0) return false; picked.push(left.splice(at, 1)[0]); return true; })) {
        take(picked);
        notes.push(`No ${item.year} ${label}: ${combo.map((r) => ordinalRound(r)).join(" + ")} instead (Section 4a).`);
        done = true;
        break;
      }
    }
    if (done) continue;
    if (item.round === 7) {
      const next = owned(item.year + 1).find((p) => p.round === 7);
      if (next) { take([next]); notes.push(`No ${item.year} 7th-round pick: rolled forward to the ${item.year + 1} 7th (Section 4a).`); }
      else { carry += 2; carryYear = item.year + 2; notes.push(`No 7th-round pick in ${item.year} or ${item.year + 1}: 2 points carried forward.`); }
      continue;
    }
    // Lesser picks by value, the rest carried forward (4c, 5).
    const value = capPickValue[item.round];
    const left = byPoints(item.year, value);
    if (left < value) notes.push(`No ${item.year} ${label}: ${value - left} of ${value} points in lesser picks (Section 4c).`);
    if (left > 0) settle(item.year + 1, left, `Rest of the ${label}`);
  }
  return { pickIds, notes, carryPoints: carry, carryYear };
}
// An earlier year's unpaid obligation for a team (paid first in the next penalty).
function capOutstanding(data, teamId, beforeYear) {
  let points = 0, year = null;
  for (const [y, row] of Object.entries(data.capPenalties || {})) {
    const r = row?.[teamId];
    if (Number(y) < beforeYear && r?.status === "applied" && r.carryPoints > 0 && !r.carryPaid) { points += r.carryPoints; year = Math.max(year || 0, r.carryYear); }
  }
  return { points, year };
}
// The plan the site uses for a team and league year (the commissioner's own pick choice when he made one).
function capTeamPlan(data, teamId, year) {
  const saved = data.capPenalties?.[year]?.[teamId];
  const standing = capStanding(data, teamId, year);
  if (saved?.status === "applied") return { standing, applied: saved, penalty: saved, pickIds: [], notes: saved.notes || [] };
  if (!standing?.over) return { standing, penalty: null, pickIds: [], notes: [] };
  const consecutive = capConsecutive(data, teamId, year);
  const penalty = capPenaltyFor(standing.overspend, standing.cap, consecutive, year);
  const debt = capOutstanding(data, teamId, year);
  const auto = capForfeitPlan(data, teamId, penalty.owed, debt.points, debt.year);
  if (saved?.status === "planned" && Array.isArray(saved.pickIds)) {
    const ids = saved.pickIds.filter((id) => (data.picks || []).some((p) => p.id === id && p.currentOwner === teamId && spendingPickFree(data, p)));
    return { standing, penalty, consecutive, debt, pickIds: ids, notes: ["Picks chosen by the commissioner."], carryPoints: 0, manual: true };
  }
  return { standing, penalty, consecutive, debt, ...auto };
}
// Picks that can't be traded: ones a team over the cap could lose, its next first-rounder after a Tier 7 overspend, and
// every pick in a draft where it still owes points.
const capLockCache = new WeakMap();
function capLockedPicks(data) {
  const hit = capLockCache.get(data);
  if (hit && Date.now() - hit.at < 1000) return hit.locked;
  const locked = new Map();
  capLockCache.set(data, { at: Date.now(), locked });
  for (const year of capReviewYears(data)) {
    for (const { id } of nflTeams) {
      const plan = capTeamPlan(data, id, year);
      if (plan.applied || !plan.penalty) continue;
      const why = `The ${teamName(id)} are over the ${year} salary cap (Article 9): this pick could be forfeited.`;
      for (const pickId of plan.pickIds) locked.set(pickId, why);
      if (plan.penalty.tier === 7) for (const p of (data.picks || []).filter((x) => x.currentOwner === id && x.round === 1 && x.year === capDraftYear(year))) locked.set(p.id, `The ${teamName(id)} can't trade their next first-round pick until their Tier 7 cap penalty is paid (Article 9).`);
    }
  }
  for (const [y, row] of Object.entries(data.capPenalties || {})) for (const [id, r] of Object.entries(row || {})) {
    if (r?.status !== "applied" || !(r.carryPoints > 0) || r.carryPaid) continue;
    for (const p of (data.picks || []).filter((x) => x.currentOwner === id && x.year >= r.carryYear - 4 && x.year <= r.carryYear))
      locked.set(p.id, `The ${teamName(id)} still owe ${r.carryPoints} points of draft value for their ${y} cap penalty: no pick trades in that draft without league approval (Article 9, 4c).`);
  }
  return locked;
}
function applyCapPenalty(data, teamId, year, by = "Commissioner") {
  const plan = capTeamPlan(data, teamId, year);
  if (plan.applied) return { error: `The ${teamName(teamId)} ${year} cap penalty is already applied.` };
  if (!plan.penalty) return { error: `The ${teamName(teamId)} aren't over the ${year} cap.` };
  const picks = plan.pickIds.map((id) => data.picks.find((p) => p.id === id)).filter(Boolean);
  for (const pick of picks) {
    data.picks = data.picks.filter((p) => p.id !== pick.id);
    const made = new Set((data.draftHistory || []).filter((d) => d.year === pick.year).map((d) => d.pick));
    data.draftOrder = (data.draftOrder || []).filter((slot) => !(slot.pickId === pick.id && !made.has(slot.pick)));
  }
  // An earlier year's obligation this paid off.
  if (plan.debt?.points > 0) for (const row of Object.values(data.capPenalties || {})) { const r = row?.[teamId]; if (r?.status === "applied" && r.carryPoints > 0) r.carryPaid = true; }
  const what = picks.length ? picks.map((p) => `${p.year} ${ordinalRound(p.round)}-round pick${p.originalTeam !== teamId ? ` (from ${p.originalTeam})` : ""}`).join(", ") : "no picks";
  const pen = plan.penalty;
  logTransaction(data, { type: "other", teams: [teamId], player: "Salary cap penalty",
    details: `Article 9 penalty for being over the ${year} cap by ${formatCurrency(plan.standing.overspend)} (${pen.pct}%, Tier ${pen.tier} ${pen.name}${plan.consecutive > 1 ? `, ${plan.consecutive} years in a row` : ""}): forfeits ${what}.${plan.carryPoints ? ` Still owed: ${plan.carryPoints} points (Pick Value Obligation).` : ""}` });
  data.capPenalties = data.capPenalties || {};
  data.capPenalties[year] = data.capPenalties[year] || {};
  data.capPenalties[year][teamId] = { status: "applied", forfeited: JSON.parse(JSON.stringify(picks)), overspend: plan.standing.overspend, pct: pen.pct, tier: pen.tier,
    name: pen.name, round: pen.round, consecutive: plan.consecutive, owed: pen.owed, carryPoints: plan.carryPoints || 0, carryYear: plan.carryYear || null,
    notes: plan.notes, appliedAt: new Date().toISOString(), by };
  return { ok: true, picks };
}
function undoCapPenalty(data, teamId, year) {
  const saved = data.capPenalties?.[year]?.[teamId];
  if (saved?.status !== "applied") return { error: "There's nothing applied to undo." };
  for (const pick of saved.forfeited || []) if (!data.picks.some((p) => p.id === pick.id)) data.picks.push(pick);
  delete data.capPenalties[year][teamId];
  if (!Object.keys(data.capPenalties[year]).length) delete data.capPenalties[year];
  logTransaction(data, { type: "other", teams: [teamId], player: "Salary cap penalty",
    details: `Article 9 penalty for ${year} reversed by the commissioner: ${(saved.forfeited || []).length} pick${(saved.forfeited || []).length === 1 ? "" : "s"} returned.` });
  return { ok: true, count: (saved.forfeited || []).length };
}

// Home › Latest Stream: the league's YouTube channel. data.youtubeChannel = { id: "UC…" (24 characters) }
function validYoutubeChannel(channel) {
  return channel === undefined || channel === null || (typeof channel === "object" && typeof channel.id === "string" && /^UC[\w-]{22}$/.test(channel.id) &&
    (channel.apiKey === undefined || (typeof channel.apiKey === "string" && /^[\w-]{20,60}$/.test(channel.apiKey))));
}

// Combine results pasted under Draft setup: [{ year, name, ht?, wt?, forty?, bench?, vert?, broad?, cone?, shuttle?, arm?, hand? }]
const draftCombineFields = ["ht", "wt", "forty", "bench", "vert", "broad", "cone", "shuttle", "arm", "hand"];
function validDraftCombine(list) {
  if (list === undefined) return true;
  return Array.isArray(list) && list.length <= 6000 && list.every((c) => c && isIntegerInRange(c.year, 1936, 2100) &&
    typeof c.name === "string" && c.name.trim() && c.name.length <= 70 &&
    Object.keys(c).every((k) => k === "year" || k === "name" || (draftCombineFields.includes(k) && typeof c[k] === "string" && c[k].length <= 12)));
}

function validDraftPool(list) {
  if (list === undefined) return true;
  return Array.isArray(list) && list.length <= 4000 && list.every((p) => p && typeof p.id === "string" && p.id &&
    isIntegerInRange(p.year, 1936, 2100) && typeof p.name === "string" && p.name.trim() && p.name.length <= 70 &&
    (p.position === undefined || (typeof p.position === "string" && p.position.length <= 10)) &&
    (p.college === undefined || (typeof p.college === "string" && p.college.length <= 80)) &&
    (p.rank === undefined || isIntegerInRange(p.rank, 1, 5000)) &&
    (p.profile === undefined || validPlayerProfile(p.profile)) &&
    (p.classYear === undefined || classYears.includes(p.classYear)) && (p.unavailable === undefined || p.unavailable === "school"));
}

// data.careerSeasons = { [season]: { tables: { passing|rushing|receiving|defense|kicking: { headers, rows } } } }
// (League History › Career Stats).
function validCareerSeasons(seasons) {
  if (seasons === undefined) return true;
  if (!seasons || typeof seasons !== "object" || Array.isArray(seasons) || Object.keys(seasons).length > 120) return false;
  return Object.entries(seasons).every(([year, entry]) => /^\d{4}$/.test(year) && entry && typeof entry === "object" &&
    entry.tables && typeof entry.tables === "object" && !Array.isArray(entry.tables) &&
    Object.entries(entry.tables).every(([key, table]) => ["passing", "rushing", "receiving", "defense", "kicking"].includes(key) &&
      table && Array.isArray(table.headers) && table.headers.length <= 60 && table.headers.every((h) => typeof h === "string" && h.length <= 40) &&
      Array.isArray(table.rows) && table.rows.length <= 5000 &&
      table.rows.every((row) => Array.isArray(row) && row.length <= 60 && row.every((cell) => typeof cell === "string" && cell.length <= 80))));
}

// data.importedRecords = { from, through, source, importedAt, views: { game|rookie-game|season|rookie-season|career: { stat: [
//   { n name, t team, y season, y2?, ns?, w? week, o? opponent, h? home, v value }] } } }: NFL records added to the NBNFL Record
// Book with its Import NFL records button (record-book.js, from nfl-records.js).
// data.importedFranchiseRecords = { from, through, importedAt }: the NFL franchise records (nfl-franchise-records.js) are
// shown in the Record Book's team view, up to `through`. The records themselves stay in that file.
function validImportedFranchiseRecords(rec) {
  return rec === undefined || (rec && typeof rec === "object" && isIntegerInRange(rec.from, 1920, 2100) && isIntegerInRange(rec.through, 1920, 2100) &&
    (rec.importedAt === undefined || (typeof rec.importedAt === "string" && rec.importedAt.length <= 40)) && Object.keys(rec).length <= 3);
}
// data.franchiseLeaders = { [teamId]: { game|season|career|rookie-season|rookie-game: { stat: [{ id, n, y, y2?, v, o? }] } } }:
// franchise records the commissioner typed in on the Record Book's team view (for the years the NFL files don't cover).
const franchiseLeaderViews = ["game", "season", "career", "rookie-season", "rookie-game"];
function validFranchiseLeaders(fl) {
  if (fl === undefined) return true;
  if (!fl || typeof fl !== "object" || Array.isArray(fl)) return false;
  return Object.entries(fl).every(([team, byView]) => nflTeams.some((t) => t.id === team) && byView && typeof byView === "object" &&
    Object.entries(byView).every(([view, byStat]) => franchiseLeaderViews.includes(view) && byStat && typeof byStat === "object" && Object.keys(byStat).length <= 30 &&
      Object.entries(byStat).every(([stat, list]) => /^[a-zA-Z]{1,20}$/.test(stat) && Array.isArray(list) && list.length <= 50 &&
        list.every((e) => e && typeof e.id === "string" && e.id.length <= 60 && typeof e.n === "string" && e.n && e.n.length <= 80 &&
          isIntegerInRange(e.y, 1920, 2100) && (e.y2 === undefined || isIntegerInRange(e.y2, e.y, 2100)) &&
          typeof e.v === "number" && Number.isFinite(e.v) && e.v >= 0 && e.v <= 100000 && (e.o === undefined || (typeof e.o === "string" && e.o.length <= 30))))));
}
function validImportedRecords(rec) {
  if (rec === undefined) return true;
  if (!rec || typeof rec !== "object" || !isIntegerInRange(rec.from, 1920, 2100) || !isIntegerInRange(rec.through, 1920, 2100) ||
      !rec.views || typeof rec.views !== "object") return false;
  const views = Object.entries(rec.views);
  if (views.length > 10) return false;
  return views.every(([, byStat]) => byStat && typeof byStat === "object" && Object.keys(byStat).length <= 30 &&
    Object.values(byStat).every((list) => Array.isArray(list) && list.length <= 50 && list.every((e) => e && typeof e.n === "string" && e.n.length <= 80 &&
      (e.t === undefined || (typeof e.t === "string" && e.t.length <= 30)) && isIntegerInRange(e.y, 1920, 2100) &&
      typeof e.v === "number" && Number.isFinite(e.v) && (e.o === undefined || (typeof e.o === "string" && e.o.length <= 30)))));
}

// data.draftQueues = { [year]: { [teamId]: [poolId, …] } } (draft-room.js).
function validDraftQueues(queues) {
  if (queues === undefined) return true;
  if (!queues || typeof queues !== "object" || Array.isArray(queues)) return false;
  return Object.entries(queues).every(([year, teams]) => /^\d{4}$/.test(year) && teams && typeof teams === "object" && !Array.isArray(teams) &&
    Object.entries(teams).every(([team, ids]) => nflTeams.some(({ id }) => id === team) && Array.isArray(ids) && ids.length <= 50 &&
      ids.every((id) => typeof id === "string" && id.length <= 80)));
}

// A prospect's year in school: FR, SO, JR, SR (and GR), with "RS " in front for a redshirt. Shown as "(RS) JR".
const classYears = ["FR", "RS FR", "SO", "RS SO", "JR", "RS JR", "SR", "RS SR", "GR"];
function normalizeClassYear(text) {
  let t = String(text || "").trim().toUpperCase().replace(/[().\-_]/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return "";
  let rs = false;
  const m = t.match(/^(REDSHIRT|RS|R)\s*(.*)$/);
  if (m && m[2]) { rs = true; t = m[2].trim(); }
  const base = /^(FR|FRESHMAN|FRESH)$/.test(t) ? "FR" : /^(SO|SOPH|SOPHOMORE)$/.test(t) ? "SO" : /^(JR|JUNIOR)$/.test(t) ? "JR"
    : /^(SR|SENIOR)$/.test(t) ? "SR" : /^(GR|GRAD|GRADUATE|5TH|SUPER SENIOR)$/.test(t) ? "GR" : "";
  if (!base) return "";
  return rs && base !== "GR" ? `RS ${base}` : base;
}
const classYearText = (year) => (year ? String(year).replace(/^RS /, "(RS) ") : "");
// The class year of the Draft Pool prospect behind a draft pick (by poolId, else his name in that draft's pool).
function draftPickClassYear(data, pick) {
  const pool = (data?.draftPool || []).filter((p) => p.year === pick.year);
  const key = normalizePlayerName(pick.player);
  const p = pool.find((x) => x.id === pick.poolId) || pool.find((x) => normalizePlayerName(x.name) === key);
  return classYearText(p?.classYear);
}

function validInsiderCustom(data) {
  const reporters = data.insiderReporters, posts = data.insiderPosts;
  const teamIds = new Set(nflTeams.map(({ id }) => id));
  if (reporters !== undefined && (!Array.isArray(reporters) || reporters.length > 50 || !reporters.every((r) => r && typeof r.id === "string" && r.id && validReporterFields(r)))) return false;
  // data.insiderBuiltinEdits = { insider: { name, handle, color, photo? }, sources: {…} }: admin edits to the built-in reporters.
  const edits = data.insiderBuiltinEdits;
  if (edits !== undefined && (!edits || typeof edits !== "object" || Array.isArray(edits) ||
      !Object.entries(edits).every(([id, r]) => ["insider", "sources"].includes(id) && validReporterFields(r)))) return false;
  // data.insiderLocked = [reporterId]: reporters the commissioner made unavailable to post as (Manage Reporters).
  const locked = data.insiderLocked;
  if (locked !== undefined && (!Array.isArray(locked) || locked.length > 60 || !locked.every((id) => typeof id === "string" && id.length <= 80))) return false;
  if (posts !== undefined && (!Array.isArray(posts) || posts.length > 2000 || !posts.every((p) => p && typeof p.id === "string" && p.id &&
      typeof p.reporterId === "string" && typeof p.text === "string" && p.text.trim() && p.text.length <= 600 &&
      Array.isArray(p.teams) && p.teams.length <= 3 && p.teams.every((t) => teamIds.has(t)) &&
      typeof p.createdAt === "string" && typeof p.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p.date)))) return false;
  return true;
}


// ---- Madden overalls, week by week (team sheet › Team Actions › Player Ratings, player profile chart) ----
// data.ratings = { [season]: { players: { [playerId]: { base, d: { [week]: change }, n: { [week]: note } } },
//                                upgrades: { [teamId]: { [week]: [playerId, …] } } } }
// base is the Madden overall at the start of the season. d holds each week's Madden roster-update change (+/-).
// League rule: a player's league overall only catches up to his Madden overall when he's updated. Each team picks up
// to 3 players a week to update (a change from an earlier week can be picked up later, only while the team has fewer than 3
// players with a +1 or +2 that week: ratingCarryoverProblem), and any player whose change
// that week is +3/-3 or more is updated automatically (that doesn't use one of the 3). An update applies everything
// still waiting, so a player who's updated after +1 and +1 goes up 2 (and after −1 and +1 he can still be updated: net 0).
// Weeks 1-18 are the regular season; 19-22 are the playoff rounds.
const ratingPlayoffRounds = [["Wild Card", "WC"], ["Divisional", "DIV"], ["Conference Championship", "CONF"], ["Super Bowl", "SB"]];
const ratingWeeks = regularSeasonWeeks + ratingPlayoffRounds.length;
const ratingWeekLabel = (w, short = false) => w === 0 ? "Start" : w <= regularSeasonWeeks ? (short ? `W${w}` : `Week ${w}`)
  : ratingPlayoffRounds[w - regularSeasonWeeks - 1][short ? 1 : 0];
const ratingUpgradesPerWeek = 3;
const ratingAutoThreshold = 3;
const ratingClamp = (v) => Math.max(0, Math.min(99, v));

function validRatings(ratings) {
  if (ratings === undefined) return true;
  if (!ratings || typeof ratings !== "object" || Array.isArray(ratings) || Object.keys(ratings).length > 40) return false;
  const weekKey = (k) => /^\d{1,2}$/.test(k) && Number(k) >= 1 && Number(k) <= ratingWeeks;
  return Object.entries(ratings).every(([year, season]) => /^\d{4}$/.test(year) && season && typeof season === "object" &&
    (season.players === undefined || (season.players && typeof season.players === "object" && Object.keys(season.players).length <= 6000 &&
      Object.values(season.players).every((r) => r && typeof r === "object" &&
        (r.base === undefined || r.base === null || isIntegerInRange(r.base, 0, 99)) &&
        (r.d === undefined || (r.d && typeof r.d === "object" && Object.entries(r.d).every(([k, v]) => weekKey(k) && isIntegerInRange(v, -99, 99)))) &&
        (r.n === undefined || (r.n && typeof r.n === "object" && Object.entries(r.n).every(([k, v]) => weekKey(k) && typeof v === "string" && v.length <= 300))) &&
        (r.o === undefined || (r.o && typeof r.o === "object" && Object.entries(r.o).every(([k, v]) => weekKey(k) && v === true)))))) &&
    (season.links === undefined || (season.links && typeof season.links === "object" && Object.keys(season.links).length <= 6000 &&
      Object.values(season.links).every((v) => typeof v === "string" && v.length <= 20))) &&
    (season.upgrades === undefined || (season.upgrades && typeof season.upgrades === "object" &&
      Object.entries(season.upgrades).every(([team, weeks]) => nflTeams.some(({ id }) => id === team) && weeks && typeof weeks === "object" &&
        Object.entries(weeks).every(([k, ids]) => weekKey(k) && Array.isArray(ids) && ids.length <= 60 && ids.every((id) => typeof id === "string" && id.length <= 80))))));
}

function ratingsSeason(data, season, create = false) {
  if (!data.ratings) { if (!create) return null; data.ratings = {}; }
  if (!data.ratings[season]) { if (!create) return null; data.ratings[season] = { players: {}, upgrades: {} }; }
  const s = data.ratings[season];
  if (create) { s.players ||= {}; s.upgrades ||= {}; }
  return s;
}
function ratingRecord(data, season, playerId, create = false) {
  const s = ratingsSeason(data, season, create);
  if (!s) return null;
  if (!s.players?.[playerId] && create) s.players[playerId] = {};
  return s.players?.[playerId] || null;
}
// Weeks (numbers) in which any team picked this player to be updated.
function ratingElectedWeeks(data, season, playerId) {
  const ups = ratingsSeason(data, season)?.upgrades || {};
  const weeks = new Set();
  for (const byWeek of Object.values(ups)) for (const [w, ids] of Object.entries(byWeek)) if (ids.includes(playerId)) weeks.add(Number(w));
  return weeks;
}

// The season, week by week: [{ week, change, note, madden, overall, pending, state, elected }] for weeks 0 (start) … ratingWeeks.
// state for a week's change: "elected" / "auto" (applied by an update in that week or later), "pending" (still waiting), "" (no change).
function ratingTimeline(data, season, playerId) {
  const r = ratingRecord(data, season, playerId) || {};
  const base = Number.isInteger(r.base) ? r.base : null;
  const elected = ratingElectedWeeks(data, season, playerId);
  const rows = [{ week: 0, change: 0, note: "", madden: base, overall: base, pending: 0, state: "", elected: false }];
  let madden = base ?? 0, overall = base ?? 0, waiting = [];
  for (let w = 1; w <= ratingWeeks; w += 1) {
    const change = Number(r.d?.[w]) || 0;
    madden += change;
    const row = { week: w, change, note: r.n?.[w] || "", madden: base === null ? null : ratingClamp(madden), overall: null, pending: 0, state: change ? "pending" : "", elected: elected.has(w) };
    rows.push(row);
    if (change) waiting.push(row);
    const auto = Math.abs(change) >= ratingAutoThreshold || r.o?.[w] === true; // r.o: the commissioner set his overall by hand that week
    if ((auto || row.elected) && waiting.length) {
      for (const done of waiting) done.state = done === row && auto ? "auto" : row.elected ? "elected" : "auto";
      overall = madden;
      waiting = [];
    }
    // League rule: once the Super Bowl is played, every player's league overall becomes his final Madden overall.
    if (w === ratingWeeks && waiting.length && seasonCrowned(data, season)) {
      for (const done of waiting) done.state = "auto";
      overall = madden;
      waiting = [];
    }
    row.overall = base === null ? null : ratingClamp(overall);
    row.pending = madden - overall;
  }
  return rows;
}
// League overall now (after the latest week with anything entered), or null when no starting overall is set.
function ratingCurrent(data, season, playerId, week = ratingLatestWeek(data, season)) {
  return ratingTimeline(data, season, playerId)[Math.max(0, Math.min(ratingWeeks, week))].overall;
}
// League overall for a list of players this season ({ id → overall or null }), working out the latest week once.
// A player with nothing for this season yet (a new league year before its ratings are in) keeps last season's final
// overall once that season's Super Bowl has been played.
function currentOveralls(data, playerIds) {
  const season = seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0];
  const week = ratingLatestWeek(data, season);
  const last = seasonCrowned(data, season - 1) && ratingsSeason(data, season - 1) ? season - 1 : null;
  return Object.fromEntries(playerIds.map((id) => {
    try {
      const now = ratingCurrent(data, season, id, week);
      return [id, now ?? (last !== null ? ratingCurrent(data, last, id, ratingWeeks) : null)];
    } catch { return [id, null]; }
  }));
}
// The latest week with a change or an update entered for anyone (0 before Week 1); the Super Bowl week once it's played.
function ratingLatestWeek(data, season) {
  const s = ratingsSeason(data, season);
  if (!s) return 0;
  if (seasonCrowned(data, season)) return ratingWeeks;
  let latest = 0;
  for (const r of Object.values(s.players || {})) for (const [w, v] of Object.entries(r.d || {})) if (v) latest = Math.max(latest, Number(w));
  for (const byWeek of Object.values(s.upgrades || {})) for (const [w, ids] of Object.entries(byWeek)) if (ids.length) latest = Math.max(latest, Number(w));
  return latest;
}
const ratingTeamPicks = (data, season, teamId, week) => ratingsSeason(data, season)?.upgrades?.[teamId]?.[week] || [];

// Pick (or un-pick) a player to be updated in a week. Returns "" or a reason it can't be done.
// Mid-season signings: a player who joined his team after the season started (that season's joinedWeek, set when he
// signs) gets his first update with that team without using one of its 3 picks. Free = the first week, from the week he
// joined, that the team picks him.
function ratingFreePick(data, season, teamId, playerId, week) {
  const found = findPlayerById(data, playerId);
  if (!found || found.source !== "sheet" || found.teamId !== teamId) return false;
  const joined = found.player.seasons?.[season]?.joinedWeek;
  if (!isIntegerInRange(joined, 1, regularSeasonWeeks) || week < joined) return false;
  const ups = ratingsSeason(data, season)?.upgrades?.[teamId] || {};
  for (let w = joined; w < week; w += 1) if ((ups[w] || []).includes(playerId)) return false;
  return true;
}
// A team's picks for a week that count toward the 3 (mid-season signings' first update doesn't).
function ratingCountedPicks(data, season, teamId, week) {
  return ratingTeamPicks(data, season, teamId, week).filter((id) => !ratingFreePick(data, season, teamId, id, week));
}

// Does he have any rating change not yet applied as of `week` (this week's included)? An update brings him to his current
// Madden overall whatever the changes add up to (a −1 then a +1 can be updated: net 0).
function ratingHasWaiting(data, season, playerId, week, rows = ratingTimeline(data, season, playerId)) {
  const r = ratingRecord(data, season, playerId) || {};
  if (rows[week]?.change) return true;
  for (let k = week - 1; k >= 1; k -= 1) {
    const applied = rows[k].elected || Math.abs(rows[k].change) >= ratingAutoThreshold || r.o?.[k] === true;
    if (applied) return false;
    if (rows[k].change) return true;
  }
  return false;
}
// Earlier-week upgrades: a player with no change this week but one still waiting from an earlier week (e.g. a +1 in
// Week 9 that wasn't picked) can only be used when the team has fewer than 3 players with a +1 or +2 this week, and only
// to fill the rest of its 3 (2 players up this week → 1 from an earlier week). Mid-season signings' free first update
// doesn't count either way.
// Only main-roster players can be upgraded: practice squad players can't be picked, don't count toward a week's +1/+2s,
// and aren't on the automatic upgrade list.
function ratingOnPracticeSquad(data, season, playerId) {
  const found = findPlayerById(data, playerId, { waivers: false });
  return Boolean(found && isPracticeSquad(seasonEntry(found.player, season)));
}
function ratingWeekUpsAvailable(data, season, teamId, week) {
  let count = 0;
  for (const p of data.teams?.[teamId]?.roster || []) {
    if (!isPlayerOnSeason(p, season) || (typeof isRetiredPlayer === "function" && isRetiredPlayer(p)) || isPracticeSquad(seasonEntry(p, season))) continue;
    let row;
    try { row = ratingTimeline(data, season, p.id)[week]; } catch { continue; }
    if (row && row.overall !== null && row.change >= 1 && row.change < ratingAutoThreshold) count += 1;
  }
  return count;
}
const ratingIsCarryover = (data, season, playerId, week, rows = ratingTimeline(data, season, playerId)) =>
  !rows[week]?.change && ratingHasWaiting(data, season, playerId, week, rows);
// "" when he can be picked as an earlier-week upgrade (or isn't one), otherwise why not. available: ratingWeekUpsAvailable, if known.
function ratingCarryoverProblem(data, season, teamId, playerId, week, rows = ratingTimeline(data, season, playerId), available = null) {
  if (!ratingIsCarryover(data, season, playerId, week, rows) || ratingFreePick(data, season, teamId, playerId, week)) return "";
  const ups = available ?? ratingWeekUpsAvailable(data, season, teamId, week);
  const room = ratingUpgradesPerWeek - ups;
  if (room <= 0) return `Upgrades from an earlier week can only be used when your team has fewer than ${ratingUpgradesPerWeek} players with a +1 or +2 in ${ratingWeekLabel(week)} (you have ${ups}).`;
  const used = ratingCountedPicks(data, season, teamId, week).filter((id) => id !== playerId && ratingIsCarryover(data, season, id, week)).length;
  if (used >= room) return `You have ${ups} player${ups === 1 ? "" : "s"} with a +1 or +2 in ${ratingWeekLabel(week)}, so you can add ${room} from an earlier week, and you've already picked ${used === 1 ? "one" : used}.`;
  return "";
}
// The week a pick goes into: picking a player's change from an earlier week (one not already picked there) uses one of
// the current (latest) ratings week's 3, as an earlier-week upgrade (ratingCarryoverProblem).
// The week a team is picking for now: its earliest ratings week that's still open (not over in the league, not locked
// in) and has something to pick (a +1/+2) or picks already. Teams work through the weeks in order, so with Week 10
// still open, Week 10's picks go to Week 10 even if EA is up to Week 15.
function ratingCurrentPickWeek(data, season, teamId) {
  let last = ratingLatestWeek(data, season);
  for (let w = 1; w <= ratingLatestWeek(data, season); w += 1) {
    if (ratingWeekAhead(data, w)) { last = Math.max(1, w - 1); break; } // later weeks aren't open yet
    if (ratingWeekClosed(data, w) || upgradeLockFor(data, season, teamId, w)) continue;
    if (ratingTeamPicks(data, season, teamId, w).length || ratingWeekUpsAvailable(data, season, teamId, w) > 0) return w;
  }
  return last;
}
// Picking a change from a week before the team's current pick week (one that week is over or locked) uses one of the
// current week's 3, as an earlier-week upgrade (ratingCarryoverProblem). Any other week's change is picked in its own week.
// The commissioner picks a change in its own week (e.g. fixing a past week), never carried into the current one.
function ratingPickWeek(data, season, teamId, playerId, week, current = ratingCurrentPickWeek(data, season, teamId)) {
  if (typeof siteIsCommissioner === "function" && siteIsCommissioner()) return week;
  return week < current && !ratingTeamPicks(data, season, teamId, week).includes(playerId) ? current : week;
}
function toggleRatingUpgrade(data, season, teamId, playerId, week) {
  week = ratingPickWeek(data, season, teamId, playerId, week);
  if (typeof ratingMayEditWeek === "function" && !ratingMayEditWeek(data, week)) return ratingWeekClosedText(week, data);
  if (typeof upgradeLockFor === "function" && upgradeLockFor(data, season, teamId, week)) return `${ratingWeekLabel(week)} upgrades are locked in. Ask the commissioner to unlock them (Admin › Stream Updates › Player Upgrades).`;
  const picks = ratingTeamPicks(data, season, teamId, week);
  if (picks.includes(playerId)) {
    const s = ratingsSeason(data, season, true);
    s.upgrades[teamId][week] = picks.filter((id) => id !== playerId);
    if (!s.upgrades[teamId][week].length) delete s.upgrades[teamId][week];
    return "";
  }
  if (ratingOnPracticeSquad(data, season, playerId)) return "Only players on the main roster can be upgraded. Promote him from the practice squad first.";
  const row = ratingTimeline(data, season, playerId)[week];
  if (row.overall === null) return "Enter his starting overall first.";
  if (!ratingHasWaiting(data, season, playerId, week)) return "He has no rating change waiting to be applied this week.";
  if (Math.abs(row.change) >= ratingAutoThreshold) return "He's updated automatically this week (a change of 3 or more).";
  const carry = ratingCarryoverProblem(data, season, teamId, playerId, week);
  if (carry) return carry;
  if (ratingCountedPicks(data, season, teamId, week).length >= ratingUpgradesPerWeek && !ratingFreePick(data, season, teamId, playerId, week))
    return `You've already picked ${ratingUpgradesPerWeek} players to update in ${ratingWeekLabel(week)}.`;
  const s = ratingsSeason(data, season, true);
  (s.upgrades[teamId] ||= {})[week] = [...picks, playerId];
  return "";
}

// Commissioner: set a player's overall by hand (for players Madden's ratings site doesn't have). Before Week 1's ratings
// it's his starting overall; after that it's a change in the latest ratings week that counts right away (r.o), so it
// doesn't use a team's upgrade picks. A player with no overall yet is marked "not in Madden" so the EA import leaves him alone.
function setManualOverall(data, season, playerId, value) {
  if (!isIntegerInRange(value, 0, 99)) return { error: "Overall goes from 0 to 99." };
  const week = ratingLatestWeek(data, season);
  const r = ratingRecord(data, season, playerId, true);
  const s = ratingsSeason(data, season, true);
  const found = findPlayerById(data, playerId);
  if (!Number.isInteger(r.base) && s.links?.[playerId] === undefined && !found?.player.profile?.maddenId) (s.links ||= {})[playerId] = "";
  if (!Number.isInteger(r.base) || week === 0) {
    const before = Number.isInteger(r.base) ? ratingTimeline(data, season, playerId)[week].madden : null;
    if (!Number.isInteger(r.base)) { r.base = value; return { week: 0, text: `Starting overall set to ${value}.` }; }
    r.base = ratingClamp(r.base + value - before);
    return { week: 0, text: `Starting overall set to ${value}.` };
  }
  const now = ratingTimeline(data, season, playerId)[week];
  const change = (Number(r.d?.[week]) || 0) + value - now.madden;
  r.d ||= {}; r.o ||= {};
  if (change) { r.d[week] = change; r.o[week] = true; }
  else { delete r.d[week]; delete r.o[week]; }
  if (!Object.keys(r.o).length) delete r.o;
  const n = (r.n ||= {});
  if (change) n[week] = "Overall set by the commissioner"; else delete n[week];
  if (!Object.keys(n).length) delete r.n;
  return { week, text: `Overall set to ${value} as of ${ratingWeekLabel(week)}.` };
}

// Players the commissioner matched by hand: data.ratings[season].links = { playerId: eaId, or "" for "not in Madden" }.
// ---- EA ratings import (Admin › Madden Ratings; data from tools/ea_ratings.py → ea-ratings.json) ----
// ea = { edition, releases: [{ id, label, week, ratings: { eaId: [overall, notes] } }], players: { eaId: [name, pos, team] } }
// Week 0 (Launch Ratings) becomes each player's starting overall; every later release becomes that week's change
// (its overall minus the one before) with EA's attribute changes as the note. Picks already made are kept.
const eaNameAliases = { "decobie durant": "cobie durant", "michael hall": "mike hall" };
function eaNormalizeName(name) {
  let n = String(name || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[.',’]/g, "").replace(/-/g, " ");
  n = n.replace(/\s+(jr|sr|ii|iii|iv|v)$/, "").replace(/\s+/g, " ").trim();
  return eaNameAliases[n] || n;
}
function validEaRatingsFile(ea) {
  return ea && ea.schema === "nbf-ea-ratings" && Array.isArray(ea.releases) && ea.releases.length && ea.players && typeof ea.players === "object" &&
    ea.releases.every((r) => r && Number.isInteger(r.week) && r.week >= 0 && r.week <= ratingWeeks && r.ratings && typeof r.ratings === "object") &&
    ea.releases.some((r) => r.week === 0);
}
// New EA ratings go into the league on their own: when someone who can save opens the home page or their team page
// on the site, and ea-ratings.json (refreshed hourly by the "EA Madden ratings" GitHub Action) has releases the league
// hasn't applied yet, they're applied and saved, so the new week's ratings can be picked for upgrades right away.
// Checked at most every 15 minutes per browser. onApplied(data) lets the page show the new ratings.
// Waivers whose timer has run out are processed on their own: the first signed-in member or commissioner to open a
// page that calls this (home, front office, waiver wire) processes them, exactly as "Process all" would (claiming
// team highest in the waiver order, or clears to free agency). onDone(data, messages) when something was processed.
function waiverAutoProcess(onDone) {
  try {
    if (typeof siteHosted === "function" && siteHosted()) {
      const me = siteMe();
      if (me.canEdit === false || !(me.isCommissioner || me.access === "member" || (typeof siteIsCommissioner === "function" && siteIsCommissioner()))) return false;
    }
    if (typeof siteMayEditPage === "function" && !siteMayEditPage()) return false;
    // A GM or Coach whose moves need approval doesn't run it: their save would be held as a request and reload the
    // page, which would run it again (one request per reload). The Owner or a commissioner processes them instead.
    if (typeof siteNeedsMoveApproval === "function" && siteNeedsMoveApproval()) return false;
    const data = readStoredOffice();
    if (!data || !Array.isArray(data.waivers)) return false;
    const expired = openWaivers(data).filter((w) => waiverExpired(w));
    if (!expired.length) return false;
    const messages = expired.map((w) => processWaiver(data, w));
    if (writeStoredOffice(data) === false) return false;
    onDone?.(data, messages);
    return true;
  } catch { return false; } // never get in the way of the page
}
async function eaAutoApply(onApplied) {
  try {
    if (typeof siteHosted !== "function" || !siteHosted() || location.protocol === "file:") return false;
    const me = siteMe();
    if (me.canEdit === false || !(me.isCommissioner || me.access === "member" || (typeof siteIsCommissioner === "function" && siteIsCommissioner()))) return false;
    if (typeof siteMayEditPage === "function" && !siteMayEditPage()) return false;
    const key = "nbnfl-ea-auto";
    const last = Number(localStorage.getItem(key)) || 0;
    if (Date.now() - last < 15 * 60 * 1000) return false;
    localStorage.setItem(key, String(Date.now()));
    const response = await fetch(`ea-ratings.json?h=${Math.floor(Date.now() / 600000)}`);
    if (!response.ok) return false;
    const ea = await response.json();
    if (!validEaRatingsFile(ea)) return false;
    const data = readStoredOffice();
    if (!data) return false;
    const season = seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0];
    const applied = data.ratings?.[season]?.ea?.labels || [];
    const labels = [...ea.releases].sort((a, b) => a.week - b.week).map((r) => String(r.label || ratingWeekLabel(r.week)).slice(0, 40));
    if (labels.length <= applied.length && labels.every((l, i) => l === applied[i])) return false; // nothing new
    const result = applyEaRatings(data, ea, season);
    if (result.error) return false;
    if (writeStoredOffice(data) === false) return false;
    onApplied?.(data, result);
    return true;
  } catch { return false; } // never get in the way of the page
}
function applyEaRatings(data, ea, season = seasons.includes(currentLeagueYear()) ? currentLeagueYear() : seasons[0]) {
  if (!validEaRatingsFile(ea)) return { error: "That isn't an EA ratings file from tools/ea_ratings.py (it needs Launch Ratings and the weekly releases)." };
  const releases = [...ea.releases].sort((a, b) => a.week - b.week);
  const byName = new Map(), byLast = new Map();
  for (const [id, [name, pos, team = "", college = "", birth = ""]] of Object.entries(ea.players)) {
    const key = eaNormalizeName(name);
    const entry = { id, name, pos, team, college, birth };
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(entry);
    const last = key.split(" ").pop();
    if (!byLast.has(last)) byLast.set(last, []);
    byLast.get(last).push(entry);
  }
  const s = ratingsSeason(data, season, true);
  s.links ||= {};
  const launch = releases.find((r) => r.week === 0)?.ratings || {};
  const optionLabel = (o) => `${o.name} · ${o.pos || "?"} · ${o.team || "Free agent"}${o.college ? ` · ${o.college}` : ""}${launch[o.id] ? ` · ${launch[o.id][0]} OVR` : ""}`;
  const school = (c) => String(c || "").toLowerCase().replace(/[^a-z]/g, "");
  const teamName = (id) => nflTeams.find((t) => t.id === id)?.name || "";
  // Same-name players: narrow by position group, then the player's real NFL team, birth date and college
  // (from his profile or the NFL data snapshot when this page has it). Returns the one EA entry, or the leftovers.
  function pick(player, options) {
    const position = player.seasons?.[season]?.position || player.position || "";
    const nfl = typeof matchNflExperience === "function" ? matchNflExperience(player.name, position, null) : null;
    const record = nfl?.record || (nfl?.candidates?.length === 1 ? nfl.candidates[0] : null);
    const birth = player.birthDate || record?.birthDate || "";
    const college = playerProfile(player).college || record?.college || "";
    const nflTeam = record?.team ? teamName(record.team) : "";
    for (const narrow of [
      (c) => c.filter((o) => positionFamily(o.pos) === positionFamily(position)),
      (c) => birth ? c.filter((o) => o.birth === birth) : [],
      (c) => nflTeam ? c.filter((o) => o.team === nflTeam) : [],
      (c) => college ? c.filter((o) => school(o.college) === school(college)) : []
    ]) {
      if (options.length === 1) break;
      const narrowed = narrow(options);
      if (narrowed.length) options = narrowed;
    }
    return options;
  }
  const review = [];
  const weeksCovered = new Set(releases.filter((r) => r.week > 0).map((r) => r.week));
  let matched = 0;
  const unmatched = [], ambiguous = [];
  const written = new Set();
  // A player's season overall from EA: the launch rating, then each weekly release as a change.
  const writeRatings = (playerId, eaId) => {
    written.add(playerId);
    const r = (s.players[playerId] ||= {});
    let prev = null;
    for (const release of releases) {
      const row = release.ratings[eaId];
      if (!row) continue;
      const [overall, note] = row;
      if (release.week === 0) { r.base = overall; prev = overall; continue; }
      // First seen after Launch Ratings (a free agent added from maddenratings.com, a player EA added mid-season):
      // that rating is his starting overall when he doesn't have one yet.
      if (prev === null) { if (r.base == null) r.base = overall; prev = overall; continue; }
      const change = overall - prev;
      prev = overall;
      r.d ||= {}; r.n ||= {};
      if (change) { r.d[release.week] = change; if (note) r.n[release.week] = String(note).slice(0, 300); else delete r.n[release.week]; }
      else { delete r.d[release.week]; delete r.n[release.week]; }
    }
    // A week EA has a release for but this player wasn't in keeps no stale change.
    for (const w of weeksCovered) if (!releases.some((rel) => rel.week === w && rel.ratings[eaId])) { delete r.d?.[w]; delete r.n?.[w]; }
  };
  for (const [teamId, team] of Object.entries(data.teams || {})) {
    for (const player of team.roster) {
      if (!isPlayerOnSeason(player, season) || isRetiredPlayer(player)) continue;
      const linked = s.links[player.id];
      if (linked === "") continue; // marked "not in Madden" by the commissioner
      // His stored Madden ID wins; then an older hand match; then matching by name.
      const stored = player.profile?.maddenId;
      let options = stored && ea.players[stored] ? [{ id: stored }] : linked && ea.players[linked] ? [{ id: linked }]
        : pick(player, byName.get(eaNormalizeName(player.name)) || []);
      if (options.length !== 1) {
        const label = `${player.name} (${teamId})`;
        const kind = options.length ? "ambiguous" : "unmatched";
        (options.length ? ambiguous : unmatched).push(label);
        const choices = options.length ? options : (byLast.get(eaNormalizeName(player.name).split(" ").pop()) || [])
          .filter((o) => positionFamily(o.pos) === positionFamily(seasonEntry(player, season).position)).slice(0, 12);
        review.push({ playerId: player.id, label: label.slice(0, 90), kind, options: choices.slice(0, 12).map((o) => [o.id, optionLabel(o).slice(0, 120)]) });
        continue;
      }
      const eaId = options[0].id;
      if (player.profile?.maddenId !== eaId) player.profile = { ...(player.profile || {}), maddenId: eaId };
      if (s.links[player.id]) delete s.links[player.id]; // now kept on his profile
      writeRatings(player.id, eaId);
      matched += 1;
    }
  }
  // Player Contracts (free agents and others not on a salary sheet) get their Madden ID too, when the name is a clear
  // match, and their ratings, so free agent lists can show an overall.
  for (const player of data.contractPlayers || []) {
    if (!(player.profile?.maddenId && ea.players[player.profile.maddenId])) {
      const options = pick(player, byName.get(eaNormalizeName(player.name)) || []);
      if (options.length === 1) player.profile = { ...(player.profile || {}), maddenId: options[0].id };
    }
    const eaId = player.profile?.maddenId;
    if (eaId && ea.players[eaId] && !written.has(player.id) && !isRetiredPlayer(player)) writeRatings(player.id, eaId);
  }
  s.ea = { updatedAt: new Date().toISOString(), edition: String(ea.edition || "").slice(0, 8),
    labels: releases.map((r) => String(r.label || ratingWeekLabel(r.week)).slice(0, 40)).slice(0, 30), matched,
    unmatched: unmatched.slice(0, 300).map((n) => n.slice(0, 90)), ambiguous: ambiguous.slice(0, 100).map((n) => n.slice(0, 90)),
    review: review.slice(0, 400) };
  return { matched, unmatched, ambiguous, releases: releases.map((r) => r.label || ratingWeekLabel(r.week)) };
}

// Collapsible cards: a .management-panel with data-collapsible="key" gets a Collapse / Expand button in its heading.
// Collapsed or not is remembered in this browser per key.
function setupCollapsiblePanels(root = document) {
  for (const panel of root.querySelectorAll("[data-collapsible]:not([data-collapse-ready])")) {
    const heading = panel.querySelector(":scope > .panel-heading");
    if (!heading) continue;
    panel.dataset.collapseReady = "1";
    const body = document.createElement("div");
    body.className = "panel-collapse-body";
    body.id = `${panel.id || panel.dataset.collapsible}-body`;
    while (heading.nextSibling) body.append(heading.nextSibling);
    panel.append(body);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "workspace-button panel-collapse";
    button.setAttribute("aria-controls", body.id);
    heading.append(button);
    const key = `nbnfl-collapse-${panel.dataset.collapsible}`;
    const set = (open, remember) => {
      body.hidden = !open;
      panel.classList.toggle("is-collapsed", !open);
      button.setAttribute("aria-expanded", String(open));
      button.textContent = open ? "Collapse" : "Expand";
      if (remember) try { localStorage.setItem(key, open ? "1" : "0"); } catch { /* fine */ }
    };
    let open = true;
    try { open = localStorage.getItem(key) !== "0"; } catch { /* open */ }
    set(open, false);
    button.addEventListener("click", () => set(body.hidden, true));
    panel.openCollapsible = () => set(true, false);
  }
}
document.addEventListener("DOMContentLoaded", () => setupCollapsiblePanels());

// The made-up fans and the rest of the NBNFL Twitter cast (fanTweets): fan-voices.js.

// ---- Compensatory picks (CBA Appendix V, as Over The Cap projects them; NBNFL signing deadline June 1) ----
// data.compPicks = { [draftYear]: { cfas: [{ id, player, playerId?, pos, lostBy, gainedBy, apy, years, signed?, accrued?,
//   snaps?, honors?, exclude? }] } }: the unrestricted free agents who left one team for another in the offseason before
// that draft. Everything else is worked out:
//  • A CFA must sign by June 1 of that offseason (NBNFL deadline), must not have re-signed with his own team, and a 1-year
//    deal at or under the minimum-salary line ($1.75M in 2020, +$20,000 every two years) doesn't count. The commissioner
//    can exclude a player for any other reason (released, option declined, Veteran Salary Benefit deal…).
//  • Final Numerical Value = APY ranking points (every rostered player that season ranked by APY: the lowest gets 1, the
//    next 2…) + playing-time points (1 per % of his team's games he played, if 25% or more; kickers: 2 per FG attempt
//    + 1 per FG made) + honors (20 for 1st-team All-Pro, 5 for All-Conference). Snap counts aren't tracked, so games
//    played in the box scores stand in for snaps unless the commissioner enters his snap %.
//  • His percentile among every rostered player sets the round: top 5% → 3rd, top 10% → 4th, top 15% → 5th, top 25% →
//    6th, top 35% → 7th; below that he isn't a CFA. A non-QB with 10+ accrued seasons is worth a 5th at best.
//  • Cancellations (§3a): each CFA gained, highest value first, cancels the highest-valued CFA lost in the same round;
//    if none, the highest-valued one in a lower round; only if none of those, one in a higher round (the closest).
//  • A team with more CFAs lost than gained gets a pick for each one left, 4 at most (the best 4). A team with as many
//    lost as gained gets a 7th (after the other 7ths) if its lost CFAs' values beat its gained by more than 300 points.
//  • 32 comp picks a year: ordered by round, then the value of the CFA lost; past 32 none are awarded. Fewer than 32:
//    supplemental picks fill up to 32 in draft order (as an 8th round would go).
const compRounds = [[95, 3], [90, 4], [85, 5], [75, 6], [65, 7]];
const compMaxPicks = 32, compMaxPerTeam = 4, compNetValueGap = 300;
const compDeadline = (draftYear) => `${draftYear - 1}-06-01`;
const compMinSalaryLine = (season) => 1750000 + 20000 * Math.floor(Math.max(0, season - 2020) / 2);
function validCompPicks(v) {
  if (v === undefined) return true;
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const team = (id) => nflTeams.some((t) => t.id === id);
  const str = (x, max) => typeof x === "string" && x.length <= max;
  return Object.entries(v).every(([year, y]) => isIntegerInRange(Number(year), 2000, 2100) && y && typeof y === "object" && Array.isArray(y.cfas) && y.cfas.length <= 400 &&
    (y.added === undefined || (Array.isArray(y.added) && y.added.length <= 64 && y.added.every((id) => str(id, 80)))) &&
    (y.addedAt === undefined || str(y.addedAt, 40)) &&
    y.cfas.every((c) => c && str(c.id, 80) && str(c.player, 80) && c.player.trim() && (c.playerId === undefined || str(c.playerId, 80)) && (c.pos === undefined || str(c.pos, 10)) &&
      team(c.lostBy) && team(c.gainedBy) && isIntegerInRange(c.apy, 0, 1000000000) && isIntegerInRange(c.years, 1, 10) &&
      (c.signed === undefined || (typeof c.signed === "string" && /^\d{4}-\d{2}-\d{2}$/.test(c.signed))) &&
      (c.accrued === undefined || isIntegerInRange(c.accrued, 0, 30)) && (c.snaps === undefined || (typeof c.snaps === "number" && c.snaps >= 0 && c.snaps <= 100)) &&
      (c.honors === undefined || [0, 5, 20].includes(c.honors)) && (c.exclude === undefined || str(c.exclude, 160))));
}
// Games each player appeared in (any box score line) that regular season, plus kicking attempts, by name.
function compAppearances(data, season) {
  const out = new Map();
  const add = (name, team, k) => {
    const key = normalizePlayerName(name);
    const t = out.get(key) || { games: 0, team, fga: 0, fgm: 0 };
    t.games += 1; t.team = team || t.team;
    if (k) { t.fga += Number(k.fga) || 0; t.fgm += Number(k.fgm) || 0; }
    out.set(key, t);
  };
  const live = seasonInPlay(data) === season;
  const bases = {};
  if (live) for (const k of boxScoreCategories) { const b = statBaselineLines(data, k); if (b) bases[k] = b; }
  // Season-to-date totals entered before the box scores: their games played count.
  const baseNames = new Map();
  for (const [k, b] of Object.entries(bases)) for (const l of b.lines || []) {
    if (!l?.player) continue;
    const key = normalizePlayerName(l.player);
    const cur = baseNames.get(key) || { games: 0, team: l.team, fga: 0, fgm: 0 };
    cur.games = Math.max(cur.games, Number(l.gp) || 0);
    if (k === "kicking") { cur.fga += Number(l.fga) || 0; cur.fgm += Number(l.fgm) || 0; }
    baseNames.set(key, cur);
  }
  for (const [key, v] of baseNames) out.set(key, v);
  for (const game of allCountedGames(data)) {
    if (boxSeason(data, game).season !== season || (game.week != null && (game.week < 1 || game.week > 18))) continue;
    const seen = new Map();
    for (const [k, lines] of Object.entries(game.players || {})) {
      if (live && bases[k] && !gameAfterBaseline(game, bases[k])) continue;
      for (const l of lines || []) {
        if (!l?.player) continue;
        const key = normalizePlayerName(l.player);
        const s0 = seen.get(key) || { name: l.player, team: l.team, k: null };
        if (k === "kicking") s0.k = l;
        seen.set(key, s0);
      }
    }
    for (const v of seen.values()) add(v.name, v.team, v.k);
  }
  return out;
}
// Every rostered player that season (active, IR, CEL; not the practice squad) with his APY and playing-time points.
function compPool(data, season) {
  const apps = compAppearances(data, season);
  const teamGames = {};
  for (const { id } of nflTeams) { const r = regularSeasonRecord(data, id); teamGames[id] = r.w + r.l + r.t; }
  const pool = [];
  for (const teamId of Object.keys(data.teams || {})) for (const p of data.teams[teamId].roster || []) {
    const e = p.seasons?.[season];
    if (!e || isPracticeSquad(e)) continue;
    const aav = contractAav(playerContract(p));
    const apy = aav > 0 ? aav : (Number(e.baseSalary) || 0) + (Number(e.proratedBonus) || 0) + (Number(e.rosterBonus) || 0);
    pool.push({ id: p.id, name: p.name, teamId, pos: e.position || "", apy, play: compPlayPoints(apps.get(normalizePlayerName(p.name)), teamGames[teamId], e.position) });
  }
  return { pool, apps, teamGames };
}
function compPlayPoints(app, teamGames, pos, snaps) {
  if (/^(K|PK)$/i.test(pos || "") && app && (app.fga || app.fgm)) return { points: app.fga * 2 + app.fgm, pct: null, kicker: true };
  const pct = typeof snaps === "number" ? snaps : app && teamGames ? Math.min(100, Math.round((app.games / teamGames) * 100)) : 0;
  return { points: pct >= 25 ? pct : 0, pct, games: app?.games ?? 0, entered: typeof snaps === "number" };
}
function compCalc(data, draftYear) {
  const season = draftYear - 1;
  const cfas = data.compPicks?.[draftYear]?.cfas || [];
  const { pool, apps, teamGames } = compPool(data, season);
  const apys = pool.map((x) => x.apy).sort((a, b) => a - b);
  const below = (sorted, v) => { let lo = 0, hi = sorted.length; while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] < v) lo = m + 1; else hi = m; } return lo; };
  const rankPts = (apy) => below(apys, apy) + 1;
  const fnvs = pool.map((x) => rankPts(x.apy) + x.play.points).sort((a, b) => a - b);
  const pctOf = (fnv) => (fnvs.length ? (below(fnvs, fnv) / fnvs.length) * 100 : 0);
  const deadline = compDeadline(draftYear);
  const line = compMinSalaryLine(season);
  const rows = cfas.map((c) => {
    const app = apps.get(normalizePlayerName(c.player));
    const play = compPlayPoints(app, teamGames[c.gainedBy], c.pos, c.snaps);
    const rank = rankPts(c.apy);
    const honors = c.honors || 0;
    const fnv = rank + play.points + honors;
    const pct = pctOf(fnv);
    let round = compRounds.find(([cut]) => pct >= cut)?.[1] ?? null;
    let capped = false;
    if (round && Number.isInteger(c.accrued) && c.accrued >= 10 && !/^QB$/i.test(c.pos || "") && round < 5) { round = 5; capped = true; }
    let why = "";
    if (c.exclude) why = c.exclude;
    else if (c.lostBy === c.gainedBy) why = "Re-signed with his own team";
    else if (c.signed && c.signed > deadline) why = `Signed after the ${formatDeadline(deadline)} deadline`;
    else if (c.years === 1 && c.apy <= line) why = `1-year deal at or under ${formatCurrency(line)}`;
    else if (!round) why = "Outside the top 35%";
    return { ...c, rank, play, honors, fnv, pct, round: why ? null : round, capped, qualifies: !why, why };
  });
  // Per team: lost and gained CFAs, cancellations, picks.
  const teams = {};
  const T = (id) => (teams[id] ||= { teamId: id, lost: [], gained: [], cancels: [], picks: [], netValue: null });
  for (const r of rows.filter((x) => x.qualifies)) { T(r.lostBy).lost.push(r); T(r.gainedBy).gained.push(r); }
  const byValue = (a, b) => b.fnv - a.fnv;
  for (const t of Object.values(teams)) {
    t.lost.sort((a, b) => a.round - b.round || byValue(a, b));
    t.gained.sort((a, b) => a.round - b.round || byValue(a, b));
    const open = [...t.lost];
    for (const g of t.gained) {
      if (!open.length) break;
      const same = open.filter((l) => l.round === g.round).sort(byValue);
      const lower = open.filter((l) => l.round > g.round).sort((a, b) => byValue(a, b));
      const higher = open.filter((l) => l.round < g.round).sort((a, b) => b.round - a.round || a.fnv - b.fnv);
      const hit = same[0] || lower[0] || higher[0];
      open.splice(open.indexOf(hit), 1);
      t.cancels.push({ gained: g, lost: hit });
    }
    if (t.lost.length > t.gained.length) {
      const left = open.sort((a, b) => a.round - b.round || byValue(a, b));
      t.picks = left.map((l, i) => ({ teamId: t.teamId, round: l.round, cfa: l, fnv: l.fnv, kind: "regular", over4: i >= compMaxPerTeam }));
    } else if (t.lost.length && t.lost.length === t.gained.length) {
      const gap = t.lost.reduce((s, x) => s + x.fnv, 0) - t.gained.reduce((s, x) => s + x.fnv, 0);
      t.netValue = gap;
      if (gap > compNetValueGap) t.picks = [{ teamId: t.teamId, round: 7, fnv: gap, kind: "net", over4: false }];
    }
  }
  const regular = Object.values(teams).flatMap((t) => t.picks.filter((p) => p.kind === "regular" && !p.over4)).sort((a, b) => a.round - b.round || b.fnv - a.fnv);
  const net = Object.values(teams).flatMap((t) => t.picks.filter((p) => p.kind === "net")).sort((a, b) => b.fnv - a.fnv);
  const ordered = [...regular, ...net].map((p, i) => ({ ...p, awarded: i < compMaxPicks }));
  // Supplemental picks to reach 32, in draft order (worst record first when there's no draft order yet).
  const awarded = ordered.filter((p) => p.awarded).length;
  const supplemental = [];
  if (awarded < compMaxPicks) {
    let order = (data.draftOrder || []).filter((d) => d.year === draftYear && d.round === 1 && !d.compensatory).sort((a, b) => a.pick - b.pick).map((d) => d.fromTeam || d.teamId);
    if (order.length < nflTeams.length) {
      order = nflTeams.map(({ id }) => ({ id, r: regularSeasonRecord(data, id) })).sort((a, b) => winPct(a.r) - winPct(b.r) || (a.r.pf - a.r.pa) - (b.r.pf - b.r.pa)).map((x) => x.id);
    }
    for (let i = 0; supplemental.length < compMaxPicks - awarded && i < order.length * 4; i += 1) supplemental.push({ teamId: order[i % order.length], round: 7, kind: "supplemental", awarded: true });
  }
  return { draftYear, season, deadline, line, poolSize: pool.length, rows, teams, picks: ordered, supplemental };
}
const formatDeadline = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

// Puts a draft's projected comp picks into Draft Pick Manager (data.picks, compensatory: true), owned by the team that
// earned them. Running it again updates them: picks still matching (same round and team) are kept as they are, so a comp
// pick that was traded stays with its new owner; picks no longer earned are removed unless they've been traded or used
// in the draft order (those are reported back instead). data.compPicks[year].added remembers which picks came from here.
function applyCompPicksToManager(data, draftYear) {
  const calc = compCalc(data, draftYear);
  const want = [
    ...calc.picks.filter((p) => p.awarded).map((p, i) => ({ round: p.round, teamId: p.teamId,
      note: p.kind === "net" ? `Comp pick ${i + 1} of 32 (net value)` : `Comp pick ${i + 1} of 32: for losing ${p.cfa.player} (${p.cfa.gainedBy})` })),
    ...calc.supplemental.map((s, i) => ({ round: 7, teamId: s.teamId, note: `Comp pick ${calc.picks.filter((p) => p.awarded).length + i + 1} of 32 (supplemental)` }))
  ];
  data.picks = data.picks || [];
  const year = data.compPicks?.[draftYear] || { cfas: [] };
  const before = new Set(year.added || []);
  const pool = data.picks.filter((p) => before.has(p.id));
  const usedInOrder = new Set((data.draftOrder || []).map((d) => d.pickId).filter(Boolean));
  const kept = [], added = [], removed = [], stuck = [];
  for (const w of want) {
    const match = pool.find((p) => !kept.includes(p) && p.year === draftYear && p.round === w.round && p.originalTeam === w.teamId);
    if (match) { match.note = w.note.slice(0, pickNoteMaxLength); kept.push(match); continue; }
    const pick = { id: newRecordId("pick"), year: draftYear, round: w.round, originalTeam: w.teamId, currentOwner: w.teamId, compensatory: true, note: w.note.slice(0, pickNoteMaxLength) };
    data.picks.push(pick);
    added.push(pick);
  }
  for (const p of pool.filter((x) => !kept.includes(x))) {
    if (p.currentOwner !== p.originalTeam || usedInOrder.has(p.id)) { stuck.push(p); continue; }
    data.picks = data.picks.filter((x) => x.id !== p.id);
    removed.push(p);
  }
  data.compPicks = { ...(data.compPicks || {}), [draftYear]: { ...year, added: [...kept, ...added, ...stuck].map((p) => p.id), addedAt: new Date().toISOString() } };
  return { total: want.length, kept: kept.length, added: added.length, removed: removed.length, stuck };
}

// ---- Proven Performance Escalator (CBA Article 7, Section 4) ----
// Players drafted in rounds 2–7 have their 4th-year Paragraph 5 salary raised when their first three regular seasons
// qualify (only the highest level counts, once):
//   Level One   — Round 2: 60%+ of his team's offensive or defensive plays in 2 of the 3 seasons, or a 60%+ average over
//                 the 3; Rounds 3–7: the same at 35%. Raise to the original-round RFA tender.
//   Level Two   — 55%+ in each of the 3 seasons: the original-round tender + $250,000.
//   Level Three — a Pro Bowl (original ballot) in any of the 3 seasons: the 2nd-round RFA tender.
// The raise = that tender for his 4th league year − his 4th-year rookie salary (Paragraph 5 + other non-signing-bonus
// pay), added to his base salary. It isn't guaranteed. Snap shares aren't tracked here: the commissioner enters each
// season's snap %, with the share of his team's games he played in the box scores shown as an estimate.
// data.ppe = { inputs: { [playerId]: { snaps: [s1, s2, s3] (null = not entered), proBowl } },
//              decisions: [{ id, playerId, playerName, teamId, year, level, amount, base, status: "applied"|"denied", date }] }
const ppeLevels = { 1: "Level One", 2: "Level Two", 3: "Level Three" };
const ppeLevelTwoBump = 250000;
function validPpe(v) {
  if (v === undefined) return true;
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const inputs = v.inputs, decisions = v.decisions;
  if (inputs !== undefined && (!inputs || typeof inputs !== "object" || Array.isArray(inputs) || Object.keys(inputs).length > 5000 ||
    !Object.values(inputs).every((x) => x && typeof x === "object" && (x.proBowl === undefined || typeof x.proBowl === "boolean") &&
      (x.snaps === undefined || (Array.isArray(x.snaps) && x.snaps.length === 3 && x.snaps.every((n) => n === null || (typeof n === "number" && n >= 0 && n <= 100))))))) return false;
  if (decisions !== undefined && (!Array.isArray(decisions) || decisions.length > 5000 || !decisions.every((d) => d && typeof d.id === "string" &&
    typeof d.playerId === "string" && typeof d.playerName === "string" && d.playerName.length <= 80 && nflTeams.some(({ id }) => id === d.teamId) &&
    isIntegerInRange(d.year, 2000, 2100) && [0, 1, 2, 3].includes(d.level) && isIntegerInRange(d.amount, 0, 999999999) && isIntegerInRange(d.base, 0, 999999999) &&
    ["applied", "denied"].includes(d.status) && typeof d.date === "string" && d.date.length <= 40))) return false;
  return true;
}
// Share of his team's regular-season games he appears in that season's box scores (an estimate of his snap %).
// cache: { [season]: { apps, teamGames } } so a page of players scans the box scores once per season.
function ppeGamesShare(data, name, season, cache = {}) {
  if (!cache[season]) {
    const teamGames = {};
    for (const g of allCountedGames(data)) {
      if (boxSeason(data, g).season !== season || (g.week != null && (g.week < 1 || g.week > 18))) continue;
      const teams = new Set(Object.values(g.players || {}).flatMap((lines) => (lines || []).map((l) => l?.team)).filter(Boolean));
      for (const t of teams) teamGames[t] = (teamGames[t] || 0) + 1;
    }
    if (seasonInPlay(data) === season) for (const { id } of nflTeams) { const r = regularSeasonRecord(data, id); teamGames[id] = r.w + r.l + r.t; }
    cache[season] = { apps: compAppearances(data, season), teamGames };
  }
  const a = cache[season].apps.get(normalizePlayerName(name));
  if (!a) return null;
  const played = cache[season].teamGames[a.team] || 0;
  if (!played) return null;
  return { pct: Math.min(100, Math.round((a.games / played) * 100)), games: a.games, of: played };
}
function ppeLevelFor(round, snaps, proBowl) {
  if (proBowl) return 3;
  const known = snaps.filter((n) => typeof n === "number");
  if (known.length === 3 && known.every((n) => n >= 55)) return 2;
  const cut = round === 2 ? 60 : 35;
  if (known.filter((n) => n >= cut).length >= 2) return 1;
  if (known.length === 3 && known.reduce((a, b) => a + b, 0) / 3 >= cut) return 1;
  return 0;
}
// Every player whose 4th league year is `year`, drafted in rounds 2–7 `year − 3`, on a team's sheet for that year.
function ppeCandidates(data, year) {
  const draftYear = year - 3;
  const out = [];
  const decisions = data.ppe?.decisions || [];
  const cache = {};
  for (const teamId of Object.keys(data.teams || {})) for (const player of data.teams[teamId].roster || []) {
    if (isRetiredPlayer(player) || !isPlayerOnSeason(player, year)) continue;
    const entry = seasonEntry(player, year);
    if (!entry || isFifthYearOption(entry) || isVoidSeason(entry)) continue;
    const draft = fifthYearDraftInfo(player, teamId);
    if (draft.year !== draftYear || !(draft.round >= 2 && draft.round <= 7)) continue;
    const input = data.ppe?.inputs?.[player.id] || {};
    const est = [0, 1, 2].map((i) => ppeGamesShare(data, player.name, draftYear + i, cache));
    const snaps = [0, 1, 2].map((i) => (typeof input.snaps?.[i] === "number" ? input.snaps[i] : null));
    const used = snaps.map((n, i) => (n !== null ? n : est[i]?.pct ?? null));
    const level = ppeLevelFor(draft.round, used, Boolean(input.proBowl));
    const tender = level === 3 ? rfaTenderAmount(data, year, "second") : level ? rfaTenderAmount(data, year, "original") + (level === 2 ? ppeLevelTwoBump : 0) : 0;
    const rookie = (Number(entry.baseSalary) || 0) + (Number(entry.rosterBonus) || 0);
    const decision = decisions.find((d) => d.playerId === player.id && d.year === year) || null;
    const amount = decision ? decision.amount : level ? Math.max(0, tender - rookie) : 0;
    const missing = used.filter((n) => n === null).length;
    out.push({ player, teamId, draft, entry, input, est, snaps, used, level, tender, rookie, amount, decision, missing,
      position: entry.position || player.position || "" });
  }
  return out.sort((a, b) => (b.level - a.level) || a.player.name.localeCompare(b.player.name));
}
// Commissioner: approve (adds the raise to his 4th-year base salary) or deny. Returns { error } or { record }.
function decidePpe(data, playerId, year, approve, date = localDateString()) {
  const c = ppeCandidates(data, year).find((x) => x.player.id === playerId);
  if (!c) return { error: "He isn't eligible for a Proven Performance Escalator that year." };
  if (c.decision) return { error: `Already ${c.decision.status}.` };
  if (approve && (!c.level || !c.amount)) return { error: c.level ? "His 4th-year salary is already at or above that tender: no raise." : "He hasn't qualified." };
  const base = Number(c.entry.baseSalary) || 0;
  if (approve) c.entry.baseSalary = base + c.amount;
  data.ppe = { ...(data.ppe || {}) };
  const record = { id: newRecordId("ppe"), playerId, playerName: c.player.name.slice(0, 80), teamId: c.teamId, year, level: c.level, amount: approve ? c.amount : 0, base, status: approve ? "applied" : "denied", date };
  data.ppe.decisions = [...(data.ppe.decisions || []), record];
  if (approve) {
    logTransaction(data, { date, type: "other", teams: [c.teamId], player: c.player.name,
      details: `${c.player.name} earned a Proven Performance Escalator (${ppeLevels[c.level]}): his ${year} base salary goes from ${formatCurrency(base)} to ${formatCurrency(base + c.amount)} (+${formatCurrency(c.amount)}, not guaranteed).\nOn the ${c.teamId} salary sheet ${year}.` });
  }
  return { record };
}
// Undo an approval (takes the raise back off if his base salary still includes it) or a denial.
function undoPpe(data, decisionId) {
  const d = (data.ppe?.decisions || []).find((x) => x.id === decisionId);
  if (!d) return { error: "Not found." };
  if (d.status === "applied") {
    const found = findPlayerById(data, d.playerId);
    const entry = found?.player.seasons?.[d.year];
    if (!entry || (Number(entry.baseSalary) || 0) < d.amount) return { error: "His salary has changed since, so the raise can't be taken back automatically. Fix his sheet by hand." };
    entry.baseSalary -= d.amount;
  }
  data.ppe = { ...data.ppe, decisions: data.ppe.decisions.filter((x) => x.id !== decisionId) };
  return { record: d };
}

// ---- Betting closes when a game's stream starts ----
// The league's YouTube live streams (newest first, from the channel's live playlist): [{ title, startedAt, live }].
// A game on the betting board closes as soon as a stream for it has started (live now or already over): the title names
// both of its teams ("Buffalo Bills @ New York Jets | Week 10 | NBNFL 2026"; names, nicknames or abbreviations), and a
// week number in the title must match. A title without a week counts only for a stream started in the last 7 days.
// Scheduled streams that haven't started don't close anything. Returns Set of "AWAY@HOME" for that week's games.
function bettingStreamedGames(streams, week, games, now = Date.now()) {
  const out = new Set();
  const norm = (t) => ` ${String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
  const words = (id) => {
    const team = nflTeams.find((t) => t.id === id);
    if (!team) return [];
    const nick = team.name.split(" ").pop().toLowerCase();
    return [team.name.toLowerCase(), nick, id.toLowerCase()].map((w) => ` ${w.replace(/[^a-z0-9]+/g, " ").trim()} `);
  };
  for (const s of streams || []) {
    if (!s?.startedAt) continue;
    const text = norm(s.title);
    const wk = String(s.title || "").match(/\bweek\s*(\d{1,2})\b/i);
    if (wk ? Number(wk[1]) !== week : now - new Date(s.startedAt).getTime() > 7 * 86400e3) continue;
    for (const g of games) {
      const has = (id) => words(id).some((w) => text.includes(w));
      if (has(g.away) && has(g.home)) out.add(bettingGameKey(g.away, g.home));
    }
  }
  return out;
}

// ---- Sortable table headings (Free Agency, a team's Free Agents tab) ----
// Headings with data-sort="key" become buttons; clicking one sorts by it (again: the other way). data-sort-default="desc"
// starts a column high-to-low. state = { key, dir } (1 up, −1 down). Empty values always go last.
function sortableHeads(table, state, onChange) {
  for (const th of table.querySelectorAll("thead th[data-sort]")) {
    let button = th.querySelector("button.th-sort");
    if (!button) {
      button = document.createElement("button");
      button.type = "button";
      button.className = "th-sort";
      button.dataset.label = th.textContent.trim();
      if (th.title) button.title = `${th.title}: click to sort`;
      th.replaceChildren(button);
      button.addEventListener("click", () => {
        const key = th.dataset.sort;
        if (state.key === key) state.dir = -state.dir;
        else { state.key = key; state.dir = th.dataset.sortDefault === "desc" ? -1 : 1; }
        onChange();
      });
    }
    const on = state.key === th.dataset.sort;
    button.textContent = `${button.dataset.label}${on ? (state.dir === 1 ? " ▲" : " ▼") : ""}`;
    th.setAttribute("aria-sort", on ? (state.dir === 1 ? "ascending" : "descending") : "none");
    th.classList.toggle("is-sorted", on);
  }
}
function sortValues(a, b, dir) {
  const empty = (v) => v === null || v === undefined || v === "" || (typeof v === "number" && !Number.isFinite(v));
  if (empty(a) || empty(b)) return empty(a) === empty(b) ? 0 : empty(a) ? 1 : -1;
  return (typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), undefined, { numeric: true })) * dir;
}

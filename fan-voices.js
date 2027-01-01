// ---- NBNFL Twitter: the made-up cast that reacts to the box scores ----
// Worked out from the box scores each time (never saved), so there's always the same set. A cast post someone likes is
// saved into data.tweets under the same id, which then takes its place. Current season only.
//  • Fans: one account per team, each with his own running bit, posting about every game, big games, season
//    milestones, injuries and returns (fanTweets, fanPlayerTweets).
//  • Walt Kessler (@WaltOnTheBeat), a tired beat writer: the week's worst numbers (3 a week), often with a reply from
//    that team's fan or the player himself.
//  • Rex Hollister (@RexHollister), hot takes: once a week he credits the wrong guy, and readers add context (note).
//  • Players: the week's biggest games (and worst QB day) from the players' own accounts, lowercase.
// Each post: { id, author, handle, teamId?, text, date, likes: [], fan: true, gameId?, replyTo?, note?, badge?, cast? }.
// cast: true marks the posts added with this cast (Discord posts those only from fanCastSince on).
// fanLore: running jokes from the league's Discord, worked into each team's fan account now and then.
// Uses league-core.js (allCountedGames, boxSeason, potw*, nflTeams, teamName, normalizePlayerName, tweetLimits…).

const fanCastSince = "2026-12-24T03:30:00.000Z";
const fanBeat = { name: "Walt Kessler", handle: "WaltOnTheBeat" };
const fanTake = { name: "Rex Hollister", handle: "RexHollister" };
const fanS = (n, word, plural = `${word}s`) => `${n} ${n === 1 ? word : plural}`;

// One fan per team. game(c): candidate lines for a game (a line can be null when its fact isn't there);
// player: { perf, ms, hurt, back } for big games, season milestones, injuries and returns.
// c (game): sc (winner's score first), us, them, m (margin), won, lost, tie, opp (their nickname), me, rec, wins,
// week, div, playoff, days (since Super Bowl III), star / os ({ n, full, line }: our / their best player), qb { n, full,
// cmp, att, yds, td, int, sk } (qw: the same, only on a good day), rb (80+ yards or 2 TD) { n, full, att, yds, td, long, fumb }, wr (75+ yards) { n, full, rec, yds, td, long },
// d { n, full, tk, sk, int, ff }, k { n, full, fgm, fga, xpm, xpa, miss }, to / oto (turnovers), pen, rush, orush.
// c (player): n (full name), last, what / ms / inj, days.
const fanCast = {
  ARI: { name: "Desert Heat Index", handle: "DesertHeatIndex", game: (c) => c.won ? [
    `${c.sc} over the ${c.opp}. Heat index in my living room: 118. ${c.star ? `${c.star.n} (${c.star.line}) did that.` : ""}`,
    c.qw && `${c.qb.full} went ${c.qb.cmp}-for-${c.qb.att}. Asphalt's melting on Camelback and that was still the hottest thing in Arizona today`,
    `Cardinals win ${c.sc}. Somebody check on the ${c.opp}, they look dehydrated`] : [
    `${c.sc}. Coldest I've felt since a January in Flagstaff. ${c.os ? `${c.os.full} (${c.os.line}) walked through us like a misting fan.` : ""}`,
    c.to >= 2 && `${fanS(c.to, "turnover")}. Dry heat, they said. Nothing was dry about those hands`,
    `${c.sc} to the ${c.opp}. It's 101 outside and I've got chills. Not the good kind`],
    player: { perf: (c) => `${c.n}: ${c.what}. Hottest man in the state and I'm counting the sun`, ms: (c) => `${c.n} just crossed ${c.ms}. That's a triple-digit day`,
      hurt: (c) => `${c.n} out (${c.inj}). Forecast just dropped 30 degrees`, back: (c) => `${c.n} is back. Heat advisory for the rest of the league` } },
  ATL: { name: "Still 28-3", handle: "Still28to3", game: (c) => c.won ? [
    c.m <= 7 ? `Won ${c.sc}. Didn't exhale until the clock hit zeros. My therapist is getting a holiday bonus` : `${c.sc}. A comfortable lead. I trust nothing. I checked the final six times after it was over`,
    c.qw && `${c.qb.full}: ${c.qb.cmp}-for-${c.qb.att}, ${c.qb.yds} yards. We did not blow it. Writing that down to show my therapist`,
    `${c.sc} over the ${c.opp}. Up big in the 4th and I still had my coat on, ready to leave`] : [
    `${c.sc}. Some of you see a loss. I see a lead that existed at some point and isn't here now. Familiar feeling`,
    c.os && `${c.os.full}: ${c.os.line}. I've seen this movie. I know how it ends. I stayed anyway`,
    `Lost ${c.sc}. Told my therapist it doesn't bother me. She wrote something down`],
    player: { perf: (c) => `${c.n}: ${c.what}. Please don't let anything bad happen to him. I'm asking nicely`, ms: (c) => `${c.n} hits ${c.ms}. Scared to celebrate. Celebrating is how it starts`,
      hurt: (c) => `${c.n} out (${c.inj}). Of course. Of course it is`, back: (c) => `${c.n} is back. Not getting attached. (Already attached)` } },
  BAL: { name: "Bmore Barbershop", handle: "BmoreBarbershop", game: (c) => c.won ? [
    `Barbershop consensus after ${c.sc}: ${c.star ? `${c.star.n} (${c.star.line}) gets a free cut` : "everybody gets a free cut"}. Even Dante, and Dante said we'd lose`,
    c.rb && `${c.rb.full} ran for ${c.rb.yds}. Mr. Earl put the clippers down to watch the replay. Customer in his chair still has half a fade`,
    `${c.sc} over the ${c.opp}. Shop's playing the radio call on loop. Nobody's getting a haircut today`] : [
    `Quiet in the shop after ${c.sc}. Mr. Earl's cutting in silence. Worst sound in Baltimore`,
    c.qb?.int && `${c.qb.full} threw ${fanS(c.qb.int, "pick")}. Dante's been saying it since September. Nobody wants to admit Dante was right`,
    c.os && `Chair 3 says ${c.os.full} (${c.os.line}) is the best player in the league. Chair 3 is a ${c.opp} fan. Chair 3 is banned`],
    player: { perf: (c) => `Whole shop's talking about ${c.n}: ${c.what}. Free lineup for life`, ms: (c) => `${c.n} at ${c.ms}. Mr. Earl's taping his picture by the register`,
      hurt: (c) => `${c.n} out (${c.inj}). Somebody turn the TV off, nobody wants the replay`, back: (c) => `${c.n} is back. Shop's open late tonight` } },
  BUF: { name: "Tables Broken", handle: "TablesBrokenBUF", game: (c) => c.won ? [
    `${c.sc}. Tables broken this season: ${c.wins * 2 + 1}. ${c.star ? `That one was for ${c.star.n} (${c.star.line}).` : ""}`,
    c.qw && `${c.qb.full} threw for ${c.qb.yds} and I went through a card table I borrowed from my aunt. Telling her it was the wind`,
    `Bills by ${c.m}. Home Depot in Orchard Park is out of folding tables again`] : [
    `${c.sc}. Table stays folded. It's leaning against the garage wall, looking at me`,
    c.to >= 2 && `${fanS(c.to, "turnover")}. Set up the table, climbed on the cooler, climbed back down. Didn't feel right`,
    `Lost to the ${c.opp}. Gave the table to my neighbor. He's a ${c.opp} fan. He knows what he did`],
    player: { perf: (c) => `${c.n}: ${c.what}. That's a two-table performance`, ms: (c) => `${c.n} hits ${c.ms}. Commemorative table going through tonight`,
      hurt: (c) => `${c.n} out (${c.inj}). Tables on standby`, back: (c) => `${c.n} is back. Tables, get ready` } },
  CAR: { name: "Keep Pounding Prayer", handle: "PoundingPrayer", game: (c) => c.won ? [
    `${c.sc}. The prayer chain worked. ${c.star ? `Special thanks to ${c.star.n} (${c.star.line}) for answering.` : ""} Amen`,
    c.qw && `Pastor asked for testimonies. Stood up and said "${c.qb.full}, ${c.qb.cmp} of ${c.qb.att}." Got an amen from the back row`,
    `Panthers win ${c.sc}. Collection plate came back heavy this week`] : [
    `${c.sc}. Lit a candle. Lit two. The ${c.opp} must have lit more`,
    c.os && `Adding ${c.os.full} to the prayer list. Not the good prayer list`,
    `Lost ${c.sc}. Keep pounding. Keep praying. Mostly the second one`],
    player: { perf: (c) => `${c.n}: ${c.what}. A blessing`, ms: (c) => `${c.n} reaches ${c.ms}. Mentioned it at Wednesday service`,
      hurt: (c) => `${c.n} out (${c.inj}). Added to the prayer chain`, back: (c) => `${c.n} is healed. Hallelujah` } },
  CHI: { name: "QB Graveyard Keeper", handle: "ChiQBGraveyard", game: (c) => c.won ? [
    c.qw && `${c.qb.full}: ${c.qb.cmp}-for-${c.qb.att}, ${c.qb.yds} yards. Went out to the graveyard and told the other 40. They didn't say anything. They never do`,
    `${c.sc} over the ${c.opp}. Brought a shovel just in case and didn't need it. Big day`,
    `Bears win ${c.sc}. Somewhere a mustache is smiling`] : [
    c.qb?.int && `${fanS(c.qb.int, "interception")} from ${c.qb.full}. Started measuring a plot. Small one. Just in case`,
    `${c.sc}. The groundskeeper doesn't get days off`,
    c.qb?.sk >= 3 && `${c.qb.full} sacked ${c.qb.sk} times. The o-line held up like a cardboard sign in a Lake Michigan wind`],
    player: { perf: (c) => `${c.n}: ${c.what}. Nobody's digging a hole for him. Not yet. Not ever, please`, ms: (c) => `${c.n} at ${c.ms}. Carving it in stone so nobody forgets. He's fine. It's a nice stone`,
      hurt: (c) => `${c.n} out (${c.inj}). Moving him to the shady part of the cemetery for now`, back: (c) => `${c.n} is back. Putting the shovel away` } },
  CIN: { name: "Skyline Sundays", handle: "SkylineSundays", game: (c) => c.won ? [
    `${c.sc}. That's a five-way. Extra onions. ${c.star ? `${c.star.n} (${c.star.line}) gets the oyster crackers.` : ""}`,
    c.wr && `${c.wr.full}: ${c.wr.rec} catches, ${c.wr.yds} yards. Ordered a four-way in his honor and the guy at the counter knew why`,
    `Bengals win ${c.sc}. Who Dey. Cheese coneys on me`] : [
    `${c.sc}. That's a two-way. Spaghetti and chili. No cheese. No joy`,
    c.qb && `${c.qb.full} was ${c.qb.cmp}-for-${c.qb.att}. Got plain spaghetti. Didn't feel like I'd earned the chili`,
    `Lost to the ${c.opp}. Skyline's closed Sunday nights and honestly that's for the best`],
    player: { perf: (c) => `${c.n}: ${c.what}. That's a five-way performance`, ms: (c) => `${c.n} hits ${c.ms}. Coneys for the whole block`,
      hurt: (c) => `${c.n} out (${c.inj}). Eating my three-way in silence`, back: (c) => `${c.n} is back. Extra cheese` } },
  CLE: { name: "Factory Foreman", handle: "FactoryForeman", game: (c) => c.won ? [
    `Clocked in. Won ${c.sc}. Nobody at the Factory knew what to do. Somebody cried anyway, out of habit`,
    c.d && `${c.d.full}: ${c.d.tk} tackles${c.d.sk >= 1 ? `, ${fanS(c.d.sk, "sack")}` : ""}. Factory gave him a raise. First raise here in years`,
    `${c.sc} over the ${c.opp}. Shift supervisor let everybody go home early. Union's suspicious`] : [
    `Clocked in. Lost ${c.sc}. Clocked out.`,
    c.qb && `${c.qb.full}: ${c.qb.cmp}-for-${c.qb.att}, ${c.qb.int} INT. Another shift at the Factory. The machines don't care. Neither do I, anymore`,
    `${c.sc}. Production at the Factory of Sadness remains at full capacity`],
    player: { perf: (c) => `${c.n}: ${c.what}. Employee of the month. We're out of plaques, so he gets a stapler`, ms: (c) => `${c.n} at ${c.ms}. Putting it on the break room board`,
      hurt: (c) => `${c.n} out (${c.inj}). Workplace accident. Filing the report`, back: (c) => `${c.n} back on shift` } },
  DAL: { name: "Jerry's Group Chat", handle: "JerrysGroupChat", game: (c) => c.won ? [
    `Group chat after ${c.sc}: "SUPER BOWL." "SUPER BOWL." "SUPER BOWL." "guys it's week ${c.week}." Kevin has been removed from the chat`,
    c.rb && `${c.rb.full} ran for ${c.rb.yds}. Dad sent a four-minute voice memo. It's just him yelling "${c.rb.n.toUpperCase()}"`,
    `${c.sc} over the ${c.opp}. Group chat has renamed itself "America's Chat" again`] : [
    `Group chat after ${c.sc}: "fire everybody." "fire the stadium." "can you fire a star." Kevin has been re-added to the chat`,
    c.qb && `${c.qb.full}, ${c.qb.cmp}-for-${c.qb.att}. Uncle Ray has been typing and deleting for 20 minutes`,
    `Lost to the ${c.opp}. Group chat is silent. First time since 2009`],
    player: { perf: (c) => `Group chat on ${c.n}: "${c.what}." "MVP." "Hall of Fame." "Mount Rushmore." "of what" "of everything"`, ms: (c) => `${c.n} at ${c.ms}. Dad made it his profile picture`,
      hurt: (c) => `${c.n} out (${c.inj}). Group chat is drafting a strongly worded letter to nobody in particular`, back: (c) => `${c.n} is back. Group chat booked a parade for February` } },
  DEN: { name: "Orange Crush Pops", handle: "OrangeCrushPops", game: (c) => c.won ? [
    `${c.sc}. That's Orange Crush football. Haven't seen hitting like that since the Carter administration`,
    c.d && `${c.d.full} with ${c.d.tk} tackles${c.d.sk >= 1 ? ` and ${fanS(c.d.sk, "sack")}` : ""}. Kid would've started on the '77 team. Maybe`,
    `Beat the ${c.opp} ${c.sc}. Left the grandkids a voicemail about it. They don't check voicemail`] : [
    `${c.sc}. In '77 we'd have run it 40 times and won 10-3. Nobody listens to me`,
    c.to >= 2 && `${fanS(c.to, "turnover")}. Been coming since there were no names on the jerseys. That's the sloppiest I've seen`,
    `Lost to the ${c.opp}. Blaming the altitude. Theirs, not ours`],
    player: { perf: (c) => `${c.n}: ${c.what}. Would've made the Orange Crush. Highest compliment I give`, ms: (c) => `${c.n} hits ${c.ms}. Back in my day that took two seasons`,
      hurt: (c) => `${c.n} out (${c.inj}). Tough break. Rub some snow on it`, back: (c) => `${c.n} back. Good. Tough kid` } },
  DET: { name: "Kneecap Count", handle: "KneecapCountDET", game: (c) => c.won ? [
    `${c.sc}. Kneecaps bitten this season: ${c.wins}. ${c.star ? `This one's for ${c.star.n} (${c.star.line}).` : ""}`,
    c.rb && `${c.rb.full} ran for ${c.rb.yds}. I bit the kneecap off a recliner. Recliners don't have kneecaps. I don't care`,
    `Lions by ${c.m}. Called my dentist to book a cleaning. He knows`] : [
    `${c.sc}. No kneecaps today. Chewed a pencil and thought about the 0-16 years`,
    c.os && `${c.os.full}: ${c.os.line}. I'll remember that name. I'll remember it at kneecap height`,
    `Lost to the ${c.opp}. Jaw's sore and we didn't even win`],
    player: { perf: (c) => `${c.n}: ${c.what}. Biting two kneecaps tonight`, ms: (c) => `${c.n} hits ${c.ms}. Ceremonial kneecap`,
      hurt: (c) => `${c.n} out (${c.inj}). Not his kneecap, I hope. That would feel like karma`, back: (c) => `${c.n} back. Teeth ready` } },
  GB: { name: "Cheesehead Actuary", handle: "CheeseheadActuary", game: (c) => c.won ? [
    `${c.sc}. Risk assessment: low. ${c.star ? `${c.star.n} (${c.star.line}) has been reclassified as a preferred asset.` : ""}`,
    c.qw && `${c.qb.full}: ${c.qb.cmp}/${c.qb.att}, ${c.qb.int} INT. Ball-security premium stays where it is. ${c.qb.int ? "For now." : "Excellent."}`,
    `Packers win ${c.sc}. Claims department reports no losses this week`] : [
    `${c.sc}. Filed a claim. Denied. Act of ${c.opp}`,
    c.to >= 2 && `${fanS(c.to, "turnover")}. That's a high-risk profile. Premiums are going up`,
    `Lost to the ${c.opp}. Actuarially speaking, I'm devastated`],
    player: { perf: (c) => `${c.n}: ${c.what}. Upgrading him to a platinum policy`, ms: (c) => `${c.n} crosses ${c.ms}. Pays out at the top of the table`,
      hurt: (c) => `${c.n} out (${c.inj}). Filing the claim this morning`, back: (c) => `${c.n} cleared. Claim closed` } },
  HOU: { name: "H-Town Rodeo", handle: "HTownRodeo", game: (c) => c.won ? [
    `${c.sc}. Stayed on the bull all eight seconds and then some. ${c.star ? `${c.star.n} (${c.star.line}) rode it bareback.` : ""}`,
    c.d?.sk >= 1 && `${c.d.full} with ${fanS(c.d.sk, "sack")}. Roped that quarterback like a calf at the Astrodome`,
    `Texans win ${c.sc}. Belt buckle polished. Hat comes off for the anthem next week`] : [
    `${c.sc}. Thrown off in about three seconds. Rodeo clown had to come get us`,
    c.qb?.sk >= 3 && `${c.qb.full} got sacked ${c.qb.sk} times. I've seen bull riders land softer`,
    `Lost to the ${c.opp}. Hat's in the dirt. Leaving it there`],
    player: { perf: (c) => `${c.n}: ${c.what}. Champion buckle`, ms: (c) => `${c.n} hits ${c.ms}. Ride of the year`,
      hurt: (c) => `${c.n} out (${c.inj}). Got stepped on by the bull`, back: (c) => `${c.n} is back in the saddle` } },
  IND: { name: "Brickyard Pit Crew", handle: "BrickyardPitCrew", game: (c) => c.won ? [
    `Checkered flag: ${c.sc}. ${c.star ? `${c.star.n} (${c.star.line}) led every lap.` : ""} Somebody bring the milk`,
    c.qw && `${c.qb.full}: ${c.qb.cmp}-for-${c.qb.att}. Clean laps, no yellow flags, never needed a pit stop`,
    `Colts by ${c.m}. Kissing the bricks on the way out`] : [
    `${c.sc}. Spun out in turn 3. Car's in the wall. Driver's okay. Fans are not`,
    c.to >= 2 && `${fanS(c.to, "turnover")}. That's ${c.to} trips to the pits we didn't need`,
    `Lost to the ${c.opp}. Yellow flag on the whole season until further notice`],
    player: { perf: (c) => `${c.n}: ${c.what}. Pole position`, ms: (c) => `${c.n} crosses ${c.ms}. Lap record`,
      hurt: (c) => `${c.n} out (${c.inj}). Into the garage`, back: (c) => `${c.n} back on track. Green flag` } },
  JAX: { name: "DUUUVAL Forever", handle: "DuvalForever", game: (c) => c.won ? [
    `DUUUUUUVAL. ${c.sc}. ${c.star ? `${c.star.n.toUpperCase()} (${c.star.line}).` : ""} I lost my voice and my car keys`,
    c.wr && `${c.wr.full}: ${c.wr.rec} catches, ${c.wr.yds} yards. Screamed DUVAL at a stranger in the parking lot. He screamed it back. We're friends now`,
    `Jags win ${c.sc}. Somebody tell London`] : [
    `${c.sc}. duval. (quietly)`,
    c.qb?.int && `${fanS(c.qb.int, "pick")} from ${c.qb.full}. Going to the beach to stare at the ocean`,
    `Lost to the ${c.opp}. It's fine. It's 78 degrees. It's fine`],
    player: { perf: (c) => `${c.n}: ${c.what}. DUUUUVAL`, ms: (c) => `${c.n} hits ${c.ms}. DUUUUUUUVAL`,
      hurt: (c) => `${c.n} out (${c.inj}). duval :(`, back: (c) => `${c.n} BACK. DUUUVAL` } },
  KC: { name: "Arrowhead Pitmaster", handle: "ArrowheadPitmaster", game: (c) => c.won ? [
    `${c.sc}. Low and slow, then all at once. Like a good brisket. ${c.star ? `${c.star.n} (${c.star.line}) is the bark.` : ""}`,
    c.qw && `${c.qb.full}: ${c.qb.yds} yards, ${c.qb.td} TD. Smoked the ${c.opp} for four hours and pulled them apart with a fork`,
    `Chiefs win ${c.sc}. Burnt ends for the whole tailgate`] : [
    `${c.sc}. Overcooked. Dry. Nobody's eating that`,
    c.os && `${c.os.full} (${c.os.line}) walked right up to my smoker and took the ribs`,
    `Lost to the ${c.opp}. Smoker's off. Grill's off. I'm off`],
    player: { perf: (c) => `${c.n}: ${c.what}. Competition grade`, ms: (c) => `${c.n} hits ${c.ms}. Blue-ribbon brisket`,
      hurt: (c) => `${c.n} out (${c.inj}). Wrapping him in foil and letting him rest`, back: (c) => `${c.n} is back on the smoker` } },
  LV: { name: "Raiders Bet Slip", handle: "RaidersBetSlip", game: (c) => c.won ? [
    `${c.sc}. Raiders cover. Paid the electric bill and a little of the other thing`,
    c.rb?.td && `Had ${c.rb.full} anytime TD at +180. He scored ${c.rb.td}. Rent is paid. Do not ask about last month`,
    `Raiders by ${c.m}. Cashed a parlay because of this team and lost it at the craps table by 9pm. Net result: Raiders win`] : [
    `${c.sc}. Had the Raiders money line. Also had the over on my own optimism. Both lost`,
    c.qb?.int && `${c.qb.full} threw ${fanS(c.qb.int, "pick")}. My parlay was alive right up until each one of them`,
    `Lost to the ${c.opp}. Sportsbook guy said "see you next week." He's right. That's the worst part`],
    player: { perf: (c) => `Had ${c.n} props. ${c.what}. Cashed`, ms: (c) => `${c.n} hits ${c.ms}. Season-long prop still alive`,
      hurt: (c) => `${c.n} out (${c.inj}). Seven of my parlays just died`, back: (c) => `${c.n} back. Back on the slip` } },
  LAC: { name: "Chargering Alert", handle: "ChargeringAlert", game: (c) => c.won ? [
    c.m <= 7 ? `Won ${c.sc}. Was at DEFCON 1 the whole fourth quarter. Standing down. For now` : `${c.sc}. Alert level lowered to DEFCON 4. Do not get comfortable`,
    c.qw && `${c.qb.full}: ${c.qb.cmp}-for-${c.qb.att}, no collapse detected. Logging it as an anomaly`,
    `Chargers win ${c.sc}. All systems nominal. I don't trust nominal`] : [
    `${c.sc}. Chargering confirmed. Alert system working as designed`,
    c.k?.miss && `${c.k.full} missed ${fanS(c.k.miss, "kick")}. There it is. There it always is`,
    `Lost to the ${c.opp}. DEFCON 1. It was always going to be DEFCON 1`],
    player: { perf: (c) => `${c.n}: ${c.what}. No collapse detected in this individual`, ms: (c) => `${c.n} at ${c.ms}. Monitoring for regression`,
      hurt: (c) => `${c.n} out (${c.inj}). Alert level raised`, back: (c) => `${c.n} back. Lowering alert level by one` } },
  LAR: { name: "Rams, Reviewed", handle: "RamsReviewed", game: (c) => c.won ? [
    `${c.sc} over the ${c.opp}: ★★★★½. ${c.star ? `${c.star.n} (${c.star.line}) in a career-defining role.` : ""} Oscar buzz`,
    c.qw && `${c.qb.full} (${c.qb.cmp}/${c.qb.att}, ${c.qb.yds} yds) carries the picture and the supporting cast never lets him down. ★★★★`,
    `Rams win ${c.sc}. Tight third act. Satisfying ending. Would watch again`] : [
    `${c.sc}: ★½. Muddled script. ${c.os ? `${c.os.full} steals every scene (${c.os.line}).` : ""}`,
    c.to >= 2 && `${fanS(c.to, "turnover")}. Somebody in the editing room fell asleep. ★★`,
    `Lost to the ${c.opp}. Walked out before the credits. Didn't miss anything`],
    player: { perf: (c) => `${c.n}: ${c.what}. Performance of the year. Lock it in for awards season`, ms: (c) => `${c.n} crosses ${c.ms}. Lifetime-achievement moment`,
      hurt: (c) => `${c.n} out (${c.inj}). Production halted`, back: (c) => `${c.n} returns. The sequel nobody asked for and everybody needed` } },
  MIA: { name: "Fins Forecast", handle: "FinsForecast", game: (c) => c.won ? [
    `Final: ${c.sc}. Sunny, 82, light breeze, ${c.star ? `scattered ${c.star.n} (${c.star.line})` : "perfect beach weather"}. Enjoy it`,
    c.wr && `${c.wr.full}: ${c.wr.rec} catches, ${c.wr.yds} yards. Wind advisory for every secondary in the AFC East`,
    `Dolphins win ${c.sc}. Forecast for next week: same, please`] : [
    `${c.sc}. A cold front moved through. The Dolphins have never once been dressed for a cold front`,
    c.os && `${c.os.full} (${c.os.line}) came through like a Category 4. Board up the windows`,
    `Lost to the ${c.opp}. Hurricane season is supposed to end in November. Nobody told the Dolphins`],
    player: { perf: (c) => `${c.n}: ${c.what}. Heat wave`, ms: (c) => `${c.n} hits ${c.ms}. Record high`,
      hurt: (c) => `${c.n} out (${c.inj}). Storm warning`, back: (c) => `${c.n} back. Skies clearing` } },
  MIN: { name: "Skol Superstitions", handle: "SkolSuperstition", game: (c) => c.won ? [
    `${c.sc}. Wore the socks. Sat on the left cushion. Didn't look at my phone in the 4th. You're welcome, Minnesota`,
    c.wr && `${c.wr.full}: ${c.wr.rec} for ${c.wr.yds}. Held my breath on every catch. I'm lightheaded and happy`,
    `Vikings win ${c.sc}. Not washing the socks. Do not ask my wife`] : [
    `${c.sc}. I got up for a snack in the second quarter. This one's on me. I'm sorry, everybody`,
    c.k?.miss && `${c.k.full} missed ${fanS(c.k.miss, "kick")}. Every Vikings fan just felt a cold draft from 1998`,
    `Lost to the ${c.opp}. Burning the socks. Buying new socks. It'll be their fault next time too`],
    player: { perf: (c) => `${c.n}: ${c.what}. Wearing his jersey until he cools off. Maybe forever`, ms: (c) => `${c.n} hits ${c.ms}. Not saying it out loud. Jinx`,
      hurt: (c) => `${c.n} out (${c.inj}). I wore the wrong hat. I know I did`, back: (c) => `${c.n} back. Getting the lucky hat out` } },
  NE: { name: "Dynasty Hangover", handle: "DynastyHangover", game: (c) => c.won ? [
    `${c.sc}. Remember winning? I do. This felt like a small piece of it`,
    c.qw && `${c.qb.full} went ${c.qb.cmp}-for-${c.qb.att}. Not comparing him to anyone. (I am)`,
    `Pats win ${c.sc}. Dad cried. Dad hasn't cried since the Tuck Rule`] : [
    `${c.sc}. I was 6 when we won our first ring. I'm learning what this feels like now. Character building, they call it`,
    c.os && `${c.os.full}: ${c.os.line}. We used to be the team that did that to people`,
    `Lost to the ${c.opp}. The ring closet is dusty and I can't bring myself to clean it`],
    player: { perf: (c) => `${c.n}: ${c.what}. Hoodie-era stuff`, ms: (c) => `${c.n} crosses ${c.ms}. A banner moment. Haven't said that in a while`,
      hurt: (c) => `${c.n} out (${c.inj}). Next man up. That used to work`, back: (c) => `${c.n} is back. Do your job` } },
  NO: { name: "Who Dat Trumpet", handle: "WhoDatTrumpet", game: (c) => c.won ? [
    `${c.sc}! Second line down Poydras. ${c.star ? `${c.star.n} (${c.star.line}) is grand marshal.` : ""} Who dat`,
    c.qw && `${c.qb.full}: ${c.qb.cmp}-for-${c.qb.att}, ${c.qb.td} TD. Played "When the Saints" so loud a cop asked for an encore`,
    `Saints by ${c.m}. Brass band's been going for two hours. The neighbors joined in. Who dat`] : [
    `${c.sc}. Played a slow dirge from the Dome to the Quarter. People stopped and took their hats off`,
    c.to >= 2 && `${fanS(c.to, "turnover")}. My trumpet's out of tune and so is this team`,
    `Lost to the ${c.opp}. Put the trumpet away. Going to get a daiquiri`],
    player: { perf: (c) => `${c.n}: ${c.what}. Writing him a song`, ms: (c) => `${c.n} hits ${c.ms}. Full brass salute`,
      hurt: (c) => `${c.n} out (${c.inj}). Slow tune tonight`, back: (c) => `${c.n} is back. Second line tomorrow` } },
  NYG: { name: "Big Blue Back Page", handle: "BigBlueBackPage", game: (c) => c.won ? [
    `BACK PAGE: "BIG BLUE BLAST" — ${c.sc}. ${c.star ? `${c.star.n.toUpperCase()}: ${c.star.line.toUpperCase()}.` : ""}`,
    c.rb && `BACK PAGE: "${c.rb.n.toUpperCase()} RUNS WILD" — ${c.rb.yds} yards. Editor says it's our best headline since '07`,
    `BACK PAGE: "G-MEN GET IT DONE" — ${c.sc} over the ${c.opp}. Subhead: Somebody Check On Jersey`] : [
    `BACK PAGE: "BIG BLUE BLUES" — ${c.sc}. Subhead: Somebody Has To Answer For This`,
    c.qb?.int && `BACK PAGE: "PICK YOUR POISON" — ${c.qb.full}, ${c.qb.int} INT. Already ordered extra ink`,
    `BACK PAGE: "WHAT WAS THAT?" — ${c.sc}. Editor says it's too nice. Running it anyway`],
    player: { perf: (c) => `BACK PAGE: "${c.last.toUpperCase()} GOES BIG" — ${c.what}`, ms: (c) => `BACK PAGE: "${c.last.toUpperCase()} HITS ${c.ms.toUpperCase()}"`,
      hurt: (c) => `BACK PAGE: "${c.last.toUpperCase()} DOWN" — ${c.inj}`, back: (c) => `BACK PAGE: "HE'S BACK" — ${c.n}` } },
  NYJ: { name: "Since Super Bowl III", handle: "SinceSB3", game: (c) => c.won ? [
    `Day ${c.days.toLocaleString("en-US")} since Super Bowl III: won ${c.sc}. A good day. Still counting`,
    c.qw && `${c.qb.full}: ${c.qb.cmp}-for-${c.qb.att}, ${c.qb.yds} yards. Lit a candle under the Namath poster. Day ${c.days.toLocaleString("en-US")}`,
    `Jets win ${c.sc}. Not getting my hopes up. I've been not getting my hopes up for ${c.days.toLocaleString("en-US")} days`] : [
    `Day ${c.days.toLocaleString("en-US")}: ${c.sc}. Nothing to report. That's the report`,
    c.to >= 2 && `Day ${c.days.toLocaleString("en-US")}: ${fanS(c.to, "turnover")}. Some streaks you can count on`,
    `Lost to the ${c.opp}. Day ${c.days.toLocaleString("en-US")}. Tomorrow will be Day ${(c.days + 1).toLocaleString("en-US")}. That's about all I know for sure`],
    player: { perf: (c) => `${c.n}: ${c.what}. Best Jets day in a while. A long while. ${c.days.toLocaleString("en-US")} days, roughly`, ms: (c) => `${c.n} hits ${c.ms}. Day ${c.days.toLocaleString("en-US")} gets a gold star`,
      hurt: (c) => `${c.n} out (${c.inj}). Day ${c.days.toLocaleString("en-US")}. Of course`, back: (c) => `${c.n} back. Day ${c.days.toLocaleString("en-US")}. Hope, a little` } },
  PHI: { name: "700 Level Forever", handle: "Section700", game: (c) => c.won ? [
    `${c.sc}. Greased a pole on Broad Street. Didn't climb it, I'm 51, but I greased it. ${c.star ? `${c.star.n} (${c.star.line}) gets a cheesesteak on me.` : ""}`,
    c.d?.sk >= 1 && `${c.d.full} had ${fanS(c.d.sk, "sack")}. That's Philly football. Everybody else can go home`,
    `Birds win ${c.sc}. Go Birds. GO BIRDS. Sorry, I'm on a bus and people are staring. GO BIRDS`] : [
    `${c.sc}. I'd boo but I lost my voice booing in the 3rd quarter`,
    c.qb?.int && `${c.qb.full}: ${c.qb.int} INT. Called sports radio. On hold 90 minutes. Hung up. Called back`,
    `Lost to the ${c.opp}. Not throwing anything. Out of batteries`],
    player: { perf: (c) => `${c.n}: ${c.what}. Philly's son`, ms: (c) => `${c.n} hits ${c.ms}. Cheesesteak named after him by Tuesday`,
      hurt: (c) => `${c.n} out (${c.inj}). Booing the injury`, back: (c) => `${c.n} back. GO BIRDS` } },
  PIT: { name: "Yinz Dispatch", handle: "YinzDispatch", game: (c) => c.won ? [
    `${c.sc}, n'at. ${c.star ? `${c.star.n} (${c.star.line}) was a real jagoff to the ${c.opp}. That's a compliment.` : ""} Here we go`,
    c.d && `${c.d.full} with ${c.d.tk} tackles${c.d.sk >= 1 ? `, ${fanS(c.d.sk, "sack")}` : ""}. Steeler football. Go get a Primanti's`,
    `Stillers win ${c.sc}. Waving the towel out the window on the Parkway. Roads are slippy`] : [
    `${c.sc}. Grab me a pop out the fridge, I need to sit down`,
    c.to >= 2 && `${fanS(c.to, "turnover")}. Somebody redd up this offense`,
    `Lost to the ${c.opp}. Towel's in the wash. Going to Kennywood to scream on a roller coaster`],
    player: { perf: (c) => `${c.n}: ${c.what}. Yinz see that?`, ms: (c) => `${c.n} hits ${c.ms}, n'at`,
      hurt: (c) => `${c.n} out (${c.inj}). Aw jeez`, back: (c) => `${c.n} back. Here we go` } },
  SF: { name: "Niners Board Deck", handle: "NinersBoardDeck", game: (c) => c.won ? [
    `Week ${c.week} results: ${c.sc}, ahead of guidance. ${c.star ? `${c.star.n} (${c.star.line}) drove most of the growth.` : ""} Strong quarter`,
    c.rb && `${c.rb.full}: ${c.rb.yds} rushing yards. Big win for the ground-game vertical. Circling back on the passing roadmap next sprint`,
    `Niners win ${c.sc}. Shipping it. No notes`] : [
    `${c.sc}. Missed guidance. Taking a hard look at headcount`,
    c.to >= 2 && `${fanS(c.to, "turnover")}. That's not a bug, that's an outage. Postmortem Monday 9am`,
    `Lost to the ${c.opp}. Pivoting. Or tanking. Still aligning on which`],
    player: { perf: (c) => `${c.n}: ${c.what}. 10x performer`, ms: (c) => `${c.n} hits ${c.ms}. Exceeding OKRs`,
      hurt: (c) => `${c.n} out (${c.inj}). Moving him to the backlog`, back: (c) => `${c.n} back in production` } },
  SEA: { name: "12th Man Seismograph", handle: "12thSeismograph", game: (c) => c.won ? [
    `${c.sc}. Measured a ${4 + Math.min(4, Math.floor(c.m / 7))}.${c.m % 10} on the seismograph.${c.star ? ` Epicenter: ${c.star.n} (${c.star.line})` : ""}`,
    c.rb?.long >= 20 && `${c.rb.full} broke off a ${c.rb.long}-yarder. Needle went off the chart. Beast Quake vibes`,
    `Seahawks win ${c.sc}. Minor aftershocks expected through Tuesday`] : [
    `${c.sc}. Seismograph didn't move. Checked if it was plugged in. It was`,
    c.os && `${c.os.full} (${c.os.line}) quieted the whole Sound. Rare reading`,
    `Lost to the ${c.opp}. Magnitude 0.0. Silence in Seattle. Still raining though`],
    player: { perf: (c) => `${c.n}: ${c.what}. Off the Richter scale`, ms: (c) => `${c.n} hits ${c.ms}. Magnitude 7`,
      hurt: (c) => `${c.n} out (${c.inj}). Seismic loss`, back: (c) => `${c.n} back. Tremors detected` } },
  TB: { name: "Cannon Count", handle: "CannonCountTB", game: (c) => c.won ? [
    `${c.sc}. Cannons fired: ${Math.floor(c.us / 6)}. Ship's still rocking. ${c.star ? `${c.star.n} (${c.star.line}) lit most of the fuses.` : ""}`,
    c.wr && `${c.wr.full}: ${c.wr.rec} catches, ${c.wr.yds} yards. Fire the cannon again. Fire it for no reason. Fire it twice`,
    `Bucs win ${c.sc}. Raise the flag. The ${c.opp} walk the plank`] : [
    `${c.sc}. Cannon fired ${fanS(Math.floor(c.us / 6), "time")}. Cannon guy looked bored`,
    c.to >= 2 && `${fanS(c.to, "turnover")}. Took on water. Ship's listing to port`,
    `Lost to the ${c.opp}. Ship's in dry dock until next week`],
    player: { perf: (c) => `${c.n}: ${c.what}. Fire the cannon`, ms: (c) => `${c.n} hits ${c.ms}. 21-cannon salute`,
      hurt: (c) => `${c.n} out (${c.inj}). Man overboard`, back: (c) => `${c.n} back aboard` } },
  TEN: { name: "Honky-Tonk Titans", handle: "HonkyTonkTitans", game: (c) => c.won ? [
    `New song: "${c.sc} (And A Cold One On Broadway)". ${c.star ? `Verse two is all ${c.star.n} (${c.star.line}).` : ""}`,
    c.rb && `${c.rb.full} ran for ${c.rb.yds}. Wrote a song about it. It rhymes "Titans" with "fightin'". Don't judge me`,
    `Titans win ${c.sc}. Somebody put a quarter in the jukebox`] : [
    `New song: "${c.sc} (My Truck, My Dog, My Titans Left Me)". It's a ballad`,
    c.qb?.sk >= 3 && `${c.qb.full} sacked ${c.qb.sk} times. That's three verses and a bridge of pain`,
    `Lost to the ${c.opp}. Sad steel guitar playing somewhere on Lower Broadway. It's me. I'm playing it`],
    player: { perf: (c) => `${c.n}: ${c.what}. That's a number-one single`, ms: (c) => `${c.n} hits ${c.ms}. Platinum record`,
      hurt: (c) => `${c.n} out (${c.inj}). Writing a sad song`, back: (c) => `${c.n} back. Turn the jukebox up` } },
  WAS: { name: "Hogs Forever", handle: "HogsForeverDC", game: (c) => c.won ? [
    c.qb && `${c.sc}. ${c.qb.sk ? `Allowed ${fanS(c.qb.sk, "sack")}, and the Hogs would have words about that.` : "Zero sacks allowed. The Hogs would be proud."} But we won`,
    c.rb && `${c.rb.full}: ${c.rb.yds} yards. Credit the big uglies up front. Nobody else will`,
    `Commanders win ${c.sc}. Hail to the... whatever we're called now. Hail to the Hogs`] : [
    c.qb?.sk >= 3 && `${fanS(c.qb.sk, "sack")} allowed. The Hogs never gave up ${c.qb.sk} in a game. I can't prove that. I believe it`,
    `${c.sc}. The line looked like a turnstile at Metro Center`,
    `Lost to the ${c.opp}. Watching Hogs highlights from '83 to cope`],
    player: { perf: (c) => `${c.n}: ${c.what}. Hope he thanked his linemen`, ms: (c) => `${c.n} at ${c.ms}. The o-line should get a cut`,
      hurt: (c) => `${c.n} out (${c.inj}). Hope the line stays healthy at least`, back: (c) => `${c.n} back. Line's ready` } }
};
const fanFallback = { game: (c) => [`${c.sc}. ${c.won ? "Good win." : c.tie ? "A tie." : "Rough one."}`], player: {
  perf: (c) => `${c.n}: ${c.what}`, ms: (c) => `${c.n} hits ${c.ms}`, hurt: (c) => `${c.n} out (${c.inj})`, back: (c) => `${c.n} is back` } };
const fanOf = (teamId) => fanCast[teamId] || { ...fanFallback, name: `${teamName(teamId)} Fan`, handle: `${teamId}Fan` };
// Extra lines any fan can use, mixed in with his own so the same joke doesn't come back every few weeks
// (each fan goes through his lines in turn: fanPickLine).
const fanGeneric = {
  game: (c) => c.won ? [
    `${c.sc} over the ${c.opp}. ${c.rec ? `${c.rec} now.` : ""} Not going to overthink it. Good day`,
    c.m >= 17 && `${c.sc}. That was over by halftime and I still watched every snap. No regrets`,
    c.m <= 3 && `Won ${c.sc}. My heart rate is fine. My heart rate is fine. My heart rate is fine`,
    c.star && `${c.star.full}: ${c.star.line}. Put it on a T-shirt. ${c.me} win ${c.sc}`,
    c.d && c.d.sk >= 2 && `${c.d.full} lived in the ${c.opp} backfield. ${fanS(c.d.sk, "sack")}. Win ${c.sc}`,
    c.oto >= 2 && `${fanS(c.oto, "takeaway")} and a ${c.sc} win. Defense ate`,
    c.rush >= 150 && `${c.rush} rushing yards. Lined up and ran it right at the ${c.opp}. Won ${c.sc}`,
    c.streak && c.streak[0] === "W" && Number(c.streak.slice(1)) >= 2 && `${c.streak.slice(1)} straight wins. Nobody say anything. Nobody move`,
    c.div && `Division game, division win. ${c.sc} over the ${c.opp}`] : c.lost ? [
    `${c.sc}. Going for a walk. A long one`,
    c.m <= -21 && `Lost ${c.sc}. I'd say it wasn't that bad but I watched it`,
    c.m >= -3 && `Lost ${c.sc}. One play. It's always one play`,
    c.os && `${c.os.full} (${c.os.line}) is a problem and the ${c.me} had no answer. ${c.sc}`,
    c.to >= 3 && `${fanS(c.to, "turnover")}. Hard to beat anybody, let alone the ${c.opp}, doing that. ${c.sc}`,
    c.orush >= 150 && `The ${c.opp} ran for ${c.orush}. Tackling is optional now, apparently. ${c.sc}`,
    c.streak && c.streak[0] === "L" && Number(c.streak.slice(1)) >= 2 && `${c.streak.slice(1)} straight losses. Taking the flag off the porch for a week`,
    `${c.sc} to the ${c.opp}. Next week. It's always next week`] : [],
  player: {
    perf: [(c) => `${c.n}: ${c.what}. Somebody pay that man`, (c) => `Can we talk about ${c.n}? ${c.what}. Thank you`, (c) => `${c.what} from ${c.n}. Just a normal day for him apparently`],
    ms: [(c) => `${c.n} just passed ${c.ms} for the season. Frame it`, (c) => `${c.ms} for ${c.n}. And we're not done yet`],
    hurt: [(c) => `${c.n} out (${c.inj}). Next man up, I guess`, (c) => `Bad news: ${c.n} is out (${c.inj}). Get well soon`],
    back: [(c) => `${c.n} is back. About time`, (c) => `${c.n} back in the lineup. Exhale`]
  }
};
// Goes through a fan's lines in turn, skipping the last few he used, so lines don't repeat week to week.
// lines: candidate texts (null = the fact isn't there); used: Map key → [recent line indexes].
function fanPickLine(lines, used, key, seed) {
  const idx = lines.map((t, i) => (t ? i : -1)).filter((i) => i >= 0);
  if (!idx.length) return "";
  const recent = used.get(key) || [];
  const fresh = idx.filter((i) => !recent.includes(i));
  const from = fresh.length ? fresh : idx;
  const pick = from[seed % from.length];
  used.set(key, [...recent, pick].slice(-Math.max(1, Math.min(6, idx.length - 1))));
  return lines[pick];
}

// League lore from #league-talk: running bits about the owners, worked into their team's fan account now and then
// (about one game in four; fanTweets). Keep them affectionate: they're about friends in the league.
//  WAS (AK): "How's the weather?" as all-purpose small talk. HOU (Woods): Woods is short ("short kings rise up").
//  DET (Rodney, commissioner): Beers v Rodney. SEA (Kamal): everyone v Seattle; the agents are against us.
//  ATL (Nelson, Dangle): Dangle was supposed to do the extensions; the alt-account saga; Detective Dangle.
//  BUF (Dorago): delivers the agents' news and takes the heat. LAR (Nepeta): abbreviates everything.
//  GB: trading away future picks. NYJ: v financial accountability. KC (Nate): the kickers. CAR: a long line of GMs.
//  DAL (Don): changes his mind more than the weather in Florida. MIA (jd, Sam): threatening to bring back Drew.
//  JAX: "the child" (the youngest owner). DET: Beers v Rodney, a running tally (Beers score when Rodney makes no sense):
//  @BeersVRodney posts the score after every Detroit game (fanBeersTally).
const fanLore = {
  WAS: (c) => c.won ? [`${c.sc}. Somebody ask AK how the weather is. I bet it's beautiful`, `Won ${c.sc}. Called AK to celebrate. First thing he said: "How's the weather?" Perfect, AK. It's perfect`]
    : [`Lost ${c.sc}. Texted AK about it. He asked how the weather was. Classic AK`, `${c.sc}. Not talking about the game. How's the weather?`],
  HOU: (c) => c.won ? [`${c.sc}. Short kings rise up. This one's for Woods`, `Won ${c.sc}. Even Woods could see over the crowd for this one`]
    : [`Lost ${c.sc}. Came up ${-c.m} short. Woods is used to it`, `${c.sc}. Short week, short drives, short on points. Woods says no comment`],
  // Beers v Rodney: a running tally; Beers get a point whenever Rodney does something that doesn't make sense.
  DET: (c) => !c.bvr ? [] : c.bvr.to === "rodney" ? [`${c.sc}. Rodney takes one. ${fanTallyText(c.bvr)}. Don't get used to it`, `Won ${c.sc}. Rodney made sense for once. Beers v Rodney: ${c.bvr.beers}-${c.bvr.rodney}`]
    : [c.to >= 2 && `${fanS(c.to, "turnover")}. Point, Beers. ${fanTallyText(c.bvr)}`, `${c.won ? "Won" : c.tie ? "Tied" : "Lost"} ${c.sc}. Adding one to the Beers side. ${fanTallyText(c.bvr)}`,
      c.qb?.int && `${c.qb.full}, ${fanS(c.qb.int, "pick")}. Beers +1. It's ${c.bvr.beers}-${c.bvr.rodney} now`],
  SEA: (c) => c.won ? [`Won ${c.sc}. The whole league, the player agents and the draft gods against us, and we still won`, `${c.sc}. Everyone v Seattle and Seattle still won. Write that down`]
    : [`${c.sc}. Everyone v Seattle. Again. The refs, the agents, the schedule makers. All of them`, `Lost ${c.sc}. I'd blame the player agents but I've been told I can't do that anymore`],
  ATL: (c) => c.won ? [`${c.sc}. Somebody tell Dangle. He's been "busy" since we asked him to do the extensions`, `Won ${c.sc}. Detective Dangle has closed the case. Nobody was an alt this time`]
    : [`Lost ${c.sc}. Detective Dangle is on the case. Prime suspect: somebody's alt account`, `${c.sc}. Dangle was supposed to fix this. Dangle got "busy"`],
  BUF: (c) => c.won ? [`${c.sc}. Dorago's been taking heat for the agents all season. He can take this W too`]
    : [`Lost ${c.sc}. Dorago's going to have to deliver this news himself. That man takes the heat`],
  LAR: (c) => c.won ? [`${c.sc}. ngl ts was peak. no cap. ★★★★★ (review translated from Nepeta)`, `Won ${c.sc}. Nepeta's review in full: "w"`]
    : [`${c.sc}. Nepeta's review just says "L". Two letters would have been too many`, `Lost ${c.sc}. Nepeta says it was "mid". Generous`],
  GB: (c) => [c.won ? `${c.sc}. Future draft picks remain our highest-risk asset class. We'll trade them anyway. Good win though`
    : `Lost ${c.sc}. Can't even trade away the pain. Already traded the picks`],
  NYJ: (c) => [c.won ? `Day ${c.days.toLocaleString("en-US")}: won ${c.sc}. The Jets vs financial accountability is still ongoing. Accountability is losing`
    : `Day ${c.days.toLocaleString("en-US")}: ${c.sc}. Also day ${c.days.toLocaleString("en-US")} of the Jets vs financial accountability. We're 0-for-everything`],
  KC: (c) => [c.k?.miss && `${c.k.full} missed ${fanS(c.k.miss, "kick")}. Taking the kicker off the smoker. He's done. He's been done`,
    c.won ? `${c.sc}. Nobody had to rely on the kicker. That's how you know it was a good day` : `Lost ${c.sc}. I'm not saying it was the kicker. I'm saying I checked on the kicker first`],
  CAR: (c) => [c.won ? `Panthers win ${c.sc}. Praying our GM sticks around another season. Long line of them, Lord` : `${c.sc}. Lighting a candle for every GM who's left the Panthers. Running out of candles`],
  DAL: (c) => [`Group chat after ${c.sc}: Don has changed his mind about the QB four times since kickoff. To know him is to love him`,
    c.won ? `${c.sc}. Don says he always believed. Don said the opposite at halftime` : `Lost ${c.sc}. Don wants to blow it up. Ask again in ten minutes`],
  MIA: (c) => [c.won ? `${c.sc}. Nobody's bringing back Drew today` : `Lost ${c.sc}. jd is threatening to bring back Drew as GM again`],
  // "The child": the Jaguars' owner is a lot younger than the rest of the league.
  JAX: (c) => c.won ? [`${c.sc}. The child is up way past his bedtime celebrating. Let him have this one`, `Won ${c.sc}. The youngest owner in the league just beat a grown-up. DUUUVAL`]
    : [`Lost ${c.sc}. Somebody tell the child it's okay to cry. He's allowed, he's the youngest one here`, `${c.sc}. The child is grounded until next week`]
};

// Beers v Rodney: the running score. Each Detroit game is one point: the Beers take it when Detroit loses, or wins
// in a way that makes no sense (2+ turnovers or 2+ picks); a clean win is Rodney's. Starts from the score the
// commissioner typed in (data.beersVsRodney, Admin › Site Appearance), counting only Detroit games added after that;
// without one it counts this season from 0-0. Returns Map gameId → { beers, rodney, to: "beers" | "rodney", why }.
function fanBeersTally(data, games) {
  const base = data.beersVsRodney;
  const from = base ? Date.parse(base.from) : -Infinity;
  let beers = base?.beers || 0, rodney = base?.rodney || 0;
  const out = new Map();
  for (const g of games) {
    const side = g.teams.findIndex((t) => t.team === "DET");
    if (side === -1 || !(fanPosted(g) > from)) continue;
    const mine = g.teams[side], other = g.teams[1 - side];
    const m = (Number(mine.score) || 0) - (Number(other.score) || 0);
    const to = Number(g.teamStats?.DET?.turnovers) || 0;
    const ints = (g.players?.passing || []).filter((l) => l.team === "DET").reduce((n, l) => n + (Number(l.int) || 0), 0);
    const opp = teamName(other.team).split(" ").pop();
    const sc = m >= 0 ? `${mine.score}-${other.score}` : `${other.score}-${mine.score}`;
    let point, why;
    if (m < 0) { point = "beers"; why = `Detroit lost ${sc} to the ${opp}.`; }
    else if (m === 0) { point = "beers"; why = `Detroit tied the ${opp} ${sc}. Nobody can explain a tie.`; }
    else if (to >= 2 || ints >= 2) { point = "beers"; why = `Detroit beat the ${opp} ${sc} with ${fanS(Math.max(to, ints), ints > to ? "interception" : "turnover")}. Doesn't make sense. Beers get it.`; }
    else { point = "rodney"; why = `Detroit beat the ${opp} ${sc}, clean. Rodney made sense.`; }
    if (point === "beers") beers++; else rodney++;
    out.set(g.id, { beers, rodney, to: point, why });
  }
  return out;
}
const fanTallyText = (t) => `Beers ${t.beers}, Rodney ${t.rodney}`;

// ---- Facts from one game for one team ----
const fanHash = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const fanClean = (t) => String(t).replace(/\s+/g, " ").replace(/\s+([.,!?])/g, "$1").replace(/\(\s*\)/g, "").trim().slice(0, tweetLimits.text);
function fanNameBook(data) {
  const byId = new Map();
  for (const t of Object.values(data.teams || {})) for (const p of t.roster || []) if (p.id && p.name) byId.set(p.id, p.name);
  for (const p of data.freeAgents || []) if (p.id && p.name) byId.set(p.id, p.name);
  return (name, id) => (id && byId.get(id)) || String(name || "").replace(/\.(?=\S)/, ". ");
}
const fanLast = (full) => String(full).replace(/\s+(Jr\.?|Sr\.?|II|III|IV|V)$/i, "").split(/[\s.]+/).filter(Boolean).pop() || String(full);
const fanDaysSinceSB3 = (date) => Math.max(0, Math.floor((Date.parse(`${String(date || "").slice(0, 10)}T12:00:00Z`) - Date.parse("1969-01-12T12:00:00Z")) / 86400000)) || 0;
// A player's short line for one game: the biggest thing he did.
function fanLine(v) {
  const n = potwNum;
  if (potwDefScore(v) > potwOffScore(v)) return [n(v.sacks) ? fanS(n(v.sacks), "sack") : "", n(v.defInt) ? `${n(v.defInt)} INT` : "", fanS(n(v.tackles), "tackle")].filter(Boolean).slice(0, 2).join(", ");
  const best = [["passYds", "passing yards", "passTd"], ["rushYds", "rushing yards", "rushTd"], ["recYds", "receiving yards", "recTd"]]
    .map(([k, label, td]) => ({ y: n(v[k]), label, td: n(v[td]) })).sort((a, b) => b.y - a.y)[0];
  return `${best.y} ${best.label}${best.td ? `, ${best.td} TD` : ""}`;
}
function fanFacts(data, g, side, nameOf, tally) {
  const mine = g.teams[side], other = g.teams[1 - side];
  const us = Number(mine.score) || 0, them = Number(other.score) || 0, m = us - them;
  const lines = (cat, team) => (g.players?.[cat] || []).filter((l) => l?.player && l.team === team);
  const who = (l) => { const full = nameOf(l.player, l.playerId); return { n: fanLast(full), full }; };
  const num = (x) => Number(x) || 0;
  const pick = (cat, team, score) => lines(cat, team).sort((a, b) => score(b) - score(a))[0];
  const p = pick("passing", mine.team, (l) => num(l.att));
  const r = pick("rushing", mine.team, (l) => num(l.yds));
  const w = pick("receiving", mine.team, (l) => num(l.yds));
  const dl = pick("defense", mine.team, (l) => num(l.sacks) * 5 + num(l.int) * 4 + num(l.tackles ?? (num(l.solo) + num(l.ast))) * 0.8 + num(l.ff) * 3);
  const k = pick("kicking", mine.team, (l) => num(l.fga) + num(l.xpa));
  const oq = pick("passing", other.team, (l) => num(l.att));
  let performers = [];
  try { performers = potwGamePerformers(g); } catch { performers = []; }
  const best = (team) => {
    let top = null;
    for (const x of performers.filter((y) => y.team === team)) {
      const pts = Math.max(potwOffScore(x.values), potwDefScore(x.values));
      if (pts > 0 && (!top || pts > top.pts)) top = { ...x, pts };
    }
    return top ? { ...who({ player: top.name, playerId: top.playerId }), line: fanLine(top.values), values: top.values, playerId: top.playerId, name: top.name } : null;
  };
  const ts = g.teamStats?.[mine.team] || {}, ots = g.teamStats?.[other.team] || {};
  const before = g.standingsBefore?.[mine.team];
  const wins = before ? before.w + (m > 0) : 0;
  const rec = before ? `${wins}-${before.l + (m < 0)}${before.t + (m === 0) ? `-${before.t + (m === 0)}` : ""}` : "";
  const star = best(mine.team);
  return {
    team: mine.team, oppId: other.team, us, them, m, won: m > 0, lost: m < 0, tie: m === 0, sc: m >= 0 ? `${us}-${them}` : `${them}-${us}`,
    opp: teamName(other.team).split(" ").pop(), me: teamName(mine.team).split(" ").pop(), rec, wins, week: Number(g.week) || 0,
    div: typeof teamDivision === "function" && teamDivision(mine.team) === teamDivision(other.team), playoff: Number(g.week) > regularSeasonWeeks,
    days: fanDaysSinceSB3(g.date || g.addedAt), streak: g.streakAfter?.[mine.team] || "",
    star: star && star.line ? star : null, os: (() => { const o = best(other.team); return o && o.line ? o : null; })(),
    qb: p && num(p.att) >= 5 ? { ...who(p), cmp: num(p.cmp), att: num(p.att), yds: num(p.yds), td: num(p.td), int: num(p.int), sk: num(p.sacks) } : null,
    rb: r && num(r.att) >= 5 && (num(r.yds) >= 80 || num(r.td) >= 2) ? { ...who(r), att: num(r.att), yds: num(r.yds), td: num(r.td), long: num(r.long), fumb: num(r.fumb) } : null,
    wr: w && num(w.rec) >= 3 && num(w.yds) >= 75 ? { ...who(w), rec: num(w.rec), yds: num(w.yds), td: num(w.td), long: num(w.long) } : null,
    d: dl ? { ...who(dl), tk: num(dl.tackles ?? (num(dl.solo) + num(dl.ast))), sk: num(dl.sacks), int: num(dl.int), ff: num(dl.ff) } : null,
    k: k ? { ...who(k), fgm: num(k.fgm), fga: num(k.fga), xpm: num(k.xpm), xpa: num(k.xpa), miss: Math.max(0, num(k.fga) - num(k.fgm)) + Math.max(0, num(k.xpa) - num(k.xpm)) } : null,
    oqb: oq ? who(oq) : null,
    qw: p && num(p.att) >= 10 && ((num(p.yds) >= 230 && num(p.cmp) / num(p.att) >= 0.6) || num(p.td) >= 2) ? { ...who(p), cmp: num(p.cmp), att: num(p.att), yds: num(p.yds), td: num(p.td), int: num(p.int), sk: num(p.sacks) } : null,
    bvr: mine.team === "DET" ? tally?.get(g.id) || null : null,
    to: num(ts.turnovers), oto: num(ots.turnovers), pen: num(ts.penaltyYds), rush: num(ts.rushYds), orush: num(ots.rushYds), otot: num(ots.totalOffense)
  };
}
// The posted time of a game's posts.
const fanPosted = (g) => Date.parse(g.addedAt || "") || Date.parse(`${g.date || localDateString()}T23:00:00`);
const fanGames = (data, season) => allCountedGames(data).filter((g) => Array.isArray(g.teams) && g.teams.length === 2 &&
  g.teams.every((t) => nflTeams.some((x) => x.id === t.team)) && boxSeason(data, g).season === season)
  .sort((a, b) => (Number(a.week) || 0) - (Number(b.week) || 0) || fanPosted(a) - fanPosted(b));

function fanTweets(data) {
  const season = playoffSeason(data);
  const nameOf = fanNameBook(data);
  const games = fanGames(data, season);
  const tally = fanBeersTally(data, games);
  const out = [];
  const post = (t) => out.push({ likes: [], fan: true, ...t, text: fanClean(t.text) });
  const used = new Map();
  for (const g of games) {
    const posted = fanPosted(g);
    g.teams.forEach((mine, side) => {
      const c = fanFacts(data, g, side, nameOf, tally);
      const seed = fanHash(`${g.id}|${mine.team}`);
      const fan = fanOf(mine.team);
      const lorePool = !c.tie && fanLore[mine.team] && (seed >> 7) % 4 === 0 ? fanLore[mine.team](c) : [];
      // His own lines first, then the shared ones; each used in turn, never the same as his last few.
      let text = c.tie ? `A ${c.sc} tie with the ${c.opp}. Nobody won. Everybody lost. Football`
        : lorePool.some(Boolean) ? fanPickLine(lorePool, used, `${mine.team}|lore|${c.won}`, seed)
          : fanPickLine([...fan.game(c), ...fanGeneric.game(c)], used, `${mine.team}|${c.won ? "w" : "l"}`, seed);
      if (!text) text = `${c.sc}.`;
      // Now and then: the playoffs, a streak, a division win.
      const streakN = Number(String(c.streak).slice(1)) || 0;
      const end = (x) => `${text.replace(/[.!\s]+$/, "")}. ${x}`;
      if (c.playoff) text = `${c.won ? "PLAYOFF WIN. " : c.lost ? "Season over. " : ""}${text}`;
      else if (/straight|in a row|division/i.test(text)) { /* the line already says it */ }
      else if (streakN >= 3 && (seed >> 3) % 2) text = end(c.streak[0] === "W" ? `That's ${streakN} straight` : `${streakN} in a row now`);
      else if (c.div && c.won && (seed >> 5) % 3 === 0) text = end("Division W");
      post({ id: `fan-${g.id}-${mine.team}`.slice(0, 80), author: fan.name, handle: fan.handle, teamId: mine.team, text,
        date: new Date(posted + (side + 1) * 90000).toISOString(), gameId: g.id });
    });
  }
  // The Beers v Rodney scoreboard: the new score after every Detroit game.
  for (const g of games) {
    const t = tally.get(g.id);
    if (!t) continue;
    const seed = fanHash(`bvr|${g.id}`);
    const lead = t.beers === t.rodney ? "All square." : t.beers > t.rodney ? `Beers lead by ${t.beers - t.rodney}.` : `Rodney leads by ${t.rodney - t.beers}. Enjoy it while it lasts.`;
    const head = t.to === "beers" ? ["Point, Beers.", "Beers score again.", "Another one for the Beers."] : ["Point, Rodney.", "Rodney gets one.", "Rodney on the board."];
    out.push({ id: `fan-bvr-${g.id}`.slice(0, 80), author: "Beers v Rodney", handle: "BeersVRodney", badge: "SCORE", teamId: "DET",
      text: fanClean(`${head[seed % head.length]} ${t.why} BEERS ${t.beers}, RODNEY ${t.rodney}. ${lead}`), date: new Date(fanPosted(g) + 15 * 60000).toISOString(),
      likes: [], fan: true, cast: true, gameId: g.id });
  }
  try { out.push(...fanPlayerTweets(data, season, { nameOf, games })); } catch { /* fan posts about players are extras */ }
  try { out.push(...fanCastTweets(data, { nameOf, games, tally })); } catch { /* the rest of the cast is extra */ }
  // Games whose tweets were written for them (uploaded with the box score, saved with ai: true): the built-in posts
  // about that game step aside, except the Beers v Rodney score.
  const written = new Set((data.tweets || []).filter((t) => t.ai && t.gameId).map((t) => t.gameId));
  const trimmed = fanTrim(out);
  if (!written.size) return trimmed;
  const gone = new Set(trimmed.filter((t) => t.gameId && written.has(t.gameId) && !String(t.id).startsWith("fan-bvr-")).map((t) => t.id));
  return trimmed.filter((t) => !gone.has(t.id) && !(t.replyTo && gone.has(t.replyTo)));
}
// Keeps the timeline from piling onto one team: for each game, a team gets its fan's reaction plus at most one more
// post about it (the first of: the beat writer, a player's own post, the hot take, a milestone, a big-game post).
// Replies go with the post they answer. Posts about injuries (no game) and the Beers v Rodney score aren't counted.
const fanExtraRank = { beat: 1, player: 2, take: 3, ms: 4, perf: 5 };
function fanTrim(list) {
  const keep = new Set();
  const best = new Map();
  for (const t of list) {
    if (!t._kind || !t.gameId || t.replyTo) continue;
    const k = `${t.gameId}|${t._about || t.teamId || ""}`;
    const cur = best.get(k);
    if (!cur || fanExtraRank[t._kind] < fanExtraRank[cur._kind] || (fanExtraRank[t._kind] === fanExtraRank[cur._kind] && t.id < cur.id)) best.set(k, t);
  }
  for (const t of best.values()) keep.add(t.id);
  const out = list.filter((t) => !t._kind || keep.has(t.id));
  const ids = new Set(out.map((t) => t.id));
  return out.filter((t) => !t.replyTo || ids.has(t.replyTo)).map(({ _kind, _about, ...t }) => t);
}

// Fans reacting to players: a big game (one per team per game), a season milestone, an injury, a return from injury.
const fanMilestones = [["passYds", "yds passing", [3000, 4000, 5000]], ["passTd", "TD passes", [30, 40, 50]], ["rushYds", "rushing yards", [1000, 1500, 2000]],
  ["rushTd", "rushing TDs", [10, 15, 20]], ["recYds", "receiving yards", [1000, 1500, 2000]], ["rec", "catches", [100, 125]], ["recTd", "receiving TDs", [10, 15]],
  ["sacks", "sacks", [10, 15, 20]], ["defInt", "interceptions", [5, 8, 10]]];
function fanPlayerTweets(data, season, { nameOf, games }) {
  const out = [];
  const n = potwNum;
  const post = (id, teamId, text, date, extra = {}) => out.push({ id: `fan-${id}`.slice(0, 80), author: fanOf(teamId).name, handle: fanOf(teamId).handle,
    teamId, text: fanClean(text), date, likes: [], fan: true, ...extra });
  // His own line or one of the shared ones, in turn.
  const used = new Map();
  const say = (teamId, kind, c, seed) => fanPickLine([fanOf(teamId).player[kind], ...fanGeneric.player[kind]].map((f) => f(c)), used, `${teamId}|${kind}`, seed);
  const ctx = (name, id, date, extra = {}) => { const full = nameOf(name, id); return { n: full, last: fanLast(full), days: fanDaysSinceSB3(date), ...extra }; };
  const totals = new Map();
  for (const g of games) {
    let performers = [];
    try { performers = potwGamePerformers(g); } catch { continue; }
    const posted = fanPosted(g);
    const best = {};
    for (const p of performers) {
      if (!g.teams.some((t) => t.team === p.team)) continue;
      const v = p.values;
      const bits = [];
      if (n(v.passYds) >= 350 || n(v.passTd) >= 4) bits.push(`${n(v.passYds)} passing yards${n(v.passTd) ? `, ${n(v.passTd)} TD` : ""}`);
      if (n(v.rushYds) >= 150 || n(v.rushTd) >= 3) bits.push(`${n(v.rushYds)} rushing yards${n(v.rushTd) ? `, ${n(v.rushTd)} TD` : ""}`);
      if (n(v.recYds) >= 150 || n(v.recTd) >= 3) bits.push(`${n(v.rec)} catches, ${n(v.recYds)} yards${n(v.recTd) ? `, ${n(v.recTd)} TD` : ""}`);
      if (n(v.sacks) >= 3) bits.push(fanS(n(v.sacks), "sack"));
      if (n(v.defInt) >= 2) bits.push(`${n(v.defInt)} interceptions`);
      if (n(v.defTd) >= 1) bits.push("a defensive TD");
      const pts = Math.max(potwOffScore(v), potwDefScore(v));
      if (bits.length && (!best[p.team] || pts > best[p.team].pts)) best[p.team] = { p, pts, what: bits.slice(0, 2).join(" and ") };
      const key = `${p.team}|${normalizePlayerName(p.name)}`;
      const t = totals.get(key) || {};
      for (const [stat, label, marks] of fanMilestones) {
        const before = n(t[stat]), after = before + n(v[stat]);
        t[stat] = after;
        const mark = [...marks].reverse().find((m) => before < m && after >= m);
        if (mark) post(`ms-${g.id}-${p.team}-${stat}-${normalizePlayerName(p.name)}`, p.team,
          say(p.team, "ms", ctx(p.name, p.playerId, g.date, { ms: `${mark.toLocaleString("en-US")} ${label}` }), fanHash(`ms|${g.id}|${p.name}|${stat}`)), new Date(posted + 300000).toISOString(), { gameId: g.id, _kind: "ms" });
      }
      totals.set(key, t);
    }
    for (const [team, b] of Object.entries(best)) post(`pf-${g.id}-${team}`, team, say(team, "perf", ctx(b.p.name, b.p.playerId, g.date, { what: b.what }), fanHash(`pf|${g.id}|${team}`)),
      new Date(posted + 240000).toISOString(), { gameId: g.id, _kind: "perf" });
  }
  for (const e of data.injuryLog || []) {
    if (e.season !== season || !e.player || !nflTeams.some((t) => t.id === e.teamId) || !["injured", "healthy"].includes(e.type)) continue;
    const inj = `${e.injury ? e.injury.toLowerCase() : "injury"}${Number.isInteger(e.weeks) ? `, out ${injuryWeeksText(e.weeks, e.weeksMax)}` : ""}${e.ir ? ", on IR" : ""}`;
    const c = ctx(e.player, e.playerId, e.at, { inj });
    post(`inj-${e.id}`, e.teamId, say(e.teamId, e.type === "healthy" ? "back" : "hurt", c, fanHash(`inj|${e.id}`)), new Date((Date.parse(e.at || "") || Date.now()) + 600000).toISOString());
  }
  return out;
}

// ---- The rest of the cast: the beat writer (+ replies), the hot-take guy (+ readers' context), the players ----
function fanCastTweets(data, { nameOf, games, tally }) {
  const out = [];
  const post = (t) => out.push({ likes: [], fan: true, cast: true, ...t, text: fanClean(t.text), ...(t.note ? { note: fanClean(t.note) } : {}) });
  const weeks = new Map();
  const beatTurn = {}; // the beat writer goes through his lines for each kind of bad day in turn, all season
  for (const g of games) { const w = Number(g.week) || 0; if (!weeks.has(w)) weeks.set(w, []); weeks.get(w).push(g); }
  for (const [week, list] of weeks) {
    const facts = list.flatMap((g) => g.teams.map((_, side) => ({ g, c: fanFacts(data, g, side, nameOf, tally) })));
    const last = Math.max(...list.map(fanPosted));

    // Walt Kessler: the week's 3 worst numbers, one per game.
    const bad = [];
    for (const { g, c } of facts) {
      const city = teamName(c.team).split(" ").slice(0, -1).join(" ") || teamName(c.team);
      const seed = fanHash(`beat|${g.id}|${c.team}`);
      const opts = [];
      const v = (...xs) => xs; // every way he could put it; picked in turn when he posts (fanBeatTurn)
      if (c.qb?.int >= 3) opts.push({ kind: "int", sev: 3 + c.qb.int, about: c.qb, text: v(
        `${c.qb.full} threw ${c.qb.int} interceptions. I asked a scout in the press box what he saw. He said "the other team's jerseys, mostly."`,
        `${c.qb.int} interceptions for ${c.qb.full}. I've stopped writing them down. I'm writing down the completions now. It's not a shorter list, it just feels better`,
        `${c.qb.full} threw ${c.qb.int} picks against the ${c.opp}. Somewhere a defensive coordinator is getting a contract extension and he should send ${c.qb.n} a fruit basket`) });
      if (c.qb?.sk >= 5) opts.push({ kind: "sk", sev: c.qb.sk, about: c.qb, text: v(
        `${c.qb.full} was sacked ${c.qb.sk} times. At some point the ${c.me} offensive line has to be filed as a missing persons report`,
        `${c.qb.sk} sacks on ${c.qb.full}. I've seen better protection on a screen door. In a hurricane. With the door open`) });
      if (c.k?.miss >= 2 && c.lost && -c.m <= c.k.miss * 3) opts.push({ kind: "kick", sev: 4 + c.k.miss, about: c.k, text: v(
        `${c.k.full} missed ${c.k.miss} kicks. The ${c.me} lost by ${-c.m}. I'll let you do the math. ${c.k.n} might want to as well`,
        `${c.k.full}: ${c.k.fgm} of ${c.k.fga} on field goals, ${c.k.xpm} of ${c.k.xpa} on extra points. The ${c.me} lost by ${-c.m}. I'm not saying it. I'm just typing it`) });
      if (c.to >= 4) opts.push({ kind: "to", sev: 2 + c.to, text: v(
        `${c.to} turnovers for the ${c.me}. You cannot give a professional football team the ball ${c.to} extra times. I checked. It's in the rulebook somewhere`,
        `The ${c.me} turned it over ${c.to} times. I've covered charity events with less generosity`) });
      if (c.orush >= 200) opts.push({ kind: "rush", sev: c.orush / 40, text: v(
        `The ${c.opp} ran for ${c.orush} yards against ${city}. I've seen tackling drills at the high school down the street with better attendance`,
        `${c.orush} rushing yards allowed. The ${c.me} defense spent the afternoon as a very expensive set of traffic cones`) });
      if (c.pen >= 100) opts.push({ kind: "pen", sev: c.pen / 25, text: v(
        `${c.pen} penalty yards for the ${c.me}. The officials should get a game ball. They did more than some of the starters`,
        `The ${c.me} were flagged for ${c.pen} yards. That's a long field goal's worth of yards, every quarter, handed over for free`) });
      if (c.us <= 3 && c.lost) opts.push({ kind: "pts", sev: 3.5, text: v(
        `The ${c.me} scored ${c.us}. I covered a high school game last Friday where the backup kicker scored more. He's a sophomore. He's also the trombone section`,
        `${c.us} points for the ${c.me}. I've had parking tickets with more numbers on them`,
        `The ${c.me} offense finished with ${c.us} points against the ${c.opp}. I went back and checked the box score twice. It got worse the second time`) });
      if (c.qb && c.qb.att >= 20 && c.qb.cmp / c.qb.att < 0.5) opts.push({ kind: "cmp", sev: 4, about: c.qb, text: v(
        `${c.qb.full}: ${c.qb.cmp}-for-${c.qb.att}. The ball went in the general direction of football players, which is the minimum, and he got there about half the time`,
        `${c.qb.full} completed ${c.qb.cmp} of ${c.qb.att}. The other ${c.qb.att - c.qb.cmp} are somewhere in the stadium. Groundskeepers are looking`) });
      if (c.won && c.d?.sk >= 3) opts.push({ kind: "sacks", sev: 3 + c.d.sk / 2, good: true, about: c.d, text: v(
        `I had a whole column ready about the ${c.me} defense. Then ${c.d.full} got ${c.d.sk} sacks and I threw the column out. It was a good column`,
        `${c.d.full}: ${c.d.sk} sacks against the ${c.opp}. I'm told the ${c.opp} quarterback has asked for his name, so he can avoid him at restaurants`) });
      const top = opts.sort((a, b) => b.sev - a.sev)[0];
      if (top) bad.push({ g, c, ...top, seed });
    }
    const usedGames = new Set();
    for (const b of bad.sort((x, y) => y.sev - x.sev)) {
      if (usedGames.has(b.g.id) || usedGames.size >= 3) continue;
      usedGames.add(b.g.id);
      const id = `fan-beat-${b.g.id}-${b.c.team}`.slice(0, 80);
      const at = fanPosted(b.g) + 30 * 60000;
      const turn = beatTurn[b.kind] = (beatTurn[b.kind] ?? b.seed) + 1;
      post({ id, author: fanBeat.name, handle: fanBeat.handle, badge: "MEDIA", text: b.text[turn % b.text.length], date: new Date(at).toISOString(), gameId: b.g.id, _kind: "beat", _about: b.c.team });
      // A reply: the player himself (if it was about him), or that team's fan.
      if (b.about && b.seed % 3 === 0) {
        const lines = b.good ? ["appreciate you walt", "print the column anyway. i'll sign it", "tell the o-line it was a team effort. it wasn't"] :
          ["fair", "walt you could've just texted me", "noted. see you wednesday", "i read everything btw"];
        const ph = tweetHandle(b.about.full).slice(0, 14) || "Player";
        post({ id: `${id}-r`.slice(0, 80), author: b.about.full, handle: `${ph}_NBNFL`, badge: "PLAYER", teamId: b.c.team, replyTo: id,
          text: lines[(b.seed >> 4) % lines.length], date: new Date(at + 25 * 60000).toISOString(), gameId: b.g.id });
      } else if (b.seed % 3 === 1) {
        const fan = fanOf(b.c.team);
        const lines = b.good ? [`Walt finally said something nice about us. Screenshotting this. Framing it`, `Print the column anyway Walt. We need to know what you really think`] :
          [`Walt it's worse than that. ${b.c.os ? `${b.c.os.full} had ${b.c.os.line} against us.` : `We lost ${b.c.sc}.`}`, `We know, Walt. We KNOW.`,
            `Walt I was there. It was worse in person`, `please delete this walt`];
        const own = { WAS: "Walt. How's the weather?", SEA: "Everyone v Seattle, Walt included", HOU: "Walt, we came up short. Woods would know", DET: b.c.bvr ? `Beers v Rodney, Walt. It's ${b.c.bvr.beers}-${b.c.bvr.rodney}. Put this one on the Beers side` : "Beers v Rodney, Walt. Put this one on the Beers side",
          ATL: "Detective Dangle is looking into this, Walt" }[b.c.team];
        post({ id: `${id}-f`.slice(0, 80), author: fan.name, handle: fan.handle, teamId: b.c.team, replyTo: id,
          text: own && (b.seed >> 6) % 2 ? own : lines[(b.seed >> 4) % lines.length], date: new Date(at + 20 * 60000).toISOString(), gameId: b.g.id });
      }
    }

    // Players: the week's three biggest games, and the worst QB day (3+ picks), from the players' own accounts.
    const stars = [];
    for (const { g, c } of facts) if (c.star) stars.push({ g, c, s: c.star, pts: Math.max(potwOffScore(c.star.values), potwDefScore(c.star.values)) });
    stars.sort((a, b) => b.pts - a.pts);
    const playerPost = (g, c, full, text, extra = 0) => {
      const seed = fanHash(`pl|${g.id}|${full}`);
      const ph = tweetHandle(full).slice(0, 14) || "Player";
      post({ id: `fan-pl-${g.id}-${normalizePlayerName(full).replace(/\s+/g, "")}`.slice(0, 80), author: full, handle: `${ph}_NBNFL`, badge: "PLAYER", teamId: c.team,
        text, date: new Date(fanPosted(g) + (50 + (seed % 40) + extra) * 60000).toISOString(), gameId: g.id, _kind: "player" });
    };
    for (const { g, c, s, pts } of stars.slice(0, 3)) {
      if (pts < 28) continue;
      const v = s.values, n = potwNum, seed = fanHash(`plt|${g.id}|${s.full}`);
      let lines;
      if (potwDefScore(v) > potwOffScore(v)) lines = [n(v.sacks) && `${fanS(n(v.sacks), "sack")}. tell ${c.oqb ? c.oqb.n.toLowerCase() : "their qb"} i said get well soon`,
        `${fanS(n(v.tackles), "tackle")}. somebody bring me a new neck`, n(v.defInt) && `${fanS(n(v.defInt), "pick")}. ball was just sitting there`];
      else if (n(v.passYds) >= n(v.rushYds) && n(v.passYds) >= n(v.recYds)) lines = [`${n(v.passTd)} tds. wr room, dinner's on me`,
        `${n(v.passYds)} yards and i'm still thinking about the one i overthrew`, `o-line gets the steaks this week. all of them`];
      else if (n(v.rushYds) >= n(v.recYds)) lines = [`${n(v.rushYds)}. tell the o-line thank you. tell the defense sorry`,
        `${n(v.rushAtt)} carries. ice bath's going to be a whole thing tonight`, `just followed the big guys. they did the rest`];
      else lines = [`${n(v.rec)} for ${n(v.recYds)}. qb put it where only i could get it, that's on him`, `whoever was covering me tonight, it's not personal`,
        `${n(v.recYds)} yards. mom you can stop texting now. i saw`];
      lines = lines.filter(Boolean).map((x) => x.toLowerCase());
      playerPost(g, c, s.full, lines[seed % lines.length]);
    }
    const worst = facts.filter(({ c }) => c.qb?.int >= 3).sort((a, b) => b.c.qb.int - a.c.qb.int)[0];
    if (worst) {
      const lines = [`${worst.c.qb.int} picks. phone's going in a drawer until wednesday`, "my fault. all of it. back to work", "not talking about it. watching film about it"];
      playerPost(worst.g, worst.c, worst.c.qb.full, lines[fanHash(worst.g.id) % lines.length], 40);
    }

    // Rex Hollister: once a week, the biggest win of the week goes to the wrong guy. Readers add context.
    if (list.length >= 2) {
      const win = facts.filter(({ c }) => c.won && c.star).sort((a, b) => b.c.m - a.c.m)[0];
      if (win) {
        const { g, c } = win;
        const role = (g.players?.receiving || []).filter((l) => l.team === c.team && Number(l.rec) >= 1 && normalizePlayerName(l.player) !== normalizePlayerName(c.star.name))
          .sort((a, b) => Number(a.yds) - Number(b.yds))[0];
        if (role) {
          const full = nameOf(role.player, role.playerId);
          const line = `${fanS(Number(role.rec), "catch", "catches")} for ${Number(role.yds) || 0} yards`;
          const loser = facts.filter(({ c: x }) => x.lost).sort((a, b) => a.c.m - b.c.m)[0];
          const seed = fanHash(`take|${g.id}`);
          const openers = [`Everybody's going to give it to ${c.star.full}. WRONG.`, `You want to talk about ${c.star.n}? Fine. I want to talk about WINNING.`,
            `Turn off the highlights. Turn OFF the highlights.`];
          const kicker = loser && loser.c.team !== c.team && loser.c.oppId !== c.team
            ? ` And the ${loser.c.me} lost by ${-loser.c.m}? That takes PLANNING.` : "";
          post({ id: `fan-take-${g.id}`.slice(0, 80), author: fanTake.name, handle: fanTake.handle, badge: "MEDIA",
            text: `${openers[seed % openers.length]} ${full}: ${line}. THAT'S the ${c.me} win. The box score doesn't watch film.${kicker}`,
            note: `${c.star.full} had ${c.star.line}. ${full} had ${line}. The ${c.me} won ${c.sc}.`,
            date: new Date(last + 10 * 3600000).toISOString(), gameId: g.id, _kind: "take", _about: c.team });
        }
      }
    }
  }
  return out;
}

# NBNFL Discord bot

Posts the league's news to Discord on time (whether or not anyone has the site open) and answers commands.
It runs on your PC. It reads the league from **nfl.nbn.today** in a hidden browser, the same way any visitor sees it,
and reuses the site's own code, so its posts look exactly like the webhook posts from **Admin › Notification Settings**.

**Posts:** the weekly schedule, recent news, Insider Wire, transactions, trades, waivers and claims, box scores,
Players of the Week, NBNFL records broken (league-wide and each franchise's single-game records) and NBNFL Twitter posts.
**Transactions by type:** signings, releases, extensions, restructures and other moves can each go to their own channel
(`CHANNEL_TX_…`); trades and waivers have theirs.
**Front office alerts** (to each team's private channel, `CHANNEL_TEAM_KC` etc.): a trade offer received; a trade accepted by
every team, approved, rejected, declined or withdrawn; a free agent offer accepted, declined or matched, or an offer sheet
you can match; an extension or restructure approved, declined or sent back; a waiver claim won, or your waived player claimed.
**Board of Directors** (`CHANNEL_BOD_EXTENSIONS`, else `CHANNEL_BOD`): each new extension offer posts as a picture of
its offer sheet (laid out like the Contract Extension Template: the current deal, then the deal with the extension),
with its length, total, AAV and guarantees, and opens a thread named after the team and player ("Ravens - Trenton
Simpson") for the board to discuss it. The bot needs **Create Public Threads** in that channel. Offers already waiting
when you first set the channel post too.

**Admin alerts** (`CHANNEL_ADMIN_…`, one per admin page or all in `CHANNEL_ADMIN`): a trade waiting for approval, a free
agent offer, an extension, a restructure, a depth chart update or player upgrade lock-in for the stream, and an injured
player ready to return. Like the webhooks, the schedule, box scores and Players of the Week
wait for the league week to advance.
**Look:** box scores post live as one "Week 14 finals" card per week: it goes up with the week's first logged game and
the bot edits it as each game after that is logged. Three games across, each with the final score (winner
in bold), the player of the game (picked the same way as Players of the Week) and his line, and a link to the box score.
The weekly schedule posts in larger type with team logos, once the week before has every box score logged. On its first start after updating, the bot adds the 32 team
logos as its own emojis (it says "Added the KC logo emoji" and so on); nothing to set up.
**Player upgrades** (`CHANNEL_UPGRADES`): one message per week that grows as each team locks in its upgrades (Front Office ›
Ratings): the team's logo and name, then each player with his change and new overall, and that week's automatic updates
marked (Auto).
**Commands:** `/standings`, `/schedule [week]`, `/team <team>`, `/picks <team>`, `/playoffs`.

## One-time setup (Windows)

1. **Install Node.js** (the LTS version) from https://nodejs.org. Restart PowerShell afterwards.
2. **Get the latest code** and open the bot folder:
   ```powershell
   cd "C:\Users\ahend\Documents\nothingbutnfl-league-site"
   git pull origin main
   cd bot
   ```
3. **Install** (downloads discord.js and a hidden Chrome, a few minutes):
   ```powershell
   npm run setup
   ```
4. **Settings:** copy `.env.example` to `.env`, then open `.env` in Notepad and fill it in:
   ```powershell
   copy .env.example .env
   notepad .env
   ```
   - `DISCORD_TOKEN`: Developer Portal › your app › **Bot** › **Reset Token**.
   - `CLIENT_ID`: Developer Portal › your app › **General Information** › **Application ID**.
   - `GUILD_ID` and the `CHANNEL_…` IDs: in Discord turn on **User Settings › Advanced › Developer Mode**, then
     right-click your server icon › **Copy Server ID**, and right-click each channel › **Copy Channel ID**.
     Put a channel ID next to each kind of post you want. Blank = not posted. `CHANNEL_DEFAULT` catches any you leave blank.
     For each team's private front office channel, fill in `CHANNEL_TEAM_<abbreviation>`; for admin channels,
     `CHANNEL_ADMIN_<page>` (or just `CHANNEL_ADMIN`).
   - **Private channels:** the bot has to be allowed in each one. In Discord: channel › Edit Channel › Permissions ›
     add the bot (or its role) with View Channel, Send Messages and Embed Links.
   - Keep `.env` private: the token controls your bot. It's never uploaded (it's in `.gitignore`).
5. **Invite the bot** to your server if you haven't (Developer Portal › **OAuth2**, scopes `bot` and
   `applications.commands`; permissions Send Messages, Embed Links, Attach Files). Make sure it can see and post in
   the channels you picked.
6. **Check it can read the league** (doesn't touch Discord):
   ```powershell
   npm run check
   ```
   You should see counts like `boxscores: 120 item(s)`, which channel each transaction type and alert goes to, and a
   `/standings` answer. If `alerts: 0` while there are trade offers or free agent offers waiting, the site isn't showing
   those to signed-out visitors, so the bot can't see them: tell Claude.
7. **Start it:**
   ```powershell
   npm start
   ```
   Leave the window open. The bot shows as online in Discord. The first time it runs, everything already in the league
   counts as posted (so the channels aren't flooded); new items post from then on, checked every minute
   (`POLL_MINUTES` in `.env`).

**Turn off the browser webhooks** once the bot is posting: on **Admin › Notification Settings**, untick Auto (or remove the links),
or you'll get every post twice.

## Starting it automatically

Double-click **`start-bot.bat`** to run the bot (it restarts itself if it ever stops). To start it with Windows:
press **Win+R**, type `shell:startup`, press Enter, and put a shortcut to `start-bot.bat` in that folder.
The PC has to be on and awake for the bot to run.

## Updating

```powershell
cd "C:\Users\ahend\Documents\nothingbutnfl-league-site"
git pull origin main
```
Then close the bot window and start it again. Run `npm run setup` again only if this README says a new package was added.

## If something's wrong

- **`npm run check` times out:** it couldn't load the league from nfl.nbn.today. Check the site opens in your
  browser while signed out. If the site needs a sign-in to view, the bot can't read it.
- **"Fill in DISCORD_TOKEN…":** `.env` is missing or still has the placeholders.
- **"channel … not found":** the channel ID is wrong, or the bot can't see that channel (check its permissions there).
- **Commands don't appear:** check `GUILD_ID`, and that the bot was invited with `applications.commands`.
- **Start over on what's been posted:** stop the bot and delete `state.json` (the next start counts everything as
  posted again).

## Already running the bot?

After `git pull`, open `.env` next to `.env.example` and copy in the new lines (`CHANNEL_TX_…`, `CHANNEL_ADMIN…`,
`CHANNEL_TEAM_…`), then restart the bot. Alerts that are already open when it restarts count as posted; new ones post.

**Stream updates** (`CHANNEL_ADMIN_STREAM`, else `CHANNEL_ADMIN`): each depth-chart update gets one message that the bot
keeps current: new changes are added as the GM keeps editing, and once it's marked done on Stream Updates the bot
deletes it. Put `STREAM_DONE=mark` in `.env` to keep done ones as a green "✅ Done" message instead. Updates the bot posted before this
version stay as they were.

**News** (`CHANNEL_NEWS`, or per kind: `CHANNEL_NEWS_RANKINGS`, `CHANNEL_NEWS_MOCK`, `CHANNEL_NEWS_ARTICLE`,
`CHANNEL_NEWS_INDEPENDENT`): each post gets one message. Power Rankings show the top 10 with logos, movement and each
team's average; Mock Drafts the first 10 picks (and the first pick image); Independent Media its link. The message is
edited when the post changes, so new Power Rankings ballots show up. On start the bot prints where each kind goes
("News channels: rankings → …, mock → …"); `npm run check` lists them too.

**Injuries** (`CHANNEL_INJURIES`): the injury report. "🚑 Injury" when a new injury is logged, and "✅ Back from injury"
when a player comes off the injury report (a return approved on Injury Reviews, or marked healthy). Each one tags the
team's role (@Titans). IR players whose time is up go to their team's channel as "Eligible to return from
IR"; once the team designates him, the commissioner's injuries channel (`CHANNEL_ADMIN_INJURIES`) gets the request.

**Schedule tags:** each game reads "@Lions (5-4) vs @Packers (6-3)", away team first. The bot tags each team's role
in your server, matching roles named for the team ("Lions", "Detroit Lions", "DET" or "Detroit"); `ROLE_DET=<id>` in
`.env` covers a role with another name. A team without a role shows as plain "@Lions" text. For the tag to notify the
role's members, the role must be mentionable (Server Settings › Roles › the role › "Allow anyone to @mention this role")
or the bot needs the "Mention @everyone, @here, and All Roles" permission.

**Going live** (`CHANNEL_STREAM_LOG`): when the league's YouTube channel starts a live stream, the bot posts
"🔴 LIVE NOW", the title and link, and tags the teams in it ("@Lions vs @Packers"). It finds the teams in the stream's
title (or the description, if the title names none): full names, nicknames, cities or abbreviations ("Jaguars @ Titans",
"DET @ GB"). Only the teams named are tagged; a title naming just one team also tags his opponent that week (the
"Week N" in the title, else the current week). The YouTube channel is the one set on Home › Latest Stream
› Set channel. The bot checks once a minute, with that page's API key (or `YOUTUBE_API_KEY`), else the channel's public
/live page. Each stream is posted once.

#!/usr/bin/env python3
"""Builds nfl-careers.js: the NFL regular-season stats (1999 up to the season before the league year) of every
player in the NFL roster snapshot (nfl-experience.js), from nflverse (github.com/nflverse/nflverse-data).
The site uses it to fill in a player's career before the league; anything filled in can be edited on his profile.

    python3 tools/build_nfl_careers.py [last_season]     # default: 2025
"""
import csv, io, json, re, sys, urllib.request
from collections import defaultdict
from datetime import date

LAST = int(sys.argv[1]) if len(sys.argv) > 1 else 2025
BASE = "https://github.com/nflverse/nflverse-data/releases/download"

def fetch(url):
    with urllib.request.urlopen(url, timeout=120) as r:
        return list(csv.DictReader(io.StringIO(r.read().decode("utf-8"))))

src = open("nfl-experience.js", encoding="utf-8").read()
snapshot = json.loads(re.search(r"players: (\[\[.*\]\])", src, re.S).group(1))
wanted = {(p[0], p[6]) for p in snapshot}  # (full name, birth date)

# gsis id -> (full name, birth date) for players in the snapshot
ids = {}
for year in range(LAST + 1, 1998, -1):
    try:
        rows = fetch(f"{BASE}/rosters/roster_{year}.csv")
    except Exception:
        continue
    for r in rows:
        key = (r["full_name"], r["birth_date"])
        if r["gsis_id"] and key in wanted and r["gsis_id"] not in ids:
            ids[r["gsis_id"]] = key
    if year <= LAST - 1 and len(ids) >= len(wanted) * 0.98:
        break
print(f"{len(ids)} of {len(wanted)} snapshot players matched to an NFL id", file=sys.stderr)

def n(v):
    try:
        x = float(v)
    except (TypeError, ValueError):
        return 0
    return int(x) if x == int(x) else round(x, 1)

# Category columns, in the order of career-core.js crSpec (the columns with a pattern); None = not in the data.
def lines(r):
    g = n(r["games"])
    out = []
    if n(r["attempts"]) > 0:
        out.append(("passing", [g, n(r["completions"]), n(r["attempts"]), n(r["passing_yards"]), n(r["passing_tds"]), n(r["passing_interceptions"]), None]))
    if n(r["carries"]) > 0:
        out.append(("rushing", [g, n(r["carries"]), n(r["rushing_yards"]), n(r["rushing_tds"]), None]))
    if n(r["receptions"]) > 0 or n(r["targets"]) > 0:
        out.append(("receiving", [g, n(r["receptions"]), n(r["receiving_yards"]), n(r["receiving_tds"]), None]))
    tkl = n(r["def_tackles_solo"]) + n(r["def_tackle_assists"])
    # Defense: defensive players, plus anyone else with a sack or interception (not a stray special-teams tackle).
    defender = r.get("position_group") in ("DL", "LB", "DB") or r.get("position") in ("DE", "DT", "NT", "LB", "OLB", "ILB", "MLB", "CB", "S", "FS", "SS", "DB")
    if (defender and (tkl or n(r["def_sacks"]) or n(r["def_interceptions"]) or n(r["def_pass_defended"]))) or n(r["def_sacks"]) or n(r["def_interceptions"]):
        out.append(("defense", [g, tkl, n(r["def_tackles_for_loss"]), n(r["def_sacks"]), n(r["def_interceptions"]), n(r["def_fumbles_forced"]),
                                n(r["fumble_recovery_opp"]), n(r["def_pass_defended"]), n(r["def_tds"])]))
    if n(r["fg_att"]) > 0 or n(r["pat_att"]) > 0:
        out.append(("kicking", [g, n(r["fg_made"]), n(r["fg_att"]), n(r["pat_made"]), n(r["pat_att"]), n(r["fg_long"]) or None,
                                n(r["fg_made"]) * 3 + n(r["pat_made"])]))
    return out

players = defaultdict(list)
for year in range(1999, LAST + 1):
    for r in fetch(f"{BASE}/stats_player/stats_player_reg_{year}.csv"):
        key = ids.get(r["player_id"])
        if not key:
            continue
        for cat, vals in lines(r):
            players[f"{key[0]}|{key[1]}"].append([year, r["recent_team"], cat, *vals])
    print(year, len(players), file=sys.stderr)

out = {"updated": date.today().isoformat(), "through": LAST, "source": "nflverse-data (regular season)", "players": dict(sorted(players.items()))}
with open("nfl-careers.js", "w", encoding="utf-8") as f:
    f.write("// NFL regular-season stats of the players in the NFL roster snapshot, 1999 up to the season before the league.\n")
    f.write("// Built by tools/build_nfl_careers.py from nflverse-data. players: { \"Full Name|YYYY-MM-DD\": [[season, team, category, ...values]] }\n")
    f.write("// Values follow the columns of career-core.js crSpec for the category (the ones read from tables); null = not in the data.\n")
    f.write("const nflCareerStats = " + json.dumps(out, separators=(",", ":"), ensure_ascii=False) + ";\n")
print(f"{len(players)} players with stats", file=sys.stderr)

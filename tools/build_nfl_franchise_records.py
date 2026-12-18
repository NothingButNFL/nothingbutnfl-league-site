#!/usr/bin/env python3
"""Builds nfl-franchise-records.js: each NFL franchise's regular-season records (top 5 per record-book stat) in every
Record Book view: single games, single seasons, careers with the franchise, and the same for rookies. For the Record
Book's franchise view ("Import NFL franchise records").

Games, seasons and careers come from nflverse-data's weekly player stats (1999 on), counted for the team he played for
in each game, so a player traded mid-season has a season with each team. Seasons and games from before 1999 that are in
tools/nfl_records_history.json are added for their franchise. Careers count from 1999.

    python3 tools/build_nfl_franchise_records.py [last_season]
"""
import csv, io, json, sys, urllib.request
from collections import defaultdict
from datetime import date

LAST = int(sys.argv[1]) if len(sys.argv) > 1 else 2025
FIRST = 1999
TOP = 5
BASE = "https://github.com/nflverse/nflverse-data/releases/download"
TEAMS = ["ARI", "ATL", "BAL", "BUF", "CAR", "CHI", "CIN", "CLE", "DAL", "DEN", "DET", "GB", "HOU", "IND", "JAX", "KC", "LV", "LAC",
         "LAR", "MIA", "MIN", "NE", "NO", "NYG", "NYJ", "PHI", "PIT", "SF", "SEA", "TB", "TEN", "WAS"]


def fetch(url):
    with urllib.request.urlopen(url, timeout=180) as r:
        return list(csv.DictReader(io.StringIO(r.read().decode("utf-8"))))


def n(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return 0.0


def franchise(code, year):
    """A team code as written that season → today's franchise code (None if it isn't one of today's 32)."""
    code = (code or "").strip()
    fixed = {"OAK": "LV", "SD": "LAC", "LA": "LAR", "WSH": "WAS", "JAC": "JAX", "CHI Cardinals": "ARI", "CLE Rams": "LAR", "LA Rams": "LAR", "BLT": "BAL"}
    if code in fixed:
        return fixed[code]
    if code == "STL":
        return "ARI" if year < 1988 else "LAR"
    if code == "HOU" and year < 1997:
        return "TEN"
    return code if code in TEAMS else None


STATS = {
    "passYds": lambda r: n(r["passing_yards"]), "passTd": lambda r: n(r["passing_tds"]),
    "rushYds": lambda r: n(r["rushing_yards"]), "rushTd": lambda r: n(r["rushing_tds"]),
    "recYds": lambda r: n(r["receiving_yards"]), "recTd": lambda r: n(r["receiving_tds"]), "rec": lambda r: n(r["receptions"]),
    "tkl": lambda r: n(r["def_tackles_solo"]) + n(r["def_tackle_assists"]), "tfl": lambda r: n(r["def_tackles_for_loss"]),
    "sacks": lambda r: n(r["def_sacks"]), "int": lambda r: n(r["def_interceptions"]), "fgm": lambda r: n(r["fg_made"]),
}

# First NFL season of each player (rookie year), from the rosters.
rookie = {}
for year in range(FIRST, LAST + 1):
    for r in fetch(f"{BASE}/rosters/roster_{year}.csv"):
        gid = r["gsis_id"]
        if not gid:
            continue
        ry = r.get("rookie_year") or r.get("entry_year") or ""
        try:
            ry = int(float(ry))
        except ValueError:
            ry = year - int(float(r["years_exp"])) if r.get("years_exp") not in (None, "", "NA") else None
        if ry and (gid not in rookie or ry < rookie[gid]):
            rookie[gid] = ry
print(f"rookie years for {len(rookie)} players", file=sys.stderr)

views = {t: {v: defaultdict(list) for v in ("game", "rookie-game", "season", "rookie-season", "career")} for t in TEAMS}


def keep(lst, entry):
    lst.append(entry)
    if len(lst) > TOP * 6:
        lst.sort(key=lambda e: -e["v"])
        del lst[TOP * 2:]


season_tot = defaultdict(lambda: defaultdict(float))  # (gid, year, team) -> stat -> value
career_tot = defaultdict(lambda: {"y": set(), "s": defaultdict(float)})  # (gid, team)
names = {}
fg_long = {}  # (gid, team) -> best entry
for year in range(FIRST, LAST + 1):
    for r in fetch(f"{BASE}/stats_player/stats_player_week_{year}.csv"):
        if r.get("season_type") != "REG":
            continue
        gid = r["player_id"]
        team = franchise(r["team"], year)
        if not gid or not team:
            continue
        names[gid] = r["player_display_name"]
        opp = franchise(r["opponent_team"], year) or r["opponent_team"]
        home = r["game_id"].split("_")[-1] == r["team"] if r.get("game_id") else None
        for key, get in STATS.items():
            v = get(r)
            if v <= 0:
                continue
            season_tot[(gid, year, team)][key] += v
            e = {"n": names[gid], "y": year, "w": int(float(r["week"])), "o": opp, "h": home, "v": round(v, 1)}
            keep(views[team]["game"][key], e)
            if rookie.get(gid) == year:
                keep(views[team]["rookie-game"][key], e)
        c = career_tot[(gid, team)]
        c["y"].add(year)
        if n(r.get("fg_long")) > 0:
            best = fg_long.get((gid, team))
            if not best or n(r["fg_long"]) > best["v"]:
                fg_long[(gid, team)] = {"n": names[gid], "y": year, "v": n(r["fg_long"])}
    print(year, file=sys.stderr)

for (gid, year, team), stats in season_tot.items():
    c = career_tot[(gid, team)]
    for key, v in stats.items():
        c["s"][key] += v
        e = {"n": names[gid], "y": year, "v": round(v, 1)}
        keep(views[team]["season"][key], e)
        if rookie.get(gid) == year:
            keep(views[team]["rookie-season"][key], e)
for (gid, team), c in career_tot.items():
    years = sorted(c["y"])
    for key, v in c["s"].items():
        keep(views[team]["career"][key], {"n": names[gid], "y": years[0], "y2": years[-1], "ns": len(years), "v": round(v, 1)})
for (gid, team), e in fg_long.items():
    keep(views[team]["career"]["fgLong"], {**e, "y2": e["y"]})

# Before 1999: the record seasons and games in tools/nfl_records_history.json, for their franchise.
history = json.load(open("tools/nfl_records_history.json", encoding="utf-8"))
for view in ("season", "rookie-season", "game"):
    for key, entries in history.get(view, {}).items():
        for e in entries:
            team = franchise(e.get("t"), e["y"])
            if not team or e["y"] >= FIRST:
                continue
            lst = views[team][view][key]
            if any(x["n"] == e["n"] and x["y"] == e["y"] and x["v"] == e["v"] for x in lst):
                continue
            entry = {k: v for k, v in e.items() if k != "t"}
            if "o" in entry:
                entry["o"] = franchise(entry["o"], e["y"]) or entry["o"]
            lst.append(entry)

out = {"updated": date.today().isoformat(), "from": FIRST, "through": LAST,
       "source": "nflverse-data weekly player stats (regular season, 1999 on), plus record seasons and games from before 1999",
       "teams": {}}
for team in TEAMS:
    out["teams"][team] = {}
    for view, by in views[team].items():
        out["teams"][team][view] = {}
        for key, lst in by.items():
            lst.sort(key=lambda e: (-e["v"], e["n"]))
            out["teams"][team][view][key] = [{k: (int(v) if isinstance(v, float) and v == int(v) else v) for k, v in e.items() if v is not None} for e in lst[:TOP]]
with open("nfl-franchise-records.js", "w", encoding="utf-8") as f:
    f.write("// Each NFL franchise's regular-season records, for the NBNFL Record Book's franchise view (Import NFL franchise records).\n")
    f.write("// Built by tools/build_nfl_franchise_records.py from nflverse-data. teams: { TEAM: { game|rookie-game|season|rookie-season|career: { stat: [entries] } } }\n")
    f.write("// Entry: n name, y season (y2 last season, ns seasons with the team, for careers), w week, o opponent, h home game, v value.\n")
    f.write("const nflFranchiseRecords = " + json.dumps(out, separators=(",", ":"), ensure_ascii=False) + ";\n")
print("done", file=sys.stderr)

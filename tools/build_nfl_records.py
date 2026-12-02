#!/usr/bin/env python3
"""Builds nfl-records.js: NFL regular-season records from 1920 up to a season (default 2025), for the NBNFL Record
Book's "Import NFL records" button. Top performances for each record-book stat, in each view: single games, single
seasons, careers, and the same for rookies (a player's first NFL season). Sources: nflverse-data for 1999 on, plus
tools/nfl_records_history.json for the records set before 1999 (careers that began earlier, and older seasons and games).

    python3 tools/build_nfl_records.py [last_season]
"""
import csv, io, json, sys, urllib.request
from collections import defaultdict
from datetime import date

LAST = int(sys.argv[1]) if len(sys.argv) > 1 else 2025
FIRST = 1999
TOP = 10
BASE = "https://github.com/nflverse/nflverse-data/releases/download"

def fetch(url):
    with urllib.request.urlopen(url, timeout=180) as r:
        return list(csv.DictReader(io.StringIO(r.read().decode("utf-8"))))

def n(v):
    try:
        x = float(v)
    except (TypeError, ValueError):
        return 0.0
    return x

# Record-book stats (record-book.js `stats` keys) -> how to read them from an nflverse stats row.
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

def keep(lst, entry):
    lst.append(entry)
    if len(lst) > TOP * 4:
        lst.sort(key=lambda e: -e["v"])
        del lst[TOP * 2:]

views = {v: defaultdict(list) for v in ("game", "rookie-game", "season", "rookie-season", "career")}
career = defaultdict(lambda: {"n": "", "t": "", "y": set(), "s": defaultdict(float)})
fg_long = {}
for year in range(FIRST, LAST + 1):
    for r in fetch(f"{BASE}/stats_player/stats_player_reg_{year}.csv"):
        gid, name, team = r["player_id"], r["player_display_name"], r["recent_team"]
        c = career[gid]
        c["n"], c["t"] = name, team
        c["y"].add(year)
        for key, get in STATS.items():
            v = get(r)
            if v <= 0:
                continue
            c["s"][key] += v
            e = {"n": name, "t": team, "y": year, "v": round(v, 1)}
            keep(views["season"][key], e)
            if rookie.get(gid) == year:
                keep(views["rookie-season"][key], e)
        if n(r["fg_long"]) > 0:
            best = fg_long.get(gid)
            if not best or n(r["fg_long"]) > best["v"]:
                fg_long[gid] = {"n": name, "t": team, "y": year, "v": n(r["fg_long"])}
    for r in fetch(f"{BASE}/stats_player/stats_player_week_{year}.csv"):
        if r.get("season_type") != "REG":
            continue
        gid, team, opp = r["player_id"], r["team"], r["opponent_team"]
        home = r["game_id"].split("_")[-1] == team if r.get("game_id") else None
        for key, get in STATS.items():
            v = get(r)
            if v <= 0:
                continue
            e = {"n": r["player_display_name"], "t": team, "y": year, "w": int(float(r["week"])), "o": opp, "h": home, "v": round(v, 1)}
            keep(views["game"][key], e)
            if rookie.get(gid) == year:
                keep(views["rookie-game"][key], e)
    print(year, file=sys.stderr)

for gid, c in career.items():
    years = sorted(c["y"])
    for key, v in c["s"].items():
        keep(views["career"][key], {"n": c["n"], "t": c["t"], "y": years[0], "y2": years[-1], "ns": len(years), "v": round(v, 1)})
for gid, e in fg_long.items():
    keep(views["career"]["fgLong"], {**e, "y2": e["y"]})

# Records from before 1999 (tools/nfl_records_history.json): careers that began before 1999 replace the partial
# 1999-on totals for those players; older seasons and games are added alongside.
history = json.load(open("tools/nfl_records_history.json", encoding="utf-8"))
for view, by in history.items():
    if view.startswith("_"):
        continue
    for key, entries in by.items():
        lst = views[view][key]
        names = {e["n"] for e in entries}
        if view == "career":
            lst[:] = [e for e in lst if e["n"] not in names]
            for e in entries:
                lst.append({**e, "ns": e.get("ns", e["y2"] - e["y"] + 1)})
        else:
            seen = {(e["n"], e["y"], e["v"]) for e in lst}
            lst.extend(e for e in entries if (e["n"], e["y"], e["v"]) not in seen)

out = {"updated": date.today().isoformat(), "from": 1920, "through": LAST, "source": "nflverse-data (regular season, 1999 on) and Pro-Football-Reference / NFL record book (earlier)", "views": {}}
for view, by in views.items():
    out["views"][view] = {}
    for key, lst in by.items():
        lst.sort(key=lambda e: (-e["v"], e["n"]))
        out["views"][view][key] = [{k: (int(v) if isinstance(v, float) and v == int(v) else v) for k, v in e.items() if v is not None} for e in lst[:TOP]]
with open("nfl-records.js", "w", encoding="utf-8") as f:
    f.write("// NFL regular-season records since 1920 up to the season before the league, for the NBNFL Record Book's Import NFL records.\n")
    f.write("// Built by tools/build_nfl_records.py from nflverse-data. views: { game|rookie-game|season|rookie-season|career: { stat: [entries] } }\n")
    f.write("// Entry: n name, t team, y season (y2 last season, ns seasons for careers), w week, o opponent, h home game, v value.\n")
    f.write("const nflRecordBook = " + json.dumps(out, separators=(",", ":"), ensure_ascii=False) + ";\n")

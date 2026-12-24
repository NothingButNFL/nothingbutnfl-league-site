#!/usr/bin/env python3
"""Builds nfl-history.js: every NFL player's regular-season stats before the league, by season, for the record book
(Career Stats, player careers, all-time leaders). The league's own seasons come from the site after that.

  1970-1998  passing / rushing / receiving: github.com/fantasydatapros/data (Pro-Football-Reference season tables)
  1999-LAST  passing / rushing / receiving / defense / kicking: nflverse-data (stats_player_reg_YYYY.csv)

No defense or kicking before 1999, no completions for 1992-1998 and no longest plays (not in these sources).

Different players with the same name (as the site compares names: Jr./III and punctuation ignored) are kept apart: the one who played most recently keeps the plain name (so an
active player matches the league's rosters) and each earlier one gets his first season added: "Steve Smith (1987)".

    python3 tools/build_nfl_history.py [last_season] [cache_dir]     # default: 2025, no cache (downloads)
"""
import csv, io, json, os, sys, urllib.request
from collections import defaultdict
from datetime import date

LAST = int(sys.argv[1]) if len(sys.argv) > 1 else 2025
CACHE = sys.argv[2] if len(sys.argv) > 2 else None
FDP = "https://raw.githubusercontent.com/fantasydatapros/data/master/yearly/{y}.csv"
NV = "https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_reg_{y}.csv"

def rows(url, cached):
    if CACHE and os.path.exists(os.path.join(CACHE, cached)):
        text = open(os.path.join(CACHE, cached), encoding="utf-8").read()
    else:
        with urllib.request.urlopen(url, timeout=120) as r:
            text = r.read().decode("utf-8")
    return list(csv.DictReader(io.StringIO(text)))

def n(v):
    try:
        x = float(v)
    except (TypeError, ValueError):
        return 0
    return int(x) if x == int(x) else round(x, 1)

# Team codes -> the site's franchise codes (moved franchises count with today's team, as the NFL's records do).
def team(code, year):
    code = (code or "").strip()
    if code.endswith("TM"):
        return code  # traded during the season: 2TM, 3TM
    fixed = {"GNB": "GB", "KAN": "KC", "NWE": "NE", "BOS": "NE", "NOR": "NO", "SFO": "SF", "TAM": "TB", "SDG": "LAC", "SD": "LAC",
             "OAK": "LV", "RAI": "LV", "LVR": "LV", "RAM": "LAR", "LA": "LAR", "PHO": "ARI", "TEN": "TEN", "OTI": "TEN"}
    if code in fixed:
        return fixed[code]
    if code == "STL":
        return "ARI" if year < 1988 else "LAR"
    if code == "BAL" and year < 1984:
        return "IND"
    if code == "HOU" and year < 1997:
        return "TEN"
    return code

# ---------- Read every season into per-player lines ----------
# A "person" is one real player: nflverse gives an id; for 1970-1998 the same name and birth year (season - age) is one.
people = {}          # person key -> { name, first, last }
lines = []           # (person key, year, team, category, values)

def person(key, name, year):
    p = people.setdefault(key, {"name": name, "first": year, "last": year})
    p["first"], p["last"] = min(p["first"], year), max(p["last"], year)
    return key

fdp_born = {}  # name -> [(birth year, person key)] for 1970-1998
for y in range(1970, min(1998, LAST) + 1):
    for r in rows(FDP.format(y=y), f"fdp_{y}.csv"):
        name = r["Player"].strip().rstrip("*+").strip()
        if not name:
            continue
        born = y - int(n(r["Age"])) if n(r["Age"]) else None
        key = None
        for b, k in fdp_born.get(name, []):
            if born is None or b is None or abs(b - born) <= 1:
                key = k
                break
        if key is None:
            key = f"fdp:{name}:{born}"
            fdp_born.setdefault(name, []).append((born, key))
        person(key, name, y)
        g, tm = n(r["G"]), team(r["Tm"], y)
        if n(r["PassingAtt"]) > 0:
            lines.append((key, y, tm, "passing", [g, n(r["Cmp"]) if "Cmp" in r else None, n(r["PassingAtt"]), n(r["PassingYds"]), n(r["PassingTD"]), n(r["Int"]), None]))
        if n(r["RushingAtt"]) > 0:
            lines.append((key, y, tm, "rushing", [g, n(r["RushingAtt"]), n(r["RushingYds"]), n(r["RushingTD"]), None]))
        if n(r["Rec"]) > 0:
            lines.append((key, y, tm, "receiving", [g, n(r["Rec"]), n(r["ReceivingYds"]), n(r["ReceivingTD"]), None]))

DEF_POS = {"DE", "DT", "NT", "LB", "OLB", "ILB", "MLB", "CB", "S", "FS", "SS", "DB"}
nv_first = {}  # nflverse id -> first season, for joining a 1990s career across 1998/1999
for y in range(1999, LAST + 1):
    for r in rows(NV.format(y=y), f"nv_{y}.csv"):
        pid = r["player_id"]
        name = (r.get("player_display_name") or r.get("player_name") or "").strip()
        if not pid or not name:
            continue
        key = f"nv:{pid}"
        if key not in people:
            # The same man's 1990s seasons: same name, his last season there 1996-1998.
            for b, k in fdp_born.get(name, []):
                if people[k]["last"] >= 1996 and y <= 2001 and not people[k].get("joined"):
                    people[k]["joined"] = True
                    people[key] = people[k]  # one person, two keys
                    break
        person(key, name, y)
        g, tm = n(r["games"]), team(r["recent_team"], y)
        if n(r["attempts"]) > 0:
            lines.append((key, y, tm, "passing", [g, n(r["completions"]), n(r["attempts"]), n(r["passing_yards"]), n(r["passing_tds"]), n(r["passing_interceptions"]), None]))
        if n(r["carries"]) > 0:
            lines.append((key, y, tm, "rushing", [g, n(r["carries"]), n(r["rushing_yards"]), n(r["rushing_tds"]), None]))
        if n(r["receptions"]) > 0:
            lines.append((key, y, tm, "receiving", [g, n(r["receptions"]), n(r["receiving_yards"]), n(r["receiving_tds"]), None]))
        tkl = n(r["def_tackles_solo"]) + n(r["def_tackle_assists"])
        defender = r.get("position_group") in ("DL", "LB", "DB") or r.get("position") in DEF_POS
        if (defender and (tkl or n(r["def_sacks"]) or n(r["def_interceptions"]) or n(r["def_pass_defended"]))) or n(r["def_sacks"]) or n(r["def_interceptions"]):
            lines.append((key, y, tm, "defense", [g, tkl, n(r["def_tackles_for_loss"]), n(r["def_sacks"]), n(r["def_interceptions"]), n(r["def_fumbles_forced"]),
                                                  n(r["fumble_recovery_opp"]), n(r["def_pass_defended"]), n(r["def_tds"])]))
        if n(r["fg_att"]) > 0 or n(r["pat_att"]) > 0:
            lines.append((key, y, tm, "kicking", [g, n(r["fg_made"]), n(r["fg_att"]), n(r["pat_made"]), n(r["pat_att"]), n(r["fg_long"]) or None,
                                                  n(r["fg_made"]) * 3 + n(r["pat_made"])]))
    print(y, len(lines), file=sys.stderr)

# ---------- Names: the most recent player with a name keeps it ----------
import re, unicodedata
def norm(name):  # league-core.js normalizePlayerName: the site treats names equal under it as one player
    s = unicodedata.normalize("NFD", name)
    s = "".join(ch for ch in s if not unicodedata.combining(ch)).lower()
    s = re.sub(r"[^a-z0-9]+", " ", re.sub(r"[.'’`]", "", s))
    return re.sub(r"\s+", " ", re.sub(r"\b(jr|sr|ii|iii|iv|v)\b", " ", s)).strip()

by_name = defaultdict(list)
for p in {id(p): p for p in people.values()}.values():
    by_name[norm(p["name"])].append(p)
for name, ps in by_name.items():
    ps.sort(key=lambda p: (p["last"], p["first"]), reverse=True)
    ps[0]["label"] = ps[0]["name"]
    for p in ps[1:]:
        p["label"] = f"{p['name']} ({p['first']})"
    # Two earlier players starting the same year: add a letter.
    seen = defaultdict(int)
    for p in ps[1:]:
        seen[p["label"]] += 1
        if seen[p["label"]] > 1:
            p["label"] = f"{p['label'][:-1]}{chr(96 + seen[p['label']])})"

# ---------- Seasons ----------
seasons = defaultdict(lambda: defaultdict(list))
for key, y, tm, cat, vals in lines:
    while vals and vals[-1] is None:
        vals = vals[:-1]
    seasons[str(y)][cat].append([people[key]["label"], tm, *vals])
for s in seasons.values():
    for cat, rs in s.items():
        rs.sort(key=lambda r: -(r[5] if cat in ("passing",) and len(r) > 5 else r[4] if len(r) > 4 else 0))

out = {"updated": date.today().isoformat(), "from": 1970, "through": LAST,
       "sources": "1970-1998: Pro-Football-Reference via fantasydatapros/data (passing, rushing, receiving); 1999+: nflverse-data",
       "seasons": {y: dict(seasons[y]) for y in sorted(seasons)}}
with open("nfl-history.js", "w", encoding="utf-8") as f:
    f.write("// Every NFL player's regular-season stats by season before the league. Built by tools/build_nfl_history.py.\n")
    f.write("// seasons: { year: { category: [[player, team, ...values]] } }; values follow career-core.js crSpec (columns read from\n")
    f.write("// tables), trailing ones left out when not in the data. Same-name players: older ones carry their first season.\n")
    f.write("const nflHistory = " + json.dumps(out, separators=(",", ":"), ensure_ascii=False) + ";\n")
print(f"{len(lines)} lines, {len({id(p) for p in people.values()})} players", file=sys.stderr)

# ---------- nfl-history-leaders.js: the all-time top 150 in each stat the Stat Desk follows ----------
# (stat-desk.js ranks league players against these, so "5th all-time" means the same as on Career Stats.)
# Index into the values after [player, team]: the columns above.
LEADER_STATS = {"passing": {"yds": 3, "td": 4}, "rushing": {"yds": 2, "td": 3}, "receiving": {"rec": 1, "yds": 2, "td": 3},
                "defense": {"sacks": 3, "int": 4, "tkl": 1}}
leaders = {}
for cat, keys in LEADER_STATS.items():
    for key, i in keys.items():
        tot = defaultdict(float)
        for s in seasons.values():
            for r in s.get(cat, []):
                v = r[2:]
                if len(v) > i and isinstance(v[i], (int, float)):
                    tot[r[0]] += v[i]
        top = sorted(((n, round(t, 1) if key == "sacks" else int(t)) for n, t in tot.items() if t > 0), key=lambda x: -x[1])[:150]
        leaders.setdefault(cat, {})[key] = [[n, t] for n, t in top]
with open("nfl-history-leaders.js", "w", encoding="utf-8") as f:
    f.write(f"// The all-time NFL career leaders through {LAST} (from nfl-history.js; built by tools/build_nfl_history.py), top 150\n")
    f.write("// per stat: { category: { key: [[player, total]] } }. stat-desk.js ranks league players against these.\n")
    f.write("const nflHistoryLeaders = " + json.dumps({"through": LAST, "leaders": leaders}, separators=(",", ":"), ensure_ascii=False) + ";\n")

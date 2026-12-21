#!/usr/bin/env python3
"""Fit position-formulas.js to EA's own overalls (ea-attributes/*.json + ea-ratings.json).

For each formula position, every player listed there by EA has his attributes and his Madden overall. Each archetype
is a linear formula (non-negative weights); a player's overall at a position = the best archetype (the site's rule),
so the archetypes are fitted as a "max of linear formulas": start from the current archetypes, give each player to
the archetype that rates him highest, refit each archetype on its players, repeat. Each archetype gets its own
desired_low / desired_high. Usage: python3 tools/fit_position_formulas.py  (reads /tmp/cfg.json made by the
node one-liner in the commit that added this, i.e. the current position-formulas.js and attribute codes)."""
import json, glob, re, sys
import numpy as np
from scipy.optimize import nnls

cfg = json.load(open("/tmp/cfg.json"))
codes, positions = cfg["codes"], cfg["pos"]
bio = json.load(open("ea-ratings.json"))["players"]
group = {"QB": ["QB"], "HB": ["HB"], "FB": ["FB", "HB"], "WR": ["WR"], "TE": ["TE"], "OT": ["LT", "RT"], "OG": ["LG", "RG"],
         "C": ["C"], "LE": ["LEDG"], "RE": ["REDG"], "DT": ["DT"], "LOLB": ["WILL", "SAM"], "ROLB": ["SAM", "WILL"],
         "MLB": ["MIKE"], "CB": ["CB"], "FS": ["FS"], "SS": ["SS"]}
rows = {}
for f in glob.glob("ea-attributes/*.json"):
    s = json.load(open(f))
    for pid, weeks in s["players"].items():
        pos = (bio.get(pid) or [None, None])[1]
        latest = weeks[max(weeks, key=int)]
        v = dict(zip(s["keys"], latest))
        if isinstance(v.get("overall"), (int, float)): rows.setdefault(pos, []).append(v)

def fit_one(X, y):
    A = np.hstack([X, np.ones((len(y), 1)), -np.ones((len(y), 1))])
    w, _ = nnls(A, y)
    return w
def pred(w, X): return X @ w[:-2] + w[-2] - w[-1]

out = {}
report = []
for key, pos in positions.items():
    players = [r for p in group[key][:1] for r in rows.get(p, [])]
    if key == "FB": players = rows.get("FB", [])
    attrs = sorted({a for arch in pos["archetypes"].values() for a in arch} | {"SPD", "ACC", "AGI", "STR", "AWR"})
    attrs = [a for a in attrs if a in codes]
    X = np.array([[p[codes[a]] for a in attrs] for p in players], float)
    y = np.array([p["overall"] for p in players], float)
    names = list(pos["archetypes"])
    # Start: each player goes to the current archetype that rates him highest.
    cur = np.stack([X @ np.array([pos["archetypes"][n].get(a, 0) for a in attrs]) for n in names], 1)
    lab = cur.argmax(1)
    minimum = max(8, len(y) // 12)
    W = [None] * len(names)
    for it in range(60):
        for k in range(len(names)):
            W[k] = fit_one(X[lab == k], y[lab == k]) if (lab == k).sum() >= minimum else None
        live = [k for k in range(len(names)) if W[k] is not None]
        if not live: W[0] = fit_one(X, y); live = [0]
        P = np.full((len(y), len(names)), -1e9)
        for k in live: P[:, k] = pred(W[k], X)
        new = P.argmax(1)
        if (new == lab).all(): break
        lab = new
    final = P.max(1)
    mae = np.abs(np.clip(np.round(final), 40, 99) - y).mean()
    single = fit_one(X, y); mae1 = np.abs(np.round(pred(single, X)) - y).mean()
    archetypes = {}
    for k in range(len(names)):
        w = W[k] if W[k] is not None else None
        if w is None: continue
        S = w[:-2].sum()
        if S <= 0: continue
        b = w[-2] - w[-1]
        weights = {attrs[i]: round(float(w[i] / S), 3) for i in np.argsort(-w[:-2]) if w[i] / S >= 0.005}
        tot = sum(weights.values()); top = max(weights, key=weights.get); weights[top] = round(weights[top] + 1 - tot, 3)
        archetypes[names[k]] = {"weights": weights, "desired_low": round(float(-b / S), 2), "desired_high": round(float(-b / S + 99 / S), 2),
                                "players": int((lab == k).sum())}
    out[key] = archetypes
    report.append(f"{key:5} n={len(y):3} mae={mae:.2f} (one formula {mae1:.2f}) archetypes={[ (n, a['players']) for n, a in archetypes.items()]}")
print("\n".join(report))
json.dump(out, open("/tmp/fitted.json", "w"), indent=1)

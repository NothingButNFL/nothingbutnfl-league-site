"""Madden ratings for free agents from maddenratings.com, for players EA's ratings website leaves out.

EA's weekly releases only list players on an NFL roster, so a player who's been cut drops out of them. maddenratings.com
keeps a page for every player, free agents included (https://www.maddenratings.com/teams/nfl-free-agency lists them,
https://www.maddenratings.com/<player-slug> has each one's overall, position, college, birth date and attributes).

ea_ratings.py calls free_agents() and adds the ones missing from EA's newest release to that release (overall and
attributes), so the site applies them like any other EA rating. Player pages are cached in maddenratings-cache.json
and only fetched again when the free-agent list shows a different overall or attribute total, so an hourly run
makes one request plus one per changed player (at most 20, 2 seconds apart; the rest wait for the next run).
"""
from datetime import datetime
import html as htmllib
import json
from pathlib import Path
import re
import time
import zlib

SITE = 'https://www.maddenratings.com'
FA_LIST = f'{SITE}/teams/nfl-free-agency'
CACHE = Path(__file__).resolve().parent / 'maddenratings-cache.json'

# maddenratings.com attribute names -> EA attribute keys (ea-attributes/*.json). Anything not here is matched by
# squashing both to lowercase letters (Speed -> speed, Throw Accuracy Short -> throwAccuracyShort, ...).
ALIASES = {
    'routerunningshort': 'shortRouteRunning', 'routerunningmedium': 'mediumRouteRunning', 'routerunningdeep': 'deepRouteRunning',
    'shortrouterunning': 'shortRouteRunning', 'mediumrouterunning': 'mediumRouteRunning', 'deeprouterunning': 'deepRouteRunning',
    'ballcarriervision': 'bCVision', 'bcvision': 'bCVision',
}


def squash(text):
    return re.sub(r'[^a-z]', '', text.lower())


def ea_key(label, keys):
    s = squash(label)
    if s in ALIASES:
        return ALIASES[s]
    for k in keys:
        if squash(k) == s:
            return k
    return None


def parse_list(page):
    """[(slug, eaId or None, overall, total)] from the free-agent list page."""
    body = page[page.find('<tbody'):page.find('</tbody>')]
    out = []
    for row in body.split('<tr')[1:]:
        if 'class="entries"' not in row:
            continue  # ad rows
        slug = re.search(r'href="https://www\.maddenratings\.com/([a-z0-9-]+)"', row)
        ovr = re.search(r'class="rating-updated">\s*<span class="(\d+)\.00', row)
        if not slug or not ovr:
            continue
        pid = re.search(r'-(\d+)-madden-photo', row)
        total = re.search(r'class="([\d,]+)\.00 attribute-box total_attributes"', row)
        out.append((slug.group(1), pid.group(1) if pid else None, int(ovr.group(1)), total.group(1).replace(',', '') if total else ''))
    return out


def parse_player(page, edition):
    """{name, position, team, college, birth, overall, attributes: {label: value}} from a player page, or None if it
    isn't this Madden edition's page."""
    ed = re.search(r'Madden (\d+) Rating', page)
    if not ed or ed.group(1) != str(edition):
        return None
    text = lambda pattern: (lambda m: htmllib.unescape(m.group(1)).strip() if m else '')(re.search(pattern, page, re.S))
    name = text(r'<h1 class="header-title[^"]*">\s*([^<]+?)\s*</h1>')
    position = text(r'Position:\s*<a[^>]*>\s*([A-Z0-9]+)')
    team = text(r'Team:\s*<a[^>]*>\s*([^<]+?)\s*</a>')
    if 'free agen' in team.lower():
        team = ''
    college = text(r'Prior to NFL:\s*([^<]+?)\s*</p>')
    born = text(r'Date of Birth:\s*([A-Za-z]+ \d{1,2}, \d{4})')
    try:
        birth = datetime.strptime(born, '%B %d, %Y').strftime('%Y-%m-%d') if born else ''
    except ValueError:
        birth = ''
    ovr = re.search(r'<span class="(\d+)\.00 attribute-box-player', page)
    attributes = {}
    for label, value in re.findall(r'<span>\s*([A-Za-z][A-Za-z ]*?)\s*</span>\s*<span class="mb-1">\s*<span data-order="(\d+)\.00"', page):
        attributes.setdefault(label, int(value))
    if not name or not ovr:
        return None
    return {'name': name, 'position': position, 'team': team, 'college': college, 'birth': birth,
            'overall': int(ovr.group(1)), 'attributes': attributes}


def stable_id(slug):
    """An id for a player whose maddenratings.com photo carries no EA id (kept clear of EA's id range)."""
    return str(900000000 + zlib.crc32(slug.encode()) % 99999999)


def free_agents(download, edition, log=print, delay=2.0, per_run=20):
    """Every free agent maddenratings.com lists for this edition: [{id, slug, name, position, team, college, birth,
    overall, attributes}]. Uses (and updates) the page cache."""
    try:
        cache = json.loads(CACHE.read_text(encoding='utf-8'))
        if cache.get('edition') != str(edition):
            cache = {}
    except (OSError, ValueError):
        cache = {}
    players = cache.get('players', {})
    page = download(FA_LIST)
    listing = parse_list(page)
    if not listing:
        title = re.search(r'<title>([^<]*)</title>', page or '', re.I)
        log(f'maddenratings.com: no free agents found on the list page ({len(page or "")} bytes, title: {title.group(1).strip() if title else "none"!r}): {(page or "")[:200]!r}; nothing changed')
        return [{**p, 'slug': s} for s, p in players.items() if not p.get('skip')]
    # Be gentle with the site: a pause before every player page, at most per_run pages a run (the rest come in the
    # next hourly runs), and stop for this run after 3 failures in a row (the site is asking us to slow down).
    out, fetched, failures, stopped = [], 0, 0, False
    for slug, pid, ovr, total in listing:
        cached = players.get(slug)
        stale = not cached or cached.get('overall') != ovr or cached.get('total') != total
        if stale and not stopped and fetched < per_run:
            time.sleep(delay)
            fetched += 1
            try:
                page = download(f'{SITE}/{slug}')
                failures = 0
            except Exception as error:
                failures += 1
                log(f'maddenratings.com: skipped {slug} ({error})')
                if failures >= 3:
                    stopped = True
                    log('maddenratings.com: the site is refusing requests; trying the rest next run')
                if not cached:
                    continue
                out.append({**cached, 'slug': slug}) if not cached.get('skip') else None
                continue
            info = parse_player(page, edition)
            if not info:
                log(f'maddenratings.com: {slug} has no Madden {edition} page, skipped')
                players[slug] = {'skip': True, 'overall': ovr, 'total': total}  # don't fetch it again until the list changes
                continue
            cached = {**info, 'total': total, 'id': pid or (cached or {}).get('id') or stable_id(slug)}
            players[slug] = cached
        elif stale and not cached:
            continue  # not fetched yet: next run
        if cached.get('skip'):
            continue
        out.append({**cached, 'slug': slug})
    # Keep only players still on the list.
    keep = {slug for slug, *_ in listing}
    cache = {'edition': str(edition), 'source': FA_LIST, 'players': {s: p for s, p in sorted(players.items()) if s in keep}}
    CACHE.write_text(json.dumps(cache, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')
    waiting = sum(1 for slug, *_ in listing if slug not in players)
    log(f'maddenratings.com: {len(out)} free agents ({fetched} page(s) fetched{f", {waiting} still to fetch" if waiting else ""})')
    return out

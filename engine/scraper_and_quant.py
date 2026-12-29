#!/usr/bin/env python3
"""
Bet261 Quant Pro — Live Scraper & Quantitative Prediction Engine
================================================================
Pipeline A: Extracts live upcoming matches & French markets directly from bet261.mg
            (Honoré Gaming / Sporty-Tech JSON API) across all sports, with automatic
            fallback to ESPN Public Sports APIs if bet261.mg is temporarily unreachable.
Pipeline B: Enriches matches with live standings, goals/points per game, home/away
            splits, recent form, and consensus odds from ESPN public endpoints, then
            runs Bivariate Poisson (Dixon-Coles), Elo Power Ratings, Power Devigging,
            +EV Value Bet detection, and Fractional Kelly sizing.

Output: data/daily_picks.json (consumed by both GitHub Pages web terminal & Android APK).
"""

from __future__ import annotations

import json
import math
import os
import re
import sys
import time
import unicodedata
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import requests

# Ensure local import works whether run from repo root or engine/
sys.path.insert(0, str(Path(__file__).resolve().parent))
from quant_models import (
    blend_football_lambdas,
    calculate_ev_pct,
    calculate_kelly_fraction,
    classify_risk,
    classify_setup_grade,
    compute_elo_from_stats,
    compute_poisson_model,
    devig_multiplicative,
    devig_power,
    elo_win_probability,
    implied_probability,
    infer_lambdas_from_market,
    overround_margin,
)

# ---------------------------------------------------------------------------
# Configuration & Constants
# ---------------------------------------------------------------------------

EAT_TZ = timezone(timedelta(hours=3))  # Antananarivo / East Africa Time (UTC+3)

BET261_CONFIG_URL = "https://bet261.mg/configurations/config.json"
DEFAULT_BET261_EVENTS_API = "https://hg-event-api-prod.sporty-tech.net/api/"

BET261_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"
    ),
    "Origin": "https://bet261.mg",
    "Referer": "https://bet261.mg/",
    "Accept": "application/json",
    "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.5",
}

ESPN_HEADERS = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
    "Accept": "application/json",
}

# Target sports on bet261.mg (id -> canonical French label + icon + fetch depth)
TARGET_SPORTS = {
    101: {"name": "Football", "icon": "⚽", "limit": 90},
    102: {"name": "Basketball", "icon": "🏀", "limit": 45},
    103: {"name": "Tennis", "icon": "🎾", "limit": 30},
    111: {"name": "Hockey sur glace", "icon": "🏒", "limit": 25},
    114: {"name": "Volleyball", "icon": "🏐", "limit": 15},
    104: {"name": "Rugby", "icon": "🏉", "limit": 15},
    105: {"name": "Football américain", "icon": "🏈", "limit": 15},
    113: {"name": "Tennis de table", "icon": "🏓", "limit": 20},
    1003: {"name": "eSports", "icon": "🎮", "limit": 20},
    108: {"name": "Fléchettes", "icon": "🎯", "limit": 10},
    107: {"name": "Baseball", "icon": "⚾", "limit": 10},
}

ESPN_SOCCER_LEAGUES = [
    ("eng.1", {"angleterre", "england", "premier"}),
    ("eng.2", {"angleterre", "england", "championship"}),
    ("esp.1", {"espagne", "spain", "liga"}),
    ("ita.1", {"italie", "italy", "serie"}),
    ("ger.1", {"allemagne", "germany", "bundesliga"}),
    ("fra.1", {"france", "ligue"}),
    ("por.1", {"portugal", "primeira"}),
    ("ned.1", {"pays-bas", "netherlands", "eredivisie"}),
    ("sco.1", {"ecosse", "scotland"}),
    ("tur.1", {"turquie", "turkey", "super lig"}),
    ("bel.1", {"belgique", "belgium", "pro league"}),
    ("uefa.champions", {"europe", "uefa", "champions", "international"}),
    ("uefa.europa", {"europe", "uefa", "europa", "international"}),
    ("caf.nations", {"afrique", "africa", "caf", "international"}),
    ("egy.1", {"egypte", "egypt"}),
    ("ksa.1", {"arabie saoudite", "saudi"}),
]

ESPN_OTHER_LEAGUES = [
    ("basketball", "nba", "Basketball", {"nba", "etats-unis", "usa"}),
    ("basketball", "mens-college-basketball", "Basketball", {"ncaa", "etats-unis", "usa"}),
    ("hockey", "nhl", "Hockey sur glace", {"nhl", "etats-unis", "canada"}),
    ("football", "nfl", "Football américain", {"nfl", "etats-unis", "usa"}),
    ("football", "college-football", "Football américain", {"ncaa", "etats-unis", "usa"}),
]


# ---------------------------------------------------------------------------
# Text Normalization & Team Matching Helpers
# ---------------------------------------------------------------------------

STOP_WORDS = {
    "fc", "cf", "sc", "ac", "as", "us", "ss", "cd", "ud", "sd", "fk", "sk",
    "bk", "if", "nk", "hc", "bc", "club", "sporting", "athletic", "atletico",
    "united", "city", "real", "de", "la", "el", "al", "st", "saint", "olympique",
    "sv", "vfb", "vfl", "tsg", "rb", "afc", "rc", "og", "aj", "es", "cs", "ca",
    "se", "ec", "cr", "gd", "sl", "ks", "kv", "rsc", "krc", "kaa",
    "women", "w", "u21", "u20", "u19", "ii", "b", "reserves",
}


def normalize_name(name: str) -> str:
    if not name:
        return ""
    s = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode("ascii")
    s = re.sub(r"\([^)]*\)", " ", s)
    s = re.sub(r"[^a-zA-Z0-9\s]", " ", s).lower()
    return re.sub(r"\s+", " ", s).strip()


def name_tokens(name: str) -> set:
    tokens = [t for t in normalize_name(name).split() if len(t) >= 2 and t not in STOP_WORDS]
    return set(tokens) if tokens else set(normalize_name(name).split())


def match_team_stats(
    team_name: str,
    stats_index: Dict[str, dict],
    competition_hint: str = "",
) -> Optional[dict]:
    """Fuzzy-match a bet261.mg team name against our ESPN stats index with country/league validation."""
    if not team_name or not stats_index:
        return None
    norm = normalize_name(team_name)
    comp_norm = normalize_name(competition_hint)

    def _region_ok(stat: dict) -> bool:
        regions = stat.get("_regions")
        if not regions or not comp_norm:
            return True
        if "international" in regions or "europe" in regions or "afrique" in regions:
            return True
        return any(r in comp_norm for r in regions)

    if norm in stats_index and _region_ok(stats_index[norm]):
        return stats_index[norm]

    q_tokens = name_tokens(team_name)
    if not q_tokens:
        return None

    best_score = 0.0
    best_stat = None
    for key, stat in stats_index.items():
        if not _region_ok(stat):
            continue
        if len(norm) >= 5 and (norm in key or key in norm):
            score = min(len(norm), len(key)) / max(len(norm), len(key)) + 0.35
        else:
            k_tokens = stat.get("_tokens") or name_tokens(key)
            if not k_tokens:
                continue
            inter = q_tokens & k_tokens
            if not inter:
                continue
            score = len(inter) / max(len(q_tokens), len(k_tokens))
            longest = max(inter, key=len)
            if len(longest) >= 5:
                score += 0.20

        if score > best_score:
            best_score = score
            best_stat = stat

    return best_stat if best_score >= 0.65 else None


def parse_form_string(form_str: str) -> float:
    """Convert ESPN form string like 'WWLDW' into a 0..1 form score."""
    if not form_str:
        return 0.50
    chars = [c for c in form_str.upper() if c in ("W", "D", "L")]
    if not chars:
        return 0.50
    # Weight recent games slightly higher
    total_w = 0.0
    score = 0.0
    for idx, ch in enumerate(chars[-8:]):
        w = 1.0 + idx * 0.15
        pts = 1.0 if ch == "W" else (0.45 if ch == "D" else 0.0)
        score += pts * w
        total_w += w
    return round(score / total_w, 3) if total_w > 0 else 0.50


# ---------------------------------------------------------------------------
# Pipeline B: ESPN Public Statistical Enrichment
# ---------------------------------------------------------------------------

def fetch_espn_stats(session: requests.Session) -> Tuple[Dict[str, dict], Dict[str, dict], Dict[str, dict]]:
    """
    Collect live standings, goals/points averages, and ESPN consensus odds.
    Returns:
      - soccer_stats: {normalized_team_name: stats_dict}
      - multi_stats:  {normalized_team_name: stats_dict}
      - espn_odds:    {match_key: {home_prob, away_prob, draw_prob, total_line, source}}
    """
    soccer_stats: Dict[str, dict] = {}
    multi_stats: Dict[str, dict] = {}
    espn_odds: Dict[str, dict] = {}

    # 1. Soccer standings & scoreboards
    for league, regions in ESPN_SOCCER_LEAGUES:
        try:
            url = f"https://site.api.espn.com/apis/v2/sports/soccer/{league}/standings"
            r = session.get(url, headers=ESPN_HEADERS, timeout=7)
            if r.status_code == 200:
                data = r.json()
                groups = data.get("children", [])
                for grp in groups:
                    entries = grp.get("standings", {}).get("entries", [])
                    for entry in entries:
                        team = entry.get("team", {})
                        tname = team.get("displayName") or team.get("name") or ""
                        short_name = team.get("shortDisplayName") or ""
                        st_map = {s.get("name"): s.get("value", 0) for s in entry.get("stats", [])}
                        gp = max(1, int(st_map.get("gamesPlayed", 0) or 1))
                        wins = int(st_map.get("wins", 0) or 0)
                        draws = int(st_map.get("ties", 0) or 0)
                        losses = int(st_map.get("losses", 0) or 0)
                        gf = float(st_map.get("pointsFor", 0) or 0)
                        ga = float(st_map.get("pointsAgainst", 0) or 0)
                        rank = int(st_map.get("rank", 10) or 10)
                        pts = int(st_map.get("points", 0) or 0)
                        win_pct = (wins + 0.5 * draws) / gp
                        record_obj = {
                            "name": tname,
                            "league": league,
                            "gp": gp,
                            "wins": wins,
                            "draws": draws,
                            "losses": losses,
                            "gf_pg": round(gf / gp, 2),
                            "ga_pg": round(ga / gp, 2),
                            "diff_pg": round((gf - ga) / gp, 2),
                            "win_pct": round(win_pct, 3),
                            "rank": rank,
                            "points": pts,
                            "form_rating": round(min(0.95, max(0.10, win_pct)), 3),
                            "form_str": f"{wins}V-{draws}N-{losses}D",
                            "_tokens": name_tokens(tname),
                            "_regions": regions,
                        }
                        for alias in {tname, short_name, team.get("name", "")}:
                            nk = normalize_name(alias)
                            if nk:
                                soccer_stats[nk] = record_obj
        except Exception:
            continue

        # Also check scoreboard for recent form string & ESPN market odds
        try:
            sb_url = f"https://site.api.espn.com/apis/site/v2/sports/soccer/{league}/scoreboard"
            r = session.get(sb_url, headers=ESPN_HEADERS, timeout=6)
            if r.status_code == 200:
                sb = r.json()
                for ev in sb.get("events", []):
                    comp = (ev.get("competitions") or [{}])[0]
                    competitors = comp.get("competitors", [])
                    home_c = next((c for c in competitors if c.get("homeAway") == "home"), None)
                    away_c = next((c for c in competitors if c.get("homeAway") == "away"), None)
                    if not home_c or not away_c:
                        continue
                    for c in (home_c, away_c):
                        tn = normalize_name(c.get("team", {}).get("displayName", ""))
                        form_s = c.get("form", "")
                        if tn and tn in soccer_stats and form_s:
                            soccer_stats[tn]["form_rating"] = parse_form_string(form_s)
                            soccer_stats[tn]["form_str"] = form_s
                    _extract_espn_odds(comp, home_c, away_c, espn_odds)
        except Exception:
            continue

    # 2. Basketball, Hockey, American Football standings & scoreboards
    for sport_slug, league_slug, _sport_fr, regions in ESPN_OTHER_LEAGUES:
        try:
            url = f"https://site.api.espn.com/apis/v2/sports/{sport_slug}/{league_slug}/standings"
            r = session.get(url, headers=ESPN_HEADERS, timeout=7)
            if r.status_code == 200:
                data = r.json()
                groups = data.get("children", [])
                for grp in groups:
                    entries = grp.get("standings", {}).get("entries", [])
                    if not entries and grp.get("children"):
                        for sub in grp.get("children", []):
                            entries.extend(sub.get("standings", {}).get("entries", []))
                    for entry in entries:
                        team = entry.get("team", {})
                        tname = team.get("displayName") or team.get("name") or ""
                        short_name = team.get("shortDisplayName") or ""
                        st_map = {s.get("name"): s.get("value", 0) for s in entry.get("stats", [])}
                        wins = int(st_map.get("wins", 0) or 0)
                        losses = int(st_map.get("losses", 0) or 0)
                        gp = max(1, wins + losses)
                        win_pct = float(st_map.get("winPercent", wins / gp) or (wins / gp))
                        pf = float(st_map.get("avgPointsFor", 0) or 0)
                        pa = float(st_map.get("avgPointsAgainst", 0) or 0)
                        diff = float(st_map.get("differential", pf - pa) or (pf - pa))
                        if abs(diff) > 40 and gp > 0:
                            diff = diff / gp
                        streak = float(st_map.get("streak", 0) or 0)
                        form_r = min(0.95, max(0.08, 0.5 + streak * 0.06))
                        rec = {
                            "name": tname,
                            "league": league_slug.upper(),
                            "gp": gp,
                            "wins": wins,
                            "losses": losses,
                            "pf_pg": round(pf, 1),
                            "pa_pg": round(pa, 1),
                            "diff_pg": round(diff, 2),
                            "win_pct": round(win_pct, 3),
                            "form_rating": round(form_r, 3),
                            "form_str": f"{wins}V-{losses}D",
                            "_tokens": name_tokens(tname),
                            "_regions": regions,
                        }
                        for alias in {tname, short_name, team.get("name", "")}:
                            nk = normalize_name(alias)
                            if nk:
                                multi_stats[nk] = rec
        except Exception:
            continue

        try:
            sb_url = f"https://site.api.espn.com/apis/site/v2/sports/{sport_slug}/{league_slug}/scoreboard"
            r = session.get(sb_url, headers=ESPN_HEADERS, timeout=6)
            if r.status_code == 200:
                sb = r.json()
                for ev in sb.get("events", []):
                    comp = (ev.get("competitions") or [{}])[0]
                    competitors = comp.get("competitors", [])
                    home_c = next((c for c in competitors if c.get("homeAway") == "home"), None)
                    away_c = next((c for c in competitors if c.get("homeAway") == "away"), None)
                    if home_c and away_c:
                        _extract_espn_odds(comp, home_c, away_c, espn_odds)
        except Exception:
            continue

    return soccer_stats, multi_stats, espn_odds


def _american_to_decimal(ml: Any) -> Optional[float]:
    try:
        v = float(ml)
        if v == 0:
            return None
        if v > 0:
            return 1.0 + v / 100.0
        return 1.0 + 100.0 / abs(v)
    except Exception:
        return None


def _extract_espn_odds(comp: dict, home_c: dict, away_c: dict, espn_odds: Dict[str, dict]) -> None:
    odds_arr = comp.get("odds") or []
    if not odds_arr:
        return
    o0 = odds_arr[0]
    h_name = normalize_name(home_c.get("team", {}).get("displayName", ""))
    a_name = normalize_name(away_c.get("team", {}).get("displayName", ""))
    if not h_name or not a_name:
        return
    h_ml = _american_to_decimal((o0.get("homeTeamOdds") or {}).get("moneyLine"))
    a_ml = _american_to_decimal((o0.get("awayTeamOdds") or {}).get("moneyLine"))
    d_ml = _american_to_decimal((o0.get("drawOdds") or {}).get("moneyLine"))
    if h_ml and a_ml:
        if d_ml:
            probs = devig_power([h_ml, d_ml, a_ml])
            espn_odds[f"{h_name}__{a_name}"] = {
                "home_prob": probs[0],
                "draw_prob": probs[1],
                "away_prob": probs[2],
                "over_under": o0.get("overUnder"),
                "provider": (o0.get("provider") or {}).get("name", "Consensus"),
            }
        else:
            probs = devig_power([h_ml, a_ml])
            espn_odds[f"{h_name}__{a_name}"] = {
                "home_prob": probs[0],
                "away_prob": probs[1],
                "over_under": o0.get("overUnder"),
                "provider": (o0.get("provider") or {}).get("name", "Consensus"),
            }


# ---------------------------------------------------------------------------
# Pipeline A: Bet261.mg Live API Extractor (+ ESPN Fallback)
# ---------------------------------------------------------------------------

def resolve_bet261_api_base(session: requests.Session) -> str:
    try:
        r = session.get(BET261_CONFIG_URL, headers=BET261_HEADERS, timeout=8)
        if r.status_code == 200:
            cfg = r.json()
            base = cfg.get("apiEventsBaseUrl")
            if base and base.startswith("http"):
                return base if base.endswith("/") else base + "/"
    except Exception:
        pass
    return DEFAULT_BET261_EVENTS_API


def fetch_bet261_events(session: requests.Session) -> Tuple[List[dict], str]:
    """
    Fetch upcoming real sports events and full bet types directly from bet261.mg API.
    Returns (events_list, source_label).
    """
    api_base = resolve_bet261_api_base(session)
    now_utc = datetime.now(timezone.utc)
    horizon_utc = now_utc + timedelta(hours=72)

    seen_ids = set()
    collected: List[dict] = []

    # 1. Discover active entrypoints
    try:
        ep_resp = session.get(
            f"{api_base}eventcategories/entrypoints?l=fr",
            headers=BET261_HEADERS,
            timeout=10,
        )
        ep_resp.raise_for_status()
        entrypoints = ep_resp.json()
    except Exception as exc:
        print(f"[WARN] Bet261 entrypoints unreachable ({exc}), switching to ESPN fallback.")
        return fetch_espn_fallback_events(session), "fallback_espn"

    available_ids = {
        ep["id"]: ep
        for ep in entrypoints
        if isinstance(ep, dict) and ep.get("id") and ep.get("eventsCount", 0) > 0
    }

    # 2. Fetch popular flagship events first (higher league quality)
    for sid in (101, 102, 103, 111):
        if sid not in available_ids:
            continue
        try:
            url = f"{api_base}events/sports/popular?take=30&entryPointId={sid}&l=fr"
            r = session.get(url, headers=BET261_HEADERS, timeout=10)
            if r.status_code == 200:
                evs = r.json()
                if isinstance(evs, list):
                    for ev in evs:
                        _maybe_add_bet261_event(ev, sid, now_utc, horizon_utc, seen_ids, collected, is_popular=True)
        except Exception:
            pass

    # 3. Fetch full events with all bet types (fetchEventBetTypesMode=2) per target sport
    for sid, meta in TARGET_SPORTS.items():
        if sid not in available_ids:
            continue
        limit = meta["limit"]
        try:
            url = (
                f"{api_base}events/sports?offset=0&length={limit}"
                f"&fetchEventBetTypesMode=2&entryPointId={sid}&l=fr"
            )
            r = session.get(url, headers=BET261_HEADERS, timeout=12)
            if r.status_code == 200:
                evs = r.json()
                if isinstance(evs, list):
                    for ev in evs:
                        _maybe_add_bet261_event(ev, sid, now_utc, horizon_utc, seen_ids, collected, is_popular=False)
        except Exception as exc:
            print(f"[WARN] Sport {sid} ({meta['name']}) fetch error: {exc}")

    # Enrich popular events that didn't have full betTypes by merging if duplicate ID existed
    if not collected:
        print("[WARN] 0 upcoming events from Bet261 API, using ESPN fallback.")
        return fetch_espn_fallback_events(session), "fallback_espn"

    print(f"[INFO] Collected {len(collected)} upcoming real matches from bet261.mg.")
    return collected, "live_bet261"


def _maybe_add_bet261_event(
    ev: dict,
    sport_id: int,
    now_utc: datetime,
    horizon_utc: datetime,
    seen_ids: set,
    collected: List[dict],
    is_popular: bool,
) -> None:
    if not isinstance(ev, dict):
        return
    if ev.get("isVirtual"):
        return
    ev_id = ev.get("id")
    if not ev_id:
        return

    home = (ev.get("homeTeamName") or "").strip()
    away = (ev.get("awayTeamName") or "").strip()
    if not home or not away:
        return

    start_raw = ev.get("expectedStart")
    if not start_raw:
        return
    try:
        start_dt = datetime.fromisoformat(start_raw.replace("Z", "+00:00"))
    except Exception:
        return

    # Keep matches starting from -10 mins (about to kick off) up to +72h
    if start_dt < (now_utc - timedelta(minutes=10)) or start_dt > horizon_utc:
        return

    bet_types = ev.get("eventBetTypes") or []
    if not bet_types:
        return

    # If already seen from popular call, replace if new payload has more bet types
    if ev_id in seen_ids:
        for existing in collected:
            if existing["id"] == ev_id:
                if len(bet_types) > len(existing["eventBetTypes"]):
                    existing["eventBetTypes"] = bet_types
                if is_popular:
                    existing["is_popular"] = True
                return
        return

    seen_ids.add(ev_id)
    sport_meta = TARGET_SPORTS.get(sport_id, {"name": "Sport", "icon": "🏆"})
    cats = ev.get("categories") or []
    league = cats[0] if len(cats) >= 1 else sport_meta["name"]
    country = cats[1] if len(cats) >= 2 else "International"

    collected.append({
        "id": ev_id,
        "sport_id": sport_id,
        "sport": sport_meta["name"],
        "sport_icon": sport_meta["icon"],
        "home": home,
        "away": away,
        "league": league,
        "country": country,
        "competition": f"{country} — {league}" if country and country != league else league,
        "start_utc": start_dt,
        "eventBetTypes": bet_types,
        "is_popular": is_popular,
        "bet261_url": f"https://bet261.mg/sports/event/{ev_id}",
    })


def fetch_espn_fallback_events(session: requests.Session) -> List[dict]:
    """Fallback extractor using ESPN Public Scoreboard + Odds when bet261.mg is blocked."""
    events: List[dict] = []
    now_utc = datetime.now(timezone.utc)
    sources = [("soccer", lg, 101, "Football", "⚽") for lg, _ in ESPN_SOCCER_LEAGUES[:8]] + [
        ("basketball", "nba", 102, "Basketball", "🏀"),
        ("hockey", "nhl", 111, "Hockey sur glace", "🏒"),
        ("football", "nfl", 105, "Football américain", "🏈"),
    ]
    for sport_slug, lg, sid, sname, icon in sources:
        try:
            url = f"https://site.api.espn.com/apis/site/v2/sports/{sport_slug}/{lg}/scoreboard"
            r = session.get(url, headers=ESPN_HEADERS, timeout=7)
            if r.status_code != 200:
                continue
            sb = r.json()
            lg_name = (sb.get("leagues") or [{}])[0].get("name", lg.upper())
            for ev in sb.get("events", []):
                comp = (ev.get("competitions") or [{}])[0]
                if comp.get("status", {}).get("type", {}).get("completed"):
                    continue
                competitors = comp.get("competitors", [])
                h_c = next((c for c in competitors if c.get("homeAway") == "home"), None)
                a_c = next((c for c in competitors if c.get("homeAway") == "away"), None)
                if not h_c or not a_c:
                    continue
                start_dt = datetime.fromisoformat(ev["date"].replace("Z", "+00:00"))
                if start_dt < now_utc - timedelta(minutes=10):
                    continue
                odds_arr = comp.get("odds") or []
                bt_items = []
                if odds_arr:
                    o0 = odds_arr[0]
                    h_d = _american_to_decimal((o0.get("homeTeamOdds") or {}).get("moneyLine"))
                    a_d = _american_to_decimal((o0.get("awayTeamOdds") or {}).get("moneyLine"))
                    d_d = _american_to_decimal((o0.get("drawOdds") or {}).get("moneyLine"))
                    if h_d and a_d:
                        bt_items.append({"shortName": "1", "odds": round(h_d, 2), "active": True, "bettingAllowed": True})
                        if d_d:
                            bt_items.append({"shortName": "X", "odds": round(d_d, 2), "active": True, "bettingAllowed": True})
                        bt_items.append({"shortName": "2", "odds": round(a_d, 2), "active": True, "bettingAllowed": True})
                if not bt_items:
                    continue
                events.append({
                    "id": f"espn_{ev['id']}",
                    "sport_id": sid,
                    "sport": sname,
                    "sport_icon": icon,
                    "home": h_c["team"]["displayName"],
                    "away": a_c["team"]["displayName"],
                    "league": lg_name,
                    "country": "International",
                    "competition": lg_name,
                    "start_utc": start_dt,
                    "eventBetTypes": [{"name": "Résultat du match", "eventBetTypeItems": bt_items}],
                    "is_popular": True,
                    "bet261_url": f"https://bet261.mg/sports/{sid}",
                })
        except Exception:
            continue
    return events


# ---------------------------------------------------------------------------
# Quantitative Evaluation Engine (Per Event -> Ranked Value Picks)
# ---------------------------------------------------------------------------

def _get_active_items(bt: dict) -> List[dict]:
    items = []
    for it in bt.get("eventBetTypeItems") or []:
        odds = it.get("odds")
        if it.get("active", True) and it.get("bettingAllowed", True) and odds and 1.15 <= float(odds) <= 12.0:
            items.append(it)
    return items


def _find_bet_type(bet_types: List[dict], keywords: Tuple[str, ...]) -> Optional[dict]:
    for bt in bet_types:
        name = (bt.get("name") or "").lower()
        if any(kw in name for kw in keywords):
            return bt
    return None


def analyze_football_event(
    ev: dict,
    soccer_stats: Dict[str, dict],
    espn_odds: Dict[str, dict],
) -> List[dict]:
    """Run Bivariate Poisson + Dixon-Coles + ESPN Stats & Cross-Market Quant analysis."""
    bet_types = ev["eventBetTypes"]
    bt_1x2 = _find_bet_type(bet_types, ("résultat du match", "1x2"))
    if not bt_1x2:
        return []

    items_1x2 = {str(it.get("shortName")).strip(): float(it["odds"]) for it in _get_active_items(bt_1x2)}
    if not all(k in items_1x2 for k in ("1", "X", "2")):
        return []

    o1, ox, o2 = items_1x2["1"], items_1x2["X"], items_1x2["2"]
    margin_1x2 = overround_margin([o1, ox, o2])
    p1_mkt, px_mkt, p2_mkt = devig_power([o1, ox, o2])

    # Extract optional Over 2.5 market prior
    p_o25_mkt = None
    ou_markets: Dict[str, Dict[str, float]] = {}
    for bt in bet_types:
        bname = (bt.get("name") or "").lower()
        if "nombre de buts" in bname or "plus/moins" in bname or "total" in bname:
            # Skip team-specific or half-time totals
            if any(x in bname for x in ("mi-temps", "équipe", "domicile", "extérieur", "corner", "carton")):
                continue
            for it in _get_active_items(bt):
                sn = str(it.get("shortName") or "").strip()
                m = re.match(r"^([<>])\s*([0-9]+(?:\.[0-9]+)?)$", sn)
                if m:
                    sign, line = m.group(1), m.group(2)
                    ou_markets.setdefault(line, {})[sign] = float(it["odds"])

    if "2.5" in ou_markets and ">" in ou_markets["2.5"] and "<" in ou_markets["2.5"]:
        po, _pu = devig_power([ou_markets["2.5"][">"], ou_markets["2.5"]["<"]])
        p_o25_mkt = po

    # 1. Infer baseline expected goals from bet261 market prior
    prior_h, prior_a = infer_lambdas_from_market(p1_mkt, px_mkt, p2_mkt, p_o25_mkt)

    # 2. Cross-match with live ESPN standings & form (with strict country/league gate)
    h_stat = match_team_stats(ev["home"], soccer_stats, ev["competition"])
    a_stat = match_team_stats(ev["away"], soccer_stats, ev["competition"])
    stats_matched = bool(h_stat and a_stat)

    lam_h, lam_a, stats_weight = blend_football_lambdas(prior_h, prior_a, h_stat, a_stat)

    # 3. Check ESPN consensus sharp odds if matched
    espn_key = f"{normalize_name(ev['home'])}__{normalize_name(ev['away'])}"
    consensus = espn_odds.get(espn_key)

    # 4. Run full Bivariate Poisson + Dixon-Coles matrix
    pois = compute_poisson_model(lam_h, lam_a, rho=-0.08)

    # Blend 1X2 probabilities with ESPN sharp consensus if available
    p1_true, px_true, p2_true = pois.prob_1, pois.prob_x, pois.prob_2
    if consensus and "draw_prob" in consensus:
        p1_true = 0.65 * p1_true + 0.35 * consensus["home_prob"]
        px_true = 0.65 * px_true + 0.35 * consensus["draw_prob"]
        p2_true = 0.65 * p2_true + 0.35 * consensus["away_prob"]
        s = p1_true + px_true + p2_true
        p1_true, px_true, p2_true = p1_true / s, px_true / s, p2_true / s

    # Candidate markets to test for +EV on bet261.mg
    candidates: List[Tuple[str, str, float, float, float, str]] = []

    # A. 1X2 (Résultat du match)
    candidates.append((
        "Résultat du match", f"1 ({ev['home']})", o1, p1_true, margin_1x2,
        f"Modèle Poisson Dixon-Coles (λ={pois.lam_home} vs {pois.lam_away})",
    ))
    candidates.append((
        "Résultat du match", "X (Match nul)", ox, px_true, margin_1x2,
        f"Correction Dixon-Coles petits scores (λ total={round(pois.lam_home + pois.lam_away, 2)})",
    ))
    candidates.append((
        "Résultat du match", f"2 ({ev['away']})", o2, p2_true, margin_1x2,
        f"Modèle Poisson Dixon-Coles (λ={pois.lam_home} vs {pois.lam_away})",
    ))

    # B. Double Chance
    bt_dc = _find_bet_type(bet_types, ("double chance",))
    if bt_dc:
        dc_items = {str(it.get("shortName")).strip().upper(): float(it["odds"]) for it in _get_active_items(bt_dc)}
        dc_margin = overround_margin(list(dc_items.values()))
        dc_map = {"1X": p1_true + px_true, "12": p1_true + p2_true, "X2": px_true + p2_true}
        for sel, prob in dc_map.items():
            if sel in dc_items:
                candidates.append((
                    "Double chance", sel, dc_items[sel], prob, dc_margin,
                    f"Convergence 1X2 Poisson (P({sel})={prob*100:.1f}%)",
                ))

    # C. BTTS (Les deux équipes marquent)
    bt_btts = _find_bet_type(bet_types, ("les deux équipes marquent", "btts"))
    if bt_btts:
        btts_items = {str(it.get("shortName")).strip().lower(): float(it["odds"]) for it in _get_active_items(bt_btts)}
        btts_margin = overround_margin(list(btts_items.values()))
        if "oui" in btts_items:
            candidates.append((
                "Les deux équipes marquent", "Oui", btts_items["oui"], pois.prob_btts_yes, btts_margin,
                f"Poisson BTTS : λ dom {pois.lam_home} / λ ext {pois.lam_away}",
            ))
        if "non" in btts_items:
            candidates.append((
                "Les deux équipes marquent", "Non", btts_items["non"], pois.prob_btts_no, btts_margin,
                f"Solidité défensive détectée (P(clean sheet)={pois.prob_btts_no*100:.1f}%)",
            ))

    # D. Over / Under (Nombre de buts)
    for line in ("1.5", "2.5", "3.5"):
        if line in ou_markets and line in pois.over_probs:
            p_over = pois.over_probs[line]
            ou_m = overround_margin(list(ou_markets[line].values()))
            if ">" in ou_markets[line]:
                candidates.append((
                    "Nombre de buts", f"Plus de {line} (> {line})", ou_markets[line][">"], p_over, ou_m,
                    f"Total buts attendus λ={pois.lam_home + pois.lam_away:.2f} (Poisson P(>{line})={p_over*100:.1f}%)",
                ))
            if "<" in ou_markets[line]:
                candidates.append((
                    "Nombre de buts", f"Moins de {line} (< {line})", ou_markets[line]["<"], 1.0 - p_over, ou_m,
                    f"Total buts attendus λ={pois.lam_home + pois.lam_away:.2f} (Poisson P(<{line})={(1-p_over)*100:.1f}%)",
                ))

    return _build_picks_from_candidates(
        ev=ev,
        candidates=candidates,
        model_name="Poisson Dixon-Coles" + (" + Stats ESPN" if stats_matched else " + Calibration Marché"),
        stats_matched=stats_matched,
        h_stat=h_stat,
        a_stat=a_stat,
        extra_metrics={
            "lambda_home": pois.lam_home,
            "lambda_away": pois.lam_away,
            "top_scores": pois.top_scores,
            "bookmaker_margin_pct": round(margin_1x2 * 100, 2),
        },
        max_picks_per_match=2,
    )


def _invert_bo3_set_prob(p_match: float) -> float:
    """Solve p_s^2 * (3 - 2*p_s) = p_match for per-set win probability p_s."""
    lo, hi = 0.02, 0.98
    for _ in range(28):
        mid = 0.5 * (lo + hi)
        val = (mid ** 2) * (3.0 - 2.0 * mid)
        if val < p_match:
            lo = mid
        else:
            hi = mid
    return 0.5 * (lo + hi)


def _invert_bo5_set_prob(p_match: float) -> float:
    """Solve p_s^3 * (10 - 15*p_s + 6*p_s^2) = p_match for per-set win probability p_s."""
    lo, hi = 0.02, 0.98
    for _ in range(28):
        mid = 0.5 * (lo + hi)
        val = (mid ** 3) * (10.0 - 15.0 * mid + 6.0 * (mid ** 2))
        if val < p_match:
            lo = mid
        else:
            hi = mid
    return 0.5 * (lo + hi)


def analyze_multisport_event(
    ev: dict,
    multi_stats: Dict[str, dict],
    espn_odds: Dict[str, dict],
) -> List[dict]:
    """Run Elo / Form-Adjusted Power Rating + Cross-Market Binomial/DNB models for non-football sports."""
    bet_types = ev["eventBetTypes"]
    bt_main = (
        _find_bet_type(bet_types, ("vainqueur (prolongations", "prolongations incluses)", "vainqueur"))
        or _find_bet_type(bet_types, ("résultat du match",))
    )
    if not bt_main:
        return []

    active = _get_active_items(bt_main)
    if len(active) < 2:
        return []

    odds_map = {str(it.get("shortName")).strip(): float(it["odds"]) for it in active}
    if "1" not in odds_map or "2" not in odds_map:
        return []

    has_draw = "X" in odds_map
    o1, o2 = odds_map["1"], odds_map["2"]
    ox = odds_map.get("X")

    odds_list = [o1, ox, o2] if has_draw else [o1, o2]
    margin = overround_margin(odds_list)
    power_probs = devig_power(odds_list)

    if has_draw:
        p1_mkt, px_mkt, p2_mkt = power_probs
    else:
        p1_mkt, p2_mkt = power_probs
        px_mkt = 0.0

    h_stat = match_team_stats(ev["home"], multi_stats, ev["competition"])
    a_stat = match_team_stats(ev["away"], multi_stats, ev["competition"])
    stats_matched = bool(h_stat and a_stat)

    elo_h = compute_elo_from_stats(h_stat) if h_stat else 1500.0
    elo_a = compute_elo_from_stats(a_stat) if a_stat else 1500.0

    if stats_matched:
        h_adv = 60.0 if ev["sport"] == "Basketball" else (42.0 if ev["sport"] == "Hockey sur glace" else 50.0)
        p1_elo = elo_win_probability(elo_h, elo_a, home_advantage=h_adv)
        p2_elo = 1.0 - p1_elo
        if has_draw:
            non_draw = max(0.05, 1.0 - px_mkt)
            p1_elo *= non_draw
            p2_elo *= non_draw
        w_stats = min(0.48, 0.24 + (min(h_stat["gp"], a_stat["gp"]) / 50.0) * 0.24)
        p1_true = w_stats * p1_elo + (1.0 - w_stats) * p1_mkt
        p2_true = w_stats * p2_elo + (1.0 - w_stats) * p2_mkt
        px_true = px_mkt
    else:
        p1_true, p2_true, px_true = p1_mkt, p2_mkt, px_mkt

    espn_key = f"{normalize_name(ev['home'])}__{normalize_name(ev['away'])}"
    consensus = espn_odds.get(espn_key)
    if consensus:
        p1_true = 0.60 * p1_true + 0.40 * consensus["home_prob"]
        p2_true = 0.60 * p2_true + 0.40 * consensus["away_prob"]

    market_label = bt_main.get("name") or "Vainqueur"
    candidates: List[Tuple[str, str, float, float, float, str]] = [
        (
            market_label, f"1 ({ev['home']})", o1, p1_true, margin,
            f"Power Rating Elo ({elo_h:.0f} vs {elo_a:.0f})" if stats_matched else f"Dé-marge Power vs Overround {margin*100:.1f}%",
        ),
        (
            market_label, f"2 ({ev['away']})", o2, p2_true, margin,
            f"Power Rating Elo ({elo_a:.0f} vs {elo_h:.0f})" if stats_matched else f"Dé-marge Power vs Overround {margin*100:.1f}%",
        ),
    ]

    # Cross-market 1: Basketball full-game Totals (strictly excluding team/quarter/half totals)
    if stats_matched and ev["sport"] == "Basketball" and h_stat.get("pf_pg", 0) > 50 and a_stat.get("pf_pg", 0) > 50:
        proj_total = 0.5 * ((h_stat["pf_pg"] + a_stat["pa_pg"]) + (a_stat["pf_pg"] + h_stat["pa_pg"]))
        for bt in bet_types:
            bname = bt.get("name") or ""
            bl = bname.lower()
            if "nombre de points" in bl and not any(
                x in bl for x in (" de ", "équipe", "quart", "mi-temps", normalize_name(ev["home"]), normalize_name(ev["away"]))
            ):
                its = _get_active_items(bt)
                if len(its) == 2:
                    oa, ob = float(its[0]["odds"]), float(its[1]["odds"])
                    m2 = overround_margin([oa, ob])
                    m_line = re.search(r"([0-9]+(?:\.[0-9]+)?)", str(its[0].get("shortName", "")))
                    if m_line and float(m_line.group(1)) >= 140.0 and m2 < 0.09:
                        line_val = float(m_line.group(1))
                        pa, pb = devig_power([oa, ob])
                        delta = proj_total - line_val
                        adj = max(-0.08, min(0.08, delta * 0.011))
                        sn0 = str(its[0].get("shortName", ""))
                        sn1 = str(its[1].get("shortName", ""))
                        if ">" in sn0:
                            candidates.append((bname, sn0, oa, min(0.86, max(0.14, pa + adj)), m2, f"Projection rythme offensif : {proj_total:.1f} pts vs ligne {line_val}"))
                            candidates.append((bname, sn1, ob, min(0.86, max(0.14, pb - adj)), m2, f"Projection rythme offensif : {proj_total:.1f} pts vs ligne {line_val}"))

    # Cross-market 2: Tennis / Table Tennis / Volleyball Binomial Set-Score Model
    if ev["sport"] in ("Tennis", "Tennis de table", "Volleyball") and not has_draw:
        bt_cs = _find_bet_type(bet_types, ("score exact",))
        if bt_cs:
            cs_items = {str(it.get("shortName")).strip(): float(it["odds"]) for it in _get_active_items(bt_cs)}
            cs_margin = overround_margin(list(cs_items.values()))
            if "2:0" in cs_items and "2:1" in cs_items:
                ps = _invert_bo3_set_prob(p1_true)
                q = 1.0 - ps
                cs_probs = {"2:0": ps * ps, "2:1": 2 * ps * ps * q, "0:2": q * q, "1:2": 2 * q * q * ps}
                for score_lbl, pr in cs_probs.items():
                    if score_lbl in cs_items:
                        candidates.append((
                            "Score exact", f"Score {score_lbl}", cs_items[score_lbl], pr, cs_margin,
                            f"Modèle Binomial Sets Bo3 (P(set J1)={ps*100:.1f}%, P({score_lbl})={pr*100:.1f}%)",
                        ))
            elif "3:0" in cs_items and "3:1" in cs_items:
                ps = _invert_bo5_set_prob(p1_true)
                q = 1.0 - ps
                cs_probs = {
                    "3:0": ps ** 3,
                    "3:1": 3 * (ps ** 3) * q,
                    "3:2": 6 * (ps ** 3) * (q ** 2),
                    "0:3": q ** 3,
                    "1:3": 3 * (q ** 3) * ps,
                    "2:3": 6 * (q ** 3) * (ps ** 2),
                }
                for score_lbl, pr in cs_probs.items():
                    if score_lbl in cs_items:
                        candidates.append((
                            "Score exact", f"Score {score_lbl}", cs_items[score_lbl], pr, cs_margin,
                            f"Modèle Binomial Sets Bo5 (P(set J1)={ps*100:.1f}%, P({score_lbl})={pr*100:.1f}%)",
                        ))

    # Cross-market 3: Rugby / Hockey Double Chance & Draw-No-Bet consistency
    if has_draw and ev["sport"] in ("Rugby", "Hockey sur glace"):
        bt_dc = _find_bet_type(bet_types, ("double chance",))
        if bt_dc:
            dc_items = {str(it.get("shortName")).strip().upper(): float(it["odds"]) for it in _get_active_items(bt_dc)}
            dc_m = overround_margin(list(dc_items.values()))
            for sel, pr in (("1X", p1_true + px_true), ("X2", px_true + p2_true)):
                if sel in dc_items:
                    candidates.append((
                        "Double chance", sel, dc_items[sel], pr, dc_m,
                        f"Convergence 1X2 → Double Chance (P({sel})={pr*100:.1f}%)",
                    ))

    return _build_picks_from_candidates(
        ev=ev,
        candidates=candidates,
        model_name="Elo Power Rating + Stats ESPN" if stats_matched else "Modèle Binomial / Cross-Market",
        stats_matched=stats_matched,
        h_stat=h_stat,
        a_stat=a_stat,
        extra_metrics={
            "elo_home": round(elo_h),
            "elo_away": round(elo_a),
            "bookmaker_margin_pct": round(margin * 100, 2),
        },
        max_picks_per_match=1,
    )


def _build_picks_from_candidates(
    ev: dict,
    candidates: List[Tuple[str, str, float, float, float, str]],
    model_name: str,
    stats_matched: bool,
    h_stat: Optional[dict],
    a_stat: Optional[dict],
    extra_metrics: dict,
    max_picks_per_match: int = 2,
) -> List[dict]:
    picks: List[dict] = []
    start_eat = ev["start_utc"].astimezone(EAT_TZ)

    for market_label, selection_label, odds, true_prob, mkt_margin, signal_detail in candidates:
        if odds < 1.20 or odds > 7.50:
            continue
        true_prob = max(0.06, min(0.92, true_prob))

        imp_prob = implied_probability(odds)
        ev_pct = calculate_ev_pct(true_prob, odds)
        fair_odds = round(1.0 / true_prob, 2)

        # Avoid unrealistic outlier noise (> 28% EV usually signals stale line or mismatched youth team)
        if ev_pct > 28.0:
            continue

        # Only keep positive EV bets (or very high-probability safe anchors >= -1.2% EV if stats matched & tight margin)
        if ev_pct < 0.5:
            continue

        # Compute Confidence Score (/100)
        conf = 54
        if stats_matched:
            conf += 16
            min_gp = min(h_stat.get("gp", 5), a_stat.get("gp", 5))
            conf += min(8, int(min_gp / 4))
        if ev.get("is_popular"):
            conf += 5
        if mkt_margin < 0.065:
            conf += 6
        elif mkt_margin > 0.11:
            conf -= 5
        if true_prob >= 0.65:
            conf += 6
        elif true_prob < 0.35:
            conf -= 7
        if ev_pct >= 6.0:
            conf += 5
        confidence = max(45, min(96, conf))

        grade = classify_setup_grade(ev_pct, confidence, odds)
        risk = classify_risk(odds)
        kelly_q = calculate_kelly_fraction(true_prob, odds, multiplier=0.25)
        kelly_h = calculate_kelly_fraction(true_prob, odds, multiplier=0.50)

        # Compose rich French Expert Analysis
        analysis_parts = []
        if stats_matched and h_stat and a_stat:
            if ev["sport"] == "Football":
                analysis_parts.append(
                    f"{ev['home']} ({h_stat['form_str']}, {h_stat['gf_pg']} buts/m pour, {h_stat['ga_pg']} encaissés) "
                    f"affronte {ev['away']} ({a_stat['form_str']}, {a_stat['gf_pg']} buts/m, {a_stat['ga_pg']} encaissés)."
                )
            else:
                analysis_parts.append(
                    f"{ev['home']} ({h_stat['form_str']}, diff {h_stat['diff_pg']:+.1f}/m) "
                    f"face à {ev['away']} ({a_stat['form_str']}, diff {a_stat['diff_pg']:+.1f}/m)."
                )
        else:
            analysis_parts.append(
                f"Analyse quantitative sur le marché « {market_label} » ({ev['competition']})."
            )

        analysis_parts.append(
            f"{signal_detail}. Probabilité réelle estimée à {true_prob*100:.1f}% (cote juste {fair_odds:.2f}) "
            f"contre une cote bet261.mg à {odds:.2f} (prob. implicite {imp_prob*100:.1f}%, marge bookmaker {mkt_margin*100:.1f}%)."
        )
        analysis_parts.append(
            f"Value Bet détectée de +{ev_pct:.1f}% (+EV) — mise Kelly 1/4 optimale : {kelly_q*100:.2f}% du capital."
        )

        pick_id = f"{ev['id']}_{re.sub(r'[^a-z0-9]+', '_', (market_label + '_' + selection_label).lower()).strip('_')}"

        picks.append({
            "id": pick_id,
            "event_id": str(ev["id"]),
            "sport": ev["sport"],
            "sport_id": ev["sport_id"],
            "sport_icon": ev["sport_icon"],
            "competition": ev["competition"],
            "country": ev["country"],
            "league": ev["league"],
            "home_team": ev["home"],
            "away_team": ev["away"],
            "match_label": f"{ev['home']} vs {ev['away']}",
            "start_time_utc": ev["start_utc"].isoformat(),
            "start_time_eat": start_eat.strftime("%d/%m %H:%M"),
            "start_hour_eat": start_eat.strftime("%H:%M"),
            "start_date_eat": start_eat.strftime("%Y-%m-%d"),
            "market": market_label,
            "selection": selection_label,
            "bet261_odds": round(odds, 2),
            "fair_odds": fair_odds,
            "implied_prob_pct": round(imp_prob * 100, 1),
            "true_prob_pct": round(true_prob * 100, 1),
            "bookmaker_margin_pct": round(mkt_margin * 100, 1),
            "ev_pct": round(ev_pct, 2),
            "confidence": confidence,
            "setup_grade": grade,
            "risk_level": risk,
            "kelly_quarter_pct": round(kelly_q * 100, 2),
            "kelly_half_pct": round(kelly_h * 100, 2),
            "model_used": model_name,
            "stats_verified": stats_matched,
            "analysis": " ".join(analysis_parts),
            "metrics": extra_metrics,
            "bet261_url": ev["bet261_url"],
        })

    # Keep only the best distinct market(s) per match
    picks.sort(key=lambda x: (x["ev_pct"] * (1.2 if x["stats_verified"] else 1.0)), reverse=True)
    selected: List[dict] = []
    seen_markets = set()
    for p in picks:
        if p["market"] in seen_markets:
            continue
        seen_markets.add(p["market"])
        selected.append(p)
        if len(selected) >= max_picks_per_match:
            break
    return selected


# ---------------------------------------------------------------------------
# Auto-Combo Ticket Builder (3 Ready-to-Play Tickets for bet261.mg)
# ---------------------------------------------------------------------------

def build_auto_tickets(picks: List[dict]) -> List[dict]:
    """Generate 3 optimized ready-to-play combo tickets with no duplicate matches."""

    def pick_legs(pool: List[dict], count: int) -> List[dict]:
        chosen = []
        used_events = set()
        for p in pool:
            if p["event_id"] in used_events:
                continue
            used_events.add(p["event_id"])
            chosen.append(p)
            if len(chosen) >= count:
                break
        return chosen

    def format_ticket(tid: str, title: str, subtitle: str, risk_tag: str, stake_pct: float, legs: List[dict]) -> Optional[dict]:
        if not legs:
            return None
        total_odds = 1.0
        combined_prob = 1.0
        for lg in legs:
            total_odds *= lg["bet261_odds"]
            combined_prob *= (lg["true_prob_pct"] / 100.0)
        combo_ev = (combined_prob * total_odds - 1.0) * 100.0
        return {
            "id": tid,
            "title": title,
            "subtitle": subtitle,
            "risk_level": risk_tag,
            "recommended_stake_pct": stake_pct,
            "total_odds": round(total_odds, 2),
            "combined_prob_pct": round(combined_prob * 100, 1),
            "combo_ev_pct": round(combo_ev, 1),
            "legs": [
                {
                    "pick_id": lg["id"],
                    "sport_icon": lg["sport_icon"],
                    "match_label": lg["match_label"],
                    "start_time_eat": lg["start_time_eat"],
                    "market": lg["market"],
                    "selection": lg["selection"],
                    "bet261_odds": lg["bet261_odds"],
                    "setup_grade": lg["setup_grade"],
                    "ev_pct": lg["ev_pct"],
                }
                for lg in legs
            ],
        }

    # 1. Ticket Safe A+ (cotes 1.20 - 1.55, haute confiance)
    safe_pool = sorted(
        [p for p in picks if p["risk_level"] == "safe"],
        key=lambda x: (x["confidence"] * 0.6 + x["ev_pct"] * 4.0),
        reverse=True,
    )
    if len(safe_pool) < 3:
        safe_pool = sorted(picks, key=lambda x: x["bet261_odds"])[:6]
    t_safe = format_ticket(
        "ticket_safe",
        "Ticket Safe A+",
        "Sélections à haute probabilité & faible variance — idéal en gestion prudente",
        "safe",
        3.0,
        pick_legs(safe_pool, 3),
    )

    # 2. Ticket Équilibré (cotes 1.56 - 2.20, meilleur ratio +EV / Confiance)
    bal_pool = sorted(
        [p for p in picks if p["risk_level"] == "balanced" and p["setup_grade"] in ("A+", "A", "B+")],
        key=lambda x: (x["ev_pct"] * 1.5 + x["confidence"] * 0.25),
        reverse=True,
    )
    if len(bal_pool) < 3:
        bal_pool = sorted(picks, key=lambda x: x["ev_pct"], reverse=True)
    t_bal = format_ticket(
        "ticket_balanced",
        "Ticket Équilibré Quant",
        "Combiné +EV optimisé sur 3 matchs à fort rendement risque/gain",
        "balanced",
        2.0,
        pick_legs(bal_pool, 3),
    )

    # 3. Ticket Jackpot / Value (grosses cotes > 2.20 ou top +EV)
    val_pool = sorted(
        [p for p in picks if p["risk_level"] == "aggressive" or p["ev_pct"] >= 6.0],
        key=lambda x: (x["ev_pct"] * 2.0 + x["bet261_odds"] * 1.5),
        reverse=True,
    )
    if len(val_pool) < 3:
        val_pool = sorted(picks, key=lambda x: x["bet261_odds"], reverse=True)
    t_jackpot = format_ticket(
        "ticket_jackpot",
        "Ticket Jackpot / Value",
        "Combiné offensif à très forte espérance (+EV) — petite mise conseillée (1%)",
        "aggressive",
        1.0,
        pick_legs(val_pool, 4),
    )

    return [t for t in (t_safe, t_bal, t_jackpot) if t is not None]


# ---------------------------------------------------------------------------
# Main Orchestrator
# ---------------------------------------------------------------------------

def run_pipeline() -> dict:
    t0 = time.time()
    session = requests.Session()

    print("[1/4] Fetching ESPN live standings & team stats...")
    soccer_stats, multi_stats, espn_odds = fetch_espn_stats(session)
    print(
        f"      Loaded {len(soccer_stats)} football team profiles, "
        f"{len(multi_stats)} multi-sport profiles, {len(espn_odds)} consensus odds."
    )

    print("[2/4] Fetching live odds & upcoming matches from bet261.mg...")
    events, source_status = fetch_bet261_events(session)

    print("[3/4] Running Quantitative Models (Poisson Dixon-Coles / Elo / +EV / Kelly)...")
    all_picks: List[dict] = []
    for ev in events:
        if ev["sport"] == "Football":
            ev_picks = analyze_football_event(ev, soccer_stats, espn_odds)
        elif ev["sport"] == "eSports":
            ev_picks = analyze_football_event(ev, {}, {})
        else:
            ev_picks = analyze_multisport_event(ev, multi_stats, espn_odds)
        all_picks.extend(ev_picks)

    # Sort globally: A+ first, then highest EV & verified stats
    grade_order = {"A+": 4, "A": 3, "B+": 2, "B": 1, "C": 0}
    all_picks.sort(
        key=lambda p: (
            grade_order.get(p["setup_grade"], 0),
            1 if p["stats_verified"] else 0,
            p["ev_pct"],
            p["confidence"],
        ),
        reverse=True,
    )

    # Cap to top 65 picks to keep frontend lightning-fast while preserving sport diversity
    final_picks = _select_diverse_top_picks(all_picks, max_total=65)

    print("[4/4] Generating 3 auto-combo tickets & exporting JSON...")
    tickets = build_auto_tickets(final_picks)

    now_eat = datetime.now(EAT_TZ)
    a_plus_count = sum(1 for p in final_picks if p["setup_grade"] == "A+")
    a_count = sum(1 for p in final_picks if p["setup_grade"] == "A")
    best_ev = max((p["ev_pct"] for p in final_picks), default=0.0)
    avg_odds = round(sum(p["bet261_odds"] for p in final_picks) / max(1, len(final_picks)), 2)
    sports_summary: Dict[str, int] = {}
    for p in final_picks:
        sports_summary[p["sport"]] = sports_summary.get(p["sport"], 0) + 1

    payload = {
        "metadata": {
            "platform": "Bet261 Quant Pro",
            "bookmaker": "bet261.mg",
            "source_status": source_status,
            "updated_at_utc": datetime.now(timezone.utc).isoformat(),
            "updated_at_eat": now_eat.strftime("%d/%m/%Y %H:%M EAT"),
            "timezone": "Indian/Antananarivo (UTC+3)",
            "events_scanned": len(events),
            "picks_count": len(final_picks),
            "espn_teams_loaded": len(soccer_stats) + len(multi_stats),
            "execution_seconds": round(time.time() - t0, 2),
        },
        "kpis": {
            "a_plus_count": a_plus_count,
            "a_count": a_count,
            "total_picks": len(final_picks),
            "best_ev_pct": round(best_ev, 2),
            "avg_odds": avg_odds,
            "verified_stats_picks": sum(1 for p in final_picks if p["stats_verified"]),
            "sports_breakdown": sports_summary,
        },
        "tickets": tickets,
        "picks": final_picks,
    }

    repo_root = Path(__file__).resolve().parent.parent
    out_paths = [
        repo_root / "data" / "daily_picks.json",
        repo_root / "web" / "data" / "daily_picks.json",
    ]
    for out_path in out_paths:
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"      Wrote {out_path} ({len(final_picks)} picks, {a_plus_count} A+)")

    return payload


def _select_diverse_top_picks(picks: List[dict], max_total: int = 65) -> List[dict]:
    """Keep top picks while ensuring representation across all available sports."""
    if len(picks) <= max_total:
        return picks

    # Guarantee up to 6 top picks per non-football sport so multi-sport filters are always rich
    selected: List[dict] = []
    selected_ids = set()
    by_sport: Dict[str, List[dict]] = {}
    for p in picks:
        by_sport.setdefault(p["sport"], []).append(p)

    for sport, items in by_sport.items():
        quota = 25 if sport == "Football" else 7
        for item in items[:quota]:
            if item["id"] not in selected_ids:
                selected.append(item)
                selected_ids.add(item["id"])

    for p in picks:
        if len(selected) >= max_total:
            break
        if p["id"] not in selected_ids:
            selected.append(p)
            selected_ids.add(p["id"])

    grade_order = {"A+": 4, "A": 3, "B+": 2, "B": 1, "C": 0}
    selected.sort(
        key=lambda p: (grade_order.get(p["setup_grade"], 0), p["ev_pct"], p["confidence"]),
        reverse=True,
    )
    return selected[:max_total]


if __name__ == "__main__":
    run_pipeline()

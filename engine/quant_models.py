"""
Bet261 Quant Pro — Quantitative Sports Betting Models
Implements:
  - Bookmaker Overround & Power/Multiplicative Devigging
  - Bivariate Poisson with Dixon-Coles low-score correlation (Football)
  - Elo / Form-Adjusted Power Rating (Basketball, Tennis, Hockey, Volleyball, Rugby, eSports, etc.)
  - +EV (Value Bet) detection, Fair Odds, Setup Grading (A+, A, B+, B/C), Risk Classification
  - Fractional Kelly Criterion stake sizing
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple


# ---------------------------------------------------------------------------
# Devigging & Market Implied Probabilities
# ---------------------------------------------------------------------------

def implied_probability(odds: float) -> float:
    """Raw implied probability (0..1) from decimal odds."""
    if odds <= 1.0:
        return 0.99
    return 1.0 / odds


def overround_margin(odds_list: List[float]) -> float:
    """Bookmaker margin (overround) as a decimal, e.g. 0.065 for 6.5%."""
    valid = [o for o in odds_list if o and o > 1.0]
    if not valid:
        return 0.0
    return sum(1.0 / o for o in valid) - 1.0


def devig_power(odds_list: List[float]) -> List[float]:
    """
    Power-method devigging (accounts for favorite-longshot bias much better than
    simple multiplicative devigging). Solves sum((1/o_i)^k) = 1 for k via bisection.
    """
    valid_idx = [i for i, o in enumerate(odds_list) if o and o > 1.0]
    if not valid_idx:
        return [0.0 for _ in odds_list]

    raw = [1.0 / odds_list[i] for i in valid_idx]
    total = sum(raw)
    if total <= 1.0:
        norm = [p / total for p in raw]
    else:
        lo, hi = 1.0, 4.0
        for _ in range(40):
            mid = 0.5 * (lo + hi)
            s = sum(p ** mid for p in raw)
            if s > 1.0:
                lo = mid
            else:
                hi = mid
        k = 0.5 * (lo + hi)
        norm = [p ** k for p in raw]
        s = sum(norm)
        norm = [p / s for p in norm]

    out = [0.0] * len(odds_list)
    for idx, p in zip(valid_idx, norm):
        out[idx] = p
    return out


def devig_multiplicative(odds_list: List[float]) -> List[float]:
    """Standard multiplicative normalization."""
    raw = [1.0 / o if (o and o > 1.0) else 0.0 for o in odds_list]
    s = sum(raw)
    if s <= 0:
        return [0.0 for _ in odds_list]
    return [p / s for p in raw]


# ---------------------------------------------------------------------------
# Football: Bivariate Poisson + Dixon-Coles Correlation
# ---------------------------------------------------------------------------

def poisson_pmf(k: int, lam: float) -> float:
    if lam <= 0.0:
        return 1.0 if k == 0 else 0.0
    return math.exp(-lam) * (lam ** k) / math.factorial(k)


def dixon_coles_tau(x: int, y: int, lam_h: float, lam_a: float, rho: float = -0.08) -> float:
    """Dixon-Coles (1997) adjustment factor for low-scoring football outcomes."""
    if x == 0 and y == 0:
        return max(0.01, 1.0 - lam_h * lam_a * rho)
    if x == 0 and y == 1:
        return max(0.01, 1.0 + lam_h * rho)
    if x == 1 and y == 0:
        return max(0.01, 1.0 + lam_a * rho)
    if x == 1 and y == 1:
        return max(0.01, 1.0 - rho)
    return 1.0


@dataclass
class PoissonResult:
    lam_home: float
    lam_away: float
    prob_1: float
    prob_x: float
    prob_2: float
    prob_1x: float
    prob_12: float
    prob_x2: float
    prob_btts_yes: float
    prob_btts_no: float
    over_probs: Dict[str, float]   # e.g. "0.5", "1.5", "2.5", "3.5", "4.5"
    top_scores: List[Tuple[str, float]]


def compute_poisson_model(
    lam_home: float,
    lam_away: float,
    rho: float = -0.08,
    max_goals: int = 8,
) -> PoissonResult:
    """Compute exact score matrix and derived market probabilities."""
    lam_h = max(0.25, min(4.8, lam_home))
    lam_a = max(0.20, min(4.5, lam_away))

    matrix = [[0.0] * (max_goals + 1) for _ in range(max_goals + 1)]
    total = 0.0
    for i in range(max_goals + 1):
        pi = poisson_pmf(i, lam_h)
        for j in range(max_goals + 1):
            pj = poisson_pmf(j, lam_a)
            p = pi * pj * dixon_coles_tau(i, j, lam_h, lam_a, rho)
            matrix[i][j] = p
            total += p

    # Normalize matrix so probabilities sum to 1.0
    if total > 0:
        for i in range(max_goals + 1):
            for j in range(max_goals + 1):
                matrix[i][j] /= total

    p1 = px = p2 = btts_yes = 0.0
    overs = {t: 0.0 for t in ("0.5", "1.5", "2.5", "3.5", "4.5")}
    score_list: List[Tuple[str, float]] = []

    for i in range(max_goals + 1):
        for j in range(max_goals + 1):
            p = matrix[i][j]
            score_list.append((f"{i}-{j}", p))
            if i > j:
                p1 += p
            elif i == j:
                px += p
            else:
                p2 += p
            if i >= 1 and j >= 1:
                btts_yes += p
            g = i + j
            if g > 0.5:
                overs["0.5"] += p
            if g > 1.5:
                overs["1.5"] += p
            if g > 2.5:
                overs["2.5"] += p
            if g > 3.5:
                overs["3.5"] += p
            if g > 4.5:
                overs["4.5"] += p

    score_list.sort(key=lambda item: item[1], reverse=True)

    return PoissonResult(
        lam_home=round(lam_h, 2),
        lam_away=round(lam_a, 2),
        prob_1=p1,
        prob_x=px,
        prob_2=p2,
        prob_1x=p1 + px,
        prob_12=p1 + p2,
        prob_x2=px + p2,
        prob_btts_yes=btts_yes,
        prob_btts_no=1.0 - btts_yes,
        over_probs=overs,
        top_scores=[(s, round(pr * 100, 1)) for s, pr in score_list[:3]],
    )


def infer_lambdas_from_market(
    p1_mkt: float,
    px_mkt: float,
    p2_mkt: float,
    p_over25_mkt: Optional[float] = None,
) -> Tuple[float, float]:
    """
    Invert market-implied 1X2 (+ optional Over 2.5) into expected goals (lam_h, lam_a)
    via fast grid + coordinate refinement. Used as a Bayesian prior when blending
    with real team statistics.
    """
    # Estimate total goals from Over 2.5 market if available
    if p_over25_mkt is not None and 0.05 < p_over25_mkt < 0.95:
        # Solve P(Goals >= 3 | total_lam) = p_over25_mkt via bisection
        lo, hi = 0.8, 5.5
        for _ in range(25):
            mid = 0.5 * (lo + hi)
            p_u25 = math.exp(-mid) * (1.0 + mid + 0.5 * mid * mid)
            if (1.0 - p_u25) < p_over25_mkt:
                lo = mid
            else:
                hi = mid
        total_lam = 0.5 * (lo + hi)
    else:
        # Draw probability correlates inversely with total expected goals
        total_lam = max(1.65, min(3.45, 3.35 - 3.1 * max(0.14, min(0.38, px_mkt))))

    # Solve home share of total goals so Poisson(p1 - p2) matches market p1 - p2
    target_diff = p1_mkt - p2_mkt
    lo_s, hi_s = 0.12, 0.88
    for _ in range(22):
        mid_s = 0.5 * (lo_s + hi_s)
        res = compute_poisson_model(total_lam * mid_s, total_lam * (1.0 - mid_s), max_goals=6)
        if (res.prob_1 - res.prob_2) < target_diff:
            lo_s = mid_s
        else:
            hi_s = mid_s
    share = 0.5 * (lo_s + hi_s)
    return total_lam * share, total_lam * (1.0 - share)


def blend_football_lambdas(
    prior_h: float,
    prior_a: float,
    home_stats: Optional[dict] = None,
    away_stats: Optional[dict] = None,
    league_avg_home: float = 1.48,
    league_avg_away: float = 1.18,
) -> Tuple[float, float, float]:
    """
    Blend statistical attack/defense lambdas (from real ESPN standings & form)
    with market-implied lambdas via Bayesian shrinkage.
    Returns (lam_h, lam_a, stats_weight).
    """
    if not home_stats or not away_stats:
        return prior_h, prior_a, 0.0

    h_gp = max(1, home_stats.get("gp", 1))
    a_gp = max(1, away_stats.get("gp", 1))

    # Empirical Bayes shrinkage toward league average for small sample sizes
    k = 6.0
    h_gf = (home_stats.get("gf_pg", league_avg_home) * h_gp + league_avg_home * k) / (h_gp + k)
    h_ga = (home_stats.get("ga_pg", league_avg_away) * h_gp + league_avg_away * k) / (h_gp + k)
    a_gf = (away_stats.get("gf_pg", league_avg_away) * a_gp + league_avg_away * k) / (a_gp + k)
    a_ga = (away_stats.get("ga_pg", league_avg_home) * a_gp + league_avg_home * k) / (a_gp + k)

    # Home advantage & form momentum adjustment
    h_form = home_stats.get("form_rating", 0.5)  # 0..1
    a_form = away_stats.get("form_rating", 0.5)  # 0..1
    form_factor_h = 1.0 + (h_form - 0.5) * 0.22
    form_factor_a = 1.0 + (a_form - 0.5) * 0.22

    # Attack x Defense relative to league baseline
    stat_lam_h = (h_gf / league_avg_home) * (a_ga / league_avg_home) * league_avg_home * 1.07 * form_factor_h
    stat_lam_a = (a_gf / league_avg_away) * (h_ga / league_avg_away) * league_avg_away * 0.94 * form_factor_a

    # Clamp to realistic football ranges
    stat_lam_h = max(0.35, min(3.8, stat_lam_h))
    stat_lam_a = max(0.28, min(3.4, stat_lam_a))

    # Weight grows with sample size (up to 55% stats / 45% market prior to avoid overfitting)
    min_gp = min(h_gp, a_gp)
    weight = min(0.55, 0.22 + (min_gp / 35.0) * 0.33)

    lam_h = weight * stat_lam_h + (1.0 - weight) * prior_h
    lam_a = weight * stat_lam_a + (1.0 - weight) * prior_a
    return lam_h, lam_a, weight


# ---------------------------------------------------------------------------
# Multi-Sport: Elo / Form-Adjusted Power Rating
# ---------------------------------------------------------------------------

def elo_win_probability(rating_a: float, rating_b: float, home_advantage: float = 55.0) -> float:
    """Standard logistic Elo win probability for team A (home/player 1) vs team B."""
    diff = (rating_a + home_advantage) - rating_b
    return 1.0 / (1.0 + 10.0 ** (-diff / 400.0))


def compute_elo_from_stats(stats: dict, base_elo: float = 1500.0) -> float:
    """
    Derive a Form-Adjusted Power Rating (Elo scale) from real season win%,
    point/goal differential, and recent streak.
    """
    win_pct = stats.get("win_pct", 0.5)
    diff_pg = stats.get("diff_pg", 0.0)
    form_rating = stats.get("form_rating", 0.5)
    gp = stats.get("gp", 10)
    shrink = gp / (gp + 8.0)

    # Convert win_pct and differential to Elo offset
    elo_win = (win_pct - 0.5) * 420.0
    elo_diff = max(-180.0, min(180.0, diff_pg * 14.0))
    elo_form = (form_rating - 0.5) * 110.0
    return base_elo + shrink * (0.55 * elo_win + 0.30 * elo_diff + 0.15 * elo_form)


# ---------------------------------------------------------------------------
# Value Bet (+EV), Setup Grading, Risk Tier & Fractional Kelly
# ---------------------------------------------------------------------------

def calculate_ev_pct(true_prob: float, odds: float) -> float:
    """Expected Value percentage: ((p * odds) - 1) * 100."""
    return (true_prob * odds - 1.0) * 100.0


def calculate_kelly_fraction(true_prob: float, odds: float, multiplier: float = 0.25, max_cap: float = 0.08) -> float:
    """
    Fractional Kelly Criterion:
      f* = multiplier * ((b*p - q) / b), where b = odds - 1, q = 1 - p
    Capped at max_cap (default 8% of bankroll) for responsible bankroll management.
    """
    if odds <= 1.01 or true_prob <= 0.0:
        return 0.0
    b = odds - 1.0
    q = 1.0 - true_prob
    raw_kelly = (b * true_prob - q) / b
    if raw_kelly <= 0.0:
        return 0.0
    return round(min(max_cap, raw_kelly * multiplier), 4)


def classify_risk(odds: float) -> str:
    """
    Strict Risk Classification per user spec:
      - safe:       1.20 - 1.55
      - balanced:   1.56 - 2.20
      - aggressive: > 2.20
    """
    if odds <= 1.55:
        return "safe"
    if odds <= 2.20:
        return "balanced"
    return "aggressive"


def classify_setup_grade(ev_pct: float, confidence: int, odds: float) -> str:
    """
    Strict Quant Setup Grading per user spec:
      - A+: Value (+EV) > 8%, strong convergence (confidence >= 74)
      - A:  Value (+EV) 4% - 8% (or >8% with moderate confidence)
      - B+: Value (+EV) 2% - 4%
      - B:  Speculative / high-odds value or positive edge < 2%
    """
    if ev_pct > 8.0 and confidence >= 74:
        return "A+"
    if ev_pct >= 4.0:
        return "A"
    if ev_pct >= 2.0:
        return "B+"
    if odds > 2.20 and ev_pct > 0.0:
        return "B"
    return "C"

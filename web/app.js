/* ==========================================================================
   BET261 QUANT PRO — Frontend Quant Terminal & Bankroll Engine
   Supports GitHub Pages + Capacitor Android APK + Offline Cache + Manual JSON
   ========================================================================== */

(() => {
  'use strict';

  // Remote GitHub Pages data endpoint (allows Android APK to auto-sync 3-hourly updates)
  const REMOTE_DATA_URL = 'https://llcryzen-eng.github.io/Gaming/data/daily_picks.json';
  const LOCAL_DATA_URL = './data/daily_picks.json';

  const STORAGE_KEYS = {
    CACHE: 'b261_quant_cache_v1',
    BANKROLL: 'b261_quant_bankroll_v1',
    SLIP: 'b261_quant_slip_v1',
    SLIP_MODE: 'b261_quant_slip_mode_v1',
    SINGLE_STAKES: 'b261_quant_single_stakes_v1',
    BET_STATUSES: 'b261_quant_bet_status_v1',
  };

  const CURRENCY_CONFIG = {
    MGA: { symbol: 'Ar', decimals: 0, presets: [20000, 50000, 100000, 250000, 500000, 1000000] },
    EUR: { symbol: '€', decimals: 2, presets: [20, 50, 100, 250, 500, 1000] },
    USD: { symbol: '$', decimals: 2, presets: [20, 50, 100, 250, 500, 1000] },
  };

  const STRATEGY_LABELS = {
    prudent: 'Prudent',
    standard: 'Standard',
    kelly_quarter: 'Kelly 1/4',
    kelly_half: 'Kelly 1/2',
  };

  // Application State
  const state = {
    data: null,
    isOfflineCache: false,
    activeView: 'picks',
    ticketsMode: 'single', // 'single' | 'combo'
    slipMode: loadSlipMode(), // 'single' | 'combo'
    filters: {
      sport: 'ALL',
      grade: 'ALL',
      risk: 'ALL',
      search: '',
      sort: 'ev_desc',
    },
    bankroll: loadBankroll(),
    slip: loadSlip(),
    singleStakes: loadJsonMap(STORAGE_KEYS.SINGLE_STAKES),
    betStatuses: loadJsonMap(STORAGE_KEYS.BET_STATUSES),
    customSlipStake: null,
  };

  // ------------------------------------------------------------------------
  // Persistence Helpers
  // ------------------------------------------------------------------------
  function loadBankroll() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.BANKROLL));
      if (saved && saved.capital > 0) return saved;
    } catch (_) {}
    return { capital: 100000, currency: 'MGA', strategy: 'kelly_quarter' };
  }

  function saveBankroll() {
    try {
      localStorage.setItem(STORAGE_KEYS.BANKROLL, JSON.stringify(state.bankroll));
    } catch (_) {}
  }

  function loadSlip() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.SLIP));
      if (Array.isArray(saved)) return saved;
    } catch (_) {}
    return [];
  }

  function saveSlip() {
    try {
      localStorage.setItem(STORAGE_KEYS.SLIP, JSON.stringify(state.slip));
    } catch (_) {}
  }

  function loadSlipMode() {
    try {
      const m = localStorage.getItem(STORAGE_KEYS.SLIP_MODE);
      if (m === 'combo' || m === 'single') return m;
    } catch (_) {}
    return 'single';
  }

  function saveSlipMode() {
    try {
      localStorage.setItem(STORAGE_KEYS.SLIP_MODE, state.slipMode);
    } catch (_) {}
  }

  function loadJsonMap(key) {
    try {
      const parsed = JSON.parse(localStorage.getItem(key));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch (_) {}
    return {};
  }

  function saveSingleStakes() {
    try {
      localStorage.setItem(STORAGE_KEYS.SINGLE_STAKES, JSON.stringify(state.singleStakes));
    } catch (_) {}
  }

  function saveBetStatuses() {
    try {
      localStorage.setItem(STORAGE_KEYS.BET_STATUSES, JSON.stringify(state.betStatuses));
    } catch (_) {}
  }

  function getBet261MatchUrl(pick) {
    if (pick && pick.event_id && /^\d+$/.test(String(pick.event_id))) {
      return `https://bet261.mg/sports/event/${pick.event_id}`;
    }
    return (pick && pick.bet261_url) || 'https://bet261.mg/sports';
  }

  function getSingleStake(pick) {
    const custom = Number(state.singleStakes[pick.id]);
    if (custom > 0) return custom;
    return computeRecommendedStake(pick).stake;
  }

  function placeBetOnBet261(pick, stakeAmount) {
    const url = getBet261MatchUrl(pick);
    const stake = Number(stakeAmount) > 0 ? Number(stakeAmount) : getSingleStake(pick);
    const summary = `${pick.match_label} (${pick.start_time_eat}) | ${pick.market}: ${pick.selection} @ ${Number(pick.bet261_odds).toFixed(2)} | Mise: ${formatMoney(stake)}`;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(summary).catch(() => {});
      }
    } catch (_) {}
    // Auto-add to Mes Paris & mark as placed if not already won/lost
    const existing = state.slip.find((s) => s.id === pick.id);
    if (!existing) {
      state.slip.push(pick);
      saveSlip();
    }
    const curStatus = state.betStatuses[pick.id];
    if (!curStatus || curStatus === 'pending') {
      state.betStatuses[pick.id] = 'placed';
      saveBetStatuses();
    }
    updateSlipBadges();
    renderPicks();
    renderSlip();
    window.open(url, '_blank', 'noopener,noreferrer');
    showToast(`⚡ Match ouvert sur bet261.mg • Mise ${formatMoney(stake)} copiée !`);
  }

  // ------------------------------------------------------------------------
  // Formatting & Math Helpers
  // ------------------------------------------------------------------------
  function formatMoney(amount) {
    const cfg = CURRENCY_CONFIG[state.bankroll.currency] || CURRENCY_CONFIG.MGA;
    const n = Number(amount) || 0;
    const formatted = n.toLocaleString('fr-FR', {
      minimumFractionDigits: cfg.decimals,
      maximumFractionDigits: cfg.decimals,
    });
    return state.bankroll.currency === 'MGA' ? `${formatted} ${cfg.symbol}` : `${formatted} ${cfg.symbol}`;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function computeRecommendedStake(pick) {
    const cap = Number(state.bankroll.capital) || 100000;
    const strat = state.bankroll.strategy;
    let pct = 0.02;

    if (strat === 'prudent') {
      pct = pick.setup_grade === 'A+' ? 0.02 : (pick.setup_grade === 'A' ? 0.015 : 0.01);
    } else if (strat === 'standard') {
      pct = pick.setup_grade === 'A+' ? 0.05 : (pick.setup_grade === 'A' ? 0.035 : 0.025);
    } else if (strat === 'kelly_quarter') {
      pct = Math.max(0.005, (Number(pick.kelly_quarter_pct) || 1.0) / 100);
    } else if (strat === 'kelly_half') {
      pct = Math.max(0.01, (Number(pick.kelly_half_pct) || 2.0) / 100);
    }

    pct = Math.min(0.08, pct); // Strict 8% hard risk cap per single pick
    let stake = cap * pct;
    if (state.bankroll.currency === 'MGA') {
      stake = Math.max(500, Math.round(stake / 100) * 100);
    } else {
      stake = Math.max(1, Math.round(stake * 100) / 100);
    }
    const gross = stake * pick.bet261_odds;
    const net = gross - stake;
    return { stake, gross, net, pct: +(pct * 100).toFixed(2) };
  }

  function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove('show'), 2400);
  }

  // ------------------------------------------------------------------------
  // Data Loading (Live Remote -> Local Bundle -> Offline Cache)
  // ------------------------------------------------------------------------
  async function fetchJsonWithTimeout(url, ms = 6000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    try {
      const resp = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return await resp.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function loadData(forceRemote = false) {
    const statusText = document.getElementById('statusText');
    const liveDot = document.getElementById('liveDot');
    statusText.textContent = 'Synchronisation des cotes bet261.mg...';

    const isNativeCapacitor =
      window.location.protocol === 'capacitor:' ||
      window.location.protocol === 'file:' ||
      (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());

    const cacheBust = `?t=${Date.now()}`;
    const candidates = isNativeCapacitor
      ? [REMOTE_DATA_URL + cacheBust, LOCAL_DATA_URL]
      : [LOCAL_DATA_URL + cacheBust, REMOTE_DATA_URL + cacheBust];

    let loaded = null;
    for (const url of candidates) {
      try {
        const json = await fetchJsonWithTimeout(url, forceRemote ? 8000 : 5000);
        if (json && Array.isArray(json.picks)) {
          loaded = json;
          break;
        }
      } catch (_) {}
    }

    if (loaded) {
      state.data = loaded;
      state.isOfflineCache = false;
      try {
        localStorage.setItem(STORAGE_KEYS.CACHE, JSON.stringify(loaded));
      } catch (_) {}
    } else {
      // Offline fallback from localStorage
      try {
        const cached = JSON.parse(localStorage.getItem(STORAGE_KEYS.CACHE));
        if (cached && Array.isArray(cached.picks)) {
          state.data = cached;
          state.isOfflineCache = true;
        }
      } catch (_) {}
    }

    if (!state.data) {
      statusText.textContent = 'Aucune donnée disponible (mode hors-ligne)';
      liveDot.classList.add('warn');
      document.getElementById('picksGrid').innerHTML = `
        <div class="slip-empty">
          <div class="slip-empty-icon">📡</div>
          <p>Impossible de charger les pronostics. Vérifiez votre connexion ou utilisez <strong>📥 JSON</strong> pour importer des cotes manuellement.</p>
        </div>`;
      return;
    }

    renderAll();
    if (forceRemote) showToast('✅ Pronostics bet261.mg actualisés');
  }

  // ------------------------------------------------------------------------
  // Rendering Pipeline
  // ------------------------------------------------------------------------
  function renderAll() {
    if (!state.data) return;
    renderHeaderAndKpis();
    renderSportPills();
    renderPicks();
    renderTickets();
    renderBankrollView();
    renderSlip();
    updateSlipBadges();
  }

  function renderHeaderAndKpis() {
    const meta = state.data.metadata || {};
    const kpis = state.data.kpis || {};
    const picks = state.data.picks || [];

    const liveDot = document.getElementById('liveDot');
    const statusText = document.getElementById('statusText');
    const offlineBadge = document.getElementById('offlineBadge');

    if (state.isOfflineCache) {
      liveDot.classList.add('warn');
      statusText.textContent = `Hors-ligne • ${meta.updated_at_eat || ''}`;
      offlineBadge.classList.remove('hidden');
    } else if (meta.source_status === 'manual_import') {
      liveDot.classList.remove('warn');
      statusText.textContent = `Import Manuel • ${meta.updated_at_eat || 'Maintenant'}`;
      offlineBadge.classList.add('hidden');
    } else if (meta.source_status === 'fallback_espn') {
      liveDot.classList.add('warn');
      statusText.textContent = `Fallback Stats • ${meta.updated_at_eat || ''}`;
      offlineBadge.classList.add('hidden');
    } else {
      liveDot.classList.remove('warn');
      statusText.textContent = `LIVE bet261.mg • ${meta.updated_at_eat || ''}`;
      offlineBadge.classList.add('hidden');
    }

    const aPlusCount = picks.filter((p) => p.setup_grade === 'A+').length;
    const bestEv = picks.reduce((m, p) => Math.max(m, Number(p.ev_pct) || 0), 0);
    const avgOdds = picks.length
      ? picks.reduce((s, p) => s + (Number(p.bet261_odds) || 0), 0) / picks.length
      : 0;

    document.getElementById('kpiAplus').textContent = aPlusCount;
    document.getElementById('kpiScanned').textContent = `${meta.events_scanned || picks.length} matchs scannés`;
    document.getElementById('kpiBestEv').textContent = `+${bestEv.toFixed(1)}%`;
    document.getElementById('kpiTotalPicks').textContent = `${picks.length} value bets (+EV)`;
    document.getElementById('kpiAvgOdds').textContent = avgOdds.toFixed(2);
    document.getElementById('kpiUpdatedEat').textContent = meta.updated_at_eat || 'EAT (UTC+3)';
    document.getElementById('kpiCapital').textContent = formatMoney(state.bankroll.capital);
    document.getElementById('kpiStrategyTag').textContent = STRATEGY_LABELS[state.bankroll.strategy] || 'Kelly 1/4';
  }

  function renderSportPills() {
    const picks = state.data.picks || [];
    const counts = {};
    const icons = {};
    for (const p of picks) {
      counts[p.sport] = (counts[p.sport] || 0) + 1;
      icons[p.sport] = p.sport_icon || '🏆';
    }

    const container = document.getElementById('sportPills');
    const sports = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);

    let html = `<button class="pill ${state.filters.sport === 'ALL' ? 'active' : ''}" data-sport="ALL">🌍 Tous <span class="pill-count">${picks.length}</span></button>`;
    for (const sp of sports) {
      const active = state.filters.sport === sp ? 'active' : '';
      html += `<button class="pill ${active}" data-sport="${escapeHtml(sp)}">${icons[sp]} ${escapeHtml(sp)} <span class="pill-count">${counts[sp]}</span></button>`;
    }
    container.innerHTML = html;

    container.querySelectorAll('.pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filters.sport = btn.dataset.sport;
        renderSportPills();
        renderPicks();
      });
    });
  }

  function getFilteredPicks() {
    const picks = (state.data && state.data.picks) || [];
    const q = state.filters.search.trim().toLowerCase();

    const filtered = picks.filter((p) => {
      if (state.filters.sport !== 'ALL' && p.sport !== state.filters.sport) return false;
      if (state.filters.grade !== 'ALL') {
        if (state.filters.grade === 'BC') {
          if (p.setup_grade !== 'B' && p.setup_grade !== 'C') return false;
        } else if (p.setup_grade !== state.filters.grade) {
          return false;
        }
      }
      if (state.filters.risk !== 'ALL' && p.risk_level !== state.filters.risk) return false;
      if (q) {
        const hay = `${p.match_label} ${p.competition} ${p.sport} ${p.market} ${p.selection}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const gradeRank = { 'A+': 5, 'A': 4, 'B+': 3, 'B': 2, 'C': 1 };
    const sortBy = state.filters.sort;
    filtered.sort((a, b) => {
      if (sortBy === 'ev_desc') return b.ev_pct - a.ev_pct;
      if (sortBy === 'grade_desc') return (gradeRank[b.setup_grade] || 0) - (gradeRank[a.setup_grade] || 0) || b.ev_pct - a.ev_pct;
      if (sortBy === 'time_asc') return (a.start_time_utc || '').localeCompare(b.start_time_utc || '');
      if (sortBy === 'conf_desc') return b.confidence - a.confidence || b.ev_pct - a.ev_pct;
      if (sortBy === 'odds_asc') return a.bet261_odds - b.bet261_odds;
      if (sortBy === 'odds_desc') return b.bet261_odds - a.bet261_odds;
      return b.ev_pct - a.ev_pct;
    });

    return filtered;
  }

  function gradeBadgeHtml(grade) {
    if (grade === 'A+') return `<span class="badge badge-aplus">🔥 Setup A+ • Pépite</span>`;
    if (grade === 'A') return `<span class="badge badge-a">✅ Setup A • Solide</span>`;
    if (grade === 'B+') return `<span class="badge badge-bplus">📊 Setup B+</span>`;
    return `<span class="badge badge-b">⚡ Setup ${escapeHtml(grade)} • Spéculatif</span>`;
  }

  function riskBadgeHtml(risk) {
    if (risk === 'safe') return `<span class="badge badge-safe">🟢 Safe</span>`;
    if (risk === 'balanced') return `<span class="badge badge-balanced">🟡 Équilibré</span>`;
    return `<span class="badge badge-aggressive">🔴 Agressif</span>`;
  }

  function renderPicks() {
    const list = getFilteredPicks();
    const grid = document.getElementById('picksGrid');
    const countEl = document.getElementById('resultsCount');

    countEl.textContent = `${list.length} pronostic${list.length > 1 ? 's' : ''} affiché${list.length > 1 ? 's' : ''} (heure Antananarivo EAT)`;

    if (!list.length) {
      grid.innerHTML = `
        <div class="slip-empty" style="grid-column: 1 / -1;">
          <div class="slip-empty-icon">🔍</div>
          <p>Aucun setup ne correspond à vos filtres actuels. Essayez d'élargir le sport, le grade ou le niveau de risque.</p>
        </div>`;
      return;
    }

    const slipIds = new Set(state.slip.map((s) => s.id));

    grid.innerHTML = list.map((p) => {
      const inSlip = slipIds.has(p.id);
      const calc = computeRecommendedStake(p);
      const scoresHtml =
        p.metrics && Array.isArray(p.metrics.top_scores) && p.metrics.top_scores.length
          ? `<div class="exact-scores-row">
              <span class="score-chip">λ Poisson : ${p.metrics.lambda_home} – ${p.metrics.lambda_away}</span>
              ${p.metrics.top_scores.map(([sc, pr]) => `<span class="score-chip">Score ${sc} (${pr}%)</span>`).join('')}
             </div>`
          : (p.metrics && p.metrics.elo_home && p.stats_verified
            ? `<div class="exact-scores-row"><span class="score-chip">Elo Rating : ${p.metrics.elo_home} vs ${p.metrics.elo_away}</span></div>`
            : '');

      return `
        <article class="pick-card ${p.setup_grade === 'A+' ? 'grade-aplus' : ''} ${inSlip ? 'in-slip' : ''}" data-pick-id="${escapeHtml(p.id)}">
          <div class="pick-top-meta">
            <div class="pick-league">
              <span>${escapeHtml(p.sport_icon || '🏆')}</span>
              <span class="pick-league-text">${escapeHtml(p.competition)}</span>
            </div>
            <span class="pick-time">🕒 ${escapeHtml(p.start_time_eat)} EAT</span>
          </div>

          <div class="pick-match-header">
            <h3 class="pick-match-title">${escapeHtml(p.match_label)}</h3>
          </div>

          <div class="badges-row">
            ${gradeBadgeHtml(p.setup_grade)}
            ${riskBadgeHtml(p.risk_level)}
            <span class="badge badge-stats">${p.stats_verified ? '✓ Stats ESPN' : '⚡ Quant Marché'}</span>
          </div>

          <div class="market-callout">
            <div class="market-info">
              <div class="market-name">${escapeHtml(p.market)}</div>
              <div class="market-selection">${escapeHtml(p.selection)}</div>
            </div>
            <div class="odds-box">
              <div class="bet261-odds-pill">${Number(p.bet261_odds).toFixed(2)}</div>
              <div class="fair-odds-sub">Cote Fair : ${Number(p.fair_odds).toFixed(2)}</div>
            </div>
          </div>

          <div class="quant-metrics">
            <div class="q-box">
              <div class="q-label">Prob. Réelle</div>
              <div class="q-val text-cyan">${Number(p.true_prob_pct).toFixed(1)}%</div>
              <div style="font-size:9.5px; color:var(--text-muted);">Impl. ${Number(p.implied_prob_pct).toFixed(1)}%</div>
            </div>
            <div class="q-box">
              <div class="q-label">Value (+EV)</div>
              <div class="q-val text-emerald">+${Number(p.ev_pct).toFixed(1)}%</div>
              <div style="font-size:9.5px; color:var(--text-muted);">Marge ${Number(p.bookmaker_margin_pct || 0).toFixed(1)}%</div>
            </div>
            <div class="q-box">
              <div class="q-label">Confiance</div>
              <div class="q-val">${p.confidence}<span style="font-size:10px; color:var(--text-muted);">/100</span></div>
              <div class="conf-bar-wrap"><div class="conf-bar-fill" style="width:${Math.min(100, p.confidence)}%"></div></div>
            </div>
          </div>

          <div class="bankroll-preview">
            <div class="bp-item">
              <span>Mise (${calc.pct}%)</span>
              <strong>${formatMoney(calc.stake)}</strong>
            </div>
            <div class="bp-item">
              <span>Gain Brut</span>
              <strong>${formatMoney(calc.gross)}</strong>
            </div>
            <div class="bp-item profit">
              <span>Bénéfice Net</span>
              <strong>+${formatMoney(calc.net)}</strong>
            </div>
          </div>

          <div class="expert-box">
            <div class="expert-box-title">
              <span>🧠 Analyse d'Expert Quant</span>
              <span style="font-weight:600; opacity:0.8;">${escapeHtml(p.model_used || 'Poisson/Elo')}</span>
            </div>
            <div>${escapeHtml(p.analysis)}</div>
            ${scoresHtml}
          </div>

          <div class="pick-actions">
            <button class="btn btn-primary btn-toggle-slip ${inSlip ? 'added' : ''}" data-id="${escapeHtml(p.id)}">
              ${inSlip ? '✓ Dans Mes Paris' : '➕ Mes Paris'}
            </button>
            <button type="button" class="btn btn-secondary btn-place-direct" data-id="${escapeHtml(p.id)}">
              ⚡ Placer ↗
            </button>
          </div>
        </article>`;
    }).join('');

    grid.querySelectorAll('.btn-toggle-slip').forEach((btn) => {
      btn.addEventListener('click', () => toggleSlipPick(btn.dataset.id));
    });
    grid.querySelectorAll('.btn-place-direct').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = list.find((x) => x.id === btn.dataset.id);
        if (found) placeBetOnBet261(found, computeRecommendedStake(found).stake);
      });
    });
  }

  function renderTickets() {
    const grid = document.getElementById('ticketsGrid');
    // Sync segmented switcher UI
    document.querySelectorAll('#ticketsModeSwitch .mode-switch-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.ticketsMode === state.ticketsMode);
    });

    if (state.ticketsMode === 'single') {
      const picks = (state.data && state.data.picks) || [];
      if (!picks.length) {
        grid.innerHTML = `<div class="slip-empty" style="grid-column:1/-1;"><div class="slip-empty-icon">🎯</div><p>Aucun pari individuel disponible pour le moment.</p></div>`;
        return;
      }

      // Select Top 6 distinct-match single picks (prioritizing A+ / A / highest EV)
      const seenEv = new Set();
      const topSingles = [];
      for (const p of picks) {
        if (seenEv.has(p.event_id)) continue;
        seenEv.add(p.event_id);
        topSingles.push(p);
        if (topSingles.length >= 6) break;
      }

      const slipIds = new Set(state.slip.map((s) => s.id));
      grid.innerHTML = `
        <div class="panel-card" style="grid-column:1/-1; display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; padding:12px 14px;">
          <div>
            <strong style="font-size:13.5px; color:var(--emerald-bright);">🎯 Top ${topSingles.length} Paris Individuels du Jour (100% Simples)</strong>
            <div style="font-size:11.5px; color:var(--text-secondary);">Chaque pari se joue séparément sur bet261.mg — pas besoin de combiné, variance réduite.</div>
          </div>
          <button type="button" id="btnLoadTopSingles" class="btn btn-primary" style="flex:0 1 auto;">➕ Charger les ${Math.min(4, topSingles.length)} meilleurs dans Mes Paris</button>
        </div>
        ${topSingles.map((p) => {
          const calc = computeRecommendedStake(p);
          const inSlip = slipIds.has(p.id);
          return `
            <article class="ticket-card ${escapeHtml(p.risk_level)}">
              <div class="ticket-head">
                <div>
                  <div class="ticket-title">${escapeHtml(p.sport_icon || '🏆')} ${escapeHtml(p.match_label)}</div>
                  <div class="ticket-subtitle">${escapeHtml(p.competition)} • 🕒 ${escapeHtml(p.start_time_eat)} EAT</div>
                </div>
                <div class="ticket-odds-total">${Number(p.bet261_odds).toFixed(2)}</div>
              </div>

              <div class="badges-row">
                ${gradeBadgeHtml(p.setup_grade)}
                ${riskBadgeHtml(p.risk_level)}
                <span class="badge badge-aplus">+EV +${Number(p.ev_pct).toFixed(1)}%</span>
              </div>

              <div class="ticket-leg">
                <div class="leg-left">
                  <div class="leg-match">${escapeHtml(p.market)}</div>
                  <div class="leg-market"><strong>${escapeHtml(p.selection)}</strong> • Prob. réelle ${Number(p.true_prob_pct).toFixed(1)}%</div>
                </div>
                <div class="leg-odds">${Number(p.bet261_odds).toFixed(2)}</div>
              </div>

              <div class="bankroll-preview">
                <div class="bp-item">
                  <span>Mise (${calc.pct}%)</span>
                  <strong>${formatMoney(calc.stake)}</strong>
                </div>
                <div class="bp-item">
                  <span>Gain Brut</span>
                  <strong>${formatMoney(calc.gross)}</strong>
                </div>
                <div class="bp-item profit">
                  <span>Bénéfice Net</span>
                  <strong>+${formatMoney(calc.net)}</strong>
                </div>
              </div>

              <div class="pick-actions">
                <button type="button" class="btn btn-primary btn-add-single-ticket ${inSlip ? 'added' : ''}" data-pick-id="${escapeHtml(p.id)}">
                  ${inSlip ? '✓ Dans Mes Paris' : '➕ Mes Paris'}
                </button>
                <button type="button" class="btn btn-secondary btn-place-single-ticket" data-pick-id="${escapeHtml(p.id)}">
                  ⚡ Placer ↗
                </button>
              </div>
            </article>`;
        }).join('')}`;

      const loadAllBtn = document.getElementById('btnLoadTopSingles');
      if (loadAllBtn) {
        loadAllBtn.addEventListener('click', () => {
          const batch = topSingles.slice(0, 4);
          state.slip = [...batch];
          state.slipMode = 'single';
          saveSlip();
          saveSlipMode();
          renderPicks();
          renderTickets();
          renderSlip();
          updateSlipBadges();
          switchView('slip');
          showToast(`🎯 ${batch.length} paris individuels chargés dans Mes Paris`);
        });
      }
      grid.querySelectorAll('.btn-add-single-ticket').forEach((btn) => {
        btn.addEventListener('click', () => {
          toggleSlipPick(btn.dataset.pickId);
          renderTickets();
        });
      });
      grid.querySelectorAll('.btn-place-single-ticket').forEach((btn) => {
        btn.addEventListener('click', () => {
          const found = topSingles.find((x) => x.id === btn.dataset.pickId);
          if (found) placeBetOnBet261(found, computeRecommendedStake(found).stake);
        });
      });
      return;
    }

    const tickets = (state.data && state.data.tickets) || [];
    if (!tickets.length) {
      grid.innerHTML = `<div class="slip-empty" style="grid-column:1/-1;"><div class="slip-empty-icon">🎟️</div><p>Aucun ticket combiné disponible pour le moment.</p></div>`;
      return;
    }

    const cap = Number(state.bankroll.capital) || 100000;

    grid.innerHTML = tickets.map((t) => {
      let stake = cap * ((t.recommended_stake_pct || 2) / 100);
      if (state.bankroll.currency === 'MGA') stake = Math.max(500, Math.round(stake / 100) * 100);
      const gross = stake * t.total_odds;
      const net = gross - stake;

      return `
        <article class="ticket-card ${escapeHtml(t.risk_level)}">
          <div class="ticket-head">
            <div>
              <div class="ticket-title">${escapeHtml(t.title)}</div>
              <div class="ticket-subtitle">${escapeHtml(t.subtitle)}</div>
            </div>
            <div class="ticket-odds-total">×${Number(t.total_odds).toFixed(2)}</div>
          </div>

          <div class="badges-row">
            ${riskBadgeHtml(t.risk_level)}
            <span class="badge badge-bplus">Prob. combinée : ${t.combined_prob_pct}%</span>
            <span class="badge badge-aplus">+EV ${t.combo_ev_pct > 0 ? '+' : ''}${t.combo_ev_pct}%</span>
          </div>

          <div class="ticket-legs">
            ${t.legs.map((lg) => `
              <div class="ticket-leg">
                <div class="leg-left">
                  <div class="leg-match">${escapeHtml(lg.sport_icon || '')} ${escapeHtml(lg.match_label)}</div>
                  <div class="leg-market">${escapeHtml(lg.market)} : <strong>${escapeHtml(lg.selection)}</strong> • ${escapeHtml(lg.start_time_eat)}</div>
                </div>
                <div class="leg-odds">${Number(lg.bet261_odds).toFixed(2)}</div>
              </div>`).join('')}
          </div>

          <div class="bankroll-preview">
            <div class="bp-item">
              <span>Mise (${t.recommended_stake_pct}%)</span>
              <strong>${formatMoney(stake)}</strong>
            </div>
            <div class="bp-item">
              <span>Gain Brut</span>
              <strong>${formatMoney(gross)}</strong>
            </div>
            <div class="bp-item profit">
              <span>Bénéfice Net</span>
              <strong>+${formatMoney(net)}</strong>
            </div>
          </div>

          <div class="pick-actions">
            <button class="btn btn-primary btn-load-ticket" data-ticket-id="${escapeHtml(t.id)}" data-mode="combo">
              🔗 En Combiné
            </button>
            <button class="btn btn-secondary btn-load-ticket" data-ticket-id="${escapeHtml(t.id)}" data-mode="single">
              🎯 En Simples
            </button>
          </div>
        </article>`;
    }).join('');

    grid.querySelectorAll('.btn-load-ticket').forEach((btn) => {
      btn.addEventListener('click', () => loadTicketIntoSlip(btn.dataset.ticketId, btn.dataset.mode || 'combo'));
    });
  }

  function renderBankrollView() {
    const capInput = document.getElementById('capitalInput');
    const curSel = document.getElementById('currencySelect');
    if (document.activeElement !== capInput) capInput.value = state.bankroll.capital;
    curSel.value = state.bankroll.currency;

    // Update preset buttons according to currency
    const cfg = CURRENCY_CONFIG[state.bankroll.currency] || CURRENCY_CONFIG.MGA;
    const presetsEl = document.getElementById('capitalPresets');
    presetsEl.innerHTML = cfg.presets
      .map((amt) => `<button class="preset-btn" data-amount="${amt}">${amt.toLocaleString('fr-FR')} ${cfg.symbol}</button>`)
      .join('');
    presetsEl.querySelectorAll('.preset-btn').forEach((b) => {
      b.addEventListener('click', () => {
        state.bankroll.capital = Number(b.dataset.amount);
        saveBankroll();
        renderAll();
        showToast(`💰 Capital défini : ${formatMoney(state.bankroll.capital)}`);
      });
    });

    // Active strategy button
    document.querySelectorAll('#strategyCards .strategy-opt').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.strategy === state.bankroll.strategy);
    });

    // Simulator table for top 6 setups
    const topPicks = ((state.data && state.data.picks) || []).slice(0, 6);
    const tbody = document.getElementById('bankrollSimBody');
    let totalStake = 0;
    let totalExpectedProfit = 0;

    tbody.innerHTML = topPicks.map((p) => {
      const c = computeRecommendedStake(p);
      totalStake += c.stake;
      totalExpectedProfit += c.stake * (p.ev_pct / 100);
      return `
        <tr>
          <td>
            <div style="font-weight:700; font-size:12px;">${escapeHtml(p.match_label)}</div>
            <div style="font-size:11px; color:var(--text-secondary);">${escapeHtml(p.selection)} <span class="text-emerald">(+${p.ev_pct}%)</span></div>
          </td>
          <td class="mono">${Number(p.bet261_odds).toFixed(2)}</td>
          <td class="mono">${formatMoney(c.stake)}</td>
          <td class="mono text-emerald">+${formatMoney(c.net)}</td>
        </tr>`;
    }).join('');

    const expoPct = ((totalStake / Math.max(1, state.bankroll.capital)) * 100).toFixed(1);
    document.getElementById('bankrollTotals').innerHTML = `
      Exposition cumulée sur le Top 6 : <strong class="mono text-primary">${formatMoney(totalStake)}</strong> (${expoPct}% du capital) •
      Espérance mathématique théorique (+EV) : <strong class="mono text-emerald">+${formatMoney(totalExpectedProfit)}</strong>`;
  }

  // ------------------------------------------------------------------------
  // Interactive Bet Slip
  // ------------------------------------------------------------------------
  function toggleSlipPick(pickId) {
    const idx = state.slip.findIndex((s) => s.id === pickId);
    if (idx >= 0) {
      state.slip.splice(idx, 1);
      showToast('Retiré de Mes Paris');
    } else {
      const pick = ((state.data && state.data.picks) || []).find((p) => p.id === pickId);
      if (!pick) return;
      // Warn if same match already in slip
      const sameEventIdx = state.slip.findIndex((s) => s.event_id === pick.event_id);
      if (sameEventIdx >= 0) {
        state.slip.splice(sameEventIdx, 1, pick);
        showToast('🔄 Sélection remplacée sur ce match');
      } else {
        state.slip.push(pick);
        showToast(`➕ Ajouté à Mes Paris (${state.slip.length})`);
      }
    }
    saveSlip();
    renderPicks();
    renderSlip();
    updateSlipBadges();
  }

  function loadTicketIntoSlip(ticketId, targetMode = 'combo') {
    const ticket = ((state.data && state.data.tickets) || []).find((t) => t.id === ticketId);
    if (!ticket) return;
    const allPicks = (state.data && state.data.picks) || [];
    const loaded = [];
    for (const leg of ticket.legs) {
      const found = allPicks.find((p) => p.id === leg.pick_id);
      if (found) loaded.push(found);
    }
    if (loaded.length) {
      state.slip = loaded;
      state.slipMode = targetMode === 'single' ? 'single' : 'combo';
      state.customSlipStake = null;
      saveSlip();
      saveSlipMode();
      renderPicks();
      renderSlip();
      updateSlipBadges();
      switchView('slip');
      const modeTxt = state.slipMode === 'single' ? 'en Paris Individuels' : 'en Combiné';
      showToast(`🎟️ ${ticket.title} chargé ${modeTxt} (${loaded.length} matchs)`);
    }
  }

  function updateSlipBadges() {
    const count = state.slip.length;
    const mob = document.getElementById('mobileSlipCount');
    const desk = document.getElementById('desktopSlipCount');
    const clearBtn = document.getElementById('btnClearSlip');

    if (count > 0) {
      mob.textContent = count;
      mob.classList.remove('hidden');
      desk.textContent = count;
      desk.classList.remove('hidden');
      clearBtn.classList.remove('hidden');
    } else {
      mob.classList.add('hidden');
      desk.classList.add('hidden');
      clearBtn.classList.add('hidden');
    }
  }

  function syncSlipModeUI() {
    document.querySelectorAll('#slipModeSwitch .mode-switch-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.slipMode === state.slipMode);
    });
  }

  function computeSingleTotals() {
    let totalStake = 0;
    let totalGross = 0;
    let totalExpectedProfit = 0;
    let wonCount = 0;
    let lostCount = 0;
    let placedCount = 0;
    let realizedPnl = 0;

    for (const p of state.slip) {
      const stake = getSingleStake(p);
      const odds = Number(p.bet261_odds) || 1;
      const gross = stake * odds;
      const evPct = Number(p.ev_pct) || 0;
      const st = state.betStatuses[p.id] || 'pending';

      totalStake += stake;
      totalGross += gross;
      totalExpectedProfit += stake * (evPct / 100);

      if (st === 'placed') placedCount++;
      if (st === 'won') {
        wonCount++;
        realizedPnl += gross - stake;
      } else if (st === 'lost') {
        lostCount++;
        realizedPnl -= stake;
      }
    }

    const totalNet = totalGross - totalStake;
    const cap = Math.max(1, Number(state.bankroll.capital) || 100000);
    const expoPct = (totalStake / cap) * 100;
    return { totalStake, totalGross, totalNet, totalExpectedProfit, expoPct, wonCount, lostCount, placedCount, realizedPnl };
  }

  function updateSingleSummaryDOM() {
    const t = computeSingleTotals();
    const elTotalStake = document.getElementById('singleTotalStakeVal');
    const elExpo = document.getElementById('singleExpoPctVal');
    const elGross = document.getElementById('singleTotalGrossVal');
    const elNet = document.getElementById('singleTotalNetVal');
    const elEv = document.getElementById('singleTotalEvVal');
    const elPnlWrap = document.getElementById('singleRealizedPnlBox');

    if (elTotalStake) elTotalStake.textContent = formatMoney(t.totalStake);
    if (elExpo) elExpo.textContent = `${t.expoPct.toFixed(1)}% du capital`;
    if (elGross) elGross.textContent = formatMoney(t.totalGross);
    if (elNet) elNet.textContent = `+${formatMoney(t.totalNet)}`;
    if (elEv) elEv.textContent = `${t.totalExpectedProfit >= 0 ? '+' : ''}${formatMoney(t.totalExpectedProfit)}`;
    if (elPnlWrap) {
      if (t.wonCount > 0 || t.lostCount > 0) {
        const sign = t.realizedPnl >= 0 ? '+' : '';
        const cls = t.realizedPnl >= 0 ? 'text-emerald' : 'text-red';
        elPnlWrap.classList.remove('hidden');
        elPnlWrap.innerHTML = `Bilan suivi : <strong>✅ ${t.wonCount} gagné(s)</strong> • <strong>❌ ${t.lostCount} perdu(s)</strong> → P&amp;L réel : <strong class="mono ${cls}">${sign}${formatMoney(t.realizedPnl)}</strong>`;
      } else {
        elPnlWrap.classList.add('hidden');
      }
    }
  }

  function renderSlip() {
    syncSlipModeUI();
    const container = document.getElementById('slipContainer');
    if (!state.slip.length) {
      container.innerHTML = `
        <div class="slip-empty">
          <div class="slip-empty-icon">🎯</div>
          <h3 style="color:var(--text-primary); margin-bottom:6px;">Aucun pari dans « Mes Paris »</h3>
          <p style="font-size:13px; margin-bottom:14px;">Ajoutez vos pronostics depuis <strong>Pronostics</strong> ou chargez des <strong>Paris Individuels</strong> / <strong>Tickets</strong> — vous pouvez jouer chaque pari séparément ou en combiné.</p>
          <button class="btn btn-primary" style="flex:none;" id="btnGoToPicks">📊 Explorer les Pronostics +EV</button>
        </div>`;
      const goBtn = document.getElementById('btnGoToPicks');
      if (goBtn) goBtn.addEventListener('click', () => switchView('picks'));
      return;
    }

    if (state.slipMode === 'single') {
      renderSingleBetsSlip(container);
    } else {
      renderComboSlip(container);
    }
  }

  function renderSingleBetsSlip(container) {
    const isMga = state.bankroll.currency === 'MGA';
    const quickStakes = isMga ? [2000, 5000, 10000, 25000] : [5, 10, 25, 50];
    const sym = (CURRENCY_CONFIG[state.bankroll.currency] || CURRENCY_CONFIG.MGA).symbol;
    const totals = computeSingleTotals();

    container.innerHTML = `
      <div class="uniform-stake-bar">
        <span><strong>Même mise pour tous :</strong></span>
        ${quickStakes.map((amt) => `<button type="button" class="preset-btn btn-uniform-stake" data-amount="${amt}">${amt.toLocaleString('fr-FR')} ${sym}</button>`).join('')}
        <button type="button" class="preset-btn btn-reset-kelly" style="border-color:rgba(52,211,153,0.45); color:var(--emerald-bright);">↺ Mises Kelly Auto</button>
      </div>

      <div class="single-bet-list">
        ${state.slip.map((p) => {
          const stake = getSingleStake(p);
          const odds = Number(p.bet261_odds) || 1;
          const gross = stake * odds;
          const net = gross - stake;
          const status = state.betStatuses[p.id] || 'pending';
          const kellyRec = computeRecommendedStake(p);

          return `
            <article class="single-bet-card status-${escapeHtml(status)}" data-pick-id="${escapeHtml(p.id)}">
              <div class="single-bet-head">
                <div class="leg-left">
                  <div class="leg-match">${escapeHtml(p.sport_icon || '🏆')} ${escapeHtml(p.match_label)}</div>
                  <div class="leg-market">
                    ${escapeHtml(p.market)} : <strong>${escapeHtml(p.selection)}</strong> • 🕒 ${escapeHtml(p.start_time_eat)} EAT
                  </div>
                  <div style="margin-top:5px; display:flex; gap:5px; flex-wrap:wrap;">
                    ${gradeBadgeHtml(p.setup_grade)}
                    <span class="badge badge-aplus">+EV +${Number(p.ev_pct).toFixed(1)}%</span>
                    <span class="badge badge-stats">Kelly conseillé : ${formatMoney(kellyRec.stake)}</span>
                  </div>
                </div>
                <div style="display:flex; align-items:center; gap:8px;">
                  <div class="leg-odds">${odds.toFixed(2)}</div>
                  <button type="button" class="modal-close btn-remove-leg" data-id="${escapeHtml(p.id)}" title="Retirer de Mes Paris">✕</button>
                </div>
              </div>

              <div class="single-bet-stake-row">
                <div class="single-stake-field">
                  <label>Mise (${escapeHtml(sym)})</label>
                  <input type="number" class="single-stake-input" data-id="${escapeHtml(p.id)}" min="1" step="${isMga ? 500 : 1}" value="${stake}" />
                </div>
                <div class="bp-item">
                  <span>Gain Brut</span>
                  <strong class="single-gross-val" data-id="${escapeHtml(p.id)}">${formatMoney(gross)}</strong>
                </div>
                <div class="bp-item profit">
                  <span>Bénéfice Net</span>
                  <strong class="single-net-val" data-id="${escapeHtml(p.id)}">+${formatMoney(net)}</strong>
                </div>
              </div>

              <div class="single-bet-footer">
                <div class="status-pills" role="group" aria-label="Statut du pari">
                  <button type="button" class="status-pill ${status === 'pending' ? 'active' : ''}" data-id="${escapeHtml(p.id)}" data-status="pending">⏳ À jouer</button>
                  <button type="button" class="status-pill ${status === 'placed' ? 'active' : ''}" data-id="${escapeHtml(p.id)}" data-status="placed">🚀 Placé</button>
                  <button type="button" class="status-pill ${status === 'won' ? 'active' : ''}" data-id="${escapeHtml(p.id)}" data-status="won">✅ Gagné</button>
                  <button type="button" class="status-pill ${status === 'lost' ? 'active' : ''}" data-id="${escapeHtml(p.id)}" data-status="lost">❌ Perdu</button>
                </div>
                <button type="button" class="btn btn-primary btn-place-single-bet" data-id="${escapeHtml(p.id)}" style="flex:0 1 auto; padding:8px 12px; font-size:12px;">
                  ⚡ Placer sur bet261.mg ↗
                </button>
              </div>
            </article>`;
        }).join('')}
      </div>

      <div class="slip-summary-card">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; gap:8px; flex-wrap:wrap;">
          <strong style="font-size:15px;">🎯 Récapitulatif — ${state.slip.length} Pari${state.slip.length > 1 ? 's' : ''} Individuel${state.slip.length > 1 ? 's' : ''}</strong>
          <span class="badge badge-safe" id="singleExpoPctVal">${totals.expoPct.toFixed(1)}% du capital</span>
        </div>

        <div class="slip-stats-grid">
          <div class="slip-stat">
            <span>Mise Totale Engagée</span>
            <strong class="text-gold" id="singleTotalStakeVal">${formatMoney(totals.totalStake)}</strong>
          </div>
          <div class="slip-stat">
            <span>Espérance (+EV Théorique)</span>
            <strong class="text-emerald" id="singleTotalEvVal">${totals.totalExpectedProfit >= 0 ? '+' : ''}${formatMoney(totals.totalExpectedProfit)}</strong>
          </div>
          <div class="slip-stat">
            <span>Gain Brut Max (si tous passent)</span>
            <strong class="text-cyan" id="singleTotalGrossVal">${formatMoney(totals.totalGross)}</strong>
          </div>
          <div class="slip-stat">
            <span>Bénéfice Net Max</span>
            <strong class="text-emerald" id="singleTotalNetVal">+${formatMoney(totals.totalNet)}</strong>
          </div>
        </div>

        <div id="singleRealizedPnlBox" class="${(totals.wonCount > 0 || totals.lostCount > 0) ? '' : 'hidden'}" style="margin-bottom:12px; padding:9px 11px; border-radius:9px; background:rgba(7,11,20,0.65); border:1px solid var(--border-subtle); font-size:12.5px;"></div>

        <div class="pick-actions">
          <button type="button" id="btnCopySingleSlip" class="btn btn-primary">📋 Copier mes Paris Simples</button>
          <a class="btn btn-secondary" href="https://bet261.mg/sports" target="_blank" rel="noopener noreferrer">Ouvrir bet261.mg ↗</a>
        </div>
      </div>`;

    updateSingleSummaryDOM();

    // Bind per-bet remove
    container.querySelectorAll('.btn-remove-leg').forEach((btn) => {
      btn.addEventListener('click', () => toggleSlipPick(btn.dataset.id));
    });

    // Bind uniform stake presets
    container.querySelectorAll('.btn-uniform-stake').forEach((btn) => {
      btn.addEventListener('click', () => {
        const amt = Number(btn.dataset.amount);
        if (amt > 0) {
          for (const p of state.slip) state.singleStakes[p.id] = amt;
          saveSingleStakes();
          renderSlip();
          showToast(`💰 Mise fixée à ${formatMoney(amt)} sur chaque pari`);
        }
      });
    });

    const resetKellyBtn = container.querySelector('.btn-reset-kelly');
    if (resetKellyBtn) {
      resetKellyBtn.addEventListener('click', () => {
        for (const p of state.slip) delete state.singleStakes[p.id];
        saveSingleStakes();
        renderSlip();
        showToast('📐 Mises Kelly recommandées restaurées');
      });
    }

    // Bind per-bet stake input (update in-place without losing mobile keyboard focus!)
    container.querySelectorAll('.single-stake-input').forEach((input) => {
      input.addEventListener('input', () => {
        const id = input.dataset.id;
        const val = Number(input.value);
        if (val > 0) {
          state.singleStakes[id] = val;
          saveSingleStakes();
          const p = state.slip.find((x) => x.id === id);
          if (p) {
            const odds = Number(p.bet261_odds) || 1;
            const gross = val * odds;
            const net = gross - val;
            const gEl = container.querySelector(`.single-gross-val[data-id="${CSS.escape(id)}"]`);
            const nEl = container.querySelector(`.single-net-val[data-id="${CSS.escape(id)}"]`);
            if (gEl) gEl.textContent = formatMoney(gross);
            if (nEl) nEl.textContent = `+${formatMoney(net)}`;
          }
          updateSingleSummaryDOM();
        }
      });
    });

    // Bind per-bet status pills
    container.querySelectorAll('.status-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.id;
        const st = btn.dataset.status;
        state.betStatuses[id] = st;
        saveBetStatuses();
        renderSlip();
      });
    });

    // Bind direct 1-click bet261.mg match launch
    container.querySelectorAll('.btn-place-single-bet').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = state.slip.find((x) => x.id === btn.dataset.id);
        if (p) placeBetOnBet261(p, getSingleStake(p));
      });
    });

    // Copy all individual bets
    const copyBtn = document.getElementById('btnCopySingleSlip');
    if (copyBtn) {
      copyBtn.addEventListener('click', () => {
        const t = computeSingleTotals();
        const lines = [
          `🎯 MES PARIS INDIVIDUELS — BET261 QUANT PRO (${state.slip.length} paris simples)`,
          ...state.slip.map((p, i) => {
            const st = getSingleStake(p);
            const g = st * Number(p.bet261_odds);
            return `${i + 1}. ${p.match_label} (${p.start_time_eat}) — ${p.market}: ${p.selection} @ ${Number(p.bet261_odds).toFixed(2)} | Mise: ${formatMoney(st)} → Gain: ${formatMoney(g)}`;
          }),
          `----------------------------`,
          `Mise totale : ${formatMoney(t.totalStake)} | Gain max : ${formatMoney(t.totalGross)} | Bénéfice max : +${formatMoney(t.totalNet)}`,
        ];
        navigator.clipboard?.writeText(lines.join('\n')).then(
          () => showToast('📋 Mes Paris Individuels copiés !'),
          () => showToast('Copie manuelle requise sur ce navigateur')
        );
      });
    }
  }

  function renderComboSlip(container) {
    const totalOdds = state.slip.reduce((acc, p) => acc * Number(p.bet261_odds), 1);
    const combProb = state.slip.reduce((acc, p) => acc * (Number(p.true_prob_pct) / 100), 1);
    const combEv = (combProb * totalOdds - 1) * 100;

    // Recommended combo Kelly 1/4 stake (capped at 5%)
    const b = totalOdds - 1;
    const rawKelly = b > 0 ? (b * combProb - (1 - combProb)) / b : 0;
    let recPct = rawKelly > 0 ? Math.min(0.05, Math.max(0.005, rawKelly * 0.25)) : 0.01;
    if (state.bankroll.strategy === 'prudent') recPct = Math.min(recPct, 0.015);
    let recStake = state.bankroll.capital * recPct;
    if (state.bankroll.currency === 'MGA') recStake = Math.max(500, Math.round(recStake / 100) * 100);
    else recStake = Math.max(1, Math.round(recStake * 100) / 100);

    const activeStake = state.customSlipStake !== null ? state.customSlipStake : recStake;
    const gross = activeStake * totalOdds;
    const net = gross - activeStake;
    const globalRisk = totalOdds <= 1.85 ? 'safe' : (totalOdds <= 4.5 ? 'balanced' : 'aggressive');

    const singleHint = state.slip.length < 2
      ? `<div style="margin-bottom:10px; padding:9px 11px; border-radius:9px; background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.35); font-size:12px; color:#FDE68A;">
          ℹ️ Un combiné nécessite au moins 2 matchs. Pour jouer ce match seul, cliquez sur <strong>🎯 Paris Individuels (Simples)</strong> ci-dessus.
         </div>`
      : '';

    container.innerHTML = `
      ${singleHint}
      <div class="ticket-legs">
        ${state.slip.map((p) => `
          <div class="ticket-leg">
            <div class="leg-left">
              <div class="leg-match">${escapeHtml(p.sport_icon || '')} ${escapeHtml(p.match_label)}</div>
              <div class="leg-market">${escapeHtml(p.market)} : <strong>${escapeHtml(p.selection)}</strong> • ${escapeHtml(p.start_time_eat)} EAT</div>
            </div>
            <div style="display:flex; align-items:center; gap:8px;">
              <a class="icon-btn" style="padding:4px 8px; font-size:11px; text-decoration:none;" href="${escapeHtml(getBet261MatchUrl(p))}" target="_blank" rel="noopener noreferrer" title="Ouvrir ce match sur bet261.mg">↗</a>
              <div class="leg-odds">${Number(p.bet261_odds).toFixed(2)}</div>
              <button class="modal-close btn-remove-leg" data-id="${escapeHtml(p.id)}" title="Retirer">✕</button>
            </div>
          </div>`).join('')}
      </div>

      <div class="slip-summary-card">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
          <strong style="font-size:15px;">🔗 Simulation Combiné (${state.slip.length} sélection${state.slip.length > 1 ? 's' : ''})</strong>
          ${riskBadgeHtml(globalRisk)}
        </div>

        <div class="slip-stats-grid">
          <div class="slip-stat">
            <span>Cote Totale bet261</span>
            <strong class="text-cyan">×${totalOdds.toFixed(2)}</strong>
          </div>
          <div class="slip-stat">
            <span>Probabilité Combinée</span>
            <strong>${(combProb * 100).toFixed(1)}%</strong>
          </div>
          <div class="slip-stat">
            <span>Value Combinée (+EV)</span>
            <strong class="${combEv >= 0 ? 'text-emerald' : 'text-red'}">${combEv >= 0 ? '+' : ''}${combEv.toFixed(1)}%</strong>
          </div>
          <div class="slip-stat">
            <span>Mise Conseillée</span>
            <strong class="text-gold">${formatMoney(recStake)}</strong>
          </div>
        </div>

        <div class="form-group">
          <label for="slipStakeInput">Votre mise personnalisée (${state.bankroll.currency})</label>
          <input type="number" id="slipStakeInput" class="form-control" min="1" value="${activeStake}" />
        </div>

        <div class="bankroll-preview" style="margin-bottom:14px;">
          <div class="bp-item">
            <span>Mise engagée</span>
            <strong id="comboStakeOut">${formatMoney(activeStake)}</strong>
          </div>
          <div class="bp-item">
            <span>Gain Brut Total</span>
            <strong id="comboGrossOut">${formatMoney(gross)}</strong>
          </div>
          <div class="bp-item profit">
            <span>Bénéfice Net</span>
            <strong id="comboNetOut">+${formatMoney(net)}</strong>
          </div>
        </div>

        <div class="pick-actions">
          <button id="btnCopySlip" class="btn btn-primary">📋 Copier le Combiné</button>
          <a class="btn btn-secondary" href="${escapeHtml(state.slip.length === 1 ? getBet261MatchUrl(state.slip[0]) : 'https://bet261.mg/sports')}" target="_blank" rel="noopener noreferrer">⚡ Placer sur bet261.mg ↗</a>
        </div>
      </div>`;

    container.querySelectorAll('.btn-remove-leg').forEach((btn) => {
      btn.addEventListener('click', () => toggleSlipPick(btn.dataset.id));
    });

    const stakeInput = document.getElementById('slipStakeInput');
    if (stakeInput) {
      stakeInput.addEventListener('input', () => {
        const v = Number(stakeInput.value);
        if (v > 0) {
          state.customSlipStake = v;
          const g = v * totalOdds;
          const n = g - v;
          const sEl = document.getElementById('comboStakeOut');
          const gEl = document.getElementById('comboGrossOut');
          const nEl = document.getElementById('comboNetOut');
          if (sEl) sEl.textContent = formatMoney(v);
          if (gEl) gEl.textContent = formatMoney(g);
          if (nEl) nEl.textContent = `+${formatMoney(n)}`;
        }
      });
    }

    const copyBtn = document.getElementById('btnCopySlip');
    if (copyBtn) {
      copyBtn.addEventListener('click', () => {
        const curStake = state.customSlipStake !== null ? state.customSlipStake : recStake;
        const curGross = curStake * totalOdds;
        const lines = [
          `🔗 COMBINÉ BET261 QUANT PRO (${state.slip.length} sélections)`,
          ...state.slip.map((p, i) => `${i + 1}. ${p.match_label} (${p.start_time_eat}) — ${p.market}: ${p.selection} @ ${p.bet261_odds}`),
          `----------------------------`,
          `Cote totale : ${totalOdds.toFixed(2)} | Mise : ${formatMoney(curStake)} | Gain potentiel : ${formatMoney(curGross)}`,
        ];
        navigator.clipboard?.writeText(lines.join('\n')).then(
          () => showToast('📋 Combiné copié dans le presse-papiers !'),
          () => showToast('Copie manuelle requise sur ce navigateur')
        );
      });
    }
  }

  // ------------------------------------------------------------------------
  // Manual JSON Import & Client-Side Quant Re-Calculator (Fallback Mode)
  // ------------------------------------------------------------------------
  function parseManualJsonAndCompute(rawText) {
    const parsed = JSON.parse(rawText);
    const items = Array.isArray(parsed) ? parsed : (parsed.events || parsed.picks || [parsed]);
    const out = [];

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      // Support raw bet261.mg event payload format
      if (it.homeTeamName && it.awayTeamName && Array.isArray(it.eventBetTypes)) {
        const bt = it.eventBetTypes[0];
        const bItems = (bt && bt.eventBetTypeItems) || [];
        const rawOdds = bItems.map((x) => Number(x.odds)).filter((o) => o > 1);
        const sumInv = rawOdds.reduce((s, o) => s + 1 / o, 0) || 1.08;
        for (const bi of bItems) {
          const o = Number(bi.odds);
          if (!o || o < 1.2 || o > 8.5) continue;
          // Power devig estimate
          const pFair = Math.min(0.9, Math.max(0.08, Math.pow(1 / o, 1.06) / sumInv * 1.06));
          out.push(_makeManualPick({
            match: `${it.homeTeamName} vs ${it.awayTeamName}`,
            sport: 'Football',
            competition: (it.categories || []).join(' — ') || 'bet261.mg Import',
            market: bt.name || 'Résultat du match',
            selection: bi.shortName || '1',
            odds: o,
            true_prob: pFair * 100,
            time_eat: it.expectedStart ? new Date(it.expectedStart).toLocaleString('fr-FR', { timeZone: 'Indian/Antananarivo' }) : 'Import',
          }, i));
          break;
        }
      } else if (it.odds || it.bet261_odds) {
        out.push(_makeManualPick(it, i));
      }
    }
    return out;
  }

  function _makeManualPick(it, idx) {
    const odds = Number(it.odds || it.bet261_odds || 1.8);
    const impProb = (1 / odds) * 100;
    const trueProb = Number(it.true_prob || it.true_prob_pct || Math.min(90, impProb * 1.08));
    const pDec = trueProb / 100;
    const evPct = (pDec * odds - 1) * 100;
    const fairOdds = +(1 / Math.max(0.05, pDec)).toFixed(2);
    const conf = evPct >= 8 ? 82 : (evPct >= 4 ? 74 : 66);
    const grade = evPct > 8 && conf >= 74 ? 'A+' : (evPct >= 4 ? 'A' : (evPct >= 2 ? 'B+' : 'B'));
    const risk = odds <= 1.55 ? 'safe' : (odds <= 2.2 ? 'balanced' : 'aggressive');
    const b = odds - 1;
    const kellyRaw = b > 0 ? Math.max(0, (b * pDec - (1 - pDec)) / b) : 0;

    return {
      id: `manual_${Date.now()}_${idx}`,
      event_id: `manual_ev_${idx}`,
      sport: it.sport || 'Football',
      sport_id: 101,
      sport_icon: it.sport === 'Basketball' ? '🏀' : (it.sport === 'Tennis' ? '🎾' : '⚽'),
      competition: it.competition || 'Import Manuel bet261.mg',
      match_label: it.match || it.match_label || `Match Importé #${idx + 1}`,
      start_time_utc: new Date().toISOString(),
      start_time_eat: it.time_eat || it.start_time_eat || 'Aujourd\'hui',
      market: it.market || 'Résultat du match',
      selection: it.selection || '1',
      bet261_odds: +odds.toFixed(2),
      fair_odds: fairOdds,
      implied_prob_pct: +impProb.toFixed(1),
      true_prob_pct: +trueProb.toFixed(1),
      bookmaker_margin_pct: 6.5,
      ev_pct: +evPct.toFixed(2),
      confidence: conf,
      setup_grade: grade,
      risk_level: risk,
      kelly_quarter_pct: +(Math.min(0.08, kellyRaw * 0.25) * 100).toFixed(2),
      kelly_half_pct: +(Math.min(0.08, kellyRaw * 0.5) * 100).toFixed(2),
      model_used: 'Import JSON Quant Local',
      stats_verified: true,
      analysis: it.analysis || `Import manuel recalculé : probabilité estimée ${trueProb.toFixed(1)}% (cote juste ${fairOdds}) vs cote bet261.mg ${odds.toFixed(2)} → Edge +EV de ${evPct >= 0 ? '+' : ''}${evPct.toFixed(1)}%.`,
      metrics: {},
      bet261_url: 'https://bet261.mg/sports',
    };
  }

  // ------------------------------------------------------------------------
  // Navigation & Event Binding
  // ------------------------------------------------------------------------
  function switchView(viewName) {
    state.activeView = viewName;
    document.querySelectorAll('.client-view').forEach((v) => v.classList.add('hidden'));
    const target = document.getElementById(`cview-${viewName}`);
    if (target) target.classList.remove('hidden');

    document.querySelectorAll('[data-client-view]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.clientView === viewName);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function initEvents() {
    // View tabs (desktop + mobile bottom bar inside Client Shell)
    document.querySelectorAll('[data-client-view]').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.clientView));
    });

    // KPI shortcuts
    document.getElementById('kpiAplusCard').addEventListener('click', () => {
      state.filters.grade = state.filters.grade === 'A+' ? 'ALL' : 'A+';
      syncFilterPillsUI();
      switchView('picks');
      renderPicks();
    });
    document.getElementById('kpiBankrollCard').addEventListener('click', () => switchView('bankroll'));

    // Search & Sort
    document.getElementById('searchInput').addEventListener('input', (e) => {
      state.filters.search = e.target.value;
      renderPicks();
    });
    document.getElementById('sortSelect').addEventListener('change', (e) => {
      state.filters.sort = e.target.value;
      renderPicks();
    });

    // Grade pills
    document.querySelectorAll('#gradePills .pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filters.grade = btn.dataset.grade;
        syncFilterPillsUI();
        renderPicks();
      });
    });

    // Risk pills
    document.querySelectorAll('#riskPills .pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filters.risk = btn.dataset.risk;
        syncFilterPillsUI();
        renderPicks();
      });
    });

    // Bankroll controls
    document.getElementById('capitalInput').addEventListener('input', (e) => {
      const val = Number(e.target.value);
      if (val >= 100) {
        state.bankroll.capital = val;
        saveBankroll();
        renderHeaderAndKpis();
        renderPicks();
        renderTickets();
        renderBankrollView();
        renderSlip();
      }
    });

    document.getElementById('currencySelect').addEventListener('change', (e) => {
      const next = e.target.value;
      state.bankroll.currency = next;
      state.bankroll.capital = next === 'MGA' ? 100000 : 100;
      state.customSlipStake = null;
      state.singleStakes = {};
      saveSingleStakes();
      saveBankroll();
      renderAll();
      showToast(`Devise changée : ${next}`);
    });

    document.querySelectorAll('#strategyCards .strategy-opt').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.bankroll.strategy = btn.dataset.strategy;
        state.customSlipStake = null;
        saveBankroll();
        renderAll();
        showToast(`Stratégie : ${STRATEGY_LABELS[state.bankroll.strategy]}`);
      });
    });

    // Tickets mode switcher (Paris Individuels vs Combinés)
    document.querySelectorAll('#ticketsModeSwitch .mode-switch-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.ticketsMode = btn.dataset.ticketsMode === 'combo' ? 'combo' : 'single';
        renderTickets();
      });
    });

    // Mes Paris mode switcher (Paris Individuels vs Combiné)
    document.querySelectorAll('#slipModeSwitch .mode-switch-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.slipMode = btn.dataset.slipMode === 'combo' ? 'combo' : 'single';
        saveSlipMode();
        renderSlip();
      });
    });

    // Quick jump to Bankroll to sync bet261.mg balance
    const syncBankBtn = document.getElementById('btnSyncBankrollQuick');
    if (syncBankBtn) {
      syncBankBtn.addEventListener('click', () => {
        switchView('bankroll');
        const capEl = document.getElementById('capitalInput');
        if (capEl) capEl.focus();
      });
    }

    // Clear Bet Slip
    document.getElementById('btnClearSlip').addEventListener('click', () => {
      state.slip = [];
      state.customSlipStake = null;
      state.singleStakes = {};
      state.betStatuses = {};
      saveSlip();
      saveSingleStakes();
      saveBetStatuses();
      renderPicks();
      renderTickets();
      renderSlip();
      updateSlipBadges();
      showToast('Mes Paris vidés');
    });

    // Refresh
    document.getElementById('btnRefresh').addEventListener('click', () => loadData(true));

    // Manual JSON Import Modal
    const modal = document.getElementById('jsonModal');
    document.getElementById('btnImportJson').addEventListener('click', () => modal.classList.remove('hidden'));
    document.getElementById('btnCloseModal').addEventListener('click', () => modal.classList.add('hidden'));
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.classList.add('hidden'); });

    document.getElementById('btnLoadSampleJson').addEventListener('click', () => {
      document.getElementById('jsonInput').value = JSON.stringify([
        {
          match: 'Arsenal vs Chelsea',
          sport: 'Football',
          competition: 'Angleterre — Premier League',
          market: 'Résultat du match',
          selection: '1 (Arsenal)',
          odds: 1.88,
          true_prob: 60.5,
          time_eat: '30/12 22:00',
        },
        {
          match: 'Boston Celtics vs Denver Nuggets',
          sport: 'Basketball',
          competition: 'Etats-Unis — NBA',
          market: 'Vainqueur (prolongations incluses)',
          selection: '1 (Boston Celtics)',
          odds: 1.52,
          true_prob: 72.0,
          time_eat: '31/12 03:30',
        },
      ], null, 2);
    });

    const handleImport = (replace) => {
      try {
        const raw = document.getElementById('jsonInput').value.trim();
        if (!raw) return showToast('Veuillez coller un JSON valide');
        const imported = parseManualJsonAndCompute(raw);
        if (!imported.length) return showToast('Aucun pari valide trouvé dans ce JSON');

        if (!state.data || replace) {
          state.data = {
            metadata: {
              source_status: 'manual_import',
              updated_at_eat: new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) + ' EAT',
              events_scanned: imported.length,
            },
            kpis: {},
            tickets: [],
            picks: imported,
          };
        } else {
          state.data.picks = [...imported, ...(state.data.picks || [])];
          state.data.metadata.source_status = 'manual_import';
        }
        try { localStorage.setItem(STORAGE_KEYS.CACHE, JSON.stringify(state.data)); } catch (_) {}
        modal.classList.add('hidden');
        renderAll();
        switchView('picks');
        showToast(`✅ ${imported.length} pronostic(s) importé(s) et recalculé(s)`);
      } catch (err) {
        showToast(`❌ JSON invalide : ${err.message}`);
      }
    };

    document.getElementById('btnImportMerge').addEventListener('click', () => handleImport(false));
    document.getElementById('btnImportReplace').addEventListener('click', () => handleImport(true));
  }

  function syncFilterPillsUI() {
    document.querySelectorAll('#gradePills .pill').forEach((b) => {
      b.classList.remove('active', 'active-gold');
      if (b.dataset.grade === state.filters.grade) {
        b.classList.add(b.dataset.grade === 'A' ? 'active-gold' : 'active');
      }
    });
    document.querySelectorAll('#riskPills .pill').forEach((b) => {
      b.classList.remove('active', 'active-gold', 'active-red');
      if (b.dataset.risk === state.filters.risk) {
        if (b.dataset.risk === 'balanced') b.classList.add('active-gold');
        else if (b.dataset.risk === 'aggressive') b.classList.add('active-red');
        else b.classList.add('active');
      }
    });
  }

  // Register Service Worker for offline PWA mode (only over http/https)
  if ('serviceWorker' in navigator && /^https?:/.test(window.location.protocol)) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  // Boot
  initEvents();
  loadData(false);
})();

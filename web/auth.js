/* ==========================================================================
   BET261 QUANT PRO v2.0 — Separate Client & Admin Back-Office Auth Engine
   ========================================================================== */

(() => {
  'use strict';

  const REMOTE_CONFIG_URL = 'https://llcryzen-eng.github.io/Gaming/data/app_config.json';
  const LOCAL_CONFIG_URL = './data/app_config.json';

  const AUTH_KEYS = {
    DEVICE_ID: 'b261_device_id_v1',
    TRIAL_RECORD: 'b261_device_trial_v1',
    SESSION: 'b261_access_session_v1',
    PRICING: 'b261_admin_pricing_v1',
    CODES_LOG: 'b261_admin_codes_log_v1',
    REVOKED: 'b261_admin_revoked_v1',
    ADMIN_CRED: 'b261_admin_cred_override_v1',
    GH_TOKEN: 'b261_admin_gh_token_v1',
  };

  // Verified SHA-256 of default admin credentials: login = "admin", pass = "Quant261#Pro"
  const DEFAULT_ADMIN_HASH = 'b6a800bdb423fcbca5eec43f335ee46c56688d2ed3b5dfba181663a115fd79eb';
  const LICENSE_SECRET = 'B261_QUANT_PRO_MG_HMAC_2026_V1_KEY';

  const DEFAULT_CONFIG = {
    version: 1,
    trial_days: 7,
    plans: {
      monthly: {
        code_prefix: 'M30',
        label: 'Abonnement Mensuel',
        duration_days: 30,
        price_mga: 25000,
        badge: 'Populaire',
        description: 'Accès complet 30 jours : Setups A+, Poisson/Elo, 3 Tickets Auto & Kelly.',
      },
      annual: {
        code_prefix: 'Y365',
        label: 'Abonnement Annuel',
        duration_days: 365,
        price_mga: 200000,
        badge: 'Économisez 33%',
        description: 'Accès complet 12 mois + mises à jour automatiques toutes les 3h.',
      },
      lifetime: {
        code_prefix: 'LIFE',
        label: 'Accès À Vie (VIP)',
        duration_days: 36500,
        price_mga: 500000,
        badge: 'VIP Illimité',
        description: 'Paiement unique, accès illimité à vie sur Web & APK Android.',
      },
    },
    payment_info: {
      mvola: '034 XX XXX XX (Modifier dans Admin)',
      orange_money: '032 XX XXX XX (Modifier dans Admin)',
      airtel_money: '033 XX XXX XX (Modifier dans Admin)',
      whatsapp: '',
      note: "Après paiement Mobile Money, envoyez la preuve à l'administrateur pour recevoir votre code d'activation.",
    },
  };

  let appConfig = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  let adminPreviewingClient = false;
  let adminSearchTerm = '';

  // ------------------------------------------------------------------------
  // Pure-JS SHA-256 (Deterministic across Web, Android WebView & Offline)
  // ------------------------------------------------------------------------
  function sha256Hex(ascii) {
    function rightRotate(value, amount) {
      return (value >>> amount) | (value << (32 - amount));
    }
    const maxWord = Math.pow(2, 32);
    const words = [];
    const utf8 = unescape(encodeURIComponent(ascii));
    const bitLength = utf8.length * 8;

    const hash = [
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ];
    const k = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ];

    let msg = utf8 + '\x80';
    while (msg.length % 64 - 56) msg += '\x00';
    for (let i = 0; i < msg.length; i++) {
      words[i >> 2] |= msg.charCodeAt(i) << ((3 - (i % 4)) * 8);
    }
    words[words.length] = (bitLength / maxWord) | 0;
    words[words.length] = bitLength | 0;

    for (let j = 0; j < words.length;) {
      const w = words.slice(j, (j += 16));
      const oldHash = hash.slice(0);
      for (let i = 0; i < 64; i++) {
        const w15 = w[i - 15];
        const w2 = w[i - 2];
        const a = hash[0];
        const e = hash[4];
        const temp1 =
          hash[7] +
          (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
          ((e & hash[5]) ^ (~e & hash[6])) +
          k[i] +
          (w[i] = i < 16
            ? w[i]
            : (w[i - 16] +
                (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                w[i - 7] +
                (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) | 0);
        const temp2 =
          (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
          ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash.unshift((temp1 + temp2) | 0);
        hash[4] = (hash[4] + temp1) | 0;
        hash.pop();
      }
      for (let i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
    }

    let result = '';
    for (let i = 0; i < 8; i++) {
      for (let j = 3; j >= 0; j--) {
        const b = (hash[i] >> (j * 8)) & 255;
        result += (b < 16 ? '0' : '') + b.toString(16);
      }
    }
    return result;
  }

  // ------------------------------------------------------------------------
  // Device Fingerprint & Signed License Codes
  // ------------------------------------------------------------------------
  function getOrCreateDeviceId() {
    let id = localStorage.getItem(AUTH_KEYS.DEVICE_ID);
    if (!id) {
      const fpRaw = [
        navigator.userAgent || '',
        navigator.language || '',
        (typeof screen !== 'undefined' ? screen.width + 'x' + screen.height : '0x0'),
        Intl.DateTimeFormat().resolvedOptions().timeZone || '',
        navigator.hardwareConcurrency || 4,
      ].join('|');
      id = `DEV-${sha256Hex(fpRaw).slice(0, 8).toUpperCase()}`;
      try { localStorage.setItem(AUTH_KEYS.DEVICE_ID, id); } catch (_) {}
    }
    return id;
  }

  function computeCodeSignature(planPrefix, nonce) {
    return sha256Hex(`${LICENSE_SECRET}|${planPrefix}|${nonce}`).slice(0, 8).toUpperCase();
  }

  function generateLicenseCode(planKey) {
    const map = { trial: 'T07', monthly: 'M30', annual: 'Y365', lifetime: 'LIFE' };
    const prefix = map[planKey] || 'M30';
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let nonce = '';
    for (let i = 0; i < 4; i++) {
      nonce += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
    return `B261-${prefix}-${nonce}-${computeCodeSignature(prefix, nonce)}`;
  }

  function getDeviceTrialCode() {
    const devId = getOrCreateDeviceId();
    const nonce = sha256Hex(`TRIAL_DEVICE|${devId}`).slice(0, 4).toUpperCase();
    return `B261-T07-${nonce}-${computeCodeSignature('T07', nonce)}`;
  }

  function validateLicenseCode(rawCode, skipDeviceTrialCheck = false) {
    const cleaned = String(rawCode || '').trim().toUpperCase().replace(/\s+/g, '');
    const m = cleaned.match(/^B261-(T07|M30|Y365|LIFE)-([A-Z0-9]{4})-([A-F0-9]{8})$/);
    if (!m) {
      return { valid: false, reason: 'Format invalide (attendu : B261-M30-XXXX-XXXXXXXX).' };
    }
    const [, prefix, nonce, sig] = m;
    if (sig !== computeCodeSignature(prefix, nonce)) {
      return { valid: false, reason: 'Signature cryptographique invalide ou code falsifié.' };
    }
    if (getRevokedCodes().includes(cleaned)) {
      return { valid: false, reason: 'Ce code a été révoqué par l’administrateur.' };
    }

    const planMap = {
      T07: { key: 'trial', label: `Essai Gratuit (${appConfig.trial_days || 7}j)`, days: Number(appConfig.trial_days) || 7 },
      M30: { key: 'monthly', label: 'Abonnement Mensuel (30j)', days: 30 },
      Y365: { key: 'annual', label: 'Abonnement Annuel (365j)', days: 365 },
      LIFE: { key: 'lifetime', label: 'Accès À Vie (VIP)', days: 36500 },
    };

    if (prefix === 'T07' && !skipDeviceTrialCheck) {
      const trialRec = getTrialRecord();
      if (trialRec && trialRec.used && trialRec.expires_at && Date.now() > trialRec.expires_at) {
        return {
          valid: false,
          reason: 'Votre essai gratuit de 7 jours a déjà expiré sur cet appareil. Choisissez un forfait ci-dessous.',
        };
      }
    }

    return { valid: true, code: cleaned, plan: planMap[prefix] };
  }

  function verifyAdminLogin(login, password) {
    const candidate = sha256Hex(`b261_adm|${String(login || '').trim().toLowerCase()}|${String(password || '')}`);
    const activeHash = localStorage.getItem(AUTH_KEYS.ADMIN_CRED) || DEFAULT_ADMIN_HASH;
    return candidate === activeHash;
  }

  // ------------------------------------------------------------------------
  // Storage & Formatting Helpers
  // ------------------------------------------------------------------------
  function getTrialRecord() {
    try { return JSON.parse(localStorage.getItem(AUTH_KEYS.TRIAL_RECORD)); } catch (_) { return null; }
  }
  function getSession() {
    try { return JSON.parse(localStorage.getItem(AUTH_KEYS.SESSION)); } catch (_) { return null; }
  }
  function saveSession(s) {
    try { localStorage.setItem(AUTH_KEYS.SESSION, JSON.stringify(s)); } catch (_) {}
  }
  function clearSession() {
    try { localStorage.removeItem(AUTH_KEYS.SESSION); } catch (_) {}
  }
  function getCodesLog() {
    try {
      const arr = JSON.parse(localStorage.getItem(AUTH_KEYS.CODES_LOG));
      return Array.isArray(arr) ? arr : [];
    } catch (_) { return []; }
  }
  function saveCodesLog(arr) {
    try { localStorage.setItem(AUTH_KEYS.CODES_LOG, JSON.stringify(arr)); } catch (_) {}
  }
  function getRevokedCodes() {
    try {
      const arr = JSON.parse(localStorage.getItem(AUTH_KEYS.REVOKED));
      return Array.isArray(arr) ? arr : [];
    } catch (_) { return []; }
  }

  function isSessionActive(sess) {
    if (!sess) return false;
    if (sess.role === 'admin') return true;
    if (sess.plan_key === 'lifetime') return true;
    return typeof sess.expires_at === 'number' && Date.now() < sess.expires_at;
  }

  function daysRemaining(expiresAt) {
    if (!expiresAt) return 0;
    return Math.max(0, Math.ceil((expiresAt - Date.now()) / (1000 * 60 * 60 * 24)));
  }

  function formatMga(v) {
    return `${(Number(v) || 0).toLocaleString('fr-FR')} Ar`;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function toast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2800);
  }

  function showGateError(msg) {
    const el = document.getElementById('gateError');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
  }

  function clearGateError() {
    const el = document.getElementById('gateError');
    if (el) el.classList.add('hidden');
  }

  // ------------------------------------------------------------------------
  // Config Sync (Remote GitHub Pages + Local Override)
  // ------------------------------------------------------------------------
  async function syncRemoteConfig() {
    try {
      const saved = JSON.parse(localStorage.getItem(AUTH_KEYS.PRICING));
      if (saved && saved.plans) appConfig = saved;
    } catch (_) {}

    const proto = (typeof window !== 'undefined' && window.location) ? window.location.protocol : 'https:';
    const isNative = proto === 'capacitor:' || proto === 'file:';
    const urls = isNative
      ? [REMOTE_CONFIG_URL + `?t=${Date.now()}`, LOCAL_CONFIG_URL]
      : [LOCAL_CONFIG_URL + `?t=${Date.now()}`, REMOTE_CONFIG_URL + `?t=${Date.now()}`];

    const localTs = appConfig.updated_at ? Date.parse(appConfig.updated_at) : 0;
    for (const u of urls) {
      try {
        const resp = await fetch(u, { cache: 'no-store' });
        if (!resp.ok) continue;
        const remote = await resp.json();
        if (remote && remote.plans) {
          const remoteTs = remote.updated_at ? Date.parse(remote.updated_at) : 0;
          if (!localStorage.getItem(AUTH_KEYS.PRICING) || remoteTs > localTs) {
            appConfig = remote;
          }
          break;
        }
      } catch (_) {}
    }
    renderGatePlans();
    renderAdminDashboard();
  }

  // ------------------------------------------------------------------------
  // Shell Router: #portalGate vs #clientShell vs #adminShell
  // ------------------------------------------------------------------------
  function applyInterfaceRouting() {
    const portal = document.getElementById('portalGate');
    const client = document.getElementById('clientShell');
    const admin = document.getElementById('adminShell');
    const returnBar = document.getElementById('adminReturnBar');
    const subBadge = document.getElementById('subStatusBadge');

    const sess = getSession();
    const active = isSessionActive(sess);

    if (!active) {
      adminPreviewingClient = false;
      portal.classList.remove('hidden');
      client.classList.add('hidden');
      admin.classList.add('hidden');
      renderPortalScreen();
      return;
    }

    // ADMIN ROLE -> Dedicated Back-Office Console (unless Admin explicitly previews Client Terminal)
    if (sess.role === 'admin') {
      portal.classList.add('hidden');
      if (adminPreviewingClient) {
        admin.classList.add('hidden');
        client.classList.remove('hidden');
        returnBar.classList.remove('hidden');
        subBadge.textContent = '🛡️ Aperçu Admin';
        subBadge.className = 'sub-pill sub-vip';
      } else {
        client.classList.add('hidden');
        admin.classList.remove('hidden');
        renderAdminDashboard();
      }
      return;
    }

    // CLIENT ROLE -> Dedicated Sports Quant Terminal (Zero Admin UI)
    portal.classList.add('hidden');
    admin.classList.add('hidden');
    client.classList.remove('hidden');
    returnBar.classList.add('hidden');

    if (sess.plan_key === 'lifetime') {
      subBadge.textContent = '👑 VIP À Vie';
      subBadge.className = 'sub-pill sub-vip';
    } else {
      const left = daysRemaining(sess.expires_at);
      const tag = sess.plan_key === 'trial' ? '⏳ Essai' : '⭐ Abo';
      subBadge.textContent = `${tag} : ${left}j`;
      subBadge.className = `sub-pill ${left <= 2 ? 'sub-warn' : 'sub-active'}`;
    }
  }

  // ------------------------------------------------------------------------
  // Portal Rendering & Client Activation
  // ------------------------------------------------------------------------
  function setPortalMode(mode) {
    clearGateError();
    const clientV = document.getElementById('portalClientView');
    const adminV = document.getElementById('portalAdminLoginView');
    const btnToAdm = document.getElementById('btnOpenAdminLogin');
    const btnToCli = document.getElementById('btnBackToClientGate');

    const isAdm = mode === 'admin';
    clientV.classList.toggle('hidden', isAdm);
    adminV.classList.toggle('hidden', !isAdm);
    btnToAdm.classList.toggle('hidden', isAdm);
    btnToCli.classList.toggle('hidden', !isAdm);
  }

  function renderPortalScreen() {
    clearGateError();
    const devId = getOrCreateDeviceId();
    const trialCode = getDeviceTrialCode();
    const trialRec = getTrialRecord();

    const devEl = document.getElementById('gateDeviceId');
    if (devEl) devEl.textContent = devId;
    const tcEl = document.getElementById('gateTrialCode');
    if (tcEl) tcEl.textContent = trialCode;

    const btn = document.getElementById('btnActivateTrial');
    const note = document.getElementById('gateTrialNote');
    const days = Number(appConfig.trial_days) || 7;

    if (trialRec && trialRec.used) {
      if (Date.now() >= trialRec.expires_at) {
        btn.disabled = true;
        btn.textContent = `⏳ Essai ${days} jours déjà utilisé et expiré`;
        note.textContent = 'Votre période d’essai sur cet appareil est terminée. Choisissez un forfait ci-dessous.';
      } else {
        const left = daysRemaining(trialRec.expires_at);
        btn.disabled = false;
        btn.textContent = `▶ Reprendre mon Essai (${left}j restants)`;
        note.textContent = `Essai déjà actif sur cet appareil (${left} jour(s) restant(s)).`;
      }
    } else {
      btn.disabled = false;
      btn.textContent = `🎁 Démarrer mon Essai Gratuit (${days} jours)`;
      note.textContent = `1 code gratuit unique généré pour cet appareil — accès complet immédiat pendant ${days} jours.`;
    }
    renderGatePlans();
  }

  function renderGatePlans() {
    const grid = document.getElementById('gatePlansGrid');
    const payBox = document.getElementById('gatePaymentInfo');
    if (!grid) return;

    const p = appConfig.plans || DEFAULT_CONFIG.plans;
    const pay = appConfig.payment_info || DEFAULT_CONFIG.payment_info;
    const items = [
      { key: 'monthly', ...p.monthly },
      { key: 'annual', ...p.annual },
      { key: 'lifetime', ...p.lifetime },
    ];

    grid.innerHTML = items.map((pl) => {
      const waText = encodeURIComponent(
        `Bonjour, je souhaite activer "${pl.label}" Bet261 Quant Pro (${formatMga(pl.price_mga)}) — ID appareil : ${getOrCreateDeviceId()}`
      );
      const waUrl = pay.whatsapp ? `https://wa.me/${pay.whatsapp.replace(/[^0-9]/g, '')}?text=${waText}` : '';
      return `
        <div class="plan-card ${pl.key === 'annual' ? 'featured' : ''}">
          <div class="plan-top">
            <span class="plan-name">${escapeHtml(pl.label)}</span>
            <span class="badge ${pl.key === 'lifetime' ? 'badge-aplus' : (pl.key === 'annual' ? 'badge-a' : 'badge-bplus')}">${escapeHtml(pl.badge || '')}</span>
          </div>
          <div class="plan-price mono">${formatMga(pl.price_mga)}</div>
          <div class="plan-desc">${escapeHtml(pl.description || '')}</div>
          ${waUrl
            ? `<a class="btn btn-secondary" style="width:100%; margin-top:10px;" href="${waUrl}" target="_blank" rel="noopener noreferrer">💬 Commander (${formatMga(pl.price_mga)})</a>`
            : `<button class="btn btn-secondary btn-pick-plan" data-price="${formatMga(pl.price_mga)}" style="width:100%; margin-top:10px;">💳 Choisir ce forfait</button>`}
        </div>`;
    }).join('');

    grid.querySelectorAll('.btn-pick-plan').forEach((b) => {
      b.addEventListener('click', () => {
        toast(`Payez ${b.dataset.price} par Mobile Money puis saisissez le code reçu.`);
        document.getElementById('licenseCodeInput')?.focus();
      });
    });

    if (payBox) {
      payBox.innerHTML = `
        <div><strong>Paiement Madagascar :</strong> MVola <code>${escapeHtml(pay.mvola || '—')}</code> • Orange Money <code>${escapeHtml(pay.orange_money || '—')}</code> • Airtel <code>${escapeHtml(pay.airtel_money || '—')}</code></div>
        <div style="margin-top:4px; color:var(--text-muted);">${escapeHtml(pay.note || '')}</div>`;
    }
  }

  function activateFreeTrial() {
    const devId = getOrCreateDeviceId();
    const existing = getTrialRecord();
    const days = Number(appConfig.trial_days) || 7;

    if (existing && existing.used) {
      if (Date.now() < existing.expires_at) {
        saveSession({
          role: 'user',
          plan_key: 'trial',
          plan_label: `Essai Gratuit (${days}j)`,
          code: existing.code,
          device_id: devId,
          activated_at: existing.activated_at,
          expires_at: existing.expires_at,
        });
        applyInterfaceRouting();
        toast('⏳ Reprise de votre essai gratuit.');
        return;
      }
      showGateError('Votre essai gratuit sur cet appareil a expiré. Veuillez activer un abonnement.');
      return;
    }

    const code = getDeviceTrialCode();
    const now = Date.now();
    const expiresAt = now + days * 24 * 60 * 60 * 1000;
    try {
      localStorage.setItem(AUTH_KEYS.TRIAL_RECORD, JSON.stringify({
        used: true, device_id: devId, code, activated_at: now, expires_at: expiresAt,
      }));
    } catch (_) {}

    saveSession({
      role: 'user',
      plan_key: 'trial',
      plan_label: `Essai Gratuit (${days}j)`,
      code,
      device_id: devId,
      activated_at: now,
      expires_at: expiresAt,
    });
    applyInterfaceRouting();
    toast(`🎉 Essai gratuit activé (${days}j) — ${code}`);
  }

  function activatePaidCode(rawCode, fromModal = false) {
    const res = validateLicenseCode(rawCode);
    if (!res.valid) {
      if (fromModal) toast(`❌ ${res.reason}`);
      else showGateError(res.reason);
      return false;
    }

    const now = Date.now();
    const expiresAt = res.plan.key === 'lifetime'
      ? now + 100 * 365 * 24 * 60 * 60 * 1000
      : now + res.plan.days * 24 * 60 * 60 * 1000;

    if (res.plan.key === 'trial' && !getTrialRecord()) {
      try {
        localStorage.setItem(AUTH_KEYS.TRIAL_RECORD, JSON.stringify({
          used: true, device_id: getOrCreateDeviceId(), code: res.code, activated_at: now, expires_at: expiresAt,
        }));
      } catch (_) {}
    }

    saveSession({
      role: 'user',
      plan_key: res.plan.key,
      plan_label: res.plan.label,
      code: res.code,
      device_id: getOrCreateDeviceId(),
      activated_at: now,
      expires_at: expiresAt,
    });
    document.getElementById('accountModal')?.classList.add('hidden');
    applyInterfaceRouting();
    toast(`✅ ${res.plan.label} activé !`);
    return true;
  }

  // ------------------------------------------------------------------------
  // Dedicated Admin Back-Office Dashboard & Navigation
  // ------------------------------------------------------------------------
  function switchAdminView(viewName) {
    document.querySelectorAll('.admin-view').forEach((s) => s.classList.add('hidden'));
    document.getElementById(`aview-${viewName}`)?.classList.remove('hidden');
    document.querySelectorAll('[data-admin-view]').forEach((b) => {
      b.classList.toggle('active', b.dataset.adminView === viewName);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderAdminDashboard() {
    const p = appConfig.plans || DEFAULT_CONFIG.plans;
    const pay = appConfig.payment_info || DEFAULT_CONFIG.payment_info;
    const log = getCodesLog();
    const revoked = new Set(getRevokedCodes());

    const activeCodes = log.filter((c) => !revoked.has(c.code));
    const revenue = activeCodes.reduce((sum, c) => sum + (Number(c.price_mga) || 0), 0);

    const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    setVal('admKpiCodes', String(log.length));
    setVal('admKpiActive', `${activeCodes.length} actifs • ${revoked.size} révoqués`);
    setVal('admKpiRevenue', formatMga(revenue));
    setVal('admKpiMonthly', formatMga(p.monthly.price_mga));
    setVal('admKpiAnnualSub', `Annuel : ${formatMga(p.annual.price_mga)}`);
    setVal('admKpiLifetime', formatMga(p.lifetime.price_mga));
    setVal('admKpiTrialSub', `Essai gratuit : ${appConfig.trial_days || 7} jours`);

    // Populate pricing form inputs
    const setInput = (id, val) => {
      const el = document.getElementById(id);
      if (el && document.activeElement !== el) el.value = val;
    };
    setInput('admPriceMonthly', p.monthly.price_mga);
    setInput('admPriceAnnual', p.annual.price_mga);
    setInput('admPriceLifetime', p.lifetime.price_mga);
    setInput('admTrialDays', appConfig.trial_days || 7);
    setInput('admPayMvola', pay.mvola || '');
    setInput('admPayOrange', pay.orange_money || '');
    setInput('admPayAirtel', pay.airtel_money || '');
    setInput('admPayWhatsapp', pay.whatsapp || '');
    setInput('admGhToken', localStorage.getItem(AUTH_KEYS.GH_TOKEN) || '');

    renderAdminCodesTable();
  }

  function renderAdminCodesTable() {
    const tbody = document.getElementById('admCodesBody');
    if (!tbody) return;
    const log = getCodesLog();
    const revoked = new Set(getRevokedCodes());
    const q = adminSearchTerm.trim().toLowerCase();

    const filtered = log.filter((c) => {
      if (!q) return true;
      return `${c.code} ${c.client} ${c.plan_label} ${c.method || ''}`.toLowerCase().includes(q);
    });

    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="4" style="text-align:center; color:var(--text-muted); padding:20px;">Aucune licence trouvée.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered.map((entry) => {
      const isRev = revoked.has(entry.code);
      return `
        <tr>
          <td>
            <div class="mono" style="font-weight:800; font-size:12px; color:${isRev ? 'var(--red-bright)' : 'var(--emerald-bright)'};">${escapeHtml(entry.code)}</div>
            <div style="font-size:11px; color:var(--text-secondary);">${escapeHtml(entry.client || 'Client')} • ${escapeHtml(entry.created_at)}</div>
          </td>
          <td>
            <span class="badge ${entry.plan_key === 'lifetime' ? 'badge-aplus' : (entry.plan_key === 'annual' ? 'badge-a' : 'badge-bplus')}">${escapeHtml(entry.plan_label)}</span>
            <div style="font-size:10.5px; color:var(--text-muted); margin-top:2px;">${escapeHtml(entry.method || 'Mobile Money')}</div>
          </td>
          <td class="mono">${formatMga(entry.price_mga)}</td>
          <td style="text-align:right; white-space:nowrap;">
            <button class="preset-btn btn-adm-copy" data-code="${escapeHtml(entry.code)}" title="Copier">📋</button>
            <button class="preset-btn btn-adm-revoke" data-code="${escapeHtml(entry.code)}" title="${isRev ? 'Réactiver' : 'Révoquer'}">${isRev ? '♻️' : '🚫'}</button>
          </td>
        </tr>`;
    }).join('');

    tbody.querySelectorAll('.btn-adm-copy').forEach((b) => {
      b.addEventListener('click', () => {
        navigator.clipboard?.writeText(b.dataset.code);
        toast(`📋 Code copié : ${b.dataset.code}`);
      });
    });
    tbody.querySelectorAll('.btn-adm-revoke').forEach((b) => {
      b.addEventListener('click', () => {
        const rev = getRevokedCodes();
        const i = rev.indexOf(b.dataset.code);
        if (i >= 0) rev.splice(i, 1);
        else rev.push(b.dataset.code);
        localStorage.setItem(AUTH_KEYS.REVOKED, JSON.stringify(rev));
        renderAdminDashboard();
        toast(i >= 0 ? '♻️ Code réactivé' : '🚫 Code révoqué');
      });
    });
  }

  async function publishConfigToGitHub(token) {
    const apiUrl = 'https://api.github.com/repos/llcryzen-eng/Gaming/contents/web/data/app_config.json';
    const headers = {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
    };
    const getResp = await fetch(apiUrl, { headers });
    if (!getResp.ok) throw new Error(`Lecture GitHub impossible (${getResp.status})`);
    const fileData = await getResp.json();
    const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(appConfig, null, 2))));
    const putResp = await fetch(apiUrl, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        message: 'chore(admin): update subscription prices in MGA',
        content: b64,
        sha: fileData.sha,
        branch: 'main',
      }),
    });
    if (!putResp.ok) throw new Error(`Écriture GitHub impossible (${putResp.status})`);
    return true;
  }

  // ------------------------------------------------------------------------
  // Event Binding
  // ------------------------------------------------------------------------
  function initAuthEvents() {
    // Portal Role Switch
    document.getElementById('btnOpenAdminLogin')?.addEventListener('click', () => setPortalMode('admin'));
    document.getElementById('btnBackToClientGate')?.addEventListener('click', () => setPortalMode('client'));

    // Client Trial & License Activation
    document.getElementById('btnActivateTrial')?.addEventListener('click', activateFreeTrial);
    document.getElementById('btnCopyTrialCode')?.addEventListener('click', () => {
      const code = getDeviceTrialCode();
      navigator.clipboard?.writeText(code);
      toast(`📋 Code essai copié : ${code}`);
    });
    document.getElementById('btnActivateCode')?.addEventListener('click', () => {
      clearGateError();
      activatePaidCode(document.getElementById('licenseCodeInput')?.value || '', false);
    });

    // Admin Login Form -> Opens Dedicated Admin Console (#adminShell)
    document.getElementById('adminLoginForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      clearGateError();
      const u = document.getElementById('adminLoginInput')?.value || '';
      const p = document.getElementById('adminPasswordInput')?.value || '';
      if (verifyAdminLogin(u, p)) {
        adminPreviewingClient = false;
        saveSession({
          role: 'admin',
          plan_key: 'admin',
          plan_label: 'Administrateur',
          activated_at: Date.now(),
          expires_at: Date.now() + 365 * 24 * 60 * 60 * 1000,
        });
        document.getElementById('adminPasswordInput').value = '';
        applyInterfaceRouting();
        toast('🛡️ Bienvenue dans le Back-Office Administrateur');
      } else {
        showGateError('Identifiant ou mot de passe administrateur incorrect.');
      }
    });

    // Admin Navigation Tabs
    document.querySelectorAll('[data-admin-view]').forEach((btn) => {
      btn.addEventListener('click', () => switchAdminView(btn.dataset.adminView));
    });

    // Admin <-> Client Terminal Preview Toggle
    const openClientPreview = () => {
      adminPreviewingClient = true;
      applyInterfaceRouting();
      toast('📊 Aperçu du Terminal Parieur');
    };
    document.getElementById('btnAdminOpenTerminal')?.addEventListener('click', openClientPreview);
    document.getElementById('btnAdmGoTerminal2')?.addEventListener('click', openClientPreview);
    document.getElementById('btnReturnToAdmin')?.addEventListener('click', () => {
      adminPreviewingClient = false;
      applyInterfaceRouting();
    });

    // Admin Preview Client Paywall
    document.getElementById('btnAdmPreviewGate')?.addEventListener('click', () => {
      document.getElementById('adminShell').classList.add('hidden');
      document.getElementById('portalGate').classList.remove('hidden');
      setPortalMode('client');
      renderPortalScreen();
    });

    // Admin Logout
    document.getElementById('btnAdmLogout')?.addEventListener('click', () => {
      clearSession();
      adminPreviewingClient = false;
      setPortalMode('client');
      applyInterfaceRouting();
      toast('🔒 Déconnecté du Back-Office Admin');
    });

    // Client Account Modal (triggered by clicking #subStatusBadge)
    const accModal = document.getElementById('accountModal');
    document.getElementById('subStatusBadge')?.addEventListener('click', () => {
      const sess = getSession();
      if (sess && sess.role === 'admin') {
        adminPreviewingClient = false;
        applyInterfaceRouting();
        return;
      }
      const det = document.getElementById('accountModalDetails');
      if (det && sess) {
        const expText = sess.plan_key === 'lifetime'
          ? 'Illimité (À vie)'
          : new Date(sess.expires_at).toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' }) + ` (${daysRemaining(sess.expires_at)}j restants)`;
        det.innerHTML = `
          <div><strong>Forfait actif :</strong> <span class="text-emerald">${escapeHtml(sess.plan_label)}</span></div>
          <div><strong>Code utilisé :</strong> <code class="mono text-cyan">${escapeHtml(sess.code || '—')}</code></div>
          <div><strong>Expiration :</strong> ${escapeHtml(expText)}</div>
          <div><strong>ID Appareil :</strong> <code class="mono">${escapeHtml(getOrCreateDeviceId())}</code></div>`;
      }
      accModal?.classList.remove('hidden');
    });
    document.getElementById('btnCloseAccountModal')?.addEventListener('click', () => accModal?.classList.add('hidden'));
    accModal?.addEventListener('click', (e) => { if (e.target === accModal) accModal.classList.add('hidden'); });
    document.getElementById('btnUpgradeCode')?.addEventListener('click', () => {
      const val = document.getElementById('upgradeCodeInput')?.value || '';
      if (activatePaidCode(val, true)) {
        document.getElementById('upgradeCodeInput').value = '';
      }
    });
    document.getElementById('btnClientSeePlans')?.addEventListener('click', () => {
      accModal?.classList.add('hidden');
      document.getElementById('clientShell').classList.add('hidden');
      document.getElementById('portalGate').classList.remove('hidden');
      setPortalMode('client');
      renderPortalScreen();
    });
    document.getElementById('btnClientLogout')?.addEventListener('click', () => {
      accModal?.classList.add('hidden');
      clearSession();
      setPortalMode('client');
      applyInterfaceRouting();
      toast('🔒 Session fermée');
    });

    // Admin: Generate Signed License Code + Full Ready-to-Send Client Message
    let lastFullMessage = '';
    document.getElementById('btnAdmGenCode')?.addEventListener('click', () => {
      const planKey = document.getElementById('admGenPlan').value;
      const client = (document.getElementById('admGenClient').value || '').trim() || 'Client';
      const method = document.getElementById('admGenMethod').value;
      const code = generateLicenseCode(planKey);
      const planInfo = planKey === 'trial'
        ? { label: `Essai Gratuit (${appConfig.trial_days || 7}j)`, price_mga: 0 }
        : appConfig.plans[planKey];

      lastFullMessage = [
        `🔥 BET261 QUANT PRO — Activation de votre accès`,
        `Bonjour ${client}, voici votre code d'activation (${planInfo.label}) :`,
        `👉 CODE : ${code}`,
        `📱 Ouvrez l'app ou https://llcryzen-eng.github.io/Gaming/ et saisissez ce code.`,
      ].join('\n');

      document.getElementById('admGeneratedEmpty')?.classList.add('hidden');
      document.getElementById('admGeneratedBox')?.classList.remove('hidden');
      document.getElementById('admGeneratedCode').textContent = code;
      document.getElementById('admGeneratedMsg').textContent = lastFullMessage;

      const log = getCodesLog();
      log.unshift({
        code,
        plan_key: planKey,
        plan_label: planInfo.label,
        price_mga: method === 'Offert' ? 0 : planInfo.price_mga,
        client,
        method,
        created_at: new Date().toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }),
      });
      saveCodesLog(log.slice(0, 200));
      renderAdminDashboard();
      navigator.clipboard?.writeText(code).catch(() => {});
      toast(`🔑 Code généré & copié : ${code}`);
    });

    document.getElementById('btnAdmCopyGenerated')?.addEventListener('click', () => {
      const code = document.getElementById('admGeneratedCode').textContent;
      navigator.clipboard?.writeText(code);
      toast(`📋 Code copié : ${code}`);
    });
    document.getElementById('btnAdmCopyFullMsg')?.addEventListener('click', () => {
      navigator.clipboard?.writeText(lastFullMessage);
      toast('💬 Message complet copié pour WhatsApp / SMS !');
    });

    // Admin: Search Clients & Export CSV
    document.getElementById('admSearchClients')?.addEventListener('input', (e) => {
      adminSearchTerm = e.target.value;
      renderAdminCodesTable();
    });
    document.getElementById('btnAdmExportCsv')?.addEventListener('click', () => {
      const log = getCodesLog();
      if (!log.length) return toast('Aucune vente à exporter.');
      const header = 'Code,Client,Forfait,Paiement,Montant_Ar,Date\n';
      const rows = log.map((c) => `"${c.code}","${c.client}","${c.plan_label}","${c.method || ''}",${c.price_mga},"${c.created_at}"`).join('\n');
      const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `bet261-ventes-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      toast('📥 Journal CSV exporté');
    });

    // Admin: Save & Publish Pricing
    document.getElementById('btnAdmSavePricing')?.addEventListener('click', () => {
      appConfig.trial_days = Math.max(1, Number(document.getElementById('admTrialDays').value) || 7);
      appConfig.plans.monthly.price_mga = Math.max(0, Number(document.getElementById('admPriceMonthly').value) || 0);
      appConfig.plans.annual.price_mga = Math.max(0, Number(document.getElementById('admPriceAnnual').value) || 0);
      appConfig.plans.lifetime.price_mga = Math.max(0, Number(document.getElementById('admPriceLifetime').value) || 0);
      appConfig.payment_info.mvola = document.getElementById('admPayMvola').value.trim();
      appConfig.payment_info.orange_money = document.getElementById('admPayOrange').value.trim();
      appConfig.payment_info.airtel_money = document.getElementById('admPayAirtel').value.trim();
      appConfig.payment_info.whatsapp = document.getElementById('admPayWhatsapp').value.trim();
      appConfig.updated_at = new Date().toISOString();

      localStorage.setItem(AUTH_KEYS.PRICING, JSON.stringify(appConfig));
      renderGatePlans();
      renderAdminDashboard();
      toast('💾 Nouveaux prix en Ariary enregistrés !');
    });

    document.getElementById('btnAdmPublishGh')?.addEventListener('click', async () => {
      const token = (document.getElementById('admGhToken')?.value || '').trim();
      if (!token) {
        const blob = new Blob([JSON.stringify(appConfig, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'app_config.json';
        a.click();
        toast('📥 app_config.json téléchargé (remplacez web/data/app_config.json sur GitHub)');
        return;
      }
      localStorage.setItem(AUTH_KEYS.GH_TOKEN, token);
      try {
        await publishConfigToGitHub(token);
        toast('🚀 Prix publiés en direct pour tous les utilisateurs !');
      } catch (err) {
        toast(`❌ Publication échouée : ${err.message}`);
      }
    });

    // Admin: Code Verifier Tool
    document.getElementById('btnAdmVerifyCode')?.addEventListener('click', () => {
      const code = document.getElementById('admVerifyInput')?.value || '';
      const res = validateLicenseCode(code, true);
      const out = document.getElementById('admVerifyResult');
      if (res.valid) {
        out.innerHTML = `<span class="text-emerald">✅ Code VALIDE</span> — Forfait : <strong>${escapeHtml(res.plan.label)}</strong> (${res.plan.days} jours)`;
      } else {
        out.innerHTML = `<span class="text-red">❌ Code INVALIDE</span> — ${escapeHtml(res.reason)}`;
      }
    });

    // Admin: Change Credentials
    document.getElementById('btnAdmChangePass')?.addEventListener('click', () => {
      const login = (document.getElementById('admNewLogin')?.value || 'admin').trim().toLowerCase();
      const pass = (document.getElementById('admNewPass')?.value || '').trim();
      if (pass.length < 6) return toast('⚠️ Mot de passe trop court (6 caractères min.)');
      localStorage.setItem(AUTH_KEYS.ADMIN_CRED, sha256Hex(`b261_adm|${login}|${pass}`));
      document.getElementById('admNewPass').value = '';
      toast(`🔐 Identifiants Admin mis à jour (${login})`);
    });
  }

  window.Bet261Auth = {
    sha256Hex,
    generateLicenseCode,
    validateLicenseCode,
    getDeviceTrialCode,
    verifyAdminLogin,
  };

  initAuthEvents();
  syncRemoteConfig();
  applyInterfaceRouting();
})();

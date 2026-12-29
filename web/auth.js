/* ==========================================================================
   BET261 QUANT PRO — Access Gate, Device Trial, License Codes & Admin Panel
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

  // SHA-256 of default admin credentials: login = "admin", pass = "Quant261#Pro"
  // Hash computed as sha256("b261_adm|" + login.toLowerCase() + "|" + password)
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
        description: 'Accès complet 30 jours : Setups A+, Poisson/Elo, Tickets Auto & Kelly.',
      },
      annual: {
        code_prefix: 'Y365',
        label: 'Abonnement Annuel',
        duration_days: 365,
        price_mga: 200000,
        badge: 'Économisez 33%',
        description: 'Accès complet 12 mois + mises à jour auto toutes les 3h.',
      },
      lifetime: {
        code_prefix: 'LIFE',
        label: 'Accès À Vie (VIP)',
        duration_days: 36500,
        price_mga: 500000,
        badge: 'VIP Illimité',
        description: 'Paiement unique, accès illimité à vie Web & APK Android.',
      },
    },
    payment_info: {
      mvola: '034 XX XXX XX (Modifier dans Admin)',
      orange_money: '032 XX XXX XX (Modifier dans Admin)',
      airtel_money: '033 XX XXX XX (Modifier dans Admin)',
      whatsapp: '',
      note: "Après paiement Mobile Money, envoyez la preuve à l'admin pour recevoir votre code d'activation.",
    },
  };

  // ------------------------------------------------------------------------
  // Pure-JS SHA-256 (Works everywhere: HTTPS, HTTP, Android WebView, Offline)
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
  // Device Fingerprint & Unique Free Trial Code Generator
  // ------------------------------------------------------------------------
  function getOrCreateDeviceId() {
    let id = localStorage.getItem(AUTH_KEYS.DEVICE_ID);
    if (!id) {
      const fpRaw = [
        navigator.userAgent || '',
        navigator.language || '',
        screen.width + 'x' + screen.height,
        Intl.DateTimeFormat().resolvedOptions().timeZone || '',
        navigator.hardwareConcurrency || 4,
      ].join('|');
      const fpHash = sha256Hex(fpRaw).slice(0, 8).toUpperCase();
      id = `DEV-${fpHash}`;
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
    const sig = computeCodeSignature(prefix, nonce);
    return `B261-${prefix}-${nonce}-${sig}`;
  }

  function getDeviceTrialCode() {
    const devId = getOrCreateDeviceId();
    const nonce = sha256Hex(`TRIAL_DEVICE|${devId}`).slice(0, 4).toUpperCase();
    const sig = computeCodeSignature('T07', nonce);
    return `B261-T07-${nonce}-${sig}`;
  }

  function validateLicenseCode(rawCode) {
    const cleaned = String(rawCode || '').trim().toUpperCase().replace(/\s+/g, '');
    const m = cleaned.match(/^B261-(T07|M30|Y365|LIFE)-([A-Z0-9]{4})-([A-F0-9]{8})$/);
    if (!m) {
      return { valid: false, reason: 'Format de code invalide (ex: B261-M30-XXXX-XXXXXXXX).' };
    }
    const [, prefix, nonce, sig] = m;
    const expected = computeCodeSignature(prefix, nonce);
    if (sig !== expected) {
      return { valid: false, reason: 'Signature du code invalide ou code falsifié.' };
    }

    // Check local revocation list
    const revoked = getRevokedCodes();
    if (revoked.includes(cleaned)) {
      return { valid: false, reason: 'Ce code a été révoqué par l’administrateur.' };
    }

    const planMap = {
      T07: { key: 'trial', label: 'Essai Gratuit (7 jours)', days: 7 },
      M30: { key: 'monthly', label: 'Abonnement Mensuel (30 jours)', days: 30 },
      Y365: { key: 'annual', label: 'Abonnement Annuel (365 jours)', days: 365 },
      LIFE: { key: 'lifetime', label: 'Accès À Vie (VIP)', days: 36500 },
    };

    // Enforce 1 free trial per device
    if (prefix === 'T07') {
      const trialRec = getTrialRecord();
      if (trialRec && trialRec.used) {
        const now = Date.now();
        if (trialRec.expires_at && now > trialRec.expires_at) {
          return {
            valid: false,
            reason: 'L’essai gratuit de 7 jours a déjà expiré sur cet appareil. Veuillez souscrire à un abonnement.',
          };
        }
      }
    }

    return {
      valid: true,
      code: cleaned,
      plan: planMap[prefix],
    };
  }

  // ------------------------------------------------------------------------
  // Storage State: Config, Session, Trial, Codes Log
  // ------------------------------------------------------------------------
  let appConfig = JSON.parse(JSON.stringify(DEFAULT_CONFIG));

  function loadLocalPricingOverride() {
    try {
      const saved = JSON.parse(localStorage.getItem(AUTH_KEYS.PRICING));
      if (saved && saved.plans) {
        appConfig = saved;
      }
    } catch (_) {}
  }

  async function syncRemoteConfig() {
    loadLocalPricingOverride();
    const isNative =
      window.location.protocol === 'capacitor:' ||
      window.location.protocol === 'file:' ||
      (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());

    const urls = isNative
      ? [REMOTE_CONFIG_URL + `?t=${Date.now()}`, LOCAL_CONFIG_URL]
      : [LOCAL_CONFIG_URL + `?t=${Date.now()}`, REMOTE_CONFIG_URL + `?t=${Date.now()}`];

    // Don't clobber local admin edits if admin edited more recently
    const localUpdated = appConfig.updated_at ? Date.parse(appConfig.updated_at) : 0;

    for (const u of urls) {
      try {
        const resp = await fetch(u, { cache: 'no-store' });
        if (!resp.ok) continue;
        const remote = await resp.json();
        if (remote && remote.plans) {
          const remoteUpdated = remote.updated_at ? Date.parse(remote.updated_at) : 0;
          if (!localStorage.getItem(AUTH_KEYS.PRICING) || remoteUpdated > localUpdated) {
            appConfig = remote;
          }
          break;
        }
      } catch (_) {}
    }
    renderPricingEverywhere();
  }

  function getTrialRecord() {
    try {
      return JSON.parse(localStorage.getItem(AUTH_KEYS.TRIAL_RECORD));
    } catch (_) {
      return null;
    }
  }

  function getSession() {
    try {
      return JSON.parse(localStorage.getItem(AUTH_KEYS.SESSION));
    } catch (_) {
      return null;
    }
  }

  function saveSession(session) {
    try {
      localStorage.setItem(AUTH_KEYS.SESSION, JSON.stringify(session));
    } catch (_) {}
  }

  function clearSession() {
    try {
      localStorage.removeItem(AUTH_KEYS.SESSION);
    } catch (_) {}
  }

  function getCodesLog() {
    try {
      const arr = JSON.parse(localStorage.getItem(AUTH_KEYS.CODES_LOG));
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function saveCodesLog(arr) {
    try {
      localStorage.setItem(AUTH_KEYS.CODES_LOG, JSON.stringify(arr));
    } catch (_) {}
  }

  function getRevokedCodes() {
    try {
      const arr = JSON.parse(localStorage.getItem(AUTH_KEYS.REVOKED));
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function isSessionActive(sess) {
    if (!sess) return false;
    if (sess.role === 'admin') return true;
    if (sess.plan_key === 'lifetime') return true;
    return typeof sess.expires_at === 'number' && Date.now() < sess.expires_at;
  }

  function daysRemaining(expiresAt) {
    if (!expiresAt) return 0;
    const diff = expiresAt - Date.now();
    return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));
  }

  function formatMga(val) {
    return `${(Number(val) || 0).toLocaleString('fr-FR')} Ar`;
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

  // ------------------------------------------------------------------------
  // Admin Authentication
  // ------------------------------------------------------------------------
  function verifyAdminLogin(login, password) {
    const candidate = sha256Hex(`b261_adm|${String(login || '').trim().toLowerCase()}|${String(password || '')}`);
    const customHash = localStorage.getItem(AUTH_KEYS.ADMIN_CRED);
    const activeHash = customHash || DEFAULT_ADMIN_HASH;
    return candidate === activeHash;
  }

  // ------------------------------------------------------------------------
  // Activation Flows (Trial / Code / Admin)
  // ------------------------------------------------------------------------
  function activateFreeTrial() {
    const devId = getOrCreateDeviceId();
    const existing = getTrialRecord();
    if (existing && existing.used) {
      if (Date.now() < existing.expires_at) {
        saveSession({
          role: 'user',
          plan_key: 'trial',
          plan_label: 'Essai Gratuit (7j)',
          code: existing.code,
          device_id: devId,
          activated_at: existing.activated_at,
          expires_at: existing.expires_at,
        });
        applyAccessState();
        toast('⏳ Reprise de votre essai gratuit en cours.');
        return;
      }
      showGateError('Votre essai gratuit de 7 jours sur cet appareil est déjà expiré. Choisissez un abonnement ci-dessous.');
      return;
    }

    const code = getDeviceTrialCode();
    const now = Date.now();
    const days = Number(appConfig.trial_days) || 7;
    const expiresAt = now + days * 24 * 60 * 60 * 1000;

    try {
      localStorage.setItem(AUTH_KEYS.TRIAL_RECORD, JSON.stringify({
        used: true,
        device_id: devId,
        code,
        activated_at: now,
        expires_at: expiresAt,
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

    applyAccessState();
    toast(`🎉 Essai gratuit activé (${days} jours) — Code : ${code}`);
  }

  function activatePaidCode(rawCode) {
    const res = validateLicenseCode(rawCode);
    if (!res.valid) {
      showGateError(res.reason);
      return;
    }

    const now = Date.now();
    const expiresAt = res.plan.key === 'lifetime'
      ? now + 100 * 365 * 24 * 60 * 60 * 1000
      : now + res.plan.days * 24 * 60 * 60 * 1000;

    if (res.plan.key === 'trial') {
      const existing = getTrialRecord();
      if (!existing) {
        try {
          localStorage.setItem(AUTH_KEYS.TRIAL_RECORD, JSON.stringify({
            used: true,
            device_id: getOrCreateDeviceId(),
            code: res.code,
            activated_at: now,
            expires_at: expiresAt,
          }));
        } catch (_) {}
      }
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

    applyAccessState();
    toast(`✅ ${res.plan.label} activé avec succès !`);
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
  // Gate & App Visibility + Subscription Badge
  // ------------------------------------------------------------------------
  function applyAccessState() {
    const gate = document.getElementById('accessGate');
    const appShell = document.getElementById('appShell');
    const adminBtns = document.querySelectorAll('.admin-only');
    const subBadge = document.getElementById('subStatusBadge');

    const sess = getSession();
    const active = isSessionActive(sess);

    if (!active) {
      gate.classList.remove('hidden');
      appShell.classList.add('hidden');
      renderGateScreen();
      return;
    }

    gate.classList.add('hidden');
    appShell.classList.remove('hidden');

    const isAdmin = sess.role === 'admin';
    adminBtns.forEach((el) => el.classList.toggle('hidden', !isAdmin));

    if (subBadge) {
      if (isAdmin) {
        subBadge.textContent = '🛡️ ADMIN';
        subBadge.className = 'sub-pill sub-admin';
      } else if (sess.plan_key === 'lifetime') {
        subBadge.textContent = '👑 VIP À VIE';
        subBadge.className = 'sub-pill sub-vip';
      } else {
        const left = daysRemaining(sess.expires_at);
        const icon = sess.plan_key === 'trial' ? '⏳' : '⭐';
        subBadge.textContent = `${icon} ${sess.plan_key === 'trial' ? 'Essai' : 'Abo'} : ${left}j`;
        subBadge.className = `sub-pill ${left <= 2 ? 'sub-warn' : 'sub-active'}`;
      }
      subBadge.title = sess.code ? `Code actif : ${sess.code}` : 'Session Administrateur';
    }

    if (isAdmin) {
      renderAdminPanel();
    }
  }

  function renderGateScreen() {
    clearGateError();
    const devId = getOrCreateDeviceId();
    const trialCode = getDeviceTrialCode();
    const trialRec = getTrialRecord();

    const devEl = document.getElementById('gateDeviceId');
    if (devEl) devEl.textContent = devId;

    const trialCodeEl = document.getElementById('gateTrialCode');
    if (trialCodeEl) trialCodeEl.textContent = trialCode;

    const trialBtn = document.getElementById('btnActivateTrial');
    const trialNote = document.getElementById('gateTrialNote');
    if (trialRec && trialRec.used) {
      const expired = Date.now() >= trialRec.expires_at;
      if (expired) {
        trialBtn.disabled = true;
        trialBtn.textContent = '⏳ Essai 7 jours expiré sur cet appareil';
        trialNote.textContent = 'Votre essai gratuit est terminé. Choisissez un abonnement ci-dessous et entrez votre code d’activation.';
      } else {
        const left = daysRemaining(trialRec.expires_at);
        trialBtn.disabled = false;
        trialBtn.textContent = `▶ Reprendre l'essai (${left}j restants)`;
        trialNote.textContent = `Essai déjà démarré sur cet appareil (${left} jour(s) restant(s)).`;
      }
    } else {
      trialBtn.disabled = false;
      trialBtn.textContent = `🎁 Activer mon Essai Gratuit (${appConfig.trial_days || 7} jours)`;
      trialNote.textContent = '1 code gratuit unique généré automatiquement pour cet appareil — sans carte bancaire.';
    }

    renderPricingEverywhere();
  }

  function renderPricingEverywhere() {
    const plansGrid = document.getElementById('gatePlansGrid');
    const payBox = document.getElementById('gatePaymentInfo');
    if (!plansGrid) return;

    const p = appConfig.plans || DEFAULT_CONFIG.plans;
    const pay = appConfig.payment_info || DEFAULT_CONFIG.payment_info;

    const list = [
      { key: 'monthly', ...p.monthly },
      { key: 'annual', ...p.annual },
      { key: 'lifetime', ...p.lifetime },
    ];

    plansGrid.innerHTML = list.map((pl) => {
      const waText = encodeURIComponent(
        `Bonjour, je souhaite acheter "${pl.label}" Bet261 Quant Pro (${formatMga(pl.price_mga)}) pour mon appareil ${getOrCreateDeviceId()}.`
      );
      const waLink = pay.whatsapp
        ? `https://wa.me/${pay.whatsapp.replace(/[^0-9]/g, '')}?text=${waText}`
        : '';

      return `
        <div class="plan-card ${pl.key === 'annual' ? 'featured' : ''}">
          <div class="plan-top">
            <span class="plan-name">${escapeHtml(pl.label)}</span>
            <span class="badge ${pl.key === 'lifetime' ? 'badge-aplus' : (pl.key === 'annual' ? 'badge-a' : 'badge-bplus')}">${escapeHtml(pl.badge || '')}</span>
          </div>
          <div class="plan-price mono">${formatMga(pl.price_mga)}</div>
          <div class="plan-desc">${escapeHtml(pl.description || '')}</div>
          ${waLink
            ? `<a class="btn btn-secondary" style="width:100%; margin-top:8px;" href="${waLink}" target="_blank" rel="noopener noreferrer">💬 Commander (${formatMga(pl.price_mga)})</a>`
            : `<button class="btn btn-secondary btn-select-plan-info" data-plan="${escapeHtml(pl.label)}" data-price="${formatMga(pl.price_mga)}" style="width:100%; margin-top:8px;">💳 Choisir ce forfait</button>`}
        </div>`;
    }).join('');

    plansGrid.querySelectorAll('.btn-select-plan-info').forEach((b) => {
      b.addEventListener('click', () => {
        toast(`Payez ${b.dataset.price} via Mobile Money puis saisissez votre code reçu.`);
        document.getElementById('licenseCodeInput')?.focus();
      });
    });

    if (payBox) {
      payBox.innerHTML = `
        <div><strong>Paiement Madagascar :</strong> MVola <code>${escapeHtml(pay.mvola || '—')}</code> • Orange Money <code>${escapeHtml(pay.orange_money || '—')}</code> • Airtel <code>${escapeHtml(pay.airtel_money || '—')}</code></div>
        <div style="margin-top:4px; color:var(--text-muted);">${escapeHtml(pay.note || '')}</div>`;
    }
  }

  // ------------------------------------------------------------------------
  // Admin Panel (Prices in Ar, Signed Code Generator, History, GitHub Sync)
  // ------------------------------------------------------------------------
  function renderAdminPanel() {
    const p = appConfig.plans || DEFAULT_CONFIG.plans;
    const pay = appConfig.payment_info || DEFAULT_CONFIG.payment_info;

    const mEl = document.getElementById('admPriceMonthly');
    const yEl = document.getElementById('admPriceAnnual');
    const lEl = document.getElementById('admPriceLifetime');
    const tEl = document.getElementById('admTrialDays');

    if (mEl) mEl.value = p.monthly.price_mga;
    if (yEl) yEl.value = p.annual.price_mga;
    if (lEl) lEl.value = p.lifetime.price_mga;
    if (tEl) tEl.value = appConfig.trial_days || 7;

    const mvEl = document.getElementById('admPayMvola');
    const omEl = document.getElementById('admPayOrange');
    const amEl = document.getElementById('admPayAirtel');
    const waEl = document.getElementById('admPayWhatsapp');
    if (mvEl) mvEl.value = pay.mvola || '';
    if (omEl) omEl.value = pay.orange_money || '';
    if (amEl) amEl.value = pay.airtel_money || '';
    if (waEl) waEl.value = pay.whatsapp || '';

    const ghEl = document.getElementById('admGhToken');
    if (ghEl) ghEl.value = localStorage.getItem(AUTH_KEYS.GH_TOKEN) || '';

    renderAdminCodesTable();
  }

  function renderAdminCodesTable() {
    const tbody = document.getElementById('admCodesBody');
    if (!tbody) return;
    const log = getCodesLog();
    const revoked = new Set(getRevokedCodes());

    if (!log.length) {
      tbody.innerHTML = `<tr><td colspan="4" style="text-align:center; color:var(--text-muted); padding:16px;">Aucun code généré pour le moment.</td></tr>`;
      return;
    }

    tbody.innerHTML = log.map((entry, idx) => {
      const isRev = revoked.has(entry.code);
      return `
        <tr>
          <td>
            <div class="mono" style="font-weight:800; font-size:12px; color:${isRev ? 'var(--red-bright)' : 'var(--emerald-bright)'};">${escapeHtml(entry.code)}</div>
            <div style="font-size:11px; color:var(--text-secondary);">${escapeHtml(entry.client || 'Client anonyme')} • ${escapeHtml(entry.created_at)}</div>
          </td>
          <td>
            <span class="badge ${entry.plan_key === 'lifetime' ? 'badge-aplus' : (entry.plan_key === 'annual' ? 'badge-a' : 'badge-bplus')}">${escapeHtml(entry.plan_label)}</span>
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
        renderAdminCodesTable();
        toast(i >= 0 ? '♻️ Code réactivé' : '🚫 Code révoqué localement');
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
    const contentStr = JSON.stringify(appConfig, null, 2);
    const b64 = btoa(unescape(encodeURIComponent(contentStr)));

    const putResp = await fetch(apiUrl, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        message: `chore(admin): update subscription prices in MGA`,
        content: b64,
        sha: fileData.sha,
        branch: 'main',
      }),
    });
    if (!putResp.ok) throw new Error(`Écriture GitHub impossible (${putResp.status})`);
    return true;
  }

  // ------------------------------------------------------------------------
  // Bind Gate & Admin UI Events
  // ------------------------------------------------------------------------
  function initAuthEvents() {
    // Gate mode tabs: Client (Essai / Code) vs Admin Login
    document.querySelectorAll('.gate-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        clearGateError();
        document.querySelectorAll('.gate-tab').forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        const mode = tab.dataset.gateTab;
        document.getElementById('gateClientPanel').classList.toggle('hidden', mode !== 'client');
        document.getElementById('gateAdminPanel').classList.toggle('hidden', mode !== 'admin');
      });
    });

    // Free Trial Activation (1 week per device)
    document.getElementById('btnActivateTrial')?.addEventListener('click', activateFreeTrial);
    document.getElementById('btnCopyTrialCode')?.addEventListener('click', () => {
      const code = getDeviceTrialCode();
      navigator.clipboard?.writeText(code);
      toast(`📋 Code essai copié : ${code}`);
    });

    // Paid License Code Activation
    document.getElementById('btnActivateCode')?.addEventListener('click', () => {
      clearGateError();
      const val = document.getElementById('licenseCodeInput')?.value || '';
      activatePaidCode(val);
    });

    // Admin Login Form
    document.getElementById('adminLoginForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      clearGateError();
      const user = document.getElementById('adminLoginInput')?.value || '';
      const pass = document.getElementById('adminPasswordInput')?.value || '';
      if (verifyAdminLogin(user, pass)) {
        saveSession({
          role: 'admin',
          plan_key: 'admin',
          plan_label: 'Administrateur',
          activated_at: Date.now(),
          expires_at: Date.now() + 365 * 24 * 60 * 60 * 1000,
        });
        document.getElementById('adminPasswordInput').value = '';
        applyAccessState();
        toast('🛡️ Connexion Administrateur réussie');
      } else {
        showGateError('Identifiant ou mot de passe administrateur incorrect.');
      }
    });

    // Click on subscription status badge in header -> open renewal / switch account modal or gate
    document.getElementById('subStatusBadge')?.addEventListener('click', () => {
      const sess = getSession();
      if (sess && sess.role === 'admin') {
        document.querySelector('[data-view="admin"]')?.click();
      } else {
        const msg = sess
          ? `Forfait actif : ${sess.plan_label}\nCode : ${sess.code || '—'}\nAppareil : ${getOrCreateDeviceId()}\n\nVoulez-vous changer de code / accéder à l'écran d'abonnement ?`
          : 'Ouvrir l’écran d’accès ?';
        if (window.confirm(msg)) {
          document.getElementById('accessGate').classList.remove('hidden');
          document.getElementById('appShell').classList.add('hidden');
          renderGateScreen();
        }
      }
    });

    // Admin: Save Prices & Payment Info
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
      renderPricingEverywhere();
      toast('💾 Tarifs en Ariary enregistrés !');
    });

    // Admin: Publish Prices to GitHub Pages (optional token)
    document.getElementById('btnAdmPublishGh')?.addEventListener('click', async () => {
      const token = (document.getElementById('admGhToken')?.value || '').trim();
      if (!token) {
        // Fallback: download app_config.json so admin can upload it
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
        toast('🚀 Tarifs publiés en direct sur GitHub Pages pour tous les appareils !');
      } catch (err) {
        toast(`❌ Erreur publication : ${err.message}`);
      }
    });

    // Admin: Generate Signed License Code
    document.getElementById('btnAdmGenCode')?.addEventListener('click', () => {
      const planKey = document.getElementById('admGenPlan').value;
      const client = (document.getElementById('admGenClient').value || '').trim();
      const code = generateLicenseCode(planKey);
      const planInfo = planKey === 'trial'
        ? { label: `Essai ${appConfig.trial_days || 7}j`, price_mga: 0 }
        : appConfig.plans[planKey];

      const outBox = document.getElementById('admGeneratedBox');
      const outCode = document.getElementById('admGeneratedCode');
      outCode.textContent = code;
      outBox.classList.remove('hidden');

      const log = getCodesLog();
      log.unshift({
        code,
        plan_key: planKey,
        plan_label: planInfo.label,
        price_mga: planInfo.price_mga,
        client: client || 'Client',
        created_at: new Date().toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }),
      });
      saveCodesLog(log.slice(0, 100));
      renderAdminCodesTable();
      navigator.clipboard?.writeText(code).catch(() => {});
      toast(`🔑 Code généré & copié : ${code}`);
    });

    document.getElementById('btnAdmCopyGenerated')?.addEventListener('click', () => {
      const code = document.getElementById('admGeneratedCode').textContent;
      navigator.clipboard?.writeText(code);
      toast(`📋 Code copié : ${code}`);
    });

    // Admin: Change Admin Password (local override)
    document.getElementById('btnAdmChangePass')?.addEventListener('click', () => {
      const newLogin = (document.getElementById('admNewLogin')?.value || 'admin').trim().toLowerCase();
      const newPass = (document.getElementById('admNewPass')?.value || '').trim();
      if (newPass.length < 6) {
        toast('⚠️ Mot de passe trop court (6 caractères min.)');
        return;
      }
      const newHash = sha256Hex(`b261_adm|${newLogin}|${newPass}`);
      localStorage.setItem(AUTH_KEYS.ADMIN_CRED, newHash);
      document.getElementById('admNewPass').value = '';
      toast(`🔐 Nouveaux identifiants enregistrés (${newLogin})`);
    });

    // Admin: Logout / Preview Client Paywall
    document.getElementById('btnAdmPreviewGate')?.addEventListener('click', () => {
      document.getElementById('accessGate').classList.remove('hidden');
      document.getElementById('appShell').classList.add('hidden');
      renderGateScreen();
    });

    document.getElementById('btnAdmLogout')?.addEventListener('click', () => {
      clearSession();
      applyAccessState();
      toast('🔒 Déconnecté du mode Admin');
    });
  }

  // Expose tiny verification API for tests
  window.Bet261Auth = {
    sha256Hex,
    generateLicenseCode,
    validateLicenseCode,
    getDeviceTrialCode,
    verifyAdminLogin,
  };

  initAuthEvents();
  syncRemoteConfig();
  applyAccessState();
})();

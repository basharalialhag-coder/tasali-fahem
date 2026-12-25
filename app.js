(() => {
  'use strict';

  const STORAGE_KEY = 'tasali_fahem_data_v1';
  const SYNC_KEY = 'tasali_fahem_sync_v1';
  const PENDING_KEY = 'tasali_fahem_pending_v1';
  const AUTH_KEY = 'tasali_fahem_auth_v1';
  const SESSION_KEY = 'tasali_fahem_session_v1';
  const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

  const FIXED_CATS = {
    rent: { label: 'الإيجار', order: 1 },
    workers: { label: 'العمال والرواتب', order: 2 },
    utility: { label: 'الكهرباء والفواتير', order: 3 },
    other: { label: 'تكاليف ثابتة أخرى', order: 4 }
  };

  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  function loadAuthConfig() {
    const saved = safeGet(AUTH_KEY);
    if (saved && Array.isArray(saved.users) && saved.users.length) {
      return {
        storeName: String(saved.storeName || 'تسالي فاهم'),
        users: saved.users.map(u => ({
          id: String(u.id || uid()),
          username: String(u.username || 'bashar'),
          password: String(u.password || '0709'),
          role: u.role === 'admin' ? 'admin' : 'user',
          canEdit: u.role === 'admin' ? true : Boolean(u.canEdit),
          bioCredId: String(u.bioCredId || '')
        }))
      };
    }
    // Migrate legacy single-user format cleanly
    const adminUser = {
      id: 'admin_bashar',
      username: String(saved?.username || 'bashar'),
      password: String(saved?.password || '0709'),
      role: 'admin',
      canEdit: true,
      bioCredId: String(saved?.bioCredId || '')
    };
    const init = { storeName: String(saved?.storeName || 'تسالي فاهم'), users: [adminUser] };
    safeSet(AUTH_KEY, init);
    return init;
  }

  function inferFixedCategory(f) {
    if (f && f.category && FIXED_CATS[f.category]) return f.category;
    const n = String(f?.name || '');
    if (n.includes('إيجار') || n.includes('ايجار')) return 'rent';
    if (n.includes('راتب') || n.includes('رواتب') || n.includes('عامل') || n.includes('عمال')) return 'workers';
    if (n.includes('كهرباء') || n.includes('ماء') || n.includes('نت') || n.includes('غاز') || n.includes('فاتور')) return 'utility';
    return 'other';
  }

  function todayISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function monthOf(iso) { return String(iso || '').slice(0, 7); }

  function shiftMonth(mk, delta) {
    const [y, m] = mk.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }

  function formatMonth(mk) {
    const [y, m] = mk.split('-').map(Number);
    return `${MONTHS[m - 1]} ${y}`;
  }

  function formatDay(iso) {
    const parts = String(iso).split('-').map(Number);
    if (parts.length !== 3) return iso;
    return `${parts[2]} ${MONTHS[parts[1] - 1]}`;
  }

  function money(n) {
    const v = Number(n) || 0;
    const abs = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
    return v < 0 ? `-${abs} ر.س` : `${abs} ر.س`;
  }

  function uid() {
    return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function esc(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function cleanDbUrl(url) {
    return String(url || '').trim().replace(/\/+$/, '').replace(/\.json$/i, '');
  }

  function cleanCode(code) {
    return String(code || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  }

  function generateCode() {
    const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
    let out = 'tf-';
    for (let i = 0; i < 10; i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
  }

  function makeDemo() {
    const t = todayISO();
    const mk = monthOf(t);
    const day = new Date().getDate();
    const entries = [];
    for (let i = Math.max(1, day - 4); i <= day; i++) {
      const iso = `${mk}-${String(i).padStart(2, '0')}`;
      entries.push({ id: `demo_i_${i}`, date: iso, type: 'income', amount: 750 + (i % 4) * 120, note: 'مبيعات اليوم', updatedAt: Date.now() });
      entries.push({ id: `demo_e_${i}`, date: iso, type: 'expense', amount: 220 + (i % 3) * 65, note: i % 2 === 0 ? 'بطاطس وزيت' : 'شيبس وصوصات وعلب', updatedAt: Date.now() });
    }
    return {
      isDemo: true,
      entries,
      fixed: [
        { id: 'demo_f1', name: 'إيجار المحل', amount: 4000, updatedAt: Date.now() },
        { id: 'demo_f2', name: 'رواتب', amount: 2200, updatedAt: Date.now() },
        { id: 'demo_f3', name: 'كهرباء', amount: 600, updatedAt: Date.now() },
        { id: 'demo_f4', name: 'نت', amount: 150, updatedAt: Date.now() }
      ]
    };
  }

  function makeEmpty() {
    return { isDemo: false, entries: [], fixed: [] };
  }

  function safeGet(key) {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
  }

  function safeSet(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
      return true;
    } catch {
      return false;
    }
  }

  // Load initial sync config (URL query > localStorage > config.js)
  function loadSyncConfig() {
    const params = new URLSearchParams(window.location.search);
    const qDb = cleanDbUrl(params.get('db'));
    const qCode = cleanCode(params.get('code'));
    if (qDb && qCode) {
      const cfg = { dbUrl: qDb, syncCode: qCode };
      safeSet(SYNC_KEY, cfg);
      // Clean URL so it stays neat after auto-pairing
      window.history.replaceState({}, document.title, window.location.pathname);
      setTimeout(() => toast('تم ربط المزامنة مع الجوال الثاني تلقائياً!'), 350);
      return cfg;
    }
    const saved = safeGet(SYNC_KEY);
    if (saved && saved.dbUrl && saved.syncCode) {
      return { dbUrl: cleanDbUrl(saved.dbUrl), syncCode: cleanCode(saved.syncCode) };
    }
    const fileCfg = window.TASALI_SYNC_CONFIG || {};
    if (fileCfg.dbUrl && fileCfg.syncCode) {
      return { dbUrl: cleanDbUrl(fileCfg.dbUrl), syncCode: cleanCode(fileCfg.syncCode) };
    }
    return { dbUrl: '', syncCode: '' };
  }

  function loadData() {
    const saved = safeGet(STORAGE_KEY);
    if (saved && Array.isArray(saved.entries) && Array.isArray(saved.fixed)) return saved;
    const syncActive = syncConfig.dbUrl && syncConfig.syncCode;
    const init = syncActive ? makeEmpty() : makeDemo();
    safeSet(STORAGE_KEY, init);
    return init;
  }

  let syncConfig = loadSyncConfig();
  let state = loadData();
  let pendingOps = safeGet(PENDING_KEY) || {}; // { "entries/id": { op: "put"|"del", data }, ... }
  let syncStatus = isSyncConfigured() ? 'pending' : 'local'; // local | online | pending | error
  let syncTimer = null;
  let isSyncing = false;

  let activeMonth = monthOf(todayISO());
  let entryType = 'income';
  let detailView = 'daily';
  let editingId = null;
  let editType = 'income';
  let pendingConfirm = null;
  let deferredInstallPrompt = null;
  let authConfig = loadAuthConfig();
  let fixedCategory = 'rent';
  let editingFixedId = null;
  let pendingEntryImage = '';
  let pendingEditImage = '';
  let toastTimer = null;

  function compressImage(file, maxSide = 900, quality = 0.68) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          let { width, height } = img;
          if (width > maxSide || height > maxSide) {
            if (width >= height) {
              height = Math.round((height * maxSide) / width);
              width = maxSide;
            } else {
              width = Math.round((width * maxSide) / height);
              height = maxSide;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.onerror = reject;
        img.src = String(reader.result);
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function openImageModal(src, title) {
    document.getElementById('imageModalTitle').textContent = title || 'الصورة المرفقة';
    document.getElementById('imageModalImg').src = src;
    document.getElementById('imageModal').classList.remove('hidden');
  }

  function bufToB64Url(buf) {
    const bytes = new Uint8Array(buf);
    let bin = '';
    bytes.forEach(b => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function b64UrlToBuf(str) {
    const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
    const b64 = (str + pad).replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr.buffer;
  }

  function isWebAuthnSupported() {
    return Boolean(window.PublicKeyCredential && navigator.credentials && window.isSecureContext);
  }

  function getCurrentUser() {
    let uidSession = '';
    try { uidSession = sessionStorage.getItem(SESSION_KEY) || ''; } catch {}
    if (!uidSession) return null;
    if (uidSession === 'unlocked') return authConfig.users[0] || null;
    return authConfig.users.find(u => u.id === uidSession) || null;
  }

  function isCurrentUserAdmin() {
    const u = getCurrentUser();
    return Boolean(u && u.role === 'admin');
  }

  function canCurrentUserEdit() {
    const u = getCurrentUser();
    return Boolean(u && (u.role === 'admin' || u.canEdit));
  }

  function applyStoreBrand() {
    const name = authConfig.storeName || 'تسالي فاهم';
    const user = getCurrentUser();
    const appTitle = document.getElementById('appStoreTitle');
    const authTitle = document.getElementById('authStoreTitle');
    const headerUser = document.getElementById('headerUsername');
    if (appTitle) appTitle.textContent = name;
    if (authTitle) authTitle.textContent = name;
    if (headerUser) headerUser.textContent = user ? user.username : (authConfig.users[0]?.username || 'bashar');
    document.title = `${name} — حساب البوفيه`;
  }

  function applyPermissionsUI() {
    const canEdit = canCurrentUserEdit();
    const isAdmin = isCurrentUserAdmin();
    document.getElementById('viewerOnlyNote').classList.toggle('hidden', canEdit);

    // Daily entry form & fixed cost builder
    const dailyCard = document.querySelector('.forms-grid .card:first-child');
    if (dailyCard) dailyCard.classList.toggle('hidden', !canEdit);
    const fixedBuilder = document.querySelector('.fixed-builder');
    if (fixedBuilder) fixedBuilder.classList.toggle('hidden', !canEdit);
    const formsGrid = document.querySelector('.forms-grid');
    if (formsGrid) {
      formsGrid.style.gridTemplateColumns = canEdit ? '' : '1fr';
    }

    // Footer destructive/import buttons & sync pill
    document.getElementById('resetBtn').classList.toggle('hidden', !canEdit);
    const importLabel = document.getElementById('importJsonInput')?.closest('label');
    if (importLabel) importLabel.classList.toggle('hidden', !canEdit);
    document.getElementById('clearDemoBtn').classList.toggle('hidden', !canEdit);
    document.getElementById('openSyncBtn').classList.toggle('hidden', !isAdmin);
  }

  function isUnlocked() {
    return Boolean(getCurrentUser());
  }

  function unlockApp(userId) {
    const target = userId ? authConfig.users.find(u => u.id === userId) : getCurrentUser();
    if (!target) return;
    try { sessionStorage.setItem(SESSION_KEY, target.id); } catch {}
    document.getElementById('authScreen').classList.add('hidden');
    document.getElementById('appShell').classList.remove('hidden');
    document.getElementById('authError').classList.add('hidden');
    document.getElementById('loginPassword').value = '';
    applyStoreBrand();
    applyPermissionsUI();
    render();
    startSyncLoop();
  }

  function lockApp() {
    try { sessionStorage.removeItem(SESSION_KEY); } catch {}
    clearInterval(syncTimer);
    document.getElementById('profileModal').classList.add('hidden');
    document.getElementById('appShell').classList.add('hidden');
    document.getElementById('authScreen').classList.remove('hidden');
    document.getElementById('loginPassword').value = '';
    document.getElementById('authError').classList.add('hidden');
    updateAuthScreenUI();
  }

  function updateAuthScreenUI() {
    const bioBtn = document.getElementById('biometricLoginBtn');
    const bioTxt = document.getElementById('biometricBtnText');
    if (!bioBtn || !bioTxt) return;
    const hasAnyBio = authConfig.users.some(u => Boolean(u.bioCredId));
    bioTxt.textContent = hasAnyBio ? 'الدخول ببصمة اليد' : 'الدخول ببصمة اليد (يتطلب التفعيل أولاً)';
  }

  function renderUsersList() {
    const listEl = document.getElementById('usersList');
    if (!listEl) return;
    const others = authConfig.users.filter(u => u.role !== 'admin');
    if (!others.length) {
      listEl.innerHTML = `<div class="helper-note">لا يوجد مستخدمون إضافيون بعد. يمكنك إضافة مستخدم بالأسفل.</div>`;
      return;
    }
    listEl.innerHTML = others.map(u => `
      <div class="user-row">
        <div style="min-width:0;">
          <div style="font-weight:800; font-size:0.88rem;">${esc(u.username)}</div>
          <span class="role-badge ${u.canEdit ? 'can-edit' : ''}">${u.canEdit ? 'تعديل وإضافة' : 'مشاهدة فقط'}</span>
        </div>
        <div style="display:flex; align-items:center; gap:5px; flex-shrink:0;">
          <button type="button" class="chip-btn" data-toggle-user="${esc(u.id)}" style="padding:4px 8px;">${u.canEdit ? 'اجعله مشاهدة' : 'فعّل التعديل'}</button>
          <button type="button" class="icon-btn" data-del-user="${esc(u.id)}" aria-label="حذف">✕</button>
        </div>
      </div>
    `).join('');

    listEl.querySelectorAll('[data-toggle-user]').forEach(btn => {
      btn.addEventListener('click', () => {
        const u = authConfig.users.find(x => x.id === btn.dataset.toggleUser);
        if (!u) return;
        u.canEdit = !u.canEdit;
        safeSet(AUTH_KEY, authConfig);
        syncUsersToCloud();
        renderUsersList();
        toast(u.canEdit ? `تم منح ${u.username} صلاحية التعديل` : `تم تحويل ${u.username} للمشاهدة فقط`);
      });
    });

    listEl.querySelectorAll('[data-del-user]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.delUser;
        authConfig.users = authConfig.users.filter(x => x.id !== id);
        safeSet(AUTH_KEY, authConfig);
        syncUsersToCloud();
        renderUsersList();
        toast('تم حذف المستخدم');
      });
    });
  }

  function updateProfileModalUI() {
    const user = getCurrentUser();
    if (!user) return;
    const isAdmin = user.role === 'admin';
    document.getElementById('profileStoreName').value = authConfig.storeName || 'تسالي فاهم';
    document.getElementById('profileStoreName').disabled = !isAdmin;
    document.getElementById('profileUsername').value = user.username;
    document.getElementById('profileUsername').disabled = !isAdmin;
    document.getElementById('profileNewPassword').value = '';
    document.getElementById('profileDisplayName').textContent = user.username;
    document.getElementById('profileAvatar').textContent = user.username.slice(0, 1).toUpperCase();

    const bioTxt = document.getElementById('bioStatusText');
    const remBtn = document.getElementById('removeBioBtn');
    const bannerSub = document.getElementById('profileBioStatus');
    const roleText = isAdmin ? 'حساب المدير' : (user.canEdit ? 'صلاحية تعديل' : 'مشاهدة فقط');

    if (user.bioCredId) {
      bioTxt.textContent = 'البصمة مفعلة وجاهزة للدخول السريع';
      bannerSub.textContent = `${roleText} • البصمة مفعلة`;
      remBtn.classList.remove('hidden');
    } else {
      bioTxt.textContent = isWebAuthnSupported()
        ? 'غير مفعلة بعد — اضغط لتفعيل بصمة اليد أو الوجه'
        : 'متوفرة عند فتح التطبيق عبر HTTPS على الجوال';
      bannerSub.textContent = `${roleText} • دخول بكلمة السر`;
      remBtn.classList.add('hidden');
    }

    document.getElementById('adminUsersSection').classList.toggle('hidden', !isAdmin);
    if (isAdmin) renderUsersList();
  }

  async function registerBiometric() {
    const user = getCurrentUser();
    if (!user) return;
    if (!isWebAuthnSupported()) {
      toast('البصمة تتطلب فتح التطبيق عبر HTTPS على جهاز يدعم البصمة');
      return;
    }
    try {
      const challenge = crypto.getRandomValues(new Uint8Array(32));
      const userId = crypto.getRandomValues(new Uint8Array(16));
      const cred = await navigator.credentials.create({
        publicKey: {
          challenge,
          rp: { name: authConfig.storeName || 'تسالي فاهم' },
          user: {
            id: userId,
            name: user.username,
            displayName: user.username
          },
          pubKeyCredParams: [
            { type: 'public-key', alg: -7 },
            { type: 'public-key', alg: -257 }
          ],
          authenticatorSelection: {
            authenticatorAttachment: 'platform',
            userVerification: 'required',
            residentKey: 'preferred'
          },
          timeout: 60000
        }
      });
      if (cred && cred.rawId) {
        user.bioCredId = bufToB64Url(cred.rawId);
        safeSet(AUTH_KEY, authConfig);
        updateProfileModalUI();
        updateAuthScreenUI();
        toast('تم تفعيل بصمة اليد بنجاح!');
      }
    } catch {
      toast('لم تكتمل عملية تسجيل البصمة');
    }
  }

  async function loginWithBiometric() {
    const errBox = document.getElementById('authError');
    errBox.classList.add('hidden');
    if (!isWebAuthnSupported()) {
      errBox.textContent = 'البصمة متاحة فقط عبر رابط HTTPS على جهاز يدعم البصمة. استخدم كلمة السر.';
      errBox.classList.remove('hidden');
      return;
    }
    const typedName = document.getElementById('loginUsername').value.trim().toLowerCase();
    let target = typedName
      ? authConfig.users.find(u => u.username.toLowerCase() === typedName && u.bioCredId)
      : authConfig.users.find(u => Boolean(u.bioCredId));

    if (!target) {
      errBox.textContent = 'سجل دخولك أولاً باسم المستخدم وكلمة السر ثم فعّل البصمة من الصفحة الشخصية.';
      errBox.classList.remove('hidden');
      return;
    }
    try {
      const challenge = crypto.getRandomValues(new Uint8Array(32));
      const assertion = await navigator.credentials.get({
        publicKey: {
          challenge,
          allowCredentials: [{ type: 'public-key', id: b64UrlToBuf(target.bioCredId) }],
          userVerification: 'required',
          timeout: 60000
        }
      });
      if (assertion) {
        unlockApp(target.id);
        toast(`أهلاً بك يا ${target.username}`);
      }
    } catch {
      errBox.textContent = 'تعذر التحقق من البصمة، حاول مرة أخرى أو أدخل كلمة السر.';
      errBox.classList.remove('hidden');
    }
  }

  function isSyncConfigured() {
    return Boolean(syncConfig.dbUrl && syncConfig.syncCode);
  }

  function basePath() {
    return `${syncConfig.dbUrl}/shops/${encodeURIComponent(syncConfig.syncCode)}`;
  }

  function saveLocal() {
    const ok = safeSet(STORAGE_KEY, state);
    const badge = document.getElementById('saveStatus');
    if (badge) {
      if (!ok) badge.textContent = 'تنبيه: تعذر الحفظ المحلي';
      else if (isSyncConfigured() && syncStatus === 'online') badge.textContent = 'محفوظ ومتزامن بين الجوالين';
      else if (isSyncConfigured()) badge.textContent = 'محفوظ محلياً • بانتظار المزامنة';
      else badge.textContent = 'محفوظ تلقائياً على هذا الجوال';
    }
  }

  function savePending() {
    safeSet(PENDING_KEY, pendingOps);
  }

  function updateSyncUI() {
    const dot = document.getElementById('syncDot');
    const lbl = document.getElementById('syncLabel');
    const shareBox = document.getElementById('shareBox');

    dot.className = 'sync-dot';
    if (!isSyncConfigured()) {
      lbl.textContent = 'محلي فقط • اضغط للربط';
      shareBox.classList.add('hidden');
    } else {
      shareBox.classList.remove('hidden');
      const pCount = Object.keys(pendingOps).length;
      if (syncStatus === 'online' && pCount === 0) {
        dot.classList.add('online');
        lbl.textContent = 'متزامن بين الجوالين';
      } else if (syncStatus === 'error') {
        dot.classList.add('error');
        lbl.textContent = 'تعذر الاتصال • اضغط للمراجعة';
      } else {
        dot.classList.add('pending');
        lbl.textContent = pCount > 0 ? `بانتظار الرفع (${pCount})` : 'جاري المزامنة...';
      }
    }
    saveLocal();
  }

  // Queue a conflict-free per-item sync operation
  function queueOp(collection, id, op, data) {
    if (!isSyncConfigured()) return;
    pendingOps[`${collection}/${id}`] = { op, data: data || null, ts: Date.now() };
    savePending();
    syncStatus = 'pending';
    updateSyncUI();
    flushAndPull();
  }

  async function flushPendingOps() {
    const keys = Object.keys(pendingOps);
    for (const key of keys) {
      const item = pendingOps[key];
      const url = `${basePath()}/${key}.json`;
      const opts = item.op === 'del'
        ? { method: 'DELETE' }
        : {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(item.data)
          };
      const res = await fetch(url, opts);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      delete pendingOps[key];
      savePending();
    }
  }

  async function syncUsersToCloud() {
    if (!isSyncConfigured() || !navigator.onLine) return;
    try {
      const payload = {
        storeName: authConfig.storeName || 'تسالي فاهم',
        list: authConfig.users.map(u => ({
          id: u.id,
          username: u.username,
          password: u.password,
          role: u.role,
          canEdit: Boolean(u.canEdit)
        }))
      };
      await fetch(`${basePath()}/users.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    } catch {}
  }

  async function flushAndPull(showSuccessToast = false) {
    if (!isSyncConfigured() || isSyncing) return;
    if (!navigator.onLine) {
      syncStatus = 'pending';
      updateSyncUI();
      return;
    }
    isSyncing = true;
    try {
      await flushPendingOps();
      const res = await fetch(`${basePath()}.json`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const remote = await res.json();

      if (remote && typeof remote === 'object') {
        if (remote.users && Array.isArray(remote.users.list) && remote.users.list.length) {
          const localBioMap = new Map(authConfig.users.map(u => [u.id, u.bioCredId || '']));
          authConfig = {
            storeName: String(remote.users.storeName || authConfig.storeName || 'تسالي فاهم'),
            users: remote.users.list.map(u => ({
              id: String(u.id),
              username: String(u.username),
              password: String(u.password),
              role: u.role === 'admin' ? 'admin' : 'user',
              canEdit: u.role === 'admin' ? true : Boolean(u.canEdit),
              bioCredId: localBioMap.get(String(u.id)) || ''
            }))
          };
          safeSet(AUTH_KEY, authConfig);
          applyStoreBrand();
          applyPermissionsUI();
        }

        const remoteEntries = remote.entries && typeof remote.entries === 'object'
          ? Object.values(remote.entries).filter(x => x && x.id)
          : [];
        const remoteFixed = remote.fixed && typeof remote.fixed === 'object'
          ? Object.values(remote.fixed).filter(x => x && x.id)
          : [];

        // Preserve any ops queued while fetch was in flight
        const entryMap = new Map(remoteEntries.map(e => [e.id, e]));
        const fixedMap = new Map(remoteFixed.map(f => [f.id, f]));
        Object.entries(pendingOps).forEach(([k, op]) => {
          const [col, id] = k.split('/');
          const target = col === 'entries' ? entryMap : fixedMap;
          if (op.op === 'del') target.delete(id);
          else if (op.data) target.set(id, op.data);
        });

        const nextEntries = Array.from(entryMap.values());
        const nextFixed = Array.from(fixedMap.values());

        const changed = JSON.stringify(state.entries) !== JSON.stringify(nextEntries)
          || JSON.stringify(state.fixed) !== JSON.stringify(nextFixed)
          || state.isDemo;

        if (changed) {
          state = { isDemo: false, entries: nextEntries, fixed: nextFixed };
          saveLocal();
          render();
        }
      } else {
        // Cloud is empty: if we have non-demo local entries, push them once
        if (!state.isDemo && (state.entries.length || state.fixed.length)) {
          await pushAllLocalToCloud();
        }
      }

      syncStatus = 'online';
      updateSyncUI();
      if (showSuccessToast) toast('تم التحديث والمزامنة بنجاح');
    } catch (err) {
      syncStatus = navigator.onLine ? 'error' : 'pending';
      updateSyncUI();
    } finally {
      isSyncing = false;
    }
  }

  async function pushAllLocalToCloud() {
    const entriesObj = {};
    state.entries.forEach(e => { entriesObj[e.id] = e; });
    const fixedObj = {};
    state.fixed.forEach(f => { fixedObj[f.id] = f; });
    const usersPayload = {
      storeName: authConfig.storeName || 'تسالي فاهم',
      list: authConfig.users.map(u => ({
        id: u.id,
        username: u.username,
        password: u.password,
        role: u.role,
        canEdit: Boolean(u.canEdit)
      }))
    };
    const res = await fetch(`${basePath()}.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entries: entriesObj, fixed: fixedObj, users: usersPayload, updatedAt: Date.now() })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  }

  function startSyncLoop() {
    clearInterval(syncTimer);
    if (!isSyncConfigured()) return;
    flushAndPull();
    syncTimer = setInterval(() => {
      if (document.visibilityState === 'visible') flushAndPull();
    }, 5000);
  }

  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2400);
  }

  function confirmAction(msg, fn) {
    document.getElementById('confirmMsg').textContent = msg;
    pendingConfirm = fn;
    document.getElementById('confirmModal').classList.remove('hidden');
  }

  function render() {
    document.getElementById('monthLabel').textContent = formatMonth(activeMonth);

    const monthEntries = state.entries.filter(e => monthOf(e.date) === activeMonth);
    const totalIncome = monthEntries.filter(e => e.type === 'income').reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const totalExpense = monthEntries.filter(e => e.type === 'expense').reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const totalFixed = state.fixed.reduce((s, f) => s + (Number(f.amount) || 0), 0);
    const profit = totalIncome - totalExpense - totalFixed;
    const isPos = profit >= 0;

    document.getElementById('summaryCards').innerHTML = `
      <div class="stat-card">
        <span class="stat-label">الدخل (المبيعات)</span>
        <span class="stat-value tabular c-income">${money(totalIncome)}</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">الخرج (المشتريات)</span>
        <span class="stat-value tabular c-expense">${money(totalExpense)}</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">التكاليف الثابتة</span>
        <span class="stat-value tabular c-fixed">${money(totalFixed)}</span>
      </div>
      <div class="stat-card ${isPos ? 'profit-pos' : 'profit-neg'}">
        <span class="stat-label">الربح الصافي</span>
        <span class="stat-value tabular ${isPos ? 'c-income' : 'c-expense'}">${money(profit)}</span>
      </div>
    `;

    document.getElementById('demoNote').classList.toggle('hidden', !state.isDemo);

    document.querySelectorAll('.type-btn').forEach(btn => {
      btn.className = 'seg-btn type-btn';
      if (btn.dataset.type === entryType) {
        btn.classList.add(entryType === 'income' ? 'active-income' : 'active-expense');
      }
    });

    // Fixed list (grouped & sorted by category)
    document.getElementById('fixedTotalBadge').textContent = `${money(totalFixed)} / شهر`;
    const fxWrap = document.getElementById('fixedList');
    if (!state.fixed.length) {
      fxWrap.innerHTML = `<div class="empty-state">أضف الإيجار السنوي، العمال ورواتبهم، الكهرباء أو أي تكلفة ثابتة من الأسفل.</div>`;
    } else {
      const grouped = { rent: [], workers: [], utility: [], other: [] };
      state.fixed.forEach(f => {
        const cat = inferFixedCategory(f);
        grouped[cat].push(f);
      });

      const groupHtml = Object.keys(FIXED_CATS)
        .sort((a, b) => FIXED_CATS[a].order - FIXED_CATS[b].order)
        .filter(cat => grouped[cat].length > 0)
        .map(cat => {
          const items = grouped[cat];
          const catSum = items.reduce((s, x) => s + (Number(x.amount) || 0), 0);
          return `
            <div class="fixed-group">
              <div class="fixed-group-title">
                <span>${FIXED_CATS[cat].label}</span>
                <span class="tabular">${money(catSum)}</span>
              </div>
              ${items.map(f => {
                let sub = '';
                if (cat === 'workers' && f.workerCount && f.workerSalary) {
                  sub = `${f.workerCount} عمال × ${money(f.workerSalary)} شهرياً`;
                } else if (f.billing === 'annual' && f.rawAmount) {
                  sub = `${money(f.rawAmount)} سنوياً ÷ 12`;
                }
                return `
                  <div class="fixed-item">
                    <div class="fixed-item-info">
                      <span class="fixed-name">${esc(f.name)}</span>
                      ${sub ? `<span class="fixed-sub tabular">${esc(sub)}</span>` : ''}
                    </div>
                    <div class="fixed-right">
                      <span class="fixed-amt tabular">${money(f.amount)}</span>
                      ${canCurrentUserEdit() ? `
                        <button type="button" class="chip-btn no-print" data-edit-fixed="${esc(f.id)}" style="padding:3px 8px; font-size:0.72rem;">تعديل</button>
                        <button type="button" class="icon-btn no-print" data-del-fixed="${esc(f.id)}" aria-label="حذف">✕</button>
                      ` : ''}
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `;
        }).join('');

      fxWrap.innerHTML = groupHtml;
      fxWrap.querySelectorAll('[data-edit-fixed]').forEach(btn => {
        btn.addEventListener('click', () => openEditFixed(btn.dataset.editFixed));
      });
      fxWrap.querySelectorAll('[data-del-fixed]').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.delFixed;
          state.fixed = state.fixed.filter(f => f.id !== id);
          saveLocal();
          queueOp('fixed', id, 'del');
          render();
          toast('تم حذف التكلفة الثابتة');
        });
      });
    }

    // View toggle
    document.querySelectorAll('.view-btn').forEach(btn => {
      btn.className = 'seg-btn view-btn';
      if (btn.dataset.view === detailView) btn.classList.add('active-tab');
    });

    const details = document.getElementById('detailsContent');

    if (detailView === 'months') {
      const monthSet = new Set([activeMonth]);
      state.entries.forEach(e => {
        const mk = monthOf(e.date);
        if (mk && mk.length === 7) monthSet.add(mk);
      });
      const allMonths = Array.from(monthSet).sort((a, b) => b.localeCompare(a));

      let grandInc = 0;
      let grandOut = 0;
      let grandNet = 0;
      const monthRows = allMonths.map(mk => {
        const mEntries = state.entries.filter(e => monthOf(e.date) === mk);
        const inc = mEntries.filter(e => e.type === 'income').reduce((s, e) => s + (Number(e.amount) || 0), 0);
        const exp = mEntries.filter(e => e.type === 'expense').reduce((s, e) => s + (Number(e.amount) || 0), 0);
        const net = inc - exp - totalFixed;
        grandInc += inc;
        grandOut += exp + totalFixed;
        grandNet += net;
        return { mk, inc, exp, fixed: totalFixed, net };
      });

      details.innerHTML = `
        <div class="months-summary-strip">
          <div class="months-mini-card">
            <span>إجمالي الدخل (${allMonths.length} شهر)</span>
            <strong class="tabular c-income">${money(grandInc)}</strong>
          </div>
          <div class="months-mini-card">
            <span>إجمالي الخرج والثابتة</span>
            <strong class="tabular c-expense">${money(grandOut)}</strong>
          </div>
          <div class="months-mini-card">
            <span>صافي كل الشهور</span>
            <strong class="tabular ${grandNet >= 0 ? 'c-income' : 'c-expense'}">${money(grandNet)}</strong>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>الشهر</th>
                <th>الدخل</th>
                <th>الخرج</th>
                <th>الثابتة</th>
                <th>صافي الشهر</th>
              </tr>
            </thead>
            <tbody>
              ${monthRows.map(r => `
                <tr class="month-row-btn ${r.mk === activeMonth ? 'month-row-active' : ''}" data-pick-month="${esc(r.mk)}">
                  <td style="font-weight:800;">${formatMonth(r.mk)}</td>
                  <td class="tabular c-income" style="font-weight:700;">${money(r.inc)}</td>
                  <td class="tabular c-expense" style="font-weight:700;">${money(r.exp)}</td>
                  <td class="tabular c-fixed" style="font-weight:700;">${money(r.fixed)}</td>
                  <td class="tabular ${r.net >= 0 ? 'c-income' : 'c-expense'}" style="font-weight:800;">${money(r.net)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
        <p class="helper-note" style="margin-top:8px;">اضغط على أي شهر لعرض تفاصيل أيامه وحركاته بالأعلى.</p>
      `;

      details.querySelectorAll('[data-pick-month]').forEach(row => {
        row.addEventListener('click', () => {
          activeMonth = row.dataset.pickMonth;
          detailView = 'daily';
          render();
          toast(`تم عرض حساب شهر ${formatMonth(activeMonth)}`);
        });
      });
      return;
    }

    if (!monthEntries.length) {
      details.innerHTML = `<div class="empty-state">لا توجد بيانات مسجلة في ${formatMonth(activeMonth)} بعد.</div>`;
      return;
    }

    if (detailView === 'daily') {
      const byDay = {};
      monthEntries.forEach(e => {
        if (!byDay[e.date]) byDay[e.date] = { inc: 0, exp: 0 };
        if (e.type === 'income') byDay[e.date].inc += Number(e.amount) || 0;
        else byDay[e.date].exp += Number(e.amount) || 0;
      });
      const rows = Object.keys(byDay).sort((a, b) => b.localeCompare(a));
      details.innerHTML = `
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>التاريخ</th>
                <th>الدخل</th>
                <th>الخرج</th>
                <th>صافي اليوم</th>
              </tr>
            </thead>
            <tbody>
              ${rows.map(d => {
                const net = byDay[d].inc - byDay[d].exp;
                return `
                  <tr>
                    <td class="tabular" style="font-weight:700;">${formatDay(d)}</td>
                    <td class="tabular c-income" style="font-weight:700;">${money(byDay[d].inc)}</td>
                    <td class="tabular c-expense" style="font-weight:700;">${money(byDay[d].exp)}</td>
                    <td class="tabular ${net >= 0 ? 'c-income' : 'c-expense'}" style="font-weight:800;">${money(net)}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
        <p class="helper-note" style="margin-top:8px;">صافي اليوم = الدخل − الخرج فقط، والربح الصافي بالأعلى مخصوم منه كامل التكاليف الثابتة للشهر.</p>
      `;
    } else {
      const sorted = [...monthEntries].sort((a, b) => b.date.localeCompare(a.date) || (b.updatedAt || 0) - (a.updatedAt || 0));
      details.innerHTML = sorted.map(e => {
        const isInc = e.type === 'income';
        return `
          <div class="list-item">
            <div style="min-width:0;">
              <div style="font-weight:700; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc(e.note || (isInc ? 'دخل / مبيعات' : 'خرج / مشتريات'))}</div>
              <div class="list-meta tabular">${formatDay(e.date)} • ${isInc ? 'دخل' : 'خرج'}</div>
            </div>
            <div class="list-actions">
              ${e.image ? `<button type="button" class="entry-thumb-btn no-print" data-view-img="${esc(e.id)}" title="عرض الصورة"><img src="${esc(e.image)}" alt="صورة" /></button>` : ''}
              <span class="tabular ${isInc ? 'c-income' : 'c-expense'}" style="font-weight:800;" dir="ltr">${isInc ? '+' : '-'}${money(e.amount).replace(' ر.س', '')} ر.س</span>
              ${canCurrentUserEdit() ? `
                <button type="button" class="chip-btn no-print" data-edit="${esc(e.id)}" style="padding:4px 9px;">تعديل</button>
                <button type="button" class="icon-btn no-print" data-del="${esc(e.id)}" aria-label="حذف">✕</button>
              ` : ''}
            </div>
          </div>
        `;
      }).join('');

      details.querySelectorAll('[data-view-img]').forEach(btn => {
        btn.addEventListener('click', () => {
          const item = state.entries.find(x => x.id === btn.dataset.viewImg);
          if (item && item.image) {
            openImageModal(item.image, item.note || formatDay(item.date));
          }
        });
      });
      details.querySelectorAll('[data-edit]').forEach(btn => {
        btn.addEventListener('click', () => openEdit(btn.dataset.edit));
      });
      details.querySelectorAll('[data-del]').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.del;
          state.entries = state.entries.filter(x => x.id !== id);
          saveLocal();
          queueOp('entries', id, 'del');
          render();
          toast('تم حذف الحركة');
        });
      });
    }
  }

  function renderEditType() {
    document.querySelectorAll('.etype-btn').forEach(btn => {
      btn.className = 'seg-btn etype-btn';
      if (btn.dataset.etype === editType) {
        btn.classList.add(editType === 'income' ? 'active-income' : 'active-expense');
      }
    });
  }

  function openEdit(id) {
    const e = state.entries.find(x => x.id === id);
    if (!e) return;
    editingId = id;
    editType = e.type;
    pendingEditImage = e.image || '';
    document.getElementById('editAmount').value = e.amount;
    document.getElementById('editDate').value = e.date;
    document.getElementById('editNote').value = e.note || '';
    const editWrap = document.getElementById('editImagePreviewWrap');
    const editImg = document.getElementById('editImagePreview');
    if (pendingEditImage) {
      editImg.src = pendingEditImage;
      editWrap.classList.remove('hidden');
    } else {
      editImg.src = '';
      editWrap.classList.add('hidden');
    }
    renderEditType();
    document.getElementById('editModal').classList.remove('hidden');
  }

  function downloadFile(name, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // Install button logic (Android prompt + iOS instructions)
  function isStandalone() {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  }

  function isIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
  }

  function updateInstallButton() {
    const btn = document.getElementById('installBtn');
    if (isStandalone()) {
      btn.classList.add('hidden');
      return;
    }
    if (deferredInstallPrompt || isIOS()) {
      btn.classList.remove('hidden');
    }
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    updateInstallButton();
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    document.getElementById('installBtn').classList.add('hidden');
    toast('تم تثبيت التطبيق على الشاشة الرئيسية!');
  });

  document.getElementById('installBtn').addEventListener('click', async () => {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      updateInstallButton();
    } else {
      document.getElementById('iosInstallModal').classList.remove('hidden');
    }
  });

  document.getElementById('iosCloseBtn').addEventListener('click', () => document.getElementById('iosInstallModal').classList.add('hidden'));
  document.getElementById('iosOkBtn').addEventListener('click', () => document.getElementById('iosInstallModal').classList.add('hidden'));

  // Main events
  document.getElementById('prevMonthBtn').addEventListener('click', () => {
    activeMonth = shiftMonth(activeMonth, -1);
    render();
  });
  document.getElementById('nextMonthBtn').addEventListener('click', () => {
    activeMonth = shiftMonth(activeMonth, 1);
    render();
  });

  document.querySelectorAll('.type-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      entryType = btn.dataset.type;
      render();
    });
  });

  document.getElementById('entryImageInput').addEventListener('change', async (ev) => {
    const file = ev.target.files[0];
    if (!file) return;
    try {
      pendingEntryImage = await compressImage(file);
      document.getElementById('entryImagePreview').src = pendingEntryImage;
      document.getElementById('entryImagePreviewWrap').classList.remove('hidden');
      toast('تم إرفاق الصورة');
    } catch {
      toast('تعذر قراءة الصورة');
    }
    ev.target.value = '';
  });

  document.getElementById('entryImageClear').addEventListener('click', () => {
    pendingEntryImage = '';
    document.getElementById('entryImagePreview').src = '';
    document.getElementById('entryImagePreviewWrap').classList.add('hidden');
  });

  document.getElementById('addEntryBtn').addEventListener('click', () => {
    const amount = parseFloat(document.getElementById('entryAmount').value);
    if (!amount || amount <= 0) {
      toast('اكتب المبلغ أولاً');
      document.getElementById('entryAmount').focus();
      return;
    }
    const date = document.getElementById('entryDate').value || todayISO();
    const note = document.getElementById('entryNote').value.trim();
    const item = {
      id: uid(),
      date,
      type: entryType,
      amount: Math.round(amount * 100) / 100,
      note,
      updatedAt: Date.now()
    };
    if (pendingEntryImage) item.image = pendingEntryImage;
    if (state.isDemo) {
      state.entries = [];
      state.fixed = [];
      state.isDemo = false;
    }
    state.entries.push(item);
    activeMonth = monthOf(date);
    saveLocal();
    queueOp('entries', item.id, 'put', item);
    document.getElementById('entryAmount').value = '';
    document.getElementById('entryNote').value = '';
    pendingEntryImage = '';
    document.getElementById('entryImagePreview').src = '';
    document.getElementById('entryImagePreviewWrap').classList.add('hidden');
    render();
    toast(entryType === 'income' ? 'تم تسجيل الدخل' : 'تم تسجيل الخرج');
  });

  function updateFixedBuilderUI() {
    document.querySelectorAll('.fcat-btn').forEach(btn => {
      btn.className = 'seg-btn fcat-btn';
      if (btn.dataset.fcat === fixedCategory) btn.classList.add('active-tab');
    });
    document.getElementById('fcatRent').classList.toggle('hidden', fixedCategory !== 'rent');
    document.getElementById('fcatWorkers').classList.toggle('hidden', fixedCategory !== 'workers');
    document.getElementById('fcatGeneral').classList.toggle('hidden', fixedCategory !== 'utility' && fixedCategory !== 'other');
    if (fixedCategory === 'utility') {
      document.getElementById('fixedName').placeholder = 'مثلاً: كهرباء، ماء، نت، غاز...';
    } else if (fixedCategory === 'other') {
      document.getElementById('fixedName').placeholder = 'مثلاً: صيانة، تسويق، تأمين...';
    }
    updateFixedPreviews();
  }

  function updateFixedPreviews() {
    // Rent preview
    const rentAmt = parseFloat(document.getElementById('rentAmount').value);
    const rentPer = document.getElementById('rentPeriod').value;
    const rentPrev = document.getElementById('rentPreview');
    if (rentAmt > 0) {
      const monthly = rentPer === 'annual' ? round2(rentAmt / 12) : round2(rentAmt);
      rentPrev.textContent = rentPer === 'annual'
        ? `الإيجار الشهري: ${money(monthly)} (${money(rentAmt)} ÷ 12 شهر)`
        : `الإيجار الشهري: ${money(monthly)}`;
      rentPrev.classList.remove('hidden');
    } else {
      rentPrev.classList.add('hidden');
    }

    // Workers preview
    const wCount = parseInt(document.getElementById('workersCount').value, 10);
    const wSalary = parseFloat(document.getElementById('workerSalary').value);
    const wPrev = document.getElementById('workersPreview');
    if (wCount > 0 && wSalary > 0) {
      const total = round2(wCount * wSalary);
      wPrev.textContent = `إجمالي رواتب العمال شهرياً: ${money(total)} (${wCount} × ${money(wSalary)})`;
      wPrev.classList.remove('hidden');
    } else {
      wPrev.classList.add('hidden');
    }

    // General preview
    const gAmt = parseFloat(document.getElementById('fixedAmount').value);
    const gPer = document.getElementById('fixedPeriod').value;
    const gPrev = document.getElementById('generalPreview');
    if (gAmt > 0 && gPer === 'annual') {
      gPrev.textContent = `المبلغ الشهري المحسوب: ${money(round2(gAmt / 12))} (${money(gAmt)} ÷ 12 شهر)`;
      gPrev.classList.remove('hidden');
    } else {
      gPrev.classList.add('hidden');
    }
  }

  document.querySelectorAll('.fcat-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      fixedCategory = btn.dataset.fcat;
      updateFixedBuilderUI();
    });
  });

  ['rentAmount', 'rentPeriod', 'workersCount', 'workerSalary', 'fixedAmount', 'fixedPeriod'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', updateFixedPreviews);
    if (el && el.tagName === 'SELECT') el.addEventListener('change', updateFixedPreviews);
  });

  document.getElementById('addFixedBtn').addEventListener('click', () => {
    let item = null;

    if (fixedCategory === 'rent') {
      const rawAmount = parseFloat(document.getElementById('rentAmount').value);
      const billing = document.getElementById('rentPeriod').value;
      if (!rawAmount || rawAmount <= 0) {
        toast('اكتب مبلغ الإيجار أولاً');
        document.getElementById('rentAmount').focus();
        return;
      }
      const monthly = billing === 'annual' ? round2(rawAmount / 12) : round2(rawAmount);
      item = {
        id: uid(),
        category: 'rent',
        name: billing === 'annual' ? 'إيجار المحل (سنوي)' : 'إيجار المحل',
        billing,
        rawAmount: round2(rawAmount),
        amount: monthly,
        updatedAt: Date.now()
      };
      document.getElementById('rentAmount').value = '';
    } else if (fixedCategory === 'workers') {
      const workerCount = parseInt(document.getElementById('workersCount').value, 10);
      const workerSalary = parseFloat(document.getElementById('workerSalary').value);
      if (!workerCount || workerCount <= 0 || !workerSalary || workerSalary <= 0) {
        toast('اكتب عدد العمال وراتب كل عامل');
        return;
      }
      const monthly = round2(workerCount * workerSalary);
      item = {
        id: uid(),
        category: 'workers',
        name: `رواتب العمال (${workerCount})`,
        billing: 'monthly',
        workerCount,
        workerSalary: round2(workerSalary),
        rawAmount: monthly,
        amount: monthly,
        updatedAt: Date.now()
      };
      document.getElementById('workersCount').value = '';
      document.getElementById('workerSalary').value = '';
    } else {
      const name = document.getElementById('fixedName').value.trim();
      const rawAmount = parseFloat(document.getElementById('fixedAmount').value);
      const billing = document.getElementById('fixedPeriod').value;
      if (!name || !rawAmount || rawAmount <= 0) {
        toast('اكتب اسم التكلفة والمبلغ');
        return;
      }
      const monthly = billing === 'annual' ? round2(rawAmount / 12) : round2(rawAmount);
      item = {
        id: uid(),
        category: fixedCategory,
        name,
        billing,
        rawAmount: round2(rawAmount),
        amount: monthly,
        updatedAt: Date.now()
      };
      document.getElementById('fixedName').value = '';
      document.getElementById('fixedAmount').value = '';
    }

    if (state.isDemo) {
      state.entries = [];
      state.fixed = [];
      state.isDemo = false;
    }
    state.fixed.push(item);
    saveLocal();
    queueOp('fixed', item.id, 'put', item);
    updateFixedPreviews();
    render();
    toast('تمت إضافة وترتيب التكلفة الثابتة');
  });

  document.querySelectorAll('.view-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      detailView = btn.dataset.view;
      render();
    });
  });

  document.getElementById('clearDemoBtn').addEventListener('click', () => {
    state = makeEmpty();
    saveLocal();
    render();
    toast('تم المسح — ابدأ بإدخال أرقامك');
  });

  document.getElementById('resetBtn').addEventListener('click', () => {
    confirmAction('متأكد تبي تمسح جميع البيانات من هذا الجوال (والمزامنة إن كانت مفعلة)؟', async () => {
      state = makeEmpty();
      pendingOps = {};
      savePending();
      saveLocal();
      render();
      if (isSyncConfigured()) {
        try { await pushAllLocalToCloud(); } catch {}
      }
      toast('تم مسح جميع البيانات');
    });
  });

  document.getElementById('confirmCancelBtn').addEventListener('click', () => {
    pendingConfirm = null;
    document.getElementById('confirmModal').classList.add('hidden');
  });
  document.getElementById('confirmOkBtn').addEventListener('click', () => {
    const fn = pendingConfirm;
    pendingConfirm = null;
    document.getElementById('confirmModal').classList.add('hidden');
    if (fn) fn();
  });

  // Edit modal
  document.querySelectorAll('.etype-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      editType = btn.dataset.etype;
      renderEditType();
    });
  });
  document.getElementById('editImageInput').addEventListener('change', async (ev) => {
    const file = ev.target.files[0];
    if (!file) return;
    try {
      pendingEditImage = await compressImage(file);
      document.getElementById('editImagePreview').src = pendingEditImage;
      document.getElementById('editImagePreviewWrap').classList.remove('hidden');
      toast('تم تحديث الصورة');
    } catch {
      toast('تعذر قراءة الصورة');
    }
    ev.target.value = '';
  });

  document.getElementById('editImageClear').addEventListener('click', () => {
    pendingEditImage = '';
    document.getElementById('editImagePreview').src = '';
    document.getElementById('editImagePreviewWrap').classList.add('hidden');
  });

  document.getElementById('imageCloseBtn').addEventListener('click', () => {
    document.getElementById('imageModal').classList.add('hidden');
  });

  document.getElementById('editCloseBtn').addEventListener('click', () => document.getElementById('editModal').classList.add('hidden'));
  document.getElementById('editSaveBtn').addEventListener('click', () => {
    const amt = parseFloat(document.getElementById('editAmount').value);
    if (!amt || amt <= 0) { toast('اكتب مبلغاً صحيحاً'); return; }
    const idx = state.entries.findIndex(x => x.id === editingId);
    if (idx >= 0) {
      const updated = {
        ...state.entries[idx],
        type: editType,
        amount: Math.round(amt * 100) / 100,
        date: document.getElementById('editDate').value || state.entries[idx].date,
        note: document.getElementById('editNote').value.trim(),
        updatedAt: Date.now()
      };
      if (pendingEditImage) updated.image = pendingEditImage;
      else delete updated.image;
      state.entries[idx] = updated;
      saveLocal();
      queueOp('entries', updated.id, 'put', updated);
      render();
      toast('تم حفظ التعديل');
    }
    document.getElementById('editModal').classList.add('hidden');
  });

  // Edit Fixed Cost Modal
  function updateEditFixedPreview() {
    const f = state.fixed.find(x => x.id === editingFixedId);
    const prev = document.getElementById('editFixedPreview');
    if (!f) { prev.classList.add('hidden'); return; }
    const cat = inferFixedCategory(f);
    if (cat === 'workers') {
      const c = parseInt(document.getElementById('editWorkersCount').value, 10) || 0;
      const s = parseFloat(document.getElementById('editWorkerSalary').value) || 0;
      prev.textContent = `الإجمالي الشهري: ${money(round2(c * s))} (${c} × ${money(s)})`;
      prev.classList.remove('hidden');
    } else {
      const amt = parseFloat(document.getElementById('editFixedRawAmount').value) || 0;
      const per = document.getElementById('editFixedPeriod').value;
      const m = per === 'annual' ? round2(amt / 12) : round2(amt);
      prev.textContent = per === 'annual'
        ? `الحساب الشهري: ${money(m)} (${money(amt)} ÷ 12)`
        : `الحساب الشهري: ${money(m)}`;
      prev.classList.remove('hidden');
    }
  }

  function openEditFixed(id) {
    const f = state.fixed.find(x => x.id === id);
    if (!f) return;
    editingFixedId = id;
    const cat = inferFixedCategory(f);
    document.getElementById('editFixedName').value = f.name || '';
    const isWorkers = cat === 'workers';
    document.getElementById('editFixedWorkersWrap').classList.toggle('hidden', !isWorkers);
    document.getElementById('editFixedStandardWrap').classList.toggle('hidden', isWorkers);

    if (isWorkers) {
      document.getElementById('editWorkersCount').value = f.workerCount || 1;
      document.getElementById('editWorkerSalary').value = f.workerSalary || f.amount || 0;
    } else {
      document.getElementById('editFixedRawAmount').value = f.rawAmount || f.amount || 0;
      document.getElementById('editFixedPeriod').value = f.billing === 'annual' ? 'annual' : 'monthly';
    }
    updateEditFixedPreview();
    document.getElementById('editFixedModal').classList.remove('hidden');
  }

  ['editWorkersCount', 'editWorkerSalary', 'editFixedRawAmount', 'editFixedPeriod'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', updateEditFixedPreview);
    if (el && el.tagName === 'SELECT') el.addEventListener('change', updateEditFixedPreview);
  });

  document.getElementById('editFixedCloseBtn').addEventListener('click', () => {
    document.getElementById('editFixedModal').classList.add('hidden');
  });

  document.getElementById('editFixedSaveBtn').addEventListener('click', () => {
    const idx = state.fixed.findIndex(x => x.id === editingFixedId);
    if (idx < 0) return;
    const f = state.fixed[idx];
    const cat = inferFixedCategory(f);
    const name = document.getElementById('editFixedName').value.trim();
    if (!name) { toast('اكتب اسم التكلفة'); return; }

    let updated = { ...f, category: cat, name, updatedAt: Date.now() };
    if (cat === 'workers') {
      const workerCount = parseInt(document.getElementById('editWorkersCount').value, 10);
      const workerSalary = parseFloat(document.getElementById('editWorkerSalary').value);
      if (!workerCount || workerCount <= 0 || !workerSalary || workerSalary <= 0) {
        toast('اكتب عدد العمال والراتب بشكل صحيح');
        return;
      }
      const monthly = round2(workerCount * workerSalary);
      updated.workerCount = workerCount;
      updated.workerSalary = round2(workerSalary);
      updated.rawAmount = monthly;
      updated.billing = 'monthly';
      updated.amount = monthly;
      if (/^رواتب العمال \(\d+\)$/.test(name)) {
        updated.name = `رواتب العمال (${workerCount})`;
      }
    } else {
      const rawAmount = parseFloat(document.getElementById('editFixedRawAmount').value);
      const billing = document.getElementById('editFixedPeriod').value;
      if (!rawAmount || rawAmount <= 0) {
        toast('اكتب مبلغاً صحيحاً');
        return;
      }
      updated.rawAmount = round2(rawAmount);
      updated.billing = billing;
      updated.amount = billing === 'annual' ? round2(rawAmount / 12) : round2(rawAmount);
    }

    state.fixed[idx] = updated;
    saveLocal();
    queueOp('fixed', updated.id, 'put', updated);
    render();
    document.getElementById('editFixedModal').classList.add('hidden');
    toast('تم تعديل التكلفة الثابتة');
  });

  // Auth & Profile handlers
  document.getElementById('togglePassBtn').addEventListener('click', () => {
    const inp = document.getElementById('loginPassword');
    const btn = document.getElementById('togglePassBtn');
    const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    btn.textContent = show ? 'إخفاء' : 'إظهار';
  });

  document.getElementById('loginForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const u = document.getElementById('loginUsername').value.trim().toLowerCase();
    const p = document.getElementById('loginPassword').value.trim();
    const errBox = document.getElementById('authError');
    const matched = authConfig.users.find(x => x.username.trim().toLowerCase() === u && x.password === p);
    if (matched) {
      unlockApp(matched.id);
      toast(`أهلاً بك يا ${matched.username}`);
    } else {
      errBox.textContent = 'اسم المستخدم أو كلمة السر غير صحيحة';
      errBox.classList.remove('hidden');
    }
  });

  document.getElementById('biometricLoginBtn').addEventListener('click', loginWithBiometric);

  document.getElementById('openProfileBtn').addEventListener('click', () => {
    updateProfileModalUI();
    document.getElementById('profileModal').classList.remove('hidden');
  });

  document.getElementById('profileCloseBtn').addEventListener('click', () => {
    document.getElementById('profileModal').classList.add('hidden');
  });

  document.getElementById('logoutBtn').addEventListener('click', () => {
    lockApp();
    toast('تم قفل التطبيق');
  });

  document.getElementById('saveProfileBtn').addEventListener('click', () => {
    const user = getCurrentUser();
    if (!user) return;
    const isAdmin = user.role === 'admin';
    const newPass = document.getElementById('profileNewPassword').value.trim();

    if (isAdmin) {
      const storeName = document.getElementById('profileStoreName').value.trim() || 'تسالي فاهم';
      const username = document.getElementById('profileUsername').value.trim();
      if (!username) {
        toast('اكتب اسم المستخدم');
        return;
      }
      authConfig.storeName = storeName;
      user.username = username;
    }
    if (newPass) user.password = newPass;
    safeSet(AUTH_KEY, authConfig);
    syncUsersToCloud();
    applyStoreBrand();
    updateProfileModalUI();
    document.getElementById('profileModal').classList.add('hidden');
    toast('تم حفظ إعدادات الحساب');
  });

  document.getElementById('addUserBtn').addEventListener('click', () => {
    if (!isCurrentUserAdmin()) return;
    const username = document.getElementById('newUserUsername').value.trim();
    const password = document.getElementById('newUserPassword').value.trim();
    const canEdit = document.getElementById('newUserCanEdit').value === '1';
    if (!username || !password) {
      toast('اكتب اسم المستخدم وكلمة السر');
      return;
    }
    if (authConfig.users.some(u => u.username.trim().toLowerCase() === username.toLowerCase())) {
      toast('اسم المستخدم موجود مسبقاً');
      return;
    }
    authConfig.users.push({
      id: `usr_${uid()}`,
      username,
      password,
      role: 'user',
      canEdit,
      bioCredId: ''
    });
    safeSet(AUTH_KEY, authConfig);
    syncUsersToCloud();
    document.getElementById('newUserUsername').value = '';
    document.getElementById('newUserPassword').value = '';
    document.getElementById('newUserCanEdit').value = '0';
    renderUsersList();
    toast(`تمت إضافة ${username} بنجاح`);
  });

  document.getElementById('registerBioBtn').addEventListener('click', registerBiometric);
  document.getElementById('removeBioBtn').addEventListener('click', () => {
    const user = getCurrentUser();
    if (!user) return;
    user.bioCredId = '';
    safeSet(AUTH_KEY, authConfig);
    updateProfileModalUI();
    updateAuthScreenUI();
    toast('تم إلغاء البصمة');
  });

  // Sync modal
  document.getElementById('openSyncBtn').addEventListener('click', () => {
    document.getElementById('syncDbUrl').value = syncConfig.dbUrl || '';
    document.getElementById('syncCode').value = syncConfig.syncCode || generateCode();
    updateSyncUI();
    document.getElementById('syncModal').classList.remove('hidden');
  });
  document.getElementById('syncCloseBtn').addEventListener('click', () => document.getElementById('syncModal').classList.add('hidden'));
  document.getElementById('genCodeBtn').addEventListener('click', () => {
    document.getElementById('syncCode').value = generateCode();
  });

  document.getElementById('saveSyncBtn').addEventListener('click', async () => {
    const dbUrl = cleanDbUrl(document.getElementById('syncDbUrl').value);
    const syncCode = cleanCode(document.getElementById('syncCode').value);
    if (!dbUrl || !dbUrl.startsWith('https://') || !syncCode) {
      toast('تأكد من رابط قاعدة البيانات (https://) ورمز الربط');
      return;
    }
    syncConfig = { dbUrl, syncCode };
    safeSet(SYNC_KEY, syncConfig);
    syncStatus = 'pending';
    updateSyncUI();
    toast('جاري الاتصال...');
    await flushAndPull(true);
    startSyncLoop();
  });

  document.getElementById('disableSyncBtn').addEventListener('click', () => {
    syncConfig = { dbUrl: '', syncCode: '' };
    pendingOps = {};
    savePending();
    safeSet(SYNC_KEY, syncConfig);
    clearInterval(syncTimer);
    syncStatus = 'local';
    updateSyncUI();
    toast('تم فصل المزامنة (الحفظ محلي فقط)');
  });

  document.getElementById('syncNowBtn').addEventListener('click', () => flushAndPull(true));

  document.getElementById('copyShareLinkBtn').addEventListener('click', async () => {
    const shareUrl = `${window.location.origin}${window.location.pathname}?db=${encodeURIComponent(syncConfig.dbUrl)}&code=${encodeURIComponent(syncConfig.syncCode)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast('تم نسخ الرابط! أرسله لأخوك على الواتساب');
    } catch {
      window.prompt('انسخ الرابط التالي وأرسله لأخوك:', shareUrl);
    }
  });

  // Close modals on backdrop tap
  ['editModal', 'imageModal', 'editFixedModal', 'profileModal', 'syncModal', 'iosInstallModal', 'confirmModal'].forEach(id => {
    document.getElementById(id).addEventListener('click', (e) => {
      if (e.target.id === id) document.getElementById(id).classList.add('hidden');
    });
  });

  // Export / Backup / Restore
  document.getElementById('exportCsvBtn').addEventListener('click', () => {
    const rows = [['التاريخ', 'النوع', 'المبلغ (ر.س)', 'البيان']];
    state.entries.filter(e => monthOf(e.date) === activeMonth).sort((a, b) => a.date.localeCompare(b.date)).forEach(e => {
      rows.push([e.date, e.type === 'income' ? 'دخل' : 'خرج', e.amount, e.note || '']);
    });
    state.fixed.forEach(f => rows.push([activeMonth, 'تكلفة ثابتة', f.amount, f.name]));
    const csv = '\uFEFF' + rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    downloadFile(`tasali-fahem-${activeMonth}.csv`, csv, 'text/csv;charset=utf-8');
    toast('تم تصدير ملف Excel');
  });

  document.getElementById('printBtn').addEventListener('click', () => window.print());

  document.getElementById('exportJsonBtn').addEventListener('click', () => {
    downloadFile(`tasali-fahem-backup-${todayISO()}.json`, JSON.stringify(state, null, 2), 'application/json;charset=utf-8');
    toast('تم تحميل النسخة الاحتياطية');
  });

  document.getElementById('importJsonInput').addEventListener('change', (ev) => {
    const file = ev.target.files[0];
    if (!file) return;
    const r = new FileReader();
    r.onload = async () => {
      try {
        const parsed = JSON.parse(String(r.result));
        if (!parsed || !Array.isArray(parsed.entries) || !Array.isArray(parsed.fixed)) {
          toast('الملف غير صالح');
          return;
        }
        state = { isDemo: false, entries: parsed.entries, fixed: parsed.fixed };
        saveLocal();
        render();
        if (isSyncConfigured()) {
          await pushAllLocalToCloud();
        }
        toast('تمت استعادة البيانات');
      } catch {
        toast('تعذر قراءة الملف');
      }
    };
    r.readAsText(file);
    ev.target.value = '';
  });

  // Network & foreground sync triggers
  window.addEventListener('online', () => { if (isUnlocked()) flushAndPull(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && isUnlocked()) flushAndPull();
  });

  // Register Service Worker
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  // Boot
  document.getElementById('entryDate').value = todayISO();
  applyStoreBrand();
  updateInstallButton();
  updateSyncUI();
  updateFixedBuilderUI();
  updateAuthScreenUI();
  if (isUnlocked()) {
    unlockApp();
  } else {
    document.getElementById('authScreen').classList.remove('hidden');
    document.getElementById('appShell').classList.add('hidden');
  }
})();

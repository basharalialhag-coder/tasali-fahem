(() => {
  'use strict';

  const STORAGE_KEY = 'tasali_fahem_data_v1';
  const SYNC_KEY = 'tasali_fahem_sync_v1';
  const PENDING_KEY = 'tasali_fahem_pending_v1';
  const AUTH_KEY = 'tasali_fahem_auth_v1';
  const SESSION_KEY = 'tasali_fahem_session_v1';
  const WA_PREF_KEY = 'tasali_fahem_wa_v1';
  const DEFAULT_WA_NUMBER = '0566791509';
  const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  const WEEKDAYS_AR = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

  const FIXED_CATS = {
    rent: { label: 'الإيجار', order: 1 },
    electricity: { label: 'الكهرباء', order: 2 },
    water: { label: 'الماء', order: 3 },
    internet: { label: 'الإنترنت', order: 4 },
    gov: { label: 'المدفوعات الحكومية', order: 5 },
    other: { label: 'تكاليف أخرى', order: 6 }
  };

  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  function daysInMonth(mk) {
    const [y, m] = String(mk).split('-').map(Number);
    if (!y || !m) return 30;
    return new Date(y, m, 0).getDate();
  }

  function calcWorkerForMonth(w, mk) {
    const totalDays = daysInMonth(mk);
    if (!w || w.active === false) return { totalDays, workedDays: 0, due: 0 };
    const salary = Number(w.salary) || 0;
    const startDate = String(w.startDate || '');
    const startMonth = monthOf(startDate);
    if (!startDate || startMonth < mk) {
      return { totalDays, workedDays: totalDays, due: round2(salary) };
    }
    if (startMonth > mk) {
      return { totalDays, workedDays: 0, due: 0 };
    }
    const startDay = Math.min(totalDays, Math.max(1, Number(startDate.split('-')[2]) || 1));
    const workedDays = Math.max(0, totalDays - startDay + 1);
    const due = round2((salary * workedDays) / totalDays);
    return { totalDays, workedDays, due };
  }

  function calcFixedMonthly(rawAmount, billing) {
    const raw = Number(rawAmount) || 0;
    if (billing === 'annual') return round2(raw / 12);
    if (billing === 'semiannual') return round2(raw / 6);
    return round2(raw);
  }

  function autoEndDateForBilling(startIso, billing) {
    const parts = String(startIso || '').split('-').map(Number);
    if (parts.length !== 3) return '';
    const [y, m, d] = parts;
    if (billing === 'annual') {
      const end = new Date(y + 1, m - 1, d - 1);
      return `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`;
    }
    if (billing === 'semiannual') {
      const end = new Date(y, m - 1 + 6, d - 1);
      return `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`;
    }
    return '';
  }

  function daysUntilISO(iso) {
    const parts = String(iso || '').split('-').map(Number);
    if (parts.length !== 3) return null;
    const tParts = todayISO().split('-').map(Number);
    const target = new Date(parts[0], parts[1] - 1, parts[2]);
    const today = new Date(tParts[0], tParts[1] - 1, tParts[2]);
    return Math.round((target - today) / 86400000);
  }

  function formatShortDateAr(iso) {
    const parts = String(iso || '').split('-').map(Number);
    if (parts.length !== 3) return String(iso || '');
    return `${parts[2]} ${MONTHS[parts[1] - 1]} ${parts[0]}`;
  }

  function calcFixedForMonth(f, mk) {
    if (!f) return { active: false, due: 0, status: 'inactive' };
    const monthly = round2(Number(f.amount) || 0);
    const startMk = f.startDate ? monthOf(f.startDate) : '';
    const endMk = f.endDate ? monthOf(f.endDate) : '';
    if (startMk && mk < startMk) return { active: false, due: 0, status: 'upcoming' };
    if (endMk && mk > endMk) return { active: false, due: 0, status: 'ended' };
    return { active: true, due: monthly, status: 'active' };
  }

  function getFixedRenewalBadge(f) {
    if (!f || !f.endDate) return null;
    const left = daysUntilISO(f.endDate);
    if (left === null) return null;
    if (left < 0) return { cls: 'expired', daysLeft: left, text: `منتهي منذ ${Math.abs(left)} يوم` };
    if (left === 0) return { cls: 'soon', daysLeft: 0, text: 'ينتهي اليوم!' };
    if (left <= 30) return { cls: 'soon', daysLeft: left, text: `باقي ${left} يوم للتجديد` };
    return { cls: 'valid', daysLeft: left, text: `باقي ${left} يوم` };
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
    if (n.includes('كهرباء')) return 'electricity';
    if (n.includes('ماء') || n.includes('مياه')) return 'water';
    if (n.includes('نت') || n.includes('إنترنت') || n.includes('انترنت')) return 'internet';
    if (n.includes('حكوم') || n.includes('رخص') || n.includes('بلدي') || n.includes('تأمين') || n.includes('إقام') || n.includes('اقام')) return 'gov';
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

  function addDaysISO(iso, deltaDays) {
    const parts = String(iso || todayISO()).split('-').map(Number);
    if (parts.length !== 3) return todayISO();
    const d = new Date(parts[0], parts[1] - 1, parts[2] + deltaDays);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function weekdayOfISO(iso) {
    const parts = String(iso || '').split('-').map(Number);
    if (parts.length !== 3) return '';
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    return WEEKDAYS_AR[d.getDay()] || '';
  }

  function formatFullDateAr(iso) {
    const parts = String(iso || '').split('-').map(Number);
    if (parts.length !== 3) return String(iso || '');
    const wd = weekdayOfISO(iso);
    return `${wd}، ${parts[2]} ${MONTHS[parts[1] - 1]} ${parts[0]}`;
  }

  // Weekly closure cycle: Saturday -> Friday (7 days), reviewed & closed every Saturday
  function getWeekStartSaturday(iso) {
    const parts = String(iso || todayISO()).split('-').map(Number);
    if (parts.length !== 3) return todayISO();
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    const daysSinceSat = (d.getDay() + 1) % 7; // Sat(6)->0, Sun(0)->1, ..., Fri(5)->6
    return addDaysISO(iso, -daysSinceSat);
  }

  function getWeekEndFriday(satStartIso) {
    return addDaysISO(satStartIso, 6);
  }

  function getDefaultWeekStart() {
    const today = todayISO();
    const thisSat = getWeekStartSaturday(today);
    // On Saturday, default to the just-finished week (last Sat -> yesterday Fri) so it's ready to close
    if (new Date().getDay() === 6) {
      const prevSat = addDaysISO(thisSat, -7);
      if (!(state && state.weeklyClosures && state.weeklyClosures[prevSat])) {
        return prevSat;
      }
    }
    return thisSat;
  }

  function toAsciiDigits(str) {
    return String(str || '')
      .replace(/[٠-٩]/g, ch => String(ch.charCodeAt(0) - 0x0660))
      .replace(/[۰-۹]/g, ch => String(ch.charCodeAt(0) - 0x06F0));
  }

  function normalizeSaudiWhatsApp(raw) {
    let digits = toAsciiDigits(raw).replace(/\D/g, '');
    if (!digits) return '';
    if (digits.startsWith('00')) digits = digits.slice(2);
    if (digits.startsWith('05') && digits.length === 10) digits = '966' + digits.slice(1);
    else if (digits.startsWith('5') && digits.length === 9) digits = '966' + digits;
    return digits;
  }

  function getSavedWhatsApp() {
    const saved = safeGet(WA_PREF_KEY);
    if (typeof saved === 'string' && saved.trim()) return saved.trim();
    return DEFAULT_WA_NUMBER;
  }

  function openWhatsAppWithText(text) {
    const num = normalizeSaudiWhatsApp(getSavedWhatsApp());
    const encoded = encodeURIComponent(text);
    const url = num
      ? `https://api.whatsapp.com/send?phone=${num}&text=${encoded}`
      : `https://api.whatsapp.com/send?text=${encoded}`;
    window.open(url, '_blank', 'noopener');
  }

  async function copyPlainText(text, okMsg = 'تم النسخ') {
    try {
      await navigator.clipboard.writeText(text);
      toast(okMsg);
      return true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        toast(okMsg);
        return true;
      } catch {
        toast('تعذر النسخ');
        return false;
      }
    }
  }

  async function shareOrCopyText(text, title) {
    if (navigator.share) {
      try {
        await navigator.share({ title: title || (authConfig.storeName || 'تسالي فاهم'), text });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    await copyPlainText(text, 'تم نسخ التقرير — يمكنك لصقه وإرساله');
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
        { id: 'demo_f1', category: 'rent', name: 'إيجار المحل', amount: 4000, updatedAt: Date.now() },
        { id: 'demo_f3', category: 'electricity', name: 'كهرباء', amount: 600, updatedAt: Date.now() },
        { id: 'demo_f4', category: 'internet', name: 'إنترنت', amount: 150, updatedAt: Date.now() }
      ],
      workers: [
        { id: 'demo_w1', name: 'أحمد (عامل)', salary: 1800, startDate: `${mk}-01`, active: true, updatedAt: Date.now() }
      ],
      closures: {},
      weeklyClosures: {},
      notes: []
    };
  }

  const NOTE_CATS = {
    general: 'عام',
    suppliers: 'موردين وطلبات',
    workers: 'العمال',
    maintenance: 'صيانة',
    important: 'مهم جداً'
  };

  function makeEmpty() {
    return { isDemo: false, entries: [], fixed: [], workers: [], closures: {}, weeklyClosures: {}, notes: [] };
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
    if (saved && Array.isArray(saved.entries) && Array.isArray(saved.fixed)) {
      if (!Array.isArray(saved.workers)) saved.workers = [];
      if (!saved.closures || typeof saved.closures !== 'object') saved.closures = {};
      if (!saved.weeklyClosures || typeof saved.weeklyClosures !== 'object') saved.weeklyClosures = {};
      if (!Array.isArray(saved.notes)) saved.notes = [];
      return saved;
    }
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
  let activePage = 'daily';
  let activeWeekSat = getDefaultWeekStart();
  let dqDate = todayISO();
  let dqType = 'all';
  let entryType = 'income';
  let detailView = 'daily';
  let editingId = null;
  let editType = 'income';
  let pendingConfirm = null;
  let deferredInstallPrompt = null;
  let authConfig = loadAuthConfig();
  let editingFixedId = null;
  let editingWorkerId = null;
  let editingNoteId = null;
  let pendingEntryImage = '';
  let pendingEditImage = '';

  function isMonthLocked(mk) {
    return Boolean(state.closures && state.closures[monthOf(mk)]);
  }
  function lockedToast(mk) {
    toast(`شهر ${formatMonth(monthOf(mk))} مقفل تماماً — أعد فتحه من التقفيل أو الأرشيف للتعديل`);
  }

  function getMonthSummary(mk) {
    const closure = state.closures && state.closures[mk];
    if (closure) {
      return {
        isClosed: true,
        income: Number(closure.income) || 0,
        expense: Number(closure.expense) || 0,
        workersTotal: Number(closure.workersTotal) || 0,
        fixedTotal: Number(closure.fixedTotal) || 0,
        totalFixedAndWorkers: round2((Number(closure.workersTotal) || 0) + (Number(closure.fixedTotal) || 0)),
        netProfit: Number(closure.netProfit) || 0,
        closedAt: closure.closedAt || 0,
        workersSnapshot: Array.isArray(closure.workersSnapshot) ? closure.workersSnapshot : [],
        fixedSnapshot: Array.isArray(closure.fixedSnapshot) ? closure.fixedSnapshot : []
      };
    }
    const mEntries = state.entries.filter(e => monthOf(e.date) === mk);
    const income = round2(mEntries.filter(e => e.type === 'income').reduce((s, e) => s + (Number(e.amount) || 0), 0));
    const expense = round2(mEntries.filter(e => e.type === 'expense').reduce((s, e) => s + (Number(e.amount) || 0), 0));
    const workersTotal = round2((state.workers || []).reduce((s, w) => s + calcWorkerForMonth(w, mk).due, 0));
    const fixedTotal = round2((state.fixed || []).reduce((s, f) => s + calcFixedForMonth(f, mk).due, 0));
    const totalFixedAndWorkers = round2(workersTotal + fixedTotal);
    const netProfit = round2(income - expense - totalFixedAndWorkers);
    return {
      isClosed: false,
      income,
      expense,
      workersTotal,
      fixedTotal,
      totalFixedAndWorkers,
      netProfit
    };
  }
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
    const isClosed = Boolean(state.closures && state.closures[activeMonth]);
    document.getElementById('viewerOnlyNote').classList.toggle('hidden', canEdit);
    document.getElementById('closedMonthNote').classList.toggle('hidden', !isClosed);

    const dailyCard = document.getElementById('dailyEntryCard');
    if (dailyCard) dailyCard.classList.toggle('hidden', !canEdit || isClosed);
    const workerBuilder = document.getElementById('workerBuilder');
    if (workerBuilder) workerBuilder.classList.toggle('hidden', !canEdit);
    const fixedBuilder = document.getElementById('fixedBuilder');
    if (fixedBuilder) fixedBuilder.classList.toggle('hidden', !canEdit);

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
    bioTxt.textContent = hasAnyBio ? 'الدخول السريع ببصمة الجوال' : 'الدخول ببصمة الجوال (يتطلب التفعيل أولاً)';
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
    const waProfileInput = document.getElementById('profileWhatsApp');
    if (waProfileInput) waProfileInput.value = getSavedWhatsApp();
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
        const remoteWorkers = remote.workers && typeof remote.workers === 'object'
          ? Object.values(remote.workers).filter(x => x && x.id)
          : [];
        const remoteClosures = remote.closures && typeof remote.closures === 'object'
          ? { ...remote.closures }
          : {};
        const remoteWeeklyClosures = remote.weeklyClosures && typeof remote.weeklyClosures === 'object'
          ? { ...remote.weeklyClosures }
          : {};
        const remoteNotes = remote.notes && typeof remote.notes === 'object'
          ? Object.values(remote.notes).filter(x => x && x.id)
          : [];

        // Preserve any ops queued while fetch was in flight
        const entryMap = new Map(remoteEntries.map(e => [e.id, e]));
        const fixedMap = new Map(remoteFixed.map(f => [f.id, f]));
        const workerMap = new Map(remoteWorkers.map(w => [w.id, w]));
        const noteMap = new Map(remoteNotes.map(n => [n.id, n]));
        Object.entries(pendingOps).forEach(([k, op]) => {
          const [col, id] = k.split('/');
          if (col === 'closures') {
            if (op.op === 'del') delete remoteClosures[id];
            else if (op.data) remoteClosures[id] = op.data;
            return;
          }
          if (col === 'weeklyClosures') {
            if (op.op === 'del') delete remoteWeeklyClosures[id];
            else if (op.data) remoteWeeklyClosures[id] = op.data;
            return;
          }
          const target = col === 'entries' ? entryMap : (col === 'workers' ? workerMap : (col === 'notes' ? noteMap : fixedMap));
          if (op.op === 'del') target.delete(id);
          else if (op.data) target.set(id, op.data);
        });

        // Closed months are frozen: ignore any remote change to their entries
        const lockedKeys = new Set(Object.keys(remoteClosures));
        const nextEntries = Array.from(entryMap.values()).filter(e => !lockedKeys.has(monthOf(e.date)))
          .concat((state.entries || []).filter(e => lockedKeys.has(monthOf(e.date))));
        const nextFixed = Array.from(fixedMap.values());
        const nextWorkers = Array.from(workerMap.values());
        const nextNotes = Array.from(noteMap.values());

        const changed = JSON.stringify(state.entries) !== JSON.stringify(nextEntries)
          || JSON.stringify(state.fixed) !== JSON.stringify(nextFixed)
          || JSON.stringify(state.workers || []) !== JSON.stringify(nextWorkers)
          || JSON.stringify(state.closures || {}) !== JSON.stringify(remoteClosures)
          || JSON.stringify(state.weeklyClosures || {}) !== JSON.stringify(remoteWeeklyClosures)
          || JSON.stringify(state.notes || []) !== JSON.stringify(nextNotes)
          || state.isDemo;

        if (changed) {
          state = { isDemo: false, entries: nextEntries, fixed: nextFixed, workers: nextWorkers, closures: remoteClosures, weeklyClosures: remoteWeeklyClosures, notes: nextNotes };
          saveLocal();
          render();
        }
      } else {
        // Cloud is empty: if we have non-demo local entries, push them once
        if (!state.isDemo && (state.entries.length || state.fixed.length || (state.workers && state.workers.length) || (state.notes && state.notes.length) || Object.keys(state.weeklyClosures || {}).length)) {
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
    const workersObj = {};
    (state.workers || []).forEach(w => { workersObj[w.id] = w; });
    const notesObj = {};
    (state.notes || []).forEach(n => { notesObj[n.id] = n; });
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
      body: JSON.stringify({
        entries: entriesObj,
        fixed: fixedObj,
        workers: workersObj,
        closures: state.closures || {},
        weeklyClosures: state.weeklyClosures || {},
        notes: notesObj,
        users: usersPayload,
        updatedAt: Date.now()
      })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  }

  function startSyncLoop() {
    clearInterval(syncTimer);
    if (!isSyncConfigured()) return;
    flushAndPull();
    syncTimer = setInterval(() => {
      if (document.visibilityState === 'visible') flushAndPull();
    }, 3000);
  }

  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2400);
  }

  function confirmAction(msg, fn, okLabel = 'نعم، مسح') {
    document.getElementById('confirmMsg').textContent = msg;
    document.getElementById('confirmOkBtn').textContent = okLabel;
    pendingConfirm = fn;
    document.getElementById('confirmModal').classList.remove('hidden');
  }

  function renderWorkersList(summary) {
    const badge = document.getElementById('workersTotalBadge');
    const wrap = document.getElementById('workersList');
    const workers = summary.isClosed ? summary.workersSnapshot : (state.workers || []);
    badge.textContent = `${money(summary.workersTotal)} / شهر`;

    if (!workers.length) {
      wrap.innerHTML = `<div class="empty-state">لا يوجد عمال مسجلون بعد. أضف اسم العامل وراتبه وتاريخ بداية دوامه بالأسفل.</div>`;
      return;
    }

    const canEdit = canCurrentUserEdit() && !summary.isClosed;
    wrap.innerHTML = workers.map(w => {
      const calc = summary.isClosed
        ? { workedDays: w.workedDays, totalDays: w.totalDays, due: w.due }
        : calcWorkerForMonth(w, activeMonth);
      const inactiveTag = w.active === false ? ' • متوقف' : '';
      return `
        <div class="fixed-item">
          <div class="fixed-item-info">
            <span class="fixed-name">${esc(w.name)}${inactiveTag}</span>
            <span class="fixed-sub tabular">بداية: ${esc(w.startDate || '-')} • داوم ${calc.workedDays}/${calc.totalDays} يوم (الراتب: ${money(w.salary)})</span>
          </div>
          <div class="fixed-right">
            <span class="fixed-amt tabular">${money(calc.due)}</span>
            ${canEdit ? `
              <button type="button" class="chip-btn no-print" data-edit-worker="${esc(w.id)}" style="padding:3px 8px; font-size:0.72rem;">تعديل</button>
              <button type="button" class="icon-btn no-print" data-del-worker="${esc(w.id)}" aria-label="حذف">✕</button>
            ` : ''}
          </div>
        </div>
      `;
    }).join('');

    if (canEdit) {
      wrap.querySelectorAll('[data-edit-worker]').forEach(btn => {
        btn.addEventListener('click', () => openEditWorker(btn.dataset.editWorker));
      });
      wrap.querySelectorAll('[data-del-worker]').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.delWorker;
          state.workers = (state.workers || []).filter(w => w.id !== id);
          saveLocal();
          queueOp('workers', id, 'del');
          render();
          toast('تم حذف العامل');
        });
      });
    }
  }

  function renderFixedList(summary) {
    const fixedItems = summary.isClosed ? summary.fixedSnapshot : (state.fixed || []);
    document.getElementById('fixedTotalBadge').textContent = `${money(summary.fixedTotal)} / شهر`;
    const fxWrap = document.getElementById('fixedList');
    const alertsWrap = document.getElementById('fixedAlertsWrap');

    // Renewal alerts (expired or expiring within 30 days)
    if (alertsWrap) {
      const alertItems = (state.fixed || [])
        .map(f => ({ f, badge: getFixedRenewalBadge(f) }))
        .filter(x => x.badge && (x.badge.cls === 'expired' || x.badge.cls === 'soon'))
        .sort((a, b) => a.badge.daysLeft - b.badge.daysLeft);

      if (alertItems.length && !summary.isClosed) {
        alertsWrap.innerHTML = alertItems.map(({ f, badge }) => `
          <div class="fixed-alert-item ${badge.cls}">
            <span>${badge.cls === 'expired' ? '🔴' : '⏰'} ${esc(f.name)} — ${esc(badge.text)}</span>
            <span class="tabular list-meta">${formatShortDateAr(f.endDate)}</span>
          </div>
        `).join('');
        alertsWrap.classList.remove('hidden');
      } else {
        alertsWrap.innerHTML = '';
        alertsWrap.classList.add('hidden');
      }
    }

    if (!fixedItems.length) {
      fxWrap.innerHTML = `<div class="empty-state">أضف الإيجار، الكهرباء، الماء، الإنترنت، والمدفوعات الحكومية مع تاريخ البداية من الأسفل.</div>`;
      return;
    }

    const grouped = { rent: [], electricity: [], water: [], internet: [], gov: [], other: [] };
    fixedItems.forEach(f => {
      const cat = inferFixedCategory(f);
      (grouped[cat] || grouped.other).push(f);
    });

    const canEdit = canCurrentUserEdit() && !summary.isClosed;
    const groupHtml = Object.keys(FIXED_CATS)
      .sort((a, b) => FIXED_CATS[a].order - FIXED_CATS[b].order)
      .filter(cat => grouped[cat].length > 0)
      .map(cat => {
        const items = grouped[cat];
        const catSum = round2(items.reduce((s, x) => {
          const due = summary.isClosed ? Number(x.due ?? x.amount ?? 0) : calcFixedForMonth(x, activeMonth).due;
          return s + due;
        }, 0));
        return `
          <div class="fixed-group">
            <div class="fixed-group-title">
              <span>${FIXED_CATS[cat].label}</span>
              <span class="tabular">${money(catSum)}</span>
            </div>
            ${items.map(f => {
              const calc = summary.isClosed
                ? { active: true, due: Number(f.due ?? f.amount ?? 0), status: 'active' }
                : calcFixedForMonth(f, activeMonth);
              let sub = '';
              if (f.billing === 'annual' && f.rawAmount) {
                sub = `${money(f.rawAmount)} سنوياً ÷ 12`;
              } else if (f.billing === 'semiannual' && f.rawAmount) {
                sub = `${money(f.rawAmount)} نصف سنوي ÷ 6`;
              }
              const renewal = getFixedRenewalBadge(f);
              let dateText = '';
              if (f.startDate && f.endDate) {
                dateText = `📅 ${formatShortDateAr(f.startDate)} ← ${formatShortDateAr(f.endDate)}`;
              } else if (f.startDate) {
                dateText = `📅 يبدأ: ${formatShortDateAr(f.startDate)}`;
              } else if (f.endDate) {
                dateText = `📅 ينتهي: ${formatShortDateAr(f.endDate)}`;
              }
              const statusPill = !calc.active
                ? `<span class="renewal-pill inactive">${calc.status === 'upcoming' ? 'لم يبدأ في هذا الشهر' : 'منتهي في هذا الشهر'}</span>`
                : '';
              const renewalPill = renewal
                ? `<span class="renewal-pill ${renewal.cls}">${esc(renewal.text)}</span>`
                : '';
              return `
                <div class="fixed-item ${calc.active ? '' : 'is-inactive'}">
                  <div class="fixed-item-info">
                    <span class="fixed-name">${esc(f.name)}</span>
                    ${sub ? `<span class="fixed-sub tabular">${esc(sub)}</span>` : ''}
                    ${(dateText || renewalPill || statusPill) ? `
                      <div class="fixed-meta-line tabular">
                        ${dateText ? `<span>${esc(dateText)}</span>` : ''}
                        ${renewalPill}
                        ${statusPill}
                      </div>
                    ` : ''}
                    ${f.note ? `<div class="fixed-note-line">📝 ${esc(f.note)}</div>` : ''}
                  </div>
                  <div class="fixed-right">
                    <span class="fixed-amt tabular">${money(calc.due)}</span>
                    ${canEdit ? `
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
    if (canEdit) {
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
  }

  function renderClosurePage(summary) {
    const card = document.getElementById('closureCurrentCard');
    const isPos = summary.netProfit >= 0;
    const canEdit = canCurrentUserEdit();
    const closedDate = summary.closedAt
      ? new Date(summary.closedAt).toLocaleDateString('ar-SA')
      : '';

    card.innerHTML = `
      <div class="card-head" style="flex-wrap:wrap;">
        <div>
          <h2 class="card-title">تقفيل وأرشفة شهر ${formatMonth(activeMonth)}</h2>
          <div class="helper-note">${summary.isClosed ? `تم التقفيل والأرشفة بتاريخ ${closedDate} — حساب مستقل تماماً` : 'الشهر مفتوح حالياً — عند التقفيل تُحفظ أرقامه بشكل مستقل'}</div>
        </div>
        <span class="status-badge ${summary.isClosed ? 'closed' : 'open'}">${summary.isClosed ? 'مقفل ومؤرشف' : 'مفتوح'}</span>
      </div>

      <div class="closure-grid">
        <div class="closure-stat">
          <span>المبيعات (الدخل)</span>
          <strong class="tabular c-income">${money(summary.income)}</strong>
        </div>
        <div class="closure-stat">
          <span>المشتريات (الخرج)</span>
          <strong class="tabular c-expense">${money(summary.expense)}</strong>
        </div>
        <div class="closure-stat">
          <span>رواتب العمال</span>
          <strong class="tabular c-fixed">${money(summary.workersTotal)}</strong>
        </div>
        <div class="closure-stat">
          <span>التكاليف الثابتة</span>
          <strong class="tabular c-fixed">${money(summary.fixedTotal)}</strong>
        </div>
        <div class="closure-stat">
          <span>${isPos ? 'صافي الربح' : 'صافي الخسارة'}</span>
          <strong class="tabular ${isPos ? 'c-income' : 'c-expense'}">${money(summary.netProfit)}</strong>
        </div>
      </div>

      <div class="modal-actions no-print" style="flex-wrap:wrap;">
        ${!summary.isClosed && canEdit ? `
          <button id="closeMonthBtn" type="button" class="btn-primary" style="flex:1; min-width:180px;">تقفيل وترحيل شهر ${formatMonth(activeMonth)}</button>
        ` : ''}
        ${summary.isClosed && canEdit ? `
          <button id="reopenMonthBtn" type="button" class="btn-secondary">إعادة فتح الشهر</button>
        ` : ''}
        <button id="archiveMonthJsonBtn" type="button" class="btn-secondary">ترحيل أرشيف الشهر (ملف)</button>
        <button id="archiveMonthCsvBtn" type="button" class="btn-secondary">تصدير Excel للشهر</button>
      </div>
    `;

    const closeBtn = document.getElementById('closeMonthBtn');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        confirmAction(`هل تريد تقفيل وترحيل حساب شهر ${formatMonth(activeMonth)}؟ سيتم حفظ أرقامه بشكل مستقل.`, () => {
          const workersSnapshot = (state.workers || []).map(w => {
            const c = calcWorkerForMonth(w, activeMonth);
            return { ...w, workedDays: c.workedDays, totalDays: c.totalDays, due: c.due };
          });
          const fixedSnapshot = (state.fixed || []).map(f => ({
            ...f,
            due: calcFixedForMonth(f, activeMonth).due
          }));
          const closureObj = {
            month: activeMonth,
            income: summary.income,
            expense: summary.expense,
            workersTotal: summary.workersTotal,
            fixedTotal: summary.fixedTotal,
            netProfit: summary.netProfit,
            workersSnapshot,
            fixedSnapshot,
            closedAt: Date.now()
          };
          if (!state.closures) state.closures = {};
          state.closures[activeMonth] = closureObj;
          saveLocal();
          queueOp('closures', activeMonth, 'put', closureObj);
          render();
          toast(`تم تقفيل وأرشفة شهر ${formatMonth(activeMonth)}`);
        }, 'نعم، تقفيل');
      });
    }

    const reopenBtn = document.getElementById('reopenMonthBtn');
    if (reopenBtn) {
      reopenBtn.addEventListener('click', () => {
        confirmAction(`إعادة فتح شهر ${formatMonth(activeMonth)} للتعديل؟`, () => {
          if (state.closures) delete state.closures[activeMonth];
          saveLocal();
          queueOp('closures', activeMonth, 'del');
          render();
          toast(`تمت إعادة فتح شهر ${formatMonth(activeMonth)}`);
        }, 'نعم، إعادة فتح');
      });
    }

    document.getElementById('archiveMonthJsonBtn').addEventListener('click', () => {
      const mEntries = state.entries.filter(e => monthOf(e.date) === activeMonth);
      const payload = {
        month: activeMonth,
        summary,
        entries: mEntries,
        exportedAt: new Date().toISOString()
      };
      downloadFile(`tasali-archive-${activeMonth}.json`, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
      toast(`تم ترحيل أرشيف ${formatMonth(activeMonth)}`);
    });

    document.getElementById('archiveMonthCsvBtn').addEventListener('click', () => {
      document.getElementById('exportCsvBtn').click();
    });

    // Archive Table of all months
    const monthSet = new Set([activeMonth, ...Object.keys(state.closures || {})]);
    state.entries.forEach(e => {
      const mk = monthOf(e.date);
      if (mk && mk.length === 7) monthSet.add(mk);
    });
    const allMonths = Array.from(monthSet).sort((a, b) => b.localeCompare(a));

    const archiveEl = document.getElementById('closureArchiveList');
    archiveEl.innerHTML = `
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>الشهر</th>
              <th>الحالة</th>
              <th>المبيعات</th>
              <th>المشتريات</th>
              <th>الرواتب والثابتة</th>
              <th>الصافي</th>
            </tr>
          </thead>
          <tbody>
            ${allMonths.map(mk => {
              const s = getMonthSummary(mk);
              return `
                <tr class="month-row-btn ${mk === activeMonth ? 'month-row-active' : ''}" data-pick-closure-month="${esc(mk)}">
                  <td style="font-weight:800;">${formatMonth(mk)}</td>
                  <td><span class="status-badge ${s.isClosed ? 'closed' : 'open'}">${s.isClosed ? 'مقفل' : 'مفتوح'}</span></td>
                  <td class="tabular c-income" style="font-weight:700;">${money(s.income)}</td>
                  <td class="tabular c-expense" style="font-weight:700;">${money(s.expense)}</td>
                  <td class="tabular c-fixed" style="font-weight:700;">${money(s.totalFixedAndWorkers)}</td>
                  <td class="tabular ${s.netProfit >= 0 ? 'c-income' : 'c-expense'}" style="font-weight:800;">${money(s.netProfit)}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;

    archiveEl.querySelectorAll('[data-pick-closure-month]').forEach(row => {
      row.addEventListener('click', () => {
        activeMonth = row.dataset.pickClosureMonth;
        render();
      });
    });
  }

  // ==================== WEEKLY CLOSURE (SATURDAY -> FRIDAY, CLOSED EVERY SATURDAY) ====================
  function getWeekStats(satStartISO) {
    const weekStart = satStartISO; // Saturday
    const weekEnd = getWeekEndFriday(satStartISO); // Friday
    const saved = state.weeklyClosures && state.weeklyClosures[satStartISO];

    const liveDays = [];
    const weekEntries = [];
    let liveIncome = 0;
    let liveExpense = 0;
    let liveIncomeCount = 0;
    let liveExpenseCount = 0;
    for (let i = 0; i < 7; i++) {
      const d = addDaysISO(weekStart, i);
      const dayEntries = (state.entries || []).filter(e => e.date === d);
      const incList = dayEntries.filter(e => e.type === 'income');
      const expList = dayEntries.filter(e => e.type === 'expense');
      const inc = round2(incList.reduce((s, e) => s + (Number(e.amount) || 0), 0));
      const exp = round2(expList.reduce((s, e) => s + (Number(e.amount) || 0), 0));
      liveIncome = round2(liveIncome + inc);
      liveExpense = round2(liveExpense + exp);
      liveIncomeCount += incList.length;
      liveExpenseCount += expList.length;
      dayEntries.forEach(e => weekEntries.push(e));
      liveDays.push({
        date: d,
        weekday: weekdayOfISO(d),
        income: inc,
        expense: exp,
        net: round2(inc - exp),
        count: dayEntries.length
      });
    }

    if (saved) {
      return {
        isClosed: true,
        satStartISO,
        weekStart: saved.weekStart || weekStart,
        weekEnd: saved.weekEnd || weekEnd,
        income: Number(saved.income) || 0,
        expense: Number(saved.expense) || 0,
        net: Number(saved.net) || round2((Number(saved.income) || 0) - (Number(saved.expense) || 0)),
        entriesCount: Number(saved.entriesCount) || weekEntries.length,
        incomeCount: Number(saved.incomeCount ?? liveIncomeCount) || 0,
        expenseCount: Number(saved.expenseCount ?? liveExpenseCount) || 0,
        note: String(saved.note || ''),
        closedAt: saved.closedAt || null,
        closedBy: String(saved.closedBy || ''),
        days: Array.isArray(saved.daysSnapshot) && saved.daysSnapshot.length ? saved.daysSnapshot : liveDays,
        entries: weekEntries
      };
    }

    return {
      isClosed: false,
      satStartISO,
      weekStart,
      weekEnd,
      income: liveIncome,
      expense: liveExpense,
      net: round2(liveIncome - liveExpense),
      entriesCount: weekEntries.length,
      incomeCount: liveIncomeCount,
      expenseCount: liveExpenseCount,
      note: '',
      closedAt: null,
      closedBy: '',
      days: liveDays,
      entries: weekEntries
    };
  }

  function buildWeeklyReportText(satStartISO) {
    const w = getWeekStats(satStartISO);
    const store = authConfig.storeName || 'تسالي فاهم';
    const avgDailySales = round2(w.income / 7);
    const bestSalesDay = [...w.days].filter(d => d.income > 0).sort((a, b) => b.income - a.income)[0];
    const topExpDay = [...w.days].filter(d => d.expense > 0).sort((a, b) => b.expense - a.expense)[0];

    const lines = [
      `📆 *${store}* — التقرير والإغلاق الأسبوعي`,
      `🗓️ الأسبوع: من السبت ${formatDay(w.weekStart)} إلى الجمعة ${formatDay(w.weekEnd)} (${String(w.weekEnd).slice(0, 4)})`,
      `📌 الحالة: ${w.isClosed ? '✅ مغلق' : '⏳ مفتوح'}`,
      `━━━━━━━━━━━━━━`,
      `💚 إجمالي المبيعات: ${money(w.income)} (${w.incomeCount} حركة)`,
      `🔴 إجمالي المشتريات: ${money(w.expense)} (${w.expenseCount} حركة)`,
      `💰 صافي الأسبوع: ${money(w.net)}`,
      `📊 متوسط المبيعات اليومي: ${money(avgDailySales)}`,
      `🧾 إجمالي الحركات: ${w.entriesCount}`
    ];

    if (bestSalesDay) {
      lines.push(`🏆 أعلى يوم مبيعات: ${bestSalesDay.weekday} (${formatDay(bestSalesDay.date)}) — ${money(bestSalesDay.income)}`);
    }
    if (topExpDay) {
      lines.push(`🛒 أكثر يوم مشتريات: ${topExpDay.weekday} (${formatDay(topExpDay.date)}) — ${money(topExpDay.expense)}`);
    }
    if (w.note) {
      lines.push(`📝 ملاحظة الإغلاق: ${w.note}`);
    }

    lines.push('', `📅 *تفصيل الأيام (السبت ← الجمعة):*`);
    w.days.forEach(d => {
      if (d.income === 0 && d.expense === 0) {
        lines.push(`• ${d.weekday} (${formatDay(d.date)}): لا توجد حركات`);
      } else {
        lines.push(`• ${d.weekday} (${formatDay(d.date)}): مبيعات ${money(d.income)} | مشتريات ${money(d.expense)} | الصافي ${money(d.net)}`);
      }
    });

    if (w.entries && w.entries.length) {
      lines.push('', `🧾 *تفاصيل الحركات (${w.entries.length}):*`);
      const maxShown = 25;
      w.entries.slice(0, maxShown).forEach((e, idx) => {
        const sign = e.type === 'income' ? '+' : '-';
        const kind = e.type === 'income' ? 'مبيعات' : 'مشتريات';
        lines.push(`${idx + 1}. ${formatDay(e.date)} | ${sign}${money(e.amount)} (${kind})${e.note ? ` — ${e.note}` : ''}`);
      });
      if (w.entries.length > maxShown) {
        lines.push(`... و${w.entries.length - maxShown} حركة إضافية`);
      }
    }

    if (w.isClosed && w.closedAt) {
      lines.push('', `🔒 أُغلق بتاريخ ${new Date(w.closedAt).toLocaleDateString('ar-SA')}${w.closedBy ? ` بواسطة ${w.closedBy}` : ''}`);
    }
    return lines.join('\n');
  }

  function renderWeeklyPage() {
    const currentCard = document.getElementById('weeklyCurrentCard');
    const histEl = document.getElementById('weeklyHistoryList');
    const totalsEl = document.getElementById('weeklyTotalsSummary');
    const badgeEl = document.getElementById('weeklyCountBadge');
    if (!currentCard || !histEl) return;

    const w = getWeekStats(activeWeekSat);
    const canEdit = canCurrentUserEdit();
    const today = todayISO();
    const thisWeekSat = getWeekStartSaturday(today);
    const prevWeekSat = addDaysISO(thisWeekSat, -7);
    const isTodaySat = new Date().getDay() === 6;
    const isClosingFinishedWeek = isTodaySat && activeWeekSat === prevWeekSat;
    const closedDateStr = w.closedAt ? new Date(w.closedAt).toLocaleDateString('ar-SA') : '';
    const savedWa = getSavedWhatsApp();

    currentCard.innerHTML = `
      <div class="card-head" style="flex-wrap:wrap; gap:8px;">
        <div>
          <h2 class="card-title">📆 الإغلاق الأسبوعي (السبت ← الجمعة)</h2>
          <div class="helper-note">${w.isClosed
            ? `تم الإغلاق بتاريخ ${closedDateStr}${w.closedBy ? ` بواسطة ${esc(w.closedBy)}` : ''}`
            : (isClosingFinishedWeek ? 'اليوم السبت — راجع الأسبوع المنتهي (السبت ← الجمعة) وأغلقه وأرسل التقرير للواتساب' : 'الأسبوع يبدأ يوم السبت وينتهي يوم الجمعة — كل سبت تحسب وتقفل الأسبوع المنتهي')}</div>
        </div>
        <div style="display:flex; gap:6px; align-items:center;">
          ${isClosingFinishedWeek && !w.isClosed ? '<span class="status-badge open">جاهز لإغلاق السبت</span>' : ''}
          <span class="status-badge ${w.isClosed ? 'closed' : 'open'}">${w.isClosed ? 'مغلق' : 'مفتوح'}</span>
        </div>
      </div>

      <div class="weekly-nav-bar no-print">
        <button id="prevWeekBtn" type="button" class="chip-btn">◀ الأسبوع السابق</button>
        <div class="weekly-range-label tabular">السبت ${formatDay(w.weekStart)} ← الجمعة ${formatDay(w.weekEnd)} (${String(w.weekEnd).slice(0, 4)})</div>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          ${activeWeekSat !== thisWeekSat ? '<button id="thisWeekBtn" type="button" class="chip-btn">الأسبوع الحالي</button>' : ''}
          <button id="nextWeekBtn" type="button" class="chip-btn">الأسبوع التالي ▶</button>
        </div>
      </div>

      <div class="closure-grid">
        <div class="closure-stat">
          <span class="stat-label">مبيعات الأسبوع</span>
          <span class="stat-value tabular c-income">${money(w.income)}</span>
        </div>
        <div class="closure-stat">
          <span class="stat-label">مشتريات الأسبوع</span>
          <span class="stat-value tabular c-expense">${money(w.expense)}</span>
        </div>
        <div class="closure-stat">
          <span class="stat-label">صافي الأسبوع</span>
          <span class="stat-value tabular ${w.net >= 0 ? 'c-income' : 'c-expense'}">${money(w.net)}</span>
        </div>
        <div class="closure-stat">
          <span class="stat-label">عدد الحركات</span>
          <span class="stat-value tabular c-fixed">${w.entriesCount}</span>
        </div>
      </div>

      <div class="table-wrap" style="margin-top:12px;">
        <table>
          <thead>
            <tr>
              <th>اليوم</th>
              <th>المبيعات</th>
              <th>المشتريات</th>
              <th>الصافي</th>
            </tr>
          </thead>
          <tbody>
            ${w.days.map(d => `
              <tr class="month-row-btn" data-weekly-day="${esc(d.date)}" title="اضغط لعرض تفاصيل هذا اليوم وإرسالها">
                <td style="font-weight:700;">${esc(d.weekday)} <span class="list-meta tabular">(${formatDay(d.date)})</span></td>
                <td class="tabular c-income" style="font-weight:700;">${money(d.income)}</td>
                <td class="tabular c-expense" style="font-weight:700;">${money(d.expense)}</td>
                <td class="tabular ${d.net >= 0 ? 'c-income' : 'c-expense'}" style="font-weight:800;">${money(d.net)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
      <div class="helper-note" style="margin-top:6px;">اضغط على أي يوم في الجدول لعرض تفاصيله وإرسالها فوراً على الواتساب.</div>

      ${!w.isClosed && canEdit ? `
        <div class="field no-print" style="margin-top:12px;">
          <label for="weeklyNoteInput">ملاحظة الإغلاق الأسبوعي (اختياري)</label>
          <input id="weeklyNoteInput" type="text" maxlength="120" class="input" placeholder="مثلاً: تم جرد الكاش وتسليم المبلغ..." />
        </div>
      ` : ''}

      ${w.isClosed && w.note ? `
        <div class="weekly-card-note" style="margin-top:10px;">📝 <strong>ملاحظة الإغلاق:</strong> ${esc(w.note)}</div>
      ` : ''}

      <div class="day-query-wa-box no-print" style="margin-top:12px;">
        <label for="weeklyWaNumberInput" class="helper-note" style="display:block; margin-bottom:4px;">📲 رقم الواتساب المحفوظ لتصدير التقرير الأسبوعي:</label>
        <input id="weeklyWaNumberInput" type="tel" dir="ltr" inputmode="tel" value="${esc(savedWa)}" placeholder="0566791509" class="input tabular" />
      </div>

      <div class="archive-actions no-print" style="margin-top:12px;">
        ${!w.isClosed && canEdit ? `
          <button id="closeWeekBtn" type="button" class="btn-primary" style="flex:1; min-width:190px;">🔒 إغلاق الأسبوع (${formatDay(w.weekStart)} ← ${formatDay(w.weekEnd)})</button>
        ` : ''}
        <button id="weeklyWaBtn" type="button" class="btn-primary wa-btn" style="flex:1; min-width:190px;">📲 إرسال التقرير الأسبوعي واتساب</button>
        <button id="weeklyCopyBtn" type="button" class="btn-secondary">📋 نسخ التقرير</button>
        ${w.isClosed && canEdit ? `
          <button id="reopenWeekBtn" type="button" class="btn-danger">🔓 إعادة فتح الأسبوع</button>
        ` : ''}
      </div>
    `;

    document.getElementById('prevWeekBtn')?.addEventListener('click', () => {
      activeWeekSat = addDaysISO(activeWeekSat, -7);
      renderWeeklyPage();
    });
    document.getElementById('nextWeekBtn')?.addEventListener('click', () => {
      activeWeekSat = addDaysISO(activeWeekSat, 7);
      renderWeeklyPage();
    });
    document.getElementById('thisWeekBtn')?.addEventListener('click', () => {
      activeWeekSat = getWeekStartSaturday(todayISO());
      renderWeeklyPage();
    });
    currentCard.querySelectorAll('[data-weekly-day]').forEach(row => {
      row.addEventListener('click', () => openDayQueryModal(row.dataset.weeklyDay, 'all'));
    });

    document.getElementById('weeklyWaNumberInput')?.addEventListener('input', (ev) => {
      const v = String(ev.target.value || '').trim();
      safeSet(WA_PREF_KEY, v || DEFAULT_WA_NUMBER);
    });

    document.getElementById('weeklyWaBtn')?.addEventListener('click', () => {
      const waIn = (document.getElementById('weeklyWaNumberInput')?.value || '').trim();
      if (waIn) safeSet(WA_PREF_KEY, waIn);
      openWhatsAppWithText(buildWeeklyReportText(activeWeekSat));
    });
    document.getElementById('weeklyCopyBtn')?.addEventListener('click', () => {
      copyPlainText(buildWeeklyReportText(activeWeekSat), 'تم نسخ التقرير الأسبوعي الكامل');
    });

    document.getElementById('closeWeekBtn')?.addEventListener('click', () => {
      const noteVal = (document.getElementById('weeklyNoteInput')?.value || '').trim();
      confirmAction(`هل تريد تنفيذ الإغلاق الأسبوعي (السبت ${formatDay(w.weekStart)} ← الجمعة ${formatDay(w.weekEnd)})؟ سيتم حفظ ملخص الأسبوع في القائمة.`, () => {
        const curUser = getCurrentUser();
        const obj = {
          id: activeWeekSat,
          weekStart: w.weekStart,
          weekEnd: w.weekEnd,
          income: w.income,
          expense: w.expense,
          net: w.net,
          entriesCount: w.entriesCount,
          incomeCount: w.incomeCount,
          expenseCount: w.expenseCount,
          note: noteVal,
          daysSnapshot: w.days,
          closedAt: Date.now(),
          closedBy: curUser ? curUser.username : 'bashar'
        };
        if (!state.weeklyClosures || typeof state.weeklyClosures !== 'object') state.weeklyClosures = {};
        state.weeklyClosures[activeWeekSat] = obj;
        if (state.isDemo) state.isDemo = false;
        saveLocal();
        queueOp('weeklyClosures', activeWeekSat, 'put', obj);
        render();
        toast(`تم إغلاق أسبوع ${formatDay(w.weekStart)} ← ${formatDay(w.weekEnd)} — اضغط إرسال واتساب لتصديره`);
      }, 'نعم، إغلاق الأسبوع');
    });

    document.getElementById('reopenWeekBtn')?.addEventListener('click', () => {
      confirmAction(`هل تريد إعادة فتح إغلاق أسبوع (السبت ${formatDay(w.weekStart)} ← الجمعة ${formatDay(w.weekEnd)})؟`, () => {
        if (state.weeklyClosures) delete state.weeklyClosures[activeWeekSat];
        saveLocal();
        queueOp('weeklyClosures', activeWeekSat, 'del');
        render();
        toast('تمت إعادة فتح الأسبوع');
      }, 'نعم، إعادة فتح');
    });

    // History list of all closed Saturday->Friday weeks
    const map = state.weeklyClosures && typeof state.weeklyClosures === 'object' ? state.weeklyClosures : {};
    const keys = Object.keys(map).sort((a, b) => b.localeCompare(a));
    if (badgeEl) badgeEl.textContent = `${keys.length} أسبوع`;

    if (!keys.length) {
      if (totalsEl) totalsEl.innerHTML = '';
      histEl.innerHTML = '<div class="empty-state">لا توجد إغلاقات أسبوعية محفوظة بعد. كل يوم سبت اضغط على زر «إغلاق الأسبوع» بالأعلى ثم أرسل التقرير للواتساب.</div>';
      return;
    }

    const tot = keys.reduce((acc, k) => {
      const c = map[k];
      acc.i = round2(acc.i + (Number(c.income) || 0));
      acc.e = round2(acc.e + (Number(c.expense) || 0));
      acc.n = round2(acc.n + (Number(c.net) || 0));
      return acc;
    }, { i: 0, e: 0, n: 0 });

    if (totalsEl) {
      totalsEl.innerHTML = `
        <div class="archive-summary">
          <div><small>إجمالي مبيعات الأسابيع</small><br><b class="c-income tabular">${money(tot.i)}</b></div>
          <div><small>إجمالي مشتريات الأسابيع</small><br><b class="c-expense tabular">${money(tot.e)}</b></div>
          <div><small>إجمالي الصافي</small><br><b class="${tot.n >= 0 ? 'c-income' : 'c-expense'} tabular">${money(tot.n)}</b></div>
        </div>
      `;
    }

    histEl.innerHTML = `
      <div class="weekly-history-grid">
        ${keys.map(k => {
          const c = map[k];
          const wStart = c.weekStart || k;
          const wEnd = c.weekEnd || getWeekEndFriday(k);
          const net = Number(c.net) || 0;
          const closedOn = c.closedAt ? new Date(c.closedAt).toLocaleDateString('ar-SA') : '-';
          return `
            <div class="weekly-card ${k === activeWeekSat ? 'active-week' : ''}">
              <div class="weekly-card-head">
                <strong>📆 ${formatDay(wStart)} ← ${formatDay(wEnd)}</strong>
                <span class="status-badge closed">مغلق</span>
              </div>
              <div class="list-meta tabular">السبت ${formatDay(wStart)} إلى الجمعة ${formatDay(wEnd)} (${String(wEnd).slice(0, 4)})</div>
              <div class="weekly-card-row"><span>المبيعات</span><b class="c-income tabular">${money(c.income)}</b></div>
              <div class="weekly-card-row"><span>المشتريات</span><b class="c-expense tabular">${money(c.expense)}</b></div>
              <div class="weekly-card-row"><span>الصافي</span><b class="${net >= 0 ? 'c-income' : 'c-expense'} tabular">${money(net)}</b></div>
              <div class="list-meta">الحركات: ${c.entriesCount || 0} • أُغلق: ${closedOn}</div>
              ${c.note ? `<div class="weekly-card-note">📝 ${esc(c.note)}</div>` : ''}
              <div class="weekly-card-actions no-print">
                <button type="button" class="chip-btn" data-wk-view="${esc(k)}">عرض الأيام</button>
                <button type="button" class="chip-btn" data-wk-wa="${esc(k)}">📲 واتساب</button>
                <button type="button" class="chip-btn" data-wk-copy="${esc(k)}">📋 نسخ</button>
                ${canEdit ? `<button type="button" class="icon-btn" data-wk-del="${esc(k)}" title="إعادة فتح الأسبوع">✕</button>` : ''}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    histEl.querySelectorAll('[data-wk-view]').forEach(btn => {
      btn.addEventListener('click', () => {
        activeWeekSat = btn.dataset.wkView;
        renderWeeklyPage();
        currentCard.scrollIntoView({ behavior: 'smooth' });
      });
    });
    histEl.querySelectorAll('[data-wk-wa]').forEach(btn => {
      btn.addEventListener('click', () => openWhatsAppWithText(buildWeeklyReportText(btn.dataset.wkWa)));
    });
    histEl.querySelectorAll('[data-wk-copy]').forEach(btn => {
      btn.addEventListener('click', () => copyPlainText(buildWeeklyReportText(btn.dataset.wkCopy), 'تم نسخ التقرير الأسبوعي'));
    });
    histEl.querySelectorAll('[data-wk-del]').forEach(btn => {
      btn.addEventListener('click', () => {
        const satKey = btn.dataset.wkDel;
        confirmAction(`إعادة فتح إغلاق أسبوع ${formatDay(satKey)}؟`, () => {
          if (state.weeklyClosures) delete state.weeklyClosures[satKey];
          saveLocal();
          queueOp('weeklyClosures', satKey, 'del');
          render();
          toast('تمت إعادة فتح الأسبوع');
        }, 'نعم، إعادة فتح');
      });
    });
  }

  // ==================== QUICK DAY QUERY & INSTANT SEND ====================
  function parseArabicDayQuery(raw) {
    const text = toAsciiDigits(String(raw || '').trim());
    if (!text) return { date: dqDate, type: dqType, parsedAny: false };

    const hasIncome = /(مبيعات|بيع|دخل|ايراد|إيراد|المبيعات|الدخل)/.test(text);
    const hasExpense = /(مشتريات|شراء|خرج|صرف|مصروف|مصاريف|المشتريات|الخرج)/.test(text);
    let nextType = dqType;
    if (hasIncome && hasExpense) nextType = 'all';
    else if (hasIncome) nextType = 'income';
    else if (hasExpense) nextType = 'expense';
    else if (/(الكل|ملخص|تقرير|حساب)/.test(text)) nextType = 'all';

    let nextDate = null;
    const today = todayISO();
    const curYear = Number(activeMonth.slice(0, 4)) || new Date().getFullYear();
    const pad2 = n => String(n).padStart(2, '0');

    // Relative Arabic dates
    if (/(قبل\s*(امس|أمس)|اول\s*(امس|أمس)|أول\s*(امس|أمس))/.test(text)) {
      nextDate = addDaysISO(today, -2);
    } else if (/(امس|أمس|البارح|البارحة|البارحه)/.test(text)) {
      nextDate = addDaysISO(today, -1);
    } else if (/(اليوم|النهارده)/.test(text)) {
      nextDate = today;
    }

    // YYYY-MM-DD or YYYY/MM/DD
    if (!nextDate) {
      const mIso = text.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
      if (mIso) {
        const y = Number(mIso[1]), m = Number(mIso[2]), d = Number(mIso[3]);
        if (m >= 1 && m <= 12 && d >= 1 && d <= 31) nextDate = `${y}-${pad2(m)}-${pad2(d)}`;
      }
    }

    // DD/MM/YYYY or DD-MM-YYYY
    if (!nextDate) {
      const mDmy = text.match(/(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
      if (mDmy) {
        const d = Number(mDmy[1]), m = Number(mDmy[2]), y = Number(mDmy[3]);
        if (m >= 1 && m <= 12 && d >= 1 && d <= 31) nextDate = `${y}-${pad2(m)}-${pad2(d)}`;
      }
    }

    // DD/MM or DD-MM
    if (!nextDate) {
      const mDm = text.match(/(\d{1,2})[-/](\d{1,2})/);
      if (mDm) {
        const d = Number(mDm[1]), m = Number(mDm[2]);
        if (m >= 1 && m <= 12 && d >= 1 && d <= 31) nextDate = `${curYear}-${pad2(m)}-${pad2(d)}`;
      }
    }

    // Arabic month name + day number (e.g. "15 ديسمبر" or "ديسمبر 15")
    if (!nextDate) {
      const monthPatterns = [
        { m: 1, re: /يناير/ }, { m: 2, re: /فبراير/ }, { m: 3, re: /مارس/ },
        { m: 4, re: /[أا]بريل/ }, { m: 5, re: /مايو/ }, { m: 6, re: /يونيو/ },
        { m: 7, re: /يوليو/ }, { m: 8, re: /[أا]غسطس/ }, { m: 9, re: /سبتمبر/ },
        { m: 10, re: /[أا]كتوبر/ }, { m: 11, re: /نوفمبر/ }, { m: 12, re: /ديسمبر/ }
      ];
      for (const mp of monthPatterns) {
        if (mp.re.test(text)) {
          const dayMatch = text.match(/\b(\d{1,2})\b/);
          const yearMatch = text.match(/\b(20\d{2})\b/);
          if (dayMatch) {
            const d = Number(dayMatch[1]);
            const y = yearMatch ? Number(yearMatch[1]) : curYear;
            if (d >= 1 && d <= 31) {
              nextDate = `${y}-${pad2(mp.m)}-${pad2(d)}`;
              break;
            }
          }
        }
      }
    }

    // Bare day number in current active month (e.g. "مبيعات 15" or "يوم 5")
    if (!nextDate) {
      const bareDay = text.match(/(?:يوم|تاريخ|\s|^)(\d{1,2})(?:\s|$)/);
      if (bareDay) {
        const d = Number(bareDay[1]);
        if (d >= 1 && d <= 31) nextDate = `${activeMonth}-${pad2(d)}`;
      }
    }

    return {
      date: nextDate || dqDate,
      type: nextType,
      parsedAny: Boolean(nextDate || hasIncome || hasExpense || /(الكل|ملخص|تقرير|حساب)/.test(text))
    };
  }

  function buildDayQueryReportText(dateISO, typeFilter) {
    const store = authConfig.storeName || 'تسالي فاهم';
    const dayAll = (state.entries || []).filter(e => e.date === dateISO);
    const incEntries = dayAll.filter(e => e.type === 'income');
    const expEntries = dayAll.filter(e => e.type === 'expense');
    const incTotal = round2(incEntries.reduce((s, e) => s + (Number(e.amount) || 0), 0));
    const expTotal = round2(expEntries.reduce((s, e) => s + (Number(e.amount) || 0), 0));
    const netTotal = round2(incTotal - expTotal);

    const titleMap = {
      income: 'مبيعات يوم',
      expense: 'مشتريات يوم',
      all: 'ملخص يوم'
    };

    const lines = [
      `📊 *${store}* — ${titleMap[typeFilter] || 'ملخص يوم'} ${formatFullDateAr(dateISO)}`,
      `التاريخ: ${dateISO}`,
      `━━━━━━━━━━━━━━`
    ];

    if (typeFilter === 'income') {
      lines.push(`💚 إجمالي المبيعات: ${money(incTotal)} (${incEntries.length} حركة)`);
      if (incEntries.length) {
        lines.push('', 'التفاصيل:');
        incEntries.forEach((e, i) => {
          lines.push(`${i + 1}. +${money(e.amount)} — ${e.note || 'مبيعات'}`);
        });
      } else {
        lines.push('لا توجد مبيعات مسجلة في هذا التاريخ.');
      }
    } else if (typeFilter === 'expense') {
      lines.push(`🔴 إجمالي المشتريات: ${money(expTotal)} (${expEntries.length} حركة)`);
      if (expEntries.length) {
        lines.push('', 'التفاصيل:');
        expEntries.forEach((e, i) => {
          lines.push(`${i + 1}. -${money(e.amount)} — ${e.note || 'مشتريات'}`);
        });
      } else {
        lines.push('لا توجد مشتريات مسجلة في هذا التاريخ.');
      }
    } else {
      lines.push(`💚 المبيعات: ${money(incTotal)} (${incEntries.length})`);
      lines.push(`🔴 المشتريات: ${money(expTotal)} (${expEntries.length})`);
      lines.push(`💰 الصافي: ${money(netTotal)}`);
      if (dayAll.length) {
        lines.push('', 'التفاصيل:');
        dayAll.forEach((e, i) => {
          const sign = e.type === 'income' ? '+' : '-';
          const kind = e.type === 'income' ? 'مبيعات' : 'مشتريات';
          lines.push(`${i + 1}. ${sign}${money(e.amount)} (${kind}) — ${e.note || kind}`);
        });
      } else {
        lines.push('لا توجد حركات مسجلة في هذا التاريخ.');
      }
    }
    return lines.join('\n');
  }

  function renderDayQueryResult() {
    const resEl = document.getElementById('dayQueryResult');
    const dateInput = document.getElementById('dayQueryDate');
    if (!resEl) return;
    if (dateInput && dateInput.value !== dqDate) dateInput.value = dqDate;

    document.querySelectorAll('.dq-type-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.dqType === dqType);
    });

    const dayAll = (state.entries || []).filter(e => e.date === dqDate);
    const incEntries = dayAll.filter(e => e.type === 'income');
    const expEntries = dayAll.filter(e => e.type === 'expense');
    const incTotal = round2(incEntries.reduce((s, e) => s + (Number(e.amount) || 0), 0));
    const expTotal = round2(expEntries.reduce((s, e) => s + (Number(e.amount) || 0), 0));
    const netTotal = round2(incTotal - expTotal);

    const shown = dqType === 'income' ? incEntries : (dqType === 'expense' ? expEntries : dayAll);
    const locked = isMonthLocked(dqDate);

    let kpisHtml = '';
    if (dqType === 'income') {
      kpisHtml = `
        <div class="dq-kpi"><span class="dq-kpi-label">إجمالي المبيعات</span><span class="dq-kpi-val tabular c-income">${money(incTotal)}</span></div>
        <div class="dq-kpi"><span class="dq-kpi-label">عدد حركات المبيعات</span><span class="dq-kpi-val tabular">${incEntries.length}</span></div>
      `;
    } else if (dqType === 'expense') {
      kpisHtml = `
        <div class="dq-kpi"><span class="dq-kpi-label">إجمالي المشتريات</span><span class="dq-kpi-val tabular c-expense">${money(expTotal)}</span></div>
        <div class="dq-kpi"><span class="dq-kpi-label">عدد حركات المشتريات</span><span class="dq-kpi-val tabular">${expEntries.length}</span></div>
      `;
    } else {
      kpisHtml = `
        <div class="dq-kpi"><span class="dq-kpi-label">المبيعات</span><span class="dq-kpi-val tabular c-income">${money(incTotal)}</span></div>
        <div class="dq-kpi"><span class="dq-kpi-label">المشتريات</span><span class="dq-kpi-val tabular c-expense">${money(expTotal)}</span></div>
        <div class="dq-kpi"><span class="dq-kpi-label">صافي اليوم</span><span class="dq-kpi-val tabular ${netTotal >= 0 ? 'c-income' : 'c-expense'}">${money(netTotal)}</span></div>
      `;
    }

    let listHtml = '';
    if (shown.length) {
      listHtml = `<div class="dq-list">${shown.map(e => {
        const isInc = e.type === 'income';
        return `
          <div class="dq-row">
            <div style="min-width:0;">
              <div style="font-weight:700; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc(e.note || (isInc ? 'مبيعات' : 'مشتريات'))}</div>
              <div class="list-meta">${isInc ? 'مبيعات (دخل)' : 'مشتريات (خرج)'}</div>
            </div>
            <div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
              ${e.image ? `<button type="button" class="entry-thumb-btn" data-dq-img="${esc(e.id)}" title="عرض الصورة"><img src="${esc(e.image)}" alt="صورة" /></button>` : ''}
              <strong class="tabular ${isInc ? 'c-income' : 'c-expense'}" dir="ltr">${isInc ? '+' : '-'}${money(e.amount).replace(' ر.س', '')} ر.س</strong>
            </div>
          </div>
        `;
      }).join('')}</div>`;
    } else {
      const otherHint = dqType === 'income' && expEntries.length
        ? `<button type="button" class="chip-btn" data-dq-switch="expense" style="margin-top:6px;">توجد ${expEntries.length} حركة مشتريات في هذا اليوم — اعرضها</button>`
        : (dqType === 'expense' && incEntries.length
          ? `<button type="button" class="chip-btn" data-dq-switch="income" style="margin-top:6px;">توجد ${incEntries.length} حركة مبيعات في هذا اليوم — اعرضها</button>`
          : '');
      const emptyLabel = dqType === 'income' ? 'لا توجد مبيعات مسجلة في هذا التاريخ.' : (dqType === 'expense' ? 'لا توجد مشتريات مسجلة في هذا التاريخ.' : 'لا توجد حركات مسجلة في هذا التاريخ.');
      listHtml = `<div class="empty-state" style="padding:12px;">${emptyLabel}${otherHint ? `<br>${otherHint}` : ''}</div>`;
    }

    resEl.innerHTML = `
      <div class="dq-head">
        <div class="dq-date-title">📅 ${formatFullDateAr(dqDate)}</div>
        ${locked ? '<span class="status-badge closed">🔒 شهر مقفل</span>' : ''}
      </div>
      <div class="dq-kpis">${kpisHtml}</div>
      ${listHtml}
    `;

    resEl.querySelectorAll('[data-dq-img]').forEach(btn => {
      btn.addEventListener('click', () => {
        const item = state.entries.find(x => x.id === btn.dataset.dqImg);
        if (item && item.image) openImageModal(item.image, item.note || formatDay(item.date));
      });
    });
    resEl.querySelectorAll('[data-dq-switch]').forEach(btn => {
      btn.addEventListener('click', () => {
        dqType = btn.dataset.dqSwitch;
        renderDayQueryResult();
      });
    });
  }

  function openDayQueryModal(initialDate, initialType) {
    dqDate = initialDate || todayISO();
    dqType = initialType || 'all';
    const textEl = document.getElementById('dayQueryText');
    if (textEl) textEl.value = '';
    const waEl = document.getElementById('dayQueryWaInput');
    if (waEl) waEl.value = getSavedWhatsApp();
    renderDayQueryResult();
    document.getElementById('dayQueryModal').classList.remove('hidden');
  }

  let archiveSel = null;
  function renderArchivePage() {
    const cl = state.closures || {};
    const keys = Object.keys(cl).sort((x, y) => y.localeCompare(x));
    document.getElementById('archiveCountBadge').textContent = `${keys.length} شهر مؤرشف`;
    const cards = document.getElementById('archiveCards');
    const sum = document.getElementById('archiveSummary');
    const det = document.getElementById('archiveDetail');
    if (!keys.length) {
      sum.innerHTML = '';
      cards.innerHTML = '<div class="empty-state">لا توجد شهور مؤرشفة بعد. قفّل أي شهر من صفحة التقفيل وسيظهر هنا.</div>';
      det.classList.add('hidden');
      return;
    }
    const tot = keys.reduce((t, k) => { const c = cl[k]; t.i += +c.income || 0; t.e += +c.expense || 0; t.n += +c.netProfit || 0; return t; }, { i: 0, e: 0, n: 0 });
    sum.innerHTML = `<div class="archive-summary"><div><small>إجمالي المبيعات</small><br><b class="c-income">${money(tot.i)}</b></div><div><small>إجمالي المشتريات</small><br><b class="c-expense">${money(tot.e)}</b></div><div><small>إجمالي الصافي</small><br><b class="${tot.n >= 0 ? 'c-income' : 'c-expense'}">${money(tot.n)}</b></div></div>`;
    cards.innerHTML = keys.map(k => {
      const c = cl[k]; const n = +c.netProfit || 0;
      return `<div class="archive-card ${k === archiveSel ? 'sel' : ''}" data-arch="${esc(k)}"><h3>📅 ${formatMonth(k)}</h3>
        <div class="row"><span>المبيعات</span><b class="c-income">${money(c.income)}</b></div>
        <div class="row"><span>المشتريات</span><b class="c-expense">${money(c.expense)}</b></div>
        <div class="row"><span>الرواتب والثابتة</span><b class="c-fixed">${money((+c.workersTotal || 0) + (+c.fixedTotal || 0))}</b></div>
        <div class="row"><span>الصافي</span><b class="${n >= 0 ? 'c-income' : 'c-expense'}">${money(n)}</b></div>
        <small>أُرشف: ${c.closedAt ? new Date(c.closedAt).toLocaleDateString('ar-SA') : '-'}</small></div>`;
    }).join('');
    cards.querySelectorAll('[data-arch]').forEach(el => el.addEventListener('click', () => { archiveSel = el.dataset.arch; renderArchivePage(); det.scrollIntoView({ behavior: 'smooth' }); }));
    if (!archiveSel || !cl[archiveSel]) { det.classList.add('hidden'); return; }
    const mk = archiveSel, c = cl[mk], n = +c.netProfit || 0;
    const ents = state.entries.filter(e => monthOf(e.date) === mk).sort((x, y) => String(x.date).localeCompare(String(y.date)));
    const ws = Array.isArray(c.workersSnapshot) ? c.workersSnapshot : [];
    const fx = Array.isArray(c.fixedSnapshot) ? c.fixedSnapshot : [];
    const canEdit = canCurrentUserEdit();
    det.classList.remove('hidden');
    det.innerHTML = `<div class="card-head"><h2 class="card-title">تفاصيل ${formatMonth(mk)}</h2><span class="status-badge closed">مقفل</span></div>
      <div class="archive-summary"><div><small>المبيعات</small><br><b class="c-income">${money(c.income)}</b></div><div><small>المشتريات</small><br><b class="c-expense">${money(c.expense)}</b></div><div><small>الرواتب</small><br><b>${money(c.workersTotal)}</b></div><div><small>الثابتة</small><br><b>${money(c.fixedTotal)}</b></div><div><small>الصافي</small><br><b class="${n >= 0 ? 'c-income' : 'c-expense'}">${money(n)}</b></div></div>
      <div class="archive-actions"><button class="btn-secondary" id="archGo">فتح الشهر في اليومي</button><button class="btn-secondary" id="archJson">تنزيل ملف الأرشيف</button><button class="btn-secondary" id="archCsv">تصدير Excel</button><button class="btn-secondary" id="archPrint">طباعة</button>${canEdit ? '<button class="btn-danger" id="archReopen">إعادة فتح الشهر</button>' : ''}</div>
      <h3>👷 العمال (${ws.length})</h3>${ws.length ? `<div class="table-wrap"><table><thead><tr><th>الاسم</th><th>المستحق</th></tr></thead><tbody>${ws.map(w => `<tr><td>${esc(w.name)}</td><td class="tabular">${money(w.due ?? w.amount ?? w.salary)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty-state">لا يوجد</div>'}
      <h3>🧾 التكاليف الثابتة (${fx.length})</h3>${fx.length ? `<div class="table-wrap"><table><thead><tr><th>البند</th><th>الفترة</th><th>الشهري</th></tr></thead><tbody>${fx.map(f => `<tr><td>${esc(f.name || f.title)}</td><td class="tabular list-meta">${f.startDate ? (f.endDate ? `${formatShortDateAr(f.startDate)} ← ${formatShortDateAr(f.endDate)}` : `من ${formatShortDateAr(f.startDate)}`) : '-'}</td><td class="tabular">${money(f.due ?? f.amount)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty-state">لا يوجد</div>'}
      <h3>📒 الحركات (${ents.length})</h3>${ents.length ? `<div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>النوع</th><th>المبلغ</th><th>ملاحظة</th></tr></thead><tbody>${ents.map(e => `<tr><td>${esc(e.date)}</td><td>${e.type === 'income' ? 'مبيعات' : 'مشتريات'}</td><td class="tabular ${e.type === 'income' ? 'c-income' : 'c-expense'}">${money(e.amount)}</td><td>${esc(e.note || '')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty-state">لا توجد حركات</div>'}`;
    document.getElementById('archGo').onclick = () => { activeMonth = mk; activePage = 'daily'; render(); };
    document.getElementById('archPrint').onclick = () => window.print();
    document.getElementById('archJson').onclick = () => downloadFile(`tasali-${mk}.json`, JSON.stringify({ month: mk, closure: c, entries: ents }, null, 2), 'application/json');
    document.getElementById('archCsv').onclick = () => {
      const rows = [['التاريخ', 'النوع', 'المبلغ', 'ملاحظة'], ...ents.map(e => [e.date, e.type === 'income' ? 'مبيعات' : 'مشتريات', e.amount, (e.note || '').replace(/"/g, '""')])];
      downloadFile(`tasali-${mk}.csv`, '\ufeff' + rows.map(r => r.map(v => `"${v}"`).join(',')).join('\n'), 'text/csv;charset=utf-8');
    };
    const ro = document.getElementById('archReopen');
    if (ro) ro.onclick = () => confirmAction(`إعادة فتح شهر ${formatMonth(mk)} للتعديل؟`, () => {
      delete state.closures[mk]; archiveSel = null; saveLocal(); queueOp('closures', mk, 'del'); render(); toast('تمت إعادة فتح الشهر');
    }, 'نعم، إعادة فتح');
  }

  let selectedChartBar = null; // { mk: 'YYYY-MM', metric: 'inc' | 'exp' | 'net' }

  function renderChartPage() {
    const monthSet = new Set([activeMonth, ...Object.keys(state.closures || {})]);
    state.entries.forEach(e => {
      const mk = monthOf(e.date);
      if (mk && mk.length === 7) monthSet.add(mk);
    });
    const monthsAsc = Array.from(monthSet).sort((a, b) => a.localeCompare(b)).slice(-12);
    const data = monthsAsc.map(mk => {
      const s = getMonthSummary(mk);
      return {
        mk,
        label: formatMonth(mk),
        inc: s.income,
        exp: s.expense,
        fixedAndWorkers: s.totalFixedAndWorkers,
        net: s.netProfit
      };
    });

    const totalInc = round2(data.reduce((s, d) => s + d.inc, 0));
    const totalNet = round2(data.reduce((s, d) => s + d.net, 0));
    const best = data.reduce((b, d) => (!b || d.net > b.net ? d : b), null);

    document.getElementById('chartSummaryStrip').innerHTML = `
      <div class="stat-card">
        <span class="stat-label">إجمالي المبيعات (${data.length} شهر)</span>
        <span class="stat-value tabular c-income">${money(totalInc)}</span>
      </div>
      <div class="stat-card ${totalNet >= 0 ? 'profit-pos' : 'profit-neg'}">
        <span class="stat-label">صافي الأرباح التراكمي</span>
        <span class="stat-value tabular ${totalNet >= 0 ? 'c-income' : 'c-expense'}">${money(totalNet)}</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">أفضل شهر ربحاً</span>
        <span class="stat-value tabular c-income" style="font-size:0.95rem; line-height:1.35;">${best ? `${esc(best.label)}<br><small style="font-weight:800;">${money(best.net)}</small>` : '-'}</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">الشهور المقفلة</span>
        <span class="stat-value tabular c-fixed">${Object.keys(state.closures || {}).length} شهر</span>
      </div>
    `;

    const wrap = document.getElementById('chartContainer');
    const infoEl = document.getElementById('chartSelectedInfo');
    if (!data.length) {
      if (infoEl) infoEl.innerHTML = '';
      wrap.innerHTML = `<div class="empty-state">لا توجد بيانات كافية للرسم البياني بعد.</div>`;
      return;
    }

    // Validate currently selected bar still exists in rendered months
    if (selectedChartBar && !data.some(d => d.mk === selectedChartBar.mk)) {
      selectedChartBar = null;
    }

    const metricMeta = {
      inc: { title: 'المبيعات', color: 'var(--income)', cls: 'c-income', icon: '💚' },
      exp: { title: 'المشتريات', color: 'var(--expense)', cls: 'c-expense', icon: '🔴' },
      net: { title: 'الربح الصافي', color: 'var(--primary)', cls: 'c-income', icon: '💰' }
    };

    // Render top info strip for selected bar (or prompt if none clicked yet)
    if (infoEl) {
      if (selectedChartBar) {
        const d = data.find(x => x.mk === selectedChartBar.mk);
        const m = selectedChartBar.metric;
        const val = d ? d[m] : 0;
        const meta = metricMeta[m] || metricMeta.inc;
        const valCls = m === 'net' ? (val >= 0 ? 'c-income' : 'c-expense') : meta.cls;
        const netWord = m === 'net' && val < 0 ? 'صافي الخسارة' : meta.title;
        infoEl.className = 'chart-selected-info has-sel';
        infoEl.innerHTML = `
          <div class="chart-sel-main">
            <span class="chart-sel-label">📅 ${esc(d.label)} • ${meta.icon} ${netWord}:</span>
            <span class="chart-sel-amount tabular ${valCls}">${money(val)}</span>
          </div>
          <div class="chart-sel-sub tabular">
            <span>المبيعات: <strong class="c-income">${money(d.inc)}</strong></span>
            <span>المشتريات: <strong class="c-expense">${money(d.exp)}</strong></span>
            ${d.fixedAndWorkers > 0 ? `<span>الثابتة والرواتب: <strong class="c-fixed">${money(d.fixedAndWorkers)}</strong></span>` : ''}
            <span>الصافي: <strong class="${d.net >= 0 ? 'c-income' : 'c-expense'}">${money(d.net)}</strong></span>
          </div>
        `;
      } else {
        infoEl.className = 'chart-selected-info';
        infoEl.innerHTML = `<span class="chart-sel-label">👆 اضغط على أي عمود بالأسفل (المبيعات أو المشتريات أو الربح الصافي) ليظهر المبلغ فوقه مباشرة.</span>`;
      }
    }

    const colW = 104;
    const padL = 24;
    const padR = 24;
    const width = Math.max(360, padL + padR + data.length * colW);
    const maxPos = Math.max(100, ...data.map(d => Math.max(d.inc, d.exp, d.net, 0)));
    const maxNeg = Math.max(0, ...data.map(d => (d.net < 0 ? Math.abs(d.net) : 0)));
    const topSpace = 44; // room for floating callout pill above the tallest bar
    const posArea = 136;
    const baseY = topSpace + posArea; // 180
    const negArea = maxNeg > 0 ? 48 : 8;
    const height = baseY + negArea + 28;
    const posScale = posArea / maxPos;
    const negScale = maxNeg > 0 ? Math.min(posScale, 42 / maxNeg) : posScale;

    let calloutSvg = '';

    const barsSvg = data.map((d, idx) => {
      const cx = padL + idx * colW + colW / 2;
      const bw = 22;
      const gap = 5;
      const barConfigs = [
        { metric: 'inc', x: cx - bw * 1.5 - gap, val: d.inc, color: 'var(--income)', label: 'المبيعات' },
        { metric: 'exp', x: cx - bw * 0.5, val: d.exp, color: 'var(--expense)', label: 'المشتريات' },
        { metric: 'net', x: cx + bw * 0.5 + gap, val: d.net, color: d.net >= 0 ? 'var(--primary)' : 'var(--expense)', label: d.net >= 0 ? 'الربح الصافي' : 'صافي الخسارة' }
      ];

      const groupBars = barConfigs.map(b => {
        const isPos = b.val >= 0;
        const h = Math.max(4, Math.abs(b.val) * (isPos ? posScale : negScale));
        const y = isPos ? baseY - h : baseY;
        const isSelected = Boolean(selectedChartBar && selectedChartBar.mk === d.mk && selectedChartBar.metric === b.metric);
        const dimOpacity = selectedChartBar ? (isSelected ? 1 : 0.42) : 0.9;

        if (isSelected) {
          const pillText = `${b.label}: ${money(b.val)}`;
          const pillW = Math.max(106, pillText.length * 7.2 + 18);
          const pillH = 26;
          const barCenterX = b.x + bw / 2;
          const pillX = Math.max(6, Math.min(width - pillW - 6, barCenterX - pillW / 2));
          const pillY = isPos ? Math.max(4, y - pillH - 8) : Math.max(4, baseY - pillH - 8);
          const pointerY = pillY + pillH;
          calloutSvg = `
            <g class="chart-callout" pointer-events="none">
              <rect x="${pillX}" y="${pillY}" width="${pillW}" height="${pillH}" rx="8" fill="${b.color}" />
              <polygon points="${barCenterX - 5},${pointerY} ${barCenterX + 5},${pointerY} ${barCenterX},${pointerY + 6}" fill="${b.color}" />
              <text x="${pillX + pillW / 2}" y="${pillY + 17}" text-anchor="middle" font-size="11.5" font-weight="800" fill="#ffffff">${esc(pillText)}</text>
            </g>
          `;
        }

        // Generous invisible tap target covering the whole column height so even small/zero bars are effortless to tap
        return `
          <g class="chart-bar-hit" data-chart-mk="${esc(d.mk)}" data-chart-metric="${b.metric}" role="button" tabindex="0" aria-label="${esc(d.label)} - ${b.label}: ${money(b.val)}">
            <rect x="${b.x - 2}" y="${topSpace - 6}" width="${bw + 4}" height="${posArea + negArea + 8}" fill="transparent" />
            <rect class="bar-vis" x="${b.x}" y="${y}" width="${bw}" height="${h}" rx="5" fill="${b.color}" opacity="${dimOpacity}" ${isSelected ? 'stroke="var(--text)" stroke-width="2"' : ''}>
              <title>${esc(d.label)} - ${b.label}: ${money(b.val)}</title>
            </rect>
          </g>
        `;
      }).join('');

      return `
        <g>
          ${groupBars}
          <text x="${cx}" y="${height - 8}" text-anchor="middle" font-size="11" font-weight="800" fill="var(--muted)">${esc(d.label)}</text>
        </g>
      `;
    }).join('');

    wrap.innerHTML = `
      <svg viewBox="0 0 ${width} ${height}" class="chart-svg" role="img" aria-label="الرسم البياني الشهري للربح والخسارة">
        <line x1="${padL}" y1="${baseY}" x2="${width - padR}" y2="${baseY}" stroke="var(--border)" stroke-width="1.5" />
        ${barsSvg}
        ${calloutSvg}
      </svg>
    `;

    wrap.querySelectorAll('.chart-bar-hit').forEach(el => {
      const selectBar = () => {
        const mk = el.dataset.chartMk;
        const metric = el.dataset.chartMetric;
        selectedChartBar = { mk, metric };
        renderChartPage();
      };
      el.addEventListener('click', selectBar);
      el.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          selectBar();
        }
      });
    });
  }

  function renderDailyTargetStrip(summary) {
    const el = document.getElementById('dailyTargetStrip');
    if (!el) return;
    const totalDays = daysInMonth(activeMonth);
    const fixedPlusWorkers = summary.totalFixedAndWorkers;
    const dailyCoverBase = totalDays > 0 ? round2(fixedPlusWorkers / totalDays) : 0;
    const tIso = todayISO();
    const targetDate = monthOf(tIso) === activeMonth ? tIso : '';
    const todaySales = targetDate
      ? state.entries.filter(e => e.date === targetDate && e.type === 'income').reduce((s, e) => s + (Number(e.amount) || 0), 0)
      : 0;

    const pct = dailyCoverBase > 0 ? Math.min(100, Math.round((todaySales / dailyCoverBase) * 100)) : 100;
    const coveredFixed = summary.income >= fixedPlusWorkers;

    el.innerHTML = `
      <div class="target-head">
        <span>🎯 تغطية التكاليف الثابتة والرواتب: <strong class="tabular">${money(dailyCoverBase)}</strong> / يوم</span>
        <span class="tabular ${coveredFixed ? 'c-income' : 'c-fixed'}">${targetDate ? `مبيعات اليوم: ${money(todaySales)} (${pct}%)` : `تغطية الشهر: ${money(summary.income)} / ${money(fixedPlusWorkers)}`}</span>
      </div>
      <div class="target-bar-bg">
        <div class="target-bar-fill ${pct >= 100 || coveredFixed ? 'done' : ''}" style="width:${targetDate ? pct : (fixedPlusWorkers > 0 ? Math.min(100, Math.round((summary.income / fixedPlusWorkers) * 100)) : 100)}%"></div>
      </div>
    `;
  }

  function buildAiReport(summary) {
    const totalDays = daysInMonth(activeMonth);
    const mEntries = state.entries.filter(e => monthOf(e.date) === activeMonth);
    const incEntries = mEntries.filter(e => e.type === 'income');
    const expEntries = mEntries.filter(e => e.type === 'expense');

    const fixedPlusWorkers = summary.totalFixedAndWorkers;
    const desiredProfit = Math.max(0, parseFloat(document.getElementById('aiDesiredProfit')?.value) || 0);

    // Gross margin ratio from actual sales & purchases
    const marginRatio = summary.income > 0
      ? Math.max(0.1, (summary.income - summary.expense) / summary.income)
      : 0.65; // realistic default 65% margin if no sales yet

    const dailyFixedOnly = round2(fixedPlusWorkers / totalDays);
    const monthlyBreakEvenSales = round2(fixedPlusWorkers / marginRatio);
    const dailyBreakEvenSales = round2(monthlyBreakEvenSales / totalDays);
    const monthlyTargetSales = round2((fixedPlusWorkers + desiredProfit) / marginRatio);
    const dailyTargetSales = round2(monthlyTargetSales / totalDays);

    // Group by day
    const byDay = {};
    mEntries.forEach(e => {
      if (!byDay[e.date]) byDay[e.date] = { inc: 0, exp: 0 };
      if (e.type === 'income') byDay[e.date].inc += Number(e.amount) || 0;
      else byDay[e.date].exp += Number(e.amount) || 0;
    });
    const daysArr = Object.entries(byDay).map(([d, v]) => ({ date: d, ...v, net: v.inc - v.exp }));
    const topExpDay = [...daysArr].sort((a, b) => b.exp - a.exp)[0] || null;
    const topIncDay = [...daysArr].sort((a, b) => b.inc - a.inc)[0] || null;
    const topExpItem = [...expEntries].sort((a, b) => (Number(b.amount) || 0) - (Number(a.amount) || 0))[0] || null;

    // Previous month comparison
    const prevMk = shiftMonth(activeMonth, -1);
    const prevSum = getMonthSummary(prevMk);

    const insights = [];
    const purchaseRatio = summary.income > 0 ? Math.round((summary.expense / summary.income) * 100) : 0;
    const fixedRatio = summary.income > 0 ? Math.round((fixedPlusWorkers / summary.income) * 100) : 0;

    if (summary.income === 0 && summary.expense === 0) {
      insights.push({
        type: 'info',
        title: 'بانتظار تسجيل المبيعات والمشتريات',
        body: `لتغطية الرواتب والتكاليف الثابتة (${money(fixedPlusWorkers)}) مع هامش ربح تقديري، تحتاج مبيعات يومية بمتوسط ${money(dailyBreakEvenSales)} يومياً.`
      });
    } else {
      if (summary.netProfit < 0) {
        insights.push({
          type: 'warn',
          title: 'تنبيه: صافي الشهر حالياً بالخسارة',
          body: `العجز الحالي ${money(Math.abs(summary.netProfit))}. لكي تقفل الشهر بدون خسارة تحتاج مبيعات إضافية أو تقليل المشتريات، والهدف اليومي المقترح هو ${money(dailyBreakEvenSales)}/يوم.`
        });
      } else {
        insights.push({
          type: 'good',
          title: 'أداء إيجابي: الشهر يحقق ربحاً صافياً',
          body: `صافي الربح حتى الآن ${money(summary.netProfit)} بنسبة هامش إجمالي ${Math.round(marginRatio * 100)}% بعد المشتريات.`
        });
      }

      if (purchaseRatio > 55) {
        insights.push({
          type: 'warn',
          title: `ارتفاع تكلفة المشتريات (${purchaseRatio}% من المبيعات)`,
          body: 'نسبة الخرج والمشتريات مرتفعة مقارنة بالمبيعات. راجع أسعار الموردين أو كميات الهدر اليومية.'
        });
      }

      if (fixedRatio > 45) {
        insights.push({
          type: 'warn',
          title: `ضغط التكاليف الثابتة والرواتب (${fixedRatio}% من المبيعات)`,
          body: `الثابتة والرواتب تستهلك ${fixedRatio}% من دخلك. زيادة المبيعات اليومية إلى ${money(dailyTargetSales)} ستخفض هذه النسبة وتزيد الربح الصافي.`
        });
      }

      if (prevSum.income > 0) {
        const diff = round2(summary.income - prevSum.income);
        insights.push({
          type: diff >= 0 ? 'good' : 'warn',
          title: `مقارنة مع ${formatMonth(prevMk)}`,
          body: diff >= 0
            ? `المبيعات ارتفعت بمقدار ${money(diff)} مقارنة بالشهر الماضي.`
            : `المبيعات أقل بمقدار ${money(Math.abs(diff))} عن الشهر الماضي.`
        });
      }
    }

    (state.fixed || []).forEach(f => {
      const badge = getFixedRenewalBadge(f);
      if (badge && (badge.cls === 'expired' || badge.cls === 'soon')) {
        insights.push({
          type: badge.cls === 'expired' ? 'danger' : 'warn',
          title: `تنبيه تجديد: ${f.name}`,
          body: `${badge.text} (تاريخ النهاية: ${formatShortDateAr(f.endDate)}). راجع صفحة التكاليف للتجديد أو التحديث.`
        });
      }
    });

    return {
      totalDays,
      dailyFixedOnly,
      dailyBreakEvenSales,
      dailyTargetSales,
      desiredProfit,
      fixedPlusWorkers,
      marginRatio,
      topExpDay,
      topIncDay,
      topExpItem,
      activeDaysCount: daysArr.length,
      avgDailyIncome: daysArr.length ? round2(summary.income / daysArr.length) : 0,
      avgDailyExpense: daysArr.length ? round2(summary.expense / daysArr.length) : 0,
      insights
    };
  }

  function renderAiPage(summary) {
    const r = buildAiReport(summary);

    document.getElementById('aiBreakEvenGrid').innerHTML = `
      <div class="closure-stat">
        <span>لتغطية الثابتة والرواتب فقط</span>
        <strong class="tabular c-fixed">${money(r.dailyFixedOnly)} / يوم</strong>
      </div>
      <div class="closure-stat">
        <span>نقطة التعادل (مع المشتريات)</span>
        <strong class="tabular c-expense">${money(r.dailyBreakEvenSales)} / يوم</strong>
      </div>
      <div class="closure-stat">
        <span>لتحقيق ربح ${money(r.desiredProfit)}</span>
        <strong class="tabular c-income">${money(r.dailyTargetSales)} / يوم</strong>
      </div>
      <div class="closure-stat">
        <span>متوسط مبيعاتك الفعلي</span>
        <strong class="tabular">${money(r.avgDailyIncome)} / يوم</strong>
      </div>
      <div class="closure-stat">
        <span>متوسط مشترياتك الفعلي</span>
        <strong class="tabular">${money(r.avgDailyExpense)} / يوم</strong>
      </div>
    `;

    document.getElementById('aiInsightsList').innerHTML = r.insights.map(it => `
      <div class="ai-item ${it.type}">
        <strong>${esc(it.title)}</strong>
        <div>${esc(it.body)}</div>
      </div>
    `).join('');

    const daysList = [];
    if (r.topExpDay && r.topExpDay.exp > 0) {
      daysList.push(`
        <div class="ai-item warn">
          <strong>أكثر يوم مشتريات وصرف: ${formatDay(r.topExpDay.date)}</strong>
          <div>تم صرف <span class="tabular">${money(r.topExpDay.exp)}</span> في هذا اليوم.</div>
        </div>
      `);
    }
    if (r.topExpItem) {
      daysList.push(`
        <div class="ai-item">
          <strong>أكبر فاتورة مشتريات مسجلة</strong>
          <div>${esc(r.topExpItem.note || 'مشتريات')} — <span class="tabular">${money(r.topExpItem.amount)}</span> (${formatDay(r.topExpItem.date)})</div>
        </div>
      `);
    }
    if (r.topIncDay && r.topIncDay.inc > 0) {
      daysList.push(`
        <div class="ai-item good">
          <strong>أعلى يوم مبيعات: ${formatDay(r.topIncDay.date)}</strong>
          <div>حقق مبيعات بقيمة <span class="tabular">${money(r.topIncDay.inc)}</span>.</div>
        </div>
      `);
    }
    if (!daysList.length) {
      daysList.push(`<div class="empty-state">سجّل حركات المبيعات والمشتريات ليظهر تحليل الأيام هنا.</div>`);
    }
    document.getElementById('aiDaysAnalysis').innerHTML = daysList.join('');
  }

  function renderNotesPage() {
    const notes = Array.isArray(state.notes) ? state.notes : [];
    const badge = document.getElementById('notesCountBadge');
    const wrap = document.getElementById('notesList');
    if (badge) badge.textContent = `${notes.length} ملاحظة`;
    if (!wrap) return;

    if (!notes.length) {
      wrap.innerHTML = `<div class="empty-state">لا توجد ملاحظات مسجلة بعد. أضف أول ملاحظة من الأعلى.</div>`;
      return;
    }

    const canEdit = canCurrentUserEdit();
    const sorted = [...notes].sort((a, b) => {
      if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
      return (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0);
    });

    wrap.innerHTML = sorted.map(n => {
      const catLabel = NOTE_CATS[n.category] || NOTE_CATS.general;
      const dateStr = n.createdAt ? new Date(n.createdAt).toLocaleDateString('ar-SA') : '';
      return `
        <article class="note-card ${n.pinned ? 'pinned' : ''}">
          <div class="note-card-head">
            <div class="note-title">${n.pinned ? '📌 ' : ''}${esc(n.title || 'ملاحظة')}</div>
            <span class="note-cat-badge ${n.category === 'important' ? 'important' : ''}">${esc(catLabel)}</span>
          </div>
          ${n.body ? `<div class="note-body">${esc(n.body)}</div>` : ''}
          <div class="note-card-foot">
            <span class="list-meta tabular">${esc(dateStr)}</span>
            ${canEdit ? `
              <div style="display:flex; align-items:center; gap:5px;">
                <button type="button" class="chip-btn no-print" data-pin-note="${esc(n.id)}" style="padding:3px 8px; font-size:0.72rem;">${n.pinned ? 'إلغاء التثبيت' : 'تثبيت'}</button>
                <button type="button" class="chip-btn no-print" data-edit-note="${esc(n.id)}" style="padding:3px 8px; font-size:0.72rem;">تعديل</button>
                <button type="button" class="icon-btn no-print" data-del-note="${esc(n.id)}" aria-label="حذف">✕</button>
              </div>
            ` : ''}
          </div>
        </article>
      `;
    }).join('');

    if (canEdit) {
      wrap.querySelectorAll('[data-pin-note]').forEach(btn => {
        btn.addEventListener('click', () => {
          const item = (state.notes || []).find(x => x.id === btn.dataset.pinNote);
          if (!item) return;
          item.pinned = !item.pinned;
          item.updatedAt = Date.now();
          saveLocal();
          queueOp('notes', item.id, 'put', item);
          renderNotesPage();
          toast(item.pinned ? 'تم تثبيت الملاحظة' : 'تم إلغاء التثبيت');
        });
      });
      wrap.querySelectorAll('[data-edit-note]').forEach(btn => {
        btn.addEventListener('click', () => openEditNote(btn.dataset.editNote));
      });
      wrap.querySelectorAll('[data-del-note]').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.delNote;
          state.notes = (state.notes || []).filter(x => x.id !== id);
          saveLocal();
          queueOp('notes', id, 'del');
          renderNotesPage();
          toast('تم حذف الملاحظة');
        });
      });
    }
  }

  function render() {
    document.getElementById('monthLabel').textContent = formatMonth(activeMonth);

    // Active page tabs & visibility across Desktop Nav, Bottom Nav, and Side Drawer
    document.querySelectorAll('.nav-tab, .bottom-tab[data-page], .drawer-item[data-page]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.page === activePage);
    });
    document.getElementById('pageDaily').classList.toggle('hidden', activePage !== 'daily');
    document.getElementById('pageWorkers').classList.toggle('hidden', activePage !== 'workers');
    document.getElementById('pageCosts').classList.toggle('hidden', activePage !== 'costs');
    document.getElementById('pageNotes').classList.toggle('hidden', activePage !== 'notes');
    document.getElementById('pageAi').classList.toggle('hidden', activePage !== 'ai');
    document.getElementById('pageWeekly').classList.toggle('hidden', activePage !== 'weekly');
    document.getElementById('pageClosure').classList.toggle('hidden', activePage !== 'closure');
    document.getElementById('pageChart').classList.toggle('hidden', activePage !== 'chart');
    document.getElementById('pageArchive').classList.toggle('hidden', activePage !== 'archive');

    applyPermissionsUI();
    if (activePage === 'notes') renderNotesPage();
    if (activePage === 'archive') renderArchivePage();
    if (activePage === 'weekly') renderWeeklyPage();

    // Show Saturday weekly-closure reminder strip on Saturdays if the finished Sat->Fri week is not yet closed
    const satStrip = document.getElementById('saturdayReminderStrip');
    if (satStrip) {
      const today = todayISO();
      const isSat = new Date().getDay() === 6;
      const finishedWeekStart = addDaysISO(today, -7); // last Saturday
      const finishedWeekEnd = addDaysISO(today, -1);   // yesterday Friday
      const alreadyClosedLastWeek = Boolean(state.weeklyClosures && state.weeklyClosures[finishedWeekStart]);
      const remTxt = document.getElementById('saturdayReminderText');
      if (remTxt && isSat) {
        remTxt.textContent = `📆 اليوم السبت — جاهز لإغلاق الأسبوع المنتهي (السبت ${formatDay(finishedWeekStart)} ← الجمعة ${formatDay(finishedWeekEnd)}).`;
      }
      satStrip.classList.toggle('hidden', !(isSat && !alreadyClosedLastWeek && activePage !== 'weekly'));
    }

    const summary = getMonthSummary(activeMonth);
    const isPos = summary.netProfit >= 0;

    // Smart Home Alert Strip (Expiring/Expired Fixed Costs + Pinned Notes)
    const alertStrip = document.getElementById('homeSmartAlertStrip');
    if (alertStrip) {
      const expiring = (state.fixed || [])
        .map(f => ({ f, badge: getFixedRenewalBadge(f) }))
        .filter(x => x.badge && (x.badge.cls === 'expired' || x.badge.cls === 'soon'))
        .sort((a, b) => a.badge.daysLeft - b.badge.daysLeft);
      const pinnedNotes = (state.notes || []).filter(n => n.pinned);
      const parts = [];
      let targetPage = 'notes';
      let isDanger = false;
      if (expiring.length) {
        const top = expiring[0];
        isDanger = top.badge.cls === 'expired';
        parts.push(`${isDanger ? '🔴' : '⏰'} ${esc(top.f.name)}: ${esc(top.badge.text)}`);
        targetPage = 'costs';
      }
      if (pinnedNotes.length) {
        parts.push(`📌 ${pinnedNotes.length} ملاحظة مثبتة`);
      }
      if (parts.length) {
        alertStrip.className = `home-smart-alert no-print${isDanger ? ' is-danger' : ''}`;
        alertStrip.innerHTML = `
          <span>${parts.join(' • ')}</span>
          <button type="button" id="homeAlertGoBtn" class="home-smart-alert-btn">عرض</button>
        `;
        document.getElementById('homeAlertGoBtn')?.addEventListener('click', () => {
          activePage = targetPage;
          render();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        });
      } else {
        alertStrip.classList.add('hidden');
        alertStrip.innerHTML = '';
      }
    }

    // Drawer pinned-notes pill
    const drawerPinBadge = document.getElementById('drawerPinnedNotesBadge');
    if (drawerPinBadge) {
      const pCount = (state.notes || []).filter(n => n.pinned).length;
      if (pCount > 0) {
        drawerPinBadge.textContent = `${pCount} مثبتة`;
        drawerPinBadge.classList.remove('hidden');
      } else {
        drawerPinBadge.classList.add('hidden');
      }
    }

    // Luxury Today Hero Card (Today's Sales / Purchases / Net + Daily Target Progress)
    const todayHeroEl = document.getElementById('todayHeroCard');
    if (todayHeroEl) {
      const curUser = getCurrentUser();
      const tIso = todayISO();
      const todayEntries = (state.entries || []).filter(e => e.date === tIso);
      const todaySales = round2(todayEntries.filter(e => e.type === 'income').reduce((s, e) => s + (Number(e.amount) || 0), 0));
      const todayPurchases = round2(todayEntries.filter(e => e.type === 'expense').reduce((s, e) => s + (Number(e.amount) || 0), 0));
      const todayNet = round2(todaySales - todayPurchases);

      const totalDays = daysInMonth(activeMonth);
      const fixedPlusWorkers = summary.totalFixedAndWorkers;
      const dailyCoverBase = totalDays > 0 ? round2(fixedPlusWorkers / totalDays) : 0;
      const isCurrentMonth = monthOf(tIso) === activeMonth;
      const progressPct = isCurrentMonth
        ? (dailyCoverBase > 0 ? Math.min(100, Math.round((todaySales / dailyCoverBase) * 100)) : 100)
        : (fixedPlusWorkers > 0 ? Math.min(100, Math.round((summary.income / fixedPlusWorkers) * 100)) : 100);
      const isCovered = isCurrentMonth ? (dailyCoverBase <= 0 || todaySales >= dailyCoverBase) : (summary.income >= fixedPlusWorkers);

      todayHeroEl.innerHTML = `
        <div class="today-hero-head">
          <div>
            <div class="today-hero-greet">أهلاً يا ${esc(curUser ? curUser.username : 'bashar')} • ملخص اليوم</div>
            <div class="today-hero-date">${formatFullDateAr(tIso)}</div>
          </div>
          <span class="today-hero-net tabular ${todayNet >= 0 ? 'c-income' : 'c-expense'}">صافي اليوم: ${money(todayNet)}</span>
        </div>
        <div class="today-hero-grid">
          <div class="today-hero-tile">
            <span class="today-hero-tile-label">مبيعات اليوم</span>
            <span class="today-hero-tile-val tabular c-income">${money(todaySales)}</span>
          </div>
          <div class="today-hero-tile">
            <span class="today-hero-tile-label">مشتريات اليوم</span>
            <span class="today-hero-tile-val tabular c-expense">${money(todayPurchases)}</span>
          </div>
        </div>
        <div class="today-hero-progress">
          <div class="today-hero-progress-head">
            <span>🎯 تغطية التكاليف والرواتب: <strong class="tabular">${money(dailyCoverBase)}</strong> / يوم</span>
            <span class="tabular ${isCovered ? 'c-income' : 'c-fixed'}">${isCurrentMonth ? `${progressPct}% اليوم` : `تغطية الشهر ${progressPct}%`}</span>
          </div>
          <div class="today-hero-bar-bg">
            <div class="today-hero-bar-fill ${isCovered ? 'done' : ''}" style="width:${progressPct}%"></div>
          </div>
        </div>
      `;
    }

    document.getElementById('summaryCards').innerHTML = `
      <div class="stat-card">
        <div class="stat-head-row">
          <span class="stat-label">مبيعات الشهر</span>
          <span class="stat-icon-pill inc">💚</span>
        </div>
        <span class="stat-value tabular c-income">${money(summary.income)}</span>
      </div>
      <div class="stat-card">
        <div class="stat-head-row">
          <span class="stat-label">مشتريات الشهر</span>
          <span class="stat-icon-pill exp">🔴</span>
        </div>
        <span class="stat-value tabular c-expense">${money(summary.expense)}</span>
      </div>
      <div class="stat-card">
        <div class="stat-head-row">
          <span class="stat-label">الرواتب والثابتة</span>
          <span class="stat-icon-pill fix">🧾</span>
        </div>
        <span class="stat-value tabular c-fixed">${money(summary.totalFixedAndWorkers)}</span>
      </div>
      <div class="stat-card ${isPos ? 'profit-pos' : 'profit-neg'}">
        <div class="stat-head-row">
          <span class="stat-label">${isPos ? 'الربح الصافي' : 'صافي الخسارة'}</span>
          <span class="stat-icon-pill net">💰</span>
        </div>
        <span class="stat-value tabular ${isPos ? 'c-income' : 'c-expense'}">${money(summary.netProfit)}</span>
      </div>
    `;

    renderDailyTargetStrip(summary);

    document.getElementById('demoNote').classList.toggle('hidden', !state.isDemo);

    document.querySelectorAll('.type-btn').forEach(btn => {
      btn.className = 'seg-btn type-btn';
      if (btn.dataset.type === entryType) {
        btn.classList.add(entryType === 'income' ? 'active-income' : 'active-expense');
      }
    });

    // Quick Note Presets & Dynamic Save Button Color
    const presetsEl = document.getElementById('entryNotePresets');
    if (presetsEl) {
      const presets = entryType === 'income'
        ? ['مبيعات كاش', 'مبيعات مدى / شبكة', 'طلبات توصيل', 'مبيعات المساء']
        : ['شراء بضاعة', 'بطاطس وزيت', 'علب وأكياس', 'مقاضي المحل'];
      presetsEl.innerHTML = presets.map(p => `<button type="button" class="note-preset-chip" data-note-preset="${esc(p)}">${esc(p)}</button>`).join('');
      presetsEl.querySelectorAll('[data-note-preset]').forEach(btn => {
        btn.addEventListener('click', () => {
          const noteInp = document.getElementById('entryNote');
          if (noteInp) noteInp.value = btn.dataset.notePreset;
          const amtInp = document.getElementById('entryAmount');
          if (amtInp && !amtInp.value) amtInp.focus();
        });
      });
    }
    const addEntryBtn = document.getElementById('addEntryBtn');
    if (addEntryBtn) {
      addEntryBtn.classList.toggle('btn-save-income', entryType === 'income');
      addEntryBtn.classList.toggle('btn-save-expense', entryType === 'expense');
      addEntryBtn.textContent = entryType === 'income' ? 'حفظ المبيعات' : 'حفظ المشتريات';
    }

    // Page 2 & 3: Workers & Fixed Costs
    renderWorkersList(summary);
    renderFixedList(summary);

    // Page 4: AI Analyst
    if (activePage === 'ai') renderAiPage(summary);

    // Page 5: Closure & Archive
    if (activePage === 'closure') renderClosurePage(summary);

    // Page 6: Profit/Loss Chart
    if (activePage === 'chart') renderChartPage();

    // Page 1: Daily details
    document.querySelectorAll('.view-btn').forEach(btn => {
      btn.className = 'seg-btn view-btn';
      if (btn.dataset.view === detailView) btn.classList.add('active-tab');
    });

    const monthEntries = state.entries.filter(e => monthOf(e.date) === activeMonth);
    const details = document.getElementById('detailsContent');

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
              ${canCurrentUserEdit() && !isMonthLocked(e.date) ? `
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
          const ent = state.entries.find(x => x.id === id);
          if (ent && isMonthLocked(ent.date)) { lockedToast(ent.date); return; }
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
    if (isMonthLocked(e.date)) { lockedToast(e.date); return; }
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
    if (isMonthLocked(date)) { lockedToast(date); return; }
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

  // 6-Page Navigation, Side Drawer & Bottom Nav
  function openDrawer() {
    document.getElementById('drawerBackdrop').classList.remove('hidden');
    document.getElementById('sideDrawer').classList.remove('hidden');
  }

  function closeDrawer() {
    document.getElementById('drawerBackdrop').classList.add('hidden');
    document.getElementById('sideDrawer').classList.add('hidden');
  }

  document.getElementById('openMenuBtn').addEventListener('click', openDrawer);
  document.getElementById('bottomMenuBtn').addEventListener('click', openDrawer);
  document.getElementById('closeDrawerBtn').addEventListener('click', closeDrawer);
  document.getElementById('drawerBackdrop').addEventListener('click', closeDrawer);

  document.getElementById('drawerProfileBtn').addEventListener('click', () => {
    closeDrawer();
    updateProfileModalUI();
    document.getElementById('profileModal').classList.remove('hidden');
  });

  document.getElementById('drawerLockBtn').addEventListener('click', () => {
    closeDrawer();
    lockApp();
    toast('تم قفل التطبيق');
  });

  document.querySelectorAll('.nav-tab, .bottom-tab[data-page], .drawer-item[data-page]').forEach(btn => {
    btn.addEventListener('click', () => {
      activePage = btn.dataset.page;
      closeDrawer();
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  document.getElementById('goClosureBtn').addEventListener('click', () => {
    activePage = 'closure';
    render();
  });

  document.getElementById('aiDesiredProfit').addEventListener('input', () => {
    if (activePage === 'ai') renderAiPage(getMonthSummary(activeMonth));
  });

  document.getElementById('copyAiSummaryBtn').addEventListener('click', async () => {
    const summary = getMonthSummary(activeMonth);
    const r = buildAiReport(summary);
    const txt = [
      `تقرير محل ${authConfig.storeName || 'تسالي فاهم'} - ${formatMonth(activeMonth)}:`,
      `- المبيعات: ${money(summary.income)}`,
      `- المشتريات: ${money(summary.expense)}`,
      `- رواتب العمال: ${money(summary.workersTotal)}`,
      `- التكاليف الثابتة: ${money(summary.fixedTotal)}`,
      `- صافي الربح/الخسارة: ${money(summary.netProfit)}`,
      `- لتغطية الثابتة والرواتب فقط: ${money(r.dailyFixedOnly)}/يوم`,
      `- نقطة التعادل مع المشتريات: ${money(r.dailyBreakEvenSales)}/يوم`,
      `- لتحقيق ربح ${money(r.desiredProfit)}: ${money(r.dailyTargetSales)}/يوم`,
      r.topExpDay ? `- أكثر يوم مشتريات: ${formatDay(r.topExpDay.date)} (${money(r.topExpDay.exp)})` : '',
      r.topIncDay ? `- أعلى يوم مبيعات: ${formatDay(r.topIncDay.date)} (${money(r.topIncDay.inc)})` : '',
      '',
      'الملاحظات:',
      ...r.insights.map(i => `• ${i.title}: ${i.body}`)
    ].filter(Boolean).join('\n');
    try {
      await navigator.clipboard.writeText(txt);
      toast('تم نسخ التقرير! الصقه في ChatGPT أو أي مكان');
    } catch {
      window.prompt('انسخ التقرير التالي:', txt);
    }
  });

  // Worker Builder & Edit Worker Modal
  function updateWorkerAddPreview() {
    const salary = parseFloat(document.getElementById('workerMonthlySalary').value);
    const startDate = document.getElementById('workerStartDate').value;
    const prev = document.getElementById('workerAddPreview');
    if (salary > 0 && startDate) {
      const calc = calcWorkerForMonth({ salary, startDate, active: true }, activeMonth);
      prev.textContent = `مستحق في ${formatMonth(activeMonth)}: ${money(calc.due)} (${calc.workedDays} من ${calc.totalDays} يوم)`;
      prev.classList.remove('hidden');
    } else {
      prev.classList.add('hidden');
    }
  }

  ['workerMonthlySalary', 'workerStartDate'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', updateWorkerAddPreview);
  });

  document.getElementById('addWorkerBtn').addEventListener('click', () => {
    if (!canCurrentUserEdit()) return;
    const name = document.getElementById('workerName').value.trim();
    const salary = parseFloat(document.getElementById('workerMonthlySalary').value);
    const startDate = document.getElementById('workerStartDate').value || todayISO();
    if (!name || !salary || salary <= 0) {
      toast('اكتب اسم العامل والراتب الشهري');
      return;
    }
    if (state.isDemo) {
      state.entries = [];
      state.fixed = [];
      state.workers = [];
      state.closures = {};
      state.isDemo = false;
    }
    if (!Array.isArray(state.workers)) state.workers = [];
    const item = {
      id: `wrk_${uid()}`,
      name,
      salary: round2(salary),
      startDate,
      active: true,
      updatedAt: Date.now()
    };
    state.workers.push(item);
    saveLocal();
    queueOp('workers', item.id, 'put', item);
    document.getElementById('workerName').value = '';
    document.getElementById('workerMonthlySalary').value = '';
    updateWorkerAddPreview();
    render();
    toast('تمت إضافة العامل وحساب راتبه');
  });

  function updateEditWorkerPreview() {
    const salary = parseFloat(document.getElementById('editWorkerSalaryInput').value) || 0;
    const startDate = document.getElementById('editWorkerStartDate').value;
    const active = document.getElementById('editWorkerStatus').value === 'active';
    const prev = document.getElementById('editWorkerPreview');
    const calc = calcWorkerForMonth({ salary, startDate, active }, activeMonth);
    prev.textContent = `المستحق في ${formatMonth(activeMonth)}: ${money(calc.due)} (${calc.workedDays}/${calc.totalDays} يوم)`;
    prev.classList.remove('hidden');
  }

  function openEditWorker(id) {
    if (!canCurrentUserEdit()) return;
    const w = (state.workers || []).find(x => x.id === id);
    if (!w) return;
    editingWorkerId = id;
    document.getElementById('editWorkerName').value = w.name || '';
    document.getElementById('editWorkerSalaryInput').value = w.salary || 0;
    document.getElementById('editWorkerStartDate').value = w.startDate || todayISO();
    document.getElementById('editWorkerStatus').value = w.active === false ? 'inactive' : 'active';
    updateEditWorkerPreview();
    document.getElementById('editWorkerModal').classList.remove('hidden');
  }

  ['editWorkerSalaryInput', 'editWorkerStartDate', 'editWorkerStatus'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', updateEditWorkerPreview);
    if (el && el.tagName === 'SELECT') el.addEventListener('change', updateEditWorkerPreview);
  });

  document.getElementById('editWorkerCloseBtn').addEventListener('click', () => {
    document.getElementById('editWorkerModal').classList.add('hidden');
  });

  document.getElementById('editWorkerSaveBtn').addEventListener('click', () => {
    const idx = (state.workers || []).findIndex(x => x.id === editingWorkerId);
    if (idx < 0) return;
    const name = document.getElementById('editWorkerName').value.trim();
    const salary = parseFloat(document.getElementById('editWorkerSalaryInput').value);
    const startDate = document.getElementById('editWorkerStartDate').value || todayISO();
    const active = document.getElementById('editWorkerStatus').value === 'active';
    if (!name || !salary || salary <= 0) {
      toast('اكتب اسم العامل والراتب بشكل صحيح');
      return;
    }
    const updated = {
      ...state.workers[idx],
      name,
      salary: round2(salary),
      startDate,
      active,
      updatedAt: Date.now()
    };
    state.workers[idx] = updated;
    saveLocal();
    queueOp('workers', updated.id, 'put', updated);
    render();
    document.getElementById('editWorkerModal').classList.add('hidden');
    toast('تم تعديل بيانات العامل');
  });

  // Fixed Cost Builder
  function syncFixedAddEndDate(force = false) {
    const per = document.getElementById('fixedPeriodSelect').value;
    const startEl = document.getElementById('fixedStartDate');
    const endEl = document.getElementById('fixedEndDate');
    const hintEl = document.getElementById('fixedEndDateHint');
    if (hintEl) {
      hintEl.textContent = per === 'annual' ? '(تلقائي +سنة)' : (per === 'semiannual' ? '(تلقائي +6 أشهر)' : '(اختياري)');
    }
    if (!startEl || !endEl) return;
    if (per === 'annual' || per === 'semiannual') {
      if (startEl.value && (force || !endEl.value || endEl.dataset.auto === '1')) {
        endEl.value = autoEndDateForBilling(startEl.value, per);
        endEl.dataset.auto = '1';
      }
    } else if (force && endEl.dataset.auto === '1') {
      endEl.value = '';
      endEl.dataset.auto = '';
    }
  }

  function updateFixedAddPreview() {
    const amt = parseFloat(document.getElementById('fixedAmount').value);
    const per = document.getElementById('fixedPeriodSelect').value;
    const startVal = document.getElementById('fixedStartDate')?.value || '';
    const endVal = document.getElementById('fixedEndDate')?.value || '';
    const prev = document.getElementById('fixedAddPreview');
    if (amt > 0) {
      const m = calcFixedMonthly(amt, per);
      let txt = per === 'annual'
        ? `الحساب الشهري: ${money(m)} (${money(amt)} ÷ 12 شهر)`
        : (per === 'semiannual'
          ? `الحساب الشهري: ${money(m)} (${money(amt)} ÷ 6 أشهر)`
          : `الحساب الشهري: ${money(m)}`);
      if (startVal && endVal) txt += ` • من ${formatShortDateAr(startVal)} إلى ${formatShortDateAr(endVal)}`;
      else if (startVal) txt += ` • يبدأ ${formatShortDateAr(startVal)}`;
      prev.textContent = txt;
      prev.classList.remove('hidden');
    } else {
      prev.classList.add('hidden');
    }
  }

  document.getElementById('fixedPeriodSelect')?.addEventListener('change', () => {
    syncFixedAddEndDate(true);
    updateFixedAddPreview();
  });
  document.getElementById('fixedStartDate')?.addEventListener('change', () => {
    syncFixedAddEndDate(false);
    updateFixedAddPreview();
  });
  document.getElementById('fixedEndDate')?.addEventListener('input', (ev) => {
    ev.target.dataset.auto = '';
    updateFixedAddPreview();
  });
  document.getElementById('fixedAmount')?.addEventListener('input', updateFixedAddPreview);

  document.getElementById('addFixedBtn').addEventListener('click', () => {
    if (!canCurrentUserEdit()) return;
    const category = document.getElementById('fixedCategorySelect').value;
    const billing = document.getElementById('fixedPeriodSelect').value;
    const rawAmount = parseFloat(document.getElementById('fixedAmount').value);
    const startDate = (document.getElementById('fixedStartDate')?.value || '').trim();
    let endDate = (document.getElementById('fixedEndDate')?.value || '').trim();
    const note = (document.getElementById('fixedNote')?.value || '').trim();
    let name = document.getElementById('fixedName').value.trim();
    if (!name) name = FIXED_CATS[category]?.label || 'تكلفة ثابتة';
    if (!rawAmount || rawAmount <= 0) {
      toast('اكتب المبلغ أولاً');
      document.getElementById('fixedAmount').focus();
      return;
    }
    if (!startDate) {
      toast('حدد تاريخ بداية التكلفة أولاً');
      document.getElementById('fixedStartDate')?.focus();
      return;
    }
    if (!endDate && (billing === 'annual' || billing === 'semiannual')) {
      endDate = autoEndDateForBilling(startDate, billing);
    }
    if (endDate && endDate < startDate) {
      toast('تاريخ النهاية يجب أن يكون بعد تاريخ البداية');
      document.getElementById('fixedEndDate')?.focus();
      return;
    }
    if (state.isDemo) {
      state.entries = [];
      state.fixed = [];
      state.workers = [];
      state.closures = {};
      state.weeklyClosures = {};
      state.isDemo = false;
    }
    const monthly = calcFixedMonthly(rawAmount, billing);
    const item = {
      id: uid(),
      category,
      name,
      billing,
      rawAmount: round2(rawAmount),
      amount: monthly,
      startDate,
      endDate,
      note,
      updatedAt: Date.now()
    };
    state.fixed.push(item);
    saveLocal();
    queueOp('fixed', item.id, 'put', item);
    document.getElementById('fixedName').value = '';
    document.getElementById('fixedAmount').value = '';
    if (document.getElementById('fixedNote')) document.getElementById('fixedNote').value = '';
    if (document.getElementById('fixedStartDate')) document.getElementById('fixedStartDate').value = todayISO();
    if (document.getElementById('fixedEndDate')) {
      document.getElementById('fixedEndDate').value = '';
      document.getElementById('fixedEndDate').dataset.auto = '';
    }
    syncFixedAddEndDate(true);
    updateFixedAddPreview();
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
      const newDate = document.getElementById('editDate').value || state.entries[idx].date;
      if (isMonthLocked(newDate) || isMonthLocked(state.entries[idx].date)) { lockedToast(newDate); return; }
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
      const m = calcFixedMonthly(amt, per);
      prev.textContent = per === 'annual'
        ? `الحساب الشهري: ${money(m)} (${money(amt)} ÷ 12)`
        : (per === 'semiannual'
          ? `الحساب الشهري: ${money(m)} (${money(amt)} ÷ 6)`
          : `الحساب الشهري: ${money(m)}`);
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
    document.getElementById('editFixedDatesWrap')?.classList.toggle('hidden', isWorkers);
    document.getElementById('editFixedNoteWrap')?.classList.toggle('hidden', isWorkers);

    if (isWorkers) {
      document.getElementById('editWorkersCount').value = f.workerCount || 1;
      document.getElementById('editWorkerSalary').value = f.workerSalary || f.amount || 0;
    } else {
      document.getElementById('editFixedRawAmount').value = f.rawAmount || f.amount || 0;
      document.getElementById('editFixedPeriod').value = (f.billing === 'annual' || f.billing === 'semiannual') ? f.billing : 'monthly';
      if (document.getElementById('editFixedStartDate')) document.getElementById('editFixedStartDate').value = f.startDate || '';
      if (document.getElementById('editFixedEndDate')) document.getElementById('editFixedEndDate').value = f.endDate || '';
      if (document.getElementById('editFixedNote')) document.getElementById('editFixedNote').value = f.note || '';
    }
    updateEditFixedPreview();
    document.getElementById('editFixedModal').classList.remove('hidden');
  }

  ['editWorkersCount', 'editWorkerSalary', 'editFixedRawAmount', 'editFixedPeriod'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', updateEditFixedPreview);
    if (el && el.tagName === 'SELECT') el.addEventListener('change', () => {
      if (id === 'editFixedPeriod') {
        const per = el.value;
        const sVal = document.getElementById('editFixedStartDate')?.value || '';
        const endEl = document.getElementById('editFixedEndDate');
        if (endEl && sVal && (per === 'annual' || per === 'semiannual')) {
          endEl.value = autoEndDateForBilling(sVal, per);
        }
      }
      updateEditFixedPreview();
    });
  });

  document.getElementById('editFixedStartDate')?.addEventListener('change', (ev) => {
    const per = document.getElementById('editFixedPeriod')?.value;
    const endEl = document.getElementById('editFixedEndDate');
    if (endEl && ev.target.value && (per === 'annual' || per === 'semiannual')) {
      endEl.value = autoEndDateForBilling(ev.target.value, per);
    }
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
      const startDate = (document.getElementById('editFixedStartDate')?.value || '').trim();
      let endDate = (document.getElementById('editFixedEndDate')?.value || '').trim();
      const note = (document.getElementById('editFixedNote')?.value || '').trim();
      if (!rawAmount || rawAmount <= 0) {
        toast('اكتب مبلغاً صحيحاً');
        return;
      }
      if (startDate && !endDate && (billing === 'annual' || billing === 'semiannual')) {
        endDate = autoEndDateForBilling(startDate, billing);
      }
      if (startDate && endDate && endDate < startDate) {
        toast('تاريخ النهاية يجب أن يكون بعد تاريخ البداية');
        return;
      }
      updated.rawAmount = round2(rawAmount);
      updated.billing = billing;
      updated.amount = calcFixedMonthly(rawAmount, billing);
      updated.startDate = startDate;
      updated.endDate = endDate;
      updated.note = note;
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
    const waProfileVal = (document.getElementById('profileWhatsApp')?.value || '').trim();
    safeSet(WA_PREF_KEY, waProfileVal || DEFAULT_WA_NUMBER);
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

  // Notes CRUD & Edit Modal
  function openEditNote(id) {
    if (!canCurrentUserEdit()) return;
    const n = (state.notes || []).find(x => x.id === id);
    if (!n) return;
    editingNoteId = id;
    document.getElementById('editNoteTitle').value = n.title || '';
    document.getElementById('editNoteCategory').value = n.category || 'general';
    document.getElementById('editNoteBody').value = n.body || '';
    document.getElementById('editNotePinned').checked = Boolean(n.pinned);
    document.getElementById('editNoteModal').classList.remove('hidden');
  }

  document.getElementById('addNoteBtn').addEventListener('click', () => {
    if (!canCurrentUserEdit()) return;
    const title = document.getElementById('noteTitle').value.trim();
    const body = document.getElementById('noteBody').value.trim();
    const category = document.getElementById('noteCategory').value;
    const pinned = document.getElementById('notePinned').checked;
    if (!title && !body) {
      toast('اكتب عنواناً أو نصاً للملاحظة');
      document.getElementById('noteTitle').focus();
      return;
    }
    if (state.isDemo) {
      state.entries = [];
      state.fixed = [];
      state.workers = [];
      state.closures = {};
      state.notes = [];
      state.isDemo = false;
    }
    if (!Array.isArray(state.notes)) state.notes = [];
    const item = {
      id: `note_${uid()}`,
      title: title || 'ملاحظة',
      body,
      category,
      pinned,
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    state.notes.push(item);
    saveLocal();
    queueOp('notes', item.id, 'put', item);
    document.getElementById('noteTitle').value = '';
    document.getElementById('noteBody').value = '';
    document.getElementById('notePinned').checked = false;
    document.getElementById('noteCategory').value = 'general';
    renderNotesPage();
    toast('تم حفظ الملاحظة');
  });

  document.getElementById('editNoteCloseBtn').addEventListener('click', () => {
    document.getElementById('editNoteModal').classList.add('hidden');
  });

  document.getElementById('editNoteSaveBtn').addEventListener('click', () => {
    const idx = (state.notes || []).findIndex(x => x.id === editingNoteId);
    if (idx < 0) return;
    const title = document.getElementById('editNoteTitle').value.trim();
    const body = document.getElementById('editNoteBody').value.trim();
    const category = document.getElementById('editNoteCategory').value;
    const pinned = document.getElementById('editNotePinned').checked;
    if (!title && !body) {
      toast('اكتب عنواناً أو نصاً للملاحظة');
      return;
    }
    const updated = {
      ...state.notes[idx],
      title: title || 'ملاحظة',
      body,
      category,
      pinned,
      updatedAt: Date.now()
    };
    state.notes[idx] = updated;
    saveLocal();
    queueOp('notes', updated.id, 'put', updated);
    renderNotesPage();
    document.getElementById('editNoteModal').classList.add('hidden');
    toast('تم تعديل الملاحظة');
  });

  // Close modals on backdrop tap
  ['editModal', 'imageModal', 'editFixedModal', 'editWorkerModal', 'editNoteModal', 'profileModal', 'syncModal', 'iosInstallModal', 'confirmModal'].forEach(id => {
    document.getElementById(id).addEventListener('click', (e) => {
      if (e.target.id === id) document.getElementById(id).classList.add('hidden');
    });
  });

  // Export / Backup / Restore
  document.getElementById('exportCsvBtn').addEventListener('click', () => {
    const summary = getMonthSummary(activeMonth);
    const rows = [['التاريخ', 'النوع', 'المبلغ (ر.س)', 'البيان']];
    state.entries.filter(e => monthOf(e.date) === activeMonth).sort((a, b) => a.date.localeCompare(b.date)).forEach(e => {
      rows.push([e.date, e.type === 'income' ? 'دخل' : 'خرج', e.amount, e.note || '']);
    });
    const workers = summary.isClosed ? summary.workersSnapshot : (state.workers || []);
    workers.forEach(w => {
      const due = summary.isClosed ? w.due : calcWorkerForMonth(w, activeMonth).due;
      rows.push([activeMonth, 'راتب عامل', due, w.name]);
    });
    const fixed = summary.isClosed ? summary.fixedSnapshot : (state.fixed || []);
    fixed.forEach(f => rows.push([activeMonth, 'تكلفة ثابتة', f.amount, f.name]));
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
        state = {
          isDemo: false,
          entries: parsed.entries,
          fixed: parsed.fixed,
          workers: Array.isArray(parsed.workers) ? parsed.workers : [],
          closures: parsed.closures && typeof parsed.closures === 'object' ? parsed.closures : {},
          weeklyClosures: parsed.weeklyClosures && typeof parsed.weeklyClosures === 'object' ? parsed.weeklyClosures : {},
          notes: Array.isArray(parsed.notes) ? parsed.notes : []
        };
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

  // Quick Day Query & Send bindings
  ['openDayQueryBtn', 'dailyDayQueryBtn', 'aiDayQueryBtn', 'qaDayQueryBtn'].forEach(id => {
    document.getElementById(id)?.addEventListener('click', () => openDayQueryModal());
  });
  document.querySelectorAll('[data-qa-page]').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.qaPage;
      if (!target) return;
      if (target === 'weekly') activeWeekSat = getDefaultWeekStart();
      activePage = target;
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });
  document.getElementById('drawerDayQueryBtn')?.addEventListener('click', () => {
    closeDrawer();
    openDayQueryModal();
  });
  document.getElementById('goWeeklyBtn')?.addEventListener('click', () => {
    activeWeekSat = getDefaultWeekStart();
    activePage = 'weekly';
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  const dqModal = document.getElementById('dayQueryModal');
  document.getElementById('dayQueryCloseBtn')?.addEventListener('click', () => dqModal?.classList.add('hidden'));
  dqModal?.addEventListener('click', (ev) => {
    if (ev.target === dqModal) dqModal.classList.add('hidden');
  });

  function runDayQueryText() {
    const input = document.getElementById('dayQueryText');
    if (!input) return;
    const raw = input.value.trim();
    if (!raw) {
      renderDayQueryResult();
      return;
    }
    const parsed = parseArabicDayQuery(raw);
    dqDate = parsed.date;
    dqType = parsed.type;
    renderDayQueryResult();
    if (!parsed.parsedAny) {
      toast('اختر التاريخ أو اكتب مثل: مبيعات امس أو مشتريات 15/12');
    }
  }

  document.getElementById('dayQueryAskBtn')?.addEventListener('click', runDayQueryText);
  document.getElementById('dayQueryText')?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      runDayQueryText();
    }
  });

  document.getElementById('dayQueryDate')?.addEventListener('change', (ev) => {
    if (ev.target.value) {
      dqDate = ev.target.value;
      renderDayQueryResult();
    }
  });

  document.querySelectorAll('.dq-quick-date').forEach(btn => {
    btn.addEventListener('click', () => {
      const offset = Number(btn.dataset.offset) || 0;
      dqDate = addDaysISO(todayISO(), offset);
      renderDayQueryResult();
    });
  });

  document.querySelectorAll('.dq-type-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      dqType = btn.dataset.dqType || 'all';
      renderDayQueryResult();
    });
  });

  document.getElementById('dayQueryWaInput')?.addEventListener('input', (ev) => {
    safeSet(WA_PREF_KEY, String(ev.target.value || '').trim());
  });

  document.getElementById('dayQueryWaBtn')?.addEventListener('click', () => {
    const waVal = (document.getElementById('dayQueryWaInput')?.value || '').trim();
    safeSet(WA_PREF_KEY, waVal);
    openWhatsAppWithText(buildDayQueryReportText(dqDate, dqType));
  });

  document.getElementById('dayQueryShareBtn')?.addEventListener('click', () => {
    shareOrCopyText(buildDayQueryReportText(dqDate, dqType), `تقرير يوم ${formatDay(dqDate)}`);
  });

  document.getElementById('dayQueryCopyBtn')?.addEventListener('click', () => {
    copyPlainText(buildDayQueryReportText(dqDate, dqType), 'تم نسخ تقرير اليوم');
  });

  // Network & foreground sync triggers
  window.addEventListener('online', () => { if (isUnlocked()) flushAndPull(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && isUnlocked()) flushAndPull();
  });

  // Register Service Worker
  if ('serviceWorker' in navigator) {
    let swReloaded = false;
    const hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || swReloaded) return;
      swReloaded = true;
      location.reload();
    });
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(r => { r.update().catch(() => {}); }).catch(() => {});
    });
  }

  // Boot
  document.getElementById('entryDate').value = todayISO();
  document.getElementById('workerStartDate').value = todayISO();
  if (document.getElementById('fixedStartDate')) {
    document.getElementById('fixedStartDate').value = todayISO();
    syncFixedAddEndDate(false);
  }
  applyStoreBrand();
  updateInstallButton();
  updateSyncUI();
  updateAuthScreenUI();
  if (isUnlocked()) {
    unlockApp();
  } else {
    document.getElementById('authScreen').classList.remove('hidden');
    document.getElementById('appShell').classList.add('hidden');
  }

  async function refreshApp() {
    toast('جارٍ التحديث...');
    try {
      if (navigator.serviceWorker) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map(r => r.update().catch(() => {})));
      }
      if (window.caches) {
        const keys = await caches.keys();
        await Promise.all(keys.map(k => caches.delete(k)));
      }
    } catch (e) { /* ignore */ }
    location.reload();
  }
  ['refreshAppBtn', 'drawerRefreshBtn'].forEach(id => {
    const b = document.getElementById(id);
    if (b) b.addEventListener('click', refreshApp);
  });
})();

(() => {
  'use strict';

  const STORAGE_KEY = 'tasali_fahem_data_v1';
  const SYNC_KEY = 'tasali_fahem_sync_v1';
  const PENDING_KEY = 'tasali_fahem_pending_v1';
  const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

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
  let toastTimer = null;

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
    const res = await fetch(`${basePath()}.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entries: entriesObj, fixed: fixedObj, updatedAt: Date.now() })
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

    // Fixed list
    document.getElementById('fixedTotalBadge').textContent = money(totalFixed);
    const fxWrap = document.getElementById('fixedList');
    if (!state.fixed.length) {
      fxWrap.innerHTML = `<div class="empty-state">أضف الإيجار، الرواتب، الكهرباء، النت... من الأسفل.</div>`;
    } else {
      fxWrap.innerHTML = state.fixed.map(f => `
        <div class="fixed-item">
          <span class="fixed-name">${esc(f.name)}</span>
          <div class="fixed-right">
            <span class="fixed-amt tabular">${money(f.amount)}</span>
            <button type="button" class="icon-btn no-print" data-del-fixed="${esc(f.id)}" aria-label="حذف">✕</button>
          </div>
        </div>
      `).join('');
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
              <span class="tabular ${isInc ? 'c-income' : 'c-expense'}" style="font-weight:800;" dir="ltr">${isInc ? '+' : '-'}${money(e.amount).replace(' ر.س', '')} ر.س</span>
              <button type="button" class="chip-btn no-print" data-edit="${esc(e.id)}" style="padding:4px 9px;">تعديل</button>
              <button type="button" class="icon-btn no-print" data-del="${esc(e.id)}" aria-label="حذف">✕</button>
            </div>
          </div>
        `;
      }).join('');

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
    document.getElementById('editAmount').value = e.amount;
    document.getElementById('editDate').value = e.date;
    document.getElementById('editNote').value = e.note || '';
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
    render();
    toast(entryType === 'income' ? 'تم تسجيل الدخل' : 'تم تسجيل الخرج');
  });

  document.getElementById('addFixedBtn').addEventListener('click', () => {
    const name = document.getElementById('fixedName').value.trim();
    const amount = parseFloat(document.getElementById('fixedAmount').value);
    if (!name || !amount || amount <= 0) {
      toast('اكتب اسم التكلفة والمبلغ');
      return;
    }
    if (state.isDemo) {
      state.entries = [];
      state.fixed = [];
      state.isDemo = false;
    }
    const item = { id: uid(), name, amount: Math.round(amount * 100) / 100, updatedAt: Date.now() };
    state.fixed.push(item);
    saveLocal();
    queueOp('fixed', item.id, 'put', item);
    document.getElementById('fixedName').value = '';
    document.getElementById('fixedAmount').value = '';
    render();
    toast('تمت إضافة التكلفة الثابتة');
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
      state.entries[idx] = updated;
      saveLocal();
      queueOp('entries', updated.id, 'put', updated);
      render();
      toast('تم حفظ التعديل');
    }
    document.getElementById('editModal').classList.add('hidden');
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
  ['editModal', 'syncModal', 'iosInstallModal', 'confirmModal'].forEach(id => {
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
  window.addEventListener('online', () => flushAndPull());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') flushAndPull();
  });

  // Register Service Worker
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  // Boot
  document.getElementById('entryDate').value = todayISO();
  updateInstallButton();
  updateSyncUI();
  render();
  startSyncLoop();
})();

// واجهة كاشير مبسّطة (مؤقتة): شاشة رئيسية مختصرة + عرض فقط لحسابات الزبائن والتجار، بدون أي إجراء مالي أو إداري
// منفصلة تمامًا عن customers.js/suppliers.js عمدًا حتى لا تتأثر واجهة المالك إطلاقًا بهذا التعديل المؤقت
import * as db from './database.js';
import { getCurrentUser, signOut } from './auth.js';
import { formatMoney, formatDateTime, formatDate, escapeHtml, fuzzyMatch, debounce, isValidPhone } from './utils.js';
import { confirmDialog, emptyState, renderPaginatedList, toastError, toastSuccess, setLoading, openSheet, closeSheet } from './ui.js';

const LIST_LIMIT = 80;
let cashierDebtCycle = 'all';

export async function renderCashierHome(container) {
  const user = await getCurrentUser();
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'صباح الخير' : 'مساء الخير';

  container.innerHTML = `
    <div style="text-align:center;padding:26px 0 6px;">
      <div style="font-size:14.5px;color:var(--text-muted);">${greeting}</div>
      <div style="font-size:21px;font-weight:800;margin-top:2px;">${escapeHtml(user?.name || '')} 👋</div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:36px;">
      <div data-nav="#/customers" style="background:var(--surface);border-radius:18px;box-shadow:var(--shadow);padding:32px 10px;display:flex;flex-direction:column;align-items:center;gap:10px;cursor:pointer;">
        <div style="font-size:40px;">👥</div>
        <div style="font-weight:800;font-size:15px;">الزبائن</div>
      </div>
      <div data-nav="#/suppliers" style="background:var(--surface);border-radius:18px;box-shadow:var(--shadow);padding:32px 10px;display:flex;flex-direction:column;align-items:center;gap:10px;cursor:pointer;">
        <div style="font-size:40px;">🚚</div>
        <div style="font-weight:800;font-size:15px;">التجار</div>
      </div>
      <div data-nav="#/debts" style="grid-column:1 / -1;background:var(--surface);border-radius:18px;box-shadow:var(--shadow);padding:20px 10px;display:flex;align-items:center;justify-content:center;gap:12px;cursor:pointer;">
        <div style="font-size:28px;">💳</div>
        <div style="font-weight:800;font-size:15px;">الديون</div>
      </div>
    </div>
    <button class="btn btn-outline btn-block" id="cashier-logout" style="margin-top:40px;">تسجيل الخروج</button>
  `;

  container.querySelectorAll('[data-nav]').forEach(el => el.onclick = () => { window.location.hash = el.dataset.nav; });
  container.querySelector('#cashier-logout').onclick = async () => {
    const ok = await confirmDialog({ title: 'تسجيل الخروج', message: 'هل تريد تسجيل الخروج؟', danger: false, confirmLabel: 'خروج' });
    if (!ok) return;
    await signOut();
    window.location.reload();
  };
}

// ---------- الزبائن (عرض فقط) ----------

export async function renderCashierCustomerList(container) {
  container.innerHTML = `<div class="skeleton" style="height:200px;"></div>`;
  const customers = await db.getCustomersWithBalance();
  renderCustomerListView(container, customers, '');
}

// تبويبان منفصلان تمامًا: "عليه" (صافي الرصيد الحالي > 0 فقط) و"له" (صافي الرصيد الحالي < 0 فقط) - الاعتماد
// على c.balance مباشرة (صافي الرصيد الحالي الجاهز من getCustomersWithBalance، لا مجموع حركات تاريخية)، فزبون
// برصيد صفر لا يظهر بأي تبويب إطلاقًا. بطاقتا الإحصاء ثابتتان (ملخص شامل) ولا تتأثران بالتبويب النشط - فقط
// القائمة تتغيّر، وتُحدَّث فورًا من renderResults بلا أي إعادة تحميل كاملة للشاشة
const CASHIER_CUSTOMER_TABS = {
  debt: { label: 'عليه', icon: '📈', color: 'var(--danger)', bg: 'var(--danger-light)', filter: c => c.balance > 0, amount: c => c.balance },
  credit: { label: 'له', icon: '💰', color: 'var(--success)', bg: 'var(--success-light)', filter: c => c.balance < 0, amount: c => -c.balance }
};

// الهيكل الثابت (بطاقات الإحصاء + التبويبان + مربع البحث + زر الإضافة) يُبنى مرة واحدة فقط؛ عنصر input لا
// يُعاد إنشاؤه أبدًا بعدها - كل ضغطة تُحدّث فقط منطقة النتائج الفرعية (#cashier-customer-results) لمنع فقدان
// الأحرف أثناء الكتابة السريعة
function renderCustomerListView(container, customers, query) {
  let activeTab = 'debt';

  const statCardHtml = (key) => {
    const m = CASHIER_CUSTOMER_TABS[key];
    const rows = customers.filter(m.filter);
    const total = rows.reduce((s, c) => s + m.amount(c), 0);
    return `
      <div class="stat-card" style="flex:1;background:${m.bg};">
        <div class="stat-label" style="color:${m.color};font-weight:800;">${m.icon} ${m.label}</div>
        <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:4px;gap:6px;">
          <div><div class="stat-value" style="color:${m.color};">${rows.length}</div><div class="stat-label">عدد الزبائن</div></div>
          <div style="text-align:left;"><div class="stat-value" style="color:${m.color};font-size:16.5px;">${formatMoney(total)}</div><div class="stat-label">إجمالي المبالغ</div></div>
        </div>
      </div>`;
  };

  container.innerHTML = `
    <div style="display:flex;gap:10px;margin-bottom:10px;">
      ${statCardHtml('debt')}
      ${statCardHtml('credit')}
    </div>
    <div class="card" style="display:flex;align-items:center;justify-content:space-between;padding:12px 16px;margin-bottom:10px;">
      <span style="font-weight:800;font-size:17px;">${customers.length}</span>
      <span style="color:var(--text-muted);font-size:13px;font-weight:600;">👥 إجمالي الزبائن في النظام</span>
    </div>
    <div class="seg-tabs" id="cashier-customer-tabs">
      <button class="seg-tab active" data-tab="debt">${CASHIER_CUSTOMER_TABS.debt.icon} ${CASHIER_CUSTOMER_TABS.debt.label}</button>
      <button class="seg-tab" data-tab="credit">${CASHIER_CUSTOMER_TABS.credit.icon} ${CASHIER_CUSTOMER_TABS.credit.label}</button>
    </div>
    <div class="search-box">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>
      <input type="text" id="cashier-customer-search" placeholder="ابحث بالاسم أو الهاتف..." value="${escapeHtml(query)}">
    </div>
    <button class="btn btn-primary btn-block" id="cashier-add-customer-btn" style="margin-bottom:14px;">+ إضافة زبون</button>
    <div class="card" style="padding:6px 10px;" id="cashier-customer-results"></div>
  `;

  const renderResults = (q) => {
    const tabMeta = CASHIER_CUSTOMER_TABS[activeTab];
    const tabCustomers = customers.filter(tabMeta.filter);
    const filtered = q ? tabCustomers.filter(c => fuzzyMatch(c.name, q) || (c.phone && c.phone.includes(q))) : tabCustomers;
    const resultsEl = container.querySelector('#cashier-customer-results');
    renderPaginatedList(resultsEl, filtered, cashierCustomerRow, {
      emptyIcon: '👥', emptyText: `لا يوجد زبائن ${activeTab === 'debt' ? 'مدينون' : 'دائنون'}`, emptySubtext: 'جرّب تبويبًا آخر أو عدّل كلمة البحث',
      onRender: () => resultsEl.querySelectorAll('[data-open]').forEach(el => el.onclick = () => { window.location.hash = `#/customers/${el.dataset.open}`; })
    });
  };
  renderResults(query);

  container.querySelector('#cashier-customer-search').oninput = debounce((e) => renderResults(e.target.value), 150);
  container.querySelector('#cashier-add-customer-btn').onclick = () => openCashierAddCustomerSheet(container);
  container.querySelectorAll('#cashier-customer-tabs .seg-tab').forEach(btn => btn.onclick = () => {
    if (btn.dataset.tab === activeTab) return;
    activeTab = btn.dataset.tab;
    container.querySelectorAll('#cashier-customer-tabs .seg-tab').forEach(b => b.classList.toggle('active', b === btn));
    renderResults(container.querySelector('#cashier-customer-search').value);
  });
}

// شيت إضافة زبون مستقل تمامًا عن openAddCustomerSheet بـcustomers.js عمدًا (نفس مبدأ عزل الملف المذكور
// بترويسة الملف) - إضافة زبون وحدها إجراء غير مالي وغير إداري (لا تعديل/حذف/دفعات)، فتبقى منسجمة مع طبيعة
// واجهة الكاشير المبسَّطة بينما تحافظ على الاستقلال الكامل عن واجهة المالك
function openCashierAddCustomerSheet(container) {
  const overlay = openSheet(`
    <div class="sheet-header"><h3>+ إضافة زبون</h3></div>
    <div class="form-group"><label>الاسم</label><input type="text" id="cnc-name" placeholder="اسم الزبون"></div>
    <div class="form-group"><label>رقم الهاتف (اختياري)</label><input type="tel" id="cnc-phone" placeholder="05xxxxxxxx"></div>
    <button class="btn btn-primary btn-block" id="cnc-save">حفظ</button>
  `, { onOpen: (el) => el.querySelector('#cnc-name').focus() });

  overlay.querySelector('#cnc-save').onclick = async () => {
    const name = overlay.querySelector('#cnc-name').value.trim();
    if (!name) return toastError('أدخل اسم الزبون');
    const phone = overlay.querySelector('#cnc-phone').value.trim();
    if (!isValidPhone(phone)) return toastError('رقم الجوال يجب أن يكون 10 أرقام فقط');
    const btn = overlay.querySelector('#cnc-save');
    setLoading(btn, true, 'جاري الحفظ...');
    try {
      await db.addCustomer({ name, phone });
      closeSheet();
      toastSuccess('تم إضافة الزبون');
      renderCashierCustomerList(container);
    } catch (err) {
      toastError('حدث خطأ أثناء حفظ الزبون. حاول مرة أخرى.');
      setLoading(btn, false);
    }
  };
}

function cashierCycleBadge(customer) {
  const cycle = customer.payment_cycle && db.PAYMENT_CYCLES[customer.payment_cycle];
  return cycle ? `<span class="badge" style="background:var(--blue-light);color:var(--blue);margin-right:6px;">🗓️ ${cycle.label}</span>` : '';
}

function cashierCustomerRow(c) {
  return `
    <div class="list-item" style="cursor:pointer;" data-open="${c.id}">
      <div class="avatar">${escapeHtml(c.name[0])}</div>
      <div class="info">
        <div class="title">${escapeHtml(c.name)} ${cashierCycleBadge(c)}</div>
        <div class="subtitle">${c.phone || 'بدون رقم هاتف'}</div>
      </div>
      <div style="text-align:left;">
        <div class="amount" style="${c.balance > 0 ? 'color:var(--danger);' : c.balance < 0 ? 'color:var(--success);' : ''}">${c.balance !== 0 ? formatMoney(Math.abs(c.balance)) : '—'}</div>
        <div class="meta">${c.balance > 0 ? 'عليه' : c.balance < 0 ? 'له رصيد' : 'لا يوجد رصيد'}</div>
      </div>
    </div>`;
}

export async function renderCashierCustomerDetail(container, customerId) {
  container.innerHTML = `<div class="skeleton" style="height:200px;"></div>`;
  const [customer, balance, ledger] = await Promise.all([
    db.getCustomer(customerId), db.getCustomerBalance(customerId), db.getCustomerLedger(customerId)
  ]);
  if (!customer) { container.innerHTML = `<div class="card">الزبون غير موجود</div>`; return; }
  const dueDate = await db.getExpectedDueDate(customer, balance);
  const overdue = dueDate && new Date(dueDate) < new Date();

  container.innerHTML = `
    <div class="card">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:6px;">
        <div class="avatar" style="width:48px;height:48px;font-size:18px;">${escapeHtml(customer.name[0])}</div>
        <div>
          <div style="font-weight:800;font-size:16px;">${escapeHtml(customer.name)}</div>
          <div style="font-size:12.5px;color:var(--text-muted);">${customer.phone || 'بدون رقم هاتف'}</div>
        </div>
      </div>
      <div class="balance-hero">
        <div class="amount" style="${balance > 0 ? 'color:var(--danger);' : balance < 0 ? 'color:var(--success);' : 'color:var(--text-muted);'}">${formatMoney(Math.abs(balance))}</div>
        <div class="label">${balance > 0 ? 'الرصيد المستحق على الزبون' : balance < 0 ? 'له رصيد (دفع مسبقًا أكثر من المطلوب)' : 'لا يوجد رصيد مستحق'}</div>
        ${dueDate ? `<div class="label" style="${overdue ? 'color:var(--danger);font-weight:700;' : ''}margin-top:4px;">${overdue ? '⚠️ تجاوز موعد السداد المتوقع' : 'موعد السداد المتوقع'}: ${formatDate(dueDate)}</div>` : ''}
      </div>
      <button class="btn btn-outline btn-block" id="cashier-customer-statement-btn">📄 كشف حساب</button>
    </div>
    <div class="card" style="padding:10px;">
      <div style="font-weight:800;font-size:14px;margin-bottom:6px;">سجل الحركات</div>
      ${ledger.length ? ledger.slice(0, LIST_LIMIT).map(cashierLedgerRow).join('') : emptyState('📋', 'لا توجد حركات بعد')}
    </div>
  `;
  container.querySelector('#cashier-customer-statement-btn').onclick = () => { window.location.hash = `#/customers/${customer.id}/statement`; };
}

function cashierLedgerRow(entry) {
  const isDebt = entry.direction === 'debt';
  return `
    <div class="list-item">
      <div class="avatar" style="background:${isDebt ? 'var(--danger-light)' : 'var(--success-light)'};color:${isDebt ? 'var(--danger)' : 'var(--success)'};">${isDebt ? '📝' : '💵'}</div>
      <div class="info">
        <div class="title">${escapeHtml(entry.label)}</div>
        <div class="subtitle">${formatDateTime(entry.date)}</div>
      </div>
      <div class="amount ${isDebt ? 'debt' : 'cash'}">${isDebt ? '+' : '-'}${formatMoney(entry.amount)}</div>
    </div>`;
}

// ---------- التجار/الموردون (عرض فقط) ----------

export async function renderCashierSupplierList(container) {
  container.innerHTML = `<div class="skeleton" style="height:200px;"></div>`;
  const suppliers = await db.getSuppliersWithBalance();
  renderSupplierListView(container, suppliers, '');
}

// الهيكل الثابت (مربع البحث) يُبنى مرة واحدة فقط؛ عنصر input لا يُعاد إنشاؤه أبدًا بعدها - كل ضغطة تُحدّث
// فقط منطقة النتائج الفرعية (#cashier-supplier-results) لمنع فقدان الأحرف أثناء الكتابة السريعة
function renderSupplierListView(container, suppliers, query) {
  container.innerHTML = `
    <div class="search-box">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>
      <input type="text" id="cashier-supplier-search" placeholder="ابحث بالاسم أو الهاتف..." value="${escapeHtml(query)}">
    </div>
    <div class="card" style="padding:6px 10px;" id="cashier-supplier-results"></div>
  `;

  const renderResults = (q) => {
    const filtered = q ? suppliers.filter(s => fuzzyMatch(s.name, q) || (s.phone && s.phone.includes(q))) : suppliers;
    const resultsEl = container.querySelector('#cashier-supplier-results');
    renderPaginatedList(resultsEl, filtered, cashierSupplierRow, {
      emptyIcon: '🚚', emptyText: 'لا يوجد تجار',
      onRender: () => resultsEl.querySelectorAll('[data-open]').forEach(el => el.onclick = () => { window.location.hash = `#/suppliers/${el.dataset.open}`; })
    });
  };
  renderResults(query);

  container.querySelector('#cashier-supplier-search').oninput = debounce((e) => renderResults(e.target.value), 150);
}

function cashierSupplierRow(s) {
  return `
    <div class="list-item" style="cursor:pointer;" data-open="${s.id}">
      <div class="avatar">${escapeHtml(s.name[0])}</div>
      <div class="info">
        <div class="title">${escapeHtml(s.name)}</div>
        <div class="subtitle">${s.phone || 'بدون رقم هاتف'}</div>
        ${s.lastInvoiceDate ? `<div class="meta">آخر فاتورة: ${formatDate(s.lastInvoiceDate)}</div>` : ''}
      </div>
      <div style="text-align:left;">
        <div class="amount" style="${s.balance > 0 ? 'color:var(--danger);' : ''}">${s.balance > 0 ? formatMoney(s.balance) : '—'}</div>
        <div class="meta">${s.balance > 0 ? 'مستحق له' : 'لا يوجد رصيد'}</div>
      </div>
    </div>`;
}

export async function renderCashierSupplierDetail(container, supplierId) {
  container.innerHTML = `<div class="skeleton" style="height:200px;"></div>`;
  const [supplier, balance, purchases, ledger] = await Promise.all([
    db.getSupplier(supplierId), db.getSupplierBalance(supplierId), db.getPurchases({ supplierId }), db.getSupplierLedger(supplierId)
  ]);
  if (!supplier) { container.innerHTML = `<div class="card">المورد غير موجود</div>`; return; }
  const totalPurchases = purchases.reduce((s, p) => s + (p.total_amount || 0), 0);

  container.innerHTML = `
    <div class="card">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:6px;">
        <div class="avatar" style="width:48px;height:48px;font-size:18px;">${escapeHtml(supplier.name[0])}</div>
        <div>
          <div style="font-weight:800;font-size:16px;">${escapeHtml(supplier.name)}</div>
          <div style="font-size:12.5px;color:var(--text-muted);">${supplier.phone || 'بدون رقم هاتف'}</div>
        </div>
      </div>
      <div class="balance-hero">
        <div class="amount" style="${balance > 0 ? 'color:var(--danger);' : 'color:var(--text-muted);'}">${formatMoney(Math.abs(balance))}</div>
        <div class="label">${balance > 0 ? 'المستحق لهذا التاجر' : 'لا يوجد رصيد مستحق'}</div>
      </div>
      <div style="display:flex;gap:10px;justify-content:center;font-size:12.5px;color:var(--text-muted);margin-bottom:14px;">
        <span>إجمالي المشتريات: <b style="color:var(--text);">${formatMoney(totalPurchases)}</b></span>
      </div>
      <button class="btn btn-outline btn-block" id="cashier-statement-btn">📄 كشف حساب</button>
    </div>
    <div class="card" style="padding:10px;">
      <div class="seg-tabs">
        <button class="seg-tab active" data-tab="invoices">فواتير الشراء</button>
        <button class="seg-tab" data-tab="ledger">سجل الحركات</button>
      </div>
      <div id="cashier-tab-content"></div>
    </div>
  `;

  function invoiceRow(p) {
    const statusBadge = { paid: '<span class="badge cash">مدفوعة</span>', partial: '<span class="badge partial">جزئي</span>', credit: '<span class="badge debt">آجل</span>' }[p.payment_status] || '';
    return `
      <div class="list-item" style="cursor:pointer;" data-invoice-open="${p.id}">
        <div class="avatar">🧾</div>
        <div class="info">
          <div class="title">${escapeHtml(p.purchase_number)}</div>
          <div class="subtitle">${formatDateTime(p.created_at)}</div>
        </div>
        <div style="text-align:left;display:flex;flex-direction:column;align-items:flex-end;gap:4px;">
          <div class="amount">${formatMoney(p.total_amount)}</div>
          ${statusBadge}
        </div>
      </div>`;
  }

  function ledgerRow(entry) {
    const isDebt = entry.direction === 'debt';
    return `
      <div class="list-item">
        <div class="avatar" style="background:${isDebt ? 'var(--danger-light)' : 'var(--success-light)'};color:${isDebt ? 'var(--danger)' : 'var(--success)'};">${isDebt ? '📝' : '💵'}</div>
        <div class="info">
          <div class="title">${escapeHtml(entry.label)}</div>
          <div class="subtitle">${formatDateTime(entry.date)}</div>
        </div>
        <div class="amount ${isDebt ? 'debt' : 'cash'}">${isDebt ? '+' : '-'}${formatMoney(entry.amount)}</div>
      </div>`;
  }

  function renderTab(tab) {
    const el = container.querySelector('#cashier-tab-content');
    if (tab === 'invoices') {
      el.innerHTML = purchases.length ? purchases.slice(0, LIST_LIMIT).map(invoiceRow).join('') : emptyState('🧾', 'لا توجد فواتير شراء بعد');
      el.querySelectorAll('[data-invoice-open]').forEach(b => b.onclick = () => { window.location.hash = `#/purchase/${b.dataset.invoiceOpen}`; });
    } else {
      el.innerHTML = ledger.length ? ledger.slice(0, LIST_LIMIT).map(ledgerRow).join('') : emptyState('📋', 'لا توجد حركات بعد');
    }
  }

  container.querySelectorAll('.seg-tab').forEach(btn => btn.onclick = () => {
    container.querySelectorAll('.seg-tab').forEach(b => b.classList.toggle('active', b === btn));
    renderTab(btn.dataset.tab);
  });
  renderTab('invoices');

  container.querySelector('#cashier-statement-btn').onclick = () => { window.location.hash = `#/suppliers/${supplier.id}/statement`; };
}

// ---------- الديون (عرض فقط) ----------
// مرآة لـjs/debts.js بنفس التصميم تمامًا (البطاقة الإحصائية، البحث، التبويبات، بطاقات المتأخرين)،
// فقط بدون زر "تحصيل" لأن الكاشير ممنوع من أي إجراء مالي - الضغط على الصف يفتح حساب الزبون للعرض فقط

export async function renderCashierDebts(container) {
  container.innerHTML = `<div class="skeleton" style="height:200px;"></div>`;
  const all = await db.getCustomersWithBalance();
  const debtors = all.filter(c => c.balance > 0).sort((a, b) => b.balance - a.balance);
  const total = debtors.reduce((s, c) => s + c.balance, 0);
  cashierDebtCycle = 'all';
  renderCashierDebtsList(container, debtors, total, '');
}

function cashierDaysLate(dueDate) {
  const ms = new Date().setHours(0, 0, 0, 0) - new Date(dueDate).setHours(0, 0, 0, 0);
  return Math.max(1, Math.round(ms / 86400000));
}

function renderCashierDebtsList(container, debtors, total, query) {
  if (cashierDebtCycle === 'overdue') {
    container.innerHTML = `
      <div id="cashier-debt-stat-card"></div>
      <div class="search-box">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>
        <input type="text" id="cashier-debt-search" placeholder="ابحث عن زبون..." value="${escapeHtml(query)}">
      </div>
      ${cashierDebtTabsHtml()}
      <div id="cashier-debt-list-results"></div>
    `;

    const renderResults = (q) => {
      const filtered = q ? debtors.filter(c => fuzzyMatch(c.name, q)) : debtors;
      const overdueList = filtered
        .filter(c => c.dueDate && new Date(c.dueDate) < new Date())
        .sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));
      const overdueTotal = overdueList.reduce((s, c) => s + c.balance, 0);
      container.querySelector('#cashier-debt-stat-card').innerHTML = `
        <div class="card" style="text-align:center;background:var(--danger-light);">
          <div class="stat-label" style="justify-content:center;color:var(--danger);">🔴 الزبائن المتأخرون</div>
          <div class="stat-value" style="color:var(--danger);font-size:26px;">${overdueList.length}</div>
          <div style="font-size:13px;color:var(--danger);margin-top:6px;font-weight:700;">إجمالي المبالغ المتأخرة: ${formatMoney(overdueTotal)}</div>
        </div>`;
      renderPaginatedList(container.querySelector('#cashier-debt-list-results'), overdueList, cashierOverdueCard, {
        emptyIcon: '✅', emptyText: 'لا يوجد زبائن متأخرون حاليًا',
        onRender: () => bindCashierDebtRowEvents(container)
      });
    };
    renderResults(query);

    container.querySelector('#cashier-debt-search').oninput = debounce((e) => renderResults(e.target.value), 150);
    bindCashierDebtTabEvents(container, debtors, total);
    return;
  }

  container.innerHTML = `
    <div class="card" style="text-align:center;">
      <div class="stat-label" style="justify-content:center;">إجمالي الديون المستحقة</div>
      <div class="stat-value" style="color:var(--danger);font-size:26px;">${formatMoney(total)}</div>
      <div style="font-size:12.5px;color:var(--text-muted);margin-top:4px;">${debtors.length} زبون عليهم رصيد</div>
    </div>
    <div class="search-box">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>
      <input type="text" id="cashier-debt-search" placeholder="ابحث عن زبون..." value="${escapeHtml(query)}">
    </div>
    ${cashierDebtTabsHtml()}
    <div class="card" style="padding:6px 10px;" id="cashier-debt-list-results"></div>
  `;

  const renderResults = (q) => {
    let filtered = q ? debtors.filter(c => fuzzyMatch(c.name, q)) : debtors;
    if (cashierDebtCycle !== 'all') filtered = filtered.filter(c => (c.payment_cycle || 'none') === cashierDebtCycle);
    renderPaginatedList(container.querySelector('#cashier-debt-list-results'), filtered, cashierDebtorRow, {
      emptyIcon: '✅', emptyText: 'لا توجد ديون مستحقة',
      onRender: () => bindCashierDebtRowEvents(container)
    });
  };
  renderResults(query);

  container.querySelector('#cashier-debt-search').oninput = debounce((e) => renderResults(e.target.value), 150);
  bindCashierDebtTabEvents(container, debtors, total);
}

function bindCashierDebtRowEvents(container) {
  container.querySelectorAll('[data-open]').forEach(el => el.onclick = () => window.location.hash = `#/customers/${el.dataset.open}`);
}

function bindCashierDebtTabEvents(container, debtors, total) {
  container.querySelectorAll('[data-cycle]').forEach(btn => btn.onclick = () => {
    cashierDebtCycle = btn.dataset.cycle;
    renderCashierDebtsList(container, debtors, total, container.querySelector('#cashier-debt-search').value);
  });
}

function cashierDebtTabsHtml() {
  return `
    <div class="tabs">
      <button class="tab-btn ${cashierDebtCycle === 'all' ? 'active' : ''}" data-cycle="all">الكل</button>
      <button class="tab-btn ${cashierDebtCycle === 'overdue' ? 'active' : ''}" data-cycle="overdue">🔴 متأخرون فقط</button>
      <button class="tab-btn ${cashierDebtCycle === 'weekly' ? 'active' : ''}" data-cycle="weekly">🗓️ أسبوعي</button>
      <button class="tab-btn ${cashierDebtCycle === 'monthly' ? 'active' : ''}" data-cycle="monthly">🗓️ شهري</button>
      <button class="tab-btn ${cashierDebtCycle === 'none' ? 'active' : ''}" data-cycle="none">بدون تحديد</button>
    </div>`;
}

function cashierDebtorRow(c) {
  const cycle = c.payment_cycle && db.PAYMENT_CYCLES[c.payment_cycle];
  const overdue = c.dueDate && new Date(c.dueDate) < new Date();
  return `
    <div class="list-item" style="cursor:pointer;" data-open="${c.id}">
      <div class="avatar">${escapeHtml(c.name[0])}</div>
      <div class="info">
        <div class="title">${escapeHtml(c.name)} ${cycle ? `<span class="badge" style="background:var(--blue-light);color:var(--blue);margin-right:6px;">🗓️ ${cycle.label}</span>` : ''}</div>
        <div class="subtitle">${c.phone || ''}</div>
        ${c.dueDate ? `<div class="meta" style="${overdue ? 'color:var(--danger);font-weight:700;' : ''}">${overdue ? 'تجاوز موعد السداد' : 'السداد المتوقع'}: ${formatDate(c.dueDate)}</div>` : ''}
      </div>
      <div class="amount debt">${formatMoney(c.balance)}</div>
    </div>`;
}

function cashierOverdueCard(c) {
  const late = cashierDaysLate(c.dueDate);
  return `
    <div class="card" style="cursor:pointer;" data-open="${c.id}">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;">
        <div class="avatar" style="width:44px;height:44px;font-size:16px;">${escapeHtml(c.name[0])}</div>
        <div style="font-weight:800;font-size:15.5px;">${escapeHtml(c.name)}</div>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;font-size:13px;color:var(--text-muted);margin-bottom:6px;">
        <span>تاريخ الاستحقاق</span><span style="font-weight:700;color:var(--text);">${formatDate(c.dueDate)}</span>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;font-size:14.5px;">
        <span style="color:var(--text-muted);">المبلغ المستحق</span><span style="font-weight:800;color:var(--danger);font-size:17px;">${formatMoney(c.balance)}</span>
      </div>
      <div style="margin-top:12px;">
        <span class="badge" style="background:var(--danger-light);color:var(--danger);font-size:13px;padding:7px 14px;font-weight:800;">🔴 متأخر ${late} يوم</span>
      </div>
    </div>`;
}

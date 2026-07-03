// ---------- авторизация ----------
const user = JSON.parse(localStorage.getItem('donerkassa_user') || 'null');
if (!user) window.location.href = '/login.html';

function logout() {
  localStorage.removeItem('donerkassa_user');
  window.location.href = '/login.html';
}

async function api(method, urlPath, body) {
  const r = await fetch(urlPath, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-user': user.username },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || 'Ошибка запроса');
  return data;
}

function money(n) {
  return Number(n).toLocaleString('ru-RU') + ' ₸';
}
function fmtDateTime(iso) {
  const d = new Date(iso);
  return d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}

// ---------- вкладки ----------
const TABS = user.role === 'admin'
  ? [['pos', 'Касса'], ['history', 'История продаж'], ['shifts', 'Смены'], ['menu', 'Меню']]
  : [['pos', 'Касса']];

let currentTab = 'pos';
let currentShift = null;
let cart = []; // {itemId, name, price, qty}

document.getElementById('whoName').textContent = user.name + ' · ' + (user.role === 'admin' ? 'админ' : 'кассир');

function renderTabs() {
  const el = document.getElementById('tabs');
  el.innerHTML = '';
  TABS.forEach(([key, label]) => {
    const b = document.createElement('button');
    b.className = 'tab' + (key === currentTab ? ' active' : '');
    b.textContent = label;
    b.onclick = () => { currentTab = key; renderTabs(); renderMain(); };
    el.appendChild(b);
  });
}

async function renderMain() {
  const main = document.getElementById('main');
  main.innerHTML = '<div class="card">Загрузка…</div>';
  try {
    if (currentTab === 'pos') await renderPOS(main);
    else if (currentTab === 'history') await renderHistory(main);
    else if (currentTab === 'shifts') await renderShifts(main);
    else if (currentTab === 'menu') await renderMenu(main);
  } catch (e) {
    main.innerHTML = '<div class="card">Ошибка: ' + e.message + '</div>';
  }
}

// ==================== КАССА ====================
async function renderPOS(main) {
  currentShift = await api('GET', '/api/shift/current');

  if (!currentShift) {
    main.innerHTML = `
      <div class="card" style="max-width:360px">
        <h2>Смена закрыта</h2>
        <p style="color:var(--muted);font-size:14px">Откройте смену, чтобы начать продажи.</p>
        <input id="openingCash" type="number" placeholder="Наличные в кассе на начало смены (опционально)">
        <button class="primary" style="width:100%" onclick="openShift()">Открыть смену</button>
      </div>`;
    return;
  }

  const menu = await api('GET', '/api/menu');
  const categories = {};
  menu.forEach(m => { (categories[m.category] = categories[m.category] || []).push(m); });

  main.innerHTML = `
    <div class="card row" style="justify-content:space-between">
      <div>Смена открыта · <span style="color:var(--muted)">кассир ${currentShift.cashierName}, с ${fmtDateTime(currentShift.openedAt)}</span></div>
      <button class="secondary" onclick="closeShiftPrompt()">Закрыть смену</button>
    </div>
    <div class="pos-layout">
      <div>
        <div id="menuGrid"></div>
      </div>
      <div class="cart-panel">
        <div class="card">
          <h3>Заказ</h3>
          <div id="cartItems"></div>
          <div class="cart-total"><span>Итого</span><span id="cartTotal">0 ₸</span></div>
          <button class="primary" style="width:100%" id="checkoutBtn" onclick="openCheckout()" disabled>Оплатить</button>
        </div>
      </div>
    </div>`;

  const grid = document.getElementById('menuGrid');
  Object.keys(categories).forEach(cat => {
    const title = document.createElement('div');
    title.className = 'category-title';
    title.textContent = cat;
    grid.appendChild(title);
    const row = document.createElement('div');
    row.className = 'menu-grid';
    categories[cat].forEach(item => {
      const btn = document.createElement('button');
      btn.className = 'menu-item';
      btn.innerHTML = `<span class="name">${item.name}</span><span class="price">${money(item.price)}</span>`;
      btn.onclick = () => addToCart(item);
      row.appendChild(btn);
    });
    grid.appendChild(row);
  });

  renderCart();
}

function addToCart(item) {
  const existing = cart.find(c => c.itemId === item.id);
  if (existing) existing.qty += 1;
  else cart.push({ itemId: item.id, name: item.name, price: item.price, qty: 1 });
  renderCart();
}
function changeQty(itemId, delta) {
  const c = cart.find(c => c.itemId === itemId);
  if (!c) return;
  c.qty += delta;
  if (c.qty <= 0) cart = cart.filter(x => x.itemId !== itemId);
  renderCart();
}
function renderCart() {
  const wrap = document.getElementById('cartItems');
  if (!wrap) return;
  if (cart.length === 0) {
    wrap.innerHTML = '<div class="empty-cart">Корзина пуста</div>';
  } else {
    wrap.innerHTML = cart.map(c => `
      <div class="cart-item">
        <div>${c.name}<br><span style="color:var(--muted);font-size:12px">${money(c.price)} × ${c.qty}</span></div>
        <div class="qty-controls">
          <button class="qty-btn" onclick="changeQty('${c.itemId}',-1)">−</button>
          <span>${c.qty}</span>
          <button class="qty-btn" onclick="changeQty('${c.itemId}',1)">+</button>
        </div>
      </div>`).join('');
  }
  const total = cart.reduce((s, c) => s + c.price * c.qty, 0);
  document.getElementById('cartTotal').textContent = money(total);
  document.getElementById('checkoutBtn').disabled = cart.length === 0;
}

async function openShift() {
  const openingCash = document.getElementById('openingCash').value;
  try {
    await api('POST', '/api/shift/open', { openingCash });
    renderMain();
  } catch (e) { alert(e.message); }
}
async function closeShiftPrompt() {
  const closingCash = prompt('Сумма наличных в кассе на конец смены (можно оставить пустым):');
  if (closingCash === null) return;
  try {
    await api('POST', '/api/shift/close', { shiftId: currentShift.id, closingCash: closingCash || undefined });
    cart = [];
    renderMain();
  } catch (e) { alert(e.message); }
}

function openCheckout() {
  const total = cart.reduce((s, c) => s + c.price * c.qty, 0);
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.id = 'checkoutModal';
  overlay.innerHTML = `
    <div class="modal">
      <h3>Оплата — ${money(total)}</h3>
      <div class="pay-toggle">
        <button id="payCash" class="selected" onclick="selectPayment('cash')">Наличные</button>
        <button id="payCard" onclick="selectPayment('card')">Карта</button>
      </div>
      <div id="cashFields">
        <input id="cashReceived" type="number" placeholder="Получено наличных" value="${total}">
        <div id="changeLine" style="color:var(--muted);font-size:14px;margin-bottom:10px"></div>
      </div>
      <div class="row">
        <button class="secondary" style="flex:1" onclick="document.getElementById('checkoutModal').remove()">Отмена</button>
        <button class="primary" style="flex:1" onclick="submitOrder()">Пробить чек</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);
  document.getElementById('cashReceived').addEventListener('input', updateChangeLine);
  updateChangeLine();
}
let selectedPayment = 'cash';
function selectPayment(method) {
  selectedPayment = method;
  document.getElementById('payCash').classList.toggle('selected', method === 'cash');
  document.getElementById('payCard').classList.toggle('selected', method === 'card');
  document.getElementById('cashFields').style.display = method === 'cash' ? 'block' : 'none';
}
function updateChangeLine() {
  const total = cart.reduce((s, c) => s + c.price * c.qty, 0);
  const received = Number(document.getElementById('cashReceived').value) || 0;
  const change = Math.max(0, received - total);
  document.getElementById('changeLine').textContent = 'Сдача: ' + money(change);
}

async function submitOrder() {
  const cashReceived = selectedPayment === 'cash' ? Number(document.getElementById('cashReceived').value) : undefined;
  try {
    const order = await api('POST', '/api/orders', { items: cart, paymentMethod: selectedPayment, cashReceived });
    document.getElementById('checkoutModal').remove();
    cart = [];
    renderCart();
    showReceipt(order);
  } catch (e) { alert(e.message); }
}

function showReceipt(order) {
  const paper = document.getElementById('receiptPaper');
  paper.innerHTML = `
    <div style="text-align:center;font-weight:700">DONER ET</div>
    <div style="text-align:center">Чек № ${order.receiptNumber}</div>
    <div style="text-align:center">${fmtDateTime(order.createdAt)}</div>
    <hr>
    ${order.items.map(it => `
      <div class="line"><span>${it.name} × ${it.qty}</span><span>${money(it.sum)}</span></div>
    `).join('')}
    <hr>
    <div class="line" style="font-weight:700"><span>ИТОГО</span><span>${money(order.total)}</span></div>
    <div class="line"><span>Оплата</span><span>${order.paymentMethod === 'cash' ? 'наличные' : 'карта'}</span></div>
    ${order.paymentMethod === 'cash' ? `
      <div class="line"><span>Получено</span><span>${money(order.cashReceived)}</span></div>
      <div class="line"><span>Сдача</span><span>${money(order.change)}</span></div>` : ''}
    <hr>
    <div style="text-align:center;color:#666;font-size:11px">Спасибо за покупку!</div>
  `;
  document.getElementById('receiptOverlay').style.display = 'flex';
}
function closeReceipt() {
  document.getElementById('receiptOverlay').style.display = 'none';
  renderMain();
}

// ==================== ИСТОРИЯ ПРОДАЖ ====================
let historyPeriod = 'today';
async function renderHistory(main, customFrom, customTo) {
  const shifts = await api('GET', '/api/shifts');
  let query = 'period=' + historyPeriod;
  if (historyPeriod === 'shift' && window.__selectedShiftId) query += '&shiftId=' + window.__selectedShiftId;
  if (historyPeriod === 'custom') {
    query = 'from=' + (customFrom || window.__customFrom || '') + '&to=' + (customTo || window.__customTo || '');
  }
  const summary = await api('GET', '/api/reports/summary?' + query);

  main.innerHTML = `
    <div class="card">
      <div class="row" style="flex-wrap:wrap;gap:8px">
        <button class="secondary" onclick="setHistoryPeriod('today')">Сегодня</button>
        <button class="secondary" onclick="setHistoryPeriod('week')">Эта неделя</button>
        <button class="secondary" onclick="setHistoryPeriod('month')">Этот месяц</button>
        <select id="shiftSelect" onchange="onShiftSelect(this.value)" style="width:auto;margin:0">
          <option value="">— выбрать смену —</option>
          ${shifts.map(s => `<option value="${s.id}">${fmtDateTime(s.openedAt)} · ${s.cashierName}${s.status === 'open' ? ' (открыта)' : ''}</option>`).join('')}
        </select>
        <input type="date" id="fromDate" style="width:auto;margin:0">
        <span>—</span>
        <input type="date" id="toDate" style="width:auto;margin:0">
        <button class="secondary" onclick="applyCustomRange()">Применить</button>
      </div>
    </div>

    <div class="card">
      <div class="row" style="justify-content:space-around;text-align:center">
        <div><div style="color:var(--muted);font-size:12px">ЗАКАЗОВ</div><div style="font-size:22px;font-weight:700">${summary.ordersCount}</div></div>
        <div><div style="color:var(--muted);font-size:12px">ВСЕГО</div><div style="font-size:22px;font-weight:700">${money(summary.totalSum)}</div></div>
        <div><div style="color:var(--muted);font-size:12px">НАЛИЧНЫЕ</div><div style="font-size:22px;font-weight:700">${money(summary.cashSum)}</div></div>
        <div><div style="color:var(--muted);font-size:12px">КАРТА</div><div style="font-size:22px;font-weight:700">${money(summary.cardSum)}</div></div>
      </div>
    </div>

    <div class="card">
      <h3>Продажи по товарам</h3>
      <table><thead><tr><th>Товар</th><th>Кол-во</th><th>Сумма</th></tr></thead>
      <tbody>${summary.itemsBreakdown.map(i => `<tr><td>${i.name}</td><td>${i.qty}</td><td>${money(i.sum)}</td></tr>`).join('') || '<tr><td colspan="3" style="color:var(--muted)">Нет данных</td></tr>'}</tbody></table>
    </div>

    <div class="card">
      <h3>Чеки</h3>
      <table><thead><tr><th>№</th><th>Время</th><th>Кассир</th><th>Оплата</th><th>Сумма</th></tr></thead>
      <tbody>${summary.orders.map(o => `<tr><td>${o.receiptNumber}</td><td>${fmtDateTime(o.createdAt)}</td><td>${o.cashierName}</td><td>${o.paymentMethod === 'cash' ? 'нал' : 'карта'}</td><td>${money(o.total)}</td></tr>`).join('') || '<tr><td colspan="5" style="color:var(--muted)">Нет данных</td></tr>'}</tbody></table>
    </div>
  `;
}
function setHistoryPeriod(p) {
  historyPeriod = p;
  window.__selectedShiftId = null;
  renderMain();
}
function onShiftSelect(id) {
  if (!id) return;
  historyPeriod = 'shift';
  window.__selectedShiftId = id;
  renderMain();
}
function applyCustomRange() {
  const from = document.getElementById('fromDate').value;
  const to = document.getElementById('toDate').value;
  if (!from && !to) return;
  historyPeriod = 'custom';
  window.__customFrom = from ? from + 'T00:00:00' : '';
  window.__customTo = to ? to + 'T23:59:59' : '';
  renderMain();
}

// ==================== СМЕНЫ ====================
async function renderShifts(main) {
  const shifts = await api('GET', '/api/shifts');
  main.innerHTML = `
    <div class="card">
      <h2>Смены</h2>
      <table><thead><tr><th>Кассир</th><th>Открыта</th><th>Закрыта</th><th>Статус</th><th>Нал. начало</th><th>Нал. конец</th></tr></thead>
      <tbody>${shifts.map(s => `
        <tr>
          <td>${s.cashierName}</td>
          <td>${fmtDateTime(s.openedAt)}</td>
          <td>${s.closedAt ? fmtDateTime(s.closedAt) : '—'}</td>
          <td><span class="pill ${s.status === 'open' ? 'open' : 'closed'}">${s.status === 'open' ? 'открыта' : 'закрыта'}</span></td>
          <td>${s.openingCash ? money(s.openingCash) : '—'}</td>
          <td>${s.closingCash !== null && s.closingCash !== undefined ? money(s.closingCash) : '—'}</td>
        </tr>`).join('') || '<tr><td colspan="6" style="color:var(--muted)">Нет данных</td></tr>'}</tbody></table>
    </div>`;
}

// ==================== МЕНЮ ====================
async function renderMenu(main) {
  const items = await api('GET', '/api/menu/all');
  main.innerHTML = `
    <div class="card">
      <h2>Добавить товар</h2>
      <div class="row">
        <input id="newName" placeholder="Название">
        <input id="newCategory" placeholder="Категория (напр. Донер)">
        <input id="newPrice" type="number" placeholder="Цена">
        <button class="primary" onclick="addMenuItem()">Добавить</button>
      </div>
    </div>
    <div class="card">
      <h2>Товары</h2>
      <table><thead><tr><th>Название</th><th>Категория</th><th>Цена</th><th>Статус</th><th></th></tr></thead>
      <tbody>${items.map(i => `
        <tr>
          <td><input value="${i.name}" id="name_${i.id}" style="margin:0"></td>
          <td><input value="${i.category}" id="cat_${i.id}" style="margin:0"></td>
          <td><input type="number" value="${i.price}" id="price_${i.id}" style="margin:0;width:100px"></td>
          <td><span class="pill ${i.active ? 'open' : 'closed'}">${i.active ? 'активен' : 'скрыт'}</span></td>
          <td class="row">
            <button class="secondary" onclick="saveMenuItem('${i.id}')">Сохранить</button>
            <button class="danger" onclick="toggleMenuItem('${i.id}', ${!i.active})">${i.active ? 'Скрыть' : 'Вернуть'}</button>
          </td>
        </tr>`).join('')}</tbody></table>
    </div>`;
}
async function addMenuItem() {
  const name = document.getElementById('newName').value.trim();
  const category = document.getElementById('newCategory').value.trim();
  const price = document.getElementById('newPrice').value;
  if (!name || !category || !price) return alert('Заполните все поля');
  try {
    await api('POST', '/api/menu', { name, category, price });
    renderMain();
  } catch (e) { alert(e.message); }
}
async function saveMenuItem(id) {
  const name = document.getElementById('name_' + id).value;
  const category = document.getElementById('cat_' + id).value;
  const price = document.getElementById('price_' + id).value;
  try {
    await api('PUT', '/api/menu/' + id, { name, category, price });
    renderMain();
  } catch (e) { alert(e.message); }
}
async function toggleMenuItem(id, active) {
  try {
    await api('PUT', '/api/menu/' + id, { active });
    renderMain();
  } catch (e) { alert(e.message); }
}

// ---------- старт ----------
renderTabs();
renderMain();

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const url = require('url');

const PORT = process.env.PORT || 3000;
const dataDir = path.join(__dirname, 'data');
const publicDir = path.join(__dirname, 'public');

// ---------- работа с данными ----------
function readJSON(name) {
  return JSON.parse(fs.readFileSync(path.join(dataDir, name), 'utf8'));
}
function writeJSON(name, data) {
  fs.writeFileSync(path.join(dataDir, name), JSON.stringify(data, null, 2));
}
function newId() {
  return crypto.randomBytes(6).toString('hex');
}

// ---------- вспомогательное ----------
function sendJSON(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function getUserFromHeader(req) {
  const username = req.headers['x-user'];
  if (!username) return null;
  const users = readJSON('users.json');
  return users.find(u => u.username === username) || null;
}

function requireRole(req, res, roles) {
  const user = getUserFromHeader(req);
  if (!user || !roles.includes(user.role)) {
    sendJSON(res, 403, { error: 'Доступ запрещён' });
    return null;
  }
  return user;
}

// границы периодов для отчётов
function startOfWeek(d) {
  const date = new Date(d);
  const day = date.getDay() || 7; // понедельник = начало недели
  if (day !== 1) date.setDate(date.getDate() - (day - 1));
  date.setHours(0, 0, 0, 0);
  return date;
}
function startOfMonth(d) {
  const date = new Date(d);
  date.setDate(1);
  date.setHours(0, 0, 0, 0);
  return date;
}

// ---------- API роуты ----------
const routes = {};

routes['POST /api/login'] = async (req, res) => {
  const body = await readBody(req);
  const users = readJSON('users.json');
  const user = users.find(u => u.username === body.username && u.password === body.password);
  if (!user) return sendJSON(res, 401, { error: 'Неверный логин или пароль' });
  sendJSON(res, 200, { id: user.id, username: user.username, name: user.name, role: user.role });
};

routes['GET /api/menu'] = async (req, res) => {
  const menu = readJSON('menu.json').filter(m => m.active);
  sendJSON(res, 200, menu);
};

routes['GET /api/menu/all'] = async (req, res) => {
  const user = requireRole(req, res, ['admin']);
  if (!user) return;
  sendJSON(res, 200, readJSON('menu.json'));
};

routes['POST /api/menu'] = async (req, res) => {
  const user = requireRole(req, res, ['admin']);
  if (!user) return;
  const body = await readBody(req);
  if (!body.name || !body.category || !body.price) {
    return sendJSON(res, 400, { error: 'Нужны name, category, price' });
  }
  const menu = readJSON('menu.json');
  const item = { id: newId(), name: body.name, category: body.category, price: Number(body.price), active: true };
  menu.push(item);
  writeJSON('menu.json', menu);
  sendJSON(res, 200, item);
};

routes['PUT /api/menu/:id'] = async (req, res, params) => {
  const user = requireRole(req, res, ['admin']);
  if (!user) return;
  const body = await readBody(req);
  const menu = readJSON('menu.json');
  const item = menu.find(m => m.id === params.id);
  if (!item) return sendJSON(res, 404, { error: 'Товар не найден' });
  if (body.name !== undefined) item.name = body.name;
  if (body.category !== undefined) item.category = body.category;
  if (body.price !== undefined) item.price = Number(body.price);
  if (body.active !== undefined) item.active = !!body.active;
  writeJSON('menu.json', menu);
  sendJSON(res, 200, item);
};

routes['DELETE /api/menu/:id'] = async (req, res, params) => {
  const user = requireRole(req, res, ['admin']);
  if (!user) return;
  const menu = readJSON('menu.json');
  const item = menu.find(m => m.id === params.id);
  if (!item) return sendJSON(res, 404, { error: 'Товар не найден' });
  // мягкое удаление — старые чеки должны сохранять названия и суммы
  item.active = false;
  writeJSON('menu.json', menu);
  sendJSON(res, 200, { ok: true });
};

routes['GET /api/shift/current'] = async (req, res) => {
  const shifts = readJSON('shifts.json');
  const open = shifts.find(s => s.status === 'open');
  sendJSON(res, 200, open || null);
};

routes['POST /api/shift/open'] = async (req, res) => {
  const user = getUserFromHeader(req);
  if (!user) return sendJSON(res, 403, { error: 'Нужна авторизация' });
  const shifts = readJSON('shifts.json');
  if (shifts.some(s => s.status === 'open')) {
    return sendJSON(res, 400, { error: 'Смена уже открыта' });
  }
  const body = await readBody(req);
  const shift = {
    id: newId(),
    cashierId: user.id,
    cashierName: user.name,
    openedAt: new Date().toISOString(),
    closedAt: null,
    openingCash: Number(body.openingCash) || 0,
    closingCash: null,
    status: 'open'
  };
  shifts.push(shift);
  writeJSON('shifts.json', shifts);
  sendJSON(res, 200, shift);
};

routes['POST /api/shift/close'] = async (req, res) => {
  const user = getUserFromHeader(req);
  if (!user) return sendJSON(res, 403, { error: 'Нужна авторизация' });
  const body = await readBody(req);
  const shifts = readJSON('shifts.json');
  const shift = shifts.find(s => s.id === body.shiftId && s.status === 'open');
  if (!shift) return sendJSON(res, 404, { error: 'Открытая смена не найдена' });
  shift.status = 'closed';
  shift.closedAt = new Date().toISOString();
  shift.closingCash = body.closingCash !== undefined ? Number(body.closingCash) : null;
  writeJSON('shifts.json', shifts);
  sendJSON(res, 200, shift);
};

routes['GET /api/shifts'] = async (req, res, params, query) => {
  const shifts = readJSON('shifts.json').sort((a, b) => new Date(b.openedAt) - new Date(a.openedAt));
  sendJSON(res, 200, shifts);
};

routes['POST /api/orders'] = async (req, res) => {
  const user = getUserFromHeader(req);
  if (!user) return sendJSON(res, 403, { error: 'Нужна авторизация' });
  const shifts = readJSON('shifts.json');
  const shift = shifts.find(s => s.status === 'open');
  if (!shift) return sendJSON(res, 400, { error: 'Нет открытой смены. Откройте смену перед продажей.' });

  const body = await readBody(req);
  if (!Array.isArray(body.items) || body.items.length === 0) {
    return sendJSON(res, 400, { error: 'Пустой заказ' });
  }
  if (!['cash', 'card'].includes(body.paymentMethod)) {
    return sendJSON(res, 400, { error: 'Укажите способ оплаты' });
  }

  const total = body.items.reduce((sum, it) => sum + Number(it.price) * Number(it.qty), 0);
  const counter = readJSON('counter.json');
  const receiptNumber = counter.nextReceiptNumber;
  counter.nextReceiptNumber = receiptNumber + 1;
  writeJSON('counter.json', counter);

  const cashReceived = body.paymentMethod === 'cash' ? Number(body.cashReceived) || total : null;
  const change = cashReceived !== null ? Math.max(0, cashReceived - total) : null;

  const order = {
    id: newId(),
    receiptNumber,
    shiftId: shift.id,
    cashierId: user.id,
    cashierName: user.name,
    items: body.items.map(it => ({
      itemId: it.itemId, name: it.name, price: Number(it.price), qty: Number(it.qty),
      sum: Number(it.price) * Number(it.qty)
    })),
    total,
    paymentMethod: body.paymentMethod,
    cashReceived,
    change,
    createdAt: new Date().toISOString()
  };
  const orders = readJSON('orders.json');
  orders.push(order);
  writeJSON('orders.json', orders);
  sendJSON(res, 200, order);
};

routes['GET /api/orders'] = async (req, res, params, query) => {
  let orders = readJSON('orders.json');
  if (query.shiftId) orders = orders.filter(o => o.shiftId === query.shiftId);
  if (query.from) orders = orders.filter(o => new Date(o.createdAt) >= new Date(query.from));
  if (query.to) orders = orders.filter(o => new Date(o.createdAt) <= new Date(query.to));
  orders.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  sendJSON(res, 200, orders);
};

routes['GET /api/reports/summary'] = async (req, res, params, query) => {
  let orders = readJSON('orders.json');
  const now = new Date();
  let from = null, to = null;

  if (query.period === 'today') {
    from = new Date(now); from.setHours(0, 0, 0, 0);
  } else if (query.period === 'week') {
    from = startOfWeek(now);
  } else if (query.period === 'month') {
    from = startOfMonth(now);
  } else if (query.period === 'shift' && query.shiftId) {
    orders = orders.filter(o => o.shiftId === query.shiftId);
  } else if (query.from || query.to) {
    if (query.from) from = new Date(query.from);
    if (query.to) to = new Date(query.to);
  }

  if (from) orders = orders.filter(o => new Date(o.createdAt) >= from);
  if (to) orders = orders.filter(o => new Date(o.createdAt) <= to);

  const totalSum = orders.reduce((s, o) => s + o.total, 0);
  const cashSum = orders.filter(o => o.paymentMethod === 'cash').reduce((s, o) => s + o.total, 0);
  const cardSum = orders.filter(o => o.paymentMethod === 'card').reduce((s, o) => s + o.total, 0);

  const itemsMap = {};
  orders.forEach(o => o.items.forEach(it => {
    if (!itemsMap[it.name]) itemsMap[it.name] = { name: it.name, qty: 0, sum: 0 };
    itemsMap[it.name].qty += it.qty;
    itemsMap[it.name].sum += it.sum;
  }));
  const itemsBreakdown = Object.values(itemsMap).sort((a, b) => b.sum - a.sum);

  sendJSON(res, 200, {
    ordersCount: orders.length,
    totalSum, cashSum, cardSum,
    itemsBreakdown,
    orders
  });
};

// ---------- статические файлы ----------
const mime = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.json': 'application/json' };

function serveStatic(req, res, pathname) {
  let filePath = path.join(publicDir, pathname === '/' ? 'login.html' : pathname);
  if (!filePath.startsWith(publicDir)) { res.writeHead(403); return res.end(); }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Не найдено'); }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': (mime[ext] || 'text/plain') + '; charset=utf-8' });
    res.end(data);
  });
}

// ---------- матчер роутов с параметрами :id ----------
function matchRoute(method, pathname) {
  for (const key in routes) {
    const [rMethod, rPath] = key.split(' ');
    if (rMethod !== method) continue;
    const rParts = rPath.split('/');
    const pParts = pathname.split('/');
    if (rParts.length !== pParts.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < rParts.length; i++) {
      if (rParts[i].startsWith(':')) params[rParts[i].slice(1)] = decodeURIComponent(pParts[i]);
      else if (rParts[i] !== pParts[i]) { ok = false; break; }
    }
    if (ok) return { handler: routes[key], params };
  }
  return null;
}

const server = http.createServer(async (req, res) => {
  const parsed = url.parse(req.url, true);
  const pathname = parsed.pathname;

  if (pathname.startsWith('/api/')) {
    const match = matchRoute(req.method, pathname);
    if (!match) return sendJSON(res, 404, { error: 'Не найдено' });
    try {
      await match.handler(req, res, match.params, parsed.query);
    } catch (e) {
      console.error(e);
      sendJSON(res, 500, { error: 'Ошибка сервера: ' + e.message });
    }
    return;
  }

  serveStatic(req, res, pathname);
});

server.listen(PORT, () => {
  console.log('Doner ET касса запущена на порту ' + PORT);
});

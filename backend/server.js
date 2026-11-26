// =====================================================================
// GROT Bar & Grill — REST API (Express, in-memory)
// Запуск: npm install && npm start  ->  http://localhost:4000
// Архитектура подготовлена к замене слоёв (БД, SMS, Push, оплата).
// =====================================================================
import './env.js'; // ВАЖНО: первым — загружает .env до инициализации интеграций
import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import * as db from './db.js';
import { load, persist, installShutdownHooks } from './persistence.js';
import * as sms from './integrations/sms.js';
import * as push from './integrations/push.js';
import * as maps from './integrations/maps.js';
import { makeToken, userIdFromToken, hashPassword, isHashed, verifyPassword, randomPassword, rateLimit, requireRole, pick } from './security.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.set('trust proxy', 1); // за облачным прокси (Render/туннель) — корректный req.ip

// CORS: в проде разрешаем только указанные источники (или single-origin без CORS),
// в dev — всё, для удобства. ALLOWED_ORIGINS="https://site1,https://site2"
const allowed = (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
// Нативная обёртка (Capacitor, Android/iOS APK) шлёт запросы с этих локальных
// origin — всегда разрешаем их, иначе установленное приложение получает «Failed to fetch».
const APP_ORIGINS = ['https://localhost', 'http://localhost', 'capacitor://localhost', 'ionic://localhost'];
app.use(cors(process.env.NODE_ENV === 'production'
  ? { origin: [...allowed, ...APP_ORIGINS] }
  : {}));

app.use(express.json({ limit: '256kb' }));

// Базовые security-заголовки (без зависимостей)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-XSS-Protection', '0');
  next();
});

const PORT = process.env.PORT || 4000;

// Загружаем сохранённое состояние с диска (если есть)
load();

// Миграция: хешируем все пароли, оставшиеся в открытом виде (демо-сид, старые данные)
const hashPlaintext = () => { for (const u of db.users) { if (u.password && !isHashed(u.password)) u.password = hashPassword(u.password); } };
hashPlaintext();

// Порядок важен. Сначала отбираем доступ у аккаунтов с публично известными
// паролями — они могли приехать с диска, записанного ещё в dev-режиме, и пустой
// стартовый список пользователей в проде от этого не спасает. Только потом
// заводим владельца, иначе отключённая демо-учётка сойдёт за существующего.
const _locked = db.lockDownPublicDemoAccounts(verifyPassword, randomPassword);
if (_locked.length) {
  console.warn('🔒 Отключены аккаунты с паролями из публичного репозитория:', _locked.join(', '));
  console.warn('   Заведите свои учётки заново с нормальными паролями (Кабинет → Персонал).');
}

// Гарантируем аккаунты для входа: владельца из окружения, а на публичном стенде
// с DEMO_LOGIN=true ещё и персонал смены для просмотра ролевых интерфейсов.
const _added = db.ensureDemoUsers();
if (_added) console.log(`👤 Добавлено аккаунтов: ${_added}`);
hashPlaintext(); // пароли, пришедшие из окружения и демо-списка, тоже хешируем

// Переименования — ПЕРВЫМИ: название служит ключом для досева, поэтому позиция
// должна получить новое имя раньше, чем сид начнёт искать, чего не хватает.
const _renamed = db.renameMenuItems();
if (_renamed.length) console.log(`✏️ Переименовано позиций (${_renamed.length}): ${_renamed.join('; ')}`);

// Досев меню: позиции, добавленные в код, появляются на сервере обычным деплоем —
// без ручной синхронизации и без входа под владельцем. Существующие позиции
// и их цены не трогаются (правки из приложения сохраняются).
const _menuAdded = db.ensureMenuItems();
if (_menuAdded) console.log(`🍽 Добавлено позиций меню из кода: ${_menuAdded}`);

// Снятие с меню: решение кухни живёт в коде и применяется при каждом старте.
// Позиция не удаляется — становится недоступной, история заказов цела.
const _retired = db.retireMenuItems();
if (_retired) console.log(`🚫 Снято с меню: ${_retired}`);
const _restored = db.restoreMenuItems();
if (_restored) console.log(`🍽 Возвращено в меню: ${_restored}`);

// Цены, заданные кодом (см. MENU_PRICES). Применяются после досева: сначала
// позиция должна существовать, потом ей выставляется согласованная цена.
const _priced = db.enforceMenuPrices();
if (_priced.length) console.log(`💵 Цены приведены к коду (${_priced.length}): ${_priced.join(', ')}`);

// Категория, вес, состав, описание — из сида. Цену и наличие не трогает.
const _synced = db.syncMenuFields();
if (_synced.length) console.log(`📝 Поля позиций приведены к коду: ${_synced.length}`);

if (_added || _menuAdded || _retired || _restored || _priced.length || _synced.length || _renamed.length || _locked.length) persist();
installShutdownHooks();

// Предупреждение о живых аккаунтах с публично известными паролями.
const _weak = db.weakDemoAccounts(verifyPassword);
if (_weak.length) {
  console.warn('🚨 ВНИМАНИЕ: аккаунты с паролями из публичного репозитория:', _weak.join(', '));
  console.warn('   Вне продакшена это нормально. В проде смените пароли в приложении.');
}

// После любого изменяющего запроса — сохраняем состояние на диск
app.use((req, res, next) => {
  if (req.method !== 'GET') res.on('finish', () => { if (res.statusCode < 400) persist(); });
  next();
});

// Реальная доставка Web Push поверх in-app очереди: при каждом уведомлении
// с конкретным userId шлём наружу в его подписки (если push настроен).
db.hooks.onNotify = (n) => {
  if (n.userId) push.sendPush(n.userId, { title: 'GROT Bar & Grill', body: n.text }).catch(() => {});
};

// ---- Авторизация: подписанный HMAC-токен (см. security.js) ----
const tokenFor = (u) => makeToken(u);
const auth = (req, res, next) => {
  const t = (req.headers.authorization || '').replace('Bearer ', '');
  const uid = userIdFromToken(t);
  const u = uid && db.users.find((x) => x.id === uid);
  if (!u) return res.status(401).json({ error: 'Не авторизован' });
  if (u.active === false) return res.status(403).json({ error: 'Доступ отключён' });
  req.user = u;
  next();
};
const sanitize = (u) => { const { password, ...rest } = u; return rest; };
const STAFF = ['waiter', 'cook', 'courier', 'admin', 'owner'];

// ================= AUTH =================
const authLimiter = rateLimit({ max: 10, windowMs: 60_000 });

// Регистрация: телефон подтверждается кодом из SMS + задаётся пароль.
// Требовать ли SMS-код при регистрации. По умолчанию ВЫКЛ (простая регистрация имя+телефон+пароль).
// Чтобы включить проверку кода (когда Twilio боевой) — задать REQUIRE_OTP=true в окружении.
const REQUIRE_OTP = process.env.REQUIRE_OTP === 'true';

app.post('/api/auth/register', authLimiter, async (req, res) => {
  const { phone, code, password, name } = req.body;
  if (!phone || !password) return res.status(400).json({ error: 'Телефон и пароль обязательны' });
  if (String(password).length < 4) return res.status(400).json({ error: 'Пароль слишком короткий' });
  if (db.users.find((u) => u.phone === phone)) return res.status(409).json({ error: 'Пользователь с этим номером уже есть' });
  if (REQUIRE_OTP && !(await sms.verifyCode(phone, code))) return res.status(401).json({ error: 'Неверный или просроченный код из SMS' });
  const u = { id: db.id(), phone: String(phone), password: hashPassword(password), name: String(name || 'Гость').slice(0, 60), role: 'client',
    createdAt: db.now(), stats: { totalSpent: 0, ordersCount: 0, visits: 0, lastVisit: null }, favDishes: [], favDrinks: [] };
  db.users.push(u);
  res.json({ token: tokenFor(u), user: sanitize(u) });
});

app.post('/api/auth/login', authLimiter, (req, res) => {
  const { phone, password } = req.body;
  const u = db.users.find((x) => x.phone === phone);
  if (!u || !verifyPassword(password, u.password)) return res.status(401).json({ error: 'Неверный телефон или пароль' });
  if (u.active === false) return res.status(403).json({ error: 'Доступ отключён владельцем' });
  res.json({ token: tokenFor(u), user: sanitize(u) });
});

// Смена собственного пароля (любой авторизованный)
app.post('/api/me/password', auth, (req, res) => {
  const { password } = req.body;
  if (!password || String(password).length < 4) return res.status(400).json({ error: 'Пароль слишком короткий' });
  req.user.password = hashPassword(password);
  res.json({ ok: true });
});

// Смена собственного номера телефона (логина)
app.post('/api/me/phone', auth, (req, res) => {
  const { phone } = req.body;
  if (!phone) return res.status(400).json({ error: 'Укажите номер' });
  if (db.users.find((u) => u.phone === String(phone) && u.id !== req.user.id)) return res.status(409).json({ error: 'Этот номер уже используется' });
  req.user.phone = String(phone);
  res.json({ ok: true, phone: req.user.phone });
});

// SMS / OTP. В демо-режиме (без Twilio) код возвращается в ответе — для теста.
// devCode отдаётся только вне продакшена.
app.post('/api/auth/request-otp', authLimiter, async (req, res) => {
  const { phone } = req.body;
  if (!phone) return res.status(400).json({ error: 'Укажите телефон' });
  try {
    // requestOtp сам выбирает режим (Verify / Messaging / демо). В демо вернёт devCode.
    const r = await sms.requestOtp(phone);
    res.json({ ok: true, ...r });
  } catch (e) {
    console.error('OTP send failed:', e.message);
    res.status(502).json({ error: 'Не удалось отправить SMS' });
  }
});

// Сброс пароля только с подтверждением кодом из SMS (OTP).
app.post('/api/auth/reset-password', authLimiter, async (req, res) => {
  const { phone, code, password } = req.body;
  if (!password || String(password).length < 4) return res.status(400).json({ error: 'Пароль слишком короткий' });
  if (!(await sms.verifyCode(phone, code))) return res.status(401).json({ error: 'Неверный или просроченный код подтверждения' });
  const u = db.users.find((x) => x.phone === phone);
  if (!u) return res.status(404).json({ error: 'Не найден' });
  u.password = hashPassword(password);
  res.json({ ok: true });
});

app.get('/api/me', auth, (req, res) => res.json(sanitize(req.user)));

// ================= КОНТЕНТ ГЛАВНОГО ЭКРАНА =================
app.get('/api/intro', (req, res) => res.json(db.intro));
app.put('/api/intro', auth, requireRole('owner', 'admin'), (req, res) => {
  Object.assign(db.intro, pick(req.body, ['badge', 'badgeEn', 'title', 'titleEn', 'subtitle', 'subtitleEn', 'text', 'textEn', 'cta', 'ctaEn', 'durationMs']));
  res.json(db.intro);
});

app.get('/api/home', (req, res) => {
  res.json({
    intro: db.intro,
    promos: db.promos,
    news: db.news,
    popularDishes: db.menu.filter((x) => x.popular && x.group === 'food'),
    popularDrinks: db.menu.filter((x) => x.popular && x.group === 'drinks'),
    events: db.events.slice(0, 4),
  });
});
app.get('/api/news', (req, res) => res.json(db.news));
app.get('/api/promos', (req, res) => res.json(db.promos));
const NEWS_FIELDS = ['title', 'titleEn', 'date', 'text', 'textEn'];
app.put('/api/news/:id', auth, requireRole('owner', 'admin'), (req, res) => {
  const n = db.news.find((x) => x.id === Number(req.params.id));
  if (!n) return res.status(404).json({ error: 'Нет новости' });
  Object.assign(n, pick(req.body, NEWS_FIELDS));
  res.json(n);
});

// ================= МЕНЮ =================
app.get('/api/menu', (req, res) => res.json({ categories: db.categories, categoryGroups: db.categoryGroups, items: db.menu }));
const MENU_FIELDS = ['name', 'nameEn', 'category', 'group', 'price', 'description', 'available', 'weight', 'style', 'calories', 'composition', 'popular', 'isNew', 'image', 'recipe'];
app.post('/api/menu', auth, requireRole('owner', 'admin'), (req, res) => {
  const item = { id: db.id(), available: true, recipe: {}, group: 'food', ...pick(req.body, MENU_FIELDS) };
  db.menu.push(item); res.json(item);
});
app.put('/api/menu/:id', auth, requireRole('owner', 'admin'), (req, res) => {
  const item = db.menu.find((x) => x.id === Number(req.params.id));
  if (!item) return res.status(404).json({ error: 'Нет позиции' });
  Object.assign(item, pick(req.body, MENU_FIELDS));
  res.json(item);
});
// Стоп-лист: наличие позиции (кухня/админ/владелец)
app.patch('/api/menu/:id/availability', auth, requireRole('owner', 'admin', 'cook'), (req, res) => {
  const item = db.menu.find((x) => x.id === Number(req.params.id));
  if (!item) return res.status(404).json({ error: 'Нет позиции' });
  item.available = !!req.body.available;
  res.json(item);
});

// ================= СТОЛЫ / QR =================
app.get('/api/tables', (req, res) => res.json(db.tables));
app.get('/api/tables/qr/:qr', (req, res) => {
  const t = db.tables.find((x) => x.qr === req.params.qr);
  if (!t) return res.status(404).json({ error: 'Стол не найден' });
  res.json(t);
});
app.patch('/api/tables/:id', auth, requireRole('owner', 'admin', 'waiter'), (req, res) => {
  const t = db.tables.find((x) => x.id === Number(req.params.id));
  if (!t) return res.status(404).json({ error: 'Нет стола' });
  Object.assign(t, pick(req.body, ['status', 'seats']));
  res.json(t);
});

// Вызов официанта / счёт — только авторизованный гость, с анти-спамом
app.post('/api/calls', auth, rateLimit({ max: 6, windowMs: 60_000 }), (req, res) => {
  const tableNumber = Number(req.body.tableNumber) || null;
  const type = req.body.type === 'bill' ? 'bill' : 'waiter';
  const c = { id: db.id(), tableNumber, type, status: 'open', userId: req.user.id, createdAt: db.now() };
  db.calls.push(c);
  db.pushNotify({ role: 'waiter', text: type === 'bill'
    ? `💳 Стол №${tableNumber} просит счёт`
    : `🔔 Стол №${tableNumber} вызывает официанта` });
  res.json(c);
});
app.get('/api/calls', auth, requireRole(...STAFF), (req, res) => res.json(db.calls.filter((c) => c.status === 'open')));
app.patch('/api/calls/:id', auth, requireRole(...STAFF), (req, res) => {
  const c = db.calls.find((x) => x.id === Number(req.params.id));
  if (!c) return res.status(404).json({ error: 'Нет вызова' });
  c.status = req.body.status || 'done';
  res.json(c);
});

// ================= КУХНЯ (график) =================
// Открыта ли кухня сейчас (по местному времени бара). Вне графика — только напитки.
function kitchenOpenNow() {
  const s = db.settings || {};
  if (s.kitchenForceClosed) return false;
  const tz = s.tz || 'Asia/Bangkok';
  const hhmm = new Date().toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false });
  const [h, m] = hhmm.split(':').map(Number);
  const cur = h * 60 + m;
  const toMin = (t) => { const [a, b] = String(t || '0:0').split(':').map(Number); return a * 60 + (b || 0); };
  const open = toMin(s.kitchenOpen || '00:00'), close = toMin(s.kitchenClose || '23:59');
  if (open === close) return true;                       // круглосуточно
  return open < close ? (cur >= open && cur < close) : (cur >= open || cur < close); // с переходом через полночь
}
const isFood = (dish) => (dish.group || 'food') !== 'drinks';

app.get('/api/kitchen', (req, res) => {
  const s = db.settings || {};
  res.json({ open: kitchenOpenNow(), kitchenOpen: s.kitchenOpen, kitchenClose: s.kitchenClose, kitchenForceClosed: !!s.kitchenForceClosed });
});
app.patch('/api/kitchen', auth, requireRole('owner', 'admin'), (req, res) => {
  const s = db.settings;
  const { kitchenOpen, kitchenClose, kitchenForceClosed } = req.body;
  const valid = (t) => typeof t === 'string' && /^\d{1,2}:\d{2}$/.test(t);
  if (valid(kitchenOpen)) s.kitchenOpen = kitchenOpen;
  if (valid(kitchenClose)) s.kitchenClose = kitchenClose;
  if (typeof kitchenForceClosed === 'boolean') s.kitchenForceClosed = kitchenForceClosed;
  res.json({ open: kitchenOpenNow(), kitchenOpen: s.kitchenOpen, kitchenClose: s.kitchenClose, kitchenForceClosed: s.kitchenForceClosed });
});

// ================= ЗАКАЗЫ =================
app.post('/api/orders', auth, (req, res) => {
  const { items: reqItems, type, address, comment, tableNumber, geo } = req.body;
  if (!Array.isArray(reqItems) || !reqItems.length) return res.status(400).json({ error: 'Корзина пуста' });
  const kOpen = kitchenOpenNow();
  // ВАЖНО: цены и названия берём из меню на сервере, НЕ доверяем клиенту.
  const items = []; let total = 0;
  for (const it of reqItems) {
    const dish = db.menu.find((m) => m.id === Number(it.menuId));
    if (!dish) return res.status(400).json({ error: 'Позиция не найдена' });
    if (!dish.available) return res.status(409).json({ error: `«${dish.name}» сейчас недоступна` });
    if (!kOpen && isFood(dish)) return res.status(409).json({ error: 'Кухня закрыта — доступны только напитки' });
    const qty = Math.min(50, Math.max(1, Math.floor(Number(it.qty) || 1)));
    items.push({ menuId: dish.id, name: dish.name, nameEn: dish.nameEn || null, price: dish.price, qty, group: dish.group || 'food' });
    total += dish.price * qty;
  }
  const allowedTypes = ['delivery', 'pickup', 'dinein'];
  const order = { id: db.id(), userId: req.user.id, items,
    type: allowedTypes.includes(type) ? type : 'dinein',
    address: address ? String(address).slice(0, 300) : null,
    geo: (geo && typeof geo.lat === 'number' && typeof geo.lng === 'number') ? { lat: geo.lat, lng: geo.lng, mapUrl: String(geo.mapUrl || '').slice(0, 300) } : null,
    comment: comment ? String(comment).slice(0, 500) : '',
    tableNumber: tableNumber ? Number(tableNumber) : null,
    zone: (tableNumber && db.tables.find((x) => x.number === Number(tableNumber))?.zone) || 'table',
    total, status: 'new',
    paid: false, waiterId: req.user.role === 'waiter' ? req.user.id : null,
    createdAt: db.now(), messages: [] };
  db.orders.push(order);
  if (req.user.stats) { req.user.stats.totalSpent += total; req.user.stats.ordersCount += 1; req.user.stats.lastVisit = db.now(); }
  db.pushNotify({ role: 'waiter', text: `🆕 Новый заказ #${order.id} (${type})` });
  db.pushNotify({ userId: req.user.id, text: `Заказ #${order.id} принят`, key: 'ntf_order_placed', data: { id: order.id } });
  res.json(order);
});

// Дозаказ: дописать позиции в открытый (неоплаченный) счёт стола.
app.post('/api/orders/:id/items', auth, requireRole('waiter', 'admin', 'owner'), (req, res) => {
  const order = db.orders.find((o) => o.id === Number(req.params.id));
  if (!order) return res.status(404).json({ error: 'Заказ не найден' });
  if (order.paid) return res.status(409).json({ error: 'Счёт уже закрыт' });
  const add = req.body.items;
  if (!Array.isArray(add) || !add.length) return res.status(400).json({ error: 'Нет позиций' });
  const kOpen = kitchenOpenNow();
  for (const it of add) {
    const dish = db.menu.find((m) => m.id === Number(it.menuId));
    if (!dish) return res.status(400).json({ error: 'Позиция не найдена' });
    if (!dish.available) return res.status(409).json({ error: `«${dish.name}» сейчас недоступна` });
    if (!kOpen && isFood(dish)) return res.status(409).json({ error: 'Кухня закрыта — доступны только напитки' });
    const qty = Math.min(50, Math.max(1, Math.floor(Number(it.qty) || 1)));
    const ex = order.items.find((x) => x.menuId === dish.id);
    if (ex) ex.qty += qty;
    else order.items.push({ menuId: dish.id, name: dish.name, nameEn: dish.nameEn || null, price: dish.price, qty, group: dish.group || 'food' });
    order.total += dish.price * qty;
  }
  res.json(order);
});

// Изменить количество позиции (qty=0 — удалить). Если счёт опустел — удаляем его.
app.patch('/api/orders/:id/items', auth, requireRole('waiter', 'admin', 'owner'), (req, res) => {
  const order = db.orders.find((o) => o.id === Number(req.params.id));
  if (!order) return res.status(404).json({ error: 'Заказ не найден' });
  if (order.paid) return res.status(409).json({ error: 'Счёт уже закрыт' });
  const idx = order.items.findIndex((x) => x.menuId === Number(req.body.menuId));
  if (idx < 0) return res.status(404).json({ error: 'Позиция не найдена' });
  const line = order.items[idx];
  const newQty = Math.max(0, Math.min(50, Math.floor(Number(req.body.qty) || 0)));
  order.total += (newQty - line.qty) * line.price;
  if (newQty === 0) order.items.splice(idx, 1); else line.qty = newQty;
  if (order.items.length === 0) {
    const i = db.orders.findIndex((o) => o.id === order.id);
    if (i >= 0) db.orders.splice(i, 1);
    if (order.tableNumber) { const tb = db.tables.find((x) => x.number === order.tableNumber); if (tb) tb.status = 'free'; }
    return res.json({ deleted: true });
  }
  res.json(order);
});

// Закрыть счёт (расчёт): пометить оплаченным. Стол освобождается.
app.post('/api/orders/:id/close', auth, requireRole('waiter', 'admin', 'owner'), (req, res) => {
  const order = db.orders.find((o) => o.id === Number(req.params.id));
  if (!order) return res.status(404).json({ error: 'Заказ не найден' });
  const foodSub = order.items.filter((i) => (i.group || 'food') !== 'drinks').reduce((s, i) => s + i.price * i.qty, 0);
  const drinkSub = order.items.filter((i) => i.group === 'drinks').reduce((s, i) => s + i.price * i.qty, 0);
  const calcDisc = (d, base) => {
    if (!d || Number(d.value) <= 0) return 0;
    return d.type === 'percent'
      ? Math.round(base * Math.min(100, Number(d.value)) / 100)
      : Math.min(Math.round(Number(d.value)), base);
  };
  const discFood = calcDisc(req.body.discountFood, foodSub);
  const discDrinks = calcDisc(req.body.discountDrinks, drinkSub);
  order.subtotal = foodSub + drinkSub;
  order.discountFood = discFood;
  order.discountDrinks = discDrinks;
  order.discount = discFood + discDrinks;
  order.total = order.subtotal - order.discount;
  order.paid = true;
  // Оплата: одиночная (payment) или массив долей при разделении счёта (payments).
  const pays = Array.isArray(req.body.payments)
    ? req.body.payments.filter((p) => ['cash', 'card'].includes(p.method) && Number(p.amount) > 0).map((p) => ({ method: p.method, amount: Math.round(Number(p.amount)) }))
    : null;
  if (pays && pays.length) {
    order.payments = pays;
    order.payment = pays.every((p) => p.method === pays[0].method) ? pays[0].method : 'split';
  } else {
    order.payment = ['cash', 'card'].includes(req.body.payment) ? req.body.payment : 'cash';
    delete order.payments;
  }
  order.status = 'handed';
  order.closedAt = db.now();
  if (order.tableNumber) { const tb = db.tables.find((x) => x.number === order.tableNumber); if (tb) tb.status = 'free'; }
  res.json(order);
});

app.get('/api/orders', auth, (req, res) => {
  // клиент видит свои; персонал — все
  const list = ['client'].includes(req.user.role)
    ? db.orders.filter((o) => o.userId === req.user.id)
    : db.orders;
  res.json(list.slice().reverse());
});
app.get('/api/orders/active', auth, (req, res) =>
  res.json(db.orders.filter((o) => o.userId === req.user.id && !['delivered', 'handed'].includes(o.status))));

const STATUS_MSG = {
  accepted: 'принят', cooking: 'готовится', ready: 'готов',
  delivering: 'передан курьеру', delivered: 'доставлен', handed: 'выдан',
};

// списание ингредиентов по тех. картам при завершении
const writeOffStock = (order) => {
  for (const it of order.items) {
    const dish = db.menu.find((m) => m.id === it.menuId);
    if (!dish?.recipe) continue;
    for (const [ingId, perPortion] of Object.entries(dish.recipe)) {
      const ing = db.ingredients.find((g) => g.id === Number(ingId));
      if (ing) {
        ing.qty -= perPortion * it.qty;
        if (ing.qty <= ing.min) db.pushNotify({ role: 'owner', text: `⚠️ Низкий остаток: ${ing.name}${ing.alcohol ? ' (алкоголь заканчивается)' : ''}` });
      }
    }
  }
};

const ORDER_STATUSES = ['new', 'accepted', 'cooking', 'ready', 'delivering', 'delivered', 'handed'];
app.patch('/api/orders/:id/status', auth, requireRole(...STAFF), (req, res) => {
  const o = db.orders.find((x) => x.id === Number(req.params.id));
  if (!o) return res.status(404).json({ error: 'Нет заказа' });
  const { status } = req.body;
  if (!ORDER_STATUSES.includes(status)) return res.status(400).json({ error: 'Недопустимый статус' });
  o.status = status;
  // Привязка к конкретному сотруднику по его роли (для личной статистики).
  if (req.user.role === 'waiter' && !o.waiterId) o.waiterId = req.user.id;
  if (req.user.role === 'courier') o.courierId = req.user.id;
  if (status === 'ready') db.pushNotify({ role: 'waiter', text: `✅ Заказ #${o.id} готов` });
  if (['delivered', 'handed'].includes(status)) writeOffStock(o);
  if (STATUS_MSG[status]) db.pushNotify({ userId: o.userId, text: `Заказ #${o.id} ${STATUS_MSG[status]}`, key: 'ntf_status_' + status, data: { id: o.id } });
  res.json(o);
});

// ================= ЧАТ ПО ЗАКАЗУ (клиент ↔ курьер) =================
// Чат открыт, пока заказ доставки не завершён. Курьер НЕ видит телефон клиента —
// телефон отдаётся только владельцу/админу. Владелец видит всю переписку.
const chatOpen = (o) => o.type === 'delivery' && !['delivered', 'handed'].includes(o.status);
// Доступ к чату заказа: владелец/админ — всегда; клиент — только свой заказ; курьер — любой заказ доставки.
const canAccessChat = (o, user) =>
  ['owner', 'admin'].includes(user.role) ||
  (user.role === 'client' && o.userId === user.id) ||
  (user.role === 'courier' && o.type === 'delivery');

app.get('/api/orders/:id/chat', auth, (req, res) => {
  const o = db.orders.find((x) => x.id === Number(req.params.id));
  if (!o) return res.status(404).json({ error: 'Нет заказа' });
  if (!canAccessChat(o, req.user)) return res.status(403).json({ error: 'Нет доступа' });
  const owner = ['owner', 'admin'].includes(req.user.role);
  const client = owner ? db.users.find((u) => u.id === o.userId) : null;
  res.json({
    orderId: o.id,
    open: chatOpen(o),
    messages: o.messages || [],
    // Телефон и имя клиента — ТОЛЬКО владельцу/админу.
    ...(owner ? { clientName: client?.name || 'Гость', clientPhone: client?.phone || '—' } : {}),
  });
});

app.post('/api/orders/:id/chat', auth, requireRole('client', 'courier'), (req, res) => {
  const o = db.orders.find((x) => x.id === Number(req.params.id));
  if (!o) return res.status(404).json({ error: 'Нет заказа' });
  if (!canAccessChat(o, req.user)) return res.status(403).json({ error: 'Нет доступа' });
  if (!chatOpen(o)) return res.status(409).json({ error: 'Чат закрыт: заказ завершён' });
  const text = String(req.body.text || '').trim().slice(0, 800);
  if (!text) return res.status(400).json({ error: 'Пустое сообщение' });
  const from = req.user.role === 'client' ? 'client' : 'courier';
  const msg = { id: db.id(), from, text, at: db.now() };
  o.messages = o.messages || [];
  o.messages.push(msg);
  // Уведомляем вторую сторону.
  if (from === 'client') {
    if (o.courierId) db.pushNotify({ userId: o.courierId, text: `💬 Клиент написал по заказу #${o.id}`, key: 'ntf_chat_from_client', data: { id: o.id } });
    else db.pushNotify({ role: 'courier', text: `💬 Клиент написал по заказу #${o.id}`, key: 'ntf_chat_from_client', data: { id: o.id } });
  } else {
    db.pushNotify({ userId: o.userId, text: `Курьер написал по заказу #${o.id}`, key: 'ntf_chat_from_courier', data: { id: o.id } });
  }
  res.json(msg);
});

// Владельцу/админу: список доставок с именем/телефоном клиента и счётчиком сообщений.
app.get('/api/deliveries', auth, requireRole('owner', 'admin'), (req, res) => {
  const list = db.orders.filter((o) => o.type === 'delivery').slice().reverse().map((o) => {
    const c = db.users.find((u) => u.id === o.userId);
    return {
      id: o.id, status: o.status, createdAt: o.createdAt, address: o.address, total: o.total,
      clientName: c?.name || 'Гость', clientPhone: c?.phone || '—',
      messagesCount: (o.messages || []).length, open: chatOpen(o),
    };
  });
  res.json(list);
});

// ================= БРОНИРОВАНИЕ =================
app.get('/api/reservations', auth, (req, res) => {
  const list = req.user.role === 'client' ? db.reservations.filter((r) => r.userId === req.user.id) : db.reservations;
  res.json(list);
});
app.post('/api/reservations', auth, (req, res) => {
  const { tableNumber, date, time, guests, comment, preorder } = req.body;
  const r = { id: db.id(), userId: req.user.id, tableNumber, date, time, guests, comment: comment || '',
    preorder: preorder || [], status: 'pending', createdAt: db.now() };
  db.reservations.push(r);
  const t = db.tables.find((x) => x.number === tableNumber);
  if (t) t.status = 'reserved';
  db.pushNotify({ role: 'waiter', text: `📅 Новая бронь: стол №${tableNumber}, ${date} ${time}` });
  res.json(r);
});
app.patch('/api/reservations/:id', auth, (req, res) => {
  const r = db.reservations.find((x) => x.id === Number(req.params.id));
  if (!r) return res.status(404).json({ error: 'Нет брони' });
  // клиент может менять только свою бронь; персонал — любую
  const staff = STAFF.includes(req.user.role);
  if (!staff && r.userId !== req.user.id) return res.status(403).json({ error: 'Нет доступа' });
  const fields = staff ? ['status', 'date', 'time', 'guests', 'comment', 'tableNumber'] : ['date', 'time', 'guests', 'comment'];
  Object.assign(r, pick(req.body, fields));
  res.json(r);
});

// ================= СОБЫТИЯ =================
const EVENT_FIELDS = ['day', 'emoji', 'title', 'titleEn', 'time', 'description', 'descriptionEn', 'banner'];
app.get('/api/events', (req, res) => res.json(db.events));
app.post('/api/events', auth, requireRole('owner', 'admin'), (req, res) => {
  const e = { id: db.id(), reminders: [], ...pick(req.body, EVENT_FIELDS) }; db.events.push(e); res.json(e);
});
app.put('/api/events/:id', auth, requireRole('owner', 'admin'), (req, res) => {
  const e = db.events.find((x) => x.id === Number(req.params.id));
  if (!e) return res.status(404).json({ error: 'Нет события' });
  Object.assign(e, pick(req.body, EVENT_FIELDS)); res.json(e);
});
app.post('/api/events/:id/remind', auth, (req, res) => {
  const e = db.events.find((x) => x.id === Number(req.params.id));
  if (!e) return res.status(404).json({ error: 'Нет события' });
  if (!e.reminders.includes(req.user.id)) e.reminders.push(req.user.id);
  db.pushNotify({ userId: req.user.id, text: `🔔 Напомним о событии «${e.title}» в ${e.time}`, key: 'ntf_event_reminder', data: { title: e.title, time: e.time } });
  res.json({ ok: true });
});

// ================= CRM =================
app.get('/api/crm/clients', auth, (req, res) => {
  if (!['owner', 'admin'].includes(req.user.role)) return res.status(403).json({ error: 'Нет доступа' });
  res.json(db.users.filter((u) => u.role === 'client').map((u) => ({
    id: u.id, name: u.name, phone: u.phone,
    createdAt: u.createdAt, ...u.stats, favDishes: u.favDishes, favDrinks: u.favDrinks,
  })));
});

// ================= ПЕРСОНАЛ (аккаунты сотрудников) =================
const STAFF_ROLES = ['waiter', 'cook', 'courier', 'admin'];
const ROLE_LABEL = { owner: 'Владелец', admin: 'Администратор', waiter: 'Официант', cook: 'Кухня', courier: 'Курьер' };

const handledBy = (u) => u.role === 'courier'
  ? db.orders.filter((o) => o.courierId === u.id)
  : db.orders.filter((o) => o.waiterId === u.id);

app.get('/api/staff', auth, requireRole('owner', 'admin'), (req, res) => {
  res.json(db.users.filter((u) => u.role !== 'client').map((u) => ({
    id: u.id, name: u.name, phone: u.phone, role: u.role, roleLabel: ROLE_LABEL[u.role] || u.role,
    active: u.active !== false, isOwner: u.role === 'owner', isSelf: u.id === req.user.id,
    ordersHandled: (u.role === 'waiter' || u.role === 'courier') ? handledBy(u).length : null,
  })));
});

// Личная статистика сотрудника: сводка + разбивка по дням.
// Необязательные параметры периода: ?from=YYYY-MM-DD&to=YYYY-MM-DD (включительно).
// День считаем по дате закрытия счёта (closedAt), иначе по дате создания,
// в часовом поясе бара — иначе смена после полуночи уезжает на следующие сутки.
app.get('/api/staff/:id/stats', auth, requireRole('owner', 'admin'), (req, res) => {
  const u = db.users.find((x) => x.id === Number(req.params.id));
  if (!u || u.role === 'client') return res.status(404).json({ error: 'Не найден' });

  const tz = db.settings?.tz || 'Asia/Bangkok';
  const dayOf = (o) => new Date(o.closedAt || o.createdAt)
    .toLocaleDateString('en-CA', { timeZone: tz }); // en-CA даёт YYYY-MM-DD

  const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
  const from = isDate(req.query.from) ? req.query.from : null;
  const to = isDate(req.query.to) ? req.query.to : null;

  const all = handledBy(u);
  const orders = all.filter((o) => {
    const d = dayOf(o);
    return (!from || d >= from) && (!to || d <= to);
  });

  // Разбивка по дням: заказы, обслуженные столы, позиции, выручка, нал/карта, скидки.
  const byDayMap = new Map();
  for (const o of orders) {
    const d = dayOf(o);
    if (!byDayMap.has(d)) byDayMap.set(d, { date: d, orders: 0, tables: new Set(), items: 0, revenue: 0, cash: 0, card: 0, discount: 0 });
    const r = byDayMap.get(d);
    r.orders += 1;
    if (o.tableNumber) r.tables.add(`${o.zone || 'table'}-${o.tableNumber}`);
    r.items += (o.items || []).reduce((s, i) => s + i.qty, 0);
    r.revenue += o.total || 0;
    r.discount += o.discount || 0;
    // Оплата: массив долей при разделении счёта, иначе один способ на всю сумму.
    const pays = (o.payments && o.payments.length) ? o.payments : (o.payment ? [{ method: o.payment, amount: o.total || 0 }] : []);
    for (const p of pays) {
      if (p.method === 'cash') r.cash += p.amount || 0;
      else if (p.method === 'card') r.card += p.amount || 0;
    }
  }
  // unpaid — открытые (ещё не закрытые) счета: попадают в выручку, но не в нал/карту.
  // Без этой колонки не сходится «выручка = нал + карта».
  const byDay = [...byDayMap.values()]
    .map((r) => ({
      ...r, tables: r.tables.size,
      unpaid: Math.max(0, r.revenue - r.cash - r.card),
      avgCheck: r.orders ? Math.round(r.revenue / r.orders) : 0,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const sum = (k) => byDay.reduce((s, d) => s + d[k], 0);
  const delivered = orders.filter((o) => ['delivered', 'handed'].includes(o.status));
  const revenue = orders.reduce((s, o) => s + o.total, 0);

  res.json({
    id: u.id, name: u.name, role: u.role, roleLabel: ROLE_LABEL[u.role] || u.role,
    period: { from, to, days: byDay.length },
    ordersHandled: orders.length,
    completed: delivered.length,
    revenue,
    byDay,
    totals: {
      orders: sum('orders'), tables: sum('tables'), items: sum('items'),
      revenue: sum('revenue'), cash: sum('cash'), card: sum('card'),
      unpaid: sum('unpaid'), discount: sum('discount'),
      avgCheck: sum('orders') ? Math.round(sum('revenue') / sum('orders')) : 0,
    },
    orders: orders.slice().reverse().slice(0, 40).map((o) => ({
      id: o.id, status: o.status, total: o.total, type: o.type, createdAt: o.createdAt,
      items: o.items.map((i) => `${i.name} ×${i.qty}`).join(', '),
    })),
  });
});

app.post('/api/staff', auth, requireRole('owner', 'admin'), (req, res) => {
  const { name, phone, role, password } = req.body;
  if (!name || !phone || !password) return res.status(400).json({ error: 'Заполните имя, телефон и пароль' });
  if (!STAFF_ROLES.includes(role)) return res.status(400).json({ error: 'Выберите роль' });
  if (String(password).length < 4) return res.status(400).json({ error: 'Пароль минимум 4 символа' });
  const existing = db.users.find((u) => u.phone === phone);
  if (existing) {
    // Телефон уже в базе. Если это клиент — повышаем его до сотрудника,
    // сохраняя id и историю/статистику. Иначе телефон занят другим сотрудником.
    if (existing.role !== 'client') return res.status(409).json({ error: 'Этот телефон уже используется сотрудником' });
    existing.role = role;
    existing.name = String(name).slice(0, 60);
    existing.password = hashPassword(password);
    existing.active = true;
    return res.json({ id: existing.id, name: existing.name, phone: existing.phone, role: existing.role, active: true, upgraded: true });
  }
  const u = { id: db.id(), phone: String(phone), password: hashPassword(password), name: String(name).slice(0, 60),
    role, active: true, createdAt: db.now() };
  db.users.push(u);
  res.json({ id: u.id, name: u.name, phone: u.phone, role: u.role, active: true });
});

app.patch('/api/staff/:id', auth, requireRole('owner', 'admin'), (req, res) => {
  const u = db.users.find((x) => x.id === Number(req.params.id));
  if (!u || u.role === 'client') return res.status(404).json({ error: 'Сотрудник не найден' });
  const { name, role, password, active } = req.body;
  if (name) u.name = String(name).slice(0, 60);
  if (role && STAFF_ROLES.includes(role) && u.role !== 'owner') u.role = role;
  if (typeof active === 'boolean' && u.role !== 'owner' && u.id !== req.user.id) u.active = active;
  if (password && String(password).length >= 4) u.password = hashPassword(password);
  res.json({ ok: true });
});

app.delete('/api/staff/:id', auth, requireRole('owner', 'admin'), (req, res) => {
  const i = db.users.findIndex((x) => x.id === Number(req.params.id));
  if (i === -1) return res.status(404).json({ error: 'Не найден' });
  if (db.users[i].role === 'client' || db.users[i].role === 'owner') return res.status(400).json({ error: 'Нельзя удалить' });
  if (db.users[i].id === req.user.id) return res.status(400).json({ error: 'Нельзя удалить себя' });
  db.users.splice(i, 1);
  res.json({ ok: true });
});

// ================= РАССЫЛКИ =================
app.post('/api/broadcasts', auth, (req, res) => {
  if (!['owner', 'admin'].includes(req.user.role)) return res.status(403).json({ error: 'Нет доступа' });
  const { segment, text } = req.body;
  const b = { id: db.id(), segment, text, createdAt: db.now() };
  db.broadcasts.push(b);
  // выбор сегмента
  let targets = db.users.filter((u) => u.role === 'client');
  if (segment === 'vip') targets = targets.filter((u) => (u.stats?.totalSpent || 0) >= 50000);
  if (segment === 'inactive') targets = targets.filter((u) => (u.stats?.lastVisit ? (Date.now() - new Date(u.stats.lastVisit)) > 30 * 864e5 : true));
  targets.forEach((u) => db.pushNotify({ userId: u.id, text }));
  res.json({ ...b, delivered: targets.length });
});
app.get('/api/broadcasts', auth, requireRole('owner', 'admin'), (req, res) => res.json(db.broadcasts.slice().reverse()));

// ================= СКЛАД =================
// Остатки, себестоимость и поставщики — коммерческая тайна: только владелец/админ.
app.get('/api/inventory', auth, requireRole('owner', 'admin'), (req, res) => res.json(db.ingredients));

// Изменение остатка. {qty} — установить точное значение (инвентаризация),
// {addQty} — прибавить (приход/закупка). Для владельца/админа.
app.patch('/api/inventory/:id', auth, (req, res) => {
  if (!['owner', 'admin'].includes(req.user.role)) return res.status(403).json({ error: 'Нет доступа' });
  const ing = db.ingredients.find((x) => x.id === Number(req.params.id));
  if (!ing) return res.status(404).json({ error: 'Нет ингредиента' });
  const { qty, addQty, min, supplier } = req.body;
  if (typeof addQty === 'number') ing.qty += addQty;
  if (typeof qty === 'number') ing.qty = qty;
  if (typeof min === 'number') ing.min = min;
  if (typeof supplier === 'string') ing.supplier = supplier;
  res.json(ing);
});

// Автоподсчёт: сколько порций каждого блюда можно приготовить из текущих остатков.
// portions = min по ингредиентам floor(остаток / расход_на_порцию). Для владельца/админа.
app.get('/api/inventory/production', auth, (req, res) => {
  if (!['owner', 'admin'].includes(req.user.role)) return res.status(403).json({ error: 'Нет доступа' });
  const byId = Object.fromEntries(db.ingredients.map((g) => [g.id, g]));
  const result = db.menu
    .filter((dish) => dish.recipe && Object.keys(dish.recipe).length)
    .map((dish) => {
      let portions = Infinity; let limiting = null;
      for (const [ingId, per] of Object.entries(dish.recipe)) {
        const g = byId[Number(ingId)];
        const canMake = g ? Math.floor(g.qty / per) : 0;
        if (canMake < portions) { portions = canMake; limiting = g?.name || '—'; }
      }
      return { id: dish.id, name: dish.name, group: dish.group, category: dish.category,
        portions: portions === Infinity ? 0 : Math.max(0, portions), limiting };
    })
    .sort((a, b) => a.portions - b.portions);
  res.json(result);
});

// ================= АНАЛИТИКА =================
app.get('/api/analytics', auth, (req, res) => {
  if (!['owner', 'admin'].includes(req.user.role)) return res.status(403).json({ error: 'Нет доступа' });
  const all = db.orders;
  const clients = db.users.filter((u) => u.role === 'client');
  const now = Date.now();
  const since = (days) => now - days * 86400000;                 // скользящее окно
  const within = (iso, days) => iso && new Date(iso).getTime() >= since(days);
  const sumIn = (days) => all.filter((o) => within(o.createdAt, days)).reduce((s, o) => s + o.total, 0);
  const cntIn = (arr, days) => arr.filter((o) => within(o.createdAt, days)).length;
  const revenue = all.reduce((s, o) => s + o.total, 0);
  const avgCheck = all.length ? Math.round(revenue / all.length) : 0;
  const byDish = {};
  all.forEach((o) => o.items.forEach((i) => { byDish[i.name] = (byDish[i.name] || 0) + i.qty; }));
  const topDishes = Object.entries(byDish).sort((a, b) => b[1] - a[1]).slice(0, 5);
  res.json({
    // Регистрации клиентов по скользящим окнам
    registrations: { total: clients.length, d1: cntIn(clients, 1), d7: cntIn(clients, 7), d30: cntIn(clients, 30) },
    // Заказы и выручка (реальные периоды)
    orders: { total: all.length, d1: cntIn(all, 1), d7: cntIn(all, 7), d30: cntIn(all, 30) },
    revenue: { total: revenue, d1: sumIn(1), d7: sumIn(7), d30: sumIn(30) },
    avgCheck,
    guests: clients.length,
    deliveries: all.filter((o) => o.type === 'delivery').length,
    reservations: db.reservations.length,
    topDishes,
    tableLoad: Math.round((db.tables.filter((t) => t.status !== 'free').length / db.tables.length) * 100),
    returningClients: clients.filter((u) => (u.stats?.ordersCount || 0) > 1).length,
  });
});

// Живой монитор для владельца (браузерная панель, поллинг): регистрации + входящие заказы.
app.get('/api/dashboard', auth, requireRole('owner', 'admin'), (req, res) => {
  const all = db.orders;
  const clients = db.users.filter((u) => u.role === 'client');
  const now = Date.now();
  const within = (iso, days) => iso && new Date(iso).getTime() >= now - days * 86400000;
  const ACTIVE = ['new', 'accepted', 'cooking', 'ready', 'delivering'];
  const active = all.filter((o) => ACTIVE.includes(o.status)).slice().reverse().map((o) => {
    const c = db.users.find((u) => u.id === o.userId);
    return {
      id: o.id, type: o.type, status: o.status, total: o.total, createdAt: o.createdAt,
      items: o.items.map((i) => `${i.name} ×${i.qty}`).join(', '),
      clientName: c?.name || 'Гость', tableNumber: o.tableNumber || null,
    };
  });
  res.json({
    registrations: { total: clients.length, today: clients.filter((u) => within(u.createdAt, 1)).length },
    ordersToday: all.filter((o) => within(o.createdAt, 1)).length,
    revenueToday: all.filter((o) => within(o.createdAt, 1)).reduce((s, o) => s + o.total, 0),
    ordersTotal: all.length,
    activeCount: active.length,
    active,
    ts: now,
  });
});

// Сброс операционных данных для чистого старта (владелец/админ, требует подтверждения).
// Обнуляет заказы, брони, статистику клиентов, статусы столов, уведомления.
// Пользователей (регистрации), меню, склад, события — НЕ трогает.
app.post('/api/admin/reset-operations', auth, requireRole('owner', 'admin'), (req, res) => {
  if (req.body.confirm !== 'RESET') return res.status(400).json({ error: 'Требуется подтверждение { confirm: "RESET" }' });
  const cleared = { orders: db.orders.length, reservations: db.reservations.length, notifications: db.notifications.length };
  db.orders.length = 0;
  db.reservations.length = 0;
  db.calls.length = 0;
  db.notifications.length = 0;
  db.users.forEach((u) => { if (u.role === 'client' && u.stats) { u.stats.totalSpent = 0; u.stats.ordersCount = 0; u.stats.visits = 0; u.stats.lastVisit = null; } });
  db.tables.forEach((t) => { t.status = 'free'; });
  console.log('[reset-operations] by', req.user.phone, '·', JSON.stringify(cleared));
  res.json({ ok: true, cleared });
});

// ================= УВЕДОМЛЕНИЯ (polling) =================
app.get('/api/notifications', auth, (req, res) => {
  const mine = db.notifications.filter((n) => (n.userId && n.userId === req.user.id) || (n.role && n.role === req.user.role));
  res.json(mine.slice().reverse());
});
app.patch('/api/notifications/read', auth, (req, res) => {
  db.notifications.forEach((n) => { if ((n.userId === req.user.id) || (n.role === req.user.role)) n.read = true; });
  res.json({ ok: true });
});

// ================= PUSH (Web Push) =================
app.post('/api/push/subscribe', auth, (req, res) => {
  if (!req.body?.subscription) return res.status(400).json({ error: 'Нет подписки' });
  push.saveSubscription(req.user.id, req.body.subscription);
  res.json({ ok: true });
});

// ================= КАРТЫ / ДОСТАВКА =================
app.post('/api/delivery/check', auth, rateLimit({ max: 30, windowMs: 60_000 }), async (req, res) => {
  const { address, lat, lng } = req.body;
  try { res.json(await maps.checkDelivery({ address, lat, lng })); }
  catch { res.status(400).json({ error: 'Не удалось проверить адрес' }); }
});

// ================= ПУБЛИЧНЫЙ КОНФИГ ДЛЯ ФРОНТЕНДА =================
app.get('/api/config', (req, res) => res.json({
  smsEnabled: sms.smsEnabled,
  otpRequired: REQUIRE_OTP,
  pushEnabled: push.pushEnabled,
  vapidPublicKey: push.vapidPublicKey,
  mapsEnabled: maps.mapsEnabled,
  mapsBrowserKey: maps.mapsBrowserKey,
}));

app.get('/api/health', (req, res) => res.json({ ok: true, service: 'GROT API' }));

// Неизвестные /api — 404 JSON (а не HTML фронтенда)
app.use('/api', (req, res) => res.status(404).json({ error: 'Не найдено' }));

// Глобальный обработчик ошибок — без утечки стека наружу
app.use((err, req, res, next) => {
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Слишком большой запрос' });
  if (err) { console.error('Ошибка:', err.message); return res.status(400).json({ error: 'Некорректный запрос' }); }
  next();
});

// ================= ПРОДАКШЕН: раздача собранного фронтенда =================
// При NODE_ENV=production backend отдаёт статику фронта (single-origin),
// поэтому ссылка одна и тот же домен и для UI, и для API.
if (process.env.NODE_ENV === 'production') {
  const dist = path.join(__dirname, '..', 'frontend', 'dist');
  app.use(express.static(dist));
  // Лендинг установки (для QR на флаере) — короткий адрес /install
  app.get('/install', (req, res) => res.sendFile(path.join(dist, 'install.html')));
  app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.listen(PORT, () => console.log(`🔥 GROT API на http://localhost:${PORT}`));

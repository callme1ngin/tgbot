// src/payments.js — оплата подписки через Crypto Pay (Crypto Bot).
//
// Счёт создаётся методом createInvoice, об оплате узнаём опросом getInvoices: вебхук требует
// публичный HTTPS-адрес, а бот живёт на исходящих запросах, порт наружу не проброшен.
//
// Деньги ходят через приложение в @CryptoBot (или @CryptoTestnetBot). Токен — из настроек
// приложения, кладётся в CRYPTO_PAY_TOKEN. Сеть переключается CRYPTO_PAY_NETWORK.
const fs = require('fs').promises;
const path = require('path');

// Сеть берётся строго из CRYPTO_PAY_NETWORK. По умолчанию — testnet: если переменную забыли на
// боевом сервере, счёт уедет в @CryptoTestnetBot и никто не заплатит настоящих денег. Поэтому в
// тестнете экран покупки об этом предупреждает, а в лог при старте пишется сеть и имя приложения.
const NETWORK = String(process.env.CRYPTO_PAY_NETWORK || 'testnet').toLowerCase() === 'mainnet'
  ? 'mainnet'
  : 'testnet';
const API_BASE = NETWORK === 'mainnet' ? 'https://pay.crypt.bot/api' : 'https://testnet-pay.crypt.bot/api';
const POLL_MS = Number(process.env.CRYPTO_PAY_POLL_MS || 15000);
const REQUEST_TIMEOUT_MS = Number(process.env.CRYPTO_PAY_TIMEOUT_MS || 15000);
const DATA_DIR = process.env.PAYMENTS_DATA_DIR || path.join(__dirname, '..', 'data');
const DATA_FILE = path.join(DATA_DIR, 'payments.json');

// Счёт живёт 10 минут: столько времени его можно оплатить, и ровно столько он висит в списке
// ожидающих. Дальше Crypto Pay помечает его истёкшим, а мы это отражаем у себя.
const INVOICE_TTL_SECONDS = Number(process.env.CRYPTO_PAY_INVOICE_TTL || 600);

// Истёкшие и неоплаченные записи храним ещё несколько дней — видно, что человек пробовал и бросил, —
// а потом убираем совсем, чтобы файл не пух от тестов.
const KEEP_EXPIRED_SECONDS = Number(process.env.CRYPTO_PAY_KEEP_EXPIRED_DAYS || 3) * 86400;

// Единственный тариф: роль воркера на 30 дней за 5 долларов. Цена в фиате — платить можно любой
// криптой, Crypto Pay посчитает по курсу.
const TARIFFS = {
  worker30: {
    role: 'worker',
    days: 30,
    amount: '5',
    fiat: 'USD',
    title: 'Воркер · 30 дней',
    description: 'Доступ к отрисовкам на 30 дней'
  }
};

let db = { invoices: {} };
let writeChain = Promise.resolve();
let timer = null;
let busy = false;
let lastPollAt = 0;
let lastError = '';
let lastGranted = 0;

function token() {
  return String(process.env.CRYPTO_PAY_TOKEN || '').trim();
}

function now() {
  return Math.floor(Date.now() / 1000);
}

function emptyDb() {
  return { invoices: {} };
}

function tariffOf(key) {
  return TARIFFS[String(key || '')] || null;
}

function listTariffs() {
  return Object.entries(TARIFFS).map(([key, value]) => ({ key, ...value }));
}

// Уборка файла: неоплаченный счёт через TTL становится истёкшим, а старые истёкшие записи удаляются.
// Вызывается при загрузке и каждом опросе — отдельного таймера не нужно.
async function pruneExpired() {
  const cutoff = now();
  let changed = false;

  for (const [invoiceId, entry] of Object.entries(db.invoices)) {
    if (entry.credited) {
      continue;
    }

    const created = Number(entry.createdAt || 0);

    if (!created) {
      continue;
    }

    // Счёт, который Crypto Pay уже не примет, у нас тоже не должен числиться ожидающим.
    const expiresAt = created + INVOICE_TTL_SECONDS;

    if (entry.status === 'active' && expiresAt <= cutoff) {
      entry.status = 'expired';
      changed = true;
    }

    if (entry.status === 'expired' && expiresAt + KEEP_EXPIRED_SECONDS <= cutoff) {
      delete db.invoices[invoiceId];
      changed = true;
    }
  }

  if (changed) {
    await save();
  }

  return changed;
}

async function load() {
  try {
    const raw = await fs.readFile(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);

    db = {
      invoices: parsed && typeof parsed.invoices === 'object' && parsed.invoices ? parsed.invoices : {}
    };
  } catch (error) {
    if (error.code !== 'ENOENT') {
      // Битый файл откладываем рядом: молча потерять оплаченные счета хуже, чем завести новый.
      await fs.mkdir(DATA_DIR, { recursive: true }).catch(() => {});
      await fs.rename(DATA_FILE, `${DATA_FILE}.broken-${Date.now()}`).catch(() => {});
      console.warn(`payments: state file unreadable (${error.message}), started empty`);
    }

    db = emptyDb();
  }

  // Старые неоплаченные счета помечаем истёкшими сразу при старте, а не после первого опроса.
  await pruneExpired();

  return db;
}

function save() {
  const snapshot = JSON.stringify(db, null, 2);

  writeChain = writeChain
    .catch(() => {})
    .then(async () => {
      await fs.mkdir(DATA_DIR, { recursive: true });
      const tmp = `${DATA_FILE}.tmp`;
      await fs.writeFile(tmp, snapshot, 'utf8');
      await fs.rename(tmp, DATA_FILE);
    })
    .catch((error) => {
      console.warn(`payments: save failed (${error.message})`);
    });

  return writeChain;
}

// Один вызов API. Ошибка разбирается в понятный текст: Crypto Pay отвечает { ok: false, error }.
async function api(method, params = {}) {
  if (!token()) {
    throw new Error('CRYPTO_PAY_TOKEN is not set');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${API_BASE}/${method}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Crypto-Pay-API-Token': token()
      },
      body: JSON.stringify(params),
      signal: controller.signal
    });

    const text = await response.text();
    let payload = null;

    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error(`${method}: ответ не JSON (HTTP ${response.status})`);
    }

    if (!payload || payload.ok !== true) {
      throw new Error(`${method}: ${payload?.error?.name || 'error'} ${payload?.error?.code || response.status}`);
    }

    return payload.result;
  } finally {
    clearTimeout(timeout);
  }
}

// Счёт под тариф. payload несёт, кому и что продали — по нему сверяем оплату с нашей записью.
async function createInvoice(userId, tariffKey) {
  const tariff = tariffOf(tariffKey);

  if (!tariff) {
    return { ok: false, reason: 'tariff' };
  }

  const id = String(userId);
  const payload = `cp:${id}:${tariffKey}`;

  let invoice;

  try {
    invoice = await api('createInvoice', {
      currency_type: 'fiat',
      fiat: tariff.fiat,
      amount: tariff.amount,
      description: tariff.description,
      payload,
      expires_in: INVOICE_TTL_SECONDS,
      swap_to: 'USDT'
    });
  } catch (error) {
    console.warn(`payments: createInvoice failed (${error.message})`);
    return { ok: false, reason: 'api', error: error.message };
  }

  const invoiceId = String(invoice.invoice_id);

  db.invoices[invoiceId] = {
    userId: id,
    tariff: tariffKey,
    amount: String(invoice.amount || tariff.amount),
    fiat: String(invoice.fiat || tariff.fiat),
    status: String(invoice.status || 'active'),
    createdAt: now(),
    credited: false
  };

  await save();

  return {
    ok: true,
    invoiceId,
    url: invoice.bot_invoice_url || invoice.mini_app_invoice_url || invoice.web_app_invoice_url || '',
    amount: tariff.amount,
    fiat: tariff.fiat,
    title: tariff.title,
    expiresAt: now() + INVOICE_TTL_SECONDS
  };
}

// Один проход: спрашиваем оплаченные счета и отмечаем те, что наши и ещё не выданы.
//
// Замок важнее, чем кажется: «Я оплатил» и плановый опрос могут прийти одновременно, оба увидят
// credited=false и оба продлят подписку. Второй вызов в это время просто ничего не делает.
async function pollOnce() {
  if (!token() || busy) {
    return [];
  }

  busy = true;

  try {
    return await collectPaid();
  } finally {
    busy = false;
  }
}

async function collectPaid() {
  await pruneExpired();

  const result = await api('getInvoices', { status: 'paid', count: 100 });
  const invoices = Array.isArray(result?.items) ? result.items : [];
  const granted = [];

  for (const invoice of invoices) {
    const invoiceId = String(invoice.invoice_id || '');
    let entry = db.invoices[invoiceId];

    // Записи нет — файл состояния потеряли или подменили. Счёт всё равно наш: getInvoices отдаёт
    // только счета этого приложения, а payload мы кладём сами. Восстанавливаем запись по нему, иначе
    // человек заплатил бы и не получил ничего.
    if (!entry) {
      const parsed = /^cp:(\d+):([a-z0-9]+)$/i.exec(String(invoice.payload || ''));

      if (!parsed || !tariffOf(parsed[2])) {
        continue;
      }

      console.warn(`payments: счёт ${invoiceId} не найден в файле, восстанавливаю по payload`);

      entry = {
        userId: parsed[1],
        tariff: parsed[2],
        amount: String(invoice.amount || ''),
        fiat: String(invoice.fiat || ''),
        status: 'paid',
        createdAt: now(),
        credited: false,
        recovered: true
      };

      db.invoices[invoiceId] = entry;
    }

    // Уже выдан — пропускаем: повторный опрос не должен продлевать подписку второй раз.
    if (entry.credited) {
      continue;
    }

    const tariff = tariffOf(entry.tariff);

    if (!tariff) {
      console.warn(`payments: invoice ${invoiceId} has unknown tariff ${entry.tariff}`);
      continue;
    }

    entry.credited = true;
    entry.status = 'paid';
    entry.paidAt = now();
    entry.paidAsset = String(invoice.paid_asset || invoice.asset || '');
    entry.paidAmount = String(invoice.paid_amount || invoice.amount || '');

    granted.push({
      invoiceId,
      userId: entry.userId,
      tariff: entry.tariff,
      role: tariff.role,
      days: tariff.days,
      title: tariff.title,
      paidAsset: entry.paidAsset,
      paidAmount: entry.paidAmount
    });
  }

  if (granted.length > 0) {
    await save();
  }

  return granted;
}

// Пользователь ждёт оплату прямо сейчас: опрашиваем без ожидания цикла.
async function checkNow(userId) {
  const id = String(userId);
  const granted = await pollOnce().catch((error) => {
    console.warn(`payments: check failed (${error.message})`);
    return [];
  });

  return granted.filter((item) => item.userId === id);
}

// Список оплаченных и ожидающих счетов. Отдаём страницами: у активного бота счёт на балансе копится
// быстро, а листать в чате больше экрана неудобно.
function listPayments(page = 1, perPage = 8) {
  const all = Object.entries(db.invoices)
    .map(([invoiceId, entry]) => ({
      invoiceId,
      userId: String(entry.userId || ''),
      tariff: String(entry.tariff || ''),
      amount: String(entry.amount || ''),
      fiat: String(entry.fiat || ''),
      status: String(entry.status || ''),
      credited: Boolean(entry.credited),
      createdAt: Number(entry.createdAt || 0),
      paidAt: Number(entry.paidAt || 0),
      paidAsset: String(entry.paidAsset || ''),
      paidAmount: String(entry.paidAmount || ''),
      recovered: Boolean(entry.recovered)
    }))
    .sort((a, b) => {
      // Сверху — те, что ждут оплаты: по ним вопросы «где деньги», и они живут час.
      if (a.credited !== b.credited) {
        return a.credited ? 1 : -1;
      }

      return (b.paidAt || b.createdAt) - (a.paidAt || a.createdAt);
    });

  const pageSize = Math.max(1, Number(perPage));
  const pages = Math.max(1, Math.ceil(all.length / pageSize));
  const current = Math.min(Math.max(1, Math.floor(Number(page) || 1)), pages);
  const from = (current - 1) * pageSize;

  return { items: all.slice(from, from + pageSize), total: all.length, page: current, pages };
}

// Сводка для шапки списка: сколько счетов, сколько оплачено и на какую сумму в USD.
function summary() {
  const all = Object.values(db.invoices);
  const paid = all.filter((entry) => entry.credited);
  const pending = all.filter((entry) => !entry.credited && entry.status === 'active');
  const expired = all.filter((entry) => !entry.credited && entry.status !== 'active');
  const usd = paid.reduce((sum, entry) => {
    const amount = Number(entry.amount || 0);
    const fiat = String(entry.fiat || '').toUpperCase();

    // Складываем только долларовые счета: рубли и юани в одну сумму не свести без курса.
    return sum + (fiat === 'USD' ? amount : 0);
  }, 0);

  return {
    total: all.length,
    paid: paid.length,
    pending: pending.length,
    expired: expired.length,
    paidUsd: Math.round(usd * 100) / 100
  };
}

function start(onPaid) {
  if (!token()) {
    console.warn('payments: CRYPTO_PAY_TOKEN is not set, payments are off');
    return false;
  }

  if (timer) {
    return true;
  }

  const tick = async () => {
    if (busy) {
      return;
    }

    try {
      const granted = await pollOnce();

      lastPollAt = now();
      lastError = '';
      lastGranted = granted.length;

      if (granted.length > 0 && typeof onPaid === 'function') {
        await onPaid(granted);
      }
    } catch (error) {
      lastError = String(error?.message || error);
      console.warn(`payments: poll failed (${lastError})`);
    }
  };

  timer = setInterval(tick, POLL_MS);
  console.log(`payments: ${NETWORK}, опрос каждые ${POLL_MS} ms, тарифов ${Object.keys(TARIFFS).length}`);

  if (NETWORK === 'testnet') {
    console.warn('payments: ТЕСТОВАЯ СЕТЬ — счета уходят в @CryptoTestnetBot, деньги ненастоящие. Для боевых: CRYPTO_PAY_NETWORK=mainnet');
  }

  // Проверяем, что токен действительно от этой сети: токен тестнета на mainnet отбивается, и лучше
  // узнать об этом в логе при старте, чем из «платёжная система не ответила» у покупателя.
  api('getMe')
    .then((me) => {
      const name = me?.name || me?.app_id || 'приложение';
      console.log(`payments: токен принят — ${name} (${NETWORK})`);
    })
    .catch((error) => {
      console.warn(`payments: токен не подошёл к сети ${NETWORK} (${error.message}) — проверь CRYPTO_PAY_TOKEN и CRYPTO_PAY_NETWORK`);
    });

  tick();

  return true;
}

function status() {
  const invoices = Object.values(db.invoices);

  return {
    network: NETWORK,
    enabled: Boolean(token()),
    invoices: invoices.length,
    credited: invoices.filter((item) => item.credited).length,
    intervalMs: POLL_MS,
    lastPollAt,
    lastGranted,
    lastError
  };
}

function stop() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

module.exports = {
  NETWORK,
  POLL_MS,
  INVOICE_TTL: INVOICE_TTL_SECONDS,
  TARIFFS,
  load,
  save,
  pruneExpired,
  listTariffs,
  listPayments,
  summary,
  tariffOf,
  createInvoice,
  pollOnce,
  checkNow,
  status,
  start,
  stop
};

// Проверка загрузки: бот должен импортироваться, не падая на инициализации модуля.
//
// node --check ловит только синтаксис. Ошибка вида «const A = `${B}``, где B объявлена ниже» —
// валидный синтаксис и падение в рантайме (temporal dead zone). Такое видно лишь при импорте,
// поэтому здесь бот запускается с SKIP_MAIN=1: обработчики регистрируются, сеть не поднимается.
const { spawnSync } = require('child_process');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const failures = [];

function check(label, run) {
  const result = run();

  if (result.ok) {
    console.log(`ok   ${label}`);
    return;
  }

  failures.push(label);
  console.log(`FAIL ${label}`);
  console.log(String(result.detail || '').trim().slice(0, 2000));
}

check('src/bot.js импортируется', () => {
  const result = spawnSync(process.execPath, [path.join(ROOT, 'src', 'bot.js')], {
    cwd: ROOT,
    timeout: 60000,
    encoding: 'utf8',
    env: {
      ...process.env,
      SKIP_MAIN: '1',
      BOT_TOKEN: '1:smoke',
      CRYPTO_PAY_TOKEN: '',
      NODE_ENV: 'test'
    }
  });

  return { ok: result.status === 0, detail: `${result.stdout || ''}${result.stderr || ''}` };
});

check('src/payments.js: тарифы на месте', () => {
  const payments = require(path.join(ROOT, 'src', 'payments.js'));
  const tariffs = payments.listTariffs();

  if (!Array.isArray(tariffs) || tariffs.length === 0) {
    return { ok: false, detail: 'listTariffs() пуст' };
  }

  const broken = tariffs.filter((item) => !item.role || !item.days || !item.amount || !item.fiat);

  return { ok: broken.length === 0, detail: JSON.stringify(broken) };
});

check('src/payments.js: список платежей и сводка', () => {
  const payments = require(path.join(ROOT, 'src', 'payments.js'));
  const list = payments.listPayments(1);
  const stat = payments.summary();

  const ok = Array.isArray(list.items) && typeof list.pages === 'number' && typeof stat.paidUsd === 'number';

  return { ok, detail: JSON.stringify({ list, stat }) };
});

check('src/access.js: extendRole на месте', () => {
  const access = require(path.join(ROOT, 'src', 'access.js'));

  return { ok: typeof access.extendRole === 'function', detail: 'extendRole отсутствует' };
});

if (failures.length > 0) {
  console.error(`\n${failures.length} проверок провалено`);
  process.exit(1);
}

console.log('\nвсе проверки пройдены');

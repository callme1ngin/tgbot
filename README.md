# Отрисовка — Telegram-бот

Собирает скриншоты страниц (Steam-профиль, CS2, D2, ошибки браузера) и отдаёт их картинкой в чат.
Меню живёт в одном сообщении, роли и подписка — в `src/access.js`, трекер — в `src/tracker.js`.

**Новичку и будущему себе: `docs/OVERVIEW.md`** — карта бота: модули, гейты, состояния, четыре
пути рендера, шрифты, данные, грабли.

```bash
npm ci
BOT_TOKEN=... npm start        # локально; в проде — docker compose up -d --build
```

Проверки перед коммитом:

```bash
npm run check                  # синтаксис всех модулей
node uitest/audit.js           # каждый callback имеет обработчик
node uitest/smoke.js           # офлайн-прогон экранов
```

Выкатка: `git push origin dev`, затем на сервере `cd /root/tgbot && bash deploy/update.sh`.

Документы: `docs/OVERVIEW.md`, `docs/UX.md`, `docs/UI-BUTTONS.md`, `docs/ACCESS.md`,
`docs/TRACKER.md`, `docs/CAPTCHA.md` и по одному на каждый шаблон.

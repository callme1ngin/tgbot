# Отрисовка — карта бота

Один файл, чтобы вернуться к боту через месяц и не собирать контекст заново. Детали по фичам —
в соседних документах `docs/`; здесь архитектура, конвейер, данные и грабли.

## 1. Что это

Telegram-бот оператора: собирает скриншоты страниц (Steam-профиль, CS2, D2, ошибки браузера) и
отдаёт их картинкой в чат. Меню на одном сообщении, экраны редактируются на месте, результат —
новое сообщение.

Стек: Node 20+, Telegraf 4, Playwright 1.60 (Chromium в контейнере), node-html-parser, qrcode.
Точка входа — `src/bot.js`, `npm start`.

```
Telegram → Telegraf → middleware (капча → доступ) → обработчики → рендер → фото в чат
                                        ↓
                            Playwright: шаблон → скриншот → буфер
```

## 2. Карта `src/`

| файл | строк | что делает |
|---|---|---|
| `bot.js` | 4111 | всё: состояния, клавиатуры, обработчики, рендер-конвейер, health-сервер |
| `tracker.js` | 361 | подписки на Steam-профили, статусы, уведомления, комментарий |
| `access.js` | 274 | роли, срок подписки, промокоды (файл `data/access.json`) |
| `captcha.js` | 199 | пример на входе, попытки, пауза (файл `data/captcha-state.json`) |
| `browser-pool.js` | 151 | пул контекстов Playwright, страницы напрокат |
| `ui.js` | 96 | иконки и цвета кнопок из `data/ui.json` |
| `config.js` | 51 | имена шаблонов, селекторы, плейсхолдеры |
| `screenshot-cache.js` | 45 | кеш скриншотов в памяти (TTL 1 ч) |
| `request-queue.js` | 41 | очередь тяжёлых задач, ограничение параллельности |

## 3. Гейты

Два `bot.use` подряд, до всех обработчиков:

1. **Капча.** Не решён пример — любой callback получает карточку капчи; во время паузы — только
   всплывающее окно. `CAPTCHA_BYPASS_IDS` пускает без неё (стенд, владелец).
2. **Доступ.** Публичны только `root_menu`, `access_profile`, `access_buy` и `captcha_*`.
   Остальное требует роль ≥ воркера; `admin_*` — только админ; `cs2_vac` — «Чаттер» и выше.
   Отказ — всплывающее окно, экран не меняется.

Команды `/tracker` и `/emoji` проверяют доступ сами (это не callback).

## 4. Состояния

Живут в `userState` (Map по `ctx.from.id`), поле `state.status`. Полный список — 40 значений,
группами:

```
choosing_*        выбор раздела/варианта/шаблона/режима
waiting_*         ждём от оператора ссылку, код, текст бана или комментарий
processing_*      задача в работе (в чате висит прогресс-сообщение)
tracker_*         меню, список, подтверждение, ожидание подписи
admin_*           мастер промокода и выдачи роли
access_waiting_*  ответы админки: код промокода, Telegram ID
```

Правило: пока `status` ждёт ввода, клавиатура — только «✖️ Отмена»; вход в раздел обнуляет
`state.template`, чтобы «Ещё раз» не утащило в старый шаблон.

## 5. Рендер: четыре пути

Все проходят через `requestQueue` и `browserPool`, кеш общий — `screenshot-cache` (ключ: url +
шаблон + версия + опции, TTL 1 ч, `CACHE_SIZE`).

| путь | когда | как |
|---|---|---|
| **плейсхолдеры** | friend page, QR, Steam China | шаблон + `injectDataIntoTemplate` (данные с `loadFriendPageData`) |
| **готовый HTML** | add-error профиль/френдлинк | страница кита + вставка модалки, шапка — `iframe srcdoc` с обрезкой 104 px |
| **canvas** | CS2 (3 экрана), ошибка браузера (2) | шаблон рисует сам, вход `window.renderProfile / renderCS2 / setCS2 / renderBrowserError`; вьюпорт берётся с канваса |
| **кадр/фото** | телефон (875×1798 `#frame`), add-error phone (851×1849), D2 (SVG `#friend-id`) | элемент-скриншот конкретного узла |

Кеш **в памяти**: после редеплоя пуст, поэтому при любой визуальной правке поднимается
`SCREENSHOT_CACHE_VERSION` — иначе старые картинки живут до часа.

Страница друга в режиме ПК отдаёт **два кадра одним сообщением**: обрезанный 1280×720 и страницу
целиком без нижних 10%. То же у **Steam China** — это та же страница с карточкой. Оба снимаются в
одном проходе, альбом собирает `sendResult` по `fullImageBuffer`. Подробности и лимиты —
`docs/FRIENDPAGE.md`.

## 6. Шаблоны и шрифты

`templates/`, 12 файлов. Тяжёлые (2–3 МБ) — CS2/D2/телефон: фон вшит base64.

```
friendpage.bundle.html / friendpage-mobile.bundle.html
steam_community_qr.html / steam_notice.html / steam_friend_invite_phone.html
cs2_wrong_code / cs2_not_found / cs2_ban
dota_not_found / dota_not_friends
browser_error_chrome / browser_error_edge
```

Шрифты — отдельная история, потому что в контейнере их нет:

- **CS2** — Stratum2 Bold, `assets/cs2_font.ttf`, бот отдаёт шаблону как data URL под тремя именами ключей.
- **Ошибка браузера** — Segoe UI (`assets/segoe-ui.ttf` + `-bold.ttf`) тем же способом; если файлов нет,
  берётся Selawik (`assets/selawik*.ttf`, OFL, метрически совместим). Пути переопределяются
  `BROWSER_ERROR_FONT_PATH` / `..._BOLD_PATH`.
- Тексты в браузерных шаблонах сверены попиксельно с исходными скриншотами: вкладка, адресная строка,
  строка «Check if there is a typo in …». Иконка вкладки — `assets/browser-steam-icon.png` (16×16, вшита).

## 7. Экраны

```
🎭 Отрисовки                     🎮 Коды                  📡 Трекер
  🎭 Steam                         🎯 CS2 Code             ➕ добавить
    📨 Страница друга                Fake Code / Not Found   📋 мои профили
      🖥 ПК / 📱 Телефон             Ban → 30 Mins…7 Days    🔔 уведомления
    🔗 Свой френдлинк                🛡 VAC (чаттер+)        карточка профиля:
    📷 QR-страница                 ⚔️ D2 Code                  🔄 ✏️ 🗑
    🚨 Steam Fake Alert              Fake Code (картинка)
    🫂 Ошибка добавления             Fake Code TEST (ник, аватар, звание)
      🖥 Профиль / 🔗 Френдлинк      Not Found
      / 📱 Телефон                  Not Friends
    ⚠️ Ошибка браузера
      🌐 Chrome / 🌐 Edge
    🇨🇳 Steam China
👤 Профиль (аккаунт) — серая, внизу: роль, срок, покупка, админка
```

Ключи кнопок и их вид — `docs/UI-BUTTONS.md`. Каждый callback обязан иметь обработчик: это
проверяет `audit` (см. §10).

### Ошибка браузера: «Добавить .com»

Результат Chrome и Edge несёт в клавиатуре строку `🌐 Добавить .com` (`browser_error_com`). По ней бот
перерисовывает **ту же ссылку** тем же шаблоном, но в теле ошибки стоит предлагаемый адрес:
`Check if there is a typo in s.team.com.` вместо `… in s.team.` Строка адреса при этом не меняется —
там остаётся то, что прислал оператор.

- ссылка живёт в `state.lastBrowserErrorUrl`, ставится при каждом рендере ошибки браузера;
- в шаблон уходит `bodyHost`; без него шаблон считает хост сам, как раньше;
- кеш различает два варианта ключом `com: yes|no`;
- на картинке с `.com` кнопки больше нет — предлагать уже показанное незачем.

### Свой френдлинк

Кнопка в «Отрисовках», голубая (`primary`) с иконкой ссылки — тот же `custom_emoji_id`, что у
«Френдлинка» в «Ошибке добавления»; выглядит она из `data/ui.json` по `own_friendlink`, код её не
красит. Спрашивает только ссылку на фейк. Страница берётся по ней же — баннер
приглашения на ней уже есть свой (`#invite_banner` / `.priglasitelny_banner`), второй не добавляется.
Ни затемнения, ни модалки.

Две правки поверх страницы:

| что | зачем |
|---|---|
| шапка в iframe от той же страницы + `#global_header{display:none}` | у сгенерированной страницы в `#global_actions` рядом с аккаунтом остаются `sign in / language` от исходного макета, и шапка выглядит незалогиненной |
| стиль кнопок баннера | без темы Steam переменная `--btn-background` не задана, и кнопки вырождаются в простые ссылки; `OWN_FRIENDLINK_STYLE` даёт тёмную плашку с рамкой. Размеры, шрифт и строчные отступы не трогаются — свои `padding`/`line-height`/`font-size` сжимали кнопки до 24 px против 32 px страничных |
| ряд кнопок профиля | `.profile_header_actions` переписывается в одну кнопку `Edit Profile`: у себя в профиле нет ни «Add Friend», ни награды, ни предметов, ни меню (`applyOwnProfileActions`) |

Текст баннера бот переписывает на месте (`applyOwnBannerText`): заголовок «Invitation to connect», строка
«You followed a valid friend invite for your own account…» и кнопки «Revoke this token» / «View my friend
invites». Контейнер и цвета остаются страничные.

Снимок — пара кадров, как у «Страницы друга»: обрезанный 1280×720 и страница целиком без нижних 10%
(`fullPage: true`, второй кадр через CDP-клип). Оба уходят одним альбомом, кэшируются вместе. Шапка
строится тем же `buildAddErrorHeader()`, что и в «Ошибке добавления».



Затемнение наше, окно — родное из стилей страницы кита. Своего окна не рисуем: правка одна — текст
внутри готовой модалки.

```
.ae_dim   fixed, inset:0, z-index 999, rgba(0,0,0,.74)   ← затемнение поверх страницы и шапки
.newmodal fixed, z-index 1000, по центру                 ← родное окно Steam
```

В окне поменян только текст тела: вместо `Couldn't send invitation. Please, try again later.` стоит
`Error adding Friend. Communication between you and this user has been blocked.` Заголовок остался
прежним — `Add Friend - <ник>`; ✕ и кнопка OK тоже родные.

Вкладка. Шапка в iframe — это верхние 104 px страницы друга, где активна вкладка ника (это профиль).
В окне ошибки добавления открыт Community, поэтому в `buildAddErrorHeader` класс `supernav_active`
снимается с `.menuitem.username` и вешается на ссылку `steamcommunity.com`, пока шапка ещё строка —
внутри `srcdoc` по разметке уже не пройтись.

Затемнение одинаково для обоих режимов; баннер приглашения во френдлинке остаётся на странице и просто
уходит под затемнение. Окно по-прежнему смещается вниз на `INVITE_BANNER_MODAL_OFFSET_PX` (114 px),
когда баннер есть, — как и раньше.

Сбоку окна не должно быть светлой полосы. Её даёт либо скроллбар тела окна (`.newmodal_content`
объявлен с `overflow:auto` и `max-height:803px`), либо рамка самого `<dialog>`, либо тень со сдвигом —
именно она рисует светлую линию по правому и нижнему краю. Поэтому у окна и всех его детей разом
выключены `border`, `box-shadow` и `outline`, само окно обрезано `clip-path: inset(0)`, а скроллбары
убраны и через `::-webkit-scrollbar`, и через `scrollbar-width`.

Если полоса всё же видна, включи `ADD_ERROR_DEBUG=1` и сделай экран ещё раз: в stdout уйдут две
строки. `add-error modal:` печатает ширину окна, рамку, `overflow`, размеры тела и `elementFromPoint`
по обе стороны от правого края. `add-error strip:` — профиль по 48 колонкам (24 внутрь, 24 наружу) с
яркостью каждой. Без флага ни скриншота, ни строк в логе не делается.

Светлая полоса по правому и нижнему краю окна — не рамка и не скроллбар, а **ореол от пережатия
фото**: граница панели и фона идёт ступенькой `46 → 7` за пиксель, и Telegram, пережимая фото,
обводит такой перепад светлым. Лечится мягким тёмным свечением вокруг окна
(`box-shadow: 0 0 26px 12px rgba(0,0,0,.78)`): на тёмном фоне его не видно, а перепад растягивается.

## 8. Данные на диске

| файл | в git | что внутри |
|---|---|---|
| `data/ui.json` | **да** | иконки и цвета кнопок; правится на сервере без рестарта |
| `data/tracker.json` | нет | подписки, статусы, комментарии |
| `data/access.json` | нет | роли, сроки, промокоды |
| `data/captcha-state.json` | нет | проверенные и паузы |
| `.cache/*` | нет | file_id фото-заставок |

`data/ui.json` — единственный data-файл в индексе: правка на сервере делает дерево грязным и ломает
`deploy/update.sh`. Разделение на `ui.json` + `ui.default.json` так и не сделано.

## 9. Переменные

```
ядро       BOT_TOKEN, PORT / HEALTH_PORT
браузер    BROWSER_CONTEXTS, PAGES_PER_CONTEXT, MAX_CONCURRENT_REQUESTS,
           SCREENSHOT_WIDTH/HEIGHT, FRIEND_SCREENSHOT_WIDTH/HEIGHT, CHROMIUM_PATH
сеть       HTTP_TIMEOUT_MS, MAX_REDIRECTS, FETCH_RETRIES, FETCH_RETRY_DELAY_MS,
           IMAGE_LOAD_TIMEOUT_MS, IMAGE_RETRY_COUNT
кеш        CACHE_SIZE, CACHE_TTL_MS
трекер     STEAM_WEB_API_KEY, TRACKER_POLL_MS, TRACKER_MAX_PER_USER, TRACKER_MAX_TOTAL,
           TRACKER_COMMENT_LIMIT, TRACKER_DATA_DIR
капча      CAPTCHA_MAX_WRONG, CAPTCHA_COOLDOWN_MS, CAPTCHA_BYPASS_IDS, CAPTCHA_FILE
доступ     ADMIN_IDS, ACCESS_DATA_DIR, PROMO_MAX_USES, PROMO_CODE_MAX
шрифты     CS2_FONT_PATH, BROWSER_ERROR_FONT_PATH, BROWSER_ERROR_FONT_BOLD_PATH
служебное  UI_FILE, DATA_DIR, SKIP_MAIN, INVITE_BANNER_MODAL_OFFSET_PX, ADD_ERROR_DEBUG
```

`ADMIN_IDS` — единственный способ получить первую админку: промокодов ещё нет, а роль из окружения
файлом не снимается.

## 10. Проверки и выкатка

```bash
npm run check                     # node --check по всем модулям
node uitest/audit.js              # каждый callback_data имеет обработчик
node uitest/smoke.js              # офлайн-прогон всех экранов (фейковый Telegraf)
node uitest/access-test.js        # 32 проверки ролей и промокодов
```

Smoke-стенд подменяет `telegraf`, `./tracker`, `./access`, `./browser-pool` — сеть и браузер не
нужны; `CAPTCHA_BYPASS_IDS=1` отключает капчу. Рендеры сверяются отдельно: Playwright + попиксельный
диф с исходными скриншотами (это и есть способ поймать «съехавший» текст).

Выкатка:

```bash
git push origin dev
# на сервере
cd /root/tgbot && bash deploy/update.sh
```

Контейнер `tgbot-tg-html-bot-1`, health `:3000/health`, состояние в `./data` (том).

## 11. Что готово, что заглушки

Готово: три раздела, 12 шаблонов, капча, роли/подписка/промокоды/админка, трекер с подписями и
уведомлениями, rich-эмодзи на кнопках и в шапках.

Заглушки:

- **💳 Купить подписку** — платежей нет, нажатие только закрывает «часики».
- **🛡 VAC** — кнопка и проверка доступа есть, экрана нет: «Шаблон VAC ещё не залит на сервер».

## 12. Грабли

| грабля | что делать |
|---|---|
| правка визуала не видна | поднять `SCREENSHOT_CACHE_VERSION` в `bot.js` |
| `update.sh` падает на грязном дереве | `data/ui.json` поправили на сервере — закоммитить или откатить |
| Telegram отказывает в custom emoji | есть фолбэк `withCustomEmojiFallback` (повтор без `<tg-emoji>`) — экран не ломается |
| Steam блокирует запросы с сервера | `inlineAvatar`/`fetchImageDataUrl` тянут аватар иначе; CORS/CDN локально закрыты |
| текст в шаблоне «поехал» | шрифт не поднялся: проверить путь в assets и что бот передал data URL |
| роль не снимается | админ из `ADMIN_IDS` — только правкой окружения |
| новый callback без ответа | прогнать `audit` — он покажет «NO HANDLER» |

## 13. Куда смотреть

```
docs/UX.md           карта экранов, состояния, тон текстов
docs/UI-BUTTONS.md   ключи кнопок, иконки, шапки
docs/ACCESS.md       роли, промокоды, админка
docs/TRACKER.md      подписки, уведомления, подписи
docs/CAPTCHA.md      вход, пауза, обход
docs/CS2.md, DOTA.md, FRIENDPAGE.md, QR-FRIEND.md, STEAM-NOTICE.md,
docs/ADD-ERROR-PHONE.md, OPTIMIZATION.md, GIT.md
```

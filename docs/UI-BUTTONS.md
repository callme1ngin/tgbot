# Rich buttons

Все инлайн-кнопки бота проходят через один декоратор: он читает `data/ui.json` и добавляет к кнопке
`icon_custom_emoji_id` и `style`. Обработчики и клавиатуры про это не знают — правки вида делаются
в одном файле.

## ui.json

```json
{
  "buttons": {
    "cs2_menu": { "icon": "5206607081334906820", "style": "primary" },
    "tracker_remove_*": { "style": "danger" }
  },
  "fallback": { "Сменить шаблон": { "style": "" } }
}
```

- ключ — `callback_data` кнопки;
- ключ с `*` на конце — префикс, ловит динамические (`tracker_remove_<steamid>`);
- `fallback` — по тексту кнопки, для тех, у кого `callback_data` нет;
- `icon` — `custom_emoji_id` премиум-эмодзи (Bot API 9.4);
- `style` — `primary` | `success` | `danger`, пустая строка = без стиля.

## Полный список ключей

Разделы и навигация: `section_profile`, `section_codes`, `tracker_menu`, `root_menu`, `again`.

Аккаунт и админка: `access_profile` (серая, без стиля), `access_buy`, `access_admin`, `admin_panel`,
`admin_promo_new`, `admin_promo_random`, `admin_promos`, `admin_promo_del_*` (danger),
`admin_grant`, `admin_grant_admin` (danger), `admin_payments`, `admin_payments_*`,
`crypto_pay_buy` (success), `crypto_pay_check` (primary). Шаги мастеров (`admin_promo_role_*`,
`admin_promo_days_*`, `admin_grant_role_*`, `admin_grant_days_*`) намеренно без вида: это выбор
внутри шага, красить его незачем.

Профиль: `template_friend`, `own_friendlink` (голубая, иконка ссылки — как у «Френдлинка» в
«Ошибке добавления»), `qr_friend`, `template_steam_notice`, `template_add_error`, `browser_error`,
`browser_error_chrome`, `browser_error_edge`, `template_steam_china`, `friend_variant_pc`,
`friend_variant_mobile`, `add_error_profile`, `add_error_friendlink`, `add_error_phone`,
`add_friend_code`.

`browser_error_chrome` и `browser_error_edge` пока без иконки: подписи пишутся как `🌐 Chrome` / `🌐 Edge`,
а `custom_emoji_id` для логотипов вписывается в `ui.json` без правки кода.

Коды: `cs2_menu`, `dota_menu`, `cs2_fake_code`, `cs2_not_found`, `cs2_ban`, `cs2b_custom`,
`cs2_vac` (только для «Чаттера» и выше), `dota_fake_code`, `dota_not_found`, `dota_not_friends`.
Время бана (`cs2b_30m` … `cs2b_7d`) стиля не имеет специально: восемь красных кнопок — это шум,
а не акцент.

Трекер: `tracker_add`, `tracker_list`, `tracker_notify`, `tracker_confirm`, `tracker_open_*`,
`tracker_refresh_*`, `tracker_remove_*`.

Файл перечитывается, когда меняется его mtime: правишь `ui.json` на сервере, отправляешь `/start` — и
следующее меню уже с новым видом. Перезапуск контейнера не нужен.

## Условия для иконок

`icon_custom_emoji_id` рисуется только если **владелец бота** (аккаунт из BotFather) с Telegram Premium.
Без подписки поле игнорируется, кнопки остаются обычными — ошибки нет.

Анимация эмодзи видна тем, у кого Premium; остальные видят статичную версию.

## Иконка заменяет ведущий эмодзи

Подписи в коде пишутся с обычным эмодзи (`🎭 Отрисовки`, `✖️ Отмена`), иначе кнопки без иконки были бы
голыми. Поэтому декоратор при выдаче иконки срезает ведущий эмодзи из текста: на экране остаётся одна
иконка, а не две.

```
в коде:   { text: '🎭 Отрисовки', callback_data: 'section_profile' }
с icon:   { text: 'Отрисовки', ..., icon_custom_emoji_id: '5391112412445288650' }
без icon: { text: '🎭 Отрисовки' }      ← ui.json без icon
```

Эмодзи в середине подписи не трогается. `←` не эмодзи и остаётся всегда.

## Кастомный эмодзи в тексте

В шапках стоят те же ID, что у кнопок: у разделов — из `SECTION_ICONS`, у экранов — из `SCREEN_ICONS`
(ключ — имя шаблона). В тексте это `<tg-emoji>`, потому что кнопочного поля тут нет.

| шапка | icon |
|---|---|
| 🏠 Меню | 5769662403188892779 |
| 🎭 Отрисовки / 🎭 Steam | 5769485643809824170 |
| 🎮 Коды (и `Коды · CS2`, `Коды · D2`) | 5767203933843890630 |
| 📡 Трекер (меню, список, карточка, подтверждение) | 5769443797943475946 |
| 📨 Страница друга · ПК / · Телефон | 5769615089829160389 |
| 🔗 Свой френдлинк | 5769548470591431771 |
| 📷 QR-страница | 5769163860565041689 |
| 🚨 Steam Fake Alert | 5769318599646781593 |
| 🫂 Ошибка добавления (· Профиль / Френдлинк / Телефон) | 5769180082656518775 |
| ⚠️ Ошибка браузера (и · Chrome / · Edge) | 5766962281803948850 |
| 🇨🇳 Steam China | 5769172811276887156 |
| 🎯 CS2 Fake Code | 5769364285213909331 |
| ❓ CS2 Code Not Found | 5767296748087157309 |
| ⛔ CS2 Ban | 5769362077600719279 |
| 🎯 D2 Fake Code | 5769339808195290055 |
| ❓ D2 Not Found | 5769128663308054068 |
| 🚫 D2 Not Friends | 5769182848615463136 |

Без своего эмодзи осталась только карточка капчи «🧩 Проверка» — ID под неё не выдавали.

```html
<blockquote><b><tg-emoji emoji-id="5769485643809824170">🎭</tg-emoji> Steam</b>
Что собрать?</blockquote>
```

Доступность зависит от бота: если Telegram откажет в custom emoji, экран не ломается —
`withCustomEmojiFallback` повторяет отправку без тегов (`stripCustomEmoji`), и шапка выходит с обычным
эмодзи. Проверено на стенде обе ветки.

## Как получить ID

Переслать премиум-эмодзи боту и отправить `/emoji` — ответ придёт списком `custom_emoji_id`. Дальше
вставить в `ui.json` напротив нужного `callback_data`.

## Порядок применения

1. `icon` пустой → кнопка без иконки, только стиль.
2. Стиль `primary` у главных действий, `danger` у разрушительных, пусто у служебных.
3. Если `ui.json` битый или отсутствует — бот работает с обычными кнопками и пишет в лог одну строку.

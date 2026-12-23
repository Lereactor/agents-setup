# Инструкция по настройке: система агентов на Claude Code + Telegram

Практический чеклист, без объяснений «почему» (для «почему» см. документы в
`docs/plans/`). Пополняется по мере добавления новых агентов — при добавлении
нового агента дописывай раздел сюда же, а не в отдельный файл.

## 0. Предпосылки

- Node.js установлен
- Claude Code CLI: `npm install -g @anthropic-ai/claude-code`
- Аккаунт claude.ai с доступом к Routines (claude.ai/code/routines,
  research preview)
- Telegram-аккаунт; для агентов, реагирующих на личные чаты — Telegram
  Premium с включённым секретарским режимом (Business Connection)

## 1. Telegram-бот (один на всю систему)

1. `@BotFather` → `/newbot` → получить токен
2. Сохранить токен в `tg_api.txt` в корне проекта (файл в `.gitignore`, **не
   коммитить**)
3. Создать Telegram-группу, добавить туда бота с правом писать сообщения
4. Узнать `chat_id` группы (например, переслать любое сообщение группы боту
   `@getidsbot` или через `getUpdates`)
5. В `@BotFather` → Group Privacy / group joining — выключить, если бот не
   должен добавляться в новые группы кем попало

Текущие значения (этот проект): бот `@LAgentsControl_bot`, группа
«Lev's assistants», `chat_id = -1004369832565`.

## 2. Лог запусков агентов — Google Sheets веб-хук (общий для всех агентов)

1. Создать Google Sheet, добавить лист `log` с шапкой первой строкой:
   `timestamp_utc | agent | status | detail | run_id`
   (`detail` и `run_id` добавлены 2026-10-04 — см. раздел 7.1)
2. Extensions → Apps Script → вставить код из `scripts/log-sheet.gs`
3. Project Settings → Script Properties → добавить `SECRET_TOKEN` (случайное
   значение, например `openssl rand -hex 20`)
4. Deploy → New deployment → Web app: Execute as **Me**, Who has access
   **Anyone** (доступ ограничен токеном в запросе, не Google-аккаунтом) →
   скопировать URL деплоя
5. Сохранить в `sheets_api.txt` в корне проекта (в `.gitignore`, **не
   коммитить**), формат:
   ```
   SHEETS_LOG_URL=https://script.google.com/macros/s/.../exec
   SHEETS_LOG_TOKEN=...
   ```
6. Запись строки: `curl -s -L "$SHEETS_LOG_URL" -d "token=$SHEETS_LOG_TOKEN" -d "agent=<имя>" -d "status=started|success|error|skipped" -d "run_id=<id>" --data-urlencode "detail=<что сделано>" -d "timestamp=$(date -u +%Y-%m-%dT%H:%M:%SZ)"`
   (флаг `-L` обязателен — Apps Script отвечает 302-редиректом).
   **Без `-X POST`**: с ним curl после редиректа шлёт POST туда, где ждут GET,
   получает «Error 411» (хотя строка уже записана) — агенты принимали это за
   сбой и повторяли запрос, отсюда двойные записи в логе до 2026-10-04.
   Агент пишет `started` в начале и итог в конце с тем же `run_id`.
7. Чтение всего лога: `curl -s -L "$SHEETS_LOG_URL?token=$SHEETS_LOG_TOKEN"`
   → JSON `{"rows": [[...], ...]}`, первая строка — шапка

Каждый новый агент, который что-либо делает автономно, должен логировать
себя этим способом — это единственный источник данных для агента-надзирателя.

## 3. Claude Code Routines — общие шаги для любого агента на расписании

1. claude.ai/code/routines → New Routine
2. Подключить репозиторий/папку проекта
3. Вставить промпт (см. дизайн-документ конкретного агента в `docs/plans/`)
4. Проверить, есть ли в UI раздел Environment variables / Secrets:
   - **Если есть** — положить туда `TELEGRAM_BOT_TOKEN`, `SHEETS_LOG_URL`,
     `SHEETS_LOG_TOKEN`, в промпте ссылаться на переменные окружения
   - **Если нет** — вставить значения прямо в текст промпта (менее
     безопасно, но рабочий вариант для одиночного пользователя)
5. Настроить расписание (или API-триггер — см. раздел 5 для агентов без
   расписания)
6. **Run now** вручную перед тем, как полагаться на автопилот — проверить
   и сообщение в Telegram, и строку в логе Sheets

## 4. Агент «news-digest» (новости банков/IT, еженедельно)

Полный промпт и параметры — `docs/plans/2026-08-18-news-digest-agent-design.md`.

1. Настроить по общим шагам раздела 3
2. Расписание: воскресенье 05:00 UTC (08:00 МСК)
3. Env vars: `TELEGRAM_BOT_TOKEN`, `SHEETS_LOG_URL`, `SHEETS_LOG_TOKEN`

## 5. Агент «watchdog» (надзор за частотой запусков, ежедневно)

Полный промпт — `docs/plans/2026-08-18-watchdog-agent-design.md`.

1. Настроить по общим шагам раздела 3
2. Расписание: ежедневно 06:00 UTC (09:00 МСК, после news-digest)
3. Env vars: те же три, что у news-digest
4. Для новых агентов норму частоты в его промпте (список «agent: ожидается
   ~N запусков/сутки») обновлять не обязательно — агенты без нормы просто
   показываются с фактическим количеством без оценки

## 6. Агент «Shopping» (поиск товаров на Ozon/Я.Маркет по ключевому слову или фото)

Полный дизайн, промпт и хронология отладки — см.
`docs/plans/2026-08-20-shopping-agent-design.md` (раздел «Инциденты и
фиксы» — там подробно про каждый баг ниже, если что-то не заведётся с
первого раза). Статус: **проверено вживую, работает**.

В отличие от разделов 4-5, этот агент реагирует на сообщение, а не на
расписание — состоит из двух частей: слушатель (Cloudflare Worker) +
Routine с API-триггером.

**Три критичных урока, которые нужно применить с первого дня, не только
когда что-то сломается:**
1. Слушатель ОБЯЗАН игнорировать сообщения от ботов (`message.from.is_bot
   === true`) раньше любой проверки на триггер-слова — иначе собственный
   ответ бота («…рекомендую купить…») сам матчится и агент зацикливается
   на себя.
2. Слушателем для Telegram-вебхука НЕ должен быть Google Apps Script —
   Apps Script всегда отвечает 302-редиректом, а Telegram не следует
   редиректам и считает это сбоем доставки → используем Cloudflare
   Worker (отвечает обычным 200).
3. В настройках бота должны быть выключены и **Group Privacy**, и
   **Inline Mode** — причём после ЛЮБОГО изменения этих настроек нужно
   удалить бота из уже существующей группы и добавить заново (иначе
   старое состояние держится именно в этом чате).

### 6.1 Слушатель (Cloudflare Worker)

Через Cloudflare API, без похода в дашборд (нужен только Account ID и API
Token с правами Workers — dash.cloudflare.com → My Profile → API Tokens →
Create Token → шаблон «Edit Cloudflare Workers»; Account ID виден на
странице Workers & Pages):

```bash
CF_TOKEN="..."       # API Token
CF_ACCOUNT="..."     # Account ID

# 0. Если у аккаунта ещё нет *.workers.dev поддомена — Cloudflare создаёт
#    его только при первом заходе в браузере на Workers & Pages, через API
#    это не включить. Разово открыть dash.cloudflare.com → Workers & Pages,
#    дать странице загрузиться (сам поддомен создастся автоматически).

# 1. KV namespace для дедупликации по update_id
curl -X POST "https://api.cloudflare.com/client/v4/accounts/$CF_ACCOUNT/storage/kv/namespaces" \
  -H "Authorization: Bearer $CF_TOKEN" -H "Content-Type: application/json" \
  -d '{"title":"shopping_update_cache"}'
# → сохранить namespace id из ответа

# 2. Деплой воркера (metadata.json описывает bindings, включая секреты)
cat > worker-metadata.json <<EOF
{
  "main_module": "shopping-listener-worker.js",
  "compatibility_date": "2024-09-23",
  "bindings": [
    {"type": "kv_namespace", "name": "UPDATE_CACHE", "namespace_id": "<id из шага 1>"},
    {"type": "plain_text", "name": "ROUTINE_TRIGGER_URL", "text": "<fire-URL из 6.3>"},
    {"type": "secret_text", "name": "ROUTINE_TRIGGER_TOKEN", "text": "<токен из 6.3>"}
  ]
}
EOF
curl -X PUT "https://api.cloudflare.com/client/v4/accounts/$CF_ACCOUNT/workers/scripts/shopping-listener" \
  -H "Authorization: Bearer $CF_TOKEN" \
  -F "metadata=@worker-metadata.json;type=application/json" \
  -F "shopping-listener-worker.js=@scripts/shopping-listener-worker.js;type=application/javascript+module"

# 3. Включить *.workers.dev маршрут для этого конкретного воркера
curl -X POST "https://api.cloudflare.com/client/v4/accounts/$CF_ACCOUNT/workers/scripts/shopping-listener/subdomain" \
  -H "Authorization: Bearer $CF_TOKEN" -H "Content-Type: application/json" \
  -d '{"enabled": true, "previews_enabled": false}'

# 4. URL воркера: https://shopping-listener.<account-subdomain>.workers.dev
#    (account-subdomain виден в ответе шага 0 / на странице Workers & Pages)

# 5. Зарегистрировать как Telegram-вебхук
curl -X POST "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" \
  --data-urlencode "url=https://shopping-listener.<subdomain>.workers.dev" \
  --data-urlencode 'allowed_updates=["message","business_message"]'
curl "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/getWebhookInfo"   # проверить, pending_update_count и last_error_message
```

Обновление секретов позже (например, после пересоздания Routine, см. 6.5) —
повторить шаг 2 с новым `worker-metadata.json` (URL/токен меняются, KV
namespace id и остальное — те же).

Диагностика: `GET https://shopping-listener.<subdomain>.workers.dev/?debug=1`
возвращает последний сырой Telegram-апдейт, который реально дошёл до
воркера (хранится в KV) — самый быстрый способ проверить, доходит ли вообще
что-то от Telegram, в обход UI Routines.

### 6.2 Настройки бота (Group Privacy, Inline Mode, Secretary Mode)

В нативном Bot Settings UI Telegram (не старый чат с BotFather, а
приложение-настройки бота):

1. **Group Privacy** — выключить (иначе бот видит в группах только
   команды/упоминания, не обычные сообщения)
2. **Inline Mode** — выключить (иначе сообщения, начинающиеся с
   `@ИмяБота`, перехватываются клиентом Telegram как inline-запрос и не
   доходят до чата вообще — сообщение просто не отправляется)
3. **Secretary Mode** (Business Connection, для личных чатов через
   Premium-аккаунт) — оставить включённым
4. После **любого** изменения пп. 1-2 — зайти в уже существующую рабочую
   группу, удалить бота из участников и добавить заново. Проверено
   эмпирически: без этого шага новая настройка не подхватывается для уже
   открытого чата, даже если в самих настройках бота всё выключено верно.

Проверка секретарского режима (если ни разу не проверялся): отправить
тестовое сообщение самому себе в личный чат с ботом, проверить через
`?debug=1` (6.1) или временный `getUpdates`, что апдейт пришёл с полем
`business_message`.

### 6.3 Routine «Shopping»

1. claude.ai/code/routines → New Routine, подключить репозиторий
2. Промпт — из дизайн-документа, раздел «Звено 2» (важно: промпт сам
   парсит JSON из последней реплики сессии, платформа не подставляет
   именованные `${VAR}`)
3. Триггер — **API**, не расписание. UI покажет готовый пример вызова:
   ```
   curl -X POST https://api.anthropic.com/v1/claude_code/routines/<id>/fire \
     -H "Authorization: Bearer $TOKEN" \
     -H "anthropic-version: 2023-06-01" \
     -H "anthropic-beta: experimental-cc-routine-2026-04-01" \
     -H "Content-Type: application/json" \
     -d '{"text": "..."}'
   ```
   Скопировать URL и токен в секреты Cloudflare Worker (6.1, шаг 2). Токен
   — боевой секрет, обращаться как с паролем.
4. **Run now** вручную → откроется сессия → ⋮ (справа сверху) → **Edit
   environment** → добавить `TELEGRAM_BOT_TOKEN`, `SHEETS_LOG_URL`,
   `SHEETS_LOG_TOKEN`

### 6.4 Проверка

1. В группе написать «купи наушники до 3000» → должен прийти reply с
   вариантами
2. Отправить фото товара с подписью «купи такое» → должен прийти reply на
   основе изображения
3. Написать «не хочу это покупать» → бот должен промолчать (проверить по
   логу, что запуск был со `status=skipped`, а не вообще не было вызова)
4. Через неделю — свериться с логом, скорректировать список триггер-слов
   в `shopping-listener-worker.js` при необходимости (передеплоить тем же
   способом, что в 6.1 шаг 2)

### 6.5 Если начались проблемы с адресатом ответа (пишешь в группу — приходит в личку)

Известное ограничение платформы: `fire` добавляет каждый вызов в одну и ту
же непрерывную сессию Routine, не создаёт новую сессию на каждый вызов.
После большого числа тестов подряд сессия накапливает историю, и модель
иногда путает chat_id из старого сообщения с новым. У Routines с
расписанием есть `Archive` для сессии (⋮ в открытой сессии) — у Routines с
API-триггером такого пункта в UI замечено не было.

**Фикс**: удалить Routine и создать заново (чистая сессия) — раздел 6.3
заново, плюс обновить секреты в Cloudflare Worker (раздел 6.1, шаг 2) с
новым `fire`-URL и токеном. Не тестировать одну Routine избыточно много
раз подряд вперемешку (личка/группа/синтетика) — это и забивает сессию.

### 6.6 Агент «grocery» (ВкусВилл, через официальный MCP как account-коннектор)

Полный дизайн — `docs/plans/2026-09-17-grocery-agent-design.md`. Пятый
агент в системе, переиспользует Cloudflare Worker и Telegram-бот из
разделов 6.1-6.2 (webhook уже настроен, второй раз регистрировать не
нужно). **Важно**: изначальный план был через `.mcp.json` в репозитории —
работал, но каждый вызов MCP-инструмента сопровождался permission prompt с
непредсказуемой задержкой (от секунд до нескольких минут, иногда реально
зависало и требовало ручного клика Allow — см. Инцидент 3 в дизайн-доке).
**Финальная рабочая схема — account-level коннектор**, без этой проблемы.

1. **Добавить коннектор**: claude.ai/customize/connectors → Add custom
   connector → URL `https://mcp.vkusvill.ru/mcp` → сохранить, назвать
   (например `Vkusvill`). Ключ/авторизация не потребовались.

2. **Routine `grocery`**: claude.ai/code/routines → New Routine, промпт — из
   дизайн-документа. **Select an environment — выбрать то же окружение,
   что у `shopping`/`watchdog`/`news-digest`** (обычно `Default`) — тогда
   `TELEGRAM_BOT_TOKEN`/`SHEETS_LOG_URL`/`SHEETS_LOG_TOKEN` подхватятся
   автоматически (они привязаны к окружению, не к конкретной Routine).
   Репозиторий выбирать необязательно (нужен был только для `.mcp.json`,
   которого в финальной схеме нет). В разделе **Connectors** формы —
   убедиться, что новый коннектор включён. Триггер — **API**, как у
   `shopping` — скопировать `fire`-URL и токен.

3. **Проставить `permitted_tools` на коннекторе** — без этого шага
   поведение нестабильно: иногда быстро, иногда permission prompt на
   минуты. Пока нет отдельного UI для этого (на момент написания) — делается
   через `RemoteTrigger update` (Claude может выполнить это сам, если у него
   есть доступ к API) телом вида:
   ```json
   {"mcp_connections": [
     {"connector_uuid": "<uuid визуализации/др. коннекторов, если есть — сохранить как есть>", "name": "...", "permitted_tools": [], "tool_policy_overrides": [], "url": "..."},
     {"connector_uuid": "<uuid коннектора Vkusvill>", "name": "Vkusvill", "permitted_tools": [
       "vkusvill_products_search", "vkusvill_product_details", "vkusvill_product_barcode",
       "vkusvill_product_analogs", "vkusvill_products_discount", "vkusvill_cart_link_create",
       "vkusvill_recipes", "vkusvill_shops"
     ], "tool_policy_overrides": [], "url": "https://mcp.vkusvill.ru/mcp"}
   ]}
   ```
   Важно: `mcp_connections` — это полный список, нужно включить в тело ВСЕ
   существующие коннекторы роутины (не только vkusvill), иначе рискуешь
   стереть остальные — сначала прочитать текущее состояние через
   `RemoteTrigger get`.

4. **Убедиться, что нет дублей**: если в репозитории (не важно, какой
   именно) остался `.mcp.json` с тем же сервером `vkusvill` — обязательно
   очистить (`{"mcpServers": {}}`) и запушить. Иначе агент видит ДВА набора
   инструментов (`mcp__vkusvill__*` из `.mcp.json` без permitted_tools, и
   `mcp__Vkusvill__*` из коннектора с permitted_tools) и непредсказуемо
   выбирает то один, то другой — симптом «то мгновенно, то снова просит
   permission», без видимой закономерности.

5. **Обновить Cloudflare Worker** (тот же воркер `shopping-listener`, новые
   секреты в дополнение к существующим). Проще всего через отдельный
   `/secrets` эндпоинт Cloudflare API (не через полный редеплой bindings —
   так безопаснее, не рискует существующим секретом `shopping`):
   ```bash
   curl -X PUT "https://api.cloudflare.com/client/v4/accounts/$CF_ACCOUNT/workers/scripts/shopping-listener/secrets" \
     -H "Authorization: Bearer $CF_TOKEN" -H "Content-Type: application/json" \
     -d '{"name":"ROUTINE_TRIGGER_TOKEN_GROCERY","text":"<токен из шага 2>","type":"secret_text"}'
   curl -X PUT "https://api.cloudflare.com/client/v4/accounts/$CF_ACCOUNT/workers/scripts/shopping-listener/secrets" \
     -H "Authorization: Bearer $CF_TOKEN" -H "Content-Type: application/json" \
     -d '{"name":"ROUTINE_TRIGGER_URL_GROCERY","text":"<fire-URL из шага 2>","type":"secret_text"}'
   ```
   (URL тоже как `secret_text` — эндпоинт `/secrets` не принимает
   `plain_text`, разницы для кода воркера нет.) Отдельно — обновить сам код
   воркера (маршрутизация `вкусвилл`/`продукт` → grocery, остальное →
   shopping) через:
   ```bash
   curl -X PUT "https://api.cloudflare.com/client/v4/accounts/$CF_ACCOUNT/workers/scripts/shopping-listener/content" \
     -H "Authorization: Bearer $CF_TOKEN" \
     -F "metadata={\"main_module\":\"shopping-listener-worker.js\"};type=application/json" \
     -F "shopping-listener-worker.js=@scripts/shopping-listener-worker.js;type=application/javascript+module"
   ```
   Этот `/content` эндпоинт трогает только код, bindings/секреты не задевает
   — безопаснее, чем полный `PUT .../scripts/{name}` из раздела 6.1.

6. **Проверка**:
   - «вкусвилл, найди овсянку без сахара» в группе → reply с товарами и
     ссылкой на корзину, **без задержек** (при правильно настроенном
     `permitted_tools` — секунды, не минуты)
   - фото товара с подписью «вкусвилл, найди такое» → reply на основе фото
   - «вкусвилл сегодня дорогой» → тишина, в логе `status=skipped`
   - «вкусвилл, купи молоко» → сработал только `grocery` (проверить по
     логу Sheets, что не было параллельного запуска `shopping`)
   - тапнуть ссылку на корзину с телефона → должна открыться корзина в
     приложении ВкусВилл с нужными товарами
   - если снова видишь permission prompt — проверить пункт 4 (дубли
     `.mcp.json`)

### 6.7 Голосовые сообщения (распознавание речи → та же маршрутизация)

Полный дизайн — `docs/plans/2026-09-18-voice-trigger-design.md`. Расширяет
тот же воркер `shopping-listener` (6.1): голосовые сообщения скачиваются,
распознаются через Whisper на Cloudflare Workers AI и дальше маршрутизируются
теми же триггер-словами, что и текст (6.6). Плюс — для ВСЕХ сообщений
(текст/фото/голос) теперь сразу приходит подтверждение получения, до ответа
самого агента.

1. **Добавить Workers AI binding** — dash.cloudflare.com → Workers & Pages →
   `shopping-listener` → Settings → Bindings → Add → **Workers AI** →
   переменная окружения `AI` → Save and deploy. Через дашборд, не через API —
   не хотим рисковать существующими секретами `ROUTINE_TRIGGER_*`, отправляя
   полный `PUT` без их значений (см. «Новые требования к инфраструктуре» в
   дизайн-доке).

2. **Добавить секрет `TELEGRAM_BOT_TOKEN`** (тот же токен `@LAgentsControl_bot`,
   что уже используется для `setWebhook`) — через `/secrets`-эндпоинт, как и
   grocery-токены в 6.6, безопасно для остальных bindings:
   ```bash
   curl -X PUT "https://api.cloudflare.com/client/v4/accounts/$CF_ACCOUNT/workers/scripts/shopping-listener/secrets" \
     -H "Authorization: Bearer $CF_TOKEN" -H "Content-Type: application/json" \
     -d '{"name":"TELEGRAM_BOT_TOKEN","text":"<токен бота>","type":"secret_text"}'
   ```

3. **Обновить код воркера** (уже содержит новую логику после этого коммита) —
   тем же безопасным `/content`-эндпоинтом, что и в 6.6 шаге 5:
   ```bash
   curl -X PUT "https://api.cloudflare.com/client/v4/accounts/$CF_ACCOUNT/workers/scripts/shopping-listener/content" \
     -H "Authorization: Bearer $CF_TOKEN" \
     -F "metadata={\"main_module\":\"shopping-listener-worker.js\"};type=application/json" \
     -F "shopping-listener-worker.js=@scripts/shopping-listener-worker.js;type=application/javascript+module"
   ```
   `allowed_updates` в `setWebhook` менять не нужно — `voice` уже приходит
   внутри обычного `message`/`business_message`.

4. **Проверка** (через `?debug=1`, как в 6.4/6.6 — дожидается ответа и
   возвращает тело целиком):
   - Голосовое "вкусвилл, купи хлеб" → ack в чате с расшифровкой, `target:
     grocery`, запускается grocery Routine
   - Голосовое без триггер-слова ("привет, как дела") → ack "не понял, кому
     адресовано" с расшифровкой, Routine НЕ запускается
   - Голосовое с шумом/тишиной → сообщение о нераспознавании, не падает с 500
   - Обычное текстовое "вкусвилл, купи молоко" → теперь ПЕРЕД ответом
     grocery-агента дополнительно приходит "✅ Принял, работаю…"
   - Повторная доставка того же `update_id` (KV-дедуп) — ack не должен
     продублироваться

Проверка 2026-11-24 в production: реальное голосовое «Найти поблизости ЖК самолёт в Люберцах, бургеры, где поесть» корректно распознано и отправлено только в `nearby`; фраза «Найди билет на самолёт в Казань» по-прежнему идёт в `travel`. Название «ЖК Самолёт» исключено из авиатриггеров. Для диагностики без запуска агентов добавлены защищённые `POST /admin/telegram-webhook` (состояние вебхука) и `POST /admin/voice-check` с `{"file_id":"…"}` (только расшифровка); оба требуют `Authorization: Bearer <WATCHDOG_ADMIN_TOKEN>`, сообщения в чат и запуски агентов не выполняются.

## 6.8 Локальный хук: напоминание проверить официальный MCP Ozon/Я.Маркета

Контекст: 2026-09-21 искали, есть ли у Ozon/Я.Маркета официальный MCP-сервер
для покупателей (по аналогии с ВкусВиллом, `docs/plans/2026-09-17-grocery-agent-design.md`).
Не нашли — у Ozon только неофициальный `eduard256/ozon-mcp-server` (stdio,
требует локальный headless Chromium, без HTTP URL — не подключить как
account-коннектор), у Я.Маркета только платные скрейперы на Apify и
seller-side MCP для управления ценами (не для покупки). Решили: `shopping`
оставить как есть (веб-поиск), но не забывать перепроверять.

Реализовано как **SessionStart-хук**, не Routine — проверка привязана к
открытию проекта локально в Claude Code, не к расписанию/Telegram.

1. `scripts/mcp-watch-hook.sh` — на старте сессии сравнивает текущую дату с
   `last_checked_epoch` из `.claude/mcp-watch-state.json` (в `.gitignore`,
   локальный стейт). Если прошло **меньше 7 дней** — молчит (`exit 0`),
   ничего не выводит. Если 7+ дней — обновляет стейт-файл и печатает
   `hookSpecificOutput.additionalContext` с инструкцией: сделать веб-поиск
   на официальный Ozon/Я.Маркет MCP и, если нашёлся, предложить пользователю
   повторить для `shopping` паттерн `grocery` (account-коннектор +
   `permitted_tools`, раздел 6.6). Сам хук — просто shell-скрипт, веб-поиск
   делает модель в начале следующей сессии, получив этот контекст.
2. Подключено в `.claude/settings.json` → `hooks.SessionStart` →
   `bash scripts/mcp-watch-hook.sh` (`"shell": "bash"` — явно через Git Bash,
   не PowerShell).
3. Если хук не подхватился сразу после добавления (settings watcher не
   следил за `.claude/` до старта сессии) — открыть `/hooks` один раз или
   перезапустить Claude Code.
4. Стейт-файл можно удалить вручную, чтобы форсировать проверку на
   следующем запуске: `rm .claude/mcp-watch-state.json`.

## 6.9 Агент «travel» (Туту: поезда, самолёты, автобусы, электрички, отели)

Полный дизайн и промпт — `docs/plans/2026-10-07-travel-agent-design.md`. Схема
та же, что у `grocery` (6.6): account-коннектор + `permitted_tools` + общий
воркер. Пишешь в группу обычной фразой («поезд в Питер на субботу») — получаешь
3 варианта, у каждого своя ссылка на покупку на Туту. Чего не указал — агент
подставляет сам (из Москвы, завтра, 1 взрослый) и пишет это в ответе.

1. **Коннектор**: claude.ai/customize/connectors → **Add custom connector** →
   URL `https://mcp.tutu.ru/mcp`, имя `Tutu` → **Add**. Авторизация не нужна.
   (Сделано 2026-10-07.)
2. **Routine `Travel`** — создан через API (`RemoteTrigger create`), id
   `trig_01DaNWumgKnwxZWBtv38R8ya`, окружение то же, что у остальных агентов.
   Важно: при создании через API без `mcp_connections` к роутине
   автоматически цепляются ВСЕ коннекторы аккаунта — так и узнаётся
   `connector_uuid` нового коннектора (передать `mcp_connections` без uuid
   нельзя: `connector_uuid: Field required`). Следующим `update` оставлен
   только `Tutu` с `permitted_tools` (16 инструментов поиска + ссылки на
   покупку; `register_checkout_passengers` НЕ разрешён — паспортные данные).
3. **API-токен для запуска** (`fire`) — у роутины, созданной через API, его нет,
   выпускается только в UI: claude.ai/code/routines → **Travel** → в блоке
   триггеров добавить **API** → скопировать URL и токен (показывается один раз).
4. **Воркер**: код уже содержит маршрутизацию (grocery → travel → shopping,
   travel — по началу слова, чтобы «хотели» не ловилось на «отел») и
   шпаргалку на «помощь»/«?». Секреты `ROUTINE_TRIGGER_URL_TRAVEL` и
   `ROUTINE_TRIGGER_TOKEN_TRAVEL` — через `/secrets`, код — через `/content`,
   как в 6.6 шаг 5. Выложено 2026-10-07 скриптом на Python с токеном из
   `cf_api.txt` (`CF_API_TOKEN`, `TRAVEL_FIRE_TOKEN`; файл в .gitignore). Запросы к
   `*.workers.dev` из Python без заголовка `User-Agent` получают 403 от защиты
   Cloudflare — передавать, например, `User-Agent: curl/8`.
5. **Надзиратель**: в живом промпте `Guard` travel добавлен в список агентов
   «по событию» (проверка на цикл >10 запусков/час).
6. **Сайт «Мои агенты»**: карточка «Поездки» (поезд + самолёт), ребро от
   слушателя и от надзирателя; источник «Telegram» переименован в «Лев 🦁».
   Пересборка сайта теперь возможна без пароля:
   `node scripts/build-site.mjs --deploy` берёт уже опубликованный
   `config.enc.json`.
7. **Проверка**:
   - «поезд в Питер на субботу» → ✅ ack, через ~1,5 мин ответ с 3 вариантами
     и ссылками (проверено 2026-10-07 прямым запуском роутины)
   - «мы хотели в кино» → тишина (воркер не запускает travel)
   - «билеты в театр» → travel запускается, но отвечает skipped (тишина)
   - «помощь» или «?» → мгновенная шпаргалка, без запуска агентов
   - в логе Sheets строки `agent=travel` со started/progress/success

## 6.10 Надзиратель-исполнитель: фон каждые 6 часов, пауза и повтор

Полный промпт — `docs/plans/2026-08-18-watchdog-agent-design.md` (версия
2026-10-07). Что изменилось и как это устроено:

- **Расписание** `Guard`: cron `0 0,6,12,18 * * *` (UTC) — 03, 09, 15, 21 МСК.
  Режим определяется по часу: 06 UTC = утренний **отчёт** в Telegram за сутки,
  остальные — **фон**: проверка за 6 часов, в чат ничего не пишет.
- **Что он чинит сам** (только агенты по событию: shopping, grocery, travel):
  - цикл (>10 запусков за час) → ставит агента на **паузу** в слушателе;
    в чате на запрос к такому агенту приходит «⏸ … на паузе», снять —
    написать в группу **«включи поездки»** (продукты, покупки);
  - зависший запуск (started без итога >30 мин), не старше 3 часов →
    **повторяет** исходный запрос **один раз** (повтор сам не повторяется).
  Больше ничего не меняет и не удаляет.
- **Как это сделано**: слушатель (`shopping-listener-worker.js`) запоминает
  каждый запуск в KV (`fire:<agent>:<ms>`, 2 суток) и принимает служебные
  `POST /admin/status|pause|retry` с ключом `WATCHDOG_ADMIN_TOKEN` (секрет
  воркера; копия в `cf_api.txt`; в живом промпте Guard — настоящим значением,
  в репозитории — заглушкой `__WATCHDOG_ADMIN_TOKEN__`).
- **«Принял» теперь с именем агента**: «✅ Взял в работу: 🚆 Поездки (Туту)»,
  для голосовых — «🎙️ Понял: "…" / ✅ Взял в работу: …».
- **Деплой воркера**: секреты через `/secrets`, код через `/content` (Python,
  токен из `cf_api.txt`; заголовок `User-Agent` обязателен для `*.workers.dev`).
- **Проверка (2026-10-07)**: локально 12 сценариев на заглушках KV/Telegram;
  вживую — `/admin/status` с ключом/без (200/403), пауза travel → «поезд в
  Питер» получил «на паузе» без запуска агента → «включи поездки» снял паузу.

## 6.11 Покупки через Apify (Ozon, WB, Я.Маркет)

Подробности — в конце `docs/plans/2026-08-20-shopping-agent-design.md`.
1. Регистрация на apify.com (бесплатный план, $5 кредита в месяц).
2. console.apify.com → **Settings** → **API & Integrations** → скопировать
   Default token → в `cf_api.txt` строкой `APIFY_TOKEN=...`.
3. Промпт Routine `Shopping` обновлён через `RemoteTrigger update` (токен
   подставлен в шаг 3 живого промпта).
4. Проверка: «найди робот-пылесос Dreame L10s» в группе → «✅ Взял в работу:
   🛒 Покупки (Ozon, WB, Я.Маркет)» → через 2–3 мин топ-5 с рейтингами.
5. Если кончится бесплатный кредит Apify — до 7-го числа следующего месяца
   парсеры не запускаются. Расход — console.apify.com → **Billing**.
6. **Предупреждения о кредите (2026-10-08).**
   - Слушатель раз в день (Cron Trigger `0 6 * * *` = 09:00 МСК, без AI) читает
     `GET https://api.apify.com/v2/users/me/limits` и пишет в группу при 80 % и при 95 %
     — каждый порог один раз за месяц (ключи `apify_alert:<начало цикла>:<порог>` в KV).
     Нужен секрет воркера `APIFY_TOKEN` (деплой: `cf_deploy.py . APIFY_TOKEN=APIFY_TOKEN`).
     Расписание — dash.cloudflare.com → Workers & Pages → shopping-listener →
     **Settings** → **Trigger Events** (или API `.../workers/scripts/shopping-listener/schedules`).
   - Проверка без отправки: `POST /admin/apify` с `Authorization: Bearer <WATCHDOG_ADMIN_TOKEN>`,
     тело `{}` → расход, порог, текст; `{"send": true}` — отправить как по расписанию.
   - Агенты Покупки и Жильё: если площадка Apify не ответила, сами спрашивают
     `users/me/limits`; осталось меньше ~$0,15 / $0,10 — первой строкой пишут
     «⛔ Кредит Apify на этот месяц кончился … Обновится ДД.ММ», а не «не ответил».
     Жильё при этом показывает Суточно и Туту как обычно. (Живые промпты обновлены
     через RemoteTrigger; локальные копии — `routine-prompts/3-shopping.txt`, `6-booking.txt`.)

Пробный self-hosted `ru-marketplace-mcp` на VPS <VPS_HOST> откатан;
на VPS оставлено только усиление защиты (ufw, fail2ban, SSH только по ключу,
откат — `/root/security-rollback.sh`).

## 6.12 Агент «booking» — жильё (Суточно, Островок, Авито, Туту)

Дизайн — `docs/plans/2026-10-07-booking-agent-design.md`, промпт —
`routine-prompts/6-booking.txt` (в .gitignore; токены заглушками
`__APIFY_TOKEN__`, `__SUTOCHNO_TOKEN__`). Пишешь «коттедж под Казанью на
выходные на 6 человек» — получаешь топ-3 по каждой площадке, затем
💬 комментарии с рисками и 💡 рекомендацию. Не указал даты/гостей — агент
берёт ближайшие выходные (пт→вс) и 2 гостей и пишет это в ответе.

1. **Источники** (MCP у Суточно и Островка нет):
   - Суточно — внутренний API сайта `sutochno.ru/api` с публичным токеном
     веб-приложения (заголовки `api-version: 2.1`, `platform: js`, `token`);
     из облака Anthropic работает (проверено 2026-10-07);
   - Островок — Apify `getascraper~ostrovok-hotels-scraper` (только отели);
   - Авито посуточно — Apify `zen-studio~avito-realty-scraper`;
   - Туту — коннектор `Tutu` (`search_hotels`), только отели.
   Все запросы идут параллельно одним скриптом, ~10–40 с.
2. **Routine `Booking`** — создан через `RemoteTrigger create`, id
   `trig_01PvQYUmtVhkU2B2WKtaMQxL`, с `mcp_connections` = Tutu и
   `permitted_tools` (search_hotels, get_hotels_instructions,
   get_offer_details, create_checkout_link, fetch_resource).
3. **API-токен для запуска** — только в UI: claude.ai/code/routines →
   **Booking** → в блоке триггеров **Add trigger** → **API** → скопировать
   токен (показывается один раз) → в `cf_api.txt` строкой
   `BOOKING_FIRE_TOKEN=...`.
4. **Воркер**: маршрутизация grocery → booking → travel → shopping (жильё по
   началу слова: отел, гостиниц, квартир, коттедж, шале, лофт, жиль,
   посуточн, букинг, airbnb, санатор, турбаз…; «поезд и отель в Казань» уходит
   к жилью). Многозначные «забронируй/сними/арендуй» ведут к жилью только рядом
   со словом про ночлег (дом, домик, номер, комнат, ноч, сутк, выходн) и без
   «билет/столик/машин/деньг…». Выложено 2026-10-07, секреты
   `ROUTINE_TRIGGER_URL_BOOKING`, `ROUTINE_TRIGGER_TOKEN_BOOKING`. Раздел
   «🏡 Жильё» в шпаргалке «помощь»/«?», пауза — «включи жильё».
5. **Надзиратель**: booking добавлен в агенты «по событию» (живой промпт
   Guard и `routine-prompts/2-watchdog.txt`).
6. **Сайт**: карточка «Жильё» (домик с дымом из трубы; при работе горят окна и
   выпрыгивает ключ), рёбра от слушателя и надзирателя.
7. **Проверка**: прямой запуск роутины «коттедж под Казанью на выходные на 6
   человек» → ответ в группе за 74 с (Суточно 30, Авито 12 вариантов).

## 6.13 Несколько агентов в одном сообщении

«Закажи во вкусвилл завтрак на двоих. А ещё купи футбольный мяч. Завтра
хочу в Казань — найди отель» → одно «✅ Разобрал на 3 задачи: 🥕 … / 🛒 … /
🏡 …» и три агента параллельно. Как устроено (`planDispatch` в
`scripts/shopping-listener-worker.js`):
- сообщение режется на предложения (`. ! ? ;`, перевод строки) и по связкам
  «а ещё», «и ещё», «а также», «кроме того»;
- у каждого предложения свои агенты: ВкусВилл забирает предложение целиком
  («купи молоко и хлеб во вкусвилле» — только продукты); жильё и транспорт
  могут быть вместе («поезд и отель в Казань» → оба); «купи мяч и найди
  отель» → покупки + жильё;
- предложения без агента («Завтра я в Казани») — контекст для следующих,
  хвостовые («Нас будет четверо») — для последнего агента;
- каждому агенту уходит его часть + пометка «ты отвечаешь только за …, остальное
  делают другие» + всё сообщение как контекст (место/даты);
- если агент один — всё как раньше (текст целиком, «✅ Взял в работу: …»);
- пауза у каждого агента своя; голосовые разбираются так же.
Проверка (2026-10-07): 15 локальных сценариев + 34 фразы маршрутизации.
Голосовые (2026-10-08): Whisper слышал «вкус фил» и «этель» и диктовку одной
фразой через запятые — добавлены `initial_prompt` со словарём (ВкусВилл, Озон,
отель, Суточно, города), корни `вкусфил`/`фкусвил`/`этел`, «на два дня» как
слово про ночлег и разбиение по запятым внутри предложения (хвосты «у метро,
до 5000» остаются с предыдущей задачей; «купи молоко, хлеб во вкусвилле» —
целиком Продуктам).

## 6.14 ИИ-маршрутизатор — запасной путь, когда слов агента нет (2026-10-08)

Ключевые слова остаются главным путём (бесплатно, мгновенно). Если ни одно не совпало, но
сообщение похоже на просьбу («где переночевать в Твери», «подарок маме до 5000», «молока бы
на завтра»), слушатель один раз спрашивает модель Workers AI `@cf/meta/llama-3.3-70b-instruct-fp8-fast`
«кому это?» и запускает агентов по её ответу. В чат: «🧠 Слов агента не нашёл — понял по смыслу.»
+ обычное «✅ Взял в работу». Модель тоже умеет делить на несколько агентов.

1. Настраивать ничего не нужно: используется тот же binding `AI`, что и для Whisper (6.7).
   Отдельный ключ Anthropic API не нужен (Haiku потребовал бы платный API-ключ сверх подписки).
2. До модели не доходят: реплики короче 8 символов или из одного слова и болтовня из одних
   «спасибо/ок/понял…» (`SMALL_TALK_WORDS`). Не задача по мнению модели — слушатель молчит.
3. Предохранители: задача принимается при `confidence ≥ 0.7`; не больше 200 вопросов модели в
   сутки (счётчик `ai_router:<дата>` в KV); ошибка модели = как будто слов нет.
4. Голосовое: сначала слова, потом модель; не поняла и она — прежнее «не понял, кому».
5. Запуски от модели помечены в KV (`router: "ai"`) — надзиратель их повторяет так же.
6. Проверка без запуска агентов:
   `POST https://shopping-listener.lev-3d7.workers.dev/admin/route`, `Authorization: Bearer <WATCHDOG_ADMIN_TOKEN>`,
   тело `{"text": "…"}` → `{keywords: [...], ai: {plan, reason, raw}}`. Python urllib без
   заголовка `User-Agent` получает 403 от Cloudflare — ставить `User-Agent: curl/8`.
7. Проверено 2026-10-08: 12/12 фраз через модель верно (в т.ч. «вчера ездил в Тверь» и
   «как дела» → никому; «в Тверь, как добраться и где остановиться» → Поездки + Жильё).
   Стоимость: ≈ 15–20 «нейронов» на вопрос при бесплатных 10 000 в сутки.
8. Слова тоже расширены (2026-10-08): Поездки — «доехать», «добраться», «доберусь», «добираться»;
   Жильё — «остановиться», «ночлег», «ночёвка», «заселиться», «поселиться», «пожить». Шпаргалка
   и сообщение «не понял, кому» в голосовых обновлены. PDF-архитектура (стр. 1–4) и одностраничник
   показывают маршрутизатор (маркер «Workers AI» = Whisper + «кому это?»).

### 6.14.1 Слова + модель вместе: части без агента тоже разбираются (2026-10-24)

Было: модель спрашивали, только если слова не нашли **ни одного** агента. Поэтому «Я хочу
поехать завтра в Иркутск. Сними там отель. А на сегодня придумай ужин из мяса» уходило только
в Жильё: «сними… отель» совпало, а «поехать» и «ужин» в списках нет, их никто не разбирал.
Голосовое «…в Казань, забронирую билеты, найди там отель, а на сегодня закажи ужин на троих»
теряло ужин так же («закажи» не совпадает с корнем «заказ»).

Стало (`routeText` в воркере): сначала слова; если после них остались предложения или куски
без агента, похожие на просьбу (`untargetedParts`: те же правила, что в 6.14 п. 2), модель
смотрит всё сообщение, и её агенты **добавляются** к найденным по словам. Найденные по словам
агенты не меняются и не удаляются. В чат: «🧠 Часть задач понял по смыслу.» + список задач.
Запуски помечены `router: "mixed"`.

- Слова в списки не добавлялись намеренно: формулировки всё равно будут ускользать, модель их ловит.
- `/admin/route` теперь возвращает `{keywords, untargeted, router, reason, plan: [{target, shown}]}`.
- Проверено 2026-10-24: оба кейса выше → Поездки + Жильё + ВкусВилл; «отель в Сочи… едем с
  детьми» и «найди наушники. Вчера старые сломались» — без лишних агентов; «поезд в Питер.
  Хочу заодно сходить в Эрмитаж» → модель добавила ещё и Рядом (пограничный случай, безвредно).
- Деплой только кода, без трогания секретов: `PUT …/workers/scripts/shopping-listener/content` (см. 6.6).

## 6.15 MCP на своём VPS: 2ГИС и Aviasales; агент «Рядом» (2026-10-14)

> **2026-11-17 — 2ГИС заменён на OpenStreetMap.** Демо-ключ истёк 13.11.
> «Рядом» и шаг «метро/центр» в «Жильё» переведены на Nominatim: новые
> инструменты раннера `osm_geocode`, `osm_reverse`, `osm_search` (поиск POI
> рамкой viewbox, дедуп, сортировка по расстоянию, walk_min, opening_hours/
> phone/website/cuisine из extratags, ссылки osm.org, 3 попытки с паузой).
> Рейтингов/отзывов в OSM нет, маршрут — ссылка osm.org/directions (foot).
> Сервис `mcp-2gis` 18.11 остановлен, а затем полностью удалён с VPS (unit,
> `/opt/mcp/2gis`, `/etc/mcp/2gis.env`, маршрут 2gis в Caddyfile),
> воркер больше не проверяет ключ 2ГИС по cron. Overpass API с VPS перегружен/
> недоступен, поэтому выбран Nominatim. Возврат к 2ГИС — платный ключ и
> переустановка `2gis/2gis-mcp` по инструкции ниже + старые промпты из git.

**VPS** <VPS_HOST> (Ubuntu 24.04, 1 CPU / 1 ГБ / ~0,5 ГБ свободно). Адрес, hostname и доступ — в локальном `vps.local.md` (занесён в `.gitignore`; шаблон — `vps.local.example.md`). SSH:
`ssh -i <SSH_KEY> -o UserKnownHostsFile=<путь к known_hosts> root@<VPS_HOST>`
(в Git Bash ssh ищет known_hosts не там — путь указывать явно; ufw LIMIT на 22 — частые
подключения подряд временно режутся).

1. Установлено: Node.js 22 (архив nodejs.org → `/opt/node`, ссылки в `/usr/local/bin`), Caddy
   (apt-репозиторий Cloudsmith). Пользователь `mcp` без шелла, всё в `/opt/mcp`:
   - `2gis` — официальный `github.com/2gis/2gis-mcp` (проприетарная лицензия 2ГИС, только stdio):
     `npm ci && npm run build && npm prune --omit=dev`; ключи `MAPGL_API_KEY`, `ROUTING_API_KEY`
     (один и тот же демо-ключ) в `/etc/mcp/2gis.env`;
   - `avia` — `@theyahia/travelpayouts-mcp@2.0.1` (MIT, stdio). Обычный `npm install` падает
     (лишний vitest в dependencies) — ставится `npm pack` + распаковка + `npm install --omit=dev`
     с двумя зависимостями. **Локальный патч** (бэкап `*.js.orig`): `/aviasales/v3/calendar` и
     `/aviasales/v3/autocomplete` у Travelpayouts не существуют (404) → `grouped_prices?group_by=
     departure_at` и `autocomplete.travelpayouts.com/places2`. Скрипт патча — повторить при
     переустановке. Токен `TRAVELPAYOUTS_TOKEN` в `/etc/mcp/avia.env`;
   - `gw` — `supergateway@4.1.0`: stdio → Streamable HTTP, `--stateful --sessionTimeout 300000`.
2. systemd: `mcp-2gis` (порт 8101), `mcp-avia` (8102), `MemoryMax=300M`, `ProtectSystem=strict`.
   `systemctl status mcp-2gis mcp-avia`, логи — `journalctl -u mcp-2gis`.
3. Caddy: `<VPS_HOSTNAME>` (Let's Encrypt сам), пути `/<MCP_PATH_SECRET>/2gis/*` и
   `/<MCP_PATH_SECRET>/avia/*` → порты; всё прочее — 404. Секрет пути — `MCP_PATH_SECRET` в
   `cf_api.txt` (это и есть защита коннекторов — адреса никому не показывать). ufw: 80, 443.
4. Ключи: 2ГИС — platform.2gis.ru, **демо-ключ на 30 дней (выдан 14.10, до 13.11)**;
   Travelpayouts — регистрация с «проектом» (бот/сайт), токен в «Разработчикам API».
   В `cf_api.txt`: `DGIS_API_KEY`, `TRAVELPAYOUTS_TOKEN`.
5. Коннекторы claude.ai: `2GIS` (uuid c7f48425-…) и `Aviasales` (uuid 86821644-…) — URL
   `https://<VPS_HOSTNAME>/<секрет>/{2gis|avia}/mcp`, без авторизации.
6. Агенты:
   - **Nearby** (`trig_01UJUCCTwvNCtuB4x5BT9aTH`, промпт `routine-prompts/7-nearby.txt`,
     ключ 2ГИС в промпте вместо `__DGIS_API_KEY__`): 2GIS — search_poi, geocode,
     reverse_geocode, calculate_route; рейтинг/отзывы/часы — прямой запрос
     `catalog.api.2gis.com/3.0/items/byid` (MCP отдаёт только название/адрес/рубрики).
     Тест 14.10: «кофейня рядом с метро Чистые пруды» → топ-5 с рейтингом и минутами пешком, 69 с.
   - **Travel**: + Aviasales (get_calendar_prices, get_cheapest_month, search_flights_prices,
     lookup_cities, lookup_airports) — строка «📉 дешевле всего {дата}», выбор даты по календарю.
   - **Booking**: + 2GIS (geocode, search_poi, calculate_route) — «🚇 станция — N мин пешком»,
     отсев по «у метро / в центре».
   - **Guard**: nearby — агент «по событию» («включи рядом»).
7. Слушатель: слова «Рядом» — места (кафе, ресторан, кофейня, аптека, банкомат, заправка, бар,
   музей, поесть/пообедать, столик) сильнее жилья и покупок; близость («рядом», «поблизости»,
   «ближайший») — только без слов других агентов. Геопозиция/место в чате → KV `loc:<chat>` на
   3 часа → поле `location` в запуске «Рядом». Секреты `ROUTINE_TRIGGER_URL_NEARBY`,
   `ROUTINE_TRIGGER_TOKEN_NEARBY`, `DGIS_API_KEY`.
8. Ежедневный cron слушателя (09:00 МСК) дополнительно: разовые напоминания (`REMINDERS`;
   10.11 — «13 ноября кончается демо-ключ 2ГИС») и проверка ключа 2ГИС (не работает — одно
   предупреждение в чат, повтор не чаще раза в 3 дня). Проверка без отправки:
   `POST /admin/2gis`, `POST /admin/reminders {"date":"2026-11-10"}`.
9. Сайт и презентации: карточка «Рядом» (карта с булавкой), PDF — 7 агентов, источник
   «2ГИС · Aviasales MCP (VPS)».

## 7. AI Agent Live Visualization (отдельная локальная демка, не Telegram)

Полный дизайн — `docs/plans/2026-08-26-ai-agent-visualization-design.md`,
исходная спецификация — `AI_Agent_Visualization_Instruction.docx` в корне
репозитория. Код — `ai-agent-live/`, подробный README там же.

В отличие от разделов 1-6, никак не связана с Telegram/Routines/Sheets —
локальный FastAPI-бэкенд + React-фронтенд, показывающий realtime-граф
выполнения мультиагентного workflow (Supervisor → Researcher ∥ Analyst →
Reviewer → Writer).

1. Backend: Python 3.11+, `pip install -r ai-agent-live/backend/requirements.txt`,
   скопировать `.env.example` → `.env` (по умолчанию `MOCK_MODE=true` —
   работает без API-ключа)
2. Frontend: нужен **Node.js 18+** — на машине, где проектировался этот
   раздел, Node не был установлен вообще; поставить перед первым запуском
   (`winget install OpenJS.NodeJS.LTS` на Windows, либо nodejs.org)
3. Запуск: `ai-agent-live/start_windows.bat` (или `start_mac_linux.sh`) из
   корня `ai-agent-live/`, либо вручную backend/frontend в двух терминалах
   — см. README там же
4. Открыть `http://127.0.0.1:5173`, нажать **Start Demo** — должен пройти
   полный workflow за ~10-20 секунд без единого внешнего API-ключа
5. Известные ограничения (LangGraph не установлен из-за SSL-ошибки
   pip в этом окружении, frontend не смок-тестирован при написании) — см.
   README `ai-agent-live/README.md`, раздел «Известные ограничения»

## 7.1 Вкладка «Мои агенты» (онлайн + история реальных агентов)

Дизайн — `docs/plans/2026-10-04-my-agents-dashboard-design.md`. Вкладка
открывается по умолчанию в `ai-agent-live` и читает тот же Google Sheets-лог,
что и надзиратель (раздел 2). Внутренние рассуждения агентов не видны —
только старт, итог и короткие подробности (`detail`).

**Локально (уже сделано на этой машине):** в `ai-agent-live/backend/.env`
дописаны `SHEETS_LOG_URL` и `SHEETS_LOG_TOKEN` (значения из `sheets_api.txt`).
На другой машине — дописать их так же и перезапустить `start_windows.bat`.

**Ручные шаги (один раз):**

1. **Apps Script — новая версия кода.**
   1. Открыть Google-таблицу с логом → меню **Расширения** (Extensions) →
      **Apps Script**.
   2. Выделить весь код в `Code.gs`, удалить, вставить содержимое
      `scripts/log-sheet.gs` из репозитория → **Ctrl+S**.
   3. Справа вверху **Начать развертывание** (Deploy) → **Управление
      развертываниями** (Manage deployments).
   4. У существующего развёртывания нажать ✏️ (**Изменить** / Edit) →
      поле **Версия** (Version) → **Новая версия** (New version) →
      **Начать развертывание** (Deploy).
   5. URL не меняется — `sheets_api.txt` и переменные Routine трогать не нужно.
      ⚠ Не нажимайте **New deployment** — это создаст новый URL.
2. **Шапка таблицы.** С версии скрипта 3 недостающие заголовки (`detail`,
   `run_id`, `reply` в D1/E1/F1) скрипт дописывает сам при первой записи.
   **Проверка, что развёрнута нужная версия** (ничего не пишет в таблицу):
   открыть в браузере `<SHEETS_LOG_URL>?ping=1` → должно быть `{"version":3}`.
   `{"error":"unauthorized"}` = всё ещё старая версия, повторить шаг 1.
   Колонка `reply` — точный текст ответа агента в Telegram; вкладка показывает
   его пузырём «как в Telegram» после успешного запуска и при наведении.
3. **Промпты 4 Routine.** Для каждого агента: claude.ai/code/routines →
   открыть Routine → **Edit** → заменить текст промпта целиком на блок
   «Финальный текст промпта» из его дизайн-документа → **Save**:
   - **Daily Digest Bank News** (`news-digest`) — `docs/plans/2026-08-18-news-digest-agent-design.md`
     (⚠ в живом промпте токен бота вписан текстом, переменной `TELEGRAM_BOT_TOKEN`
     в его окружении нет — при замене подставить токен вместо `${TELEGRAM_BOT_TOKEN}`)
   - **Guard** (`watchdog`) — `docs/plans/2026-08-18-watchdog-agent-design.md`
   - **Shopping** — `docs/plans/2026-08-20-shopping-agent-design.md`
   - **Grocery** — `docs/plans/2026-09-17-grocery-agent-design.md`

   ✅ 2026-10-04 все 4 промпта обновлены Claude через API Routines
   (`RemoteTrigger update`, меняется только текст промпта — расписание, окружение
   и коннекторы сохраняются), вручную вставлять не нужно.
4. **Проверка.** Запустить `ai-agent-live/start_windows.bat`, открыть вкладку
   «Мои агенты», затем у Routine `news-digest` нажать **Run now**. В течение
   ~30 с карточка «Новости» должна показать «работает…» с таймером, а после
   завершения — вспышку и подробности в ленте. В таблице — две строки с
   одинаковым `run_id` (`started` и `success`).

**Демо анимаций без реальных агентов:** `http://127.0.0.1:5173/?mock=1` —
каждые ~10 с фиктивный запуск случайного агента (в таблицу ничего не пишет).

**Если вкладка пишет «нет связи с логом»:** проверить окно «AI Agent Live -
backend» на ошибки; `SSL: CERTIFICATE_VERIFY_FAILED` уже обойдён (backend
берёт сертификаты из хранилища Windows — антивирус на этой машине
подменяет TLS-сертификаты).

### 7.1.1 Раскладка, перетаскивание и проигрывание (2026-10-07)
- Схема на один экран: Лев сверху, Слушатель по центру, агенты по бокам (2+2),
  Новости и Надзиратель снизу; расписания — строкой на их карточках. Надзиратель
  связан со слушателем (пауза/повтор идут через `/admin`), а не с каждым агентом —
  так линии не пересекаются. Холст заново вписывает схему при любом изменении размера.
- Карточки двигаются мышкой и пальцем; линии сами цепляются за ближнюю сторону
  (`ParticleEdge.tsx`). Позиции — в localStorage браузера (`ma-positions-v2`),
  кнопка «↺ как было» сбрасывает.
- Проигрывание (`useReplay.ts`): пустые промежутки пролетают (~12 с на период),
  моменты работы — медленно (не быстрее 20×, ≈3 с на минуту работы): карточка
  «работает» с шагами, светится линия, в конце — вспышка и ответ.
- Баг «карточки пропадают / пустой холст после проигрывания»: React Flow
  пересобирал узлы без размеров и ставил им `visibility: hidden`; размеры теперь
  хранятся в `MyAgentsView.tsx` и передаются в узлы.
- Проверка: headless Edge через CDP (скрипты в scratchpad сессии) — неделя
  проигрывается ~70 с, после конца все 8 узлов видимы; drag мышью и touch.

## 7.2 Публичный сайт «Мои агенты» (GitHub Pages, вход по паролю)

**Адрес:** https://lereactor.github.io/agents-live/ — репозиторий `Lereactor/agents-live`
(публичный, в нём только собранный сайт). Пароль — у владельца (не в git).

Как устроено: на GitHub Pages нет сервера, поэтому браузер сам читает журнал из
Apps Script (тот отдаёт CORS-заголовки). Адрес журнала и ключ зашифрованы паролем
сайта (PBKDF2-SHA256 600 000 итераций → AES-GCM) в `config.enc.json`; без пароля в
опубликованных файлах их нет. После входа «запомнить на этом устройстве» хранит их
в браузере; кнопка «выйти» (справа внизу) забывает. Вкладки «Демо» на сайте нет.

**Пересобрать и выложить** (после изменений во фронтенде или смены пароля):
```
cd ai-agent-live/frontend
SITE_PASSWORD=<пароль> node scripts/build-site.mjs --deploy
```
Берёт `SHEETS_SITE_URL` и `SHEETS_SITE_READ_TOKEN` из `sheets_api.txt`. Выкладка —
`git push -f` в `Lereactor/agents-live` (вход в GitHub — сохранённый в Git Credential
Manager). При смене пароля все устройства попросят его заново только после «выйти».

**Сейчас (2026-10-04) сайт временно читает журнал ключом агентов** — у Claude нет
доступа к Google, а Apps Script v4 с ключом только-для-чтения требует ручного шага.
Чтобы перевести на ключ только для чтения (рекомендуется):
1. Таблица журнала → **Расширения** → **Apps Script** → в `Code.gs` вставить
   `scripts/log-sheet.gs` (версия 4, `VERSION = 4`) → **Ctrl+S**.
2. ⚙ **Настройки проекта** → **Свойства скрипта** → **Изменить свойства скрипта** →
   **Добавить свойство**: `READ_TOKEN` = значение `READ_TOKEN_PENDING` из
   `sheets_api.txt` → **Сохранить свойства скрипта**.
3. **Начать развертывание** → **Новое развертывание** → ⚙ → **Веб-приложение** →
   «От моего имени», доступ «Все» → **Начать развертывание** → скопировать URL.
4. В `sheets_api.txt`: `SHEETS_SITE_URL=<новый URL>`,
   `SHEETS_SITE_READ_TOKEN=<значение READ_TOKEN_PENDING>`; пересобрать сайт (выше).
   Агенты не затрагиваются — они пишут через своё развёртывание.

## 8. Презентация «Персональные ассистенты» (одна страница, PDF)

`docs/Персональные-ассистенты.pdf` — одностраничник для показа как готового продукта
(архитектура, пример «одно голосовое — четыре агента», техника). Без личных данных и
ключей. Пересобрать после изменений:

1. Отредактировать `docs/source/onepager.py` (reportlab, шрифт Segoe UI).
2. В папке репозитория: `python docs/source/onepager.py "docs/Персональные-ассистенты.pdf"`.

### 8.1 Архитектура и расход токенов (4 страницы, PDF)

`docs/Архитектура-ассистентов.pdf`: 1) где что находится (Telegram, Cloudflare, облако
Anthropic, источники, Google, GitHub, ваш ПК) и связи; 2) путь сообщения — где слушатель
отсекает бесплатно, где агент отказывается сам, где тратятся токены Claude / Whisper /
Apify; 3) кто и когда обращается к AI + разбор реального запуска «Жильё» (12 шагов,
146 с; размеры кусков контекста — из журнала запуска, токены — оценка); 4) один управляющий
агент или команда агентов: схемы обоих вариантов, экономия на сообщении из 4 дел (оценка:
≈−60 % токенов, ≈−70 % времени), таблица критериев, вывод и следующие шаги.
Пересобрать: `python docs/source/architecture.py "docs/Архитектура-ассистентов.pdf"`.


## 9. Переезд на другой аккаунт Claude (2026-11-03)

Routines, их окружение, коннекторы claude.ai и API-токены запуска живут **в аккаунте
Claude**. При смене аккаунта (`/login` на другой) агенты молча перестают отвечать:
Telegram-вебхук и воркер работают, но `fire` уходит в Routines старого аккаунта.
Не зависят от аккаунта: бот, воркер Cloudflare (KV, Workers AI), лог в Google Sheets,
VPS с 2ГИС/Aviasales, Apify, сайт на GitHub Pages.

Как диагностировать: `RemoteTrigger list` в новом аккаунте пустой, `get` старого id → 404.

Как восстановить (так сделано 2026-11-03):
1. **Промпты.** Самые свежие живые версии (с ключами) — в истории прошлых сессий Claude
   Code (`~/.claude/projects/C--Claude-Agents/*.jsonl`, ответы `RemoteTrigger get/list`);
   локальные `routine-prompts/*.txt` — с заглушками `__…__`.
2. **Routines** — через `RemoteTrigger create` с **настоящим** `environment_id` (`env_…`,
   см. 9.1 — `"default"` НЕ работает). Переменных окружения в новом аккаунте нет, поэтому
   `TELEGRAM_BOT_TOKEN`, `SHEETS_LOG_URL`, `SHEETS_LOG_TOKEN` подставлены прямо в промпты.
   Расписания: News `0 5 * * *`, Guard `0 0,6,12,18 * * *`. Новые id — в `cf_api.txt`
   (`NEW_TRIG_*`).
3. **Коннекторы (вручную).** claude.ai/customize/connectors → **Add custom connector**,
   названия ровно такие: `Vkusvill` (`https://mcp.vkusvill.ru/mcp`), `Tutu`
   (`https://mcp.tutu.ru/mcp`), `2GIS` и `Aviasales` (адреса VPS с `MCP_PATH_SECRET`, см. 6.15).
4. **UUID коннекторов** — создать временную Routine без `mcp_connections`: к ней цепляются
   все коннекторы аккаунта (так появилась `zz-probe (можно удалить)`, выключена). Затем
   `RemoteTrigger update` каждой Routine с её `mcp_connections` + `permitted_tools`
   (списки — как в 6.6, 6.9, 6.12, 6.15).
5. **API-токены (вручную).** claude.ai/code/routines → Routine → **Add trigger** → **API** →
   скопировать токен (показывается один раз) → в `cf_api.txt` (`Shopping-token=…` и т.д.).
6. **Воркер.** Секреты `ROUTINE_TRIGGER_URL_*` / `ROUTINE_TRIGGER_TOKEN_*` — через
   `PUT …/workers/scripts/shopping-listener/secrets`. Исключение: `ROUTINE_TRIGGER_URL`
   (покупки) — это `plain_text`-привязка, `/secrets` отвечает «Binding name already in use»;
   меняется через `PATCH …/settings` (multipart `settings`), где остальные секреты
   передаются как `{"type":"inherit","name":…}`, а AI и KV — как есть из `GET …/settings`.
7. **Проверка** — фраза каждому агенту в группе (см. 6.4, 6.6, 6.9, 6.12, 6.15) и
   `RemoteTrigger list_runs` по каждой Routine. Пустой `list_runs` — ещё не «всё ок»:
   смотри `last_run.failure_reason` в `RemoteTrigger get`.

### 9.1. Инцидент 2026-11-04: агенты молчат после переезда (`environment_id: "default"`)

Симптом: сообщение в группу — ни ответа агента, ни ack; сайт пуст (последняя строка
лога — 30.10). Telegram-вебхук и воркер в порядке. `?debug=1` на воркере показал ответ
fire: `400 session_config_rejected`; у всех Routines `last_run.failure_reason =
ROUTINE_RUN_FAILURE_REASON_CONFIG_REJECTED`, `list_runs` пустой (сессия не создаётся).

Причина: `environment_id: "default"` принимается при `create`, но при запуске не
разрешается в окружение. Настоящий несуществующий id отклоняется сразу
(`environment_not_found`), а `"default"` — нет, поэтому ошибка всплыла только на запуске.

Исправление (без интерфейса):
- Окружения аккаунта: `GET https://api.anthropic.com/v1/environment_providers` с
  OAuth-токеном Claude Code (`~/.claude/.credentials.json` → `claudeAiOauth.accessToken`),
  заголовки `anthropic-version: 2023-06-01`, `anthropic-beta: ccr-byoc-2025-07-29`,
  `x-organization-uuid` (из `~/.claude.json` → `oauthAccount.organizationUuid`).
- Создано окружение `agents` (`env_013VjF1a8BHdsK1PYRibaYYK`):
  `POST …/v1/environment_providers/cloud/create`. `network_access: "unrestricted"` API
  молча игнорирует (остаётся `restricted`), поэтому сеть открыта белым списком
  `allowed_hosts` (`POST …/v1/environment_providers/{id}`, тело без `kind`):
  api.telegram.org, script.google.com, script.googleusercontent.com, api.apify.com,
  sutochno.ru, *.2gis.*, catalog.api.2gis.com, shopping-listener…workers.dev, travelpayouts,
  sslip-адрес VPS и др. Новый внешний сайт в промпте агента → добавить его хост сюда.
- Всем 7 Routines `RemoteTrigger update` с **полным** `job_config` (сменён только
  `ccr.environment_id`). ⚠️ Частичное `{"job_config":{"ccr":{"environment_id":…}}}`
  **стирает промпт** (events становятся пустыми) — так случилось с News, восстановлено из
  копии `list`. Перед массовым update всегда сохраняй вывод `RemoteTrigger list`.
- Проверено: Travel и Booking ответили на «Сочи» в группе, лог пишется, сайт видит строки.

## 10. Полный отказ от Claude: агенты переехали на собственный раннер (Kimi/Moonshot), 2026-11-06

Инцидент 2026-11-04..06: Anthropic отрезал регион (`api.anthropic.com` → 403
«Request not allowed» даже без авторизации, `claude.ai` → редирект на
`/app-unavailable-in-region`), облачные Routines перестали выполняться
(последний запуск — 04.11 09:15 МСК), OAuth-токен не обновляется. Все 7
Routines, их окружение и коннекторы — недоступны. Решение: мозги агентов
перенесены с Claude Routines на **собственный раннер** на нашем VPS +
LLM API Moonshot (Kimi). Региональный блок на Moonshot отсутствует (проверено
с домашней сети и с VPS: 401 без ключа = endpoint жив).

**Что НЕ изменилось:** Telegram-бот и слушатель (Cloudflare Worker: ключевые
слова, Whisper, ИИ-маршрутизатор, паузы, KV-дедуп, Apify/2ГИС-cron), лог в
Google Sheets (и дашборд, и сайт на нём), VPS с MCP 2ГИС/Aviasales, Apify.
Все они и раньше не зависели от Anthropic.

**Что изменилось:**
- Вместо 7 Routines — один **раннер** (`runner/index.js`, Node 22 без
  зависимостей) на VPS: `127.0.0.1:8200`, systemd `agents-runner`, наружу
  через Caddy `https://<VPS_HOSTNAME>/<AGENTS_PATH_SECRET>/agents/*`
  (секрет — в `cf_api.txt`).
- Слушатель вместо `fire` в Anthropic шлёт `POST {agent, ...}` на
  `RUNNER_URL` с `Authorization: Bearer RUNNER_TOKEN` (секреты воркера
  `RUNNER_URL`/`RUNNER_TOKEN`; старые `ROUTINE_TRIGGER_*` больше не нужны).
- Расписание (news по воскресеньям 05:00 UTC, watchdog каждые 6 ч) — **cron на VPS**.
  Пользовательское время по умолчанию — Москва UTC+3: news в 08:00 МСК по воскресеньям,
  топ-7 за неделю; ежедневный отчёт watchdog в 09:00 МСК. Часовой пояс самого VPS —
  Новосибирск UTC+7: те же задачи запускаются в 12:00 по воскресеньям и в 1,7,13,19 местного
  времени; пометки `# agents-cron` в `crontab -l`.
- Промпты агентов — `runner/prompts/*.md` (адаптированы под инструменты
  раннера; секреты подставляются раннером по плейсхолдерам `__…__`).
- LLM: Moonshot API (`MOONSHOT_BASE_URL`, `MOONSHOT_MODEL`, ключ —
  `MOONSHOT_API_KEY` в `/etc/agents/runner.env`). Нужен свой ключ:
  platform.moonshot.ai → API Keys. Это отдельная поминутная оплата
  (подписка Kimi Code сюда не входит).
  **С 2026-11-17 LLM ходит через прокси в слушателе:** с VPS
  `api.moonshot.ai` перестал отвечать (таймаут до Cloudflare IP, все агенты
  падали с `fetch failed`), поэтому `MOONSHOT_BASE_URL` на VPS =
  `https://shopping-listener.lev-3d7.workers.dev/llm`. Маршрут
  `POST /llm/chat/completions` в воркере требует заголовок
  `X-Runner-Token: <RUNNER_TOKEN>` (раннер шлёт его автоматически), ключ
  Moonshot проходит сквозняком в `Authorization`, воркер его не хранит.
  Возврат на прямой путь: вернуть `MOONSHOT_BASE_URL=https://api.moonshot.ai/v1`
  и перезапустить `agents-runner`. В `cf_api.txt` исторически три разных
  `RUNNER_TOKEN` — рабочий последний (совпадает с `/etc/agents/runner.env`).
- **Деплой воркера — через GitHub Actions** (`.github/workflows/deploy-worker.yml`):
  пуш изменений `scripts/shopping-listener-worker.js` в main (или ручной
  workflow_dispatch) обновляет код воркера и секрет `APIFY_TOKEN` с серверов
  GitHub — api.cloudflare.com бывает недоступен и с VPS, и с домашнего ПК.
  Секреты репозитория: `CF_API_TOKEN`, `CF_ACCOUNT_ID`, `APIFY_TOKEN`.
  18.11.2026 Apify отозвал все токены (инцидент безопасности) — токен заменён
  в `cf_api.txt`, `/etc/agents/runner.env` и воркере, «Покупки» проверены вживую.

**Инструменты, которые видит модель** (реализация в `runner/index.js`):
- `log(status, detail)` — лог Sheets; RUN_ID/время подставляются
  автоматически, итоговый log обязателен (раннер дозаписывает сам, если
  модель забыла);
- `send_reply(text)` — ответ в чат; **идёт через слушатель**
  (`POST /admin/runner-tg` с Bearer `RUNNER_TOKEN`), потому что с VPS
  Telegram API недоступен (датацентр заблокирован Telegram'ом, проверено:
  таймаут по IPv4 и IPv6). Слушатель — единственный рабочий путь к Telegram;
- `http(method, url, headers, body)` — Apify, Суточно,
  админка слушателя и любые API;
- `mcp(server, tool, arguments)` — серверы: `vkusvill`, `tutu` (публичные
  URL), `avia` (localhost:8102 на том же VPS); `dgis` отключён 17.11.2026;
- `osm_geocode(query)`, `osm_reverse(lat,lng)`, `osm_search(query,lat,lng,radius)`
  — OpenStreetMap/Nominatim для «Рядом» и «Жильё» (замена 2ГИС, см. 6.15);
- `web_search(query)` — DuckDuckGo без ключа (html.duckduckgo.com,
  запасной lite.duckduckgo.com); используется агентом Новостей;
- `read_log(hours)` — лог Sheets для надзирателя (не сырым HTTP — инструмент
  сам режет окно и жмёт поля);
- фото (photo_file_id) раннер скачивает через слушатель и передаёт модели
  как изображение (Kimi K2 — с vision).

**Деплой/обновление раннера** (код + промпты одним архивом, один SSH-заход —
ufw режет частые подключения):
```
cd <репозиторий>
tar czf /tmp/agents.tgz -C runner .
scp через base64 в один ssh: распаковать в /opt/agents, затем
systemctl restart agents-runner
```
Полный пример — в истории коммита 2026-11-06 (скрипт из base64-архива:
env → /etc/agents/runner.env (chmod 600), unit → /etc/systemd/system,
Caddyfile — полная перезапись известным содержимым + reload).
Логи: `journalctl -u agents-runner -f`. Health: `curl 127.0.0.1:8200/health`.

**Ключ Moonshot (единственное, что нужно вручную):**
1. platform.moonshot.ai → залогиниться → API Keys → создать ключ, пополнить
   баланс (порядка $5 хватает надолго: агенты — единицы запусков в сутки).
2. На VPS: вписать ключ в `/etc/agents/runner.env` (`MOONSHOT_API_KEY=...`),
   `MOCK_MODE=false`, при желании поправить `MOONSHOT_MODEL`
   (список моделей: `curl -H "Authorization: Bearer $KEY" https://api.moonshot.ai/v1/models`).
3. `systemctl restart agents-runner`, затем проверка каждого агент фразой
   из разделов 6.4–6.15 (они не изменились).

**Проверка без ключа (mock-режим):** `MOCK_MODE=true` в env — раннер пишет
в лог и шлёт заглушки без LLM. Интеграционный тест: подбросить слушателю фейковый
Telegram-апдейт (`POST` JSON `{"update_id":…,"message":{…,"text":"вкусвилл, купи молоко"}}`
на `https://shopping-listener.lev-3d7.workers.dev/`, заголовок `User-Agent: curl/8`)
→ ack в чате, строки `started`/`success` в Sheets, mock-ответ в группе.

**Надзиратель** работает как раньше: cron VPS → раннер (watchdog), паузы/повторы
через `/admin/*` слушателя (промпт `runner/prompts/watchdog.md` использует
тот же `WATCHDOG_ADMIN_TOKEN` через `__WATCHDOG_ADMIN_TOKEN__`).
Детект «зависшего запуска» — по логу Sheets, как и раньше.

**Как добавить нового агента:**
1. `runner/prompts/<agent>.md` — промпт (см. соседние как образец);
2. имя в массив `AGENTS` в `runner/index.js`;
3. (опционально) триггер-слова и маршрутизация в `scripts/shopping-listener-worker.js`;
4. перезапуск раннера + редеплой воркера (см. 6.6: код через `/content`,
   секреты не трогать).

**Известные ограничения:**
- `web_search` — цепочка DuckDuckGo html → DDG lite → **Bing** (DDG после
  нескольких запросов начинает отдавать 202-заглушку с датацентровых IP, Bing
  стабилен; ссылки-редиректы `/ck/a` раннер раскодирует сам). Если пусто везде —
  агент Новостей честно пишет об ошибке в группу.
- Один запуск = до 30 шагов / 9 минут (лимиты в `RUN_MAX_STEPS`/`RUN_DEADLINE_MS`).
- Расходы на LLM прозрачно видны в кабинете Moonshot; при желании лимиты
  ставятся там же.


## 11. Актуальный релиз: документы, напоминания, uptime и MCP для Kimi Code (2026-11-19)

Этот раздел — актуальное операционное состояние. Разделы 1–9 сохранены как история внедрения Claude Code Routines; production больше не использует Anthropic. Раздел 10 описывает переезд на Kimi, но канонический код runner теперь находится в `scripts/vps/`, а не в `runner/`.

### 11.1 Что проверено в production

- Runner: `mock=false`, модель `kimi-k3`, 9 агентов: прежние 7 + `documents` и `reminders`.
- Документ: настоящий Telegram `file_id` → Worker `getFile` → Runner → извлечение текста → Kimi → Telegram, итог `success` в Sheets.
- Документ без отдельного слова «почитай» не запускает LLM: Worker отвечает подсказкой, как запустить чтение. Текст документа, контрольная строка и ответ отсутствуют в сериализованных строках Sheets; записываются только технические статусы.
- Напоминание создано Kimi и доставлено cron-планировщиком; «мои напоминания» прошло полный Worker → Runner → Kimi → Telegram путь.
- Uptime проверен реальными FAIL/FAIL/OK: два сбоя подряд вызывают один алерт, восстановление — одно сообщение. Тестовый HTTP-процесс после проверки остановлен.
- Worker, Runner и сайт доступны; `/status.json` показывает все 9 агентов, 3 сервиса и очередь напоминаний.
- Context7 и DeepWiki вызваны в Kimi Code на реальных библиотеке React и репозитории `facebook/react`.

### 11.2 Документы: как пользоваться и как устроено

Пользователь прикрепляет файл с подписью «почитай» или «почитай, какие сроки и штрафы?». Можно отправить такой вопрос текстовым reply на ранее приложенный документ. Отправка файла без триггера не запускает LLM: Worker отвечает подсказкой, как запустить чтение.

- Форматы: PDF, DOCX, TXT, MD, CSV, JSON, HTML/HTM, RTF.
- Размер: до 10 МБ; текст: первые 100 000 символов. PDF получает метки `[Страница N]`.
- Сканированные документы без текстового слоя не поддерживаются: OCR не установлен.
- `pdf-parse@2.4.5` и `mammoth@1.13.0` зафиксированы в `scripts/vps/package.json` и lockfile.
- Текст извлекается в памяти, временные файлы с документами не создаются.
- Агент видит только `log` и `send_reply`. Внешние HTTP/MCP/search ему недоступны.
- Текст документа и ответ в Sheets не пишутся. `detail` принудительно заменяется на «Документ получен» / «Обработка документа» / «Документ обработан» или техническую ошибку, `reply` пустой.

Код: обработка Telegram и ограничение размера — `scripts/shopping-listener-worker.js`; загрузка и LLM — `scripts/vps/runner-index.js`; форматы — `scripts/vps/document-text.js`; сценарий — `scripts/vps/prompts/documents.md`.

### 11.3 Напоминания

Команды: «напомни завтра в 15:00 позвонить», «напомни через 10 минут…», «мои напоминания», «отмени напоминание <id>».

Kimi преобразует фразу в ISO-время с часовым поясом (по умолчанию Москва, Europe/Moscow UTC+3). Хранилище — `/var/lib/agents/reminders.json`, файлы `0600`, блокировка от параллельных записей, изоляция списков и отмены по `chat_id`. Текст — до 500 символов, срок — в будущем и не более чем через 5 лет.

Cron на VPS запускает `reminders-deliver.js` каждую минуту. Доставка идёт через Worker `/admin/runner-tg`, LLM не вызывается. После ошибки Telegram задача остаётся `pending` и повторяется на следующем цикле; доставленные и отменённые задачи удаляются из активного списка, история хранится 7 дней.

В systemd runner обязательно `ReadWritePaths=/opt/agents /var/lib/agents`. Node вызывается как `/usr/local/bin/node` — `/usr/bin/node` на сервере нет.

### 11.4 Uptime и публичный статус

`scripts/vps/uptime.js` по cron каждые 5 минут проверяет:

1. Cloudflare Worker;
2. внешний health URL Runner;
3. https://lereactor.github.io/agents-live/.

Сбой засчитывается при статусе не 200 или сетевой ошибке. Алерт отправляется после двух подряд сбоев, повторные алерты во время того же outage не рассылаются. После восстановления приходит одно сообщение. Успешные циклы в Sheets не пишутся и LLM не вызывают.

Состояние — `/var/lib/agents/uptime.json`. `RUNNER_HEALTH_URL` задаётся только в `/etc/agents/runner.env`; секретный путь не хранится в git. Если переменной нет, локальный fallback — `http://127.0.0.1:8200/health` (для внешней проверки на production переменная обязательна).

`GET https://shopping-listener.lev-3d7.workers.dev/status.json` публичен и разрешает CORS. Ответ содержит только `ok`, время, модель, имена агентов, технические статусы сервисов, паузы и количество pending-напоминаний. Текстов чатов/документов, секретов и служебных URL там нет. Сайт обновляет эту полосу каждые 30 секунд.

Карточка Uptime и её подробная панель используют тот же живой снимок: показывают число доступных сервисов, HTTP-результат каждого и московское время последней проверки. Пустые KPI запусков, график за 30 дней и список «запусков пока не было» для Uptime не используются. Общая история поясняет, что успешные проверки туда намеренно не пишутся; повторный опрос `/status.json` не создаёт строк в Sheets и не вызывает LLM.

### 11.5 Деплой и сайт

Канонические серверные исходники: `scripts/vps/` → `/opt/agents/`. После обновления `runner-index.js` или зависимостей нужен `systemctl restart agents-runner`; после обновления cron-скриптов перезапуск runner не требуется. Логи — `journalctl -u agents-runner`, напоминания и uptime — по их cron-логам.

Worker деплоится только GitHub Actions `deploy-worker` из `main` (push затрагивает worker/workflow либо ручной `workflow_dispatch`). С домашней сети прямой deploy не используем.

Сайт из `ai-agent-live/frontend`:

```bash
node scripts/build-site.mjs --deploy
```

Без `SITE_PASSWORD` скрипт скачивает уже опубликованный `config.enc.json`, поэтому пароль и зашифрованный Sheets read-only конфиг сохраняются. Публикация идёт в `Lereactor/agents-live`. Все пользовательские даты и время на сайте и в напоминаниях — по Москве (Europe/Moscow UTC+3), независимо от часового пояса компьютера. Новости на карточках — по воскресеньям в 08:00 по Москве (тот же cron 05:00 UTC), топ-7 за неделю.

При выборе текущего состояния карточки старый `stale` не перекрывает более поздний финальный запуск того же агента: если незавершённый запуск начался раньше последнего `success/error/skipped`, сайт показывает свежий итог. Сам исторический `stale` при этом не удаляется из общего журнала. Это исключает ложное «завис?» после одиночных или потерянных технических записей.

### 11.7 Еженедельные новости и восстановление после нулевого баланса (2026-11-30)

Новости запускаются по cron `0 12 * * 0` на VPS: воскресенье 12:00 Новосибирск = 05:00 UTC = 08:00 МСК. Сценарий `runner/prompts/news-digest.md` и копия на VPS `/opt/agents/prompts/news-digest.md`: топ-7 за последние 7 дней, банки и глобальное IT. `runner/prompts/watchdog.md` считает пропуск будней нормой и не требует ежедневного запуска. Проверка в production: ручной запуск `20261130T152738Z-8902` завершился `success`, найдено 17 новостей, в Telegram доставлены 7 (банки 3, IT 4) за 23.11–30.11.2026. Карточка сайта обновлена и опубликована.

30.11 Moonshot приостановил аккаунт из-за нулевого баланса: `429 insufficient balance` у watchdog и `reminders`; новое напоминание не сохранилось, поэтому cron не мог его доставить. После пополнения проверен полный запуск новостей. Дополнительно создано тестовое напоминание на 2 минуты: Kimi записал его, cron доставил вовремя с первой попытки (`sent`, `attempts=1`). Частота новостей снижена с ежедневной до еженедельной, чтобы уменьшить регулярный расход токенов.

### 11.8 Приватность VPS (2026-12-01)

Реальный IP, hostname, SSH-ключ и доступ к серверу находятся только в локальном `vps.local.md`, который занесён в `.gitignore` и не коммитится. Безопасный шаблон для нового компьютера — `vps.local.example.md`. В публичных инструкциях и PDF используются `<VPS_HOST>` и `<VPS_HOSTNAME>`; production-конфиги на VPS и Cloudflare не изменялись. Проверка всей истории Git не нашла токены или ключи, поэтому ротация секретов не требуется. Старые коммиты с IP не переписывались: это отдельная операция с принудительной публикацией истории.

### 11.9 Полная проверка production и исправления (2026-12-02)

ВТБ-монитор: DownRadar изменил HTML-разметку, поэтому `monitor/sources/downradar.py` возвращал `SOURCE_ERROR`. Добавлен разбор нового статуса и счётчика для `db.vtb.ru` и `broker.vtb.ru`, старый формат сохранён. После деплоя все источники обоих сервисов снова `ok`; панель обновляется, алерты восстановления сформированы. Проверка: **243 теста**. Адрес VPS также убран из публичных материалов `vtb-monitor` (фикстуры заменены на TEST-NET-3).

Runner: MCP ВкусВилла начал требовать `MCP-Protocol-Version: 2025-03-26`; заголовок добавлен в `scripts/vps/runner-index.js` и `runner/index.js`. Схема `vkusvill_cart_link_create` теперь требует и `id`, и `q` (не `quantity`): сценарий `runner/prompts/grocery.md` исправлен. Повторный запуск создал настоящую корзину на 305 ₽ со ссылкой `share=187272`.

Проверка всех 9 агентов в production: `news-digest` — воскресный топ-7 доставлен; `watchdog` — свежие фоновые проверки `success`; `shopping` — 5 вариантов рамок; `grocery` — молоко и рабочая корзина; `travel` — 3 поезда Москва→СПб со ссылками; `booking` — 20+ вариантов жилья с трёх площадок; `nearby` — 5 мест рядом; `documents` — настоящий TXT через Telegram `file_id` обработан с `success`; `reminders` — тестовое напоминание доставлено ровно через 2 минуты. Одно предупреждение booking об обрезанном JSON обработано самим агентом, итог `success`. Worker, Runner, таймеры и обе панели доступны.

### 11.10 Обход сетевых блокировок и приватный Telegram proxy (2026-12-13)

Проверка показала: VPS теряет соединение с Cloudflare Worker (`fetch failed` / `ConnectTimeoutError`). Баланс Moonshot в порядке. `MOONSHOT_BASE_URL` переведён на прямой `https://api.moonshot.ai/v1`, который с VPS отвечает быстро. Для сообщений и файлов добавлен приватный GitHub Actions proxy `Lereactor/agents-telegram-proxy` (репозиторий приватный, содержимое сообщений и документов в публичный код не попадает). `scripts/vps/github-proxy.js` вызывается только при сетевом сбое Worker: отправляет сообщения и скачивает Telegram-файлы через приватный artifact.

ZIP-файл proxy изначально писался в `/tmp`, но `ProtectSystem=strict` в `agents-runner.service` разрешает запись только в `/opt/agents` и `/var/lib/agents`. Путь исправлен на `/var/lib/agents/telegram-<run-id>.zip`. После исправления документ с настоящим Telegram `file_id` успешно обработан: `started → progress → success`. Тестовое напоминание на 2 минуты создано Kimi и доставлено cron через тот же proxy (`sent`, `attempts=1`). Kimi отвечает напрямую; Telegram-сообщения идут через proxy только при сбое Worker, поэтому его сетевая недоступность больше не прерывает агентов. Проверка полного пути: Moonshot direct → GitHub Actions proxy → Telegram.

### 11.11 Админка слушателя и внешний uptime через GitHub (2026-12-16)

Утренний отчёт надзирателя третий день писал «админка слушателя не отвечает». Диагностика показала, что Worker извне отвечает `HTTP 200`; недоступен был только сетевой путь VPS → Cloudflare. Поэтому отчёт был прав об ограничении админки, но не означал поломку самого слушателя. Одновременно uptime накопил 2520 локальных FAIL и постоянно пытался отправить алерт через тот же недоступный Worker.

В приватный workflow `agents-telegram-proxy` добавлены действия `admin` (`status`, `pause`, `retry`) и `healthcheck`. Результаты возвращаются через приватные artifacts; `WATCHDOG_ADMIN_TOKEN` хранится в GitHub Actions secrets, `WORKER_URL` — в variables. Каждый dispatch имеет UUID в `run-name`, поэтому параллельные запуски не могут получить чужой artifact. Канонический workflow — `scripts/vps/telegram-proxy.workflow.yml`.

`scripts/vps/runner-index.js` при сетевом сбое `/admin/{status|pause|retry}` повторяет только этот запрос через `githubAdmin`; HTTP-ошибки самого Worker не маскируются. `scripts/vps/uptime.js` после сетевого сбоя VPS проверяет Worker из GitHub и кэширует внешний результат на 30 минут, чтобы не запускать Actions каждые 5 минут. Закэшированный FAIL не считается новой подтверждающей проверкой. Алерты uptime также имеют Telegram fallback через GitHub. Проверено: два параллельных вызова `admin status` и `healthcheck` вернули `HTTP 200`; uptime сбросил 2520 FAIL до `3/3 OK`, публичный `/status.json` показывает `HTTP 200 · внешняя проверка GitHub`.

Полный ручной запуск watchdog `20261216T061604Z-7361` завершился `done in 137s`: админка прочитана через GitHub fallback, пауз нет, отчёт доставлен в Telegram и завершился словами «Связь с админкой слушателя восстановилась». Временные Python-зависимости для настройки GitHub secrets удалены с VPS.

### 11.12 Семантический разбор развёрнутых запросов (2026-12-23)

Инцидент: фраза «Я хочу поехать на Шри-Ланку на 2 недели сегодня на двоих, а прямо сейчас я хочу борщ и купить зонтик» запустила только `shopping`, который получил всё сообщение и начал искать зонтик. Поездка и борщ потерялись.

Причина: `splitChunks` при одном найденном по ключевым словам агенте склеивал нераспознанные части обратно в исходное предложение. `untargetedParts` после этого был пуст, поэтому Workers AI не вызывался. Ключевое «купить» перекрывало остальные намерения.

Исправление в `scripts/shopping-listener-worker.js`: нераспознанные части больше не склеиваются; `needsSemanticReview` отправляет на Workers AI также развёрнутые сообщения, несколько предложений, запятые и союзы «а/и». В prompt добавлены явные правила для «хочу поехать…» и «хочу борщ/ужин…» и пример разделения Шри-Ланка / борщ / зонтик. Агенту покупок передаётся только его часть, а не всё сообщение. Основной путь по ключевым словам сохранён.

Проверка: локальный VM regression с имитированным ответом роутера дал `shopping + travel + grocery` и правильные `shown`. После успешного GitHub Actions deploy run `51263276997` выполнен реальный read-only `/admin/route` через приватный GitHub proxy (действие `route` добавлено в allowlist): `keywords=["shopping"]`, `untargeted=["Я хочу поехать…"]`, `router="mixed"`, `reason="ai"`; итоговый план — `shopping: купить зонтик`, `travel: Шри-Ланка на 2 недели на двоих`, `grocery: прямо сейчас я хочу борщ`. Диагностика не запускает агентов и не тратит кредиты поисковых сервисов.

### 11.6 Context7 и DeepWiki для разработки

Конфигурация — глобальная `C:/Users/Глеб/.kimi-code/mcp.json` и проектная `.kimi-code/mcp.json`. Оба HTTP-сервера бесплатны, без ключей и с явным allowlist только читающих инструментов:

- Context7: `resolve-library-id`, затем `query-docs` — актуальная документация библиотек;
- DeepWiki: `read_wiki_structure`, `read_wiki_contents`, `ask_wiki_question` — чтение GitHub-репозиториев и вопросы по ним.

Новые MCP появляются в новой сессии Kimi Code, текущая сессия их горячо не загружает. Это локальные инструменты разработки, не часть Telegram runner. Проектные файлы и секреты автоматически им не отправляются; запросы должны содержать только публичные имена библиотек/репозиториев и технические вопросы.

### 11.7 Обязательный post-release checklist

После живых проверок обновить `agents-setup-brief.md`, этот guide, `ai-agent-live/README.md` и исходники всех трёх PDF. Проверить production `/status.json`, сборку frontend, backend tests, `node --check` worker/runner, `git diff --check`, Actions и сайт. В PDF вносить только реально проверенные возможности.

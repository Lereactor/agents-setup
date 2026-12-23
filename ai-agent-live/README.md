# AI Agent Live Visualization

Локальное приложение: реальный мультиагентный workflow (Supervisor → Researcher ∥
Analyst → Reviewer → Writer) с realtime-визуализацией выполнения в виде анимированного
графа. Полная спецификация — `../AI_Agent_Visualization_Instruction.docx` (в корне
репозитория); решения по интеграции и отклонения от неё —
`../docs/plans/2026-08-26-ai-agent-visualization-design.md`.

Вкладка **«Демо»** — отдельный локальный workflow, не связанный с Telegram-агентами.
Вкладка **«Мои агенты»** показывает реальную production-систему: 9 LLM-агентов,
uptime-дежурного, историю Google Sheets и живой статус инфраструктуры.

## Структура проекта

```
ai-agent-live/
├── backend/
│   ├── app/
│   │   ├── agents/      # 5 узлов графа: supervisor, researcher, analyst, reviewer, writer
│   │   ├── tools/        # web_search, document_search, data_analysis (mock), calculator (реальный)
│   │   ├── graph/        # GraphRunner — фиксированный pipeline с параллельной веткой
│   │   ├── events/       # AgentEvent (pydantic) + EventBus (pub/sub по run_id)
│   │   ├── storage/      # персистентность трассы в data/traces/*.jsonl, для Replay
│   │   ├── llm/          # LLMProvider — mock-заглушки или реальный OpenAI-совместимый вызов
│   │   ├── config.py     # Settings из .env
│   │   └── main.py       # FastAPI: /health, /runs, /runs/{id}/events, /ws/{run_id}
│   ├── requirements.txt
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── components/   # TopBar, Sidebar, EventStream, Toolbar
│   │   ├── graph/         # React Flow: layout.ts (статическая топология), CustomNode
│   │   ├── events/        # TS-типы событий (зеркало backend/app/events/schema.py)
│   │   ├── api/           # REST + WebSocket клиент
│   │   └── App.tsx        # состояние графа/событий, live + replay режимы
│   └── package.json
├── data/traces/           # сохранённые трассы запусков (для Replay), в .gitignore
├── start_windows.bat
└── start_mac_linux.sh
```

## Команды установки

```bash
# Backend (Python 3.11+)
cd backend
pip install -r requirements.txt
copy .env.example .env      # PowerShell/Windows; на macOS/Linux: cp .env.example .env

# Frontend (нужен Node.js 18+ — см. "Известные ограничения")
cd ../frontend
npm install
```

## Команды запуска

Windows: `start_windows.bat` (можно запускать двойным кликом или из любой папки) —
сам переходит в свою папку, проверяет Python, находит Node.js (в т.ч. портативный в
`%LOCALAPPDATA%
odejs
ode-*`, даже если PATH у Explorer устарел), при необходимости
ставит Python-зависимости и `npm install`, открывает backend и frontend каждый в своём
окне `cmd` и через 5 секунд открывает `http://127.0.0.1:5173` в браузере. Остановить
оба: `stop_windows.bat` (не просто закрывает окна — Node/Python процессы
`uvicorn --reload`/`vite` иначе могут пережить закрытое окно и остаться висеть на портах).
macOS/Linux: cp .env.example .env

# Frontend (нужен Node.js 18+ — см. "Известные ограничения")
cd ../frontend
npm install
```

## Команды запуска

Windows: `start_windows.bat` (из корня `ai-agent-live/`) — открывает backend и
frontend каждый в своём окне `cmd`. Остановить оба: `stop_windows.bat` (не просто
закрывает окна — Node/Python процессы `uvicorn --reload`/`vite` иначе могут
пережить закрытое окно и остаться висеть на портах).
macOS/Linux: `./start_mac_linux.sh` — работает на переднем плане, `Ctrl+C`
останавливает оба процесса сразу.

Либо вручную, в двух терминалах:

```bash
# Терминал 1
cd backend && python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload

# Терминал 2
cd frontend && npm run dev
```

Открыть `http://127.0.0.1:5173`. Нажать **Start Demo** — без API-ключа
(`MOCK_MODE=true` по умолчанию) должен пройти полный workflow за ~10-20 секунд.

## Вкладка «Мои агенты»

Открывается по умолчанию. Показывает 9 реальных Telegram-агентов: покупки, продукты,
поездки, жильё, места рядом, документы, напоминания, новости и надзирателя. Отдельная
карточка **Uptime** отображает дежурного без LLM: он проверяет Worker, Runner и сайт
каждые 5 минут. Если VPS не может достучаться до Cloudflare, Worker дополнительно
проверяется из GitHub (внешний результат кэшируется на 30 минут). Алерт отправляется
после двух подтверждённых сбоев подряд, сообщение — после восстановления.
Вместо пустой истории LLM-запусков карточка и её панель показывают живой статус сервисов,
число доступных, HTTP-результаты и московское время последней проверки. Успешные циклы
в Sheets не записываются, поэтому мониторинг не создаёт сотни лишних строк в сутки.

История — онлайн (кто работает прямо сейчас, с таймером), тепловая карта 30 дней,
лента, статистика и таймлапс «Проиграть историю». Слушатель разделяет сложные сообщения
по ключевым словам, а развёрнутые фразы дополнительно проверяет через Workers AI: каждый
агент получает только свою задачу, остальное сообщение — лишь как контекст. Если старый незавершённый `stale`
начался раньше последнего итогового запуска того же агента, карточка показывает свежий
итог, а не ложное «завис?». Источник истории — Google Sheets
через `GET /my-agents/log` (нужны `SHEETS_LOG_URL` и `SHEETS_LOG_TOKEN` в
`backend/.env`). Полоса **«Инфраструктура»** каждые 30 секунд читает публичный
`GET https://shopping-listener.lev-3d7.workers.dev/status.json`: доступность Worker,
Runner и сайта, модель, число агентов, паузы и размер очереди напоминаний. Тексты чатов,
документы, токены и служебные URL в этот endpoint не передаются.

Все пользовательские даты и время отображаются по Москве (Europe/Moscow, UTC+3), включая напоминания, ленту, тепловую карту и живой статус. Новости запускаются по воскресеньям в 08:00 по Москве: топ-7 за неделю. Документы вызываются файлом
до 10 МБ со словом «почитай» в подписи или reply; без триггера Worker присылает подсказку
и не вызывает LLM. Поддерживаются PDF, DOCX, TXT, MD, CSV, JSON, HTML и RTF,
без OCR и с лимитом 100 000 извлечённых символов. Напоминания создаёт Kimi, а доставляет
cron на VPS каждую минуту без LLM. Подробности — `docs/SETUP-GUIDE.md`, раздел 11.

Демо анимаций без реальных агентов — `http://127.0.0.1:5173/?mock=1`.
Публичный сайт: https://lereactor.github.io/agents-live/ (вход по паролю). Его сборка
и публикация с сохранением существующего зашифрованного конфига:

```bash
cd frontend
node scripts/build-site.mjs --deploy
```

Тесты backend: `cd backend && python -m unittest discover -s tests -t .`.

## Переменные .env

`backend/.env` (см. `backend/.env.example`):

| Переменная | Назначение |
|---|---|
| `MOCK_MODE` | `true` — без реального LLM/API-ключа, безопасные заглушки с задержкой |
| `OPENAI_API_KEY` | ключ для реального режима (`MOCK_MODE=false`) |
| `OPENAI_MODEL` | модель, например `gpt-4o-mini` |
| `OPENAI_BASE_URL` | опционально — любой OpenAI-совместимый эндпоинт вместо api.openai.com |
| `HOST`, `PORT` | адрес backend (по умолчанию `127.0.0.1:8000`) |
| `SHEETS_LOG_URL`, `SHEETS_LOG_TOKEN` | лог агентов для вкладки «Мои агенты» (из `sheets_api.txt`) |

`frontend/.env` (см. `frontend/.env.example`): `VITE_API_BASE` — адрес backend, по
умолчанию `http://127.0.0.1:8000`.

## Как добавить нового агента или инструмент

1. **Инструмент**: новый файл в `backend/app/tools/`, класс-наследник `Tool` (см.
   `tools/base.py`) с методом `run(query, mock_mode)`. Зарегистрировать в
   `_build_tools()` (`backend/app/graph/runner.py`).
2. **Агент**: новый файл в `backend/app/agents/`, класс-наследник `AgentNode` (см.
   `agents/base.py`), реализовать `async def run(self, ctx: RunContext) -> str` — внутри
   можно звать `ctx.call_tool(...)` и `ctx.llm.complete(...)`.
3. Вписать новый узел в pipeline `GraphRunner.run()` (`backend/app/graph/runner.py`) —
   вызов `_execute_with_retry(новый_агент, ctx, parent_node_ids=[...])` в нужном месте
   последовательности/параллельной ветки.
4. Добавить узел (и рёбра к нему) в статическую топологию фронтенда —
   `frontend/src/graph/layout.ts` (`initialNodes`/`initialEdges`). Frontend ничего не
   знает о графе заранее из backend — топология одна и та же в обоих местах, держать их
   в синхронизации вручную.
5. Мок-заглушку для роли — в `backend/app/llm/provider.py`, `_ROLE_TEMPLATES`.

Событийная схема (`backend/app/events/schema.py`, `AgentEvent`) и WebSocket-протокол
менять не нужно — она уже общая для любого количества узлов.

## Известные ограничения

- **LangGraph не используется** — в этом окружении `pip install` не работал (SSL-ошибка
  при обращении к PyPI, похоже на перехват сертификата антивирусом/прокси). Вместо
  этого — `GraphRunner` на чистом `asyncio` с тем же местом для замены (см. дизайн-док).
  Если LangGraph поставится на другой машине — `graph/runner.py` единственное место,
  которое нужно переписать.
- **Stop не отменяет запущенный на backend workflow** — кнопка отключает фронтенд от
  WebSocket, но backend-процесс (asyncio-таска) в этой MVP-версии продолжает
  выполняться до конца. Полная отмена (asyncio.Task.cancel()) не реализована — не было
  явного требования в спецификации, добавить несложно при необходимости.
- **Token count / estimated cost** в TopBar не показываются — `LLMProvider` сейчас не
  возвращает usage-статистику ни в mock, ни в реальном режиме. Docx просит показывать
  их «если провайдер предоставляет данные» — сейчас не предоставляет, это осознанный
  пропуск, а не баг.
- Один процесс backend = один одновременный live-run (реестр `_pending_runs` в
  памяти) — этого достаточно для локальной демки, для нескольких параллельных live-run
  потребуется доработка.

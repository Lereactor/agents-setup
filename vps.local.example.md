# Пример локальной инфраструктуры VPS

Скопируйте файл как `vps.local.md` и заполните реальные значения. Файл `vps.local.md` занесён в `.gitignore` и не попадёт в GitHub.

- Хост: `<VPS_HOST>`
- Публичный hostname: `<VPS_HOSTNAME>`
- SSH: `ssh -i <SSH_KEY> -o UserKnownHostsFile=<KNOWN_HOSTS> root@<VPS_HOST>`
- ОС: `<OS_AND_RESOURCES>`
- Runner: `/opt/agents/index.js`, systemd `agents-runner`, localhost `127.0.0.1:8200`
- Секреты runner: `/etc/agents/runner.env`
- Напоминания: `/var/lib/agents/reminders.json`
- Uptime: `/var/lib/agents/uptime.json`
- Runner внешний путь: `https://<VPS_HOSTNAME>/<AGENTS_PATH_SECRET>/agents/*`
- MCP внешние пути: `https://<VPS_HOSTNAME>/<MCP_PATH_SECRET>/{2gis|avia}/mcp`
- Токены и секретные части путей: `cf_api.txt`, `/etc/agents/runner.env`, секреты Cloudflare/GitHub.

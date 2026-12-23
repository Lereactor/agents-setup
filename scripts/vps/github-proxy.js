'use strict';

const fs = require('node:fs');

const GITHUB_TOKEN = process.env.GITHUB_TOKEN || '';
const GITHUB_PROXY_REPO = process.env.GITHUB_PROXY_REPO || 'Lereactor/agents-telegram-proxy';

async function githubRequest(path, options = {}, raw = false) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  let resp;
  try {
    resp = await fetch(`https://api.github.com${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${GITHUB_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'agents-runner',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(options.headers || {})
      },
      signal: ctrl.signal
    });
  } finally {
    clearTimeout(timer);
  }
  if (raw) {
    const body = Buffer.from(await resp.arrayBuffer());
    if (!resp.ok) throw new Error(`GitHub HTTP ${resp.status}: ${body.toString('utf8').slice(0, 200)}`);
    return body;
  }
  const text = await resp.text();
  if (!resp.ok) throw new Error(`GitHub HTTP ${resp.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

async function dispatchProxy(action, payload = {}) {
  if (!GITHUB_TOKEN) throw new Error('GITHUB_TOKEN is not configured');
  const dispatchedAt = Date.now();
  const requestId = crypto.randomUUID();
  await githubRequest(`/repos/${GITHUB_PROXY_REPO}/actions/workflows/telegram-proxy.yml/dispatches`, {
    method: 'POST',
    body: JSON.stringify({
      ref: 'main',
      inputs: {
        action,
        request_id: requestId,
        chat_id: String(payload.chatId || ''),
        text: String(payload.text || ''),
        reply_to_message_id: String(payload.replyToMessageId || ''),
        business_connection_id: String(payload.businessConnectionId || ''),
        file_id: String(payload.fileId || ''),
        admin_action: String(payload.adminAction || ''),
        payload: JSON.stringify(payload.body || {})
      }
    })
  });
  for (let attempt = 0; attempt < 40; attempt++) {
    const data = await githubRequest(`/repos/${GITHUB_PROXY_REPO}/actions/runs?event=workflow_dispatch&per_page=20`);
    const run = (data.workflow_runs || []).find(
      (item) => item.name.endsWith(requestId) && Date.parse(item.created_at) >= dispatchedAt - 5000
    );
    if (run && run.status === 'completed') {
      if (run.conclusion !== 'success') throw new Error(`GitHub proxy ${run.conclusion}`);
      return run;
    }
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  throw new Error('GitHub proxy timeout');
}

async function downloadArtifact(run, artifactName, fileName) {
  const data = await githubRequest(`/repos/${GITHUB_PROXY_REPO}/actions/runs/${run.id}/artifacts`);
  const artifact = (data.artifacts || []).find((item) => item.name === artifactName && !item.expired);
  if (!artifact) throw new Error(`GitHub proxy artifact not found: ${artifactName}`);
  const zip = await githubRequest(`/repos/${GITHUB_PROXY_REPO}/actions/artifacts/${artifact.id}/zip`, {}, true);
  const zipPath = `/var/lib/agents/telegram-${run.id}.zip`;
  fs.writeFileSync(zipPath, zip);
  try {
    const encoded = require('child_process').execFileSync(
      'python3',
      ['-c', 'import base64,sys,zipfile; sys.stdout.write(base64.b64encode(zipfile.ZipFile(sys.argv[1]).read(sys.argv[2])).decode())', zipPath, fileName],
      { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }
    );
    return Buffer.from(encoded, 'base64');
  } finally {
    fs.rmSync(zipPath, { force: true });
  }
}

async function githubTelegram(kind, payload) {
  const action = kind === 'getFile' || kind === 'getDocument' ? 'getFile' : 'sendMessage';
  const run = await dispatchProxy(action, payload);
  if (action !== 'getFile') return { ok: true, proxy: 'github' };
  const bytes = await downloadArtifact(run, 'telegram-file', 'telegram-file');
  const result = { ok: true, filePath: 'telegram-file', size: bytes.length };
  if (kind === 'getDocument') {
    result.dataBase64 = bytes.toString('base64');
  } else {
    result.dataUrl = `data:image/jpeg;base64,${bytes.toString('base64')}`;
  }
  return result;
}

async function githubAdmin(adminAction, body = {}) {
  if (!['status', 'pause', 'retry', 'route'].includes(adminAction)) throw new Error(`Unsupported admin action: ${adminAction}`);
  const run = await dispatchProxy('admin', { adminAction, body });
  const result = JSON.parse((await downloadArtifact(run, 'admin-result', 'admin-result.json')).toString('utf8'));
  return { status: result.status, body: result.body };
}

async function githubWorkerHealth() {
  const run = await dispatchProxy('healthcheck');
  const result = JSON.parse((await downloadArtifact(run, 'worker-health', 'health.json')).toString('utf8'));
  return { ok: result.status === 200, detail: `HTTP ${result.status} · внешняя проверка GitHub`, durationMs: 0 };
}

module.exports = { githubTelegram, githubAdmin, githubWorkerHealth };

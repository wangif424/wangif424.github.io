// 本地联调：假 GitHub API + 后端，配合 npm run serve 使用
// 运行：node tests/local-stack.mjs   （后端 http://127.0.0.1:8787，假 GitHub http://127.0.0.1:8899）
import { spawn } from 'node:child_process';
import http from 'node:http';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.join(ROOT, '.test-tmp');
await mkdir(TMP, { recursive: true });

const files = new Map();
let counter = 0;
const mock = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const url = new URL(req.url, 'http://localhost');
    const match = /^\/repos\/([^/]+)\/([^/]+)\/contents\/(.+)$/.exec(url.pathname);
    const json = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    if (!match) return json(404, { message: 'Not Found' });
    const file = decodeURIComponent(match[3]);
    if (req.method === 'GET') {
      const f = files.get(file);
      return f ? json(200, { sha: f.sha }) : json(404, { message: 'Not Found' });
    }
    if (req.method === 'PUT') {
      const data = JSON.parse(body || '{}');
      const sha = 'sha-' + ++counter;
      files.set(file, { sha, content: data.content });
      console.log('[mock-github] 写入 ' + file + '（' + data.message + '）');
      console.log(Buffer.from(data.content, 'base64').toString('utf8'));
      return json(201, { commit: { html_url: 'https://example.invalid/commit/' + sha } });
    }
    if (req.method === 'DELETE') {
      files.delete(file);
      console.log('[mock-github] 删除 ' + file);
      return json(200, { commit: { html_url: 'https://example.invalid/commit/delete' } });
    }
    json(405, { message: 'Method Not Allowed' });
  });
});
await new Promise((resolve) => mock.listen(8899, '127.0.0.1', resolve));
console.log('[mock-github] http://127.0.0.1:8899');

const child = spawn(process.execPath, [path.join(ROOT, 'server', 'index.mjs')], {
  env: {
    ...process.env,
    HOST: '127.0.0.1',
    PORT: '8787',
    TRUST_PROXY: 'false',
    ALLOWED_ORIGINS: 'http://127.0.0.1:4173',
    IP_SALT: 'local-dev',
    RSA_PUBLIC_KEY_FILE: path.join(ROOT, 'keys', 'public.pem'),
    DATA_FILE: path.join(TMP, 'comments.json'),
    GITHUB_API: 'http://127.0.0.1:8899',
    GITHUB_TOKEN: 'local-dev-token',
    GITHUB_OWNER: 'local',
    GITHUB_REPO: 'local.github.io',
    GITHUB_BRANCH: 'main',
    COMMENT_COOLDOWN_SECONDS: '5',
    COMMENT_MAX_PER_WINDOW: '5',
    COMMENT_WINDOW_SECONDS: '60'
  },
  stdio: 'inherit'
});

const stop = () => {
  child.kill();
  mock.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

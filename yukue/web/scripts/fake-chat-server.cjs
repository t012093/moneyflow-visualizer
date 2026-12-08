/**
 * 「AIに聞く」を確かめるための、にせのサーバー（browser-check-chat.cjs が使う）。
 * 本物のサーバーのコードから記録した答え（src/test/chat-streams.json）を、記録したままの SSE の書き方で、間をあけて少しずつ返す。
 * ビルドした画面も、同じポートから出せる（使うポートを少なくするため）。
 *
 * 使い方：node scripts/fake-chat-server.cjs [ポート] [名前=フォルダー ...]（ポートの既定 4351）
 *   http://127.0.0.1:<ポート>/ …… にせのサーバー
 *     POST /api/chat …… いちばん新しい質問が、記録した質問と同じなら、その答えを返す。
 *                        「refusal:rate_limited」のような質問なら、受け付ける前の断り（記録した状態コード・見出し・本文）を返す。
 *                        どれでもなければ、文だけの答え（text）を返す
 *     GET /healthz …… AIが使える、と答える（chat: true）
 *     GET /__requests …… 受け取った本文の一覧（確かめる側が、送ったものを見る）
 *     POST /__reset …… 一覧を空にする
 *   http://<名前>.localhost:<ポート>/ …… そのフォルダーのビルドした画面（名前ごとに別の場所（オリジン）になる。
 *     ブラウザーは *.localhost を、この機械（127.0.0.1）として扱う）
 * どの画面（Origin）からも呼べる。127.0.0.1 だけで待ち受ける、試すためのサーバー。
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.argv[2] || process.env.PORT || 4351);
/** 名前 → ビルドしたフォルダー */
const SITES = new Map(
  process.argv
    .slice(3)
    .map(a => /^([a-z0-9-]+)=(.+)$/.exec(a))
    .filter(Boolean)
    .map(m => [m[1], path.resolve(m[2])])
);
const rec = JSON.parse(fs.readFileSync(path.join(__dirname, '../src/test/chat-streams.json'), 'utf8'));
const byQuestion = new Map(Object.entries(rec.streams).map(([name, s]) => [s.question, name]));

/** 1件ずつの間（ミリ秒）。道具を使う間は長めにして、「調べています」の1行が見えるようにする */
const GAP = { text: 70, tool: 900, action: 150, sources: 60, done: 0, error: 200 };
/** ゆっくり流す答え（止めるボタンを試す） */
const SLOW = new Set(['long']);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8'
};

const requests = [];

/** ビルドした画面のファイルを返す。ないパスは index.html（アドレスは # で切りかえるので、ふつうは来ない） */
function serveStatic(root, req, res) {
  const url = new URL(req.url || '/', 'http://x');
  let rel = decodeURIComponent(url.pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.join(root, path.normalize(rel).replace(/^([/\\])+/, ''));
  if (!file.startsWith(root + path.sep)) {
    res.writeHead(403);
    res.end();
    return;
  }
  fs.readFile(file, (err, buf) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(buf);
  });
}

function cors(req, res) {
  const origin = req.headers.origin;
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
}

const server = http.createServer((req, res) => {
  const host = String(req.headers.host || '').replace(/:\d+$/, '');
  const site = /^([a-z0-9-]+)\.localhost$/.exec(host);
  if (site) {
    const root = SITES.get(site[1]);
    if (root) return serveStatic(root, req, res);
    res.writeHead(404);
    res.end();
    return;
  }
  cors(req, res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '600' });
    res.end();
    return;
  }
  if (req.url === '/healthz' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok: true, chat: true }));
    return;
  }
  if (req.url === '/__requests' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(requests));
    return;
  }
  if (req.url === '/__reset' && req.method === 'POST') {
    requests.length = 0;
    res.writeHead(204);
    res.end();
    return;
  }
  if (req.url !== '/api/chat' || req.method !== 'POST') {
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end('{"error":{"code":"not_found","message":"ありません。"}}');
    return;
  }
  let body = '';
  req.setEncoding('utf8');
  req.on('data', c => (body += c));
  req.on('end', () => {
    let json = null;
    try {
      json = JSON.parse(body);
    } catch {
      json = null;
    }
    requests.push(json);
    const msgs = (json && Array.isArray(json.messages) && json.messages) || [];
    const q = msgs.length ? String(msgs[msgs.length - 1].text || '') : '';
    const refusal = /^refusal:(\w+)$/.exec(q);
    if (refusal && rec.refusals[refusal[1]]) {
      const r = rec.refusals[refusal[1]];
      res.writeHead(r.status, r.headers);
      res.end(r.body);
      return;
    }
    const name = byQuestion.get(q) || 'text';
    const s = rec.streams[name];
    res.writeHead(s.status, { ...s.headers, Connection: 'keep-alive' });
    res.flushHeaders();
    // 記録した本文を、イベントの区切り（空行）ごとに、そのままの文字で送る
    const frames = s.body.split(/(?<=\n\n)/);
    let i = 0;
    let closed = false;
    res.on('close', () => {
      closed = true;
    });
    const next = () => {
      if (closed) return;
      if (i >= frames.length) {
        res.end();
        return;
      }
      const f = frames[i++];
      res.write(f);
      const type = /^event: (\w+)/.exec(f);
      const gap = (type && GAP[type[1]]) ?? 50;
      setTimeout(next, SLOW.has(name) ? gap * 3 : gap);
    };
    next();
  });
});

server.listen(PORT, '127.0.0.1', () => {
  const sites = [...SITES.keys()].map(n => `http://${n}.localhost:${PORT}/`).join('、');
  console.log(`にせのサーバー：http://127.0.0.1:${PORT}（答え ${Object.keys(rec.streams).length} 件、断り ${Object.keys(rec.refusals).length} 件）${sites ? `／画面：${sites}` : ''}`);
});

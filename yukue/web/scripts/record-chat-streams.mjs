/**
 * 「AIに聞く」のテストと、ブラウザの確かめ（browser-check-chat.cjs）で使う、サーバーの答えの記録を作る。
 *
 * 本物のサーバーのコード（yukue/server の createApp）を、この場で HTTP として起動し、
 * AIの代わりに決まった返事をするクライアント（サーバーのテストと同じ fakeClient）と、実際のデータ（yukue/data）で答えさせ、
 * 届いた本文をそのまま（SSE の書き方のまま）記録する。受け付ける前に断る場合（503・429・403・400・413）も記録する。
 * AIの返事の文は、道具が返したデータの数字だけで書いてある。
 *
 * 使い方（yukue/web で）：node scripts/record-chat-streams.mjs
 * 書き出す先：src/test/chat-streams.json
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APIError } from '../../server/node_modules/@anthropic-ai/sdk/index.mjs';
import { createApp } from '../../server/src/http.ts';
import { DataStore } from '../../server/src/data.ts';
import { fakeClient, testConfig, text, toolUse } from '../../server/test/helpers.ts';

const here = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(here, '../../data');
const OUT = join(here, '../src/test/chat-streams.json');
const ORIGIN = 'http://127.0.0.1:4351';

const data = new DataStore({ dir: DATA_DIR, checkIntervalMs: 0, log: () => {} });

async function start(client, limits = {}) {
  const app = createApp({
    config: testConfig({ dataDir: DATA_DIR, allowedOrigins: [ORIGIN], limits }),
    data,
    client,
    now: () => Date.parse('2026-12-03T03:00:00Z'),
    log: () => {}
  });
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  return { base, close: () => new Promise(r => app.server.close(() => r())) };
}

const post = (base, body, origin = ORIGIN) =>
  fetch(base + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify(body) });

/** 応答を、状態コード・使う見出し・本文のまま記録する（ブラウザーに Retry-After を読ませる CORS の見出しも） */
async function record(res) {
  const headers = {};
  for (const k of ['content-type', 'retry-after', 'cache-control', 'access-control-expose-headers']) {
    const v = res.headers.get(k);
    if (v) headers[k] = v;
  }
  return { status: res.status, headers, body: await res.text() };
}

const ask = q => ({ messages: [{ role: 'user', text: q }], screen: { view: 'home', label: 'ホーム' } });

/** SSE の答え。turns はAIの代わりの返事の並び */
const STREAMS = {
  text: {
    question: '防衛費はいくら？',
    turns: [{ content: [text('令和8年度の当初予算で、防衛関係費は9.0兆円です。一般会計の7.3%にあたります。')], stop_reason: 'end_turn' }]
  },
  tools: {
    question: '防衛費の内訳は？',
    turns: [
      { content: [toolUse('t1', 'show_flow', { id: 'defense' })], stop_reason: 'tool_use' },
      {
        content: [
          text(
            '令和8年度の当初予算で、防衛関係費は9.0兆円（一般会計の7.3%）です。\n\n' +
              '内訳で大きいのは、陸上自衛隊（2.5兆円）、海上自衛隊（2.4兆円）、航空自衛隊（1.9兆円）です。\n\n' +
              '2017年度の当初予算は5.1兆円でした。'
          )
        ],
        stop_reason: 'end_turn'
      }
    ]
  },
  /** AIが1回の答えで画面の操作を3つ頼む。サーバーは最初の1つだけを送り、残りはAIに「1回まで」と返す */
  actions: {
    question: '全国健康保険協会には、いくら出ている？',
    turns: [
      { content: [toolUse('t1', 'search_payees', { query: '全国健康保険協会' }), toolUse('t2', 'get_project', { id: '002304' })], stop_reason: 'tool_use' },
      {
        content: [
          toolUse('t3', 'show_on_screen', { kind: 'payee', id: '7010005013337' }),
          toolUse('t4', 'show_on_screen', { kind: 'project', id: '002304' }),
          toolUse('t5', 'show_on_screen', { kind: 'search', query: '全国健康保険協会' })
        ],
        stop_reason: 'tool_use'
      },
      {
        content: [
          text(
            '行政事業レビューでは、全国健康保険協会への支出の記録は13件あり、合わせて13.5兆円です。\n\n' +
              'いちばん大きいのは、厚生労働省の「保険料等交付金に必要な経費（年金特別会計健康勘定）」で、令和8年度の予算は13.1兆円です。\n\n' +
              'これは行政事業レビューの対象の事業だけで、国の支出のすべてではありません。支出の段階が重なると、二重に数えていることがあります。'
          )
        ],
        stop_reason: 'end_turn'
      }
    ]
  },
  /** 事業1件の画面を開く（操作は1つ） */
  actionProject: {
    question: '保険料等交付金の事業を開いて',
    turns: [
      { content: [toolUse('t1', 'get_project', { id: '002304' }), toolUse('t2', 'show_on_screen', { kind: 'project', id: '002304' })], stop_reason: 'tool_use' },
      {
        content: [
          text(
            '厚生労働省の「保険料等交付金に必要な経費（年金特別会計健康勘定）」を、画面に開きました。\n\n' +
              '令和8年度の予算は13.1兆円です。前年度に使われた額は12.3兆円でした。'
          )
        ],
        stop_reason: 'end_turn'
      }
    ]
  },
  /** さがす画面を、ことばを入れて開く（操作は1つ） */
  actionSearch: {
    question: '全国健康保険協会が出てくるものを探して',
    turns: [
      { content: [toolUse('t1', 'show_on_screen', { kind: 'search', query: '全国健康保険協会' })], stop_reason: 'tool_use' },
      { content: [text('「全国健康保険協会」でさがした結果を、画面に開きました。')], stop_reason: 'end_turn' }
    ]
  },
  mixed: {
    question: '社会保障の内訳を見せて',
    turns: [
      { content: [text('社会保障関係費の内訳を、お金の流れのデータで調べます。'), toolUse('t1', 'show_flow', { id: 'social' })], stop_reason: 'tool_use' },
      {
        content: [
          text(
            '令和8年度の当初予算で、社会保障関係費は39.1兆円（一般会計の31.9%）です。\n\n' +
              '内訳で大きいのは、年金（13.9兆円）、医療（12.7兆円）、生活保護・福祉（4.7兆円）です。'
          )
        ],
        stop_reason: 'end_turn'
      }
    ]
  },
  long: {
    question: '防衛費の内訳と、これまでの推移をくわしく教えて',
    turns: [
      { content: [toolUse('t1', 'show_flow', { id: 'defense' })], stop_reason: 'tool_use' },
      {
        content: [
          text(
            '令和8年度の当初予算で、防衛関係費は9.0兆円です。一般会計の7.3%で、1人あたり約7.3万円にあたります。\n\n' +
              '内訳は次のとおりです。\n' +
              '・陸上自衛隊：2.5兆円（27.7%）\n' +
              '・海上自衛隊：2.4兆円（26.2%）\n' +
              '・航空自衛隊：1.9兆円（20.7%）\n' +
              '・防衛省の本省（大臣官房・各局）：9,300億円（10.4%）\n' +
              '・防衛装備庁：8,900億円（9.9%）\n' +
              '・陸海空をまとめる部門（統合幕僚監部）：1,900億円（2.1%）\n' +
              '・情報の収集（情報本部）：1,800億円（2.0%）\n' +
              '・防衛大学校など：600億円（0.7%）\n' +
              '・地方防衛局：200億円（0.2%）\n\n' +
              '当初予算の推移は次のとおりです。\n' +
              '・2017年度：5.1兆円\n' +
              '・2018年度：5.2兆円\n' +
              '・2019年度：5.3兆円\n' +
              '・2020年度：5.3兆円\n' +
              '・2021年度：5.3兆円\n' +
              '・2022年度：5.4兆円\n' +
              '・2023年度：10.2兆円\n' +
              '・2024年度：7.9兆円\n' +
              '・2025年度：8.7兆円\n' +
              '・2026年度：9.0兆円\n\n' +
              '2023年度は、次の年度からの防衛費にあてるお金を積み立てる「防衛力強化資金」への繰入れ3.4兆円を含むため、その年だけ大きくなっています。'
          )
        ],
        stop_reason: 'end_turn'
      }
    ]
  },
  limit: {
    question: '防衛費について、くわしく教えて',
    turns: [{ content: [text('令和8年度の当初予算で、防衛関係費は9.0兆円です。内訳で大きいのは')], stop_reason: 'max_tokens' }]
  },
  refusal: {
    question: 'この答えは控えられる',
    turns: [{ content: [text('途中まで書いた答えです。')], stop_reason: 'refusal' }]
  },
  /** 画面を動かしたあとで、答えを控えた */
  refusalAfterAction: {
    question: '全国健康保険協会の支出先を見せて',
    turns: [
      { content: [toolUse('t1', 'show_on_screen', { kind: 'payee', id: '7010005013337' })], stop_reason: 'tool_use' },
      { content: [text('途中まで書いた答えです。')], stop_reason: 'refusal' }
    ]
  },
  /** 一覧の画面を開くだけ（kind: 'view'） */
  view: {
    question: '事業の一覧を開いて',
    turns: [
      { content: [toolUse('t1', 'show_on_screen', { kind: 'view', view: 'projects' })], stop_reason: 'tool_use' },
      { content: [text('行政事業レビューの事業の一覧を開きました。')], stop_reason: 'end_turn' }
    ]
  },
  error: {
    question: '防衛費の推移は？',
    turns: [
      {
        content: [text('令和8年度の当初予算で、防衛関係費は9.0兆円です。2017年度は')],
        stop_reason: 'end_turn',
        // 文を3回流したところで、AIの側が失敗したことにする
        throwInStream: new APIError(529, { type: 'overloaded_error' }, 'Overloaded', new Headers()),
        throwAt: 5
      }
    ]
  }
};

const out = {
  about:
    'scripts/record-chat-streams.mjs で、本物のサーバーのコード（yukue/server）を AIの代わりのクライアントと実際のデータで動かして記録したもの。手で書きかえないでください。',
  streams: {},
  refusals: {}
};

for (const [name, s] of Object.entries(STREAMS)) {
  const app = await start(fakeClient(s.turns));
  try {
    out.streams[name] = { question: s.question, ...(await record(await post(app.base, ask(s.question)))) };
  } finally {
    await app.close();
  }
}

// 受け付ける前に断る場合
{
  const app = await start(null);
  out.refusals.not_configured = await record(await post(app.base, ask('防衛費はいくら？')));
  await app.close();
}
{
  const app = await start(fakeClient(() => STREAMS.text.turns[0]), { rate: 1, rateWindowSec: 600 });
  await (await post(app.base, ask('防衛費はいくら？'))).text();
  out.refusals.rate_limited = await record(await post(app.base, ask('防衛費はいくら？')));
  await app.close();
}
{
  const app = await start(fakeClient(() => STREAMS.text.turns[0]), { daily: 1 });
  await (await post(app.base, ask('防衛費はいくら？'))).text();
  out.refusals.daily_limit = await record(await post(app.base, ask('防衛費はいくら？')));
  await app.close();
}
{
  const app = await start(fakeClient(() => STREAMS.text.turns[0]));
  out.refusals.forbidden_origin = await record(await post(app.base, ask('防衛費はいくら？'), 'https://other.invalid'));
  out.refusals.invalid_request = await record(await post(app.base, { messages: [] }));
  out.refusals.too_large = await record(await post(app.base, ask('あ'.repeat(2001))));
  await app.close();
}

for (const [k, v] of Object.entries(out.refusals)) if (v.status < 400) throw new Error(`${k} が断られていません（${v.status}）`);
for (const [k, v] of Object.entries(out.streams)) if (v.status !== 200 || !/event: done/.test(v.body)) throw new Error(`${k} の答えが SSE になっていません`);

writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n');
console.log(`書き出しました：${OUT}（答え ${Object.keys(out.streams).length} 件、断り ${Object.keys(out.refusals).length} 件）`);

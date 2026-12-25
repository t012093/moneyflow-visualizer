import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { JGrant, UpdateItem } from '../../shared/types.ts';
import { GRANT_READ_LIMIT } from '../src/config.ts';
import { PoliteClient } from '../src/http.ts';
import { grantFromApi, grantToItem, jgrantsSource, markGrant, readQueue, rederiveGrantItem } from '../src/sources/jgrants.ts';
import { detailOf, factsOf, HEAD_BYTES, QUOTE_MAX } from '../src/sources/jgrantsDetail.ts';
import type { CollectorState, Ctx, GrantsRead, GrantWindow } from '../src/sources/types.ts';

/**
 * Jグランツの公式の説明（公開APIの、1件ずつの記録）から、受付の終わりを読むところ。
 * 読みちがえると、受付中の補助金を隠すので、迷う文は読まない（何も言わない）ことを、いちばん多く確かめる。
 * 文のほとんどは、2026年12月24日に読んだ228件の説明にあった文か、その言いかえ
 */

const TODAY = '2026-12-24';
const NOW = new Date('2026-12-24T03:00:00Z');
/** 令和8年度の、4月1日から3月31日まで受け付けると、一覧に載っている窓口 */
const LISTED = { start: '2026-04-01', end: '2027-03-31', title: '令和8年度 省エネ設備導入補助金' };
const read = (detail: string, listed: Partial<typeof LISTED> = {}) => factsOf(detail, { ...LISTED, ...listed }, TODAY);
const due = (detail: string, listed: Partial<typeof LISTED> = {}) => {
  const d = read(detail, listed).due;
  return d ? [d.date, d.time].filter(Boolean).join(' ') : null;
};

test('説明を取り出す：頭の部分だけから読み、途中で切れていれば読まない。飾りの印は外す', () => {
  const body = (detail: unknown) => JSON.stringify({ metadata: {}, result: [{ id: 'a0W1', title: '〇〇補助金', detail, application_guidelines: [{ name: 'a.pdf', data: 'JVBERi0' }] }] });
  assert.equal(detailOf(body('<p>受付は、<b>終了</b>しました。</p>'))?.replace(/\s+/g, ''), '受付は、終了しました。');
  assert.equal(detailOf(body('a"b\\c\n1')), 'a"b\\c\n1', '引用符・改行の書き方も読む');
  // 記録の途中（添付のファイル）で切れていても、説明が終わりまで入っていれば読む
  const long = body('申請期限：令和9年1月29日');
  assert.equal(detailOf(long.slice(0, long.indexOf('JVBER') + 3)), '申請期限：令和9年1月29日');
  assert.equal(detailOf(long.slice(0, long.indexOf('令和9年'))), null, '説明の途中で切れた');
  assert.equal(detailOf('{"result":[{"id":"a0W1"}]}'), null, '説明の欄が無い');
  assert.equal(detailOf(body(null)), '', '説明が空（何も書いていないと分かった）');
});

test('受付が終わったと、はっきり書いてあるもの：その文を、公式の文のまま持つ', () => {
  for (const text of [
    '予算の上限に達したため、受付を終了しました。',
    '本年度の支援申込受付は終了いたしました。',
    '新規申請の受付は、令和8年10月31日で締め切りました。',
    '令和8年度の募集は終了しました。',
    '本事業の公募は、令和8年9月30日（水）17時をもちまして終了いたしました。',
    'ご好評につき、募集は終了しました。',
    '交付申請の受付は締め切っております。'
  ]) assert.deepEqual(read(text), { over: text }, text);
  assert.equal(read('申請の受付を終了しています').over, '申請の受付を終了しています');
  // ほかの文のあいだにあっても
  assert.equal(read('受付は終了しました。次回の公募は令和9年4月を予定しています。').over, '受付は終了しました。');
  assert.equal(read('●重要なお知らせ（令和8年12月1日更新）\n本事業の新規申請の受付は終了いたしました。\n■目的\n省エネを進めます。').over, '本事業の新規申請の受付は終了いたしました。');
  // 採択された人だけが使う画面
  assert.ok(read('こちらは令和8年度（1年目）の支給決定を受けている事業者が使用する、2年目の申請画面です。').over);
});

test('受付の終わりを言っていないもの・ほかのことの終わり・迷うものは、読まない（受付中の補助金を隠さない）', () => {
  for (const text of [
    // これから終わるかもしれない、という決まり文句
    '予算上限に達した時点で受付が終了します。', '予算の上限に達した場合は、受付期間内でも受付を終了します。', '期限前に予算が上限に達した場合は受付を終了いたします。',
    '申請受付が終了した場合は、ホームページでお知らせします。', '公募は終了しましたら、お知らせします。', '申請者の受付は終了いたしましたら連絡します。', '受付期間内であっても予算がなくなり次第、受付を終了しました場合は',
    // 申し込みでないものの終わり
    'オンライン説明会の申込受付は終了しました。', '募集説明会は終了しました。', '見学会の募集は終了しました。', '寄附の募集は終了しました。', 'モニターの募集は終了しました。', '相談の受付は終了しました。', '申請受付システムのメンテナンスは終了しました。', '本補助金は終了しました。', '■説明会\n申込受付は終了しました。',
    // 一部だけの終わり
    'Aコースの受付は終了しました。Bコースは受付中です。', '■Aコース\n受付は終了しました。\n■Bコース\n随時受付', '【Aコース】受付は終了しました。', '予算の上限に達したAコースは受付を終了しました。', '東京会場は、受付を終了しました。', '郵送による申請の受付は終了しました。電子申請のみ受け付けています。',
    // ほかの回・ほかの年度の終わり、このあとにまた受け付けるもの
    '第1回の受付は終了しました。第2回の受付期間は、令和9年1月10日から1月31日までです。', '■第1次公募\n受付は終了しました。\n■第2次公募\n近日公開', '【2次公募】受付は終了しました。', '申請受付は終了しました。（第1期）', '前期の募集は終了しました。後期の募集期間：令和8年10月1日～令和9年1月31日',
    '募集は終了しました。現在、二次募集を受付中です。', '申請は終了しましたが、追加募集を予定しています。受付期間：令和9年1月10日～2月10日', '令和7年度の募集は終了しました。', '昨年度の募集は終了しました。', '令和7年度補正予算の公募は終了しました。',
    // 採択のあとの手続きの案内
    '本補助金の交付決定を受けた方は、実績報告を提出してください。', '交付決定を受けた事業者は、変更承認申請書を提出してください。'
  ]) assert.deepEqual(read(text), {}, text);
  // 受付の始まる前の窓口は、「終了しました」と書いてあっても、前の回のこと
  assert.deepEqual(read('受付は終了しました。', { start: '2027-01-15' }), {});
});

test('申請の締切：一覧の日付より早い日が、受付の欄に書いてあるとき、その日と時刻を読む', () => {
  for (const [text, want, start] of [
    ['受付期間：令和8年4月1日(水)～令和9年1月29日(金)（土日祝を除く）', '2027-01-29'],
    ['申請期限：令和9年2月26日又は予算の上限に達した日のいずれか早い日', '2027-02-26'],
    ['申請期限\n令和9年1月29日（金）（必着）', '2027-01-29'],
    ['申請期限令和９年２月26日※予算の範囲内で実施する補助金です。', '2027-02-26'],
    ['交付申請は令和８年12月28日（月）締め切りです。実績報告は令和９年１月12日（火）から受付を開始します。', '2026-12-28'],
    ['【交付申請受付期間】\n令和8年5月18日（月）～令和9年2月28日（日）17：00\n【お問い合わせ先】', '2027-02-28 17:00', '2026-05-18'],
    ['受付期間：2026年6月1日（月）から2027年1月15日（金）正午まで', '2027-01-15 12:00', '2026-06-01'],
    ['申請期間 令和8年4月1日～12月25日', '2026-12-25'],
    ['応募締切：2027年1月8日（金）午後5時必着', '2027-01-08 17:00'],
    ['申請書の提出期限は、令和9年1月29日（金曜日）です。', '2027-01-29'],
    ['公募期間 R8.6.15～R9.1.29', '2027-01-29', '2026-06-15'],
    // もう過ぎた日も（一覧の日付のほうが、採択のあとの手続きのために先になっている窓口）
    ['エントリー申請受付期間 令和8年8月17日（月）～9月7日（月）', '2026-09-07', '2026-08-17'],
    // 前の年度の終わりは読まず、今年度の期間だけを読む
    ['令和7年度の受付は終了しました。令和8年度の受付期間は令和8年4月1日から令和9年2月28日までです。', '2027-02-28']
  ] as const) assert.equal(due(text, start ? { start } : {}), want, text);
  assert.equal(read('申請期限　令和9年2月26日（金）\n※予算の範囲内で実施する補助金です。').due?.quote, '申請期限 令和9年2月26日（金）', '文は、公式の文のまま（空白と改行だけをまとめる）');
});

test('申請の締切：ほかのものの期限・ほかの回の期間・はっきりしないものは、読まない（一覧の日付のまま）', () => {
  for (const text of [
    // 一覧の日付と同じ・それより遅い
    '受付期間：令和8年4月1日～令和9年3月31日', '申請期限：令和9年4月30日',
    // ほかのものの期限
    '実績報告書の提出期限：令和9年2月28日', '変更申請の受付期間：令和8年4月1日～令和8年12月28日', '補助対象期間：令和8年4月1日から令和9年2月28日まで', '見学会の申込期限：令和8年12月25日', '■説明会\n申込期限：令和8年12月25日', '（２）説明会の申込締切　令和8年12月25日', '受講申込期限：令和8年12月25日', '事前申請期限：令和8年12月25日',
    // 回・期・区分ごとの期限
    '受付期間：令和8年4月1日～令和8年6月30日（第1回）、令和8年9月1日～令和8年10月31日（第2回）', '第1回受付期間：令和8年4月1日～令和8年6月30日', '1次募集：募集期間 令和8年4月1日～令和8年6月30日', '受付期間 令和8年4月1日～6月30日、9月1日～令和9年1月31日', '申請期限 令和8年12月25日（第3四半期分）', '申請期限：令和8年12月25日（金）（4月～9月実施分）',
    // 日が決まっていない・条件つき
    '申請期間：令和8年4月27日から予算額に達するまで', '申請期間：令和8年4月1日から随時受け付けます。', '交付申請受付期間：令和8年4月1日～令和9年1月頃', '申請期限：事業完了後30日以内または令和9年2月28日のいずれか早い日', '申請期限：事業完了日から30日以内又は令和9年2月26日のいずれか早い日', '交付申請期間：採択通知後から令和9年2月28日まで', '交付申請は令和8年12月28日までに事業を開始する場合に限ります。', '当初の交付申請提出期限の令和8年12月25日(金)17時までに申請をした住宅',
    // 延びた・まだ受け付ける
    '申請期限：令和9年2月26日（延長しました）。受付期間を延長しています。', '申込締切12月18日（金）※間に合わない場合は下記までご連絡ください。',
    // 前の年度の説明が残っているもの
    '受付期間：令和7年4月1日～令和8年2月28日', '受付期間：令和7年4月1日～令和8年4月30日', '申請期限 令和8年4月3日',
    // 締切でない日付
    '申請書の様式は、令和8年12月25日に更新しました。', '受付期間についてはホームページをご覧ください（最終更新日：令和8年12月1日）。', '申請は令和8年4月1日から受け付けます。', '募集期間：令和8年8月1日から翌年の1月29日まで'
  ]) assert.deepEqual(read(text), {}, text);
  // 2つの日が書いてあるときも（どちらが今かを、機械では決めない）
  assert.deepEqual(read('申請期限：令和8年12月25日\n申請期限：令和9年1月29日'), {});
});

test('公式の文は、長いものは切って持ち、長い説明でも読む時間はのびない', () => {
  const long = `申請期限：令和9年2月26日（${'土日祝日を除く、'.repeat(40)}必着）`;
  const q = read(long).due?.quote;
  if (q) assert.ok(q.length <= QUOTE_MAX + 1, `${q.length}字`);
  for (const piece of ['受付は', '申請期限：', '令和8年', '（', '終了しました', '～', '1', ' ']) {
    const at = performance.now();
    read(piece.repeat(Math.floor(100_000 / piece.length)));
    assert.ok(performance.now() - at < 5000, piece);
  }
});

/* ---------- 読んだことを、補助金の一覧に当てる ---------- */

const row = (id: string, over: Record<string, unknown> = {}) => ({ id, title: `〇〇補助金 ${id}`, target_area_search: '全国', subsidy_max_limit: 1_000_000, acceptance_start_datetime: '2026-04-01T00:00:00.000Z', acceptance_end_datetime: '2027-03-31T08:00:00.000Z', target_number_of_employees: null, ...over });
const grant = (id = 'a0W1', over: Record<string, unknown> = {}): JGrant => grantFromApi(row(id, over))!;
const OVER: GrantWindow = { read: '2026-12-24', end: '2027-03-31', over: '受付は終了しました。' };
const DUE: GrantWindow = { read: '2026-12-24', end: '2027-03-31', due: { date: '2027-02-28', time: '15:00', quote: '申請期限 令和9年2月28日 15時' } };

test('読んだことの当て方：終わった窓口には印と公式の文、早い締切には、その日・公式の文・一覧に載っている日付', () => {
  const g = grant();
  assert.deepEqual([g.end, g.endTime, g.procedure, g.told], ['2027-03-31', '17:00', undefined, undefined]);
  const over = markGrant(g, OVER);
  assert.deepEqual([over.procedure, over.end, over.endTime, over.told], [true, '2027-03-31', '17:00', { quote: '受付は終了しました。', read: '2026-12-24' }]);
  const cut = markGrant(g, DUE);
  assert.deepEqual([cut.procedure, cut.end, cut.endTime, cut.told], [undefined, '2027-02-28', '15:00', { quote: '申請期限 令和9年2月28日 15時', read: '2026-12-24', listed: '2027-03-31', listedTime: '17:00' }]);
  // 説明に時刻が無ければ、時刻は言わない（一覧の時刻は、一覧の日のもの）
  assert.equal('endTime' in markGrant(g, { ...DUE, due: { date: '2027-02-28', quote: '申請期限 令和9年2月28日' } }), false);
  // 何度当てても同じ。読んだことが消えれば（書きかわった）、一覧の姿に戻る
  for (const [marked, w] of [[over, OVER], [cut, DUE]] as const) {
    assert.equal(JSON.stringify(markGrant(marked, w)), JSON.stringify(marked));
    assert.equal(JSON.stringify(markGrant(marked, { read: '2026-12-31', end: '2027-03-31' })), JSON.stringify(g));
    assert.equal(JSON.stringify(markGrant(marked)), JSON.stringify(g));
  }
  // 一覧の締切と同じ日・それより遅い日は、当てない
  assert.equal(JSON.stringify(markGrant(g, { ...DUE, due: { date: '2027-03-31', quote: '申請期限 令和9年3月31日' } })), JSON.stringify(g));
});

test('読んだあとで一覧の締切が変わった窓口には、読んだことを当てない（前の回の「受付は終了しました」で、また始まった受付を隠さない）', () => {
  const longer = grant('a0W1', { acceptance_end_datetime: '2027-06-30T08:00:00.000Z' });
  assert.equal(JSON.stringify(markGrant(longer, OVER)), JSON.stringify(longer));
  assert.equal(JSON.stringify(markGrant(longer, DUE)), JSON.stringify(longer));
  // 締切のない窓口は、読んだときも無ければ、当てる
  const open = grant('a0W1', { acceptance_end_datetime: null });
  assert.equal(markGrant(open, { read: '2026-12-24', over: '受付は終了しました。' }).procedure, true);
});

test('読む順：一覧の締切が変わったもの → まだ読んでいないもの（全国向けの新しいものから、締切の近い順）→ 前に取れなかったもの → 日のたったもの', () => {
  const g = (id: string, end: string, area = '東京都') => grant(id, { acceptance_end_datetime: `${end}T08:00:00.000Z`, target_area_search: area });
  const grants = [
    g('fresh', '2027-03-31'), g('old2', '2027-03-31'), g('old1', '2027-03-31'), g('shut', '2027-03-31'), g('shutNow', '2027-03-31'), g('failed', '2027-01-05'), g('failedNow', '2027-01-05'),
    g('later', '2027-02-28'), g('soon', '2026-12-28'), g('news', '2027-03-31', '全国'), g('known', '2027-01-31', '全国'), g('moved', '2027-05-31'), g('passed', '2027-03-31'),
    grant('proc', { title: '〇〇補助金（実績報告）' })
  ];
  const w = (r: string, more: GrantWindow = {}): GrantWindow => ({ read: r, end: '2027-03-31', ...more });
  const state: GrantsRead = { windows: {
    fresh: w('2026-12-20'), old1: w('2026-12-15'), old2: w('2026-12-17'), shut: w('2026-12-21', { over: '受付は終了しました。' }), shutNow: w('2026-12-22', { over: '受付は終了しました。' }),
    failed: { tried: '2026-12-23' }, failedNow: { tried: TODAY }, moved: w('2026-12-23'), passed: w('2026-12-22', { due: { date: '2026-12-23', quote: '申請期限 12月23日' } })
  } };
  assert.deepEqual(readQueue(grants, state, { 'jgrants:known': '2026-12-01T00:00:00.000Z' }, TODAY).map(x => x.id), ['passed', 'moved', 'news', 'soon', 'known', 'later', 'failed', 'shut', 'old1', 'old2']);
  // 過ぎた締切は、過ぎてから読み直したら、もう急がない
  assert.deepEqual(readQueue([grants.at(-2)!], { windows: { passed: w(TODAY, { due: { date: '2026-12-23', quote: '申請期限 12月23日' } }) } }, {}, TODAY), []);
});

/* ---------- 収集の中で ---------- */

type Answer = (id: string, init: RequestInit | undefined) => Response | Promise<Response>;

/** 一覧には rows を、1件ずつの記録には answer を返す、にせのJグランツ */
function portal(rows: Record<string, unknown>[], answer: Answer, now = NOW) {
  const asked: string[] = [];
  const logs: string[] = [];
  const state: CollectorState = { http: {}, seen: {}, gian: {}, grants: { windows: {} } };
  const clock = { now };
  const http = new PoliteClient({
    userAgent: 'yukue-collector/0.1 (test)', minIntervalMs: 0, timeoutMs: 5000, state: state.http, sleep: async () => {}, now: () => clock.now.getTime(),
    fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/robots.txt')) return new Response('User-agent: *\nDisallow:\n');
      const id = /\/subsidies\/id\/([A-Za-z0-9]+)$/.exec(url)?.[1];
      if (!id) return Response.json({ result: rows });
      asked.push(id);
      return answer(id, init);
    }) as typeof fetch
  });
  const run = () => jgrantsSource.run({ http, now: clock.now, state, log: m => logs.push(m) } satisfies Ctx);
  return { run, asked, logs, state, clock };
}
const record = (id: string, detail: string | null) => Response.json({ result: [{ id, detail, attachments: 'A'.repeat(50) }] });

test('収集：読んだ受付の終わりは、その回の一覧と動きから効く（終わった窓口は動きに出さず、早い締切は動きの締切にもなる）', async () => {
  const s = portal([row('a0Wover'), row('a0Wdue'), row('a0Wopen')], id => record(id, { a0Wover: '受付は終了しました。', a0Wdue: '申請期限：令和9年2月26日（金）' }[id] ?? '省エネ設備の導入を助けます。'));
  const r = await s.run();
  assert.deepEqual(s.asked.sort(), ['a0Wdue', 'a0Wopen', 'a0Wover']);
  assert.deepEqual(r.grants?.map(g => [g.id, g.end, g.endTime ?? '', g.procedure ?? false]), [['a0Wdue', '2027-02-26', '', false], ['a0Wopen', '2027-03-31', '17:00', false], ['a0Wover', '2027-03-31', '17:00', true]]);
  assert.deepEqual(r.items.map(i => [i.id, i.deadline, i.deadlineTime]), [['jgrants:a0Wdue', '2027-02-26', undefined], ['jgrants:a0Wopen', '2027-03-31', '17:00']]);
  assert.deepEqual(s.state.grants, { windows: {
    a0Wover: { read: TODAY, end: '2027-03-31', over: '受付は終了しました。' },
    a0Wdue: { read: TODAY, end: '2027-03-31', due: { date: '2027-02-26', quote: '申請期限：令和9年2月26日（金）' } },
    a0Wopen: { read: TODAY, end: '2027-03-31' }
  } });
  assert.match(s.logs.join('\n'), /公式の説明：3件を読み、2件に受付の終わりが書いてありました。まだ読んでいないもの 0件/);
  // 同じ日の次の回は、もう読みに行かない。一覧から消えた窓口のことは忘れる
  const again = await s.run();
  assert.equal(s.asked.length, 3);
  assert.deepEqual(again.grants, r.grants);
  assert.deepEqual(Object.keys(s.state.http).filter(u => u.includes('/id/')), [], '1件ずつの記録は、変化を見る記録に残さない');
});

test(`収集：1回に読むのは${GRANT_READ_LIMIT}件まで。頭の部分だけを受け取り、大きな添付のファイルは受け取らない`, async () => {
  const rows = Array.from({ length: GRANT_READ_LIMIT + 3 }, (_, i) => row(`a0W${String(i).padStart(2, '0')}`, { target_area_search: '東京都' }));
  let sent = 0;
  const s = portal(rows, id => {
    const head = new TextEncoder().encode(JSON.stringify({ result: [{ id, detail: '受付は終了しました。', data: '' }] }).slice(0, -4));
    let n = 0;
    return new Response(new ReadableStream({
      pull(c) {
        c.enqueue(n++ ? new Uint8Array(64 * 1024).fill(65) : head);
        sent += 64 * 1024;
        if (n > 1000) c.close();
      }
    }), { headers: { 'content-type': 'application/json' } });
  });
  const r = await s.run();
  assert.equal(s.asked.length, GRANT_READ_LIMIT);
  assert.equal(r.grants?.filter(g => g.procedure).length, GRANT_READ_LIMIT);
  assert.ok(sent < GRANT_READ_LIMIT * HEAD_BYTES * 3, `${Math.round(sent / 1024)}KB`);
  assert.match(s.logs.join('\n'), /まだ読んでいないもの 3件/);
  // 次の回は、残りを読む
  await s.run();
  assert.equal(new Set(s.asked).size, GRANT_READ_LIMIT + 3);
});

test('収集：断られたら（429・403・5xx）、やり直さずにやめて1日休む。補助金の一覧は、そのまま出す', async () => {
  for (const status of [429, 403, 503]) {
    const s = portal([row('a0W1'), row('a0W2'), row('a0W3')], () => new Response('', { status }));
    const r = await s.run();
    assert.equal(s.asked.length, 1, `${status}：1件目でやめる`);
    assert.equal(r.grants?.length, 3);
    assert.equal(s.state.grants?.refusedAt, NOW.toISOString());
    assert.match(s.logs.join('\n'), /断られたので、ここでやめて1日休みます（HTTP /);
    // 1日たつまでは、読みに行かない
    s.clock.now = new Date(NOW.getTime() + 23 * 3600_000);
    await s.run();
    assert.equal(s.asked.length, 1);
    assert.match(s.logs.at(-1)!, /前に断られてから、1日たっていません/);
    s.clock.now = new Date(NOW.getTime() + 25 * 3600_000);
    await s.run();
    assert.equal(s.asked.length, 2, '1日たったら、また読む');
  }
});

test('収集：通信の失敗が続いたらやめる。その窓口の記録だけが無い・説明が読み取れないものは、飛ばして次を読み、次の日にまた試す', async () => {
  const down = portal([row('a0W1'), row('a0W2'), row('a0W3')], () => { throw new TypeError('fetch failed'); });
  assert.equal((await down.run()).grants?.length, 3);
  assert.equal(down.asked.length, 2);
  assert.equal(down.state.grants?.refusedAt, undefined);
  assert.match(down.logs.join('\n'), /続けて取れなかったので、ここでやめます/);

  const odd = portal([row('a0W1'), row('a0W2'), row('a0W3'), row('a0W4')], id => (id === 'a0W1' ? new Response('', { status: 404 }) : id === 'a0W2' ? Response.json({ result: [] }) : record(id, id === 'a0W3' ? null : '受付は終了しました。')));
  const r = await odd.run();
  assert.equal(odd.asked.length, 4);
  assert.deepEqual(r.grants?.filter(g => g.procedure).map(g => g.id), ['a0W4']);
  assert.deepEqual(odd.state.grants?.windows, { a0W1: { tried: TODAY }, a0W2: { tried: TODAY }, a0W3: { read: TODAY, end: '2027-03-31' }, a0W4: { read: TODAY, end: '2027-03-31', over: '受付は終了しました。' } });
  await odd.run();
  assert.equal(odd.asked.length, 4, 'その日のうちは、取りに行かない');
  odd.clock.now = new Date(NOW.getTime() + 24 * 3600_000);
  await odd.run();
  assert.deepEqual(odd.asked.slice(4).sort(), ['a0W1', 'a0W2']);
});

test('収集：前に読んだことは、読み直して取れなかったときも残す。読み直して書きかわっていれば、公募に戻す', async () => {
  let text: string | null = '受付は終了しました。';
  const s = portal([row('a0W1')], id => (text === null ? new Response('', { status: 404 }) : record(id, text)));
  assert.equal((await s.run()).grants?.[0]?.procedure, true);
  s.clock.now = new Date(NOW.getTime() + 3 * 24 * 3600_000);
  text = null;
  assert.equal((await s.run()).grants?.[0]?.procedure, true);
  assert.equal(s.state.grants?.windows.a0W1?.tried, '2026-12-27');
  s.clock.now = new Date(NOW.getTime() + 4 * 24 * 3600_000);
  text = '追加の公募を始めました。';
  const back = await s.run();
  assert.equal('procedure' in back.grants![0]!, false);
  assert.deepEqual(s.state.grants?.windows.a0W1, { read: '2026-12-28', end: '2027-03-31' });
  assert.equal(s.asked.length, 3);
});

/* ---------- 動きの項目を、一覧のいまの姿にそろえる ---------- */

test('動きの項目は、補助金の一覧のいまの姿にそろえる：延びた締切・早まった締切・金額。終わった窓口は外す', () => {
  const g = grant();
  const item = grantToItem(g, NOW);
  assert.deepEqual(rederiveGrantItem(item, g), item, '変わっていなければ、同じ');
  const longer = rederiveGrantItem(item, grant('a0W1', { acceptance_end_datetime: '2027-06-30T14:59:00.000Z', subsidy_max_limit: 0 }))!;
  assert.deepEqual([longer.deadline, longer.deadlineTime, longer.amount, longer.summary], ['2027-06-30', undefined, undefined, 'Jグランツに掲載された補助金です。締切は2027年6月30日（水）です。対象地域は全国です。']);
  assert.deepEqual([longer.date, longer.firstSeen], [item.date, item.firstSeen], '載った日は変えない');
  const cut = rederiveGrantItem(item, markGrant(g, DUE))!;
  assert.deepEqual([cut.deadline, cut.deadlineTime, cut.summary], ['2027-02-28', '15:00', 'Jグランツに掲載された補助金です。締切は2027年2月28日（日）15時です。対象地域は全国です。']);
  assert.deepEqual(rederiveGrantItem(cut, markGrant(g, DUE)), cut);
  assert.deepEqual(Object.keys(cut).slice(Object.keys(cut).indexOf('deadline')).slice(0, 2), ['deadline', 'deadlineTime']);
  assert.equal(rederiveGrantItem(item, markGrant(g, OVER)), null);
  // 一覧から消えた窓口は、項目に残っている値のまま
  assert.deepEqual(rederiveGrantItem(cut), cut);
});

test('動きの項目：AIが整えた文は、締切が変わったら捨てて、規則の文に戻す（文の中の前の締切を残さない）', () => {
  const g = grant();
  const ai: UpdateItem = { ...grantToItem(g, NOW), title: 'やさしく直した題', originalTitle: g.title, summary: '省エネ設備を助けます。締切は2027年3月31日です。', qa: { what: '設備の費用です。', who: '会社です。', when: '2027年3月31日までです。' }, enriched: 'ai' };
  assert.deepEqual(rederiveGrantItem(ai, g), ai, '締切が同じなら、AIの文のまま');
  const back = rederiveGrantItem(ai, grant('a0W1', { acceptance_end_datetime: '2027-06-30T14:59:00.000Z' }))!;
  assert.deepEqual([back.title, back.summary, back.enriched, back.qa, back.originalTitle, back.deadline], [g.title, 'Jグランツに掲載された補助金です。締切は2027年6月30日（水）です。対象地域は全国です。', 'rules', undefined, undefined, '2027-06-30']);
  // 時刻が分かっただけなら、文はそのまま（日付は変わっていない）
  const { deadlineTime: _t, ...untimed } = ai;
  const timed = rederiveGrantItem(untimed, g)!;
  assert.deepEqual([timed.summary, timed.enriched, timed.deadlineTime], [ai.summary, 'ai', '17:00']);
  // 人が書いた文は、いつも、そのまま。締切の欄だけをそろえる
  const hand = rederiveGrantItem({ ...ai, enriched: 'curated' }, grant('a0W1', { acceptance_end_datetime: '2027-06-30T14:59:00.000Z' }))!;
  assert.deepEqual([hand.title, hand.enriched, hand.deadline], ['やさしく直した題', 'curated', '2027-06-30']);
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { jsonTrouble } from '../../shared/jsonTrouble.ts';
import type { CalendarEntry, ThemeId, UpdateItem, UpdatesFile, UpdateType } from '../../shared/types.ts';
import { buildMatters, loadCuratedMatters } from '../src/derive/matters.ts';
import { kakugiToItems } from '../src/sources/kakugi.ts';
import { classifyDefs } from '../src/sources/registry.ts';
import { plainSentence } from '../src/sources/wording.ts';
import { handsBehind, reclassify } from '../src/store.ts';

// 人が書いたもの（yukue/data の updates/curated.json・matters/curated.json・calendar.json）が、決まりどおりに書いてあるか。
// 制度（programs/curated.json）は、画面のテスト（web/src/lib/programs.real.test.ts）が確かめる。
//
// ここが落ちるのは、人が書いたものを直したときと、国会で法案が先へ進んで、人が書いた動きが前の段階のままになったとき。収集のしくみの
// こわれではないので、毎日の収集は、ここを見ない（npm run test:collect には入れない）。Yukue CI（npm test）で走る。
const DATA = fileURLToPath(new URL('../../data/', import.meta.url));
/** データのファイルを読む。書きまちがいがあれば、ファイルの名前と行を言って落ちる */
const json = <T>(path: string): T => {
  const body = readFileSync(join(DATA, path), 'utf8');
  try {
    return JSON.parse(body) as T;
  } catch {
    throw new Error(`data/${path}（${jsonTrouble(body)}）`);
  }
};
const MATTERS = join(DATA, 'matters/curated.json');

const Ymd = z.iso.date();
const Https = z.string().regex(/^https:\/\/\S+$/, 'https のアドレス');
const TYPES = ['law', 'budget', 'tax', 'system', 'grant', 'news'] as const satisfies readonly UpdateType[];
const THEMES = ['social', 'debt', 'local', 'defense', 'infra', 'edu', 'industry', 'other', 'whole'] as const satisfies readonly ThemeId[];
const text = z.string().min(1);

/** 人が書いた動きの形。知らない名前の欄は、書きまちがい（読み込みでは、黙って捨てられる）なので通さない */
const HandS = z.strictObject({
  id: z.string().regex(/^curated:[a-z0-9-]+$/, 'curated: で始まる id'),
  date: Ymd, type: z.enum(TYPES), theme: z.enum(THEMES), title: text, summary: text, ministry: text,
  amount: text.optional(), deadline: Ymd.optional(),
  stage: z.strictObject({ steps: z.array(text).min(1), index: z.number().int().min(0), label: text }).refine(s => s.index < s.steps.length, 'index が steps の範囲にない').optional(),
  qa: z.strictObject({ what: text, who: text, when: text }).optional(),
  links: z.array(z.strictObject({ name: text, url: Https })).min(1),
  sourceId: z.literal('curated'), firstSeen: z.iso.datetime(), importance: z.number().int().min(0).max(100), enriched: z.literal('curated')
});
const CalendarS = z.strictObject({ date: Ymd, when: text, title: text, note: z.string(), updateId: text.optional() });

/** 形のちがうところを、どの項目の、どの欄かが分かる1行に */
function wrong(schema: z.ZodType, items: unknown[], name: (item: unknown, n: number) => string): string[] {
  return items.flatMap((item, n) => {
    const r = schema.safeParse(item);
    return r.success ? [] : r.error.issues.map(i => `${name(item, n)}：${i.path.join('.') || '（項目）'} ${i.message}`);
  });
}

test('人が書くファイルは、どれも JSON として読める（読めなければ、ファイルの名前と行を言う）', () => {
  for (const file of ['updates/curated.json', 'matters/curated.json', 'calendar.json', 'programs/curated.json', 'budget/current.json']) assert.ok(json(file), file);
});

test('人が書いた動き（updates/curated.json）：欄の名前と形が決まりどおりで、id が重ならない', () => {
  const { items } = json<UpdatesFile>('updates/curated.json');
  assert.ok(items.length > 0);
  assert.deepEqual(wrong(HandS, items, (i, n) => (i as Partial<UpdateItem>)?.id ?? `${n + 1}件め`), []);
  assert.equal(new Set(items.map(i => i.id)).size, items.length);
});

test('人が書いた動き（updates/curated.json）：指している法案が先へ進んでいたら、書き直す', () => {
  // 画面は、それまでのあいだ、法案の集めた題と説明を出す（store.ts の liveHand）。毎日の収集でも「△」で知らせる
  const gian = json<Record<string, { item?: UpdateItem }>>('state/gian.json');
  const bills = reclassify(Object.values(gian).map(g => g.item).filter((i): i is UpdateItem => !!i), classifyDefs()).items;
  assert.deepEqual(handsBehind(json<UpdatesFile>('updates/curated.json').items, bills).map(h => `${h.id}：${h.own} → ${h.live}`), []);
});

test('これからの予定（calendar.json）：形が決まりどおりで、日の決まった予定は、見せる日付（when）が date と同じ日と曜日', () => {
  const items = json<CalendarEntry[]>('calendar.json');
  assert.deepEqual(wrong(CalendarS, items, (i, n) => (i as Partial<CalendarEntry>)?.title ?? `${n + 1}件め`), []);
  for (const c of items) {
    const day = new Date(`${c.date}T00:00:00Z`);
    const written = `${day.getUTCMonth() + 1}.${day.getUTCDate()} ${'日月火水木金土'[day.getUTCDay()]}`;
    // 日が決まっていなければ「12月下旬」のように書く。画面は、そのまま出して、残りの日数を出さない
    if (/\d[./]\d|日/.test(c.when)) assert.equal(c.when, written, `${c.title}：日の決まった予定は「12.25 金」の形`);
    else assert.match(c.when, /[月年春夏秋冬]|未定|未公表/, `${c.title}：いつごろかを書く`);
  }
  const hands = new Set(json<UpdatesFile>('updates/curated.json').items.map(i => i.id));
  assert.deepEqual(items.filter(c => c.updateId?.startsWith('curated:') && !hands.has(c.updateId)).map(c => c.updateId), [], '人が書いた動きにない id');
});

test('人が定義した案件（matters/curated.json）：書きまちがいがなく、人が書いた点の引用と時期の書き方が決まりどおり', () => {
  const r = loadCuratedMatters(MATTERS);
  assert.deepEqual(r.errors, []);
  assert.equal(new Set(r.defs.map(d => d.id)).size, r.defs.length, 'id が重ならない');
  for (const d of r.defs) {
    assert.ok(d.links.every(l => l.url.startsWith('https://')), d.id);
    for (const o of d.open ?? []) {
      if (o.basis === 'said') assert.ok(o.quote, `${d.id}: said には引用が要る`);
      else assert.equal(o.quote, undefined, `${d.id}: silent に引用は付けない`);
      assert.ok([...o.s].length <= 6, `${d.id}: s は6字まで: ${o.s}`);
    }
    if (d.next) assert.ok(/未公表|例年は|日に|月に/.test(d.next.when), `${d.id}: next.when はページの言葉か、例年の時期と分かる書き方: ${d.next.when}`);
    // 目安の時期（「例年は12月下旬」）には、その時期の終わりの日も書く（過ぎたあとに、これからの予定として出さないため）
    if (d.next && /例年は|月に|日に/.test(d.next.when)) assert.match(d.next.until ?? '', /^\d{4}-\d{2}-\d{2}$/, `${d.id}: 目安の時期には、その終わりの日（next.until）を書く`);
  }
});

test('人が書いた説明（updates/curated.json・matters/curated.json）は、説明と「何が変わる／だれに関係／いつから」のどの文も、です・ますで終える', () => {
  const texts: [string, string][] = [];
  for (const u of [...json<UpdatesFile>('updates/curated.json').items, ...loadCuratedMatters(MATTERS).defs]) {
    if (u.summary) texts.push([u.id, u.summary]);
    for (const [k, v] of Object.entries(u.qa ?? {})) texts.push([`${u.id} ${k}`, v]);
  }
  assert.ok(texts.length > 0);
  // 例外として認める文（ここに足すときは、なぜ、です・ますにできないかを書く）。いまは無い
  const ALLOWED: string[] = [];
  const plain = texts.map(([where, t]) => [where, plainSentence(t)] as const).filter(([, s]) => s !== null && !ALLOWED.includes(s));
  assert.deepEqual(plain, []);
});

// 予算の案件の、段階を進める決まり（stageRules）。発表の書き方を1つずつ当てて、起きたことだけで進むことを確かめる。
// 人が書いた「いま」（cur）と出来事は、ことが進むたびに書きかえるものなので、外して始めから読ませる。発表の文は、定義の id
// （m:r8-hosei2＝令和8年度の補正予算第2号、m:r9-budget＝令和9年度予算）から作るので、次の年度の定義を足しても、消しても、そのまま確かめられる
const defs = loadCuratedMatters(MATTERS).defs;
const start = defs.map(d => ({ ...d, cur: 0, events: [] }));
const zen = (n: number) => String(n).replace(/\d/g, c => '０１２３４５６７８９'[Number(c)]!);
const supplements = defs.flatMap(d => { const m = /^m:r(\d+)-hosei(\d+)$/.exec(d.id); return m ? [{ d, y: Number(m[1]), n: Number(m[2]) }] : []; });
const initials = defs.flatMap(d => { const m = /^m:r(\d+)-budget$/.exec(d.id); return m ? [{ d, y: Number(m[1]) }] : []; });

/** この題と要約の動きが来たとき、ひも付いた案件ごとの［いまの段階、その出来事を置いた段階］ */
function readAs(title: string, summary: string): Record<string, (number | undefined)[]> {
  const u: UpdateItem = {
    id: 'x:1', date: '2026-12-03', type: 'news', theme: 'other', title, summary, ministry: '財務省', sourceId: 'mof',
    links: [{ name: '財務省', url: 'https://www.mof.go.jp/x.html' }], firstSeen: '2026-12-03T00:00:00.000Z', importance: 30, enriched: 'rules'
  };
  const ms = buildMatters({ items: [u], hidden: [], defs: start, gian: {}, prev: [] }).matters;
  return Object.fromEntries(ms.filter(m => m.updateIds.includes('x:1')).map(m => [m.id, [m.cur, m.events.find(e => e.updateId === 'x:1')?.at]]));
}

test('予算の案件：段階の並びは、2番めが政府案、3番めが国会、4番めが成立、5番めが執行（下の確かめは、この並びで読む）', () => {
  for (const { d } of [...supplements, ...initials]) {
    assert.match(d.steps[1] ?? '', /政府案/, d.id);
    assert.match(d.steps[2] ?? '', /国会/, d.id);
    assert.deepEqual(d.steps.slice(3), ['成立', '執行', '決算'], d.id);
  }
});

test('予算の案件：まだ起きていないこと（「成立を前提に」「成立しなかった場合」「成立した後」「成立すれば」「閣議決定に向けて」）を指す発表では、段階を進めない', () => {
  for (const { d, y, n } of supplements) {
    const call = `令和${y}年度補正予算（第${n}号）に係る事業の公募`;
    for (const [title, summary] of [
      [`令和${y}年度第${n}次補正予算に係る事業の公募予告`, `令和${y}年度第${n}次補正予算の成立を前提に、公募の予告を行います。`],
      [`令和${y}年度補正予算（第${n}号）の成立を前提とした公募`, ''],
      ['総合経済対策を閣議決定しました', `経済対策を閣議決定しました。第${n}次補正予算の編成を急ぎます。`],
      [`第${n}次補正予算案の閣議決定に向けた調整`, `第${n}次補正予算案は、来週に閣議決定する予定です。`],
      [`第${n}次補正予算の成立後に始める事業`, `補正予算（第${n}号）の成立後、速やかに受付を始めます。`],
      [call, `補正予算（第${n}号）が成立しなかった場合は、公募を取りやめます。`],
      [call, `本公募は、補正予算（第${n}号）の成立が前提です。`],
      [call, `補正予算（第${n}号）が成立すれば、受付を始めます。`],
      [call, `補正予算（第${n}号）が国会に提出された後に、公募を始めます。`],
      [call, `補正予算（第${n}号）案が閣議決定しなかった場合は、公募を取りやめます。`]
    ]) assert.deepEqual(readAs(title, summary), { [d.id]: [0, 0] }, `${title} ／ ${summary}`);
  }
  for (const { d, y } of initials) {
    const call = `令和${y}年度予算に係る事業の公募`;
    for (const [title, summary] of [
      [`令和${y}年度予算の成立を前提とした事前着手の受付`, `令和${y}年度予算の成立を前提とした事前の受付です。`],
      [call, `令和${y}年度予算が成立しなかった場合は、採択を取り消すことがあります。`],
      [call, `令和${y}年度予算が成立した後に、交付を決定します。`],
      [call, `令和${y}年度予算が成立すれば、4月に交付を決定します。`],
      [call, `令和${y}年度予算が成立しましたら、交付を決定します。`],
      [call, `令和${y}年度予算が成立していない場合は、交付できません。`],
      [call, `令和${y}年度予算の成立の見通しが立ち次第、お知らせします。`],
      [`${call}（予算の成立が前提）`, ''],
      [call, `令和${y}年度予算案が閣議決定されたら、内容をお知らせします。`]
    ]) assert.deepEqual(readAs(title, summary), { [d.id]: [0, 0] }, `${title} ／ ${summary}`);
  }
});

test('予算の案件：起きたことを言い切る発表で、まだ着いていない段階へ進む（成立した予算は、執行の段階へ。成立の動きは、成立の段階に置く）', () => {
  /** 人が書いた「いま」より先の段階だけを確かめる（もう過ぎた段階の決まりは、書かなくてよい） */
  const ahead = (d: (typeof defs)[number], cases: [string, string, number, number][]) => {
    for (const [title, summary, cur, at] of cases) if (at > d.cur) assert.deepEqual(readAs(title, summary), { [d.id]: [cur, at] }, `${title} ／ ${summary}`);
  };
  for (const { d, y, n } of supplements) {
    ahead(d, [
      [`令和${y}年度第${n}次補正予算案を閣議決定`, '', 1, 1],
      [`令和${y}年度第${n}次補正予算案閣議決定（令和${zen(y)}年12月10日）`, '', 1, 1],
      [`令和${y}年度補正予算（第${zen(n)}号）を国会に提出しました`, '', 2, 2],
      [`令和${y}年度補正予算（第${n}号）が成立しました`, '', 4, 3],
      // 財務省のページの書き方（「政府案」と「どおり」の間に空白が入ることがある）
      [`令和${y}年度補正予算（第${n}号）`, `令和${y}年度補正予算は 政府案 どおり成立しました。`, 4, 3]
    ]);
  }
  for (const { d, y } of initials) {
    ahead(d, [
      [`令和${y}年度予算の政府案を閣議決定`, '', 1, 1],
      [`令和${y}年度予算が成立しました`, '', 4, 3]
    ]);
  }
});

test('予算の案件：閣議案件（首相官邸）の「…補正予算（第2号）等について」「…の閣議で決定されました。」で、政府案の決定に進む', () => {
  // 2026年6月3日の閣議案件のページ（令和8年度の第1号のとき）と同じ書き方で作る
  const at = (name: string, ministry: string) => {
    const zenName = name.replace(/\d+/g, s => zen(Number(s)));
    const items = kakugiToItems([{ section: '一般案件', title: `${name}（決定）`, raw: `${zenName}（決定）`, ministry }], '2026121001', 'https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026121001.html', new Date('2026-12-10T12:00:00Z'));
    assert.ok(items.length === 1 && items[0]!.summary === '2026年12月10日（木）の閣議で決定されました。' && !items[0]!.noise, '閣議案件の要約は「X年X月X日（X）の閣議で決定されました。」');
    const ms = buildMatters({ items, hidden: [], defs: start, gian: {}, prev: [] }).matters;
    return Object.fromEntries(ms.filter(m => m.updateIds.includes(items[0]!.id)).map(m => [m.id, [m.cur, ...m.events.filter(e => e.updateId === items[0]!.id).map(e => e.at)]]));
  };
  for (const { d, y, n } of supplements.filter(s => s.d.cur < 1)) {
    for (const name of [`令和${y}年度一般会計補正予算（第${n}号）等について`, `令和${y}年度一般会計補正予算（第${n}号）について`]) assert.deepEqual(at(name, '財務省'), { [d.id]: [1, 1] }, name);
  }
  // 題に「予算」が無くても（「…歳入歳出概算について」）、ひも付いて、政府案の段階に置く
  for (const { d, y } of initials.filter(s => s.d.cur < 1)) assert.deepEqual(at(`令和${y}年度一般会計歳入歳出概算について`, '財務省'), { [d.id]: [1, 1] });
});

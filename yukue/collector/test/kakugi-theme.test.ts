import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { UpdateItem } from '../../shared/types.ts';
import { stageOf, themeOf } from '../src/classify.ts';
import { kakugiToItems, parseKakugiMeeting, rederiveKakugiItem } from '../src/sources/kakugi.ts';
import { classifyDefs } from '../src/sources/registry.ts';
import { reclassify } from '../src/store.ts';

/*
 * 閣議案件の分野。集めたとき（kakugiToItems）は題と担当府省から themeOf で決める。保存した項目に当て直すとき（rederiveKakugiItem。
 * reclassify コマンド）も、同じ呼び方で決め直す（前の決まりで発表元から付けた分野を、いまの決まりが付けないのに残さない）。
 * 項目は、保存した一覧（yukue/data/updates）にあるもの
 */

const NOW = new Date('2026-12-11T10:56:13.708Z');
const url = (key: string) => `https://www.kantei.go.jp/jp/kakugi/2026/kakugi-${key}.html#:~:text=a`;

/** 12月11日の回の一般案件。前の決まりは、発表元（総務省）から「地方」と読んでいた。地方交付税の「関連する動き」の先頭に出ていた */
const nhk: UpdateItem = {
  id: 'kakugi:2026121101:4882f0e440e7', date: '2026-12-11', type: 'system', theme: 'local',
  title: '日本放送協会令和7年度財産目録、貸借対照表、損益計算書、資本等変動計算書及びキャッシュ・フロー計算書並びにこれらに関する説明書並びに監査委員会及び会計監査人の意見書を国会に提出することについて',
  summary: '2026年12月11日（金）の閣議で決定されました。', ministry: '総務省', stage: stageOf('system', 2, '閣議決定'),
  links: [{ name: '首相官邸 閣議案件', url: url('2026121101') }], sourceId: 'kakugi', firstSeen: NOW.toISOString(), importance: 58, enriched: 'rules',
  section: '一般案件', mark: '決定'
};
/** 11月17日の回の配布の資料。首長の選挙なので、題のことばで地方 */
const kumamoto: UpdateItem = {
  id: 'kakugi:2026111701:12711fa9e96f', date: '2026-11-17', type: 'system', theme: 'local', title: '熊本市長選挙結果調',
  summary: '2026年11月17日（火）の閣議で、資料として配布されました。', ministry: '総務省', links: [{ name: '首相官邸 閣議案件', url: url('2026111701') }],
  sourceId: 'kakugi', firstSeen: NOW.toISOString(), importance: 15, noise: true, enriched: 'rules', section: '配布'
};

test('閣議案件の分野：当て直しで、いまの決まりの分野にする（放送の案件は地方でない。首長の選挙は地方のまま。AIが整えた項目には触らない）', () => {
  const fixed = rederiveKakugiItem(nhk);
  assert.equal(fixed.theme, 'other', '日本放送協会の財産目録は、地方の話ではない');
  assert.deepEqual(fixed, { ...nhk, theme: 'other' }, '分野のほか（種類・段階・説明・重要度）は変わらない');
  assert.deepEqual(rederiveKakugiItem(fixed), fixed, '2回目は変わらない');
  assert.deepEqual(rederiveKakugiItem(kumamoto), kumamoto, '熊本市長選挙結果調は、地方のまま');
  for (const title of ['福岡市長選挙結果調', '愛媛県知事選挙結果調']) assert.equal(rederiveKakugiItem({ ...kumamoto, title }).theme, 'local', title);
  const ai: UpdateItem = { ...nhk, enriched: 'ai' };
  assert.equal(rederiveKakugiItem(ai), ai, 'AIが整えた項目の分野は、そのまま');
  // reclassify コマンドも、閣議案件の分野を直す（変わるのは放送の案件だけ）
  const r = reclassify([nhk, kumamoto, ai], classifyDefs());
  assert.deepEqual(r.changed.map(i => [i.id, i.theme]), [[nhk.id, 'other']]);
});

test('閣議案件の分野：欄の有る無しや説明の1文目によらず、どの項目も集めたときと同じ呼び方（themeOf に題と担当府省）で決める', () => {
  // 欄と印を持つ項目：集めたページのどの欄でも、分野をずらして保存しておくと、当て直しで集めたときの姿に戻る
  for (const page of ['kakugi-sections-2026120101.html', 'kakugi-sections-2026111701.html', 'kakugi-meeting.html']) {
    const items = kakugiToItems(parseKakugiMeeting(readFileSync(new URL(`./fixtures/${page}`, import.meta.url), 'utf8')), '2026120101', url('2026120101'), NOW);
    assert.ok(items.length > 3, page);
    for (const i of items) {
      assert.equal(i.theme, themeOf(i.title, i.ministry), `集めたとき：${i.title}`);
      const off: UpdateItem = { ...i, theme: i.theme === 'defense' ? 'edu' : 'defense' };
      assert.deepEqual(rederiveKakugiItem(off), i, `${page}（${i.section}）：${i.title}`);
    }
  }
  // 欄を持たない項目（欄を保存する前に集め、ページを読み直せなかったもの）も、説明の1文目の形によらず
  const old: UpdateItem = { ...nhk };
  delete old.section;
  delete old.mark;
  // 閣議での扱いを読める1文目（決定・了解・報告・配布）
  assert.equal(rederiveKakugiItem(old).theme, 'other', '「…の閣議で決定されました。」');
  assert.equal(rederiveKakugiItem({ ...old, summary: '12月11日の閣議で決定。' }).theme, 'other', '前の言い方の1文目');
  // 公布・法律案・政令の欄の言い方（種類や段階には触らない）
  const order: UpdateItem = { ...old, summary: '2026年12月11日（金）の閣議で、政令が決定されました。', stage: stageOf('system', 2, '政令を決定') };
  assert.deepEqual(rederiveKakugiItem(order), { ...order, theme: 'other' }, '政令の言い方の1文目');
  // 閣議での扱いを読めない1文目
  const plain: UpdateItem = { ...old, summary: '首相官邸の閣議案件のページに載った案件です。' };
  assert.deepEqual(rederiveKakugiItem(plain), { ...plain, theme: 'other' }, '扱いを読めない1文目');
  // 分野がいまの決まりのとおりなら、項目はそのまま返す
  const kept = { ...plain, theme: 'other' as const };
  assert.equal(rederiveKakugiItem(kept), kept);
});

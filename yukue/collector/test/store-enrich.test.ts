import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Briefing, UpdateItem, UpdatesFile } from '../../shared/types.ts';
import { MEMBER_STAGES, stageOf } from '../src/classify.ts';
import type Anthropic from '@anthropic-ai/sdk';
import { applyEnrichment, createClaudeEnricher, ENRICH_RETRY_DAYS, enrichItems, isReadablePage, mainText, plainWording, staleWording, type Enricher, type EnrichedFields } from '../src/enrich.ts';
import { PoliteClient } from '../src/http.ts';
import { grantToItem } from '../src/sources/jgrants.ts';
import { alike, archiveItems, buildBriefing, linkTwins, mergeUpdates, readArchive, rebuildFromArchive, reclassify, sameDecision, sameNotice, syncCurated, TWIN_MARK, twinPairs, within, writeArchive } from '../src/store.ts';
import { addDays } from '../src/text.ts';

const NOW = new Date('2026-11-24T16:00:00Z'); // 日本時間 11月25日

function item(over: Partial<UpdateItem> & { id: string }): UpdateItem {
  return {
    date: '2026-11-24', type: 'news', theme: 'other', title: over.id, summary: '', ministry: '財務省',
    links: [{ name: '財務省', url: `https://www.mof.go.jp/${over.id}.html` }], sourceId: 'mof',
    firstSeen: '2026-11-24T00:00:00.000Z', importance: 30, enriched: 'rules', ...over
  };
}

test('重ね合わせ：新しいものを足し、同じIDは上書きするが、最初に見つけた日時は保つ', () => {
  const prev = [item({ id: 'mof:a', title: '古い題', firstSeen: '2026-11-20T00:00:00.000Z' })];
  const r = mergeUpdates(prev, [], [item({ id: 'mof:a', title: '新しい題', firstSeen: NOW.toISOString() }), item({ id: 'mof:b' })], NOW);
  assert.deepEqual(r.addedIds, ['mof:b']);
  const a = r.items.find(i => i.id === 'mof:a')!;
  assert.deepEqual([a.title, a.firstSeen], ['新しい題', '2026-11-20T00:00:00.000Z']);
  assert.deepEqual(r.touched.map(t => t.id).sort(), ['mof:a', 'mof:b']);
});

test('重ね合わせ：AIが整えた項目は、段階が変わらないかぎり書き戻さない', () => {
  const ai = item({ id: 'gian:kaku-222-1', sourceId: 'shugiin', title: 'やさしい題', originalTitle: '消費税法案', enriched: 'ai', stage: stageOf('law', 2, '衆議院で審議中') });
  const same = item({ id: ai.id, sourceId: 'shugiin', title: '消費税法案', stage: stageOf('law', 2, '衆議院で審議中') });
  assert.equal(mergeUpdates([ai], [], [same], NOW).items[0].title, 'やさしい題');
  const moved = { ...same, stage: stageOf('law', 3) };
  const after = mergeUpdates([ai], [], [moved], NOW).items[0];
  assert.deepEqual([after.title, after.enriched, after.stage?.label], ['消費税法案', 'rules', '成立']);
});

test('重ね合わせ：国会の議案は、題と段階が同じでも、日付が変わったら、集め直した項目に入れかえる（AIが整えた項目も）。ほかの情報源の項目は、前の日付を保つ', () => {
  // 一覧が「成立」になった日に集めた項目（経過のページには衆議院の議決までしか無く、日付は衆議院の議決の日）と、
  // 参議院の議決の日が載ったあとに集め直した項目（題と段階は同じ「成立」。日付は、成立させた議決の日）
  const derived = { docs: [{ title: '概要', url: 'https://www.shugiin.go.jp/a.pdf', kind: 'pdf' as const }], docsChecked: '2026-11-08T00:00:00.000Z' };
  const old = item({
    id: 'gian:shu-222-6', sourceId: 'shugiin', type: 'law', importance: 75, date: '2026-11-06', firstSeen: '2026-11-07T22:05:08.299Z',
    title: '豪雪地帯対策特別措置法の一部を改正する法律', originalTitle: '豪雪地帯対策特別措置法の一部を改正する法律案', stage: stageOf('law', 3),
    summary: '衆議院議員提出の法案です。10月9日に提出、11月6日に衆議院で可決されました。成立した日は、この記録にはまだありません（衆議院の議案経過で確かめられます）。',
    enrichChecked: '2026-11-08T22:00:00.000Z', ...derived
  });
  const again = item({
    id: old.id, sourceId: 'shugiin', type: 'law', importance: 75, date: '2026-11-13', firstSeen: NOW.toISOString(),
    title: old.title, originalTitle: old.originalTitle, stage: stageOf('law', 3),
    summary: '衆議院議員提出の法案です。10月9日に提出、11月6日に衆議院で可決、11月13日に参議院で可決されました。'
  });
  assert.equal(old.stage?.label, '成立');
  const r = mergeUpdates([old], [], [again], NOW);
  assert.deepEqual([r.items[0].date, r.items[0].summary], ['2026-11-13', again.summary], '前は、日付も説明も前のまま（題と段階が同じなので）');
  assert.deepEqual([r.items[0].firstSeen, r.items[0].docs, r.items[0].docsChecked], [old.firstSeen, derived.docs, derived.docsChecked], '最初に見つけた日時と、付けた資料は保つ');
  assert.equal(r.items[0].enrichChecked, undefined, 'AIによる整形を試した印は引きつがない（もう一度試す）');
  assert.deepEqual([r.touched.map(t => t.id), r.addedIds], [[old.id], []], '触った項目に入れる（保管用ファイルにも書く）。新しく加わったものには数えない');
  // AIが整えた項目でも、同じ（AIの文は、前の日付のときのことを言っている）
  const ai = { ...old, title: 'やさしい題', summary: 'AIが書いた説明です。', enriched: 'ai' as const };
  const rewritten = mergeUpdates([ai], [], [again], NOW);
  assert.deepEqual([rewritten.items[0].title, rewritten.items[0].date, rewritten.items[0].summary, rewritten.items[0].enriched], [again.title, '2026-11-13', again.summary, 'rules']);
  assert.deepEqual(rewritten.touched.map(t => t.id), [old.id]);
  // 日付も同じなら、いままでどおり（AIが整えた項目は書き戻さず、試した印は保ち、触った項目に入れない）
  const same = { ...again, date: old.date };
  assert.deepEqual([mergeUpdates([ai], [], [same], NOW).items[0].title, mergeUpdates([ai], [], [same], NOW).touched.length], ['やさしい題', 0]);
  assert.deepEqual([mergeUpdates([old], [], [same], NOW).items[0].enrichChecked, mergeUpdates([old], [], [same], NOW).touched.length], [old.enrichChecked, 0]);
  // ほかの情報源の項目は、日付がちがっても前の日付を保つ（日付のないフィードの項目が、取りに行くたびに「きょう」へ動かないように）
  const feed = item({ id: 'mof:a', date: '2026-11-20', enrichChecked: '2026-11-21T22:00:00.000Z' });
  const moved = mergeUpdates([feed], [], [item({ id: 'mof:a', date: '2026-11-24' })], NOW);
  assert.deepEqual([moved.items[0].date, moved.items[0].enrichChecked, moved.touched.length], ['2026-11-20', feed.enrichChecked, 0]);
  assert.equal(mergeUpdates([{ ...feed, title: 'やさしい題', originalTitle: 'mof:a', enriched: 'ai' }], [], [item({ id: 'mof:a', date: '2026-11-24' })], NOW).items[0].title, 'やさしい題');
});

test('重ね合わせ：人が整えた項目は常に残し、同じ一次情報を指す収集分は出さない（国会の議案は、人が書いた動きの最初のリンクがその経過のページのときだけ）', () => {
  // 経過のページは、実際の形（…/gian/keika/….htm）にする。人が書いた動きが法案そのものかは、最初のリンクがこの形かで見る（store.ts の billPageOf）
  const KEIKA = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE34CE.htm';
  const curated = item({ id: 'curated:x', sourceId: 'curated', enriched: 'curated', importance: 90, links: [{ name: '衆議院 議案経過', url: KEIKA }] });
  const dup = item({ id: 'gian:kaku-222-9', sourceId: 'shugiin', links: [{ name: '衆議院 議案経過', url: KEIKA }] });
  const r = mergeUpdates([], [curated], [dup, item({ id: 'mof:c' })], NOW);
  assert.deepEqual(r.items.map(i => i.id), ['curated:x', 'mof:c']);
  assert.deepEqual(r.addedIds, ['mof:c']);
  assert.deepEqual(r.shadowed.map(s => [s.bill.id, s.curatedId]), [['gian:kaku-222-9', 'curated:x']]);
  // 2つ目以降のリンクで指しているとき：ほかの情報源の項目は、いままでどおり出さない。国会の議案は出す（前は、どのリンクで指していても隠し、
  // 法案の行が無く、一覧のどの行からも、その案件を開けなかった：derive-bills.test.ts）
  const cites = item({ id: 'curated:y', sourceId: 'curated', enriched: 'curated', importance: 90, links: [{ name: '財務省', url: 'https://www.mof.go.jp/y.html' }, { name: '関連の発表', url: 'https://www.mof.go.jp/mof:c.html' }, { name: '関連の法案', url: KEIKA }] });
  const later = mergeUpdates([], [cites], [dup, item({ id: 'mof:c' })], NOW);
  assert.deepEqual([later.items.map(i => i.id), later.addedIds, later.shadowed], [['curated:y', 'gian:kaku-222-9'], ['gian:kaku-222-9'], []]);
});

test('重ね合わせ：同じ法律は、閣議の公布決定を国会の議案のほうにまとめる', () => {
  const bill = item({ id: 'gian:kaku-222-10', sourceId: 'shugiin', type: 'law', title: '防衛省の職員の給与等に関する法律の一部を改正する法律', originalTitle: '防衛省の職員の給与等に関する法律の一部を改正する法律案', links: [{ name: '衆議院 議案経過', url: 'https://www.shugiin.go.jp/keika/2.htm' }] });
  const cabinet = item({ id: 'kakugi:2026111701:abc', sourceId: 'kakugi', type: 'law', title: '防衛省の職員の給与等に関する法律の一部を改正する法律', links: [{ name: '首相官邸 閣議案件', url: 'https://www.kantei.go.jp/k.html#:~:text=x' }] });
  const r = mergeUpdates([], [], [cabinet, bill], NOW);
  assert.deepEqual(r.items.map(i => i.id), ['gian:kaku-222-10']);
  assert.deepEqual(r.items[0].links.map(l => l.name), ['衆議院 議案経過', '首相官邸 閣議案件']);
});

test('重ね合わせ：題が「…法案」で終わる法案も、閣議の公布決定と同じ法律としてまとめる（成立の前に集めた題のままでも）', () => {
  const name = '特定貨物保険契約及び特定船舶保険契約の履行の確保に関する特別措置法';
  const link = [{ name: '衆議院 議案経過', url: 'https://www.shugiin.go.jp/k.htm' }];
  const cabinet = item({ id: 'kakugi:2026120401:95fbb6d2c3bd', sourceId: 'kakugi', type: 'law', date: '2026-12-04', title: name, links: [{ name: '首相官邸 閣議案件', url: 'https://www.kantei.go.jp/k.html#:~:text=x' }] });
  // いまの決まりで集めた議案：題は法律の名前、もとの題は originalTitle
  const bill = item({ id: 'gian:kaku-222-12', sourceId: 'shugiin', type: 'law', date: '2026-12-02', title: name, originalTitle: `${name}案`, links: link });
  // 前の決まりで集めた議案：成立していても、題が「…法案」のまま
  const older = item({ id: 'gian:kaku-222-12', sourceId: 'shugiin', type: 'law', date: '2026-12-02', title: `${name}案`, links: link });
  // AIが題を整えた議案：やさしい題ではなく、もとの題で結ぶ
  const ai = item({ id: 'gian:kaku-222-12', sourceId: 'shugiin', type: 'law', date: '2026-12-02', title: '船の保険を国が支える法律が成立', originalTitle: `${name}案`, enriched: 'ai', links: link });
  for (const b of [bill, older, ai]) {
    const r = mergeUpdates([], [], [cabinet, b], NOW);
    assert.deepEqual(r.items.map(i => i.id), ['gian:kaku-222-12']);
    assert.deepEqual(r.items[0].links.map(l => l.name), ['衆議院 議案経過', '首相官邸 閣議案件']);
  }
  // 名前のちがう法律は、まとめない
  const other = item({ id: 'gian:kaku-222-13', sourceId: 'shugiin', type: 'law', date: '2026-12-02', title: '特定船舶保険契約の履行の確保に関する特別措置法案', links: link });
  assert.deepEqual(mergeUpdates([], [], [cabinet, other], NOW).items.map(i => i.id).sort(), ['gian:kaku-222-13', 'kakugi:2026120401:95fbb6d2c3bd']);
});

test('重ね合わせ：閣議の公布の決定は成立した議案に、ほかの閣議の案件はまだ成立していない閣法にまとめる。同じ題の議案がいくつもあって1本に決まらないとき・当てはまる議案が無いときは、まとめない', () => {
  const KEIKA = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/';
  const T = '公職選挙法の一部を改正する法律案';
  const bill = (id: string, label: string, index: number, done = false) => item({
    id, sourceId: 'shugiin', type: 'law', importance: 60, date: '2026-11-20', title: done ? T.replace(/案$/, '') : T, ...(done ? { originalTitle: T } : {}),
    stage: { steps: ['国会審議', '成立', '公布', '施行'], index, label }, links: [{ name: '衆議院 議案経過', url: `${KEIKA}${id}.htm` }]
  });
  // いまの一覧（2026-12-20）には、この題の議員の法案が3本ある（衆法 222-8・衆法 221-35・参法 222-7。どれも審議中）。ここでは、衆法 222-8 が成立したとする
  const enacted = bill('gian:shu-222-8', '成立', 1, true);
  const lower = bill('gian:shu-221-35', '衆議院で審議中', 0);
  const upper = bill('gian:san-222-7', '参議院で審議中', 0);
  const kantei = (at: string) => ({ name: '首相官邸 閣議案件', url: `https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026112401.html#:~:text=${at}` });
  // 閣議で公布を決めた法律（段階の呼び名は「公布」）と、国会への提出を決めた法律案（段階は閣議決定）
  const promulgation = item({ id: 'kakugi:2026112401:a', sourceId: 'kakugi', type: 'law', importance: 60, title: T.replace(/案$/, ''), stage: stageOf('law', 4), links: [kantei('a')] });
  const submission = item({ id: 'kakugi:2026112401:b', sourceId: 'kakugi', type: 'law', importance: 60, title: T, stage: stageOf('law', 1), links: [kantei('b')] });
  const links = (items: UpdateItem[]) => Object.fromEntries(items.map(i => [i.id, i.links.slice(1).map(l => l.url.slice(-1))]));

  // 公布の決定は、成立した衆法 222-8 に（前は、同じ題の議案のうち最後のもの、参法 222-7 に付いた）
  const r = mergeUpdates([enacted, lower, upper], [], [promulgation], NOW);
  assert.deepEqual(links(r.items), { 'gian:shu-222-8': ['a'], 'gian:shu-221-35': [], 'gian:san-222-7': [] });
  // 参法 222-7 の経過を集め直しても、ほかの法案のリンクは付かない
  const again = mergeUpdates(r.items, [], [{ ...upper, stage: { ...upper.stage!, label: '衆議院で審議中' } }], NOW);
  assert.deepEqual(links(again.items), { 'gian:shu-222-8': ['a'], 'gian:shu-221-35': [], 'gian:san-222-7': [] });
  // 国会への提出の決定は、まだ成立していない内閣提出の議案（閣法）に。議員の法案しか無ければ、まとめず、閣議の案件のまま一覧に残す
  const members = mergeUpdates([enacted, lower, upper], [], [submission], NOW);
  assert.deepEqual([links(members.items), members.items.some(i => i.id === submission.id)], [{ 'gian:shu-222-8': [], 'gian:shu-221-35': [], 'gian:san-222-7': [], [submission.id]: [] }, true]);
  const cabinetBill = bill('gian:kaku-222-30', '衆議院で審議中', 0);
  const one = mergeUpdates([enacted, lower, cabinetBill], [], [submission], NOW);
  assert.deepEqual([links(one.items), one.items.some(i => i.id === submission.id)], [{ 'gian:shu-222-8': [], 'gian:shu-221-35': [], 'gian:kaku-222-30': ['b'] }, false]);
  // 審議が止まった閣法（前の国会で審議未了になった、同じ題の法案など）には、まとめない。出し直した閣法が一覧に載れば、そちらにまとめる
  // （前は、止まった閣法も「まだ成立していない閣法」として、出し直す決定のリンクを付け、閣議の案件を外していた）
  for (const label of ['審議未了', '撤回', '否決']) {
    const dead = bill('gian:kaku-221-40', label, 0);
    assert.deepEqual(links(mergeUpdates([dead], [], [submission], NOW).items), { 'gian:kaku-221-40': [], [submission.id]: [] }, label);
    assert.deepEqual(links(mergeUpdates([dead, cabinetBill], [], [submission], NOW).items), { 'gian:kaku-221-40': [], 'gian:kaku-222-30': ['b'] }, label);
  }
  // まだ成立していない閣法が2本あれば、どちらとも決めない
  const twoCabinet = mergeUpdates([cabinetBill, bill('gian:kaku-222-31', '参議院で審議中', 0)], [], [submission], NOW);
  assert.equal(twoCabinet.items.some(i => i.id === submission.id), true);
  // 公布の決定でも、成立した議案が無ければ、まとめない
  const none = mergeUpdates([lower, upper], [], [promulgation], NOW);
  assert.deepEqual([links(none.items), none.items.some(i => i.id === promulgation.id)], [{ 'gian:shu-221-35': [], 'gian:san-222-7': [], [promulgation.id]: [] }, true]);
  // 同じ題の議案が一覧に1本しか残っていないときも、段階を見る（ほかの同じ題の議案は、日がたって一覧から外れただけのことがある。
  // 前は、1本なら段階によらずまとめ、成立した法律の公布の決定を、審議中の別の法案に付けた）
  assert.deepEqual(links(mergeUpdates([lower], [], [promulgation], NOW).items), { 'gian:shu-221-35': [], [promulgation.id]: [] });
  assert.deepEqual(links(mergeUpdates([lower], [], [submission], NOW).items), { 'gian:shu-221-35': [], [submission.id]: [] });
  assert.deepEqual(links(mergeUpdates([enacted], [], [promulgation], NOW).items), { 'gian:shu-222-8': ['a'] });
  // 公布まで記録した議案も、成立した議案（閣議の公布の決定と、公布の載った経過のページを、同じ回に読むことがある）
  const promulgated = bill('gian:shu-222-8', '公布', 2, true);
  assert.deepEqual(links(mergeUpdates([promulgated, lower, upper], [], [promulgation], NOW).items), { 'gian:shu-222-8': ['a'], 'gian:shu-221-35': [], 'gian:san-222-7': [] });
  // 法律・税でない議案（前にAIがほかの種類にした項目）と、法律・税でない閣議の案件は、題を見ずに結ばない（前は、どちらも題の鍵が空で、まとめた）
  const typed = item({ ...lower, id: 'gian:shu-221-36', type: 'system', title: 'AIの題', links: [{ name: '衆議院 議案経過', url: `${KEIKA}gian:shu-221-36.htm` }] });
  const notice = item({ id: 'kakugi:2026112401:c', sourceId: 'kakugi', type: 'system', importance: 60, title: '〇〇の基本方針について', links: [kantei('c')] });
  assert.deepEqual(links(mergeUpdates([typed], [], [notice], NOW).items), { 'gian:shu-221-36': [], [notice.id]: [] });
});

test('重ね合わせ：議案にまとめた閣議の案件のリンクは、議案を集め直しても残す（成立した法案は、公布を記録するまで経過を読み直しつづける）', () => {
  const name = '特定貨物保険契約及び特定船舶保険契約の履行の確保に関する特別措置法';
  const own = [{ name: '衆議院 議案経過', url: 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE350A.htm' }, { name: '法案の本文', url: 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/honbun/g22209012.htm' }];
  const kantei = { name: '首相官邸 閣議案件', url: 'https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026120401.html#:~:text=x' };
  const bill = item({ id: 'gian:kaku-222-12', sourceId: 'shugiin', type: 'law', date: '2026-11-13', title: name, originalTitle: `${name}案`, stage: stageOf('law', 3), links: own });
  const cabinet = item({ id: 'kakugi:2026120401:95fbb6d2c3bd', sourceId: 'kakugi', type: 'law', date: '2026-11-20', title: name, stage: stageOf('law', 4), links: [kantei] });
  // 閣議の公布の決定を、議案にまとめる（閣議の案件は一覧から外れ、リンクだけが議案に残る）
  const merged = mergeUpdates([bill], [], [cabinet], NOW).items;
  assert.deepEqual([merged.map(i => i.id), merged[0].links], [['gian:kaku-222-12'], [...own, kantei]]);
  // 次の回：経過を読み直したが、何も変わっていない。前は、集め直した項目に入れかえて、閣議の案件のリンクを落とした
  const again = { ...bill, firstSeen: NOW.toISOString() };
  assert.deepEqual(mergeUpdates(merged, [], [again], NOW).items[0].links, [...own, kantei]);
  // 公布が載った（段階が変わった）ときも、日付だけが変わったときも、残す
  const promulgated = { ...again, date: '2026-11-24', stage: stageOf('law', 4) };
  assert.deepEqual(mergeUpdates(merged, [], [promulgated], NOW).items[0].links, [...own, kantei]);
  assert.deepEqual(mergeUpdates(merged, [], [{ ...again, date: '2026-11-18' }], NOW).items[0].links, [...own, kantei]);
  // 議案が自分で持つリンク（衆議院のサイトの経過と本文）は、集め直したものにする（前の本文のリンクを残さない）
  const moved = { ...again, links: [own[0], { name: '法案の本文', url: 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/honbun/g22209012a.htm' }] };
  assert.deepEqual(mergeUpdates(merged, [], [moved], NOW).items[0].links, [...moved.links, kantei]);
  // 経過のページが別のURLに移った：題も段階も日付も同じでも、AIが整えた項目でも、新しいURLの項目に入れかえる
  // （前は、AIが整えた項目を前のURLのまま残し、人が書いた動きが前のURLを指しつづけて、法案を陰にしつづけた）
  const page = { name: '衆議院 議案経過', url: 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE350B.htm' };
  const polished = merged.map(i => ({ ...i, title: 'AIが整えた題', enriched: 'ai' as const }));
  const rehomed = mergeUpdates(polished, [], [{ ...again, links: [page, own[1]] }], NOW).items[0];
  assert.deepEqual([rehomed.links, rehomed.title, rehomed.enriched], [[page, own[1], kantei], name, 'rules']);
  assert.equal(mergeUpdates(polished, [], [again], NOW).items[0].title, 'AIが整えた題', 'URLが同じなら、AIが整えた項目のまま');
  // 経過のページが、衆議院のサイトの別のホストに移っても、前の経過のページのリンクは引き継がない（衆議院のサイトのリンクは、議案が自分で持つ）。閣議のリンクは引き継ぐ
  const otherHost = { name: '衆議院 議案経過', url: 'https://kokkai.shugiin.go.jp/keika/1DE350B.htm' };
  assert.deepEqual(mergeUpdates(merged, [], [{ ...again, links: [otherHost, own[1]] }], NOW).items[0].links, [otherHost, own[1], kantei]);
  // ほかの情報源の項目は、いままでどおり、集め直したリンクにする
  const feed = item({ id: 'mof:a', links: [{ name: '財務省', url: 'https://www.mof.go.jp/a.html' }, { name: '官邸', url: 'https://www.kantei.go.jp/a.html' }] });
  assert.deepEqual(mergeUpdates([feed], [], [item({ id: 'mof:a' })], NOW).items[0].links, [{ name: '財務省', url: 'https://www.mof.go.jp/mof:a.html' }]);
});

test('重ね合わせ：古いものは一覧から外し、新しい順・重要度順に並べる', () => {
  const r = mergeUpdates([], [], [
    item({ id: 'mof:old', date: '2026-08-01' }),
    item({ id: 'mof:low', date: '2026-11-24', importance: 20 }),
    item({ id: 'mof:high', date: '2026-11-24', importance: 80 }),
    item({ id: 'mof:yesterday', date: '2026-11-23', importance: 99 })
  ], NOW);
  assert.deepEqual(r.items.map(i => i.id), ['mof:high', 'mof:low', 'mof:yesterday']);
});

test('月ごとの保管用ファイルに重ねて書く', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yukue-'));
  writeArchive(dir, [item({ id: 'mof:a' }), item({ id: 'mof:b', date: '2026-10-30' })], NOW);
  writeArchive(dir, [item({ id: 'mof:a', title: '直した題' }), item({ id: 'mof:c' })], NOW);
  const nov = JSON.parse(readFileSync(join(dir, 'updates/archive/2026-11.json'), 'utf8')) as UpdatesFile;
  assert.deepEqual(nov.items.map(i => [i.id, i.title]), [['mof:a', '直した題'], ['mof:c', 'mof:c']]);
  assert.equal((JSON.parse(readFileSync(join(dir, 'updates/archive/2026-10.json'), 'utf8')) as UpdatesFile).items.length, 1);
});

test('きょうのまとめ：直近3日の重要なものから3件。定型の発表は入れない', () => {
  const items = [
    item({ id: 'a', importance: 90, date: '2026-11-25' }),
    item({ id: 'b', importance: 95, date: '2026-11-20' }),
    item({ id: 'c', importance: 99, date: '2026-11-25', noise: true }),
    item({ id: 'd', importance: 70, date: '2026-11-24', enriched: 'ai', summary: 'AIの要約' }),
    item({ id: 'e', importance: 60, date: '2026-11-23' }),
    item({ id: 'f', importance: 10, date: '2026-11-25' })
  ];
  const b = buildBriefing(items, null, NOW);
  assert.deepEqual([b.date, b.method], ['2026-11-25', 'ai']);
  assert.deepEqual(b.items, [{ id: 'a', text: 'a' }, { id: 'd', text: 'AIの要約' }, { id: 'e', text: 'e' }]);
});

test('きょうのまとめ：同じ発表元が同じ日に出した、題がほとんど同じ知らせは1つだけにし、3件を別々のことにする', () => {
  const a1 = item({ id: 'jbaudit:1', sourceId: 'jbaudit', type: 'budget', importance: 67, date: '2026-11-25', title: '「各府省等会計課長等に対する令和7年度決算検査報告の説明」を掲載しました。' });
  const a2 = item({ id: 'jbaudit:2', sourceId: 'jbaudit', type: 'budget', importance: 67, date: '2026-11-25', title: '「各府省等官房長等に対する令和7年度決算検査報告の説明」を掲載しました。' });
  const policy = item({ id: 'kakugi:1', sourceId: 'kakugi', type: 'budget', importance: 66, date: '2026-11-25', title: '令和9年度予算編成の基本方針について' });
  const low = item({ id: 'mof:low', importance: 50, date: '2026-11-25', title: '国庫の状況報告書を国会に提出' });
  assert.equal(sameNotice(a1, a2), true);
  assert.deepEqual(buildBriefing([a1, a2, policy, low], null, NOW).items.map(i => i.id), ['jbaudit:1', 'kakugi:1', 'mof:low'], '2つ目の席は、次に重要な別のことに回す');
  // 並びを変えても、残るのは先に来たほうの1つ
  assert.deepEqual(buildBriefing([low, policy, a2, a1], null, NOW).items.map(i => i.id), ['jbaudit:2', 'kakugi:1', 'mof:low']);
  // 似た知らせしかなければ、3件に満たなくてよい
  assert.deepEqual(buildBriefing([a1, a2], null, NOW).items.map(i => i.id), ['jbaudit:1']);

  // AIが題を整えた項目は、もとの題で見る
  const aiA = { ...a1, title: '会計課長むけに、決算検査報告を説明', originalTitle: a1.title, enriched: 'ai' as const };
  const aiB = { ...a2, title: '官房長への説明の資料が出た', originalTitle: a2.title, enriched: 'ai' as const };
  assert.equal(sameNotice(aiA, aiB), true);
  assert.equal(sameNotice({ ...aiA, originalTitle: '令和9年度予算編成の基本方針について' }, { ...aiB, title: aiA.title }), false, '整えた題が同じでも、もとの題がちがえば別の知らせ');

  // 種類は見ない：題の1語のちがいで種類が分かれた、同じ形の知らせ（実際にあった組）
  const use = item({ id: 'kakugi:use', sourceId: 'kakugi', type: 'budget', importance: 61, date: '2026-11-25', title: '令和8年度第2・四半期における予算使用の状況を国会及び国民に報告することについて' });
  const treasury = { ...use, id: 'kakugi:treasury', type: 'system' as const, importance: 58, title: '令和8年度第2・四半期における国庫の状況を国会及び国民に報告することについて' };
  assert.equal(sameNotice(use, treasury), true);
  assert.deepEqual(buildBriefing([use, treasury, policy, low], null, NOW).items.map(i => i.id), ['kakugi:1', 'kakugi:use', 'mof:low']);

  // 同じ知らせとは見ないもの：発表元がちがう、日がちがう、どちらかが法律か税
  const variants: [string, Partial<UpdateItem>][] = [['発表元', { sourceId: 'mof' }], ['日', { date: '2026-11-24' }], ['法律', { type: 'law' }], ['税', { type: 'tax' }]];
  for (const [what, over] of variants) {
    const b = { ...a2, ...over };
    assert.deepEqual([sameNotice(a1, b), sameNotice(b, a1)], [false, false], what);
    assert.deepEqual(buildBriefing([a1, b, low], null, NOW).items.map(i => i.id).sort(), ['jbaudit:1', 'jbaudit:2', 'mof:low'], what);
  }
});

test('きょうのまとめ：題の似た別々の法律は、どれも残す', () => {
  const law = (id: string, title: string) => item({ id, sourceId: 'shugiin', type: 'law', importance: 80, date: '2026-11-25', title });
  const judges = law('gian:kaku-222-14', '裁判官の報酬等に関する法律の一部を改正する法律');
  const prosecutors = law('gian:kaku-222-15', '検察官の俸給等に関する法律の一部を改正する法律');
  const tax = item({ id: 'gian:kaku-222-1', sourceId: 'shugiin', type: 'tax', importance: 80, date: '2026-11-25', title: '消費税法の一部を改正する法律' });
  const tax2 = { ...tax, id: 'gian:kaku-222-2', title: '所得税法の一部を改正する法律' };
  assert.equal(alike(judges.title, prosecutors.title), true, '題だけなら、ほとんど同じに見える');
  assert.equal(sameNotice(judges, prosecutors), false);
  assert.equal(sameNotice(tax, tax2), false);
  assert.deepEqual(buildBriefing([judges, prosecutors, tax], null, NOW).items.map(i => i.id), ['gian:kaku-222-14', 'gian:kaku-222-15', 'gian:kaku-222-1']);
});

test('きょうのまとめ：閣議の案件と、同じ日に府省が出した同じ件の発表は、1つだけにする', () => {
  // 実際にあった組（2026年12月4日の収集）
  const day = '2026-11-25';
  const cabinet = (id: string, title: string, over: Partial<UpdateItem> = {}) => item({ id: `kakugi:${id}`, sourceId: 'kakugi', type: 'budget', date: day, title, ...over });
  const mof = (id: string, title: string, over: Partial<UpdateItem> = {}) => item({ id: `mof:${id}`, sourceId: 'mof', type: 'budget', date: day, title, ...over });
  const policy = cabinet('policy', '令和9年度予算編成の基本方針について', { importance: 66 });
  const use = cabinet('use', '令和8年度第2・四半期における予算使用の状況を国会及び国民に報告することについて', { importance: 61 });
  const useMof = mof('use', '令和8年度第2・四半期予算使用の状況(財務省調査)', { importance: 60 });
  const useOutline = mof('outline', '令和8年度第2・四半期予算使用の状況の概要', { importance: 60 });
  const treasury = cabinet('treasury', '令和8年度第2・四半期における国庫の状況を国会及び国民に報告することについて', { type: 'system', importance: 58 });
  const treasuryMof = mof('treasury', '令和8年度第2・四半期国庫の状況報告書（財務省調査）', { type: 'system', importance: 57 });
  const fx = mof('fx', '外為法改正に伴う各種資料の公表について（ガイドライン・事前届出に係る添付書類）', { type: 'system', importance: 56 });
  assert.deepEqual([sameDecision(use, useMof), sameDecision(useMof, use), sameDecision(use, useOutline), sameDecision(treasury, treasuryMof)], [true, true, true, true]);
  assert.deepEqual(buildBriefing([policy, use, useMof, useOutline, treasury, treasuryMof, fx], null, NOW).items.map(i => i.id), ['kakugi:policy', 'kakugi:use', 'mof:fx'], '2つの四半期の報告と、その財務省の発表4件が、1つの席に収まる');
  assert.deepEqual(buildBriefing([policy, treasury, treasuryMof, fx], null, NOW).items.map(i => i.id), ['kakugi:policy', 'kakugi:treasury', 'mof:fx']);
  // 別々のことが4つあっても、3件まで
  const survey = mof('survey', '後見制度支援預貯金・後見制度支援信託の導入状況調査の結果', { type: 'system', importance: 46 });
  assert.deepEqual(buildBriefing([survey, policy, use, useMof, fx], null, NOW).items.map(i => i.id), ['kakugi:policy', 'kakugi:use', 'mof:fx']);
  // 府省の発表のほうが重要度が高ければ、そちらを残す
  assert.deepEqual(buildBriefing([policy, { ...useMof, importance: 62 }, use, fx], null, NOW).items.map(i => i.id), ['kakugi:policy', 'mof:use', 'mof:fx']);
  // AIが題を整えた項目は、もとの題で見る
  const ai = { ...useMof, title: '4〜9月の予算の使われ方を財務省が公表', originalTitle: useMof.title, enriched: 'ai' as const };
  assert.equal(sameDecision(use, ai), true);

  // 同じ件とは見ないもの
  assert.equal(sameDecision(treasury, useOutline), false, '別の報告（題の4分の3までは重ならない）');
  assert.equal(sameDecision(cabinet('kessan', '令和7年度一般会計歳入歳出決算を国会に提出することについて'), mof('kessan', '令和7年度決算の説明')), false, '関係はあるが、別の文書');
  assert.equal(sameDecision(use, { ...useMof, date: '2026-11-24' }), false, '日がちがう');
  assert.equal(sameDecision(useMof, useOutline), false, 'どちらも閣議の案件でない（こちらは sameNotice が見る）');
  assert.equal(sameDecision(use, cabinet('use2', use.title)), false, 'どちらも閣議の案件（こちらも sameNotice が見る）');
  assert.equal(sameDecision(cabinet('short', '令和9年度予算の概要について'), mof('short', '予算の概要')), false, '短すぎる題は、入っているとは見ない');
  const law = (id: string, sourceId: string, title: string) => item({ id, sourceId, type: 'law', date: day, title });
  assert.equal(sameDecision(law('kakugi:law', 'kakugi', '裁判官の報酬等に関する法律の一部を改正する法律'), law('gian:kaku-222-15', 'shugiin', '検察官の俸給等に関する法律の一部を改正する法律')), false, '法律は、別々の法律でも題が似る');
  assert.equal(sameDecision(cabinet('tax', '令和9年度税制改正の大綱について', { type: 'tax' }), mof('tax', '令和9年度税制改正の大綱', { type: 'tax' })), false, '税も見ない');
});

test('題が入っているか：小さいほうの2文字の組の4分の3より多くが、大きいほうにある。組が6つに満たなければ見ない', () => {
  assert.equal(within('令和9年度予算編成の基本方針', '令和9年度予算編成の基本方針について'), true);
  assert.equal(within('令和8年度第2四半期予算使用の状況', '令和8年度第2・四半期における予算使用の状況を国会及び国民に報告することについて'), true);
  assert.equal(within('令和8年度第2・四半期における予算使用の状況を国会及び国民に報告することについて', '令和8年度第2四半期予算使用の状況'), false, '向きがある：長い題は、短い題に入らない');
  // ちょうど4分の3は、入っているとは見ない（8組のうち6組）。8組のうち7組なら入っている
  assert.equal(within('あいうえおかきさし', 'あいうえおかきくけこ'), false);
  assert.equal(within('あいうえおかきくし', 'あいうえおかきくけこ'), true);
  // 組が5つ（6文字）は見ない。6つ（7文字）から見る
  assert.equal(within('あいうえおか', 'あいうえおかきくけこ'), false);
  assert.equal(within('あいうえおかき', 'あいうえおかきくけこ'), true);
  assert.equal(within('', ''), false);
});

test('題がほとんど同じか：2文字の組の4分の3より多くが重なるとき。空白・記号・全角半角のちがいは見ない', () => {
  // 実際にあった組（2026年12月4日の収集）
  assert.equal(alike('「各府省等会計課長等に対する令和7年度決算検査報告説明会の開催報告」を掲載しました。', '「各府省等官房長等に対する令和7年度決算検査報告説明会の開催報告」を掲載しました。'), true);
  assert.equal(alike('令和8年度予算使用の状況（財務省調査）', '令和8年度予算使用の状況（財務省調査）の概要'), true);
  assert.equal(alike('令和9年度予算編成の基本方針について', '令和8年度補正予算（第1号）の概要'), false);
  assert.equal(alike('裁判官の育児休業に関する法律の一部を改正する法律', '特定貨物保険契約及び特定船舶保険契約の履行の確保に関する特別措置法'), false);
  assert.equal(alike('令和８年度　予算の概要（案）', '令和8年度予算の概要案'), true, '全角・空白・かっこのちがいだけ');
  assert.equal(alike('令和８年度第２号（その１）', '令和8年度第2号(その1)'), true, '全角の数字と半角の数字は同じに見る');
  // ちょうど4分の3は、同じとは見ない（重なる組が6、組の数が8と8）
  assert.equal(alike('あいうえおかきくけ', 'あいうえおかきさし'), false);
  assert.equal(alike('あいうえおかきくけ', 'あいうえおかきくし'), true);
  // 短い題（組が4つに満たない）は、同じ文字の並びのときだけ
  assert.equal(alike('概要', '概要'), true);
  assert.equal(alike('予算概要', '予算概況'), false);
  assert.equal(alike('予算', '決算'), false);
  assert.equal(alike('案', '案'), true);
  assert.equal(alike('案', '法'), false);
  assert.equal(alike('', ''), true);
});

test('きょうのまとめ：人が書いた当日分があれば、上書きしない', () => {
  const today: Briefing = { date: '2026-11-25', generatedAt: '', method: 'curated', items: [{ id: 'x', text: '人が書いた' }] };
  assert.equal(buildBriefing([item({ id: 'a', date: '2026-11-25', importance: 90 })], today, NOW), today);
  const yesterday: Briefing = { ...today, date: '2026-11-24' };
  assert.equal(buildBriefing([item({ id: 'a', date: '2026-11-25', importance: 90 })], yesterday, NOW).method, 'rules');
});

test('AIの整形：結果を項目に反映する。定型と判定されたら一覧から外れる扱いにする', () => {
  const base = item({ id: 'mof:a', title: '令和8年度一般会計予備費使用について', type: 'budget', theme: 'whole', stage: stageOf('budget', 4), importance: 70 });
  const r = applyEnrichment(base, { title: '冬の電気・ガス料金の支援に予備費', summary: '要約', what: '何が', who: 'だれに', when: 'いつ', type: 'budget', theme: 'industry', importance: 82.4, noise: false });
  assert.deepEqual([r.title, r.originalTitle, r.theme, r.importance, r.enriched, r.stage?.label], ['冬の電気・ガス料金の支援に予備費', '令和8年度一般会計予備費使用について', 'industry', 82, 'ai', '執行']);
  assert.deepEqual(r.qa, { what: '何が', who: 'だれに', when: 'いつ' });
  const noisy = applyEnrichment(base, { title: '会議資料を掲載', summary: '', what: '', who: '', when: '', type: 'news', theme: 'other', importance: 60, noise: true });
  assert.deepEqual([noisy.noise, noisy.stage, noisy.importance <= 15], [true, undefined, true]);
});

test('AIの整形：国会の議案の段階は、提出した者の種類の並び。議員が提出した法案は、種類が変わっても閣議決定のない並びのまま', () => {
  const fields = { title: '題', summary: '要約です。', what: '何がです。', who: 'だれにです。', when: 'いつです。', theme: 'whole', importance: 80, noise: false } as const;
  const member = item({ id: 'gian:shu-222-4', sourceId: 'shugiin', type: 'law', stage: { steps: ['国会審議', '成立', '公布', '施行'], index: 1, label: '成立' } });
  const toTax = applyEnrichment(member, { ...fields, type: 'tax' });
  assert.deepEqual(toTax.stage, { steps: ['国会審議', '成立', '施行'], index: 1, label: '成立' }, '税の並びでも、閣議決定・要望・与党大綱は無い');
  assert.deepEqual(applyEnrichment(member, { ...fields, type: 'law' }).stage, member.stage, '種類が同じなら、そのまま');
  // 前の並び（閣議決定のある並び）のまま保存した項目も、提出から始まる並びに
  const old = item({ id: 'gian:san-222-3', sourceId: 'shugiin', type: 'tax', stage: stageOf('tax', 3, '参議院議了') });
  assert.deepEqual(applyEnrichment(old, { ...fields, type: 'tax' }).stage, { steps: ['国会審議', '成立', '施行'], index: 0, label: '参議院議了' });
  const promulgated = item({ id: 'gian:san-222-20', sourceId: 'shugiin', type: 'law', stage: { steps: ['国会審議', '成立', '公布', '施行'], index: 2, label: '公布' } });
  assert.deepEqual(applyEnrichment(promulgated, { ...fields, type: 'tax' }).stage, { steps: ['国会審議', '成立', '施行'], index: 1, label: '公布' }, '公布の無い税の並びでは、公布は「成立」に');
  // 内閣が提出した法案（閣法）は、種類ごとの並びの同じ名前の段階に
  const cabinet = item({ id: 'gian:kaku-222-1', sourceId: 'shugiin', type: 'law', stage: stageOf('law', 2, '参議院で審議中') });
  assert.deepEqual(applyEnrichment(cabinet, { ...fields, type: 'tax' }).stage, stageOf('tax', 3, '参議院で審議中'));
});

test('AIの整形：国会の議案は、AIがほかの種類（制度・ニュースなど）と答えても、法律・税のまま（段階を残す）。成立した法案の経過を読み直しても、AIへ送り直さない', async () => {
  const fields = { title: '題', summary: '要約です。', what: '何がです。', who: 'だれにです。', when: 'いつです。', theme: 'whole', importance: 80, noise: false } as const;
  const cabinet = item({ id: 'gian:kaku-222-1', sourceId: 'shugiin', type: 'law', stage: stageOf('law', 2, '参議院で審議中') });
  for (const type of ['system', 'news', 'grant', 'budget'] as const) {
    const r = applyEnrichment(cabinet, { ...fields, type });
    // 前は、AIの答えた種類になり、その並びに無い段階は消えた（ニュースには段階が無い）
    assert.deepEqual([r.type, r.stage, r.enriched, r.title], ['law', cabinet.stage, 'ai', '題'], type);
  }
  const tax = item({ id: 'gian:shu-222-4', sourceId: 'shugiin', type: 'tax', stage: { steps: ['国会審議', '成立', '施行'], index: 1, label: '公布' } });
  assert.deepEqual([applyEnrichment(tax, { ...fields, type: 'system' }).type, applyEnrichment(tax, { ...fields, type: 'system' }).stage], ['tax', tax.stage]);
  // ほかの情報源の項目は、いままでどおり、AIの答えた種類にする
  assert.equal(applyEnrichment(item({ id: 'kakugi:1', sourceId: 'kakugi', type: 'law', stage: stageOf('law', 1) }), { ...fields, type: 'system' }).type, 'system');

  // 成立した法案（公布はまだ。公布を記録するまで、1日に1回経過を読み直す：sources/shugiin.ts の followUpBills と dueBills）を、AIが「制度」と答えた
  const KEIKA = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE3456.htm';
  const enacted = item({
    id: 'gian:kaku-222-7', sourceId: 'shugiin', type: 'law', importance: 80, date: '2026-11-20', title: '◯◯の整備に関する法律', originalTitle: '◯◯の整備に関する法律案',
    summary: '内閣提出の法案です。10月9日に提出、11月6日に衆議院で可決、11月20日に参議院で可決されました。', stage: stageOf('law', 3), links: [{ name: '衆議院 議案経過', url: KEIKA }]
  });
  const sent: string[] = [];
  const enricher: Enricher = { async enrich(it) { sent.push(it.id); return { ...fields, type: 'system' }; } };
  const http = { get: async () => { throw new Error('通信しない'); } };
  const first = mergeUpdates([], [], [enacted], NOW);
  const made = await enrichItems(first.items, enricher, http, { limit: 5, minImportance: 50, now: NOW, log: () => {} });
  const ai = made.items[0];
  assert.deepEqual([sent, ai.enriched, ai.type, ai.stage], [[enacted.id], 'ai', 'law', enacted.stage]);
  // 次の回：経過を読み直したが、何も変わっていない。AIの文のまま残し（前は、段階が消えていたので、段階が変わったことにして、
  // 集め直した項目に入れかえ、保管用ファイルにも書いた）、AIへ送り直さない（前は、読み直すたびに送り直した）
  const again = mergeUpdates(made.items, [], [{ ...enacted, firstSeen: '2026-11-25T00:00:00.000Z' }], NOW);
  assert.deepEqual([again.items, again.touched], [[ai], []]);
  sent.length = 0;
  const next = await enrichItems(again.items, enricher, http, { limit: 5, minImportance: 50, now: NOW, log: () => {} });
  assert.deepEqual([sent, next.changed], [[], []]);
});

test('AIの整形：重要度の高い順に上限まで処理し、失敗した項目はそのまま残す', async () => {
  const pages: string[] = [];
  const http = new PoliteClient({
    userAgent: 'yukue-collector/0.1 (test)', minIntervalMs: 0, timeoutMs: 1000, state: {}, respectRobots: false,
    fetchImpl: (async (input: RequestInfo | URL) => { pages.push(String(input)); return new Response('<html><body><nav>メニュー</nav><main><h1>発表</h1><p>本文です。</p></main></body></html>'); }) as typeof fetch
  });
  const seen: string[] = [];
  const enricher: Enricher = {
    async enrich(it, text) {
      seen.push(`${it.id}|${text}`);
      if (it.id === 'mof:boom') throw new Error('一時的な失敗');
      return { title: it.title + '（整形）', summary: '要約です。', what: '変わることです。', who: '関係する人です。', when: '時期です。', type: it.type, theme: it.theme, importance: it.importance, noise: false };
    }
  };
  const items = [
    item({ id: 'mof:hi', importance: 80 }),
    item({ id: 'mof:boom', importance: 75 }),
    item({ id: 'mof:pdf', importance: 70, links: [{ name: '財務省', url: 'https://www.mof.go.jp/a.pdf' }] }),
    item({ id: 'mof:low', importance: 40 }),
    item({ id: 'mof:noise', importance: 90, noise: true }),
    item({ id: 'mof:done', importance: 90, enriched: 'ai' })
  ];
  const logs: string[] = [];
  const r = await enrichItems(items, enricher, http, { limit: 5, minImportance: 50, now: NOW, log: m => logs.push(m) });
  assert.equal(r.done, 2);
  assert.deepEqual(r.items.map(i => i.enriched), ['ai', 'rules', 'ai', 'rules', 'rules', 'ai']);
  assert.deepEqual(seen.map(s => s.split('|')[0]), ['mof:hi', 'mof:boom', 'mof:pdf']);
  assert.equal(seen[0].split('|')[1], '発表\n本文です。', 'ナビゲーションを除いた本文を渡す');
  assert.equal(seen[2].split('|')[1], '', 'PDFは本文を取りに行かない');
  assert.equal(pages.length, 2);
  assert.match(logs[0], /mof:boom/);
});

test('AIの整形：人が書いた動きは、AIへ送らない。法案の規則の文を出している写し（書き手の印が rules）も', async () => {
  const KEIKA = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE342E.htm';
  // 人が「国会審議」と書いた法案が成立した：一覧の写しは、法案の規則で作った題と説明になり、書き手の印も rules になる（store.ts の liveHand）
  const hand = item({ id: 'curated:vat', sourceId: 'curated', enriched: 'curated', type: 'tax', importance: 92, date: '2026-11-06', title: '消費税率を下げる法案、参議院で審議中', summary: '人が書いた要約です。', stage: stageOf('tax', 3), links: [{ name: '衆議院 議案経過', url: KEIKA }] });
  const bill = item({ id: 'gian:kaku-222-1', sourceId: 'shugiin', type: 'tax', importance: 80, title: '消費税法', originalTitle: '消費税法案', summary: '内閣提出の法案です。11月24日に参議院で可決されました。', stage: stageOf('tax', 4), links: [{ name: '衆議院 議案経過', url: KEIKA }] });
  const other = item({ id: 'gian:kaku-222-5', sourceId: 'shugiin', type: 'law', importance: 70, title: '別の法律案', stage: stageOf('law', 2, '衆議院で審議中'), links: [{ name: '衆議院 議案経過', url: KEIKA.replace('1DE342E', '1DE3442') }] });
  const merged = mergeUpdates([], [hand], [bill, other], NOW);
  const copy = merged.items.find(i => i.id === 'curated:vat')!;
  assert.deepEqual([copy.sourceId, copy.title, copy.summary, copy.enriched, copy.importance, copy.noise], ['curated', bill.title, bill.summary, 'rules', 92, undefined], 'AIで整える条件（rules・重要度・定型でない）には合う写し');
  const got: string[] = [];
  const enricher: Enricher = {
    async enrich(it) {
      got.push(it.id);
      return { title: 'AIの題', summary: 'AIの要約です。', what: '変わることです。', who: '関係する人です。', when: '時期です。', type: 'budget', theme: 'whole', importance: 99, noise: false };
    }
  };
  const http = new PoliteClient({
    userAgent: 'yukue-collector/0.1 (test)', minIntervalMs: 0, timeoutMs: 1000, state: {}, respectRobots: false,
    fetchImpl: (async () => new Response('<main>本文</main>')) as typeof fetch
  });
  const r = await enrichItems(merged.items, enricher, http, { limit: 5, minImportance: 50, now: NOW, log: () => {} });
  assert.deepEqual(got, ['gian:kaku-222-5'], 'AIへ送るのは、集めた項目だけ（前は、写しも送っていた）');
  assert.equal(r.items.find(i => i.id === 'curated:vat'), copy, '写しは、そのまま');
  assert.deepEqual([r.done, r.changed], [1, ['gian:kaku-222-5']]);
  // AIの段のあとの一覧を当て直しても、写しは変わらない（前は、AIが題・説明・種類・重要度を書きかえ、reclassify --check が通らなかった）
  assert.deepEqual(syncCurated(r.items, [hand], merged.shadowed.map(s => s.bill)).changed, []);
  // 人が書いた動きに rules の印が付いていても、送らない（人が書いた動きかどうかは、情報源の id で見る）
  got.length = 0;
  await enrichItems([{ ...hand, enriched: 'rules' }], enricher, http, { limit: 5, minImportance: 50, now: NOW, log: () => {} });
  assert.deepEqual(got, []);
});

test('AIの整形：本文を取りに行くのは、国の機関のサイトのページだけ', async () => {
  assert.equal(isReadablePage('https://www.mof.go.jp/policy/budget/index.html'), true);
  assert.equal(isReadablePage('https://www.jgrants-portal.go.jp/subsidy/a0W'), true);
  for (const url of ['http://www.mof.go.jp/a.html', 'https://www.mof.go.jp/a.pdf', 'https://www.mof.go.jp/a.PDF?x=1', 'https://example.com/go.jp/a.html', 'https://evilgo.jp/a.html', 'https://go.jp.example.com/', 'https://localhost/a', 'https://169.254.169.254/latest', 'https://user@www.mof.go.jp/', 'https://www.mof.go.jp:8443/', 'ftp://www.mof.go.jp/a', 'not a url']) {
    assert.equal(isReadablePage(url), false, url);
  }
  const pages: string[] = [];
  const http = new PoliteClient({
    userAgent: 'yukue-collector/0.1 (test)', minIntervalMs: 0, timeoutMs: 1000, state: {}, respectRobots: false,
    fetchImpl: (async (input: RequestInfo | URL) => { pages.push(String(input)); return new Response('<main>本文</main>'); }) as typeof fetch
  });
  const texts: string[] = [];
  const enricher: Enricher = { async enrich(_it, text) { texts.push(text); return null; } };
  await enrichItems([item({ id: 'x:a', importance: 80, links: [{ name: 'よそのサイト', url: 'https://example.com/a.html' }] }), item({ id: 'mof:b', importance: 70 })], enricher, http, { limit: 5, minImportance: 50, now: NOW, log: () => {} });
  assert.deepEqual(pages, ['https://www.mof.go.jp/mof:b.html']);
  assert.deepEqual(texts, ['', '本文'], 'よそのサイトは取りに行かず、題だけで整える');
});

test('AIの整形：日がたつと正しくなくなる言い方を見つける（受け付けているかどうかはどの項目でも、年のない日付は締切のある項目で）', () => {
  const fields = (text: Partial<EnrichedFields>): EnrichedFields => ({ title: '題', summary: '', what: '', who: '', when: '', type: 'news', theme: 'other', importance: 50, noise: false, ...text });
  const news = item({ id: 'mof:a' });
  const grant = item({ id: 'jgrants:a0W', sourceId: 'jgrants', type: 'grant', deadline: '2026-12-15' });
  const consult = item({ id: 'pubcomment:1', sourceId: 'pubcomment', type: 'system', deadline: '2027-01-21' });
  // いま受け付けているかどうかは、どの項目でも書かない
  for (const [it, text, word] of [
    [grant, { title: 'ものづくり補助金、受付中' }, '受付中'],
    [consult, { summary: '意見を募集しています。' }, '募集しています'],
    [news, { summary: '支援金の申請を受け付けております。' }, '受け付けております'],
    [news, { when: '公募が行われています' }, '公募が行われています'],
    [grant, { what: '第22次の公募中' }, '公募中']
  ] as const) assert.equal(staleWording(it, fields(text)), word, word);
  // 締切のある項目では、いま申し込めるという言い方と、年のない日付・読む日で変わる言い方も書かない
  for (const [it, text, word] of [
    [grant, { summary: '締切は12月15日です。' }, '12月15日'],
    [grant, { when: '１２月１５日まで' }, '12月15日'],
    [consult, { when: '2027年1月21日まで。結果は3月末' }, '3月末'],
    [grant, { who: '中小企業が申請できます' }, '申請できます'],
    [grant, { when: '来月まで' }, '来月'],
    [consult, { summary: '今年度中に決まります。' }, '今年'],
    [item({ id: 'mhlw:a', type: 'grant' }), { when: '12月まで' }, '12月まで']
  ] as const) assert.equal(staleWording(it, fields(text)), word, word);
  // 年の付いた日付、過去の言い方、締切のない項目の制度の説明は、そのまま認める
  assert.equal(staleWording(grant, fields({ summary: '締切は2026年12月15日。', when: '2026年11月1日から2026年12月15日まで' })), null);
  assert.equal(staleWording(consult, fields({ when: '令和9年1月21日まで', summary: '2026年12月22日から意見を受け付けていました。' })), null);
  assert.equal(staleWording(news, fields({ summary: '11月28日に閣議決定。来年度から、高齢者も申請できます。' })), null);
});

test('AIの整形：AIの文に受付中や年のない締切があれば、規則で作った題と説明のまま残し、記録に書く', async () => {
  const now = new Date('2026-12-02T00:00:00Z');
  const g = (id: string) => grantToItem({ id, title: `令和7年度補正予算 ある補助金（${id}）`, area: '全国', maxAmount: 1e8, start: '2026-11-01', end: '2026-12-15', employees: null, url: `https://www.jgrants-portal.go.jp/subsidy/${id}` }, now);
  const items = [g('a1'), g('a2'), g('a3')];
  const answers: Record<string, Partial<EnrichedFields>> = {
    'jgrants:a1': { title: 'ある補助金、受付中', summary: '補助金を受け付けています。' },
    'jgrants:a2': { title: 'ある補助金の公募', summary: '締切は12月15日。', when: '12月15日まで' },
    'jgrants:a3': { title: 'ある補助金の公募', summary: '全国の事業者が対象です。締切は2026年12月15日です。', when: '2026年12月15日までです。' }
  };
  const enricher: Enricher = { async enrich(it) { return { title: '', summary: '', what: '発表からは分かりません', who: '事業者です。', when: '', type: 'grant', theme: 'industry', importance: 60, noise: false, ...answers[it.id] }; } };
  const http = { get: async () => { throw new Error('通信しない'); } };
  const logs: string[] = [];
  const r = await enrichItems(items, enricher, http, { limit: 5, minImportance: 0, now, log: m => logs.push(m) });
  assert.equal(r.done, 1);
  assert.deepEqual(r.items.slice(0, 2), items.slice(0, 2).map(i => ({ ...i, enrichChecked: now.toISOString() })), '題・説明・印は、規則で作ったまま。AIによる整形を試した印だけが付く');
  assert.equal(r.items[0].summary, 'Jグランツに掲載された補助金です。締切は2026年12月15日（火）です。対象地域は全国です。');
  assert.deepEqual([r.items[2].enriched, r.items[2].title, r.items[2].originalTitle], ['ai', 'ある補助金の公募', '令和7年度補正予算 ある補助金（a3）']);
  assert.deepEqual(logs, [
    'AIの文に「受付中」という、日がたつと正しくなくなる書き方があったので、規則で作った題と説明のまま残します: jgrants:a1',
    'AIの文に「12月15日」という、日がたつと正しくなくなる書き方があったので、規則で作った題と説明のまま残します: jgrants:a2'
  ]);
});

test('AIの整形：AIへの指示に、受け付けているかどうかを書かないことと年つきの日付を含め、締切は年つきで渡す', async () => {
  const calls: { system: string; content: string }[] = [];
  const client = { beta: { messages: { parse: async (req: { system: string; messages: { content: string }[] }) => {
    calls.push({ system: req.system, content: req.messages[0].content });
    return { usage: { input_tokens: 1, output_tokens: 1 }, stop_reason: 'end_turn', parsed_output: null };
  } } } } as unknown as Anthropic;
  const grant = grantToItem({ id: 'a1', title: 'ある補助金', area: '全国', maxAmount: null, start: null, end: '2027-01-21', employees: null, url: 'https://www.jgrants-portal.go.jp/subsidy/a1' }, new Date('2026-12-02T00:00:00Z'));
  await createClaudeEnricher(client, 'claude-haiku-5-5').enrich(grant, '');
  assert.match(calls[0].system, /「受付中」「募集中」「受け付けています」「募集しています」/);
  assert.match(calls[0].system, /必ず年を付けて/);
  assert.match(calls[0].system, /要約と「何が変わる／だれに関係／いつから」は、どの文も、です・ますで終えます/);
  assert.match(calls[0].content, /締切（集めたデータの値）：2027年1月21日/);
  assert.match(calls[0].content, /集めた日の段階（規則による判定）：公募中/);
  assert.doesNotMatch(calls[0].content, /いまの段階/);
});

test('AIの整形：説明と「何が／だれに／いつ」が、です・ますで書かれていなければ、規則で作った題と説明のまま残し、記録に書く', async () => {
  const fields = (text: Partial<EnrichedFields>): EnrichedFields => ({ title: '題', summary: '', what: '', who: '', when: '', type: 'news', theme: 'other', importance: 50, noise: false, ...text });
  // です・ますで終わらない文を返す（終わりのかっこ書きは見ない。空の欄は見ない）
  assert.equal(plainWording(fields({ summary: '基本方針が閣議決定された。政府案がまとめられる。' })), '基本方針が閣議決定された。');
  assert.equal(plainWording(fields({ summary: '基本方針が閣議決定されました。', who: '国の事業すべて。' })), '国の事業すべて。');
  assert.equal(plainWording(fields({ summary: '補助金の2次公募。' })), '補助金の2次公募。');
  assert.equal(plainWording(fields({ summary: '法律が公布されました（令和8年法律第88号）。', what: '発表からは分かりません', who: '事業者です。', when: '2027年4月1日からです。' })), null);
  // かっこの中の「。」では文を分けず、入れ子のかっこも終わりのかっこ書きとして除く
  assert.equal(plainWording(fields({ what: '2回目の補正予算です（1回目の補正予算（第1号）は6月に成立しました）。' })), null);
  assert.equal(plainWording(fields({ when: '日は未公表です（例年は12月下旬。昨年は12月26日でした）。' })), null);
  assert.equal(plainWording(fields({ when: '日は未公表（例年は12月下旬。昨年は12月26日でした）。' })), '日は未公表（例年は12月下旬。昨年は12月26日でした）。');
  const items = [item({ id: 'mof:plain', importance: 80 }), item({ id: 'mof:polite', importance: 70 })];
  const answers: Record<string, Partial<EnrichedFields>> = {
    'mof:plain': { title: '基本方針を閣議決定', summary: '基本方針が閣議決定された。', what: '予算の考え方が決まる。' },
    'mof:polite': { title: '基本方針を閣議決定', summary: '基本方針が閣議決定されました。', what: '予算の考え方が決まりました。', who: '国の事業すべてが対象です。', when: '2026年12月4日に決まりました。' }
  };
  const enricher: Enricher = { async enrich(it) { return fields({ type: 'system', importance: 60, ...answers[it.id] }); } };
  const logs: string[] = [];
  const r = await enrichItems(items, enricher, { get: async () => { throw new Error('通信しない'); } }, { limit: 5, minImportance: 0, now: NOW, log: m => logs.push(m) });
  assert.equal(r.done, 1);
  assert.deepEqual(r.items[0], { ...items[0], enrichChecked: NOW.toISOString() }, '規則で作った題と説明のまま。AIによる整形を試した印だけが付く');
  assert.deepEqual([r.items[1].enriched, r.items[1].summary], ['ai', '基本方針が閣議決定されました。']);
  assert.deepEqual(logs, ['AIの文「基本方針が閣議決定された。」が、です・ますで書かれていなかったので、規則で作った題と説明のまま残します: mof:plain']);
});

test('AIの整形：AIの文を使わなかった項目には試した印を付け、次の回からはAIへ送らない（上限の枠をふさがない）。失敗と答えなしには付けない。印は ENRICH_RETRY_DAYS 日で切れ、もう一度試す', async () => {
  const fields = (text: Partial<EnrichedFields>): EnrichedFields => ({ title: '題', summary: '', what: '', who: '', when: '', type: 'news', theme: 'other', importance: 60, noise: false, ...text });
  const items = [
    item({ id: 'mof:plain', importance: 90 }),
    item({ id: 'mof:stale', importance: 85 }),
    item({ id: 'mof:boom', importance: 80 }),
    item({ id: 'mof:none', importance: 75 }),
    item({ id: 'mof:later', importance: 70 })
  ];
  const sent: string[] = [];
  /** mof:plain への答えを、です・ますで返すか（AIの答えは、聞くたびにちがう） */
  let polite = false;
  const enricher: Enricher = {
    async enrich(it) {
      sent.push(it.id);
      if (it.id === 'mof:plain') return fields({ summary: polite ? '基本方針が閣議決定されました。' : '基本方針が閣議決定された。' });
      if (it.id === 'mof:stale') return fields({ title: '補助金、受付中', summary: '補助金の知らせです。' });
      if (it.id === 'mof:boom') throw new Error('一時的な失敗');
      if (it.id === 'mof:none') return null;
      return fields({ summary: '基本方針が閣議決定されました。' });
    }
  };
  const http = { get: async () => { throw new Error('通信しない'); } };
  // 1回目：上限2件。重要度の高い2件を送り、どちらもAIの文を使わない
  const first = await enrichItems(items, enricher, http, { limit: 2, minImportance: 50, now: NOW, log: () => {} });
  assert.deepEqual(sent, ['mof:plain', 'mof:stale']);
  assert.equal(first.done, 0);
  assert.deepEqual(first.changed, ['mof:plain', 'mof:stale'], '印を付けた項目も、変えた項目として返す（保管用ファイルに書く）');
  assert.deepEqual(first.items.map(i => [i.id, i.enriched, i.enrichChecked ?? null]), [
    ['mof:plain', 'rules', NOW.toISOString()], ['mof:stale', 'rules', NOW.toISOString()], ['mof:boom', 'rules', null], ['mof:none', 'rules', null], ['mof:later', 'rules', null]
  ]);
  // 2回目：印の付いた2件は送らず、枠は次の項目に回る。失敗した項目と、答えの無かった項目には印を付けない
  sent.length = 0;
  const later = new Date('2026-11-25T04:00:00Z');
  const second = await enrichItems(first.items, enricher, http, { limit: 2, minImportance: 50, now: later, log: () => {} });
  assert.deepEqual(sent, ['mof:boom', 'mof:none']);
  assert.deepEqual(second.items.map(i => i.enrichChecked ?? null), [NOW.toISOString(), NOW.toISOString(), null, null, null]);
  assert.deepEqual(second.changed, [], '何も変えていない');
  // 3回目：失敗した項目と答えの無かった項目は、もう一度送る（印の付いた項目に枠を取られていれば、mof:later には回らない）
  sent.length = 0;
  const third = await enrichItems(second.items, enricher, http, { limit: 3, minImportance: 50, now: later, log: () => {} });
  assert.deepEqual(sent, ['mof:boom', 'mof:none', 'mof:later']);
  assert.deepEqual([third.done, third.items[4].enriched, third.items[4].enrichChecked ?? null], [1, 'ai', null]);
  assert.deepEqual(third.changed, ['mof:later']);

  // 印は ENRICH_RETRY_DAYS 日で切れる。その手前では送らず、ちょうどたったら、もう一度送る
  const due = new Date(NOW.getTime() + ENRICH_RETRY_DAYS * 86_400_000);
  sent.length = 0;
  const before = await enrichItems(third.items, enricher, http, { limit: 5, minImportance: 50, now: new Date(due.getTime() - 1), log: () => {} });
  assert.deepEqual(sent, ['mof:boom', 'mof:none'], '印の付いた2件は、まだ送らない');
  assert.deepEqual(before.changed, []);
  // こんどは、mof:plain にです・ますの答えが返る：AIの文を使い、印を外す。mof:stale はまた使えず、印の日時を付け直す（次も同じだけ待つ）
  sent.length = 0;
  polite = true;
  const fourth = await enrichItems(before.items, enricher, http, { limit: 5, minImportance: 50, now: due, log: () => {} });
  assert.deepEqual(sent, ['mof:plain', 'mof:stale', 'mof:boom', 'mof:none']);
  assert.deepEqual(fourth.items.slice(0, 2).map(i => [i.id, i.enriched, i.enrichChecked ?? null]), [['mof:plain', 'ai', null], ['mof:stale', 'rules', due.toISOString()]]);
  assert.ok(!('enrichChecked' in fourth.items[0]), 'AIの文を使った項目に、印のキーを残さない');
  assert.deepEqual(fourth.changed, ['mof:plain', 'mof:stale']);
  sent.length = 0;
  await enrichItems(fourth.items, enricher, http, { limit: 5, minImportance: 50, now: new Date(due.getTime() + 86_400_000), log: () => {} });
  assert.deepEqual(sent, ['mof:boom', 'mof:none'], '付け直した印は、付け直した日時から数える');
  // 読めない日時の印は、効いていないものとする（送る）
  sent.length = 0;
  await enrichItems([item({ id: 'mof:odd', importance: 90, enrichChecked: 'きのう' })], enricher, http, { limit: 5, minImportance: 50, now: NOW, log: () => {} });
  assert.deepEqual(sent, ['mof:odd']);
});

test('保管用ファイルに書く項目：今回触った項目と、あとの段で変えた項目（AIの文にした・試した印を付けた）を、最後の姿で', async () => {
  const fields = (text: Partial<EnrichedFields>): EnrichedFields => ({ title: '題', summary: '', what: '', who: '', when: '', type: 'news', theme: 'other', importance: 60, noise: false, ...text });
  // 前の回から一覧にある2件（今回は触っていない）と、今回新しく加わった1件
  const oldTried = item({ id: 'mof:old-tried', importance: 90 });
  const oldMade = item({ id: 'mof:old-made', importance: 85 });
  const fresh = item({ id: 'mof:fresh', importance: 40 });
  const untouched = item({ id: 'mof:untouched', importance: 30 });
  const enricher: Enricher = {
    async enrich(it) {
      return it.id === 'mof:old-tried' ? fields({ summary: '基本方針が閣議決定された。' }) : fields({ title: 'AIの題', summary: '基本方針が閣議決定されました。' });
    }
  };
  const r = await enrichItems([oldTried, oldMade, fresh, untouched], enricher, { get: async () => { throw new Error('通信しない'); } }, { limit: 5, minImportance: 50, now: NOW, log: () => {} });
  assert.deepEqual(r.changed, ['mof:old-tried', 'mof:old-made']);
  const gone = item({ id: 'mof:gone' });
  const out = archiveItems([fresh, gone], r.changed, r.items);
  assert.deepEqual(out.map(i => [i.id, i.enriched, i.enrichChecked ?? null, i.title]), [
    ['mof:fresh', 'rules', null, fresh.title],
    ['mof:gone', 'rules', null, gone.title], // 一覧から外れた項目は、触ったときの姿で
    ['mof:old-tried', 'rules', NOW.toISOString(), oldTried.title], // 試した印も、保管用ファイルに書く
    ['mof:old-made', 'ai', null, 'AIの題'] // 前からある項目をAIの文にしたときも
  ]);
  assert.ok(!out.some(i => i.id === 'mof:untouched'), '変えていない項目は書かない');
  assert.deepEqual(archiveItems([fresh], ['mof:none'], r.items).map(i => i.id), ['mof:fresh'], '一覧にない id は入れない');
});

test('重ね合わせ：AIによる整形を試した印は、題と段階が変わらないあいだは保ち、変わったら外す（もう一度試す）。当て直しでも同じ', () => {
  const stage = stageOf('system', 1, '検討中');
  const old = item({ id: 'mof:a', title: '基本方針について', importance: 80, stage, enrichChecked: '2026-11-23T22:00:00.000Z' });
  const again = item({ id: 'mof:a', title: '基本方針について', importance: 80, stage, firstSeen: NOW.toISOString() });
  // 集め直した項目には印が無い。題と段階が同じなら、前の印を保つ
  assert.equal(mergeUpdates([old], [], [again], NOW).items[0].enrichChecked, '2026-11-23T22:00:00.000Z');
  // 題が変わった・段階が変わった：印は引きつがない
  assert.equal(mergeUpdates([old], [], [{ ...again, title: '基本方針を決定' }], NOW).items[0].enrichChecked, undefined);
  assert.equal(mergeUpdates([old], [], [{ ...again, stage: stageOf('system', 2, '閣議決定') }], NOW).items[0].enrichChecked, undefined);
  // 集め直さなかった項目（今回は届かなかった）は、そのまま
  assert.equal(mergeUpdates([old], [], [], NOW).items[0].enrichChecked, '2026-11-23T22:00:00.000Z');
  // 規則の当て直し：段階が変わらなければ印は残り、変われば外れる
  const defs = new Map([['mof', { ministry: '財務省', boost: 0 }]]);
  const kept = item({ id: 'mof:b', title: '令和9年度予算の基本方針を閣議決定', enrichChecked: '2026-11-23T22:00:00.000Z' });
  const first = reclassify([kept], defs).items[0];
  assert.ok(first.stage, '当て直しで段階が付く');
  assert.equal(first.enrichChecked, undefined, '段階が変わったので、印は外れる');
  const marked = { ...first, enrichChecked: '2026-11-24T22:00:00.000Z' };
  assert.equal(reclassify([marked], defs).items[0].enrichChecked, '2026-11-24T22:00:00.000Z', '変わらなければ、印は残る');
  const loose = { ...marked, theme: 'other' as const, importance: 1 };
  const r = reclassify([loose], defs);
  assert.deepEqual([r.changed.length, r.items[0].enrichChecked], [1, '2026-11-24T22:00:00.000Z'], '題も段階も変わらない直しでは、印は残る');
});

test('重ね合わせ：議員の法案を前の並び（閣議決定のある並び）からいまの並びに置き直しただけでは、AIによる整形を試した印を保つ（法案の状態は変わっていない）', () => {
  const marked = '2026-11-23T22:00:00.000Z';
  const old = item({
    id: 'gian:shu-222-2', sourceId: 'shugiin', type: 'law', importance: 75, ministry: '衆議院議員提出の法案',
    title: '〇〇法の一部を改正する法律', originalTitle: '〇〇法の一部を改正する法律案',
    summary: '衆議院議員提出の法案です。10月9日に提出、11月6日に衆議院で可決、11月13日に参議院で可決、11月20日に公布されました（法律第81号）。',
    links: [{ name: '衆議院', url: 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE0001.htm' }],
    stage: stageOf('law', 4, '公布'), enrichChecked: marked
  });
  // 当て直し：並びは議員の並びに、段階は同じ「公布」
  const r = reclassify([old], new Map());
  assert.deepEqual([r.changed.length, r.items[0].stage], [1, { steps: MEMBER_STAGES.law, index: 2, label: '公布' }]);
  assert.equal(r.items[0].enrichChecked, marked, '置き直しただけでは、印は残る');
  // 集め直し：前の並びのまま保存した項目に、いまの並びの同じ段階の項目が届いても、印は残る
  const again = { ...old, stage: { steps: MEMBER_STAGES.law, index: 2, label: '公布' }, firstSeen: NOW.toISOString() };
  delete again.enrichChecked;
  assert.equal(mergeUpdates([old], [], [again], NOW).items[0].enrichChecked, marked);
  // 段階が本当に変わったら（成立 → 公布）、印は外れる。同じ並びの中で位置だけが変わったときも
  const enacted = { ...old, stage: { steps: MEMBER_STAGES.law, index: 1, label: '成立' } };
  assert.equal(mergeUpdates([enacted], [], [again], NOW).items[0].enrichChecked, undefined);
  const moved = { ...old, stage: { steps: MEMBER_STAGES.law, index: 1, label: '公布' } };
  assert.equal(mergeUpdates([moved], [], [again], NOW).items[0].enrichChecked, undefined);
});

test('本文の抜き出し', () => {
  assert.equal(mainText('<body><header>上</header><article><p>一つめ</p><script>x()</script><p>二つめ</p></article><footer>下</footer></body>'), '一つめ\n二つめ');
});

test('重ね合わせ：重要なものほど長く残し、定型の発表は1週間で一覧から外す', () => {
  const at = (id: string, daysAgo: number, over: Partial<UpdateItem>) => item({ id, date: addDays('2026-11-25', -daysAgo), ...over });
  const r = mergeUpdates([], [], [
    at('mof:noise-6', 6, { noise: true, importance: 15 }), at('mof:noise-8', 8, { noise: true, importance: 15 }),
    at('mof:low-20', 20, { importance: 30 }), at('mof:low-22', 22, { importance: 30 }),
    at('mof:mid-44', 44, { importance: 45 }), at('mof:mid-46', 46, { importance: 45 }),
    at('mof:high-59', 59, { importance: 60 }), at('mof:high-61', 61, { importance: 60 })
  ], NOW);
  assert.deepEqual(r.items.map(i => i.id).sort(), ['mof:high-59', 'mof:low-20', 'mof:mid-44', 'mof:noise-6']);
  assert.deepEqual(r.addedIds.sort(), ['mof:high-59', 'mof:low-20', 'mof:mid-44', 'mof:noise-6'], '外したものは「新しく加わった」に数えない');
});

test('重ね合わせ：国会の法案は、重要度によらず1年あまり（400日）残し、件数の上限に数えず、上限を超えても外さない', () => {
  const at = (id: string, daysAgo: number, over: Partial<UpdateItem> = {}) => item({
    id, date: addDays('2026-11-25', -daysAgo), ...(id.startsWith('gian:') ? { sourceId: 'shugiin', type: 'law' as const, links: [{ name: '衆議院 議案経過', url: `https://www.shugiin.go.jp/keika/${id}.htm` }] } : {}), ...over
  });
  // 前の国会から引き継がれて、国会の始まった日に付託されたままの法案（審議中のものは、重要度が低い）、引き継がれて次の国会を待つ法案、前の国会でできた法律
  const talking = at('gian:shu-221-1', 120, { importance: 35, stage: { steps: MEMBER_STAGES.law, index: 0, label: '衆議院で審議中' } });
  const waiting = at('gian:shu-221-2', 120, { importance: 55, stage: { steps: MEMBER_STAGES.law, index: 0, label: '衆議院で閉会中審査' } });
  const law = at('gian:kaku-221-3', 399, { importance: 62, stage: stageOf('law', 4) });
  const gone = at('gian:kaku-219-3', 401, { importance: 80, stage: stageOf('law', 4) });
  const same = at('mof:same', 120, { importance: 95 });
  const r = mergeUpdates([talking, waiting, law, gone, same], [], [], NOW);
  assert.deepEqual(r.items.map(i => i.id), ['gian:shu-221-2', 'gian:shu-221-1', 'gian:kaku-221-3'], 'ほかの発表は、重要度が高くても60日まで');
  // 件数の上限（600件）は、ほかの項目だけで数える。いちばん古い法案も、上限のために外れない
  const many = Array.from({ length: 650 }, (_, n) => at(`mof:k${n}`, n % 20, { importance: 30 }));
  const full = mergeUpdates([talking, waiting, law], [], many, NOW).items;
  assert.deepEqual([full.length, full.filter(i => i.sourceId === 'shugiin').length], [603, 3]);
});

test('重ね合わせ：閣議の公布の決定は、一覧に残っている前の年の同じ題の法律を見ずに、成立したばかりの議案にまとめる', () => {
  // 「所得税法等の一部を改正する法律」は、ほぼ毎年できる。法案は1年あまり残すので、前の年の法律も、まだ一覧にある
  const T = '所得税法等の一部を改正する法律';
  const law = (id: string, date: string, label: string) => item({
    id, sourceId: 'shugiin', type: 'tax', importance: 75, date, title: T, originalTitle: `${T}案`, stage: stageOf('tax', 4, label), links: [{ name: '衆議院 議案経過', url: `https://www.shugiin.go.jp/keika/${id}.htm` }]
  });
  const [before, now] = [law('gian:kaku-217-1', '2025-12-20', '公布'), law('gian:kaku-222-20', '2026-11-20', '成立')];
  const decision = item({ id: 'kakugi:2026112401:a', sourceId: 'kakugi', type: 'tax', importance: 60, title: T, stage: stageOf('law', 4), links: [{ name: '首相官邸 閣議案件', url: 'https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026112401.html#:~:text=a' }] });
  const links = (items: UpdateItem[]) => Object.fromEntries(items.map(i => [i.id, i.links.length]));
  assert.deepEqual(links(mergeUpdates([before, now], [], [decision], NOW).items), { 'gian:kaku-222-20': 2, 'gian:kaku-217-1': 1 });
  // 成立したばかりの議案が無ければ（まだ集めていない）、前の年の法律には付けず、閣議の案件のまま一覧に残す
  assert.deepEqual(links(mergeUpdates([before], [], [decision], NOW).items), { [decision.id]: 1, 'gian:kaku-217-1': 1 });
});

test('重ね合わせ：件数の上限を超えるときは、定型の発表の古いものから外す', () => {
  const many: UpdateItem[] = [];
  for (let n = 0; n < 350; n++) {
    many.push(item({ id: `mof:n${n}`, date: addDays('2026-11-25', -(n % 3)), noise: true, importance: 15 }));
    many.push(item({ id: `mof:k${n}`, date: addDays('2026-11-25', -5), importance: 30 }));
  }
  const r = mergeUpdates([], [], many, NOW);
  assert.equal(r.items.length, 600);
  assert.equal(r.items.filter(i => !i.noise).length, 350, '定型でないものは、古くてもすべて残る');
  const droppedNoise = many.filter(i => i.noise && !r.items.some(k => k.id === i.id));
  assert.ok(droppedNoise.length === 100 && droppedNoise.every(i => i.date === addDays('2026-11-25', -2)), '外れるのは、定型のうち古いもの');
});

test('作り直し：保管用ファイルから、一覧から外れていた項目を、いまの決まりで入れ直す', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yukue-rebuild-'));
  const kept = item({ id: 'mof:kept', title: '一覧にあるほうの題', importance: 60 });
  const bill = item({ id: 'gian:kaku-222-9', sourceId: 'shugiin', date: '2026-10-10', importance: 62, title: '一覧から外れていた法案' });
  const oldNoise = item({ id: 'mof:noise', date: '2026-11-01', noise: true, importance: 15 });
  writeArchive(dir, [{ ...kept, title: '保管されている古い題' }, bill, oldNoise], NOW);
  assert.equal(readArchive(dir).length, 3);
  const r = rebuildFromArchive([kept], [], readArchive(dir), NOW);
  assert.deepEqual(r.items.map(i => [i.id, i.title]), [['mof:kept', '一覧にあるほうの題'], ['gian:kaku-222-9', '一覧から外れていた法案']]);
  assert.deepEqual(readArchive(join(dir, 'missing')), []);
});

test('作り直し：もう法案にまとめた閣議の案件は、法案がそのあと成立・公布・撤回まで進んでいても、別の項目として戻さない', () => {
  const title = '港湾の脱炭素化の推進に関する法律案';
  const cabinet = item({ id: 'kakugi:2026111301:abc', sourceId: 'kakugi', type: 'law', importance: 60, date: '2026-11-13', title, stage: stageOf('law', 1), links: [{ name: '首相官邸 閣議案件', url: 'https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026111301.html#:~:text=a' }] });
  const bill = item({ id: 'gian:kaku-222-40', sourceId: 'shugiin', type: 'law', importance: 60, date: '2026-11-17', title, stage: stageOf('law', 2), links: [{ name: '衆議院 議案経過', url: 'https://www.shugiin.go.jp/keika/40.htm' }] });
  const merged = mergeUpdates([bill], [], [cabinet], NOW).items;
  assert.deepEqual(merged.map(i => [i.id, i.links.map(l => l.name)]), [[bill.id, ['衆議院 議案経過', '首相官邸 閣議案件']]]);
  for (const stage of [stageOf('law', 2), stageOf('law', 3), stageOf('law', 4), { ...stageOf('law', 2), label: '撤回' }]) {
    const now = merged.map(i => ({ ...i, stage }));
    assert.deepEqual(rebuildFromArchive(now, [], [cabinet], NOW).items, now, stage.label);
  }
});

/* ---------- 同じ件の知らせ（別々の情報源が出した、同じ件の項目） ---------- */

// 2026-12-17 の保存データと同じ形の項目（e-Gov の意見募集と総務省の報道資料、Jグランツと環境省の公募、閣議の案件と農林水産省の発表）
const EGOV_GUIDE = item({
  id: 'pubcomment:145210813', sourceId: 'pubcomment', type: 'system', ministry: '総務省', date: '2026-12-16', deadline: '2027-01-19', importance: 44,
  title: '「電気通信事業法第27条の3等の運用に関するガイドライン」の改正案に対する意見募集', stage: stageOf('system', 1, '意見募集'),
  links: [{ name: 'e-Gov パブリック・コメント', url: 'https://public-comment.e-gov.go.jp/servlet/Public?CLASSNAME=PCMMSTDETAIL&id=145210813&Mode=0' }]
});
const SOUMU_GUIDE = item({
  id: 'soumu:369d0daf5173', sourceId: 'soumu', type: 'system', ministry: '総務省', date: '2026-12-15', importance: 44,
  title: '「電気通信事業法第27条の3等の運用に関するガイドライン」の改正案に対する意見募集', stage: stageOf('system', 1, '意見募集'),
  links: [{ name: '総務省', url: 'https://www.soumu.go.jp/menu_news/s-news/01kiban03_02001035.html' }]
});
const JG_PLASTIC = item({
  id: 'jgrants:a0WfQ000004PHPxUAO', sourceId: 'jgrants', type: 'grant', ministry: 'Jグランツ掲載', date: '2026-12-11', deadline: '2027-02-08', importance: 44,
  title: '【応募事業者】令和8年度 プラスチック等資源循環システム構築実証事業 ＜四次公募＞', stage: stageOf('grant', 1, '公募中'),
  links: [{ name: 'Jグランツ', url: 'https://www.jgrants-portal.go.jp/subsidy/a0WfQ000004PHPxUAO' }]
});
const ENV_PLASTIC_4 = item({
  id: 'env:a7d28e240018', sourceId: 'env', type: 'grant', ministry: '環境省', date: '2026-12-11', importance: 44,
  title: '令和8年度脱炭素型循環経済システム構築促進事業 （うち、プラスチック等資源循環システム構築実証事業）（間接補助事業）の4次公募について', stage: stageOf('grant', 1, '公募中'),
  links: [{ name: '環境省', url: 'https://www.env.go.jp/press/press_05904.html' }]
});
const ENV_PLASTIC_3 = item({
  id: 'env:69c7fa594356', sourceId: 'env', type: 'grant', ministry: '環境省', date: '2026-12-10', importance: 40,
  title: '令和8年度脱炭素型循環経済システム構築促進事業 （うち、プラスチック等資源循環システム構築実証事業）（間接補助事業）の3次公募について', stage: stageOf('grant', 1, '公募中'),
  links: [{ name: '環境省', url: 'https://www.env.go.jp/press/press_05903.html' }]
});
const KAKUGI_GEKIJIN = item({
  id: 'kakugi:2026112701:df44d04a7686', sourceId: 'kakugi', type: 'system', ministry: '防災庁・総務・財務・文部科学・厚生労働・農林水産・国土交通省', date: '2026-11-27', importance: 42,
  title: '令和8年5月23日から9月30日までの間の豪雨及び暴風雨による災害についての激甚災害並びにこれに対し適用すべき措置の指定に関する政令', stage: stageOf('system', 2, '政令を決定'),
  links: [{ name: '首相官邸 閣議案件', url: 'https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026112701.html#:~:text=a' }]
});
const MAFF_GEKIJIN = item({
  id: 'maff:18617d487eac', sourceId: 'maff', type: 'system', ministry: '農林水産省', date: '2026-11-27', importance: 52,
  title: '令和8年5月23日から9月30日までの間の豪雨及び暴風雨による災害についての激甚災害及びこれに対し適用すべき措置の指定に関する政令について', stage: stageOf('system', 2, '決定'),
  links: [{ name: '農林水産省', url: 'https://www.maff.go.jp/j/press/kanbo/bunsyo/saigai/261127.html' }]
});
const ids = (ps: [UpdateItem, UpdateItem][]) => ps.map(([a, b]) => `${a.id}=${b.id}`);

test('同じ件の知らせ：e-Gov の意見募集と同じ府省の意見募集、Jグランツと同じ回の府省の公募、閣議の案件と同じ日の担当の府省の発表を組にする', () => {
  assert.deepEqual(ids(twinPairs([SOUMU_GUIDE, EGOV_GUIDE, JG_PLASTIC, ENV_PLASTIC_4, KAKUGI_GEKIJIN, MAFF_GEKIJIN])).sort(), [
    'jgrants:a0WfQ000004PHPxUAO=env:a7d28e240018',
    'kakugi:2026112701:df44d04a7686=maff:18617d487eac',
    'pubcomment:145210813=soumu:369d0daf5173'
  ]);
  // 公募の回がちがえば組にしない（三次と四次）。回の書き方は漢数字でも数字でも同じ
  assert.deepEqual(ids(twinPairs([JG_PLASTIC, ENV_PLASTIC_3])), []);
});

test('同じ件の知らせ：ちがう件を組にするよりは、組にしない（相手が2つ以上・ちがう府省・ちがう段階・日付が離れている・法律）', () => {
  // 同じ題の意見募集を、2つの府省が e-Gov に別々に出した（環境省のページは、環境省の意見募集とだけ組）
  const title = '「農林水産大臣がその生産又は流通を所管する遺伝子組換え植物に係る第一種使用規程の承認の申請について」の一部改正案について';
  const egovEnv = item({ ...EGOV_GUIDE, id: 'pubcomment:195260087', ministry: '環境省', date: '2026-12-15', deadline: '2027-01-14', title, links: [{ name: 'e-Gov パブリック・コメント', url: 'https://public-comment.e-gov.go.jp/195260087' }] });
  const egovMaff = item({ ...egovEnv, id: 'pubcomment:550004451', ministry: '農林水産省', deadline: '2027-01-13', links: [{ name: 'e-Gov パブリック・コメント', url: 'https://public-comment.e-gov.go.jp/550004451' }] });
  const env = item({ ...SOUMU_GUIDE, id: 'env:6b106891c8d2', sourceId: 'env', ministry: '環境省', date: '2026-12-15', title, links: [{ name: '環境省', url: 'https://www.env.go.jp/press/18492_00001.html' }] });
  assert.deepEqual(ids(twinPairs([egovEnv, egovMaff, env])), ['pubcomment:195260087=env:6b106891c8d2']);
  // 同じ府省に相手が2つあれば、どれとも組にしない
  const twice = item({ ...egovEnv, id: 'pubcomment:195260099', links: [{ name: 'e-Gov パブリック・コメント', url: 'https://public-comment.e-gov.go.jp/195260099' }] });
  assert.deepEqual(ids(twinPairs([egovEnv, twice, env])), []);
  // ちがう府省・ちがう段階（意見募集の結果）・4日以上の離れ・法律は組にしない
  assert.deepEqual(ids(twinPairs([EGOV_GUIDE, { ...SOUMU_GUIDE, ministry: '経済産業省' }])), []);
  assert.deepEqual(ids(twinPairs([EGOV_GUIDE, { ...SOUMU_GUIDE, stage: undefined, title: `${SOUMU_GUIDE.title}の結果` }])), []);
  assert.deepEqual(ids(twinPairs([EGOV_GUIDE, { ...SOUMU_GUIDE, date: '2026-12-12' }])), []);
  assert.deepEqual(ids(twinPairs([KAKUGI_GEKIJIN, { ...MAFF_GEKIJIN, type: 'law' }])), []);
  // 閣議の案件は、同じ日で、担当に入っている府省の発表とだけ
  assert.deepEqual(ids(twinPairs([KAKUGI_GEKIJIN, { ...MAFF_GEKIJIN, date: '2026-11-28' }])), []);
  assert.deepEqual(ids(twinPairs([KAKUGI_GEKIJIN, { ...MAFF_GEKIJIN, ministry: '環境省' }])), []);
  // 段階の無い発表と、段階のある閣議の案件は、組にしない（どちらのカードも、同じ状態を言えない）
  assert.deepEqual(ids(twinPairs([KAKUGI_GEKIJIN, { ...MAFF_GEKIJIN, stage: undefined }])), []);
  // 集めた先の一覧どうし（e-Gov と閣議の案件）も組にしない
  assert.deepEqual(ids(twinPairs([EGOV_GUIDE, { ...SOUMU_GUIDE, id: 'kakugi:x', sourceId: 'kakugi' }])), []);
});

test('同じ件の知らせのリンク：どちらの項目も残し、たがいの一次情報のリンクを、印を付けて加える。決まりで組でなくなったら外す。2回かけても変わらない', () => {
  const r = linkTwins([EGOV_GUIDE, SOUMU_GUIDE, ENV_PLASTIC_3]);
  const [egov, soumu, env] = r.items;
  assert.deepEqual(soumu!.links, [...SOUMU_GUIDE.links, { name: `e-Gov パブリック・コメント${TWIN_MARK}`, url: EGOV_GUIDE.links[0]!.url }]);
  assert.deepEqual(egov!.links, [...EGOV_GUIDE.links, { name: `総務省${TWIN_MARK}`, url: SOUMU_GUIDE.links[0]!.url }]);
  assert.equal(env, ENV_PLASTIC_3, '組でない項目は、そのまま');
  assert.deepEqual(r.changed.map(i => i.id), [EGOV_GUIDE.id, SOUMU_GUIDE.id]);
  assert.deepEqual(linkTwins(r.items).changed, [], '2回かけても変わらない');
  // 締切と段階は、それぞれの項目の記録のまま（画面が、相手の記録として見せる）
  assert.deepEqual([soumu!.deadline, soumu!.stage], [undefined, SOUMU_GUIDE.stage]);
  // 相手が一覧に無くなった（組でなくなった）ら、印のリンクを外す
  const alone = linkTwins([soumu!]);
  assert.deepEqual(alone.items[0]!.links, SOUMU_GUIDE.links);
});

test('同じ件の知らせ：集め直しても（mergeUpdates）、規則を当て直しても（reclassify）、リンクは同じ。保管用ファイルの当て直しでは、書いた姿のまま', () => {
  const merged = mergeUpdates([EGOV_GUIDE], [], [SOUMU_GUIDE], new Date('2026-12-16T12:00:00Z'));
  assert.deepEqual(merged.items.map(i => i.id).sort(), [EGOV_GUIDE.id, SOUMU_GUIDE.id].sort(), 'どちらの項目も一覧に残す（どちらの番地も開ける）');
  for (const i of merged.items) assert.equal(i.links.filter(l => l.name.endsWith(TWIN_MARK)).length, 1, i.id);
  // 次の回に、リンクの無い姿で集め直しても、同じリンク
  const again = mergeUpdates(merged.items, [], [SOUMU_GUIDE, EGOV_GUIDE], new Date('2026-12-16T21:00:00Z'));
  assert.deepEqual(again.items.map(i => i.links), merged.items.map(i => i.links));
  // 規則の当て直し：一覧では付け直し、保管用ファイル（twins: false）では、書いた姿のまま
  const re = reclassify([EGOV_GUIDE, SOUMU_GUIDE], new Map());
  assert.deepEqual(re.changed.map(i => i.id), [EGOV_GUIDE.id, SOUMU_GUIDE.id]);
  assert.deepEqual(reclassify(re.items, new Map()).changed, [], '2回かけても変わらない');
  assert.deepEqual(reclassify([re.items[1]!], new Map(), { twins: false }).changed, [], '保管用ファイルでは、相手が同じ月に無くても外さない');
});

test('きょうのまとめ：同じ件の知らせ（たがいにリンクを持つ組）は、1つだけにする', () => {
  const at = new Date('2026-12-16T12:00:00Z');
  const linked = linkTwins([{ ...EGOV_GUIDE, importance: 60 }, { ...SOUMU_GUIDE, importance: 55 }, item({ id: 'mof:z', date: '2026-12-16', importance: 50 })]).items;
  assert.deepEqual(buildBriefing(linked, null, at).items.map(i => i.id), [EGOV_GUIDE.id, 'mof:z']);
});

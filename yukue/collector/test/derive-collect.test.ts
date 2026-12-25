import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { JGrantsFile, MattersFile, UpdateItem, UpdatesFile } from '../../shared/types.ts';
import { stageOf } from '../src/classify.ts';
import { grantFromApi, grantToItem } from '../src/sources/jgrants.ts';
import type { BillState } from '../src/sources/types.ts';
import { addDays } from '../src/text.ts';

/**
 * collect を、ネットワークにつながずに最初から最後まで動かす（衆議院の議案だけ）。
 * 情報源 → 重ね合わせ → 資料 → 案件 → 書き出し の順につながっていることを確かめる。
 */

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const OFFLINE = fileURLToPath(new URL('./fixtures/derive/offline.ts', import.meta.url));
const VAT = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE342E.htm';
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date());

function item(over: Partial<UpdateItem> & { id: string }): UpdateItem {
  return {
    date: today, type: 'budget', theme: 'whole', title: over.id, summary: '', ministry: '財務省',
    links: [{ name: '財務省', url: `https://www.mof.go.jp/${over.id.replace(':', '-')}.html` }], sourceId: 'mof',
    firstSeen: '2026-11-24T00:00:00.000Z', importance: 60, enriched: 'rules', ...over
  };
}

function setup(): string {
  const dir = mkdtempSync(join(tmpdir(), 'yukue-collect-'));
  for (const d of ['updates', 'matters', 'state']) mkdirSync(join(dir, d), { recursive: true });
  const vat = item({ id: 'curated:vat', sourceId: 'curated', enriched: 'curated', type: 'tax', importance: 92, title: '人が書いた題', stage: stageOf('tax', 0, '要望'), links: [{ name: '衆議院 議案経過', url: VAT }] });
  writeFileSync(join(dir, 'updates/curated.json'), JSON.stringify({ generatedAt: '', items: [vat] } satisfies UpdatesFile));
  // 前回までの項目は、いまの分類の規則が付けるとおりの種類と重要度にしておく（collect は毎回、規則を当て直す）
  const a = item({ id: 'mof:a', title: '令和8年度補正予算（第2号）の概要', importance: 72 });
  const b = item({ id: 'mof:b', title: '財務局の窓口の受付時間について', type: 'news', theme: 'other', importance: 30 });
  writeFileSync(join(dir, 'updates/latest.json'), JSON.stringify({ generatedAt: '', items: [vat, a, b] } satisfies UpdatesFile));
  writeFileSync(join(dir, 'matters/curated.json'), JSON.stringify({ items: [{ id: 'm:x', title: '案件', type: 'budget', theme: 'whole', steps: ['a', 'b'], cur: 0, links: [], match: { any: ['^令和8年度補正予算（第2号）'] } }] }));
  return dir;
}

const run = (dir: string, args: string[]) => spawnSync(process.execPath, ['--import', OFFLINE, CLI, 'collect', '--only', 'shugiin', ...args], {
  encoding: 'utf8', timeout: 60_000,
  env: { ...process.env, YUKUE_DATA_DIR: dir, ANTHROPIC_API_KEY: '', YUKUE_MIN_INTERVAL_MS: '500', GITHUB_STEP_SUMMARY: '' }
});

test('collect：議案を集め、資料を付け、人が書いた法案の動きの段階を合わせ、案件を書き出す', () => {
  const dir = setup();
  const r = run(dir, []);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /○ 発表に付いた資料: 1件を確かめ、1件に資料/);
  assert.match(r.stdout, /資料を確かめた 1件（うち資料あり 1件）/, 'まとめの行は、この実行で確かめた数だと分かる書き方');
  assert.match(r.stdout, /－ AIによる整形: 飛ばしました（ANTHROPIC_API_KEY が設定されていません）/);
  assert.match(r.stdout, /○ 案件: \d+件（国会の議案 \d+件、人が定義した案件 1件/);
  const latest = JSON.parse(readFileSync(join(dir, 'updates/latest.json'), 'utf8')) as UpdatesFile;
  const by = new Map(latest.items.map(i => [i.id, i] as const));
  assert.deepEqual(by.get('mof:a')!.docs, [{ title: '概要', url: 'https://www.mof.go.jp/gaiyo.pdf', kind: 'pdf' }]);
  assert.equal(by.get('mof:b')!.docsChecked, undefined, '重要度の低い項目は読まない');
  // 人が書いた段階（要望）は、法案の実際の経過（国会審議の段階の「参議院で審議中」）より前のまま：写しは法案の題と説明にし、段階は実際の経過に（store.ts の liveHand）
  const bill = JSON.parse(readFileSync(join(dir, 'state/gian.json'), 'utf8'))['gian:kaku-222-1'].item as UpdateItem;
  assert.deepEqual([by.get('curated:vat')!.title, by.get('curated:vat')!.summary, by.get('curated:vat')!.stage?.label, by.get('curated:vat')!.sourceId], [bill.title, bill.summary, '参議院で審議中', 'curated'], '人が書いた段階が前のままなので、文は法案の集めたもの。段階は実際の経過に');
  assert.match(bill.title, /^租税及び社会保険料による負担の軽減のための飲食料品に係る/);
  assert.equal(by.get('gian:kaku-222-1'), undefined, '法案そのものは一覧に出さない');
  const gian = JSON.parse(readFileSync(join(dir, 'state/gian.json'), 'utf8')) as Record<string, BillState>;
  assert.equal(gian['gian:kaku-222-1'].item?.id, 'gian:kaku-222-1', '隠れた法案の項目を、次の実行のために残す');
  assert.ok(Object.values(gian).every(g => g.events?.length));
  const matters = JSON.parse(readFileSync(join(dir, 'matters.json'), 'utf8')) as MattersFile;
  const vat = matters.items.find(m => m.id === 'gian:kaku-222-1')!;
  assert.deepEqual([vat.origin, vat.updateIds.includes('curated:vat'), vat.top], ['bill', true, true]);
  assert.ok(matters.items.some(m => m.id === 'm:x'));
  const http = JSON.parse(readFileSync(join(dir, 'state/http.json'), 'utf8')) as Record<string, unknown>;
  assert.ok(Object.keys(http).some(u => u.includes('www.shugiin.go.jp')), '情報源の取得は、変化を見る記録に残す');
  assert.deepEqual(Object.keys(http).filter(u => u.includes('www.mof.go.jp')), [], '資料を探して読んだ発表ページは、記録に残さない（ファイルが増えつづけないように）');
  const archive = readFileSync(join(dir, `updates/archive/${today.slice(0, 7)}.json`), 'utf8');
  assert.match(archive, /gaiyo\.pdf/, '資料を付けた項目は、保管用ファイルにも書く');

  // 2回目：一覧が変わらなければ議案は取りに行かないが、段階は記録した法案の項目から合わせつづける
  const again = run(dir, []);
  assert.equal(again.status, 0, again.stdout + again.stderr);
  assert.match(again.stdout, /衆議院 議案情報: 前回から変化なし/);
  assert.match(again.stdout, /○ 発表に付いた資料: 0件を確かめ/);
  const latest2 = JSON.parse(readFileSync(join(dir, 'updates/latest.json'), 'utf8')) as UpdatesFile;
  assert.equal(latest2.items.find(i => i.id === 'curated:vat')!.stage?.label, '参議院で審議中');
  assert.deepEqual(archivedIn(dir, bill.id), [], '陰にしているあいだは、2回目からも、法案の項目を保管用ファイルに書かない');
  assert.deepEqual(latest2.items.find(i => i.id === 'mof:a')!.docs?.length, 1, '資料は引き継ぐ');
});

/** 議案の記録に残した、陰の法案の項目。日付を date にして書き戻す（いつ走らせても、残す期間のうち・過ぎたあとのどちらかに決まるように） */
function hiddenBill(dir: string, date: string): UpdateItem {
  const file = join(dir, 'state/gian.json');
  const gian = JSON.parse(readFileSync(file, 'utf8')) as Record<string, BillState>;
  const bill: UpdateItem = { ...gian['gian:kaku-222-1'].item!, date };
  gian['gian:kaku-222-1'].item = bill;
  writeFileSync(file, JSON.stringify(gian));
  return bill;
}

/** 人が書いた動きが、法案の経過のページに2つ目のリンクで触れているだけになる（法案そのものを書いた動きではなくなる） */
function citeOnly(dir: string): void {
  const vat = (JSON.parse(readFileSync(join(dir, 'updates/curated.json'), 'utf8')) as UpdatesFile).items[0]!;
  writeFileSync(join(dir, 'updates/curated.json'), JSON.stringify({ generatedAt: '', items: [{ ...vat, links: [{ name: '財務省', url: 'https://www.mof.go.jp/vat.html' }, ...vat.links] }] } satisfies UpdatesFile));
}

const listedIn = (dir: string, id: string): UpdateItem | undefined => (JSON.parse(readFileSync(join(dir, 'updates/latest.json'), 'utf8')) as UpdatesFile).items.find(i => i.id === id);
/** 保管用ファイルに書いた、その項目（どの月のファイルにあっても） */
const archivedIn = (dir: string, id: string): UpdateItem[] =>
  readdirSync(join(dir, 'updates/archive')).flatMap(f => (JSON.parse(readFileSync(join(dir, 'updates/archive', f), 'utf8')) as UpdatesFile).items.filter(i => i.id === id));

test('collect：前の回まで人が書いた動きの陰にした法案が陰から出たら、保管用ファイルにも書く（動きが2つ目のリンクで触れているだけになった）', () => {
  // 残す期間のうちなら一覧に戻り、その姿で書く。過ぎていれば一覧から外れ、陰にしていたときの姿で書く（どちらでも、法案の項目がどこかに残る）
  for (const [date, kept] of [[today, true], ['2025-11-11', false]] as const) {
    const dir = setup();
    const first = run(dir, []);
    assert.equal(first.status, 0, first.stdout + first.stderr);
    const bill = hiddenBill(dir, date);
    assert.deepEqual(archivedIn(dir, bill.id), [], '陰にしたときは、保管用ファイルに書かない');
    citeOnly(dir);
    const again = run(dir, []);
    assert.equal(again.status, 0, again.stdout + again.stderr);
    assert.equal((JSON.parse(readFileSync(join(dir, 'state/gian.json'), 'utf8')) as Record<string, BillState>)[bill.id].item, undefined, '議案の記録の項目は消す');
    const listed = listedIn(dir, bill.id);
    assert.equal(!!listed, kept, `${date}: 残す期間のうちなら、一覧に戻る`);
    assert.deepEqual(archivedIn(dir, bill.id), [listed ?? bill], `${date}: 陰から出た法案は、保管用ファイルに書く`);
  }
});

test('collect：rebuild が先に陰から出して一覧に並べた法案も、次の collect で保管用ファイルに書く', () => {
  const dir = setup();
  const first = run(dir, []);
  assert.equal(first.status, 0, first.stdout + first.stderr);
  const bill = hiddenBill(dir, today);
  citeOnly(dir);
  // rebuild は、一覧を作り直すだけ（議案の記録も保管用ファイルも書かない）。法案は、もう陰にならないので一覧に並ぶ
  const rebuilt = spawnSync(process.execPath, ['--import', OFFLINE, CLI, 'rebuild'], { encoding: 'utf8', timeout: 60_000, env: { ...process.env, YUKUE_DATA_DIR: dir, ANTHROPIC_API_KEY: '', GITHUB_STEP_SUMMARY: '' } });
  assert.equal(rebuilt.status, 0, rebuilt.stdout + rebuilt.stderr);
  assert.ok(listedIn(dir, bill.id), 'rebuild が、法案を一覧に並べる');
  assert.deepEqual(archivedIn(dir, bill.id), [], 'rebuild は、保管用ファイルを書かない');
  assert.ok((JSON.parse(readFileSync(join(dir, 'state/gian.json'), 'utf8')) as Record<string, BillState>)[bill.id].item, 'rebuild は、議案の記録の項目を残す');
  const again = run(dir, []);
  assert.equal(again.status, 0, again.stdout + again.stderr);
  assert.equal((JSON.parse(readFileSync(join(dir, 'state/gian.json'), 'utf8')) as Record<string, BillState>)[bill.id].item, undefined);
  const listed = listedIn(dir, bill.id);
  assert.ok(listed);
  // 前回の一覧にある法案も、陰から出たと数える（数えないと、議案の記録の項目を消したのに、保管用ファイルにも書かない）
  assert.deepEqual(archivedIn(dir, bill.id), [listed], '陰から出た法案は、保管用ファイルに書く');
});

test('collect のあとの reclassify --check：同じ法案を指す人が書いた動きが2つあっても、前に並ぶ動きが2つ目のリンクでその法案に触れていても、集めた一覧のまま通る', () => {
  const dir = setup();
  const list = JSON.parse(readFileSync(join(dir, 'updates/latest.json'), 'utf8')) as UpdatesFile;
  const vat = list.items.find(i => i.id === 'curated:vat')!;
  // 法案そのものを書いた動きが2つ（最初のリンクが経過のページ）。前に、同じページに2つ目のリンクで触れているだけの動き
  const cites = item({ id: 'curated:hosei', sourceId: 'curated', enriched: 'curated', importance: 70, title: '補正予算と、関連の法案', stage: stageOf('budget', 1), links: [{ name: '財務省', url: 'https://www.mof.go.jp/hosei.html' }, { name: '関連の法案', url: VAT }] });
  const shien = { ...vat, id: 'curated:vat-shien', title: '支援金の法案、衆議院で審議中', stage: stageOf('tax', 3) };
  const curated = [cites, vat, shien];
  writeFileSync(join(dir, 'updates/curated.json'), JSON.stringify({ generatedAt: '', items: curated } satisfies UpdatesFile));
  writeFileSync(join(dir, 'updates/latest.json'), JSON.stringify({ generatedAt: '', items: [...curated, ...list.items.filter(i => i.sourceId !== 'curated')] } satisfies UpdatesFile));
  const r = run(dir, []);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const by = new Map((JSON.parse(readFileSync(join(dir, 'updates/latest.json'), 'utf8')) as UpdatesFile).items.map(i => [i.id, i] as const));
  const bill = JSON.parse(readFileSync(join(dir, 'state/gian.json'), 'utf8'))['gian:kaku-222-1'].item as UpdateItem;
  assert.equal(bill.stage?.label, '参議院で審議中');
  // どちらの動きも、法案の実際の経過より前のまま（「要望」と、国会審議の中の「衆議院で審議中」）：写しは、法案の題と説明
  assert.deepEqual([by.get('curated:vat')!.title, by.get('curated:vat')!.stage?.label], [bill.title, '参議院で審議中']);
  assert.deepEqual([by.get('curated:vat-shien')!.title, by.get('curated:vat-shien')!.stage?.label], [bill.title, '参議院で審議中'], '前は、前に並ぶ動きが法案に触れているので、どちらの動きも人が書いたまま残った');
  assert.deepEqual(by.get('curated:hosei'), cites, '触れているだけの動きは、人が書いたまま');
  assert.equal(by.has('gian:kaku-222-1'), false);
  // 案件も同じ選び方：法案の案件の動きには、法案そのものを書いた動きだけを入れる（前は、触れているだけの動きも入れた）
  const matters = JSON.parse(readFileSync(join(dir, 'matters.json'), 'utf8')) as MattersFile;
  assert.deepEqual(matters.items.find(m => m.id === 'gian:kaku-222-1')?.updateIds.filter(id => id.startsWith('curated:')).sort(), ['curated:vat', 'curated:vat-shien']);
  // 集めた一覧を、そのまま確かめる（CI と同じ）：写しは curated.json と法案の項目から作り直したものと同じ。前のままの動きは、△で挙げる（終了コードは変えない）
  const check = spawnSync(process.execPath, [CLI, 'reclassify', '--check'], { encoding: 'utf8', env: { ...process.env, YUKUE_DATA_DIR: dir, GITHUB_ACTIONS: '' } });
  assert.equal(check.status, 0, check.stdout + check.stderr);
  assert.match(check.stdout, /人が書いた動きの写しも、updates\/curated\.json と同じです/);
  assert.doesNotMatch(check.stdout, /人が書いた動き（updates\/curated\.json）の写しが\d+件変わります/);
  assert.deepEqual(check.stdout.match(/△ 人が書いた動き (\S+?)「/g), ['△ 人が書いた動き curated:vat「', '△ 人が書いた動き curated:vat-shien「']);
});

test('collect：前回までの一覧にも、いまの分類の規則を当て直す（通信はしない。採択のあとの手続きは外す）', () => {
  const dir = setup();
  const list = JSON.parse(readFileSync(join(dir, 'updates/latest.json'), 'utf8')) as UpdatesFile;
  // 以前の規則で「公募中の補助金」にしていた表彰の募集と、以前の書き方の Jグランツの項目
  const award = item({ id: 'mof:c', title: '【募集開始!】米粉の優良な取組を発掘・表彰する新たなアワードを創設', type: 'grant', theme: 'industry', stage: stageOf('grant', 1), importance: 44 });
  const grant = (id: string, title: string) => item({
    id: `jgrants:${id}`, type: 'grant', theme: 'industry', title: `${title}、受付中`, originalTitle: title, summary: 'Jグランツで申請を受け付けています。締切は2月28日。対象地域：全国。',
    ministry: 'Jグランツ掲載', stage: stageOf('grant', 1), deadline: '2027-02-28', links: [{ name: 'Jグランツ', url: `https://www.jgrants-portal.go.jp/subsidy/${id}` }], sourceId: 'jgrants', importance: 50
  });
  list.items.push(award, grant('a0W1', '令和6年度補正予算 商用車等の電動化促進事業'), grant('a0W2', '［第十回］事業再構築補助金（交付申請等）'));
  writeFileSync(join(dir, 'updates/latest.json'), JSON.stringify(list));
  const r = run(dir, []);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /○ 前回までの一覧に規則を当て直し: 2件を直し、1件を外しました/);
  const by = new Map((JSON.parse(readFileSync(join(dir, 'updates/latest.json'), 'utf8')) as UpdatesFile).items.map(i => [i.id, i] as const));
  assert.deepEqual([by.get('mof:c')!.type, by.get('mof:c')!.stage], ['news', undefined]);
  assert.deepEqual([by.get('jgrants:a0W1')!.title, by.get('jgrants:a0W1')!.summary], ['令和6年度補正予算 商用車等の電動化促進事業', 'Jグランツに掲載された補助金です。締切は2027年2月28日（日）です。対象地域は全国です。']);
  assert.equal(by.has('jgrants:a0W2'), false);
  const archive = readFileSync(join(dir, `updates/archive/${today.slice(0, 7)}.json`), 'utf8');
  assert.match(archive, /Jグランツに掲載された補助金です。/, '当て直した項目は、保管用ファイルにも最後の姿で書く');
});

test('collect：Jグランツの公式の説明で受付の終わりが分かったら、一覧から外れた項目（保管用ファイル）もそろえる。集めたあとも reclassify --check は通る', () => {
  const dir = setup();
  const at = (days: number, time: string) => `${addDays(today, days)}T${time}:00.000Z`;
  const row = (id: string, title: string) => ({ id, title, target_area_search: '全国', subsidy_max_limit: 5_000_000, acceptance_start_datetime: at(-60, '00:00'), acceptance_end_datetime: at(90, '08:00') });
  const list = [row('a0Wover', '省エネ設備導入補助金'), row('a0Wdue', '人材の育成の助成金'), row('a0Wopen', '販路開拓の支援事業')];
  const early = addDays(today, 30);
  const [y, m, d] = early.split('-').map(Number) as [number, number, number];
  const details = { a0Wover: '予算の上限に達したため、受付を終了しました。', a0Wdue: `申請期限：令和${y - 2018}年${m}月${d}日`, a0Wopen: '販路の開拓を助けます。' };
  writeFileSync(join(dir, 'offline-jgrants.json'), JSON.stringify({ list, details }));
  // どれも、前に「動き」に出して、いまは一覧から外れた窓口。a0Wgone は、補助金の一覧からも消えている
  const old = new Date(Date.now() - 50 * 86_400_000);
  const items = [...list, row('a0Wgone', '前に受け付けていた補助金')].map(r => grantToItem(grantFromApi(r)!, old));
  mkdirSync(join(dir, 'updates/archive'), { recursive: true });
  const file = join(dir, `updates/archive/${items[0]!.date.slice(0, 7)}.json`);
  writeFileSync(file, JSON.stringify({ generatedAt: old.toISOString(), items } satisfies UpdatesFile));
  writeFileSync(join(dir, 'state/seen.json'), JSON.stringify(Object.fromEntries(items.map(i => [i.id, i.firstSeen]))));
  const collected = spawnSync(process.execPath, ['--import', OFFLINE, CLI, 'collect', '--only', 'jgrants'], {
    encoding: 'utf8', timeout: 60_000,
    env: { ...process.env, YUKUE_DATA_DIR: dir, ANTHROPIC_API_KEY: '', YUKUE_MIN_INTERVAL_MS: '500', GITHUB_STEP_SUMMARY: '', OFFLINE_JGRANTS: join(dir, 'offline-jgrants.json') }
  });
  assert.equal(collected.status, 0, collected.stdout + collected.stderr);
  const grants = (JSON.parse(readFileSync(join(dir, 'programs/jgrants.json'), 'utf8')) as JGrantsFile).items;
  assert.deepEqual(grants.map(g => [g.id, g.end, g.procedure ?? false]).sort(), [['a0Wdue', early, false], ['a0Wopen', addDays(today, 90), false], ['a0Wover', addDays(today, 90), true]]);
  const kept = (JSON.parse(readFileSync(file, 'utf8')) as UpdatesFile).items;
  assert.deepEqual(kept.map(i => [i.id, i.stage?.label, i.deadline, i.deadlineTime]), [
    ['jgrants:a0Wover', undefined, undefined, undefined],
    ['jgrants:a0Wdue', '公募中', early, undefined],
    ['jgrants:a0Wopen', '公募中', addDays(today, 90), '17:00'],
    ['jgrants:a0Wgone', '公募中', addDays(today, 90), '17:00']
  ]);
  assert.match(kept[0]!.summary, /新しい申請を受け付けていない窓口です。/);
  assert.deepEqual(kept.slice(2), items.slice(2), '変わらない窓口と、補助金の一覧から消えた窓口の項目は、そのまま');
  const check = spawnSync(process.execPath, [CLI, 'reclassify', '--check'], { encoding: 'utf8', env: { ...process.env, YUKUE_DATA_DIR: dir } });
  assert.equal(check.status, 0, check.stdout + check.stderr);
});

test('collect --dry-run：何も書き出さない', () => {
  const dir = setup();
  const before = readFileSync(join(dir, 'updates/latest.json'), 'utf8');
  const r = run(dir, ['--dry-run']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /--dry-run のため、書き出していません/);
  assert.equal(readFileSync(join(dir, 'updates/latest.json'), 'utf8'), before);
  assert.equal(existsSync(join(dir, 'matters.json')), false);
  assert.equal(existsSync(join(dir, 'state/gian.json')), false);
});

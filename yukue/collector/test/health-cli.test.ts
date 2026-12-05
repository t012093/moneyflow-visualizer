import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Briefing, JGrantsFile, RunReport, SourceStatus, UpdateItem, UpdatesFile } from '../../shared/types.ts';
import { stageOf } from '../src/classify.ts';
import { allSources, classifyDefs, LIST_PAGES, RSS_FEEDS } from '../src/sources/registry.ts';
import { buildBriefing, mergeReportSources, mergeUpdates, reclassify, syncCurated, trackHealth, type HealthState } from '../src/store.ts';

const NOW = new Date('2026-11-24T16:00:00Z');
const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));

function status(over: Partial<SourceStatus> & { id: string }): SourceStatus {
  return { name: over.id, kind: 'rss', url: `https://example.go.jp/${over.id}.xml`, ok: true, fetched: 1, added: 0, ms: 10, ...over };
}

/** 一時フォルダーをデータの置き場にして、コマンドを実行する。通信はしない命令だけを試す。 */
function runCli(args: string[], report?: RunReport, env: Record<string, string> = {}, latest?: UpdatesFile, grants?: JGrantsFile, curated?: UpdatesFile, briefing?: Briefing) {
  const dir = mkdtempSync(join(tmpdir(), 'yukue-cli-'));
  if (briefing) writeFileSync(join(dir, 'briefing.json'), JSON.stringify(briefing));
  if (curated) {
    mkdirSync(join(dir, 'updates'), { recursive: true });
    writeFileSync(join(dir, 'updates/curated.json'), JSON.stringify(curated));
  }
  if (grants) {
    mkdirSync(join(dir, 'programs'), { recursive: true });
    writeFileSync(join(dir, 'programs/jgrants.json'), JSON.stringify(grants));
  }
  if (report) {
    mkdirSync(join(dir, 'runs'), { recursive: true });
    writeFileSync(join(dir, 'runs/latest.json'), JSON.stringify(report));
  }
  if (latest) {
    mkdirSync(join(dir, 'updates'), { recursive: true });
    writeFileSync(join(dir, 'updates/latest.json'), JSON.stringify(latest));
  }
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { ...process.env, YUKUE_DATA_DIR: dir, ...env } });
  return { code: r.status, out: r.stdout + r.stderr, dir };
}

function item(over: Partial<UpdateItem> & { id: string }): UpdateItem {
  return {
    date: '2026-11-24', type: 'news', theme: 'other', title: over.id, summary: '', ministry: '総務省',
    links: [{ name: '総務省', url: `https://www.soumu.go.jp/${over.id}.html` }], sourceId: 'soumu',
    firstSeen: '2026-11-24T00:00:00.000Z', importance: 30, enriched: 'rules', ...over
  };
}

const report = (sources: SourceStatus[]): RunReport => ({ startedAt: NOW.toISOString(), finishedAt: NOW.toISOString(), sources, totals: { fetched: 0, added: 0, items: 0 } });

test('調子の記録：失敗は数え、成功で0に戻り、最後に成功した日時は失敗しても残る', () => {
  const health: HealthState = {};
  assert.deepEqual(trackHealth(health, 'mof', false, NOW), { failures: 1 });
  assert.deepEqual(trackHealth(health, 'mof', false, NOW), { failures: 2 });
  assert.deepEqual(trackHealth(health, 'mof', true, NOW), { failures: 0, lastOk: NOW.toISOString() });
  const later = new Date(NOW.getTime() + 86_400_000);
  assert.deepEqual(trackHealth(health, 'mof', false, later), { failures: 1, lastOk: NOW.toISOString() });
  assert.deepEqual(health, { mof: { failures: 1, lastOk: NOW.toISOString() } });
});

test('実行の記録：一部だけ実行しても、ほかの情報源の前回の記録は残り、登録から外したものは消える', () => {
  const prev = report([status({ id: 'mof', fetched: 100 }), status({ id: 'mhlw', fetched: 50 }), status({ id: 'gone' })]);
  const merged = mergeReportSources(prev, ['kantei', 'mof', 'mhlw'], [status({ id: 'mof', ok: false, fetched: 0, error: 'HTTP 503' })]);
  assert.deepEqual(merged.map(s => [s.id, s.ok, s.fetched]), [['mof', false, 0], ['mhlw', true, 50]]);
  assert.deepEqual(mergeReportSources(null, ['mof'], [status({ id: 'mof' })]).map(s => s.id), ['mof']);
});

test('health：続けて失敗している情報源があると、終了コード1で知らせる', () => {
  const failing = report([status({ id: 'mof' }), status({ id: 'pubcomment', name: 'e-Gov パブリック・コメント', ok: false, error: 'HTTP 403', failures: 6, lastOk: '2026-11-20T21:17:00.000Z' })]);
  const bad = runCli(['health'], failing);
  assert.equal(bad.code, 1);
  assert.match(bad.out, /e-Gov パブリック・コメント: 6回続けて失敗（HTTP 403）／最後に成功したのは 2026-11-21/);
  assert.match(bad.out, /6回以上続けて失敗しています/);
  // まだ回数が少ないうちは、知らせるだけで失敗にはしない
  const early = runCli(['health', '--max-failures', '7'], failing);
  assert.equal(early.code, 0);
  assert.match(early.out, /7回以上続けて失敗している情報源はありません/);
});

test('health：すべて取得できていれば0、記録がなければ1、回数の指定がおかしければ2', () => {
  const ok = runCli(['health'], report([status({ id: 'mof' })]));
  assert.equal(ok.code, 0);
  assert.match(ok.out, /すべての情報源が、前回の実行で取得できています/);
  assert.equal(runCli(['health']).code, 1);
  assert.equal(runCli(['health', '--max-failures', '0'], report([status({ id: 'mof' })])).code, 2);
});

test('設定：空の環境変数は未設定として扱い、短すぎる取得間隔は受け付けない', () => {
  const blank = runCli(['sources'], undefined, { YUKUE_USER_AGENT: '', YUKUE_MIN_INTERVAL_MS: ' ', YUKUE_MODEL: '', YUKUE_ENRICH_LIMIT: '' });
  assert.equal(blank.code, 0);
  assert.match(blank.out, /^kantei\s+rss/m);
  const tooFast = runCli(['sources'], undefined, { YUKUE_MIN_INTERVAL_MS: '0' });
  assert.notEqual(tooFast.code, 0);
  assert.match(tooFast.out, /YUKUE_MIN_INTERVAL_MS は 500 以上の数で指定してください/);
});

test('知らないコマンドは、使い方を出して終了コード2', () => {
  const r = runCli(['fetch-everything']);
  assert.equal(r.code, 2);
  assert.match(r.out, /知らないコマンドです: fetch-everything/);
});

test('登録してある情報源：IDは重ならず、どれも https で、発表元の名前がある', () => {
  const sources = allSources();
  assert.equal(new Set(sources.map(s => s.id)).size, sources.length);
  assert.ok(sources.every(s => s.url.startsWith('https://') && s.name));
  assert.ok([...RSS_FEEDS, ...LIST_PAGES].every(d => d.ministry && /^[a-z]+$/.test(d.id)));
  assert.ok(LIST_PAGES.every(d => (d.more ?? []).every(u => new URL(u).origin === new URL(d.url).origin)), '続きのページは同じサイトの中');
  assert.deepEqual([...classifyDefs().keys()].sort(), [...RSS_FEEDS, ...LIST_PAGES].map(d => d.id).sort());
});

test('分類の当て直し：規則で分類した収集分だけを直し、人やAIが整えたもの・専用の読み方をするものは触らない', () => {
  const wrong = item({ id: 'soumu:a', title: '情報通信審議会の公募委員の募集について', type: 'grant', theme: 'industry', stage: stageOf('grant', 1), importance: 44 });
  const ai = item({ id: 'soumu:b', title: 'やさしく直した題', originalTitle: '情報通信審議会の公募委員の募集について', type: 'grant', enriched: 'ai' });
  const bill = item({ id: 'gian:kaku-222-1', sourceId: 'shugiin', title: '消費税法の一部を改正する法律案', type: 'tax', stage: stageOf('tax', 3, '参議院で審議中') });
  const fine = item({ id: 'soumu:c', title: '令和8年度補正予算（第2号）の概要', type: 'budget', theme: 'whole' });
  const r = reclassify([wrong, ai, bill, fine], classifyDefs());
  assert.deepEqual(r.changed.map(i => i.id).sort(), ['soumu:a', 'soumu:c']);
  const fixed = r.items[0];
  // 委員の公募は、制度がいまどの段階かを言っていないので、段階なし（前は、分からないときの代わりに「検討」を付けていた）
  assert.deepEqual([fixed.type, fixed.theme, fixed.stage?.label], ['system', 'local', undefined]);
  assert.equal(r.items[1], ai);
  assert.equal(r.items[2], bill);
  assert.ok(r.items[3].importance > fine.importance, '重要度も規則どおりに付け直す');
  // 2回目は、もう変わるものがない
  assert.deepEqual(reclassify(r.items, classifyDefs()).changed, []);
});

test('分類の当て直し：成立・公布した議案で、題が「…法案」のまま保存されているものは、法律の名前に直す', () => {
  const name = '特定貨物保険契約及び特定船舶保険契約の履行の確保に関する特別措置法';
  const bill = (over: Partial<UpdateItem>) => item({ id: 'gian:kaku-222-12', sourceId: 'shugiin', type: 'law', title: `${name}案`, stage: stageOf('law', 3, '成立'), ...over });
  const passed = bill({});
  const promulgated = bill({ id: 'gian:kaku-222-13', stage: stageOf('law', 4, '公布') });
  const pending = bill({ id: 'gian:kaku-222-14', stage: stageOf('law', 2, '参議院で審議中') });
  const failed = bill({ id: 'gian:kaku-222-15', stage: stageOf('law', 2, '不成立') });
  const ai = bill({ id: 'gian:kaku-222-16', enriched: 'ai', title: '船の保険を国が支える法律が成立', originalTitle: `${name}案` });
  const already = bill({ id: 'gian:kaku-222-17', title: name, originalTitle: `${name}案` });
  const r = reclassify([passed, promulgated, pending, failed, ai, already], classifyDefs());
  assert.deepEqual(r.changed.map(i => i.id), ['gian:kaku-222-12', 'gian:kaku-222-13']);
  // 集め直したときと同じ形：題は法律の名前、もとの題は originalTitle に残す
  assert.deepEqual(r.items[0], { ...passed, title: name, originalTitle: `${name}案` });
  assert.deepEqual(r.items[1], { ...promulgated, title: name, originalTitle: `${name}案` });
  assert.deepEqual([r.items[2], r.items[3], r.items[4], r.items[5]], [pending, failed, ai, already], '審議中・成立しなかったもの・AIが整えたもの・直してあるものは、そのまま');
  assert.deepEqual(r.removed, []);
  assert.deepEqual(reclassify(r.items, classifyDefs()).changed, [], '2回目は、もう変わるものがない');
});

test('reclassify：通信をせずに一覧へ当て直し、--dry-run では書き出さない', () => {
  const latest: UpdatesFile = { generatedAt: '2026-11-24T22:00:00.000Z', items: [item({ id: 'soumu:a', title: '情報通信審議会の公募委員の募集について', type: 'grant', theme: 'industry', stage: stageOf('grant', 1), importance: 44 })] };
  const dry = runCli(['reclassify', '--dry-run'], undefined, {}, latest);
  assert.equal(dry.code, 0);
  assert.match(dry.out, /1件の分類が変わりました（全1件）/);
  assert.equal((JSON.parse(readFileSync(join(dry.dir, 'updates/latest.json'), 'utf8')) as UpdatesFile).items[0].type, 'grant');
  const real = runCli(['reclassify'], undefined, {}, latest);
  const written = JSON.parse(readFileSync(join(real.dir, 'updates/latest.json'), 'utf8')) as UpdatesFile;
  assert.deepEqual([written.items[0].type, written.generatedAt], ['system', latest.generatedAt]);
  assert.equal(runCli(['reclassify']).code, 1, '一覧がなければ失敗');
});

// 以前の決まりで作った、Jグランツとパブリック・コメントの項目（programs/jgrants.json と updates/latest.json に実際にあった形）
const oldGrant = (id: string, title: string, deadline: string): UpdateItem => item({
  id: `jgrants:${id}`, date: '2026-11-25', type: 'grant', theme: 'industry', title: `${title}、受付中`, originalTitle: title,
  summary: `Jグランツで申請を受け付けています。締切は${Number(deadline.slice(5, 7))}月${Number(deadline.slice(8))}日。対象地域：全国。`,
  ministry: 'Jグランツ掲載', amount: '上限 5億円', stage: stageOf('grant', 1), deadline,
  links: [{ name: 'Jグランツ', url: `https://www.jgrants-portal.go.jp/subsidy/${id}` }], sourceId: 'jgrants', importance: 50
});
const oldCase = item({
  id: 'pubcomment:145210800', date: '2026-11-21', type: 'system', theme: 'other', title: '意見募集 － 自律型海上無線機器',
  summary: '意見を募集しています。締切は12月21日。分野：電気通信。', stage: stageOf('system', 1), deadline: '2026-12-21',
  links: [{ name: 'e-Gov パブリック・コメント', url: 'https://public-comment.e-gov.go.jp/pcm/detail?CLASSNAME=PCMMSTDETAIL&id=145210800&Mode=0' }], sourceId: 'pubcomment'
});

test('分類の当て直し：Jグランツとパブリック・コメントの項目も、残っている値から作り直し、採択のあとの手続きは外す', () => {
  const procedure = oldGrant('a0W5h00000GMgXBEA1', '［第十回］事業再構築補助金（交付申請等）', '2031-01-21');
  const call = oldGrant('a0WJ200000CDL8JMAX', '令和6年度補正予算 商用車等の電動化促進事業', '2027-02-28');
  const r = reclassify([procedure, call, oldCase], classifyDefs());
  assert.deepEqual(r.removed.map(i => i.id), [procedure.id]);
  assert.deepEqual(r.items.map(i => i.id), [call.id, oldCase.id]);
  const [g, c] = r.items;
  assert.deepEqual([g.title, g.summary, g.deadline, g.amount, g.stage?.label, g.firstSeen, g.date], ['令和6年度補正予算 商用車等の電動化促進事業', 'Jグランツに掲載された補助金です。締切は2027年2月28日。対象地域：全国。', '2027-02-28', '上限 5億円', '公募中', call.firstSeen, call.date]);
  assert.equal('originalTitle' in g, false);
  assert.equal(c.summary, '意見募集（パブリック・コメント）の案件です。締切は2026年12月21日。分野：電気通信。');
  assert.equal(c.title, oldCase.title);
  // 2回目は、もう変わるものがない
  const again = reclassify(r.items, classifyDefs());
  assert.deepEqual([again.changed, again.removed], [[], []]);
  // 人やAIが整えた項目は、手続きなら外すが、文は書き換えない
  const ai = { ...call, title: 'やさしく直した題', summary: 'AIが書いた説明', enriched: 'ai' as const };
  assert.equal(reclassify([ai], classifyDefs()).items[0], ai);
  assert.deepEqual(reclassify([{ ...procedure, enriched: 'ai' }], classifyDefs()).removed.map(i => i.id), [procedure.id]);
});

test('reclassify --check：保存した一覧と補助金の印が、いまの規則と合っていなければ終了コード1で知らせ、書き出さない', () => {
  const stale: UpdatesFile = { generatedAt: '2026-11-24T22:00:00.000Z', items: [oldGrant('a0W5h00000GMgXBEA1', '［第十回］事業再構築補助金（交付申請等）', '2031-01-21'), oldCase] };
  const grants: JGrantsFile = { generatedAt: '2026-11-24T22:00:00.000Z', items: [{ id: 'a0W5h00000GMgXBEA1', title: '［第十回］事業再構築補助金（交付申請等）', area: '全国', maxAmount: 500_000_000, start: '2023-09-22', end: '2031-01-21', employees: null, url: 'https://www.jgrants-portal.go.jp/subsidy/a0W5h00000GMgXBEA1' }] };
  const check = runCli(['reclassify', '--check'], undefined, {}, stale, grants);
  assert.equal(check.code, 1, check.out);
  assert.match(check.out, /1件の分類が変わりました（全2件）/);
  assert.match(check.out, /1件は、いまの規則では一覧に載せないので外します/);
  assert.match(check.out, /採択のあとの手続きの印が1件変わります/);
  assert.deepEqual(JSON.parse(readFileSync(join(check.dir, 'updates/latest.json'), 'utf8')), stale, '--check では書き出さない');
  // 当て直したあとは、--check が通る
  const real = runCli(['reclassify'], undefined, {}, stale, grants);
  assert.equal(real.code, 0, real.out);
  const written = JSON.parse(readFileSync(join(real.dir, 'updates/latest.json'), 'utf8')) as UpdatesFile;
  assert.deepEqual(written.items.map(i => i.id), ['pubcomment:145210800']);
  assert.equal((JSON.parse(readFileSync(join(real.dir, 'programs/jgrants.json'), 'utf8')) as JGrantsFile).items[0].procedure, true);
  const after = spawnSync(process.execPath, [CLI, 'reclassify', '--check'], { encoding: 'utf8', env: { ...process.env, YUKUE_DATA_DIR: real.dir } });
  assert.equal(after.status, 0, after.stdout + after.stderr);
  assert.match(after.stdout, /いまの分類の規則と合っています/);
  // 3件のまとめは、作った日のままで選び直す（当て直しで日付が進んで、空にならない）
  const briefing = JSON.parse(readFileSync(join(real.dir, 'briefing.json'), 'utf8')) as { date: string };
  assert.equal(briefing.date, '2026-11-25');
});

test('reclassify：月ごとの保管用ファイルの、一覧から外れた項目にも当て直し、--check はずれた保管用ファイルも知らせる', () => {
  const fine = reclassify([item({ id: 'soumu:fine', title: '情報通信審議会の公募委員の募集について' })], classifyDefs()).items[0]!;
  const latest: UpdatesFile = { generatedAt: '2026-11-24T22:00:00.000Z', items: [fine] };
  const setup = runCli(['reclassify', '--check'], undefined, {}, latest);
  assert.equal(setup.code, 0, setup.out);
  // 一覧から外れた、前の決まりの項目（審議会の議事録に「国会審議」）と、いまの規則では一覧に載せない手続きの項目
  const stale = item({ id: 'mof:old', sourceId: 'mof', ministry: '財務省', date: '2026-10-06', title: '関税・外国為替等審議会 関税分科会（令和8年10月6日開催）議事録', type: 'tax', theme: 'whole', stage: stageOf('tax', 3), importance: 15, noise: true });
  const procedure = oldGrant('a0W5h00000GMgXBEA1', '［第十回］事業再構築補助金（交付申請等）', '2031-01-21');
  const archive: UpdatesFile = { generatedAt: '2026-10-07T00:00:00.000Z', items: [stale, procedure] };
  mkdirSync(join(setup.dir, 'updates/archive'), { recursive: true });
  writeFileSync(join(setup.dir, 'updates/archive/2026-10.json'), JSON.stringify(archive));
  const run = (...args: string[]) => spawnSync(process.execPath, [CLI, 'reclassify', ...args], { encoding: 'utf8', env: { ...process.env, YUKUE_DATA_DIR: setup.dir } });
  const check = run('--check');
  assert.equal(check.status, 1, check.stdout + check.stderr);
  assert.match(check.stdout, /保管用ファイル（updates\/archive）で、1件の分類が変わります（一覧にない項目は1件）/);
  assert.deepEqual(JSON.parse(readFileSync(join(setup.dir, 'updates/archive/2026-10.json'), 'utf8')), archive, '--check では書き出さない');
  assert.equal(run().status, 0);
  const written = JSON.parse(readFileSync(join(setup.dir, 'updates/archive/2026-10.json'), 'utf8')) as UpdatesFile;
  assert.equal(written.generatedAt, archive.generatedAt, '当て直しは集め直したのではないので、作成日時を進めない');
  assert.deepEqual(written.items.map(i => [i.id, i.stage?.label ?? null]), [[stale.id, null], [procedure.id, '公募中']], '審議会の「審議」は国会の審議ではない。一覧に載せない項目も、保管用からは外さず、そのまま残す');
  assert.deepEqual(JSON.parse(readFileSync(join(setup.dir, 'updates/latest.json'), 'utf8')), latest, '一覧は変わらない');
  const after = run('--check');
  assert.equal(after.status, 0, after.stdout + after.stderr);
});

/* ---------- 人が書いた動きの写し ---------- */

const hand = (over: Partial<UpdateItem> & { id: string }): UpdateItem => item({
  sourceId: 'curated', enriched: 'curated', ministry: 'こども家庭庁', importance: 58, firstSeen: '2026-11-24T09:00:00.000Z',
  links: [{ name: 'e-Gov パブリック・コメント', url: `https://public-comment.e-gov.go.jp/pcm/detail?id=${over.id}` }], ...over
});

test('人が書いた動きの写し：curated.json を直すと、一覧の中の写しだけが入れかわり、ほかの項目と並びは動かない', () => {
  const old = hand({ id: 'curated:boshi', date: '2026-11-19', type: 'system', title: '様式改正、意見を募集中', summary: '12月18日まで意見を募集している。', stage: stageOf('system', 1), deadline: '2026-12-18' });
  const fixed = { ...old, title: '様式改正案への意見募集', summary: '意見募集の締切は2026年12月18日。' };
  const a = item({ id: 'soumu:a', date: '2026-11-25' });
  const b = item({ id: 'soumu:b', date: '2026-11-10' });
  // 保存してある並びは、新しい順でなくても、そのまま保つ（写しは、もとの位置で入れかえる）
  const list = [b, old, a];
  const r = syncCurated(list, [fixed]);
  assert.deepEqual(r.items, [b, fixed, a]);
  assert.deepEqual([r.changed, r.removed], [[fixed], []]);
  assert.equal(r.items[2], a, '集めた項目は、同じものをそのまま返す');
  // 2回目は、もう変わるものがなく、配列もそのまま
  const again = syncCurated(r.items, [fixed]);
  assert.equal(again.items, r.items);
  assert.deepEqual([again.changed, again.removed], [[], []]);
});

test('人が書いた動きの写し：消した項目は外し、足した項目は新しい順の位置に入れる', () => {
  const gone = hand({ id: 'curated:gone', date: '2026-11-20' });
  const kept = hand({ id: 'curated:kept', date: '2026-11-18' });
  const added = hand({ id: 'curated:new', date: '2026-11-22' });
  const a = item({ id: 'soumu:a', date: '2026-11-25' });
  const b = item({ id: 'soumu:b', date: '2026-11-21' });
  const c = item({ id: 'soumu:c', date: '2026-11-10' });
  const r = syncCurated([a, b, gone, kept, c], [kept, added]);
  assert.deepEqual(r.items.map(i => i.id), ['soumu:a', 'curated:new', 'soumu:b', 'curated:kept', 'soumu:c']);
  assert.deepEqual([r.changed.map(i => i.id), r.removed.map(i => i.id)], [['curated:new'], ['curated:gone']]);
  // いちばん古い項目は、最後に入る
  assert.deepEqual(syncCurated([a], [hand({ id: 'curated:old', date: '2026-10-01' })]).items.map(i => i.id), ['soumu:a', 'curated:old']);
});

test('人が書いた動きの写し：法案を指す動きの段階は、実際の経過に合わせたものを保つ（文は curated.json のとおりに）', () => {
  const keika = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE342E.htm';
  const law = hand({ id: 'curated:vat', date: '2026-11-06', type: 'tax', title: '消費税率を下げる法案', stage: stageOf('tax', 3), links: [{ name: '衆議院 議案経過', url: keika }] });
  // 収集のとき、同じ経過のページを指す議案の段階が写しに入る（mergeUpdates）
  const bill = item({ id: 'gian:kaku-222-1', sourceId: 'shugiin', date: '2026-11-20', type: 'tax', title: '消費税法の一部を改正する法律案', stage: stageOf('tax', 3, '参議院で審議中'), links: [{ name: '衆議院 議案経過', url: keika }] });
  const merged = mergeUpdates([], [law], [bill], new Date('2026-11-25T00:00:00Z')).items;
  assert.equal(merged.find(i => i.id === 'curated:vat')?.stage?.label, '参議院で審議中');
  // そのあと人が題を直した：題は新しく、段階は実際の経過のまま
  const edited = { ...law, title: '飲食料品の消費税率を1%に下げる法案' };
  const r = syncCurated(merged, [edited]);
  const copy = r.items.find(i => i.id === 'curated:vat');
  assert.deepEqual([copy?.title, copy?.stage?.label], ['飲食料品の消費税率を1%に下げる法案', '参議院で審議中']);
  // 何も直していなければ、写しはそのまま（収集のあとに当て直しても、差が出ない）
  assert.deepEqual(syncCurated(merged, [law]).changed, []);
  // 法案を指さない動きの段階は、curated.json に書いたものにする
  const call = hand({ id: 'curated:boshi', date: '2026-11-19', stage: stageOf('system', 1) });
  const moved = { ...call, stage: stageOf('system', 2) };
  assert.equal(syncCurated([call], [moved]).items[0]?.stage?.index, 2);
});

test('reclassify：人が書いた動きを直したら、--check が知らせ、当て直すと一覧の写しとまとめに映る（集めた日時は進めない）', () => {
  // 3件のまとめに入る日付にしておく（まとめは、作った日までの3日間の動きから選ぶ）
  const old = hand({ id: 'curated:boshi', date: '2026-11-24', type: 'system', theme: 'social', title: '様式改正、意見を募集中', summary: '12月18日まで意見を募集している。', stage: stageOf('system', 1), deadline: '2026-12-18' });
  const fixed = { ...old, title: '様式改正案への意見募集', summary: '意見募集の締切は2026年12月18日。' };
  // 集めた項目は、いまの規則で分類したものにしておく（ここで見るのは、人が書いた動きの写しだけ）
  const other = reclassify([item({ id: 'soumu:c', date: '2026-11-24', title: '令和8年度補正予算（第2号）の概要' })], classifyDefs()).items[0]!;
  const latest: UpdatesFile = { generatedAt: '2026-11-24T22:00:00.000Z', items: [other, old] };
  // 同じなら通る
  const same = runCli(['reclassify', '--check'], undefined, {}, latest, undefined, { generatedAt: '', items: [old] });
  assert.equal(same.code, 0, same.out);
  assert.match(same.out, /人が書いた動きの写しも、updates\/curated\.json と同じです/);
  // ずれていれば、終了コード1で知らせ、書き出さない
  const check = runCli(['reclassify', '--check'], undefined, {}, latest, undefined, { generatedAt: '', items: [fixed] });
  assert.equal(check.code, 1, check.out);
  assert.match(check.out, /人が書いた動き（updates\/curated\.json）の写しが1件変わります/);
  assert.match(check.out, /人が書いた動き（updates\/curated\.json）と合っていません/);
  assert.deepEqual(JSON.parse(readFileSync(join(check.dir, 'updates/latest.json'), 'utf8')), latest, '--check では書き出さない');
  // 当て直す
  const real = runCli(['reclassify'], undefined, {}, latest, undefined, { generatedAt: '', items: [fixed] });
  assert.equal(real.code, 0, real.out);
  const written = JSON.parse(readFileSync(join(real.dir, 'updates/latest.json'), 'utf8')) as UpdatesFile;
  assert.deepEqual(written, { generatedAt: latest.generatedAt, items: [other, fixed] });
  const briefing = JSON.parse(readFileSync(join(real.dir, 'briefing.json'), 'utf8')) as { date: string; items: { id: string; text: string }[] };
  assert.equal(briefing.date, '2026-11-25', '3件のまとめは、作った日のまま');
  assert.deepEqual(briefing.items.find(b => b.id === fixed.id), { id: fixed.id, text: fixed.summary }, 'まとめにも、直した文が入る');
  assert.equal(existsSync(join(real.dir, 'updates/archive')), false, '保管用ファイルには、人が書いた動きを入れない');
  const after = spawnSync(process.execPath, [CLI, 'reclassify', '--check'], { encoding: 'utf8', env: { ...process.env, YUKUE_DATA_DIR: real.dir } });
  assert.equal(after.status, 0, after.stdout + after.stderr);
  // curated.json がないフォルダーでは、写しに触らない
  const none = runCli(['reclassify', '--check'], undefined, {}, latest);
  assert.equal(none.code, 0, none.out);
  assert.doesNotMatch(none.out, /人が書いた動き/);
});

test('reclassify：きょうの3件が、いまの決まりで選び直すと変わるなら、--check が知らせ、当て直すと作った日のままで選び直す', () => {
  // 一覧は、いまの規則で分類したものにしておく（ここで見るのは、3件のまとめだけ）
  const mk = (id: string, title: string) => reclassify([item({ id, date: '2026-11-24', title })], classifyDefs()).items[0]!;
  const items = [
    mk('soumu:a', '令和8年度補正予算（第2号）の概要'),
    mk('soumu:b', '令和8年度補正予算（第2号）の概要（別紙）'),
    mk('soumu:c', '地方税法施行規則の見直しに関する取りまとめ'),
    mk('soumu:d', '電波利用料の改定に関する答申')
  ];
  assert.ok(items.every(i => !i.noise && i.importance >= 45), '4件とも、まとめの候補になる重要度');
  const latest: UpdatesFile = { generatedAt: '2026-11-24T22:00:00.000Z', items };
  // まとめを作ったのは、一覧を最後に書いた時刻より前（日本時間では前の日）。選び直しは、まとめを作った日のままで行う
  const asOf = new Date('2026-11-24T14:30:00.000Z');
  const right = buildBriefing(items, null, asOf);
  assert.equal(right.date, '2026-11-24');
  assert.equal(right.items.length, 3);
  assert.equal(right.items.some(x => x.id === 'soumu:b'), false, '題がほとんど同じ2つ目は、まとめに入らない');
  // 前の決まりで選んだまとめ（同じ知らせが2つ入っている）
  const ranked = [...items].sort((x, y) => y.importance - x.importance);
  const stale: Briefing = { ...right, items: ranked.slice(0, 3).map(i => ({ id: i.id, text: i.summary || i.title })) };
  assert.notDeepEqual(stale.items, right.items);

  const check = runCli(['reclassify', '--check'], undefined, {}, latest, undefined, undefined, stale);
  assert.equal(check.code, 1, check.out);
  assert.match(check.out, /きょうの3件（briefing\.json）が、いまの決まりで選び直すと変わります/);
  assert.deepEqual(JSON.parse(readFileSync(join(check.dir, 'briefing.json'), 'utf8')), stale, '--check では書き出さない');
  const dry = runCli(['reclassify', '--dry-run'], undefined, {}, latest, undefined, undefined, stale);
  assert.equal(dry.code, 0, dry.out);
  assert.deepEqual(JSON.parse(readFileSync(join(dry.dir, 'briefing.json'), 'utf8')), stale, '--dry-run でも書き出さない');

  const real = runCli(['reclassify'], undefined, {}, latest, undefined, undefined, stale);
  assert.equal(real.code, 0, real.out);
  assert.deepEqual(JSON.parse(readFileSync(join(real.dir, 'briefing.json'), 'utf8')), right, '作った日時も日付も、もとのまま');
  assert.equal(readFileSync(join(real.dir, 'updates/latest.json'), 'utf8'), JSON.stringify(latest), '一覧は変わらないので、書き直さない（1字も）');
  assert.equal(existsSync(join(real.dir, 'updates/archive')), false);
  const after = spawnSync(process.execPath, [CLI, 'reclassify', '--check'], { encoding: 'utf8', env: { ...process.env, YUKUE_DATA_DIR: real.dir } });
  assert.equal(after.status, 0, after.stdout + after.stderr);
  assert.match(after.stdout, /きょうの3件も、いまの決まりで選んだものと同じです/);

  // 人が書いた当日分のまとめは、選び直さない。まとめのファイルがなければ、まとめのことは言わない
  const hand: Briefing = { date: '2026-11-24', generatedAt: '2026-11-24T14:30:00.000Z', method: 'curated', items: [{ id: 'soumu:d', text: '人が書いた' }] };
  const kept = runCli(['reclassify'], undefined, {}, latest, undefined, undefined, hand);
  assert.equal(kept.code, 0, kept.out);
  assert.deepEqual(JSON.parse(readFileSync(join(kept.dir, 'briefing.json'), 'utf8')), hand);
  assert.equal(runCli(['reclassify', '--check'], undefined, {}, latest, undefined, undefined, hand).code, 0);
  for (const args of [['reclassify', '--check'], ['reclassify']]) {
    const none = runCli(args, undefined, {}, latest);
    assert.equal(none.code, 0, none.out);
    assert.doesNotMatch(none.out, /きょうの3件/);
    assert.equal(existsSync(join(none.dir, 'briefing.json')), false, '一覧が変わらなければ、まとめのファイルを新しく作らない');
  }
});

test('実際のデータ：一覧の中の人が書いた動きは、curated.json と同じ（段階のほかは1字もちがわない）', () => {
  const dir = fileURLToPath(new URL('../../data/updates/', import.meta.url));
  const latest = JSON.parse(readFileSync(join(dir, 'latest.json'), 'utf8')) as UpdatesFile;
  const curated = JSON.parse(readFileSync(join(dir, 'curated.json'), 'utf8')) as UpdatesFile;
  const r = syncCurated(latest.items, curated.items);
  assert.deepEqual([r.changed.map(i => i.id), r.removed.map(i => i.id)], [[], []], 'ずれていたら、yukue/collector で `node src/cli.ts reclassify` を実行する');
  assert.equal(latest.items.filter(i => i.sourceId === 'curated').length, curated.items.length);
});

test('実際のデータ：きょうの3件は、いまの決まりで、作った日のままで選び直しても同じ', () => {
  const dir = fileURLToPath(new URL('../../data/', import.meta.url));
  const latest = JSON.parse(readFileSync(join(dir, 'updates/latest.json'), 'utf8')) as UpdatesFile;
  const stored = JSON.parse(readFileSync(join(dir, 'briefing.json'), 'utf8')) as Briefing;
  const again = buildBriefing(latest.items, stored, new Date(stored.generatedAt));
  assert.deepEqual([again.date, again.method, again.items], [stored.date, stored.method, stored.items], 'ずれていたら、yukue/collector で `node src/cli.ts reclassify` を実行する');
  assert.ok(stored.items.every(b => latest.items.some(i => i.id === b.id)), 'まとめの項目は、どれも一覧にある');
});


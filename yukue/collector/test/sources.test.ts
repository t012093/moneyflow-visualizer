import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { UpdateItem } from '../../shared/types.ts';
import { classify } from '../src/classify.ts';
import { parseFeed } from '../src/feeds.ts';
import { decodeBody } from '../src/http.ts';
import { CLOSED_WINDOWS, grantFromApi, grantToItem, rederiveGrantItem, shutGrantItem } from '../src/sources/jgrants.ts';
import { cabinetItem, itemUrl, kakugiToItems, parseKakugiIndex, parseKakugiMeeting } from '../src/sources/kakugi.ts';
import { pubcommentItems } from '../src/sources/pubcomment.ts';
import { entriesToItems } from '../src/sources/rss.ts';
import { billKey, billProgress, billToItem, oneRowPerBill, parseBillList, parseKeika, type BillRow } from '../src/sources/shugiin.ts';
import { plainSentence } from '../src/sources/wording.ts';

const bytes = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
const utf8 = (name: string) => bytes(name).toString('utf8');
const sjis = (name: string) => decodeBody(bytes(name), 'text/html; charset=Shift_JIS');
const NOW = new Date('2026-11-24T16:00:00Z'); // 日本時間 11月25日 1時

test('分類：題と発表元から、種類・分野・段階・定型かどうかを決める', () => {
  const c = (title: string, ministry = '財務省') => classify({ title, ministry });
  assert.deepEqual([c('令和8年度一般会計中東情勢等対応予備費使用について').type, c('令和8年度一般会計中東情勢等対応予備費使用について').stage?.label], ['budget', '執行']);
  assert.deepEqual([c('令和9年度予算の編成等に関する建議').type, c('令和9年度予算の編成等に関する建議').stage?.label], ['budget', '審議会の提言']);
  assert.equal(c('租税特別措置法の一部を改正する法律案').type, 'tax');
  assert.deepEqual([c('こども基本法の一部を改正する法律案', 'こども家庭庁').type, c('こども基本法の一部を改正する法律案', 'こども家庭庁').theme], ['law', 'social']);
  assert.deepEqual([c('省エネ設備導入補助金の公募を開始します', '経済産業省').type, c('省エネ設備導入補助金の公募を開始します', '経済産業省').theme], ['grant', 'industry']);
  assert.equal(c('「基本方針」の改定案に対する意見募集', '総務省').stage?.label, '意見募集');
  assert.deepEqual([c('こども大綱の見直しに関する意見募集を開始しました', 'こども家庭庁').type, c('こども大綱の見直しに関する意見募集を開始しました', 'こども家庭庁').stage?.label], ['system', '意見募集'], '「募集を開始」でも、意見募集は公募ではない');
  assert.equal(c('審議会の公募委員の募集について', '総務省').type, 'system', '人の募集は、補助金の公募ではない');
  assert.equal(c('統計調査員の募集を開始しました', '総務省').type, 'news');
  assert.equal(c('ボランティア活動支援事業の公募について', '内閣府').type, 'grant', '補助金などの名前があれば公募');
  assert.equal(c('片山財務大臣閣議後記者会見の概要').noise, true);
  assert.equal(c('国庫短期証券（第1420回）の入札結果').noise, true);
  assert.equal(c('第134回労働政策審議会労働条件分科会労災保険部会資料', '厚生労働省').noise, true);
  assert.equal(c('経済財政諮問会議を開催しました', '首相官邸').noise, false, '重要な会議は、定型の言い回しでも残す');
  // 集まりを開いたという知らせは、題に「決算」や「予算」があっても定型（決まったことの発表ではない）
  assert.equal(c('「各府省等会計課長等に対する令和7年度決算検査報告説明会の開催報告」を掲載しました。', '会計検査院').noise, true);
  assert.equal(c('令和9年度予算の概算要求に関する説明会を開催します', '総務省').noise, true);
  assert.equal(c('「環境省LD-Tech認証製品の公募に関する説明会」の開催について', '環境省').noise, false, '公募の説明会の案内は、応募する人に要るので残す');
  assert.equal(c('「省エネ設備導入補助金の公募説明会の開催報告」を掲載しました。', '経済産業省').noise, true, '開いたあとの報告は、公募のものでも定型');
  assert.equal(c('「令和7年度決算検査報告の特徴的な案件」を掲載しました。', '会計検査院').noise, false, '報告の中身の発表は残す');
  assert.equal(c('令和7年度決算検査報告の概要', '会計検査院').noise, false);
  assert.equal(c('地方公務員災害補償法の一部を改正する法律案', '総務省').theme, 'other', '公務員の「災害補償」は防災ではない');
  assert.ok(c('検察官の俸給等に関する法律の一部を改正する法律の公布').importance < c('こども基本法の一部を改正する法律の公布').importance);
});

test('RSS：フィードの項目を動きにする。古すぎるものや、リンクのないものは落とす', () => {
  const feed = parseFeed(utf8('mof.rss'));
  const items = entriesToItems(feed.entries, { id: 'mof', name: '財務省 新着情報', url: 'https://www.mof.go.jp/news.rss', ministry: '財務省', boost: 5 }, NOW);
  assert.equal(items.length, 8);
  assert.ok(items.every(i => i.id.startsWith('mof:') && i.sourceId === 'mof' && i.enriched === 'rules' && i.links[0].url.startsWith('https://')));
  assert.equal(items.find(i => /記者会見/.test(i.title))?.noise, true);
  assert.equal(items.find(i => /租税条約/.test(i.title))?.type, 'tax');
  const mof = { id: 'mof', name: '', url: 'https://www.mof.go.jp/news.rss', ministry: '財務省' };
  const entry = (date: string) => ({ title: '発表', link: 'https://www.mof.go.jp/old.html', date: new Date(date), summary: '', categories: [], author: '' });
  assert.equal(entriesToItems([entry('2026-01-01T00:00:00Z')], mof, NOW).length, 0);
  assert.equal(entriesToItems([entry('2026-11-20T00:00:00Z')], mof, NOW).length, 1, '古くなければ取り込む（落ちたのは古さのため）');
});

test('パブリック・コメント：公示日・締切・担当を説明文から取り出す', () => {
  const items = pubcommentItems(parseFeed(utf8('pubcomment.xml')).entries, NOW);
  assert.equal(items.length, 3);
  const first = items[0];
  assert.equal(first.id, 'pubcomment:145210800');
  assert.deepEqual([first.date, first.deadline, first.ministry, first.type, first.stage?.label], ['2026-11-21', '2026-12-21', '総務省', 'system', '意見募集']);
  assert.match(first.summary, /締切は2026年12月21日/);
  assert.match(first.title, /意見募集 － 自律型海上無線機器/);
});

test('パブリック・コメント：説明には「募集しています」と書かず、締切を年つきの日付で書く（保存した文は締切のあとも読まれる）', () => {
  const items = pubcommentItems(parseFeed(utf8('pubcomment.xml')).entries, NOW);
  for (const i of items) {
    assert.doesNotMatch(`${i.title} ${i.summary}`, /募集しています|募集中|受付中|受け付けています/, i.id);
    assert.match(i.summary, /^意見募集（パブリック・コメント）の案件です。/);
    if (i.deadline) assert.ok(i.summary.includes(`締切は${Number(i.deadline.slice(0, 4))}年`), i.id);
  }
  assert.equal(items[0].summary, '意見募集（パブリック・コメント）の案件です。締切は2026年12月21日（月）です。分野は電気通信です。');
});

test('閣議案件の一覧：各回のページを新しい順に返す', () => {
  const list = parseKakugiIndex(utf8('kakugi-index.html'), 'https://www.kantei.go.jp/jp/kakugi/index.html');
  assert.equal(list[0].url, 'https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026112401.html');
  assert.deepEqual(list.map(m => m.key).slice(0, 3), ['2026112401', '2026112001', '2026111701']);
});

test('閣議案件：見出しごとに案件を読み、右寄せの担当府省と「同上」をつなぐ', () => {
  const items = parseKakugiMeeting(utf8('kakugi-meeting.html'));
  const sections = [...new Set(items.map(i => i.section))];
  assert.deepEqual(sections, ['一般案件', '国会提出案件', '公布（法律）', '政令', '人事']);
  const laws = items.filter(i => i.section === '公布（法律）');
  assert.equal(laws.length, 7);
  assert.equal(laws[0].title, '地方公共団体の議会の議員及び長の選挙期日等の臨時特例に関する法律（決定）');
  const orders = items.filter(i => i.section === '政令');
  assert.deepEqual(orders.map(o => o.ministry), ['総務省', '経済産業省', '経済産業・財務省']);
  assert.ok(items.filter(i => i.section === '一般案件').every(i => i.ministry), '一般案件には担当府省が付く');
});

test('閣議案件：令和8年の初めごろまでのページの作り（.block-center、右寄せは class）も読む。議事録の囲みは案件にしない', () => {
  const items = parseKakugiMeeting(utf8('kakugi-meeting-old.html'));
  assert.deepEqual([...new Set(items.map(i => i.section))], ['一般案件', '政令', '人事', '配布']);
  assert.equal(items.length, 10);
  // 「（同上）」は、直前の府省
  assert.deepEqual(items.filter(i => i.section === '一般案件').map(i => i.ministry), ['外務省', '外務省']);
  assert.deepEqual(items.filter(i => i.section === '政令').map(i => i.ministry), ['財務省', '厚生労働・財務省']);
  assert.equal(items.filter(i => i.section === '人事').length, 5);
  assert.deepEqual(items.at(-1), { section: '配布', title: '家計調査報告', raw: '家計調査報告', ministry: '総務省' });
  assert.ok(items.every(i => !/議事録|PDF/.test(i.title)), '議事録へのリンクや注意書きは、案件ではない');
});

test('閣議案件：動きに直す。公布は法律、政令は制度、人事は定型として扱う', () => {
  const url = 'https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026111301.html';
  const items = kakugiToItems(parseKakugiMeeting(utf8('kakugi-meeting.html')), '2026111301', url, NOW);
  assert.ok(items.every(i => i.date === '2026-11-13' && i.sourceId === 'kakugi'));
  const law = items.find(i => i.title === '地方公共団体の議会の議員及び長の選挙期日等の臨時特例に関する法律')!;
  assert.deepEqual([law.type, law.stage?.label, law.theme], ['law', '公布', 'local']);
  const order = items.find(i => /施行令$/.test(i.title))!;
  assert.deepEqual([order.type, order.stage?.label, order.ministry], ['system', '政令を決定', '総務省']);
  const budget = items.find(i => /予備費使用/.test(i.title))!;
  assert.deepEqual([budget.type, budget.stage?.label], ['budget', '執行']);
  assert.ok(items.filter(i => /海外出張/.test(i.title)).every(i => i.noise));
  assert.equal(new Set(items.map(i => i.links[0].url)).size, items.length, '案件ごとにリンクが別になる');
  assert.ok(items.every(i => i.links[0].url.startsWith(url + '#:~:text=')));
});

test('閣議案件：案件の場所を指すリンクは、ページの表記（全角の数字）のまま作る', () => {
  assert.equal(itemUrl('https://example.go.jp/k.html', '令和７年度決算-について（決定）'), 'https://example.go.jp/k.html#:~:text=' + encodeURIComponent('令和７年度決算').replace(/-/g, '%2D') + '%2D' + encodeURIComponent('について'));
});

test('閣議案件：同じ府省の似た案件が続くときは、1件にまとめる', () => {
  const many = Array.from({ length: 5 }, (_, i) => ({ section: '一般案件', title: `令和7年度の報告${i}を国会に提出することについて（決定）`, raw: `令和７年度の報告${i}`, ministry: '財務省' }));
  const items = kakugiToItems(many, '2026112001', 'https://example.go.jp/k.html', NOW);
  assert.equal(items.length, 1);
  assert.match(items[0].summary, /ほかに4件/);
});

test('衆議院の議案一覧（Shift_JIS）を読む', () => {
  const rows = parseBillList(sjis('shugiin-list.html'), 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/menu.htm');
  assert.ok(rows.length >= 6);
  assert.deepEqual([...new Set(rows.map(r => r.kind))].sort(), ['参法', '衆法', '閣法']);
  assert.ok(rows.every(r => /^https:\/\/www\.shugiin\.go\.jp\/internet\/itdb_gian\.nsf\/html\/gian\/keika\/\w+\.htm$/.test(r.keikaUrl)));
  assert.ok(rows.some(r => r.status === '成立'));
  assert.ok(rows.every(r => /^\d+$/.test(r.kaiji) && /^\d+$/.test(r.no) && r.title.length > 3));
});

const row = (over: Partial<BillRow>): BillRow => ({ kind: '閣法', kaiji: '222', no: '1', title: '', status: '', keikaUrl: 'https://www.shugiin.go.jp/k.htm', honbunUrl: 'https://www.shugiin.go.jp/h.htm', ...over });

test('議案：参議院で審議中の法案。直近の出来事の日付と、経過の文を作る', () => {
  const keika = parseKeika(sjis('shugiin-keika-pending.html'));
  assert.equal(keika['議案種類'], '閣法');
  const item = billToItem(row({ title: keika['議案件名'], status: '参議院で審議中' }), keika, NOW);
  assert.equal(item.id, 'gian:kaku-222-1');
  assert.deepEqual([item.type, item.stage?.label, item.stage?.steps[item.stage.index], item.date], ['tax', '参議院で審議中', '国会審議', '2026-11-11']);
  assert.equal(item.summary, '内閣提出の法案です。2026年10月9日（金）に提出、11月6日（金）に衆議院で可決されました。いまは参議院で審議中です。');
  assert.equal(item.links.length, 2);
});

test('議案：公布された法律。題は「法律案」ではなく「法律」にし、法律番号を添える', () => {
  const keika = parseKeika(sjis('shugiin-keika-promulgated.html'));
  const item = billToItem(row({ no: '9', title: keika['議案件名'], status: '成立' }), keika, NOW);
  assert.deepEqual([item.type, item.stage?.label, item.date, item.theme], ['law', '公布', '2026-11-20', 'social']);
  assert.match(item.title, /特別措置法の一部を改正する法律$/);
  assert.match(item.originalTitle ?? '', /法律案$/);
  assert.match(item.summary, /11月13日（金）に参議院で可決、11月20日（金）に公布されました（法律第88号）。$/);
});

test('議案：題が「…法案」で終わる法案も、成立したあとは法律の名前で呼ぶ。審議中は題を変えない', () => {
  const name = '特定貨物保険契約及び特定船舶保険契約の履行の確保に関する特別措置法';
  const done = billToItem(row({ no: '12', title: `${name}案`, status: '成立' }), parseKeika(sjis('shugiin-keika-promulgated.html')), NOW);
  assert.deepEqual([done.title, done.originalTitle, done.stage?.label], [name, `${name}案`, '公布']);
  const pending = billToItem(row({ no: '12', title: `${name}案`, status: '参議院で審議中' }), parseKeika(sjis('shugiin-keika-pending.html')), NOW);
  assert.deepEqual([pending.title, 'originalTitle' in pending], [`${name}案`, false]);
  // 経過のページに公布の日がまだなくても、一覧が「成立」なら法律の名前にする
  const passed = billToItem(row({ no: '12', title: `${name}案`, status: '成立' }), parseKeika(sjis('shugiin-keika-pending.html')), NOW);
  assert.deepEqual([passed.title, passed.originalTitle, passed.stage?.label], [name, `${name}案`, '成立']);
});

test('議案：前の国会から持ち越した議員立法。付託の日付を使い、重要度は下げる', () => {
  const keika = parseKeika(sjis('shugiin-keika-carried.html'));
  const r = row({ kind: '衆法', kaiji: '221', title: keika['議案件名'], status: '衆議院で審議中' });
  const item = billToItem(r, keika, NOW);
  assert.equal(billKey(r), 'gian:shu-221-1');
  assert.deepEqual([item.date, item.ministry, item.stage?.label], ['2026-10-05', '衆議院議員提出の法案', '衆議院で審議中']);
  assert.match(item.summary, /。2026年10月5日（月）に政治改革に関する特別委員会に付託/);
  const fresh = billToItem(row({ title: '新しい法律案', status: '衆議院で審議中' }), { 衆議院議案受理年月日: '令和 8年11月20日' }, NOW);
  assert.ok(item.importance < fresh.importance);
});

/**
 * 前の国会から持ち越した衆法（fixtures/shugiin-keika-carried.html：衆議院の受理の日は空、付託は10月5日）を衆議院が可決したあとの、経過のページの欄の形。
 * 参議院の受理の日は、衆議院が議決した日（衆議院から送られてきた日）。議決・参議院の受理と付託の日付は、ここで仮に入れたもの
 */
const carriedPassed = (): Record<string, string> => ({
  ...parseKeika(sjis('shugiin-keika-carried.html')),
  '衆議院審議終了年月日／衆議院審議結果': '令和 8年11月10日 ／ 可決',
  参議院議案受理年月日: '令和 8年11月10日',
  '参議院付託年月日／参議院付託委員会': '令和 8年11月12日 ／ 政治改革に関する特別'
});

test('議案：前の国会から持ち越した法案は、もう一方の院が受理した日を「提出」としない。説明は、いちばん古い付託から、日付の順に', () => {
  const keika = carriedPassed();
  assert.deepEqual([keika['衆議院議案受理年月日'], keika['衆議院付託年月日／衆議院付託委員会']], ['', '令和 8年10月 5日 ／ 政治改革に関する特別']);
  const r = row({ kind: '衆法', kaiji: '221', title: keika['議案件名'], status: '参議院で審議中' });
  const moving = billProgress(r, keika, NOW);
  // 前は「11月10日に提出、11月10日に衆議院で可決」（参議院が受理した日を、提出の日にしていた）
  assert.deepEqual(moving.events.map(e => [e.date, e.text]), [
    ['2026-10-05', '政治改革に関する特別委員会に付託'],
    ['2026-11-10', '衆議院で可決'],
    ['2026-11-12', '参議院の政治改革に関する特別委員会に付託']
  ]);
  assert.ok(moving.events.every(e => e.text !== '提出'));
  assert.equal(moving.item.summary, '衆議院議員提出の法案です。2026年10月5日（月）に政治改革に関する特別委員会に付託、11月10日（火）に衆議院で可決されました。いまは参議院で審議中です。');
  assert.equal(moving.item.date, '2026-11-12', '項目の日付は、いちばん新しい付託の日');
  // 成立したあとも、同じ。成立させた議決は参議院の可決
  const done = billProgress({ ...r, status: '成立' }, { ...keika, '参議院審議終了年月日／参議院審議結果': '令和 8年11月20日 ／ 可決' }, NOW);
  assert.deepEqual(done.events.map(e => e.text), ['政治改革に関する特別委員会に付託', '衆議院で可決', '参議院の政治改革に関する特別委員会に付託', '参議院で可決し、成立']);
  assert.equal(done.item.summary, '衆議院議員提出の法案です。2026年10月5日（月）に政治改革に関する特別委員会に付託、11月10日（火）に衆議院で可決、11月20日（金）に参議院で可決されました。');
  // どちらの院の受理の日も無いとき（内閣が提出した法案でも）：始まりは、いちばん古い付託（前は、いちばん新しい付託から始め、
  // 「11月12日に…付託、11月10日に衆議院で可決」と、日付の順にならなかった）
  const { 参議院議案受理年月日: _recv, ...noRecv } = keika;
  for (const kind of ['衆法', '閣法']) {
    const p = billProgress({ ...r, kind }, noRecv, NOW);
    assert.deepEqual(p.events.map(e => [e.date, e.text]), [['2026-10-05', '政治改革に関する特別委員会に付託'], ['2026-11-10', '衆議院で可決'], ['2026-11-12', '参議院の政治改革に関する特別委員会に付託']], kind);
    assert.match(p.item.summary, /2026年10月5日（月）に政治改革に関する特別委員会に付託、11月10日（火）に衆議院で可決されました。/, kind);
  }
  // 提出の日のある法案は、いままでどおり「提出」から（参議院が受理した日は、提出の日より後）
  const fresh = billProgress(row({ title: '〇〇法の一部を改正する法律案', status: '参議院で審議中' }), { ...keika, 衆議院議案受理年月日: '令和 8年10月 1日' }, NOW);
  assert.deepEqual(fresh.events.map(e => [e.date, e.text]).slice(0, 2), [['2026-10-01', '提出'], ['2026-10-05', '衆議院の政治改革に関する特別委員会に付託']]);
});

test('議案：一覧が「成立」でも、経過のページに議決の日がまだ無いときは、項目の日付を「きょう」にしない（提出・付託のいちばん新しい日）', () => {
  const passed = (keika: Record<string, string>) => billToItem(row({ title: '〇〇法の一部を改正する法律案', status: '成立' }), keika, NOW);
  const submitted = { 衆議院議案受理年月日: '令和 8年10月 9日', '衆議院付託年月日／衆議院付託委員会': '令和 8年10月20日／財務金融' };
  // 前は、きょう（2026-11-25）。経過を読み直すたびに、日付が動いた
  assert.equal(passed(submitted).date, '2026-10-20');
  assert.equal(passed({ 衆議院議案受理年月日: '令和 8年10月 9日' }).date, '2026-10-09');
  // 議決の日があれば、いちばん新しい議決の日
  assert.equal(passed({ ...submitted, '衆議院審議終了年月日／衆議院審議結果': '令和 8年11月 6日／可決' }).date, '2026-11-06');
  assert.equal(passed({ ...submitted, '衆議院審議終了年月日／衆議院審議結果': '令和 8年11月 6日／可決', 参議院議案受理年月日: '令和 8年11月 6日', '参議院審議終了年月日／参議院審議結果': '令和 8年11月13日／可決' }).date, '2026-11-13');
  // 使える日付が1つも無いときだけ、きょう
  assert.equal(passed({}).date, '2026-11-25');
});

test('議案の一覧：同じ議案の行が2つあれば、「成立」の行を残す。「成立」の行が無ければ、最初の行（一覧の順のまま）', () => {
  const r = (no: string, status: string, page: string) => row({ no, status, keikaUrl: `https://www.shugiin.go.jp/keika/${page}.htm` });
  const pages = (rows: BillRow[]) => oneRowPerBill(rows).map(x => x.keikaUrl.slice(-8, -4));
  // 第189回国会の一覧の形：閣法 43 は「成立」（48C6）と「参議院回付案（同意）」（4A86）、参法 12 は「議決不要」（4A12）と「参議院議了」（4A1A）
  assert.deepEqual(pages([r('42', '成立', '48C2'), r('43', '成立', '48C6'), r('43', '参議院回付案（同意）', '4A86'), r('44', '成立', '48CA')]), ['48C2', '48C6', '48CA']);
  assert.deepEqual(pages([r('43', '参議院回付案（同意）', '4A86'), r('43', '成立', '48C6'), r('44', '成立', '48CA')]), ['48C6', '48CA'], '「成立」の行が後にあっても');
  assert.deepEqual(pages([r('12', '議決不要', '4A12'), r('12', '参議院議了', '4A1A')]), ['4A12']);
  // 回次か種類がちがえば、別の議案
  assert.equal(oneRowPerBill([r('43', '成立', '48C6'), { ...r('43', '成立', '0000'), kaiji: '188' }, { ...r('43', '成立', '0001'), kind: '衆法' }]).length, 3);
  // 同じ行が2か所に載っている一覧（fixtures/shugiin-list.html）は、1行ずつに
  const rows = parseBillList(sjis('shugiin-list.html'), 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/menu.htm');
  assert.deepEqual([rows.length, oneRowPerBill(rows).length, new Set(rows.map(billKey)).size], [8, 6, 6]);
});

/** 衆議院で結果の欄にことばが入った法案（結果の欄のことばと、一覧の状態は、ここで仮に入れたもの。どんなことばでも文がくずれないことを見る） */
const decidedIn = (note: string, status: string) => billToItem(row({ title: '〇〇法の一部を改正する法律案', status }), {
  衆議院議案受理年月日: '令和 8年10月 9日',
  ...(note === '空' ? {} : { '衆議院審議終了年月日／衆議院審議結果': `令和 8年11月 6日／${note}` })
}, NOW).summary;

test('議案：経過のページの結果の欄にどんなことばが入っても、説明の文はくずれない（「されました」は付けられることばだけ。いまの状態も、審議中だけ「いまは…です。」）', () => {
  assert.equal(decidedIn('可決', '参議院で審議中'), '内閣提出の法案です。2026年10月9日（金）に提出、11月6日（金）に衆議院で可決されました。いまは参議院で審議中です。');
  assert.equal(decidedIn('否決', '本院議了'), '内閣提出の法案です。2026年10月9日（金）に提出、11月6日（金）に衆議院で否決されました。いまの状況は「本院議了」です。');
  assert.equal(decidedIn('修正', '参議院で審議中'), '内閣提出の法案です。2026年10月9日（金）に提出、11月6日（金）に衆議院で修正されました。いまは参議院で審議中です。');
  // 結果の欄が日付だけなら「議決」
  assert.equal(decidedIn('', '参議院で審議中'), '内閣提出の法案です。2026年10月9日（金）に提出、11月6日（金）に衆議院で議決されました。いまは参議院で審議中です。');
  // 「されました」を付けられないことばには「となりました」（前は「閉会中審査されました」「審議未了されました」と書いていた）
  assert.equal(decidedIn('閉会中審査', '衆議院で閉会中審査'), '内閣提出の法案です。2026年10月9日（金）に提出、11月6日（金）に衆議院で閉会中審査となりました。いまの状況は「衆議院で閉会中審査」です。');
  assert.equal(decidedIn('審議未了', '未了'), '内閣提出の法案です。2026年10月9日（金）に提出、11月6日（金）に衆議院で審議未了となりました。いまの状況は「未了」です。');
  // 撤回した法案（data/state/gian.json の3件の状態。前は「いまは撤回です。」と書いていた）
  assert.equal(decidedIn('空', '撤回'), '内閣提出の法案です。2026年10月9日（金）に提出されました。いまの状況は「撤回」です。');
  assert.equal(decidedIn('撤回', '撤回'), '内閣提出の法案です。2026年10月9日（金）に提出、11月6日（金）に衆議院で撤回となりました。いまの状況は「撤回」です。');
  // 一覧の状態の欄が空なら、いまの状態の文は付けない（前は「いまはです。」）
  assert.equal(decidedIn('空', ''), '内閣提出の法案です。2026年10月9日（金）に提出されました。');
});

test('Jグランツ：APIの行を補助金にし、全国向けは動きにもする', () => {
  const body = JSON.parse(utf8('jgrants.json')) as { result: Record<string, unknown>[] };
  const grants = body.result.map(grantFromApi).filter(g => g !== null);
  assert.equal(grants.length, body.result.length);
  const national = grants.find(g => g.area === '全国' && g.maxAmount)!;
  assert.match(national.url, /^https:\/\/www\.jgrants-portal\.go\.jp\/subsidy\/[A-Za-z0-9]+$/);
  assert.match(national.end ?? '', /^\d{4}-\d{2}-\d{2}$/);
  const item = grantToItem(national, NOW);
  assert.deepEqual([item.type, item.stage?.label, item.deadline, item.date], ['grant', '公募中', national.end, '2026-11-25']);
  assert.equal(item.title, national.title, '題は Jグランツに載っている名前のまま');
  assert.equal('originalTitle' in item, false);
  assert.doesNotMatch(`${item.title} ${item.summary}`, /受付中|受け付けています|募集中/, '受け付けているかどうかは、題にも説明にも書かない');
  assert.match(item.amount ?? '', /^上限 /);
  assert.notEqual(item.theme, 'whole', '題に「補正予算」とあっても、分野は中身で決める');
  assert.equal(grantFromApi({ id: '../x', title: 'だめなID' }), null);
});

test('Jグランツ：題の部首の字（⼩・⾦・⼀・⼯）は、ふつうの漢字にして残す（「小規模」「補助金」でさがせるように）', () => {
  // Jグランツに載っていた題のまま（a0WfQ000003tCA5UAM）
  const g = grantFromApi({ id: 'a0WfQ000003tCA5UAM', title: '⼩規模事業者持続化補助⾦＜⼀般型 災害支援枠（令和8年熊本地震）＞2次公募【商⼯会地区】' });
  assert.equal(g?.title, '小規模事業者持続化補助金＜一般型 災害支援枠（令和8年熊本地震）＞2次公募【商工会地区】');
  assert.equal(grantToItem(g!, NOW).title, g?.title);
});

test('Jグランツ：締切はいつも年つきで書く（何年も先の締切を近い日付に見せず、年をまたいで読まれても日付を取りちがえない）', () => {
  const g = { id: 'a0W000', title: '商用車等の電動化促進事業', area: '全国', maxAmount: null, start: '2023-09-22', end: '2031-01-21', employees: null, url: 'https://www.jgrants-portal.go.jp/subsidy/a0W000' };
  assert.equal(grantToItem(g, NOW).summary, 'Jグランツに掲載された補助金です。締切は2031年1月21日（火）です。対象地域は全国です。');
  assert.match(grantToItem({ ...g, end: '2027-01-21' }, NOW).summary, /締切は2027年1月21日（木）です。/);
  assert.match(grantToItem({ ...g, end: '2026-12-15' }, NOW).summary, /締切は2026年12月15日（火）です。/, '今年のうちでも年を書く');
  assert.match(grantToItem({ ...g, end: '2027-01-21' }, new Date('2026-12-31T16:00:00Z')).summary, /締切は2027年1月21日（木）です。/);
  assert.equal(grantToItem({ ...g, end: null }, NOW).summary, 'Jグランツに掲載された補助金です。対象地域は全国です。');
});

test('Jグランツ：受付の終わりがちょうど0時の窓口は、前の日を締切にする（その日になった瞬間に閉まり、その日にはもう申し込めない）', () => {
  const until = (end: string) => grantFromApi({ id: 'a0W1', title: '補助金', acceptance_start_datetime: '2026-04-01T15:00:00.000Z', acceptance_end_datetime: end })!.end;
  assert.equal(until('2026-12-28T15:00:00.000Z'), '2026-12-28', '日本時間の12月29日0時に閉まる');
  assert.equal(until('2026-12-31T15:00Z'), '2026-12-31', '元日の0時に閉まる窓口の締切は、大みそか');
  assert.equal(until('2026-12-28T14:59:00.000Z'), '2026-12-28', '23時59分');
  assert.equal(until('2026-12-28T15:01:00.000Z'), '2026-12-29', '0時1分');
  assert.equal(until('2026-12-28T03:00:00.000Z'), '2026-12-28', '正午');
  assert.equal(until('2026-12-28T00:00:00.000Z'), '2026-12-28', '日本時間の9時（世界標準時の0時は、日本の0時ではない）');
  assert.equal(until('2026-12-28T17:00:00+09:00'), '2026-12-28');
  assert.equal(until(''), null);
  // 始まりが0時の窓口は、その日から申し込める
  assert.equal(grantFromApi({ id: 'a0W1', title: '補助金', acceptance_start_datetime: '2026-04-01T15:00:00.000Z' })!.start, '2026-04-02');
});

test('Jグランツ：新しい申請を受け付けていない窓口（採択のあとの手続き・公募が終わった補助金・練習用など）には印を付け、申し込みそのものには付けない', () => {
  // 題は、programs/jgrants.json に実際に載っているもの
  const procedures = [
    '［第十回］事業再構築補助金（交付申請等）',
    '令和6年度 病院勤務者勤務環境改善事業・救急医療体制強化事業（実績報告）',
    '令和6年度病院勤務者勤務環境改善事業・救急医療体制強化事業【仕入控除税額報告】',
    '令和7年度 救命救急センター運営費補助金（消費税報告）',
    '女性活躍情報公開促進奨励金 撤回届',
    '女性活躍情報公開促進奨励金 奨励金請求',
    '令和8年_設備投資_事業化状況報告',
    '設備投資支援事業_事業完了後申請（令和8年）',
    '中東情勢による原材料価格高騰に伴う経営基盤安定化緊急対策事業【変更承認申請/変更届/中止申請/実績報告】',
    'デジタル技術活用推進助成金に係る状況報告等について',
    '申請練習用補助金【補助金の支払いはありません】',
    '女性活躍情報公開促進奨励金 中止届',
    // 2年目からの申請は、1年目の支給決定を受けた事業者だけ
    '令和8年度【2年目申請用】ES（社員満足度）向上による若手人材確保・定着事業助成金',
    '令和7年度【３年目申請用】ES（社員満足度）向上による若手人材確保・定着事業助成金',
    // 採択の前に着手するための届出（公募の窓口は別にある）
    '【事前着手届出】令和8年度GX戦略地域制度におけるコンビナート等再生に向けた事業化促進事業（二次公募 コンビナート等再生Pre-FEED補助金）',
    // 公募は終わったと公式のページが書いている補助金の、採択された人の手続きの窓口（受付中の日付で何年も残る）
    '事業再構築補助金（共同申請_リース会社）',
    '［第六回以降］事業再構築補助金（共同申請者）',
    '【経済産業省】ものづくり・商業・サービス生産性向上促進補助金（20次締切）',
    '【経済産業省】ものづくり・商業・サービス生産性向上促進補助金（23次締切）'
  ];
  const calls = [
    '女性活躍情報公開促進奨励金 支給申請',
    '令和8年度【1年目申請用】ES（社員満足度）向上による若手人材確保・定着事業助成金',
    '【令和8年度】INPIT外国出願補助金（中間手続補助）',
    '岡崎ものづくり支援補助金（共同研究事業）',
    '東京都民間事業者に係る低公害・低燃費車導入促進補助金（補助金申請）',
    '令和6年度補正予算 商用車等の電動化促進事業'
  ];
  for (const t of procedures) assert.equal(grantFromApi({ id: 'a0W1', title: t })?.procedure, true, t);
  for (const t of calls) assert.equal('procedure' in grantFromApi({ id: 'a0W1', title: t })!, false, t);
  // 題でも、公式の説明を自動で読んでも分からない窓口は、IDで決める（読んで確かめた文が付く）。同じ題でも、ほかのIDの窓口は公募
  const dx = '令和6年度 こどもDX推進に向けた医療機関等におけるマイナンバーカード利活用推進事業補助金';
  const [id, known] = [...CLOSED_WINDOWS][0];
  assert.deepEqual([grantFromApi({ id, title: dx })!.procedure, grantFromApi({ id, title: dx })!.told], [true, known]);
  assert.equal('procedure' in grantFromApi({ id: 'a0W1', title: dx })!, false);
  // 公式の案内（1〜23次締切で終わり）より新しい回が出たら、公募として出す
  assert.equal('procedure' in grantFromApi({ id: 'a0W1', title: '【経済産業省】ものづくり・商業・サービス生産性向上促進補助金（24次締切）' })!, false);
});

test('Jグランツ：新しい申請を受け付けていないと分かった窓口の「動き」の項目は、保管用には、公募中とも締切とも言わない姿で残す', () => {
  // 説明を読んで、IDで置いた窓口（題は、公募と変わらない）
  const [id] = [...CLOSED_WINDOWS][0]!;
  const g = grantFromApi({ id, title: '令和6年度補正予算 商用車等の電動化促進事業', target_area_search: '北海道 / 青森県', subsidy_max_limit: 29_500_000_000, acceptance_end_datetime: '2027-02-28T08:00:00.000Z' })!;
  // 受付中だったころの項目（題に「、受付中」を付けていた前の書き方も）
  const item = grantToItem(g, NOW);
  const old: UpdateItem = { ...item, title: `${g.title}、受付中`, originalTitle: g.title, summary: 'Jグランツで申請を受け付けています。締切は2月28日。対象地域：北海道・青森県。' };
  assert.equal(rederiveGrantItem(item), null, '一覧からは外す');
  for (const was of [item, old, { ...item, enriched: 'ai' as const, summary: 'いま申し込めます。対象地域は北海道・青森県です。' }]) {
    const shut = shutGrantItem(was);
    assert.equal(shut.title, g.title);
    assert.equal(shut.summary, 'Jグランツに掲載された、新しい申請を受け付けていない窓口です。対象地域は北海道・青森県です。');
    assert.ok(!('stage' in shut) && !('deadline' in shut) && !('originalTitle' in shut));
    assert.deepEqual([shut.id, shut.type, shut.amount, shut.enriched, shut.links], [item.id, 'grant', '上限 295億円', 'rules', item.links]);
    assert.equal(JSON.stringify(shutGrantItem(shut)), JSON.stringify(shut), '何度当てても同じ');
    assert.equal(rederiveGrantItem(shut), null, '一覧を作り直しても、戻さない');
  }
  // 自動で読んだ公式の説明で分かった窓口（IDの表には無い）も同じ。一覧から消えたあとも、残した項目の説明で見分けて、公募中に戻さない
  const { procedure: _p, told: _t, ...open } = { ...g, id: 'a0W1' };
  const told = { ...open, procedure: true as const, told: { quote: '受付は終了しました。', read: '2026-12-24' } };
  const known = grantToItem(open, NOW);
  assert.equal(rederiveGrantItem(known, told), null);
  const kept = shutGrantItem(known);
  assert.equal(rederiveGrantItem(kept), null);
  // 説明が書きかわって、また受け付けていれば、公募の姿に戻る
  assert.deepEqual(rederiveGrantItem(kept, open), known);
});

test('Jグランツ：対象地域は、全国ならひとことに。ほかは、名前をどれも残し、説明の文でだけ、多いときに数でまとめる', () => {
  const area = (raw: string) => grantFromApi({ id: 'a0W1', title: '電波遮へい対策事業', target_area_search: raw })!;
  assert.equal(area('全国').area, '全国');
  assert.equal(area('全国 / 北海道 / 青森県').area, '全国');
  assert.equal(area('全国/北海道/青森県/岩手県/沖縄県').area, '全国');
  assert.equal(area('三重県').area, '三重県');
  assert.equal(area('東京都 / 神奈川県').area, '東京都、神奈川県');
  assert.equal(area('').area, '指定なし');
  // 縮めて残すと、「千葉県」でさがしたときに見つからない
  const six = area('北海道/宮城県/茨城県/埼玉県/千葉県/東京都');
  assert.equal(six.area, '北海道、宮城県、茨城県、埼玉県、千葉県、東京都');
  assert.match(grantToItem(six, NOW).summary, /対象地域は北海道・宮城県・茨城県など6地域です。$/);
  assert.match(grantToItem(area('東京都/神奈川県'), NOW).summary, /対象地域は東京都・神奈川県です。$/);
  // 一覧から外れた項目（保管用ファイル）は、説明の文から読む。書き直しても、同じ文のまま
  for (const g of [six, area('東京都/神奈川県'), area('三重県'), area('')]) {
    const item = grantToItem(g, NOW);
    assert.deepEqual(rederiveGrantItem(item), item);
  }
});

test('Jグランツ：締切は、申請できる最後の日と時刻。0時ちょうどに閉じる窓口は前の日、その日の終わりまで受け付けるものは日付だけ', () => {
  const due = (acceptance_end_datetime: string | null) => {
    const g = grantFromApi({ id: 'a0W1', title: '〇〇補助金', acceptance_end_datetime })!;
    return [g.end, g.endTime];
  };
  assert.deepEqual(due('2026-12-15T08:00:00.000Z'), ['2026-12-15', '17:00']);
  assert.deepEqual(due('2026-12-11T03:00:00.000Z'), ['2026-12-11', '12:00']);
  assert.deepEqual(due('2027-03-31T14:59Z'), ['2027-03-31', undefined], '23時59分まで');
  // 公式の説明に「申請期限：令和9年1月29日」とある窓口（a0WJ200000CDMQvMAP）は、1月30日0時に閉じる。1月30日には、もう申請できない
  assert.deepEqual(due('2027-01-29T15:00:00.000Z'), ['2027-01-29', undefined]);
  assert.deepEqual(due('2026-12-31T15:00:00.000Z'), ['2026-12-31', undefined], '年をまたいでも、前の日');
  assert.deepEqual(due('2026-12-15T15:01:00.000Z'), ['2026-12-16', '00:01']);
  assert.deepEqual(due(null), [null, undefined]);
  assert.deepEqual(due('未定'), [null, undefined]);
  // 動きの項目にも、時刻をそのまま。説明の文は、日付のすぐあとに続ける
  const at = (acceptance_end_datetime: string) => grantToItem(grantFromApi({ id: 'a0W1', title: '〇〇補助金', target_area_search: '全国', acceptance_end_datetime })!, NOW);
  assert.deepEqual([at('2026-12-15T08:00:00.000Z').deadline, at('2026-12-15T08:00:00.000Z').deadlineTime], ['2026-12-15', '17:00']);
  assert.equal(at('2026-12-15T08:00:00.000Z').summary, 'Jグランツに掲載された補助金です。締切は2026年12月15日（火）17時です。対象地域は全国です。');
  assert.equal(at('2026-12-15T07:30:00.000Z').summary, 'Jグランツに掲載された補助金です。締切は2026年12月15日（火）16時30分です。対象地域は全国です。');
  assert.equal(at('2026-12-11T03:00:00.000Z').summary, 'Jグランツに掲載された補助金です。締切は2026年12月11日（金）正午です。対象地域は全国です。');
  assert.equal('deadlineTime' in at('2027-03-31T14:59Z'), false);
});

test('動きに書く上限額は、画面と同じく丸めない（shared/yen.ts の capText）', () => {
  const amountOf = (max: unknown) => grantToItem(grantFromApi({ id: 'a0W1', title: '設備の補助金', target_area_search: '全国', subsidy_max_limit: max })!, new Date('2026-12-25T00:00:00Z')).amount;
  assert.equal(amountOf(2_700_000_000), '上限 27億円');
  assert.equal(amountOf(250_000_000), '上限 2億5,000万円');
  assert.equal(amountOf(2_000_000), '上限 200万円');
  assert.equal(amountOf(2_212_849_000), '上限 22億1,284.9万円');
  assert.equal(amountOf(2_725_000), '上限 272.5万円');
  // 0 と、書いていないものは、載せない
  assert.equal(amountOf(0), undefined);
  assert.equal(amountOf(undefined), undefined);
});

test('説明の文：規則で作る説明（閣議案件・意見募集・補助金・国会の議案）は、どの文も、です・ますで終える（画面のほかの文と同じ形）', () => {
  const plain: string[] = [];
  const look = (where: string, summary: string) => {
    const s = plainSentence(summary);
    if (s !== null) plain.push(`${where}：${s}`);
  };
  // 閣議案件：ページのすべての欄と印の組み合わせ（説明の1文目）と、まとめた案件の2文目
  for (const section of ['公布（法律）', '法律案', '政令', '一般案件', '報告', '配布', '人事'])
    for (const mark of [undefined, '決定', '了解', '報告'] as const) look(`閣議 ${section}／${mark ?? '印なし'}`, cabinetItem('〇〇について', '内閣府', section, mark, '2026-12-04').how);
  for (const page of ['kakugi-meeting.html', 'kakugi-meeting-old.html', 'kakugi-sections-2026111701.html', 'kakugi-sections-2026120101.html'])
    for (const i of kakugiToItems(parseKakugiMeeting(utf8(page)), '2026120101', 'https://example.go.jp/k.html', NOW)) look(i.id, i.summary);
  const many = Array.from({ length: 5 }, (_, i) => ({ section: '一般案件', title: `令和7年度の報告${i}を国会に提出することについて（決定）`, raw: `令和７年度の報告${i}`, ministry: '財務省' }));
  look('閣議 まとめた案件', kakugiToItems(many, '2026112001', 'https://example.go.jp/k.html', NOW)[0].summary);
  // 意見募集：締切と分野のある・ない案件
  for (const i of pubcommentItems(parseFeed(utf8('pubcomment.xml')).entries, NOW)) look(i.id, i.summary);
  // 補助金：締切のある・ない補助金
  const body = JSON.parse(utf8('jgrants.json')) as { result: Record<string, unknown>[] };
  for (const g of body.result.map(grantFromApi).filter(g => g !== null)) {
    look(g.id, grantToItem(g, NOW).summary);
    look(`${g.id} 締切なし`, grantToItem({ ...g, end: null }, NOW).summary);
  }
  // 国会の議案：審議中・成立・公布（法律の番号のかっこ）・持ち越し（付託だけ）・出来事なし
  const keika = (name: string) => parseKeika(sjis(name));
  look('議案 審議中', billToItem(row({ title: keika('shugiin-keika-pending.html')['議案件名'], status: '参議院で審議中' }), keika('shugiin-keika-pending.html'), NOW).summary);
  look('議案 公布', billToItem(row({ no: '9', title: keika('shugiin-keika-promulgated.html')['議案件名'], status: '成立' }), keika('shugiin-keika-promulgated.html'), NOW).summary);
  look('議案 成立', billToItem(row({ no: '9', title: '〇〇法案', status: '成立' }), keika('shugiin-keika-pending.html'), NOW).summary);
  look('議案 持ち越し', billToItem(row({ kind: '衆法', kaiji: '221', title: keika('shugiin-keika-carried.html')['議案件名'], status: '衆議院で審議中' }), keika('shugiin-keika-carried.html'), NOW).summary);
  // 持ち越した法案が可決されたあと（「提出」の無い、付託から始まる文）
  look('議案 持ち越し 可決', billToItem(row({ kind: '衆法', kaiji: '221', title: '〇〇法案', status: '参議院で審議中' }), carriedPassed(), NOW).summary);
  look('議案 持ち越し 成立', billToItem(row({ kind: '衆法', kaiji: '221', title: '〇〇法案', status: '成立' }), carriedPassed(), NOW).summary);
  look('議案 出来事なし', billToItem(row({ kind: '参法', title: '〇〇法案', status: '参議院で審議中' }), {}, NOW).summary);
  // 結果の欄のことばや、いまの状態が「可決」「審議中」でない法案（閉会中審査・本院議了・撤回・状態の欄が空）
  for (const [note, status] of [['閉会中審査', '衆議院で閉会中審査'], ['否決', '本院議了'], ['審議未了', '未了'], ['空', '撤回'], ['撤回', '撤回'], ['空', '']] as const) look(`議案 ${note}／${status || '状態なし'}`, decidedIn(note, status));
  assert.deepEqual(plain, []);
});

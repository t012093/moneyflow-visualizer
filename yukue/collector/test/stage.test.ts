import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { UpdateItem } from '../../shared/types.ts';
import { classify, stageOf, STAGES } from '../src/classify.ts';
import { kakugiToItems, parseKakugiMeeting, rederiveKakugiItem } from '../src/sources/kakugi.ts';
import { classifyDefs } from '../src/sources/registry.ts';
import { reclassify } from '../src/store.ts';

/*
 * 段階は、このサイトが「いまこの段階です」と言うこと。題か説明のことば、または情報源の性質（閣議で決めた案件）が言うときだけ付く。
 * 分からないときは、どの種類でも段階なし（前は、制度は「検討」、補助金は「予告」、法律は「検討」を、分からないときの代わりに付けていた）。
 */

const NOW = new Date('2026-12-04T22:00:00Z'); // 日本時間 12月5日 7時
const c = (title: string, summary = '', ministry = '厚生労働省') => classify({ title, summary, ministry });
/** 段階の呼び名（段階がなければ null） */
const stage = (title: string, summary = '', ministry?: string) => c(title, summary, ministry).stage?.label ?? null;

test('段階：ことばがなければ、どの種類にも段階を付けない', () => {
  // 制度：報告書・会議の知らせ・データの更新は、制度がいまどの段階かを言っていない
  assert.deepEqual([c('令和8年度第2・四半期国庫の状況報告書（財務省調査）', '', '財務省').type, stage('令和8年度第2・四半期国庫の状況報告書（財務省調査）', '', '財務省')], ['system', null], '報告書');
  assert.deepEqual([c('高市総理は令和8年第18回経済財政諮問会議を開催しました', '', '首相官邸').type, stage('高市総理は令和8年第18回経済財政諮問会議を開催しました', '', '首相官邸')], ['system', null], '会議を開いた知らせ');
  assert.equal(stage('第140回社会保障審議会介護保険部会の開催について'), null, '審議会の開催の案内');
  assert.equal(stage('2026年11月9日 第138回社会保障審議会介護保険部会 議事録'), null, '議事録');
  assert.equal(stage('社会保障審議会（介護保険部会）'), null, '会のページ');
  assert.equal(stage('機能性表示食品制度届出データベース届出情報の更新 (12月1日)', '', '消費者庁'), null, 'データの更新');
  assert.equal(stage('「林政審議会」委員の公募について', '', '農林水産省'), null, '委員の公募');
  assert.equal(stage('情報通信審議会の公募委員の募集を開始しました', '', '総務省'), null, '委員の「募集を開始」は、制度が始まったのではない');
  // 法律：成立・公布・審議などのことばがなければ、段階なし（前は「検討」）
  assert.deepEqual([c('労働基準法等の一部を改正する法律について').type, stage('労働基準法等の一部を改正する法律について')], ['law', null]);
  // 補助金：公募・採択などのことばがなければ、段階なし（前は「予告」）。規則の上では、公募のことばがない題は補助金にならないので、締め切った知らせで確かめる
  assert.deepEqual([c('省エネ設備導入補助金の受付を終了しました', '', '経済産業省').type, stage('省エネ設備導入補助金の受付を終了しました', '', '経済産業省')], ['grant', null]);
  // 税と予算は、前から分からなければ段階なし
  assert.equal(stage('令和8年度税制改正について', '', '財務省'), null);
  assert.equal(stage('令和8年度予算の概要について', '', '財務省'), null);
});

test('段階：制度は、題と説明のことばが言う段階だけ', () => {
  assert.equal(stage('児童福祉施設の運営に関する指針について', 'この指針の改正案について、12月20日まで意見募集を行っています。', 'こども家庭庁'), '意見募集', '説明にだけ「意見募集」と書いてあっても、意見募集');
  assert.equal(stage('児童福祉施設の運営に関する指針について', '', 'こども家庭庁'), null, '説明がなければ、題からは分からない');
  // 説明の、これからのことや条件を言う文は、段階のことばとして読まない（起きたことではない）
  assert.equal(stage('児童福祉施設の運営に関する指針について', '指針は、12月中に決定する予定です。', 'こども家庭庁'), null, '「決定する予定」は、決めたことではない');
  assert.equal(stage('〇〇法の一部を改正する法律について', '法律の成立を前提に、準備を進めています。'), null, '「成立を前提に」は、成立したことではない');
  assert.equal(stage('〇〇法の一部を改正する法律について', '法律の成立を前提に、準備を進めています。この法律は11月28日に公布されました。'), '公布', '起きたことを言う文は読む');
  assert.deepEqual([c('令和8年度補正予算について', '補正予算の成立を前提に、事業の準備を進めています。', '財務省').type, stage('令和8年度補正予算について', '補正予算の成立を前提に、事業の準備を進めています。', '財務省')], ['budget', null], '予算も、成立を前提にした文からは「成立」と言わない');
  assert.equal(stage('「公益通報者保護法別表第八号の法律を定める政令の一部を改正する政令(案)」に関する御意見募集の結果を公表しました。', '', '消費者庁'), null, '意見募集の結果は、もう募集していない。決めたとは書いていない');
  assert.equal(stage('こども大綱の見直しに関する意見募集の結果と、こども大綱の決定について', '', 'こども家庭庁'), '決定', '結果といっしょに決めたと書いてあれば、決定');
  // 検討：「検討」ということばか、案（下書き）
  assert.equal(stage('第5回 困難な問題を抱える女性への支援に関する検討会を開催いたします'), '検討', '検討会の開催は、検討');
  assert.equal(stage('国民年金第3号被保険者制度等に関する検討会'), '検討');
  assert.equal(stage('「太陽電池廃棄物の再資源化等の推進に関する法律」の下位法令の策定等に係る検討会（第4回）の開催について', '', '環境省'), '検討', '会の名前の「策定」は、決めたことではない');
  assert.equal(stage('〇〇制度の見直しに向けた検討を開始しました'), '検討', '検討を「開始」しても、制度が始まったのではない');
  assert.equal(stage('〇〇制度の改正に向けた有識者検討会が発足'), '検討', '検討会の「発足」も、制度が始まったのではない');
  assert.equal(stage('〇〇制度の運用に関する省令案について'), '検討', '省令案は、決まる前の下書き');
  // 開始：「施行規則」「施行令」は法令の名前で、始まったことではない
  assert.equal(stage('土壌汚染対策法施行規則の一部を改正する省令等の公布について', '', '環境省'), '決定');
  assert.equal(stage('「特定外来生物による生態系等に係る被害の防止に関する法律施行令の一部を改正する政令」の閣議決定について', '', '環境省'), '決定');
  assert.equal(stage('こども誰でも通園制度の運用を開始しました', '', 'こども家庭庁'), '開始');
  // 決定：「公表」だけでは決めたとは言えない（議事録や調査の結果）。決めた・改訂したと書いてあれば決定
  assert.equal(stage('金融審議会「保険制度ワーキング・グループ」（第2回）議事録について公表しました。', '', '金融庁'), null);
  assert.equal(stage('後見制度支援預貯金・後見制度支援信託の導入状況調査の結果について公表しました。', '', '金融庁'), null);
  assert.equal(stage('「マネロン・テロ資金供与・拡散金融対策の推進に関する基本方針」を改訂しました（令和8年11月19日）', '', '財務省'), '決定');
  assert.equal(stage('日・インド間の二国間クレジット制度（JCM）の詳細規則（Operational Manual）を策定しました', '', '環境省'), '決定');
});

test('段階：「改正」は話題の名前。改正したと言う形のときだけ決定', () => {
  assert.equal(stage('〇〇制度の改正を求める要望書を受け取りました'), null, '改正を求める要望');
  assert.equal(stage('〇〇制度改正の方向性について'), null, '改正の方向性');
  assert.deepEqual([stage('〇〇制度の改正について（諮問）'), c('〇〇制度の改正について（諮問）').importance], [null, 40], '諮問は、改正を決めたことではない（決定の加点もない）');
  assert.equal(stage('〇〇制度の実施要領を改正しました'), '決定');
  assert.equal(stage('「金融商品取引業者等向けの総合的な監督指針」の一部改正について公表しました。', '', '金融庁'), '決定', '一部改正の公表（案ではない）');
  assert.equal(stage('〇〇ガイドラインの一部改正について公表する予定です'), null, '公表の予定');
  assert.equal(stage('外為法改正に伴う届出書及び報告書の取扱いについて（経過措置期間：令和9年1月4日～2月2日）', '', '財務省'), '決定', '「改正に伴う」は、改正があったことを言う');
  // 案（下書き）のことばに、「案内」「案件」は当たらない
  assert.equal(stage('〇〇制度の改正案内'), null);
  assert.equal(stage('〇〇制度の計画案件について'), null);
  assert.equal(stage('〇〇制度の改正案について'), '検討', '改正案は、決まる前の下書き');
});

test('段階：これからのこと・打ち消しは、段階のことばとして読まない', () => {
  // 題：段階のことばのすぐあとの「予定」「に向けた」
  assert.equal(stage('〇〇制度の運用を令和9年4月に開始予定'), null, '開始予定');
  assert.equal(stage('〇〇基本計画の取りまとめに向けた議論の整理'), null, '取りまとめに向けた');
  assert.equal(stage('〇〇基本計画を決定する予定です'), null, '決定する予定');
  assert.deepEqual([c('〇〇法の一部を改正する法律の成立に向けて').type, stage('〇〇法の一部を改正する法律の成立に向けて')], ['law', null], '法律の「成立に向けて」');
  assert.equal(stage('〇〇法の一部を改正する法律の施行予定について'), null, '法律の「施行予定」');
  assert.equal(stage('〇〇法の一部を改正する法律が成立しました'), '成立');
  // 説明：これからのことを言う形の文と、打ち消しの文
  assert.equal(stage('〇〇制度について', '4月1日から運用を開始します。'), null, '「開始します」は、これから');
  assert.equal(stage('〇〇制度について', '政府は、この制度の見直しを決定していません。'), null, '打ち消し');
  assert.equal(stage('〇〇制度について', '新しい基準は、来年4月に施行されます。'), null, '「施行されます」も、これから');
  assert.equal(stage('〇〇制度について', '4月1日から運用を開始しました。'), '開始', '起きたことを言う文は読む');
  assert.equal(stage('〇〇制度について', 'まず、基本方針を決定しました。'), '決定', '「まず、」は打ち消しではない');
  // 「意見を募集します」は、募集を始めたという知らせの決まった言い方。これからの形の文からも、意見募集のことばは読む
  assert.equal(stage('児童福祉施設の運営に関する指針について', '指針の改正案について、意見を募集します。', 'こども家庭庁'), '意見募集');
  assert.equal(stage('児童福祉施設の運営に関する指針について', '指針の改正案について、意見を募集します。改正は4月に施行します。', 'こども家庭庁'), '意見募集', 'ほかのことば（施行）は読まない');
});

test('段階：意見募集の「結果」は、意見募集の結果を言うときだけ', () => {
  assert.equal(stage('「令和7年度調査結果を踏まえた〇〇基準の改正案」に関する意見募集について'), '意見募集', '調査の結果を踏まえた案の、いま開いている意見募集');
  assert.equal(stage('〇〇制度の見直し案に関する意見募集の実施について', '検討会の検討結果を踏まえた見直し案について、意見を募集します。'), '意見募集');
  assert.equal(stage('〇〇制度の見直し案に関する意見募集の実施について', '検討会の検討結果を踏まえた見直し案について、意見を募集しています。'), '意見募集');
  assert.equal(stage('〇〇に関する意見募集の結果について'), null, '意見募集の結果');
  assert.equal(stage('〇〇に関するパブリック・コメントの結果を公表しました'), null);
  assert.equal(stage('〇〇に関する意見公募手続の実施結果について'), null);
});

test('段階：「審議会」「審議官」の審議は、国会の審議ではない', () => {
  const t = '関税・外国為替等審議会 関税分科会（令和8年11月20日開催）配付資料';
  assert.deepEqual([c(t, '', '財務省').type, stage(t, '', '財務省')], ['tax', null], '税の審議会の配付資料');
  const l = '労働政策審議会に対する「労働基準法の一部を改正する法律案要綱」の諮問について';
  assert.deepEqual([c(l).type, stage(l)], ['law', null], '法律案要綱の諮問は、国会の審議でも、閣議で決めた法律案でもない');
  assert.equal(stage('令和9年度予算の編成等に関する建議（財政制度等審議会）', '', '財務省'), '審議会の提言', '予算の審議会の建議は、国会の審議ではない');
  assert.equal(stage('〇〇法の一部を改正する法律案が衆議院で審議入り'), '国会審議');
  assert.equal(stage('〇〇法の一部を改正する法律案について', '', '経済産業省'), '閣議決定', 'ほかの法律案は、前からの決まりのまま');
  assert.equal(stage('第221回国会（常会）提出予定法律案について', '', '内閣官房'), null, '提出の予定');
});

test('段階：補助金は、公募・採択などのことばが言う段階だけ', () => {
  const g = (title: string, summary = '') => classify({ title, summary, ministry: '環境省' });
  assert.deepEqual([g('令和8年度〇〇支援事業補助金の受付について').type, g('令和8年度〇〇支援事業補助金の受付について').stage?.label], ['grant', '公募中'], '題に「公募」がなくても、受付なら公募中');
  assert.deepEqual([g('令和8年度〇〇補助金の交付決定について').type, g('令和8年度〇〇補助金の交付決定について').stage?.label], ['grant', '採択']);
  assert.equal(g('令和8年度再生材供給サプライチェーン構築支援事業 （うち、安定的な質・量の再生材を供給するための実証事業） の公募結果について').stage, undefined, '公募の結果は、受け付けているのではない');
  assert.equal(g('令和8年度運輸部門等の脱炭素化に向けた先進的システム社会実装促進事業の二次公募の公募結果及び三次公募について').stage?.label, '公募中', '結果のほかに三次公募があれば、公募中');
  assert.equal(g('令和9年度〇〇補助金の公募予告について').stage?.label, '予告', '予告は、ことばがあるときだけ');
  assert.equal(g('令和8年度〇〇補助金の公募について（採択予定件数10件）').stage?.label, '公募中', '「採択予定」は、採ったことではない');
  assert.equal(g('令和8年度〇〇補助金の公募について', '公募は11月30日で終了しました。').stage, undefined, '説明に終わったと書いてあれば、公募中とは言わない');
});

test('閣議案件：閣議で決めた案件は「閣議決定」。答弁書も、決めたもの。配っただけの資料と報告は、決めたことにしない', () => {
  const url = 'https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026120401.html';
  const items = kakugiToItems([
    { section: '一般案件', title: '都市再生基本方針の一部変更について（決定）', raw: '都市再生基本方針の一部変更について（決定）', ministry: '（国土交通省）' },
    { section: '国会提出案件', title: '衆議院議員小川淳也（中道）提出妊娠中の休養に係る所得保障及びこども誰でも通園制度の拡充に関する質問に対する答弁書について（決定）', raw: '答弁書', ministry: '（こども家庭庁）' },
    { section: '一般案件', title: '〇〇に関する基本的な方針について（了解）', raw: '方針', ministry: '（内閣府）' },
    { section: '一般案件', title: '〇〇白書について（報告）', raw: '白書', ministry: '（内閣府）' }
  ], '2026120401', url, NOW);
  const [plan, answer, agreed, report] = items;
  assert.deepEqual([plan.type, plan.stage?.label, plan.stage?.index, plan.summary], ['system', '閣議決定', 2, '12月4日の閣議で決定。'], '題に「基本方針」があって規則が制度と読んでも、閣議で決めたなら閣議決定');
  assert.deepEqual([answer.type, answer.stage?.label, answer.noise], ['system', '閣議決定', true], '題に「制度」があっても、閣議で決めた答弁書');
  assert.equal(agreed.stage?.label, '閣議了解');
  assert.deepEqual([report.type, report.stage, report.summary], ['system', undefined, '12月4日の閣議で報告。'], '報告は、決めたことではない');
  // ページの「配布」の欄（用語解説：閣議席上に資料を配布するもの）は、印がない。決めたことにしない
  const old = kakugiToItems(parseKakugiMeeting(readFileSync(new URL('./fixtures/kakugi-meeting-old.html', import.meta.url), 'utf8')), '2026010901', url, NOW);
  const handed = old.find(i => i.title === '家計調査報告')!;
  assert.deepEqual([handed.stage, handed.summary, handed.noise], [undefined, '1月9日の閣議で、資料として配布。', true]);
  assert.ok(old.filter(i => i !== handed && i.type === 'system').every(i => i.stage), '印のある案件は、決めた・了解した段階');
});

test('閣議案件：保存した一覧に、いまの決まりを当て直す（説明の1文目から閣議での扱いを読む）', () => {
  const base: UpdateItem = {
    id: 'kakugi:2026120401:44fb94d5b5fc', date: '2026-12-04', type: 'system', theme: 'other', title: '都市再生基本方針の一部変更について',
    summary: '12月4日の閣議で決定。', ministry: '国土交通省', links: [{ name: '首相官邸 閣議案件', url: 'https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026120401.html#:~:text=a' }],
    sourceId: 'kakugi', firstSeen: NOW.toISOString(), importance: 51, enriched: 'rules', stage: stageOf('system', 0)
  };
  const fixed = rederiveKakugiItem(base);
  assert.deepEqual([fixed.stage?.label, fixed.importance], ['閣議決定', 63], '前の決まりの「検討」を、閣議決定に。重要度も付け直す');
  assert.deepEqual(rederiveKakugiItem(fixed), fixed, '2回目は変わらない');
  const grouped = { ...base, summary: '12月4日の閣議で決定。同じ種類の案件が、ほかに3件あります。' };
  assert.equal(rederiveKakugiItem(grouped).stage?.label, '閣議決定', 'まとめた案件も');
  const reported = rederiveKakugiItem({ ...base, summary: '12月4日の閣議で報告。' });
  assert.equal(reported.stage, undefined);
  // 公布・政令の欄は、欄で段階を決めているので触らない。AIが整えた項目にも触らない
  const order = { ...base, id: 'kakugi:x:1', summary: '12月4日の閣議で、政令を決定。', stage: stageOf('system', 2, '政令を決定') };
  assert.equal(rederiveKakugiItem(order), order);
  const ai = { ...base, id: 'kakugi:x:2', enriched: 'ai' as const };
  assert.equal(rederiveKakugiItem(ai), ai);
  // reclassify コマンドが、閣議案件にもこれを当てる
  const r = reclassify([base, order, ai], classifyDefs());
  assert.deepEqual(r.changed.map(i => [i.id, i.stage?.label]), [[base.id, '閣議決定']]);
});

test('閣議案件：前の決まりが「決定」と書いた配布の欄の資料を、当て直しで「資料として配布」に戻す', () => {
  // 保存した一覧にあった形（12月1日の回の「配布：労働力調査報告（総務省）」。前の決まりは、印のない案件をすべて「決定」と書いていた）
  const stored: UpdateItem = {
    id: 'kakugi:2026120101:6cfdedf5bc8d', date: '2026-12-01', type: 'system', theme: 'other', title: '労働力調査報告', summary: '12月1日の閣議で決定。', ministry: '総務省',
    stage: stageOf('system', 2, '閣議決定'), links: [{ name: '首相官邸 閣議案件', url: 'https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026120101.html#:~:text=%E5%8A%B4' }],
    sourceId: 'kakugi', firstSeen: NOW.toISOString(), importance: 15, noise: true, enriched: 'rules'
  };
  const fixed = rederiveKakugiItem(stored);
  assert.deepEqual([fixed.summary, fixed.stage, fixed.type, fixed.noise], ['12月1日の閣議で、資料として配布。', undefined, 'system', true]);
  assert.deepEqual(rederiveKakugiItem(fixed), fixed, '2回目は変わらない');
  assert.deepEqual(reclassify([stored], classifyDefs()).changed.map(i => [i.summary, i.stage]), [['12月1日の閣議で、資料として配布。', undefined]], 'reclassify コマンドも');
  // 決めた案件の名前は「…について」で終わる。定型の扱いの案件でも、閣議決定のまま
  const honours = { ...stored, id: 'kakugi:2026120101:131c30110112', title: '元大蔵事務官宮城健藏外105名の叙位又は叙勲について' };
  assert.deepEqual([rederiveKakugiItem(honours).stage?.label, rederiveKakugiItem(honours).summary], ['閣議決定', '12月1日の閣議で決定。']);
  // 配布の資料は定型の扱いだったので、定型でない案件は、題の書き方だけでは配布にしない
  const decided: UpdateItem = { ...stored, title: '〇〇基本方針', importance: 63 };
  delete decided.noise;
  assert.equal(rederiveKakugiItem(decided).summary, '12月1日の閣議で決定。');
  // 了解・報告と書いた案件は、そのまま
  assert.equal(rederiveKakugiItem({ ...stored, summary: '12月1日の閣議で報告。' }).summary, '12月1日の閣議で報告。');
  // ページを読んで確かめた回の外では、題の形だけで「配布」と書き換えない（いまの決まりで集めた「決定」は、そのまま）
  for (const title of ['〇〇外3名の叙位又は叙勲', '衆議院議員〇〇提出〇〇に関する質問に対する答弁書']) {
    const later: UpdateItem = { ...stored, id: 'kakugi:2026120801:0123456789ab', date: '2026-12-08', title, summary: '12月8日の閣議で決定。' };
    const again = rederiveKakugiItem(later);
    assert.deepEqual([again.summary, again.stage?.label], ['12月8日の閣議で決定。', '閣議決定'], title);
  }
  // 見分けのもとにした、ページの書き方：テストの2つのページでは、印のある欄（一般案件・国会提出案件・人事）の案件の名前は
  // 「…について」で終わり、配布の欄の資料はそうでない
  for (const f of ['kakugi-meeting.html', 'kakugi-meeting-old.html']) {
    const parsed = parseKakugiMeeting(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8'));
    for (const it of parsed.filter(i => ['一般案件', '国会提出案件', '人事'].includes(i.section))) assert.match(it.title, /について（(?:決定|了解|報告)）$/, `${f}: ${it.title}`);
    for (const it of parsed.filter(i => i.section === '配布')) assert.doesNotMatch(it.title, /について$/, `${f}: ${it.title}`);
  }
});

test('段階：どの種類の段階も、段階の並びの中にある', () => {
  for (const [type, steps] of Object.entries(STAGES)) assert.ok(steps.length >= 4, type);
  // 前の決まりで「分からないとき」に付いていた1段目は、ことばがあるときだけ付く
  assert.equal(stage('〇〇制度について'), null);
  assert.equal(stage('〇〇制度の検討について'), '検討');
});

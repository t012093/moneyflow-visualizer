import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { UpdateItem } from '../../shared/types.ts';
import { classify, stageOf, STAGES } from '../src/classify.ts';
import { cabinetMismatches, fillSections, kakugiToItems, parseKakugiMeeting, rederiveKakugiItem } from '../src/sources/kakugi.ts';
import { classifyDefs, LIST_PAGES, RSS_FEEDS } from '../src/sources/registry.ts';
import { classifyFor } from '../src/sources/rss.ts';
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
  assert.equal(stage('「特定外来生物による生態系等に係る被害の防止に関する法律施行令の一部を改正する政令」の閣議決定について', '', '環境省'), '政令を決定', '閣議案件の政令の欄と同じ');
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

test('段階：講演・あいさつ・表敬・会談・視察の知らせには、題に段階や重いことばがあっても段階を付けず、軽い知らせとする', () => {
  const talk = '村上 茂久様に「行政官の基礎教養としての決算分析」について、ご講演いただきました';
  assert.deepEqual([c(talk, '', '財務省').type, stage(talk, '', '財務省')], ['budget', null], '講演の題の「決算」は、決算の段階ではない');
  // ほかの講演の知らせ（題に重いことばがないもの）と同じ、軽い知らせ。重さも、軽い知らせの上限まで
  assert.equal(c(talk, '', '財務省').noise, true);
  assert.ok(c(talk, '', '財務省').importance <= 15, `重さ ${c(talk, '', '財務省').importance}`);
  assert.equal(stage('大臣が補正予算の成立を受けてあいさつ', '', '財務省'), null, 'あいさつ');
  assert.equal(stage('副大臣が補正予算の執行状況を視察', '', '財務省'), null, '視察');
  assert.equal(stage('令和7年度決算の概要', '', '財務省'), '決算', '講演などでなければ、前からの決まりのまま');
  assert.equal(stage('令和8年度補正予算が成立しました', '', '財務省'), '成立');
});

test('段階：会談・視察が「…を踏まえた」「…を受けて」の形で、きっかけとして出てくるだけなら、そのあとに書いてある発表として読む（軽い知らせにしない）', () => {
  const of = (title: string) => { const r = c(title, '', '内閣府'); return [r.noise ?? false, r.stage?.label ?? null]; };
  // 会談や視察は、きっかけとして出てくるだけ。決めたことの発表
  assert.deepEqual(of('日米首脳会談の成果を踏まえた総合経済対策を閣議決定'), [false, '決定']);
  assert.deepEqual(of('日米首脳会談の成果を踏まえた総合経済対策の閣議決定について'), [false, '決定']);
  assert.deepEqual(of('被災地の視察を踏まえた令和8年度補正予算が成立しました。'), [false, '成立']);
  // 会談のことばが無い同じ発表と、同じ読み方（種類・段階・重さ）
  assert.deepEqual(c('日米首脳会談の成果を踏まえた総合経済対策を閣議決定', '', '内閣府'), c('総合経済対策を閣議決定', '', '内閣府'));
  // 題の終わり方にはよらない（終わりのかっこ書き・「策定しました」・「…を受け、」）
  assert.deepEqual(of('被災地視察を踏まえた補正予算を閣議決定（令和8年12月12日）'), [false, '政府案']);
  assert.deepEqual(of('日米首脳会談を受けた関税措置に関する政令を閣議決定しました（概要）'), [false, '政令を決定']);
  assert.deepEqual(of('日米首脳会談を受け、関税措置に関する政令を閣議決定'), [false, '政令を決定']);
  assert.deepEqual(of('日米首脳会談を踏まえた総合経済対策を策定しました'), [false, null]);
  assert.deepEqual(of('日米首脳会談に基づく関税措置を閣議決定'), [false, '閣議決定']);
});

test('段階：出来事で始まり、話題で終わる題は、終わりが成立や閣議決定でも、出来事の知らせ（段階を付けず、軽い知らせ）', () => {
  const of = (title: string) => { const r = c(title, '', '内閣府'); return [r.noise ?? false, r.stage?.label ?? null, r.importance <= 15]; };
  for (const title of [
    '副大臣あいさつ：令和8年度補正予算の成立について',
    '講演録：補正予算の成立',
    '総理挨拶　令和9年度予算の成立',
    '大臣講演　総合経済対策の閣議決定について',
    '被災地視察報告　激甚災害指定を閣議決定',
    '日英外相会談で大筋合意が成立',
    '〇〇大使による表敬　改正法の成立について',
    '第3回講演会の開催が成立しました',
    // 題の終わりが出来事（講演・あいさつ・会談）
    '「総合経済対策の閣議決定」について、大臣が講演',
    '大臣が補正予算の成立を受けてあいさつ',
    '総合経済対策の閣議決定を受けた日米財務相会談',
    // きっかけの会談のあとに書いてあるのも、出来事
    '日米首脳会談を踏まえた大臣講演',
    // 「…を踏まえ」「…を受け」が、会談・視察に続いていない（かっこ・「、」をはさむ。受け入れる。表敬を受ける）
    '日米財務相会談について（総合経済対策の閣議決定について）',
    '党首会談でも合意に至らず、令和8年度補正予算は不成立',
    '首脳会談を受け入れ、補正予算が成立',
    '〇〇大使の表敬を受けた補正予算の成立について'
  ]) assert.deepEqual(of(title), [true, null, true], title);
  // きっかけの形でも、題に重いことばが無ければ、ほかの定型の発表と同じに、軽い知らせのまま
  assert.deepEqual(of('日米首脳会談を受けた総理発言'), [true, null, true]);
  assert.deepEqual(of('被災地の視察を踏まえた支援パッケージを公表'), [true, null, true]);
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
  assert.deepEqual([plan.type, plan.stage?.label, plan.stage?.index, plan.summary], ['system', '閣議決定', 2, '12月4日の閣議で決定されました。'], '題に「基本方針」があって規則が制度と読んでも、閣議で決めたなら閣議決定');
  assert.deepEqual([answer.type, answer.stage?.label, answer.noise], ['system', '閣議決定', true], '題に「制度」があっても、閣議で決めた答弁書');
  assert.equal(agreed.stage?.label, '閣議了解');
  assert.deepEqual([report.type, report.stage, report.summary], ['system', undefined, '12月4日の閣議で報告されました。'], '報告は、決めたことではない');
  // ページの「配布」の欄（用語解説：閣議席上に資料を配布するもの）は、印がない。決めたことにしない
  const old = kakugiToItems(parseKakugiMeeting(readFileSync(new URL('./fixtures/kakugi-meeting-old.html', import.meta.url), 'utf8')), '2026010901', url, NOW);
  const handed = old.find(i => i.title === '家計調査報告')!;
  assert.deepEqual([handed.stage, handed.summary, handed.noise], [undefined, '1月9日の閣議で、資料として配布されました。', true]);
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
  assert.equal(fixed.theme, 'infra', '分野も、集めたときと同じ呼び方で決め直す（題の「都市再生」で公共事業・防災）');
  assert.deepEqual(rederiveKakugiItem(fixed), fixed, '2回目は変わらない');
  const grouped = { ...base, summary: '12月4日の閣議で決定。同じ種類の案件が、ほかに3件あります。' };
  assert.equal(rederiveKakugiItem(grouped).stage?.label, '閣議決定', 'まとめた案件も');
  const reported = rederiveKakugiItem({ ...base, summary: '12月4日の閣議で報告。' });
  assert.equal(reported.stage, undefined);
  // 説明の1文目は、です・ますの言い方にする（扱いは同じ）
  assert.equal(fixed.summary, '12月4日の閣議で決定されました。');
  assert.equal(rederiveKakugiItem(grouped).summary, '12月4日の閣議で決定されました。同じ種類の案件が、ほかに3件あります。');
  assert.equal(reported.summary, '12月4日の閣議で報告されました。');
  // 公布・政令の欄は、欄で段階を決めているので、種類や段階には触らない（前の言い方なら、言い方だけ直す）。AIが整えた項目には触らない
  // （この項目の分野は、いまの決まりで集めたときのまま）
  const order = { ...base, id: 'kakugi:x:1', theme: 'infra' as const, summary: '12月4日の閣議で、政令が決定されました。', stage: stageOf('system', 2, '政令を決定') };
  assert.equal(rederiveKakugiItem(order), order);
  assert.deepEqual(rederiveKakugiItem({ ...order, summary: '12月4日の閣議で、政令を決定。' }), order);
  assert.deepEqual(rederiveKakugiItem({ ...order, summary: '12月4日の閣議で、公布を決定。' }), { ...order, summary: '12月4日の閣議で、公布が決定されました。' });
  assert.deepEqual(rederiveKakugiItem({ ...order, summary: '12月4日の閣議で、法律案を決定。国会に提出される。' }), { ...order, summary: '12月4日の閣議で、法律案が決定されました。国会に提出されます。' });
  const ai = { ...base, id: 'kakugi:x:2', enriched: 'ai' as const };
  assert.equal(rederiveKakugiItem(ai), ai);
  // reclassify コマンドが、閣議案件にもこれを当てる
  const r = reclassify([base, order, ai], classifyDefs());
  assert.deepEqual(r.changed.map(i => [i.id, i.stage?.label]), [[base.id, '閣議決定']]);
});

test('閣議案件：前の決まりが「決定」と書いた配布の欄の資料を、当て直しで「資料として配布」に戻す', () => {
  // 保存した一覧にあった形（12月1日の回の「配布：労働力調査報告（総務省）」。前の決まりは、印のない案件をすべて「決定」と書いていた）
  const pageUrl = 'https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026120101.html';
  const page = parseKakugiMeeting(readFileSync(new URL('./fixtures/kakugi-sections-2026120101.html', import.meta.url), 'utf8'));
  const stored: UpdateItem = {
    id: 'kakugi:2026120101:6cfdedf5bc8d', date: '2026-12-01', type: 'system', theme: 'other', title: '労働力調査報告', summary: '12月1日の閣議で決定。', ministry: '総務省',
    stage: stageOf('system', 2, '閣議決定'), links: [{ name: '首相官邸 閣議案件', url: `${pageUrl}#:~:text=%E5%8A%B4` }],
    sourceId: 'kakugi', firstSeen: NOW.toISOString(), importance: 15, noise: true, enriched: 'rules'
  };
  // 欄が項目に残っていなければ、題の形からは決めない（保存したときの扱いのまま。言い方だけ、です・ますに）
  assert.deepEqual(rederiveKakugiItem(stored), { ...stored, summary: '12月1日の閣議で決定されました。' }, '欄のない項目は、説明の1文目が言う扱いのまま');
  // その回のページから欄を書き入れると（fill-kakugi）、当て直しで「資料として配布」に戻る
  const [withSection] = fillSections([stored], pageUrl, page).items;
  assert.deepEqual([withSection.section, withSection.mark], ['配布', undefined]);
  const fixed = rederiveKakugiItem(withSection);
  assert.deepEqual([fixed.summary, fixed.stage, fixed.type, fixed.noise], ['12月1日の閣議で、資料として配布されました。', undefined, 'system', true]);
  assert.deepEqual(rederiveKakugiItem(fixed), fixed, '2回目は変わらない');
  assert.deepEqual(reclassify([withSection], classifyDefs()).changed.map(i => [i.summary, i.stage]), [['12月1日の閣議で、資料として配布されました。', undefined]], 'reclassify コマンドも');
  // 決めた案件（人事の欄、（決定）の印）は、定型の扱いでも閣議決定のまま
  const honours = { ...stored, id: 'kakugi:2026120101:131c30110112', title: '元大蔵事務官宮城健藏外105名の叙位又は叙勲について' };
  const [honoursFilled] = fillSections([honours], pageUrl, page).items;
  assert.deepEqual([honoursFilled.section, honoursFilled.mark], ['人事', '決定'], 'リンクの位置が合わなくても、案件名（ページの全角の数字は半角にそろえたもの）で合わせる');
  assert.deepEqual([rederiveKakugiItem(honours).stage?.label, rederiveKakugiItem(honours).summary], ['閣議決定', '12月1日の閣議で決定されました。']);
  assert.deepEqual([rederiveKakugiItem(honoursFilled).stage?.label, rederiveKakugiItem(honoursFilled).summary], ['閣議決定', '12月1日の閣議で決定されました。']);
  // 定型でない案件も、題の書き方だけでは配布にしない
  const decided: UpdateItem = { ...stored, title: '〇〇基本方針', importance: 63 };
  delete decided.noise;
  assert.equal(rederiveKakugiItem(decided).summary, '12月1日の閣議で決定されました。');
  // 了解・報告と書いた案件は、その扱いのまま
  assert.equal(rederiveKakugiItem({ ...stored, summary: '12月1日の閣議で報告。' }).summary, '12月1日の閣議で報告されました。');
  // ページを読んで確かめた回の外では、題の形だけで「配布」と書き換えない（いまの決まりで集めた「決定」は、そのまま）
  for (const title of ['〇〇外3名の叙位又は叙勲', '衆議院議員〇〇提出〇〇に関する質問に対する答弁書']) {
    const later: UpdateItem = { ...stored, id: 'kakugi:2026120801:0123456789ab', date: '2026-12-08', title, summary: '12月8日の閣議で決定。' };
    const again = rederiveKakugiItem(later);
    assert.deepEqual([again.summary, again.stage?.label], ['12月8日の閣議で決定されました。', '閣議決定'], title);
  }
  // 見分けのもとにした、ページの書き方：テストの2つのページでは、印のある欄（一般案件・国会提出案件・人事）の案件の名前は
  // 「…について」で終わり、配布の欄の資料はそうでない
  for (const f of ['kakugi-meeting.html', 'kakugi-meeting-old.html']) {
    const parsed = parseKakugiMeeting(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8'));
    for (const it of parsed.filter(i => ['一般案件', '国会提出案件', '人事'].includes(i.section))) assert.match(it.title, /について（(?:決定|了解|報告)）$/, `${f}: ${it.title}`);
    for (const it of parsed.filter(i => i.section === '配布')) assert.doesNotMatch(it.title, /について$/, `${f}: ${it.title}`);
  }
});

test('閣議案件：集めるときに欄と印を項目に残し、当て直しはそれから決める（集めたときと同じになる）', () => {
  const pageUrl = 'https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026120101.html';
  const items = kakugiToItems(parseKakugiMeeting(readFileSync(new URL('./fixtures/kakugi-sections-2026120101.html', import.meta.url), 'utf8')), '2026120101', pageUrl, NOW);
  assert.deepEqual(items.map(i => [i.section, i.mark ?? null, i.summary, i.stage?.label ?? null]), [
    ['一般案件', '決定', '12月1日の閣議で決定されました。', '閣議決定'],
    ['国会提出案件', '決定', '12月1日の閣議で決定されました。', '閣議決定'],
    ['国会提出案件', '決定', '12月1日の閣議で決定されました。', '閣議決定'],
    ['政令', '決定', '12月1日の閣議で、政令が決定されました。', '政令を決定'],
    ['人事', '決定', '12月1日の閣議で決定されました。', '閣議決定'],
    ['配布', null, '12月1日の閣議で、資料として配布されました。', null]
  ]);
  assert.equal(items[5].title, '労働力調査報告', '印のない資料の名前はそのまま');
  for (const i of items) assert.deepEqual(rederiveKakugiItem(i), i, `当て直しても同じ：${i.title}`);
  assert.deepEqual(cabinetMismatches(items), []);
  // 欄があれば、説明の1文目が言う扱いより、欄と印が先（前の決まりで「決定」と書いた資料も、欄から「資料として配布」に戻る）。2文目からは残す
  const handed = { ...items[5], summary: '12月1日の閣議で決定。同じ種類の案件が、ほかに3件あります。', stage: stageOf('system', 2, '閣議決定') };
  assert.deepEqual([rederiveKakugiItem(handed).summary, rederiveKakugiItem(handed).stage], ['12月1日の閣議で、資料として配布されました。同じ種類の案件が、ほかに3件あります。', undefined]);
  // 了解の印なら閣議了解。報告の欄・印なら段階なし
  assert.equal(rederiveKakugiItem({ ...items[0], mark: '了解' }).stage?.label, '閣議了解');
  assert.equal(rederiveKakugiItem({ ...items[0], mark: '了解' }).summary, '12月1日の閣議で了解されました。');
  assert.deepEqual([rederiveKakugiItem({ ...items[0], mark: '報告' }).summary, rederiveKakugiItem({ ...items[0], mark: '報告' }).stage], ['12月1日の閣議で報告されました。', undefined]);
  // 欄のない項目（欄を保存する前に集め、ページを読み直せなかったもの）は、説明の1文目が言う扱いのまま（言い方だけ、です・ますに）
  const bare = { ...items[5], summary: '12月1日の閣議で決定。', stage: stageOf('system', 2, '閣議決定') };
  delete bare.section;
  assert.deepEqual(rederiveKakugiItem(bare), { ...bare, summary: '12月1日の閣議で決定されました。', importance: rederiveKakugiItem(bare).importance });
  assert.equal(rederiveKakugiItem(bare).summary, '12月1日の閣議で決定されました。');
});

test('閣議案件：閣議で決めた案件はちょうどその段階、報告と配った資料は題のことばがあっても段階なし', () => {
  const at = (title: string, mark: '決定' | '了解' | '報告' | undefined, section = '一般案件') => {
    const [i] = kakugiToItems([{ section, title: mark ? `${title}（${mark}）` : title, raw: title, ministry: '（財務省）' }], '2026122601', 'https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026122601.html', NOW);
    return [i.type, i.stage?.label ?? null, i.summary];
  };
  // 税の段階の並びには「閣議決定」がある。題の「大綱」で「与党大綱」にしない
  assert.deepEqual(at('令和9年度税制改正の大綱について', '決定'), ['tax', '閣議決定', '12月26日の閣議で決定されました。']);
  // 始めると決めたのであって、始まったのではない
  assert.deepEqual(at('〇〇制度の運用を開始することについて', '決定'), ['system', '閣議決定', '12月26日の閣議で決定されました。']);
  assert.deepEqual(at('〇〇制度の運用を開始することについて', '了解'), ['system', '閣議了解', '12月26日の閣議で了解されました。']);
  // 予算の並び（概算要求・政府案・国会審議・成立・執行・決算）には閣議の段階がないので、題のことばのまま
  assert.deepEqual(at('令和9年度予算編成の基本方針について', '決定'), ['budget', '編成中', '12月26日の閣議で決定されました。']);
  // 報告・配布：題が段階のことばを言っていても、閣議で決めたのではない
  assert.deepEqual(at('令和9年度税制改正の大綱について', '報告'), ['tax', null, '12月26日の閣議で報告されました。']);
  assert.deepEqual(at('〇〇制度の運用を開始することについて', undefined, '報告'), ['system', null, '12月26日の閣議で報告されました。']);
  assert.deepEqual(at('令和9年度予算編成の基本方針', undefined, '配布'), ['budget', null, '12月26日の閣議で、資料として配布されました。']);
  assert.deepEqual(at('〇〇制度の運用開始', undefined, '配布'), ['system', null, '12月26日の閣議で、資料として配布されました。']);
});

test('閣議案件：保存した項目に、その回のページの欄と印を、リンクの位置か案件名で合わせて書き入れる', () => {
  const pageUrl = 'https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026111701.html';
  const page = parseKakugiMeeting(readFileSync(new URL('./fixtures/kakugi-sections-2026111701.html', import.meta.url), 'utf8'));
  const collected = kakugiToItems(page, '2026111701', pageUrl, NOW);
  // 欄を保存する前に集めた形（欄と印を外す）
  const stored = collected.map(i => { const o = { ...i }; delete o.section; delete o.mark; return o; });
  const r = fillSections(stored, pageUrl, page);
  assert.equal(r.unmatched.length, 0);
  assert.deepEqual(r.items.map(i => [i.section, i.mark ?? null]), collected.map(i => [i.section, i.mark ?? null]), 'リンクの位置で、集めたときと同じ欄と印');
  // リンクがずれていても、案件名がそのまま同じなら合わせる
  const moved = { ...stored[0], links: [{ name: '首相官邸 閣議案件', url: `${pageUrl}#:~:text=x` }] };
  assert.deepEqual(fillSections([moved], pageUrl, page).items.map(i => i.section), [collected[0].section]);
  // どちらでも合わなければ、名前を返してそのまま。ほかの回の項目・欄をもう持つ項目・ほかの情報源の項目には触らない
  const unknown = { ...moved, id: 'kakugi:2026111701:000000000000', title: 'ページにない案件について' };
  const other = { ...stored[0], links: [{ name: '首相官邸 閣議案件', url: 'https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026112001.html#:~:text=x' }] };
  const done = { ...collected[0], section: '一般案件' };
  const feed = { ...stored[0], sourceId: 'cao' };
  const r2 = fillSections([unknown, other, done, feed], pageUrl, page);
  assert.deepEqual(r2.unmatched.map(i => i.id), [unknown.id]);
  assert.deepEqual(r2.filled, []);
  assert.deepEqual(r2.items, [unknown, other, done, feed]);
  // 同じ案件名がページに2つあれば、案件名では合わせない
  const twice = [...page, { ...page[0], section: '配布', raw: `${page[0].raw}　` }];
  assert.deepEqual(fillSections([moved], pageUrl, twice).unmatched.map(i => i.id), [moved.id]);
});

test('閣議案件のデータの確かめ：配った資料や報告に段階や「決定」があれば、決めた案件がその段階でなければ、知らせる', () => {
  const pageUrl = 'https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026120101.html';
  const items = kakugiToItems(parseKakugiMeeting(readFileSync(new URL('./fixtures/kakugi-sections-2026120101.html', import.meta.url), 'utf8')), '2026120101', pageUrl, NOW);
  assert.deepEqual(cabinetMismatches(items), []);
  // 前の決まりで保存されていた形：配布の欄の資料に「閣議決定」の段階と「決定」の説明
  const old = { ...items[5], summary: '12月1日の閣議で決定。', stage: stageOf('system', 2, '閣議決定') };
  assert.deepEqual(cabinetMismatches([old]), [`${old.id}（配布）労働力調査報告：配った資料や報告に、段階「閣議決定」が付いています。配った資料や報告の説明に「決定」と書いてあります`]);
  // 報告の印の案件も同じ
  assert.match(cabinetMismatches([{ ...items[0], mark: '報告' }]).join(), /段階「閣議決定」が付いています。配った資料や報告の説明に「決定」と書いてあります$/);
  // （決定）の印の案件が、ほかの段階や「報告」の説明なら知らせる（前の決まりの「開始」、題のことばの「与党大綱」）
  assert.equal(cabinetMismatches([{ ...items[0], stage: stageOf('system', 3) }]).length, 1);
  assert.equal(cabinetMismatches([{ ...items[0], type: 'tax', stage: stageOf('tax', 1) }]).length, 1);
  assert.equal(cabinetMismatches([{ ...items[0], summary: '12月1日の閣議で報告。' }]).length, 1);
  assert.match(cabinetMismatches([{ ...items[0], mark: '了解' }]).join(), /説明の1文目が「…の閣議で了解されました。」ではありません。段階が「閣議了解」ではありません（閣議決定）$/, '印が了解なのに、決定と書いてある');
  // です・ますにそろえる前の言い方のままなら知らせる（reclassify で直す）
  assert.match(cabinetMismatches([{ ...items[0], summary: '12月1日の閣議で決定。' }]).join(), /説明の1文目が「…の閣議で決定されました。」ではありません$/);
  // 予算の並びには閣議の段階がないので、段階の名前は見ない。欄を持たない項目・AIが整えた項目・公布などの欄は見ない
  assert.deepEqual(cabinetMismatches([{ ...items[0], type: 'budget', stage: stageOf('budget', 5) }]), []);
  const bare = { ...old };
  delete bare.section;
  assert.deepEqual(cabinetMismatches([bare, { ...old, enriched: 'ai' }, items[3]]), []);
});

/**
 * 段階の表：[題, 説明, 付くはずの段階（なければ null）, 種類（確かめるときだけ）, 重要度（確かめるときだけ）]。
 * 前半は、検証で見つかった読み違いの形（終わった意見募集を「意見募集」と読む、決まった結びの句で段階を落とす、
 * 予定・求め・条件・打ち消し・話題の名前で段階を付ける）。後半は、yukue/data に入っている実際の題と説明で、
 * 規則を締めても、本当に起きた段階を落とさないことを確かめる（いまの規則が付ける段階のまま）
 */
type Row = [title: string, summary: string, stage: string | null, type?: string, importance?: number];
const TABLE: [group: string, rows: Row[]][] = [
  ['意見募集の結果は、もう募集していない（かっこの別名や「について」をはさんでも、説明の文がこれからの形でも）', [
    ['「〇〇基本方針の改定案」に対する意見募集（パブリック・コメント）の結果について', '', null, 'system'],
    ['「〇〇省令案」に関する御意見募集（パブリックコメント）の結果について', '', null, 'system'],
    ['〇〇告示案に関する意見募集（結果）', '', null, 'system'],
    ['〇〇省令案に対する意見の募集について（結果）', '', null, 'system'],
    ['〇〇省令案について', '意見募集の結果を公表します。', null, 'system'],
    ['〇〇省令案について', '〇〇省令案について意見募集を行いましたので、その結果を公表します。', null, 'system'],
    ['〇〇省令案に関する意見募集の結果について', '', null, 'system'],
    // 実際の題（保存した一覧）：かっこの別名のあとに「について」が続くのは、いま開いている意見募集
    ['「水質汚濁防止法施行規則等の一部を改正する省令の一部を改正する省令案」に関する意見募集（パブリック・コメント）について', '', '意見募集', 'system'],
    ['〇〇に関する意見募集の予定について', '', null, 'system'],
    // 寄せられた意見を言う題も、結果の発表（検証で指摘）
    ['〇〇案に対する意見募集で寄せられた御意見について', '', null, 'system'],
    ['〇〇案に対する意見募集に寄せられた意見の概要と考え方', '', null, 'system'],
    // 説明の文が、前の意見募集の結果を踏まえて改めて意見を募るなら、いま開いている意見募集（検証で指摘：前は段階を落としていた）
    ['〇〇省令案に関する意見募集について', '前回の意見募集の結果を踏まえ、改めて意見を募集します。', '意見募集', 'system'],
    ['〇〇省令案に関する意見募集について', '前回の意見募集の結果を踏まえ、改めて意見を募集しています。', '意見募集', 'system'],
    // 結果を踏まえて決めた・公布したなら、同じ文の公布も読む（前は、結果のことばだけを読んで公布を落としていた）。決める前なら段階なし
    ['〇〇省令案に関する意見募集について', '意見募集の結果を踏まえ、省令を公布しました。', '決定', 'system'],
    ['〇〇省令案に関する意見募集について', '意見募集の結果を公表するとともに、省令を公布しました。', '決定', 'system'],
    ['〇〇省令案に関する意見募集について', '意見募集の結果を踏まえ、省令を改正します。', null, 'system'],
    // いま開いている意見募集の知らせによくある、寄せられた意見の扱いや、結果をいつ出すかの文は、結果の知らせではない（2回目の検証で指摘：前は段階を落としていた）
    ['〇〇省令案に関する意見募集について', '〇〇省令案について、広く国民の皆様から御意見を募集します。本意見募集に寄せられた御意見は、氏名等を除き公表することがあります。', '意見募集', 'system', 44],
    ['〇〇省令案に関する意見募集について', '〇〇省令案について、御意見を募集します。前回の意見募集で寄せられた御意見を反映しています。', '意見募集', 'system', 44],
    ['〇〇省令案に関する意見募集について', '〇〇省令案について、御意見を募集します。意見募集の結果については、後日公表します。', '意見募集', 'system', 44],
    // 題が開いている意見募集を言うとき、説明の結果の文は、結果を受けて決めたことを言うとき（上の「公布しました」）か「結果を踏まえ」のときだけ、
    // その募集を終わらせる。結果や寄せられた意見を、いつ・どこで出すか、出していることだけを言う文では終わらせない（3回目の検証で指摘：前は段階を落としていた）
    ['〇〇省令案に関する意見募集について', '〇〇省令案について、御意見を募集します。意見募集の結果は、取りまとめ次第、公表します。', '意見募集', 'system', 44],
    ['〇〇省令案に関する意見募集について', '〇〇省令案について、御意見を募集します。意見募集の結果は、e-Govで公示します。', '意見募集', 'system', 44],
    ['〇〇省令案に関する意見募集について', '〇〇省令案について、御意見を募集します。提出された御意見の概要は、意見募集の結果とあわせて公表します。', '意見募集', 'system', 44],
    ['〇〇省令案に関する意見募集について', '〇〇省令案について、御意見を募集します。本意見募集に寄せられた御意見の概要は、取りまとめの上、公表します。', '意見募集', 'system', 44],
    ['〇〇省令案に関する意見募集について', '〇〇省令案について、御意見を募集します。なお、令和7年に実施した意見募集の結果は、当省のウェブサイトで公表しています。', '意見募集', 'system', 44],
    // 「について」のない題（保存した一覧の総務省の題の形）も、開いている意見募集の題
    ['〇〇省令案に対する意見募集', '〇〇省令案について、御意見を募集します。意見募集の結果は、取りまとめ次第、公表します。', '意見募集', 'system', 44],
    // 決めたことは、結果の文と別の文にあっても読む
    ['〇〇省令案に関する意見募集について', '意見募集の結果を公表します。〇〇省令は、12月1日に公布しました。', '決定', 'system'],
    // 結果の知らせそのもの（題が「…意見募集の結果について」）は、説明の文の形によらず、結果として読む
    ['〇〇省令案に関する意見募集の結果について', '意見募集の結果は、e-Govで公示しています。', null, 'system', 40],
    ['〇〇省令案に関する意見募集の結果について', '御意見を踏まえ、〇〇省令を公布しました。', '決定', 'system']
  ]],
  ['「…しましたので、お知らせします」は、結びの前の句の形で読む', [
    ['〇〇基本方針について', '〇〇基本方針を決定しましたので、お知らせします。', '決定', 'system'],
    ['〇〇制度について', '本日、〇〇制度の運用を開始しましたので、お知らせいたします。', '開始', 'system'],
    ['〇〇基本方針について', '本日、〇〇基本方針を決定しました。', '決定', 'system'],
    ['〇〇制度について', '〇〇制度の運用を開始しますので、お知らせします。', null, 'system']
  ]],
  ['題：話題の名前・これからのこと・求め・条件・打ち消しのそばの段階のことばは、段階にしない', [
    ['政令指定都市の市長との意見交換について', '', null, 'system'],
    ['〇〇指針の告示予定について', '', null, 'system'],
    ['〇〇省令の公布予定日について', '', null, 'system'],
    ['〇〇制度に関する省令の改正を求める要望について', '', null, 'system'],
    ['〇〇制度を改正したいとの要望について', '', null, 'system'],
    ['〇〇制度が改正された場合の手続について', '', null, 'system'],
    ['〇〇制度の決定時期について', '', null, 'system'],
    ['〇〇基本計画の策定スケジュール', '', null, 'system'],
    ['〇〇基本計画を年度内に策定へ', '', null, 'system'],
    ['〇〇制度の見直しは決定していません', '', null, 'system'],
    ['〇〇制度の運用開始の延期について', '', null, 'system'],
    ['〇〇制度の施行を延期します', '', null, 'system'],
    ['〇〇制度の施行準備について', '', null, 'system'],
    ['税制調査会における審議の状況について', '', null, 'tax'],
    ['〇〇法の一部を改正する法律の早期成立を求める要望', '', null, 'law'],
    ['令和9年度税制改正大綱の閣議決定予定について', '', null, 'tax'],
    // 同じ類の、ほかの言い回しも、ひとつの見張り（said）で受ける
    ['〇〇法の一部を改正する法律の不成立について', '', null, 'law'],
    ['〇〇制度の未施行部分について', '', null, 'system'],
    ['〇〇基本計画の決定事項はありません', '', null, 'system'],
    ['令和9年度予算案の閣議決定予定について', '', null, 'budget'],
    ['〇〇法の一部を改正する法律案の閣議決定予定について', '', null, 'law'],
    ['〇〇法の一部を改正する法律の施行に伴う関係政令の整備等に関する政令', '', null, 'law'],
    // ことばのすぐあとでなく、もう1語あとの打ち消しと、「は」「が」と時期の句のあとの見込み・予定（検証で指摘。税の題は、前は重要度94で、きょうの3件の先頭に来る形）
    ['〇〇制度の見直しは決定せず', '', null, 'system'],
    ['〇〇基本方針、年内の決定に至らず', '', null, 'system'],
    ['〇〇制度は開始できません', '', null, 'system'],
    ['〇〇制度は開始できず', '', null, 'system'],
    ['〇〇法の一部を改正する法律は成立せず', '', null, 'law'],
    ['〇〇法の一部を改正する法律案、成立せず廃案に', '', null, 'law'],
    ['〇〇法案、今国会での成立は困難', '', null, 'law'],
    ['令和9年度税制改正の大綱の閣議決定は12月下旬の見込み', '', null, 'tax'],
    ['令和9年度予算の閣議決定は12月下旬の見込み', '', null, 'budget'],
    ['令和9年度予算の成立は3月末の見通し', '', null, 'budget'],
    ['〇〇法の一部を改正する法律の公布は来月の予定', '', null, 'law'],
    ['〇〇制度の開始は来年4月を予定', '', null, 'system'],
    ['〇〇制度の施行は令和10年4月の見込み', '', null, 'system'],
    ['〇〇制度の開始は来年4月', '', null, 'system'],
    ['〇〇基本方針の決定は来月', '', null, 'system'],
    // 起きたことのあとに、別の句で予定を言う形は、起きたことを読む（「、」や「し」で句が切れる。かっこの中の予定も）
    ['〇〇法の一部を改正する法律が成立、施行は来年4月の予定', '', '成立', 'law'],
    ['〇〇基本計画を決定（施行は来年4月の予定）', '', '決定', 'system'],
    ['〇〇基本方針について', '〇〇基本方針を決定しましたが、施行は未定です。', '決定', 'system'],
    // 実際の題と説明（保存した一覧の、消費税の法案）。「成立すれば」は条件で、成立したのではない（題の「参議院で審議中」は読む）
    ['飲食料品の消費税率を1%に下げる法案、参議院で審議中', '成立すれば2027年4月から2年間。', '国会審議', 'tax']
  ]],
  // 2回目の検証で見つかった、同じ類の残りの言い回し（法律と予算の形は、情報源が書けば、きょうの3件の先頭に来る）。見張りのことばは、これで閉じる
  ['題：断念・ならず・不透明・越年・「を前に」と、「は」「が」「、」のすぐあとの日付や時期（過去の形がないもの）は、段階にしない', [
    ['〇〇法案の成立は不透明', '', null, 'law'],
    ['〇〇法の一部を改正する法律の施行は令和10年4月1日', '', null, 'law'],
    ['〇〇基本方針の決定は12月下旬', '', null, 'system'],
    ['〇〇基本方針の決定、12月下旬の見込み', '', null, 'system'],
    ['〇〇基本方針の決定を断念', '', null, 'system'],
    ['〇〇基本方針の決定ならず', '', null, 'system'],
    ['〇〇基本方針、決定は越年へ', '', null, 'system'],
    ['〇〇制度の開始は令和10年4月', '', null, 'system'],
    ['〇〇制度の開始、来年4月に', '', null, 'system'],
    ['〇〇制度の開始を前に説明会', '', null, 'system'],
    ['〇〇制度の開始は4月から', '', null, 'system']
  ]],
  ['題：起きたことを言う形は、日付や時期があっても段階にする（上の見張りが、本当の段階を落とさない）', [
    ['〇〇基本方針を決定しました', '', '決定', 'system'],
    ['〇〇法の一部を改正する法律が成立', '', '成立', 'law'],
    ['〇〇法の一部を改正する法律の施行について', '', '施行', 'law'],
    ['〇〇法の一部を改正する法律が令和8年4月1日に施行されました', '', '施行', 'law'],
    ['〇〇法の一部を改正する法律の施行は令和8年4月1日でした', '', '施行', 'law'],
    ['〇〇制度の開始は4月1日でした', '', '開始', 'system'],
    ['〇〇基本方針の決定は12月5日に行われました', '', '決定', 'system'],
    // 「、」のあとの日付のあとに、別のことが続く形は、前のことばは起きたこと。「5年ぶり」は時期ではない
    ['〇〇法の一部を改正する法律が成立、来年4月施行', '', '成立', 'law'],
    ['〇〇基本計画の策定は5年ぶり', '', '決定', 'system']
  ]],
  // 実際の題（国土交通省のトップページの報道発表。fixtures/list-mlit.html）。法律の名前があっても、閣議で決めたのは政令で、法律はもう成立している。
  // 法律の段階の「閣議決定」（国会に出す前の法律案）にはせず、首相官邸の閣議案件のページの政令の欄と同じに読む。
  // 重要度も、閣議案件の政令の欄と同じ（42。施行期日を定める政令は、細目の決まりなので20）
  ['閣議で政令を決めた（府省の発表）は、閣議案件の政令の欄と同じ「政令を決定」', [
    ['「下水道法等の一部を改正する法律」の施行に伴う関係政令を閣議決定 ～強靱で持続可能な下水道の実現及び安全かつ円滑な道路交通の確保に向けて～', '', '政令を決定', 'system', 42],
    ['「〇〇法の一部を改正する法律の施行期日を定める政令」を閣議決定', '', '政令を決定', 'system', 20],
    ['「〇〇法の一部を改正する法律の施行期日を定める政令」等を閣議決定', '', '政令を決定', 'system', 20],
    ['〇〇法の一部を改正する法律の施行期日を定める政令が閣議決定されました', '', '政令を決定', 'system', 20],
    ['「所得税法施行令の一部を改正する政令」を閣議決定', '', '政令を決定', 'system', 42],
    // 説明の文の「閣議決定されました」「公布された」は、題の読み方を変えない（前は、法律の「閣議決定」で77、法律の「公布」で80。2回目の検証で指摘）
    ['「下水道法等の一部を改正する法律」の施行に伴う関係政令を閣議決定', '「下水道法等の一部を改正する法律」の施行に伴い、関係政令の規定の整備を行う政令が、本日、閣議決定されました。', '政令を決定', 'system', 42],
    ['「下水道法等の一部を改正する法律」の施行に伴う関係政令を閣議決定', '本日、標記の政令が閣議決定されました。', '政令を決定', 'system', 42],
    ['「下水道法等の一部を改正する法律」の施行に伴う関係政令を閣議決定', '標記政令が本日閣議決定されましたので、お知らせします。', '政令を決定', 'system', 42],
    ['「〇〇法の一部を改正する法律」の施行に伴う関係政令を閣議決定', '本年6月に公布された「〇〇法の一部を改正する法律」の施行に必要な事項を定める政令を、本日閣議決定しました。', '政令を決定', 'system', 42],
    // 副題の施行日は、法律が施行されたことではない（前は、法律の「施行」で51）
    ['「下水道法等の一部を改正する法律の施行期日を定める政令」を閣議決定 ～令和9年4月1日から施行～', '', '政令を決定', 'system', 20],
    ['「下水道法等の一部を改正する法律の施行期日を定める政令」を閣議決定 ～改正法は令和9年4月1日に施行～', '', '政令を決定', 'system', 20],
    // 題の種類が制度でも同じ（前は、制度の「決定」で62。保存した一覧の env:bdcfce2cde6c は、同じ政令の閣議案件 kakugi:2026120101:5de9a532b0b9 と同じ42になる）
    ['「特定外来生物による生態系等に係る被害の防止に関する法律施行令の一部を改正する政令」の閣議決定について', '', '政令を決定', 'system', 42],
    ['「下水道法施行令の一部を改正する政令」を閣議決定', '', '政令を決定', 'system', 42],
    // 法律案を決めたのなら、法律の「閣議決定」のまま（政令といっしょに決めても）。公布などの法律の段階のことばが題にあれば、そちらが先。決める予定なら、段階なし
    ['〇〇法の一部を改正する法律案を閣議決定', '', '閣議決定', 'law'],
    ['「〇〇法の一部を改正する法律案」及び関係政令を閣議決定', '', '閣議決定', 'law'],
    ['〇〇法の一部を改正する法律の公布及び関係政令の閣議決定について', '', '公布', 'law'],
    ['〇〇法の一部を改正する法律の施行に伴う関係政令の閣議決定予定について', '', null, 'law']
  ]],
  // 政府が閣議決定する文書の名前は「税制改正の大綱」、与党がまとめるのは「税制改正大綱」。財務省は、閣議決定の日に、文書の名前だけの題で出す
  ['税制改正の大綱は、閣議決定した文書。与党の大綱は、与党大綱の段階', [
    ['令和9年度税制改正の大綱', '', '閣議決定', 'tax'],
    ['令和9年度税制改正の大綱の概要', '', '閣議決定', 'tax'],
    ['令和9年度税制改正の大綱（令和8年12月25日閣議決定）', '', '閣議決定', 'tax'],
    ['令和9年度税制改正大綱', '', '与党大綱', 'tax'],
    ['令和9年度税制改正の大綱の公表予定について', '', null, 'tax']
  ]],
  ['決めた（保存した一覧の題）', [
    ['外為法改正に伴う各種資料の公表について（ガイドライン・事前届出に係る添付書類）', '', '決定', 'system'],
    ['土壌汚染対策法施行規則の一部を改正する省令等の公布について', '', '決定', 'system'],
    ['令和8年5月23日から9月30日までの間の豪雨及び暴風雨による災害についての激甚災害及びこれに対し適用すべき措置の指定に関する政令について', '', '決定', 'system'],
    ['外為法改正に伴う届出書及び報告書の取扱いについて（経過措置期間：令和9年1月4日～2月2日）', '', '決定', 'system'],
    ['「金融商品取引業者等向けの総合的な監督指針」の一部改正について公表しました。', '', '決定', 'system'],
    ['「マネロン・テロ資金供与・拡散金融対策の推進に関する基本方針」を改訂しました（令和8年11月19日）', '', '決定', 'system'],
    ['日・インド間の二国間クレジット制度（JCM）の詳細規則（Operational Manual）を策定しました', '', '決定', 'system'],
    ['社会福祉法施行令等の一部を改正する政令', '', '決定', 'system'],
    ['公益通報者保護法別表第8号の法律を定める政令の一部を改正する政令', '', '決定', 'system'],
    ['種苗法施行令及び個人情報の保護に関する法律施行令の一部を改正する政令', '', '決定', 'system'],
    ['重要品種の育成及びその種苗の生産の振興に関する法律の施行期日を定める政令', '', '決定', 'system'],
    ['産業競争力強化法施行令及び登録免許税法施行令の一部を改正する政令', '', '決定', 'system'],
    ['学校設置者等及び民間教育保育等事業者による児童対象性暴力等の防止等のための措置に関する法律の施行に伴う関係政令の整備に関する政令', '', '決定', 'system'],
    // データの目録の題：番号の付いた告示は、決まった告示
    ['高等学校教科用図書検定基準_平成30年9月18日文部科学省告示第174号', '', '決定', 'system']
  ]],
  // 前は、この8件を「開始」と読み、その読み違いを、本当に始まった題としてこの表に置いていた（検証で指摘）。
  // 法律の施行のようすの調べと、年度ごとの事業の一覧は、制度が始まったという知らせではない
  ['始まったのではない（データの目録の題：施行状況の調べ、「…年度開始の」事業の一覧）', [
    ['生活環境情報サイト_報告書_悪臭防止法施行状況調査', '', null, 'system'],
    ['生活環境情報サイト_報告書_振動規制法施行状況調査', '', null, 'system'],
    ['生活環境情報サイト_報告書_騒音規制法施行状況調査', '', null, 'system'],
    ['平成30年度における行政不服審査法等の施行状況に関する調査結果_政令市', '', null, 'system'],
    ['平成28年度における行政不服審査法等の施行状況に関する調査結果_政令市', '', null, 'system'],
    ['令和元年度における行政不服審査法等の施行状況に関する調査結果_政令市', '', null, 'system'],
    ['令和3年度開始の研究開発プロジェクト一覧_ひまわりの高機能化研究技術開発（宇宙開発利用加速化戦略プログラム）', '', null, 'system'],
    ['令和3年度開始の研究開発プロジェクト一覧_テラヘルツ波を用いた月面の広域な水エネルギー資源探査（宇宙開発利用加速化戦略プログラム）', '', null, 'system'],
    ['〇〇制度に関する省令の施行状況について', '', null, 'system']
  ]],
  // 保存した一覧（保管用ファイルを含む）で「開始」の段階を持つ実際の題は、人が書いた「防災庁が発足」（curated.json）だけで、
  // 規則が読んだものはない。規則はその題の種類を決められない（どの種類のことばもない）ので、ここでは同じことばの、ほかの形で確かめる
  ['始まった（ことばの形）', [
    ['〇〇制度の運用を開始しました', '', '開始', 'system'],
    ['〇〇制度が発足しました', '', '開始', 'system'],
    ['〇〇制度を4月1日から開始', '', '開始', 'system'],
    ['〇〇制度について', '本日から運用を開始しました。', '開始', 'system'],
    ['〇〇法の一部を改正する法律が本日施行されました', '', '施行', 'law']
  ]],
  ['成立した（データの目録の題）', [
    ['令和4年度予算_政府案_予算成立', '', '成立', 'budget'],
    ['令和４年度予算_政府案_予算成立', '', '成立', 'budget'],
    ['令和６年度予算_政府案_予算成立', '', '成立', 'budget'],
    ['令和２年度予算_政府案_予算成立', '', '成立', 'budget'],
    ['令和２年度予算_補正予算_予算成立', '', '成立', 'budget'],
    ['令和２年度予算_第３次補正予算_予算成立', '', '成立', 'budget'],
    ['令和３年度予算_政府案_予算成立', '', '成立', 'budget'],
    ['平成29年度予算_政府案_予算成立', '', '成立', 'budget'],
    ['平成29年度予算_補正予算_予算成立', '', '成立', 'budget'],
    ['平成23年度_第４次補正予算_予算成立', '', '成立', 'budget'],
    ['平成21年度_補正予算成立', '', '成立', 'budget']
  ]],
  ['国会の審議（保存した一覧の、国会の議案の題と説明。データの目録の題）', [
    ['生活負担軽減給付等の実施等のために講ずべき措置に関する法律案', '参議院議員提出の法案。11月24日に提出。いまは参議院で審議中。', '国会審議', 'law'],
    ['豪雪地帯対策特別措置法の一部を改正する法律案', '衆議院議員提出の法案。11月26日に提出、12月1日に衆議院で可決。いまは参議院で審議中。', '国会審議', 'law'],
    ['独立行政法人エネルギー・金属鉱物資源機構法の一部を改正する法律案', '内閣提出の法案。10月13日に提出、11月24日に衆議院で可決。いまは参議院で審議中。', '国会審議', 'law'],
    ['法人等の実質的支配者に係る情報の把握等に関する法律案', '内閣提出の法案。10月23日に提出、11月24日に衆議院で可決。いまは参議院で審議中。', '国会審議', 'law'],
    // 前の規則は「施行に伴う」を施行と読んで「施行」にしていた。参議院で審議中の法律案
    ['法人等の実質的支配者に係る情報の把握等に関する法律の施行に伴う関係法律の整備等に関する法律案', '内閣提出の法案。10月23日に提出、11月24日に衆議院で可決。いまは参議院で審議中。', '国会審議', 'law'],
    ['現行の衆議院選挙制度の見直しのための公職選挙法の一部を改正する等の法律案', '衆議院議員提出の法案。11月12日に提出、12月1日に衆議院で可決。いまは参議院で審議中。', '国会審議', 'law'],
    ['スポーツ競技不正対策の推進に関する法律案', '衆議院議員提出の法案。12月1日に提出、12月1日に衆議院で可決。いまは参議院で審議中。', '国会審議', 'law'],
    ['政治資金規正法の一部を改正する法律案', '参議院議員提出の法案。11月25日に提出。いまは参議院で審議中。', '国会審議', 'law'],
    ['公職選挙法の一部を改正する法律案', '参議院議員提出の法案。11月20日に提出。いまは参議院で審議中。', '国会審議', 'law'],
    ['飲食料品の消費税率を1%に下げる法案、参議院で審議中', '', '国会審議', 'tax'],
    ['平成20年度_補正予算国会提出・審議開始', '', '国会審議', 'budget'],
    ['平成24年度_補正予算_国会提出、審議開始', '', '国会審議', 'budget'],
    ['平成22年度_補正予算国会提出', '', '国会審議', 'budget']
  ]],
  ['公布した（保存した一覧の、国会の議案の題と説明）', [
    ['商法及び国際海上物品運送法の一部を改正する法律', '内閣提出の法案。10月23日に提出、11月10日に衆議院で可決、11月25日に参議院で可決、12月2日に公布（法律第90号）。', '公布', 'law'],
    ['公害健康被害の補償等に関する法律の一部を改正する法律', '内閣提出の法案。10月13日に提出、11月6日に衆議院で可決、11月13日に参議院で可決、11月20日に公布（法律第87号）。', '公布', 'law'],
    ['地方公務員災害補償法及び地方公務員等共済組合法の一部を改正する法律', '内閣提出の法案。10月9日に提出、10月30日に衆議院で可決、11月13日に参議院で可決、11月20日に公布（法律第86号）。', '公布', 'law']
  ]]
];

for (const [group, rows] of TABLE) {
  test(`段階の表：${group}`, () => {
    for (const [title, summary, want, type, importance] of rows) {
      const got = c(title, summary);
      assert.equal(got.stage?.label ?? null, want, `${title}${summary ? `｜${summary}` : ''}`);
      if (type) assert.equal(got.type, type, `種類：${title}`);
      if (importance !== undefined) assert.equal(got.importance, importance, `重要度：${title}${summary ? `｜${summary}` : ''}`);
    }
  });
}

test('閣議で決めた政令：府省の発表は、閣議案件のページの政令の欄と同じ種類と段階で、それより重くしない', () => {
  // 国土交通省のトップページの報道発表（fixtures/list-mlit.html）と、同じ政令の、12月4日の閣議案件のページの政令の欄の案件
  const press = '「下水道法等の一部を改正する法律」の施行に伴う関係政令を閣議決定 ～強靱で持続可能な下水道の実現及び安全かつ円滑な道路交通の確保に向けて～';
  const order = (title: string) => kakugiToItems([{ section: '政令', title, raw: title, ministry: '（国土交通省）' }], '2026120401', 'https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026120401.html', NOW)[0]!;
  const cab = order('下水道法等の一部を改正する法律の施行に伴う関係政令の整備等に関する政令');
  const mlit = classifyFor(LIST_PAGES.find(d => d.id === 'mlitpress')!, press);
  assert.deepEqual([mlit.type, mlit.stage, mlit.noise], [cab.type, cab.stage, false], '前は、法律の「閣議決定」（国会に出す前の法律案）で、重要度77');
  assert.ok(mlit.importance <= cab.importance, `${mlit.importance} > ${cab.importance}`);
  // どの情報源から届いても（情報源の加点があっても）、閣議案件より重くせず、きょうの3件に入る重さ（45）にも届かない
  for (const d of [...RSS_FEEDS, ...LIST_PAGES]) {
    const c = classifyFor(d, press);
    assert.ok(c.importance <= cab.importance && c.importance < 45, `${d.id}: ${c.importance}`);
  }
  // 施行期日を定める政令（法律の名前があるもの）も、閣議案件と同じ
  const date = order('〇〇法の一部を改正する法律の施行期日を定める政令');
  const datePress = classifyFor(LIST_PAGES.find(d => d.id === 'mlitpress')!, '「〇〇法の一部を改正する法律の施行期日を定める政令」を閣議決定');
  assert.deepEqual([datePress.type, datePress.stage, datePress.importance <= date.importance], [date.type, date.stage, true], `${datePress.importance} > ${date.importance}`);
});

test('閣議で決めた政令：題の種類が制度の府省の発表も、同じ政令の閣議案件と同じ種類・段階・重要度', () => {
  // 保存した一覧の env:bdcfce2cde6c（環境省の報道発表）と kakugi:2026120101:5de9a532b0b9（12月1日の閣議案件のページの政令の欄）は、同じ政令。
  // 前は、府省の発表が制度の「決定」で62になり、閣議案件（42）より重く、きょうの3件に入る重さだった（2回目の検証で指摘）
  const title = '特定外来生物による生態系等に係る被害の防止に関する法律施行令の一部を改正する政令';
  const cab = kakugiToItems([{ section: '政令', title, raw: title, ministry: '（環境省）' }], '2026120101', 'https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026120101.html', NOW)[0]!;
  const env = classifyFor(classifyDefs().get('env')!, `「${title}」の閣議決定について`);
  assert.deepEqual([env.type, env.stage, env.importance], [cab.type, cab.stage, cab.importance]);
  assert.deepEqual([env.stage?.label, env.importance], ['政令を決定', 42]);
  // 保存した項目に当て直しても同じ（reclassify）
  const stored: UpdateItem = {
    id: 'env:bdcfce2cde6c', date: '2026-12-01', type: 'system', theme: 'industry', title: `「${title}」の閣議決定について`, summary: '', ministry: '環境省',
    stage: stageOf('system', 2), links: [{ name: '環境省', url: 'https://www.env.go.jp/press/press_05886.html' }], sourceId: 'env',
    firstSeen: NOW.toISOString(), importance: 62, enriched: 'rules'
  };
  const [again] = reclassify([stored], classifyDefs()).items;
  assert.deepEqual([again?.type, again?.stage?.label, again?.importance], ['system', '政令を決定', 42]);
});

test('段階：「閣議決定予定」の税の題は、閣議決定の段階の点を足さない', () => {
  // 前は、段階「閣議決定」の点が足されて94になり、きょうの3件の先頭に来ていた。
  // そのあとも、題の「閣議決定」（10点）と「大綱」（5点）のことばの点が残って82だった（2回目の検証で指摘）。
  // いまは、税の55点と「税制改正」の12点だけ（「税制改正」は話題の名前で、そのすぐあとに予定のことばは続かない）
  assert.equal(c('令和9年度税制改正大綱の閣議決定予定について', '', '財務省').importance, 67);
});

test('重要度：ことばの点も、段階と同じ決まり（said）で読む。予定・打ち消し・まだ先の時期が続くことばには足さない', () => {
  const rows: [title: string, summary: string, stage: string | null, importance: number][] = [
    // 予定（前は82）
    ['令和9年度税制改正大綱の閣議決定予定について', '', null, 67],
    // 本当に決めた題は、前と同じ（段階の点と、「閣議決定」「税制改正」「大綱」のことばの点）
    ['令和9年度税制改正の大綱を閣議決定', '', '閣議決定', 94],
    // 保存した一覧の実際の題（人が書いた動き curated:fy27。人が書いた項目の重要度は、人が決めた90のまま）
    ['令和9年度予算、「編成の基本方針」を閣議決定', '', '政府案', 82],
    ['〇〇基本方針について', '本日、閣議決定しました。', '決定', 67],
    // 打ち消し（前は82）
    ['令和9年度税制改正大綱は閣議決定せず', '', null, 67],
    // まだ先の時期・見送り・説明の文の予定（前は62・45・55）
    ['総合経済対策の閣議決定は来週', '', null, 40],
    ['〇〇戦略の策定を見送り', '', null, 40],
    ['〇〇基本方針について', '12月に閣議決定する予定です。', null, 45]
  ];
  for (const [title, summary, want, importance] of rows) {
    const got = c(title, summary, '財務省');
    assert.deepEqual([got.stage?.label ?? null, got.importance], [want, importance], `${title}${summary ? `｜${summary}` : ''}`);
  }
});

test('段階：どの種類の段階も、段階の並びの中にある', () => {
  for (const [type, steps] of Object.entries(STAGES)) assert.ok(steps.length >= 4, type);
  // 前の決まりで「分からないとき」に付いていた1段目は、ことばがあるときだけ付く
  assert.equal(stage('〇〇制度について'), null);
  assert.equal(stage('〇〇制度の検討について'), '検討');
});

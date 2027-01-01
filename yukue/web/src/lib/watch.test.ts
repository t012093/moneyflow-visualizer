import { describe, expect, it } from 'vitest';
import { jgrant, matter, program, programs, update } from '../test/fixtures.ts';
import { WATCH_PHRASES } from '../test/watchPhrases.ts';
import type { Matter, ThemeId, UpdateItem } from '../types.ts';
import { matterStage } from './updates.ts';
import { statusLine } from './find.ts';
import {
  matterMoved,
  orderChanges,
  baseLabel,
  buildWatchIndex,
  cleanWatch,
  condGap,
  condIdOf,
  deadlinePhrase,
  deadlineRank,
  deadlineTiles,
  dropFromCond,
  dropWords,
  emptyWatch,
  exampleConditions,
  gapNote,
  hitsOf,
  mattersFor,
  isAfterDay,
  canonicalKey,
  changeMeta,
  cleanCondition,
  COND_FIELDS,
  freshHits,
  isFreshEvent,
  isSavable,
  lastChecked,
  namedCondition,
  nearCondition,
  noAudNote,
  readCond,
  readsNothing,
  saysNothing,
  resolveMatterIds,
  SHUT_TEXT,
  standPhrase,
  stoppedNote,
  stoppedRecord,
  stoppedState,
  summarizeWatch,
  swapOf,
  updateKey,
  watchedAt,
  watchedDeadline,
  watchedMatter,
  wordGroupFacts,
  wordMissMoreText,
  wordMisses,
  wordMissesOf,
  wordMissText,
  wordMissWholeText,
  wordsOffCount,
  wordLines,
  wordSets,
  type Condition,
  type WatchedMatter,
  type WatchState
} from './watch.ts';

const TODAY = '2026-12-02';
/** 前回「確認しました」を押したのは 11月25日の朝（日本時間） */
const SEEN = '2026-11-24T23:00:00.000Z';
const themeName = (t: ThemeId): string => ({ industry: '産業・エネルギー', social: '社会保障', whole: '予算全体・税' })[t as string] ?? 'その他';

const grants = [
  jgrant({ id: 'shoene', title: '中小企業の省エネルギー設備導入支援事業（省エネ補助金）', start: '2026-11-20', end: '2026-12-10', maxAmount: 10000000 }),
  jgrant({ id: 'tokyo', title: '【東京都】省エネ型設備の導入支援', area: '東京都', start: '2026-11-28', end: '2027-01-31' }),
  jgrant({ id: 'aichi', title: '愛知県 省エネ診断の補助', area: '愛知県', start: '2026-10-01', end: '2026-12-20' }),
  jgrant({ id: 'multi', title: 'デジタル化・DX推進補助金', area: '茨城県・栃木県・群馬県など8地域', start: '2026-11-30', end: '2026-12-25' }),
  jgrant({ id: 'closed', title: '省エネ設備の補助（受付終了）', end: '2026-11-30' }),
  jgrant({ id: 'later', title: '省エネ住宅の補助', start: '2026-12-10', end: '2027-02-01' })
];
const updates = [
  update({ id: 'curated:gx', type: 'grant', theme: 'industry', title: 'GX地域共創補助金2026、2次公募を受付中', firstSeen: '2026-11-24T09:00:00.000Z', deadline: '2026-12-14', links: [{ name: '経済産業省', url: 'https://www.meti.go.jp/' }] }),
  // Jグランツから集めた動き（補助金そのものと同じもの）
  update({ id: 'jgrants:shoene', type: 'grant', theme: 'industry', title: '中小企業の省エネルギー設備導入支援事業（省エネ補助金）、受付中', firstSeen: '2026-11-26T00:00:00.000Z' }),
  update({ id: 'mhlw:dx', type: 'system', theme: 'social', title: '介護のデジタル化に向けた検討会', firstSeen: '2026-12-01T00:00:00.000Z' }),
  update({ id: 'gian:shoene', type: 'law', theme: 'industry', title: '省エネ法の一部を改正する法律案', firstSeen: '2026-11-30T00:00:00.000Z' }),
  update({ id: 'pc:1', type: 'system', theme: 'other', title: '宅配便の約款の改正案に対する意見募集', deadline: '2026-12-11' }),
  update({ id: 'mof:noise', type: 'grant', noise: true, title: '省エネ補助の入札' })
];
const progs = [...programs, program({ id: 'hojo', name: '省エネ設備の更新補助（全国）', kind: '補助金', aud: ['biz'], theme: 'industry', deadline: '2026-12-31' })];
const index = buildWatchIndex({ updates, updatesAt: '2026-12-01T21:00:00.000Z', jgrants: grants, jgrantsAt: '2026-12-01T22:00:00.000Z', programs: progs });
const keys = (c: Condition) => hitsOf(c, index, TODAY, themeName).map(h => h.c.key);

describe('いちばん新しい情報の日時（前回より新しい情報があるかを、これで見る）', () => {
  it('動きと補助金を集めた日時の新しいほう。そのあとの分（議案の記録・人が書いた動き）が入っていれば、それも', () => {
    const at = (laterAt?: string): string => buildWatchIndex({ updates: [], updatesAt: '2026-12-16T19:30:00.000Z', jgrants: [], jgrantsAt: '2026-12-16T19:31:00.000Z', laterAt, programs: [] }).checkedAt;
    expect(at()).toBe('2026-12-16T19:31:00.000Z');
    expect(at('2026-12-31T03:30:00.000Z')).toBe('2026-12-31T03:30:00.000Z');
    // 日で書いてあるもの（日本時間のはじめ）も、日時としてくらべる
    expect(at('2026-12-17T00:00:00+09:00')).toBe('2026-12-16T19:31:00.000Z');
    expect(at('2026-12-18T00:00:00+09:00')).toBe('2026-12-18T00:00:00+09:00');
  });
  it('待ち受けの「最後に確かめた」：法律だけを待っていれば、そのあとの分も。補助金や、種類を言わない待ち受けは、まとめて集めた日時', () => {
    const ix = buildWatchIndex({ updates: [], updatesAt: '2026-12-16T19:30:00.000Z', jgrants: [], jgrantsAt: '2026-12-16T19:31:00.000Z', laterAt: '2027-01-02T00:00:00+09:00', programs: [] });
    expect(lastChecked({ kind: ['法律'] }, ix)).toBe('2027-01-02T00:00:00+09:00');
    for (const kind of [[], ['補助金・助成金'], ['法律', '補助金・助成金'], ['税']]) expect(lastChecked({ kind }, ix), kind.join()).toBe('2026-12-16T19:31:00.000Z');
  });
});

describe('ことばを条件に読みかえる', () => {
  it('頼みごとの文から、待つものだけを取り出す', () => {
    expect(standPhrase('AIの補助金が出たら教えて')).toBe('AIの補助金');
    expect(standPhrase('待ち受けに、「省エネ」')).toBe('省エネ');
    expect(standPhrase('第2次補正予算の規模が決まったら知らせて。')).toBe('第2次補正予算の規模');
    expect(standPhrase('ＤＸの補助金を待ち受けたい')).toBe('DXの補助金');
    for (const q of ['省エネの補助金をウォッチしたい', '省エネの補助金をウォッチに入れて', '省エネの補助金をウォッチに追加してください', 'ウォッチに、省エネの補助金を入れて', '待ち受けに省エネの補助金を足したい']) {
      expect(standPhrase(q), q).toBe('省エネの補助金');
    }
    // 「また」「新たに」「今度」などは、待つものの名前ではない
    for (const q of ['省エネの補助金がまた出たら教えて', '省エネの補助金が新たに始まったら知らせて', '省エネの補助金がもう一度出たら教えて', '省エネの補助金が今度出たら教えて', 'もし省エネの補助金が出たら教えて', '次の省エネの補助金が出たら教えて', '省エネの補助金の中身が決まったら教えて', '省エネの補助金の日程が決まったら教えて']) expect(standPhrase(q), q).toBe('省エネの補助金');
    // どの「…たら教えて」も、待つのは「が」「を」の前まで
    for (const end of ['が可決されたら教えて', 'が決定したら知らせて', 'が通ったら教えて', 'があったら教えて', 'あったら教えて', 'を見つけたら知らせて', 'が新しくできたら教えて', 'が復活したらすぐに教えて', 'が募集開始になったら連絡して', 'が追加されたら通知して', 'が予算に入ったら、教えて']) expect(standPhrase(`省エネの補助金${end}`), end).toBe('省エネの補助金');
    expect(standPhrase('国籍法の改正案が通ったら教えて')).toBe('国籍法の改正案');
    // 頼むわけは、待つことばではない
    for (const why of ['が気になるので', 'が気になっているので、', 'が気になってるから、', 'も気になりますので、', 'が気になっていますが、', 'が気になるんだけど、']) expect(standPhrase(`国籍法の改正案${why}ウォッチして`), why).toBe('国籍法の改正案');
    expect(standPhrase('省エネの補助金の公募が開始されたら教えて')).toBe('省エネの補助金の公募');
    // 「次世代」「もしもの時」の一部や、補助金のことではない「規模」は、名前のうち
    for (const [q, said] of [['次世代の補助金が出たら教えて', '次世代の補助金'], ['もしもの時の手当が出たら教えて', 'もしもの時の手当'], ['児童手当の額が決まったら教えて', '児童手当'], ['次の国会の法案が出たら教えて', '次の国会の法案']] as const) expect(standPhrase(q), q).toBe(said);
  });

  it('閣議・国会の言い方や、頼みの前置きを、待つことばに入れない', () => {
    for (const [q, said] of [
      ['防衛三文書が閣議決定されたら教えて', '防衛三文書'],
      ['税制改正大綱が閣議で決定されたら教えて', '税制改正大綱'],
      ['国籍法が参議院で可決されたら教えて', '国籍法'],
      ['国籍法が参院を通過したら教えて', '国籍法'],
      ['国籍法が本会議で可決したら知らせて', '国籍法'],
      ['年金改革の法案が正式に決まったら教えて', '年金改革の法案'],
      ['できたら、省エネの補助金が出たら教えて', '省エネの補助金'],
      ['もしできたら、住宅の補助金が出たら知らせてほしい', '住宅の補助金'],
      ['時間があったら防災の補助金を待ち受けに入れて', '防災の補助金'],
      ['すみませんが、省エネの補助金が出たら教えてください', '省エネの補助金'],
      ['補助金でも助成金でも出たら教えて', '補助金か助成金']
    ] as const) expect(standPhrase(q), q).toBe(said);
    // 「できたら使える」は、待つもののことばのうち
    expect(standPhrase('子どもができたら使える給付金')).toBe('子どもができたら使える給付金');
  });

  it('「子ども」「ものづくり」の「も」で切らない', () => {
    for (const [q, said] of [
      ['子どもの手当増えたら教えて', '子どもの手当'],
      ['子どもの手当が増えたら教えて', '子どもの手当'],
      ['こどもの補助金復活したら教えて', 'こどもの補助金'],
      ['ものづくり補助金復活したら教えて', 'ものづくり補助金'],
      ['子どもも使える補助金が出たら教えて', '子どもも使える補助金'],
      ['子どもの給付金も出たら教えて', '子どもの給付金']
    ] as const) expect(standPhrase(q), q).toBe(said);
  });

  it('何を待つかを、何も言っていないか。「公募」「募集」は、題にあることば', () => {
    for (const q of ['何か', '新しい情報', '新しいもの', 'お知らせ']) expect(saysNothing(q), q).toBe(true);
    for (const q of ['省エネ', '私が使える補助金', '子育て世帯向けのもの', '東京都のもの', '公募', '募集', '新しい補助金', 'コーヒー豆']) expect(saysNothing(q), q).toBe(false);
    // だれが使うかは、題には出てこないので、条件のことばにしない
    expect(readCond('私が使える補助金')).toMatchObject({ kind: ['補助金・助成金'], words: [] });
    expect(readCond('うちの会社が使える省エネの補助金')).toMatchObject({ kind: ['補助金・助成金'], words: ['省エネ'] });
    // 補助金の締切・受付・申請・次の回も、題には出てこない。「採択結果」は、補助金とは別に待つもの
    for (const w of ['締切', '次の締切', '期限', '受付', '受け付け', '申請', '申請受付', '申し込み', '公募', '募集開始', '受付開始', '次の公募', '発表']) expect(readCond(`省エネの補助金の${w}`), w).toMatchObject({ kind: ['補助金・助成金'], words: ['省エネ'] });
    expect(readCond('省エネの補助金の採択結果').words).toEqual(['省エネ', '採択結果']);
    // 補助金のことでなければ、名前のうち
    for (const w of ['申請', '受付', '締切']) expect(readCond(w).words, w).toEqual([w]);
    // よさそうかどうかも、題には出てこない
    for (const q of ['お得な補助金', '何かいい補助金', '使えそうな補助金', '合う補助金', '我が家が使える補助金']) expect(readCond(q), q).toMatchObject({ kind: ['補助金・助成金'], words: [] });
  });

  it('種類・話題・対象・地域を読み取る。何も読み取れなければ、ことば全体で題をさがす', () => {
    expect(readCond('AIの補助金')).toMatchObject({ kind: ['補助金・助成金'], words: ['AI'], aud: [], theme: [], area: ['全国'] });
    expect(readCond('東京都の子育て世帯の給付')).toMatchObject({ kind: ['給付'], words: ['子育て'], aud: ['子育て世帯'], area: ['東京都'] });
    // 「京都」は「東京都」とまちがえない
    expect(readCond('京都の観光の補助金').area).toEqual(['京都府']);
    expect(readCond('東京の補助金').area).toEqual(['東京都']);
    expect(readCond('コーヒー豆')).toMatchObject({ kind: [], words: ['コーヒー豆'], aud: [] });
    expect(readCond('AIの補助金').id).toBe(condIdOf('AIの補助金'));
  });

  it('対象と地域を言っていなければ、マイページの設定を使い、そう分かるように書く', () => {
    expect(readCond('省エネの補助金', { kind: 'npo', pref: '大阪府' })).toMatchObject({ aud: ['NPO・団体（マイページから）'], area: ['大阪府（マイページから）'] });
    // 言っていれば、そちらを使う
    expect(readCond('愛知県の中小企業の補助金', { kind: 'npo', pref: '大阪府' })).toMatchObject({ aud: ['事業者'], area: ['愛知県'] });
  });

  it('地域だけの条件は保存しない。中身のすべてが同じ条件だけを、同じものとしてまとめる', () => {
    expect(isSavable({ ...readCond('x'), words: [], kind: [], aud: [] })).toBe(false);
    expect(isSavable(readCond('AIの補助金'))).toBe(true);
    // 書き方がちがうだけ（全角・半角、「（マイページから）」の有無）なら同じもの
    expect(nearCondition([readCond('AIの補助金')], readCond('ＡＩの補助金'))?.q).toBe('AIの補助金');
    expect(nearCondition([readCond('東京都の省エネの補助金')], readCond('省エネの補助金', { kind: '', pref: '東京都' }))?.q).toBe('東京都の省エネの補助金');
    // ことばの広さがちがう（「生成AI」と「AI」）、種類がちがうものは別
    expect(nearCondition([readCond('生成AIの補助金')], readCond('AIの補助金'))).toBeNull();
    expect(nearCondition([readCond('AIの補助金')], readCond('AIの給付'))).toBeNull();
  });

  it('種類・対象・地域と添えことばのほかに残ったことばは、題でさがすことばにする（捨てない）', () => {
    expect(readCond('建築の補助金')).toMatchObject({ kind: ['補助金・助成金'], words: ['建築'], aud: [], area: ['全国'] });
    expect(readCond('東京都の建築の補助金')).toMatchObject({ words: ['建築'], area: ['東京都'] });
    expect(readCond('建築に関する補助金').words).toEqual(['建築']);
    expect(readCond('中小企業の設備投資の補助金')).toMatchObject({ words: ['設備投資'], aud: ['事業者'] });
    expect(readCond('事業承継の補助金').words).toEqual(['事業承継']);
    expect(readCond('スタートアップの補助金').words).toEqual(['スタートアップ']);
    expect(readCond('ひとり親の給付')).toMatchObject({ kind: ['給付'], words: ['ひとり親'] });
    // 添えことば（「新しい」「情報」「関連」「向け」）は残さない。名前の一部の「新しい」は残す
    expect(readCond('大阪府の新しい補助金')).toMatchObject({ words: [], area: ['大阪府'] });
    expect(readCond('防災の情報').words).toEqual(['防災']);
    expect(readCond('新しいAIの補助金').words).toEqual(['AI']);
    expect(readCond('AI関連の補助金').words).toEqual(['AI']);
    expect(readCond('NPO向けの助成金')).toMatchObject({ words: [], aud: ['NPO'] });
    expect(readCond('新しい資本主義').words).toEqual(['新しい資本主義']);
    // これまでどおり読むもの
    expect(readCond('中小企業向けの賃上げ税制')).toMatchObject({ kind: ['税'], words: ['賃上げ'], aud: ['事業者'] });
    expect(readCond('事業者向けの子育ての補助金')).toMatchObject({ words: ['子育て'], aud: ['子育て世帯', '事業者'] });
    expect(readCond('子育てに関する給付')).toMatchObject({ words: ['子育て'], aud: ['子育て世帯'] });
    // 「の」でつないだものは、どちらも題になければならない2つのことば（題に「第2次補正予算」と「規模」の両方があるもの）
    expect(readCond('第2次補正予算の規模')).toMatchObject({ kind: [], words: ['第2次補正予算', '規模'], group: [0, 1], aud: [] });
  });

  it('話題に何かが付いた言い方は、話題だけにせず、そのまま1つのことばにする（入れたことばより広い条件にしない）', () => {
    expect(readCond('AI人材の補助金').words).toEqual(['AI人材']);
    expect(readCond('医療DXの補助金').words).toEqual(['医療DX']);
    expect(readCond('省エネ住宅の補助金').words).toEqual(['省エネ住宅']);
    expect(readCond('研究開発の補助金').words).toEqual(['研究開発']);
    // 「生成AI」は「AI」だけでも合う、とはしない
    expect(readCond('生成AIの補助金').words).toEqual(['生成AI']);
    expect(readCond('生成ＡＩの補助金').words).toEqual(['生成AI']);
    // 「の」でつながったものは、どちらも題になければならない（「AI」か「研究開発」のどちらかでは広すぎる。
    // 「AIの研究開発」とそのまま1つにすると、題に両方があっても、そう書いていなければ合わない）
    expect(readCond('AIの研究開発の補助金')).toMatchObject({ words: ['AI', '研究開発'], group: [0, 1] });
    // 名前の中の対象のことば（「小規模事業者」「会社」）は、名前から抜き出さない
    expect(readCond('小規模事業者持続化補助金')).toMatchObject({ kind: ['補助金・助成金'], words: ['小規模事業者持続化'], aud: ['事業者'] });
    expect(readCond('株式会社の補助金').words).toEqual(['株式会社']);
    // ことばより広い条件にしない：「省エネ住宅」は「省エネ住宅の補助」だけ（前は「省エネ」か「住宅」のどちらかで、省エネの補助金すべてに合った）
    expect(keys(readCond('省エネ住宅の補助金'))).toEqual(['jg:later']);
    // 「建築」に合うものは無い（前は「建築」を捨てて、補助金のすべてに合った）
    expect(keys(readCond('建築の補助金'))).toEqual([]);
  });

  it('「と」「や」「、」で並べたものは分ける。かな書きのことばの中では分けない', () => {
    expect(readCond('再エネと脱炭素の補助金').words).toEqual(['再エネ', '脱炭素']);
    expect(readCond('子育てと介護の補助金').words).toEqual(['子育て', '介護']);
    expect(readCond('AI、DXの補助金').words).toEqual(['AI', 'DX']);
    expect(readCond('ふるさと納税')).toMatchObject({ kind: ['税'], words: ['ふるさと納税'] });
  });

  it('名前にじかに付いた「手当」「税」は名前に残す。話題に付いたものと、「補助金」「法案」ははずす', () => {
    expect(readCond('児童手当')).toMatchObject({ kind: ['給付'], words: ['児童手当'] });
    expect(readCond('消費税')).toMatchObject({ kind: ['税'], words: ['消費税'] });
    expect(readCond('子育て給付')).toMatchObject({ kind: ['給付'], words: ['子育て'] });
    expect(readCond('ものづくり補助金').words).toEqual(['ものづくり']);
    expect(readCond('省エネ補助金').words).toEqual(['省エネ']);
    expect(readCond('AI法案')).toMatchObject({ kind: ['法律'], words: ['AI'] });
  });

  it('入れたことばと条件の欄を読みくらべる。保存されている前の読み方の条件は、書きかえずに、ちがいを言う', () => {
    // いまの読み方で作った条件には、ちがいが無い
    for (const p of ['建築の補助金', '東京都の子育て世帯の給付', 'AI人材の補助金', '再エネと脱炭素の補助金', '第2次補正予算の規模', '補助金', '児童手当', 'コーヒー豆']) {
      expect(condGap(readCond(p)), p).toEqual({ missing: [], extra: [] });
      expect(gapNote(readCond(p)), p).toBeNull();
    }
    // 前の読み方：「建築の補助金」は種類だけ（補助金のすべてに合う）
    const old: Condition = { id: 'sold', q: '建築の補助金', kind: ['補助金・助成金'], words: [], aud: [], theme: [], area: ['全国'] };
    expect(condGap(old)).toEqual({ missing: ['建築'], extra: [] });
    expect(gapNote(old)).toBe('「建築」は、この条件に入っていません。入れたことばのとおりにするには、この待ち受けをやめて、入れ直してください。');
    // 前の読み方：「個人」は対象として読まなかった（事業者向けのものにも合う）。対象の欄に無い対象も言う
    const person: Condition = { id: 'sp', q: '個人向けの補助金', kind: ['補助金・助成金'], words: [], aud: [], theme: [], area: ['全国'] };
    expect(condGap(person)).toEqual({ missing: ['個人'], extra: [] });
    expect(condGap({ ...person, q: '個人か事業者の給付', kind: ['給付'], aud: ['事業者'] })).toEqual({ missing: ['個人'], extra: [] });
    // マイページからの対象は、言った対象と同じとみなす
    expect(condGap({ ...person, q: '事業者向けの補助金', aud: ['事業者（マイページから）'] })).toEqual({ missing: [], extra: [] });
    // 前の読み方：「生成AI」に「AI」も入れていた。「AI人材」は「AI」だけ。どちらも、題に「AI」があるだけで合う
    expect(condGap({ ...readCond('生成AIの補助金'), words: ['生成AI', 'AI'] })).toEqual({ missing: [], extra: ['AI'] });
    expect(gapNote({ ...readCond('AI人材の補助金'), words: ['AI'] })).toBe('題に「AI」があるだけでも合います。入れたことばのとおりにするには、この待ち受けをやめて、入れ直してください。');
    expect(condGap({ ...readCond('医療DXの補助金'), words: ['DX', '医療'] }).extra).toEqual(['DX', '医療']);
    // q のことばを含むことば（せまい）は、広げていない。q にことばが無ければ、欄のことばはせまくするだけ
    expect(condGap({ ...readCond('小規模事業者持続化補助金が出たら'), words: ['小規模事業者持続化補助金'] })).toEqual({ missing: [], extra: [] });
    expect(condGap({ ...readCond('補助金'), words: ['GX'] })).toEqual({ missing: [], extra: [] });
    // 分野の待ち受け（お金の流れから）は見ない
    expect(gapNote({ id: 'th-industry', q: '産業・エネルギーの補助金', kind: ['補助金・助成金'], words: [], aud: [], theme: ['industry'], area: [] })).toBeNull();
    // 保存されていた前の条件は、読み直しても、ID も欄もそのまま
    const back = cleanWatch({ conds: [old] }, new Date(SEEN)).conds;
    expect(back).toEqual([old]);
  });

  it('対象と並べたことばを狭く読むだけの札（narrow）は、入れ直すようには言わない。「いまはありません」は、並べたことばを除いた条件に合うものが無く、札には合うものがあるときだけ', () => {
    // 前の読み方の「法人や個人の補助金」：種類だけ（「個人」を対象として読まなかった）。いまの読み方は、対象「個人」とことば「法人」の両方が要る
    const old: Condition = { id: 'sn', q: '法人や個人の補助金', kind: ['補助金・助成金'], words: [], aud: [], theme: [], area: ['全国'] };
    expect(condGap(old)).toEqual({ missing: ['個人'], extra: [], narrow: true });
    // 数は手で決める：札の数（saved）と、ことばの無い対象「個人」だけの条件の数（audOnly）。ほかの条件は、どれも99件
    const asked: Condition[] = [];
    const counter =
      (saved: number, audOnly: number) =>
      (x: Condition): number => {
        asked.push(x);
        if (x === old) return saved;
        return x.aud.map(baseLabel).includes('個人') && !x.words.length && x.kind.includes('補助金・助成金') ? audOnly : 99;
      };
    const said = '入れたことばのとおりの条件に合うものは、いまはありません。';
    // 対象だけの条件に合うものがあれば、ちがいだけを言う
    expect(gapNote(old, counter(94, 83))).toBe('「個人」は、この条件に入っていません。');
    // 数えたのは、並べたことば「法人」を除いた条件（「法人」と「個人」の両方が要る条件ではない）
    expect(asked.some(x => x !== old && x.words.length > 0)).toBe(false);
    expect(asked.some(x => x !== old && x.aud.map(baseLabel).includes('個人') && !x.words.length)).toBe(true);
    // 対象だけの条件にも合うものが無く、札には合うものがあれば、それは言う
    expect(gapNote(old, counter(94, 0))).toBe(`「個人」は、この条件に入っていません。${said}`);
    // 札にも合うものが無ければ（守るものが無い）、ちがいだけ。数を渡さなくても、入れ直すようには言わない
    expect(gapNote(old, counter(0, 0))).toBe('「個人」は、この条件に入っていません。');
    expect(gapNote(old)).toBe('「個人」は、この条件に入っていません。');
    // 並べたことばのほかに、入れたことば（「蓄電池」）があれば、それは除かずに数える
    const extra: Condition = { ...old, id: 'sx', q: '蓄電池の法人や個人の補助金' };
    expect(condGap(extra)).toEqual({ missing: ['個人', '蓄電池'], extra: [], narrow: true });
    const typed =
      (n: number) =>
      (x: Condition): number =>
        x === extra ? 94 : x.aud.map(baseLabel).includes('個人') && x.words.join() === '蓄電池' ? n : 99;
    expect(gapNote(extra, typed(0))).toBe(`「個人」「蓄電池」は、この条件に入っていません。${said}`);
    expect(gapNote(extra, typed(4))).toBe('「個人」「蓄電池」は、この条件に入っていません。');
    for (const n of [0, 4]) expect(gapNote(extra, typed(n))).not.toMatch(/入れ直/);
  });

  it('下書きで、入れたことばから読んだ欄をはずしたら、名前も残った欄から作り直す（名前が条件より多くを約束しない）', () => {
    const d = readCond('東京都の建築の補助金');
    const noWord = dropFromCond(d, 'words', 0);
    expect(noWord).toMatchObject({ q: '東京都の補助金・助成金', id: condIdOf('東京都の補助金・助成金'), words: [], area: ['東京都'] });
    expect(readCond(noWord.q)).toMatchObject({ kind: noWord.kind, words: [], aud: [], area: ['東京都'] });
    const noKind = dropFromCond(readCond('建築の補助金'), 'kind', 0);
    expect(noKind).toMatchObject({ q: '建築', kind: [], words: ['建築'] });
    expect(condGap(noKind)).toEqual({ missing: [], extra: [] });
    // マイページからの対象は、名前が言っていないので、はずしても名前はそのまま
    const pf = readCond('建築の補助金', { kind: 'biz', pref: '大阪府' });
    expect(dropFromCond(pf, 'aud', 0)).toMatchObject({ q: '建築の補助金', id: pf.id, aud: [] });
    // 地域の「全国」をはずすと、地域では外さない（地方の補助金にも合う）。名前を読み直しても「全国」にならないように、そう言う
    const anyArea = dropFromCond(readCond('建築の補助金'), 'area', 0);
    expect(anyArea).toMatchObject({ q: '地域を問わない建築の補助金・助成金', area: [] });
    expect(readCond(anyArea.q)).toMatchObject({ kind: anyArea.kind, words: ['建築'], area: [] });
    // 名前を作り直したあとは、マイページからのものをはずしても作り直す（ほかに何も無ければ、マイページからのもので名前を作る）
    const a = dropFromCond(dropFromCond(pf, 'words', 0), 'kind', 0);
    expect(a.q).toBe('大阪府の事業者向け');
    expect(readCond(a.q)).toMatchObject({ aud: ['事業者'], area: ['大阪府'], words: [] });
    // マイページからの地域をはずしたら、地域を問わない（読み直して「全国」にならない名前）
    expect(dropFromCond(a, 'area', 0).q).toBe('地域を問わない事業者向け');
    expect(readCond('地域を問わない事業者向け')).toMatchObject({ aud: ['事業者'], area: [], words: [] });
    // 並べたことば・名前に付いた種類も、読み直すと同じ欄になる
    for (const p of ['再エネと脱炭素の補助金', '児童手当', 'AIの研究開発の補助金', '事業者向けの子育ての補助金']) {
      const c = readCond(p);
      const x = dropFromCond(c, 'area', 0);
      expect(dropFromCond(x, 'kind', 0).words, p).toEqual(c.words);
      expect(condGap(dropFromCond(x, 'kind', 0)), p).toEqual({ missing: [], extra: [] });
    }
  });

  it('同じことばでも、マイページの設定がちがえば、同じ待ち受けではない（引っこしたあとの「省エネの補助金」）。足すと、前のものと入れかわる', () => {
    const at = (pref: string, kind: '' | 'biz' = '') => readCond('省エネの補助金', { kind, pref });
    const tokyo = at('東京都');
    for (const c of [at('大阪府'), at(''), at('東京都', 'biz')]) {
      expect(c.id).toBe(tokyo.id);
      expect(nearCondition([tokyo], c)).toBeNull();
      expect(swapOf([tokyo], c)).toBe(tokyo);
    }
    expect(swapOf([tokyo], at('東京都'))).toBeNull();
    expect(swapOf([tokyo], readCond('住宅の補助金'))).toBeNull();
    // 前の読み方で保存したもの（「省エネ」を捨てた）は、名前が言うことがちがう：入れかえずに、それを使う（ちがいは gapNote が言う）
    const old: Condition = { ...readCond('省エネの補助金'), words: [], group: undefined };
    expect(nearCondition([old], at('大阪府'))).toBe(old);
    expect(swapOf([old], at('大阪府'))).toBeNull();
  });

  it('制度の「次の回を待つ」：同じ名前か、同じことばのものがあれば、設定や地域がちがっても、もう待ち受けている', () => {
    const c = readCond('業務改善助成金', { kind: '', pref: '大阪府' });
    for (const s of [readCond('業務改善助成金', { kind: 'biz', pref: '東京都' }), readCond('業務改善の助成金'), readCond('東京都の業務改善の助成金')]) expect(namedCondition([s], c), s.q).toBe(s);
    for (const q of ['人材開発の助成金', '業務改善の給付', '事業者向けの業務改善の助成金']) expect(namedCondition([readCond(q)], c), q).toBeNull();
  });

  it('地域だけ、対象だけがちがう条件は、別の待ち受けとして足せる', () => {
    expect(nearCondition([readCond('東京都の省エネの補助金')], readCond('大阪府の省エネの補助金'))).toBeNull();
    expect(nearCondition([readCond('事業者向けの子育ての補助金')], readCond('子育ての補助金'))).toBeNull();
    expect(nearCondition([readCond('子育ての補助金')], readCond('事業者向けの子育ての補助金'))).toBeNull();
    // マイページの地域で読んだものと、ちがう都道府県を言ったものも別
    expect(nearCondition([readCond('省エネの補助金', { kind: '', pref: '東京都' })], readCond('大阪府の省エネの補助金'))).toBeNull();
  });
});

/**
 * 条件の欄を、順番を気にせずにくらべる形（ことばは組ごと）。withProfile なら、マイページからのものも名前が言ったものとして（「（マイページから）」を取って）、
 * そうでなければ、言っていないのと同じにする（マイページからの地域は「全国」）
 */
function fieldsOf(c: Condition, withProfile = true) {
  const own = (xs: readonly string[]) => (withProfile ? xs.map(baseLabel) : xs.filter(x => !x.endsWith('（マイページから）')));
  const area = own(c.area);
  return {
    kind: [...c.kind].sort(),
    words: wordSets(c)
      .map(g => [...g].sort().join('|'))
      .sort(),
    aud: own(c.aud).sort(),
    area: c.area.length && !area.length ? ['全国'] : area.sort()
  };
}

describe('1つの言い方から出たことばは、どれも題になければならない（並べたことばだけが、どれか1つ）', () => {
  // 実際の題（2026年12月4日のデータの、Jグランツと人が整えた制度）
  const titles = [
    'デジタル化・AI導入補助金2026（通常枠）',
    '小規模事業者持続化補助金（一般型 通常枠）第20回',
    '小規模事業者持続化補助金＜創業型＞ 第4回受付締切',
    '⼩規模事業者持続化補助⾦＜⼀般型 災害支援枠（令和8年熊本地震）＞2次公募【商⼯会地区】',
    '令和8年度 建築GX・DX推進事業',
    '建築GX・DX推進事業（令和8年度）【代表事業者及び事業者の登録】',
    '令和8年度 脱炭素成長型経済構造移行推進対策費補助金 （業務用建築物の脱炭素改修加速化事業）',
    '「ポスト5G情報通信システム基盤強化研究開発事業／記録レス介護実現のための介護特化モデル等に関する研究開発（委託）」の公募',
    '令和8年度居宅介護支援事業所経営改善等支援補助金',
    '2026年度「ディープテック・スタートアップ支援基金／国際共同研究開発」の公募',
    '令和6年度こどもDX推進に向けた医療機関等におけるマイナンバーカード利活用推進事業補助金'
  ];
  const real = buildWatchIndex({ updates: [], updatesAt: '', jgrants: titles.map((title, i) => jgrant({ id: 'r' + i, title })), jgrantsAt: '', programs: [] });
  const hits = (c: Condition) => hitsOf(c, real, TODAY, themeName).map(h => h.c.title);

  it('種類や「に関する」「の」をはさんだ前と後ろは、どちらも題にあるものだけ。合う数', () => {
    expect(readCond('建築のDXの補助金')).toMatchObject({ kind: ['補助金・助成金'], words: ['建築', 'DX'], group: [0, 1] });
    expect(readCond('デジタル化・AI導入補助金の通常枠')).toMatchObject({ words: ['デジタル化・AI導入', '通常枠'], group: [0, 1] });
    // 前は「通常枠」だけでも合い、「持続化補助金（一般型 通常枠）」にも合った（2件）
    expect(hits(readCond('デジタル化・AI導入補助金の通常枠'))).toEqual(['デジタル化・AI導入補助金2026（通常枠）']);
    // 前は「持続化」だけでも合い、一般型にも合った
    expect(hits(readCond('持続化補助金の創業型'))).toEqual(['小規模事業者持続化補助金＜創業型＞ 第4回受付締切']);
    // 前は「建築」だけでも合い、「業務用建築物の脱炭素改修」にも合った（3件）
    expect(hits(readCond('建築に関するDX'))).toHaveLength(2);
    expect(hits(readCond('脱炭素に関する建築'))).toEqual(['令和8年度 脱炭素成長型経済構造移行推進対策費補助金 （業務用建築物の脱炭素改修加速化事業）']);
    // 前は「建築のDX」というひと続きのことばで、題に両方があっても合わなかった（0件）
    expect(hits(readCond('建築のDXの補助金'))).toEqual(['令和8年度 建築GX・DX推進事業', '建築GX・DX推進事業（令和8年度）【代表事業者及び事業者の登録】']);
    expect(hits(readCond('介護の研究開発'))).toHaveLength(1);
    expect(hits(readCond('介護に関する研究開発'))).toHaveLength(1);
    expect(hits(readCond('AIに関する研究開発'))).toEqual([]);
    expect(hits(readCond('AI向けの半導体'))).toEqual([]);
  });

  it('「と」「や」「、」で並べたものは、どれか1つ。「の」と組み合わせると、並べたものの1つと、「の」の後ろの両方', () => {
    expect(readCond('DXと脱炭素の補助金')).toMatchObject({ words: ['DX', '脱炭素'], group: [0, 0] });
    expect(hits(readCond('DXと脱炭素の補助金'))).toHaveLength(4);
    expect(readCond('建築と介護の研究開発')).toMatchObject({ words: ['建築', '介護', '研究開発'], group: [0, 0, 1] });
    expect(hits(readCond('建築と介護の研究開発'))).toHaveLength(1);
    // かな書きのことばの中の「の」では分けない
    expect(readCond('ものづくり補助金').words).toEqual(['ものづくり']);
    expect(readCond('のりの補助金').words).toEqual(['のり']);
    expect(readCond('きのこの栽培').words).toEqual(['きのこの栽培']);
    // 知っているかな書きのことば（集めた題にある「こども」）のあとの「の」「と」は、つなぎのことば
    expect(readCond('こどもの未来')).toMatchObject({ words: ['こども', '未来'], group: [0, 1] });
    expect(readCond('こどもと若者の補助金')).toMatchObject({ words: ['こども', '若者'], group: [0, 0] });
  });

  it('前の読み方で保存した条件（組が無い）は、これまでどおり、どれか1つで合う。そのことを言う', () => {
    const old: Condition = { id: 'sold', q: 'DXの研究', kind: [], words: ['DX', '研究'], aud: [], theme: [], area: ['全国'] };
    expect(hits(old)).toHaveLength(5);
    expect(hits(readCond(old.q))).toEqual([]);
    expect(condGap(old)).toEqual({ missing: [], extra: [], loose: true });
    expect(gapNote(old)).toBe('ことばのどれか1つが題にあるだけでも合います。入れたことばのとおりにするには、この待ち受けをやめて、入れ直してください。');
    // 読み直しても組は付けない（合い方を変えない）
    const back = cleanWatch({ conds: [old] }, new Date(SEEN)).conds;
    expect(back).toEqual([old]);
    expect('group' in back[0]!).toBe(false);
    // 1つの組（並べたもの）と同じことばなら、同じ条件
    expect(nearCondition([{ ...old, id: 'x', q: 'x', words: ['再エネ', '脱炭素'] }], readCond('再エネと脱炭素の補助金'))).toBeNull();
    expect(nearCondition([{ ...readCond('再エネと脱炭素の補助金'), id: 'x', q: 'x', group: undefined }], readCond('再エネと脱炭素の補助金'))?.id).toBe('x');
    // 「どちらも」と「どれか1つ」は別の条件
    expect(nearCondition([{ ...readCond('建築のDXの補助金'), id: 'x', q: 'x' }], readCond('建築とDXの補助金'))).toBeNull();
  });

  it('保存されていた組を読み直す：重なりと空のことばは捨てて番号をそろえ、こわれた番号は、そのことばだけの組（いちばんせまい読み方）にする', () => {
    const base = { id: 'g1', q: '建築のDX', kind: [], aud: [], theme: [], area: ['全国'] };
    expect(cleanCondition({ ...base, words: ['建築', 'DX', '建築', ''], group: [3, 5, 3, 1] })).toMatchObject({ words: ['建築', 'DX'], group: [0, 1] });
    expect(cleanCondition({ ...base, words: ['再エネ', '脱炭素'], group: [0, 0] })).toMatchObject({ group: [0, 0] });
    expect(cleanCondition({ ...base, words: ['再エネ', '脱炭素'], group: [0, 'x'] })).toMatchObject({ group: [0, 1] });
    expect(cleanCondition({ ...base, words: ['再エネ', '脱炭素'], group: [0] })).toMatchObject({ group: [0, 1] });
    expect(cleanCondition({ ...base, words: ['再エネ', '脱炭素'], group: [0, -1] })).toMatchObject({ group: [0, 1] });
    expect(cleanCondition({ ...base, words: ['再エネ', '脱炭素'] })).not.toHaveProperty('group');
    // 保存して読み直しても、同じ条件
    const c = readCond('建築と介護の研究開発');
    expect(cleanWatch({ conds: [c] }, new Date(SEEN)).conds).toEqual([c]);
  });

  it('かぎかっこでくくったところは、そのまま1つのことば。種類・対象・地域としては読まない', () => {
    expect(readCond('「子育て」の補助金')).toMatchObject({ kind: ['補助金・助成金'], words: ['子育て'], aud: [] });
    expect(readCond('『消費税』')).toMatchObject({ kind: [], words: ['消費税'] });
    expect(readCond('「脱炭素」の補助金')).toMatchObject({ kind: ['補助金・助成金'], words: ['脱炭素'] });
    expect(readCond('『ふるさと』の『DX』')).toMatchObject({ words: ['ふるさと', 'DX'], group: [0, 1] });
  });

  it('長い名前のはじまりの種類は、名前ごと残す。種類だけを「・」で並べたものは、種類だけ', () => {
    expect(readCond('給付付き税額控除')).toMatchObject({ kind: ['給付', '税'], words: ['給付付き税額控除'] });
    expect(readCond('税額控除')).toMatchObject({ kind: ['税'], words: ['税額控除'] });
    expect(readCond('給付・税')).toMatchObject({ kind: ['給付', '税'], words: [] });
    expect(readCond('補助金の情報')).toMatchObject({ kind: ['補助金・助成金'], words: [] });
  });

  it('チャット：種類も地域も読めず、言い方を分けただけのことばなら、案件の名前として聞かれたとみなす', () => {
    expect(readsNothing(readCond('コーヒー豆の値段'), 'コーヒー豆の値段')).toBe(true);
    expect(readsNothing(readCond('省エネ'), '省エネ')).toBe(true);
    expect(readsNothing(readCond('東京都の省エネ'), '東京都の省エネ')).toBe(false);
    expect(readsNothing(readCond('AI関連'), 'AI関連')).toBe(false);
    expect(readsNothing(readCond('省エネの補助金'), '省エネの補助金')).toBe(false);
  });

  it('チャット：対象の欄に入っていても、入れた言い方に対象のことばが無いもの（話題の「子育て」の対象、マイページの対象）は、何かを読んだことにしない', () => {
    // 話題の「子育て」は、ことば「子育て」と対象「子育て世帯」に読む（読み方は決まり）。言い方には、ことばしか無い
    expect(readCond('子育て')).toMatchObject({ kind: [], words: ['子育て'], aud: ['子育て世帯'] });
    expect(readsNothing(readCond('子育て'), '子育て')).toBe(true);
    expect(readsNothing(readCond('子育てとDX'), '子育てとDX')).toBe(true);
    // マイページの対象（「（マイページから）」）も、言い方から読んだものではない
    const pf = { kind: 'biz', pref: '' } as const;
    expect(readCond('省エネ', pf).aud).toEqual(['事業者（マイページから）']);
    expect(readsNothing(readCond('省エネ', pf), '省エネ')).toBe(true);
    // 言い方に対象のことばがあれば、何かを読んだもの（「子育て世帯」も、対象を言っている）
    expect(readsNothing(readCond('中小企業のAI'), '中小企業のAI')).toBe(false);
    expect(readsNothing(readCond('子育て世帯'), '子育て世帯')).toBe(false);
  });

  it('チャット：ことばだけを並べたものは、どのつなぎのことばでも（空白の有る無し・片側だけでも）同じに、案件の名前として聞かれたとみなす（条件を読むときと同じ見方）', () => {
    const nothing = (p: string): boolean => readsNothing(readCond(p), p);
    for (const j of ['と', 'や', 'か', '、', ',', '&', '/', 'または', 'もしくは', '及び', 'および', 'あるいは']) {
      for (const p of [`AI${j}DX`, `AI ${j} DX`, `AI ${j}DX`, `AI${j} DX`]) {
        // どれも「AI」か「DX」と読む（読み方は決まり）。そのうえで、何も読めなかったとみなす
        expect(wordSets(readCond(p)), p).toEqual([['AI', 'DX']]);
        expect(nothing(p), p).toBe(true);
      }
    }
    // 3つ以上を並べても、つなぎのことばをまぜても同じ
    expect(nothing('AI、DX&GX')).toBe(true);
    expect(nothing('AI / DX または GX')).toBe(true);
    // ことばの一部の「&」「,」「/」（決まった3つの形）は、ことばごと1つ。空白をはさんだ英字1文字の「&」も同じ
    for (const [p, w] of [
      ['R&D', 'R&D'],
      ['R & D', 'R&D'],
      ['1,000万円', '1,000万円'],
      ['補助率1/2', '補助率1/2']
    ]) {
      expect(readCond(p!).words, p).toEqual([w]);
      expect(nothing(p!), p).toBe(true);
    }
    // どちらも要るつなぎ（「の」・空白）だけのものも、これまでどおり
    expect(nothing('AI DX')).toBe(true);
    expect(nothing('ものづくりのDX')).toBe(true);
    // 種類・対象・地域・添えことばを読んだものは、つなぎのことばが何でも、何かを読んだもの
    for (const p of ['AI&補助金', 'AI/中小企業', 'AIまたは東京都', 'AI & DX関連', 'AI/DX 全国']) expect(nothing(p), p).toBe(false);
  });
});

describe('下書きで欄をはずしたあとの名前', () => {
  it('はずしたあとの名前を読み直すと、同じ欄になり、ちがいの一言も出ない（表のことばのすべて、2つまではずしても）', () => {
    const check = (d: Condition, what: string, withProfile: boolean): void => {
      if (!isSavable(d)) {
        expect(d.q, what).toBe('');
        return;
      }
      // 入れたことばから読んだものが何も残っていなければ、名前はマイページからの対象・地域で作る
      const own = fieldsOf(d, false);
      const fromProfile = withProfile || (!own.kind.length && !own.words.length && !own.aud.length);
      expect(fieldsOf(readCond(d.q), fromProfile), `${what} →「${d.q}」`).toEqual(fieldsOf(d, fromProfile));
      expect(gapNote(d), `${what} →「${d.q}」`).toBeNull();
    };
    for (const pf of [undefined, { kind: 'biz', pref: '大阪府' } as const]) {
      for (const raw of WATCH_PHRASES) {
        const c = readCond(standPhrase(raw) || raw, pf);
        expect(gapNote(c), raw).toBeNull();
        for (const k of COND_FIELDS) {
          c[k].forEach((_, i) => {
            const d = dropFromCond(c, k, i);
            const what = `「${raw}」${pf ? '（マイページあり）' : ''}から${k}[${i}]`;
            check(d, what, !pf);
            for (const k2 of COND_FIELDS) d[k2].forEach((_, j) => check(dropFromCond(d, k2, j), `${what}と${k2}[${j}]`, !pf));
          });
        }
      }
    }
  });

  it('ことば「子育て」をはずすと、対象だけの名前（「子育て世帯向け」と入れたときは、これまでどおり、ことばにもする）', () => {
    const fam = dropFromCond(readCond('子育ての補助金'), 'words', 0);
    expect(fam).toMatchObject({ q: '対象が子育て世帯の補助金・助成金', words: [], aud: ['子育て世帯'] });
    expect(gapNote(fam)).toBeNull();
    expect(readCond('子育て世帯向けの補助金')).toMatchObject({ words: ['子育て'], aud: ['子育て世帯'] });
    expect(dropFromCond(readCond('事業者向けの子育ての補助金'), 'words', 0).q).toBe('対象が子育て世帯の、事業者向けの補助金・助成金');
    // 種類をいくつも並べた名前も、読み直すと同じ種類だけ
    expect(dropFromCond(readCond('住民税非課税世帯の給付金'), 'words', 0).q).toBe('給付・税');
  });

  it('地域のほかに何も残らなければ、名前を無くす（保存できない）', () => {
    const farm = dropFromCond(readCond('農業'), 'words', 0);
    expect(farm).toMatchObject({ q: '', words: [], area: ['全国'] });
    expect(isSavable(farm)).toBe(false);
    expect(dropFromCond(readCond('東京の補助金'), 'kind', 0)).toMatchObject({ q: '', area: ['東京都'] });
  });
});

describe('条件に合うものをさがす', () => {
  it('ことばは題で、地域は「全国」か名前を出した都道府県で見る。受付の終わったものと、ふだん外す発表は出さない', () => {
    // 地域を言わなければ「全国」の補助金だけ。Jグランツの動きは補助金と同じものとして1件にする
    // 並びは新しい順（Jグランツは受付開始日）。人が整えた制度は最後
    expect(keys(readCond('省エネの補助金'))).toEqual(['jg:later', 'jg:shoene', 'prog:hojo']);
    const tokyo = hitsOf(readCond('東京都の省エネの補助金'), index, TODAY, themeName);
    expect(tokyo.map(h => h.c.key)).toEqual(['jg:later', 'jg:tokyo', 'jg:shoene', 'prog:hojo']);
    const why = (k: string) => tokyo.find(h => h.c.key === k)?.why;
    expect(why('jg:tokyo')).toBe('題に「省エネ」、地域に「東京都」');
    expect(why('jg:shoene')).toBe('題に「省エネ」、地域が「全国」');
    expect(why('prog:hojo')).toBe('題に「省エネ」');
    // 「〜など8地域」のような書き方でも、名前が入っていれば合う
    expect(keys(readCond('栃木県のDXの補助金'))).toEqual(['jg:multi']);
  });

  it('採択のあとの手続き・練習用の窓口（procedure）は、索引に入れず、待ち受けに合わせず、新しい補助金として知らせない', () => {
    const proc = [
      jgrant({ id: 'koufu', title: '［第十回］省エネ補助金（交付申請等）', start: '2026-11-28', end: '2026-12-20', procedure: true }),
      jgrant({ id: 'renshu', title: '申請練習用 省エネ補助金【補助金の支払いはありません】', start: '2026-11-28', end: null, procedure: true })
    ];
    const ix = buildWatchIndex({ updates, updatesAt: '', jgrants: [...grants, ...proc], jgrantsAt: '', programs: progs });
    expect(ix.byKey.has('jg:koufu')).toBe(false);
    expect(ix.candidates.some(c => c.id === 'koufu' || c.id === 'renshu')).toBe(false);
    expect(hitsOf(readCond('省エネの補助金'), ix, TODAY, themeName).map(h => h.c.key)).toEqual(['jg:later', 'jg:shoene', 'prog:hojo']);
    // 前回見たあと（11月28日）に受付が始まったが、新しく合ったものとしては出さない
    const sum = summarizeWatch({ ...emptyWatch(new Date(SEEN)), conds: [readCond('省エネの補助金')] }, ix, { matterOf: () => null, themeName }, TODAY);
    expect(sum.changes.some(c => /交付申請|練習用/.test(c.text))).toBe(false);
  });

  it('題を、ふだんのことばで書いた法律案は、正式な名前にあることばでも合う。どちらに合ったかを、理由に言う', () => {
    const ix = buildWatchIndex({
      updates: [
        update({ id: 'curated:iryo', type: 'law', title: '高額療養費を決めるときに、家計への影響を考えることを求める法律案', originalTitle: '国民が安心して医療を受けられるための高額療養費等の制度に係る措置に関する法律案' }),
        update({ id: 'gian:iryo2', type: 'law', title: '医療の情報を守る法律案', originalTitle: '医療の情報を守る法律案' })
      ],
      updatesAt: '2026-12-01T21:00:00.000Z',
      jgrants: [],
      jgrantsAt: '',
      programs: []
    });
    const why = (q: string): string[] => hitsOf(readCond(q), ix, TODAY, themeName).map(h => `${h.c.id}：${h.why}`);
    expect(why('医療の法律')).toEqual(['curated:iryo：正式な名前に「医療」', 'gian:iryo2：題に「医療」']);
    expect(why('家計の法律')).toEqual(['curated:iryo：題に「家計」']);
    // ことばが2つ：題と、正式な名前に分かれていても
    expect(why('家計の医療の法律')).toEqual(['curated:iryo：題に「家計」、正式な名前に「医療」']);
    expect(why('年金の法律')).toEqual([]);
    // 「題に…があるものは、いまはありません」と言うのは、正式な名前にも無いとき
    const seen = (q: string): boolean[] => wordGroupFacts(readCond(q), ix, TODAY, themeName).map(f => f.seen);
    expect([seen('国民の法律'), seen('年金の法律')]).toEqual([[true], [false]]);
  });

  it('3文字までの英字のことばは、ほかの英字のことばの一部には合わない（「さがす」と同じ決まり）', () => {
    const ix = buildWatchIndex({
      updates: [],
      updatesAt: '2026-12-01T21:00:00.000Z',
      jgrants: [jgrant({ id: 'inpit', title: 'INPITの海外出願の補助金' }), jgrant({ id: 'it', title: '中小企業のIT化の補助金' })],
      jgrantsAt: '2026-12-01T22:00:00.000Z',
      programs: []
    });
    expect(hitsOf(readCond('ITの補助金'), ix, TODAY, themeName).map(h => h.c.key)).toEqual(['jg:it']);
    expect(hitsOf(readCond('INPITの補助金'), ix, TODAY, themeName).map(h => h.c.key)).toEqual(['jg:inpit']);
  });

  it('種類を言わなければ、補助金・制度の動きと制度から。法律と税は、種類を言ったときだけ', () => {
    expect(keys(readCond('省エネ'))).toEqual(['jg:later', 'jg:shoene', 'prog:hojo']);
    expect(keys(readCond('省エネの法律'))).toEqual(['up:gian:shoene']);
    expect(keys(readCond('デジタル'))).toEqual(['up:mhlw:dx']);
  });

  it('対象を書いている制度は対象で外す（書いていない補助金や動きは外さない）。理由に対象を書く', () => {
    // 「子育て」は対象としても読むので、対象が子育て世帯だけの制度なら、題に無くてもよい（児童手当）。
    // だれでも使える制度（高額療養費）は、題に「子育て」が無いので合わせない
    const family = hitsOf(readCond('子育て世帯の給付'), index, TODAY, themeName);
    expect(family.map(h => h.c.key)).toEqual(['prog:jidou', 'prog:shugaku']);
    expect(family[0]?.why).toBe('対象が「子育て世帯」');
    // ことばの無い、対象だけの条件なら、子育て世帯も使える制度として合う
    const persons = hitsOf(readCond('給付', { kind: 'person', pref: '' }), index, TODAY, themeName);
    expect(persons.map(h => h.c.key)).toContain('prog:kougaku');
    expect(persons.find(h => h.c.key === 'prog:kougaku')?.why).toBe('対象が「個人・子育て世帯」');
    // 対象が合うもの（制度）が先、だれ向けかが書かれていないもの（Jグランツ）が後
    const biz = hitsOf(readCond('省エネ', { kind: 'biz', pref: '' }), index, TODAY, themeName);
    expect(biz.map(h => h.c.key)).toEqual(['prog:hojo', 'jg:later', 'jg:shoene']);
    expect(biz.map(h => h.noAud)).toEqual([false, true, true]);
    expect(biz[0]?.why).toBe('題に「省エネ」、対象が「事業者・中小企業」');
    expect(biz[1]?.why).toBe('題に「省エネ」、だれ向けかは書かれていない');
    expect(keys(readCond('省エネ', { kind: 'person', pref: '' }))).toEqual(['jg:later', 'jg:shoene']);
  });

  it('対象を条件にすると、だれ向けかが書かれていないもの（Jグランツ・動き）は外さず、対象が合うものの後ろに並べ、そう言う', () => {
    const hits = hitsOf(readCond('NPO向けの補助金'), index, TODAY, themeName);
    expect(hits.map(h => h.c.key)).toEqual(['prog:jizoku-p', 'prog:gyomu', 'prog:career', 'prog:kyumin', 'jg:later', 'up:curated:gx', 'jg:shoene']);
    expect(hits.map(h => h.noAud)).toEqual([false, false, false, false, true, true, true]);
    expect(hits[3]?.why).toBe('対象が「NPO・団体」');
    expect(hits[4]?.why).toBe('種類が「補助金・助成金」、だれ向けかは書かれていない');
    expect(noAudNote(3, hits.length, true)).toBe('うち3件は、だれ向けかがデータに書かれていません（対象が合うものの後ろに並べています）。');
    expect(noAudNote(3, hits.length, false)).toBe('うち3件は、だれ向けかがデータに書かれていません。');
    expect(noAudNote(3, 3, true)).toBe('どれも、だれ向けかがデータに書かれていません。');
    expect(noAudNote(0, 3, true)).toBeNull();
    // 対象を条件にしていなければ、だれ向けかは見ない
    expect(hitsOf(readCond('補助金'), index, TODAY, themeName).some(h => h.noAud)).toBe(false);
  });

  it('ことばの欄は、組ごとに見せる（組の中は「か」）。前の読み方の条件は、全部が「か」でつながる', () => {
    expect(wordLines(readCond('建築のDXの補助金'))).toEqual(['建築', 'DX']);
    expect(wordLines(readCond('再エネと脱炭素の補助金'))).toEqual(['再エネ か 脱炭素']);
    expect(wordLines(readCond('建築と介護の研究開発'))).toEqual(['建築 か 介護', '研究開発']);
    expect(wordLines({ words: ['生成AI', 'AI'] })).toEqual(['生成AI か AI']);
    expect(wordLines(readCond('補助金'))).toEqual([]);
  });

  it('分野の待ち受け（お金の流れから）は、分野の分かるものだけから選ぶ', () => {
    const c: Condition = { id: 'th-industry', q: '産業・エネルギーの補助金', kind: ['補助金・助成金'], words: [], aud: [], theme: ['industry'], area: [] };
    const hits = hitsOf(c, index, TODAY, themeName);
    // Jグランツの補助金は、同じ補助金の動き（jgrants:shoene）の分野で分かる。動きの無い補助金（jg:later など）は外す
    expect(hits.map(h => h.c.key)).toEqual(['up:curated:gx', 'jg:shoene', 'prog:jizoku-p', 'prog:gx-p', 'prog:gyomu', 'prog:hojo']);
    expect(hits[0]?.why).toBe('分野が「産業・エネルギー」');
  });

  it('新しく出たもの（見せたものの控えが無い、前に保存した待ち受け）：Jグランツは前回より後に受付が始まったもの（これからのものは、まだ数えない）、動きは前回より後に見つけたもの', () => {
    const fresh = (k: string) => freshHits(readCond('省エネ'), [{ c: index.byKey.get(k)!, why: '', noAud: false }], SEEN, TODAY).get(k) ?? null;
    expect(fresh('jg:tokyo')).toBe('itself');
    expect(fresh('jg:shoene')).toBeNull();
    expect(fresh('jg:later')).toBeNull();
    expect(fresh('up:mhlw:dx')).toBe('itself');
    expect(fresh('up:curated:gx')).toBeNull();
    expect(fresh('prog:hojo')).toBeNull();
  });

  it('待ち受けの例は、いまのデータで合うものがある話題だけ。合う数の多い順で、待ち受け中のものは出さない', () => {
    const ex = exampleConditions(index, TODAY, themeName);
    expect(ex.map(x => [x.phrase, x.hits])).toEqual([
      ['省エネの補助金', 3],
      ['GXの補助金', 2],
      ['創業の補助金', 1]
    ]);
    expect(exampleConditions(index, TODAY, themeName, undefined, [readCond('省エネの補助金')]).map(x => x.phrase)).toEqual(['GXの補助金', '創業の補助金', '住宅の補助金']);
  });
});

describe('読みきれなかった言い方の見張り：合わないわけになっていることばと、はずしたときの数（wordGroupFacts・wordMisses）', () => {
  const facts = (c: Condition) => wordGroupFacts(c, index, TODAY, themeName);
  const n = (c: Condition) => hitsOf(c, index, TODAY, themeName).length;

  it('ことばの組ごとに、いまの題にあるかと、その組をはずした条件に合う数。はずす（dropWords）と、条件に合う数がその数になる', () => {
    const c = readCond('蓄電池の補助金');
    expect(n(c)).toBe(0);
    expect(facts(c)).toEqual([{ words: ['蓄電池'], seen: false, rest: n(readCond('補助金')) }]);
    expect(n(readCond('補助金'))).toBeGreaterThan(0);
    const dropped = dropWords(c, ['蓄電池']);
    expect(dropped).toMatchObject({ q: '補助金・助成金', kind: ['補助金・助成金'], words: [], group: [] });
    expect(n(dropped)).toBe(facts(c)[0]!.rest);
    // 題にあることばは seen
    expect(facts(readCond('省エネの補助金'))).toEqual([{ words: ['省エネ'], seen: true, rest: n(readCond('補助金')) }]);
  });

  it('題は、待ち受けが照合するものすべてで見る：種類が合わないもの（法律の題）でもある。受付の終わったJグランツの題は見ない', () => {
    // 「省エネ法」は法律案の題にあるが、補助金には無い。条件は0件でも、題にはある（「どの題にも無い」とは言わない）
    const law = readCond('省エネ法の補助金');
    expect(n(law)).toBe(0);
    expect(facts(law)[0]).toMatchObject({ words: ['省エネ法'], seen: true });
    // 「受付終了」は、受付の終わったJグランツの題にだけある
    expect(facts(readCond('受付終了の補助金'))[0]).toMatchObject({ words: ['受付終了'], seen: false });
  });

  it('組の中のことばは、どれか1つが題にあれば seen。組をはずすと、組のことばを全部はずす。前の読み方の条件（組が無い）は、全部で1つの組', () => {
    const c = readCond('蓄電池か水素の省エネの補助金');
    expect(facts(c)).toEqual([
      { words: ['蓄電池', '水素'], seen: false, rest: n(readCond('省エネの補助金')) },
      { words: ['省エネ'], seen: true, rest: 0 }
    ]);
    expect(dropWords(c, ['蓄電池', '水素'])).toMatchObject({ words: ['省エネ'], group: [0] });
    expect(facts(readCond('蓄電池か省エネの補助金'))[0]).toMatchObject({ seen: true });
    const old: Condition = { id: 'x', q: '蓄電池の省エネの補助金', kind: ['補助金・助成金'], words: ['蓄電池', '省エネ'], aud: [], theme: [], area: ['全国'] };
    expect(facts(old)).toEqual([{ words: ['蓄電池', '省エネ'], seen: true, rest: n(readCond('補助金')) }]);
  });

  it('はずすと地域のほかに何も残らないなら、数は無い（null）。マイページからの対象が残れば、その条件の数', () => {
    expect(facts(readCond('コーヒー豆'))).toEqual([{ words: ['コーヒー豆'], seen: false, rest: null }]);
    const pf = readCond('コーヒー豆', { kind: 'biz', pref: '' });
    expect(facts(pf)).toEqual([{ words: ['コーヒー豆'], seen: false, rest: n({ ...pf, words: [], group: [] }) }]);
    expect(facts(readCond('補助金'))).toEqual([]);
  });

  it('一言（wordMissText）は、数を先に、どのことばが題に無いかと、ほかの条件に合う数。はずすようには言わない', () => {
    // どの題にも無い
    expect(wordMissText({ words: ['中小企業なら'], seen: false, rest: 93 })).toBe('題に「中小企業なら」があるものは、いまはありません（ほかの条件に合うものは93件）');
    expect(wordMissText({ words: ['蓄電池', '水素'], seen: false, rest: 0 })).toBe('題に「蓄電池」か「水素」があるものは、いまはありません（ほかの条件に合うものは0件）');
    expect(wordMissText({ words: ['コーヒー豆'], seen: false, rest: null })).toBe('題に「コーヒー豆」があるものは、いまはありません');
    // 題にはあるが、ほかの条件に合うものの題には無い（「法人や個人の補助金」の「法人」）
    expect(wordMissText({ words: ['法人'], seen: true, rest: 83 })).toBe('ほかの条件に合う83件の題には、「法人」がありません');
    expect(wordMissText({ words: ['農家', '漁業'], seen: true, rest: 5 })).toBe('ほかの条件に合う5件の題には、「農家」も「漁業」もありません');
    for (const t of [wordMissText({ words: ['X'], seen: false, rest: 1 }), wordMissText({ words: ['X'], seen: true, rest: 1 }), wordMissMoreText(2)]) {
      expect(t).not.toMatch(/はずして|やめて|入れ直/);
    }
  });

  it('見せるのは、どの題にも無い組と、題にはあってもはずすと合うものが出る組。2組まで、ほかは数で。合うものが無くならない組（はずしても0件）は見せない', () => {
    const c = readCond('蓄電池の水素のコーヒー豆の省エネの補助金');
    const u = wordMisses(facts(c));
    expect(u.shown.map(f => f.words)).toEqual([['蓄電池'], ['水素']]);
    expect(u.more).toBe(1);
    expect(wordMissMoreText(u.more)).toBe('ほかに1つ、同じようなことばがあります');
    // 「省エネ」は題にあり、はずしても（ほかのことばのせいで）0件：見せない
    expect(facts(c).find(f => f.words[0] === '省エネ')).toEqual({ words: ['省エネ'], seen: true, rest: 0 });
    // 題にはある「省エネ法」（法律案の題）：補助金に合うものの題には無いので、見せる（はずすと、補助金の数）
    const law = wordMisses(facts(readCond('省エネ法の補助金')));
    expect(law).toEqual({ shown: [{ words: ['省エネ法'], seen: true, rest: n(readCond('補助金')) }], more: 0, whole: null });
    expect(wordMissText(law.shown[0]!)).toBe(`ほかの条件に合う${n(readCond('補助金'))}件の題には、「省エネ法」がありません`);
    // 地域のほかに何も残らない組は、題にあれば見せない（はずせない。数も無い）
    expect(wordMisses([{ words: ['省エネ法'], seen: true, rest: null }])).toEqual({ shown: [], more: 0, whole: null });
    expect(wordMisses([])).toEqual({ shown: [], more: 0, whole: null });
  });

  it('どの組を1つはずしても合うものが出ないときは、ことばをどれもはずした条件に合う数を言う（whole）。1組だけ・はずすと合うものが出る組がある・どれもはずしても0件なら、言わない', () => {
    const off = (c: Condition) => wordsOffCount(c, index, TODAY, themeName);
    const of = (q: string, removable = false) => wordMissesOf(readCond(q), index, TODAY, themeName, removable);
    const all = n(readCond('補助金'));
    expect(all).toBeGreaterThan(0);
    // 「省エネ法」は法律案の題に、「宅配便」は意見募集の題にあるが、どちらも補助金の題には無い：どちらか1つをはずしても0件
    const c = readCond('省エネ法の宅配便の補助金');
    expect(n(c)).toBe(0);
    expect(facts(c)).toEqual([
      { words: ['省エネ法'], seen: true, rest: 0 },
      { words: ['宅配便'], seen: true, rest: 0 }
    ]);
    expect(off(c)).toBe(all);
    // ことばをどれもはずした数を渡さなければ、行が1つも無い（どのことばのせいかも、ほかの条件に何件合うかも言えない）
    expect(wordMisses(facts(c))).toEqual({ shown: [], more: 0, whole: null });
    const m = of('省エネ法の宅配便の補助金');
    expect(m).toEqual({ shown: [], more: 0, whole: { words: ['省エネ法', '宅配便'], rest: all } });
    // そのことばを全部はずすと、条件に合う数は、その行の数になる（札を1枚ずつはずしたのと同じ条件）
    expect(n(dropWords(c, m.whole!.words))).toBe(m.whole!.rest);
    expect(dropWords(c, m.whole!.words)).toEqual(dropFromCond(dropFromCond(c, 'words', 1), 'words', 0));
    expect(wordMissWholeText(94)).toBe('ことばのほかの条件に合う94件に、ことばがどれも題にあるものはありません');
    expect(wordMissWholeText(94)).not.toMatch(/はずして|やめて|入れ直/);
    // どの題にも無い組の行（どれも0件）があっても、言う。組のことば（「か」でつないだもの）も、全部はずす
    const mixed = of('蓄電池か水素の宅配便の補助金');
    expect(mixed.shown).toEqual([{ words: ['蓄電池', '水素'], seen: false, rest: 0 }]);
    expect(mixed.whole).toEqual({ words: ['蓄電池', '水素', '宅配便'], rest: all });
    // 1組だけ（その行の数が、ことばをはずした数）
    expect(of('蓄電池の補助金')).toMatchObject({ shown: [{ words: ['蓄電池'], rest: all }], whole: null });
    // はずすと合うものが出る組があれば、その行が数を言う
    expect(of('蓄電池の省エネの補助金')).toMatchObject({ shown: [{ words: ['蓄電池'], rest: n(readCond('省エネの補助金')) }], whole: null });
    // ことばのほかに条件が無い（どれもはずすと保存できない）・ことばが無い
    expect(off(readCond('蓄電池の水素'))).toBeNull();
    expect(of('蓄電池の水素').whole).toBeNull();
    expect(off(readCond('補助金'))).toBeNull();
    // どれもはずしても0件（ほかの条件に合うものが無い）なら、言わない
    const two = [
      { words: ['A'], seen: true, rest: 0 },
      { words: ['B'], seen: true, rest: 0 }
    ];
    expect(wordMisses(two, 2, 0).whole).toBeNull();
    expect(wordMisses(two, 2, null).whole).toBeNull();
    expect(wordMisses(two, 2, 5).whole).toEqual({ words: ['A', 'B'], rest: 5 });
    expect(wordMisses([two[0]!], 2, 5).whole).toBeNull();
    expect(wordMisses([two[0]!, { words: ['B'], seen: true, rest: 1 }], 2, 5).whole).toBeNull();
    // 札は、はずせる組だけを見せる（removable）
    expect(of('コーヒー豆', true)).toEqual({ shown: [], more: 0, whole: null });
    expect(of('コーヒー豆').shown).toHaveLength(1);
  });

  it('見せた組をはずすと、条件に合う数は、その行の数になる（行のボタンは、札の「×」と同じ）', () => {
    for (const q of ['蓄電池の補助金', '省エネ法の補助金', '蓄電池の水素のコーヒー豆の省エネの補助金', '受付終了の補助金']) {
      const c = readCond(q);
      for (const f of wordMisses(facts(c), 9).shown) {
        const next = dropWords(c, f.words);
        expect(n(next), `${q}：${f.words.join('|')}`).toBe(f.rest);
        // 札を1枚ずつはずしたのと同じ条件
        let byChip = c;
        for (const w of f.words) byChip = dropFromCond(byChip, 'words', byChip.words.indexOf(w));
        expect(next, q).toEqual(byChip);
      }
    }
  });
});

describe('締切', () => {
  it('きょうからの日数を数え、近い順に。過ぎたものは最後。データから消えたものは控えを使う', () => {
    const w: WatchState = {
      ...emptyWatch(new Date(SEEN)),
      deadlines: [
        { key: 'jg:tokyo', title: '古い名前', date: '2027-01-30' },
        { key: 'jg:gone', title: 'もう載っていない補助金', date: '2026-11-28' },
        { key: 'up:pc:1', title: '', date: '2026-12-11' },
        { key: 'prog:hojo', title: '', date: '2026-12-31' },
        { key: 'jg:shoene', title: '', date: '2026-12-10' }
      ]
    };
    const tiles = deadlineTiles(w, index, TODAY);
    expect(tiles.map(t => [t.key, t.left])).toEqual([
      ['jg:shoene', 8],
      ['up:pc:1', 9],
      ['prog:hojo', 29],
      ['jg:tokyo', 60],
      ['jg:gone', -4]
    ]);
    // データにあれば、データの名前と日付
    expect(tiles[3]).toMatchObject({ title: '【東京都】省エネ型設備の導入支援', date: '2027-01-31' });
    expect(tiles[4]).toMatchObject({ title: 'もう載っていない補助金', c: null });
    // 時計を進めると、日数も変わる
    expect(deadlineTiles(w, index, '2026-12-10')[0]).toMatchObject({ key: 'jg:shoene', left: 0 });
  });
  it('新しく申し込めない窓口だと、あとで分かった補助金：日数を数えず、最後に並べ、そう言う。待ち受けにも、これからの締切にも入らない', () => {
    const jgrants = grants.map(g => (g.id === 'tokyo' ? { ...g, procedure: true as const } : g));
    const now = buildWatchIndex({ updates, updatesAt: '2026-12-01T21:00:00.000Z', jgrants, jgrantsAt: '2026-12-01T22:00:00.000Z', programs: progs });
    const w: WatchState = {
      ...emptyWatch(new Date(SEEN)),
      deadlines: [
        { key: 'jg:tokyo', title: '【東京都】省エネ型設備の導入支援', date: '2026-12-08' },
        { key: 'jg:shoene', title: '', date: '2026-12-10' }
      ]
    };
    const tiles = deadlineTiles(w, now, TODAY);
    expect(tiles.map(t => [t.key, t.left])).toEqual([
      ['jg:shoene', 8],
      ['jg:tokyo', -1]
    ]);
    expect(tiles[1]).toMatchObject({ title: '【東京都】省エネ型設備の導入支援', c: null });
    expect(tiles[1]!.shut!.url).toMatch(/^https:/);
    expect(deadlinePhrase(tiles[1]!, TODAY)).toBe(SHUT_TEXT);
    // 締切が近づいたこと・これからの締切・待ち受けには出ない。印の無いもの（shoene）だけ
    const sum = summarizeWatch(w, now, { matterOf: () => null, themeName }, TODAY);
    expect(sum.changes.filter(c => c.kind === 'deadline').map(c => c.target)).toEqual(['wd-jg:shoene']);
    expect(JSON.stringify(sum.upcoming)).not.toContain('jg:tokyo');
    expect(now.candidates.some(c => c.id === 'tokyo')).toBe(false);
    expect(watchedDeadline(now, 'jg:tokyo', SEEN)).toBeNull();
  });
});

describe('締切より前に済ませる手順の期限（持続化補助金の様式4の発行依頼）', () => {
  // 公式ページ（r6.jizokukahojokin.info）：申請の締切は12月15日 17時、事業支援計画書（様式4）の発行依頼は12月4日まで
  const WHAT = '事業支援計画書（様式4）の発行依頼';
  const jizoku = (over: Partial<Parameters<typeof program>[0]> & { id: string }) =>
    program({
      kind: '補助金',
      aud: ['biz'],
      theme: 'industry',
      status: 'open',
      statusText: '受付中 ・ 2026年12月15日 17時まで（商工会・商工会議所の書類の依頼は2026年12月4日まで）',
      deadline: '2026-12-15',
      cutoffs: [{ date: '2026-12-04', what: WHAT }],
      ...over
    });
  const TSUJO = jizoku({ id: 'jizoku-tsujo', name: '小規模事業者持続化補助金（一般型 通常枠）第20回', amt: '上限 50万円', link: { name: '補助金事務局', url: 'https://r6.jizokukahojokin.info/' } });
  // 創業型は、Jグランツの補助金と同じものとして1つにまとまる（公式のページは事務局、Jグランツのページはもとにしたページ）
  const JG = 'a0WfQ000003kEuHUAU';
  const SOGYO = jizoku({
    id: 'jizoku-p',
    name: '小規模事業者持続化補助金（創業型）第4回',
    link: { name: '補助金事務局', url: 'https://r6.jizokukahojokin.info/sogyo/' },
    sources: [{ name: 'Jグランツ', url: `https://www.jgrants-portal.go.jp/subsidy/${JG}` }]
  });
  const ix = buildWatchIndex({
    updates: [],
    updatesAt: '',
    jgrants: [
      jgrant({ id: JG, title: '小規模事業者持続化補助金＜創業型＞ 第4回受付締切', start: '2026-11-05', end: '2026-12-15' }),
      jgrant({ id: 'shoene', title: '省エネ補助金', start: '2026-11-01', end: '2026-12-10' }),
      jgrant({ id: 'gone', title: '受付の終わった補助金', start: '2026-10-01', end: '2026-12-01' })
    ],
    jgrantsAt: '',
    programs: [TSUJO, SOGYO]
  });
  const watching = (seen: string, keys: string[]): WatchState => ({
    ...emptyWatch(new Date(seen)),
    deadlines: keys.map(key => ({ key, title: '', date: key === 'jg:shoene' ? '2026-12-10' : key === 'jg:gone' ? '2026-12-01' : '2026-12-15' }))
  });
  const ALL = ['jg:gone', 'jg:shoene', 'prog:jizoku-tsujo'];
  const tiles = (today: string, keys = ALL) => deadlineTiles(watching('2026-11-01T00:00:00.000Z', keys), ix, today);
  const deps = { matterOf: () => null, themeName };

  it('制度の手順の期限は、Jグランツの補助金とまとめたときも、締切の札で読める', () => {
    expect(ix.byKey.get('prog:jizoku-tsujo')?.prog?.id).toBe('jizoku-tsujo');
    expect(ix.byKey.get('jg:' + JG)).toMatchObject({ src: 'jgrant', end: '2026-12-15' });
    expect(ix.byKey.get('jg:' + JG)?.prog?.id).toBe('jizoku-p');
    expect(ix.byKey.get('jg:shoene')?.prog).toBeNull();
  });

  it('期限の前と当日：動く日は手順の期限（あと何日か、並べる順も）。締切はとなりに出す', () => {
    const t = tiles('2026-12-03');
    expect(t.map(x => [x.key, x.date, x.left, deadlineRank(x)])).toEqual([
      ['prog:jizoku-tsujo', '2026-12-04', 1, 0],
      ['jg:shoene', '2026-12-10', 7, 0],
      ['jg:gone', '2026-12-01', -2, 2]
    ]);
    expect(t[0]).toMatchObject({ end: '2026-12-15', time: '17時', step: { what: WHAT, date: '2026-12-04', left: 1 }, stepPast: null });
    // 手順の期限の無いものは、動く日が締切
    expect(t[1]).toMatchObject({ end: '2026-12-10', time: '', step: null, stepPast: null });
    expect(deadlinePhrase(t[0]!, '2026-12-03')).toBe(`${WHAT}は12月4日（金）まで（あと1日）。申請の締切は12月15日（火）17時です`);
    expect(deadlinePhrase(t[1]!, '2026-12-03')).toBe('12月10日（木）まで（あと7日）');
    const on = tiles('2026-12-04');
    expect(on[0]).toMatchObject({ key: 'prog:jizoku-tsujo', date: '2026-12-04', left: 0, step: { left: 0 } });
    expect(deadlinePhrase(on[0]!, '2026-12-04')).toBe(`${WHAT}は、きょう12月4日（金）まで。申請の締切は12月15日（火）17時です`);
  });

  it('期限を過ぎて締切の前：受付中としては数えず、受付中のもののあと、締切を過ぎたものの前。「あと何日」ではなく、そのことを言う', () => {
    for (const today of ['2026-12-05', '2026-12-15']) {
      const t = tiles(today);
      expect(t.map(x => [x.key, deadlineRank(x)])).toEqual(
        today === '2026-12-05'
          ? [
              ['jg:shoene', 0],
              ['prog:jizoku-tsujo', 1],
              ['jg:gone', 2]
            ]
          : [
              ['prog:jizoku-tsujo', 1],
              ['jg:shoene', 2],
              ['jg:gone', 2]
            ]
      );
      const jz = t.find(x => x.key === 'prog:jizoku-tsujo')!;
      expect(jz).toMatchObject({ date: '2026-12-15', end: '2026-12-15', step: null, stepPast: { what: WHAT, date: '2026-12-04' } });
      expect(deadlinePhrase(jz, today)).toBe(`${WHAT}は12月4日（金）で締め切られました。すでに依頼した人だけが、12月15日（火）17時まで申請できます`);
    }
  });

  it('締切を過ぎたら、手順の期限のことは言わず、ほかの締切を過ぎたものと同じ', () => {
    const jz = tiles('2026-12-16').find(x => x.key === 'prog:jizoku-tsujo')!;
    expect(jz).toMatchObject({ date: '2026-12-15', left: -1, step: null, stepPast: null });
    expect(deadlineRank(jz)).toBe(2);
    expect(deadlinePhrase(jz, '2026-12-16')).toBe('12月15日（火）17時まで（締切を過ぎました）');
  });

  it('Jグランツの補助金とまとめた制度も、どちらの入口からウォッチしても、手順の期限で1枚', () => {
    for (const key of ['jg:' + JG, 'prog:jizoku-p']) {
      const [t] = tiles('2026-12-03', [key]);
      expect(t).toMatchObject({ date: '2026-12-04', left: 1, end: '2026-12-15', time: '17時', step: { what: WHAT } });
      expect(tiles('2026-12-05', [key])[0]).toMatchObject({ left: 10, step: null, stepPast: { what: WHAT } });
    }
  });

  it('前回からの変化：手順の期限まで14日以内に入ったら、その期限のこととして知らせる', () => {
    const sum = summarizeWatch(watching('2026-11-15T00:00:00.000Z', ['prog:jizoku-tsujo']), ix, deps, '2026-12-03');
    expect(sum.changes.map(c => [c.kind, c.key, c.date, c.text, c.of, c.target])).toEqual([
      ['deadline', 'dl:prog:jizoku-tsujo', '2026-12-04', `${WHAT}の期限が近づいています（あと1日）`, '小規模事業者持続化補助金（一般型 通常枠）第20回', 'wd-prog:jizoku-tsujo']
    ]);
    expect(summarizeWatch(watching('2026-11-15T00:00:00.000Z', ['prog:jizoku-tsujo']), ix, deps, '2026-12-04').changes.map(c => c.text)).toEqual([`${WHAT}は、きょうが期限です`]);
    // 前回見たとき（11月25日）に、手順の期限はもう14日以内だった。締切（12月15日）が14日以内に入ったことは、別には知らせない
    expect(summarizeWatch(watching('2026-11-25T00:00:00.000Z', ['prog:jizoku-tsujo']), ix, deps, '2026-12-03').changes).toEqual([]);
  });

  it('前回からの変化：前回見たときにはまだだった手順の期限を過ぎたら、そのことを1件。過ぎてから見ていれば数えない', () => {
    const closed = [['deadline', 'dl:prog:jizoku-tsujo', '2026-12-04', `${WHAT}は12月4日（金）で締め切られました`]];
    const at = (seen: string, today: string) =>
      summarizeWatch(watching(seen, ['prog:jizoku-tsujo']), ix, deps, today).changes.map(c => [c.kind, c.key, c.date, c.text]);
    expect(at('2026-12-02T03:00:00.000Z', '2026-12-05')).toEqual(closed);
    // 期限の当日（まだ間に合う日）に見ていても、そのあと過ぎたことは変化
    expect(at('2026-12-04T03:00:00.000Z', '2026-12-05')).toEqual(closed);
    expect(at('2026-12-04T03:00:00.000Z', '2026-12-14')).toEqual(closed);
    expect(at('2026-12-05T03:00:00.000Z', '2026-12-06')).toEqual([]);
    // 締切を過ぎたあとは、何も知らせない
    expect(at('2026-12-02T03:00:00.000Z', '2026-12-16')).toEqual([]);
  });

  it('これからの締切：手順の期限の前は、その期限の日と名前。期限を過ぎて締切の前は、締切の日とそのこと', () => {
    const rows = (today: string) =>
      summarizeWatch({ ...watching(`${today}T03:00:00.000Z`, ALL) }, ix, deps, today).upcoming.map(r => [r.date, r.text, r.of, r.target]);
    expect(rows('2026-12-03')).toEqual([
      ['2026-12-04', `${WHAT}の期限`, '小規模事業者持続化補助金（一般型 通常枠）第20回 ・ あと1日', 'wd-prog:jizoku-tsujo'],
      ['2026-12-10', '省エネ補助金の締切', 'あと7日', 'wd-jg:shoene']
    ]);
    expect(rows('2026-12-05')).toEqual([
      ['2026-12-10', '省エネ補助金の締切', 'あと5日', 'wd-jg:shoene'],
      ['2026-12-15', '小規模事業者持続化補助金（一般型 通常枠）第20回の締切', `${WHAT}は12月4日（金）で締め切られました`, 'wd-prog:jizoku-tsujo']
    ]);
    expect(rows('2026-12-16')).toEqual([]);
  });

  it('手順の期限が2つあって、1つ目を過ぎ、2つ目がまだ：札の組、受付の文、チャットのことば、これからの締切のどれも、過ぎたことを先に言う', () => {
    // いまのデータには無い形（期限が1つの制度だけ）。札・受付の文（statusLine）・変化の一覧と同じ順に読むことを確かめる
    const two = program({
      id: 'two',
      name: '二段の制度',
      kind: '補助金',
      status: 'open',
      statusText: '受付中 ・ 2026年12月25日（金）まで',
      deadline: '2026-12-25',
      cutoffs: [
        { date: '2026-12-10', what: '書類の発行依頼' },
        { date: '2026-12-04', what: '事前の届け出' }
      ]
    });
    const ix2 = buildWatchIndex({ updates: [], updatesAt: '', jgrants: [jgrant({ id: 'g', title: 'ふつうの補助金', start: '2026-11-01', end: '2026-12-08' })], jgrantsAt: '', programs: [two] });
    const w = (seen: string): WatchState => ({
      ...emptyWatch(new Date(seen)),
      deadlines: [
        { key: 'prog:two', title: '', date: '2026-12-25' },
        { key: 'jg:g', title: '', date: '2026-12-08' }
      ]
    });
    const today = '2026-12-05';
    const t = deadlineTiles(w('2026-12-05T03:00:00.000Z'), ix2, today);
    // 受付中のもの（12月8日）のあと。動く日は、まだの手順の期限（12月10日）
    expect(t.map(x => [x.key, deadlineRank(x), x.date, x.left])).toEqual([
      ['jg:g', 0, '2026-12-08', 3],
      ['prog:two', 1, '2026-12-10', 5]
    ]);
    const tw = t[1]!;
    expect(tw).toMatchObject({ end: '2026-12-25', step: { what: '書類の発行依頼', date: '2026-12-10', left: 5 }, stepPast: { what: '事前の届け出', date: '2026-12-04' } });
    expect(statusLine(two, today)).toBe('事前の届け出は12月4日（金）で締め切られました。すでに依頼した人だけが、12月25日（金）まで申請できます。');
    expect(deadlinePhrase(tw, today)).toBe('事前の届け出は12月4日（金）で締め切られました。すでに依頼した人だけが、12月25日（金）まで申請できます。書類の発行依頼は12月10日（木）まで（あと5日）です');
    const sum = summarizeWatch(w('2026-12-05T03:00:00.000Z'), ix2, deps, today);
    expect(sum.upcoming.map(r => [r.date, r.text, r.of])).toEqual([
      ['2026-12-08', 'ふつうの補助金の締切', 'あと3日'],
      ['2026-12-25', '二段の制度の締切', '事前の届け出は12月4日（金）で締め切られました ・ 書類の発行依頼は12月10日（木）まで（あと5日）']
    ]);
    // 前回見たのが1つ目の期限より前なら、変化は「締め切られました」の1件（2つ目の期限が近いことは、別には数えない）
    expect(summarizeWatch(w('2026-12-02T03:00:00.000Z'), ix2, deps, today).changes.filter(c => c.key === 'dl:prog:two').map(c => [c.date, c.text])).toEqual([
      ['2026-12-04', '事前の届け出は12月4日（金）で締め切られました']
    ]);
    // 1つ目の期限の前は、近いほうの期限だけを言う（ふつうの手順の期限と同じ）
    const before = deadlineTiles(w('2026-12-03T03:00:00.000Z'), ix2, '2026-12-03').find(x => x.key === 'prog:two')!;
    expect(deadlineRank(before)).toBe(0);
    expect(deadlinePhrase(before, '2026-12-03')).toBe('事前の届け出は12月4日（金）まで（あと1日）。申請の締切は12月25日（金）です');
    // 2つとも過ぎたら、遅いほうの期限を過ぎたことを言う
    const both = deadlineTiles(w('2026-12-11T03:00:00.000Z'), ix2, '2026-12-11').find(x => x.key === 'prog:two')!;
    expect(both).toMatchObject({ date: '2026-12-25', left: 14, step: null, stepPast: { what: '書類の発行依頼', date: '2026-12-10' } });
    expect(deadlinePhrase(both, '2026-12-11')).toBe('書類の発行依頼は12月10日（木）で締め切られました。すでに依頼した人だけが、12月25日（金）まで申請できます');
  });
});

describe('前回見たときからの変化', () => {
  const hosei: Matter = matter({
    id: 'm:hosei2',
    title: '令和8年度 第2次補正予算',
    cur: 1,
    events: [
      { date: '2026-11-24', at: 0, text: '首相が編成を指示', updateId: 'curated:hosei2' },
      { date: '2026-11-28', at: 1, text: '政府案を閣議決定' }
    ],
    next: { at: 2, when: '日程は未公表', what: '国会に提出' }
  });
  const bill: Matter = matter({ id: 'gian:shoene', title: '省エネ法の一部を改正する法律案', type: 'law', steps: ['検討', '閣議決定', '国会審議', '成立', '公布', '施行'], cur: 3, events: [{ date: '2026-11-20', at: 2, text: '衆議院で可決', updateId: 'gian:shoene' }], updatedAt: '2026-11-20' });
  const quiet: Matter = matter({ id: 'm:quiet', title: '動きのない案件', cur: 2, events: [{ date: '2026-10-01', at: 2, text: '国会に提出' }], updatedAt: '2026-10-01' });
  const matters = new Map([hosei, bill, quiet].map(m => [m.id, m]));
  const deps = { matterOf: (id: string) => matters.get(id) ?? null, themeName };
  const base: WatchState = {
    matters: [
      { id: 'm:hosei2', cur: 0, title: '令和8年度 第2次補正予算' },
      { id: 'gian:shoene', cur: 2, title: '' },
      { id: 'm:quiet', cur: 2, title: '' },
      { id: 'm:gone', cur: 0, title: '消えた案件' }
    ],
    // 3つめは、題に「省エネ」で東京都の待ち受け（1つめと同じ補助金に合う）。ことばを「省エネ」だけにするため、「省エネ」から作る
    conds: [readCond('東京都の省エネの補助金'), readCond('省エネの法律'), { ...readCond('省エネ'), id: 'dup', q: '省エネ設備（東京都）', area: ['東京都'] }],
    deadlines: [
      { key: 'jg:shoene', title: '', date: '2026-12-10' },
      { key: 'jg:tokyo', title: '', date: '2027-01-31' }
    ],
    follow: ['industry'],
    seen: SEEN
  };

  it('案件の新しい出来事、待ち受けに新しく合ったもの、締切が近づいたもの、段階が進んだものを、1件ずつ数える', () => {
    const sum = summarizeWatch(base, index, deps, TODAY);
    expect(sum.seenDay).toBe('2026-11-25');
    // もう起きたことを新しい順に。東京都の補助金は、2つの待ち受けに合っても1件
    expect(sum.changes.map(c => [c.kind, c.key, c.date, c.text])).toEqual([
      // 法律案の出来事（11月20日の日付）は、もとの動きを前回より後（11月30日）に見つけたので、新しい出来事。
      // 待ち受けに出てきたことと同じ1つの出来事なので、1件に数える（段階が進んだことは、出来事があるので別に数えない）
      ['cond', 'up:gian:shoene', '2026-11-30', '「省エネ法の一部を改正する法律案」が出ました'],
      ['cond', 'jg:tokyo', '2026-11-28', '「【東京都】省エネ型設備の導入支援」の受付が始まりました'],
      ['matter', 'ev:m:hosei2:1', '2026-11-28', '政府案を閣議決定'],
      // 前回（11月25日）から、締切まで14日以内に入った（12月10日の14日前は11月26日）。これから来る日なので、もう起きたことのあと
      ['deadline', 'dl:jg:shoene', '2026-12-10', '締切が近づいています（あと8日）']
    ]);
    expect(sum.changes.find(c => c.key === 'jg:tokyo')?.target).toBe('ws-' + base.conds[0]!.id);
    expect(sum.changes.find(c => c.key === 'ev:m:hosei2:1')?.target).toBe('wm-m:hosei2');
    // 見つからない案件は最後。新しい順に並ぶ
    expect(sum.matters.map(v => v.w.id)).toEqual(['m:hosei2', 'gian:shoene', 'm:quiet', 'm:gone']);
    expect(sum.matters[3]?.m).toBeNull();
  });

  it('同じ出来事が、案件の出来事でも待ち受けでもあるときは、1回だけ数える', () => {
    const w: WatchState = { ...base, matters: [{ id: 'gian:shoene', cur: 2, title: '' }], conds: [readCond('省エネの法律')], deadlines: [] };
    const fresh: Matter = { ...bill, events: [...bill.events, { date: '2026-11-30', at: 3, text: '参議院で可決、成立', updateId: 'gian:shoene' }] };
    const sum = summarizeWatch(w, index, { matterOf: id => (id === 'gian:shoene' ? fresh : null), themeName }, TODAY);
    expect(sum.changes.map(c => c.key)).toEqual(['up:gian:shoene']);
  });

  it('「確認しました」のあと（前回見た日時が、いま）は、変化は0件。これからの締切と節目を出す', () => {
    const now = '2026-12-02T03:00:00.000Z';
    const w: WatchState = { ...base, seen: now, matters: base.matters.map(m => ({ ...m, cur: matters.get(m.id)?.cur ?? m.cur })) };
    const sum = summarizeWatch(w, index, deps, TODAY);
    expect(sum.changes).toEqual([]);
    expect(sum.upcoming.map(r => [r.kind, r.date, r.text, r.of, r.note])).toEqual([
      ['deadline', '2026-12-10', '中小企業の省エネルギー設備導入支援事業（省エネ補助金）の締切', 'あと8日', undefined],
      ['deadline', '2027-01-31', '【東京都】省エネ型設備の導入支援の締切', 'あと60日', undefined],
      ['matter', null, '国会に提出', '令和8年度 第2次補正予算', '日程は未公表'],
      ['matter', null, '次は「公布」', '省エネ法の一部を改正する法律案', '日付は未記録'],
      ['matter', null, '次は「成立」', '動きのない案件', '時期は未記録']
    ]);
  });

  it('新しい出来事が無いのに段階が進んだ案件は、そのことを1件として数える', () => {
    const w: WatchState = { ...base, matters: [{ id: 'm:quiet', cur: 1, title: '' }], conds: [], deadlines: [] };
    const sum = summarizeWatch(w, index, deps, TODAY);
    expect(sum.changes.map(c => [c.kind, c.key, c.text])).toEqual([['matter', 'stage:m:quiet', '段階が「国会に提出」に進みました']]);
  });

  it('段階が進んだことの日付は、その段階に進んだ日（段階の線と同じ日）。記録に無ければ、無いと言う（きょう進んだようには言わない）', () => {
    // 前回見たのは 11月25日。執行に進んだ記録は 11月10日のもので、控えはまだ「成立」のまま（あとから段階の読み方が変わった・控えが古い）
    const budget = matter({
      id: 'm:hosei',
      title: '補正予算',
      steps: ['編成', '国会審議', '成立', '執行'],
      cur: 3,
      events: [
        { date: '2026-11-01', at: 2, text: '成立' },
        { date: '2026-11-10', at: 3, text: '執行を開始' },
        { date: '2026-11-20', at: 3, text: '第1次の配分' }
      ],
      updatedAt: '2026-11-20'
    });
    const w: WatchState = { ...base, seen: '2026-11-25T03:00:00.000Z', matters: [{ id: budget.id, cur: 2, step: '成立', title: '' }], conds: [], deadlines: [] };
    const of = (m: Matter) => summarizeWatch(w, index, { matterOf: id => (id === m.id ? m : null), themeName }, TODAY).changes;
    expect(of(budget).map(c => [c.date, c.undated, c.text])).toEqual([['2026-11-10', undefined, '段階が「執行」に進みました']]);
    expect(matterStage(budget, new Map())?.reachedOn[3]?.date).toBe('2026-11-10');
    const silent = { ...budget, events: budget.events.slice(0, 1) };
    expect(of(silent).map(c => [c.undated, c.text])).toEqual([[true, '段階が「執行」に進みました']]);
  });

  it('出来事の新しさは、もとの動きを見つけた日時で見る（前回見た日より前の日付でも、前回より後に集まったものは新しい）', () => {
    // 前回見たのは 11月24日 12時（日本時間）。11月24日の出来事は、同じ日の18時に集まった
    const seen = '2026-11-24T03:00:00.000Z';
    const ups = [
      update({ id: 'curated:fy27', title: '令和9年度予算、「編成の基本方針」の原案を提示', firstSeen: '2026-11-24T09:00:00.000Z' }),
      update({ id: 'mof:kengi', title: '令和9年度予算の編成等に関する建議', firstSeen: '2026-11-24T22:06:00.000Z' }),
      update({ id: 'mof:old', title: '前からある発表', firstSeen: '2026-11-20T00:00:00.000Z' })
    ];
    const ix = buildWatchIndex({ updates: ups, updatesAt: '', jgrants: [], jgrantsAt: '', programs: [] });
    expect(isFreshEvent({ date: '2026-11-24', updateId: 'curated:fy27' }, ix, seen)).toBe(true);
    expect(isFreshEvent({ date: '2026-11-20', updateId: 'mof:kengi' }, ix, seen)).toBe(true);
    // 前回より前に見つけていたものは、日付が後でも新しくない
    expect(isFreshEvent({ date: '2026-11-26', updateId: 'mof:old' }, ix, seen)).toBe(false);
    // もとの動きが分からないものは、日付で見る
    expect(isFreshEvent({ date: '2026-11-25' }, ix, seen)).toBe(true);
    expect(isFreshEvent({ date: '2026-11-24' }, ix, seen)).toBe(false);
    const budget = matter({
      id: 'm:r9-budget',
      title: '令和9年度予算',
      cur: 1,
      events: [
        { date: '2026-11-20', at: 1, text: '建議', updateId: 'mof:kengi' },
        { date: '2026-11-24', at: 1, text: '基本方針の原案', updateId: 'curated:fy27' }
      ]
    });
    const w: WatchState = { ...emptyWatch(new Date(seen)), matters: [{ id: budget.id, cur: 1, title: '' }] };
    const sum = summarizeWatch(w, ix, { matterOf: id => (id === budget.id ? budget : null), themeName }, TODAY);
    expect(sum.changes.map(c => c.text)).toEqual(['基本方針の原案', '建議']);
  });

  it('段階が進んだことは、段階の名前で言う（「公募中」は「公募」。きょうの状態は言わない）', () => {
    const call: Matter = matter({ id: 'm:call', title: '補助金の案件', steps: ['予告', '公募中', '審査', '採択'], cur: 1, events: [{ date: '2026-10-01', at: 0, text: '予告' }], updatedAt: '2026-10-01' });
    const w: WatchState = { ...base, matters: [{ id: 'm:call', cur: 0, title: '' }], conds: [], deadlines: [] };
    const sum = summarizeWatch(w, index, { matterOf: id => (id === call.id ? call : null), themeName }, TODAY);
    expect(sum.changes.map(c => c.text)).toEqual(['段階が「公募」に進みました']);
    const next = summarizeWatch({ ...w, seen: '2026-12-02T03:00:00.000Z', matters: [{ id: 'm:call', cur: 0, title: '' }] }, index, { matterOf: id => (id === call.id ? { ...call, cur: 0 } : null), themeName }, TODAY);
    expect(next.upcoming.map(r => r.text)).toEqual(['次は「公募」']);
  });

  it('人が書いた動きの「いつから」が先の日を言うときは、時期のことばに、その文を', () => {
    const law: Matter = matter({ id: 'gian:kaku-222-1', title: '負担の軽減のための法律', type: 'tax', origin: 'bill', steps: ['国会審議', '成立', '施行'], cur: 1, events: [{ date: '2026-11-14', at: 1, text: '参議院で可決し、成立' }], updateIds: ['curated:law'], updatedAt: '2026-11-14' });
    const hand = update({ id: 'curated:law', date: '2026-11-14', enriched: 'curated', sourceId: 'curated', title: '税率を下げる法律が成立', qa: { what: '下がります。', who: 'すべての人です。', when: '引き下げは、2027年4月1日からです。' } });
    const w: WatchState = { ...base, matters: [{ id: law.id, cur: 1, title: '' }], conds: [], deadlines: [] };
    const of = (upById: ReadonlyMap<string, UpdateItem>) => summarizeWatch(w, { ...index, upById }, { matterOf: id => (id === law.id ? law : null), themeName }, TODAY).upcoming.map(r => [r.text, r.of, r.note]);
    expect(of(new Map([[hand.id, hand]]))).toEqual([['次は「施行」', '負担の軽減のための法律', '引き下げは、2027年4月1日からです']]);
    expect(of(new Map())).toEqual([['次は「施行」', '負担の軽減のための法律', '時期は未記録']]);
  });

  it('審議が止まった案件（否決して「本院議了」）は、これからの予定に「次は…」を出さない', () => {
    const rejected: Matter = matter({ id: 'gian:shu-222-1', title: '消費税の法律案', type: 'tax', origin: 'bill', steps: ['国会審議', '成立', '施行'], cur: 0, stop: '本院議了', events: [{ date: '2026-10-09', at: 0, text: '提出' }, { date: '2026-11-06', at: 0, text: '衆議院で否決' }], updatedAt: '2026-11-06' });
    const w: WatchState = { ...base, matters: [{ id: rejected.id, cur: 0, title: '' }], conds: [], deadlines: [] };
    const sum = summarizeWatch(w, index, { matterOf: id => (id === rejected.id ? rejected : null), themeName }, TODAY);
    expect(sum.upcoming).toEqual([]);
    // 印の無い前のファイル（いちばん新しい出来事の「否決」で読む）でも、次の節目のある案件でも、出さない
    const old: Matter = { ...rejected, next: { at: 1, when: '未定', s: '未定', what: '参議院で審議' } };
    delete old.stop;
    expect(summarizeWatch(w, index, { matterOf: id => (id === old.id ? old : null), themeName }, TODAY).upcoming).toEqual([]);
    // 動いている案件には「次は…」を出す（くらべるため）
    const moving: Matter = { ...rejected, events: rejected.events.slice(0, 1) };
    delete moving.stop;
    expect(summarizeWatch(w, index, { matterOf: id => (id === moving.id ? moving : null), themeName }, TODAY).upcoming.map(r => r.text)).toEqual(['次は「成立」']);
  });

  describe('AIが書いた題（動きの enriched が ai）は、行と答えに札を付けられるように ai の印を持つ', () => {
    const AI = 'pc:ai';
    const ups = [
      update({ id: AI, type: 'system', theme: 'social', title: 'AIの題：省令の改正案への意見募集', enriched: 'ai', firstSeen: '2026-11-30T00:00:00.000Z', deadline: '2026-12-11' }),
      update({ id: 'pc:human', type: 'system', theme: 'social', title: '人の題：省令の改正案への意見募集', firstSeen: '2026-11-30T00:00:00.000Z', deadline: '2026-12-12' }),
      // Jグランツの補助金と同じものとしてまとめる、AIが書いた動き（題は補助金の名前、知らせる題は動きの題）
      update({ id: 'up:jg-ai', type: 'grant', theme: 'industry', title: 'AIの題：省エネ補助金の公募', enriched: 'ai', firstSeen: '2026-11-30T00:00:00.000Z', links: [{ name: 'Jグランツ', url: 'https://www.jgrants-portal.go.jp/subsidy/shoene' }] })
    ];
    const ix = buildWatchIndex({ updates: ups, updatesAt: '', jgrants: grants, jgrantsAt: '', programs: [] });
    // 案件の題は、同じIDの動き（AIが書いた）から写したもの。出来事の文は、もとになった動きの題
    const aiMatter: Matter = matter({ id: AI, title: 'AIの題：省令の改正案への意見募集', type: 'system', steps: ['検討', '意見募集', '決定', '開始'], cur: 1, events: [{ date: '2026-11-30', at: 1, text: 'AIの題：省令の改正案への意見募集', updateId: AI }], updateIds: [AI], next: { at: 2, when: '未定', what: '省令の決定' }, updatedAt: '2026-11-30' });
    const humanMatter: Matter = matter({ id: 'm:human', title: '人が定義した案件', cur: 1, events: [{ date: '2026-11-30', at: 1, text: 'AIの題：省令の改正案への意見募集', updateId: AI }], updatedAt: '2026-11-30' });
    const ms = new Map([aiMatter, humanMatter].map(m => [m.id, m]));
    const dps = { matterOf: (id: string) => ms.get(id) ?? null, themeName };

    it('索引：動きの候補と、AIが書いた動きのID。Jグランツの補助金にまとめたものは、補助金の題（札なし）と、知らせる題（札あり）', () => {
      expect(ix.byKey.get('up:' + AI)?.ai).toBe(true);
      expect(ix.byKey.get('up:pc:human')?.ai).toBe(false);
      expect([...ix.aiTitles]).toEqual([AI, 'up:jg-ai']);
      const jg = ix.byKey.get('jg:shoene');
      expect([jg?.title, jg?.ai, jg?.news]).toEqual([grants[0]!.title, false, { key: 'up:up:jg-ai', title: 'AIの題：省エネ補助金の公募', firstSeen: '2026-11-30T00:00:00.000Z', ai: true }]);
    });

    it('締切の札：データの題がAIの題なら ai。ウォッチの控えの題だけのもの（データに無い）は付けない', () => {
      const w: WatchState = { ...emptyWatch(new Date(SEEN)), deadlines: [{ key: 'up:' + AI, title: '', date: '2026-12-11' }, { key: 'up:pc:human', title: '', date: '2026-12-12' }, { key: 'up:gone', title: 'AIの題：消えた動き', date: '2026-12-20' }] };
      expect(deadlineTiles(w, ix, TODAY).map(d => [d.key, d.ai])).toEqual([['up:' + AI, true], ['up:pc:human', false], ['up:gone', false]]);
    });

    it('変化とこれから：待ち受けの「…が出ました」、案件の出来事、締切が近づいたこと、次の節目に、題がAIのものなら ai（どの行のどの題か）', () => {
      // ai は、AIが書いた題：first は1行目（text）、second は2行目（of）の中の、その題そのもの（札はそのすぐあと）
      const flag = (rows: readonly { text: string; of: string; ai?: { first?: string; second?: string } }[]) => rows.map(r => [r.text, r.of, r.ai ?? null]);
      const T = 'AIの題：省令の改正案への意見募集';
      const empty = emptyWatch(new Date(SEEN));
      // 待ち受け：動きの題、Jグランツの補助金にまとめた動きの題（知らせる題）
      const conds = summarizeWatch({ ...empty, conds: [readCond('省令の改正'), readCond('省エネの補助金')] }, ix, dps, TODAY);
      expect(flag(conds.changes)).toEqual([
        // 札は「」の中の題のすぐあと（「が出ました」の横ではない）
        ['「AIの題：省令の改正案への意見募集」が出ました', '待ち受け「省令の改正」', { first: T }],
        ['「人の題：省令の改正案への意見募集」が出ました', '待ち受け「省令の改正」', null],
        ['「AIの題：省エネ補助金の公募」が出ました', '待ち受け「省エネの補助金」', { first: 'AIの題：省エネ補助金の公募' }]
      ]);
      // 案件：題がAIの案件の出来事と、人が定義した案件にひも付いた、AIが書いた動きの出来事
      const other: Matter = { ...humanMatter, events: [{ date: '2026-11-30', at: 1, text: 'AIの題：省エネ補助金の公募', updateId: 'up:jg-ai' }] };
      const mdeps = { matterOf: (id: string) => (id === AI ? aiMatter : id === other.id ? other : null), themeName };
      const evs = summarizeWatch({ ...empty, matters: [{ id: AI, cur: 1, title: '' }, { id: other.id, cur: 1, title: '' }] }, ix, mdeps, TODAY);
      expect(flag(evs.changes)).toEqual([
        // 出来事の文（AIが書いた動きの題）と、案件の名前（AIが書いた動きから写したもの）の両方
        [T, T, { first: T, second: T }],
        // 人が定義した案件：出来事の文だけがAIの題。案件の名前（2行目）の横には付けない
        ['AIの題：省エネ補助金の公募', '人が定義した案件', { first: 'AIの題：省エネ補助金の公募' }]
      ]);
      // 締切：題がAIのもの
      const dl = summarizeWatch({ ...empty, deadlines: [{ key: 'up:' + AI, title: '', date: '2026-12-11' }, { key: 'up:pc:human', title: '', date: '2026-12-12' }] }, ix, dps, TODAY);
      expect(flag(dl.changes)).toEqual([
        // 近い順。1行目はサイトの文。札は2行目の題のあと
        ['締切が近づいています（あと9日）', T, { second: T }],
        ['締切が近づいています（あと10日）', '人の題：省令の改正案への意見募集', null]
      ]);
      // これから：締切の行と、案件の次の節目
      const now = '2026-12-02T03:00:00.000Z';
      const up = summarizeWatch({ ...empty, seen: now, matters: [{ id: AI, cur: 1, title: '' }, { id: 'm:human', cur: 1, title: '' }], deadlines: [{ key: 'up:' + AI, title: '', date: '2026-12-11' }] }, ix, dps, TODAY);
      expect(up.changes).toEqual([]);
      expect(up.upcoming.map(r => [...flag([r])[0]!, r.note ?? null])).toEqual([
        // 札は題のすぐあと（「の締切」の横ではない）
        ['AIの題：省令の改正案への意見募集の締切', 'あと9日', { first: T }, null],
        // 1行目（次の節目）は人が書いた文。札は、2行目の案件の名前のすぐあと（時期のことば「未定」の横ではない）
        ['省令の決定', T, { second: T }, '未定'],
        ['次は「国会に提出」', '人が定義した案件', null, '時期は未記録']
      ]);
    });
  });

  it('日の分からない出来事（YYYY-MM）は、月で比べる', () => {
    expect(isAfterDay('2026-12', '2026-11-25')).toBe(true);
    expect(isAfterDay('2026-11', '2026-11-25')).toBe(false);
    expect(isAfterDay('2026-11-25', '2026-11-25')).toBe(false);
    expect(isAfterDay('2026-11-26', '2026-11-25')).toBe(true);
  });

  it('Jグランツから集めた動きのキーは、その補助金と同じ', () => {
    expect(updateKey('jgrants:abc')).toBe('jg:abc');
    expect(updateKey('mof:1')).toBe('up:mof:1');
  });
});

describe('段階の控えは、段階の名前でくらべる（議員が提出した法案の段階の並びが変わったあとも）', () => {
  // 議員が提出した法案（衆法・参法）の段階の並びは、前は種類ごとの並び（収集システムの STAGES）で、いまは提出から始まる並び（MEMBER_STAGES）。
  // この変更より前に保存した控えは、番号だけ（前の並びの番号）
  const LAW_BEFORE = ['検討', '閣議決定', '国会審議', '成立', '公布', '施行'];
  /** 衆法。提出と衆議院の可決は、前回見た日（11月25日）より前。議決の日の無いまま、一覧の審議状況が「成立」になった（成立に置いた出来事は無い） */
  const shu = (over: Partial<Matter> = {}): Matter =>
    matter({
      id: 'gian:shu-222-6',
      title: '議員が提出した法律案',
      type: 'law',
      origin: 'bill',
      steps: ['国会審議', '成立', '公布', '施行'],
      cur: 1,
      events: [
        { date: '2026-10-09', at: 0, text: '提出' },
        { date: '2026-11-06', at: 0, text: '衆議院で可決' }
      ],
      updatedAt: '2026-11-06',
      ...over
    });
  /** 参法の税の法律案。いまの並びは「国会審議・成立・施行」（前の並びでは、国会審議は3、成立は4） */
  const san = (over: Partial<Matter> = {}): Matter =>
    matter({ id: 'gian:san-222-2', title: '議員が提出した税の法律案', type: 'tax', origin: 'bill', steps: ['国会審議', '成立', '施行'], cur: 1, events: [{ date: '2026-10-30', at: 0, text: '提出' }], updatedAt: '2026-10-30', ...over });
  /** 番号だけの、前に保存した控え */
  const old = (id: string, cur: number): WatchedMatter => ({ id, cur, title: '' });
  /** 控え1つと案件1つの、前回見たとき（11月25日）からの変化 */
  const changesOf = (wm: WatchedMatter, m: Matter) =>
    summarizeWatch({ ...emptyWatch(new Date(SEEN)), matters: [wm] }, index, { matterOf: id => (id === m.id ? m : null), themeName }, TODAY).changes.map(c => [c.kind, c.key, c.text]);
  const advanced = (m: Matter, step: string) => [['matter', 'stage:' + m.id, `段階が「${step}」に進みました`]];

  it('国会審議のころに足した前の控え（番号2）は、議決の日の無いまま成立になったら、段階が「成立」に進んだと言う', () => {
    // 前は番号のままくらべた（1 > 2 にならない）ので言わず、新しい出来事も無いので、変化が1つも出なかった
    expect(watchedAt(old('gian:shu-222-6', 2), shu())).toBe(0);
    expect(changesOf(old('gian:shu-222-6', 2), shu())).toEqual(advanced(shu(), '成立'));
  });

  it('前の控えの番号は、前の並びの段階の名前で、いまの並びの番号に読みかえる（成立のままなら言わない。公布に進めば言う）。税の並びも同じ', () => {
    // 成立のころの控え（前の並びの3）：いまも成立（1）
    expect(watchedAt(old('gian:shu-222-6', 3), shu())).toBe(1);
    expect(changesOf(old('gian:shu-222-6', 3), shu())).toEqual([]);
    // 公布（いまの並びの2）に進んだ：国会審議のころ（2）からも、成立のころ（3）からも言う（前は 2 > 2、2 > 3 にならず、言わなかった）
    for (const cur of [2, 3]) expect(changesOf(old('gian:shu-222-6', cur), shu({ cur: 2 })), String(cur)).toEqual(advanced(shu(), '公布'));
    // 公布のころの控え（前の並びの4）：いまも公布（2）
    expect(changesOf(old('gian:shu-222-6', 4), shu({ cur: 2 }))).toEqual([]);
    // 税：前の並びの国会審議（3）から、いまの並びの成立（1）に進んだ。成立のころの控え（4）は、いまも成立
    expect(watchedAt(old('gian:san-222-2', 3), san())).toBe(0);
    expect(changesOf(old('gian:san-222-2', 3), san())).toEqual(advanced(san(), '成立'));
    expect(watchedAt(old('gian:san-222-2', 4), san())).toBe(1);
    expect(changesOf(old('gian:san-222-2', 4), san())).toEqual([]);
    // 前の並びの外の番号は、分からない（-1）。何も言わない
    expect(watchedAt(old('gian:shu-222-6', 6), shu({ cur: 3 }))).toBe(-1);
    expect(changesOf(old('gian:shu-222-6', 6), shu({ cur: 3 }))).toEqual([]);
    // 前の並びでは、議員の法案を国会審議より前に置かなかったので、それより小さい番号（法律の0・1、税の0〜2）は、いまの並びで書いた控えが
    // 段階の名前を落として保存し直されたもの（入れかえの前から開いていたタブの前の版が、名前を持たない形で保存し直す）。いまの並びで読む
    // （前の並びで読むと、検討・閣議決定は、いまの並びに無いので -1 になり、成立に進んでも言わない）
    expect(watchedAt(old('gian:shu-222-6', 0), shu())).toBe(0);
    expect(changesOf(old('gian:shu-222-6', 0), shu())).toEqual(advanced(shu(), '成立'));
    expect(watchedAt(old('gian:shu-222-6', 1), shu())).toBe(1);
    expect(changesOf(old('gian:shu-222-6', 1), shu())).toEqual([]);
    for (const cur of [0, 1, 2]) expect(watchedAt(old('gian:san-222-2', cur), san({ cur: 2 })), String(cur)).toBe(cur);
    expect(changesOf(old('gian:san-222-2', 0), san())).toEqual(advanced(san(), '成立'));
  });

  it('名前の無い控えの法律の番号2：控えの題が法律の名前（成立したあと）なら、いまの並びの公布。「…案」と、題の無い控えなら、前の並びの国会審議', () => {
    const law = shu({ cur: 2, title: '議員が提出した法律' });
    const saved = (title: string): WatchedMatter => ({ ...old(law.id, 2), title });
    // 公布のころの控えが、段階の名前を落として保存し直された（入れかえの前から開いていたタブ）。いまも公布なので、何も言わない
    for (const t of ['議員が提出した法律', '特定の契約の履行の確保に関する特別措置法']) {
      expect(watchedAt(saved(t), law), t).toBe(2);
      expect(changesOf(saved(t), law), t).toEqual([]);
    }
    for (const t of ['議員が提出した法律案', '']) {
      expect(watchedAt(saved(t), law), t).toBe(0);
      expect(changesOf(saved(t), law), t).toEqual(advanced(law, '公布'));
    }
    // 税の番号3（前の並びの国会審議）は、いまの並びには無い番号なので、題によらず、前の並び
    expect(watchedAt({ ...old('gian:san-222-2', 3), title: '議員が提出した税の法律' }, san())).toBe(0);
    // 番号3（前の並びの成立）も、題によらず、前の並び（いまの並びの施行の控えはできない）
    expect(watchedAt({ ...old(law.id, 3), title: '議員が提出した法律' }, law)).toBe(1);
  });

  it('いまの控えは段階の名前を持ち、名前でくらべる。いまの並びに無い名前なら、何も言わない', () => {
    // 足したとき（・「確認しました」のとき）の控え：番号と段階の名前
    const added = watchedMatter('gian:shu-222-6', shu({ cur: 0 }), index, SEEN);
    expect(added).toMatchObject({ id: 'gian:shu-222-6', cur: 0, step: '国会審議', title: '議員が提出した法律案', shown: { at: SEEN } });
    expect(changesOf(added, shu())).toEqual(advanced(shu(), '成立'));
    expect(changesOf(watchedMatter('gian:shu-222-6', shu(), index, SEEN), shu())).toEqual([]);
    // 名前は番号より先：番号が、いまの並びの別の段階（2は公布）を指していても、名前の段階の番号でくらべる
    expect(watchedAt({ cur: 2, step: '国会審議' }, shu())).toBe(0);
    // いまの並びに無い名前（並びが変わって無くなった段階）は、分からない
    const gone: WatchedMatter = { id: 'gian:shu-222-6', cur: 0, step: '委員会審査', title: '' };
    expect(watchedAt(gone, shu({ cur: 3 }))).toBe(-1);
    expect(changesOf(gone, shu({ cur: 3 }))).toEqual([]);
    // 段階の控えが分からない（-1）控えは、名前があっても分からない
    expect(watchedAt({ cur: -1, step: '国会審議' }, shu())).toBe(-1);
  });

  it('段階の並びの変わっていない案件の、名前の無い前の控えは、前と同じに番号でくらべる（内閣が提出した法案、前の並びのままのデータの衆法）', () => {
    const kaku = shu({
      id: 'gian:kaku-222-1',
      title: '内閣が提出した法律案',
      steps: LAW_BEFORE,
      cur: 3,
      events: [
        { date: '2026-10-09', at: 2, text: '提出' },
        { date: '2026-11-06', at: 2, text: '衆議院で可決' }
      ]
    });
    expect(watchedAt(old(kaku.id, 2), kaku)).toBe(2);
    expect(changesOf(old(kaku.id, 2), kaku)).toEqual(advanced(kaku, '成立'));
    expect(changesOf(old(kaku.id, 3), kaku)).toEqual([]);
    // 並びの外の番号は、分からない（前も、進んだとは言わなかった）
    expect(watchedAt(old(kaku.id, 6), kaku)).toBe(-1);
    // 衆法でも、データがまだ前の並びのまま（前の並びの3が成立）なら、番号のまま
    const before = shu({ steps: LAW_BEFORE, cur: 3, events: kaku.events });
    expect(watchedAt(old(before.id, 2), before)).toBe(2);
    expect(changesOf(old(before.id, 2), before)).toEqual(advanced(before, '成立'));
    expect(changesOf(old(before.id, 3), before)).toEqual([]);
  });

  it('段階の名前の控えの読み直し：空でない60文字までの文字列だけを、そのまま残す。書いた控えは、保存して読み直しても同じ。案件のIDをそろえ直したら、名前も持たせない', () => {
    const now = new Date('2026-12-02T03:00:00.000Z');
    const w = cleanWatch(
      {
        matters: [
          { id: 'm:a', cur: 0, step: '国会審議', title: 'A' },
          { id: 'm:b', cur: 1, step: 3, title: 'B' },
          { id: 'm:c', cur: 1, step: '', title: 'C' },
          { id: 'm:d', cur: 1, step: 'あ'.repeat(61), title: 'D' },
          { id: 'm:e', cur: 1, step: 'あ'.repeat(60), title: 'E' },
          { id: 'm:f', cur: 1, title: 'F' }
        ]
      },
      now
    );
    expect(w.matters).toEqual([
      { id: 'm:a', cur: 0, step: '国会審議', title: 'A' },
      { id: 'm:b', cur: 1, title: 'B' },
      { id: 'm:c', cur: 1, title: 'C' },
      { id: 'm:d', cur: 1, title: 'D' },
      { id: 'm:e', cur: 1, step: 'あ'.repeat(60), title: 'E' },
      { id: 'm:f', cur: 1, title: 'F' }
    ]);
    // 書いた控え（watchedMatter）は、保存して読み直しても同じ（ファイルに保存した控えも、読み直しで変わらない：lib/backup.ts の checkWatch）
    const saved: WatchState = { ...emptyWatch(now), matters: [watchedMatter('gian:shu-222-6', shu(), index, SEEN)] };
    expect(saved.matters).toMatchObject([{ id: 'gian:shu-222-6', cur: 1, step: '成立', title: '議員が提出した法律案' }]);
    expect(cleanWatch(JSON.parse(JSON.stringify(saved)), now)).toEqual(saved);
    // 読み直しで残らない長い名前は書かない。段階の無い案件（発表1件）にも、名前は無い
    const none = { at: SEEN, keys: [] };
    expect(watchedMatter('m:long', { id: 'm:long', cur: 0, title: 'L', steps: ['あ'.repeat(61)], events: [] }, index, SEEN)).toEqual({ id: 'm:long', cur: 0, title: 'L', shown: none });
    expect(watchedMatter('mof:1', { id: 'mof:1', cur: 0, title: '発表', steps: [], events: [] }, index, SEEN)).toEqual({ id: 'mof:1', cur: 0, title: '発表', shown: none });
    // 案件のIDをそろえ直したら、段階の控えは分からない（番号は -1、名前は持たない）。見せた出来事も、別の案件のものなので、日時だけ残す。
    // そろえ直さない控えは、そのまま
    expect(resolveMatterIds(saved, () => 'm:other').matters).toEqual([{ id: 'm:other', cur: -1, title: '議員が提出した法律案', shown: { at: SEEN } }]);
    expect(resolveMatterIds(saved, id => id)).toBe(saved);
  });
});

describe('同じ補助金を1つに数える', () => {
  // 1つの補助金を、Jグランツ・人が書いた動き・人が整えた制度の3つが指している
  const JG = 'https://www.jgrants-portal.go.jp/subsidy/a0WfQ000003dVevUAE';
  const g = jgrant({ id: 'a0WfQ000003dVevUAE', title: 'GX地域共創補助金2026', start: '2026-11-09', end: '2026-12-14' });
  const u = update({ id: 'curated:gx', type: 'grant', theme: 'industry', title: 'GX地域共創補助金2026、2次公募を受付中', firstSeen: '2026-11-24T09:00:00.000Z', deadline: '2026-12-14', links: [{ name: 'Jグランツ', url: JG }] });
  const p = program({ id: 'gx-p', name: 'GX地域共創補助金2026（2次公募）', kind: '補助金', aud: ['biz'], theme: 'industry', deadline: '2026-12-14', link: { name: 'Jグランツ', url: JG } });
  const ix = buildWatchIndex({ updates: [u], updatesAt: '', jgrants: [g], jgrantsAt: '', programs: [p] });
  const key = 'jg:a0WfQ000003dVevUAE';

  it('Jグランツのページを指す動きと制度は、その補助金と同じキーになり、合うものの数は1件', () => {
    expect(canonicalKey(ix, 'up:curated:gx')).toBe(key);
    expect(canonicalKey(ix, 'prog:gx-p')).toBe(key);
    expect(ix.candidates.map(c => c.key)).toEqual([key]);
    expect(hitsOf(readCond('GXの補助金'), ix, TODAY, themeName).map(h => h.c.key)).toEqual([key]);
    expect(exampleConditions(ix, TODAY, themeName).find(x => x.phrase === 'GXの補助金')?.hits).toBe(1);
  });

  it('Jグランツに無い補助金でも、動きと制度が同じページを指していれば1つにする', () => {
    const only = buildWatchIndex({ updates: [u], updatesAt: '', jgrants: [], jgrantsAt: '', programs: [p] });
    expect(only.candidates.map(c => c.key)).toEqual([key]);
    expect(canonicalKey(only, 'up:curated:gx')).toBe(key);
    expect(hitsOf(readCond('GXの補助金'), only, TODAY, themeName)).toHaveLength(1);
  });

  it('締切は、どの入口からウォッチしても1枚。始まったことと、締切が近づいたことが、それぞれ1件', () => {
    const w: WatchState = {
      ...emptyWatch(new Date('2026-11-01T00:00:00.000Z')),
      conds: [readCond('GXの補助金')],
      deadlines: [
        { key, title: '', date: '2026-12-14' },
        { key: 'up:curated:gx', title: '', date: '2026-12-14' },
        { key: 'prog:gx-p', title: '', date: '2026-12-14' }
      ]
    };
    const sum = summarizeWatch(w, ix, { matterOf: () => null, themeName }, TODAY);
    expect(sum.deadlines.map(d => d.key)).toEqual([key]);
    // 受付開始（11月9日）は前回（11月1日）より後。2次公募の知らせは同じことなので、合わせて1件。締切が近づいたことは、別のこと（3つの入口で1件）
    expect(sum.changes.map(c => [c.kind, c.key, c.text])).toEqual([
      ['cond', key, '「GX地域共創補助金2026」の受付が始まりました'],
      ['deadline', 'dl:' + key, '締切が近づいています（あと12日）']
    ]);
  });

  it('受付が前から始まっていた補助金でも、同じ補助金の新しい知らせを前回より後に見つけたら、1件として知らせる', () => {
    const w: WatchState = { ...emptyWatch(new Date('2026-11-15T00:00:00.000Z')), conds: [readCond('GXの補助金')] };
    const sum = summarizeWatch(w, ix, { matterOf: () => null, themeName }, TODAY);
    expect(sum.changes.map(c => [c.key, c.date, c.text])).toEqual([[key, '2026-11-24', '「GX地域共創補助金2026、2次公募を受付中」が出ました']]);
    expect(sum.conds[0]?.fresh.has(key)).toBe(true);
  });

  it('案件の出来事のもとの動きが、待ち受けに合った補助金と同じなら、1回だけ数える', () => {
    const m = matter({ id: 'm:gx', title: 'GX地域共創補助金', events: [{ date: '2026-11-24', at: 0, text: '2次公募', updateId: 'curated:gx' }] });
    const w: WatchState = { ...emptyWatch(new Date('2026-11-15T00:00:00.000Z')), conds: [readCond('GXの補助金')], matters: [{ id: m.id, cur: 0, title: '' }] };
    const sum = summarizeWatch(w, ix, { matterOf: id => (id === m.id ? m : null), themeName }, TODAY);
    expect(sum.changes.map(c => c.key)).toEqual([key]);
  });

  it('まとめた補助金は、制度に書かれた分野と対象で、待ち受けに合う・合わないが決まる', () => {
    const industry: Condition = { id: 'th-industry', q: '産業・エネルギーの補助金', kind: ['補助金・助成金'], words: [], aud: [], theme: ['industry'], area: [] };
    const hits = hitsOf(industry, ix, TODAY, themeName);
    expect(hits.map(h => h.c.key)).toEqual([key]);
    expect(hits[0]?.why).toBe('分野が「産業・エネルギー」');
    const biz: Condition = { id: 'biz', q: '事業者のGXの補助金', kind: ['補助金・助成金'], words: ['GX'], aud: ['事業者'], theme: [], area: [] };
    expect(hitsOf(biz, ix, TODAY, themeName).map(h => h.c.key)).toEqual([key]);
    // 制度の対象は事業者だけなので、NPO向けの待ち受けには合わない
    const npo: Condition = { ...biz, id: 'npo', q: 'NPOのGXの補助金', aud: ['NPO・団体'] };
    expect(hitsOf(npo, ix, TODAY, themeName)).toEqual([]);
  });

  it('Jグランツだけの補助金と、制度の無い動きだけの補助金では、分野を動きから埋める', () => {
    const viaUpdate = buildWatchIndex({ updates: [u], updatesAt: '', jgrants: [g], jgrantsAt: '', programs: [] });
    expect(viaUpdate.byKey.get(key)).toMatchObject({ src: 'jgrant', theme: 'industry', aud: null });
    const bare = buildWatchIndex({ updates: [], updatesAt: '', jgrants: [g], jgrantsAt: '', programs: [] });
    expect(bare.byKey.get(key)).toMatchObject({ theme: null, aud: null });
  });
});

describe('制度の公式ページが事務局のページで、Jグランツのページは「もとにしたページ」にだけあるとき', () => {
  // 小規模事業者持続化補助金＜創業型＞：公式のページは事務局、Jグランツのページはもとにしたページの1つ
  const ID = 'a0WfQ000003kEuHUAU';
  const key = 'jg:' + ID;
  const g = jgrant({ id: ID, title: '小規模事業者持続化補助金＜創業型＞ 第4回受付締切', start: '2026-11-05', end: '2026-12-15', employees: '20名以下', maxAmount: 2000000 });
  const p = program({
    id: 'jizoku-p',
    name: '小規模事業者持続化補助金（創業型）第4回',
    kind: '補助金',
    aud: ['biz', 'npo'],
    who: '創業した小規模事業者',
    theme: 'industry',
    deadline: '2026-12-15',
    link: { name: '小規模事業者持続化補助金＜創業型＞（補助金事務局）', url: 'https://r6.jizokukahojokin.info/sogyo/' },
    sources: [
      { name: '公募要領', url: 'https://r6.jizokukahojokin.info/sogyo/doc/r6_koubover9_sogyo4.pdf' },
      { name: 'Jグランツ：小規模事業者持続化補助金＜創業型＞第4回受付締切', url: `https://www.jgrants-portal.go.jp/subsidy/${ID}` },
      // キーワードでさがすAPIは、補助金を1つに決めないので使わない
      { name: 'Jグランツの検索', url: 'https://api.jgrants-portal.go.jp/exp/v1/public/subsidies?keyword=%E6%8C%81%E7%B6%9A%E5%8C%96&acceptance=1' }
    ]
  });
  const ix = buildWatchIndex({ updates: [], updatesAt: '', jgrants: [g], jgrantsAt: '', programs: [p] });

  it('制度はJグランツの補助金と同じキーになり、合うものは1件', () => {
    expect(canonicalKey(ix, 'prog:jizoku-p')).toBe(key);
    expect(ix.candidates.map(c => c.key)).toEqual([key]);
    expect(hitsOf(readCond('創業の補助金'), ix, TODAY, themeName).map(h => h.c.key)).toEqual([key]);
    // 分野と対象は制度から（対象の言い方も制度から。Jグランツの従業員数は使わない）
    expect(ix.byKey.get(key)).toMatchObject({ src: 'jgrant', theme: 'industry', aud: ['biz', 'npo'], who: '創業した小規模事業者', end: '2026-12-15' });
  });

  it('どちらの入口から締切をウォッチしても1枚。前回からの変化は、受付が始まったことと、締切が近づいたことが1件ずつ', () => {
    const w: WatchState = {
      ...emptyWatch(new Date('2026-11-02T00:00:00.000Z')),
      conds: [readCond('創業の補助金')],
      deadlines: [
        { key, title: '', date: '2026-12-15' },
        { key: 'prog:jizoku-p', title: '', date: '2026-12-15' }
      ]
    };
    const sum = summarizeWatch(w, ix, { matterOf: () => null, themeName }, TODAY);
    expect(sum.deadlines.map(d => d.key)).toEqual([key]);
    expect(sum.changes.map(c => c.key)).toEqual([key, 'dl:' + key]);
  });

  it('もとにしたページにJグランツの補助金がいくつもあれば、データにあるものが1つのときだけ同じものにする', () => {
    const other = { name: 'Jグランツ（前の回）', url: 'https://api.jgrants-portal.go.jp/exp/v1/public/subsidies/id/a0WfQ000003OLDxUAE' };
    const two = program({ ...p, sources: [...(p.sources ?? []), other] });
    const one = buildWatchIndex({ updates: [], updatesAt: '', jgrants: [g], jgrantsAt: '', programs: [two] });
    expect(canonicalKey(one, 'prog:jizoku-p')).toBe(key);
    const none = buildWatchIndex({ updates: [], updatesAt: '', jgrants: [], jgrantsAt: '', programs: [two] });
    expect(canonicalKey(none, 'prog:jizoku-p')).toBe('prog:jizoku-p');
    // 1つだけなら、Jグランツのデータに無くても同じ補助金のキーにする（あとで同じページを指す動きと1つにするため）
    const solo = buildWatchIndex({ updates: [], updatesAt: '', jgrants: [], jgrantsAt: '', programs: [p] });
    expect(canonicalKey(solo, 'prog:jizoku-p')).toBe(key);
  });
});

describe('ホームの行', () => {
  it('種類の名前をくり返さない', () => {
    expect(changeMeta('cond', '待ち受け「GXの補助金」')).toBe('待ち受け「GXの補助金」');
    expect(changeMeta('deadline', 'GX地域共創補助金2026')).toBe('締切 ・ GX地域共創補助金2026');
  });
});

describe('保存されていた値の確認', () => {
  it('動きのIDでウォッチしていたものは、いまその動きを含む案件のIDにそろえる', () => {
    const w: WatchState = {
      ...emptyWatch(new Date('2026-12-01T00:00:00.000Z')),
      matters: [
        { id: 'curated:fy27', cur: 0, title: '基本方針の原案' },
        { id: 'm:r9-budget', cur: 1, title: '令和9年度予算' },
        { id: 'mof:1', cur: 0, title: '発表' }
      ]
    };
    const of = (id: string): string => (id === 'curated:fy27' ? 'm:r9-budget' : id);
    expect(resolveMatterIds(w, of).matters).toEqual([
      { id: 'm:r9-budget', cur: 1, title: '令和9年度予算' },
      { id: 'mof:1', cur: 0, title: '発表' }
    ]);
    const solo: WatchState = { ...w, matters: [{ id: 'curated:fy27', cur: 0, title: '基本方針の原案' }] };
    expect(resolveMatterIds(solo, of).matters).toEqual([{ id: 'm:r9-budget', cur: -1, title: '基本方針の原案' }]);
    // 変わらなければ同じもの
    const same = { ...w, matters: [w.matters[2]!] };
    expect(resolveMatterIds(same, of)).toBe(same);
  });

  const now = new Date('2026-12-02T03:00:00.000Z');

  it('こわれていれば空にし、前回見た日時はいまにする', () => {
    for (const raw of [null, 'もじれつ', 42, [], { matters: 'x' }]) {
      const w = cleanWatch(raw, now);
      expect(w.matters).toEqual([]);
      expect(w.conds).toEqual([]);
      expect(w.deadlines).toEqual([]);
      expect(w.follow).toEqual([]);
      expect(w.seen).toBe(now.toISOString());
    }
  });

  it('形のおかしい項目だけを捨て、重なりをまとめる', () => {
    const w = cleanWatch(
      {
        matters: [{ id: 'm:a', cur: 2, title: 'A' }, { id: 'm:a', cur: 3 }, { id: '' }, 'x', { id: 'm:b', cur: -1 }, { id: 'm:c', cur: 1.5 }],
        conds: [
          { id: 's1', q: 'AIの補助金', kind: ['補助金・助成金', 3], words: ['AI'], aud: 'x', theme: ['industry', 'なにか'], area: ['全国'] },
          { id: 's1', q: '同じID' },
          { q: '' },
          { q: 'IDのない条件', words: ['省エネ'] },
          { id: '<script>', q: 'あやしいID', words: ['GX'] },
          // 条件が1つも残らないもの（すべてに合ってしまう）は捨てる
          { id: 's9', q: 'GXの補助金', kind: 'nope', words: [3] },
          { id: 's8', q: '地域だけ', area: ['東京都'] },
          // 分野がどれも知らないものだと、すべての分野に合う条件にかわってしまうので捨てる
          { id: 's7', q: 'なにかの分野の補助金', kind: ['補助金・助成金'], theme: ['public'] }
        ],
        deadlines: [{ key: 'jg:1', title: 'J', date: '2026-12-10' }, { key: 'jg:1', date: '2026-12-11' }, { key: 'x:1', date: '2026-12-10' }, { key: 'up:2', date: '12月10日' }],
        follow: ['social', 'social', 'mars', 1],
        seen: 'きのう'
      },
      now
    );
    expect(w.matters).toEqual([
      { id: 'm:a', cur: 2, title: 'A' },
      { id: 'm:b', cur: -1, title: '' },
      { id: 'm:c', cur: -1, title: '' }
    ]);
    expect(w.conds.map(c => [c.id, c.q])).toEqual([
      ['s1', 'AIの補助金'],
      [condIdOf('IDのない条件'), 'IDのない条件'],
      ['script', 'あやしいID']
    ]);
    expect(w.conds[0]).toMatchObject({ kind: ['補助金・助成金'], aud: [], theme: ['industry'] });
    expect(w.deadlines).toEqual([{ key: 'jg:1', title: 'J', date: '2026-12-10' }]);
    expect(w.follow).toEqual(['social']);
    expect(w.seen).toBe(now.toISOString());
  });
});

describe('控えの題を、AIが書いたか（データから消えたあとも札を付けるための印）', () => {
  const AI_UP = update({ id: 'pc:ai', type: 'system', theme: 'social', enriched: 'ai', title: 'AIの題：省令の改正案、意見を募集', deadline: '2026-12-19' });
  const HUMAN_UP = update({ id: 'pc:human', type: 'system', theme: 'social', enriched: 'curated', title: '人の題：省令の改正案', deadline: '2026-12-20' });
  const live = buildWatchIndex({ updates: [AI_UP, HUMAN_UP], updatesAt: '2026-12-01T21:00:00.000Z', jgrants: [], jgrantsAt: '', programs: [] });
  /** 同じ控えで、動きが一覧から消えたあとの索引 */
  const gone = buildWatchIndex({ updates: [], updatesAt: '2026-12-01T21:00:00.000Z', jgrants: [], jgrantsAt: '', programs: [] });

  it('控えを書くとき：AIが書いた題なら ai: true、人の題には印を付けない（無いまま）', () => {
    const steps = ['検討', '意見募集', '決定', '開始'];
    const none = { at: SEEN, keys: [] };
    expect(watchedMatter('pc:ai', { id: 'pc:ai', cur: 1, title: AI_UP.title, steps, events: [] }, live, SEEN)).toEqual({ id: 'pc:ai', cur: 1, step: '意見募集', title: AI_UP.title, ai: true, shown: none });
    expect(watchedMatter('pc:human', { id: 'pc:human', cur: 1, title: HUMAN_UP.title, steps, events: [] }, live, SEEN)).toEqual({ id: 'pc:human', cur: 1, step: '意見募集', title: HUMAN_UP.title, shown: none });
    expect(watchedDeadline(live, 'up:pc:ai', SEEN)).toEqual({ key: 'up:pc:ai', title: AI_UP.title, date: '2026-12-19', ai: true, shown: { at: SEEN } });
    expect(watchedDeadline(live, 'up:pc:human', SEEN)).toEqual({ key: 'up:pc:human', title: HUMAN_UP.title, date: '2026-12-20', shown: { at: SEEN } });
    // データに締切の無いものは書かない
    expect(watchedDeadline(gone, 'up:pc:ai', SEEN)).toBeNull();
  });

  it('締切の札：データにあればデータの題の印、データから消えたら控えの印。印の無い前の控えには付けない', () => {
    const d = watchedDeadline(live, 'up:pc:ai', SEEN)!;
    const w: WatchState = { ...emptyWatch(new Date(SEEN)), deadlines: [d, { key: 'up:pc:old', title: '前に保存した控えの題', date: '2026-12-21' }] };
    expect(deadlineTiles(w, live, TODAY).map(t => [t.key, t.ai])).toEqual([['up:pc:ai', true], ['up:pc:old', false]]);
    const after = deadlineTiles(w, gone, TODAY);
    expect(after.map(t => [t.key, t.title, t.c, t.ai])).toEqual([
      ['up:pc:ai', AI_UP.title, null, true],
      ['up:pc:old', '前に保存した控えの題', null, false]
    ]);
    // データにあるあいだは、控えの印ではなく、いまのデータの題で決める（控えに印があっても、人の題になっていれば付けない）
    const relabeled = { ...w, deadlines: [{ key: 'up:pc:human', title: '前の題', date: '2026-12-20', ai: true }] };
    expect(deadlineTiles(relabeled, live, TODAY)[0]).toMatchObject({ title: HUMAN_UP.title, ai: false });
    // 題の無い控え（キーで出す）には付けない
    expect(deadlineTiles({ ...w, deadlines: [{ key: 'up:pc:x', title: '', date: '2026-12-21', ai: true }] }, gone, TODAY)[0]).toMatchObject({ title: 'up:pc:x', ai: false });
  });

  it('消えた締切の行（変化・これからの締切）も、控えの印で札を付ける', () => {
    const w: WatchState = { ...emptyWatch(new Date(SEEN)), deadlines: [watchedDeadline(live, 'up:pc:ai', SEEN)!] };
    const sum = summarizeWatch(w, gone, { matterOf: () => null, themeName }, '2026-12-10');
    expect(sum.changes.map(c => [c.text, c.of, c.ai])).toEqual([['締切が近づいています（あと9日）', AI_UP.title, { second: AI_UP.title }]]);
    const calm = summarizeWatch({ ...w, seen: '2026-12-10T00:00:00.000Z' }, gone, { matterOf: () => null, themeName }, '2026-12-10');
    expect(calm.upcoming.map(r => [r.text, r.ai])).toEqual([[`${AI_UP.title}の締切`, { first: AI_UP.title }]]);
  });

  it('読み直し：true か false の印だけを残し、ほかの値は捨てる。無ければ無いまま', () => {
    const now = new Date('2026-12-02T03:00:00.000Z');
    const w = cleanWatch(
      {
        matters: [
          { id: 'm:a', cur: 1, title: 'A', ai: true },
          { id: 'm:b', cur: 1, title: 'B', ai: false },
          { id: 'm:c', cur: 1, title: 'C', ai: 'yes' },
          { id: 'm:d', cur: 1, title: 'D', ai: 1 },
          { id: 'm:e', cur: 1, title: 'E' }
        ],
        deadlines: [
          { key: 'up:a', title: 'A', date: '2026-12-10', ai: true },
          { key: 'up:b', title: 'B', date: '2026-12-10', ai: null },
          { key: 'up:c', title: 'C', date: '2026-12-10' }
        ]
      },
      now
    );
    expect(w.matters).toEqual([
      { id: 'm:a', cur: 1, title: 'A', ai: true },
      { id: 'm:b', cur: 1, title: 'B', ai: false },
      { id: 'm:c', cur: 1, title: 'C' },
      { id: 'm:d', cur: 1, title: 'D' },
      { id: 'm:e', cur: 1, title: 'E' }
    ]);
    expect(w.deadlines).toEqual([
      { key: 'up:a', title: 'A', date: '2026-12-10', ai: true },
      { key: 'up:b', title: 'B', date: '2026-12-10' },
      { key: 'up:c', title: 'C', date: '2026-12-10' }
    ]);
  });

  it('動きのIDでウォッチしていた控えを案件のIDにそろえても、題の印はそのまま', () => {
    const w: WatchState = { ...emptyWatch(new Date(SEEN)), matters: [{ id: 'pc:ai', cur: 1, title: AI_UP.title, ai: true }] };
    expect(resolveMatterIds(w, () => 'm:x').matters).toEqual([{ id: 'm:x', cur: -1, title: AI_UP.title, ai: true }]);
  });
});

describe('審議が止まった案件の説明（ウォッチの案件の「審議の状況」の欄・かんたん応答）', () => {
  const ev = (date: string, text: string) => ({ date, at: 0, text });
  // ここの案件は、どれも国会の議案の案件（origin が bill）。止まった印の無い前のファイルで、いちばん新しい出来事の文から止まったと読むのは、
  // 議案の案件だけ（人が定義した案件の出来事の文には、集めた発表の題も入るので読まない：lib/updates.ts の matterStop）
  const bill = 'bill' as const;
  it('否決・審議未了などは、記録だけを言う：止まったことを記録した出来事とその日、いまの状況（ふだんのことばで「成立せず」）。この先のことは言わない', () => {
    const m = { origin: bill, stop: '本院議了', events: [ev('2026-10-09', '提出'), ev('2026-11-06', '衆議院で否決')] };
    expect(stoppedNote(m, '2026-12-09')).toBe('11月6日（金）に衆議院で否決されました。いまの状況は「成立せず」です');
    expect(stoppedRecord(m, '2026-12-09')).toEqual({ told: '11月6日（金）に衆議院で否決されました', label: '成立せず' });
    // 「されました」を付けられないことばは、ことばの意味で。年がちがえば年も
    expect(stoppedNote({ origin: bill, stop: '未了', events: [ev('2026-06-20', '参議院で審議未了')] }, '2027-01-10')).toBe('2026年6月20日（土）に参議院で、話し合いが終わらないままになりました。いまの状況は「成立せず」です');
    // 「未了」は、国会だけのことばなので、その意味も言う（止まった日の記録は無い）
    expect(stoppedNote({ origin: bill, stop: '未了', events: [ev('2026-12-04', '提出')] }, '2026-12-31')).toBe('国会が閉じるまでに、話し合いが終わりませんでした。いまの状況は「成立せず」です');
    // 止まったことを記録した出来事が無い・文が審議状況のことばと同じなら、審議状況だけ
    expect(stoppedNote({ origin: bill, stop: '本院議了', events: [ev('2026-10-09', '提出')] }, '2026-12-09')).toBe('いまの状況は「成立せず」です');
    expect(stoppedNote({ origin: bill, stop: '否決', events: [ev('2026-11-06', '否決')] }, '2026-12-09')).toBe('いまの状況は「否決」です');
    // 印の無い前のファイルの議案でも、いちばん新しい出来事の文で読む
    expect(stoppedNote({ origin: bill, events: m.events }, '2026-12-09')).toBe('11月6日（金）に衆議院で否決されました。いまの状況は「否決」です');
    for (const note of [stoppedNote(m, '2026-12-09'), stoppedNote({ origin: bill, events: m.events }, '2026-12-09')]) expect(note).not.toMatch(/この先|次の|見込み|進みません/);
  });

  it('参議院で否決して「参議院議了」・「議決不要」も、記録だけを、ふだんのことばで言う（shared/dietWords.ts）。閉会中審査は止まっていない', () => {
    const rejected = { origin: bill, stop: '参議院議了', events: [ev('2026-11-11', '提出'), ev('2026-12-03', '参議院の特別委員会に付託'), ev('2026-12-14', '参議院で否決')] };
    expect(stoppedNote(rejected, '2026-12-17')).toBe('12月14日（月）に参議院で否決されました。いまの状況は「成立せず」です');
    const needless = { origin: bill, stop: '議決不要', events: [ev('2026-10-30', '提出'), ev('2026-12-14', '参議院で議決不要')] };
    expect(stoppedNote(needless, '2026-12-17')).toBe('12月14日（月）に参議院で、採決しないことになりました。いまの状況は「成立せず」です');
    // 印の無い前のファイルの議案でも、出来事の文の同じことばで読む
    expect(stoppedNote({ origin: bill, events: needless.events }, '2026-12-17')).toBe('12月14日（月）に参議院で、採決しないことになりました。いまの状況は「成立せず」です');
    expect(stoppedNote({ origin: bill, events: rejected.events }, '2026-12-17')).toBe('12月14日（月）に参議院で否決されました。いまの状況は「否決」です');
    // ことばごとに：「されました」は、されたことを言うことば（否決）だけ
    for (const [stop, text, told] of [
      ['本院議了', '衆議院で否決', '衆議院で否決されました'],
      ['参議院議了', '参議院で否決', '参議院で否決されました'],
      ['議決不要', '参議院で議決不要', '参議院で、採決しないことになりました'],
      ['未了', '衆議院で審議未了', '衆議院で、話し合いが終わらないままになりました']
    ] as const) {
      const note = stoppedNote({ origin: bill, stop, events: [ev('2026-12-14', text)] }, '2026-12-17');
      expect(note, stop).toBe(`12月14日（月）に${told}。いまの状況は「成立せず」です`);
      expect(note).not.toMatch(/不要|未了|議了|この先|次の|見込み/);
    }
    for (const closed of ['衆議院で閉会中審査', '参議院で閉会中審査']) expect(stoppedNote({ origin: bill, events: [ev('2026-12-14', closed)] }, '2026-12-17'), closed).toBeNull();
  });

  it('ウォッチの案件の「審議の状況」の欄は、文にせず形で：止まったことを記録した日、いまの状況、その出来事（要約の文はくり返さない）', () => {
    const rejected = { origin: bill, stop: '参議院議了', events: [ev('2026-11-11', '提出'), ev('2026-12-03', '参議院の特別委員会に付託'), ev('2026-12-14', '参議院で否決')] };
    expect(stoppedState(rejected, '2026-12-17')).toEqual({ date: '2026-12-14', day: '12月14日（月）', label: '成立せず', event: '参議院で否決' });
    // 年がちがえば年も
    expect(stoppedState(rejected, '2027-01-10')?.day).toBe('2026年12月14日（月）');
    // 印の無い前のファイルの議案：出来事の文の中のことば
    expect(stoppedState({ origin: bill, events: rejected.events }, '2026-12-17')).toEqual({ date: '2026-12-14', day: '12月14日（月）', label: '否決', event: '参議院で否決' });
    // 出来事の文が審議状況のことばと同じなら、出来事は出さない。止まったことを記録した出来事が無ければ、日も出さない
    expect(stoppedState({ origin: bill, stop: '撤回', events: [ev('2026-06-01', '提出'), ev('2026-06-10', '撤回')] }, '2026-12-17')).toEqual({ date: '2026-06-10', day: '6月10日（水）', label: '撤回', event: null });
    expect(stoppedState({ origin: bill, stop: '本院議了', events: [ev('2026-10-09', '提出')] }, '2026-12-17')).toEqual({ date: null, day: null, label: '成立せず', event: null });
    // 「議決不要」は、その意味
    expect(stoppedState({ origin: bill, stop: '議決不要', events: [ev('2026-12-14', '参議院で議決不要')] }, '2026-12-17')).toEqual({ date: '2026-12-14', day: '12月14日（月）', label: '成立せず', event: '参議院で、採決しないことに' });
    // 「未了」は、出来事の代わりに、その意味
    expect(stoppedState({ origin: bill, stop: '未了', events: [ev('2026-12-04', '提出')] }, '2026-12-31')).toEqual({ date: null, day: null, label: '成立せず', event: '国会が閉じるまでに、話し合いが終わりませんでした' });
    // 動いている案件・閉会中審査は null
    expect(stoppedState({ origin: bill, events: [ev('2026-12-14', '参議院で可決')] }, '2026-12-17')).toBeNull();
    expect(stoppedState({ origin: bill, events: [ev('2026-12-14', '衆議院で閉会中審査')] }, '2026-12-17')).toBeNull();
  });

  it('撤回・廃案は、いままでの文のまま。動いている案件は null', () => {
    expect(stoppedNote({ origin: bill, stop: '撤回', events: [ev('2026-10-09', '提出')] }, '2026-12-09')).toBe('この案件は「撤回」となり、この先の段階には進みません');
    expect(stoppedNote({ origin: bill, events: [ev('2026-10-09', '提出'), ev('2026-10-20', '衆議院で撤回')] }, '2026-12-09')).toBe('この案件は「撤回」となり、この先の段階には進みません');
    expect(stoppedNote({ origin: bill, stop: '廃案', events: [] }, '2026-12-09')).toBe('この案件は「廃案」となり、この先の段階には進みません');
    expect(stoppedNote({ origin: bill, events: [ev('2026-10-09', '提出')] }, '2026-12-09')).toBeNull();
  });
});

describe('ウォッチの行のための決まり', () => {
  it('変化の並び：もう起きたことを新しい順に、そのあとに、これから来る締切を近い順に（過ぎた締切は、起きたことの側）', () => {
    const c = (kind: 'matter' | 'cond' | 'deadline', date: string) => ({ kind, date, key: `${kind}${date}`, text: '', of: '', target: '' });
    const list = [c('deadline', '2026-12-20'), c('matter', '2026-11-28'), c('deadline', '2026-12-02'), c('deadline', '2026-12-01'), c('cond', '2026-11-30')];
    expect(orderChanges(list, TODAY).map(x => x.date)).toEqual(['2026-12-01', '2026-11-30', '2026-11-28', '2026-12-02', '2026-12-20']);
    expect(list[0]!.date).toBe('2026-12-20');
  });

  it('いま合うもの：受付が終わった制度は、締切の日が先でも数えない', () => {
    const at = (status: 'open' | 'closed') =>
      buildWatchIndex({ updates: [], updatesAt: '', jgrants: [], jgrantsAt: '', programs: [program({ id: 'e', name: '省エネ設備の更新補助', kind: '補助金', status, deadline: '2026-12-31' })] });
    expect(hitsOf(readCond('省エネの補助金'), at('open'), TODAY, themeName).map(h => h.c.id)).toEqual(['e']);
    expect(hitsOf(readCond('省エネの補助金'), at('closed'), TODAY, themeName)).toEqual([]);
  });

  it('前回から動いた案件：新しい出来事があるか、段階が進んだとき。中身が無ければ言わない', () => {
    const m = matter({ id: 'm:x', cur: 1, events: [{ date: '2026-11-20', at: 1, text: '決定' }] });
    const w = { id: 'm:x', cur: 1, title: '', step: m.steps[1] };
    expect(matterMoved({ w, m }, index, SEEN)).toBe(false);
    expect(matterMoved({ w: { ...w, cur: 0, step: m.steps[0] }, m }, index, SEEN)).toBe(true);
    expect(matterMoved({ w, m: { ...m, events: [...m.events, { date: '2026-11-28', at: 1, text: '公表' }] } }, index, SEEN)).toBe(true);
    expect(matterMoved({ w, m: null }, index, SEEN)).toBe(false);
  });
});

/* 法律・計画・予算の名前で待つとき */
describe('法律・計画・予算の名前で待つ', () => {
  const ups = [
    update({ id: 'gian:kokuseki', type: 'law', theme: 'other', title: '国籍法の一部を改正する法律案' }),
    update({ id: 'mof:plan', type: 'news', theme: 'whole', title: '令和9年度国債発行計画を公表しました' }),
    update({ id: 'cas:three', type: 'news', theme: 'defense', title: '防衛三文書の改定に向けた有識者会議' }),
    update({ id: 'mof:fy27', type: 'budget', theme: 'whole', title: '令和9年度予算の政府案' }),
    update({ id: 'meti:news', type: 'news', theme: 'industry', title: '省エネ大賞の受賞者を発表' }),
    update({ id: 'meti:law', type: 'law', theme: 'industry', title: '省エネ法の一部を改正する法律案' })
  ];
  const ix = buildWatchIndex({ updates: ups, updatesAt: '2026-12-01T21:00:00.000Z', jgrants: grants, jgrantsAt: '2026-12-01T22:00:00.000Z', programs: progs });
  const hit = (q: string, pf?: Parameters<typeof readCond>[1]) => hitsOf(readCond(q, pf), ix, TODAY, themeName).map(h => h.c.id);

  it('種類を言わなくても、法律・予算・発表の題からもさがす', () => {
    expect(hit('国籍法')).toEqual(['gian:kokuseki']);
    expect(hit('国債発行計画')).toEqual(['mof:plan']);
    expect(hit('防衛三文書')).toEqual(['cas:three']);
    expect(hit('令和9年度予算')).toEqual(['mof:fy27']);
  });

  it('名前でないことば（「省エネ」）では、法律や発表を数えない', () => {
    const got = hit('省エネ');
    expect(got).toContain('shoene');
    for (const id of ['meti:news', 'meti:law']) expect(got, id).not.toContain(id);
  });

  it('マイページの対象と地域を、条件に入れない（法律や計画には無いので）', () => {
    const pf = { kind: 'biz', pref: '東京都' } as const;
    for (const q of ['国籍法', '防衛三文書', '税制改正大綱', '令和9年度予算', '年金の法案']) {
      const c = readCond(q, pf);
      expect(c.aud, q).toEqual([]);
      expect(c.area, q).toEqual(['全国']);
    }
    // 補助金は、これまでどおり
    expect(readCond('省エネの補助金', pf).aud).toEqual(['事業者（マイページから）']);
    expect(readCond('省エネの補助金', pf).area).toEqual(['東京都（マイページから）']);
    // 「方法」「計画」だけでは、法律や計画の名前ではない
    for (const q of ['申請方法', '介護の計画']) expect(readCond(q, pf).aud, q).toEqual(['事業者（マイページから）']);
  });

  it('もう記録のある案件（mattersFor）：題に、ことばがどれもあるもの。補助金を待つ条件と、もう動かない案件は入れない', () => {
    const kokuseki = matter({ id: 'gian:kokuseki', title: '国籍法の一部を改正する法律案', type: 'law', steps: ['提出', '衆議院', '参議院', '成立'], cur: 0 });
    const fy27 = matter({ id: 'm:fy27', title: '令和9年度予算' });
    const done = matter({ id: 'gian:done', title: '国籍法の特例に関する法律', type: 'law', steps: ['提出', '成立'], cur: 1 });
    const all = [kokuseki, fy27, done];
    const ids = (q: string) => mattersFor(readCond(q), all).map(m => m.id);
    expect(ids('国籍法')).toEqual(['gian:kokuseki']);
    expect(ids('国籍法の法案')).toEqual(['gian:kokuseki']);
    expect(ids('令和9年度予算')).toEqual(['m:fy27']);
    expect(ids('省エネの補助金')).toEqual([]);
    expect(ids('国籍法の補助金')).toEqual([]);
    expect(ids('骨太の方針')).toEqual([]);
  });
});

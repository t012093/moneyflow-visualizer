import { describe, expect, it } from 'vitest';
import { jgrant, matter, program, programs, update } from '../test/fixtures.ts';
import type { Matter, ThemeId } from '../types.ts';
import { statusLine } from './find.ts';
import {
  buildWatchIndex,
  cleanWatch,
  condIdOf,
  deadlinePhrase,
  deadlineRank,
  deadlineTiles,
  emptyWatch,
  exampleConditions,
  hitsOf,
  isAfterDay,
  canonicalKey,
  changeMeta,
  isFreshEvent,
  isFreshHit,
  isSavable,
  nearCondition,
  readCond,
  resolveMatterIds,
  standPhrase,
  summarizeWatch,
  updateKey,
  watchedDeadline,
  watchedMatter,
  type Condition,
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

describe('ことばを条件に読みかえる', () => {
  it('頼みごとの文から、待つものだけを取り出す', () => {
    expect(standPhrase('AIの補助金が出たら教えて')).toBe('AIの補助金');
    expect(standPhrase('待ち受けに、「省エネ」')).toBe('省エネ');
    expect(standPhrase('第2次補正予算の規模が決まったら知らせて。')).toBe('第2次補正予算の規模');
    expect(standPhrase('ＤＸの補助金を待ち受けたい')).toBe('DXの補助金');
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

  it('地域だけ、対象だけがちがう条件は、別の待ち受けとして足せる', () => {
    expect(nearCondition([readCond('東京都の省エネの補助金')], readCond('大阪府の省エネの補助金'))).toBeNull();
    expect(nearCondition([readCond('事業者向けの子育ての補助金')], readCond('子育ての補助金'))).toBeNull();
    expect(nearCondition([readCond('子育ての補助金')], readCond('事業者向けの子育ての補助金'))).toBeNull();
    // マイページの地域で読んだものと、ちがう都道府県を言ったものも別
    expect(nearCondition([readCond('省エネの補助金', { kind: '', pref: '東京都' })], readCond('大阪府の省エネの補助金'))).toBeNull();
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
    const biz = hitsOf(readCond('省エネ', { kind: 'biz', pref: '' }), index, TODAY, themeName);
    expect(biz.map(h => h.c.key)).toEqual(['jg:later', 'jg:shoene', 'prog:hojo']);
    expect(biz[2]?.why).toBe('題に「省エネ」、対象が「事業者・中小企業」');
    expect(keys(readCond('省エネ', { kind: 'person', pref: '' }))).toEqual(['jg:later', 'jg:shoene']);
  });

  it('分野の待ち受け（お金の流れから）は、分野の分かるものだけから選ぶ', () => {
    const c: Condition = { id: 'th-industry', q: '産業・エネルギーの補助金', kind: ['補助金・助成金'], words: [], aud: [], theme: ['industry'], area: [] };
    const hits = hitsOf(c, index, TODAY, themeName);
    // Jグランツの補助金は、同じ補助金の動き（jgrants:shoene）の分野で分かる。動きの無い補助金（jg:later など）は外す
    expect(hits.map(h => h.c.key)).toEqual(['up:curated:gx', 'jg:shoene', 'prog:jizoku-p', 'prog:gx-p', 'prog:gyomu', 'prog:hojo']);
    expect(hits[0]?.why).toBe('分野が「産業・エネルギー」');
  });

  it('新しく出たもの：Jグランツは前回より後に受付が始まったもの（これからのものは、まだ数えない）、動きは前回より後に見つけたもの', () => {
    const c = (k: string) => index.byKey.get(k)!;
    expect(isFreshHit(c('jg:tokyo'), SEEN, TODAY)).toBe(true);
    expect(isFreshHit(c('jg:shoene'), SEEN, TODAY)).toBe(false);
    expect(isFreshHit(c('jg:later'), SEEN, TODAY)).toBe(false);
    expect(isFreshHit(c('up:mhlw:dx'), SEEN, TODAY)).toBe(true);
    expect(isFreshHit(c('up:curated:gx'), SEEN, TODAY)).toBe(false);
    expect(isFreshHit(c('prog:hojo'), SEEN, TODAY)).toBe(false);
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
    expect(deadlinePhrase(t[0]!, '2026-12-03')).toBe(`${WHAT}は12月4日まで（あと1日）。申請の締切は12月15日 17時です`);
    expect(deadlinePhrase(t[1]!, '2026-12-03')).toBe('12月10日まで（あと7日）');
    const on = tiles('2026-12-04');
    expect(on[0]).toMatchObject({ key: 'prog:jizoku-tsujo', date: '2026-12-04', left: 0, step: { left: 0 } });
    expect(deadlinePhrase(on[0]!, '2026-12-04')).toBe(`${WHAT}は、きょう（12月4日）まで。申請の締切は12月15日 17時です`);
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
      expect(deadlinePhrase(jz, today)).toBe(`${WHAT}は12月4日で締め切られました。すでに依頼した人だけが、12月15日 17時まで申請できます`);
    }
  });

  it('締切を過ぎたら、手順の期限のことは言わず、ほかの締切を過ぎたものと同じ', () => {
    const jz = tiles('2026-12-16').find(x => x.key === 'prog:jizoku-tsujo')!;
    expect(jz).toMatchObject({ date: '2026-12-15', left: -1, step: null, stepPast: null });
    expect(deadlineRank(jz)).toBe(2);
    expect(deadlinePhrase(jz, '2026-12-16')).toBe('12月15日 17時まで（締切を過ぎました）');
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
      ['deadline', 'prog:jizoku-tsujo', '2026-12-04', `${WHAT}の期限が近づいています（あと1日）`, '小規模事業者持続化補助金（一般型 通常枠）第20回', 'wd-prog:jizoku-tsujo']
    ]);
    expect(summarizeWatch(watching('2026-11-15T00:00:00.000Z', ['prog:jizoku-tsujo']), ix, deps, '2026-12-04').changes.map(c => c.text)).toEqual([`${WHAT}は、きょうが期限です`]);
    // 前回見たとき（11月25日）に、手順の期限はもう14日以内だった。締切（12月15日）が14日以内に入ったことは、別には知らせない
    expect(summarizeWatch(watching('2026-11-25T00:00:00.000Z', ['prog:jizoku-tsujo']), ix, deps, '2026-12-03').changes).toEqual([]);
  });

  it('前回からの変化：前回見たときにはまだだった手順の期限を過ぎたら、そのことを1件。過ぎてから見ていれば数えない', () => {
    const closed = [['deadline', 'prog:jizoku-tsujo', '2026-12-04', `${WHAT}は12月4日で締め切られました`]];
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
      ['2026-12-15', '小規模事業者持続化補助金（一般型 通常枠）第20回の締切', `${WHAT}は12月4日で締め切られました`, 'wd-prog:jizoku-tsujo']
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
      statusText: '受付中 ・ 2026年12月25日まで',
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
    expect(statusLine(two, today)).toBe('事前の届け出は12月4日で締め切られました。すでに依頼した人だけが、2026年12月25日まで申請できます。');
    expect(deadlinePhrase(tw, today)).toBe('事前の届け出は12月4日で締め切られました。すでに依頼した人だけが、12月25日まで申請できます。書類の発行依頼は12月10日まで（あと5日）です');
    const sum = summarizeWatch(w('2026-12-05T03:00:00.000Z'), ix2, deps, today);
    expect(sum.upcoming.map(r => [r.date, r.text, r.of])).toEqual([
      ['2026-12-08', 'ふつうの補助金の締切', 'あと3日'],
      ['2026-12-25', '二段の制度の締切', '事前の届け出は12月4日で締め切られました ・ 書類の発行依頼は12月10日まで（あと5日）']
    ]);
    // 前回見たのが1つ目の期限より前なら、変化は「締め切られました」の1件（2つ目の期限が近いことは、別には数えない）
    expect(summarizeWatch(w('2026-12-02T03:00:00.000Z'), ix2, deps, today).changes.filter(c => c.key === 'prog:two').map(c => [c.date, c.text])).toEqual([
      ['2026-12-04', '事前の届け出は12月4日で締め切られました']
    ]);
    // 1つ目の期限の前は、近いほうの期限だけを言う（ふつうの手順の期限と同じ）
    const before = deadlineTiles(w('2026-12-03T03:00:00.000Z'), ix2, '2026-12-03').find(x => x.key === 'prog:two')!;
    expect(deadlineRank(before)).toBe(0);
    expect(deadlinePhrase(before, '2026-12-03')).toBe('事前の届け出は12月4日まで（あと1日）。申請の締切は12月25日です');
    // 2つとも過ぎたら、遅いほうの期限を過ぎたことを言う
    const both = deadlineTiles(w('2026-12-11T03:00:00.000Z'), ix2, '2026-12-11').find(x => x.key === 'prog:two')!;
    expect(both).toMatchObject({ date: '2026-12-25', left: 14, step: null, stepPast: { what: '書類の発行依頼', date: '2026-12-10' } });
    expect(deadlinePhrase(both, '2026-12-11')).toBe('書類の発行依頼は12月10日で締め切られました。すでに依頼した人だけが、12月25日まで申請できます');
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
    conds: [readCond('東京都の省エネの補助金'), readCond('省エネの法律'), { ...readCond('省エネ設備'), id: 'dup', q: '省エネ設備（東京都）', area: ['東京都'] }],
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
    // 新しい順。東京都の補助金は、2つの待ち受けに合っても1件
    expect(sum.changes.map(c => [c.kind, c.key, c.date, c.text])).toEqual([
      // 前回（11月25日）から、締切まで14日以内に入った（12月10日の14日前は11月26日）。日付は締切の日なので、いちばん上
      ['deadline', 'jg:shoene', '2026-12-10', '締切が近づいています（あと8日）'],
      // 法律案の出来事（11月20日の日付）は、もとの動きを前回より後（11月30日）に見つけたので、新しい出来事。
      // 待ち受けに出てきたことと同じ1つの出来事なので、1件に数える（段階が進んだことは、出来事があるので別に数えない）
      ['cond', 'up:gian:shoene', '2026-11-30', '「省エネ法の一部を改正する法律案」が出ました'],
      ['cond', 'jg:tokyo', '2026-11-28', '「【東京都】省エネ型設備の導入支援」の受付が始まりました'],
      ['matter', 'ev:m:hosei2:1', '2026-11-28', '政府案を閣議決定']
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
    expect(sum.upcoming.map(r => [r.kind, r.date, r.text, r.of])).toEqual([
      ['deadline', '2026-12-10', '中小企業の省エネルギー設備導入支援事業（省エネ補助金）の締切', 'あと8日'],
      ['deadline', '2027-01-31', '【東京都】省エネ型設備の導入支援の締切', 'あと60日'],
      ['matter', null, '国会に提出', '令和8年度 第2次補正予算 ・ 日程は未公表'],
      ['matter', null, '次は「公布」', '省エネ法の一部を改正する法律案 ・ 時期は、まだ示されていません'],
      ['matter', null, '次は「成立」', '動きのない案件 ・ 時期は、まだ示されていません']
    ]);
  });

  it('新しい出来事が無いのに段階が進んだ案件は、そのことを1件として数える', () => {
    const w: WatchState = { ...base, matters: [{ id: 'm:quiet', cur: 1, title: '' }], conds: [], deadlines: [] };
    const sum = summarizeWatch(w, index, deps, TODAY);
    expect(sum.changes.map(c => [c.kind, c.key, c.text])).toEqual([['matter', 'stage:m:quiet', '段階が「国会に提出」に進みました']]);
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
      expect([...ix.aiIds]).toEqual([AI, 'up:jg-ai']);
      const jg = ix.byKey.get('jg:shoene');
      expect([jg?.title, jg?.ai, jg?.news]).toEqual([grants[0]!.title, false, { title: 'AIの題：省エネ補助金の公募', firstSeen: '2026-11-30T00:00:00.000Z', ai: true }]);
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
        ['締切が近づいています（あと10日）', '人の題：省令の改正案への意見募集', null],
        // 1行目はサイトの文。札は2行目の題のあと
        ['締切が近づいています（あと9日）', T, { second: T }]
      ]);
      // これから：締切の行と、案件の次の節目
      const now = '2026-12-02T03:00:00.000Z';
      const up = summarizeWatch({ ...empty, seen: now, matters: [{ id: AI, cur: 1, title: '' }, { id: 'm:human', cur: 1, title: '' }], deadlines: [{ key: 'up:' + AI, title: '', date: '2026-12-11' }] }, ix, dps, TODAY);
      expect(up.changes).toEqual([]);
      expect(flag(up.upcoming)).toEqual([
        // 札は題のすぐあと（「の締切」の横ではない）
        ['AIの題：省令の改正案への意見募集の締切', 'あと9日', { first: T }],
        // 1行目（次の節目）は人が書いた文。札は、2行目の案件の名前のすぐあと（「・ 未定」の横ではない）
        ['省令の決定', `${T} ・ 未定`, { second: T }],
        ['次は「国会に提出」', '人が定義した案件 ・ 時期は、まだ示されていません', null]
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

  it('締切は、どの入口からウォッチしても1枚。変化も1件', () => {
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
    // 受付開始（11月9日）は前回（11月1日）より後。2次公募の知らせも、締切が近づいたことも、同じ補助金のことなので、合わせて1件
    expect(sum.changes.map(c => [c.kind, c.key, c.text])).toEqual([['cond', key, '「GX地域共創補助金2026」の受付が始まりました']]);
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

  it('どちらの入口から締切をウォッチしても1枚、前回からの変化も1件', () => {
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
    expect(sum.changes.map(c => c.key)).toEqual([key]);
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
    expect(watchedMatter('pc:ai', { id: 'pc:ai', cur: 1, title: AI_UP.title }, live)).toEqual({ id: 'pc:ai', cur: 1, title: AI_UP.title, ai: true });
    expect(watchedMatter('pc:human', { id: 'pc:human', cur: 1, title: HUMAN_UP.title }, live)).toEqual({ id: 'pc:human', cur: 1, title: HUMAN_UP.title });
    expect(watchedDeadline(live, 'up:pc:ai')).toEqual({ key: 'up:pc:ai', title: AI_UP.title, date: '2026-12-19', ai: true });
    expect(watchedDeadline(live, 'up:pc:human')).toEqual({ key: 'up:pc:human', title: HUMAN_UP.title, date: '2026-12-20' });
    // データに締切の無いものは書かない
    expect(watchedDeadline(gone, 'up:pc:ai')).toBeNull();
  });

  it('締切の札：データにあればデータの題の印、データから消えたら控えの印。印の無い前の控えには付けない', () => {
    const d = watchedDeadline(live, 'up:pc:ai')!;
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
    const w: WatchState = { ...emptyWatch(new Date(SEEN)), deadlines: [watchedDeadline(live, 'up:pc:ai')!] };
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

import { describe, expect, it } from 'vitest';
import { jgrant, matter, program, programs, update } from '../test/fixtures.ts';
import type { Matter, ThemeId } from '../types.ts';
import {
  buildWatchIndex,
  cleanWatch,
  condIdOf,
  deadlineTiles,
  emptyWatch,
  exampleConditions,
  hitsOf,
  isAfterDay,
  isFreshHit,
  isSavable,
  nearCondition,
  readCond,
  standPhrase,
  summarizeWatch,
  updateKey,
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

  it('地域だけの条件は保存しない。近い条件はまとめる', () => {
    expect(isSavable({ ...readCond('x'), words: [], kind: [], aud: [] })).toBe(false);
    expect(isSavable(readCond('AIの補助金'))).toBe(true);
    const saved = [readCond('生成AIの補助金')];
    expect(nearCondition(saved, readCond('AIの補助金'))?.q).toBe('生成AIの補助金');
    expect(nearCondition(saved, readCond('AIの給付'))).toBeNull();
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
    expect(hits.map(h => h.c.key)).toEqual(['up:curated:gx', 'prog:jizoku-p', 'prog:gx-p', 'prog:gyomu', 'prog:hojo']);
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
    // 新しい順。東京都の補助金は、2つの待ち受けに合っても1件。法律案は「出てきた」ことと「成立まで進んだ」ことの2つ
    expect(sum.changes.map(c => [c.kind, c.key, c.date, c.text])).toEqual([
      // 前回（11月25日）から、締切まで14日以内に入った（12月10日の14日前は11月26日）。日付は締切の日なので、いちばん上
      ['deadline', 'jg:shoene', '2026-12-10', '締切が近づいています（あと8日）'],
      ['matter', 'stage:gian:shoene', TODAY, '段階が「成立」に進みました'],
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

describe('保存されていた値の確認', () => {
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
          { id: '<script>', q: 'あやしいID' }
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

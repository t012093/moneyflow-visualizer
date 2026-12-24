/**
 * 「前回からの動き」を決める、見せたものの控え（lib/watch.ts の Shown）。
 * 日付だけでくらべると落ちるもの（あとから載った補助金・議案の経過、また受付が始まった制度）と、足しただけで増えないこと
 */
import { describe, expect, it } from 'vitest';
import { jgrant, matter, program, update } from '../test/fixtures.ts';
import type { Matter, Program } from '../types.ts';
import {
  buildWatchIndex,
  cleanWatch,
  emptyWatch,
  freshEvents,
  matterMoved,
  nearCondition,
  readCond,
  shownHits,
  summarizeWatch,
  watchedDeadline,
  watchedMatter,
  type Condition,
  type WatchIndex,
  type WatchState
} from './watch.ts';

const TODAY = '2026-12-02';
/** 前に「確認ずみにする」を押した（または、足した）のは 11月25日の朝（日本時間） */
const SEEN = '2026-11-24T23:00:00.000Z';
const SEEN_DAY = '2026-11-25';
const themeName = (): string => '分野';

const build = (over: Partial<Parameters<typeof buildWatchIndex>[0]> = {}): WatchIndex => buildWatchIndex({ updates: [], updatesAt: '', jgrants: [], jgrantsAt: '', programs: [], ...over });
/** 11月25日に、そのときのデータ（ix）で控えを書いた待ち受け */
const noted = (q: string, ix: WatchIndex): Condition => {
  const c = readCond(q);
  return { ...c, shown: shownHits(c, ix, SEEN_DAY, themeName, SEEN, true) };
};
const sumOf = (w: Partial<WatchState>, ix: WatchIndex, today = TODAY, m: Matter | null = null) =>
  summarizeWatch({ ...emptyWatch(new Date(SEEN)), ...w }, ix, { matterOf: id => (id === m?.id ? m : null), themeName }, today);
/** 変化を「日付（無ければ null）と文」で */
const changes = (...a: Parameters<typeof sumOf>): [string | null, string][] => sumOf(...a).changes.map(c => [c.undated ? null : c.date, c.text]);

describe('待ち受け：まだ見せていなかったものを知らせる', () => {
  const old = jgrant({ id: 'old', title: '省エネ診断の補助', start: '2026-09-01', end: '2027-03-31' });
  const late = jgrant({ id: 'late', title: '省エネ機器の補助', start: '2026-11-20', end: '2027-01-29' });

  it('補助金：受付が始まってから何日かあとに載ったものも知らせる（前回見た日より前に始まっていても）。見せたものは、もう言わない', () => {
    const c = noted('省エネの補助金', build({ jgrants: [old] }));
    expect(changes({ conds: [c] }, build({ jgrants: [old] }))).toEqual([]);
    expect(changes({ conds: [c] }, build({ jgrants: [old, late] }))).toEqual([['2026-11-20', '「省エネ機器の補助」の受付が始まりました']]);
    // ずっと前に始まったものでも、いま申し込めて、まだ見せていないなら知らせる
    const older = { ...old, id: 'older', title: '省エネ住宅の補助' };
    expect(changes({ conds: [c] }, build({ jgrants: [old, older] }))).toEqual([['2026-09-01', '「省エネ住宅の補助」の受付が始まりました']]);
    // 控えの無い、前に保存した待ち受けは、これまでどおり日付で見る（次に「確認ずみにする」を押したときから、控えで見る）
    expect(changes({ conds: [readCond('省エネの補助金')] }, build({ jgrants: [old, late] }))).toEqual([]);
  });

  it('補助金：これから受付が始まるものは、始まった日に知らせる。始まる前は数えない', () => {
    const next = jgrant({ id: 'next', title: '省エネ改修の補助', start: '2026-12-10', end: '2027-02-01' });
    const ix = build({ jgrants: [next] });
    const c = noted('省エネの補助金', ix);
    expect(c.shown).toEqual({ at: SEEN, keys: [] });
    expect(changes({ conds: [c] }, ix, '2026-12-09')).toEqual([]);
    expect(changes({ conds: [c] }, ix, '2026-12-10')).toEqual([['2026-12-10', '「省エネ改修の補助」の受付が始まりました']]);
    // 始まった日に「確認ずみにする」を押したら、もう言わない
    const at = '2026-12-10T03:00:00.000Z';
    const seen = { ...c, shown: shownHits(c, ix, '2026-12-10', themeName, at, true) };
    expect(changes({ conds: [seen], seen: at }, ix, '2026-12-10')).toEqual([]);
  });

  describe('制度：受付が始まったら知らせる', () => {
    const p = (over: Partial<Program>) => build({ programs: [program({ id: 'gyomu', name: '業務改善助成金', kind: '助成金', ...over })] });
    const open = p({ status: 'open', deadline: '2027-01-31' });
    const words = [[null, '「業務改善助成金」を、いま受け付けています']];

    it.each([
      ['受付が終わっていた制度', p({ status: 'closed', deadline: undefined })],
      ['これから受付が始まる制度', p({ status: 'soon', deadline: undefined })],
      ['前の回を受け付けていた制度（次の回が始まった）', p({ status: 'open', deadline: '2026-11-28' })]
    ])('%s', (_, before) => {
      const c = noted('業務改善助成金', before);
      expect(changes({ conds: [c] }, open)).toEqual(words);
      expect(sumOf({ conds: [c] }, open).conds[0]?.fresh.get('prog:gyomu')).toBe('itself');
    });

    it('見せたときから変わっていなければ、言わない。新しく載った、いつでも申し込める制度は、加わったと言う', () => {
      expect(changes({ conds: [noted('業務改善助成金', open)] }, open)).toEqual([]);
      expect(changes({ conds: [noted('業務改善助成金', build())] }, p({ status: 'always', deadline: undefined }))).toEqual([[null, '「業務改善助成金」が、合うものに加わりました']]);
      // これから受付が始まる、と分かったときも
      expect(changes({ conds: [noted('業務改善助成金', build())] }, p({ status: 'soon', deadline: undefined }))).toEqual([[null, '「業務改善助成金」が、合うものに加わりました']]);
    });
  });

  const u = (id: string, firstSeen: string, title = '省エネ補助金の公募要領を公表') => update({ id, type: 'grant', title, date: firstSeen.slice(0, 10), firstSeen });

  it('政策の動き：前回見た日時より前に見つけたものでも、見せていなければ知らせる（開いたままのタブで「確認ずみにする」を押した）。1か月より前のものは言わない', () => {
    const c = noted('省エネの補助金', build());
    expect(changes({ conds: [c] }, build({ updates: [u('meti:1', '2026-11-24T21:00:00.000Z')] }))).toEqual([['2026-11-25', '「省エネ補助金の公募要領を公表」が出ました']]);
    expect(changes({ conds: [c] }, build({ updates: [u('meti:0', '2026-10-20T21:00:00.000Z')] }))).toEqual([]);
  });

  it('同じ補助金の新しい知らせ：前から合っていた補助金でも、まだ見せていない知らせなら言う。前の知らせを見せたあとで、補助金そのものが載ったときも言う', () => {
    const news = { ...u('curated:a', '2026-11-24T21:00:00.000Z', '省エネ補助金、2次公募を受付中'), links: [{ name: 'Jグランツ', url: old.url }] };
    const c = noted('省エネの補助金', build({ jgrants: [old] }));
    const both = build({ jgrants: [old], updates: [news] });
    expect(changes({ conds: [c] }, both)).toEqual([['2026-11-25', '「省エネ補助金、2次公募を受付中」が出ました']]);
    expect(sumOf({ conds: [c] }, both).conds[0]?.fresh.get('jg:old')).toBe('news');
    // 見せたら、もう言わない（補助金と知らせの、どちらも控える）。補助金が一覧から外れて、知らせだけになっても言わない
    const seen = noted('省エネの補助金', both);
    expect(changes({ conds: [seen] }, both)).toEqual([]);
    expect(changes({ conds: [seen] }, build({ updates: [news] }))).toEqual([]);
    // 「来月から公募」という知らせだけを見せていた。そのあとで、補助金そのもの（受付は、もう始まっている）が載った
    const notice = noted('省エネの補助金', build({ updates: [news] }));
    expect(changes({ conds: [notice] }, build({ jgrants: [{ ...old, start: '2026-11-22' }], updates: [news] }))).toEqual([['2026-11-22', '「省エネ診断の補助」の受付が始まりました']]);
  });

  it('補助金のファイルがそろっていないあいだに書いた控え：足したときは日時だけ。「確認ずみにする」のときは、前の控えに、見えているものを足す', () => {
    const whole = build({ jgrants: [old] });
    const c = readCond('省エネの補助金');
    // 足した：見えていない補助金を、見せたことにもしないし、新しいとも言わない
    const added = { ...c, shown: shownHits(c, build(), SEEN_DAY, themeName, SEEN, false) };
    expect(added.shown).toEqual({ at: SEEN });
    expect(changes({ conds: [added] }, whole)).toEqual([]);
    expect(changes({ conds: [added] }, build({ jgrants: [old, { ...late, start: '2026-12-01' }] }))).toEqual([['2026-12-01', '「省エネ機器の補助」の受付が始まりました']]);
    // 確かめた：前の控えにある補助金は、届いたあとも言わない。まだ見せていないものは、届いたら言う
    const again = noted('省エネの補助金', whole);
    const at = '2026-12-01T03:00:00.000Z';
    const news = u('meti:2', '2026-11-30T21:00:00.000Z');
    const kept = { ...again, shown: shownHits(again, build({ updates: [news] }), '2026-12-01', themeName, at, false) };
    expect(kept.shown).toEqual({ at, keys: ['jg:old', 'up:meti:2'] });
    expect(changes({ conds: [kept], seen: at }, build({ jgrants: [old, late], updates: [news] }))).toEqual([['2026-11-20', '「省エネ機器の補助」の受付が始まりました']]);
  });
});

describe('待ち受け：一度見せたものは、もう言わない', () => {
  const a = jgrant({ id: 'a', title: '省エネ機器の補助', start: '2026-11-16', end: '2027-01-29' });
  const b = jgrant({ id: 'b', title: '省エネ診断の補助', start: '2026-11-17', end: '2027-01-29' });
  /** at の日に「確認ずみにする」を押した */
  const confirm = (c: Condition, ix: WatchIndex, at: string): Condition => ({ ...c, shown: shownHits(c, ix, at.slice(0, 10), themeName, at, true) });

  it('一覧から一度外れて、もどった補助金（集めた回に、たまたま無かった）を、また「始まりました」と言わない', () => {
    const c = confirm(noted('省エネの補助金', build({ jgrants: [a, b] })), build({ jgrants: [b] }), '2026-12-01T03:00:00.000Z');
    expect(changes({ conds: [c], seen: '2026-12-01T03:00:00.000Z' }, build({ jgrants: [a, b] }))).toEqual([]);
  });

  it('前の控えは残るが、上限を超えたら古いものから落とす（いま合っているものは、いつも残る）', () => {
    const many = (from: number, n: number) => Array.from({ length: n }, (_, i) => jgrant({ id: `g${from + i}`, title: `省エネの補助${from + i}` }));
    const c = confirm(noted('省エネの補助金', build({ jgrants: many(0, 700) })), build({ jgrants: many(600, 700) }), '2026-12-01T03:00:00.000Z');
    expect(c.shown?.keys).toHaveLength(1000);
    expect(many(600, 700).every(g => c.shown?.keys?.includes(`jg:${g.id}`))).toBe(true);
  });

  it('受付が終わったことを確かめた制度は、次に受付が始まったら、また言う（締切の日の無い回でも）', () => {
    const p = (over: Partial<Program>) => build({ programs: [program({ id: 'gyomu', name: '業務改善助成金', kind: '助成金', deadline: undefined, ...over })] });
    const c = confirm(noted('業務改善助成金', p({ status: 'open' })), p({ status: 'closed' }), '2026-12-01T03:00:00.000Z');
    expect(changes({ conds: [c], seen: '2026-12-01T03:00:00.000Z' }, p({ status: 'open' }))).toEqual([[null, '「業務改善助成金」を、いま受け付けています']]);
  });

  describe('同じ件の意見募集（府省のページと e-Gov）は、1回だけ知らせる', () => {
    const TITLE = '住民基本台帳法施行令等の一部を改正する政令（案）に対する意見募集';
    const comment = (id: string, url: string, day: string, deadline: string | undefined, twin?: [string, string]) =>
      update({
        id,
        type: 'system',
        title: TITLE,
        date: day,
        firstSeen: `${day}T06:00:00.000Z`,
        deadline,
        stage: { steps: ['検討', '意見募集', '決定', '施行'], index: 1, label: '意見募集' },
        links: [{ name: '一次情報', url }, ...(twin ? [{ name: `${twin[0]}（同じ件の知らせ）`, url: twin[1] }] : [])]
      });
    const [SOUMU, EGOV] = ['https://www.soumu.go.jp/a.html', 'https://public-comment.e-gov.go.jp/1'];
    const first = comment('soumu:1', SOUMU, '2026-11-24', undefined);
    const pair = [comment('pubcomment:1', EGOV, '2026-11-25', '2026-12-28', ['総務省', SOUMU]), comment('soumu:1', SOUMU, '2026-11-24', undefined, ['e-Gov', EGOV])];
    const words = `「${TITLE}」が出ました`;

    it('府省の知らせを確かめたあとで、同じ件が e-Gov に載っても、もう言わない。確かめる前に両方そろっても、1件', () => {
      const c = noted('意見募集', build({ updates: [first] }));
      expect(c.shown?.keys).toEqual(['up:soumu:1']);
      expect(changes({ conds: [c] }, build({ updates: pair }))).toEqual([]);
      const before = sumOf({ conds: [noted('意見募集', build())] }, build({ updates: pair }));
      expect(before.changes.map(x => [x.key, x.text])).toEqual([['up:pubcomment:1', words]]);
      // 両方を控えるので、そのあとも言わない
      expect(changes({ conds: [noted('意見募集', build({ updates: pair }))] }, build({ updates: pair }))).toEqual([]);
    });

    it('題が同じでも、別の回の意見募集（同じ件の印が無い）は、それぞれ知らせる', () => {
      const c = noted('意見募集', build({ updates: [first] }));
      const next = comment('pubcomment:2', 'https://public-comment.e-gov.go.jp/2', '2026-12-01', '2027-01-20');
      expect(changes({ conds: [c] }, build({ updates: [next, ...pair] }))).toEqual([['2026-12-01', words]]);
    });
  });
});

describe('追っている案件：まだ見せていなかった出来事を知らせる', () => {
  const steps = ['検討', '閣議決定', '国会審議', '成立', '公布', '施行'];
  const ev = (date: string, text: string) => ({ date, at: 2, text });
  const bill = (...events: Matter['events']): Matter => matter({ id: 'gian:kaku-222-1', title: '省エネ法の一部を改正する法律案', type: 'law', steps, cur: 2, events });
  const first = bill(ev('2026-11-10', '提出'), ev('2026-11-19', '衆議院の委員会に付託'));
  const w = watchedMatter(first.id, first, build(), SEEN);
  const now = (m: Matter) => changes({ matters: [w] }, build(), TODAY, m);

  it('その日より後に載った出来事も知らせる（議案の経過は、議決の日の次の日から載る）。見せたものは、もう言わない', () => {
    expect(now(first)).toEqual([]);
    // 11月24日の議決が、「確認ずみにする」（11月25日）のあとで載った
    const next = bill(...first.events, ev('2026-11-24', '衆議院で可決'));
    expect(now(next)).toEqual([['2026-11-24', '衆議院で可決']]);
    expect([...freshEvents({ w, m: next }, build(), SEEN)]).toEqual([2]);
    expect(matterMoved({ w, m: next }, build(), SEEN)).toBe(true);
    expect(matterMoved({ w, m: first }, build(), SEEN)).toBe(false);
    // 同じ日に、もう1つ載ったときも
    expect(now(bill(...first.events, ev('2026-11-19', '本会議で趣旨説明')))).toEqual([['2026-11-19', '本会議で趣旨説明']]);
    // 控えの無い、前に保存した案件は、これまでどおり日付で見る
    const { shown: _, ...before } = w;
    expect(changes({ matters: [before] }, build(), TODAY, next)).toEqual([]);
  });

  it('文の書き方や日付が直されただけなら、言わない。1か月より前の記録が足されただけのときも、言わない', () => {
    expect(now(bill(ev('2026-11-10', '国会に提出'), ev('2026-11-20', '衆議院の委員会に付託')))).toEqual([]);
    expect(now(bill(ev('2026-10-09', '閣議決定'), ...first.events))).toEqual([]);
    // 直されたものと、新しいものが、同じ日にあるときは、1つだけ
    expect(now(bill(ev('2026-11-10', '国会に提出'), ev('2026-11-19', '衆議院の委員会に付託'), ev('2026-11-19', '委員会で可決')))).toEqual([['2026-11-19', '委員会で可決']]);
  });
});

describe('足しただけでは、「前回からの動き」は増えない', () => {
  // 前回見たのは 11月25日。そのあとの出来事や受付開始、近い締切があるものを、12月2日に足す
  const at = '2026-12-02T03:00:00.000Z';
  const m = matter({ id: 'm:new', title: '補正予算', cur: 1, events: [{ date: '2026-11-28', at: 1, text: '政府案を決定' }] });
  const g = jgrant({ id: 'near', title: '省エネ機器の補助', start: '2026-11-30', end: '2026-12-10' });
  const ix = build({ jgrants: [g] });

  it('案件・待ち受け・締切。そのあとに起きたことは、数える', () => {
    const c = readCond('省エネの補助金');
    const w: Partial<WatchState> = {
      matters: [watchedMatter(m.id, m, ix, at)],
      conds: [{ ...c, shown: shownHits(c, ix, TODAY, themeName, at, true) }],
      deadlines: [watchedDeadline(ix, 'jg:near', at)!]
    };
    expect(changes(w, ix, TODAY, m)).toEqual([]);
    const later = matter({ ...m, events: [...m.events, { date: '2026-12-03', at: 1, text: '国会に提出' }] });
    expect(changes(w, ix, '2026-12-04', later)).toEqual([['2026-12-03', '国会に提出']]);
    // 控えの無い、前の版で足したものは、これまでどおり
    expect(changes({ matters: [{ id: m.id, cur: 1, title: '' }] }, ix, TODAY, m)).toEqual([['2026-11-28', '政府案を決定']]);
  });

  it('締切：足したときに14日より先だったものは、近づいたら知らせる', () => {
    const far = build({ jgrants: [{ ...g, end: '2026-12-28' }] });
    const d = watchedDeadline(far, 'jg:near', at)!;
    expect(changes({ deadlines: [d] }, far, '2026-12-13')).toEqual([]);
    expect(changes({ deadlines: [d] }, far, '2026-12-14')).toEqual([['2026-12-28', '締切が近づいています（あと14日）']]);
    // 同じ補助金が、まだ確かめていない待ち受けにも合っているとき：始まったことと、締切が近いことは、別のこと。どちらも言う
    const c = noted('省エネの補助金', build());
    expect(changes({ conds: [c], deadlines: [d] }, far, '2026-12-24')).toEqual([['2026-11-30', '「省エネ機器の補助」の受付が始まりました'], ['2026-12-28', '締切が近づいています（あと4日）']]);
  });
});

describe('控えの保存と読み直し', () => {
  const now = new Date('2026-12-02T03:00:00.000Z');
  const c = readCond('省エネの補助金');
  const read = (w: unknown): WatchState => cleanWatch(w, now);

  it('書いた控えは、読み直しても同じ。条件をくらべるときは、控えを見ない', () => {
    const m = matter({ id: 'm:a', title: 'A', events: [{ date: '2026-11', at: 0, text: '検討' }, { date: '2026-11-28', at: 1, text: '決定' }] });
    const ix = build({ jgrants: [jgrant({ id: 'a', title: '省エネの補助' })], programs: [program({ id: 'p', name: '省エネの助成', kind: '助成金', status: 'soon', deadline: undefined })] });
    const cond = { ...c, shown: shownHits(c, ix, TODAY, themeName, SEEN, true) };
    expect(cond.shown?.keys).toEqual(['jg:a', 'prog:p~soon']);
    const w: WatchState = { ...emptyWatch(now), matters: [watchedMatter(m.id, m, ix, SEEN)], conds: [cond], deadlines: [watchedDeadline(ix, 'jg:a', SEEN)!] };
    expect(read(JSON.parse(JSON.stringify(w)))).toEqual(w);
    expect(nearCondition([cond], c)).toBe(cond);
  });

  it('日時の読めない控えは捨て、中身の形がちがう・多すぎる控えは、日時だけ残す', () => {
    const shown = (v: unknown) => read({ conds: [{ ...c, shown: v }] }).conds[0]?.shown;
    expect(shown({ at: SEEN, keys: ['jg:a'] })).toEqual({ at: SEEN, keys: ['jg:a'] });
    for (const bad of [undefined, null, 3, 'x', {}, { at: 'きのう', keys: ['jg:a'] }, { at: '+275760-09-13T00:00:00.000Z' }, { keys: ['jg:a'] }]) expect(shown(bad), JSON.stringify(bad)).toBeUndefined();
    for (const keys of ['jg:a', [3], ['jg:a', 'なにか'], new Array(1001).fill('jg:a')]) expect(shown({ at: SEEN, keys })).toEqual({ at: SEEN });
    // 案件の控えは、日付と文の印
    const seen = (keys: unknown) => read({ matters: [{ id: 'm:a', cur: 0, title: '', shown: { at: SEEN, keys } }] }).matters[0]?.shown;
    expect(seen(['2026-11-28:abc123', '2026-11:z'])).toEqual({ at: SEEN, keys: ['2026-11-28:abc123', '2026-11:z'] });
    expect(seen(['jg:a'])).toEqual({ at: SEEN });
  });

  it('合うものがとても多いときは、中身を控えない（日時でくらべる）', () => {
    const many = Array.from({ length: 1001 }, (_, i) => jgrant({ id: `g${i}`, title: `省エネの補助${i}` }));
    expect(shownHits(c, build({ jgrants: many }), TODAY, themeName, SEEN, true)).toEqual({ at: SEEN });
    expect(shownHits(c, build({ jgrants: many.slice(1) }), TODAY, themeName, SEEN, true).keys).toHaveLength(1000);
  });
});

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DATA_FILES, landFile, waitFile, type AppData } from '../data/load.ts';
import { POOL_ID } from '../lib/flowModel.ts';
import { appData, jgrant, makeModel, matter, update } from '../test/fixtures.ts';
import { buildModel } from '../data/model.ts';
import { textArg } from './route.ts';
import { applyStepTarget, findTarget, flowTarget, openTarget, unknownViewTarget, UPDATES_KEEP_DAYS, updatesTarget, watchTarget } from './target.ts';

const TODAY = '2026-12-09';

/** 受付中の補助金・案件のファイルを、待っている・読めなかった状態にしたデータ */
const late = (data: AppData, key: 'jgrants' | 'matters', state: 'waiting' | 'failed'): AppData =>
  state === 'waiting' ? waitFile(data, key) : landFile(data, { key, ok: false, kind: 'failed', reason: '' });

describe('アドレスが指す1件が、いまのデータにあるか（「ここには無い」の1行を出すか）', () => {
  it('政策の動き：一覧にあれば found、無ければ、一覧から外れる日数と、一覧・さがすへの行き先', () => {
    const m = makeModel({ updates: { generatedAt: '2026-12-09T00:00:00Z', items: [update({ id: 'u1' })] } });
    expect(updatesTarget(m, '', TODAY)).toEqual({ kind: 'none' });
    expect(updatesTarget(m, 'u1', TODAY)).toEqual({ kind: 'found' });
    const t = updatesTarget(m, textArg('no-such'), '2026-12-24');
    expect(t.kind).toBe('missing');
    if (t.kind !== 'missing') return;
    // 日数は、集めた日から数える
    expect(t.text).toBe('政策の動きの一覧には、集めた日の12月9日（水）までの、7〜60日の動きを並べています（大事な動きほど長く、国会の法案は1年あまり残します）。それより前の動きは、一覧から外れます。');
    expect(t.ways.map(w => w.href)).toEqual(['#updates/list', '#search']);
    // 一覧（条件の形）は、1件を指していない。その中の、開いている動き（open=）が無いときは、同じ1行
    expect(updatesTarget(m, 'list', TODAY)).toEqual({ kind: 'none' });
    expect(updatesTarget(m, 'type=law&open=no-such', TODAY)).toEqual({ kind: 'none' });
    expect(openTarget(m, '', TODAY)).toEqual({ kind: 'none' });
    expect(openTarget(m, 'u1', TODAY)).toEqual({ kind: 'found' });
    expect(openTarget(m, 'no-such', '2026-12-24')).toEqual(t);
  });

  it('政策の動き：法案のIDは、案件のファイルを待っている・読めなかったときは言い切らない。届けば、その法案の行がある', () => {
    const law = matter({ id: 'gian:kaku-222-1', origin: 'bill', type: 'law', steps: ['国会審議', '成立', '公布', '施行'], cur: 2 });
    const none = appData({ matters: { generatedAt: '', items: [] } });
    const arg = textArg(law.id);
    expect(updatesTarget(buildModel(late(none, 'matters', 'waiting')), arg, TODAY)).toEqual({ kind: 'waiting', key: 'matters' });
    expect(updatesTarget(buildModel(late(none, 'matters', 'failed')), arg, TODAY)).toEqual({ kind: 'failed', key: 'matters' });
    expect(updatesTarget(buildModel(appData({ matters: { generatedAt: '2026-12-09T00:00:00Z', items: [law] } })), arg, TODAY)).toEqual({ kind: 'found' });
    // ほかの動きは、案件のファイルを待たない
    expect(updatesTarget(buildModel(late(none, 'matters', 'waiting')), 'mhlw%3Aa1', TODAY).kind).toBe('missing');
  });

  it('一覧に残す日数は、収集の決まり（collector/src/config.ts）と同じ', () => {
    const src = readFileSync(fileURLToPath(new URL('../../../collector/src/config.ts', import.meta.url)), 'utf8');
    const daysOf = (k: string): number => Number(new RegExp(`export const ${k} = (\\d+);`).exec(src)?.[1]);
    const days = ['KEEP_DAYS', 'KEEP_DAYS_MID', 'KEEP_DAYS_LOW', 'KEEP_DAYS_NOISE'].map(daysOf);
    expect(days.every(Number.isFinite)).toBe(true);
    expect(Math.min(...days)).toBe(UPDATES_KEEP_DAYS.shortest);
    expect(Math.max(...days)).toBe(UPDATES_KEEP_DAYS.longest);
    // 国会の法案。画面の「1年あまり」が、うそにならない長さ
    expect(daysOf('KEEP_DAYS_BILL')).toBe(UPDATES_KEEP_DAYS.bill);
    expect(UPDATES_KEEP_DAYS.bill).toBeGreaterThan(365);
    expect(UPDATES_KEEP_DAYS.bill).toBeLessThan(365 + 180);
  });

  it('制度をさがす：制度・受付中の補助金は found。補助金のファイルを待っている・読めなかったときは、言い切らない', () => {
    const base = appData({ jgrants: { generatedAt: '2026-12-09T00:00:00Z', items: [jgrant({ id: 'open1' })] } });
    const m = buildModel(base);
    expect(findTarget(m, '', TODAY)).toEqual({ kind: 'none' });
    expect(findTarget(m, 'jidou', TODAY)).toEqual({ kind: 'found' });
    expect(findTarget(m, 'open1', TODAY)).toEqual({ kind: 'found' });
    expect(findTarget(buildModel(late(base, 'jgrants', 'waiting')), 'x1', TODAY)).toEqual({ kind: 'waiting', key: 'jgrants' });
    expect(findTarget(buildModel(late(base, 'jgrants', 'failed')), 'x1', TODAY)).toEqual({ kind: 'failed', key: 'jgrants' });
    // 制度は、補助金のファイルを待たない
    expect(findTarget(buildModel(late(base, 'jgrants', 'failed')), 'jidou', TODAY)).toEqual({ kind: 'found' });
  });

  it('制度をさがす：締切を過ぎた補助金は、記録にある締切の日で「受付は…で終わりました」。記録に無いものは、終わったとは言わない', () => {
    const m = makeModel({
      jgrants: {
        generatedAt: '2026-12-09T00:00:00Z',
        items: [jgrant({ id: 'closed1', end: '2026-12-08' }), jgrant({ id: 'proc1', procedure: true }), jgrant({ id: 'noend', end: null, start: null, procedure: true })]
      }
    });
    const closed = findTarget(m, 'closed1', TODAY);
    expect(closed).toMatchObject({ kind: 'missing', text: '受付は12月8日（火）で終わりました。' });
    for (const id of ['proc1', 'noend', 'nowhere']) {
      const t = findTarget(m, id, TODAY);
      expect(t.kind, id).toBe('missing');
      if (t.kind === 'missing') {
        expect(t.text, id).not.toContain('終わりました');
        expect(t.ways.map(w => w.href), id).toEqual(['#find', '#search']);
        expect(t.ways[0]?.label, id).toBe('「制度をさがす」へ');
      }
    }
  });

  it('ウォッチ：案件のファイルを待っている・読めなかったときは言い切らない。読めて、無ければ missing（ウォッチ・政策の動きへ）', () => {
    const base = appData({ matters: { generatedAt: '2026-12-09T00:00:00Z', items: [matter({ id: 'm:a' })] } });
    const m = buildModel(base);
    expect(watchTarget(m, '')).toEqual({ kind: 'none' });
    expect(watchTarget(m, textArg('m:a'))).toEqual({ kind: 'found' });
    expect(watchTarget(buildModel(late(base, 'matters', 'waiting')), textArg('m:zz'))).toEqual({ kind: 'waiting', key: 'matters' });
    // 案件のファイルの代わりにページが返ってきた（読み込みは failed とする）ときも、「見つからない」とは言わない
    expect(watchTarget(buildModel(late(base, 'matters', 'failed')), textArg('m:zz'))).toEqual({ kind: 'failed', key: 'matters' });
    const t = watchTarget(m, textArg('m:zz'));
    expect(t.kind).toBe('missing');
    if (t.kind === 'missing') expect(t.ways.map(w => w.href)).toEqual(['#watch', '#updates/list']);
  });

  it('お金の流れ：使いみち・財源・まとめの柱・内訳の項目は found、図に無い項目は missing', () => {
    const m = makeModel();
    for (const id of ['social', 'consumption', POOL_ID, 's-pension']) expect(flowTarget(m, textArg(id)), id).toEqual({ kind: 'found' });
    expect(flowTarget(m, '')).toEqual({ kind: 'none' });
    const t = flowTarget(m, 'no-such');
    expect(t.kind).toBe('missing');
    if (t.kind === 'missing') expect(t.ways[0]?.href).toBe('#flow');
  });

  it('申請の準備：知らない段階の名前だけ missing（制度が準備できるもの）。段階なし・知っている段階・知らない制度は none', () => {
    const m = makeModel();
    for (const a of ['', 'jidou', 'jidou/check', 'jidou/needs', 'jidou/draft', 'jidou/submit', 'none/zzz', 'kunren/zzz']) expect(applyStepTarget(m, a), a).toEqual({ kind: 'none' });
    const t = applyStepTarget(m, 'jidou/zzz');
    expect(t).toMatchObject({ kind: 'missing', title: '「zzz」という段階は、申請の準備にありません。' });
    if (t.kind === 'missing') expect(t.ways.map(w => w.href)).toEqual(['#apply/jidou/check']);
  });

  it('知らない画面の名前：ホームを出していると言い、さがすへの行き先。長い名前は30文字で切る', () => {
    expect(unknownViewTarget(null)).toEqual({ kind: 'none' });
    expect(unknownViewTarget('updatez')).toMatchObject({ kind: 'missing', title: '「updatez」という画面は、このサイトにありません。', text: 'ホームを出しています。' });
    const long = unknownViewTarget('あ'.repeat(40));
    expect(long.kind === 'missing' && long.title).toBe(`「${'あ'.repeat(30)}…」という画面は、このサイトにありません。`);
  });

  it('ファイルのパスは画面に出さない', () => {
    const m = makeModel();
    for (const t of [updatesTarget(m, 'x', TODAY), findTarget(m, 'x', TODAY), watchTarget(m, 'x'), flowTarget(m, 'x'), unknownViewTarget('x')]) {
      if (t.kind === 'missing') expect(`${t.title}${t.text}`).not.toMatch(new RegExp(Object.values(DATA_FILES).map(p => p.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('|')));
    }
  });
});

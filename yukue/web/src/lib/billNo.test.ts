import { describe, expect, it } from 'vitest';
import { billNo, billNumbersIn, billWords, isBillOf, numberWord } from '../../../shared/billNo.ts';
import { matter, makeModel, update } from '../test/fixtures.ts';
import { data as realData } from '../test/realData.ts';
import { buildModel } from '../data/model.ts';
import { buildMatterIndex } from './matters.ts';
import { modelCorpora } from './search/corpora.ts';
import { searchAll } from './search/engine.ts';
import { fewerWords } from './search/fewer.ts';
import { filterUpdates, listFilter } from './updates.ts';
import { emptyWatch, summarizeWatch } from './watch.ts';

/** 議案の番号（shared/billNo.ts）と、それを使うところ：行に添える番号・ウォッチのまとめ・さがす・動きの一覧 */
const DAY = '2026-12-31';
const words = (text: string): string[] => billNumbersIn(text).map(numberWord);

describe('議案の番号の、呼び名と読み方', () => {
  it('呼び名は、議案のIDから。議案のIDでなければ空', () => {
    expect(['gian:shu-221-14', 'gian:san-222-9', 'gian:kaku-222-8'].map(billNo)).toEqual(['第221回国会・衆議院14号', '第222回国会・参議院9号', '第222回国会・内閣8号']);
    for (const id of ['curated:vat', 'm:fy27', 'gian:shu-221', 'gian:xx-221-1', 'gian:toString-221-1', '']) expect(billNo(id), id).toBe('');
  });

  it('文の中の番号：国会を言っても、言わなくても。衆法・参法・閣法、提出の法案第…号、続けて言った番号', () => {
    for (const t of ['第221回国会・衆議院14号', '第221回国会 衆議院第14号', '221回国会の衆議院14号', '第221回国会 衆法 14号', '第221回特別国会・衆議院議員提出の法案第14号']) expect(words(t), t).toEqual(['第221回国会・衆議院14号']);
    for (const t of ['衆議院14号', '衆院14号', '衆法14号', '衆法第14号', '衆議院議員提出の第14号', '衆議院の法案14号', '「衆議院14号」を見たい']) expect(words(t), t).toEqual(['衆議院14号']);
    for (const t of ['内閣8号', '閣法8号', '閣法 第8号', '内閣提出の法案第8号', '内閣提出の議案8号']) expect(words(t), t).toEqual(['内閣8号']);
    expect(words('衆議院1号と14号、参法9号')).toEqual(['衆議院1号', '衆議院14号', '参議院9号']);
    expect(words('第222回国会・参議院5号と10号')).toEqual(['第222回国会・参議院5号', '第222回国会・参議院10号']);
  });

  it('番号ではないもの', () => {
    for (const t of ['衆議院3号室', '参議院9号会議室', '衆議院第一議員会館3号館', '衆議院予算委員会第14号', '内閣府令第8号', '内閣府8号', '台風14号', '補正予算（第1号）', '令和8年法律第101号', '衆議院14区', '衆議院は14日', '参議院9条']) expect(words(t), t).toEqual([]);
  });

  it('番号の議案か：国会を言っていなければ、どの国会のものでも', () => {
    const [n] = billNumbersIn('衆議院1号');
    const [m] = billNumbersIn('第221回国会・衆議院1号');
    const ids = ['gian:shu-221-1', 'gian:shu-222-1', 'gian:shu-222-11', 'gian:san-222-1', 'curated:kifu'];
    expect(ids.filter(id => isBillOf(n!, id))).toEqual(['gian:shu-221-1', 'gian:shu-222-1']);
    expect(ids.filter(id => isBillOf(m!, id))).toEqual(['gian:shu-221-1']);
  });

  it('さがすことばから、番号を除いた残り', () => {
    expect(billWords('衆議院 港湾')).toBeNull();
    for (const t of ['衆議院１４号', '（第221回国会・衆議院14号）', '衆議院14号の法案', '衆法14号の法律案']) expect(billWords(t)?.rest, t).toBe('');
    for (const t of ['港湾法 衆議院14号', '衆議院14号　港湾法', '港湾法（第221回国会・衆議院14号）', '衆議院14号の「港湾法」']) expect(billWords(t)?.rest, t).toBe('港湾法');
  });

  it('実際のデータ：どの法案の番号も、読めば、その法案1本', () => {
    const ids = realData.matters.items.map(m => m.id).filter(billNo);
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) {
      const said = billNumbersIn(billNo(id));
      expect(said.map(numberWord), id).toEqual([billNo(id)]);
      expect(ids.filter(x => isBillOf(said[0]!, x)), id).toEqual([id]);
    }
  });
});

/** 同じ題の法案3本（1本は、人が書いた動きが、ふだんのことばの題を持つ）と、題の重ならない法案1本 */
const PORT = '港湾法の一部を改正する法律案';
const STEPS = ['国会審議', '成立', '公布', '施行'];
const bill = (id: string, title = PORT, updateIds = [`gian:${id}`]) => matter({ id: `gian:${id}`, title, type: 'law', origin: 'bill', steps: STEPS, cur: 0, summary: '', events: [{ date: '2026-12-04', at: 0, text: '提出' }], updateIds, updatedAt: '2026-12-04' });
const row = (id: string, title = PORT, over = {}) => update({ id, title, type: 'law', sourceId: 'shugiin', summary: '', ministry: '衆議院議員提出の法案', date: '2026-12-04', stage: { steps: STEPS, index: 0, label: '衆議院で審議中' }, ...over });
const model = makeModel({
  matters: { generatedAt: `${DAY}T03:30:00.000Z`, items: [bill('shu-222-1'), bill('shu-222-14'), bill('san-222-9', PORT, ['curated:port']), bill('kaku-222-8', '灯台法の一部を改正する法律案')] },
  updates: {
    generatedAt: `${DAY}T03:30:00.000Z`,
    items: [row('gian:shu-222-1'), row('gian:shu-222-14'), row('curated:port', '船が夜も港に入れるようにする法律案', { originalTitle: PORT, sourceId: 'curated' }), row('gian:kaku-222-8', '灯台法の一部を改正する法律案', { ministry: '内閣提出の法案' }), row('news:1', '台風14号の被害', { type: 'news', ministry: '国土交通省', stage: undefined })]
  }
});

describe('同じ題の法案を、番号で見分ける', () => {
  it('題の重なる法案だけに、番号を添える', () => {
    expect(['gian:shu-222-1', 'gian:shu-222-14', 'gian:san-222-9', 'gian:kaku-222-8', 'curated:port', 'news:1'].map(model.twinNo)).toEqual(['第222回国会・衆議院1号', '第222回国会・衆議院14号', '第222回国会・参議院9号', '', '', '']);
    expect(model.matters.map(model.nameOf).sort()).toEqual([`${PORT}（第222回国会・参議院9号）`, `${PORT}（第222回国会・衆議院14号）`, `${PORT}（第222回国会・衆議院1号）`, '灯台法の一部を改正する法律案'].sort());
  });

  it('案件のファイルを待っているあいだは、動きの題から', () => {
    const { twinNo } = buildMatterIndex([], model.updates, model.upById, { derive: false });
    expect(['gian:shu-222-1', 'gian:shu-222-14', 'gian:kaku-222-8'].map(twinNo)).toEqual(['第222回国会・衆議院1号', '第222回国会・衆議院14号', '']);
  });

  it('実際のデータ：案件の名前は、どれも重ならない', () => {
    const real = buildModel(realData, undefined, Date.parse(`${DAY}T12:00:00+09:00`));
    const names = real.matters.map(real.nameOf);
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
    // 動きの行でも：題と発表元の同じ法案は、番号でちがう
    const rows = real.updates.filter(u => billNo(u.id)).map(u => `${u.title}|${u.ministry}|${real.twinNo(u.id)}`);
    expect(rows.filter((n, i) => rows.indexOf(n) !== i)).toEqual([]);
  });

  it('ウォッチのまとめ（変わったこと・このあと）も、番号を添えた名前で', () => {
    const names = [`${PORT}（第222回国会・衆議院1号）`, '灯台法の一部を改正する法律案'];
    const watch = (seen: string, cur: number) => ({ ...emptyWatch(new Date(seen)), matters: ['gian:shu-222-1', 'gian:kaku-222-8'].map(id => ({ id, cur, step: STEPS[cur], title: '' })) });
    const of = (rows: readonly { of?: string }[]): string[] => rows.map(x => x.of ?? '').sort();
    const s = summarizeWatch(watch('2026-12-01T00:00:00Z', 0), model.watchIndex, model, DAY);
    expect(of(s.changes)).toEqual(names);
    // 変化が無ければ、これからの節目に
    const next = { at: 1, what: '採決', when: '2027年1月', until: '2027-01-31' };
    const later = makeModel({ matters: { generatedAt: `${DAY}T03:30:00.000Z`, items: [bill('shu-222-1'), bill('shu-222-14'), bill('kaku-222-8', '灯台法の一部を改正する法律案')].map(m => ({ ...m, next })) } });
    expect(of(summarizeWatch(watch('2026-12-30T00:00:00Z', 0), later.watchIndex, later, DAY).upcoming)).toEqual(names);
  });
});

describe('番号でさがす', () => {
  const corpora = modelCorpora(model, DAY);
  const found = (q: string): Record<string, string[]> => {
    const { kinds } = searchAll(corpora, q);
    return Object.fromEntries(Object.entries(kinds).filter(([, k]) => k.total).map(([k, v]) => [k, v.hits.map(h => h.id)]));
  };

  it('その番号の法案の、動きと案件だけ。書き方のちがいは気にしない。ほかのことばがあれば、両方に合うもの', () => {
    for (const q of ['衆議院14号', '第222回国会・衆議院14号', '第222回国会 衆議院14号', '衆法１４号', '衆議院14号の法案', '港湾 衆議院14号', '港湾法の一部を改正する法律案（第222回国会・衆議院14号）'])
      expect(found(q), q).toEqual({ updates: ['gian:shu-222-14'], matters: ['gian:shu-222-14'] });
    // 人が書いた動きも、その法案のもの
    expect(found('参法9号')).toEqual({ updates: ['curated:port'], matters: ['gian:san-222-9'] });
    expect(found('閣法第8号')).toEqual({ updates: ['gian:kaku-222-8'], matters: ['gian:kaku-222-8'] });
    for (const q of ['衆議院99号', '第221回国会・衆議院14号', '衆議院14号 灯台', '内閣14号']) expect(found(q), q).toEqual({});
    // 番号ではない数字は、これまでどおり
    expect(found('台風14号')).toEqual({ updates: ['news:1'] });
  });

  it('番号で当たった法案は、同じことばを文に含むだけのものより先。変わることを1つずつ出す動きでは、まとめの1行だけ', () => {
    const change = (name: string) => ({ name, to: '変える', checked: DAY });
    const port = model.upById.get('curated:port')!;
    const more = makeModel({
      matters: model.data.matters,
      updates: { ...model.data.updates, items: [...model.data.updates.items.filter(u => u !== port), { ...port, changes: [change('夜の入港'), change('昼の入港')] }, row('news:2', '参議院9号の審議のようす', { type: 'news', stage: undefined, date: DAY })] }
    });
    const { kinds } = searchAll(modelCorpora(more, DAY), '参議院9号');
    expect(kinds.updates!.hits.map(h => [h.id, h.exact])).toEqual([['curated:port', true], ['news:2', false]]);
    expect(kinds.matters!.hits.map(h => [h.id, h.exact])).toEqual([['gian:san-222-9', true]]);
  });

  it('行に番号が出ていなければ、番号で当たったことを見せる', () => {
    const say = (q: string): [string, string | undefined][] => Object.values(searchAll(corpora, q).kinds).flatMap(k => k.hits.map((h): [string, string | undefined] => [h.context, h.excerpt]));
    expect(say('衆議院14号')).toEqual([['衆議院議員提出の法案 ・ 第222回国会・衆議院14号', undefined], ['第222回国会・衆議院14号', undefined]]);
    expect(say('参議院9号')).toEqual([['衆議院議員提出の法案', '議案の番号：第222回国会・参議院9号'], ['第222回国会・参議院9号', undefined]]);
    expect(say('内閣8号').map(([, x]) => x)).toEqual(['議案の番号：第222回国会・内閣8号', '議案の番号：第222回国会・内閣8号']);
    expect(say('参議院9号 港湾')[0]![1]).toBe(`議案の番号：第222回国会・参議院9号 ／ 正式な名前：${PORT}`);
  });

  it('見つからないときに、減らすと見つかることばにも', () => {
    expect(fewerWords('衆議院14号 灯台', corpora)?.tries.map(t => t.text)).toEqual(['灯台', '衆議院14号']);
    // ことばが多いとき（1つだけが無いものを、まとめて数える）
    expect(fewerWords('港湾 一部 改正 衆議院14号 星', corpora)).toEqual({ drop: true, tries: [{ text: '港湾 一部 改正 衆議院14号', hits: 2 }] });
  });

  it('動きの一覧でも。人が書いた動きは、案件のIDを引いて', () => {
    const list = (upQuery: string, over = {}): string[] => filterUpdates(model.updates, listFilter({ upType: 'all', upTheme: 'all', upQuery, upAll: false, ...over }, model)).map(u => u.id);
    for (const q of ['衆議院14号', '第222回国会・衆議院14号', '港湾 衆法14号']) expect(list(q), q).toEqual(['gian:shu-222-14']);
    expect(list('衆議院14号 灯台')).toEqual([]);
    expect(list('参議院9号')).toEqual(['curated:port']);
    expect(list('参議院9号', { upType: 'tax' })).toEqual([]);
    expect(list('衆議院99号')).toEqual([]);
    expect(list('台風14号')).toEqual(['news:1']);
  });
});

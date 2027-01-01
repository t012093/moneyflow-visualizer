import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PREFS } from '../content.ts';
import files from '../data/files.json';
import { cleanJGrants, cleanMatters, cleanPrograms, cleanUpdates, isBudget, type AppData } from '../data/load.ts';
import { buildModel } from '../data/model.ts';
import type { JGrant } from '../types.ts';
import { WATCH_PHRASES } from '../test/watchPhrases.ts';
import {
  cleanCondition,
  condGap,
  condIdOf,
  dropWords,
  gapNote,
  hitsOf,
  isSavable,
  readCond,
  standPhrase,
  wordGroupFacts,
  wordMisses,
  wordMissesOf,
  wordMissText,
  wordMissWholeText,
  wordsOffCount,
  wordSets,
  type Condition
} from './watch.ts';

/**
 * 実際のデータ（yukue/data）で、待ち受けの条件に合うものの数を確かめる。
 * 数は、readCond と hitsOf を通さずに、手で書いた条件の形から、候補を1件ずつ見て数えたもの（総当たり）とくらべる。
 * データが集め直されると数は変わるので、数そのものは書かない（総当たりとの一致と、データによらない決まりを見る）
 */
const dataFile = (p: string): string => fileURLToPath(new URL(`../../../data/${p}`, import.meta.url));
const read = (p: string): unknown => JSON.parse(readFileSync(dataFile(p), 'utf8'));
const budget = read(files.budget);
if (!isBudget(budget)) throw new Error('予算のファイルが読めません');
const data: AppData = {
  budget,
  updates: cleanUpdates(read(files.updates)) ?? { generatedAt: '', items: [] },
  programs: cleanPrograms(read(files.programs)) ?? [],
  briefing: null,
  calendar: [],
  jgrants: cleanJGrants(read(files.jgrants)) ?? { generatedAt: '', items: [] },
  run: null,
  matters: cleanMatters(read(files.matters)) ?? { generatedAt: '', items: [] },
  missing: [],
  waiting: []
};
const model = buildModel(data);
const index = model.watchIndex;
const TODAY = '2026-12-04';
const count = (c: Condition): number => hitsOf(c, index, TODAY, model.themeName).length;

/** 手で書いた条件の形（ことばは組ごと：組のどれも題に要り、組の中はどれか1つ） */
interface Shape {
  kind: string[];
  words: string[][];
  aud: string[];
  area: string[];
}
const shape = (s: Partial<Shape>): Shape => ({ kind: [], words: [], aud: [], area: ['全国'], ...s });
const SUBSIDY = '補助金・助成金';
/** 対象のことばと、制度に書かれた対象 */
const AUD_OF: Record<string, readonly string[]> = { 個人: ['person', 'family'], 事業者: ['biz'], NPO: ['npo'], 自治体: ['local'] };

/**
 * 総当たりで数える。Jグランツは締切がきょうより前でないもの、人が整えた制度は受付が終わっていないもの。種類を言えばその種類だけ（言わなければ、政策の動きは補助金と制度だけ）。
 * ことばは、全角・半角と大文字・小文字をそろえた題と、正式な名前（法律の名前など）で。対象は、対象が書かれているものだけ外す。
 * 地域は、Jグランツの対象地域に「全国」か、言った都道府県があるもの（地域を問わなければ見ない）
 */
function brute(s: Shape): number {
  const norm = (x: string): string => x.normalize('NFKC').toUpperCase();
  const want = s.aud.flatMap(a => AUD_OF[a] ?? []);
  let n = 0;
  for (const c of index.candidates) {
    if (c.src === 'jgrant' && c.end !== null && c.end < TODAY) continue;
    if (c.src === 'program' && c.prog?.status === 'closed') continue;
    if (s.kind.length ? !s.kind.includes(c.kind) : c.src === 'update' && c.kind !== SUBSIDY && c.kind !== '制度') continue;
    const title = norm(`${c.title}\n${c.formal ?? ''}`);
    if (!s.words.every(g => g.some(w => title.includes(norm(w))))) continue;
    if (want.length && c.aud && !c.aud.some(a => want.includes(a))) continue;
    if (c.area !== null && s.area.length) {
      const area = c.area;
      const parts = area.split(/[/／、,，]/).map(x => x.trim());
      if (!parts.includes('全国') && !s.area.some(p => p !== '全国' && area.includes(p))) continue;
    }
    n++;
  }
  return n;
}

/** 形を、順番を気にせずにくらべる形にする */
const sortShape = (s: Shape): Shape => ({
  kind: [...s.kind].sort(),
  words: s.words.map(g => [...g].sort()).sort((a, b) => a.join().localeCompare(b.join())),
  aud: [...s.aud].sort(),
  area: [...s.area].sort()
});
const shapeOf = (c: Condition): Shape => sortShape({ kind: c.kind, words: wordSets(c), aud: c.aud, area: c.area });

/** 全体の見直しで確かめた言い方と、その形 */
const PHRASES: readonly (readonly [string, Shape])[] = [
  ['法律と税', shape({ kind: ['法律', '税'] })],
  ['給付と税', shape({ kind: ['給付', '税'] })],
  ['補助金と給付', shape({ kind: [SUBSIDY, '給付'] })],
  ['補助金と給付と法律と税', shape({ kind: [SUBSIDY, '給付', '法律', '税'] })],
  ['補助金', shape({ kind: [SUBSIDY] })],
  ['全国の補助金', shape({ kind: [SUBSIDY] })],
  ['建築 DX', shape({ words: [['建築'], ['DX']] })],
  ['建築　DXの補助金', shape({ kind: [SUBSIDY], words: [['建築'], ['DX']] })],
  ['建築のDXの補助金', shape({ kind: [SUBSIDY], words: [['建築'], ['DX']] })],
  ['脱炭素 建築 補助金', shape({ kind: [SUBSIDY], words: [['建築'], ['脱炭素']] })],
  ['AI 半導体', shape({ words: [['AI'], ['半導体']] })],
  ['AI', shape({ words: [['AI']] })],
  ['半導体', shape({ words: [['半導体']] })],
  ['省エネか再エネの補助金', shape({ kind: [SUBSIDY], words: [['再エネ', '省エネ']] })],
  ['省エネと再エネの補助金', shape({ kind: [SUBSIDY], words: [['再エネ', '省エネ']] })],
  ['省エネや再エネの補助金', shape({ kind: [SUBSIDY], words: [['再エネ', '省エネ']] })],
  ['DXと脱炭素の補助金', shape({ kind: [SUBSIDY], words: [['DX', '脱炭素']] })],
  ['「建築 DX」', shape({ words: [['建築 DX']] })],
  ['東京都の省エネの補助金', shape({ kind: [SUBSIDY], words: [['省エネ']], area: ['東京都'] })],
  ['東京都と大阪府の補助金', shape({ kind: [SUBSIDY], area: ['大阪府', '東京都'] })],
  ['地域を問わない補助金', shape({ kind: [SUBSIDY], area: [] })],
  ['個人の給付', shape({ kind: ['給付'], aud: ['個人'] })],
  ['事業者向けの補助金', shape({ kind: [SUBSIDY], aud: ['事業者'] })],
  ['NPO向けの助成金', shape({ kind: [SUBSIDY], aud: ['NPO'] })],
  // 何も言っていない添えことばと、だれが使うかを言う言い方
  ['受付中の補助金', shape({ kind: [SUBSIDY] })],
  ['補助金の公募', shape({ kind: [SUBSIDY] })],
  ['中小企業が使える補助金', shape({ kind: [SUBSIDY], aud: ['事業者'] })],
  ['個人がもらえる給付', shape({ kind: ['給付'], aud: ['個人'] })],
  ['AIを活用した補助金', shape({ kind: [SUBSIDY], words: [['AI']] })],
  // 名前にじかに付いた種類をはずしたあとの「と」は、並べるつなぎ（名前の中の「事業」は対象としても読む）
  ['IT導入補助金と事業再構築補助金', shape({ kind: [SUBSIDY], words: [['IT導入', '事業再構築']], aud: ['事業者'] })],
  // 第3回の検証で確かめた言い方：並べるつなぎ「または」「および」、種類の後ろの「など」「情報」「公募」「等」
  ['給付', shape({ kind: ['給付'] })],
  ['法律または税', shape({ kind: ['法律', '税'] })],
  ['補助金または助成金', shape({ kind: [SUBSIDY] })],
  ['補助金および給付', shape({ kind: [SUBSIDY, '給付'] })],
  ['給付金および手当', shape({ kind: ['給付'] })],
  ['補助金など', shape({ kind: [SUBSIDY] })],
  ['補助金・助成金など', shape({ kind: [SUBSIDY] })],
  ['補助金や助成金など', shape({ kind: [SUBSIDY] })],
  ['補助金情報', shape({ kind: [SUBSIDY] })],
  ['最新の補助金情報', shape({ kind: [SUBSIDY] })],
  ['補助金一覧', shape({ kind: [SUBSIDY] })],
  ['補助金等', shape({ kind: [SUBSIDY] })],
  ['補助金公募', shape({ kind: [SUBSIDY] })],
  ['補助金募集', shape({ kind: [SUBSIDY] })],
  ['助成金情報', shape({ kind: [SUBSIDY] })],
  ['給付金情報', shape({ kind: ['給付'] })],
  // 対象を並べたもの・種類にじかに付けたもの（対象だけで、ことばにはしない）
  ['中小企業向けの補助金', shape({ kind: [SUBSIDY], aud: ['事業者'] })],
  ['中小企業向けの補助金など', shape({ kind: [SUBSIDY], aud: ['事業者'] })],
  ['中小企業またはNPO向けの補助金', shape({ kind: [SUBSIDY], aud: ['NPO', '事業者'] })],
  ['中小企業および自治体向けの補助金', shape({ kind: [SUBSIDY], aud: ['事業者', '自治体'] })],
  ['中小企業補助金', shape({ kind: [SUBSIDY], aud: ['事業者'] })],
  ['事業者補助金', shape({ kind: [SUBSIDY], aud: ['事業者'] })],
  ['自治体補助金', shape({ kind: [SUBSIDY], aud: ['自治体'] })],
  ['自治体向けの補助金', shape({ kind: [SUBSIDY], aud: ['自治体'] })],
  ['NPO助成金', shape({ kind: [SUBSIDY], aud: ['NPO'] })],
  ['東京都の中小企業補助金', shape({ kind: [SUBSIDY], aud: ['事業者'], area: ['東京都'] })],
  ['東京都の中小企業向けの補助金', shape({ kind: [SUBSIDY], aud: ['事業者'], area: ['東京都'] })],
  // 「全国」は、対象のあとでも種類のあとでも地域
  ['中小企業向けの全国の補助金', shape({ kind: [SUBSIDY], aud: ['事業者'] })],
  ['事業者向けの全国の補助金', shape({ kind: [SUBSIDY], aud: ['事業者'] })],
  ['NPO向けの全国の助成金', shape({ kind: [SUBSIDY], aud: ['NPO'] })],
  ['補助金の全国', shape({ kind: [SUBSIDY] })],
  // 対象の「個人」、かなで書いたことば（「こども」のあとの「と」「の」は、つなぎ）
  ['個人向けの補助金', shape({ kind: [SUBSIDY], aud: ['個人'] })],
  ['個人か事業者の給付', shape({ kind: ['給付'], aud: ['個人', '事業者'] })],
  ['こどもと若者の補助金', shape({ kind: [SUBSIDY], words: [['こども', '若者']] })],
  ['こどもの教育の補助金', shape({ kind: [SUBSIDY], words: [['こども'], ['教育']] })],
  // 第4回の検証で確かめた言い方：対象・地域のあとの「でも」「は」「なら」「だけが」と、使える・申請できる・受けられる・もらえる・対象の
  ['中小企業でも使える補助金', shape({ kind: [SUBSIDY], aud: ['事業者'] })],
  ['中小企業は使える補助金', shape({ kind: [SUBSIDY], aud: ['事業者'] })],
  ['中小企業なら使える補助金', shape({ kind: [SUBSIDY], aud: ['事業者'] })],
  ['中小企業だけが使える補助金', shape({ kind: [SUBSIDY], aud: ['事業者'] })],
  ['中小企業でも対象の補助金', shape({ kind: [SUBSIDY], aud: ['事業者'] })],
  ['個人事業主でも使える補助金', shape({ kind: [SUBSIDY], aud: ['事業者'] })],
  ['自治体でも使える補助金', shape({ kind: [SUBSIDY], aud: ['自治体'] })],
  ['自治体でも申請できる補助金', shape({ kind: [SUBSIDY], aud: ['自治体'] })],
  ['NPOでも使える助成金', shape({ kind: [SUBSIDY], aud: ['NPO'] })],
  ['NPOでも申請できる助成金', shape({ kind: [SUBSIDY], aud: ['NPO'] })],
  ['個人でも使える補助金', shape({ kind: [SUBSIDY], aud: ['個人'] })],
  ['個人でも受けられる給付', shape({ kind: ['給付'], aud: ['個人'] })],
  ['個人でももらえる給付金', shape({ kind: ['給付'], aud: ['個人'] })],
  ['全国どこでも使える補助金', shape({ kind: [SUBSIDY] })],
  ['誰でも使える補助金', shape({ kind: [SUBSIDY] })],
  ['東京都でも大阪府でも使える補助金', shape({ kind: [SUBSIDY], area: ['大阪府', '東京都'] })],
  // 「企業」は対象の事業者。対象と並べた、対象でないことば（法人・団体・農家・学生・大学）は、ことばのまま
  ['企業向けの補助金', shape({ kind: [SUBSIDY], aud: ['事業者'] })],
  ['自治体や企業向けの補助金', shape({ kind: [SUBSIDY], aud: ['事業者', '自治体'] })],
  ['法人や個人の補助金', shape({ kind: [SUBSIDY], aud: ['個人'], words: [['法人']] })],
  ['NPOや団体向けの助成金', shape({ kind: [SUBSIDY], aud: ['NPO'], words: [['団体']] })],
  ['中小企業や農家向けの補助金', shape({ kind: [SUBSIDY], aud: ['事業者'], words: [['農家']] })],
  ['個人や学生向けの給付', shape({ kind: ['給付'], aud: ['個人'], words: [['学生']] })],
  ['自治体と大学向けの補助金', shape({ kind: [SUBSIDY], aud: ['自治体'], words: [['大学']] })],
  // 英字1文字どうしのあいだの「&」、位取りの「,」、数字のあいだの「/」は、ことばの一部。ほかの「&」「,」「/」は、並べたもの（どれか1つ）
  ['R&D', shape({ words: [['R&D']] })],
  ['R&Dの補助金', shape({ kind: [SUBSIDY], words: [['R&D']] })],
  ['R & Dの補助金', shape({ kind: [SUBSIDY], words: [['R&D']] })],
  ['M&A', shape({ words: [['M&A']] })],
  ['事業承継・M&A補助金', shape({ kind: [SUBSIDY], aud: ['事業者'], words: [['事業承継・M&A']] })],
  ['1,000万円以下の補助金', shape({ kind: [SUBSIDY], words: [['1,000万円以下']] })],
  ['補助率1/2の補助金', shape({ kind: [SUBSIDY], words: [['補助率1/2']] })],
  ['AI/DXの補助金', shape({ kind: [SUBSIDY], words: [['AI', 'DX']] })],
  ['GX/DXの補助金', shape({ kind: [SUBSIDY], words: [['GX', 'DX']] })],
  ['AI,DX,GXの補助金', shape({ kind: [SUBSIDY], words: [['AI', 'DX', 'GX']] })],
  ['AI&DXの補助金', shape({ kind: [SUBSIDY], words: [['AI', 'DX']] })],
  ['令和8,9年度の補助金', shape({ kind: [SUBSIDY], words: [['令和8', '9年度']] })],
  // つなぎのことばの前後の空白は、つなぎの一部（片側だけでも）
  ['AI, DXの補助金', shape({ kind: [SUBSIDY], words: [['AI', 'DX']] })],
  ['AI & DX の補助金', shape({ kind: [SUBSIDY], words: [['AI', 'DX']] })],
  ['AI とDXの補助金', shape({ kind: [SUBSIDY], words: [['AI', 'DX']] })],
  ['AIと DXの補助金', shape({ kind: [SUBSIDY], words: [['AI', 'DX']] })],
  ['令和8, 9年度の補助金', shape({ kind: [SUBSIDY], words: [['令和8', '9年度']] })],
  ['建築 または DX の補助金', shape({ kind: [SUBSIDY], words: [['建築', 'DX']] })],
  ['再エネ と 脱炭素 の補助金', shape({ kind: [SUBSIDY], words: [['再エネ', '脱炭素']] })],
  ['再エネ と脱炭素の補助金', shape({ kind: [SUBSIDY], words: [['再エネ', '脱炭素']] })],
  // ことばの後ろの「等」、種類の後ろの「まとめ」「制度」、並べるつなぎ「もしくは」「あるいは」
  ['AI等の補助金', shape({ kind: [SUBSIDY], words: [['AI']] })],
  ['AIなどの補助金', shape({ kind: [SUBSIDY], words: [['AI']] })],
  ['建築等の法律', shape({ kind: ['法律'], words: [['建築']] })],
  ['補助金まとめ', shape({ kind: [SUBSIDY] })],
  ['補助金のまとめ', shape({ kind: [SUBSIDY] })],
  ['補助金制度', shape({ kind: [SUBSIDY] })],
  ['助成制度', shape({ kind: [SUBSIDY] })],
  ['給付金制度', shape({ kind: ['給付'] })],
  ['補助金もしくは助成金', shape({ kind: [SUBSIDY] })],
  ['補助金あるいは給付', shape({ kind: [SUBSIDY, '給付'] })],
  ['建築もしくはDXの補助金', shape({ kind: [SUBSIDY], words: [['DX', '建築']] })],
  ['建築とDXの補助金', shape({ kind: [SUBSIDY], words: [['DX', '建築']] })]
];

describe('実際のデータで、待ち受けの条件に合うものの数', () => {
  const n = new Map(PHRASES.map(([p]) => [p, count(readCond(standPhrase(p) || p))]));

  it('言い方を読んだ形は手で書いた形のとおりで、合う数は、その形から総当たりで数えた数と同じ', () => {
    for (const [p, s] of PHRASES) {
      const c = readCond(standPhrase(p) || p);
      expect(shapeOf(c), p).toEqual(sortShape(s));
      expect(n.get(p), p).toBe(brute(s));
    }
    // 総当たりが何かを数えている（どれも0件ではない）
    expect(Math.max(...n.values())).toBeGreaterThan(0);
  });

  it('データによらない決まり：種類を並べると足し算、「か」は「と」と同じ、「全国の」は言わないのと同じ、空白は「の」と同じ', () => {
    expect(n.get('補助金と給付と法律と税')).toBe(n.get('補助金と給付')! + n.get('法律と税')!);
    expect(n.get('省エネか再エネの補助金')).toBe(n.get('省エネと再エネの補助金'));
    expect(n.get('全国の補助金')).toBe(n.get('補助金'));
    expect(n.get('受付中の補助金')).toBe(n.get('補助金'));
    expect(n.get('補助金の公募')).toBe(n.get('補助金'));
    expect(n.get('建築　DXの補助金')).toBe(n.get('建築のDXの補助金'));
    expect(n.get('建築 DX')).toBeGreaterThanOrEqual(n.get('建築のDXの補助金')!);
    expect(n.get('AI 半導体')).toBeLessThanOrEqual(Math.min(n.get('AI')!, n.get('半導体')!));
  });

  it('データによらない決まり：並べるつなぎは、空白が有っても無くても、片側だけでも、「&」「,」「/」「と」で同じ数', () => {
    for (const p of ['AI&DXの補助金', 'AI & DX の補助金', 'AI, DXの補助金', 'AI とDXの補助金', 'AIと DXの補助金']) expect(n.get(p), p).toBe(n.get('AI/DXの補助金'));
    expect(n.get('令和8, 9年度の補助金')).toBe(n.get('令和8,9年度の補助金'));
    expect(n.get('再エネ と脱炭素の補助金')).toBe(n.get('再エネ と 脱炭素 の補助金'));
    expect(n.get('R & Dの補助金')).toBe(n.get('R&Dの補助金'));
  });

  it('データによらない決まり：「または」「および」は「と」と同じ。種類の後ろの「など」「情報」「公募」「等」と「全国」は、言わないのと同じ', () => {
    expect(n.get('法律または税')).toBe(n.get('法律と税'));
    expect(n.get('補助金および給付')).toBe(n.get('補助金と給付'));
    expect(n.get('給付金および手当')).toBe(n.get('給付'));
    expect(n.get('給付金情報')).toBe(n.get('給付'));
    for (const p of ['補助金または助成金', '補助金など', '補助金・助成金など', '補助金や助成金など', '補助金情報', '最新の補助金情報', '補助金一覧', '補助金等', '補助金公募', '補助金募集', '助成金情報', '補助金の全国']) {
      expect(n.get(p), p).toBe(n.get('補助金'));
    }
  });

  it('データによらない決まり：種類にじかに付けた対象は「…向けの」と同じ。対象を並べると、どちらかの対象のもの', () => {
    for (const p of ['中小企業補助金', '事業者補助金', '中小企業向けの補助金など', '中小企業向けの全国の補助金', '事業者向けの全国の補助金']) {
      expect(n.get(p), p).toBe(n.get('中小企業向けの補助金'));
    }
    expect(n.get('自治体補助金')).toBe(n.get('自治体向けの補助金'));
    expect(n.get('NPO助成金')).toBe(n.get('NPO向けの助成金'));
    expect(n.get('NPO向けの全国の助成金')).toBe(n.get('NPO向けの助成金'));
    expect(n.get('東京都の中小企業補助金')).toBe(n.get('東京都の中小企業向けの補助金'));
    expect(n.get('中小企業またはNPO向けの補助金')).toBeGreaterThanOrEqual(Math.max(n.get('中小企業向けの補助金')!, n.get('NPO向けの助成金')!));
    expect(n.get('中小企業および自治体向けの補助金')).toBeGreaterThanOrEqual(Math.max(n.get('中小企業向けの補助金')!, n.get('自治体向けの補助金')!));
    // 対象「個人」は、事業者だけのものを外す（言わないときより少ないか同じ）
    expect(n.get('個人向けの補助金')).toBeLessThanOrEqual(n.get('補助金')!);
    expect(n.get('こどもと若者の補助金')).toBeGreaterThanOrEqual(n.get('こどもの教育の補助金')!);
  });
});

describe('実際のデータで、第4回の言い方', () => {
  const n = (p: string): number => count(readCond(standPhrase(p) || p));

  it('データによらない決まり：対象・地域のあとの「でも」「は」「なら」「だけが」と「…使える」は、「…向けの」と同じ。「どこでも」「誰でも」は何も言っていない', () => {
    for (const p of ['中小企業でも使える補助金', '中小企業は使える補助金', '中小企業なら使える補助金', '中小企業だけが使える補助金', '中小企業でも対象の補助金', '個人事業主でも使える補助金', '企業向けの補助金']) {
      expect(n(p), p).toBe(n('中小企業向けの補助金'));
    }
    for (const p of ['NPOでも使える助成金', 'NPOでも申請できる助成金']) expect(n(p), p).toBe(n('NPO向けの助成金'));
    for (const p of ['自治体でも使える補助金', '自治体でも申請できる補助金']) expect(n(p), p).toBe(n('自治体向けの補助金'));
    expect(n('個人でも使える補助金')).toBe(n('個人向けの補助金'));
    for (const p of ['個人でも受けられる給付', '個人でももらえる給付金']) expect(n(p), p).toBe(n('個人の給付'));
    for (const p of ['全国どこでも使える補助金', '誰でも使える補助金']) expect(n(p), p).toBe(n('補助金'));
    expect(n('東京都でも大阪府でも使える補助金')).toBe(n('東京都と大阪府の補助金'));
    // 「企業」を対象と並べると、どちらかの対象のもの（並べないときより多いか同じ）
    expect(n('自治体や企業向けの補助金')).toBeGreaterThanOrEqual(Math.max(n('自治体向けの補助金'), n('中小企業向けの補助金')));
  });

  it('データによらない決まり：「等」は「など」と同じ。種類の後ろの「まとめ」「制度」は言わないのと同じ。「もしくは」「あるいは」は「と」と同じ', () => {
    expect(n('AI等の補助金')).toBe(n('AIなどの補助金'));
    for (const p of ['補助金まとめ', '補助金のまとめ', '補助金制度', '助成制度', '補助金もしくは助成金']) expect(n(p), p).toBe(n('補助金'));
    expect(n('給付金制度')).toBe(n('給付'));
    expect(n('補助金あるいは給付')).toBe(n('補助金と給付'));
    expect(n('建築もしくはDXの補助金')).toBe(n('建築とDXの補助金'));
    expect(n('建築もしくはDXの補助金')).toBeGreaterThanOrEqual(n('建築のDXの補助金'));
  });

  it('対象と並べた対象でないことばは、ことばのまま。そのことばをはずした数は、対象だけの数。何にも合わなければ、見張りの行がそのことばと数を言う', () => {
    const pairs: readonly (readonly [string, string, string])[] = [
      ['法人や個人の補助金', '法人', '個人向けの補助金'],
      ['NPOや団体向けの助成金', '団体', 'NPO向けの助成金'],
      ['中小企業や農家向けの補助金', '農家', '中小企業向けの補助金'],
      ['個人や学生向けの給付', '学生', '個人の給付'],
      ['自治体と大学向けの補助金', '大学', '自治体向けの補助金']
    ];
    // 索引ごとに確かめ、見張りの行を見た数（並べた言い方に合うものが無く、対象だけなら合うものがあった数）を返す
    const pairsIn = (idx: typeof index): number => {
      const cnt = (c: Condition): number => hitsOf(c, idx, TODAY, model.themeName).length;
      const nn = (p: string): number => cnt(readCond(standPhrase(p) || p));
      let shown = 0;
      for (const [p, word, alone] of pairs) {
        const c = readCond(p);
        const facts = wordGroupFacts(c, idx, TODAY, model.themeName);
        expect(facts.map(f => f.words), p).toEqual([[word]]);
        expect(facts[0]!.rest, p).toBe(nn(alone));
        expect(cnt(dropWords(c, [word])), p).toBe(nn(alone));
        // 並べたときより狭い（どちらも要る）
        expect(nn(p), p).toBeLessThanOrEqual(nn(alone));
        if (nn(p) === 0 && nn(alone) > 0) {
          const m = wordMisses(facts);
          expect(m.shown.map(f => f.words), p).toEqual([[word]]);
          expect(wordMissText(m.shown[0]!), p).toContain(`${nn(alone)}件`);
          expect(wordMissText(m.shown[0]!), p).toContain(`「${word}」`);
          shown++;
        }
      }
      return shown;
    };
    let shown = pairsIn(index);
    if (!shown) {
      // その日のデータで、どの言い方も、対象だけの条件にも合うものが無かった（または並べたことばの題があった）ときは、見張りの行を見ないまま通る。
      // そのときは、受付中のJグランツの補助金を1つ足した索引で見る（Jグランツの補助金は対象を書かないので、どの対象だけの数にも入る。
      // 題は、並べたことばのどれも含まない）
      const g: JGrant = { id: 'synpairs', title: '確かめ用の公募 第1回受付締切', area: '全国', maxAmount: null, start: '2026-11-04', end: '2027-01-29', employees: null, url: 'https://www.jgrants-portal.go.jp/subsidy/synpairs' };
      expect(pairs.some(([, word]) => g.title.includes(word))).toBe(false);
      shown = pairsIn(buildModel({ ...data, jgrants: { ...data.jgrants, items: [...data.jgrants.items, g] } }).watchIndex);
    }
    // 少なくとも1つの言い方で、見張りの行を見ている
    expect(shown).toBeGreaterThan(0);
  });

  it('決まりの外の言い方が残したことばは、どの題にも無ければ、見張りの行で、はずしたときの数とともに言う（総当たりの数）', () => {
    // 合うものが無いことばだけを足した条件：はずした数は、ことばの無い条件を総当たりで数えた数。
    // ことばは、いまのデータのどの題にも無いものを、言い方ごとの候補のはじめからえらぶ（データが集め直されると、題に出てくることばは変わる。
    // 「蓄電池」は、2026年12月15日の収集で、Jグランツの公募の題に入った）
    const norm = (x: string): string => x.normalize('NFKC').toUpperCase();
    const titles = index.candidates.filter(c => !(c.src === 'jgrant' && c.end !== null && c.end < TODAY)).map(c => norm(c.title));
    const forms: readonly (readonly [(word: string) => string, readonly string[]])[] = [
      [w => `${w}なら使える補助金`, ['蓄電池', '万年筆', '盆栽', '砂時計']],
      [w => `${w}の補助金`, ['公募型', '抽選型', '先着型']],
      [w => `補助金の${w}`, ['募集要項', '記入例', '早見表']]
    ];
    const rest = shape({ kind: [SUBSIDY] });
    for (const [form, words] of forms) {
      const word = words.find(w => !titles.some(t => t.includes(norm(w))));
      if (!word) throw new Error(`候補のことばが、どれも、いまのデータの題にあります：${words.join('・')}（題に無いことばを、候補に足してください）`);
      const p = form(word);
      const c = readCond(p);
      expect(wordSets(c), p).toEqual([[word]]);
      expect(count(c), p).toBe(0);
      const m = wordMisses(wordGroupFacts(c, index, TODAY, model.themeName));
      expect(m.shown.length, p).toBe(1);
      expect(m.shown[0]!.seen, p).toBe(false);
      expect(m.shown[0]!.rest, p).toBe(brute(rest));
      expect(wordMissText(m.shown[0]!), p).toBe(`題に「${word}」があるものは、いまはありません（ほかの条件に合うものは${brute(rest)}件）`);
    }
  });

  it('どのことばも題にはあるのに、1つずつはずしても合うものが出ない条件は、ことばをどれもはずした数を言う（総当たりの数）', () => {
    const norm = (x: string): string => x.normalize('NFKC').toUpperCase();
    const titles = index.candidates.filter(c => !(c.src === 'jgrant' && c.end !== null && c.end < TODAY)).map(c => norm(c.title));
    // 題によく出ることば。種類ごとに、「どこかの題にはあるが、その種類の題には無い」ものを、データからえらぶ（データが集め直されても、えらび直す）
    const vocab = ['法律案', '意見募集', '検討会', '審議会', '税制', '補助金', '公募', '助成', '給付金', '手当', '改正', '報告書', '省令', '予算', '住宅', '高齢者', '介護', '教育', '観光', '農業', '防災', '医療'];
    let found = 0;
    for (const kind of [SUBSIDY, '給付', '法律', '税']) {
      const base = brute(shape({ kind: [kind] }));
      if (!base) continue;
      const away = vocab.filter(w => titles.some(t => t.includes(norm(w))) && brute(shape({ kind: [kind], words: [[w]] })) === 0);
      for (let i = 0; i + 1 < away.length && i < 6; i += 2) {
        const a = away[i]!;
        const b = away[i + 1]!;
        const c = cleanCondition({ id: 'x', q: `${kind}：${a}と${b}`, kind: [kind], words: [a, b], group: [0, 1], aud: [], theme: [], area: ['全国'] });
        if (!c) throw new Error(`条件が作れません：${kind} ${a} ${b}`);
        const at = `${kind}：${a}・${b}`;
        expect(wordSets(c), at).toEqual([[a], [b]]);
        expect(count(c), at).toBe(0);
        // どちらの組も題にはあり、1つはずしても0件：組ごとの行は無い
        expect(wordGroupFacts(c, index, TODAY, model.themeName), at).toEqual([
          { words: [a], seen: true, rest: 0 },
          { words: [b], seen: true, rest: 0 }
        ]);
        const m = wordMissesOf(c, index, TODAY, model.themeName);
        expect(m, at).toEqual({ shown: [], more: 0, whole: { words: [a, b], rest: base } });
        expect(wordMissWholeText(m.whole!.rest), at).toBe(`ことばのほかの条件に合う${base}件に、ことばがどれも題にあるものはありません`);
        // 行のボタン（ことばを全部はずす）のあとの数は、その行の数
        expect(count(dropWords(c, m.whole!.words)), at).toBe(base);
        found++;
      }
    }
    // いまのデータに、そういう組み合わせが実際にある
    expect(found).toBeGreaterThan(0);
  });

  it('ことばをどれもはずす行の決まり（総当たり）：組が2つ以上で、どの組を1つはずしても0件、ことばをどれもはずすと1件以上のときだけ出る。数は、ことばの無い条件の総当たりの数。札と下書きで同じ', () => {
    const vocab = ['法律案', '意見募集', '検討会', '税制', '改正', '報告書', '住宅', '高齢者', '介護', '観光', '防災', '医療', '商法', '宅配便', '省エネ', 'AI', 'DX', '蓄電池', '水素', '建築'];
    const phrases: string[] = [];
    for (const a of vocab) for (const b of vocab) if (a !== b) for (const k of ['の補助金', 'の給付', '']) phrases.push(`${a}の${b}${k}`);
    // 組が3つ（組の中を「か」でつないだものも）
    for (let i = 0; i + 2 < vocab.length; i++) phrases.push(`${vocab[i]}の${vocab[i + 1]}の${vocab[i + 2]}の補助金`, `${vocab[i]}か${vocab[i + 1]}の${vocab[i + 2]}の補助金`);
    const key = (c: Condition): string => JSON.stringify([c.kind, wordSets(c), c.aud, c.theme, c.area]);
    let whole = 0;
    let three = 0;
    let beside = 0;
    for (const q of phrases) {
      const c = readCond(q);
      if (!c.words.length || !isSavable(c) || count(c) > 0) continue;
      const facts = wordGroupFacts(c, index, TODAY, model.themeName);
      const draft = wordMissesOf(c, index, TODAY, model.themeName);
      const card = wordMissesOf(c, index, TODAY, model.themeName, true);
      const none = dropWords(c, c.words);
      const off = wordsOffCount(c, index, TODAY, model.themeName);
      // 行の数は、ことばの無い条件（種類・対象・地域だけ）を、総当たりで数えた数。ことばのほかに条件が無ければ、数は無い
      expect(off, q).toBe(isSavable(none) ? brute(shape({ kind: none.kind, aud: none.aud, area: none.area })) : null);
      // 札（はずせる組だけ）と下書きで、同じ行
      expect(card.whole, q).toEqual(draft.whole);
      // 出るのは、決まりのとおりのときだけ
      expect(!!draft.whole, q).toBe(wordSets(c).length >= 2 && !!off && facts.every(f => !f.rest));
      if (!draft.whole) continue;
      whole++;
      if (wordSets(c).length >= 3) three++;
      if (draft.shown.length) beside++;
      // ボタンのあとは、ことばの無い条件そのもの（保存できる）。合う数は、行の数
      const next = dropWords(c, draft.whole.words);
      expect(isSavable(next), q).toBe(true);
      expect(key(next), q).toBe(key(none));
      expect(count(next), q).toBe(draft.whole.rest);
      // 数が1件以上の行とは並ばない（並ぶのは、どの題にも無く、はずしても0件の組の行だけ）
      expect([...draft.shown, ...card.shown].every(f => !f.rest), q).toBe(true);
    }
    // いまのデータに、組が2つ・3つのもの、どの題にも無い組の行と並ぶものが、実際にある
    expect(whole).toBeGreaterThan(0);
    expect(three).toBeGreaterThan(0);
    expect(beside).toBeGreaterThan(0);
  });
});

/*
 * 前の読み方（このブランチより前の本線の readCond）の写し。保存されている前の条件（ことばの組が無く、どれか1つで合う）を作るためだけに使う。
 * 種類・話題・対象は、ことばのどこかに含まれていれば読み、都道府県は、北から見てはじめの1つだけ。何も読めなければ、ことば全体。変えない
 */
const MAIN_KIND: readonly (readonly [RegExp, string])[] = [
  [/補助金|助成/, SUBSIDY],
  [/給付|手当/, '給付'],
  [/法律|法案/, '法律'],
  [/税/, '税']
];
const MAIN_AUD: readonly (readonly [RegExp, string])[] = [
  [/子育て/, '子育て世帯'],
  [/中小|事業|会社/, '事業者'],
  [/NPO/i, 'NPO'],
  [/自治体/, '自治体']
];
const MAIN_TOPICS = '生成AI AI デジタル DX 省エネ 脱炭素 GX 子育て 創業 賃上げ 防災 農業 観光 輸出 介護 住宅 医療 教育 研究 再エネ 半導体 物価高'.split(' ');
function mainRead(q: string): Condition {
  const fold = (s: string): string => s.normalize('NFKC').toUpperCase();
  const t = q.normalize('NFKC').trim().slice(0, 60);
  const pick = (list: readonly (readonly [RegExp, string])[]): string[] => [...new Set(list.filter(([re]) => re.test(t)).map(([, v]) => v))];
  const kind = pick(MAIN_KIND);
  const words = MAIN_TOPICS.filter(w => fold(t).includes(fold(w)));
  const aud = pick(MAIN_AUD);
  const pref = PREFS.find(p => t.includes(p.length > 2 ? p.slice(0, -1) : p));
  if (!kind.length && !words.length && !aud.length) words.push(t);
  // 保存されたものを読み直したとき（cleanCondition）と同じ形にする
  const c = cleanCondition({ id: condIdOf(t), q: t, kind, words, aud, theme: [], area: pref ? [pref] : ['全国'] });
  if (!c) throw new Error(`前の読み方の条件が読めません：${q}`);
  return c;
}

describe('前の読み方で保存された条件（表のことばのすべて）', () => {
  const rows = WATCH_PHRASES.map(raw => {
    const q = standPhrase(raw) || raw;
    const old = mainRead(q);
    const now = readCond(q);
    return { raw, old, now, note: gapNote(old, count) };
  });
  const sorted = (xs: readonly string[]): string => [...xs].sort().join('\n');
  /** 意味が同じ：種類・対象・地域が同じで、ことばは、いまの読み方でも組が1つ（どれか1つ）で同じことば（どちらも無いときも） */
  const same = (a: Condition, b: Condition): boolean => {
    const sa = wordSets(a);
    const sb = wordSets(b);
    return (
      sorted(a.kind) === sorted(b.kind) &&
      sorted(a.aud) === sorted(b.aud) &&
      sorted(a.area) === sorted(b.area) &&
      sa.length === sb.length &&
      sa.every((g, i) => sorted(g) === sorted(sb[i] ?? []))
    );
  };

  it('いまの読み方と意味が同じなら、一言を出さない', () => {
    const quiet = rows.filter(r => same(r.old, r.now));
    // 表の多くは、前の読み方でも同じ意味（「省エネの補助金」「東京都の省エネの補助金」「児童手当」）
    expect(quiet.length).toBeGreaterThan(rows.length / 3);
    for (const r of quiet) expect(r.note, r.raw).toBeNull();
    // 第3回の検証で、前の読み方の札に「入れ直して」と出て、入れ直すと合うものが減った言い方：いまは同じ意味で、一言は出ない
    const before = ['法律または税', '補助金または助成金', '補助金および給付', '補助金や助成金など', '補助金・助成金など', '中小企業またはNPO向けの補助金', '中小企業補助金', '自治体補助金', 'NPO助成金', '事業者補助金', '中小企業向けの全国の補助金', '補助金の全国', '補助金情報', '補助金公募', '補助金等'];
    // 第4回の検証で、前の読み方の札に「入れ直して」と出た言い方：いまは同じ意味で、一言は出ない
    before.push('中小企業でも使える補助金', '中小企業は使える補助金', '中小企業なら使える補助金', '中小企業だけが使える補助金', '中小企業でも対象の補助金', '個人事業主でも使える補助金');
    before.push('自治体でも使える補助金', '自治体でも申請できる補助金', 'NPOでも使える助成金', 'NPOでも申請できる助成金', '全国どこでも使える補助金', '誰でも使える補助金');
    before.push('補助金まとめ', '補助金制度', '助成制度', '給付金制度', '補助金もしくは助成金', '補助金あるいは給付', 'AI等の補助金', 'R&D', 'M&A');
    for (const p of before) {
      const r = rows.find(x => x.raw === p);
      expect(r && same(r.old, r.now) && r.note === null, p).toBe(true);
    }
  });

  it('前の読み方が対象として読まなかった「個人」は、対象の欄に無いことを言う', () => {
    for (const p of ['個人向けの補助金', '個人か事業者の給付', '個人でも使える補助金', '個人でも受けられる給付', '個人でももらえる給付金']) {
      const r = rows.find(x => x.raw === p)!;
      expect(r.now.aud, p).toContain('個人');
      expect(r.old.aud, p).not.toContain('個人');
      expect(r.note, p).toContain('「個人」は、この条件に入っていません。');
    }
  });

  it('入れ直すように言うのは、入れ直しても合うものが無くならないときだけ（いまは合うものがあるのに、入れ直すと0件になるなら、そう言う）', () => {
    for (const r of rows) {
      if (!r.note) continue;
      if (r.note.includes('入れ直して')) expect(count(r.now) > 0 || count(r.old) === 0, `${r.raw}：${r.note}`).toBe(true);
      // 対象と並べたことばを狭く読むだけのもの（narrow）は、入れ直すようには言わず、合うものが無くなるかは対象だけの条件で見る（下の test）
      else if (condGap(r.old).narrow) continue;
      else expect(r.note, r.raw).toContain('入れたことばのとおりの条件に合うものは、いまはありません。');
    }
    // どちらの言い方も、表の中に実際にある
    expect(rows.some(r => r.note?.includes('入れ直して'))).toBe(true);
    expect(rows.some(r => r.note?.includes('いまはありません'))).toBe(true);
  });

  it('対象と並べた、対象でないことば（「中小企業や農家向けの」の「農家」）は、前の読み方の条件に無くても、入れ直すようには言わない（入れ直すと、並べた意味より狭くなる）', () => {
    for (const p of ['法人や個人の補助金', 'NPOや団体向けの助成金', '中小企業や農家向けの補助金', '個人や学生向けの給付', '自治体と大学向けの補助金']) {
      const r = rows.find(x => x.raw === p)!;
      const word = wordSets(r.now)[0]![0]!;
      expect(condGap(r.old).missing, p).not.toContain(word);
      expect(r.note ?? '', p).not.toContain('入れ直して');
      // 「合うものは、いまはありません」と言うのは、並べたことばを入れない条件（対象だけ）にも合うものが無く、いまの札には合うものがあるときだけ
      // （対象だけなら合うものがあるのに、狭く読んだ条件に合うものが無いことを、入れたことばのせいにしない）
      if (r.note) expect(r.note.includes('いまはありません'), `${p}：${r.note}`).toBe(count(dropWords(r.now, [word])) === 0 && count(r.old) > 0);
    }
    // 第4回の検証で「いまはありません」と出た札：対象だけの条件に合うものがあるので、いまは出ない
    for (const p of ['法人や個人の補助金', '個人や学生向けの給付']) {
      const r = rows.find(x => x.raw === p)!;
      expect(count(dropWords(r.now, [wordSets(r.now)[0]![0]!])), p).toBeGreaterThan(0);
      expect(r.note ?? '', p).not.toContain('いまはありません');
    }
    // 対象そのものが前の読み方に無ければ、それは言う（「個人」）
    expect(rows.find(x => x.raw === '法人や個人の補助金')!.note).toContain('「個人」は、この条件に入っていません。');
  });

  it('対象と並べたことばのほかに入れたことばがあっても（「蓄電池の法人や個人の補助金」）、「いまはありません」と言うのは、並べたことばだけを除いた条件に合うものが無いときだけ。入れ直すようには言わない', () => {
    let said = 0;
    let quiet = 0;
    for (const w of ['建築', '蓄電池', '省エネ', 'AI', '住宅', '水素', '観光', '介護', 'DX', '防災', '医療', '教育']) {
      for (const [q, beside] of [
        [`${w}の法人や個人の補助金`, '法人'],
        [`法人や個人の${w}の補助金`, '法人'],
        [`${w}の個人や学生向けの給付`, '学生']
      ] as const) {
        const old = mainRead(q);
        expect(condGap(old).narrow, q).toBe(true);
        // 並べたことば（「法人」「学生」）だけを除いた、いまの読み方の条件：対象「個人」と、入れたことば
        const now = readCond(q);
        const typed = dropWords(now, [beside]);
        expect(typed.aud, q).toContain('個人');
        expect(typed.words, q).toEqual([w]);
        const note = gapNote(old, count) ?? '';
        expect(note, q).not.toMatch(/入れ直/);
        const dead = count(typed) === 0 && count(old) > 0;
        expect(note.includes('いまはありません'), `${q}：${note}（${count(typed)}件・札${count(old)}件）`).toBe(dead);
        if (dead) said++;
        else if (count(typed) > 0) quiet++;
      }
    }
    // いまのデータに、どちらの場合も実際にある（「蓄電池」：対象だけの条件にも0件。「建築」：対象だけの条件には合うものがある）
    expect(said).toBeGreaterThan(0);
    expect(quiet).toBeGreaterThan(0);
  });
});

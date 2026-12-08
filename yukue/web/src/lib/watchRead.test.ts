import { describe, expect, it } from 'vitest';
import { PREFS } from '../content.ts';
import { readCond, wordSets, type Condition } from './watch.ts';

/**
 * 待ち受けの読み方（readCond）の決まりを、組み立てた言い方で確かめる。
 * 言い方は、小さな文法から作る：地域（なし・都道府県・いくつかの都道府県・全国・地域を問わない。はじめ・対象のあと・終わりに）、
 * 対象（なし・…向けの・…が使える・…でも使える・…は使える・…なら使える・…が対象の。いくつかを「と」「や」「か」「または」「および」「でも」で並べたものも。
 * 「誰でも使える」「どこでも使える」は何も言っていない）、
 * ことば（1〜3つ。どちらも要るつなぎ「の」「空白」「全角の空白」「に関する」「向けの」「のための」などか、並べるつなぎ「と」「や」「か」「、」
 * 「または」「および」「もしくは」「あるいは」「ないし」「,」「/」「&」などで。英字1文字どうしのあいだの「&」（「R&D」）、位取りの「,」（「1,000万円」）と
 * 数字のあいだの「/」（「補助率1/2」）は、ことばの一部。位取りの「,」と数字のあいだの「/」は、空白を入れないときだけ。
 * 名前にじかに種類が付いたもの（「IT導入補助金」）も）、そのあとに、何も言っていない添えことば（なし・「受付中の」「新しい」）と、
 * 対象をじかに付けた種類（「中小企業補助金」）、種類（1〜4つ。「の」「と」「や」「か」「・」「、」「空白」「または」「および」などで）、
 * 終わりの添えことば（なし・「の公募」「の情報」「など」「等」「情報」「公募」「まとめ」）。
 * どの言い方も、作ったときの形（種類・地域・対象・ことばの組）のとおりに読み、種類・地域・対象をことばにしないことを確かめる。
 * 組み立てた言い方は、並べるつなぎの前後に空白（両側・片側、半角・全角）を入れたものも読み、空白が無いときと同じに読むかを見る
 * （空白を入れれば並べるつなぎになる、位取りの「,」と数字のあいだの「/」のところだけは、くらべない）。
 * 小さいところは全部の組み合わせを、大きいところは決まった種（seed）の乱数でえらんだものを読む（走らせるたびに同じ言い方）。
 */

interface Part {
  /** 言い方の中の書き方 */
  text: string;
  /** 読んだときのことば（かぎかっこの中は、そのまま） */
  word: string;
  /** ことばが名前として含む種類・対象（「児童手当」は種類「給付」、「子育て」は対象「子育て世帯」） */
  kind?: string;
  aud?: string;
  /**
   * かなではじまる、知らないことば（「ふるさと納税」「ひとり親」）。前の「と」「や」「か」の前にだけ空白があると（「建築 とひとり親」）、
   * その「と」は、かな書きのことばのはじめと区別できない（「AI とうもろこし」と同じ）ので、片側だけの空白は入れない（表で確かめる）
   */
  kanaHead?: boolean;
}

/** ことばにする、実際のことば。種類・つなぎのかなを含む名前と、かぎかっこでくくったものも */
const WORDS: readonly Part[] = [
  { text: '建築', word: '建築' },
  { text: 'DX', word: 'DX' },
  { text: '脱炭素', word: '脱炭素' },
  { text: '省エネ', word: '省エネ' },
  { text: '再エネ', word: '再エネ' },
  { text: 'AI', word: 'AI' },
  { text: '半導体', word: '半導体' },
  { text: '介護', word: '介護' },
  { text: '研究開発', word: '研究開発' },
  { text: 'ものづくり', word: 'ものづくり' },
  { text: '子育て', word: '子育て', aud: '子育て世帯' },
  { text: '賃上げ', word: '賃上げ' },
  { text: '児童手当', word: '児童手当', kind: '給付' },
  { text: '消費税', word: '消費税', kind: '税' },
  { text: 'ふるさと納税', word: 'ふるさと納税', kind: '税', kanaHead: true },
  { text: 'ひとり親', word: 'ひとり親', kanaHead: true },
  // かなで書いた、集めた題にあることば（「こどもと若者」は2つ）
  { text: 'こども', word: 'こども' },
  { text: '若者', word: '若者' },
  // 英字1文字どうしのあいだの「&」、位取りの「,」、数字のあいだの「/」は、ことばの一部。数字ではじまる・終わることば
  { text: 'R&D', word: 'R&D' },
  { text: 'M&A', word: 'M&A' },
  { text: '1,000万円', word: '1,000万円' },
  { text: '補助率1/2', word: '補助率1/2' },
  { text: '5G', word: '5G' },
  { text: '2026年度', word: '2026年度' },
  { text: '「建築 DX」', word: '建築 DX' },
  { text: '『消費税』', word: '消費税' },
  // 名前にじかに付いた「補助金」「法案」は、はずして名前だけをことばにする（種類としても読む）
  { text: 'IT導入補助金', word: 'IT導入', kind: '補助金・助成金' },
  { text: 'ものづくり補助金', word: 'ものづくり', kind: '補助金・助成金' },
  { text: 'AI法案', word: 'AI', kind: '法律' }
];

/** どちらも要るつなぎ（ことばなら、どれも題にあるものだけ） */
const JOIN = ['の', ' ', '　', 'に関する', '向けの', 'についての', '関連の', 'のための', 'に向けた', 'に対する', 'に係る'];
/** 並べるつなぎ（ことばなら、どれか1つ） */
const ALT = ['と', 'や', 'か', '、', 'または', 'および', '又は', '及び', 'もしくは', '若しくは', 'あるいは', 'ないし', ',', '/', '&'];

const KINDS: readonly (readonly [string, string])[] = [
  ['補助金', '補助金・助成金'],
  ['助成金', '補助金・助成金'],
  ['給付', '給付'],
  ['給付金', '給付'],
  ['手当', '給付'],
  ['法律', '法律'],
  ['法案', '法律'],
  ['税', '税'],
  ['税制', '税']
];
/** 種類どうしのつなぎ（どれも種類として読む） */
const KIND_JOIN = ['の', 'と', 'や', 'か', '・', '、', ' ', '　', 'または', 'および', '又は', '及び', 'ならびに', 'もしくは', 'あるいは', 'ないし', ',', '&', '/'];
/** ことばと種類のつなぎ */
const TO_KIND = ['の', ' ', 'に関する'];
/** 並べるつなぎ（前後の空白は、つなぎの一部）。「の」「・」「空白」は、ここに入らない */
const LIST_JOINS = new Set([...ALT, 'ならびに']);
/**
 * 地域・対象の並び（「東京都と大阪府の」「中小企業またはNPO向けの」）の、並べるつなぎの前（l）と後ろ（r）に空白を入れる。
 * 対象・地域の名前のあいだの「と」「や」「か」「、」「または」「および」だけ（「対象が子育て世帯の」「誰でも」などの中は、そのまま）
 */
const padList = (s: string, l: string, r: string): string => (l || r ? s.replace(/(?<=都|道|府|県|企業|NPO|自治体|個人|事業者)(と|や|か|、|または|および)(?=[^\p{sc=Hiragana}])/gu, `${l}$1${r}`) : s);
/**
 * 並べるつなぎの前後の空白の入れ方（前・後ろ）。組み立てた言い方は、1つずつ順に、このどれかを入れたものも読む（expectBuilt）
 */
const PADS: readonly (readonly [string, string])[] = [
  [' ', ' '],
  [' ', ''],
  ['', ' '],
  ['　', '　'],
  ['　', ''],
  ['', '　'],
  ['  ', ' '],
  [' ', '　']
];

/**
 * 地域：前に置く書き方、読んだ地域（null なら、言っていない：「全国」）、終わりに置くときの書き方（null なら、終わりには置かない）
 */
const AREAS: readonly (readonly [string, string[] | null, string | null])[] = [
  ['', null, ''],
  ['東京都の', ['東京都'], '東京都'],
  ['大阪府の', ['大阪府'], '大阪府'],
  ['北海道の', ['北海道'], '北海道'],
  ['京都府の', ['京都府'], '京都府'],
  ['福岡県の', ['福岡県'], '福岡県'],
  ['東京の', ['東京都'], '東京'],
  ['大阪 ', ['大阪府'], '大阪'],
  ['東京都と大阪府の', ['東京都', '大阪府'], '東京都と大阪府'],
  ['京都府や大阪府の', ['京都府', '大阪府'], '京都府や大阪府'],
  ['東京都、神奈川県の', ['東京都', '神奈川県'], '東京都、神奈川県'],
  ['愛知県または岐阜県の', ['愛知県', '岐阜県'], '愛知県または岐阜県'],
  ['全国の', ['全国'], '全国'],
  ['全国 ', ['全国'], '全国'],
  ['日本全国の', ['全国'], '日本全国'],
  ['全国対象の', ['全国'], null],
  ['地域を問わない', [], null],
  // 地域のあとの「でも」「も」と、だれが・どう使うかの言い方（「東京都でも大阪府でも使える」は、どちらの地域も。「全国どこでも」の「どこでも」は何も言っていない）
  ['東京都でも使える', ['東京都'], null],
  ['東京都でも大阪府でも使える', ['東京都', '大阪府'], null],
  ['北海道も対象の', ['北海道'], null],
  ['全国どこでも使える', ['全国'], null]
];

/** 対象 */
const AUDS: readonly (readonly [string, string[]])[] = [
  ['', []],
  ['中小企業向けの', ['事業者']],
  ['事業者向けの', ['事業者']],
  ['中小企業の', ['事業者']],
  ['個人事業主向けの', ['事業者']],
  ['NPO向けの', ['NPO']],
  ['自治体向けの', ['自治体']],
  ['個人向けの', ['個人']],
  ['対象が子育て世帯の', ['子育て世帯']],
  ['中小企業が使える', ['事業者']],
  ['個人がもらえる', ['個人']],
  // 対象を並べたもの（どの並べるつなぎでも、どれも対象）
  ['中小企業と自治体向けの', ['事業者', '自治体']],
  ['NPOや自治体向けの', ['NPO', '自治体']],
  ['個人か事業者の', ['個人', '事業者']],
  ['中小企業またはNPO向けの', ['事業者', 'NPO']],
  ['中小企業および自治体向けの', ['事業者', '自治体']],
  ['中小企業・小規模事業者向けの', ['事業者']],
  // 「など」「対象の」を付けたもの
  ['中小企業などの', ['事業者']],
  ['中小企業対象の', ['事業者']],
  ['NPOが対象の', ['NPO']],
  ['自治体を対象とした', ['自治体']],
  ['個人に対する', ['個人']],
  // 対象のあとの「でも」「にも」「は」「なら」「だけが」と、使える・申請できる・受けられる・もらえる・対象の（対象だけで、ことばにはしない）
  ['中小企業でも使える', ['事業者']],
  ['個人でも申請できる', ['個人']],
  ['NPOは使える', ['NPO']],
  ['自治体なら使える', ['自治体']],
  ['中小企業だけが使える', ['事業者']],
  ['中小企業だけでも使える', ['事業者']],
  ['個人にも使える', ['個人']],
  ['個人でも受けられる', ['個人']],
  ['個人でももらえる', ['個人']],
  ['NPOでも対象の', ['NPO']],
  ['個人事業主でも申請できる', ['事業者']],
  // 対象を「でも」で並べたもの
  ['事業者でも個人でも使える', ['事業者', '個人']],
  // 「企業」は、対象の「事業者」（「会社」と同じ）
  ['企業向けの', ['事業者']],
  ['自治体や企業向けの', ['自治体', '事業者']],
  // だれでも・どこでもは、何も言っていない
  ['誰でも使える', []],
  ['だれでも申請できる', []],
  ['どこでも使える', []]
];
/** 種類にじかに付けた対象（「中小企業補助金」「NPO助成金」）。名前から種類をはずす種類（補助金・助成金・法案）の前だけ */
const ATTACH: readonly (readonly [string, string])[] = [
  ['中小企業', '事業者'],
  ['事業者', '事業者'],
  ['自治体', '自治体'],
  ['NPO', 'NPO'],
  ['個人', '個人']
];
const LOOSE: readonly (readonly [string, string])[] = [
  ['補助金', '補助金・助成金'],
  ['助成金', '補助金・助成金'],
  ['法案', '法律']
];

/** 種類の前に置く、何も言っていない添えことば（待ち受けは、これから出るものを待つ） */
const FILLERS = ['', '受付中の', '新しい', '最近の', '国の', '最新の', '公募中の'];
/** 終わりの添えことば（「の」でつないだもの、じかに付けたもの） */
const TAILS = ['', 'の公募', 'の情報', 'の募集', 'など', '等', '情報', '公募', '一覧', '関連', '全般', 'まとめ', 'のまとめ', 'の一覧'];

interface Built {
  phrase: string;
  kind: string[];
  area: string[];
  aud: string[];
  /** ことばの組（組どうしは「どれも」、組の中は「どれか1つ」） */
  sets: string[][];
  /** 空白を入れないときだけことばの一部になるつなぎ（位取りの「,」、数字のあいだの「/」）のところがある（空白を入れると、読み方が変わる） */
  spaceSensitive: boolean;
}

/**
 * ことばの並び：shape は組ごとのことばの数（[1, 1] は「AのB」、[2] は「AとB」、[2, 1] は「AとBのC」）。
 * areaAt は地域を置くところ（はじめ・対象のあと・終わり。終わりは種類があって、終わりの書き方がある地域だけ。そうでなければ、はじめ）。
 * attach は、はじめの種類にじかに付ける対象（はじめの種類は、名前から種類をはずす種類にしておく）
 */
type BuildOpts = { area: (typeof AREAS)[number]; aud: (typeof AUDS)[number]; words: readonly Part[]; shape: readonly number[]; join: readonly string[]; alt: readonly string[]; kinds: readonly (readonly [string, string])[]; kindJoin: readonly string[]; toKind: string; filler?: string; tail?: string; areaAt?: 'front' | 'afterAud' | 'end'; endJoin?: string; attach?: (typeof ATTACH)[number]; pad?: string | readonly [string, string] };
function build(o: BuildOpts): Built {
  const end = o.areaAt === 'end' && o.kinds.length > 0 && o.area[2] !== null;
  // pad：並べるつなぎの前（padL）と後ろ（padR）に置く空白（つなぎの一部なので、読み方は空白が無いときと同じ。片側だけでも）
  const [padL, padR] = typeof o.pad === 'object' ? o.pad : [o.pad ?? '', o.pad ?? ''];
  const front = end ? '' : padList(o.area[0], padL, padR);
  let text = o.areaAt === 'afterAud' ? padList(o.aud[0], padL, padR) + front : front + padList(o.aud[0], padL, padR);
  const sets: string[][] = [];
  let spaceSensitive = false;
  let at = 0;
  o.shape.forEach((n, g) => {
    if (g > 0) text += o.join[(g - 1) % o.join.length];
    const set: string[] = [];
    for (let i = 0; i < n; i++, at++) {
      const w = o.words[at]!;
      if (i > 0) {
        const alt = o.alt[(at - 1) % o.alt.length]!;
        // ことばの一部になる「&」「,」「/」は、決まった3つの形だけ。英字1文字どうしのあいだの「&」（「R&D」。空白をはさんでも同じ）、
        // 位取りの「,」（1〜3けたの数字と、3けたの数字のあいだ）と、数字のあいだの「/」（この2つは、空白を入れないときだけ）。
        // ほかは並べるつなぎ（「AI&DX」「AI/DX」「AI,DX」「Web3,5G」は並べたもの）
        const amp = alt === '&' && /(?<![A-Za-z0-9])[A-Za-z]$/.test(text) && /^[A-Za-z](?![A-Za-z0-9])/.test(w.text);
        const num =
          (alt === ',' && /(?<![0-9])[0-9]{1,3}(?:,[0-9]{3})*$/.test(text) && /^[0-9]{3}(?:,[0-9]{3})*(?![0-9])/.test(w.text)) ||
          (alt === '/' && /[0-9]$/.test(text) && /^[0-9]/.test(w.text));
        if (num) spaceSensitive = true;
        // かなではじまる、知らないことばの前の「と」「や」「か」には、片側（前）だけの空白は入れない（Part.kanaHead）
        const [l, r] = w.kanaHead && 'とやか'.includes(alt) && padL && !padR ? [padL, padL] : [padL, padR];
        if (amp || (num && !l && !r)) {
          text += l + alt + r + w.text;
          set.push(`${set.pop()!}${alt}${w.word}`);
          continue;
        }
        text += l + alt + r;
      }
      text += w.text;
      set.push(w.word);
    }
    sets.push(set);
  });
  if (o.kinds.length) text += o.toKind + (o.filler ?? '') + (o.attach?.[0] ?? '') + o.kinds.map(([k]) => k).join('\u0000');
  o.kindJoin.forEach(j => (text = text.replace('\u0000', LIST_JOINS.has(j) ? padL + j + padR : j)));
  if (o.kinds.length) text += o.tail ?? '';
  if (end && o.area[2]) text += (o.endJoin ?? 'の') + padList(o.area[2], padL, padR);
  const used = o.words.slice(0, at);
  return {
    phrase: text,
    kind: [...new Set([...o.kinds.map(([, k]) => k), ...used.flatMap(w => (w.kind ? [w.kind] : []))])],
    area: o.area[1] ?? ['全国'],
    aud: [...new Set([...o.aud[1], ...(o.attach && o.kinds.length ? [o.attach[1]] : []), ...used.flatMap(w => (w.aud ? [w.aud] : []))])],
    sets,
    spaceSensitive
  };
}

/** 順番を気にせずにくらべる形 */
const sorted = (xs: readonly string[]): string[] => [...xs].sort();
const shapeOf = (sets: readonly (readonly string[])[]): string[] => sets.map(g => sorted(g).join(' | ')).sort();

/** 種類・地域・対象として読むことばそのもの（これがことばの欄にあれば、読みちがい） */
const NOT_WORDS = new Set([
  ...KINDS.map(([k]) => k),
  ...PREFS,
  ...PREFS.map(p => (p.length > 2 ? p.slice(0, -1) : p)),
  '全国',
  '地域を問わない',
  '日本全国',
  '中小企業',
  '小規模事業者',
  '事業者',
  '個人事業主',
  '個人',
  'NPO',
  '自治体',
  '子育て世帯',
  '企業'
]);

/** 読む言い方の長さの上限（readCond は、そこから先を読まない） */
const MAX_LEN = 60;

/** 読んだ形（順番を気にせずにくらべる形） */
interface ReadShape {
  kind: string[];
  area: string[];
  aud: string[];
  words: string[];
}
const readShape = (c: Condition): ReadShape => ({ kind: sorted(c.kind), area: sorted(c.area), aud: sorted(c.aud), words: shapeOf(wordSets(c)) });
/** 名前としてかぎかっこでくくったもの（『消費税』） */
const QUOTED_WORDS = new Set(WORDS.filter(w => /^[「『]/.test(w.text)).map(w => w.word));

/** 組み立てたとおりに読むか。読んだ形を返す。長すぎて終わりが読まれない言い方は見ない（null を返す） */
function expectRead(b: Built): ReadShape | null {
  if (b.phrase.normalize('NFKC').trim().length > MAX_LEN) return null;
  const c: Condition = readCond(b.phrase);
  const got = readShape(c);
  const want = { kind: sorted(b.kind), area: sorted(b.area), aud: sorted(b.aud), words: shapeOf(b.sets) };
  expect(got, `「${b.phrase}」`).toEqual(want);
  // 名前としてかぎかっこでくくったもの（『消費税』）のほかに、種類・地域・対象そのものがことばに入っていない
  expect(
    c.words.filter(w => NOT_WORDS.has(w) && !QUOTED_WORDS.has(w)),
    `「${b.phrase}」`
  ).toEqual([]);
  return got;
}

/** 空白を入れた言い方の、次に使う入れ方（PADS の順に回す。走らせるたびに同じ） */
let padTurn = 0;
/**
 * 空白の無い言い方を組み立てたとおりに読むかを見て、並べるつなぎの前後に空白（pads のそれぞれ。無ければ PADS の次のもの）を入れた言い方も読み、
 * 組み立てたとおりで、空白の無いときと同じに読むかを見る（空白を入れれば並べるつなぎになる、位取りの「,」・数字のあいだの「/」があるときは、
 * 組み立てたとおりかだけ）。空白の無い言い方の読んだ形を返す（長すぎて見なかったときは null）
 */
function expectBuilt(o: BuildOpts, pads: readonly (readonly [string, string])[] = [PADS[padTurn++ % PADS.length]!]): ReadShape | null {
  const plain = build({ ...o, pad: '' });
  const got = expectRead(plain);
  for (const pad of pads) {
    const spaced = build({ ...o, pad });
    if (spaced.phrase === plain.phrase) continue;
    const sgot = expectRead(spaced);
    if (got && sgot && !plain.spaceSensitive) expect(sgot, `「${spaced.phrase}」と「${plain.phrase}」`).toEqual(got);
  }
  return got;
}

/** 決まった種の乱数（mulberry32）。走らせるたびに同じ並び */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NONE_AREA = AREAS[0]!;
const NONE_AUD = AUDS[0]!;
const HOJO = KINDS[0]!;

describe('待ち受けの読み方：組み立てた言い方を、組み立てたとおりに読む', () => {
  it('ことば2つの組み合わせ全部を、どちらも要るつなぎと並べるつなぎのすべてで', () => {
    let n = 0;
    for (const a of WORDS) {
      for (const b of WORDS) {
        if (a.word === b.word) continue;
        for (const j of JOIN) {
          expectBuilt({ area: NONE_AREA, aud: NONE_AUD, words: [a, b], shape: [1, 1], join: [j], alt: ALT, kinds: [HOJO], kindJoin: [], toKind: 'の' });
          n++;
        }
        for (const alt of ALT) {
          expectBuilt({ area: NONE_AREA, aud: NONE_AUD, words: [a, b], shape: [2], join: JOIN, alt: [alt], kinds: [HOJO], kindJoin: [], toKind: 'の' });
          n++;
        }
      }
    }
    // 読みが同じことばの組（「消費税」と「『消費税』」、「AI」と「AI法案」）のほかは、全部を読んだ
    const pairs = WORDS.flatMap(a => WORDS.filter(b => a.word !== b.word)).length;
    expect(pairs).toBe(WORDS.length * (WORDS.length - 1) - 6);
    expect(n).toBe(pairs * (JOIN.length + ALT.length));
  });

  it('種類1つ・2つの組み合わせ全部を、種類どうしのつなぎのすべてで（ことばは1つ。ことばと種類のつなぎは、種類1つではすべて、2つでは順に）', () => {
    let i = 0;
    for (const w of WORDS) {
      for (const to of TO_KIND) {
        for (const k of KINDS) expectBuilt({ area: NONE_AREA, aud: NONE_AUD, words: [w], shape: [1], join: [], alt: [], kinds: [k], kindJoin: [], toKind: to });
      }
      for (const k1 of KINDS) {
        for (const k2 of KINDS) {
          if (k1 === k2) continue;
          for (const kj of KIND_JOIN) expectBuilt({ area: NONE_AREA, aud: NONE_AUD, words: [w], shape: [1], join: [], alt: [], kinds: [k1, k2], kindJoin: [kj], toKind: TO_KIND[i++ % TO_KIND.length]! });
        }
      }
    }
  });

  it('種類だけを並べたものは、種類だけ（ことばは無い）。終わりの添えことばのすべてを付けても。並べるつなぎの前後に空白を入れても', () => {
    let turn = 0;
    for (const k1 of KINDS) {
      for (const k2 of KINDS) {
        if (k1 === k2) continue;
        for (const kj of KIND_JOIN) {
          for (const tail of TAILS) {
            const [l, r] = LIST_JOINS.has(kj) ? PADS[turn++ % PADS.length]! : ['', ''];
            for (const p of new Set([`${k1[0]}${kj}${k2[0]}${tail}`, `${k1[0]}${l}${kj}${r}${k2[0]}${tail}`])) {
              const c = readCond(p);
              expect({ kind: sorted(c.kind), words: c.words, aud: c.aud, area: c.area }, `「${p}」`).toEqual({ kind: sorted([...new Set([k1[1], k2[1]])]), words: [], aud: [], area: ['全国'] });
            }
          }
        }
      }
    }
    expect(readCond('補助金と給付と法律と税')).toMatchObject({ words: [], area: ['全国'] });
    expect(sorted(readCond('補助金と給付と法律と税').kind)).toEqual(['法律', '税', '補助金・助成金', '給付'].sort());
  });

  it('地域と対象のすべてと、ことば1つ・2つ。地域は、はじめ・対象のあと・終わり（「の」「空白」で）に', () => {
    for (const area of AREAS) {
      for (const aud of AUDS) {
        for (const w of WORDS) {
          expectBuilt({ area, aud, words: [w], shape: [1], join: [], alt: [], kinds: [HOJO], kindJoin: [], toKind: 'の' });
          expectBuilt({ area, aud, words: [w, WORDS[(WORDS.indexOf(w) + 5) % WORDS.length]!], shape: [1, 1], join: [' '], alt: [], kinds: [HOJO], kindJoin: [], toKind: 'の' });
          expectBuilt({ area, aud, words: [w], shape: [1], join: [], alt: [], kinds: [KINDS[WORDS.indexOf(w) % KINDS.length]!], kindJoin: [], toKind: 'の', areaAt: 'afterAud' });
          expectBuilt({ area, aud, words: [w], shape: [1], join: [], alt: [], kinds: [HOJO], kindJoin: [], toKind: 'の', areaAt: 'end', endJoin: WORDS.indexOf(w) % 2 ? ' ' : 'の' });
        }
        // ことばの無いもの（「中小企業向けの全国の補助金」「NPO向けの補助金の全国」）
        for (const areaAt of ['front', 'afterAud', 'end'] as const) {
          expectBuilt({ area, aud, words: [], shape: [], join: [], alt: [], kinds: [HOJO], kindJoin: [], toKind: '', areaAt });
        }
      }
    }
  });

  it('種類にじかに付けた対象（「中小企業補助金」）は対象だけ。地域・ことば・終わりの添えことばと組み合わせても', () => {
    for (const attach of ATTACH) {
      for (const k of LOOSE) {
        for (const area of AREAS) {
          for (const tail of ['', 'など', '情報', 'の公募']) {
            expectBuilt({ area, aud: NONE_AUD, words: [], shape: [], join: [], alt: [], kinds: [k], kindJoin: [], toKind: '', attach, tail });
          }
          for (const w of WORDS) expectBuilt({ area, aud: NONE_AUD, words: [w], shape: [1], join: [], alt: [], kinds: [k, KINDS[2]!], kindJoin: ['と'], toKind: 'の', attach });
        }
      }
    }
    // 名前の中の対象のことば（「中小企業等経営強化法」「小規模事業者持続化補助金」）は、名前ごとことば
    expect(readCond('中小企業等経営強化法')).toMatchObject({ words: ['中小企業等経営強化法'], aud: ['事業者'] });
    expect(readCond('小規模事業者持続化補助金')).toMatchObject({ words: ['小規模事業者持続化'], aud: ['事業者'] });
  });

  it('何も言っていない添えことばと終わりの添えことばのすべてを、ことば2つ（どちらも要る・並べる）と種類1つ・2つで', () => {
    for (const filler of FILLERS) {
      for (const tail of TAILS) {
        for (const w of WORDS) {
          const v = WORDS[(WORDS.indexOf(w) + 7) % WORDS.length]!;
          expectBuilt({ area: NONE_AREA, aud: NONE_AUD, words: [w, v], shape: [1, 1], join: ['の'], alt: [], kinds: [HOJO], kindJoin: [], toKind: 'の', filler, tail });
          expectBuilt({ area: NONE_AREA, aud: NONE_AUD, words: [w, v], shape: [2], join: [], alt: ['と'], kinds: [HOJO, KINDS[2]!], kindJoin: ['と'], toKind: 'の', filler, tail });
        }
      }
    }
  });

  it('種類のすぐ後ろの「制度」「まとめ」は何も言っていない（「補助金制度」は「補助金」）。「税制」「税制改正」は、そのまま。ことばの後ろの「等」は「など」と同じ', () => {
    const shapeOfCond = (c: Condition) => ({ kind: sorted(c.kind), area: sorted(c.area), aud: sorted(c.aud), words: shapeOf(wordSets(c)) });
    const plain = WORDS.filter(w => !w.kind && !/^[「『]/.test(w.text));
    for (const [k, kind] of [['補助金', '補助金・助成金'], ['助成金', '補助金・助成金'], ['助成', '補助金・助成金'], ['給付金', '給付']] as const) {
      for (const tail of ['制度', 'まとめ', '制度の情報']) {
        expect(shapeOfCond(readCond(k + tail)), k + tail).toEqual({ kind: [kind], area: ['全国'], aud: [], words: [] });
        for (const w of plain) {
          for (const to of TO_KIND) expect(shapeOfCond(readCond(`${w.text}${to}${k}${tail}`)), `${w.text}${to}${k}${tail}`).toEqual(shapeOfCond(readCond(`${w.text}${to}${k}`)));
        }
      }
    }
    expect(readCond('税制改正')).toMatchObject({ kind: ['税'], words: ['税制改正'] });
    expect(readCond('税制')).toMatchObject({ kind: ['税'], words: [] });
    for (const w of plain) {
      for (const to of TO_KIND) {
        const want = shapeOfCond(readCond(`${w.text}など${to}補助金`));
        expect(want.words, w.text).toEqual([w.word]);
        expect(shapeOfCond(readCond(`${w.text}等${to}補助金`)), `${w.text}等${to}補助金`).toEqual(want);
      }
    }
    // 「等」で1つのことばになるもの（「男女平等」「機会均等」「高等」）は、そのまま
    for (const w of ['男女平等', '機会均等', '高等教育']) expect(readCond(`${w}の法律`).words, w).toEqual([w]);
  });

  it('「&」「,」「/」がことばの一部になるのは、決まった3つの形だけ（英字1文字どうしのあいだの「&」、空白を入れない位取りの「,」と数字のあいだの「/」）。ほかは並べるつなぎ', () => {
    // 言い方と、読んだことばの組（組どうしは「どれも」、組の中は「どれか1つ」）。どれも、後ろに「の補助金」を付けても同じ
    const rows: readonly (readonly [string, readonly (readonly string[])[]])[] = [
      // 英字1文字どうしのあいだの「&」（その英字の外側に英字・数字が続かない）は、ことばの一部。前後に空白があっても、全角でも同じ
      ['R&D', [['R&D']]],
      ['R & D', [['R&D']]],
      ['R &D', [['R&D']]],
      ['R& D', [['R&D']]],
      ['Ｒ＆Ｄ', [['R&D']]],
      ['Ｒ ＆ Ｄ', [['R&D']]],
      ['M&A', [['M&A']]],
      ['M＆A', [['M&A']]],
      ['Q&A', [['Q&A']]],
      ['O&M', [['O&M']]],
      ['研究R&D', [['研究R&D']]],
      // どの「&」も英字1文字のあいだなら、続けても1つのことば
      ['A&B&C', [['A&B&C']]],
      ['A & B & C', [['A&B&C']]],
      // その外：英字2文字以上・数字のとなりの「&」と、漢字のとなりの「&」は、並べるつなぎ（空白が有っても無くても）
      ['AI&DX', [['AI', 'DX']]],
      ['AI & DX', [['AI', 'DX']]],
      ['AI＆DX', [['AI', 'DX']]],
      ['AI ＆ DX', [['AI', 'DX']]],
      ['AI &DX', [['AI', 'DX']]],
      ['R&DX', [['R', 'DX']]],
      ['R&D&AI', [['R&D', 'AI']]],
      ['3&4', [['3', '4']]],
      ['G7&G20', [['G7', 'G20']]],
      ['研究&開発', [['研究', '開発']]],
      // 位取りの「,」（1〜3けたの数字に、「,」と3けたの数字が続く。空白を入れないとき）は、ことばの一部。全角でも同じ
      ['1,000万円', [['1,000万円']]],
      ['１，０００万円', [['1,000万円']]],
      ['12,345,678円', [['12,345,678円']]],
      ['1,000,000円以下', [['1,000,000円以下']]],
      // その外：位取りでない「,」と、空白を入れた「,」は、並べるつなぎ
      ['2025,2026', [['2025', '2026']]],
      ['2025, 2026', [['2025', '2026']]],
      ['Web3,5G', [['Web3', '5G']]],
      ['Web3, 5G', [['Web3', '5G']]],
      ['令和8,9年度', [['令和8', '9年度']]],
      ['令和8, 9年度', [['令和8', '9年度']]],
      ['1,0000円', [['1', '0000円']]],
      ['1, 000万円', [['1', '000万円']]],
      ['AI,DX,GX', [['AI', 'DX', 'GX']]],
      ['AI，DX', [['AI', 'DX']]],
      // 数字のあいだの「/」（空白を入れないとき）は、ことばの一部
      ['補助率1/2', [['補助率1/2']]],
      ['2/3', [['2/3']]],
      ['補助率1/2, 2/3', [['補助率1/2', '2/3']]],
      // その外：空白を入れた「/」と、英字・漢字のとなりの「/」は、並べるつなぎ
      ['1 / 2', [['1', '2']]],
      ['補助率1 / 2', [['補助率1', '2']]],
      ['AI/DX', [['AI', 'DX']]],
      ['AI／DX', [['AI', 'DX']]],
      ['GX/DX', [['GX', 'DX']]],
      ['AI/IoT', [['AI', 'IoT']]],
      ['IT/DX導入', [['IT', 'DX導入']]]
    ];
    for (const [q, sets] of rows) {
      expect(wordSets(readCond(q)), q).toEqual(sets);
      expect(wordSets(readCond(`${q}の補助金`)), q).toEqual(sets);
      expect(readCond(`${q}の補助金`).kind, q).toEqual(['補助金・助成金']);
    }
    expect(readCond('事業承継・M&A補助金')).toMatchObject({ words: ['事業承継・M&A'], kind: ['補助金・助成金'] });
    expect(readCond('IT/DX導入補助金')).toMatchObject({ words: ['IT', 'DX導入'], kind: ['補助金・助成金'] });
    for (const sep of ['&', ',', '/']) {
      expect(wordSets(readCond(`建築${sep}DXの補助金`)), sep).toEqual([['建築', 'DX']]);
      expect(wordSets(readCond(`AI${sep}建築の補助金`)), sep).toEqual([['AI', '建築']]);
    }
  });

  it('つなぎのことばの前後の空白は、つなぎの一部（空白が無いときと同じに読む。片側だけでも）。空白だけなら、これまでどおり、どちらも要る', () => {
    const pairs = [
      ['AI, DXの補助金', 'AI,DXの補助金'],
      ['AI / DX', 'AI/DX'],
      ['AI ， DX', 'AI，DX'],
      ['AI、 DXの補助金', 'AI、DXの補助金'],
      ['建築 または DX の補助金', '建築またはDXの補助金'],
      ['建築 もしくは DX の補助金', '建築もしくはDXの補助金'],
      ['建築 か DX の補助金', '建築かDXの補助金'],
      ['再エネ と 脱炭素 の補助金', '再エネと脱炭素の補助金'],
      ['こども や 若者 の法律', 'こどもや若者の法律'],
      ['補助金 または 助成金', '補助金または助成金'],
      ['法律 と 税', '法律と税'],
      ['東京都 、 大阪府 の補助金', '東京都、大阪府の補助金'],
      ['中小企業 や NPO 向けの補助金', '中小企業やNPO向けの補助金'],
      ['建築　または　DXの補助金', '建築またはDXの補助金'],
      // 片側だけの空白（「と」「や」「か」も、ほかのつなぎと同じ）
      ['AI とDX', 'AIとDX'],
      ['AIと DX', 'AIとDX'],
      ['AI とDXの補助金', 'AIとDXの補助金'],
      ['AIと DXの補助金', 'AIとDXの補助金'],
      ['再エネと 脱炭素の補助金', '再エネと脱炭素の補助金'],
      ['再エネ と脱炭素の補助金', '再エネと脱炭素の補助金'],
      ['こども や若者の法律', 'こどもや若者の法律'],
      ['こどもや 若者の法律', 'こどもや若者の法律'],
      ['省エネ か再エネ', '省エネか再エネ'],
      ['省エネか 再エネ', '省エネか再エネ'],
      ['東京都 と大阪府の補助金', '東京都と大阪府の補助金'],
      ['補助金 と給付', '補助金と給付'],
      ['子育て と介護の補助金', '子育てと介護の補助金'],
      ['AI とこどもの補助金', 'AIとこどもの補助金'],
      ['AI 、DX', 'AI、DX'],
      ['建築または DX', '建築またはDX'],
      // ことばの一部になる「&」（英字1文字どうしのあいだ）と、並べるつなぎの「&」「,」「/」も、前後の空白はつなぎの一部
      ['R & D', 'R&D'],
      ['R &D の補助金', 'R&Dの補助金'],
      ['M & A の補助金', 'M&Aの補助金'],
      ['A & B & C', 'A&B&C'],
      ['AI & DX', 'AI&DX'],
      ['AI & DX の補助金', 'AI&DXの補助金'],
      ['2025, 2026', '2025,2026'],
      ['Web3, 5G', 'Web3,5G'],
      ['令和8, 9年度の補助金', '令和8,9年度の補助金'],
      ['「AI」 / DX', '「AI」/DX']
    ] as const;
    for (const [spaced, plain] of pairs) {
      const a = readCond(spaced);
      const b = readCond(plain);
      expect([a.kind, wordSets(a), a.aud, a.area], spaced).toEqual([b.kind, wordSets(b), b.aud, b.area]);
    }
    expect(wordSets(readCond('AI, DXの補助金'))).toEqual([['AI', 'DX']]);
    expect(wordSets(readCond('AI / DX'))).toEqual([['AI', 'DX']]);
    expect(wordSets(readCond('AI & DX'))).toEqual([['AI', 'DX']]);
    expect(wordSets(readCond('建築 か DX の補助金'))).toEqual([['建築', 'DX']]);
    expect(wordSets(readCond('再エネ と 脱炭素 の補助金'))).toEqual([['再エネ', '脱炭素']]);
    expect(wordSets(readCond('AI とDXの補助金'))).toEqual([['AI', 'DX']]);
    expect(wordSets(readCond('AIと DXの補助金'))).toEqual([['AI', 'DX']]);
    // 「R & D」は「R」か「D」ではなく、「R&D」（1文字のことばを、どれか1つで待たない）
    expect(wordSets(readCond('R & D'))).toEqual([['R&D']]);
    expect(wordSets(readCond('M & A の補助金'))).toEqual([['M&A']]);
    // 位取りの「,」と数字のあいだの「/」だけは、空白を入れれば並べるつなぎ（空白を入れないときだけ、ことばの一部）
    for (const [spaced, plain, sets] of [
      ['補助率1 / 2', '補助率1/2', [['補助率1', '2']]],
      ['2 / 3', '2/3', [['2', '3']]],
      ['1, 000万円の補助金', '1,000万円の補助金', [['1', '000万円']]]
    ] as const) {
      expect(wordSets(readCond(spaced)), spaced).toEqual(sets);
      expect(wordSets(readCond(plain)), plain).toEqual([[plain.replace(/の補助金$/, '')]]);
    }
    // 空白だけは、どちらも要る。かな書きのことばの中の「と」「や」「か」は、空白が無ければ分けない
    expect(wordSets(readCond('建築 DX'))).toEqual([['建築'], ['DX']]);
    expect(wordSets(readCond('AI DXの補助金'))).toEqual([['AI'], ['DX']]);
    expect(wordSets(readCond('ふるさと納税 見直し'))).toEqual([['ふるさと納税'], ['見直し']]);
  });

  it('片側だけに空白がある「と」「や」「か」が、そこにあるままで、かな書きのことばのはじめ・終わりなら、これまでどおり（空白で分けて読む）', () => {
    // 「と」「や」「か」が、空白のとなりのかなのことばの一部（「とうもろこし」「ふるさと」「かご」「とひとり親」）：空白は、どちらも要るつなぎのまま
    expect(wordSets(readCond('AI とうもろこし'))).toEqual([['AI'], ['とうもろこし']]);
    expect(readCond('ふるさと 納税')).toMatchObject({ kind: ['税'], words: ['ふるさと'] });
    expect(wordSets(readCond('やさい かご'))).toEqual([['やさい'], ['かご']]);
    expect(wordSets(readCond('AIと とうもろこし'))).toEqual([['AI', 'とうもろこし']]);
    // そこにあるままでは、つなぎのことば。空白の無い言い方では、前のかなのことばの一部か、後ろの「か」で「や」が名前の一部
    // （「おかねとDX」「AIやかご」）：空白の無い言い方と同じに読む
    for (const [spaced, plain] of [
      ['おかね とDX', 'おかねとDX'],
      ['AIや かご', 'AIやかご']
    ] as const) {
      const a = readCond(spaced);
      const b = readCond(plain);
      expect([a.kind, wordSets(a), a.aud, a.area], spaced).toEqual([b.kind, wordSets(b), b.aud, b.area]);
    }
  });

  it('組み立てた言い方の、並べるつなぎの前後に空白（両側・片側、半角・全角）を入れても、空白が無いときと同じに読む（ことば2つの全部、地域と対象の全部、乱数の3000）', () => {
    for (const a of WORDS) {
      for (const b of WORDS) {
        if (a.word === b.word) continue;
        for (const alt of ALT) expectBuilt({ area: NONE_AREA, aud: NONE_AUD, words: [a, b], shape: [2], join: JOIN, alt: [alt], kinds: [HOJO], kindJoin: [], toKind: 'の' }, PADS.slice(0, 4));
      }
    }
    for (const area of AREAS) {
      for (const aud of AUDS) {
        expectBuilt({ area, aud, words: [WORDS[0]!], shape: [1], join: [], alt: [], kinds: [HOJO], kindJoin: [], toKind: 'の' }, PADS);
        expectBuilt({ area, aud, words: [], shape: [], join: [], alt: [], kinds: [HOJO, KINDS[2]!], kindJoin: ['または'], toKind: '', areaAt: 'end' }, PADS);
      }
    }
    const r = rng(20261205);
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
    const SHAPES: readonly (readonly number[])[] = [[2], [3], [2, 1], [1, 2], [1, 1]];
    let read = 0;
    for (let i = 0; i < 3000; i++) {
      const shape = pick(SHAPES);
      const need = shape.reduce((n, x) => n + x, 0);
      const words: Part[] = [];
      while (words.length < need) {
        const w = pick(WORDS);
        if (!words.some(x => x.word === w.word)) words.push(w);
      }
      const nk = Math.floor(r() * 3) + 1;
      const kinds = Array.from({ length: nk }, () => pick(KINDS));
      const ok = expectBuilt(
        {
          area: pick(AREAS),
          aud: pick(AUDS),
          words,
          shape,
          join: [pick(JOIN), pick(JOIN)],
          alt: [pick(ALT), pick(ALT)],
          kinds,
          kindJoin: Array.from({ length: nk - 1 }, () => pick(KIND_JOIN)),
          toKind: pick(TO_KIND),
          tail: pick(TAILS),
          areaAt: pick(['front', 'afterAud', 'end'] as const)
        },
        [pick(PADS)]
      );
      if (ok) read++;
    }
    expect(read).toBeGreaterThan(2000);
  });

  it('対象と並べた、対象でないことば（農家・学生・大学・団体・法人）は、ことばのまま（決まりの外。下書きでは、合わないわけとして数で見せる）', () => {
    const AUD_OF: Record<string, string> = { 中小企業: '事業者', 企業: '事業者', 個人: '個人', NPO: 'NPO', 自治体: '自治体' };
    for (const [a, aud] of Object.entries(AUD_OF)) {
      for (const other of ['農家', '学生', '大学', '団体', '法人']) {
        for (const alt of ['や', 'と', 'か', 'または', '、']) {
          for (const end of ['向けの', 'の']) {
            for (const p of [`${a}${alt}${other}${end}補助金`, `${other}${alt}${a}${end}補助金`]) {
              const c = readCond(p);
              expect({ aud: c.aud, words: wordSets(c), kind: c.kind }, p).toEqual({ aud: [aud], words: [[other]], kind: ['補助金・助成金'] });
            }
          }
        }
      }
    }
    // 名前の中の「企業」（「大企業」「企業版ふるさと納税」「企業誘致」）は、対象にしない
    expect(readCond('大企業の補助金')).toMatchObject({ aud: [], words: ['大企業'] });
    expect(readCond('企業版ふるさと納税')).toMatchObject({ aud: [], words: ['企業版ふるさと納税'] });
    expect(readCond('企業誘致の補助金')).toMatchObject({ aud: [], words: ['企業誘致'] });
  });

  it('地域・対象・ことば1〜3つ・種類1〜4つを、決まった種の乱数で組み立てた6000の言い方', () => {
    const r = rng(20261204);
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
    const SHAPES: readonly (readonly number[])[] = [[1], [1, 1], [2], [1, 1, 1], [3], [2, 1], [1, 2]];
    let read = 0;
    for (let i = 0; i < 6000; i++) {
      const shape = pick(SHAPES);
      const need = shape.reduce((s, x) => s + x, 0);
      const words: Part[] = [];
      while (words.length < need) {
        const w = pick(WORDS);
        if (!words.some(x => x.word === w.word)) words.push(w);
      }
      const nk = Math.floor(r() * 4) + 1;
      const kinds = Array.from({ length: nk }, () => pick(KINDS));
      // 4つに1つは、はじめの種類に対象をじかに付ける（はじめの種類は、名前から種類をはずす種類）
      const attach = r() < 0.25 ? pick(ATTACH) : undefined;
      if (attach) kinds[0] = pick(LOOSE);
      const ok = expectBuilt({
        area: pick(AREAS),
        aud: pick(AUDS),
        words,
        shape,
        join: [pick(JOIN), pick(JOIN)],
        alt: [pick(ALT), pick(ALT)],
        kinds,
        kindJoin: Array.from({ length: nk - 1 }, () => pick(KIND_JOIN)),
        toKind: pick(TO_KIND),
        filler: pick(FILLERS),
        tail: pick(TAILS),
        areaAt: pick(['front', 'front', 'afterAud', 'end'] as const),
        endJoin: pick(['の', ' ']),
        attach
      });
      if (ok) read++;
    }
    // 長すぎて見なかったもの（60文字より長い）は、一部だけ
    expect(read).toBeGreaterThan(4500);
  });
});

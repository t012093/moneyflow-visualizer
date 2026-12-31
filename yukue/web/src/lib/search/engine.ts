/**
 * 「さがす」の中心。そろえておいた項目（Corpus）を、ことばでさがして点数をつけ、種類ごとに上から返す。
 *
 * 決まり：
 *   ・全角と半角、大文字と小文字、カタカナとひらがなのちがいは気にしない（lib/text.ts の foldText）
 *   ・空白で区切ったことばは、すべてを含むものだけが当たる（どの欄に含まれていてもよい）
 *   ・点数は、ことばごとに「いちばん重い欄」の重みを足したもの。題に当たれば、説明に当たるより高い
 *   ・名前がことば全体とぴったり同じなら大きく加点し、ことばで始まるなら少し加点する
 *   ・府省・機関の欄がことば全体とぴったり同じもの（「国土交通省」とさがしたときの、国土交通省の事業）は、みな同じ点数にする。
 *     題が「国土交通省…」で始まる小さな事業ではなく、その府省の大きな事業から（金額・日付の順に）並ぶように
 *   ・同じ点数なら、種類ごとの並び（新しい順・金額の大きい順など。Doc.rank）、それも同じならデータの順
 *   ・かなの終わりの長音（ー）は、ことばの側で外してくらべる（「コンピューター」と「コンピュータ」は、どちらでも両方に当たる）。
 *     ただし外すのは、3つ以上の音が残るときだけ（「カー」を「か」にすると、関係のないものに当たる）。
 *     外したことばは、別のことばの途中で切れる所（「エコカ」と「エコカンパニー」）には当てない
 *   ・3文字までのカタカナのことば（「レジ」）は、長いことばの一部（「クレジット」「レジリエンス」）にも当たりやすいので、
 *     カタカナで、そのことばだけで書いてあるもの（前にもうしろにも、カタカナと長音が続かない）を先に出す。当たるもの自体は減らさない（howWritten）
 *   ・3文字までの英字のことば（「IT」「EV」）は、ほかの英字のことばの一部（「digital」「development」）には当てない（yukue/shared/spellings.ts の wordAt）
 *   ・カタカナだけのことばは、物の名前（「レジ」「パソコン」）のことが多いので、制度の「確かめること」（FieldSpec.kana の欄）も見る
 *   ・府省や公的な団体の略した名前（「国交省」「JICA」。yukue/shared/offices.ts）は、データに書いてある正式な名前でもさがす。どちらかがあれば当たり。
 *     正式な名前でもさがしたことは、画面で伝える（officeSay）
 *   ・同じことばの、ほかの書き方（「子供」「こども」「子ども」、「手当て」、「高校の無償化」と「高校無償化」。yukue/shared/spellings.ts）でも当たる
 *   ・13桁の法人番号（空白やハイフンが入っていてもよい）は、その支出先に直接当てる。6桁の事業IDも同じ
 *   ・議案の番号（「衆議院14号」「第221回国会・衆議院14号」「衆法14号」。yukue/shared/billNo.ts）は、その番号の法案に直接当てる。ほかのことばは、いつもの決まりで
 *   ・ことばは QUERY_MAX 文字まで。それより長いことばは、はじめの QUERY_MAX 文字でさがし、切ったことを Query.clipped で伝える
 * 種類ごとの並べ方とは別に、種類（まとまり）の並べ方は orderKinds に書く。
 */
import { billNo, billWords, isBillOf, type BillNumber } from '../../../../shared/billNo.ts';
import { SHORT_NAMES } from '../../../../shared/offices.ts';
import { holdsWord, otherSpellings, wordAt } from '../../../../shared/spellings.ts';
import { foldText, foldWidth, markTerms, queryTerms, toHiragana, type TextPart } from '../text.ts';
import { BONUS, SEARCH_KINDS, type Corpus, type Doc, type FieldSpec, type KindResult, type SearchHit, type SearchKind, type SearchOptions, type ShortFound, type Strength } from './types.ts';

/** 1つの種類について、はじめに出す件数 */
export const FIRST_LIMIT = 5;

type FieldValue = string | readonly string[] | null | undefined;

/** 欄の値を、そろえた1つの文字列にする。並び（別名など）は改行でつなぐ（ことばは改行をまたがない） */
export function foldField(v: FieldValue): string {
  if (v == null) return '';
  if (typeof v === 'string') return foldText(v);
  return v
    .map(foldText)
    .filter(Boolean)
    .join('\n');
}

/** ひらがなを、当たらない記号にする。カタカナのことばだけで見る欄（FieldSpec.kana）で、「イカ」が「…していないか」に当たらないように */
function katakanaOnly(v: FieldValue): FieldValue {
  const drop = (s: string): string => s.normalize('NFKC').replace(/[ぁ-ゖ]/g, '・');
  return v == null ? v : typeof v === 'string' ? drop(v) : v.map(drop);
}

/** 欄の値を、画面に出す1つの文字列にする（並びは「、」でつなぐ） */
export function rawField(v: FieldValue): string {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  return v.filter(Boolean).join('、');
}

/** 1件を、さがしやすい形にする（そろえるのは、ここで1回だけ）。kana は、カタカナのことばのときだけ見る欄の番号（FieldSpec.kana） */
export function makeDoc(values: readonly FieldValue[], rank: number, extra: { code?: string; bill?: string; noise?: boolean; kana?: number } = {}): Doc {
  const f = values.map((v, k) => foldField(k === extra.kana ? katakanaOnly(v) : v));
  const doc: Doc = { f, all: f.filter((v, k) => v && k !== extra.kana).join('\n'), rank: Number.isFinite(rank) ? rank : 0 };
  const kana = extra.kana === undefined ? '' : f[extra.kana];
  if (kana) doc.kana = kana;
  if (extra.code) doc.code = extra.code;
  if (extra.bill) doc.bill = extra.bill;
  if (extra.noise) doc.noise = true;
  return doc;
}

/* ---------- ことば ---------- */

export interface Query {
  /** 打ったままのことば（前後の空白を除く） */
  text: string;
  /** そろえたことば（同じことばは1つに） */
  terms: string[];
  /** terms のうち、終わりの長音を外したもの（別のことばの途中で切れている所には当てない。hasTerm） */
  cut: ReadonlySet<string>;
  /** terms のうち、府省や団体の略した名前と、その正式な名前。どちらの名前でも当てる（hasWord） */
  offices: ReadonlyMap<string, Office>;
  /** terms のうち、ほかの書き方もあるもの（「子供手当」→「子ども手当」「こども手当」）と、その書き方。どれでも当てる（hasWord） */
  spelled: ReadonlyMap<string, readonly string[]>;
  /** terms のうち、カタカナだけで打ったもの */
  kana: ReadonlySet<string>;
  /** terms のうち、SHORT_KANA 文字までのカタカナで打ったものと、打ったままのことば（全角にそろえたもの） */
  short: ReadonlyMap<string, string>;
  /** そろえたことばを、1つの空白でつないだもの（名前とくらべる） */
  whole: string;
  /** whole の、読みかえ：略した名前を正式な名前にしたもの、ほかの書き方にしたもの。はじめは whole そのもの */
  readings: readonly string[];
  /** 13桁の法人番号として読めるとき、その数字 */
  corp: string | null;
  /** 6桁の事業IDとして読めるとき、その数字 */
  projectId: string | null;
  /** 議案の番号として読めるところがあるとき、その番号と、それを除いたことば */
  bill: { numbers: readonly BillNumber[]; rest: Query } | null;
  /** 打ったことばが QUERY_MAX 文字より長く、はじめの QUERY_MAX 文字だけでさがした（text も、切ったあとのことば） */
  clipped: boolean;
}

/**
 * さがすことばの長さの上限（文字）。いちばん長い題（いまのデータで二百字あまり）の倍よりも長い。
 * これより長いことばはどれにも当たらないので、はじめのこれだけでさがす。
 * 何万字のことばがリンクで来ても、さがす仕事と、画面に出す見出しの長さが、ここで決まる
 */
export const QUERY_MAX = 500;

/** 前後の空白を除いたことばを、はじめの max 文字までにする（サロゲートペアの途中では切らない） */
export function clipQuery(text: string, max: number = QUERY_MAX): { text: string; clipped: boolean } {
  const t = text.trim();
  // 長さ（UTF-16 の数）が max 以下なら、文字の数も max 以下
  if (t.length <= max) return { text: t, clipped: false };
  let out = '';
  let n = 0;
  for (const ch of t) {
    if (n === max) return { text: out.trim(), clipped: true };
    out += ch;
    n++;
  }
  return { text: t, clipped: false };
}

/**
 * 見出しと読み上げで「」に入れて引くときの、ことばの長さ（文字の数）。事業の名前のほとんど（9割より多く）は、この長さに入る。
 * さがすのは QUERY_MAX 文字までのことばで、その全部は、さがす箱にだけ残す
 */
export const QUOTE_MAX = 40;

/** 見出し・読み上げに引くことば。QUOTE_MAX 文字を超えるときは、はじめの QUOTE_MAX 文字に「…」を付ける（文字の途中では切らない） */
export function quoteText(text: string, max: number = QUOTE_MAX): string {
  const { text: head, clipped } = clipQuery(text, max);
  return clipped ? `${head}…` : head;
}

/** 番号の区切りに使われる文字（空白・ハイフンのなかま。日本語入力で打った「ー」も含める） */
const NUMBER_SEPARATORS = /[\s\-‐‑‒–—―−ー]/g;

/** 前の字と組になって1つの音になる、小さいかな（「しゃ」「ちぇ」の「ゃ」「ぇ」）。「っ」は1つの音に数える */
const SMALL_KANA = /[ぁぃぅぇぉゃゅょゎ]/g;

/** 音の数（「こんぴゅーた」は こ・ん・ぴゅ・ー・た の5つ。「しゃわ」は2つ） */
const moraCount = (s: string): number => s.length - (s.match(SMALL_KANA)?.length ?? 0);

/** 長音を外したあとに、これだけの音が残るときだけ外す（「かー」「ごー」「つあー」は、外すと「か」「ご」「つあ」になり、関係のないものに当たる） */
export const MIN_TRIMMED_MORAE = 3;

/**
 * かな（そろえたあとなので、ひらがな）の終わりの長音を外す。「こんぴゅーたー」→「こんぴゅーた」、「でーたー」→「でーた」。
 * 外したあとに3つより少ない音しか残らないことば（「かー」「ごー」「つあー」）と、長音だけのことばは、そのまま
 */
export function trimLongVowel(term: string): string {
  const m = /([ぁ-ゖ])ー+$/.exec(term);
  if (!m) return term;
  const stem = term.slice(0, m.index + 1);
  return moraCount(stem) >= MIN_TRIMMED_MORAE ? stem : term;
}

/** 「ん」や小さいかなで始まることばはない。長音を外したことばのすぐあとにこれが続くなら、そこは別のことばの途中（「えこか」と「えこかんぱにー」） */
const MID_WORD = /[ぁぃぅぇぉっゃゅょゎん]/;

/**
 * text が term を含むか。cut（長音を外したことば）のときは、別のことばの途中で切れている所は数えない。
 * 長音が続く所（「えこかー」）、ことばの終わり、漢字や記号が続く所、ほかのかなが続く所（「こんぴゅーたしすてむ」）は数える
 */
export function hasTerm(text: string, term: string, cut: boolean): boolean {
  if (!cut) return holdsWord(text, term);
  let at = text.indexOf(term);
  while (at >= 0) {
    const next = text[at + term.length];
    if (next === undefined || !MID_WORD.test(next)) return true;
    at = text.indexOf(term, at + 1);
  }
  return false;
}

/** 略した名前で打ったことば（「国交省」）と、データに書いてある名前（「国土交通省」。folded は、そろえた形） */
export interface Office {
  typed: string;
  name: string;
  folded: string;
}
/** 略した名前（そろえた形）から */
const OFFICES: ReadonlyMap<string, string> = new Map(Object.entries(SHORT_NAMES).map(([short, name]) => [foldText(short), name]));

/** さがすことば term の、読みかえ：略した名前の正式な名前と、ほかの書き方 */
const formsOf = (term: string, q: MarkQuery): readonly string[] => {
  const office = q.offices?.get(term);
  const spelled = q.spelled?.get(term) ?? [];
  return office ? [office.folded, ...spelled] : spelled;
};

/** text（そろえた文）に、さがすことば term があるか。略した名前なら正式な名前で、ほかの書き方があることばならその書き方で、書いてあってもよい */
export const hasWord = (text: string, term: string, q: MarkQuery): boolean => hasTerm(text, term, q.cut.has(term)) || formsOf(term, q).some(f => holdsWord(text, f));

/** 府省や団体の略した名前（「国交省」「JICA」）でさがしたとき、正式な名前でもさがしていること。無ければ '' */
export const officeSay = (q: Pick<Query, 'offices'>): string => [...q.offices.values()].map(o => `「${o.typed}」は、「${o.name}」でもさがしています。`).join('');

/** これまでの長さのカタカナのことばは、そのことばだけで書いてあるものを先に出す（howWritten） */
export const SHORT_KANA = 3;

/** カタカナと長音 */
const KATAKANA = /[ァ-ヶー]/;
const KATAKANA_WORD = /^[ァ-ヶ][ァ-ヶー]*$/;

/**
 * text（書いてあるまま）の中で、短いことば term（そろえたもの）が当たっている所。カタカナで書いてある所だけを読みわける。
 * alone：そのことばだけで書いてある（すぐ前にも、すぐあとにも、カタカナと長音が無い）。longer：それを含む、ひと続きのカタカナ。
 * ひらがなの所（まじった所も）は、どちらでもない：「ごみ」は「ゴミ」と同じことば、「ひとり親」「確かめられる」は「トリ」「カメラ」ではないが、字からは分からない。
 * 終わりの長音のちがい（「サーバ」と「サーバー」）は、さがすときと同じく、3つ以上の音があることばなら、ちがうことばとはみなさない
 */
function kanaSpots(text: string, term: string): { alone: boolean; longer: string | null }[] {
  const written = foldWidth(text);
  const folded = toHiragana(written);
  const out: { alone: boolean; longer: string | null }[] = [];
  for (let at = folded.indexOf(term); at >= 0; at = folded.indexOf(term, at + 1)) {
    if (!KATAKANA_WORD.test(written.slice(at, at + term.length))) {
      out.push({ alone: false, longer: null });
      continue;
    }
    let from = at;
    let to = at + term.length;
    if (moraCount(term) >= MIN_TRIMMED_MORAE) while (written[to] === 'ー') to++;
    const end = to;
    while (from > 0 && KATAKANA.test(written[from - 1] ?? '')) from--;
    while (KATAKANA.test(written[to] ?? '')) to++;
    const alone = from === at && to === end;
    out.push({ alone, longer: alone ? null : written.slice(from, to) });
  }
  return out;
}

/**
 * 短いカタカナのことばが、1件（values は、項目のもとの欄）に、どう書いてあるか。
 * alone：どのことばにも、そのことばだけで書いてある所がある。unsure：ひらがなの所があり、そのことばかどうかが分からない。inside：長いことばの一部だけ
 */
function howWritten(values: readonly string[], q: Pick<Query, 'short'>): 'alone' | 'unsure' | 'inside' {
  const words = [...q.short.keys()].map(t => values.flatMap(v => kanaSpots(v, t)));
  if (words.every(spots => spots.some(s => s.alone))) return 'alone';
  return words.some(spots => spots.some(s => !s.alone && !s.longer)) ? 'unsure' : 'inside';
}

/** 例に引く、長いことばの数と、その長さ（これより長いひと続きは、帯の1文に引かない） */
const SHORT_EXAMPLES = 3;
const LONGER_MAX = 12;

export function parseQuery(input: string): Query {
  // 長すぎることばは、そろえる前に切る（そろえるのも、くらべるのも、切ったあとのことばだけ）
  const { text, clipped } = clipQuery(input);
  // 終わりの長音を外したことばは、長音のある書き方にも、ない書き方にも含まれる（部分一致でさがすので）
  const typed = queryTerms(text);
  const cut = new Set<string>();
  for (const t of typed) {
    const s = trimLongVowel(t);
    if (s !== t) cut.add(s);
  }
  const terms = [...new Set(typed.map(trimLongVowel))];
  const kana = new Set<string>();
  const short = new Map<string, string>();
  const offices = new Map<string, Office>();
  for (const w of text.normalize('NFKC').split(/\s+/)) {
    const term = trimLongVowel(foldText(w));
    const name = OFFICES.get(term);
    if (name && !offices.has(term)) offices.set(term, { typed: w, name, folded: foldText(name) });
    if (!KATAKANA_WORD.test(w)) continue;
    kana.add(term);
    if (w.length <= SHORT_KANA && !short.has(term)) short.set(term, w);
  }
  const spelled = new Map(terms.map(t => [t, otherSpellings(t)] as const).filter(([, other]) => other.length));
  // 読みかえ：打ったままと、どのことばも同じ番目の書き方にしたもの（「子供 医療」→「子ども 医療」「こども 医療」）
  const forms = Math.max(1, ...[...spelled.values()].map(other => other.length));
  const readings = Array.from({ length: forms }, (_, i) => terms.map(t => offices.get(t)?.folded ?? spelled.get(t)?.[i] ?? t).join(' '));
  const folded = foldText(text);
  // 全角の数字やハイフンは foldText（NFKC）で半角になる。区切りを取って、数字だけかを見る
  const compact = folded.replace(NUMBER_SEPARATORS, '');
  const bill = billWords(text);
  return {
    text,
    terms,
    cut,
    offices,
    spelled,
    kana,
    short,
    whole: terms.join(' '),
    readings: [...new Set([terms.join(' '), ...readings])],
    corp: /^\d{13}$/.test(compact) ? compact : null,
    projectId: /^\d{6}$/.test(folded) ? folded : null,
    bill: bill && { numbers: bill.numbers, rest: parseQuery(bill.rest) },
    clipped
  };
}

/**
 * さがすことばの決まり。そろえた文 all が、ことばを全部含むか（ことばが無ければ true）。
 * 「さがす」と、事業・支出先の一覧（lib/projects.ts）が、どちらもこれで決めるので、同じことばなら同じものが見つかる
 */
export const hasAllWords = (all: string, q: MarkQuery): boolean => q.terms.every(t => hasWord(all, t, q));

/** ことば全体が番号（13桁の法人番号・6桁の予算事業ID）で、その番号とぴったり同じか。番号の途中には当てない */
export const isCodeOf = (code: string | undefined, q: Query): boolean => !!code && (code === q.corp || code === q.projectId);

/** ことばの中の議案の番号が指す法案か（番号のほかにことばがあっても） */
export const isBillAsked = (doc: Pick<Doc, 'bill'>, q: Pick<Query, 'bill'>): boolean => !!doc.bill && !!q.bill?.numbers.some(n => isBillOf(n, doc.bill!));

/** 何かをさがせることばか（空白だけではないか） */
export const hasQuery = (q: Query): boolean => q.terms.length > 0;

/* ---------- 1件の点数 ---------- */

export interface Scored {
  score: number;
  exact: boolean;
  /** 府省・機関の欄が、ことば全体とぴったり同じ */
  org: boolean;
  /** 題に、すべてのことばを含む */
  titled: boolean;
}

/** 名前の終わりの長音も、ことばと同じように外してくらべる（「データー」という名前は「データ」とぴったり同じ） */
const trimNameLong = (name: string): string => (name.includes(' ') ? name.split(' ').map(trimLongVowel).join(' ') : trimLongVowel(name));

/**
 * 名前の欄（複数の名前は改行でつないである）が、ことば全体とぴったり同じか（2）、ことばで始まるか（1）。
 * cutEnd（終わりのことばが、長音を外したもの）のときは、名前が別のことばの途中で切れる所で始まりとはみなさない
 */
function nameMatch(value: string, whole: string, cutEnd: boolean): 0 | 1 | 2 {
  if (!value || !whole) return 0;
  let best: 0 | 1 | 2 = 0;
  for (const name of value.includes('\n') ? value.split('\n') : [value]) {
    if (name === whole || trimNameLong(name) === whole) return 2;
    if (name.startsWith(whole) && !(cutEnd && MID_WORD.test(name[whole.length] ?? ''))) best = 1;
  }
  return best;
}

/** 1件に、ことば term（q のことばの1つ）があるか。カタカナのことばなら、kana の欄も見る */
export const docHas = (doc: Doc, term: string, q: Query): boolean =>
  hasWord(doc.all, term, q) || (doc.kana !== undefined && q.kana.has(term) && hasTerm(doc.kana, term, q.cut.has(term)));

/** 当たらなければ null */
export function scoreDoc(doc: Doc, fields: readonly FieldSpec[], q: Query): Scored | null {
  if (isCodeOf(doc.code, q)) return { score: BONUS.exact * 2, exact: true, org: false, titled: true };
  if (!q.terms.length) return null;
  if (q.bill && isBillAsked(doc, q)) {
    const rest = q.bill.rest.terms.length ? scoreDoc(doc, fields, q.bill.rest) : { score: 0, org: false, titled: true };
    if (rest) return { ...rest, score: rest.score + BONUS.exact * 2, exact: true };
  }
  const { cut } = q;
  if (!q.terms.every(t => docHas(doc, t, q))) return null;
  let score = 0;
  const title = doc.f[0] ?? '';
  let titled = true;
  for (const t of q.terms) {
    if (titled && !hasWord(title, t, q)) titled = false;
    let best = 0;
    for (let k = 0; k < fields.length; k++) {
      const spec = fields[k];
      const v = doc.f[k];
      if (spec && v && spec.w > best && hasWord(v, t, q)) best = spec.w;
    }
    score += best;
  }
  let named: 0 | 1 | 2 = 0;
  let org = false;
  const cutEnd = cut.size > 0 && cut.has(q.terms[q.terms.length - 1] ?? '');
  for (let k = 0; k < fields.length; k++) {
    const spec = fields[k];
    const v = doc.f[k] ?? '';
    if (spec?.org && !org && v && q.readings.includes(v)) org = true;
    if (!spec?.name) continue;
    for (const w of q.readings) {
      if (named === 2) break;
      const m = nameMatch(v, w, cutEnd);
      if (m > named) named = m;
    }
  }
  if (named === 2) score += BONUS.exact;
  // 府省・機関の名前でさがしたときは、その府省・機関のものをみな同じ点数にする（題の書き出しで差をつけない）
  else if (org) score = BONUS.org;
  else if (named === 1) score += BONUS.prefix;
  return { score, exact: named === 2, org, titled };
}

/* ---------- 当たった所の抜き出し ---------- */

const BEFORE = 14;
const AFTER = 36;

/** 印を付けることば（Query のうち、くらべるのに使うもの） */
export interface MarkQuery {
  terms: readonly string[];
  cut: ReadonlySet<string>;
  offices?: ReadonlyMap<string, Office>;
  spelled?: ReadonlyMap<string, readonly string[]>;
}

/**
 * さがしたことばに当たった所に、印を付けるための区切り（lib/text.ts の markTerms）。当たり方は hasTerm と同じ：終わりの長音を外したことばは、
 * 別のことばの途中で切れている所には付けず、長音が続いていれば、そこまで付ける（「コンピューター」とさがして、最後の「ー」だけを残さない）。
 * 略した名前でさがしたときの正式な名前と、ほかの書き方にも付ける
 */
export function markQuery(text: string, q: MarkQuery): TextPart[] {
  const terms = q.terms.flatMap(t => [t, ...formsOf(t, q)]);
  return markTerms(text, terms, (folded, at, term) => {
    if (wordAt(folded, term, at) !== at) return -1;
    let end = at + term.length;
    if (!q.cut.has(term)) return end;
    if (MID_WORD.test(folded[end] ?? '')) return -1;
    while (folded[end] === 'ー') end++;
    return end;
  });
}

/** text の中の、ことば q.terms の前後。1か所に入りきらないことばは、そのことばの前後も。書いてある順に並べ、離れた所は「…」でつなぐ（重なる所・となり合う所は、ひとつづきに） */
function aroundTerms(text: string, q: MarkQuery): string {
  const spans: { from: number; to: number }[] = [];
  let left = q.terms;
  while (left.length) {
    const parts = markQuery(text, { ...q, terms: left });
    const at = parts.findIndex(p => p.hit);
    if (at < 0) break;
    const start = parts.slice(0, at).reduce((n, p) => n + p.text.length, 0);
    const span = { from: Math.max(0, start - BEFORE), to: Math.min(text.length, start + AFTER) };
    spans.push(span);
    // はじめに当たったことばは、必ず入っている（入っていなくても、くり返さない）
    const hit = foldText(parts[at]?.text ?? '');
    const first = left.find(t => hasTerm(hit, t, false) || hasWord(hit, t, q));
    const seen = foldText(text.slice(span.from, span.to));
    left = left.filter(t => t !== first && !hasWord(seen, t, q));
  }
  const runs: { from: number; to: number }[] = [];
  for (const s of spans.sort((a, b) => a.from - b.from)) {
    const last = runs.at(-1);
    if (last && s.from <= last.to + 1) last.to = Math.max(last.to, s.to);
    else runs.push({ ...s });
  }
  if (!runs.length) return '';
  return `${runs[0]!.from > 0 ? '…' : ''}${runs.map(r => text.slice(r.from, r.to)).join('…')}${runs.at(-1)!.to < text.length ? '…' : ''}`;
}

/**
 * 題にないことばが当たったとき、どこに当たったかを短く抜き出す（「説明：…年金・医療・介護…」）。
 * 抜き出してよい欄（FieldSpec.ex）だけを見る。題にすべてのことばがあれば undefined。題に無いことばが2つ以上あれば、そのどれもが見えるまで、
 * 同じ欄のほかの所・ほかの欄からも抜き出す（「 ／ 」でつなぐ）。
 * FieldSpec.kana の欄は、カタカナのことば（Query.kana）だけを見る
 */
export function excerptOf(doc: Doc, fields: readonly FieldSpec[], raw: readonly string[], q: Pick<Query, 'terms' | 'cut' | 'offices' | 'spelled' | 'kana'>): string | undefined {
  const title = doc.f[0] ?? '';
  let missing = q.terms.filter(t => !hasWord(title, t, q));
  const out: string[] = [];
  for (let k = 1; k < fields.length && missing.length; k++) {
    const spec = fields[k];
    const v = doc.f[k];
    const text = raw[k];
    if (!spec?.ex || !v || !text) continue;
    const here = missing.filter(t => (!spec.kana || q.kana.has(t)) && hasWord(v, t, q));
    const piece = here.length ? aroundTerms(text.replace(/\s+/g, ' ').trim(), { ...q, terms: here }) : '';
    if (!piece) continue;
    out.push(`${spec.label ? spec.label + '：' : ''}${piece}`);
    missing = missing.filter(t => !here.includes(t));
  }
  return out.length ? out.join(' ／ ') : undefined;
}

/* ---------- 1つの種類をさがす ---------- */

/** 行（もとの欄）の中の、短いことばを一部に含む長いことば。出てくる順に、重ならないように */
function longerWords(rows: readonly (readonly string[])[], q: Query): string[] {
  const out = new Set<string>();
  for (const values of rows) {
    for (const t of q.short.keys()) {
      for (const v of values) for (const s of kanaSpots(v, t)) if (s.longer && s.longer.length <= LONGER_MAX) out.add(s.longer);
    }
    if (out.size >= SHORT_EXAMPLES) break;
  }
  return [...out].slice(0, SHORT_EXAMPLES);
}

interface Cand {
  i: number;
  /** 短いカタカナのことばが、カタカナで、そのことばだけで書いてある（ほかのことばでさがしたときは、どれも false） */
  alone: boolean;
  score: number;
  rank: number;
  exact: boolean;
}

/** 並び：短いカタカナのことばだけで書いてあるもの → 点数の高い順 → rank の大きい順 → データの順 */
const before = (a: Cand, b: Cand): boolean =>
  a.alone !== b.alone ? a.alone : a.score > b.score || (a.score === b.score && (a.rank > b.rank || (a.rank === b.rank && a.i < b.i)));

/**
 * 1つの種類をさがす。当たった件数と、上から limit 件を返す。
 * 当たったものを全部並べかえずに、上位 limit 件だけを手元に置いておく（何千件当たっても重くならないように）。
 */
export function searchCorpus(corpus: Corpus, q: Query, limit: number = FIRST_LIMIT, opts: { noise?: boolean } = {}): KindResult {
  const top: Cand[] = [];
  let total = 0;
  let hidden = 0;
  let exact = false;
  let strength: Strength = 0;
  const { docs, fields } = corpus;
  const cap = Math.max(0, Math.floor(limit));
  const short: ShortFound | null = q.short.size ? { alone: 0, unsure: 0, inside: 0, hidden: 0, longer: [] } : null;
  for (let i = 0; i < docs.length; i++) {
    const doc = docs[i];
    if (!doc) continue;
    const s = scoreDoc(doc, fields, q);
    if (!s) continue;
    const as = short ? howWritten(corpus.raw(i), q) : null;
    const alone = as === 'alone';
    if (doc.noise && !opts.noise) {
      hidden++;
      if (short && as !== 'inside') short.hidden++;
      continue;
    }
    total++;
    if (short && as) short[as]++;
    if (s.exact) exact = true;
    if (s.exact || s.org) strength = 2;
    else if (s.titled && strength < 1) strength = 1;
    if (!cap) continue;
    const c: Cand = { i, alone, score: s.score, rank: doc.rank, exact: s.exact };
    if (top.length === cap) {
      const last = top[cap - 1];
      if (!last || !before(c, last)) continue;
      top.pop();
    }
    // 上位の並びの中の、入る場所をさがして入れる（cap は小さいので、前から見れば足りる）
    let at = top.length;
    while (at > 0) {
      const prev = top[at - 1];
      if (!prev || before(prev, c)) break;
      at--;
    }
    top.splice(at, 0, c);
  }
  const hits: SearchHit[] = top.map(c => {
    const doc = docs[c.i] as Doc;
    const hit: SearchHit = { ...corpus.hit(c.i), score: c.score, exact: c.exact };
    // 番号で当たった法案：行に番号が出ていなければ、番号を見せる
    const asked = doc.bill && isBillAsked(doc, q) ? q.bill : null;
    const no = asked && !hit.context.includes(billNo(doc.bill!)) ? `議案の番号：${billNo(doc.bill!)}` : '';
    const words = asked ? asked.rest : q;
    const excerpt = [no, words.terms.length ? excerptOf(doc, fields, corpus.raw(c.i), words) : ''].filter(Boolean).join(' ／ ');
    if (excerpt) hit.excerpt = excerpt;
    return hit;
  });
  if (short) short.longer = longerWords(top.filter(c => !c.alone).map(c => corpus.raw(c.i)), q);
  return { kind: corpus.kind, total, hidden, hits, exact, strength, ...(short ? { short } : {}) };
}

export type Corpora = Partial<Record<SearchKind, Corpus>>;

export interface SearchResults {
  query: Query;
  /** さがせた種類の結果（データがまだ無い種類は入らない） */
  kinds: Partial<Record<SearchKind, KindResult>>;
}

/** 手元にあるすべての種類をさがす */
export function searchAll(corpora: Corpora, text: string, opts: SearchOptions = {}): SearchResults {
  const query = parseQuery(text);
  const kinds: Partial<Record<SearchKind, KindResult>> = {};
  for (const kind of SEARCH_KINDS) {
    const corpus = corpora[kind];
    if (!corpus) continue;
    kinds[kind] = searchCorpus(corpus, query, opts.limits?.[kind] ?? FIRST_LIMIT, { noise: opts.noise });
  }
  return { query, kinds };
}

/**
 * 種類（まとまり）を出す順。
 * 決まり：短いカタカナのことばだけで書いてあるもの（ShortFound.alone）がある種類が、いちばん先（ひらがなで書いてあるもののほうが多い
 * 「ゴミ」のようなことばでは、カタカナのものがある種類を特別にしない）。そのあとは、当たり方の強い種類を先に出す。強さは3段階（types.ts の Strength）。
 *   ① 名前、または府省・機関の名前が、ことばとぴったり同じものがある種類（法人番号・事業IDが当たった種類も）
 *   ② 題にすべてのことばを含むものがある種類
 *   ③ 説明や府省の名前の一部などにだけ当たった種類（「防衛」とさがして、防衛省の事業に当たった、など）
 * 同じ段階の中は、決まった順（SEARCH_KINDS）のまま。
 * 「国債」とさがして、名前が「国債（借金）」（別名「国債」）の予算の項目が、題に「国債」を含むだけの動きの下に沈まないように。
 * また、府省の名前に当たっただけの何千件の事業が、題に当たった制度より先に来ないように。
 * 「国土交通省」とさがしたときは、国土交通省の動き・事業・データが①になり、名前が「国土交通省」の支出先1件だけが
 * 事業より先に来ることはない（同じ段階なので、決まった順で事業が先）。
 * 点数そのものを種類をまたいでくらべないのは、種類によって欄の数も件数もちがい、くらべても意味がないから。
 */
export function orderKinds(results: readonly Pick<KindResult, 'kind' | 'strength' | 'short'>[]): SearchKind[] {
  const pos = (k: SearchKind): number => SEARCH_KINDS.indexOf(k);
  const sum = (key: 'inside' | 'unsure'): number => results.reduce((n, r) => n + (r.short?.[key] ?? 0), 0);
  const lift = sum('inside') > sum('unsure');
  const alone = (r: Pick<KindResult, 'short'>): number => (lift && r.short?.alone ? 1 : 0);
  return [...results].sort((a, b) => alone(b) - alone(a) || b.strength - a.strength || pos(a.kind) - pos(b.kind)).map(r => r.kind);
}

/** 当たったものが1件でもあるか（ことばの例をえらぶとき用。全部を数えずに、見つけたところでやめる） */
export function anyMatch(corpus: Corpus, q: Query): boolean {
  for (const doc of corpus.docs) {
    if (!doc.noise && scoreDoc(doc, corpus.fields, q)) return true;
  }
  return false;
}

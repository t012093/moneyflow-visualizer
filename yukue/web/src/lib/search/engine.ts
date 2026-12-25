/**
 * 「さがす」の中心。そろえておいた項目（Corpus）を、ことばでさがして点数をつけ、種類ごとに上から返す。
 *
 * 決まり：
 *   ・全角と半角、大文字と小文字、カタカナとひらがなのちがいは気にしない（shared/words.ts の foldText）
 *   ・ほかの書き方（「障がい」と「障害」、「厚労省」と「厚生労働省」。shared/words.ts の表）でも当てる。点数は、打ったことばに当たったときと同じ。
 *     打ったままでは当たらず、ほかの書き方で当たったものがあれば、その書き方を返す（KindResult.via）。画面はそれを言う（view.ts の waysNote）
 *   ・関係のない語の途中に、たまたま同じ字が入っているだけの所（「京都」の「東京都」、「EV」の「event」）には当てない（shared/words.ts の strayAt）
 *   ・空白で区切ったことばは、すべてを含むものだけが当たる（どの欄に含まれていてもよい）
 *   ・点数は、ことばごとに「いちばん重い欄」の重みを足したもの。題に当たれば、説明に当たるより高い
 *   ・名前がことば全体とぴったり同じなら大きく加点し、ことばで始まるなら少し加点する
 *   ・府省・機関の欄がことば全体とぴったり同じもの（「国土交通省」とさがしたときの、国土交通省の事業）は、みな同じ点数にする。
 *     題が「国土交通省…」で始まる小さな事業ではなく、その府省の大きな事業から（金額・日付の順に）並ぶように
 *   ・同じ点数なら、種類ごとの並び（新しい順・金額の大きい順など。Doc.rank）、それも同じならデータの順
 *   ・かなの終わりの長音（ー）は、ことばの側で外してくらべる（「コンピューター」と「コンピュータ」は、どちらでも両方に当たる）。
 *     ただし外すのは、3つ以上の音が残るときだけ（「カー」を「か」にすると、関係のないものに当たる）。
 *     外したことばは、別のことばの途中で切れる所（「エコカ」と「エコカンパニー」）には当てない
 *   ・13桁の法人番号（空白やハイフンが入っていてもよい）は、その支出先に直接当てる。6桁の事業IDも同じ
 *   ・ことばは QUERY_MAX 文字まで。それより長いことばは、はじめの QUERY_MAX 文字でさがし、切ったことを Query.clipped で伝える
 * 種類ごとの並べ方とは別に、種類（まとまり）の並べ方は orderKinds に書く。
 */
import { hasWay, strayAt, wayEnd, waysOf, type Way } from '../../../../shared/words.ts';
import { foldText, markTerms, searchText, typedWords, wordEnd, type TextPart } from '../text.ts';
import { BONUS, SEARCH_KINDS, type Corpus, type Doc, type FieldSpec, type KindResult, type SearchHit, type SearchKind, type SearchOptions, type Strength } from './types.ts';

/** 1つの種類について、はじめに出す件数 */
export const FIRST_LIMIT = 5;

type FieldValue = string | readonly string[] | null | undefined;

/** 欄の値を、そろえた1つの文字列にする（searchText）。並び（別名など）は改行でつなぐ（ことばは改行をまたがない） */
export function foldField(v: FieldValue): string {
  if (v == null) return '';
  if (typeof v === 'string') return searchText(v);
  return v
    .map(searchText)
    .filter(Boolean)
    .join('\n');
}

/** 欄の値を、画面に出す1つの文字列にする（並びは「、」でつなぐ） */
export function rawField(v: FieldValue): string {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  return v.filter(Boolean).join('、');
}

/** 1件を、さがしやすい形にする（そろえるのは、ここで1回だけ） */
export function makeDoc(values: readonly FieldValue[], rank: number, extra: { code?: string; noise?: boolean } = {}): Doc {
  const f = values.map(foldField);
  const doc: Doc = { f, all: f.filter(Boolean).join('\n'), rank: Number.isFinite(rank) ? rank : 0 };
  if (extra.code) doc.code = extra.code;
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
  /** terms のそれぞれの、ほかの書き方（あるものだけ） */
  ways: ReadonlyMap<string, readonly Way[]>;
  /** そろえたことばを、1つの空白でつないだもの（名前とくらべる） */
  whole: string;
  /** whole と、それをほかの書き方にしたもの（先頭が whole。「厚労省」なら、そのあとに「厚生労働省」） */
  wholes: readonly string[];
  /** 13桁の法人番号として読めるとき、その数字 */
  corp: string | null;
  /** 6桁の事業IDとして読めるとき、その数字 */
  projectId: string | null;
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
 * text が term を含むか。関係のない語の途中（strayAt）は数えない。cut（長音を外したことば）のときは、別のことばの途中で切れている所も数えない。
 * 長音が続く所（「えこかー」）、ことばの終わり、漢字や記号が続く所、ほかのかなが続く所（「こんぴゅーたしすてむ」）は数える
 */
export function hasTerm(text: string, term: string, cut: boolean): boolean {
  for (let at = text.indexOf(term); at >= 0; at = text.indexOf(term, at + 1)) {
    if (!(cut && MID_WORD.test(text[at + term.length] ?? '')) && !strayAt(text, at, term)) return true;
  }
  return false;
}

/** ことばのまとまり（whole）の、ほかの書き方の数の上限 */
const MAX_WHOLES = 24;

export function parseQuery(input: string): Query {
  // 長すぎることばは、そろえる前に切る（そろえるのも、くらべるのも、切ったあとのことばだけ）
  const { text, clipped } = clipQuery(input);
  const terms: string[] = [];
  const cut = new Set<string>();
  const ways = new Map<string, readonly Way[]>();
  let wholes = [''];
  for (const word of typedWords(text)) {
    const folded = foldText(word);
    // 終わりの長音を外したことばは、長音のある書き方にも、ない書き方にも含まれる（部分一致でさがすので）
    const t = trimLongVowel(folded);
    if (t !== folded) cut.add(t);
    if (terms.includes(t)) continue;
    terms.push(t);
    const more = waysOf(word);
    if (more.length) ways.set(t, more);
    wholes = wholes.flatMap(w => [t, ...more.map(m => m.fold)].map(f => (w ? `${w} ${f}` : f))).slice(0, MAX_WHOLES);
  }
  const folded = foldText(text);
  // 全角の数字やハイフンは foldText（NFKC）で半角になる。区切りを取って、数字だけかを見る
  const compact = folded.replace(NUMBER_SEPARATORS, '');
  return {
    text,
    terms,
    cut,
    ways,
    whole: terms.join(' '),
    wholes,
    corp: /^\d{13}$/.test(compact) ? compact : null,
    projectId: /^\d{6}$/.test(folded) ? folded : null,
    clipped
  };
}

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
  /** 打ったままでは当たらなかったことばの、当たった書き方（あるときだけ） */
  via?: Way[];
}

/** 名前の終わりの長音も、ことばと同じように外してくらべる（「データー」という名前は「データ」とぴったり同じ） */
const trimNameLong = (name: string): string => (name.includes(' ') ? name.split(' ').map(trimLongVowel).join(' ') : trimLongVowel(name));

/**
 * 名前の欄（複数の名前は改行でつないである）が、ことば全体（wholes：打ったままのものと、ほかの書き方）とぴったり同じか（2）、ことばで始まるか（1）。
 * cutEnd（終わりのことばが、長音を外したもの）のときは、名前が別のことばの途中で切れる所で始まりとはみなさない
 */
function nameMatch(value: string, wholes: Query['wholes'], cutEnd: boolean): 0 | 1 | 2 {
  if (!value || !wholes[0]) return 0;
  let best: 0 | 1 | 2 = 0;
  for (const name of value.includes('\n') ? value.split('\n') : [value]) {
    if (wholes.includes(name) || wholes.includes(trimNameLong(name))) return 2;
    if (wholes.some((w, i) => name.startsWith(w) && (i ? wayEnd(name, 0, { fold: w }) : wordEnd(name, 0, w)) > 0 && !(!i && cutEnd && MID_WORD.test(name[w.length] ?? '')))) best = 1;
  }
  return best;
}

/** text が、ことば term を、打ったままか、ほかの書き方で含むか */
const holds = (text: string, term: string, q: MarkQuery): boolean => hasTerm(text, term, q.cut.has(term)) || !!q.ways?.get(term)?.some(w => hasWay(text, w));

/** 当たらなければ null */
export function scoreDoc(doc: Doc, fields: readonly FieldSpec[], q: Query): Scored | null {
  if (doc.code && (doc.code === q.corp || doc.code === q.projectId)) return { score: BONUS.exact * 2, exact: true, org: false, titled: true };
  if (!q.terms.length) return null;
  const { cut } = q;
  const via: Way[] = [];
  for (const t of q.terms) {
    if (hasTerm(doc.all, t, cut.has(t))) continue;
    const found = q.ways.get(t)?.filter(w => hasWay(doc.all, w)) ?? [];
    if (!found.length) return null;
    via.push(...found);
  }
  let score = 0;
  const title = doc.f[0] ?? '';
  let titled = true;
  for (const t of q.terms) {
    if (titled && !holds(title, t, q)) titled = false;
    let best = 0;
    for (let k = 0; k < fields.length; k++) {
      const spec = fields[k];
      const v = doc.f[k];
      if (spec && v && spec.w > best && holds(v, t, q)) best = spec.w;
    }
    score += best;
  }
  let named: 0 | 1 | 2 = 0;
  let org = false;
  const cutEnd = cut.size > 0 && cut.has(q.terms[q.terms.length - 1] ?? '');
  for (let k = 0; k < fields.length; k++) {
    const spec = fields[k];
    const v = doc.f[k] ?? '';
    // 改行のあとは、大文字の切れ目を空けた形（foldField）
    if (spec?.org && !org && v && q.wholes.some(w => v === w || v.startsWith(`${w}\n`))) org = true;
    if (!spec?.name || named === 2) continue;
    const m = nameMatch(v, q.wholes, cutEnd);
    if (m > named) named = m;
  }
  if (named === 2) score += BONUS.exact;
  // 府省・機関の名前でさがしたときは、その府省・機関のものをみな同じ点数にする（題の書き出しで差をつけない）
  else if (org) score = BONUS.org;
  else if (named === 1) score += BONUS.prefix;
  return { score, exact: named === 2, org, titled, ...(via.length ? { via } : {}) };
}

/* ---------- 当たった所の抜き出し ---------- */

const BEFORE = 14;
const AFTER = 36;

const NO_CUT: ReadonlySet<string> = new Set();

/** 印を付けることば（Query のうち、くらべるのに使うもの） */
export interface MarkQuery {
  terms: readonly string[];
  cut: ReadonlySet<string>;
  ways?: Query['ways'];
}

/**
 * さがしたことばに当たった所に、印を付けるための区切り（lib/text.ts の markTerms）。当たり方は holds と同じ：ほかの書き方にも付ける。
 * 終わりの長音を外したことばは、別のことばの途中で切れている所には付けず、長音が続いていれば、そこまで付ける
 * （「コンピューター」とさがして、最後の「ー」だけを残さない）
 */
export function markQuery(text: string, q: MarkQuery): TextPart[] {
  const ways = q.ways?.size ? q.terms.flatMap(t => q.ways?.get(t)?.map(w => w.fold) ?? []).filter(f => !q.terms.includes(f)) : [];
  return markTerms(text, ways.length ? [...q.terms, ...ways] : q.terms, (folded, at, term, edge) => {
    if (ways.includes(term)) return wayEnd(folded, at, { fold: term }, edge);
    let end = wordEnd(folded, at, term, edge);
    if (end < 0 || !q.cut.has(term)) return end;
    if (MID_WORD.test(folded[end] ?? '')) return -1;
    while (folded[end] === 'ー') end++;
    return end;
  });
}

/**
 * 当たった所の前の、終わりの BEFORE 字まで。近くに「、」「。」の切れ目があれば、そのあとから：
 * 「…川県、愛知県、滋賀県、」ではなく「…愛知県、滋賀県、」。残りが短くなりすぎるときは、切れ目の前から
 */
function tailOf(before: string): string {
  const tail = before.slice(before.length - BEFORE).replace(/^[・\s]+/, '');
  const at = tail.search(/[、。]/) + 1;
  return tail.length - at >= BEFORE / 2 ? tail.slice(at) : tail;
}

/** text の中の、さがしたことばの前後。1か所に入りきらないことばは、そのことばの前後をあとに続ける */
function aroundTerms(text: string, q: MarkQuery): string {
  let out = '';
  let left = q.terms;
  while (left.length) {
    const parts = markQuery(text, { ...q, terms: left });
    const at = parts.findIndex(p => p.hit);
    if (at < 0) break;
    const before = parts.slice(0, at).map(p => p.text).join('');
    const after = parts.slice(at).map(p => p.text).join('');
    const piece = (before.length > BEFORE ? '…' + tailOf(before) : before) + (after.length > AFTER ? after.slice(0, AFTER) + '…' : after);
    out += out.endsWith('…') && piece.startsWith('…') ? piece.slice(1) : piece;
    // はじめに当たったことばは、必ず入っている（入っていなくても、くり返さない）
    const hit = foldText(parts[at]?.text ?? '');
    const first = left.find(t => holds(hit, t, { ...q, cut: NO_CUT }));
    const seen = searchText(piece);
    left = left.filter(t => t !== first && !holds(seen, t, q));
  }
  return out;
}

/**
 * 題にないことばが当たったとき、どこに当たったかを短く抜き出す（「説明：…年金・医療・介護…」）。
 * 抜き出してよい欄（FieldSpec.ex）だけを見る。題にすべてのことばがあれば undefined。題に無いことばが2つ以上あれば、そのどれもが見えるまで、
 * 同じ欄のほかの所・ほかの欄からも抜き出す（「 ／ 」でつなぐ）。当たり方は、さがすときと同じ（holds）
 */
export function excerptOf(doc: Doc, fields: readonly FieldSpec[], raw: readonly string[], q: MarkQuery): string | undefined {
  const title = doc.f[0] ?? '';
  let missing = q.terms.filter(t => !holds(title, t, q));
  const out: string[] = [];
  for (let k = 1; k < fields.length && missing.length; k++) {
    const spec = fields[k];
    const v = doc.f[k];
    const text = raw[k];
    if (!spec?.ex || !v || !text) continue;
    const here = missing.filter(t => holds(v, t, q));
    const piece = here.length ? aroundTerms(text.replace(/\s+/g, ' ').trim(), { ...q, terms: here }) : '';
    if (!piece) continue;
    out.push(`${spec.label ? spec.label + '：' : ''}${piece}`);
    missing = missing.filter(t => !here.includes(t));
  }
  return out.length ? out.join(' ／ ') : undefined;
}

/* ---------- 1つの種類をさがす ---------- */

interface Cand {
  i: number;
  score: number;
  rank: number;
  exact: boolean;
}

/** 並び：点数の高い順 → rank の大きい順 → データの順 */
const before = (a: Cand, b: Cand): boolean => a.score > b.score || (a.score === b.score && (a.rank > b.rank || (a.rank === b.rank && a.i < b.i)));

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
  const via = new Set<Way>();
  const { docs, fields } = corpus;
  const cap = Math.max(0, Math.floor(limit));
  for (let i = 0; i < docs.length; i++) {
    const doc = docs[i];
    if (!doc) continue;
    const s = scoreDoc(doc, fields, q);
    if (!s) continue;
    if (doc.noise && !opts.noise) {
      hidden++;
      continue;
    }
    total++;
    for (const w of s.via ?? []) via.add(w);
    if (s.exact) exact = true;
    if (s.exact || s.org) strength = 2;
    else if (s.titled && strength < 1) strength = 1;
    if (!cap) continue;
    const c: Cand = { i, score: s.score, rank: doc.rank, exact: s.exact };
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
    const excerpt = q.terms.length ? excerptOf(doc, fields, corpus.raw(c.i), q) : undefined;
    if (excerpt) hit.excerpt = excerpt;
    return hit;
  });
  return { kind: corpus.kind, total, hidden, hits, exact, strength, via };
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
 * 決まり：当たり方の強い種類を先に出す。強さは3段階（types.ts の Strength）。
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
export function orderKinds(results: readonly Pick<KindResult, 'kind' | 'strength'>[]): SearchKind[] {
  const pos = (k: SearchKind): number => SEARCH_KINDS.indexOf(k);
  return [...results].sort((a, b) => b.strength - a.strength || pos(a.kind) - pos(b.kind)).map(r => r.kind);
}

/** 当たったものが1件でもあるか（ことばの例をえらぶとき用。全部を数えずに、見つけたところでやめる） */
export function anyMatch(corpus: Corpus, q: Query): boolean {
  for (const doc of corpus.docs) {
    if (!doc.noise && scoreDoc(doc, corpus.fields, q)) return true;
  }
  return false;
}

/**
 * かんたん応答で、2つ以上の制度を名前で言った質問の見分け（「児童手当と児童扶養手当のちがいは？」「持続化補助金とIT導入補助金、どっちがいい？」
 * 「児童手当をもらっていても、児童扶養手当はもらえる？」）。答えは local.ts（ansSides）が、どの制度も同じ順（対象・金額・いまの状態）で並べる。
 * 決め手は、制度の名前（短い名前・ほかの呼び方・前の名前・略した名前も）が2つ以上あること。名前のあとの聞き方は、数えあげない：
 * 知らない聞き方（「はいくら出る？」「はいつ振り込まれる？」）でも、片方だけを答えることがないように。
 * ウォッチの頼み（「…をウォッチして」）と、代わりの申請の頼みは、ほかの規則が答える。
 * お金の種類のちがい（「補助金と助成金のちがいは？」。kindsAsk）と、略した名前の1つの制度（「小規模持続化補助金はいくら？」。nameIn）も、ここで見分ける
 */
import type { Program } from '../types.ts';
import { doItForMeAsk, NOT_THE_PROGRAM_RE } from './asks.ts';
import { shortFor } from './only.ts';
import type { ChatContext } from './types.ts';
import { nameForms, progKey, progsNamed } from './watch.ts';

/** 質問の中の名前の1つ：打ったままのことばと、その制度（「持続化補助金」は2件）。制度の一覧に見つからない名前は、空 */
export interface Side {
  said: string;
  ps: readonly Program[];
}
export interface SidesAsk {
  sides: readonly Side[];
  /** どちらがいいか・いっしょに使えるか・提出先とそろえる書類・それ以外（ちがいや、名前だけ） */
  want: 'best' | 'both' | 'papers' | 'compare';
  /** 並べる行（対象・金額・いまの状態）に無い話題：名前のあとのことば（「…の所得制限は？」の「所得制限」）か、MORE。なければ '' */
  topic: string;
}
/** 予算や動きを、1つのことばでなく聞いているとき（「最近の動きは？」「金額は変わった？」）の topic */
export const MORE = '予算や動き';

/** 名前と、その場所（at から end の前まで） */
interface Named extends Side {
  at: number;
  end: number;
}

/** 漢字・カタカナ・英数字。名前がこの続きの途中から始まれば、ほかの名前の一部（「特別児童扶養手当」の「児童扶養手当」） */
const WORD = '[\\p{Script=Han}\\p{Script=Katakana}ーA-Za-z0-9]';
const WORD_RE = new RegExp(WORD, 'u');
/** 名前に出てくる、かなのことば（「もの補助」「ひとり親手当」「新事業進出・ものづくり」） */
const KANA = 'もの|づくり|まち|ひとり|こども|子ども|すまい|くらし';
/** 名前の中の1字か、かなのことば */
const PIECE = `(?:${WORD}|・|${KANA})`;
/** 名前のはじめ・終わりになる字（「失業保険の」の「の」や「、」は、名前ではない。progKey は、これを除いてくらべる） */
const HEAD_RE = new RegExp(`^(?:${WORD}|${KANA})`, 'u');
const TAIL_RE = new RegExp(`(?:${WORD}|\\)|${KANA})$`, 'u');
/** かなのことばの途中（「いつもの補助金」「子どもの手当」の「もの補助」「もの手当」は、名前ではない。「今年はもの補助に出す」の「は」のうしろは、名前） */
const MID_KANA_RE = /[ぁ-ん](?<![はがをにでとやのへもか])$/;
/** 制度の名前の終わりにある、種類のことば */
const ENDING = '(?:補助金?|助成金?|給付金?|手当金?|支援金?|援助|一時金|交付金|奨学金|資金|融資|年金|保険|控除|制度)';
const ENDING_RE = new RegExp(`^${ENDING}$`);
/** 制度の名前の形をしたことば（4字以上。「手当」「新制度」は、名前ではない） */
const NAME = `(?=.{4})${PIECE}{1,16}${ENDING}`;
const NAME_RE = new RegExp(`^${NAME}$`, 'u');
/** 制度の名前と見えることば（一覧に無くても） */
const NAME_LIKE = new RegExp(`^(?:年金|奨学金|${NAME})$`, 'u');
/** 型・枠・コースだけの言い方（「創業型と一般型のちがいは？」） */
const PART = '[^のはがをにと、\\s]{2,8}(?:型|枠|コース)';
const PART_RE = new RegExp(`^${PART}$`);
const PART_AFTER = new RegExp(`^(.+金)(${PART})$`);
/** いちばん長い名前（育児休業等給付（…））より長い */
const NAME_MAX = 40;
/** 読む質問の、長さの上限 */
const LONGEST = 200;

/** 名前が fits に合う制度。1つの名前（回・型のちがうものは、どれも）に決まらなければ、空 */
function family(programs: readonly Program[], fits: (name: string) => boolean): readonly Program[] {
  // かっこ書きの付いた名前は見ない（「健康保険」は、「傷病手当金（健康保険）」のことではない）
  const found = programs.filter(p => [...nameForms(p).said, ...nameForms(p).noted].some(n => !n.includes('(') && fits(n)));
  return new Set(found.map(p => nameForms(p).bare)).size === 1 ? found : [];
}

/** ことば1つが指す制度。なければ空 */
function progsOf(said: string, ctx: ChatContext): readonly Program[] {
  const { programs } = ctx.model;
  // 「IT導入補助金2025」「児童手当制度」は、年と「制度」のない名前でも
  for (const s of new Set([said, said.replace(/20\d\d(?:年度?)?$|制度$/, '')])) {
    const part = PART_AFTER.exec(s);
    const ps = progsNamed(part ? `${part[1]}の${part[2]}` : s, ctx);
    if (ps.length) return ps;
  }
  const key = progKey(said);
  if (PART_RE.test(said)) return programs.filter(p => nameForms(p).name.includes(key));
  // 略した名前（「小規模持続化補助金」「IT補助金」「もの補助」「失業給付金」）：終わりの種類のことばも同じもの（「雇用保険」は、「雇用保険の基本手当」の略ではない）
  const bare = (s: string): string => s.replace(/(補助|助成|給付|手当|支援)金$/, '$1');
  const short = bare(key);
  return NAME_RE.test(said) ? family(programs, n => shortFor(short, bare(n)) && bare(n).endsWith(short.slice(-2))) : [];
}

/**
 * 質問の中の制度の名前を、前から順に（同じ所から始まるものは、いちばん長い名前）。ほかの名前の一部と、法律の名前（「児童手当法」）は、入れない。
 * 名前のすぐうしろの型・枠（「持続化補助金 通常枠」）は、その名前のもの
 */
function namesIn(text: string, ctx: ChatContext): Named[] {
  const out: Named[] = [];
  for (let at = 0; at < text.length - 1; at++) {
    const last = out.at(-1);
    if (!HEAD_RE.test(text.slice(at, at + 3)) || (at !== last?.end && (WORD_RE.test(text[at]!) ? WORD_RE : MID_KANA_RE).test(text[at - 1] ?? ''))) continue;
    for (let end = Math.min(text.length, at + NAME_MAX); end > at + 1; end--) {
      const said = text.slice(at, end);
      const ps = !TAIL_RE.test(said) || /^法(?!人)/.test(text.slice(end)) ? [] : progsOf(said, ctx);
      if (!ps.length) continue;
      // 載せていない回（「持続化補助金（創業型）第5回」）は、載せている回の制度のことではない
      const turn = /^の?(第\d+回)/.exec(text.slice(end));
      const other = !!turn && !ps.some(p => nameForms(p).name.includes(turn[1]!));
      const same = last && PART_RE.test(said) && /^[\s・(]*$/.test(text.slice(last.end, at)) ? last.ps.filter(p => ps.includes(p)) : [];
      if (last && same.length) Object.assign(last, { end, said: text.slice(last.at, end), ps: same });
      else if (!other) out.push({ at, end, said, ps });
      at = end - 1 + (other ? turn[0].length : 0);
      break;
    }
  }
  return out;
}

/** 質問の中の、制度の名前（1つめ）と、それが指す制度。略した名前（「小規模持続化補助金はいくら？」）でも。なければ null */
export const nameIn = (q: string, ctx: ChatContext): Side | null => (q.length > LONGEST ? null : (namesIn(q.normalize('NFKC'), ctx)[0] ?? null));

/** 名前と名前をつなぐことば */
const JOIN = '(?:[\\s、,]*(?:または|あるいは|それとも|もしくは|および|及び|って|vs\\.?|[とやか&/・対])[\\s、,]*|[\\s、,]+)';
const BEFORE = new RegExp(`(?<!${WORD})(${PIECE}{1,20})${JOIN}$`, 'iu');
const AFTER = new RegExp(`^(${JOIN})(${PIECE}{1,20})(?!${WORD})`, 'iu');
const BETWEEN = new RegExp(`^(${JOIN})(${PIECE}{1,20})${JOIN}$`, 'iu');

/**
 * くらべている質問で、見つけた名前のとなりにならべたことば：名前の一部だけのもの（「持続化」「育休」「雇用保険」「奨学金」）は、その制度。
 * 制度の名前と見えるのに、どの制度の名前にも当たらないもの（「特別児童扶養手当」）は、空の並び。ほかのことば（「会社員」「助成金」）は、入れない
 */
function neighbours(text: string, known: readonly Named[], ctx: ChatContext): Named[] {
  const read = (said: string, at: number): Named[] => {
    const key = progKey(said);
    const kind = ENDING_RE.test(said) && !NAME_LIKE.test(said);
    const ps = kind ? [] : family(ctx.model.programs, n => (key.length > 2 && n.includes(key)) || (key.length > 1 && !NAME_LIKE.test(said) && n.startsWith(key)));
    return ps.length || (!kind && NAME_LIKE.test(said)) ? [{ at, end: at + said.length, said, ps }] : [];
  };
  return known.flatMap((n, i) => {
    const next = known[i + 1];
    const b = i ? null : BEFORE.exec(text.slice(0, n.at));
    const a = (next ? BETWEEN : AFTER).exec(text.slice(n.end, next?.at));
    const word = a?.[2]!.replace(/(?:両方|両者|同時|併用|併給|比較|違|差).*$/, '');
    return [...(b ? read(b[1]!, b.index) : []), n, ...(a && word ? read(word, n.end + a[1]!.length) : [])];
  });
}

/** くらべていると分かることば（「間違い」は、ちがう） */
const COMPARE_RE = /(?<!ま)ちが[いうっ]|(?<!間)違|差|くらべ|比べ|比較|(?:同|おな)じ(?=もの|こと|制度|意味|です|なの|[か、。?!]|$)/;
/** どちらがいいか（「どれくらい」は、ちがう） */
const BEST_RE = /どっち|どちら|どれ(?![くぐ]らい|だけ|ほど)/;
/** 額や日をくらべているとき（「どっちが多くもらえる？」「締切が早いのはどっち？」）は、並べた額と日が答え */
const BY_DATA_RE = /(?:どっち|どちら|どれ)[^、。]{0,10}(?:多|高|大き|早|はや)|(?:多|高|大き|早|はや)[^、。]{0,6}(?:どっち|どちら|どれ)/;
const BOTH_RE =
  /両方|どっちも|どちらも|どれも|(?:一緒|いっしょ)に?(?:もら|使|つか|申請|受け|出|利用|で)|同時|併用|併給|二重|重複|掛け持ち|かけもち|(?:もら|受け|使|つか)い?ながら|(?:もらっ|受けて|使っ|つかっ)て?(?:い)?(?:る|て|ます)/;
/** 名前のすぐあとの「…でももらえる？」 */
const BOTH_AFTER = /^で?も(?:もらえ|受けられ|使え|申請)/;
const PAPERS_RE = /書類|必要な?もの|そろえる|準備|申請方法|手続き|しかた|仕方|提出先|申請先|窓口|問い?合わ?せ|どこ[にへで]/;
/** ウォッチの頼み。「…の受付が始まったら教えて」は、名前のあとだけ（名前の前の「会社をやめたら」は、ちがう） */
const WISH_RE = /ウォッチ|待ち受け|見張|追跡|フォロー|知らせ|しらせ|通知|忘れない/;
const WISH_AFTER = /たら.*(?:教えて|おしえて)/;
/** 予算や動きのこと */
const MORE_RE = new RegExp(`${NOT_THE_PROGRAM_RE.source}|国[はが]|総額|改正|改定|変わ|変更|廃止`);
/** 名前のあとの話題：漢字・カタカナのことば（「の所得制限は？」「は年齢制限ある？」「、採択率が高いのは」） */
const TOPIC = new RegExp(`^(?:の|は|って|[、\\s])+(${WORD}{2,10})(?=は|って|が|を|の|も?[?!。]*$|ある|あり|ない|なし|について|いくら|いつ|ど[こうのれ]|何|誰|だれ)`, 'u');
/** 並べた行・出典か、はじめの文が答えていること */
const SHOWN = /対象|条件|要件|(?<!総)額|受付|締|期限|申請|募集|公募|状[況態]|概要|内容|一覧|説明|詳細|情報|特徴|意味|違|差|比較|関係|両[方者]|併[用給]|同時|全部|最[新近]|現在|今|公式|ページ|リンク|サイト|出典/;

function sidesIn(text: string, ctx: ChatContext): SidesAsk | null {
  const known = namesIn(text, ctx);
  const [first] = known;
  if (!first) return null;
  // 名前を除いた、残りのことば（「国の児童手当」の「国の」は、国の予算のことではない）
  const rest = known.reduceRight((s, n) => `${s.slice(0, n.at).replace(/国の$/, '')}　${s.slice(n.end)}`, text);
  if (WISH_RE.test(rest) || WISH_AFTER.test(text.slice(first.end))) return null;
  const more = MORE_RE.test(rest);
  const best = BEST_RE.test(rest) && !BY_DATA_RE.test(rest) && !more;
  const both = BOTH_RE.test(rest) || BOTH_AFTER.test(text.slice(known.at(-1)!.end));
  // 国の予算の額をくらべているとき（「生活保護と年金の予算のちがいは？」）は、一覧に無い名前を読まない
  const sides = !more && (best || both || COMPARE_RE.test(rest)) ? neighbours(text, known, ctx) : known;
  if (sides.length < 2) return null;
  const said = TOPIC.exec(text.slice(sides.at(-1)!.end))?.[1] ?? '';
  const topic = said && (!SHOWN.test(said) || /課税/.test(said)) ? said : more ? MORE : '';
  return { sides: sides.map(({ said, ps }) => ({ said, ps })), want: more ? 'compare' : PAPERS_RE.test(rest) && !best ? 'papers' : both ? 'both' : best ? 'best' : 'compare', topic };
}

/** 開いている制度を指すことば（「これから」は、ちがう） */
const HERE_RE = /この(?:制度|補助金|助成金|給付金?|手当|支援金|交付金|融資)|これ(?!から)(?=[とやはもか、の])/;
/** くらべているときだけ、開いている制度を指すことば（「それと、児童手当は？」の「それと」は、つなぎのことば） */
const THAT_RE = /それ(?!から)(?=[とやはもか、の])/;

/** 2つ以上の制度を、名前で言っている質問か。そうでなければ null。here は、開いている制度（「この制度と児童手当のちがいは？」の「この制度」） */
export function sidesAsk(q: string, ctx: ChatContext, here: Program | null = null): SidesAsk | null {
  if (q.length > LONGEST || doItForMeAsk(q)) return null;
  // かぎかっこで引いた長いことば（政策の動きの題）の中の制度の名前は、聞いている制度ではない
  if ([...q.matchAll(/「([^「」]{12,})」/g)].some(m => !progsOf(m[1]!.normalize('NFKC'), ctx).length)) return null;
  const text = q.normalize('NFKC').replace(/[「」『』]/g, '');
  const asked = sidesIn(here ? text.replace(HERE_RE, here.name) : text, ctx);
  if (asked || !here) return asked;
  return [COMPARE_RE, BEST_RE, BOTH_RE].some(re => re.test(text)) && THAT_RE.test(text) ? sidesIn(text.replace(THAT_RE, here.name), ctx) : null;
}

/** お金の種類のことば */
const KIND = '(?:補助金|助成金|給付金|手当|支援金|交付金|奨励金|融資|貸付金?|減税|控除)';
const KINDS = new RegExp(`(?<!${WORD})(${KIND})[とや、・\\s](${KIND})(?!${WORD})`, 'u');

/** お金の種類のちがいを聞いている質問か（「補助金と助成金のちがいは？」）。その2つのことば。そうでなければ null */
export function kindsAsk(q: string): readonly [string, string] | null {
  const text = q.normalize('NFKC').replace(/[「」『』]/g, '');
  const m = (COMPARE_RE.test(text) || /(?:どっち|どちら)(?!も)/.test(text)) && !BY_DATA_RE.test(text) ? KINDS.exec(text) : null;
  return m && m[1] !== m[2] ? [m[1]!, m[2]!] : null;
}

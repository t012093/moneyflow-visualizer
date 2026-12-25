/**
 * かんたん応答で、2つ以上の制度を名前でならべて聞かれたときの見分け（「児童手当と児童扶養手当のちがいは？」「持続化補助金とIT導入補助金、どっちがいい？」
 * 「生活保護と失業保険は？」）。答えは local.ts（ansSides）が、どの制度も同じ順（対象・金額・いまの状態）で並べる。
 * せまく読む：制度の名前（短い名前・ほかの呼び方・前の名前も。watch.ts の progsNamed）と、ならべることば・くらべることばだけでできている質問だけ。
 * 予算や動きのこと（「…の予算は？」）、ウォッチの頼み（「…をウォッチして」）は、ほかの規則が答える。
 * お金の種類のちがい（「補助金と助成金のちがいは？」）も、ここで見分ける（kindsAsk）
 */
import type { Program } from '../types.ts';
import { NOT_THE_PROGRAM_RE } from './asks.ts';
import type { ChatContext } from './types.ts';
import { progKey, progLike, progsNamed } from './watch.ts';

/** ならべた名前の1つ：打ったままのことばと、その制度（「持続化補助金」は2件）。制度の一覧に無い名前は、空 */
export interface Side {
  said: string;
  ps: readonly Program[];
}
export interface SidesAsk {
  sides: readonly Side[];
  /** どちらがいいか・いっしょに使えるか・そろえる書類・それ以外（ちがいや、名前だけ） */
  want: 'best' | 'both' | 'papers' | 'compare';
  /** 名前のあとの、この規則の知らない話題（「…の所得制限は？」の「所得制限」）。なければ '' */
  topic: string;
}

/** 名前と名前のあいだ */
const JOIN = /^[\s、,]*(?:または|あるいは|それとも|もしくは|および|及び|って|vs\.?|[とやかは&/・対])?[\s、,]*/i;
/** 名前のあとに続く、ならべて聞くことば（ちがい・どちらがいいか・対象・金額・締切・書類）。終わりから1つずつ除く */
const TAIL = new RegExp(
  `(?:${[
    '[\\s、。,のはがをにもでとかよねやん]|って|という|なら|だと|では|じゃ|こと|もの|ある|あり|ます|です|でしょう|ください|下さい|教えて|おしえて|知りたい|わからない|分からない|説明|について|する|した|して|すれば|したら|べき',
    'ちがい|ちがう|ちがって|違い|違う|違って|差|どう|どこ|どんな|何|なに|くらべ(?:て|る|たい)?|比べ(?:て|る|たい)?|比較|同じ|おなじ',
    '(?:どっち|どちら|どれ)(?:が|の(?:ほう|方)が)[^、。]{1,12}|どっち|どちら|どれ|それぞれ|ほう|方|いい|良い|よい|お?得|おとく|おすすめ|オススメ|お勧め|選(?:べば|ぶ|んだら)|えら(?:べば|ぶ|んだら)|使(?:えば|う|える|えます)|多い|多く|高い|早い|はやい',
    '両方とも|両方|両者|一緒|いっしょ|同時|併用|併給|もらえ(?:る|ます)?|もらう|受けられ(?:る|ます)?|受ける|申請|できる|できます|できない',
    '対象者?|条件|だれ|誰|人|金額|支給額|額|いくら|締め?切り?日?|〆切り?|しめきり|期限|いつ|まで|申請方法|手続き|しかた|仕方|提出先|まだ|間に合(?:う|います)|申し?込(?:む|める|めます)|受付|受け付け|必要な?|書類|そろえる|準備'
  ].join('|')})$`
);
/** ならべた名前を聞く質問の、長さの上限（長い文は、ほかのことを聞いている） */
const LONGEST = 100;
const BOTH_RE = /両方|どっちも|どちらも|一緒|いっしょ|同時|併用|併給|^で?も(?:もらえ|受けられ|使え|申請)/;
const BEST_RE = /どっち|どちら|どれ/;
/** 額や日をくらべているとき（「どっちが多くもらえる？」「締切が早いのはどっち？」）は、並べた額と日が答え */
const BY_DATA_RE = /多|高い|大き|早|はや/;
const PAPERS_RE = /書類|必要な?もの|そろえる|準備|申請方法|手続き|しかた|仕方|提出先/;
/** くらべていると分かることば。あれば、片方の名前が制度の一覧に無くても読む */
const COMPARE_RE = /ちがい|ちがう|ちがって|違|差|くらべ|比べ|比較|同じ|おなじ/;
/** 名前のあとの、この規則の知らない話題（「の所得制限」「、採択率」） */
const TOPIC = /[の、]([^のと、\s]{2,10})$/;
/** 制度の説明では答えにならない話題（予算・動き）と、ウォッチの頼み（「…が変わったら教えて」「締切を知らせて」） */
const OTHER_RE = new RegExp(`${NOT_THE_PROGRAM_RE.source}|改正|改定|変わ|変更|廃止|ウォッチ|待ち受け|見張|追跡|フォロー|知らせ|しらせ|通知|たら`);
/** 制度の名前と見えることば（一覧に無くても）。国の予算の額をくらべているとき（「生活保護と年金はどちらが多い？」）は、読まない */
const NAME_LIKE = /^(?:年金|奨学金|[^のはがをにと、\s]{2,16}(?:補助金|助成金|給付金?|手当金?|支援金|一時金|交付金|奨学金|資金|年金|保険|控除|制度))$/;
/** 型・枠・コースだけの言い方（「創業型と一般型のちがいは？」） */
const PART_LIKE = /^[^のはがをにと、\s]{2,8}(?:型|枠|コース)$/;
/** 略した名前と見えることば（「もの補助」「育休給付」。「健康保険」「雇用保険」は、給付の名前ではない） */
const SHORT_LIKE = /(?:補助金?|助成金?|給付金?|手当金?|支援金|一時金|融資|資金)$/;

/** body が、ならべた名前だけでできていれば、その名前と制度。gone があれば、一覧に無い名前でも、制度の名前と見えるものはよい */
function split(body: string, named: (s: string) => readonly Program[], gone: boolean): Side[] | null {
  const read = (said: string): Side | null => {
    const ps = named(said);
    return ps.length || (gone && NAME_LIKE.test(said)) ? { said, ps } : null;
  };
  const whole = read(body);
  if (whole) return [whole];
  for (let i = 2; i < body.length - 1; i++) {
    const join = JOIN.exec(body.slice(i))?.[0];
    const head = join ? read(body.slice(0, i)) : null;
    const rest = head ? split(body.slice(i + join!.length), named, gone) : null;
    if (rest) return [head!, ...rest];
  }
  return null;
}

/** 質問を、名前のところ（body）と、終わりのたずねることば（tail）に分ける。長い文なら null */
function cut(q: string): { body: string; tail: string } | null {
  const text = q
    .normalize('NFKC')
    .replace(/[?!。\s]+$/, '')
    .replace(/^(?:じゃあ|では|それと|あと|ちなみに|ところで)[、\s]*/, '')
    .replace(/^(?:うち|私|わたし|自分|会社)(?:の場合)?(?:は|だと|なら|で)[、\s]*/, '')
    .replace(/[「」『』]/g, '');
  if (text.length > LONGEST) return null;
  let body = text;
  for (let m = TAIL.exec(body); m; m = TAIL.exec(body)) body = body.slice(0, m.index);
  return { body, tail: text.slice(body.length) };
}

/** お金の種類のことば */
const KIND = '(?:補助金|助成金|給付金|手当|支援金|交付金|奨励金|融資|貸付金?|減税|控除)';
const KINDS = new RegExp(`^(${KIND})(?:と|や|、|・| )(${KIND})(?:と(?:の)?)?$`);

/** お金の種類のちがいを聞いている質問か（「補助金と助成金のちがいは？」）。その2つのことば。そうでなければ null */
export function kindsAsk(q: string): readonly [string, string] | null {
  const said = cut(q);
  const m = said && (COMPARE_RE.test(said.tail) || BEST_RE.test(said.tail)) ? KINDS.exec(said.body) : null;
  return m && m[1] !== m[2] ? [m[1]!, m[2]!] : null;
}

/** 2つ以上の制度を、名前でならべて聞いている質問か。そうでなければ null */
export function sidesAsk(q: string, ctx: ChatContext): SidesAsk | null {
  const said = cut(q);
  if (!said) return null;
  const { body, tail } = said;
  const named = (said: string): readonly Program[] => {
    const s = said.replace(/20\d\d(?:年度?)?$/, '');
    const ps = progsNamed(said, ctx);
    if (ps.length) return ps;
    // 「持続化補助金創業型」
    const part = /^(.+金)([^のはがをにと、\s]{2,8}(?:型|枠|コース))$/.exec(s);
    if (part) return progsNamed(`${part[1]}の${part[2]}`, ctx);
    if (PART_LIKE.test(s)) return ctx.model.programs.filter(p => progKey(p.name).includes(progKey(s)));
    return s !== said ? progsNamed(s, ctx) : SHORT_LIKE.test(s) ? progLike(s, ctx) : [];
  };
  const best = BEST_RE.test(tail) && !BY_DATA_RE.test(tail);
  const both = BOTH_RE.test(tail);
  const strict = split(body, named, false) ?? (best || both || COMPARE_RE.test(tail) ? split(body, named, true) : null);
  const more = strict || OTHER_RE.test(q) ? null : TOPIC.exec(body);
  const sides = strict ?? (more ? split(body.slice(0, more.index), named, false) : null);
  if (!sides || sides.length < 2 || !sides.some(s => s.ps.length)) return null;
  return { sides, want: PAPERS_RE.test(tail) && !best ? 'papers' : both ? 'both' : best ? 'best' : 'compare', topic: more?.[1] ?? '' };
}

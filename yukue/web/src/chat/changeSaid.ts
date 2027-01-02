/**
 * 質問が、人が書いた「変わること」（data/updates/curated.json の changes。「政策の動き」のページに出しているもの）の、どれのことか。
 *
 * 当て方：
 *   ・名前か、ほかの呼び方（aka）の、「の」「・」で区切ったことばが、順番にかかわらず、ぜんぶ質問に入っている（「EVの重量税」は「重量税はEVだと上がる？」にも）
 *   ・呼び方の中の「見直し」「削減」「廃止」「無償化」「年齢」は、質問の「上がる？」「減る？」「なくなる？」「無料になる？」「何歳から？」にも当たる（TURNS）
 *   ・いくつも当たれば、長く当たったほう。同じ長さなら、変わることのことばも当たったほう
 *   ・「国旗を燃やすこと」「品種の持ち出し」のような呼び方は、「国旗を燃やしたら？」「品種を持ち出すと？」にも
 *   ・1行で並べるもの（group）の名前は、画面に出ているまま言ったときだけ（「南極に行く船の確認はいつから？」）
 * 予算の総額は、専用の規則が答えるので（chat/draftBudget.ts）、見ない。
 *
 * 当たっても、その変更のことを聞いているとは限らない（「働いたら生活保護は減る？」は、制度のこと）。そこで、ほかの話が混ざっていないか（only）と、
 * 変わることを聞いているか（turn）も返す。どう答えるかは、chat/local.ts の changeFirst（先に答える）と changeLate（ほかの規則で答えられないとき）で決める
 */
import { holdsWord, otherSpellings } from '../../../shared/spellings.ts';
import { changeTexts, normalizeText } from '../lib/updates.ts';
import type { Change, UpdateItem } from '../types.ts';

export interface ChangeRef {
  u: UpdateItem;
  /** changes の何番目か */
  i: number;
}

export interface ChangeHit extends ChangeRef {
  /** 質問の中の、当たったことば（「生活保護」） */
  words: string[];
  /** この変更のことだけを言っているか（ほかのことば「働いたら」「東京都」が無い） */
  only: boolean;
  /** 1行で並べるもの（group）の名前を、画面に出ているまま言っているか。words は、その名前だけ */
  whole: boolean;
  /** 変わること・決まったことを聞いているか（「上がる？」「どうなった？」「法律は？」） */
  turn: boolean;
  /** 呼び方のとおりのことをするか、言っているか（「国旗を燃やしたら」） */
  deed: boolean;
  /** 同じ名前の、ほかの記録（衆議院と参議院に出た、同じことの案） */
  twins: ChangeRef[];
  /** words のうち、何のことか（主題）を言うことば：「企業献金の禁止」の「企業献金」（「禁止」「検討」のような、変わること・決まり方のことばを除いたもの） */
  about: string[];
  /** 主題が同じで、名前のちがう、ほかの変わること（企業献金を制限する案と、禁止する案・検討する案）。呼び方（aka）に、同じ主題のことばを書いたもの */
  near: ChangeRef[];
}

/** 「何歳から？」「17歳でも？」（「2歳児」は、子どものこと） */
const AGE = /年齢|何[歳才]|[0-9]+[歳才](?!児)/;
/** 呼び方の中の、変わることのことば・年齢と、質問の中の同じ意味の言い方。3つめは、そのうち、はっきりその意味の言い方（無ければ、どれも） */
const TURNS: readonly (readonly [RegExp, RegExp, RegExp?])[] = [
  [/^見直し$/, /上が|上げ|上乗せ|下が|下げ|増え|増や|増額|加算|足[すさし]|減[るらりっ]|減額|変わ|変え|変更|見直|改[正定]|引き?上|引き?下|高くな|安くな|なくな|無くな/],
  // 「労災の遺族年金は変わる？」は、「労災の遺族年金の増額」より、「労災の遺族年金」と呼ぶもの
  [
    /^(?:引き上げ|引き下げ|増額|減額|加算)$/,
    /上が|上げ|上乗せ|下が|下げ|増え|増や|増額|加算|足[すさし]|減[るらりっ]|減額|変わ|変え|変更|見直|改[正定]|引き?上|引き?下|高くな|安くな|なくな|無くな/,
    /上が|上げ|上乗せ|下が|下げ|増え|増や|増額|加算|足[すさし]|減[るらりっ]|減額|引き?上|引き?下|高くな|安くな|なくな|無くな/
  ],
  [/^(?:削減|減少)$/, /減[るらりっ]|減少|削減|削[らりるっ]/],
  [/^廃止$/, /廃止|なくな|なくす|無くな|無くす|やめ|終わ/],
  [/^無償化$/, /無償|無料|ただ(?:に|で)|タダ/],
  [/^(?:支援|補助|助成)$/, /支援|支え|助け|助成|補助|応援/],
  [/^(?:廃棄|処分)$/, /廃棄|処分|捨て|片[付づ]け/],
  [/^(?:手数料|料金|値段)$/, /手数料|料金|値段|費用|いくら|何円/],
  [/^不足$/, /不足|足り(?:な|ま)|足らな/],
  [/^年齢$/, AGE]
];

/** 変わること・決まったことを聞いていることば */
const TURN_RE =
  /半額|(?:%|割|円|額|歳)にな[るりっ]|上が|上げ|上乗せ|下が|下げ|増え|増や|増額|加算|減[るらりっ]|減額|減少|削減|変わ|かわ[るりっ]|変え|変更|見直|改[正定]|引き?上|引き?下|高くな|安くな|無くな|なく(?:な|す)|廃止|無料|無償|くな[るり]|ようにな[るりっ]|始ま|はじま|いつから|いつまで|続[かくけ]|何歳|どうな[るりっ]|決ま[るりっ]|決め|成立|可決|否決|通[るりっ]|法律|法案|動き|ニュース|禁止|規制|義務|違法|導入|新しい|これから|増税|減税|延長|延び|拡[充大]|緩和|厳し/;

/** 呼び方・名前を、区切ったことばに（「衆議院の議員の数」→「衆議院」「議員」「数」、「離島への支援」→「離島」「支援」、「AIと個人情報」→「AI」「個人情報」。「（…）」と、まわり・ためのような、つなぎのことばは除く） */
const LINK_PART = /^(?:まわり|周辺|近く|ため|とき|こと|もの|場合|中)$/;
export const partsOf = (name: string): string[] =>
  normalizeText(name)
    .replace(/\([^()]*\)/g, '')
    .split(/(?:へ|から|で|と)の|[の・、,\s]|(?<=[^ぁ-ゖ])と(?=[^ぁ-ゖ])/)
    .filter(w => w && !LINK_PART.test(w));

/** 「国旗を燃やすこと」「口座を売ること」のような呼び方の、もの（「国旗」）と、すること（「燃」）。質問では「国旗を燃やしたら」「口座を売って」と言う */
const DEED_NAME = /^([^を]+)を(\p{Script=Han}{1,2})[ぁ-ゖ]{1,3}こと$/u;
/** その漢字と、送りがな。された側の言い方（「個人情報を盗まれた」）は、困っている人のことなので、ちがう */
const deedOf = (stem: string): RegExp => new RegExp(`${stem}(?![ぁ-ゖ]{1,2}れ[たてま])[ぁ-ゖ]`);

interface Entry extends ChangeRef {
  /** そのまま質問に入っているはずのことば */
  words: string[];
  /** すること（「燃」と送りがな） */
  deed: RegExp | null;
  /** 変わることのことば・年齢（TURNS）の、質問での言い方 */
  turns: RegExp[];
  /** そのうち、はっきりその意味の言い方 */
  clear: RegExp[];
  /** くらべるための長さ */
  len: number;
  /** 1行で並べるもの（group）の名前の、画面に出ているままの形か */
  whole?: boolean;
}

/** 予算の総額（「2027年度の国の予算」「2026年度の追加の予算（第2次補正）」）か。「足りない予算を補う国債」は、ちがう */
export const isBudgetTotal = (c: Change): boolean => /予算(?:\([^()]*\))?$/.test(normalizeText(c.name));
/** 1行で並べるもの（group）の名前を、そのまま言ったときに当てる長さ。これより短い名前（「検察官」「国の建物」）は、ほかの話にも出てくる */
const WHOLE_NAME = 7;

interface Index {
  entries: Entry[];
  /** その変更の、書いてあることぜんぶ（小文字・半角） */
  text: ReadonlyMap<Change, string>;
  /** そのうち、続きの項目（more）のほか：名前・変わること・だれに関係・動きの説明 */
  main: ReadonlyMap<Change, string>;
  /** そのうち、画面に出すことば（呼び方の aka は、さがすためだけのもの） */
  shown: ReadonlyMap<Change, string>;
}

/** その動きに書いてあること（変更が1つだけの動きなら、動きの説明も、その変更のこと） */
const ownTexts = (u: UpdateItem, c: Change): string => normalizeText([...changeTexts(c), ...((u.changes?.length ?? 0) > 1 ? [] : [u.title, u.originalTitle ?? '', u.summary, u.qa?.what ?? '', u.qa?.who ?? '', u.qa?.when ?? ''])].join('\n'));

const memo = new WeakMap<readonly UpdateItem[], Index>();

function indexOf(updates: readonly UpdateItem[]): Index {
  const hit = memo.get(updates);
  if (hit) return hit;
  const text = new Map<Change, string>();
  const main = new Map<Change, string>();
  const shown = new Map<Change, string>();
  const entries: Entry[] = [];
  for (const u of updates) {
    (u.changes ?? []).forEach((c, i) => {
      if (isBudgetTotal(c)) return;
      text.set(c, ownTexts(u, c));
      main.set(c, ownTexts(u, { ...c, more: undefined }));
      shown.set(c, ownTexts(u, { ...c, aka: undefined }));
      // 1行で並べるもの（group）の名前は「検察官」「国の建物」のように短く、それだけでは何のことか決まらないものがある。区切ったことばでは当てず、
      // 呼び方（aka）と、画面に出ているままの名前（「、」は、あってもなくても）を使う
      const name = normalizeText(c.name).replace(/\s+/g, '');
      if (c.group && name.length >= WHOLE_NAME) for (const w of new Set([name, name.replaceAll('、', '')])) entries.push({ u, i, words: [w], deed: null, turns: [], clear: [], len: w.length, whole: true });
      for (const said of [...(c.group ? [] : [c.name]), ...(c.aka ?? [])]) {
        const [, thing, act] = DEED_NAME.exec(normalizeText(said)) ?? [];
        const parts = partsOf(thing ?? said);
        const turns = parts.flatMap(p => TURNS.filter(([own]) => own.test(p)));
        const words = parts.filter(p => !TURNS.some(([own]) => own.test(p)));
        if (words.length) entries.push({ u, i, words, deed: act ? deedOf(act) : null, turns: turns.map(([, re]) => re), clear: turns.map(([, re, own]) => own ?? re), len: words.join('').length + (act ? 1 : 0) });
      }
    });
  }
  const made = { entries, text, main, shown };
  memo.set(updates, made);
  return made;
}

const spelled = new Map<string, readonly string[]>();
/** そのことばか、ほかの書き方（「子ども」と「こども」）が、文にあるか。あれば、文にあった書き方 */
function found(text: string, word: string): string | null {
  let forms = spelled.get(word);
  if (!forms) spelled.set(word, (forms = [word, ...otherSpellings(word).map(normalizeText)]));
  return forms.find(w => holdsWord(text, w)) ?? null;
}

/** 短い（4字までの）カタカナのことば。前かうしろにカタカナが続けば、もっと長いことばの一部（「カードローン」の「ドローン」、「バスケット」の「バス」） */
const SHORT_KATAKANA = /^[\p{Script=Katakana}ー]{2,4}$/u;
const standsAlone = (q: string, word: string): boolean => new RegExp(`(?<![\\p{Script=Katakana}ー])${word}(?![\\p{Script=Katakana}ー])`, 'u').test(q);

/** 「持ち出し」「建て替え」「値上げ」のような、動きの名前：「持ち出すと」「建て替えたい」「値上がりする」とも言う */
const DEED_NOUN = /^((?:\p{Script=Han}[ぁ-ゖ]?){1,2}\p{Script=Han})[いしちりみきぎびえけせてねべめれげ]$/u;
const deedIn = (q: string, word: string): string | null => {
  const stem = DEED_NOUN.exec(word)?.[1];
  return stem ? (deedOf(stem).exec(q)?.[0] ?? null) : null;
};

/**
 * 質問の中の、そのことば。短いカタカナのことばと、1字のことば（「船の保険」の「船」）は、ほかのことばの一部（「船員保険」）なら、当てない。
 * 1字のことばは、すぐ前やあとに、いっしょに言うことばがあれば（「船保険」「議員数」）、当てる。送りがなが続けば（「足す」の「足」）、そのことばではない
 */
function inAsk(q: string, word: string, words: readonly string[]): string | null {
  if ([...word].length > 1) {
    const said = found(q, word) ?? deedIn(q, word);
    return said && SHORT_KATAKANA.test(said) && !standsAlone(q, said) ? null : said;
  }
  for (let at = q.indexOf(word); at >= 0; at = q.indexOf(word, at + 1)) {
    const before = q.slice(0, at);
    const rest = q.slice(at + word.length);
    if (/\p{Script=Han}$/u.test(before) && !words.some(w => w !== word && before.endsWith(w))) continue;
    if (words.some(w => w !== word && rest.startsWith(w))) return word;
    if (!/^(?:\p{Script=Han}|[さすせそりるれきくけげ]|し(?!か)|っ(?!て))/u.test(rest)) return word;
  }
  return null;
}

/** どの変更のことでも、聞くときに使うことば。変わること（TURN_WORDS）と、時・決まり方・たずねること・きまりのこと（HOW_WORDS） */
const TURN_WORDS =
  '上[がげ乗]|下[がげ]|増[えやす]|増額|加算|減[るらりっ]|減額|減少|削減|削[らりるっ]|変[わえ]|変更|見直し?|改[正定]|引き?上げ?|引き?下げ?|高[くい]|安[くい]|無く|廃止|無料化?|無償化?|厳し|難し|緩和|緩[むめくい]|強化|規制|禁止|義務(?:化|付け)?|違法|導入|創設|新設|新し|増税|減税|課税|延長|延び|続[かくけ]|拡[充大]|制限|見込み';
const HOW_WORDS = [
  '(?:令和)?[0-9]+年(?:度|分)?(?:の?春|の?秋)?',
  '[0-9]+月(?:[0-9]+日)?',
  '(?:再来|来|今|本|去|昨)年度?|(?:来|今|先)月|年度|年内|今後|将来|最近|現在|今度|今|春|夏|秋|冬',
  '始[まめ]|開始|施行|実施|成立|可決|否決|採決|決[まめ定]|決定|通過|通[るりっ]|送付|進[むんめ]|実現|予定|見通し|議論|審議|検討|提出|賛成|反対',
  '何[人歳円割年月日回件]?|幾ら|金額|総額|額|円|税率|税金|率|割合|基準|条件|対象者?|内容|中身|概要|詳細|意味|説明|理由|教え|知[りっる]|影響|関係|動き|ニュース|最新|時期|期限|期間|日程|日付|日|年収|所得|収入|状況|現状|結果|誰|方法|場合|必要|本当|具体的|簡単|可能|違[いう]',
  '特例(?:措置)?|特別措置|近く|まわり|周り|周辺|付近',
  '法律案?|法案|省令|政令|法改正|改正案|法|政府案|案|政府|国会|衆議院|参議院|[衆参]院選?|議員|委員会|本会議|閣議|大綱|与党|野党|内閣|制度|決まり|ルール|規則|話|件|事|私|人|方|国|日本|全国|物|時',
  '[0-9]+つ',
  '[使買売持受取払引入言聞思見行来作出建住守支残働助調](?=[ぁ-ん])'
].join('|');
/** 長いことばを先に見る（「法律案」を「法律」と「案」に切らない）。どちらの並びも、その順に書いてある */
const ASKING = new RegExp(`${TURN_WORDS}|${HOW_WORDS}`, 'g');
const HOW_ONLY = new RegExp(`^(?:${HOW_WORDS})+$`);
const ASKING_ONLY = new RegExp(`^(?:${TURN_WORDS}|${HOW_WORDS})+$`);
const RUN_RE = /[\p{Script=Han}々〆\p{Script=Katakana}ーa-z0-9.%]+/gu;

/** 罰があるかを聞くことば（「捕まる？」「罪になる？」）と、罰を書いてある説明 */
const PUNISHED = /捕ま[るりっらえ]|逮捕|刑務所|有罪|犯罪|罰[則金]?|罪/g;
const PUNISHES = /拘禁刑|罰金|罰せ/;

/** 当たったことばと、聞くときのことばを除いた残りに、その変更に書いてないことば（「働」「東京都」）があるか */
function hasMore(q: string, words: readonly string[], text: string): boolean {
  let rest = q;
  for (const w of [...words].sort((a, b) => b.length - a.length)) rest = rest.replaceAll(w, '　');
  if (PUNISHES.test(text)) rest = rest.replace(PUNISHED, '　');
  for (const [at] of rest.replace(ASKING, '　').matchAll(RUN_RE)) {
    const from = rest.indexOf(at);
    // 漢字1字は、送りがなまで見る（「生まれたら」の「生」は、「生活」に当たっても、同じことばではない）。すぐあとが助詞なら（「親の」）、その字だけ
    const said = [...at].length === 1 && from >= 0 && !/^[のはがをにもとで]/.test(rest.slice(from + 1)) ? rest.slice(from, from + 2) : at;
    if (!text.includes(said)) return true;
  }
  return false;
}

const newer = (a: ChangeRef, b: ChangeRef): number => (a.u.date < b.u.date ? 1 : a.u.date > b.u.date ? -1 : b.u.importance - a.u.importance);

/** 法律の名前（「生活保護法」「国籍法」）。「方法」「法案」「法律」「法人」は、ちがう */
const LAW_NAME = /[\p{Script=Han}ー]{2,}(?<!方)法(?![案律制的人])/gu;
/** 質問の中の、法律の名前（カタカナのあとだけのことも：「医療的ケア児支援法」の「児支援法」） */
export const lawNamesIn = (question: string): string[] => normalizeText(question).replace(/\s+/g, '').match(LAW_NAME) ?? [];

/** 変わること・決まったことを聞いているか（「上がる？」「どうなった？」「法律は？」） */
export const turnIn = (question: string): boolean => TURN_RE.test(normalizeText(question));

/** 質問が言っている変更。無ければ null */
export function changeSaid(question: string, updates: readonly UpdateItem[]): ChangeHit | null {
  const { entries, text } = indexOf(updates);
  // 「お米」「お店」は、「米」「店」のこと
  const q = normalizeText(question).replace(/\s+/g, '').replace(/お(?=[米店薬])/g, '');
  // 法律の名前（「生活保護法の改正は？」）を言っていれば、法案のさがし方で答える（chat/bills.ts）。呼び方に書いてある名前（「外国人土地法」「医療的ケア児支援法」）なら、その変更のこと
  if (lawNamesIn(q).some(name => !entries.some(e => e.words.some(w => w.endsWith(name) && q.includes(w))))) return null;
  const clear = (e: Entry): number => e.clear.filter(re => re.test(q)).length;
  let top: { e: Entry; words: string[] }[] = [];
  for (const e of entries) {
    if (!e.turns.every(re => re.test(q)) || (e.deed && !e.deed.test(q))) continue;
    const words = e.words.map(w => inAsk(q, w, e.words));
    if (words.some(w => w === null)) continue;
    // 同じ長さなら、変わることのことばも当たったほう（「インボイスの廃止」は、「インボイス」とだけ呼ぶものより）
    const best = top[0]?.e;
    const more = best ? e.len - best.len || clear(e) - clear(best) || best.turns.length - e.turns.length : 1;
    if (more > 0) top = [{ e, words: words as string[] }];
    else if (!more) top.push({ e, words: words as string[] });
  }
  if (!top.length) return null;
  const refs = top.filter((x, k) => top.findIndex(y => y.e.u === x.e.u && y.e.i === x.e.i) === k).sort((a, b) => newer(a.e, b.e));
  const { e, words } = refs[0]!;
  const c = e.u.changes![e.i]!;
  // 中身のちがう変更が、同じ長さで当たったら、どちらのことか決められない
  if (refs.some(x => x.e.u.changes![x.e.i]!.name !== c.name)) return null;
  const about = e.words.filter(w => !ASKING_ONLY.test(w));
  const near = about.length ? entries.filter(x => x.u.changes![x.i]!.name !== c.name && about.every(w => x.words.includes(w))) : [];
  // その変更のほかの呼び方のことばも、質問にあれば、その変更のこと（「ベビーシッター代は税金から引ける？」）。言っている年齢（「17歳は選挙運動できる？」）も
  const said = [...entries.filter(x => x.u === e.u && x.i === e.i).flatMap(x => x.words.map(w => found(q, w))), e.turns.includes(AGE) && AGE.exec(q)?.[0]].filter((w): w is string => !!w && w.length > 1);
  return {
    u: e.u,
    i: e.i,
    words: e.words.map((w, k) => words[k] ?? w),
    only: !hasMore(q, [...new Set([...words, ...said, ...(e.deed?.exec(q) ?? [])])], text.get(c) ?? ''),
    whole: !!e.whole,
    turn: TURN_RE.test(q),
    deed: !!e.deed,
    twins: refs.slice(1).map(x => ({ u: x.e.u, i: x.e.i })),
    about: e.words.flatMap((w, k) => (about.includes(w) ? [words[k] ?? w] : [])),
    near: near
      .filter((x, k) => near.findIndex(y => y.u === x.u && y.i === x.i) === k)
      .map(({ u, i }) => ({ u, i }))
      .sort(newer)
  };
}

/**
 * 当たったことばの、質問の中での言い方：「の」でつながっていれば、ひとつづきに（「所得の低い世帯への給付金」「議員定数」）。
 * あいだにほかのことばがあれば、1つずつ
 */
export function spokenWords(question: string, words: readonly string[]): string[] {
  const typed = question.normalize('NFKC');
  const low = typed.toLowerCase();
  const at = words.map(w => low.indexOf(w)).sort((a, b) => a - b);
  const end = Math.max(...words.map(w => low.indexOf(w) + w.length));
  const run = typed.slice(at[0], end);
  const between = words.reduce((rest, w) => rest.replace(w, ''), run.toLowerCase());
  return low.length === typed.length && at[0]! >= 0 && /^[の、・]*$/.test(between) ? [run] : [...words];
}

/**
 * 書いてあることの中に、ことばがぜんぶある変更（新しい順）。画面に出さない呼び方（aka）だけにあることばと、続きの項目（more）だけにあることばは、いっしょに数えない
 * （「ガソリンの減税は？」に、「自動車税の減税」と呼ばれ、続きの項目に「ガソリンで走るハイブリッド車」とある変更を並べない）
 */
export function changesWith(words: readonly string[], updates: readonly UpdateItem[]): ChangeRef[] {
  const own = words.map(normalizeText).filter(w => w.length > 1);
  if (!own.length || own.length < words.length) return [];
  const { main, shown } = indexOf(updates);
  const holds = (text: string | undefined): boolean => !!text && own.every(w => found(text, w) !== null);
  return updates
    .flatMap(u => (u.changes ?? []).map((c, i) => ({ u, i, c })))
    .filter(({ c }) => holds(main.get(c)) || holds(shown.get(c)))
    .map(({ u, i }) => ({ u, i }))
    .sort(newer);
}

/**
 * ことばが続きの項目（more）にだけ出てくる変更を、除く（「所得税の改正は？」に、政党への寄附の案の、これから検討することの1つに「所得税」とあるものを並べない）。
 * どの変更も、続きの項目にだけなら、そのまま
 */
export function changesMain(words: readonly string[], refs: readonly ChangeRef[], updates: readonly UpdateItem[]): readonly ChangeRef[] {
  const { main } = indexOf(updates);
  const near = refs.filter(r => words.every(w => found(main.get(r.u.changes![r.i]!) ?? '', normalizeText(w)) !== null));
  return near.length ? near : refs;
}

/** 聞くときのことばだけでできているか（「今年」「国」「人」）。もののことではない */
export const askingOnly = (word: string): boolean => ASKING_ONLY.test(normalizeText(word));

/** 同じもののことを言うことば（聞かれたことば、変わることの名前の中のことば）：車（電車や自転車は、ちがう）と、住まい（「家事」「家賃」の「家」は、ちがう） */
const SAME_THINGS: readonly (readonly [RegExp, RegExp])[] = [
  [/^(?:くるま|クルマ|マイカー|車検|.*(?<![電列]|自転|消防|救急)車)$/u, /(?<![電列]|自転|消防|救急)車(?!(?!税|重量税)\p{Script=Han})/u],
  [/^(?:家|自宅|住宅|住居|住まい|すまい|不動産|マイホーム|一軒家|戸建て?|持ち家|(?:新築|中古|分譲|タワー)?マンション|タワマン)$/u, /家(?!(?!税)\p{Script=Han})|住宅|マンション/u]
];
/**
 * 変わることの名前が、そのもののことを言っているか。「税」のほかの漢字が続くなら、ほかのことばの一部（「電気自動車」は「電気」のことではない）。
 * 「を」が続くなら、だれの税かを言うことば（「給料を上げた会社の減税」は、給料にかかる税ではない）
 */
function tellerOf(thing: string): (said: string) => boolean {
  const same = SAME_THINGS.find(([asked]) => asked.test(thing))?.[1];
  if (same) return said => same.test(said);
  const word = normalizeText(thing);
  return said => said.split(word).slice(1).some(after => !/^(?:を|(?!税)\p{Script=Han})/u.test(after));
}
/**
 * そのもの（「車」「マンション」）にかかる税の、変わること：名前か呼び方に、そのものと税の両方がある変更（「電気自動車の重量税」「古い車の税金」）。新しい順
 */
export function taxChangesOf(thing: string, updates: readonly UpdateItem[]): ChangeRef[] {
  const tells = tellerOf(thing);
  return updates
    .flatMap(u => (u.changes ?? []).map((c, i) => ({ u, i, says: [c.name, ...(c.aka ?? [])].map(normalizeText) })))
    .filter(({ says }) => says.some(s => s.includes('税') && tells(s)))
    .map(({ u, i }) => ({ u, i }))
    .sort(newer);
}

/** 「所得税の改正」の「改正」のように、どの変更のことかを言わないことば */
const PLAIN_TURN = /^(?:法?改[正定](?:法|案|法案)?|見直し?|変更)$/;
export const saysWhich = (word: string): boolean => !PLAIN_TURN.test(normalizeText(word));

/**
 * ほかの規則では答えられなかった質問の、さがすことば（words）が書いてある変更と、当たったことば。変わること・決まったことを聞いていないとき
 * （「選挙に出たい」「学校を休みたい」）は、当てない。どの変更にも言えることば（「改正」「規制」）も、数えない。
 * ことばが1つだけのときは、その変更の主題のとき（main：名前か呼び方の、はじめのことば。「食料品はいつから安くなる？」）か、
 * サイトの中で、その変更の題か中身にしか書いていないとき（「夫婦別姓の法案は？」「国籍法の動きは？」）だけ。
 * 主題の変更があれば、名前か呼び方のどこかにそのことばのある変更も、いっしょに（「消費税の動きは？」に、「5%の消費税」の案も）。
 * turn：変わること・決まったことを聞いているとみるか（「自動車税は？」のように、税の名前だけの質問でも当てるとき（local.ts の ansOtherTax）は、使う側が決める）
 */
export function changesFor(question: string, words: readonly string[], updates: readonly UpdateItem[], turn = TURN_RE.test(normalizeText(question))): { words: string[]; refs: ChangeRef[]; main: boolean } {
  if (!turn) return { words: [], refs: [], main: false };
  const own = words.filter(w => !ASKING_ONLY.test(normalizeText(w)));
  if (!own.length) return { words: [], refs: [], main: false };
  // 「所得税の減税の法律は？」は「所得税」と「減税」。それで当たらなければ、変わることのことばも除く（「食料品の値上げは？」の「食料品」）
  const wide = words.filter(w => !HOW_ONLY.test(normalizeText(w)) && saysWhich(w));
  const refs = wide.length > own.length ? changesWith(wide, updates) : [];
  if (refs.length) return { words: wide, refs, main: false };
  const all = changesWith(own, updates);
  if (own.length > 1) return { words: own, refs: all, main: false };
  const word = normalizeText(own[0]!);
  // 「パソコンで作る遺言書」は、遺言書のこと。「無償化でパソコンは買える？」に、当てない
  if (all.some(r => normalizeText(r.u.changes![r.i]!.name).startsWith(`${word}で`))) return { words: own, refs: [], main: false };
  const named = indexOf(updates).entries.filter(e => e.words.includes(word));
  if (named.some(e => e.words[0] === word)) return { words: own, refs: all.filter(r => named.some(e => e.u === r.u && e.i === r.i)), main: true };
  const inside = (r: ChangeRef): boolean => found(normalizeText([r.u.title, r.u.originalTitle ?? '', ...changeTexts(r.u.changes![r.i]!)].join('\n')), word) !== null;
  const sole =
    all.every(inside) &&
    new Set(all.map(r => r.u.changes![r.i]!.name)).size === 1 &&
    !updates.some(u => !all.some(r => r.u === u) && found(normalizeText(`${u.title}\n${u.summary}`), word) !== null);
  return { words: own, refs: sole ? all : [], main: false };
}

/** その名前の変わること（「電気自動車の重量税」）。同じ名前のものがいくつもあれば、いちばん新しいもの。無ければ null */
export const changeNamed = (name: string, updates: readonly UpdateItem[]): ChangeRef | null =>
  updates
    .flatMap(u => (u.changes ?? []).map((c, i) => ({ u, i, name: c.name })))
    .filter(x => x.name === name)
    .map(({ u, i }) => ({ u, i }))
    .sort(newer)[0] ?? null;

/**
 * かんたん応答のうち、国会の法案と予算案のゆくえを聞かれたときの答え（「審議中の法案は？」「否決された法案はある？」
 * 「公職選挙法の改正は成立した？」「消費税の法案は？」「議員立法は？」「補正予算は決まった？」）。
 *
 * 見るのは、国会の議案の記録から作った案件（ホームの「法案のゆくえ」と同じもの：lib/flow2/bills.ts の billLines）と、予算の案件。
 * 国会に出たすべての法案ではないので、数は、いつも「このサイトに載せている○件の中」と言う。
 * 話題を言って聞かれたら、題（人がまとめた動きがあれば、その題も）にそのことばが入っているもの。法律の名前（「消費税法」）がそのまま
 * 入っていなければ、「法」を外したことばでも見て、そう言う。1件に決まれば、その件のいまの段階とこれまでの動き（watch.ts の matterState。
 * 人がまとめた動きがあれば、その中身）、いくつもあれば、それぞれの段階を1行ずつ。
 * 段階だけを聞かれたら（「審議中の」「参議院で可決された」「内閣が出した」）、その段階のもの。成立した法律の一覧は、local.ts の ansUpdates。
 * 記録に無いこと（施行される日、賛成と反対の数）を聞かれたら、無いと先に言う
 */
import { fileUnsure } from '../data/fileState.ts';
import { dayText } from '../lib/dates.ts';
import { billLines, type BillLine } from '../lib/flow2/bills.ts';
import { hasAllTerms, queryTerms, searchText } from '../lib/text.ts';
import { matchesQuery, matterStageWord } from '../lib/updates.ts';
import type { Matter, ThemeId, UpdateItem } from '../types.ts';
import { retryAct, searchLabel } from './actions.ts';
import { otherYear } from './fiscal.ts';
import { wordsIn } from './grantTopic.ts';
import type { ChatContext, ChatReply, ReplyAction } from './types.ts';
import { matterState } from './watch.ts';

/**
 * 法律の名前（「児童扶養手当法」「子ども・子育て支援法」「民法」「働き方改革関連法」）。「申請方法」「療法」は、法律ではない。
 * かなの入った名前は、書いてあるものだけ（送りがなで切れた残り（「…き方改革法」の「方改革法」）を、名前と読まない）
 */
const KANA_IN_LAW = '子ども|こども|子育て|ひとり親|ものづくり|まちづくり|まち|ひと|しごと|くらし|みどり|いじめ|がん|たばこ|働き方|空き家|下請け|賃上げ|引き?上げ|及び';
export const LAW_RE = new RegExp(
  `(?<![\\p{Script=Han}ァ-ヶー])[民刑商憲]法(?![\\p{Script=Han}ァ-ヶー])|(?<![\\p{Script=Han}][ぁ-ん]?[きげりけ])(?:[\\p{Script=Han}ァ-ヶー・]|${KANA_IN_LAW}){2,}(?<![方手司立作療文技用寸])法(?![\\p{Script=Han}ァ-ヶー])`,
  'u'
);
const LAWS = new RegExp(LAW_RE.source, 'gu');
const ONE_LAW = new RegExp(`^(?:${LAW_RE.source})$`, 'u');
/** 法律の名前だけの字か（「「国籍法」の改正は？」の、かっこの中） */
export const isLawName = (s: string): boolean => ONE_LAW.test(s);

/**
 * 質問が言っている法律：名前（「改正道交法」→「道交法」）と、名前ではないもの（「年金改正法」は、年金の改正のこと）の話題。
 * rest は、それを空白にした残り
 */
export function lawsIn(question: string): { laws: string[]; topics: string[]; rest: string } {
  const laws: string[] = [];
  const topics: string[] = [];
  // 「商法改正」「公選法改正」は、名前と「改正」に分ける。引用した名前（「「国籍法」の改正」）も、名前
  const rest = question
    .replace(/法(?=(?:の?一部)?(?:改正|見直し))/g, '法 ')
    .replace(LAWS, said => {
      const name = said.replace(/^(?:改正|新|旧|現行)+(?=..)/, '');
      const topic = /^(.+?)(?:改正)法$/.exec(name)?.[1];
      if (/^改?正?法$/.test(name)) return ' 改正法 ';
      if (topic) topics.push(topic);
      else laws.push(name);
      return topic ? ' 改正法 ' : ' ';
    });
  return { laws: [...new Set(laws)], topics, rest };
}

/** 法案を言う名詞 */
const NOUN = /(?:改正)?(?:法律案|法案|議案)|改正法|議員立法|[衆参閣]法/;
/** 国会での扱いを言うことば（段階。上から順に見る） */
type Stage = 'open' | 'stopped' | 'half' | 'law' | 'passed';
const STAGES: readonly (readonly [Stage, RegExp])[] = [
  ['stopped', /否決|廃案|撤回|審議未了|(?:成立し|通ら|可決され)な(?:かった|くな)|止まった/],
  ['open', /未成立|(?:成立|可決)(?:して|されて)い?ない|まだ(?:決ま|通)って?い?ない|継続審議|審議(?![会官室委])中?/],
  ['law', /公布/],
  ['half', /可決/],
  ['passed', /成立|採決|通過|施行/]
];
/** 法案が決まったかを聞く、ふだんのことば。法律の名前か、法案・法律と一緒のときだけ見る */
const ENDED = /決ま|決定|通(?:った|って|る|り)|変わ(?:った|って|る)|どうな|その後|続報|改正|見直し|できた|始ま|進|いつから/;
/** 1件のゆくえを聞くことば（人がまとめた動きの中身ではなく、段階とこれまでの動きで答える） */
const PROGRESS = /どうな|その後|続報|審議(?![会官室委])|どこまで|段階/;
/** 案件のファイルが届いていないとき、ウォッチの答えにまかせる質問（保存してある題と、動きのまとめから、分かるところを言う） */
const AFTER = /どうな|その後|続報|どこまで/;
/** 出した人（「内閣が出した」「議員立法」「参議院議員提出の」） */
type By = '内閣' | '議員' | '衆議院' | '参議院';
const BY: readonly (readonly [By, RegExp])[] = [
  ['衆議院', /衆法|衆(?:議院|院)の?議員の?(?:が|から|による)?(?:提出|出)/],
  ['参議院', /参法|参(?:議院|院)の?議員の?(?:が|から|による)?(?:提出|出)/],
  ['内閣', /閣法|(?:内閣|政府)(?:の|が|から|による)?(?:提出|出|提案|の?法案)/],
  ['議員', /議員立法|議員(?:の|が|から|による)?(?:提出|出|提案)/]
];
/** だれが出したかを聞くことば */
const ASKS_BY = /提出者|(?:だれ|誰|どこ|どの(?:党|会派|議員))が(?:提出|出し|出て|提案)|(?:提出|出|提案)した(?:の|人|党|議員|会派)は?(?:だれ|誰|どこ|どの)/;
/**
 * 法案の記録（Matter）に無いこと。聞かれたら、無いと先に言う。施行の日は、人がまとめた動きがあれば、その「いつから」が答える
 */
const NOT_KEPT: readonly (readonly [RegExp, string])[] = [
  [/施行|いつから|効力/, '施行される日'],
  [/賛成|反対|賛否|(?<![投開得])票/, '賛成と反対の数']
];
const notKept = (question: string, told = false): string[] =>
  NOT_KEPT.slice(told ? 1 : 0).flatMap(([re, what]) => (re.test(question) ? [`${what}は、このサイトの法案の記録にはありません。`] : []));
/** この答えが受け持たない質問：意見募集・題を引用した質問（「「…」はどうなった？」は watch.ts）・頼みごと・ことばの意味や手続き・法案ではない決まり・何を指すか分からない質問 */
const NOT_HERE =
  /「|意見(?:の?募集|公募)|パブリック・?コメント|パブコメ|たら|ウォッチ|待ち受け|とは|って(?:何|なに)|どうやって|しくみ|仕組み|意味|違い|ちがい|違反|相談|条例|政令|省令|告示|条約|審議会|方法|作り方|補助金の?|助成金の?|(?:この|その(?!後)|あの)(?!国会|サイト|ほか|他)|それ(?!ぞれ)/;

/** 話題ではないことば。段階と名詞は、あとの「日」「者」とかなごと（「可決された」「法案について」「施行日」）、ほかは、あとの助詞だけ外す（「いまこどもの法案は？」） */
const TALK = new RegExp(
  `(?:${[ASKS_BY.source, NOUN.source, ...BY.map(([, re]) => re.source), ...STAGES.map(([, re]) => re.source), ENDED.source, ...NOT_KEPT.map(([re]) => re.source), '(?:一部)?改正|見直し|法律|予算案|提出|付託|議論|話し合|動き|状況|進み具合|件数|段階'].join('|')})(?:日|者|中|状況|時期|件数|数|率|予定|見込み|見通し)?[ぁ-ゖ]*|(?:${[
    '(?:(?:今|前|次の|臨時|特別|通常|第?[0-9]+回)の?)?国会|[衆参](?:議院|院)|内閣|政府|与党|野党|議員|委員会|本会議',
    'いま|今|現在|最近|最新|新しい|(?:今|来|去|昨)年度?|(?:今|先|来)[月週]|[0-9]+月',
    'どんな|どの|どれ|何件|何|なに|いつ|もう|まだ|ついに|結局|本当に|一覧|全部|すべて|ほか|重要な?|大事な?|注目|話題|教えて|見せて|知りたい|出て|出され|あり|ある|それぞれ|このサイト',
    'に(?:関する|関係する|ついての|対する|ついて|関して)|関連|関係|向け'
  ].join('|')})(?:の|は|が|を|に|で|と|も|へ|から|まで|って|いる|ます|か|する)*`,
  'gu'
);
/** 題を出す長さ。続きは、公式のページで読める */
const TITLE_MAX = 60;
const cut = (s: string): string => ([...s].length > TITLE_MAX ? `${[...s].slice(0, TITLE_MAX - 1).join('')}…` : s);
const ROWS = 5;

export interface BillAsk {
  stage: Stage | null;
  /** いまある院か、通った院（「参議院で審議中」「衆議院で可決された」） */
  house: '衆議院' | '参議院' | null;
  by: By | null;
  /** 話題のことばと法律の名前（どれも題に入っているものをさがす） */
  words: string[];
  /** words のうち、法律の名前 */
  laws: string[];
  /** 法案のことだと、はっきり言っているか（題に当たるものが無ければ、無いと言う） */
  sure: boolean;
  /** 読み取れなかったことばが残っているか */
  loose: boolean;
}

/** 税のことを言うことば。題には「税」とだけある（「所得税法等の一部を改正する…」） */
const TAX = /^(?:税金?|減税|増税|税制|税率)$/;

/** 国会の法案を聞く質問か。isTopic は、話題になりうることばか（「今回」「一般」は、ならない） */
export function readBills(question: string, isTopic: (word: string) => boolean): BillAsk | null {
  // 引用した法律の名前（「「国籍法」の改正は？」）は、かっこを外す
  const q = question
    .normalize('NFKC')
    .trim()
    .replace(/「([^「」]+)」/g, (all, name: string) => (isLawName(name) ? name : all));
  if (NOT_HERE.test(q)) return null;
  const { laws, topics, rest: body } = lawsIn(q);
  const noun = NOUN.test(body);
  const stage = STAGES.find(([, re]) => re.test(body))?.[0] ?? null;
  const diet = /国会/.test(q) && /審議|議論|話し合|話題|動き|何|なに|どうな/.test(q);
  const asksLaw = !!laws.length || /法律/.test(q);
  if (!noun && !stage && !diet && !asksLaw) return null;
  // 予算案は、下の budgetAnswer
  if (/予算/.test(q) && !noun && !asksLaw) return null;
  const words = [...laws, ...topics];
  let left = false;
  for (const piece of words.length ? [] : body.replace(TALK, ' ').split(/[\s、。,.?!？！・]+/).filter(Boolean)) {
    const read = wordsIn(piece)?.map(w => w.w) ?? piece.match(/[\p{Script=Han}ァ-ヶー々A-Za-z0-9]{2,}/gu) ?? [];
    const said = read.filter(w => TAX.test(w) || (w.length > 1 && isTopic(w)));
    words.push(...said.map(w => (TAX.test(w) ? '税' : w)));
    if (said.length < read.length) left = true;
  }
  const house = /([衆参])(?:議院|院)(?!の?議員)/.exec(q)?.[1];
  // 「消費税の減税」は、「消費税」だけでさがす
  const said = [...new Set(words)].filter((w, _, all) => w !== '税' || !all.some(x => x !== w && x.includes(w)));
  return {
    stage,
    house: house ? (house === '衆' ? '衆議院' : '参議院') : null,
    by: BY.find(([, re]) => re.test(q))?.[0] ?? null,
    words: said,
    laws,
    sure: noun || diet || (asksLaw && (!!stage || ENDED.test(body))),
    loose: left || /与党|野党|与野党|[0-9]+月|来年|去年|昨年|先月|先週|今[月週]|重要|大事|注目|話題/.test(q)
  };
}

export interface BillTools {
  isTopic: (word: string) => boolean;
  /** サイトの中をさがして当たるか */
  hits: (words: string) => boolean;
  /** 話題のことばの分野（「医療」は社会保障） */
  themeOf: (word: string) => ThemeId | undefined;
  /** 人がまとめた動きの答え */
  update: (u: UpdateItem) => ChatReply;
}

interface Bill {
  line: BillLine;
  m: Matter;
  /** さがす題（人がまとめた動きの題も） */
  text: string;
  /** いまの段階のことば（「参議院で審議中」） */
  word: string;
}

/** 案件に入っている、人がまとめた動き */
const curatedOf = (m: Matter, ctx: ChatContext): UpdateItem | undefined => m.updateIds.map(id => ctx.model.upById.get(id)).find(u => u?.id.startsWith('curated:'));

function billsOf(ctx: ChatContext): Bill[] {
  const byId = new Map(ctx.model.matters.map(m => [m.id, m]));
  return billLines(ctx.model.matters, ctx.today)
    .flatMap(line => {
      const m = byId.get(line.id);
      return m ? [{ line, m, text: searchText(`${m.title}\n${curatedOf(m, ctx)?.title ?? ''}`), word: matterStageWord(m, ctx.model.upById) ?? '' }] : [];
    })
    .sort((a, b) => (a.line.movedAt < b.line.movedAt ? 1 : a.line.movedAt > b.line.movedAt ? -1 : 0));
}

const isOpen = (b: Bill): boolean => !b.line.stop && b.line.gate < 2;
const isStage: Readonly<Record<Stage, (b: Bill) => boolean>> = {
  open: isOpen,
  stopped: b => !!b.line.stop,
  half: b => !b.line.stop && b.line.gate >= 1,
  law: b => b.line.gate === 3,
  passed: b => b.line.gate >= 2
};
const holds = (b: Bill, words: readonly string[]): boolean => hasAllTerms(b.text, queryTerms(words.join(' ')));

interface Hits {
  bills: Bill[];
  /** 題に入っていたことば */
  used: string[];
  /** 聞かれたことばそのものではなく、短くした・分けたことばで見つけたとき、もとのことば（「給与法」） */
  from?: string;
  /** used のどれかが入っているもの（どれも入っている題は無い） */
  any?: true;
  /** 題に入っているものが1件も無かったことば */
  none: string[];
}
/** 話題のことばが題に入っている法案。どれも入っているものが無ければ、ことばを短くするか、分けて見る */
function byWords(bills: readonly Bill[], words: readonly string[]): Hits {
  const all = bills.filter(b => holds(b, words));
  if (all.length) return { bills: all, used: [...words], none: [] };
  for (const w of words) {
    const rest = words.filter(x => x !== w);
    const chars = [...w];
    // 「消費税法」→「消費税」。「海洋資源」→「海洋」と「資源」（長い漢字のことばを2つに分けて、どちらも同じ題に入っているもの）
    const others = /..法$/.test(w)
      ? [[w.slice(0, -1)]]
      : chars.length < 4 || !/^[\p{Script=Han}]+$/u.test(w)
        ? []
        : Array.from({ length: chars.length - 3 }, (_, i) => [chars.slice(0, i + 2).join(''), chars.slice(i + 2).join('')]);
    for (const other of others) {
      const hits = bills.filter(b => holds(b, [...other, ...rest]));
      if (hits.length) return { bills: hits, used: [...other, ...rest], from: w, none: [] };
    }
  }
  const alone = words.length > 1 ? words.filter(w => bills.some(b => holds(b, [w]))) : [];
  return { bills: bills.filter(b => alone.some(w => holds(b, [w]))), used: alone, none: words.filter(w => !alone.includes(w)), ...(alone.length > 1 ? { any: true as const } : {}) };
}

/** 法案1件の1行：名前と、いまの段階（「参議院で審議中、12月1日（火）衆議院で可決」「12月11日（金）成立」）。who なら、だれが出したかも */
function rowOf({ line, word, m }: Bill, today: string, who = false): string {
  const sent = line.gate ? null : m.events.find(e => e.text === '提出');
  const since = sent ? `${dayText(sent.date, today)}提出` : line.when;
  return `・${cut(line.name)}${who ? `（${line.house ? `${line.house}議員` : '内閣'}が提出）` : ''}：${line.stop || line.gate >= 2 ? line.when : `${word || '審議中'}、${since}`}`;
}

/** 段階を言う形：名詞の前（「いま審議中の法案」）と、うしろ（「…で、いま審議中のもの」） */
const STAGE_SAID: Readonly<Record<Stage, string>> = { open: 'いま審議中の', stopped: '否決などで止まった', half: '可決された', law: '公布まで記録されている', passed: '成立した' };
const BY_SAID: Readonly<Record<By, string>> = { 内閣: '内閣が提出した', 議員: '議員が提出した', 衆議院: '衆議院議員が提出した', 参議院: '参議院議員が提出した' };
const NEWEST = '新しく動いた順';

/** 答えに並べた法案の、公式の議案経過のページ */
const linksOf = (bills: readonly Bill[]): { name: string; url: string }[] | undefined => {
  const out = bills.flatMap(({ line }) => (line.link ? [{ name: cut(line.name), url: line.link.url }] : []));
  return out.length ? out : undefined;
};

/** 「政策の動き」を、ことばで絞って開くボタン。答えに並べた法案が、どれもその一覧に出るときだけ */
function listAct(bills: readonly Bill[], query: string, ctx: ChatContext): ReplyAction | null {
  const shown = new Set(ctx.model.visibleUpdates.filter(u => matchesQuery(u, query)).map(u => u.id));
  return bills.length && bills.every(b => shown.has(b.m.id) || b.m.updateIds.some(id => shown.has(id))) ? { label: `政策の動きを、「${query}」で絞って表示`, run: { kind: 'updates', type: 'all', theme: 'all', query } } : null;
}

/** 決まったか・いつからかを聞いているか（段階で絞った一覧ではなく、その件がどうなったかを聞いている） */
const asksEnd = (question: string): boolean => /成立(?!した(?:もの|[一-龥]))|可決(?!された)|決ま|通(?:った|る)(?!法)|いつから|施行/.test(question);

const quoted = (words: readonly string[], or = 'と'): string => words.map(w => `「${w}」`).join(or);

/** none：言われた名前の法案が、このサイトに載せているものの中に無い答え（ほかの発表に当たるものがあれば、そちらを先に：local.ts） */
export type BillReply = ChatReply & { none?: true };

export function billAnswer(question: string, ctx: ChatContext, tools: BillTools): BillReply | null {
  const budget = budgetAnswer(question, ctx, tools);
  if (budget) return budget;
  const ask = readBills(question, tools.isTopic);
  if (!ask) return null;
  const late = fileUnsure(ctx.model.data, 'matters');
  if (late) return ask.sure && !AFTER.test(question) ? lateReply(late) : null;
  const bills = billsOf(ctx);
  if (!bills.length) return null;
  const { stage, house, by } = ask;
  const HERE = `このサイトに載せている${bills.length}件の中`;
  const fits = (b: Bill): boolean =>
    (!stage || isStage[stage](b)) &&
    (!by || (by === '内閣' ? !b.line.house : by === '議員' ? !!b.line.house : b.line.house === by)) &&
    // 「参議院で審議中」は、いまある院。「衆議院で可決された」は、そこを通ったもの
    (!house || (stage === 'open' ? b.word.startsWith(house) : stage === 'half' || stage === 'stopped' ? b.m.events.some(e => e.text.startsWith(house) && (stage === 'half' ? /可決/ : /否決|議決不要|撤回|未了/).test(e.text)) : true));
  /** 段階と、出した人の言い方（「議員が提出した」「いま参議院で審議中の」） */
  const kind = [by ? BY_SAID[by] : '', stage ? (house && stage === 'open' ? `いま${house}で審議中の` : house && stage === 'half' ? `${house}で可決された` : STAGE_SAID[stage]) : ''].filter(Boolean).join('、');
  const end = asksEnd(question);
  const who = ASKS_BY.test(question);
  if (ask.words.length) {
    const found = byWords(bills, ask.words);
    if (!found.bills.length) {
      if (!ask.sure) return null;
      // 題には無くても、分野が分かれば（「医療の法案は？」）、その分野の法案
      const theme = ask.laws.length ? undefined : ask.words.map(tools.themeOf).find(t => !!t);
      const near = theme ? bills.filter(b => b.m.theme === theme && (end || fits(b))) : [];
      if (theme && near.length) return listReply(near, `${ctx.model.themeName(theme)}に関係する法案${kind && !end ? `で、${kind}もの` : ''}は${near.length}件です（${HERE}。${NEWEST}）。`, '', ctx, who);
      const query = ask.words.join(' ');
      return {
        none: true,
        text: `題に${quoted(ask.words, 'や')}が入っている法案は、${HERE}にありません。国会に出た法案の、すべてではありません。`,
        actions: [...(tools.hits(query) ? [{ label: searchLabel(query), run: { kind: 'search', query } } as const] : []), LAWS_ACT]
      };
    }
    // 段階や出した人も言っていれば、それでも絞る。1件も残らなければ、絞る前のものを、どの段階かといっしょに
    const kept = end || !kind ? found.bills : found.bills.filter(fits);
    const hits = kept.length ? kept : found.bills;
    const title = `題に${quoted(found.used, found.any ? 'か' : 'と')}が入っている`;
    // 人がまとめた動きがあるのが1件だけなら、何が変わるかまで分かる、その中身で答える（ほかの法案も、そのあとに）
    const told = PROGRESS.test(question) || (hits.length > 1 && !end) ? [] : hits.flatMap(b => curatedOf(b.m, ctx) ?? []);
    const one = told.length === 1 ? tools.update(told[0]!) : hits.length === 1 ? matterState(hits[0]!.m, ctx) : null;
    const notes = [
      ...notKept(question, !!one && !!told[0]?.qa?.when),
      ...(found.from ? [`題に「${found.from}」が入っている法案はないので、${quoted(found.used)}が入っているもので答えます。`] : []),
      ...(found.none.length ? [`題に${quoted(found.none, 'や')}が入っている法案は、${HERE}にありません。`] : []),
      ...(kept.length ? [] : [`${title}法案で、${kind}ものは、${HERE}にありません。`])
    ];
    const noted = (r: ChatReply): ChatReply => (notes.length ? { ...r, text: [...notes, r.text].join('\n') } : r);
    if (!one) return noted(listReply(hits, `${title}法案${kept.length && kind && !end ? `で、${kind}もの` : ''}は${hits.length}件です（${HERE}。${NEWEST}）。`, found.used.join(' '), ctx, who));
    if (hits.length === 1) return noted(who ? { ...one, text: `${byOf(hits[0]!)}\n${one.text}` } : one);
    const others = hits.filter(b => curatedOf(b.m, ctx)?.id !== told[0]?.id);
    return noted({
      ...one,
      text: [one.text, `${title}法案は、ほかに${others.length}件あります。`, ...others.slice(0, ROWS).map(b => rowOf(b, ctx.today, who))].join('\n'),
      sources: [...(one.sources ?? []), ...(linksOf(others.slice(0, ROWS)) ?? [])]
    });
  }
  const missing = notKept(question);
  const loose = ask.loose ? '。聞かれた話題や条件では、絞っていません' : '';
  // だれが出したか：出した人ごとの数
  if (who && !by && !stage) {
    const n = (x: By): number => bills.filter(b => (x === '内閣' ? !b.line.house : b.line.house === x)).length;
    return listReply(bills, `このサイトに載せている国会の法案${bills.length}件のうち、内閣が提出したものが${n('内閣')}件、衆議院議員が${n('衆議院')}件、参議院議員が${n('参議院')}件です。どの議員が出したかは、公式のページに書いてあります。\n新しく動いたもの`, '', ctx, true);
  }
  // 成立した法律の一覧は、local.ts の ansUpdates（ほかの法律の知らせも入る）
  if (stage === 'passed' && !by && !house && !missing.length) return null;
  if (!stage && !by && !NOUN.test(question) && !/国会/.test(question)) return null;
  if (stage || by) {
    const hits = bills.filter(fits);
    const head = (n: string): string => `${kind}法案は${n}`;
    if (hits.length) return listReply(hits, [...missing, `${head(`${hits.length}件です`)}（${HERE}。${NEWEST}${loose}）。`].join('\n'), listQuery(stage, by), ctx);
    return { text: [...missing, `${head(`、${HERE}にありません`)}。`].join('\n'), actions: [LAWS_ACT] };
  }
  // 「どんな法案が出ている？」「国会で何を話し合っている？」：段階ごとの数と、審議中のもの
  const [open, stopped, passed] = [bills.filter(isOpen), bills.filter(isStage.stopped), bills.filter(isStage.passed)];
  const counts = [
    [passed.length, '成立'],
    [open.length, 'いま審議中'],
    [stopped.length, '否決などで止まったもの']
  ].flatMap(([n, w]) => (n ? [`${w}${n}件`] : []));
  return listReply(
    open,
    [...missing, `このサイトに載せている国会の法案は${bills.length}件です（${counts.join('・')}${loose}）。国会に出た法案の、すべてではありません。`, ...(open.length ? [`いま審議中のもの（${NEWEST}）`] : [])].join('\n'),
    '審議中',
    ctx
  );
}

/** だれが出した法案か */
const byOf = (b: Bill): string => (b.line.house ? `${b.line.house}議員が提出した法案です。どの議員かは、公式のページに書いてあります。` : '内閣が提出した法案です。');

/** 段階や出した人だけで絞った一覧を、「政策の動き」で開くときのことば（動きの説明と発表元に、そのまま入っていることば） */
const listQuery = (stage: Stage | null, by: By | null): string =>
  [by ? (by === '議員' ? '議員提出の法案' : by === '内閣' ? '内閣提出の法案' : `${by}議員提出の法案`) : '', stage === 'open' ? '審議中' : ''].filter(Boolean).join(' ');

const LAWS_ACT: ReplyAction = { label: '政策の動きを、法律で絞って表示', run: { kind: 'updates', type: 'law', theme: 'all' } };

function listReply(hits: readonly Bill[], head: string, query: string, ctx: ChatContext, who = false): ChatReply {
  const shown = hits.slice(0, ROWS);
  const act = query ? listAct(hits, query, ctx) : null;
  return {
    text: [head, ...shown.map(b => rowOf(b, ctx.today, who)), ...(hits.length > shown.length ? [`ほかに${hits.length - shown.length}件あります。`] : [])].join('\n'),
    actions: [act ?? LAWS_ACT],
    sources: linksOf(shown)
  };
}

const lateReply = (late: 'waiting' | 'failed'): ChatReply =>
  late === 'waiting'
    ? { text: '法案と予算の案件は、まだ読み込んでいるところです。読み込めたら、もう一度聞いてください。' }
    : { text: '法案と予算の案件を読み込めませんでした。下のボタンで、もう一度読み込めます。', actions: [retryAct('matters')] };

/* ---------- 予算案 ---------- */

/** 予算が決まったかを聞くことば（「いつ成立する？」「決まった？」「どうなった？」）。額や使いみちの質問は、お金の流れの答え */
const BUDGET_STAGE = /成立|可決|否決|決ま|決定|通(?:った|って|る|り|過)|どうな|どこまで|審議|編成|進み具合|その後/;
const NOT_STAGE = /いくら|何兆|金額|規模|内訳|使(?:い|わ|う)|増え|減[っり]|比べ|くらべ/;

/** 予算の案件（来年度の予算・補正予算）の、いまの段階。どの予算のことか決まらない質問と、案件の無い年度は null */
function budgetAnswer(question: string, ctx: ChatContext, tools: Pick<BillTools, 'isTopic'>): ChatReply | null {
  const q = question.normalize('NFKC').trim();
  if (NOT_HERE.test(q) || !/予算/.test(q) || !BUDGET_STAGE.test(q) || NOT_STAGE.test(q)) return null;
  // 「防衛の予算は決まった？」は、国の予算の全体のことではない
  const rest = q
    .replace(/(?:国の)?(?:第?[0-9一二三]次|第[0-9一二三]号)?の?(?:補正|当初|本|暫定)?予算案?|(?:来|今|昨|去)年度?|令和[0-9]+年度?|20[0-9]{2}年度?|政府案?|国会|内閣|財務省/g, ' ')
    .replace(new RegExp(`(?:${BUDGET_STAGE.source})[ぁ-ゖ]*`, 'g'), ' ')
    .replace(TALK, ' ');
  if ((rest.match(/[\p{Script=Han}ァ-ヶー々A-Za-z0-9]{2,}/gu) ?? []).some(tools.isTopic)) return null;
  const late = fileUnsure(ctx.model.data, 'matters');
  if (late) return AFTER.test(q) ? null : lateReply(late);
  const all = ctx.model.matters.filter(m => m.type === 'budget');
  const year = otherYear(q, 0, ctx.today);
  const extra = /補正/.test(q);
  const no = /第?([0-9一二三])次|第([0-9一二三])号/.exec(q);
  const digit = no ? (({ 一: '1', 二: '2', 三: '3' }) as Record<string, string>)[(no[1] ?? no[2])!] ?? (no[1] ?? no[2])! : '';
  const unfinished = (m: Matter): boolean => m.cur < Math.max(0, m.steps.indexOf('成立'));
  const list = all.filter(
    m =>
      /補正/.test(m.title) === extra &&
      (!year || m.title.includes(`令和${year - 2018}年度`)) &&
      (!digit || new RegExp(`第${digit}(?:次|号)`).test(m.title)) &&
      // 年度を言わずに「予算案は決まった？」なら、まだ成立していない予算
      (extra || !!year || unfinished(m))
  );
  if (!list.length) return null;
  if (list.length === 1) return matterState(list[0]!, ctx);
  return {
    text: [
      `このサイトに載せている補正予算は${list.length}件です（${NEWEST}）。`,
      ...list.map(m => {
        const e = m.events.at(-1);
        return `・${m.title}：${matterStageWord(m, ctx.model.upById) ?? '発表'}${e ? `（${dayText(e.date, ctx.today)} ${e.text}）` : ''}`;
      })
    ].join('\n'),
    actions: [{ label: '政策の動きを、「補正予算」で絞って表示', run: { kind: 'updates', type: 'all', theme: 'all', query: '補正予算' } }],
    sources: list.flatMap(m => m.links.slice(0, 1).map(l => ({ name: m.title, url: l.url })))
  };
}

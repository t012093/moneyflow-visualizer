/**
 * かんたん応答（chat/local.ts）の、国会の法案を段階で聞かれたときの答え。
 *   ・「審議中の法案は？」「いま国会で審議中の法案は？」：審議中のものだけを、どちらの院かといっしょに
 *   ・「否決された法案は？」「成立しなかった法案は？」：審議が止まったものだけを、止まったわけと日といっしょに
 *   ・「可決された法案は？」「成立した法案は？」：成立した法律の数（enactedLine）と新しいものの並び（local.ts の ansUpdates）、一方の院だけで可決された法案
 *     （「衆議院で可決された法案は？」のように院を言っていれば、その院だけで可決されたものを先に）
 *   ・「法案は？」「今国会の法案は？」：審議中のものと、ほかの法案の数
 *   ・「国籍法の改正は？」「選挙の法案は？」「公選法の改正は？」：題にそのことば（略した名前も）がある法案と法律。1件なら「その後どうなった？」と
 *     同じ答え（chat/watch.ts）、2件以上なら、どれも段階といっしょに。法律の名前なのに無ければ、記録に無いと言う。ほかの話題なら、ここでは答えない
 *   ・「国籍法は？」「公職選挙法は成立した？」：法律の名前だけ・名前と進み具合だけなら、その名前の法案か法律が記録にあるときだけ、上と同じ
 *   ・「国籍法の改正案は何が変わるの？」「参議院議員が出した水俣病の法案の中身は？」：中身を聞いていれば、その法案を開いて聞いたときと同じ答え（local.ts）
 *   ・「先月成立した法律は？」「今年公布された法律は何件？」：時期を言っていれば（chat/past.ts）、その間に成立・公布した法律の数と日
 *   ・「審議中の法案はどうなる？」「来年成立する法律は？」：この先の見通しは載せていないことと、審議中の法案
 * 時期を言わない「成立した法律は？」は、ここでは答えない（せまく読む：only.ts）。
 *
 * もとは、国会の議案の案件（matters.json の origin が bill）。数と短い名前は、ホームの「法案のゆくえ」と同じ読み方（lib/flow2/bills.ts の billLines）、
 * 段階のことばは、画面のどこでも同じ matterStageWord。記録のことだけを言い、この先のことは言わない
 */
import { eventDateLabel, dayText, jstDayOf } from '../lib/dates.ts';
import { billLines, type BillLine } from '../lib/flow2/bills.ts';
import { staleText } from '../lib/stale.ts';
import { matterStageWord, matterStop } from '../lib/updates.ts';
import { fileUnsure } from '../data/fileState.ts';
import type { Matter } from '../types.ts';
import { retryAct, searchLabel } from './actions.ts';
import type { SiteHits } from './local.ts';
import { only, plain, shortFor } from './only.ts';
import { notYet, PAST, pastSpan, type Past } from './past.ts';
import type { ChatContext, ChatReply, ReplyAction } from './types.ts';
import { watchAnswer } from './watch.ts';

/* ---------- 何を聞いているか ---------- */

const BILL = '(?:法律?案)';
const HOUSE = '(?:衆議院|参議院|衆院|参院)';
/** 国会・いまのこと（どの聞き方にもあってよい）。「通常国会」「臨時国会」は、記録のある国会とちがうことがあるので入れない */
const WHERE = '(?:今の国会|この国会|今国会|国会|(?:いま|今)|今年|最近|さいきん|新しい|話題|注目|主な|おもな|大事な|重要な)';
/** 「重要法案」「目玉法案」：どの法案のことかは、記録に無い（題に「重要」がある法律のことではない） */
const KEY = '(?:重要|重大|目玉|対決|注目)';
/** 審議中（まだ成立も否決もしていない） */
const NOW =
  '(?:審議中|提出中|検討中|議論中|(?:審議|議論|検討)(?:して|されて|が続いて)|話し合(?:って|われて)|(?:まだ)?(?:成立|可決)(?:して|されて)(?:い)?ない|まだ決まって(?:い)?ない|(?:決まり|成立し|可決され|通り)そうな?)';
/** 審議が止まった（lib/updates.ts の STOPPED のことばと、ふだんの言い方） */
const STOPPED = '(?:否決(?:に|と)?(?:された|した|なった)?|廃案(?:に|と)?(?:された|した|なった)?|撤回(?:された|した)?|審議未了(?:に|と)?(?:なった)?|(?:成立|可決)(?:しなかった|されなかった)|通らなかった)';
const PASSED = '(?:可決(?:済みの?|された|した)?|成立(?:済みの?|された|した)?|通(?:過した|った)|決まった)';
const STATE = '(?:(?:審議|いまの?|今の?)?状況|段階|提出(?:された|した)|出された|出て(?:い)?る|数)';
/** 国会が閉じても、次の国会へ続けること（まだ審議中のうち） */
const KEPT = '(?:(?:継続審[議査]|閉会中審査)(?:に|と)?(?:なった|なって(?:い)?る|された|中)?)';
/** この先のこと（「審議中の法案はどうなる？」「いつ成立する？」）。見通しは、記録に無い */
const AHEAD = '(?:(?:この先|今後|これから)?の?(?:どう(?:な(?:りそう|って(?:い)?く|る)|なの)|見通し|ゆくえ|行方)|いつ(?:ごろ|頃)?(?:成立|可決|決ま)(?:する|される|りそう|しそう|る|します|されます))';

/** これから成立する法律（「来年成立する法律は？」「年内に可決されそうな法案は？」） */
const COMING = '(?:成立|可決|公布)(?:(?:する|される)(?:予定|見込み|見通し)?の?|します|されます|(?:され|し)そうな?|(?:予定|見込み|見通し)の?)';
const FUTURE = '(?:(?:この)?(?:あと|後)|年内|年度内|来年度?|再来年度?|今年度?|本年度?|来月|今月|来週|今週|今後|これから|この先|近いうち|もうすぐ|(?:\\d{4}|令和\\d{1,2})年度?|\\d{1,2}月(?:\\d{1,2}日)?|中|までに?)';

/** 「ほかに審議中の法案は？」の「ほかに」（1つの法案を開いて、ほかのものを聞いているとき） */
const ELSE = '(?:ほか|他|別)(?:に|の)(?:も|は)?';

export interface BillAsk {
  /** now：審議中／stopped：審議が止まった／passed：可決・成立した／all：段階を言っていない */
  want: 'now' | 'stopped' | 'passed' | 'all';
  /** 院を言っていれば、その院（「参議院で審議中の法案は？」） */
  house: '衆議院' | '参議院' | null;
  /** 止まったわけを言っていれば、そのことば（「否決」「廃案」「撤回」）。「成立しなかった」なら null */
  stop: string | null;
  /** 可決を聞いている（成立だけでなく、一方の院で可決されたものも。「可決された」「国会を通った」） */
  oneHouse: boolean;
  /** 次の国会へ続けるもの（「継続審議の法案は？」） */
  kept?: true;
  /** この先のことを聞いている（「審議中の法案はどうなる？」） */
  ahead?: true;
}

/** 国会の法案を聞いているか。話題・名前・ほかの頼みのことばが1つでもあれば null（ほかの規則が答える） */
export function billAsk(typed: string): BillAsk | null {
  const q = plain(typed);
  if (new RegExp(COMING).test(q) && /法律|法案/.test(q) && only(q, COMING, FUTURE, BILL, '法律', HOUSE, WHERE, '新しく?|新たに')) {
    return { want: 'now', house: /衆/.test(q) ? '衆議院' : /参/.test(q) ? '参議院' : null, stop: null, oneHouse: false, ahead: true };
  }
  const stop = /否決|廃案|撤回|未了/.exec(q)?.[0] ?? null;
  const kept = new RegExp(KEPT).test(q);
  const now = kept || new RegExp(NOW).test(q);
  // 「いま国会で何を審議している？」は、法案ということばが無くても、法案のこと。「審議中の法律」「否決された法律」も、法案のこと（法律は、成立したもの）
  // 「審議中のやつを全部見せて」「ほかに審議中のものは？」も
  const others = /審議/.test(q) && now && new RegExp(`${ELSE}|やつ|もの|案件|一覧|全部|ぜんぶ|すべて|何件`).test(q);
  if (!others && !/法律?案/.test(q) && !(/国会|議院|[衆参]院/.test(q) && /審議|議論|話し合/.test(q)) && !((now || stop || new RegExp(STOPPED).test(q)) && /法律/.test(q))) return null;
  if (/とは(?:何|なに|なん)?(?:ですか)?$|って(?:何|なに|なん)(?:ですか)?$/.test(q) || !only(q, BILL, '法律', HOUSE, KEPT, STOPPED, NOW, AHEAD, 'どうなった', PASSED, STATE, WHERE, KEY, ...(now ? [ELSE, '案件', '見たい|みたい', 'ど(?:れ|の)(?:くらい|ぐらい)'] : []))) return null;
  const house = /衆/.test(q) ? '衆議院' : /参/.test(q) ? '参議院' : null;
  const want = new RegExp(STOPPED).test(q) ? 'stopped' : now || !/法/.test(q) ? 'now' : new RegExp(PASSED).test(q) ? 'passed' : 'all';
  const ahead = want !== 'passed' && want !== 'stopped' && new RegExp(AHEAD).test(q);
  return { want, house, stop: stop === '未了' ? '審議未了' : stop, oneHouse: /可決|通/.test(q), ...(kept ? { kept } : {}), ...(ahead ? { ahead } : {}) };
}

/** これから来る時期のことば（「来年の法律は？」「今後の法律は？」）。過ぎた時期と、月や年の数字は、past.ts */
const TO_COME = '(?:(?:再来|来|次の?)年度?|来月|来週|今後|これから|この先)';

/** 時期を言って、成立した法律を聞いているか（「先月成立した法律は？」「今年公布された法律は何件？」「11月の法律は？」）。ほかの話題があれば null。まだ来ていない時期（「2027年に成立した法律は？」）なら 'ahead' */
export function lawTimeAsk(typed: string, today: string): { past: Past; promulgated: boolean; passed: boolean } | 'ahead' | null {
  const q = plain(typed);
  const w = new RegExp(PAST).exec(q) ?? new RegExp(TO_COME).exec(q);
  // 「今年の法案は？」は、審議中のものも。「成立する法律」は、これからのこと
  if (!w || !/法律(?!案)|法(?:律)?案.*(?:成立|可決|公布|通)|(?:成立|可決|公布|通).*法(?:律)?案/.test(q) || /(?:成立|可決|公布)(?:する|される|します|しそう|予定)/.test(q)) return null;
  const rest = `${q.slice(0, w.index)}、${q.slice(w.index + w[0].length)}`;
  const LAW = '(?:(?:成立|可決|公布)(?:済みの?|された|した|して(?:い)?る|されて(?:い)?る)?|(?:でき|出来)た|決まった|通(?:過した|った))';
  if (!only(rest, '、', BILL, '法律', LAW, '国会|議院', '新し(?:い|く)|新たに|あたらし(?:い|く)', '中に?|全部で|どのくらい|どれ(?:くらい|だけ)|件数|数')) return null;
  const past = pastSpan(w[0], today);
  return past ? { past, promulgated: /公布/.test(rest), passed: /可決|通/.test(rest) } : notYet(w[0], today) || new RegExp(TO_COME).test(w[0]) ? 'ahead' : null;
}

/** 1つの法案の進み具合を聞くことば（「は審議中？」「はどこまで進んだ？」「はいつ成立する？」） */
const WHEN = 'いつ(?:ごろ|頃)?(?:から)?(?:成立|可決|公布|施行)?(?:する|される|します|されます|した|された|しました|されました)?';
const HOW = `(?:どこまで進(?:んだ|んで(?:い)?る)|どう(?:な(?:って(?:い)?る|る))?|行方|ゆくえ|について|(?:最新|新しい|最近)?の?(?:動き|うごき|ニュース|続報|情報)|${WHEN})`;
const PROGRESS = [NOW, PASSED, STOPPED, STATE, HOW];
/** 話題ではないことば：どの法律の題にもあることば（「制度」「特別措置法」）と、出し手（「議員の法案」） */
const FORM = '(?:法律?|法令|税|[こそあ]の|制度|措置|特別|特例|臨時|規制|規則|関係|利用|支給|推進|確保|整備|創設|実施|見直し|一部|状況|等|国|議員|議会|政府|内閣|[与野]党|立法)';
/** 法律の名前（「道路交通法」「憲法」）。「申請方法」は、ちがう */
const LAW_NAME = /(?<![方手技療作製司立違合適])(?<=[\p{Script=Han}\p{Script=Katakana}ー])法$/u;
/** どの法律のことでもない「…法」（「現行法」「関係法案」「重要法案」「特別措置法」） */
export const anyLaw = (law: string): boolean => only(law.slice(0, -1), FORM, KEY, '現行|新|旧|改正|同|本|当|関連|基本|一般|時限|共通');
/** 話題の前の、段階や院のことば（「参議院で審議中の選挙の法案は？」） */
const LEAD = new RegExp(`^(?:${[WHERE, HOUSE, ...PROGRESS].join('|')}|[にでの])+`);

/**
 * 法律の名前と、変わるかを聞くことば（「道路交通法は変わる？」「道交法改正で自転車はどうなる？」）。「…の改正は？」と同じ質問。
 * 税の法律（「消費税法は変わった？」）は、税の答え（chat/taxes.ts）。「地方交付税法」は、税の法律ではない
 */
const CHANGED =
  /^([^はがをにで]{1,20}(?:(?<![方手技療作製司立違合適税])|(?<=交付税))法)(?:(?:は|が|って|も)(?:いつ|何が|なにが|どこが|どう|もう|本当に)*変わ(?:る|った|ります|りました)|の?改正(?:で|によって)[^、。]{1,16}(?:は|が)?(?:どう(?:なる|変わる)|変わる))(?:って)?(?:本当|ほんとう?)?(?:なの|ですか|んですか|の|か)*$/;

/** 話題や名前を言った法案・法律の質問（「国籍法の改正は？」「選挙の法案は？」）の、そのことば。段階だけの質問・ウォッチの頼み・ほかのことなら null */
export function billTopic(typed: string): string | null {
  const q = plain(typed).replace(/[「」]/g, '').replace(CHANGED, '$1の改正は');
  const m = NAMED.exec(q);
  return m && !/どうなった|その後/.test(q) && only(m[4]!, ...PROGRESS) ? topicOf(m) : null;
}

/** 議員という人のこと（「国会議員の給与の法律は？」）。「参議院議員の国籍法の改正案」の「参議院議員の」は、出し手 */
const OF_MEMBERS = 'の(?:選挙|定数|人?数|給[与料]|手当|報酬|歳費|ボーナス|賞与|年金|任期|秘書|不正|汚職|裏金|待遇|身分|資産|経費|仕事|活動|情報|特権|処分)';
/** だれが出したか（「参議院議員が出した」「野党の衆議院議員が提出した」「内閣提出の」「議員立法の」）。「内閣府設置法」「議員歳費法」の「内閣」「議員」は、ちがう */
const SPONSOR = new RegExp(
  `^(?:(?:[与野]党|[\\p{L}ー]{2,8}党)の)?(?:(?:衆議院|参議院|衆院|参院|国会)の?議員(?!${OF_MEMBERS})|議員立法|議員(?!${OF_MEMBERS})|内閣|政府|[与野]党|[\\p{L}ー]{2,8}党)` +
    '(?:[がので](?:国会に)?(?:提出(?:した|して(?:い)?[るた]|の)?|出した|出して(?:い)?[るた])?|(?:国会に)?提出(?:した|の)?)',
  'u'
);
const sponsorOf = (typed: string): string => SPONSOR.exec(plain(typed).replace(/[「」]/g, ''))?.[0] ?? '';
/** 言われた出し手の、議案の番号のはじめ（「参議院議員が出した」なら gian:san-。「野党」なら、どちらの院の議員でも）。言っていなければ null。「与党」と、党の名前だけのときは、内閣と議員のどちらもあるので null */
function saidSponsor(typed: string): RegExp | null {
  const who = sponsorOf(typed);
  return /衆議?院/.test(who) ? /^gian:shu-/ : /参議?院/.test(who) ? /^gian:san-/ : /内閣|政府/.test(who) ? /^gian:kaku-/ : /野党|議員/.test(who) ? /^gian:(?:shu|san)-/ : null;
}
/** 出した党を言っていれば、はじめに言う1行 */
const partyLine = (typed: string): string[] => (/党/.test(sponsorOf(typed)) ? ['どの党が出した法案かは、記録にありません。'] : []);
/** 言われた出し手の法案が、名前の合うものの中に無いとき */
const OTHER_SPONSOR = 'その出し手の法案は、記録にありません。';

const NAMED = /^(.{2,40}?)(の|に関する|をめぐる)?(法|一部)?(?:改正(?:法?案)?|法律?案|法律)(.*)$/;
/** NAMED で読んだ質問の、話題や名前のことば（前に付く出し手や段階のことばは除く）。段階だけ・どの法律の題にもあることばだけなら null */
function topicOf(m: RegExpExecArray): string | null {
  // 「公職選挙法改正」の「法」は名前の終わり、「豪雪地帯の法改正」の「法」は「法改正」
  const topic = `${m[1]}${m[2] || m[1]!.endsWith('の') ? '' : (m[3] ?? '')}`.replace(SPONSOR.test(m[1]!) ? SPONSOR : LEAD, '').replace(/の$/, '');
  return topic.length < 2 || only(topic, FORM, KEY) || (/法$/.test(topic) && anyLaw(topic)) || new RegExp([NOW, PASSED, STOPPED].join('|')).test(topic) ? null : topic;
}

/** 法案の中身を聞くことば（「の内容は」「は何が変わるの」「のポイントは」「は誰に関係ある」） */
const CONTENT =
  '(?:(?:主な|おもな|具体的な|くわしい|詳しい)?(?:内容|中身|概要|要[点約旨]|ポイント|目的|ねらい|狙い|趣旨|背景|理由|影響|問題点|論点|争点)|(?:何|なに|どこ|どう)(?:が|を|は)?(?:どう)?(?:変わ(?:る|った|ります|りました|って(?:い)?る)|変え(?:る|た|ます|ようとして(?:い)?る)|かわ(?:る|った|ります)|違う|ちがう)|(?:誰|だれ|どんな人)(?:に|が)?(?:関係(?:する|ある|します|あります)?|対象|影響(?:する|ある|します|あります)?)|(?:どんな|どういう|何の|なんの)(?:法案|法律|改正|内容|もの|こと)?|(?:くわしく|詳しく|簡単に|かんたんに|わかりやすく|分かりやすく)|(?:説明|解説)(?:して)?)';
/** 法案の「審議」（「国籍法の改正案の審議はいつ？」「国籍法の審議状況は？」）：その法案の進み具合を聞くのと同じ */
const DEBATE = /(?<=[法案正])の(?:国会での?)?審議(?:の?(?:状況|予定|日程|見通し))?(?=[はが]|って|[?？。\s]|$)/;

/** 名前や話題を言って、その法案の中身を聞いているとき（「国籍法の改正案は何が変わるの？」「水俣病の法案の中身は？」）の、そのことば */
export function billContent(typed: string): string | null {
  const m = NAMED.exec(plain(typed).replace(/[「」]/g, ''));
  return m && new RegExp(CONTENT).test(m[4]!) && only(m[4]!, CONTENT, ...PROGRESS) ? topicOf(m) : null;
}

/** 法律の名前だけの質問（「国籍法は？」「公職選挙法について教えて」）や、名前と進み具合だけの質問（「国籍法は成立した？」）の、その名前。ほかのことばがあれば null */
export function lawOnly(typed: string): string | null {
  const q = plain(typed).replace(/(?:って|は|について|のこと)*(?:を?(?:教えて|知りたい)(?:ください|です)?)?$/, '');
  const step = /^([^のをがはで]+法)(?:は|が|って)(.+)$/.exec(q);
  const name = step && only(step[2]!, ...PROGRESS) ? step[1]! : q;
  return LAW_NAME.test(name) && !/[のをがはで]/.test(name) && !anyLaw(name) ? name : null;
}

/* ---------- 答え ---------- */

/** 並べる件数。これより多ければ、新しく動いたものからここまでと、残りの数 */
const ROWS = 8;

interface Bill {
  m: Matter;
  l: BillLine;
}

/** 国会の議案を、新しく動いたものから */
function billsOf(ctx: ChatContext): Bill[] {
  const byId = new Map(ctx.model.matters.map(m => [m.id, m]));
  return billLines(ctx.model.matters, ctx.today)
    .map(l => ({ m: byId.get(l.id)!, l }))
    .sort((a, b) => (a.l.movedAt < b.l.movedAt ? 1 : a.l.movedAt > b.l.movedAt ? -1 : 0));
}
/** 名前にそのことばがある法案。法律の名前なら、その法律のものだけ（「水道法」に「下水道法」を入れない） */
const holding = (all: readonly Bill[], word: string): Bill[] => all.filter(b => (LAW_NAME.test(word) ? lawIn(b.l.title, word) : plain(b.l.title).includes(word)));
/** 審議中：成立・公布に着いていなくて、審議が止まってもいない */
const isOpen = (b: Bill): boolean => !b.l.stop && b.l.gate < 2;

/** 法案の短い名前（ホームの「法案のゆくえ」と同じ）。短くならないものは、もとの題（まだ成立していないものを「…法律」と呼ばない） */
const nameOf = (l: BillLine): string => (/法律$/.test(l.name) ? l.title : l.name);

/** 「衆議院で審議中」「参議院で審議中。衆議院では12月1日（火）に可決」 */
function openRow(b: Bill, ctx: ChatContext): string {
  const word = matterStageWord(b.m, ctx.model.upById) ?? '審議中';
  return `・${nameOf(b.l)}：${word}${b.l.gate === 1 && b.l.first ? `。${b.l.first}では${b.l.brief}に可決` : ''}`;
}

/** 「12月14日（月）に参議院で否決」。止まったことを記録した出来事が無ければ、審議状況のことばだけ */
function stopRow(b: Bill, ctx: ChatContext): string {
  const s = matterStop(b.m);
  const e = s?.idx != null ? b.m.events[s.idx] : undefined;
  return `・${nameOf(b.l)}：${e ? `${eventDateLabel(e.date, ctx.today)}に${e.text}` : (s?.label ?? b.l.stop)}`;
}

/**
 * 略した名前（「警職法」「個人情報保護法」）にあたる、題の中の法律の名前：同じ字で始まり、字が同じ順にあるもの。1つに決まるときだけ。
 * 制度の名前の法律（「児童手当法」）は、略した名前ではない（「児童扶養手当法」とみない）。amended なら、いまある法律を改正する法案の題だけから
 */
function fullName(short: string, bills: readonly Bill[], { model }: ChatContext, amended: boolean): string | null {
  if (short.length < 3 || model.programs.some(p => plain(p.name) === short.replace(/法$/, ''))) return null;
  const names = new Set(
    bills
      .map(b => plain(b.l.title).split('の一部を改正する'))
      .filter(([name = '', change]) => (!amended || change) && shortFor(short, name))
      .map(([name = '']) => name)
  );
  return names.size === 1 ? [...names][0]! : null;
}

/** 名前から「の」「等」「の支給に関する」などを除く（「個人情報の保護に関する法律」→「個人情報保護法」、「特別児童扶養手当等の支給に関する法律」→「特別児童扶養手当法」） */
const cutName = (name: string): string => name.replace(/に関する法律$/, '法').replace(/の|等|支給|推進|実施|確保/g, '');
/** ふつうの縮め方をしただけの名前か：近い名前ではなく、その法律 */
const isShort = (short: string, name: string): boolean => cutName(short) === cutName(name);

/** 題の中に、その名前の法律が出ているか。「水道法」は「下水道法」ではなく、「国立大学法」は「国立大学法人」ではない */
function lawIn(title: string, law: string): boolean {
  const t = plain(title);
  for (let i = t.indexOf(law); i >= 0; i = t.indexOf(law, i + 1)) {
    if (/(?:^|[^\p{Script=Han}\p{Script=Katakana}ー]|改正|新|旧)$/u.test(t.slice(0, i)) && !/^[律令人典規制務廷学的定]/.test(t.slice(i + law.length))) return true;
  }
  return false;
}

/** 法律の名前のすぐあとの、改正や国会のこと（「国籍法の改正案」「国籍法の審議」「公職選挙法改正」）。「施行令」「施行規則」は、ほかの決まり */
const ON_BILL = '(?:の?(?:一部を?)?の?(?:改正|見直し?|変更|審議|審査|成立|可決|否決|採決|公布|施行(?!令|規則|細則)|廃案|行方|ゆくえ)(?:法?案|法)?|の?法?(?:律)?案)';
/** 「国籍法が改正されたら」「商法が変わると」 */
const IF_CHANGED = 'が(?:改正|見直|成立|可決|施行|変わ|変え)[^、。?!]{0,5}?(?:たら|ると|れば|た場合|たとき|た時)';
/** 文のどこかに出ている、法律の名前（「国籍法の審議、いまどこ？」の「国籍法」）。「申請方法」「司法」「憲法」と「公職選挙法違反」は、ちがう */
const LAW_SAID = new RegExp(`(?<![\\p{Script=Han}\\p{Script=Katakana}ー])([\\p{Script=Han}\\p{Script=Katakana}ー]{1,20}?(?<![方手技療作製司立違合適憲])法)(?=${ON_BILL}|[^\\p{Script=Han}\\p{Script=Katakana}ー]|$)`, 'gu');
/** ほかのことも並べて聞いている（「児童手当の金額と、国籍法の改正と、電気代の補助は？」「消費税はいつ1%になる？あと公職選挙法の改正は？」）：名前の前と、改正のことばのあと */
const LISTED_BEFORE = /(?:(?<!もっ|きっ|ちょっ|ずっ|やっ)と|や|とか|も|あと|それから|ついでに|[?!。])[、\s]*$/;
const LISTED_AFTER = /^[^、。?!]{0,20}(?:と|や|とか)、|^(?:と|や|とか)(?!は|いう|言う|って|聞|思)|[?!。][^?!。]*(?:あと|それと|それから|ついでに|[\p{Script=Han}\p{Script=Katakana}ー]{3,}(?:は|って|の))/u;
/** 法律のことを言う形（「国籍法って」「国籍法は」「国籍法のこと」）。「商法で決まっている帳簿」「児童扶養手当法にもとづく手当」は、その法律が変わる話ではない */
const NAMED_ALONE = /^(?:って(?:いう(?:の|法律))?|とは|は|が|を|も|の(?:こと|件|話)|について|[、\s?!。]|$)/;
const DIET = /改正|法案|法律案|審議|可決|否決|採決|廃案|公布|国会(?!議員)/;
const CHANGES = /^(?:って(?:いう(?:の|法律))?|は|が|を|も|について)?(?:は|が)?(?:いつ(?:ごろ|頃|から)?|何が|なにが|どこが|どう|もう|本当に|ほんとに|実際|これから|今度|こんど|今年|来年|近いうちに|全部|また|結局|[、\s])*(?:変わ|変え|見直|成立|施行)/;
/** 手続きや違反、その法律ができたときのこと */
const NOT_BILL = /違反|届け?出|申請|手続|書類|窓口|(?:成立|制定|公布|施行)(?:した|された)(?:法律|のは)|[こそあ]の(?:法律|法?案|改正)/;
/** 出した人と、わけ（「国籍法改正案を出したのは誰？」「国籍法の改正はなぜ？」）：法案の説明（「参議院議員提出の法案です」）と、中身のこと */
const WHO_WHY = /提出者|(?:誰|だれ)(?:が|の|なの|[?]|$)|なぜ|なんで|どうして/;
/** 変わったあとのことを聞くことば（「国籍法が変わったら、二重国籍はどうなる？」「警職法の改正でクマは撃てる？」）：法案の中身のこと */
const AFTER = /(?:変わ(?:った|る)|(?:改正|成立|施行|可決)(?:(?:さ?れ|し)(?:た|る)|する)?)(?:ら|と|なら|で(?!す))(?!.*(?:教え|知らせ|メール|連絡|通知))/;
/**
 * 決まった形では読めないが、法律の名前と、国会や改正のことばがある質問を、同じことを聞く決まった形にする：「国籍法の改正は？」か、中身のことなら「国籍法の改正案の内容は？」。
 * 名前のすぐあとが改正や審議のことばで（「国籍法の改正案は、いつ成立しそう？」）、ほかのことを並べて聞いていなければ、ほかの規則より先に見る。
 * last は、ほかの規則では答えられなかったとき：「国籍法って変わるの？」「国籍法は、国会でどうなってる？」も。
 * 題にその法律の名前がある法案が記録に無いか、そういう法律を2つ以上言っていれば null
 */
export function billMentioned(typed: string, ctx: ChatContext, last = false): string | null {
  const text = typed.normalize('NFKC');
  const said = [...text.matchAll(LAW_SAID)].map(m => ({ law: m[1]!, before: text.slice(0, m.index), after: text.slice(m.index + m[0].length) })).filter(s => !anyLaw(s.law));
  const all = said.length ? billsOf(ctx) : [];
  const held = said.filter(s => all.some(b => lawIn(b.l.title, s.law)));
  const [law, more] = new Set(held.map(s => s.law));
  if (!law || more) return null;
  const sure = held.some(({ before, after }) => {
    const on = new RegExp(`^(?:${ON_BILL}|${IF_CHANGED})`).exec(after);
    return !!on && (last || !(LISTED_BEFORE.test(before) || LISTED_AFTER.test(after.slice(on[0].length))));
  });
  if (!sure && !(last && !NOT_BILL.test(text) && held.some(s => NAMED_ALONE.test(s.after) && (DIET.test(text) || CHANGES.test(s.after))))) return null;
  const q = plain(typed);
  const inner = new RegExp(CONTENT).test(q) || WHO_WHY.test(q) || AFTER.test(q);
  return `${sponsorOf(typed)}${law}の${inner ? '改正案の内容' : '改正'}は？`;
}

/**
 * 出した議員や党と、話題を言った「…案」を、決まった形にする（「野党が出してた消費税を下げる案は、結局どうなった？」→「野党が出してた消費税の法案は？」）：
 * 内閣が出して成立した、同じ話題の法律で答えないように。題にその話題がある法案が無ければ null
 */
export function billBy(typed: string, ctx: ChatContext): string | null {
  const who = sponsorOf(typed);
  if (!who || /内閣|政府/.test(who)) return null;
  const [said, topic] = /^([\p{Script=Han}\p{Script=Katakana}ー]{2,12}?)(?:(?:の?税率)?を(?:引き)?下げる|の?(?:減税|引き?下げ))?の?(?:法律?)?案(?!\p{Script=Han})/u.exec(plain(typed).slice(who.length)) ?? [];
  if (!topic || only(topic, FORM, KEY) || !holding(billsOf(ctx), topic).length) return null;
  return `${who}${topic}の法案${new RegExp(CONTENT).test(plain(typed).slice(who.length + said!.length)) ? 'の内容' : ''}は？`;
}

/** 話題や名前を言った法案の答え。題に当たる法案が無ければ null（法律の名前を言っていれば、無いこと） */
function ansNamed(typed: string, ctx: ChatContext, hits: SiteHits): ChatReply | null {
  const quoted = /「(.+)」/.exec(typed)?.[1];
  // かぎかっこで引いた動きの題には、local.ts（quotedTitle）がくわしく答える。同じ題の動きが2件以上あって、出し手を言っていれば、ここで、その出し手のものを
  const same = quoted ? ctx.model.updates.filter(u => u.title === quoted).length : 0;
  if (same === 1 || (same && !saidSponsor(typed))) return null;
  const all = billsOf(ctx);
  const q = plain(typed).replace(/^「(.+)」/, '$1');
  // 題そのままか、段階で聞いた答えの行の名前（「スポーツ競技不正対策の推進は？」）
  const says = (name: string): boolean => q.startsWith(plain(name)) && only(q.slice(plain(name).length), ...PROGRESS);
  const titled = all.find(b => says(b.l.title));
  const said = titled ? null : billTopic(typed);
  const asked = titled ? null : (said ?? lawOnly(typed));
  const having = (word: string): Bill[] => holding(all, word);
  // その名前の法案が無ければ、略した名前とみて、「エネルギー法」なら「エネルギー」で
  const none = !!asked && !having(asked).length;
  // 「スポーツ不正対策法案」は、「スポーツ不正対策法」の案。「消費税の引き下げ法案」は、名前ではない
  const law = none && /^[\p{Script=Han}\p{Script=Katakana}ー]+(?<!法)$/u.test(asked) && (q.includes(`${asked}法案`) || q.includes(`${asked}法律案`)) ? `${asked}法` : asked;
  const full = none && /法$/.test(law!) ? fullName(law!, all, ctx, !said) : null;
  const near = !!full && !isShort(law!, full);
  const topic = full ?? (none && said && /法$/.test(asked) && asked.length > 3 ? asked.slice(0, -1) : asked);
  const row = titled ?? (topic ? undefined : all.find(b => says(nameOf(b.l))));
  const found = topic ? having(topic) : row ? [row] : [];
  // 出し手も言っていて、その出し手のものが1件なら、それ（「参議院議員が出した手当の法案は？」）
  const by = titled ? null : saidSponsor(typed);
  const his = by ? found.filter(b => by.test(b.m.id)) : found;
  const hit = his.length === 1 ? his : found;
  const other = [...(found.length ? partyLine(typed) : []), ...(found.length && !his.length ? [OTHER_SPONSOR] : [])];
  // 法律の名前なのに、法案にも、ほかの動き（政令案の意見募集など）の題にも無ければ、無いと言う（「道路交通法の改正は？」に、道路の予算で答えない）
  const { old, day, till } = asOf(ctx);
  if (!hit.length && said && asked && all.length && LAW_NAME.test(asked)) {
    // 法案は無くても、題にその名前のある動きがあれば、その数と、さがすボタン（「介護保険法の改正は？」に、介護の予算で答えない）
    const moves = ctx.model.updates.filter(u => lawIn(u.title, asked)).length;
    if (moves) return { text: [...old, `題に「${asked}」がある動きは、${moves}件です。下のボタンで見られます。`].join('\n'), actions: [searchFor(asked), LAWS] };
    const lack = `名前に「${asked}」が入った法案と法律は、このサイトの記録${day ? `（${day}まで）` : ''}にはありません。正式な名前とちがうと、見つからないことがあります。`;
    return { text: [...old, lack].join('\n'), actions: [...(hits(asked) === false ? [] : [searchFor(asked)]), LAWS] };
  }
  // 「医療の法案はいつ成立する？」は、その分野の動き（local.ts）。法律の名前なら、どれも段階といっしょに並べる
  if (hit.length > 1 && new RegExp(WHEN).test(q) && !(asked && LAW_NAME.test(asked))) return null;
  const passed = hit.filter(b => !b.l.stop && !isOpen(b)).length;
  // 略した名前とみたときは、近いだけだと言う（「警察法」は、「警察官職務執行法」とは別の法律）
  const count = `${near ? `名前が「${law}」に近い` : `名前に「${topic}」が入った`}${passed === hit.length ? '法律' : passed ? '法案と法律' : '法案'}は、${hit.length}件です。`;
  if (hit.length < 2) {
    // 同じ題の法案がほかにもあれば、言われた出し手を付けて聞く（題だけでは、どちらか決まらない）
    const pin = by && his.length === 1 && all.filter(b => b.l.title === hit[0]!.l.title).length > 1 ? `${/^gian:kaku-/.test(hit[0]!.m.id) ? '内閣' : /^gian:shu-/.test(hit[0]!.m.id) ? '衆議院議員' : '参議院議員'}提出の` : '';
    const a = hit[0] ? watchAnswer(`${pin}「${hit[0].m.title}」は、その後どうなった？`, ctx) : null;
    // 題のはじめの、法律の名前（「国籍法」「豪雪地帯」）なら、そのまま。ほかのことば（「水俣病」「警察」）なら、何でさがしたかを先に
    const own = !topic || (!near && found.length > 1) || (!near && plain(hit[0]?.l.title ?? '').startsWith(topic) && (topic.length > 3 || topic.endsWith('法')));
    // 古いデータなら、その答えが、いつまでの記録かを言う（chat/watch.ts）ので、ここでは言わない
    return a && { ...a, text: [...other, ...(own ? [] : [`${old.length ? '' : till}${count}`]), a.text].join('\n') };
  }
  const open = hit.filter(isOpen);
  const stopped = hit.filter(b => b.l.stop);
  const lines = [
    ...open.map(b => openRow(b, ctx)),
    ...hit.filter(b => !open.includes(b) && !stopped.includes(b)).map(b => `・${nameOf(b.l)}：${b.l.when}`),
    ...stopped.map(b => stopRow(b, ctx))
  ];
  return {
    text: [...old, ...other, `${till}${count}`, ...lines.slice(0, ROWS), ...(lines.length > ROWS ? [`ほかに${lines.length - ROWS}件あります。`] : [])].join('\n'),
    actions: [searchFor(topic!), LAWS]
  };
}

/** 中身を聞かれた法案の答え：1本なら inside（その法案を開いて聞いたときと同じ答え）。2本以上なら並べ、法律の名前なのに無ければ、記録に無いと言う */
function ansContent(typed: string, ctx: ChatContext, hits: SiteHits, inside: (m: Matter) => ChatReply): ChatReply | null {
  const topic = billContent(typed);
  const all = topic ? billsOf(ctx) : [];
  if (!topic || !all.length) return null;
  const full = /法$/.test(topic) && !holding(all, topic).length ? fullName(topic, all, ctx, false) : null;
  const near = !!full && !isShort(topic, full);
  const found = holding(all, full ?? topic);
  const by = saidSponsor(typed);
  const his = by ? found.filter(b => by.test(b.m.id)) : found;
  const [one, more] = his.length === 1 ? his : found;
  // だれが出したかは、すぐあとの説明が言う（「参議院議員提出の法案です」）。言われた出し手のとおりだとは言わない（党の名前は、記録に無い）
  if (!one || more) return one || LAW_NAME.test(topic) ? ansNamed(`${sponsorOf(typed)}${topic}の改正は？`, ctx, hits) : null;
  const a = inside(one.m);
  const which = `名前の${near ? '近い' : '合う'}${/案$/.test(one.l.title) ? '法案' : '法律'}は、「${one.l.title}」です。`;
  return { ...a, text: [...partyLine(typed), ...(his.length ? [] : [OTHER_SPONSOR]), which, a.text].join('\n') };
}

/** いつまでの記録か（day は、その日のことば。1週間より前のデータなら、はじめに言う1行も） */
function asOf({ model, today }: ChatContext): { old: string[]; day: string; till: string } {
  const old = staleText(model.data.matters.generatedAt, today);
  const at = jstDayOf(model.data.matters.generatedAt);
  const day = at ? dayText(at, today) : '';
  return { old: old ? [old] : [], day, till: old || !day ? 'この記録で、' : `${day}までの記録で、` };
}

const isLaw = (b: Bill): boolean => !b.l.stop && b.l.gate >= 2;
const enactedOf = (all: readonly Bill[]): number => all.filter(isLaw).length;
/** 成立した法律が、記録に何件あるか（「成立した法律は何件？」と、新しいものだけを並べる一覧の前）。案件のデータが無いときは '' */
export function enactedLine(ctx: ChatContext): string {
  const n = enactedOf(billsOf(ctx));
  return n ? `${asOf(ctx).till}成立した法律は${n}件です。` : '';
}

/** 成立・公布の日。日の記録が無ければ、いつからいつまでのあいだか（前と後の出来事から）。どちらも分からなければ null */
function lawDay({ m }: Bill, promulgated: boolean): { from: string; to: string } | null {
  const i = m.events.findIndex(e => (promulgated ? /^公布/ : /し、成立$|^成立/).test(e.text));
  if (i >= 0) return { from: m.events[i]!.date, to: m.events[i]!.date };
  const next = m.events.findIndex(e => /公布/.test(e.text));
  return promulgated || next < 1 ? null : { from: m.events[next - 1]!.date, to: m.events[next]!.date };
}

/** 成立・公布した法律と、その日 */
interface Enacted {
  b: Bill;
  from: string;
  to: string;
}
/** 成立・公布の日が分かる法律（新しい順） */
const enactedLaws = (known: readonly Bill[], promulgated: boolean): Enacted[] =>
  known
    .flatMap(b => {
      const at = lawDay(b, promulgated);
      return at ? [{ b, ...at }] : [];
    })
    .sort((a, b) => (a.to < b.to ? 1 : a.to > b.to ? -1 : 0));
const inPast = (past: Past, { from, to }: Enacted): boolean => past.from <= from && to <= past.to;
const lawRow = ({ b, from, to }: Enacted, word: string, today: string): string =>
  `・${b.l.title}：${from === to ? `${eventDateLabel(to, today)}に${word}` : `${eventDateLabel(from, today)}から${eventDateLabel(to, today)}までのあいだに${word}`}`;

/** 言われた時期に成立した法律（「11月11日に決まったことは？」）と、その日のことば。国会の議案の案件が1つも無いファイルなら null */
export function lawsPassedIn(past: Past, ctx: ChatContext): { m: Matter; title: string; date: string; day: string }[] | null {
  const all = billsOf(ctx);
  const day = ({ from, to }: Enacted): string => (from === to ? dayText(to, ctx.today) : `${dayText(from, ctx.today)}から${dayText(to, ctx.today)}までのあいだ`);
  return all.length ? enactedLaws(all.filter(isLaw), false).filter(l => inPast(past, l)).map(l => ({ m: l.b.m, title: l.b.l.title, date: l.to, day: day(l) })) : null;
}

/** 時期を言って聞かれた、成立・公布した法律の答え。国会の議案の案件が1つも無いファイルなら null */
export function ansLawTime({ past, promulgated, passed }: { past: Past; promulgated: boolean; passed: boolean }, ctx: ChatContext): ChatReply | null {
  const all = billsOf(ctx);
  if (!all.length) return null;
  const { today, model } = ctx;
  const word = promulgated ? '公布' : '成立';
  const known = all.filter(isLaw);
  const laws = enactedLaws(known, promulgated);
  // 日の記録が1つも無いファイルでは、「ありません」と言わない
  const undated = known.length - laws.length;
  if (!laws.length && undated && !promulgated) return null;
  const hit = laws.filter(l => inPast(past, l));
  const { old, till } = asOf(ctx);
  const said = `${past.name}に${word}した法律は`.replace('公布した', '公布された');
  const row = (l: Enacted): string => lawRow(l, word, today);
  const lines = [...old, `${till}${said}${hit.length ? `${hit.length}件です。` : 'ありません。'}`, ...hit.slice(0, ROWS).map(row)];
  if (hit.length > ROWS) lines.push(`ほかに${hit.length - ROWS}件あります。`);
  if (!hit.length && laws.length) lines.push(`いちばん新しく${word}${promulgated ? 'された' : 'した'}のは、次の法律です。`, row(laws[0]!));
  // 「11月に可決された法案は？」：その時期に一方の院で可決されて、まだ成立していないもの
  const half = passed ? all.filter(b => isOpen(b) && b.l.gate === 1 && past.from <= b.l.at && b.l.at <= past.to) : [];
  if (half.length) lines.push(`このほか、一方の院で可決され、成立していない法案が${half.length}件あります。`, ...half.map(b => openRow(b, ctx)));
  if (undated) lines.push(promulgated ? `成立していて、公布された日の記録がまだない法律が、ほかに${undated}件あります。` : `成立した日の記録がない法律が、ほかに${undated}件あります。`);
  // 記録より前の時期も入っていれば、数え落としがありうることを言う
  const start = model.data.updates.items.reduce((a, u) => (u.date < a ? u.date : a), today);
  if (past.from < start) lines.push(`このサイトに載せているのは、${dayText(start, today)}からの動きです。それより前のものは、入っていないことがあります。`);
  return { text: lines.join('\n'), actions: [LAWS] };
}

const searchFor = (query: string): ReplyAction => ({ label: searchLabel(query), run: { kind: 'search', query } });
const LAWS: ReplyAction = { label: '政策の動きを表示', run: { kind: 'updates', type: 'law', theme: 'all' } };

const stopWord = (word: string): string => (word === '否決' ? '否決された' : `「${word}」となった`);

/** 国会の法案を、段階か、話題・名前で聞かれたときの答え。聞いていなければ null。laws は、成立した法律の並び、hits は、サイトの中をさがして当たるか（local.ts） */
export function billAnswer(typed: string, ctx: ChatContext, laws: () => ChatReply, hits: SiteHits, inside?: (m: Matter) => ChatReply): ChatReply | null {
  const time = lawTimeAsk(typed, ctx.today);
  const timed = time && time !== 'ahead' && ansLawTime(time, ctx);
  if (timed) return timed;
  const ask = billAsk(time === 'ahead' ? 'これから成立する法律は？' : typed);
  if (!ask) return ansNamed(typed.replace(DEBATE, ''), ctx, hits) ?? (inside ? ansContent(typed, ctx, hits, inside) : null);
  const { model } = ctx;
  const list = LAWS;
  const late = fileUnsure(model.data, 'matters');
  if (late && ask.want !== 'passed')
    return late === 'waiting'
      ? { text: '法案と予算の案件は、まだ読み込んでいるところです。読み込めたら、もう一度聞いてください。', actions: [list] }
      : { text: '法案と予算の案件を読み込めませんでした。下のボタンで、もう一度読み込めます。', actions: [list, retryAct('matters')] };
  const all = billsOf(ctx);
  // 国会の議案の案件が1つも無いファイルでは、「ありません」と言わない（ほかの規則が、政策の動きから答える）
  if (!all.length && ask.want !== 'passed') return null;
  const of = (word: string | null, first: string | null = null): boolean => !ask.house || !!word?.startsWith(ask.house) || first === ask.house;
  const open = all.filter(b => isOpen(b) && of(matterStageWord(b.m, model.upById)));
  const stopped = all.filter(b => b.l.stop);
  const rows = (bs: readonly Bill[], row: (b: Bill, c: ChatContext) => string): string[] => [...bs.slice(0, ROWS).map(b => row(b, ctx)), ...(bs.length > ROWS ? [`ほかに${bs.length - ROWS}件あります。`] : [])];
  const enacted = enactedOf(all);
  const { old: lines, till } = asOf(ctx);
  if (ask.want === 'passed') {
    const one = ask.oneHouse && ask.house ? all.filter(b => b.l.gate === 1 && b.l.first === ask.house) : [];
    if (one.length)
      return {
        text: [
          ...lines,
          `${till}${ask.house}で可決され、成立していない法案は${one.length}件です。`,
          ...rows(one, (b, c) => (b.l.stop ? stopRow(b, c) : openRow(b, c))),
          ...(enacted ? [`このほか、成立した法律が${enacted}件あります。`] : [])
        ].join('\n'),
        actions: [list]
      };
    const a = laws();
    const half = ask.oneHouse ? all.filter(b => isOpen(b) && b.l.gate === 1 && of(null, b.l.first)) : [];
    if (!half.length) return a;
    const said = [...new Set(half.map(b => `${b.l.first}で可決され、${matterStageWord(b.m, model.upById) ?? '審議中'}の`))];
    const where = said.length === 1 ? said[0]! : '一方の院で可決され、もう一方の院で審議中の';
    return { ...a, text: [a.text, `このほか、${where}法案が${half.length}件あります。`, ...rows(half, b => `・${nameOf(b.l)}`)].join('\n') };
  }
  const place = ask.house ? `${ask.house}で` : '';
  if (ask.want === 'stopped') {
    const here = stopped.filter(b => of(matterStageWord(b.m, model.upById)));
    const mine = ask.stop ? here.filter(b => b.l.stop!.includes(ask.stop!)) : here;
    const halted = `${place || '否決などで'}止まった法案は`;
    const what = ask.stop ? `${place}${stopWord(ask.stop)}法案は` : halted;
    lines.push(`${till}${what}${mine.length ? `${mine.length}件です。` : 'ありません。'}`, ...rows(mine, stopRow));
    // ほかの止まり方のもの：聞かれたものが無ければ並べ、あれば、数とことばだけ
    const others = here.filter(b => !mine.includes(b));
    if (others.length && !mine.length) lines.push(`${halted}${others.length}件です。`, ...rows(others, stopRow));
    else if (others.length) lines.push(`このほか、${[...new Set(others.map(b => b.l.stop!))].map(w => `${stopWord(w)}法案が${others.filter(b => b.l.stop === w).length}件`).join('、')}あります。`);
    return { text: lines.join('\n'), actions: [list] };
  }
  if (ask.ahead) lines.push('この先の見通しは、載せていません。');
  // 「継続審議の法案は？」：国会が閉じているあいだだけ、審議状況が「閉会中審査」になる
  const kept = ask.kept ? open.filter(b => /閉会中|継続/.test(matterStageWord(b.m, model.upById) ?? '')) : [];
  if (kept.length) return { text: [...lines, `${till}${place}継続審議の法案は${kept.length}件です。`, ...rows(kept, openRow)].join('\n'), actions: [searchFor('閉会中審査'), list] };
  if (ask.kept) lines.push(`${till}${place}継続審議となった法案はありません。`);
  lines.push(`${ask.kept ? '' : till}${place}審議中の法案は${open.length ? `${open.length}件です。` : 'ありません。'}`, ...rows(open, openRow));
  if (ask.want === 'all') {
    const more = [...(enacted ? [`成立した法律が${enacted}件`] : []), ...(stopped.length ? [`否決などで止まった法案が${stopped.length}件`] : [])];
    if (more.length) lines.push(`このほか、${more.join('、')}あります。`);
    return { text: lines.join('\n'), action: list };
  }
  return { text: lines.join('\n'), actions: [...(open.length ? [searchFor('審議中')] : []), list] };
}

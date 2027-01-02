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
 *   ・決まった形で読めなくても、法律の名前のすぐあとが改正や審議のことばなら（「国籍法の審議、いまどこ？」：billMentioned）、上と同じ。
 *     法律の名前が前置きの文（「国籍法の改正のニュースを見て思ったのですが、児童手当は…」）は、聞いているほうを、ほかの規則が読む（lawAside）
 *   ・「自動車の法案はどうなった？」：名前か、ふだんの呼び方にそのことばのある法案が2件以上あれば、どれも、いまの段階といっしょに（ansOutcome。1件か、
 *     ほかは止まった案なら、chat/watch.ts が答える）
 *   ・「自動車の法案で何が変わる？」のように中身を聞いていれば、2件以上でも、1件ずつ、人が書いた「何が変わる」を添える（toldRow）
 *   ・正式な名前には無い、ふだんのことば（「献金の法案は？」「空き家の法案で何が変わる？」）は、ほかの規則で答えられないか、新しい動きを並べるだけになるときに、
 *     人が書いた題と呼び方からさがす（billLate）
 *   ・「先月成立した法律は？」「今年公布された法律は何件？」：時期を言っていれば（chat/past.ts）、その間に成立・公布した法律の数と日
 *   ・「審議中の法案はどうなる？」「来年成立する法律は？」：この先の見通しは載せていないことと、審議中の法案
 * 時期を言わない「成立した法律は？」は、ここでは答えない（せまく読む：only.ts）。
 *
 * もとは、国会の議案の案件（matters.json の origin が bill）。数と短い名前は、ホームの「法案のゆくえ」と同じ読み方（lib/flow2/bills.ts の billLines）、
 * 段階のことばは、画面のどこでも同じ matterStageWord。記録のことだけを言い、この先のことは言わない
 */
import { billNo } from '../../../shared/billNo.ts';
import { hasPassed, sessionOf } from '../../../shared/session.ts';
import { changeSay, everydayName, startSay, startsIn } from '../lib/changes.ts';
import { eventDateLabel, dayText, jstDayOf } from '../lib/dates.ts';
import { billLines, billShort, type BillLine } from '../lib/flow2/bills.ts';
import { staleBillText } from '../lib/stale.ts';
import { endWord, matterStageWord, matterStop } from '../lib/updates.ts';
import { fileUnsure } from '../data/fileState.ts';
import type { Matter, UpdateItem } from '../types.ts';
import { retryAct, searchLabel } from './actions.ts';
import { yearDigits, yearName, yearsSaid, type YearSaid } from './asks.ts';
import type { SiteHits } from './local.ts';
import { only, plain, shortFor } from './only.ts';
import { notYet, PAST, pastSpan, type Past } from './past.ts';
import type { ChatContext, ChatReply, ReplyAction, ThinBill } from './types.ts';
import { atHand, ctxMatter, isProgramName, saysWatch, thinBill, topicTitle, watchAnswer } from './watch.ts';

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
const AHEAD = '(?:(?:この先|今後|これから)?の?(?:どう(?:な(?:りそう|って(?:い)?く|る)|なの)|見通し|ゆくえ|行方)|いつ(?:ごろ|頃)?(?:成立|可決|決ま|通)(?:する|される|りそう|しそう|る|します|されます|ります))';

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
  // 「法案はいつ成立する？」の「成立」は、これからのこと（成立した法律を並べない）
  const past = q.replace(new RegExp(AHEAD, 'g'), '');
  const want = new RegExp(STOPPED).test(q) ? 'stopped' : now || !/法/.test(q) ? 'now' : new RegExp(PASSED).test(past) ? 'passed' : 'all';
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
const LAW_NAME = /(?:(?<=医療)|(?<![方手技療作製司立違合適]))(?<=[\p{Script=Han}\p{Script=Katakana}ー])法$/u;
/** その名前だけで、べつの法律か、分野の名前になるもの（「医療法」「労働法」）。もっと長い名前の法律（「医療的ケア児…」「労働者災害補償保険法」）を略した名前とは、みない */
const FIELD_LAW = /^(?:会社|医療|労働|健康|環境|教育|保険|予防|福祉|介護|経済|行政|農業|食品|電気|通信|交通|建築|土地|住宅|学校|家族|企業|金融|社会|個人|地方|国民)法$/;
/** どの法律のことでもない「…法」（「現行法」「関係法案」「重要法案」「特別措置法」） */
export const anyLaw = (law: string): boolean => only(law.slice(0, -1), FORM, KEY, '現行|新|旧|改正|同|本|当|関連|基本|一般|時限|共通');
/** 名前の前の、いつのことか（「今年の国籍法の改正」「2022年の国籍法改正」「前回の国籍法の改正」）。名前には入れない（前の改正のことなら、答えの前にそう言う：askedAgo） */
const TIME = new RegExp(
  '^(?:(?:(?:今|来|再来|去|昨|一昨|本)年度?|ことし|おととし|(?:19|20)\\d\\d年度?|(?:明治|大正|昭和|平成|令和)(?:\\d{1,2}|元)年度?)(?:\\d{1,2}月)?|\\d{1,2}月|(?:今|来|先|先々)[月週]|今度|こんど|今回|前回|次回?|以?前|この(?:前|間|あいだ))の'
);
/** 話題の前の、段階や院のことば（「参議院で審議中の選挙の法案は？」） */
const LEAD = new RegExp(`^(?:${[WHERE, HOUSE, ...PROGRESS].join('|')}|[にでの])+`);

/**
 * 法律の名前と、変わるかを聞くことば（「道路交通法は変わる？」「道交法改正で自転車はどうなる？」）。「…の改正は？」と同じ質問。
 * 税の法律（「消費税法は変わった？」）は、税の答え（chat/taxes.ts）。「地方交付税法」は、税の法律ではない
 */
const CHANGED =
  /^([^はがをにで]{1,20}(?:(?<![方手技療作製司立違合適税])|(?<=交付税|医療))法)(?:(?:は|が|って|も)(?:いつ|何が|なにが|どこが|どう|もう|本当に)*変わ(?:る|った|ります|りました)|の?改正(?:で|によって)[^、。]{1,16}(?:は|が)?(?:どう(?:なる|変わる)|変わる))(?:って)?(?:本当|ほんとう?)?(?:なの|ですか|んですか|の|か)*$/;

/** 話題や名前を言った法案・法律の質問（「国籍法の改正は？」「選挙の法案は？」）の、そのことば。段階だけの質問・ウォッチの頼み・ほかのことなら null */
export function billTopic(typed: string): string | null {
  const q = plain(typed).replace(/[「」]/g, '').replace(TIME, '').replace(CHANGED, '$1の改正は');
  const m = NAMED.exec(q);
  return m && !/どうなった|その後/.test(q) && only(m[4]!, ...PROGRESS) ? topicOf(m) : null;
}

/** その後のことを聞くことば（「自動車の法案はどうなった？」） */
const OUTCOME = 'どうなった|その後';
/** 「選挙の法案はどうなった？」の「選挙」。法律の名前（「国籍法の改正はどうなった？」）なら null：chat/watch.ts が、近い案件を選んで答える */
export function outcomeTopic(typed: string): string | null {
  const m = NAMED.exec(plain(typed).replace(/[「」]/g, '').replace(TIME, ''));
  const topic = m && new RegExp(OUTCOME).test(m[4]!) && only(m[4]!, OUTCOME, ...PROGRESS) ? topicOf(m) : null;
  return topic && !LAW_NAME.test(topic) ? topic : null;
}

/**
 * 法案とは言わずに、主題だけを言って、いまのことを聞く質問（「政治資金はどうなった？」「政治とカネの問題は、これからどうなる？」）の「政治資金」。
 * 法律の名前（「政治資金規正法はどうなった？」）なら null：chat/watch.ts が、近い案件を選んで答える
 */
const SUBJECT_NOW =
  /^([\p{Script=Han}\p{Script=Katakana}ー]{3,12}?)(?:の(?:問題|件|話|法律|決まり|ルール))?(?:は|って|について)(?:その後|(?:これから|今後|いま|今)(?:は|も)?)*(?:どうな(?:った|って(?:い)?る|る|りました|りますか?)|変わ(?:る|った|りました|りますか?))(?:の|ん)?(?:です)?か?$/u;
const subjectNow = (typed: string): string | null => {
  const topic = SUBJECT_NOW.exec(plain(typed))?.[1];
  return topic && !LAW_NAME.test(topic) ? topic : null;
};

/** 議員という人のこと（「国会議員の給与の法律は？」）。「参議院議員の国籍法の改正案」の「参議院議員の」は、出し手 */
const OF_MEMBERS = 'の(?:選挙|定数|人?数|給(?:[与料]|付金?)|負担|手当|報酬|歳費|ボーナス|賞与|年金|任期|秘書|不正|汚職|裏金|待遇|身分|資産|経費|仕事|活動|情報|特権|処分)';
/** だれが出したか（「参議院議員が出した」「野党の衆議院議員が提出した」「内閣提出の」「議員立法の」）。「内閣府設置法」「議員歳費法」の「内閣」「議員」は、ちがう */
const SPONSOR = new RegExp(
  `^(?:(?:[与野]党|[\\p{L}ー]{2,8}党)の)?(?:(?:衆議院|参議院|衆院|参院|国会)の?議員(?!${OF_MEMBERS})|議員立法|議員(?!${OF_MEMBERS})|内閣|政府|[与野]党|[\\p{L}ー]{2,8}党)(?![がはもの](?:反対|賛成|批判|否定))` +
    '(?:[がので](?:国会に)?(?:提出(?:した|する|して(?:い)?[るた]|の)?|出した|出す|出して(?:い)?[るた])?|(?:国会に)?提出(?:した|する|の)?)',
  'u'
);
const sponsorOf = (typed: string): string => SPONSOR.exec(plain(typed).replace(/[「」]/g, ''))?.[0] ?? '';
/** 言われた出し手の、議案の番号のはじめ（「参議院議員が出した」なら gian:san-。「野党」なら、どちらの院の議員でも）。言っていなければ null。「与党」と、党の名前だけのときは、内閣と議員のどちらもあるので null */
const idsBy = (who: string): RegExp | null =>
  /衆議?院/.test(who) ? /^gian:shu-/ : /参議?院/.test(who) ? /^gian:san-/ : /内閣|政府/.test(who) ? /^gian:kaku-/ : /野党|議員/.test(who) ? /^gian:(?:shu|san)-/ : null;
export const saidSponsor = (typed: string): RegExp | null => idsBy(sponsorOf(typed));
/** 出した党を言っていれば、はじめに言う1行 */
const noParty = (who: string): string[] => (/党/.test(who) ? ['どの党が出した法案かは、記録にありません。'] : []);
const partyLine = (typed: string): string[] => noParty(sponsorOf(typed));
/** 出し手の前に言ってよい、段階のことば（「審議中の議員立法は？」「参議院で審議中の議員立法は？」）。院の名前は「参議院で」のときだけ（「参議院議員が出した」の「参議院」は、出し手） */
const STEP_LEAD = new RegExp(`^(?:${[`${HOUSE}(?=で)`, WHERE, KEPT, STOPPED, NOW, PASSED, STATE].join('|')}|[でにの])+`);
/**
 * 出した人のほかには、段階だけを言った、法案の並びの質問（「議員立法は？」「審議中の議員立法は？」「野党が出した法案は？」「政府が出した法律は？」）：
 * 出した人のことば（who）と、それを除いた質問（rest：「審議中の法案は？」）。話題も言っていれば（「議員が出した水俣病の法案は？」）null
 */
function sponsorOnly(typed: string): { who: string; rest: string } | null {
  const q = plain(typed).replace(/[「」]/g, '');
  // 「議員立法」は、「の法案」を付けなくても、法案のこと
  const by = (text: string): string | undefined => (/^議員立法(?!の?法)/.exec(text) ?? SPONSOR.exec(text))?.[0];
  const lead = by(q) ? '' : (STEP_LEAD.exec(q)?.[0] ?? '');
  const who = by(q.slice(lead.length));
  if (!who) return null;
  const left = q.slice(lead.length + who.length).replace(/^(?:提出し|出し|し)て/, '');
  // 「議員が出した法律」は、成立したもの。「内閣が出した法案で、否決されたものは？」は「否決された法案は？」
  const rest = `${lead}${/立法/.test(who) && !/^の?法/.test(left) ? '法案' : ''}${left.replace(/^(?:もの|案(?!件))/, '法案').replace(/^法律(?!案)/, '成立した法案')}`.replace(/^の?法案(?:で|の(?:うち|中|なか)で?)(.+?)(?:もの|やつ|の)(?=[はって]|$)/, '$1法案');
  return billAsk(rest) ? { who, rest } : null;
}
/** 言われた出し手の言い方。記録で分かるのは、内閣か、どちらの院の議員かまで（「野党が出した」なら、「議員が出した」） */
const saidAs = (by: RegExp): string => (by.test('gian:kaku-') ? '内閣' : !by.test('gian:shu-') ? '参議院議員' : by.test('gian:san-') ? '議員' : '衆議院議員');
/** 言われた出し手の法案が、名前の合うものの中に無いとき（その人たちが出した、ほかの法案は、記録にあるかもしれない） */
const otherSponsor = (topic: string, by: RegExp): string => `${saidAs(by)}が出した法案で、名前に「${topic}」が入ったものは、記録にありません。`;
/** 議案の番号から、だれが出したか */
export const sponsorName = (id: string): string => (/^gian:kaku-/.test(id) ? '内閣' : /^gian:shu-/.test(id) ? '衆議院議員' : '参議院議員');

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
  const m = NAMED.exec(plain(typed).replace(/[「」]/g, '').replace(TIME, ''));
  const topic = m && new RegExp(CONTENT).test(m[4]!) && only(m[4]!, CONTENT, ...PROGRESS) ? topicOf(m) : null;
  // 「税率の改正で何が変わる？」は、税の答え
  return topic === '税率' ? null : topic;
}

/** 法律の名前だけの質問（「国籍法は？」「公職選挙法について教えて」）や、名前と進み具合だけの質問（「国籍法は成立した？」）の、その名前。ほかのことばがあれば null */
export function lawOnly(typed: string): string | null {
  const q = plain(typed).replace(/(?:って|は|について|のこと)*(?:を?(?:教えて|知りたい)(?:ください|です)?)?$/, '');
  const step = /^([^のをがはで]+法)(?:は|が|って)(.+)$/.exec(q);
  const name = step && only(step[2]!, ...PROGRESS) ? step[1]! : q;
  return LAW_NAME.test(name) && !/[のをがはで]/.test(name) && (!anyLaw(name) || name === '特別措置法') ? name : null;
}

/* ---------- 答え ---------- */

/** 並べる件数。これより多ければ、新しく動いたものからここまでと、残りの数 */
const ROWS = 8;

interface Bill {
  m: Matter;
  l: BillLine;
}

/** 国会の議案を、新しく動いたものから（わきに置くもの：ChatContext の aside は、除く） */
function billsOf(ctx: ChatContext): Bill[] {
  const byId = new Map(ctx.model.matters.filter(m => !ctx.aside?.has(m.id)).map(m => [m.id, m]));
  return billLines([...byId.values()], ctx.today)
    .map(l => ({ m: byId.get(l.id)!, l }))
    .sort((a, b) => (a.l.movedAt < b.l.movedAt ? 1 : a.l.movedAt > b.l.movedAt ? -1 : 0));
}
/** 題をくらべる形：年の数は、質問と同じく、数字の書き方に（「令和八年度」→「令和8年度」：asks.ts の yearDigits） */
const titleKey = (title: string): string => plain(yearDigits(title));
/** 名前にそのことばがある法案。法律の名前なら、その法律のものだけ（「水道法」に「下水道法」を入れない）。1件も無ければ、その名前で終わる、もっと長い名前の法律のもの（「選挙法」に「公職選挙法」） */
function holding(all: readonly Bill[], word: string): Bill[] {
  // 「特別措置法」のように、どの法律にも付くことばなら、名前のどこにあっても。短いことばは、話題として（「環境」に「受けられる環境の整備」は、ちがう：topicTitle）
  if (!LAW_NAME.test(word) || anyLaw(word)) return all.filter(b => titleKey(word.length > 4 ? b.l.title : topicTitle(b.l.title)).includes(titleKey(word)));
  const own = all.filter(b => lawIn(b.l.title, word));
  // 「会社法」は、「…株式会社法」ではない
  return own.length || word === '会社法' ? own : all.filter(b => lawIn(b.l.title, word, true));
}
/** ようすのことば（「古い」「新しい」「厳しい」） */
const LOOKS = /^(?:.{0,3}しい|[古高安良悪強弱長短早遅広狭深浅重軽厚薄近遠多怖若]い|少ない|大きい|小さい|危ない|よい|いい|すごい|ひどい)$/;
/** 法案のことを人が書いた動き（「何が変わるか」のあるもの）。無ければ undefined */
const writtenOf = ({ m }: Bill, { model }: ChatContext): UpdateItem | undefined => [m.id, ...m.updateIds].map(id => model.upById.get(id)).find(u => u?.changes?.length);
/**
 * 正式な名前にはそのことばが無くて、人が書いた題か、変わることの名前・呼び方（「企業献金」「空き家税」）にある法案（「献金の法案は？」）。
 * 法律の名前なら、正式な名前だけで決める。「古い法律は？」の「古い」のような、ようすのことばは、話題ではない（「古い車の、自動車税の上乗せ」のことではない）
 */
function calledSo(all: readonly Bill[], word: string, ctx: ChatContext): Bill[] {
  if (LAW_NAME.test(word) || LOOKS.test(word)) return [];
  const own = holding(all, word);
  return all.filter(b => {
    const u = writtenOf(b, ctx);
    return !!u && !own.includes(b) && [u.title, ...u.changes!.flatMap(c => [c.name, ...(c.aka ?? [])])].some(t => plain(t).includes(plain(word)));
  });
}
/** 改正する法律の、題のとおりの名前（「特別児童扶養手当等の支給に関する法律の改正の内容は？」）か、題そのままで始まる質問なら、その名前。more は、改正と進み具合のほかに、続けて言ってよいことば */
function wholeName(q: string, all: readonly Bill[], ...more: string[]): string | null {
  const names = all.flatMap(({ l }) => [titleKey(l.title), /^(.+?)の一部を改正する/.exec(titleKey(l.title))?.[1] ?? '']).filter(x => x.length > 3 && q.startsWith(x));
  return names.find(x => only(q.slice(x.length), '(?:の一部)?の?を?改正(?:法?案)?', ...PROGRESS, ...more)) ?? null;
}
/** 審議中：成立・公布に着いていなくて、審議が止まってもいない */
const isOpen = (b: Bill): boolean => !b.l.stop && b.l.gate < 2;

/** 法案の短い名前（ホームの「法案のゆくえ」と同じ）。短くならないものは、もとの題（まだ成立していないものを「…法律」と呼ばない） */
const nameOf = (l: BillLine): string => (/法律$/.test(l.name) ? l.title : l.name);
/** ふだんの呼び方に添える、いまある法律の名前（「児童扶養手当法の改正」）。長い名前は、開いた中（「法律の名前」）で */
const LAW_BESIDE = /^.{2,16}法の改正$/;
/**
 * 一覧の行の名前：ふだんの呼び方（人が書いたもの）に、短い法律の名前を添える（「ひとり親の手当（児童扶養手当法の改正）」）。呼び方が無ければ、正式な名前。
 * word は、名前にそのことばのある法案を並べるときの、そのことば：呼び方に入っていなければ、長くても正式な名前を添える（なぜ並んでいるかが分かるように）。
 * 記録に同じ名前の法案がほかにもあれば、出した院と日も（「公職選挙法の改正（参議院に12月10日（木）に提出）」）。前の国会から引き継いで、出した日の記録が
 * 無いものは、議案の番号を（「公職選挙法の改正（第221回国会・衆議院35号）」）
 */
function rowName(b: Bill, ctx: ChatContext, word = ''): string {
  const { upById, matters } = ctx.model;
  const law = nameOf(b.l);
  const own = everydayName(b.m, upById);
  const at = b.m.events.find(e => e.text === '提出')?.date;
  const twin = matters.some(m => m.id !== b.m.id && m.origin === 'bill' && (own ? everydayName(m, upById) === own : billShort(m.title) === b.l.name));
  const beside = [
    ...(own && (LAW_BESIDE.test(law) || (word && !plain(own).includes(word))) ? [law] : []),
    ...(twin ? [at ? `${b.l.house ?? '国会'}に${eventDateLabel(at, ctx.today)}に提出` : billNo(b.m.id)] : [])
  ];
  return `${own || law}${beside.length ? `（${beside.join('。')}）` : ''}`;
}

/** 「衆議院で審議中」「参議院で審議中。衆議院では12月1日（火）に可決」 */
function openRow(b: Bill, ctx: ChatContext, topic?: string): string {
  const word = matterStageWord(b.m, ctx.model.upById) ?? '審議中';
  return `・${rowName(b, ctx, topic)}：${word}${b.l.gate === 1 && b.l.first ? `。${b.l.first}では${b.l.brief}に可決` : ''}`;
}

/** 「12月14日（月）に参議院で否決」「話し合いが終わらず、成立せず」（記録のことば「未了」「議決不要」は、ふだんのことばで：lib/updates.ts の endWord） */
function stopRow(b: Bill, ctx: ChatContext, topic?: string): string {
  const s = matterStop(b.m);
  const e = s?.idx != null ? b.m.events[s.idx] : undefined;
  const word = endWord(b.m) || b.l.stop!;
  return `・${rowName(b, ctx, topic)}：${/終わらず$/.test(word) ? `${word}、成立せず` : `${e ? `${eventDateLabel(e.date, ctx.today)}に` : ''}${word}`}`;
}

/**
 * 略した名前（「警職法」「個人情報保護法」）にあたる、題の中の法律の名前：同じ字で始まり、字が同じ順にあるもの。1つに決まるときだけ。
 * 制度の名前の法律（「児童手当法」）は、略した名前ではない（「児童扶養手当法」とみない）。amended なら、いまある法律を改正する法案の題だけから
 * （税の法律は、いつもそう：「消費税法」は、「消費税の税率を…引き下げる等のために講ずべき措置に関する法律案」のことではない）
 */
function fullName(short: string, bills: readonly Bill[], { model }: ChatContext, amended: boolean): string | null {
  if (short.length < 3 || FIELD_LAW.test(short) || model.programs.some(p => plain(p.name) === short.replace(/法$/, ''))) return null;
  const changed = amended || /税法$/.test(short);
  const names = new Set(
    bills
      .map(b => plain(b.l.title).split('の一部を改正する'))
      .filter(([name = '', change]) => (!changed || change) && shortFor(short, name))
      .map(([name = '']) => name)
  );
  return names.size === 1 ? [...names][0]! : null;
}

/** 名前から「の」「等」「の支給に関する」などを除く（「個人情報の保護に関する法律」→「個人情報保護法」、「特別児童扶養手当等の支給に関する法律」→「特別児童扶養手当法」） */
const cutName = (name: string): string => name.replace(/に関する法律$/, '法').replace(/の|等|支給|推進|実施|確保/g, '');
/** ふつうの縮め方をしただけの名前か：近い名前ではなく、その法律 */
const isShort = (short: string, name: string): boolean => cutName(short) === cutName(name);

/** 題の中に、その名前の法律が出ているか。「水道法」は「下水道法」ではなく、「国立大学法」は「国立大学法人」ではない。tail なら、その名前で終わる、もっと長い名前の法律（前に2字以上：「選挙法」と「公職選挙法」） */
function lawIn(title: string, law: string, tail = false): boolean {
  const t = plain(title);
  const before = tail ? /[\p{Script=Han}\p{Script=Katakana}ー]{2}$/u : /(?:^|[^\p{Script=Han}\p{Script=Katakana}ー]|改正|新|旧)$/u;
  for (let i = t.indexOf(law); i >= 0; i = t.indexOf(law, i + 1)) {
    if (before.test(t.slice(0, i)) && !/^[律令人典規制務廷学的定]/.test(t.slice(i + law.length))) return true;
  }
  return false;
}

/** その名前の法律の法案か。ふつうの縮め方をした名前（「特別児童扶養手当法」と「特別児童扶養手当等の支給に関する法律」）でも */
const named = (title: string, law: string): boolean => lawIn(title, law) || isShort(law, plain(title).split('の一部を改正する')[0]!);

/** 法律の名前のすぐあとの、改正や国会のこと（「国籍法の改正案」「国籍法の審議」「公職選挙法改正」）。「施行令」「施行規則」と、「審議会」「審査請求」「変更届」は、ほかのこと */
const ON_BILL = '(?:の?(?:一部を?)?の?(?:改正|見直し?|変更(?!の?(?:届|手続|申請))|審議(?!会)|審査(?!会|請求)|成立|可決|否決|採決|公布|施行(?!令|規則|細則)|廃案|行方(?!不明)|ゆくえ)(?:法?案|法)?|の?法?(?:律)?案(?![内件]))';
/** 「国籍法が改正されたら」「商法が変わると」 */
const IF_CHANGED = 'が(?:改正|見直|成立|可決|施行|変わ|変え)[^、。?!]{0,5}?(?:たら|ると|れば|た場合|たとき|た時)';
/** 文のどこかに出ている、法律の名前（「国籍法の審議、いまどこ？」の「国籍法」）。「申請方法」「司法」「憲法」と「公職選挙法違反」は、ちがう */
const LAW_SAID = new RegExp(`(?<![\\p{Script=Han}\\p{Script=Katakana}ー])([\\p{Script=Han}\\p{Script=Katakana}ー]{1,20}?(?:(?<=医療)|(?<![方手技療作製司立違合適憲]))法)(?=${ON_BILL}|以外|[^\\p{Script=Han}\\p{Script=Katakana}ー]|$)`, 'gu');
/** ほかのことも並べて聞いている（「児童手当の金額と、国籍法の改正と、電気代の補助は？」「消費税はいつ1%になる？あと公職選挙法の改正は？」）：名前の前と、改正のことばのあと */
const LISTED_BEFORE = /(?:(?<!もっ|きっ|ちょっ|ずっ|やっ)と|や|とか|も|あと|それから|ついでに|[?!。])[、\s]*$/;
const LISTED_AFTER = /^[^、。?!]{0,20}(?:と|や|とか)、|^(?:と|や|とか)(?!は|いう|言う|って|聞|思)|[?!。][^?!。]*(?:あと|それと|それから|ついでに|(?<![\p{Script=Han}\p{Script=Katakana}ー])[\p{Script=Han}\p{Script=Katakana}ー]{3,}(?:は(?!対象|関係)|って|の))/u;
/** 法律のことを言う形（「国籍法って」「国籍法は」「国籍法のこと」）。「商法で決まっている帳簿」「児童扶養手当法にもとづく手当」は、その法律が変わる話ではない */
const NAMED_ALONE = /^(?:って(?:いう(?:の|法律))?|とは|は|が|を|も|の(?:こと|件|話)|について|[、\s?!。]|$)/;
const DIET = /改正|法案|法律案|審議|可決|否決|採決|廃案|公布|国会(?!議員)/;
const CHANGES = /^(?:って(?:いう(?:の|法律))?|は|が|を|も|について)?(?:は|が)?(?:いつ(?:ごろ|頃|から)?|何が|なにが|どこが|どう|もう|本当に|ほんとに|実際|これから|今度|こんど|今年|来年|近いうちに|全部|また|結局|[、\s])*(?:変わ|変え|見直|成立|施行)/;
/** 外国の法律（「ドイツの国籍法改正」） */
const ABROAD = /(?:外国|海外|他国|米国|アメリカ|英国|イギリス|ドイツ|フランス|イタリア|スペイン|オランダ|スイス|スウェーデン|デンマーク|カナダ|ブラジル|オーストラリア|ロシア|インド|韓国|中国|台湾|フィリピン|ベトナム|EU|欧州)(?:の|では)$/;
/** 名前の前が、文の切れ目か、名前にはつかない形（「ひとり親です。」「テレビで見た」「あの」）。「いじめ防止対策推進法」「子どもの貧困対策法」の「いじめ」「子どもの」は、名前のうち */
const NOT_NAME = /(?:[。、!?\s]|です|ます|[でま]した|ません|けど|けれど|ので|から|のに|[しなたて]い|た|る|く|ば|(?:例|話題|問題|注目|うわさ|噂|[あそこ])の|(?<=[\p{Script=Han}\p{Script=Katakana}])[でにがはをとや])$/u;
/**
 * 読み取った名前 name の前に、ほかの文やことばが付いているとき（「ひとり親です。児童扶養手当法の改正で何が変わる？」「議員定数を減らす公職選挙法の改正案は？」）の、法律の名前だけ。
 * 記録に無い法律なら、前が文の切れ目などのときだけ除く（「名前に『大家です民法』が入った…」と言わないように）
 */
function lawAlone(typed: string, name: string, all: readonly Bill[]): string {
  if (!/法$/.test(name) || holding(all, name).length) return name;
  const text = typed.normalize('NFKC');
  const at = [...text.matchAll(LAW_SAID)].filter(m => name !== m[1] && name.endsWith(m[1]!)).at(-1);
  if (!at || anyLaw(at[1]!) || ABROAD.test(text.slice(0, at.index)) || (at[1] === '商法' && SELLS.test(text.slice(0, at.index)))) return name;
  if (all.some(b => named(b.l.title, at[1]!))) return at[1]!;
  // 「育児・介護休業法」は、「・」の前から
  const start = at.index - /[\p{Script=Han}\p{Script=Katakana}ー・]*$/u.exec(text.slice(0, at.index))![0].length;
  return NOT_NAME.test(text.slice(0, start)) ? text.slice(start, at.index + at[1]!.length) : name;
}
/** 「商法」の前の、売り方のことば（「送り付け商法」「だまし商法」「悪質な商法」） */
const SELLS = /(?:(?:だま|騙|ごまか|まやか|おど|脅|貸)[しす]|[付つ]け|(?:あお|煽|かた)[りる]|合わせ|逃げ|囲い込み|(?:悪質|悪徳|強引|巧妙)な|(?:悪|ひど|あくど|ずる|怪し|あやし)い)$/;
/** 「悪質な商法」「お年寄りをだます商法」の「商法」は、売り方のこと（「今年の商法の改正」は、法律） */
const wayOfSelling = (law: string, before: string, after: string): boolean => law === '商法' && (SELLS.test(before) || (/[なのいたるうくすつぬむぐぶ]$/.test(before) && !/^の?(?:一部を?)?の?改正/.test(after)));
/** その法律ができたときのこと、前の改正のこと（「商法の成立は明治何年？」「前回の国籍法の改正は？」） */
const LONG_AGO = /(?<!この)(?:前回|前)の(?:[^、。?!]{2,16}法の?)?(?:改正|見直し)|(?:明治|大正|昭和|平成)(?:\d|元|何|の)|何回|(?:以?前|最後)に(?:改正され|変わっ)た|法が(?:でき|作られ|つくられ|制定され)たのは|法の(?:成立|制定|公布|施行)の年|(?:(?:成立|制定|公布)(?:(?:した)?の?は|した年|日は)?|法の施行日?は)[^、。?!]{0,3}(?:何年|年は)/;
/** もう変わったあとのこと（「18歳から投票できるようになったのはいつ？」「改正のお知らせが届いた」） */
const DONE =
  /(?:(?:ように|ことに|に)なった|できた|始まった|解禁された)のは|もう始まっ|(?:いくら|何円)に(?:なった|変わった)|改正前の(?:金額|額)|改正(?:で|によって|により)[^。?!]*?(?:始ま|変わ|なくな|増え|減|上が|下が)っ?た(?!ら)|(?:お知らせ|通知|案内)[^、。?!]{0,10}(?:届い|来|もらっ)[たて](?!ら)/;
/** 手続きや違反、その法律ができたときのこと */
const NOT_BILL = /違反|届け?出|申請|手続|書類|窓口|(?:成立|制定|公布|施行)(?:した|された)(?:法律|のは)|[こそあ]の(?:法律|法?案|改正)/;
/** 出した人と、わけ（「国籍法改正案を出したのは誰？」「国籍法の改正はなぜ？」）：法案の説明（「参議院議員提出の法案です」）と、中身のこと */
const WHO_WHY = /提出者|(?:誰|だれ)(?:が|の|なの|[?]|$)|なぜ|なんで|どうして/;
/** 変わったあとのことを聞くことば（「国籍法が変わったら、二重国籍はどうなる？」「警職法の改正でクマは撃てる？」）：法案の中身のこと */
const AFTER = /(?:変わ(?:った|る)|(?:改正|成立|施行|可決)(?:(?:さ?れ|し)(?:た|る)|する)?)(?:ら|と|なら|で(?!す))(?!.*(?:教え|知らせ|メール|連絡|通知))/;
/** 前の改正や、その法律ができたときのことを聞いているか。bills は、名前の合う、いまの法案と法律 */
function oldLaw(text: string, bills: readonly Bill[], today: string): boolean {
  if (LONG_AGO.test(text) || (DONE.test(text) && bills.every(isOpen))) return true;
  const first = Number(bills.flatMap(b => b.m.events.map(e => e.date.slice(0, 4))).sort()[0]);
  const ago = { 去年: 1, 昨年: 1, 一昨年: 2, おととし: 2 };
  return [...text.matchAll(/((?:19|20)\d\d)年|令和(\d{1,2})年|(去年|一昨年|昨年|おととし)/g)].some(
    ([, year, reiwa, word]) => (year ? Number(year) : reiwa ? 2018 + Number(reiwa) : Number(today.slice(0, 4)) - ago[word as keyof typeof ago]) < first
  );
}
/** 前の改正や、その法律ができたときのことを聞かれて、いまの法案のことを答えるときの、はじめの1行 */
export const AGO = 'その法律ができたときや、前の改正のことは、載せていません。載せているのは、次のことです。';
/** 法案の答え（billAnswer・billMentioned）の前に、AGO を置くか */
export function askedAgo(typed: string, ctx: ChatContext): boolean {
  const text = typed.normalize('NFKC');
  const bills = billsOf(ctx).filter(b => [...text.matchAll(LAW_SAID)].some(m => named(b.l.title, m[1]!)));
  return bills.length > 0 && oldLaw(text, bills, ctx.today);
}

/** 法律のことは置いておいて、と言う形（「国籍法の改正より、」「国籍法はもういいから、」「国籍法の改正とは別の話だけど、」）。「国籍法の改正はいいこと？」「国籍法の改正より公職選挙法の改正のほうが…」は、ちがう */
const PUT_ASIDE =
  /^[^、。?!]{0,12}?(?:とは(?:別|関係|違)|(?:では|じゃ)な[くい]|[はも](?:もう)?(?:どうでも)?いい(?!こと|と|です[ねよか])|[はも](?:もう)?(?:結構|十分|不要|[要い]らない)|より[もは]?(?![先早前]|[^、。?!]{0,14}(?:改正|法案))|で(?:忙し|大変)|以外|の(?:ほか|他|ついで)に|ばかり|は(?:(?:置|お)い(?:といて|ておいて|て)|さておき|ともかく|別として))[^、。?!]*[、。?!]+/;
/** 「国籍法の改正以外の、」「国籍法以外で」：ほかの法案の並びを聞いている */
const EXCEPT = /^(?:の?(?:改正|見直し)(?:法?案)?|の?法案)?(?:以外|の(?:ほか|他))(?:の|に|で)(?:も|は)?、?/;
/** 法案や法律の並び（「いま審議中の法案は？」「最近の法案の動きは？」「ほかの法案は？」） */
const OTHER_BILLS = /(?:ほか|他|次|全部|ぜんぶ|一覧|最近|新しい|審議中|国会|成立した|可決された|否決された|決まった)[^、。?!]*(?<![こそあ]の)(?:法律?案|法律)/;
/** 「国籍法はもう分かった。」：続きが、お金や制度のことか、ほかの法案のことなら */
const GOT_IT = /^[^、。?!]{0,12}?[はも](?:もう)?(?:分か|わか|知って|見た|聞いた)[^、。?!]*[、。?!]+/;
/** 法律のことを言い終えるところ（「…のニュースを見ました。」「…が話題ですが、」「…を待たずに、」）。「…が改正されたら、」は、その法律が変わる話の続き */
const SAID_SO = /^[^。?!]*?(?:[。!]+|(?:です|ます|ました|でした|[だたいるうのん])(?:が|けれども?|けど|ので|のに|から)、|(?:(?<!(?:改正|成立|可決|施行|公布|見直し|変更)(?:され|し)?|[決変][まわ]っ|通っ)たら|(?<!改正|見直し|変更|案)[てで]も?|ずに|し)、)/;
/** お金や制度のこと */
const MONEY = /手当|給付|補助|助成|支援金|一時金|お金|年金|税|保険|給[料与]|補償|奨学金|予算|インボイス|\p{Script=Han}費[はがをの]|この(?:制度|事業|予算)|ここの/u;
/** 制度の名前の法律（「児童扶養手当法」）のあとなら、その制度のこと */
const PRACTICE = /もら[えっ]|受け取|いくら(?!に)|金額|支給|申請|書類|支払|対象|手当|条件/;
/** その法律が変わる話の続き */
const STILL = /改正|法案|法律|成立|施行|公布|可決|採決|審議|変わ|変え|増え|減[るり]|上が|下が|なくな|いくらに|いつから|決ま|[こそあ]の法|国会(?!議員)/;
/**
 * 法律の名前は前置きで、ほかのことを聞いている文か（「国籍法の改正のニュースを見て思ったのですが、児童手当はいくらですか？」「国籍法の改正より、物価高の給付金が知りたい」）。
 * rest は、聞いているほう。制度の名前の法律のことを言ったあとの、その制度のこと（「児童扶養手当法の改正の話を聞きました。子どもが19歳でも、もらえますか？」）なら null（文のまま、ほかの規則が読む）。
 * 前置きでなければ null
 */
export function lawAside(typed: string, ctx: ChatContext): { rest: string | null } | null {
  const text = typed.normalize('NFKC');
  if (text.includes('「')) return null;
  const all = billsOf(ctx);
  for (const m of text.matchAll(LAW_SAID)) {
    const law = m[1]!;
    if (anyLaw(law) || !all.some(b => named(b.l.title, law))) continue;
    const after = text.slice(m.index + m[0].length);
    const others = after.replace(EXCEPT, '');
    if (others !== after && OTHER_BILLS.test(others)) return { rest: others };
    const program = ctx.model.programs.some(p => plain(p.name) === law.slice(0, -1));
    const put = PUT_ASIDE.exec(after);
    const got = put ? null : GOT_IT.exec(after);
    const on = put || got ? null : new RegExp(`^(?:${IF_CHANGED}、?)?`).exec(after)![0].length;
    const said = on === null ? (put ?? got) : SAID_SO.exec(after.slice(on));
    const rest = said && after.slice((on ?? 0) + said[0].length).trim();
    if (!rest || rest.length < 4) continue;
    const own = MONEY.test(rest) || (program && PRACTICE.test(rest));
    // 「国籍法の改正は要らないと思う。いつ成立する？」「国籍法の改正は結構大きな話だけど、誰が出したの？」は、まだ、その法案のこと
    const elsewhere = own || OTHER_BILLS.test(rest) || [...rest.matchAll(LAW_SAID)].some(r => r[1] !== law && !anyLaw(r[1]!));
    if ((put && (elsewhere || !(STILL.test(rest) || WHO_WHY.test(rest)))) || (own && !STILL.test(rest)) || (got && OTHER_BILLS.test(rest))) return { rest: program ? null : rest };
  }
  return null;
}

/** その法案と比べた、ほかの法案や法律のこと（「国籍法の改正の前に成立した法律は？」「国籍法改正と同じ日に出た法案は？」「国籍法の改正より大事な法案は？」） */
const COMPARED = /^(?:以外|の(?:ほか|他|(?:すぐ)?(?:前|次|あと|後)に)|より|と(?:同じ|似た|いっしょ|一緒|並)|みたい|のよう|に似|くらい|ぐらい)[^。?!]*(?<![こそあ]の)(?:法律?案|法律|議案)/;
/** 使える補助金や給付金のこと（「商法改正に対応するための補助金は？」）。題に給付金とある法律なら、その法律のこと */
const GRANT = /(?:補助|助成|給付|支援)金|補助|助成/;
const GRANT_ASKED = new RegExp(`(?:${GRANT.source})(?:は|が|を|って|も|に|の(?!見直|改正|法)|[、。?!]|$)`);
/** 手続きや窓口のこと。制度の名前の法律なら、その制度の答え（「児童扶養手当法の改正のことで、市役所の窓口はどこ？」） */
const PROCEDURE = /届け?出|申請|手続|書類|窓口|問い?合わせ|連絡先|電話/;

/**
 * 決まった形では読めないが、法律の名前と、国会や改正のことばがある質問を、同じことを聞く決まった形にする：「国籍法の改正は？」か、中身のことなら「国籍法の改正案の内容は？」。
 * 名前のすぐあとが改正や審議のことばで（「国籍法の改正案は、いつ成立しそう？」）、ほかのことを並べて聞いていなければ、ほかの規則より先に見る。
 * last は、ほかの規則では答えられなかったとき：「国籍法って変わるの？」「国籍法は、国会でどうなってる？」も。
 * 題にその法律の名前がある法案が記録に無いか、そういう法律を2つ以上言っていれば null
 */
export function billMentioned(typed: string, ctx: ChatContext, last = false): string | null {
  const text = typed.normalize('NFKC');
  const said = [...text.matchAll(LAW_SAID)].map(m => ({ law: m[1]!, before: text.slice(0, m.index), after: text.slice(m.index + m[0].length) })).filter(s => !anyLaw(s.law) && !wayOfSelling(s.law, s.before, s.after));
  const all = said.length ? billsOf(ctx) : [];
  const held = said.filter(s => all.some(b => named(b.l.title, s.law)));
  const [law, more] = new Set(held.map(s => s.law));
  if (!law || more || lawAside(typed, ctx) || held.every(s => ABROAD.test(s.before))) return null;
  // 「会社法の改正はいつ？商法は関係ある？」：改正のことを聞いているのは、記録に無い、ほかの法律
  const changes = (s: { after: string }): boolean => new RegExp(`^${ON_BILL}`).test(s.after);
  if (!held.some(changes) && said.some(s => !held.includes(s) && changes(s))) return null;
  // 「児童扶養手当法の改正のお知らせが届いた。何をすればいい？」：前の改正のことなら、いまの法案ではなく、その制度のこと
  const mine = all.filter(b => named(b.l.title, law));
  if (ctx.model.programs.some(p => plain(p.name) === law.slice(0, -1)) && (PROCEDURE.test(text) || oldLaw(text, mine, ctx.today))) return null;
  if (GRANT_ASKED.test(text) && !mine.some(b => GRANT.test(b.l.title))) return null;
  const past = (after: string): string => after.replace(new RegExp(`^(?:${ON_BILL}|${IF_CHANGED})`), '');
  if (held.some(({ after }) => COMPARED.test(past(after)))) return null;
  const sure = held.some(({ before, after }) => past(after) !== after && (last || !(LISTED_BEFORE.test(before) || LISTED_AFTER.test(past(after)))));
  if (!sure && !(last && !NOT_BILL.test(text) && held.some(s => NAMED_ALONE.test(s.after) && (DIET.test(text) || CHANGES.test(s.after))))) return null;
  const q = plain(typed);
  const inner = new RegExp(CONTENT).test(q) || WHO_WHY.test(q) || AFTER.test(q);
  return `${sponsorOf(typed)}${law}の${inner ? '改正案の内容' : '改正'}は？`;
}

/** 制度を開いたまま、その制度を「手当」「給付金」と呼んで、改正のことを聞いているか（「手当の改正で何が変わる？」）。その制度の名前の法律を変える法案が記録にあれば（児童扶養手当）、そちらの答え */
export function onOpened(typed: string, opened: string, ctx: ChatContext): boolean {
  const [, word, law] = /^(手当|給付金?|補助金|助成金|支援金|保険|年金)の(法?)改正(?!法?案)/.exec(plain(typed)) ?? [];
  if (!word) return false;
  return plain(opened).includes(word) ? !(law && word === '手当') && !billsOf(ctx).some(b => plain(b.l.title).includes(plain(opened))) : /^(?:給付金?|支援金)$/.test(word);
}

/** 同じ法律を改正する法案が2つ以上審議中で、院を言っていれば（「参議院で審議中の公職選挙法の改正はどうなった？」「公職選挙法の改正、参議院のほうをウォッチして」）、その院の1件の題で聞いた質問。決まらなければ null */
export function billInHouse(typed: string, ctx: ChatContext, watch: boolean): string | null {
  const text = typed.normalize('NFKC');
  const houses = new Set([...text.matchAll(/([衆参])議?院(?:で(?:の|いま|今)?審議|のほう|の方|にある)/g)].map(m => (m[1] === '衆' ? '衆議院' : '参議院')));
  const [house, both] = houses;
  if (!house || both || text.includes('「')) return null;
  const laws = [...text.matchAll(LAW_SAID)].map(m => m[1]!);
  const open = billsOf(ctx).filter(b => isOpen(b) && laws.some(law => named(b.l.title, law)));
  const here = open.filter(b => matterStageWord(b.m, ctx.model.upById)?.startsWith(house));
  return open.length > 1 && here.length === 1 ? `「${here[0]!.m.title}」${watch ? 'をウォッチして' : 'は、その後どうなった？'}` : null;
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

/** 並べた法案の、どこまで言うか：段階だけ（null）・「何が変わる」も（what）・「いつから」も（when） */
type Tell = 'what' | 'when' | null;
const tellOf = (typed: string): Tell => (asksContent(typed) ? 'what' : /いつ(?:ごろ|頃)?(?:から|施行)/.test(plain(typed)) ? 'when' : null);
/** 法案の行の下に添える、人が書いた「何が変わる」（成立しなかったものは「案の中身」）か、「いつから」の、はじめの1文。書いていなければ、何も添えない */
function toldRow(b: Bill, tell: Tell, ctx: ChatContext): string[] {
  const u = tell && writtenOf(b, ctx);
  if (!u) return [];
  const [c, ...more] = u.changes!;
  if (tell === 'what') {
    // いくつもあれば、はじめの3つまで
    const some = u.changes!.slice(0, TOLD).map(x => `${x.name} ${changeSay(x)}`).join('、');
    return [`　${b.l.stop ? '案の中身' : '何が変わる'}：${more.length ? `${some}${u.changes!.length > TOLD ? 'など' : ''}` : changeSay(c!)}`];
  }
  const when = more.length ? '' : ((c!.qa ?? u.qa)?.when.split(/(?<=。)/)[0] ?? startSay(c!, ctx.today));
  return when && !b.l.stop ? [`　いつから：${when}`] : [];
}
/** 1行に並べる、変わることの数 */
const TOLD = 3;
/** 並べる順：審議中のもの、成立したもの、止まったもの */
const placeOfBill = (b: Bill): number => (b.l.stop ? 2 : isOpen(b) ? 0 : 1);
/** 法案を1件ずつ、段階といっしょに。多ければ、残りは数だけ */
function billRows(bs: readonly Bill[], word: string, tell: Tell, ctx: ChatContext): string[] {
  const rows = [0, 1, 2].flatMap(at => bs.filter(b => placeOfBill(b) === at)).map(b => [billRow(b, ctx, word), ...toldRow(b, tell, ctx)].join('\n'));
  return [...rows.slice(0, ROWS), ...(rows.length > ROWS ? [`ほかに${rows.length - ROWS}件あります。`] : [])];
}
/** 並べた法案の呼び方：どれも成立していれば「法律」 */
const kindOf = (bs: readonly Bill[]): string => {
  const passed = bs.filter(b => !b.l.stop && !isOpen(b)).length;
  return passed === bs.length ? '法律' : passed ? '法案と法律' : '法案';
};
/** 段階といっしょに言う、法案の1行（審議中・止まった・成立した） */
const billRow = (b: Bill, ctx: ChatContext, word = ''): string => (b.l.stop ? stopRow(b, ctx, word) : isOpen(b) ? openRow(b, ctx, word) : `・${rowName(b, ctx, word)}：${b.l.when}`);
/** ほかの答えに添えるときに、並べる件数 */
const BESIDE_ROWS = 3;
/** 名前にそのことばがあるだけの、題だけの法案（thinBill）のことを、ほかの答えのあとに短く言う文（chat/local.ts の localAnswer）。kind は「法案」「法律」 */
const thinOf = (bs: readonly Bill[], word: string, kind: string, ctx: ChatContext): ThinBill => ({
  word,
  ids: bs.map(b => b.m.id),
  lines: [`このほか、${asOf(ctx).till}名前に「${word}」が入った${kind}が${bs.length}件あります。`, ...bs.slice(0, BESIDE_ROWS).map(b => billRow(b, ctx, word)), ...(bs.length > BESIDE_ROWS ? [`ほかに${bs.length - BESIDE_ROWS}件あります。`] : [])]
});

/** 分野の名前（「教育」「産業」「社会保障」）か。「自治体」は、分野の「地方」のこと */
const isTheme = (word: string, { model }: ChatContext): boolean => word === '自治体' || Object.values(model.budget.themes).some(t => t.name.split('・').includes(word));
/** 題が、そのことばから始まるか */
const begins = (b: Bill, word: string): boolean => titleKey(b.l.title).startsWith(titleKey(word));
/** 題の中のそのことばが、どこでも、もっと長いことばの一部か（「児童扶養手当」に「特別児童扶養手当等の…」） */
const withinLonger = (b: Bill, word: string): boolean =>
  titleKey(b.l.title)
    .split(titleKey(word))
    .slice(0, -1)
    .every(before => /[\p{Script=Han}\p{Script=Katakana}ー]$/u.test(before));
/**
 * 分野の名前（「教育」「産業」）が、どの題でも途中にあるだけか：その分野の法案とは限らず（「障害者及びその家族に対する福祉、教育等に係る支援…」）、題にそのことばの無い、
 * その分野の法案もあるので、中身を書いた法案でも、分野の動きを先に。「医療」「中小企業」のような、分野より狭いことばは、ちがう（その法案のことを答える）。開いているか、
 * ウォッチしている法案も
 */
const inPassing = (bs: readonly Bill[], word: string, ctx: ChatContext): boolean => bs.length > 0 && isTheme(word, ctx) && bs.every(b => !begins(b, word) && !atHand(b.m, ctx));

/**
 * 正式な名前で当たった法案の答えに添える、呼び方だけにそのことばのある法案（「国籍の法案は？」に、国籍法の改正と、外国の国籍も持つ人の立候補の案）。
 * 出し手を言っていれば、その出し手のものだけ。無ければ、空
 */
function alsoCalled(all: readonly Bill[], topic: string | null | undefined, by: RegExp | null, tell: Tell, ctx: ChatContext): string[] {
  const more = topic ? calledSo(all, topic, ctx).filter(b => !by || by.test(b.m.id)) : [];
  return more.length ? [`このほか、呼び方に「${topic}」が入った${kindOf(more)}が${more.length}件あります。`, ...billRows(more, '', tell, ctx)] : [];
}

/** 話題や名前を言った法案の答え。題に当たる法案が無ければ null（法律の名前を言っていれば、無いこと）。tell は、並べるときに添えること */
function ansNamed(typed: string, ctx: ChatContext, hits: SiteHits, tell: Tell = tellOf(typed)): ChatReply | null {
  const quoted = /「(.+)」/.exec(typed)?.[1];
  const all = billsOf(ctx);
  const twins = quoted ? all.filter(b => b.l.title === quoted).length : 0;
  // 同じ題の法案が2件以上あって、中身を聞いていれば（「「…」をわかりやすく説明して」）、下の ansContent。ウォッチの頼み（「参議院議員提出の「…」を
  // ウォッチして」）は、chat/watch.ts
  if (twins > 1 && (asksContent(typed) || saysWatch(typed))) return null;
  // 出し手を言っていれば、その出し手のものを
  const same = twins > 1 && !!saidSponsor(typed);
  if (quoted && !same) {
    // 出し手を言っていなければ、どれも、いまの状態といっしょに。かぎかっこで引いた、ほかの動きの題と、開いているものの題には、local.ts（quotedTitle）がくわしく答える
    if (twins > 1 && ctxMatter(ctx)?.title !== quoted) return watchAnswer(`「${quoted}」は、その後どうなった？`, ctx);
    if (ctx.model.updates.some(u => u.title === quoted)) return null;
  }
  const q = plain(typed).replace(/^「(.+)」/, '$1');
  // 題そのままか、段階で聞いた答えの行の名前（「スポーツ競技不正対策の推進は？」）
  const says = (name: string): boolean => q.startsWith(titleKey(name)) && only(q.slice(titleKey(name).length), ...PROGRESS);
  const titled = same ? undefined : all.find(b => says(b.l.title));
  const said = titled || same ? null : (wholeName(q, all) ?? billTopic(typed));
  const name = titled || same ? null : (said ?? lawOnly(typed));
  const asked = name && lawAlone(typed, name, all);
  const having = (word: string): Bill[] => holding(all, word);
  // その名前の法案が無ければ、略した名前とみて、「エネルギー法」なら「エネルギー」で
  const none = !!asked && !having(asked).length;
  // 「スポーツ不正対策法案」は、「スポーツ不正対策法」の案。「消費税の引き下げ法案」は、名前ではない
  const law = none && /^[\p{Script=Han}\p{Script=Katakana}ー]+(?<!法)$/u.test(asked) && (q.includes(`${asked}法案`) || q.includes(`${asked}法律案`)) ? `${asked}法` : asked;
  const full = none && /法$/.test(law!) ? fullName(law!, all, ctx, !said) : null;
  const near = !!full && !isShort(law!, full);
  const topic = same ? quoted! : (full ?? (none && said && /法$/.test(asked) && asked.length > 3 ? asked.slice(0, -1) : asked));
  const row = titled ?? (topic ? undefined : all.find(b => says(nameOf(b.l))));
  const found = same ? all.filter(b => b.l.title === quoted) : topic ? having(topic) : row ? [row] : [];
  // 出し手も言っていれば、その出し手のものだけ（「参議院議員が出した手当の法案は？」）。1件も無ければ、そう言って、ほかの出し手のものを
  const by = titled ? null : saidSponsor(typed);
  const his = by ? found.filter(b => by.test(b.m.id)) : found;
  const hit = his.length ? his : found;
  const other = [...(found.length ? partyLine(typed) : []), ...(by && found.length && !his.length ? [otherSponsor(topic!, by)] : [])];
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
  // 言われた出し手のものだけを数えるときも、ことばは、名前の合うもの全体のもの
  const some = hit.length < found.length;
  // 略した名前とみたときは、近いだけだと言う（「警察法」は、「警察官職務執行法」とは別の法律）
  const kind = kindOf(found);
  // 話題のことばが、題の中にあるだけの、題だけの法案（か、分野の名前が題の途中にあるだけの法案）なら、ほかに中身のある答えがあるかを、local.ts が見る
  // （「教育の法案は？」に、「…に対する福祉、教育等に係る支援…」）。法案と言わずに、制度の名前を言ったときも（「高額療養費の改正は？」に、その決め方だけの案）
  const starts = (b: Bill): boolean => begins(b, topic!) && (topic!.length > 3 || topic!.endsWith('法'));
  const loose = !!topic && !titled && !same && !near && !by && !LAW_NAME.test(topic) && hit.length > 0;
  const onProgram = loose && !/法律|法案/.test(typed) && isProgramName(topic!, ctx) && !hit.some(b => atHand(b.m, ctx));
  const thin = loose && (hit.every(b => (onProgram || thinBill(b.m, ctx)) && !starts(b)) || inPassing(hit, topic!, ctx)) ? thinOf(hit, topic!, kind, ctx) : undefined;
  const also = titled || same || near ? [] : alsoCalled(all, topic, by, tell, ctx);
  const count = `${near ? `名前が「${law}」に近い` : `名前に「${topic}」が入った`}${kind}${by && some ? `のうち、${saidAs(by)}が出したもの` : ''}は、${hit.length}件です。`;
  if (hit.length < 2) {
    // 同じ題の法案がほかにもあれば、言われた出し手を付けて聞く（題だけでは、どちらか決まらない）
    const pin = by && his.length === 1 && all.filter(b => b.l.title === hit[0]!.l.title).length > 1 ? `${sponsorName(hit[0]!.m.id)}提出の` : '';
    const a = hit[0] ? watchAnswer(`${pin}「${hit[0].m.title}」は、その後どうなった？`, ctx) : null;
    // 題のはじめの、法律の名前（「国籍法」「豪雪地帯」）なら、そのまま。ほかのことば（「水俣病」「警察」）なら、何でさがしたかを先に
    const alike = found.length > 1 && (LAW_NAME.test(topic!) || found.every(b => b.l.title === hit[0]!.l.title));
    const own = !topic || (!near && (alike || (!!hit[0] && starts(hit[0]))));
    // 古いデータなら、その答えが、いつまでの記録かを言う（chat/watch.ts）ので、ここでは言わない
    return a && { ...a, text: [...other, ...(own ? [] : [`${old.length ? '' : till}${count}`]), a.text, ...also].join('\n'), ...(thin && { thin: { ...thin, open: a.action } }) };
  }
  return {
    text: [...old, ...other, `${till}${count}`, ...billRows(hit, topic!, tell, ctx), ...also].join('\n'),
    actions: [searchFor(topic!), LAWS],
    ...(thin && { thin })
  };
}

/** かぎかっこの題のほかに、中身を聞くことばがあるか（「…が決まったら教えて」は、ウォッチの頼み） */
const asksContent = (typed: string): boolean => !saysWatch(typed) && new RegExp(CONTENT).test(plain(typed.replace(/「.+」/, '')));
/**
 * 中身を聞かれた法案の答え：1本なら inside（その法案を開いて聞いたときと同じ答え）。2本以上でも、中身を書いたものが1本だけなら、それを先に、題だけのもの（thinBill）は
 * あとに短く。ほかは並べ、法律の名前なのに無ければ、記録に無いと言う
 */
function ansContent(typed: string, ctx: ChatContext, hits: SiteHits, inside: (m: Matter) => ChatReply): ChatReply | null {
  const all = billsOf(ctx);
  const quoted = /「(.+)」/.exec(typed)?.[1];
  const same = quoted && asksContent(typed) ? all.filter(b => b.l.title === quoted) : [];
  const twins = same.length > 1 ? same : [];
  const whole = wholeName(plain(typed).replace(/[「」]/g, ''), all, CONTENT);
  // かぎかっこの題の動きがあれば、local.ts（quotedTitle）が答える。無ければ、案件の題（「「防衛省の職員の給与等に関する法律の一部を改正する法律」の内容は？」）
  const name = twins.length ? (ctxMatter(ctx)?.title === quoted ? null : quoted!) : (billContent(typed) ?? (quoted && ctx.model.updates.some(u => u.title === quoted) ? null : whole));
  if (!name || !all.length) return null;
  const topic = lawAlone(typed, name, all);
  const full = /法$/.test(topic) && !holding(all, topic).length ? fullName(topic, all, ctx, false) : null;
  const near = !!full && !isShort(topic, full);
  // 題をそのまま言われたら、その題のものだけ（「…に関する法律」に、「…に関する法律の施行に伴う関係法律の整備…」は入れない）
  const titled = all.filter(b => titleKey(b.l.title) === whole);
  const found = twins.length ? twins : titled.length ? titled : holding(all, full ?? topic);
  const by = saidSponsor(typed);
  const his = by ? found.filter(b => by.test(b.m.id)) : found;
  const some = his.length ? his : found;
  const told = some.filter(b => !thinBill(b.m, ctx));
  const bare = told.length === 1 ? some.filter(b => b !== told[0]) : [];
  const [one, more] = bare.length ? told : some;
  // だれが出したかは、すぐあとの説明が言う（「参議院議員提出の法案です」）。言われた出し手のとおりだとは言わない（党の名前は、記録に無い）
  if (!one || more) return one && twins.length ? ansNamed(`${sponsorOf(typed)}「${quoted}」は？`, ctx, hits, 'what') : one || LAW_NAME.test(topic) ? ansNamed(`${sponsorOf(typed)}${topic}の改正は？`, ctx, hits, 'what') : null;
  const a = inside(one.m);
  // 法律の名前でなければ、何でさがしたかを言う（「職員」「被害者」の字が、題にあるだけかもしれない）
  const kind = /案$/.test(one.l.title) ? '法案' : '法律';
  const [own, alone] = [near || (/法律?案?$/.test(topic) ? !full || isShort(topic, full) : begins(one, topic)), found.length === 1];
  const which = own ? `名前の${near ? '近い' : '合う'}${kind}は、「${one.l.title}」です。` : `名前に「${topic}」が入った${by && !alone ? `法案と法律のうち、${saidAs(by)}が出したもの` : kind}は、「${one.l.title}」です。`;
  const thin = !own && !by && (thinBill(one.m, ctx) || inPassing([one], topic, ctx)) ? { ...thinOf([one], topic, kind, ctx), open: a.action } : undefined;
  const [lead = '', ...rows] = bare.length ? thinOf(bare, topic, '法案', ctx).lines : [];
  const beside = bare.length ? [twins.length ? `同じ題の法案が、ほかに${bare.length}件あります。` : lead, ...rows] : twins.length || titled.length || near ? [] : alsoCalled(all, topic, by, 'what', ctx);
  return { ...a, text: [...partyLine(typed), ...(by && !his.length ? [otherSponsor(topic, by)] : []), which, a.text, ...beside].join('\n'), ...(thin && { thin }) };
}

/** この先のことを聞かれたときの、はじめの1行 */
const NOT_AHEAD = 'この先の見通しは、載せていません。';
/** 正式な名前か、人が書いた題と呼び方に、そのことば（topic）のある法案の答え。1件なら、中身（inside）か、いまの状態。2件以上なら、どれも並べる。無ければ null */
function ansTopic(typed: string, topic: string, ctx: ChatContext, inside?: (m: Matter) => ChatReply): ChatReply | null {
  const all = billsOf(ctx);
  const own = holding(all, topic);
  const called = calledSo(all, topic, ctx);
  const found = [...own, ...called];
  const by = saidSponsor(typed);
  const his = by ? found.filter(b => by.test(b.m.id)) : found;
  const hit = his.length ? his : found;
  const [one, more] = hit;
  if (!one) return null;
  // 「2025年の税制改正は？」に、ほかの年の法律で答えない：言われた年に動いた記録も、その年から変わることも無いとき
  const [year] = yearsSaid(typed, ctx.today);
  if (year && !found.some(b => ofYear(b, year, topic, ctx))) return topic === '税制' ? noReform(year, found, ctx) : null;
  const tell = tellOf(typed);
  const { old, till } = asOf(ctx);
  const first = [...partyLine(typed), ...(by && !his.length ? [otherSponsor(topic, by)] : [])];
  const count = `${called.length ? '名前や呼び方' : '名前'}に「${topic}」が入った${kindOf(found)}${by && hit.length < found.length ? `のうち、${saidAs(by)}が出したもの` : ''}は、${hit.length}件です。`;
  if (!more) {
    // 同じ題の法案がほかにもあれば、題では決まらないので、その法案を開いて聞いたときの答え
    const twin = all.some(b => b !== one && b.l.title === one.l.title);
    const a = tell && inside ? inside(one.m) : watchAnswer(`「${one.m.title}」は、その後どうなった？`, twin ? { ...ctx, state: { ...ctx.state, view: 'watch', arg: one.m.id, openUp: null } } : ctx);
    return a && { ...a, text: [...first, `${old.length ? '' : till}${count}`, a.text].join('\n') };
  }
  // どれも、もう成立したか、止まっていれば、先のことは言わない
  const ahead = new RegExp(AHEAD).test(plain(typed)) && hit.some(isOpen);
  return {
    text: [...old, ...first, ...(ahead ? [NOT_AHEAD] : []), `${till}${count}`, ...billRows(hit, called.length ? '' : topic, tell, ctx)].join('\n'),
    actions: [searchFor(topic), LAWS]
  };
}
/** 言われた年（「去年」は、年と年度のどちらでも）に動いた記録のある法案か。税制改正のほかは、その年から変わることのあるものも */
function ofYear(b: Bill, { fy, loose }: YearSaid, topic: string, ctx: ChatContext): boolean {
  const ys = loose ? [fy, fy + 1] : [fy];
  return ys.some(y => b.m.events.some(e => e.date.startsWith(`${y}-`)) || (topic !== '税制' && !!writtenOf(b, ctx)?.changes!.some(c => startsIn(c.start, `${y}-01-01`, `${y + 1}-03-31`))));
}
/** 記録に無い年の税制改正：無いことと、いつからの法律が入っているか、記録にあるもの */
function noReform(year: YearSaid, found: readonly Bill[], ctx: ChatContext): ChatReply {
  const first = firstDiet(ctx);
  return {
    text: [...oldBills(ctx), `${yearName(year)}の税制改正の法律は、このサイトの記録にはありません。`, ...(first ? [sinceDiet(first, ctx)] : []), '記録にあるのは、次のものです。', ...billRows(found, '', null, ctx)].join('\n'),
    actions: [LAWS]
  };
}

/**
 * 「自動車の法案はどうなった？」：当たる法案が2件以上あれば、1件を選ばずに、どれも。開いているか、ウォッチしている法案があれば、chat/watch.ts がそれを答える。
 * 正式な名前で当たるものだけで、止まっていないのが1つだけのときも（「消費税の法案は、その後どうなった？」に、成立した法律と、似た名前の止まった案）、
 * そのことばで始まるのが1つで、ほかは、もっと長いことばの一部のときも（「児童扶養手当の法案は、その後どうなった？」に、特別児童扶養手当の法案を並べない）。
 * 税のことば（「減税」）と、正式な名前には無い分野の名前（「自治体」）は、正式な名前だけで数える（税やその分野の動きの並びのほうが、もれが無い）。
 * 法案とは言わずに主題だけを言っていれば（「政治資金はどうなった？」）、その名前の入った法案が2つ以上あり、どれも国会に出ているあいだだけ、同じ形で1件ずつ
 */
function ansOutcome(typed: string, ctx: ChatContext): ChatReply | null {
  const all = billsOf(ctx);
  const subject = subjectNow(typed);
  const about = subject ? holding(all, subject) : [];
  if (new Set(about.map(b => b.l.title)).size > 1 && about.every(b => isOpen(b) && !atHand(b.m, ctx))) return eachBill([subject!], about, typed, ctx);
  const topic = typed.includes('「') ? null : outcomeTopic(typed);
  if (!topic) return null;
  const own = holding(all, topic);
  const found = [...own, ...(/税/.test(topic) || (!own.length && isTheme(topic, ctx)) ? [] : calledSo(all, topic, ctx))];
  if (found.length < 2 || found.some(b => atHand(b.m, ctx))) return null;
  const exact = own.filter(b => !withinLonger(b, topic));
  const single = own.filter(b => !b.l.stop).length === 1 || (exact.length === 1 && begins(exact[0]!, topic));
  return found.length === own.length && single ? null : ansTopic(typed, topic, ctx);
}
/**
 * 同じ主題で、中身のちがう法案がいくつも国会に出ているとき（企業献金を制限する案・禁止する案・検討する案）：どれも、段階と「何が変わる」を、同じ形で1件ずつ
 * （「いつから？」なら、いつから）。1つの案だけをくわしく言わない。words は、質問の中の主題のことば、ids は、人が書いた動きのID。2件そろわなければ null
 */
export function billsAbout(words: readonly string[], ids: readonly string[], typed: string, ctx: ChatContext): ChatReply | null {
  const bs = billsOf(ctx).filter(b => ids.includes(writtenOf(b, ctx)?.id ?? ''));
  return bs.length < 2 ? null : eachBill(words, bs, typed, ctx);
}
/** 主題（words）のことで国会に出ている法案を、どれも、段階と「何が変わる」の同じ形で */
function eachBill(words: readonly string[], bs: readonly Bill[], typed: string, ctx: ChatContext): ChatReply {
  const { old, till } = asOf(ctx);
  const said = words.map(w => `「${w}」`).join('');
  return { text: [...old, `${said}のことで国会に出ている法案は、${till}${bs.length}件です。`, ...billRows(bs, words.join(''), tellOf(typed) ?? 'what', ctx)].join('\n'), actions: [searchFor(words.join(' ')), LAWS] };
}
/**
 * 法律の名前を言って、どうなったか・成立したかだけを聞く質問（「個人情報保護法はどうなった？」「医療法は成立した？」）の答え：その法律。略した名前でも（題にそのままあれば、chat/watch.ts が
 * 答えている）。記録に無ければ、無いと言う。flow は、いまの答えが予算の額のとき：「年金法は？」のように名前だけでも、予算の「年金」のことではない
 */
export function lawFate(typed: string, ctx: ChatContext, hits: SiteHits, flow: boolean): ChatReply | null {
  if (lateBills(ctx) || typed.includes('「')) return null;
  const [, law = '', rest = ''] = /^([^のをがはで]+法)(?:(?:は|って|が)(.*))?$/.exec(plain(typed)) ?? [];
  if (!LAW_NAME.test(law) || anyLaw(law)) return null;
  return (rest ? /どうな|その後|成立|可決|公布|施行|決ま|通[っる]|否決|廃案/.test(rest) && only(rest, OUTCOME, ...PROGRESS) : flow) ? ansNamed(`${law}の改正は？`, ctx, hits) : null;
}

/** 話題のことばの法律が、変わったか（「労災の法律は変わった？」） */
const LAW_CHANGED = /の法律(?:は|って|が)(?:もう|どう)?(?:変わ(?:った|る|りました|ります)|(?:改正|見直)され(?:た|る|ました|ます))(?:の|ん)?(?:です)?か?[？?]?$/;
/**
 * ほかの規則では答えられないか、新しい動きを並べるだけになる、話題のことばを言った法案の答え（「選挙の法案はいつ成立する？」「献金の法案は？」「空き家の法案で何が
 * 変わる？」）。themed は、その分野の動きを並べた答えがあるとき：分野の名前そのもの（「教育の法案は？」）なら、その並びのまま。無ければ null
 */
export function billLate(typed: string, ctx: ChatContext, inside: (m: Matter) => ChatReply, themed = false): ChatReply | null {
  if (lateBills(ctx) || typed.includes('「') || billAsk(typed)) return null;
  // 「労災の法律は変わった？」：何が変わるかを答える
  if (LAW_CHANGED.test(typed)) return billLate(typed.replace(LAW_CHANGED, 'の法律で何が変わる？'), ctx, inside, themed);
  const topic = outcomeTopic(typed) ?? billTopic(typed.replace(DEBATE, '')) ?? billContent(typed);
  return !topic || LAW_NAME.test(topic) || (themed && isTheme(topic, ctx)) ? null : ansTopic(typed, topic, ctx, inside);
}

/** いつまでの記録か（day は、その日のことば。1週間より前のデータなら、はじめに言う1行も） */
function asOf({ model, today }: ChatContext): { old: string[]; day: string; till: string } {
  const old = staleBillText(model.data.matters.generatedAt, model.data.updates.generatedAt, today);
  const at = jstDayOf(model.data.matters.generatedAt);
  const day = at ? dayText(at, today) : '';
  return { old: old ? [old] : [], day, till: old || !day ? 'この記録で、' : `${day}までの記録で、` };
}

/** 法案の記録が1週間より前のものなら、はじめに言う1行 */
export const oldBills = (ctx: ChatContext): string[] => asOf(ctx).old;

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
const lawRow = ({ b, from, to }: Enacted, word: string, ctx: ChatContext): string =>
  `・${rowName(b, ctx)}：${from === to ? `${eventDateLabel(to, ctx.today)}に${word}` : `${eventDateLabel(from, ctx.today)}から${eventDateLabel(to, ctx.today)}までのあいだに${word}`}`;

/** 言われた時期に成立した法律（「11月11日に決まったことは？」）と、その日のことば。国会の議案の案件が1つも無いファイルなら null */
export function lawsPassedIn(past: Past, ctx: ChatContext): { m: Matter; name: string; date: string; day: string }[] | null {
  const all = billsOf(ctx);
  const day = ({ from, to }: Enacted): string => (from === to ? dayText(to, ctx.today) : `${dayText(from, ctx.today)}から${dayText(to, ctx.today)}までのあいだ`);
  return all.length ? enactedLaws(all.filter(isLaw), false).filter(l => inPast(past, l)).map(l => ({ m: l.b.m, name: rowName(l.b, ctx), date: l.to, day: day(l) })) : null;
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
  const row = (l: Enacted): string => lawRow(l, word, ctx);
  const lines = [...old, `${till}${said}${hit.length ? `${hit.length}件です。` : 'ありません。'}`, ...hit.slice(0, ROWS).map(row)];
  if (hit.length > ROWS) lines.push(`ほかに${hit.length - ROWS}件あります。`);
  if (!hit.length && laws.length) lines.push(`いちばん新しく${word}${promulgated ? 'された' : 'した'}のは、次の法律です。`, row(laws[0]!));
  // 「11月に可決された法案は？」：その時期に一方の院で可決されて、まだ成立していないもの
  const half = passed ? all.filter(b => isOpen(b) && b.l.gate === 1 && past.from <= b.l.at && b.l.at <= past.to) : [];
  if (half.length) lines.push(`このほか、一方の院で可決され、成立していない法案が${half.length}件あります。`, ...half.map(b => openRow(b, ctx)));
  if (undated) lines.push(promulgated ? `成立していて、公布された日の記録がまだない法律が、ほかに${undated}件あります。` : `成立した日の記録がない法律が、ほかに${undated}件あります。`);
  // 記録より前の時期も入っていれば、数え落としがありうることを言う
  // 会期が分かれば、いちばん前の国会が始まった日（その国会からの法律は、ぜんぶ入れている）。分からなければ、いちばん前の動きの日
  const first = firstDiet(ctx);
  const start = first ?? model.data.updates.items.reduce((a, u) => (u.date < a ? u.date : a), today);
  if (past.from < start)
    lines.push(first ? sinceDiet(first, ctx) : `このサイトに載せているのは、${dayText(start, today)}からの動きです。それより前のものは、入っていないことがあります。`);
  return { text: lines.join('\n'), actions: [LAWS] };
}

/** 成立した法律を、ぜんぶ入れている、いちばん前の国会が始まった日。会期の記録が無ければ null */
export function firstDiet({ model }: Pick<ChatContext, 'model'>): string | null {
  const { sessions } = model.data.matters;
  const nos = new Set(model.matters.filter(m => m.origin === 'bill' && hasPassed(m)).map(m => sessionOf(m, sessions)));
  return (sessions ?? []).filter(s => nos.has(s.no)).reduce<string | null>((a, s) => (a && a <= s.from ? a : s.from), null);
}
/** いつからの法律が入っているか（first は、firstDiet） */
const sinceDiet = (first: string, { today }: ChatContext): string => `このサイトに載せている法律は、${dayText(first, today)}に始まった国会からのものです。それより前のものは、入っていません。`;

const searchFor = (query: string): ReplyAction => ({ label: searchLabel(query), run: { kind: 'search', query } });
const LAWS: ReplyAction = { label: '政策の動きを表示', run: { kind: 'updates', type: 'law', theme: 'all' } };

/** 聞かれた止まり方（「否決された法案は？」「廃案になった法案は？」）を、聞かれたことばで */
const stopSaid = (word: string): string => (/^(?:否決|撤回)$/.test(word) ? `${word}された` : /^(?:廃案|審議未了)$/.test(word) ? `${word}になった` : `「${word}」となった`);
/** 記録の止まり方を、ふだんのことばで */
const stopWord = (word: string): string =>
  /未了/.test(word) ? '話し合いが終わらず、廃案になった' : /議決不要/.test(word) ? '採決しないことになった' : stopSaid(word);

/** 法案と予算の案件のファイルが、まだ届いていない・読めなかったときの答え。届いていれば null */
export function lateBills({ model }: Pick<ChatContext, 'model'>): ChatReply | null {
  const late = fileUnsure(model.data, 'matters');
  if (!late) return null;
  return late === 'waiting'
    ? { text: '法案と予算の案件は、まだ読み込んでいるところです。読み込めたら、もう一度聞いてください。', actions: [LAWS] }
    : { text: '法案と予算の案件を読み込めませんでした。下のボタンで、もう一度読み込めます。', actions: [LAWS, retryAct('matters')] };
}

/** ほかの答え（local.ts から）：laws は、成立した法律の並び、gone は、法律にならなかった案の中身（書いた記録が無ければ null）、hits は、サイトの中をさがして当たるか */
export interface BillHelp {
  laws: () => ChatReply;
  gone: () => ChatReply | null;
  hits: SiteHits;
}

/** 国会の法案を、段階か、話題・名前で聞かれたときの答え。聞いていなければ null */
export function billAnswer(typed: string, ctx: ChatContext, { laws, gone, hits }: BillHelp, inside?: (m: Matter) => ChatReply): ChatReply | null {
  const time = lawTimeAsk(typed, ctx.today);
  const timed = time && time !== 'ahead' && ansLawTime(time, ctx);
  if (timed) return timed;
  // 出した人だけを言っていれば（「議員立法は？」「野党が出した法案は？」）、その人たちが出したものだけを。どの党かは、記録に無いと先に言う
  const sent = sponsorOnly(typed);
  const by = sent && idsBy(sent.who);
  const ask = billAsk(sent?.rest ?? (time === 'ahead' ? 'これから成立する法律は？' : typed));
  const { model } = ctx;
  const list = LAWS;
  const late = lateBills(ctx);
  const byName = ask ? null : (ansOutcome(typed, ctx) ?? ansNamed(typed.replace(DEBATE, ''), ctx, hits) ?? (inside ? ansContent(typed, ctx, hits, inside) : null));
  if (!ask && !byName) return null;
  // 案件のファイルがまだ無ければ、手元にあるのは一部だけなので、「1件です」「記録にありません」とは言わない
  if (late && (!ask || by || ask.want !== 'passed')) return late;
  if (!ask) return byName;
  const known = billsOf(ctx);
  // 国会の議案の案件が1つも無いファイルでは、「ありません」と言わない（ほかの規則が、政策の動きから答える）
  if (!known.length && (by || ask.want !== 'passed')) return null;
  const all = by ? known.filter(b => by.test(b.m.id)) : known;
  const whose = by ? `${saidAs(by)}が出した、` : '';
  const of = (word: string | null, first: string | null = null): boolean => !ask.house || !!word?.startsWith(ask.house) || first === ask.house;
  const open = all.filter(b => isOpen(b) && of(matterStageWord(b.m, model.upById)));
  const stopped = all.filter(b => b.l.stop);
  const rows = (bs: readonly Bill[], row: (b: Bill, c: ChatContext) => string): string[] => [...bs.slice(0, ROWS).map(b => row(b, ctx)), ...(bs.length > ROWS ? [`ほかに${bs.length - ROWS}件あります。`] : [])];
  const enacted = enactedOf(all);
  const { old: lines, till } = asOf(ctx);
  if (sent) lines.push(...noParty(sent.who));
  if (ask.want === 'passed') {
    const one = ask.oneHouse && ask.house ? all.filter(b => b.l.gate === 1 && b.l.first === ask.house) : [];
    if (one.length)
      return {
        text: [
          ...lines,
          `${till}${whose}${ask.house}で可決され、成立していない法案は${one.length}件です。`,
          ...rows(one, (b, c) => (b.l.stop ? stopRow(b, c) : openRow(b, c))),
          ...(enacted ? [`このほか、成立した法律が${enacted}件あります。`] : [])
        ].join('\n'),
        actions: [list]
      };
    // 出した人を言っていれば、法律の説明の並び（laws）ではなく、その人たちが出したものだけを
    const mine = by ? all.filter(isLaw) : [];
    const a: ChatReply = by
      ? { text: [...lines, `${till}${saidAs(by)}が出した法案のうち、成立したものは${mine.length ? `${mine.length}件です。` : 'ありません。'}`, ...rows(mine, billRow)].join('\n'), actions: [list] }
      : laws();
    const half = ask.oneHouse ? all.filter(b => isOpen(b) && b.l.gate === 1 && of(null, b.l.first)) : [];
    if (!half.length) return ask.oneHouse && ask.house ? { ...a, text: `${a.text}\n${ask.house}だけで可決された法案は、記録にありません。` } : a;
    const said = [...new Set(half.map(b => `${b.l.first}で可決され、${matterStageWord(b.m, model.upById) ?? '審議中'}の`))];
    const where = said.length === 1 ? said[0]! : '一方の院で可決され、もう一方の院で審議中の';
    return { ...a, text: [a.text, `このほか、${where}法案が${half.length}件あります。`, ...rows(half, b => `・${rowName(b, ctx)}`)].join('\n') };
  }
  const place = ask.house ? `${ask.house}で` : '';
  if (ask.want === 'stopped') {
    // 院も、止まり方も、出した人も言っていなければ、何をする案だったかを並べる
    const all = ask.house || ask.stop || by ? null : gone();
    if (all) return all;
    const here = stopped.filter(b => of(matterStageWord(b.m, model.upById)));
    // 「未了」は、国会が閉じるまでに審議が終わらず、なくなった法案（廃案）の、記録のことば
    const lapsed = (b: Bill): boolean => (ask.stop === '廃案' || ask.stop === '審議未了') && /未了/.test(b.l.stop!);
    const mine = ask.stop ? here.filter(b => b.l.stop!.includes(ask.stop!) || lapsed(b)) : here;
    const halted = `${whose}${place ? `${place}止まった法案は` : '法律にならなかった法案は'}`;
    const what = ask.stop ? `${whose}${place}${mine.some(lapsed) ? '話し合いが終わらず、廃案になった' : stopSaid(ask.stop)}法案は` : halted;
    lines.push(`${till}${what}${mine.length ? `${mine.length}件です。` : 'ありません。'}`, ...rows(mine, stopRow));
    // ほかの止まり方のもの：聞かれたものが無ければ並べ、あれば、数とことばだけ
    const others = here.filter(b => !mine.includes(b));
    if (others.length && !mine.length) lines.push(`${halted}${others.length}件です。`, ...rows(others, stopRow));
    else if (others.length) lines.push(`このほか、${[...new Set(others.map(b => b.l.stop!))].map(w => `${stopWord(w)}法案が${others.filter(b => b.l.stop === w).length}件`).join('、')}あります。`);
    return { text: lines.join('\n'), actions: [list] };
  }
  if (ask.ahead) lines.push(NOT_AHEAD);
  // 「継続審議の法案は？」：国会が閉じているあいだだけ、審議状況が「閉会中審査」になる
  const kept = ask.kept ? open.filter(b => /閉会中|継続/.test(matterStageWord(b.m, model.upById) ?? '')) : [];
  if (kept.length) return { text: [...lines, `${till}${whose}${place}継続審議の法案は${kept.length}件です。`, ...rows(kept, openRow)].join('\n'), actions: [searchFor('継続審議'), list] };
  if (ask.kept) lines.push(`${till}${whose}${place}継続審議となった法案はありません。`);
  lines.push(`${ask.kept ? '' : till}${whose}${place}審議中の法案は${open.length ? `${open.length}件です。` : 'ありません。'}`, ...rows(open, openRow));
  if (ask.want === 'all') {
    const more = [...(enacted ? [`成立した法律が${enacted}件`] : []), ...(stopped.length ? [`法律にならなかった法案が${stopped.length}件`] : [])];
    if (more.length) lines.push(`このほか、${more.join('、')}あります。`);
    return { text: lines.join('\n'), action: list };
  }
  return { text: lines.join('\n'), actions: [...(open.length ? [searchFor('審議中')] : []), list] };
}

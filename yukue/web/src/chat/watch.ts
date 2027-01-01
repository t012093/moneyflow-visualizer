/**
 * 「AIに聞く」のうち、ウォッチに関わる聞き方。締切と予定（chat/dues.ts）・法案の段階（chat/bills.ts）・ならべて聞かれた制度（chat/sides.ts）のほかの聞き方より先に、手元の規則で答える（デザインのファイル design/yukue-sample/index.html の watchAnswer にあたる）。
 *   ・「〜は、その後どうなった？」……案件の進み具合と、まだ決まっていないこと（「この件」なら、政策の動きで開いている項目）。
 *     国の予算は「予算はもう成立した？」も。言われた年度の案件で答え、その年度の記録が無ければ、そう言う（budgetMatter）
 *   ・「〜が決まったら教えて」……その案件をウォッチに足す（決まっていない点の名前が入っていれば、その点を答える）
 *   ・「（制度の名前）をウォッチして」「…の締切が近づいたら教えて」……その制度の締切をウォッチに足す（受付が終わっていれば、次の回を待ち受ける）
 *   ・「〜が出たら教えて」「〜を待ち受けたい」……条件にして待ち受ける（近い条件がすでにあれば、それを使う）
 *   ・「締切が近いものは？」（ウォッチしている締切が無ければ、いま受付中の制度と補助金の、締切の近いもの）「いま何をウォッチしている？」「待ち受けって何？」
 * 「出たら」を含むだけの質問（「補助金が出たらどうなる？」）は、頼みごととしては受け取らない。
 */
import { plainRecord } from '../../../shared/dietWords.ts';
import { billNo } from '../../../shared/billNo.ts';
import { hasPassed, sessionOf } from '../../../shared/session.ts';
import { fileNames, fileUnsure, fileWaits, watchNeeds } from '../data/fileState.ts';
import { callProgram } from '../lib/callProgram.ts';
import { changeSay, placeOf, startOrder, startWords } from '../lib/changes.ts';
import { eventDateLabel, fyLabel, fyOf } from '../lib/dates.ts';
import { shortName } from '../lib/due.ts';
import { isOver, statusLine } from '../lib/find.ts';
import { hasStages, nextWord } from '../lib/matters.ts';
import { bareName, waitCond, waitWords } from '../lib/prep.ts';
import {
  BASIS,
  canonicalKey,
  COND_FIELDS,
  COND_LABELS,
  deadlineInfo,
  deadlinePhrase,
  deadlineTile,
  exampleConditions,
  freshEvents,
  gapNote,
  hitsOf,
  isSavable,
  jgrantKey,
  namedCondition,
  nearCondition,
  noAudNote,
  programKey,
  readCond,
  readsNothing,
  STANDS_MAX,
  saysNothing,
  standPhrase,
  stoppedNote,
  stoppedRecord,
  summarizeWatch,
  swapOf,
  type Condition,
  type DeadlineTile,
  type WatchState,
  type WatchSummary,
  wordMissMoreText,
  wordMissesOf,
  wordMissText,
  wordMissWholeText,
  wordLines,
  wordSets
} from '../lib/watch.ts';
import { wordMissDropAllName, wordMissDropName } from '../lib/standText.ts';
import { BAND_ANSWER, bandState, unreadText } from '../lib/watchRow.ts';
import type { Change, Matter, OpenPoint, Program, SourceLink } from '../types.ts';
// AIが整理した点に添える「（AIが整理）」（画面の札・段階の線の札と同じ定数から作ったもの）
import { AI_ARRANGED_TEXT, AI_MARK_TEXT } from '../lib/aiMark.ts';
import { eventAi, isStopped, matterAiTitle, matterCall, matterStageWord, matterStop, noStageText, safeLinks, stepLabel, twinOf, type CallState } from '../lib/updates.ts';
import { argText } from '../state/route.ts';
import { retryAct } from './actions.ts';
import { oldOf, oldRecord, REST, stageNow, statusNow } from './asOf.ts';
import { budgetAsk, budgetSaid, yearDigits, yearName, yearsSaid, type BudgetSaid } from './asks.ts';
import { changeSaid } from './changeSaid.ts';
import { nearAsk, nearDues } from './dues.ts';
import type { ChatContext, ChatReply, ReplyAction } from './types.ts';

const WHEN_NEW = /出たら|でたら|始まったら|発表されたら|公表されたら|発表になったら|公開されたら/;
const WHEN_SET = /決まったら|きまったら|分かったら|わかったら|進んだら|動いたら|動きがあったら|成立したら|(?<!(?:審査|申請|試験)[がに])通ったら|通過したら|可決(?:され|し)たら|決定(?:され|し)たら|施行されたら|変わったら|変更されたら|改正されたら|再開したら|再開されたら/;

/** いま見ているもののことだけを言った頼み（「この法案」「いま見てる案件」「こっち」「この件の続き」「この採決の結果」）。何も開いていなければ、題のことば（「こ」）の待ち受けにはしない */
const POINTING =
  /^(?:(?:こ|そ|あ)れ(?:と同じ(?:もの|の|法律?案?|案件))?|[こそ]っち|[こそ]ちら|もう(?:片方|一方|[1一]つ)(?:の(?:ほう|方|もの|法律?案|案件))?|(?:[こそあ]の|[こそ]っちの|[こそ]ちらの|表示中の|(?:いま|今)?(?:開いて|見て|表示して)い?る)(?:もの|の|やつ|法律?案?|議?案件?|件|補助金|制度|動き|項目|予算|ほう|方|ページ|画面|話|ニュース|記事|発表|審議|採決|投票|委員会|会議)?(?:の?(?:続き|つづき|続報|その後|結果|結論|行方|ゆくえ))?)$/;
/** 名前のかわりの、制度や回の言い方（「次の公募」「この補助金」「この制度の次の募集」）。何も開いていなければ、何のことか分からない */
const TURN =
  /^(?:(?:(?:この|その|こちらの?)(?:制度|補助金|助成金|支援金|給付金?|手当)|これ|それ)(?:の(?:次回?|今度)の(?:公募|募集|受付|回))?|(?:次回?|今度)(?:の(?:公募|募集|受付|回|もの|やつ))?)$/;
/** 「この件」「それ」「いま見てる法案」など、名前のかわりの言い方 */
const vague = (s: string): boolean => !s || /^(これ|この|それ|その|あれ)/.test(s) || (!s.startsWith('もう') && POINTING.test(s));
/** 決まっていない点の短い名前。段階の線の札と同じ名前（s）を使い、無ければ問いのかっこの前（「規模（総額）」→「規模」） */
export const ptName = (o: Pick<OpenPoint, 'q' | 's'>): string => o.s?.trim() || (o.q.split(/[（(]/)[0] ?? o.q);

/** 問いの中の、意味のある語（「介護報酬・障害福祉報酬の改定」→「介護報酬」「障害福祉報酬」）。3文字以上で、ありふれたことばと、たずねることばの終わり（「どこまでの規模にするか」の「するか」）は除く */
const pointWords = (q: string): string[] =>
  q
    .normalize('NFKC')
    .split(/[（）()「」、・のをはがにとやへでなど\s]+/)
    .filter(w => w.length >= 3 && !w.endsWith('か') && !GENERIC.test(w));

/**
 * 質問が、その決まっていない点の名前を言っているか。
 * 札の短い名前（「燃料油」「日程」）、問いのかっこの前（「規模」）、問いの中の意味のある語（「介護報酬」）のどれかが入っていればよい
 */
export function mentionsPoint(question: string, o: Pick<OpenPoint, 'q' | 's'>): boolean {
  // 「小規模事業者」の「規模」は、点の名前（「規模（総額）」）ではない
  const q = question.normalize('NFKC').replace(/[大中小]規模/g, '');
  const names = [o.s?.trim() ?? '', o.q.split(/[（(]/)[0]?.trim() ?? '', ...pointWords(o.q)].map(x => x.normalize('NFKC'));
  const point = o.q.normalize('NFKC');
  // 2文字の名前（「日程」「規模」「中身」「総額」）は、何のものかを別に言っていれば（「選挙の日程」「給付金の中身」）、この点のことではない
  const other = (n: string): boolean => {
    const whose = n.length > 2 ? '' : (/([\p{Script=Han}\p{Script=Katakana}ー\w]+)の?$/u.exec(q.slice(0, Math.max(0, q.indexOf(n))))?.[1] ?? '');
    return !!whose && !/予算|年度|補正/.test(whose) && !(whose.length >= 3 && point.includes(whose)) && !point.includes(`${whose}の${n}`);
  };
  // 種類のことばだけの名前（「支援金」）は、語のはじめにあるときだけ（「就学支援金」は、ちがう名前）
  return names.some(n => n.length >= 2 && !other(n) && (n.replace(PROG_KIND, '') ? q.includes(n) : new RegExp(`(?<![\\p{L}\\p{N}])${n}|[のはがをに]${n}`, 'u').test(q)));
}

/**
 * a の from から to までと t とで、続けて同じ文字の並びの長さ。並びは、名前の言い方の語のはじめの字（heads が true の字）から始まるものだけ数える
 * （語の途中から始まる並び：「少子化対策」と「温暖化対策」の「化対策」、「民法改正案」と「外為法改正」の「法改正」、
 * 「高齢者給付金」と「感染者給付金」の「者給付金」は数えない）。all は、いちばん長いもの。
 * named は、そのうち、名前の字（mask が true の字）を2字以上ふくむものの、いちばん長いもの（無ければ0）
 */
function runs(a: string, from: number, to: number, t: string, mask: readonly boolean[], heads: readonly boolean[]): { all: number; named: number } {
  let all = 0;
  let named = 0;
  for (let i = from; i < to; i++) {
    if (!heads[i]) continue;
    for (let j = 0; j < t.length; j++) {
      let k = 0;
      let m = 0;
      while (i + k < to && j + k < t.length && a[i + k] === t[j + k]) {
        if (mask[i + k]) m++;
        k++;
      }
      if (k > all) all = k;
      if (m >= 2 && k > named) named = k;
    }
  }
  return { all, named };
}

/** 名前の言い方を区切る助詞など（「商法の改正案」→「商法」「改正案」） */
const NAME_SEP = /及び|並びに|について|に関する|[のはがをにとやへで、・]/g;
/** それだけでは、どの案件か決められないことば */
const GENERIC = /^(法律|法案|法律案|改正|改正案|改正法|一部|予算|予算案|補助金|助成金|制度|措置|案件|案|件|政府|国会)$/;
/**
 * 語の終わりの、種類のことば。待ち受けの読み方（readCond）は「補助金」「助成金」を種類として語から外すが、
 * 「給付金」「手当」は語の中に残す（「高齢者給付金」「児童扶養手当」）。名前の字からは外す
 */
const KIND_TAIL = /(給付金|手当)$/;

/** だれが・いつ・どこに出したかを言うことば（「参議院議員が出した」「内閣が決めた」「今の国会に」「12月4日に」）と、頼むわけ（「気になっているので」）、どの改正の題にもある「一部を改正する」。案件の名前ではない */
const NO_NAME =
  /一部を改正する(?:等の)?(?:法律案?)?|気にな(?:る|って|り)|(?:衆議院|参議院|衆院|参院)(?:の?(?:与党|野党))?(?:の?議員)?(?:ら|たち|有志)?(?=[がのはをにへで、]|から|による|提出)|(?:内閣|政府)(?=[がのはに、]|から|による|提出|案)|閣議決定(?:し|され)た|(?:(?:今|いま|今度|この|先)の?)?国会(?=[にでの、])|\d+月\d+日(?:\([日月火水木金土]\))?/g;

/**
 * 名前の言い方の字の読み。待ち受けの条件の読み方（readCond）が、ことばとして残した語だけを見る（どこを読むかは readCond の決まりのまま。ここで書き直さない）。
 *   mask：名前の字（true）。readCond が残した語の字のうち、ありふれたことば（GENERIC）の語と、語の終わりの種類のことば（KIND_TAIL）を除いたもの。
 *         種類・対象・地域・添えことばとして読んだ字（「AIの補助金」の「の補助金」、「中小企業の支援」の「中小企業の」）は、名前の字にしない。
 *         「外国出願補助金」は、readCond が「補助金」を種類として外して「外国出願」を残すので、名前の字は「外国出願」。
 *         「B型肝炎ウイルス感染者給付金」は「給付金」が語の中に残るが、語の終わりの種類のことばなので、名前の字は「B型肝炎ウイルス感染者」
 *   heads：語のはじめの字（true。ありふれたことばの語も入れる）。題と重なる並びは、ここから始まるものだけ数える（runs）
 */
function nameMask(b: string): { mask: boolean[]; heads: boolean[] } {
  const mask = new Array<boolean>(b.length).fill(false);
  const heads = new Array<boolean>(b.length).fill(false);
  const up = b.toUpperCase();
  // 大文字にすると字の数が変わるもの（「ß」など）は、字の場所が合わないので、どの字も名前の字で語のはじめとみなす（これまでの見方）
  if (up.length !== b.length) return { mask: mask.fill(true), heads: heads.fill(true) };
  for (const w of readCond(b).words) {
    const f = w.normalize('NFKC').toUpperCase().replace(/\s/g, '');
    if (!f) continue;
    const name = f.replace(KIND_TAIL, '');
    for (let i = up.indexOf(f); i >= 0; i = up.indexOf(f, i + 1)) {
      heads[i] = true;
      if (name.length >= 2 && !GENERIC.test(f)) mask.fill(true, i, i + name.length);
    }
  }
  for (const m of b.matchAll(NO_NAME)) mask.fill(false, m.index, m.index + m[0].length);
  // 年度は、ほかに名前の字があれば、名前の字にしない（「令和9年度の税制改正」は、年度が同じだけの「令和9年度予算」のことではない）
  const year = /予算/.test(b) ? null : /(?:令和\d+|20\d\d)年度?/.exec(up);
  if (year) {
    const rest = mask.map((x, i) => x && (i < year.index || i >= year.index + year[0].length));
    if (rest.some(Boolean)) return { mask: rest, heads };
  }
  return { mask, heads };
}

/**
 * 質問の中の名前が、案件の題にどれだけ似ているか（文字の数）を、題ごとに返す。名前の言い方（body）の読み（nameMask）は1回だけ。
 * 続けて同じ文字の並びの長さと、名前を区切った語ごとの重なりの合計の、大きいほう。どちらも、語のはじめの字から始まる並びだけを数え、
 * 名前の字（nameMask）が2字以上重なるときだけ数える。種類やありふれたことばだけの重なり（「AIの補助金」と「…外国出願補助金」の「補助金」、
 * 「子育ての給付」と「B型肝炎の給付金…」の「の給付」、「AIの法律」と「…の法律」）では、どの案件とも決めない（待ち受けの条件として読む）。
 * 語ごとの合計には、名前の字が重なる語があれば、ありふれたことばの重なりも足す
 * （「商法の改正案」は「商法及び国際海上物品運送法の一部を改正する法律案」に、「商法」2文字＋「改正」2文字で似ている）。
 * 名前の言い方が「の」などで区切れていれば（「子育ての支援」「中小企業の支援」「AIの見直し」）、はじめの語（話題。対象として読んだ
 * 「中小企業」も）の、はじめから半分より多い字が題に無い案件とは、似ていないとする（後ろの語「支援」「見直し」だけでは決めない）
 */
export function nameScorer(body: string): (title: string) => number {
  const b = body.normalize('NFKC').replace(/\s/g, '');
  const { mask, heads } = nameMask(b);
  // 名前を区切った語の、はじめと終わり。区切りのすぐあとも、語のはじめ（readCond が読まなかった語の重なりも、語のはじめから数える）
  const segs: [number, number][] = [];
  let from = 0;
  for (const s of b.matchAll(NAME_SEP)) {
    segs.push([from, s.index]);
    from = s.index + s[0].length;
  }
  segs.push([from, b.length]);
  for (const [s, e] of segs) if (e > s) heads[s] = true;
  // 話題：区切りが1つ以上あるときの、はじめの語（2字以上）の、はじめから半分より多い字（2字以上）。
  // 「電気代の支援」は「電気」が「冬の電気・ガス料金の支援…」と重なれば話題が重なったとし、「労働基準法の改正案」は「労働」だけが
  // 「労働安全衛生法…」と重なっても、そうしない（「労働基」まで要る）
  const [first] = segs;
  const topicLen = first ? first[1] - first[0] : 0;
  const topic = segs.length > 1 && first && topicLen >= 2 ? b.slice(first[0], first[0] + Math.max(2, Math.floor(topicLen / 2) + 1)) : '';
  return title => {
    const t = title.normalize('NFKC').replace(/\s/g, '');
    if (topic && !t.toUpperCase().includes(topic.toUpperCase())) return 0;
    let parts = 0;
    let distinct = false;
    for (const [s, e] of segs) {
      if (e - s < 2) continue;
      const n = runs(b, s, e, t, mask, heads);
      if (n.all < 2) continue;
      parts += n.all;
      if (n.named) distinct = true;
    }
    return Math.max(runs(b, 0, b.length, t, mask, heads).named, distinct ? parts : 0);
  };
}

function summaryOf(ctx: ChatContext): WatchSummary {
  const { model, state, today } = ctx;
  return summarizeWatch(state.watch, model.watchIndex, model, today);
}

const isWatched = (ctx: ChatContext, id: string): boolean => ctx.state.watch.matters.some(m => m.id === id);

/**
 * 案件のファイル（matters.json）が、まだ届いていない（waiting）・読めなかった（failed）か（data/fileState.ts）。
 * そのあいだ、案件の一覧は空で、案件は動き1件だけの代わり（data/model.ts）。その代わりを、案件のすべてとしては言わない
 */
const mattersLate = (ctx: ChatContext): 'waiting' | 'failed' | null => fileUnsure(ctx.model.data, 'matters');

/** 受付中の補助金（Jグランツの一覧）が、まだ届いていない・読めなかったか */
const grantsLate = (ctx: ChatContext): 'waiting' | 'failed' | null => fileUnsure(ctx.model.data, 'jgrants');

/** 読めなかったときの答えの終わりの1文（答えの下に、そのファイルだけを読み直すボタン：retryAct） */
const RETRY_LINE = '下のボタンで、もう一度読み込めます。';

/** 案件のファイルを待っている・読めなかったときの、その案件の中身についての1行 */
const LATER_CONTENT = {
  waiting: 'この案件のほかの動き、まだ決まっていないこと、次の節目は、法案と予算の案件を読み込んでから分かります（読み込んでいます…）。',
  failed: `法案と予算の案件を読み込めなかったので、この案件のほかの動き、まだ決まっていないこと、次の節目は分かりません。${RETRY_LINE}`
} as const;

/** 受付中の補助金を待っている・読めなかったときの1行（待ち受けに合うものの数に、まだ入っていない） */
const LATER_GRANTS = {
  waiting: '受付中の補助金（Jグランツ）は、まだ読み込んでいるところなので、合うかどうかを見ていません。',
  failed: `受付中の補助金（Jグランツ）は読み込めなかったので、合うかどうかを見ていません。${RETRY_LINE}`
} as const;

/**
 * このタブの中だけにあるか（ウォッチがこのブラウザーに保存できていなくて、保存されているウォッチにはない。ChatContext の storedWatch）。
 * has は、そのウォッチにあるかを見る。保存できていれば false（components/WatchBits.tsx の useWatchKept と同じ見方）
 */
const onlyHere = (ctx: ChatContext, has: (w: WatchState) => boolean): boolean => !!ctx.storedWatch && has(ctx.state.watch) && !has(ctx.storedWatch);

/**
 * 「この件」と聞かれたときの相手：「政策の動き」で開いている項目の案件、ウォッチの画面でアドレスが指している案件（#watch/案件。
 * ウォッチの案件の「その後は？」は、AIが書いた題を聞いた文に引かないので、その案件を指してウォッチの画面を開いてから（store.showMatter）「この件」で聞く）
 */
export function ctxMatter(ctx: ChatContext): Matter | null {
  const { state, model } = ctx;
  if (state.view === 'updates' && state.openUp) return model.matterOf(model.matterIdOf(state.openUp));
  return state.view === 'watch' && state.arg ? model.matterOf(argText(state.arg)) : null;
}

/**
 * 題だけを載せている法案か（何が変わるかを、まだ書いていないもの。前の国会から引き継がれた案など）。記録にあるのは、出した人と審議の状況だけなので、
 * 名前が似ているだけのときは、中身のある答えを先にする（chat/local.ts の localAnswer）
 */
export const titleOnly = (m: Matter, { model }: ChatContext): boolean =>
  m.origin === 'bill' &&
  m.updateIds.every(id => {
    const u = model.upById.get(id);
    return !u?.changes?.length && !u?.qa;
  });

/** 名前からさがす先：ウォッチ中の案件、案件の一覧、まだどの案件にも入っていない段階の付いた動き（1件だけの案件として）の順。わきに置く案件（aside）は除く */
function matterPool({ model, state, aside }: ChatContext): Matter[] {
  const watched = state.watch.matters.map(w => model.matterOf(w.id)).filter((m): m is Matter => !!m);
  const listed = new Set([...watched, ...model.matters].map(m => m.id));
  const staged = model.updates
    .filter(u => u.stage && !u.noise && !listed.has(model.matterIdOf(u.id)))
    .map(u => model.matterOf(u.id))
    .filter((m): m is Matter => !!m);
  return [...watched, ...model.matters.filter(m => !watched.some(w => w.id === m.id)), ...staged].filter(m => !aside?.has(m.id));
}

/** 案件の題と、その案件の動きの題 */
const titlesOf = (m: Matter, { model }: ChatContext): string[] => [m.title, ...m.updateIds.map(id => model.upById.get(id)?.title ?? '')].filter(Boolean);

/**
 * 似ている度合いが least 文字に届く、いちばん似ている案件。無ければ null。同じ度合いなら、prefer に合うほう、それも同じなら先にあるほう
 */
function closest(ms: readonly Matter[], likeness: (m: Matter) => number, least: number, prefer: (m: Matter) => boolean = () => false): Matter | null {
  let best: Matter | null = null;
  let score = least - 1;
  for (const m of ms) {
    const n = likeness(m);
    if (n > score || (best && n === score && prefer(m) && !prefer(best))) {
      score = n;
      best = m;
    }
  }
  return best;
}

/** 似た名前だけで案件を決めてよい、いちばん小さい度合い（文字の数） */
const LIKE_MIN = 3;

/** 題の終わりの「…に関する法律案」「…の法案」「…法律」のちがいと、区切りの字を除いて、題をくらべる形 */
const wholeKey = (s: string): string =>
  nameKey(s)
    .replace(/[「」『』、。・]/g, '')
    .replace(/法(?:律?案|律)/g, '法')
    .replace(/(?:に関する|の)法$/, '法');
/** 名前（body）が、その案件の題を、はじめから終わりまで（終わりを略していても、4分の3より多く）言っているか */
const saysTitle = (body: string, m: Matter, ctx: ChatContext): boolean => {
  const b = wholeKey(body);
  return titlesOf(m, ctx)
    .map(wholeKey)
    .some(t => b.includes(t) || (t.includes(b) && b.length > t.length * 0.75));
};

/**
 * 審議が止まった案件（lib/updates.ts の matterStop）で、名前が似ているだけのもの。題を言われたもの・開いているもの・ウォッチ中のものは、ちがう。
 * 題が同じ、止まっていない案件があるときも、ちがう（どちらのことかは pickTwin で決める）。ただし、その題が似ているときだけ：「国籍の法律案」は、人が書いた題に
 * 「国籍」のある公職選挙法の改正案のことで、題の同じ、ほかの公職選挙法の改正案のことではない。
 * 似た名前の、動いている案件や成立した法律があれば、そちらを先に（「消費税の法案は、その後どうなった？」に、成立した法律があるのに、止まった法案で答えない）
 */
const onlyLike = (m: Matter, body: string, ctx: ChatContext): boolean =>
  !!matterStop(m) && !isWatched(ctx, m.id) && ctxMatter(ctx)?.id !== m.id && !saysTitle(body, m, ctx) && twinsOf(m, ctx).every(t => !!matterStop(t) || likenessTo(body, ctx)(t) < LIKE_MIN);

/** 題が、名前のはじめの語から始まる法案・法律か（「児童扶養手当の法案」は、「特別児童扶養手当等…」より「児童扶養手当法…」のこと） */
const startsWith = (body: string, ctx: ChatContext): ((m: Matter) => boolean) => {
  const [first = ''] = nameKey(body).split(NAME_SEP);
  return m => first.length >= 2 && billLike(m, ctx) && nameKey(m.title).startsWith(first);
};

/**
 * 名前（またはかぎかっこの題）から案件をさがす。似ている度合いが min 文字に届かなければ null。さがす先と、同じ度合いのときの順は matterPool。
 * 名前が似ているだけの、審議が止まった案件（onlyLike）は、ほかに似た名前の法案・法律（billLike。LIKE_MIN から）が無いときだけ。
 * ウォッチ中の止まった案件も、似た名前の、止まっていない案件を一緒にウォッチしていれば、同じ（止まっていないほうで答える）。
 * keep は、名前（body）でさがす案件をしぼるとき（billSaidBy・kindOnly）
 */
function pickMatter(body: string, quoted: string | undefined, min: number, ctx: ChatContext, keep: (m: Matter) => boolean = () => true): Matter | null {
  const { model } = ctx;
  const all = matterPool(ctx);
  if (quoted) {
    const exact = all.find(m => titlesOf(m, ctx).includes(quoted));
    if (exact) return exact;
    const u = model.updates.find(x => x.title === quoted);
    if (u) return model.matterOf(model.matterIdOf(u.id));
  }
  if (!body) return null;
  const likeness = likenessTo(body, ctx);
  const kept = all.filter(keep);
  const best = closest(kept, likeness, min, startsWith(body, ctx));
  if (!best || !matterStop(best) || ctxMatter(ctx)?.id === best.id || saysTitle(body, best, ctx)) return best;
  const both = !onlyLike(best, body, ctx);
  return closest(
    kept.filter(m => billLike(m, ctx) && (both ? !matterStop(m) && isWatched(ctx, m.id) : !onlyLike(m, body, ctx))),
    likeness,
    LIKE_MIN
  ) ?? best;
}

/** 話題のことばをさがす題：「…を受けられる環境の整備を図るための…」の「環境」は、環境問題のことではないので除く */
export const topicTitle = (title: string): string => title.replace(/(?<=[るたい])環境(?=の整備|を整)/g, '');

/** 名前（body）が、案件の題（か、その動きの題）にどれだけ似ているか（nameScorer）。年の数は、どちらも算用数字にそろえる（国会の題は「令和八年度」。質問は、かぎかっこがあれば、書かれたまま届く） */
function likenessTo(body: string, ctx: ChatContext): (m: Matter) => number {
  const scoreOf = nameScorer(yearDigits(body));
  return m => Math.max(...titlesOf(m, ctx).map(t => scoreOf(topicTitle(yearDigits(t)))));
}

/** 法案として聞かれたときに答えてよい案件：国会の議案（whoOf・origin）、予算、題が「…法律案」の動き。省令の意見募集・会議の発表などは、ちがう */
const billLike = (m: Matter, ctx: ChatContext): boolean => isBill(m, ctx) || m.origin === 'bill' || m.type === 'budget' || /法律?案$/.test(m.title);
/** 「医療の法案をウォッチして」のように、題を引かずに法案と言って聞かれたら、似た名前からえらぶのは法案だけ（billLike） */
const billsOnly = (name: string, quoted: string | undefined, ctx: ChatContext): ((m: Matter) => boolean) | undefined =>
  !quoted && /法律?案/.test(name) ? m => billLike(m, ctx) : undefined;
/**
 * 名前が似ているだけでは、えらばない案件（題を引かれたら、えらぶ）：
 *   ・市区町村のシステムの標準を定める意見募集（「児童手当システムに関して…機能要件の標準…」）は、「システム」「省令」「意見募集」などと言われたときだけ。「児童手当」「生活保護」は、制度のこと
 *   ・制度の名前に何かを付けた名前（「児童手当の改正」「高額療養費の見直し」）なら、その制度の名前を題に持つものだけ
 *   ・府省の名前（「厚生労働省」）・「〜化」（「デジタル化」）だけを言われたら、それを題に持つものだけ（「厚生労働大臣が定める手数料…」「デジタルガバナンス…」は、ちがう）
 */
const otherName = (name: string, m: Matter, prog: string): boolean =>
  (!!prog && !progKey(m.title).includes(prog)) ||
  (/システムに関(?:して.{2,30}定める機能要件|する標準)/.test(m.title) && !/システム|省令|告示|意見|パブ/.test(name)) || (/^[^の]+[省庁化]$/.test(name) && !nameKey(m.title).includes(nameKey(name)));
/**
 * 「その後どうなった？」で、えらんでよい案件：法案と言われたら法案だけ（billsOnly）、補助金・助成金と言われたら、題に補助や公募（意見の公募は、ちがう）の
 * ことばがあるものだけ（「デジタル化補助金」に「デジタルガバナンス・コード…の意見公募」を、えらばない）。似ているだけの、ちがう名前のもの（otherName）は、えらばない
 */
const kindOnly = (name: string, quoted: string | undefined, ctx: ChatContext): ((m: Matter) => boolean) | undefined => {
  if (quoted) return undefined;
  const bills = billsOnly(name, quoted, ctx);
  const grant = /(?:補助|助成)金(?:20\d\d(?:年度?)?)?$/.test(name.normalize('NFKC'));
  const prog = progStart(name, ctx);
  return m => !otherName(name, m, prog) && (bills?.(m) ?? (!grant || titlesOf(m, ctx).some(t => /補助|助成|交付金|(?<!意見)公募/.test(t))));
};
/** 受付が終わった公募で、名前が似ているだけのもの。もう動かないので、ウォッチには足さない（審議が止まった案件の onlyLike と同じ） */
const closedLike = (m: Matter, body: string, ctx: ChatContext): boolean => {
  const call = callOf(m, ctx);
  return call?.kind === 'call' && call.phase === 'closed' && !isWatched(ctx, m.id) && ctxMatter(ctx)?.id !== m.id && !saysTitle(body, m, ctx);
};
/** いま開いているか、ウォッチしている案件か */
export const atHand = (m: Matter, ctx: ChatContext): boolean => isWatched(ctx, m.id) || ctxMatter(ctx)?.id === m.id;
/** 題だけの法案（titleOnly）で、開いても、ウォッチしてもいないもの：ほかに中身のある答えがあれば、それを先にしてよい */
export const thinBill = (m: Matter, ctx: ChatContext): boolean => titleOnly(m, ctx) && !atHand(m, ctx);
/** 開いても、ウォッチしてもいない法案で、名前が似ているだけのものか。題・題のはじめのことば（startsWith）・題にある法律の名前を言われたものは、ちがう */
const nameLike = (m: Matter, body: string, ctx: ChatContext): boolean => {
  const law = /^.+?法(?![案律])/.exec(nameKey(body))?.[0];
  return m.origin === 'bill' && !atHand(m, ctx) && !saysTitle(body, m, ctx) && !startsWith(body, ctx)(m) && !(law && nameKey(m.title).includes(law));
};
/** そのうち、題だけの法案（titleOnly）か */
const thinLike = (m: Matter, body: string, ctx: ChatContext): boolean => titleOnly(m, ctx) && nameLike(m, body, ctx);
/**
 * 制度の名前に何かを付けた頼み（「高額療養費の見直しが決まったら教えて」）で、その名前が題にあるだけの法案（nameLike）。制度は、その案のとおりに
 * 変わるとは限らないので、ウォッチには足さない（ことばの待ち受けにして、似た名前の案件として添える：stoppedLike）。「…の法案をウォッチして」なら、足す
 */
const onProgram = (m: Matter, name: string, ctx: ChatContext): boolean => !/法律?案/.test(name) && !!progStart(name, ctx) && nameLike(m, name, ctx);
/**
 * 前の国会までに成立した法律で、開いても、ウォッチしてもいないもの。公布のあとの動きは、記録に入らないので、「医療の法案をウォッチして」「所得税をウォッチして」のような、
 * これから出るものを待つ頼みでは、えらばない（題を言われたら、えらぶ）。会期の記録が無ければ、どれも当たらない
 */
function doneLaw(m: Matter, ctx: ChatContext): boolean {
  if (m.origin !== 'bill' || !hasPassed(m) || atHand(m, ctx)) return false;
  const { sessions } = ctx.model.data.matters;
  const now = Math.max(0, ...(sessions ?? []).filter(s => s.from <= ctx.today).map(s => s.no));
  return (sessionOf(m, sessions) ?? now) < now;
}
/** ウォッチに足す頼みの名前（name）で、えらんでよいか：前の国会までにできた法律（doneLaw）は、題を言われたときだけ */
const notDone = (name: string, ctx: ChatContext): ((m: Matter) => boolean) => m => !doneLaw(m, ctx) || saysTitle(name, m, ctx);
/** ウォッチに足す頼みで、えらんでよい案件：kindOnly のうち、受付が終わった公募（closedLike）・制度の名前があるだけの法案（onProgram）・前の国会までにできた法律（doneLaw）でないもの */
const watchOnly = (name: string, quoted: string | undefined, ctx: ChatContext): ((m: Matter) => boolean) | undefined => {
  const kind = kindOnly(name, quoted, ctx);
  const open = notDone(name, ctx);
  return kind && (m => kind(m) && !closedLike(m, name, ctx) && !onProgram(m, name, ctx) && open(m));
};

/** 答えに添える、似た名前のほかの案件の1行。かっこの中は、いまの段階（stepNote） */
const similarLine = (m: Matter, ctx: ChatContext): string => `似た名前の案件に、${quotedTitle(m, ctx)}${stepBeside(m, ctx)}があります。`;

/**
 * 名前（body）から決めた案件 m の答えに添える行（0か1つ）：m の審議が止まっていれば、似た名前の、止まっていない案件。
 * 止まっていなければ、名前がもっと似ているのに、審議が止まったのでえらばなかった案件（pickMatter）
 */
function alsoLike(m: Matter, body: string, ctx: ChatContext): string[] {
  // 出し手のことば（「参議院議員提出の」）は、名前ではない（billSaidBy と同じに除く）。言っていれば、えらばなかったほうの案件は言わない
  const key = nameKey(body);
  const bare = ['衆議院', '参議院', '内閣'].reduce((s, by) => s.replace(new RegExp(`^${submitWords(by)}[の、]{0,2}`), ''), key);
  const stopped = !!matterStop(m);
  if (!bare || (!stopped && bare !== key)) return [];
  const likeness = likenessTo(bare, ctx);
  const other = closest(
    matterPool(ctx).filter(x => !!matterStop(x) !== stopped && billLike(x, ctx) && nameKey(x.title) !== nameKey(m.title)),
    likeness,
    stopped ? LIKE_MIN : Math.max(LIKE_MIN, likeness(m) + 1)
  );
  return other ? [similarLine(other, ctx)] : [];
}

/**
 * ウォッチに足したのに、このブラウザーに保存できなかったとき（答えの unstored）に、知らせる約束のかわりに言う文。
 * 答えの下には「ファイルに保存」が出る（components/Dock.tsx）
 */
export const NOT_STORED = 'ただし、このブラウザーに保存できませんでした。このタブをとじると消えます。';

const sourceOf = (m: Matter): string | undefined => (m.links.length ? `出典：${m.links.map(l => l.name).join('、')}` : undefined);
/** 案件の一次情報のリンク（https だけ。4件まで） */
const linksOf = (m: Matter): SourceLink[] | undefined => {
  const ls = safeLinks(m.links).slice(0, 4).map(l => ({ name: l.name, url: l.url }));
  return ls.length ? ls : undefined;
};

/** 案件の題（題をAIが書いた動きから写した案件には、ウォッチの行の札と同じ［AI要約］の印を前に） */
const quotedTitle = (m: Matter, ctx: ChatContext): string => `${matterAiTitle(m, ctx.model.upById) ? AI_MARK_TEXT : ''}「${m.title}」`;
/** 案件の題。同じ題の法案がほかにもあれば、議案の番号も（「「政治資金規正法の…法律案」（第221回国会・衆議院14号）」） */
const titleOf = (m: Matter, ctx: ChatContext): string => `${quotedTitle(m, ctx)}${ctx.model.twinNo(m.id) && `（${ctx.model.twinNo(m.id)}）`}`;
/** 並べる行の、題のあとのかっこ：いまの段階（stepNote）。同じ題の法案がほかにもあれば、議案の番号も（「（第221回国会・衆議院14号。衆議院で継続審議）」） */
const stepBeside = (m: Matter, ctx: ChatContext): string => `（${[ctx.model.twinNo(m.id), stepNote(m, ctx)].filter(Boolean).join('。')}）`;
/** 案件の題と、いまの段階（番号は、並べる行のはじめに言う：chat/billNumber.ts） */
export const namedStep = (m: Matter, ctx: ChatContext): string => `${quotedTitle(m, ctx)}（${stepNote(m, ctx)}）`;
/** 締切の札の1行（「・題：12月15日まで（あと11日）」）。題が、AIが書いた動きの題なら、札（［AI要約］）を前に */
const deadlineLine = (d: DeadlineTile, today: string): string => `・${d.ai ? AI_MARK_TEXT : ''}${d.title}：${deadlinePhrase(d, today)}`;

/**
 * 案件のいまの段階が公募・意見募集なら、きょうの状態（lib/updates.ts の matterCall）。同じ公募の、人が確かめた制度に
 * 締切より前の手順の期限があれば、そのことも（政策の動き・ウォッチの行と同じ。lib/callProgram.ts）
 */
const callOf = (m: Matter, ctx: ChatContext): CallState | null => matterCall(m, ctx.model.upById, ctx.today, u => callProgram(u, ctx.model));

/**
 * 段階の無い案件（段階の情報の無い発表1件。lib/matters.ts の matterFromUpdate）について言う文：発表であることと、その日。
 * 段階は言わない（ウォッチの行の1文と同じことば）
 */
const noStageSentence = (m: Matter, ctx: ChatContext): string => noStageText(m, ctx.today);

/**
 * 案件のいまの段階を言う1文。公募・意見募集の段階は、きょうの状態と日付（callOf。
 * 締切を過ぎたら、終わったことと、その日）。それ以外と、締切の日付が分からないものは、画面と同じ、いまの段階のことば
 * （lib/updates.ts の matterStage：「政府案を編成中」「参議院で審議中」。公募は状態を言わない「公募」）。段階の無い案件は noStageSentence。
 * 載せている情報が古ければ「いまは」と言わず、いつまでの記録かを言う（chat/asOf.ts）
 */
const stepSentence = (m: Matter, ctx: ChatContext): string => {
  const call = callOf(m, ctx);
  if (call) return call.sentence;
  // 審議が止まった案件は、ウォッチの案件の「審議の状況」の欄と同じく、記録だけ（「12月14日に参議院で否決されました。いまの状況は「成立せず」です。」：lib/watch.ts の stoppedNote）
  const stop = hasStages(m) ? stoppedNote(m, ctx.today) : null;
  if (stop) return `${stop}。`.replace(/いまの状況は「([^」]*)」です。$/, (_, label: string) => statusNow(label, ctx, m));
  const word = matterStageWord(m, ctx.model.upById);
  return word ? stageNow(word, `いまは「${word}」の段階です。`, ctx, m) : noStageSentence(m, ctx);
};

/**
 * 同じ題の案件を見分ける、記録のことば：案件と同じIDの動きの発表元（国会の議案は出し手の「衆議院議員提出の法案」「参議院議員提出の法案」）か、
 * 案件の説明の1文目の出し手。分からなければ null
 */
const whoOf = (m: Matter, ctx: ChatContext): string | null => ctx.model.upById.get(m.id)?.ministry ?? /^(.+?提出の法案)です。/.exec(m.summary ?? '')?.[1] ?? null;

/** 国会の議案か（whoOf が「参議院議員提出の法案」「内閣提出の法案」） */
const isBill = (m: Matter, ctx: ChatContext): boolean => /提出の法案$/.test(whoOf(m, ctx) ?? '');
/** 出し手の院か内閣の名前（whoOf のはじめ。発表元が内閣府・内閣官房の発表も「内閣」）。ほかの発表元は null */
const houseOf = (m: Matter, ctx: ChatContext): string | null => /^(?:衆議院|参議院|内閣)/.exec(whoOf(m, ctx) ?? '')?.[0] ?? null;
/** 出し手（「参議院議員」「参議院の野党議員ら」「参議院議員有志」「参議院議員の○○さん」「参議院議員○○君外3名」「参議院の3会派」「内閣総理大臣」） */
const submitter = (by: string): string =>
  by === '内閣'
    ? `${by}(?:総理大臣)?`
    : `${by}の?(?:議員(?:の?[^|、。院をがでに]{1,10}?(?:さん|氏|君))?|[^|、。院をがでに]{1,6}?(?:議員|党|会派))(?:ら|たち|さん|の?有志)?(?:(?:外|ほか|の)?[0-9数]+[人名])?`;
/**
 * 聞いた文（題は「|」）の、議案の出し手のことば（by は houseOf）：「参議院議員提出の」「参議院の野党議員らが今国会に提出した」「参議院が出した」
 * 「参議院議員により提出された」「内閣が10月16日に閣議決定した」「内閣総理大臣が提出した」。国会に出したと言えば、だれの名前でも（「参議院の○○の会が提出した」）。
 * 院の名前だけ（「参議院の」「参議院で審議中の」「参議院に送られた」）は、法案がいまある院のことかもしれないので、出し手とは読まない
 */
const submitWords = (by: string): string => {
  const cabinet = by === '内閣';
  const who = submitter(by);
  const did = '(?:提出|発議|提案|立案|起草|上程|出[しさたて]|決定|(?<!と)決[めま]|まとめ|(?:作|つく)[っり成])';
  // 日付は、画面と同じ曜日付き（「10月22日（木）、国会に」）でも。nameKey が、全角のかっこを半角にそろえている
  const when = '、?(?:「?\\|」?[をが])?(?:(?:令和)?[0-9先今昨前年月日週]{1,12}(?:\\([日月火水木金土]\\))?[にの]?、?){0,2}(?:[衆参]議院[にへ])?[^|、。院をが]{0,12}?';
  const direct = `の?${did}|による|立法|(?=の?(?:ほう|方|法律?案|案)?の?「?\\|)`;
  // 「参議院の○○の会が提出した」（「参議院議員から修正案が出されている」「参議院議員選挙のあと野党が提出した」は、ちがう）
  const named = cabinet ? '' : `|${by}(?:議員(?!選)|の)[^|、。院をがでに]{1,20}?が${when}(?:提出|発議|提案|立案|起草|上程|出)[しす]`;
  return `(?:${who}(?:${direct}|(?:が|から|により|によって${cabinet ? '|で' : ''})${when}${did})${named}|${by}(?:(?:が|から)${when}${did}|の?(?:提出|発議)))[しさたれている]*`;
};
/** 出し手のことばと題のあいだの、いまある院・通った院のことば（「衆議院議員提出の、参議院で審議中の「…」」） */
const PLACE = '[衆参]議院[でにへを]';
/** 頼みごとのことば：ウォッチに足す頼み（「…をウォッチして」「…が成立したら教えて」「ウォッチに、…を足して」）と、「その後どうなった？」 */
const ASK_WATCH = `(?:${WHEN_SET.source}|(?:ウォッチ(?:し|[にへ](?:入れ|足し|追加し))|^[をも、]*(?:入れ|足し|追加し))(?:て(?!い(?!ただ)|る|あ)|たい))`;
const ASK_HOW = '(?:どうな|その後|続報)';
/** 頼みごとのあとで、まだほかの法案のことを言っている（「…をウォッチしたいのではなく、この法案を」） */
const ASK_MORE = /この|これ(?!から)|こちら|こっち|もう[一片1]|(?:では?|じゃ)な[いく]|ウォッチ|\|/;

/** 案件 m と、題が同じ（全角・半角と空白をそろえて同じ）、ほかの案件・段階の付いた動き（pickMatter がさがす先と同じ）。m が先 */
function twinsOf(m: Matter, ctx: ChatContext): Matter[] {
  const { model, state, aside } = ctx;
  const key = nameKey(m.title);
  const seen = new Set<string>();
  return [m, ...state.watch.matters.map(w => model.matterOf(w.id)), ...model.matters, ...model.updates.filter(u => u.stage && !u.noise).map(u => model.matterOf(model.matterIdOf(u.id)))]
    .filter((x): x is Matter => !!x && !seen.has(x.id) && !!seen.add(x.id))
    .filter(x => nameKey(x.title) === key && !aside?.has(x.id));
}

/**
 * 同じ件の知らせ（lib/updates.ts の twinOf。e-Gov の意見募集と、省庁の発表）を、1つに数える：並びの前にある案件と同じ件の知らせを除く。
 * 題も、いまの状態の文も同じなので、2つとして「どれのことか」と聞いても、読む人には見分けられない
 */
const oneCase = (ms: Matter[], { model }: ChatContext): Matter[] =>
  ms.filter((x, i) => {
    const u = model.upById.get(x.id);
    const twin = u && twinOf(u, model.upById);
    return !twin || !ms.slice(0, i).some(y => y.id === twin.item.id);
  });

/**
 * 名前から決めた案件 m と、題が同じ案件（twinsOf）から、聞かれた1つを決める。同じ法案を、衆議院と参議院の議員が、同じ題で出すことがある（衆法と参法）。順に、
 * 1. 題のすぐ前に出し手のことば（submitWords）を付けて言った法案（「参議院議員提出の「…」をウォッチして」）。ほかの院は、いまある院・通った院（PLACE）と
 *    してだけなら、言っていてもよい（「参議院で審議中の、衆議院議員提出の「…」」）。題から頼みごと（ask）までが、その法案だけのことを言うことば（TAIL_FILL）でないとき
 *    （「…「題」は否決されたので、この法案を」「…「題」は不要です」）と、出し手のことばの前で、もう頼み終えているとき（「この法案をウォッチして。…」）は、2 へ
 * 2. 開いている項目・アドレスの案件（ctxMatter）がそのどれかなら、それ
 * 3. 聞いた文が院か内閣を1つだけ言っていて、それが出し手のことばなら、その法案（発表は、発表元が内閣府・内閣官房のものを、「内閣」だけで決める）
 * 言われた出し手のものが2つ以上あれば（1つの国会に、衆議院議員が同じ題で2本出すことがある）、その中では決めず、その出し手のものだけを返す。
 * 題の中のことばは数えない。決まらなければ、同じ題の案件のすべて（m が先）。同じ件の知らせどうしなら（oneCase）、どちらでも同じ件なので、開いているもの、なければ m
 */
function pickTwin(m: Matter, q: string, ctx: ChatContext, ask = ASK_WATCH): Matter | Matter[] {
  const twins = twinsOf(m, ctx);
  if (twins.length < 2) return m;
  const rest = nameKey(q).split(nameKey(m.title)).join('|');
  /** 文が院か内閣を1つだけ言っていれば、その案件（はじめの1つと、そのすべて） */
  const only = (text: string): [Matter, ...Matter[]] | null => {
    const [one, ...more] = twins.filter(t => {
      const house = houseOf(t, ctx);
      return !!house && text.includes(house);
    });
    return one && more.every(t => isBill(t, ctx) && houseOf(t, ctx) === houseOf(one, ctx)) ? [one, ...more] : null;
  };
  /** 1つならそれ。2つ以上なら、開いているもの、なければ、そのすべて */
  const pick = (his: [Matter, ...Matter[]]): Matter | Matter[] => (his.length === 1 ? his[0] : (his.find(t => t.id === ctxMatter(ctx)?.id) ?? his));
  const by = (t: Matter): string => submitWords(houseOf(t, ctx)!);
  const near = only(rest.replace(new RegExp(PLACE, 'g'), ''));
  const hit = near && isBill(near[0], ctx) ? new RegExp(`^(.*?)${by(near[0])}(?:の?(?:(?:法律?|議|改正)?案|ほう|方))?の?、?(?:${PLACE}[^|、。]{0,10}?)?「?\\|」?(.*)$`).exec(rest) : null;
  /** 題のあと（tail）が、その法案だけのことの頼みか */
  const plain = (tail: string): boolean => {
    const at = /^と(?!いう)/.test(tail) ? null : new RegExp(`${ask}(.*)$`).exec(tail);
    return !!at && !ASK_MORE.test(at[1]!) && onlyName(tail.slice(0, at.index), '', TAIL_FILL);
  };
  if (near && hit && !new RegExp(`${ask}[^。?!]*[。?!]`).test(hit[1]!) && plain(hit[2]!)) return pick(near);
  const here = twins.find(t => t.id === ctxMatter(ctx)?.id);
  if (here) return here;
  const cases = oneCase(twins, ctx);
  if (cases.length < 2) return m;
  const one = only(rest);
  if (one && (!isBill(one[0], ctx) || new RegExp(by(one[0])).test(rest))) return pick(one);
  // 「「…」の参議院議員のほうをウォッチして」「「…」の内閣案は、その後どうなった？」（「参議院議員のほうは不要です」は、ちがう）
  const his = one && new RegExp(`${submitter(houseOf(one[0], ctx)!)}の?(?:ほう|方|法律?案|案)\\)?(.*)$`).exec(rest);
  return one && his && plain(his[1]!) ? pick(one) : cases;
}

/**
 * 題に無くても、法案の名前と頼み方に付くことば（「国籍法の改正法案」「消費税の税率を引き下げる話」「…のほうをウォッチしたい」「…の審議の状況」「…は、いま」）と、
 * 名前を区切る字（NAME_SEP）。どの法案のことかを変えることば（「以外」「別の」「不要」「対案」「修正案」「ではなく」）は、入れない（「…をウォッチしたいのではなく、」も）
 */
const FILL = `(?:と|っ?て)いう|題の|名前の|法律?案?|議?案件?|改正|一部|見直し|減税|特措|制度|措置|[件話等率]|する|こと|ほう|方|だけ|動き|審議中?|採決|議決|結果|状況|行方|日程|時期|内容|中身|いま|今|現在|最近|結局|って|も|${NAME_SEP.source}`;
const NAME_FILL = new RegExp(`^(?:${FILL}|ウォッチ(?:(?:し|[にへ](?:入れ|足し|追加し))(?:て|たい)(?!.*(?:では?|じゃ)な[いく]).*)?)`);
/**
 * 題のあとから頼みごとまでに付く、その法案だけのことを言うことば（FILL と、下の並び。はじめに合ったものを読む）。ここに無いことば（「は否決されたので」「はやめて」「じゃないほう」「と一緒に」）は、
 * ほかの法案の話に移るのかもしれないので、出し手だけでは決めない（pickTwin）
 */
const TAIL_FILL = new RegExp(
  `^(?:${[
    'なる|件?名の|\\([衆参閣]法\\)',
    // 前置き：「…なんですが、」「…が気になるので」「…に関心があるから」
    '(?:な[のん])?(?:です|だ)(?:が|けれ?ども?)|(?:気にな|(?:関心|興味)があ)(?:る|ってい?る)(?:ので|から)?',
    // 先に聞くこと：「…は成立した？」「…は？」
    '(?:(?:ちゃんと|もう|なぜ)?(?:成立|可決|否決|施行)(?:し|され)(?:まし)?た(?:の|[のん]です)?か?|成立する|は)\\?',
    // 途中の段階：「…が参議院で可決されて」「…が衆議院に送られたあと」「…が提出されてから」「…は、参議院では」。「否決されたあと」は、もう一方の院の法案のことかもしれないので、入れない
    '(?:[衆参]議院(?:で|を|[にへ]))?(?:(?:可決|採決|付託|提出|送付|通過|審議入り)(?:し|され)|送られ)(?:て(?:から)?|(?:まし)?た(?:あと|後|が))',
    '[衆参]議院(?:を通っ(?:て(?:から)?|た(?:あと|後))|での(?:審議|採決)|では?、?$)',
    // 何が決まったら・いつ・どうなったら：「…がいつ成立するのか」「…の対象品目」「…に何か」「…が無事」
    '(?:成立|可決|採決|施行)(?:する|される)?|公布|修正(?!案)|どうなるか|(?:どう)?か|ある|やつ|ページ|項目|始まる|[上下]がる|変わる|期間|開始|実施|適用|継続',
    'その後|今後|今?国会|本会議|委員会|対象(?:品目)?|財源|税率|扱い|見通し|進み方|日(?!程)|何か|新しい|いつ|もし',
    '無事|正式に|年内|ぜひ|すぐ|ずっと|忘れずに|引き続き|これから|今日から|あわせて|ついでに|(?:一緒|いっしょ)に',
    '念のため|とりあえず|一応|いちおう|やっぱり|ちゃんと|しっかり|先に|追加で|新しく|まとめて|毎日',
    FILL
  ].join('|')})`
);
/**
 * 出し手のことばを除いた残り（name）が、題（title）の法案の名前だけか：はじめから順に、題にあることば（2字以上の並び）か NAME_FILL だけで読めるか。
 * 「ではなく、衆議院議員提出の…」「もの以外の…」「…法案じゃないほう」「…法案の対案」「…は不要です。…」は、名前だけではない
 */
const onlyName = (name: string, title: string, fill = NAME_FILL): boolean => {
  for (let rest = name; rest; ) {
    let n = rest.length;
    while (n > 1 && !title.includes(rest.slice(0, n))) n--;
    if (n < 2) n = fill.exec(rest)?.[0].length ?? 0;
    if (!n) return false;
    rest = rest.slice(n);
  }
  return true;
};
/**
 * 名前のはじめに出し手のことばが付いていれば（「参議院議員提出の消費税の…法案」。聞き直しの案内 twinAsk のとおりに言うと、こうなる）、そのことばを除いた名前でさがし、
 * その出し手の法案だけを返す。題も出し手も同じ法案が2つ以上あれば、開いているもの、なければ、そのすべて。無ければ null（いつもの名前のさがし方で）。
 * 先に見るのは、出し手のことばの字（「内閣」「提出」）が、関係の無い項目の題に当たるから。名前が「…法案」「…改正案」なら、さがす先は、はじめからその出し手の法案だけ
 * （「参議院議員が提出した負担軽減の法案」に、内閣提出の、もっと似ている法案が当たらないように）。どの改正案の題にもある「一部を改正する」は、手がかりにしない。
 * ok は、えらんでよい案件（ウォッチに足す頼みでは、notDone）。かぎかっこの中が案件の題そのままなら、さがさない（題のあとの文も見る pickTwin で決める）。案件のファイルを待っている・読めなかったときも、動き1件だけの代わりで答えないように、さがさない
 */
function billSaidBy(name: string, quoted: string | undefined, min: number, ctx: ChatContext, ok: (m: Matter) => boolean = () => true): Matter | Matter[] | null {
  if (mattersLate(ctx) || (quoted && pickMatter('', quoted, min, ctx))) return null;
  const s = nameKey(name);
  for (const by of ['衆議院', '参議院', '内閣']) {
    const bare = s.replace(new RegExp(`^${submitWords(by)}[の、]{0,2}`), '');
    if (bare === s) continue;
    const his = (t: Matter): boolean => isBill(t, ctx) && houseOf(t, ctx) === by && ok(t);
    // 題をそのまま言っていれば、その題の法案（終わりの「法案」「法律案」「法律」のちがいは、同じとみなす）
    const full = (t: Matter): boolean => his(t) && bare.startsWith(nameKey(t.title).replace(/法(?:律?案|律)$/, '法')) && onlyName(bare, nameKey(t.title));
    const m = pickMatter(bare, undefined, min, ctx, full) ?? pickMatter(bare.replace('一部を改正する', ''), undefined, min, ctx, /(?:法律?|議|改正)案/.test(bare) ? his : undefined);
    const of = m && onlyName(bare, nameKey(m.title)) ? twinsOf(m, ctx).filter(his) : [];
    if (of.length) return of.find(t => t.id === ctxMatter(ctx)?.id) ?? (of.length > 1 ? of : of[0]!);
  }
  return null;
}

/**
 * 同じ題の案件が2つ以上あり、どれのことか決められないときの行：出し手（whoOf）と、いまの状態の1文（stepSentence）。出し手も同じ法案は、議案の番号も
 * （「衆議院議員提出の法案（第221回国会・衆議院1号）」）。古い記録の「そのあとの動きは、入っていません。」は、終わりに1回だけ
 */
function twinLines(ms: Matter[], ctx: ChatContext): string[] {
  const who = ms.map(m => whoOf(m, ctx) || titleOf(m, ctx));
  const named = (m: Matter, i: number): string => (isBill(m, ctx) && who.filter(w => w === who[i]).length > 1 ? `${who[i]}（${billNo(m.id)}）` : who[i]!);
  const lines = ms.map((m, i) => `・${named(m, i)}：${stepSentence(m, ctx)}`);
  return lines.some(l => l.endsWith(REST)) ? [...lines.map(l => (l.endsWith(REST) ? l.slice(0, -REST.length) : l)), REST] : lines;
}
/**
 * どれのことか、出し手を入れて聞き直してもらう1文（例は、その出し手のものが1つだけの案件から）。同じ出し手の法案が2つ以上あれば、出し手では決まらないので、
 * 番号でも（chat/billNumber.ts が読む）。法案でない、発表元も同じ案件なら、一覧で開いてもらう
 */
const twinAsk = (ms: Matter[], ctx: ChatContext): string => {
  const by = ms.map(m => houseOf(m, ctx));
  const alone = (m: Matter): boolean => !!houseOf(m, ctx) && by.filter(h => h === houseOf(m, ctx)).length === 1;
  // 番号を添えた行（twinLines）
  const same = ms.find(m => isBill(m, ctx) && billNo(m.id) && ms.some(x => x !== m && whoOf(x, ctx) === whoOf(m, ctx)));
  const one = alone(ms[0]!) ? ms[0]! : same && ms.find(alone);
  const eg = one && (isBill(one, ctx) ? whoOf(one, ctx)!.slice(0, -'法案'.length) : `${houseOf(one, ctx)}の`);
  const ways = [...(eg ? [`「${eg}」のように出し手を入れ`] : []), ...(same ? [`「${billNo(same.id)}」のように番号を入れ`] : [])];
  return ways.length ? `どれのことか、${ways.join('るか、')}て、もう一度聞いてください。` : 'どれのことか、「政策の動き」でその項目を開いてから、もう一度聞いてください。';
};

/**
 * かっこの中で言う、案件のいまの段階（「意見募集中・12月18日まで」「公募は12月11日で終了」「公募中・12月15日まで・依頼済みの人だけ」
 * 「参議院で審議中」）。段階の無い案件は「発表」
 */
const stepNote = (m: Matter, ctx: ChatContext): string => callOf(m, ctx)?.note ?? matterStageWord(m, ctx.model.upById) ?? '発表';

/**
 * まだ決まっていない点を引く1行（「・規模」「・規模（総額）：発表で「未定」とされている…」）。点を引く答えの行は、どれもここで作る。
 * AIが整理した点（by が 'ai'）なら、行の終わりに、ウォッチの案件の札と同じことばの「（AIが整理）」（AI_ARRANGED_TEXT）を添える
 */
const pointLine = (o: Pick<OpenPoint, 'by'>, text: string): string => `・${text}${o.by === 'ai' ? AI_ARRANGED_TEXT : ''}`;

/**
 * 手続きのことばの一覧（話題の名前ではない）。データの段階の名前（案件の steps、動きの段階の steps と label。processTerms）に無いが、
 * どの案件にもある手続きの名前。これだけを言った頼み（「見直しが決まったら教えて」）は、どの案件のことでもない
 */
const PROCESS_WORDS: readonly string[] = ['見直し', '検討会', '審議会', '施行期日', '施行日', '基本方針', '政令案', '政令', '省令案', '省令', '告示案', '告示', 'パブリックコメント', 'パブコメ', '結果', '委員会', '本会議', '日程'];

/** 手続きのことばだけで頼まれたときの、待ち受けの答えの2行目 */
export const PROCESS_ONLY_LINE = '手続きや段階のことばだけで、どの案件の名前でもないので、案件は決めずに、このことばで待ち受けます。';

/** 手続きのことば：データの段階の名前と、その状態を言わない呼び名（「公募中」→「公募」）と、PROCESS_WORDS。長いものから */
const processCache = new WeakMap<object, string[]>();
function processTerms(model: ChatContext['model']): string[] {
  const hit = processCache.get(model);
  if (hit) return hit;
  const steps = [...model.matters.flatMap(m => m.steps), ...model.updates.flatMap(u => (u.stage ? [...u.stage.steps, u.stage.label] : []))];
  const terms = [...new Set([...steps, ...steps.map(stepLabel), ...PROCESS_WORDS].map(w => w.normalize('NFKC').toUpperCase()).filter(w => w.length >= 2))].sort(
    (a, b) => b.length - a.length
  );
  processCache.set(model, terms);
  return terms;
}

/**
 * 頼みの言い方（standPhrase）が、手続きのことばだけか。待ち受けの読み方（readCond）が種類・対象・地域として読んだ部分と、ありふれたことば
 * （GENERIC：「制度の見直し」の「制度」）を除いたことばの、どれもが、手続きのことば（processTerms）とつなぎの字だけでできているとき。
 * そのときは、どの案件の名前でもないので、名前から案件を決めず、待ち受けにする（ことばが1つも無いときは、これまでどおり）
 */
function processOnly(p: string, ctx: ChatContext): boolean {
  const words = p ? readCond(dropBy(p, ctx)).words.filter(w => !GENERIC.test(w)) : [];
  if (!words.length) return false;
  const terms = processTerms(ctx.model);
  return words.every(w => {
    let rest = w.normalize('NFKC').toUpperCase();
    for (const t of terms) rest = rest.split(t).join('|');
    return /^[|のとやか、・\s]*$/.test(rest);
  });
}

/** 名前の中のかっこ書き（「（老齢）」「(第4回)」）。全角・半角どちらも */
const BRACKET = /[（(][^（）()]*[）)]/g;
/** 名前をくらべる形（全角・半角と大文字・小文字と、年の数の書き方（「令和八年度」と「令和8年度」）をそろえ、空白を除く） */
const nameKey = (s: string): string => yearDigits(s.normalize('NFKC')).toUpperCase().replace(/\s/g, '');

/**
 * 名前から決めた案件 m と、かっこ書きを除いた題が同じ、ほかの案件・段階の付いた動き（pickMatter がさがす先と同じ：ウォッチ中の案件、
 * 案件の一覧、まだどの案件にも入っていない段階の付いた動き）。言い方のかっこ書きを、除いた形と、そのままの形の両方でくらべる：
 * 言い方にかっこ書きがあり、それを題に持つものが1つだけなら、それ。無ければ（かっこ書きを言わなかった・どれの題にも無い）、
 * かっこ書きを除いた題が同じものが2つ以上あるとき、どれとも決めない（null と、その題の並び）。同じ件の知らせどうしは、1つに数える（oneCase）
 */
function bracketTwins(m: Matter, typed: string, ctx: ChatContext): { pick: Matter | null; twins: Matter[] } {
  const stem = nameKey(m.title).replace(BRACKET, '');
  if (stem === nameKey(m.title)) return { pick: m, twins: [] };
  const { model, state } = ctx;
  const seen = new Set<string>();
  const all = oneCase(
    [...state.watch.matters.map(w => model.matterOf(w.id)), ...model.matters, ...model.updates.filter(u => u.stage && !u.noise).map(u => model.matterOf(model.matterIdOf(u.id)))]
      .filter((x): x is Matter => !!x && !seen.has(x.id) && !!seen.add(x.id))
      .filter(x => nameKey(x.title).replace(BRACKET, '') === stem),
    ctx
  );
  if (all.length < 2) return { pick: m, twins: [] };
  const said = nameKey(typed).match(BRACKET) ?? [];
  const withSaid = said.length ? all.filter(x => said.every(b => nameKey(x.title).includes(b))) : [];
  return withSaid.length === 1 ? { pick: withSaid[0] ?? null, twins: [] } : { pick: null, twins: all };
}

/**
 * 名前の前に付く、つなぎのことばと、いつ・どこで知ったか（「えっと、」「この前」「ニュースで見た、」「今の国会に」「12月4日に」）。案件の名前ではないので、
 * 案件をさがすときは除く（待ち受けの条件は、入れたことばのまま読む）
 */
const LEAD_IN =
  /^(?:(?:えー?っと|ええと|あの[ーう]?|すみません|それ(?:から|に)(?!は)|それ[とで](?!は|同じ|お願)|あと(?!は)|(?:次|今度|つぎ)は|(?:さっき|この(?:前|間|あいだ)|こないだ|先日|先週|先月|昨日|きのう|最近|[春夏秋冬](?=に))[にの]?(?:見た|聞いた)?|(?:ニュース|新聞|テレビ|ネット)で(?:見た|聞いた|読んだ|やって(?:い)?た)|(?:第\d+回|今の?|いまの?|今度の|この)?国会[にで]|(?:(?:令和|20)\d+年)?\d+月(?:\d+日)?に)、?)+(?=.{2})/;

/**
 * 頼みの前に、別の案件のことを言い終えた部分（「Aはもうウォッチしているので、」「Aは否決されたけど、」「Aはもう見ました。」「Aはやめて、」「Aではなく、」「Aとは別に、」）。
 */
const ASIDE =
  /^.*(?:(?:では?|じゃ)な(?:く(?:っ?て)?|い(?:ほう|方)で)|と(?:は)?別に|の?(?:ほか|他)に|以外に|に加えて|より[もは]?|やめて|不要|[要い]らない|パス|(?:ウォッチ|やめ|見(?=た|て|まし)|成立|可決|締め?切|否決|廃案|撤回|[要い]らない|不要|対象外|いい(?=[のでんけ])|結構|だめ|終わ)[^、。!?\n「」]{0,16}?(?:ので|んで|から|けど|けれども?|が|し|です|ます|まし?た|でした|ありがとう(?:ございます)?))[、。!\n]+/;
/** ウォッチに足す・待ち受ける頼み */
const ASKS = new RegExp(`ウォッチ|待ち受け|(?:${WHEN_SET.source}|${WHEN_NEW.source}).*(?:教え|おしえ|知らせ|しらせ|通知)`);
/** ウォッチのことか、動いたら知らせてほしいことを言っているか（「「…法律案」が決まったら教えて」） */
export const saysWatch = (q: string): boolean => ASKS.test(q);
/** ウォッチに足す・待ち受ける頼みか（「消費税の法律をウォッチに入れて」）。「ウォッチって何？」「ウォッチしているのは？」は、ちがう */
export const asksToWatch = (q: string): boolean => /(?:ウォッチ|待ち受け)(?:(?:に|へ)(?:入れ|足し|追加し)|し)?(?:て(?![いる]|ま[すせ])|たい)/.test(q) && !/って|とは|方法|やり方|しかた|仕方|どうやって|できる/.test(q);

/**
 * 自分のことを言い終えてから頼む文なら、頼みの文だけ（「母子家庭です。児童扶養手当法の改正をウォッチして」）。頼みの文に、法律や制度の名前があるときだけ
 * （「国籍法が気になります。ウォッチして」「公職選挙法の改正は2つあります。参議院のほうをウォッチして」は、文のまま）
 */
function afterIntro(said: string): string | null {
  const [, intro, rest] = /^([^「」]*(?:です|ます|ました|でした|いる|ある|った)[。!\n])([^。!\n「」]+[。!]?)$/.exec(said) ?? [];
  if (!intro || !rest || !ASKS.test(rest)) return null;
  const p = standPhrase(rest).replace(LEAD_IN, '');
  return NAMED_RE.test(p) && !NOT_NAMED.test(p) && !/^(?:これ|それ|あれ|この|その|あの|同じ)|の(?:ほう|方)$/.test(p) ? rest : null;
}

/**
 * 別の案件のことを言ってから頼む文なら、頼んでいるほうだけ。「…は否決されたけど、また出たら教えて」は、はじめに言ったものの次の回の頼み。
 * 頼んでいるほうに名前も「これ」も無ければ（「商法の改正案はまだ成立していないので、成立したら教えて」）、文のまま。かぎかっこの題のあとなら、「これ」のときだけ
 * （「衆議院議員提出の「…」は否決されたので、参議院議員提出のほうを」は、pickTwin が読む）
 */
function askedPart(q: string): string {
  const said = q.normalize('NFKC');
  const own = afterIntro(said);
  if (own) return own;
  const n = ASIDE.exec(said)?.[0].length ?? 0;
  const rest = said.slice(n);
  if (!n || !ASKS.test(rest)) return q;
  const again = /^(?:また|もう一度|(?:次|つぎ|新しい)(?:の|もの|のもの|回|公募|募集)*)[がを、]?/.exec(rest)?.[0];
  if (again && !standPhrase(rest.slice(again.length))) return `${said.split('は')[0]!}が${rest.slice(again.length)}`;
  const p = standPhrase(rest).replace(LEAD_IN, '');
  if (/「/.test(said.slice(0, n))) return POINTING.test(p) ? rest : q;
  return p.length >= 2 && !/^(?:その|同じ|[代か]わりの|(?:ほか|他|別|次)の)/.test(p) ? rest : q;
}

/**
 * 「この」のあとが名前だと分かる形：法律・予算・制度の呼び方が付いている（「児童扶養手当の法案」「国籍法の改正案」「補正予算」「省エネの補助金」）か、
 * かなの入らない、4字より長いことば（「選択的夫婦別姓」）。「この件の動き」「この段階」「この先」は、名前ではない
 */
const NAMED_RE = new RegExp(
  '^(?:.{2,}?の?(?:法律?案|法律|法|改正案?|見直し|議案|予算案?|補助金|助成金|給付金|支援金|手当|制度|年金|保険|税)|[\\p{sc=Han}\\p{sc=Katakana}ー・0-9A-Za-z]{4,})(?=$|[をがにはもの、。「」]|について)',
  'u'
);
/** 「この」のあとにあっても、名前ではないことば（「この案件」「この補助金」「この新しい法案」「この審議中の法案」「この進み方」） */
const NOT_NAMED = new RegExp(
  '^(?:案件?|議案|話題?|補助金|助成金|給付金|支援金|手当|制度|予算案?|決算|公募|募集|意見(?:の)?募集|パブコメ|動き|ニュース|発表|報道|お知らせ|決定|閣議決定|取り?組み|事業|会社|団体|サイト|ページ|画面|項目|記事|まま|もの|やつ|こと|情報|内容|結果|続き|つづき|税金?|税制|政策|方針|計画|締め?切り?|期限|日程)(?:$|の)|' +
    '^(?:新し|古い|審議|成立|可決|否決|提出|[参衆]議?院|国会|政府|内閣|総理|首相|いま|今|見|開い|表示|載っ|出[たてし]|書い|[上下左右前後次]|つぎ|一番|いちばん|最[初後近新]|ほか|他|別|同じ|大事|大切|重要|気にな|おもしろ|面白|いい|良い|全部|すべて|2つ|3つ|どちら|へん|辺|地域|時期|業界|分野|件|段階|状況|手続|進[捗みん]|経過|経緯|流れ|様子|動向|結論|採決|投票|委員会|本会議|条文|中身|対象|条件|金額|話|問題|議論|論点|テーマ)'
);
/**
 * 「この児童扶養手当の法案」のように、「この」のあとに名前も言っているとき。開いている案件の題にその名前があれば、開いている案件のこと（「この」のまま）。
 * なければ、「この」を除いて、名前のほうで読む（ちがう法案をウォッチに足さない。「この児童手当」という、どこにもないことばで待ち受けない）
 */
function byItsName(q: string, ctx: ChatContext): string {
  const rest = /^(?:この|その|こちらの)(.+)$/s.exec(q)?.[1];
  const name = rest && nameKey(rest.split(/の?(?:改正|見直し|法律?案|議案|法律)|に関する|についての|[をがにはも、。「」]/)[0]!);
  if (!name || name.length < 2 || NOT_NAMED.test(name) || !NAMED_RE.test(rest!)) return q;
  const m = ctxMatter(ctx);
  return m && titlesOf(m, ctx).some(x => nameKey(x).includes(name)) ? q : rest;
}

/** 名前のはじめの、府省の名前（「国土交通省が決めた」「経産省が発表した」「総務省の」） */
const OFFICE_DID = /^[^、のがはをにで]{1,10}[省庁](?:の|(?:が|から|により)[^のを、]{0,8}?(?:決め|決定し|出し|出され|発表し|発表され|公表し|公表され|まとめ|作っ|定め|公布し|改正し|募集し|進め)(?:た|てい?る)の?、?)/;
/**
 * 名前のはじめの、出し手のことば（submitWords：「内閣が閣議決定した」「参議院議員提出の」「政府が決めた」。府省なら OFFICE_DID）を除いた名前。無ければ、名前のまま。
 * 出し手の法案（billSaidBy）が無いときに、出し手のことばの字（「内閣」「国土交通省」）が当たる、関係の無い項目をえらばないように。案件のファイルを待っている・読めなかったときは、
 * 除かない（ほかの出し手の、同じ名前の法案かもしれないので。billSaidBy と同じ）
 */
const dropBy = (name: string, ctx: ChatContext): string => {
  if (mattersLate(ctx)) return name;
  const key = nameKey(name);
  const bare = ['衆議院', '参議院', '内閣', '政府'].reduce((s, by) => s.replace(new RegExp(`^${submitWords(by)}[の、]{0,2}`), ''), key.replace(OFFICE_DID, ''));
  return bare === key ? name : bare;
};

/** ウォッチに足す頼みの、名前の部分と、かぎかっこの題。「、」は残す（名前を区切る字：nameScorer の NAME_SEP。「医薬品、医療機器」は2つの語として読む） */
const watchedName = (q: string): { x: string; quoted: string | undefined } => ({ x: standPhrase(q).replace(/[\s「」]/g, '').replace(LEAD_IN, ''), quoted: /「(.+?)」/.exec(q)?.[1] });

/**
 * 頼みの名前に似た案件が、審議の止まったもの（onlyLike）か、受付の終わった公募（closedLike）しか無いとき、その案件。名前が似ているだけでは、
 * ウォッチに足さない（もう動かないので、動きを待つ頼みに合わない）。制度の名前があるだけの、題だけの法案（onProgram）も。待ち受けの答えに、
 * 似た名前の案件として添える（similarLine）
 */
function stoppedLike(q: string, ctx: ChatContext): Matter | null {
  const { x, quoted } = watchedName(q);
  const name = dropBy(x, ctx);
  const ok = notDone(name, ctx);
  if (!x || (!quoted && processOnly(standPhrase(q), ctx)) || billSaidBy(x, quoted, LIKE_MIN, ctx, ok)) return null;
  const kind = kindOnly(name, quoted, ctx);
  const m = pickMatter(name, quoted, LIKE_MIN, ctx, t => (kind?.(t) ?? true) && ok(t));
  return m && (onlyLike(m, name, ctx) || closedLike(m, name, ctx) || onProgram(m, name, ctx)) ? m : null;
}

/**
 * ウォッチに足さなかった、前の国会までにできた法律（doneLaw）のうち、頼みの名前が言っているもの：変わることの名前や呼び方（「再審の法律」「副首都の法案」）か、
 * 題のはじめの法律の名前（「種苗法の改正」「所得税」）。待ち受けの答えに、もう公布されていることを1行で添える。無ければ null
 */
function doneSaid(q: string, ctx: ChatContext): { line: string; open: ReplyAction } | null {
  const { x, quoted } = watchedName(q);
  if (!x || quoted || processOnly(standPhrase(q), ctx)) return null;
  const name = dropBy(x, ctx);
  const { model, today } = ctx;
  const hit = changeSaid(`${name}はどうなった？`, model.visibleUpdates);
  const c = hit?.only ? hit.u.changes![hit.i] : undefined;
  const [first = ''] = nameKey(name).split(NAME_SEP);
  // 題が、そのことばから始まるもの（「所得税」と「所得税法等…」。「医療」と「医療的ケア児…」は、ちがう）
  const starts = (m: Matter): boolean => first.length > 1 && nameKey(m.title).startsWith(first) && !/^(?![法等])[\p{Script=Han}\p{Script=Katakana}ー]/u.test(nameKey(m.title).slice(first.length));
  const m = model.matters.find(t => doneLaw(t, ctx) && (c ? t.updateIds.includes(hit!.u.id) : starts(t)));
  if (!m) return null;
  const from = c && startWords(c, today);
  return { line: c ? `「${c.name}」のことは、もう公布された法律${quotedTitle(m, ctx)}に入っています${from ? `（${from}）` : ''}。` : similarLine(m, ctx), open: openMatter(m, ctx) };
}

/** 1つの文書を、閣議の案件名は「…の大綱について」、担当の省は「…の大綱」と書く。終わりの「について」は、題のちがいに数えない */
const bareTitle = (m: Matter): string => nameKey(m.title).replace(/について$/, '');
/** 同じだけ似ている案件（evenLike）を並べる数 */
const EVEN_ROWS = 5;
/**
 * 名前から決めた案件 m と、同じだけ似ている、題のちがう案件（m が先）。その中のどれかを開いていれば、それだけ。m の題が、名前の法律から始まれば（startsWith）、
 * 同じように始まるものだけ（「自動車の法案」に、「自動車盗難対策…」と「自動車重量税率…」。ほかに言ったことばが無ければ、似ている度合いは問わない）。
 * 題のほとんどを言った案件・ウォッチ中の案件と、国の予算（「補正予算」は、いちばん新しい回のこと）なら、m だけ。m が案件の一覧（data/matters.json）の
 * ものなら、くらべるのも一覧の中だけ（「消費税をウォッチして」は、消費税率を下げる法律のこと。その法律の政令の発表とは、くらべない）
 */
function evenLike(m: Matter, name: string, keep: ((m: Matter) => boolean) | undefined, ctx: ChatContext): Matter[] {
  if (m.type === 'budget' || saysTitle(name, m, ctx) || isWatched(ctx, m.id)) return [m];
  const { matters } = ctx.model;
  const like = likenessTo(name, ctx);
  const first = startsWith(name, ctx);
  const alone = /^[^のはがをにとやへで、・]+の(?:法律?|議|改正)案$/.test(nameKey(name));
  const even = (x: Matter): boolean => (first(m) ? first(x) && (alone || like(x) === like(m)) : like(x) === like(m));
  const seen = new Set([bareTitle(m)]);
  const others = (matters.some(x => x.id === m.id) ? matters : matterPool(ctx)).filter(x => (keep?.(x) ?? true) && even(x) && !onlyLike(x, name, ctx) && !seen.has(bareTitle(x)) && !!seen.add(bareTitle(x)));
  const same = oneCase([m, ...others], ctx);
  const here = same.find(x => x.id === ctxMatter(ctx)?.id);
  return here ? [here] : same;
}

/** 「〜が決まったら教えて」：案件をウォッチに足す。名前がなければ、いま開いている項目のこととして読む */
function matterAnswer(q: string, ctx: ChatContext): ChatReply | null {
  const p = standPhrase(q);
  const { x, quoted } = watchedName(q);
  // 手続きのことばだけ（「見直し」「意見募集」「閣議決定」）なら、名前からも、未定の点からも、案件を決めない（待ち受けにする：watchAnswer）。
  // 開いている項目の案件の未定の点なら、その案件（「この件」と同じ）
  const proc = !quoted && processOnly(p, ctx);
  const name = dropBy(x, ctx);
  const ok = notDone(name, ctx);
  const said = billSaidBy(x, quoted, LIKE_MIN, ctx, ok);
  const keep = watchOnly(name, quoted, ctx);
  const like = proc || said || !name ? null : ((quoted ? null : pickBare(name, ctx, ok)) ?? pickMatter(name, quoted, LIKE_MIN, ctx, keep) ?? (quoted ? null : lawNamed(name, ctx, ok)));
  // 名前が似ているだけの、審議が止まった案件（stoppedLike）と、言われた出し手のものでない案件は、足さない：「参議院議員が出した消費税ゼロの法案」に、衆議院議員提出の
  // 「消費税の税率を…」。「内閣提出の…の法案」に、府省の発表。名前がそのままなら、出し手がちがっていても、その法案（「政府が出した国籍法の改正案」）
  const his = (m: Matter): boolean => {
    if (quoted || name === x) return true;
    if (!isBill(m, ctx)) return !/法律?案/.test(name) || nameKey(m.title).includes(nameKey(name));
    return nameKey(x).replace(/^政府/, '内閣').startsWith(houseOf(m, ctx)!) || onlyName(nameKey(name), nameKey(m.title));
  };
  const named = like && (onlyLike(like, name, ctx) || !his(like)) ? null : like;
  // かっこ書きを除くと同じ題が2つ以上あり、言い方のかっこ書きで1つに決まらなければ、どれとも決めず、そう言う
  const br = named && !quoted ? bracketTwins(named, name, ctx) : { pick: named, twins: [] };
  if (br.twins.length) {
    // 言い方の例は、並べた題のはじめのものの、終わりのかっこ書き（「（第4回）」「（老齢）」。どの題にも無い例は出さない）
    const eg = br.twins[0]?.title.match(BRACKET)?.at(-1);
    return {
      text: [
        `「${standPhrase(q)}」に当たる案件が、${br.twins.length}件あります（かっこの中だけがちがいます）。どれのことか決められないので、ウォッチには足していません。`,
        ...br.twins.map(m => `・${titleOf(m, ctx)}`),
        eg ? `かっこの中まで入れて（「…${eg}」のように）、もう一度聞いてください。` : 'かっこの中まで入れて、もう一度聞いてください。'
      ].join('\n')
    };
  }
  // 同じだけ似ている案件が2つ以上あれば（「エネルギーの法律」「下水道法の政令」）、はじめの1つに決めず、並べて聞き直す
  const even = br.pick && !quoted && !said && !vague(x) ? evenLike(br.pick, name.replace(BEFORE_NAME, ''), keep, ctx) : [];
  if (even.length > 1) {
    return {
      text: [
        `「${standPhrase(q)}」に似た名前の案件が、${even.length}件あります。どれのことか決められないので、ウォッチには足していません。`,
        ...even.slice(0, EVEN_ROWS).map(m => `・${quotedTitle(m, ctx)}${stepBeside(m, ctx)}`),
        ...(even.length > EVEN_ROWS ? [`ほか${even.length - EVEN_ROWS}件`] : []),
        `案件の名前を、もう少し長く入れて、もう一度聞いてください。まだ出ていないものを待つなら、「${standPhrase(q)}が出たら教えて」と聞いてください。`
      ].join('\n')
    };
  }
  const found = even[0] ?? br.pick;
  // 「国籍法と公職選挙法をウォッチして」：1つだけ足して、もう1つを黙って落とさない
  const several = quoted || said || !found || saysTitle(name, found, ctx) ? [] : name.split(/と|や/).map(w => (w.length < 2 ? null : (pickMatter(w, undefined, LIKE_MIN, ctx, keep) ?? lawNamed(w, ctx, ok))));
  if (several.length > 1 && several.every(Boolean) && new Set(several.map(m => m!.id)).size === several.length) {
    return {
      text: [`名前に当たる案件が、${several.length}件あります。ウォッチには1件ずつ足せます（まだ、どれも足していません）。`, ...several.map(m => `・${quotedTitle(m!, ctx)}${stepBeside(m!, ctx)}`), '案件の名前を1つだけ入れて、もう一度聞いてください。'].join('\n')
    };
  }
  const cm = ctxMatter(ctx);
  const pts = (m: Matter): OpenPoint[] => (m.open ?? []).filter(o => mentionsPoint(q, o));
  /** 名前も開いている項目もないとき：ウォッチ中の案件と一覧の案件のうち、言われた未定の点を持つものが1つだけなら、それ（出し手を言った頼みは、点のことではない） */
  const byPoint = (): Matter | null => {
    const { model, state } = ctx;
    const ids = [...new Set([...state.watch.matters.map(w => w.id), ...model.matters.map(x => x.id)])];
    const having = ids.map(id => model.matterOf(id)).filter((m): m is Matter => !!m && pts(m).length > 0 && (keep?.(m) ?? true) && !onlyLike(m, name, ctx));
    return having.length === 1 ? (having[0] ?? null) : null;
  };
  const picked = vague(x) && cm ? cm : found || (cm && pts(cm).length ? cm : null) || (proc || name !== x ? null : byPoint());
  // 題が同じ案件が2つ以上あり（衆法と参法）、どれのことか決まらなければ、ウォッチには足さず、そう言う（pickTwin）
  const twin = said ?? (picked && picked === found ? pickTwin(picked, q, ctx) : picked);
  if (!twin) return null;
  if (Array.isArray(twin)) {
    return { text: [`「${twin[0]!.title}」という題の案件が、${twin.length}件あります。どれのことか決められないので、ウォッチには足していません。`, ...twinLines(twin, ctx), twinAsk(twin, ctx)].join('\n') };
  }
  const m = twin;
  const was = isWatched(ctx, m.id);
  // すでにウォッチしていても、このタブの中だけなら（保存できていない）、知らせる約束は言わない
  const kept = was && onlyHere(ctx, w => w.matters.some(x => x.id === m.id));
  const hit = pts(m);
  const open = m.open ?? [];
  const lines = [was ? `${titleOf(m, ctx)}は、すでにウォッチしています。` : `ウォッチに足しました：${titleOf(m, ctx)}`, stepSentence(m, ctx), ...(said || picked === found ? alsoLike(m, x.replace(BEFORE_NAME, ''), ctx) : [])];
  // 聞かれた点も、並べる点も、AIが整理した点なら「（AIが整理）」を添える（pointLine）
  if (hit.length) lines.push(...hit.map(o => pointLine(o, `${o.q}：${BASIS[o.basis]}（分かる時期の目安：${o.due || 'まだ示されていません'}）`)));
  // 点の名前の中にも「、」があるので、1行に1つ
  else if (open.length) lines.push('まだ決まっていないこと', ...open.map(o => pointLine(o, ptName(o))));
  return {
    // 審議が止まった案件は、段階が進むとは言わない
    text: [...lines, kept ? NOT_STORED : `${hasStages(m) && matterStop(m) ? '' : '段階が進んだときと、'}新しい出来事があったときに、ウォッチとホームに出します。`].join('\n'),
    // 足したのに保存できなかったら、知らせる約束は言わない（タブを閉じたら守れない）
    unstored: was ? undefined : [...lines, NOT_STORED].join('\n'),
    unsaved: kept || undefined,
    effects: was ? undefined : [{ kind: 'watch-matter', id: m.id }],
    action: { label: 'ウォッチでこの案件を見る', run: { kind: 'watch', id: m.id } },
    source: sourceOf(m),
    sources: linksOf(m)
  };
}

/** 条件の欄を1行ずつ。ことばは組ごとに（組の中は「か」でつなぎ、組が2つ以上なら、どれも題にあるものだけと言う） */
const condLines = (c: Condition, themeName: (t: Condition['theme'][number]) => string): string[] =>
  COND_FIELDS.filter(k => c[k].length).map(k => {
    if (k !== 'words') return `・${COND_LABELS[k]}：${(k === 'theme' ? c.theme.map(themeName) : c[k]).join('・')}`;
    const lines = wordLines(c);
    return `・${COND_LABELS[k]}：${lines.join('、')}${lines.length > 1 ? '（どれも題にあるものだけ）' : ''}`;
  });

function standHelp(ctx: ChatContext): string {
  const ex = exampleConditions(ctx.model.watchIndex, ctx.today, ctx.model.themeName, undefined, [], 1)[0]?.phrase ?? '省エネの補助金';
  return `待ち受けは、まだ出ていない補助金や制度を、条件で待つしくみです。「${ex}が出たら教えて」のように頼むと、条件にして待ち受けます。合うものが出たら、ウォッチとホームに出します。`;
}

/** 「その後どうなった？」の、かぎかっこの題と、名前の部分 */
function askedName(q: string): { quoted: string | undefined; body: string } {
  return { quoted: /「(.+?)」/.exec(q)?.[1], body: q.replace(/は?、?(その後|どうなった|続報).*$/, '').replace(/[\s、。？?！!「」]/g, '').replace(LEAD_IN, '') };
}

/** ウォッチの控えの題が、AIが書いた題か（控えの ai の印。題が無ければ、案件のIDか「ウォッチしている案件」を言うので、印は付けない） */
const savedAi = (w: WatchState['matters'][number]): boolean => !!w.title && !!w.ai;

/**
 * 案件のファイルを待っている・読めなかったときの「その後どうなった？」：ウォッチに保存してある題から、聞かれた案件をさがす。
 * 名前が無く、開いている項目も無ければ、ウォッチのはじめの案件（ふだんの答えと同じ。中身はまだ無いので、保存した題で言う）
 */
function laterWatched(q: string, ctx: ChatContext): WatchState['matters'][number] | null {
  const saved = ctx.state.watch.matters;
  if (!saved.length) return null;
  const { quoted, body } = askedName(q);
  const exact = quoted ? saved.find(w => w.title === quoted) : undefined;
  if (exact) return exact;
  let best: WatchState['matters'][number] | null = null;
  let score = 3;
  const scoreOf = nameScorer(body);
  for (const w of saved) {
    const n = w.title && body ? scoreOf(w.title) : 0;
    if (n > score) {
      score = n;
      best = w;
    }
  }
  if (best) return best;
  if (body.length >= 2 || ctxMatter(ctx)) return null;
  return saved[0] ?? null;
}

/**
 * ウォッチしている案件の中身が、まだ届いていない・読めなかったときの答え（代わりの中身では答えない）。
 * 題はウォッチの控えの題。控えに、AIが書いた題の印（lib/watch.ts の WatchedMatter の ai）があれば、［AI要約］の印を前に
 */
function laterAnswer(w: WatchState['matters'][number], late: 'waiting' | 'failed'): ChatReply {
  const title = `${savedAi(w) ? AI_MARK_TEXT : ''}「${w.title || 'ウォッチしている案件'}」`;
  return {
    text:
      late === 'waiting'
        ? `${title}の中身（法案と予算の案件）を読み込んでいます…。読み込めたら、もう一度聞いてください。`
        : `${title}の中身（法案と予算の案件）を読み込めませんでした。${RETRY_LINE}`,
    action: { label: 'ウォッチでこの案件を見る', run: { kind: 'watch', id: w.id } },
    actions: late === 'failed' ? [retryAct('matters')] : undefined
  };
}

/** 法案の名前の前に付く、いまある院・結果・出し手のことば */
const BEFORE_NAME = /^(?:(?:参院|衆院|参議院|衆議院|国会)(?:の|で(?=[^の])|を(?:通過|通っ)し?た|[にへ](?:送られ|送付され|提出され|出され)た)|(?:否決|可決|成立|廃案|撤回|提出|審議)(?:に?なった|された|した|中の)|(?:政府案?|首相|総理)(?:の|が(?:出|提出)した))+(?=.{2})/;
/** 前置き（BEFORE_NAME）を除いた名前の案件。前置きが言うもの（否決・廃案なら、審議が止まったもの。政府なら、内閣が出したもの）だけから。ok は、えらんでよい案件 */
function pickBare(body: string, ctx: ChatContext, ok: (m: Matter) => boolean = () => true): Matter | null {
  const said = BEFORE_NAME.exec(body)?.[0];
  if (!said) return null;
  const name = body.slice(said.length);
  const kind = kindOnly(name, undefined, ctx);
  const byCabinet = (m: Matter): boolean => houseOf(m, ctx) === '内閣' || m.id.startsWith('gian:kaku-');
  return pickMatter(name, undefined, LIKE_MIN, ctx, m => (kind?.(m) ?? true) && ok(m) && (!/否決|廃案|撤回/.test(said) || !!matterStop(m)) && (!/政府|首相|総理/.test(said) || byCabinet(m)));
}

/** 法律の名前（「国籍法」「商法改正」）から始まる題の案件。短くて似ている度合いが届かない名前のため（「国籍法」は3字、「商法」は2字）。ok は、えらんでよい案件 */
function lawNamed(body: string, ctx: ChatContext, ok: (m: Matter) => boolean = () => true): Matter | null {
  const name = /^(.+?法)(?:の?(?:一部)?(?:改正|見直し)(?:法?案)?|の?法?案)?$/.exec(nameKey(body))?.[1];
  if (!name) return null;
  const live = matterPool(ctx).filter(m => billLike(m, ctx) && ok(m) && nameKey(m.title).startsWith(name));
  return live.find(m => !matterStop(m)) ?? live[0] ?? null;
}

/**
 * 「その後どうなった？」：名前から、なければ開いている項目・新しい動きのある案件から。
 * 名前から決めた案件と題が同じ案件があり、どれのことか決まらなければ、そのすべて（pickTwin。watchAnswer が並べて答える）
 */
function namedMatter(q: string, ctx: ChatContext, sum: WatchSummary): Matter | Matter[] | null {
  const { quoted, body } = askedName(q);
  const said = billSaidBy(body, quoted, 4, ctx);
  if (said) return said;
  const kind = kindOnly(body, quoted, ctx);
  // 前の国会までにできた法律は、字が似ているだけでは、えらばない（「医療の法案は、その後どうなった？」に、「経済施策を一体的に…」）。言ったことばが、題か、人が書いた題にあるものだけ（題を引かれたら、その題のものだけ）
  const [first = ''] = nameKey(body).split(NAME_SEP);
  const keep = ((m: Matter): boolean => (kind?.(m) ?? true) && (!doneLaw(m, ctx) || !nameLike(m, body, ctx) || (!quoted && first.length > 1 && titlesOf(m, ctx).some(t => nameKey(t).includes(first)))));
  // 法律の名前だけを言われて（「個人情報保護法はどうなった？」）、法案でもないのに字が似ているだけのもの（「特定個人情報保護評価書…」）は、ちがう（名前を略した法律は、chat/bills.ts が答える）
  const lawOnly = !quoted && /^[^のをがはで]+法$/.test(body);
  const named = lawOnly ? (m: Matter): boolean => keep(m) && (billLike(m, ctx) || atHand(m, ctx) || nameKey(m.title).includes(nameKey(body))) : keep;
  const found =
    pickMatter(body, quoted, 4, ctx, named) ??
    lawNamed(body, ctx) ??
    // 前置き（「参院の」「否決された」）が付いて、どの案件にも似ていなければ、それを除いた名前で
    pickBare(body, ctx);
  if (found) return pickTwin(found, q, ctx, ASK_HOW);
  if (body.length >= 2 && !vague(body)) return null;
  const cm = ctxMatter(ctx);
  if (cm) return cm;
  if (body.length >= 2) return null;
  const watched = sum.matters.filter(v => v.m);
  return (watched.find(v => freshEvents(v, ctx.model.watchIndex, ctx.state.watch.seen).size) ?? watched[0])?.m ?? null;
}

/* ---------- 制度を名前でウォッチする ---------- */

/** 制度の名前の終わりの、種類のことば（「新事業進出補助金」の「補助金」） */
const PROG_KIND = /(?:補助金|助成金|給付金?|手当金?|支援金|一時金|交付金|資金)$/;
/** 締切や受付のことば（「…の締切」「…の次の回」「…の受付」） */
const PROG_DUE = /次の回|次回|次(?=の?$|の?(?:受付|受け付け|募集|公募|申請|申し?込|締め?切|〆切|しめきり|期限|日程))|締め?切り?日?|〆切り?|しめきり|受付|受け付け|申し?込み?|申請|募集|公募|期限|期間|日程|開始/;
/** 制度の名前のあとに付く、締切や受付のことばと、「動き」「金額」など（「児童手当の金額が変わったら教えて」） */
const PROG_TAIL = new RegExp(`[のはがをにも、]*(?:(?:${PROG_DUE.source}|動き|(?:金|支給|補助|助成|給付|上限)?額|条件|内容|中身)[のはがをにも、]*)+$`);
/** 締切が近づいたら知らせてほしい頼み（「…の締切が近づいたら教えて」） */
const NEAR_ASK = /[のはがをにも、]*(?:近づいたら|近付いたら|近くなったら|迫ったら|せまったら|(?:に|が)?(?:なる|来る|くる|過ぎる|すぎる)?(?:[0-9一二三数]+(?:日|週間|か月|ヶ月|カ月)|少し)?前に).*$/;
/** 締切を知らせてほしい頼み（「…の締切を知らせて」「…の締切を通知してほしい」）。「締切を教えて」は、いつまでかを聞いているので、入れない */
const TELL_DUE = /(?:締め?切り?日?|〆切り?|しめきり|期限)[はをも、]*(?:知らせて|しらせて|通知して|お?忘れないように).*$/;
/** 「子供」「こども」は「子ども」に（書き方のゆれ） */
const oneKid = (s: string): string => s.replace(/子供|こども/g, '子ども');
/** 名前をくらべる形（nameKey。かぎかっこと区切りの字も除き、「手当て」は「手当」に） */
export const progKey = (s: string): string => oneKid(nameKey(s).replace(/[「」『』、。・]/g, '').replace(/手当て/g, '手当'));
/** 型・枠・コースを、名前のあとや前に「の」で付けた言い方（「持続化補助金の創業型」「創業型の持続化補助金」）と、「次の」を、かっこ書きと同じ形に */
const progSaid = (s: string): string =>
  s
    .replace(/^次の?(?=[^の回])/, '')
    .replace(/^([^のはがをにと、]{2,8}[型枠])の(?=.*金$)/, '')
    .replace(/の(第\d+回|[^のはがをにと、]{2,8}[型枠])$/, '');
/** その型・枠・回のことば */
const progPart = (s: string): string | null => /^([^のはがをにと、]{2,8}[型枠])の.*金$/.exec(s)?.[1] ?? /の(第\d+回|[^のはがをにと、]{2,8}[型枠])$/.exec(s)?.[1] ?? null;
/** 回・年度・かっこ書き（「第4回」「2026」「（創業型）」）。言われたら、その回・年度・型の制度だけ */
const PROG_TURN = /第\d+回|20\d\d(?:年度?)?|[（(][^（）()]*[）)]/g;

/** 制度の、呼ばれる名前：名前と短い名前、それぞれの、回・年度・かっこ書きを外したもの、かっこの中の名前（「…（失業給付）」）、ほかの呼び方（aka） */
function progNames(p: Program): Set<string> {
  const full = [p.name, shortName(p)].map(progKey);
  const inside = [...progKey(p.name).matchAll(/\(([^()]*)\)/g)].map(m => m[1]!).filter(x => PROG_KIND.test(x));
  return new Set([...full, ...full.map(x => x.replace(PROG_TURN, '')), ...inside, ...(p.aka ?? []).map(progKey)]);
}

/** 制度の、ことばとくらべる形（progKey の形）。質問の中のことばを1つずつ試すので（chat/sides.ts）、制度ごとに一度だけ作る */
interface NameForms {
  name: string;
  /** 名前から、回・年度・かっこ書きを外したもの。同じ名前の、回や型のちがう制度は、同じ */
  bare: string;
  /** 呼ばれる名前（progNames） */
  said: ReadonlySet<string>;
  /** ほかの呼び方（aka） */
  aka: readonly string[];
  /** 前の名前・まちがえやすい名前（noteNames） */
  noted: readonly string[];
}
const FORMS = new WeakMap<Program, NameForms>();
export function nameForms(p: Program): NameForms {
  let f = FORMS.get(p);
  if (!f) {
    const name = progKey(p.name);
    FORMS.set(p, (f = { name, bare: name.replace(PROG_TURN, ''), said: progNames(p), aka: (p.aka ?? []).map(progKey), noted: noteNames(p).map(progKey) }));
  }
  return f;
}

/** ことばが、制度の呼ばれる名前そのものか（「高額療養費」） */
export const isProgramName = (word: string, ctx: ChatContext): boolean => ctx.model.programs.some(p => nameForms(p).said.has(progKey(word)));
/** ことば（body）が、制度の名前に何かを付けたもの（「児童手当の改正」）なら、その制度の名前（progKey の形。いちばん長いもの）。ちがえば '' */
function progStart(body: string, ctx: ChatContext): string {
  const b = progKey(body);
  const names = ctx.model.programs.flatMap(p => [...nameForms(p).said]).filter(n => n.length > 2 && b !== n && b.startsWith(n));
  return names.sort((x, y) => y.length - x.length)[0] ?? '';
}

/**
 * ことば（body）が、制度の名前だけでできていれば、その制度（「持続化補助金」のように2つ以上に当たれば、すべて）。
 * 呼ばれる名前そのもの（progNames）か、名前の中のことば（3字以上。「就学支援金」のように名前にそのままあれば2字以上）に、種類のことばをじかに付けたもの
 * （「新事業進出補助金」「デジタル化補助金」）。「デジタル化の補助金」（話題と種類）や「デジタル化」（話題）は、制度の名前とは読まない（待ち受けの条件）
 */
export function progsNamed(said: string, ctx: ChatContext): Program[] {
  // 型・枠・回だけが、名前から「の」で離れているときは、残りの名前でさがして、その型・枠・回のものだけに
  const part = progPart(said);
  const body = progSaid(said);
  if (part) return progsNamed(body, ctx).filter(p => nameForms(p).name.includes(progKey(part)));
  const b = progKey(body);
  const exact = ctx.model.programs.filter(p => nameForms(p).said.has(b));
  if (exact.length) return exact;
  // ほかの呼び方（aka）は、字の間に「の」があっても同じ（「子どもの手当」「高校の無償化」）
  const called = ctx.model.programs.filter(p => nameForms(p).aka.some(w => w.replaceAll('の', '') === b.replaceAll('の', '')));
  if (called.length) return called;
  // 前の名前・まちがえやすい名前（制度のデータの nameNote が引く「中小企業新事業進出補助金」）
  const noted = ctx.model.programs.filter(p => nameForms(p).noted.includes(b));
  if (noted.length) return noted;
  const turns = b.match(PROG_TURN) ?? [];
  const plain = b.replace(PROG_TURN, '');
  const kind = PROG_KIND.exec(plain)?.[0];
  const stem = kind ? plain.slice(0, -kind.length) : '';
  if (!kind || stem.length < 2 || stem === '支援' || stem.endsWith('の')) return [];
  return ctx.model.programs.filter(p => {
    const n = nameForms(p).name;
    return turns.every(t => n.includes(t)) && (n.includes(plain) || (stem.length > 2 && n.includes(stem) && n.includes(kind)));
  });
}

/**
 * 略した名前（「休眠預金」「出産一時金」「雇調金」「もの補助」。3字以上。「デジタル化」のような話題と、「一時金」「新制度」のような種類は、ちがう）の制度：字が、この順で、1つの制度の名前にだけ出てくるもの。
 * 話題のことばにも当たりうるので、ほかの読み方（案件・待ち受け）が無いときと、締切と言われたときだけ使う
 */
function progLike(body: string, ctx: ChatContext): Program[] {
  const b = [...progKey(progSaid(body)).replace(/費$/, '')];
  if (b.length < 3 || /化$|^新?制度$/.test(b.join('')) || !b.join('').replace(PROG_KIND, '')) return [];
  const has = (name: string): boolean => {
    let at = 0;
    return b.every(c => (at = name.indexOf(c, at) + 1) > 0);
  };
  const found = ctx.model.programs.filter(p => has(nameForms(p).name));
  return found.length === 1 ? found : [];
}

/**
 * 制度を名前で言って、ウォッチする・知らせてほしいと頼んだとき（「児童手当をウォッチして」「新事業進出補助金の締切が近づいたら教えて」
 * 「持続化補助金の次の受付が始まったら教えて」）の、その制度。案件の題を言っていれば、案件のこと。
 * 制度の名前だけの「〜が出たら教えて」「〜を待ち受けたい」は、名前の待ち受け（これまでどおり）
 */
function progsAsked(q: string, ctx: ChatContext, ask: { follow: boolean; set: boolean; stand: boolean; tell: boolean }): Program[] {
  const due = /締め?切|〆切|しめきり|期限/.test(q);
  const near = ask.tell && due && NEAR_ASK.test(q);
  // 「…の締切を知らせて」：決まった締切のある制度1つなら、その締切を足す（ほかは、受付の状態をそのまま答える：chat/local.ts）
  if (!near && !ask.follow && TELL_DUE.test(q)) {
    const told = progsNamed(standPhrase(q).normalize('NFKC').replace(TELL_DUE, '').replace(PROG_TAIL, '').replace(/[のはがをにも、]+$/, ''), ctx);
    return told.length === 1 && told[0]!.deadline && !isOver(told[0]!, ctx.today) ? told : [];
  }
  if (!near && !ask.follow && !ask.stand && !(ask.set && !/(?:成立|施行)したら/.test(q))) return [];
  const p = standPhrase(q).replace(near ? NEAR_ASK : /$^/, '');
  const body = p.replace(PROG_TAIL, '');
  if (!body || (ask.stand && !ask.follow && body === p)) return [];
  const said = nameKey(q);
  if (matterPool(ctx).some(m => titlesOf(m, ctx).some(t => said.includes(nameKey(t))))) return [];
  const one = progsNamed(body, ctx);
  if (one.length) return one;
  // 「給付型奨学金の締切をウォッチして」：締切や受付と言っていて、1つの制度の名前にだけあることばなら、その制度
  const inside = body === p ? [] : progLike(body, ctx);
  if (inside.length) return inside;
  // 「児童手当と生活保護」：区切ったどれもが制度の名前なら、そのすべて
  const parts = body.split(/と|や|、|及び|および/).map(x => progsNamed(x.replace(PROG_TAIL, ''), ctx));
  return parts.length > 1 && parts.every(x => x.length) ? [...new Set(parts.flat())] : [];
}

/** 制度の名前を題に持つ、まだ止まっていない法案・法律（「児童扶養手当」と「児童扶養手当法の一部を改正する等の法律案」）。ほかの名前の途中（「特別児童扶養手当…」）は、ちがう */
const billOf = (p: Program, ctx: ChatContext): Matter | undefined =>
  ctx.model.matters.find(m => {
    const title = oneKid(nameKey(m.title));
    const at = title.indexOf(progKey(shortName(p)));
    return billLike(m, ctx) && !matterStop(m) && (at === 0 || (at > 0 && !/[\p{L}\p{N}]/u.test(title[at - 1]!)));
  });

/** 略した名前と見る長さ（「新事業進出補助金」。これより短い終わり「進出補助金」は、名前として数えない） */
const NOTE_NAME_MIN = 7;
/**
 * 名前の変わった制度・まちがえやすい制度の、名前についての文（制度のデータの nameNote）が、かぎかっこで引く名前（「IT導入補助金」、「ものづくり補助金」、
 * そのかっこ書きの「ものづくり・商業・サービス生産性向上促進補助金」）。「…とも呼ばれます」の名前は、ほかの呼び方（aka）で読む
 */
const noteNames = (p: Program): string[] =>
  !p.nameNote || /呼ばれ/.test(p.nameNote) ? [] : [...p.nameNote.matchAll(/「([^「」（]+)(?:（([^（）]+)）)?」/g)].flatMap(m => (m[2] ? [m[1]!, m[2]] : [m[1]!]));
/**
 * 名前の変わった制度・まちがえやすい制度を、その名前で聞かれたときに添える1文（制度のデータの nameNote。「「IT導入補助金」から、名前が変わりました」
 * 「「ものづくり補助金…」とは、別の補助金です」）。質問に、その文がかぎかっこで引く名前（noteNames）があるときだけ。「…とも呼ばれます」は、答えのはじめの文と同じなので言わない
 */
export function nameSaid(p: Program, q: string): string {
  // 字の間の「の」は、あっても同じ（「IT導入の補助金」）
  const flat = (s: string): string => s.toUpperCase().replaceAll('の', '');
  const Q = flat(q);
  // はじめのことばを略した名前（「中小企業新事業進出補助金」の「新事業進出補助金」）も。短い終わり（「補助金」）では決めない
  const ends = (w: string): string[] => Array.from({ length: Math.max(1, w.length - NOTE_NAME_MIN + 1) }, (_, i) => w.slice(i));
  return noteNames(p).some(w => (w.includes('・') ? [flat(w)] : ends(flat(w))).some(x => Q.includes(x))) ? p.nameNote! : '';
}

/**
 * ほかの呼び方・前の名前だけで、制度を待ってほしいと頼まれたとき（「IT導入補助金が出たら教えて」「高校無償化が決まったら教えて」）の、その制度。
 * 動きや公募の題に書いてあるのは、いまの名前なので、いまの名前で待ち受ける（言われたことばのままでは、何が出ても合わない）。
 * byName は、頼みから読めた制度（progsAsked。「〜が出たら教えて」では読まないので、ここで名前を見る）
 */
function calledElse(q: string, ctx: ChatContext, byName: readonly Program[]): Program | null {
  const said = standPhrase(q).replace(PROG_TAIL, '');
  const key = progKey(said).replaceAll('の', '');
  if (!key || (!byName.length && matterPool(ctx).some(m => titlesOf(m, ctx).some(t => nameKey(q).includes(nameKey(t)))))) return null;
  const found = byName.length ? byName : progsNamed(said, ctx);
  const [p] = found;
  if (!p || found.length > 1) return null;
  if (nameSaid(p, q)) return p;
  return !progKey(p.name).replaceAll('の', '').includes(key) && p.aka?.some(w => progKey(w).replaceAll('の', '') === key) ? p : null;
}

/** 言われた名前（「高校無償化に動きがあったら教えて」の「高校無償化」） */
const calledName = (q: string): string => standPhrase(q).replace(PROG_TAIL, '').replace(/[「」]/g, '');
/**
 * 言われた名前か、いまの名前の、どちらかが題にあるもの（「IT導入補助金やデジタル化・AI導入」）。言われた名前のことばが、いまの名前にもあれば
 * （「ものづくり補助金」）、言われた名前だけで、どちらにも当たる。いまの名前に「の」があって、ことばが分かれる（「雇用保険の基本手当」）ときは、名前をかぎかっこでくくる
 */
function eitherName(p: Program, q: string, pref: string): Condition {
  const [said, now, as] = [calledName(q), waitWords(p), { kind: '', pref } as const];
  const own = readCond(said, as);
  if (own.words.length && own.words.every(w => progKey(p.name).includes(progKey(w)))) return own;
  const either = readCond(`${said}や${now}`, as);
  return wordSets(either).length === 1 ? either : readCond(`「${said}」や「${now}」`, as);
}
/** いまの名前で待ち受けるわけ：名前について書いてあること（nameNote）か、どの制度のことか */
function calledLine(p: Program, q: string): string {
  const note = nameSaid(p, q);
  if (!note) return `「${calledName(q)}」にあたる国の制度は、${bareName(p.name)}です。`;
  return /別の/.test(note) ? `${bareName(p.name)}は、${note}` : note;
}

/**
 * 名前の似た、別の補助金を名前で頼まれたとき（「ものづくり補助金の締切をウォッチして」）：載せているのは別の補助金だと言い、足さない。
 * それでよければ、開いた制度の「ウォッチする」で足せる
 */
const unlikeAnswer = (p: Program, note: string, { today }: ChatContext): ChatReply => ({
  text: [
    `載せているのは、名前の似た、${p.name}です。${note}`,
    'ウォッチには、まだ足していません。この補助金でよければ、下のボタンで開いて、「ウォッチする」を押してください。',
    `いまの受付：${statusLine(p, today)}`
  ].join('\n'),
  action: { label: 'この制度を開く', run: { kind: 'program', id: p.id } }
});

/**
 * 制度を名前で頼まれたときの答え：制度の行の「ウォッチする」と同じ締切を足す。決まった締切が無ければ、足していないことと、いまの受付の文を言って、その制度を開く
 * （「締切がありません」だけだと、人ごとの期限（「生まれた日の翌日から15日以内」）も無いと読めるので）。
 * 2つ以上なら、どれも足さずに並べる。受付が終わった制度は、ここではなく、次の回の待ち受け（watchAnswer）
 */
function programAnswer(ps: readonly Program[], ctx: ChatContext, q: string): ChatReply {
  const { model, state, today } = ctx;
  const [p, ...others] = ps as [Program, ...Program[]];
  if (others.length) {
    return {
      text: [
        `名前に当たる制度が、${ps.length}件あります。ウォッチには1件ずつ足せます（まだ、どれも足していません）。`,
        ...ps.map(x => `・${x.name}：${statusLine(x, today)}`),
        `制度の名前を1つだけ入れて（「${shortName(p)}をウォッチして」のように）、もう一度聞いてください。`
      ].join('\n')
    };
  }
  const key = canonicalKey(model.watchIndex, programKey(p.id));
  const info = p.deadline ? deadlineInfo(model.watchIndex, key) : null;
  // 前の名前で頼まれたとき（「IT導入補助金の締切をウォッチして」）は、名前が変わったことも言う
  const note = nameSaid(p, q);
  if (!info) {
    const bill = billOf(p, ctx);
    return {
      text: [
        `「${p.name}」には、決まった締切がありません。ウォッチには足していません。`,
        ...(note ? [note] : []),
        `いまの受付：${statusLine(p, today)}`,
        ...(bill ? [similarLine(bill, ctx)] : [])
      ].join('\n'),
      action: { label: 'この制度を開く', run: { kind: 'program', id: p.id } }
    };
  }
  const watched = (w: WatchState): boolean => w.deadlines.some(d => canonicalKey(model.watchIndex, d.key) === key);
  const was = watched(state.watch);
  const kept = was && onlyHere(ctx, watched);
  const lines = [
    was ? `「${p.name}」の締切は、すでにウォッチしています。` : `ウォッチに足しました：「${p.name}」の締切`,
    ...(note ? [note] : []),
    `締切：${deadlinePhrase(deadlineTile(model.watchIndex, { key, ...info }, today), today)}`
  ];
  return {
    text: [...lines, kept ? NOT_STORED : '締切が近づいたら、ウォッチとホームに出します。'].join('\n'),
    unstored: was ? undefined : [...lines, NOT_STORED].join('\n'),
    unsaved: kept || undefined,
    effects: was ? undefined : [{ kind: 'watch-deadline', key }],
    action: { label: 'ウォッチで締切を見る', run: { kind: 'watch', target: 'wd-' + key } }
  };
}

/**
 * 打ちまちがい（「法安」）・院や出し手の略した言い方（「参院議員が出した」「衆法の」「閣法の」。かぎかっこの題の中は、そのまま）・年度の言い方
 * （「来年度の予算案」→「令和9年度予算」。画面の日の年度から数える：asks.ts の yearsSaid）を、データのことばに
 */
const usualWords = (q: string, { today }: ChatContext): string =>
  q
    .replace(/「[^」]*」|([衆参])院(?!選)|(?<!内)([衆参閣])法の/g, (all, house?: string, law?: string) => (house ? `${house}議院` : !law ? all : law === '閣' ? '内閣提出の' : `${law}議院議員提出の`))
    .replace(/(法律?)安(?=[はがをのも、]|$)/g, '$1案')
    .replace(/((?:再来|来|今|本)年度?)の?((?:第[\d一二三四]次)?(?:補正)?予算)案?(?=[はがをのも、]|$)/g, (all, y: string, b: string) => {
      const [said] = yearsSaid(y, today);
      return said ? `${fyLabel(said.fy)}${b}` : all;
    });

/* ---------- 国の予算・決算（「来年度の予算はどうなった？」「予算はもう成立した？」：asks.ts の budgetAsk） ---------- */

/** 題が、国の予算・補正予算・決算（「令和9年度予算」「令和8年度 補正予算（第1号）」「令和7年度の決算を国会に提出、…」）。「…予算編成の基本方針」「…予算使用の状況」は、ちがう */
const BUDGET_TITLE = /^令和(元|\d+)年度[の\s]*(?:第(\d)次\s*)?(補正)?(予算|決算)(?!編成|使用)(?:\(第(\d)号\))?/;

/** 国の予算・決算の案件。新しい年度・新しい回から（「補正予算は？」の答え：local.ts の ansExtra も使う） */
export function budgetRows(ctx: ChatContext): (Pick<BudgetSaid, 'kind' | 'nth'> & { m: Matter; fy: number })[] {
  return matterPool(ctx)
    .flatMap(m => {
      const t = m.type === 'budget' ? BUDGET_TITLE.exec(m.title.normalize('NFKC')) : null;
      // 府省が出した、その府省だけの決算（厚生労働省の「令和7年度決算の概要」）は、国の決算ではない
      if (!t || !/^(?:財務省|内閣.*|首相官邸)?$/.test(ctx.model.upById.get(m.id)?.ministry ?? '')) return [];
      return [{ m, fy: 2018 + (t[1] === '元' ? 1 : Number(t[1])), kind: t[3] ? ('補正予算' as const) : (t[4] as '予算' | '決算'), nth: Number(t[2] ?? t[5] ?? 0) }];
    })
    .sort((a, b) => b.fy - a.fy || b.nth - a.nth);
}

/** 予算データの年度の当初予算が成立した日（データの「予算のいま」の「成立」）。日が無ければ '' */
function passedLine({ model: { fy, budget }, today }: ChatContext): string {
  const d = /^(\d{4})\.(\d{2})\.(\d{2})$/.exec(budget.life.find(s => s.k === '成立' && s.s === 'done')?.d ?? '');
  return d ? `${fy.label}の当初予算は、${eventDateLabel(d.slice(1).join('-'), today)}に成立しました。` : '';
}

/**
 * 聞かれた予算の案件（m）と、その前に言う1文（lead）。年度を言っていなければ、いちばん新しいもの（記録の無い回だけを言ったら：「第3次補正予算」、今年度のものとして読む）。
 * 当初予算の案件が無い年度は、補正予算か決算の案件で答える（予算データの年度なら、当初予算が成立した日を先に）。
 * その年度の記録が無ければ（none）、無いことを言って、いちばん新しい予算の案件。似た名前（「令和9年度及び令和10年度の飲食料品に…」）から、ちがうものをえらばない。
 * 答えられる案件が無ければ null
 */
function budgetMatter({ year, kind, nth }: Omit<BudgetSaid, 'part'>, ctx: ChatContext): { m: Matter; lead: string; none: boolean } | null {
  const rows = budgetRows(ctx);
  const own = rows.find(r => (!year || r.fy === year.fy) && r.kind === kind && (!nth || r.nth === nth));
  if (own) return { m: own.m, lead: '', none: false };
  const thisYear = yearsSaid('今年度の', ctx.today)[0];
  if (!year) return nth && thisYear ? budgetMatter({ year: thisYear, kind, nth }, ctx) : null;
  const passed = kind === '予算' && year.fy === ctx.model.fy.years.at(-1) ? passedLine(ctx) : '';
  const near = kind === '予算' ? rows.find(r => r.fy === year.fy) : undefined;
  if (near) return { m: near.m, lead: passed, none: false };
  const last = rows.find(r => r.kind === kind) ?? rows[0];
  if (!last) return null;
  const name = `${yearName(year)}の${nth ? `第${nth}次` : ''}${kind}`;
  // 決算は、その年度が終わってから
  const yet = year.fy >= (fyOf(ctx.today) ?? 0) - (kind === '決算' ? 1 : 0);
  return { m: last.m, lead: passed || (yet ? `${name}の記録は、まだありません。` : `${name}の動きは、記録にありません。`), none: true };
}

/** ウォッチに足す頼みで、その予算の記録が無いとき：足していないこと。これからの年度なら、いつ足せるかも（待ち受けは補助金と制度を待つものなので、すすめない） */
const noBudgetYet = (late: boolean): string => `ウォッチには足していません。${late ? '' : '記録ができたら、足せるようになります。'}`;

/** 予算の中のことのうち、予算そのものの額や案のこと（「来年度の予算の規模」）。ほか（「予算の補助金」）は、予算を待つ頼みではない */
const BUDGET_PART = /^(?:政府案|案|規模|総額|金額|額|中身|内容|大枠|閣議決定)$/;

/**
 * 国の予算を待つ頼みの、その予算（「来年度の予算が決まったら教えて」「予算案が出たら教えて」「第3次補正予算をウォッチして」）。かぎかっこの名前は、そのことばのまま。
 * stand は「出たら」の頼み。待ち受けは補助金と制度を待つものなので、予算なら「決まったら」と同じく、予算の案件を足す
 */
function budgetWish(typed: string, stand: boolean, { today }: ChatContext): BudgetSaid | null {
  const said = /「/.test(typed) ? null : budgetSaid(standPhrase(askedPart(typed)), today);
  return said && stand && said.part && !BUDGET_PART.test(said.part) ? null : said;
}

/** 案件のファイルを待っている・読めなかったとき。無いとは言わない */
const budgetLater = (late: 'waiting' | 'failed'): ChatReply =>
  late === 'waiting'
    ? { text: '法案と予算の案件は、まだ読み込んでいるところです。読み込めたら、もう一度聞いてください。' }
    : { text: `法案と予算の案件を読み込めませんでした。${RETRY_LINE}`, actions: [retryAct('matters')] };

/** 案件がいまどうなっているか（「どうなった？」の答えのはじめ）。載せている情報が古ければ、いつまでの記録かもいっしょに */
function nowLines(m: Matter, ctx: ChatContext): string[] {
  // 公募・意見募集は「「題」の意見募集は12月18日で締め切られました。」のように、きょうの状態と日付（同じ公募の制度の手順の期限も：callOf）
  const call = callOf(m, ctx);
  if (call) return [`${titleOf(m, ctx)}の${call.sentence}`, ...oldRecord(ctx, m)];
  // 審議が止まった案件（撤回・廃案でないもの）は、ウォッチの案件の「審議の状況」の欄と同じく、記録だけを言う
  // （「…は、11月6日に衆議院で否決されました。いまの状況は「成立せず」です。」。この先のことも、次の段階も言わない：lib/watch.ts の stoppedRecord）
  const stop = hasStages(m) ? stoppedRecord(m, ctx.today) : null;
  if (stop && !('end' in stop)) return [`${titleOf(m, ctx)}${stop.told ? `は、${stop.told}。` : 'の、'}${statusNow(stop.label, ctx, m)}`];
  const word = hasStages(m) ? matterStageWord(m, ctx.model.upById) : null;
  return word ? [`${titleOf(m, ctx)}は、${stageNow(word, `いま「${word}」の段階です。`, ctx, m)}`] : [`${titleOf(m, ctx)}は、${noStageSentence(m, ctx)}`, ...oldRecord(ctx, m)];
}

/**
 * 人が書いた「変わること」の、短い行（「・高額療養費の決め方：…を考えることを、国に求める」）：正式な題だけでは、何の案かが分からない。成立しなかったものは
 * 「案の中身」。変わることがいくつもある法律は、これから始まるものを先に、CHANGE_LINES まで。税制改正の大綱・予算案は、ここには並べない（その動きの説明で：
 * chat/local.ts の ansUpdate）
 */
function changeLines(m: Matter, { model, today }: ChatContext): string[] {
  const u = m.updateIds.map(id => model.upById.get(id)).find(x => x?.changes?.length);
  if (!u || (u.changes!.length > 1 && m.origin !== 'bill')) return [];
  const place = placeOf(model, u, today);
  const from = (c: Change): string => (place === 'stopped' || place === 'unsure' ? '' : startWords(c, today));
  const key = (c: Change): string => startOrder(c.start, today);
  const cs = [...u.changes!].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  const rest = cs.length - CHANGE_LINES;
  return [isStopped(u, m) ? '案の中身' : '何が変わる', ...cs.slice(0, CHANGE_LINES).map(c => `・${c.name}：${changeSay(c)}${from(c) && `（${from(c)}）`}`), ...(rest > 0 ? [`ほかに${rest}件あります。`] : [])];
}
/** 変わることの行（changeLines）の数 */
const CHANGE_LINES = 3;

/** 案件を開くボタン：ウォッチしていれば、ウォッチのその案件。していなければ、もとになった動き */
function openMatter(m: Matter, ctx: ChatContext): ReplyAction {
  if (isWatched(ctx, m.id)) return { label: 'ウォッチでこの案件を見る', run: { kind: 'watch', id: m.id } };
  const up = m.updateIds.find(id => ctx.model.upById.has(id));
  return up ? { label: 'この動きを開く', run: { kind: 'update', id: up } } : { label: 'ウォッチを開く', run: { kind: 'watch' } };
}

/**
 * 「〜たら」のあとで、別のことを聞いている（「補助金が出たら税金はどうなるか教えて」「就職が決まったらもらえる手当を教えて」）：待つ頼みではない。
 * 「決まったら、いつか教えて」「出たら、いつまでか教えて」「成立したら、どうなったか教えて」は、待つものそのもののこと
 */
const ASKED_AFTER =
  /たら(?!、?(?:どこでも|いつでも|何でも|なんでも|(?:それが)?(?:いつ|何|なに|どう|いくら)(?:まで|から)?[にが]?(?:なの|(?:決ま|な)ったの?)?か、?(?:を)?(?:教え|知らせ|しらせ)))[^。]*?(?:どう|何|なに|いくら|どこ|どの|だれ|誰|いつ|使え(?:る|ます)|もらえ(?:る|ます)|受けられ|必要な)[^。]*(?:教え|知らせ|しらせ)/;
/** 補助金や制度が出たら、自分が使えるかを知らせてほしい頼み（「新しい補助金が出たら、うちが使えるか教えて」）。使えるかは、待ち受けの札が言うので、待つ頼みとして読む */
const OUT_FOR_ME = /(?:補助金|助成金|給付金|支援金|手当|制度|公募|募集)[がはも]?(?:新しく|また)?(?:出|で|始ま|はじま)っ?たら、?(?:(?!いくら|いつ|どう|どこ|どの|どれ|何|なに)[^。])*(?:使え|もらえ|受けられ|申請でき|対象に)(?:る|ます|なる)?(?:もの|か)/;
/** どの案件のことか分からないときの、はじめの文 */
const WHICH = 'どの案件のことか、分かりませんでした。';
/** 何のことかを言わずに、変わったことを知らせてほしいという頼み（「何かあったら教えて」） */
export const ANYTHING = /^(?:もし|また)?、?(?:何か|なにか)が?(?:あっ|起き|おき|変わっ|かわっ)たら、?(?:教えて|おしえて|知らせて|しらせて|通知して)/;
/** どの案件のことか分からないと言い、頼み方を添える */
const whichOne = (also: readonly string[] = [], open?: ReplyAction): ChatReply => ({
  text: [`${WHICH}案件の名前を入れるか、「政策の動き」で項目を開いてから、もう一度聞いてください。`, ...also].join('\n'),
  ...(open && { action: open })
});
/** 待ち受けの使い方の答え */
const howToWait = (ctx: ChatContext): ChatReply => ({ text: standHelp(ctx), action: { label: 'ウォッチを開く', run: { kind: 'watch', target: 'w-stand' } } });

export function watchAnswer(typed: string, ctx: ChatContext): ChatReply | null {
  const { model, state, today } = ctx;
  const q = byItsName(askedPart(usualWords(typed, ctx)), ctx);
  // 開いている案件があれば、そのこと。なければ、頼み方を答える
  if (ANYTHING.test(q)) {
    const shown = watchAnswer('これに動きがあったら教えて', ctx);
    return shown && !shown.text.startsWith(WHICH) ? shown : howToWait(ctx);
  }
  const tell = /教えて|おしえて|知らせて|しらせて|通知/.test(q) && (!ASKED_AFTER.test(q) || OUT_FOR_ME.test(q));
  const add = /(足し|追加し|入れ)(て|たい)/.test(q);
  const set = WHEN_SET.test(q) && tell;
  const follow = /ウォッチ(して(?![いる]|ま[すせ])|したい)/.test(q) || (/ウォッチ(に|へ)/.test(q) && add);
  const stand = (WHEN_NEW.test(q) && tell) || /待ち受け(て(?![いる])|たい)/.test(q) || (/待ち受け(に|へ)/.test(q) && add);

  // 外す頼み：ここからは外せないので、外す場所を言う（「デジタル化補助金のウォッチをやめて」に、制度の説明で答えない）
  if (/(?:ウォッチ|待ち受け)(?:を|から|は)?[^。、]{0,6}?(?:外し|はずし|やめ|止め|消し|解除|削除|取り消)/.test(q) && !follow && !stand) {
    return { text: 'ウォッチから外すことは、ここではできません。ウォッチで、その行の「外す」（待ち受けは「待ち受けを外す」）を押すと、外れます。', action: { label: 'ウォッチを開く', run: { kind: 'watch' } } };
  }

  // 制度を名前で言った頼みは、案件にも、「締切」ということばの待ち受けにもしない。受付が終わった制度なら、制度の行の「次の回を待つ」と同じ待ち受け
  // （「持続化補助金」のように2つの制度に当たっても、待つ名前が同じなら1つ）
  const byName = progsAsked(q, ctx, { follow, set, stand, tell });
  // ほかの呼び方・前の名前・名前の似た別の補助金の名前で言われた制度
  const called = byName.length || set || stand ? calledElse(q, ctx, byName) : null;
  const unlike = called && /別の/.test(nameSaid(called, q)) ? nameSaid(called, q) : '';
  const progs = !byName.length && called ? [called] : byName;
  const [prog] = progs;
  const over = !!prog && progs.every(p => isOver(p, today) && waitWords(p) === waitWords(prog));
  // 「〜に動きがあったら教えて」「〜が決まったら教えて」と、決まった締切の無い制度の名前だけを言ったら、その名前の待ち受け
  const news = !!prog && !over && progs.length === 1 && set && !follow && !prog.deadline && !PROG_DUE.test(q);
  // 「（受付中の制度）の次の公募が始まったら教えて」：いまの回の締切ではなく、次の回の待ち受け
  const nextTurn = !!prog && !over && progs.length === 1 && !!prog.deadline && /次の|次回/.test(q);
  // 「（前の名前・ほかの呼び方・名前の似た別の補助金）が出たら・決まったら教えて」：言われた名前か、いまの名前の待ち受け（いまの受付の締切を言われたのではない）
  const present = !!called && prog === called && !over && !nextTurn && !follow && !/締め?切|〆切|しめきり|期限/.test(q) && (!byName.length || news || (!!unlike && set));
  if (prog && !over && !news && !nextTurn && !present) return unlike ? unlikeAnswer(prog, unlike, ctx) : programAnswer(progs, ctx, q);
  const byTurn = over || nextTurn;
  const next = !prog ? null : byTurn ? waitCond(prog, state.pf.pref) : present ? eitherName(prog, q, state.pf.pref) : readCond(standPhrase(q).replace(PROG_TAIL, ''), state.pf);

  // 「省エネの補助金の締切をウォッチして」「…の締切が近づいたら教えて」：「締切」は、題のことばではない。締切を除いて待ち受け、締切の足し方を言う
  const dueOf =
    next || /「/.test(q) || !(follow || (tell && NEAR_ASK.test(q)))
      ? null
      : /^(.*?[^のはがをにも、])[のはがをにも、]*(?:締め?切り?日?|〆切り?|しめきり|期限)$/.exec(standPhrase(q).replace(NEAR_ASK, ''))?.[1];
  const topic = dueOf && readCond(dueOf, state.pf).words.length ? dueOf : null;

  // 「次の公募が始まったら教えて」「この補助金をウォッチして」を、何も開かずに言われたとき（制度を開いていれば、chat/local.ts がその制度の名前にする）
  const about = standPhrase(q);
  const turn = !next && !topic && TURN.test(about);
  if (turn && stand && !follow) return howToWait(ctx);
  if (turn && follow && !/^(?:これ|それ)$/.test(about) && !ctxMatter(ctx)) return whichOne();
  // 「この件の続きが出たら教えて」「この採決の結果が出たら教えて」：「この件」ということばではなく、開いている案件の動きを待つ
  if (stand && !set && !follow && !next && !topic && POINTING.test(about) && /(?:続き|つづき|続報|その後|結果|結論|行方|ゆくえ)$/.test(about)) {
    return ctxMatter(ctx) ? watchAnswer('これに動きがあったら教えて', ctx) : whichOne();
  }

  const wish = set || follow || stand ? budgetWish(typed, stand && !set && !follow, ctx) : null;
  if ((set || follow || wish) && !next && !topic) {
    // 案件のファイルを待っている・読めなかったときは、ウォッチしている案件を、動き1件だけの代わりとして足し直さない（中身がまだ無いと言う）
    const late = mattersLate(ctx);
    const saved = late ? laterWatched(q, ctx) : null;
    if (saved && late) return laterAnswer(saved, late);
    // 国の予算の頼み：その予算の案件。記録が無ければ、似た名前のものを足さず、そう言う
    const year = wish && budgetMatter(wish, ctx);
    if (wish && (!year || year.none)) {
      if (late) return budgetLater(late);
      if (year) return { text: [year.lead, noBudgetYet(!!wish.year && wish.year.fy < (fyOf(today) ?? 0))].join('\n') };
    }
    const a = matterAnswer(year && !wish?.part ? q.replace(standPhrase(q), `「${year.m.title}」`) : q, ctx);
    if (a) return year?.lead ? { ...a, text: `${year.lead}\n${a.text}`, ...(a.unstored ? { unstored: `${year.lead}\n${a.unstored}` } : {}) } : a;
  }
  if (set || follow || stand || next || topic) {
    const p = next ? next.q : (topic ?? standPhrase(q));
    const c = next ?? (p ? readCond(p, state.pf) : null);
    // ことばから種類も対象も地域も読めず、言い方をつなぎのことばで分けただけのことばしか無ければ（どのつなぎのことばでも同じ：readsNothing）、
    // 案件の名前として聞かれたとみなす。話題の「子育て」が言う対象（子育て世帯）と、マイページの対象は、言い方から読んだものとは数えない
    // ただし、手続きのことばだけのとき（「見直し」「閣議決定」：processOnly）は、どの案件の名前でもないので、そのことばで待ち受ける（そう言う）
    const proc = (set || follow) && !next && processOnly(p, ctx);
    // 似た名前の案件が、審議の止まったもの・受付の終わった公募しか無ければ、足さずに、あることだけを言う
    const dead = (set || follow) && !next ? stoppedLike(q, ctx) : null;
    // 前の国会までにできた法律のことなら、もう公布されていることを
    const done = (set || follow) && !next ? doneSaid(q, ctx) : null;
    const also = [...(done ? [done.line] : []), ...(dead ? [similarLine(dead, ctx)] : [])];
    const unread = (set || follow || topic) && !next && !proc && (!c || readsNothing(c, p) || POINTING.test(p) || turn);
    // 略した名前で言った制度（「休眠預金をウォッチして」）
    const like = unread && follow ? progLike(p, ctx) : [];
    if (like.length) return isOver(like[0]!, today) ? watchAnswer(`${like[0]!.name}をウォッチして`, ctx) : programAnswer(like, ctx, q);
    // 制度の名前に何かを付けた頼み（「高額療養費の見直しが決まったら教えて」）は、案件の名前ではないので、そのことばで待ち受ける
    if (unread && !progStart(p, ctx)) {
      return whichOne(also, done?.open);
    }
    // 「何か出たら教えて」「新しい情報が出たら教えて」：何を待つかを言っていない
    if (!c || (!next && !topic && !proc && saysNothing(p))) return howToWait(ctx);
    // 地域だけを言ったとき（「東京都」）は、どれにも合ってしまうので足さない（ウォッチの欄で入れたときと同じ）
    if (!isSavable(c)) {
      return {
        text: `「${c.q}」は地域だけなので、待ち受けにできません。地域のほかに、種類・ことば・対象のどれか1つが要ります（「省エネの補助金」のように）。`,
        action: { label: 'ウォッチを開く', run: { kind: 'watch', target: 'w-stand' } }
      };
    }
    const same = byTurn ? namedCondition : nearCondition;
    const near = same(state.watch.conds, c);
    // マイページの設定を変えたあとで、同じことばで頼まれた：前のものと入れかわる
    const swap = swapOf(state.watch.conds, c);
    if (!near && !swap && state.watch.conds.length >= STANDS_MAX) {
      return {
        text: `待ち受けは${STANDS_MAX}件までです。ウォッチで、どれかを外してから、もう一度聞いてください。`,
        action: { label: 'ウォッチで待ち受けを見る', run: { kind: 'watch', target: 'w-stand' } }
      };
    }
    // 近い条件で待ち受けていても、このタブの中だけなら（保存できていない）、出たら知らせる約束は言わない
    const kept = !!near && onlyHere(ctx, w => !!same(w.conds, c));
    const s = near ?? c;
    const hits = hitsOf(s, model.watchIndex, today, model.themeName);
    // 合うものの名前は1行に1つ（題の中にも「、」があるので、つなげると区切りが分からない）。
    // AIが書いた題の行にだけ、題の前に［AI要約］。残りは、最後の1行に数で
    const names = hits.slice(0, 3).map(h => `・${h.c.ai ? AI_MARK_TEXT : ''}${h.c.title}`);
    // 前の読み方で保存した近い条件は、入れたことばとちがうことがある。そのときは、ちがいも言う（ウォッチの札と同じ一言）
    const gap = near ? gapNote(near, x => hitsOf(x, model.watchIndex, today, model.themeName).length, state.pf) : null;
    const head = [
      ...(over ? [`${progs.map(x => `「${x.name}」`).join('と')}の受付は、終わっています。`] : []),
      `${near ? 'すでに、近い条件で待ち受けています' : swap ? '待ち受けの条件を入れかえました' : '待ち受けに足しました'}：「${s.q}」`,
      ...(called && (byTurn || present) ? [calledLine(called, q)] : []),
      ...(proc ? [PROCESS_ONLY_LINE] : []),
      ...condLines(s, model.themeName),
      ...(gap ? [gap] : []),
      // いま合うものの並びにもある案件は、2度言わない
      ...(dead && hits.some(h => h.c.title === dead.title) ? also.slice(0, -1) : also)
    ];
    // 受付中の補助金がまだ届いていない・読めなかったら、いま合うものの数に入っていないと言う（0件とは言わない）
    const grants = grantsLate(ctx);
    // 対象を条件にしていて、だれ向けかがデータに書かれていないものも合っていれば、その数も言う（ウォッチの札と同じ一言）
    const noAud = noAudNote(hits.filter(h => h.noAud).length, hits.length, false);
    // 何にも合わないときは、合わないわけになっていることば（題に無いことば）と、外したときの数（ウォッチの下書き・札の行と同じことば）と、外し方。
    // 受付中の補助金が届いていない・読めなかったときは、「題に無い」と言い切れないので言わない
    // どの組を1つ外しても合うものが出ないとき（whole）は、ことばをどれも外した条件に合う数と、まとめて外すボタンのことを言う
    const miss = !hits.length && !grants && s.words.length ? wordMissesOf(s, model.watchIndex, today, model.themeName) : null;
    // ウォッチの行に、そのことばだけを外すボタンがあるもの（外すと、ほかの条件が残るもの）
    const off = miss?.shown.filter(f => f.rest !== null) ?? [];
    const missLines = miss
      ? [
          ...miss.shown.map(f => `${wordMissText(f)}。`),
          ...(miss.more ? [`${wordMissMoreText(miss.more)}。`] : []),
          ...(miss.whole
            ? [`${wordMissWholeText(miss.whole.rest)}。`, `ウォッチのこの待ち受けの「${wordMissDropAllName(miss.whole.words)}」を押すと、ことばをまとめて外せます。`]
            : off.length > 1
              ? [`ウォッチのこの待ち受けの「${wordMissDropName(['…'])}」のボタンで、ことばを1つずつ外せます。`]
              : off[0]
                ? [`ウォッチのこの待ち受けの「${wordMissDropName(off[0].words)}」を押すと、このことばを外せます。`]
                : [])
        ]
      : [];
    const old = oldOf(ctx);
    const now = [
      ...(hits.length ? [`${old ? `${old.day}までに集めた中では、` : ''}条件に合うものが、いま${hits.length}件あります。`, ...names, ...(hits.length > names.length ? [`ほか${hits.length - names.length}件`] : [])] : []),
      ...missLines,
      ...(noAud ? [noAud] : []),
      ...(topic ? ['締切は、「制度をさがす」で、それぞれの補助金や制度の「ウォッチする」を押すと、ウォッチに並びます。'] : []),
      ...(grants ? [LATER_GRANTS[grants]] : [])
    ];
    return {
      text: kept
        ? [...head, ...now, NOT_STORED].join('\n')
        : [...head, ...now, ...(hits.length ? [] : ['条件に合う補助金や制度が出たら、ウォッチとホームに出します。'])].join('\n'),
      // 足したのに保存できなかったら、出たら知らせる約束は言わない
      unstored: near ? undefined : [...head, ...now, NOT_STORED].join('\n'),
      unsaved: kept || undefined,
      effects: near ? undefined : [{ kind: 'add-condition', cond: c }],
      action: { label: 'ウォッチで待ち受けを見る', run: { kind: 'watch', target: 'ws-' + s.id } },
      actions: grants === 'failed' || done ? [...(grants === 'failed' ? [retryAct('jgrants')] : []), ...(done ? [done.open] : [])] : undefined
    };
  }
  if (/待ち受け(って|とは)/.test(q)) {
    return howToWait(ctx);
  }
  const sum = summaryOf(ctx);
  if (/ウォッチ|待ち受け/.test(q) && /何を|なにを|どれ|一覧|てい?(?:る|ます)|中の|いくつ|何件/.test(q)) {
    const part = (h: string, rows: string[]): string[] => (rows.length ? [h, ...rows] : []);
    const n = sum.changes.length;
    // 案件のファイルを待っている・読めなかったときは、保存してある題で数えて並べる（中身が無いので段階は言わない。0件とも言わない）
    const late = mattersLate(ctx);
    const ms = sum.matters.map(v => v.m).filter((m): m is Matter => !!m);
    const rows = late
      ? sum.matters.map(v => `・${savedAi(v.w) ? AI_MARK_TEXT : ''}${v.w.title || v.w.id}（${late === 'waiting' ? '中身を読み込んでいます…' : '中身を読み込めませんでした'}）`)
      : ms.map(m => `・${matterAiTitle(m, model.upById) ? AI_MARK_TEXT : ''}${m.title}${stepBeside(m, ctx)}`);
    // 前回からの動きを言い切るのに要るファイル（案件・受付中の補助金）が、まだ届いていない・読めなかったら、「動きはありません」とは言わない
    const unsure = fileWaits(model.data, watchNeeds(state.watch));
    // 何も置いていなければ、0件を並べず、ウォッチの画面と同じ文と、置けるもの（「前回」も、まだ無い）
    if (!rows.length && !sum.conds.length && !sum.deadlines.length) {
      return {
        text: [BAND_ANSWER.empty, '追いかけたい案件、待っている補助金や制度、申し込みの締切を、ウォッチに置けます。'].join('\n'),
        action: { label: 'ウォッチを開く', run: { kind: 'watch' } }
      };
    }
    // 帯の答えと同じ決め方（lib/watchRow.ts の bandState）：前回よりあとに集めた情報が無ければ、動いていないとは言わない
    const { checkedAt } = model.watchIndex;
    const band = bandState(n, true, { waiting: unsure.waiting.length, failed: unsure.failed.length }, { seen: state.watch.seen, checkedAt });
    const changes = [
      ...(band === 'moved' ? [`前回から、${n}件の動きがあります。`] : band === 'calm' ? [BAND_ANSWER.calm] : band === 'unread' ? [`${BAND_ANSWER.unread}${unreadText(checkedAt, today, 'ウォッチとホーム')}`] : []),
      ...(unsure.waiting.length ? [`${fileNames(unsure.waiting)}を読み込んでいます…。${n ? '読み込めたら、ほかにも動きがあるかもしれません。' : '前回からの動きは、読み込めてから分かります。'}`] : []),
      ...(unsure.failed.length ? [`${fileNames(unsure.failed)}を読み込めなかったので、前回からの動きを言い切れません。${RETRY_LINE}`] : []),
      // 「新しい情報は、まだありません。」のつづき（unreadText）は、いつ集めたものかを言っている
      ...(band === 'unread' ? [] : oldRecord(ctx))
    ];
    return {
      text: [
        `いまウォッチしているのは、案件${rows.length}件、待ち受け${sum.conds.length}件、締切${sum.deadlines.length}件です。`,
        ...part('追っている案件', rows),
        ...part('待ち受け', sum.conds.map(v => `・「${v.cond.q}」`)),
        ...part('締切', sum.deadlines.map(d => deadlineLine(d, today))),
        ...changes
      ].join('\n'),
      action: { label: 'ウォッチを開く', run: { kind: 'watch' } },
      actions: unsure.failed.length ? unsure.failed.map(retryAct) : undefined
    };
  }
  if (nearAsk(q)) {
    // 並びは締切の札と同じ（締切より前に済ませる手順の期限がまだなら、その期限の近い順。期限を過ぎたものは、受付中のもののあと）
    const list = sum.deadlines;
    // 受付中の補助金がまだ届いていない・読めなかったら、補助金の締切は、ウォッチに置いたときの日付（いまの一覧で確かめていない）
    const grants = grantsLate(ctx);
    const stale =
      grants && list.some(d => d.key.startsWith(jgrantKey('')))
        ? [`受付中の補助金（Jグランツ）を${grants === 'waiting' ? '読み込んでいるところなので' : '読み込めなかったので'}、補助金の締切は、ウォッチに置いたときの日付です。${grants === 'failed' ? RETRY_LINE : ''}`]
        : [];
    const retry = grants === 'failed' ? [retryAct('jgrants')] : undefined;
    if (list.length) {
      return {
        text: [`ウォッチしている締切は${list.length}件です。近い順に並べます。`, ...list.map(d => deadlineLine(d, today)), ...stale].join('\n'),
        action: { label: 'ウォッチで締切を見る', run: { kind: 'watch', target: 'w-dl' } },
        actions: stale.length ? retry : undefined
      };
    }
    // ウォッチしている締切が無ければ、いま受付中の制度と補助金の、締切の近いもの（chat/dues.ts）
    return nearDues(ctx, 'いま、締切をウォッチしているものはありません。「制度をさがす」で「ウォッチする」を押すと、ウォッチに並びます。');
  }
  const asked = /どうなった|その後|続報/.test(q);
  // 案件のファイルを待っている・読めなかったときは、ウォッチしている案件を、動き1件だけの代わりの中身では答えない
  const late = mattersLate(ctx);
  const later = asked && late ? laterWatched(q, ctx) : null;
  if (later && late) return laterAnswer(later, late);
  // 国の予算（「来年度の予算はどうなった？」「予算はもう成立した？」）。言われた年度の記録が無ければ、いちばん新しい予算の、いまの段階だけ（画面は動かさない）
  const said = budgetAsk(typed, today);
  const year = said && budgetMatter(said, ctx);
  if (said && late && (!year || year.none)) return budgetLater(late);
  if (year?.none) return { text: [year.lead, ...nowLines(year.m, ctx)].join('\n'), actions: [openMatter(year.m, ctx)], source: sourceOf(year.m), sources: linksOf(year.m) };
  // 「来年度の予算の規模はどうなった？」は、予算の中のことの名前からも（規模を持つ案件）
  const byPart = asked && !!said?.part;
  const budget = byPart ? null : year;
  const named = budget?.m ?? (asked && (!said || byPart) ? namedMatter(q, ctx, sum) : null);
  if (!named) return null;
  // 題が同じ案件が2つ以上あり、どれのことか決まらなければ、どれも出し手といまの状態で並べる（ちがう法案のことを答えない）
  if (Array.isArray(named)) {
    return {
      text: [`「${named[0]!.title}」という題の案件が、${named.length}件あります。それぞれのいまの状態です。`, ...twinLines(named, ctx), twinAsk(named, ctx)].join('\n'),
      sources: linksOf({ ...named[0]!, links: named.flatMap(x => x.links) })
    };
  }
  const m = named;
  const { body } = askedName(q);
  // 次の節目・次の段階の言い方は、ウォッチの案件の「次の節目」の欄と同じ（lib/matters.ts の nextWord）
  const nw = nextWord(m, today, model.upById);
  const stop = hasStages(m) ? stoppedRecord(m, today) : null;
  const lines = [
    ...(budget?.lead ? [budget.lead] : []),
    ...nowLines(m, ctx),
    ...changeLines(m, ctx),
    ...(budget || vague(body) ? [] : alsoLike(m, body.replace(BEFORE_NAME, ''), ctx)),
    'これまでの動き',
    ...[...m.events]
      .reverse()
      .slice(0, 3)
      // 出来事の文は、もとになった動きの題。AIが書いた題なら、札を前に（ウォッチの案件の「これまでの動き」と同じ）
      .map(e => `・${eventDateLabel(e.date, today)} ${eventAi(e, model.upById) ? AI_MARK_TEXT : ''}${plainRecord(e.text)}`)
  ];
  // 案件のファイルを待っている・読めなかったときの m は、動き1件だけの代わり。未定の点・次の節目は「無い」とは言わず、まだ分からないと言う
  if (late) lines.push(LATER_CONTENT[late]);
  else if (!m.open?.length) {
    // 審議が止まった案件は、未定の点が1つも無ければ、未定の点のことは言わない（ウォッチの行と同じく、これから決まることとしては読ませない）
    if (!stop) lines.push(m.open ? 'この案件で、未定とされている点はありません。' : 'この案件の未定の点は、まだ整理されていません。');
  }
  // AIが整理した点は、ウォッチの案件の札と同じことばを添える（pointLine）
  else lines.push('まだ決まっていないこと', ...m.open.map(o => pointLine(o, `${o.q}：${BASIS[o.basis]}${o.due ? `（目安：${o.due}）` : ''}`)));
  // 次の節目も、案件のファイルを読み込んでから（上の1行で言う）
  if (!late) {
    // 段階の無い案件は、次の段階も最後の段階も言わない（段階の情報が無い）
    // 審議が止まった案件は、次の節目も次の段階も言わない（撤回・廃案は、いままでどおり、先へ進まないことを言う）
    if (stop) {
      if ('end' in stop) lines.push('この先の段階には進みません。');
    } else if (nw?.kind === 'next') lines.push(`次の節目：${nw.what}`, `時期の目安：${nw.when}`, ...(nw.note ? [nw.note] : []));
    // 次の段階の時期は、かっこの中の短い言い方（文にしない：lib/matters.ts の nextWord の short）
    else if (nw?.kind === 'step') lines.push(`次の段階：${nw.what}（${nw.short}）`);
    else if (nw) lines.push(`いつから：${nw.when}`);
    else if (hasStages(m)) lines.push('最後の段階まで進んでいます。');
  }
  const watched = isWatched(ctx, m.id);
  // 案件のファイルを待っている・読めなかったときは、ウォッチしている案件と同じものかを確かめられないので、「まだウォッチしていません」とは言わない
  if (!watched && !late) lines.push('この案件は、まだウォッチしていません。ウォッチすると、動きがあったときに、ウォッチとホームに出します。');
  return {
    text: lines.join('\n'),
    action: openMatter(m, ctx),
    actions: late === 'failed' ? [retryAct('matters')] : undefined,
    source: sourceOf(m),
    sources: linksOf(m),
    ...(!askedName(q).quoted && !budget && thinLike(m, body, ctx) && { thin: { lines: [similarLine(m, ctx)], open: openMatter(m, ctx) } })
  };
}

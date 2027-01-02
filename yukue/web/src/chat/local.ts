/**
 * かんたん応答：AIを使わず、決まった規則で、このサイトのデータから答える。
 * サーバーのAIがないとき（VITE_YUKUE_API を入れずにビルドしたとき）と、AIにつながらなかったときに答える。
 * ウォッチに関わる聞き方（chat/watch.ts）は、ほかより先に見る。
 * 答えの根拠は、画面に出しているデータだけ。お金の流れの数字には、予算データ（yukue/data/budget）の出典のリンクを付ける。
 */
import { fromKana, fullNames, holdsWord, otherSpellings } from '../../../shared/spellings.ts';
import { AI_PROFILE_NONE, AUD, CHAT_FOOTNOTE, CHAT_MODE_LABEL, GROUPS, KIND, LV, typeInfo, VIEW_NAMES, type AudId, type ViewId } from '../content.ts';
import { fileUnsure } from '../data/fileState.ts';
import { loadCatalog, loadRsIndex, loadRsPayees } from '../data/lazy.ts';
import { ASK_CITY } from '../lib/about.ts';
import { apiBase } from '../lib/api.ts';
import { APPLY_HELPS, applySteps, DRAFT_HELP } from '../lib/apply.ts';
import { AI_MARK_TEXT } from '../lib/aiMark.ts';
import { callProgram } from '../lib/callProgram.ts';
import { changeOfKey, changeSay, idOfKey, placeOf, rowKey, startOrder, startSay, startsIn, startWords, toFace, widest, type Place } from '../lib/changes.ts';
import { calendarEnd, dayText, daysBetween, fyLabel, fyOf, jstDayOf, parseYmd, spanAhead } from '../lib/dates.ts';
import { rowAmt, rowWho } from '../lib/due.ts';
import { confirmNow, cutNextText, cutoffOf, fitList, groupPrograms, isOpenNow, isOver, namesDate, programsFor, statusLine, statusWord, type ProgramGroups } from '../lib/find.ts';
import { changeOf, changeSentence, changeText, sentences, type Change } from '../lib/flowDetail.ts';
import { billShort } from '../lib/flow2/bills.ts';
import { POOL_ID } from '../lib/flowModel.ts';
import { flowPageOf, pageItem, pageLead, type FlowPage } from '../lib/flowPage.ts';
import { amountText, choOf, fmtCho, pieces, sharePct, totalOf } from '../lib/format.ts';
import { bigMovesSince } from '../lib/homeNews.ts';
import { filterJGrants } from '../lib/jgrants.ts';
import { changeWords } from '../lib/money/words.ts';
import { levelText, matchPrograms, type ProgramMatch } from '../lib/match.ts';
import { hasStages, isBill } from '../lib/matters.ts';
import { cityPref } from '../lib/place.ts';
import { profileSummary, type KindId } from '../lib/profile.ts';
import { datasetsCorpus, modelCorpora, payeesCorpus, projectsCorpus } from '../lib/search/corpora.ts';
import { anyMatch, hasQuery, parseQuery } from '../lib/search/engine.ts';
import type { Corpus } from '../lib/search/types.ts';
import { tidyText } from '../lib/text.ts';
import { myApps } from '../lib/me.ts';
import { aiTitle, aiWritten, callKind, callState, changeTexts, isHttps, isPassedLaw, matterStageWord, normalizeText, safeLinks, pickByTheme, resolveBriefing, twinSeen, updateStage, type CallState } from '../lib/updates.ts';
import { HELPLINES } from '../../../shared/helplines.ts';
import { sessionKindName, sessionName } from '../../../shared/session.ts';
import { vatDescOn, vatRates, type VatRates } from '../../../shared/vatRate.ts';
import { deadlinePhrase, deadlineTile, programKey } from '../lib/watch.ts';
import { fmtYen } from '../lib/yen.ts';
import { argText, textArg } from '../state/route.ts';
import { applyProgramOf, currentFlow } from '../state/store.ts';
import type { Briefing, BudgetFile, Change as Turn, DietSession, DrillItem, FlowSource, FlowUse, JGrant, Matter, Program, RsIndexFile, SourceLink, ThemeId, UpdateItem } from '../types.ts';
import { ACTION_LABEL_RULE, retryAct, searchLabel } from './actions.ts';
import { aboutMe, ANY_TOWN, bareThing, boughtFirst, briefAsk, CHANNEL_RE, cityIn, coverAsk, dataAsk, DAY_WORD, dayAsk, doItForMeAsk, dueAsk, firmKindAsk, followAsk, foreignersIn, fundsAsk, grantRuleAsk, handoutAsk, homeThing, howAsk, isNounLike, judgeAsk, latestAsk, listAsk, localMoney, needAsk, NOT_THE_PROGRAM_RE, notifyAsk, otherAidAsk, othersAsk, ownCase, ownDataAsk, ownWish, paidAsk, paperAsk, plainNews, resultAsk, saysPlace, saysThing, sentAsk, sourceAsk, spanSaid, stateAsk, taxedAsk, thingIn, thingToBuy, toolLike, TOWN_AID_RE, townIn, WAGE_FLOOR_RE, type Follow, type VatAsk, type YearSaid, USE_RE, vatAsk, wasteAsk, watchHelpAsk, whoAsk, yearDigits, yearName, yearsSaid, type SpanSaid } from './asks.ts';
import { ansDataAge, byAge, cutOld, grantsNow, grantsSay, grantsTill, oldLead, oldOf, oldRecord, pastNow, stageNow } from './asOf.ts';
import { basicAsk, saysNation, turnsAsk, type BasicAsk } from './basics.ts';
import { billByNumber } from './billNumber.ts';
import { AGO, ansLawTime, anyLaw, askedAgo, billAnswer, billBy, billInHouse, billLate, billMentioned, billsAbout, lawFate, enactedLine, firstDiet, lateBills, lawAside, lawsPassedIn, oldBills, onOpened, saidSponsor, sponsorName, type BillHelp } from './bills.ts';
import { changesNear, contentWords, typedWords } from './changeNear.ts';
import { askingOnly, changeNamed, changeSaid, changesFor, changesMain, changesWith, lawNamesIn, saysWhich, spokenWords, taxChangesOf, turnIn, type ChangeHit, type ChangeRef } from './changeSaid.ts';
import { DRAFT_NAMES, draftBudget } from './draftBudget.ts';
import { budgetPassAsk, budgetWhenAsk, calendarLine, calendarSaid, dueAnswer } from './dues.ts';
import { flowAsk, landsAsk, landsOnly, lowAsk, paidToAsk, partOnlyAsk, partsAsk, perHeadAsk, recordAsk, spentAsk, trendAsk, type PartsAsk, whatAsk, whichYearAsk, whyAsk, withoutLands, withoutYears, yearsOnly } from './flowAsk.ts';
import { findGrants, GRANT_WHO, grantLines, grantLinks, grantNote, grantsAct, ownGrants, prefAt, prefNote, prefOf, prefShort, topicParts, type GrantsFound } from './grants.ts';
import { absentIn, crisisIn, NEEDS, needsIn, TAX, TAX_STEP, whichAsk, withoutNeeds, type Absent, wayAsk, WORK_DESK } from './needs.ts';
import { isOf, officeAsk, underOf, type OfficeAsk } from './office.ts';
import { only, plain, withoutLead } from './only.ts';
import { firstLinks, updateLinks } from './links.ts';
import { lacksIn, openedAsk, type OpenedAsk } from './opened.ts';
import { ALL_MOVES, ansDrafts, ansGone, ansLaws, ansUndecided, lawsSay } from './pageSays.ts';
import { PAST, pastSpan, type Past } from './past.ts';
import { ansRsPage, loadRsPage, openedRs, type OpenedRs, type RsPageData } from './rsPage.ts';
import { onlySaid, saidIn, statementsOf, type Said } from './said.ts';
import { kindsAsk, MORE, nameIn, sidesAsk, type Side } from './sides.ts';
import { CLOSE, ELDER, HOME, ME } from './signs.ts';
import { siteAnswer, type SiteOpen } from './site.ts';
import { besideLine, besideTax, taxedThing, taxFirst, taxLawAsk } from './taxes.ts';
import { BOTH_HOUSES, DIET_RECORD, DIET_RECORD_SAY, differAsk, SESSIONS, termAsk, termBare, termHowAsk, termLate, termSources, TERMS, type Term } from './terms.ts';
import { TALK_SOS, talkLine, UNKNOWN_LINE } from './texts.ts';
import type { ChatContext, ChatProvider, ChatReply, ReplyAction, ThinBill } from './types.ts';
import { asideIn, lessonWord, tellsAnything, urgentIn, urgentReply } from './urgent.ts';
import { vatNow, vatSays } from './vat.ts';
import { ANYTHING, asksToWatch, budgetRows, nameForms, nameSaid, nameScorer, progKey, thinBill, watchAnswer } from './watch.ts';

/** 国の借金の返済。「融資の返済」「住宅ローンの返済」「返済不要のお金」は、国の借金のことではない */
const PAYBACK = '(?<!(?:公庫|銀行|信金|金融|融資|ローン|カード|奨学金|補助金|助成金).{0,6})返済(?!不要)|利払|償還(?!払)';
const PAYBACK_RE = new RegExp(PAYBACK);
/**
 * 質問のことばから分野を当てる（上から順に見る）。予算の名前（分野・内訳・財源）が出てこない質問に使う。
 * 分野の予算の名前と内訳に出てこないことば（「半導体」など）は入れない（その分野の答えと画面は、聞かれたことを言っていない）
 */
const THEME_RE: readonly (readonly [ThemeId, RegExp])[] = [
  ['debt', new RegExp(`借金|${PAYBACK}|国債費`)],
  ['social', /社会保障|年金|医療|介護|子育て|こども|子ども|児童|福祉/],
  ['defense', /防衛|自衛隊/],
  ['local', /地方|交付税|自治体/],
  ['infra', /公共事業|道路|防災|インフラ/],
  ['edu', /教育|科学|大学|高校|学校|研究/],
  ['industry', /産業|エネルギー|農業|中小企業/]
];

/** 質問に出てくる、分野のことば（「年金」） */
const themeWord = (q: string): string | undefined => THEME_RE.map(([, re]) => re.exec(q)?.[0]).find(Boolean);

/** 分野のことばが、長い語の一部ではないか（すぐあとの「費」「予算」「関係」などは、語の終わりとみる。「国の借金返済」「公教育」のような、前につく語は問わない） */
const themeAlone = (q: string, w: string): boolean => /^(?:関係|費(?!用|の?控除)|予算|支出|分野|政策|$|[^\p{Script=Han}\p{Script=Katakana}ー])/u.test(q.slice(q.indexOf(w) + w.length));

/** 「税」「税金」「税制」だけで聞いているか（「税に関係する動き」。「消費税」「減税」「増税」は、語の一部） */
const TAX_ALONE_RE = /(?<![\p{Script=Han}\p{Script=Katakana}ー])税(?:金|制)?(?![\p{Script=Han}\p{Script=Katakana}ー])/u;
const TAX_TOPIC_RE = /^(?:税金|税制)$/;
/** 毎年12月の「税制改正の大綱」のことを聞いているか（「税制改正大綱は？」「税制改正はいつ決まる？」「税制改正の動きは？」）。「税制改正の要望」「税制改正法」は、大綱のことではない */
const OUTLINE_RE = /税制(?:改正の?)?大綱|税制改正案?(?!の?(?:要望|法|記録|発表))/;

const matchTheme = (q: string, ctx: ChatContext): ThemeId | undefined =>
  THEME_RE.find(([id, re]) => re.test(q) && ctx.model.useById.has(id))?.[0];

/** 質問に出てくる予算の名前。kind が item のとき、id は内訳の入っている分野、item は内訳の id。at・len は質問の中の位置と長さ */
export interface BudgetName {
  kind: 'use' | 'item' | 'src';
  id: string;
  item?: string;
  at: number;
  len: number;
}

/**
 * 質問に出てくる予算の名前（分野の名前と正式な名前、内訳の名前、財源の名前・短い名前・別名）を、出てくる順に返す。
 * 重なるときは長いほうだけを取る（「国債費」の中の「国債」、「その他の税」の中の「その他」は数えない）。
 * 同じところに同じ長さの名前があれば、分野・内訳・財源の順に先のもの（分野「地方交付税」と内訳「地方交付税」なら分野）。
 * 財源の名前のすぐあとに「費」が続くもの（「公債費」）は、財源の話ではないので数えない。「医療費控除」の「医療」も、国の予算の話ではない
 */
export function budgetNamesIn(q: string, budget: BudgetFile): BudgetName[] {
  const words: (Omit<BudgetName, 'at' | 'len'> & { w: string | undefined })[] = [];
  for (const u of budget.use) {
    words.push({ kind: 'use', id: u.id, w: u.name }, { kind: 'use', id: u.id, w: u.long });
    for (const it of u.drill?.items ?? []) words.push({ kind: 'item', id: u.id, item: it.id, w: it.name });
  }
  for (const s of budget.src) for (const w of [s.name, s.short, ...(s.alias ?? [])]) words.push({ kind: 'src', id: s.id, w });
  const hits: BudgetName[] = [];
  for (const { w, ...name } of words) {
    if (!w) continue;
    for (let at = q.indexOf(w); at >= 0; at = q.indexOf(w, at + 1)) {
      if (name.kind === 'src' ? q[at + w.length] === '費' : /^費の?控除/.test(q.slice(at + w.length))) continue;
      hits.push({ ...name, at, len: w.length });
    }
  }
  const inside = (h: BudgetName, o: BudgetName): boolean => o.at <= h.at && h.at + h.len <= o.at + o.len;
  return hits.filter((h, i) => !hits.some((o, j) => j !== i && inside(h, o) && (o.len > h.len || j < i))).sort((a, b) => a.at - b.at);
}

/**
 * 質問に出てくる、予算の名前の部分（「子ども・子育て」の「子育て」、「義務教育（先生の給与）」の「義務教育」、分野「教育・科学」の「教育」）。
 * かっこの中と、終わりの「など」「への助成」を外し、「・」で分けた2字以上のもの。同じ部分がほかの名前にもあれば（「エネルギー」）使わない。
 * 語の一部（「子ども手当」の「子ども」）は数えない。すぐあとの「費」「予算」「支出」は、語の終わりとみる（「教育費」）。
 * items なら、内訳の名前の部分だけ
 */
function budgetPartsIn(question: string, budget: BudgetFile, items = false): BudgetName[] {
  // 「こども予算」の「こども」は、内訳「子ども・子育て」の「子ども」（字の数は同じ）
  const q = question.replaceAll('こども', '子ども');
  const all: { w: string; name: Omit<BudgetName, 'at' | 'len'> }[] = [];
  const full = new Set<string>();
  const add = (name: string, id: Omit<BudgetName, 'at' | 'len'>): void => {
    full.add(name);
    const parts = name.replace(/（[^（）]*）/g, '').split('・').map(x => x.replace(/(?:など)?(?:への.+)?$/, ''));
    for (const w of parts) if ([...w].length >= 2) all.push({ w, name: id });
  };
  for (const u of budget.use) {
    add(u.name, { kind: 'use', id: u.id });
    for (const it of u.drill?.items ?? []) add(it.name, { kind: 'item', id: u.id, item: it.id });
  }
  const out: BudgetName[] = [];
  for (const { w, name } of all) {
    if (full.has(w) || all.some(x => x.w === w && x.name !== name) || (items && name.kind !== 'item')) continue;
    for (let at = q.indexOf(w); at >= 0; at = q.indexOf(w, at + 1)) {
      const tail = /^(?:関係費|費(?!用)|予算|支出)/.exec(q.slice(at + w.length))?.[0].length ?? 0;
      if (standsAlone(q, at, w.length + tail)) out.push({ ...name, at, len: w.length });
    }
  }
  const inside = (h: BudgetName, o: BudgetName): boolean => o.len > h.len && o.at <= h.at && h.at + h.len <= o.at + o.len;
  return out.filter(h => !out.some(o => inside(h, o))).sort((a, b) => a.at - b.at);
}

/** at から len 字のことばが、漢字・カタカナ・英数字の続きの一部ではないか（「厚生年金」の「年金」、「年金機構」の「年金」は、語の一部） */
const standsAlone = (q: string, at: number, len: number): boolean => !WORD_CHAR.test(q[at - 1] ?? '') && !WORD_CHAR.test(q[at + len] ?? '');
const WORD_CHAR = /[\p{Script=Han}\p{Script=Katakana}ーA-Za-z0-9Ａ-Ｚａ-ｚ０-９]/u;

/** 質問の中の、制度の名前（「（老齢）」のような終わりのかっこを外した名前も）が書いてある所（はじめと終わりの位置） */
function programNameSpans(q: string, programs: readonly Program[]): [number, number][] {
  const out: [number, number][] = [];
  for (const p of programs) {
    for (const w of [p.name, p.name.replace(/（[^（）]*）$/, '')]) {
      const at = q.indexOf(w);
      if (at >= 0) out.push([at, at + w.length]);
    }
  }
  return out;
}

/** 「いちばん大きい」「多い順」などのことば（「手順」は、ちがう） */
const BIGGEST_RE = /一番|いちばん|最大|大きい|おおきい|多い|おおい|(?<!手)順/;

/** 予算と税のことだけを言う語（くらべる質問に出てきても、ほかの話題ではない） */
const MONEY_WORD_RE = /^(?:[0-9０-９一二三四五]+番目|事業費)$|^(?:国の?|一般会計|特別会計)?(?:予算|税金|税収|税|国税|収入|歳入|歳出|支出|国費|分野|項目|内訳|金額|総額|割合|順番|会計|使途|用途|公費|財政|出費|負担|増減|増加|減少|上昇|増額|減額)+(?:額|費|順|先)?$/;

/** 予算と税のことではない語が、くらべるものとして出てくるか（「一番多い病気は」の「病気」。前のかな（「多い」）は見ず、後ろが助詞か語の切れ目のまとまりだけ） */
function otherThanMoney(rest: string): boolean {
  if (/値[上下]が|締め?切|期限|窓口/.test(rest)) return true;
  for (const m of rest.matchAll(RUN_RE)) {
    const end = m.index + m[0].length;
    const after = /^[ぁ-ゟ]*/.exec(rest.slice(end, end + KANA_LOOK + 1))![0];
    if ((after ? PARTICLE_AFTER.test(after) : bound(rest[end])) && topicRun(m[0]) && !MONEY_WORD_RE.test(m[0])) return true;
  }
  return false;
}

/** 項目をくらべるものさし：いちばん小さい・いちばん増えた・いちばん減った・増減の両方。hard は、決まりでは答えられないもの（「増えた額がいちばん小さい」） */
type Rank = 'small' | 'up' | 'down' | 'both' | 'hard';

/**
 * 「いちばん大きい」ではないほうの、くらべる聞き方（「一番小さい支出は？」「いちばん減った予算は？」「増えたのは？」）。
 * どれのことでもなければ null（「大きい」「多い」だけなら、これまでどおり大きい順で答える）
 */
function rankOf(rest: string): Rank | null {
  const r = rest.replace(/[増減]税/g, '税');
  const small = /(?:小さ|ちいさ|少な|すくな)(?!く)|最小|最少/.test(r);
  const up = /増|ふえ|伸び|上が|(?:大き|多)くな/.test(r);
  const down = /減|へっ|へら|下が|削|(?:小さ|ちいさ|少な|すくな)くな/.test(r);
  if (!up && !down) return small ? 'small' : null;
  // 「税収はいくら増えた？」は、どれが増えたかを聞いていない
  if (!BIGGEST_RE.test(r) && !small && !/もっとも|最も|(?:増え|ふえ|伸び|増やされ|減っ|へっ|減らされ|削られ|上がっ|下がっ|増加し|減少し)た(?:の[はが]|もの|ところ|支出|予算|使いみち|分野|項目|税|財源|収入)/.test(r)) return null;
  if (small || /なぜ|どうして|理由|いつ/.test(r)) return 'hard';
  return up && down ? 'both' : up ? 'up' : 'down';
}

/**
 * これまでに借りた合計（残高）を聞くことば。「国の借金はいくら？」も、残高を聞いている（「国債はいくら？」は、財源の国債のこと）。
 * 「発行」「今年度」のように、新しく借りる分を聞いているとき（NEW_DEBT_RE）は、残高のことを言わない
 * 「国の借金は増えている？」「1人あたりの借金は？」「借金1300兆円から資産を引いたら？」も、同じ
 */
const WHOLE_DEBT_RE = /残高|総額|合計|全部|ぜんぶ|累積|累計|これまで|たまっ|(?:人|ひとり)(?:あたり|当たり|当り)|借金[はがも]?(?:増|減|ふえ|へっ|過去|今まで|いままで|歴代|史上|年々|ずっと|どんどん)|借金(?:は|って)?(?:いま|今)?(?:いくら|どれくらい|どのくらい|どれだけ|何兆)|(?:いくら|どれくらい|どのくらい|どれだけ|何兆円?)(?:の|も)?(?:お)?借金|借金(?:だらけ|漬け|づけ|まみれ|大国)|推移|[0-9,]{3,5}兆円?[^。?？!！]{0,8}(?:借金|国債)|(?:借金|国債)[^。?？!！]{0,6}[0-9,]{3,5}兆|(?:1人|一人|ひとり)[^。?？!！]{0,4}(?:[0-9,]+|[一二三四五六七八九十百千]+|(?:いっ)?せん|なんびゃく)(?:万|まん)|資産|差し?引き/;
const NEW_DEBT_RE = /発行|新し|今年|令和|年度/;

const matchAud = (q: string): AudId =>
  /NPO|ＮＰＯ|(?:任意|市民|ボランティア|支援|非営利|地域)の?団体|(?:子ども|こども)食堂/i.test(q) && !/中小|事業者|会社/.test(q)
    ? 'npo'
    : otherAud(q);
const otherAud = (q: string): AudId =>
  /子育て|こども|子ども|家庭|出産(?!業)/.test(q)
    ? 'family'
    : /中小|事業|企業|会社(?!員|勤め|づとめ)|店|フリーランス|自営業|商売|美容[室院]|理容|床屋|カフェ|レストラン|ホテル|旅館|民宿|工場|クリニック|歯科|整骨院|(?:製造|建設|運送|小売|飲食|宿泊|サービス)業/.test(q)
      ? 'biz'
      : /NPO|ＮＰＯ|団体|法人/i.test(q)
        ? 'npo'
        : /自治体|市町村/.test(q)
          ? 'local'
          : /個人|自分|学び|医療費/.test(q)
            ? 'person'
            : 'all';

/** 公募・意見募集の、きょうの状態（政策の動きの行と同じ：同じ件の知らせと読み合わせ、同じ公募の制度の締切の時刻と手順の期限も読む） */
function callNow(u: UpdateItem, ctx: ChatContext): CallState | null {
  const seen = twinSeen(u, ctx.model.upById).item;
  return callState(seen, ctx.today, callProgram(seen, ctx.model));
}

/**
 * かっこの中で言う段階。公募・意見募集は、きょうの状態と日付（「意見募集中・12月18日まで」「公募は12月11日で終了」。
 * 締切の日付がなければ、状態は言わず「公募」「意見募集」）。同じ公募の、人が確かめた制度に締切より前の手順の期限があれば、
 * そのことも（「公募中・12月15日まで・依頼済みの人だけ」。lib/callProgram.ts）。ほかの段階は、政策の動きの行と同じことば。
 * どれも lib/updates.ts の callState・updateStage の決まり
 */
const stageWord = (u: UpdateItem, ctx: ChatContext): string | null => callNow(u, ctx)?.note ?? updateStage(u, ctx.model.matterOf(u.id))?.word ?? null;

/** 「（国会審議）」「（意見募集中・12月18日まで）」のように段階を添える。段階のない発表には何も付けない */
const stageNote = (u: UpdateItem, ctx: ChatContext): string => {
  const s = stageWord(u, ctx);
  return s ? `（${s}）` : '';
};

/** AIが書いた文の前に付ける印（政策の動きの行の「AI要約」の札と同じ） */
const aiMark = (ai: boolean): string => (ai ? AI_MARK_TEXT : '');

const NOT_IN_DATA = 'その条件に合う動きは、このサイトのデータにはありません。';

/**
 * 予算データの出典（budget.sources）のうち、id で指したものをリンクにする（重なりなし、https だけ）。
 * mof-stat19（各年度の当初予算の推移）・mof-basic-bond（国債の推移）・stat-pop（人口）・mof-point（税の内訳）は yukue/docs/budget-sources.md の id。
 */
function budgetLinks(ctx: ChatContext, ids: readonly (string | undefined)[]): SourceLink[] | undefined {
  const all = ctx.model.budget.sources ?? [];
  const out: SourceLink[] = [];
  for (const id of ids) {
    const s = id ? all.find(x => x.id === id) : undefined;
    if (s && isHttps(s.url) && !out.some(o => o.url === s.url)) out.push({ name: s.name, url: s.url });
  }
  return out.length ? out : undefined;
}

/**
 * 前年度の当初予算からの増減の文。データの正確な金額（exact）の差だけを使う（推移の丸めた値どうしは引かない）。
 * 正確な金額のない項目は、何も言わない（空の文字列）
 */
const changeLine = (c: Pick<Change, 'sen' | 'rate'> | null): string =>
  !c ? '' : c.sen === 0 ? '前年度の当初予算と同じ額です。' : `前年度の当初予算と比べると、${changeSentence(c)}です。`;

/**
 * 質問の中の、かぎかっこで囲んだ題（はじめの「から、対になる」まで）。題の中の「」も、そのまま題に入れる
 * （「「日本国と…協定」第2条に基づく…について」をわかりやすく説明して、の外側のかっこの中。閣議の案件には、題が「」で始まるものがある）。
 * 対になる」が無ければ、はじめの」まで。中が空なら undefined
 */
export function quotedTitle(q: string): string | undefined {
  const start = q.indexOf('「');
  if (start < 0) return undefined;
  let depth = 0;
  for (let i = start; i < q.length; i++) {
    if (q[i] === '「') depth++;
    else if (q[i] === '」' && --depth === 0) return q.slice(start + 1, i) || undefined;
  }
  return (/「(.+?)」/.exec(q) ?? [])[1];
}

/** かぎかっこの中が、題や名前ではなく、だれかの言ったこと（「…」って言われた・「…」で終わり） */
const SPOKEN_RE = /」(?:って(?!何|なに|どう|いつ|だれ|誰|いくら)|と(?:、)?(?:だけ)?(?:言|い[っわ]|怒|どな|怒鳴|返|繰り返|ば(?:か|っか)り)|の一点張り|で(?:終|おわ|止ま|とま|済|返さ)|だ(?:って|と))/;

/**
 * ことばでサイトの中をさがして、1件でも当たるか（「さがす」の画面と同じさがし方：lib/search）。
 * localAnswer は、規則の知らない話題のことばを、これでたしかめてから、さがすボタンを先に出す。
 * null は、読めていないファイルがあって、当たるかどうかを調べきれなかったとき（「見つかりませんでした」とは言わない）
 */
export type SiteHits = (words: string) => boolean | null;

/**
 * 行政事業レビューのデータの読み方。あとから読む大きなファイルなので、まだ読んでいなければ undefined、読めなければ null
 *   ・index：一覧（事業の数と、府省ごとの額）。無ければ、額を言わずに、一覧の画面へ案内する（ansOffice）
 *   ・page：「事業と支出先」で開いている1件の、その画面のデータ（chat/rsPage.ts）
 */
export interface RsReader {
  index: () => RsIndexFile | null | undefined;
  page: () => RsPageData | null | undefined;
}
const NO_RS: RsReader = { index: () => undefined, page: () => undefined };

/**
 * 同じものの、ほかの言い方。答える前に、名前のほうにそろえる（略した呼び名の「もの補助」「公選法」と、ひらがなで打った「じどうてあて」は、shared/spellings.ts の fullNames・fromKana）
 *   ・よくある書きまちがい（「住宅確保給付金」）
 *   ・予算の分野の名前に「支援」を付けた言い方で、予算・動き・法律を聞いているとき（「子育て支援の予算は？」）。「子育て支援は？」は、使える制度のこと
 *   ・「消費税の地方分」は、地方消費税のこと
 *   ・「少子化対策」は、予算の書類の「少子化対策費」が子ども・子育てのことなので、予算を聞いているときだけ。「少子化対策の動きは？」は、そのことばのままさがす
 *   ・予算の書類の「地方交付税交付金等」と、「私学助成」（予算の内訳の「国立大学・私学などへの助成」に入っている）は、国のお金の額のこと
 *   ・「おととし」は「一昨年」のこと（かなのままだと、時のことばと分からない）
 *   ・「動きません」は、動かないこと（「動き」は、政策の動きを聞くことば）
 *   ・「ウォッチしといて」は、「ウォッチしておいて」
 *   ・「取り下げられた法案」は、国会の記録のことばの「撤回」
 * そのほか、前に付く呼びかけ（「すみません、」。only.ts の withoutLead）は外し、年の数は数字の書き方にそろえる（「二年前」「R5年度」。asks.ts の yearDigits。かぎかっこで引いた題は、そのまま）
 */
const SAID_AS: readonly (readonly [RegExp, string])[] = [
  // 「お米の法律は？」「お米の決まりは変わった？」：題にあることばで
  [/^お?米(?=の(?:法律|法案))/, '食糧'],
  [/^お?米の(?:決まり|ルール)(?=は|って|が)/, '食糧の法律'],
  [/皇室典範(?=(?:は|って|が)(?:もう|どう)?(?:変わ|改正|見直|[?？]|$))/g, '皇室典範の法律'],
  [/皇室典範の見直し/g, '皇室典範の改正'],
  // 「一人親方が使える補助金は？」：人を雇わずに働く、大工や左官のこと。労災と、変わることを聞いていれば、そのまま（法律の説明に、その名前で書いてある）
  [/(?:ひとり|[一1]人)親方(?!.*(?:労災|変わ|法律))(?=.*(?:補助金|助成金|給付金|支援金|制度|使え|もらえ))/g, '個人事業主'],
  // 「労災で夫を亡くしたときの年金は？」の「夫」は、亡くなった人。「夫の労災の年金」（妻を亡くした夫が受ける年金）のことではない
  [/(?:夫|旦那(?:さん)?|主人)(?=(?:を|が|は)[^、。?？]{0,12}(?:亡|死[なにぬん]))(?:(?<=労災.*)|(?=.*労災))/g, '家族'],
  [/住宅確保給付金/g, '住居確保給付金'],
  [/(?<=失業|雇用|労災|国民健康|介護)保健(?!施設|福祉|師|所)/g, '保険'],
  [/消費税の(?:うちの?、?)?地方(?:の|に(?:行く|いく|入る|回る))?分/g, '地方消費税'],
  [/子育て支援(?=費|の(?:予算|お金|動き|うごき|ニュース|法律|法案))/g, '子ども・子育て'],
  [/少子化対策(?=費|の(?:予算|お金))/g, '子ども・子育て'],
  [/中小企業支援(?=費|の(?:予算|お金|動き|うごき|ニュース|法律|法案))/g, '中小企業'],
  [/地方交付税交付金(?:等|など)?/g, '地方交付税'],
  [/(?:私学|私立(?:大学|学校)への)助成[金費]?/g, '国立大学・私学などへの助成'],
  [/おととし/g, '一昨年'],
  // 変わることの名前「2026年度の追加の予算（第2次補正）」と、「二次補正はいつ成立した？」「2次補正はどうなる？」
  [/追加の予算[（(](第[1-9一二三四]次補正)[）)]/g, '$1予算'],
  [/第?([1-9一二三四])次補正(?!後|[\p{Script=Han}])/gu, '第$1次補正予算'],
  // 「補正予算（第1号）」は、第1次補正予算のこと（題をかぎかっこで引いていれば、そのまま）
  [/補正予算(案?)[（(]第([1-9一二三四])号[）)](?!」)/g, '第$2次補正予算$1'],
  // ひらがな・略した呼び名・うろおぼえの名前（「はらった ねんきん」「生活ほご」「児扶手」「年金生活者なんとか給付金」）
  [/ねんきん(?!ネット|定期便|特別便|ダイヤル)/g, '年金'],
  [/生活ほご/g, '生活保護'],
  [/児扶手(?!当)/g, '児童扶養手当'],
  [/年金生活者(?:なんとか|何とか|なんちゃら|ナントカ|なんたら)給付金/g, '年金生活者支援給付金'],
  [/しょうぼうしゃ/g, '消防車'],
  [/とうゆ(?:だい|代)/g, '灯油代'],
  // 「取り下げられた法案は？」は、「撤回」のこと
  [/取り?下げ(?:られた|になった|た)(?=(?:法律?|議)案)/g, '撤回された'],
  // 「ウォッチしといて」「教えといて」
  [/(?<=[しれえ])(?<!わたし|あたし|だれ|[こそあおか]れ)とい(?=て)/g, 'ておい'],
  // 「体が動きません」は、政策の動きのことではない
  [/動き(?=ませ)/g, '動いてい'],
  // 「食品の消費税はどうなった？」を、食品の表示の決まりのことにしない
  [/(?<![\p{Script=Han}ー])食品(?=の?消費税)/gu, '食料品'],
  // 「会社の税金は？」「お酒にかかる税金は？」：その税の名前で。「会社の税金の払い方」は、手続きのこと（chat/needs.ts の ABSENT）
  ...(
    [
      ['(?:株式会社|会社|法人|企業)', '法人税'],
      ['(?:消費|買い?物)', '消費税'],
      ['酒', '酒税'],
      ['(?:たばこ|タバコ|煙草)', 'たばこ税'],
      ['ガソリン', 'ガソリン税'],
      ['復興', '復興特別所得税']
    ] as const
  ).map(([thing, tax]) => [new RegExp(`(?<![\\p{Script=Han}\\p{Script=Katakana}ー])${thing}(?:の|に(?:かか|掛か)る)税金?(?![\\p{Script=Han}ー]|${TAX_STEP})`, 'gu'), tax] as const),
  // 「車の法案は？」は、名前に「自動車」がある法案のこと（1字のことばは、話題として読まない：chat/bills.ts の topicOf）
  [/(?<![\p{Script=Han}\p{Script=Katakana}ー])(?:車|くるま|クルマ)(?=(?:の|に関する|をめぐる)(?:法律?案|法改正))/gu, '自動車'],
  // 「改正育児・介護休業法はいつ施行？」は、その法律の改正のこと
  [/(?<![\p{Script=Han}\p{Script=Katakana}ー・「])改正([\p{Script=Han}\p{Script=Katakana}ー・]{1,20}?(?:(?<=医療)|(?<![方手技療作製司立違合適]))法)(?=の(?!改正)|[はがもをで]|って|について|[、。?？\s]|$)/gu, '$1の改正']
];

export function localAnswer(typed: string, ctx: ChatContext, hits: SiteHits = w => heldOrUnsure(w, ctx), rs: RsReader = NO_RS): ChatReply {
  // 議案の番号を言っていれば、その法案を開いて聞いたときと同じ答え
  const byNo = billByNumber(typed, ctx);
  if (byNo) return 'reply' in byNo ? byNo.reply : byNo.tell(localAnswer(byNo.q, byNo.ctx, hits, rs));
  const { thin, ...a } = answerTo(typed, ctx, hits, rs);
  return thin ? besideThin(typed, a, thin, ctx, hits, rs) : a;
}

/** このサイトの記録に、そのことばが無いと言うだけの答え */
const NO_RECORD_RE = /このサイトの記録.*にはありません/;
/**
 * 名前にそのことばがあるだけの、題だけの法案（thin）を答える a より、中身のある答え（題だけの法案をわきに置いたときの答え）を先に。法案のことは、そのあとに短く添える
 * （「教育の法案は？」に、教育・科学の動きと、名前に「教育」が入った、引き継がれた案）。ほかに中身のある答えが無ければ、a のまま。
 * 「高額療養費の法案は？」のように、法案と言われたら、制度の説明ではなく、その法案のこと
 */
function besideThin(typed: string, a: ChatReply, { lines, word, ids, open }: ThinBill, ctx: ChatContext, hits: SiteHits, rs: RsReader): ChatReply {
  const aside = new Set([...(ids ?? []), ...ctx.model.matters.filter(m => thinBill(m, ctx)).map(m => m.id)]);
  const { thin: _, ...b } = answerTo(typed, { ...ctx, aside }, hits, rs);
  const bill = /法律?案/.test(typed);
  const more = open ? [{ ...open, label: '名前の近い法案を開く' }] : [];
  // 規則では答えられなくても、変わることの説明に出てくる行（changeLate）があれば、その行だけを
  const unknown = b.text.startsWith(UNKNOWN_LINE);
  const rows = unknown && b.actions?.[0]?.run.kind === 'update' ? b.text.slice(UNKNOWN_LINE.length) : '';
  const told = rows || (unknown || NOT_HERE_RE.test(b.text) || NO_RECORD_RE.test(b.text) || (bill && b.action?.run.kind === 'program') ? '' : b.text);
  if (told) return { ...b, text: [told, ...lines].join('\n'), actions: [...(b.actions ?? []), ...more] };
  // 「所得税の改正は？」：そのことばが、変わることの説明に出てくれば、それを
  const list = word && !bill ? changeList([word], changesWith([word], ctx.model.visibleUpdates), false, ctx, typed) : null;
  return list ? withChanges({ ...list, text: [list.text, ...lines].join('\n') }, { ...a, action: undefined, actions: [...more, ...(a.actions ?? [])] }) : a;
}

function answerTo(typed: string, ctx: ChatContext, hits: SiteHits, rs: RsReader): ChatReply {
  const asked = fullNames(fromKana(withoutLead(typed)));
  const said = SAID_AS.reduce((q, [re, name]) => q.replace(re, name), asked.includes('「') ? asked : yearDigits(asked));
  // 「政府案はいつ決まる？」「政府案が決まったら教えて」は、国の予算の政府案（法案を開いていれば、その法案のこと）
  const question = openedMove(ctx)
    ? said
    : said
        .replace(/^(?:国の)?政府案(?=(?:は|が|って|を|について|の(?:閣議)?(?:決定|発表))|[、。？?！!\s]|$)/, '予算の政府案')
        // 「予算案はいくら？」「政府予算案の総額は？」：これから決まる、来年度の予算の額のこと。「令和9年度予算案はいくら？」は、言われた年度の
        .replace(
          /^(?:国の)?((?:(?:令和|平成)?(?:元|\d+)年度?|(?:再?来|今|本|去|昨|一昨)年度?)の?)?(?:国の)?(?:政府)?予算案(?=(?:は|って)?、?(?:いくら|何兆円|どのくらい|どれくらい)|の(?:総額|規模|金額|額|内訳|中身|内容))/,
          (_, year: string | undefined) => `${(year ?? '来年度').replace(/の$/, '')}の予算`
        );
  const a = answerOf(question, ctx, hits, rs);
  const unknown = a.text.startsWith(UNKNOWN_LINE);
  const run = a.action?.run;
  const news = run?.kind === 'updates' && run.type !== 'tax' ? run : null;
  const none = a.text.endsWith(NOT_IN_DATA) || a.text.includes('見つかりませんでした。');
  const flow = isFlow(a.action) || isFlow(a.actions?.[0]);
  // 「年金法はどうなった？」「医療法は成立した？」：法律の名前の中のことばの予算や、分野の動きで答えない。税の名前（「消費税法は？」）は、その税のこと
  const fate = (flow && !(run?.kind === 'flow' && question.includes('税法'))) || unknown || news || none ? lawFate(question, ctx, hits, flow) : null;
  if (fate) return fate;
  if (flow && !vatOf(question, ctx)) return (MONEY_ASK_RE.test(question) ? null : changeInstead(question, ctx)) ?? nearInstead(question, a, ctx) ?? flowReply(question, a, ctx);
  if (a.text.includes(ASIDE_SOS) || a.text.includes(TALK_SOS)) return a;
  // ほかの規則では答えられないか、新しい動きを並べるだけになる質問に、改正の記録がある法律の名前があれば、その法案のこと（「国籍法は、国会でどうなってる？」「ニュースで見たけど、国籍法って変わるの？」）
  const instead = a.text.includes('見つかりませんでした。かわりに');
  const listed = (run?.kind === 'updates' && run.theme === 'all') || instead;
  // かぎかっこの中が、法律の名前だけなら（「ニュースで「国籍法改正」って見たけど何？」）、題を引いたのではない
  const bare = question.replace(/「([\p{Script=Han}\p{Script=Katakana}ー]{2,20}法(?:の?(?:一部)?改正(?:法?案)?)?)」/gu, '$1');
  const bill = (unknown || listed) && !bare.includes('「') ? billMentioned(bare, ctx, true) : null;
  if (bill && bill !== question) return withAgo(withLack(answerOf(bill, ctx, hits, rs), question, ctx), question, ctx);
  // 話題のことばを言った法案（「選挙の法案はいつ成立する？」「献金の法案は？」）。税の動きの並びは、そのまま（呼び方で当たる法案だけより、もれが無い）
  const late = unknown || news || instead || a.text.endsWith(NOT_IN_DATA) ? billLate(question, ctx, m => billInside(m, ctx, hits, rs), !!news && news.theme !== 'all') : null;
  if (late) return late;
  // ほかの規則では答えられない質問のことばが、法律や案の中身に書いてあれば、それを
  const change = changeLate(question, a, ctx) ?? (listed || run?.kind === 'programs' ? changeInstead(question, ctx) : null) ?? nearInstead(question, a, ctx);
  if (change) return change;
  if (!unknown) return a;
  // 制度を開いているときの、読み取れない質問（「振込先を子ども名義の口座にしたい」）：聞かれたことばのある文が、その制度の説明にあれば、その文を
  const p = openedProgram(ctx);
  const inside = p && onlyOf(question, p, ctx) && saidOn(question, p, ctx);
  if (inside) return ansSaid(inside, p, ctx, a.actions);
  // 1件を開いているときの、読み取れない質問（「浪人は？」）には、開いているもののことを聞くときの聞き方も
  const how = howToAsk(ctx);
  // 困りごとの言い方は数えきれないので、困りごとかどうかまで読めなくても、何かを話している文なら、話を聞いてもらえる所を、終わりに1行（「冬なのに灯油を買えなくて、厚着しています」）
  const talk = tellsAnything(question);
  return {
    ...a,
    text: [a.text, how, talk ? TALK_SOS : ''].filter(Boolean).join('\n'),
    ...(talk ? { sources: [...(a.sources ?? []), HELPLINES.life.pages[0]!] } : {})
  };
}

/** 制度の説明の中の、聞かれたことばのある文（chat/said.ts）。shown（答え）に、もうある文は引かない。無ければ null */
const saidOn = (q: string, p: Program, ctx: ChatContext, shown = '', least?: number): Said | null => saidIn(q, saysOf(p, ctx), shown, least);
/** 制度の説明の文。papers を外すと、そろえる書類を除く（「飲食店が使える補助金は？」に、許可証の説明にだけ「飲食店」とある制度を出さない） */
const saysOf = (p: Program, ctx: ChatContext, papers = true): string[] => statementsOf(p, confirmNow(p, ctx.state.pf, ctx.today), isOver(p, ctx.today), papers);
/** 質問が、その制度の説明にあることだけを言っているか（ほかの話ではないか） */
const onlyOf = (q: string, p: Program, ctx: ChatContext): boolean => !WAGE_FLOOR_RE.test(q) && onlySaid(q, saysOf(p, ctx), [p.name, ...(p.aka ?? [])].join('、'));
const saidWords = (s: Said): string => s.words.map(w => `「${w}」`).join('と');
const saidRows = (s: Said): string => s.lines.map(x => `・${x}`).join('\n');
/** 開いている制度の説明から、聞かれたことばのある文を引いた答え。それが答えになるかは決められないので、そうは言わない */
const ansSaid = (s: Said, p: Program, ctx: ChatContext, more: readonly ReplyAction[] = []): ChatReply => ({
  text: `いま開いている「${p.name}」の説明には、${saidWords(s)}のことが、次のように書かれています。ここにないことは、公式ページで確かめてください。\n${saidRows(s)}`,
  actions: [...(programAct(p, ctx).actions ?? []), ...more],
  sources: programLinks([p])
});

/** 開いている1件のことを聞くときの、聞き方の例。何も開いていなければ ''（題しか載せていない発表も） */
function howToAsk(ctx: ChatContext): string {
  const p = openedProgram(ctx);
  if (p) return `いま開いている「${p.name}」のことは、「対象は？」「いくら？」「必要な書類は？」のように聞くと、答えられます。`;
  const flow = currentFlow(ctx.model, ctx.state);
  if (flow.kind !== 'whole') return `いま開いている「${pageItem(ctx.model.budget, flow).name}」のことは、「いくら？」「${flow.kind === 'use' ? '内訳は？' : '何に使われている？'}」「去年より増えた？」のように聞くと、答えられます。`;
  const at = openedRs(ctx.state);
  if (at) return `いま開いている${at.kind === 'project' ? '事業のことは、「何の事業？」「予算はいくら？」「どこに支払っている？」' : '支出先のことは、「いくら受け取った？」「何の事業で受け取った？」'}のように聞くと、答えられます。`;
  const open = openedMove(ctx);
  if (!open || openedGrant(ctx) || !(open.u?.summary || (open.m && hasStages(open.m)))) return '';
  const eg = [...(open.u?.summary ? ['何が変わる？', 'いつから？'] : []), ...(open.m && hasStages(open.m) ? ['いまの段階は？'] : [])];
  return `いま開いている${moveName(open)}のことは、${eg.map(x => `「${x}」`).join('')}のように聞くと、答えられます。`;
}

/** 何を1つ開いているか（「これって何？」が、このサイトのことではなくなる：chat/site.ts） */
function opensOne(ctx: ChatContext): SiteOpen {
  if (openedProgram(ctx) || openedGrant(ctx)) return 'program';
  const { view, arg } = ctx.state;
  return openedMove(ctx) || ((view === 'project' || view === 'payee' || view === 'flow') && arg) ? 'item' : null;
}

const isFlow = (a: ReplyAction | undefined): boolean => a?.run.kind === 'flow' || (a?.run.kind === 'view' && a.run.view === 'flow');

/**
 * 予算の額の答えを、聞かれ方に合わせる。額は、いつも、予算データの年度の当初予算なので、ほかの年度や補正予算を聞かれたら、そう言う（「防衛費の補正予算は？」
 * 「来年度の防衛費は？」の答えに見せない）。前の年度の額が、10年の推移にあれば、その額を先に（「令和5年度の防衛費は？」）。
 * 「防衛費って何？」には、何のお金かの説明を先に。理由・ほかの国とのくらべ・払った会社を聞かれたら載せていないこと、1人あたりを聞かれたら、その額も
 */
function flowReply(q: string, a: ChatReply, ctx: ChatContext): ChatReply {
  const { budget, fmt, fy } = ctx.model;
  const run = a.action?.run;
  const page = run?.kind === 'flow' ? flowPageOf(budget, run.id) : a.text.startsWith(TOTAL_HEAD) ? ({ kind: 'whole' } as const) : null;
  // その項目（総額なら、国の予算）のことだけを答えた文か。「いちばん増えたのは何？」（くらべた答え）には、年度や説明を足さない
  const own = page && (page.kind === 'whole' || a.text.replace(inYear(ctx), '').startsWith(`${flowName(page)}は`)) ? page : null;
  // 税収の合計には、項目のページが無い。10年分の額は、データにある
  const about: Asked | null = own || (a.text.includes('税収は') ? { kind: 'tax' } : null);
  const past = about && pastAmount(q, about, ctx);
  const draft = past ? null : draftSaid(q, about, ctx);
  const other = past || draft ? `${past || draft!.say}下の額は、${fy.label}の当初予算です。` : otherYear(q, ctx);
  // 「令和5年度と比べて」には、その年度の額だけ（はじめと終わりの年度の額は、いらない）
  const years = about && (!past || recordAsk(q)) ? yearsLine(q, about, ctx) : '';
  const text = (other ? a.text.replace(inYear(ctx), '') : a.text).replace(years && `\n${years}`, '');
  const lead = whatAsk(q) && (own?.kind === 'use' || own?.kind === 'item') ? pageLead(own, ctx.today) : '';
  const cho = !perHeadAsk(q) || text.includes('1人あたり') ? 0 : page ? pageItem(budget, page).cho : about?.kind === 'tax' ? (trendOf(about, ctx.model).at(-1) ?? 0) : 0;
  const head = cho ? (about?.kind === 'tax' ? `国の税収を人口で割ると、1人あたり${fmt.pc(cho)}です。ひとりが納める額ではありません。` : `人口1人あたりにすると${fmt.pc(cho)}です。`) : '';
  const lands = landsAsk(q);
  const paid = paidToAsk(q);
  return {
    ...a,
    ...((paid || draft?.u) && { actions: [...(draft?.u ? [{ ...openUpdate(draft.u), label: '予算の案の中身を見る' }] : []), ...(a.actions ?? []), ...(paid ? [PROJECTS] : [])] }),
    ...(draft?.u && { sources: [...(updateLinks([draft.u]) ?? []).slice(0, 2), ...(a.sources ?? [])] }),
    text: [
      whyAsk(q) && !text.startsWith(UNKNOWN_LINE) ? '理由は、このサイトのデータにはありません。' : '',
      lands ? `${lands === 'gdp' ? 'GDPとくらべた割合' : 'ほかの国とくらべる数字'}は、このサイトには載せていません。` : '',
      paid ? `どの会社や団体に払ったかは、お金の流れのデータにはありません。事業ごとの支払い先は、「${VIEW_NAMES.projects}」で見られます。` : '',
      other || (whichYearAsk(q) && !recordAsk(q) && !inYear(ctx) ? `${fy.label}の当初予算の額です。` : ''),
      years,
      lead,
      (lead ? text.replace(`\n${lead}`, '') : text).replace(/円(?:（[^）\n]*）)?(?:で、[^。\n]*|です)。/, first => first + head)
    ]
      .filter(Boolean)
      .join('\n'),
    // 前の年度の額をとった、推移の資料も（推移の無い内訳・税目の前年度の額は、項目の資料にある）
    ...((past || years) &&
      about &&
      trendOf(about, ctx.model).length > 0 && { sources: [...(a.sources ?? []), ...(budgetLinks(ctx, [TREND_SOURCE[about.kind]]) ?? []).filter(s => !a.sources?.some(x => x.url === s.url))] })
  };
}

const PROJECTS: ReplyAction = { label: `「${VIEW_NAMES.projects}」を表示`, run: { kind: 'view', view: 'projects' } };

/** 予算の額を聞かれたもの：お金の流れのページのある項目か、税収の合計 */
type Asked = FlowPage | { kind: 'tax' };

/** 予算の項目の、文の中での名前（「防衛関係費」） */
const flowName = (page: Asked): string =>
  page.kind === 'whole' ? '国の予算（一般会計）' : page.kind === 'tax' ? '税収' : page.kind === 'use' ? page.use.long || page.use.name : page.kind === 'item' ? page.item.name : page.source.name;

/** 10年分の当初予算（兆円。fy.years と同じ並び）。あるのは、総額・使いみち・国債・税収の合計だけ */
function trendOf(page: Asked, { budget, fy }: ChatContext['model']): readonly number[] {
  const t =
    (page.kind === 'whole' ? fy.trend : page.kind === 'tax' ? budget.tiles.find(x => x.label === '税収')?.series : page.kind === 'use' ? page.use.trend : page.kind === 'src' ? page.source.trend : undefined) ?? [];
  return t.length === fy.years.length ? t : [];
}
/** その10年分の額の資料（yukue/docs/budget-sources.md の「10年の推移」） */
const TREND_SOURCE: Record<Asked['kind'], string> = { whole: 'mof-stat19', use: 'mof-stat19', item: 'mof-stat19', src: 'mof-basic-bond', tax: 'mof-basic-tax' };

/** その年度だけの事情（「令和5年度は、防衛力強化資金への繰入れを含む」）が、説明にあれば */
const yearNote = (page: Asked, years: readonly number[]): string =>
  page.kind === 'use' ? sentences(page.use.desc).filter(s => years.some(y => s.includes(fyLabel(y)))).join('') : '';

/**
 * 年度どうしをくらべて聞かれたときの1文：「過去最大？」には、10年の中でいちばん大きい年度の額。「増え続けている？」には、はじめと終わりの年度の額
 * （使いみちの答えの、推移の文と同じ）。推移の無い項目（内訳・税目）では、載せている年度を言う
 */
function yearsLine(q: string, page: Asked, ctx: ChatContext): string {
  const { fy } = ctx.model;
  const [y0, y1] = [fy.years[0], fy.years.at(-1)];
  if ((!recordAsk(q) && !trendAsk(q)) || /補正|概算要求|決算/.test(q) || y0 == null || y1 == null) return '';
  const t = trendOf(page, ctx.model);
  if (t.length < 2) return `年度ごとの移り変わりは、載せていません。くらべられるのは、${fyLabel(y1 - 1)}と${fyLabel(y1)}の当初予算だけです。`;
  if (recordAsk(q)) {
    const low = lowAsk(q);
    const v = low ? Math.min(...t) : Math.max(...t);
    const at = fy.years.filter((_, i) => t[i] === v);
    const when = at.length > 2 ? `${fyLabel(at[0]!)}など` : at.map(y => fyLabel(y)).join('と');
    return `${fyLabel(y0)}からの当初予算では、${flowName(page)}がいちばん${low ? '小さい' : '大きい'}のは、${when}の${amountText({ v })}です。それより前の額は、載せていません。${yearNote(page, at)}`;
  }
  return trendLine(ctx, t, page.kind === 'tax' ? flowName(page) : '');
}

/** 10年の推移の、はじめと終わりの年度の額 */
const trendLine = ({ model: { fy } }: ChatContext, t: readonly number[], name = ''): string =>
  `当初予算の推移では、${name && `${name}は、`}${fyLabel(fy.years[0]!)}が${amountText({ v: t[0]! })}、${fyLabel(fy.years.at(-1)!)}が${amountText({ v: t.at(-1)! })}です。`;

/** 国の予算の使いみちを聞いているか（「令和5年度の予算の内訳は？」） */
const USES_RE = /内訳|使い(?:道|みち)|つかいみち|使途|中身|行き(?:先|さき)|何に/;
/** 前の年度の、大きい使いみち3つ（8つの使いみちには、どれも10年分の額がある） */
function pastUses(fy: number, { model: { budget, fy: { years } } }: ChatContext): string {
  const at = years.indexOf(fy);
  const rows = budget.use.flatMap(u => (u.trend?.[at] == null ? [] : [{ name: u.name, v: u.trend[at] }])).sort((a, b) => b.v - a.v);
  if (rows.length < budget.use.length) return '';
  return `使いみちで大きいのは、${rows.slice(0, 3).map(u => `${u.name}（${amountText({ v: u.v })}）`).join('、')}です。`;
}

/**
 * 前の年度の当初予算の額（「令和5年度の当初予算では、防衛関係費は10.2兆円です。」）。データの始まりより前の年度（「防衛費は10年前いくらだった？」）なら、
 * 載せていないことと、いちばん古い年度の額。聞かれた年度の額が、推移の途中で欠けていれば ''
 */
function pastAmount(q: string, page: Asked, ctx: ChatContext): string {
  const { budget, fy } = ctx.model;
  const now = fy.years.at(-1) ?? 0;
  // 「令和5年度と比べて」「3年前より増えた？」の年度も（去年との増減は、いつもの答えにある）
  const named = q.normalize('NFKC').replace(/(\d{1,2}年前|(?:(?:令和|平成)(?:元|\d{1,2})|\d{4})年度?)(?=と比|とくら|より|から)/g, '$1の');
  const all = yearsSaid(named, ctx.today);
  const years = [...new Set(all.filter(y => y.fy < now && !y.loose).map(y => y.fy))];
  // まだ無い年度もいっしょなら、そちらを言う（otherYear）
  if (!years.length || all.some(y => y.fy > now) || /補正|概算要求|決算|残高/.test(q)) return '';
  const trend = trendOf(page, ctx.model);
  const last = page.kind === 'tax' ? undefined : changeOf(budget, pageItem(budget, page))?.prevOku;
  const name = flowName(page);
  const first = fy.years[0] ?? now;
  const before = trend.length ? all.filter((y, i) => y.fy < first && all.findIndex(x => x.fy === y.fy) === i) : [];
  if (before.length) {
    const held = years.filter(y => y >= first);
    const none = `${before.map(yearName).join('と')}の額は、載せていません。いちばん古いのは${fyLabel(first)}の当初予算で、${name}は${amountText({ v: trend[0]! })}です。`;
    return `${none}${held.length ? `${held.map(y => `${fyLabel(y)}は${amountText({ v: trend[fy.years.indexOf(y)]! })}`).join('、')}です。` : ''}\n`;
  }
  const rows = years.map(y => {
    const v = trend[fy.years.indexOf(y)];
    return y === now - 1 && last != null ? amountText({ v: last / 10000, exact: { oku: last } }) : v != null ? amountText({ v }) : null;
  });
  if (rows.includes(null)) return '';
  const said = years.length === 1 ? `${fyLabel(years[0]!)}の当初予算では、${name}は${rows[0]}です。` : `当初予算では、${name}は、${years.map((y, i) => `${fyLabel(y)}が${rows[i]}`).join('、')}です。`;
  return `${said}${yearNote(page, years)}${page.kind === 'whole' && years.length === 1 && USES_RE.test(q) ? pastUses(years[0]!, ctx) : ''}\n`;
}

/**
 * まだ始まっていない年度の額を聞かれて（「来年度の予算はいくら？」「来年度の防衛費は？」）、その年度の予算の案が決まっていれば（chat/draftBudget.ts）、その額を言う文。
 * 聞かれた項目の額が案の記録に無ければ、総額と、その項目の額は無いこと。案が決まっていなければ null（otherYear が、まだ入っていないと言う）
 */
function draftSaid(q: string, page: Asked | null, ctx: ChatContext): { say: string; u?: UpdateItem } | null {
  const { fy } = ctx.model;
  const next = yearsSaid(q, ctx.today).find(y => y.fy > (fy.years.at(-1) ?? 0));
  const d = next && draftBudget(next.fy, ctx);
  if (!d) return null;
  const name = `${yearName(next)}の予算${d.kind && `の${d.kind}`}`;
  const id = page?.kind === 'use' ? page.use.id : page?.kind === 'src' ? page.source.id : page?.kind === 'tax' ? 'tax' : '';
  const [before, after] = d.item(id) ?? [];
  const say = after
    ? `${name}では、${DRAFT_NAMES[id]}は${after}です（${fy.label}の当初予算では${before}）。${d.kind || '予算'}は、${d.day}${d.kind ? 'されました' : 'しました'}。${d.then}`
    : `${name}は、${d.total}です（${d.day}）。${d.then}${page && page.kind !== 'whole' ? `${flowName(page)}の額は、まだこのサイトに入っていません。` : ''}`;
  return { say, u: d.u };
}

/**
 * 質問が、予算データの年度の当初予算ではない額（ほかの年度・補正予算・概算要求・決算）を聞いていれば、答えの額が何の額かを言う1文。そうでなければ ''。
 * 「今年」「来年度」は、画面の日の年度から数える（予算データが令和8年度のままなら、2027年4月からの「今年度の予算は？」は、まだ無い令和9年度のこと）
 */
function otherYear(q: string, ctx: ChatContext): string {
  const { fy } = ctx.model;
  const now = fy.years.at(-1) ?? 0;
  const years = yearsSaid(q, ctx.today);
  const here = `下の額は、${fy.label}の当初予算です。`;
  const later = years.find(y => y.fy > now);
  if (later) return `${yearName(later)}の予算は、まだこのサイトに入っていません。${here}`;
  if (/決算/.test(q)) return `${here}決算の額ではありません。使いみちや税ごとの決算の額は、載せていません。`;
  if (/補正|概算要求/.test(q) || years.some(y => y.fy !== now && !y.loose)) return `${here}聞かれた年度や、補正予算の額ではありません。`;
  return years.some(y => y.fy !== now) ? here : '';
}

/** 額の答えのはじめに置く、予算の年度（「令和8年度の当初予算では、」）。画面の日が、その年度のうちなら ''（いまの年度の額だと、言わなくても分かる） */
const inYear = ({ model: { fy }, today }: ChatContext): string => ((fyOf(today) ?? fy.years.at(-1)) === fy.years.at(-1) ? '' : `${fy.label}の当初予算では、`);

/** 開いている画面のことを、名前を言わずに聞いているか（「条件は？」「内訳は？」。前の答えで開いた制度・予算の項目の、続きの質問） */
const BARE_PROGRAM_RE = /^(?:じゃあ|では|それで|あと)?、?(?:(?:自分|私|わたし|うち)[はも])?(?:(?:この(?:制度|補助金|助成金|給付金|支援金|手当|奨学金)|これ|それ|その)(?:の|は|って)?、?)?(?:対象になる|受けられる|申請できる)?(?:条件|要件|対象|(?:次の)?(?:締切|締め切り|しめきり|期限)|金額|(?:補助|助成|支給)?(?:上限|限度)額?|(?:補助|助成)(?:率|額)|担当|窓口|(?:(?:必要な?|そろえる|提出する|申請の?)?書類|必要なもの|持ち物|提出物)(?:の?(?:一覧|リスト))?|いくら(?:もらえる)?|いつまで|どうやって申請する|申請(?:の)?(?:方法|しかた|仕方))(?:の|は|って|を?教えて|を?知りたい|を?見せて|を?見たい|ください|下さい|です|か|いつ|何|なに|どこ)*[?？。]*$/;
/** 「どこから」が、国のお金の出どころではなく、申し込む所・見る所のこと（「どこから申し込めますか」「申請はどこから？」「どこから見ればいい？」） */
const FROM_WHERE_RE = /(?:申請|申し?込|手続|応募|書類|相談|予約|登録|問い?合)[^。?？]{0,8}どこから|どこから.{0,6}(?:申|応募|請求|提出|手続|連絡|予約|相談|登録|ダウンロード|落とせ|始め|はじめ|見れ|見た|見られ|見る|入れば|入ったら|使え|買え|電話)/;
/** 開いている制度の説明を、「この制度」とだけ言って聞いているか（「この制度について教えて」「この手当って何？」） */
const BARE_THIS_RE = /^この(?:制度|補助金|助成金|給付金|支援金|手当|奨学金)(?:(?:について|のこと)?を?(?:もっと)?(?:くわしく|詳しく)?(?:教えて|おしえて|説明して|知りたい)(?:ください|です)?|って(?:何|なに)?|とは|は(?:何|なに|どんな(?:制度|もの)))(?:ですか)?[?？。]*$/;
/** もらえる時期・額・回数だけを聞いているか（「いつもらえる？」「もらえる金額は？」「毎月もらえる？」「この手当はいつ入る？」）。「もらえる補助金は？」「もらえるお金は？」は、一覧のこと */
const BARE_GET_RE =
  /^(?=.*(?:いつ|何回|何[かヶカ年]|毎[月年]|いくら|くらい|額|まで|すぐ|ずっと))(?:じゃあ|では|それで|あと)?、?(?:(?:この(?:制度|補助金|助成金|給付金|支援金|手当|奨学金)|これ|それ|その)(?:の|は)?、?)?(?:いつ|何回|何[かヶカ]月|何年|毎[月年]|いくら|ど(?:れ|の)?くらい|ずっと|すぐに?|お金|から|まで|ごろ|頃|くらい|[がはもに、])*(?:もらえる|受け取れる|振り?込まれる|入る)(?:お金|金額|額|いつ|いくら|何回|どれくらい|から|まで|です|[のんはがか、])*[?？。]*$/;
const BARE_FLOW_RE = /^(?:じゃあ|では|それで|あと)?、?(?:(?:この|これ|それ|その)の?)?(?:税率|内訳|割合|推移|金額|いくら|(?:去年|昨年|前の?年|前年度?|昨年度)(?:(?:より|から|(?:と|に)比べ(?:て|ると)|とくらべて)(?:も|は|って|、)*(?:(?:どれ|どの)(?:くらい|だけ)|いくら)?(?:増え|減っ|上がっ|下がっ)(?:た|てる|ている|ました|てます|ています)|(?:と|に)比べ(?:て|ると|たら)|とくらべて|と(?:の)?(?:比較|差|違い|ちがい)|は(?:いくら)?|の(?:額|金額|予算))|何に使(?:われて|って)(?:い)?(?:る|ます)|もっと(?:詳し|くわし)く|くわしく|詳しく)(?:の|は|って|を?教えて|を?見せて|です|か)*[?？。]*$/;

/** 名前を言わずに、提出先・手続きのしかた・問い合わせ先を聞いているか（「どこに申請する？」「窓口はどこ？」「どうすればもらえる？」「問い合わせ先は？」） */
const BARE_WHERE_RE =
  /^(?:じゃあ|では|それで|あと)?、?(?:(?:この(?:制度|補助金|助成金|給付金|支援金|手当|奨学金)|これ|それ|その)(?:の|は)?、?)?(?:(?:申請|申し?込み?|提出|請求|相談|問い?合わ?せ|連絡|受付)(?:する)?(?:先|の?窓口|の?場所|の?方法|の?やり方|の?手順)|窓口|手続き?(?:の?(?:方法|しかた|仕方|やり方))?|(?:申請|申し?込み?|手続き?|応募)は、?どこ(?:から|で|に)|どこ(?:に|で|へ|から)(?:申請|申し?込|応募|提出|出[しすせ]|だ[しすせ]|届|手続|請求|相談|聞[けくい]|きけ|問い?合|連絡|電話|行|いけ|もらえ|受け)|(?:どうやって|どうすれば|どうしたら)(?:申請|申し?込|手続|請求|もら|受け|いい|よい)).{0,12}$/;

/** 制度を開いたまま、名前を言わずに次の回を待つ頼み（「次の公募が始まったら教えて」「この補助金がまた出たら教えて」「次の公募をウォッチして」） */
const NEXT_TURN_RE =
  /^(?:(?:(?:この|その|こちらの?)(?:制度|補助金|助成金|支援金|給付金?|手当)|これ|それ)[のがはを、]*)?(?:(?:次回?|また|今度)(?:の?(?:公募|募集|受付|申請|回))?[がをはもの]*(?:出|で|始ま|はじま|再開し|決ま|あっ)(?:っ)?たら、?(?:教えて|おしえて|知らせて|しらせて|通知して)|(?:次回?|今度)の?(?:公募|募集|受付|申請|回)をウォッチ(?:して|したい))/;
/** 制度を開いたまま、名前のかわりに言うことば（「この補助金を…」「これに…」）と、締切や受付だけを言うはじまり（「締切をウォッチして」） */
const THIS_PROGRAM = /^(?:(?:この|その|こちらの?|(?:いま|今)?(?:見て|開いて|表示して)い?る)(?:制度|補助金|助成金|支援金|給付金?|手当|奨学金)|(?:これ|それ)(?=[をがにもはの、]|ウォッチ))/;
const ITS_TERM = /^(?:締め?切り?日?|しめきり|期限|受付)(?=[をがのに])/;
/** 制度を開いたままの、名前を言わないウォッチの頼みを、その制度の名前を言ったのと同じ文にする。ほかの文は、そのまま */
function namedWatch(q: string, p: Program): string {
  if (NEXT_TURN_RE.test(q)) return `${p.name}の次の公募が始まったら教えて`;
  if (ANYTHING.test(q)) return `${p.name}に動きがあったら教えて`;
  if (/^(?:(?:これ|それ)(?:を|も)?)?、?ウォッチ(?:(?:に|へ)(?:入れ|足し|追加し)|し)(?:て(?:おいて)?(?:ください|下さい|ほしい|欲しい)?|たい(?:です)?)[。!！]*$/.test(q)) return `${p.name}をウォッチして`;
  if (!/ウォッチ|待ち受け|(?:たら|前に)、?(?:教えて|おしえて|知らせて|しらせて|通知して)/.test(q)) return q;
  return ITS_TERM.test(q) ? `${p.name}の${q}` : q.replace(THIS_PROGRAM, p.name);
}

/** 開いている制度（制度をさがすで開いた1件・申請の準備の制度）。なければ undefined */
function openedProgram({ model, state }: ChatContext): Program | undefined {
  if (state.view === 'apply') return applyProgramOf(model, state) ?? undefined;
  return state.view === 'find' && state.arg ? model.programs.find(x => x.id === argText(state.arg)) : undefined;
}

/**
 * 働き方や収入を言って、「支援金」のことを聞いているか（「パートでも支援金はもらえる？」「年収500万円だと支援金は？」「子どもがいると支援金は増える？」）。
 * さがしている支援金（「個人事業主が使える支援金は？」）や、学校・災害の支援金は、ちがう
 */
const WORKER_AID_RE =
  /(?:(?:自営業|個人事業主|フリーランス|パート|バイト|派遣|会社員|正社員|公務員|働|年収|収入|所得|給[与料]|年金|扶養|主[婦夫]|無職|[0-9][歳才]).{0,14}(?:でも|ても|も|だと|たら|ると|れば|なら|は|、)支援金(?:[のはっがをもに?？。]|$)|(?:子ども|子供|こども|子)が.{0,8}(?:と|ば|ら|、)支援金[はがも]?(?:増|足さ|加算|高く|いくら))/;
/** 名前を言わない「支援金」のことか（「支援金はいくら？」「この支援金はいつから？」と、上の聞き方）。開いている制度が支援金なら（高等学校等就学支援金）、その制度のことなので、ちがう */
const bareAid = (q: string, ctx: ChatContext): boolean => (/^(?:この|その)?支援金(?:[のはっがをもに?？。]|$)/.test(q) || WORKER_AID_RE.test(q)) && !openedProgram(ctx)?.name.includes('支援金');

/** 予算の項目の名前を、文のはじめに言っているか（「公共事業はまだ申し込める？」「義務教育（先生の給与）は？」）。own（開いている制度の名前）の中のことばは、数えない（年金生活者支援給付金を開いた「年金が年100万円ですが、もらえますか」） */
const startsWithBudget = (t: string, ctx: ChatContext, own = ''): boolean => {
  const s = t.replaceAll('(', '（').replaceAll(')', '）');
  return budgetNamesIn(s, ctx.model.budget).some(n => n.at === 0 && !own.includes(s.slice(0, n.len)) && /^(?:は|の|が|を|に|も|と|って|、|$)/.test(s.slice(n.len)));
};

/** 制度の説明にある正式な言い方と、ふだんの言い方。どちらで聞かれても、その制度の説明にあることばと数える */
const SHORT_AS: Record<string, string> = { 保育所: '保育園', 母子健康手帳: '母子手帳', 住民税: '市民税', ハローワーク: '職安' };
const SAID_SHORT = new RegExp(Object.keys(SHORT_AS).join('|'), 'g');

/** 開いている制度の、続きの質問か（読み方は asks.ts の followAsk）。ほかの制度の名前や呼び名があれば、その制度のことなので null */
function ofOpened(q: string, ctx: ChatContext): Follow | null {
  const p = openedProgram(ctx);
  if (!p && !openedGrant(ctx)) return null;
  // その制度の名前を言っていれば、名前で聞かれたときと同じ答え（いつもの順で）
  if (p && (calledProgram(q, ctx)?.p === p || namedPrograms(q, ctx).includes(p))) return null;
  // 証明書の名前の中のことば（「年金加入証明書」の「年金」）は、その制度の説明にあることばと数えない
  const known = p ? JSON.stringify(p).replace(/[\p{Script=Han}]+証明書|健康保険証の利用登録/gu, '').replace(SAID_SHORT, w => `${w}・${SHORT_AS[w]}`) : '';
  const follow = followAsk(q, [p?.name, ...(p?.aka ?? [])].join('、'), known, p?.name.includes('生活保護'));
  if (!follow) return null;
  const { kind, rest, back } = follow;
  // 予算の項目の名前を話題にしているとき（「公共事業はまだ申し込める？」）、略した制度の名前を言っているとき（「IT補助金を使える？」）、開いている制度には使わないことばのとき
  if (kind === 'likely' && !back && (startsWithBudget(rest, ctx, p?.name) || nameIn(rest, ctx) || !aidFits(rest, ctx))) return null;
  // ほかの制度の困りごとで、どうすればよいかを聞いている（IT導入補助金を開いて「子どもが生まれました。どこに何を出せばいい？」）
  if (kind === 'likely' && !back && /(?:どうすれば|どうしたら|どこ[にへ]|(?:何|なに)[をか]).{0,14}$/.test(rest)) {
    const needs = needsIn(rest);
    if (needs.length && !needs.some(n => p && n.ids.includes(p.id))) return null;
  }
  // 児童手当を開いて「離婚したらどうなりますか」：開いている制度も入っている、いつもの答え（児童扶養手当と児童手当）のほうが、答えになる
  if (kind === 'likely' && !back && /どうな[るり]/.test(rest) && needsIn(rest).some(n => (n.id === 'single' || n.id === 'birth') && p && n.ids.includes(p.id))) return null;
  // 「育休中に働いてもいい？」は、育児休業の制度を開いているときだけ、その制度のこと（「育休中でももらえる？」は、聞いた人のいまの状態）
  if (/(?:育休|産休|育児休業|産前産後)(?:中に|の?(?:間|とき)に|しながら)/.test(rest) && !p?.name.includes('育児休業')) return null;
  // 開いている制度の条件に「雇用保険に入っている人」とあれば、「雇用保険に入って何か月以上必要？」は、その条件のこと（雇用保険の基本手当のことではない）
  const joined = known.includes('雇用保険') ? /雇用保険(?=に(?:も)?(?:入|加入)|の加入)/g : /(?!)/g;
  const another = (t: string): boolean => {
    const s = t.replace(joined, '');
    const called = calledProgram(s, ctx)?.p;
    return (!!called && called !== p) || namedPrograms(s, ctx).some(x => x !== p);
  };
  // 「持続化補助金で落ちたんだけど、こっちは受けられる？」の「こっち」は、開いている制度
  if (another(rest)) return back && p ? 'likely' : null;
  // 「母子手当もらってて実家に帰ったら減らされる？」は、もらっている制度のこと。「失業保険をもらっていても大丈夫？」「…もらえる？」は、いまの状態
  if (!back && rest !== q && another(q) && !HAVING_ASK_RE.test(rest)) return null;
  // 空白で区切った、はじめのことば（「失業保険 バイト してもいい」の「失業保険」）が、ほかの制度の呼び名のとき。「失業保険 もらってても大丈夫？」は、いまの状態
  const [head = '', next = ''] = q.trim().split(/\s+/);
  return next && rest.startsWith(head) && another(head) ? null : kind;
}

/** ほかの制度をもらっている人が、開いている制度のことを聞いている文の、残り（「もらえる？」「申請できる？」「大丈夫？」「対象外？」） */
const HAVING_ASK_RE = /^、?(?:(?:も|は|と|でも|だと|間は|あいだは)、?)?(?:もらえ|貰え|受け|使え|申請|申し?込|対象|大丈夫|平気|いい|OK|だめ|ダメ|無理|両方|一緒)/;
/** 申請のしかた・届け出・受け取る口座のことを聞いているか（続きの質問で、説明と、申請のしかたの、どちらで答えるか） */
const PAPER_FOLLOW_RE = /申請(?:でき(?!る条件))?|しんせい|提出|そろえ|申し?込み?(?:方|書|用紙)|手続|届け?(?:出|は|が|を|いる|いり)|書類|用紙|証明|名義|口座|通帳|つうちょう|窓口|役所|郵送|どっちの市|どこの市|代わりに|代理|出(?:す|せば|し忘れ)/;
/**
 * 開いている制度の、続きの質問への答え。聞かれたことが載せていることの中にあるかは決められないので（「落ちた理由は教えてもらえる？」）、
 * 開いている制度について載せていることだと、先に言う
 */
function ansFollow(p: Program, q: string, ctx: ChatContext): ChatReply {
  // 画面は動かさず、ボタンだけ（読んでいる条件の前から、連れて行かない）
  const a = lateReply(p.apply && PAPER_FOLLOW_RE.test(q) && !CASE_RE.test(q) ? ansApply(p, ctx, q) : ansProgram(p, ctx, q, true));
  // 「上の子が大学生でも数えてもらえる？」：そのことばのある文が、いつもの答えに出ていなければ、先に
  const said = saidOn(q, p, ctx, a.text);
  return {
    ...a,
    text: [
      `いま開いている「${p.name}」のことで、載せているのは次のとおりです。ここにないことは、公式ページで確かめてください。`,
      ...(said ? [`${saidWords(said)}のことは、次のように書かれています。`, saidRows(said)] : []),
      a.text
    ].join('\n')
  };
}

/**
 * どの制度のことか言わずに、一般のことを聞かれたとき（「補助金の対象は？」「申請書はどこに送る？」）の、開いている制度での答え。
 * 制度をさがしているとき（「補助金の一覧は？」）と、開いている制度には使わないことばのとき（児童手当を開いて「補助金の採択率は？」）は null（いつもの一覧や案内）
 */
function ansOpened(q: string, ctx: ChatContext): ChatReply | null {
  const p = openedProgram(ctx);
  if (listAsk(q, p && JSON.stringify(p))) return null;
  const g = openedGrant(ctx);
  if (!aidFits(q, ctx)) return null;
  return p ? ansFollow(p, q, ctx) : g ? ansOpenGrant(g, ctx) : null;
}

/** 「補助金」「給付金」「手当」などの言い方が、開いている制度に合うか。個人の制度は「給付金」「手当」、事業者の制度とJグランツの補助金は「補助金」「助成金」と、名前にあることば。どれも言っていなければ、合う */
function aidFits(q: string, ctx: ChatContext): boolean {
  const word = /補助金|助成金|交付金|支援金|給付金?|手当/.exec(q)?.[0] ?? '';
  const p = openedProgram(ctx);
  const name = p?.name ?? openedGrant(ctx)?.title ?? '';
  return !word || name.includes(word) || (p?.aud.some(x => x === 'person' || x === 'family') ? /給付|手当/ : /補助金|助成金/).test(word);
}

/** 「この補助金の上限はいくら」「これって返済いる？」の、開いている制度の名前のかわりのことば。名前を言って聞かれたときと同じ答えにする */
const SAYS_THIS = /^(?!.*返(?:さな|還))(?:この(?:制度|補助金|助成金|支援金|給付金?|手当|奨学金)|これ|それ)(?=[をがにもはの、]|って)/;
/** 開いているものへの感想だけの文（「これはひどい」「それは無理じゃない？」「この制度はややこしい」）。聞いていないので、制度の説明では答えない */
const OPINION_RE =
  /^(?:この(?:制度|補助金|助成金|支援金|給付金?|手当|奨学金)|これ|それ)(?:は|って|も|が|、)*(?:もう|ちょっと|少し|さすがに|本当に|ほんとに|まじで|すごく|とても|なんか|かなり|めっちゃ|あまりに|、)*(?:ひど|酷|すご|凄|おかし|変(?=だ|です|な|じゃ|$)|やば|えぐ|むずかし|難し|ややこし|ありがた|助か|うれし|嬉し|いい(?=ね|な|です(?!か))|よくな|良くな|(?:だめ|ダメ|駄目|無理|むり|ムリ)(?=だ|じゃ|でしょ|が|$)|微妙|無駄|ムダ|いらな(?!く)|要らな(?!く)|意味(?:が|は|も)?(?:な[いか]|無|不明|分か|わか)|最高|最悪|不公平|ずる|面倒|めんど|(?:分か|わか|読み)りにく|(?:高|少な|安|厳し|きびし|遅|早)すぎ|少ない|嘘|うそ|ウソ|まじ|マジ)(?:[いくかっなしーき]|です|ます|ね|よ|だ|た|じゃ|ない|でしょ|う|ん|の|わ|[!！?？。…笑]|けど|が|ある|さい)*$/;
/** 「受付中の補助金」（Jグランツ）で開いている1件（政策の動きで開いた、同じ公募の知らせも）。なければ undefined */
function openedGrant({ model, state }: ChatContext): JGrant | undefined {
  const id = state.view === 'find' && state.arg ? argText(state.arg) : state.view === 'updates' && state.openUp?.startsWith('jgrants:') ? state.openUp.slice('jgrants:'.length) : '';
  return id ? model.data.jgrants.items.find(g => g.id === id) : undefined;
}
/** 開いている補助金（Jグランツ）のことを聞かれたとき。条件や書類はデータに無いので、名前・地域・上限額・締切と、公式ページ */
const ansOpenGrant = (g: JGrant, ctx: ChatContext): ChatReply => ({ text: `${oldLead(ctx)}いま開いている補助金は、次のものです。条件や必要な書類は、このサイトには載せていません。\n${grantLines([g], ctx).join('\n')}\n${GRANT_WHO}`, sources: grantLinks([g]) });

/** 予算の分野の名前と重なる、ふだんのことば */
const DAILY_RE = /専門学校|高校|中学|大学|学校|子ども|こども|子供|児童|赤ちゃん|医療費?|病院|介護|年金|教育|福祉|保育|障害/g;
const DAILY = DAILY_RE.source;
/** 国のお金や動きのことを聞いていると分かることば */
const NATION_RE = /予算|国の(?!制度)|国[がは]|日本|政府|使って(?:い)?る|使われ|使い(?:道|みち)|兆|億|支出|内訳|推移|増え|減っ|減ら|値上|値下|動き|ニュース|法律|法案|改正|割合|いちばん|一番|人数|何人|統計|ランキング/;
const TURN = '^(?:じゃあ|では|それで|あと|もし|、)*';
/** 答えをたずねる、終わりの言い方 */
const CASE_TAIL = '(?:は|も|だと|には|、)*(?:どうな[るりっ][ぁ-ん]*|もらえ[ぁ-ん]*|受け(?:られ|取れ)[ぁ-ん]*|使え[ぁ-ん]*|申請でき[ぁ-ん]*|減[らるりっ][ぁ-ん]*|止ま[ぁ-ん]*|終わ[ぁ-ん]*|続[くき][ぁ-ん]*|対象(?:外)?(?:です|に(?:な|入))?[ぁ-ん]*|大丈夫[ぁ-ん]*|いい[ぁ-ん]*|OK|(?:手続き?|届け?出?)(?:は|が)?[ぁ-ん]*|必要[ぁ-ん]*)?[。]*$';
/** どんな人・事業者か（「医療法人でも？」「学校でも？」「介護事業所は？」） */
const DAILY_WHO_RE = new RegExp(`${TURN}(?:${DAILY})(?:関係)?(?:(?:法人|事業所|事業者|施設|団体|機関|サービス|クリニック|園)(?:は|って|でも|だと|なら|も|の場合)|(?:でも|だと|なら|の場合))${CASE_TAIL}`);
/** 子どもや本人に、これから起きること（「高校を卒業したら」「大学に行ったら？」「子どもが働き始めたら」）。個人の制度だけ */
const DAILY_IF_RE = new RegExp(
  `(?!.*(?:どうすれば|どうしたら|どうやった|何をすれば|なにをすれば))${TURN}(?:(?:子ども|こども|子供|上の子|下の子|息子|娘|自分|私)(?:が|は|も))?(?:${DAILY})(?:を|に|へ|で|が|は|から|の途中で)[^。、?!]{0,10}(?:たら|だら|ても|でも|場合|とき|時|なら|れば)${CASE_TAIL}|` +
    `${TURN}(?:子ども|こども|子供|息子|娘)(?:が|は)[^。、?!]{0,4}(?:海外|外国|国|日本|田舎|実家|寮|施設|別(?:の|々|居)|ちがう|違う)[^。?!]{0,14}(?:いる|います|いない|いません|住んで(?:い)?(?:る|ます|て))(?:。.{0,14})?${CASE_TAIL}`
);
/** ほかのものに、影響するか（「年金に影響する？」） */
const DAILY_TIE_RE = new RegExp(`${TURN}(?:将来の?)?(?:${DAILY})(?:の(?:額|計算|審査))?(?:に|と|へ)(?:は|も)?(?:影響|関係|ひび)[ぁ-ん]*[。]*$`);
/** 暮らしのことぜんぶが条件になる制度（生活保護）で、払うか・ただになるか・行けるか（「医療費は無料になる？」「年金は払う？」「大学に行ける？」） */
const DAILY_LIVING_RE = new RegExp(`${TURN}(?:${DAILY})(?:保険)?(?:料|費)?(?:は|が|も|に|へ|を)(?:は|も)?(?:無料|タダ|ただ|払[うわえっ]|はら[うわえっ]|かか[るりら]|免除|どうな[るりっ]|いる|行け|いけ|通え|受けられ|もらえ|もらっ)[ぁ-ん]*[。]*$`);
/** 学校に払うお金のことだけを聞いている（「入学金は？」「授業料は先に払う？」） */
const FEES_RE = /入学金|授業料|学費|教材費|教科書|制服|修学旅行/;
/** 制度の説明のうち、対象・金額・受付・申請のことを書いた文 */
const saidOf = (p: Program): string => [p.who, p.amtNote, p.statusText, p.scene, ...(p.criteria ?? []), ...(p.confirm ?? []), p.apply?.whereNote].join('\n');
/**
 * 制度や補助金を開いたまま、予算の分野と同じことばで、その人の場合を聞いているか（児童手当を開いて「高校を卒業したら」「年金に影響する？」、
 * デジタル化の補助金を開いて「医療法人でも？」）。国の予算の額は、答えにならない。せまく読む：「学校を休みたい」「年金はまだもらえる？」は、ほかのこと。
 * ことばだけのとき（「大学は？」「介護は？」）は、開いている制度の説明にそのことばがあるときと、学校の制度に学校のことを聞いたときだけ
 */
function dailyOf(q: string, names: readonly BudgetName[], ctx: ChatContext): boolean {
  const p = openedProgram(ctx);
  if (!p && !openedGrant(ctx)) return false;
  const s = plain(q);
  const said = s.match(DAILY_RE);
  // 「日本にいません」は、国のことを聞いているのではない
  if (!said || NATION_RE.test(s.replace(/日本に(?:は|も)?(?:い(?:な|ませ)|住んで(?:い)?(?:な|ませ))/g, '')) || names.some(n => !q.slice(n.at, n.at + n.len).match(DAILY_RE))) return false;
  if (DAILY_WHO_RE.test(s)) return true;
  if (!p?.aud.some(a => a === 'person' || a === 'family')) return false;
  if (DAILY_IF_RE.test(s) || DAILY_TIE_RE.test(s) || (p.name === '生活保護' && DAILY_LIVING_RE.test(s))) return true;
  const bare = /^(?:じゃあ|では|あと)?(?:(?:公立|私立|国立|県立|市立|通信制|定時制|全日制|夜間|海外|外国)の?)*(.{2,6}?)(?:費|料|保険)?(?:は|って|も)?$/.exec(s)?.[1];
  return !!bare && said.includes(bare) && (saidOf(p).includes(bare) || (/学校|大学|高校|中学/.test(bare) && /学校|大学|高校/.test(p.name)));
}

/** 暮らしのことぜんぶが条件になる制度（生活保護）で、持てるか・使えるかを聞かれるもの（「車は持てる？」「貯金はしていい？」） */
const LIVING_RE = /^(?:じゃあ|では|あと)?(?:車|自動車|くるま|バイク|自転車|家|持ち家|貯金|スマホ|携帯|パソコン|エアコン|クーラー|テレビ|ペット|犬|猫|生命保険|保険|学資保険|借金|旅行|仕事|バイト|パート|引っ?越し|結婚|車の?免許)(?:は|を|に|も|が|って)?(?:持|もて|もっ|使え|使って|飼|入れ|入って|でき|して|買|行け|いけ|ある|あって)/;
/** 開いている制度の説明にあることばだけで聞いているか（就学支援金を開いて「定時制は？」、生活保護を開いて「車は持てる？」） */
function bitOf(q: string, p: Program): boolean {
  const s = plain(q);
  if (p.name === '生活保護' && LIVING_RE.test(s)) return true;
  const bit = /^(?:じゃあ|では|あと)?([\p{Script=Han}\p{Script=Katakana}ー・A-Z0-9]{2,8})(?:は|って|も|だと|でも)$/u.exec(s)?.[1];
  return !!bit && saidOf(p).includes(bit);
}

/** 開いている画面のことを聞いた質問（上の BARE_… と asks.ts の決まり）の答え。どれでもなければ null */
function ansHere(q: string, ctx: ChatContext, hits: SiteHits, rs: RsReader): ChatReply | null {
  // 「税金はかかりますか」「確定申告はいりますか」：制度の説明では、答えにならない
  const own = openedProgram(ctx) ?? openedGrant(ctx);
  if (own && taxedAsk(q, true) && aidFits(q, ctx)) return ansTaxed(own);
  // 「これの財源は？」「これって結局うちらの保険料から取ってるんでしょ？」：載せていない。制度の説明は、そのあとに
  if (own && fundsAsk(q) && aidFits(q, ctx)) {
    const a = 'title' in own ? ansOpenGrant(own, ctx) : lateReply(ansProgram(own, ctx, q, true));
    return { ...a, text: `この制度のお金がどこから出ているか（財源）は、載せていません。公式ページで確かめてください。\n${a.text}` };
  }
  // 「これとは別に研修に使えるのは？」：開いているものではなく、ほかのもの
  const other = own && otherAidAsk(q, 'title' in own || !own.aud.some(x => x === 'person' || x === 'family') ? '補助金' : '制度');
  if (other) return usualAnswer(other, ctx, hits, rs);
  const how = howAsk(q);
  const who = !how && whoAsk(q);
  const need = needAsk(q);
  const follow = how || BARE_WHERE_RE.test(q) ? null : ofOpened(q, ctx);
  // 「申請はいつまで？」「書類はいつまでに出すの？」「締切はいつ？」も、受付の状態（締切）。提出先や書類では、答えにならない
  const open = !how && (stateAsk(q) || (!!follow && dueAsk(q)) || (BARE_PROGRAM_RE.test(q) && /締め?切|しめきり|期限/.test(q)));
  const mine = follow === 'sure';
  if (who || need || how || open || mine || BARE_PROGRAM_RE.test(q) || BARE_GET_RE.test(q) || BARE_THIS_RE.test(q) || BARE_WHERE_RE.test(q) || bareThing(q)) {
    const p = openedProgram(ctx);
    // 「まだ申請できる？」「次の募集はいつ？」は、名前を言って聞かれたときと同じ、受付の状態
    if (p && open) return ansProgramStates([p], ctx);
    // 「だれが使える？」「うちは対象になる？」は、その制度の対象と条件。「何を準備すればいい？」は「必要な書類は？」と同じ答え
    if (p) return who || mine ? ansProgram(p, ctx, q, true) : ansOne(p, ctx, q, need || how || /申請/.test(q));
    const g = openedGrant(ctx);
    if (g && !/(?<!この)(?:補助金|助成金|給付金|制度)/.test(q)) return ansOpenGrant(g, ctx);
  }
  if (SAYS_THIS.test(q) && !dataAsk(q) && !OPINION_RE.test(q)) {
    const p = openedProgram(ctx);
    if (p) return answerOf(q.replace(SAYS_THIS, p.name), ctx, hits, rs);
    const g = openedGrant(ctx);
    if (g) return ansOpenGrant(g, ctx);
  }
  return ansFlowPage(q, ctx, hits, rs);
}

/** お金の流れのページで、名前を言わずに、開いている項目（全体の図なら、国の予算）のことを聞かれたとき（「内訳は？」「これって何？」「去年は？」）。ちがうページや、ほかの質問なら null */
function ansFlowPage(q: string, ctx: ChatContext, hits: SiteHits, rs: RsReader): ChatReply | null {
  const page = currentFlow(ctx.model, ctx.state);
  // 「内訳を大きい順に5つ」「いちばん大きい内訳は？」
  const parts = ctx.state.view === 'flow' ? partsAsk(q) : null;
  if (parts) return ansParts(parts, page, ctx);
  // 「決算では？」「使い残しは？」「実際に使った額は？」。ホームでは、国の予算のこと
  if (spentAsk(q) && (page.kind !== 'whole' || ctx.state.view === 'flow' || ctx.state.view === 'home')) {
    const a = ansSettled(null, page.kind === 'src' && !!page.source.tax, ctx);
    if (a) return page.kind === 'whole' ? a : { ...lateReply(a), text: `${flowName(page)}だけの決算${page.kind === 'src' ? '' : '（実際に使った額や、使わずに残った額）'}は、載せていません。国全体の決算は、次のとおりです。\n${a.text}` };
  }
  // 「ミサイルに使ってるのはどのぐらい？」「自衛官の給料もこの中に入ってます？」：項目より細かい額は無い。ほかの項目や制度の名前なら、下の規則で
  if (page.kind === 'use' || page.kind === 'item') {
    const one = partOnlyAsk(q);
    if (one && !budgetNamesIn(one, ctx.model.budget).length && !calledProgram(one, ctx) && (matchTheme(one, ctx) ?? page.use.id) === page.use.id) return ansPartOnly(one, page, ctx, hits);
  }
  if (!BARE_FLOW_RE.test(q) && !flowAsk(q) && !landsOnly(q)) return null;
  const rate = /税率/.test(q);
  if (page.kind === 'whole') return ctx.state.view === 'flow' && !rate ? ansTotal(ctx) : null;
  if (page.kind === 'src' && (rate || USE_RE.test(q))) return answerOf(`${page.source.name}${rate ? 'の税率について教えて' : 'は何に使われている？'}`, ctx, hits, rs);
  return rate ? null : ansPage(page, ctx);
}

/** お金の流れの1ページ（全体・使いみち・内訳・財源）の、いつもの答え */
const ansPage = (page: FlowPage, ctx: ChatContext): ChatReply =>
  page.kind === 'whole' ? ansTotal(ctx) : page.kind === 'src' ? ansRevenue(page.source, false, ctx) : page.kind === 'item' ? ansItem(page.use, page.item, ctx) : ansTheme(page.use.id, ctx);

/** 開いている項目の内訳（全体なら、使いみち）を、金額の順に並べた答え。それより細かく分かれない項目なら、そう言って、その項目の答え */
function ansParts({ small, n }: PartsAsk, page: FlowPage, ctx: ChatContext): ChatReply {
  const { model } = ctx;
  const u = page.kind === 'use' ? page.use : null;
  const all = u ? rankedItems(u, ctx, true) : page.kind === 'whole' ? rankedUses(ctx) : [];
  if (!all.length) return { ...ansPage(page, ctx), text: `${flowName(page)}の、これより細かい内訳は、載せていません。\n${ansPage(page, ctx).text}` };
  const rows = all.sort((a, b) => (choOf(b.x) - choOf(a.x)) * (small ? -1 : 1));
  const few = n > 0 && n < rows.length ? n : 0;
  const share = (r: Ranked): string => (u ? sharePct(choOf(r.x) / choOf(u)) : model.fmt.pct(choOf(r.x)));
  return {
    text: [
      `${inYear(ctx)}${u ? `${flowName(page)}の内訳` : '国の予算の使いみち'}を、${small ? '小さい' : '大きい'}順に${few ? pieces(few) : ''}並べると、次のとおりです。（ ）は、${u ? `${u.name}の中` : '国の予算'}での割合です。`,
      ...rows.slice(0, few || rows.length).map(r => `・${r.name}：${amountText(r.x)}（${share(r)}）`)
    ].join('\n'),
    action: u ? { label: `お金の流れ › ${u.name} を表示`, run: { kind: 'flow', id: u.id, drill: true } } : { label: 'お金の流れを表示', run: { kind: 'view', view: 'flow' } },
    figure: { title: `${u ? `${u.name}の内訳` : '使いみち'}（${small ? '小さい' : '大きい'}順）`, items: rows.map(r => ({ name: r.name, v: choOf(r.x), ...(u ? { theme: u.theme } : {}) })) },
    source: u ? model.fy.srcDrill : `出典：${model.fy.srcChip}`,
    sources: budgetLinks(ctx, [u?.src, ...rows.map(r => ('src' in r.x ? r.x.src : undefined))])
  };
}

/** 開いている項目の中の、1つのもの（「ミサイル」「自衛官の給料」）だけの額を聞かれたとき：載せていないと言い、何にあてるお金かと、開いている項目の額を。そのことばで何か見つかれば、さがすボタンも */
function ansPartOnly(one: string, page: Extract<FlowPage, { kind: 'use' | 'item' }>, ctx: ChatContext, hits: SiteHits): ChatReply {
  const a = ansPage(page, ctx);
  const words = nounWords(one);
  return {
    ...a,
    text: [`「${one}」だけの額は、載せていません。${page.kind === 'use' ? `いま開いている「${page.use.name}」は、${pageLead(page, ctx.today)}下の額は、その全体のものです。` : `下の額は、いま開いている「${page.item.name}」のものです。`}`, a.text].join('\n'),
    ...(words && hits(words) ? { actions: [...(a.actions ?? []), { label: searchLabel(words), run: { kind: 'search', query: words } }] } : {})
  };
}

/** 開いている法案や発表：「政策の動き」で開いた動きか、ウォッチでアドレスが指している案件（m）と、そのいちばん新しい動き（u。人が書いた記録のこともある） */
interface OpenedMove {
  m: Matter | null;
  u: UpdateItem | undefined;
  /** 中身がいくつもある動き（予算案・税制改正の大綱）で、いま読んでいる行（lib/changes.ts の changeOfKey） */
  row?: ChangeRef;
}
function openedMove({ model, state }: ChatContext): OpenedMove | null {
  if (state.view === 'updates' && state.openUp) {
    const u = model.upById.get(state.openUp);
    const c = u && changeOfKey(u, state.openRow);
    return u ? { m: model.matterOf(model.matterIdOf(u.id)), u, ...(c && { row: { u, i: u.changes!.indexOf(c) } }) } : null;
  }
  // #watch/gian:…。#watch/w-dl のような、案件でない行き先は null
  const m = state.view === 'watch' && state.arg ? model.matterOf(argText(state.arg)) : null;
  return m && { m, u: m.updateIds.map(id => model.upById.get(id)).find(x => !!x) };
}

/** 国会の法案か（人が書いた記録がいちばん新しい法案も：案件のIDで見る） */
const isBillMove = ({ m, u }: OpenedMove): boolean => !!m?.id.startsWith('gian:') || (!!u && isBill(u));

/**
 * その1件の題と説明（続きの質問のことばが、開いているもののことかを見分ける：chat/opened.ts）。公募・意見募集なら、そのことばも。
 * いくつもの中身のうち1つの行を読んでいれば、その行に書いてあることだけ（「生活保護の生活費」の行で「予算の総額は？」と聞かれたら、その行のことではない）。
 * 予算の全体の行は、動きの説明も、その行のこと
 */
const moveText = ({ m, u, row }: OpenedMove): string =>
  row && !/予算/.test(row.u.changes![row.i]!.name)
    ? [...changeTexts(row.u.changes![row.i]!), row.u.ministry].join('　')
    : [m?.title, u?.title, u?.summary, u?.ministry, ...Object.values(u?.qa ?? {}), u && callKind(u) && '公募・応募・募集・意見募集・パブコメ・パブリックコメント'].filter(Boolean).join('　');

/** 文の中での呼び方：法案は短い名前（ホームの「法案のゆくえ」と同じ）。長い題は「1件」とだけ */
function moveName(open: OpenedMove): string {
  const { m, u, row } = open;
  if (row) return `「${row.u.changes![row.i]!.name}」`;
  const bill = isBillMove(open);
  // 法案は、案件の題（公式の名前）から。人が書いた記録の題は、いつのことかを言う題なので（「…法律が成立」）
  const title = (bill ? m?.title : u?.title) ?? u?.title ?? m?.title ?? '';
  const short = bill ? billShort(title) : title;
  // 略した名前にもならない長い題の法律は、いちばん新しい動きの題で
  const name = [/法律$/.test(short) ? title : short, u?.title ?? ''].find(x => x && [...x].length <= 45);
  return name ? `${aiMark(!!u && name === u.title && aiTitle(u))}「${name}」` : '1件';
}

/** 開いている動きの説明にあることばでも、ほかの規則のほうが答えになる質問か：制度の名前（「児童扶養手当はいくら？」）・予算の項目（「防衛費はいくら？」）・税率・入れた設定のこと・困りごと（「会社を辞めたらどうなる？」） */
const asksElse = (q: string, ctx: ChatContext): boolean =>
  !!calledProgram(q, ctx) ||
  namedPrograms(q, ctx).length > 0 ||
  budgetNamesIn(q, ctx.model.budget).length > 0 ||
  !!vatOf(q, ctx) ||
  !!dataAsk(q) ||
  ownDataAsk(q) ||
  doItForMeAsk(q) ||
  bareAid(q, ctx) ||
  (!/関係|影響|対象|含まれ|変わ/.test(q) && (needsIn(q).length > 0 || !!absentIn(q)));

/** 国会での発言を聞いているか（「どんな議論があった？」「会議録は？」） */
const DIET_TALK_RE = /議論|質疑|答弁|質問|会議録|議事録/;
/** 聞かれたことのうち、載せていないもの（chat/opened.ts の lacks）と、確かめられる公式のページ */
function lackLine(lacks: NonNullable<OpenedAsk['lacks']> | 'content', open: OpenedMove, q = ''): string {
  const has = (name: string): boolean => !!(open.u?.links ?? open.m?.links)?.some(l => l.name.includes(name));
  const text = has('法案の本文') ? '条文は、出典の「法案の本文」で読めます。' : '';
  if (lacks === 'content') return `この法案で何が変わるか、だれに関係するかの説明は、載せていません。${text || '公式ページで確かめてください。'}`;
  const talk = isBillMove(open) && DIET_TALK_RE.test(q) ? DIET_RECORD_SAY : '';
  if (lacks === 'votes') return `賛否や、議論の中身は、載せていません。${has('議案経過') ? '国会での経過は、出典の「衆議院 議案経過」で確かめられます。' : ''}${talk}`;
  if (lacks === 'text') return `条文や罰則などのくわしい中身は、載せていません。${text || '公式ページで確かめてください。'}${talk}`;
  return isBillMove(open) ? '成立するかどうかの見通しは、載せていません。' : 'この先の見通しは、載せていません。';
}

/** この先の段階（「このあとの流れは？」「衆議院にも行くの？」）。止まった案件や、最後の段階まで進んだ案件なら '' */
function aheadLine({ m }: OpenedMove): string {
  const steps = m && hasStages(m) && !m.stop ? m.steps.slice(m.cur + 1) : [];
  return steps.length ? `${m!.id.startsWith('gian:') && steps.includes('成立') ? BOTH_HOUSES : ''}この先の段階は、${steps.join(' → ')}です。` : '';
}

/** だれが出したものか（「参議院議員提出の法案です。」「出したのは、厚生労働省です。」）。載っている所の名前だけなら（「Jグランツ掲載」）、言わない */
const fromLine = (u: UpdateItem): string => (/法案$/.test(u.ministry) ? `${u.ministry}です。` : /掲載$|コメント$|議案情報$/.test(u.ministry) || !u.ministry ? '' : `出したのは、${u.ministry}です。`);

/** 「この件」「この法案」と言っているか */
const THIS_MOVE_RE = /^この(?:件|動き|法律|法案|改正|減税|(?:補正)?予算)/;
/** 説明そのものを聞いている（要約と要点が、そのまま答えになる） */
const MOVE_ABOUT_RE = /くわしく|詳し|内容|中身|概要|要[点約旨]|どうい[うっ]|どんな|何の|なんの|説明|簡単|かんたん|わかりやすく|分かりやすく|ひとことで|一言|つまり|要するに|ポイント|^(?:これ|それ)(?:って|は)(?:何|なに)/;
/** 締切・申し込み方のこと */
const APPLY_RE = /締め?切|しめきり|期限|申請|申し?込|もうしこ|応募|提出先|書類/;
/** 要点（qa：何が変わる・だれに関係・いつから）が、そのまま答えになる */
const MOVE_QA_RE = /変わ|違[いう]|ちが[いう]|関係|対象|影響|だれに|誰に|いつから|いつまで|始ま|はじま/;

/**
 * 「政策の動き」「ウォッチ」で開いている1件のことを、名前を言わずに聞かれたとき（「いつ成立しますか」「何が変わるの」「反対した党は？」：
 * chat/opened.ts）。進み具合なら、その後どうなったかの答え。中身なら、要約と要点。載せていないことを聞かれたら、先にそう言う。ほかの話題なら null。
 * 画面は動かさず、ボタンだけ（開いているものを、読んでいる途中なので）
 */
function ansOpenedMove(q: string, ctx: ChatContext, hits: SiteHits, rs: RsReader): ChatReply | null {
  const open = openedMove(ctx);
  if (!open) return null;
  // ウォッチに足す頼みは、下の watchAnswer。「これ、参議院議員が出したほうだよね？ウォッチして」に、開いているのが内閣の出した法案なら、足さずに、そう言う
  if (asksToWatch(q)) {
    // 指して言うことば（「これ、」）の説明のときだけ。「衆議院議員が出した…は否決されたので、これをウォッチして」「この法案、参議院議員提出の「…」と
    // 同じ内容？」の出し手は、ほかの法案のこと
    const told = /^(?:これ|それ|この(?:件|法案|法律))(?:って|は|、)*([^「『]{2,16}?(?:ほう|方|案|やつ|もの|の|ん)(?:だ|です|でし|なの|よね|か|[？?]))/.exec(q);
    const said = told && saidSponsor(told[1]!);
    const id = open.m?.id ?? '';
    const how = said && id.startsWith('gian:') && !said.test(id) ? watchAnswer('この件は、その後どうなった？', ctx) : null;
    return how && { ...how, text: `いま開いているのは、${sponsorName(id)}が出した法案です。ウォッチには、まだ足していません。\n${how.text}` };
  }
  const ask = openedAsk(q, moveText(open));
  // 「この件の…」（動き・案件の「AIに聞く」の聞き方）は、下の規則（usualAnswer の thisOne）。載せていないことを聞かれたときだけ、ここで
  if (!ask || (!ask.lacks && THIS_MOVE_RE.test(q)) || asksElse(q, ctx)) return null;
  // 補助金（Jグランツ）の公募の知らせは、金額や地域もある、補助金の答え
  const grant = openedGrant(ctx);
  if (grant) return ansOpenGrant(grant, ctx);
  const { u } = open;
  const call = u && callNow(u, ctx);
  // 締切や申し込み方：公募・意見募集でなければ、この1件には無い。先にそう言って、何も開いていないときの答え（いま受付中の制度・申請のしかた）を続ける
  if (!call && APPLY_RE.test(q)) {
    const rest = usualAnswer(q, { ...ctx, state: { ...ctx.state, view: 'home', arg: '', openUp: null } }, hits, rs);
    if (!rest.text.startsWith(UNKNOWN_LINE)) return { ...lateReply(rest), text: `いま開いている${moveName(open)}の、締切や申し込み方は、載せていません。ほかのものは、次のとおりです。\n${rest.text}` };
  }
  // 「いつの話？」「いつから？」：時期の要点（qa）も締切も無ければ、発表の日と、いまの段階
  const dated = /いつ/.test(q) && !call && !u?.qa;
  const how = ask.want === 'how' || !u || dated ? watchAnswer('この件は、その後どうなった？', ctx) : null;
  const a = how ?? (open.row ? ansChange(open.row, ctx) : u && ansUpdate(u, ctx));
  if (!a) return null;
  const who = /(?:誰|だれ|どこ|どの(?:省|役所|人|議員))[がの](?!関係|対象|影響|もら|受け|払)|提出者|担当|発表元|情報源/.test(q);
  const from = u && who ? fromLine(u) : '';
  const page = /出典|ソース|公式|根拠|リンク|どこで(?:読|見|よ|み)/.test(q) && !!updateLinks(u ? [u] : []);
  const said = [
    page && !ask.lacks ? '公式のページは、下の「出典」から開けます。' : '',
    // 意見募集・公募の「どこに出せばいい？」
    call && !page && !who && /出(?:し|す|せ)|だ(?:し|す|せ)|送[りるっ]|提出|申し?込|応募/.test(q) ? '出し方と送り先は、下の「出典」の公式ページにあります。' : '',
    // 自動で作った法案の要約は、だれが出して、いまどの段階か、だけ（中身の要点 qa は、人が書いた記録にある）
    ask.lacks ? lackLine(ask.lacks, open, q) : !how && !from && !page && isBillMove(open) && !u?.qa ? lackLine('content', open) : '',
    // 「いくらもらえる？」に、もらえる額ではない数（「被害額は約3,100億円」）を出さない
    !open.row && u?.amount && /いくら|金額|費用|規模|総額|[上下]限|お金/.test(q) && (call || u.qa || !/もら|受け取|受けと|支給/.test(q)) ? `金額：${u.amount}` : '',
    u?.summary.includes(from) ? '' : from,
    how && !ask.lacks && /流れ|スケジュール|(?:この|その)(?:あと|後|先)|(?:次|つぎ)(?:は|の段階)|[衆参]議?院[でにへ]も/.test(q) ? aheadLine(open) : ''
  ].filter(Boolean);
  const direct = said.length > 0 || !!how || !!from || !u?.summary || MOVE_ABOUT_RE.test(q) || (!!u.qa && MOVE_QA_RE.test(q)) || (!!open.row && /いくら|どれくらい|どのくらい|金額/.test(q)) || (!!call && /締め?切|しめきり|期限|いつまで/.test(q));
  const lead = direct ? [] : [`いま開いている${moveName(open)}のことで、載せているのは次のとおりです。ここにないことは、公式ページで確かめてください。`];
  const text = [...lead, ...said, a.text].join('\n');
  return { ...lateReply(a), text, ...(text.includes(DIET_RECORD_SAY) ? { sources: [...(a.sources ?? []), DIET_RECORD] } : {}) };
}

/** 名前だけ（か「〜を見せて」「〜を開いて」）で開く画面。「政策の動き」「制度をさがす」は一覧の答えがあるので、入れない */
const NAMED_VIEWS: readonly ViewId[] = ['home', 'flow', 'watch', 'me', 'apply', 'connect', 'about', 'projects'];
const VIEW_TAIL = /^(?:の?(?:画面|ページ))?(?:を|に|へ|は)?(?:見せて|みせて|見たい|みたい|開いて|ひらいて|開きたい|表示して|戻りたい|戻して|行きたい)?(?:ください)?[?？!！。\s]*$/;

/**
 * このサイトそのものを聞かれたとき：打ったことばの行き先、ウォッチの使い方、知らせが届くか（ウォッチの規則より先に見る）。そうでなければ null。
 * 画面は動かさず、ボタンだけ。打ったことばの行き先は、AIのサーバーにつなぐ作り（server）かどうかで言い分ける
 * （つないでいれば、かんたん応答が代わりに答えるときも、質問はサーバーへ行く：chat/texts.ts の DOWN_MORE）
 */
export function ansSelf(q: string, server: string | null = apiBase()): ChatReply | null {
  if (sentAsk(q)) {
    const where = server
      ? '質問とそれまでの会話は、AIにつながるか確かめるために、このサイトのサーバーへ送ります。AIが答えるときは、AIの会社（Anthropic）にも送ります。マイページの設定の要約は、「設定の要約をAIに送る」をオンにしたときだけ送ります。はじめはオフです。'
      : 'いまの「AIに聞く」は、このブラウザーの中で答えます。打ったことばも、マイページの設定も、どこにも送りません。';
    return {
      text: `${where}\nやりとりは保存しません。マイページの設定は、このブラウザーの中にだけ保存します。消すときは、マイページの「すべて消す」を押します。`,
      actions: [
        { label: '設定とプライバシーを開く', run: { kind: 'view', view: 'about', arg: 'about-privacy' } },
        { label: 'マイページを開く', run: { kind: 'view', view: 'me' } }
      ]
    };
  }
  const watch: ReplyAction[] = [{ label: 'ウォッチを開く', run: { kind: 'watch' } }];
  if (notifyAsk(q)) return { text: `${NO_MAIL}\n${WATCH_HOW}\n${WATCH_WHEN}`, actions: watch };
  if (watchHelpAsk(q)) return { text: `ウォッチは、気になる案件・締切・待っている補助金を置いておく所です。\n${WATCH_HOW}\n${WATCH_WHEN}${NO_MAIL}`, actions: watch };
  return null;
}

const NO_MAIL = 'メールやアプリへのお知らせはありません。';
const WATCH_HOW = '「政策の動き」や「制度をさがす」で「ウォッチする」を押すと、ウォッチに並びます。まだ出ていない補助金は、「省エネの補助金が出たら教えて」のようにここに入れると、待ち受けに足します。';
const WATCH_WHEN = '動いたことや近づいた締切は、次にこのサイトを開いたときに、ウォッチとホームに出します。';

/** 申請を送らないことの答え。制度の名前を言っていれば（申請の準備がまだできる制度）、その制度の申請の準備へ */
function ansNoSend(p?: Program): ChatReply {
  return {
    text: `このサイトから申請を送ることはしません。提出は、本人が公式の窓口で行います。\n「申請の準備」は、${APPLY_HELPS}`,
    actions: [p ? { label: `${p.short?.name ?? p.name}の申請の準備を開く`, run: { kind: 'apply', id: p.id } } : { label: '申請の準備を開く', run: { kind: 'view', view: 'apply' } }]
  };
}

/**
 * 申請を自分で出すか、専門家に頼むか（「補助金の申請、自分でやるのと行政書士に頼むのどっちがいい？」「申請は自分でできる？」）。よしあしは答えない。
 * 「自分で申請できる補助金は？」は、使える補助金のこと。制度を開いているときの「自分でできる？」は、その制度のこと
 */
function whoSends(q: string, ctx: ChatContext): ChatReply | null {
  // 決まりを確かめて書いてあるもの（介護休業給付金は、原則として会社が申請する）は、その答えを
  if (!/申請|書類|手続|申し?込/.test(q) || absentIn(q)?.known) return null;
  const pick = /(?:自分で|(?:行政|司法)書士|社労士|税理士|専門家|代行|コンサル).{0,16}(?:どっち|どちら|べき|(?:ほう|方)がい)/.test(q);
  const able = /(?:申請|手続き?|書類)書?(?:は|も|って|を)?、?自分(?:だけ|1人)?で.{0,3}(?:でき|出来|やれ|書け|作れ|出せ)|自分(?:だけ|1人)?で(?:申請|手続き?|書類)書?(?:は|も|を|が)?(?:でき|出来|書け|作れ|出せ)(?:る|ます)(?:の|もの|か|かな|ん?でしょうか)?[?？。]*$/.test(q);
  // 「店の名義は母で、切ってるのは私です。補助金ってどっちの名前で申し込むの？」
  const named = /(?:だれ|誰|どっち|どちら)の(?:名前|名義|名)(?:で|に)[^。?？]{0,12}(?:申し?込|申請|出[しすせ]|する|なる)/.test(q);
  if (!pick && !((able || named) && !openedProgram(ctx))) return null;
  return {
    text: `${pick ? '自分で申請するか、専門家に頼むか、どちらがよいかは、お答えできません。' : `${named ? 'だれの名前で申請するか' : 'だれが申請できるか、ほかの人に頼めるか'}は、制度ごとに決まっています。公式ページの公募要領や申請の案内で確かめてください。`}\n「申請の準備」は、${APPLY_HELPS}`,
    actions: [{ label: '申請の準備を開く', run: { kind: 'view', view: 'apply' } }]
  };
}

/** 申請の準備の途中のことを聞かれたとき（「申請の途中で止まってるんだけど、次なにすればいい？」「申請の続きはどこから？」）。準備している申請があれば、その名前とボタンも。そうでなければ null */
function leftOff(q: string, { model, state, today }: ChatContext): ChatReply | null {
  if (!/^(?:前の|この前の)?(?:申請|下書き|書類)(?:の準備|書)?(?:の|が|を)?(?:途中|続き|つづき)(?:で|は|から|まで|を|が)*、?.{0,24}$/.test(plain(q)) || /補助金|制度|手当|会社|倒産|辞め|やめ|退職|引っ?越|死|亡くな|病気|返|審査|落ち/.test(q)) return null;
  const { live } = myApps(model.programs, state.apps, today);
  const open = (id: string, name: string): ReplyAction => ({ label: `${name}の申請の準備を開く`, run: { kind: 'apply', id } });
  return {
    text: `「申請の準備」で入れた答えと、そろえた書類の印は、このブラウザーに残っています。${live.length ? `開くと、続きから進められます。\n準備している申請：${live.map(x => x.p.name).join('、')}` : 'いま、準備している申請はありません。'}`,
    actions: live.length ? live.slice(0, 3).map(x => open(x.p.id, x.p.short?.name ?? x.p.name)) : [{ label: '申請の準備を開く', run: { kind: 'view', view: 'apply' } }]
  };
}

/** 寝る所や食べる物が無いと言っているとき（chat/needs.ts の crisisIn）は、使える制度のあとに、勤め先のことの相談先と、話を聞いてもらえる所も */
function withDesk(a: ChatReply, q: string): ChatReply {
  if (!crisisIn(q, needsIn(q))) return a;
  const desk = absentIn(q)?.page === WORK_DESK ? [WORK_DESK] : [];
  return { ...a, text: [a.text, ...desk.map(d => d.say), TALK_SOS].join('\n'), sources: [...(a.sources ?? []), ...desk.map(d => ({ name: d.name, url: d.url })), HELPLINES.life.pages[0]!] };
}

/** このサイトの使い方・データの出どころ・保存したものの消し方を聞かれたとき（政策や予算のことではない質問）。そうでなければ null。age は、いつのデータかを聞かれて、集めた日時が読めないとき */
function ansSite(q: string, age: boolean): ChatReply | null {
  const page = NAMED_VIEWS.find(v => q.startsWith(VIEW_NAMES[v]) && VIEW_TAIL.test(q.slice(VIEW_NAMES[v].length)));
  if (page) {
    // 名前の中に「と」「について」のある画面は、かぎかっこで（「マイページを開く」「「事業と支出先」を開く」）
    const name = /と|について/.test(VIEW_NAMES[page]) ? `「${VIEW_NAMES[page]}」` : VIEW_NAMES[page];
    return { text: `${name}を開きます。`, action: { label: `${name}を開く`, run: { kind: 'view', view: page } } };
  }
  const me: ReplyAction = { label: 'マイページを開く', run: { kind: 'view', view: 'me' } };
  if (/(?:設定|記録|履歴|データ|入れた(?:もの|情報)|個人情報|やりとり|全部|ぜんぶ|すべて).{0,6}(?:消し(?!て(?:くれ|もらえ|ほし))|消す|消せ|けし(?!て(?:くれ|もらえ|ほし))|削除)/.test(q) && !/法律|法案|動き|ニュース|制度|補助金|予算/.test(q)) {
    return { text: 'マイページの「すべて消す」で、設定・ウォッチ・申請の準備の記録と、「AIに聞く」のやりとりを、まとめて消せます。', actions: [me] };
  }
  if (/(?:ここ|このサイト)(?:から|で|に)?(?:は|も)?(?:そのまま)?申請|申請(?:は|って|も)?(?:ここ|このサイト)|申請の準備(?:って|とは|は何|の使い方)/.test(q)) {
    return ansNoSend();
  }
  if (age || /^(?:この)?(?:サイト|データ|情報|数字)(?:は|の|って|が|で)*(?:誰|だれ|何|なに|いつ|どこ|正し|本当|信用|出典|更新)|^出典|^(?:このサイトの)?使い方|^(?:何|なに)ができ|^どうやって使/.test(q)) {
    return ABOUT_SITE;
  }
  return null;
}
const ABOUT_SITE: ChatReply = {
  text: '集めている情報源、集めた日時、答えの作り方は、「このサイトについて」に書いています。',
  actions: [{ label: '「このサイトについて」を開く', run: { kind: 'view', view: 'about' } }]
};
/** 載せているのは、どこまでか（「法律は全部載っている？」） */
function ansCover(ctx: ChatContext): ChatReply {
  const { model, today } = ctx;
  const first = firstDiet(ctx);
  const last = (model.data.matters.sessions ?? []).find(s => s.from <= today);
  return {
    text: [
      '全部ではありません。',
      ...(first ? [`・法律：${dayText(first, today)}に始まった国会から、あとにできたものです。それより前にできた法律は、入っていません。`] : []),
      ...(last ? [`・法案：いちばん新しい${sessionName(last)}に出ていたものです。`] : []),
      '・省庁の発表と、受付中の補助金：決まった情報源から集めたものだけです。',
      `・制度：中身を確かめた${model.programs.length}件です。市区町村の制度は、ほとんど載せていません。`,
      '情報源の一覧と、集めた日時は、「このサイトについて」にあります。'
    ].join('\n'),
    actions: ABOUT_SITE.actions!
  };
}

/** お金のことを聞いていると分かることば */
const MONEY_ASK_RE = /予算|お金(?!が?(?:も|すら|さえ)?(?:な|足り|ありませ))|いくら|税|円(?!しか|だけ)|(?<!学|生活|養育|食|教育|入院|通院|治療|交通|光熱|部|会)費(?!や)|額|料|支出|兆|億|使(?:わ|っ|い|う|え)/;
/** 自分や、身近な人のことを言っている */
const PERSON_RE = new RegExp(`(?<!大丈|工|農|漁|水)(?!私[立学鉄有費])(?:${ME}|${CLOSE}|${HOME}|${ELDER}|お?(?:ばあ|じい|にい|ねえ|兄|姉)(?:ちゃん|さん))`, 'u');
/** 遊びや作品の中の借金・返し終えた借金の話（「モノポリーで借金まみれになった」「借金300万円を返し終えた」）。国の借金のことではない */
const OTHER_DEBT_RE = /^(?!.*(?:国|日本|政府|財政|自治体|[市県町村]の)).*(?:(?:ゲーム|モノポリー|桃鉄|すごろく|映画|ドラマ|漫画|マンガ|小説)[^?？]*借金|(?:俳優|女優|芸能人|タレント|アイドル|歌手|選手|社長|有名人|あの人|知り合い|知人|友達|友だち|親戚)[^?？]{0,16}借金|(?:住宅|マイカー|教育)ローン|借金[^。?？]{0,12}(?:返し終|返済し終|完済))/;
/** 話しているのではなく、聞いている文の終わり */
const ASKING_END_RE = /[?？]\s*$|(?:です|ます|でしょう|だろう|の|ん)か[。.]?\s*$/;

/**
 * 困りごとを話しているらしいが、どの相談先かは読めない文（chat/urgent.ts の asideIn）には、話を聞いてもらえる所を1行添える。
 * 答えられないときと、文の中のことば（「学校」「介護」）だけを拾って予算の額を答えてしまうとき（お金のことは聞いていない）に。つらさやこわさを言っていれば先に、そこまで読めなければ終わりに。
 * 使える制度などを答えられて、いやなことも起きていると言っているときは、答えのあとに。heavy は、制度や手続きのことばの中で、つらさをはっきり言っているとき（urgentIn の after）
 */
function withAside(a: ChatReply, q: string, heavy = false): ChatReply {
  if ([a.action, ...(a.actions ?? [])].some(isFlow) && OTHER_DEBT_RE.test(q)) return { text: `${UNKNOWN_LINE}${CAN_ANSWER}` };
  const unread = a.text.startsWith(UNKNOWN_LINE);
  const beside = isFlow(a.action) && !MONEY_ASK_RE.test(q);
  // 身近な人や自分のことを話している文（「おばあちゃんのトイレと弟のごはんで毎日0時すぎる」）も、予算の額では答えない
  const aside = heavy ? 'danger' : asideIn(q, !unread && !beside) ?? (beside && PERSON_RE.test(q) && tellsAnything(q) ? 'talk' : null);
  if (!aside) return a;
  const page = HELPLINES.life.pages[0]!;
  const line = aside === 'danger' ? ASIDE_SOS : TALK_SOS;
  if (beside) return aside === 'talk' ? (ASKING_END_RE.test(q) ? a : { text: `${UNKNOWN_LINE}${CAN_ANSWER}\n${line}`, sources: [page] }) : { text: `${UNKNOWN_LINE}${line}`, sources: [page] };
  if (!unread) return { ...a, text: `${a.text}\n${SOFT_SOS}`, sources: [...(a.sources ?? []), page] };
  if (aside === 'talk') return { ...a, text: `${a.text}\n${line}`, sources: [...(a.sources ?? []), page] };
  const rest = a.text.slice(UNKNOWN_LINE.length);
  return { ...a, text: `${UNKNOWN_LINE}${line}${rest && rest !== CAN_ANSWER ? `\n${rest}` : ''}`, sources: [...(a.sources ?? []), page] };
}

/** だれかが亡くなった場合のことを、制度を開いて聞いているか（「子どもが亡くなったら」）。だれのことかを言っていない文（「死んだら楽になる？」）と、自分のことは、相談先を先に */
const DIED_IF_RE =
  /^(?!.*(?:私|自分|わたし|僕|ぼく|俺|おれ|楽に|らくに|つら|辛|かなし|悲し|さみし|寂し|さびし|どうしよう|死にたい|後を追|あとを追|ばいい|たらいい|だらいい|保険金)).*(?:子ども?|こども|子供|児童|赤ちゃん|娘|息子|夫|妻|旦那|だんな|主人|父|母|親|配偶者|世帯主|受給者|(?:もらって|受け取って)(?:い)?る人|家族|本人|年寄り|おじいちゃん|おばあちゃん)(?:さん)?(?:が|は|も)?[^。?!]{0,6}(?:亡くなっ|死ん|死亡し|他界し)(?:て(?:しまっ)?)?(?:たら|だら|た(?:場合|とき|時)|だ(?:場合|とき|時))/;

function answerOf(q: string, ctx: ChatContext, hits: SiteHits, rs: RsReader): ChatReply {
  // 命や暴力のことで困っている人には、何よりも先に、電話で相談できる所を（chat/urgent.ts）。画面のボタンがかぎかっこで引く、動き・変わること・制度の名前
  // （「「個人情報を不正に渡したり、盗んだりする罪」をわかりやすく説明して」）は、困りごとを話した文ではない
  const quoted = quotedTitle(q);
  const urgent = (quoted && isTitle(quoted, ctx)) || saysLongName(q, ctx) ? null : urgentIn(q);
  if (!urgent) return withAside(usualAnswer(q, ctx, hits, rs), q);
  // つらそうだと読めるだけで、使える制度や窓口のことも答えられるとき（「店の売上が落ちた。もう限界です」「夫が亡くなりました」）は、その答えを先に、相談先はそのあとに
  // 制度を開いたまま、受け取れるかを聞いているとき（「うつで働けなくても受けられる？」）も。学校に行けないことを、その条件として言っているとき（「子どもが不登校でももらえる？」）も
  // 「子どもが亡くなったら」は、起きたことではなく、その場合のこと
  const iffy = urgent.kind === 'life' && !!openedProgram(ctx) && DIED_IF_RE.test(plain(q));
  const opened = iffy || ((urgent.soft || urgent.kind === 'school') && /もら[えっいう]|貰|受け(?:ら|と|取)|支給|受給|対象|申請|使え|書類|診断書/.test(q) && !!ofOpened(q, ctx));
  // 制度や手続きのことを聞きながら、つらさも言っているとき（「給付金の書類を書こうとしても、泣いてばかりいます」）も
  if (!opened && urgent.after) return lateReply(withAside(usualAnswer(q, ctx, hits, rs), q, true));
  if (!opened && !(urgent.soft && (needsIn(q).length > 0 || absentIn(q)))) {
    const told = ansUrgent(urgentReply(urgent), q, ctx);
    const kids = HELPLINES.school.lines[0]!;
    return urgent.kind === 'threat' && YOUNG_RE.test(q) ? { ...told, text: `${told.text}\n子どもの相談は、${kids.name}（${kids.tel}）でも、24時間、無料で聞いてもらえます。`, sources: [...(told.sources ?? []), HELPLINES.school.pages[0]!] } : told;
  }
  const a = lateReply(usualAnswer(q, ctx, hits, rs));
  const line = urgent.kind === 'school' ? SCHOOL_SOS : SOFT_SOS;
  return { ...a, text: `${a.text}\n${line}`, sources: [...(a.sources ?? []), HELPLINES[urgent.kind === 'school' ? 'school' : 'life'].pages[0]!] };
}

/** 画面に出ている題・名前（動き・変わること・制度）そのものか */
const isTitle = (said: string, { model }: ChatContext): boolean => !!changeNamed(said, model.updates) || model.updates.some(u => u.title === said) || model.programs.some(p => p.name === said);

/** 「個人情報」のほかのことばも言って、変わること（「個人情報の罰則」「子どもの個人情報」）を聞いているか。このサイトに入れた情報のことではない */
function saysOtherData(q: string, { model }: ChatContext): boolean {
  const hit = changeSaid(q, model.visibleUpdates);
  return !!hit?.only && hit.words.some(w => !'個人情報'.includes(w));
}
/** 変わることの長い名前（10字から）を、そのまま言っているか（「個人情報を不正に渡したり、盗んだりする罪はいつから？」）。短い名前は、困っている人のことばにも出てくる */
const saysLongName = (q: string, { model }: ChatContext): boolean => model.updates.some(u => u.changes?.some(c => c.name.length >= 10 && q.includes(c.name)));

/** 「公職選挙法の改正で18歳から投票できるようになったのはいつ？」：いまの法案のことを答える前に、前の改正のことは載せていないと言う */
const withAgo = (a: ChatReply, q: string, ctx: ChatContext): ChatReply => (askedAgo(q, ctx) ? { ...a, text: `${AGO}\n${a.text}` } : a);

/** どの法案にも載せていないことと、その言い方 */
const BILL_LACKS: readonly (readonly [RegExp, string])[] = [
  [/傍聴/, '傍聴のしかた'],
  [/意見(?:を|の)?(?:送|出(?!た))|意見募集|パブ(?:リック)?コメ/, '法案への意見の送り方'],
  [/窓口|問い?合わ?せ|連絡先|電話番号|相談(?:先|したい|でき)/, '法案の問い合わせ先'],
  [/費用|いくら(?:かか|使)|税金を?(?:使|かけ)|予算/, '法案にかかる費用']
];
/** 名前を言った法案（1件）に、載せていないことを聞かれたとき（「国籍法の改正に賛成した党は？」「国籍法の改正の相談窓口は？」）：開いて聞いたときと同じに、先にそう言う */
function withLack(a: ChatReply, q: string, ctx: ChatContext): ChatReply {
  const run = a.action?.run;
  const u = run?.kind === 'update' ? ctx.model.upById.get(idOfKey(run.id)) : undefined;
  const m = u ? ctx.model.matterOf(ctx.model.matterIdOf(u.id)) : null;
  if (!m?.id.startsWith('gian:')) return a;
  const asked = lacksIn(q);
  // 「否決されたら教えて」は、動いたら知りたいという頼み（見通しを聞いてはいない）
  const lacks = asked === 'outlook' && /(?:たら|とき(?:は|に)?)、?(?:また)?(?:教え|おしえ|知らせ|通知)/.test(q) ? null : asked;
  const other = a.text.includes('金額：') ? undefined : BILL_LACKS.find(([re]) => re.test(q))?.[1];
  const line = lacks ? lackLine(lacks, { m, u }, q) : other ? `${other}は、載せていません。公式ページで確かめてください。` : '';
  return line && !a.text.includes(line) ? { ...a, text: `${line}\n${a.text}` } : a;
}

/** 名前を言って中身を聞かれた法案（「国籍法の改正案は何が変わるの？」）の答え：その法案を開いて聞いたときと同じ */
const billInside = (m: Matter, ctx: ChatContext, hits: SiteHits, rs: RsReader): ChatReply =>
  usualAnswer('この法案の内容は？', { ...ctx, state: { ...ctx.state, view: 'watch', arg: m.id, openUp: null } }, hits, rs);

function usualAnswer(q: string, ctx: ChatContext, hits: SiteHits, rs: RsReader): ChatReply {
  const { model, state } = ctx;
  // このサイトのこと（「ウォッチって何？」「アプリはある？」「だれが作っているの？」）と、あいさつ（chat/site.ts）
  const self = (saysOtherData(q, ctx) ? null : ansSelf(q)) ?? siteAnswer(q, opensOne(ctx), undefined, state.view === 'me');
  if (self) return self;
  // 載せているのは、どこから集めたものか・それで全部か（「情報源は？」「法律は全部載っている？」）
  if (sourceAsk(q)) return ABOUT_SITE;
  if (coverAsk(q)) return ansCover(ctx);
  // 予算や国会のことばの意味（「政令って何？」「予算とは」：chat/terms.ts）。何かを開いていても
  const term = termAsk(q);
  if (term) return ansTerm(term, ctx);
  // その手に入れ方や調べ方（「GビズIDはどうやって取る？」「国会の議事録は？」「GビズIDまだ取ってない。間に合う？」）
  const get = termHowAsk(q) ?? termBare(q) ?? termLate(q);
  if (get) return ansTermHow(get, q, ctx);
  const two = differAsk(q);
  if (two) return { text: two.map(t => t.say).join('\n'), sources: two.flatMap(termSources).filter((s, i, all) => all.findIndex(x => x.url === s.url) === i) };
  // このサイトの中心の質問（「国会で何が決まった？」「閣議決定は？」「国のお金は何に使われている？」：chat/basics.ts）。国会や政府のことだと言っていれば、法案や事業を開いていても、国全体のこと
  const basic = /「/.test(q) ? null : basicAsk(q, ctx.today);
  const nation = basic && saysNation(q) ? ansBasic(basic, ctx) : null;
  if (nation) return nation;
  // 「政策の動き」のページの行（法律や案の中身）を、名前やふだんの呼び方で言っている質問（「定数削減はどうなった？」「EVの重量税は上がる？」）
  const row = changeFirst(q, ctx);
  if (row) return row;
  // 開いている法案や発表の、続きの質問（「いつ成立しますか」「何が変わるの」）。同じことばで、全体のことを聞く規則（予定・法案の並び）より先に見る
  const about1 = ansOpenedMove(q, ctx, hits, rs);
  if (about1) return about1;
  // 「事業と支出先」で開いている、1つの事業・支出先のこと（chat/rsPage.ts）
  const rsAt = openedRs(state);
  const onPage = rsAt && !asksElse(q, ctx) ? ansRsPage(q, rsAt, rs.page(), ctx.today) : null;
  if (onPage) return onPage;
  const change = opensOne(ctx) ? null : ansChanges(q, ctx);
  if (change) return change;
  // 「消費税の改正は？」：税率を変える、成立した法律が一覧にあれば、その説明（いつから・何が変わる）。法案の進み具合（下の billAnswer）より先に見る。ウォッチに足す頼みは、下の watchAnswer で
  const taxed = asksToWatch(q) ? null : taxLawAsk(q);
  const taxLaw = taxed && (rateLawOf(model.budget.src.find(s => s.name === taxed)?.id ?? '', ctx) ?? taxActOf(taxed, ctx));
  if (taxLaw) return ansUpdate(taxLaw, ctx, taxed);
  // 「法人税の改正は？」：その税だけの法律が無くても、ほかの法律に、その税の変わることがあれば、それを
  const taxTurns = taxed && !besideTax(q) ? changeList([taxed], taxTurnsOf(taxed, ctx), true, ctx, q) : null;
  if (taxTurns) return withChanges(taxTurns, { text: '', actions: [] });
  // 締切と予定（「きょうが締切の補助金は？」「今月の締切は？」「今後の予定は？」「税制改正大綱はいつ？」：chat/dues.ts）と、
  // 段階で聞かれた国会の法案（「審議中の法案は？」「否決された法案は？」：chat/bills.ts）。どちらもせまく読むので、ウォッチの規則より先に見る
  // （「防衛の法律は？」は、その分野の、成立した法律の並び：下の theme の規則）
  const field = /^(.+?)の法律(?!案)/.exec(q)?.[1];
  const inside = (m: Matter): ChatReply => billInside(m, ctx, hits, rs);
  const due = dueAnswer(q, ctx);
  if (due) return due;
  // 児童手当を開いたままの「手当の改正で何が変わる？」は、その制度のこと
  const own = openedProgram(ctx);
  const bills = (field && themeWord(field) === field) || (own && onOpened(q, own.name, ctx)) ? null : billAnswer(q, ctx, billHelp(ctx, hits), inside);
  // 「野党が反対した国籍法の改正案は？」には、賛否を載せていないことを、先に言う
  if (bills) return withAgo(/賛成|反対/.test(q) ? withLack(bills, q, ctx) : bills, q, ctx);
  // 2つ以上の制度を、名前で言っているとき（「児童手当と児童扶養手当のちがいは？」「児童手当と児童扶養手当はいくら出る？」：chat/sides.ts）。
  // 1つの名前をさがす規則（下の quotedTitle・calledProgram・ansNeed・namedPrograms）は、片方しか答えないので、先に見る
  const both = ansOthers(q, ctx) ?? ansSides(q, ctx, hits);
  if (both) return both;
  // 「市の予算はいつ成立する？」「県の税金は何に使われている？」：国の予算や、成立した法律で答えない
  const local = localMoney(q);
  if (local) return ansLocalMoney(q, local, ctx);
  // 「参議院で審議中の公職選挙法の改正はどうなった？」：公職選挙法を変える法案は、衆議院にもある
  const housed = billInHouse(q, ctx, asksToWatch(q));
  if (housed) return usualAnswer(housed, ctx, hits, rs);
  // 「令和9年度予算はいつ決まる？」は、その予算の案件の答え（いまの段階と、次の節目の時期）
  const when = budgetWhenAsk(q, model.matters);
  // 制度を開いていて、名前を言わずに「この補助金をウォッチして」「次の公募が始まったら教えて」なら、その制度のこと
  const shown = openedProgram(ctx);
  const w =
    (when && passedDay(q, watchAnswer(when, ctx))) ||
    // 「概算要求はどうなった？」は、題に「概算要求」とある府省の発表ではなく、次の年度の予算の概算要求
    (basic?.kind === 'request' && ansBasic(basic, ctx)) ||
    // 「公職選挙法違反で捕まった議員はどうなった？」は、その法律を変える法案のことではない
    (/法違反/.test(q) && !asksToWatch(q) ? null : watchAnswer(shown ? namedWatch(q, shown) : q, ctx));
  // 「省エネの補助金が出たらメールで教えて」：待ち受けに足して、メールは届かないことも言う
  if (w) return w.effects && CHANNEL_RE.test(q) ? { ...w, text: `${w.text}\n${NO_MAIL}`, ...(w.unstored ? { unstored: `${w.unstored}\n${NO_MAIL}` } : {}) } : w;
  // 「野党が出してた消費税を下げる案は、結局どうなった？」：消費税の率や、内閣が出した法律では答えない
  const membersBill = /ウォッチ|たら|知らせ|通知|メール/.test(q) ? null : billBy(q, ctx);
  if (membersBill && membersBill !== q) return usualAnswer(membersBill, ctx, hits, rs);
  const byWhom = whoSends(q, ctx);
  if (byWhom) return byWhom;
  const left = leftOff(q, ctx);
  if (left) return left;
  if (doItForMeAsk(q)) {
    const p = calledProgram(q, ctx)?.p ?? model.programs.find(x => q.includes(x.name));
    return ansNoSend(p?.apply && !isOver(p, ctx.today) ? p : undefined);
  }
  const quoted = quotedTitle(q);
  if (quoted) {
    // 同じ題のもの（「公職選挙法の一部を改正する法律案」）がいくつもあれば、開いているもの
    const own = openedMove(ctx);
    const u = own?.u && [own.m?.title, own.u.title].includes(quoted) ? own.u : model.updates.find(x => x.title === quoted);
    if (u) return ansUpdate(u, ctx);
    // 変わることの行の「AIに聞く」（「「電気自動車の重量税」をわかりやすく説明して」）
    const c = changeNamed(quoted, model.updates);
    if (c) return ansChange(c, ctx);
    const p = model.programs.find(x => x.name === quoted);
    if (p) return ansOne(p, ctx, q, /申請|書類|提出/.test(q));
  }
  // 載せている情報が、いつのものか（「最終更新はいつ？」「データは古くない？」）。「最新の情報は？」は、動きの一覧
  const age = dataAsk(q);
  const page = ansNotJudged(q) ?? ansHere(q, ctx, hits, rs) ?? (age && ansDataAge(age, ctx)) ?? ansSite(q, !!age) ?? (basic && ansBasic(basic, ctx)) ?? (latestAsk(q) ? ansUpdates(undefined, false, ctx) : null);
  if (page) return page;
  // 「国籍法の改正のニュースを見て思ったのですが、児童手当はいくらですか？」：法律の名前は前置き。聞いているほうだけで答えられれば、その答え
  const aside = quoted ? null : lawAside(q, ctx)?.rest;
  const asked = aside ? usualAnswer(aside, ctx, hits, rs) : null;
  if (asked && !asked.text.startsWith(UNKNOWN_LINE)) return asked;
  // 決まった形では読めなくても、法律の名前のすぐあとが改正や審議のことばなら、その法案のこと（「国籍法の改正案は、いつ成立しそう？」「国籍法の審議、いまどこ？」）
  const mentioned = quoted ? null : billMentioned(q, ctx);
  if (mentioned && mentioned !== q) return withAgo(withLack(usualAnswer(mentioned, ctx, hits, rs), q, ctx), q, ctx);
  // 制度（補助金）を開いたままの、続きの質問（「引っ越したらまた手続きがいる？」「落ちた理由は教えてもらえる？」）。申請の準備で、出し方や書類だけを聞かれたとき（「提出のしかたは？」）は、下で、その制度の申請のしかた
  const papers = state.view === 'apply' && /申請|書類|そろえ|提出/.test(q);
  if (!(quoted && /法|案|予算|補助|助成|給付|事業|計画|について/.test(quoted)) && !(papers && only(plain(q), '申請', '書類', 'そろえ', '提出', '必要', 'しかた', '仕方', '方法', 'やり方', '手順', 'どう', '何', 'なに', 'これ', 'この')) && ofOpened(q, ctx)) {
    const g = openedGrant(ctx);
    return shown ? ansFollow(shown, q, ctx) : ansOpenGrant(g!, ctx);
  }
  // 「この件を説明して」「この法律はいつから？」は、政策の動きで開いている項目（開いた動きの「AIに聞く」は、AIが書いた題を聞いた文に引かず、「この件」で聞く）
  // ウォッチでは、アドレスが指している案件の、いちばん新しい動き（#watch/gian:… の案件の動きは、人が書いた記録のこともある）
  const move = openedMove(ctx);
  const watching = state.view === 'watch' ? move?.m : null;
  const opened = quoted ? undefined : move?.u;
  // 「支援金はいくら？」は、説明に「支援金」とある動きのこと（消費税の税率を下げる法律の「就業者負担軽減支援金」）。その動きを開いているか、そう書いた動きが1件だけのとき
  const aids = !quoted && bareAid(q, ctx) && !(WORKER_AID_RE.test(q) ? /高校|学校|授業料|子育て|被災|災害|医療/ : /高校|学校|授業料|子ども|子育て|被災|災害|医療/).test(q) ? model.updates.filter(u => /(?<!就学)支援金/.test(u.summary)) : [];
  const thisOne = THIS_MOVE_RE.test(q);
  // 「この件はどうなってる？」「この予算はいつ決まる？」は、案件の進み具合（「その後どうなった？」と同じ答え）。動きの記録がまだ無い案件も
  if (watching && thisOne && !quoted && (!opened || /どうな|進み|段階|いつ(?:ごろ|頃)?(?:決ま|成立|通)/.test(q))) {
    const how = watchAnswer('この件は、その後どうなった？', ctx);
    if (how) return how;
  }
  const aid = thisOne ? undefined : (aids.find(u => u.id === opened?.id) ?? (aids.length === 1 ? aids[0] : undefined));
  if (aid) {
    const i = aid.changes?.findIndex(c => c.name.includes('支援金')) ?? -1;
    const a = i < 0 ? ansUpdate(aid, ctx) : ansChange({ u: aid, i }, ctx);
    return aid.id === opened?.id ? a : { ...a, text: `「支援金」のことは、次の動きの説明にあります。\n${a.text}` };
  }
  const here = thisOne ? opened : undefined;
  if (here) {
    const a = move?.row ? ansChange(move.row, ctx) : ansUpdate(here, ctx);
    if (move && isBillMove(move) && (lacksIn(q) || BILL_LACKS.some(([re]) => re.test(q)))) return withLack(a, q, ctx);
    return move && isBillMove(move) && !here.qa && /内容|中身|概要|変[わえ]|関係|対象|影響|ポイント|要[点約旨]|目的|ねらい|狙い|趣旨|背景|理由|問題点|説明|くわしく|詳しく|どんな/.test(q) ? { ...a, text: `${lackLine('content', move)}\n${a.text}` } : a;
  }
  // ほかの呼び方で言った制度（「横浜市の子どもの手当は？」「失業保険はいくらもらえる？」「国の子ども手当は？」）。予算や動きを聞いていれば、その制度の名前でさがす
  // （「子どもの手当にいくら使ってる？」は、制度の名前より、分野の言い方なので、下で、予算の内訳の答え）
  const called = calledProgram(q, ctx);
  const about = !!called && !NOT_THE_PROGRAM_RE.test(q.replace(`国の${called.said}`, ''));
  if (called && (about || !called.loose)) return about ? ansCalled(called.p, called.said, q, ctx) : ansCalledMore([called.p], calledLine(called.p, called.said));
  // 困りごと・したいこと（「会社をやめたら、もらえるお金は？」「家賃が払えない」）と、府省の名前（「厚労省の最近の動きは？」）
  // 高校や大学の授業料の制度を開いて「入学金は？」「授業料は先に払う？」と聞いたとき（学校の種類を言っていなければ）は、開いている制度のこと
  if (shown && !called && FEES_RE.test(q) && !NATION_RE.test(q) && !/高校|大学|短大|専門学校|塾|予備校|幼稚園|保育|小学|中学/.test(q) && JSON.stringify(shown).includes('授業料')) return ansFollow(shown, q, ctx);
  // （人が言ったことを引いているだけなら（「社長に聞いても「みんな我慢してる」って」）、ふつうに読む）
  const need = quoted && !SPOKEN_RE.test(q) ? null : ansNeed(q, ctx, hits);
  if (need) return withDesk(need, q);
  const office = officeAsk(q);
  // 「防衛省の予算は？」「防衛省の支出は？」は、予算の分野（防衛関係費）の答え
  const told = office && !(office.name === '防衛省' && office.want === 'projects' && !/事業/.test(q)) ? ansOffice(office, ctx, hits, rs) : null;
  if (told) return told;
  // 申請の準備を開いていても、ほかの制度の名前を言っていれば、その制度のこと
  if (papers && !model.programs.some(x => x.id !== state.applyId && q.includes(x.name))) {
    const p = applyProgramOf(model, state);
    if (p) return condOnly(q) ? ansProgram(p, ctx, q) : ansApply(p, ctx, q);
  }
  // 「歳出の円グラフ ①社会保障 ②(  ) ③地方交付税 の②って何」：使いみちを、大きい順に
  if (/歳出|使いみち|使い道/.test(q) && /グラフ|順位|順番/.test(q) && /[①-⑨]|[(（][\s　]*[)）]|空欄|穴埋め|何番目/.test(q)) return ansBiggest(ctx);
  // 予算の名前（分野・内訳・財源）を先に探し、聞き方は、その名前を除いた残りのことばで見分ける
  // （内訳「国立大学・私学などへの助成」の「私」「助成」や、「陸海空をまとめる部門」の「まとめ」を、制度やまとめの質問と取りちがえない）
  // 制度の名前の中に出てくることば（「年金生活者支援給付金」の「年金」）は、予算の名前ではない
  const inProgram = programNameSpans(q, model.programs);
  // 「借金があっても生活保護は受けられる？」の「借金」も、国債のことではなく、聞いている人の借金
  const names = budgetNamesIn(q, model.budget).filter(n => !inProgram.some(([a, b]) => a <= n.at && n.at + n.len <= b) && !(inProgram.length && /^借金/.test(q.slice(n.at)) && !/国の|日本の|政府の/.test(q)));
  const rest = names.reduce((s, n) => s.slice(0, n.at) + '　'.repeat(n.len) + s.slice(n.at + n.len), q);
  // 制度や補助金を開いたままの「高校を卒業したら」「年金に影響する？」は、教育や社会保障の予算のことではない
  if (!called && !quoted && !namedPrograms(q, ctx).length && dailyOf(q, names, ctx)) return shown ? ansFollow(shown, q, ctx) : ansOpenGrant(openedGrant(ctx)!, ctx);
  // 買いたいものを言っているとき（「うちの店でレジを買いたい。補助金ある？」）。制度の名前も言っていれば（「持続化補助金で看板は作れる？」）、下で、その制度の答え
  const byName = namedPrograms(q, ctx);
  // 略した名前（「小規模持続化補助金」）は、市区町村・都道府県の名前もあれば読まない（「横浜市の小規模補助金は？」は、横浜市の補助金のことかもしれない）
  const short = byName.length || saysPlace(q) ? null : nameIn(q, ctx);
  const thing = byName.length || short ? '' : thingToBuy(q);
  // 「冷蔵庫を先に買っちゃいました。後から補助金を申請しても無理ですか」：しくみのこと
  if (thing && boughtFirst(q)) return GRANT_RULE;
  // 事業で買うと決まっていないもの（「教科書」「ベビーカー」）は、制度の説明にそのことばがあるか、事業者・団体の立場のときだけ
  if (thing && (toolLike(thing) || [matchAud(q), state.pf.kind].some(a => a === 'biz' || a === 'npo') || model.programs.some(p => !isOver(p, ctx.today) && thingSaid(p, thing)))) return ansThing(thing, matchAud(q), prefSaid(q), ctx);
  // 市区町村の名前（「横浜の補助金は？」「うちの市の支援は？」）。制度や、国のお金・動きのことを言っていれば、そのこと
  const town = PROGRAM_RE.test(rest) || TOWN_AID_RE.test(q) ? (thing || SPEND_RE.test(rest) || byName.length || short || programNameSpans(q, model.programs).length ? '' : cityIn(q)) : '';
  // 「私立」「私学」「私的」「私有」などの「私」は、自分のことではない。制度の名前も言っていれば（「私は児童手当もらえる？」）、その制度のこと
  const mine = /私(?![立学的有道鉄企費募塾設])|わたし|自分|うち/.test(rest) && /制度|補助金|助成|給付|使え(?:る|ます)|もらえ(?:る|ます)|合う/.test(rest) && !/予算|支出|税金/.test(rest);
  if (mine && !byName.length && !short) {
    // 「うちの会社で使える補助金は？」「個人事業主の私が使える補助金は？」：立場を言っているので、設定が無くても、その立場の一覧
    // 「うちの店が使える省エネの補助金は？」なら、「省エネ」のある補助金を先に
    const aud = matchAud(q);
    const fit = (): ChatReply =>
      (USABLE_RE.test(q) ? ansTopic(q, topicWords(q.replace(USABLE_RE, ''), model.programs), aud, ctx, hits) : null) ?? (aud === 'biz' || aud === 'npo' || aud === 'local' ? ansPrograms(aud, ctx, q) : ansMatched(ctx));
    return town ? ansTown(town, fit()) : (ansOpened(q, ctx) ?? fit());
  }
  if (ownDataAsk(rest)) return ansPrivacy(state.view === 'about');
  // 2つ以上の名前を、ならべて・くらべて聞いているとき（「防衛費と教育費はどちらが多い？」）は、下で、どれにも答える
  const pair = pairOf(q, names, ctx);
  const useName = names.find(n => n.kind !== 'src');
  const srcName = names.find(n => n.kind === 'src');
  // 分野：名前（「その他」も）があればその分野、なければ分野のことば（年金・自衛隊・返済など）
  // 「地方消費税」「防衛特別法人税」の「地方」「防衛」は、分野のことではない（chat/taxes.ts）
  const beside = besideTax(q);
  const theme = beside ? undefined : (useName && model.useById.get(useName.id)?.theme) || matchTheme(q, ctx);
  // 制度の名前（「持続化補助金はまだ申し込める？」の「持続化補助金」）。予算の名前が出てくる質問は、予算として答える
  const part = budgetPartsIn(q, model.budget, true)[0];
  // 「教育の予算は？」「奨学金の予算は？」は、名前に「教育」のある制度のことではなく、その分野・内訳の予算（制度の名前をそのまま言っていれば、制度のこと）
  const word = themeWord(q);
  // 「生活保護の予算は？」：制度の名前が、そのまま内訳の名前の部分（「生活保護・福祉」）でもあるとき、国のお金を聞いていれば、その内訳
  const partOwn = !!part && inProgram.some(([a, b]) => a === part.at && b === part.at + part.len);
  const spend = partOwn ? OWN_SPEND_RE.test(q.slice(part.at + part.len)) : SPEND_RE.test(rest) && !PROGRAM_RE.test(rest) && (!!part || (!!word && standsAlone(q, q.indexOf(word), word.length))) && !inProgram.length;
  // 「教育の動きは？」「教育の中でいちばん増えたのは？」も、名前に「教育」のある制度のことではない
  const notProgram =
    (!!word && !inProgram.length && !PROGRAM_RE.test(rest) && (/動き|ニュース|法律|法案|内訳/.test(rest) || !!rankOf(rest))) ||
    // 「奨学金の返済を減らす法律は？」は、授業料の減免や、返さなくてよい奨学金の制度のことではない
    (/法律|法案/.test(q) && /奨学金.{0,6}(?:返済(?!不要)|返還|返[しす](?!たく|必要))/.test(q));
  // 注意の要る名前（「ものづくり補助金」「中小企業新事業進出補助金」。nameSaid）を言っていれば、その制度のこと
  const noted = model.programs.filter(p => nameSaid(p, q));
  // 「中小企業の業務改善助成金は？」の「中小企業」は、だれが使うかで、予算の名前（中小企業対策費）ではない（「自治体向けの交付金は？」は、ぜんぶで予算の名前）
  const who = q.length - dropWho(q).length;
  // 略した名前の中にあることば（「年金給付金」の「年金」）も、予算の名前ではない
  const at = short ? q.indexOf(short.said) : -1;
  const spentName = names.some(n => n.at + n.len > who && !(at >= 0 && at <= n.at && n.at + n.len <= at + short!.said.length));
  const named = noted.length ? noted : spentName || spend || notProgram ? [] : byName;
  const callQ = OPEN_RE.test(rest);
  // 言われた制度（ps）の、聞かれたことに合う答え
  const ansOf = (ps: readonly Program[]): ChatReply => {
    // 「どこに申し込めばいい？」は、受付のことではない
    const open = callQ && !PLACE_RE.test(q);
    if (ps.length > 1 && (!open || COND_RE.test(q))) return ansSeveral(ps, q, ctx);
    return open ? ansProgramStates(ps, ctx) : ansOne(ps[0]!, ctx, q);
  };
  // 略した名前（「小規模持続化補助金はいくら？」「IT補助金の締切は？」）。1つなら、どの制度のことかを先に言う
  if (short && !noted.length && !spentName && !spend && !notProgram) {
    if (NOT_THE_PROGRAM_RE.test(q)) return ansCalledMore(short.ps, nearLine(short));
    const a = ansOf(short.ps);
    if (short.ps.length > 1) return a;
    // かっこ書きを除いた名前そのもの（「質問があります。傷病手当金は…」）なら、近い名前とは言わない。前の名前やふだんの呼び方（「ＩＴ導入補助金　は　いつまで」）は、いまの名前のことだと言う
    const [near] = short.ps;
    if (nameForms(near!).said.has(progKey(short.said)) && !near!.aka?.some(w => progKey(w) === progKey(short.said))) return a;
    // 事業者の補助金は、Jグランツの募集にも名前の近いものがあるので（「GX補助金」と「建築GX・DX推進事業」）、その件数とボタンも
    const jg = short.ps[0]!.aud.map(x => jgrantsFor(x, ctx)).find(Boolean);
    return { ...a, text: [nearLine(short), a.text, ...(jg ? [jg.line] : [])].join('\n'), ...(jg ? { actions: [...(a.actions ?? []), jg.act] } : {}) };
  }
  // 制度・動きを聞くことばのほかに、規則の知らない話題のことば（「半導体の補助金は？」の「半導体」）があり、
  // そのことばでサイトの中をさがして当たるものがあれば、話題を外した一覧を答えにせず、さがすボタンを先に、一覧を開くボタンを2つめに出す
  // （画面は動かさない）。そうでなければ、いつもの答え（handOff）
  if (named.length) {
    const a = ansOf(named);
    // 「ものづくり補助金は？」に、名前の似た別の補助金で答えるときは、別のものだと先に言う
    const one = noted[0] ? { ...a, text: `載せているのは、${/別の/.test(noted[0].nameNote!) ? '名前の似た、' : ''}${noted[0].name}です。${nameSaid(noted[0], q)}\n${a.text}` } : a;
    // 制度に使っている国のお金を聞かれたとき（「児童手当の予算は？」「生活保護にいくら使っている？」）は、制度の説明では答えにならない。
    // 予算のデータは制度ごとではないので、制度の名前でさがすボタンを先に、制度の一覧を2つめに。もらえる額の質問（「いくら出る？」）は、制度の答え
    // さがすことばは、制度の名前そのもの（「持続化補助金（創業型）」。かっこや「の」が入っていても、そのまま）か、打ったままのまとまりだけ。
    // 語の一部になるなら、制度の答え
    if (!spentOn(rest, named)) return one;
    const body = q.replace(/[?？!！。\s]+$/, '').replace(SPEND_TAIL, '').trim();
    const name = named.find(p => p.name === body)?.name;
    const words = name ?? searchWords(body);
    const runs = wholeRuns(q);
    return (name || words.split(' ').every(w => runs.includes(w) && topicRun(w))) && words && hits(words) ? ansSearch(words, one.action ?? FIND_ALL) : one;
  }
  // 「申請が通ったら教えて」「審査の結果はいつわかる？」：制度の一覧を答えにしない。「申請が通る確率は？」「補助金の採択結果は？」は、審査や採択の答え。「採択されたらいつお金が入る？」は、しくみの答え
  if (!quoted && paperAsk(q)) return { text: '出した書類や申込みが、そのあとどうなったかは、このサイトには届きません。出した窓口で確かめてください。', actions: [FIND_ALL] };
  const judged = judgeAsk(q);
  if (!quoted && (judged || resultAsk(q)) && !topicWords(q.replace(JUDGED_WORDS_RE, ''), model.programs)) return paidAsk(q) ? GRANT_RULE : judged || grantRuleAsk(q) || /確率|割合|倍率|基準/.test(q) ? ansPicked(q, ctx) : ansResult(q, ctx);
  // 制度の名前に似たことばはあったが、その制度のことではなかったとき（「年金給付金は私ももらえますか。年金は月6万です」）
  if (mine) return ansMatched(ctx);
  // 開いている制度の説明にだけある、長いことば（「支援事業者の探し方は？」の「IT導入支援事業者」）
  const long = shown && !town && onlyOf(q, shown, ctx) ? saidOn(q, shown, ctx, '', 7) : null;
  if (long) return ansSaid(long, shown!, ctx);
  // 「消費税の軽減税率制度は？」の「制度」は、税率のこと
  const sumOf = !!useName && /総額|前年度?比/.test(rest) && !/補助金|助成|給付|制度|もらえる|使える|申請|公募/.test(rest);
  if ((PROGRAM_RE.test(rest.replace('軽減税率制度', '')) && !sumOf) || town) {
    const aud = matchAud(q);
    const topic = topicWords(q.replace(USABLE_RE, ''), model.programs);
    const opened = !quoted && !topic && !town && aud === 'all' ? ansOpened(q, ctx) : null;
    if (opened) return opened;
    // 「補助金は返さなくていいの？」「補助金をもらう前に買ってもいい？」：しくみの説明は載せていないので、一覧を答えにしない
    if (!topic && !town && grantRuleAsk(q)) return /審査|採択/.test(q) ? ansPicked(q, ctx) : GRANT_RULE;
    // 立場を言わずに、いま受け付けている制度を聞かれたとき（「いま受付中の補助金は？」）
    const all = callQ && aud === 'all' ? ansCalls(ctx) : ansPrograms(aud, ctx, q);
    // 「補助金の申請方法は？」：どの制度のことかが分からないので、1つずつ聞く聞き方を先に
    const eg = applyAsk(q) ? stanceList(model.programs, aud, ctx.today).filter(p => p.apply && !isOver(p, ctx.today)) : [];
    const list = eg.length ? { ...all, text: `${askOne(eg, q)}\n${all.text}` } : all;
    // 制度の名前に入っている分野のことば（「年金はいくらもらえる？」の「年金」）は、話題から外れる。立場も受付も聞いていなければ、
    // 分野に関係のない一覧を答えにせず、そのことばでさがすボタンを先に
    const own = theme && !topic && aud === 'all' && !callQ ? (useName ? q.slice(useName.at, useName.at + useName.len) : themeWord(rest)) : undefined;
    // 「太陽光の補助金は？」「東京都の補助金は？」：そのことばのある制度と、受付中の補助金を並べる。人が書いた予定にあることば（「第3号被保険者制度は廃止される？」）は、その予定のこと（handOff）
    const about = calendarSaid(topic, model.calendar) ? null : ansTopic(q, topic, aud, ctx, hits);
    if (about) return about;
    if (town) {
      // 町の名前を除いた話題（「札幌の省エネの補助金は？」の「省エネ」）。「横浜市の手当は？」のように、制度のことばが無ければ、どんなときのことかをたずねる
      const more = topicParts(topic).filter(w => !townIn(`${w}の`)).join(' ');
      return PROGRAM_RE.test(rest) ? ansTown(town, handOff(more, list, hits, 'programs', ctx), !more) : ansTown(town, ansWhich());
    }
    return own && topicRun(own) && standsAlone(q, q.indexOf(own), own.length) ? ansSearch(own, list.action) : handOff(topic, list, hits, 'programs', ctx);
  }
  // 消費税の率（「消費税は何%？」「食料品の消費税は？」「2027年の消費税は？」「消費税はいつ下がる？」）は、税収ではなく、画面の日の率と期間から
  const vat = vatOf(q, ctx);
  if (vat) return ansVat(vat, ctx);
  // 税率が変わる時期を聞かれたとき（「食料品の消費税はいつから1%になる？」「消費税減税の法律はいつから？」）は、その成立した法律の動きで答える
  // 税の名前を言わない「税率が変わるのはいつ？」は、税率を変える法律があれば、それで。税のページの「いつ下がるの？」は、その税のこと
  const flowPage = currentFlow(model, state);
  const rateSrc = srcName?.id ?? (flowPage.kind === 'src' && !names.length && !theme && /^(?:いつ|何[%％])/.test(q) ? flowPage.source.id : undefined);
  const rateLaw = rateSrc ? rateLawOf(rateSrc, ctx) : /税率/.test(rest) && !OTHER_RATE_RE.test(rest) ? model.budget.src.map(s => rateLawOf(s.id, ctx)).find(Boolean) : undefined;
  // 「消費税10%はいつから？」の10%は、いまの税率（財源の説明にある）で、その法律で変わる率ではない
  const pct = /(?<!\d)\d+%/.exec(q.normalize('NFKC'))?.[0];
  const rateNow = !!pct && !!rateLaw && !!srcName && !!model.srcById.get(srcName.id)?.desc.includes(pct) && !`${rateLaw.title}${rateLaw.summary}`.includes(pct);
  if (rateLaw && !rateNow && RATE_CHANGE_RE.test(rest) && !/動き|ニュース|税収|いくら/.test(rest)) return ansUpdate(rateLaw, ctx);
  if (briefAsk(rest, !!theme || !!topicWords(q, model.programs).split(' ').filter(x => !plainNews(x))[0])) return ansBrief(q, ctx);
  // 「減税の法律は？」「税制改正は？」「防衛増税はいつから？」：そのことばがサイトに無ければ、かわりに税の動きを並べる（予算の税収や、防衛の動きではなく）
  const taxTalk = names.some(n => n.kind === 'src') || /税収|財源/.test(rest) ? undefined : /[\p{Script=Han}\p{Script=Katakana}ー]*(?:増税|減税|税制)[\p{Script=Han}]*/u.exec(q)?.[0];
  if (/法案/.test(rest) && !names.length && !theme && !topicWords(q, model.programs)) return ansUpdates(undefined, false, ctx, 'law');
  if (taxTalk || /最近|動き|ニュース|法律|法案|成立|決定/.test(rest)) {
    const lawsOnly = /成立|公布|法律/.test(rest);
    const topic = topicWords(q, model.programs);
    // 「税制改正大綱はもう決まった？」：決まると予定（calendar.json）から外れるので、その題の動き（「令和9年度税制改正の大綱について」）で答える
    // 「税制改正はいつ決まる？」「来年度の税制改正で何が変わる？」も、その中身を書いた大綱のこと（ほかの年度を言っていれば、ちがう）
    const outline = OUTLINE_RE.test(q) && !/党/.test(q) && !calendarSaid('税制改正大綱', model.calendar) ? model.visibleUpdates.find(u => u.type === 'tax' && u.title.includes('税制改正の大綱')) : undefined;
    if (outline && yearsSaid(q, ctx.today).every(y => outline.title.normalize('NFKC').includes(fyLabel(y.fy)))) return ansUpdate(outline, ctx);
    // 「予算が成立するのはいつ？」「今年の予算はいつ成立した？」：予算のことを、成立した法律の一覧で答えない。その予算の案件の答え
    const passing = budgetPassAsk(q, topic);
    const spent = passing && passedDay(q, watchAnswer(passing, ctx));
    if (spent) return spent;
    // 「消費税減税の動きは？」：税率を変える法律が一覧にあれば、それ（「消費税減税」ということばでは見つからない）
    if (rateLaw && /(?<!軽)減税|増税/.test(topic)) return ansUpdate(rateLaw, ctx);
    // 「減税は？」「増税はある？」：変わることに、そう書いてあるもの。多すぎれば、税の動きを並べる。
    // 「たばこ税の増税は？」は、その税のこと（ほかの税の名前は、漢字だけなので、話題のことばになる）
    const told = !beside && taxTalk && /^[増減]税$/.test(taxTalk) && (!topic || topic === taxTalk) ? changesWith([taxTalk], model.visibleUpdates) : [];
    if (taxTalk && told.length) {
      const all = ansUpdates(undefined, lawsOnly, ctx, 'tax');
      if (/たばこ税/.test(q)) return handOff(`たばこ税 ${taxTalk}`, all, hits, 'tax', ctx);
      const rows = changeList([taxTalk], told, true, ctx);
      return rows ? withChanges(rows, lateReply(all)) : lateReply(all);
    }
    if (beside || (taxTalk && !TAX_TOPIC_RE.test(taxTalk))) return handOff(topic || beside?.said || taxTalk!, ansUpdates(undefined, lawsOnly, ctx, 'tax'), hits, 'tax', ctx);
    // 「税に関係する最近の動きは？」：ほかの話題がなければ、種類が「税」の動き（「消費税」のような名前は、さがすボタンのほう）
    if (!names.length && !theme && TAX_ALONE_RE.test(rest) && (!topic || TAX_TOPIC_RE.test(topic))) return ansUpdates(undefined, lawsOnly, ctx, 'tax');
    // 「医療の法案は？」：その分野の、法律と法案だけ（府省の発表を並べない）。「いつ成立する？」は、成立したものだけにしない
    const bills = !!theme && /法案/.test(rest);
    const list = ansUpdates(theme, lawsOnly && (!bills || /成立した|公布された/.test(rest)), ctx, bills ? 'law' : undefined, ALL_LAWS.test(q));
    // 閣議の案件だけを並べる一覧は無いので、一般の動きを答えにせず、「閣議決定」ということばでさがす
    const cabinet = /閣議(?:決定)?/.exec(rest)?.[0];
    if (!theme && !topic && cabinet) return handOff(cabinet, list, hits, 'updates', ctx);
    // 分野のことば（社会保障・防衛・医療など）があれば、その分野の動き。ほかの話題のことば（「消費税」も）は、さがすボタンを先に
    return handOff(theme ? '' : topic, list, hits, lawsOnly ? 'laws' : 'updates', ctx);
  }
  if (pair) return ansPair(q, pair, ctx);
  // 使いみちか財源かは、「全体のどれくらい」のような言い方ではなく、名前で決める。
  // 財源の名前が出てこなければ使いみちとして答える。両方が出てくるときは、先に出てくるほう。
  // ただし「国の借金の返済」「国債の利払い」は、財源の国債ではなく、使いみちの国債費
  const debtSpend = (PAYBACK_RE.test(rest) || (srcName?.id === 'bond' && /利子|利息/.test(rest))) && model.useById.has('debt');
  if (beside?.base === null) return USE_RE.test(q) ? ansTaxUse(q, ctx) : ansOtherTax(beside.said, ctx);
  // 「中小企業の法人税は？」は、税のこと（「中小企業」は、額のほかの話題）
  const taxOf = !!useName && !!srcName && !!model.srcById.get(srcName.id)?.tax && q.slice(useName.at + useName.len, srcName.at) === 'の' ? q.slice(useName.at, useName.at + useName.len) : '';
  const src = srcName && !debtSpend && (!useName || taxOf || srcName.at < useName.at) ? model.srcById.get(srcName.id) : undefined;
  if (src) {
    // 復興特別所得税・地方消費税は、国の一般会計の所得税・消費税とは、使いみちが別
    if (USE_RE.test(q)) return beside ? ansTaxUse(q, ctx) : ansSourceUse(src, ctx);
    const a = ansRevenue(src, false, ctx, src.id === 'bond' && WHOLE_DEBT_RE.test(q) && !NEW_DEBT_RE.test(q) && (/資産|差し?引き/.test(q) ? 'net' : true));
    // 額だけでは、聞かれたことの答えにならないとき（「所得税の減税は？」「地方消費税は？」）。額の前に言う
    const said = beside?.said ?? q.slice(srcName!.at, srcName!.at + srcName!.len);
    const left = beside ? rest.replace(beside.said.replace(beside.base!, '　'.repeat(srcName!.len)), '　'.repeat(said.length)) : rest;
    const first = taxFirst(q, left, said, src, `${taxOf} ${topicWords(left.replace(/決算額?/g, '　'), model.programs)}`, !!rateLaw);
    if (first && 'words' in first) {
      // 額のほかのことが、法律や案の中身に書いてあるとき（「所得税の減税は？」）：そのことを先に、額はあとに
      const words = first.words.split(' ');
      const list = words.every(saysWhich) ? changeList(words, changesWith(words, model.visibleUpdates), false, ctx, '', true) : null;
      return list ? withChanges({ ...list, text: `${list.text}\n${a.text}` }, lateReply(a)) : handOff(first.words, a, hits, 'revenue', ctx);
    }
    const line = beside ? besideLine(beside, q) : first?.line;
    // 「所得税は上がる？」：税率を変える法律は無くても、その税の変わることがあれば、額ではなく、そのことを
    const turned = !beside && first?.turns ? changeList([src.name], taxTurnsOf(src.name, ctx), true, ctx, q) : null;
    if (turned) return withChanges({ ...turned, text: `${first!.line.split('。')[0]}。\n${turned.text}` }, lateReply(a));
    if (line) return { ...a, text: `${line}\n${a.text}` };
    // 「消費税は何%？」：いまの税率の答えに、成立した法律で変わることを添える
    if (!rateLaw || src.id !== srcName?.id || !/何[%％パ]|税率/.test(rest)) return a;
    return { ...a, text: `${a.text}\n関連する動きは${aiMark(aiTitle(rateLaw))}「${rateLaw.title}」${stageNote(rateLaw, ctx)}です。${aiMark(aiWritten(rateLaw))}${rateLaw.qa!.when}`, actions: [openUpdate(rateLaw)] };
  }
  // 「学校の先生になりたい」「介護の仕事をしたい」「子どもに学校を休ませたい。どうすればいい？」：分野のことばがあっても、その予算の額は答えにならない
  if ((useName || theme || part) && (ownWish(q) || ownCase(q))) return ansSeek(nounWords(q), q, hits, ctx);
  const rank = rankOf(rest);
  if (useName) {
    const u = model.useById.get(useName.id);
    const it = useName.item ? u?.drill?.items.find(x => x.id === useName.item) : undefined;
    if (u && it) return ofAll(q, ansItem(u, it, ctx));
    // 使いみちと同じ名前の内訳（地方交付税）のページの「AIに聞く」は、その内訳のこと（使いみちで答えると、金額もページも、見ていたものと別になる）
    const here = state.view === 'flow' && /について/.test(rest) ? u?.drill?.items.find(x => x.id === state.arg && x.name === u.name) : undefined;
    if (u && here) return ansItem(u, here, ctx);
    // 「社会保障の中でいちばん減ったのは？」
    if (u && rank && /中|内訳|うち/.test(rest)) return ansRank(rank, `${u.name}の内訳`, rankedItems(u, ctx, true), ctx, { share: x => `${u.name}の中の${sharePct(choOf(x) / choOf(u))}` });
    return ofAll(q, ansTheme(useName.id, ctx));
  }
  if (debtSpend) return ansTheme('debt', ctx);
  // 「教育の中でいちばん増えたのは？」：分野のことばでも、その分野の内訳をくらべる
  const themeUse = theme && !part && rank && /中|内訳|うち/.test(rest) ? model.useById.get(theme) : undefined;
  if (themeUse) return ansRank(rank!, `${themeUse.name}の内訳`, rankedItems(themeUse, ctx, true), ctx, { share: x => `${themeUse.name}の中の${sharePct(choOf(x) / choOf(themeUse))}` });
  // 内訳の名前の部分（「子育てにいくら使っている？」の「子育て」）は、分野全体の額ではなく、その内訳で答える。
  // 分野のことばでなければ、国のお金を聞いているときだけ（「奨学金は？」は、使える制度を聞いているかもしれない）
  if (part && (partOwn ? spend : theme || SPEND_ASK_RE.test(rest))) {
    const u = model.useById.get(part.id);
    const it = u?.drill?.items.find(x => x.id === part.item);
    if (u && it) return ofAll(q, ansItem(u, it, ctx));
  }
  // 分野のことばが長い語の一部だけのとき（「大学無償化」「子ども手当」「こども家庭庁」）は、分野全体の額では答えにならない
  if (theme && (useName || !word || themeAlone(q, word))) return ofAll(q, ansTheme(theme, ctx));
  // 「今年の予算は過去最大？」「国の予算は増え続けている？」：使いみちどうしではなく、年度どうしをくらべている
  if ((recordAsk(q) || trendAsk(q)) && isTotalQ(withoutYears(q), ctx)) return ansTotal(ctx);
  // 名前の出てこない財源の質問（「税収はどこから来ている？」「税金はいくら？」「一番多い税は？」）は、財源をすべて並べて答える。
  // 「税金が一番使われているのは？」のように使いみちを聞くときは、財源では答えない
  if (/税/.test(rest) && USE_RE.test(q) && !BIGGEST_RE.test(rest)) return ansTaxUse(q, ctx);
  // 「税務調査」「税理士」は、税の額のことではない
  // 「税金の作文を書いてる。消防車は国のお金で買ってるの？」も
  const taxQ = /税(?!務|理士)/.test(rest) && !/使|支出|(?:国|税金)(?:の?お?金)?で[\s　]?(?:買|か[っうい]|作[っるり]|つく[っるり]|建て|直[しす])/.test(rest);
  const topTax = taxQ && BIGGEST_RE.test(rest);
  if ((rank || BIGGEST_RE.test(rest)) && /省庁|府省|省(?![\p{Script=Han}\p{Script=Katakana}])|会社|企業|支出先|事業(?!費)/u.test(rest)) {
    return { text: `${UNKNOWN_LINE}府省・事業・支出先ごとの額は、「${VIEW_NAMES.projects}」で見られます。`, actions: [{ label: `「${VIEW_NAMES.projects}」を表示`, run: { kind: 'view', view: 'projects' } }] };
  }
  // 財源の名前にない税（「相続税」「酒税」「住民税」）は、額がデータにないことを先に言う
  const taxWord = taxQ && !rank ? /[\p{Script=Han}\p{Script=Katakana}ー]*(?:税|たばこ税)(?![\p{Script=Han}ー])/u.exec(q)?.[0] : undefined;
  const otherTax = taxWord && !/^(?:国|新|増|減|納|課|免|間接|直接|地方)?税$|増税|減税/.test(taxWord) ? taxWord : undefined;
  if (taxQ && /税率/.test(rest)) return ansSeek(nounWords(q), q, hits, ctx);
  if (otherTax) return ansOtherTax(otherTax, ctx, q);
  // 「車の税金はどうなる？」「マンションの税金は？」：国の税収の全体ではなく、そのものにかかる税のこと
  const taxedOn = taxQ && !rank && !topTax ? taxedThing(q) : null;
  if (taxedOn && !askingOnly(taxedOn.thing)) return ansOtherTax(taxedOn.said, ctx, q, taxChangesOf(taxedOn.thing, model.visibleUpdates));
  // 予算でも税でもないもの（「一番多い病気は？」「出生率が下がったのは？」）は、予算の項目をくらべて答えない。さがすことばは、「一番多い」を除く
  if ((rank || BIGGEST_RE.test(rest)) && otherThanMoney(rest)) return ansSeek(nounWords(q.replace(/(?:一番|いちばん)[^のはがをに]{1,3}?[いく]/, '')), q, hits, ctx);
  // 「いちばん小さい」「いちばん増えた」「いちばん減った」は、そのものさしで（いちばん大きいものを答えない）
  const srcQ = taxQ || /財源|収入|歳入/.test(rest);
  if (rank && srcQ) return ansRank(rank, taxQ ? '税' : '財源', rankedSrc(taxQ, ctx), ctx, { share: x => `財源の${model.fmt.pct(choOf(x))}` });
  if (rank) return ansRank(rank, '使いみち', rankedUses(ctx), ctx, { deeper: model.budget.use.flatMap(u => rankedItems(u, ctx)), share: x => `国の予算の${model.fmt.pct(choOf(x))}` });
  // 「税金はどう変わる？」は、税の動き（いまの税収の額では、答えにならない）
  if (taxQ && /変わ|かわ/.test(rest) && !/税収|財源/.test(rest)) return ansUpdates(undefined, false, ctx, 'tax');
  if (taxQ || /税収|財源|発行(?!っ)/.test(rest) || (/どこから(?!も)/.test(rest) && !FROM_WHERE_RE.test(q) && !otherThanMoney(rest)) || (srcQ && BIGGEST_RE.test(rest))) {
    const a = ansRevenue(undefined, topTax, ctx);
    return beside ? { ...a, text: `${besideLine(beside, q)}\n${a.text}` } : a;
  }
  // 何のことかを言わない「過去最大？」「他の国と比べて多い？」：ホームなら国の予算のこと。ほかの画面では、開いているもののこと（かもしれない）ので、使いみちの順では答えない
  if (landsOnly(q) || (yearsOnly(q) && recordAsk(q))) return state.view === 'home' ? ansTotal(ctx) : { text: `${UNKNOWN_LINE}${CAN_ANSWER}` };
  if (landsAsk(q) && isTotalQ(q, ctx)) return ansTotal(ctx);
  if (BIGGEST_RE.test(rest)) return ansBiggest(ctx);
  if (/^(?:国の?)?(?:歳入|収入)(?!印紙)/.test(rest)) return ansRevenue(undefined, false, ctx);
  if (isTotalQ(q, ctx)) return withRequest(yearsSaid(q, ctx.today), ansTotal(ctx), ctx);
  // 「ウォッチに入れた案件は？」のように、読み取れなくてもウォッチのことなら、ウォッチへ（「ウォッチ」でさがしても、何も出ない）
  if (/ウォッチ/.test(q)) return { text: UNKNOWN_LINE, actions: [{ label: 'ウォッチを開く', run: { kind: 'watch' } }] };
  if (shown && bitOf(q, shown)) return ansFollow(shown, q, ctx);
  // 「道徳の授業でいじめについて話し合う」：さがすことばは、題のほう
  const lesson = lessonWord(q);
  const words = lesson && hits(lesson) ? lesson : nounWords(q);
  // 「今日の天気は？」：手元のデータに無いことばなら、空の結果へのボタンを出さず、何なら答えられるかを言う
  return ansSeek(dayAsk(q) && !heldHits(words, ctx) ? '' : findable(words, hits), q, hits, ctx);
}

/** それだけでは、何のことかしぼれないことば（いくつものことばの中から、1つだけでさがすときは、選ばない） */
const VAGUE_RE =
  /^(?:レポート|数字|単位|ルール|決まり|使い方|先生(?:たち)?|友達|様子|夜中|職場|機械|相手|写真|名前|電話|場所|時間|作文|宿題|問題|原因|感想|意見|家内|子供|息子|娘|母|父|妻|夫|会社名|仕事|学校|前年度?比|合計|残高|所管|出典|出し方|更新|件名|原文|資料|本人|担当|勧告|不明|写し|番号|連絡|最後|笑|AI|事業|対策|方針|維持費?|育成|開発|計画|管理|調査|整備|安全|活動|運営|割合|順番|順位|推移|歴史|課題|効果|役割|見直し|改革|強化|推進|促進|普及|利用|使用|処理|処分|解体|撤去|建設|工事|修理|修繕|交換|購入|導入|設置|派遣|駆除|観測|検査|点検|補償|回収|案内|サイト|データ|状態|項目|段階|ホーム|設定|練習|画面|ページ|ボタン|(?:衆|参)議?院(?:議員)?|国会(?:議員)?|議員(?:立法)?|内閣(?:提出)?|政府|与党|野党|大臣|首相|総理|改正案?|法案|法律案?|審議|内容|費|数|量|[0-9０-９一二三四五六七八九十]+.{0,2}|(?:an?|the|and|or|of|for|to|in|on|at|by|is|are|do|does|can|my|your|not|but|with|from|about|what|how|when|where|who|why|which)|.)$/iu;

/** 質問の中の、法律の名前（「国籍法の改正案」「商法が変わる」の「国籍法」「商法」）。「申請方法」「作法」「司法」は、ちがう */
const LAW_IN_RE = /[\p{Script=Han}\p{Script=Katakana}ー]+(?<![方手技療作製司立違合適])法(?=の?(?:一部)?(?:改正|見直し)|の?法?案|[はがをも]|って|について|$)/u;

/**
 * 決まった規則で答えられず、さがすことばだけがあるとき。いくつものことばを入れて当たるものが無ければ、1つずつさがして、当たるもの（「水道管」は「水道」でも）だけでさがすボタンを出す。
 * どれにも当たらなければ、そう言う。人や暮らしのことを話している文（「家内が先月逝きまして…」）の切れ端は、手元のデータに当たるときだけ、さがすことばにする
 */
function ansSeek(words: string, q: string, hits: SiteHits, ctx: ChatContext): ChatReply {
  const ws = words.split(' ').map(w => w.replace(/^[「『]+|[」』]+$/g, '')).filter(w => /[\p{L}\p{N}]/u.test(w));
  // 「参議院議員が出した国籍法の改正案」の「国籍法」は、「出した」につながっていて、さがすことば（nounWords）から落ちる
  const law = LAW_IN_RE.exec(q)?.[0];
  // 名前が当たらなくても、名前を入れたことばを先にさがしておく（大きなファイルを読んだあとの、2度目の答えで、はじめてさがすことばを出さない：createLocalProvider）
  const withLaw = law && !words.includes(law) && !anyLaw(law) ? ansSeek([...ws, law].join(' '), q, hits, ctx) : null;
  if (withLaw && hits(law!) !== false) return withLaw;
  const told = tellsAnything(q);
  if (told && ws.every(w => VAGUE_RE.test(w) || onlyNotTopic(w))) return ansSearch('');
  if (ws.length < 2) return ansSearch(words);
  const find = (w: string): boolean | null => (told ? heldHits(w, ctx) : hits(w));
  if (find(words) !== false) return ansSearch(words);
  const one = aloneIn(ws, find);
  if (told) return ansSearch(one ?? '');
  const lead = `${UNKNOWN_LINE}${ws.map(w => `「${w}」`).join('')}の${ws.length === 2 ? '両方' : 'すべて'}が入ったものは、このサイトのデータには見つかりませんでした。`;
  return one ? { text: `${lead}下のボタンで、「${one}」だけでさがせます。`, actions: [{ label: searchLabel(one), run: { kind: 'search', query: one } }] } : { text: `${lead}${CAN_ANSWER}` };
}

/**
 * ことばを1つずつさがして、当たるもののうち、いちばん長いもの（それだけではしぼれないことばは、選ばない）。
 * そのままでは1つも当たらなければ、3字以上の漢字のことばの、終わりの1字を除いたもの（「消防車」→「消防」）。
 * どれも、先にぜんぶさがす（あとから読むファイルに、さがすことばを先に伝えるため）
 */
function aloneIn(ws: readonly string[], find: SiteHits): string | undefined {
  const own = ws.filter(w => !VAGUE_RE.test(w) && !onlyNotTopic(w));
  const cut = own.filter(w => /^\p{Script=Han}{3,}(?<!学)$/u.test(w)).map(w => [...w].slice(0, -1).join(''));
  const found = new Set([...own, ...cut].filter(w => find(w)));
  const longest = (xs: readonly string[]): string | undefined => xs.filter(w => found.has(w)).sort((a, b) => [...b].length - [...a].length)[0];
  return longest(own) ?? longest(cut);
}

/**
 * 「特許の手続きは？」「マイナンバーカードの窓口は？」：手続きや窓口のことは、ほとんど載せていない。
 * そのことばを入れると何も見つからないときは、さがすことばから外す（空の結果へのボタンを出さない）
 */
function findable(words: string, hits: SiteHits): string {
  const bare = words.replace(/[ の](?:手続き?|届け?出?|窓口|相談先?|問い?合わ?せ先?|連絡先)$/, '');
  return bare !== words && [...bare].length > 1 && hits(words) === false ? bare : words;
}

/**
 * 決まった規則では答えられない質問：そう1行で言い、質問のことばでサイトの中をさがすボタンを出す（画面は動かさない。
 * ボタンは actions に置くので、かんたん応答では、押されたときだけ動く：chat/controller.ts）。
 * さがすことばが2字に満たなければ（「の」「は？」）、さがすボタンは出さない。also があれば、2つめのボタン（制度や動きの一覧を開く）
 */
function ansSearch(words: string, also?: ReplyAction): ChatReply {
  const more = also ? [also] : [];
  if ([...words].length < 2) return more.length ? { text: UNKNOWN_LINE, actions: more } : { text: `${UNKNOWN_LINE}${CAN_ANSWER}` };
  return { text: `${UNKNOWN_LINE}下のボタンで、サイトの中を「${words}」でさがせます。`, actions: [{ label: searchLabel(words), run: { kind: 'search', query: words } }, ...more] };
}

/** さがすボタンも出せないとき（「今日は何の日？」）に、何なら答えられるかを言う */
const CAN_ANSWER = '答えられるのは、国の予算と税金、政策の動き、制度と補助金のことです。';

/** 「個人情報の扱い」「外国人の取り扱い」の「…の扱い」：何のことかを言うのは、その前のことば */
const HANDLING_RE = /の(?:取り?)?扱い(?=[はがもをの、？?]|$)/g;
/** 「自転車の決まりは変わった？」「ペットのルールは？」の「…の決まりは変わった」：何のことかを言うのは、その前のことば（「会社の決まり」の「会社」のように、それだけでは決まらないことばなら、そのまま） */
const RULES_RE = /(?<=[^ぁ-ゟ\s])の(?:決まり|きまり|ルール|規則)(?:(?:は|が|って)(?:もう|どう|いつ)?、?(?:変わ|かわ|なる|なった|なって|でき|厳し|きびし|緩|ゆる|見直|改正)[^。?!？！]*)?(?=(?:は|って)?[?？!！。\s]*$)/;
/**
 * 答えられない質問の、さがすボタンのことば。searchWords のうち、名前として読めるものだけ（「入力したこ」「何がいる」「通知は来ますか」のような、
 * 切れ端や、たずねる文は出さない）。文になっていれば、文の中の、打ったままのまとまり（「レジを買いたい」の「レジ」）。なければ ''
 */
export function nounWords(asked: string): string {
  const typed = asked.replace(HANDLING_RE, '');
  const bare = typed.replace(RULES_RE, '');
  const q = bare !== typed && lightWord(searchWords(bare)) ? typed.replace(RULES_RE, 'の決まり') : bare;
  // 「育休のことを教えて」は「育休」
  const parts = searchWords(q.replace(/(?:の|な)こと(?:を|も|について|に関して)?(?:もっと|くわしく|詳しく|ちょっと|少し|、)*(?:教え|おしえ|調べ|しらべ|知り|しり|説明|解説|聞き|見せ)[ぁ-ん]*[?？!！。\s]*$/, ''))
    .split(' ')
    .map(w => w.replace(/(?<=[^ぁ-ゟ][ぁ-ゟ]*)(?:って|(?<!こ)とは|は|が|を|も|の)$/, ''))
    .filter(w => w && !DAY_WORD.test(w));
  return parts.every(isNounLike) ? parts.join(' ') : [...new Set(wholeRuns(q).filter(w => topicRun(w) && isNounLike(w)))].join(' ');
}

/**
 * 制度に使っている国のお金を聞くことば（「の予算」「への支出」「にいくら使っている」「にどれくらいかけた」）。
 * もらえる額を聞く「はいくら出る」「いくら払われる」「いくらもらえる」、「を使って」「を使った」「何に使う」、「対象になる費用」は、ここに入れない（制度の答え）。
 * 「に使われている」は、制度の名前のすぐあとのときだけ（spentOn）
 */
const SPEND_RE = /予算|支出|(?:に|へ)(?:いくら|どれくらい|どのくらい|どれだけ)(?:の(?:お金|予算)を?)?(?:使|かけ)/;
const USED_RE = /(?:に|へ)使われ/g;
/** いまあることに使われているお金を聞いているか（「出産育児一時金に使われているお金は？」）。変わることの説明では、答えにならない */
const SPENT_RE = /使われ(?:て(?:い)?る|た)(?:お金|金額|額|税金)/;
/** 内訳の名前でもある制度の名前（「生活保護」）のすぐあとで、国のお金を聞いているか（「生活保護で支出した経費は対象？」は、制度のこと） */
const OWN_SPEND_RE = /^(?:[のにへ\s]|に対する)*(?:国の)?(?:予算|支出|使われ|(?:いくら|どれくらい|どのくらい|どれだけ).*(?:使|かけ))/;

/**
 * 名前で聞かれた制度に使っている国のお金を聞いているか。「に使われている」は、すぐ前のまとまり（かな・空白の手前まで）が、
 * その制度の名前（の一部）のときだけ（「児童手当に使われているお金は？」）。「児童手当は何に使われている？」は、制度の使いみちを聞いている（制度の答え）
 */
function spentOn(q: string, named: readonly Program[]): boolean {
  if (SPEND_RE.test(q)) return true;
  for (const m of q.matchAll(USED_RE)) {
    let b = m.index;
    while (b > 0 && !isKana(q.charCodeAt(b - 1)) && !/\s/.test(q[b - 1] ?? '')) b--;
    const head = q.slice(b, m.index);
    if (named.some(p => q.startsWith(p.name, m.index - p.name.length) || ([...head].length >= 2 && p.name.includes(head)))) return true;
  }
  return false;
}
/** 制度の名前のあとの、お金を聞くことば（さがすことばからは外す。「児童手当の予算は」→「児童手当」） */
const SPEND_TAIL = /(?:の|に|へ|への|に対する)(?:予算|支出|いくら|どれくらい|どのくらい|どれだけ|使われ).*$/;

/**
 * 話題のことばの決まり（ひとつの所。topicWords が使う）。制度・動きを聞く質問で、次のすべてに当てはまる、打ったままのまとまりだけが話題になる
 * （話題があり、そのことばでサイトの中をさがして当たるときだけ、さがすボタンを先に出す：handOff）。
 *   (P) まとまり（wholeRuns）：漢字・カタカナ・英数字の続きで、すぐ前と後ろが、何もない（文の頭・終わり）・空白・ちょうど助詞のかな・
 *       文の区切りかかっこ（、。，,？?！!・…‥→⇒「」『』（）()【】［］〈〉《》など：BOUND_MARK）のどれかのもの。ほかの字がとなりにあれば
 *       （ハイフン・「/」・「.」・「:」・「+」・「&」・「'」・「~」「〜」・「%」・「@」・「_」など）、打った語はそこで続いているので、語の一部。
 *       全角の「：」も、語の続き（文の区切りにすると、その前の見出しのことば（「質問：」「相談：」）が話題になり、ふつうの質問の一覧の答えが、
 *       そのことばでさがすボタンに変わる。そのかわり「質問：食の安全」の「安全」は、1字の「食」とつながらない：README に書いた限り）。
 *       送りがなで切れたもの（「働き方改革」の「方改革」）も、語の一部
 *   (F) 「3分の1」「補助率3分の2」の「<数>分の<数>」は、「の」も入れて1つのまとまり（数の言い方）
 *   (J) 1字のまとまり（「国」「県」「今」などのふつうの1字の語ではないもの）と、「の」1字だけでつながったまとまり（「緑の基金」「食の安全」）は、
 *       決まった言い回しの一部なので、どちらも語の一部。1字の前のかなや語は見ない（「この緑の基金」「いまの食の安全」「子供たちの食の安全」も同じ。
 *       そのため、1字の語の前にかなや語があっても、「の」でつながった話題（「この川の治水」「新しい家の省エネ」「若い人の就職」「お米の高騰」
 *       「空き家の解体」）は、話題にしない：README に書いた限り）。
 *       ただし、1字のすぐ後ろが助詞でないかな（「来日の動き」の「動」は「動き」の一部）と、すぐ前が記号の1字（「R&D」の「D」は、打った語の一部：P）は、
 *       1字のまとまりではないので、つながりを作らない（「…」「→」などの文の区切りは、記号ではない。「えっと…食の安全」の「食」は1字のまとまり）
 *   (L) 位置：制度・動きを聞く名詞（ASK_NOUN_RE）があれば、その最後のものより前に始まるまとまりだけ。あとのもの
 *       （「補助金の連絡先は？」の「連絡先」、「法律の番号は？」の「番号」）は、一覧について言っているので話題にしない（さがさず、何も読まない）。
 *       その名詞を含むまとまり（「IT導入補助金」「代理申請」）は、その前にほかの名詞がないときだけ（「補助金の代理申請は？」は、補助金の一覧のこと）。
 *       名詞がなく、聞き方の語が動詞や副詞だけ（もらえる・使える・最近・成立・決定）なら、位置では決めない
 *   2字以上で、数字だけではなく、話題にしない語（NOT_TOPIC）と、次の言い方をつなげただけでできていないもの
 *   (N) 数の言い方：数（数字か漢数字。「数」「何」も）＋数える語（歳・人・人目・件・社・割・代・倍・分・回・回目・度・円・年・月・日・時間など）
 *       ＋あれば以上・以下・未満・超・まで・程度・前後・前・後・間・目・以内・以降（「65歳以上」「3人目」「20人以下」「50万円以下」「二年前」「年2回」）。
 *       「500万」のように万・億で終わる数も。数の入った名前（「第2次補正予算」「2025年問題」「5G基地局」「B型肝炎」）は、ほかの語が残るので話題
 *   (C) 時の言い方：今・先・来・翌・当・本・前・次・昨・毎・再来・先々・同 ＋ 日・週・月・年・年度・季・期・晩・朝・夜・時・回・世紀・四半期・半期・学期・春・夏・秋・冬
 *       （「翌週」「今季」「本年」「当時」。ただし「来日」は時ではない）。曜日は「曜」があるときだけ（「月曜」「日曜日」。「土木」「金」は時ではない）
 * 話題にしない語かどうかは、ひとつの決まりで決める：その語だけでさがしても、主題にしぼれない語（時・程度・やり方・一覧や申し込む人に一般に言えること）は
 * 話題にしない。分野・場所・業種・病気・技術・名前のある集まりを言う語（東京・新型コロナ・低金利・NISA・iDeCo）は、話題。
 * この一覧は、すべてを書き切れない（README に書いた限り）。一覧にない時やようすの語が、名詞より前にあり、さがして当たれば、話題として扱う。
 * 逆に、一覧の語だけでできた話題（「優先審査」は「優先」＋「審査」。「個人情報」と「情報公開」だけは、話題と決めてある：TOPIC_ANYWAY）と、数の言い方と同じ形の名前（「千歳」「八代」「三次」は、漢数字＋数える語）は、
 * 話題として読まず、一覧で答える（これも README に書いた限り）。
 * かなの入った語（大きい・新しい・主な・おすすめ・利用できる）は、かなの所でまとまりが切れて話題にならないので、ここには書かない。
 * 1字の語（今・新・各・旧・再など）は、ほかの語とつながったときだけ外す（「今国会」「新制度」「旧制度」「再申請」。1字だけのまとまりは、もとから話題にしない）
 */
const NOT_TOPIC: readonly string[] = [
  // 時
  '今日|本日|昨日|明日|今朝|今夜|今週|先週|来週|今月|先月|来月|今年度|来年度|前年度|昨年度|本年度|年度末|今年|来年|昨年|去年|年内|年末|年始|年明|月末|月内|月初|年初|週末|年度|最近|直近|最新|現在|今後|今回|前回|次回|初回|当面|近日|先日|今期|期間|時期|当初|毎年|毎月|毎週|毎日|先々週|先々月|再来週|再来月|再来年|一昨年度|一昨年|一昨日|上半期|下半期|四半期|半期|上期|下期|前半|後半|年間|月間|週間|期末|数年|数日|数週|数カ月|数ヶ月|過去|以前|以降|以内|将来|現状|現行|通年|平日|休日|祝日|上旬|中旬|下旬|春|夏|秋|冬|内|中|来|昨|末|初',
  // 時（その2：この回の確かめで見つかった語。形（N・C）で決まらないもの）
  '例年|近年|昨今|現時点|時点|現段階|目下|先頃|最初|最後|最終日|最終|長期|中期|短期|直前|直後|戦前|戦後|当分|常時|随時|定期|早期|初期|後期|末期|午前|午後|早朝|夜間|深夜|新年|元日|元旦|正月|半年|半月|夏季|冬季|春季|秋季|土日祝|土日|連休|途中|間近',
  // ようす
  '重要|注目|人気|代表的|代表|一番|主要|大事|大切|話題|有名|定番|最大|最高|上位|全部|全体|全般|全国|一般|基本|新規|新着|ベスト|トップ|オススメ|イチオシ|高額|少額|大型|小型|特別|緊急|臨時|通常|無料|有料|簡単|気軽|手軽|実際|本当|普通|特定|個別|各種|複数|多数|類似|既存|新設|独自|優先|返済不要|不要',
  // ようす（その2：この回の確かめで見つかった語）
  '自由|同時|一人|少人数|零細|一緒|単独|共同|連名|匿名|直接|現金|一括|即日|赤字|黒字|返済|年齢|制限|最長|最短|最低|最速|最多|最少|最安|最重要|大規模|中規模|小規模|規模|巨額|多額|一部|大半|任意|必須|絶対|確実|追加|新型|従来|廃止|中止|延長|継続|準備|未定|提出|公開|掲載|公式|公的|各省|他省|各地|民間|地方|地元|近所|全員|国民|主力|目玉|看板|異例|好評|評判|大人気|不人気|高評価|低評価|沸騰|同様|同種|穴場|高倍率|低倍率|初心者|未経験|旧|再|超|約',
  // 一覧そのものを言う語
  '種類|一覧|方法|条件|金額|上限|期限|締切|対象者|対象|内容|概要|情報|状況|予定|結果|理由|意味|例|事例|詳細|説明|要件|基準|資格|手順|手続|範囲|日程|件数|必要書類|書類|申請者|申請先|窓口|リスト|ランキング|支給日|振込日|倍率|採択率|利用者|目的|総額|終了|開始|審議|検討|実施|注意点|メリット|デメリット|相談先|所得制限|年収|所得|収入|値段|価格|料金|郵送|オンライン|電子|背景|経緯|要約|要点|ポイント|影響',
  // 制度・受付・動きを聞く語
  '補助金|補助|助成金|助成|給付金|給付|交付金|交付|支援金|支援策|支援|支給|制度|手当|申請|公募|募集中|募集|応募|受付中|受付|申込|採択|審査|ニュース|法律|法案|成立|決定|公布|施行|閣議決定|閣議|国会|発表|政策|改正',
  // お金を聞く語（「補助金の予算は？」「給付金の支給額は？」）
  '予算|支出|費用|経費|財源|額|率',
  // 立場
  '中小企業|小規模事業者|事業者|企業|会社|個人事業主|フリーランス|NPO|ＮＰＯ|団体|法人|自治体|市町村|都道府県|個人|自分|世帯|家族|家庭|子供|出産|医療費',
  // つなぎ・ありふれた語
  '関係|関連|政府|日本|地域|省庁|府省|国内|今|本|前|次|新|各|全|毎|同|主|他|分'
];
const NOT_TOPIC_WORDS = NOT_TOPIC.flatMap(x => x.split('|'));
/** 話題にしない語をつなげた形でも、それでひとつの話題のことば（「個人」＋「情報」、「情報」＋「公開」） */
const TOPIC_ANYWAY = new Set(['個人情報', '情報公開']);

/** 数（半角・全角の数字か、漢数字。「数日」「何回」の「数」「何」も） */
const NUM = '(?:[0-9０-９]+[千万億兆]*|[〇一二三四五六七八九十百千万億兆数何]+)';
/** 数のあとの、数える語（長いものを先に） */
const COUNTER = '(?:歳|才|人目|人|名|件|社|割|％|%|代|倍|分|回目|回|度|円|ヶ月|ヵ月|カ月|ケ月|箇月|年度|年|月|週間|週|日間|日|時間|時|秒|四半期|半期|期|世紀|次|弾|号)';
/** 数える語のあとに付く語（「以上」「以下」「前」「目」） */
const NUM_TAIL = '(?:以上|以下|未満|超|まで|程度|前後|以内|以降|前|後|間|目|ぶり|半)*';
/**
 * 数の言い方（N・F）と時の言い方（C）の形。onlyNotTopic が、まとまりの中の位置ごとに、ひとつだけ当てる（同じ位置では、先に書いたものが先）。
 * 分数（F）を、数（「3分」）より先に見る
 */
const NOT_TOPIC_FORMS: readonly RegExp[] = [
  // (F) 分数（「3分の1」「三分の一」）
  /[0-9０-９〇一二三四五六七八九十百千]+分の[0-9０-９〇一二三四五六七八九十百千]+/uy,
  // (N) 数の言い方（「第2回」「年2回」「月3万円」「65歳以上」「二年前」）と、「500万」のように万・億で終わる数、「第2子」
  new RegExp(`(?:第|毎|[年月週日])?${NUM}${COUNTER}${NUM_TAIL}|[0-9０-９]+[千]?[万億兆]+${NUM_TAIL}|[〇一二三四五六七八九十百千]*[万億兆]${NUM_TAIL}|第${NUM}子`, 'uy'),
  // 年号（「令和8年度」「R8」）
  /(?:令和|平成|昭和)[0-9０-９元]+(?:年度|年)?|[RＲ][0-9０-９]+(?:年度|年)?/uy,
  // (C) 時の言い方（「翌週」「今季」「本年」「当時」。「来日」「再来日」は時ではない）と、曜日（「曜」があるときだけ）
  /(?!(?:再来|来)日)(?:再来|先々|今|先|来|翌|当|本|前|次|昨|毎|同)(?:四半期|半期|学期|世紀|年度|年|月|週|日|季|期|晩|朝|夜|時|回|春|夏|秋|冬)|[月火水木金土日]曜日?/uy
];

/**
 * まとまりが、話題にしない語（NOT_TOPIC）と、数・時の言い方（NOT_TOPIC_FORMS）をつなげただけでできているか
 * （「今週」「令和8年度」「最近話題」「申請方法」「65歳以上」「年収300万円以下」）。
 * はじめから、語の終わりになりうる所を1字ずつ進めて見る（長いまとまりでも、くり返し読み直さない）
 */
function onlyNotTopic(run: string): boolean {
  const r = run.toUpperCase();
  const ends = new Set([0]);
  for (let i = 0; i < r.length; i++) {
    if (!ends.has(i)) continue;
    for (const w of NOT_TOPIC_WORDS) if (r.startsWith(w, i)) ends.add(i + w.length);
    for (const re of NOT_TOPIC_FORMS) {
      re.lastIndex = i;
      const m = re.exec(r);
      if (m) ends.add(i + m[0].length);
    }
  }
  return ends.has(r.length);
}

/**
 * ふつうの1字の語（J：「国のAI戦略」の「国」は、決まった言い回しを作らない）。NOT_TOPIC の1字の語と、国・県・市・町・村・都・道・府と、
 * かなの数や「あの」「その」のあとに書く時の1字（年・月・日・週・時：「3か月の育児」「あの日の地震」）
 */
const ONE_CHAR_WORDS = new Set([...NOT_TOPIC_WORDS.filter(w => [...w].length === 1), '国', '県', '市', '町', '村', '都', '道', '府', '年', '月', '日', '週', '時']);

/**
 * まとまりの字：漢字・カタカナ・英数字（「ー」「々」「ヶ」も）。かな・記号・空白で切れる。
 * 「<数>分の<数>」（F）の「の」は、まとまりに入れる
 */
const RUN_RE = /(?:[\p{Script=Han}\p{Script=Katakana}ーｰ々〆ヶA-Za-z0-9Ａ-Ｚａ-ｚ０-９]|(?<=[0-9０-９〇一二三四五六七八九十百千]分)の(?=[0-9０-９〇一二三四五六七八九十百千]))+/gu;
/** 助詞（ひとつ。または2つ続けたもの：「の」「には」「への」「からの」「についての」） */
const PARTICLE = '(?:の|は|が|を|に|へ|と|で|や|も|から|まで|より|など|について)(?:の|は|が|を|に|へ|と|で|や|も)?';
/**
 * まとまりのすぐあとのかなが、ちょうど助詞（「はまだ」「はいま」も）か、「は」とたずねることば（「はいくら」「はいつまで」「はある」）なら、
 * そこで語が終わっている（「半導体の」「AIに関する」「半導体って」「省エネ補助金はいくら」）。
 * 助詞で始まるだけのかな（「利用できる」「支払ってもらえる」「返済のいらない」）は、語の途中なので入れない
 */
const PARTICLE_AFTER = new RegExp(`^(?:(?:${PARTICLE}|って)(?:いま|まだ)?|(?:は|って)(?:いま|まだ)?(?:いくら|いつ|どう|どこ|どの|どれ|だれ|なに|なん|ある|あり).*)$`);
/** 「給付金」などで終わる名前なら、すぐあとの「はもらえる」「はまだつかえる」も（「持続化給付金はまだもらえる？」） */
const GRANT_END = /(?:(?:補助|助成|給付|支援|交付|一時)金|手当)$/;
const CAN_GET = /^(?:は|って|も)(?:いま|まだ|もう)?(?:もらえ|つかえ|うけ|でる|でます)/;
/**
 * まとまりのすぐ前のかなが、ちょうど助詞か、この前置きの語なら、そこから語が始まる（「中小企業の半導体」「いま半導体」「電気や」）。
 * 助詞で終わるだけのかな（「ふるさと納税」の「ふるさと」、「子ども食堂」の「ども」、「子どもの貧困」の「どもの」）は、語の途中。
 * 「って」は、「使って広告」の「って」（動詞の形）と見分けられないので入れない
 */
const PARTICLE_BEFORE = new RegExp(`^(?:${PARTICLE}|いま|まだ|どんな|これから|とくに|もっと|すべて)$`);
/** 助詞・前置きの語の、いちばん長い字数より長い数（かなの続きは、ここまでしか見ない。これより長ければ、助詞ではない） */
const KANA_LOOK = 8;
/** ひらがな */
const isKana = (c: number): boolean => c >= 0x3041 && c <= 0x309f;
/**
 * まとまりの区切りになる記号（P）：文の区切り（「…」「‥」「→」「⇒」も）と、かっこ・かぎかっこ。これと、何もない所・空白・ちょうど助詞のかなだけが、語の切れ目。
 * ほかの記号（ハイフン・「/」・「.」・「:」・「+」・「&」・「'」・「~」「〜」・「%」・「@」・「_」など）は、語の続き（「12:30」「Society5.0」）。
 * 全角の「：」も語の続き（上の決まりの P。見出しのことば「質問：」を話題にしない）
 */
const BOUND_MARK = /^[、。，,､｡？?！!・･…‥→⇒「」『』｢｣（）()【】［］[\]〈〉《》〔〕｛｝{}＜＞<>“”"〝〟«»]$/u;
/** まとまりのとなりの1字（かなでないもの）が、語の切れ目か（何もない・空白・BOUND_MARK） */
const bound = (c: string | undefined): boolean => c === undefined || /\s/.test(c) || BOUND_MARK.test(c);

/** 打ったままの語のまとまりと、質問の中の位置（wholeRuns・topicWords） */
function runsAt(q: string): { run: string; at: number }[] {
  const all: { run: string; at: number; end: number; whole: boolean; joins: boolean }[] = [];
  for (const m of q.matchAll(RUN_RE)) {
    const at = m.index;
    const end = at + m[0].length;
    let b = at;
    while (b > 0 && at - b <= KANA_LOOK && isKana(q.charCodeAt(b - 1))) b--;
    let e = end;
    while (e < q.length && e - end <= KANA_LOOK && isKana(q.charCodeAt(e))) e++;
    const before = q.slice(b, at);
    const after = q.slice(end, e);
    const endsWord = after ? PARTICLE_AFTER.test(after) || (GRANT_END.test(m[0]) && CAN_GET.test(after)) : bound(q[end]);
    const whole = (before ? PARTICLE_BEFORE.test(before) : bound(q[at - 1])) && endsWord;
    // 1字のまとまりなら、J のつながりを作れるか（上の決まりの J）：後ろが語の切れ目で、前がかなか語の切れ目（記号ではない。「…」「→」は語の切れ目）
    const joins = endsWord && (before !== '' || bound(q[at - 1]));
    all.push({ run: m[0], at, end, whole, joins });
  }
  // (J) 1字のまとまり（ふつうの1字の語ではないもの）と「の」1字だけでつながったまとまりは、どちらも語の一部
  for (let i = 0; i < all.length; i++) {
    const one = all[i]!;
    if (!one.joins || [...one.run].length !== 1 || ONE_CHAR_WORDS.has(one.run)) continue;
    const prev = all[i - 1];
    const next = all[i + 1];
    const joinPrev = !!prev && prev.end === one.at - 1 && q[prev.end] === 'の';
    const joinNext = !!next && next.at === one.end + 1 && q[one.end] === 'の';
    if (joinPrev) prev.whole = false;
    if (joinNext) next.whole = false;
    if (joinPrev || joinNext) one.whole = false;
  }
  return all.filter(r => r.whole).map(r => ({ run: r.run, at: r.at }));
}

/**
 * 質問の中の、打ったままの語のまとまり（漢字・カタカナ・英数字の続き）のうち、前と後ろが語の切れ目のもの（上の決まりの P・F・J）。
 * 送りがなで切れたもの（「働き方改革」の「方改革」、「賃上げ」の「賃上」）、記号とつながったもの（「12/5」の「12」、「e-Tax」の「Tax」）、
 * 「の」1字で1字の語とつながったもの（「緑の基金」の「基金」）は、語の一部なので入れない。
 * まとまりごとに、すぐ前と後ろのかなだけを見る（文の頭から読み直さないので、長い文でも、字数に比例する時間で終わる）
 */
export function wholeRuns(q: string): string[] {
  return runsAt(q).map(r => r.run);
}

/** 話題になりうるまとまり：2字以上で、数字だけではなく（「12」「2026」）、話題にしない語と数・時の言い方だけでできていないもの */
const topicRun = (r: string): boolean => [...r].length >= 2 && !/^[0-9０-９]+$/.test(r) && (TOPIC_ANYWAY.has(r) || !onlyNotTopic(r));

/** 制度・動きを聞く名詞（L：この最後のものより前に始まるまとまりだけが、話題になりうる） */
const ASK_NOUN_RE = /補助金|助成金|助成|給付金|給付|交付金|支援金|支援|手当|制度|申請|公募|動き|ニュース|法律|法案/g;

/** 「うちの店が使える省エネの補助金は？」「会社で使える太陽光の補助金」の、だれが使うかを言うはじめのところ（話題のことばは、そのあと） */
const USABLE_RE = /^[^。、]{1,16}?(?:で|が|でも|にも|の)(?:使える|つかえる|もらえる|受けられる|申請できる|申し込める)(?=[^。、]{2,}?の(?:補助金|助成金|給付金|支援金|支援|制度))/;

/**
 * 制度・動きを聞く質問の、話題のことば（「半導体の補助金は？」→「半導体」、「高校の授業料の支援は？」→「高校 授業料」）。
 * 打ったままのまとまり（wholeRuns）を丸ごと使い、語の一部や、語の中から何かを外した残りは使わない。
 * 制度・動きを聞く名詞があれば、その最後のものより前に始まるまとまりだけ（L）。
 * 一覧にある制度の名前のまとまり（「年金生活者支援給付金」「老齢」）は、制度を言っているので話題にしない。なければ ''
 */
export function topicWords(q: string, programs: readonly Program[]): string {
  const names = new Set(programs.flatMap(p => wholeRuns(p.name)));
  const nouns = [...q.matchAll(ASK_NOUN_RE)].map(m => ({ at: m.index, end: m.index + m[0].length }));
  const last = nouns.at(-1);
  const firstEnd = nouns.length > 1 ? nouns[0]!.end : Infinity;
  // (L) 最後の名詞より前に始まるまとまり。その名詞を含むまとまり（「IT導入補助金」「代理申請」）は、その前にほかの名詞がないときだけ
  // （「補助金の代理申請は？」の「代理申請」は、補助金の一覧について言っている）
  const before = (r: { run: string; at: number }): boolean => !last || (r.at < last.at && (r.at + r.run.length <= last.at || r.at < firstEnd));
  return [...new Set(runsAt(q).filter(r => before(r) && topicRun(r.run) && !names.has(r.run)).map(r => r.run))].join(' ');
}

/** 「さがす」の画面と同じ決まりでさがす、手元の4種類（政策の動き・法案と予算の案件・制度と補助金・予算の項目）。データと日付が変わるまで作り直さない */
let held: { model: ChatContext['model']; today: string; corpora: Corpus[] } | null = null;

/** corpora のどれかで、words に当たるものがあるか（lib/search の anyMatch。定例の発表だけに当たるものは数えない。さがすの画面も、はじめは数えない） */
const anyHit = (corpora: readonly Corpus[], words: string): boolean => {
  const q = parseQuery(words);
  return hasQuery(q) && corpora.some(c => anyMatch(c, q));
};

/** 手元の4種類（画面のデータ）でさがして、当たるか */
function heldHits(words: string, ctx: ChatContext): boolean {
  if (!held || held.model !== ctx.model || held.today !== ctx.today) held = { model: ctx.model, today: ctx.today, corpora: Object.values(modelCorpora(ctx.model, ctx.today)) };
  return anyHit(held.corpora, words);
}

/** 手元の4種類でさがす。当たらず、手元のファイルにまだ届いていない・読めなかったものがあれば、null（無いとは言い切れない） */
const heldOrUnsure = (words: string, ctx: ChatContext): boolean | null =>
  heldHits(words, ctx) || (fileUnsure(ctx.model.data, 'matters') || fileUnsure(ctx.model.data, 'jgrants') ? null : false);

/** さがすの画面が要るときに読む、大きな3種類（事業・支出先・国のデータの目録。data/lazy.ts。一度読んだものは覚えている） */
type LaterCorpus = () => Promise<Corpus>;
const LATER: readonly LaterCorpus[] = [() => loadRsIndex().then(projectsCorpus), () => loadRsPayees().then(payeesCorpus), () => loadCatalog().then(datasetsCorpus)];

/**
 * 大きな3種類の読み込みを、答えるまでに待つ長さ（ミリ秒）。読み込みそのものは、止まった通信は1つごとに15秒たってから失敗とし、遅い回線では120秒まで続く
 * （data/load.ts の LARGE_LIMITS）ので、答えはそれを待たない。過ぎたら、調べきれなかったと言って、いつもの答えを並べる（handOff）。
 * 画面を動かす操作は、押したときだけ動くボタンにする（lateReply）。読み込みは続き、次の質問とさがすの画面で使う
 */
export const LATER_WAIT_MS = 8000;

/**
 * 大きな3種類の読み込みを待っているあいだに出す「いま調べていること」の1行と、出すまでの長さ（ミリ秒）。
 * 待つのは、答えそのものを決めるため（大きな3種類に当たれば、一覧ではなく、さがすの画面へ案内する答えになる）。
 * 待つあいだ「考えています…」のままにせず、何を待っているかを言う（読み上げにも伝わる）。
 * 一度読んだあとは、さがすのはすぐ済むので、この長さより早く済めば出さない
 */
export const LATER_NOTE = '事業・支出先・国のデータを調べています';
export const LATER_NOTE_MS = 400;

/** 大きな3種類を順に読んで、words に当たるものがあるか（当たったところでやめる。当たらず、読めなかったものがあれば null） */
async function laterHits(words: string, later: readonly LaterCorpus[]): Promise<boolean | null> {
  let unread = false;
  for (const load of later) {
    const c = await load().catch(() => null);
    if (!c) unread = true;
    else if (anyHit([c], words)) return true;
  }
  return unread ? null : false;
}

/**
 * 待つ長さ（LATER_WAIT_MS）を過ぎてから出す答え：文は前の回と同じ。画面を動かす操作（action）は、ボタン（actions のはじめ）だけにする。
 * 8秒おくれて届いた答えが、ひとりでに画面を動かさないように（読む人は、待つあいだに別の画面へ行ったり、読み進めたりしている）
 */
function lateReply(r: ChatReply): ChatReply {
  const { action, ...rest } = r;
  return action ? { ...rest, actions: [action, ...(r.actions ?? [])] } : r;
}

/** 止めたこと（remote.ts と同じ AbortError。controller が「止めました」と書く） */
const stoppedError = (): Error => new DOMException('止めました', 'AbortError');

/**
 * p を、長くても ms ミリ秒だけ待つ。過ぎたら null（p が失敗したときも null。ここで待つものは失敗しない）。signal で止められたら、待つのをやめて AbortError で終える
 * （p そのものは止めない。大きなファイルの読み込みは、さがすの画面と分け合っている）
 */
function waitWithin<T>(p: Promise<T>, ms: number, signal: AbortSignal | undefined): Promise<T | null> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(stoppedError());
    const finish = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
    };
    const stop = (): void => {
      finish();
      reject(stoppedError());
    };
    const timer = setTimeout(() => {
      finish();
      resolve(null);
    }, ms);
    signal?.addEventListener('abort', stop, { once: true });
    p.then(
      v => {
        finish();
        resolve(v);
      },
      () => {
        finish();
        resolve(null);
      }
    );
  });
}

/** 話題が見つからないときに、かわりに並べる一覧の言い方 */
const INSTEAD = { updates: '最近の動きを並べます。', laws: '最近、成立・公布された法律を並べます。', tax: '税の動きを並べます。', revenue: '国の予算に入る額を答えます。' };
/** 載せている情報が古いとき（「載せている情報は、12月17日（木）までのものです」のあとに続ける） */
const INSTEAD_OLD = { ...INSTEAD, updates: 'その時点で新しい動きを並べます。', laws: 'その時点までに成立・公布された法律を並べます。' };

/**
 * 話題のことば（words）でさがすボタンを先に出すか、いつもの答え（list）を返すか。さがすボタンを先に出すのは、
 * ことばがあり（topicWords で決めた、打ったままのまとまり）、サイトの中をさがして当たるものがあるときだけ（空の結果へは連れて行かない）。
 * 当たるものが無ければ、そのことを先に言ってから、いつもの答えを並べる（聞かれたことの答えに見せない。画面も動かさず、ボタンだけにする）。
 * 確かめたのは、ことばが載っているかだけなので、そのとおりに言う（「IT導入補助金」は、いまは「デジタル化・AI導入補助金」の名前で載っている）。
 * 調べきれなかったとき（hits が null）は、そう言って、さがすボタンも出す。
 * 人が書いた予定（calendar.json）にあることば（「税制改正大綱」）は、さがす画面には出ないが、サイトに載せているので、見つからなかったとは言わず、その予定を言う
 */
function handOff(words: string, list: ChatReply, hits: SiteHits, instead: 'programs' | keyof typeof INSTEAD, ctx: ChatContext): ChatReply {
  const found = words ? hits(words) : false;
  if (!words) return list;
  if (found) return ansSearch(words, list.action);
  const ws = topicParts(words);
  const about = ws.length === 1 ? `「${words}」ということばは、` : `${ws.map(w => `「${w}」`).join('')}の${ws.length === 2 ? '両方' : 'すべて'}が入ったものは、`;
  const plan = calendarSaid(words, ctx.model.calendar);
  // 制度の説明（条件や、そろえる書類）は、さがす画面には出ないが、サイトに載せている（「通知カード」は、教育訓練給付金の書類の説明にある）
  const told = plan || found === null || instead !== 'programs' ? undefined : ctx.model.programs.find(p => saidIn(words, saysOf(p, ctx))?.words.length === ws.length);
  const lead = plan ? calendarLine(plan.c, ctx.today) : `${about}${found === null ? 'いま調べきれませんでした' : told ? `このサイトでは、「${told.name}」の説明に出てきます` : 'このサイトのデータには見つかりませんでした'}。`;
  const late = lateReply(list);
  const one = found === false && ws.length > 1 && !plan && !told && instead === 'programs' ? aloneIn(ws, hits) : undefined;
  const seek = found === null ? words : one;
  const search: ReplyAction[] = seek ? [{ label: searchLabel(seek), run: { kind: 'search', query: seek } }] : [];
  const actions = [...search, ...(late.actions ?? []), ...(told ? [openProgram(told)] : [])];
  // 載せている情報が古いと言う1行は、いちばん前のまま
  const [old, listed] = cutOld(list.text, ctx);
  // 予定にあることばなら、関係のない制度の一覧は並べない（「第3号被保険者制度は廃止される？」）
  if (plan && instead === 'programs') return { text: oldLead(ctx) + lead, actions: [...search, { label: '政策の動きを表示', run: { kind: 'updates', type: 'all', theme: 'all' } }] };
  // 並べる動きが無いとき（「…ありません。」の1行だけ）は、見つからなかったことだけを言う
  if (!list.action) return { text: old + lead, ...(actions.length ? { actions } : {}) };
  const lines = listed.split('\n');
  // 制度は、聞かれたことに関係のない制度を並べず、数だけを言う（一覧は、ボタンで開く）
  if (instead === 'programs') {
    const count = [...(one ? [`「${one}」だけなら、国の事業や政策の動きに、当たるものがあります。下のボタンでさがせます。`] : []), lines[0]!.replace('（締切の近い順）', ''), ...lines.filter(l => l.includes('補助金（Jグランツ）'))];
    return { text: old + [lead, ...count].join('\n'), actions };
  }
  // 動きの一覧の見出しの行（「最近の動きです。」）は、はじめの文が言うので重ねない
  const body = instead === 'revenue' ? lines : lines.slice(Math.max(1, lines.findIndex(l => l.startsWith('・'))));
  return { ...late, text: [`${old}${lead}${plan ? '' : 'かわりに、'}${(old ? INSTEAD_OLD : INSTEAD)[instead]}`, ...body].join('\n'), ...(actions.length ? { actions } : {}) };
}

/** 問いの終わりの、たずねることば（「にいくら払った？」「はいまどの段階？」「について教えて」）。前に助詞があるものだけ */
const ASK_TAIL = /(?:に|へ|は|が|を|で|って|とは|では|には|について|の)(?:いま|今)?(?:いくら|いくつ|どれ|どの|どう|どこ|だれ|誰|何|なに|なん|いつ|教えて|おしえて|知りたい|説明|わかりやすく|見せて|みせて).*$/;

/**
 * 横断検索に渡す、質問のことば（打ったことばのまま。問いの終わりのたずねることばと記号を外す）。
 * 「三菱重工業にいくら払った？」→「三菱重工業」、「令和9年度予算はいまどの段階？」→「令和9年度予算」、「電通への支出は？」→「電通」。
 * かなでないことばのあいだの「の」は、空白にする（「半導体の事業は？」→「半導体 事業」。空白で区切ったことばは、どれも含むものが当たる）
 */
export function searchWords(q: string): string {
  const s = q
    .replace(/[?？!！。]+/g, ' ')
    .trim()
    .replace(ASK_TAIL, '')
    .replace(/(?<=[^ぁ-ゟ\s])(?:いくら|いつ|教えて|おしえて)[ぁ-ゟ]*$/, '')
    .replace(/(?<=[^ぁ-ゟ])(?:は|って|とは|について)$/, '');
  // 支出先の名前のあとの「への支出」「の支出額」「への支払いは」（「電通への支出は？」→「電通」）。
  // 外すと2字に満たないとき（「国の支出は？」の「国」）は外さない（「国 支出」でさがす）
  const cut = s.replace(/(?<=[^ぁ-ゟ\s])(?:への|に対する|の)(?:支出|支払い?)額?(?:は|って|とは)?$/, '');
  const t = ([...cut.trim()].length >= 2 ? cut : s)
    .replace(/(?<=[^ぁ-ゟ\s])の(?=[^ぁ-ゟ\s])/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return [...t].slice(0, ACTION_LABEL_RULE.searchQueryMax).join('').trim();
}

/** 分野を聞かれたとき。id は分野（使いみち）の id */
function ansTheme(id: string, ctx: ChatContext): ChatReply {
  const { model } = ctx;
  const { fmt, fy } = model;
  const u = model.useById.get(id);
  if (!u) return { text: NOT_IN_DATA };
  const items = u.drill ? [...u.drill.items].sort((a, b) => choOf(b) - choOf(a)) : [];
  // その項目そのものの変わること（「地方交付税」）があれば、それを。無ければ、その分野の動きから1件
  const rel = model.visibleUpdates.find(x => isPassedLaw(x) && x.changes?.some(c => [c.name, ...(c.aka ?? [])].includes(u.name))) ?? pickByTheme(model.updates, u.theme, 1, ctx.today)[0];
  // 金額・割合・1人あたりは、公表の正確な金額から（お金の流れの画面と同じ書き方。億円は公表の金額を億円に四捨五入したもの）。
  // 1人あたりは、総人口（人口推計）で割った値なので「人口1人あたり」と言う（国民だけで割ったものではない）
  let text = `${inYear(ctx)}${u.long || u.name}は${amountText(u)}で、国の予算の${fmt.pct(choOf(u))}にあたります。人口1人あたりにすると${fmt.pc(choOf(u))}です。`;
  const change = changeOf(model.budget, { id: u.id, kind: 'use' });
  text += changeLine(change);
  const [i0, i1] = items;
  if (i0 && i1) text += `\n内訳で大きいのは${i0.name}（${amountText(i0)}）と${i1.name}（${amountText(i1)}）です。`;
  // 推移は、各年度の当初予算（fy.years の最後の年に、そろえて並んでいる）。値は 0.1兆円に丸めてあるので、
  // 最初と最後の年度の値を並べるだけにして、差は出さない（丸めた値どうしの差は、公表の増減とずれることがある）
  const trend = u.trend ?? [];
  const years = fy.years.slice(-trend.length);
  const a = trend[0];
  const b = trend[trend.length - 1];
  const y0 = years[0];
  const y1 = years[years.length - 1];
  if (trend.length > 1 && years.length === trend.length && a != null && b != null && y0 != null && y1 != null) {
    text += `\n当初予算の推移では、${fyLabel(y0)}が${amountText({ v: a })}、${fyLabel(y1)}が${amountText({ v: b })}です。`;
  }
  if (rel) text += `\n関連する${byAge(ctx, '最近の', '')}動きは${aiMark(aiTitle(rel))}「${rel.title}」${stageNote(rel, ctx)}です。`;
  return {
    text,
    action: { label: `お金の流れ › ${u.name} を表示`, run: { kind: 'flow', id, drill: true } },
    // 図の金額も正確な金額（Dock.tsx の図は fmtCho で書く）
    figure: items.length ? { title: `${u.name}の内訳`, items: items.map(i => ({ name: i.name, v: choOf(i), theme: u.theme })) } : undefined,
    source: items.length ? fy.srcDrill : `出典：${fy.srcChip}`,
    sources: budgetLinks(ctx, [u.src, ...items.map(i => i.src), change ? u.exact?.src : undefined, trend.length > 1 ? 'mof-stat19' : undefined, 'stat-pop'])
  };
}

function ansBiggest(ctx: ChatContext): ChatReply {
  const { model } = ctx;
  const { fmt } = model;
  const items = [...model.budget.use].sort((a, b) => choOf(b) - choOf(a));
  const [a, b, c] = items;
  if (!a) return { text: NOT_IN_DATA };
  let text = `${inYear(ctx)}使いみちでいちばん大きいのは${a.name}の${amountText(a)}で、全体の${fmt.pct(choOf(a))}です。`;
  if (b && c) {
    text += `次が${b.name}（${amountText(b)}）、${c.name}（${amountText(c)}）で、この3つで全体の${fmt.pct(choOf(a) + choOf(b) + choOf(c))}を占めます。`;
  }
  return {
    text,
    action: { label: `お金の流れ › ${a.name} を表示`, run: { kind: 'flow', id: a.id, drill: false } },
    figure: { title: '使いみち（大きい順）', items: items.map(i => ({ name: i.name, v: choOf(i), theme: i.theme })) },
    source: `出典：${model.fy.srcChip}`,
    sources: budgetLinks(ctx, items.map(i => i.src))
  };
}

/** 国の予算の全体の額だけを聞いているか（「国の予算はいくら？」「令和8年度の予算は？」）。ほかのことばが1つでも残れば、ちがう */
function isTotalQ(q: string, ctx: ChatContext): boolean {
  const { fy } = ctx.model;
  const rest = withoutLands(q.normalize('NFKC')).replace(fy.label, '').replace(fy.west, '');
  return /予算|歳出|一般会計/.test(rest) && !/[^\s?!。、]/.test(rest.replace(/(?:国民)?の?(?:1人|一人|ひとり)(?:あたり|当たり|当り|につき)|\d+年前|(?:令和|平成)?(?:\d+|元)年度?|再?来年度?|去年度?|一?昨年度?|前年度?|本年度|補正|概算要求|一般会計|当初|予算|歳出|国家|国|日本|政府|今年度?|総額|合計|全体|全部|ぜんぶ|まとめ|今日|きょう|規模|金額|額|いくら|どれくらい|どのくらい|だいたい|何兆円?|教えて|おしえて|知りたい|見せて|見たい|(?:と比べ|とくらべ)(?:て|ると|たら)?|より|から|(?:増え|ふえ)(?:た|て(?:い)?る|ています|ました)|(?:減っ|へっ)(?:た|て(?:い)?る|ています)|何に|使われて|使って|だった|でした|だと|ですか|です|いる|って|[のはがをでにか]/g, ''));
}

/** 国の予算の全体の答え（ansTotal）の、はじめのことば */
const TOTAL_HEAD = '国の予算（';
/** 国の予算の全体の額と、前年度からの増減、大きい使いみち3つ */
function ansTotal(ctx: ChatContext): ChatReply {
  const { model } = ctx;
  const { fy } = model;
  const items = [...model.budget.use].sort((a, b) => choOf(b) - choOf(a));
  const change = changeOf(model.budget, { id: POOL_ID, kind: 'pool' });
  return {
    text: `${TOTAL_HEAD}${fy.label}の${fy.kind}）は${amountText({ v: fy.total, exact: fy.exact })}です。${changeLine(change)}\n使いみちで大きいのは、${items.slice(0, 3).map(u => `${u.name}（${amountText(u)}）`).join('、')}です。`,
    action: { label: 'お金の流れを表示', run: { kind: 'view', view: 'flow' } },
    figure: { title: '使いみち（大きい順）', items: items.map(i => ({ name: i.name, v: choOf(i), theme: i.theme })) },
    source: `出典：${fy.srcChip}`,
    sources: budgetLinks(ctx, ['mof-gaisan', change ? fy.exact?.src : undefined])
  };
}

/**
 * 財源の名前にない税を聞かれたとき：「その他の税」の説明にある税なら、その財源で。なければ、額が無いことを言って、財源のページのボタンだけ（画面は動かさない）。
 * その税を変える案や法律があれば（「自動車税は下がる？」に、古い車の上乗せをなくす案）、それも。変わることを聞いていれば、それだけを。
 * もののことで聞かれたとき（「車の税金」）は、tax がその言い方で、of が、そのものの税の変わること（無ければ空）
 */
function ansOtherTax(tax: string, ctx: ChatContext, q = '', of?: readonly ChangeRef[]): ChatReply {
  const src = of ? undefined : ctx.model.budget.src.find(s => s.tax && s.desc.includes(tax));
  const turns = /変わ|かわっ|上が|下が|高くな|安くな|値上|なくな|廃止|どうな[るっ]/.test(q);
  const pays = !turns && /いつ.{0,8}(?:払|はら|納|おさめ)|納期/.test(q);
  // 「酒税が変わったのは10月だったかな」「住民税はいつ払うの」：聞かれたことも、載せていないと言う
  const asked = turns ? `「${tax}」の税率や、それが変わる時期は、載せていません。` : pays ? `「${tax}」を払う時期は、載せていません。` : '';
  const none = `「${tax}」だけの額は、お金の流れのデータにはありません。`;
  if (!src) {
    const a: ChatReply = { text: `${asked}${none}`, actions: [{ label: 'お金の流れを表示', run: { kind: 'view', view: 'flow' } }, { label: searchLabel(tax), run: { kind: 'search', query: tax } }] };
    const { words, refs, main } = of ? { words: [tax], refs: of, main: of.length > 0 } : changesFor(q, [tax], ctx.model.visibleUpdates, !pays);
    const list = main ? changeList(words, refs, main, ctx, q) : null;
    return list ? withChanges({ ...list, text: turns ? list.text : `${none}\n${list.text}` }, a) : a;
  }
  const a = ansRevenue(src, false, ctx);
  return { ...a, text: `${asked}${none}「${src.name}」に入っています。\n${a.text}` };
}

/** くらべる項目（使いみちの分野・分野の内訳・財源） */
interface Ranked {
  id: string;
  /** 文の中の名前（「防衛の中の航空自衛隊」） */
  name: string;
  /** お金の流れのページの名前（「防衛 › 航空自衛隊」） */
  page: string;
  x: FlowUse | DrillItem | FlowSource;
  change: Change | null;
}

/**
 * 「一番小さい支出は？」「いちばん減った予算は？」など、聞かれたものさしで答える（rankOf）。増減は、前年度の当初予算との正確な金額の差だけを使う。
 * list の中に減ったもの（増えたもの）が無ければ、そう言って、deeper（使いみちなら、すべての分野の内訳）の中でいちばんのものを答える。
 * share は、いちばん小さいものの割合の言い方（「国の予算の1.8%」「社会保障の中の0.1%」）。
 * くらべる金額がそろっていなければ、答えられないと言う（いちばん大きいものを、かわりに答えない）
 */
function ansRank(rank: Rank, noun: string, list: readonly Ranked[], ctx: ChatContext, { deeper = [], share }: { deeper?: readonly Ranked[]; share: (x: Ranked['x']) => string }): ChatReply {
  const { fy } = ctx.model;
  const flow: ReplyAction = { label: 'お金の流れを表示', run: { kind: 'view', view: 'flow' } };
  const known = list.every(r => r.change);
  if (rank === 'hard' || !list.length || (rank !== 'small' && !known)) {
    return { text: `${UNKNOWN_LINE}前年度からの増減は、「お金の流れ」の項目ごとのページで見られます。`, actions: [flow] };
  }
  const page = (r: Ranked): ReplyAction => ({ label: `お金の流れ › ${r.page} を表示`, run: { kind: 'flow', id: r.id, drill: false } });
  const links = (rs: readonly Ranked[]): SourceLink[] | undefined => budgetLinks(ctx, rs.map(r => r.x.exact?.src));
  if (rank === 'small') {
    const items = [...list].sort((a, b) => choOf(a.x) - choOf(b.x));
    const a = items[0]!;
    const next = items.slice(1, 3).map(r => `${r.name}（${amountText(r.x)}）`).join('、');
    const least = [...deeper].sort((x, y) => choOf(x.x) - choOf(y.x))[0];
    // 「その他の税」のように、いくつかをまとめた財源は、何をまとめたものかも言う
    const desc = 'tax' in a.x && a.x.desc ? a.x.desc : '';
    return {
      text: `${inYear(ctx)}${noun}でいちばん小さいのは${a.name}の${amountText(a.x)}で、${share(a.x)}です。${desc}${next ? `次が${next}です。` : ''}${least ? `\n分野の内訳まで見ると、いちばん小さいのは${least.name}（${amountText(least.x)}）です。` : ''}`,
      action: page(a),
      figure: { title: `${noun}（小さい順）`, items: items.map(r => ({ name: r.page, v: choOf(r.x) })) },
      source: `出典：${fy.srcChip}`,
      sources: links([...items, ...(least ? [least] : [])])
    };
  }
  const seen: Ranked[] = [];
  /** 増えた（sign 1）・減った（sign -1）ものの、いちばんから3つまでの文 */
  const say = (sign: 1 | -1): { text: string; at: Ranked | null } => {
    const word = sign > 0 ? '増え' : '減っ';
    const pick = (rs: readonly Ranked[]): Ranked[] => rs.filter(r => (r.change?.sen ?? 0) * sign > 0).sort((a, b) => (b.change!.sen - a.change!.sen) * sign).slice(0, 3);
    const top = (rs: readonly Ranked[], head: string): string => {
      seen.push(...rs);
      const next = rs.slice(1).map(r => `${r.name}の${changeText(r.change!).amount.slice(1)}`).join('、');
      return `${head}いちばん${word}たのは${rs[0]!.name}で、${changeWords(rs[0]!.change!)}${next ? `次に${word}たのは、${next}です。` : ''}`;
    };
    const here = pick(list);
    if (here[0]) return { text: top(here, `${noun}で`), at: here[0] };
    const none = list.every(r => r.change!.sen * sign < 0) ? `${noun}の${pieces(list.length)}は、どれも前年度の当初予算より${sign > 0 ? '減って' : '増えて'}います。` : `${noun}に、前年度の当初予算より${word}たものはありません。`;
    const under = deeper.every(r => r.change) ? pick(deeper) : [];
    if (under[0]) return { text: `${none}分野の内訳まで見ると、${top(under, '')}`, at: under[0] };
    const least = [...list].sort((a, b) => (b.change!.sen - a.change!.sen) * sign)[0]!;
    seen.push(least);
    return { text: `${none}${sign > 0 ? '減った' : '増えた'}額がいちばん小さいのは${least.name}で、${changeWords(least.change!)}`, at: null };
  };
  const said = rank === 'both' ? [say(1), say(-1)] : [say(rank === 'up' ? 1 : -1)];
  const at = said.length === 1 ? said[0]!.at : null;
  return { text: inYear(ctx) + said.map(s => s.text).join('\n'), action: at ? page(at) : flow, source: `出典：${fy.srcChip}`, sources: links(seen) };
}

/** 使いみちの分野・その内訳・財源を、くらべる形にする */
const rankedUses = (ctx: ChatContext): Ranked[] =>
  ctx.model.budget.use.map(u => ({ id: u.id, name: u.name, page: u.name, x: u, change: changeOf(ctx.model.budget, { id: u.id, kind: 'use' }) }));
const rankedItems = (u: FlowUse, ctx: ChatContext, within = false): Ranked[] =>
  (u.drill?.items ?? []).map(i => ({ id: i.id, name: within ? i.name : `${u.name}の中の${i.name}`, page: `${u.name} › ${i.name}`, x: i, change: changeOf(ctx.model.budget, { id: i.id, kind: 'item' }) }));
const rankedSrc = (taxOnly: boolean, ctx: ChatContext): Ranked[] =>
  ctx.model.budget.src.filter(s => !taxOnly || s.tax).map(s => ({ id: s.id, name: s.name, page: s.name, x: s, change: changeOf(ctx.model.budget, { id: s.id, kind: 'src' }) }));

/** 国のお金を聞くことば（内訳の名前の部分だけが出てくるとき） */
const SPEND_ASK_RE = /予算|支出|歳出|使|かけて|費(?!用)/;

/** 2つの名前のあいだが、ならべる・くらべることばだけか（「費と」「は？」「費より」「の予算と」「はいくら？」） */
const PAIR_JOIN = /^(?:関係費|費|の?予算|の?支出|への支出)?(?:と|や|、|，|・|と、|より|よりも|(?:は|って)?(?:いくら)?[?？、]+\s*|[?？、\s]+|か、?|それとも|あと|それから|それと|そして)(?:それとも|あと|それから|それと|じゃあ|では)?、?$/;
const COMPARE_RE = /どちら|どっち|どれが|多い|大き|少な|小さ|くらべ|比べ|差|より|何倍/;
/** 額ではなく、ことばの意味や関係を聞いているとき（「国債と国債費のちがいは？」）は、はじめの名前の説明で答える */
const MEANING_RE = /ちがい|違い|関係|とは|なぜ|どうして/;

/** ならべて・くらべて聞かれた予算の名前（重なりなし、出てくる順）。1つだけ・名前どうしが「の中の」「に使われる」などでつながるときは null */
function pairOf(q: string, names: readonly BudgetName[], ctx: ChatContext): Ranked[] | null {
  if (MEANING_RE.test(q)) return null;
  const { budget } = ctx.model;
  const overlaps = (a: BudgetName, b: BudgetName): boolean => a.at < b.at + b.len && b.at < a.at + a.len;
  const all = [...names, ...budgetPartsIn(q, budget).filter(p => !names.some(n => overlaps(p, n)))].sort((a, b) => a.at - b.at);
  // 「防衛費は教育費より多い？」「防衛費は教育費の何倍？」
  const join = /より|何倍|くらべ|比べ/.test(q) ? (s: string): boolean => PAIR_JOIN.test(s) || /^(?:関係費|費|の?予算)?は、?$/.test(s) : (s: string): boolean => PAIR_JOIN.test(s);
  const out: Ranked[] = [];
  let end = 0;
  for (const n of all) {
    if (out.length && !join(q.slice(end, n.at))) return null;
    end = n.at + n.len;
    const list = n.kind === 'src' ? rankedSrc(false, ctx) : n.kind === 'use' ? rankedUses(ctx) : rankedItems(ctx.model.useById.get(n.id)!, ctx);
    const r = list.find(x => x.id === (n.item ?? n.id));
    if (r && !out.some(x => x.id === r.id)) out.push(r);
  }
  return out.length > 1 ? out : null;
}

/** くらべる2つの、多いほうと差（「社会保障のほうが、防衛より2兆9,437億円多いです。」）。差は、2つとも正確な金額があるときだけ */
function pairDiff(a: Ranked, b: Ranked, q: string): string {
  const [x, y] = [a.x.exact, b.x.exact];
  const sen = x && y ? Math.round(x.oku * 1e5) - Math.round(y.oku * 1e5) : null;
  const d = sen ?? choOf(a.x) - choOf(b.x);
  if (d === 0) return `${a.name}と${b.name}は、同じ額です。`;
  const [more, less] = d > 0 ? [a, b] : [b, a];
  if (/何倍/.test(q) && choOf(less.x) > 0) return `${more.name}は、${less.name}の約${(choOf(more.x) / choOf(less.x)).toFixed(1)}倍です。`;
  return `${more.name}のほうが、${less.name}より${sen === null ? '' : changeText({ sen: Math.abs(sen), rate: null }).amount.slice(1)}多いです。`;
}

/** くらべる2つの、増えた（減った）額の大きいほう。片方だけ増えたときは、行を見れば分かるので言わない */
function pairGrew(a: Ranked, b: Ranked): string[] {
  const [x, y] = [a.change!.sen, b.change!.sen];
  if (x * y <= 0 || x === y) return [];
  return [`${x > 0 ? '増えた' : '減った'}額は、${(Math.abs(x) > Math.abs(y) ? a : b).name}のほうが大きいです。`];
}

/** 2つの名前を聞かれたとき：額を1行ずつ、くらべていれば差も。画面は動かさず、ボタンを2つ。3つめからは、1つずつ聞けると言う */
function ansPair(q: string, all: readonly Ranked[], ctx: ChatContext): ChatReply {
  const { model } = ctx;
  const two = all.slice(0, 2);
  const [a, b] = [two[0]!, two[1]!];
  // 「どちらが増えた？」：前年度の当初予算からの増減も
  const grew = /増え|ふえ|増加|伸び|減っ|減少|へっ/.test(q) && !!a.change && !!b.change;
  const share = (r: Ranked): string => `${model.srcById.has(r.id) ? '財源' : '国の予算'}の${model.fmt.pct(choOf(r.x))}`;
  const line = (r: Ranked): string => `・${r.name}：${amountText(r.x)}${grew ? `。前年度の当初予算から${changeSentence(r.change!)}` : `（${share(r)}）`}`;
  const rest = all.slice(2);
  const text = [
    `${model.fy.label}の当初予算の額です。`,
    ...two.map(line),
    ...(rest.length ? [] : grew ? pairGrew(a, b) : COMPARE_RE.test(q) ? [pairDiff(a, b, q)] : []),
    ...(rest.length ? [`${rest.map(r => `「${r.name}」`).join('')}の額は、1つずつ聞くと答えます。`] : [])
  ].join('\n');
  return {
    text,
    actions: two.map(r => ({ label: `お金の流れ › ${r.page} を表示`, run: { kind: 'flow', id: r.id, drill: false } })),
    source: `出典：${model.fy.srcChip}`,
    sources: budgetLinks(ctx, two.map(r => r.x.exact?.src))
  };
}

/**
 * 分野の内訳のひとつを聞かれたとき（説明の欄の「AIに聞く」の「〜について教えて」など）：金額、分野の中の割合、前年度からの増減、説明。
 * 流れ図では、その内訳をえらぶ（アドレスは #flow/内訳）
 */
function ansItem(u: FlowUse, it: DrillItem, ctx: ChatContext): ChatReply {
  const { model } = ctx;
  const items = [...(u.drill?.items ?? [])].sort((a, b) => choOf(b) - choOf(a));
  const change = changeOf(model.budget, { id: it.id, kind: 'item' });
  const uv = choOf(u);
  return {
    text: `${inYear(ctx)}${it.name}は${amountText(it)}で、${u.long || u.name}の中の${sharePct(uv > 0 ? choOf(it) / uv : 0)}にあたります。${changeLine(change)}${it.desc ? '\n' + it.desc : ''}`,
    action: { label: `お金の流れ › ${u.name} › ${it.name} を表示`, run: { kind: 'flow', id: it.id, drill: false } },
    figure: { title: `${u.name}の内訳`, items: items.map(i => ({ name: i.name, v: choOf(i), theme: u.theme })) },
    source: model.fy.srcDrill,
    sources: budgetLinks(ctx, [it.src, change ? it.exact?.src : undefined])
  };
}

/**
 * 財源の答え。one があればその財源を、なければ財源をすべて大きい順に並べる。
 * topTax（「一番多い税は？」）のときは、税でいちばん大きいものを先に言い、そのページを開く。
 * wholeDebt（「国の借金の総額は？」。資産のことも聞いていれば 'net'）のときは、このデータの国債がこの年度に新しく借りる分だけで、残高ではないことを、先に言う
 */
function ansRevenue(one: FlowSource | undefined, topTax: boolean, ctx: ChatContext, wholeDebt: boolean | 'net' = false): ChatReply {
  const { model } = ctx;
  const { fmt, fy } = model;
  const src = model.budget.src;
  if (one) {
    const change = changeOf(model.budget, { id: one.id, kind: 'src' });
    return {
      text: `${wholeDebt ? `国の借金の総額（国債の残高）${wholeDebt === 'net' ? 'も、国の資産の額も' : 'は'}、このサイトのデータにはありません。下の額は、${fy.label}の予算で新しく借りる分です。\n` : inYear(ctx)}${one.name}は${amountText(one)}で、国の予算の財源の${fmt.pct(choOf(one))}です。${changeLine(change)}${vatDescOn(one.desc, ctx.today)}${one.rule?.text ?? ''}`,
      action: { label: `お金の流れ › ${one.name} を表示`, run: { kind: 'flow', id: one.id, drill: false } },
      source: `出典：${fy.srcChip}`,
      // 税目ごとの金額は「予算のポイント」、国債とその他収入は「歳入歳出概算」。前年度との比較は、正確な金額の資料
      sources: budgetLinks(ctx, [one.tax ? 'mof-point' : 'mof-gaisan', change ? one.exact?.src : undefined, one.rule?.src])
    };
  }
  const items = [...src].sort((a, b) => choOf(b) - choOf(a));
  if (!items.length) return { text: NOT_IN_DATA };
  // 税収は、総額から税でない財源（国債・その他収入）を引いて求める（どれも正確な金額。正確な金額がなければ、0.01兆円単位の値。
  // 税目ごとの丸めた値を足すと、四捨五入の重なりで公表の税収（83.7兆円）とずれることがあるため）
  const total = totalOf(fy);
  const tax = total - src.filter(s => !s.tax).reduce((a, s) => a + choOf(s), 0);
  // 税収の前年度からの増減：税目の正確な金額（千円の整数）を足して引く。正確な金額のない税目があれば言わない
  const taxes = src.filter(s => s.tax).map(s => changeOf(model.budget, { id: s.id, kind: 'src' }));
  const taxChange = taxes.length && taxes.every(c => c) ? sumChange(taxes as Change[]) : null;
  const taxTail = !taxChange ? 'です' : taxChange.sen === 0 ? 'で、前年度の当初予算と同じ額です' : `で、前年度の当初予算と比べると${changeSentence(taxChange)}です`;
  const top = topTax ? items.find(s => s.tax) : undefined;
  return {
    text:
      inYear(ctx) +
      (top ? `税でいちばん大きいのは${top.name}の${amountText(top)}です。` : '') +
      `財源${amountText({ v: fy.total, exact: fy.exact })}のうち、税収は${fmtCho(tax)}（${fmt.pct(tax)}）${taxTail}。` +
      `\n財源をすべて大きい順に並べると、${items.map(s => `${s.short ?? s.name}（${amountText(s)}）`).join('、')}です。` +
      `税収とその他収入で足りない分を、国債の発行（借金）でまかなっています。`,
    // 税をならべた答えは、財源がぜんぶ並ぶ全体のページへ（1つの項目に1つのページなので、いちばん大きい財源のページを開くと、
    // 税を聞いた人に国債のページを見せることになる）。1つの税を答えたときは、その税のページへ
    action: top ? { label: `お金の流れ › ${top.name} を表示`, run: { kind: 'flow', id: top.id, drill: false } } : { label: 'お金の流れを表示', run: { kind: 'view', view: 'flow' } },
    figure: { title: '財源（大きい順）', items: items.map(s => ({ name: s.name, v: choOf(s) })) },
    source: `出典：${fy.srcChip}`,
    sources: budgetLinks(ctx, ['mof-gaisan', 'mof-point', taxChange ? src.find(s => s.tax)?.exact?.src : undefined])
  };
}

/** 税金や国債の使いみちを、項目ごとには分けられないことの、あとの文 */
const POOLED = '税金や国債などのお金は、合わせて国の予算の使いみちにあてられます。';
const seeUses: ReplyAction = { label: '使いみちを見る', run: { kind: 'view', view: 'flow' } };

/**
 * 財源の使いみちを聞かれたとき（「消費税って何に使われてるの？」「国債の使い道は？」）：法律で決まっていること（データの rule）があれば先に。
 * いくらがどの使いみちに回ったかは、データでは分けられないと言ってから、額
 */
function ansSourceUse(one: FlowSource, ctx: ChatContext): ChatReply {
  const { fmt, fy } = ctx.model;
  const name = one.short ?? one.name;
  const amount = `${name}は${amountText(one)}で、国の予算（${fy.label}）の財源の${fmt.pct(choOf(one))}です。`;
  // 「国の分は、…」の前に、何のことかを（「消費税の国の分は、…」）
  const rule = one.rule ? `${one.rule.text.startsWith('国の分') ? `${name}の` : ''}${one.rule.text}` : '';
  return {
    text: rule
      ? `${rule}\n${name}のうち、いくらがどの使いみちに回ったかは、このサイトのデータでは分けられません。\n${amount}`
      : `${name}がどの使いみちに回ったかは、このサイトのデータでは分けられません。${POOLED}\n${amount}`,
    action: seeUses,
    source: `出典：${fy.srcChip}`,
    sources: budgetLinks(ctx, [one.rule?.src, one.tax ? 'mof-point' : 'mof-gaisan'])
  };
}

/** 「税金は何に使われている？」：合わせて使われることと、大きい使いみち。財源の名前にない税（「たばこ税」）は、分けられないことだけ（特別会計の税もあるので、合わせて使われるとは言わない） */
function ansTaxUse(q: string, ctx: ChatContext): ChatReply {
  const tax = /[\p{Script=Han}\p{Script=Katakana}ー]*(?:たばこ|ガソリン)?税(?![\p{Script=Han}ー])/u.exec(q)?.[0] ?? '';
  if (tax && !/^(?:国|血)?税$/.test(tax)) return { text: `「${tax}」がどの使いみちに回ったかは、このサイトのデータでは分けられません。`, actions: [seeUses, { label: searchLabel(tax), run: { kind: 'search', query: tax } }] };
  const all = ansTotal(ctx);
  return { ...all, text: `${POOLED}\n${all.text}`, action: seeUses };
}

/** いくつかの項目の増減を足す（千円の整数どうし。率は、前年度の合計に対する割合） */
function sumChange(cs: readonly Change[]): Pick<Change, 'sen' | 'rate'> {
  const sen = cs.reduce((a, c) => a + c.sen, 0);
  const prevSen = cs.reduce((a, c) => a + Math.round(c.prevOku * 1e5), 0);
  return { sen, rate: prevSen > 0 ? (sen / prevSen) * 100 : null };
}

/** 答えに出す動きが、まとめ（briefing.json）から選んだものか（そうでなければ、集めた動きから：resolveBriefing） */
const ofBriefing = (briefing: Briefing | null, tops: readonly { update: Pick<UpdateItem, 'id'> }[]): boolean => !!briefing && tops.some(t => briefing.items.some(i => i.id === t.update.id));

/**
 * まとめの答えのはじめの文。いつのまとめかを、データの日付で言う（「きょう」と言うのは、データの日付がきょうのときだけ。集めた時刻は分からないので「けさ」とは言わない）。
 *   ・まとめ（briefing.json）から：その日付（date。なければ generatedAt の日本時間の日）。きょうでなければ、何日前のもので、きょうの分ではないことを言う
 *   ・まとめの項目が一覧に見つからず、直近1週間の動きから選んだとき（resolveBriefing）：いちばん新しい動きの日付まで、と言う
 * 日付が読めなければ、日付を言わない
 */
export function briefLead(briefing: Briefing | null, tops: readonly { update: Pick<UpdateItem, 'id' | 'date'> }[], today: string): string {
  const n = tops.length;
  if (!briefing || !ofBriefing(briefing, tops)) {
    const latest = tops.reduce((m, t) => (parseYmd(t.update.date) && t.update.date > m ? t.update.date : m), '');
    return latest ? `${dayText(latest, today)}までの1週間に発表された動きのうち、とくに大きなものは次の${n}件です。` : `最近の動きのうち、とくに大きなものは次の${n}件です。`;
  }
  const day = parseYmd(briefing.date) ? briefing.date : jstDayOf(briefing.generatedAt);
  if (!day) return `いちばん新しいまとめでは、とくに大きな動きは次の${n}件です。`;
  const ago = daysBetween(day, today);
  if (ago === 0) return `きょう${dayText(day, today)}に集めた中で、とくに大きな動きは次の${n}件です。`;
  const head = `${dayText(day, today)}に集めた中で、とくに大きな動きは次の${n}件です。`;
  return ago != null && ago > 0 ? `${head}${ago}日前のまとめで、きょうの分ではありません。` : head;
}

/** 動きのまとめ（briefing.json）が、まだ届いていない・読めなかったときに、はじめに言う1行 */
const BRIEF_LATE = {
  waiting: '新しい動きは、まだ読み込んでいるところです（読み込めたら、もう一度聞いてください）。',
  failed: '新しい動きを読み込めませんでした（下のボタンで、もう一度読み込めます）。'
} as const;

/**
 * 「きょうのまとめは？」。まとめのファイルが、まだ届いていない・読めなかったときは、そう言ってから、
 * 集めた動きから選んだもの（resolveBriefing。はじめの文は、そこから選んだと言う：briefLead）を答える。
 * 読めなかったときは、答えの下に、まとめだけを読み直すボタン（retryAct）。
 * 動きを集めた日より後に、法律・法案や予算のおもな動きが入っていれば（model.later）、そちらの大きなものを答える（日付を言って聞かれたときは、その日のまとめ）
 */
function ansBrief(q: string, ctx: ChatContext): ChatReply {
  const { model } = ctx;
  const newer = /\d日/.test(q) ? null : ansSinceBrief(ctx);
  if (newer) return newer;
  const late = fileUnsure(model.data, 'briefing');
  const retry = late === 'failed' ? { actions: [retryAct('briefing')] } : {};
  const tops = resolveBriefing(model.data.briefing, model.updates).slice(0, 3);
  if (!tops.length) {
    const a = ansUpdates(undefined, false, ctx);
    // 届いたときに1回実行するのは action だけ（かんたん応答の actions は、押されたときだけ動く：chat/controller.ts）。まとめが無くても、政策の動きを開く
    const [old, listed] = cutOld(a.text, ctx);
    return late ? { ...a, text: `${old}${BRIEF_LATE[late]}\n${listed}`, action: a.action ?? { label: '政策の動きを表示', run: { kind: 'updates', type: 'all', theme: 'all' } }, ...retry } : a;
  }
  const names = [...new Set(tops.flatMap(t => t.update.links.map(l => l.name)))].slice(0, 4);
  // まとめ（briefing.json）から答えるときは、はじめの文が、その日付と、何日前のものかを言う（briefLead）。集めた動きから選んだときは、いつまでのものかを先に
  const old = ofBriefing(model.data.briefing, tops) ? '' : oldLead(ctx);
  return {
    // AIが書いた行には、その行の頭に印（resolveBriefing の ai）
    text: `${old}${late ? BRIEF_LATE[late] + '\n' : ''}${briefLead(model.data.briefing, tops, ctx.today)}\n${tops.map(t => `・${aiMark(t.ai)}${t.text}${stageNote(t.update, ctx)}`).join('\n')}`,
    action: { label: '政策の動きを表示', run: { kind: 'updates', type: 'all', theme: 'all' } },
    ...retry,
    source: names.length ? `出典：${names.join('、')}` : undefined,
    sources: updateLinks(tops.map(t => t.update))
  };
}

/** 動きを集めた日より後に入った、人が書いた大きな動き5件まで（まとめのファイルは使わない）。無ければ null */
function ansSinceBrief(ctx: ChatContext): ChatReply | null {
  const { model, today } = ctx;
  const day = jstDayOf(model.data.updates.generatedAt);
  const later = model.later && jstDayOf(model.later.at);
  const rows = day && later ? bigMovesSince(model.updates, day, today, 5) : [];
  if (!rows.length || !later) return null;
  const till = later < today ? later : today;
  const old = oldLead(ctx);
  return {
    text: `${old}${old ? 'そのあとの分' : `${dayText(till, today)}までの動き`}のうち、とくに大きなものは次の${rows.length}件です。\n${rows.map(u => updateRow(u, ctx)).join('\n')}`,
    action: { label: '政策の動きを表示', run: { kind: 'updates', type: 'all', theme: 'all' } },
    sources: firstLinks(rows)
  };
}

/** 動きの1行（日付・題・種類と、いまの段階） */
function updateRow(u: UpdateItem, ctx: ChatContext): string {
  const s = stageWord(u, ctx);
  return `・${dayText(u.date, ctx.today)} ${aiMark(aiTitle(u))}${u.title}（${typeInfo(u.type).n}${s ? '・' + s : ''}）`;
}

/** 成立した法律のぜんぶを聞いている（「成立した法律は？」「最近、成立した法律は？」「法律の数は？」）。記録にある法律の数を言うのは、このときだけ：「11月に成立した法律は何件？」「2025年の法律は？」「空き家の法律は？」の答えではない */
const ALL_LAWS = /^(?:(?:最近|これまで|今まで|いままで|今年|今国会|国会|新しい|新しく)(?:の|に|で|は|、)*)*(?:(?:成立|可決|公布)(?:した|された|して(?:い)?る|済みの?)?|(?:決|き)ま(?:った|って(?:い)?る)|通った)?(?:新しい)?法(?:律案|律|案)(?:の|は|って|を|が|、)*(?:数|件数|一覧|リスト|全部で|ぜんぶで|何件|何本|いくつ|どれ(?:くらい)?|何|なに|あ(?:る|り|った)|ます|ました|教えて|おしえて|見せて|知りたい|ください|です|か|の|は|が|を|、)*[?？。!！]*$/;
/** 動きの一覧に並べる数 */
const UPDATE_ROWS = 4;
/** 最近の動き。theme はその分野だけ、lawsOnly は成立・公布まで進んだ法律だけ、only は種類が「税」「法律」のものだけ（「法案は？」は、国会に出ているものも、成立したものも） */
function ansUpdates(theme: ThemeId | undefined, lawsOnly: boolean, ctx: ChatContext, only?: 'tax' | 'law', all = true): ChatReply {
  // 分野も時期も言わずに、成立した法律を聞かれたら、「政策の動き」のページの「決まったこと」と同じ中身で
  const laws = lawsOnly && all && !theme && !only ? ansLaws(ctx) : null;
  if (laws) return laws;
  const { model } = ctx;
  const taxOnly = only === 'tax';
  const hit = model.visibleUpdates.filter(u => (!theme || u.theme === theme) && (!lawsOnly || isPassedLaw(u)) && (!only || u.type === only));
  const list = hit.slice(0, UPDATE_ROWS);
  // 載せている情報が古ければ、いつまでのものかを先に言い、「最近の」とは言わない（chat/asOf.ts）
  const old = oldLead(ctx);
  if (!list.length) return { text: old + NOT_IN_DATA };
  // 並べた動きが、開いた一覧にすべてあるように：成立した税の法律（type が tax）も並ぶときは、種類を絞らない
  const type = only ? only : lawsOnly && list.every(u => u.type === 'law') ? 'law' : 'all';
  // 分野で絞ったときは、どの分野かも言う（「年金の法律は？」に並ぶのは、社会保障の法律）
  const of = taxOnly ? '税の' : theme ? `${model.themeName(theme)}に関係する` : '';
  const passed = old ? 'その時点までに成立・公布された' : '最近、成立・公布された';
  const count = lawsOnly && all && !theme && !only ? enactedLine(ctx) : '';
  const what = only === 'law' ? `${of && `${of}、`}法律と法案の動き` : `${of || (old ? '' : '最近の')}動き`;
  // 「成立した法律は？」に、4件だけを並べて、それがぜんぶに見えないように
  const head = lawsOnly ? `${passed}${of && `、${of}`}法律${hit.length > list.length ? `のうち、新しい${list.length}件` : ''}です。` : `${old ? `その時点で新しい${what === '動き' ? '' : '、'}` : ''}${what}です。`;
  return {
    text: `${old}${count && `${count}\n`}${head}\n${list.map(u => updateRow(u, ctx)).join('\n')}`,
    action: { label: '政策の動きを表示', run: { kind: 'updates', type, theme: theme ?? 'all' } },
    source: 'それぞれの公式ページは、一覧の各項目から開けます。'
  };
}

const openUpdate = (u: UpdateItem): ReplyAction => ({ label: 'この動きを開く', run: { kind: 'update', id: u.id } });
const openProgram = (p: Program): ReplyAction => ({ label: `「${p.name}」を開く`, run: { kind: 'program', id: p.id } });

/** 税率のことばの前に、財源の名前にない税があるか（「ガソリンの暫定税率はいつ下がる？」を、消費税の法律で答えない） */
const OTHER_RATE_RE = /暫定|ガソリン|軽油|石油|酒|たばこ|相続|贈与|住民|固定資産|自動車|事業税/;
/** 税率がどう変わるか・いつ変わるかを聞くことば */
const RATE_CHANGE_RE = /下が|下げ|上が|上げ|減税|増税|変わ|[0-9０-９]+[%％]に|(?:税率|[0-9０-９]+[%％]).*いつ|いつ.*(?:税率|[0-9０-９]+[%％])/;

/** その税の率を変える、成立した法律の動き（題にその税の名前と「税率」「減税」などがあり、「いつから」が書いてあるもの。いちばん新しいもの） */
const rateLawOf = (srcId: string, ctx: ChatContext): UpdateItem | undefined => {
  const s = ctx.model.srcById.get(srcId);
  return s?.tax ? ctx.model.visibleUpdates.find(u => isPassedLaw(u) && !!u.qa?.when && u.title.includes(s.name) && /税率|減税|増税|[0-9.]+[%％]に[上下]げ/.test(u.title)) : undefined;
};

/** その税の変わること：名前か呼び方に、その税の名前のあるもの。無ければ、説明に出てくるもの（「法人税」を減らす、会社の投資の減税） */
function taxTurnsOf(tax: string, { model }: ChatContext): readonly ChangeRef[] {
  const refs = changesMain([tax], changesWith([tax], model.visibleUpdates), model.visibleUpdates).filter(r => isPassedLaw(r.u));
  const own = refs.filter(r => [r.u.changes![r.i]!.name, ...(r.u.changes![r.i]!.aka ?? [])].some(s => s.includes(tax)));
  return own.length ? own : refs;
}
/** その税の法律（「所得税法」）を変える、成立した法律の動きで、中身を書いたもの。いちばん新しいもの */
const taxActOf = (tax: string, ctx: ChatContext): UpdateItem | undefined => ctx.model.visibleUpdates.find(u => isPassedLaw(u) && !!u.changes?.length && !!u.originalTitle?.startsWith(`${tax}法`));

/** 消費税の率を聞いた質問 */
interface VatHit {
  src: FlowSource;
  rates: VatRates;
  ask: VatAsk;
}

/**
 * 消費税の率を聞いているか（asks.ts の vatAsk）。率は、予算データの消費税の説明から（yukue/shared/vatRate.ts。読めなければ null）。
 * 税の名前を言わない「税率が変わるのはいつ？」「食料品の減税は？」と、消費税のページの「いつ下がるの？」も、消費税のこと。
 * ほかの税や使いみちの名前もあれば（「消費税と所得税は…」）、率の話としては読まない。
 * 時期だけを言った「2027年の消費税は？」は、税収のことかもしれないので、税収の額がデータにある年度（予算データの年度）なら、これまでどおり税収
 */
function vatOf(q: string, ctx: ChatContext): VatHit | null {
  const { model, state, today } = ctx;
  const src = model.budget.src.find(s => vatRates(s.desc));
  const rates = src && vatRates(src.desc);
  if (!src || !rates) return null;
  const spans = programNameSpans(q, model.programs);
  const names = budgetNamesIn(q, model.budget).filter(n => !spans.some(([a, b]) => a <= n.at && n.at + n.len <= b));
  if (names.some(n => n.kind !== 'src' || n.id !== src.id)) return null;
  const page = currentFlow(model, state);
  const here = page.kind === 'src' && page.source.id === src.id && !matchTheme(q, ctx) && /^(?:いつ|何[%％])/.test(q);
  const food = /食(?:料|品|べ物|べもの|費)/.test(q) && /減税|税率|税金|の税(?:は|って)/.test(q);
  const bare = !names.length && !OTHER_RATE_RE.test(q) && (here || food || (/税率/.test(q) && RATE_CHANGE_RE.test(q)));
  const ask = vatAsk(bare ? `消費税は${q}` : q, today);
  const fy = model.fy.years.at(-1) ?? 0;
  return ask && (ask.sure || ask.when!.to >= `${fy + 1}-04-01`) ? { src, rates, ask } : null;
}

/**
 * 消費税の率の答え：画面の日の率と、期間を決めて下げるあいだの日付を先に（chat/vat.ts）。いつ・どう変わるかを聞かれたら、そのあとに成立した法律の動き。
 * 税収は、時期だけを聞かれたときに（「2027年の消費税は？」）、終わりに1行
 */
function ansVat({ src, rates, ask }: VatHit, ctx: ChatContext): ChatReply {
  const { model, today } = ctx;
  const { fy } = model;
  const law = rateLawOf(src.id, ctx);
  const old = oldOf(ctx, law);
  const flow: ReplyAction = { label: `お金の流れ › ${src.name} を表示`, run: { kind: 'flow', id: src.id, drill: false } };
  if (law && ask.change && !ask.when && !ask.goods && (ask.pct === null || ask.pct === rates.low || ask.pct === rates.cut)) {
    const a = ansUpdate(law, ctx);
    return { ...a, text: `${vatNow(rates, today, ask.food)}\n${a.text}` };
  }
  const guide = ask.goods ? model.visibleUpdates.find(u => /消費税率引下げ特設サイト/.test(u.title)) : undefined;
  const lines = [
    vatSays(rates, ask, today, `${fy.years.at(-1) ?? 0}-04-01`, !!old),
    ...(ask.goods ? [`「${ask.goods}」がどの税率かは、このサイトのデータにはありません。${guide ? '国税庁の「消費税率引下げ特設サイト」で確かめてください。' : ''}`] : []),
    ...oldRecord(ctx, law),
    ...(law && !guide ? [`関連する動きは${aiMark(aiTitle(law))}「${law.title}」${stageNote(law, ctx)}です。`] : []),
    ...(ask.sure ? [] : [`税収は、${fy.label}の当初予算で${amountText(src)}です。`])
  ];
  const about = guide ?? law;
  const links = [...(budgetLinks(ctx, [src.rule?.src, ask.sure ? undefined : 'mof-point']) ?? []), ...(about ? (updateLinks([about]) ?? []) : [])];
  return {
    text: lines.join('\n'),
    action: flow,
    ...(about ? { actions: [openUpdate(about)] } : {}),
    source: `出典：${fy.srcChip}`,
    ...(links.length ? { sources: links } : {})
  };
}

/** 案件（予算の編成）が、その動きの段階より先へ進んでいるか。進んでいれば、案件 */
function movedOn(u: UpdateItem, ctx: ChatContext): Matter | null {
  const m = ctx.model.matterOf(u.id);
  const s = u.stage;
  return m && s && m.cur > s.index && m.steps.length === s.steps.length && m.steps.every((x, i) => x === s.steps[i]) ? m : null;
}
/**
 * 動きの「いまの段階」のことば。政策の動きの行と開いた中の段階の線と同じ（lib/updates.ts の updateStage）。ただし、案件が先へ進んでいれば、案件のいまの段階
 * （政府案の動きは、予算が成立したあとも、「政府案を閣議決定」のまま残っている）
 */
function stageOn(u: UpdateItem, ctx: ChatContext): string | null {
  const m = movedOn(u, ctx);
  return (m && matterStageWord(m, ctx.model.upById)) ?? updateStage(u, ctx.model.matterOf(u.id))?.word ?? null;
}

/**
 * 「題」で聞かれた動きの説明。公募・意見募集は、きょうの状態を先に言う（締切を過ぎたら、終わったことと、その日。
 * 締切の日付がなければ、状態は言わない。同じ公募の制度に締切より前の手順の期限があれば、その期限まで／過ぎて依頼した人だけ）。
 * AIが書いた要約と要点（qa）は、［AI要約］の印から始める（印のあとの要点までが、AIの文）。
 * about は、聞かれたことば（「所得税」）。中身が多くて、並べきれないとき、そのことばを名前や呼び方に持つものを先に
 */
function ansUpdate(u: UpdateItem, ctx: ChatContext, about?: string): ChatReply {
  const call = callNow(u, ctx);
  const lines: string[] = call ? [call.sentence] : [];
  lines.push(u.summary ? `${aiMark(aiWritten(u))}${pastNow(u.summary, ctx, u)}` : `${aiMark(aiTitle(u))}${u.title}`);
  if (u.qa) lines.push(`・何が変わる：${u.qa.what}`, `・だれに関係：${u.qa.who}`, `・いつから：${u.qa.when}`);
  // いくつものことをまとめて決めるもの（予算の案・税制改正の大綱）：要点（qa）は全体のことなので、中身を1つずつ
  const cs = u.changes ?? [];
  if (cs.length > 2) {
    const own = about ? cs.filter(c => [c.name, ...(c.aka ?? [])].some(s => s.includes(about))) : [];
    // 1つか2つだけが残るときは、ぜんぶ並べる
    const rows = [...own, ...cs.filter(c => !own.includes(c))].slice(0, cs.length > INSIDE_ROWS + 2 ? INSIDE_ROWS : undefined);
    lines.push(rows.length < cs.length ? `おもな中身は、次のとおりです。` : `おもな中身は、次の${cs.length}件です。`, ...rows.map(c => `・${c.name}：${changeSay(c)}${inParen(startWords(c, ctx.today))}`), ...moreLine(cs.length - rows.length));
  }
  if (!u.summary && !u.qa) lines.push(`${dayText(u.date, ctx.today)}の発表です。このサイトに載せているのは題だけなので、くわしいことは公式ページで確かめてください。`);
  const s = callKind(u) ? null : stageOn(u, ctx);
  // 公布された法律は、要約が「…に公布されました。」と言い、いつから変わるかも言っている
  if (s && !(s === '公布' && u.qa && /公布されました/.test(u.summary))) lines.push(stageNow(s, `いまの段階は「${s}」です。`, ctx, u));
  return {
    text: lines.join('\n'),
    action: openUpdate(u),
    source: u.links.length ? `出典：${u.links.map(l => l.name).join('、')}` : undefined,
    sources: updateLinks([u])
  };
}

/** 制度のことを聞いていることば */
const PROGRAM_RE = /補助金|助成|給付|制度|支援|もらえる|使える|申請|公募|交付金/;
/** いま受け付けているか・いつまでかを聞いていることば */
const OPEN_RE = /受付中|募集中|受け付けて|申し?込め|応募でき|締め?切|〆切|しめきり|いつまで|まだ(?!成立|離婚|決ま|もらって|届い|[^。?？]{0,8}(?:[いお]り?ません|ていない|てない|てへん|とらん))/;

/** 一覧の行に出す数（「制度をさがす」のはじめの行と同じ並びで、ここまで） */
const LIST_MAX = 5;
/** 1つの動きの、中身の行の数（税の法律のように、19件あるもの） */
const INSIDE_ROWS = 8;

/** 並べた5件のほかに、まだあるとき（「9件です」と言って5件だけ並べ、残りがどこにあるか分からないままにしない。ボタンで、すべてを開く） */
const moreLine = (n: number): string[] => (n > 0 ? [`ほかに${n}件あります。`] : []);

/** 質問の立場から、マイページの立場へ（子育て世帯は「個人」）。同じなら「あなたに合う制度」で答える（ansMatched。その一覧は、立場で絞らない） */
const KIND_OF_AUD: Record<Exclude<AudId, 'all'>, KindId> = { family: 'person', person: 'person', biz: 'biz', npo: 'npo', local: 'local' };

/** 受付の状態の言い方の順（lib/find.ts の statusWord のことば。受け付けているものから） */
const STATE_ORDER = ['受付中', 'これから', '通年', '依頼済みの人だけ', '締切を過ぎました', '受付終了'];

/** 締切の無い制度の数に付けることば。行では「春と秋」「入学時など」と言う制度（programState）が混ざれば「通年など」 */
const alwaysWord = (ps: readonly Program[]): string => (ps.some(p => p.status === 'always' && p.short && p.short.when !== '通年') ? '通年など' : '通年');

/** 状態ごとの数（「受付中 3件・通年 6件・受付終了 1件」。statusWord のことばで） */
function stateCounts(ps: readonly Program[], today: string): string {
  const n = new Map<string, number>();
  for (const p of ps) n.set(statusWord(p, today), (n.get(statusWord(p, today)) ?? 0) + 1);
  return [...n.keys()]
    .sort((a, b) => STATE_ORDER.indexOf(a) - STATE_ORDER.indexOf(b))
    .map(w => `${w === '通年' ? alwaysWord(ps) : w} ${n.get(w)}件`)
    .join('・');
}

/**
 * 一覧の行に添える、制度のきょうの状態（「制度をさがす」の行の右のボタンと同じ決まりの、statusWord のことば）。
 * 締切の無い制度は、データの短いことば（「通年」「春と秋」「公募のとき」：lib/due.ts の programDue と同じ）。いま受け付けていて締切があれば、ウォッチの締切の札と同じ言い方で締切まで（deadlinePhrase。先に済ませる手順の期限がまだなら、それを先に）
 */
function programState(p: Program, ctx: ChatContext): string {
  const state = statusWord(p, ctx.today);
  const word = state === '通年' ? (p.short?.when ?? state) : state;
  if (!p.deadline || !isOpenNow(p, ctx.today)) return word;
  return `${word}。${deadlinePhrase(deadlineTile(ctx.model.watchIndex, { key: programKey(p.id), title: p.name, date: p.deadline }, ctx.today), ctx.today)}`;
}

/**
 * 金額の目安と、きょうの状態（「最大9,000万円、受付中。12月25日（金）15時まで（きょうまで）」）。金額が無ければ状態だけ。
 * 金額は、ほかの画面の行と同じ短い言い方（lib/due.ts の rowAmt）。それが何の額かを、行の「だれのため」の文が言う制度（「金額は、私立の場合の上限」）は、
 * その文を並べない行（who が false）では、もとの文
 */
function amtState(p: Program, ctx: ChatContext, who = false): string {
  const amt = !who && /金額は/.test(p.short?.who ?? '') ? p.amt : rowAmt(p);
  return `${amt ? `${amt}、` : ''}${programState(p, ctx)}`;
}

/** 設定で照合した制度の行：段階と、そのはじめの理由、金額の目安ときょうの状態 */
const matchLine = (x: ProgramMatch, ctx: ChatContext): string => {
  const why = x.m.why[0]?.replace(/。$/, '');
  return `・${x.p.name}：${levelText(x.p, x.m)}${why ? `（${why}）` : ''}。${amtState(x.p, ctx)}`;
};

/** 制度を「制度をさがす」の「すべての制度」と同じ決まり（lib/find.ts の programsFor）で、締切の近い順に（受付が終わったもの・締切を過ぎたものは後ろ） */
const byDeadline = (ps: readonly Program[], today: string): Program[] => programsFor(ps, 'all', today);

/** 制度の公式ページ（https だけ。4件まで） */
const programLinks = (ps: readonly Program[]): SourceLink[] | undefined => {
  const out: SourceLink[] = [];
  for (const p of ps) if (isHttps(p.link.url) && !out.some(o => o.url === p.link.url)) out.push({ name: p.name, url: p.link.url });
  return out.length ? out.slice(0, 4) : undefined;
};

/**
 * 受付中の補助金（Jグランツ）の数の1行と、その一覧を開くボタン（名前は並べない。数は「制度をさがす」の一覧と同じ filterJGrants）。
 * まだ届いていない・読めなかったら、そう言う（読めなかったら、読み直すボタン）。0件なら何も言わない
 * （載せている情報が古くて、どれも締切を過ぎたときは、そう言う）。古いときの言い方は chat/asOf.ts の grantsNow
 */
function jgrantsPart(ctx: ChatContext): { line: string; act: ReplyAction } | null {
  const late = fileUnsure(ctx.model.data, 'jgrants');
  if (late === 'waiting') return null;
  if (late === 'failed') return { line: '受付中の補助金（Jグランツ）を読み込めませんでした。下のボタンで、もう一度読み込めます。', act: retryAct('jgrants') };
  const { items } = ctx.model.data.jgrants;
  const n = filterJGrants(items, { query: '', area: '' }, ctx.today).length;
  // 一覧は、立場ではなく「受付中の補助金」に切りかえる（chat/actions.ts の runViewAction）
  return n || (items.length && oldOf(ctx)) ? { line: grantsNow(ctx, n), act: { label: '受付中の補助金を表示', run: { kind: 'programs', aud: 'jgrants' } } } : null;
}

/** 組ごとの数（「いま申請できそう 3件、条件を確かめれば使える 3件」）。「制度をさがす」の見出しの数と同じ。0件の組と、対象外の見込みは言わない */
const groupCounts = (g: ProgramGroups): string =>
  (['now', 'cond', 'when', 'over'] as const)
    .filter(k => g[k].length)
    .map(k => `${GROUPS[k].n} ${g[k].length}件`)
    .join('、');

/**
 * 「制度をさがす」の「すべての制度」で立場を押したときの一覧：対象（aud）にその立場がある制度を、締切の近い順に
 * （views/FindView.tsx の一覧と同じ lib/find.ts の programsFor。個人の一覧に、子育て世帯だけが対象の制度は入らない）
 */
const stanceList = (programs: readonly Program[], aud: AudId, today: string): Program[] => programsFor(programs, aud, today);

/** 事業者・団体・自治体向けの質問には、受付中の補助金（Jグランツ）の数も添える */
const jgrantsFor = (aud: AudId, ctx: ChatContext): ReturnType<typeof jgrantsPart> => (aud === 'biz' || aud === 'npo' || aud === 'local' ? jgrantsPart(ctx) : null);

/**
 * 立場を言って制度を聞かれたとき（「中小企業が申請できる補助金は？」）。答えの数と、並べる5件は、ボタンで開く画面の一覧とそろえる：
 *   ・マイページの立場が、聞かれた立場と同じ（子育て世帯は「個人」）：「あなたに合う制度」（ansMatched。開くのもその画面）
 *   ・設定がまだ、または立場がちがう：「すべての制度」でその立場を押した一覧（stanceList）。状態ごとの数を先に言い、
 *     はじめの5件を、きょうの受付の状態といっしょに。立場がちがうときは、画面の行に「対象外の見込み」と出る数を言う
 * 立場を言わなければ、設定があれば「あなたに合う制度」、なければ、いま受け付けている制度（ansCalls）。
 * 「任意団体が使える助成金は？」には、数のすぐあとに、法人格のない団体では対象外になる制度の名前（設定とくらべるのと同じ決まり：lib/match.ts）
 */
function ansPrograms(aud: AudId, ctx: ChatContext, q = ''): ChatReply {
  const { state, today } = ctx;
  const pf = state.pf;
  if (aud === 'all') return pf.kind ? ansMatched(ctx) : ansCalls(ctx);
  if (pf.kind === KIND_OF_AUD[aud]) return ansMatched(ctx, aud);
  const list = stanceList(ctx.model.programs, aud, today);
  const action: ReplyAction = { label: list.length > LIST_MAX ? `${AUD[aud]}の制度をすべて見る` : '「制度をさがす」を表示', run: { kind: 'programs', aud } };
  if (!list.length) return { text: 'その立場に合う制度は、いまの一覧にはありません。', action };
  const shown = list.slice(0, LIST_MAX);
  const jg = jgrantsFor(aud, ctx);
  // 設定がほかの立場なら、画面の行には、その設定でくらべた段階が出る（lib/match.ts。立場の合わない制度は「対象外の見込み」）
  const lv = new Map(matchPrograms(list, pf).map(x => [x.p.id, x.m.lv]));
  const no = pf.kind ? list.filter(p => lv.get(p.id) === 'no').length : 0;
  const other = !pf.kind
    ? []
    : no
      ? [`マイページの立場は「${KIND[pf.kind]}」なので、画面では、${no === list.length ? 'どれも' : `このうち${no}件が`}「${LV.no.n}」と出ます。`]
      : [];
  const barred = aud === 'npo' && /任意団体|法人格[のが]?(?:な|無)[いし]/.test(q) ? matchPrograms(list, { ...pf, kind: 'npo', oform: 'vol' }).filter(x => x.m.lv === 'no') : [];
  return {
    text: [
      `${AUD[aud]}が対象の制度は${list.length}件です（${stateCounts(list, today)}）。`,
      ...(barred.length ? [`このうち、${barred.map(x => x.p.name).join('、')}は、法人格のない任意団体は対象外です。`] : []),
      ...other,
      ...shown.map(p => `・${p.name}：${amtState(p, ctx)}`),
      ...moreLine(list.length - shown.length),
      ...(pf.kind ? [] : ['立場だけで見ています。マイページで設定を入れると、合うかどうかがはっきりします。']),
      ...(jg ? [jg.line] : [])
    ].join('\n'),
    action,
    actions: jg ? [jg.act] : undefined,
    sources: programLinks(shown)
  };
}

/**
 * いま受け付けている制度を聞かれたとき（「いま受付中の補助金は？」）。期間を決めて受け付ける制度（通年でないもの）を、
 * 「制度をさがす」と同じ並べ方で：受付中のものを締切の近い順に、締切といっしょに。これから・依頼済みの人だけ・受付が終わったものは、
 * その状態の名前で並べるだけ。通年の制度は数だけ。受付中の補助金（Jグランツ）は数と、その一覧へのボタン
 */
function ansCalls(ctx: ChatContext): ChatReply {
  const { model, today } = ctx;
  const rounds = byDeadline(
    model.programs.filter(p => p.status !== 'always'),
    today
  );
  const open = rounds.filter(p => statusWord(p, today) === '受付中');
  const rest = STATE_ORDER.filter(w => w !== '受付中').flatMap(w => {
    const names = rounds.filter(p => statusWord(p, today) === w).map(p => p.name);
    return names.length ? [`${w}：${names.join('、')}`] : [];
  });
  const always = model.programs.length - rounds.length;
  const jg = jgrantsPart(ctx);
  return {
    text: [
      `制度の一覧で、期間を決めて受け付けている制度は${rounds.length}件で、いま受付中は${open.length}件です${open.length ? '（締切の近い順）' : ''}。`,
      ...open.map(p => `・${p.name}：${programState(p, ctx).replace(/^受付中。/, '')}`),
      ...rest,
      ...(always ? [`このほか、${alwaysWord(model.programs)}で受け付ける制度が${always}件あります。`] : []),
      ...(jg ? [jg.line] : [])
    ].join('\n'),
    action: { label: '「制度をさがす」を表示', run: { kind: 'programs', aud: 'all' } },
    actions: jg ? [jg.act] : undefined,
    sources: programLinks(open)
  };
}

/** 市区町村の制度のこと（「このサイトについて」と同じ言い方）。個人の困りごとの答えに添える */
const CITY_LINE = `市区町村の制度は、ほとんど載せていません。${ASK_CITY}`;

/** 質問で言った都道府県（「愛知県のDXの補助金は？」「大阪府堺市で起業したい」）。市の名前だけなら、その市の都道府県（「札幌の補助金は？」）。言っていない・分からないときは '' */
const prefSaid = (q: string): string =>
  wholeRuns(q)
    .map(w => prefOf(w) || prefAt(w))
    .find(Boolean) ?? (/23区/.test(q) ? '東京都' : cityPref(cityIn(q)));

/** 名前で聞かれた市区町村・都道府県の制度のこと（都道府県の補助金は、Jグランツにたくさんあるので、個人向けのことだけを言う） */
const townLine = (town: string): string =>
  /[都道府県]$/.test(town) ? `${town}が個人に向けて行う制度は、載せていません。都道府県や市区町村のページで確かめてください。` : `${town}の制度は、ほとんど載せていません。${ASK_CITY}`;

/**
 * 「名古屋の子育て支援は？」「横浜市の手当は？」：市区町村の制度は、ほとんど載せていないと先に言ってから、町の名前を除いた質問の答え（rest）。画面は動かさない。
 * instead は、rest が、聞かれたことのかわりの一覧のとき
 */
function ansTown(town: string, rest: ChatReply, instead = false): ChatReply {
  const late = lateReply(rest);
  return { ...late, text: `${townLine(town)}\n${instead ? 'かわりに、制度の一覧から答えます。\n' : ''}${late.text}` };
}

/**
 * 困りごと・したいことを言った質問の答え（見分けは chat/needs.ts）。そうでなければ null
 *   ・使える制度が一覧にあるとき（needsIn）：制度が1つなら、その制度の答え（ansProgram）。2つ以上なら、金額・きょうの受付・使える人を1つずつ並べ、
 *     どれを開くかは、読む人がえらぶ（画面は動かさない）。受付が終わったものは後ろに
 *   ・よく聞かれるが、一覧に載せていないとき（absentIn）：載せていないと言って、そのことばで当たるものがあれば、さがすボタン
 *   ・どんなときのことかを言っていないとき（whichAsk。「困っている」「もらえるお金は？」）：入れ方の例を言う。設定があって制度を聞いていれば、いつもの「あなたに合う制度」
 */
function ansNeed(q: string, ctx: ChatContext, hits: SiteHits): ChatReply | null {
  const { model, today } = ctx;
  const needs = needsIn(q);
  const absent = needs.length ? null : absentIn(q);
  if (!needs.length && !absent) return whichAsk(q) && !(ctx.state.pf.kind && /もらえ|使え|受け/.test(q)) ? ansWhich(/助けて|たすけて/.test(q)) : null;
  // 買いたいもののこと（「エアコンの補助金は？」）なら、設定が事業者・団体のときは、そのもののこと（ansThing）
  if (absent && !absent.biz && (ctx.state.pf.kind === 'biz' || ctx.state.pf.kind === 'npo') && toolLike(thingToBuy(q))) return null;
  // 制度の名前も言っていれば（「持続化補助金の創業型」「失業したら基本手当はいくら？」）、その制度のこと。買いたいもの（「レジ」）を言っていれば、そのもののこと（ansThing）
  // （載せていないことを聞いているときは、名前の全体を言っているときだけ。「奨学金を返せない」は、「…給付型奨学金」のことではない）
  if (!absent?.other?.test(q) && programNameSpans(q, model.programs).length) return null;
  if (needs.length && (namedPrograms(withoutNeeds(q, needs), ctx).length || toolLike(thingToBuy(q)))) return null;
  // 「新事業進出補助金は？」のように、注意の要る名前を言っているとき（nameSaid）も、その制度のこと
  if (model.programs.some(p => nameSaid(p, q))) return null;
  // 載せていないことにした制度が、あとで一覧に入ったら、その制度で答える
  const ps = absent
    ? model.programs.filter(p => p.aud.some(a => a === 'person' || a === 'family') && absent.re.test(p.scene ?? ''))
    : [...new Set(needs.flatMap(n => n.ids))].flatMap(id => model.programs.find(p => p.id === id) ?? []);
  const biz = needs.some(n => n.biz);
  const own = needs.length ? needs.some(n => !n.biz) : !absent!.biz;
  // 「AI導入の補助金は？」「奨学金の締切は？」：その1つの制度を、名前でも言っていれば、制度の答え（締切や条件にも答える）
  const said = namedPrograms(q, ctx);
  if (ps.length === 1 && said.length === 1 && said[0] === ps[0]) return null;
  // 「横浜市の家賃補助は？」：市区町村のことを先に言う
  const town = own ? townIn(q) : cityIn(q);
  const first = town ? [townLine(town)] : [];
  const last = own && !town && !absent?.page ? [CITY_LINE] : [];
  if (!ps.length) return absent ? ansAbsent(q, absent, first, last, ctx, hits) : null;
  // 事業者・団体の制度には、受付中の補助金も：名前に同じことばのあるものがあれば、その数。なければ、ぜんぶの数
  // （「愛知県のDXの補助金は？」のように都道府県を言っていれば、そこと全国が対象のもの）
  const pref = biz ? prefSaid(q) : '';
  const jg = biz ? (grantsNamed(needs.flatMap(n => n.words ?? []), pref, ctx) ?? prefNote(pref, ctx) ?? jgrantsPart(ctx)) : null;
  const end = [...last, ...(jg ? [jg.line] : [])];
  const lead = `${absent ? absent.say : `${[...new Set(needs.map(n => n.when))].join('や、')}の制度`}で、このサイトの一覧に載せているのは、${ps.length === 1 ? ps[0]!.name : `次の${ps.length}件`}です。`;
  const [one] = ps;
  if (one && ps.length === 1) {
    const a = ansOne(one, ctx, q);
    const actions = [...(a.actions ?? []), ...(jg ? [jg.act] : [])];
    return { ...a, text: [...first, lead, a.text, ...end].join('\n'), ...(actions.length ? { actions } : {}) };
  }
  const list = [...ps.filter(p => !isOver(p, today)), ...ps.filter(p => isOver(p, today))];
  // 「退職したらどこに行けばいい？」「子どもが生まれたら何をすればいい？」：制度ごとの提出先と、一覧に載せていない手続きのことも
  const way = !!needs.length && wayAsk(q);
  return {
    text: [
      ...first,
      lead,
      ...list.flatMap(p => [...needRows(p, ctx), ...(way && !isOver(p, today) ? [p.apply ? `　提出先：${p.apply.where}` : '　提出先は、載せていません。公式ページで確かめてください。'] : [])]),
      SEE_MORE,
      ...(way ? needs.flatMap(n => n.also ?? []) : []),
      ...end
    ].join('\n'),
    actions: [...list.map(openProgram), ...(jg ? [jg.act] : [])],
    sources: programLinks(list)
  };
}

/** 制度ごとの行：名前・金額・きょうの受付と、使える人 */
const needRows = (p: Program, ctx: ChatContext): string[] => [`・${p.name}：${amtState(p, ctx, true)}`, `　使える人：${rowWho(p)}`];

/**
 * 「児童扶養手当のほかに何が使えますか」「教育訓練給付金以外の制度は？」：言った制度を除いて、同じ場面で使える制度（chat/needs.ts）を並べる。
 * 同じ場面の制度が無ければ、同じ立場の制度。名前を言った制度が一覧に無い・ウォッチの頼みなら null
 */
function ansOthers(q: string, ctx: ChatContext): ChatReply | null {
  const before = asksToWatch(q) ? null : othersAsk(q);
  if (!before) return null;
  const { model, today } = ctx;
  const called = calledProgram(before, ctx)?.p;
  const said = [...new Set([...model.programs.filter(p => before.includes(p.name)), ...(called ? [called] : []), ...namedPrograms(before, ctx)])];
  const [p] = said;
  if (!p) return null;
  const needs = NEEDS.filter(n => said.some(x => n.ids.includes(x.id)));
  const same = [...new Set(needs.flatMap(n => n.ids))].flatMap(id => model.programs.find(x => x.id === id) ?? []).filter(x => !said.includes(x));
  const aud = p.aud[0] ?? 'person';
  const all = same.length ? same : stanceList(model.programs, aud, today).filter(x => !said.includes(x));
  if (!all.length) return null;
  const list = [...all.filter(x => !isOver(x, today)), ...all.filter(x => isOver(x, today))];
  const shown = list.slice(0, LIST_MAX);
  // 「持続化補助金以外の補助金は？」：回や型だけがちがう制度は、1つの名前で
  const names = [...new Set(said.map(x => (said.length > 1 ? x.name.replace(/（[^（）]*）|第\d+回/g, '') : x.name)))].join('と');
  const jg = needs.some(n => n.biz) || aud === 'biz' || aud === 'npo' ? jgrantsPart(ctx) : null;
  return {
    text: [
      same.length ? `${names}のほかに、近い場面で使える制度は、次の${shown.length === list.length ? '' : `${list.length}件のうち、`}${shown.length}件です。` : `${names}のほかに、${AUD[aud]}が対象の制度は${list.length}件あります。`,
      ...shown.flatMap(x => needRows(x, ctx)),
      ...moreLine(list.length - shown.length),
      SEE_MORE,
      ...(jg ? [jg.line] : [])
    ].join('\n'),
    actions: [...shown.map(openProgram), { label: `${AUD[aud]}の制度を表示`, run: { kind: 'programs', aud } }, ...(jg ? [jg.act] : [])],
    sources: programLinks(shown)
  };
}

/** 会計検査院の「検査報告」（2026年12月30日に、開くことを確かめた） */
const AUDIT = { name: '会計検査院 検査報告', url: 'https://www.jbaudit.go.jp/report/index.html' };

/** 国の仕事を受けた会社のこと（「会社の名前で調べれる？」「あれ請けてる会社と金額教えて」「中抜き ランキング」「1者応札だったもの」） */
const PAYEE_ASK_RE =
  /(?:会社|業者|企業|団体|法人|支出先|建設屋)の?(?:名前|名)(?:で|から)(?:も)?(?:調べ|しらべ|さが|探|検索|見)|中抜き|ピンハネ|(?:再?委託先|受注(?:額|先|総額|した会社)|落札(?:額|した|者))|(?:1|１|一)[者社]応札|(?:請け|受け|受注し|うけ)て(?:い)?る(?:会社|所|ところ|業者|企業)|(?:国|省|庁|役所)の(?:仕事|契約|委託)を[^。?？]{0,10}(?:受け|請け|取って)/;
/** 国のお金の使い方のよしあしや、会社の業種ごとの額（どちらも、データに無い）。何なら見られるかを言う */
function ansNotJudged(q: string): ChatReply | null {
  if (PAYEE_ASK_RE.test(q) && !/補助金|助成金|法律|法案/.test(q)) {
    const none = /中抜き|ピンハネ|もうけ|儲け|利益/.test(q)
      ? '会社がいくらもうけたかや、「中抜き」にあたるかは、載せていません。'
      : /応札/.test(q)
        ? '入札に何者が応じたかの一覧は、載せていません。'
        : /個人/.test(q)
          ? '個人の名前は、載せていないことがあります。'
          : '';
    return {
      text: `${none}国の事業からお金を受け取った会社や団体の名前と、受け取った額は、「${VIEW_NAMES.projects}」に載せています。事業の名前でも、会社の名前でも、さがせます。`,
      actions: [PROJECTS]
    };
  }
  if (wasteAsk(q))
    return {
      text: `どのお金の使い方が無駄かという評価は、このサイトには載せていません。国の事業ごとの予算と、実際に使った額、お金を受け取った会社や団体は、「${VIEW_NAMES.projects}」で見られます。国のお金の使い方を検査した結果は、会計検査院のページで読めます。`,
      actions: [PROJECTS],
      sources: [AUDIT]
    };
  const firm = firmKindAsk(q);
  if (firm)
    return {
      text: `「${firm}」のような業種ごとの額は、載せていません。支出先のデータにあるのは、会社や団体の名前と、国の事業から受け取った額です。名前が分かれば、「${VIEW_NAMES.projects}」で、その名前からさがせます。`,
      actions: [PROJECTS]
    };
  if (handoutAsk(q)) return { text: '政策のよしあしや、そうするわけの説明は、このサイトには載せていません。載せているのは、公表された制度と、決まったことです。', actions: [ALL_MOVES, FIND_ALL] };
  return null;
}

/** 「外国人への生活保護にいくら使ってる？」：その人たちの分だけの額は無いことを、全体の額より先に言う */
const ofAll = (q: string, a: ChatReply): ChatReply => {
  const who = foreignersIn(q);
  return who ? { ...a, text: `「${who}」の分だけの額は、載せていません。次は、全体の額です。\n${a.text}` } : a;
};

/** 制度を1件ずつ並べ、どれを開くかは読む人がえらぶ答えの、終わりの文 */
const SEE_MORE = 'くわしい条件は、下のボタンで開く制度の中で見られます。申請の前に、公式ページで最新の条件を確かめてください。';

/** 名前に words のどれかがある受付中の補助金の数の1行と、その一覧を開くボタン。pref を言っていれば、その都道府県か全国が対象のもの。無ければ null */
function grantsNamed(words: readonly string[], pref: string, ctx: ChatContext): { line: string; act: ReplyAction } | null {
  const g = grantNote(words, ctx, pref);
  return g && { line: grantsSay(ctx, `名前に「${g.word}」とある${pref ? `、${pref}か全国が対象のもの` : 'の'}は${g.n}件です。`), act: g.act };
}

/**
 * 一覧に載せていない制度を聞かれたとき（「介護の支援は？」「確定申告は？」「家を買いたい」）：載せていないと言う。
 * 分かっていること（それが答えになるなら、先に）・確かめる公式ページ・近い制度・国の支援の動き・受付中の補助金があれば添え、動きや事業に当たれば、さがすボタン。
 * first は、市区町村の名前を言っているときに先に言うこと、last は、市区町村のこと
 */
function ansAbsent(q: string, a: Absent & { word: string }, first: readonly string[], last: readonly string[], ctx: ChatContext, hits: SiteHits): ChatReply {
  const { word } = a;
  const found = !!word && hits(word) !== false;
  const byIds = (ids: readonly string[] = []): Program[] => ids.flatMap(id => ctx.model.programs.find(p => p.id === id) ?? []);
  const near = byIds(a.near);
  const news = a.update ? ctx.model.upById.get(a.update) : undefined;
  // 補助金や助成金のことばで聞いていれば、名前にそのことばがある受付中の補助金の数も（「介護の補助金は？」「京都の住宅の補助金は？」）
  const pref = prefSaid(q);
  const jg = a.grants || /(?:補助|助成|奨励|支援)金/.test(q) ? grantNote([word, ...(a.grants ?? [])], ctx, pref) : null;
  const actions: ReplyAction[] = [
    ...(news ? [openUpdate(news)] : []),
    ...[...byIds(a.open), ...near].map(openProgram),
    ...(jg ? [jg.act] : []),
    ...(found ? [{ label: searchLabel(word), run: { kind: 'search', query: word } } as ReplyAction] : [])
  ];
  const sources = [...(a.page ? [{ name: a.page.name, url: a.page.url }] : []), ...(a.more ?? []), ...(news ? (updateLinks([news]) ?? []) : [])];
  return {
    text: [
      ...first,
      ...(a.known && a.note ? [a.note, `このことは、このサイトの制度の一覧にはありません。${a.page?.say ?? ''}`] : [`${a.say}は、このサイトの制度の一覧にはありません。`, ...(a.note ? [a.note] : []), ...(a.page ? [a.page.say] : [])]),
      ...(news ? [`国の支援には、次の動きがあります。\n${ansUpdate(news, ctx).text}`] : []),
      ...(near.length ? ['近い制度では、次のものを載せています。', ...near.map(p => `・${p.name}${p.scene ? `（${p.scene}）` : ''}`)] : []),
      ...(jg ? [grantsSay(ctx, `名前に「${jg.word}」とある${pref ? `、${pref}か全国が対象の` : ''}ものが${jg.n}件あります。おもに事業者や団体向けです。`, 'には')] : []),
      ...last,
      ...(found ? [`下のボタンで、政策の動きや国の事業を「${word}」でさがせます。`] : [])
    ].join('\n'),
    ...(actions.length ? { actions } : {}),
    ...(sources.length ? { sources } : {})
  };
}

/**
 * 話題のことばを言って、補助金や支援を聞かれたとき（「太陽光の補助金は？」「東京都の補助金は？」「大阪の観光の支援は？」）：
 * 名前・どんなとき・使える人にそのことばがある制度と、名前にそのことばがある受付中の補助金（Jグランツ）を、締切といっしょに並べる。画面は動かさない。
 * どちらにも無ければ、無いと言って、サイトの中に当たるものがあるときは、さがすボタン。どこにも当たらない・補助金の一覧をまだ見られないときは null（handOff）
 */
function ansTopic(q: string, topic: string, aud: AudId, ctx: ChatContext, hits: SiteHits): ChatReply | null {
  const city = cityIn(q);
  // 「障害者支援の予算は？」は予算のこと、「…交付金の事業を開いて」は国の事業のこと
  if (!(topic || city) || NOT_THE_PROGRAM_RE.test(q) || !(/補助|助成|給付|支援|奨励金|制度|もらえる|使える|公募/.test(q) || (/交付金/.test(q) && !/事業/.test(q)))) return null;
  const { model, today } = ctx;
  const found = city ? cityGrants(q, topic, city, aud, ctx) : findGrants(topic, ctx);
  if (!found) return null;
  const { said, words, pref, seek, list } = found;
  const says = (p: Program, w: string): boolean => {
    const hay = normalizeText([p.name, ...(p.aka ?? []), p.scene, p.who].join('\n'));
    return [w, ...otherSpellings(w)].some(x => holdsWord(hay, normalizeText(x)));
  };
  const programs = said.length ? byDeadline(model.programs.filter(p => (aud === 'all' || p.aud.includes(aud)) && said.every(w => says(p, w))), today) : [];
  const quote = (ws: readonly string[]): string => ws.map(w => `「${w}」`).join('と');
  // 市区町村の名前を言っていれば、「札幌市の制度は、ほとんど載せていません」と先に言う（都道府県は、対象の地域でさがす）
  const town = city ? [townLine(city)] : [];
  // 並べるものがあれば、大きなファイル（事業・支出先）が届くのを待たずに答える
  const any = programs.length > 0 || list.length > 0;
  // さがすボタンのことば。都道府県といっしょでは当たらなければ（「愛知県 ロボット」）、それを外して
  const wide = said.join(' ');
  const word = !said.length ? '' : any ? (heldHits(seek, ctx) ? seek : '') : ([seek, wide].find(w => hits(w) !== false) ?? '');
  const search: ReplyAction[] = word ? [{ label: searchLabel(word), run: { kind: 'search', query: word } }] : [];
  const audAct: ReplyAction[] = aud === 'all' ? [] : [{ label: `${AUD[aud]}の制度を表示`, run: { kind: 'programs', aud } }];
  if (!any) {
    // 名前や「どんなとき」には無くても、条件・そろえる書類・申請のしかたの文にあるとき（「IT導入支援事業者はどこで探す？」）。開いている制度のものを先に
    const opened = openedProgram(ctx);
    const inside = pref || city ? [] : [...(opened && onlyOf(q, opened, ctx) ? [opened] : []), ...model.programs.filter(p => p !== opened && !isOver(p, today) && (aud === 'all' || p.aud.includes(aud)))].flatMap(p => {
      const s = saidIn(said.join(' '), saysOf(p, ctx, p === opened), '', 3);
      return s && s.words.length === said.length && (p === opened || !said.includes('最低賃金')) ? [{ p, s }] : [];
    });
    if (inside[0]?.p === opened && opened) return ansSaid(inside[0]!.s, opened, ctx, search);
    if (inside.length) {
      return {
        text: [
          `名前に${quote(said)}とある制度や、受付中の補助金（Jグランツ）は、いまの一覧にはありませんが、次の制度の説明に書かれています。`,
          ...inside.slice(0, 3).flatMap(({ p, s }) => [`・${p.name}：${amtState(p, ctx)}`, ...s.lines.slice(0, 2).map(x => `　${x}`)]),
          ...moreLine(inside.length - 3)
        ].join('\n'),
        actions: [...inside.slice(0, 3).map(x => openProgram(x.p)), ...search],
        sources: programLinks(inside.slice(0, 3).map(x => x.p))
      };
    }
    // 「大阪の観光の補助金」なら、ほかの地域の「観光」のもの。「工場の省エネの補助金」なら、どちらか1つのことばのもの
    const other = (pref ? [wide] : said.length > 1 ? [...said].reverse() : []).map(w => findGrants(w, ctx)).find(f => f?.list.length);
    // その都道府県で使えるものの一覧
    const there = prefNote(pref, ctx);
    if (!search.length && !town.length && !audAct.length && !other && !there) return null;
    // 書類の説明などにだけそのことばがある制度があれば（「飲食店が使える補助金は？」）、「説明に無い」とは言わない
    const told = said.length > 0 && model.programs.some(p => saidIn(said.join(' '), saysOf(p, ctx))?.words.length === said.length);
    return {
      text: [
        ...town,
        pref
          ? grantsSay(ctx, `名前に${quote(said)}とある、${pref}か全国が対象のものはありません。`)
          : `名前${told ? '' : 'や説明'}に${quote(said)}とある制度や、受付中の補助金（Jグランツ）は、いまの一覧にはありません。${other ? '' : grantsTill(ctx)}`,
        ...(other ? [pref ? `ほかの地域が対象のものは、${other.list.length}件あります。` : grantsSay(ctx, `名前に${quote(other.words.split(' '))}とあるのは${other.list.length}件です。`)] : []),
        ...(audAct.length ? [`${AUD[aud]}が対象の制度は、${programsFor(model.programs, aud, today).length}件あります。`] : []),
        ...(search.length ? [`下のボタンで、政策の動きや国の事業を「${word}」でさがせます。`] : [])
      ].join('\n'),
      actions: [...(other ? [grantsAct(other.words)] : []), ...(there ? [there.act] : []), ...search, ...(audAct.length ? audAct : other || there ? [] : [{ label: '「制度をさがす」を表示', run: { kind: 'programs' as const, aud: 'all' as const } }])]
    };
  }
  const own = said.length ? [] : ownGrants(pref, ctx);
  const shown = said.length ? list : own;
  const place = pref ? `、${pref}か全国が対象のもの` : 'の';
  const head = grantsSay(
    ctx,
    said.length
      ? `名前に${quote(words.split(' '))}とある${place}は${list.length}件です。`
      : `対象の地域か名前に「${prefShort(pref)}」とあるものは${own.length ? `${own.length}件です${own.length > 1 ? '（締切の近い順）' : ''}` : 'ありません'}。`
  );
  const sources = [...(programLinks(programs) ?? []), ...grantLinks(shown)].slice(0, 4);
  return {
    text: [
      ...town,
      ...(programs.length ? [`名前や説明に${quote(said)}とある制度は、${programs.length}件です。`, ...programs.slice(0, LIST_MAX).map(p => `・${p.name}：${amtState(p, ctx)}`), ...moreLine(programs.length - LIST_MAX)] : []),
      ...(list.length ? [head, ...grantLines(shown, ctx), ...(said.length ? [] : [`全国が対象のものは、${own.length ? 'このほかに' : ''}${list.length - own.length}件あります。`]), GRANT_WHO] : []),
      ...(said.length || city ? [] : ['都道府県や市区町村の制度は、Jグランツに出ている補助金のほかは、載せていません。'])
    ].join('\n'),
    actions: [...(list.length ? [grantsAct(words, pref)] : []), ...programs.slice(0, 3).map(openProgram), ...audAct, ...search],
    ...(sources.length ? { sources } : {})
  };
}

/**
 * 市区町村の名前を言って、補助金や支援を聞かれたとき（「札幌の省エネの補助金は？」）にさがす受付中の補助金：名前にその市のあるもの（言ったままの「札幌」、「札幌市」の順）。
 * 無ければ、町の名前を外して、その都道府県（分かるとき）か全国が対象のもの。個人・子育て世帯の支援を聞いていて、ほかの話題が無いとき（「名古屋の子育て支援は？」）と、
 * 名前のものが無く、都道府県もほかの話題も無いとき（「うちの市の補助金は？」）は、補助金ではなく制度の一覧で答えるので null
 */
function cityGrants(q: string, topic: string, city: string, aud: AudId, ctx: ChatContext): GrantsFound | null {
  const more = topicParts(topic).filter(w => !townIn(`${w}の`) && !prefOf(w));
  if (!more.length && (aud === 'person' || aud === 'family')) return null;
  const pref = prefSaid(q);
  let last: GrantsFound | null = null;
  for (const words of [[topic], [city, ...more], [pref, ...more]]) {
    const seek = words.filter(Boolean).join(' ');
    const f = seek && seek !== ANY_TOWN ? findGrants(seek, ctx) : null;
    if (f?.list.length) return f;
    last = f ?? last;
  }
  return more.length || pref ? last : null;
}

/** 命や暴力の相談先の答えに、お金にも困っていれば（「お金がなくて死にたい」）、使える制度のボタンを添える。家族を亡くしたときは、遺族年金などの公式ページも */
function ansUrgent(a: ChatReply, q: string, ctx: ChatContext): ChatReply {
  const ps = [...new Set(needsIn(q).flatMap(n => n.ids))].flatMap(id => ctx.model.programs.find(p => p.id === id) ?? []);
  if (!ps.length) {
    const none = absentIn(q);
    return none?.page ? { ...a, text: `${a.text}\n${none.say}は、このサイトの制度の一覧にはありません。${none.page.say}`, sources: [...(a.sources ?? []), { name: none.page.name, url: none.page.url }] } : a;
  }
  return {
    ...a,
    text: `${a.text}\nお金のことで使える制度は、下のボタンで見られます。`,
    actions: [...ps.map(openProgram), ...(a.actions ?? [])]
  };
}

/** 写真で脅されている（threat）と話しているのが、子どもらしい（「クラスの人にまわすって」「お年玉ぜんぶあげたら」） */
const YOUNG_RE = /クラス|学校|部活|お年玉|おこづかい|お小遣い|[小中高][1-6１-６一二三](?![0-9])|塾|親にばれ|お母さんに/;

/** 「助けて」とだけ言われたとき：お金のことか、いまの気持ちや命のことかが分からないので、電話で相談できる所を先に */
const SOS = `つらい気持ちのときは、${HELPLINES.life.lines[0]!.name}（${HELPLINES.life.lines[0]!.tel}。24時間、無料）で話を聞いてもらえます。${HELPLINES.life.more[0]!}`;
/** つらそうだと読めるだけのとき、使える制度や窓口の答えのあとに添える（どんな悩みでも話せる電話） */
const SOFT_SOS = talkLine('つらい気持ちのときは');
const SCHOOL_SOS = `学校のことでつらいときは、${HELPLINES.school.lines[0]!.name}（${HELPLINES.school.lines[0]!.tel}）で、24時間、無料で話を聞いてもらえます。`;
/** どの相談先かは読めないとき（withAside） */
const ASIDE_SOS = `${talkLine('つらいことや、こわいことがあるときは')}いま危ないときは、110番（警察）か119番（救急）に電話してください。`;
/** どんなときのことかを言わずに、使えるお金や助けを聞かれたとき */
const ansWhich = (sos = false): ChatReply => ({
  text: `${sos ? `${SOS}\nお金のことなら、` : ''}どんなときのことかを入れると、そのときに使える制度を答えます。たとえば「仕事を辞めた」「家賃が払えない」「子どもが生まれる」「お店を始めたい」のように入れてください。\nマイページで立場や家族のことを入れると、合う制度をまとめて見られます。`,
  ...(sos ? { sources: [HELPLINES.life.pages[0]!] } : {}),
  actions: [
    { label: '個人の制度を表示', run: { kind: 'programs', aud: 'person' } },
    { label: '「制度をさがす」を表示', run: { kind: 'programs', aud: 'all' } },
    { label: 'マイページを開く', run: { kind: 'view', view: 'me' } }
  ]
});

/**
 * 府省の名前を言った質問の答え（見分けは chat/office.ts）。答えにするものがデータに無ければ null（いつもの規則で答えるか、さがす）
 *   ・制度：担当がその府省の制度を、締切の近い順に。無ければ、そう言う
 *   ・動き：その府省の動きを、新しいものから（定例の発表は、ほかの一覧と同じく入れない）。無ければ、そう言う
 *   ・予算・事業：行政事業レビューの事業の数と当初予算の合計、大きい事業。府省の予算の全体の額は、データに無いので、そう言う
 *   ・どんな所か：載せているものの数と、新しい動き
 * 府省ではない機関（「JICA」「日銀」）は、その名前でさがす
 */
function ansOffice({ name, said, want, body }: OfficeAsk, ctx: ChatContext, hits: SiteHits, rs: RsReader): ChatReply | null {
  const { model, today } = ctx;
  if (body) return hits(said) ? ansSearch(said) : null;
  const search: ReplyAction = { label: searchLabel(name), run: { kind: 'search', query: name } };
  if (want === 'programs') {
    const list = byDeadline(model.programs.filter(p => underOf(name).some(x => p.by.includes(x))), today);
    const all: ReplyAction = { label: '「制度をさがす」を表示', run: { kind: 'programs', aud: 'all' } };
    if (!list.length) return { text: `${name}が担当の制度は、このサイトの制度の一覧にはありません。`, actions: hits(name) === false ? [all] : [search, all] };
    const shown = list.slice(0, LIST_MAX);
    return {
      text: [`${name}が担当の制度は、${list.length}件です（${stateCounts(list, today)}）。`, ...shown.map(p => `・${p.name}：${amtState(p, ctx)}`), ...moreLine(list.length - shown.length), PROGRAM_NOTE].join('\n'),
      actions: [search, all],
      sources: programLinks(shown)
    };
  }
  const news = model.visibleUpdates.filter(u => isOf(u.ministry, name));
  if (want === 'news' && news.length) {
    const shown = news.slice(0, 4);
    return { text: oldLead(ctx) + [`${name}の動きは、${news.length}件を載せています。新しいものから、次のとおりです。`, ...shown.map(u => updateRow(u, ctx))].join('\n'), actions: [search], sources: updateLinks(shown) };
  }
  const index = rs.index();
  const projects: ReplyAction = { label: `「${VIEW_NAMES.projects}」を表示`, run: { kind: 'view', view: 'projects' } };
  // 一覧をまだ読んでいない・読めなかったとき：数や額は言わず、見られる所を言う
  if (!index) return { text: `${index === null ? '事業の一覧を読み込めませんでした。' : ''}府省ごとの事業と予算は、「${VIEW_NAMES.projects}」で見られます。`, actions: [projects, ...(news.length ? [search] : [])] };
  const m = index.ministries.find(x => tidyText(x.name).split(' ').at(-1) === name);
  const open: ReplyAction[] = m ? [{ label: `${name}の事業を表示`, run: { kind: 'projects', ministry: m.id } }] : [];
  // 動きを1件も載せていない府省（「公正取引委員会の発表は？」）は、そう言って、載せている事業を開くボタン
  if (want === 'news') return m ? { text: `${oldLead(ctx)}${name}の動きは、いまは載せていません。事業は、${m.projects.toLocaleString('ja-JP')}件を載せています。`, actions: open } : null;
  if (want === 'about') {
    if (!m && !news.length) return null;
    const shown = news.slice(0, 3);
    const old = oldOf(ctx);
    // 集めた日よりあとに、人が確かめて足した動き（法律・予算など）も並べるとき
    const later = shown.some(u => ctx.model.recordedAt(u) !== ctx.model.data.updates.generatedAt);
    const held = [m ? `事業${m.projects.toLocaleString('ja-JP')}件` : '', news.length ? `政策の動き${news.length}件` : ''].filter(Boolean).join('と、');
    return {
      text: [`${name}のことで、このサイトに載せているのは、${held}です。`, ...(shown.length ? [old ? `${old.day}までに集めた動き${later ? 'と、そのあとに確かめたおもな動き' : ''}を、新しいものから並べます。` : '新しい動きは、次のとおりです。', ...shown.map(u => updateRow(u, ctx))] : [])].join('\n'),
      actions: [...open, search],
      sources: updateLinks(shown)
    };
  }
  if (!m) return null;
  const big = index.projects.filter(p => p.m === m.id && p.b > 0).sort((a, b) => b.b - a.b).slice(0, 3);
  const both = m.general > 0 && m.special > 0 ? `（一般会計 ${fmtYen(m.general)}・特別会計 ${fmtYen(m.special)}）` : '';
  return {
    text: [
      `${name}の事業は、${m.projects.toLocaleString('ja-JP')}件を載せています。${fyLabel(index.sheetYear)}の当初予算は、合わせて${fmtYen(m.general + m.special)}です${both}。`,
      ...(big.length > 1 ? ['予算の大きいものから、次のとおりです。', ...big.map(p => `・${tidyText(p.n)}：${fmtYen(p.b)}`)] : []),
      `金額は、国の事業を点検する「行政事業レビュー」の対象の事業だけのものです。${name}の予算の全体の額は、載せていません。${m.special > 0 ? 'この額には特別会計の分も入れているので、一般会計だけの「お金の流れ」とは、くらべられません。' : ''}`
    ].join('\n'),
    action: open[0],
    ...(isHttps(index.source.url) ? { sources: [{ name: index.source.name, url: index.source.url }] } : {})
  };
}

/** 「中小企業の業務改善助成金は？」「NPO向けの休眠預金は？」：はじめに言っている、だれが使うかのことばを外す。名前は、そのあと */
function dropWho(q: string): string {
  const lead = /^([^、。\s]{1,12}?)(?:向け|(?:が|で|でも|も)使える|が対象)?の(?=.{3})/.exec(q);
  return lead && matchAud(lead[1]!) !== 'all' && !lead[1]!.includes('の') ? q.slice(lead[0].length) : q;
}

/** 制度の名前の終わりに続く、たずねることば（「はまだ申し込める」「の締切はいつ」「について教えて」） */
const NAME_TAIL = /(?:は|って|とは|の|に|を|が)?(?:まだ|いま|今|いつ|どう|何|なに|申し?込|応募|受付|受け付け|締め?切|〆切|しめきり|について|教えて|おしえて|説明|知りたい).*$/;

/**
 * 名前の終わりのかっこの中の、加入先・窓口（「傷病手当金（健康保険）」「…支援資金（日本政策金融公庫）」）。
 * 「健康保険証をなくした」「公庫の教育ローンは？」のように、ここだけが重なっても、その制度のことではない
 */
const HOST_RE = /（([^（）]*(?:保険|公庫))）$/;
/** 窓口の公庫の名前（「日本政策金融公庫で借りられる？」「公庫の融資は？」） */
const LENDER_RE = /(?:(?:日本)?政策金融)?公庫/;

/**
 * 質問が名前で指している制度（「持続化補助金はまだ申し込める？」→ 名前に「持続化補助金」のある制度）。
 * 似ているかは、ウォッチの案件の名前と同じ見方（chat/watch.ts の nameScorer：種類・対象のことばだけの重なりは数えない）で、3字以上。
 * いちばん似ているものを、同じ度合いのものはすべて（一般型と創業型など）
 */
function namedPrograms(q: string, ctx: ChatContext): Program[] {
  // 公庫の名前と、お金を借りることだけなら、公庫が窓口の制度（「公庫の教育ローンは？」「公庫の返済が苦しい」は、ちがう）
  if (LENDER_RE.test(q) && only(plain(q).replace(LENDER_RE, ''), '融資', '貸付', '貸し付け', 'お金', '資金', '制度', '(?:借|か)り(?:入れ(?:る|たい)?|たい|られ(?:る|ます)?|る|れる)', '使え', '受けられ', 'とは', 'どう(?:いう|なの|やって|すれば|したら)', '所', 'ところ', 'いい', 'たい', '新規', '開業', '創業', '起業', 'スタートアップ'))
    return ctx.model.programs.filter(p => HOST_RE.exec(p.name)?.[1]?.endsWith('公庫'));
  // 「2026年の動きは？」の年は、名前（「デジタル化・AI導入補助金2026」）の一部ではない。名前のほかの字で見分ける
  const body = dropWho(q)
    .replace(/[?？!！。\s]+$/, '')
    .replace(NAME_TAIL, '')
    .replace(/20\d\d/g, ' ')
    // 「特別児童扶養手当」は、「児童扶養手当」とは別の手当
    .replace(/特別児童扶養手当/g, ' ')
    // 「雇用保険料」「雇用保険に入るには」は、「雇用保険の基本手当」のことではない（「雇用保険に入っていた。いくらもらえる？」は、そのこと）
    .replace(/雇用保険(?:料|に入(?:って(?:い)?(?:な|ま?せん)|[りるれ])|の(?:加入|資格))/g, ' ')
    .trim();
  // 「地域の補助金をさがしたい」の「地域」、「補助金の規模は？」の「規模」、「支援金はいくら？」の「支援金」も、名前（「GX地域共創補助金」「小規模事業者持続化補助金」「高等学校等就学支援金」）の一部ではない
  if (body.length < 2 || /^(?:地域|地元|補助金|助成金|給付金)の/.test(body) || bareAid(body, ctx)) return [];
  const scoreOf = nameScorer(body);
  let best = 2;
  let out: Program[] = [];
  // 「持続化給付金」（前にあった、別の制度）は、「小規模事業者持続化補助金」のことではない。「業務改善給付金」は、いまある助成金の言いまちがいと読む
  const past = body.includes('持続化給付金');
  for (const p of ctx.model.programs) {
    if (past && p.name.includes('持続化補助金')) continue;
    const host = HOST_RE.exec(p.name)?.[1];
    const n = host ? nameScorer(body.replace(`${host}の`, ''))(p.name.replace(HOST_RE, '')) : scoreOf(p.name);
    if (n > best) {
      best = n;
      out = [p];
    } else if (n === best && out.length) out.push(p);
  }
  // 名前のすぐあとに助詞なしで続くとき（「児童手当いくらもらえるの」）は、名前がそのまま入っている制度
  return out.length ? out : ctx.model.programs.filter(p => q.replace(/特別児童扶養手当/g, ' ').includes(p.name));
}

/** 略した名前（「IT補助金」「求職者給付金」）で聞かれた制度を、どれのことかと言うことば。名前が近いだけなので、「にあたる」とは言わない */
const nearLine = ({ said, ps }: Side): string => `制度の一覧で、「${said}」に名前が近いのは、${ps.map(p => p.name).join('と')}です。`;

/** 呼び名 w を質問の中からさがす形。書き方のゆれ（「子供」「こども」「手当て」）と、字の間の「の」（「子どもの手当」「高校の授業料の無償化」）は、同じ呼び名 */
const SPELLED = new Map<string, RegExp>();
function spelled(w: string): RegExp {
  let re = SPELLED.get(w);
  if (!re) {
    const parts = [...w.matchAll(/子ども|子供|こども|手当て?|[\s\S]/gu)].map(([t]) =>
      /^(?:子ども|子供|こども)$/.test(t) ? '(?:子ども|子供|こども)' : t.startsWith('手当') ? '手当て?' : t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    );
    SPELLED.set(w, (re = new RegExp(parts.join('の?'), 'iu')));
  }
  return re;
}

/** 質問の中の、制度のほかの呼び方（制度のデータの aka。「子ども手当」「失業保険」「高校無償化」）。いちばん長く当たったもの。なければ null。said は打ったままのことば、loose は「の」を足した言い方（「子どもの手当」） */
function calledProgram(q: string, ctx: ChatContext): { p: Program; said: string; loose: boolean } | null {
  let out: { p: Program; said: string; loose: boolean } | null = null;
  for (const p of ctx.model.programs) {
    // 制度の名前そのものも言っていれば（「子ども手当と児童手当のちがいは？」）、名前のほうで答える
    if (q.includes(p.name)) return null;
    for (const w of p.aka ?? []) {
      const m = spelled(w).exec(q);
      if (!m) continue;
      const [said] = m;
      const at = m.index;
      // 長い語の一部（「特別子ども手当」「失業保険料」）は、その呼び名ではない。「私立高校の授業料」の「私立」と、「IT導入補助金2025」の年は、よい。
      // 「障害のある子どもの手当」は、児童手当のことではない（特別児童扶養手当など：chat/needs.ts の ABSENT）
      if (/障[害が]い?[のが](?:ある|有る)$/.test(q.slice(0, at))) continue;
      if ((at > 0 && WORD_CHAR.test(q[at - 1]!) && !/(?:[私公国県市都府]立|時|代)$/.test(q.slice(0, at))) || /^(?!20\d\d)[\p{Script=Han}\p{Script=Katakana}ーA-Za-z0-9Ａ-Ｚａ-ｚ０-９]/u.test(q.slice(at + said.length))) continue;
      if (!out || said.length > out.said.length) out = { p, said, loose: said.split('の').length > w.split('の').length };
    }
  }
  return out;
}

/** 「横浜市の子どもの手当は？」と聞かれたとき、その市区町村が独自に行うものの言い方。ほかの制度（失業保険など）は、市区町村のものと取りちがえないので言わない */
const ownKind = (said: string): string => (/手当/.test(said) ? '手当' : /授業料|無償化/.test(said) ? '授業料の支援' : '');

/** ほかの呼び方で言った制度が、どれのことか */
const calledLine = (p: Program, said: string): string => `「${said}」にあたる国の制度は、${p.name}です。`;

/**
 * ほかの呼び方・略した名前で言った制度の、予算・動き・法律などを聞かれたとき（「子ども手当の予算は？」「高校無償化の動きは？」）：
 * どの制度かを言い（lead）、その制度の名前でさがすボタン（回や型だけがちがう制度が2つ以上なら、それを外した名前で）
 */
function ansCalledMore(ps: readonly Program[], lead: string): ChatReply {
  const name = ps[0]!.name.replace(ps.length > 1 ? /（[^（）]*）|第\d+回/g : /（[^（）]*）$/, '');
  return {
    text: `${lead}制度の予算や動きは、決まった規則では答えられません。下のボタンで、サイトの中を「${name}」でさがせます。`,
    actions: [{ label: searchLabel(name), run: { kind: 'search', query: name } }, ...ps.map(openProgram)]
  };
}

/** ほかの呼び方で聞かれた制度：はじめに、どの制度のことかを言う。書類・申請のしかたを聞いていれば、提出先とそろえるもの（申請の準備と同じ） */
function ansCalled(p: Program, said: string, q: string, ctx: ChatContext): ChatReply {
  const town = ownKind(said) ? townIn(q) : '';
  const lead = town ? `${town}が独自に行う${ownKind(said)}は、このサイトには載せていません。国の制度の${p.name}は、次のとおりです。` : `${calledLine(p, said)}${nameSaid(p, said)}`;
  const a = ansOne(p, ctx, q);
  return { ...a, text: `${lead}\n${a.text}` };
}

/**
 * 2つ以上の制度をならべて聞かれたとき（見分けは chat/sides.ts。そうでなければ null）：どの制度も、対象・金額・いまの状態を同じ順に並べ、開くボタンを1つずつ
 * （画面は動かさない）。「どっちがいい？」には、このサイトでは決められないことと、くらべるところを先に。ほかの呼び方・前の名前で言った制度には、その名前のことを添える。
 * 一覧に見つからない名前は、見つからなかったと先に言って、当たるものがあれば、さがすボタン。予算や所得制限のように、並べる行に無いことを聞かれたら、
 * ならべて答えられないと先に。同じ制度の2つの名前（「子ども手当と児童手当のちがいは？」）なら、その制度の答え。
 * 「この制度と児童手当のちがいは？」の「この制度」は、開いている制度。お金の種類のちがい（「補助金と助成金のちがいは？」）は、説明を載せていないと言う
 */
function ansSides(q: string, ctx: ChatContext, hits: SiteHits): ChatReply | null {
  const kinds = kindsAsk(q);
  if (kinds) return { text: `「${kinds[0]}」と「${kinds[1]}」のちがいの説明は、このサイトには載せていません。制度ごとの対象と金額は、「制度をさがす」で見られます。`, actions: [FIND_ALL] };
  const asked = sidesAsk(q, ctx, openedProgram(ctx));
  if (!asked) return null;
  const { sides, want, topic } = asked;
  const ps = [...new Set(sides.flatMap(s => s.ps))];
  // 一覧に無い名前。載せている制度の名前の中にあることば（「雇用保険と失業保険のちがいは？」の「雇用保険」）は、入れない
  const gone = sides.filter(s => !s.ps.length && !ps.some(p => p.name.includes(s.said))).map(s => s.said);
  const [one] = ps;
  /** その制度を言ったことばが、ほかの呼び方なら、そのことば */
  const alias = (p: Program): string | undefined => sides.find(s => s.ps.includes(p) && p.aka?.some(w => spelled(w).test(s.said)))?.said;
  if (one && ps.length === 1 && !gone.length) {
    const said = alias(one);
    return said ? ansCalled(one, said, q, ctx) : null;
  }
  if (want === 'papers') return ansPapersOf(ps, q, ctx.today);
  const noteOf = (p: Program): string => {
    const said = alias(p);
    return sides.map(s => (s.ps.includes(p) ? nameSaid(p, s.said) : '')).find(Boolean) ?? (said ? `「${said}」にあたる国の制度です。` : '');
  };
  const found = gone.filter(w => hits(w) !== false);
  return {
    text: [
      ...(want === 'best' ? [`${new Set(sides.map(s => s.ps.map(p => p.id).join() || s.said)).size > 2 ? 'どれ' : 'どちら'}がいいかは、このサイトでは決められません。対象にあたるか、いま申し込めるか、いくら出るかをくらべてください。`] : []),
      ...(want === 'both' ? ['いっしょに使えるかどうかは、制度ごとの条件で決まります。下のボタンで開く制度の条件と、それぞれの窓口で確かめてください。'] : []),
      ...(gone.length
        ? [`${gone.map(w => `「${w}」`).join('')}という名前の制度は、このサイトの制度の一覧には見つかりませんでした。見つかった制度は、次のとおりです。`]
        : want === 'compare'
          ? [`${topic ? `${topic === MORE ? topic : `「${topic}」`}のことは、ならべて答えられません。` : ''}${EACH_LINE}`]
          : []),
      ...ps.flatMap(p => eachRow(p, ctx.today, noteOf(p))),
      SEE_MORE
    ].join('\n'),
    actions: [...ps.map(openProgram), ...found.map((w): ReplyAction => ({ label: searchLabel(w), run: { kind: 'search', query: w } }))],
    sources: programLinks(ps)
  };
}

/**
 * 名前で聞かれた制度が2つ以上のとき（「持続化補助金はいくら出る？」の、創業型と一般型）：2つの名前をならべて聞かれたとき（ansSides）と同じ行と、
 * 開くボタン。書類・提出先を聞いていれば、1つずつ聞く聞き方（ansPapersOf）。受付のことを聞いているときは、受付の文だけを答える（ansProgramStates）
 */
function ansSeveral(ps: readonly Program[], q: string, ctx: ChatContext): ChatReply {
  if (applyAsk(q)) return ansPapersOf(ps, q, ctx.today);
  return { text: [`名前の合う制度は、${ps.length}件あります。${EACH_LINE}`, ...ps.flatMap(p => eachRow(p, ctx.today)), SEE_MORE].join('\n'), actions: ps.map(openProgram), sources: programLinks(ps) };
}

const EACH_LINE = '対象・金額・いまの状態は、それぞれ次のとおりです。';

/** 制度をならべた答えの、1つの制度の行。note は、名前のことで添えること（「…にあたる国の制度です。」） */
function eachRow(p: Program, today: string, note = ''): string[] {
  // 「だれのため」の文に「金額は、子ども1人の場合」とある制度は、それを金額のほうに添える
  const [, who = rowWho(p), of = ''] = /^(.*)。金額は、(.+)$/.exec(rowWho(p)) ?? [];
  return [`・${p.name}`, ...(note ? [`　${note}`] : []), `　対象：${who}`, `　金額：${rowAmt(p)}${of ? `（${of}）` : ''}`, `　いまの状態：${programStateText(p, today)}`];
}

/** 2つ以上の制度の、提出先・そろえる書類を聞かれたとき：1つずつ聞く聞き方と、それぞれの受付の状態（終わった回のために、そろえさせない）、開くボタン */
function ansPapersOf(ps: readonly Program[], q: string, today: string): ChatReply {
  return { text: [askOne(ps, q), ...ps.map(p => stateRow(p, today))].join('\n'), actions: ps.map(openProgram), sources: programLinks(ps) };
}

/** 制度を1つに決めずに、提出先・そろえる書類・問い合わせ先を聞かれたときの、聞き方の案内 */
const askOne = (ps: readonly Program[], q: string): string =>
  TEL_RE.test(q) ? '問い合わせや相談の窓口は、制度ごとにちがいます。電話番号などは載せていないので、それぞれの公式ページで確かめてください。' : `提出先とそろえる書類は、制度ごとにちがいます。「${(ps.find(p => p.apply) ?? ps[0]!).name}の必要な書類は？」のように、1つずつ聞いてください。`;

/** そろえる書類を聞いているか（「必要な書類は？」「申請書はどこ？」。対象の条件を聞いているときは、ちがう） */
const papersAsk = (q: string): boolean => /書類|必要なもの|持ち物|そろえ|申請書|申し?込み?書|用紙/.test(q) && !condOnly(q);
/** 申請を出す先を聞いていることば（「どこに申し込めばいい？」「提出先は？」） */
const PLACE_RE = /どこ(?:に|で|へ)は?(?:申請|申し?込|提出|出[しすせ]|だ[しすせ]|届|手続|請求|相談|聞[けくい]|きけ|問い?合|連絡|電話|行[けくっ]|いけ|もらえ|もらう|受け)|(?:申請|申し?込み?|提出|届け?出|手続き?|請求|相談|問い?合わ?せ|連絡|受付)(?:する)?(?:先|の?窓口|の?場所|(?:の|所)?(?:は|って|が)どこ)/;
/** どこへ・どうやって申請するか（「どこに申請する？」「申請方法は？」「窓口はどこ？」「どうすればもらえる？」「オンラインで申請できる？」） */
const WHERE_RE = new RegExp(
  `${PLACE_RE.source}|(?:申請|申し?込み?|提出|届け?出|請求|相談|問い?合わ?せ|連絡|受付)(?:する)?(?:の?方法|の?(?:仕方|しかた|やり方|流れ))|手順|相談(?:は|を)?(?:どこ|し(?:たい|て|よう)|する)|窓口|手続き?(?![\\p{Script=Han}])|` +
    '(?:電子|オンライン|ネット)で?の?(?:申請|申し?込)|(?:どうやって|どうすれば|どうしたら)(?:申請|申し?込|手続|請求|もら|受け(?:取|られ)|いい|よい)',
  'u'
);
/** 提出先・そろえる書類で答える質問か。日・額・条件を聞いているとき（「手続きはいつまで？」）は、制度の説明のほう */
const applyAsk = (q: string): boolean => papersAsk(q) || (WHERE_RE.test(q) && !/いつ|いくら|金額|何円|期限|締め?切/.test(q) && !condOnly(q));
/** 問い合わせ先・相談先を聞いているか */
const TEL_RE = /問い?合(?:わ)?せ|連絡先|電話|相談(?!したら|しても|に(?:行|い)ったら)|(?:どこ|だれ|誰)に(?:聞|きけ|連絡)/;
/** 申請書そのもの（用紙）を聞いているか（「申請書はどこでもらえる？」「申請書をダウンロードしたい」。「申請書はどこに送る？」は、提出先のこと） */
const FORM_RE = /(?:申請書|申し?込み?書|用紙|様式)(?:類)?(?:は|を|が|の)?.*(?:どこ(?:で|から|に(?:あ|置|載)|[?？。]*$)|もら|貰|ダウンロード|ほし|欲し|入手|手に入|印刷)|(?:ダウンロード|入手|印刷).*(?:申請書|申し?込み?書|用紙|様式)/;

/** 聞かれたことと、それが書いてある条件の文（「児童手当が別居中の夫の口座に…」「3人きょうだいの兄が就職したら、授業料の無償は終わる？」） */
const CRITERIA_SAID: readonly (readonly [RegExp, RegExp])[] = [
  [/別居/, /別居/],
  [/(?:[3３三]人|多子).{0,12}(?:就職|卒業|扶養|外れ|はずれ|終わ)|(?:就職|卒業|扶養).{0,24}(?:[3３三]人|多子|きょうだい|兄弟)/, /多子世帯/]
];

/**
 * 制度1つの答え：提出先・そろえる書類を聞いていれば（apply は、そう読んでよいと分かっているとき）申請の準備と同じことを、ほかは制度の説明を。
 * 問い合わせ先を聞いていれば、電話番号は載せていないことと担当を先に。買いたいものを言っていて（「IT導入補助金でパソコンは買える？」）、
 * 制度の説明にそのもののことが書いてあれば、その文を先に
 */
function ansOne(p: Program, ctx: ChatContext, q: string, apply = false): ChatReply {
  if (taxedAsk(q)) return { ...ansTaxed(p), actions: [openProgram(p)] };
  const full = p.apply && (applyAsk(q) || (apply && !condOnly(q))) ? ansApply(p, ctx, q) : ansProgram(p, ctx, q);
  const thing = thingIn(q);
  // だれが対象かの文（who）は、答えのはじめにある。そこに書いてあるもの（「ソフト」）なら、もう言わない
  const told = thing && !saysThing(p.who, thing) ? thingSaid(p, thing) : null;
  const rule = CRITERIA_SAID.find(([asked]) => asked.test(q))?.[1];
  const line = rule && p.criteria?.find(c => rule.test(c));
  const said = line ? { ...full, text: `条件には、「${line.replace(/。$/, '')}」とあります。\n${full.text}` } : full;
  const a = told ? { ...said, text: `「${thing}」のことは、次のように書かれています：${told}\n${said.text}` } : said;
  if (TEL_RE.test(q)) return { ...a, text: `問い合わせ先の電話番号などは、載せていません。公式ページで確かめてください（担当：${p.by}）。\n${a.text}` };
  // 提出先や書類がデータに無い制度（4件）：担当の府省を、出す所と読みちがえないように、先に言う
  return !p.apply && applyAsk(q) ? { ...a, text: `${p.name}の提出先と、そろえる書類は、載せていません。申請のしかたは、公式ページで確かめてください。\n${a.text}` } : a;
}

/** 受け取ったお金に税金がかかるか・申告がいるかを聞かれたとき。載せていないので、制度の公式ページと、国税庁のページへ */
function ansTaxed(x: Program | JGrant): ChatReply {
  const [name, links] = 'title' in x ? [x.title, grantLinks([x])] : [x.name, programLinks([x])];
  return {
    text: `受け取ったお金に税金がかかるか、申告がいるかは、載せていません。「${name}」の公式ページか、国税庁のページで確かめてください。`,
    sources: [...(links ?? []), { name: TAX.name, url: TAX.url }]
  };
}

/** 制度の対象・確かめること・条件・金額の説明のうち、もの thing のことを書いている文。なければ null */
const thingSaid = (p: Program, thing: string): string | null => [p.who, ...(p.confirm ?? []), ...(p.criteria ?? []), p.amtNote].map(x => saysThing(x, thing)).find(Boolean) ?? null;

/**
 * 買いたいものを言って補助金を聞かれたとき（「レジを買いたい。補助金はある？」「機械を買う補助金は？」）。制度の対象・条件・確かめることの文に、
 * そのことばがあれば、その文を先に。なければ、無いと言う。そのあとに、いま受け付けている制度（立場を言っていなければ設定の立場、設定がなければ事業者）を締切といっしょに。
 * 受付中の補助金（Jグランツ）は、名前にそのことばがあるものの数（なければ、ぜんぶの数。都道府県を言っていれば（pref）、そこか全国が対象のものだけ）と一覧のボタン。
 * 画面は動かさない。立場が分からないとき（言っていない・設定していない）は、個人で買うときのことも言う
 */
function ansThing(thing: string, said: AudId, pref: string, ctx: ChatContext): ChatReply {
  const { model, state, today } = ctx;
  const own = state.pf.kind;
  const aud: AudId = said !== 'all' ? said : own || 'biz';
  const list = programsFor(model.programs, aud, today);
  const told = list.flatMap(p => {
    const t = thingSaid(p, thing);
    return t ? [{ p, t }] : [];
  });
  const live = told.filter(x => !isOver(x.p, today)).slice(0, 3);
  const over = told.filter(x => isOver(x.p, today));
  // 受付が終わった制度の説明でも、まだ終わっていない期間を言っている文は出す（通常枠が終わったあとの、レジの費用の類型。受付は3月31日まで）
  const still = over.filter(x => spanAhead(x.t, today));
  const rest = list.filter(p => statusWord(p, today) === '受付中' && !live.some(x => x.p === p));
  const line = (p: Program): string => `・${p.name}：${programState(p, ctx)}`;
  const jg = grantsNamed([thing], pref, ctx) ?? prefNote(pref, ctx) ?? jgrantsPart(ctx);
  // これから受付が始まるもの（「レジを買いたい」：1月15日からの、レジの費用の補助金）。引いた説明に、もうその日があれば、くり返さない
  const soon =
    aud === 'person' || aud === 'family'
      ? []
      : model.calendar.filter(c => calendarEnd(c) >= today && saysThing(`${c.title}。${c.note}`, thing) && ![...live, ...still].some(x => x.t.includes(dayText(c.date, today).replace(/（.*$/, ''))));
  const grantHit = [...thing].length > 3 || !/^[\p{Script=Katakana}ーA-Za-z]+$/u.test(thing) ? [...thing].length > 1 && heldHits(thing, ctx) : false;
  return {
    text: [
      ...(live.length
        ? [`${AUD[aud]}が対象の制度で、説明に「${thing}」のことが書かれているのは、次のとおりです。`, ...live.flatMap(x => [line(x.p), `　${x.t}`])]
        : over.length
          ? [`説明に「${thing}」のことが書かれている制度（${over.map(x => x.p.name).join('、')}）は、受付が終わっています。`, ...still.map(x => `　${x.t}`)]
          : [`${AUD[aud]}が対象の制度のうち、対象や条件の説明に「${thing}」と書かれたものはありません。`]),
      ...(rest.length
        ? [`${live.length ? 'ほかに、' : ''}${AUD[aud]}が対象で、いま受付中の制度は次のとおりです。${live.length ? '' : `「${thing}」が対象の費用に入るかは、公式ページで確かめてください。`}`, ...rest.map(line)]
        : live.length
          ? []
          : [`${AUD[aud]}が対象の、期間を決めて受け付ける制度で、いま受付中のものもありません。`]),
      ...soon.map(c => `これからの予定では、${calendarLine(c, today)}`),
      ...(jg ? [jg.line] : []),
      ...(said === 'all' && !own && homeThing(thing) ? [`個人が「${thing}」を買うときの制度は、このサイトの一覧にはありません。${ASK_CITY}`] : [])
    ].join('\n'),
    actions: [...(jg ? [jg.act] : []), { label: `${AUD[aud]}の制度を表示`, run: { kind: 'programs', aud } }, ...(grantHit ? [{ label: searchLabel(thing), run: { kind: 'search', query: thing } } as ReplyAction] : [])],
    sources: programLinks([...live.map(x => x.p), ...still.map(x => x.p), ...rest])
  };
}

/** 制度の答えの終わりの行 */
const PROGRAM_NOTE = '金額と条件は、公式ページで確かめた日の内容です。申請の前に、公式ページで最新の条件を確かめてください。';

/** 対象になる条件を聞いているか */
const COND_RE = /条件|対象|要件|受給資格|資格(?:は|が|に)/;
/**
 * 自分の場合にもらえるかを聞いているか（「3か月しか働いていないけど失業保険は出る？」「年収いくらまで？」「車を持っていたらだめ？」「パートでももらえる？」）。
 * 条件ということばが無くても、答えになるのは条件なので、いっしょに並べる
 */
const CASE_RE = /(?:年収|収入)(?!証明)|所得|貯金|(?<!休眠)預金|資産|[か箇ヶカ]月(?:しか|だけ|働)|(?:だめ|ダメ|駄目)(?:です|か|の|かな)*[?？。]*$|(?:て|で)も、?(?:いま|今)?(?:もらえ|貰え|使え|受けられ|受け取れ|出(?:る|ます)|対象|申請でき)/;
/** 条件だけを聞いていて、そろえる書類や出し方は聞いていないか（「申請できる条件は？」） */
const condOnly = (q: string): boolean => COND_RE.test(q) && !/書類|そろえ|提出|必要なもの/.test(q);

/**
 * その制度を「制度をさがす」で開くボタン。もう開いているとき・申請の準備の画面にいるときは、答えが届いても画面を動かさず、
 * 押したときだけ開く（読んでいる条件や、書いている下書きの前から、連れて行かない）
 */
function programAct(p: Program, ctx: ChatContext): Pick<ChatReply, 'action' | 'actions'> {
  const { view, arg } = ctx.state;
  const act: ReplyAction = { label: 'この制度を開く', run: { kind: 'program', id: p.id } };
  return view === 'apply' || (view === 'find' && arg === textArg(p.id)) ? { actions: [act] } : { action: act };
}

/** 名前で聞かれた制度の、きょうの受付の状態（「制度をさがす」で開いた中の「受付」と同じ statusLine の文）。公式ページを出典に */
function ansProgramStates(ps: readonly Program[], ctx: ChatContext): ChatReply {
  const [one] = ps;
  return {
    text: [...ps.map(p => stateRow(p, ctx.today)), PROGRAM_NOTE].join('\n'),
    ...(ps.length === 1 && one ? programAct(one, ctx) : { action: FIND_ALL }),
    sources: programLinks(ps)
  };
}

const FIND_ALL: ReplyAction = { label: '「制度をさがす」を表示', run: { kind: 'programs', aud: 'all' } };
/** 審査や採択のことを、どの補助金と言わずに聞かれたとき。採択の発表が動きの中にあれば、それも並べる */
function ansPicked(q: string, ctx: ChatContext): ChatReply {
  const seen = q.includes('採択') ? ctx.model.visibleUpdates.filter(u => u.type === 'grant' && u.title.includes('採択')) : [];
  const rows = seen.length ? [`「政策の動き」には、採択の発表が${seen.length}件あります。`, ...seen.slice(0, UPDATE_ROWS).map(u => updateRow(u, ctx))] : [];
  return {
    text: ['審査のしかたや、採択される割合は、このサイトには載せていません。それぞれの制度の公式ページや公募要領で確かめてください。', ...rows].join('\n'),
    actions: [...(rows.length ? [{ label: '政策の動きを表示', run: { kind: 'updates' as const, type: 'grant' as const, theme: 'all' as const } }] : []), FIND_ALL]
  };
}

/** 審査や結果を聞くことば（話題のことばから外す） */
const JUDGED_WORDS_RE = /審査|採択|結果|合否|選考|どうなった|確率|割合|倍率|基準|項目|観点|ポイント|しかた|仕方|流れ|[厳難]し[いく]|きびし[いく]|むずかし[いく]|甘[いく]/g;

/** 自分の申請の結果や審査のことを、どの制度と言わずに聞かれたとき（asks.ts の resultAsk）。採択と言っていて、採択の発表が動きの中にあれば、それも並べる */
function ansResult(q: string, ctx: ChatContext): ChatReply {
  const picked = /採択/.test(q) ? ansPicked(q, ctx) : null;
  const rows = picked?.text.split('\n').slice(1) ?? [];
  return {
    text: ['申請や審査の結果は、このサイトには届きません。結果の知らせ方や、かかる日数は、申請した制度の公式ページや窓口で確かめてください。', ...rows].join('\n'),
    actions: rows.length ? picked!.actions : [FIND_ALL]
  };
}

/**
 * 「いつ成立した？」と聞かれた予算の答え a に：まだ成立の前の段階なら（政府案・国会で審議中）、まだだと。成立したことを言っていなければ（「去年の予算」は、決算の案件しか記録が無い）、
 * その日を載せていないことを、先に
 */
const passedDay = (q: string, a: ChatReply | null): ChatReply | null => {
  if (!a || a.effects || !/いつ.*成立した|成立した.*いつ/.test(plain(q))) return a;
  const before = /^「[^」]*予算[^」]*」は、いま「(?:概算要求|編成|政府案|国会|[衆参]議院)(?![^」]*成立)[^」]*」の段階です/.test(a.text);
  if (!before && /成立|記録に?は?、?(?:ありません|まだ)/.test(a.text)) return a;
  return { ...a, text: `${before ? 'まだ成立していません。' : 'その予算が成立した日は、載せていません。'}\n${a.text}` };
};

/* ---------- このサイトの中心の質問と、ことばの意味（chat/basics.ts・chat/terms.ts） ---------- */

const FROM_ROWS = 'それぞれの公式ページは、一覧の各項目から開けます。';
/** 閣議で決まったこと：首相官邸の「閣議案件」と、人が書いた記録の「…を閣議決定」（同じ決定の、府省の発表は数えない） */
const byCabinet = (u: UpdateItem): boolean => u.sourceId === 'kakugi' || (u.sourceId === 'curated' && /閣議(?:決定|了解)/.test(u.title));
const CABINET_SAYS = '政府としての決定は、首相と大臣の会議（閣議）で決まります。';
/** 「どこで決まったか」を言わない質問に並べる件数（法律と閣議を、同じ数ずつ） */
const EACH_ROWS = 3;

/** 載せている記録が、聞かれた時期の途中から始まっているとき。数え落としがあることを言う */
const sinceLine = (first: string, past: Past | null, what: string, ctx: ChatContext): string[] =>
  past && past.from < first ? [`載せている${what}は、${dayText(first, ctx.today)}からの分です。それより前のものは、入っていません。`] : [];

/**
 * 決まったこと（「国会で何が決まった？」「政府は何を決めた？」「今週決まったことは？」）。of は話題のことば（「国会で消費税について何が決まった？」）：
 * 題か説明にそのことばがあるもの。1件も無ければ、分野のことば（「年金」）なら、その分野のもの。どちらでもなければ、国会や政府のことだと言っているか、
 * 予算の名前のときだけ、記録に無いと言う（ほかは、ほかの規則が答える）
 */
function ansDecided({ by, past, of, diet }: Extract<BasicAsk, { kind: 'decided' }>, ctx: ChatContext): ChatReply | null {
  // 時期を言っていて、成立した日の記録が無ければ、新しい法律を（その国会の本数や、おもなものではなく）
  if (by === 'diet' && !of) return past ? (ansLawTime({ past, promulgated: false, passed: false }, ctx) ?? ansUpdates(undefined, true, ctx, undefined, false)) : (ansLaws(ctx, diet) ?? ansUpdates(undefined, true, ctx));
  const { model, today } = ctx;
  const old = oldLead(ctx);
  const tax = /^(?:税|税金|税制|減税|増税)$/.test(of);
  const near = !tax && themeWord(of) === of ? matchTheme(of, ctx) : undefined;
  const words = of && !tax && of !== (near && model.themeName(near)) ? [of, ...otherSpellings(of)].map(normalizeText) : [];
  const says = (text: string): boolean => words.some(w => holdsWord(normalizeText(text), w));
  const decided = model.visibleUpdates.filter(u => isPassedLaw(u) || byCabinet(u));
  // そのことばがある決定が1件も無ければ、分野で
  const own = decided.some(u => says(`${u.title}　${u.summary}`));
  if (words.length && !own && !near && by === 'all' && !budgetNamesIn(of, model.budget).length) return null;
  const theme = own ? undefined : near;
  const fits = (x: { theme: ThemeId; type: string; title: string; summary?: string }): boolean =>
    own ? says(`${x.title}　${x.summary ?? ''}`) : tax ? x.type === 'tax' || /税/.test(x.title) : theme ? x.theme === theme : !of;
  const mine = decided.filter(fits);
  const calls = by === 'diet' ? [] : mine.filter(byCabinet);
  const laws = mine.filter(isPassedLaw);
  const rows = (us: readonly UpdateItem[]): string[] => us.map(u => updateRow(u, ctx));
  const inTime = (us: readonly UpdateItem[]): UpdateItem[] => us.filter(u => !past || (past.from <= u.date && u.date <= past.to));
  const reply = (lines: readonly string[]): ChatReply => ({ text: old + lines.join('\n'), action: { ...ALL_MOVES, run: { kind: 'updates', type: 'all', theme: theme ?? 'all' } }, source: FROM_ROWS });
  if (by === 'cabinet' && !of) {
    if (!calls.length) return null;
    const hit = inTime(calls);
    const first = calls.at(-1)!.date;
    if (!past) {
      const head = `${CABINET_SAYS}載せているのは、${dayText(first, today)}からの${calls.length}件です。${calls.length > UPDATE_ROWS ? `新しい${UPDATE_ROWS}件は、次のとおりです。` : ''}`;
      return reply([head, ...rows(calls.slice(0, UPDATE_ROWS)), ...(laws.length ? ['国会で決まった法律は、「国会で何が決まった？」と聞くと見られます。'] : [])]);
    }
    const none = past.to < first ? [] : ['いちばん新しいのは、次のとおりです。', ...rows(calls.slice(0, 1))];
    return reply([
      `${past.name}に閣議で決まったことは、${hit.length ? `${hit.length}件です。` : '記録にありません。'}`,
      ...(hit.length ? [...rows(hit.slice(0, UPDATE_ROWS)), ...moreLine(hit.length - UPDATE_ROWS)] : none),
      ...sinceLine(first, past, '閣議の記録', ctx)
    ]);
  }
  const lead = words.length && theme ? `「${of}」と書いてある決定は、記録にありません。` : '';
  const what = tax ? '税のことで、' : theme ? `${model.themeName(theme)}に関係することで、` : of ? `「${of}」のことで、` : '';
  // 時期を言っていれば、法律は、成立した日で（動きの日付は、公布のように、あとの知らせの日のことがある）
  const passed = past && lawsPassedIn(past, ctx);
  const l = passed
    ? passed
        .filter(x => fits(x.m))
        .map(x => {
          const u = x.m.updateIds.map(id => model.upById.get(id)).find(y => y?.date === x.date && isPassedLaw(y));
          return u ? updateRow(u, ctx) : `・${x.day} ${x.name}（法律・成立）`;
        })
    : rows(inTime(laws));
  // 閣議で公布を決めた条約などは、法律のほうに1度だけ
  const c = rows(inTime(calls.filter(u => !laws.includes(u))));
  // 国会の議案は、前の国会から引き継いだものも載るので、それだけが古い日のことがある。ほかの動きが、いつからかを言う
  const items = model.data.updates.items;
  const others = items.filter(u => !isBill(u));
  const since = sinceLine((others.length ? others : items).reduce((a, u) => (u.date < a ? u.date : a), today), past, '動き', ctx);
  const part = (name: string, us: readonly string[]): string[] =>
    us.length ? [`${name}${us.length > EACH_ROWS ? `（${past ? `${us.length}件のうち、` : ''}新しい${EACH_ROWS}件）` : ''}`, ...us.slice(0, EACH_ROWS)] : [];
  // 「何が決まった？」：法律は、暮らしに広くかかわるものから、何がどう変わるか
  const main = by === 'all' && !of && !past ? lawsSay(ctx, EACH_ROWS) : null;
  if (main) return reply([...main.lines, ...part('閣議で決まったこと', c)]);
  if (!l.length && !c.length) {
    const last = [...laws.slice(0, 1), ...calls.slice(0, 1)].sort((x, y) => (x.date < y.date ? 1 : -1));
    // 決まったことの記録が1つも無いとき：分野のことなら、その分野の動き。ほかのことばなら、記録に無いことと、さがすボタン
    if (!last.length && (theme || tax)) return ansUpdates(theme, false, ctx, tax ? 'tax' : undefined);
    if (!last.length) return of ? { text: `${old}${what}決まったことは、記録にありません。`, actions: [...(heldHits(of, ctx) ? [{ label: searchLabel(of), run: { kind: 'search' as const, query: of } }] : []), ALL_MOVES] } : null;
    return reply([`${what}${past ? `${past.name}に` : ''}決まったことは、記録にありません。`, 'いちばん新しいのは、次のとおりです。', ...rows(last.slice(0, 1)), ...since]);
  }
  const parts = [part(passed ? '成立した法律' : '成立・公布された法律', l), part('閣議で決まったこと', c)];
  return reply([`${lead}${what}${past ? `${past.name}に` : old ? 'その時点で新しく' : '最近'}決まったことです。`, ...(by === 'cabinet' ? parts.reverse() : parts).flat(), ...since]);
}

/** 文の中の日付（「2027年4月1日」「令和9年4月」）。年を書いたものだけ */
const datesIn = (text: string): string[] =>
  [...text.normalize('NFKC').matchAll(/(?:(\d{4})|令和(\d{1,2}))年(\d{1,2})月(?:(\d{1,2})日)?/g)].map(m => `${m[1] ?? 2018 + Number(m[2])}-${m[3]!.padStart(2, '0')}${m[4] ? `-${m[4].padStart(2, '0')}` : ''}`);
/** 題が「（年と月）から」と言っている日：「令和9年4月から変更します」。「令和8年5月23日から9月30日までの間の豪雨」は、そのあいだのこと（変わることではない） */
const fromSaid = (title: string): string[] =>
  (title.normalize('NFKC').match(/(?:\d{4}|令和\d{1,2})年\d{1,2}月(?:\d{1,2}日)?(?:\(.\))?から(?!.{0,16}まで)/g) ?? []).flatMap(datesIn);
/** もう決まった段階の名前（「決定」「開始」「成立」「執行」）。「閣議決定」は、案を決めただけのことがある */
const DONE_STEP = /^(?:決定|開始|成立|公布|施行|執行|決算)$/;
/**
 * 言われた時期（「4月から」「来年」。言っていなければ、きょうから先。始まる日が決まっていないものも）に、始まる・変わると書いてある記録。
 * 人が書いた「いつから」か、題に日付のあるものだけなので、そう断る
 */
function ansChanges(q: string, ctx: ChatContext): ChatReply | null {
  const { model, today } = ctx;
  const asked = turnsAsk(q);
  if (!asked) return null;
  if (asked === 'next') return ansNext([], ctx);
  if (asked === 'turned') return ansTurned(q, ctx);
  const ahead = asked === 'ahead';
  // 「来月」「今月」は、月の数字にして読む
  const month = (n: number): string => `${((Number(today.slice(5, 7)) + n - 1) % 12) + 1}月`;
  const span = ahead ? { from: today, to: '9999-12-31', on: false, said: 'これから' } : asked === 'soon' ? soonSaid(q, today) : spanSaid(q.replace(/再来月|来月|今月/g, w => month({ 再来月: 2, 来月: 1 }[w] ?? 0)), today);
  if (!span) return null;
  // 「4月から」は、その月のうち（その月に入ってから聞かれても）
  const [from, to] = [span.on ? span.from.slice(0, 7) : span.from, span.on ? `${span.from.slice(0, 7)}-31` : span.to];
  if (to < today) return null;
  // 日か週を言っていれば、日まで書いてある記録だけ
  const within = (d: string): boolean => (d.length === 7 ? asked !== 'soon' && from.slice(0, 7) <= d && d <= to.slice(0, 7) : (from.length === 7 ? `${from}-01` : from) <= d && d <= to);
  /** 1件ずつ：plan は、まだ決まっていないもの（政府や議員の案、意見を集めている案） */
  const hit = model.visibleUpdates.flatMap((u): { u: UpdateItem; id: string; plan: boolean; name: string; line: string; order: string }[] => {
    const at = placeOf(model, u, today);
    // 成立しなかった法案は、これから変わることではない
    if (at === 'stopped') return [];
    const sure = at === 'law' || at === 'done';
    // 何が・いくらから・いくらに・いつからを書いた記録（政策の動きのページと同じ）は、変わること1つずつ
    if (u.changes?.length) {
      // 記録が古くて、決まったかどうかが分からない案は、ページと同じく、案としても並べない
      if (at === 'unsure') return [];
      const plan = !sure;
      const own = u.changes.flatMap((c, i) => (startsIn(c.start, from.length === 7 ? `${from}-01` : from, to) || (ahead && c.start?.none) ? [{ c, i }] : []));
      return own.map(({ c, i }) => ({ u, id: rowKey(u, i), plan, name: c.name, line: `${changeSay(c)}（${startSay(c, today)}）`, order: startOrder(c.start, today) }));
    }
    const row = { u, id: u.id, plan: !sure && !!u.stage && u.type !== 'grant' && !DONE_STEP.test(u.stage.steps[u.stage.index] ?? ''), name: `${aiMark(aiTitle(u))}${u.title}`, order: '1' };
    if (u.qa?.when && datesIn(u.qa.when).some(within)) return [{ ...row, line: u.qa.when }];
    return fromSaid(u.title).some(within) ? [{ ...row, line: '' }] : [];
  });
  const only = `${ahead ? '中身を確かめた記録だけを見ています' : '日付まで書いてある記録だけを見ています'}。ほかにも変わることがあるかもしれません。`;
  const when = `${oldLead(ctx)}${span.said}${span.on || ahead ? '' : 'に'}変わること`;
  if (!hit.length) return ansNext([`${when}は、記録にありません。${only}`], ctx, to) ?? { text: `${when}は、記録にありません。${only}`, actions: [ALL_MOVES] };
  // 暮らしに広くかかわるものから（同じ重さなら、一覧の順）
  hit.sort((a, b) => b.u.importance - a.u.importance);
  const [all, plans] = [hit.filter(x => !x.plan), hit.filter(x => x.plan)];
  // 「これから何が変わる？」は、暮らしに広くかかわるもののうち、始まる日が近いもの（「政策の動き」のページの、はじめの行と同じ選び方）
  const first = ahead ? widest([...all].sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0)), UPDATE_ROWS, x => ({ weight: x.u.importance, day: x.order })) : [];
  const sure = [...first, ...all.filter(x => !first.includes(x))];
  const rows = (xs: typeof hit): string[] => [...xs.slice(0, UPDATE_ROWS).map(x => `・${x.name}${x.line && `：${x.line}`}`), ...moreLine(xs.length - UPDATE_ROWS)];
  // ボタンは、並べた順に、1つの動きは1回だけ。出典は、1件に1つずつ
  const shown = [...sure.slice(0, UPDATE_ROWS), ...plans.slice(0, UPDATE_ROWS)];
  const top = shown.filter((x, i) => shown.findIndex(y => y.u.id === x.u.id) === i);
  return {
    text: [
      `${when}で、決まっているのは、${sure.length ? `記録に${sure.length}件あります` : '記録にありません'}。${only}`,
      ...rows(sure),
      ...(plans.length ? [`まだ案のものは、${plans.length}件です。このとおりに決まると、変わります。`, ...rows(plans)] : [])
    ].join('\n'),
    actions: [...top.slice(0, 2).map((x): ReplyAction => ({ label: `「${x.name}」を開く`, run: { kind: 'update', id: x.id } })), ALL_MOVES],
    sources: firstLinks(shown.map(x => x.u))
  };
}

/** 「きょうから」「あしたから」「今週から」の時期（週は、月曜から日曜まで。今週は、きょうから） */
function soonSaid(q: string, today: string): SpanSaid {
  const at = (n: number): string => new Date(Date.parse(`${today}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const week = /([今来])週/.exec(q);
  if (week) {
    const left = 6 - ((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7);
    const [from, to] = week[1] === '今' ? [today, at(left)] : [at(left + 1), at(left + 7)];
    return { from, to, on: false, said: `${week[0]}（${dayText(from, today)}から${dayText(to, today)}まで）` };
  }
  const n = /あさって|明後日/.test(q) ? 2 : /あした|明日|あす/.test(q) ? 1 : 0;
  return { from: at(n), to: at(n), on: false, said: `${['きょう', 'あした', 'あさって'][n]!}（${dayText(at(n), today)}）` };
}

/** 決まったもの（成立した法律・予算）の、変わること1つずつ。ok は、いつから始まるもの（start）か */
const turnsOf = (ok: (c: Turn) => boolean, { model, today }: ChatContext): (ChangeRef & { c: Turn })[] =>
  model.visibleUpdates.flatMap(u => (u.changes?.length && /^(?:law|done)$/.test(placeOf(model, u, today)) ? u.changes.flatMap((c, i) => (ok(c) ? [{ u, i, c }] : [])) : []));
const turnRow = ({ c }: { c: Turn }, { today }: ChatContext): string => `・${c.name}：${changeSay(c)}（${startSay(c, today)}）`;
const turnActs = (rows: readonly ChangeRef[]): ReplyAction[] => [...rows.slice(0, 2).map((r): ReplyAction => ({ ...openChange(r), label: `「${r.u.changes![r.i]!.name}」を開く` })), ALL_MOVES];

/** 次に始まること（「次に始まるのは？」）：始まる日が決まっているものを、近い順に。同じ日なら、暮らしに広くかかわるものから。lead は、その前に言うことで、あれば、その時期の終わり（after）よりあとのもの。1つも無ければ null */
function ansNext(lead: readonly string[], ctx: ChatContext, after = ctx.today): ChatReply | null {
  const on = (c: Turn): string => (c.start && 'on' in c.start ? (c.start.on ?? '') : '');
  const all = turnsOf(c => on(c) > after, ctx).sort((a, b) => (on(a.c) < on(b.c) ? -1 : on(a.c) > on(b.c) ? 1 : b.u.importance - a.u.importance));
  if (!all.length) return null;
  const rows = all.slice(0, NEXT_ROWS);
  return {
    text: [...(lead.length ? lead : oldBills(ctx)), `${lead.length ? 'そのあとに' : 'これから'}始まることは、日が決まっているものでは、次のものがいちばん早いです。`, ...rows.map(r => turnRow(r, ctx)), ...moreLine(all.length - rows.length)].join('\n'),
    actions: turnActs(rows),
    sources: firstLinks(rows.map(r => r.u))
  };
}
const NEXT_ROWS = 5;

/** 過ぎた時期に始まったこと（「4月から何が変わった？」「最近始まったことは？」）：暮らしに広くかかわるものから。時期を読めなければ null */
function ansTurned(q: string, ctx: ChatContext): ChatReply | null {
  const { today } = ctx;
  const word = new RegExp(PAST).exec(plain(q))?.[0];
  // 「最近」は、3か月のあいだ
  const ago = new Date(Date.parse(`${today}T00:00:00Z`) - 92 * 864e5).toISOString().slice(0, 10);
  const span = word ? pastSpan(word, today) : { from: ago, to: today, name: `この3か月（${dayText(ago, today)}からきょうまで）` };
  if (!span) return null;
  const all = turnsOf(c => !!c.start && 'on' in c.start && startsIn(c.start, span.from || '0000-01-01', span.to), ctx).sort((a, b) => b.u.importance - a.u.importance);
  const first = firstDiet(ctx);
  const since = first && span.from < first ? [`載せている法律は、${dayText(first, today)}に始まった国会からのものです。それより前に決まったことは、入っていません。`] : [];
  const rows = all.slice(0, NEXT_ROWS);
  return {
    text: [...oldBills(ctx), `${span.name}に変わったことは、${all.length ? `記録に${all.length}件あります。` : '記録にありません。'}中身を確かめた記録だけを見ています。ほかにも変わったことがあるかもしれません。`, ...rows.map(r => turnRow(r, ctx)), ...moreLine(all.length - rows.length), ...since].join('\n'),
    actions: turnActs(rows),
    sources: firstLinks(rows.map(r => r.u))
  };
}

/** 法案の答え（bills.ts）が使う、ほかの答え */
const billHelp = (ctx: ChatContext, hits: SiteHits): BillHelp => ({ laws: () => ansUpdates(undefined, true, ctx), gone: () => ansGone(ctx), hits });

/**
 * 予算の案の、変わること（「来年度の予算で何が変わる？」「予算案のポイントは？」）：その年度の予算の、人が書いた動き。年度を言っていなければ、次の年度（まだ案が無ければ、いまの年度）。
 * 補正予算（extra）は、言われた回の、いちばん新しいもの。人が書いた動きが無い年度は、その予算の案件の答え。「いつから？」（from）には、いつからいつまでの予算かも（年をまたぐので、年も書く）。無ければ null
 */
function ansBudgetTurns({ year, extra, from }: { year: YearSaid | null; extra?: number; from?: boolean }, ctx: ChatContext): ChatReply | null {
  if (extra !== undefined) {
    const rows = budgetRows(ctx).filter(r => r.kind === '補正予算' && (!year || r.fy === year.fy) && (!extra || r.nth === extra));
    const u = rows.flatMap(r => r.m.updateIds.flatMap(id => ctx.model.upById.get(id) ?? [])).find(x => x.changes?.length);
    return u ? ansUpdate(u, ctx) : ansExtra({ nth: extra, year }, ctx);
  }
  const now = fyOf(ctx.today) ?? 0;
  const u = (year ? [year.fy] : [now + 1, now]).map(fy => draftBudget(fy, ctx)?.u).find(Boolean);
  if (u) return ansUpdate(u, ctx);
  const a = year && watchAnswer(`${fyLabel(year.fy)}の予算はどうなった？`, ctx);
  return a && from ? { ...a, text: `${yearName(year)}の予算は、${dayText(`${year.fy}-04-01`, '')}から、${dayText(`${year.fy + 1}-03-31`, '')}までの分です。\n${a.text}` } : a;
}

const inParen = (text: string | undefined): string => (text ? `（${text}）` : '');

/** 変わること（「政策の動き」のページの行1つ）が、どこまで決まったものか。分け方は、ページと同じ（lib/changes.ts の placeOf） */
const STANDING: Readonly<Record<Place, string>> = {
  law: '成立した法律',
  done: '成立した予算',
  stopped: '法律にならなかった案',
  bill: '国会に出ている案',
  plan: '政府の案',
  unsure: '政府の案だったもの。決まったかどうかは、この記録では分かりません'
};
const standing = (u: UpdateItem, ctx: ChatContext): string => STANDING[placeOf(ctx.model, u, ctx.today)];

/**
 * 変わること1つの説明。変わることが1つの動きなら、その動きの説明（ansUpdate）と同じ。いくつもある動き（税制改正の大綱）なら、聞かれた1つだけ：
 * 何に入っているか・いくらから、いくらに・何が変わる・だれに・いつから・続きの項目と、いまの段階
 */
function ansChange({ u, i }: ChangeRef, ctx: ChatContext): ChatReply {
  const a = ansUpdate(u, ctx);
  const c = u.changes![i]!;
  if (u.changes!.length < 2) return a;
  const qa = c.qa ?? u.qa;
  const at = placeOf(ctx.model, u, ctx.today);
  const word = stageOn(u, ctx);
  // 国会にまだ出していない案は、段階のことば（「閣議決定」）だけでは、もう決まったように読める
  const ahead = at === 'plan' && !!u.stage && u.stage.steps.indexOf('国会審議') > (movedOn(u, ctx)?.cur ?? u.stage.index);
  const whole = `（${aiMark(aiTitle(u))}${u.title}）`;
  const lines = [
    at === 'unsure' ? `「${c.name}」は、${STANDING.plan}${whole}に入っていました。決まったかどうかは、この記録では分かりません。` : `「${c.name}」は、${STANDING[at]}${whole}に入っています。`,
    toFace(c.to).kind === 'text' ? '' : `・いくら：${changeSay(c)}${inParen(c.note)}`,
    ...(qa ? [`・何が変わる：${qa.what}`, `・だれに関係：${qa.who ?? c.who ?? ''}`, `・いつから：${qa.when}`] : []),
    ...(c.more ?? []).flatMap(f => (f.list ? [`・${f.k}：`, ...f.list.map(x => `　${x.name}：${x.v}`)] : [`・${f.k}：${f.v ?? ''}`])),
    word && !(word === '公布' && qa) ? `${stageNow(word, `いまの段階は「${word}」です。`, ctx, u)}${ahead ? '国会で可決されると、決まります。' : ''}` : ''
  ];
  return { ...a, text: lines.filter(Boolean).join('\n'), action: openChange({ u, i }) };
}

const openChange = ({ u, i }: ChangeRef): ReplyAction => ({ label: 'この動きを開く', run: { kind: 'update', id: rowKey(u, i) } });

/** 1つの答えに並べる、変わることの数。これより多く当たることばは、何のことか決まらない。名前や呼び方に当たったとき（「減税は？」）は、5つまで並べて、残りは数だけ */
const CHANGE_ROWS = 3;
const NAMED_ROWS = 5;
/** 変わることの、短い答え：見出しの1文（changeLead）＋1つずつの行と、開くボタン */
interface ChangeList {
  text: string;
  actions: ReplyAction[];
  refs: ChangeRef[];
}
/** 変わること1つを、1行で。同じ名前の案がほかにもあれば（more）、その数も */
function changeRow([r, ...more]: readonly ChangeRef[], ctx: ChatContext): string {
  const c = r!.u.changes![r!.i]!;
  const at = placeOf(ctx.model, r!.u, ctx.today);
  const from = at === 'stopped' || at === 'unsure' ? '' : startWords(c, ctx.today);
  return `・${c.name}：${changeSay(c)}${c.note ? `。${c.note}` : ''}（${standing(r!.u, ctx)}${more.length ? `が${more.length + 1}つ` : ''}${from && `。${from}`}）`;
}
/** いくつも並べたときの、その行を開くボタン */
const openNamed = (r: ChangeRef): ReplyAction => ({ ...openChange(r), label: `「${r.u.changes![r.i]!.name}」を開く` });
/** 変わることの行の、前に言う1文。名前や呼び方に当たったとき（main）だけ、「…のこと」と言う。説明のどこかに書いてあるだけなら、そのとおりに */
const changeLead = (words: readonly string[], main: boolean): string => {
  const said = words.map(w => `「${w}」`).join('');
  if (main) return `${said}のことは、次の動きの説明にあります。`;
  return words.length > 1 ? `${said}の${words.length === 2 ? '両方' : 'すべて'}が出てくるのは、次の動きの説明です。` : `${said}ということばは、次の動きの説明に出てきます。`;
};
/**
 * 変わることを1行ずつ：「・電気自動車の重量税：年3,000円から9,400円を上乗せ。車の重さで決まります（政府の案。2028年5月1日から）」。同じ名前の案
 * （衆議院と参議院に出た、同じことの案）は、1行にまとめる。多くて並べられなければ、法律にならなかった案を除く。それでも多いときは、名前や呼び方に当たったもの（main）なら、
 * これから始まるものを先に、並べられる数まで（cut）。無ければ・説明に出てくるだけのことばが多すぎて、何のことか決まらなければ、null
 */
function changeList(words: readonly string[], refs: readonly ChangeRef[], main: boolean, ctx: ChatContext, q = '', cut = main): ChangeList | null {
  const same = new Map<string, ChangeRef[]>();
  for (const r of main ? refs : changesMain(words, refs, ctx.model.visibleUpdates)) {
    const key = `${r.u.changes![r.i]!.name}\n${standing(r.u, ctx)}`;
    same.set(key, [...(same.get(key) ?? []), r]);
  }
  const all = [...same.values()];
  const max = main ? NAMED_ROWS : CHANGE_ROWS;
  const live = all.length > max ? all.filter(([r]) => placeOf(ctx.model, r!.u, ctx.today) !== 'stopped') : all;
  if (!live.length || (live.length > max && !cut)) return null;
  // 名前か呼び方に、そのことばのあるものを先に。その中では、これから始まるものを先に
  const order = ([r]: ChangeRef[]): string => {
    const c = r!.u.changes![r!.i]!;
    return `${words.some(w => [c.name, ...(c.aka ?? [])].some(s => s.includes(w))) ? 0 : 1}${startOrder(c.start, ctx.today)}`;
  };
  const rows = live.length > max ? live.sort((a, b) => (order(a) < order(b) ? -1 : order(a) > order(b) ? 1 : b[0]!.u.importance - a[0]!.u.importance)).slice(0, max) : live;
  return {
    text: [changeLead(words, main), ...rows.map(r => changeRow(r, ctx)), ...moreLine(live.length - rows.length), ...(rows.length === 1 && FOR_WHOM_RE.test(q) ? forWhom(rows[0]![0]!, ctx) : [])].join('\n'),
    actions: rows.slice(0, CHANGE_ROWS).map(([r]) => (rows.length > 1 ? openNamed(r!) : openChange(r!))),
    refs: rows.map(r => r[0]!)
  };
}
/** 自分も対象か・だれが対象かを聞いていること（「ベビーシッターの控除はだれが使える？」） */
const FOR_WHOM_RE = /だれ|誰|対象|条件(?!(?:が|は|も)?(?:変|厳|緩|ゆる|きび))|使え|もらえ|受け(?:取|ら)/;
/** その変わることの「だれに関係」の行。成立しなかった案には、出さない */
const forWhom = ({ u, i }: ChangeRef, ctx: ChatContext): string[] => {
  const who = placeOf(ctx.model, u, ctx.today) === 'stopped' ? undefined : (u.changes![i]!.qa ?? u.qa)?.who;
  return who ? [`・だれに関係：${who}`] : [];
};
/** 変わることの短い答えに、ほかの答え（a）のボタンと出典を足す */
const withChanges = ({ text, actions, refs }: ChangeList, a: ChatReply): ChatReply => ({
  ...a,
  text,
  actions: [...actions, ...(a.actions ?? [])],
  sources: [...(updateLinks(refs.map(r => r.u)) ?? []), ...(a.sources ?? [])]
});

/** 「…たら教えて」（ウォッチの待ち受け） */
const TELL_LATER_RE = /(?:たら|とき(?!の)(?:は|に)?|次第)、?.{0,12}(?:教え|おしえ|知らせ|しらせ|通知|メール)/;
/** 前のことを聞いていることば */
const PAST_SAY_RE = /だった|でした|昔|以前|過去|頃|(?<!と)ころ[はのに]|去年|昨年/;
/** 受け取れる制度をさがしている聞き方 */
const GET_RE = new RegExp(`${PROGRAM_RE.source}|手当|もら[えいうっ]|受け(?:取|と|られ)`);

/** なくした・盗まれたと言っていること（「パスポートをなくした」）。変わることではなく、いま困っていること。「所得の制限をなくした」は、ちがう */
const LOST_RE = /(?:パスポート|旅券|通帳|カード|証|手帳|遺言書?|書類|切手)(?:を|が|も)?.{0,4}(?:なくし|無くし|失くし|紛失|落とし|盗まれ|忘れ|壊れ|破れ)/;
/** 質問が言っている変わること。ウォッチの頼み・前のこと・困りごとの話・ほかの年のことなら null */
function changeIn(q: string, ctx: ChatContext): ChangeHit | null {
  if (q.includes('「') || LOST_RE.test(q) || asksToWatch(q) || TELL_LATER_RE.test(q) || PAST_SAY_RE.test(q) || askedAgo(q, ctx)) return null;
  const hit = changeSaid(q, ctx.model.visibleUpdates);
  return hit && !notThatYear(q, hit, ctx) ? hit : null;
}
/** その変わることとは、別の年のことを言っているか（「2025年の税制改正は？」に、2026年度の改正）：言った年が、書いてあることの中にも、始まる時期にも無い */
function notThatYear(q: string, { u, i }: ChangeRef, ctx: ChatContext): boolean {
  const c = u.changes![i]!;
  const text = normalizeText([u.title, u.summary, u.qa?.when ?? '', ...changeTexts(c)].join('\n'));
  return yearsSaid(q, ctx.today).some(({ fy }) => !startsIn(c.start, `${fy}-01-01`, `${fy + 1}-03-31`) && !text.includes(`${fy}年`) && !text.includes(`${fyLabel(fy).replace('年度', '年')}`));
}

/** いまの値段を聞くことば（「無料？」）。「無償化」「無料になる」は、変わること */
const PRICE_ASK_RE = /(?:無料|無償|タダ|ただ)(?!化|に(?:な|す))/g;
/** いまの制度の説明が答えになることば（「いつまで？」「何歳まで？」） */
const TERM_ASK_RE = /いつまで|何[歳才]/g;
/**
 * 変わることの名前や呼び方に当たっても、制度のことを聞いている質問か：制度の名前（「出産育児一時金はいつから？」）か、ふだんの呼び名（「高校無償化の所得制限は？」）を
 * 言っていて、そのことばのほかに、変わることを聞いていない。「いつから？」は、名前そのものなら制度のこと、呼び名なら変わることのほう（「高校無償化はいつから？」）
 */
function onProgramOnly(q: string, hit: ChangeHit, ctx: ChatContext): boolean {
  const own = ctx.model.programs.find(p => q.includes(p.name));
  const called = own ? null : calledProgram(q, ctx);
  const p = own ?? called?.p ?? namedPrograms(q, ctx)[0];
  const same = !!p && hit.words.every(w => [p.name, ...(p.aka ?? []), called?.said ?? ''].some(n => normalizeText(n).includes(w)));
  // 呼び方が制度と同じもの（「高校無償化」とも呼ぶ、高校の授業料の支援）は、ほかの呼び方で言われても（「私立高校の授業料は？」）、その制度のこと
  const { name, aka = [] } = hit.u.changes![hit.i]!;
  if (!same && !ctx.model.programs.some(x => [x.name, ...(x.aka ?? [])].some(n => n === name || aka.includes(n)))) return false;
  const rest = q.replace(own?.name ?? called?.said ?? '', '　').replace(PRICE_ASK_RE, '　').replace(TERM_ASK_RE, '　');
  return !turnIn(own ? rest.replace(/いつから|(?:始|はじ)ま/g, '　') : rest);
}
/** 開いている制度の説明に、そのことばがあるか（就学支援金を開いて「通信制高校は？」）。はじめの3字で見る */
function inOpened({ words }: ChangeHit, ctx: ChatContext): boolean {
  const p = openedProgram(ctx);
  const says = p ? normalizeText(JSON.stringify(p)) : '';
  return words.some(w => w.length > 2 && says.includes(w.slice(0, 3)));
}
/** その変わることの主題が、予算の項目の名前（「地方交付税交付金」）でもあるか */
const inBudgetName = (q: string, { about }: ChangeHit, ctx: ChatContext): boolean => {
  const names = budgetNamesIn(q, ctx.model.budget).map(n => q.slice(n.at, n.at + n.len));
  return about.length > 0 && about.every(w => names.some(n => normalizeText(n).includes(w)));
};
/** 国の借金の名前（「赤字国債」「特例公債」）で、額のことを聞いているか（「いくら？」「増える？」）。出せる期間を決める法律ではなく、お金の流れの「国債（借金）」の額が答え */
const bondAmount = (q: string, { about, whole }: ChangeHit): boolean => about.length > 0 && about.every(w => /(?:国債|公債)$/.test(w)) && ((!whole && !turnIn(q)) || /増え|増や|減[るらりっ]|いくら|額|何兆/.test(q));
/** してよいか・できるか・しなければならないかを聞いていることば（「子どもの個人情報は親の同意がいる？」「遺言はスマホで作っていい？」「学生でも受けられる？」）。2つ以上のことばで言っていれば、変わること・決まったことを聞くのと、同じに扱う（3つ以上なら、聞き方によらない） */
const RULE_ASK_RE = /違法|合法|禁止|義務|許可|同意|逮捕|捕ま|[罪罰]|(?:が|は)(?:要る|いる|必要)|(?:し|って|んで|て)(?:も)?(?:いい|よい|良い|だめ|ダメ)|かか[るり]|受けられ|入れる|なれる|できる(?!だけ)/;
/** 申請や手続きのしかたを聞くことば */
const HOW_TO_RE = /申請|申し?込|手続|(?:や|取|と|作|つく|始|はじ)り?め?(?:方|かた)|しかた|仕方|方法|(?:取|と|作|つく)りたい|必要な(?:もの|書類)|持ち物|どこで/;

/** 変わることの名前のほかに、そのことを聞くことばしか無いか（「出国税は？」「旧姓の使用の条件は？」）。「介護保険証をなくした」は、ちがう */
const plainlyAsks = (q: string, { words }: ChangeHit): boolean =>
  only(words.reduce((s, w) => s.replace(plain(w), ''), plain(normalizeText(q))), '条件', '対象者?', 'だれ', '誰', '基準', '内容', '中身', '概要', '詳細', '詳しく', 'くわしく', 'いくら', '金額', '額', 'とは', '意味', '制度', 'こと', 'について', 'どう(?:いう)?');

/**
 * 変わること1つを、名前やふだんの呼び方で言っていて、ほかの話が混ざっていない質問：その行の説明を、ほかの規則より先に
 * （「EVの重量税は上がる？」に税収の額、「高校生は選挙運動できる？」に高校の授業料の制度で答えない）。次のときは null：
 *   ・開いている動きのこと（ansOpenedMove が、画面を動かさずに答える）・使ったお金のこと・消費税のいまの率（chat/vat.ts）
 *   ・制度のこと（「生活保護の基準は？」「ひとり親の手当は？」）。「上がる？」「法案は？」と聞いているか、制度の名前に無いことば（「1万円」）を言っていれば、変わること
 *   ・府省の動きの並び（「防災庁の動きは？」）
 *   ・変わることを聞いていなくて、まだ決まっていない案の、受け取れるかどうか（「5万円の給付金はもらえる？」。制度の一覧に無いことを、先に言う：changeLate）か、
 *     開いている制度の続きの質問か、予算の項目の名前（「地方交付税交付金は？」）か、困りごと（「介護保険証をなくした」「年収の壁は？」）か、税の使いみち
 */
function changeFirst(q: string, ctx: ChatContext): ChatReply | null {
  const said = changeIn(q, ctx);
  // 画面に出ている名前をそのまま言っていれば、名前の中の「予算」（「足りない予算を補う国債」）は、使ったお金を聞くことばではない
  const hit = said && !SPEND_RE.test(said.whole ? normalizeText(q).replace(said.words[0]!, '') : q) && !SPENT_RE.test(q) ? said : null;
  if (!hit?.only || (openedMove(ctx)?.u?.id === hit.u.id && hit.u.changes!.length < 2)) return null;
  const typed = normalizeText(q);
  if (ctx.model.matters.some(m => typed.includes(normalizeText(m.title))) || sidesAsk(q, ctx)) return null;
  if (hit.i === 0 && ctx.model.budget.src.some(s => rateLawOf(s.id, ctx)?.id === hit.u.id)) return null;
  if (onProgramOnly(q, hit, ctx) || officeAsk(q)?.want === 'news' || bondAmount(q, hit)) return null;
  const turned = turnIn(q.replace(PRICE_ASK_RE, '　'));
  const turn = turned || (hit.deed && RULE_ASK_RE.test(q)) || hit.words.length > (RULE_ASK_RE.test(q) ? 1 : 2);
  // 1行で並べるものの名前を言っていても、ほかのことを聞いていれば（「国会議員の秘書は何人？」）、ほかの規則で
  const named = hit.whole && plainlyAsks(q, hit);
  if (hit.whole && !turn && !named) return null;
  // まだ決まっていない案の中のお金のことで、いまの手当や給付の質問（「障害のある子どもの手当は？」）に答えない
  if (!turned && !named && !isPassedLaw(hit.u) && GET_RE.test(q)) return null;
  if (!turn && !named) {
    if (ofOpened(q, ctx) || inOpened(hit, ctx) || inBudgetName(q, hit, ctx)) return null;
    const lack = absentIn(q);
    if (lack?.known || (!plainlyAsks(q, hit) && (lack || needsIn(q).length))) return null;
    // 「復興特別所得税は何に使われる？」
    if (besideTax(q) && USE_RE.test(q)) return null;
  }
  // 法律の略した名前（「金融機能強化法の改正は？」）は、その法律の全体のこと
  const a = lawNamesIn(q).length && hit.u.changes!.length > 1 ? ansUpdate(hit.u, ctx) : saidChange(hit, q, ctx);
  // 「パスポートの申請は？」：受け取り方を書いてある行のほかは、しかたのことは載せていないと、先に言う
  const how = !turn && HOW_TO_RE.test(q) && !hit.u.changes![hit.i]!.more?.some(f => /受け取る|申請|手続/.test(f.k));
  return how ? { ...a, text: `申請や手続きのしかたは、載せていません。公式ページで確かめてください。\n${a.text}` } : a;
}

/**
 * 言われた変わること1つの答え：その説明と、同じ名前の案（衆議院と参議院に出た、同じことの案）。
 * 同じ主題で、中身のちがう案も国会に出ていれば（企業献金を制限する案・禁止する案・検討する案）、1つの案のことだけを言わない：
 *   ・主題だけの質問（「企業献金はどうなった？」）には、どの案も、同じ形で1件ずつ（bills.ts の billsAbout）
 *   ・1つの案のことを言っていれば（「企業献金は禁止される？」）、その説明のあとに、ほかの案も
 * 同じ主題で、成立した法律と、まだ決まっていない案の両方があれば（「赤字国債」「重量税の減税」）、もう片方も、終わりに1行ずつ
 */
function saidChange(hit: ChangeHit, q: string, ctx: ChatContext): ChatReply {
  const at = ({ u }: ChangeRef): Place => placeOf(ctx.model, u, ctx.today);
  const open = (r: ChangeRef): boolean => at(r) === 'bill';
  const near = open(hit) ? hit.near.filter(open) : [];
  const side = at(hit) === 'bill' ? 'law' : at(hit) === 'law' ? 'bill' : null;
  // 「年収の壁」の「壁」のような1字のことばだけでは、同じ主題とみなさない
  const across = side && hit.about.every(w => w.length > 1) ? hit.near.filter(r => at(r) === side) : [];
  const both = across.slice(0, CHANGE_ROWS);
  const subject = (): string => spokenWords(q, hit.about).map(w => `「${w}」`).join('');
  const withBoth = (a: ChatReply): ChatReply =>
    both.length
      ? {
          ...a,
          text: [a.text, `${subject()}のことは、${side === 'law' ? '成立した法律にもあります。' : 'まだ決まっていない案も、国会に出ています。'}`, ...both.map(r => changeRow([r], ctx)), ...moreLine(across.length - both.length)].join('\n'),
          actions: [...(a.actions ?? []), ...both.map(openNamed)]
        }
      : a;
  const each = near.length && hit.about.length === hit.words.length ? billsAbout(spokenWords(q, hit.about), [hit, ...hit.twins, ...near].map(r => r.u.id), q, ctx) : null;
  if (each) return withBoth(each);
  const more = (head: string, refs: readonly ChangeRef[]): string[] => (refs.length ? [head, ...refs.map(({ u }) => `・${aiMark(aiTitle(u))}${u.title}（${u.ministry}）`)] : []);
  const a = ansChange(hit, ctx);
  const others = [...hit.twins, ...near];
  return withBoth({
    ...a,
    text: [a.text, ...more('同じ名前の案が、ほかにもあります。', hit.twins), ...more(`${subject()}のことは、ほかの案も、国会に出ています。`, near)].join('\n'),
    actions: [...(a.actions ?? []), ...others.map(t => ({ ...openChange(t), label: `「${t.u.title}」を開く` }))]
  });
}

/** 動きそのもの・変わったことを聞いている質問（「消費税の最近の動きは？」「食料品はどうなった？」） */
const MOVED_RE = /動き|ニュース|最新|どうな[るりっ]|どう変わ|何が(?:変わ|決ま)/;
/** ほかの規則の答えが、一覧やデータに無いと言うだけのとき */
const NOT_HERE_RE = /見つかりませんでした|制度の一覧にはありません|いまの一覧にはありません|お金の流れのデータにはありません|時期は、載せていません/;
/**
 * ほかの規則では答えられなかった質問（a）に、質問のことばが書いてある変わることがあれば、それを。1つに決まれば（名前を言っている）その説明、
 * 決まらなければ、3つまで1行ずつとボタン（答えになるとはかぎらないので、そうは言わない。動きを聞いていて、その主題の変更なら、それが答え）。無ければ null
 */
function changeLate(q: string, a: ChatReply, ctx: ChatContext): ChatReply | null {
  const unknown = a.text.startsWith(UNKNOWN_LINE);
  // 使ったお金のこと（「米の備蓄にいくら使っている？」）は、変わることの説明では答えにならない
  if ((!unknown && !NOT_HERE_RE.test(a.text)) || SPEND_RE.test(q)) return null;
  const hit = changeIn(q, ctx);
  if (hit?.only && unknown && !SPENT_RE.test(q)) return saidChange(hit, q, ctx);
  // 載せていない制度の名前を言っていて（「特別児童扶養手当の締切は？」）、変わることは聞いていなければ、その制度のこと。制度を変える案の行は、足さない
  if (hit && !hit.turn && !unknown && hit.words.join('') === absentIn(q)?.word) return null;
  if (tellsAnything(q) || sidesAsk(q, ctx) || (!hit && (q.includes('「') || asksToWatch(q) || TELL_LATER_RE.test(q) || WISH_END_RE.test(q)))) return null;
  const said = hit ? { words: spokenWords(q, hit.words), refs: [hit, ...hit.twins], main: true } : changesFor(q, nounWords(q).split(' '), ctx.model.visibleUpdates);
  // 「年金は変わる？」のように、載せていないと答えられた質問には、1つのことばで当たるだけの行（公務員の遺族への年金）を足さない
  const list = (!hit && !unknown && said.words.length < 2 ? null : changeList(said.words, said.refs, said.main, ctx, q)) ?? nearList(q, ctx, unknown ? 'unknown' : 'absent');
  if (!list) return null;
  // 「見つかりませんでした。かわりに、最近の動きを並べます。」の並びは、要らなくなる
  const lead = unknown ? (said.main && MOVED_RE.test(q) ? '' : UNKNOWN_LINE) : a.text.includes('かわりに、') ? cutOld(a.text, ctx)[0] : `${a.text}\n`;
  // 行のあとに付ける「〜でさがす」は、手元の記録に当たることばだけ（「手書きの遺言に印鑑は必要？」に、何も見つからない「印鑑」を出さない）
  const actions = a.actions?.filter(x => x.run.kind !== 'search' || heldHits(x.run.query, ctx));
  return withChanges({ ...list, text: `${lead}${list.text}` }, { ...a, actions });
}

/**
 * 予算の額や、一覧の並びで答えることになった質問が、変わることの名前や呼び方を、2つ以上のことばか、長いことばで言っていれば、その行（「子どもの個人情報は親の同意がいる？」に、
 * 子ども・子育ての予算の額で答えない）。お金のことを聞いていれば、そのまま
 */
function changeInstead(q: string, ctx: ChatContext): ChatReply | null {
  const hit = changeIn(q, ctx);
  if (!hit || hit.words.join('').length < (hit.words.length > 1 ? 4 : 7) || SPEND_RE.test(q) || sidesAsk(q, ctx) || inBudgetName(q, hit, ctx) || (!isPassedLaw(hit.u) && GET_RE.test(q))) return null;
  if (hit.only) return saidChange(hit, q, ctx);
  // はなれた所にあることばを、つなげて読まない
  const said = spokenWords(q, hit.words);
  const list = said.length < 2 ? changeList(said, [hit, ...hit.twins], true, ctx, q) : null;
  return list ? withChanges({ ...list, text: `${UNKNOWN_LINE}${list.text}` }, { text: '' }) : null;
}

/** 国のお金の使い道・集め方のことばが無いか（「所得税は上がる？」は、変わること。「所得税の税収は増えた？」は、額） */
const SUM_RE = /予算|支出|税収|歳入|歳出|財源|兆|億|総額|割合|内訳|どれくらい|どのくらい|どれだけ/;
/** 話題の制度で答えたか（「子どもが生まれるときの制度で、このサイトの一覧に載せているのは、…」）、話題の無い、受付中の並びで答えたか */
const LISTED_RE = /このサイトの一覧に載せている/;
const CALLS_RE = /^制度の一覧で、/;
/** 分野の動きを、新しい順に並べただけの答えか */
const NEWS_RE = /^載せている情報は、|^その時点/;
/**
 * 予算の額・分野の動きの並び・制度の一覧で答えることになった質問（a）でも、その中身のことばが、2つ以上、1つの変わることの名前に書いてあれば、その行（「子どもの名前でNISAの口座を
 * 作れる？」に、子ども・子育ての予算の額で、「建築士の試験は大学生でも受けられる？」に、学費の制度で答えない）。言われたのが、予算の項目の名前そのもの（「災害からの復旧は？」）なら、
 * そのまま。話題の制度のかわりにするのは、変わることか、してよいことかを聞いているときだけ。行の名前にあることばが、もとの答えにもう書いてあれば（「高校の授業料は無料？」）、もとの答え
 */
function nearInstead(q: string, a: ChatReply, ctx: ChatContext): ChatReply | null {
  const run = a.action?.run;
  const flow = isFlow(a.action) || isFlow(a.actions?.[0]);
  const calls = CALLS_RE.test(a.text);
  const list = !calls && (LISTED_RE.test(a.text) || run?.kind === 'programs');
  if (!flow && !list && !calls && !(run?.kind === 'updates' && NEWS_RE.test(a.text))) return null;
  if (SPEND_RE.test(q) || SPENT_RE.test(q) || SUM_RE.test(q) || MOVED_RE.test(q) || sidesAsk(q, ctx) || tellsAnything(q) || asksToWatch(q) || TELL_LATER_RE.test(q)) return null;
  if (list && !turnIn(q) && !RULE_ASK_RE.test(q)) return null;
  const own = flow ? /^(?:令和\d+年度の?(?:当初予算)?では、)?([^、。]+?)は/.exec(a.text)?.[1] : undefined;
  if (own && normalizeText(q).includes(normalizeText(own))) return null;
  // 「ひとりで子育てしている人の税金は減る？」：分野の予算の額は、税の変わることの答えにならない
  const ones = TAX_TOTAL_RE.test(a.text) && ONES_TAX_RE.test(q);
  const near = nearList(q, ctx, ones || (flow && /税/.test(q) && turnIn(q)) ? 'unknown' : 'other');
  // 終わりの「関連する動きは…」の題にあるだけのことば（「防災の新しい役所は？」の「防災庁をつくる法律」）は、答えたことにならない
  const told = normalizeText(a.text.replace(/^関連する動きは.*$/gm, ''));
  if (near && !near.said.every(w => told.includes(w))) return withChanges({ ...near, text: `${UNKNOWN_LINE}${near.text}` }, { text: '' });
  return ones ? { text: `${UNKNOWN_LINE}${TAX.say}`, sources: [{ name: TAX.name, url: TAX.url }] } : null;
}
/** 国の税収の総額だけの答えと、それでは答えにならない、だれかの・何かのときの税金のこと（「土地を買ったときの税金は？」「ふるさと納税の寄付は…何割？」）。「人口が減ると税金は減る？」は、国の税収のこと */
const TAX_TOTAL_RE = /^財源[^、。]*のうち、税収は/;
const ONES_TAX_RE = /^(?!.*(?:人口|景気|物価|経済|株価|円安|円高|少子化|高齢化)).*(?:ふるさと納税|(?:とき|時|場合|人|[たっん][らだ]ら?|[うくすつぬむるぐぶ]と)(?:の|は|に|も|、)*税金?(?:の|が|は|を|って))/;

/** したいことの言い切り（「観光客を増やしたい」）。「知りたいです」は、聞いていること */
const WISH_END_RE = /(?<!知り|聞き|見|調べ|確かめ|わかり|分かり)たい(?:です|んですが|んだけど|のですが)?[。.]?\s*$/;
/** それだけでは、どの動きのことか決まらないことば（1字のことば・「会社」「電話」・「申請」「対象」。「パソコン」「銀行」は、使うもの・行くところのことが多い） */
const lightWord = (w: string): boolean => [...w].length < 2 || VAGUE_RE.test(w) || onlyNotTopic(w) || /^(?:パソコン|スマホ|スマートフォン|銀行|役所|行政|ネット|オンライン)$/.test(w);
/** そのことばを、話題として言っているか（「国旗を」「郵便局は」「トラック会社への」）。「銀行で払える？」「公務員だと」は、ちがう */
const asTopic = (q: string, w: string): boolean => {
  const at = normalizeText(q).indexOf(w);
  return at >= 0 && /^(?:[はがをのも、。?!]|って|につい|に関|への|$)/.test(normalizeText(q).slice(at + w.length));
};
/** だれなのか・ちがい・わけを聞いていること。変わることの説明では、答えにならない */
const OTHER_ASK_RE = /同じ[?？]|(?:だれ|誰)(?!でも|も|が(?:使|対象|もら|受|払|負担|弁償|補償)|に(?:入|払|届))|ちがい|違い|どっち|どちら|なぜ|どうして|理由/;
/** 自分のことを話してから聞いている文（「夫が亡くなった。年金は？」）。話のことばで、よく似た別の行を選ばない */
const TOLD_RE = /(?:[ただ]|です|ます)。.*[^。\s]/;
/** 受け取れるお金のことか（「トラック会社への補助は続く？」）と、その行 */
const AID_RE = /補助|助成|給付|支援|手当|(?<![てで]|ても)もら[えいうっ]/;
/** 値段や率を聞いているか（「利子はいくら？」）と、その額や率を書いた行 */
const PRICE_RE = /いくら|料金|値段|金額|何円|何[%％]|何割|額は|金利/;
const PRICED_RE = /[0-9]\s*(?:万|億|兆)?(?:円|%|割|倍)/;
/**
 * 質問の中身のことばが、いちばん多く書いてある、変わること（chat/changeNear.ts）。3つまで1行ずつ（「国旗を燃やすと罪になる？」「遺言はハンコなしでいい？」）。
 * 聞いている文だけ。しぼれることばが、2つ以上、名前か呼び方にあって、質問の中身のことばの、ほとんどが書いてあるときだけ。1つだけなら、しぼれないことば（「防災」「役所」の「役所」）も
 * 名前にあるときか、それが主題で、ほかのことばも説明にあるとき。
 * ほかに答えが無ければ（unknown）、その1つのことばを聞いているときも
 */
function nearList(q: string, ctx: ChatContext, when: 'unknown' | 'absent' | 'other'): (ChangeList & { said: string[] }) | null {
  if (!(ASKING_END_RE.test(q) || (turnIn(q) && !WISH_END_RE.test(q)))) return null;
  if (q.includes('「') || ownWish(q) || ownCase(q) || TOLD_RE.test(q) || LOST_RE.test(q) || PAST_SAY_RE.test(q) || OTHER_ASK_RE.test(q)) return null;
  const all = changesNear(q, ctx.model.visibleUpdates, lightWord);
  const textOf = ({ u, i }: ChangeRef): string => normalizeText([u.title, ...changeTexts(u.changes![i]!)].join('\n'));
  // 「国旗を破ったら捕まる？」：罰や許可のことを書いてある行なら、することの言い方がちがっていても
  const rule = (r: (typeof all)[number]): boolean => r.deedsOnly && RULE_ASK_RE.test(q) && /罰|禁止|許可|義務|届け出|同意/.test(textOf(r));
  // 1つのことばだけなら、話題として言っていて、そのことばの行が多すぎないとき（「選挙」の行は、いくつもある）
  const one = (r: (typeof all)[number]): boolean => when === 'unknown' && r.subject && (r.covered >= 0.7 || rule(r)) && (asTopic(q, r.named[0]!) || /[ぁ-ゖ]{2}/.test(r.named[0]!)) && all.filter(x => x.named.includes(r.named[0]!)).length <= CHANGE_ROWS;
  // 「手紙の料金は上がる？」は、いくらかを聞いていない
  const priced = PRICE_RE.test(q) && !(turnIn(q) && !/いくら|何[円%％割]/.test(q));
  const how = HOW_TO_RE.test(q) || /には[?？]?\s*$/.test(q);
  // 1つのことばだけの質問（「マイナ保険証は？」「統計データは？」）は、ことばを分けた半分（「統計」）だけが同じ行を出さない
  const lone = contentWords(q).length < 2;
  if (lone && when !== 'unknown') return null;
  const most = (r: (typeof all)[number]): boolean => when !== 'other' && !how && r.subject && ((r.hits > 1 && r.covered >= 0.7) || (r.met > 2 && r.covered >= 0.85));
  const pair = (r: (typeof all)[number]): boolean => when !== 'absent' && !how && !lone && r.light > 0 && r.covered >= 0.8;
  const fits = all.filter(r => (r.named.length > 1 ? r.covered >= 0.65 : pair(r) || most(r) || one(r)) && (!AID_RE.test(q) || AID_RE.test(textOf(r))) && (!priced || PRICED_RE.test(textOf(r))));
  const top = fits[0];
  if (!top) return null;
  const close = fits.filter(r => r.score >= top.score * 0.8);
  const said = top.named.filter(w => close.every(r => r.named.includes(w)));
  if (!said.length || close.length > CHANGE_ROWS) return null;
  return {
    text: [changeLead(typedWords(q, said), true), ...close.map(r => changeRow([r], ctx))].join('\n'),
    actions: close.map(r => (close.length > 1 ? openNamed(r) : openChange(r))),
    refs: close,
    said
  };
}

/** 補正予算（「補正予算は？」「第2次補正予算はいくら？」「補正後の予算はいくら？」）：記録にある補正予算の説明。無い回・年度なら、そう言う */
function ansExtra({ nth, year, after }: { nth: number; year: YearSaid | null; after?: boolean }, ctx: ChatContext): ChatReply | null {
  const all = budgetRows(ctx).filter(r => r.kind === '補正予算' && r.m.summary);
  // 補正予算を足したあとの総額（「補正後の…は125兆4,228億円」）を書いた記録
  const rows = after ? all.filter(r => /補正後/.test(r.m.summary!)) : all;
  if (!rows.length) return null;
  const hit = rows.filter(r => (!year || r.fy === year.fy) && (!nth || r.nth === nth));
  const list = (hit.length ? hit : rows).slice(0, EACH_ROWS);
  const none = `${year ? `${yearName(year)}の` : ''}${nth ? `第${nth}次` : ''}補正予算は、記録にありません。記録にある補正予算は、次のとおりです。`;
  const links = safeLinks(list.flatMap(r => r.m.links.slice(0, 2)));
  return {
    text: [
      ...oldRecord(ctx, list[0]!.m),
      ...(hit.length ? (list.length > 1 ? [`記録にある補正予算は、${rows.length > list.length ? `新しい順に、次の${list.length}つ` : `次の${list.length}つ`}です。`] : []) : [none]),
      ...list.map(r => `${list.length > 1 ? '・' : ''}${r.m.title}：${r.m.summary}`)
    ].join('\n'),
    action: { label: '政策の動きを表示', run: { kind: 'updates', type: 'budget', theme: 'all' } },
    source: links.length ? `出典：${links.map(l => l.name).join('、')}` : undefined,
    sources: links.length ? links : undefined
  };
}

/** 記録にある、国の予算の概算要求の額と、その経過・もとの資料。新しい年度から */
const requests = (ctx: ChatContext) =>
  budgetRows(ctx).flatMap(({ kind, m, fy }) => {
    if (kind !== '予算') return [];
    const events = m.events.filter(e => e.text.includes('概算要求')).reverse();
    // 案件の額（amount）は、政府案が決まると、その総額になる。概算要求の額は、公表した出来事の文にも書いてある（「…概算要求の額（143.1兆円）を、財務省が公表」）
    const amount = /^概算要求[\s　]*(.+)$/.exec(m.amount ?? '')?.[1] ?? events.flatMap(e => /概算要求の額（([^（）]+円)）/.exec(e.text)?.[1] ?? [])[0];
    return amount ? [{ fy, m, amount, events, links: safeLinks(events.flatMap(e => e.links ?? [])) }] : [];
  });

/**
 * 国の予算の全体の答え r に、言われた年度（years）がまだ始まっていないとき（「来年度の予算はいくら？」「令和9年度予算案の中身は？」）は、その概算要求の額を足す。
 * 政府案が決まっていれば、その額を先に言うので（draftSaid）、足さない
 */
function withRequest(years: readonly YearSaid[], r: ChatReply, ctx: ChatContext): ChatReply {
  const next = years.find(y => y.fy > Math.max(ctx.model.fy.years.at(-1) ?? 0, fyOf(ctx.today) ?? 0));
  const said = next && !draftBudget(next.fy, ctx) ? requests(ctx).find(x => x.fy === next.fy) : undefined;
  return said ? { ...r, text: `${r.text}\n${said.m.title}の概算要求（各府省の見積もり）は、${said.amount}です。`, sources: [...(r.sources ?? []), ...said.links] } : r;
}

/** 概算要求（「概算要求はいくら？」）：次の年度の予算の案件にある、概算要求の額と日付。額の記録が無ければ null */
function ansRequest(year: YearSaid | null, ctx: ChatContext): ChatReply | null {
  const rows = requests(ctx);
  const r = rows.find(x => x.fy === year?.fy) ?? rows[0];
  if (!r) return null;
  const { links } = r;
  // 政府案が決まっていれば、そのことも（概算要求が、いまの額に見えないように）
  const events = [...r.m.events.filter(e => r.m.steps[e.at] === '政府案').slice(-1), ...r.events];
  return {
    text: [
      ...(year && year.fy !== r.fy ? [`${yearName(year)}の概算要求は、記録にありません。`] : []),
      `${r.m.title}の概算要求は、${r.amount}です。`,
      ...events.map(e => `・${dayText(e.date, ctx.today)} ${e.text}`),
      TERMS.find(t => t.more === 'request')!.say
    ].join('\n'),
    action: { label: '政策の動きを表示', run: { kind: 'updates', type: 'budget', theme: 'all' } },
    source: links.length ? `出典：${links.map(l => l.name).join('、')}` : undefined,
    sources: links.length ? links : undefined
  };
}

/** 決算（「決算は？」「昨年度の決算は？」）：国の決算を国会に出した動き。記録が無ければ null。tax は、税収を聞かれたとき（題にある額を先に） */
function ansSettled(year: YearSaid | null, tax: boolean, ctx: ChatContext): ChatReply | null {
  const rows = budgetRows(ctx).flatMap(r => {
    const u = r.kind === '決算' ? ctx.model.upById.get(r.m.id) : undefined;
    return u ? [{ fy: r.fy, u }] : [];
  });
  // 1月から3月の「去年の決算」は、前の年度か、その前の年度か、決められない。記録にあるほうを答える
  const r = rows.find(x => x.fy === year?.fy) ?? rows[0];
  if (!r) return null;
  const got = tax ? /税収は([\d.,]+[兆億]円)/.exec(`${r.u.title}　${r.u.summary}`)?.[1] : undefined;
  const { text, ...rest } = ansUpdate(r.u, ctx);
  const a: ChatReply = { ...rest, text: got ? `${fyLabel(r.fy)}の決算では、税収は${got}です。\n${text}` : text };
  return year && year.fy !== r.fy && !year.loose ? { ...a, text: `${yearName(year)}の決算は、記録にありません。記録にある決算は、${fyLabel(r.fy)}のものです。\n${a.text}` } : a;
}

const SESSION_LIST: SourceLink = { name: '衆議院「国会会期一覧」', url: 'https://www.shugiin.go.jp/internet/itdb_annai.nsf/html/statics/shiryo/kaiki.htm' };
/**
 * 国会の会期。記録にあるのは、召集された国会だけで、そのあとに次の国会が始まったかどうかは分からないので、「記録にある、いちばん新しい国会」と言い、
 * 次の国会の日は載せていないと言う
 */
function ansSession({ next, of, year, no }: Extract<BasicAsk, { kind: 'session' }>, ctx: ChatContext): ChatReply {
  const { model, today } = ctx;
  const all = (model.data.matters.sessions ?? []).filter(s => s.from <= today);
  const said = all.filter(s => !next && (!no || s.no === no) && (!of || s.kind === of) && (year === null || s.from.startsWith(`${year}-`)));
  const says = (s: DietSession): string =>
    today <= s.to ? `${dayText(s.from, today)}に始まりました。会期は、${dayText(s.to, today)}までです（延長されることがあります）。` : `${dayText(s.from, today)}に始まり、${dayText(s.to, today)}に閉じました。`;
  const last = all[0];
  const newest = last && `${today <= last.to ? 'いまの国会' : '記録にある、いちばん新しい国会'}は、${sessionName(last)}です。${says(last)}`;
  const what = no ? `第${no}回国会` : `${year ? `${year}年の` : next || !last ? '次の' : ''}${of ? sessionKindName(of) : '国会'}`;
  const lines =
    !said.length ? [`${all.length ? what : '国会'}の会期や日程は、このサイトには載せていません。衆議院の「国会会期一覧」で確かめてください。`, ...(newest ? [newest] : [])]
    : no || of || year !== null ? said.map(s => `${sessionName(s)}は、${says(s)}`)
    : [newest!, ...(today <= last!.to ? [] : ['次の国会の日程は、載せていません。衆議院の「国会会期一覧」で確かめてください。'])];
  return {
    text: [...lines, SESSIONS].join('\n'),
    actions: [{ label: '政策の動きを表示', run: { kind: 'updates', type: 'law', theme: 'all' } }],
    sources: [SESSION_LIST]
  };
}

/** 聞かれた質問の答え。このサイトの記録で答えられなければ null（ほかの規則が答える） */
function ansBasic(ask: BasicAsk, ctx: ChatContext): ChatReply | null {
  const { model } = ctx;
  switch (ask.kind) {
    case 'decided':
      return ansDecided(ask, ctx);
    case 'debate':
      return billAnswer(`${ask.house && `${ask.house}で`}審議中の法案は？`, ctx, billHelp(ctx, NO_HITS));
    case 'house':
      return billAnswer(`${ask.house}で可決された法案は？`, ctx, billHelp(ctx, NO_HITS));
    case 'drafts':
      return ansDrafts(ctx);
    case 'undecided':
      return lateBills(ctx) ?? ansUndecided(ctx, ask.ahead);
    case 'comments':
      return ask.how ? ansTerm(termAsk('意見募集って何？')!, ctx) : dueAnswer('意見募集は？', ctx);
    case 'budget':
      return ansBudgetTurns(ask, ctx);
    case 'stopped':
      return billAnswer(ask.said ? `${ask.said}された法案は？` : '成立しなかった法案は？', ctx, billHelp(ctx, NO_HITS));
    case 'session':
      return ansSession(ask, ctx);
    case 'use':
      return withRequest(ask.year ? [ask.year] : [], ansTotal(ctx), ctx);
    case 'income':
      return ansRevenue(undefined, false, ctx);
    case 'short': {
      const debt = model.budget.src.find(s => s.id === 'bond');
      if (!debt || !(choOf(debt) > 0)) return null;
      const a = ansRevenue(debt, false, ctx);
      return { ...a, text: `国の予算は、税などの収入だけでは足りず、足りない分を国債（借金）でまかなっています。\n${a.text}` };
    }
    case 'extra':
      return ansExtra(ask, ctx);
    case 'request':
      return ansRequest(ask.year, ctx);
    case 'settled':
      return ansSettled(ask.year, ask.tax, ctx);
  }
}
/** 段階だけを聞く法案の答え（billAnswer）は、名前をさがさないので、さがす道具を使わない */
const NO_HITS: SiteHits = () => false;

/** ことばの意味の答え。いまの記録（予算の額・補正予算・募集中の意見募集）があれば、説明のあとに続ける */
function ansTerm(t: Term, ctx: ChatContext): ChatReply {
  const laws = termSources(t);
  const more =
    t.more === 'total' ? ansTotal(ctx) : t.more === 'extra' ? ansExtra({ nth: 0, year: null }, ctx) : t.more === 'request' ? ansRequest(null, ctx) : t.more === 'comments' ? dueAnswer('意見募集は？', ctx) : null;
  if (!more) return { text: t.say, sources: laws };
  // 概算要求の答えは、意味の文で終わっている
  const rest = more.text.replace(`\n${t.say}`, '');
  return { ...more, text: `${t.say}\n${rest}`, sources: [...laws, ...(more.sources ?? [])] };
}

/** ことばの意味と、手に入れ方や調べ方（how）の答え。開いている制度の説明にもあれば（GビズIDを使う補助金）、その文も */
function ansTermHow(t: Term, q: string, ctx: ChatContext): ChatReply {
  const p = openedProgram(ctx);
  const said = p && saidOn(q, p, ctx, '', 4);
  return {
    text: [t.say, t.how ?? '', ...(said ? [`いま開いている「${p.name}」の説明には、次のように書かれています。`, saidRows(said)] : [])].filter(Boolean).join('\n'),
    sources: [...termSources(t), ...(t.howPages ?? []), ...((said && programLinks([p])) || [])]
  };
}

/** 市区町村や都道府県の予算・税金の使いみちを聞かれたとき（asks.ts の localMoney）。「自治体の予算は？」なら、国から地方へ配るお金も */
function ansLocalMoney(q: string, what: string, ctx: ChatContext): ChatReply {
  const none = `市区町村や都道府県の${what === '税金' ? '税金のこと' : what}は、載せていません。載せているのは、国の予算です。${ASK_CITY.replace('市区町村', '市区町村や都道府県')}`;
  const local = /自治体|地方|都道府県|市区?町村/.test(q) && ctx.model.useById.has('local') ? ansTheme('local', ctx) : null;
  if (local) return { ...local, text: `${none}\n国から地方へ配るお金は、次のとおりです。\n${local.text}` };
  return { text: none, actions: [{ label: 'お金の流れを表示', run: { kind: 'view', view: 'flow' } }] };
}

/** 補助金のしくみを、どの制度と言わずに聞かれたとき（asks.ts の grantRuleAsk） */
const GRANT_RULE: ChatReply = {
  text: '返す必要があるか、いつ振り込まれるか、いつ買ったものが対象になるか、ほかの制度といっしょに使えるかなど、補助金や給付金のしくみの説明は、このサイトには載せていません。制度ごとに決まっているので、それぞれの公式ページや公募要領で確かめてください。\n制度の名前を入れて聞くと、その制度の対象や条件を答えます。',
  actions: [FIND_ALL]
};

const stateRow = (p: Program, today: string): string => `・${p.name}：${programStateText(p, today)}`;

/** 受付の文に、まだの手順の期限を添える（受付の文がその日を言っていれば、くり返さない） */
function programStateText(p: Program, today: string): string {
  const line = statusLine(p, today);
  const cut = cutAhead(p, today, line);
  return `${line.replace(/。?$/, '。')}${cut ? `${cut}です。` : ''}`;
}

/**
 * まだ来ていない、締切より前に済ませる手順の期限（「書類の発行依頼は12月4日まで（あと1日）」。制度の行と同じことば）。
 * 答えに出す受付の文（shown）がその日をすでに言っていれば（持続化補助金の「書類の依頼は2026年12月4日まで」）、くり返さないので ''
 */
function cutAhead(p: Program, today: string, shown: string): string {
  const next = cutoffOf(p, today).next;
  return next && !namesDate(shown, next.date) ? cutNextText(next, today) : '';
}

/** 「うちは使える？」のとき、設定があれば、その制度の行と同じ段階と理由（「対象の可能性が高い（中小企業など）」） */
function matchNote(p: Program, ctx: ChatContext): string[] {
  const { pf } = ctx.state;
  if (!pf.kind) return [];
  const { m } = matchPrograms([p], pf)[0]!;
  const why = m.why[0]?.replace(/。$/, '');
  return [`いまの設定（${profileSummary(pf)}）とくらべると、「${LV[m.lv].n}」です${why ? `（${why}）` : ''}。判定は目安です。`];
}

/**
 * 制度を1つ聞かれたとき：だれが対象の何か、金額・担当・いまの状態を1行ずつ。条件や対象を聞いていれば（制度の行の「条件をAIに確認」も）、
 * 制度を開いた中と同じ「公式ページに書かれている条件」と「自分で確かめること」（この設定の人に、いま出すものだけ：confirmNow）も並べる
 */
function ansProgram(p: Program, ctx: ChatContext, q: string, who = false): ChatReply {
  const cond = who || COND_RE.test(q) || CASE_RE.test(q);
  // 終わりのかっこ書き（「（NPO法人なども、…にあたれば対象）」）は、文のあとに
  const [, forWhom = p.who, note = ''] = /^(.*[^（）])(（[^（）]*）)$/.exec(p.who) ?? [];
  const list = (head: string, items: readonly string[]): string[] => (items.length ? [`${head}：`, ...items.map(x => `・${x}`)] : []);
  return {
    text: [
      `${p.name}は、${forWhom}が対象の${p.kind}です${note}。`,
      ...(who && aboutMe(q) ? matchNote(p, ctx) : []),
      `・金額：${p.amt}${p.amtNote ? `。${p.amtNote.replace(/。$/, '')}。` : ''}`,
      `・担当：${p.by}`,
      `・いまの状態：${programStateText(p, ctx.today)}`,
      ...(cond ? [...list('公式ページに書かれている条件', p.criteria ?? []), ...list('自分で確かめること', confirmNow(p, ctx.state.pf, ctx.today))] : []),
      PROGRAM_NOTE
    ].join('\n'),
    ...programAct(p, ctx),
    sources: programLinks([p])
  };
}

/**
 * 「私に合う制度は？」：「制度をさがす」の「あなたに合う制度」と同じ一覧（照合・並べ方・対象外の見込みを除く）を、段階ときょうの受付の状態で。
 * 立場を言って聞かれたとき（aud。マイページの立場と同じとき：ansPrograms）も、これで答える（その画面の一覧は、立場で絞らない）。
 * 開いたあと「すべての制度」に切りかえると、その立場で絞った一覧になる。事業者・団体・自治体なら、受付中の補助金（Jグランツ）の数も
 */
function ansMatched(ctx: ChatContext, aud: AudId = 'all'): ChatReply {
  const { model, state } = ctx;
  const pf = state.pf;
  if (!pf.kind) {
    return {
      text: 'まだ設定がありません。マイページで立場や家族のことを入れると、合う制度をお答えできます。入力は任意で、このブラウザーの中にだけ保存します。\n「仕事を辞めた」「家賃が払えない」のように、どんなときのことかを聞いても、使える制度を答えます。',
      action: { label: 'マイページを開く', run: { kind: 'view', view: 'me' } }
    };
  }
  // 分け方も並びも、「制度をさがす」の「あなたに合う制度」と同じ（lib/find.ts の groupPrograms）
  const groups = groupPrograms(matchPrograms(model.programs, pf), ctx.today);
  const ms = fitList(groups);
  const summary = profileSummary(pf);
  if (!ms.length) {
    return {
      text: `いまの設定（${summary}）に合いそうな制度は、いまの一覧にはありません。`,
      action: { label: '「制度をさがす」を表示', run: { kind: 'programs', aud, matched: true } }
    };
  }
  const shown = ms.slice(0, LIST_MAX);
  const jg = jgrantsFor(aud, ctx);
  return {
    text: [
      `いまの設定（${summary}）とくらべた結果は、${groupCounts(groups)}です。`,
      ...shown.map(x => matchLine(x, ctx)),
      ...moreLine(ms.length - shown.length),
      '判定は目安です。正式な条件は、それぞれの公式ページで確かめてください。',
      ...(jg ? [jg.line] : [])
    ].join('\n'),
    action: { label: ms.length > shown.length ? 'あなたに合う制度をすべて見る' : 'あなたに合う制度を表示', run: { kind: 'programs', aud, matched: true } },
    actions: jg ? [jg.act] : undefined,
    sources: programLinks(shown.map(x => x.p))
  };
}

/**
 * 申請のしかた：提出先とその案内、そろえるもの、下書き。受付が終わった回（締切を過ぎた・受付終了）には、終わったことと、前の回の提出先だけを言う。
 * 出し方の案内（「余裕をもって申請してください」）は、受付中の回だけのもの（申請の準備の画面と同じ：components/apply/ApplySteps.tsx）。
 * 書類を聞かれていれば、前の回で必要だったものとして並べる
 */
function ansApply(p: Program, ctx: ChatContext, q: string): ChatReply {
  const { today } = ctx;
  const ap = p.apply;
  if (!ap) return ansProgram(p, ctx, '');
  // 受付が終わった制度や、締切・先に済ませる手順の期限を過ぎた制度は、まずそのことを言う
  // （そろえるものだけを答えて、いまも出せるように読ませない）。先に済ませる手順の期限がまだなら、その期限を先に言う。
  // ただし、この答えに出す提出先の案内がその日をすでに言っていれば（持続化補助金の「…2026年12月4日までに依頼してください」）、くり返さない
  const line = statusLine(p, today);
  const cut = cutAhead(p, today, `${ap.where}${ap.whereNote}`);
  const first = p.status === 'closed' || line !== p.statusText ? `${line.replace(/。?$/, '。')}\n` : cut ? `${cut}です。\n` : '';
  // そろえるものと下書きは、申請の準備の画面に、その段階があるときだけ言う（lib/apply.ts の applySteps。一覧の無い制度に
  // 「次のとおりです」と言って何も並べない。下書きのひな形の無い制度・受付が終わった回に、下書きを言わない）
  const over = isOver(p, today);
  const steps = applySteps(ap, over);
  const list = steps.includes(1) ? ap.needs.map(n => `・${n.name}`).join('\n') : '';
  // 受付が終わった回には、申請の準備をすすめない（制度の行も、その回には「申請の準備をする」を出さない：lib/prep.ts の progAct）。
  // かわりに、その制度と、次の回を確かめる公式ページ（制度について聞かれたときの答えと同じ：ansProgram）
  if (over) {
    const papers = list && papersAsk(q) ? `\n前の回で必要だったものは、次のとおりです。\n${list}\n` : '';
    return { text: `${first}前の回の提出先は、${ap.where}でした。${papers}次の回では変わることがあります。`, ...programAct(p, ctx), sources: programLinks([p]) };
  }
  const needs = list ? `\nそろえるものは次のとおりです。\n${list}` : '';
  const draft = steps.includes(2) ? `\n申請の準備では、${DRAFT_HELP}` : '';
  const form = FORM_RE.test(q) ? '申請書の用紙は、このサイトにはありません。公式ページか窓口で確かめてください。\n' : '';
  const text = `${form}${first}${p.name}の提出先は、${ap.where}です。${ap.whereNote}${needs}${draft}\n提出はご本人が行います。正式に必要なものは、公式ページか窓口で確かめてください。`;
  // 「公式ページで確かめてください」の公式ページ。提出先のページが、制度のページと別なら（電子申請のシステム）、それも
  const links = [...(programLinks([p]) ?? []), ...safeLinks([{ name: ap.urlName || ap.where, url: ap.url }]).filter(l => l.url !== p.link.url)];
  return { text, action: { label: '申請の準備を開く', run: { kind: 'apply', id: p.id } }, ...(links.length ? { sources: links } : {}) };
}

/**
 * 入れた情報の扱い。マイページの「情報の扱い」の文と同じことを言う。
 * AIのサーバーにつないでいない作り（server が空）では、切りかえを出していないので、その名前は言わず、外に出ないことだけを言う。
 * 「このサイトについて」で聞かれたとき（here）は、画面を動かさない（その画面の「設定とプライバシー」に同じことがあるので、マイページへ連れて行かない）
 */
function ansPrivacy(here = false, server: string | null = apiBase()): ChatReply {
  const head =
    '入れた設定は、このブラウザーの中にだけ保存します。合う制度の判定、そろえる書類の一覧、補助金の地域の絞り込み、ウォッチの待ち受けに使います。';
  const text = server
    ? // AIにつながらないときにも本当のことになるように、「AIが答えるとき」に限って言う
      `${head}AIに下書きを頼むときは、「設定の要約をAIに送る」をオンにした場合だけ、要約を添えます。「設定の要約をAIに送る」をオンにしたときだけ、「AIに聞く」でAIが答えるとき、短い要約を質問に添えて、このサイトのサーバーとAIの会社（Anthropic）に送ります。はじめはオフです。`
    : `${head}${AI_PROFILE_NONE}`;
  return here ? { text } : { text, action: { label: 'マイページを開く', run: { kind: 'view', view: 'me' } } };
}

/**
 * 手元の規則で答える provider。答えは一度に決まるので、逐次の表示（onText）は使わない（大きなデータでたしかめるときは、読み込みを
 * LATER_WAIT_MS まで待ってから答える。待つあいだは、いま調べていること（onActivity）で、何を待っているかを言う）。later は、大きな3種類の読み方、readIndex と readPage は、府省の事業や予算と、開いている事業・支出先のことを答えるときの、事業の一覧の読み方（どちらも、テストで、届かないファイルを作るため）
 */
export function createLocalProvider(
  later: readonly LaterCorpus[] = LATER,
  readIndex: () => Promise<RsIndexFile> = loadRsIndex,
  readPage: (at: OpenedRs) => Promise<RsPageData> = loadRsPage
): ChatProvider {
  return {
    kind: 'local',
    modeLabel: CHAT_MODE_LABEL,
    footnote: CHAT_FOOTNOTE,
    // 話題のことばが手元の4種類に当たらなければ、さがすの画面と同じく、大きな3種類（事業・支出先・国のデータ）でもさがしてから答える。
    // 待っているあいだに「止める」が押されたら、待つのをやめて止めたことにする（画面は動かさない）
    ask: async (question, context, options) => {
      const missed: string[] = [];
      // 府省の事業や予算を聞かれたときは、事業の一覧も要る。事業・支出先を開いていれば、その画面のデータも（読むまで undefined、読めなければ null）
      let index: RsIndexFile | null | undefined;
      let page: RsPageData | null | undefined;
      const wanted = new Set<'index' | 'page'>();
      const want = (what: 'index' | 'page') => (): undefined => void wanted.add(what);
      const first = localAnswer(question, context, w => heldHits(w, context) || (missed.push(w), false), { index: want('index'), page: want('page') });
      if (!missed.length && !wanted.size) return first;
      const at = openedRs(context.state);
      const look = async (): Promise<Map<string, boolean | null>> => {
        if (wanted.has('page') && at) page = await readPage(at).catch(() => null);
        if (wanted.has('index')) index = await readIndex().catch(() => null);
        const found = new Map<string, boolean | null>();
        for (const w of new Set(missed)) found.set(w, await laterHits(w, later));
        return found;
      };
      // 読み込みを待つことになったら、何を待っているかを1行で言う（すぐ済めば出さない。答える前・止めたときに消す）
      const note = options?.onActivity;
      const noteTimer = note ? setTimeout(() => note(LATER_NOTE), LATER_NOTE_MS) : undefined;
      let found: Map<string, boolean | null> | null;
      try {
        found = await waitWithin(look(), LATER_WAIT_MS, options?.signal);
      } finally {
        clearTimeout(noteTimer);
        note?.(null);
      }
      const seen = found;
      const answer = localAnswer(question, context, w => {
        const held = heldOrUnsure(w, context);
        const rest = seen ? (seen.get(w) ?? null) : null;
        return held || rest || (held === null || rest === null ? null : false);
      }, { index: () => index, page: () => page });
      return seen ? answer : lateReply(answer);
    }
  };
}

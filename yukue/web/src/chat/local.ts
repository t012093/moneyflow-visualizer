/**
 * かんたん応答：AIを使わず、決まった規則で、このサイトのデータから答える。
 * サーバーのAIがないとき（VITE_YUKUE_API を入れずにビルドしたとき）と、AIにつながらなかったときに答える。
 * ウォッチに関わる聞き方（chat/watch.ts）は、ほかより先に見る。
 * 答えの根拠は、画面に出しているデータだけ。お金の流れの数字には、予算データ（yukue/data/budget）の出典のリンクを付ける。
 */
import { AI_PROFILE_NONE, AUD, CHAT_FOOTNOTE, CHAT_MODE_LABEL, GROUPS, KIND, LV, typeInfo, type AudId } from '../content.ts';
import { fileUnsure } from '../data/fileState.ts';
import { loadCatalog, loadRsIndex, loadRsPayees } from '../data/lazy.ts';
import { apiBase } from '../lib/api.ts';
import { applySteps, DRAFT_HELP } from '../lib/apply.ts';
import { AI_MARK_TEXT } from '../lib/aiMark.ts';
import { callProgram } from '../lib/callProgram.ts';
import { dayText, daysBetween, fyLabel, jstDayOf, parseYmd } from '../lib/dates.ts';
import { cutNextText, cutoffOf, fitList, groupPrograms, isOpenNow, isOver, namesDate, programsFor, statusLine, statusWord, type ProgramGroups } from '../lib/find.ts';
import { changeOf, changeSentence, type Change } from '../lib/flowDetail.ts';
import { amountText, choOf, fmtCho, sharePct, totalOf } from '../lib/format.ts';
import { filterJGrants } from '../lib/jgrants.ts';
import { matchPrograms, type ProgramMatch } from '../lib/match.ts';
import { profileSummary, type KindId } from '../lib/profile.ts';
import { datasetsCorpus, modelCorpora, payeesCorpus, projectsCorpus } from '../lib/search/corpora.ts';
import { anyMatch, hasQuery, parseQuery } from '../lib/search/engine.ts';
import type { Corpus } from '../lib/search/types.ts';
import { aiTitle, aiWritten, callKind, callState, isHttps, isPassedLaw, safeLinks, pickByTheme, resolveBriefing, updateStage } from '../lib/updates.ts';
import { deadlinePhrase, deadlineTile, programKey } from '../lib/watch.ts';
import { applyProgramOf } from '../state/store.ts';
import type { Briefing, BudgetFile, DrillItem, FlowSource, FlowUse, Program, SourceLink, ThemeId, UpdateItem } from '../types.ts';
import { ACTION_LABEL_RULE, retryAct, searchLabel } from './actions.ts';
import { asksTotal, otherYear, totalYearly, yearLine, type Yearly } from './fiscal.ts';
import { saysDay } from './due.ts';
import { bareTitle, dueAnswer, grantTopicAnswer, pastedGrant, readGrantTopic, type TopicReply, type TopicTools } from './grantTopic.ts';
import { absentOf, lifeOf, type Life } from './life.ts';
import type { ChatContext, ChatProvider, ChatReply, ReplyAction } from './types.ts';
import { asksSoonest, nameKey, nameScorer, watchAnswer } from './watch.ts';

/**
 * 質問のことばから分野を当てる（上から順に見る）。予算の名前（分野・内訳・財源）が出てこない質問に使う。
 * 分野の予算の名前と内訳に出てこないことば（「半導体」など）は入れない（その分野の答えと画面は、聞かれたことを言っていない）
 */
const THEME_RE: readonly (readonly [ThemeId, RegExp])[] = [
  ['debt', /借金|返済|利払|償還|国債費/],
  ['social', /社会保障|年金|医療|介護|子育て|こども|子ども|児童|福祉/],
  ['defense', /防衛|自衛隊/],
  ['local', /地方|交付税|自治体/],
  ['infra', /公共事業|道路|防災(?!庁)|インフラ/],
  ['edu', /教育|科学|大学|高校|学校|研究/],
  ['industry', /産業|エネルギー|農業|中小企業/]
];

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
 * 財源の名前のすぐあとに「費」が続くもの（「公債費」）は、財源の話ではないので数えない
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
      if (name.kind === 'src' && q[at + w.length] === '費') continue;
      hits.push({ ...name, at, len: w.length });
    }
  }
  const inside = (h: BudgetName, o: BudgetName): boolean => o.at <= h.at && h.at + h.len <= o.at + o.len;
  return hits.filter((h, i) => !hits.some((o, j) => j !== i && inside(h, o) && (o.len > h.len || j < i))).sort((a, b) => a.at - b.at);
}

/** 予算の名前 n が、質問の中の制度の名前の一部か（「年金生活者支援給付金」の「年金」）。制度の名前は、かっこの前まで打てばよい */
const inProgramName = (q: string, n: BudgetName, programs: readonly Program[]): boolean =>
  programs.some(p => {
    const name = p.name.replace(/（.*$/, '');
    const at = name.length > n.len ? q.indexOf(name) : -1;
    return at >= 0 && at <= n.at && n.at + n.len <= at + name.length;
  });

/** 質問 s の at から len 字を、同じ長さの空白にする（あとの語の場所は、そのまま） */
const blank = (s: string, at: number, len: number): string => s.slice(0, at) + '　'.repeat(len) + s.slice(at + len);

/** 「いちばん大きい」「多い順」などのことば */
const BIGGEST_RE = /一番|いちばん|最大|大きい|多い|順/;

/** 質問が言っている立場。会社に勤める人（「会社員」「会社で働く人」）は、事業者ではなく個人 */
const matchAud = (q: string): AudId =>
  /子育て|こども|子ども|家庭|出産/.test(q)
    ? 'family'
    : /中小|事業|企業|会社(?!員|で働|に勤|勤め)|店|フリーランス/.test(q)
      ? 'biz'
      : /NPO|ＮＰＯ|団体|法人/i.test(q)
        ? 'npo'
        : /自治体|市町村/.test(q)
          ? 'local'
          : /個人|自分|学び|医療費|会社(?:員|で働|に勤|勤め)/.test(q)
            ? 'person'
            : 'all';

/**
 * かっこの中で言う段階。公募・意見募集は、きょうの状態と日付（「意見募集中・12月18日まで」「公募は12月11日で終了」。
 * 締切の日付がなければ、状態は言わず「公募」「意見募集」）。同じ公募の、人が確かめた制度に締切より前の手順の期限があれば、
 * そのことも（「公募中・12月15日まで・依頼済みの人だけ」。lib/callProgram.ts）。ほかの段階は、政策の動きの行と同じことば。
 * どれも lib/updates.ts の callState・updateStage の決まり
 */
const stageWord = (u: UpdateItem, ctx: ChatContext): string | null => callState(u, ctx.today, callProgram(u, ctx.model))?.note ?? updateStage(u, ctx.model.matterOf(u.id))?.word ?? null;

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
 * mof-stat19（各年度の当初予算の推移）・stat-pop（人口）・mof-point（税の内訳）は yukue/docs/budget-sources.md の id。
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
 * 動きの一次情報のリンク（https だけ。4件まで）。ちがう動きのリンクが同じ名前（「厚生労働省」が3つ など）のときは、どれのものかが
 * 分かるように、答えに並べた順を添える（「厚生労働省（2件目）」）
 */
const updateLinks = (us: readonly UpdateItem[]): SourceLink[] | undefined => {
  const out: (SourceLink & { at: number })[] = [];
  us.forEach((u, at) => {
    for (const l of safeLinks(u.links)) if (!out.some(o => o.url === l.url)) out.push({ name: l.name, url: l.url, at });
  });
  const shown = out.slice(0, 4);
  return shown.length
    ? shown.map(l => ({ name: shown.some(o => o.name === l.name && o.at !== l.at) ? `${l.name}（${l.at + 1}件目）` : l.name, url: l.url }))
    : undefined;
};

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

/**
 * ことばでサイトの中をさがして、1件でも当たるか（「さがす」の画面と同じさがし方：lib/search）。
 * localAnswer は、規則の知らない話題のことばを、これでたしかめてから、さがすボタンを先に出す
 */
export type SiteHits = (words: string) => boolean;

export function localAnswer(question: string, ctx: ChatContext, hits: SiteHits = w => heldHits(w, ctx)): ChatReply {
  const q = question;
  const { model, state } = ctx;
  // 話題か地域を言って、締切の近いものを聞かれたら（「大阪府の補助金で締切が近いのは？」）、ウォッチの締切ではなく、その補助金で答える（下の about）
  // 補助金の題を貼って聞かれたときも同じ（「<題>の締切は近い？」）
  const pasted = pastedGrant(q, ctx, { one: ps => ansNamed(ps, q, ctx), amtState: p => amtState(p, ctx) }) ?? pastedUpdate(q, ctx);
  const soonest = asksSoonest(q) && !/ウォッチ|待ち受け/.test(q) && (!!pasted || !!readGrantTopic(q, { isTopic: topicRun, today: ctx.today }));
  const w = soonest ? null : watchAnswer(q, ctx, unread(q, FIRM_WORDS));
  if (w) return w;
  const quoted = quotedTitle(q);
  if (quoted) {
    const u = model.updates.find(x => x.title === quoted);
    if (u) return ansUpdate(u, ctx);
    const p = model.programs.find(x => x.name === quoted);
    if (p) return p.apply && /申請|書類|提出/.test(q) ? ansApply(p, ctx.today) : ansProgram(p, ctx.today);
  }
  if (pasted) return pasted;
  // 「この件を説明して」は、政策の動きで開いている項目（開いた動きの「AIに聞く」は、AIが書いた題を聞いた文に引かず、「この件」で聞く）
  const here = !quoted && /^(この件|この動き)/.test(q) && state.view === 'updates' && state.openUp ? model.upById.get(state.openUp) : undefined;
  if (here) return ansUpdate(here, ctx);
  if (state.view === 'apply' && /申請|書類|そろえ|提出/.test(q)) {
    const p = applyProgramOf(model, state);
    if (p) return ansApply(p, ctx.today);
  }
  // 暮らしの場面とふだんの呼び方（「会社を休んだとき」「失業保険」「高校無償化の対象は？」）：それに当たる、確かめた制度で答える（life.ts）。
  // 会社の場面（「従業員の研修に使える助成金は？」）は、同じことばの入った補助金も数えてから（下の about）
  const life = lifeOf(q, model.programs);
  if (life && !life.firm) return ansLife(life, ctx);
  // よく聞かれるが、一覧に無い制度（「産休の給付は？」「遺族年金はもらえますか」）：ほかの制度の一覧や予算の額で答えずに、一覧に無いと言う
  const absent = life ? null : absentOf(q, model.programs);
  if (absent) return ansAbsent(absent, ctx, hits);
  // 予算の名前（分野・内訳・財源）を先に探し、聞き方は、その名前を除いた残りのことばで見分ける
  // （内訳「国立大学・私学などへの助成」の「私」「助成」や、「陸海空をまとめる部門」の「まとめ」を、制度やまとめの質問と取りちがえない）
  const names = budgetNamesIn(q, model.budget).filter(n => !inProgramName(q, n, model.programs));
  const rest = names.reduce((s, n) => blank(s, n.at, n.len), q);
  if (/情報|プライバシー|設定/.test(rest) && /使われ|扱|保存|渡/.test(rest)) return ansPrivacy(state.view === 'about');
  const useName = names.find(n => n.kind !== 'src');
  const srcName = names.find(n => n.kind === 'src');
  // 分野：名前（「その他」も）があればその分野、なければ分野のことば（年金・自衛隊・返済など）
  const theme = (useName && model.useById.get(useName.id)?.theme) || matchTheme(q, ctx);
  // 制度の名前（「持続化補助金はまだ申し込める？」の「持続化補助金」）。予算の名前が出てくる質問は、予算として答える
  const named = names.length ? [] : namedPrograms(q, ctx);
  const callQ = OPEN_RE.test(rest);
  const ofNamed = (ps: readonly Program[] = named): ChatReply => ansNamed(ps, q, ctx, callQ);
  // 話題か地域を言って補助金を聞かれたとき（「省エネの補助金は？」「空き家の補助金はある？」「大阪府の補助金は？」）：
  // 題や対象にそのことばが入っている補助金・助成金を、件数と名前で答える（grantTopic.ts。読めない質問は null で、下の決まりへ）
  const tools: TopicTools = {
    isTopic: topicRun,
    named,
    byName: name => namedPrograms(name, ctx),
    hits,
    one: ofNamed,
    amtState: p => amtState(p, ctx),
    list: aud => ansPrograms(aud, ctx)
  };
  // 締切の日も言って聞かれたら（「明日締切の補助金は？」「来年1月に締め切る東京都の補助金は？」）、その日のあいだに締め切るもの
  const about = dueAnswer(q, ctx, tools) ?? grantTopicAnswer(q, ctx, tools);
  if (life) return about ? sceneFirst(life, about, ctx) : ansLife(life, ctx);
  if (about) return about;
  // 自分に合うものを聞かれたとき（「私に合う制度は？」「うちで使える補助金は？」）。「私立高校」「私塾」の「私」、「補助金のうち」「そのうち」の「うち」ではない
  if (/私(?![立学鉄道有費設塾募])|わたし|自分(?!史)|(?<!の)うち(?=[のでにはがもって、\s])/.test(rest) && /制度|補助金|助成|給付|使える|もらえる|合う/.test(rest)) return ansMatched(ctx);
  // 制度・動きを聞くことばのほかに、規則の知らない話題のことば（「半導体に関する最近の動きは？」の「半導体」）があり、
  // そのことばでサイトの中をさがして当たるものがあれば、話題を外した一覧を答えにせず、さがすボタンを先に、一覧を開くボタンを2つめに出す
  // （画面は動かさない）。そうでなければ、いつもの答え（handOff）
  if (named.length) {
    const one = ofNamed();
    // 制度に使っている国のお金を聞かれたとき（「児童手当の予算は？」「生活保護にいくら使っている？」）は、制度の説明では答えにならない。
    // 予算のデータは制度ごとではないので、制度の名前でさがすボタンを先に、制度の一覧を2つめに。もらえる額の質問（「いくら出る？」）は、制度の答え
    // さがすことばは、制度の名前そのもの（「持続化補助金（創業型）」。かっこや「の」が入っていても、そのまま）か、打ったままのまとまりだけ。
    // 語の一部になるなら、制度の答え
    if (!spentOn(rest, named)) return one;
    const body = q.replace(/[?？!！。\s]+$/, '').replace(SPEND_TAIL, '').trim();
    const name = named.find(p => p.name === body)?.name;
    const words = name ?? searchWords(body);
    const runs = wholeRuns(q);
    return handOff(name || words.split(' ').every(w => runs.includes(w) && topicRun(w)) ? words : '', one, hits);
  }
  // 法律の名前（「児童手当法は成立した？」「子ども・子育て支援法の改正は？」）。名前の中の「手当」「支援」は、制度を聞くことばではない
  const law = LAW_RE.exec(q)?.[0];
  if (PROGRAM_RE.test(law ? blank(rest, q.indexOf(law), law.length) : rest)) {
    const aud = matchAud(q);
    // 「年金はいくらもらえる？」：もらえる額は、このサイトのデータに無い。いま受け付けている制度の一覧でも、予算の額でも答えない
    if (useName && aud === 'all' && !ASKS_PROGRAM_RE.test(rest)) return ansSearch(namedRun(q, useName) ?? '');
    // 立場を言わずに、いま受け付けている制度を聞かれたとき（「いま受付中の補助金は？」）
    const list = callQ && aud === 'all' ? ansCalls(ctx) : ansPrograms(aud, ctx);
    const all = topicWords(q, model.programs);
    const topic = all
      .split(' ')
      .filter(w => !COMMON_RUN.test(w))
      .join(' ');
    // ほかの話題もあって、そのまま当たるなら、だれが・何をのことばも入れてさがす（「経営の相談に使える制度は？」→「経営 相談」）
    const words = topic && topic !== all && hits(all) ? all : topic;
    return handOff(words, broad(list, words, q), hits);
  }
  if (/きょう|今日|けさ|今朝|まとめ/.test(rest)) return ansBrief(ctx);
  if (law || /最近|動き|ニュース|法律|法案|成立|決定/.test(rest) || (theme && /改正/.test(rest))) {
    // 「審議中の法律は？」「否決された法案は？」「補正予算はいつ成立する？」は、成立した法律の一覧や最近の動きでは答えられない
    const pending = PENDING_RE.test(rest);
    const list = ansUpdates(theme, (!!law || /成立|公布|法律|改正/.test(rest)) && !pending, ctx);
    // 分野のことば（社会保障・防衛・医療など）があれば、その分野の動き。ほかの話題のことば（「消費税」も）は、さがすボタンを先に
    const words = law ?? (theme ? '' : topicWords(q, model.programs));
    return handOff(words, broad(list, words, pending ? null : ''), hits);
  }
  // ほかの年度の額を聞かれたか（「去年の防衛費は？」「令和7年度の税収は？」）
  const year = otherYear(q, model.fy.years.at(-1) ?? 0, ctx.today);
  const ofTheme = (id: string): ChatReply => inYear(year, yearlyOf(model.useById.get(id)), ansTheme(id, ctx), ctx);
  // 年齢・保険料・条件・対象を聞く質問（「年金は何歳から？」「介護保険料はいくら？」）に、使いみちの額で答えない（税は、どんな税かの説明があるので答える）
  if (NOT_MONEY_RE.test(rest) && !SPEND_RE.test(rest) && names[0]?.kind !== 'src' && (names.length || theme)) return ansSearch(namedRun(q, names[0]) ?? searchWords(q));
  // 国の予算の全体（「国の予算はいくら？」「去年の予算は？」）
  if (asksTotal(q)) return ansTotal(year, ctx);
  // 使いみちか財源かは、「全体のどれくらい」のような言い方ではなく、名前で決める。
  // 財源の名前が出てこなければ使いみちとして答える。両方が出てくるときは、先に出てくるほう。
  // ただし「国の借金の返済」「国債の利払い」は、財源の国債ではなく、使いみちの国債費（利子だけなら、その内訳）
  if (/金利|利率|利回り/.test(rest)) return ansSearch(searchWords(q));
  const debtSpend = /返済|利払|利子|利息|償還/.test(rest) && model.useById.has('debt');
  const src = srcName && !debtSpend && (!useName || srcName.at < useName.at) ? model.srcById.get(srcName.id) : undefined;
  if (src) {
    // 税の率が変わるかを聞かれたとき（「消費税はいつ下がる？」）は、その税を変える、成立した法律で答える。無ければ、予算の答え
    const changed = TAX_CHANGE_RE.test(rest) ? taxLaw(src, ctx) : undefined;
    if (changed) return ansUpdate(changed, ctx);
    return year ? inYear(year, yearlyOf(src), ansRevenue(src, false, ctx), ctx) : ansRevenue(src, false, ctx, src.id === 'bond' && asksBalance(q));
  }
  if (useName) {
    const u = model.useById.get(useName.id);
    const it = useName.item ? u?.drill?.items.find(x => x.id === useName.item) : undefined;
    if (u && it) return inYear(year, yearlyOf(it), ansItem(u, it, ctx), ctx);
    // 使いみちと同じ名前の内訳（地方交付税）のページの「AIに聞く」は、その内訳のこと（使いみちで答えると、金額もページも、見ていたものと別になる）
    const here = state.view === 'flow' && /について/.test(rest) ? u?.drill?.items.find(x => x.id === state.arg && x.name === u.name) : undefined;
    if (u && here) return ansItem(u, here, ctx);
    return ofTheme(useName.id);
  }
  if (debtSpend) {
    const debt = model.useById.get('debt');
    const interest = /利払|利子|利息/.test(rest) && !/返済|償還/.test(rest) ? debt?.drill?.items.find(x => x.name.includes('利子')) : undefined;
    return debt && interest ? inYear(year, yearlyOf(interest), ansItem(debt, interest, ctx), ctx) : ofTheme('debt');
  }
  // 子ども・子育ての予算は、社会保障の全体ではなく、その内訳。「こども家庭庁」「子ども食堂」のようにほかの語になっていれば、
  // 分野ごとの予算では答えられない（どの額も、聞かれたものの額ではない）
  const child = theme === 'social' || (!theme && SPEND_RE.test(rest)) ? CHILD_RE.exec(q) : null;
  if (child?.[1]) return ansSearch(child[0]);
  const social = child ? model.useById.get('social') : undefined;
  const care = social?.drill?.items.find(x => CHILD_RE.test(x.name));
  if (social && care) return inYear(year, yearlyOf(care), ansItem(social, care, ctx), ctx);
  if (theme) return ofTheme(theme);
  // 名前の出てこない財源の質問（「税収はどこから来ている？」「税金はいくら？」「一番多い税は？」）は、財源をすべて並べて答える。
  // 「税金が一番使われているのは？」のように使いみちを聞くときは、財源では答えない
  const taxQ = /税/.test(rest) && !/使|支出/.test(rest);
  const topTax = taxQ && BIGGEST_RE.test(rest);
  const anyLaw = taxQ && !topTax ? anyTaxLaw(q, ctx) : undefined;
  if (anyLaw) return ansUpdate(anyLaw, ctx);
  // 予算のデータに無い税（「固定資産税はいくら？」「定額減税は今年で終わる？」）
  const tax = taxQ && !topTax ? taxNamed(q) : undefined;
  if (tax) return ansOtherTax(tax, q, ctx);
  if (taxQ || /税収|財源|どこから|発行/.test(rest)) return inYear(year, taxYearly(ctx), ansRevenue(undefined, topTax, ctx), ctx);
  if (BIGGEST_RE.test(rest)) return ansBiggest(ctx);
  return ansSearch(searchWords(q));
}

/**
 * 決まった規則では答えられない質問：そう1行で言い、質問のことばでサイトの中をさがすボタンを出す（画面は動かさない。
 * ボタンは actions に置くので、かんたん応答では、押されたときだけ動く：chat/controller.ts）。
 * さがすことばが2字に満たなければ（「の」「は？」）、さがすボタンは出さない。also があれば、2つめのボタン（制度や動きの一覧を開く）
 */
function ansSearch(words: string, also?: ReplyAction): ChatReply {
  const more = also ? [also] : [];
  if ([...words].length < 2) return more.length ? { text: UNKNOWN_LINE, actions: more } : { text: UNKNOWN_LINE };
  return { text: `${UNKNOWN_LINE}下のボタンで、サイトの中を「${words}」でさがせます。`, actions: [{ label: searchLabel(words), run: { kind: 'search', query: words } }, ...more] };
}

const UNKNOWN_LINE = 'この質問には、決まった規則では答えられません。';

/**
 * 制度の一覧の答え（list）に、聞かれた話題や条件では絞っていないことを、先に言う（一覧が、聞かれたことの答えに見えないように）。
 * words は、サイトの中をさがしても当たらなかった話題のことば（当たれば、さがすボタンを先に出す：handOff）。
 * 話題も条件も言われていなければ（「いま受付中の補助金は？」「中小企業が使える制度は？」）、そのまま。q が null なら、絞っていないと分かっているとき
 */
const broad = (list: ChatReply, words: string, q: string | null = ''): ChatReply => {
  // 立場のことば（「会社員」）は、一覧が答えている
  const left = words.split(' ').filter(w => w.replace(AUD_WORDS, ''));
  const said = left.length ? `${left.map(w => `「${w}」`).join('')}では、絞っていない一覧です。` : !words && (q === null || unread(q)) ? UNREAD_LINE : '';
  return said ? { ...list, text: `${said}\n${list.text}` } : list;
};
const UNREAD_LINE = '聞かれた話題や条件では、絞っていない一覧です。';
/** 制度の一覧を聞く質問の、だれが・何を（「事業を広げるとき」「従業員を増やしたいとき」）。これだけでは、サイトの中をさがしても、聞かれたことに近づかない */
const COMMON_RUN = /^(?:事業所?|従業員|社員|職員|スタッフ|店舗|経営|仕事)$/;
/**
 * 制度を聞く名詞より前に、一覧が答えていない話題や条件が残っているか：読み取れなかった語（「若い人」「猫」）と、
 * 金額・人数・年齢の条件（「100万円以上の」「65歳以上の」）。たずねることば・立場（known）・受付中のことは、一覧が答えている（NOT_TOPIC）
 */
function unread(q: string, known = AUD_WORDS): boolean {
  const last = [...q.matchAll(ASK_NOUN_RE)].at(-1);
  const head = q
    .slice(0, last?.index ?? 0)
    // 立場（matchAud）と、このサイトのこと・ようすの言い方は、一覧が答えている
    .replace(known, ' ')
    .replace(/このサイト|^サイト|(?:具体的|一般的|基本的|正式|可能|必要|実際|身近)な?/g, ' ')
    // 「使える」「申請できる」「もうすぐ締め切られる」「いちばん早く締め切る」は、一覧のこと
    .replace(/(?:(?:いちばん|一番|最も|もっとも)?(?:早く|早い|先に)(?=締め?切|しめきり|〆切|終わ)|もうすぐ|まもなく|受付|受け付け|募集|終わ|終了|(?:申請)?期限|締め?切|近[いく]|迫)[ぁ-ん]*/g, ' ')
    .replace(/(?:に|が|で|は|も|を)?(?:いま|今|すぐ)?(?:使|利用|活用|併用|受給|受け|申請|応募|申し?込)[ぁ-ん]+/g, ' ');
  return LIMIT_RE.test(q) || ORDER_RE.test(q) || saysDay(q) || [...head.matchAll(RUN_RE)].some(([run]) => !onlyNotTopic(run) && !ONE_CHAR_WORDS.has(run) && run !== '人');
}
/** 立場を言うことば（matchAud が読むもの）と、それに続く「の人」「向けの」 */
const AUD_WORDS =
  /(?:子育て|子ども|こども|子供|小さ[いな]|会社(?:員|で働く|で働いている|に勤める|に勤めている)|中小|小規模|個人|一般|(?:地方)?自治体|市町村|NPO|ＮＰＯ|フリーランス|事業|企業|会社|お?店|団体|法人|家庭|出産|医療費|学び)(?:中|世帯|家庭|事業者|事業主|事業|企業|会社|法人|者|主)*(?:の?(?:人|方|親)(?=[がのにでは]))?(?:向け|むけ|対象)?/g;
/** 事業者を言うことば。締切の近いものの答えは立場で絞らないが、受付中の補助金はどれも事業者・団体が申請するものなので、これだけなら言い足さない */
const FIRM_WORDS =
  /(?:小さ[いな]|中小|小規模|個人(?=事業)|フリーランス|事業|企業|会社(?!員|で働|に勤)|お?店|団体|法人|NPO|ＮＰＯ)(?:事業者|事業主|事業|企業|会社|法人|者|主)*(?:の?(?:人|方)(?=[がのにでは]))?(?:向け|むけ|対象)?/g;
/** 金額・人数・年齢の条件（一覧は、これでは絞っていない） */
const LIMIT_RE = /[0-9０-９〇一二三四五六七八九十百千]+(?:[千万億]*円|人|名|歳|才)/;
/** 並べ方や、いちばんのものを聞くことば（「一番上限が高いのは？」「上限が高い順に」） */
const ORDER_RE = /(?:一番|いちばん|最も|もっとも)[^?？、。]{0,8}(?:高|多|大き|もらえ|お得|人気)|(?:高い|多い|大きい|人気)順/;
/** まだ終わっていない・通らなかった法案や予算を聞くことば（成立した法律と最近の動きの一覧では、答えにならない） */
const PENDING_RE = /審議中|継続審議|否決|廃案|撤回|採決|可決|提出(?:され|した|中)|未成立|いつ(?:成立|決ま|可決)/;

/** 額ではなく、年齢・保険料・条件・対象や、人のことを聞くことば（予算の答えは、その質問の答えにならない。「防衛大臣は誰？」に、防衛関係費の額） */
const NOT_MONEY_RE = /締め?切|しめきり|申請(?:期限|期間)|いつまで|何歳|何才|[0-9０-９]+[歳才]|保険料|条件|対象|要件|資格|手続|(?:誰|だれ)(?!.*(?:もらえ|使え|受け取|受けられ))|(?:大臣|政務官|長官)(?!.*(?:予算|いくら))/;

/** 予算の名前（name）の入った、打ったままの語（「介護保険料」）。名前が無ければ undefined */
function namedRun(q: string, name: BudgetName | undefined): string | undefined {
  if (!name) return undefined;
  let from = name.at;
  let to = name.at + name.len;
  while (from > 0 && HARD_CHAR.test(q[from - 1]!)) from--;
  while (to < q.length && HARD_CHAR.test(q[to]!)) to++;
  return q.slice(from, to);
}
/** 語の続きになる字（漢字・カタカナ・英数字） */
const HARD_CHAR = /[\p{Script=Han}ァ-ヶー々a-zA-Z0-9ａ-ｚＡ-Ｚ０-９]/u;

/**
 * 子ども・子育てを言うことば（児童福祉・児童虐待などは、社会保障の全体のまま）。(1) は、続きの漢字とカタカナ（「家庭庁」「食堂」）。
 * 「子育て支援」「少子化対策」「子育て世帯」のように、分野を言う続きは入れない
 */
const CHILD_RE = /(?:子育て|子ども|こども|子供|少子化)(?:政策|対策|施策|支援|関連|関係|世帯|予算|費)*([\p{Script=Han}ァ-ヶー]*)/u;

/**
 * 制度に使っている国のお金を聞くことば（「の予算」「への支出」「にいくら使っている」「にどれくらいかけた」）。
 * もらえる額を聞く「はいくら出る」「いくら払われる」「いくらもらえる」、「を使って」「を使った」「何に使う」、「対象になる費用」は、ここに入れない（制度の答え）。
 * 「に使われている」は、制度の名前のすぐあとのときだけ（spentOn）
 */
const SPEND_RE = /予算|支出|(?:に|へ)(?:いくら|どれくらい|どのくらい|どれだけ)(?:の(?:お金|予算)を?)?(?:使|かけ)/;
const USED_RE = /(?:に|へ)使われ/g;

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
 * 逆に、一覧の語だけでできた話題（「情報公開」は「情報」＋「公開」）と、数の言い方と同じ形の名前（「千歳」「八代」「三次」は、漢数字＋数える語）は、
 * 話題として読まず、一覧で答える（これも README に書いた限り）。
 * かなの入った語（大きい・新しい・主な・おすすめ・利用できる）は、かなの所でまとまりが切れて話題にならないので、ここには書かない。
 * 1字の語（今・新・各・旧・再など）は、ほかの語とつながったときだけ外す（「今国会」「新制度」「旧制度」「再申請」。1字だけのまとまりは、もとから話題にしない）
 */
const NOT_TOPIC: readonly string[] = [
  // 時
  '今日|本日|昨日|明日|今朝|今夜|今週|先週|来週|今月|先月|来月|今年度|来年度|前年度|昨年度|本年度|年度末|今年|来年|昨年|去年|年内|年末|年始|年明|月末|月内|月初|年初|週末|年度|最近|直近|最新|現在|今後|今回|前回|次回|初回|当面|近日|先日|今期|期間|時期|当初|毎年|毎月|毎週|毎日|先々週|先々月|再来週|再来月|再来年|一昨年|一昨日|上半期|下半期|四半期|半期|上期|下期|前半|後半|年間|月間|週間|期末|数年|数日|数週|数カ月|数ヶ月|過去|以前|以降|以内|将来|現状|現行|通年|平日|休日|祝日|上旬|中旬|下旬|春|夏|秋|冬|内|中|来|昨|末|初',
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
 * まとまりのすぐあとのかなが、ちょうど助詞（「はまだ」「はいま」も）なら、そこで語が終わっている（「半導体の」「AIに関する」「半導体って」）。
 * 助詞で始まるだけのかな（「利用できる」「支払ってもらえる」「返済のいらない」）は、語の途中なので入れない
 */
const PARTICLE_AFTER = new RegExp(`^(?:${PARTICLE}|って)(?:いま|まだ)?$`);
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
    const endsWord = after ? PARTICLE_AFTER.test(after) : bound(q[end]);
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
export const topicRun = (r: string): boolean => [...r].length >= 2 && !/^[0-9０-９]+$/.test(r) && !onlyNotTopic(r);

/** 制度・動きを聞く名詞（L：この最後のものより前に始まるまとまりだけが、話題になりうる） */
const ASK_NOUN_RE = /補助金|助成金|助成|給付金|給付|交付金|支援金|支援|手当|制度|申請|公募|動き|ニュース|法律|法案/g;

/**
 * 制度・動きを聞く質問の、話題のことば（「半導体に関する最近の動きは？」→「半導体」、「高校の授業料の支援は？」→「高校 授業料」）。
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

/** 「さがす」の画面と同じ決まりでさがす、手元の4種類（政策の動き・追える案件・制度と補助金・予算の項目）。データと日付が変わるまで作り直さない */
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

/** さがすの画面が要るときに読む、大きな3種類（事業・支出先・国のデータの目録。data/lazy.ts。一度読んだものは覚えている） */
type LaterCorpus = () => Promise<Corpus>;
const LATER: readonly LaterCorpus[] = [() => loadRsIndex().then(projectsCorpus), () => loadRsPayees().then(payeesCorpus), () => loadCatalog().then(datasetsCorpus)];

/**
 * 大きな3種類の読み込みを、答えるまでに待つ長さ（ミリ秒）。読み込みそのものは、止まった通信は1つごとに15秒たってから失敗とし、遅い回線では120秒まで続く
 * （data/load.ts の LARGE_LIMITS）ので、答えはそれを待たない。過ぎたら、大きな3種類には当たらなかったものとして答える（さがすボタンを先に出さない、
 * 前の回と同じ文）。ただし、画面を動かす操作は、押したときだけ動くボタンにする（lateReply）。読み込みは続き、次の質問とさがすの画面で使う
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

/** 大きな3種類を順に読んで、words に当たるものがあるか（当たったところでやめる。読めなかったものは、当たらなかったものとする） */
async function laterHits(words: string, later: readonly LaterCorpus[]): Promise<boolean> {
  for (const load of later) {
    const c = await load().catch(() => null);
    if (c && anyHit([c], words)) return true;
  }
  return false;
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

/**
 * 話題のことば（words）でさがすボタンを先に出すか、いつもの答え（list）を返すか。さがすボタンを先に出すのは、
 * ことばがあり（topicWords・SPEND_TAIL で決めた、打ったままのまとまり）、サイトの中をさがして当たるものがあるときだけ（空の結果へは連れて行かない）
 */
const handOff = (words: string, list: ChatReply, hits: SiteHits): ChatReply => (words && hits(words) ? ansSearch(words, list.action) : list);

/** 問いの終わりの、たずねることば（「にいくら払った？」「はいまどの段階？」「について教えて」）。前に助詞があるものだけ */
const ASK_TAIL = /(?:に|へ|は|が|を|で|って|とは|では|には|について|の)(?:いま|今)?(?:いくら|いくつ|どれ|どの|どう|どこ|だれ|誰|何|なに|なん|いつ|教えて|おしえて|知りたい|説明|わかりやすく|見せて|みせて).*$/;

/** かなで終わる名詞（「手続きは？」の「は」を、助詞として外すため） */
const OKURI_END = '手続き|見直し|引き上げ|引き下げ|値上げ|値下げ|賃上げ|締め切り|受け付け|申し込み|取り組み|仕組み|しくみ|動き|違い|ちがい|支払い|働き|使いみち|暮らし|くらし|子育て|子ども|こども|まちづくり|ものづくり';
/**
 * 横断検索に渡す、質問のことば（打ったことばのまま。問いの終わりのたずねることばと記号を外す）。
 * 「三菱重工業にいくら払った？」→「三菱重工業」、「令和9年度予算はいまどの段階？」→「令和9年度予算」、「電通への支出は？」→「電通」。
 * かなでないことばのあいだの「の」は、空白にする（「半導体の事業は？」→「半導体 事業」。空白で区切ったことばは、どれも含むものが当たる）
 */
export function searchWords(q: string): string {
  const s = q
    .replace(/[?？!！。]+/g, ' ')
    // 締切の近さは、さがすことばではない（「締切が近い意見募集は？」→「意見募集」）
    .replace(/の?(?:締め?切り?|しめきり|〆切り?|期限)[がの]?(?:近い|近く|迫った|迫っている|間近な?の?)(?:もの|の)?(?=[はを]?\s*$|[^ぁ-ん])|(?:もうすぐ|まもなく|そろそろ)(?:締め?切られる|締め?切りの?|終わる|終了する)/g, ' ')
    .trim()
    .replace(ASK_TAIL, '')
    .replace(new RegExp(`(?<=[^ぁ-ゟ]|${OKURI_END})(?:は|って|とは|について)$`), '');
  // 支出先の名前のあとの「への支出」「の支出額」「への支払いは」（「電通への支出は？」→「電通」）。
  // 外すと2字に満たないとき（「国の支出は？」の「国」）は外さない（「国 支出」でさがす）
  const cut = s.replace(/(?<=[^ぁ-ゟ\s])(?:への|に対する|の)(?:支出|支払い?)額?(?:は|って|とは)?$/, '');
  const t = ([...cut.trim()].length >= 2 ? cut : s)
    .replace(/(?<=[^ぁ-ゟ\s])の(?=[^ぁ-ゟ\s])/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return [...t].slice(0, ACTION_LABEL_RULE.searchQueryMax).join('').trim();
}

/** 使いみち・内訳・財源の、年度ごとの額（fiscal.ts） */
const yearlyOf = (x: FlowUse | DrillItem | FlowSource | undefined): Yearly => ({
  name: (x && 'long' in x && x.long) || x?.name || '',
  okuPrev: x?.exact?.okuPrev,
  trend: x && 'trend' in x ? x.trend : undefined
});
/** 税収の、年度ごとの額（税目の前年度の正確な金額の合計と、推移） */
function taxYearly({ model }: ChatContext): Yearly {
  const prev = model.budget.src.filter(s => s.tax).map(s => s.exact?.okuPrev);
  return {
    name: '税収',
    okuPrev: prev.length && prev.every(v => v != null) ? prev.reduce((a, v) => a + v, 0) : undefined,
    trend: model.budget.tiles.find(t => t.label === '税収')?.series
  };
}
/**
 * ほかの年度（year）の額を聞かれたら、その年度の額（または、データに無いこと）を先に言い、いまの年度の答え（now）を、その年度の名前を言ってから続ける。
 * year が無ければ、now のまま
 */
function inYear(year: number | null, of: Yearly, now: ChatReply, ctx: ChatContext): ChatReply {
  if (!year) return now;
  const { fy, budget } = ctx.model;
  const stat = budgetLinks(ctx, ['mof-stat19']) ?? [];
  return {
    ...now,
    text: `${yearLine(of, year, budget.fy)}\n${fy.label}の予算では、${now.text}`,
    sources: [...(now.sources ?? []), ...stat.filter(s => !now.sources?.some(o => o.url === s.url))]
  };
}

/** 国の予算の全体：いくらか、前の年度からの増減、10年の推移、大きい使いみち */
function ansTotal(year: number | null, ctx: ChatContext): ChatReply {
  const { model } = ctx;
  const { fy } = model;
  const total = totalYearly(model.budget.fy);
  // まだ額の無い、先の年度は、その予算の案件がいまどの段階か
  const plan = year && year > (fy.years.at(-1) ?? year) ? watchAnswer(`${fyLabel(year)}予算はどうなった？`, ctx) : null;
  if (year && plan) return { ...plan, text: `${yearLine(total, year, model.budget.fy)}\n${plan.text}` };
  const change = changeOf(model.budget, { id: 'pool', kind: 'pool' });
  const [y0, y1] = [fy.years.at(-fy.trend.length), fy.years.at(-1)];
  const [a, b] = [fy.trend[0], fy.trend.at(-1)];
  const big = ansBiggest(ctx);
  const text = [
    `${total.name}は${amountText({ v: fy.total, exact: fy.exact })}です（${fy.label}の当初予算）。${changeLine(change)}`,
    ...(y0 != null && y1 != null && y0 !== y1 && a != null && b != null ? [`当初予算の推移では、${fyLabel(y0)}が${amountText({ v: a })}、${fyLabel(y1)}が${amountText({ v: b })}です。`] : []),
    big.text
  ].join('\n');
  return {
    ...big,
    text: year ? `${yearLine(total, year, model.budget.fy)}\n${text}` : text,
    action: { label: 'お金の流れを表示', run: { kind: 'view', view: 'flow' } },
    sources: budgetLinks(ctx, ['mof-gaisan', change ? fy.exact?.src : undefined, 'mof-stat19'])
  };
}

/** 分野を聞かれたとき。id は分野（使いみち）の id */
function ansTheme(id: string, ctx: ChatContext): ChatReply {
  const { model } = ctx;
  const { fmt, fy } = model;
  const u = model.useById.get(id);
  if (!u) return { text: NOT_IN_DATA };
  const items = u.drill ? [...u.drill.items].sort((a, b) => choOf(b) - choOf(a)) : [];
  const rel = pickByTheme(model.updates, u.theme, 1, ctx.today)[0];
  // 金額・割合・1人あたりは、公表の正確な金額から（お金の流れの画面と同じ書き方。億円は公表の金額を億円に四捨五入したもの）。
  // 1人あたりは、総人口（人口推計）で割った値なので「人口1人あたり」と言う（国民だけで割ったものではない）
  let text = `${u.long || u.name}は${amountText(u)}で、一般会計の${fmt.pct(choOf(u))}にあたります。人口1人あたりにすると${fmt.pc(choOf(u))}です。`;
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
  if (rel) text += `\n関連する最近の動きは${aiMark(aiTitle(rel))}「${rel.title}」${stageNote(rel, ctx)}です。`;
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
  let text = `使いみちでいちばん大きいのは${a.name}の${amountText(a)}で、全体の${fmt.pct(choOf(a))}です。`;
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
    text: `${it.name}は${amountText(it)}で、${u.long || u.name}の中の${sharePct(uv > 0 ? choOf(it) / uv : 0)}にあたります。${changeLine(change)}${it.desc ? '\n' + it.desc : ''}`,
    action: { label: `お金の流れ › ${u.name} › ${it.name} を表示`, run: { kind: 'flow', id: it.id, drill: false } },
    figure: { title: `${u.name}の内訳`, items: items.map(i => ({ name: i.name, v: choOf(i), theme: u.theme })) },
    source: model.fy.srcDrill,
    sources: budgetLinks(ctx, [it.src, change ? it.exact?.src : undefined])
  };
}

/**
 * 税の率などが変わるかを聞くことば（「いつから下がる」「減税は」「ゼロになる」「1%はいつから」）。
 * 税収の増減（「税収は上がった？」）と、その税の始まり（「いつからある？」）は、率が変わるかのことではない
 */
const TAX_CHANGE_RE =
  /^(?!.*(?:税収|収入)).*(?:下が|上が|[下上]げ|減税|増税|ゼロ|なくな|変わ|変更|(?:[%％]|無料|どう|いくら)(?:に|と)?な[るっり]|いつ(?:から|まで)(?!あ[るっり]|始|はじ|導入))/s;

/** 税 one の率などを変える、成立した法律（題に、その税の名前があるもの）のうち、いちばん新しいもの */
const taxLaw = (one: FlowSource, ctx: ChatContext): UpdateItem | undefined =>
  one.tax ? ctx.model.visibleUpdates.find(u => u.type === 'tax' && isPassedLaw(u) && u.title.includes(one.name)) : undefined;

/**
 * 税の名前を言わずに、税が下がるか・変わるかを聞かれたとき（「減税はいつから？」「税金はいつ下がる？」）の、いちばん新しい法律。
 * ほかの税の名前（「ガソリン税」「相続税」）や、税のほかの話題（「電気代」）を言っていれば undefined（ちがうことの答えになる）。
 * 増税を聞かれたときも（法律が、上げるものか下げるものかは、データからは分からない）
 */
function anyTaxLaw(q: string, ctx: ChatContext): UpdateItem | undefined {
  const rest = q.replace(/減税|増税|税金|税率|税制|税負担/g, '　');
  if (rest.includes('税') || /増税|上が|上げ/.test(q) || !TAX_CHANGE_RE.test(q) || wholeRuns(rest).some(topicRun)) return undefined;
  return ctx.model.visibleUpdates.find(u => u.type === 'tax' && isPassedLaw(u));
}

/**
 * 借金の全部（残高）を聞いているか（「国の借金は全部でいくら？」「国債の残高は？」「借金はいくら？」）。
 * 「国債（借金）は全体のどれくらい？」「新しい借金は？」は、今年度の財源としての国債のこと
 */
const asksBalance = (q: string): boolean =>
  /残高|累計|累積|たま(?:って|った|り)/.test(q) ||
  (!/全体の|割合|占め|発行|新し|新規|国債[（(]借金/.test(q) && (/全部|ぜんぶ|総額|合計/.test(q) || (/借金/.test(q) && /いくら|どれ?くらい|どのくらい|何兆/.test(q))));

/**
 * 質問が名前で言っている、税や減税（「固定資産税」「定額減税」「ふるさと納税」）。税の全体を言うことば（「国税」「税金」「減税」「直接税」）は undefined。
 * 予算のデータにある税（消費税・所得税・法人税・その他の税）は、ここへ来る前に名前で答えている
 */
function taxNamed(q: string): string | undefined {
  for (const [run] of q.matchAll(/ふるさと納税|たばこ税|[\p{Script=Han}ァ-ヶー]+税(?![\p{Script=Han}])/gu)) {
    if (!/^(?:国|地方|租|[直間]接|新|重|各|他|諸|全|総|主要|納|増|減|脱|節|課|非課|免|年|今年度?|来年度?|昨年度?|去年|一番|大)税$/.test(run)) return run;
  }
  return undefined;
}

/**
 * 予算のデータに無い税（name）を聞かれたとき。額を聞かれたら、その税だけの額は無いと言い、入っている財源（「相続税」は「その他の税」）か、
 * 財源の全体を続ける。ほかのこと（「廃止はどうなった」「いつまで続く」「って何」）は、答えられないと言って、その名前でさがすボタン
 */
function ansOtherTax(name: string, q: string, ctx: ChatContext): ChatReply {
  // 「定額減税」の「額」は、名前の一部
  if (!/いくら|税収|額|どれ?くらい|どのくらい|何[兆億]|割合/.test(q.replace(name, ''))) return ansSearch(name);
  const inside = ctx.model.budget.src.find(s => s.tax && s.desc.includes(name));
  const list = ansRevenue(inside, false, ctx);
  return {
    ...list,
    text: `「${name}」だけの額は、このサイトのデータにありません（お金の流れは、国の一般会計の予算です）。${inside ? `「${inside.name}」に入っています。` : ''}\n${list.text}`
  };
}

/** その法律と、いつからかの1文（予算のデータの税率は、成立したばかりの法律をまだ含まない） */
const taxLawLine = (u: UpdateItem, ctx: ChatContext): string =>
  `\n関連する法律は${aiMark(aiTitle(u))}「${u.title}」${stageNote(u, ctx)}です。${u.qa?.when ? `${aiMark(aiWritten(u))}${u.qa.when}` : ''}`;

/**
 * 財源の答え。one があればその財源を（その税を変える法律が成立していれば、それも）、なければ財源をすべて大きい順に並べる。
 * topTax（「一番多い税は？」）のときは、税でいちばん大きいものを先に言い、そのページを開く。
 * 国債の額は、その年度に新しく発行する額（いままでの借金の残高ではない）。残高を聞かれたら（balance）、データに無いと先に言う
 */
function ansRevenue(one: FlowSource | undefined, topTax: boolean, ctx: ChatContext, balance = false): ChatReply {
  const { model } = ctx;
  const { fmt, fy } = model;
  const src = model.budget.src;
  if (one) {
    const change = changeOf(model.budget, { id: one.id, kind: 'src' });
    const law = taxLaw(one, ctx);
    return {
      text:
        (balance ? '国の借金の残高（いままでに借りて、まだ返していない額の全部）は、このサイトのデータにありません。\n' : '') +
        `${one.name}は${amountText(one)}で、一般会計の財源の${fmt.pct(choOf(one))}です。${one.id === 'bond' ? `${fy.label}に新しく発行する額で、借金の残高ではありません。` : ''}` +
        `${changeLine(change)}${one.desc}${law ? taxLawLine(law, ctx) : ''}`,
      action: { label: `お金の流れ › ${one.name} を表示`, run: { kind: 'flow', id: one.id, drill: false } },
      ...(law ? { actions: [openUpdate(law)] } : {}),
      source: `出典：${fy.srcChip}`,
      // 税目ごとの金額は「予算のポイント」、国債とその他収入は「歳入歳出概算」。前年度との比較は、正確な金額の資料
      sources: budgetLinks(ctx, [one.tax ? 'mof-point' : 'mof-gaisan', change ? one.exact?.src : undefined])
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

/** いくつかの項目の増減を足す（千円の整数どうし。率は、前年度の合計に対する割合） */
function sumChange(cs: readonly Change[]): Pick<Change, 'sen' | 'rate'> {
  const sen = cs.reduce((a, c) => a + c.sen, 0);
  const prevSen = cs.reduce((a, c) => a + Math.round(c.prevOku * 1e5), 0);
  return { sen, rate: prevSen > 0 ? (sen / prevSen) * 100 : null };
}

/**
 * まとめの答えのはじめの文。いつのまとめかを、データの日付で言う（「きょう」と言うのは、データの日付がきょうのときだけ。集めた時刻は分からないので「けさ」とは言わない）。
 *   ・まとめ（briefing.json）から：その日付（date。なければ generatedAt の日本時間の日）。きょうでなければ、何日前のもので、きょうの分ではないことを言う
 *   ・まとめの項目が一覧に見つからず、直近1週間の動きから選んだとき（resolveBriefing）：いちばん新しい動きの日付まで、と言う
 * 日付が読めなければ、日付を言わない
 */
export function briefLead(briefing: Briefing | null, tops: readonly { update: Pick<UpdateItem, 'id' | 'date'> }[], today: string): string {
  const n = tops.length;
  const fromBriefing = !!briefing && tops.some(t => briefing.items.some(i => i.id === t.update.id));
  if (!fromBriefing) {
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
  waiting: '動きのまとめは、まだ読み込んでいるところです（読み込めたら、もう一度聞いてください）。',
  failed: '動きのまとめを読み込めませんでした（下のボタンで、もう一度読み込めます）。'
} as const;

/**
 * 「きょうのまとめは？」。まとめのファイルが、まだ届いていない・読めなかったときは、そう言ってから、
 * 集めた動きから選んだもの（resolveBriefing。はじめの文は、そこから選んだと言う：briefLead）を答える。
 * 読めなかったときは、答えの下に、まとめだけを読み直すボタン（retryAct）
 */
function ansBrief(ctx: ChatContext): ChatReply {
  const { model } = ctx;
  const late = fileUnsure(model.data, 'briefing');
  const retry = late === 'failed' ? { actions: [retryAct('briefing')] } : {};
  const tops = resolveBriefing(model.data.briefing, model.updates).slice(0, 3);
  if (!tops.length) {
    const a = ansUpdates(undefined, false, ctx);
    // 届いたときに1回実行するのは action だけ（かんたん応答の actions は、押されたときだけ動く：chat/controller.ts）。まとめが無くても、政策の動きを開く
    return late ? { ...a, text: `${BRIEF_LATE[late]}\n${a.text}`, action: a.action ?? { label: '政策の動きを表示', run: { kind: 'updates', type: 'all', theme: 'all' } }, ...retry } : a;
  }
  const names = [...new Set(tops.flatMap(t => t.update.links.map(l => l.name)))].slice(0, 4);
  return {
    // AIが書いた行には、その行の頭に印（resolveBriefing の ai）
    text: `${late ? BRIEF_LATE[late] + '\n' : ''}${briefLead(model.data.briefing, tops, ctx.today)}\n${tops.map(t => `・${aiMark(t.ai)}${t.text}${stageNote(t.update, ctx)}`).join('\n')}`,
    action: { label: '政策の動きを表示', run: { kind: 'updates', type: 'all', theme: 'all' } },
    ...retry,
    source: names.length ? `出典：${names.join('、')}` : undefined,
    sources: updateLinks(tops.map(t => t.update))
  };
}

function ansUpdates(theme: ThemeId | undefined, lawsOnly: boolean, ctx: ChatContext): ChatReply {
  const { model } = ctx;
  const list = model.visibleUpdates.filter(u => (!theme || u.theme === theme) && (!lawsOnly || isPassedLaw(u))).slice(0, 4);
  if (!list.length) return { text: NOT_IN_DATA };
  const about = theme ? model.themeName(theme) + 'に関係する' : '';
  const head = lawsOnly ? `${about ? `${about}法律で、` : ''}最近、成立・公布され${about ? 'たもの' : 'た法律'}です。` : `${about || '最近の'}動きです。`;
  return {
    text: `${head}\n${list
      .map(u => {
        const s = stageWord(u, ctx);
        return `・${dayText(u.date, ctx.today)} ${aiMark(aiTitle(u))}${u.title}（${typeInfo(u.type).n}${s ? '・' + s : ''}）`;
      })
      .join('\n')}`,
    // 税の法律が入っていれば、「法律」で絞った一覧には並ばないので、絞らずに開く
    action: { label: '政策の動きを表示', run: { kind: 'updates', type: lawsOnly && list.every(u => u.type === 'law') ? 'law' : 'all', theme: theme ?? 'all' } },
    source: 'それぞれの一次情報は、一覧の各項目から開けます。'
  };
}

const openUpdate = (u: UpdateItem): ReplyAction => ({ label: 'この動きを開く', run: { kind: 'update', id: u.id } });

/** 題とみる、いちばん短い字数。短い題（「月例経済報告」）は、ことばとして聞いていることのほうが多い */
const PASTED_LEAST = 8;
/** 動きの題を、そのまま打って（貼って）聞かれたとき（「<題>」「<題>について教えて」）。題の一部や、ほかのことも聞く質問は、読まない */
function pastedUpdate(q: string, ctx: ChatContext): ChatReply | null {
  // 「…について」で終わる題もあるので、聞き方のことばは、少しずつ外してくらべる
  const said = q.replace(/(?:教えて|おしえて|説明して|知りたい|何|なに)?(?:ください|下さい)?[?？。\s]*$/, '');
  const asked = [q, said, said.replace(/(?:について|とは|の(?:内容|要点)は|を|は)$/, '')].map(bareTitle).filter(t => [...t].length >= PASTED_LEAST);
  const u = asked.length ? ctx.model.updates.find(x => asked.includes(bareTitle(x.title))) : undefined;
  return u ? ansUpdate(u, ctx) : null;
}

/**
 * 「題」で聞かれた動きの説明。公募・意見募集は、きょうの状態を先に言う（締切を過ぎたら、終わったことと、その日。
 * 締切の日付がなければ、状態は言わない。同じ公募の制度に締切より前の手順の期限があれば、その期限まで／過ぎて依頼した人だけ）。
 * AIが書いた要約と要点（qa）は、［AI要約］の印から始める（印のあとの要点までが、AIの文）
 */
function ansUpdate(u: UpdateItem, ctx: ChatContext): ChatReply {
  const call = callState(u, ctx.today, callProgram(u, ctx.model));
  const lines: string[] = call ? [call.sentence] : [];
  lines.push(u.summary ? `${aiMark(aiWritten(u))}${u.summary}` : `${aiMark(aiTitle(u))}${u.title}`);
  if (u.qa) lines.push(`・何が変わる：${u.qa.what}`, `・だれに関係：${u.qa.who}`, `・いつから：${u.qa.when}`);
  // 段階のことばは、政策の動きの行と開いた中の段階の線と同じ（lib/updates.ts の updateStage）
  const s = callKind(u) ? null : (updateStage(u, ctx.model.matterOf(u.id))?.word ?? null);
  if (s) lines.push(`いまの段階は「${s}」です。`);
  return {
    text: lines.join('\n'),
    action: openUpdate(u),
    source: u.links.length ? `出典：${u.links.map(l => l.name).join('、')}` : undefined,
    sources: updateLinks([u])
  };
}

/** 制度のことを聞いていることば */
const PROGRAM_RE = /補助金|助成|給付|制度|支援|手当(?!て)|もらえ(?:る|ま|な|た)|受け取れ|使え(?:る|ま|な|た)|申請|公募|交付金/;
/** そのうち、制度そのものを言うことば（「もらえる」「使える」だけなら、何のことかは、ほかの語が言っている） */
const ASKS_PROGRAM_RE = /補助金|助成|給付|制度|支援|手当(?!て)|申請|公募|交付金/;
/** いま受け付けているか・いつまでかを聞いていることば */
const OPEN_RE = /受付中|募集中|受け付けて|申し?込め|応募でき|締切|しめきり|いつまで|まだ/;

/** 一覧の行に出す数（「制度をさがす」のはじめの行と同じ並びで、ここまで） */
const LIST_MAX = 5;

/** 質問の立場から、マイページの立場へ（子育て世帯は「個人」）。同じなら「あなたに合う制度」で答える（ansMatched。その一覧は、立場で絞らない） */
const KIND_OF_AUD: Record<Exclude<AudId, 'all'>, KindId> = { family: 'person', person: 'person', biz: 'biz', npo: 'npo', local: 'local' };

/** 受付の状態の言い方の順（lib/find.ts の statusWord のことば。受け付けているものから） */
const STATE_ORDER = ['受付中', 'これから', '通年', '依頼済みの人だけ', '締切を過ぎました', '受付終了'];

/** 状態ごとの数（「受付中 3件・通年 6件・受付終了 1件」。statusWord のことばで） */
function stateCounts(ps: readonly Program[], today: string): string {
  const n = new Map<string, number>();
  for (const p of ps) n.set(statusWord(p, today), (n.get(statusWord(p, today)) ?? 0) + 1);
  return [...n.keys()]
    .sort((a, b) => STATE_ORDER.indexOf(a) - STATE_ORDER.indexOf(b))
    .map(w => `${w} ${n.get(w)}件`)
    .join('・');
}

/**
 * 一覧の行に添える、制度のきょうの状態（「制度をさがす」の行の右のボタンと同じ決まりの、statusWord のことば）。
 * いま受け付けていて締切があれば、ウォッチの締切の札と同じ言い方で締切まで（deadlinePhrase。先に済ませる手順の期限がまだなら、それを先に）
 */
function programState(p: Program, ctx: ChatContext): string {
  const word = statusWord(p, ctx.today);
  if (!p.deadline || !isOpenNow(p, ctx.today)) return word;
  return `${word}・${deadlinePhrase(deadlineTile(ctx.model.watchIndex, { key: programKey(p.id), title: p.name, date: p.deadline }, ctx.today), ctx.today)}`;
}

/** 金額の目安と、きょうの状態（「上限 200万円（受付中・12月25日まで（あと20日））」）。金額が無ければ状態だけ */
const amtState = (p: Program, ctx: ChatContext): string => (p.amt ? `${p.amt}（${programState(p, ctx)}）` : programState(p, ctx));

/** 設定で照合した制度の行：段階と、そのはじめの理由、金額の目安ときょうの状態 */
const matchLine = (x: ProgramMatch, ctx: ChatContext): string => {
  const why = x.m.why[0]?.replace(/。$/, '');
  return `・${x.p.name}：${LV[x.m.lv].n}${why ? `（${why}）` : ''}。${amtState(x.p, ctx)}`;
};

/** 制度を「制度をさがす」の「すべての制度」と同じ決まり（lib/find.ts の programsFor）で、締切の近い順に（受付が終わったもの・締切を過ぎたものは後ろ） */
const byDeadline = (ps: readonly Program[], today: string): Program[] => programsFor(ps, 'all', today);

/** 制度の公式のページ（https だけ。4件まで） */
const programLinks = (ps: readonly Program[]): SourceLink[] | undefined => {
  const out: SourceLink[] = [];
  for (const p of ps) if (isHttps(p.link.url) && !out.some(o => o.url === p.link.url)) out.push({ name: p.name, url: p.link.url });
  return out.length ? out.slice(0, 4) : undefined;
};

/**
 * 受付中の補助金（Jグランツ）の数の1行と、その一覧を開くボタン（名前は並べない。数は「制度をさがす」の一覧と同じ filterJGrants）。
 * まだ届いていない・読めなかったら、そう言う（読めなかったら、読み直すボタン）。0件なら何も言わない
 */
function jgrantsPart(ctx: ChatContext): { line: string; act: ReplyAction } | null {
  const late = fileUnsure(ctx.model.data, 'jgrants');
  if (late === 'waiting') return null;
  if (late === 'failed') return { line: '受付中の補助金（Jグランツ）を読み込めませんでした。下のボタンで、もう一度読み込めます。', act: retryAct('jgrants') };
  const n = filterJGrants(ctx.model.data.jgrants.items, { query: '', area: '' }, ctx.today).length;
  // 一覧は、立場ではなく「受付中の補助金」に切りかえる（chat/actions.ts の runViewAction）
  return n ? { line: `受付中の補助金（Jグランツ）は${n}件です。`, act: { label: '受付中の補助金を表示', run: { kind: 'programs', aud: 'jgrants' } } } : null;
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
 * 立場を言わなければ、設定があれば「あなたに合う制度」、なければ、いま受け付けている制度（ansCalls）
 */
function ansPrograms(aud: AudId, ctx: ChatContext): ChatReply {
  const { state, today } = ctx;
  const pf = state.pf;
  if (aud === 'all') return pf.kind ? ansMatched(ctx) : ansCalls(ctx);
  if (pf.kind === KIND_OF_AUD[aud]) return ansMatched(ctx, aud);
  const list = stanceList(ctx.model.programs, aud, today);
  const action: ReplyAction = { label: '制度をさがす を表示', run: { kind: 'programs', aud } };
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
  return {
    text: [
      `${AUD[aud]}が対象の制度は${list.length}件です（${stateCounts(list, today)}）。`,
      ...other,
      ...shown.map(p => `・${p.name}：${amtState(p, ctx)}`),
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
      ...open.map(p => `・${p.name}：${programState(p, ctx).replace(/^受付中・/, '')}`),
      ...rest,
      ...(always ? [`このほか、通年で受け付ける制度が${always}件あります。`] : []),
      ...(jg ? [jg.line] : [])
    ].join('\n'),
    action: { label: '制度をさがす を表示', run: { kind: 'programs', aud: 'all' } },
    actions: jg ? [jg.act] : undefined,
    sources: programLinks(open)
  };
}

/** 法律の名前（「児童扶養手当法」「子ども・子育て支援法」）。「申請方法」「療法」は、法律ではない */
const LAW_RE = /(?:[\p{Script=Han}ァ-ヶー・]|子ども|こども|子育て|ひとり親|ものづくり|まち|ひと|しごと|いじめ|がん|及び){2,}(?<![方手司立作療文技用寸])法(?![\p{Script=Han}ァ-ヶー])/u;

/** 制度の名前の、かっこの前と、かっこの中のことば（「小規模事業者持続化補助金」と「一般型」「通常枠」） */
function nameParts(p: Program): { head: string; inside: string[] } {
  const [, head = p.name, inside = ''] = /^([^（(]+)(?:[（(]([^）)]*))?/.exec(p.name) ?? [];
  return { head, inside: inside.split(/[・、と\s]/).map(s => s.replace(/(?:など|ほか)$/, '')) };
}
/**
 * 制度の、名前として言われることば：かっこの前（年は外す）と、その短い言い方（「持続化補助金」「高額療養費」）、
 * かっこの中の給付や手当の名前（「育児休業給付金」「失業給付」）、前の名前
 */
function namesOf(p: Program): string[] {
  const { head, inside } = nameParts(p);
  const name = head.replace(/\d+$/, '');
  const short = name.replace(/^小規模事業者|制度$/g, '');
  return [head, name, ...(short.length > 3 ? [short] : []), ...inside.filter(s => /(?:給付金?|手当|奨学金)$/.test(s)), ...(p.aka ?? []).map(a => a.name)];
}
/** 質問の、制度の名前 name がそのまま入っている所（「3人目の児童手当はいくら？」）。ほかの語の一部（「児童手当法」）は、その制度のことではない。無ければ Infinity */
function saysName(q: string, name: string): number {
  for (let at = q.indexOf(name); at >= 0; at = q.indexOf(name, at + 1)) {
    if (!HARD_CHAR.test(q[at - 1] ?? '') && !HARD_CHAR.test(q[at + name.length] ?? '')) return at;
  }
  return Infinity;
}
/** 制度の名前の終わりに続く、たずねることば（「はまだ申し込める」「の締切はいつ」「について教えて」） */
const NAME_TAIL = /(?:は|って|とは|の|に|を|が)?(?:まだ|いま|今|いつ|どう|何|なに|申し?込|応募|受付|受け付け|締切|しめきり|について|教えて|おしえて|説明|知りたい).*$/;

/**
 * 質問が名前で指している制度。名前がそのまま入っていれば（「3人目の児童手当はいくら？」「児童手当と児童扶養手当の違いは？」）、その制度をすべて。
 * そうでなければ、名前が似ているもの（「持続化補助金はまだ申し込める？」→ 名前に「持続化補助金」のある制度）。
 * 似ているかは、ウォッチの案件の名前と同じ見方（chat/watch.ts の nameScorer：種類・対象のことばだけの重なりは数えない）で、3字以上。
 * いちばん似ているものを、同じ度合いのものはすべて（一般型と創業型など）。前の名前（Program.aka）でも当たる（「IT導入補助金」）
 */
function namedPrograms(q: string, ctx: ChatContext): Program[] {
  const { programs } = ctx.model;
  const body = q
    .replace(/[?？!！。\s]+$/, '')
    .replace(NAME_TAIL, '')
    // 「教育の予算」の「教育の」（「高等教育の修学支援新制度」に当たる）。お金の使いみちを聞く終わりは、名前ではない
    .replace(SPEND_TAIL, '')
    // 「2026年度のIT導入補助金」の年度は、名前ではない
    .replace(/^(?:(?:今|本|昨|来)年度?|(?:令和|20|２０)[0-9０-９]+年度?)の/, '')
    // 「児童手当法」は、法律の名前
    .replace(LAW_RE, ' ')
    // 「旧IT導入補助金」も「IT導入補助金」（前の名前：Program.aka）
    .replace(/^旧(?=.+(?:補助金|助成金))/, '');
  // 「事業を広げるときの補助金」「社員に英語を習わせるための助成金」は、することの言い方で、名前ではない。終わりの「の補助金」を外して見る
  // （「事業」「社員」と「補助金」だけの重なりで、ほかの制度に当てない）
  const doing = /[をにがで].*(?:とき|時|ため|場合|人)の(?:補助金|助成金)$/.test(body);
  const scoreOf = nameScorer(doing ? body.replace(/の(?:補助金|助成金)$/, '') : body, true);
  const closest = (from: readonly Program[]): Program[] => {
    const rated = from.map(p => ({ p, n: Math.max(...[p.name, ...(p.aka ?? []).map(a => a.name)].map(scoreOf)) }));
    const best = Math.max(3, ...rated.map(r => r.n));
    const near = rated.filter(r => r.n === best).map(r => r.p);
    // 「創業型の持続化補助金」のように、かっこの中のことばも言われていれば、それのあるもの
    const typed = near.filter(p => nameParts(p).inside.some(s => s.length > 2 && q.includes(s)));
    return typed.length ? typed : near;
  };
  // 名前をそのまま言っているもの（言った順に）。同じ名前がいくつかあれば（持続化補助金の一般型と創業型）、かっこの中まで言われたほう
  const at = new Map(programs.map(p => [p, Math.min(...namesOf(p).map(n => saysName(q, n)))]));
  const said = programs.filter(p => at.get(p)! < Infinity).sort((a, b) => at.get(a)! - at.get(b)!);
  if (said.length) {
    return said.filter(p => {
      const twins = said.filter(x => nameParts(x).head === nameParts(p).head);
      const near = twins.length > 1 ? closest(twins) : [];
      return !near.length || near.includes(p);
    });
  }
  // 保険料は、どの制度でもない（「健康保険料」が「傷病手当金（健康保険）」に当たる）。奨学金を返すことも、もらう奨学金の制度のことではない
  return body.length < 2 || /^[^の]+別の|保険料|奨学金(?:の|を)?返/.test(body) ? [] : closest(programs);
}

/**
 * 名前で聞かれた制度の答え：1つなら、その制度の説明。名前のちがう制度がいくつかなら（「児童手当と児童扶養手当の違いは？」）、だれが・いくらを並べる。
 * 受付のことを聞かれたとき（open）と、同じ名前の型がいくつかあるとき（持続化補助金の一般型と創業型）は、受付の状態
 */
function ansNamed(ps: readonly Program[], q: string, ctx: ChatContext, open = OPEN_RE.test(q)): ChatReply {
  const [one] = ps;
  if (!open && one && ps.length === 1) return withAka(ansProgram(one, ctx.today), q, ps);
  const many = new Set(ps.map(p => nameParts(p).head)).size > 1;
  return withAka(!open && many ? ansSideBySide(`聞かれた${ps.length}件の、対象と金額です。`, ps, ctx) : ansProgramStates(ps, ctx), q, ps);
}

/** 前の名前で聞かれた制度（「IT導入補助金は？」）なら、いまの名前を先に言い、そのことを書いた公式のページを出典に足す */
function withAka(r: ChatReply, q: string, named: readonly Program[]): ChatReply {
  // 「IT導入の補助金」も「IT導入補助金」
  const asked = nameKey(q.replace(/の(?=補助金|助成金)/g, ''));
  const a = named.flatMap(p => p.aka ?? []).find(x => asked.includes(nameKey(x.name)));
  return a ? { ...r, text: `「${a.name}」は、いまは「${a.now}」という名前です。\n${r.text}`, sources: [...(r.sources ?? []), a.src] } : r;
}

/** 名前で聞かれた制度の、きょうの受付の状態（「制度をさがす」で開いた中の「受付」と同じ statusLine の文）。公式のページを出典に */
function ansProgramStates(ps: readonly Program[], ctx: ChatContext): ChatReply {
  const { today } = ctx;
  const [one] = ps;
  return {
    text: [...ps.map(p => `・${p.name}：${programStateText(p, today)}`), '金額と条件は、公式ページで確かめた日の内容です。申請の前に、担当省庁のページで最新の条件を確認してください。'].join('\n'),
    action: { label: '制度をさがす を表示', run: { kind: 'programs', aud: ps.length === 1 && one ? (one.aud[0] ?? 'all') : 'all' } },
    sources: programLinks(ps)
  };
}

/** 受付の文に、まだの手順の期限を添える（受付の文がその日を言っていれば、くり返さない） */
function programStateText(p: Program, today: string): string {
  const line = statusLine(p, today);
  const cut = cutAhead(p, today, line);
  return `${line.replace(/。?$/, '。')}${cut ? `${cut}です。` : ''}`;
}

function programStateSentence(p: Program, today: string): string {
  const line = statusLine(p, today);
  const cut = cutAhead(p, today, line);
  return (line === p.statusText ? `担当は${p.by}、いまの状態は「${p.statusText}」です。` : `担当は${p.by}です。${line}`) + (cut ? `${cut}です。` : '');
}

/**
 * まだ来ていない、締切より前に済ませる手順の期限（「書類の発行依頼は12月4日まで（あと1日）」。制度の行と同じことば）。
 * 答えに出す受付の文（shown）がその日をすでに言っていれば（持続化補助金の「書類の依頼は2026年12月4日まで」）、くり返さないので ''
 */
function cutAhead(p: Program, today: string, shown: string): string {
  const next = cutoffOf(p, today).next;
  return next && !namesDate(shown, next.date) ? cutNextText(next, today) : '';
}

function ansProgram(p: Program, today: string): ChatReply {
  return {
    text: `${p.name}は、${p.who}が対象の${p.kind}です。金額の目安は${p.amt}（${p.amtNote}）、${programStateSentence(p, today)}\n金額と条件は、公式ページで確かめた日の内容です。くわしい条件は担当省庁のページで確認してください。`,
    action: { label: '制度をさがす を表示', run: { kind: 'programs', aud: p.aud[0] ?? 'all' } },
    sources: programLinks([p])
  };
}

/**
 * 暮らしの場面・ふだんの呼び方で聞かれたとき（life.ts）：制度が1つなら、その制度の答え（呼び方が名前とちがえば、どの制度のことかを先に）。
 * いくつかあれば、だれが対象か・金額・きょうの受付を、1行ずつ
 */
function ansLife({ when, called, programs: ps }: Life, ctx: ChatContext): ChatReply {
  const [one] = ps;
  if (one && ps.length === 1) {
    const a = ansProgram(one, ctx.today);
    return called ? { ...a, text: `「${called}」は、「${one.name}」のことです。\n${a.text}` } : a;
  }
  return ansSideBySide(`${when}の制度です（${ps.length}件）。`, ps, ctx);
}

/** いくつかの制度を、だれが・いくら・きょうの受付の1行ずつで並べる答え（head は、はじめの行）。ボタンは、並べた制度がどれも入っている立場の一覧 */
function ansSideBySide(head: string, ps: readonly Program[], ctx: ChatContext): ChatReply {
  const aud = ps[0]?.aud.find(x => ps.every(p => p.aud.includes(x))) ?? 'all';
  return {
    text: [head, ...ps.map(p => `・${p.name}：${p.who}。${amtState(p, ctx)}`), '金額と条件は、公式ページで確かめた日の内容です。くわしい条件は担当省庁のページで確認してください。'].join('\n'),
    action: { label: '制度をさがす を表示', run: { kind: 'programs', aud } },
    sources: programLinks(ps)
  };
}

/** よく聞かれるが、一覧に無い制度（life.ts の ABSENT）：無いと言い、サイトの中に当たるものがあれば、さがすボタン */
function ansAbsent({ name, words }: { name: string; words: string }, ctx: ChatContext, hits: SiteHits): ChatReply {
  const list: ReplyAction = { label: '制度をさがす を表示', run: { kind: 'programs', aud: 'all' } };
  const found = hits(words);
  return {
    text: `${name}は、このサイトの制度の一覧（${ctx.model.programs.length}件）にありません。担当省庁や市区町村のページで確かめてください。${found ? `\n下のボタンで、サイトの中を「${words}」でさがせます。` : ''}`,
    actions: found ? [{ label: searchLabel(words), run: { kind: 'search', query: words } }, list] : [list]
  };
}

/**
 * 会社の場面の制度と、同じことばの入った補助金を数えた答え（about）を、ひとつに。補助金が見つかっていれば、先に制度の名前を1行で
 * （その答えに、もう並んでいれば、そのまま）。1件も無ければ、制度だけで答える
 */
function sceneFirst(life: Life, about: TopicReply, ctx: ChatContext): ChatReply {
  const [p] = life.programs;
  if (!about.found) return ansLife(life, ctx);
  if (!p || about.text.includes(p.name)) return about;
  return { ...about, text: `${life.when}の制度は、${p.name}です（${statusWord(p, ctx.today)}）。\n${about.text}`, sources: [...(programLinks([p]) ?? []), ...(about.sources ?? [])] };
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
      text: 'まだ設定がありません。マイページで立場や家族のことを入れると、合う制度をお答えできます。入力は任意で、この端末に保存されます。',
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
      action: { label: '制度をさがす を表示', run: { kind: 'programs', aud, matched: true } }
    };
  }
  const shown = ms.slice(0, LIST_MAX);
  const jg = jgrantsFor(aud, ctx);
  return {
    text: [
      `いまの設定（${summary}）に合いそうな制度は${ms.length}件です（${groupCounts(groups)}）。`,
      ...shown.map(x => matchLine(x, ctx)),
      '判定はめやすです。正式な条件は、それぞれの募集要領で確認してください。',
      ...(jg ? [jg.line] : [])
    ].join('\n'),
    action: { label: 'あなたに合う制度を表示', run: { kind: 'programs', aud, matched: true } },
    actions: jg ? [jg.act] : undefined,
    sources: programLinks(shown.map(x => x.p))
  };
}

function ansApply(p: Program, today: string): ChatReply {
  const ap = p.apply;
  if (!ap) return ansProgram(p, today);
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
  const needs = steps.includes(1) ? `\nそろえるものは次のとおりです。\n${ap.needs.map(n => `・${n.name}`).join('\n')}` : '';
  const draft = steps.includes(2) ? `\n申請の準備では、${DRAFT_HELP}` : '';
  const text = `${first}${p.name}の提出先は、${ap.where}です。${ap.whereNote}${needs}${draft}\n提出はご本人が行います。正式に必要なものは、公募要領や窓口で確認してください。`;
  // 受付が終わった回には、申請の準備をすすめない（制度の行も、その回には「申請の準備をする」を出さない：lib/prep.ts の progAct）。
  // かわりに、その制度の並ぶ一覧と、次の回を確かめる公式ページ（制度について聞かれたときの答えと同じ：ansProgram）
  if (over) return { text, action: { label: '制度をさがす を表示', run: { kind: 'programs', aud: p.aud[0] ?? 'all' } }, sources: programLinks([p]) };
  return { text, action: { label: '申請の準備を開く', run: { kind: 'apply', id: p.id } } };
}

/**
 * 入れた情報の扱い。マイページの「情報の扱い」の文と同じことを言う。
 * AIのサーバーにつないでいない作り（server が空）では、切りかえを出していないので、その名前は言わず、外に出ないことだけを言う。
 * 「このサイトについて」で聞かれたとき（here）は、画面を動かさない（その画面の「設定とプライバシー」に同じことがあるので、マイページへ連れて行かない）
 */
function ansPrivacy(here = false, server: string | null = apiBase()): ChatReply {
  const head = '入れた設定は、この端末に保存されます。合う制度の判定と、申請の下書きに使います。';
  const text = server
    ? // AIにつながらないときにも本当のことになるように、「AIが答えるとき」に限って言う
      `${head}「設定の要約をAIに送る」をオンにしたときだけ、「AIに聞く」でAIが答えるとき、短い要約を質問に添えて、このサイトのサーバーとAIの提供元に送ります。はじめはオフです。`
    : `${head}${AI_PROFILE_NONE}`;
  return here ? { text } : { text, action: { label: 'マイページを開く', run: { kind: 'view', view: 'me' } } };
}

/**
 * 手元の規則で答える provider。答えは一度に決まるので、逐次の表示（onText）は使わない（大きなデータでたしかめるときは、読み込みを
 * LATER_WAIT_MS まで待ってから答える。待つあいだは、いま調べていること（onActivity）で、何を待っているかを言う）。later は、大きな3種類の読み方（テストで、届かないファイルを作るため）
 */
export function createLocalProvider(later: readonly LaterCorpus[] = LATER): ChatProvider {
  return {
    kind: 'local',
    modeLabel: CHAT_MODE_LABEL,
    footnote: CHAT_FOOTNOTE,
    // 話題のことばが手元の4種類に当たらなければ、さがすの画面と同じく、大きな3種類（事業・支出先・国のデータ）でもさがしてから答える。
    // 待っているあいだに「止める」が押されたら、待つのをやめて止めたことにする（画面は動かさない）
    ask: async (question, context, options) => {
      const missed: string[] = [];
      const first = localAnswer(question, context, w => heldHits(w, context) || (missed.push(w), false));
      if (!missed.length) return first;
      const look = async (): Promise<string[]> => {
        const found: string[] = [];
        for (const w of missed) if (await laterHits(w, later)) found.push(w);
        return found;
      };
      // 読み込みを待つことになったら、何を待っているかを1行で言う（すぐ済めば出さない。答える前・止めたときに消す）
      const note = options?.onActivity;
      const noteTimer = note ? setTimeout(() => note(LATER_NOTE), LATER_NOTE_MS) : undefined;
      let found: string[] | null;
      try {
        found = await waitWithin(look(), LATER_WAIT_MS, options?.signal);
      } finally {
        clearTimeout(noteTimer);
        note?.(null);
      }
      if (!found) return lateReply(first);
      return found.length ? localAnswer(question, context, w => heldHits(w, context) || found.includes(w)) : first;
    }
  };
}

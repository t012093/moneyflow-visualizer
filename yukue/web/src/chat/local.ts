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
import { dayText, daysBetween, jstDayOf, parseYmd } from '../lib/dates.ts';
import { cutNextText, cutoffOf, fitList, groupPrograms, isOpenNow, isOver, namesDate, programsFor, statusLine, statusWord, type ProgramGroups } from '../lib/find.ts';
import { filterJGrants } from '../lib/jgrants.ts';
import { matchPrograms, type ProgramMatch } from '../lib/match.ts';
import { profileSummary, type KindId } from '../lib/profile.ts';
import { datasetsCorpus, modelCorpora, payeesCorpus, projectsCorpus } from '../lib/search/corpora.ts';
import { anyMatch, hasQuery, parseQuery } from '../lib/search/engine.ts';
import type { Corpus } from '../lib/search/types.ts';
import { aiTitle, isHttps, isPassedLaw, matchesQuery, resolveBriefing } from '../lib/updates.ts';
import { deadlinePhrase, deadlineTile, programKey } from '../lib/watch.ts';
import { applyProgramOf } from '../state/store.ts';
import type { Briefing, Program, SourceLink, ThemeId, UpdateItem } from '../types.ts';
import { retryAct, searchLabel } from './actions.ts';
import { billAnswer, isLawName, LAW_RE, lawsIn } from './bills.ts';
import { readDue } from './due.ts';
import { bareTitle, dueAnswer, grantTopicAnswer, pastedGrant, readGrantTopic, type TopicReply, type TopicTools } from './grantTopic.ts';
import { withLeft } from './left.ts';
import { absentOf, lifeOf, toldOf, withoutWorker, type Life } from './life.ts';
import { AUD_WORDS, FIRM_WORDS, listLeft, newsLeft } from './listRead.ts';
import { budgetNamesIn, matchTheme, moneyAnswer, namedRun, SPEND_RE, type BudgetName } from './money.ts';
import { opinionAnswer } from './opinions.ts';
import { aiMark, ansSearch, ansUpdate, blank, NOT_IN_DATA, searchWords, stageNote, stageWord, updateLinks } from './parts.ts';
import { knownName, nameLike, namedPrograms, nameParts, nameSaid, saidPrograms, SPEND_TAIL } from './programNames.ts';
import { roundLine } from './rounds.ts';
import { isKana, topicRun, topicWords, wholeRuns } from './topicWords.ts';
import type { ChatContext, ChatProvider, ChatReply, ReplyAction } from './types.ts';
import { asksSoonest, nameKey, watchAnswer } from './watch.ts';

export { budgetNamesIn, searchWords, topicRun, topicWords, wholeRuns };

/** 予算の名前 n が、質問の中の制度の名前（か、制度の名前の形をした語）の一部か（「年金生活者支援給付金」「専門実践教育訓練給付金」の「年金」「教育」） */
const inProgramName = (q: string, n: BudgetName, programs: readonly Program[]): boolean =>
  [...programs.map(p => ({ name: nameParts(p).head, at: q.indexOf(nameParts(p).head) })), ...nameLike(q)].some(
    ({ name, at }) => name.length > n.len && at >= 0 && at <= n.at && n.at + n.len <= at + name.length
  );

/** 質問が言っている立場。会社に勤める人（「会社員」「会社で働く人」「会社が倒産したら」：life.ts の withoutWorker）は、事業者ではなく個人 */
const matchAud = (q: string): AudId =>
  /子育て|こども|子ども|家庭|出産/.test(q)
    ? 'family'
    : /中小|事業|企業|会社|店|フリーランス|一人親方/.test(withoutWorker(q))
      ? 'biz'
      : /NPO|ＮＰＯ|団体|法人(?!税)/i.test(q)
        ? 'npo'
        : /自治体|市町村/.test(q)
          ? 'local'
          : /個人|自分|学び|医療費|会社(?:員|で働|に勤|勤め)/.test(q)
            ? 'person'
            : 'all';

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
  // 日のあいだを言って、いちばん早いものを聞かれたとき（「1月でいちばん早く締め切るのは？」）も
  const pasted = pastedGrant(q, ctx, { one: ps => ansNamed(ps, q, ctx), amtState: p => amtState(p, ctx) }) ?? pastedUpdate(q, ctx);
  const soonest = asksSoonest(q) && !/ウォッチ|待ち受け/.test(q) && (!!pasted || !!readGrantTopic(q, { isTopic: topicRun, today: ctx.today }) || !!readDue(q, ctx.today));
  const quoted = quotedTitle(q);
  // 国の意見募集（パブリック・コメント）：「いま意見を出せるものは？」「厚労省の意見募集は？」（opinions.ts）と、
  // 国会の法案と予算案のゆくえ：「審議中の法案は？」「公職選挙法の改正は成立した？」「補正予算は決まった？」（bills.ts）。
  // 名前で決めた1件の「その後どうなった？」（下の watchAnswer）より先に見る（同じことばの入った法案が、ほかにもあるかもしれない）
  const opinion = pasted || quoted ? null : opinionAnswer(q, ctx);
  if (opinion) return opinion;
  const bill = pasted || (quoted && !isLawName(quoted)) ? null : billAnswer(q, ctx, { isTopic: topicRun, hits, themeOf: word => matchTheme(word, ctx), update: u => ansUpdate(u, ctx) });
  if (bill && !bill.none) return bill;
  const loose = listLeft(q, { known: FIRM_WORDS, today: ctx.today });
  const w = soonest ? null : watchAnswer(q, ctx, loose.narrow || !!loose.asked);
  if (w) return w;
  if (bill) return bill;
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
  // よく聞かれるが、一覧に無い制度（「産休の給付は？」「遺族年金はもらえますか」）：ほかの制度の一覧や予算の額で答えずに、一覧に無いと言う。
  // 場面の制度も、名前を言った制度もあれば（「失業して国民年金が払えない」「出産育児一時金と出産手当金の違いは？」）、そう言ってから、その制度
  const absent = life?.firm ? null : absentOf(q, model.programs);
  if (life && !life.firm) {
    const a = ansLife(life, ctx, HOW_TO_APPLY.test(q));
    return absent ? withAbsent(a, absent, ctx, hits) : withLeft(a, q, life.read, life.unsure);
  }
  // 制度の一覧ではなく、手書きの動きに載っている支援（「電気代の補助はいつまで？」）
  const told = life ? null : toldOf(q);
  const toldUp = told ? model.upById.get(told.id) : undefined;
  if (told && toldUp) return withLeft(ansUpdate(toldUp, ctx), q, told.read);
  const said = saidPrograms(q, model.programs);
  if (absent) return said.length ? withAbsent(ansNamed(said, q, ctx), absent, ctx, hits) : ansAbsent(absent, ctx, hits);
  // 予算の名前（分野・内訳・財源）を先に探し、聞き方は、その名前を除いた残りのことばで見分ける
  // （内訳「国立大学・私学などへの助成」の「私」「助成」や、「陸海空をまとめる部門」の「まとめ」を、制度やまとめの質問と取りちがえない）
  const names = budgetNamesIn(q, model.budget).filter(n => !inProgramName(q, n, model.programs));
  const rest = names.reduce((s, n) => blank(s, n.at, n.len), q);
  if (/情報|プライバシー|設定/.test(rest) && /使われ|扱|保存|渡/.test(rest)) return ansPrivacy(state.view === 'about');
  const useName = names.find(n => n.kind !== 'src');
  // 分野：名前（「その他」も）があればその分野、なければ分野のことば（年金・自衛隊・返済など）
  const theme = (useName && model.useById.get(useName.id)?.theme) || matchTheme(q, ctx);
  // 制度の名前（「持続化補助金はまだ申し込める？」の「持続化補助金」）。予算の名前が出てくる質問は、予算として答える。
  // 名前をそのまま言っていれば、国のお金を聞いていないかぎり、制度のこと（「生活保護だと医療費は無料？」）
  const named = names.length ? (SPEND_RE.test(q) ? [] : said) : namedPrograms(q, model.programs);
  // 制度の名前の形をした語で、一覧のどの制度の名前でもないもの（「特別児童扶養手当」「業務改善補助金」）
  const strange = nameLike(q).find(x => !knownName(x.name, model.programs))?.name;
  const callQ = OPEN_RE.test(rest);
  const ofNamed = (ps: readonly Program[] = named): ChatReply => ansNamed(ps, q, ctx, callQ);
  // 話題か地域を言って補助金を聞かれたとき（「省エネの補助金は？」「空き家の補助金はある？」「大阪府の補助金は？」）：
  // 題や対象にそのことばが入っている補助金・助成金を、件数と名前で答える（grantTopic.ts。読めない質問は null で、下の決まりへ）
  const tools: TopicTools = {
    isTopic: topicRun,
    named,
    byName: name => namedPrograms(name, model.programs),
    hits,
    one: ofNamed,
    amtState: p => amtState(p, ctx),
    list: aud => ansPrograms(aud, ctx)
  };
  // 締切の日も言って聞かれたら（「明日締切の補助金は？」「来年1月に締め切る東京都の補助金は？」）、その日のあいだに締め切るもの。
  // 上限額の大きさを言って聞かれたら（「一番大きい補助金は？」「1億円以上の補助金は？」）、額の大きい順
  const about = dueAnswer(q, ctx, tools) ?? grantTopicAnswer(asGrant(q), ctx, tools);
  if (life) return !about ? ansLife(life, ctx) : about.titled ? about : sceneFirst(life, about, ctx);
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
    if (!spentOn(rest, named)) {
      // 名前が似ているだけで当てたとき（「業務改善補助金」→ 業務改善助成金）は、そう言う。打った名前の制度があるように読ませない
      if (!said.length && strange && !one.text.includes(strange)) return { ...one, text: `「${strange}」という名前の制度は、一覧にありません。名前の近い制度で答えます。\n${one.text}` };
      // 申請のしかたや書類を聞かれたとき（「児童手当の申請方法は？」）は、提出先とそろえるもの
      const [only] = named;
      const how = only && named.length === 1 && only.apply && HOW_TO_APPLY.test(rest) ? ansApply(only, ctx.today) : one;
      return withLeft(how, q, named.flatMap(p => nameSaid(q, p)));
    }
    const body = q.replace(/[?？!！。\s]+$/, '').replace(SPEND_TAIL, '').trim();
    const name = named.find(p => p.name === body)?.name;
    const words = name ?? searchWords(body);
    const runs = wholeRuns(q);
    return handOff(name || words.split(' ').every(w => runs.includes(w) && topicRun(w)) ? words : '', one, hits);
  }
  // 法律の名前（「児童手当法は成立した？」「子ども・子育て支援法の改正は？」）。名前の中の「手当」「支援」は、制度を聞くことばではない
  const law = LAW_RE.exec(q)?.[0];
  // 「子育て支援の予算は？」「中小企業の支援にいくら使っている？」は、制度の一覧ではなく、国のお金のこと
  const backing = SPEND_RE.test(rest) && /支援/.test(rest) && !PROGRAM_RE.test(rest.replace(/支援/g, '　'));
  if (!backing && PROGRAM_RE.test(law ? blank(rest, q.indexOf(law), law.length) : rest)) {
    if (strange && !/(?:補助金|助成金)$/.test(strange)) return ansAbsent({ name: `「${strange}」という名前の制度`, words: strange }, ctx, hits);
    const aud = matchAud(q);
    // 「年金はいくらもらえる？」：もらえる額は、このサイトのデータに無い。いま受け付けている制度の一覧でも、予算の額でも答えない
    const budgetName = useName ?? names[0];
    if (budgetName && aud === 'all' && !ASKS_PROGRAM_RE.test(rest)) return ansSearch(namedRun(q, budgetName) ?? '');
    // 立場を言わずに、いま受け付けている制度を聞かれたとき（「いま受付中の補助金は？」）
    const list = callQ && aud === 'all' ? ansCalls(ctx) : ansPrograms(aud, ctx);
    const all = topicWords(q, model.programs);
    const topic = all
      .split(' ')
      .filter(w => !COMMON_RUN.test(w))
      .join(' ');
    // ほかの話題もあって、そのまま当たるなら、だれが・何をのことばも入れてさがす（「経営の相談に使える制度は？」→「経営 相談」）
    const words = topic && topic !== all && hits(all) ? all : topic;
    return handOff(words, broad(list, words, q, ctx.today), hits);
  }
  if (asksBrief(rest) && !theme) return ansBrief(ctx);
  // 「予算はいくらで成立した？」は、予算の額。「閣議決定とは？」「成立と公布の違いは？」は、ことばの意味（どちらも、動きの一覧は答えにならない）
  const notNews = (/予算/.test(rest) && /いくら|何兆|総額/.test(rest)) || (!law && /^[^\s、。のたをが]{2,12}(?:とは|って(?:何|なに)|の(?:意味|定義))|(?:違い|ちがい)(?:は|を|って|$|[?？])/.test(q));
  if (law || (!notNews && /最近|動き|ニュース|法律|法案|成立|決定/.test(rest)) || (theme && /改正/.test(rest))) {
    // 「審議中の法律は？」「否決された法案は？」「補正予算はいつ成立する？」は、成立した法律の一覧や最近の動きでは答えられない
    const pending = PENDING_RE.test(rest);
    const laws = (!!law || /成立|公布|法律|改正/.test(rest)) && !pending;
    const list = ansUpdates(theme, laws, ctx);
    // 話題のことば（「半導体の最近の動きは？」「年金の最近のニュースは？」）があれば、それが題や説明に入っている動き。
    // 無ければ、分野のことば（社会保障・防衛・医療など）ならその分野の動き（そう言ってから）、ほかの話題は、さがすボタンを先に
    const inLaw = law ? lawsIn(q) : undefined;
    const news = newsLeft(q, ctx.today, laws);
    const words = inLaw ? (inLaw.laws[0] ?? inLaw.topics[0] ?? '') : topicWords(q, model.programs) || news.word;
    const wide = !!theme && [model.themeName(theme), model.useById.get(theme)?.name, model.useById.get(theme)?.long].includes(words);
    if (words && !pending && !wide) {
      // 1字の語（「水」「米」）は、ほかの語の中にも出てくるので、動きの題からは数えない
      const found = [...words].length >= 2 ? ansTopicUpdates(words, laws, ctx) : null;
      if (found) return found;
      // その分野の一覧といっしょに、サイトの中には当たるものがあれば、さがすボタンも（「児童手当法は成立した？」）
      if (theme) {
        const search: ReplyAction[] = hits(words) ? [{ label: searchLabel(words), run: { kind: 'search', query: words } }] : [];
        const actions = [...search, ...(list.actions ?? [])];
        return { ...list, text: `${noTopicLine(words, laws)}\n${list.text}`, ...(actions.length ? { actions } : {}) };
      }
    }
    if ([...words].length === 1 && !theme) return broadNews(list, words, false);
    return handOff(theme ? '' : words, broadNews(list, theme ? '' : words, pending || (!inLaw && news.loose)), hits);
  }
  return moneyAnswer(q, { names, rest, theme, hits }, ctx);
}

/** 申請のしかた・書類・窓口を聞くことば */
const HOW_TO_APPLY =
  /申請(?:方法|手順|手続|書類|書|先)|申し?込み?方法|(?:申請|申し?込み?|手続き?)の(?:仕方|しかた|やり方|方法|手順|流れ|窓口)|必要(?:な)?(?:書類|もの)|書類|窓口|提出先|手続き?(?:は|って|を教え|$|[?？])|(?:どこ(?:で|に|へ)|どうやって|どう(?:したら|すれば))[^?？]{0,6}(?:申請|申し?込|手続|もらえ)|(?:申請|申し?込み?|手続き?)[^?？]{0,4}(?:どこ|どうやって|どうすれば|どうしたら)/;
/** きょうのまとめを聞く質問か（「今日のまとめ」「最近の政策をまとめて」）。ほかの話題があれば、ちがう（「今日の天気は？」「年金をまとめて払うと？」） */
const asksBrief = (rest: string): boolean =>
  /きょう|今日|けさ|今朝|本日|まとめ(?!て?(?:払|支払|納|申請|受け取|もら|出|送|買))/.test(rest) && !wholeRuns(rest.replace(/政策|見どころ|出来事/g, '　')).some(topicRun);
/**
 * 制度の一覧の答え（list）に、聞かれた話題や条件では絞っていないことと、行に出ていないことを、先に言う（一覧が、聞かれたことの答えに見えないように：listRead.ts）。
 * words は、サイトの中をさがしても当たらなかった話題のことば（当たれば、さがすボタンを先に出す：handOff）。
 * 話題も条件も言われていなければ（「いま受付中の補助金は？」「中小企業が使える制度は？」）、そのまま
 */
const broad = (list: ChatReply, words: string, q: string, today: string): ChatReply => {
  // 立場のことば（「会社員」）は、一覧が答えている
  const left = words.split(' ').filter(w => w.replace(AUD_WORDS, ''));
  const { narrow, asked } = listLeft(q, { text: list.text, today });
  const lines = [
    ...(left.length ? [`${left.map(w => `「${w}」`).join('')}では、絞っていない一覧です。`] : !words && narrow ? [UNREAD_LINE] : []),
    ...(asked ? [`${asked}は、この答えに入っていません。`] : [])
  ];
  return lines.length ? { ...list, text: [...lines, list.text].join('\n') } : list;
};
/** 動きや法律の一覧の答え（list）に、聞かれた話題や条件では絞っていないことを、先に言う。loose は、絞っていないと分かっているとき */
const broadNews = (list: ChatReply, words: string, loose: boolean): ChatReply => {
  const said = words ? `${words.split(' ').map(w => `「${w}」`).join('')}では、絞っていない一覧です。` : loose ? UNREAD_LINE : '';
  return said ? { ...list, text: `${said}\n${list.text}` } : list;
};
const UNREAD_LINE = '聞かれた話題や条件では、絞っていない一覧です。';
/** 制度の一覧を聞く質問の、だれが・何を（「事業を広げるとき」「従業員を増やしたいとき」）。これだけでは、サイトの中をさがしても、聞かれたことに近づかない */
const COMMON_RUN = /^(?:事業所?|従業員|社員|職員|スタッフ|店舗|経営|仕事)$/;
/** まだ終わっていない・通らなかった法案や予算を聞くことば（成立した法律と最近の動きの一覧では、答えにならない） */
const PENDING_RE = /審議中|継続審議|否決|廃案|撤回|採決|可決|提出(?:され|した|中)|未成立|いつ(?:成立|決ま|可決)/;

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

/** 動きを並べる行の数 */
const UPDATE_ROWS = 4;
/** 動き1件の1行：日付・題・種類といまの段階 */
const updateRow = (u: UpdateItem, ctx: ChatContext): string => {
  const s = stageWord(u, ctx);
  return `・${dayText(u.date, ctx.today)} ${aiMark(aiTitle(u))}${u.title}（${typeInfo(u.type).n}${s ? '・' + s : ''}）`;
};
/** 「「年金」が題や説明に入っている動き」 */
const topicOf = (words: string, laws: boolean): string => `「${words}」が題や説明に入っている${laws ? '、成立・公布された法律' : '動き'}`;
const noTopicLine = (words: string, laws: boolean): string => `${topicOf(words, laws)}は、このサイトに集めた中にはありません。`;

/**
 * 話題のことば（words）が題や説明に入っている動き（「政策の動き」の、ことばでの絞り込みと同じ：lib/updates.ts の matchesQuery）を、
 * 数と、新しい順の行で。開く一覧も、同じことばで絞る。1件も無ければ null
 */
function ansTopicUpdates(words: string, laws: boolean, ctx: ChatContext): ChatReply | null {
  const all = ctx.model.visibleUpdates.filter(u => (!laws || isPassedLaw(u)) && matchesQuery(u, words));
  if (!all.length) return null;
  const shown = all.slice(0, UPDATE_ROWS);
  return {
    text: [`${topicOf(words, laws)}は${all.length}件です${all.length > 1 ? '（新しい順）' : ''}。`, ...shown.map(u => updateRow(u, ctx)), ...(all.length > shown.length ? [`ほかに${all.length - shown.length}件あります。`] : [])].join('\n'),
    action: { label: `政策の動きを、「${words}」で絞って表示`, run: { kind: 'updates', type: laws && all.every(u => u.type === 'law') ? 'law' : 'all', theme: 'all', query: words } },
    source: 'それぞれの一次情報は、一覧の各項目から開けます。'
  };
}

function ansUpdates(theme: ThemeId | undefined, lawsOnly: boolean, ctx: ChatContext): ChatReply {
  const { model } = ctx;
  const all = model.visibleUpdates.filter(u => (!theme || u.theme === theme) && (!lawsOnly || isPassedLaw(u)));
  const list = all.slice(0, UPDATE_ROWS);
  if (!list.length) return { text: NOT_IN_DATA };
  const about = theme ? model.themeName(theme) + 'に関係する' : '';
  // 法律は、国会に出たものの一部なので、いくつの中の並びかも言う
  const head = lawsOnly
    ? `${about ? `${about}法律で、` : ''}最近、成立・公布され${about ? 'たもの' : 'た法律'}は、このサイトに${all.length}件あります${all.length > 1 ? '（新しい順）' : ''}。`
    : `${about || '最近の'}動きです。`;
  return {
    text: [head, ...list.map(u => updateRow(u, ctx)), ...(lawsOnly && all.length > list.length ? [`ほかに${all.length - list.length}件あります。`] : [])].join('\n'),
    // 税の法律が入っていれば、「法律」で絞った一覧には並ばないので、絞らずに開く
    action: { label: '政策の動きを表示', run: { kind: 'updates', type: lawsOnly && all.every(u => u.type === 'law') ? 'law' : 'all', theme: theme ?? 'all' } },
    source: 'それぞれの一次情報は、一覧の各項目から開けます。'
  };
}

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

/** 制度のことを聞いていることば */
const PROGRAM_RE = /補助金|助成|給付|制度|支援|手当(?!て)|もらえ(?:る|ま|な|た)|受け取れ|使え(?:る|ま|な|た)|申請|公募|交付金/;
/** そのうち、制度そのものを言うことば（「もらえる」「使える」だけなら、何のことかは、ほかの語が言っている） */
const ASKS_PROGRAM_RE = /補助金|助成|給付|制度|支援|手当(?!て)|申請|公募|交付金/;
/** いま受け付けているか・いつまでかを聞いていることば */
const OPEN_RE = /受付中|募集中|受け付けて|申し?込め|応募でき|締め?切|しめきり|〆切|いつまで|まだ/;

/**
 * 「機械を買うといくら出る？」「空き家を壊したらお金はもらえる？」：補助金のこととして読む（「機械を買うと補助金は？」）。
 * 年金・保険・税・手当のことと、暮らしの場面（先に lifeOf が読む）は、補助金ではない
 */
const IF_PAID =
  /(と|たら|だら|とき|時|場合|ば|には|に)(?:に|は)?[、\s]*(?:(?:いくら|どのくらい|どれくらい|何円)(?:くらい|ぐらい|まで)?|(?:何か|なにか|国から)?(?:お金|補助))(?:は|が|も|を)?(?:補助|お金)?(?:は|が)?[、\s]*(?:出る|出ます|出して(?:もらえ|くれ)|もらえ(?!た|ませんでした)|補助され|補助してもらえ)[ぁ-ん]*[?？。\s]*$/;
const NOT_GRANT = /年金|保険|税|手当|給付|年収|医療|介護|予算|宝くじ/;
function asGrant(q: string): string {
  const m = IF_PAID.exec(q);
  return m && !NOT_GRANT.test(q) ? `${q.slice(0, m.index + (m[1]?.length ?? 0))}補助金は？` : q;
}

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

/**
 * 名前で聞かれた制度の答え：1つなら、その制度の説明。名前のちがう制度がいくつかなら（「児童手当と児童扶養手当の違いは？」）、だれが・いくらを並べる。
 * 受付のことを聞かれたとき（open）と、同じ名前の型がいくつかあるとき（持続化補助金の一般型と創業型）は、受付の状態
 */
function ansNamed(ps: readonly Program[], q: string, ctx: ChatContext, open = OPEN_RE.test(q)): ChatReply {
  const [one] = ps;
  // 聞かれた回（「第3回」「23次」）が、制度の一覧の回とちがえば、そのことを先に（rounds.ts）
  const told = (a: ChatReply): ChatReply => {
    const line = roundLine(q, a.text, ctx);
    return withAka(line ? { ...a, text: `${line}\n${a.text}` } : a, q, ps);
  };
  if (!open && one && ps.length === 1) return told(ansProgram(one, ctx.today));
  const many = new Set(ps.map(p => nameParts(p).head)).size > 1;
  if (!open && many) return told(ansSideBySide(`聞かれた${ps.length}件の、対象と金額です。`, ps, ctx));
  // 締切の早い順を聞かれたら（「どちらが締切早い？」）、受付中のものを、締切の近い順に
  if (many && /早|先|近|順/.test(q)) {
    const end = (p: Program): string => (isOver(p, ctx.today) || !p.deadline ? '9999' : p.deadline);
    const a = ansProgramStates([...ps].sort((x, y) => end(x).localeCompare(end(y))), ctx);
    return told({ ...a, text: `聞かれた${ps.length}件を、締切の近い順に並べます。\n${a.text}` });
  }
  return told(ansProgramStates(ps, ctx));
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
 * いくつかあれば（「失業保険と生活保護どっちがいい？」も）、だれが対象か・金額・きょうの受付を、1行ずつ
 */
function ansLife({ when, called, programs: ps }: Life, ctx: ChatContext, how = false): ChatReply {
  const [one] = ps;
  const says = (part: boolean): string[] => called.filter(c => !!c.part === part).map(c => `「${c.word}」は、「${c.program.name}」`);
  const names = [
    ...(says(false).length ? [`${says(false).join('、')}のことです。\n`] : []),
    ...(says(true).length ? [`${says(true).join('、')}のひとつです。\n`] : [])
  ].join('');
  if (one && ps.length === 1) {
    // 申請のしかたや書類を聞かれたとき（「失業保険の手続きは？」）は、提出先とそろえるもの
    const a = how && one.apply ? ansApply(one, ctx.today) : ansProgram(one, ctx.today);
    return names ? { ...a, text: `${names}${a.text}` } : a;
  }
  const head = !names ? `${when}の制度です（${ps.length}件）。` : when ? `${when}の制度と、合わせて${ps.length}件です。` : `聞かれた${ps.length}件の、対象と金額です。`;
  return ansSideBySide(`${names}${head}`, ps, ctx);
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

/** 一覧に無い制度の、名前とさがすことば */
interface Missing {
  name: string;
  words: string;
}
const absentLine = ({ name }: Missing, ctx: ChatContext): string => `${name}は、このサイトの制度の一覧（${ctx.model.programs.length}件）にありません。担当省庁や市区町村のページで確かめてください。`;
/** よく聞かれるが、一覧に無い制度（life.ts の ABSENT）：無いと言い、サイトの中に当たるものがあれば、さがすボタン */
function ansAbsent(absent: Missing, ctx: ChatContext, hits: SiteHits): ChatReply {
  const list: ReplyAction = { label: '制度をさがす を表示', run: { kind: 'programs', aud: 'all' } };
  const { words } = absent;
  const found = hits(words);
  return {
    text: `${absentLine(absent, ctx)}${found ? `\n下のボタンで、サイトの中を「${words}」でさがせます。` : ''}`,
    actions: found ? [{ label: searchLabel(words), run: { kind: 'search', query: words } }, list] : [list]
  };
}
/** 一覧に無い制度のことも聞かれたとき：無いと言ってから、場面や名前で当たった制度の答え（a） */
const withAbsent = (a: ChatReply, absent: Missing, ctx: ChatContext, hits: SiteHits): ChatReply => ({
  ...a,
  text: `${absentLine(absent, ctx)}\n${a.text}`,
  ...(hits(absent.words) ? { actions: [...(a.actions ?? []), { label: searchLabel(absent.words), run: { kind: 'search' as const, query: absent.words } }] } : {})
});

/**
 * 会社の場面の制度と、同じことばの入った補助金を数えた答え（about）を、ひとつに。補助金が見つかっていれば、先に制度の名前を1行で
 * （その答えに、もう並んでいれば、そのまま）。1件も無ければ、制度だけで答える
 */
function sceneFirst(life: Life, about: TopicReply, ctx: ChatContext): ChatReply {
  if (!about.found) return ansLife(life, ctx);
  const more = life.programs.filter(p => !about.text.includes(p.name));
  if (!more.length) return about;
  const [one] = more;
  const names = one && more.length === 1 ? `${one.name}です（${statusWord(one, ctx.today)}）` : `${more.map(p => `${p.name}（${statusWord(p, ctx.today)}）`).join('、')}です`;
  return { ...about, text: `${life.when}の制度は、${names}。\n${about.text}`, sources: [...(programLinks(more) ?? []), ...(about.sources ?? [])] };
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

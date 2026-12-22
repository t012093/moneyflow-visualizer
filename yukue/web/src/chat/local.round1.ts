// テスト専用（画面からは使わない）：かんたん応答の前の回の答え方。
// コミット c473105 の yukue/web/src/chat/local.ts を、そのまま写したもの（このはじめの5行だけを足した）。
// local.real.test.ts が、いまの答え（さがすボタンを先に出さないとき）を、手元のデータで、これの答えとくらべる。
// 書きかえない（前の回の答えを、データが集め直されてもくらべられるように残しておくためのもの）。
// ただし日付と年度の書き方だけは、いまの決まり（lib/dates.ts の dayText・fyLabel。docs/dates.md）にそろえた（日付と年度の関数の呼び方の6か所。ことばはそのまま）。
/**
 * かんたん応答：AIを使わず、決まった規則で、このサイトのデータから答える。
 * サーバーのAIがないとき（VITE_YUKUE_API を入れずにビルドしたとき）と、AIにつながらなかったときに答える。
 * ウォッチに関わる聞き方（chat/watch.ts）は、ほかより先に見る。
 * 答えの根拠は、画面に出しているデータだけ。お金の流れの数字には、予算データ（yukue/data/budget）の出典のリンクを付ける。
 */
import { AI_PROFILE_NONE, AUD, CHAT_FOOTNOTE, CHAT_MODE_LABEL, LV, typeInfo, type AudId } from '../content.ts';
import { fileUnsure } from '../data/fileState.ts';
import { apiBase } from '../lib/api.ts';
import { callProgram } from '../lib/callProgram.ts';
import { dayText, daysBetween, fyLabel, jstDayOf, parseYmd } from '../lib/dates.ts';
import { cutNextText, cutoffOf, isOpenNow, namesDate, orderMatches, statusLine, statusWord } from '../lib/find.ts';
import { changeOf, changeSentence, type Change } from '../lib/flowDetail.ts';
import { sharePct } from '../lib/flowLayout.ts';
import { amountText, choOf, fmtCho, totalOf } from '../lib/format.ts';
import { filterJGrants } from '../lib/jgrants.ts';
import { matchPrograms, type Match, type ProgramMatch } from '../lib/match.ts';
import { cleanProfile, profileSummary, type KindId, type Profile } from '../lib/profile.ts';
import { AI_MARK_TEXT, aiWritten, callKind, callState, isHttps, isPassedLaw, safeLinks, pickByTheme, resolveBriefing, stageName, stageText } from '../lib/updates.ts';
import { deadlinePhrase, deadlineTile, programKey } from '../lib/watch.ts';
import { applyProgramOf } from '../state/store.ts';
import type { Briefing, BudgetFile, DrillItem, FlowSource, FlowUse, Program, SourceLink, ThemeId, UpdateItem } from '../types.ts';
import { ACTION_LABEL_RULE, retryAct, searchLabel } from './actions.ts';
import type { ChatContext, ChatProvider, ChatReply, ReplyAction } from './types.ts';
import { nameScorer, watchAnswer } from './watch.ts';

/**
 * 質問のことばから分野を当てる（上から順に見る）。予算の名前（分野・内訳・財源）が出てこない質問に使う。
 * 分野の予算の名前と内訳に出てこないことば（「半導体」など）は入れない（その分野の答えと画面は、聞かれたことを言っていない）
 */
const THEME_RE: readonly (readonly [ThemeId, RegExp])[] = [
  ['debt', /借金|返済|利払|償還|国債費/],
  ['social', /社会保障|年金|医療|介護|子育て|こども|子ども|児童|福祉/],
  ['defense', /防衛|自衛隊/],
  ['local', /地方|交付税|自治体/],
  ['infra', /公共事業|道路|防災|インフラ/],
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

/** 「いちばん大きい」「多い順」などのことば */
const BIGGEST_RE = /一番|いちばん|最大|大きい|多い|順/;

const matchAud = (q: string): AudId =>
  /子育て|こども|子ども|家庭|出産/.test(q)
    ? 'family'
    : /中小|事業|企業|会社|店|フリーランス/.test(q)
      ? 'biz'
      : /NPO|ＮＰＯ|団体|法人/i.test(q)
        ? 'npo'
        : /自治体|市町村/.test(q)
          ? 'local'
          : /個人|自分|学び|医療費/.test(q)
            ? 'person'
            : 'all';

/**
 * かっこの中で言う段階。公募・意見募集は、きょうの状態と日付（「意見募集中・12月18日まで」「公募は12月11日で終了」。
 * 締切の日付がなければ、状態は言わず「公募」「意見募集」）。同じ公募の、人が確かめた制度に締切より前の手順の期限があれば、
 * そのことも（「公募中・12月15日まで・依頼済みの人だけ」。lib/callProgram.ts）。どれも lib/updates.ts の callState・stageText の決まり
 */
const stageWord = (u: UpdateItem, ctx: ChatContext): string | null => callState(u, ctx.today, callProgram(u, ctx.model))?.note ?? stageText(u, ctx.today);

/** 「（国会審議）」「（意見募集中・12月18日まで）」のように段階を添える。段階のない発表には何も付けない */
const stageNote = (u: UpdateItem, ctx: ChatContext): string => {
  const s = stageWord(u, ctx);
  return s ? `（${s}）` : '';
};

/** AIが書いた文の前に付ける印（政策の動きのカードの「AI要約」の札と同じ） */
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

/** 動きの一次情報のリンク（https だけ。4件まで） */
const updateLinks = (us: readonly UpdateItem[]): SourceLink[] | undefined => {
  const out: SourceLink[] = [];
  for (const l of us.flatMap(u => safeLinks(u.links))) if (!out.some(o => o.url === l.url)) out.push({ name: l.name, url: l.url });
  return out.length ? out.slice(0, 4) : undefined;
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

export function localAnswer(question: string, ctx: ChatContext): ChatReply {
  const q = question;
  const { model, state } = ctx;
  const w = watchAnswer(q, ctx);
  if (w) return w;
  const quoted = quotedTitle(q);
  if (quoted) {
    const u = model.updates.find(x => x.title === quoted);
    if (u) return ansUpdate(u, ctx);
    const p = model.programs.find(x => x.name === quoted);
    if (p) return p.apply && /申請|書類|提出/.test(q) ? ansApply(p, ctx.today) : ansProgram(p, ctx.today);
  }
  // 「この件を説明して」は、政策の動きで開いている項目（カードの「AIに聞く」は、AIが書いた題を聞いた文に引かず、「この件」で聞く）
  const here = !quoted && /^(この件|この動き)/.test(q) && state.view === 'updates' && state.openUp ? model.upById.get(state.openUp) : undefined;
  if (here) return ansUpdate(here, ctx);
  if (state.view === 'apply' && /申請|書類|そろえ|提出/.test(q)) {
    const p = applyProgramOf(model, state);
    if (p) return ansApply(p, ctx.today);
  }
  // 予算の名前（分野・内訳・財源）を先に探し、聞き方は、その名前を除いた残りのことばで見分ける
  // （内訳「国立大学・私学などへの助成」の「私」「助成」や、「陸海空をまとめる部門」の「まとめ」を、制度やまとめの質問と取りちがえない）
  const names = budgetNamesIn(q, model.budget);
  const rest = names.reduce((s, n) => s.slice(0, n.at) + '　'.repeat(n.len) + s.slice(n.at + n.len), q);
  if (/私|わたし|自分|うち/.test(rest) && /制度|補助金|助成|給付|使える|もらえる|合う/.test(rest)) return ansMatched(ctx);
  if (/情報|プライバシー|設定/.test(rest) && /使われ|扱|保存|渡/.test(rest)) return ansPrivacy();
  const useName = names.find(n => n.kind !== 'src');
  const srcName = names.find(n => n.kind === 'src');
  // 分野：名前（「その他」も）があればその分野、なければ分野のことば（年金・自衛隊・返済など）
  const theme = (useName && model.useById.get(useName.id)?.theme) || matchTheme(q, ctx);
  // 制度の名前（「持続化補助金はまだ申し込める？」の「持続化補助金」）。予算の名前が出てくる質問は、予算として答える
  const named = names.length ? [] : namedPrograms(q, ctx);
  const callQ = OPEN_RE.test(rest);
  if (named.length) return callQ || named.length > 1 ? ansProgramStates(named, ctx) : ansProgram(named[0]!, ctx.today);
  // 立場を言わずに、いま受け付けている制度を聞かれたとき（「いま受付中の補助金は？」）
  if (callQ && PROGRAM_RE.test(rest) && matchAud(q) === 'all') return ansCalls(ctx);
  if (PROGRAM_RE.test(rest)) return ansPrograms(matchAud(q), ctx);
  if (/きょう|今日|けさ|今朝|まとめ/.test(rest)) return ansBrief(ctx);
  if (/最近|動き|ニュース|法律|法案|成立|決定/.test(rest)) return ansUpdates(theme, /成立|公布|法律/.test(rest), ctx);
  // 使いみちか財源かは、「全体のどれくらい」のような言い方ではなく、名前で決める。
  // 財源の名前が出てこなければ使いみちとして答える。両方が出てくるときは、先に出てくるほう。
  // ただし「国の借金の返済」「国債の利払い」は、財源の国債ではなく、使いみちの国債費
  const debtSpend = /返済|利払|償還/.test(rest) && model.useById.has('debt');
  const src = srcName && !debtSpend && (!useName || srcName.at < useName.at) ? model.srcById.get(srcName.id) : undefined;
  if (src) return ansRevenue(src, false, ctx);
  if (useName) {
    const u = model.useById.get(useName.id);
    const it = useName.item ? u?.drill?.items.find(x => x.id === useName.item) : undefined;
    if (u && it) return ansItem(u, it, ctx);
    return ansTheme(useName.id, ctx);
  }
  if (debtSpend) return ansTheme('debt', ctx);
  if (theme) return ansTheme(theme, ctx);
  // 名前の出てこない財源の質問（「税収はどこから来ている？」「税金はいくら？」「一番多い税は？」）は、財源をすべて並べて答える。
  // 「税金が一番使われているのは？」のように使いみちを聞くときは、財源では答えない
  const taxQ = /税/.test(rest) && !/使|支出/.test(rest);
  const topTax = taxQ && BIGGEST_RE.test(rest);
  if (taxQ || /税収|財源|どこから|発行/.test(rest)) return ansRevenue(undefined, topTax, ctx);
  if (BIGGEST_RE.test(rest)) return ansBiggest(ctx);
  return ansUnknown(q);
}

/**
 * 決まった規則では答えられない質問：そう1行で言い、質問のことばでサイトの中をさがすボタンを出す（画面は動かさない。
 * ボタンは actions に置くので、かんたん応答では、押されたときだけ動く：chat/controller.ts）。さがすことばが残らなければ、ボタンは出さない
 */
function ansUnknown(q: string): ChatReply {
  const words = searchWords(q);
  if (!words) return { text: UNKNOWN_LINE };
  return { text: `${UNKNOWN_LINE}下のボタンで、サイトの中を「${words}」でさがせます。`, actions: [{ label: searchLabel(words), run: { kind: 'search', query: words } }] };
}

const UNKNOWN_LINE = 'この質問には、決まった規則では答えられません。';

/** 問いの終わりの、たずねることば（「にいくら払った？」「はいまどの段階？」「について教えて」）。前に助詞があるものだけ */
const ASK_TAIL = /(?:に|へ|は|が|を|で|って|とは|では|には|について|の)(?:いま|今)?(?:いくら|いくつ|どれ|どの|どう|どこ|だれ|誰|何|なに|なん|いつ|教えて|おしえて|知りたい|説明|わかりやすく|見せて|みせて).*$/;

/**
 * 横断検索に渡す、質問のことば（打ったことばのまま。問いの終わりのたずねることばと記号を外す）。
 * 「三菱重工業にいくら払った？」→「三菱重工業」、「令和9年度予算はいまどの段階？」→「令和9年度予算」。
 * かなでないことばのあいだの「の」は、空白にする（「半導体の事業は？」→「半導体 事業」。空白で区切ったことばは、どれも含むものが当たる）
 */
export function searchWords(q: string): string {
  const s = q
    .replace(/[?？!！。]+/g, ' ')
    .trim()
    .replace(ASK_TAIL, '')
    .replace(/(?<=[^ぁ-ゟ])(?:は|って|とは|について)$/, '')
    .replace(/(?<=[^ぁ-ゟ\s])の(?=[^ぁ-ゟ\s])/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return [...s].slice(0, ACTION_LABEL_RULE.searchQueryMax).join('').trim();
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
  if (rel) text += `\n関連する最近の動きは${aiMark(aiWritten(rel))}「${rel.title}」${stageNote(rel, ctx)}です。`;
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
    action: { label: 'お金の流れを表示', run: { kind: 'flow', id: a.id, drill: false } },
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
 * 財源の答え。one があればその財源を、なければ財源をすべて大きい順に並べる。
 * topTax（「一番多い税は？」）のときは、税でいちばん大きいものを先に言い、図ではそれをえらぶ
 */
function ansRevenue(one: FlowSource | undefined, topTax: boolean, ctx: ChatContext): ChatReply {
  const { model } = ctx;
  const { fmt, fy } = model;
  const src = model.budget.src;
  if (one) {
    const change = changeOf(model.budget, { id: one.id, kind: 'src' });
    return {
      text: `${one.name}は${amountText(one)}で、一般会計の財源の${fmt.pct(choOf(one))}です。${changeLine(change)}${one.desc}`,
      action: { label: `お金の流れ › ${one.name} を表示`, run: { kind: 'flow', id: one.id, drill: false } },
      source: `出典：${fy.srcChip}`,
      // 税目ごとの金額は「予算のポイント」、国債とその他収入は「歳入歳出概算」。前年度との比較は、正確な金額の資料
      sources: budgetLinks(ctx, [one.tax ? 'mof-point' : 'mof-gaisan', change ? one.exact?.src : undefined])
    };
  }
  const items = [...src].sort((a, b) => choOf(b) - choOf(a));
  const first = items[0];
  if (!first) return { text: NOT_IN_DATA };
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
    action: { label: 'お金の流れを表示', run: { kind: 'flow', id: (top ?? first).id, drill: false } },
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
  const head = lawsOnly ? '最近、成立・公布された法律です。' : `${theme ? model.themeName(theme) + 'に関係する' : '最近の'}動きです。`;
  return {
    text: `${head}\n${list
      .map(u => {
        const s = stageWord(u, ctx);
        return `・${dayText(u.date, ctx.today)} ${aiMark(aiWritten(u))}${u.title}（${typeInfo(u.type).n}${s ? '・' + s : ''}）`;
      })
      .join('\n')}`,
    action: { label: '政策の動きを表示', run: { kind: 'updates', type: lawsOnly ? 'law' : 'all', theme: theme ?? 'all' } },
    source: 'それぞれの一次情報は、一覧の各項目から開けます。'
  };
}

/**
 * 「題」で聞かれた動きの説明。公募・意見募集は、きょうの状態を先に言う（締切を過ぎたら、終わったことと、その日。
 * 締切の日付がなければ、状態は言わない。同じ公募の制度に締切より前の手順の期限があれば、その期限まで／過ぎて依頼した人だけ）。
 * AIが書いた要約と要点（qa）は、［AI要約］の印から始める（印のあとの要点までが、AIの文）
 */
function ansUpdate(u: UpdateItem, ctx: ChatContext): ChatReply {
  const call = callState(u, ctx.today, callProgram(u, ctx.model));
  const lines: string[] = call ? [call.sentence] : [];
  lines.push(`${aiMark(aiWritten(u))}${u.summary || u.title}`);
  if (u.qa) lines.push(`・何が変わる：${u.qa.what}`, `・だれに関係：${u.qa.who}`, `・いつから：${u.qa.when}`);
  const s = callKind(u) ? null : stageName(u);
  if (s) lines.push(`いまの段階は「${s}」です。`);
  return {
    text: lines.join('\n'),
    action: { label: 'この動きを開く', run: { kind: 'update', id: u.id } },
    source: u.links.length ? `出典：${u.links.map(l => l.name).join('、')}` : undefined,
    sources: updateLinks([u])
  };
}

/** 制度のことを聞いていることば */
const PROGRAM_RE = /補助金|助成|給付|制度|支援|もらえる|使える|申請|公募|交付金/;
/** いま受け付けているか・いつまでかを聞いていることば */
const OPEN_RE = /受付中|募集中|受け付けて|申し?込め|応募でき|締切|しめきり|いつまで|まだ/;

/** 一覧の行に出す数（「制度をさがす」のはじめのカードと同じ並びで、ここまで） */
const LIST_MAX = 5;

/** 質問の立場から、マイページの立場へ。子育て世帯は「個人」で照合して、子育て世帯が対象の制度だけを残す */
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
 * 一覧の行に添える、制度のきょうの状態（「制度をさがす」のカードの札と同じ statusWord のことば）。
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

/** 段階を決めない並べ方（締切の近い順。受付が終わったものは後ろ）に使う、どれも同じ段階の照合（orderMatches は段階と受付だけを見る） */
const SAME_LEVEL: Match = { lv: 'maybe', why: [], ask: [], confirm: [], checks: [] };

/** 制度を「制度をさがす」と同じ決まり（lib/find.ts の orderMatches）で、締切の近い順に（受付が終わったもの・締切を過ぎたものは後ろ） */
const byDeadline = (ps: readonly Program[], today: string): Program[] => orderMatches(ps.map(p => ({ p, m: SAME_LEVEL })), today).map(x => x.p);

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
  // 一覧の札は、立場ではなく「受付中の補助金（Jグランツ）」に切りかえる（chat/actions.ts の runViewAction）
  return n ? { line: `受付中の補助金（Jグランツ）は${n}件です。`, act: { label: '受付中の補助金（Jグランツ）を表示', run: { kind: 'programs', aud: 'jgrants' } } } : null;
}

/** 照合の結果を「制度をさがす」の「あなたに合う制度」と同じに：対象外の見込みを除き、同じ並び（orderMatches） */
const findOrder = (programs: readonly Program[], pf: Profile, today: string): ProgramMatch[] => orderMatches(matchPrograms(programs, pf), today).filter(x => x.m.lv !== 'no');

/**
 * 立場を言って制度を聞かれたとき（「中小企業が申請できる補助金は？」）。「制度をさがす」と同じ照合と並べ方で答える：
 * マイページの立場が同じなら、その設定で（「あなたに合う制度」と同じ一覧）、ちがえば（まだなら）、その立場だけの設定で。
 * 状態ごとの数を先に言い、はじめの5件を、きょうの受付の状態といっしょに並べる（受付が終わったもの・依頼済みの人だけのものは、そう言う）。
 * 立場を言わなければ、設定があれば「あなたに合う制度」、なければ、いま受け付けている制度（ansCalls）
 */
function ansPrograms(aud: AudId, ctx: ChatContext): ChatReply {
  const { state, today } = ctx;
  if (aud === 'all') return state.pf.kind ? ansMatched(ctx) : ansCalls(ctx);
  const kind = KIND_OF_AUD[aud];
  const mine = state.pf.kind === kind;
  const list = findOrder(ctx.model.programs, mine ? state.pf : cleanProfile({ kind }), today).filter(x => aud !== 'family' || x.p.aud.includes('family'));
  if (!list.length) return { text: 'その立場に合う制度は、いまの一覧にはありません。' };
  const shown = list.slice(0, LIST_MAX);
  // 事業者・団体・自治体向けの質問には、受付中の補助金（Jグランツ）の数も添える
  const jg = aud === 'biz' || aud === 'npo' || aud === 'local' ? jgrantsPart(ctx) : null;
  return {
    text: [
      `${AUD[aud]}が使えそうな制度は${list.length}件です（${stateCounts(list.map(x => x.p), today)}）。`,
      // 設定で照合したときは、段階と理由も（立場だけのときは、どれも「条件しだい」なので言わない）
      ...shown.map(x => (mine ? matchLine(x, ctx) : `・${x.p.name}：${amtState(x.p, ctx)}`)),
      mine ? '判定はめやすです。正式な条件は、それぞれの募集要領で確認してください。' : '立場だけで見ています。マイページで設定を入れると、合うかどうかがはっきりします。',
      ...(jg ? [jg.line] : [])
    ].join('\n'),
    action: mine ? { label: 'あなたに合う制度を表示', run: { kind: 'programs', aud, matched: true } } : { label: '制度をさがす を表示', run: { kind: 'programs', aud } },
    actions: jg ? [jg.act] : undefined,
    sources: programLinks(shown.map(x => x.p))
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

/** 制度の名前の終わりに続く、たずねることば（「はまだ申し込める」「の締切はいつ」「について教えて」） */
const NAME_TAIL = /(?:は|って|とは|の|に|を|が)?(?:まだ|いま|今|いつ|どう|何|なに|申し?込|応募|受付|受け付け|締切|しめきり|について|教えて|おしえて|説明|知りたい).*$/;

/**
 * 質問が名前で指している制度（「持続化補助金はまだ申し込める？」→ 名前に「持続化補助金」のある制度）。
 * 似ているかは、ウォッチの案件の名前と同じ見方（chat/watch.ts の nameScorer：種類・対象のことばだけの重なりは数えない）で、3字以上。
 * いちばん似ているものを、同じ度合いのものはすべて（一般型と創業型など）
 */
function namedPrograms(q: string, ctx: ChatContext): Program[] {
  const body = q.replace(/[?？!！。\s]+$/, '').replace(NAME_TAIL, '');
  if (body.length < 2) return [];
  const scoreOf = nameScorer(body);
  let best = 2;
  let out: Program[] = [];
  for (const p of ctx.model.programs) {
    const n = scoreOf(p.name);
    if (n > best) {
      best = n;
      out = [p];
    } else if (n === best && out.length) out.push(p);
  }
  return out;
}

/** 名前で聞かれた制度の、きょうの受付の状態（「制度をさがす」のカードの「受付」と同じ statusLine の文）。公式のページを出典に */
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
 * まだ来ていない、締切より前に済ませる手順の期限（「書類の発行依頼は12月4日まで（あと1日）」。カードの札と同じことば）。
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

/** 「私に合う制度は？」：「制度をさがす」の「あなたに合う制度」と同じ一覧（照合・並べ方・対象外の見込みを除く）を、段階ときょうの受付の状態で */
function ansMatched(ctx: ChatContext): ChatReply {
  const { model, state } = ctx;
  const pf = state.pf;
  if (!pf.kind) {
    return {
      text: 'まだ設定がありません。マイページで立場や家族のことを入れると、合う制度をお答えできます。入力は任意で、この端末に保存されます。',
      action: { label: 'マイページを開く', run: { kind: 'view', view: 'me' } }
    };
  }
  const ms = findOrder(model.programs, pf, ctx.today);
  const summary = profileSummary(pf);
  if (!ms.length) {
    return {
      text: `いまの設定（${summary}）に合いそうな制度は、いまの一覧にはありません。`,
      action: { label: '制度をさがす を表示', run: { kind: 'programs', aud: 'all', matched: true } }
    };
  }
  const shown = ms.slice(0, LIST_MAX);
  return {
    text: [
      `いまの設定（${summary}）に合いそうな制度は${ms.length}件です（${stateCounts(ms.map(x => x.p), ctx.today)}）。`,
      ...shown.map(x => matchLine(x, ctx)),
      '判定はめやすです。正式な条件は、それぞれの募集要領で確認してください。'
    ].join('\n'),
    action: { label: 'あなたに合う制度を表示', run: { kind: 'programs', aud: 'all', matched: true } },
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
  return {
    text: `${first}${p.name}の提出先は、${ap.where}です。${ap.whereNote}\nそろえるものは次のとおりです。\n${ap.needs
      .map(n => `・${n.name}`)
      .join('\n')}\n提出はご本人が行います。正式に必要なものは、公募要領や窓口で確認してください。`,
    action: { label: '申請の準備を開く', run: { kind: 'apply', id: p.id } }
  };
}

/**
 * 入れた情報の扱い。マイページの「情報の扱い」の文と同じことを言う。
 * AIのサーバーにつないでいない作り（server が空）では、切りかえを出していないので、その名前は言わず、外に出ないことだけを言う
 */
function ansPrivacy(server: string | null = apiBase()): ChatReply {
  const head = '入れた設定は、この端末に保存されます。合う制度の判定と、申請の下書きに使います。';
  return {
    text: server
      ? // AIにつながらないときにも本当のことになるように、「AIが答えるとき」に限って言う
        `${head}「設定の要約をAIに送る」をオンにしたときだけ、「AIに聞く」でAIが答えるとき、短い要約を質問に添えて、このサイトのサーバーとAIの提供元に送ります。はじめはオフです。`
      : `${head}${AI_PROFILE_NONE}`,
    action: { label: 'マイページを開く', run: { kind: 'view', view: 'me' } }
  };
}

/** 手元の規則で答える provider。答えはすぐに決まるので、逐次の表示（onText）は使わない */
export function createLocalProvider(): ChatProvider {
  return {
    kind: 'local',
    modeLabel: CHAT_MODE_LABEL,
    footnote: CHAT_FOOTNOTE,
    ask: (question, context) => Promise.resolve(localAnswer(question, context))
  };
}

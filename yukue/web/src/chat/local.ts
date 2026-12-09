/**
 * かんたん応答：AIを使わず、決まった規則で、このサイトのデータから答える。
 * サーバーのAIがないとき（VITE_YUKUE_API を入れずにビルドしたとき）と、AIにつながらなかったときに答える。
 * ウォッチに関わる聞き方（chat/watch.ts）は、ほかより先に見る。
 * 答えの根拠は、画面に出しているデータだけ。お金の流れの数字には、予算データ（yukue/data/budget）の出典のリンクを付ける。
 */
import { AI_PROFILE_NONE, AUD, CHAT_FOOTNOTE, CHAT_MODE_LABEL, LV, typeInfo, type AudId } from '../content.ts';
import { fileUnsure } from '../data/fileState.ts';
import { apiBase } from '../lib/api.ts';
import { applySteps, DRAFT_HELP } from '../lib/apply.ts';
import { callProgram } from '../lib/callProgram.ts';
import { dayLabel, daysBetween, jstDayOf, parseYmd, slashDate } from '../lib/dates.ts';
import { cutNextText, cutoffOf, namesDate, programsFor, statusLine, statusWord } from '../lib/find.ts';
import { changeOf, changeSentence, type Change } from '../lib/flowDetail.ts';
import { sharePct } from '../lib/flowLayout.ts';
import { amountText, choOf, fmtCho, totalOf } from '../lib/format.ts';
import { matchPrograms } from '../lib/match.ts';
import { profileSummary } from '../lib/profile.ts';
import { AI_MARK_TEXT, aiWritten, callKind, callState, isHttps, isPassedLaw, safeLinks, pickByTheme, resolveBriefing, stageName, stageText } from '../lib/updates.ts';
import { applyProgramOf } from '../state/store.ts';
import type { Briefing, BudgetFile, DrillItem, FlowSource, FlowUse, Program, SourceLink, ThemeId, UpdateItem } from '../types.ts';
import { retryAct } from './actions.ts';
import type { ChatContext, ChatProvider, ChatReply } from './types.ts';
import { watchAnswer } from './watch.ts';

/** 質問のことばから分野を当てる（上から順に見る）。予算の名前（分野・内訳・財源）が出てこない質問に使う */
const THEME_RE: readonly (readonly [ThemeId, RegExp])[] = [
  ['debt', /借金|返済|利払|償還|国債費/],
  ['social', /社会保障|年金|医療|介護|子育て|こども|子ども|児童|福祉/],
  ['defense', /防衛|自衛隊/],
  ['local', /地方|交付税|自治体/],
  ['infra', /公共事業|道路|防災|インフラ/],
  ['edu', /教育|科学|大学|高校|学校|研究/],
  ['industry', /産業|エネルギー|農業|中小企業|半導体/]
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

export function localAnswer(question: string, ctx: ChatContext): ChatReply {
  const q = question;
  const { model, state } = ctx;
  const w = watchAnswer(q, ctx);
  if (w) return w;
  const quoted = (/「(.+?)」/.exec(q) ?? [])[1];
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
  if (/補助金|助成|給付|制度|支援|もらえる|使える|申請/.test(rest)) return ansPrograms(matchAud(q), ctx);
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
  return {
    text: `かんたん応答は、決まった規則で、このサイトのデータから答えます。答えられるのは、${model.fy.label}一般会計のお金の流れ（財源・使いみち・その内訳と推移）、最近の政策の動き、制度の一覧、ウォッチの案件についてです。下の質問例から試してみてください。`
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
    text += `\n当初予算の推移では、${y0}年度が${amountText({ v: a })}、${y1}年度が${amountText({ v: b })}です。`;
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
    return latest ? `${dayLabel(latest, today)}までの1週間に発表された動きのうち、とくに大きなものは次の${n}件です。` : `最近の動きのうち、とくに大きなものは次の${n}件です。`;
  }
  const day = parseYmd(briefing.date) ? briefing.date : jstDayOf(briefing.generatedAt);
  if (!day) return `いちばん新しいまとめでは、とくに大きな動きは次の${n}件です。`;
  const ago = daysBetween(day, today);
  if (ago === 0) return `きょう（${dayLabel(day, today)}）集めた中で、とくに大きな動きは次の${n}件です。`;
  const head = `${dayLabel(day, today)}に集めた中で、とくに大きな動きは次の${n}件です。`;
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
    // 届いたときに1回実行するのは action（無ければ actions の1つめ）。読み直しのボタンは、押されたときだけ動くように、action を必ず置く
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
        return `・${slashDate(u.date)} ${aiMark(aiWritten(u))}${u.title}（${typeInfo(u.type).n}${s ? '・' + s : ''}）`;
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

function ansPrograms(aud: AudId, ctx: ChatContext): ChatReply {
  // 「制度をさがす」のボタンで開く一覧と同じ並び・同じ件数（lib/find.ts の programsFor）
  const list = programsFor(ctx.model.programs, aud, ctx.today);
  if (!list.length) return { text: 'その立場に合う制度は、いまの一覧にはありません。' };
  return {
    text: `${aud === 'all' ? '一覧にある' : AUD[aud] + 'が使える'}制度は${list.length}件あります。\n${list
      .slice(0, 5)
      .map(p => {
        const state = programStateShort(p, ctx.today);
        const cut = cutAhead(p, ctx.today, state);
        return `・${p.name}：${p.amt}（${state}）${cut ? `。${cut}` : ''}`;
      })
      .join('\n')}\n金額と条件は、公式ページで確かめた日の内容です。申請の前に、担当省庁のページで最新の条件を確認してください。`,
    action: { label: '制度をさがす を表示', run: { kind: 'programs', aud } }
  };
}

/**
 * 制度の受付の状態。締切や、先に済ませる手順の期限を過ぎていたら、データの文（「受付中 ・ …まで」）は使わない
 * （lib/find.ts の statusLine・statusWord。「制度をさがす」のカードと同じことば）
 */
function programStateShort(p: Program, today: string): string {
  return statusLine(p, today) === p.statusText ? p.statusText : statusWord(p, today);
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
  return next && !namesDate(shown, next.date) ? cutNextText(next) : '';
}

function ansProgram(p: Program, today: string): ChatReply {
  return {
    text: `${p.name}は、${p.who}が対象の${p.kind}です。金額の目安は${p.amt}（${p.amtNote}）、${programStateSentence(p, today)}\n金額と条件は、公式ページで確かめた日の内容です。くわしい条件は担当省庁のページで確認してください。`,
    action: { label: '制度をさがす を表示', run: { kind: 'programs', aud: p.aud[0] ?? 'all' } }
  };
}

function ansMatched(ctx: ChatContext): ChatReply {
  const { model, state } = ctx;
  const pf = state.pf;
  if (!pf.kind) {
    return {
      text: 'まだ設定がありません。マイページで立場や家族のことを入れると、合う制度をお答えできます。入力は任意で、この端末に保存されます。',
      action: { label: 'マイページを開く', run: { kind: 'view', view: 'me' } }
    };
  }
  const ms = matchPrograms(model.programs, pf).filter(x => x.m.lv !== 'no');
  const summary = profileSummary(pf);
  if (!ms.length) {
    return {
      text: `いまの設定（${summary}）に合いそうな制度は、いまの一覧にはありません。`,
      action: { label: '制度をさがす を表示', run: { kind: 'programs', aud: 'all', matched: true } }
    };
  }
  return {
    text: `いまの設定（${summary}）に合いそうな制度は${ms.length}件です。\n${ms
      .slice(0, 5)
      .map(x => `・${x.p.name}：${LV[x.m.lv].n}${x.m.why[0] ? '（' + x.m.why[0] + '）' : ''}`)
      .join('\n')}\n判定はめやすです。正式な条件は、それぞれの募集要領で確認してください。`,
    action: { label: 'あなたに合う制度を表示', run: { kind: 'programs', aud: 'all', matched: true } }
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
  // 「次のとおりです」と言って何も並べない。下書きのひな形の無い制度に、下書きを言わない）
  const steps = applySteps(ap);
  const needs = steps.includes(1) ? `\nそろえるものは次のとおりです。\n${ap.needs.map(n => `・${n.name}`).join('\n')}` : '';
  const draft = steps.includes(2) ? `\n申請の準備では、${DRAFT_HELP}` : '';
  return {
    text: `${first}${p.name}の提出先は、${ap.where}です。${ap.whereNote}${needs}${draft}\n提出はご本人が行います。正式に必要なものは、公募要領や窓口で確認してください。`,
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

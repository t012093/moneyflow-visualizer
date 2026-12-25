/**
 * かんたん応答：国の予算の答え（お金の流れの数字）。使いみち・内訳・財源・税・借金・総額・順位・ほかの年度。
 * 数字は、予算データ（yukue/data/budget）の公表値だけを使い、出典のリンクを付ける。
 */
import { fyLabel } from '../lib/dates.ts';
import { changeOf, changeSentence, lifeLine, type Change } from '../lib/flowDetail.ts';
import { amountText, choOf, fmtCho, sharePct, totalOf } from '../lib/format.ts';
import { aiTitle, aiWritten, isHttps, isPassedLaw, pickByTheme } from '../lib/updates.ts';
import type { BudgetFile, DrillItem, FlowSource, FlowUse, SourceLink, ThemeId, UpdateItem } from '../types.ts';
import { asksRevised, asksTotal, otherYear, totalYearly, yearLine, yearsCompared, type Yearly } from './fiscal.ts';
import { ansChanged, ansCompare, ansLeast, ansOverYears, asksMost, asksTopYear, overYears, topYear, type Money } from './moneyMost.ts';
import { moneyLeft } from './moneyRead.ts';
import { aiMark, ansSearch, ansUpdate, NOT_IN_DATA, openUpdate, searchWords, stageNote } from './parts.ts';
import { HARD_CHAR, topicRun, wholeRuns } from './topicWords.ts';
import type { ChatContext, ChatReply } from './types.ts';
import { watchAnswer } from './watch.ts';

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

export const matchTheme = (q: string, ctx: ChatContext): ThemeId | undefined =>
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
 * 財源の名前のすぐあとに「費」が続くもの（「公債費」）は、財源の話ではないので数えない。
 * ほかの税の名前の一部（「地方消費税」の「消費税」、「防衛増税」「防衛特別法人税」の「防衛」）も、その予算の話ではない
 */
export function budgetNamesIn(q: string, budget: BudgetFile): BudgetName[] {
  const words: (Omit<BudgetName, 'at' | 'len'> & { w: string | undefined })[] = [];
  for (const u of budget.use) {
    words.push({ kind: 'use', id: u.id, w: u.name }, { kind: 'use', id: u.id, w: u.long });
    for (const it of u.drill?.items ?? []) words.push({ kind: 'item', id: u.id, item: it.id, w: it.name });
  }
  for (const s of budget.src) for (const w of [s.name, s.short, ...(s.alias ?? [])]) words.push({ kind: 'src', id: s.id, w });
  const hits: BudgetName[] = [];
  const taxes = otherTaxes(q, budget);
  for (const { w, ...name } of words) {
    if (!w) continue;
    for (let at = q.indexOf(w); at >= 0; at = q.indexOf(w, at + 1)) {
      if (name.kind === 'src' && q[at + w.length] === '費') continue;
      if (taxes.some(t => t.at <= at && at + w.length <= t.at + t.run.length)) continue;
      hits.push({ ...name, at, len: w.length });
    }
  }
  const inside = (h: BudgetName, o: BudgetName): boolean => o.at <= h.at && h.at + h.len <= o.at + o.len;
  return hits.filter((h, i) => !hits.some((o, j) => j !== i && inside(h, o) && (o.len > h.len || j < i))).sort((a, b) => a.at - b.at);
}

/** 使った額・残りの額を聞くことば（データにあるのは、予算の額） */
const USED_RE = /残(?:り|っ|額)|使った(?:額|お金|分)|いくら(?:くらい|ぐらい)?使った|執行/;
/** 「いちばん大きい」「多い順」などのことば */
const BIGGEST_RE = /一番|いちばん|最大|大きい|多い|順/;

/** 質問の読み方：names は予算の名前、rest はそれを除いた残りのことば、theme は分野 */
export interface MoneyAsk {
  names: readonly BudgetName[];
  rest: string;
  theme: ThemeId | undefined;
  /** ことばでサイトの中をさがして、当たるか（local.ts の SiteHits）。額で答えられないときの、さがすことばをえらぶ */
  hits?: (words: string) => boolean;
}

/**
 * 国の予算を聞く質問の答え。どの決まりにも当たらなければ、サイトの中をさがすボタン（ansSearch）。
 * 補正予算を入れた額を聞かれたら（「補正後の国債の発行額は？」）、データにある額か、無いことを先に言う（ほかの答えは、どれも当初予算の額）
 */
export function moneyAnswer(question: string, asked: MoneyAsk, ctx: ChatContext): ChatReply {
  // 画面の名前で聞かれたとき（「お金の流れは？」「防衛のお金の流れは？」）は、予算のこと。ことばの場所（names）が動かないように、同じ長さで置く
  const flowWord = (s: string): string => s.replace(/お金の流れ/g, '予算　　　');
  const q = flowWord(question);
  const ask = { ...asked, rest: flowWord(asked.rest) };
  const a = answer(q, ask, ctx);
  const run = a.action?.run;
  const flow = run?.kind === 'flow' ? run.id : run?.kind === 'view' && run.view === 'flow' ? '' : undefined;
  if (flow == null) return a;
  const said = asksRevised(q) ? { ...a, text: `${revisedLine(flow, ctx)}\n${a.text}` } : a;
  // 額のほかに聞かれたことが残っていれば（moneyRead.ts）、国のお金を聞いている質問には、入っていないことを言い足し、
  // そうでなければ（「年金の支給日は？」「医療費控除はいくらから？」）、額では答えない
  const others = otherTaxes(q, ctx.model.budget).filter(t => !/[減増免課納]税$/.test(t.run));
  const left = moneyLeft(q, [...placesOf(q, ask), ...others.map(t => ({ at: t.at, len: t.run.length }))], said.text);
  // ほかの税の名前（「消費税と地方消費税の違いは？」の「地方消費税」）も、答えの文に無ければ、残ったことば
  const taxes = others.filter(t => !said.text.includes(t.name)).map(t => t.run);
  const words = [...taxes, ...(left?.words ?? [])];
  // 税の率が変わるかを聞かれて、それを変える法律が無いとき（「所得税は下がる？」）も、税収の額は答えにならない
  if (ctx.model.srcById.get(flow)?.name.endsWith('税') && TAX_CHANGE_RE.test(ask.rest) && !otherYear(q, 0, ctx.today)) return ansOwn(q, ask, ctx, left?.joined, words);
  if (!left && !taxes.length && !USED_RE.test(ask.rest)) return perPerson(q, flow, said, ctx);
  if (left && (left.joined || !left.national) && (left.joined || left.words.length || left.other)) return ansOwn(q, ask, ctx, left.joined, words);
  const line = words.length
    ? `${words.slice(0, 2).map(w => `「${w}」`).join('')}のことは、この答えに入っていません。`
    : USED_RE.test(ask.rest)
      ? 'いくら使ったか、いくら残っているかは、このサイトのデータにありません。'
      : left?.why
        ? '理由は、この答えに入っていません。'
        : 'この答えは、国の予算の額だけです。';
  return { ...said, text: `${line}\n${said.text}` };
}

/** 1人あたりを聞かれて、答えに無いとき（内訳・財源・総額）は、答えの額を総人口で割った値を足す（お金の流れの画面と同じ割り方） */
function perPerson(q: string, flow: string, a: ChatReply, ctx: ChatContext): ChatReply {
  const { model } = ctx;
  const { fy } = model;
  const x =
    model.srcById.get(flow) ??
    model.budget.use.flatMap(u => u.drill?.items ?? []).find(i => i.id === flow) ??
    (asksTotal(q) ? { name: totalYearly(model.budget.fy).name, v: fy.total, exact: fy.exact } : undefined);
  if (!x || !/[1１一](?:人|にん)(?:当|あ)たり/.test(q) || a.text.includes('1人あたり') || !a.text.includes(amountText(x))) return a;
  const line = `${x.name}の${amountText(x)}は、人口1人あたりにすると${model.fmt.pc(choOf(x))}です。`;
  return { ...a, text: flow ? `${a.text}\n${line}` : `${line}\n${a.text}`, sources: [...(a.sources ?? []), ...(budgetLinks(ctx, ['stat-pop']) ?? [])] };
}

/** 額の答えが使ったことば：予算の名前。無ければ、分野のことばと、国債のことば */
function placesOf(q: string, { names, theme }: MoneyAsk): { at: number; len: number }[] {
  const all = (re: RegExp): { at: number; len: number }[] => [...q.matchAll(new RegExp(re.source, 'gu'))].map(m => ({ at: m.index, len: m[0].length }));
  const debt = /国債|借金|債務|返済|利払い?|利子|利息|償還|元本|借り(?:入れ)?[るたてま]?/;
  const of = THEME_RE.find(([id]) => id === theme)?.[1];
  return [
    ...names,
    ...(names.length || !of ? [] : [...all(of), ...(theme === 'social' ? all(CHILD_WORDS) : [])]),
    ...(names.some(n => n.id === 'bond' || n.id === 'debt') || theme === 'debt' ? all(debt) : []),
    ...(theme === 'defense' || names.some(n => n.id === 'defense') ? all(/防衛(?:省|大臣)/) : [])
  ];
}

function answer(q: string, { names, rest, theme }: MoneyAsk, ctx: ChatContext): ChatReply {
  const { model, state } = ctx;
  const useName = names.find(n => n.kind !== 'src');
  const srcName = names.find(n => n.kind === 'src');
  // 自分や会社の借金のこと（「住宅ローンの返済がきつい」「借金が返せない」）。国の借金（国債）の額は、答えにならない
  if (asksOwnDebt(q)) return ansSearch(ownWords(q, undefined));
  // ほかの年度の額を聞かれたか（「去年の防衛費は？」「令和7年度の税収は？」）
  const year = otherYear(q, model.fy.years.at(-1) ?? 0, ctx.today);
  const ofTheme = (id: string): ChatReply => inYear(year, yearlyOf(model.useById.get(id)), ansTheme(id, ctx), ctx);
  // 年齢・保険料・条件・対象を聞く質問（「年金は何歳から？」「介護保険料はいくら？」）に、使いみちの額で答えない（税は、どんな税かの説明があるので答える）
  if (NOT_MONEY_RE.test(rest) && !SPEND_RE.test(rest) && names[0]?.kind !== 'src' && (names.length || theme)) return ansSearch(namedRun(q, names[0]) ?? searchWords(q));
  // 国債への依存度（「国債の依存度は何%？」）は、数字の札（budget.tiles）にある
  const lean = /依存度/.test(rest) && (!names.length || srcName?.id === 'bond') ? ansTile('依存度', 'bond', ctx) : null;
  if (lean && !year) return lean;
  // 予算のデータに無い税（「固定資産税はいくら？」「地方消費税は？」「定額減税は今年で終わる？」）
  const taxQ = /税/.test(rest) && !/使|支出/.test(rest);
  const topTax = taxQ && BIGGEST_RE.test(rest);
  const other = !names.length && !topTax ? otherTaxes(q, model.budget)[0]?.name : undefined;
  // 自分の負担・受け取り・手続きを聞く質問（「医療費は何割負担？」「年金はいつ振り込まれる？」「給食費が払えない」）も、国の予算の額では答えない
  if (asksOwn(q, rest) && (names.length || theme || /税/.test(rest))) {
    if (other) return ansSearch(other);
    // どの税とも言わずに、率が変わるかを聞かれたとき（「税率は変わる？」）は、成立した税の法律で答える
    const law = names.length || theme ? undefined : anyTaxLaw(q, ctx);
    if (law) return ansUpdate(law, ctx);
    const tax = names[0]?.kind === 'src' ? model.srcById.get(names[0].id) : undefined;
    const changed = tax && TAX_CHANGE_RE.test(rest) ? taxLaw(tax, ctx) : undefined;
    if (changed) return ansUpdate(changed, ctx);
    // 税率は、その税の説明にあれば（消費税）、それを先に
    return tax && RATE_RE.test(rest) && tax.desc.includes('税率') ? ansRevenue(tax, false, ctx, false, true) : ansOwn(q, { names, theme }, ctx);
  }
  // いくつかの年度をくらべる（「2020年から2023年まで防衛費はどれだけ増えた？」「令和2年度と比べて増えた？」）
  const span = yearsCompared(q, model.fy.years.at(-1) ?? 0, ctx.today);
  if (span.length > 1) {
    const m = names[0] ? moneyOf(names[0], ctx) : undefined;
    const u = m ?? (theme ? moneyOf({ kind: 'use', id: theme, at: 0, len: 0 }, ctx) : undefined);
    const of = u ? yearlyOf(u.x) : /税/.test(rest) ? taxYearly(ctx) : /予算|歳出/.test(rest) ? totalYearly(model.budget.fy) : undefined;
    if (of) return ansYears(of, span, u, ctx);
  }
  // 国の予算の全体（「国の予算はいくら？」「去年の予算は？」「去年と今年の予算はどっちが多い？」）
  const versus = !names.length && !theme && BOTH_YEARS.test(q) && /予算|歳出/.test(rest);
  if (versus || asksTotal(q)) return ansTotal(versus ? null : year, ctx, versus && /どっち|どちら|多い|大きい|増え|減っ/.test(rest));
  // 名前を並べてくらべる（「所得税と消費税はどっちが多い？」「医療費と年金はいくら？」）
  const several = !year ? listed(q, names, ctx) : null;
  if (several) return withLinks(ansCompare(several, rest, ctx), several, ctx);
  // いちばん多かった年（「税収が一番多かった年は？」「防衛費は過去最大？」）と、増えた・減った・小さいものの順位（moneyMost.ts）
  const ranked = asksTopYear(rest) ? ansTopYear(q, { names, rest, theme }, ctx) : ansMost(q, { names, rest, theme }, ctx);
  if (ranked) return ranked;
  if (other) return ansOtherTax(other, q, ctx);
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
  const anyLaw = taxQ && !topTax ? anyTaxLaw(q, ctx) : undefined;
  if (anyLaw) return ansUpdate(anyLaw, ctx);
  if (taxQ || /税収|財源|どこから|発行/.test(rest)) return inYear(year, taxYearly(ctx), ansRevenue(undefined, topTax, ctx), ctx);
  if (BIGGEST_RE.test(rest)) return ansBiggest(ctx, year);
  return ansSearch(searchWords(q));
}

/** 去年と今年をくらべているか（「去年と今年の予算はどっちが多い？」） */
const BOTH_YEARS = /(?:去年|昨年度?|前年度?|前の年度?)と(?:今年度?|比べ|くらべ)|今年度?と(?:去年|昨年度?|前年度?|前の年度?)/;

/** 税率を聞くことば（「消費税は何%？」。「全体の何%？」は、割合のこと） */
const RATE_RE = /税率|何[%％]|(?:何|なん)パーセント/;
/** 自分の負担・受け取り・手続きのことば。「払えない」「困っている」も。困窮・医師の看護などの、制度や仕事の名前は入れない */
const OWN_RE =
  /[何〇一二三四五六七八九0-9０-９]割(?!引)|自己負担|税率|何[%％]|(?:何|なん)パーセント|振り?込|払え(?:な|ま)|納め|納付(?!金)|滞納|引かれ|取られ|天引|免除|無料|タダ|看病|返せ(?:な|ま)|返しきれ|困(?:っ|る|り)|きつ[いく]|苦し[いく]|つら[いく]|しんどい|(?:いくら|どれ?くらい|どのくらい)(?:かか(?:る|り)|必要)|年金[^?？。、予費]{0,6}(?:減る|減ら|下が|上が|増える|カット)/;
/** 自分の負担や受け取りを聞いているか。国のお金のことば（「予算」「全体の」「国の」）があれば、国のほう */
const asksOwn = (q: string, rest: string): boolean => OWN_RE.test(q) && !SPEND_RE.test(rest) && !/全体|歳[出入]|財源|占め|税収|(?<!負担)割合|(?:国|政府|日本)[のが]/.test(rest);

/** 自分や会社の借金のことば */
const OWN_DEBT_RE = /奨学金|ローン|カード|リボ|サラ金|消費者金融|キャッシング|(?:私|わたし|自分|うち|家|親|夫|妻|会社|お?店|事業|個人)の(?:借金|負債|返済|借り?入れ?)|返済[^?？。]{0,4}(?:いつから|いつまで|何年|でき(?:な|ま))/;
const asksOwnDebt = (q: string): boolean =>
  /借金|返済|返せ|返しきれ|利子|利息|償還|負債|借り?入れ/.test(q) && (OWN_DEBT_RE.test(q) || OWN_RE.test(q)) && !SPEND_RE.test(q) && !/国債|(?:国|政府|日本)[のがは]/.test(q);

/** さがすことば：予算の名前の入った語。無ければ、自分のお金のことば（「が払えない」）の前まで */
function ownWords(q: string, name: BudgetName | undefined): string {
  const run = namedRun(q, name);
  if (run) return run;
  const head = searchWords(q.slice(0, OWN_RE.exec(q)?.index ?? q.length).replace(/(?:に|で|と)?(?:は|も|の|が|を|に|で|と)?[、\s]*$/, ''));
  return [...head].length >= 2 ? head : searchWords(q);
}

/** それだけでさがしても、聞かれたことに近づかないことば */
const COMMON_WORD = /^(?:仕事|会社|生活|暮らし|家計|問題|場合|利用者|対象者|大変|心配|決算)$/;
/**
 * 額では答えられない質問の、さがすことば：予算の名前の入った別のもの（joined：「医療費控除」）。無ければ、予算の名前と残ったことば（words）の組、
 * 残ったことば、予算の名前の順に、サイトの中で当たるもの（「所得税 確定申告」「確定申告」「所得税」）。どれも当たらなければ、予算の名前
 */
function askedWords(q: string, { names, hits }: Pick<MoneyAsk, 'names' | 'hits'>, joined: string | undefined, words: readonly string[]): string {
  if (joined) return joined;
  const name = names[0] ? ownWords(q, names[0]) : '';
  const nouns = words.filter(w => !COMMON_WORD.test(w));
  const all = [...(name ? words.map(w => `${name} ${w}`) : []), ...nouns, ...(name ? [name] : [])];
  return (hits && all.find(hits)) || name || nouns[0] || ownWords(q, undefined);
}

/** 自分の負担や受け取りを聞かれたとき：答えられないと言い、お金の流れの数字は国の予算の額だと断って、2つめのボタンでそのページへ */
function ansOwn(q: string, ask: Pick<MoneyAsk, 'names' | 'theme' | 'hits'>, ctx: ChatContext, joined?: string, left: readonly string[] = []): ChatReply {
  const { model } = ctx;
  const { names, theme } = ask;
  const [n] = names;
  // 分野のことばが、別のものの名前の一部なら（「文部科学省」「地方創生」）、その分野のページへは案内しない
  const m = n ? moneyOf(n, ctx) : theme && !joined ? ({ kind: 'use', x: model.useById.get(theme)! } as const) : undefined;
  const words = askedWords(q, ask, joined, left);
  if (!m?.x) return ansSearch(words);
  const r = ansSearch(words, { label: `お金の流れ › ${m.x.name} を表示`, run: { kind: 'flow', id: m.x.id, drill: false } });
  return { ...r, text: `${r.text}\nお金の流れにある「${m.x.name}」の数字は、国の予算の額です。` };
}

/** 補正予算を入れた額の1文。国債の発行額は、数字の札（budget.tiles の「6月の補正後は 32.7兆円」）にある。ほかの額は、データに無い */
function revisedLine(id: string, ctx: ChatContext): string {
  const { budget, fy } = ctx.model;
  const said = id === 'bond' ? budget.tiles.find(t => t.label.includes('国債') && t.unit === '兆円')?.delta : undefined;
  if (said && /補正後は\s*[\d.]+兆円/.test(said)) return `新しく発行する国債は、${said.replace(/\s+/g, '')}です。下は、当初予算の額です。`;
  return `補正予算を入れた額は、このサイトのデータにありません。下は、当初予算の額です。${id ? '' : lifeLine(fy.lifeNote).lead}`;
}

/** 数字の札（budget.tiles）のひとつの答え。補正後の数字も、札の添え書き（「6月の補正後は 26.1%」）にあれば */
function ansTile(label: string, id: string, ctx: ChatContext): ChatReply | null {
  const { model } = ctx;
  const t = model.budget.tiles.find(x => x.label.includes(label));
  const now = model.srcById.get(id);
  if (!t || !now) return null;
  return { ...ansRevenue(now, false, ctx), text: `${t.label}は${t.value}${t.unit}です（${model.fy.label}の当初予算）。${/補正後/.test(t.delta) ? `${t.delta.replace(/\s+/g, '')}です。` : ''}\n${ansRevenue(now, false, ctx).text}` };
}

/** 聞かれたいくつかの年度の額を、年度の順に並べる */
/** 分野の説明に、その年度だけのことわりがあれば（防衛の2023年度は、次の年度からの分の繰入れを含む）、その年度の額に添える */
const yearNote = (of: Yearly, years: readonly number[]): string =>
  (of.desc ?? '')
    .split(/(?<=。)/)
    .filter(s => years.some(y => s.includes(`${y}年度`)))
    .map(s => s.replace(/\d{4}(?=年度)/g, y => fyLabel(Number(y)).replace(/年度$/, '')))
    .join('');

function ansYears(of: Yearly, years: readonly number[], m: Money | undefined, ctx: ChatContext): ChatReply {
  const { budget, fy } = ctx.model;
  const now = fy.years.at(-1) ?? 0;
  return {
    text: [...years]
      .sort((a, b) => a - b)
      .map(y => (y === now ? `${fyLabel(y)}の${of.name}は、当初予算で${amountText(m ? m.x : of.name === '税収' ? { v: of.trend?.at(-1) ?? 0 } : { v: fy.total, exact: fy.exact })}です。` : yearLine(of, y, budget.fy)))
      .join('\n')
      .concat(yearNote(of, years).replace(/^(?=.)/s, '\n')),
    action: m ? { label: `お金の流れ › ${m.x.name} を表示`, run: { kind: 'flow', id: m.x.id, drill: false } } : { label: 'お金の流れを表示', run: { kind: 'view', view: 'flow' } },
    source: `出典：${fy.srcChip}`,
    sources: budgetLinks(ctx, ['mof-stat19', m?.x.exact?.src])
  };
}

/** 予算の名前の指すもの（使いみち・内訳・財源） */
function moneyOf(n: BudgetName, { model }: ChatContext): Money | undefined {
  const u = n.kind === 'src' ? undefined : model.useById.get(n.id);
  const x = n.kind === 'src' ? model.srcById.get(n.id) : n.item ? u?.drill?.items.find(i => i.id === n.item) : u;
  return x ? { kind: n.kind, x, theme: u?.theme } : undefined;
}
const usesOf = ({ model }: ChatContext): Money[] => model.budget.use.map(x => ({ kind: 'use', x, theme: x.theme }));
const itemsOf = (u: FlowUse | undefined): Money[] => (u?.drill?.items ?? []).map(x => ({ kind: 'item', x, theme: u!.theme }));

/** 並べて聞かれたもののあいだ（「所得税と消費税」「医療費、年金」「防衛費か教育費か」） */
const BETWEEN = /^(?:関係費|費)?(?:の(?:予算|額|支出|税収))?(?:と|や|、|・|および|及び|か、?)$/;
/** 質問が並べて聞いている予算の名前（分野のことばも。「防衛費と教育費はどっちが多い？」）。並べていなければ null */
function listed(q: string, names: readonly BudgetName[], ctx: ChatContext): Money[] | null {
  const { model } = ctx;
  const taxes = otherTaxes(q, model.budget);
  const all: { at: number; len: number; m: Money | undefined }[] = names.map(n => ({ at: n.at, len: n.len, m: moneyOf(n, ctx) }));
  for (const [id, re] of THEME_RE) {
    const x = model.useById.get(id);
    if (!x || id === 'debt') continue;
    for (const hit of q.matchAll(new RegExp(re.source, 'g'))) {
      if (taxes.some(t => t.at <= hit.index && hit.index < t.at + t.run.length)) continue;
      if (!all.some(o => o.at < hit.index + hit[0].length && hit.index < o.at + o.len)) all.push({ at: hit.index, len: hit[0].length, m: { kind: 'use', x, theme: x.theme } });
    }
  }
  all.sort((a, b) => a.at - b.at);
  const run = all.filter((o, i) => (i > 0 && BETWEEN.test(q.slice(all[i - 1]!.at + all[i - 1]!.len, o.at))) || (i + 1 < all.length && BETWEEN.test(q.slice(o.at + o.len, all[i + 1]!.at))));
  const ms = run.flatMap(o => (o.m ? [o.m] : []));
  const one = ms.filter((m, i) => ms.findIndex(o => o.x.id === m.x.id) === i);
  return one.length > 1 && one.length <= 6 ? one : null;
}

/** 順位とくらべ方の答えに、出典のリンクを付ける（予算の額・前年度の額・推移） */
const withLinks = (r: ChatReply, ms: readonly Money[], ctx: ChatContext, trend = false): ChatReply => ({
  ...r,
  sources: budgetLinks(ctx, [...ms.map(m => ('src' in m.x ? m.x.src : undefined)), ...ms.map(m => m.x.exact?.src), trend ? 'mof-stat19' : undefined])
});

/** 増えた・減った・小さいものの順位（「去年から一番増えた予算は？」）。範囲は、分野の名前があればその内訳、税なら税目、なければ使いみち */
function ansMost(q: string, { names, rest, theme }: MoneyAsk, ctx: ChatContext): ChatReply | null {
  const { model } = ctx;
  const most = asksMost(rest);
  const [n] = names;
  // 1つの内訳・財源のこと（「年金は一番増えた？」）と、わけを聞く質問は、順位では答えない
  if (!most || n?.item || n?.kind === 'src' || /なぜ|どうして|理由/.test(rest)) return null;
  const u = model.useById.get(n?.id ?? theme ?? '');
  const taxes: Money[] = model.budget.src.filter(s => s.tax).map(x => ({ kind: 'src', x }));
  const [of, all] = u ? [`${u.name}の内訳`, itemsOf(u)] : /税/.test(rest) && !/使|支出/.test(rest) ? ['税', taxes] : ['使いみち', usesOf(ctx)];
  if (most === 'least') {
    const r = ansLeast(of, all, ctx);
    return r && withLinks(r, all, ctx);
  }
  const long = overYears(q) ? ansOverYears(all, most, ctx) : null;
  if (long) return withLinks(long, all, ctx, true);
  const inner = u ? [] : model.budget.use.flatMap(itemsOf);
  const r = ansChanged(of, all, most, ctx, /率|割合|何倍/.test(rest), inner);
  return r && withLinks(r, all, ctx);
}

/** いちばん多かった（少なかった）年（「税収が一番多かった年は？」）。推移の無いものなら null */
function ansTopYear(q: string, { names, rest, theme }: MoneyAsk, ctx: ChatContext): ChatReply | null {
  const { model } = ctx;
  const m = names[0] ? moneyOf(names[0], ctx) : undefined;
  const u = theme ? model.useById.get(theme) : undefined;
  const of = m ? yearlyOf(m.x) : /税/.test(rest) ? (otherTaxes(q, model.budget).length ? undefined : taxYearly(ctx)) : u ? yearlyOf(u) : /予算|歳出/.test(rest) ? totalYearly(model.budget.fy) : undefined;
  const top = of ? topYear(of.name, of.trend, asksTopYear(rest) ?? 'max', ctx) : null;
  if (!of || !top) return null;
  const at = m?.x ?? (of.name === '税収' ? undefined : u);
  return {
    text: top.text + yearNote(of, top.years),
    action: at ? { label: `お金の流れ › ${at.name} を表示`, run: { kind: 'flow', id: at.id, drill: false } } : { label: 'お金の流れを表示', run: { kind: 'view', view: 'flow' } },
    source: `出典：${model.fy.srcChip}`,
    sources: budgetLinks(ctx, ['mof-stat19'])
  };
}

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

/** 額ではなく、年齢・保険料・条件・対象や、人のことを聞くことば（予算の答えは、その質問の答えにならない。「防衛大臣は誰？」に、防衛関係費の額） */
const NOT_MONEY_RE = /締め?切|しめきり|申請(?:期限|期間)|いつまで|何歳|何才|[0-9０-９]+[歳才]|保険料|条件|対象|要件|資格|手続|(?:誰|だれ)(?!.*(?:もらえ|使え|受け取|受けられ))|(?:大臣|政務官|長官)(?!.*(?:予算|いくら))/;

/** 予算の名前（name）の入った、打ったままの語（「介護保険料」）。名前が無ければ undefined */
export function namedRun(q: string, name: BudgetName | undefined): string | undefined {
  if (!name) return undefined;
  let from = name.at;
  let to = name.at + name.len;
  while (from > 0 && HARD_CHAR.test(q[from - 1]!)) from--;
  while (to < q.length && HARD_CHAR.test(q[to]!)) to++;
  return q.slice(from, to);
}

/**
 * 子ども・子育てを言うことば（児童福祉・児童虐待などは、社会保障の全体のまま）。(1) は、続きの漢字とカタカナ（「家庭庁」「食堂」）。
 * 「子育て支援」「少子化対策」「子育て世帯」のように、分野を言う続きは入れない
 */
const CHILD_WORDS = /(?:子育て|子ども|こども|子供|少子化)(?:政策|対策|施策|支援|関連|関係|世帯|予算|費)*/u;
const CHILD_RE = new RegExp(`${CHILD_WORDS.source}([\\p{Script=Han}ァ-ヶー]*)`, 'u');

/**
 * 制度に使っている国のお金を聞くことば（「の予算」「への支出」「にいくら使っている」「にどれくらいかけた」）。
 * もらえる額を聞く「はいくら出る」「いくら払われる」「いくらもらえる」、「を使って」「を使った」「何に使う」、「対象になる費用」は、ここに入れない（制度の答え）。
 * 「に使われている」は、制度の名前のすぐあとのときだけ（spentOn）
 */
export const SPEND_RE = /予算|支出|(?:に|へ)(?:いくら|どれくらい|どのくらい|どれだけ)(?:の(?:お金|予算)を?)?(?:使|かけ)/;

/** 使いみち・内訳・財源の、年度ごとの額（fiscal.ts） */
const yearlyOf = (x: FlowUse | DrillItem | FlowSource | undefined): Yearly => ({
  name: (x && 'long' in x && x.long) || x?.name || '',
  okuPrev: x?.exact?.okuPrev,
  trend: x && 'trend' in x ? x.trend : undefined,
  desc: x?.desc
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
    text: `${yearLine(of, year, budget.fy)}${yearNote(of, [year])}\n${fy.label}の予算では、${now.text}`,
    sources: [...(now.sources ?? []), ...stat.filter(s => !now.sources?.some(o => o.url === s.url))]
  };
}

/** 国の予算の全体：いくらか、前の年度からの増減、10年の推移、大きい使いみち。versus なら、前年度とどちらが多いかを先に */
function ansTotal(year: number | null, ctx: ChatContext, versus = false): ChatReply {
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
    ...(versus && change?.sen ? [`${fy.label}のほうが、前年度より${change.sen > 0 ? '多い' : '少ない'}です。`] : []),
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

/** いちばん大きい使いみち。ほかの年度（year）を聞かれたら、推移にあればその年度の順位を、無ければ、そのことを先に言う */
function ansBiggest(ctx: ChatContext, year: number | null = null): ChatReply {
  const { model } = ctx;
  const { fmt } = model;
  const items = [...model.budget.use].sort((a, b) => choOf(b) - choOf(a));
  if (year) {
    const now = ansBiggest(ctx);
    const k = model.fy.years.indexOf(year);
    const then = items.flatMap(u => (u.trend?.length === model.fy.years.length && k >= 0 ? [{ u, v: u.trend[k]! }] : [])).sort((a, b) => b.v - a.v);
    const line =
      then.length === items.length && then.length > 2
        ? `${fyLabel(year)}の当初予算で大きい使いみちは、${then.slice(0, 3).map(o => `${o.u.name}（${amountText({ v: o.v })}）`).join('、')}の順です。`
        : `${fyLabel(year)}の使いみちごとの額は、${year > (model.fy.years.at(-1) ?? year) ? 'まだ' : ''}このサイトのデータにありません。`;
    return { ...now, text: `${line}\n${model.fy.label}の予算では、${now.text}`, sources: [...(now.sources ?? []), ...(budgetLinks(ctx, ['mof-stat19']) ?? [])] };
  }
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
 * 質問が名前で言っている、予算のデータに無い税や減税（「固定資産税」「地方消費税」「防衛増税」「定額減税」「ふるさと納税」）。出てくる順に、場所と。
 * 税の全体を言うことば（「国税」「税金」「減税」「直接税」）と、予算のデータにある名前（消費税・地方交付税など。「今年度の」のような前置きが付いても）は入れない
 */
function otherTaxes(q: string, budget: BudgetFile): { name: string; run: string; at: number }[] {
  const known = new Set([...budget.src.map(s => s.name), ...budget.use.flatMap(u => [u.name, u.long, ...(u.drill?.items ?? []).map(i => i.name)])]);
  return [...q.matchAll(/ふるさと納税|たばこ税|地方(?:自治体)?の税(?:収|金)?|[\p{Script=Han}ァ-ヶー]+税(?![\p{Script=Han}])/gu)].flatMap(m => {
    const [run] = m;
    const bare = run.replace(/^(?:(?:今|昨|来|前|同)年度?|去年|年度?|現在|日本|国)(?=.{2,}税)/, '');
    if (known.has(run) || known.has(bare) || /^(?:国|租|[直間]接|新|重|各|他|諸|全|総|主要|納|増|減|脱|節|課|非課|免|年|今年度?|来年度?|昨年度?|去年|一番|大)税$/.test(run)) return [];
    return [{ name: run.startsWith('地方の') || run.startsWith('地方自治体の') ? '地方税' : run, run, at: m.index }];
  });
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
 * 国債の額は、その年度に新しく発行する額（いままでの借金の残高ではない）。残高を聞かれたら（balance）、データに無いと先に言う。
 * 税率を聞かれたら（rate）、説明（税率も書いてある）と、率を変える法律を先に
 */
function ansRevenue(one: FlowSource | undefined, topTax: boolean, ctx: ChatContext, balance = false, rate = false): ChatReply {
  const { model } = ctx;
  const { fmt, fy } = model;
  const src = model.budget.src;
  if (one) {
    const change = changeOf(model.budget, { id: one.id, kind: 'src' });
    const law = taxLaw(one, ctx);
    const amount = `${one.name}は${amountText(one)}で、一般会計の財源の${fmt.pct(choOf(one))}です。${one.id === 'bond' ? `${fy.label}に新しく発行する額で、借金の残高ではありません。` : ''}${changeLine(change)}`;
    const lawLine = law ? taxLawLine(law, ctx) : '';
    return {
      text: rate
        ? `${one.name}は、${one.desc}${lawLine}\n${amount.replace(`${one.name}は`, `${one.name}の税収は`)}`
        : (balance ? '国の借金の残高（いままでに借りて、まだ返していない額の全部）は、このサイトのデータにありません。\n' : '') +
        `${amount}${one.desc}${lawLine}`,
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

import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { parse } from 'node-html-parser';
import { z } from 'zod';
import { clockText } from '../../shared/clock.ts';
import type { UpdateItem } from '../../shared/types.ts';
import { importanceOf, STAGES, type StagedType } from './classify.ts';
import { ENRICH_MODEL } from './config.ts';
import type { PoliteClient } from './http.ts';
import { billStageAgain } from './sources/shugiin.ts';
import { jaDate, plainSentence } from './sources/wording.ts';
import { squash, toHalfWidth, truncate } from './text.ts';

/**
 * AIによる整形（任意）。ANTHROPIC_API_KEY があるときだけ動く。
 * 重要度の高い項目について、発表ページの本文を読み、分かりやすい題・要約・
 * 「何が変わる／だれに関係／いつから」を作る。規則による分類の取りこぼしも直す。
 */

const Enriched = z.object({
  title: z.string().describe('何が起きたかが分かる題。40字以内。発表にない評価の言葉は入れない'),
  summary: z.string().describe('1〜2文の要約。です・ますで書く。数字や日付は本文にあるものだけ'),
  what: z.string().describe('何が変わるか。です・ますで書く。本文から分からなければ「発表からは分かりません」'),
  who: z.string().describe('だれに関係するか。です・ますで書く'),
  when: z.string().describe('いつからか、いつまでか。です・ますで書く'),
  type: z.enum(['law', 'budget', 'tax', 'system', 'grant', 'news']),
  theme: z.enum(['social', 'debt', 'local', 'defense', 'infra', 'edu', 'industry', 'other', 'whole']),
  importance: z.number().describe('0〜100。暮らしやお金の流れへの影響が大きいほど高く'),
  noise: z.boolean().describe('人事・入札・会議資料の掲載など、多くの人に関係しない定型の発表なら true')
});
export type EnrichedFields = z.infer<typeof Enriched>;

const SYSTEM = [
  'あなたは、日本の国の発表を、ふつうの人に分かる言葉で整理する編集者です。',
  '与えられた題と本文だけを根拠にしてください。本文にない数字、日付、評価を足してはいけません。',
  '政策への賛否や、良い・悪いの判断は書きません。事実と仕組みだけを書きます。',
  '役所の言い回しは、意味を変えずに、短い日常の言葉に直します。',
  '要約と「何が変わる／だれに関係／いつから」は、どの文も、です・ますで終えます（「…を決定しました。」「…が対象です。」「2027年4月1日からです。」）。「…した。」「…である。」や、名詞だけ（「…の公募。」）で文を終えません。',
  '分類の意味：law=法律、budget=予算・決算・予備費、tax=税、system=制度・計画・政令・意見募集、grant=補助金などの公募、news=それ以外。',
  '分野の意味：social=年金・医療・介護・子育て、debt=国債、local=地方、defense=防衛、infra=公共事業・防災、edu=教育・科学、industry=産業・エネルギー・農業、whole=予算全体・税、other=その他。',
  '書いた題と文は保存されて、締切を過ぎたあとも何か月も読まれます。だから「受付中」「募集中」「受け付けています」「募集しています」「申請できます」のような、いま受け付けているかどうかを表す言い方は書きません。いつまでかは、締切の日付で書きます。',
  '締切や期限などの日付は、必ず年を付けて「2026年12月15日」の形で書きます。「12月15日」「来月」「今年度」のような、年の分からない書き方はしません。年が題・本文・締切の欄から分からない日付は、書きません。'
].join('\n');

export interface Enricher {
  enrich(item: UpdateItem, pageText: string): Promise<EnrichedFields | null>;
}

export interface Usage {
  input: number;
  output: number;
}

/** 安全上の理由でモデルが答えを控えたとき、API側で別のモデルに引き継ぐ指定。Haiku はこの仕組みに対応していないので付けない。 */
export function fallbackParams(model: string): { betas: ['server-side-fallback-2026-07-01']; fallbacks: 'default' } | Record<string, never> {
  return /^claude-haiku/.test(model) ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' };
}

export function createClaudeEnricher(client: Anthropic = new Anthropic(), model = ENRICH_MODEL, onUsage?: (u: Usage) => void): Enricher {
  return {
    async enrich(item, pageText) {
      const res = await client.beta.messages.parse({
        model,
        max_tokens: 4000,
        ...fallbackParams(model),
        system: SYSTEM,
        output_config: { effort: 'low', format: betaZodOutputFormat(Enriched) },
        messages: [{
          role: 'user',
          content: [
            `発表元：${item.ministry}`,
            `日付：${item.date}`,
            `題：${item.originalTitle ?? item.title}`,
            item.stage ? `集めた日の段階（規則による判定）：${item.stage.label}` : '',
            item.deadline ? `締切（集めたデータの値）：${jaDate(item.deadline)}${clockText(item.deadlineTime)}` : '',
            `本文（先頭の抜粋）：\n${pageText || '（本文は取得できませんでした。題だけで判断してください）'}`
          ].filter(Boolean).join('\n')
        }]
      });
      onUsage?.({ input: res.usage.input_tokens + (res.usage.cache_read_input_tokens ?? 0) + (res.usage.cache_creation_input_tokens ?? 0), output: res.usage.output_tokens });
      if (res.stop_reason === 'refusal') return null;
      return res.parsed_output ?? null;
    }
  };
}

/** ページの本文らしい部分を、文字だけにして返す。 */
export function mainText(html: string, max = 6000): string {
  const root = parse(html);
  for (const el of root.querySelectorAll('script, style, nav, header, footer, noscript, form, aside')) el.remove();
  const main = root.querySelector('main') ?? root.querySelector('article') ?? root.querySelector('#main') ?? root.querySelector('#contents') ?? root.querySelector('body') ?? root;
  return truncate(squash(main.structuredText), max);
}

export function applyEnrichment(item: UpdateItem, r: EnrichedFields): UpdateItem {
  // 国会の議案（法律・税）は、AIがほかの種類（制度・ニュースなど）と答えても、法律か税のまま。ほかの種類の並びには「成立」「公布」が無く、
  // 段階が消えるので、経過を読み直すたびに段階が変わったことになり、集め直した項目に入れかえて、またAIへ送ることになる
  const type = item.sourceId === 'shugiin' && (item.type === 'law' || item.type === 'tax') && r.type !== 'law' && r.type !== 'tax' ? item.type : r.type;
  const typeChanged = type !== item.type;
  // 種類が変わったときは、段階の並びが合わなくなるので、合うものだけ残す
  const kept = !typeChanged ? item.stage : type !== 'news' && item.stage && STAGES[type as StagedType].includes(item.stage.label)
    ? { steps: STAGES[type as StagedType], index: STAGES[type as StagedType].indexOf(item.stage.label), label: item.stage.label }
    : undefined;
  // 国会の議案の法律・税は、提出した者の種類と、新しい種類の並びの上の、同じ名前の段階に置く（議員が提出した法案は、閣議決定のない並び：
  // sources/shugiin.ts の billStageAgain。段階の呼び名は審議状況のことばのまま）
  const stage = item.sourceId === 'shugiin' && item.stage && (type === 'law' || type === 'tax') ? billStageAgain({ id: item.id, type, stage: item.stage }) : kept;
  const importance = Math.max(0, Math.min(100, Math.round(r.importance)));
  const next: UpdateItem = {
    ...item,
    title: truncate(r.title.trim(), 60) || item.title,
    originalTitle: item.originalTitle ?? item.title,
    summary: r.summary.trim(),
    qa: { what: r.what.trim(), who: r.who.trim(), when: r.when.trim() },
    type,
    theme: r.theme,
    importance: r.noise ? Math.min(importance, importanceOf(type, stage, '', undefined, true)) : importance,
    enriched: 'ai'
  };
  if (stage) next.stage = stage; else delete next.stage;
  if (r.noise) next.noise = true; else delete next.noise;
  return next;
}

/**
 * 本文を取りに行ってよいページか。
 * リンクはフィードに書かれていたもの（外から来た値）なので、国の機関のサイト（go.jp）の、PDFでないページだけに限る。
 * フィードが書きかえられても、手元のネットワークの中や関係のないサイトへは取りに行かない。
 */
export function isReadablePage(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.username && !u.port && /(^|\.)go\.jp$/.test(u.hostname) && !/\.pdf$/i.test(u.pathname);
  } catch {
    return false;
  }
}

/**
 * いま受け付けているかどうかを、その日の事実として書く言い方。保存した文に入ると、締切を過ぎたあとも残って正しくなくなる。
 * 「受け付けていました」のような過去の言い方は対象にしない。
 */
const OPEN_STATE = new RegExp([
  '受付中', '受け?付け中', '募集中', '公募中',
  '(?:受け?付け|募集し|公募し|募っ)て(?:います|おります)',
  '(?:受付|募集|公募)を(?:し|行っ)て(?:います|おります)',
  '(?:受付|受け?付け|募集|公募)が(?:行われ|始まっ)て(?:います|おります)'
].join('|'));
/** いま申し込めると書く言い方（締切のある項目でだけ見る。制度の説明としての「申請できます」は、ほかの項目では認める） */
const CAN_APPLY = /(?:申請|応募|申込み?|申し込み)(?:が|は)?(?:できます|行えます|可能です)|申し込めます/;
/** 年の付いていない月日（「12月15日」「12月末」「12月まで」）。「2026年」「令和8年」「令和元年」「同年」「翌年」のすぐあとの月日は、年つきとみる */
const NO_YEAR = /(?<!\d)(?<!(?:\d|元|同|翌)\s*年\s*)\d{1,2}\s*月\s*(?:\d{1,2}\s*日|中|末|上旬|中旬|下旬|まで)/;
/** 読む日によって指す日が変わる言い方 */
const RELATIVE = /本日|今日|明日|あす|今週|来週|今月|来月|今年|来年/;

/**
 * AIの説明と「何が／だれに／いつ」が、です・ますで書かれていなければ、です・ますで終わっていない文を返す（なければ null）。
 * 画面では、規則で作った説明や人が書いた説明（どれも、です・ます）と並ぶので、ほかの形の文は使わない（enrichItems が規則の文のまま残す）
 */
export function plainWording(r: EnrichedFields): string | null {
  for (const t of [r.summary, r.what, r.who, r.when]) {
    const plain = plainSentence(t.trim());
    if (plain) return plain;
  }
  return null;
}

/**
 * AIの文（題・説明・何が／だれに／いつ）に、保存した文に書いてはいけない言い方があれば、その言い方を返す（なければ null）。
 * ・いま受け付けているかどうか（受付中・募集中など）は、どの項目でも書かない
 * ・締切のある項目（締切の欄がある、Jグランツ・意見募集、公募）では、いま申し込めるという言い方と、年の分からない日付も書かない
 */
export function staleWording(item: UpdateItem, r: EnrichedFields): string | null {
  const text = toHalfWidth([r.title, r.summary, r.what, r.who, r.when].join('\n'));
  const open = OPEN_STATE.exec(text);
  if (open) return open[0];
  const dated = !!item.deadline || item.sourceId === 'jgrants' || item.sourceId === 'pubcomment' || item.type === 'grant' || r.type === 'grant';
  if (!dated) return null;
  return (CAN_APPLY.exec(text) ?? NO_YEAR.exec(text) ?? RELATIVE.exec(text))?.[0] ?? null;
}

export interface EnrichOptions {
  limit: number;
  minImportance: number;
  /** AIの文を使わなかった項目に付ける、試した印（enrichChecked）の日時。前に付けた印が、まだ効いているかも、この日時で見る */
  now: Date;
  log: (msg: string) => void;
}

/** AIの文を使わなかった項目を、もう一度AIへ送るまでの日数 */
export const ENRICH_RETRY_DAYS = 3;

/** 試した印（enrichChecked）が、まだ効いているか：付けてから ENRICH_RETRY_DAYS 日たっていない。読めない日時の印は、効いていないものとする */
function checkedLately(item: UpdateItem, now: Date): boolean {
  if (!item.enrichChecked) return false;
  const at = Date.parse(item.enrichChecked);
  return Number.isFinite(at) && now.getTime() - at < ENRICH_RETRY_DAYS * 86_400_000;
}

/**
 * 重要度の高い順に、まだ規則のままの項目をAIで整える。失敗した項目はそのまま残す。
 * AIの文に、日がたつと正しくなくなる言い方（staleWording）があるか、説明などが、です・ますで書かれていなければ（plainWording）、
 * その項目はAIの文を使わず、規則で作った題と説明のまま残す。このとき、試した印（enrichChecked）を付けて、ENRICH_RETRY_DAYS 日は対象にしない
 * （同じ項目を、収集のたびにAIへ送り直さない。使われない答えの項目が、上限 limit の枠をふさぎ続けない）。
 * AIの答えは毎回ちがうので、ENRICH_RETRY_DAYS 日たったら、もう一度対象にもどす（また使えなければ、印の日時を付け直して、次も同じだけ待つ。
 * モデルや指示の文を変えたあと、発表のページの本文が変わったあとも、これでやり直される）。題か段階が変われば（国会の議案は、日付が変わったときも：
 * 経過のページに、成立させた議決の日があとから載ったとき）、集め直した項目に印は無いので、待たずに試す（store.ts の mergeUpdates）。通信やAIの失敗と、AIが答えを返さなかったときは、印を付けない（次の回にやり直す）。
 * AIの文を使った項目からは、印を外す。
 * 人が書いた動き（sourceId が curated）は、対象にしない。法案を指す動きの写しは、人が書いた段階が法案の実際の経過より前のままのとき、
 * 法案の規則で作った題と説明を出し、書き手の印も rules になる（store.ts の liveHand）が、それもAIへ送らない
 * （AIが整えると、写しが、人が書いた動きと法案の項目から作り直した姿（store.ts の syncCurated）と合わなくなり、集めた一覧が reclassify --check を通らない。
 * 収集のたびに、同じ写しをAIへ送り直すことにもなる）。
 * http には、資料を集める段と共有するページの入れ物（derive/pages.ts の PageCache）も渡せる。同じページは1回の実行で1度だけ取る。
 * changed は、この回に変えた項目の id（AIの文にした項目と、試した印を付けた項目。保管用ファイルにも、この姿で書く）
 */
export async function enrichItems(items: UpdateItem[], enricher: Enricher, http: Pick<PoliteClient, 'get'>, opts: EnrichOptions): Promise<{ items: UpdateItem[]; done: number; changed: string[] }> {
  const targets = items
    .filter(i => i.sourceId !== 'curated' && i.enriched === 'rules' && !checkedLately(i, opts.now) && !i.noise && i.importance >= opts.minImportance)
    .sort((a, b) => b.date.localeCompare(a.date) || b.importance - a.importance)
    .slice(0, opts.limit);
  const out = new Map(items.map(i => [i.id, i] as const));
  /** AIの文を使わなかった項目に、試した印を付ける */
  const keepRules = (item: UpdateItem): void => { out.set(item.id, { ...item, enrichChecked: opts.now.toISOString() }); };
  let done = 0;
  for (const item of targets) {
    try {
      const url = item.links[0]?.url ?? '';
      let text = '';
      if (isReadablePage(url)) {
        try { text = mainText((await http.get(url, { accept: 'text/html', conditional: false })).text); } catch { text = ''; }
      }
      const r = await enricher.enrich(item, text);
      if (!r) continue;
      const stale = staleWording(item, r);
      if (stale) {
        opts.log(`AIの文に「${stale}」という、日がたつと正しくなくなる書き方があったので、規則で作った題と説明のまま残します: ${item.id}`);
        keepRules(item);
        continue;
      }
      const plain = plainWording(r);
      if (plain) {
        opts.log(`AIの文「${plain}」が、です・ますで書かれていなかったので、規則で作った題と説明のまま残します: ${item.id}`);
        keepRules(item);
        continue;
      }
      // AIの文を使えた：前に付けた試した印は、もう要らない
      const { enrichChecked: _tried, ...made } = applyEnrichment(item, r);
      out.set(item.id, made);
      done++;
    } catch (e) {
      opts.log(`AIによる整形に失敗（そのまま残します）: ${item.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const next = items.map(i => out.get(i.id) ?? i);
  return { items: next, done, changed: next.filter((i, k) => i !== items[k]).map(i => i.id) };
}


/**
 * 整形した文に出てくる数字のうち、もとの題や本文に見当たらないもの。
 * 「本文にない数字を足していないか」を機械的に確かめるための目安で、1桁の数字は対象にしない。
 */
export function ungroundedNumbers(fields: EnrichedFields, source: string): string[] {
  const norm = (t: string) => t.replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/(\d)[,，](?=\d)/g, '$1');
  const have = new Set(norm(source).match(/\d+(?:\.\d+)?/g) ?? []);
  const out = new Set<string>();
  for (const n of norm([fields.title, fields.summary, fields.what, fields.who, fields.when].join(' ')).match(/\d+(?:\.\d+)?/g) ?? []) {
    if (n.length >= 2 && !have.has(n)) out.add(n);
  }
  return [...out];
}

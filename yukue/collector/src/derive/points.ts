import Anthropic from '@anthropic-ai/sdk';
import type { BetaContentBlockParam, BetaMessage, MessageCreateParamsNonStreaming, BetaRequestDocumentBlock, BetaTextBlock } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import type { DocPoint, UpdateItem } from '../../../shared/types.ts';
import { ENRICH_MODEL, PDF_MAX_BYTES, POINTS_MIN_IMPORTANCE } from '../config.ts';
import { fallbackParams, type Usage } from '../enrich.ts';
import { HttpError } from '../http.ts';
import { isGovUrl, type PageGetter } from './pages.ts';

/**
 * 資料からのポイント（AI、ANTHROPIC_API_KEY があるときだけ）。
 * 発表に付いた最初のPDFを読み、ふつうの人が知っておくべき点を5つまで挙げてもらう。
 * どのページの、どの文にもとづくかは、モデルの申告ではなく、API の引用（citations）から取る。
 * - 文字が読めるPDF：ページごとの文字を、文ごとの区切りにして「文書」として渡す（先頭の40ページまで）。
 *   引用の単位は区切り1つなので、引用はそのまま元の文になる。区切りがどのページのものかで、ページが決まる
 * - 文字が読めないPDF（字の形に文字の情報が付いていないもの）：100ページまでなら、PDF そのものを渡す
 * - それ以外：試した印（pointsChecked）だけ付ける
 * 引用の文が、そのページの文字にそのまま見つからないポイントは捨てる（文字が読めるPDFのとき）。
 */

/** 文字が読めるPDFとして渡すページ数と、文字数の上限 */
const TEXT_PAGES = 40;
const TEXT_CHARS = 150_000;
/** PDF そのものを渡すときのページ数の上限 */
const PDF_PAGES = 100;
const MAX_POINTS = 5;

/** API のうち、ここで使う部分（テストでは、にせものに差し替える） */
export interface MessagesClient {
  beta: { messages: { create(params: MessageCreateParamsNonStreaming): PromiseLike<Pick<BetaMessage, 'content' | 'stop_reason' | 'usage'>> } };
}

/** PDF の文字（ページごと） */
export interface PdfText {
  totalPages: number;
  pages: string[];
}

/** unpdf でページごとの文字を取り出す */
export async function extractPdfText(bytes: Uint8Array): Promise<PdfText> {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const { totalPages, text } = await extractText(pdf, { mergePages: false });
  return { totalPages, pages: text };
}

/** かな・漢字・ローマ字（数字や記号は数えない） */
const LETTER = /[぀-ヿ㐀-鿿豈-﫿A-Za-zＡ-Ｚａ-ｚ]/g;

/**
 * 文字として読めるか。字の形に文字の情報が付いていないPDFでは、文字が空になったり、記号や数字だけになったりする。
 * 先頭の40ページで、1ページあたりの文字（かな・漢字・ローマ字）が20字以上、空白以外の文字のうち3割以上が文字なら、読めるとみなす。
 */
export function isReadableText(pages: string[]): boolean {
  const head = pages.slice(0, TEXT_PAGES);
  if (!head.length) return false;
  const all = head.join('');
  const letters = all.match(LETTER)?.length ?? 0;
  const visible = all.replace(/\s/g, '').length;
  return letters / head.length >= 20 && letters / Math.max(1, visible) >= 0.3;
}

export interface TextBlock {
  text: string;
  /** 1始まり */
  page: number;
}

/**
 * ページごとの文字を、文ごとの区切りにする。区切りをつなぐと、そのページの文字に戻る（何も落とさない）。
 * 長すぎる文は、400字ごとに切る。空白だけの区切りは前の区切りにつなぐ（API は空の区切りを受け付けない）。
 */
export function pageBlocks(pages: string[], maxPages = TEXT_PAGES, maxChars = TEXT_CHARS): TextBlock[] {
  const out: TextBlock[] = [];
  let total = 0;
  for (let i = 0; i < Math.min(pages.length, maxPages); i++) {
    const text = pages[i] ?? '';
    if (!text.trim()) continue;
    if (total + text.length > maxChars) break;
    total += text.length;
    const parts: string[] = [];
    for (const seg of text.match(/[^。．！？!?\n]*(?:[。．！？!?\n]+|$)/g) ?? []) {
      if (!seg) continue;
      for (let k = 0; k < seg.length; k += 400) parts.push(seg.slice(k, k + 400));
    }
    const merged: string[] = [];
    let lead = '';
    for (const p of parts) {
      if (!p.trim()) {
        if (merged.length) merged[merged.length - 1] += p; else lead += p;
        continue;
      }
      merged.push(lead + p);
      lead = '';
    }
    for (const m of merged) out.push({ text: m, page: i + 1 });
  }
  return out;
}

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

const SYSTEM = [
  'あなたは、国の発表資料を、ふつうの人に分かる言葉で整理する編集者です。',
  '渡された資料だけを根拠に、ふつうの人が知っておくべきポイントを、多くて5つ挙げてください。',
  '各ポイントは1〜2文の日本語（です・ます）で書き、ポイントごとに段落を分けます。どのポイントにも、根拠にした資料の文を必ず引用で示してください。',
  '資料にない数字・日付・評価を足してはいけません。政策への賛否や、良い・悪いの判断も書きません。',
  '前置きやまとめの文は書かないでください。'
].join('\n');

/** 段落の頭の番号や記号を取る */
function cleanPoint(text: string): string {
  return text.replace(/^[\s\-・*●○■□◆◇]+/, '').replace(/^[0-9０-９]+[.．、)）]\s*/, '').replace(/\s+/g, ' ').trim();
}

export type PointsOutcome =
  | { kind: 'done'; points: DocPoint[]; dropped: number }
  /** もう一度試しても同じ結果になる（読めない資料、断られた、など）。試した印を付ける */
  | { kind: 'skip'; reason: string }
  /** 一時的な失敗。項目はそのまま残し、次の実行でやり直す */
  | { kind: 'retry'; reason: string };

export interface PointsDeps {
  client: MessagesClient;
  pages: PageGetter;
  model?: string;
  extract?: (bytes: Uint8Array) => Promise<PdfText>;
  onUsage?: (u: Usage) => void;
}

/** 応答の、引用の付いた文を、ポイントにする */
export function pointsFromResponse(content: BetaMessage['content'], doc: number, check: { blocks: TextBlock[]; pages: string[] } | null, truncated: boolean): { points: DocPoint[]; dropped: number } {
  const texts = content.filter((b): b is BetaTextBlock => b.type === 'text');
  // 長さの上限で止まったときは、最後の文が途中で切れているかもしれないので使わない
  const usable = truncated ? texts.slice(0, -1) : texts;
  const points: DocPoint[] = [];
  const quotes = new Set<string>();
  let dropped = 0;
  for (const block of usable) {
    if (!block.citations?.length) continue;
    const text = cleanPoint(block.text);
    if (text.length < 6) continue;
    let made: DocPoint | null = null;
    for (const c of block.citations) {
      const quote = c.cited_text.trim();
      if (!quote) continue;
      if (check && c.type === 'content_block_location') {
        const first = check.blocks[c.start_block_index];
        const last = check.blocks[c.end_block_index - 1];
        if (!first || !last || first.page !== last.page) continue;
        // 引用の文が、そのページの文字にそのまま見つかるか
        if (!norm(check.pages[first.page - 1] ?? '').includes(norm(quote))) continue;
        made = { text, doc, page: first.page, quote };
      } else if (!check && c.type === 'page_location') {
        made = { text, doc, page: c.start_page_number, quote };
      }
      if (made) break;
    }
    if (!made) { dropped++; continue; }
    if (quotes.has(made.quote)) continue;
    quotes.add(made.quote);
    points.push(made);
    if (points.length >= MAX_POINTS) break;
  }
  return { points, dropped };
}

/** 1件の項目について、最初のPDFからポイントを作る */
export async function pointsForItem(item: UpdateItem, deps: PointsDeps): Promise<PointsOutcome> {
  const docIndex = (item.docs ?? []).findIndex(d => d.kind === 'pdf');
  if (docIndex < 0) return { kind: 'skip', reason: 'PDFの資料がありません' };
  const doc = item.docs![docIndex];
  if (!isGovUrl(doc.url)) return { kind: 'skip', reason: '国の機関のサイトにない資料は読みません' };

  let bytes: Uint8Array;
  try {
    const page = await deps.pages.get(doc.url, { binary: true, maxBytes: PDF_MAX_BYTES, accept: 'application/pdf' });
    bytes = page.bytes ?? new Uint8Array();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // 大きすぎる・見つからないなど、やり直しても同じになるもの
    if ((e instanceof HttpError && e.status < 500 && e.status !== 429) || /大きすぎる/.test(msg)) return { kind: 'skip', reason: msg };
    return { kind: 'retry', reason: msg };
  }
  let text: PdfText;
  try {
    text = await (deps.extract ?? extractPdfText)(bytes);
  } catch (e) {
    return { kind: 'skip', reason: `PDFとして読めません: ${e instanceof Error ? e.message : String(e)}` };
  }

  const title = doc.title;
  const context = `「${item.originalTitle ?? item.title}」（${item.ministry}、${item.date}）に付いていた資料です。`;
  let document: BetaRequestDocumentBlock;
  let check: { blocks: TextBlock[]; pages: string[] } | null = null;
  if (isReadableText(text.pages)) {
    const blocks = pageBlocks(text.pages);
    if (!blocks.length) return { kind: 'skip', reason: '資料に文字がありません' };
    check = { blocks, pages: text.pages };
    document = { type: 'document', source: { type: 'content', content: blocks.map(b => ({ type: 'text' as const, text: b.text })) }, title, context, citations: { enabled: true } };
  } else if (text.totalPages <= PDF_PAGES) {
    document = { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: Buffer.from(bytes).toString('base64') }, title, context, citations: { enabled: true } };
  } else {
    return { kind: 'skip', reason: `文字が読めず、${PDF_PAGES}ページを超えるPDFです（${text.totalPages}ページ）` };
  }

  const model = deps.model ?? ENRICH_MODEL;
  const content: BetaContentBlockParam[] = [document, { type: 'text', text: 'この資料から、ふつうの人が知っておくべきポイントを、多くて5つ挙げてください。' }];
  let res: Pick<BetaMessage, 'content' | 'stop_reason' | 'usage'>;
  try {
    res = await deps.client.beta.messages.create({
      model,
      max_tokens: 16000,
      ...fallbackParams(model),
      system: SYSTEM,
      output_config: { effort: 'medium' },
      messages: [{ role: 'user', content }]
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // 要求そのものが受け付けられない（大きすぎる文書など）ときは、やり直しても同じ
    if (e instanceof Anthropic.BadRequestError) return { kind: 'skip', reason: msg };
    return { kind: 'retry', reason: msg };
  }
  deps.onUsage?.({ input: res.usage.input_tokens + (res.usage.cache_read_input_tokens ?? 0) + (res.usage.cache_creation_input_tokens ?? 0), output: res.usage.output_tokens });
  if (res.stop_reason === 'refusal') return { kind: 'skip', reason: 'モデルが答えを控えました' };
  const r = pointsFromResponse(res.content, docIndex, check, res.stop_reason === 'max_tokens');
  return { kind: 'done', ...r };
}

export interface PointsOptions {
  limit: number;
  now: Date;
  log: (msg: string) => void;
  minImportance?: number;
}

export interface PointsResult {
  items: UpdateItem[];
  changed: UpdateItem[];
  /** 試した項目の数 */
  tried: number;
  /** ポイントができた項目の数 */
  made: number;
}

/**
 * ポイントを作る項目：資料があり、重要度が高く、まだ試していないもの。重要度の高い順。
 * 人が書いた動き（sourceId が curated）は、対象にしない（一覧の写しは curated.json から作り直すので、写しにだけポイントを付けると、
 * 集めた一覧が reclassify --check を通らない。AIによる整形と同じ：enrich.ts の enrichItems）
 */
export function pointsTargets(items: UpdateItem[], limit: number, minImportance = POINTS_MIN_IMPORTANCE): UpdateItem[] {
  return items
    .filter(i => i.sourceId !== 'curated' && i.docs?.length && i.importance >= minImportance && !i.pointsChecked)
    .sort((a, b) => b.importance - a.importance || b.date.localeCompare(a.date) || a.id.localeCompare(b.id))
    .slice(0, limit);
}

/** 重要な項目の資料からポイントを作る。一時的な失敗は、その項目をそのまま残して、次の実行でやり直す */
export async function writePoints(items: UpdateItem[], deps: PointsDeps, opts: PointsOptions): Promise<PointsResult> {
  const out = new Map<string, UpdateItem>();
  let tried = 0;
  let made = 0;
  for (const item of pointsTargets(items, opts.limit, opts.minImportance)) {
    tried++;
    let r: PointsOutcome;
    try {
      r = await pointsForItem(item, deps);
    } catch (e) {
      r = { kind: 'retry', reason: e instanceof Error ? e.message : String(e) };
    }
    if (r.kind === 'retry') { opts.log(`資料のポイントを作れませんでした（次の実行でやり直します）: ${item.id}: ${r.reason}`); continue; }
    const next: UpdateItem = { ...item, pointsChecked: opts.now.toISOString() };
    delete next.points;
    if (r.kind === 'skip') opts.log(`資料のポイントは作りません: ${item.id}: ${r.reason}`);
    else {
      if (r.points.length) { next.points = r.points; made++; }
      if (r.dropped) opts.log(`${item.id}: 引用を確かめられなかったポイントを${r.dropped}件捨てました`);
    }
    out.set(item.id, next);
  }
  const changed = [...out.values()];
  return { items: items.map(i => out.get(i.id) ?? i), changed, tried, made };
}

/** API を使う本物のクライアント */
export function createPointsClient(): MessagesClient {
  return new Anthropic();
}

import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import type { Matter, MatterEvent, OpenPoint } from '../../../shared/types.ts';
import { ENRICH_MODEL, OPEN_POINTS_LIMIT, PDF_MAX_BYTES } from '../config.ts';
import { fallbackParams, mainText, type Usage } from '../enrich.ts';
import { truncate } from '../text.ts';
import { isGovUrl, type PageGetter } from './pages.ts';
import { extractPdfText, type PdfText } from './points.ts';

/**
 * 案件の「まだ決まっていないこと」（AI、ANTHROPIC_API_KEY があるときだけ）。
 * 人が定義した案件か、いま動いている重要な法案に新しい出来事が加わったとき、その出来事のページの本文を渡して、
 * 発表が決めずに残している点を挙げてもらう。発表の言葉を引くときは、本文にそのまま見つかるものだけを残す。
 */

const Point = z.object({
  q: z.string().describe('何が決まっていないか（「規模（総額）」「施行の日」など）。1文以内'),
  s: z.string().describe('段階の線の上に出す短い名前。6字以内（「規模」「日程」）'),
  at: z.number().describe('steps の何番目の段階で決まる見込みか（0始まり）'),
  basis: z.enum(['said', 'silent']).describe('said：本文が「未定」「今後決める」などと書いている ／ silent：本文に書かれていない'),
  quote: z.string().describe('said のときは、そう書かれている本文の文を、一字一句そのまま抜き出す。silent のときは空の文字列'),
  due: z.string().describe('分かる時期の目安。本文に書かれているときだけ。なければ空の文字列')
});
const OpenPoints = z.object({ points: z.array(Point) });
export type RawOpenPoint = z.infer<typeof Point>;

const SYSTEM = [
  'あなたは、国の発表を読み、まだ決まっていないことを整理する編集者です。',
  '与えられた本文だけを根拠にしてください。本文が「今後決める」「未定」「検討する」などと書いている点（said）と、',
  'この種の発表ならふつう書かれるはずなのに本文に書かれていない点（silent）を、大事なものから多くて5つ挙げます。',
  'said の点には、そう書かれている本文の文を、一字一句そのまま quote に入れてください。言い換えたり、つないだりしてはいけません。',
  '推測で日付や金額を書いてはいけません。政策への賛否や評価も書きません。'
].join('\n');

export interface OpenPointWriter {
  openPoints(matter: Matter, event: MatterEvent, pageText: string): Promise<RawOpenPoint[] | null>;
}

/** API の構造化出力で答えを受け取る。断られたときは null */
export function createClaudeOpenPointWriter(client: Anthropic = new Anthropic(), model = ENRICH_MODEL, onUsage?: (u: Usage) => void): OpenPointWriter {
  return {
    async openPoints(matter, event, pageText) {
      const res = await client.beta.messages.parse({
        model,
        max_tokens: 8000,
        ...fallbackParams(model),
        system: SYSTEM,
        output_config: { effort: 'low', format: betaZodOutputFormat(OpenPoints) },
        messages: [{
          role: 'user',
          content: [
            `案件：${matter.title}`,
            `段階の並び（steps）：${matter.steps.map((s, i) => `${i}=${s}`).join('、')}`,
            `いまの段階：${matter.cur}（${matter.steps[matter.cur] ?? ''}）`,
            `新しい出来事：${event.date} ${event.text}`,
            `出来事のページの本文：\n${pageText}`
          ].join('\n')
        }]
      });
      onUsage?.({ input: res.usage.input_tokens + (res.usage.cache_read_input_tokens ?? 0) + (res.usage.cache_creation_input_tokens ?? 0), output: res.usage.output_tokens });
      if (res.stop_reason === 'refusal') return null;
      return res.parsed_output?.points ?? null;
    }
  };
}

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * AIの答えを確かめて、残すものだけにする。
 * - quote があれば、本文にそのまま見つかること（見つからなければ捨てる）
 * - said には quote が要る
 * - s は6字まで、at は段階の範囲に収める、同じ q は1つに、多くて5つ
 */
export function acceptOpenPoints(raw: RawOpenPoint[], pageText: string, steps: number): OpenPoint[] {
  const page = norm(pageText);
  const out: OpenPoint[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    const q = r.q.trim();
    const s = [...r.s.trim()].slice(0, 6).join('');
    const quote = r.quote.trim();
    if (!q || !s || seen.has(q)) continue;
    if (quote && !page.includes(norm(quote))) continue;
    if (r.basis === 'said' && !quote) continue;
    const at = Math.max(0, Math.min(steps - 1, Math.round(Number.isFinite(r.at) ? r.at : 0)));
    seen.add(q);
    out.push({ q, s, at, basis: r.basis, ...(quote ? { quote } : {}), ...(r.due.trim() ? { due: r.due.trim() } : {}), by: 'ai' });
    if (out.length >= 5) break;
  }
  return out;
}

/** 出来事のページの本文。HTML は本文の部分を、PDF は先頭30ページの文字を */
export async function eventPageText(url: string, pages: PageGetter, extract: (bytes: Uint8Array) => Promise<PdfText> = extractPdfText): Promise<string> {
  if (/\.pdf$/i.test(new URL(url).pathname)) {
    const page = await pages.get(url, { binary: true, maxBytes: PDF_MAX_BYTES, accept: 'application/pdf' });
    const text = await extract(page.bytes ?? new Uint8Array());
    return truncate(text.pages.slice(0, 30).join('\n'), 30_000);
  }
  return mainText((await pages.get(url, { accept: 'text/html' })).text, 30_000);
}

/** 出来事のページ：出来事に付いたリンク。議案は経過の表より法案の本文のほうが中身があるので、本文を使う */
function sourceUrl(m: Matter, e: MatterEvent): string | undefined {
  if (e.links?.[0]) return e.links[0].url;
  if (m.origin === 'bill') return (m.links.find(l => l.name === '法案の本文') ?? m.links[0])?.url;
  return undefined;
}

export interface OpenOptions {
  limit?: number;
  log: (msg: string) => void;
  extract?: (bytes: Uint8Array) => Promise<PdfText>;
}

/**
 * 新しい出来事が加わった案件（人が定義したもの、いま動いている重要な法案）について、まだ決まっていないことを尋ねる。
 * AIが書いた点は、新しい答えで置きかえる。人が書いた点（by: 'curated'）には触れない。
 */
export async function addOpenPoints(matters: Matter[], fresh: Map<string, MatterEvent[]>, writer: OpenPointWriter, pages: PageGetter, opts: OpenOptions): Promise<{ matters: Matter[]; asked: number; added: number }> {
  const limit = opts.limit ?? OPEN_POINTS_LIMIT;
  const out = new Map<string, Matter>();
  let asked = 0;
  let added = 0;
  for (const m of matters) {
    if (asked >= limit) break;
    if (m.origin !== 'curated' && !m.top) continue;
    const events = (fresh.get(m.id) ?? []).filter(e => sourceUrl(m, e)).sort((a, b) => b.date.localeCompare(a.date));
    const event = events[0];
    if (!event) continue;
    const url = sourceUrl(m, event)!;
    if (!isGovUrl(url)) continue;
    asked++;
    try {
      const text = await eventPageText(url, pages, opts.extract);
      if (!text.trim()) continue;
      const raw = await writer.openPoints(m, event, text);
      if (!raw) { opts.log(`まだ決まっていないこと: ${m.id}: モデルが答えを控えました`); continue; }
      const ai = acceptOpenPoints(raw, text, m.steps.length);
      const curated = (m.open ?? []).filter(o => o.by === 'curated');
      const taken = new Set(curated.map(o => o.s));
      const kept = ai.filter(o => !taken.has(o.s));
      const open = [...curated, ...kept];
      const next: Matter = { ...m };
      if (open.length) next.open = open; else delete next.open;
      out.set(m.id, next);
      added += kept.length;
    } catch (e) {
      opts.log(`まだ決まっていないことを作れませんでした: ${m.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { matters: matters.map(m => out.get(m.id) ?? m), asked, added };
}

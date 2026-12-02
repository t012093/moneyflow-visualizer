import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { parse, type HTMLElement, type Node } from 'node-html-parser';
import { z } from 'zod';
import { ENRICH_MODEL } from '../config.ts';
import { fallbackParams, type Usage } from '../enrich.ts';
import { findFeedLinks, parseFeed } from '../feeds.ts';
import { extractList } from '../sources/list.ts';
import { jstDate } from '../text.ts';
import { docKind } from './attachments.ts';
import { isGovUrl, type PageGetter } from './pages.ts';

/**
 * 情報源さがし（survey）。府省のサイトのどこに資料が置かれているかを、人が見つける手助けをする。
 * 1. 渡されたページと、そのナビゲーションから行ける同じサイトのページ（既定で8ページまで）を読み、リンクの文字と近くの見出しを並べる
 * 2. AI に、情報源の候補（フィード・一覧のページ・API・ファイル）を挙げてもらう。使えるURLは、1で並べたものだけ
 * 3. 候補を、AI を使わずに確かめる（フィードとして読めるか、日付つきのリンクを何件読めるか）。discover と同じ読み方を使う
 * 結果は data/sources/candidates.json に書く。自動では登録しない。人が確かめて src/sources/registry.ts に1行足す。
 */

export const CATEGORIES = ['予算・決算', '審議会', '統計', '公募', '法令', '白書・報告', 'その他'] as const;
export const KINDS = ['feed', 'list', 'api', 'file'] as const;

const Candidate = z.object({
  url: z.string().describe('入力に出てきたURLを、そのまま'),
  title: z.string().describe('情報源の名前（「財務省 予算の資料」など）'),
  kind: z.enum(KINDS).describe('feed：RSS・Atom ／ list：日付つきの新着や資料が並ぶページ ／ api：機械で読める問い合わせ口 ／ file：CSV・Excel などの一括ファイル'),
  category: z.enum(CATEGORIES),
  why: z.string().describe('なぜ候補になるか。入力のリンクの文字や見出しにもとづいて、1文で')
});
const Candidates = z.object({ candidates: z.array(Candidate) });
export type SourceProposal = z.infer<typeof Candidate>;

export interface PageLink {
  url: string;
  text: string;
  /** リンクの前にある、いちばん近い見出し */
  heading: string;
}

export interface PageLinks {
  url: string;
  title: string;
  links: PageLink[];
  /** <link rel="alternate"> で示されたフィード */
  feeds: string[];
}

const ELEMENT = 1;
const TEXT = 3;
const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

function absolute(href: string | undefined, base: string): string | null {
  if (!href || /^(javascript|mailto|tel):/i.test(href)) return null;
  try {
    const u = new URL(href, base);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    u.hash = '';
    return u.toString();
  } catch {
    return null;
  }
}

/** ページのリンクを、書かれている順に、近くの見出しといっしょに並べる */
export function readLinks(html: string, pageUrl: string, maxLinks = 200): PageLinks {
  const root = parse(html);
  for (const el of root.querySelectorAll('script, style, noscript, template')) el.remove();
  const links: PageLink[] = [];
  const seen = new Set<string>();
  let heading = '';
  const walk = (node: Node): void => {
    if (links.length >= maxLinks || node.nodeType === TEXT) return;
    if (node.nodeType !== ELEMENT) return;
    const el = node as HTMLElement;
    if (/^H[1-4]$/.test(el.tagName)) { heading = squash(el.text).slice(0, 60); }
    if (el.tagName === 'A') {
      const url = absolute(el.getAttribute('href'), pageUrl);
      const text = squash(el.text || el.getAttribute('title') || '').slice(0, 80);
      if (url && text && !seen.has(url)) { seen.add(url); links.push({ url, text, heading }); }
      return;
    }
    for (const c of el.childNodes) walk(c);
  };
  walk(root);
  return { url: pageUrl, title: squash(root.querySelector('title')?.text ?? '').slice(0, 80), links, feeds: findFeedLinks(html, pageUrl) };
}

/** ナビゲーションらしい要素（nav、ヘッダー、フッター、id や class に nav・menu を含むもの） */
function isNav(el: HTMLElement): boolean {
  if (['NAV', 'HEADER', 'FOOTER'].includes(el.tagName) || el.getAttribute('role') === 'navigation') return true;
  return /(^|[-_\s])(g?nav|navi|navigation|menu|globalnav|global-nav|header|footer)([-_\s]|$)/i.test(`${el.getAttribute('id') ?? ''} ${el.getAttribute('class') ?? ''}`);
}

/** ナビゲーションから行ける、同じサイトのページ（資料のファイルと、渡されたページそのものを除く）。書かれている順に limit 件まで */
export function navLinks(html: string, pageUrl: string, limit: number): string[] {
  const root = parse(html);
  const host = new URL(pageUrl).host;
  const self = absolute(pageUrl, pageUrl);
  const out: string[] = [];
  for (const el of root.querySelectorAll('*')) {
    if (!isNav(el)) continue;
    for (const a of el.querySelectorAll('a[href]')) {
      const url = absolute(a.getAttribute('href'), pageUrl);
      if (!url || url === self || out.includes(url) || docKind(url)) continue;
      const u = new URL(url);
      if (u.host !== host || u.protocol !== 'https:') continue;
      out.push(url);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/** AI に渡す文と、その中に出てきたURLの一覧 */
export function surveyInput(pages: PageLinks[]): { text: string; urls: Set<string> } {
  const urls = new Set<string>();
  const parts: string[] = [];
  pages.forEach((p, i) => {
    urls.add(p.url);
    parts.push(`## ページ${i + 1}：${p.title || '（題なし）'} ${p.url}`);
    for (const f of p.feeds) { urls.add(f); parts.push(`- [フィード] ${f}`); }
    for (const l of p.links) { urls.add(l.url); parts.push(`- ${l.heading ? `[${l.heading}] ` : ''}${l.text} ${l.url}`); }
  });
  return { text: parts.join('\n'), urls };
}

/** 入力に出てきたURLの候補だけを残す（AIが作ったURLは使わない）。同じURLは1つに */
export function keepKnown(proposals: SourceProposal[], urls: Set<string>): SourceProposal[] {
  const out = new Map<string, SourceProposal>();
  for (const p of proposals) {
    const url = absolute(p.url.trim(), p.url.trim());
    if (!url || !urls.has(url) || out.has(url)) continue;
    out.set(url, { ...p, url });
  }
  return [...out.values()];
}

export interface SurveyWriter {
  propose(input: string, site: string): Promise<SourceProposal[] | null>;
}

const SYSTEM = [
  'あなたは、日本の府省のサイトから、資料を定期的に集めるための情報源を探す係です。',
  '入力は、サイトのいくつかのページに並ぶリンク（近くの見出し、リンクの文字、URL）です。',
  '新しい資料が日付つきで並ぶページ、RSS・Atom のフィード、機械で読める API、CSV や Excel の一括ファイルのうち、',
  '予算・決算、審議会、統計、公募、法令、白書・報告などを追うのに役立つものを、多くて20件挙げてください。',
  'URL は、入力に出てきたものを一字一句そのまま使ってください。入力にないURLを作ってはいけません。',
  '採用情報、入札、サイトの使い方、問い合わせなどは挙げません。'
].join('\n');

export function createClaudeSurveyWriter(client: Anthropic = new Anthropic(), model = ENRICH_MODEL, onUsage?: (u: Usage) => void): SurveyWriter {
  return {
    async propose(input, site) {
      const res = await client.beta.messages.parse({
        model,
        max_tokens: 16000,
        ...fallbackParams(model),
        system: SYSTEM,
        output_config: { effort: 'medium', format: betaZodOutputFormat(Candidates) },
        messages: [{ role: 'user', content: `サイト：${site}\n\n${input}` }]
      });
      onUsage?.({ input: res.usage.input_tokens + (res.usage.cache_read_input_tokens ?? 0) + (res.usage.cache_creation_input_tokens ?? 0), output: res.usage.output_tokens });
      if (res.stop_reason === 'refusal') return null;
      return res.parsed_output?.candidates ?? null;
    }
  };
}

export interface CandidateCheck {
  ok: boolean;
  /** フィードの項目の数、または一覧から読めた日付つきのリンクの数 */
  entries?: number;
  newest?: string;
  oldest?: string;
  /** ファイルの大きさ（バイト） */
  bytes?: number;
  /** API の応答が JSON として読めたか */
  json?: boolean;
  error?: string;
}

export interface SourceCandidate extends SourceProposal {
  /** どのページから探したか */
  from: string;
  status: 'candidate';
  checkedAt: string;
  check: CandidateCheck;
}

export interface CandidatesFile {
  generatedAt: string;
  items: SourceCandidate[];
}

const FEEDISH = /^\s*(<\?xml|<rss|<rdf:RDF|<feed)/i;

/**
 * 候補を、AI を使わずに確かめる。フィードは読めるか、一覧のページは日付つきのリンクを何件読めるか。
 * 候補のURLはページのリンクから来た値なので、取りに行くのは国の機関のサイト（go.jp）の https のURLだけ。ほかは確かめずに返す
 */
export async function verifyCandidate(c: SourceProposal, http: PageGetter, now: Date): Promise<CandidateCheck> {
  if (!isGovUrl(c.url)) return { ok: false, error: '国の機関のサイト（go.jp）の https のURLではないため、確かめていません' };
  try {
    if (c.kind === 'file') {
      const page = await http.get(c.url, { binary: true, conditional: false });
      return { ok: (page.bytes?.length ?? 0) > 0, bytes: page.bytes?.length ?? 0 };
    }
    const page = await http.get(c.url, { conditional: false });
    if (c.kind === 'feed' || FEEDISH.test(page.text)) {
      const feed = parseFeed(page.text, page.url);
      const dates = feed.entries.map(e => e.date).filter((d): d is Date => !!d).map(jstDate).sort();
      return { ok: feed.entries.length > 0, entries: feed.entries.length, ...(dates.length ? { oldest: dates[0], newest: dates[dates.length - 1] } : {}) };
    }
    if (c.kind === 'api') {
      try { JSON.parse(page.text); return { ok: true, json: true }; } catch { return { ok: false, json: false, error: 'JSON として読めませんでした' }; }
    }
    const list = extractList(page.text, page.url, now);
    const dates = list.map(e => e.date).sort();
    return { ok: list.length > 0, entries: list.length, ...(dates.length ? { oldest: dates[0], newest: dates[dates.length - 1] } : {}) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export interface SurveyDeps {
  http: PageGetter;
  writer: SurveyWriter;
  now: Date;
  log: (msg: string) => void;
  /** ナビゲーションから読むページの数（既定8） */
  limit?: number;
}

export interface SurveyResult {
  pages: number;
  proposed: number;
  /** 入力にないURLだったので捨てた候補の数 */
  unknown: number;
  candidates: SourceCandidate[];
}

/** ページとナビゲーション先を読み、候補を挙げてもらい、確かめる */
export async function runSurvey(startUrl: string, deps: SurveyDeps): Promise<SurveyResult> {
  const first = await deps.http.get(startUrl, { accept: 'text/html', conditional: false });
  const base = first.url || startUrl;
  const pages: PageLinks[] = [readLinks(first.text, base)];
  for (const url of navLinks(first.text, base, deps.limit ?? 8)) {
    try {
      const p = await deps.http.get(url, { accept: 'text/html', conditional: false });
      pages.push(readLinks(p.text, p.url || url));
    } catch (e) {
      deps.log(`ページを取得できませんでした: ${url}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const input = surveyInput(pages);
  const proposed = (await deps.writer.propose(input.text, base)) ?? [];
  const known = keepKnown(proposed, input.urls).slice(0, 20);
  const checkedAt = deps.now.toISOString();
  const candidates: SourceCandidate[] = [];
  for (const c of known) {
    candidates.push({ ...c, from: base, status: 'candidate', checkedAt, check: await verifyCandidate(c, deps.http, deps.now) });
  }
  return { pages: pages.length, proposed: proposed.length, unknown: proposed.length - keepKnown(proposed, input.urls).length, candidates };
}

/** 前の候補の一覧に重ねる（同じURLは新しい結果で置きかえる） */
export function mergeCandidates(prev: CandidatesFile | null, next: SourceCandidate[], now: Date): CandidatesFile {
  const byUrl = new Map((prev?.items ?? []).map(c => [c.url, c] as const));
  for (const c of next) byUrl.set(c.url, c);
  const items = [...byUrl.values()].sort((a, b) => a.from.localeCompare(b.from) || CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category) || a.url.localeCompare(b.url));
  return { generatedAt: now.toISOString(), items };
}

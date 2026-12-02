import { parse, type HTMLElement } from 'node-html-parser';
import type { DocKind, DocLink, UpdateItem } from '../../../shared/types.ts';
import { ATTACH_MIN_IMPORTANCE, DOCS_PER_ITEM } from '../config.ts';
import { isReadablePage } from '../enrich.ts';
import { isGovUrl, type PageGetter } from './pages.ts';

/**
 * 発表に付いた資料（PDF・Excel など）。
 * 大事な発表の中身は、ページの本文より、添付のPDFや表計算のファイルにあることが多い。
 * 発表ページを1回だけ読み、本文の中にある資料へのリンクを集めて、項目の docs に入れる。
 */

const KIND_BY_EXT: Record<string, DocKind> = {
  pdf: 'pdf', xls: 'sheet', xlsx: 'sheet', xlsm: 'sheet', csv: 'csv', zip: 'zip', doc: 'doc', docx: 'doc', ppt: 'slide', pptx: 'slide'
};

/** URL の拡張子から、資料の種類を決める。資料でなければ null */
export function docKind(url: string): DocKind | null {
  try {
    const ext = /\.([a-z0-9]+)$/i.exec(new URL(url).pathname)?.[1]?.toLowerCase();
    return (ext && KIND_BY_EXT[ext]) || null;
  } catch {
    return null;
  }
}

/** ナビゲーション・ヘッダー・フッター・サイドの欄。ここにあるリンクは、どのページにも出る共通のもの */
const CHROME = [
  'script', 'style', 'noscript', 'template', 'nav', 'header', 'footer', 'aside',
  '[role=navigation]', '[role=banner]', '[role=contentinfo]', '[role=complementary]',
  '#header', '#footer', '#gnav', '#globalNav', '#global-nav', '#side', '#sidebar', '#sideNav', '#localNav', '#local-nav',
  '.breadcrumb', '#breadcrumb', '#topicPath', '#topicpath', '.topicPath', '.topicpath', '.pankuzu', '#pankuzu'
].join(', ');

/** PDF を読むためのソフトの案内など、どのページにも付く決まり文句のリンク */
const BOILERPLATE = /Adobe|Acrobat|Reader|ビューア|ビューワ|閲覧(用の|する)?ソフト|読むためのソフト/i;

/** 題に付いた大きさや形式の注記（「（PDF：123KB）」「(PDF/1.2MB)」「［PDF形式：300KB］」「【エクセル】」） */
const NOTE = /\s*[（(［[【〔][^（）()［\]【】〔〕]*?(?:PDF|ＰＤＦ|KB|ＫＢ|MB|ＭＢ|キロバイト|メガバイト|バイト|Excel|エクセル|Word|ワード|PowerPoint|パワーポイント|CSV|ZIP|xlsx?|docx?|pptx?|形式)[^（）()［\]【】〔〕]*[）)］\]】〕]\s*/gi;
/** かっこのない大きさの注記（「PDF 123KB」「123KB」）。題の終わりにあるものだけ */
const BARE_SIZE = /\s*(?:PDF|ＰＤＦ|Excel|エクセル|Word|ワード|CSV|ZIP)?\s*[:：/／]?\s*\d[\d,.]*\s*(?:KB|MB|ＫＢ|ＭＢ|キロバイト|メガバイト)\s*$/i;
/** アイコンの代わりに書かれた種類の名前（題の頭か終わり） */
const TYPE_WORD = '(?:PDF|ＰＤＦ|Excel|EXCEL|エクセル|Word|ワード|CSV|ZIP|PowerPoint|パワーポイント)(?:ファイル)?';
const TYPE_HEAD = new RegExp(`^${TYPE_WORD}(?:[\\s:：]+|$)`, 'i');
const TYPE_TAIL = new RegExp(`\\s*${TYPE_WORD}$`, 'i');
/** 題として意味のないリンクの文字 */
const EMPTY_TITLE = /^(?:こちら|ここ|ダウンロード|リンク|別ウィンドウ(?:で開きます)?)?$/;

/** URL のファイル名（題が取れないときに使う） */
function fileName(url: string): string {
  const last = new URL(url).pathname.split('/').pop() ?? url;
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

/** リンクの文字から、資料の題を作る。空白・大きさの注記・種類の名前を除き、何も残らなければファイル名にする */
export function cleanDocTitle(raw: string, url: string): string {
  let t = raw.replace(/\s+/g, ' ').trim();
  t = t.replace(NOTE, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(BARE_SIZE, '').trim();
  t = t.replace(TYPE_HEAD, '').replace(TYPE_TAIL, '').trim();
  t = t.replace(/^[・･\s]+/, '').trim();
  return EMPTY_TITLE.test(t) || /^[\p{P}\p{S}\s]*$/u.test(t) ? fileName(url) : t;
}

/** 本文らしい範囲。enrich.ts の mainText と同じ順で探す */
function mainOf(root: HTMLElement): HTMLElement {
  return root.querySelector('main') ?? root.querySelector('article') ?? root.querySelector('#main') ?? root.querySelector('#contents') ?? root.querySelector('body') ?? root;
}

/**
 * 発表ページの本文から、資料へのリンクを取り出す（ページに書かれている順、同じURLは1つに、多いときは先頭から max 件）。
 * pageUrl は、転送されたあとの実際のURL（相対リンクの基準）。
 */
export function extractDocLinks(html: string, pageUrl: string, max = DOCS_PER_ITEM): DocLink[] {
  const root = parse(html);
  for (const el of root.querySelectorAll(CHROME)) el.remove();
  const out = new Map<string, DocLink>();
  for (const a of mainOf(root).querySelectorAll('a[href]')) {
    let url: string;
    try {
      const u = new URL(a.getAttribute('href') ?? '', pageUrl);
      u.hash = '';
      url = u.toString();
    } catch {
      continue;
    }
    if (!url.startsWith('https://') || out.has(url)) continue;
    const kind = docKind(url);
    if (!kind) continue;
    const text = a.text;
    if (BOILERPLATE.test(text) || BOILERPLATE.test(url)) continue;
    out.set(url, { title: cleanDocTitle(text, url), url, kind });
    if (out.size >= max) break;
  }
  return [...out.values()];
}

export interface AttachOptions {
  limit: number;
  /** 対象にする情報源（フィードと新着ページ）のID */
  sources: Set<string>;
  now: Date;
  log: (msg: string) => void;
  minImportance?: number;
}

/** 資料を確かめる項目：定型でない・重要度が高い・フィードか新着ページから集めた・まだ確かめていない。重要度の高い順 */
export function attachTargets(items: UpdateItem[], opts: Pick<AttachOptions, 'limit' | 'sources' | 'minImportance'>): UpdateItem[] {
  const min = opts.minImportance ?? ATTACH_MIN_IMPORTANCE;
  return items
    .filter(i => !i.noise && i.importance >= min && opts.sources.has(i.sourceId) && !i.docsChecked)
    .sort((a, b) => b.importance - a.importance || b.date.localeCompare(a.date) || a.id.localeCompare(b.id))
    .slice(0, opts.limit);
}

export interface AttachResult {
  items: UpdateItem[];
  /** 確かめた項目（資料があったかどうかによらず） */
  changed: UpdateItem[];
  /** 発表ページを読んだ数 */
  pages: number;
  /** 資料が見つかった項目の数 */
  withDocs: number;
  /** 取得に失敗した項目の数（次の実行でやり直す） */
  failed: number;
}

/**
 * 重要な発表のページを読み、付いている資料を docs に入れる。docsChecked は資料がなかったときも入れる（取り直さないため）。
 * ページが取れなかった項目はそのまま残し、次の実行でやり直す。
 */
export async function attachDocs(items: UpdateItem[], pages: PageGetter, opts: AttachOptions): Promise<AttachResult> {
  const checkedAt = opts.now.toISOString();
  const out = new Map<string, UpdateItem>();
  let read = 0;
  let failed = 0;
  for (const item of attachTargets(items, opts)) {
    const url = item.links[0]?.url ?? '';
    const kind = docKind(url);
    let docs: DocLink[] = [];
    if (kind) {
      // 発表のリンクそのものが資料（PDF など）なら、それが資料
      docs = [{ title: item.originalTitle ?? item.title, url, kind }];
    } else if (isReadablePage(url) && isGovUrl(url)) {
      try {
        const page = await pages.get(url, { accept: 'text/html' });
        read++;
        docs = extractDocLinks(page.text, page.url || url);
      } catch (e) {
        failed++;
        opts.log(`発表のページを取得できませんでした（次の実行でやり直します）: ${item.id}: ${e instanceof Error ? e.message : String(e)}`);
        continue;
      }
    }
    // 国の機関のサイトでないページは読まない。確かめた印だけ付ける
    const next: UpdateItem = { ...item, docsChecked: checkedAt };
    if (docs.length) next.docs = docs; else delete next.docs;
    out.set(item.id, next);
  }
  const changed = [...out.values()];
  return { items: items.map(i => out.get(i.id) ?? i), changed, pages: read, withDocs: changed.filter(i => i.docs?.length).length, failed };
}

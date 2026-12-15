import type { UpdateItem } from '../../../shared/types.ts';
import { classify, importanceOf, type Classified } from '../classify.ts';
import { FEED_ENTRY_LIMIT, KEEP_DAYS } from '../config.ts';
import { parseFeed, type FeedEntry } from '../feeds.ts';
import { addDays, jstDate, shortId, truncate } from '../text.ts';
import { isOfficialUrl, officialSites, offSiteNote } from './official.ts';
import type { Source } from './types.ts';

/**
 * 取れない理由が分かっていて、こちらでは直せない失敗の印（情報源の登録に書く）。
 * 情報源は登録に残し、毎回取りに行く。印に合う失敗のあいだは、続けて失敗していても、収集の実行を失敗にしない
 * （cli.ts の health。見立ては store.ts の healthVerdict）。印に合わない失敗（ページの作りが変わった、など）は、いつもどおり知らせる。
 * 取れるようになったら、印を外す（health が、外すように言う）
 */
export interface KnownFailure {
  /** 分かった日（YYYY-MM-DD、日本時間） */
  since: string;
  /** 失敗の理由（runs/latest.json の error）が、この書き出しで始まるときだけ、分かっている失敗として扱う（例：'HTTP 403'） */
  error: string;
  /** この日（YYYY-MM-DD、日本時間）まで。過ぎたら、また知らせる（いまも同じ理由かを確かめ直すため。印を付けたまま忘れない） */
  until: string;
  /** 分かっている理由（health の出力に出す） */
  reason: string;
}

export interface RssDef {
  id: string;
  name: string;
  url: string;
  ministry: string;
  /** 重要度への加点 */
  boost?: number;
  /**
   * 情報源のサイトのほかに、項目のリンク先として認める公式のホスト（その下のホストも含む）。
   * ここにないホストを指す項目は、出典を示せないので取り込まない（sources/official.ts）
   */
  hosts?: string[];
  /**
   * 届く項目が、どれも定例の発表（大臣会見の要旨など）である情報源。題のことばによらず、項目を定例の発表にする
   * （画面の既定の表示から外し、重要度も定例の発表として出す）。収集のまとめも、定例の発表しか届かないことを注意にしない
   */
  routine?: boolean;
  /** 取れない理由が分かっていて、こちらでは直せない失敗の印（KnownFailure）。取れるようになったら外す */
  knownFailure?: KnownFailure;
}

/** 分類に使う、情報源の発表元・加点・性質 */
export type ClassifyDef = Pick<RssDef, 'ministry' | 'boost' | 'routine'>;

/** 情報源の発表元・加点・性質（routine）で、項目を分類する。集めるときも、当て直すとき（store.ts の reclassify）も、これを使う */
export function classifyFor(def: ClassifyDef, title: string, summary = ''): Classified {
  const c = classify({ title, summary, ministry: def.ministry, boost: def.boost });
  if (!def.routine || c.noise) return c;
  return { ...c, noise: true, importance: importanceOf(c.type, c.stage, `${title} ${summary}`, c.amount, true, def.boost) };
}

/**
 * フィードの項目を、画面に出す形にそろえる。
 * リンクが情報源のサイト（と明示した公式のホスト）を指していない項目は、一次情報を示せないので落とす。
 * 落としたときは、log に1行書く（黙って抜け落ちないように）。
 */
export function entriesToItems(entries: FeedEntry[], def: RssDef, now: Date, log?: (msg: string) => void): UpdateItem[] {
  const today = jstDate(now);
  const oldest = addDays(today, -KEEP_DAYS);
  const sites = officialSites(def.url, def.hosts);
  const out: UpdateItem[] = [];
  const offSite: string[] = [];
  for (const e of entries.slice(0, FEED_ENTRY_LIMIT)) {
    if (!e.title) continue;
    const date = e.date ? jstDate(e.date) : today;
    if (date < oldest || date > addDays(today, 1)) continue;
    // 期間の中の項目だけを数える（どのみち取り込まない古い項目で、毎回の記録を埋めない）
    if (!isOfficialUrl(e.link, sites)) { offSite.push(e.link); continue; }
    const summary = e.summary && e.summary !== e.title ? truncate(e.summary.replace(/\n/g, ' '), 200) : '';
    const c = classifyFor(def, e.title, summary);
    out.push({
      id: `${def.id}:${shortId(e.link)}`,
      date,
      type: c.type,
      theme: c.theme,
      title: e.title,
      summary,
      ministry: def.ministry,
      ...(c.amount ? { amount: c.amount } : {}),
      ...(c.stage ? { stage: c.stage } : {}),
      links: [{ name: def.ministry, url: e.link }],
      sourceId: def.id,
      firstSeen: now.toISOString(),
      importance: c.importance,
      ...(c.noise ? { noise: true } : {}),
      enriched: 'rules'
    });
  }
  const note = offSiteNote(def.name, offSite);
  if (note) log?.(note);
  return out;
}

export function rssSource(def: RssDef): Source {
  return {
    id: def.id,
    name: def.name,
    kind: 'rss',
    url: def.url,
    async run(ctx) {
      const page = await ctx.http.get(def.url, { accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*' });
      if (page.notModified || !page.changed) return { items: [], fetched: 0, unchanged: true };
      const feed = parseFeed(page.text, page.url);
      return { items: entriesToItems(feed.entries, def, ctx.now, ctx.log), fetched: feed.entries.length };
    }
  };
}

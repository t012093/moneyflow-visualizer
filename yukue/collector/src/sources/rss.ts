import type { UpdateItem } from '../../../shared/types.ts';
import { classify } from '../classify.ts';
import { FEED_ENTRY_LIMIT, KEEP_DAYS } from '../config.ts';
import { parseFeed, type FeedEntry } from '../feeds.ts';
import { addDays, jstDate, shortId, truncate } from '../text.ts';
import { isOfficialUrl, officialSites, offSiteNote } from './official.ts';
import type { Source } from './types.ts';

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
    const c = classify({ title: e.title, summary, ministry: def.ministry, boost: def.boost });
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

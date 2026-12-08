import type { UpdateItem } from '../../../shared/types.ts';
import { importanceOf, stageOf, themeOf } from '../classify.ts';
import { parseFeed, type FeedEntry } from '../feeds.ts';
import { jstDate, parseJaDate } from '../text.ts';
import { isOfficialUrl, officialSites, offSiteNote } from './official.ts';
import type { Source } from './types.ts';
import { jaDate } from './wording.ts';

const URL = 'https://public-comment.e-gov.go.jp/rss/pcm_list.xml';
const NAME = 'e-Gov パブリック・コメント';
/** 項目のリンクとして認めるサイト（e-Gov の下だけ） */
const SITES = officialSites(URL);

const MINISTRY = /内閣官房|内閣府|公正取引委員会|個人情報保護委員会|原子力規制委員会|国家公安委員会|カジノ管理委員会|会計検査院|人事院|[぀-ヿ一-鿿]{1,8}?(?:省|庁)/;

const field = (text: string, label: string): string => {
  const m = new RegExp(`${label}[：:]\\s*([^\\n]*)`).exec(text);
  return m ? m[1].trim() : '';
};

/**
 * 題・府省・締切・分野から、規則で決まる欄（種類・分野・段階・重要度・説明）を作る。
 * 意見を受け付けているかどうかは日がたつと変わるので、説明には書かず、締切を年つきの日付で書く。
 * 説明は、です・ますで書く（「…の案件です。締切は2027年1月5日です。分野は環境保全です。」。wording.ts の plainSentence）
 */
function caseFields(title: string, ministry: string, deadline: string | undefined, category: string) {
  const stage = stageOf('system', 1);
  return {
    type: 'system' as const,
    theme: themeOf(`${title} ${category}`, ministry),
    summary: `意見募集（パブリック・コメント）の案件です。${deadline ? `締切は${jaDate(deadline)}です。` : ''}${category ? `分野は${category}です。` : ''}`,
    stage,
    importance: importanceOf('system', stage, title, undefined, false)
  };
}

/** e-Gov のパブリック・コメントの項目を、意見募集の「制度」の動きにする。e-Gov の外を指す項目を落としたときは、log に1行書く */
export function pubcommentItems(entries: FeedEntry[], now: Date, log?: (msg: string) => void): UpdateItem[] {
  const today = jstDate(now);
  const out: UpdateItem[] = [];
  const offSite: string[] = [];
  for (const e of entries) {
    if (!e.title) continue;
    // e-Gov の外を指す項目は、案件のページを示せないので落とす
    if (!isOfficialUrl(e.link, SITES)) { offSite.push(e.link); continue; }
    const caseId = /[?&]id=(\d+)/.exec(e.link)?.[1];
    if (!caseId) continue;
    const posted = parseJaDate(field(e.summary, '案の公示日')) ?? (e.date ? jstDate(e.date) : today);
    const deadline = parseJaDate(field(e.summary, '受付締切日時')) ?? undefined;
    const category = field(e.summary, 'カテゴリー');
    const contact = e.summary.slice(e.summary.indexOf('問合せ先')).replace(/^[^：:]*[：:]/, '');
    const ministry = MINISTRY.exec(contact.replace(/【[^】]*】/g, ''))?.[0] ?? 'e-Gov パブリック・コメント';
    const f = caseFields(e.title, ministry, deadline, category);
    out.push({
      id: `pubcomment:${caseId}`,
      date: posted,
      type: f.type,
      theme: f.theme,
      title: e.title,
      summary: f.summary,
      ministry,
      stage: f.stage,
      ...(deadline ? { deadline } : {}),
      links: [{ name: 'e-Gov パブリック・コメント', url: e.link }],
      sourceId: 'pubcomment',
      firstSeen: now.toISOString(),
      importance: f.importance,
      enriched: 'rules'
    });
  }
  const note = offSiteNote(NAME, offSite, 'src/sources/pubcomment.ts の SITES');
  if (note) log?.(note);
  return out;
}

/**
 * 前に作った項目を、いまの決まりで作り直す。通信はせず、項目に残っている値（題・府省・締切・説明の中の分野）だけを使う。
 * 説明の分野は、です・ますにそろえる前の書き方（「分野：環境保全。」）からも読む。人やAIが整えた項目は、そのまま。
 */
export function rederiveCaseItem(item: UpdateItem): UpdateItem {
  if (item.enriched !== 'rules') return item;
  const category = /分野(?:：|は)(.+?)(?:です)?。/.exec(item.summary)?.[1] ?? '';
  return { ...item, ...caseFields(item.title, item.ministry, item.deadline, category) };
}

export const pubcommentSource: Source = {
  id: 'pubcomment',
  name: NAME,
  kind: 'rss',
  url: URL,
  async run(ctx) {
    const page = await ctx.http.get(URL, { accept: 'application/xml, text/xml, */*' });
    if (page.notModified || !page.changed) return { items: [], fetched: 0, unchanged: true };
    const feed = parseFeed(page.text, page.url);
    return { items: pubcommentItems(feed.entries, ctx.now, ctx.log), fetched: feed.entries.length };
  }
};

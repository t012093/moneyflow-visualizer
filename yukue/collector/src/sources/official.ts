import type { UpdateItem } from '../../../shared/types.ts';

/**
 * 項目のリンクを、その発表元の一次情報として残してよいか。
 *
 * フィードや新着ページに書かれたリンクは、外から来た値。画面では府省の名前を付けて「一次情報」「出典」として出すので、
 * 情報源のサイトと、情報源の定義のそばに明示したホストを指すものだけを認める。それ以外のリンクは出典にしない。
 *
 * 情報源のサイト：情報源の場所（フィードや一覧のURL）のホストが go.jp の下なら、go.jp のすぐ前の名前までをサイトとし
 * （www.maff.go.jp なら maff.go.jp）、その下のホスト（www.jfa.maff.go.jp など）も含める。
 * go.jp の下でなければ、頭の www. を除いたホストと、その下のホスト。
 */

/** ホストから、そのサイトの名前を決める。 */
export function siteOf(host: string): string {
  const h = host.toLowerCase().replace(/\.$/, '');
  if (/\.go\.jp$/.test(h)) return h.split('.').slice(-3).join('.');
  return h.replace(/^www\./, '');
}

/** 情報源の場所と、明示したホストから、一次情報として認めるサイトの並びを作る。場所が読めなければ、明示したものだけ */
export function officialSites(sourceUrl: string, hosts: readonly string[] = []): string[] {
  let own: string[] = [];
  try {
    own = [siteOf(new URL(sourceUrl).hostname)];
  } catch { /* 場所のない定義（テストなど）は、明示したホストだけ */ }
  return [...new Set([...own, ...hosts.map(h => h.toLowerCase())])].filter(Boolean);
}

/** そのURLが、認めたサイトの https のページか（利用者名・パスワード・ふつうでないポートのあるものは認めない） */
export function isOfficialUrl(url: string, sites: readonly string[]): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  return sites.some(s => host === s || host.endsWith('.' + s));
}

/**
 * 出典として認めないリンクの項目を落としたときに、実行の記録へ出す1行。
 * 府省がページを引っ越したり、別の公式のホストを指しはじめたりすると、本当の発表が黙って抜け落ちるので、
 * 落とした数とホストを書き、公式のものなら一覧に足すよう促す。落としたものがなければ null。
 * リンクの文字列そのものは外から来た値なので書かず、読めたホストの名前だけを書く。
 */
export function offSiteNote(sourceName: string, links: readonly string[], listAt = 'src/sources/registry.ts の、その情報源の hosts'): string | null {
  if (!links.length) return null;
  return `${sourceName}: 公式のホストの一覧にないリンクの項目を${links.length}件、取り込みませんでした（${hostNames(links).join('、')}）。公式のサイトなら、${listAt} に足してください`;
}

/** リンクの並びから、読めたホストの名前だけを取り出す（リンクの文字列そのものは外から来た値なので、記録には書かない） */
export function hostNames(links: readonly string[]): string[] {
  return [...new Set(links.map(l => {
    try {
      return new URL(l).host || '読めないリンク';
    } catch {
      return l ? '読めないリンク' : 'リンクなし';
    }
  }))];
}

/**
 * 発表に付いた資料（docs）のうち、その項目の情報源のサイトを指すものだけを残す。
 * 発表ページの中のリンクも外から来た値なので、ほかのサイトを指す資料は「資料」として出さない。
 * sites に情報源がない項目は、そのまま返す。
 */
export function keepOfficialDocs(item: UpdateItem, sites: ReadonlyMap<string, readonly string[]>): UpdateItem {
  const own = sites.get(item.sourceId);
  if (!own || !item.docs) return item;
  const docs = item.docs.filter(d => isOfficialUrl(d.url, own));
  if (docs.length === item.docs.length) return item;
  const next: UpdateItem = { ...item };
  if (docs.length) next.docs = docs; else delete next.docs;
  return next;
}

/**
 * 項目の並びに keepOfficialDocs をかける。外した資料があれば、情報源ごとに1行、log に書く
 * （発表のページが、別の公式のホストに置いた資料を指しはじめたときに、黙って抜け落ちないように。offSiteNote と同じ考え方）。
 * 記録には、発表元の名前と、件数と、読めたホストの名前だけを書く。
 */
export function keepOfficialDocsOf(items: readonly UpdateItem[], sites: ReadonlyMap<string, readonly string[]>, log?: (msg: string) => void): UpdateItem[] {
  const dropped = new Map<string, { name: string; links: string[] }>();
  const out = items.map(item => {
    const kept = keepOfficialDocs(item, sites);
    if (kept !== item) {
      const own = sites.get(item.sourceId) ?? [];
      const d = dropped.get(item.sourceId) ?? { name: item.ministry, links: [] };
      d.links.push(...(item.docs ?? []).filter(x => !isOfficialUrl(x.url, own)).map(x => x.url));
      dropped.set(item.sourceId, d);
    }
    return kept;
  });
  for (const d of dropped.values()) {
    log?.(`${d.name}: 発表に付いた資料のうち、公式のホストの一覧にないリンクのものを${d.links.length}件、資料として出しませんでした（${hostNames(d.links).join('、')}）。公式のサイトなら、src/sources/registry.ts の、その情報源の hosts に足してください`);
  }
  return out;
}

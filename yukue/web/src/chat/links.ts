/** かんたん応答の答えに付ける、動きの一次情報のリンク */
import { safeLinks } from '../lib/updates.ts';
import type { SourceLink, UpdateItem } from '../types.ts';

/**
 * 動きの一次情報のリンク（https だけ。4件まで）。ちがう動きのリンクが同じ名前（「厚生労働省」が3つ など）のときは、どれのものかが
 * 分かるように、答えに並べた順を添える（「厚生労働省（2件目）」）
 */
export const updateLinks = (us: readonly UpdateItem[]): SourceLink[] | undefined => {
  const out: (SourceLink & { at: number })[] = [];
  us.forEach((u, at) => {
    for (const l of safeLinks(u.links)) if (!out.some(o => o.url === l.url)) out.push({ name: l.name, url: l.url, at });
  });
  const shown = out.slice(0, 4);
  return shown.length
    ? shown.map(l => ({ name: shown.some(o => o.name === l.name && o.at !== l.at) ? `${l.name}（${l.at + 1}件目）` : l.name, url: l.url }))
    : undefined;
};

/** 1件に1つずつ（はじめの1件のページだけが並ばないように） */
export const firstLinks = (us: readonly UpdateItem[]): SourceLink[] | undefined => updateLinks(us.map(u => ({ ...u, links: safeLinks(u.links).slice(0, 1) })));

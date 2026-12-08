import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import files from '../data/files.json';
import type { UpdateItem } from '../types.ts';

/**
 * 実際のデータで、人が書いた動き（yukue/data/updates/curated.json）と、画面が読む一覧（updates/latest.json）の写しがずれていないかを確かめる。
 * 一覧は収集のたびに curated.json から写し直される（collector の mergeUpdates）。そのとき変わってよいのは、
 * 国会の議案の実際の経過に合わせる段階（stage）だけ。curated.json だけを直すと、次の収集までは古い文が画面に出続けるので、ここで止める。
 */
const read = (rel: string) => JSON.parse(readFileSync(fileURLToPath(new URL(`../../../data/${rel}`, import.meta.url)), 'utf8')) as { items: UpdateItem[] };
const latest = read(files.updates).items;
const curated = read('updates/curated.json').items;

describe('人が書いた動きの写し（実データ）', () => {
  const copies = latest.filter(i => i.sourceId === 'curated');

  it('curated.json の項目は、どれも一覧にある（一覧にだけある人の項目もない）', () => {
    expect(curated.length).toBeGreaterThan(0);
    expect(copies.map(i => i.id).sort()).toEqual(curated.map(i => i.id).sort());
  });

  it('一覧の写しは、段階のほかは curated.json と同じ（題・要約・質問と答えを含む）', () => {
    for (const c of curated) {
      const copy = copies.find(i => i.id === c.id);
      const { stage: _a, ...want } = c;
      const { stage: _b, ...got } = copy ?? ({} as UpdateItem);
      expect(got, c.id).toEqual(want);
    }
  });
});

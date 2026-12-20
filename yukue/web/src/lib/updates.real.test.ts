import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import files from '../data/files.json';
import { handCopyView, showsBillText } from '../test/handCopies.ts';
import type { UpdateItem } from '../types.ts';

/**
 * 実際のデータで、人が書いた動き（yukue/data/updates/curated.json）と、画面が読む一覧（updates/latest.json）の写しがずれていないかを確かめる。
 * 一覧は収集のたびに curated.json から写し直される（collector の mergeUpdates）。そのとき変わってよいのは、
 * 国会の議案の実際の経過に合わせる段階（stage）だけ。ただし、人が書いた段階が議案の実際の経過より前のままの写し（書き手の印が curated でない）は、
 * 議案の題・日付・説明・もとの題・書き手の印を出し、人が前の状態を前提に書いた欄（何が変わる／だれに／いつから・金額・締切・資料とポイント）を持たない
 * （collector の liveHand。決まりは ../test/handCopies.ts、その決まりのテストは ../test/handCopies.test.ts）。
 * curated.json だけを直すと、次の収集までは古い文が画面に出続けるので、ここで止める。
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

  it('人が書いた動きの書き手の印は、どれも curated（議案の文を出す写しは、この印のちがいで見分ける）', () => {
    expect(curated.filter(c => c.enriched !== 'curated').map(c => c.id)).toEqual([]);
  });

  it('一覧の写しは、段階のほかは curated.json と同じ（題・要約・質問と答えを含む）。議案より前のままの写しは、議案の文と、人が書いたままのほかの欄', () => {
    for (const c of curated) {
      const copy = copies.find(i => i.id === c.id);
      expect(copy, c.id).toBeDefined();
      const { got, want } = handCopyView(c, copy!);
      expect(got, `${c.id}${showsBillText(copy!) ? '（議案の文を出す写し）' : ''}`).toEqual(want);
    }
  });
});

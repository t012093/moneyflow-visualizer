import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { namesLaterDay as serverNamesLaterDay } from '../../../server/src/text.ts';
import files from '../data/files.json';
import { cleanMatters, cleanUpdates } from '../data/load.ts';
import { namesLaterDay } from './dates.ts';
import { hasStages, matterQa, nextSentence, NEXT_DUE, NEXT_UNDATED, plainTitle } from './matters.ts';
import { matterStop } from './updates.ts';

/**
 * 実際のデータ（yukue/data）の案件ごとに、人が書いた動きから引いた「何が変わる・だれに関係・いつから」と、次の段階の時期を、
 * 案件と動きのファイルをじかに見て決めたものとくらべる。AIのサーバーが同じことを返すことは、server/test/matters-real.test.ts が見る
 */
const dir = fileURLToPath(new URL('../../../data/', import.meta.url));
const read = (p: string): unknown => JSON.parse(readFileSync(dir + p, 'utf8'));
const updates = cleanUpdates(read(files.updates))!.items;
const matters = cleanMatters(read(files.matters))!.items;
const upById = new Map(updates.map(u => [u.id, u]));

describe('人が書いた動きから引くもの（実際のデータの、すべての案件）', () => {
  const TODAY = '2026-12-24';
  const handOf = (ids: readonly string[]) => updates.filter(u => ids.includes(u.id) && u.enriched === 'curated').sort((a, b) => (a.date < b.date ? 1 : -1));

  it('自分の3つの答えが無い案件は、人が書いたいちばん新しい動きのもの。あれば、自分のもの', () => {
    expect(matters.length).toBeGreaterThan(0);
    for (const m of matters) {
      const hand = handOf([m.id, ...m.updateIds]).find(u => u.qa);
      const got = matterQa(m, upById);
      expect(got?.qa, m.id).toEqual(m.qa ?? hand?.qa);
      expect(got?.from?.id, m.id).toBe(m.qa ? undefined : hand?.id);
    }
  });

  it('「時期の記録は、まだありません」と言うのは、先の日を言う動きが無い案件だけ。過ぎた日だけの文は使わない。公布された法律は、書いてある「いつから」を言う', () => {
    for (const m of matters.filter(x => hasStages(x) && !matterStop(x) && !x.next)) {
      const hand = handOf([m.id, ...m.updateIds]).find(u => u.qa);
      const when = hand?.qa?.when ?? '';
      const later = /\d{4}年\d{1,2}月/.test(when) && namesLaterDay(when, TODAY);
      // 書いた日には先だった日が、もう来ている（期間が始まっている）
      const due = !later && !!hand && namesLaterDay(when, hand.date);
      const s = nextSentence(m, TODAY, upById);
      if (m.steps[m.cur + 1] === '公布' || !m.steps[m.cur + 1]) continue;
      // 公布された法律：始まったこと（施行）は記録に入らないので、次の段階としては言わない（税の法案の段階には「公布」が無い）
      if (when && m.steps[m.cur + 1] === '施行' && (m.steps[m.cur] === '公布' || m.events.some(e => e.text.startsWith('公布')))) {
        expect(s, m.id).toBe(`いつから：${/。$/.test(when) ? when : `${when}。`}`);
        continue;
      }
      expect(s, m.id).toBe(`次の段階は「${m.steps[m.cur + 1]}」です。${later ? when : `${due ? NEXT_DUE : NEXT_UNDATED}。`}`);
    }
  });

  it('正式な名前の題に添えるのは、国会の議案の案件の、ちがう題だけ', () => {
    for (const m of matters) {
      const title = m.origin === 'bill' ? handOf([m.id, ...m.updateIds])[0]?.title : undefined;
      expect(plainTitle(m, upById), m.id).toBe(title && title !== m.title ? title : null);
    }
  });

  it('先の日の読み方は、サーバーと同じ', () => {
    for (const t of [...updates.map(u => u.qa?.when ?? ''), '2026年12月から', '2026年12月24日から', '2026年12月25日から', '2027年1月末に公布', '2026年11月1日から2027年4月2日まで', '2026年12月から2027年5月末まで', '2027年4月1日までに', '2027年4月1日から、2028年3月まで'])
      for (const day of [TODAY, '2026-11-01', '2027-04-01']) expect(namesLaterDay(t, day), `${day} ${t}`).toBe(serverNamesLaterDay(t, day));
  });
});

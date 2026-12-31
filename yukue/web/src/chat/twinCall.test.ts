/** かんたん応答：締切を記録していない府省の知らせも、政策の動きの行と同じ状態を言う（同じ件の知らせの締切と、同じ公募の制度の時刻で） */
import { expect, it } from 'vitest';
import { buildModel } from '../data/model.ts';
import { TWIN_MARK } from '../lib/updates.ts';
import { AppStore, type Env } from '../state/store.ts';
import { appData, program, update } from '../test/fixtures.ts';
import { localAnswer } from './local.ts';

it('「題」で聞かれた公募：締切は、同じ件の知らせから。その日の時刻を過ぎれば、終わり', () => {
  const stage = { steps: ['予告', '公募中', '審査', '採択'], index: 1, label: '公募中' };
  const url = 'https://www.jgrants-portal.go.jp/subsidy/a0Wx';
  const own = update({ id: 'env:1', type: 'grant', title: '再エネ設備の導入を助ける事業の公募', summary: '公募を始めた。', stage, links: [{ name: '環境省', url: 'https://www.env.go.jp/1' }, { name: `Jグランツ${TWIN_MARK}`, url }] });
  const listed = update({ id: 'jgrants:a0Wx', type: 'grant', title: '再エネ事業', stage, deadline: '2026-12-15', links: [{ name: 'Jグランツ', url }] });
  const prog = program({ id: 'p', status: 'open', deadline: '2026-12-15', statusText: '受付中 ・ 2026年12月15日 17時まで', link: { name: 'Jグランツ', url } });
  const at = (hm: string) => {
    const now = new Date(`2026-12-15T${hm}:00+09:00`);
    const model = buildModel(appData({ updates: { generatedAt: '', items: [own, listed] }, programs: [prog] }), undefined, now.getTime());
    const env: Env = { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => now };
    return localAnswer(`「${own.title}」をわかりやすく説明して`, { model, state: new AppStore(model, env).getState(), screen: '', today: '2026-12-15' }).text;
  };
  expect(at('16:59')).toContain('公募は、きょう12月15日（火）17時までです。');
  expect(at('17:00')).toContain('公募は12月15日（火）17時で締め切られました。');
});

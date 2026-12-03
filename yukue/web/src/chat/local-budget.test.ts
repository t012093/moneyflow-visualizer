import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CHAT_FOOTNOTE, CHAT_MODE_LABEL } from '../content.ts';
import { AppStore, type Env } from '../state/store.ts';
import { makeModel } from '../test/fixtures.ts';
import type { BudgetFile } from '../types.ts';
import { createLocalProvider, localAnswer } from './local.ts';
import { screenLabel } from './screen.ts';
import type { ChatContext } from './types.ts';

/* かんたん応答のお金の流れの答えが、実際の予算データ（yukue/data/budget/fy2026.json）のとおりになっているか */
const file = fileURLToPath(new URL('../../../data/budget/fy2026.json', import.meta.url));
const real = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as BudgetFile) : null;

function ctx(): ChatContext {
  const model = makeModel({ budget: real! });
  let hash = 'home';
  const env: Env = { readHash: () => hash, writeHash: v => void (hash = v), isOverlay: () => false, now: () => new Date('2026-12-03T03:00:00Z') };
  const st = new AppStore(model, env).getState();
  return { model, state: st, screen: screenLabel(model, st), today: '2026-12-03' };
}

const url = (id: string): string => real!.sources!.find(s => s.id === id)!.url;

describe('かんたん応答：実際の予算データのとおりに答える', () => {
  it.skipIf(!real)('防衛：金額・割合・1人あたり・内訳の大きい2つ・推移、出典のリンク', () => {
    const a = localAnswer('防衛費は何に使われているの？', ctx());
    expect(a.text).toContain('防衛関係費は9.0兆円で、一般会計の7.3%にあたります。国民1人あたりにすると約7.3万円です。');
    expect(a.text).toContain('内訳で大きいのは陸上自衛隊（2.5兆円）と海上自衛隊（2.4兆円）です。');
    expect(a.text).toContain('当初予算で比べると、2017年度の5.1兆円から2026年度の9.0兆円へ、9年で3.9兆円増えています。');
    expect(a.figure?.items).toHaveLength(9);
    expect(a.sources?.map(s => s.url)).toEqual([url('mof-gaisan'), url('mof-yosetsu'), url('mof-stat19'), url('stat-pop')]);
  });

  it.skipIf(!real)('どの使いみちも：答えの金額と内訳はデータの値、推移は最初と最後の年度の当初予算', () => {
    const c = ctx();
    const qs: Record<string, string> = {
      social: '社会保障の内訳を教えて',
      debt: '国債費の内訳は？',
      local: '地方交付税について教えて',
      defense: '防衛費について教えて',
      infra: '公共事業はいくら？',
      edu: '教育にはいくら？',
      industry: 'エネルギーにはいくら？'
    };
    for (const [id, q] of Object.entries(qs)) {
      const u = real!.use.find(x => x.id === id)!;
      const a = localAnswer(q, c);
      expect(a.action?.run, q).toEqual({ kind: 'flow', id, drill: true });
      expect(a.text, q).toContain(`${u.long}は`);
      const items = [...(u.drill?.items ?? [])].sort((x, y) => y.v - x.v);
      expect(a.figure?.items.map(i => i.name), q).toEqual(items.map(i => i.name));
      const t = u.trend!;
      expect(a.text, q).toMatch(new RegExp(`2017年度の${t[0]!.toFixed(1)}兆円から2026年度の${t[t.length - 1]!.toFixed(1)}兆円へ、9年で`));
      // 届け先の金額はデータにないので、答えにも出さない
      expect(a.text, q).not.toMatch(/届け先|受け取る人/);
      expect(a.sources?.[0]?.url, q).toBe(url(u.src!));
    }
  });

  it.skipIf(!real)('財源：税収の合計と大きい順、出典は「歳入歳出概算」と「予算のポイント」', () => {
    const a = localAnswer('税収はどこから来ている？', ctx());
    expect(a.text).toBe('財源122.3兆円のうち、税収は83.7兆円（68.5%）です。大きい順に国債（29.6兆円）、消費税（26.7兆円）、所得税（25.3兆円）。税で足りない分は国債の発行でまかなっています。');
    expect(a.sources?.map(s => s.url)).toEqual([url('mof-gaisan'), url('mof-point')]);
    const one = localAnswer('消費税はいくら？', ctx());
    expect(one.text).toMatch(/^消費税は26\.7兆円で、一般会計の財源の21\.8%です。/);
    expect(one.sources?.map(s => s.url)).toEqual([url('mof-point')]);
  });

  it.skipIf(!real)('いちばん大きい支出', () => {
    const a = localAnswer('いちばん大きい支出は？', ctx());
    expect(a.text).toContain('いちばん大きいのは社会保障の39.1兆円で、全体の31.9%です。次が国債費（31.3兆円）、地方交付税（20.9兆円）で');
    expect(a.sources?.map(s => s.url)).toEqual([url('mof-gaisan')]);
  });
});

describe('かんたん応答の名乗り', () => {
  it('AIではなく、決まった規則で、このサイトのデータから答えることと、答えられることを言う', () => {
    const p = createLocalProvider();
    expect(p.kind).toBe('local');
    expect(p.modeLabel).toBe(CHAT_MODE_LABEL);
    expect(CHAT_MODE_LABEL).not.toMatch(/試作/);
    expect(CHAT_FOOTNOTE).toMatch(/AIではなく/);
    expect(CHAT_FOOTNOTE).toMatch(/決まった規則/);
    expect(CHAT_FOOTNOTE).toMatch(/何も送りません/);
    expect(CHAT_FOOTNOTE).not.toMatch(/公開版|試作|サンプル/);
  });
});

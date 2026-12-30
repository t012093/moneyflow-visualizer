import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetLazyCache, loadRsIndex, loadRsPayees } from '../data/lazy.ts';
import { fyLabel } from '../lib/dates.ts';
import { yearRows } from '../lib/project.ts';
import { tidyText } from '../lib/text.ts';
import { fmtYen } from '../lib/yen.ts';
import type { AppStore } from '../state/store.ts';
import { acts, ask, ctxOf, model, open, readData, rsCorps, rsIndex, rsProject } from '../test/realData.ts';
import type { RsProject } from '../types.ts';
import { createLocalProvider } from './local.ts';
import { loadRsPage, type RsPageData } from './rsPage.ts';
import { screenLabel, suggestions } from './screen.ts';

/**
 * 「事業と支出先」で1件を開いたままの質問に、実際のデータで答える。データは集め直すと変わるので、件数や名前は書かず、データから数える
 * （読み方と文の形は rsPage.test.ts）
 */
/** 一覧のところどころから（形のちがうシートが入るように、間をあけて） */
const PICK = 60;
const some = rsIndex.projects.filter((_, i) => i % Math.ceil(rsIndex.projects.length / PICK) === 0).map(p => rsProject(p.id)!);
/** 形のめずらしいシート：支出先なし・名前だけ・執行率が100%をこえる・金額なし・府省から直接の支出先なし・長い名前・終わった事業 */
const ODD: Record<string, (p: RsProject) => boolean> = {
  支出先なし: p => !p.payees.length,
  名前だけ: p => p.payees.length > 0 && p.payees.every(x => !(x.amount > 0)),
  数字が合わない: p => p.years.some(y => (y[7] ?? 0) > 100),
  金額なし: p => !p.years.length,
  直接なし: p => p.payees.length > 0 && !p.payees.some(x => x.direct),
  長い名前: p => [...p.name].length > 100,
  終わった事業: p => p.end != null && p.end < rsIndex.sheetYear
};
const odd = new Map<string, RsProject>();
for (let i = 0; i < rsIndex.projects.length && odd.size < Object.keys(ODD).length; i += 7) {
  const p = rsProject(rsIndex.projects[i]!.id)!;
  for (const [k, is] of Object.entries(ODD)) if (!odd.has(k) && is(p)) odd.set(k, p);
}
const at = (kind: 'project' | 'payee', id: string): AppStore => open(`${kind}/${id}`);
const PROJECT_ASKS = ['予算はいくら？', 'どこに支払っている？', '去年より増えた？', '去年はいくら？', 'いつまで続く？', 'これって何？', '一言で言うと？', '余ったお金はある？', '入札で決めているの？', '財源は？', '再委託はある？', '成果は出てる？', '応募できる？', '担当の省庁は？', 'わたしにも関係ある？', '出典は？'];
const PAYEE_ASKS = ['いくら受け取った？', '何の事業で受け取った？', '何をしている会社？', '去年より増えた？', '入札で決めているの？', '二重に数えてる？', 'くわしく教えて', '無駄じゃない？', 'この会社について', '出典は？'];
const BROKEN = /undefined|null|NaN|Infinity|\[object|「」|（）|：$|、、|。。/m;

describe('開いている事業のことを、名前を言わずに聞く（実際のデータ）', () => {
  it('どの事業でも、どの質問にも、その事業のことを答える。画面は動かさない', () => {
    expect([...odd.keys()].sort()).toEqual(Object.keys(ODD).sort());
    for (const p of [...some, ...odd.values()]) {
      const store = at('project', p.id);
      for (const q of PROJECT_ASKS) {
        const a = ask(q, store);
        const where = `${p.id} ${q}`;
        expect(a.text, where).not.toMatch(BROKEN);
        expect(a.text, where).not.toContain('決まった規則では答えられません');
        expect(a.action, where).toBeUndefined();
        for (const b of acts(a)) expect([...b.label].length, where).toBeLessThanOrEqual(48);
        if (p.sheet) expect(a.sources?.[0], where).toEqual({ name: '行政事業レビューシート（公式）', url: p.sheet });
      }
    }
  });

  it('額は、シートの数字のとおり：当初予算・使ったお金・支出先への額', () => {
    let seen = 0;
    for (const p of some) {
      const store = at('project', p.id);
      const now = yearRows(p).find(r => r.year === rsIndex.sheetYear);
      if (now && now.initial > 0) {
        seen++;
        expect(ask('予算はいくら？', store).text, p.id).toContain(`・${fyLabel(rsIndex.sheetYear)}の当初予算：${fmtYen(now.initial)}`);
      }
      const top = p.payees.filter(x => x.direct && x.amount > 0 && x.corp).sort((a, b) => b.amount - a.amount)[0];
      if (top) expect(ask('どこに支払っている？', store).text, p.id).toContain(tidyText(top.name));
    }
    expect(seen).toBeGreaterThan(20);
  });

  it('ほかの話題は、何を開いていても、開いていないときと同じ答え', () => {
    const others = ['児童手当はいくら？', '防衛費はいくら？', '国の借金はいくら？', '審議中の法案は？', '厚生労働省の事業は？', '使える補助金は？', '死にたい', '消費税は何%？', '最近の動きは？', 'ウォッチって何？'];
    const home = others.map(q => ask(q).text);
    for (const p of some.slice(0, 5)) {
      const store = at('project', p.id);
      expect(others.map(q => ask(q, store).text), p.id).toEqual(home);
    }
    const corp = rsCorps()[0]!;
    expect(others.map(q => ask(q, at('payee', corp.id)).text)).toEqual(home);
  });

  it('答えられない質問には、この画面での聞き方の例を添える', () => {
    const a = ask('ラーメン', at('project', some[0]!.id));
    expect(a.text).toMatch(/いま開いている事業のことは、「何の事業？」「予算はいくら？」「どこに支払っている？」のように聞くと、答えられます。$/);
  });
});

describe('開いている支出先のことを、名前を言わずに聞く（実際のデータ）', () => {
  const corps = rsCorps();
  const picked = [...corps.filter((_, i) => i % Math.ceil(corps.length / 40) === 0), corps.find(c => !c.a)!, corps.find(c => c.k > 50)!];

  it('どの支出先でも、受け取った額と、支払った事業を答える', () => {
    for (const c of picked) {
      const store = at('payee', c.id);
      for (const q of PAYEE_ASKS) {
        const a = ask(q, store);
        expect(a.text, `${c.id} ${q}`).not.toMatch(BROKEN);
        expect(a.text, `${c.id} ${q}`).not.toContain('決まった規則では答えられません');
        expect(a.action, `${c.id} ${q}`).toBeUndefined();
      }
      const paid = ask('いくら受け取った？', store).text;
      expect(paid, c.id).toContain(`「${tidyText(c.n)}」`);
      expect(paid, c.id).toContain(c.a > 0 ? fmtYen(c.a) : '金額の記載はありません。');
    }
  });
});

describe('この画面の1行（いま見ている画面）と、質問の例', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetLazyCache();
  });
  const serve = (): void => {
    vi.stubGlobal('fetch', async (url: string) => {
      const path = String(url).replace(/^.*\/data\//, '').replace(/\?.*$/, '');
      return new Response(JSON.stringify(readData(path)), { status: 200, headers: { 'content-type': 'application/json' } });
    });
  };

  it('名前は、一覧を読み終わったら言う。番号はいつも（AIが、その1件を調べるのに使う）', async () => {
    serve();
    const p = some[0]!;
    const c = rsCorps()[0]!;
    const label = (kind: 'project' | 'payee', id: string): string => screenLabel(model, at(kind, id).getState());
    expect(label('project', p.id)).toBe(`事業 › 予算事業ID ${p.id}`);
    expect(label('payee', c.id)).toBe(`支出先 › 法人番号 ${c.id}`);
    await loadRsIndex();
    await loadRsPayees();
    expect(label('project', p.id)).toMatch(new RegExp(`^事業 › .+（予算事業ID ${p.id}）$`));
    expect(label('payee', c.id)).toMatch(new RegExp(`^支出先 › .+（法人番号 ${c.id}）$`));
    // サーバーが受け取れる長さ（200字）に、いちばん長い名前でも収まる
    const long = [...rsIndex.projects].sort((a, b) => b.n.length - a.n.length)[0]!;
    expect(label('project', long.id).length).toBeLessThanOrEqual(200);
    // 一覧に無い番号は、番号だけ
    expect(label('project', '999999')).toBe('事業 › 予算事業ID 999999');
  });

  it('質問の例は、どれもこの画面のことを答える', () => {
    for (const store of [at('project', some[1]!.id), at('payee', rsCorps()[1]!.id)]) {
      const qs = suggestions(model, store.getState());
      expect(qs.length).toBeGreaterThan(1);
      for (const q of qs) expect(ask(q, store).text, q).not.toMatch(/決まった規則では答えられません|読み込めていません/);
    }
    // 事業の一覧・さがすの画面と、番号の無いアドレスでは、出さない
    for (const h of ['projects', 'search', 'project', 'payee']) expect(suggestions(model, open(h).getState()), h).toEqual([]);
  });
});

describe('画面のデータを待つ（createLocalProvider）', () => {
  const p = some[0]!;
  const store = at('project', p.id);
  const pageOf = (project: RsProject | null): RsPageData => ({ kind: 'project', index: rsIndex, project });
  const provider = (read: () => Promise<RsPageData>) => createLocalProvider([], async () => rsIndex, read);

  it('その画面のことを聞かれたときだけ、データを読んでから答える', async () => {
    let calls = 0;
    const chat = provider(async () => (calls++, pageOf(p)));
    expect((await chat.ask('予算はいくら？', ctxOf(store))).text).toContain(`「${tidyText(p.name)}」`);
    expect(calls).toBe(1);
    await chat.ask('児童手当はいくら？', ctxOf(open()));
    expect(calls).toBe(1);
  });

  it('読めなければ、そう言う（ほかの事業や、国の予算の答えは出さない）。ほかの話題は、読めなくても答える', async () => {
    const chat = provider(async () => {
      throw new Error('通信できません');
    });
    expect((await chat.ask('予算はいくら？', ctxOf(store))).text).toBe('いま開いている事業のデータを、読み込めていません。少し待ってから、もう一度聞いてください。');
    expect((await chat.ask('児童手当はいくら？', ctxOf(store))).text).toBe(ask('児童手当はいくら？').text);
  });

  it('画面と同じ読み方で読む（loadRsPage）：事業・支出先・データに無い番号', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      const path = String(url).replace(/^.*\/data\//, '').replace(/\?.*$/, '');
      return new Response(JSON.stringify(readData(path)), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    try {
      const one = await loadRsPage({ kind: 'project', id: p.id });
      expect(one.kind === 'project' && one.project?.name).toBe(p.name);
      const c = rsCorps()[0]!;
      const corp = await loadRsPage({ kind: 'payee', id: c.id });
      expect(corp.kind === 'payee' && [corp.corp?.id, corp.projects.map(x => x.id).sort()]).toEqual([c.id, [...c.p].sort()]);
      expect(await loadRsPage({ kind: 'project', id: '999999' })).toMatchObject({ project: null });
      expect(await loadRsPage({ kind: 'payee', id: '9999999999999' })).toMatchObject({ corp: null, projects: [] });
    } finally {
      vi.unstubAllGlobals();
      resetLazyCache();
    }
  });
});

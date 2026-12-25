import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import files from '../data/files.json';
import { cleanJGrants, cleanMatters, cleanPrograms, cleanUpdates, isBudget, type AppData } from '../data/load.ts';
import { buildModel } from '../data/model.ts';
import { grantProgram } from '../lib/callProgram.ts';
import { areaParts, filterJGrants, listedRegions } from '../lib/jgrants.ts';
import { AppStore, type Env } from '../state/store.ts';
import type { JGrant, Program } from '../types.ts';
import { runViewAction } from './actions.ts';
import { localAnswer } from './local.ts';
import { screenLabel } from './screen.ts';
import type { ChatContext, ChatReply, ReplyAction } from './types.ts';

/**
 * 実際のデータ（yukue/data）で、話題ごとの補助金の答え（grantTopic.ts）を、別に数え直して確かめる。
 * データが集め直されると中身は変わるので、件数や題そのものは書かない（答えの言う数と、データをそのまま数えた数が合うかを見る）
 */
const read = (p: string): unknown => JSON.parse(readFileSync(fileURLToPath(new URL(`../../../data/${p}`, import.meta.url)), 'utf8'));
const budget = read(files.budget);
if (!isBudget(budget)) throw new Error('予算のデータを読めません');
const data: AppData = {
  budget,
  updates: cleanUpdates(read(files.updates)) ?? { generatedAt: '', items: [] },
  programs: cleanPrograms(read(files.programs)) ?? [],
  briefing: null,
  calendar: [],
  jgrants: cleanJGrants(read(files.jgrants)) ?? { generatedAt: '', items: [] },
  run: null,
  matters: cleanMatters(read(files.matters)) ?? { generatedAt: '', items: [] },
  missing: [],
  waiting: []
};
const model = buildModel(data);
const now = new Date(Date.parse(data.updates.generatedAt) + 60 * 1000);
const today = new Date(now.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const newStore = (): AppStore => {
  let hash = 'home';
  const env: Env = { readHash: () => hash, writeHash: v => void (hash = v), isOverlay: () => false, now: () => now };
  return new AppStore(model, env);
};
const ask = (q: string, store = newStore()): ChatReply => {
  const ctx: ChatContext = { model, state: store.getState(), screen: screenLabel(model, store.getState()), today };
  return localAnswer(q, ctx, () => false);
};

/** 受付中・受付前の補助金（Jグランツ）と、確かめた補助金・助成金 */
const open = filterJGrants(data.jgrants.items, { query: '', area: '' }, today);
const kept = data.programs.filter(p => ['補助金', '助成金', '助成', '交付金'].includes(p.kind));
const fold = (s: string): string => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
/** 文に、ことばのどれかが入っているか。英字の続きの途中（「INPIT」の「IT」）は、ちがう語なので数えない */
const has = (text: string, words: readonly string[]): boolean =>
  words.some(w => {
    const [t, x] = [fold(text), fold(w)];
    return /^[a-z]+$/.test(x) ? t.split(/[^a-z]+/).includes(x) : t.includes(x);
  });
const programText = (p: Program): string => `${p.name}\n${p.who}`;
/** 同じ公募の、確かめた制度も並んでいるJグランツの補助金（答えでは1件に数える） */
const doubled = (gs: readonly JGrant[], ps: readonly Program[]): number => gs.filter(g => ps.some(p => p === grantProgram(g, model))).length;

/** 立場や業種の制度の一覧を続けた答えなら、その前まで（話題の答えの所だけ） */
const topicPart = (text: string): string => text.split('\n話題を限らなければ、')[0]!;
const num = (text: string, re: RegExp): number => Number(re.exec(text)?.[1] ?? 0);
const insideOf = (text: string): number => num(text, /語の途中に同じ字が入っているだけのもの(\d+)件/);
/** 答えの1行めが言う、見たことば（「「家」に近い「住宅」か「家屋」」なら、住宅・家屋）。1つの話題のときだけ */
const lookedFor = (line: string): string[] => [...(/^題や対象に(.+?)が入っている/.exec(line)?.[1] ?? '').replace(/「[^」]+」に近い/, '').matchAll(/「([^」]+)」/g)].map(m => m[1]!);
const rowNames = (text: string): string[] =>
  topicPart(text)
    .split('\n')
    .filter(l => l.startsWith('・'))
    .map(l => l.slice(1));
/** 並べた行の、データの補助金か制度。片方の題がもう片方で始まることもあるので（「…補助金」と「…補助金（解体）」）、いちばん長く合うもの */
const rowOf = <T>(row: string, from: readonly T[], name: (x: T) => string): T | undefined =>
  from.filter(x => row.startsWith(name(x))).sort((a, b) => name(b).length - name(a).length)[0];

/** 話題（1つの語）。暮らし・仕事・業種・技術・場所の形をまぜて */
const WORDS =
  '省エネ 再エネ 太陽光 蓄電池 水素 EV 車 バス 住宅 家 リフォーム 空き家 耐震 防災 災害 農業 漁業 林業 観光 宿泊 飲食 商店街 製造業 ものづくり 半導体 AI デジタル DX 5G 研究 大学 医療 介護 福祉 保育 がん 障害 障がい者雇用 外国人 女性活躍 人材 賃上げ テレワーク 働き方改革 設備 設備投資 創業 起業 事業承継 海外 輸出 物価高 エネルギー 脱炭素 リサイクル ごみ 水道 道路 鉄道 文化 スポーツ 伝統工芸 まちづくり 企業立地 オフィス 特許 米 お茶 酒 熊 動物 スタートアップ 展示会 販路開拓 省力化 ロボット 解体 移転 雇用 研修 資格 健康 音楽 映画 キッチンカー'.split(' ');
const PLACES = '北海道 青森 東京 東京都 神奈川県 大阪 京都 愛知県 福岡 沖縄 茨城県 高知県 長野県 埼玉'.split(' ');

describe('話題で補助金を聞かれたときの答え（実際のデータ）', () => {
  const topical = WORDS.map(w => [w, ask(`${w}の補助金は？`)] as const).filter(([, a]) => a.text.startsWith('題や対象に'));

  it('ほとんどの話題に、この形で答える（名前で指した制度しか当たらない話題は、その制度の答え）', () => {
    expect(topical.length).toBeGreaterThan(WORDS.length * 0.85);
  });

  it('答えの数は、答えの言うことばの入ったものを、データからそのまま数えた数と同じ（語の途中だけのものは、別に数えて言う）', () => {
    for (const [w, a] of topical) {
      const [head = ''] = a.text.split('\n');
      const words = lookedFor(head);
      expect(words.length, w).toBeGreaterThan(0);
      const gs = open.filter(g => has(g.title, words));
      const ps = kept.filter(p => has(programText(p), words));
      const said = head.includes('このサイトのデータにありません') ? 0 : num(head, /は(\d+)件です/);
      expect(said + (said ? insideOf(a.text) : insideOf(a.text.split('なら、')[0]!)), `${w}：${head}`).toBe(gs.length + ps.length - doubled(gs, ps));
      if (!said) expect(head, w).toContain(`受付中の補助金（Jグランツ）${open.length}件と、このサイトで確かめた補助金・助成金${kept.length}件の中`);
    }
  });

  it('並べた行は、どれもデータにある補助金か制度で、題や対象に、答えの言うことばが入っている。終わった公募・手続きの窓口は並べない', () => {
    for (const [w, a] of topical) {
      const words = [...lookedFor(a.text.split('\n')[0] ?? ''), ...[...a.text.matchAll(/^((?:「[^」]+」か?)+)なら、/gm)].flatMap(m => [...m[1]!.matchAll(/「([^」]+)」/g)].map(x => x[1]!))];
      for (const r of rowNames(a.text)) {
        const g = rowOf(r, open, x => x.title);
        const p = rowOf(r, kept, x => x.name);
        expect(g ?? p, `${w}：${r}`).toBeDefined();
        expect(has(g ? g.title : programText(p!), words), `${w}：${r}（${words.join('・')}）`).toBe(true);
      }
      // 出典は、並べた行の公式のページ
      const n = rowNames(a.text).length;
      if (!n) continue;
      expect(a.sources?.length, w).toBeGreaterThan(0);
      expect(a.sources!.length, w).toBeLessThanOrEqual(n);
    }
  });

  it('届いたときに開く一覧は、答えの数えたJグランツの補助金がすべて並び、ほかに並ぶのは、答えが「数えていない」と言ったもの（一覧にも並ばないものもある）と、確かめた制度と同じ公募だけ', () => {
    let opened = 0;
    for (const [q, a] of [...topical.map(([w, x]) => [`${w}の補助金は？`, x] as const), ...PLACES.map(p => [`${p}の補助金は？`, ask(`${p}の補助金は？`)] as const)]) {
      const act: ReplyAction | undefined = a.action;
      if (!act) continue;
      opened++;
      const store = newStore();
      runViewAction(store, act.run);
      const st = store.getState();
      expect(st.view, q).toBe('find');
      const list = filterJGrants(data.jgrants.items, { query: st.jgQuery, area: st.jgArea }, today);
      const [head = ''] = a.text.split('\n');
      const words = lookedFor(head);
      const ps = words.length ? kept.filter(p => has(programText(p), words)) : [];
      const inWords = words.length ? list.filter(g => has(g.title, words)) : list;
      expect(inWords.length, q).toBe(list.length);
      const counted = num(head, /は(\d+)件です/);
      const shown = list.length + ps.length - doubled(list, ps);
      expect(shown, q).toBeGreaterThanOrEqual(counted);
      expect(shown, q).toBeLessThanOrEqual(counted + insideOf(a.text));
    }
    expect(opened).toBeGreaterThan(5);
  });

  it('地域を言って聞かれたとき：その地域の数は、対象地域の記録に名前があるもの（開く一覧と同じ）。全国が対象のものの数と、そのうち題に名前があるものの数は、別に言う', () => {
    const wide = open.filter(g => areaParts(g.area).includes('全国'));
    for (const place of PLACES) {
      const a = ask(`${place}の補助金は？`);
      const [head = ''] = a.text.split('\n');
      const pref = /(?:のうち、|対象の地域の記録が|対象の地域が)(.+?[都道府県])(?:が対象のもの|のものは|と記録された)/.exec(head)?.[1] ?? '';
      expect(pref, `${place}：${head}`).not.toBe('');
      const core = pref === '北海道' ? pref : pref.slice(0, -1);
      const recorded = open.filter(g => g.area.split(/[/／、,，・]/).some(x => x.trim() === pref || x.trim().startsWith(`${pref}など`)));
      const titled = wide.filter(g => !recorded.includes(g) && fold(g.title).replaceAll(core === '京都' ? '東京都' : '\0', '').includes(core));
      expect(num(head, /は(\d+)件です/), `${place}：${head}`).toBe(recorded.length || titled.length);
      if (recorded.length) {
        expect(a.action?.run, place).toEqual({ kind: 'programs', aud: 'jgrants', area: pref });
        expect(filterJGrants(model.data.jgrants.items, { query: '', area: pref }, today).length, place).toBe(recorded.length);
        expect(num(a.text, /そのうち(\d+)件は題に「/), place).toBe(titled.length);
      } else expect(a.action?.run, place).not.toMatchObject({ area: pref });
      // 全国が対象のものの数は、その一覧のボタンで開く数と同じ
      expect(num(a.text, /全国が対象のものが(\d+)件あ/), place).toBe(wide.length);
      if (wide.length) expect(a.actions?.map(x => x.run), place).toContainEqual({ kind: 'programs', aud: 'jgrants', area: '全国' });
      expect(filterJGrants(model.data.jgrants.items, { query: '', area: '全国' }, today).length, place).toBe(wide.length);
    }
  });

  it('地方の名前で聞かれたとき：数は、開く一覧と同じ。どの都道府県として見たかの名前で、データを数え直しても同じ', () => {
    // 一覧でえらべる地方（1件以上あるもの）と、1件も無いことのある地方・ほかの言い方
    for (const place of new Set([...listedRegions(data.jgrants.items, today), '関西', '首都圏', '四国', '九州'])) {
      const a = ask(`${place}の補助金は？`);
      const [head = ''] = a.text.split('\n');
      const prefs = /（((?:[^（）・]+[都道府県]・?)+)）/.exec(head)?.[1]?.split('・') ?? [];
      expect(prefs.length, `${place}：${head}`).toBeGreaterThan(1);
      const recorded = open.filter(g => prefs.some(p => g.area.includes(p)));
      if (!recorded.length) {
        expect(a.action?.run, place).not.toMatchObject({ area: place });
        continue;
      }
      expect(num(head, /は(\d+)件です/), `${place}：${head}`).toBe(recorded.length);
      expect(a.action?.run, place).toEqual({ kind: 'programs', aud: 'jgrants', area: place });
      expect(filterJGrants(data.jgrants.items, { query: '', area: place }, today).length, place).toBe(recorded.length);
    }
  });

  it('「全国の補助金は？」：全国が対象のものの数と、その一覧', () => {
    const a = ask('全国の補助金は？');
    const wide = filterJGrants(data.jgrants.items, { query: '', area: '全国' }, today);
    expect(num(a.text, /全国が対象のものは(\d+)件です/)).toBe(wide.length);
    if (wide.length) expect(a.action?.run).toEqual({ kind: 'programs', aud: 'jgrants', area: '全国' });
  });

  it('受付中の補助金の題を、年度や【】ごとそのまま打って聞かれたら、どの題でも、その補助金を答える', () => {
    // 確かめた制度と同じ公募は、制度のほうで答える。長い題と、「の公募」「（第N回）」などで終わる題は、たずね方と見分けられないことがあるので見ない
    const named = open.filter(g => !grantProgram(g, model) && /(?:補助金|助成金|奨励金|支援金)$/.test(fold(g.title)) && [...g.title].length <= 60);
    expect(named.length).toBeGreaterThanOrEqual(Math.floor(open.length / 10));
    const missed = named.filter(g => {
      const a = ask(`${g.title}の締切は？`);
      if (a.text.includes(g.title)) return false;
      // 並べる行に入りきらないとき（題のはじめが同じ補助金が多いとき）は、開く一覧にある
      const store = newStore();
      if (a.action) runViewAction(store, a.action.run);
      const st = store.getState();
      return !a.action || !filterJGrants(data.jgrants.items, { query: st.jgQuery, area: st.jgArea }, today).includes(g);
    });
    expect(missed.map(g => g.title)).toEqual([]);
  });

  it('大きなファイルを待つのは、見つからなかったときだけ', () => {
    for (const [w, a] of topical) {
      const seen: string[] = [];
      const store = newStore();
      localAnswer(`${w}の補助金は？`, { model, state: store.getState(), screen: screenLabel(model, store.getState()), today }, x => (seen.push(x), false));
      expect(seen.length > 0, w).toBe(!rowNames(a.text).length && [...w].length > 1);
    }
  });
});

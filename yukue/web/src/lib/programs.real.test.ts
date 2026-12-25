import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AIMS, BFORM, INCOME, INDUSTRY, KIDS, KOYO, OFORM, WORK, type MatchLevel } from '../content.ts';
import { cleanJGrants, cleanPrograms } from '../data/load.ts';
import files from '../data/files.json';
import type { JGrant, Program, ProgramRule } from '../types.ts';
import { grantProgram } from './callProgram.ts';
import { confirmNow, cutoffOf, deadlineTime, fitAnswer, groupPrograms, isOver, programsFor, statusWord } from './find.ts';
import { filterJGrants, jgrantPhase } from './jgrants.ts';
import { buildWatchIndex } from './watch.ts';
import { confirmFor, levelText, matchProgram, matchPrograms, misfitOf } from './match.ts';
import { applyLead, applySteps, submitLink } from './apply.ts';
import { PF0, PROFILE_FIELDS, type KindId, type Profile } from './profile.ts';

/**
 * 実際のデータ（yukue/data/programs/curated.json）を、画面と同じ読み込みと照合に通して確かめる。
 * 制度の金額や条件を書きかえたら、ここの期待（設定ごとの段階）も見直す。期待の理由は yukue/docs/programs-sources.md にある。
 */
const file = fileURLToPath(new URL(`../../../data/${files.programs}`, import.meta.url));
const text = readFileSync(file, 'utf8');
const raw = JSON.parse(text) as Program[];
const programs = cleanPrograms(raw) ?? [];
const byId = new Map(programs.map(p => [p.id, p]));
/** YYYY-MM-DD に n 日足す */
const addDays = (ymd: string, n: number): string => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

const pf = (over: Partial<Profile>): Profile => ({
  ...PF0,
  kids: [],
  aims: [],
  ...over
});
const level = (id: string, profile: Profile): MatchLevel | undefined => {
  const p = byId.get(id);
  if (!p) throw new Error(`データにない制度：${id}`);
  return matchProgram(p, profile)?.lv;
};

/** 選択肢のある項目と、その id */
const OPTIONS: Partial<Record<ProgramRule['field'], readonly string[]>> = {
  kids: Object.keys(KIDS),
  koyo: Object.keys(KOYO),
  work: Object.keys(WORK),
  income: Object.keys(INCOME),
  bform: Object.keys(BFORM),
  aims: Object.keys(AIMS),
  industry: Object.keys(INDUSTRY),
  oform: Object.keys(OFORM)
};
/** 制度の対象（aud）にあたる、設定の立場 */
const kindsOf = (p: Program): KindId[] => {
  const out: KindId[] = [];
  if (p.aud.includes('person') || p.aud.includes('family')) out.push('person');
  for (const k of ['biz', 'npo', 'local'] as const) if (p.aud.includes(k)) out.push(k);
  return out;
};

const PERSON_PRESET = pf({
  kind: 'person',
  kids: ['school'],
  work: 'emp',
  koyo: 'yes',
  income: 'b'
});
const PART_TIMER = pf({
  kind: 'person',
  kids: ['pre'],
  work: 'part',
  koyo: 'yes',
  income: 'b'
});
const BIZ_PRESET = pf({
  kind: 'biz',
  bform: 'sole',
  staff: '3',
  years: '2',
  industry: 'shop',
  aims: ['sales', 'wage']
});
const NPO = pf({
  kind: 'npo',
  oform: 'npo',
  staff: '4',
  aims: ['wage', 'sales']
});
const ASSOC = pf({ kind: 'npo', oform: 'assoc', staff: '4', aims: ['sales'] });
const VOL = pf({ kind: 'npo', oform: 'vol', aims: ['sales'] });
const NPO_EMPTY = pf({ kind: 'npo' });

describe('実際の制度データ（programs/curated.json）', () => {
  it('すべての制度が、条件・出典といっしょに読み込める', () => {
    expect(raw.length).toBeGreaterThan(0);
    expect(programs.map(p => p.id)).toEqual(raw.map(p => p.id));
    for (const p of programs) {
      const src = raw.find(x => x.id === p.id);
      expect(p.rules, p.id).toEqual(src?.rules);
      expect(p.criteria, p.id).toEqual(src?.criteria);
      expect(p.confirm, p.id).toEqual(src?.confirm);
      expect(p.sources, p.id).toEqual(src?.sources);
      expect(p.whenNote, p.id).toBe(src?.whenNote);
      expect(p.short, p.id).toEqual(src?.short);
      expect(p.deadline, p.id).toBe(src?.deadline);
      expect(p.cutoffs, p.id).toEqual(src?.cutoffs);
      expect(p.checkedAt, p.id).toBe(src?.checkedAt);
      expect(p.status, p.id).toBe(src?.status);
      expect(p.apply, p.id).toEqual(src?.apply);
      expect(p.aka, p.id).toEqual(src?.aka);
      expect(p.nameNote, p.id).toBe(src?.nameNote);
      expect(p.scene, p.id).toBe(src?.scene);
    }
  });

  it('どんなときに使う制度か（scene）は、どの制度にもあり、「〜とき」で終わる短いことば', () => {
    for (const p of programs) {
      expect(p.scene, p.id).toMatch(/とき(?:（[^（）]+）)?$/);
      expect(p.scene!.length, `${p.id}：${p.scene}`).toBeLessThanOrEqual(45);
      // 金額や期限は、ここには書かない（見直すときに、直し忘れないように）
      expect(p.scene, p.id).not.toMatch(/円|万|％|%|\d+月/);
    }
  });

  it('ほかの呼び方（aka）は、1つの制度だけを指す。似た名前の、ちがう制度は入れずに、名前の説明（nameNote）に書く', () => {
    const key = (s: string): string => s.normalize('NFKC').replace(/\s/g, '').toLowerCase();
    const owner = new Map<string, string>();
    for (const p of programs) {
      for (const a of p.aka ?? []) {
        expect(owner.get(key(a)), `「${a}」が、2つの制度にある`).toBeUndefined();
        owner.set(key(a), p.id);
        // ほかの制度の名前に入っていることばは、この制度の呼び方にしない
        for (const q of programs) expect(key(q.name).includes(key(a)), `「${a}」は ${q.id} の名前に入っている`).toBe(false);
      }
      if (p.nameNote) expect(p.nameNote, p.id).toMatch(/^「[^」]+」.+。$/);
    }
    // 公式ページに「異なる補助金です」とある（yukue/docs/programs-sources.md）。前の名前や呼び方のように書かない
    expect(byId.get('shinmono')?.nameNote).toContain('とは、別の補助金です。');
    expect(byId.get('shinmono')?.aka ?? []).toEqual([]);
  });

  it('どの制度にも、条件・公式の文・出典・確かめた日がある。案内するページは https', () => {
    for (const p of programs) {
      expect(p.rules, p.id).toBeDefined();
      expect(p.criteria?.length, p.id).toBeGreaterThan(0);
      expect(p.sources?.length, p.id).toBeGreaterThan(0);
      expect(p.checkedAt, p.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(p.link.url, p.id).toMatch(/^https:\/\//);
      expect(p.aud.length, p.id).toBeGreaterThan(0);
      if (p.apply) expect(p.apply.url, p.id).toMatch(/^https:\/\//);
    }
    expect(text).not.toContain('サンプル');
  });

  it('一覧の行に出す短い言い方は、どの制度にもあり、元の文に無い数を書かない。行に入る長さ', () => {
    // 数（けたの「,」は外して見る）。「20〜80%」は 20 と 80
    const nums = (s: string): string[] => (s.normalize('NFKC').match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map(x => x.replace(/,/g, ''));
    for (const p of programs) {
      const s = p.short;
      expect(s?.name && s.amt && s.who, p.id).toBeTruthy();
      const full = new Set(nums([p.name, p.amt, p.amtNote, p.who, p.statusText, ...(p.criteria ?? [])].join(' ')));
      for (const [k, v] of Object.entries(s ?? {})) for (const n of nums(v)) expect(full.has(n), `${p.id}：${k}「${v}」の ${n} が、元の文に無い`).toBe(true);
      // 金額は、額の文（amt・amtNote）にある数だけ
      const amt = new Set(nums(`${p.amt} ${p.amtNote}`));
      for (const n of nums(s?.amt ?? '')) expect(amt.has(n), `${p.id}：金額「${s?.amt}」の ${n}`).toBe(true);
      expect(s!.amt!.length, `${p.id}：${s?.amt}`).toBeLessThanOrEqual(17);
      expect(s!.who!.length, `${p.id}：${s?.who}`).toBeLessThanOrEqual(36);
      // 締切の日が無い制度には、「いつ」の短いことば。受付の状態と食いちがわない
      if (p.status === 'always' || p.status === 'soon') {
        expect(s?.when && s.whenText, p.id).toBeTruthy();
        expect(s!.when!.length, `${p.id}：${s?.when}`).toBeLessThanOrEqual(5);
        expect(s!.whenText!.length, `${p.id}：${s?.whenText}`).toBeLessThanOrEqual(14);
        expect(s?.when === '通年', `${p.id}：${s?.when}`).toBe(p.statusText.startsWith('通年'));
        expect(s?.when === 'これから', `${p.id}：${s?.when}`).toBe(p.status === 'soon');
      }
    }
  });

  it('条件は、対象の立場の設定にある項目と、画面の選択肢の値で書かれている', () => {
    for (const p of programs) {
      const fields = new Set(kindsOf(p).flatMap(k => PROFILE_FIELDS[k]));
      for (const r of p.rules ?? []) {
        expect(fields.has(r.field), `${p.id}：${r.field} は対象の立場の設定にない`).toBe(true);
        for (const v of r.anyOf ?? []) expect(OPTIONS[r.field], `${p.id}：${r.field}=${v}`).toContain(v);
        // 設定では分からない条件（anyOf が空）は、「条件しだい」までにとどめるためのもの
        if (r.anyOf?.length === 0) expect(r.otherwise, `${p.id}：${r.field}`).toBe('maybe');
      }
    }
  });

  it('設定が空のうちは、条件のある制度を「対象の可能性が高い」としない', () => {
    for (const kind of ['person', 'biz', 'npo', 'local'] as const) {
      for (const p of programs) {
        const m = matchProgram(p, pf({ kind }));
        const usable = (p.rules ?? []).filter(r => PROFILE_FIELDS[kind].includes(r.field));
        if (usable.length) expect(['maybe', 'no'], `${p.id}（${kind}）`).toContain(m?.lv);
      }
    }
  });

  it('設定ごとの段階（レビューで決めた期待）', () => {
    const cases: [string, Profile, MatchLevel][] = [
      // 業務改善助成金：NPO法人なども対象（労働者の数で判断）。NPO に事業の形はたずねない
      ['gyomu', NPO, 'maybe'],
      ['gyomu', NPO_EMPTY, 'maybe'],
      // 従業員のいない事業場は対象外。設定では「1人以上」を見られないので、事業者も「条件しだい」まで（2回目のレビュー）
      ['gyomu', pf({ kind: 'biz', bform: 'sme', staff: '3', aims: ['wage'] }), 'maybe'],
      ['gyomu', pf({ kind: 'biz', bform: 'sole', staff: '0', aims: ['wage'] }), 'no'],
      ['gyomu', pf({ kind: 'biz', bform: 'sole', aims: ['wage'] }), 'maybe'],
      ['gyomu', pf({ kind: 'biz', bform: 'large', aims: ['wage'] }), 'no'],
      ['gyomu', pf({ kind: 'biz', bform: 'sole' }), 'maybe'],
      // 持続化補助金：一定の要件を満たす NPO 法人は対象、一般社団・任意団体は対象外
      ['jizoku-p', NPO, 'maybe'],
      ['jizoku-p', NPO_EMPTY, 'maybe'],
      ['jizoku-p', ASSOC, 'no'],
      ['jizoku-p', VOL, 'no'],
      ['jizoku-p', pf({ kind: 'npo', oform: 'npo', staff: '25' }), 'no'],
      ['jizoku-tsujo', NPO, 'maybe'],
      ['jizoku-tsujo', ASSOC, 'no'],
      ['jizoku-tsujo', VOL, 'no'],
      // 商業・サービス業は5人以下：6〜20人は「条件しだい」、21人以上は対象外
      [
        'jizoku-p',
        pf({
          kind: 'biz',
          bform: 'sme',
          staff: '10',
          years: '0',
          industry: 'shop'
        }),
        'maybe'
      ],
      [
        'jizoku-p',
        pf({
          kind: 'biz',
          bform: 'sme',
          staff: '6',
          years: '0',
          industry: 'service'
        }),
        'maybe'
      ],
      [
        'jizoku-p',
        pf({
          kind: 'biz',
          bform: 'sme',
          staff: '20',
          years: '0',
          industry: 'make'
        }),
        'maybe'
      ],
      [
        'jizoku-p',
        pf({
          kind: 'biz',
          bform: 'sme',
          staff: '21',
          years: '0',
          industry: 'make'
        }),
        'no'
      ],
      [
        'jizoku-p',
        pf({
          kind: 'biz',
          bform: 'sole',
          staff: '5',
          years: '1',
          industry: 'shop'
        }),
        'high'
      ],
      [
        'jizoku-p',
        pf({
          kind: 'biz',
          bform: 'sole',
          staff: '3',
          years: '2',
          industry: 'shop'
        }),
        'no'
      ],
      ['jizoku-tsujo', BIZ_PRESET, 'high'],
      [
        'jizoku-tsujo',
        pf({
          kind: 'biz',
          bform: 'sole',
          staff: '10',
          industry: 'shop',
          aims: ['sales']
        }),
        'maybe'
      ],
      [
        'jizoku-tsujo',
        pf({
          kind: 'biz',
          bform: 'sole',
          staff: '21',
          industry: 'make',
          aims: ['sales']
        }),
        'no'
      ],
      // 児童扶養手当：ひとり親家庭かは設定で分からないので「条件しだい」まで
      ['jifu', PERSON_PRESET, 'maybe'],
      ['jifu', PART_TIMER, 'maybe'],
      ['jifu', pf({ kind: 'person', kids: ['high'], income: 'a' }), 'maybe'],
      ['jifu', pf({ kind: 'person', kids: ['none'], income: 'a' }), 'no'],
      // 規則で決めきれない制度は「条件しだい」まで（従業員がいるか、公募のテーマ）
      ['kyumin', NPO, 'maybe'],
      ['kyumin', NPO_EMPTY, 'maybe'],
      [
        'jinzai',
        pf({
          kind: 'biz',
          bform: 'sole',
          staff: '0',
          years: '5',
          industry: 'it',
          aims: ['invest']
        }),
        'no'
      ],
      ['jinzai', pf({ kind: 'biz', bform: 'sme', staff: '30' }), 'maybe'],
      ['jinzai', NPO, 'maybe'],
      ['ryouritsu', pf({ kind: 'biz', bform: 'sole', staff: '0' }), 'no'],
      ['ryouritsu', pf({ kind: 'biz', bform: 'large', staff: '500' }), 'maybe'],
      ['ryouritsu', NPO, 'maybe'],
      // 求職者支援：世帯の年収300〜600万円は「条件しだい」、雇用保険に入っている人も「条件しだい」
      ['kyushokusha', PART_TIMER, 'maybe'],
      ['kyushokusha', pf({ kind: 'person', work: 'seek', koyo: 'no', income: 'a' }), 'high'],
      ['kyushokusha', pf({ kind: 'person', work: 'seek', koyo: 'yes', income: 'a' }), 'maybe'],
      ['kyushokusha', pf({ kind: 'person', work: 'seek', koyo: 'no', income: 'b' }), 'maybe'],
      // 2回目のレビュー：NPO法人も対象の公募（デジタル化・AI導入、新事業進出・ものづくり）
      ['it-dx', NPO, 'maybe'],
      ['it-dx', ASSOC, 'maybe'],
      ['it-dx', VOL, 'no'],
      ['it-dx', NPO_EMPTY, 'maybe'],
      [
        'it-dx',
        pf({
          kind: 'biz',
          bform: 'sme',
          staff: '10',
          industry: 'shop',
          aims: ['sales']
        }),
        'high'
      ],
      ['it-dx', pf({ kind: 'biz', bform: 'large' }), 'no'],
      ['shinmono', NPO, 'maybe'],
      ['shinmono', ASSOC, 'no'],
      ['shinmono', VOL, 'no'],
      // 常勤の従業員0人は対象外。設定では「1人以上」を見られないので「条件しだい」まで
      [
        'shinmono',
        pf({
          kind: 'biz',
          bform: 'sole',
          staff: '0',
          years: '5',
          industry: 'make',
          aims: ['invest']
        }),
        'no'
      ],
      [
        'shinmono',
        pf({
          kind: 'biz',
          bform: 'sme',
          staff: '30',
          years: '5',
          industry: 'make',
          aims: ['invest']
        }),
        'high'
      ],
      [
        'shinmono',
        pf({
          kind: 'biz',
          bform: 'sole',
          staff: '1',
          years: '5',
          industry: 'make',
          aims: ['invest']
        }),
        'high'
      ],
      [
        'shinmono',
        pf({
          kind: 'biz',
          bform: 'sme',
          years: '5',
          industry: 'make',
          aims: ['invest']
        }),
        'maybe'
      ],
      ['shinmono', pf({ kind: 'biz', bform: 'large', staff: '400', aims: ['invest'] }), 'maybe'],
      ['career', pf({ kind: 'biz', bform: 'sole', staff: '0', aims: ['hire'] }), 'no'],
      ['career', pf({ kind: 'biz', bform: 'sme', staff: '10', aims: ['hire'] }), 'maybe'],
      // GX：投資額10億円以上などは設定で分からないので「条件しだい」まで（いまの match.ts と同じ）
      [
        'gx-p',
        pf({
          kind: 'biz',
          bform: 'sole',
          staff: '3',
          industry: 'it',
          aims: ['gx']
        }),
        'maybe'
      ],
      [
        'gx-p',
        pf({
          kind: 'biz',
          bform: 'sme',
          staff: '0',
          industry: 'make',
          aims: ['gx']
        }),
        'maybe'
      ],
      ['gx-p', pf({ kind: 'biz', bform: 'sme', industry: 'make', aims: ['sales'] }), 'no'],
      // 高等教育の修学支援：年収の目安を超える世帯は多子世帯の減免だけなので「条件しだい」
      ['koutou-shugaku', pf({ kind: 'person', work: 'student', income: 'd' }), 'maybe'],
      ['koutou-shugaku', pf({ kind: 'person', work: 'student', income: 'c' }), 'maybe'],
      ['koutou-shugaku', pf({ kind: 'person', work: 'student', income: 'a' }), 'high'],
      ['koutou-shugaku', pf({ kind: 'person', work: 'emp', income: 'a' }), 'maybe'],
      // 年金生活者支援給付金：市町村民税非課税と所得の額は設定で分からないので「条件しだい」まで
      ['nenkin-shien', pf({ kind: 'person', work: 'pension', income: 'a' }), 'maybe'],
      ['nenkin-shien', pf({ kind: 'person', work: 'pension', income: 'd' }), 'maybe'],
      // 傷病手当金：パートは勤め先の健康保険に入っているとは限らない
      ['shoubyou', pf({ kind: 'person', work: 'part', koyo: 'no', income: 'a' }), 'maybe'],
      ['shoubyou', pf({ kind: 'person', work: 'emp', koyo: 'yes', income: 'b' }), 'when'],
      // もとから変わらないこと
      ['jidou', PERSON_PRESET, 'high'],
      ['shugaku', PERSON_PRESET, 'later'],
      // 2026年12月3日の見直し：教育訓練給付金は加入期間（3年、初回1年・2年）と、辞めた人は離職から1年以内が条件。
      // 設定の「雇用保険」だけでは分からないので「条件しだい」まで（前は「対象の可能性が高い」）
      ['kunren', PERSON_PRESET, 'maybe'],
      ['kunren', PART_TIMER, 'maybe'],
      ['kunren', pf({ kind: 'person', work: 'seek', koyo: 'yes' }), 'maybe'],
      ['kunren', pf({ kind: 'person', work: 'emp', koyo: 'no' }), 'no'],
      // 基本手当は離職前2年間に被保険者期間12か月以上が条件。「必要なときに使える」にしない（前は「必要なときに使える」）
      ['kihon', PERSON_PRESET, 'maybe'],
      ['kihon', pf({ kind: 'person', work: 'pension', koyo: 'yes' }), 'maybe'],
      ['kihon', pf({ kind: 'person', work: 'emp', koyo: 'no' }), 'no'],
      // 雇用調整助成金は雇用保険の適用事業主（従業員を雇っている）が対象
      ['koyouchousei', BIZ_PRESET, 'when'],
      ['koyouchousei', pf({ kind: 'biz', bform: 'sole', staff: '0' }), 'no'],
      ['koyouchousei', pf({ kind: 'biz', bform: 'sme' }), 'maybe'],
      ['koyouchousei', NPO, 'when'],
      ['koyouchousei', NPO_EMPTY, 'maybe'],
      ['kougaku', PERSON_PRESET, 'when'],
      ['juten', pf({ kind: 'local' }), 'high'],
      ['career', NPO_EMPTY, 'maybe']
    ];
    for (const [id, profile, lv] of cases) expect(level(id, profile), `${id} ${JSON.stringify(profile)}`).toBe(lv);
  });

  it('受付中で締切のある制度は、受付の文に時刻があれば、その時刻を読める（読めない書き方では、その時刻に受付を終えられない。書き方は yukue/docs/programs-sources.md の「毎年の見直しのしかた」）', () => {
    const named = programs.filter(p => p.status === 'open' && p.deadline && /正午|午[前後]|時|\d:\d|必着/.test(p.statusText.normalize('NFKC')));
    for (const p of named) expect(deadlineTime(p), `${p.id}：${p.statusText}`).not.toBe('');
  });

  it('締切より前の手順の期限（cutoffs）は、公式の日付で、締切より後にならない。受付が終わった制度には、締切も期限も書かない', () => {
    for (const p of programs) {
      for (const c of p.cutoffs ?? []) {
        expect(c.date, p.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(c.what.trim(), p.id).not.toBe('');
        expect(p.deadline, p.id).toBeDefined();
        expect(c.date <= (p.deadline ?? ''), p.id).toBe(true);
      }
      // 受付終了（closed）：終わった回の締切・期限は残さない（いつ終わったかは statusText に書く。yukue/docs/programs-sources.md の「毎年の見直しのしかた」）
      if (p.status === 'closed') {
        expect(p.deadline, p.id).toBeUndefined();
        expect(p.cutoffs, p.id).toBeUndefined();
      }
    }
    // 持続化補助金（創業型 第4回・一般型 通常枠 第20回）：事業支援計画書（様式4）の発行依頼は2026年12月4日まで（公募要領 第9版）だった。
    // GX地域共創補助金2026の2次公募とともに締め切られ、次の回は未発表（2026年12月の見直し）。期限は外し、終わった回を状態の文に書く
    const ended: [string, string][] = [
      ['jizoku-p', '第4回の受付は2026年12月15日 17時に終わりました（次の回は未発表）'],
      ['jizoku-tsujo', '第20回の受付は2026年12月15日 17時に終わりました（次の回は未発表）'],
      ['gx-p', '2次公募の受付は2026年12月14日 12時に終わりました（次の回は未発表）']
    ];
    for (const [id, text] of ended) {
      const p = byId.get(id);
      expect(p?.status, id).toBe('closed');
      expect(p?.statusText, id).toBe(text);
      expect(p?.deadline, id).toBeUndefined();
      expect(p?.cutoffs, id).toBeUndefined();
    }
  });

  it('その立場の設定にない項目は、たずねない', () => {
    const cases: [string, Profile, string][] = [
      ['gyomu', NPO_EMPTY, '事業の形'],
      ['jizoku-p', NPO_EMPTY, '事業の形'],
      ['jizoku-p', NPO_EMPTY, '創業からの年数'],
      ['jizoku-tsujo', NPO_EMPTY, '事業の形'],
      ['jizoku-p', pf({ kind: 'biz' }), '団体の形'],
      ['jizoku-tsujo', pf({ kind: 'biz' }), '団体の形'],
      ['it-dx', pf({ kind: 'biz' }), '団体の形'],
      ['it-dx', NPO_EMPTY, '事業の形'],
      ['shinmono', pf({ kind: 'biz' }), '団体の形'],
      ['shinmono', NPO_EMPTY, '事業の形']
    ];
    for (const [id, profile, ask] of cases) {
      const p = byId.get(id);
      expect(p, id).toBeDefined();
      if (p) expect(matchProgram(p, profile)?.ask, `${id}（${profile.kind}）`).not.toContain(ask);
    }
  });
});

describe('実際のデータで、設定とくらべた組（lib/find.ts の groupPrograms）', () => {
  const DAY = '2026-12-17';
  const groups = (p: Profile) => groupPrograms(matchPrograms(programs, p), DAY);
  const inGroup = (p: Profile, g: 'now' | 'cond' | 'when' | 'over') => groups(p)[g].map(x => x.p.id);

  it('子育て中の会社員：求職者支援制度・住居確保給付金・修学支援新制度は、「条件を確かめれば使える」に入らない', () => {
    expect(inGroup(PERSON_PRESET, 'now')).toEqual(['jidou']);
    expect(inGroup(PERSON_PRESET, 'cond')).toEqual(['kunren', 'jifu']);
    // 必要になったときに使う制度 → これから対象になる制度 → いまの設定では合わない見込みの制度
    expect(inGroup(PERSON_PRESET, 'when')).toEqual(['kougaku', 'shussan', 'ikukyu', 'shoubyou', 'jukyo', 'kihon', 'seiho', 'shugaku', 'koutou-shugaku', 'kyushokusha', 'nenkin-shien']);
    const said = groups(PERSON_PRESET).when.filter(x => misfitOf(x.p, x.m)).map(x => [x.p.id, levelText(x.p, x.m), misfitOf(x.p, x.m)]);
    expect(said).toEqual([
      ['koutou-shugaku', 'いまの設定では、合わない見込み', '大学・専門学校などに通う学生が対象'],
      ['kyushokusha', 'いまの設定では、合わない見込み', '仕事を探している人や、収入の少ない働き方の人が対象'],
      ['nenkin-shien', 'いまの設定では、合わない見込み', '老齢基礎年金を受けている65歳以上の人が対象']
    ]);
  });

  it('答えていない項目がある人には、合わない見込みと言わない（求職中の人の求職者支援制度は、条件を確かめれば使える）', () => {
    expect(groups(pf({ kind: 'person' })).when.some(x => misfitOf(x.p, x.m))).toBe(false);
    expect(inGroup(pf({ kind: 'person', work: 'seek', koyo: 'yes' }), 'cond')).toContain('kyushokusha');
  });

  it('いつ使うかの書かれた制度は、対象外でなければ、いつも「必要なとき・これから」', () => {
    for (const p of [PERSON_PRESET, PART_TIMER, BIZ_PRESET, NPO, ASSOC, VOL, NPO_EMPTY, pf({ kind: 'person' }), pf({ kind: 'biz' })])
      expect((['now', 'cond'] as const).flatMap(g => groups(p)[g]).filter(x => x.p.whenNote).map(x => x.p.id)).toEqual([]);
  });

  it('NPO法人：受付が終わった制度を、帯の数に入れない', () => {
    expect(inGroup(NPO, 'over')).toEqual(['jizoku-p', 'gyomu', 'jizoku-tsujo']);
    expect(fitAnswer(groups(NPO))).toMatchObject({ text: '条件を確かめれば使える制度は、', n: 6, rest: '必要なときに使える制度は、ほかに1件です。' });
  });
});

describe('実際のデータで、すべての制度の並べ方（lib/find.ts の programsFor）', () => {
  // きょうは、データの中の日付（いちばん新しい「公式ページで確かめた日」）。どの日付で走らせても、同じ結果になる
  const today = programs.map(p => p.checkedAt ?? '').sort().pop() ?? '';
  /** まだ申請を受け付けていて締切がある（受付が終わっていない・先の手順の期限を過ぎていない）ものの、動くべき日 */
  const actBy = (p: Program): string | null => (isOver(p, today) || cutoffOf(p, today).passed || !p.deadline ? null : (cutoffOf(p, today).next?.date ?? p.deadline));

  it('受付中で締切のある制度が先頭で、動くべき日の近い順。受付が終わった制度は最後', () => {
    expect(today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // データの日に、受付中で締切のある制度が1つも無いと、先頭の並びを何も見ない。そのときは、実際の制度を1つ写し、受付中で、締切が
    // データの日の30日あと（手順の期限なし）のものとして足した並びで見る
    const first = programs[0];
    if (!first) throw new Error('制度が、データに1つもありません');
    const { cutoffs: _cut, ...base } = first;
    const progs: Program[] = programs.some(p => actBy(p) !== null) ? programs : [...programs, { ...base, id: `syn:${first.id}`, name: `確かめ用：${first.name}`, status: 'open', deadline: addDays(today, 30) }];
    const list = programsFor(progs, 'all', today);
    expect(list.map(p => p.id).sort()).toEqual(progs.map(p => p.id).sort());
    const open = progs.filter(p => actBy(p) !== null);
    // 受付中で締切のある制度が、先頭から、その数だけ並ぶ
    expect(open.length).toBeGreaterThan(0);
    expect(list.slice(0, open.length).map(p => p.id).sort()).toEqual(open.map(p => p.id).sort());
    const dates = list.slice(0, open.length).map(p => actBy(p) ?? '');
    expect(dates).toEqual([...dates].sort());
    const over = progs.filter(p => isOver(p, today));
    expect(list.slice(list.length - over.length).every(p => isOver(p, today))).toBe(true);
  });

  it('立場でえらんでも、同じ決まりで並ぶ（その立場の制度だけ）', () => {
    for (const aud of ['family', 'person', 'biz', 'npo', 'local'] as const) {
      const list = programsFor(programs, aud, today);
      expect(list.map(p => p.id), aud).toEqual(programsFor(programs, 'all', today).filter(p => p.aud.includes(aud)).map(p => p.id));
    }
  });
});

describe('実際のデータで、Jグランツの補助金と、人が確かめた制度の結び（lib/callProgram.ts の grantProgram）', () => {
  const jgFile = fileURLToPath(new URL(`../../../data/${files.jgrants}`, import.meta.url));
  const jgrants = cleanJGrants(JSON.parse(readFileSync(jgFile, 'utf8')))?.items ?? [];
  /** 制度のデータ（公式のページ・もとにしたページ）に書かれている、Jグランツの補助金のページ（と公開APIの1件）のID */
  const pagesOf = (p: Program): string[] =>
    [p.link, ...(p.sources ?? [])]
      .map(l => /^https:\/\/(?:www\.jgrants-portal\.go\.jp\/subsidy|api\.jgrants-portal\.go\.jp\/exp\/v\d+\/public\/subsidies\/id)\/(\w+)$/.exec(l.url)?.[1] ?? '')
      .filter(Boolean);

  /**
   * 制度と結んだ補助金が、収集の一覧（programs/jgrants.json）に1つも無いときに作るもの。公募が締め切られると、その補助金は一覧から外れる
   * （2026年12月17日の収集では、制度が指す持続化補助金＜創業型＞とGX地域共創補助金の公募が、どちらも外れた）。結ぶ決まりと札の決まりは、
   * データの日によらず見たいので、手順の期限のある実際の制度を写し、公式のページを作った補助金（番号は「syn」で始まる英数字）の
   * Jグランツのページにして、締切を、手順の期限の11日あと（補助金の受付の終わりと同じ日）にする。手順の期限のある制度が無ければ
   * （公募の回が終わると、制度のデータから期限が外れる）、はじめの制度に期限を1つ書き足して写す（期限の日は、制度を確かめた日のうち、いちばん新しい日）
   */
  const tiedCase = (): { programs: Program[]; jgrants: JGrant[] } => {
    const base = programs.find(p => p.cutoffs?.length && p.deadline) ?? programs[0];
    if (!base) throw new Error('制度が、データに1つもありません');
    const day = programs.map(p => p.checkedAt ?? '').sort().pop() ?? '';
    expect(day, '制度を確かめた日').toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const cut = base.cutoffs?.[0] ?? { date: day, what: '先に済ませる手順' };
    const id = `syn${base.id.replace(/[^A-Za-z0-9]/g, '')}`;
    const url = `https://www.jgrants-portal.go.jp/subsidy/${id}`;
    const deadline = addDays(cut.date, 11);
    const prog: Program = { ...base, id: `syn:${base.id}`, name: `確かめ用：${base.name}`, status: 'open', deadline, cutoffs: [cut], link: { ...base.link, url }, sources: [] };
    const grant: JGrant = { id, title: '確かめ用の公募 第1回受付締切', area: '全国', maxAmount: null, start: addDays(cut.date, -30), end: deadline, employees: null, url };
    expect(jgrants.some(g => g.id === id), id).toBe(false);
    return { programs: [...programs, prog], jgrants: [...jgrants, grant] };
  };
  const srcOf = (list: JGrant[], progs: Program[]) => ({ watchIndex: buildWatchIndex({ updates: [], jgrants: list, jgrantsAt: '', updatesAt: '', programs: progs }), programs: progs });

  it('結ぶのは、制度のデータが、その補助金のページを書いていて、締切が同じ日のものだけ', () => {
    // 補助金ごとに、結んだ制度が決まりどおりかを確かめ、結んだ数を返す
    const tiedIn = (list: JGrant[], progs: Program[]): number => {
      const s = srcOf(list, progs);
      let tied = 0;
      for (const g of list) {
        const prog = grantProgram(g, s);
        const want = progs.find(p => pagesOf(p).includes(g.id) && !!g.end && p.deadline === g.end) ?? null;
        expect(prog?.id ?? null, g.id).toBe(want?.id ?? null);
        if (want) tied++;
      }
      return tied;
    };
    let tied = tiedIn(jgrants, programs);
    if (!tied) {
      const t = tiedCase();
      tied = tiedIn(t.jgrants, t.programs);
    }
    // 少なくとも1つは結んでいる（結ぶものが無いまま通ると、このテストは何も見ていない）
    expect(tied).toBeGreaterThan(0);
  });

  it('結んだ補助金は、制度の手順の期限の次の日から札が「依頼済みの人だけ」になる。一覧と数には、Jグランツの締切まで入れたまま（AIのサーバーと同じ数え方）', () => {
    // 結んだ補助金の手順の期限ごとに確かめ、確かめた数を返す
    const heldIn = (list: JGrant[], progs: Program[]): number => {
      const s = srcOf(list, progs);
      let seen = 0;
      for (const g of list) {
        const prog = grantProgram(g, s);
        if (!prog?.cutoffs?.length || !g.end) continue;
        for (const c of prog.cutoffs) {
          const next = addDays(c.date, 1);
          if (next > g.end) continue;
          expect(jgrantPhase(g, c.date, prog), `${g.id} ${c.date}`).not.toBe('held');
          expect(jgrantPhase(g, next, prog), `${g.id} ${next}`).toBe('held');
          expect(statusWord(prog, next)).toBe('依頼済みの人だけ');
          expect(filterJGrants(list, { query: '', area: '' }, next).some(x => x.id === g.id)).toBe(true);
          seen++;
        }
      }
      return seen;
    };
    let seen = heldIn(jgrants, programs);
    if (!seen) {
      const t = tiedCase();
      seen = heldIn(t.jgrants, t.programs);
    }
    // 少なくとも1つの期限を見ている
    expect(seen).toBeGreaterThan(0);
  });
});

describe('実際のデータで：自分で確かめることと、申請の準備の段階', () => {
  it('ものづくり補助金：従業員3名の事業者には「常勤の従業員が1人以上いるか」と「NPO法人なら…」を出さない（設定がまだなら出す）', () => {
    const p = byId.get('shinmono');
    if (!p) throw new Error('shinmono');
    const biz = confirmFor(p, pf({ kind: 'biz', bform: 'sole', industry: 'shop', staff: '3', years: '2', aims: ['sales'] }));
    expect(biz).not.toContain('常勤の従業員が1人以上いるか');
    expect(biz.some(c => c.startsWith('NPO法人'))).toBe(false);
    expect(biz.length).toBeGreaterThan(0);
    expect(confirmFor(p, PF0)).toEqual([...new Set(p.confirm ?? [])]);
    // 団体（NPO法人）には、NPO法人に向けた文を出す
    expect(confirmFor(p, pf({ kind: 'npo', oform: 'npo', staff: '3' })).some(c => c.startsWith('NPO法人'))).toBe(true);
  });

  it('どの制度でも、除くのは、ほかの立場に向けた文と、従業員の数だけを聞く文だけ', () => {
    for (const p of programs) {
      const all = [...new Set(p.confirm ?? [])];
      for (const k of ['person', 'biz', 'npo', 'local'] as KindId[]) {
        const left = confirmFor(p, pf({ kind: k, staff: '3' }));
        for (const c of all.filter(x => !left.includes(x))) expect(c).toMatch(/^NPO法人[^、]*?(?:なら|は)、|^(?:[^、]+なら、)?(?:常勤の|常時使用する)?従業員が\d+人(?:以上|以下)(?:いる)?か$/);
      }
    }
  });

  it('締切を過ぎたら、締切の日までに出せるかを聞く文だけが無くなる（デジタル化・AI導入補助金と、ものづくり補助金）', () => {
    const gone = (p: Program, today: string): string[] => (p.confirm ?? []).filter(c => !confirmNow(p, PF0, today).includes(c));
    const dated = programs.filter(p => p.deadline);
    expect(dated.length).toBeGreaterThan(0);
    for (const p of dated) {
      expect(gone(p, p.deadline!), p.id).toEqual([]);
      const past = gone(p, addDays(p.deadline!, 1));
      expect(gone({ ...p, timeUp: true }, p.deadline!), p.id).toEqual(past);
      for (const c of past) expect(c).toMatch(/^\d{4}年\d+月\d+日(?:\d+時)?までに/);
    }
    // いつかの回が入れかわって、日付のある文が無くなったら、この2行は外す
    const both = ['it-dx', 'shinmono'].map(id => byId.get(id)).filter((p): p is Program => !!p?.deadline);
    for (const p of both) expect(gone(p, addDays(p.deadline!, 1)), p.id).toHaveLength(1);
    // 日付のある条件（開業日の範囲）は、受付が終わっても残る
    for (const p of programs.filter(x => !x.deadline)) expect(gone(p, '2030-01-01'), p.id).toEqual([]);
  });

  it('申請の準備：下書きのひな形がない制度は「下書き」の段階を持たず、リードも下書きを言わない', () => {
    const ready = programs.filter(p => p.apply);
    expect(ready.length).toBeGreaterThan(0);
    for (const p of ready) {
      const ap = p.apply;
      if (!ap) continue;
      expect(applySteps(ap).includes(2)).toBe(!!ap.draft);
      expect(applyLead(ap).includes('下書き')).toBe(!!ap.draft);
      expect(applySteps(ap)[0]).toBe(0);
      expect(applySteps(ap).at(-1)).toBe(3);
      // 受付が終わった回には、ひな形があっても「下書き」の段階を出さず、リードも下書きを言わない（無い下書きを約束しない）
      expect(applySteps(ap, true), p.id).not.toContain(2);
      expect(applyLead(ap, true), p.id).not.toContain('下書き');
    }
    // ひな形のある制度で確かめている（無いまま通ると、上の2行は何も見ていない）
    expect(ready.some(p => p.apply?.draft)).toBe(true);
  });

  it('申請の準備：リードが「公式ページ」と言うのは、提出の段階にそのページを開くボタンを出す制度だけ（受付が終わった制度では言わない）', () => {
    // 受付が終わった制度（データの状態が「受付終了」）。どの日に見ても終わっている
    const closed = programs.filter(p => p.apply && p.status === 'closed');
    expect(closed.map(p => p.id)).toContain('gyomu');
    for (const day of ['2026-12-05', '2026-12-16', '2027-02-01']) {
      for (const p of programs) {
        const ap = p.apply;
        if (!ap) continue;
        const over = isOver(p, day);
        // 下書きのひな形がある制度のリードは、提出先のことを言わない（「対象の確認から下書きまで」）
        if (ap.draft) expect(applyLead(ap, over), p.id).not.toContain('公式ページ');
        else expect(applyLead(ap, over).includes('公式ページ'), `${p.id} ${day}`).toBe(submitLink(ap, over));
        if (p.status === 'closed') expect(applyLead(ap, over), p.id).not.toContain('公式ページ');
      }
    }
    const gyomu = byId.get('gyomu');
    if (gyomu?.apply) expect(applyLead(gyomu.apply, isOver(gyomu, '2026-12-05'))).toBe('対象の確認と、そろえるものの一覧を手伝い、提出先をご案内します。提出は、ご本人が行います。');
  });
});

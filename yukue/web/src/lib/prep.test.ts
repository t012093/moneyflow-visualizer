import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import files from '../data/files.json';
import { cleanPrograms } from '../data/load.ts';
import { program } from '../test/fixtures.ts';
import type { Program } from '../types.ts';
import { cleanAppRecords, newAppRecord, type AppRecord } from './apply.ts';
import { applyPreset, cleanProfile, type Profile } from './profile.ts';
import { checkKey, needFor, needName, prepCount, prepForm, prepNextText, prepOf, prepProgress, progAct, tsu, waitCond, waitWords } from './prep.ts';
import { buildWatchIndex, cleanCondition, hitsOf, isSavable, readCond } from './watch.ts';

const real = cleanPrograms(JSON.parse(readFileSync(fileURLToPath(new URL(`../../../data/${files.programs}`, import.meta.url)), 'utf8'))) ?? [];
const byId = (id: string): Program => real.find(p => p.id === id)!;
const TODAY = '2026-12-23';
const PF0 = cleanProfile(null);
const pf = (over: Partial<Profile>): Profile => ({ ...PF0, ...over });
const rec = (over: Partial<AppRecord> = {}): AppRecord => ({ ...newAppRecord(), ...over });
const names = (list: readonly { name: string }[]): string[] => list.map(x => x.name);

describe('書類が、だれのためのものか（名前のかっこ書きから）', () => {
  it('データのすべての書類を、人が読んで分けたものと同じに分ける', () => {
    const got: Record<string, string[]> = { corp: [], sole: [], some: [], all: [] };
    for (const p of real) for (const n of p.apply?.needs ?? []) got[needFor(n)]!.push(`${p.id}/${n.id}`);
    expect(got.corp).toEqual(['it-dx/touki', 'it-dx/zaimu', 'jfc-sogyo/touki']);
    expect(got.sole).toEqual(['it-dx/honnin', 'it-dx/shinkoku']);
    expect(got.some).toEqual([
      'jidou/hoken',
      'jidou/shotoku',
      'jidou/kakunin',
      'shugaku/kokuseki',
      'jizoku-p/keikaku',
      'gyomu/moushide',
      'shussan/goui',
      'ikukyu/shusshogo',
      'it-dx/chingin',
      'shinmono/kinyu',
      'shinmono/chingin',
      'jfc-sogyo/shinkoku',
      'jfc-sogyo/mitsumori',
      'jfc-sogyo/kyoka'
    ]);
    // 「…（個人）か、…（法人）」は、どちらの人にも要る
    expect(got.all).toEqual(expect.arrayContaining(['jizoku-p/touki', 'jizoku-p/kessan', 'kunren/bank', 'jfc-sogyo/sogyokeikaku']));
  });

  it('名前は、その人に要る言い方だけに。事業の形が分からなければ、そのまま', () => {
    const two = '開業届の写し（個人）か、現在事項全部証明書・履歴事項全部証明書（法人）';
    expect(needName(two, 'sole')).toBe('開業届の写し');
    expect(needName(two, 'corp')).toBe('現在事項全部証明書・履歴事項全部証明書');
    expect(needName(two, null)).toBe(two);
    expect(needName('履歴事項全部証明書（法人）', 'corp')).toBe('履歴事項全部証明書');
    expect(needName('運転免許証・運転経歴証明書か住民票（個人事業主）', 'sole')).toBe('運転免許証・運転経歴証明書か住民票');
    // ほかのかっこ書きは残す
    expect(needName('事業支援計画書（様式4）', 'corp')).toBe('事業支援計画書（様式4）');
  });

  it('事業の形：個人事業主・法人（NPO法人、一般社団・財団法人も）。任意団体・個人・まだ入れていない人は分けない', () => {
    expect(prepForm(pf({ kind: 'biz', bform: 'sole' }))).toBe('sole');
    expect(prepForm(pf({ kind: 'biz', bform: 'sme' }))).toBe('corp');
    expect(prepForm(pf({ kind: 'biz', bform: 'large' }))).toBe('corp');
    expect(prepForm(pf({ kind: 'npo', oform: 'npo' }))).toBe('corp');
    expect(prepForm(pf({ kind: 'npo', oform: 'assoc' }))).toBe('corp');
    for (const x of [PF0, pf({ kind: 'biz' }), pf({ kind: 'npo' }), pf({ kind: 'npo', oform: 'vol' }), pf({ kind: 'person' }), pf({ kind: 'local' })]) expect(prepForm(x)).toBeNull();
  });
});

describe('申請の準備の中身（prepOf）', () => {
  const sole = applyPreset('biz', PF0);

  it('個人事業主：法人だけの書類は出さずに数え、あてはまる人だけの書類は分ける', () => {
    const x = prepOf(byId('it-dx'), sole, undefined, TODAY);
    expect(x.form).toBe('sole');
    expect(names(x.needs)).toEqual(['GビズIDプライムのアカウント', 'SECURITY ACTIONの宣言済アカウントID', '納税証明書（「その1」か「その2」）', '運転免許証・運転経歴証明書か住民票', '直近の確定申告書の控えと、青色申告決算書か収支内訳書']);
    expect(names(x.some)).toEqual(['賃金状況報告シート（補助率3分の2を受ける場合だけ）']);
    expect(names(x.other)).toEqual(['履歴事項全部証明書（法人）', '直近の貸借対照表と損益計算書（法人）']);
    // 買うもの（ソフトウェアやクラウドか）・登録されたツールか・期限・GビズID。NPO法人に向けた文は出さない
    expect(x.checks.length).toBe(4);
    expect(x.checks[0]?.name).toContain('レジやパソコンなどの機器は、この通常枠の対象の費用に入っていません');
    expect(x.checks.some(c => c.name.includes('NPO法人'))).toBe(false);
    expect(x.checks.every(c => c.key === checkKey(c.name))).toBe(true);
    expect(x.next).toMatchObject({ at: 'check' });
  });

  it('事業の形が分からなければ、どちらの書類も、名前のまま「あてはまる人だけ」に（ぜんぶ終わらない、にしない）', () => {
    const x = prepOf(byId('it-dx'), pf({ kind: 'biz' }), undefined, TODAY);
    expect(names(x.needs)).toEqual(['GビズIDプライムのアカウント', 'SECURITY ACTIONの宣言済アカウントID', '納税証明書（「その1」か「その2」）']);
    expect(names(x.some)).toEqual(expect.arrayContaining(['履歴事項全部証明書（法人）', '運転免許証・運転経歴証明書か住民票（個人事業主）']));
    expect(x.other).toEqual([]);
  });

  it('次にすること：確かめること → 書類 → 提出。はじめから見て、まだのもの', () => {
    const p = byId('it-dx');
    const all = prepOf(p, sole, undefined, TODAY);
    const checks = Object.fromEntries(all.checks.map(c => [c.key, true]));
    expect(prepOf(p, sole, rec({ checks: { [all.checks[0]!.key]: true } }), TODAY).next).toEqual({ at: 'check', item: { ...all.checks[1]!, on: false } });
    const papers = prepOf(p, sole, rec({ checks: { ...checks, gbiz: true, secact: true, honnin: true } }), TODAY);
    expect(papers.checked).toBe(4);
    expect(papers.ready).toBe(3);
    expect(papers.next).toMatchObject({ at: 'need', item: { key: 'nouzei' } });
    expect(prepNextText(papers.next)).toBe('次の書類は、納税証明書です。');
    const done = Object.fromEntries(all.needs.map(n => [n.key, true]));
    expect(prepOf(p, sole, rec({ checks: { ...checks, ...done } }), TODAY).next).toEqual({ at: 'submit' });
    // あてはまる人だけの書類は、終わったかどうかに数えない
    expect(prepNextText({ at: 'submit' })).toBe('ぜんぶ終わりました。あとは、提出するだけです。');
    // 提出した・受付が終わったときは、次にすることは無い
    expect(prepOf(p, sole, rec({ done: '2026-12-14' }), TODAY).next).toBeNull();
    expect(prepOf(byId('jizoku-p'), sole, undefined, TODAY).next).toBeNull();
    expect(prepNextText(null)).toBe('');
  });

  it('下書きのひな形がある制度は、書類のあとに下書き。どの欄も書き終えたら、次は提出', () => {
    const p = program({ id: 'd', confirm: [], apply: { where: '', whereNote: '', url: '', needs: [], draft: { q1: '', q1ph: '', q2: '', q2ph: '', parts: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] } } });
    expect(prepOf(p, PF0, undefined, TODAY).next).toEqual({ at: 'draft', holes: 0 });
    expect(prepOf(p, PF0, rec({ draft: { a: '文', b: '文' } }), TODAY).next).toEqual({ at: 'submit' });
    // 書き足すところ：【要記入】と、空の欄。マイページの行の文も、「ぜんぶ終わりました」とは言わない
    const next = (draft: Record<string, string>) => prepNextText(prepOf(p, PF0, rec({ draft }), TODAY).next);
    expect(next({ a: '文' })).toBe('下書きに、書き足すところが1か所あります。');
    expect(next({ a: '【要記入：あ】と【要記入：い】', b: '\n ' })).toBe('下書きに、書き足すところが3か所あります。');
    expect(next({ a: '', b: '' })).toBe('下書きに、書き足すところが2か所あります。');
    expect(next({})).toBe('次は、下書きを作ります。');
  });

  it('締切を過ぎたら、締切の日までに出せるかは、もう確かめない（数にも入れない）。付けた印は、記録に残る', () => {
    const p = { ...byId('it-dx'), confirm: ['会社の名簿があるか', '2027年1月7日17時までに交付申請を出せるか'], deadline: '2027-01-07' };
    const checks = Object.fromEntries(p.confirm.map(c => [checkKey(c), true]));
    expect(prepOf(p, sole, rec({ checks }), '2027-01-07')).toMatchObject({ checked: 2, checks: [{ name: p.confirm[0] }, { name: p.confirm[1] }] });
    const over = prepOf(p, sole, rec({ checks }), '2027-01-08');
    expect(names(over.checks)).toEqual([p.confirm[0]]);
    expect(over.checked).toBe(1);
  });

  it('確かめることの印は、文で覚える。読み込み直しても残り、文が変われば外れる。前からの記録（書類の印だけ）も、そのまま使える', () => {
    const p = byId('it-dx');
    const c = prepOf(p, sole, undefined, TODAY).checks[0]!;
    const saved = JSON.parse(JSON.stringify({ 'it-dx': rec({ step: 1, checks: { gbiz: true, [c.key]: true } }) })) as unknown;
    const back = cleanAppRecords(saved)['it-dx']!;
    expect(prepOf(p, sole, back, TODAY)).toMatchObject({ checked: 1, ready: 1 });
    const changed = { ...p, confirm: p.confirm!.map(t => (t === c.name ? `${t}（変わった）` : t)) };
    expect(prepOf(changed, sole, back, TODAY)).toMatchObject({ checked: 0, ready: 1 });
    const old = cleanAppRecords({ 'it-dx': { step: 1, checks: { gbiz: true }, q1: '', q2: '', draft: {}, done: '' } })['it-dx'];
    expect(prepOf(p, sole, old, TODAY)).toMatchObject({ checked: 0, ready: 1 });
  });
});

describe('進みぐあいのことば', () => {
  it('ものの数：9つまでは「つ」、10からは「個」', () => {
    expect([1, 9, 10, 12].map(tsu)).toEqual(['1つ', '9つ', '10個', '12個']);
  });

  it('見出しの下', () => {
    expect([prepCount(0, 4), prepCount(2, 4), prepCount(4, 4), prepCount(1, 1), prepCount(0, 1)]).toEqual(['4つあります', '4つのうち2つ', '4つとも、すみました', 'すみました', '1つあります']);
  });

  it('行の中：書類があれば書類、無ければ確かめること。どちらも無ければ出さない', () => {
    const list = (n: number): never[] => Array.from({ length: n }) as never[];
    expect(prepProgress({ checks: list(3), needs: list(4), checked: 3, ready: 2 })).toEqual({ done: 2, all: 4, text: '書類は、4つのうち2つそろいました。' });
    expect(prepProgress({ checks: [], needs: list(7), checked: 0, ready: 0 })?.text).toBe('書類は、7つあります。');
    expect(prepProgress({ checks: [], needs: list(7), checked: 0, ready: 7 })?.text).toBe('書類は、そろいました。');
    expect(prepProgress({ checks: list(3), needs: [], checked: 1, ready: 0 })).toEqual({ done: 1, all: 3, text: '確かめることは、3つのうち1つすみました。' });
    expect(prepProgress({ checks: [], needs: [], checked: 0, ready: 0 })).toBeNull();
  });
});

describe('制度の行の、いちばん右のボタン（progAct）', () => {
  const open = byId('it-dx');
  it('塗りのボタンは、申請へ進むときだけ', () => {
    expect(progAct(open, undefined, TODAY, { lv: 'high' })).toEqual({ do: 'open', label: '申請の準備をする', fill: true });
    expect(progAct(open, undefined, TODAY, { chosen: true, lv: 'maybe' })).toEqual({ do: 'open', label: '申請の準備をする', fill: true });
    expect(progAct(open, rec(), TODAY, { lv: 'maybe' })).toEqual({ do: 'open', label: '準備を続ける', fill: true });
    for (const lv of ['maybe', 'when', 'later', 'no'] as const) expect(progAct(open, undefined, TODAY, { lv })).toEqual({ do: 'look', label: '条件を確かめる', fill: false });
    // 設定がまだ：合うかどうかは言わない
    expect(progAct(open, undefined, TODAY)).toEqual({ do: 'open', label: '申請の準備をする', fill: false });
  });

  it('提出した・受付が終わった・準備の中身が無い・依頼済みの人だけ', () => {
    expect(progAct(open, rec({ done: '2026-12-14' }), TODAY).label).toBe('記録を見る');
    expect(progAct(byId('gx-p'), undefined, TODAY)).toEqual({ do: 'wait', label: '次の回を待つ', fill: false });
    expect(progAct(byId('gx-p'), rec(), TODAY)).toEqual({ do: 'open', label: '記録を見る', fill: false });
    // 締切を過ぎたものは、データがまだ受付中でも、次の回
    expect(progAct(open, undefined, '2027-01-08').do).toBe('wait');
    expect(progAct(byId('kyumin'), undefined, TODAY)).toEqual({ do: 'site', label: '公式ページを開く', fill: false });
    const cut = { ...open, cutoffs: [{ date: '2026-12-20', what: '書類の発行依頼' }] };
    expect(progAct(cut, undefined, TODAY, { lv: 'high' })).toEqual({ do: 'open', label: '申請の準備をする（依頼済みの人）', fill: false });
  });
});

describe('「次の回を待つ」で待ち受けに入れることば', () => {
  const index = buildWatchIndex({ updates: [], jgrants: [], jgrantsAt: '', updatesAt: '', programs: real });
  it('回のある制度（補助金・助成金）のことばは、待ち受けとして保存でき、受付中のその制度に合う（受付が終わったものは、次の回が出るまで合わない）', () => {
    const rounds = real.filter(p => /補助金|助成金/.test(p.name));
    expect(rounds.length).toBeGreaterThan(8);
    for (const p of rounds) {
      for (const pref of ['', '東京都']) {
        const c = waitCond(p, pref);
        expect(isSavable(c), p.name).toBe(true);
        expect(cleanCondition(c), p.name).toEqual(c);
        // 待つのは名前で。マイページの立場は入れない（入れると、だれ向けかの書かれていない公募が後ろに回り、制度がかわれば外れる）
        expect(c.aud, p.name).toEqual(readCond(c.q).aud);
        expect(c.area, p.name).toEqual([pref ? '東京都（マイページから）' : '全国']);
      }
      expect(hitsOf(readCond(waitWords(p)), index, TODAY, () => '').some(h => h.c.id === p.id), p.name).toBe(p.status !== 'closed' && !(p.deadline && p.deadline < TODAY));
    }
  });

  it('コースと回の名前は外す。同じ補助金の、別のコースは、同じ待ち受けになる', () => {
    expect(waitWords(byId('jizoku-p'))).toBe('持続化補助金');
    expect(waitWords(byId('jizoku-tsujo'))).toBe('持続化補助金');
    expect(waitWords(program({ id: 'x', name: 'ある補助金（第2回）' }))).toBe('ある補助金');
    expect(waitWords(byId('shugaku'))).toBe('高等学校等就学支援金');
  });
});

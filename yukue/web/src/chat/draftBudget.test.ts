import { describe, expect, it } from 'vitest';
import { fyLabel } from '../lib/dates.ts';
import { appData, makeModel, matter, update } from '../test/fixtures.ts';
import { ctxOf, data, model, open } from '../test/realData.ts';
import type { Matter } from '../types.ts';
import { DRAFT_NAMES, draftBudget } from './draftBudget.ts';
import { localAnswer } from './local.ts';

/** まだ始まっていない年度の予算の額：政府案が決まる前・決まったあと・成立したあと */
const DAY = '2026-12-31';
const STEPS = ['概算要求', '政府案', '国会審議', '成立', '執行', '決算'];
const EVENTS: Matter['events'] = [
  { date: '2026-07-30', at: 0, text: '概算要求の基本的な方針を閣議了解' },
  { date: '2026-09-04', at: 0, text: '各府省の概算要求の額（143.1兆円）を、財務省が公表' },
  { date: '2026-12-25', at: 1, text: '政府案を閣議決定（総額は151兆6,587億円）' },
  { date: '2027-03-30', at: 3, text: '政府案どおり成立' }
];
const paper = update({
  id: 'curated:fy27',
  type: 'budget',
  theme: 'whole',
  date: '2026-12-25',
  sourceId: 'curated',
  title: '令和9年度予算の政府案を閣議決定',
  links: [{ name: '財務省 令和9年度予算の政府案', url: 'https://www.mof.go.jp/a.html' }],
  changes: [
    {
      name: '2027年度の国の予算',
      from: '122.3兆円',
      to: '151.7兆円',
      more: [
        { k: '使うお金', list: [{ name: '防衛', v: '9.0兆円 → 13.3兆円' }] },
        { k: '入るお金', list: [{ name: '税金', v: '83.7兆円 → 99.8兆円' }] }
      ],
      checked: '2026-12-31'
    }
  ]
});
/** 案件の段階が cur まで進んだ日 on の、答え */
const reply = (q: string, cur: number, on = DAY, checked = on) => {
  const events = EVENTS.filter(e => e.at <= cur);
  const amount = cur ? '総額 151兆6,587億円' : '概算要求 143.1兆円';
  const m = matter({ id: 'm:r9', title: '令和9年度予算', steps: STEPS, cur, events, amount, updateIds: cur ? [paper.id] : [], updatedAt: events.at(-1)!.date });
  const at = `${checked}T04:30:00+09:00`;
  return localAnswer(q, { ...ctxOf(open(), on), model: makeModel(appData({ updates: { generatedAt: at, items: cur ? [paper] : [] }, matters: { generatedAt: at, items: [m] } })) });
};
const head = (q: string, cur: number, on?: string, checked?: string): string => reply(q, cur, on, checked).text.split('\n')[0]!;
const HERE = '下の額は、令和8年度の当初予算です。';

describe('来年度の予算の額', () => {
  it('政府案が決まる前は、まだ入っていないことと、概算要求の額', () => {
    const a = reply('来年度の予算はいくら？', 0);
    expect(a.text.split('\n')[0]).toBe(`来年度（令和9年度）の予算は、まだこのサイトに入っていません。${HERE}`);
    expect(a.text.split('\n').at(-1)).toBe('令和9年度予算の概算要求（各府省の見積もり）は、143.1兆円です。');
    expect(head('来年度の防衛費は？', 0)).toBe(`来年度（令和9年度）の予算は、まだこのサイトに入っていません。${HERE}`);
    expect(head('概算要求はいくら？', 0)).toBe('令和9年度予算の概算要求は、143.1兆円です。');
  });
  it('「いつ成立した？」：成立の前は（国会で審議中でも）、まだだと言う。「いつから？」：人が書いた動きが無くても、いつからいつまでの予算か', () => {
    for (const cur of [0, 1, 2]) expect(head('来年度の予算はいつ成立した？', cur, cur < 2 ? DAY : '2027-02-10'), String(cur)).toBe('まだ成立していません。');
    const passed = reply('2027年度の予算はいつ成立した？', 3, '2027-04-10').text;
    expect(passed).toContain('政府案どおり成立');
    expect(passed).not.toMatch(/まだ成立していません|載せていません/);
    expect(head('来年度の予算はいつから？', 0)).toBe('来年度（令和9年度）の予算は、2027年4月1日（木）から、2028年3月31日（金）までの分です。');
    expect(head('来年度の予算はいつから？', 1)).not.toContain('までの分です');
  });
  it('政府案が決まったら、その総額と日を先に。概算要求の額は、もう言わない。中身を開くボタンと、もとの資料も', () => {
    const a = reply('来年度の予算はいくら？', 1);
    expect(a.text.split('\n')[0]).toBe(`来年度（令和9年度）の予算の政府案は、総額151兆6,587億円です（12月25日（金）に閣議決定）。国会で可決されると、決まります。${HERE}`);
    expect(a.text).not.toContain('概算要求');
    expect(a.actions?.[0]).toEqual({ label: '予算の案の中身を見る', run: { kind: 'update', id: paper.id } });
    expect(a.sources?.[0]?.url).toBe('https://www.mof.go.jp/a.html');
    for (const q of ['令和9年度の予算は？', '令和9年度予算案の中身は？']) expect(head(q, 1), q).toMatch(/^令和9年度の予算の政府案は、総額151兆6,587億円です/);
    // 国会に出たあとも、成立するまでは案
    expect(head('来年度の予算はいくら？', 2)).toMatch(/の予算の政府案は、総額/);
    // もっと先の年度・今年度には、関係しない
    expect(head('令和10年度の予算は？', 1)).toBe(`令和10年度の予算は、まだこのサイトに入っていません。${HERE}`);
    expect(reply('国の予算はいくら？', 1).text).not.toContain('政府案');
  });
  it('項目の額が案の記録にあれば、それ。無ければ、総額と、その項目の額は無いこと', () => {
    expect(head('来年度の防衛費は？', 1)).toBe(`来年度（令和9年度）の予算の政府案では、防衛は13.3兆円です（令和8年度の当初予算では9.0兆円）。政府案は、12月25日（金）に閣議決定されました。国会で可決されると、決まります。${HERE}`);
    expect(head('来年度の税収は？', 1)).toMatch(/の予算の政府案では、税金は99\.8兆円です（令和8年度の当初予算では83\.7兆円）。/);
    for (const [q, name] of [['来年度の年金の予算は？', '年金'], ['来年度の社会保障は？', '社会保障関係費']]) expect(head(q!, 1), q).toMatch(new RegExp(`総額151兆6,587億円です（12月25日（金）に閣議決定）。国会で可決されると、決まります。${name}の額は、まだこのサイトに入っていません。${HERE}$`));
  });
  it('概算要求を聞かれたら、その額と、政府案が決まったこと', () => {
    expect(reply('概算要求はいくら？', 1).text.split('\n').slice(0, 3)).toEqual(['令和9年度予算の概算要求は、143.1兆円です。', '・12月25日（金） 政府案を閣議決定（総額は151兆6,587億円）', '・9月4日（金） 各府省の概算要求の額（143.1兆円）を、財務省が公表']);
  });
  it('記録が古くなったら、「国会で可決されると、決まります」と言わず、いつまでの記録か。成立したら、案と言わない', () => {
    expect(head('来年度の予算はいくら？', 1, '2027-01-20', DAY)).toBe(`来年度（令和9年度）の予算の政府案は、総額151兆6,587億円です（2026年12月25日（金）に閣議決定）。12月31日（木）までの記録です。そのあとの動きは、入っていません。${HERE}`.replace('12月31日（木）まで', '2026年12月31日（木）まで'));
    expect(head('来年度の予算はいくら？', 3, '2027-03-31')).toBe(`来年度（令和9年度）の予算は、総額151兆6,587億円です（3月30日（火）に成立）。${HERE}`);
    expect(head('来年度の防衛費は？', 3, '2027-03-31')).toBe(`来年度（令和9年度）の予算では、防衛は13.3兆円です（令和8年度の当初予算では9.0兆円）。予算は、3月30日（火）に成立しました。${HERE}`);
  });
  it('実際のデータで：使うお金と入るお金の名前は、予算データの項目と結び付いていて、もとの額が同じ', () => {
    const next = model.fy.years.at(-1)! + 1;
    const d = draftBudget(next, ctxOf(open()));
    // 政府案の記録が無い時期（年度のはじめから12月まで）は、確かめるものが無い
    const m = data.matters.items.find(x => x.title.normalize('NFKC') === `${fyLabel(next)}予算`);
    expect(!!d).toBe(!!m && /^総額/.test(m.amount ?? ''));
    if (!d?.u) return;
    const tax = model.budget.tiles.find(t => t.label === '税収')!.value;
    const now: Record<string, string> = { tax, ...Object.fromEntries([...model.budget.use, ...model.budget.src].map(x => [x.id, x.v.toFixed(1)])) };
    for (const id of Object.keys(DRAFT_NAMES)) expect(d.item(id)?.[0], id).toBe(`${now[id]}兆円`);
  });
});

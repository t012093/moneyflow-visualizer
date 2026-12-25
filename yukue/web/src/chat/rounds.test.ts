import { describe, expect, it } from 'vitest';
import { jgrant, makeModel } from '../test/fixtures.ts';
import { roundLine, saidRound } from './rounds.ts';
import type { ChatContext } from './types.ts';

const TODAY = '2026-12-17';
const model = makeModel({
  jgrants: {
    generatedAt: `${TODAY}T00:00:00.000Z`,
    items: [
      jgrant({ id: 'r21', title: 'ものづくり・商業・サービス生産性向上促進補助金（21次締切）', end: '2027-03-23', procedure: true }),
      jgrant({ id: 'r3', title: '中小企業新事業進出補助金（第3回公募）', start: '2026-12-01', end: '2027-01-29' }),
      jgrant({ id: 'r2', title: '中小企業新事業進出補助金（第2回公募）', start: '2026-09-01', end: '2026-12-10' }),
      jgrant({ id: 'r4', title: '中小企業新事業進出補助金（第4回公募）', start: '2027-02-01', end: '2027-04-30' })
    ]
  }
});
const ctx: ChatContext = { model, state: {} as ChatContext['state'], screen: '', today: TODAY };

describe('公募の回の読み方', () => {
  it('回・次・期。「年2回」「2回目」「3次補正」「第一次産業」は、公募の回ではない', () => {
    expect(saidRound('新事業進出補助金の第3回はいつ？')).toMatchObject({ typed: '第3回', before: '新事業進出補助金の' });
    expect(saidRound('ものづくり補助金の２３次はいつまで？')).toMatchObject({ typed: '23次' });
    expect(saidRound('第2期の募集は？')).toMatchObject({ typed: '第2期' });
    for (const q of ['年2回の給付金は？', '2回目の公募は？', '3次補正の補助金は？', '1次産業の補助金は？', '児童手当は？']) expect(saidRound(q), q).toBeNull();
  });

  it('答えに、その回が入っていれば、足さない', () => {
    expect(roundLine('持続化補助金の第20回は？', '小規模事業者持続化補助金（一般型）第20回の受付は…', ctx)).toBe('');
    expect(roundLine('児童手当は？', '児童手当は…', ctx)).toBe('');
    // 「第2回」は、「第20回」に入っていることにしない
    expect(roundLine('持続化補助金の第2回は？', '第20回の受付は…', ctx)).toBe('「第2回」のことは、この答えに入っていません。');
  });

  it('その回の題がJグランツにあれば、その1件のこと（受付中・終わった・これから・新しい申請を受け付けていない）', () => {
    const line = (q: string): string => roundLine(q, 'いまの回の答え', ctx);
    expect(line('新事業進出補助金の第3回はいつまで？')).toBe('「中小企業新事業進出補助金（第3回公募）」は、Jグランツで受付中です（2027年1月29日（金）・あと43日）。下は、名前の近い制度の、いまの回のことです。');
    expect(line('新事業進出補助金の第2回は？')).toMatch(/^「中小企業新事業進出補助金（第2回公募）」の受付は、12月10日（木）に終わりました。/);
    expect(line('新事業進出補助金の第4回は？')).toMatch(/^「中小企業新事業進出補助金（第4回公募）」の受付は、2027年2月1日（月）からです/);
    expect(line('ものづくり補助金の21次は？')).toMatch(/は、新しい申請を受け付けていない窓口です（採択されたあとの手続きなど）。/);
    // どこにも無い回
    expect(line('新事業進出補助金の第9回は？')).toBe('「第9回」のことは、この答えに入っていません。');
  });
});

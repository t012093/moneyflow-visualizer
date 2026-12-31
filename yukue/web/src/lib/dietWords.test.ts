import { describe, expect, it } from 'vitest';
import { otherSpellings } from '../../../shared/spellings.ts';
import { data, today } from '../test/realData.ts';
import { buildModel } from '../data/model.ts';
import { plainRecord, plainStage } from '../../../shared/dietWords.ts';
import { asRecorded } from './stale.ts';
import { matterStageWord, updateStage } from './updates.ts';

/** 国会の記録だけのことば（未了・本院議了・議決不要・閉会中審査）を、ふだんのことばに */
describe('国会だけのことばを、ふだんのことばに', () => {
  it('段階のことば：成立せず・採決せず・継続審議。ほかのことばは、そのまま', () => {
    for (const w of ['未了', '審議未了', '衆議院で審議未了', '本院議了', '参議院議了', '議決不要']) expect(plainStage(w), w).toBe('成立せず');
    expect(plainStage('参議院で議決不要')).toBe('参議院で採決せず');
    expect(plainStage('衆議院で閉会中審査')).toBe('衆議院で継続審議');
    for (const w of ['参議院で否決', '参議院で審議中', '国会審議', '成立', '撤回', '廃案', '政府案を閣議決定', '']) expect(plainStage(w), w).toBe(w);
  });

  it('記録の文：出来事と、集める仕組みが書いた議案の説明。ほかの文は、そのまま', () => {
    expect(plainRecord('参議院で議決不要')).toBe('参議院で、採決しないことに');
    expect(plainRecord('参議院議員提出の法案です。10月30日に提出、12月14日に参議院で議決不要となりました。いまの状況は「議決不要」です。')).toBe(
      '参議院議員提出の法案です。10月30日に提出、12月14日に参議院で、採決しないことになりました。いまの状況は「成立せず」です。'
    );
    expect(plainRecord('10月9日に提出、12月14日に衆議院で閉会中審査となりました。いまの状況は「衆議院で閉会中審査」です。')).toBe('10月9日に提出、12月14日に衆議院で、継続審議になりました。いまの状況は「衆議院で継続審議」です。');
    expect(plainRecord('6月20日に参議院で審議未了となりました。いまの状況は「未了」です。')).toBe('6月20日に参議院で、話し合いが終わらないままになりました。いまの状況は「成立せず」です。');
    // 人が書いた文と、発表の題は、書きかえない
    for (const t of ['参議院で否決', '提出', '参院予算委、野党の組み替え動議を否決', '本会議では採決しないこと（議決不要）になりました。', '未了の手続きを「議決不要」と呼ぶ']) expect(plainRecord(t), t).toBe(t);
  });

  it('どちらのことばでも、さがせる', () => {
    for (const w of ['廃案', '未了', '審議未了', '不成立', '成立しなかった']) expect(otherSpellings(w), w).toContain('成立せず');
    for (const w of ['閉会中審査', '継続審査']) expect(otherSpellings(w), w).toContain('継続審議');
    expect(otherSpellings('議決不要')).toContain('採決せず');
    // 記録のことばのまま読むもの（AIのサーバー）には、記録のことばで
    expect(otherSpellings('廃案')).toContain('未了');
    expect(otherSpellings('継続審議')).toContain('閉会中審査');
    expect(otherSpellings('成立')).toEqual([]);
  });

  it('実際のデータで：画面に出す段階のことばと説明に、国会だけのことばが残らない', () => {
    const model = buildModel(data, undefined, Date.parse(`${today}T12:00:00+09:00`));
    const DIET = /未了|(?:本院|議院)議了|議決不要|閉会中審査/;
    const matters = model.matters.flatMap(m => [matterStageWord(m, model.upById) ?? '', asRecorded(m.summary ?? '', model.recordedAt(m), today), ...m.events.map(e => plainRecord(e.text))]);
    const updates = model.updates.map(u => updateStage(u, model.matterOf(u.id))?.word ?? '');
    expect([...matters, ...updates].filter(t => DIET.test(t))).toEqual([]);
  });
});

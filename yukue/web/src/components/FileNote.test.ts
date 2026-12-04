import { describe, expect, it } from 'vitest';
import { landFile, waitFile } from '../data/load.ts';
import { emptyWatch, jgrantKey, programKey, readCond } from '../lib/watch.ts';
import { appData } from '../test/fixtures.ts';
import { fileNames, fileWaits, watchNeeds } from './FileNote.tsx';

describe('起動のあとに届くファイルの1行（FileNote）', () => {
  it('待っているものと、読めなかったものを分ける。まだ置かれていないもの（absent）と、読めたものは入れない', () => {
    let data = appData({ waiting: [] });
    data = waitFile(data, 'calendar');
    data = landFile(data, { key: 'jgrants', ok: false, kind: 'failed', reason: '' });
    data = landFile(data, { key: 'briefing', ok: false, kind: 'absent', reason: '' });
    data = landFile(data, { key: 'run', ok: false, kind: 'shape', reason: '' });
    expect(fileWaits(data, ['calendar', 'jgrants', 'briefing', 'run', 'matters'])).toEqual({ waiting: ['calendar'], failed: ['jgrants', 'run'] });
    // 部品が要らないファイルのことは言わない
    expect(fileWaits(data, ['matters'])).toEqual({ waiting: [], failed: [] });
  });

  it('画面には、ファイルの名前ではなく、ふつうの名前で出す', () => {
    expect(fileNames(['calendar', 'jgrants'])).toBe('締切と予定・受付中の補助金');
    expect(fileNames(['matters'])).not.toMatch(/json|\//);
  });

  it('ウォッチの変化を言い切るのに要るファイル：追っている案件 → 案件、待ち受けか補助金の締切 → 補助金', () => {
    const w = emptyWatch(new Date('2026-12-02T03:00:00.000Z'));
    expect(watchNeeds(w)).toEqual([]);
    expect(watchNeeds({ ...w, deadlines: [{ key: programKey('p1'), title: '制度', date: '2026-12-20' }] })).toEqual([]);
    expect(watchNeeds({ ...w, deadlines: [{ key: jgrantKey('j1'), title: '補助金', date: '2026-12-20' }] })).toEqual(['jgrants']);
    expect(watchNeeds({ ...w, matters: [{ id: 'm:1', cur: 0, title: '案件' }], conds: [readCond('AIの補助金')] })).toEqual(['matters', 'jgrants']);
  });
});

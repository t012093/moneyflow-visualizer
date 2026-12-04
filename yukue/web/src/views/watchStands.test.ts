import { describe, expect, it } from 'vitest';
import { draftCapText } from './WatchView.tsx';

describe('待ち受けの下書き：いまのデータで合うものの一言（draftCapText）', () => {
  it('受付中の補助金が読めていれば、これまでどおり言い切る', () => {
    expect(draftCapText(94, 0, null)).toBe('いまのデータで、この条件に合うものは94件です。');
    expect(draftCapText(0, 0, null)).toBe('いまのデータには、この条件に合うものはありません。出てきたら知らせます。');
    expect(draftCapText(0, 3, null)).toBe('いまのデータには、この条件に合うものはありません（地域の条件をはずすと、3件あります）。出てきたら知らせます。');
  });

  it('受付中の補助金を待っている・読めなかったときは、読めたものだけの数と言い、「ありません」と言い切らない', () => {
    expect(draftCapText(22, 0, 'waiting')).toBe('読み込めたデータで、この条件に合うものは22件です。受付中の補助金は、読み込んでいるところなので、まだ数えていません。');
    expect(draftCapText(22, 0, 'failed')).toBe('読み込めたデータで、この条件に合うものは22件です。受付中の補助金は、読み込めなかったので、数えていません。');
    for (const late of ['waiting', 'failed'] as const) {
      const none = draftCapText(0, 0, late);
      expect(none, late).toMatch(/^読み込めたデータには、この条件に合うものはありません。受付中の補助金は/);
      expect(none, late).not.toContain('いまのデータには');
      expect(draftCapText(0, 3, late), late).toContain('（地域の条件をはずすと、3件あります）');
    }
  });
});

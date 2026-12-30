import { describe, expect, it } from 'vitest';
import { readCond } from './watch.ts';
import { chipName, condParts, draftCapText, draftMatterText, wordMissDropAllName, wordMissDropName, wordRelNote } from './standText.ts';

describe('待ち受けの下書き：いまのデータで合うものの一言（draftCapText）', () => {
  it('受付中の補助金が読めていれば、これまでどおり言い切る', () => {
    expect(draftCapText(94, 0, null)).toBe('いまのデータで、この条件に合うものは94件です。');
    expect(draftCapText(0, 0, null)).toBe('いまのデータには、この条件に合うものはありません。出てきたら、ウォッチとホームに出します。');
    expect(draftCapText(0, 3, null)).toBe('いまのデータには、この条件に合うものはありません（地域の条件を外すと、3件あります）。出てきたら、ウォッチとホームに出します。');
  });

  it('対象を条件にしていて、だれ向けかがデータに書かれていないものも合えば、その数も言う', () => {
    expect(draftCapText(93, 0, null, 83)).toBe('いまのデータで、この条件に合うものは93件です。うち83件は、だれ向けかがデータに書かれていません。');
    expect(draftCapText(3, 0, null, 3)).toBe('いまのデータで、この条件に合うものは3件です。どれも、だれ向けかがデータに書かれていません。');
    expect(draftCapText(22, 0, 'waiting', 2)).toBe(
      '読み込めたデータで、この条件に合うものは22件です。うち2件は、だれ向けかがデータに書かれていません。受付中の補助金は、読み込んでいるところなので、まだ数えていません。'
    );
    expect(draftCapText(94, 0, null, 0)).toBe('いまのデータで、この条件に合うものは94件です。');
  });

  it('受付中の補助金を待っている・読めなかったときは、読めたものだけの数と言い、「ありません」と言い切らない', () => {
    expect(draftCapText(22, 0, 'waiting')).toBe('読み込めたデータで、この条件に合うものは22件です。受付中の補助金は、読み込んでいるところなので、まだ数えていません。');
    expect(draftCapText(22, 0, 'failed')).toBe('読み込めたデータで、この条件に合うものは22件です。受付中の補助金は、読み込めなかったので、数えていません。');
    for (const late of ['waiting', 'failed'] as const) {
      const none = draftCapText(0, 0, late);
      expect(none, late).toMatch(/^読み込めたデータには、この条件に合うものはありません。受付中の補助金は/);
      expect(none, late).not.toContain('いまのデータには');
      expect(draftCapText(0, 3, late), late).toContain('（地域の条件を外すと、3件あります）');
    }
  });
});

describe('待ち受けの下書き：札の読み上げる名前（chipName）と、ことばのつながりの一言（wordRelNote）', () => {
  /** 下書きの札を、画面に並ぶ順（種類・ことば・対象・分野・地域）に、読み上げる名前にする */
  const names = (q: string): string[] => {
    const c = readCond(q);
    return (['kind', 'words', 'aud', 'theme', 'area'] as const).flatMap(k => c[k].map((v, i) => chipName(c, k, i, v)));
  };

  it('並べたことば（どれか1つ）は、どれとどれのうちのどれかを言う', () => {
    expect(names('東京都の中小企業向けの省エネと再エネの補助金')).toEqual([
      '種類「補助金・助成金」を外す',
      'ことば「省エネ」か「再エネ」のうち、「省エネ」を外す',
      'ことば「省エネ」か「再エネ」のうち、「再エネ」を外す',
      '対象「事業者」を外す',
      '地域「東京都」を外す'
    ]);
    expect(wordRelNote(readCond('東京都の中小企業向けの省エネと再エネの補助金'))).toBeNull();
  });

  it('別々のことば（どれも題に要る）は、ほかのことばも題にあるものだけと言う', () => {
    expect(names('建築のDXの補助金')).toEqual([
      '種類「補助金・助成金」を外す',
      'ことば「建築」（題に「DX」もあるものだけ）を外す',
      'ことば「DX」（題に「建築」もあるものだけ）を外す',
      '地域「全国」を外す'
    ]);
    expect(wordRelNote(readCond('建築 DX'))).toBe('ことばは、どれも題にあるものだけ');
  });

  it('並べたことばと別々のことばが両方あれば、両方を言う（見た目の「か」と「ことば」の分け方のとおり）', () => {
    const c = readCond('半導体、AI、量子の研究開発');
    expect(names('半導体、AI、量子の研究開発')).toEqual([
      'ことば「半導体」か「AI」か「量子」のうち、「半導体」（題に「研究開発」もあるものだけ）を外す',
      'ことば「半導体」か「AI」か「量子」のうち、「AI」（題に「研究開発」もあるものだけ）を外す',
      'ことば「半導体」か「AI」か「量子」のうち、「量子」（題に「研究開発」もあるものだけ）を外す',
      'ことば「研究開発」（題に「半導体」か「AI」か「量子」もあるものだけ）を外す',
      '地域「全国」を外す'
    ]);
    expect(wordRelNote(c)).toBe('ことばは、どれも題にあるものだけ（「か」でつないだものは、どれか1つ）');
  });

  it('ことばが1つなら、これまでどおりの名前で、一言は出さない。どの名前も「を外す」で終わる', () => {
    expect(names('AIの補助金')).toEqual(['種類「補助金・助成金」を外す', 'ことば「AI」を外す', '地域「全国」を外す']);
    expect(wordRelNote(readCond('AIの補助金'))).toBeNull();
    expect(wordRelNote(readCond('補助金'))).toBeNull();
    // 前の読み方で保存した条件（組が無い）は、どのことばも1つの組（どれか1つ）
    const old = { words: ['AI', '半導体'] };
    expect(chipName(old, 'words', 1, '半導体')).toBe('ことば「AI」か「半導体」のうち、「半導体」を外す');
    expect(wordRelNote(old)).toBeNull();
    for (const q of ['東京都と大阪府の建築のDXの補助金', '脱炭素 建築 補助金', 'ふるさと納税と児童手当']) for (const n of names(q)) expect(n, q).toMatch(/を外す$/);
  });
});

describe('待ち受けの下書きと札：合わないわけになっていることばの行のボタンの、読み上げる名前（wordMissDropName）', () => {
  it('どのことばを外すかを言う。組のことばが2つ以上なら、どれも外す', () => {
    expect(wordMissDropName(['中小企業なら'])).toBe('ことば「中小企業なら」を外す');
    expect(wordMissDropName(['蓄電池', '水素'])).toBe('ことば「蓄電池」と「水素」を外す');
  });

  it('ことばをどれも外すボタンは、外すことばを全部言う。見えている文字（「どれも外す」）を含む', () => {
    expect(wordMissDropAllName(['高齢者', '住宅'])).toBe('ことば「高齢者」と「住宅」を、どれも外す');
    expect(wordMissDropAllName(['高齢者', '住宅'])).toContain('どれも外す');
    expect(wordMissDropName(['高齢者'])).toContain('外す');
  });
});

describe('行の、条件の書き方（condParts）', () => {
  it('欄の名前と中身を、欄ごとに1つずつ。ことばは、組ごとに分ける', () => {
    const parts = condParts(readCond('東京都の省エネの補助金'), t => t);
    expect(parts).toEqual(expect.arrayContaining([['種類', '補助金・助成金'], ['地域', '東京都']]));
    expect(parts.filter(([k]) => k === 'ことば').map(([, v]) => v)).toEqual(['省エネ']);
  });
});

describe('待ち受けの下書き：もう記録のある案件のこと（draftMatterText）', () => {
  it('何件あるかと、案件のウォッチならいつ知らせるかを言う', () => {
    expect(draftMatterText(['国籍法'], 1, 0)).toBe('題に「国籍法」がある案件が、いまのデータに1件あります。可決や決定を待つなら、案件をウォッチしてください。次の段階に進んだときに、ウォッチとホームに出します。');
    // もうウォッチしているものも、数に入れる
    expect(draftMatterText(['選挙'], 2, 1)).toContain('いまのデータに3件あります。');
  });

  it('どれもウォッチしていれば、そう言う', () => {
    expect(draftMatterText(['国籍法'], 0, 1)).toBe('題に「国籍法」がある案件は、もうウォッチしています。次の段階に進んだときに、ウォッチとホームに出します。');
  });
});

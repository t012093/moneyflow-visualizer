import { describe, expect, it } from 'vitest';
import { phraseParts } from './WatchView.tsx';

/** 句ごとの文字（折れ目は「｜」）。前の字と離さないところは［］でくくる */
const shown = (text: string): string => phraseParts(text).map(p => p.map(([x, glued]) => (glued ? `［${x}］` : x)).join('')).join('｜');

describe('段階の線の上の短い言い方：折れ目は句の切れ目だけ（phraseParts）', () => {
  it('いまの実データの段階の名前と時期：助詞のあとで折る', () => {
    expect(shown('編成を指示')).toBe('編成を｜指示');
    expect(shown('政府案を決定')).toBe('政府案を｜決定');
    expect(shown('国会に提出')).toBe('国会に｜提出');
    expect(shown('日程は未公表')).toBe('日程は｜未公表');
    // 日付の「〇月」と「上旬・中旬・下旬」は別の語（狭い列で「12月下｜旬」と折れないように）。「末」の前では折らない
    expect(shown('例年は12月下旬')).toBe('例年は｜12月｜下旬');
    expect(shown('1月中旬')).toBe('1月｜中旬');
    expect(shown('１２月上旬')).toBe('１２月｜上旬');
    expect(shown('12月末')).toBe('12月末');
    // ひらがなの無い名前は、1つの句（小さい字は前の字と1つ）
    for (const s of ['概算要求', '政府案', '国会審議', '閣議決定', '与党大綱']) expect(shown(s), s).toBe(s);
    expect(shown('パブリックコメント')).toBe('パブ［リッ］クコメント');
    expect(phraseParts('G7サミット2026')).toHaveLength(1);
  });

  it('送りがなの中と、頭の「お」「ご」の前では折らない。送りがなのあとの、漢字2字以上の語の前で折る', () => {
    expect(shown('受け付け開始')).toBe('受け付け｜開始');
    expect(shown('申し込み締切')).toBe('申し込み｜締切');
    expect(shown('引き上げを決定')).toBe('引き上げを｜決定');
    expect(shown('結果のお知らせ')).toBe('結果の｜お知らせ');
    expect(shown('各種のご案内')).toBe('各種の｜ご案内');
    // 送りがなのあとの漢字1字は、同じ語（「見直し案」）
    expect(shown('見直し案の公表')).toBe('見直し案の｜公表');
    // かなの続く語の中では折らない
    for (const s of ['取りまとめ', 'お知らせ', '中間とりまとめ', '支払い']) expect(shown(s), s).toBe(s);
  });

  it('送りがなで折るのは、送りがなが2つある語か、漢字2字に送りがなが付いた語のあとだけ。漢字1字に送りがなの付いた語は、あとの漢字と1つの語', () => {
    expect(shown('取り組み強化')).toBe('取り組み｜強化');
    expect(shown('引き上げ決定')).toBe('引き上げ｜決定');
    expect(shown('支払い開始')).toBe('支払い｜開始');
    expect(shown('代金の支払い開始')).toBe('代金の｜支払い｜開始');
    // 「持ち｜株会社」「受け｜皿整備」のように、語の中で折らない（助詞のあとの句の切れ目は、そのまま）
    expect(shown('持ち株会社の設立')).toBe('持ち株会社の｜設立');
    expect(shown('受け皿整備')).toBe('受け皿整備');
    expect(shown('買い物弱者の支援')).toBe('買い物弱者の｜支援');
    expect(shown('盛り土規制の施行')).toBe('盛り土規制の｜施行');
    expect(shown('売り場面積の届出')).toBe('売り場面積の｜届出');
    // 助詞は送りがなに数えない（「体の受け」は送りがなが2つの語ではない）
    expect(shown('自治体の受け皿整備')).toBe('自治体の｜受け皿整備');
    expect(shown('従業員持ち株会')).toBe('従業員持ち株会');
  });

  it('「、」のあとで折り、「、」の前では折らない。「、」などは前の字と離さない（行のはじめに来ない）', () => {
    expect(shown('早ければ、年内にも')).toBe('早けれ［ば、］｜年内にも');
    expect(shown('夏ごろ、または秋以降')).toBe('夏ご［ろ、］｜または｜秋以降');
    // 閉じかっこ・のばす音・小さい字の前でも折らない（前の字と1つ）
    expect(shown('サーバーの更新')).toBe('［サー］［バー］の｜更新');
    expect(shown('案（予定）を公表')).toBe('案（予［定）］を｜公表');
    // どの句の中にも、行のはじめに来てはいけない字で始まる句は無い
    for (const s of ['早ければ、年内にも', '国会に提出。', '検討（未定）を開始', 'スケジュールを公表'])
      for (const p of phraseParts(s)) expect('、。）ーュ'.includes(p[0]![0]![0]!), `${s}：${shown(s)}`).toBe(false);
  });

  it('つなげると、もとの言い方のまま', () => {
    for (const s of ['受け付け開始', '早ければ、年内にも', '例年は12月下旬', '夏ごろ、または秋以降（未定）', 'サーバーの更新', ''])
      expect(phraseParts(s).flat().map(([x]) => x).join(''), s).toBe(s);
  });
});

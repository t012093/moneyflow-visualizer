import { describe, expect, it } from 'vitest';
import { HELPLINES, helplineText } from '../../../shared/helplines.ts';
import { PHONES, telHref } from './phones.ts';

const found = (s: string): string[] => [...s.matchAll(PHONES)].map(m => m[0]);

describe('答えの文の中の、相談先の電話番号', () => {
  it('相談先の答えにある番号は、すべて。順番も、書いてあるとおり', () => {
    for (const t of Object.values(HELPLINES)) {
      for (const h of t.lines) expect(found(`・${helplineText(h)}`), h.name).toEqual([h.tel, ...((h.note ?? '').match(/0120-[\d-]+/g) ?? [])]);
      for (const s of t.more) expect(found(s), s).toEqual(s.match(/0120-[\d-]+|1\d\d番/g) ?? []);
    }
  });

  it('AIの書き方でも：「189番に電話」「児童相談所虐待対応ダイヤル「189」」「#8008へ」', () => {
    expect(found('189番に電話してください。110番か119番に電話')).toEqual(['189番', '110番', '119番']);
    expect(found('児童相談所虐待対応ダイヤル「189」、消費者ホットライン（188）、消費者ホットラインは188です')).toEqual(['189', '188', '188']);
    expect(found('DV相談ナビ（#8008）へ。#いのちSOSは0120-061-338です')).toEqual(['#8008', '0120-061-338']);
  });

  it('件数・金額・順番・国道と、確かめていない番号は、番号と読まない', () => {
    for (const s of ['189件です', '合計：188（前年度は190）', '188億円', '110番目の事業', '第110番か', '国道119号', '1110番か', '児童相談所虐待対応ダイヤル：1890', '03-1234-5678', '0570-064-370', '0120-061-3389', '10120-061-338', '#80081'.slice(0, 5) + '-1'])
      expect(found(s), s).toEqual([]);
  });

  it('アドレスは、数字だけ（# は %23）', () => {
    expect(['0120-061-338', '0120-8891-77', '#8008', '189', '110番'].map(telHref)).toEqual(['tel:0120061338', 'tel:0120889177', 'tel:%238008', 'tel:189', 'tel:110']);
  });
});

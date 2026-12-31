import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LOAD_FAILED } from './FileNote.tsx';
import { noResultsKey, noResultsText, NotHere, notHereSaid } from './States.tsx';

describe('「0件」「ここには無い」「読み込めなかった」の文', () => {
  it('0件：何で絞ったかを「」でくくって言う。空の条件は言わない', () => {
    expect(noResultsText(['税制', '閣議決定'], '動き')).toBe('「税制」「閣議決定」に合う動きは、ありません。');
    expect(noResultsText(['', '東京都'], '受付中の補助金')).toBe('「東京都」に合う受付中の補助金は、ありません。');
    expect(noResultsText([], '制度')).toBe('制度は、ありません。');
  });

  it('0件の読み直し：打っていることばが変わっても印は同じ、押してえらぶ条件が変われば印が変わる', () => {
    // 打つたびに読み上げない（政策の動き：種類・分野・ことば）
    expect(noResultsKey(['法律', '', 'xqzjw'], 'xqzjw')).toBe(noResultsKey(['法律', '', 'xqzjwz'], 'xqzjwz'));
    expect(noResultsKey(['xqzjw'], 'xqzjw')).toBe(noResultsKey(['xqzjwzzzzzz'], 'xqzjwzzzzzz'));
    // 種類・地域を押して変えたら読み直す
    expect(noResultsKey(['法律', '', 'xqzjw'], 'xqzjw')).not.toBe(noResultsKey(['予算', '', 'xqzjw'], 'xqzjw'));
    expect(noResultsKey(['xqzjw', ''], 'xqzjw')).not.toBe(noResultsKey(['xqzjw', '東京都'], 'xqzjw'));
    // 打つ欄の無い条件（制度の立場）は、そのまま印になる
    expect(noResultsKey(['個人'])).not.toBe(noResultsKey(['事業者']));
    // ことばと同じ名前の条件があっても、除くのは1つだけ
    expect(noResultsKey(['東京都', '東京都'], '東京都')).toBe('東京都');
    expect(noResultsKey(['', ''], '')).toBe('');
  });

  it('ここには無い：読み上げは、見出しの終わりに「。」を1つだけ付けて、ひとことをつなぐ', () => {
    expect(notHereSaid('この事業は見つかりませんでした', '予算事業ID「999999」の事業は、いまのデータにはありません。')).toBe(
      'この事業は見つかりませんでした。予算事業ID「999999」の事業は、いまのデータにはありません。'
    );
    expect(notHereSaid('この動きは、いまの一覧にありません。', 'X。')).toBe('この動きは、いまの一覧にありません。X。');
  });

  it('ここには無い：ひとことの中の日付は、曜日の前で折れない', () => {
    const text = '政策の動きの一覧には、集めた日の2026年12月17日（木）までの、7〜60日の動きを並べています。';
    const out = renderToStaticMarkup(createElement(NotHere, { title: 'この動きは、いまの一覧にありません。', text, ways: [] }));
    expect(out).toContain('<span class="up-nw">2026年12月17日（木）</span>');
    expect(out.replace(/<[^>]+>/g, '')).toBe(`この動きは、いまの一覧にありません。${text}`);
  });

  it('読み込めなかった：どの大きさでも同じ文と同じボタンのことば。機械の言葉・番号は入れない', () => {
    expect(LOAD_FAILED.head('事業のデータ')).toBe('事業のデータを読み込めませんでした');
    expect(LOAD_FAILED.retry).toBe('もう一度読み込む');
    expect(`${LOAD_FAILED.head('x')}${LOAD_FAILED.hint}`).not.toMatch(/\d|JSON|HTTP|サーバー|形/);
  });
});

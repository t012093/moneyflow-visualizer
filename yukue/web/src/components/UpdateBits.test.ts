import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AI_MADE } from '../lib/aiMark.ts';
import { AI_MARK } from '../lib/updates.ts';
import { CutPast } from './FindBits.tsx';
import { AiAfter, AiHelp, AiTag, KeepDates } from './UpdateBits.tsx';

/** 札を［札］に置きかえた、行の文（札がどの文字のあとに来るか） */
const lineOf = (text: string, ai?: string | null): string =>
  renderToStaticMarkup(createElement(AiAfter, { text, ai }))
    .replace(/<span class="up-ai"[^>]*>[^<]*<\/span>/g, '［札］')
    .replace(/<[^>]+>/g, '');

describe('AIが書いた文の札（AiTag）と、札の説明の1行（AiHelp）', () => {
  const SUMMARY = 'AIが、発表のページと資料から作った文です';

  it('分類の札（.tag）とは別の形（.up-ai だけ）。リンクやボタンの中に置く札は、リンクにしない', () => {
    const inside = renderToStaticMarkup(createElement(AiTag));
    expect(inside).toBe(`<span class="up-ai" title="${SUMMARY}">${AI_MARK}</span>`);
    expect(inside).not.toMatch(/class="[^"]*\btag\b/);
  });

  it('ほかの所の札は、札の説明（「このサイトについて」の節）へのリンク。読み上げの名前は、何の札かと、説明を開くこと', () => {
    const link = renderToStaticMarkup(createElement(AiTag, { link: true }));
    expect(link).toBe(`<a class="up-ai up-ai-l" href="#about/about-rules" title="${SUMMARY}" aria-label="${AI_MARK}：${SUMMARY}。札の説明を開きます">${AI_MARK}</a>`);
    // 資料のポイント（AIが作ったもの）の札も、同じ形とリンク
    expect(renderToStaticMarkup(createElement(AiTag, { kind: 'made', link: true }))).toMatch(new RegExp(`^<a class="up-ai up-ai-l" href="#about/about-rules"[^>]*>${AI_MADE}</a>$`));
  });

  it('札がリンクの中にある行を開いた先の1行：札のことばと何の札か。終わりに、札のリンクと同じ行き先へのリンク', () => {
    expect(renderToStaticMarkup(createElement(AiHelp))).toBe(`<p class="ai-help">「${AI_MARK}」の札：${SUMMARY}。<a class="lnk" href="#about/about-rules">札の説明</a></p>`);
  });
});

describe('行の中の、AIが書いた題の札（AiAfter）', () => {
  const T = 'AIの題：省令の改正案への意見募集';

  it('札は、AIが書いた題のすぐあと。サイトや人が書いた文（「の締切」「・ 未定」「が出ました」）の横には付けない', () => {
    expect(lineOf(`${T}の締切`, T)).toBe(`${T}［札］の締切`);
    expect(lineOf(`追っている案件 ・ ${T} ・ 未定`, T)).toBe(`追っている案件 ・ ${T}［札］ ・ 未定`);
    expect(lineOf(T, T)).toBe(`${T}［札］`);
  });

  it('かぎかっこで囲んだ題は、札を閉じかっこのあとに（かっこの中に札を入れない。行の折り返しで、札のあとに閉じかっこだけが残らない）', () => {
    expect(lineOf(`「${T}」が出ました`, T)).toBe(`「${T}」［札］が出ました`);
    expect(lineOf(`「${T}」の受付が始まりました`, T)).toBe(`「${T}」［札］の受付が始まりました`);
    expect(lineOf(`待ち受け「${T}」`, T)).toBe(`待ち受け「${T}」［札］`);
    // 開きかっこの無い閉じかっこ（題のあとに続く、ほかの文のかっこ）は、題の側に入れない
    expect(lineOf(`${T}」の続き`, T)).toBe(`${T}［札］」の続き`);
  });

  it('札の文字は「AI要約」。AIの題が無い行は、文だけ', () => {
    expect(renderToStaticMarkup(createElement(AiAfter, { text: `${T}の締切`, ai: T }))).toContain(`>${AI_MARK}</span>`);
    expect(lineOf('締切が近づいています（あと9日）')).toBe('締切が近づいています（あと9日）');
    expect(lineOf('人の題 ・ 未定', null)).toBe('人の題 ・ 未定');
  });

  it('文の中に題が見つからないときは、札を落とさず、文の終わりに付ける', () => {
    expect(lineOf('ほかの文', T)).toBe('ほかの文［札］');
  });
});

describe('行の中の短いかっこ書きと日付と年度と残りの日数は、途中で折らない（KeepDates）', () => {
  const html = (text: string): string => renderToStaticMarkup(createElement(KeepDates, { text }));

  it('短いかっこ書き・日付（年のあるものも）・和暦の年度・「あとN日」だけを、折らない囲みに入れる。文の字は変えない', () => {
    const t = '公募中（12月15日まで）・事業支援計画書（様式4）の発行依頼は12月4日まで（あと1日）';
    expect(html(t)).toBe(
      '公募中<span class="up-nw">（12月15日まで）</span>・事業支援計画書<span class="up-nw">（様式4）</span>の発行依頼は<span class="up-nw">12月4日</span>まで<span class="up-nw">（あと1日）</span>'
    );
    expect(html('締切は2027年1月8日')).toBe('締切は<span class="up-nw">2027年1月8日</span>');
    expect(html('12.15 火 ・ 締切')).toBe('12.15 火 ・ 締切');
    expect(html('次の節目 ・ 令和8年度 第2次補正予算')).toBe('次の節目 ・ <span class="up-nw">令和8年度</span> 第2次補正予算');
  });

  it('長いかっこ書き（中が11字から）は折ってよい。中の日付だけは折らない', () => {
    expect(html('（申請の締切は2027年1月8日の17時）')).toBe('（申請の締切は<span class="up-nw">2027年1月8日</span>の17時）');
  });

  it('札を付ける行（AiAfter）でも、日付は折らない。札の位置は変わらない', () => {
    expect(renderToStaticMarkup(createElement(AiAfter, { text: `${'AIの題'}の締切は12月15日`, ai: 'AIの題' }))).toMatch(/^AIの題<span class="up-ai"[^>]*>[^<]*<\/span>の締切は<span class="up-nw">12月15日<\/span>$/);
    expect(lineOf('締切が近づいています（あと9日）')).toBe('締切が近づいています（あと9日）');
  });
});

describe('手順の期限を過ぎたことの1文（FindBits.tsx の CutPast。制度のカード・政策の動きのカード・ウォッチの案件と締切の札）', () => {
  const p = { status: 'open' as const, deadline: '2026-12-15', cutoffs: [{ what: '事業支援計画書（様式4）の発行依頼', date: '2026-12-04' }] };

  it('日付と短いかっこ書きは、狭い画面でも途中で折らない（KeepDates と同じ囲み）。文の字は変えない', () => {
    const html = renderToStaticMarkup(createElement(CutPast, { p, today: '2026-12-05' }));
    expect(html).toContain('<b>事業支援計画書<span class="up-nw">（様式4）</span>の発行依頼は<span class="up-nw">12月4日</span>で締め切られました。</b>');
    expect(html.replace(/<[^>]+>/g, '')).toBe('事業支援計画書（様式4）の発行依頼は12月4日で締め切られました。すでに依頼した人だけが申請できます。');
  });

  it('期限の前は、何も出さない', () => {
    expect(renderToStaticMarkup(createElement(CutPast, { p, today: '2026-12-04' }))).toBe('');
  });
});

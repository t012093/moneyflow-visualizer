import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AI_MADE } from '../lib/aiMark.ts';
import { AI_MARK, updateStage, type RowStage } from '../lib/updates.ts';
import { CutPast } from './FindBits.tsx';
import { AiAfter, AiHelp, AiTag, KeepDates, StageDots, StageLine, StageMark, stoppedStep, UNDATED_MARK } from './UpdateBits.tsx';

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
    const t = '公募中・12月15日（火）まで・事業支援計画書（様式4）の発行依頼は12月4日（金）まで（あと1日）';
    expect(html(t)).toBe(
      '公募中・<span class="up-nw">12月15日（火）</span>まで・事業支援計画書<span class="up-nw">（様式4）</span>の発行依頼は<span class="up-nw">12月4日（金）</span>まで<span class="up-nw">（あと1日）</span>'
    );
    // 決まりの形（docs/dates.md）：日付は曜日ごと、時刻は日のすぐあとに続けて、西暦を添えた年度はかっこごと、締切の「あとN日」も、折らない
    expect(html('締切 12月21日（月）・あと16日')).toBe('締切 <span class="up-nw">12月21日（月）</span>・<span class="up-nw">あと16日</span>');
    expect(html('更新 12月5日（土）7:05（3日前）')).toBe('更新 <span class="up-nw">12月5日（土）7:05</span><span class="up-nw">（3日前）</span>');
    expect(html('締切の2026年12月15日（火）17時を過ぎました')).toBe('締切の<span class="up-nw">2026年12月15日（火）17時</span>を過ぎました');
    expect(html('令和8年度（2026年度）のシート')).toBe('<span class="up-nw">令和8年度（2026年度）</span>のシート');
    expect(html('平成29年度から')).toBe('<span class="up-nw">平成29年度</span>から');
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
    expect(html).toContain('<b>事業支援計画書<span class="up-nw">（様式4）</span>の発行依頼は<span class="up-nw">12月4日（金）</span>で締め切られました。</b>');
    expect(html.replace(/<[^>]+>/g, '')).toBe('事業支援計画書（様式4）の発行依頼は12月4日（金）で締め切られました。すでに依頼した人だけが申請できます。');
  });

  it('期限の前は、何も出さない', () => {
    expect(renderToStaticMarkup(createElement(CutPast, { p, today: '2026-12-04' }))).toBe('');
  });
});

describe('審議が止まった案件の、止まった段階より先の段階（stoppedStep）：ウォッチの案件の段階の線・政策の動きの段階の線・行の段階の点で同じ形', () => {
  const SR = '（審議が止まり、この段階には進んでいません）';
  const MEMBER_LAW = ['国会審議', '成立', '公布', '施行'];
  const LAW = ['検討', '閣議決定', '国会審議', '成立', '公布', '施行'];
  // 参議院で否決されて止まった議員の法案（案件は議員の並び、動きは前の並びのまま。lib/updates.ts の updateStage）
  const stopped = updateStage(
    { stage: { steps: LAW, index: 2, label: '参議院議了' } },
    { steps: MEMBER_LAW, cur: 0, stop: '参議院議了', events: [{ date: '2026-11-11', at: 0, text: '提出' }, { date: '2026-12-14', at: 0, text: '参議院で否決' }] }
  );
  // 動いている法案（衆議院で可決し、参議院で審議中）
  const moving = updateStage(
    { stage: { steps: LAW, index: 2, label: '参議院で審議中' } },
    { steps: LAW, cur: 2, events: [{ date: '2026-11-11', at: 2, text: '提出' }, { date: '2026-12-01', at: 2, text: '衆議院で可決' }] }
  );
  /** 段階の線の li の class と、li の中の読み上げの一言 */
  const trackOf = (steps: readonly string[], st: RowStage) =>
    [...renderToStaticMarkup(createElement(StageLine, { steps, st })).matchAll(/<li( class="([^"]*)")?[^>]*>(.*?)<\/li>/g)].map(m => ({
      cls: m[2] ?? '',
      sr: [...(m[3] ?? '').matchAll(/<span class="sr">([^<]*)<\/span>/g)].map(x => x[1]).join('')
    }));
  /** 行の段階の点の class と、点の並びの読み上げ */
  const dotsOf = (st: RowStage) => {
    const html = renderToStaticMarkup(createElement(StageDots, { st }));
    return { cls: [...html.matchAll(/<i aria-hidden="true"( class="([^"]*)")?><\/i>/g)].map(m => m[2] ?? ''), sr: /<span class="sr">([^<]*)<\/span>/.exec(html)?.[1] };
  };

  it('止まった段階より先の段階だけが、stp の class と読み上げの一言。止まった段階まで・止まっていない案件・stopped の無い段階は null', () => {
    expect(stoppedStep({ at: 1, stopped: true }, 2)).toEqual({ cls: 'stp', sr: SR });
    expect(stoppedStep({ at: 1, stopped: true }, 3)).toEqual({ cls: 'stp', sr: SR });
    for (const i of [0, 1]) expect(stoppedStep({ at: 1, stopped: true }, i), String(i)).toBeNull();
    expect(stoppedStep({ at: 1, stopped: false }, 2)).toBeNull();
    expect(stoppedStep({ at: 1 }, 2)).toBeNull();
  });

  it('政策の動きの段階の線（StageLine）：止まった動きは、止まった段階より先の段階が stp で、ウォッチの案件の段階の線と同じ読み上げの一言', () => {
    expect(stopped).toEqual({ n: 6, reached: 2, at: 2, word: '参議院で否決', stopped: true });
    expect(trackOf(LAW, stopped!)).toEqual([
      { cls: 'done', sr: '' },
      { cls: 'done', sr: '' },
      { cls: 'now', sr: '' },
      { cls: 'stp', sr: SR },
      { cls: 'stp', sr: SR },
      { cls: 'stp', sr: SR }
    ]);
  });

  it('行の段階の点（StageDots）：止まった動きは、止まった段階より先の点が stp（前の点とつなぐ線が無い）。点の並びの読み上げは段階の位置のまま', () => {
    expect(dotsOf(stopped!)).toEqual({ cls: ['on', 'on', 'cur', 'stp', 'stp', 'stp'], sr: '（6段階のうち3段階め）' });
  });

  it('動いている法案の段階の線と点は、これまでと同じ（stp も、止まったことの読み上げも無い）', () => {
    expect(moving).toEqual({ n: 6, reached: 2, at: 2, word: '参議院で審議中' });
    expect(trackOf(LAW, moving!)).toEqual([
      { cls: 'done', sr: '' },
      { cls: 'done', sr: '' },
      { cls: 'now', sr: '' },
      { cls: '', sr: '' },
      { cls: '', sr: '' },
      { cls: '', sr: '' }
    ]);
    expect(dotsOf(moving!)).toEqual({ cls: ['on', 'on', 'cur', '', '', ''], sr: '（6段階のうち3段階め）' });
    // 進めている段階のある動きも、これまでどおり（半分の塗りの点と点線）
    const going: RowStage = { n: 4, reached: 0, at: 1, word: '政府案を編成中' };
    expect(trackOf(['概算要求', '政府案', '国会審議', '成立'], going).map(x => x.cls)).toEqual(['done', 'now go', '', '']);
    expect(dotsOf(going).cls).toEqual(['on', 'go', '', '']);
  });

  it('止まった形の決まりは、styles.css の .life の決まりに1つ（段階の線と行の点で同じ。前の線を引かない）。点を点線の輪にする決まりは、どこにも無い', () => {
    const src = (rel: string): string => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
    expect(src('../styles.css')).toContain('.life li.stp::before,.sg-d i.stp::before{display:none}');
    const sheets = ['../styles.css', ...readdirSync(fileURLToPath(new URL('../styles/', import.meta.url))).filter(f => f.endsWith('.css')).map(f => `../styles/${f}`)];
    for (const f of sheets) {
      const rules = src(f).split('}').filter(r => /\.stp\b/.test(r));
      expect(rules.filter(r => !r.includes('.life li.stp::before,.sg-d i.stp::before{display:none')), f).toEqual([]);
      expect(rules.some(r => /dashed|dotted/.test(r)), f).toBe(false);
    }
  });
});

describe('いまの段階の日付が記録に無い段階の印（StageMark の undated）', () => {
  /** 段階の印の文（タグを除いたもの） */
  const textOf = (st: RowStage): string => renderToStaticMarkup(createElement(StageMark, { st })).replace(/<[^>]+>/g, '');

  it('点のあとに「日付は未記録」を添える（行の日付・一覧の日の見出しを、この段階の日と読ませない）。日付のある段階には添えない', () => {
    expect(UNDATED_MARK).toBe('日付は未記録');
    expect(textOf({ n: 4, reached: 1, at: 1, word: '成立', undated: true })).toBe('成立（4段階のうち2段階め）日付は未記録');
    expect(textOf({ n: 4, reached: 1, at: 1, word: '成立' })).toBe('成立（4段階のうち2段階め）');
    expect(textOf({ n: 4, reached: 1, at: 1, word: '成立', undated: false })).toBe('成立（4段階のうち2段階め）');
  });
});

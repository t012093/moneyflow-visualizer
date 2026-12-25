import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AI_MADE } from '../lib/aiMark.ts';
import { AI_MARK, updateStage, type RowStage, type Twin } from '../lib/updates.ts';
import { CutPast } from './CutLine.tsx';
import { update } from '../test/fixtures.ts';
import { AiAfter, AiHelp, AiTag, KeepDates, StageDots, StageLine, StageMark, stepForm, STOPPED_TEXT, StoppedLine, stoppedStep, TwinLine, UNDATED_MARK, UNRECORDED_MARK, unrecordedNote } from './UpdateBits.tsx';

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
  const raw = (text: string): string => renderToStaticMarkup(createElement(KeepDates, { text }));
  /** 折ってよい所（<wbr>）と、うしろの助詞ごと離さない囲み（<ja-t>）は、別に確かめる */
  const html = (text: string): string => raw(text).replace(/<wbr\/>|<\/?ja-t>/g, '');
  /** 折ってよい所を「｜」、離さないひとつづきを「[ ]」で見せる */
  const cut = (text: string): string => raw(text).replace(/<wbr\/>/g, '｜').replace(/<ja-t><span class="up-nw">([^<]*)<\/span>([^<]*)<\/ja-t>/g, '[$1$2]').replace(/<span class="up-nw">([^<]*)<\/span>/g, '[$1]').replace(/<\/?ja-t>/g, '');

  it('折ってよいのは、文節の切れ目だけ。日付やかっこ書きのうしろの助詞は離さない（行が「に」や「の」で始まらない）', () => {
    expect(cut('動きと補助金は、12月17日（木）4:30（7日前）に集めました。')).toBe('動きと｜補助金は、｜[12月17日（木）4:30]｜[（7日前）に]｜集めました。');
    expect(cut('事業支援計画書（様式4）の発行依頼は、12月4日（金）まで・あと3日')).toBe('事業支援計画書｜[（様式4）の]｜発行依頼は、｜[12月4日（金）まで]・｜[あと3日]');
    // 長くなりすぎるときは、「まで」を離してよい（細い列からはみ出さない）
    expect(cut('2026年12月15日（火）17時までです')).toBe('[2026年12月15日（火）17時]｜までです');
  });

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
    const cuts = renderToStaticMarkup(createElement(AiAfter, { text: `${'AIの題'}の締切は12月15日（火）17時まで`, ai: 'AIの題' })).replace(/<wbr\/>/g, '｜').replace(/<\/?ja-t>/g, '');
    // 折ってよい所（｜）は、文節の切れ目だけ。日付の中と、時刻の中には置かない
    expect(cuts.replace(/｜/g, '')).toMatch(/^AIの題<span class="up-ai"[^>]*>[^<]*<\/span>の締切は12月15日（火）17時まで$/);
    expect(cuts).toMatch(/｜12月15日（火）｜?17時まで$/);
    expect(lineOf('締切が近づいています（あと9日）')).toBe('締切が近づいています（あと9日）');
  });
});

describe('手順の期限を過ぎたことの1文（CutLine.tsx の CutPast。制度をさがすと申請の準備・政策の動き・ウォッチの行）', () => {
  const p = { status: 'open' as const, deadline: '2026-12-15', cutoffs: [{ what: '事業支援計画書（様式4）の発行依頼', date: '2026-12-04' }] };

  it('日付と短いかっこ書きは、狭い画面でも途中で折らない（KeepDates と同じ囲み）。文の字は変えない', () => {
    const html = renderToStaticMarkup(createElement(CutPast, { p, today: '2026-12-05' })).replace(/<wbr\/>|<\/?ja-t>/g, '');
    expect(html).toContain('<b>事業支援計画書<span class="up-nw">（様式4）</span>の発行依頼は<span class="up-nw">12月4日（金）</span>で締め切られました。</b>');
    expect(html.replace(/<[^>]+>/g, '')).toBe('事業支援計画書（様式4）の発行依頼は12月4日（金）で締め切られました。すでに依頼した人だけが申請できます。');
  });

  it('期限の前は、何も出さない', () => {
    expect(renderToStaticMarkup(createElement(CutPast, { p, today: '2026-12-04' }))).toBe('');
  });
});

describe('審議が止まった案件の、止まった段階より先の段階（stoppedStep）：ウォッチの案件の段階の線・政策の動きの段階の線・行の段階の点で同じ形', () => {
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
  /** 段階の線の li の class と、li の中の読み上げの一言（記録なしの段階には、見える「記録なし」のことばも：nr） */
  const trackOf = (steps: readonly string[], st: RowStage) =>
    [...renderToStaticMarkup(createElement(StageLine, { steps, st })).matchAll(/<li( class="([^"]*)")?[^>]*>(.*?)<\/li>/g)].map(m => ({
      cls: m[2] ?? '',
      sr: [...(m[3] ?? '').matchAll(/<span class="sr">([^<]*)<\/span>/g)].map(x => x[1]).join(''),
      ...(/<span class="tk-d tk-unrec">/.test(m[3] ?? '') ? { nr: /<span class="tk-d tk-unrec">([^<]*)<\/span>/.exec(m[3] ?? '')![1] } : {})
    }));
  /** 記録の無い前の段階（済みの形にしない。見える「記録なし」のことば） */
  const NR = { cls: 'unrec', sr: '', nr: UNRECORDED_MARK };
  /** 案件の出来事から引いた、段階ごとの記録の有無（国会審議の段階にだけ、出来事がある） */
  const ONLY_DIET = [false, false, true, false, false, false];
  /** 行の段階の点の class と、点の並びの読み上げ */
  const dotsOf = (st: RowStage) => {
    const html = renderToStaticMarkup(createElement(StageDots, { st }));
    return { cls: [...html.matchAll(/<i aria-hidden="true"( class="([^"]*)")?><\/i>/g)].map(m => m[2] ?? ''), sr: /<span class="sr">([^<]*)<\/span>/.exec(html)?.[1] };
  };

  it('止まった段階より先の段階だけが、stp の class。止まった段階まで・止まっていない案件・stopped の無い段階は null', () => {
    expect(stoppedStep({ at: 1, stopped: true }, 2)).toBe('stp');
    expect(stoppedStep({ at: 1, stopped: true }, 3)).toBe('stp');
    for (const i of [0, 1]) expect(stoppedStep({ at: 1, stopped: true }, i), String(i)).toBeNull();
    expect(stoppedStep({ at: 1, stopped: false }, 2)).toBeNull();
    expect(stoppedStep({ at: 1 }, 2)).toBeNull();
  });

  it('政策の動きの段階の線（StageLine）：止まった動きは、止まった段階より先の段階が stp。進んでいないことは、線の下の1文で1回だけ言う（見えていて、読み上げも同じ字）', () => {
    expect(stopped).toEqual({ n: 6, reached: 2, at: 2, word: '参議院で否決', stopped: true, recorded: ONLY_DIET });
    expect(trackOf(LAW, stopped!)).toEqual([
      NR,
      NR,
      { cls: 'now', sr: '' },
      { cls: 'stp', sr: '' },
      { cls: 'stp', sr: '' },
      { cls: 'stp', sr: '' }
    ]);
    const html = renderToStaticMarkup(createElement(StageLine, { steps: LAW, st: stopped! }));
    expect(html.replace(/<(?:wbr\/|\/?ja-t)>/g, '')).toMatch(new RegExp(`</ol><p class="[^"]*life-stop[^"]*">${STOPPED_TEXT}</p>$`));
    expect(renderToStaticMarkup(createElement(StageLine, { steps: LAW, st: moving! }))).not.toContain('life-stop');
  });

  it('線の下の1文（StoppedLine）は、止まった段階より先の段階があるときだけ', () => {
    const said = (st: { n: number; at: number; stopped?: boolean }) => renderToStaticMarkup(createElement(StoppedLine, { st })) !== '';
    expect(STOPPED_TEXT).toBe('審議が止まり、この先の段階には進んでいません。');
    expect(said({ n: 4, at: 0, stopped: true })).toBe(true);
    expect(said({ n: 4, at: 3, stopped: true })).toBe(false);
    expect(said({ n: 4, at: 0 })).toBe(false);
  });

  it('行の段階の点（StageDots）：止まった動きは、止まった段階より先の点が stp（前の点とつなぐ線が無い）。点の並びの読み上げは段階の位置のまま', () => {
    expect(dotsOf(stopped!)).toEqual({ cls: ['unrec', 'unrec', 'cur', 'stp', 'stp', 'stp'], sr: '（6段階のうち3段階め。前の段階の記録はありません）' });
  });

  it('動いている法案の段階の線と点は、これまでと同じ（stp も、止まったことの読み上げも無い。記録の無い前の段階は記録なし）', () => {
    expect(moving).toEqual({ n: 6, reached: 2, at: 2, word: '参議院で審議中', recorded: ONLY_DIET });
    expect(trackOf(LAW, moving!)).toEqual([
      NR,
      NR,
      { cls: 'now', sr: '' },
      { cls: '', sr: '' },
      { cls: '', sr: '' },
      { cls: '', sr: '' }
    ]);
    expect(dotsOf(moving!)).toEqual({ cls: ['unrec', 'unrec', 'cur', '', '', ''], sr: '（6段階のうち3段階め。前の段階の記録はありません）' });
    // 進めている段階のある動きも、これまでどおり（半分の塗りの点と点線）。着いた段階は、記録があれば済み、無ければ記録なし
    const going: RowStage = { n: 4, reached: 0, at: 1, word: '政府案を編成中' };
    expect(trackOf(['概算要求', '政府案', '国会審議', '成立'], going).map(x => x.cls)).toEqual(['unrec', 'now go', '', '']);
    expect(dotsOf(going).cls).toEqual(['unrec', 'go', '', '']);
    const goingRecorded: RowStage = { ...going, recorded: [true, true, false, false] };
    expect(trackOf(['概算要求', '政府案', '国会審議', '成立'], goingRecorded).map(x => x.cls)).toEqual(['done', 'now go', '', '']);
    expect(dotsOf(goingRecorded)).toEqual({ cls: ['on', 'go', '', ''], sr: '（4段階のうち2段階めへ進めているところ）' });
  });

  it('止まった形の決まりは、styles/kit.css の .life の決まりに1つ（段階の線と行の点で同じ。前の線を引かず、輪はうすい線の色。色を強制する表示では、ふつうの輪の色）。点を点線の輪にする決まりは、どこにも無い', () => {
    const src = (rel: string): string => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
    const KNOWN = ['.life li.stp::before,.sg-d i.stp::before{display:none', '.life li.stp::after,.sg-d i.stp{border-color:var(--rule-2)', '.life li.stp::after,.sg-d i.stp{border-color:var(--dot-line)'];
    for (const k of KNOWN) expect(src('../styles/kit.css')).toContain(`${k}}`);
    const sheets = ['../styles.css', ...readdirSync(fileURLToPath(new URL('../styles/', import.meta.url))).filter(f => f.endsWith('.css')).map(f => `../styles/${f}`)];
    for (const f of sheets) {
      const rules = src(f).split('}').filter(r => /\.stp\b/.test(r));
      expect(rules.filter(r => !KNOWN.some(k => r.includes(k))), f).toEqual([]);
      expect(rules.some(r => /dashed|dotted/.test(r)), f).toBe(false);
    }
  });
});

describe('記録の無い前の段階（stepForm の nr）：済みの形は、日付のある記録がある段階だけ', () => {
  const LAW = ['検討', '閣議決定', '国会審議', '成立', '公布', '施行'];
  const formsOf = (st: RowStage): string[] => LAW.map((_, i) => stepForm(st, i));

  it('いまの段階より前は、記録があれば済み（done）、無ければ記録なし（nr）。いまの段階の形は、記録の有無で変わらない。先の段階は空', () => {
    const st: RowStage = { n: 6, reached: 3, at: 3, word: '成立', recorded: [false, true, true, false, false, false] };
    expect(formsOf(st)).toEqual(['nr', 'done', 'done', 'now', '', '']);
    expect(formsOf({ ...st, recorded: [true, true, true, true, false, false] })).toEqual(['done', 'done', 'done', 'now', '', '']);
  });

  it('記録の有無を持たない段階（発表1件の動き）は、前の段階がどれも記録なし。済みの形（done）は出さない', () => {
    expect(formsOf({ n: 6, reached: 3, at: 3, word: '成立' })).toEqual(['nr', 'nr', 'nr', 'now', '', '']);
    expect(formsOf({ n: 6, reached: 0, at: 0, word: '検討' })).toEqual(['now', '', '', '', '', '']);
  });

  it('止まった段階より先は、これまでどおり止まった形（stp）', () => {
    expect(formsOf({ n: 6, reached: 2, at: 2, word: '参議院で否決', stopped: true, recorded: [true, false, true, false, false, false] })).toEqual(['done', 'nr', 'now', 'stp', 'stp', 'stp']);
  });

  it('行の段階の点の読み上げに添える一言：前の段階がどれも記録なしなら「前の段階の記録はありません」、一部なら段階の数。記録なしが無ければ空', () => {
    expect(unrecordedNote({ reached: 3, at: 3 })).toBe('前の段階の記録はありません');
    expect(unrecordedNote({ reached: 3, at: 3, recorded: [false, true, true, true] })).toBe('前の段階のうち1段階は、記録がありません');
    expect(unrecordedNote({ reached: 3, at: 3, recorded: [true, true, true, false] })).toBe('');
    expect(unrecordedNote({ reached: 0, at: 0 })).toBe('');
  });

  it('記録の有無がまだ分からないあいだ（unsure）は、点線の輪のまま、「記録なし」とも「前の段階の記録はありません」とも言わない', () => {
    const st: RowStage = { n: 6, reached: 2, at: 2, word: '国会審議', unsure: true };
    expect(unrecordedNote(st)).toBe('');
    expect(renderToStaticMarkup(createElement(StageDots, { st }))).toContain('（6段階のうち3段階め）');
    expect(renderToStaticMarkup(createElement(StageLine, { steps: LAW, st }))).not.toContain(UNRECORDED_MARK);
  });

  it('段階の線の記録なしの段階には、見える「記録なし」のことば。済みの段階には出さない', () => {
    const html = renderToStaticMarkup(createElement(StageLine, { steps: LAW, st: { n: 6, reached: 2, at: 2, word: '国会審議', recorded: [true, false, true, false, false, false] } }));
    const lis = [...html.matchAll(/<li[^>]*>(.*?)<\/li>/g)].map(m => m[1]!.replace(/<[^>]+>/g, ''));
    expect(lis.slice(0, 3)).toEqual(['検討', `閣議決定${UNRECORDED_MARK}`, '国会審議']);
    expect(UNRECORDED_MARK).toBe('記録なし');
  });

  it('記録なしの形の決まり（styles/kit.css）：点線の輪で、済みの塗りの点とは別の形。ハイコントラスト表示でも枠の色を CanvasText に', () => {
    const css = readFileSync(fileURLToPath(new URL('../styles/kit.css', import.meta.url)), 'utf8');
    expect(css).toMatch(/\.sg-d i\.unrec\{[^}]*border-style:dashed/);
    expect(css).toMatch(/\.life li\.unrec::after\{[^}]*border-style:dashed/);
    const forced = css.slice(css.indexOf('@media (forced-colors:active)'));
    expect(forced).toMatch(/\.sg-d i\.unrec,\.life li\.unrec::after\{border-color:CanvasText\}/);
  });

  it('記録なしの段階の class は、ほかの部品の class と重ならない（重なると、その部品の形が点に付く：「0件」の欄の .nr は display:grid と上下の余白）', () => {
    // 記録なしの段階の、行の点・段階の線の li・見える「記録なし」の class を、描いたものから引く
    const st: RowStage = { n: 3, reached: 2, at: 2, word: '成立', recorded: [false, true, false] };
    const dot = /<i [^>]*class="([^"]*)"/.exec(renderToStaticMarkup(createElement(StageDots, { st })))?.[1] ?? '';
    const line = renderToStaticMarkup(createElement(StageLine, { steps: ['国会審議', '可決', '成立'], st }));
    const li = /<li class="([^"]*)"/.exec(line)?.[1] ?? '';
    const mark = (new RegExp(`<span class="tk-d ([^"]*)">${UNRECORDED_MARK}</span>`).exec(line)?.[1]) ?? '';
    expect([dot, li, mark].every(Boolean)).toBe(true);
    // どのスタイルシートでも、これらの class は、段階の点（.sg-d i）・段階の線（.life li と .life の中の「記録なし」）にだけ使う
    const dir = fileURLToPath(new URL('../', import.meta.url));
    const sheets = [join(dir, 'styles.css'), ...readdirSync(join(dir, 'styles')).filter(f => f.endsWith('.css')).map(f => join(dir, 'styles', f))];
    const allowed = new Map<string, string[]>();
    for (const [c, at] of [[dot, '.sg-d i'], [li, '.life li'], [mark, '.life ']] as const) allowed.set(c, [...(allowed.get(c) ?? []), at]);
    const stray: string[] = [];
    for (const file of sheets) {
      const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const [cls, ats] of allowed) {
        for (const m of css.matchAll(new RegExp(`\\.${cls}(?![\\w-])`, 'g'))) {
          const k = m.index ?? 0;
          if (!ats.some(at => css.slice(k - at.length, k) === at)) stray.push(`${file.slice(dir.length)}: ${css.slice(Math.max(0, k - 20), k + cls.length + 1)}`);
        }
      }
    }
    expect(stray).toEqual([]);
  });
});

describe('いまの段階の日付が記録に無い段階の印（StageMark の undated）', () => {
  /** 段階の印の文（タグを除いたもの） */
  const textOf = (st: RowStage): string => renderToStaticMarkup(createElement(StageMark, { st })).replace(/<[^>]+>/g, '');

  it('点のあとに「日付は未記録」を添える（行の日付・一覧の日の見出しを、この段階の日と読ませない）。日付のある段階には添えない', () => {
    expect(UNDATED_MARK).toBe('日付は未記録');
    // 前の段階（国会審議）には記録がある（記録の無い前の段階の読み上げの一言は、別の確かめ：stepForm の nr）
    const r = [true, false, false, false];
    expect(textOf({ n: 4, reached: 1, at: 1, word: '成立', undated: true, recorded: r })).toBe('成立（4段階のうち2段階め）日付は未記録');
    expect(textOf({ n: 4, reached: 1, at: 1, word: '成立', recorded: r })).toBe('成立（4段階のうち2段階め）');
    expect(textOf({ n: 4, reached: 1, at: 1, word: '成立', undated: false, recorded: r })).toBe('成立（4段階のうち2段階め）');
    expect(textOf({ n: 4, reached: 1, at: 1, word: '成立', undated: true })).toBe('成立（4段階のうち2段階め。前の段階の記録はありません）日付は未記録');
  });
});

describe('同じ件の知らせへの1行（TwinLine）', () => {
  const twin: Twin = { item: update({ id: 'pubcomment:145210813', title: '「電気通信事業法第27条の3等の運用に関するガイドライン」の改正案に対する意見募集' }), source: 'e-Gov パブリック・コメント' };
  const textOf = (t: Twin, borrowed: boolean) => renderToStaticMarkup(createElement(TwinLine, { twin: t, borrowed }));

  it('相手の題は、相手の動きの番地へのリンク。締切を借りたときは、その締切が相手の記録であることを言う', () => {
    const html = textOf(twin, true);
    expect(html).toContain('<a class="lnk" href="#updates/pubcomment%3A145210813">');
    expect(html.replace(/<[^>]+>/g, '')).toBe(`締切の日は、同じ件を知らせているe-Gov パブリック・コメントの記録です。${twin.item.title}`);
    expect(textOf(twin, false).replace(/<[^>]+>/g, '')).toBe(`同じ件を、e-Gov パブリック・コメントでも知らせています。${twin.item.title}`);
  });

  it('相手の題をAIが書いていれば、題のリンクのあとに札（札の説明へのリンク）', () => {
    const html = textOf({ ...twin, item: { ...twin.item, enriched: 'ai' } }, false);
    expect(html).toMatch(/<\/a><a class="up-ai up-ai-l" href="#about\/about-rules"/);
  });
});

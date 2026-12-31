import { createElement, Fragment, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { dueView } from '../lib/due.ts';
import { Band, dueRow, Fold, Go, Ja, Local, MoreArea, MoreButton, Num, Nums, P, Prog, Row, Rows, Section, When } from './Kit.tsx';

const html = (el: ReactElement): string => renderToStaticMarkup(el);
/** 読む字だけ（折れ目 <wbr> と印を除く） */
const text = (s: string): string => s.replace(/<[^>]+>/g, '');
/** 形だけ（折れ目 <wbr> と、離さない所の印を除いた HTML）。折れ目の場所は、「文（Ja）と数（Num）」と lib/phrase.test.ts で確かめる */
const shape = (el: ReactElement): string =>
  html(el)
    .replaceAll('<wbr/>', '')
    .replace(/<\/?ja-[bt]>/g, '');

describe('文（Ja）と数（Num）', () => {
  it('折れ目を足しても、読む字は変わらない。あぶない字は、字のまま出す', () => {
    const out = html(createElement(Ja, { text: 'いま申請できそうな制度は、3件。' }));
    expect(out).toContain('<wbr/>');
    expect(text(out)).toBe('いま申請できそうな制度は、3件。');
    expect(html(createElement(Ja, { text: '<b>太字</b>の題' }))).not.toContain('<b>');
  });

  it('ブラウザーが自分で折る記号の所は、離さない（<ja-t>）。読む字は変わらない', () => {
    const out = html(createElement(Ja, { text: '「ガイドライン（案）」の意見を募集します～電子処方箋～', title: true }));
    expect(text(out)).toBe('「ガイドライン（案）」の意見を募集します～電子処方箋～');
    expect(out).toMatch(/<ja-t>[^<]*」の<\/ja-t>/);
    expect(out).toMatch(/<ja-t>[^<]*箋～<\/ja-t>$/);
    expect(html(createElement(Ja, { text: '児童手当' }))).toBe('児童手当');
  });

  it('長めのかっこ書きは、ひとまとまりの箱（<ja-b>）に。中の折れ目は、箱が列より長いときのため', () => {
    const out = html(createElement(Ja, { text: '両立支援等助成金（出生時両立支援コースほか）', title: true }));
    expect(out).toMatch(/助成金<wbr\/><ja-b>（出生時両立支援<wbr\/>.*<\/ja-b>$/);
    expect(text(out)).toBe('両立支援等助成金（出生時両立支援コースほか）');
    expect(html(createElement(Ja, { text: '一般コース（大企業）', title: true }))).not.toContain('<ja-b>');
    // 分けたものがまだ長いときは、箱の中の箱に（「（パブリック・コメント）」が入る列では、その中では折らない）
    expect(html(createElement(Ja, { text: '意見の募集（パブリック・コメント）について' }))).toMatch(/<ja-b><ja-b>.*（パブリック・.*<wbr\/>.*コメント）.*<\/ja-b><wbr\/>について<\/ja-b>$/);
  });

  it('外のサイトの矢印（tail）は、終わりの字と離さない', () => {
    const arrow = createElement('svg', { className: 'ext' });
    expect(html(createElement(Ja, { text: '衆議院のページで経過を見る', tail: arrow }))).toMatch(/<ja-t>見る<svg class="ext"><\/svg><\/ja-t>$/);
    expect(html(createElement(Ja, { text: '補助金事務局（商工会議所地区の補助金事務局）', title: true, tail: arrow }))).toMatch(/局）<svg class="ext"><\/svg><\/ja-t>(?:<\/ja-b>)?$/);
  });

  it('帯の答え・見出し・行の名前に渡した文字は、文節で折る。中の要素（数・リンク）は、そのまま', () => {
    const answer = createElement(Fragment, null, 'いま申請できそうな制度は、', createElement(Num, { n: 3, after: '件。' }));
    const band = html(createElement(Band, { title: '制度をさがす', answer }));
    expect(band).toContain('<p class="k-ans">いま申請できそうな<wbr/>制度は、<span class="nb"><span class="n">3</span>件。</span></p>');
    const sec = html(createElement(Section, { id: 'x', title: 'この設定でくらべた、27の制度', note: '近い順に、ならべています。' }));
    expect(sec).toContain('くらべた、<wbr/>27の<wbr/>制度</h2>');
    expect(sec).toContain('近い順に、<wbr/>');
    // 「補助金」などの前でも折れるのは、題（漢字の長い並びがある）だけ
    const row = html(createElement(Row, { name: 'ある県中小企業設備導入促進補助金', sub: '県内の中小企業', amount: '上限100万円' }));
    expect(row).toMatch(/<h3>[^<]+<wbr\/>/);
    const p = html(createElement(P, { className: 'k-sup', id: 'p1' }, '大阪府の', createElement('b', null, '個人事業主'), 'の設定で、くらべました。'));
    expect(p).toContain('<p class="k-sup" id="p1">');
    expect(p).toContain('<b>個人事業主</b>');
    expect(text(p)).toBe('大阪府の個人事業主の設定で、くらべました。');
  });

  it('数は3けたごとに「,」。前後のことばと離さない', () => {
    expect(html(createElement(Num, { n: 5826, before: '全部で', after: '件' }))).toBe('<span class="nb">全部で<span class="n">5,826</span>件</span>');
    expect(html(createElement(Num, { n: '0.4' }))).toBe('<span class="nb"><span class="n">0.4</span></span>');
    expect(html(createElement(Num, { n: 3, after: '件の' }))).toBe('<span class="nb"><span class="n">3</span>件の</span>');
  });

  it('数のあとのことばが長ければ、数につづく文節だけを離さず、そのあとは折れる（せまい画面で、枠の外へ出ないように）', () => {
    const out = html(createElement(Num, { n: 27, after: 'の制度とくらべます。' }));
    expect(out).toMatch(/^<span class="nb"><span class="n">27<\/span>の<\/span><wbr\/>制度と/);
    expect(text(out)).toBe('27の制度とくらべます。');
    expect(text(html(createElement(Num, { n: 5826, after: 'の事業のうち' })))).toBe('5,826の事業のうち');
  });
});

describe('いつまで（When・dueRow）', () => {
  it('残りの日数は大きな数、その下に日付。3けたからは、列に入る大きさ', () => {
    const near = html(createElement(When, { n: 2, date: '12月25日（金）', rest: '15時まで' }));
    expect(near).toContain('<p class="k-days"><span class="nb">あと<span class="n">2</span>日</span></p>');
    expect(text(near)).toBe('あと2日12月25日（金）15時まで');
    expect(html(createElement(When, { n: 99 }))).toContain('class="k-days"');
    expect(html(createElement(When, { n: 100 }))).toContain('class="k-days is-long"');
    // 数のほかの字（まだ数えている途中の「＋」など）があるときも、字の数で決める
    expect(html(createElement(When, { n: '94＋', before: '', after: '件' }))).toBe('<div class="k-when"><p class="k-days is-long"><span class="nb"><span class="n">94＋</span>件</span></p></div>');
  });

  it('年の付いた日付は、「2027年」のあとでだけ折れる。月・日・曜日は、1つのまとまり', () => {
    const next = html(createElement(When, { n: 15, date: '2027年1月7日（木）', rest: '17時まで' }));
    expect(next).toContain('<p class="k-date"><b class="nb">2027年</b><wbr/><ja-b><b class="nb">1月7日（木）</b><wbr/><span class="nb">17時まで</span></ja-b></p>');
    // 時刻が無ければ、「まで」だけが次の行に残らない
    const day = html(createElement(When, { n: 15, date: '2027年1月7日（木）', rest: 'まで' }));
    expect(day).toContain('<p class="k-date"><b class="nb">2027年</b><wbr/><span class="nb"><b class="nb">1月7日（木）</b>まで</span></p>');
    expect(html(createElement(When, { n: 2, date: '12月25日（金）' }))).toContain('<b><span class="nb">12月25日（金）</span></b>');
  });

  it('ずっと先の締切は、日付そのものを大きく', () => {
    const far = html(createElement(Row, { ...dueRow(dueView('2027-04-02', '2026-12-23', '17時')!), name: 'A' }));
    expect(far).toContain('<p class="k-days is-word is-day"><span class="nb">2027年</span><wbr/><span class="nb yd">4月2日（金）</span></p><p class="k-date">17時まで</p>');
    expect(far).toContain('--l:100%');
  });

  it('日付が無ければ、下の行を出さない', () => {
    expect(html(createElement(When, { word: '通年' }))).toBe('<div class="k-when"><p class="k-days is-word">通年</p></div>');
  });

  it('締切の見せ方（lib/due.ts）から、いつまで・朱・残りの日数の線をまとめて作る', () => {
    const soon = dueRow(dueView('2026-12-25', '2026-12-23', '15時')!);
    expect(soon).toMatchObject({ soon: true });
    expect(soon.line).toBeCloseTo(2 / 30);
    const row = html(createElement(Row, { ...soon, name: '制度の名前', act: null }));
    expect(row).toContain('class="k-row is-soon"');
    expect(row).toContain('--l:6.7%');
    expect(row).toContain('<i class="k-line" aria-hidden="true"></i>');
    // きょうとあしたは、ことばで
    expect(text(html(createElement(Row, { ...dueRow(dueView('2026-12-23', '2026-12-23')!), name: 'A' })))).toMatch(/^きょう/);
    expect(text(html(createElement(Row, { ...dueRow(dueView('2026-12-24', '2026-12-23')!), name: 'A' })))).toMatch(/^あした/);
  });
});

describe('行（Row）', () => {
  it('どの行も、いつまで → 名前とだれのため → 金額 → ボタン の順。測らない行に線は無い', () => {
    const out = shape(createElement(Row, { id: 'r1', when: createElement(When, { word: '通年' }), name: '児童手当', sub: '子を育てる人', amount: '月1万円', act: createElement('button', { type: 'button' }, 'ひらく') }));
    expect(out.replace(/<div class="k-act">.*/, '')).toBe(
      '<li class="k-row" id="r1"><div class="k-when"><p class="k-days is-word">通年</p></div><div class="k-name"><h3>児童手当</h3><p class="k-sub">子を育てる人</p></div><p class="k-amt">月1万円</p>'
    );
    expect(out).not.toContain('k-line');
  });

  it('金額が公表されていなければ、その言い方を静かに。金額の列を使わない行（法案・予算）は、列ごと無い', () => {
    expect(shape(createElement(Row, { when: null, name: 'A', noAmount: '上限額は公募要領で' }))).toContain('<p class="k-amt is-none">上限額は公募要領で</p>');
    const law = html(createElement(Row, { when: null, name: 'A', wide: true, act: null }));
    expect(law).toContain('class="k-row is-law"');
    expect(law).not.toContain('k-amt');
  });

  it('名前の見出しの段は、小見出しの下では h4。金額が false でも、公表されていない言い方を出す', () => {
    const row = html(createElement(Row, { name: '支出先', level: 4, nameId: 'n1', amount: false, noAmount: '金額の記録なし' }));
    expect(row).toContain('<h4 id="n1">支出先</h4>');
    expect(row).toMatch(/<p class="k-amt is-none">金額の(<wbr\/>)?記録なし<\/p>/);
    expect(html(createElement(Row, { name: '支出先' }))).toContain('<h3>支出先</h3>');
  });

  it('いつまで・ボタンの列は、渡さなければ列ごと無い。null は、列だけ空ける', () => {
    const list = shape(createElement(Row, { name: '事業の名前', nameId: 'n1', amount: '12億円' }));
    expect(list).toBe('<li class="k-row no-when no-act" aria-labelledby="n1"><div class="k-name"><h3 id="n1">事業の名前</h3></div><p class="k-amt">12億円</p></li>');
    const empty = html(createElement(Row, { when: null, name: 'A', act: null }));
    expect(empty).toContain('<li class="k-row"><div class="k-when"></div>');
    expect(empty).toContain('<div class="k-act"></div>');
  });

  it('行全体を押せる形：名前がリンクか、開くボタン', () => {
    const link = shape(createElement(Row, { go: true, name: createElement(Go, { href: '#project/1', children: '事業の名前' }) }));
    expect(link).toContain('class="k-row no-when no-act is-go"');
    expect(link).toContain('<h3><a class="k-go" href="#project/1">事業の名前</a></h3>');
    const open = html(createElement(Go, { open: true, controls: 'b1', onClick: () => undefined, children: '題' }));
    expect(open).toBe('<button class="k-go" type="button" aria-expanded="true" aria-controls="b1">題</button>');
  });

  it('くわしく：どの行のものかを読み上げ、開いたら「とじる」。中身の入れ物は、閉じていても文書にある', () => {
    const b = (open: boolean): string => html(createElement(MoreButton, { open, controls: 'm1', of: '児童手当', onClick: () => undefined }));
    expect(b(false)).toBe('<button class="lnk k-more-b" type="button" aria-expanded="false" aria-controls="m1">くわしく<span class="sr">：児童手当</span></button>');
    expect(b(true)).toContain('aria-expanded="true" aria-controls="m1">とじる');
    expect(html(createElement(MoreArea, { id: 'm1', open: false, children: '中身' }))).toBe('<div class="k-more" id="m1" hidden=""></div>');
    expect(html(createElement(MoreArea, { id: 'm1', open: true, label: '児童手当のくわしい中身', children: '中身' }))).toBe('<div class="k-more" id="m1" role="region" aria-label="児童手当のくわしい中身">中身</div>');
  });

  it('行の並びは、順番に意味があれば ol', () => {
    expect(html(createElement(Rows, { ordered: true, label: '締切の近い順', children: null }))).toBe('<ol class="k-rows" aria-label="締切の近い順"></ol>');
    expect(html(createElement(Rows, { children: null }))).toBe('<ul class="k-rows"></ul>');
  });
});

describe('帯（Band）・メニュー（Local）・節（Section）', () => {
  it('帯は、この画面に1つの h1 と、答えの1文。ふちの線は、読み上げない', () => {
    const out = html(createElement(Band, { title: 'ウォッチ', answer: '前回から、動きはありません。' }));
    expect(out.match(/<h1>/g)).toHaveLength(1);
    expect(out).toContain('<div class="k-band-a is-wide">');
    expect(text(out)).toContain('前回から、動きはありません。');
    expect(out).toMatch(/<svg class="k-rim"[^>]* aria-hidden="true"/);
    expect(html(createElement(Band, { title: 'A', action: 'B' }))).toContain('<div class="k-band-a">');
  });

  it('メニュー：節へ移るものと切りかえはボタン（アドレスは変えない）、ほかの画面へはリンク。数には、読み上げの単位を添える', () => {
    const out = html(
      createElement(Local, {
        label: 'この画面の中',
        items: [
          { label: '締切', n: 3, to: 'w-due' },
          { label: 'あなたに合う制度', short: '合う制度', on: true, go: () => undefined },
          { label: '記録の保存', href: '#me/keep' }
        ]
      })
    );
    expect(out).toContain('<nav aria-label="この画面の中">');
    expect(out).toContain('<button type="button">締切<span class="n">3<span class="sr">件</span></span></button>');
    expect(out).toContain('<button type="button" aria-pressed="true"><span class="k-long">あなたに合う制度</span><span class="k-local-s">合う制度</span></button>');
    expect(out).toContain('<a href="#me/keep">記録の保存</a>');
    expect(out).not.toMatch(/href="#(?:w-due)"/);
  });

  it('切りかえだけのメニューは、案内ではなく、名前の付いたまとまり', () => {
    const out = html(createElement(Local, { label: '表示する制度', className: 'seg-in', items: [{ label: 'A', on: true, go: () => undefined }, { label: 'B', on: false, go: () => undefined, id: 'm-b' }] }));
    expect(out).toContain('<div class="seg-in" role="group" aria-label="表示する制度"><ul class="k-local">');
    expect(out).toContain('<button id="m-b" type="button" aria-pressed="false">B</button>');
    expect(out).not.toContain('<nav');
  });

  it('答えの入れ物に、id や、変わったら読み上げる印を付けられる', () => {
    expect(html(createElement(Band, { title: 'A', answer: 'B', block: { id: 'w-digest', tabIndex: -1, 'aria-live': 'polite' } }))).toContain('<div id="w-digest" tabindex="-1" aria-live="polite"><p class="k-ans">B</p></div>');
  });

  it('答えの上の題は、文字なら p に、見出しなら、そのまま置く', () => {
    expect(shape(createElement(Band, { title: 'A', top: '制度の名前' }))).toContain('<p class="k-top">制度の名前</p>');
    expect(html(createElement(Band, { title: 'A', top: createElement('h2', { className: 'k-top' }, '制度の名前') }))).toContain('<h2 class="k-top">制度の名前</h2>');
  });

  it('節の数は、字の数で大きさを決める（左の列に単位まで入るように）。操作で変わる数は、読み上げる', () => {
    const cnt = (n: number | string, live = false): string => /<p class="(k-cnt[^>]*)>/.exec(html(createElement(Section, { id: 'x', title: 'X', n, live })))![1]!;
    expect(cnt(613)).toBe('k-cnt"');
    expect(cnt(5826)).toBe('k-cnt is-l"');
    expect(cnt(19632)).toBe('k-cnt is-xl"');
    expect(cnt(12, true)).toBe('k-cnt" role="status"');
  });

  it('節は、見出しの名前で読み上げられる。数の無い節・0件の節も出せる', () => {
    const out = shape(createElement(Section, { id: 'w-due', title: '締切', n: 0, note: '近い順。' }));
    expect(out).toContain('<section class="k-sec" id="w-due" aria-labelledby="w-due-h">');
    expect(out).toContain('<h2 id="w-due-h">締切</h2><p class="k-cnt"><span class="nb"><span class="n">0</span>件</span></p><p class="k-note">近い順。</p>');
    expect(html(createElement(Section, { id: 'x', title: 'X' }))).not.toContain('k-cnt');
  });
});

describe('いくつのうち、いくつ（Prog）・たたんだ中身（Fold）', () => {
  it('すんだ数だけ塗り、残りは空き。読みは、ことばで', () => {
    const out = html(createElement(Prog, { done: 2, all: 4, children: '書類は、4つのうち2つそろいました。' }));
    expect(out.match(/class="is-on"/g)).toHaveLength(2);
    expect(out.match(/<i/g)).toHaveLength(4);
    expect(text(out)).toBe('書類は、4つのうち2つそろいました。');
  });

  it('ならんだ大きな数は、ことばの下に。行き先があれば、ことばがリンク', () => {
    expect(shape(createElement(Nums, { items: [{ label: 'いま申請できそう', n: 3, href: '#find' }, { label: '支出先', n: 19632, unit: '法人' }] }))).toBe(
      '<ul class="k-nums"><li><a href="#find">いま申請できそう</a><span class="nb"><span class="n">3</span>件</span></li><li>支出先<span class="nb"><span class="n">19,632</span>法人</span></li></ul>'
    );
  });

  it('たたんだ中身は、閉じているあいだも文書にあり、ボタンが開いているかを伝える', () => {
    const out = html(createElement(Fold, { label: '使いみちの説明', children: '中身' }));
    const id = /aria-controls="([^"]+)"/.exec(out)?.[1];
    expect(out).toContain('aria-expanded="false"');
    expect(out).toContain(`<div class="k-fold-b" id="${id}" hidden="">中身</div>`);
  });
});

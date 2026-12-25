/** 2つ以上の制度をならべて聞かれたとき（chat/sides.ts の見分けと、local.ts の ansSides の答え）。制度は、実際のデータ */
import { describe, expect, it } from 'vitest';
import { statusLine } from '../lib/find.ts';
import { acts, ask, ctxOf, open, prog, today } from '../test/realData.ts';
import { sidesAsk } from './sides.ts';

const read = (q: string) => sidesAsk(q, ctxOf(open()));
const ids = (q: string): string[][] | undefined => read(q)?.sides.map(s => s.ps.map(p => p.id));
const JIDOU = '児童手当';
const JIFU = '児童扶養手当';

describe('ならべて聞かれた制度の見分け（sidesAsk）', () => {
  it('名前・ほかの呼び方・前の名前を、「と」「、」「か」などでならべたもの', () => {
    for (const q of ['児童手当と児童扶養手当のちがいは？', '児童手当と児童扶養手当の違いを教えて', '児童手当と児童扶養手当はどう違うの？', '児童手当と児童扶養手当は？', '児童手当と児童扶養手当', '「児童手当」と「児童扶養手当」との違いって何？', '児童手当、児童扶養手当、違いは？', '児童手当 児童扶養手当 違い', '児童手当と児童扶養手当を比べて', '児童手当と児童扶養手当は同じ？', '児童手当と児童扶養手当の差は？', '子ども手当と母子手当のちがいは？', 'じゃあ、児童手当とひとり親手当のちがいは？'])
      expect(ids(q), q).toEqual([['jidou'], ['jifu']]);
    expect(ids('住居確保給付金か生活保護か、どっちを使えばいい？')).toEqual([['jukyo'], ['seiho']]);
    expect(ids('児童手当、児童扶養手当、生活保護のちがいは？')).toEqual([['jidou'], ['jifu'], ['seiho']]);
    expect(ids('デジタル化・AI導入補助金と業務改善助成金を比べて')).toEqual([['it-dx'], ['gyomu']]);
    // 1つの名前が、2つ以上の制度にあたるとき。型だけを言ったとき
    expect(ids('持続化補助金とIT導入補助金、どっちがいい？')).toEqual([['jizoku-p', 'jizoku-tsujo'], ['it-dx']]);
    expect(ids('持続化補助金の創業型と一般型のちがいは？')).toEqual([['jizoku-p'], ['jizoku-tsujo']]);
    expect(ids('創業型と一般型のちがいは？')).toEqual([['jizoku-p'], ['jizoku-tsujo']]);
    // 年を付けた名前、略した名前
    expect(ids('IT導入補助金2025 vs 業務改善助成金')).toEqual([['it-dx'], ['gyomu']]);
    expect(ids('もの補助と雇調金はどっちが簡単？')).toEqual([['shinmono'], ['koyouchousei']]);
    expect(ids('育休給付と傷病手当のちがいは？')).toEqual([['ikukyu'], ['shoubyou']]);
    expect(ids('創業融資と持続化補助金創業型、どっちがいい？')).toEqual([['jfc-sogyo'], ['jizoku-p']]);
  });
  it('何を聞いているか', () => {
    for (const [q, want] of [
      ['児童手当と児童扶養手当のちがいは？', 'compare'],
      ['児童手当と児童扶養手当はどっちが多くもらえる？', 'compare'],
      ['児童手当と児童扶養手当の締切は？', 'compare'],
      ['児童手当と児童扶養手当、締切が早いのはどっち？', 'compare'],
      ['持続化補助金とIT導入補助金はまだ間に合う？', 'compare'],
      ['持続化補助金とIT導入補助金、どっちがいい？', 'best'],
      ['業務改善助成金と雇用調整助成金はどちらがお得？', 'best'],
      ['住居確保給付金と生活保護、どちらを選べばいい？', 'best'],
      ['うちは持続化補助金とIT導入補助金どっちが使える？', 'best'],
      ['持続化補助金とIT導入補助金だと、どっち？', 'best'],
      ['持続化補助金とIT導入補助金、どっちが通りやすい？', 'best'],
      ['児童手当、児童扶養手当、生活保護、どれがいい？', 'best'],
      ['児童手当と児童扶養手当は両方もらえる？', 'both'],
      ['児童手当と児童扶養手当は一緒にもらえますか？', 'both'],
      ['持続化補助金とIT導入補助金は併用できる？', 'both'],
      ['児童手当は生活保護でももらえる？', 'both'],
      ['持続化補助金とIT導入補助金の必要な書類は？', 'papers'],
      ['児童手当と児童扶養手当の両方の書類は？', 'papers'],
      ['持続化補助金とIT導入補助金の申請方法は？', 'papers']
    ] as const)
      expect(read(q)?.want, q).toBe(want);
  });
  it('この規則の知らない話題も、ならべた名前のあとにあれば読む。予算・動き・ウォッチの頼みは、読まない', () => {
    for (const [q, topic] of [['児童手当と児童扶養手当の所得制限は？', '所得制限'], ['児童手当と児童扶養手当の窓口はどこ？', '窓口'], ['持続化補助金とIT導入補助金、採択率が高いのはどっち？', '採択率']] as const) expect(read(q)?.topic, q).toBe(topic);
    for (const q of ['児童手当と児童扶養手当の対象者のちがいは？', '児童手当と児童扶養手当の支給額は？', '児童手当と児童扶養手当のちがいは？']) expect(read(q), q).toMatchObject({ want: 'compare', topic: '' });
  });
  it('くらべることばがあれば、片方の名前が一覧に無くても。無い名前は、空の並び', () => {
    expect(ids('児童手当と特別児童扶養手当のちがいは？')).toEqual([['jidou'], []]);
    expect(read('省エネ家電買替支援金と持続化補助金、どっちがいい？')?.sides[0]).toEqual({ said: '省エネ家電買替支援金', ps: [] });
    expect(ids('住宅ローン控除と児童手当のちがいは？')).toEqual([[], ['jidou']]);
    expect(ids('生活保護と年金のちがいは？')).toEqual([['seiho'], []]);
    // 国の予算の額のことかもしれない
    for (const q of ['生活保護と年金は？', '生活保護と年金はどちらが多い？', '生活保護と年金の予算のちがいは？']) expect(read(q), q).toBeNull();
  });
  it('ほかのことを聞いた質問は、読まない', () => {
    for (const q of ['児童手当は？', '児童手当と生活保護をウォッチして', '児童手当と児童扶養手当の予算は？', '児童手当と児童扶養手当の改正は？', '児童手当と児童扶養手当の最近の動きは？', '児童手当と児童扶養手当の法律は？', '児童手当と児童扶養手当の金額が変わったら教えて', '児童手当と児童扶養手当の締切を知らせて', '児童手当と児童扶養手当の申請が始まったら教えて', '防衛費と教育費はどちらが多い？', '補助金と助成金のちがいは？', '国民年金と厚生年金のちがいは？', '健康保険と雇用保険のちがいは？', '出産と育休で使える制度は？', 'ひとり親手当は？', 'デジタル化・AI導入補助金は？', '高等教育の修学支援新制度（授業料等の減免と給付型奨学金）は？', '児童手当と物価高の給付は？'])
      expect(read(q), q).toBeNull();
  });
});

describe('ならべて聞かれた制度の答え', () => {
  const MORE = 'くわしい条件は、下のボタンで開く制度の中で見られます。申請の前に、公式ページで最新の条件を確かめてください。';
  const LEAD = '対象・金額・いまの状態は、それぞれ次のとおりです。';
  /** 1つの制度の行 */
  const row = (id: string, who: string, amt: string, note?: string): string =>
    [`・${prog(id).name}`, ...(note ? [`　${note}`] : []), `　対象：${who}`, `　金額：${amt}`, `　いまの状態：${statusLine(prog(id), today).replace(/。?$/, '。')}`].join('\n');
  const states = (...names: string[]) => names.map(id => `・${prog(id).name}：${statusLine(prog(id), today).replace(/。?$/, '。')}`);
  const openers = (...names: string[]) => names.map(id => ({ label: `「${prog(id).name}」を開く`, run: { kind: 'program', id } }));

  it('ちがいは？：どちらも、同じ順（対象・金額・いまの状態）で並べ、開くボタンを1つずつ。画面は動かさない', () => {
    const a = ask('児童手当と児童扶養手当のちがいは？');
    const [w, of] = prog('jifu').short!.who!.split('。金額は、');
    expect(a.text).toBe([LEAD, row('jidou', prog('jidou').short!.who!, prog('jidou').short!.amt!), row('jifu', w!, `${prog('jifu').short!.amt}（${of}）`), MORE].join('\n'));
    expect(a.action).toBeUndefined();
    expect(a.actions).toEqual(openers('jidou', 'jifu'));
    expect(a.sources?.map(s => s.name)).toEqual([JIDOU, JIFU]);
    expect(ask('児童手当と児童扶養手当は？')).toEqual(a);
  });
  it('どっちがいい？：このサイトでは決められないことと、くらべるところを先に。1つの名前にあたる制度は、どれも並べる。前の名前には、その文を添える', () => {
    const a = ask('持続化補助金とIT導入補助金、どっちがいい？');
    expect(a.text.split('\n')[0]).toBe('どちらがいいかは、このサイトでは決められません。対象にあたるか、いま申し込めるか、いくら出るかをくらべてください。');
    expect(a.text).toContain(`・${prog('it-dx').name}\n　${prog('it-dx').nameNote}\n　対象：`);
    expect(a.actions).toEqual(openers('jizoku-p', 'jizoku-tsujo', 'it-dx'));
    expect(a.action).toBeUndefined();
    expect(ask('児童手当、児童扶養手当、生活保護、どれがいい？').text).toMatch(/^どれがいいかは、/);
  });
  it('ほかの呼び方で言った制度には、それにあたる国の制度だと添える。名前の似た別の補助金には、別のものだと添える', () => {
    expect(ask('生活保護と失業保険のちがいは？').text).toContain(`・${prog('kihon').name}\n　「失業保険」にあたる国の制度です。\n　対象：`);
    expect(ask('ものづくり補助金とIT導入補助金のちがいは？').text).toContain(`・${prog('shinmono').name}\n　${prog('shinmono').nameNote}\n　対象：`);
  });
  it('両方もらえる？：制度ごとの条件で決まることを先に', () => {
    expect(ask('児童手当と児童扶養手当は両方もらえる？').text.split('\n')[0]).toBe('いっしょに使えるかどうかは、制度ごとの条件で決まります。下のボタンで開く制度の条件と、それぞれの窓口で確かめてください。');
  });
  it('この規則の知らない話題には、答えられないと先に', () => {
    const a = ask('児童手当と児童扶養手当の所得制限は？');
    expect(a.text.split('\n')[0]).toBe('「所得制限」のことは、決まった規則では答えられません。対象・金額・いまの状態は、それぞれ次のとおりです。');
    expect(a.actions).toEqual(openers('jidou', 'jifu'));
  });
  it('必要な書類は？：1つずつ聞く聞き方と、それぞれの受付の状態、開くボタン', () => {
    const a = ask('業務改善助成金とIT導入補助金の必要な書類は？');
    expect(a.text).toBe([`提出先とそろえる書類は、制度ごとにちがいます。「${prog('gyomu').name}の必要な書類は？」のように、1つずつ聞いてください。`, ...states('gyomu', 'it-dx')].join('\n'));
    expect(a.actions).toEqual(openers('gyomu', 'it-dx'));
    // その聞き方で、そろえるものを答える
    expect(ask(`${prog('gyomu').name}の必要な書類は？`).text).toMatch(/そろえるものは|必要だったものは/);
  });
  it('同じ制度の2つの名前：どの制度のことかを言って、その制度の答え', () => {
    for (const q of ['子ども手当と児童手当のちがいは？', '児童手当と子ども手当は同じ？', '子ども手当って児童手当のこと？']) expect(ask(q).text, q).toMatch(/^「子ども手当」にあたる国の制度は、児童手当です。\n児童手当は、/);
    expect(ask('IT導入補助金とデジタル化・AI導入補助金のちがいは？').text.startsWith(`「IT導入補助金」にあたる国の制度は、${prog('it-dx').name}です。${prog('it-dx').nameNote}\n`)).toBe(true);
    // もう片方のことばも、その制度の名前の中にある
    expect(ask('雇用保険と失業保険のちがいは？').text.startsWith(`「失業保険」にあたる国の制度は、${prog('kihon').name}です。\n`)).toBe(true);
    // 2つとも、いまは無い補助金の名前（別の補助金を載せている）
    expect(ask('ものづくり補助金と新事業進出補助金のちがいは？').text).toMatch(/^載せているのは、名前の似た、/);
  });
  it('片方が一覧に無い名前なら、無いと先に言って、載せているほうを', () => {
    const a = ask('児童手当と特別児童扶養手当のちがいは？');
    expect(a.text).toBe(['「特別児童扶養手当」という名前の制度は、このサイトの制度の一覧にはありません。載せている制度は、次のとおりです。', row('jidou', prog('jidou').short!.who!, prog('jidou').short!.amt!), MORE].join('\n'));
    expect(acts(a)[0]).toEqual(openers('jidou')[0]);
    expect(acts(a)[1]).toEqual({ label: '「特別児童扶養手当」でさがす', run: { kind: 'search', query: '特別児童扶養手当' } });
  });
  it('1つの名前が2つ以上の制度にあたるとき（持続化補助金の、創業型と一般型）も、額・対象を聞かれたら、同じ形で。受付を聞かれたら、受付の文だけ', () => {
    const two = ['jizoku-p', 'jizoku-tsujo'];
    const rows = two.map(id => row(id, prog(id).short!.who!, prog(id).short?.amt ?? prog(id).amt));
    for (const q of ['持続化補助金はいくら出る？', '持続化補助金の金額は？', '持続化補助金は？', '持続化補助金の対象は？', '持続化補助金に応募できる条件は？', '持続化補助金は何に使える？', '持続化補助金を使って広告を出したい']) {
      const a = ask(q);
      expect(a.text, q).toBe(['名前の合う制度は、2件あります。対象・金額・いまの状態は、それぞれ次のとおりです。', ...rows, MORE].join('\n'));
      expect(a.actions, q).toEqual(openers(...two));
      expect(a.action, q).toBeUndefined();
      expect(a.sources?.map(s => s.name), q).toEqual(two.map(id => prog(id).name));
    }
    for (const q of ['持続化補助金の必要な書類は？', '持続化補助金はどこに申請する？']) {
      expect(ask(q).text, q).toBe([`提出先とそろえる書類は、制度ごとにちがいます。「${prog('jizoku-p').name}の必要な書類は？」のように、1つずつ聞いてください。`, ...states(...two)].join('\n'));
      expect(ask(q).actions, q).toEqual(openers(...two));
    }
    for (const q of ['持続化補助金の締切は？', '持続化補助金はまだ申し込める？']) expect(ask(q).text.split('\n').slice(0, 2), q).toEqual(states(...two));
  });
  it('年だけ・「補助金の」のあとのことばだけでは、名前に同じ字のある制度のことにしない', () => {
    for (const q of ['2026年の補助金は？', '2025年の補助金は？', '2026年の動きは？', '2025年の法律は？', '2026', '2026-12-05', '補助金の補助率は？', '補助金の規模は？']) {
      expect(ask(q).text, q).not.toMatch(/^・|^名前の合う制度は/);
      expect(ask(q).text, q).not.toContain(prog('gx-p').statusText);
    }
    // 名前の中の年は、これまでどおり
    expect(ask('デジタル化・AI導入補助金2026は？').text.startsWith(prog('it-dx').name)).toBe(true);
    expect(ask('GX地域共創補助金2026とは？').text.startsWith(prog('gx-p').name)).toBe(true);
  });
  it('「この制度と児童手当のちがいは？」：開いている制度（申請の準備でも）と、ならべる', () => {
    for (const hash of ['find/jidou', 'apply/jidou'])
      for (const q of ['この制度と児童扶養手当のちがいは？', 'これと児童扶養手当はどう違う？']) expect(ask(q, open(hash)), `${hash} ${q}`).toEqual(ask('児童手当と児童扶養手当のちがいは？'));
    expect(ask('児童扶養手当とこの制度、どっちがいい？', open('find/jidou')).actions).toEqual(openers('jifu', 'jidou'));
    // どの制度も開いていなければ、名前で言った制度だけ
    expect(ask('この制度と児童手当のちがいは？').text).toMatch(/^児童手当は、/);
  });
  it('お金の種類のちがい（「補助金と助成金のちがいは？」）は、説明を載せていないと言う。制度の一覧で答えない', () => {
    for (const [q, a, b] of [['補助金と助成金のちがいは？', '補助金', '助成金'], ['給付金と補助金の違いを教えて', '給付金', '補助金'], ['補助金と融資はどう違うの？', '補助金', '融資'], ['助成金と補助金、どっちがいい？', '助成金', '補助金'], ['補助金と助成金の差は？', '補助金', '助成金']] as const) {
      const r = ask(q);
      expect(r.text, q).toBe(`「${a}」と「${b}」のちがいの説明は、このサイトには載せていません。制度ごとの対象と金額は、「制度をさがす」で見られます。`);
      expect(r.actions, q).toEqual([{ label: '「制度をさがす」を表示', run: { kind: 'programs', aud: 'all' } }]);
      expect(r.action, q).toBeUndefined();
    }
    for (const q of ['補助金と助成金は？', 'いま受付中の補助金と助成金は？', '補助金や助成金で使えるものは？']) expect(ask(q).text, q).not.toContain('ちがいの説明');
  });
  it('ほかの答えは変わらない', () => {
    expect(ask('防衛費と教育費はどちらが多い？').text).toContain('当初予算の額です。');
    expect(ask('生活保護と年金は？').text).toContain('当初予算の額です。');
    expect(ask('児童手当と生活保護をウォッチして').text).toMatch(/^名前に当たる制度が、2件あります。/);
  });
});

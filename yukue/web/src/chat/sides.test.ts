/** 2つ以上の制度をならべて聞かれたとき（chat/sides.ts の見分けと、local.ts の ansSides の答え）。制度は、実際のデータ */
import { describe, expect, it } from 'vitest';
import { shortName } from '../lib/due.ts';
import { statusLine } from '../lib/find.ts';
import { acts, ask, ctxOf, open, prog, today } from '../test/realData.ts';
import { sidesAsk } from './sides.ts';

const read = (q: string) => sidesAsk(q, ctxOf(open()));
const ids = (q: string): string[][] | undefined => read(q)?.sides.map(s => s.ps.map(p => p.id));
const JIDOU = '児童手当';
const JIFU = '児童扶養手当';

describe('ならべて聞かれた制度の見分け（sidesAsk）', () => {
  it('実際の制度の、どの2つを、どの呼び方（名前・短い名前・回やかっこのない名前・ほかの呼び方）で言っても、2つとも', () => {
    const { model } = ctxOf(open());
    const says = model.programs.map(p => ({ id: p.id, names: [...new Set([p.name, shortName(p), p.name.replace(/（[^（）]*）|第\d+回|20\d\d/g, ''), ...(p.aka ?? [])])] }));
    const tails = ['のちがいは？', 'はいくら出る？', '、どっちがいい？', 'はいつ振り込まれる？'];
    for (const [i, a] of says.entries())
      for (const [j, b] of says.entries())
        for (const [k, name] of a.names.entries()) {
          if (a === b) continue;
          const q = `会社をやめたばかりです。${name}と${b.names[(i + k) % b.names.length]}${tails[(i + j + k) % tails.length]}`;
          const got = ids(q);
          expect(got?.length, q).toBe(2);
          expect([got![0]!.includes(a.id), got![1]!.includes(b.id)], q).toEqual([true, true]);
        }
  });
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
      ['持続化補助金とIT導入補助金の申請方法は？', 'papers'],
      ['児童手当と児童扶養手当の窓口はどこ？', 'papers'],
      ['児童手当と児童扶養手当はどこに申請する？', 'papers'],
      ['児童手当と児童扶養手当はどれくらいもらえる？', 'compare'],
      ['児童手当をもらいながら児童扶養手当ももらえる？', 'both'],
      ['家賃が高いので、住居確保給付金と生活保護、どっちがいい？', 'best']
    ] as const)
      expect(read(q)?.want, q).toBe(want);
  });
  it('並べる行に無い話題は、名前のあとの、漢字・カタカナのことばだけ', () => {
    for (const [q, topic] of [['児童手当と児童扶養手当の所得制限は？', '所得制限'], ['児童手当と児童扶養手当は年齢制限ある？', '年齢制限'], ['持続化補助金とIT導入補助金、採択率が高いのはどっち？', '採択率'], ['児童手当と児童扶養手当の支給日は？', '支給日']] as const) expect(read(q)?.topic, q).toBe(topic);
    // 聞き方のことばや、並べた行にあることは、話題ではない
    for (const t of ['の違いを簡単に教えて', 'の違いをわかりやすく', 'の違いを一言で', '、どっちにしよう', '、どっちを申請すべき？', 'の一覧', 'の概要は？', 'の内容は？', 'の公式ページは？', 'は現在受付中？', 'のような手当は？', 'は今年ももらえる？']) expect(read(`児童手当と児童扶養手当${t}`)?.topic, t).toBe('');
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
  it('名前が2つあれば、そのあとの聞き方・前の文・あいだのことばは、何でもよい', () => {
    const tails = 'はいくら出る？|はどれくらい？|はどのくらいもらえる？|はどれだけ出る？|はいくらずつ？|はいつ振り込まれる？|はいつ支給される？|は所得制限ある？|は私も対象？|はうちももらえる？|は今も受付してる？|はいま受付中？|って両方もらっていいの？|は二重に受け取れる？|は重複して申請できる？|は併用可能？|で迷っています|を見せて|を並べて|を表にして|はもう終わった？|は続く？|の違いを簡単に教えて|、どっちを申請すべき？';
    for (const t of tails.split('|')) expect(ids(`児童手当と児童扶養手当${t}`), t).toEqual([['jidou'], ['jifu']]);
    for (const q of [
      '母子家庭です。児童手当と児童扶養手当はどちらももらえますか？',
      'シングルマザーだけど児童手当と児童扶養手当両方もらえる？',
      '児童手当はもらってるけど児童扶養手当ももらえる？',
      '児童手当をもらっていても、児童扶養手当はもらえる？',
      '離婚したら児童手当と児童扶養手当はどうなる？',
      '児童手当制度と児童扶養手当制度のちがいは？'
    ])
      expect(ids(q), q).toEqual([['jidou'], ['jifu']]);
    expect(ids('創業したばかりですが、持続化補助金とIT導入補助金のどちらがいいですか？')).toEqual([['jizoku-p', 'jizoku-tsujo'], ['it-dx']]);
    // 載せていない回を言っていれば、載せている回の制度のことではない
    expect(read('持続化補助金（創業型）第5回と児童手当は？')).toBeNull();
    expect(ids('持続化補助金（一般型 通常枠）第20回と児童手当は？')).toEqual([['jizoku-tsujo'], ['jidou']]);
    // （名前に同じことばのある制度を、並べるだけ。chat/local.ts の ansTopic）
    const fifth = ask('「持続化補助金（創業型）第5回の公募」をわかりやすく説明して');
    expect(fifth.action).toBeUndefined();
    expect(fifth.text.split('\n')[0]).toBe('名前や説明に「持続化補助金」とある制度は、2件です。');
    // ほかの名前の一部・法律の名前は、その制度ではない
    expect(read('特別児童扶養手当と児童手当は？')).toBeNull();
    expect(read('児童手当法と児童扶養手当法のちがいは？')).toBeNull();
  });
  it('略した名前・名前の一部も、その制度。見つからないと言うのは、どの制度の名前にも当たらないときだけ', () => {
    for (const w of ['小規模持続化補助金', '持続化']) expect(ids(`${w}とIT導入補助金、どっちがいい？`), w).toEqual([['jizoku-p', 'jizoku-tsujo'], ['it-dx']]);
    expect(ids('IT補助金と業務改善助成金、どっちがいい？')).toEqual([['it-dx'], ['gyomu']]);
    expect(ids('雇用保険と傷病手当金のちがいは？')).toEqual([['kihon'], ['shoubyou']]);
    expect(ids('失業給付金と傷病手当金のちがいは？')).toEqual([['kihon'], ['shoubyou']]);
    expect(ids('修学支援新制度と高校無償化のちがいは？')).toEqual([['koutou-shugaku'], ['shugaku']]);
    expect(ids('奨学金と高校無償化のちがいは？')).toEqual([['koutou-shugaku'], ['shugaku']]);
    expect(ids('育休と児童手当のちがいは？')).toEqual([['ikukyu'], ['jidou']]);
    expect(ids('求職者支援と失業保険のちがいは？')).toEqual([['kyushokusha'], ['kihon']]);
    // 似ているだけの、ちがう制度
    for (const w of ['生活支援金', '出産手当金', '持続化給付金', '人材確保等支援助成金', '就学援助', '家賃補助']) expect(ids(`${w}と児童手当のちがいは？`), w).toEqual([[], ['jidou']]);
    // 前の文は、名前ではない。お金の種類・人・年のことばも
    expect(read('シングルマザーだけど自立支援手当と児童扶養手当、両方もらえる？')?.sides[0]).toEqual({ said: '自立支援手当', ps: [] });
    for (const q of ['児童手当と助成金のちがいは？', '会社員と自営業で児童手当のちがいは？', '去年と今年の児童手当のちがいは？']) expect(read(q), q).toBeNull();
  });
  it('ほかのことを聞いた質問は、読まない', () => {
    for (const q of ['児童手当は？', '児童手当と児童扶養手当の受付が始まったら教えて', '持続化補助金とIT導入補助金を代わりに申請して', '児童手当と生活保護の締切を忘れないようにして', '児童手当と生活保護をウォッチして', '児童手当と児童扶養手当の金額が変わったら教えて', '児童手当と児童扶養手当の締切を知らせて', '児童手当と児童扶養手当の申請が始まったら教えて', '防衛費と教育費はどちらが多い？', '補助金と助成金のちがいは？', '国民年金と厚生年金のちがいは？', '健康保険と雇用保険のちがいは？', '出産と育休で使える制度は？', 'ひとり親手当は？', 'デジタル化・AI導入補助金は？', '高等教育の修学支援新制度（授業料等の減免と給付型奨学金）は？', '児童手当と物価高の給付は？'])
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
  it('並べる行に無い話題には、ならべて答えられないと先に。予算・動き・改正も', () => {
    const a = ask('児童手当と児童扶養手当の所得制限は？');
    expect(a.text.split('\n')[0]).toBe('「所得制限」のことは、ならべて答えられません。対象・金額・いまの状態は、それぞれ次のとおりです。');
    expect(a.actions).toEqual(openers('jidou', 'jifu'));
    for (const [t, said] of [['の予算は？', '「予算」'], ['の改正は？', '「改正」'], ['の法律は？', '「法律」'], ['の最近の動きは？', '予算や動き'], ['の金額は変わった？', '予算や動き'], ['にいくら使ってる？', '予算や動き']] as const) {
      const b = ask(`児童手当と児童扶養手当${t}`);
      expect(b.text.split('\n')[0], t).toBe(`${said}のことは、ならべて答えられません。${LEAD}`);
      expect(b.actions, t).toEqual(openers('jidou', 'jifu'));
    }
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
    expect(a.text).toBe(['「特別児童扶養手当」という名前の制度は、このサイトの制度の一覧には見つかりませんでした。見つかった制度は、次のとおりです。', row('jidou', prog('jidou').short!.who!, prog('jidou').short!.amt!), MORE].join('\n'));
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
  it('略した名前で1つの制度を聞かれても、その制度（「小規模持続化補助金」は見つからない、と言わない）', () => {
    for (const t of ['はいくら？', 'の必要な書類は？', 'の締切は？', 'の対象は？']) expect(ask(`小規模持続化補助金${t}`).text, t).toBe(ask(`持続化補助金${t}`).text);
    // 名前が近いだけなので、どの制度のことかを先に言う（「求職者給付金」は、雇用保険の給付のことかもしれない）
    for (const [w, id] of [['IT補助金', 'it-dx'], ['教育給付金', 'kunren'], ['求職者給付金', 'kyushokusha'], ['GX補助金', 'gx-p']] as const) {
      const lead = `制度の一覧で、「${w}」に名前が近いのは、${prog(id).name}です。`;
      const a = ask(`${w}の対象は？`);
      expect(a.text.split('\n')[0], w).toBe(lead);
      expect(a.text.split('\n')[1], w).toMatch(new RegExp(`^${prog(id).name.replace(/[()（）]/g, '.')}は、.+が対象の`));
      expect(a.action?.run, w).toEqual({ kind: 'program', id });
      // 予算や動きは、制度の説明で答えない（名前やほかの呼び方で聞いたときと同じ）
      const more = ask(`${w}の予算は？`);
      expect(more.text.startsWith(`${lead}制度の予算や動きは、決まった規則では答えられません。`), more.text).toBe(true);
      expect([more.action, more.actions!.map(x => x.run.kind)], w).toEqual([undefined, ['search', 'program']]);
    }
    expect(ask('小規模持続化補助金の最近の動きは？').actions!.map(x => x.run.kind)).toEqual(['search', 'program', 'program']);
    // 事業者の補助金は、Jグランツの募集にも名前の近いものがある（「建築GX・DX推進事業」）ので、その件数とボタンも
    const jg = (q: string): boolean[] => [/^受付中の補助金（Jグランツ）は[\d,]+件です。$/m.test(ask(q).text), acts(ask(q)).some(x => x.run.kind === 'programs' && x.run.aud === 'jgrants')];
    for (const q of ['GX補助金はいくら？', '業務助成金の対象は？']) expect(jg(q), q).toEqual([true, true]);
    expect(jg('教育給付金の対象は？')).toEqual([false, false]);
    // 市区町村・都道府県の名前もあれば、国の制度とは決めない（その市の補助金のことかもしれない）：名前にそのことばのある制度を並べるだけで、開かない
    for (const q of ['横浜市の小規模補助金は？', '札幌のIT補助金は？', '東京の業務助成金は？', '大阪府のGX補助金は？', 'うちの市の業務助成金は？']) {
      expect(ask(q).text, q).not.toContain('に名前が近いのは');
      expect(ask(q).action, q).toBeUndefined();
    }
    // かなのことばの途中（「いつもの」「子どもの」）は、「もの補助」ではない。助詞のうしろなら、名前
    for (const q of ['いつもの補助金はどうなった？', '子どもの補助金はどこ？', 'くだものの補助金は？']) expect(ask(q).text, q).not.toMatch(/「もの|に名前が近いのは/);
    for (const q of ['もの補助金の締切は？', 'うちはもの補助金を使える？']) expect(ask(q).text, q).toContain('「もの補助金」に名前が近いのは');
    // 略した名前に予算のことば（「医療」）が入っていても、その制度（困りごとの答え。chat/needs.ts）のまま
    for (const q of ['高額医療費制度はいくら？', '高額医療費制度の対象は？', '医療費の上限は？', '医療費の限度額はいくら？']) expect(ask(q).action?.run, q).toEqual({ kind: 'program', id: 'kougaku' });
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
  it('文のはじめの「それと」：くらべていなければ、つなぎのことば（開いている制度とならべない）。くらべていれば、開いている制度', () => {
    for (const q of ['児童手当は？', '児童手当の金額は？', '児童手当はいつまで？']) for (const and of ['それと、', 'それと']) expect(ask(and + q, open('find/it-dx')).text, and + q).toBe(ask(q, open('find/it-dx')).text);
    // 「これから」「それから」も、開いている制度のことではない
    for (const q of ['これから児童手当と児童扶養手当を申請したい', 'それから、児童手当と児童扶養手当のちがいは？']) expect(ask(q, open('find/it-dx')).actions, q).toEqual(openers('jidou', 'jifu'));
    // 名前が2つあれば、その2つ
    expect(ask('それと、児童手当と児童扶養手当のちがいは？', open('find/it-dx'))).toEqual(ask('児童手当と児童扶養手当のちがいは？', open('find/it-dx')));
    for (const q of ['それと児童扶養手当のちがいは？', '児童扶養手当とそれはどう違う？']) expect(ask(q, open('find/jidou')).text, q).toContain('・児童手当\n');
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

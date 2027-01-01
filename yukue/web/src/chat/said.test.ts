import { describe, expect, it } from 'vitest';
import { isOver, statusLine } from '../lib/find.ts';
import { ask, model, open, prog, today } from '../test/realData.ts';
import { onlySaid, saidIn, statementsOf } from './said.ts';

/**
 * 開いている制度の説明から、聞かれたことばのある文を引く（said.ts）。
 * 引くのは、質問が、その制度の説明にあることだけを言っているとき。ほかの話（「所得税の動きは？」）に、制度の説明を返さない
 */
const at = (id: string) => open(`find/${id}`);
const first = (t: string): string => t.split('\n')[0]!;
const UNREAD = /^この質問には、決まった規則では答えられません。/;
const names = (id: string): string => [prog(id).name, ...(prog(id).aka ?? [])].join('、');
const read = (q: string, id: string): string[] | null => saidIn(q, statementsOf(prog(id)))?.words ?? null;
const about = (q: string, id: string): boolean => onlySaid(q, statementsOf(prog(id)), names(id));

describe('制度の説明の中の、聞かれたことばのある文', () => {
  it('ふだんの言い方は、説明での書き方で引く', () => {
    const SAID: readonly (readonly [string, string, readonly string[]])[] = [
      ['jidou', '上の子が大学生でも数えてもらえる？', ['大学生']],
      ['jidou', '振込先を子ども名義の口座にしたい', ['振込先']],
      ['jidou', '引っ越したらどうなる？', ['転入']],
      ['jidou', '住所が変わったら手続きはどうする', ['転入']],
      ['jidou', '保険証はいる？', ['健康保険証']],
      ['it-dx', 'ITベンダーはどこで探す？', ['IT導入支援事業者']],
      ['it-dx', '支援業者の探し方は？', ['IT導入支援事業者']],
      ['it-dx', 'gBizIDがまだ無い', ['GビズID']],
      ['it-dx', 'セキュリティアクションって何日かかる？', ['SECURITY ACTION']]
    ];
    for (const [id, q, words] of SAID) expect(read(q, id), q).toEqual(words);
  });

  it('引くのは、説明にそのまま書いてある文だけ。多くて3つ。もう答えにある文は、くり返さない', () => {
    for (const p of model.programs) {
      const all = statementsOf(p);
      for (const q of ['書類の写しと口座', '賃金と雇用保険', '入学金と授業料', '従業員と売上高']) {
        const s = saidIn(q, all);
        if (!s) continue;
        expect(s.lines.length, `${p.id}：${q}`).toBeLessThanOrEqual(3);
        for (const l of s.lines) expect(all.some(t => `${t}。`.includes(l)), `${p.id}：${l}`).toBe(true);
        expect(saidIn(q, all, s.lines.join('\n'))?.lines.some(l => s.lines.includes(l)) ?? false, `${p.id}：${q}`).toBe(false);
      }
    }
  });

  it('長い語の一部・どの制度にもあることばは、手がかりにしない', () => {
    const one = ['届け出：収支内訳書やクレジットカードの写し。', '情報処理推進機構のページから申し込みます。', '最低生活費より収入が少ないか'];
    for (const q of ['内訳は？', 'レジは？', '情報は？', '申請の書類は？', '処理は？', '最低限の話']) expect(saidIn(q, one), q).toBeNull();
    expect(saidIn('クレジットカードは使える？', one)?.lines).toEqual([one[0]]);
    expect(saidIn('生活費が足りない', one)?.lines).toEqual([`${one[2]}。`]);
  });

  it('受付が終わった制度では、そろえる書類と申請のしかたを引かない', () => {
    const p = prog('it-dx');
    const [on, off] = [statementsOf(p), statementsOf(p, p.confirm, true)];
    expect(on.length).toBeGreaterThan(off.length);
    for (const n of p.apply!.needs) expect(off.some(t => t.startsWith(n.name)), n.name).toBe(false);
  });

  it('その制度の説明にあることだけを言っているか', () => {
    const OWN: Record<string, readonly string[]> = {
      jidou: ['上の子が大学生でも数えてもらえる？', '振込先を子ども名義の口座にしたい', '離婚協議中で別居しています', '引っ越したらどうなる？', '留学したい'],
      'it-dx': ['レジを買いたい', 'パソコンも買える？', '支援事業者の探し方は？', 'GビズIDが間に合わない']
    };
    for (const [id, qs] of Object.entries(OWN)) for (const q of qs) expect(about(q, id), q).toBe(true);
    const OTHER = [
      ...['所得税の動きは？', '国籍法の改正案を登録して', '電話でお金を請求された', '住民票の移動は？', '公務員の給料は上がった？', '運転免許の更新は？', '決算は？', '内訳は？', '消費税の税率は？'],
      // だれでも持つ書類や、制度の名前だけ・その制度の予算のこと
      ...['マイナンバーカードを作りたい', '住民票がほしい', '児童手当は？', '児童手当の予算は？', '公務員になりたい', '弟が事故で死んだ']
    ];
    for (const id of ['jidou', 'it-dx']) for (const q of OTHER) expect(about(q, id), `${id}：${q}`).toBe(false);
  });
});

describe('制度を開いたまま聞かれたとき：説明の中の文を引く答え（実際のデータ）', () => {
  it('いつもの答えの前に、聞かれたことばのある文を。答えだとは言わない', () => {
    const a = ask('上の子が大学生でも数えてもらえる？', at('jidou'));
    const lines = a.text.split('\n');
    expect(lines[0]).toBe('いま開いている「児童手当」のことで、載せているのは次のとおりです。ここにないことは、公式ページで確かめてください。');
    expect(lines[1]).toBe('「大学生」のことは、次のように書かれています。');
    expect(lines[2]).toContain('大学生年代');
    expect(a.action).toBeUndefined();
    const free = ask('レジを買いたい', at('it-dx'));
    expect(first(free.text)).toBe(`いま開いている「${prog('it-dx').name}」の説明には、「レジ」のことが、次のように書かれています。ここにないことは、公式ページで確かめてください。`);
    expect(free.text).toContain('対象の費用に入っていません');
    expect(free.sources?.[0]?.url).toBe(prog('it-dx').link.url);
  });

  it('ほかの話には、開いていないときと同じ答え（聞き方の例は、添えてもよい）', () => {
    for (const q of ['所得税の動きは？', '国籍法の改正案を登録して', '電話でお金を請求された', 'マイナンバーカードを作りたい', '運転免許を返したい。お金はもらえる？', '飲食店が使える補助金は？']) {
      for (const id of ['jidou', 'it-dx']) expect(first(ask(q, at(id)).text), `${id}：${q}`).toBe(first(ask(q).text));
    }
  });

  it('制度のお金の出どころは、載せていないと言ってから、制度の説明', () => {
    for (const q of ['これの財源は？', 'この手当は税金から出てるの？', 'これって結局うちらの保険料から取ってるんでしょ？']) {
      const lines = ask(q, at('jidou')).text.split('\n');
      expect(lines[0], q).toBe('この制度のお金がどこから出ているか（財源）は、載せていません。公式ページで確かめてください。');
      expect(lines[1], q).toMatch(/^児童手当は、/);
    }
    // 開いていないときと、国の予算の財源は、そのまま
    expect(ask('財源は何？', at('jidou')).text).toBe(ask('財源は何？').text);
  });

  it('「これとは別に研修に使えるのは？」：開いている制度ではなく、ほかのもの', () => {
    expect(ask('これとは別に研修に使えるのは？', at('it-dx')).text).toBe(ask('研修に使える補助金は？', at('it-dx')).text);
    expect(first(ask('これとは別に研修に使えるのは？', at('it-dx')).text)).toMatch(/「研修」/);
  });
});

describe('一覧の名前には無いが、制度の説明にあることば（実際のデータ）', () => {
  it('その制度の名前と、そのことばのある文を並べる。「説明に無い」とは言わない', () => {
    const a = ask('私立大学の助成は？');
    const [lead, row, line] = a.text.split('\n');
    expect(lead).toBe('名前に「私立大学」とある制度や、受付中の補助金（Jグランツ）は、いまの一覧にはありませんが、次の制度の説明に書かれています。');
    expect(row).toMatch(new RegExp(`^・${prog('koutou-shugaku').name.slice(0, 12)}`));
    expect(line).toContain('私立大学');
    expect(a.actions?.[0]?.run).toEqual({ kind: 'program', id: 'koutou-shugaku' });
    // 受付が終わった制度は、使えるものとしては並べず、名前だけを言う
    const { name } = prog('it-dx');
    expect(ask('GビズIDが必要な補助金は？').text).toContain(isOver(prog('it-dx'), today) ? `「${name}」の説明に出てきます。` : `・${name}：`);
  });

  it('書類の説明にだけあることばの制度は、並べない。「名前や説明に」とは言わない', () => {
    const line = first(ask('飲食店が使える補助金は？').text);
    if (line.includes('いまの一覧にはありません')) expect(line).toMatch(/^名前に「飲食店」とある制度/);
    expect(ask('飲食店が使える補助金は？').text).not.toContain(prog('jfc-sogyo').name);
  });

  it('どの制度の名前にも無いことばが、説明にはあるとき：見つからないとは言わず、その制度の名前と、開くボタン', () => {
    for (const [q, w] of [['通知カードの制度は？', '通知カード'], ['健康保険証の申請は？', '健康保険証']] as const) {
      const p = model.programs.find(x => saidIn(w, statementsOf(x)))!;
      const a = ask(q);
      expect(first(a.text), q).toBe(`「${w}」ということばは、このサイトでは、「${p.name}」の説明に出てきます。`);
      expect(a.actions?.at(-1)?.run, q).toEqual({ kind: 'program', id: p.id });
    }
  });

  it('申請が終わった制度を開いて聞いても、終わった回の書類は引かない', () => {
    const over = model.programs.find(p => p.status === 'closed' && (p.apply?.needs.length ?? 0) > 0);
    if (!over) return;
    const w = over.apply!.needs[0]!.name;
    const a = ask(`${w}は？`, at(over.id)).text;
    expect(statusLine(over, today)).toBeTruthy();
    expect(UNREAD.test(a) || !a.includes(`・${w}：`), a).toBe(true);
  });
});

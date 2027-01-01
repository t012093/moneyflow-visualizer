import { describe, expect, it } from 'vitest';
import { rowKey } from '../lib/changes.ts';
import { acts, ask, model } from '../test/realData.ts';
import { changeSaid, changesMain, changesWith } from './changeSaid.ts';
import { besideTax, taxedThing, taxFirst, taxLawAsk } from './taxes.ts';

// 税の名前を言った質問の、額のほかのこと（chat/taxes.ts）と、その答え。答えは実際のデータ（yukue/data）で確かめる
const NOT_FOUND = 'このサイトのデータには見つかりませんでした。かわりに、国の予算に入る額を答えます。';
const flowTo = (id: string) => ({ kind: 'flow', id, drill: false });

describe('国の予算の税の名前が中に入っている、別の税', () => {
  it('額を載せていないことと、何の額を答えるかを、先に言う', () => {
    for (const [q, name, base, id] of [
      ['地方消費税は？', '地方消費税', '消費税', 'consumption'],
      ['地方消費税はいくら？', '地方消費税', '消費税', 'consumption'],
      ['消費税と地方消費税のちがいは？', '地方消費税', '消費税', 'consumption'],
      ['消費税のうち地方の分は？', '地方消費税', '消費税', 'consumption'],
      ['消費税の地方分はいくら？', '地方消費税', '消費税', 'consumption'],
      ['地方法人税は？', '地方法人税', '法人税', 'corp'],
      ['復興特別法人税は？', '復興特別法人税', '法人税', 'corp']
    ] as const) {
      const a = ask(q);
      expect(a.text.startsWith(`${name}だけの額は、載せていません。国の予算に入る${base}の額を答えます。\n${base}は`), `${q}：${a.text}`).toBe(true);
      expect(a.action?.run, q).toEqual(flowTo(id));
    }
  });
  it('地方消費税の税率：書いてある税率は、買い物のときに払う全体のものだと言う', () => {
    for (const q of ['地方消費税の税率は？', '地方消費税は何%？']) {
      const a = ask(q);
      expect(a.text.startsWith('地方消費税だけの税率は、載せていません。買い物のときに払う消費税の、全体の税率を答えます。\n消費税は'), `${q}：${a.text}`).toBe(true);
      expect(a.text, q).toContain('税率は10%です');
    }
  });
  it('防衛特別法人税は、防衛の予算でも法人税の額でも答えない。地方税は、国の税の額だと先に言う', () => {
    const a = ask('防衛特別法人税は？');
    expect(a.text).toBe('「防衛特別法人税」だけの額は、お金の流れのデータにはありません。');
    expect(a.action).toBeUndefined();
    for (const q of ['地方税は？', '地方税はいくら？']) expect(ask(q).text, q).toMatch(/^地方税の額は、載せていません。国の予算に入る税の額を答えます。\n財源/);
  });
  it('法律の「変わること」に書いてある税（防衛特別所得税・復興特別所得税）は、額ではなく、その変わること', () => {
    for (const w of ['防衛特別所得税', '復興特別所得税']) {
      const hit = changeSaid(`${w}は？`, model.visibleUpdates)!;
      expect(hit.u.changes![hit.i]!.aka, w).toContain(w);
      for (const q of ['は？', 'はいくら？', 'はいつから？', 'の動きは？']) expect(ask(w + q).action?.run, w + q).toEqual({ kind: 'update', id: rowKey(hit.u, hit.i) });
      expect(ask(`${w}は？`).text, w).toContain('・何が変わる：');
    }
  });
  it('動き：「地方」に関係する動きを並べない', () => {
    for (const w of ['地方消費税', '地方法人税']) {
      const a = ask(`${w}の動きは？`);
      expect(a.text, w).not.toContain('に関係する動きです');
      expect(a.text.startsWith(`「${w}」ということばは、このサイトのデータには見つかりませんでした。かわりに、税の動きを並べます。\n・`), `${w}：${a.text}`).toBe(true);
    }
  });
  it('国の税の質問と、使いみちの質問は、これまでどおり', () => {
    for (const q of ['消費税は？', '国の消費税は？', '個人所得税は？', '法人税はいくら？', '国税は？', '税金はいくら？', '住民税は？']) expect(ask(q).text, q).not.toContain('載せていません');
    for (const w of ['地方消費税', '復興特別所得税', '防衛特別法人税', '地方税']) expect(ask(`${w}は何に使われる？`).text, w).toBe(`「${w}」がどの使いみちに回ったかは、このサイトのデータでは分けられません。`);
    expect(besideTax('地方の税金は？')).toBeNull();
    expect(besideTax('地方税法の改正は？')).toBeNull();
  });
});

describe('もののことで聞いた税（「車の税金」）', () => {
  it('税のかかるものと、聞かれた言い方を読む。国の税の全体・税のほかのことは、読まない', () => {
    for (const [q, thing, said] of [
      ['車の税金はどうなる？', '車', '車の税金'],
      ['マンションにかかる税金は上がる？', 'マンション', 'マンションにかかる税金'],
      ['家にかかっている税は？', '家', '家にかかっている税'],
      ['働く人の税金は変わる？', '働く人', '働く人の税金'],
      ['空き家の税は？', '空き家', '空き家の税'],
      ['車にはどんな税金がかかる？', '車', '車の税金'],
      ['家に税金はいくらかかりますか？', '家', '家の税金'],
      ['食べ物の税金は？', '食べ物', '食べ物の税金']
    ] as const)
      expect(taxedThing(q), q).toEqual({ thing, said });
    for (const q of ['国民の税金は？', '国民にはどんな税金がかかる？', 'お金の税金は？', '集めたお金に税金はかかる？', '全体の税金はいくら？', '地方の税金は？', '自治体の税金は？', '税金はいくら？', '車の税率は？', '車の税制は？', '国の税収は？', '車の税務署は？']) expect(taxedThing(q), q).toBeNull();
  });
  it('国の税の全体の質問は、これまでどおり、国の予算に入る税の額で', () => {
    const whole = ask('税金はいくら？').text;
    for (const q of ['国の税金はいくら？', '日本の税金はいくら？', '今年の税金はいくら？']) expect(ask(q).text, q).toBe(whole);
  });
  it('決まった税のことなら、その税の名前で', () => {
    for (const [q, tax] of [['会社の税金は？', '法人税'], ['企業の税金はいくら？', '法人税'], ['お酒の税金は？', '酒税'], ['たばこの税金は？', 'たばこ税'], ['ガソリンの税金は？', 'ガソリン税'], ['消費の税金は？', '消費税'], ['買い物にかかる税金は？', '消費税'], ['会社にかかる税金はいくら？', '法人税'], ['復興の税金はいつまで？', '復興特別所得税']] as const)
      expect(ask(q).text, q).toBe(ask(q.replace(/^.+(?:の|にかかる)税金/, tax)).text);
  });
  it('税金の払い方や計算のことは、会社や店のことばがあっても、手続きのことだと言う。補助金を聞いていれば、補助金のこと', () => {
    const steps = ask('税金の払い方は？').text;
    expect(steps).toContain('税金の手続きは、国税庁のページで確かめてください。');
    for (const q of ['集めたお金に税金はかかる？', '店の税金の払い方', '会社の税金の払い方は？', '会社の税金の計算は？', '法人の税金はいつ払う？', '団体の税金の手続きは？']) expect(ask(q).text, q).toBe(steps);
    expect(ask('会社の確定申告はいつまで？').text).toContain('税金の手続きは、国税庁のページで確かめてください。');
    for (const q of ['店のインボイス対応のレジの補助金は？', '企業のインボイスの支援は？']) expect(ask(q).text, q).not.toContain('税金の手続き');
  });
});

describe('額のほかのことを聞いた質問', () => {
  /** 答えのはじめ：両方のことばが出てくる「変わること」（人が書いた、法律や案の中身：chat/changeSaid.ts）があれば、それを3つまで。無ければ、無いと言う */
  function headOf(words: readonly string[]): { head: string; rows: number } {
    const said = words.map(w => `「${w}」`).join('');
    const names = [...new Set(changesMain(words, changesWith(words, model.visibleUpdates), model.visibleUpdates).map(r => r.u.changes![r.i]!.name))];
    if (words.length > 1 && names.length) return { head: `${said}の両方が出てくるのは、次の動きの説明です。\n・${names.length > 3 ? '' : `${names[0]}：`}`, rows: Math.min(3, names.length) };
    return { head: `${said}${words.length > 1 ? 'の両方が入ったもの' : 'ということば'}は、${NOT_FOUND}\n`, rows: 0 };
  }
  /** そのことばが「変わること」の呼び方そのもの（「所得税の減税」：所得税がかからない年収）なら、その説明。そのときは true */
  function opensChange(q: string): boolean {
    const hit = changeSaid(q, model.visibleUpdates);
    if (!hit?.only) return false;
    const a = ask(q);
    expect(a.action?.run, q).toEqual({ kind: 'update', id: rowKey(hit.u, hit.i) });
    expect(a.text, q).toContain('・何が変わる：');
    return true;
  }
  /** 並べた変わること（rows）のあとの行。並べきれなければ、残りの数の行のあと */
  const after = (text: string, rows: number): string | undefined => text.split('\n').slice(1 + rows).find(l => !/^ほかに\d+件あります。$/.test(l));
  it('サイトのデータに無いことばは、無いと言ってから、額。法律や案の中身に両方のことばがあれば、それを言ってから、額。画面は動かさない', () => {
    for (const [q, words, id] of [
      ['所得税の減税は？', ['所得税', '減税'], 'income'],
      ['法人税の増税は？', ['法人税', '増税'], 'corp'],
      ['所得税の控除は？', ['所得税', '控除'], 'income'],
      ['所得税減税は？', ['所得税減税'], 'income'],
      ['所得税の減税額は？', ['所得税', '減税額'], 'income'],
      ['消費税の廃止は？', ['消費税', '廃止'], 'consumption'],
      ['復興特別所得税の延長は？', ['復興特別所得税', '延長'], 'income']
    ] as const) {
      if (opensChange(q)) continue;
      const a = ask(q);
      const { head, rows } = headOf(words);
      expect(a.text.startsWith(head), `${q}：${a.text}`).toBe(true);
      expect(a.text, q).toMatch(/兆円で、国の予算の財源の/);
      expect(a.action, q).toBeUndefined();
      expect(acts(a).slice(0, rows).map(x => x.run.kind), q).toEqual(Array(rows).fill('update'));
      expect(acts(a)[rows]?.run, q).toEqual(flowTo(id));
    }
  });
  it('減税・増税：聞き方のちがいで、額だけの答えにしない', () => {
    const tails = ['は？', 'はいつから？', 'はいくら？', 'はある？', 'は決まった？', 'はどうなった？', 'はいつ決まる？', 'は実施される？', 'について教えて'];
    for (const [tax, name, id] of [['所得税', '減税', 'income'], ['法人税', '増税', 'corp']] as const) {
      for (const q of [...tails.map(t => `${tax}の${name}${t}`), `${tax}は${name}される？`, `${tax}が${name}されるのはいつ？`]) {
        if (opensChange(q)) continue;
        const a = ask(q);
        const { head, rows } = headOf([tax, name]);
        expect(a.text.startsWith(head), `${q}：${a.text}`).toBe(true);
        expect(after(a.text, rows)?.startsWith(`${tax}は`), `${q}：${a.text}`).toBe(true);
        expect([a.action, acts(a)[rows]?.run], q).toEqual([undefined, flowTo(id)]);
      }
    }
  });
  it('サイトにあることばは、さがすボタンを先に、額のページを2つめに', () => {
    const a = ask('国債の金利は？');
    expect(a.action).toBeUndefined();
    expect(a.actions?.map(x => x.run)).toEqual([{ kind: 'search', query: '国債 金利' }, flowTo('bond')]);
  });
  it('税率が、データに無い税と、変える法律が無い税。割合を税率に見せない', () => {
    for (const [q, name] of [['所得税の税率は？', '所得税'], ['所得税は何%？', '所得税'], ['法人税は何％？', '法人税']] as const) {
      expect(ask(q).text.startsWith(`${name}の税率は、載せていません。国の予算に入る${name}の額を答えます。\n${name}は`), `${q}：${ask(q).text}`).toBe(true);
    }
    // その税の、ほかの変わること（「所得税がかからない年収」）が、成立した法律にあれば、額ではなく、それを
    for (const [q, name] of [['所得税はいつ下がる？', '所得税'], ['所得税は上がる？', '所得税'], ['法人税は上がる？', '法人税']] as const) {
      const a = ask(q);
      expect(a.text.startsWith(`${name}の税率を変える法律は、このサイトのデータには見つかりませんでした。\n「${name}」のことは、次の動きの説明にあります。\n・`), `${q}：${a.text}`).toBe(true);
      expect(acts(a)[0]?.run.kind, q).toBe('update');
      expect(acts(a).at(-1)?.run.kind, q).toBe('flow');
    }
  });
  it('消費税は、税率を変える法律で答える（「消費税減税の動きは？」でも、無いとは言わない）', () => {
    const law = ask('消費税の減税はいつから？').text;
    expect(law).toContain('いつから：');
    // 時期を聞かれたときは、いまの率を先に言う（chat/vat.ts）。動きを聞かれたら、法律のことだけ
    for (const q of ['消費税の減税は？', '消費税減税の動きは？', '消費税減税のニュースは？']) expect(law.endsWith(ask(q).text), `${q}：${ask(q).text}`).toBe(true);
  });
  it('「消費税の改正は？」「消費税の法律は？」も、税率を変える、成立した法律で（いつから・何が変わる）。そういう法律の無い税は、ほかの規則', () => {
    const law = ask('消費税はいつから下がる？');
    expect(law.text).toContain('・いつから：');
    // 時期を聞かれたときだけ、いまの率を先に言う（chat/vat.ts）。法律の説明と、開く画面は同じ
    for (const q of ['消費税の改正は？', '消費税法の改正は？', '消費税の法改正はいつから？', '消費税の法律は？', '消費税はどうなる？', '食料品の消費税はどうなる？']) {
      const a = ask(q);
      expect(a.text, q).toContain('・いつから：');
      expect(law.text.endsWith(a.text), `${q}：${a.text}`).toBe(true);
      expect(a.action, q).toEqual(law.action);
    }
    // 法案を聞かれたら、進み具合（chat/bills.ts）
    expect(ask('消費税の法案は？').text).toContain('名前に「消費税」が入った');
    // 税率を変える法律が無くても、その税の法律（所得税法）を変える法律の中身が書いてあれば、それ
    const act = model.visibleUpdates.find(u => u.originalTitle?.startsWith('所得税法') && u.changes?.length)!;
    for (const q of ['所得税の改正は？', '所得税法の改正は？', '所得税の法律は？']) {
      expect(ask(q).action?.run, q).toEqual({ kind: 'update', id: act.id });
      expect(ask(q).text, q).toContain('・いつから：');
    }
    expect(ask('地方消費税の改正は？').text).not.toContain('・いつから：');
    for (const q of ['消費税の法案は？', '消費税の法律案は？', '消費税の改正案は？', '消費税は？', '税の法律は？', '消費税の動きは？']) expect(taxLawAsk(q), q).toBeNull();
    expect(taxLawAsk('所得税法の改正は？')).toBe('所得税');
  });
  it('額・割合・増減を聞くことばでは、これまでどおり額だけ', () => {
    for (const q of ['所得税は？', '所得税はいくら？', '所得税について教えて', '法人税の増減は？', '法人税の税収は？', '消費税の内訳は？', '消費税の税率は？', '消費税は何%？', '所得税は去年より上がった？', '所得税の割合は？', '所得税の意味は？']) {
      const a = ask(q);
      expect(a.text, `${q}：${a.text}`).toMatch(/^(?:所得税|法人税|消費税)は\d/);
      expect(a.action, q).toBeDefined();
    }
    for (const q of ['国債の発行額は？', '国債はいくら？', '国債の割合は？']) expect(ask(q).text, q).toMatch(/^国債（借金）は/);
    for (const q of ['国債の合計は？', '国債の残高は？', 'これまでの借金の累積は？']) expect(ask(q).text, q).toMatch(/^国の借金の総額/);
  });
  it('額を載せていない税とならべて聞かれたら、載せていないほうを先に言う', () => {
    for (const [q, other, name] of [
      ['所得税と住民税のちがいは？', '住民税', '所得税'],
      ['住民税と所得税はどちらが多い？', '住民税', '所得税'],
      ['消費税とたばこ税は？', 'たばこ税', '消費税'],
      ['法人税と法人事業税のちがいは？', '法人事業税', '法人税']
    ] as const) {
      const a = ask(q);
      expect(a.text.startsWith(`${other}だけの額は、載せていません。国の予算に入る${name}の額を答えます。\n${name}は`), `${q}：${a.text}`).toBe(true);
    }
    expect(ask('所得税と法人税はどちらが多い？').text).toMatch(/^令和/);
  });
  it('「中小企業の法人税は？」は、税のこと（中小企業の予算ではない）。「借金の利子は？」は、国債費', () => {
    for (const [q, use, name] of [['中小企業の法人税は？', '中小企業', '法人税'], ['年金の所得税は？', '年金', '所得税']] as const) {
      const a = ask(q);
      const { head, rows } = headOf([name, use]);
      expect(a.text.startsWith(head), `${q}：${a.text}`).toBe(true);
      expect(after(a.text, rows)?.startsWith(`${name}は`), `${q}：${a.text}`).toBe(true);
    }
    expect(ask('中小企業の予算は？').text).toMatch(/^中小企業は/);
    for (const q of ['借金の利子は？', '国債の利息は？', '国債の利払いは？']) {
      expect(ask(q).text, q).toMatch(/^国債費は/);
      expect(ask(q).text, q).toContain('利子の支払い');
    }
    expect(ask('奨学金の利子は？').text).not.toMatch(/^国債費は/);
  });
  it('見分け：額の前の1文と、さがすことば', () => {
    const income = { name: '所得税', tax: true, desc: '給料にかかる税です。' };
    expect(taxFirst('所得税は？', '　　　は？', '所得税', income, '', false)).toBeNull();
    expect(taxFirst('所得税の減税は？', '　　　の減税は？', '所得税', income, '減税', false)).toEqual({ words: '所得税 減税' });
    expect(taxFirst('建設国債は？', '建設　　は？', '国債', { name: '国債（借金）', desc: '' }, '建設', false)).toEqual({ words: '建設国債' });
    expect(taxFirst('所得税は何%？', '　　　は何%？', '所得税', income, '', true)).toBeNull();
    expect(taxFirst('所得税は何%？', '　　　は何%？', '所得税', income, '', false)).toEqual({ line: '所得税の税率は、載せていません。国の予算に入る所得税の額を答えます。' });
    // これから変わるかを聞かれていれば（turns）、その税の、ほかの変わることも答える。前の年とくらべる質問は、額だけ
    const turns = taxFirst('所得税は上がる？', '　　　は上がる？', '所得税', income, '', false);
    expect(turns).toEqual({ line: '所得税の税率を変える法律は、このサイトのデータには見つかりませんでした。国の予算に入る所得税の額を答えます。', turns: true });
    expect(taxFirst('所得税は去年より上がった？', '　　　は去年より上がった？', '所得税', income, '', false)).toBeNull();
  });
});

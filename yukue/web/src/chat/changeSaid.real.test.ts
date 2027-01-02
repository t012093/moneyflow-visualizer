import { describe, expect, it } from 'vitest';
import { placeOf, rowKey } from '../lib/changes.ts';
import { modelCorpora } from '../lib/search/corpora.ts';
import { anyMatch, parseQuery } from '../lib/search/engine.ts';
import { ask, lastDay, model, open } from '../test/realData.ts';
import type { Change, UpdateItem } from '../types.ts';
import { changeSaid, isBudgetTotal } from './changeSaid.ts';

/** 人が書いた「変わること」（yukue/data/updates/curated.json の changes）を、名前やふだんの呼び方で聞いたとき（実際のデータ。作ったデータでの確かめは changeSaid.test.ts） */
interface Row {
  u: UpdateItem;
  i: number;
  c: Change;
}
const ROWS: Row[] = model.visibleUpdates.flatMap(u => (u.changes ?? []).map((c, i) => ({ u, i, c })));
/** 予算の総額は、専用の規則が答える（chat/draftBudget.ts） */
const NAMED = ROWS.filter(({ c }) => !isBudgetTotal(c));
/** 1行で並べるもの（group）は、短い名前（6字まで）だけでは当てない */
const saidOf = ({ c }: Row): string[] => [...(c.group && c.name.length < 7 ? [] : [c.name]), ...(c.aka ?? [])];
/** その行を開くボタンか（同じ名前の案が、ほかにもあれば、そのどれか） */
const opens = (run: ReturnType<typeof ask>['action'], { c }: Row): boolean => run?.run.kind === 'update' && NAMED.some(r => r.c.name === c.name && rowKey(r.u, r.i) === (run.run as { id: string }).id);

/** 主題だけの質問（「企業献金はどうなった？」）で、その主題の、中身のちがう案が、ほかにも国会に出ているか。どの案も、同じ形で1件ずつ答える */
const manyBills = (q: string): boolean => {
  const hit = changeSaid(q, model.visibleUpdates);
  const open = (u: UpdateItem): boolean => placeOf(model, u, lastDay) === 'bill';
  return !!hit && open(hit.u) && hit.about.length === hit.words.length && hit.near.some(r => open(r.u));
};

describe('「変わること」の呼び方（実際のデータ）', () => {
  it('どの呼び方も、その変更のこと。ほかの変更や、ほかの話に取られない', () => {
    for (const r of NAMED)
      for (const said of saidOf(r)) {
        const hit = changeSaid(`${said}はどうなった？`, model.visibleUpdates);
        expect(hit && [hit.u.changes![hit.i]!.name, hit.only, hit.turn], said).toEqual([r.c.name, true, true]);
      }
  });

  it('「変わる？」「いつから？」「法律は？」と聞けば、その説明と、その行を開くボタン。中身のちがう案がいくつも国会に出ている主題なら、どの案も同じ形で', () => {
    for (const r of NAMED)
      for (const said of saidOf(r))
        for (const tail of ['は変わる？', 'はどうなった？', 'はいつから？', 'の法律は？']) {
          const a = ask(said + tail, undefined, lastDay);
          if (manyBills(said + tail)) expect(a.text, said + tail).toMatch(new RegExp(`のことで国会に出ている法案は、[^]*\\n・${r.c.name}[^]*\\n　${tail === 'はいつから？' ? 'いつから' : '何が変わる'}：`));
          // 制度の名前そのもの（「出産育児一時金」）の「いつから？」は、いまの制度のこと
          else if (tail === 'はいつから？' && model.programs.some(p => p.name === said)) expect(a.action?.run.kind, said + tail).toBe('program');
          else expect(opens(a.action, r), `${said + tail}：${JSON.stringify(a.action?.run)} ${a.text}`).toBe(true);
        }
  });

  it('予算の総額の行：名前のまま「いつから？」「どう変わる？」と聞けば、その予算の説明', () => {
    for (const { u, c } of ROWS.filter(r => isBudgetTotal(r.c)))
      for (const tail of ['はいつから？', 'はどう変わる？', 'で何が変わる？', 'が変わるのはいつ？']) expect(ask(c.name + tail, undefined, lastDay).text, c.name + tail).toContain(`・いつから：${u.qa!.when}`);
  });

  it('同じ主題で、成立した法律と、まだ決まっていない案の両方があれば（「赤字国債」「高額療養費」）、どちらかだけを言わない', () => {
    const at = (r: { u: UpdateItem }): string => placeOf(model, r.u, lastDay);
    for (const r of NAMED)
      for (const said of saidOf(r)) {
        const q = `${said}はどうなった？`;
        const hit = changeSaid(q, model.visibleUpdates)!;
        const other = { law: 'bill', bill: 'law' }[at(hit)];
        if (!other || manyBills(q) || hit.about.some(w => w.length < 2)) continue;
        for (const x of hit.near.filter(n => at(n) === other).slice(0, 3)) expect(ask(q, undefined, lastDay).text, q).toContain(`\n・${x.u.changes![x.i]!.name}：`);
      }
  });

  it('国の借金の名前（「赤字国債」「特例公債」）：額のことは、お金の流れの「国債（借金）」。続くか・法律のことは、その法律', () => {
    const r = NAMED.find(({ c }) => c.aka?.includes('赤字国債'));
    if (!r) return;
    for (const q of ['赤字国債は？', '赤字国債はいくら？', '赤字国債は増える？', '特例公債の額は？']) expect(ask(q, undefined, lastDay).action?.run.kind, q).toBe('flow');
    for (const q of ['赤字国債は続く？', '赤字国債はいつまで出せる？', '赤字国債の法律は？', '特例公債法はどうなった？']) expect(opens(ask(q, undefined, lastDay).action, r), q).toBe(true);
  });

  it('企業献金の案（制限する・禁止する・検討する）：どれが国会に出ていても、主題だけの質問には、ぜんぶを同じ形で', () => {
    const bills = NAMED.filter(({ u, c }) => c.aka?.some(a => a.startsWith('企業献金')) && placeOf(model, u, lastDay) === 'bill');
    if (new Set(bills.map(r => r.c.name)).size < 2) return;
    for (const q of ['企業献金はどうなった？', '企業献金の法案は？', '政治とカネの問題はどうなった？']) {
      const rows = ask(q, undefined, lastDay).text.split('\n');
      for (const { c } of bills) expect(rows.filter(l => l.startsWith(`・${c.name}`)), `${q} ${c.name}`).toHaveLength(bills.filter(r => r.c.name === c.name).length);
      expect(rows.filter(l => l.startsWith('　何が変わる：')).length, q).toBe(rows.filter(l => l.startsWith('・')).length);
    }
  });

  it('もののことで聞いた税（「車の税金」「マンションの税金」）：そのものと税が、名前か呼び方に出てくる変わることだけを並べる', () => {
    for (const [asked, thing] of [['車', /車/], ['自動車', /車/], ['マンション', /家|住宅|マンション/], ['家', /家|住宅|マンション/]] as const) {
      const names = ROWS.filter(({ c }) => [c.name, ...(c.aka ?? [])].some(s => s.includes('税') && thing.test(s))).map(({ c }) => c.name);
      const rows = ask(`${asked}の税金は変わる？`, undefined, lastDay).text.split('\n').filter(l => l.startsWith('・'));
      expect(rows.length > 0, asked).toBe(names.length > 0);
      for (const l of rows) expect(names.some(n => l.startsWith(`・${n}`)), `${asked}：${l}`).toBe(true);
    }
  });

  it('いくつもの中身がある動きの、行の「AIに聞く」（名前を、かぎかっこで引く）', () => {
    for (const r of NAMED.filter(({ u }) => u.changes!.length > 1)) {
      const a = ask(`「${r.c.name}」をわかりやすく説明して`, undefined, lastDay);
      expect(opens(a.action, r), r.c.name).toBe(true);
      expect(a.text, r.c.name).toContain((r.c.qa ?? r.u.qa)!.what);
    }
  });

  it('いくつもの中身がある動きの、1つの行を読んでいるときの「いつから？」「だれに関係する？」は、その行のこと。動きの名前だけで開いていれば、全体のこと', () => {
    const many = model.visibleUpdates.filter(u => (u.changes?.length ?? 0) > 1);
    for (const u of many) {
      for (const [i, c] of u.changes!.entries()) {
        const store = open('updates');
        store.readChange(rowKey(u, i), true);
        const qa = (c.qa ?? u.qa)!;
        expect(ask('いつから？', store, lastDay).text, c.name).toContain(`・いつから：${qa.when}`);
        expect(ask('だれに関係する？', store, lastDay).text, c.name).toContain(`・だれに関係：${qa.who ?? c.who}`);
      }
      expect(ask('何が変わるの？', open(`updates/${u.id}`), lastDay).text, u.id).toContain(u.qa!.what);
    }
  });
});

/** ふだんの言い方の質問と、その行（人が書いた動きのID。中身がいくつもある動きは「~2」のように、何番目か） */
const EVERYDAY: readonly (readonly [string, string])[] = [
  ['遺言はハンコなしでいい？', 'seinen-koken-yuigon'],
  ['スマホで遺言を作れる？', 'seinen-koken-yuigon~2'],
  ['成年後見は途中でやめられる？', 'seinen-koken-yuigon~3'],
  ['国旗を燃やすと罪になる？', 'kokki'],
  ['国旗を破ったら捕まる？', 'kokki'],
  ['子どもの個人情報は親の同意がいる？', 'kojin-joho~2'],
  ['会社の名簿を売ったら罰金は？', 'kojin-joho'],
  ['お店の防犯カメラで顔を調べるのは違法？', 'kojin-joho~3'],
  ['口座を売ったら罪が重くなる？', 'koza-baibai'],
  ['お金を振り込むだけのバイトは捕まる？', 'koza-baibai~2'],
  ['シャインマスカットが海外で作られるのを防げる？', 'shubyo~2'],
  ['暑さに強いお米を広める法律は？', 'juyo-hinshu'],
  ['お米が足りなくなったらどうなる？', 'kome~3'],
  ['減反はなくなった？', 'kome~4'],
  ['太陽光パネルの捨て方は変わる？', 'taiyoko-panel'],
  ['金属くずの置き場は許可がいる？', 'scrap-yard'],
  ['下水道がなくなる地域はある？', 'gesuido~2'],
  ['ビルを建てるときのCO2の計算は義務になる？', 'tatemono-co2~2'],
  ['家の設計を頼むとき契約書は必要？', 'kenchikushi'],
  ['建築士の試験は学生でも受けられる？', 'kenchikushi~2'],
  ['遺伝子を操作した子どもは作っていいの？', 'genome-hai'],
  ['女性の皇族は結婚しても残れる？', 'koshitsu'],
  ['スクールバスに一般の人も乗れる？', 'chiiki-kotsu'],
  ['トラックの運転手が足りないのはどうする？', 'chukei-yuso'],
  ['郵便局で住民票は取れる？', 'yusei'],
  ['切手はまた値上がりする？', 'yubin-ryokin'],
  ['外国の会社が日本の会社を買うのは厳しくなる？', 'gaishi'],
  ['外国の肉を使った料理を出すと罰がある？', 'kachiku'],
  ['豚熱のワクチンは農家が打てる？', 'kachiku~2'],
  ['競馬場でライブはできる？', 'keiba'],
  ['地方銀行の合併は進む？', 'kinyu-kino~2'],
  ['永住許可はいくらになる？', 'nyukan-tesuryo'],
  ['子どものパスポートはいくら？', 'ryoken~2'],
  ['子どもの国保は半額になる？', 'kenko-hoken~2'],
  ['妊婦健診は無料になる？', 'kenko-hoken~4'],
  ['農家も労災に入らないといけない？', 'rosai~4'],
  ['ケアマネの更新はなくなる？', 'fukushi-kaigo~4'],
  ['中学校のクラスの人数は減る？', 'chugaku-35nin'],
  ['私立高校も無料になった？', 'koko-jugyoryo'],
  ['紙の教科書はなくなる？', 'kyokasho'],
  ['カフェで音楽を流すとお金がかかる？', 'mise-ongaku'],
  ['選挙のお願いをメールで送っていい？', 'senkyo-sns~3'],
  ['ドローンはどこで飛ばせない？', 'drone'],
  ['離島の運賃の補助は続く？', 'kokkyo-rito'],
  // ふだんのことばの言いかえ（「印鑑」と「はんこ」、「田舎」と「過疎地」）と、かなのまじることば
  ['手書きの遺言に印鑑は必要？', 'seinen-koken-yuigon'],
  ['RSウイルスの注射は定期接種になる？', 'yobo-sesshu'],
  ['無実の人の裁判のやり直しは変わる？', 'saishin'],
  ['新しいイチゴの品種の権利は何年続く？', 'shubyo'],
  ['いなかの郵便局は残る？', 'yusei~2'],
  ['はがきや手紙の料金は来年上がる？', 'yubin-ryokin'],
  ['ひとりで子育てしている人の税金は減る？', 'shotokuzei~7'],
  ['海外旅行に行くとき3000円取られるって本当？', 'shotokuzei~5'],
  ['身寄りのないお年寄りの手続きを手伝ってくれる？', 'fukushi-kaigo'],
  // 予算の額や、ほかの話題の制度で答えないもの
  ['子どもの名前でNISAの口座を作れる？', 'shotokuzei~4'],
  ['建築士の試験は大学生でも受けられる？', 'kenchikushi~2'],
  ['医療的ケアの子が20歳になったあとの支援は？', 'iryoteki-care'],
  ['自衛隊を定年でやめた人の仕事は？', 'koku-uchu-jieitai~2'],
  ['海外の安い通販に税金がかかるようになる？', 'shotokuzei~11'],
  ['防災の新しい役所はどこにできる？', 'bosaicho'],
  ['老人ホームのケアプランはお金がかかるようになる？', 'fukushi-kaigo~3'],
  ['大工の一人親方の労災保険はどう変わる？', 'rosai~5']
];
/** もとの答え（税率・予算の項目・制度・載せていないことの案内）のままがよい質問 */
const KEPT: readonly string[] = [
  '食料品の消費税は？', '2027年4月1日の食料品の消費税は？', '消費税で何が買える？', '高校の授業料は無料？', '災害からの復旧は？', '道路はまだ申し込める？', '科学技術・研究は？', '国債費と国債は同じ？',
  'マイナ保険証は？', '統計データは？', '障害者がもらえる手当は？', '夫が亡くなった。年金は？', '妻が亡くなりました。年金はどうなりますか', '人口が減ると税金は減る？'
];

/** 中身を書いた法律や案のことばが入っていても、聞いているのは、その中身のことではない質問 */
const OTHERS: readonly string[] = [
  '健康保険の手続きは？', '健康保険はいつまで？', '健康保険の切り替えは？', 'パソコンは買える？', '投票率は？', '振込先の口座番号を変えたい', '観光客を増やしたい', '美容室の補助金は？',
  'シャッターを直す補助金は？', '個人情報を盗まれた。どうすればいい？', 'パスポートをなくした', '国旗を買いたい', '詐欺の件数は？', '選挙に出たい', '郵便が届かない', 'バスの時間が知りたい', '銀行で払える？',
  '公務員だともらえない？', '免許の更新はいくら？', '薬局で薬を受け取るには？', 'ワクチンはどこで打てる？', '警察に相談したい', '闇バイトに応募してしまった', '口座を売られた', 'ロケットの予算は？', '自衛官になりたい',
  '空き家をどうにかしたい', '教科書の予算は？', '防衛費は何に使われている？'
];

describe('ふだんの言い方の質問（実際のデータ）', () => {
  it('中身を書いた法律の行が、答えに出る。名前か呼び方が、質問にそのまま無くても', () => {
    for (const [q, key] of EVERYDAY) {
      const [id, n = '1'] = key.split('~');
      const u = model.visibleUpdates.find(x => x.id === `curated:${id}`);
      const c = u?.changes?.[+n - 1];
      if (!u || !c) continue;
      const text = ask(q, undefined, lastDay).text;
      expect(text.includes(c.name) || (u.changes!.length === 1 && text.includes(u.summary.slice(0, 20))), `${q}（${c.name}）：${text}`).toBe(true);
    }
    expect(EVERYDAY.filter(([, key]) => model.visibleUpdates.some(u => u.id === `curated:${key.split('~')[0]}`)).length).toBeGreaterThan(0);
  });

  it('税率・予算の項目・制度の答えがある質問は、その答えのまま。自分のことを話してから聞いた文に、ことばの似た別の行を出さない', () => {
    for (const q of KEPT) expect(ask(q, undefined, lastDay).text, q).not.toContain('次の動きの説明');
  });

  it('だれかの・何かのときの税金のことに、国の税収の総額で答えない', () => {
    for (const q of ['土地を買ったときの税金がかからないのはいくらまで？', 'ふるさと納税の寄付のうち市に残るのは何割？', '親が死ぬと税金はかかる？']) expect(ask(q, undefined, lastDay).text, q).not.toContain('税収は');
    for (const q of ['税金は全部でいくら？', '人口が減ると税金は減る？']) expect(ask(q, undefined, lastDay).text, q).toContain('税収は');
  });

  it('「一人親方」は、ひとり親ではない。使える制度を聞いていれば、個人事業主のこと。労災と変わることは、その名前のまま', () => {
    for (const q of ['一人親方が使える補助金は？', '一人親方です。使える制度は？', '大工の一人親方の労災保険はどう変わる？']) expect(ask(q, undefined, lastDay).text, q).not.toMatch(/ひとり親|児童扶養手当/);
    expect(ask('一人親方が使える補助金は？', undefined, lastDay).text).toBe(ask('個人事業主が使える補助金は？', undefined, lastDay).text);
    expect(ask('一人親方の労災はどう変わる？', undefined, lastDay).text).toContain('一人親方など');
    for (const q of ['一人親が使える制度は？', 'ひとり親が使える制度は？']) expect(ask(q, undefined, lastDay).text, q).toContain('ひとり親');
  });

  it('「労災で夫を亡くした」は、妻を亡くした夫の年金のことではない', () => {
    for (const q of ['労災で夫を亡くしたときの年金は増える？', '夫が労災で死んだら年金は？']) {
      const a = ask(q, undefined, lastDay).text;
      expect(a, q).not.toMatch(/^「仕事が原因で妻を亡くした夫の年金」は/);
      expect(a, q).toContain('遺族が1人のときの、労災の年金の額');
    }
    expect(ask('労災で妻を亡くした夫の年金は？', undefined, lastDay).text).toMatch(/^「仕事が原因で妻を亡くした夫の年金」は/);
  });

  it('見せることばは、打ったままの字で', () => {
    expect(ask('手書きの遺言に印鑑は必要？', undefined, lastDay).text).toContain('「手書きの遺言」「印鑑」のことは');
    expect(ask('RSウイルスの注射は定期接種になる？', undefined, lastDay).text).toContain('「RSウイルスの注射」');
  });

  it('行のあとに付ける「〜でさがす」は、手元の記録に当たることばだけ', () => {
    const corpora = Object.values(modelCorpora(model, lastDay));
    const seeks = EVERYDAY.flatMap(([q]) => {
      const a = ask(q, undefined, lastDay);
      return a.text.includes('次の動きの説明') ? (a.actions ?? []).flatMap(x => (x.run.kind === 'search' ? [[q, x.run.query] as const] : [])) : [];
    });
    expect(seeks.filter(([, w]) => !corpora.some(c => anyMatch(c, parseQuery(w))))).toEqual([]);
    expect(seeks.length).toBeGreaterThan(0);
    expect((ask('手書きの遺言に印鑑は必要？', undefined, lastDay).actions ?? []).map(x => x.run.kind)).toEqual(['update']);
  });

  it('ことばが重なるだけの質問には、行を出さない', () => {
    for (const q of OTHERS) {
      const a = ask(q, undefined, lastDay);
      const rows = [a.action, ...(a.actions ?? [])].flatMap(x => (x?.run.kind === 'update' ? [x.run.id] : [])).filter(id => NAMED.some(r => r.u.id === id.split('~')[0]));
      expect(rows, `${q}：${a.text}`).toEqual([]);
      expect(a.text, q).not.toContain('次の動きの説明');
    }
  });
});

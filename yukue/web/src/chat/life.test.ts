import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import files from '../data/files.json';
import { cleanPrograms } from '../data/load.ts';
import { modelCorpora } from '../lib/search/corpora.ts';
import { searchAll } from '../lib/search/engine.ts';
import { AppStore, type Env } from '../state/store.ts';
import { jgrant, makeModel } from '../test/fixtures.ts';
import { absentOf, LIFE_IDS, lifeOf } from './life.ts';
import { localAnswer } from './local.ts';
import { screenLabel } from './screen.ts';
import type { ChatContext, ChatReply } from './types.ts';

/** 人が確かめた制度（実際の一覧。ここにある制度の id と「対象」は、人が直すファイルだけで変わる） */
const programs = cleanPrograms(JSON.parse(readFileSync(fileURLToPath(new URL(`../../../data/${files.programs}`, import.meta.url)), 'utf8')) as unknown) ?? [];
const model = makeModel({ programs });
const ctxOf = (model: ReturnType<typeof makeModel>): ChatContext => {
  const env: Env = { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => new Date('2026-12-17T03:00:00Z') };
  const state = new AppStore(model, env).getState();
  return { model, state, screen: screenLabel(model, state), today: '2026-12-17' };
};
const ctx = ctxOf(model);
const ask = (q: string): ChatReply => localAnswer(q, ctx, () => false);
const ids = (q: string): string => (lifeOf(q, programs)?.programs ?? []).map(p => p.id).join(' ');
const nameOf = (id: string): string => programs.find(p => p.id === id)?.name ?? `（${id} が無い）`;

describe('暮らしの場面・ふだんの呼び方から、制度へ（実際の一覧）', () => {
  it('表に書いた制度は、どれも一覧にある', () => {
    expect(LIFE_IDS.filter(id => !programs.some(p => p.id === id))).toEqual([]);
    expect(LIFE_IDS.length).toBeGreaterThan(15);
  });

  it('ふだんの呼び方：その制度1つ。答えは、呼び方と制度の名前のつながりを先に言う', () => {
    for (const [q, called, id] of [
      ['失業保険は？', '失業保険', 'kihon'],
      ['失業手当はいくらもらえる？', '失業手当', 'kihon'],
      ['高校無償化は？', '高校無償化', 'shugaku'],
      ['大学無償化の条件は？', '大学無償化', 'koutou-shugaku'],
      ['大学の授業料無償化は？', '大学の授業料無償化', 'koutou-shugaku'],
      ['高等教育の無償化は？', '高等教育の無償化', 'koutou-shugaku'],
      ['高校の授業料の無償化はいつから？', '高校の授業料の無償化', 'shugaku'],
      ['出産一時金はいくら？', '出産一時金', 'shussan'],
      ['母子手当は？', '母子手当', 'jifu'],
      ['父子家庭手当は？', '父子家庭手当', 'jifu'],
      ['子ども手当は？', '子ども手当', 'jidou'],
      ['育休手当は？', '育休手当', 'ikukyu'],
      ['育休中の手当は？', '育休中の手当', 'ikukyu'],
      ['高額医療費は？', '高額医療費', 'kougaku']
    ] as const) {
      expect(ids(q), q).toBe(id);
      expect(ask(q).text.split('\n')[0], q).toBe(`「${called}」は、「${nameOf(id)}」のことです。`);
    }
  });

  it('ふだんの呼び方は、「さがす」でも同じ制度が見つかる（shared/words.ts の SAME に同じ組がある）', () => {
    for (const [word, id] of [
      ['失業保険', 'kihon'],
      ['失業手当', 'kihon'],
      ['高校無償化', 'shugaku'],
      ['高校の無償化', 'shugaku'],
      ['高校授業料無償化', 'shugaku'],
      ['高校の授業料の無償化', 'shugaku'],
      ['大学無償化', 'koutou-shugaku'],
      ['大学の授業料無償化', 'koutou-shugaku'],
      ['大学の授業料の無償化', 'koutou-shugaku'],
      ['高等教育無償化', 'koutou-shugaku'],
      ['出産一時金', 'shussan'],
      ['母子手当', 'jifu'],
      ['父子手当', 'jifu'],
      ['母子家庭手当', 'jifu'],
      ['子ども手当', 'jidou'],
      ['子供手当', 'jidou'],
      ['育休手当', 'ikukyu'],
      ['育児休業手当', 'ikukyu'],
      ['育休中の手当', 'ikukyu'],
      ['育児休業中の手当', 'ikukyu'],
      ['高額医療費', 'kougaku']
    ] as const) {
      const hits = searchAll(modelCorpora(model, ctx.today), word, {}).kinds.programs?.hits ?? [];
      expect(hits.map(h => h.title), word).toContain(nameOf(id));
    }
  });

  it('人の暮らしの場面', () => {
    for (const [q, want] of [
      ['会社を長く休んだときにお金は出る？', 'shoubyou'],
      ['うつ病で休んだときの給付は？', 'shoubyou'],
      ['休職中にもらえるお金は？', 'shoubyou'],
      ['入院したらお金は戻る？', 'kougaku shoubyou'],
      ['医療費が高いときは？', 'kougaku'],
      ['失業したら？', 'kihon kyushokusha'],
      ['会社を辞めたら何がもらえる？', 'kihon kyushokusha'],
      ['仕事が見つからない', 'kyushokusha kunren'],
      ['転職の支援は？', 'kyushokusha kunren'],
      ['資格を取りたい', 'kunren'],
      ['学び直しの支援は？', 'kunren'],
      ['家賃が払えない', 'jukyo'],
      ['家賃の支援は？', 'jukyo'],
      ['生活が苦しい', 'seiho jukyo kyushokusha'],
      ['育休中の給付は？', 'ikukyu'],
      ['ひとり親が使える制度は？', 'jifu jidou'],
      ['シングルマザーの支援', 'jifu jidou'],
      ['子どもが生まれたときの給付金は？', 'shussan jidou ikukyu'],
      ['妊娠したら？', 'shussan jidou ikukyu'],
      ['私立高校の授業料の補助は？', 'shugaku'],
      ['大学の学費の支援は？', 'koutou-shugaku'],
      ['年金が少ないときは？', 'nenkin-shien'],
      ['会社員が失業したら？', 'kihon kyushokusha'],
      ['雇用保険の給付は？', 'kihon ikukyu kunren'],
      ['雇用保険は？', 'kihon ikukyu kunren'],
      ['健康保険からもらえるお金は？', 'kougaku shoubyou shussan'],
      ['健康保険の手続きは？', 'kougaku shoubyou shussan']
    ] as const)
      expect(ids(q), q).toBe(want);
  });

  it('場面が2つあれば、両方の制度。「お金がない」だけのような広い言い方は、ほかの場面が無いときだけ', () => {
    for (const [q, want] of [
      ['失業して家賃が払えない', 'kihon kyushokusha jukyo'],
      ['離婚して子ども2人を育てています。手当はありますか', 'jifu jidou'],
      ['お金がない', 'seiho jukyo kyushokusha'],
      ['お金がなくて大学に行けない', 'koutou-shugaku'],
      ['お金がなくて高校の授業料が払えない', 'shugaku']
    ] as const)
      expect(ids(q), q).toBe(want);
    expect(ask('失業して家賃が払えない').text.split('\n')[0]).toBe('失業したとき・仕事を辞めたときと、家賃に困ったときの制度です（3件）。');
  });

  it('会社の場面', () => {
    for (const [q, want] of [
      ['パートを正社員にすると助成金は出る？', 'career'],
      ['従業員を休ませるときの助成金は？', 'koyouchousei'],
      ['社員の研修に使える助成金は？', 'jinzai'],
      ['男性の育休の助成金は？', 'ryouritsu'],
      ['社員が育休を取るときの支援は？', 'ryouritsu'],
      ['最低賃金を上げるときの助成金は？', 'gyomu'],
      ['店を開くときの融資は？', 'jfc-sogyo'],
      ['起業するときにお金を借りたい', 'jfc-sogyo']
    ] as const)
      expect(ids(q), q).toBe(want);
  });

  it('会社の場面：同じことばの入った補助金があれば、制度の名前を1行で言ってから、数えて並べる。無ければ、制度だけ', () => {
    const p = programs.find(x => x.id === 'jinzai')!;
    const withGrant = ctxOf(makeModel({ programs, jgrants: { generatedAt: '2026-12-17T00:00:00.000Z', items: [jgrant({ id: 'g1', title: '従業員の研修を応援する助成金', end: '2027-01-31' })] } }));
    const a = localAnswer('従業員の研修に使える助成金は？', withGrant, () => false);
    const lines = a.text.split('\n');
    expect(lines[0]).toBe(`従業員に研修や訓練を受けさせるときの制度は、${p.name}です（通年）。`);
    expect(lines[1]).toBe('題や対象に「従業員」と、「研修」の両方が入っている補助金・助成金は1件です（受付中）。');
    expect(lines[2]).toContain('・従業員の研修を応援する助成金');
    expect(a.sources?.[0]?.url).toBe(p.link.url);
    // 補助金が無いとき
    expect(ask('従業員の研修に使える助成金は？').text.startsWith(`${p.name}は、`)).toBe(true);
    // 数えた補助金・助成金に、その制度がもう並んでいれば、くり返さない
    const both = ask('育児休業の助成金は？').text;
    expect(both.split('\n')[0]).toMatch(/^題や対象に/);
    expect(both).toContain(nameOf('ryouritsu'));
  });

  it('当てはめない：制度の名前そのもの、お金の使いみち・動き・理由の質問、一覧に無い制度のこと、事業者の補助金の話題', () => {
    for (const q of [
      '児童手当はいくら？',
      '求職者支援制度は？',
      '失業保険の予算は？',
      '高校無償化の動きは？',
      '出産一時金はなぜ増えた？',
      '失業率の統計は？',
      '産休のお金は？',
      '介護で休むときの給付は？',
      '子どもの医療費は無料？',
      '家賃の補助金は？',
      '転職支援の事業の補助金は？',
      '学費は？',
      '年金は何歳から？',
      '退職金の税金は？',
      '生活困窮者を支える団体の補助金は？',
      '介護職員の研修は？',
      // 同じことばでも、ほかの理由・ほかの保険
      '法事で会社を休む',
      '選挙で仕事を休んでもいい？',
      'ペットの入院費は？',
      '猫の手術代が高い',
      '出産費用の無償化はいつから？',
      '国民健康保険は？',
      '雇用保険料はいくら？',
      '健康保険証は？',
      '失業中の人は何人いる？'
    ])
      expect(ids(q), q).toBe('');
  });

  it('よく聞かれるが一覧に無い制度は、一覧に無いと言う。ほかの制度では答えない。サイトの中に当たるときだけ、さがすボタンも', () => {
    for (const [q, name] of [
      ['産休のお金は？', '出産手当金（産休のあいだの給付）'],
      ['介護で休むときの給付は？', '介護休業給付'],
      ['遺族年金はもらえますか', '遺族年金'],
      ['障害年金は？', '障害年金'],
      ['障がい年金はいくら？', '障害年金'],
      ['子どもの医療費は無料？', '子どもの医療費の助成'],
      ['労災の補償は？', '労災保険の給付'],
      ['仕事中のけがの給付は？', '労災保険の給付'],
      ['就学援助は？', '就学援助'],
      ['奨学金を返せません', '奨学金の返還の猶予や減額']
    ] as const) {
      expect(absentOf(q, programs)?.name, q).toBe(name);
      const a = ask(q);
      expect(a.text, q).toBe(`${name}は、このサイトの制度の一覧（${programs.length}件）にありません。担当省庁や市区町村のページで確かめてください。`);
      expect(a.action, q).toBeUndefined();
      expect(a.actions?.map(x => x.run), q).toEqual([{ kind: 'programs', aud: 'all' }]);
    }
    const found = localAnswer('奨学金を返せません', ctx, w => w === '奨学金');
    expect(found.actions?.map(x => x.run)).toEqual([
      { kind: 'search', query: '奨学金' },
      { kind: 'programs', aud: 'all' }
    ]);
    // 予算や法律を聞く質問には使わない。一覧にその名前の制度が入ったら、そちらで答える
    for (const q of ['遺族年金の改正は？', '障害年金の予算は？', '奨学金は？', '奨学金の返還を支援する会社の補助金は？']) expect(absentOf(q, programs), q).toBeNull();
    expect(absentOf('遺族年金は？', [...programs, { ...programs[0]!, id: 'izoku', name: '遺族年金' }])).toBeNull();
  });

  it('いくつかの制度の答え：場面・件数、1件ずつ名前・対象・金額・受付、開くのはどの制度も並ぶ一覧', () => {
    const a = ask('失業したら？');
    const lines = a.text.split('\n');
    expect(lines[0]).toBe('失業したとき・仕事を辞めたときの制度です（2件）。');
    for (const [i, id] of ['kihon', 'kyushokusha'].entries()) {
      const p = programs.find(x => x.id === id)!;
      expect(lines[i + 1], id).toContain(`・${p.name}：${p.who}`);
      expect(lines[i + 1], id).toContain('通年');
    }
    const run = a.action?.run;
    expect(run?.kind).toBe('programs');
    const aud = run?.kind === 'programs' ? run.aud : '';
    expect(['kihon', 'kyushokusha'].every(id => programs.find(p => p.id === id)!.aud.some(x => x === aud) || aud === 'all')).toBe(true);
  });
});

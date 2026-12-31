import { describe, expect, it } from 'vitest';
import { budget, program, update } from '../../test/fixtures.ts';
import { catalog, grants, matter, matters, programs, rsIndex, rsPayees } from '../../test/searchFixtures.ts';
import type { BudgetFile, RunReport, SourceStatus } from '../../types.ts';
import { CABINET_PROMULGATION, TWIN_MARK } from '../updates.ts';
import { budgetCorpus, datasetsCorpus, datasetUrl, heldTiles, matterHref, mattersCorpus, payeesCorpus, programsCorpus, projectsCorpus, shortWho, updatesCorpus, ymdNumber } from './corpora.ts';
import { parseQuery, searchCorpus } from './engine.ts';
import { aiExcerpt, hitCall, hitContext, rowDue } from './view.ts';
import { SEARCH_KINDS, type Corpus, type SearchHit } from './types.ts';

const first = (c: Corpus, q: string): SearchHit => {
  const hit = searchCorpus(c, parseQuery(q), 1).hits[0];
  if (!hit) throw new Error(`「${q}」に当たるものがありません`);
  return hit;
};

/** どの種類の結果も、同じ形（決まった名前の欄と、決まった型）になっているか */
function expectUniform(hit: SearchHit): void {
  const keys = ['kind', 'id', 'title', 'context', 'yen', 'amount', 'amt', 'due', 'noYen', 'date', 'dateRole', 'badge', 'stage', 'call', 'ai', 'aiText', 'source', 'href', 'external', 'excerpt', 'score', 'exact'];
  expect(Object.keys(hit).filter(k => !keys.includes(k))).toEqual([]);
  expect(SEARCH_KINDS).toContain(hit.kind);
  expect(typeof hit.id).toBe('string');
  expect(hit.id).not.toBe('');
  expect(typeof hit.title).toBe('string');
  expect(typeof hit.context).toBe('string');
  expect(hit.context).not.toMatch(/undefined|null|NaN/);
  expect(typeof hit.score).toBe('number');
  if (hit.external) expect(hit.href).toMatch(/^https:\/\//);
  else expect(hit.href).toMatch(/^#[a-z]+(\/.+)?$/);
  if (hit.yen !== undefined) expect(Number.isFinite(hit.yen) && hit.yen > 0).toBe(true);
  // 金額と「金額なし」の言い方は、どちらか1つだけ。金額の文字は、金額があるときだけ
  expect(hit.yen !== undefined && hit.noYen !== undefined).toBe(false);
  if (hit.amount !== undefined) expect(hit.yen !== undefined && hit.amount.num !== '' && hit.amount.unit !== '').toBe(true);
  if (hit.date !== undefined) expect(hit.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  if (hit.date !== undefined) expect(hit.dateRole).toBeDefined();
  if (hit.badge) expect(hit.badge.text).not.toBe('');
  // 段階の印：立っているところは段階の中、着いた段階はそれより先にならない、ことばは空でない
  if (hit.stage) {
    expect(hit.stage.at).toBeLessThan(hit.stage.n);
    expect(hit.stage.reached).toBeLessThanOrEqual(hit.stage.at);
    expect(hit.stage.word).not.toBe('');
  }
  if (hit.source) expect(hit.source.url).toMatch(/^https:\/\//);
  if (hit.call) expect(['updates', 'matters']).toContain(hit.kind);
  if (hit.ai !== undefined) expect(hit.ai).toBe(true);
}

describe('結果の形（種類ごと）', () => {
  it('政策の動き：日付を右に、府省を説明に、いまの段階を段階の印（stage。政策の動きの行と同じことば）に、種類を印に。行き先は #updates/<ID>', () => {
    const hit = first(
      updatesCorpus([
        update({ id: 'gian:1', title: '再構築の法律案', type: 'law', ministry: '内閣', date: '2026-11-25', stage: { steps: ['閣議決定', '国会審議', '成立'], index: 1, label: '衆議院で審議中' } })
      ]),
      '再構築'
    );
    expectUniform(hit);
    expect(hit).toMatchObject({ kind: 'updates', context: '内閣', stage: { n: 3, reached: 1, at: 1, word: '衆議院で審議中' }, badge: { text: '法律' }, date: '2026-11-25', dateRole: 'event', href: '#updates/gian%3A1', external: false });
    expect(hit.yen).toBeUndefined();
    expect(hit.call).toBeUndefined();
    expect(hit.ai).toBeUndefined();
  });

  it('政策の動き：段階のない制度の発表（収集の規則が段階を付けなかったもの）は、説明が府省だけ（「・」も段階の名前も付けない）', () => {
    const hit = first(updatesCorpus([update({ id: 'mof:kokko', title: '国庫の状況報告書（財務省調査）', type: 'system', ministry: '財務省', date: '2026-12-04' })]), '国庫');
    expectUniform(hit);
    expect(hit).toMatchObject({ context: '財務省', badge: { text: '制度' } });
    expect(hit.stage).toBeUndefined();
    expect(hitContext(hit, '2026-12-05')).toBe('財務省');
  });

  it('政策の動き：法律や案の中身（changes）でも見つかる。1つの動きに変わることが2つ以上あれば、2つめからは、それぞれ1行で、その行へ行く', () => {
    const plan = update({
      id: 'curated:taiko',
      title: '税制改正の大綱を閣議決定',
      type: 'tax',
      ministry: '財務省',
      date: '2026-12-25',
      summary: '税の変え方の案です。',
      changes: [
        { name: 'ベビーシッターと、家事サービス', aka: ['家事代行'], to: '利用料の20%', who: '利用料を払う人。', checked: '2026-12-31' },
        { name: '新築マンションを、早く売ったときの税金', from: '39%', to: '52%', qa: { what: '投機を減らすための変更です。', when: '2028年からです。' }, checked: '2026-12-31' },
        { name: '電気自動車の重量税', aka: ['EVの重量税'], to: '年3,000円から9,400円', label: '上乗せ', checked: '2026-12-31' }
      ]
    });
    const law = update({ id: 'curated:kifu', title: '政治への寄附を制限する法律案', type: 'law', ministry: '参議院議員提出の法案', date: '2026-12-23', changes: [{ name: '企業や団体の、政治への寄附', aka: ['企業献金'], to: '政党の支部への寄附を制限する、長い説明の句です', checked: '2026-12-31' }] });
    const c = updatesCorpus([plan, law]);
    const rows = (q: string): string[] => searchCorpus(c, parseQuery(q), 9).hits.map(h => `${h.id} ${h.title} ${h.href}`);
    expect(c.docs).toHaveLength(4);
    expect(new Set(c.docs.map((_, i) => c.hit(i).id)).size).toBe(4);
    // 1つめの変わることは、動きの行。題に無いことばは、どこに書いてあるかを抜き出す
    const one = first(c, 'ベビーシッター');
    expectUniform(one);
    expect(one).toMatchObject({ id: 'curated:taiko', title: '税制改正の大綱を閣議決定', href: '#updates/curated%3Ataiko', excerpt: '変わること：ベビーシッターと、家事サービス' });
    // 2つめからは、名前と、いくらから、いくらに。何の中身かを、説明に
    const two = first(c, 'マンション');
    expectUniform(two);
    expect(two).toMatchObject({ id: 'curated:taiko~2', title: '新築マンションを、早く売ったときの税金：39%から52%に', context: '財務省 ・ 税制改正の大綱を閣議決定', href: '#updates/curated%3Ataiko~2', date: '2026-12-25', badge: { text: '税' } });
    expect(rows('大綱 マンション')).toEqual(['curated:taiko~2 新築マンションを、早く売ったときの税金：39%から52%に #updates/curated%3Ataiko~2']);
    expect(first(c, '投機').excerpt).toBe('説明：39% 52% 投機を減らすための変更です。 2028年からです。');
    // ふだんの呼び方は、名前がぴったり同じものと同じに先へ。府省の名前では、動きの行だけ
    expect(first(c, 'EVの重量税')).toMatchObject({ id: 'curated:taiko~3', title: '電気自動車の重量税：年3,000円から9,400円を上乗せ', exact: true });
    expect(first(c, '企業献金')).toMatchObject({ id: 'curated:kifu', exact: true, excerpt: 'ほかの呼び方：企業献金' });
    expect(rows('財務省')).toEqual(['curated:taiko 税制改正の大綱を閣議決定 #updates/curated%3Ataiko']);
    // 変わることの名前がぴったり同じでも、制度の呼び方（制度と補助金の別名）より先にはしない
    expect(first(c, '電気自動車の重量税').exact).toBe(false);
  });

  it('政策の動き：開いた中の「何が変わる・だれに関係・いつから」（人が書いたもの）でも見つかる。変わることが2つ以上あれば、それぞれの説明で', () => {
    const qa = { what: '耐火建築物の決まりが変わります。', who: '国と自治体です。', when: 'まだ決まっていません。' };
    const change = { name: '庁舎の決まり', to: '新しくする', checked: '2026-12-31' };
    const c = updatesCorpus([
      update({ id: 'one', title: '庁舎の法律が公布', type: 'law', qa, changes: [change] }),
      update({ id: 'none', title: '建物の計画を閣議決定', type: 'system', qa: { ...qa, what: '免震の建物を増やします。' } }),
      update({ id: 'two', title: '学校の法律が公布', type: 'law', qa: { ...qa, what: '木造の校舎のことです。' }, changes: [change, { ...change, name: '校庭の決まり', qa: { what: '芝生を植えやすくします。', when: 'まだ決まっていません。' } }] }),
      update({ id: 'ai', title: '駅の法律が公布', type: 'law', qa: { ...qa, what: '改札の決まりが変わります。' }, enriched: 'ai' })
    ]);
    const ids = (q: string): string[] => searchCorpus(c, parseQuery(q), 9).hits.map(h => h.id);
    expect(ids('耐火建築物')).toEqual(['one']);
    expect(first(c, '耐火建築物').excerpt).toContain('耐火建築物の決まりが変わります。');
    expect(ids('免震')).toEqual(['none']);
    expect(first(c, '免震').excerpt).toBe('説明：免震の建物を増やします。 国と自治体です。 まだ決まっていません。');
    expect([ids('木造'), ids('芝生'), ids('改札')]).toEqual([[], ['two~2'], []]);
  });

  it('政策の動き：公募・意見募集は、段階の名前を説明に書かず、段階と締切を持つ（きょうの状態は、画面が日付で決める）', () => {
    const stage = { steps: ['予告', '公募中', '審査', '採択'], index: 1, label: '公募中' };
    const hit = first(
      updatesCorpus([update({ id: 'jgrants:a0W5h00000GMgXBEA1', title: '事業再構築補助金', type: 'grant', ministry: 'Jグランツ掲載', date: '2026-11-25', stage, deadline: '2026-12-15' })]),
      '事業再構築'
    );
    expectUniform(hit);
    expect(hit).toMatchObject({ context: 'Jグランツ掲載', call: { stage, deadline: '2026-12-15' }, badge: { text: '補助金' } });
    // 段階の印のことばは、状態を言わない呼び名（きょうの状態は、状態の札 CallChip が日付で言う）
    expect(hit.stage).toEqual({ n: 4, reached: 1, at: 1, word: '公募' });
    // 締切のないものは、締切を持たない（状態は言わない）
    const none = first(updatesCorpus([update({ id: 'env:1', title: '省エネの公募', type: 'grant', stage })]), '省エネ');
    expect(none.call).toEqual({ stage });
  });

  it('政策の動き：公募と同じ公募の、人が確かめた制度（lib/callProgram.ts）も call に持つ。行の説明は、その制度の手順の期限を日付で言い足す', () => {
    const stage = { steps: ['予告', '公募中', '審査', '採択'], index: 1, label: '公募中' };
    const prog = program({ id: 'jizoku-p', status: 'open', deadline: '2026-12-15', cutoffs: [{ date: '2026-12-04', what: '事業支援計画書（様式4）の発行依頼' }] });
    const u = update({ id: 'curated:jizoku', title: '小規模事業者持続化補助金（創業型）第4回', type: 'grant', ministry: '中小企業庁', stage, deadline: '2026-12-15' });
    const hit = first(updatesCorpus([u], x => (x.id === 'curated:jizoku' ? prog : null)), '持続化');
    expectUniform(hit);
    expect(hit.call?.prog?.id).toBe('jizoku-p');
    // 状態は札（hitCall → CallChip。政策の動きの行と同じ）、締切まであと何日かは行の左（rowDue）、締め切られたことと手順の期限は説明の1行
    expect(hitContext(hit, '2026-12-03')).toBe('中小企業庁 ・ 事業支援計画書（様式4）の発行依頼は12月4日（金）まで（あと1日）');
    expect(hitContext(hit, '2026-12-04')).toBe('中小企業庁 ・ 事業支援計画書（様式4）の発行依頼は、きょう12月4日（金）まで');
    expect(hitContext(hit, '2026-12-05')).toBe('中小企業庁');
    expect([hitCall(hit, '2026-12-05')?.word, hitCall(hit, '2026-12-05')?.cut?.word]).toEqual(['公募中', '依頼済みの人だけ']);
    expect(hitContext(hit, '2026-12-16')).toBe('中小企業庁 ・ 12月15日（火）で締め切られました');
    expect(hitCall(hit, '2026-12-16')?.word).toBe('公募は終了');
    // 結ぶ制度のない公募は、これまでどおり
    expect(first(updatesCorpus([u]), '持続化').call).toEqual({ stage, deadline: '2026-12-15' });
  });

  it('政策の動き：AIが書いた題・要約には ai の印', () => {
    const hit = first(updatesCorpus([update({ id: 'pc:1', title: 'AIの題', summary: 'AIの要約', enriched: 'ai' })]), 'AIの題');
    expectUniform(hit);
    expect(hit.ai).toBe(true);
  });

  it('政策の動き：日付の形がちがうものは、右に出さない', () => {
    const hit = first(updatesCorpus([update({ id: 'x', title: '医療の発表', date: '2026-11' })]), '医療');
    expectUniform(hit);
    expect(hit.date).toBeUndefined();
    expect(hit.dateRole).toBeUndefined();
  });

  it('法案と予算の案件：金額を説明に、いまの段階を段階の印（stage）に、種類の印。行き先は #watch/<ID>', () => {
    const hit = first(mattersCorpus(matters), '令和9年度予算');
    expectUniform(hit);
    expect(hit).toMatchObject({
      kind: 'matters',
      id: 'm:budget-2027',
      context: '122.3兆円',
      badge: { text: '予算' },
      stage: { n: 4, reached: 0, at: 0, word: '概算要求' },
      date: '2026-08-29',
      href: '#watch/m%3Abudget-2027',
      exact: true
    });
    expect(first(mattersCorpus(matters), '医療法').href).toBe('#watch/gian%3A217%3A1');
  });

  it('法案と予算の案件：いまの段階が意見募集・公募なら、段階の名前を「いま：」と書かず、その段階の動きの締切で、きょうの状態を言う', () => {
    const stage = { steps: ['検討', '意見募集', '決定', '開始'], index: 1, label: '意見募集' };
    const u = update({ id: 'pc:9', title: '省令の改正案への意見募集', type: 'system', stage, deadline: '2026-12-19' });
    const m = matter({ id: 'pc:9', title: '省令の改正', steps: ['検討', '意見募集', '決定', '開始'], cur: 1, updateIds: ['pc:9'] });
    const hit = first(mattersCorpus([m], new Map([[u.id, u]])), '省令の改正');
    expectUniform(hit);
    expect(hit.context).toBe('');
    expect(hit.call).toEqual({ stage, deadline: '2026-12-19' });
    // ウォッチの案件の札（matterCall）、政策の動きの行と同じ札とことば
    expect(hitCall(hit, '2026-12-05')?.word).toBe('意見募集中');
    expect(rowDue(hit, '2026-12-05')).toMatchObject({ n: 14, date: '12月19日（土）', soon: true });
    expect(hitContext(hit, '2026-12-05')).toBe('');
    expect(hitCall(hit, '2026-12-20')?.word).toBe('意見募集は終了');
    expect(hitContext(hit, '2026-12-20')).toBe('12月19日（土）で締め切られました');
    expect(rowDue(hit, '2026-12-20')).toBeNull();
    // 締切の日付が分からなければ、段階の印のことばだけ（いまの状態は言わない）。「公募中」は「公募」
    const bare = first(mattersCorpus([m], new Map()), '省令の改正');
    expect([bare.context, bare.call, bare.stage?.word]).toEqual(['', undefined, '意見募集']);
    const grant = first(mattersCorpus([matter({ id: 'g', title: '補助金G', steps: ['予告', '公募中', '審査', '採択'], cur: 1 })]), '補助金G');
    expect([grant.context, grant.stage?.word]).toEqual(['', '公募']);
    // ほかの段階も、段階の印のことば（説明の文に「いま：」とは書かない。ウォッチの段階の線と同じことば）
    const h = first(mattersCorpus([m, matter({ id: 'h', title: '医療H', cur: 2 })], new Map([[u.id, u]])), '医療H');
    expect([h.context, h.stage]).toEqual(['', { n: 5, reached: 2, at: 2, word: '審議' }]);
  });

  it('法案と予算の案件：公募の段階の動きと同じ公募の、人が確かめた制度（lib/callProgram.ts）も call に持つ。政策の動きの行・ウォッチの案件の札と同じことば', () => {
    const stage = { steps: ['予告', '公募中', '審査', '採択'], index: 1, label: '公募中' };
    const prog = program({ id: 'jizoku-p', status: 'open', deadline: '2026-12-15', cutoffs: [{ date: '2026-12-04', what: '事業支援計画書（様式4）の発行依頼' }] });
    const u = update({ id: 'curated:jizoku', title: '持続化補助金（創業型）第4回の公募', type: 'grant', stage, deadline: '2026-12-15' });
    const m = matter({ id: 'curated:jizoku', title: '持続化補助金（創業型）第4回の公募', steps: stage.steps, cur: 1, updateIds: ['curated:jizoku'] });
    const hit = first(mattersCorpus([m], new Map([[u.id, u]]), x => (x.id === 'curated:jizoku' ? prog : null)), '持続化');
    expectUniform(hit);
    expect(hit.call?.prog?.id).toBe('jizoku-p');
    expect(hitContext(hit, '2026-12-03')).toBe('事業支援計画書（様式4）の発行依頼は12月4日（金）まで（あと1日）');
    expect(hitContext(hit, '2026-12-04')).toBe('事業支援計画書（様式4）の発行依頼は、きょう12月4日（金）まで');
    expect(hitContext(hit, '2026-12-05')).toBe('');
    expect(rowDue(hit, '2026-12-05')).toMatchObject({ n: 10, date: '12月15日（火）', soon: true });
    expect([hitCall(hit, '2026-12-05')?.word, hitCall(hit, '2026-12-05')?.cut?.word]).toEqual(['公募中', '依頼済みの人だけ']);
    expect(hitContext(hit, '2026-12-16')).toBe('12月15日（火）で締め切られました');
    expect(hitCall(hit, '2026-12-16')?.word).toBe('公募は終了');
    // 結ぶ制度が無ければ、締切だけ
    const bare = first(mattersCorpus([m], new Map([[u.id, u]])), '持続化');
    expect([hitCall(bare, '2026-12-05')?.word, hitCall(bare, '2026-12-05')?.cut, hitContext(bare, '2026-12-05')]).toEqual(['公募中', undefined, '']);
  });

  it('題が発表元のままで、要約だけをAIが書いたものは、題に ai の印を付けず、抜き出した要約のほうに印（aiText）', () => {
    const own = update({ id: 'pc:2', title: '発表元の題', originalTitle: '発表元の題', summary: 'AIの要約', enriched: 'ai' });
    const inTitle = first(updatesCorpus([own]), '発表元');
    expectUniform(inTitle);
    expect([inTitle.ai, aiExcerpt(inTitle)]).toEqual([undefined, false]);
    const inSummary = first(updatesCorpus([own]), '要約');
    expect([inSummary.ai, inSummary.excerpt, aiExcerpt(inSummary)]).toEqual([undefined, '要約：AIの要約', true]);
    const m = first(mattersCorpus([matter({ id: 'pc:2', title: '発表元の題', summary: 'AIの要約' })], new Map([[own.id, own]])), '要約');
    expect([m.ai, aiExcerpt(m)]).toEqual([undefined, true]);
    // 題にも札があるもの、人・規則が書いたものには、文のほうの札は付けない
    expect(aiExcerpt(first(updatesCorpus([update({ id: 'pc:3', title: 'AIの題', summary: 'AIの要約', enriched: 'ai' })]), '要約'))).toBe(false);
    expect(aiExcerpt(first(updatesCorpus([update({ id: 'pc:4', title: '人の題', summary: '人の要約' })]), '要約'))).toBe(false);
  });

  it('制度：種類・対象・金額にだけ当たったときも、どこに当たったかを抜き出す', () => {
    const c = programsCorpus([], [{ ...grants[0]!, id: 'g1', title: '在宅医療の設備の支援', maxAmount: 3e6 }]);
    expect(first(c, '補助金').excerpt).toBe('種類：補助金');
    expect(first(c, '300万円').excerpt).toBe('金額：上限 300万円');
  });

  it('制度：だれ向けの一覧に出るか（「子育て世帯」「事業者・中小企業」）でも見つかる。名前にあるものが先', () => {
    const c = programsCorpus(
      [program({ id: 'kid', name: '子どもの手当', who: '中学生までの子どもを育てている人', aud: ['family', 'person'] }), program({ id: 'biz', name: '店の補助金', who: '小さな店', aud: ['biz', 'npo'] })],
      [{ ...grants[0]!, id: 'g1', title: '子育て支援の施設の補助金' }]
    );
    expect(searchCorpus(c, parseQuery('子育て'), 10).hits.map(h => [h.id, h.excerpt])).toEqual([
      ['jgrants:g1', undefined],
      ['kid', 'だれ向け：子育て世帯、個人']
    ]);
    expect(searchCorpus(c, parseQuery('中小企業'), 10).hits.map(h => h.id)).toContain('biz');
    expect(searchCorpus(c, parseQuery('自治体'), 10).hits.map(h => h.id)).not.toContain('kid');
  });

  it('法案と予算の案件：題と文を、AIが書いた動き（同じID）から写した案件には ai の印', () => {
    const u = update({ id: 'gian:1', title: 'AIの題', enriched: 'ai' });
    const hit = first(mattersCorpus([matter({ id: 'gian:1', title: 'AIの題' })], new Map([[u.id, u]])), 'AIの題');
    expectUniform(hit);
    expect(hit.ai).toBe(true);
    expect(first(mattersCorpus([matter({ id: 'gian:2', title: '人の題' })], new Map([[u.id, u]])), '人の題').ai).toBeUndefined();
  });

  it('法案と予算の案件：いまの段階の番号がはみ出していても、段階の中に収める。段階が無ければ段階の印を出さない', () => {
    expect(first(mattersCorpus([matter({ id: 'a', title: '医療A', cur: 9 })]), '医療A').stage).toEqual({ n: 5, reached: 4, at: 4, word: '施行' });
    expect(first(mattersCorpus([matter({ id: 'b', title: '医療B', cur: -3 })]), '医療B').stage).toEqual({ n: 5, reached: 0, at: 0, word: '閣議決定' });
    const none = first(mattersCorpus([matter({ id: 'c', title: '医療C', steps: [] })]), '医療C');
    expectUniform(none);
    expect(none.stage).toBeUndefined();
    expect(none.context).toBe('');
  });

  it('法案と予算の案件：着いた段階より先の段階に出来事があれば、そこを進めている段階として印に出す（ウォッチの段階の線と同じことば）', () => {
    const u = update({ id: 'r9', title: '令和9年度予算', type: 'budget', stage: { steps: ['概算要求', '政府案', '国会審議', '成立'], index: 1, label: '政府案を編成中' } });
    const ev = [
      { date: '2026-08-29', at: 0, text: '概算要求' },
      { date: '2026-12-04', at: 1, text: '編成の基本方針', updateId: 'r9' }
    ];
    const m = matter({ id: 'm:r9', title: '令和9年度予算', type: 'budget', origin: 'curated', steps: ['概算要求', '政府案', '国会審議', '成立'], cur: 0, events: ev, updateIds: ['r9'] });
    const hit = first(mattersCorpus([m], new Map([[u.id, u]])), '令和9年度');
    expectUniform(hit);
    // 段階ごとの記録の有無（概算要求と、進めている政府案の段階に出来事がある。記録の無い前の段階は「済み」と描かない：components/UpdateBits.tsx の stepForm）
    expect(hit.stage).toEqual({ n: 4, reached: 0, at: 1, word: '政府案を編成中', recorded: [true, true, false, false] });
    // 動きが無くても、着いたようには言わない
    expect(first(mattersCorpus([m], new Map()), '令和9年度').stage?.word).toBe('政府案に向けて進行中');
    // 案件の動きの行も、案件の段階の線と同じ形（着いたのは概算要求、政府案は進めているところ）。案件が無ければ、動きの段階のまま
    expect(first(updatesCorpus([u], () => null, x => (x.id === 'r9' ? m : null)), '令和9年度').stage).toEqual({ n: 4, reached: 0, at: 1, word: '政府案を編成中', recorded: [true, true, false, false] });
    expect(first(updatesCorpus([u]), '令和9年度').stage).toEqual({ n: 4, reached: 1, at: 1, word: '政府案を編成中' });
  });

  it('法案と予算の案件：審議が止まった案件の段階の印は、止まった形（stopped）。同じ法案の政策の動きの行と同じ形とことば', () => {
    const MEMBER_TAX = ['国会審議', '成立', '施行'];
    const u = update({ id: 'gian:san-222-2', title: '消費税の税率の法律案', type: 'tax', date: '2026-12-14', stage: { steps: MEMBER_TAX, index: 0, label: '議決不要' } });
    const events = [
      { date: '2026-11-11', at: 0, text: '提出' },
      { date: '2026-12-14', at: 0, text: '参議院で議決不要' }
    ];
    const m = matter({ id: u.id, title: u.title, type: 'tax', steps: MEMBER_TAX, cur: 0, stop: '議決不要', events, updateIds: [u.id] });
    const row = first(mattersCorpus([m], new Map([[u.id, u]])), '消費税');
    expectUniform(row);
    expect(row.stage).toEqual({ n: 3, reached: 0, at: 0, word: '参議院で採決せず', stopped: true, recorded: [true, false, false] });
    expect(first(updatesCorpus([u], () => null, x => (x.id === u.id ? m : null)), '消費税').stage).toEqual(row.stage);
    // 動いている案件には、止まった印を付けない
    expect(first(mattersCorpus([{ ...m, stop: undefined, events: events.slice(0, 1) }], new Map()), '消費税').stage).toEqual({ n: 3, reached: 0, at: 0, word: '国会審議', recorded: [true, false, false] });
  });

  it('いまの段階の日付が記録に無い法案（一覧では「成立」、成立させた議決の日が記録に無い）：どちらの行も、日付は「最後の記録」の日。ほかの成立した法案は出来事の日のまま', () => {
    // 衆法 第222回国会 6 の形（2026-12-17 の保存データ）：動きの日付は衆議院の可決の日、案件の日付は参議院の委員会への付託の日
    const MEMBER_LAW = ['国会審議', '成立', '公布', '施行'];
    const u = update({ id: 'gian:shu-222-6', title: '豪雪地帯対策特別措置法の一部を改正する法律', type: 'law', date: '2026-12-01', stage: { steps: MEMBER_LAW, index: 1, label: '成立' } });
    const events = [
      { date: '2026-11-26', at: 0, text: '提出' },
      { date: '2026-12-01', at: 0, text: '衆議院で可決' },
      { date: '2026-12-03', at: 0, text: '参議院の災害対策及び東日本大震災復興特別委員会に付託' }
    ];
    const m = matter({ id: u.id, title: u.title, steps: MEMBER_LAW, cur: 1, events, updateIds: [u.id], updatedAt: '2026-12-03' });
    const up = first(updatesCorpus([u], () => null, x => (x.id === u.id ? m : null)), '豪雪');
    const row = first(mattersCorpus([m], new Map([[u.id, u]])), '豪雪');
    for (const hit of [up, row]) {
      expectUniform(hit);
      expect(hit).toMatchObject({ date: '2026-12-03', dateRole: 'last', stage: { n: 4, reached: 1, at: 1, word: '成立', undated: true } });
    }
    // 成立させた議決の日のある法案は、これまでどおり（動きは動きの日付、案件はいちばん新しい出来事の日。どちらも出来事の日）
    const passed = { ...m, events: [...events, { date: '2026-12-09', at: 1, text: '参議院で可決し、成立' }], updatedAt: '2026-12-09' };
    const u2 = { ...u, date: '2026-12-09' };
    expect(first(updatesCorpus([u2], () => null, x => (x.id === u.id ? passed : null)), '豪雪')).toMatchObject({ date: '2026-12-09', dateRole: 'event', stage: { n: 4, reached: 1, at: 1, word: '成立' } });
    expect(first(updatesCorpus([u2], () => null, x => (x.id === u.id ? passed : null)), '豪雪').stage?.undated).toBeUndefined();
    expect(first(mattersCorpus([passed], new Map([[u.id, u2]])), '豪雪')).toMatchObject({ date: '2026-12-09', dateRole: 'event' });
    expect(first(mattersCorpus([passed], new Map([[u.id, u2]])), '豪雪').stage).toEqual({ n: 4, reached: 1, at: 1, word: '成立', recorded: [true, true, false, false] });
    // 案件が引けない動きは、動きの日付のまま
    expect(first(updatesCorpus([u]), '豪雪')).toMatchObject({ date: '2026-12-01', dateRole: 'event' });
  });

  it('同じ件の2つの知らせ（別の情報源が出した同じ件の動き）：政策の動きの行は、どちらも同じ状態・締切・段階のことば（行に出すときと同じ twinSeen）', () => {
    // 2026-12-17 の保存データと同じ形：e-Gov の意見募集（締切あり）と、同じ件の総務省の報道資料（締切なし）。収集システムが、たがいのリンクを印付きで加えたもの
    const SYSTEM = ['検討', '意見募集', '決定', '開始'];
    const EGOV = 'https://public-comment.e-gov.go.jp/servlet/Public?CLASSNAME=PCMMSTDETAIL&id=145210813&Mode=0';
    const SOUMU = 'https://www.soumu.go.jp/menu_news/s-news/01kiban03_02001035.html';
    const egov = update({ id: 'pubcomment:145210813', title: '運用ガイドラインの改正案に対する意見募集', ministry: '総務省', date: '2026-12-16', deadline: '2027-01-19', stage: { steps: SYSTEM, index: 1, label: '意見募集' }, links: [{ name: 'e-Gov パブリック・コメント', url: EGOV }, { name: `総務省${TWIN_MARK}`, url: SOUMU }] });
    const soumu = update({ id: 'soumu:369d0daf5173', title: '運用ガイドラインの改正案に対する意見募集', ministry: '総務省', date: '2026-12-15', stage: { steps: SYSTEM, index: 1, label: '意見募集' }, links: [{ name: '総務省', url: SOUMU }, { name: `e-Gov パブリック・コメント${TWIN_MARK}`, url: EGOV }] });
    const by = new Map([egov, soumu].map(u => [u.id, u] as const));
    const rows = searchCorpus(updatesCorpus([egov, soumu], () => null, () => null, by), parseQuery('運用ガイドライン'), 5).hits;
    const of = (id: string) => rows.find(h => h.id === id)!;
    for (const h of rows) expectUniform(h);
    expect(of(soumu.id).call?.deadline).toBe('2027-01-19');
    expect(hitCall(of(soumu.id), '2026-12-17')).toEqual(hitCall(of(egov.id), '2026-12-17'));
    expect(hitContext(of(soumu.id), '2026-12-17')).toBe(hitContext(of(egov.id), '2026-12-17'));
    expect(hitCall(of(soumu.id), '2026-12-17')?.word).toBe('意見募集中');
    // 一覧を渡さなければ（相手を引けなければ）、これまでどおり、締切の分からない意見募集
    expect(first(updatesCorpus([soumu]), '運用ガイドライン').call?.deadline).toBeUndefined();
    // 公募の知らせが借りた締切でも、同じ回の制度を引く（締切の時刻と手順の期限を、締切を記録している項目と同じに言う）
    const CALL = { steps: ['予告', '公募中', '審査', '採択'], index: 1, label: '公募中' };
    const pair = new Map([{ ...egov, stage: CALL }, { ...soumu, stage: CALL }].map(u => [u.id, u] as const));
    const prog = program({ id: 'p', status: 'open', deadline: '2027-01-19', statusText: '受付中 ・ 2027年1月19日 17時まで', timeUp: true });
    const calls = searchCorpus(updatesCorpus([...pair.values()], u => (u.deadline === prog.deadline ? prog : null), () => null, pair), parseQuery('運用ガイドライン'), 5).hits;
    expect(calls.map(h => hitCall(h, '2027-01-19')?.line)).toEqual(['1月19日（火）17時で締め切られました', '1月19日（火）17時で締め切られました']);
    // 閣議の案件と同じ政令の府省の発表：段階のことばを、くわしいほうにそろえる
    const KANTEI = 'https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026112701.html';
    const MAFF = 'https://www.maff.go.jp/j/press/kanbo/bunsyo/saigai/261127.html';
    const kakugi = update({ id: 'kakugi:1', title: '激甚災害の指定に関する政令', stage: { steps: SYSTEM, index: 2, label: '政令を決定' }, links: [{ name: '首相官邸 閣議案件', url: KANTEI }, { name: `農林水産省${TWIN_MARK}`, url: MAFF }] });
    const maff = update({ id: 'maff:1', title: '激甚災害の指定に関する政令について', stage: { steps: SYSTEM, index: 2, label: '決定' }, links: [{ name: '農林水産省', url: MAFF }, { name: `首相官邸 閣議案件${TWIN_MARK}`, url: KANTEI }] });
    const words = searchCorpus(updatesCorpus([kakugi, maff], () => null, () => null, new Map([kakugi, maff].map(u => [u.id, u] as const))), parseQuery('激甚災害'), 5).hits.map(h => h.stage?.word);
    expect(words).toEqual(['政令を決定', '政令を決定']);
  });

  it('成立のあとに閣議で公布を決めた法律：法案と予算の案件の行の日付は、成立の日（閣議の日ではない）。政策の動きの行と同じ日で、並びもその日', () => {
    // 閣法 第222回国会 11 の形（2026-12-17 の保存データ）：12月2日に成立、12月4日の閣議で公布を決定。案件の updatedAt は閣議の日
    const LAW = ['検討', '閣議決定', '国会審議', '成立', '公布', '施行'];
    const u = update({ id: 'gian:kaku-222-11', title: '指定水路の利用の合理化に関する法律', type: 'law', date: '2026-12-02', stage: { steps: LAW, index: 3, label: '成立' } });
    const events = [
      { date: '2026-10-13', at: 2, text: '提出' },
      { date: '2026-11-10', at: 2, text: '衆議院で可決' },
      { date: '2026-12-02', at: 3, text: '参議院で可決し、成立' },
      { date: '2026-12-04', at: 3, text: CABINET_PROMULGATION }
    ];
    const m = matter({ id: u.id, title: u.title, steps: LAW, cur: 3, events, updateIds: [u.id], updatedAt: '2026-12-04' });
    const row = first(mattersCorpus([m], new Map([[u.id, u]])), '指定水路');
    expectUniform(row);
    expect(row).toMatchObject({ date: '2026-12-02', dateRole: 'event', stage: { n: 6, reached: 3, at: 3, word: '成立' } });
    expect(row.stage?.undated).toBeUndefined();
    expect(first(updatesCorpus([u], () => null, x => (x.id === u.id ? m : null)), '指定水路')).toMatchObject({ date: '2026-12-02', dateRole: 'event' });
    // 並びも行の日付で：12月3日の出来事のある案件が、先に来る
    const other = matter({ id: 'gian:x', title: '指定水路のほかの法律', steps: LAW, cur: 2, events: [{ date: '2026-12-03', at: 2, text: '衆議院で可決' }], updateIds: [], updatedAt: '2026-12-03' });
    expect(searchCorpus(mattersCorpus([m, other], new Map([[u.id, u]])), parseQuery('指定水路'), 5).hits.map(h => h.id)).toEqual(['gian:x', u.id]);
  });

  it('法案と予算の案件の行き先：どの案件も、ウォッチの画面（#watch/<ID>）。公式のページは出典になる', () => {
    const top = matter({ id: 'm:top', title: '医療T', top: true, updateIds: ['u1'] });
    expect(matterHref(top)).toEqual({ href: '#watch/m%3Atop', external: false });
    // 最後の段階まで進んだ案件も、ウォッチしていない案件も、同じ所で開く
    expect(matterHref({ ...top, cur: 4 })).toEqual({ href: '#watch/m%3Atop', external: false });
    const m = matter({ id: 'gian:1', title: '医療法', updateIds: ['gone', 'u2', 'u3'], links: [{ name: '衆議院 議案経過', url: 'https://www.shugiin.go.jp/a.htm' }] });
    expect(matterHref(m)).toEqual({ href: '#watch/gian%3A1', external: false });
    const hit = first(mattersCorpus([m]), '医療法');
    expectUniform(hit);
    expect(hit).toMatchObject({ href: '#watch/gian%3A1', external: false, source: { name: '衆議院 議案経過', url: 'https://www.shugiin.go.jp/a.htm' } });
  });

  it('出典：政策の動きは一次情報の1つめ、制度は公式ページ、補助金はJグランツのページ（https のものだけ）', () => {
    const u = first(updatesCorpus([update({ id: 'a', title: '医療の発表', links: [{ name: '旧', url: 'http://example.invalid/' }, { name: '厚生労働省', url: 'https://www.mhlw.go.jp/x.html' }] })]), '医療');
    expect(u.source).toEqual({ name: '厚生労働省', url: 'https://www.mhlw.go.jp/x.html' });
    expect(first(updatesCorpus([update({ id: 'b', title: '医療の発表' })]), '医療').source).toBeUndefined();
    expect(first(programsCorpus(programs, grants), '児童手当').source).toEqual({ name: 'こども家庭庁', url: 'https://www.cfa.go.jp/' });
    expect(first(programsCorpus(programs, grants), '医療DX').source).toEqual({ name: 'Jグランツ', url: 'https://www.jgrants-portal.go.jp/subsidy/g-soon' });
    expect(first(programsCorpus([], grants), '医療的ケア').source).toBeUndefined();
  });

  it('制度：対象を説明に、金額を金額の列に、受付の状態を印に。行き先は #find/<ID>', () => {
    const hit = first(programsCorpus(programs, grants), '児童手当');
    expectUniform(hit);
    expect(hit).toMatchObject({ kind: 'programs', id: 'jidou', context: '高校生年代までの子どもを育てている世帯', amt: '月1万〜3万円', badge: { text: '通年', tone: 'open' }, href: '#find/jidou', external: false });
    expect(hit.date).toBeUndefined();
  });

  it('制度：締切があれば右に出す。受付の状態ごとの印', () => {
    const p = { ...programs[0]!, id: 'p1', name: '医療の制度', status: 'soon' as const, deadline: '2027-01-15' };
    const hit = first(programsCorpus([p], []), '医療の制度');
    expect(hit).toMatchObject({ date: '2027-01-15', dateRole: 'deadline', badge: { text: 'これから', tone: 'soon' } });
    expect(first(programsCorpus([{ ...p, status: 'closed' }], []), '医療の制度').badge).toEqual({ text: '受付終了', tone: 'closed' });
    expect(first(programsCorpus([{ ...p, status: 'open' }], []), '医療の制度').badge).toEqual({ text: '受付中', tone: 'open' });
  });

  it('制度：締切や、先に済ませる手順の期限を過ぎたら「受付中」と書かない（きょうの日付を渡したとき）', () => {
    const p = { ...programs[0]!, id: 'p1', name: '医療の制度', status: 'open' as const, deadline: '2026-12-15', cutoffs: [{ date: '2026-12-04', what: '書類の発行依頼' }] };
    const badge = (today?: string) => first(programsCorpus([p], [], today ? { today } : {}), '医療の制度').badge;
    expect(badge('2026-12-03')).toEqual({ text: '受付中', tone: 'open' });
    // 期限の日は、まだ間に合う
    expect(badge('2026-12-04')).toEqual({ text: '受付中', tone: 'open' });
    expect(badge('2026-12-05')).toEqual({ text: '依頼済みの人だけ', tone: 'closed' });
    expect(badge('2026-12-15')).toEqual({ text: '依頼済みの人だけ', tone: 'closed' });
    expect(badge('2026-12-16')).toEqual({ text: '締切を過ぎました', tone: 'closed' });
    // きょうの日付が分からないときは、データの状態のまま
    expect(badge()).toEqual({ text: '受付中', tone: 'open' });
    // 手順の期限がない制度は、締切の日まで「受付中」
    const plain = { ...p, cutoffs: undefined };
    expect(first(programsCorpus([plain], [], { today: '2026-12-15' }), '医療の制度').badge).toEqual({ text: '受付中', tone: 'open' });
    expect(first(programsCorpus([plain], [], { today: '2026-12-16' }), '医療の制度').badge).toEqual({ text: '締切を過ぎました', tone: 'closed' });
  });

  it('制度：先に済ませる手順の期限がまだなら、何がいつまでかを説明の先頭に。右の日付は締切のまま（きょうの日付を渡したとき）', () => {
    const p = { ...programs[0]!, id: 'p1', name: '医療の制度', status: 'open' as const, deadline: '2026-12-15', cutoffs: [{ date: '2026-12-04', what: '書類の発行依頼' }] };
    const hit = (today?: string) => first(programsCorpus([p], [], today ? { today } : {}), '医療の制度');
    const rest = '高校生年代までの子どもを育てている世帯';
    expect(hit('2026-12-03')).toMatchObject({ context: `書類の発行依頼は12月4日（金）まで（あと1日） ・ ${rest}`, date: '2026-12-15', dateRole: 'deadline', badge: { text: '受付中', tone: 'open' } });
    expect(hit('2026-12-04')).toMatchObject({ context: `書類の発行依頼は、きょう12月4日（金）まで ・ ${rest}`, date: '2026-12-15' });
    expectUniform(hit('2026-12-03'));
    // 期限を過ぎたら、説明には足さない（印が「依頼済みの人だけ」になる）
    expect(hit('2026-12-05')).toMatchObject({ context: rest, date: '2026-12-15', badge: { text: '依頼済みの人だけ', tone: 'closed' } });
    expect(hit('2026-12-16').context).toBe(rest);
    // きょうの日付が分からないとき、手順の期限が無いときは、説明はこれまでどおり
    expect(hit().context).toBe(rest);
    expect(first(programsCorpus([{ ...p, cutoffs: undefined }], [], { today: '2026-12-03' }), '医療の制度').context).toBe(rest);
    // Jグランツの補助金と1行にまとめた制度も同じ
    const merged = programsCorpus([p], grants, { today: '2026-12-03', grantOf: x => (x.id === 'p1' ? 'g-soon' : null) });
    expect(first(merged, '医療の制度').context).toBe(`書類の発行依頼は12月4日（金）まで（あと1日） ・ ${rest}`);
  });

  it('補助金（Jグランツ）：締切を左に、地域を説明に、上限を金額の列に（無ければ空）。行き先は「制度をさがす」のその補助金（#find/<補助金のID>）', () => {
    const hit = first(programsCorpus(programs, grants), '医療DX');
    expectUniform(hit);
    expect(hit).toMatchObject({ id: 'jgrants:g-soon', context: 'Jグランツ ・ 全国', badge: { text: '受付中', tone: 'open' }, date: '2026-12-10', dateRole: 'deadline', href: '#find/g-soon', external: false });
    expect(hit.amt).toBe('');
    expect(first(programsCorpus(programs, grants), '医療機器')).toMatchObject({ context: 'Jグランツ ・ 東京都', amt: '上限 14万円' });
  });

  it('制度・補助金：いつまで（due）は、「制度をさがす」と同じ言い方（lib/due.ts。締切の時刻、通年、受付終了、あす、ずっと先の日付も）', () => {
    const p = { ...programs[0]!, id: 'p1', name: '医療の制度', status: 'open' as const, statusText: '2026年12月15日17時まで', deadline: '2026-12-15' };
    const due = (x: Partial<(typeof programs)[number]>, today = '2026-12-05') => first(programsCorpus([{ ...p, ...x }], [], { today }), '医療の制度').due;
    expect(due({})).toMatchObject({ n: 10, date: '12月15日（火）', rest: '17時まで', soon: true });
    expect(due({}, '2026-12-14')).toMatchObject({ word: 'あした' });
    expect(due({ deadline: '2030-03-29' })).toMatchObject({ day: '2030年3月29日（金）', soon: false });
    expect(due({}, '2026-12-16')).toMatchObject({ word: '締切を過ぎました', over: true });
    expect(due({ status: 'closed' })).toMatchObject({ word: '受付終了' });
    // Jグランツの補助金と1行にまとめた制度は、制度に締切が無ければ、補助金の締切
    const merged = programsCorpus([{ ...p, deadline: undefined }], grants, { today: '2026-12-05', grantOf: () => 'g-soon' });
    expect(first(merged, '医療の制度').due).toMatchObject({ n: 5, date: '12月10日（木）' });
    const g = programsCorpus([], grants, { today: '2026-12-05' });
    expect(first(g, '医療DX').due).toMatchObject({ n: 5, soon: true });
    // 締切の無い補助金と、きょうの日付が分からないときは、持たない
    expect(first(g, '医療的ケア').due).toBeUndefined();
    expect(first(programsCorpus([p], []), '医療の制度').due).toBeUndefined();
  });

  it('補助金：受付の前のものは「受付前」（きょうの日付を渡したときだけ）', () => {
    const later = [{ ...grants[0]!, start: '2026-12-20' }];
    expect(first(programsCorpus([], later, { today: '2026-12-02' }), '医療機器').badge).toEqual({ text: '受付前', tone: 'soon' });
    expect(first(programsCorpus([], later, { today: '2026-12-25' }), '医療機器').badge).toEqual({ text: '受付中', tone: 'open' });
    expect(first(programsCorpus([], later), '医療機器').badge).toEqual({ text: '受付中', tone: 'open' });
  });

  it('補助金：締切の無いものは右に何も出さない。地域が多ければ短く書く', () => {
    const hit = first(programsCorpus([], grants), '医療的ケア');
    expectUniform(hit);
    expect(hit).toMatchObject({ href: '#find/g-none', context: 'Jグランツ ・ 大阪府、京都府、ほか1地域', amt: '上限 100万円' });
    expect(hit.date).toBeUndefined();
  });

  it('人が整えた制度と同じJグランツの補助金は1行にまとめ、制度の行を出す（Jグランツでの名前でも当たる）', () => {
    const p = { ...programs[0]!, id: 'dx', name: '医療のデジタル化の支援' };
    const c = programsCorpus([p], grants, { grantOf: x => (x.id === 'dx' ? 'g-soon' : null) });
    expect(c.docs).toHaveLength(3);
    const hit = first(c, '医療DX推進');
    expectUniform(hit);
    expect(hit).toMatchObject({ id: 'dx', title: '医療のデジタル化の支援', href: '#find/dx', date: '2026-12-10', dateRole: 'deadline' });
    expect(hit.excerpt).toBe('Jグランツでの名前：医療DX推進補助金');
    expect(searchCorpus(c, parseQuery('医療DX'), 9).hits.map(h => h.id)).toEqual(['dx']);
  });

  it('同じとされた補助金が一覧に無い（受付が終わった）ときは、制度だけを出す', () => {
    const c = programsCorpus([programs[0]!], grants, { grantOf: () => 'gone' });
    expect(c.docs).toHaveLength(4);
    expect(first(c, '児童手当').date).toBeUndefined();
  });

  it('対象の言い方は、終わりの補足（かっこ）を外して短くする', () => {
    expect(shortWho('中小企業・小規模事業者（NPO法人なども対象）')).toBe('中小企業・小規模事業者');
    expect(shortWho('子どもを育てている世帯')).toBe('子どもを育てている世帯');
    expect(shortWho('（だれでも）')).toBe('（だれでも）');
    expect(shortWho('学生（4・5年）と（専門学校）')).toBe('学生（4・5年）と');
  });

  it('予算の項目：財源・使いみち・内訳。金額は円にして右に。行き先は #flow/<ID>', () => {
    const src = first(budgetCorpus(budget), '消費税');
    expectUniform(src);
    expect(src).toMatchObject({ kind: 'budget', id: 'consumption', context: '財源（税）', yen: 26.69e12, href: '#flow/consumption' });
    const use = first(budgetCorpus(budget), '防衛');
    expect(use).toMatchObject({ id: 'defense', context: '使いみち ・ 防衛関係費', exact: true });
    const drill = first(budgetCorpus(budget), '年金');
    expect(drill).toMatchObject({ id: 's-pension', context: '社会保障の内訳', href: '#flow/s-pension' });
  });

  it('予算の項目：金額は公表の正確な金額（exact.oku）から。画面の文字はお金の流れと同じ（億円に四捨五入）、並べ方と棒の円も同じ金額', () => {
    // 雇用・労災の形：v は 0.05兆円（0.01兆円に丸めた値）、公表は 456.46721億円。v からだと 500億円になってしまう
    const exactBudget: BudgetFile = {
      ...budget,
      src: [
        { id: 'w', name: '雇用・労災', v: 0.05, desc: '', exact: { oku: 456.46721, okuPrev: 457, src: 'a', where: '' } },
        { id: 'n', name: '正確な金額のない収入', v: 0.05, desc: '' }
      ],
      use: []
    };
    const c = budgetCorpus(exactBudget);
    const hit = first(c, '雇用');
    expectUniform(hit);
    expect(hit.amount).toEqual({ num: '456', unit: '億円' });
    expect(hit.yen).toBeCloseTo(456.46721e8, 0);
    // 正確な金額が無いときは、v を兆円のまま（億円にはしない）
    expect(first(c, '正確な金額のない収入').amount).toEqual({ num: '0.05', unit: '兆円' });
    // 並べ方の金額も正確な金額（同じ点数なら、456億円は 0.05兆円 より下）
    expect(c.docs[0]!.rank).toBeLessThan(c.docs[1]!.rank);
  });

  it('予算の項目：金額のもとにした資料（https のもの）を付ける。内訳に無ければ使いみちの資料', () => {
    const withSrc: BudgetFile = {
      ...budget,
      sources: [
        { id: 'a', name: '財務省「予算の説明」', url: 'https://www.mof.go.jp/a.pdf' },
        { id: 'b', name: '古い資料', url: 'http://example.invalid/b.pdf' }
      ],
      use: budget.use.map(u =>
        u.id === 'social' && u.drill ? { ...u, src: 'a', drill: { items: u.drill.items.map(d => (d.id === 's-care' ? { ...d, src: 'b' } : d)) } } : u
      )
    };
    const c = budgetCorpus(withSrc);
    expect(first(c, '社会保障').source).toEqual({ name: '財務省「予算の説明」', url: 'https://www.mof.go.jp/a.pdf' });
    expect(first(c, '年金').source).toEqual({ name: '財務省「予算の説明」', url: 'https://www.mof.go.jp/a.pdf' });
    expect(first(c, '介護').source).toBeUndefined();
    expect(first(c, '消費税').source).toBeUndefined();
    expectUniform(first(c, '年金'));
  });

  it('予算の項目：金額が数でなければ「0円」とは出さず「金額なし」（並びは金額0として、いちばん下）', () => {
    const bad: BudgetFile = { ...budget, src: [{ id: 'x', name: '謎の収入', v: Number.NaN, desc: '' }] };
    const hit = first(budgetCorpus(bad), '謎の収入');
    expectUniform(hit);
    expect(hit.yen).toBeUndefined();
    expect(hit.amount).toBeUndefined();
    expect(hit.noYen).toBe('金額なし');
    expect(budgetCorpus(bad).docs[0]?.rank).toBe(0);
  });

  it('予算の項目：主要経費の正式な名前（cats）でも当たり、ぴったり同じなら先頭に', () => {
    const withCats: BudgetFile = {
      ...budget,
      use: budget.use.map(u =>
        u.id === 'social' && u.drill ? { ...u, drill: { items: u.drill.items.map(d => (d.id === 's-medical' ? { ...d, cats: ['医療給付費'] } : d)) } } : u
      )
    };
    const hit = first(budgetCorpus(withCats), '医療給付費');
    expect(hit).toMatchObject({ id: 's-medical', title: '医療', context: '社会保障の内訳 ・ 医療給付費', exact: true });
    expect(hit.excerpt).toBe('正式な名前・別名：医療給付費');
  });

  it('事業：府省と主要経費を説明に、当初予算を右に。行き先は #project/<ID>', () => {
    const hit = first(projectsCorpus(rsIndex), '防衛力');
    expectUniform(hit);
    expect(hit).toMatchObject({ kind: 'projects', id: '009001', context: '防衛省 ・ 防衛関係費', yen: 6e12, href: '#project/009001' });
  });

  it('事業：形のおかしい項目（ID が空）は入れない。6桁の事業IDで直接当たる', () => {
    const c = projectsCorpus(rsIndex);
    expect(c.docs).toHaveLength(4);
    expect(first(c, '002306')).toMatchObject({ title: '医療提供体制推進事業費補助金', exact: true });
  });

  it('支出先：法人番号と、シートに載った回数を説明に、支出額を右に。行き先は #payee/<法人番号>', () => {
    const hit = first(payeesCorpus(rsPayees), '全国健康保険協会');
    expectUniform(hit);
    expect(hit).toMatchObject({ kind: 'payees', id: '7010005013337', context: '法人番号 7010005013337 ・ シートに 13回', yen: 13_503_774_906_169, href: '#payee/7010005013337' });
    expect(hit.noYen).toBeUndefined();
  });

  it('国のデータ：機関と形式を説明に、更新日を右に。データセットのページを新しいタブで開く', () => {
    const hit = first(datasetsCorpus(catalog), '国債の発行額');
    expectUniform(hit);
    expect(hit).toMatchObject({ kind: 'datasets', context: '財務省 ・ CSV', date: '2026-11-01', dateRole: 'updated', href: 'https://data.e-gov.go.jp/data/dataset/ds-bond', external: true });
  });

  it('国のデータ：形式も更新日もないものは、その分を出さない。ID は URL 用にエスケープする', () => {
    const hit = first(datasetsCorpus(catalog), '財政統計');
    expectUniform(hit);
    expect(hit.context).toBe('財務省');
    expect(hit.date).toBeUndefined();
    expect(datasetUrl('ds/slash id')).toBe('https://data.e-gov.go.jp/data/dataset/ds%2Fslash%20id');
  });

  it('形式（CSV など）や機関の名前でも当たる', () => {
    expect(searchCorpus(datasetsCorpus(catalog), parseQuery('csv'), 9).total).toBe(2);
    expect(searchCorpus(datasetsCorpus(catalog), parseQuery('厚生労働省'), 9).total).toBe(2);
  });
});

describe('大きなデータは、ファイルごとに1回だけそろえる', () => {
  it('同じファイルなら同じものを返す', () => {
    expect(projectsCorpus(rsIndex)).toBe(projectsCorpus(rsIndex));
    expect(payeesCorpus(rsPayees)).toBe(payeesCorpus(rsPayees));
    expect(datasetsCorpus(catalog)).toBe(datasetsCorpus(catalog));
    expect(projectsCorpus({ ...rsIndex })).not.toBe(projectsCorpus(rsIndex));
  });
});

describe('とても長い名前・金額のないもの', () => {
  it('長い名前でも、そのまま結果に入る（切るのは画面の役目）', () => {
    const long = '令和8年度'.repeat(80) + '医療';
    const hit = first(payeesCorpus({ generatedAt: '', items: [{ id: '1', n: long, a: 0, k: 0, p: [] }] }), '医療');
    expect(hit.title).toBe(long);
    expect(hit.context).toBe('法人番号 1');
    // 支出額が0の支出先は「0円」ではなく、金額の記載なしと出す
    expect(hit.yen).toBeUndefined();
    expect(hit.noYen).toBe('金額の記載なし');
  });

  it('当初予算が0の事業も当たる。金額は「0円」ではなく「当初予算なし」（棒も出さない）', () => {
    const c = projectsCorpus({ ...rsIndex, projects: [{ id: '100000', n: '新規の医療事業', m: 'm99', c: '', b: 0, g: 0, e: 5_000_000, r: null, q: null }] });
    const hit = first(c, '医療');
    expectUniform(hit);
    expect(hit).toMatchObject({ noYen: '当初予算なし', context: '' });
    expect(hit.yen).toBeUndefined();
  });

  it('金額が数でない・負のものも「0円」とは出さない', () => {
    const c = projectsCorpus({ ...rsIndex, projects: [{ id: '100001', n: '医療X', m: 'm99', c: '', b: Number.NaN, g: 0, e: null, r: null, q: null }, { id: '100002', n: '医療Y', m: 'm99', c: '', b: -5, g: 0, e: null, r: null, q: null }] });
    for (const h of searchCorpus(c, parseQuery('医療'), 5).hits) {
      expectUniform(h);
      expect(h.yen).toBeUndefined();
      expect(h.noYen).toBe('当初予算なし');
    }
  });
});

describe('日付を数にする', () => {
  it('YYYY-MM-DD だけを読む', () => {
    expect(ymdNumber('2026-11-25')).toBe(20261125);
    expect(ymdNumber('2026-11-25T10:00:00Z')).toBe(20261125);
    expect(ymdNumber('2026-11')).toBe(0);
    expect(ymdNumber('')).toBe(0);
    expect(ymdNumber(null)).toBe(0);
  });
});

describe('大きなデータを読みはじめる前の件数（heldTiles）', () => {
  const src = (id: string, more: Partial<SourceStatus>): SourceStatus => ({ id, name: id, kind: 'file', url: 'https://example.go.jp/', checkedAt: '2026-12-02T20:33:08.090Z', ok: true, fetched: 0, added: 0, ms: 1, failures: 0, ...more }) as SourceStatus;
  const run = (sources: SourceStatus[]): RunReport => ({ sources }) as unknown as RunReport;
  const retry = (): void => undefined;

  it('収集の記録の手元の件数（held）を、事業・支出先・国のデータの目録に出す', () => {
    const t = heldTiles({ status: 'ready', value: run([src('rs', { fetched: 5826, held: { projects: 5826, payees: 19632 } }), src('catalog', { fetched: 18832, held: { datasets: 18832 } })]) });
    expect(t).toEqual({ projects: { state: 'ready', n: 5826 }, payees: { state: 'ready', n: 19632 }, datasets: { state: 'ready', n: 18832 } });
  });

  it('記録を読んでいる間は「読み込み中」', () => {
    const t = heldTiles({ status: 'loading' });
    expect([t.projects, t.payees, t.datasets].every(x => x.state === 'loading' && x.n === null)).toBe(true);
  });

  it('記録が読めないとき・その情報源や件数が記録に無いときは、件数を出さない（読めなかったとも、0件とも言わない）', () => {
    const failed = heldTiles({ status: 'error', kind: 'failed', message: '通信に失敗しました', retry });
    expect([failed.projects, failed.payees, failed.datasets].every(x => x.state === 'ready' && x.n === null)).toBe(true);
    const partial = heldTiles({ status: 'ready', value: run([src('rs', { fetched: 5826, held: { projects: 5826 } })]) });
    expect(partial).toEqual({ projects: { state: 'ready', n: 5826 }, payees: { state: 'ready', n: null }, datasets: { state: 'ready', n: null } });
  });
});

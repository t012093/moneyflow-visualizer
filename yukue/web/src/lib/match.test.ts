import { describe, expect, it } from 'vitest';
import { PREFS } from '../content.ts';
import { program, programs } from '../test/fixtures.ts';
import { confirmFor, levelText, matchProgram, matchPrograms, type Match } from './match.ts';
import { applyPreset, cleanProfile, PF0, profileSummary, toggleAim, toggleKid, type Profile } from './profile.ts';

const pf = (over: Partial<Profile>): Profile => ({ ...PF0, kids: [], aims: [], ...over });
const byId = (id: string) => {
  const p = programs.find(x => x.id === id);
  if (!p) throw new Error(id);
  return p;
};
const m = (id: string, over: Partial<Profile>): Match | null => matchProgram(byId(id), pf(over));
const levels = (profile: Profile): Record<string, string> =>
  Object.fromEntries(matchPrograms(programs, profile).map(x => [x.p.id, x.m.lv]));

describe('設定と制度の照合（制度のデータに付いている条件で決まる）', () => {
  it('立場が未設定なら、判定しない', () => {
    expect(matchProgram(byId('jidou'), PF0)).toBeNull();
    expect(matchPrograms(programs, PF0)).toEqual([]);
  });

  it('立場が合わない制度は「対象外の見込み」。理由に、対象の立場を書く', () => {
    expect(m('jidou', { kind: 'biz' })).toEqual({ lv: 'no', why: ['子育て世帯が対象'], ask: [], confirm: [], checks: [] });
    expect(m('gyomu', { kind: 'person' })?.why).toEqual(['事業者・中小企業・NPO・団体が対象']);
    expect(m('juten', { kind: 'npo' })?.lv).toBe('no');
  });

  it('個人は、個人向けと子育て世帯向けの両方が対象になりうる', () => {
    expect(m('jidou', { kind: 'person' })?.lv).toBe('maybe');
    expect(m('kunren', { kind: 'person' })?.lv).toBe('maybe');
  });

  it('選択肢の条件：どれか1つでも合えば合う。設定が空なら、その項目をたずねて「条件しだい」', () => {
    expect(m('jidou', { kind: 'person', kids: ['pre'] })).toMatchObject({ lv: 'high', why: ['高校生年代までの子どもがいる'], ask: [] });
    expect(m('jidou', { kind: 'person', kids: ['none', 'high'] })?.lv).toBe('high');
    expect(m('jidou', { kind: 'person', kids: ['none'] })).toMatchObject({ lv: 'no', why: ['高校生年代までの子どもを育てている人が対象'], ask: [] });
    expect(m('jidou', { kind: 'person', kids: [] })).toMatchObject({ lv: 'maybe', why: [], ask: ['子どもの年齢'] });
  });

  it('同じ項目に条件が2つある制度：就学支援金は「子どもがいなければ対象外」「高校生年代でなければ、これから」', () => {
    expect(m('shugaku', { kind: 'person', kids: ['high'] })).toMatchObject({ lv: 'high', why: ['高校生年代までの子どもがいる', '高校生年代の子どもがいる'] });
    expect(m('shugaku', { kind: 'person', kids: ['school'] })).toMatchObject({ lv: 'later', why: ['子どもが高校などに入るときに対象になる'] });
    // 合わない条件が2つあるときは、いちばん厳しいものと、その理由だけ
    expect(m('shugaku', { kind: 'person', kids: ['none'] })).toMatchObject({ lv: 'no', why: ['高校などに通う生徒のいる世帯が対象'] });
    // 同じことは1回だけたずねる
    expect(m('shugaku', { kind: 'person' })?.ask).toEqual(['子どもの年齢']);
  });

  it('教育訓練給付金：雇用保険「わからない」は「条件しだい」。本人がたしかめることは、データから', () => {
    const yes = m('kunren', { kind: 'person', koyo: 'yes' });
    expect(yes).toMatchObject({ lv: 'high', why: ['雇用保険に入っている（入っていた）'], ask: [] });
    expect(yes?.confirm).toEqual(byId('kunren').confirm);
    expect(yes?.checks).toEqual([{ field: 'koyo', state: 'ok', text: '雇用保険に入っている（入っていた）' }]);
    expect(m('kunren', { kind: 'person', koyo: 'no' })).toMatchObject({ lv: 'no', why: ['雇用保険に一定の期間入っていることが条件'], ask: [], confirm: [] });
    expect(m('kunren', { kind: 'person', koyo: 'unk' })).toMatchObject({ lv: 'maybe', why: ['雇用保険に入っているか（入っていたか）を確かめてください'], ask: [] });
  });

  it('必要なときに使える制度：理由は、そのときの説明', () => {
    const p = byId('kougaku');
    expect(m('kougaku', { kind: 'person' })).toMatchObject({ lv: 'when', why: [p.whenNote], ask: [] });
    // 条件がある制度は、条件に合ってはじめて「必要なときに使える」
    const sick = program({ id: 'sick', whenNote: '仕事を休んだときに使えます。', rules: [{ field: 'work', anyOf: ['emp'], yes: '勤めている', no: '勤め先の健康保険に入っている人が対象', ask: '働き方', otherwise: 'maybe' }] });
    expect(matchProgram(sick, pf({ kind: 'person', work: 'emp' }))).toMatchObject({ lv: 'when', why: ['仕事を休んだときに使えます。', '勤めている'] });
    expect(matchProgram(sick, pf({ kind: 'person', work: 'part' }))?.lv).toBe('maybe');
    expect(matchProgram(sick, pf({ kind: 'person' }))).toMatchObject({ lv: 'maybe', ask: ['働き方'] });
  });

  it('設定で見られる条件が1つも合わない「条件しだい」は、「いまの設定では、合わない見込み」と言う。いつ使うかの書かれた制度では言わない', () => {
    const rules = [
      { field: 'work' as const, anyOf: ['seek'], yes: '求職中', no: '仕事を探している人が対象', ask: '働き方', otherwise: 'maybe' as const },
      { field: 'income' as const, anyOf: ['a'], yes: '300万円未満', no: '世帯の収入が低い人が対象', ask: '世帯の年収', otherwise: 'maybe' as const }
    ];
    const p = program({ id: 'x', aud: ['person'], rules });
    const said = (over: Partial<Profile>, q = p): string => levelText(q, matchProgram(q, pf({ kind: 'person', ...over }))!);
    expect(said({ work: 'emp', income: 'b' })).toBe('いまの設定では、合わない見込み');
    expect(said({ work: 'emp' })).toBe('条件しだい');
    expect(said({ work: 'emp', income: 'a' })).toBe('条件しだい');
    expect(said({ work: 'seek', income: 'a' })).toBe('対象の可能性が高い');
    expect(said({ work: 'emp', income: 'b' }, { ...p, whenNote: '仕事を辞めたときに使えます。' })).toBe('条件しだい');
  });

  it('数の条件：上限と下限。数として読めない入力は、未入力として扱う', () => {
    expect(m('jizoku-p', { kind: 'biz', bform: 'sole', staff: '3', years: '1' })).toMatchObject({
      lv: 'high',
      why: ['小規模な事業者', '従業員が20人以下', '従業員が5人以下', '創業から1年以内'],
      ask: []
    });
    // 21人以上は対象外、6〜20人は「条件しだい」（理由は、いちばん厳しい段階のものだけ）
    expect(m('jizoku-p', { kind: 'biz', bform: 'sme', staff: '21', years: '1' })).toMatchObject({
      lv: 'no',
      why: ['常時使用する従業員が20人以下（商業・サービス業は5人以下）の事業者が対象']
    });
    expect(m('jizoku-p', { kind: 'biz', bform: 'sme', staff: '10', years: '0' })?.lv).toBe('maybe');
    expect(m('jizoku-p', { kind: 'biz', bform: 'sole', staff: '3', years: '2' })?.lv).toBe('no');
    expect(m('jizoku-p', { kind: 'biz', bform: 'large', staff: '3', years: '1' })).toMatchObject({ lv: 'no', why: ['小規模事業者が対象（大企業は対象外）'] });
    expect(m('jizoku-p', { kind: 'biz', staff: '3' })).toMatchObject({ lv: 'maybe', why: ['従業員が20人以下', '従業員が5人以下'], ask: ['事業の形', '創業からの年数'] });
    expect(m('jizoku-p', { kind: 'biz', bform: 'sole', staff: 'たくさん', years: '1' })).toMatchObject({ lv: 'maybe', ask: ['従業員の数'] });
    expect(m('jizoku-p', { kind: 'biz', bform: 'sole', staff: '-1', years: '1' })?.ask).toEqual(['従業員の数']);
    // 0 は「入力あり」
    expect(m('jizoku-p', { kind: 'biz', bform: 'sole', staff: '0', years: '0' })?.lv).toBe('high');
    // 下限：従業員が1人以上
    expect(m('career', { kind: 'biz', staff: '0', aims: ['hire'] })).toMatchObject({ lv: 'no', ask: [], confirm: [] });
    const range = program({ id: 'range', aud: ['biz'], rules: [{ field: 'staff', min: 2, max: 4, yes: '2〜4人', no: '2〜4人の事業者が対象', ask: '従業員の数' }] });
    expect(['1', '2', '4', '5'].map(staff => matchProgram(range, pf({ kind: 'biz', staff }))?.lv)).toEqual(['no', 'high', 'high', 'no']);
  });

  it('設定では分からない条件がある制度は、どの設定でも「条件しだい」まで。設定の入力はたずねない', () => {
    for (const oform of ['', 'npo', 'vol'] as const) {
      expect(m('kyumin', { kind: 'npo', oform })).toMatchObject({
        lv: 'maybe',
        why: ['公募中の助成のテーマに活動が合うかで決まります'],
        ask: [],
        confirm: ['公募中の助成のテーマに活動が合うか'],
        checks: [{ field: 'oform', state: 'cap', lv: 'maybe' }]
      });
    }
    expect(m('gyomu', { kind: 'biz', bform: 'sme', staff: '3', aims: ['wage'] })?.lv).toBe('maybe');
    expect(m('gyomu', { kind: 'biz', bform: 'sme', staff: '0', aims: ['wage'] })).toMatchObject({ lv: 'no', why: ['労働者（従業員）がいない場合は対象になりません'] });
    expect(m('gx-p', { kind: 'biz', industry: 'make', aims: ['gx'] })?.lv).toBe('maybe');
    expect(m('gx-p', { kind: 'biz', aims: ['sales'] })).toMatchObject({ lv: 'no', why: ['脱炭素電源を使う大型の設備投資が対象'] });
  });

  it('その立場の設定の画面にない項目の条件は、使わない（たずねもしない）', () => {
    const npo = m('jizoku-p', { kind: 'npo' });
    expect(npo?.lv).toBe('maybe');
    expect(npo?.ask).toEqual(['従業員の数', '団体の形']);
    expect(npo?.checks.map(c => c.field)).toEqual(['staff', 'oform', 'oform']);
    expect(m('jizoku-p', { kind: 'biz' })?.ask).toEqual(['事業の形', '従業員の数', '創業からの年数']);
    // 事業者には、団体の形の条件（一般社団・任意団体は対象外）を当てはめない
    expect(m('jizoku-p', { kind: 'npo', oform: 'assoc', staff: '4' })?.lv).toBe('no');
    expect(m('jizoku-p', { kind: 'biz', bform: 'sole', staff: '4', years: '1', oform: 'assoc' })?.lv).toBe('high');
  });

  it('合わない条件が2つ以上あるときは、いちばん厳しいもの（対象外 ＞ 条件しだい ＞ これから）', () => {
    const rule = (field: 'kids' | 'work' | 'koyo', otherwise?: 'no' | 'later' | 'maybe') => ({ field, anyOf: ['x'], yes: `${field} ok`, no: `${field} ${otherwise ?? 'no'}`, ask: field, otherwise });
    const lv = (...rules: ReturnType<typeof rule>[]) => matchProgram(program({ id: 'mix', rules }), pf({ kind: 'person', kids: ['pre'], work: 'emp', koyo: 'yes' }));
    expect(lv(rule('kids', 'later'), rule('work', 'maybe'))).toMatchObject({ lv: 'maybe', why: ['work maybe'] });
    expect(lv(rule('kids', 'maybe'), rule('work', 'later'), rule('koyo'))).toMatchObject({ lv: 'no', why: ['koyo no'] });
    expect(lv(rule('kids', 'later'))).toMatchObject({ lv: 'later', why: ['kids later'] });
  });

  it('条件が書かれていない制度は判定しない（条件しだい）。条件が空の制度は、立場だけで決まる', () => {
    expect(matchProgram(program({ id: 'new-one', aud: ['biz'] }), pf({ kind: 'biz' }))).toEqual({ lv: 'maybe', why: [], ask: [], confirm: [], checks: [] });
    expect(m('juten', { kind: 'local' })).toMatchObject({ lv: 'high', why: ['自治体が対象'], ask: [], checks: [] });
    // 見くらべるものが何もない条件は、合ったことにしない
    const odd = program({ id: 'odd', rules: [{ field: 'staff', yes: 'ok', no: '読めない条件', ask: '従業員の数' }] });
    expect(matchProgram(odd, pf({ kind: 'person' }))?.lv).toBe('high');
    expect(matchProgram({ ...odd, aud: ['biz'] }, pf({ kind: 'biz', staff: '3' }))).toMatchObject({ lv: 'no', why: ['読めない条件'] });
  });

  it('例「子育て中の会社員」：合う制度が上に、対象外が下に並ぶ', () => {
    const profile = applyPreset('person', PF0);
    expect(levels(profile)).toEqual({
      jidou: 'high',
      kunren: 'high',
      kougaku: 'when',
      shugaku: 'later',
      'jizoku-p': 'no',
      'gx-p': 'no',
      gyomu: 'no',
      career: 'no',
      kyumin: 'no',
      juten: 'no'
    });
    const order = matchPrograms(programs, profile).map(x => x.p.id);
    expect(order.slice(0, 4)).toEqual(['jidou', 'kunren', 'kougaku', 'shugaku']);
    // 同じ段階のなかでは、元の並びを保つ
    expect(order.slice(4)).toEqual(['jizoku-p', 'gx-p', 'gyomu', 'career', 'kyumin', 'juten']);
  });

  it('例「創業2年の個人事業主」：例を切り替えると、合う制度が入れ替わる', () => {
    const profile = applyPreset('biz', PF0);
    expect(levels(profile)).toEqual({
      gyomu: 'maybe',
      career: 'maybe',
      'jizoku-p': 'no',
      'gx-p': 'no',
      jidou: 'no',
      shugaku: 'no',
      kunren: 'no',
      kougaku: 'no',
      kyumin: 'no',
      juten: 'no'
    });
    expect(matchPrograms(programs, profile).filter(x => x.m.lv !== 'no').map(x => x.p.id)).toEqual(['gyomu', 'career']);
  });
});

describe('プロフィール', () => {
  it('例を当てはめても、「設定の要約をAIに送る」の設定は引き継ぐ', () => {
    expect(applyPreset('person', { ...PF0, sendToAi: false }).sendToAi).toBe(false);
    expect(applyPreset('person', { ...PF0, sendToAi: true }).sendToAi).toBe(true);
    // はじめはオフ
    expect(applyPreset('biz', PF0)).toMatchObject({ kind: 'biz', pref: '大阪府', staff: '3', years: '2', aims: ['sales', 'wage'], sendToAi: false });
  });

  it('「設定の要約をAIに送る」は、はじめはオフ。本人がオンにしたとき（true）だけオン。前の版の「useInAi」（はじめからオンだった）は読まない', () => {
    expect(PF0.sendToAi).toBe(false);
    expect(cleanProfile({ kind: 'person' }).sendToAi).toBe(false);
    expect(cleanProfile({ kind: 'person', useInAi: true }).sendToAi).toBe(false);
    expect(cleanProfile({ kind: 'person', sendToAi: 'true' }).sendToAi).toBe(false);
    expect(cleanProfile({ kind: 'person', sendToAi: 1 }).sendToAi).toBe(false);
    expect(cleanProfile({ kind: 'person', sendToAi: true }).sendToAi).toBe(true);
  });

  it('設定をひとことで（制度をさがすの帯と同じことば）。雇用保険と世帯の年収は、答えていても入れない', () => {
    expect(applyPreset('person', PF0)).toMatchObject({ koyo: 'yes', income: 'b' });
    expect(profileSummary(PF0)).toBe('');
    expect(profileSummary(applyPreset('person', PF0))).toBe('東京都 ・ 個人 ・ 子ども：小・中学生 ・ 会社員・公務員');
    expect(profileSummary(applyPreset('biz', PF0))).toBe('大阪府 ・ 個人事業主 ・ 小売・飲食 ・ 創業2年 ・ 従業員3人');
    expect(profileSummary(pf({ kind: 'npo', oform: 'npo', staff: '5' }))).toBe('NPO法人 ・ 職員5人');
    expect(profileSummary(pf({ kind: 'local', pref: '北海道' }))).toBe('北海道 ・ 自治体');
  });

  it('設定の欄が書かない値（無い都道府県、数字でない人数・年数）は、読まずに捨てる。全角の数字とけた区切りは、欄と同じにそろえる', () => {
    expect(cleanProfile({ kind: 'biz', pref: '火星', staff: 'abc', years: 'x' })).toEqual({ ...PF0, kind: 'biz' });
    for (const bad of [-5, 1.5, '-3', '1.5', '12人', '1234567', '1e3', NaN, null, {}, ['3']]) expect(cleanProfile({ kind: 'biz', staff: bad }).staff, String(bad)).toBe('');
    expect(cleanProfile({ kind: 'biz', staff: 12, years: '0' })).toMatchObject({ staff: '12', years: '0' });
    expect(cleanProfile({ kind: 'biz', staff: '１２', years: ' 1,200 ' })).toMatchObject({ staff: '12', years: '1200' });
    for (const pref of PREFS) expect(cleanProfile({ pref }).pref).toBe(pref);
  });

  it('保存されていた値は、知っているものだけを読む', () => {
    expect(cleanProfile(null)).toEqual(PF0);
    expect(cleanProfile('こわれた値')).toEqual(PF0);
    expect(cleanProfile({ kind: 'alien', kids: ['pre', 'x', 'pre'], aims: 'gx', staff: 3, sendToAi: false })).toEqual({
      ...PF0,
      kids: ['pre'],
      staff: '3',
      sendToAi: false
    });
    // 読み直した値は、既定値の配列と同じものを共有しない
    expect(cleanProfile(null).kids).not.toBe(PF0.kids);
  });

  it('子ども：「いない」と年齢は、どちらかだけ', () => {
    expect(toggleKid([], 'pre')).toEqual(['pre']);
    expect(toggleKid(['pre'], 'high')).toEqual(['pre', 'high']);
    expect(toggleKid(['pre', 'high'], 'pre')).toEqual(['high']);
    expect(toggleKid(['pre', 'high'], 'none')).toEqual(['none']);
    expect(toggleKid(['none'], 'school')).toEqual(['school']);
    expect(toggleKid(['none'], 'none')).toEqual([]);
    expect(toggleAim(['sales'], 'wage')).toEqual(['sales', 'wage']);
    expect(toggleAim(['sales', 'wage'], 'sales')).toEqual(['wage']);
  });
});

describe('自分で確かめること：この設定の人に出すものだけ（confirmFor）', () => {
  const p = program({
    id: 'x',
    aud: ['biz', 'npo'],
    confirm: [
      '常勤の従業員が1人以上いるか',
      '商業・サービス業（宿泊業・娯楽業を除く）なら、常時使用する従業員が5人以下か',
      'NPO法人なら、収益事業をしていて、認定NPO法人でないか',
      'NPO法人などの団体は、常時使用する労働者の数で中小企業にあたるか',
      'NPO法人・一般社団法人などは、主な業種の従業員の数の基準以下か',
      '雇入れから6か月を過ぎた、雇用保険に入っている従業員がいるか',
      '2026年12月25日15時までに電子申請できるか'
    ]
  });
  const all = p.confirm ?? [];

  it('設定がまだなら、すべて', () => {
    expect(confirmFor(p, PF0)).toEqual(all);
  });

  it('事業者には、団体の人に向けたもの（「NPO法人なら」「NPO法人などは」で始まる）を出さない。団体の人には出す', () => {
    const biz = confirmFor(p, pf({ kind: 'biz' }));
    expect(biz.filter(c => c.startsWith('NPO法人'))).toEqual([]);
    expect(confirmFor(p, pf({ kind: 'npo' })).filter(c => c.startsWith('NPO法人'))).toHaveLength(3);
  });

  it('従業員の数だけを聞く文は、設定の数が合っていれば出さない。合っていない・入っていないときは出す', () => {
    const three = confirmFor(p, pf({ kind: 'biz', staff: '3' }));
    expect(three).not.toContain('常勤の従業員が1人以上いるか');
    expect(three).not.toContain('商業・サービス業（宿泊業・娯楽業を除く）なら、常時使用する従業員が5人以下か');
    const eight = confirmFor(p, pf({ kind: 'biz', staff: '8' }));
    expect(eight).not.toContain('常勤の従業員が1人以上いるか');
    // 8人：商業・サービス業かどうかで決まるので、残す
    expect(eight).toContain('商業・サービス業（宿泊業・娯楽業を除く）なら、常時使用する従業員が5人以下か');
    expect(confirmFor(p, pf({ kind: 'biz', staff: '0' }))).toContain('常勤の従業員が1人以上いるか');
    expect(confirmFor(p, pf({ kind: 'biz' }))).toContain('常勤の従業員が1人以上いるか');
    // 従業員の数のほかの条件がある文は、数だけでは答えが出ないので残す
    expect(three).toContain('雇入れから6か月を過ぎた、雇用保険に入っている従業員がいるか');
    expect(three).toContain('2026年12月25日15時までに電子申請できるか');
  });

  it('「商業・サービス業（…）なら」は、業種が製造の事業者には出さない', () => {
    expect(confirmFor(p, pf({ kind: 'biz', industry: 'make', staff: '8' }))).not.toContain('商業・サービス業（宿泊業・娯楽業を除く）なら、常時使用する従業員が5人以下か');
    expect(confirmFor(p, pf({ kind: 'biz', industry: 'shop', staff: '8' }))).toContain('商業・サービス業（宿泊業・娯楽業を除く）なら、常時使用する従業員が5人以下か');
  });

  it('照合の結果（Match.confirm）も同じ', () => {
    const got = matchProgram({ ...p, rules: [] }, pf({ kind: 'biz', staff: '3' }));
    expect(got?.confirm).toEqual(confirmFor(p, pf({ kind: 'biz', staff: '3' })));
  });
});

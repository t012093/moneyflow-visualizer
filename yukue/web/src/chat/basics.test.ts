import { describe, expect, it } from 'vitest';
import { dayText, fyLabel, fyOf } from '../lib/dates.ts';
import { amountText } from '../lib/format.ts';
import { isPassedLaw } from '../lib/updates.ts';
import { changesOf } from '../state/updatesPage.ts';
import { appData, makeModel, update } from '../test/fixtures.ts';
import { addDays } from '../test/days.ts';
import { acts, ask, ctxOf, data, lastDay, model, nextBudgetLine, open, today } from '../test/realData.ts';
import type { UpdateItem } from '../types.ts';
import { basicAsk, saysNation, turnsAsk, type BasicAsk } from './basics.ts';
import { localAnswer } from './local.ts';
import { differAsk, TERMS, termAsk, termBare, termHowAsk, termSources } from './terms.ts';

/** 質問の読み方だけを確かめる日（木曜日） */
const DAY = '2026-12-17';
const read = (q: string): BasicAsk | null => basicAsk(q, DAY);
const lines = (q: string, hash?: string, on = today): string[] => ask(q, open(hash), on).text.split('\n');
const UNREAD = /^この質問には、決まった規則では答えられません。/;

/** 答えに1件ずつ並ぶ動き（「・12月15日（火） 題（制度・閣議決定）」） */
const rows = (q: string, hash?: string): string[] => lines(q, hash).filter(l => l.startsWith('・'));
const calls: UpdateItem[] = model.visibleUpdates.filter(u => u.sourceId === 'kakugi' || (u.sourceId === 'curated' && /閣議(?:決定|了解)/.test(u.title)));
const laws: UpdateItem[] = model.visibleUpdates.filter(isPassedLaw);

describe('このサイトの中心の質問を読む', () => {
  it('決まったことを聞く質問：国会か、閣議か、どちらとも言っていないか', () => {
    const SAID: Record<string, readonly string[]> = {
      diet: ['国会で何が決まった？', '国会は何を決めた？', '国会で決まったことは？', '今の国会で何が決まった？', '成立したのは？', '可決されたのは？'],
      cabinet: [
        ...['政府は何を決めた？', '政府が決めたことは？', '政府は最近何をした？', '内閣は何を決めた？', '高市首相は何をした？', '高市政権で決まったことは？', '総理大臣は何を決めたの'],
        ...['閣議で何が決まった？', '閣議決定は？', '最近の閣議決定は？', '先日の閣議で決まったことは？', '閣議決定されたことは？', '国は何を決めた？']
      ],
      all: ['何が決まった？', '最近何が決まった？', '新しく決まったことは？', '最近決まったことを教えて', '暮らしにかかわることで決まったのは？']
    };
    for (const [by, qs] of Object.entries(SAID)) for (const q of qs) expect(read(q), q).toEqual({ kind: 'decided', by, past: null, of: '' });
    // 国会の種類や回を言っていれば、それも
    for (const [q, diet] of [['臨時国会で決まったことを教えて', { of: '臨時会' }], ['特別国会で成立した法律は？', { of: '特別会' }], ['第222回国会で何が決まった？', { no: 222 }]] as const) expect(read(q), q).toEqual({ kind: 'decided', by: 'diet', past: null, of: '', diet });
  });
  it('「政策の動き」のページの節を、見出しのことばで：成立した法律・政府の案・決まっていないこと・これから決まること・法律にならなかった案・意見・予算の案', () => {
    const SAID: [BasicAsk, string[]][] = [
      [{ kind: 'decided', by: 'diet', past: null, of: '' }, ['成立した法律は？', '成立した法律は何本？', 'できた法律は？', '法律は何本できた？', '決まった法律は？']],
      [{ kind: 'drafts' }, ['政府の案は？', '政府の案には何がある？', '政府が出している案は？', '閣議で決めた案は？', '政府が考えている案は？', '政府の案の中身は？', '国の案は？']],
      [{ kind: 'undecided', ahead: false }, ['まだ決まっていないことは？', '決まっていないことは？', '国会で決まっていない案は？', 'まだ決まっていない法律は？', '結論が出ていないことは？']],
      [{ kind: 'undecided', ahead: true }, ['これから決まることは？', '次の国会で何が決まる？', '次の国会で話し合うことは？', '今後決まる予定は？', '来年の国会で何が決まる？']],
      [{ kind: 'stopped', said: '' }, ['法律にならなかった案は？', '決まらなかった法案は？', '成立しなかった案は？', '通らなかった法律は？']],
      [{ kind: 'debate', house: '' }, ['話し合い中のことは？', '審議中のものは？', '議論中の案は？']],
      [{ kind: 'comments', how: false }, ['意見を出せることは？', '意見を出せるものは？', 'いま意見を募集しているものは？', '国が意見を集めている案は？', '意見を受け付けているのは？']],
      [{ kind: 'comments', how: true }, ['国に意見を送りたい', '意見を言うには？', '意見はどこに送ればいい？', '意見はどうやって出せばいい？', '意見の送り先は？', '政府に意見を伝えたい']],
      [{ kind: 'budget', year: null }, ['予算案のポイントは？', '予算案で何が変わる？', '予算で暮らしはどう変わる？']],
      [{ kind: 'budget', year: null, from: true }, ['予算はいつから？', '新しい予算はいつ始まる？', '予算はいつから使われる？', '予算が変わるのはいつ？']],
      [{ kind: 'budget', year: null, extra: 0 }, ['補正予算で何が変わる？', '補正予算のポイントは？']],
      [{ kind: 'budget', year: null, extra: 2 }, ['第2次補正予算で何が変わる？', '二次補正予算案のポイントは？']],
      [{ kind: 'budget', year: null, extra: 1, from: true }, ['第一次補正予算はいつから？']]
    ];
    for (const [want, qs] of SAID) for (const q of qs) expect(read(q), q).toEqual(want);
    for (const q of ['来年度の予算で何が変わる？', '令和9年度予算で変わることは？']) expect(read(q), q).toMatchObject({ kind: 'budget', year: { fy: 2027 } });
    // 似たことばの、ほかの話
    const OTHER = [
      ...['保険の案は？', '政府の案内所は？', '住民の意見は？', '意見が合わない', '意見書の書き方は？', '友だちに意見を言うには？', '上司に意見を言いたい', '会議で決まらなかったことは？'],
      ...['決まっていない予定を消したい', 'まだ決まっていない進路', '予算案を作りたい', '会社の予算で何が変わる？', '家の予算で何が変わる？', '法律に詳しい人は？']
    ];
    for (const q of OTHER) expect(read(q), q).toBeNull();
  });
  it('「何が変わる？」：時期を言っているか、言わずに、これから先のことか。ほかの話題があれば、読まない', () => {
    const SAID = {
      // 過ぎたこと：時期を言っても、言わなくても
      turned: ['4月から何が変わった？', '最近始まったことは？', '何が変わった？', 'もう始まったことは？', 'もう始まった法律は？', '始まったばかりの法律は？', '変わったことを教えて', '暮らしで変わったことは？', '暮らしはどう変わった？', '法律で何が変わった？'],
      soon: ['きょうから何が変わる？', 'あしたから変わることは？', '今週から変わることは？'],
      next: ['次に始まるのは？', 'もうすぐ始まることは？', 'いちばん早く変わるのは何？'],
      span: ['4月から何が変わる？', '来年変わる法律は？', '来年、私たちの生活はどう変わる？', '2027年度から変わることは？', '来月から始まることは？'],
      ahead: ['何が変わる？', 'いつから何が変わる？', '私たちの生活はどう変わる？', '生活で何が変わる？', 'これから変わることは？', '制度の変更は？', 'くらしに関係する変更は？', 'ルールが変わるのはいつ？', '法律はいつ変わる？', '何が始まる？']
    };
    for (const [want, qs] of Object.entries(SAID)) for (const q of qs) expect(turnsAsk(q), q).toBe(want);
    for (const q of ['消費税は何が変わる？', '保育料はどう変わる？', '4月から保育料は変わる？', '引っ越しで何が変わる？', '天気はどう変わる？', '気持ちが変わる', '住所を変えるには？', '始まる補助金は？', 'これから始まる制度は？', '始まった制度は？', 'どう変わった？', '消費税は何が変わった？', '気持ちが変わった', '住所が変わった', '何が決まった？', '']) expect(turnsAsk(q), q).toBeNull();
  });
  it('言われた時期と、分野のことば', () => {
    expect(read('今週決まったことは？')).toMatchObject({ by: 'all', past: { from: '2026-12-14', to: DAY } });
    expect(read('先週の閣議決定は？')).toMatchObject({ by: 'cabinet', past: { from: '2026-12-07', to: '2026-12-13' } });
    expect(read('11月に国会で決まったことは？')).toMatchObject({ by: 'diet', past: { from: '2026-11-01', to: '2026-11-30' } });
    expect(read('きのう決まったことは？')).toMatchObject({ by: 'all', past: { from: '2026-12-16', to: '2026-12-16' } });
    for (const [q, of] of [['年金で決まったことは？', '年金'], ['子育てで何が決まった？', '子育て'], ['防衛について決まったことは？', '防衛']]) expect(read(q!), q).toMatchObject({ kind: 'decided', by: 'all', of });
  });
  it('国会のいまと会期、国のお金、補正予算・概算要求・決算', () => {
    const SAID: [BasicAsk, string[]][] = [
      [{ kind: 'debate', house: '' }, ['国会で何をしている？', '国会は何をしている？', '国会で何を話し合っている？', '国会で審議しているのは？', '国会の動きは？', '国会はどうなってる？', '国会がやっていることは？']],
      [{ kind: 'debate', house: '参議院' }, ['参議院で何をしている？', '参議院の動きは？']],
      [{ kind: 'session', next: false, of: '', year: null }, ['国会はいつまで？', '国会の会期は？', '国会の日程は？', '国会はいつ終わった？', '国会はいつ閉じましたか？']],
      [{ kind: 'session', next: false, of: '臨時会', year: null }, ['臨時国会はいつまで？', '臨時国会はいつ始まった？', '臨時国会はいつ閉会した？']],
      [{ kind: 'session', next: false, of: '常会', year: null }, ['通常国会はいつから？']],
      [{ kind: 'session', next: true, of: '', year: null }, ['次の国会はいつ？', '次の国会はいつ始まる？']],
      [{ kind: 'use', year: null }, ['国のお金は何に使われている？', '国は何にお金を使っている？', '国はお金を何に使っているの', '予算の内訳は？', '予算は何に使う？', '国の予算の使いみちは？']],
      [{ kind: 'income' }, ['国はどうやってお金を集めている？', '国のお金はどこから来るの？', '国の財源は？', '国の収入は何？']],
      [{ kind: 'short' }, ['国は赤字？', '国のお金は足りている？', '国の財政は？', '財政赤字は？']],
      [{ kind: 'extra', nth: 0, year: null, after: false }, ['補正予算は？', '補正予算はいくら？', '補正予算の中身は？']],
      [{ kind: 'extra', nth: 2, year: null, after: false }, ['第2次補正予算は？', '第二次補正予算はいくら？']],
      [{ kind: 'extra', nth: 0, year: null, after: true }, ['補正後の予算はいくら？', '補正予算を入れるといくら？', '補正も含めた予算の総額は？']],
      [{ kind: 'request', year: null }, ['概算要求は？', '概算要求はいくら？', '国の予算の概算要求の総額は？']],
      [{ kind: 'settled', year: null, tax: false }, ['決算は？', '国の決算はどうだった？']],
      [{ kind: 'settled', year: null, tax: true }, ['税収の決算は？', '決算で税収はいくらだった？']]
    ];
    for (const [want, qs] of SAID) for (const q of qs) expect(read(q), q).toEqual(want);
    for (const q of ['令和9年度の予算の内訳は？', '来年度予算の中身は？', '2027年度の予算の使いみちは？']) expect(read(q), q).toMatchObject({ kind: 'use', year: { fy: 2027 } });
    expect(read('令和9年度の概算要求は？')).toMatchObject({ kind: 'request', year: { fy: 2027 } });
    expect(read('昨年度の決算は？')).toMatchObject({ kind: 'settled', year: { fy: 2025 } });
  });
  it('言い方がちがっても、同じことを聞いている：頼み方・通った・最近の決定', () => {
    const SAID: Record<string, readonly string[]> = {
      diet: ['国会で何が決まった？わかりやすく教えて', '国会で決まったことを簡単に', '国会で最近なにが決まったか3つくらいで教えて', '国会でなんか決まった？', '国会で何があった？', '国会で何が通った？', '国会を通ったのは？', '国会を通過したのは？'],
      cabinet: ['最近の閣議決定をわかりやすく', '政府の決定は？', '内閣の決定事項', '政府は最近何を決めたかざっくり教えて'],
      all: ['最近の決定は？', '日本で最近決まったことは？', '日本で何が決まった？', '最近決まったことをひとことで']
    };
    for (const [by, qs] of Object.entries(SAID)) for (const q of qs) expect(read(q), q).toEqual({ kind: 'decided', by, past: null, of: '' });
  });
  it('一方の院で可決されたもの、否決・廃案になったもの', () => {
    for (const q of ['衆議院で何が決まった？', '衆議院で可決されたものは？', '衆議院を通過したのは？', '衆院を通ったのは？']) expect(read(q), q).toEqual({ kind: 'house', house: '衆議院' });
    expect(read('参議院で決まったことは？')).toEqual({ kind: 'house', house: '参議院' });
    // 時期を言っていれば、その間に成立した法律のこと
    expect(read('先月衆議院を通過したのは？')).toMatchObject({ kind: 'decided', by: 'diet' });
    for (const [q, said] of [['国会で否決されたのは？', '否決'], ['国会で廃案になったのは？', '廃案'], ['国会で通らなかったのは？', '']]) expect(read(q!), q).toEqual({ kind: 'stopped', said });
  });
  it('国会や政府が、その話題で決めたこと。決める所の名前は、話題にしない', () => {
    const SAID: [string, string, string][] = [
      ['国会で消費税について何が決まった？', 'diet', '消費税'],
      ['国会で年金について決まったことは？', 'diet', '年金'],
      ['政府は子育てについて何を決めた？', 'cabinet', '子育て'],
      ['国債で何が決まった？', 'all', '国債'],
      ['子どものことで何が決まった？', 'all', '子ども']
    ];
    for (const [q, by, of] of SAID) expect(read(q), q).toMatchObject({ kind: 'decided', by, of });
    for (const q of ['会議で決まったことは？', '会社で決まったことは？', '家族で決めたことは？', '話し合いで決まったことは？']) expect(read(q), q).toBeNull();
  });
  it('国会が、いま開いているか・終わったか・いつ始まるか', () => {
    for (const q of ['国会は今やってる？', '今国会開いてる？', '国会は終わった？', '国会は休み？', '国会は延長された？']) expect(read(q), q).toEqual({ kind: 'session', next: false, of: '', year: null });
    // 言われた年と、国会の種類
    for (const [q, of, year] of [['来年の国会はいつから？', '', 2027], ['2027年の通常国会はいつ？', '常会', 2027], ['令和8年の特別国会はいつ？', '特別会', 2026]]) expect(read(q as string), q as string).toEqual({ kind: 'session', next: false, of, year });
  });
  it('ほかのことを聞いている質問は、読まない', () => {
    const OTHER = [
      ...['国がやっているの？', '政府の動きは？', '国会議員は何人？', '国会って何？', '国会に行きたい', '内閣府の事業は？', '総理大臣はだれ？', '首相官邸はどこ？'],
      ...['児童手当は決まった？', '締切が決まったら教えて', '国会で決まったら教えて', '補助金が決まったのに振り込まれない', '決まった時間に飲む薬', '給料が決まらない', '政府が決めたルールを守りたくない'],
      ...['予算の使いみちを変えられる？', '補助金は何に使われる？', '予算が足りない', '補正予算が成立したら教えて', '防衛費の概算要求は？', '会社の決算はいつ？', '厚生労働省の概算要求は？', '家のお金は足りている？', ''],
      // 長い文は、読まない
      `${'国会で'.repeat(20)}何が決まった？`
    ];
    for (const q of OTHER) expect(read(q), q).toBeNull();
  });
  it('国会や政府のことだと、はっきり言っているか', () => {
    for (const q of ['国会は何を決めた？', '政府が決めたことは？', '国は何にお金を使っている？', '高市さんは何をした？', '閣議で何が決まった？', '国会はいつまで？']) expect(saysNation(q), q).toBe(true);
    for (const q of ['何が決まった？', '閣議決定は？', '成立したのは？', '予算の内訳は？', '概算要求は？']) expect(saysNation(q), q).toBe(false);
  });
});

describe('決まったことの答え', () => {
  it('国会は、成立した法律。政府は、閣議で決まったこと。どちらとも言っていなければ、両方', () => {
    const [diet, cabinet, all] = [ask('国会で何が決まった？'), ask('政府は何を決めた？'), ask('何が決まった？')];
    // 法律は、「政策の動き」のページと同じ1文から（行は、pageSays.test.ts）
    const { session } = changesOf(model, today);
    for (const a of [diet, all]) expect(a.text).toContain(session);
    expect(acts(diet).at(-1)?.run.kind).toBe('updates');
    expect(cabinet.text).toMatch(/^政府としての決定は、首相と大臣の会議（閣議）で決まります。/);
    expect(cabinet.text).toContain(`${dayText(calls.at(-1)!.date, today)}からの${calls.length}件です。`);
    for (const [i, u] of calls.slice(0, 4).entries()) expect(rows('政府は何を決めた？')[i]).toContain(u.title);
    expect(all.text.split('\n').filter(l => !l.startsWith('・')).at(-1)).toMatch(/^閣議で決まったこと/);
    for (const u of calls.slice(0, 3)) expect(all.text).toContain(u.title);
  });
  it('時期を言ったら、その時期の分だけ。記録の始まりより前からなら、そう言う', () => {
    // 人が書いた動きには、集めた日より後のものがある（「今月」は、見ている日まで）
    const month = calls.filter(u => u.date.startsWith(today.slice(0, 7)) && u.date <= today);
    expect(lines('今月の閣議決定は？')[0]).toBe(`今月（${Number(today.slice(5, 7))}月）に閣議で決まったことは、${month.length ? `${month.length}件です。` : '記録にありません。'}`);
    // 記録の始まりが今年の途中なら、そう言う（年が明けたら、今年の分に、記録の始まりは入らない）
    const since = `載せている閣議の記録は、${dayText(calls.at(-1)!.date, today)}からの分です。それより前のものは、入っていません。`;
    const year = lines('今年、政府は何を決めた？');
    if (calls.at(-1)!.date.slice(0, 4) === today.slice(0, 4)) expect(year.at(-1)).toBe(since);
    else expect(year).not.toContain(since);
    // その時期に無ければ、無いと言って、いちばん新しいもの（「きょうのまとめ」は並べない）
    expect(lines('きょう決まったことは？').slice(0, 2)).toEqual([`きょう（${dayText(today, today)}）に決まったことは、記録にありません。`, 'いちばん新しいのは、次のとおりです。']);
    // 記録の始まりより前の時期に、「いちばん新しいの」を並べない
    const before = lines(`${Number(calls.at(-1)!.date.slice(0, 4)) - 2}年に政府が決めたことは？`);
    expect(before).toHaveLength(2);
    expect(before[0]).toMatch(/に閣議で決まったことは、記録にありません。$/);
  });
  it('話題を言ったら、題か説明にそのことばがある決定だけ（発表や調査は並べない）。1件も無ければ、分野のもの', () => {
    const done = [...laws, ...calls];
    for (const [q, word, id] of [['年金で決まったことは？', '年金', 'social'], ['防衛について決まったことは？', '防衛', 'defense'], ['消費税で何が決まった？', '消費税', undefined]] as const) {
      const own = word === '防衛' ? [] : done.filter(u => `${u.title}${u.summary}`.includes(word));
      const fit = own.length ? own : done.filter(u => u.theme === id);
      if (!fit.length) continue;
      const what = own.length ? `「${word}」のことで、` : `${model.themeName(id!)}に関係することで、`;
      expect(lines(q).some(l => l.endsWith(`${what}最近決まったことです。`)), `${q} → ${lines(q)[0]}`).toBe(true);
      for (const r of rows(q)) expect(fit.some(u => r.includes(u.title)), r).toBe(true);
      // 同じものを、2度並べない
      expect(new Set(rows(q)).size, q).toBe(rows(q).length);
    }
    expect(lines('税金で何が決まった？')[0]).toBe('税のことで、最近決まったことです。');
    // 国会のことなら、法律だけ。政府のことなら、閣議で決まったことだけでも
    expect(ask('国会で消費税について何が決まった？').text).not.toContain('閣議で決まったこと');
    // 国会や政府のことだと言っていれば、記録に無いと言う。言っていなければ、ここでは答えない
    expect(ask('政府はたこ焼きについて何を決めた？').text).toBe('「たこ焼き」のことで、決まったことは、記録にありません。');
    for (const q of ['夕ごはんで決まったことは？', '会議で決まったことは？']) expect(ask(q).text, q).toMatch(UNREAD);
  });
  it('時期を言ったら、法律は成立した日で（公布の知らせの日ではなく）。その日の記録が無ければ、無いと言う', () => {
    const passed = data.matters.items.flatMap(m => (m.id.startsWith('gian:') ? m.events.filter(e => /成立/.test(e.text)).map(e => ({ m, date: e.date })) : []));
    const at = passed.map(x => x.date).sort().at(0)!;
    const said = `${Number(at.slice(0, 4))}年${Number(at.slice(5, 7))}月${Number(at.slice(8))}日`;
    const got = lines(`${said}に決まったことは？`);
    expect(got[0]).toMatch(/に決まったことです。$/);
    expect(got[1]).toMatch(/^成立した法律/);
    expect(rows(`${said}に決まったことは？`).length).toBeGreaterThan(0);
  });
  it('集めてから日がたったら、いつまでの記録かを先に', () => {
    const later = addDays(lastDay, 8);
    for (const q of ['何が決まった？', '政府は何を決めた？', '補正予算は？']) expect(lines(q, undefined, later)[0], q).toMatch(/まで(?:のもの|の記録)です/);
    for (const q of ['何が決まった？', '国会で何が決まった？']) expect(ask(q, open(), later).text, q).toContain(changesOf(model, later).session);
  });
  it('閣議の記録も、成立した法律も無ければ、作った答えを出さない', () => {
    const none = makeModel(appData({ updates: { generatedAt: `${DAY}T04:30:00+09:00`, items: [update({ id: 'mhlw:1', title: '調査の結果', type: 'news', date: DAY })] } }));
    const at = (q: string) => localAnswer(q, { ...ctxOf(open(), DAY), model: none }).text;
    for (const q of ['何が決まった？', '政府は何を決めた？', '年金で決まったことは？', '補正予算は？', '概算要求は？', '決算は？']) expect(at(q), q).not.toMatch(/決まったことです|からの0件|記録にある補正予算は、次/);
  });
});

describe('国会と、国のお金の答え', () => {
  it('国会で話し合っていることは、審議中の法案', () => {
    expect(ask('国会で何をしている？').text).toBe(ask('審議中の法案は？').text);
    expect(ask('参議院の動きは？').text).toBe(ask('参議院で審議中の法案は？').text);
  });
  it('国会の会期は、記録にある国会の日付。次の国会のことは、載せていないことと、衆議院の一覧', () => {
    const sessions = [{ no: 222, kind: '臨時会' as const, from: '2026-10-05', to: '2026-12-23' }, { no: 221, kind: '特別会' as const, from: '2026-02-18', to: '2026-07-25' }];
    const say = (q: string, day: string, own: typeof sessions | undefined = sessions) => {
      const m = makeModel(appData({ matters: { generatedAt: `${day}T04:30:00+09:00`, ...(own?.length ? { sessions: own } : {}), items: [] } }));
      return localAnswer(q, { ...ctxOf(open(), day), model: m });
    };
    const first = (q: string, day: string, own?: typeof sessions): string => say(q, day, own).text.split('\n')[0]!;
    const [late, mid] = ['2026-12-31', '2026-11-20'];
    // 開いているあいだと、閉じたあと。閉じたあとは、次の国会がもう始まったかは分からないので、「記録にある」と言う
    expect(first('国会はいつまで？', mid)).toBe('いまの国会は、臨時国会（第222回）です。10月5日（月）に始まりました。会期は、12月23日（水）までです（延長されることがあります）。');
    for (const q of ['国会はいつまで？', '国会は今やってる？', '国会はいつ終わった？']) expect(first(q, late), q).toBe('記録にある、いちばん新しい国会は、臨時国会（第222回）です。10月5日（月）に始まり、12月23日（水）に閉じました。');
    expect(say('国会はいつまで？', late).text).toContain('\n次の国会の日程は、載せていません。衆議院の「国会会期一覧」で確かめてください。');
    expect(say('国会はいつまで？', mid).text).not.toContain('載せていません');
    // 種類や年を言っていれば、その国会。記録に無ければ、載せていないこと
    expect(first('臨時国会はいつ終わった？', late)).toBe('臨時国会（第222回）は、10月5日（月）に始まり、12月23日（水）に閉じました。');
    expect(first('2026年の特別国会はいつ？', late)).toBe('特別国会（第221回）は、2月18日（水）に始まり、7月25日（土）に閉じました。');
    expect(first('次の国会はいつ？', late)).toBe('次の国会の会期や日程は、このサイトには載せていません。衆議院の「国会会期一覧」で確かめてください。');
    expect(first('通常国会はいつから？', late)).toBe('通常国会の会期や日程は、このサイトには載せていません。衆議院の「国会会期一覧」で確かめてください。');
    expect(first('来年の国会はいつから？', late)).toBe('2027年の国会の会期や日程は、このサイトには載せていません。衆議院の「国会会期一覧」で確かめてください。');
    // 会期の記録が無いとき（まだ届いていないときも）
    expect(say('国会はいつまで？', late, []).text).toMatch(/^国会の会期や日程は、このサイトには載せていません。/);
    expect(say('国会はいつまで？', late).sources).toEqual([{ name: '衆議院「国会会期一覧」', url: expect.stringMatching(/^https:\/\/www\.shugiin\.go\.jp\//) }]);
  });
  it('使いみち・入り口・足りているかは、お金の流れの額で', () => {
    const total = ask('国の予算はいくら？').text;
    for (const q of ['国のお金は何に使われている？', '予算の内訳は？', '国は何にお金を使っている？']) expect(ask(q).text, q).toBe(total);
    // 前の年度の内訳も、10年分の額から
    const past = model.fy.years.at(-4)!;
    const top = model.budget.use.map(u => ({ name: u.name, v: u.trend!.at(-4)! })).sort((a, b) => b.v - a.v);
    for (const q of [`${fyLabel(past)}の予算の内訳は？`, `${fyLabel(past)}の国の予算は何に使われた？`, '3年前の予算の使いみちは？']) {
      expect(lines(q).slice(0, 2), q).toEqual([
        `${fyLabel(past)}の当初予算では、国の予算（一般会計）は${amountText({ v: model.fy.trend.at(-4)! })}です。使いみちで大きいのは、${top
          .slice(0, 3)
          .map(u => `${u.name}（${amountText(u)}）`)
          .join('、')}です。`,
        `下の額は、${model.fy.label}の当初予算です。`
      ]);
    }
    expect(lines(`${fyLabel(past)}の予算はいくら？`)[0]).not.toContain('使いみち');
    expect(ask('国はどうやってお金を集めている？').text).toBe(ask('国の財源は？').text);
    const bond = model.budget.src.find(s => s.id === 'bond')!;
    expect(lines('国は赤字？')).toEqual([expect.stringContaining('足りない分を国債（借金）でまかなっています。'), expect.stringContaining(`${bond.name}は${amountText(bond)}`)]);
  });
  const extras = data.matters.items.filter(m => m.type === 'budget' && /補正予算/.test(m.title) && m.summary);
  const year = fyOf(today)! + 1;
  const next = data.matters.items.find(m => m.title.normalize('NFKC') === `${fyLabel(year)}予算`)!;
  const amount = /概算要求の額（(.+?)）/.exec(next.events.map(e => e.text).join('\n'))![1]!;
  it('補正予算は、記録にあるものの説明。無い回や年度は、無いと言う', () => {
    for (const m of extras) expect(ask('補正予算は？').text).toContain(`・${m.title}：${m.summary}`);
    const second = extras.find(m => /第2次/.test(m.title))!;
    expect(ask('第2次補正予算は？').text).toBe(`${second.title}：${second.summary}`);
    expect(lines('第9次補正予算は？')[0]).toBe('第9次補正予算は、記録にありません。記録にある補正予算は、次のとおりです。');
    expect(lines('令和2年度の補正予算は？')[0]).toBe('令和2年度の補正予算は、記録にありません。記録にある補正予算は、次のとおりです。');
    expect(ask('補正予算は？').sources?.length).toBeGreaterThan(0);
  });
  it('概算要求は、次の年度の予算の額と日付。「来年度の予算はいくら？」には、案の額か、まだ入っていないこと（案が決まるまでは、概算要求の額も：draftBudget.test.ts）', () => {
    expect(lines('概算要求はいくら？')[0]).toBe(`${next.title}の概算要求は、${amount}です。`);
    expect(lines('令和2年度の概算要求は？').slice(0, 2)).toEqual(['令和2年度の概算要求は、記録にありません。', `${next.title}の概算要求は、${amount}です。`]);
    for (const q of ['来年度の予算はいくら？', `${fyLabel(year)}の予算は？`, `${fyLabel(year)}予算案はいくら？`, `${fyLabel(year)}の政府予算案の中身は？`, '来年度予算の内訳は？', '予算案の中身は？']) {
      expect(lines(q)[0], q).toMatch(nextBudgetLine(`(?:来年度（)?${fyLabel(year)}）?`, year));
    }
    // 今年度・分野の額・もっと先の年度・始まった年度には、付けない
    for (const q of ['国の予算はいくら？', `${model.fy.label}予算案の内訳は？`, '来年度の防衛費は？', `${fyLabel(year + 1)}の予算は？`]) expect(ask(q).text, q).not.toContain('概算要求');
    expect(ask(`${fyLabel(year)}の予算は？`, open(), `${year}-04-10`).text).not.toContain('概算要求');
  });
  it('決算は、国会に出した決算の動き。記録に無い年度は、無いと言う', () => {
    const settled = data.updates.items.find(u => u.id === 'curated:kessan')!;
    expect(ask('決算は？').text).toContain(settled.summary);
    expect(lines('令和2年度の決算は？')[0]).toMatch(/^令和2年度の決算は、記録にありません。記録にある決算は、令和\d+年度のものです。$/);
    // 税収を聞かれたら、題にある額を先に
    const got = /税収は([\d.]+兆円)/.exec(settled.title)![1]!;
    for (const q of ['税収の決算は？', '決算で税収はいくらだった？']) expect(lines(q)[0], q).toMatch(new RegExp(`^令和\\d+年度の決算では、税収は${got.replace('.', '\\.')}です。$`));
    // 使いみちや税ごとの決算の額は、無いと言う。同じことを、2度言わない
    for (const [q, name] of [['年金の決算はどうだった', '年金は'], ['消費税の決算は？', '消費税は'], ['防衛費の決算額は？', '防衛関係費は']]) {
      expect(lines(q!)[0], q).toBe(`下の額は、${model.fy.label}の当初予算です。決算の額ではありません。使いみちや税ごとの決算の額は、載せていません。`);
      expect(lines(q!)[1], q).toMatch(new RegExp(`^${name}`));
    }
  });
  it('補正後の総額は、その額を書いた補正予算の説明', () => {
    const with2 = extras.find(m => /補正後/.test(m.summary!))!;
    for (const q of ['補正後の予算はいくら？', '補正予算を入れるといくら？']) expect(ask(q).text, q).toBe(`${with2.title}：${with2.summary}`);
  });
  it('可決・否決・廃案は、国会の議案の記録から', () => {
    // 一方の院だけで可決された法案があれば、それを。無ければ、できた法律と、無いこと
    expect(ask('衆議院で可決された法案は？').text).toMatch(/(?:の記録で、衆議院で可決され、成立していない法案は\d+件です。|\n衆議院だけで可決された法案は、記録にありません。)/);
    for (const q of ['衆議院で何が決まった？', '衆議院を通過したのは？']) expect(ask(q).text, q).toBe(ask('衆議院で可決された法案は？').text);
    expect(ask('国会で否決されたのは？').text).toBe(ask('否決された法案は？').text);
    expect(lines('国会で通らなかったのは？')[0]).toMatch(/法律にならなかった(?:案は、|法案は)(?:\d+件です|ありません)。$/);
  });
});

describe('何かを開いているとき', () => {
  const PLACES = ['watch/gian:san-222-11', 'updates/curated:vat', 'find/jidou', 'flow/defense', 'project/000001'];
  it('国会や政府のことだと言っていれば、国全体のこと', () => {
    for (const hash of PLACES)
      for (const q of ['国会は何を決めた？', '政府は何を決めた？', '国会は何をしている？', '国は何にお金を使っている？', '国会はいつまで？', '政令って何？', '国の財源は？']) expect(ask(q, open(hash)).text, `${hash}：${q}`).toBe(ask(q).text);
  });
  it('言っていなければ、開いている法案・事業のことで通じる', () => {
    expect(ask('閣議決定は？', open('updates/curated:vat')).text).toContain(model.upById.get('curated:vat')!.stage!.label);
    expect(ask('概算要求は？', open('project/000001')).text).toMatch(/の予算と、使ったお金は、次のとおりです。/);
  });
});

describe('ことばの意味', () => {
  const READ: Record<string, string> = {
    予算って何: '国家予算',
    '国の予算とは？': '国家予算',
    '補正予算って何？': '補正予算',
    'そもそも一般会計って何ですか': '一般会計',
    '特別会計とは': '特別会計',
    '概算要求ってどういう意味？': '概算要求',
    '政令って何？': '政令',
    '公布の意味は？': '公布',
    '施行とはどういうことですか': '施行',
    '閣議決定ってなに': '閣議',
    '成立って何？': '可決',
    '廃案とは？': '継続審',
    '未了とは？': '継続審',
    '継続審議って何？': '継続審',
    'パブコメって何': '意見募集',
    '臨時国会って何？': '通常国会',
    '交付決定とは？': '交付決定',
    '採択って何？': '採択',
    'jグランツって何？': 'Jグランツ',
    'GビズIDって何ですか？': 'Gビズ',
    '法人番号とは？': '法人番号',
    '行政事業レビューって何？': '行政事業レビュー',
    '法律って何？': '法律',
    '法案とは？': '法(?:律)?案',
    '議員立法って何？': '議員立法'
  };
  it('質問の全体が、ことばの意味を聞く形のときだけ読む', () => {
    for (const [q, word] of Object.entries(READ)) expect(termAsk(q)?.word.startsWith(word) || termAsk(q)?.word.includes(word), q).toBe(true);
    const OTHER = ['予算はいくら？', '概算要求は？', '公布されたのはいつ？', '政令で決まったことは？', '国会って何をするところ？', '児童手当って何？', '予算編成って何？', 'この予算は何のため？', '交付決定はいつ来る？', '施行日は？', '法人番号を教えて', '予算案の意味ある？'];
    for (const q of OTHER) expect(termAsk(q), q).toBeNull();
  });
  it('説明のあとに、もとの法律か公式のページ。記録がつづくことばは、説明のあとに記録', () => {
    for (const [q] of Object.entries(READ)) {
      const t = termAsk(q)!;
      const a = ask(q);
      expect(a.text.startsWith(t.say), q).toBe(true);
      expect(a.sources?.slice(0, termSources(t).length), q).toEqual(termSources(t));
      // 説明は、1度だけ
      expect(a.text.split(t.say), q).toHaveLength(2);
    }
    expect(lines('予算って何').slice(1)).toEqual(lines('国の予算はいくら？'));
    expect(ask('補正予算って何？').text).toContain(ask('補正予算は？').text);
  });
  it('2つのことばの違いを聞かれたら、どちらの意味も。知らないことばがあれば、読まない', () => {
    for (const [q, a, b] of [['法律と政令の違いは？', '法律とは？', '政令とは？'], ['閣議決定と法律って何が違うんですか', '閣議決定とは？', '法律とは？'], ['法律と法案の違いは？', '法律とは？', '法案とは？']] as const)
      expect(lines(q).slice(0, 2), q).toEqual([lines(a)[0], lines(b)[0]]);
    for (const q of ['法律と道徳の違いは？', '児童手当と児童扶養手当の違いは？', '法律と法律の違いは？', '政令の違いは？']) expect(differAsk(q), q).toBeNull();
    // 「この法律」は、開いているもののこと
    for (const q of ['この法律って何？', 'その法案とは？']) expect(termAsk(q), q).toBeNull();
  });
  it('手に入れ方・調べ方・かかる日数：意味のあとに、そのことを。そのことばだけを言っても同じ', () => {
    const HOW: Record<string, string> = {
      'GビズIDはどうやって取る？': 'Gビズ',
      'gBizIDって取るのに何日くらいかかります?': 'Gビズ',
      'GビズIDの作り方を教えて': 'Gビズ',
      'GビズIDの登録は？': 'Gビズ',
      '法人番号の調べ方は？': '法人番号',
      '法人番号はどこで調べる？': '法人番号',
      '国会の議事録はどこで読める？': '議事録',
      '会議録の探し方は？': '会議録'
    };
    for (const [q, word] of Object.entries(HOW)) {
      const t = termHowAsk(q)!;
      expect(t?.word, q).toContain(word);
      expect(lines(q).slice(0, 2), q).toEqual([t.say, t.how]);
      expect(ask(q).sources, q).toEqual([...termSources(t), ...(t.howPages ?? [])]);
    }
    for (const q of ['GビズIDは？', '国会の議事録は？', '法人番号について教えて']) expect(ask(q).text, q).toBe(`${termBare(q)!.say}\n${termBare(q)!.how}`);
    // 意味だけを聞かれたら、意味だけ。手に入れ方の説明が無いことば・ほかのことは、読まない
    expect(lines('GビズIDって何？')).toHaveLength(1);
    for (const q of ['GビズIDの利用者数は？', '法人番号が分からない会社は？', '会議録を作る仕事は？', '国会の議事録の予算は？', '政令の調べ方は？', '予算の決め方は？', 'GビズIDが必要な補助金は？']) expect([termHowAsk(q), termBare(q)], q).toEqual([null, null]);
  });
  it('手に入れ方の説明を、開いている制度がしていれば、その文も添える', () => {
    const a = ask('gBizIDって取るのに何日くらいかかります?', open('find/it-dx'));
    expect(a.text).toContain('\nいま開いている「デジタル化・AI導入補助金2026（通常枠）」の説明には、次のように書かれています。\n・GビズIDプライム');
    expect(ask('法人番号の調べ方は？', open('find/jidou')).text).toBe(ask('法人番号の調べ方は？').text);
  });
  it('どのことばにも、確かめられる出どころがある', () => {
    for (const t of TERMS) {
      const links = [...termSources(t), ...(t.howPages ?? [])];
      expect(links.length, t.word).toBeGreaterThan(0);
      for (const l of links) expect(l.url, t.word).toMatch(/^https:\/\/(?:laws\.e-gov\.go\.jp\/law\/[0-9A-Z]+|(?:[a-z0-9-]+\.)+go\.jp(?:\/.*)?)$/);
      expect(t.say, t.word).toMatch(/。$/);
    }
  });
});

describe('ひらがなだけで打った質問', () => {
  it('漢字で打ったときと同じ答え', () => {
    for (const [kana, kanji] of [
      ['じどうてあてはいくら', '児童手当はいくら'],
      ['よさんはいくら', '予算はいくら'],
      ['しょうひぜいはさがりますか', '消費税は下がりますか'],
      ['せいかつほごのしんせいはどこ', '生活保護の申請はどこ'],
      ['やちんがはらえない', '家賃が払えない'],
      ['しごとをやめたらもらえるおかね', '仕事をやめたらもらえるお金'],
      ['こっかいでなにがきまった', '国会で何が決まった'],
      ['せいふはなにをきめたの', '政府は何を決めたの'],
      ['くにのおかねはなににつかわれているの', '国のお金は何に使われているの'],
      ['らいねんのよさんはいつきまる', '来年の予算はいつ決まる'],
      ['ひとりおやのてあて', 'ひとり親の手当'],
      ['しめきりがちかいほじょきん', '締切が近い補助金'],
      ['よさんてなに', '予算って何']
    ] as const)
      expect(ask(kana).text, kana).toBe(ask(kanji).text);
  });
  it('制度を開いていれば、その制度のこと', () => {
    const at = open('find/jidou');
    for (const [kana, kanji] of [['ひつようなしょるいは', '必要な書類は'], ['しんせいはどこ', '申請はどこ'], ['しめきりはいつ', '締切はいつ']] as const) {
      expect(ask(kana, at).text, kana).toBe(ask(kanji, at).text);
      expect(ask(kana, at).text, kana).toContain('児童手当');
    }
  });
  it('ほかのことばの一部は、読みかえない', () => {
    for (const q of ['もりこんでほしい', 'みよさんはげんき？', 'しんせいかつをはじめる', 'かいごうのじかん', 'かいしゃくがちがう', 'せいふくをかいたい', 'いりょうひんがほしい', 'おみせてください', 'おやこうこうしたい', 'とくにのうぎょうをしりたい', 'せいどうのおきもの', 'てあてをしてもらった'])
      expect(ask(q).text, q).toMatch(UNREAD);
  });
});

describe('補正予算の、額のほかのこと', () => {
  it('国債・歳出総額・出典を聞かれても、補正予算の記録で答える（当初予算の額では答えない）', () => {
    const base = ask('補正予算は？').text;
    for (const q of ['補正予算の国債の追加発行はいくら？', '令和8年度補正予算の歳出総額と、国債の追加発行額の出典を教えてください', '補正予算の財源は？', '令和8年度の補正予算の額と財源は？']) expect(ask(q).text, q).toBe(base);
    expect(base).toContain('特例公債');
    expect(ask('第2次補正予算の国債は？').text).toBe(ask('第2次補正予算は？').text);
    // 補正予算のことを言わない国債の額は、いつもの答え
    expect(ask('国債の発行額は？').text).not.toBe(base);
  });
});

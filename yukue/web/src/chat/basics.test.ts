import { describe, expect, it } from 'vitest';
import { dayText, fyLabel, fyOf } from '../lib/dates.ts';
import { amountText } from '../lib/format.ts';
import { isPassedLaw } from '../lib/updates.ts';
import { appData, makeModel, update } from '../test/fixtures.ts';
import { acts, ask, ctxOf, data, model, open, today } from '../test/realData.ts';
import type { UpdateItem } from '../types.ts';
import { basicAsk, saysNation, type BasicAsk } from './basics.ts';
import { localAnswer } from './local.ts';
import { TERMS, termAsk, termSources } from './terms.ts';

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
      diet: ['国会で何が決まった？', '国会は何を決めた？', '国会で決まったことは？', '今の国会で何が決まった？', '臨時国会で決まったことを教えて', '成立したのは？', '可決されたのは？'],
      cabinet: [
        ...['政府は何を決めた？', '政府が決めたことは？', '政府は最近何をした？', '内閣は何を決めた？', '高市首相は何をした？', '高市政権で決まったことは？', '総理大臣は何を決めたの'],
        ...['閣議で何が決まった？', '閣議決定は？', '最近の閣議決定は？', '先日の閣議で決まったことは？', '閣議決定されたことは？', '国は何を決めた？']
      ],
      all: ['何が決まった？', '最近何が決まった？', '新しく決まったことは？', '最近決まったことを教えて', '暮らしにかかわることで決まったのは？']
    };
    for (const [by, qs] of Object.entries(SAID)) for (const q of qs) expect(read(q), q).toEqual({ kind: 'decided', by, past: null, of: '' });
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
      [{ kind: 'session' }, ['国会はいつまで？', '国会の会期は？', '臨時国会はいつまで？', '次の国会はいつ？', '通常国会はいつから？', '国会の日程は？']],
      [{ kind: 'use', year: null }, ['国のお金は何に使われている？', '国は何にお金を使っている？', '国はお金を何に使っているの', '予算の内訳は？', '予算は何に使う？', '国の予算の使いみちは？']],
      [{ kind: 'income' }, ['国はどうやってお金を集めている？', '国のお金はどこから来るの？', '国の財源は？', '国の収入は何？']],
      [{ kind: 'short' }, ['国は赤字？', '国のお金は足りている？', '国の財政は？', '財政赤字は？']],
      [{ kind: 'extra', nth: 0, year: null }, ['補正予算は？', '補正予算はいくら？', '補正予算の中身は？']],
      [{ kind: 'extra', nth: 2, year: null }, ['第2次補正予算は？', '第二次補正予算はいくら？']],
      [{ kind: 'request', year: null }, ['概算要求は？', '概算要求はいくら？', '国の予算の概算要求の総額は？']],
      [{ kind: 'settled', year: null }, ['決算は？', '国の決算はどうだった？']]
    ];
    for (const [want, qs] of SAID) for (const q of qs) expect(read(q), q).toEqual(want);
    for (const q of ['令和9年度の予算の内訳は？', '来年度予算の中身は？', '2027年度の予算の使いみちは？']) expect(read(q), q).toMatchObject({ kind: 'use', year: { fy: 2027 } });
    expect(read('令和9年度の概算要求は？')).toMatchObject({ kind: 'request', year: { fy: 2027 } });
    expect(read('昨年度の決算は？')).toMatchObject({ kind: 'settled', year: { fy: 2025 } });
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
    expect(diet.text).toContain('成立した法律は');
    expect(acts(diet)[0]?.run.kind).toBe('updates');
    expect(cabinet.text).toMatch(/^政府としての決定は、首相と大臣の会議（閣議）で決まります。/);
    expect(cabinet.text).toContain(`${dayText(calls.at(-1)!.date, today)}からの${calls.length}件です。`);
    for (const [i, u] of calls.slice(0, 4).entries()) expect(rows('政府は何を決めた？')[i]).toContain(u.title);
    expect(all.text.split('\n').filter(l => !l.startsWith('・'))).toEqual(['最近決まったことです。', expect.stringMatching(/^成立・公布された法律/), expect.stringMatching(/^閣議で決まったこと/)]);
    for (const u of [...laws.slice(0, 3), ...calls.slice(0, 3)]) expect(all.text).toContain(u.title);
  });
  it('時期を言ったら、その時期の分だけ。記録の始まりより前からなら、そう言う', () => {
    const month = calls.filter(u => u.date.startsWith(today.slice(0, 7)));
    expect(lines('今月の閣議決定は？')[0]).toBe(`今月（${Number(today.slice(5, 7))}月）に閣議で決まったことは、${month.length}件です。`);
    expect(lines('今年、政府は何を決めた？').at(-1)).toBe(`載せている閣議の記録は、${dayText(calls.at(-1)!.date, today)}からの分です。それより前のものは、入っていません。`);
    // その時期に無ければ、無いと言って、いちばん新しいもの（「きょうのまとめ」は並べない）
    expect(lines('きょう決まったことは？').slice(0, 2)).toEqual([`きょう（${dayText(today, today)}）に決まったことは、記録にありません。`, 'いちばん新しいのは、次のとおりです。']);
    // 記録の始まりより前の時期に、「いちばん新しいの」を並べない
    const before = lines(`${Number(calls.at(-1)!.date.slice(0, 4)) - 2}年に政府が決めたことは？`);
    expect(before).toHaveLength(2);
    expect(before[0]).toMatch(/に閣議で決まったことは、記録にありません。$/);
  });
  it('分野を言ったら、その分野の、決まったことだけ（発表や調査は並べない）', () => {
    for (const [q, id] of [['年金で決まったことは？', 'social'], ['防衛について決まったことは？', 'defense']] as const) {
      const done = new Set([...laws, ...calls].filter(u => u.theme === id).map(u => u.title));
      expect(lines(q)[0], q).toBe(`${model.themeName(id)}に関係することで、最近決まったことです。`);
      for (const r of rows(q)) expect([...done].some(t => r.includes(t)), r).toBe(true);
      // 同じものを、2度並べない
      expect(new Set(rows(q)).size, q).toBe(rows(q).length);
    }
    expect(lines('税金で何が決まった？')[0]).toBe('税のことで、最近決まったことです。');
    // 分野のことばでなければ、ここでは答えない
    expect(ask('夕ごはんで決まったことは？').text).toMatch(UNREAD);
  });
  it('集めてから日がたったら、いつまでの記録かを先に', () => {
    const later = new Date(Date.parse(`${today}T00:00:00Z`) + 13 * 86_400_000).toISOString().slice(0, 10);
    for (const q of ['何が決まった？', '政府は何を決めた？', '補正予算は？']) expect(lines(q, undefined, later)[0], q).toMatch(/まで(?:のもの|の記録)です/);
    expect(ask('何が決まった？', open(), later).text).toContain('その時点で新しく決まったことです。');
  });
  it('閣議の記録も、成立した法律も無ければ、作った答えを出さない', () => {
    const none = makeModel(appData({ updates: { generatedAt: `${DAY}T04:30:00+09:00`, items: [update({ id: 'mhlw:1', title: '調査の結果', type: 'news', date: DAY })] } }));
    const at = (q: string) => localAnswer(q, { ...ctxOf(open(), DAY), model: none }).text;
    for (const q of ['何が決まった？', '政府は何を決めた？', '年金で決まったことは？', '補正予算は？', '概算要求は？', '決算は？']) expect(at(q), q).not.toMatch(/決まったことです|からの0件|記録にある補正予算は、次/);
  });
});

describe('国会と、国のお金の答え', () => {
  it('国会で話し合っていることは、審議中の法案。会期は、載せていないことと、衆議院の一覧', () => {
    expect(ask('国会で何をしている？').text).toBe(ask('審議中の法案は？').text);
    expect(ask('参議院の動きは？').text).toBe(ask('参議院で審議中の法案は？').text);
    const when = ask('国会はいつまで？');
    expect(when.text).toContain('国会の会期や日程は、このサイトには載せていません。');
    expect(when.sources).toEqual([{ name: '衆議院「国会会期一覧」', url: expect.stringMatching(/^https:\/\/www\.shugiin\.go\.jp\//) }]);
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
  const next = data.matters.items.find(m => m.type === 'budget' && /^概算要求/.test(m.amount ?? ''))!;
  const amount = next.amount!.replace(/^概算要求\s*/, '');
  it('補正予算は、記録にあるものの説明。無い回や年度は、無いと言う', () => {
    for (const m of extras) expect(ask('補正予算は？').text).toContain(`・${m.title}：${m.summary}`);
    const second = extras.find(m => /第2次/.test(m.title))!;
    expect(ask('第2次補正予算は？').text).toBe(`${second.title}：${second.summary}`);
    expect(lines('第9次補正予算は？')[0]).toBe('第9次補正予算は、記録にありません。記録にある補正予算は、次のとおりです。');
    expect(lines('令和2年度の補正予算は？')[0]).toBe('令和2年度の補正予算は、記録にありません。記録にある補正予算は、次のとおりです。');
    expect(ask('補正予算は？').sources?.length).toBeGreaterThan(0);
  });
  it('概算要求は、次の年度の予算の額と日付。「来年度の予算はいくら？」にも、その額を添える', () => {
    expect(lines('概算要求はいくら？')[0]).toBe(`${next.title}の概算要求は、${amount}です。`);
    expect(lines('令和2年度の概算要求は？').slice(0, 2)).toEqual(['令和2年度の概算要求は、記録にありません。', `${next.title}の概算要求は、${amount}です。`]);
    const said = `${next.title}の概算要求（各府省の見積もり）は、${amount}です。`;
    const year = fyOf(today)! + 1;
    for (const q of ['来年度の予算はいくら？', `${fyLabel(year)}の予算は？`, `${fyLabel(year)}予算案はいくら？`, `${fyLabel(year)}の政府予算案の中身は？`, '来年度予算の内訳は？', '予算案の中身は？']) {
      expect(lines(q)[0], q).toMatch(/の予算は、まだこのサイトに入っていません。下の額は、令和\d+年度の当初予算です。$/);
      expect(lines(q).at(-1), q).toBe(said);
    }
    // 今年度・分野の額・もっと先の年度・始まった年度には、付けない
    for (const q of ['国の予算はいくら？', `${model.fy.label}予算案の内訳は？`, '来年度の防衛費は？', `${fyLabel(year + 1)}の予算は？`]) expect(ask(q).text, q).not.toContain('概算要求');
    expect(ask(`${fyLabel(year)}の予算は？`, open(), `${year}-04-10`).text).not.toContain('概算要求');
  });
  it('決算は、国会に出した決算の動き。記録に無い年度は、無いと言う', () => {
    const settled = data.updates.items.find(u => u.id === 'curated:kessan')!;
    expect(ask('決算は？').text).toContain(settled.summary);
    expect(lines('令和2年度の決算は？')[0]).toMatch(/^令和2年度の決算は、記録にありません。記録にある決算は、令和\d+年度のものです。$/);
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
    '廃案とは？': '継続審議',
    'パブコメって何': '意見募集',
    '臨時国会って何？': '通常国会',
    '交付決定とは？': '交付決定',
    '採択って何？': '採択',
    'jグランツって何？': 'Jグランツ',
    'GビズIDって何ですか？': 'Gビズ',
    '法人番号とは？': '法人番号',
    '行政事業レビューって何？': '行政事業レビュー'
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
  it('どのことばにも、確かめられる出どころがある', () => {
    for (const t of TERMS) {
      const links = termSources(t);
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

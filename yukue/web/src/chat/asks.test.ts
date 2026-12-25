import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import files from '../data/files.json';
import { cleanJGrants, cleanMatters, cleanPrograms, cleanUpdates, isBudget, type AppData } from '../data/load.ts';
import { buildModel } from '../data/model.ts';
import { isOver, programsFor, statusWord } from '../lib/find.ts';
import { modelCorpora } from '../lib/search/corpora.ts';
import { anyMatch, parseQuery } from '../lib/search/engine.ts';
import { AppStore, type Env } from '../state/store.ts';
import { doItForMeAsk, notifyAsk, saysThing, sentAsk, thingToBuy, townIn, watchHelpAsk } from './asks.ts';
import { ansSelf, localAnswer, nounWords } from './local.ts';
import { screenLabel } from './screen.ts';
import type { ChatReply, ReplyAction } from './types.ts';

/** 聞き方の見分け（chat/asks.ts）と、その答え。答えは実際のデータ（yukue/data）で確かめ、件数・額・題はデータから読む */
const read = (p: string): unknown => JSON.parse(readFileSync(fileURLToPath(new URL(`../../../data/${p}`, import.meta.url)), 'utf8'));
const budget = read(files.budget);
if (!isBudget(budget)) throw new Error('予算のファイルが読めません');
const data: AppData = {
  budget,
  updates: cleanUpdates(read(files.updates)) ?? { generatedAt: '', items: [] },
  programs: cleanPrograms(read(files.programs)) ?? [],
  briefing: null,
  calendar: [],
  jgrants: cleanJGrants(read(files.jgrants)) ?? { generatedAt: '', items: [] },
  run: null,
  matters: cleanMatters(read(files.matters)) ?? { generatedAt: '', items: [] },
  missing: [],
  waiting: []
};
const model = buildModel(data);
const now = new Date(Date.parse(data.updates.generatedAt) + 60 * 1000);
const today = new Date(now.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const envAt = (hash: string): Env => ({ readHash: () => hash, writeHash: () => undefined, isOverlay: () => false, now: () => now });
/** hash の画面を開いた所。preset は、マイページの設定の例 */
const open = (hash = 'home', preset?: 'person' | 'biz'): AppStore => {
  const store = new AppStore(model, envAt(hash));
  if (preset) {
    store.usePreset(preset);
    if (hash.startsWith('find/')) store.showProgram(hash.slice(5));
  }
  return store;
};
const ask = (q: string, store = open()): ChatReply => localAnswer(q, { model, state: store.getState(), screen: screenLabel(model, store.getState()), today });
const prog = (id: string) => model.programs.find(p => p.id === id)!;
const acts = (a: ChatReply): ReplyAction[] => [...(a.action ? [a.action] : []), ...(a.actions ?? [])];
const UNKNOWN = 'この質問には、決まった規則では答えられません。';

describe('まとめ：「今日」だけ、または動きのことばといっしょのときだけ', () => {
  it('まとめを答える', () => {
    for (const q of ['今日の動きは？', '今日のニュースを教えて', '今日のまとめ', 'まとめを見せて', 'きょう決まったことは？', '今日何があった？', '今日は？', 'けさの発表は？', '今週の政策のまとめは？', '今日の政治ニュース']) expect(ask(q).text, q).toMatch(/発表された動きのうち/);
  });
  it('天気・株価などは、答えられないと言い、何なら答えられるかを言う。空のさがし先へのボタンは出さない', () => {
    for (const q of ['今日の天気は？', '今日は何の日？', '今日の運勢', '今日もありがとう', '今日ひま']) {
      const a = ask(q);
      expect(a.text.startsWith(UNKNOWN), `${q}：${a.text}`).toBe(true);
      expect(a.text, q).not.toContain('今日');
      expect(a.action, q).toBeUndefined();
    }
  });
  it('分野といっしょなら、その分野の動き・額', () => {
    expect(ask('今日の防衛の動きは？').text).toMatch(/^防衛に関係する動き/);
    expect(ask('防衛費についてまとめて').text).toMatch(/^防衛関係費は/);
    expect(ask('予算のまとめ').text).toMatch(/^国の予算（/);
  });
});

describe('打ったことばの行き先・ウォッチの使い方・知らせ', () => {
  const SENT = ['入力したことはどこかに送られる？', '個人情報はどうなる？', '打ったことばは誰かに見られる？', 'ここに書いたことは保存される？', '質問の内容は外に出る？', 'この会話って誰かに見られてる？', '履歴は残る？'];
  it('見分け', () => {
    for (const q of SENT) expect(sentAsk(q), q).toBe(true);
    for (const q of ['個人情報保護法の改正は？', '個人情報保護委員会の動きは？', '質問主意書はどこに送られる？', '質問は国会でどうなった？', '入れた情報は何に使われるの？', '設定はどこに保存される？', 'マイナンバーの情報は守られる？', '私が書いた申請書は保存される？']) expect(sentAsk(q), q).toBe(false);
    for (const q of ['ウォッチって何？', 'ウォッチってどう使うの？', 'ウォッチの使い方は？', 'どうやってウォッチするの？', 'ウォッチリストの使い方']) expect(watchHelpAsk(q), q).toBe(true);
    for (const q of ['ウォッチは何件？', 'ウォッチの一覧を見せて', 'ウォッチを開いて', 'ウォッチして', '児童手当をウォッチして', 'ウォッチしているものは？']) expect(watchHelpAsk(q), q).toBe(false);
    for (const q of ['メールで通知して', 'メールで知らせてくれる？', 'お知らせは来る？', '通知は来ますか？', 'LINEで通知できる？', 'プッシュ通知はある？', '締切が近づいたら通知してくれる？', '締切をメールで教えて']) expect(notifyAsk(q), q).toBe(true);
    for (const q of ['オンラインで申請できる補助金は？', '厚生労働省の通知は？', '通知カードは使える？', 'メールで申請できる？', '省エネの補助金が出たらメールで教えて', '今日のお知らせは？']) expect(notifyAsk(q), q).toBe(false);
  });
  it('この端末の中で答える作りでは、どこにも送らないと言う。AIのサーバーにつなぐ作りでは、送り先を言う。消し方と「設定とプライバシー」へのボタン', () => {
    for (const q of SENT) {
      const off = ansSelf(q, null)!;
      expect(off.text, q).toContain('打ったことばも、マイページの設定も、どこにも送りません。');
      const on = ansSelf(q, 'https://example.com')!;
      expect(on.text, q).not.toContain('どこにも送りません');
      expect(on.text, q).toContain('AIの会社（Anthropic）');
      for (const a of [off, on]) {
        expect(a.text, q).toContain('「すべて消す」');
        expect(a.action, q).toBeUndefined();
        expect(a.actions?.[0], q).toEqual({ label: '設定とプライバシーを開く', run: { kind: 'view', view: 'about', arg: 'about-privacy' } });
      }
    }
  });
  it('ウォッチと知らせ：メールやアプリの知らせはないと言い、「ウォッチを開く」。待ち受けをメールで頼まれたら、足して、そのことも言う', () => {
    for (const q of ['ウォッチって何？', 'メールで通知して', 'お知らせは来る？']) {
      const a = ask(q);
      expect(a.text, q).toContain('メールやアプリへのお知らせはありません。');
      expect(a.text, q).toContain('「ウォッチする」');
      expect(acts(a), q).toEqual([{ label: 'ウォッチを開く', run: { kind: 'watch' } }]);
    }
    expect(ask('お知らせは来る？').text.startsWith('メールやアプリへのお知らせはありません。')).toBe(true);
    const add = ask('省エネの補助金が出たらメールで教えて');
    expect(add.text).toMatch(/^待ち受けに足しました/);
    expect(add.text).toContain('メールやアプリへのお知らせはありません。');
  });
  it('さがすボタンのことばは名前だけ（語の途中で切らない・質問の文を出さない）', () => {
    for (const [q, w] of [['入力したことを直したい', ''], ['何がいる？', ''], ['きのう決まったことは？', ''], ['何が必要？', ''], ['レジを買いたい', 'レジ'], ['出生率が下がったのは？', '出生率'], ['ふるさと納税は？', 'ふるさと納税'], ['働き方改革とは？', '働き方改革']] as const) expect(nounWords(q), q).toBe(w);
  });
});

describe('ふだんの呼び名の制度', () => {
  it('どの制度の、どの呼び名でも、その制度。呼び名は1つの制度だけのもの', () => {
    const seen = new Map<string, string>();
    for (const p of model.programs)
      for (const w of p.aka ?? []) {
        expect(seen.has(w), w).toBe(false);
        seen.set(w, p.id);
        const a = ask(`${w}は？`);
        expect(a.text.startsWith(`「${w}」にあたる国の制度は、${p.name}です。`), `${w}：${a.text}`).toBe(true);
        expect(a.action?.run, w).toEqual({ kind: 'program', id: p.id });
      }
    for (const [w, id] of [['子ども手当', 'jidou'], ['失業保険', 'kihon'], ['高校無償化', 'shugaku']] as const) expect(seen.get(w), w).toBe(id);
  });
  it('書き方のゆれ（子供・こども・手当て）と、字の間の「の」があっても、同じ呼び名', () => {
    for (const [said, id] of [
      ['子供手当', 'jidou'],
      ['こどもの手当', 'jidou'],
      ['子ども手当て', 'jidou'],
      ['高校の無償化', 'shugaku'],
      ['高校の授業料の無償化', 'shugaku'],
      ['大学の無償化', 'koutou-shugaku'],
      ['it導入補助金', 'it-dx']
    ] as const)
      for (const q of [`${said}は？`, `国の${said}はいくら？`]) {
        expect(ask(q).text, q).toMatch(new RegExp(`^「${said}」にあたる国の制度は、${prog(id).name.replace(/[（）]/g, '.')}です。`));
        expect(ask(q).action?.run, q).toEqual({ kind: 'program', id });
      }
    // 年のついた名前も
    expect(ask('IT導入補助金2025の締切は？').action?.run).toEqual({ kind: 'program', id: 'it-dx' });
  });
  it('名前の変わった制度・まちがえやすい制度は、その名前で聞かれたときに、名前のことも言う', () => {
    expect(ask('IT導入補助金は？').text).toContain(prog('it-dx').nameNote!);
    for (const q of ['ものづくり補助金は？', '新事業進出補助金の締切は？', '中小企業新事業進出補助金は？', 'もの補助はまだ間に合う？']) {
      expect(ask(q).text.startsWith(`載せているのは、名前の似た、${prog('shinmono').name}です。${prog('shinmono').nameNote!}\n`), `${q}：${ask(q).text}`).toBe(true);
    }
    // 「…とも呼ばれます」の1文は、はじめの文と同じことなので言わない。ほかの名前で聞かれたときも
    for (const q of ['失業保険は？', '高校無償化は？', 'デジタル化補助金の締切は？']) expect(ask(q).text, q).not.toMatch(/とも呼ばれ|呼ばれることが|別の補助金/);
  });
  it('ウォッチでも、さがすでも、ふだんの呼び名でその制度', () => {
    expect(ask('子ども手当をウォッチして').text).toContain(`「${prog('jidou').name}」`);
    const corpus = modelCorpora(model, today).programs;
    for (const [w, id] of [['失業保険', 'kihon'], ['高校無償化', 'shugaku']] as const) {
      expect(prog(id).aka, w).toContain(w);
      expect(anyMatch(corpus!, parseQuery(w)), w).toBe(true);
    }
  });
  it('市区町村の名前があれば、独自の手当は載せていないと先に言う', () => {
    expect(ask('横浜市の子どもの手当は？').text).toMatch(/^横浜市が独自に行う手当は、このサイトには載せていません。国の制度の児童手当は、次のとおりです。\n/);
    expect(ask('うちの市の子どもの手当は？').text).toMatch(/^市区町村が独自に行う手当は/);
    expect(ask('横浜市の失業保険は？').text).toMatch(/^「失業保険」にあたる国の制度は/);
    expect(townIn('世田谷区の子ども手当はいくら？')).toBe('世田谷区');
    expect(townIn('子ども手当はいくら？')).toBe('');
  });
  it('お金の使い方・動きを聞いているときは、どの制度のことかを言って、その名前でさがすボタン（画面は動かさない）。長い語の一部のときは、制度の答えにしない', () => {
    for (const [q, id, w] of [['子ども手当の予算は？', 'jidou', '児童手当'], ['国の子ども手当の法案は？', 'jidou', '児童手当'], ['失業保険にいくら使っている？', 'kihon', '雇用保険の基本手当']] as const) {
      const a = ask(q);
      expect(a.text, q).toMatch(/^「[^」]+」にあたる国の制度は、.+です。制度の予算や動きは、決まった規則では答えられません。/);
      expect(a.action, q).toBeUndefined();
      expect(acts(a).map(x => x.run), q).toEqual([{ kind: 'search', query: w }, { kind: 'program', id }]);
    }
    expect(ask('失業保険料はいくら？').text).not.toContain('にあたる国の制度は');
    // 「の」のある言い方は、分野の言い方でもあるので、予算を聞いていれば、予算の内訳
    expect(ask('子どもの手当にいくら使ってる？').action?.run).toMatchObject({ kind: 'flow', id: 's-child' });
  });
  it('書類を聞いていれば、そろえるもの（制度の名前で聞いても）', () => {
    for (const q of ['子ども手当に必要な書類は？', '児童手当の書類は？']) {
      expect(ask(q).text, q).toContain('そろえるものは次のとおりです。');
      expect(ask(q).action?.run, q).toEqual({ kind: 'apply', id: 'jidou' });
    }
  });
});

describe('制度を開いているとき', () => {
  it('だれが使えるか：その制度の対象と条件。設定があって自分のことを聞いていれば、照合の段階も', () => {
    for (const q of ['だれが使える？', '誰が対象？', 'うちは使える？', '対象になる？', 'NPOでも使える？', '私は使えますか？']) {
      const a = ask(q, open('find/it-dx'));
      expect(a.text.startsWith(prog('it-dx').name), `${q}：${a.text}`).toBe(true);
      for (const c of prog('it-dx').criteria ?? []) expect(a.text, q).toContain(`・${c}`);
    }
    expect(ask('うちは対象になる？', open('find/it-dx', 'biz')).text).toMatch(/\nいまの設定（.+）とくらべると、「.+」です.*判定は目安です。\n/);
    expect(ask('だれが使える？', open('find/it-dx', 'biz')).text).not.toContain('判定は目安です');
  });
  it('何がいるか：そろえるもの。開いていなければ、制度を決めて答えない', () => {
    for (const q of ['何を準備すればいい？', '何がいる？', '何が必要？', 'どんな書類がいる？', '申請には何が必要ですか']) {
      expect(ask(q, open('find/it-dx')).action?.run, q).toEqual({ kind: 'apply', id: 'it-dx' });
      expect(ask(q).action?.run.kind, q).not.toBe('apply');
    }
  });
  it('申請の準備を開いていても、ほかの制度の名前を言えば、その制度', () => {
    const store = open('apply/jidou');
    expect(ask('申請に必要な書類は？', store).text).toContain(prog('jidou').name);
    expect(ask(`${prog('it-dx').name}の申請に必要な書類は？`, store).text.startsWith(prog('it-dx').name)).toBe(true);
  });
});

describe('買いたいもの', () => {
  it('見分け：ものの名前だけ。住まい・長い語の一部は入れない', () => {
    for (const [q, w] of [['レジを買いたい。補助金はある？', 'レジ'], ['うちの店でパソコンを買い替えたい 補助金', 'パソコン'], ['エアコンの補助金', 'エアコン'], ['車の補助金は？', '車'], ['家を買いたい。補助金はある？', ''], ['設備投資の補助金は？', ''], ['機械学習の補助金は？', ''], ['電気自動車の補助金は？', ''], ['レジを買いたい', '']] as const) expect(thingToBuy(q), q).toBe(w);
  });
  it('長い語の一部は数えない。かっこの中の文は、その文だけ', () => {
    expect(saysThing('クレジットカードの利用', 'レジ')).toBeNull();
    expect(saysThing('買いたいものがソフトか（レジやパソコンは入っていません。機器は別の枠です）', 'レジ')).toBe('レジやパソコンは入っていません。機器は別の枠です。');
  });
  it('制度の説明にあれば、その文を先に。なければ、無いと言う。どちらも、いま受付中の制度と締切', () => {
    const reg = ask('レジを買いたい。補助金はある？');
    expect(reg.text).toMatch(/^事業者・中小企業が対象の制度で、説明に「レジ」のことが書かれているのは/);
    expect(reg.text).toContain('レジやパソコンなどの機器は、この通常枠の対象の費用に入っていません。');
    const none = ask('看板を作りたい。看板の補助金はありますか');
    expect(none.text).toMatch(/^事業者・中小企業が対象の制度のうち、対象や条件の説明に「看板」と書かれたものはありません。/);
    for (const a of [reg, none]) {
      for (const p of programsFor(model.programs, 'biz', today).filter(p => statusWord(p, today) === '受付中' && !isOver(p, today))) expect(a.text).toContain(`・${p.name}：受付中`);
      expect(a.action).toBeUndefined();
    }
  });
  it('事業で使うと決まっていないものは、事業者の一覧で答えない', () => {
    expect(ask('教科書を買う補助は？').text).not.toContain('事業者');
  });
});

describe('税・国債の使いみち', () => {
  it('消費税：法律で決まっていること、分けられないこと、額の順。「使いみちを見る」', () => {
    const rule = budget.src.find(s => s.id === 'consumption')!.rule!;
    for (const q of ['消費税って何に使われてるの？', '消費税の使いみちは？', '消費税の使い道', '消費税はどこに行くの？']) {
      const a = ask(q);
      expect(a.text.split('\n')[0], q).toBe(`消費税の${rule.text}`);
      expect(a.text.split('\n')[1], q).toBe('消費税のうち、いくらがどの使いみちに回ったかは、このサイトのデータでは分けられません。');
      expect(a.text.split('\n')[2], q).toMatch(/^消費税は.+円で、国の予算（.+）の財源の/);
      expect(a.action, q).toEqual({ label: '使いみちを見る', run: { kind: 'view', view: 'flow' } });
      expect(a.sources?.[0]?.url, q).toBe(budget.sources?.find(s => s.id === rule.src)?.url);
    }
    expect(ask('消費税は？').text).toContain(rule.text);
  });
  it('法律の決まりがデータにない財源・財源の名前にない税・税金の全体', () => {
    for (const [q, n] of [['所得税は何に使われる？', '所得税'], ['国債の使い道は？', '国債']] as const) expect(ask(q).text.startsWith(`${n}がどの使いみちに回ったかは、このサイトのデータでは分けられません。税金や国債などのお金は、合わせて国の予算の使いみちにあてられます。`), q).toBe(true);
    for (const t of ['たばこ税', '復興特別所得税']) expect(ask(`${t}は何に使われる？`).text, t).toBe(`「${t}」がどの使いみちに回ったかは、このサイトのデータでは分けられません。`);
    expect(ask('税金は何に使われてる？').text).toMatch(/^税金や国債などのお金は、合わせて国の予算の使いみちにあてられます。\n国の予算（/);
    expect(ask('国債費は何に使われる？').text).toMatch(/^国債費は/);
  });
});

describe('申請を代わりにすること・一覧の残り', () => {
  it('このサイトは申請を送らないと言う。ほかの人が申請できるかは、別の質問', () => {
    for (const q of ['申請を代わりにしてくれる？', '申請代行は？', '申請書を出してくれる？', '代わりに申請してくれる？']) expect(ask(q).text.startsWith('このサイトから申請を送ることはしません。'), q).toBe(true);
    for (const q of ['親が代わりに申請できる？', '補助金の代理申請は？', '代行業者への支払いは対象？', '国が手続きを簡単にしてくれる制度は？', '申請を代わりにやってくれる会社に払うお金は対象？']) expect(doItForMeAsk(q), q).toBe(false);
    expect(ask('児童手当の申請を代わりにやって').actions).toEqual([{ label: '児童手当の申請の準備を開く', run: { kind: 'apply', id: 'jidou' } }]);
  });
  it('5件より多い一覧は、残りの件数と、すべてを開くボタン', () => {
    for (const [q, store] of [['子育て世帯が使える制度は？', open()], ['私に合う制度は？', open('home', 'person')]] as const) {
      const a = ask(q, store);
      const n = Number(/制度は(\d+)件です/.exec(a.text)![1]);
      const shown = a.text.match(/^・/gm)!.length;
      expect(n, q).toBeGreaterThan(shown);
      expect(a.text, q).toContain(`\nほかに${n - shown}件あります。`);
      expect(a.action?.label, q).toMatch(/制度をすべて見る$/);
    }
  });
});

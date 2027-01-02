import { describe, expect, it } from 'vitest';
import { rowKey } from '../lib/changes.ts';
import { fyLabel, fyOf, jstDayOf } from '../lib/dates.ts';
import { isOver, programsFor, statusWord } from '../lib/find.ts';
import { filterJGrants, nearArea } from '../lib/jgrants.ts';
import { modelCorpora } from '../lib/search/corpora.ts';
import { anyMatch, parseQuery } from '../lib/search/engine.ts';
import { acts, ask, data, lastDay, model, nextBudgetLine, open, prog, today } from '../test/realData.ts';
import { worked } from '../test/worked.ts';
import { aboutMe, bareThing, cityIn, coverAsk, dataAsk, doItForMeAsk, firmKindAsk, foreignersIn, fundsAsk, grantRuleAsk, handoutAsk, howAsk, localMoney, needAsk, notifyAsk, otherAidAsk, othersAsk, ownCase, ownDataAsk, ownWish, paperAsk, resultAsk, saysThing, sentAsk, sourceAsk, stateAsk, thingIn, thingToBuy, townIn, wasteAsk, watchHelpAsk, whoAsk, yearDigits } from './asks.ts';
import { isBudgetTotal } from './changeSaid.ts';
import { prefShort } from './grants.ts';
import { ansSelf, nounWords } from './local.ts';
import { BRIEF_QUESTION } from './screen.ts';
import { NEEDS } from './needs.ts';
import { withoutLead } from './only.ts';

// 聞き方の見分け（chat/asks.ts）と、その答え。答えは実際のデータ（yukue/data）で確かめ、件数・額・題はデータから読む
const UNKNOWN = 'この質問には、決まった規則では答えられません。';

describe('まとめ：「今日」だけ、または動きのことばといっしょのときだけ', () => {
  it('まとめを答える', () => {
    for (const q of ['今日の動きは？', '今日のニュースを教えて', '今日のまとめ', 'まとめを見せて', '今日何があった？', '今日は？', 'けさの発表は？', '今週の政策のまとめは？', '今日の政治ニュース']) expect(ask(q).text, q).toMatch(/発表された動きのうち/);
  });
  it('「最近の大きな動きをまとめて教えて」：動きを集めた日より後に、人が書いた大きな動き（法律・予算など）があれば、そのいちばん大事なものから答える', () => {
    const from = jstDayOf(data.updates.generatedAt)!;
    const big = model.visibleUpdates.filter(u => u.sourceId === 'curated' && !u.deadline && u.importance >= 60 && u.date > from && u.date <= lastDay);
    const a = ask(BRIEF_QUESTION, open(), lastDay);
    const rows = a.text.split('\n').filter(l => l.startsWith('・'));
    expect(rows.length).toBeGreaterThan(0);
    if (!big.length) return;
    expect(rows).toHaveLength(Math.min(5, big.length));
    const top = Math.max(...big.map(u => u.importance));
    for (const u of big.filter(u => u.importance === top)) expect(a.text).toContain(u.title);
    expect(a.sources).toHaveLength(Math.min(4, rows.length));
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
  it('質問の切り出し・よそで調べたことは、打ったことの行き先を聞いているのではない', () => {
    for (const q of ['質問があります。児童手当はどこに申請する？', '質問が2つあります。児童手当はいつもらえる？', 'ネットで検索したら、給付金がもらえると書いてあった。どこに送ればいい？', '相談したけど、だれにも見てもらえない']) {
      expect(sentAsk(q), q).toBe(false);
      expect(ask(q).text, q).not.toContain('どこにも送りません');
    }
    for (const q of ['入力したことはどこかに送られる？', '質問の内容は保存される？', 'ここに書いたことは誰かに見られる？', 'ここで検索したことは残る？']) expect(sentAsk(q), q).toBe(true);
    for (const q of ['ここで聞いたことは、会社の人に知られる？', 'やりとりは、私のパソコンに残りますか？', '入力した内容は、ほかの人から見えますか？', '質問したら誰かに見られますか？', '入力したら、どこに送られる？', '質問は、ほかの人に見られる？']) expect(sentAsk(q), q).toBe(true);
    // 漏れたことの相談・窓口での話・書いた申請書の出し先は、このサイトに打ったことではない
    for (const q of ['個人情報を盗むことはどうなった？', '個人情報を漏らした会社は罰金を払う？', '個人情報が漏れて困っています。どこに相談すればいい？', '市の窓口に相談したのに、どこにもお金がないと言われた', '相談したいけどどこに行けばいい？', '質問をしたいのですが、どこに電話すればいい？', '書いたものはどこに出せばいい？', '相談したけど、児童手当はどこに出すの？']) expect(sentAsk(q), q).toBe(false);
  });

  const SENT = ['登録した内容って誰かに見られたりする?', '入力したことはどこかに送られる？', '個人情報はどうなる？', '打ったことばは誰かに見られる？', 'ここに書いたことは保存される？', '質問の内容は外に出る？', 'この会話って誰かに見られてる？', '履歴は残る？'];
  it('見分け', () => {
    for (const q of SENT) expect(sentAsk(q), q).toBe(true);
    for (const q of ['個人情報保護法の改正は？', '個人情報保護委員会の動きは？', '質問主意書はどこに送られる？', '質問は国会でどうなった？', '入れた情報は何に使われるの？', '設定はどこに保存される？', 'マイナンバーの情報は守られる？', '私が書いた申請書は保存される？']) expect(sentAsk(q), q).toBe(false);
    for (const q of ['ウォッチって何？', 'ウォッチってどう使うの？', 'ウォッチの使い方は？', 'どうやってウォッチするの？', 'ウォッチリストの使い方']) expect(watchHelpAsk(q), q).toBe(true);
    for (const q of ['ウォッチは何件？', 'ウォッチの一覧を見せて', 'ウォッチを開いて', 'ウォッチして', '児童手当をウォッチして', 'ウォッチしているものは？']) expect(watchHelpAsk(q), q).toBe(false);
    for (const q of ['メールで通知して', 'メールで知らせてくれる？', 'お知らせは来る？', '通知は来ますか？', 'LINEで通知できる？', 'プッシュ通知はある？', '締切が近づいたら通知してくれる？', '締切をメールで教えて', '気になる法律ができたらメールで知らせてもらえますか', '新しい補助金が出たらLINEで教えてほしい', '法案が成立したらスマホに通知できますか', '補助金が出たらメールで教えて', '補助金の締切を通知して', '法律が変わったら通知して']) expect(notifyAsk(q), q).toBe(true);
    for (const q of ['オンラインで申請できる補助金は？', '厚生労働省の通知は？', '通知カードは使える？', 'メールで申請できる？', '省エネの補助金が出たらメールで教えて', '今日のお知らせは？', '補助金の通知は？', '法律の通知は？', '新しい法律を教えて', '気になる法律は？', '法律ができたら何が変わる？']) expect(notifyAsk(q), q).toBe(false);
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
    for (const [q, w] of [['何がいる？', ''], ['きのう決まったことは？', ''], ['何が必要？', ''], ['レジを買いたい', 'レジ'], ['出生率が下がったのは？', '出生率'], ['ふるさと納税は？', 'ふるさと納税'], ['働き方改革とは？', '働き方改革'], ['個人情報の扱いは変わる？', '個人情報'], ['カードローンの扱いは？', 'カードローン'], ['鳥インフルエンザの決まりは変わる？', '鳥インフルエンザ'], ['自転車のルールは？', '自転車'], ['自転車のルールは厳しくなった？', '自転車']] as const) expect(nounWords(q), q).toBe(w);
  });
  it('どこから集めた情報か・それで全部かを聞かれたら、そのことを答える。「補助金は全部でいくつ？」は、数のこと', () => {
    for (const q of ['情報源は？', 'どこから情報を集めているの？', 'この情報はどこから？', 'データの出典は？']) {
      expect(sourceAsk(q), q).toBe(true);
      expect(ask(q).text, q).toBe('集めている情報源、集めた日時、答えの作り方は、「このサイトについて」に書いています。');
    }
    for (const q of ['法律は全部載っている？', '載っていない法律はある？', 'データは全部入ってる？']) {
      expect(coverAsk(q), q).toBe(true);
      const a = ask(q);
      expect(a.text.split('\n')[0], q).toBe('全部ではありません。');
      // いつからの法律が入っているか・制度は何件かを、いまのデータから
      expect(a.text, q).toMatch(/・法律：(?:\d{4}年)?\d{1,2}月\d{1,2}日（.）に始まった国会から、あとにできたものです。/);
      expect(a.text, q).toContain(`・制度：中身を確かめた${data.programs.length}件です。`);
      expect((a.actions ?? []).map(x => x.run), q).toEqual([{ kind: 'view', view: 'about' }]);
    }
    for (const q of ['補助金は全部でいくつ？', '国の予算は全部でいくら？', '電源の情報は？', '水源の動きは？', '最新の情報は？', '更新はいつ？']) expect([sourceAsk(q), coverAsk(q)], q).toEqual([false, false]);
    for (const q of ['情報源は？', '法律は全部載っている？']) expect(dataAsk(q), q).toBeNull();
  });
  it('手続きのしかたは載せていないものの、変わることの記録があれば、それも（「パスポートの申請は？」）。額を聞かれたら、変わることだけ', () => {
    const u = data.updates.items.find(x => x.id === 'curated:ryoken');
    if (!u?.changes) return;
    for (const q of ['パスポートの申請は？', 'パスポートの申請はどこでする？']) {
      const a = ask(q);
      expect(a.text.split('\n')[0], q).toBe('申請や手続きのしかたは、載せていません。公式ページで確かめてください。');
      expect(a.text, q).toContain(u.changes[0]!.name);
      expect(a.sources ?? [], q).not.toEqual([]);
    }
    expect(ask('パスポートの手数料は？').text).not.toContain('申請や手続きのしかたは、載せていません。');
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

describe('市区町村の名前と、自分の希望の見分け', () => {
  it('市区町村の名前：都道府県を前に付けて言っても、その市の名前。「うちの市」「この町」は、市区町村', () => {
    const SAID = { '堺市の補助金は？': '堺市', '大阪府堺市の補助金は？': '堺市', '札幌市で子育て支援は？': '札幌市', '東京都世田谷区の手当は？': '世田谷区', '東京都の補助金は？': '東京都', 'うちの市の補助金は？': '市区町村', 'この町の助成は？': '市区町村', '自治体の補助金は？': '', '市町村の補助金は？': '市区町村' };
    for (const [q, w] of Object.entries(SAID)) expect(townIn(q), q).toBe(w);
  });
  it('「道」「市」「区」「町」「村」で終わるだけのことばは、市区町村ではない', () => {
    for (const q of ['私道の補助金は？', '鉄道の補助金は？', '水道の補助金は？', '都市の再開発の予算は？', '地方都市の支援は？', '特区の制度は？', '学区の変更は？', '城下町の観光は？', '農村の支援は？', '朝市の補助は？', '他市の補助金は？', '住みやすい町の支援は？', '子育てする町の補助は？', '元気な町の支援は？']) expect(townIn(q), q).toBe('');
  });
  it('自分がしたいことの言い切りには、予算の額を答えない。お金のこと・知りたいことは、希望ではない', () => {
    for (const q of ['学校の先生になりたい', '自衛隊に入りたい', '大学で研究をしたい', '保育園に子どもを通わせたい', '介護の仕事に就きたい', '学校を休ませたい', '学校を休みたい', '大学をやめたい']) {
      expect(ownWish(q), q).toBe(true);
      expect(ask(q).text, q).not.toMatch(/兆円|億円/);
    }
    for (const q of ['防衛費を減らしてほしい', '教育のことを知りたい', '学校の先生になりたい人の予算は？', '防衛費を増やしたい', '介護の動きを見たい']) expect(ownWish(q), q).toBe(false);
  });

  it('自分や家族のことで、どうすればよいか・お金が出るかを聞いていれば、分野のことばがあっても、予算の額を答えない', () => {
    for (const q of ['子どもに学校を休ませたい。どうすればいい？', '学校のいじめをどこに相談すればいい？', '介護で困っています', '大学の先生とうまくいかない。どうしたらいい？', '保育園に入れなかった。何をすればいい？', '子どもの病気でお金は出る？']) {
      expect(ownCase(q), q).toBe(true);
      expect(ask(q).text, q).not.toMatch(/兆円|億円/);
    }
    for (const q of ['防衛費はどうすれば減る？', '国の借金はどうすればいい？', '教育の予算はどこに聞けばいい？', '税金はどうすれば安くなる？', '公共事業はどうすれば増える？', '教育にいくら使っている？']) expect(ownCase(q), q).toBe(false);
  });

  it('補助金のしくみ（返す・振込・併用・先に買う・審査）を、どの制度と言わずに聞かれたら、説明は載せていないと言う。制度を並べて、答えに見せない', () => {
    for (const q of ['補助金は返さなくていい？', '補助金は返済が必要？', '補助金は返済不要？', '補助金はいつ振り込まれる？', '給付金の振込はいつ？', '補助金は後払い？', '補助金は併用できる？', '補助金を2つもらえる？', '補助金をもらう前に買ってもいい？', '助成金と補助金は同時に使える？']) {
      expect(grantRuleAsk(q), q).toBe(true);
      const a = ask(q);
      expect(a.text, q).toMatch(/^返す必要があるか、いつ振り込まれるか、.*このサイトには載せていません。/);
      expect(a.text, q).not.toMatch(/^・/m);
      expect(acts(a).map(x => x.run), q).toEqual([{ kind: 'programs', aud: 'all' }]);
    }
    for (const q of ['返済不要の補助金は？', '補助金の一覧は？', '受付中の補助金は？', '国債の返済は？', '児童手当の振込日は？', '前に補助金をもらった']) expect(ask(q).text, q).not.toMatch(/^返す必要があるか/);
    // 審査・採択：割合などは載せていないと言い、動きの中に採択の発表があれば、並べる
    const seen = model.visibleUpdates.filter(u => u.type === 'grant' && u.title.includes('採択'));
    const a = ask('補助金の採択結果は？');
    expect(a.text).toMatch(/^審査のしかたや、採択される割合は、このサイトには載せていません。/);
    expect(a.text.split('\n').filter(l => l.startsWith('・'))).toHaveLength(Math.min(4, seen.length));
    if (seen.length) expect(a.text).toContain(`\n「政策の動き」には、採択の発表が${seen.length}件あります。\n・`);
    expect(ask('補助金の審査は厳しい？').text).toBe(a.text.split('\n')[0]);
  });

  it('立場を名前で言って聞かれたら（「個人事業主でも使える？」）、マイページの設定とくらべた判定は言わない。自分のことなら言う', () => {
    const ME = ['使える？', '対象になる？', '私でも使える？', 'うちの会社は対象？', '個人事業主の私でも使える？', 'うちは対象になりますか？'];
    const NOT = ['個人事業主でも使える？', '学生でも使える？', '会社員は対象？', 'NPOの場合は？', 'パートでももらえる？', '学生は？', '誰が使える？', '中小企業も対象になる？'];
    expect(ME.map(aboutMe)).toEqual(ME.map(() => true));
    expect(NOT.map(aboutMe)).toEqual(NOT.map(() => false));
    const at = open('find/it-dx', 'person');
    expect(ask('使える？', at).text).toMatch(/いまの設定（.+）とくらべると、「対象外の見込み」です/);
    for (const q of ['個人事業主でも使える？', '学生でも使える？', '会社でも使える？']) {
      const a = ask(q, open('find/it-dx', 'person')).text;
      expect(a, q).not.toContain('いまの設定');
      expect(a, q).toContain('公式ページに書かれている条件');
    }
  });

  it('自分の申請の結果や審査のことを、どの制度と言わずに聞かれたら、結果は届かないことと、確かめる所。制度の一覧で答えない', () => {
    const READ = ['申請が通ったら教えて', '申請の結果はいつわかる？', '審査の結果は？', '審査はどれくらいかかる？', '申請した補助金はどうなった？', '私の申請はどうなった？', '採択されたら教えて', '審査に落ちたらどうなる？', '申請が通ったか知りたい', '応募の合否はいつ？'];
    for (const q of READ) {
      expect(resultAsk(q), q).toBe(true);
      const r = ask(q);
      expect(r.text, q).toMatch(/^申請や審査の結果は、このサイトには届きません。/);
      expect(r.text, q).not.toContain('いま受付中は');
      expect((r.actions ?? []).map(x => x.run), q).toContainEqual({ kind: 'programs', aud: 'all' });
    }
    for (const q of ['審査に通りやすい補助金は？', '国民審査の結果は？', '入国審査の結果は？', '予算の審査はどうなった？', '法案の審査の結果は？', '難民申請の結果は？', '申請の方法は？', '申請者数は？', '選挙の結果は？', '児童手当は申請が必要？']) expect(resultAsk(q), q).toBe(false);
    // 出した書類のその後も、届かない。送り先の名前（役所・市役所）を、話題とみなさない
    for (const q of ['役所に送った書類はどうなった？', '市役所に出した届けはどうなった？', '出した申請書は届いていますか', '提出した申込書はもう受け付けられた？']) {
      expect(paperAsk(q), q).toBe(true);
      expect(ask(q).text, q).toBe('出した書類や申込みが、そのあとどうなったかは、このサイトには届きません。出した窓口で確かめてください。');
    }
    for (const q of ['送った書類の書き方は？', '提出する書類は何？', '国会に出した法案の書類はどうなった？', '申請書はどこに出す？']) expect(paperAsk(q), q).toBe(false);
    // お金がいつ入るか・いくらかなら、補助金のしくみの答え
    for (const q of ['採択されたらいつお金が入る？', '審査に通ったら、いつもらえるか教えて', '採択されたらいくらもらえる？', '申請が通ったら、いつ振り込まれる？']) expect(ask(q).text, q).toMatch(/^返す必要があるか、いつ振り込まれるか、/);
    // 通る割合や基準なら、審査の答え（載せていないこと）
    for (const q of ['申請が通る確率は？', '審査の基準は？', '審査は厳しい？', '審査ってむずかしい？', '審査のポイントは？']) expect(ask(q).text, q).toMatch(/^審査のしかたや、採択される割合は、このサイトには載せていません。/);
    for (const q of ['住宅ローンの審査は厳しい？', '入国審査は厳しい？', '憲法審査会の流れは？', '予算の審査の流れは？', '国会の審査の方法は？']) expect(ask(q).text, q).not.toMatch(/審査のしかたや、採択される割合/);
    // 制度を開いていれば、その制度のこと
    expect(ask('審査の結果はいつわかる？', open('find/it-dx')).text).toContain(`いま開いている「${prog('it-dx').name}」のことで`);
  });

  it('制度の名前といっしょに買いたいものを言っていれば、その制度の説明にある、そのもののことを先に', () => {
    expect(['IT導入補助金でパソコンは買える？', 'IT導入補助金は？', 'パソコン教室の補助金は？'].map(thingIn)).toEqual(['パソコン', '', '']);
    const own = JSON.stringify(prog('it-dx'));
    const head = '「パソコン」のことは、次のように書かれています：';
    const line = ask('IT導入補助金でパソコンは買える？').text.split('\n').find(l => l.startsWith(head));
    expect(!!line).toBe(own.includes('パソコン'));
    if (line) expect(own).toContain(line.slice(head.length).replace(/。$/, ''));
    // 書いていないもののことは、書いてあるように言わない
    expect(ask('児童手当でカメラは買える？').text).not.toContain('のことは、次のように書かれています');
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
    for (const q of ['何を準備すればいい？', '何がいる？', '何が必要？', 'どんな書類がいる？', '書類は？', '申請には何が必要ですか']) {
      // いつでも申請できる制度で（期間のある制度は、受付が終わると、準備のページへ案内しない）
      expect(ask(q, open('find/jidou')).action?.run, q).toEqual({ kind: 'apply', id: 'jidou' });
      expect(ask(q).action?.run.kind, q).not.toBe('apply');
    }
  });
  it('申請の準備を開いていても、ほかの制度の名前を言えば、その制度', () => {
    const store = open('apply/jidou');
    expect(ask('申請に必要な書類は？', store).text).toContain(prog('jidou').name);
    expect(ask(`${prog('kougaku').name}の申請に必要な書類は？`, store).text.startsWith(prog('kougaku').name)).toBe(true);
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
  it('ものの名前と「買える？」「対象？」だけの質問か。制度を開いていれば、その制度のこと', () => {
    const ON = ['パソコンは買える？', 'レジは対象？', 'この補助金でレジは買える？', 'パソコンの購入は対象になる？'];
    for (const q of ON) {
      expect(bareThing(q), q).toBe(true);
      expect(ask(q, open('find/it-dx')).text, q).toMatch(/のことは、次のように書かれています：/);
    }
    for (const q of ['補助金でパソコンは買える？', '児童手当は対象？', 'だれが対象？', 'いつから使える？']) expect(bareThing(q), q).toBe(false);
  });
  it('制度の説明にあれば、その文を先に。なければ、無いと言う。どちらも、いま受付中の制度と締切', () => {
    const reg = ask('レジを買いたい。補助金はある？');
    // 「レジ」のことが書かれている制度の受付が終わったあとは、終わったと言う
    if (isOver(prog('it-dx'), today)) expect(reg.text.startsWith(`説明に「レジ」のことが書かれている制度（${prog('it-dx').name}）は、受付が終わっています。`)).toBe(true);
    else {
      expect(reg.text).toMatch(/^事業者・中小企業が対象の制度で、説明に「レジ」のことが書かれているのは/);
      expect(reg.text).toContain('レジやパソコンなどの機器は、この通常枠の対象の費用に入っていません。');
    }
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
    const rule = data.budget.src.find(s => s.id === 'consumption')!.rule!;
    for (const q of ['消費税って何に使われてるの？', '消費税の使いみちは？', '消費税の使い道', '消費税はどこに行くの？']) {
      const a = ask(q);
      expect(a.text.split('\n')[0], q).toBe(`消費税の${rule.text}`);
      expect(a.text.split('\n')[1], q).toBe('消費税のうち、いくらがどの使いみちに回ったかは、このサイトのデータでは分けられません。');
      expect(a.text.split('\n')[2], q).toMatch(/^消費税は.+円で、国の予算（.+）の財源の/);
      expect(a.action, q).toEqual({ label: '使いみちを見る', run: { kind: 'view', view: 'flow' } });
      expect(a.sources?.[0]?.url, q).toBe(data.budget.sources?.find(s => s.id === rule.src)?.url);
    }
    expect(ask('消費税は？').text).toContain(rule.text);
  });
  it('法律の決まりがデータにない財源・財源の名前にない税・税金の全体', () => {
    for (const [q, n] of [['所得税は何に使われる？', '所得税'], ['国債の使い道は？', '国債']] as const) expect(ask(q).text.startsWith(`${n}がどの使いみちに回ったかは、このサイトのデータでは分けられません。税金や国債などのお金は、合わせて国の予算の使いみちにあてられます。`), q).toBe(true);
    for (const t of ['たばこ税', '復興特別所得税']) expect(ask(`${t}は何に使われる？`).text, t).toBe(`「${t}」がどの使いみちに回ったかは、このサイトのデータでは分けられません。`);
    expect(ask('税金は何に使われてる？').text).toMatch(/^税金や国債などのお金は、合わせて国の予算の使いみちにあてられます。\n国の予算（/);
    expect(ask('国債費は何に使われる？').text).toMatch(/^過去に発行した国債の元本の返済と、利子の支払いです。[^\n]*\n国債費は/);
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
      // 数は1行目に：全部の件数（「制度は9件です」）か、合いかたの組ごとの件数（「いま申請できそう 1件、…です」）
      const head = a.text.split('\n')[0]!;
      const all = /制度は(\d+)件です/.exec(head);
      const n = all ? Number(all[1]) : [...head.matchAll(/ (\d+)件/g)].reduce((sum, m) => sum + Number(m[1]), 0);
      const shown = a.text.match(/^・/gm)!.length;
      expect(n, q).toBeGreaterThan(shown);
      expect(a.text, q).toContain(`\nほかに${n - shown}件あります。`);
      expect(a.action?.label, q).toMatch(/制度をすべて見る$/);
    }
  });
});

describe('聞かれたことに答える：近いことばの、ほかのことで答えない', () => {
  it('入れた情報の扱い：入れたもの・設定のことを聞いているときだけ。「個人情報を扱う事業の予算は？」は、国の事業のこと', () => {
    const OWN = ['私の情報は送信される？', '私の情報は守られる？', '自分のデータは送られる？', 'わたしの情報は安全？', '入れた情報は何に使われるの？', '入力した情報はどこに保存される？', '設定はどう扱われるの？', '設定はどこかに送られる？', '設定の情報はどこに保存される？', '私の設定は外に送られる？', '情報の扱いは？', '個人情報の扱いは？', '個人情報はどう扱われますか？', '個人情報は誰かに渡される？', '個人情報は大丈夫？', 'プライバシーはどう扱われる？', '会社の情報は保存される？', '家族の情報は誰かに渡される？', '住所や年収の情報はどこに保存される？'];
    const OTHER = ['このサイトのデータは正しい？', 'データの出どころは？', '私の町のデータは？', '個人情報を守る補助金は？', '個人情報を扱う事業の予算は？', '情報を扱う仕事の補助金は？', '個人情報が漏えいした事業は？', '個人情報の扱いの法律は？', '防災の情報はどこに保存される？', '個人情報を保存するシステムの予算は？', '医療の情報を扱う会社の支援は？', '会社の情報を渡すと補助金はもらえる？', '国は個人情報をどう扱う？'];
    for (const q of OWN) expect(ownDataAsk(q), q).toBe(true);
    for (const q of OTHER) expect(ownDataAsk(q), q).toBe(false);
    for (const q of OWN) expect(ask(q).text, q).toContain('このブラウザーの中');
    for (const q of OTHER) expect(ask(q).text, q).not.toContain('このブラウザーの中');
  });
  it('「個人情報」「情報公開」は、話題のことば。関係のない法律や制度を並べず、そのことばでさがすボタン', () => {
    for (const [q, w] of [
      ['個人情報を扱う事業の予算は？', '個人情報'],
      ['個人情報が漏えいした事業は？', '個人情報'],
      ['情報公開の法律は？', '情報公開']
    ] as const) {
      const a = ask(q);
      // 集めたデータのどこにも無いことばになったら、無いと言う
      if (!Object.values(modelCorpora(model, today)).some(c => c && anyMatch(c, parseQuery(w)))) {
        expect(a.text.startsWith(`「${w}」ということばは、このサイトのデータには見つかりませんでした。`), q).toBe(true);
        continue;
      }
      expect(a.text.startsWith(UNKNOWN), `${q}：${a.text}`).toBe(true);
      expect(a.actions?.[0], q).toEqual({ label: `「${w}」でさがす`, run: { kind: 'search', query: w } });
      expect(a.action, q).toBeUndefined();
    }
    // 題にそのことばのある法律があれば、「…の法律は？」は、その法律のこと。「…の扱いの法律は？」は、変わることの説明に、そのことばのある行
    const laws = data.matters.items.filter(m => m.id.startsWith('gian:') && m.title.startsWith('個人情報'));
    if (laws.length === 1) expect(ask('個人情報の法律は？').text).toMatch(new RegExp(`^「${laws[0]!.title}」は、いま「[^」]+」の段階です。\\n何が変わる\\n・`));
    for (const q of ['個人情報の扱いの法律は？', '個人情報の取り扱いはどう変わる？', '個人情報についての法律は？']) {
      const a = ask(q);
      expect(a.text, q).toContain('「個人情報」のことは、次の動きの説明にあります。\n・');
      expect(acts(a)[0]?.run.kind, q).toBe('update');
    }
    // 話題のない「情報」は、これまでどおり
    expect(ask('補助金の情報は？').text).toMatch(/^制度の一覧で/);
  });

  it('公庫で借りる：公庫が窓口の制度。教育ローンのように、ほかのもののことなら、ちがう', () => {
    const at = model.programs.filter(p => /（[^（）]*公庫）$/.test(p.name));
    expect(at.length).toBeGreaterThan(0);
    for (const q of ['日本政策金融公庫で借りられる？', '公庫の融資は？', '政策金融公庫でお金を借りたい', '公庫の新規開業の融資は？']) for (const p of at) expect(ask(q).text, q).toContain(p.name);
    for (const q of ['公庫の教育ローンは？', '公庫の返済が苦しい', '公庫の予算は？']) for (const p of at) expect(ask(q).text, q).not.toContain(p.name);
  });

  it('自分の借金・銀行への返済は、国の借金（国債費）のことではない。「返済不要」「融資の返済」も', () => {
    const debt = ask('国債の返済は？').text;
    expect(debt).toMatch(/^国債費は/);
    for (const q of ['国の借金の返済は？', '返済は？', '利払費は？', '国債の償還は？']) expect(ask(q).text, q).toMatch(/国債/);
    for (const q of ['銀行への返済は？', '融資の返済は？', 'カードの返済が苦しい', '住宅ローンの返済は？', '奨学金の返済は？', '返済不要のお金は？', '補助金の返済は？', 'サラ金の借金が返せない']) expect(ask(q).text, q).not.toMatch(/国債|兆円/);
  });

  it('ことばの一部が同じだけのものに、その制度や額を答えない', () => {
    for (const [q, not] of [
      ['輸出産業の支援は？', prog('shussan').name],
      ['健康保険証をなくした', prog('shoubyou').name],
      ['健康保険は？', prog('shoubyou').name],
      ['雇用保険料は？', prog('kihon').name],
      ['雇用保険に入るには？', prog('kihon').name],
      ['支援金はいくら？', prog('shugaku').name],
      ['持続化給付金はまだもらえる？', '持続化補助金'],
      ['税務調査が入った', '兆円'],
      ['税理士の費用は？', '兆円'],
      ['年金給付金はいくら？', '兆円'],
      ['レシートで申請できる？', prog('it-dx').name]
    ] as const) {
      expect(ask(q).text, q).not.toContain(not);
    }
    // その制度の名前なら、答える
    for (const [q, id] of [['傷病手当金は？', 'shoubyou'], ['健康保険の傷病手当金は？', 'shoubyou'], ['雇用保険は？', 'kihon'], ['雇用保険の基本手当は？', 'kihon'], ['就学支援金はいくら？', 'shugaku'], ['業務改善給付金は？', 'gyomu'], ['年金給付金はいくら？', 'nenkin-shien']] as const) expect(ask(q).text, q).toContain(prog(id).name);
    // 質問の切り出しがあっても、名前そのものなら「名前が近い」とは言わない
    expect(ask('質問があります。傷病手当金はいくら？').text).toMatch(/^傷病手当金（健康保険）は、/);
  });

  it('「私は児童手当もらえる？」は、その制度。設定の案内だけで答えない', () => {
    for (const q of ['私は児童手当もらえる？', 'うちは児童手当をもらえる？', '自分は児童手当の対象？']) for (const store of [open(), open('home', 'person')]) expect(ask(q, store).text, q).toContain(`${prog('jidou').name}は、${prog('jidou').who}`);
  });

  it('自分の場合を言って聞かれたら（年収・期間・「〜でももらえる？」）、条件もいっしょに', () => {
    const first = (id: string): string => prog(id).criteria![0]!;
    for (const [q, id] of [['年収600万でも児童手当はもらえる？', 'jidou'], ['3か月しか働いていないけど失業保険は出る？', 'kihon'], ['貯金があっても生活保護は受けられる？', 'seiho']] as const) expect(ask(q).text, q).toContain(first(id));
    // 制度を開いていれば、名前を言わなくても
    const store = open('find/seiho');
    for (const q of ['車を持っていたらだめ？', '年収いくらまで？', '貯金があってももらえる？', '所得制限は？', '何歳まで？', 'この制度は年収いくらまで？', 'この手当は貯金があってももらえる？']) expect(ask(q, store).text, q).toContain(first('seiho'));
    // ほかの話題のことばがあれば、開いている制度のことではない
    for (const q of ['補助金は何歳まで？', '税金はいくらまで？', '103万円の壁はいくらまで？']) expect(ask(q, store).text, q).not.toContain(first('seiho'));
  });

  it('制度を開いたまま「いつもらえる？」「次の公募が始まったら教えて」：その制度のこと', () => {
    const store = open('find/jidou');
    for (const q of ['いつもらえる？', '毎月もらえる？', 'もらえる金額は？', 'お金はいつ入る？']) expect(ask(q, store).text, q).toContain(prog('jidou').name);
    // 開いていなければ、制度を決めて答えない
    expect(ask('いつもらえる？').text).not.toContain(prog('jidou').name);
    // 受付が終わった日のデータなら、終わったことを先に言ってから、次の公募を待つ
    const over = isOver(prog('it-dx'), today);
    const wait = `${over ? `「${prog('it-dx').name}」の受付は、終わっています。\n` : ''}待ち受けに足しました：「デジタル化・AI導入」`;
    for (const q of ['次の公募が始まったら教えて', 'また出たら教えて', 'この補助金の次の募集が始まったら教えて', '次の公募をウォッチして']) expect(ask(q, open('find/it-dx')).text.startsWith(wait), q).toBe(true);
    // 「この補助金を」「これを」「締切を」とだけ頼まれても、その制度の締切。開いていなければ、どれのことか分からないと言う
    for (const q of ['この補助金をウォッチして', 'これをウォッチして', 'この制度に動きがあったら教えて', '何かあったら教えて', '締切をウォッチして', '締切が近づいたら教えて']) {
      expect(ask(q, open('find/it-dx')).text, q).toContain(over ? wait : `ウォッチに足しました：「${prog('it-dx').name}」の締切`);
      expect(ask(q).effects, q).toBeUndefined();
    }
    // 締切の無い制度は、足していないと言う
    expect(ask('この手当をウォッチして', store).text).toMatch(/^「児童手当」には、決まった締切がありません。/);
  });

  it('任意団体が使える制度を聞かれたら、法人格のない団体では対象外になる制度の名前を言う', () => {
    const line = (q: string): string | undefined => ask(q).text.split('\n').find(l => l.endsWith('は、法人格のない任意団体は対象外です。'));
    const named = line('任意団体が使える助成金は？');
    expect(named).toMatch(/^このうち、/);
    expect(line('NPOが使える助成金は？')).toBeUndefined();
    for (const p of programsFor(model.programs, 'npo', today).filter(p => named!.includes(p.name))) expect(JSON.stringify(p), p.id).toMatch(/法人|任意団体/);
  });

  it('動きを開いたまま「支援金はいくら？」：その説明に書いてある支援金のこと', () => {
    const u = model.visibleUpdates.find(x => x.summary.includes('支援金'));
    if (!u) return;
    const store = open('updates');
    store.openUpdate(u.id);
    const said = ask('支援金はいくら？', store).text;
    // 中身がいくつもある動き（消費税と支援金の法律）なら、支援金の行のこと
    store.readChange(rowKey(u, Math.max(0, u.changes?.findIndex(c => c.name.includes('支援金')) ?? 0)), true);
    expect(said).toBe(ask('この動きは？', store).text);
    expect(ask('支援金はいくら？', store).text).toBe(said);
    // 開いていなければ、どの動きの説明にあることかを、先に言う
    if (model.updates.filter(x => x.summary.includes('支援金')).length === 1) expect(ask('支援金はいくら？').text).toBe(`「支援金」のことは、次の動きの説明にあります。\n${said}`);
  });
});

describe('制度の受付と、申請のしかたを聞かれたら、そのことを答える（だれが対象の制度かの説明ではなく）', () => {
  const STATE = ['まだ申請できる？', 'まだ間に合う？', 'もう申請できない？', 'いま申し込める？', '今からでも間に合いますか？', 'この補助金はまだ間に合う？', '受付中？', '受付は終わった？', 'あと何日？', '締切まであと何日？', 'いつ締め切られる？', 'いつから？', '次の募集は？', '次の回はいつ？', '次の受付はいつから？'];
  const HOW = ['どこに申請する？', 'どこに出せばいい？', 'どこに申し込めばいいですか？', 'どこで申請できる？', '書類はどこに出す？', '提出先は？', '申請先はどこ？', '手順は？', '申請の手続きは？', '書類は？', '電子申請できる？', 'オンラインで申請できる？', '準備は何から始める？', '窓口は？', '窓口はどこ？', '次に何をすればいい？'];

  it('見分け：ほかの制度・ほかの話題のことばがあれば、開いている制度のことではない', () => {
    for (const q of STATE) expect([stateAsk(q), howAsk(q)], q).toEqual([true, false]);
    for (const q of HOW) expect([stateAsk(q), howAsk(q)], q).toEqual([false, true]);
    for (const q of ['まだ申請できる補助金は？', 'まだ間に合うものはある？', '受付が終わったものは？', '児童手当はまだ申請できる？', '次の補助金は？', '次の締切は？', 'あと何日で選挙？', 'いつから消費税は下がる？', '申請できる？', 'お金はどこに行く？', '国会の手続きは？', '政策の流れは？', '一番近い窓口は？', '担当はどこ？'])
      expect([stateAsk(q), howAsk(q)], q).toEqual([false, false]);
  });
  it('同じことばをくり返した長い文でも、すぐに読み終わる', () => {
    const start = worked();
    for (const head of ['申請できる', 'まだ申請できる', '次の回', '手順', '何がいる']) for (const f of [whoAsk, needAsk, stateAsk, howAsk]) expect(f(`${head}${'のです'.repeat(60)}x`)).toBe(false);
    expect(worked() - start).toBeLessThan(500);
  });
  it('制度を開いているとき：その制度の、受付の状態。提出先とそろえるもの（ほかの制度の一覧で答えない）', () => {
    for (const hash of ['find/gyomu', 'find/it-dx', 'find/jidou', 'apply/it-dx', 'apply/gyomu']) {
      const p = prog(hash.split('/')[1]!);
      for (const q of STATE) {
        const a = ask(q, open(hash));
        expect(a.text.startsWith(`・${p.name}：`), `${hash} ${q}：${a.text}`).toBe(true);
        expect(a.action, `${hash} ${q}`).toBeUndefined();
      }
      for (const q of HOW) expect(ask(q, open(hash)).text, `${hash} ${q}`).toContain(`提出先は、${p.apply!.where}で`);
    }
    expect(ask('担当はどこ？', open('find/gyomu')).text).toContain('・担当：厚生労働省');
    // 制度を開いていなければ、これまでどおり
    expect(ask('まだ申請できる？').text).toMatch(/^制度の一覧で/);
  });
  it('名前を言って、出す先・申請のしかたを聞かれたとき', () => {
    for (const [name, id] of [['児童手当', 'jidou'], ['業務改善助成金', 'gyomu'], ['失業保険', 'kihon'], ['IT導入補助金', 'it-dx']] as const) {
      for (const tail of ['はどこに申請する？', 'はどこに申し込めばいい？', 'の申請方法は？', 'の提出先は？', 'の窓口は？', 'の申請はどこ？', 'の手続きは？', 'はどうやって申請する？', 'の手順は？'])
        expect(ask(`${name}${tail}`).text, `${name}${tail}`).toContain(`提出先は、${prog(id).apply!.where}で`);
      // 対象・受付・金額を聞いていれば、これまでどおり
      for (const tail of ['は？', 'はいくら？', 'の対象は？', 'の手続きの対象は？', 'の締切は？']) expect(ask(`${name}${tail}`).text, `${name}${tail}`).not.toContain('提出先は、');
    }
    // 2つ以上の制度に当たる名前は、1つずつ聞く聞き方
    expect(ask('持続化補助金はどこに申し込めばいい？').text).toMatch(/^提出先とそろえる書類は、制度ごとにちがいます。/);
  });
  it('「手順は？」に、「大きい順」の「順」と読んで、予算の大きさで答えない', () => {
    for (const q of ['手順は？', '申請の手順は？', '手続きの手順を教えて']) expect(ask(q).text, q).not.toContain('いちばん大きい');
    expect(ask('予算の大きい順に教えて').text).toContain('社会保障');
  });
});

describe('市の名前：市区町村の制度は、ほとんど載せていないと先に言う', () => {
  const CITY = (town: string): string => `${town}の制度は、ほとんど載せていません。お住まいの市区町村のページで確かめてください。`;
  /** 受付中の補助金（Jグランツ）のうち、題にその名前があるもの */
  const grantsOf = (town: string): number => filterJGrants(model.data.jgrants.items, { query: '', area: '' }, today).filter(g => g.title.includes(town)).length;
  const BIG = ['札幌', '仙台', 'さいたま', '横浜', '川崎', '相模原', '浜松', '名古屋', '堺', '神戸', '北九州', '盛岡', '水戸', '宇都宮', '前橋', '甲府', '金沢', '大津', '松江', '高松', '松山', '那覇'];

  it('見分け：大きな市は「市」がなくても。都道府県と同じ名前と、東京の区は、「市」「区」が付いたときだけ', () => {
    for (const w of BIG) {
      expect(townIn(`${w}の補助金は？`), w).toBe(`${w}市`);
      expect(townIn(`${w}市の補助金は？`), w).toBe(`${w}市`);
      expect(cityIn(`${w}で使える給付金は？`), w).toBe(`${w}市`);
    }
    for (const w of ['福岡', '京都', '大阪', '広島', '千葉', '新潟', '静岡', '岡山', '熊本']) {
      expect(townIn(`${w}の補助金は？`), w).toBe('');
      expect(cityIn(`${w}市の補助金は？`), w).toBe(`${w}市`);
    }
    expect(cityIn('渋谷の補助金は？')).toBe('');
    expect(cityIn('渋谷区の補助金は？')).toBe('渋谷区');
    for (const [q, w] of [['神奈川県横浜市の補助金は？', '横浜市'], ['東京都渋谷区の補助金は？', '渋谷区'], ['京都府京都市の補助金は？', '京都市'], ['太宰府市の補助金は？', '太宰府市'], ['都城市の補助金は？', '都城市'], ['みやま市の補助金は？', 'みやま市'], ['今治市の補助金は？', '今治市'], ['住田町の補助金は？', '住田町'], ['じゃあ横浜市の補助金は？', '横浜市']] as const) expect(cityIn(q), q).toBe(w);
    expect(cityIn('高山村の補助金は？')).toBe('高山村');
    for (const q of ['うちの市の補助金は？', 'この町の支援は？', '市の補助金は？', '市役所の給付金は？', '市区町村の補助金は？', '国や市の補助金は？', '東京23区の補助金は？', '住んでいる町の支援は？', '今住んでいる市の補助金は？', 'お住まいの市の補助金は？', '私の町の補助金は？']) expect(cityIn(q), q).toBe('市区町村');
    // 市の名前で始まる、ほかの名前。都道府県。市区町村の名前ではないことば
    for (const q of ['横浜国立大学の補助金は？', '川崎重工の補助金は？', '新横浜の補助金は？', '松山さんの補助金は？', '東京都の補助金は？', '北海道の補助金は？', '大阪府の補助金は？', '農村の補助金は？', '都市の補助金は？', '特区の補助金は？', '被災地区の支援は？', '私道の補助金は？', '国道の補助金は？', '補助金は？', '児童手当は？', '補助金の使い道は？', '税金の使い道で多いのは？']) expect(cityIn(q), q).toBe('');
  });
  it('補助金や支援：先に言ってから、その都道府県のものと、全国が対象のものの数。同じ地域で絞った一覧を開くボタン。画面は動かさない', () => {
    for (const [q, town, pref] of [
      ['横浜の補助金は？', '横浜市', '神奈川県'],
      ['札幌市の補助金は？', '札幌市', '北海道'],
      ['福岡市の補助金は？', '福岡市', '福岡県'],
      ['渋谷区の補助金は？', '渋谷区', '東京都'],
      ['大阪府高槻市の補助金は？', '高槻市', '大阪府']
    ] as const) {
      // その市の名前のものが出てきたら、次の確かめのほう
      if (grantsOf(town)) continue;
      const a = ask(q);
      const lines = a.text.split('\n');
      expect(lines[0], q).toBe(CITY(town));
      expect(lines[1], q).toMatch(new RegExp(`^受付中の補助金（Jグランツ）で、対象の地域か名前に「${prefShort(pref)}」とあるものは(?:\\d+件です|ありません)`));
      expect(a.text, q).not.toContain('都道府県や市区町村の制度は、Jグランツに');
      expect(a.action, q).toBeUndefined();
      expect(a.actions?.[0], q).toEqual({ label: `${pref}の受付中の補助金を表示`, run: { kind: 'programs', aud: 'jgrants', area: nearArea(pref) } });
    }
  });
  it('都道府県が分からない・名前を言っていない・個人や子育て世帯の支援なら、先に言ってから、制度の一覧', () => {
    for (const [q, town, aud] of [['市の補助金は？', '市区町村', '制度の一覧で'], ['高山村の補助金は？', '高山村', '制度の一覧で'], ['港区の補助金は？', '港区', '制度の一覧で'], ['名古屋の子育て支援は？', '名古屋市', '子育て世帯が対象の制度は']] as const) {
      const a = ask(q);
      expect(a.text.startsWith(`${CITY(town)}\nかわりに、制度の一覧から答えます。\n${aud}`), `${q}：${a.text}`).toBe(true);
      expect(a.action, q).toBeUndefined();
      expect(a.actions?.[0]?.run, q).toMatchObject({ kind: 'programs' });
      expect(acts(a).some(x => x.run.kind === 'search'), q).toBe(false);
    }
  });
  it('受付中の補助金（Jグランツ）に、その市のものがあれば、それを並べる。さがすのは、質問で言ったことば（「松山」は、松山市のほかの「松山港」の補助金にも当たる）。「堺」のような1字の名前は、「堺市」で', () => {
    const said = [...['さいたま市', '堺市', '久留米市', '川越市', '都城市'].map(t => [t, t] as const), ...BIG.map(w => [w, `${w}市`] as const)].filter(([w]) => grantsOf(w));
    expect(said.length).toBeGreaterThan(0);
    for (const [w, town] of said) {
      const a = ask(`${w}の補助金は？`);
      const [first, second] = a.text.split('\n');
      const m = /^受付中の補助金（Jグランツ）で、名前に「(.+)」とあるのは(\d+)件です。$/.exec(second!);
      expect(first, w).toBe(CITY(town));
      expect([w, town], w).toContain(m?.[1]);
      expect(Number(m?.[2]), w).toBe(grantsOf(m![1]!));
      expect(a.action, w).toBeUndefined();
      expect(a.actions?.[0]?.run, w).toEqual({ kind: 'programs', aud: 'jgrants', query: m![1] });
    }
  });
  it('ほかの話題もあれば、先に言ってから、その話題の、その都道府県か全国が対象の補助金', () => {
    const a = ask('札幌の省エネの補助金は？');
    expect(a.text.startsWith(`${CITY('札幌市')}\n${ask('北海道の省エネの補助金は？').text}`), a.text).toBe(true);
    // 都道府県が分からなければ、どの地域のものも
    const b = ask('港区の省エネの補助金は？');
    expect(b.text.startsWith(`${CITY('港区')}\n${ask('省エネの補助金は？').text}`), b.text).toBe(true);
  });
  it('手当・商品券など、市区町村がよく行うもの：先に言ってから、どんなときのことかをたずねる', () => {
    for (const q of ['横浜市の手当は？', '横浜の商品券は？', '横浜市の出産祝い金は？']) {
      const a = ask(q);
      expect(a.text.startsWith(`${CITY('横浜市')}\nどんなときのことかを入れると、そのときに使える制度を答えます。`), `${q}：${a.text}`).toBe(true);
      expect(a.action, q).toBeUndefined();
    }
  });
  it('国の制度もあるもの（奨学金）：先に言ってから、国の制度の答え', () => {
    const a = ask('横浜市の奨学金は？').text;
    expect(a.startsWith(`${CITY('横浜市')}\n`), a).toBe(true);
    expect(a).toContain(ask('奨学金は？').text);
  });
  it('ふだんの呼び名の制度と、困りごと', () => {
    expect(ask('札幌の子ども手当は？').text).toMatch(/^札幌市が独自に行う手当は、このサイトには載せていません。国の制度の児童手当は、次のとおりです。\n/);
    expect(ask('大阪の子ども手当は？').text).toMatch(/^「子ども手当」にあたる国の制度は/);
    expect(ask('松山の失業保険は？').text).toMatch(/^「失業保険」にあたる国の制度は/);
    for (const [q, town] of [['札幌で家賃が払えない', '札幌市'], ['那覇の創業支援は？', '那覇市'], ['横浜市でお店を始めたい', '横浜市']] as const) expect(ask(q).text.startsWith(`${CITY(town)}\n`), q).toBe(true);
    expect(ask('お店を始めたい').text).not.toContain('ほとんど載せていません');
    // 都道府県の補助金は、Jグランツにたくさんあるので、「ほとんど載せていません」とは言わない
    expect(ask('東京都で家賃が払えない').text).toMatch(/^東京都が個人に向けて行う制度は、載せていません。都道府県や市区町村のページで確かめてください。\n/);
    expect(ask('東京都の補助金は？').text).not.toContain('ほとんど載せていません');
  });
  it('名前で言った制度は、その制度。設定のある人の「うちの市の補助金は？」は、先に言ってから、合う制度', () => {
    expect(ask('横浜市の児童手当は？').text).toMatch(/^児童手当は、/);
    const a = ask('うちの市の補助金は？', open('home', 'biz'));
    expect(a.text.startsWith(`${CITY('市区町村')}\nいまの設定（`), a.text).toBe(true);
    expect(ask('うちの市の補助金は？').text.startsWith(`${CITY('市区町村')}\n`)).toBe(true);
  });
});

describe('市区町村や都道府県の予算・税金の使いみち', () => {
  it('見分け：国や府省の予算・ほかの話題は、読まない', () => {
    for (const q of ['市の予算は？', 'うちの市の予算はいくら？', '東京都の予算はいくら？', '大阪市の予算はいつ成立する？', '県の予算はどこで見られる？', '町の予算', '自治体の予算はいつ決まる？', '地元の予算は？', '市の令和8年度の予算は？', '市の予算が決まったら教えて', '東京都の予算が成立するのはいつ？', '横浜の予算は？', '市の予算案は？', '市の子育ての予算は？']) expect(localMoney(q), q).toBe('予算');
    expect(['市の税金は何に使われている？', '県の税金の使い道は？', '市の決算は？'].map(localMoney)).toEqual(['税金', '税金', '決算']);
    for (const q of ['国の予算は？', '政府の予算は？', '内閣府の予算はいくら？', '防衛省の予算は？', '都市の予算は？', '農村の予算は？', '水道の予算は？', '北方領土の予算は？', '予算は？', '国の税金は何に使われている？', '市の補助金の予算を増やしてほしい', '市長が決めた予算は？', '県の予算はなぜ足りない？']) expect(localMoney(q), q).toBe('');
  });

  it('載せていないことと、確かめる所。国の予算や、成立した法律で答えない。「自治体の予算は？」なら、国から地方へ配るお金も', () => {
    const NONE = '市区町村や都道府県の予算は、載せていません。載せているのは、国の予算です。お住まいの市区町村や都道府県のページで確かめてください。';
    for (const q of ['市の予算はいくら？', '東京都の予算はいつ成立する？', '市の予算が決まったら教えて']) {
      expect(ask(q).text, q).toBe(NONE);
      expect(ask(q).effects, q).toBeUndefined();
      expect(acts(ask(q)).map(x => x.run), q).toEqual([{ kind: 'view', view: 'flow' }]);
    }
    for (const q of ['市の税金は何に使われている？', '地方の税金は？']) expect(ask(q).text, q).toMatch(/^市区町村や都道府県の税金のことは、載せていません。/);
    const local = ask('自治体の予算はいくら？');
    expect(local.text.startsWith(`${NONE}\n国から地方へ配るお金は、次のとおりです。\n地方交付税`)).toBe(true);
    expect(local.action?.run).toMatchObject({ kind: 'flow', id: 'local' });
    // 国の予算は、これまでどおり
    expect(ask('国の予算はいくら？').text).toMatch(/^国の予算（/);
  });
});

describe('予算の政府案', () => {
  it('「政府案」「予算案」は、これから決まる来年度の予算のこと。額なら、その年度の案の額か、まだ入っていないことを先に', () => {
    const now = ask('来年度の予算案はどうなった？').text;
    expect(now).toMatch(/^「令和\d+年度予算」は、/);
    for (const q of ['予算案は？', '予算案について教えて', '予算案はどうなった？']) expect(ask(q).text, q).toBe(now);
    for (const q of ['政府案は？', '政府案はいつ決まる？', '国の政府案はいつ決まる？', '政府案', '政府予算案は？']) expect(ask(q).text, q).toBe(ask('予算の政府案は？').text);
    expect(ask('政府案が決まったら教えて').effects).toEqual(ask('予算案が決まったら教えて').effects);
    const year = fyOf(today)! + 1;
    expect(ask('予算案はいくら？').text.split('\n')[0]).toMatch(nextBudgetLine(`来年度（${fyLabel(year)}）`, year));
    // 法案を開いていれば、その法案のこと
    const bill = model.matters.find(m => m.id.startsWith('gian:') && !m.stop);
    if (bill) expect(ask('政府案はいつ決まる？', open(`watch/${bill.id}`)).text).toMatch(new RegExp(`^「${bill.title.slice(0, 8)}`));
  });

  it('「おととしの予算」は「一昨年の予算」と同じ。成立した日の記録が無ければ、そう言う', () => {
    for (const [q, same] of [['おととしの予算はいくら？', '一昨年の予算はいくら？'], ['おととしの予算は？', '一昨年の予算は？'], ['一昨年度の予算はいつ成立した？', '一昨年の予算はいつ成立した？']] as const) expect(ask(q).text, q).toBe(ask(same).text);
    const old = ask('去年の予算はいつ成立した？').text;
    if (!/成立(?:し|$)|記録に/.test(old.split('\n').slice(1).join('\n'))) expect(old).toMatch(/^その予算が成立した日は、載せていません。\n/);
    // 成立した記録があれば、言わない
    for (const q of ['補正予算はいつ成立した？', '今年度の予算はいつ成立した？']) expect(ask(q).text, q).not.toContain('成立した日は、載せていません');
  });

  it('「二次補正」「2次補正」は、第2次補正予算のこと。「補正予算（第1号）」は、第1次補正予算のこと', () => {
    for (const tail of ['はどうなった？', 'はいくら？', 'はいつから？', 'で何が変わる？']) {
      for (const said of ['二次補正', '2次補正', '第2次補正']) expect(ask(said + tail).text, said + tail).toBe(ask(`第2次補正予算${tail}`).text);
      expect(ask(`令和8年度補正予算（第1号）${tail}`).text, tail).toBe(ask(`令和8年度の第1次補正予算${tail}`).text);
    }
  });

  it('予算の「いつ成立した？」：その予算のことを答え、まだ成立していなければ、そう言う', () => {
    for (const m of model.matters.filter(x => /^令和\d+年度.*予算/.test(x.title) && x.steps.includes('成立'))) {
      const q = `${m.title.replace(/[\s　]/g, '')}はいつ成立した？`;
      const text = ask(q, undefined, lastDay).text;
      expect(text, q).toContain(m.title);
      if (m.cur < m.steps.indexOf('成立')) expect(text, q).toMatch(/^まだ成立していません。\n/);
      else expect(text, q).not.toMatch(/まだ成立していません|成立した日は、載せていません/);
    }
  });

  it('「今年度の予算はいつから？」：いつからいつまでの予算か（年をまたぐので、年も）と、その予算の、いまの段階', () => {
    const fy = fyOf(today)!;
    // 人が書いた動きのある予算なら、その説明
    if (model.visibleUpdates.some(u => u.changes?.some(c => isBudgetTotal(c) && c.name.startsWith(`${fy}年度の国の予算`)))) return;
    expect(ask('今年度の予算はいつから？').text).toMatch(new RegExp(`^今年度（${fyLabel(fy)}）の予算は、${fy}年4月1日（.）から、${fy + 1}年3月31日（.）までの分です。\n`));
  });
});

describe('年の言い方を、数字にそろえる', () => {
  it('漢数字・R5・さきおととし', () => {
    const SAID: Record<string, string> = {
      '令和五年度の防衛費は？': '令和5年度の防衛費は？',
      '平成三十年の予算は？': '平成30年の予算は？',
      '二年前の予算は？': '2年前の予算は？',
      '十年前と比べて': '10年前と比べて',
      'R5年度の予算は？': '令和5年度の予算は？',
      'r7予算は？': '令和7年度予算は？',
      'H30年度の税収は？': '平成30年度の税収は？',
      'さきおととしの予算は？': '3年前の予算は？'
    };
    for (const [q, want] of Object.entries(SAID)) expect(yearDigits(q), q).toBe(want);
  });
  it('年のことではない数字や英字は、そのまま', () => {
    for (const q of ['一人あたりいくら？', '三位一体の改革は？', '二十歳の息子が使える制度は？', 'iPhoneで見たい', 'ER5番', '五輪の予算は？', 'おととしの予算は？', '一般会計は？']) expect(yearDigits(q), q).toBe(q);
  });
});

describe('質問の前の、呼びかけやことわり', () => {
  it('除いてから読む。それだけの文と、つらさを言う文は、そのまま', () => {
    const SAID: Record<string, string> = {
      'ねえ、国会で何が決まった？': '国会で何が決まった？',
      'すみません、児童手当はいくら？': '児童手当はいくら？',
      'こんにちは。補助金を探しています': '補助金を探しています',
      'ちょっと聞きたいんですが、国の予算はいくら？': '国の予算はいくら？'
    };
    for (const [q, want] of Object.entries(SAID)) expect(withoutLead(q), q).toBe(want);
    for (const q of ['こんにちは', 'すみません', 'ごめんなさい、もう無理です', 'あのころの予算は？', 'すみませんでは済まない']) expect(withoutLead(q), q).toBe(q);
    for (const [q, want] of Object.entries(SAID)) expect(ask(q).text, q).toBe(ask(want).text);
  });
});

describe('このサイトの使い方：申請の続き・だれが申請するか・宿題の前置き', () => {
  it('申請の途中：「申請の準備」に残っていることと、準備している申請の名前とボタン。制度の返還や会社のことは、ちがう', () => {
    for (const q of ['申請の途中で止まってるんだけど、次なにすればいい', '申請の続きはどこからできますか']) {
      const a = ask(q);
      expect(a.text, q).toMatch(/^「申請の準備」で入れた答えと/);
      expect(acts(a).map(x => x.run), q).toContainEqual({ kind: 'view', view: 'apply' });
    }
    for (const q of ['申請が途中で止まった補助金は返す？', '申請の途中で会社が倒産したら？']) expect(ask(q).text, q).not.toMatch(/^「申請の準備」で入れた答え/);
  });
  it('自分で申請できるか・専門家に頼むか：決められないこと、確かめる所と、「申請の準備」。「自分で申請できる補助金は？」は、制度の一覧', () => {
    for (const q of ['補助金の申請、自分でやるのと行政書士に頼むのどっちが楽？', '自分で申請するのと専門家に頼むのはどっちがいい？']) expect(ask(q).text, q).toMatch(/^自分で申請するか、専門家に頼むか、どちらがよいかは、お答えできません。/);
    for (const q of ['補助金の申請は自分でできる？', '自分で申請できますか']) expect(ask(q).text, q).toMatch(/^だれが申請できるか、ほかの人に頼めるかは、制度ごとに決まっています。/);
    expect(ask('自分で申請できる補助金は？').text).not.toMatch(/制度ごとに決まっています/);
  });
  it('宿題・レポートの前置きは、質問に入れない', () => {
    for (const [q, same] of [
      ['社会の宿題で国の予算の円グラフを書かないといけない。何が一番多い?', '国の予算は何が一番多い?'],
      ['学校の課題で、国の予算の使いみちを大きい順に知りたいです', '国の予算の使いみちを大きい順に知りたいです'],
      ['レポートで使うので、税収の推移を教えてください', '税収の推移を教えてください'],
      ['自由研究で国の借金について調べています。いくらありますか', '国の借金について調べています。いくらありますか']
    ] as const)
      expect(ask(q).text, q).toBe(ask(same).text);
    // 課題や宿題そのもののことは、そのまま読む
    for (const q of ['宿題の法律はある？', '自由研究の補助金は？', '課題は何ですか', 'レポートの締切は？', '学校の予算は？']) expect(withoutLead(q), q).toBe(q);
  });
});

describe('名前を言った制度の、ほかの制度', () => {
  it('どの制度のほかか（othersAsk）。書類や収入のことは、ちがう', () => {
    for (const [q, w] of [
      ['児童扶養手当のほかに何が使えますか', '児童扶養手当'],
      ['児童手当以外にもらえるものは？', '児童手当'],
      ['教育訓練給付金のほかに使える制度はある？', '教育訓練給付金'],
      ['児童手当の他に子どもの給付金はある？', null],
      ['児童手当のほかに必要な書類は？', null],
      ['給料以外の収入も対象？', null],
      ['児童手当のほかに省エネの補助金が出たら教えて', null]
    ] as const)
      expect(othersAsk(q), q).toBe(w);
  });
  it('言った制度を除いて、同じ場面の制度を並べる。どれも開くボタンと、立場の一覧。同じ場面の制度が無ければ、同じ立場の制度', () => {
    for (const [q, id] of [['児童扶養手当のほかに何が使えますか', 'jifu'], ['児童手当以外にもらえるものは？', 'jidou'], ['失業保険のほかにもらえるお金は？', 'kihon'], ['生活保護以外の制度は？', 'seiho']] as const) {
      const a = ask(q);
      const p = prog(id);
      const same = [...new Set(NEEDS.filter(n => n.ids.includes(id)).flatMap(n => n.ids))].filter(x => x !== id);
      expect(a.text.startsWith(`${p.name}のほかに、近い場面で使える制度は、次の`), `${q}：${a.text}`).toBe(true);
      expect(a.text, q).not.toContain(`・${p.name}：`);
      expect(a.action, q).toBeUndefined();
      const opened = acts(a).flatMap(x => (x.run.kind === 'program' ? [x.run.id] : []));
      expect(opened.length, q).toBe(Math.min(same.length, 5));
      for (const x of opened) expect(same, q).toContain(x);
      expect(acts(a).map(x => x.run), q).toContainEqual({ kind: 'programs', aud: p.aud[0] });
    }
    const biz = ask('デジタル化・AI導入補助金のほかに使える補助金は？');
    const rest = programsFor(model.programs, 'biz', today).filter(p => p.id !== 'it-dx').length;
    expect(biz.text).toMatch(new RegExp(`^${prog('it-dx').name}のほかに、事業者・中小企業が対象の制度は${rest}件あります。`));
    expect(biz.text).toContain(`${filterJGrants(data.jgrants.items, { query: '', area: '' }, today).length}件です。`);
    // 回や型だけがちがう制度は、1つの名前で
    expect(ask('持続化補助金以外の補助金は？').text).toMatch(/^小規模事業者持続化補助金のほかに、/);
    // 名前が一覧に無い制度・ウォッチの頼みは、いつもの規則で
    expect(ask('児童手当のほかに省エネの補助金が出たら教えて').text).toMatch(/待ち受け/);
  });
});

describe('国のお金の、データに無い聞き方', () => {
  it('無駄かどうか：評価は無いと言い、「事業と支出先」と、会計検査院のページ', () => {
    for (const q of ['税金の無駄遣いランキングみたいなのある?', '税金の無駄はどこ？', '国の事業の無駄は？', '予算の無駄をなくしてほしい']) {
      expect(wasteAsk(q), q).toBe(true);
      const a = ask(q);
      expect(a.text, q).toMatch(/^どのお金の使い方が無駄かという評価は、このサイトには載せていません。/);
      expect(acts(a).map(x => x.run), q).toEqual([{ kind: 'view', view: 'projects' }]);
      expect(a.sources?.map(s => s.url), q).toEqual(['https://www.jbaudit.go.jp/report/index.html']);
    }
    for (const q of ['税金の無駄を減らす法律は？', '申請しても無駄ですか', '税金を無駄にしないための動きは？', '補助金の無駄遣いは？', '無駄な残業は？']) expect(wasteAsk(q), q).toBe(false);
  });
  it('会社の業種ごとの額：無いと言い、名前でさがせることを言う。コンサルに払うお金の補助金は、制度のこと', () => {
    for (const [q, w] of [
      ['国がコンサルに払ったお金はいくら？', 'コンサル'],
      ['コンサルや広告代理店に国が払った金額を調べる方法は?', 'コンサル'],
      ['防衛省が広告代理店に払ったお金は？', '広告代理店'],
      ['IT企業に国が払ったお金は？', 'IT企業']
    ] as const) {
      expect(firmKindAsk(q), q).toBe(w);
      expect(ask(q).text, q).toMatch(new RegExp(`^「${w}」のような業種ごとの額は、載せていません。`));
      expect(acts(ask(q)).map(x => x.run), q).toEqual([{ kind: 'view', view: 'projects' }]);
    }
    for (const q of ['コンサルに払うお金の補助金は？', '国の補助金でコンサルに頼める？', 'コンサルになりたい', '建設会社が使える補助金は？', '国が払った補助金は？', '中国のIT企業の動きは？']) expect(firmKindAsk(q), q).toBe('');
  });
  it('給付金を配ることの、わけや是非：載せていないと言う。いつ・だれが配るかは、ちがう', () => {
    for (const q of ['選挙のときだけ給付金配るのなんなの', 'なんで給付金をばらまくの', 'バラマキじゃないの？', '給付金を配るのはなぜ？']) {
      expect(handoutAsk(q), q).toBe(true);
      expect(ask(q).text, q).toMatch(/^政策のよしあしや、そうするわけの説明は、このサイトには載せていません。/);
    }
    for (const q of ['給付金はいつ配られる？', '給付金を配るのは市役所？', '給付金の配布はいつ？', '子育て世帯にお金を配る制度は？', 'チラシを配る補助金は？', '給付金はもらえる？']) expect(handoutAsk(q), q).toBe(false);
  });
  it('外国籍の人の分だけの額は無いことを、全体の額より先に言う', () => {
    const a = ask('外国人への生活保護にいくら使ってる？');
    const all = ask('生活保護にいくら使ってる？');
    expect(a.text).toBe(`「外国人」の分だけの額は、載せていません。次は、全体の額です。\n${all.text}`);
    expect(a.action).toEqual(all.action);
    expect(all.text).not.toContain('載せていません');
    for (const q of ['外国人観光客が使うお金は？', '生活保護の予算は？']) expect(foreignersIn(q), q).toBe('');
  });
});

describe('制度を開いたまま、ほかのもの・お金の出どころを聞く', () => {
  it('開いている制度とは別に、使えるものをさがしているか。何に使うかを言っているときだけ', () => {
    const READ: Record<string, string> = {
      '店の改装に使えるやつは別にある？': '店の改装に使える補助金は？',
      'これとは別に研修に使えるのは？': '研修に使える補助金は？',
      'ほかに広告に使えるものはありますか？': '広告に使える補助金は？',
      'これ以外で設備に使えるのは？': '設備に使える補助金は？'
    };
    for (const [q, said] of Object.entries(READ)) expect(otherAidAsk(q, '補助金'), q).toBe(said);
    for (const q of ['研修に使える？', 'ほかに使える人は？', '別に使えるカードは？', 'うちは別に困ってない', '別に聞きたいことがある', 'ほかに何に使える？', 'これは何に使える？', '店の改装に使えるのは？']) expect(otherAidAsk(q, '補助金'), q).toBeNull();
  });
  it('この制度のお金の出どころを聞いているか。国の予算の財源や、受け取ったあとの税金のことは、ちがう', () => {
    for (const q of ['これの財源は？', 'この手当は税金から出てるの？', 'これって結局うちらの保険料から取ってるんでしょ？', 'この補助金の原資は？', 'このお金はだれのお金から出てる？']) expect(fundsAsk(q), q).toBe(true);
    for (const q of ['財源は何？', '予算の財源は？', 'これの使い道は？', 'この制度は税金の無駄？', 'この制度の予算は？', 'これって税金から引かれる？', 'この手当に税金はかかる？', '保険料はどこから引かれる？']) expect(fundsAsk(q), q).toBe(false);
  });
});

describe('質問の前の、何に使うかのことわり', () => {
  it('「発表で使うので」「会社の資料に使いたいのですが」は、答えに関係しない', () => {
    for (const lead of ['発表で使うので、', '会社の資料に使いたいのですが、', '授業で使うんですけど、']) expect(ask(`${lead}防衛費はいくら？`).text, lead).toBe(ask('防衛費はいくら？').text);
    expect(withoutLead('発表で何が決まった？')).toBe('発表で何が決まった？');
    expect(withoutLead('会議で使う机の補助金は？')).toBe('会議で使う机の補助金は？');
  });
});

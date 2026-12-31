import { describe, expect, it } from 'vitest';
import { SITE_FACTS } from '../../../shared/siteFacts.ts';
import { ABOUT_SECTIONS } from '../lib/about.ts';
import { isOver } from '../lib/find.ts';
import { acts, ask, data, model, open, prog, today } from '../test/realData.ts';
import { siteAnswer, siteAsk, type SiteAsk } from './site.ts';

// このサイトそのものへの質問（chat/site.ts）と、制度の提出先・問い合わせ先の答え（chat/local.ts の ansOne）。答えは実際のデータで確かめる

const SITE: Readonly<Record<SiteAsk, readonly string[]>> = {
  what: ['使い方が分からないので最初から教えてください。パソコンは苦手です。', '使い方がよく分からない', 'はじめて使います。何からすればいいですか', '何ができるの？', 'ここで何ができる？', 'このサイトは何？', 'ゆくえって何？', 'これは何のサイトですか？', '使い方を教えて', '使い方がわからない', 'どうやって使うの？', 'どんな質問ができる？', '何を聞けばいい？', 'はじめて使います'],
  who: ['これは公式サイト？', 'このサイトは公式ですか？', '国がやっているの？', '国が運営しているサイト？', 'だれが運営している？', '誰が作っているの？', '運営者は？', '運営会社は？', '作った人はだれ？', '開発者は？'],
  trust: ['ここに載ってる数字って誰が確認してるの', 'AIの答え、間違ってることもある?', 'この答えって間違ってない？', '信用できる？', 'この情報は正しい？', '数字は正確ですか？', '本当？'],
  bot: ['あなたは誰？', 'AIなの？', 'あなたはAIですか？', '人が答えているの？', 'これはAI？', 'あなたの名前は？'],
  move: ['スマホで設定したことは、パソコンでも見られる？', 'スマホで入れた設定をパソコンでも使いたい', 'スマホを買いかえたら、ウォッチはどうなる？', '家族のスマホでも、私の設定が見える？', 'スマホを替えたら中身は引き継げるんでしょうか', '機種変したら設定は消える？', 'スマホを変えたら記録はどうなる？', 'ほかのスマホでも同じ設定を使える？', '設定をスマホに移したい', '機種変更したらどうなる？', 'パソコンとスマホで同期できる？', 'データの引き継ぎ方法は？', 'バックアップしたい'],
  app: ['アプリはある？', 'スマホのアプリはありますか？', 'アプリをダウンロードしたい', 'スマホで使える？', 'スマホでも見られますか？', 'iPhoneで使える？', 'パソコンでも使える？', 'このサイトのアプリは？'],
  free: ['無料？', '無料で使える？', '料金は？', 'お金はかかりますか？', 'お金は必要？', 'ここは無料ですか？', '有料なの？'],
  ads: ['広告はある？', '広告は出ますか？'],
  account: ['ログインはどこ？', 'ログインできない', '会員登録は必要？', '登録しないと使えない？', '登録なしで使える？', 'アカウントを作りたい', 'パスワードを忘れた', 'このサイトに登録は必要ですか？'],
  contact: ['問い合わせ先は？', 'お問い合わせはどこ？', '問い合わせたい', '連絡先を教えて', '要望を送りたい', '間違いを見つけた', 'バグを見つけました', '電話番号は？'],
  sides: ['特定の政党に寄ってたりしないよね、このサイト', 'このサイトは中立ですか', 'このサイトは政府寄りですか？', 'どこかの政党のサイトですか'],
  saved: ['前に保存したやつどこいった?', '前に入れた設定が消えた', 'ウォッチしたものが見当たらない', '保存した下書きはどこで見られる？', '設定が消えた'],
  edit: ['設定を直したいです', '設定を変えたい', '登録した内容を変更したい', '入力した条件を変えたい', '入力したことを直したい', 'マイページの設定を変えたい'],
  size: ['スマホで見てるんですが文字を大きくするにはどうしたらいいですか', '字が小さくて読めない。大きくできる？', '文字を大きくしたい', '文字が小さい', '字が小さくて読めない', '文字サイズを変えたい', '画面を拡大したい'],
  color: ['ダークモードにしたい', 'ダークモードはある？', '画面を暗くしたい', '画面が暗い', '背景を白くしたい'],
  lang: ['英語で読みたい', '英語版はある？', '英語で見られる？', '中国語に対応していますか？', '日本語以外でも読める？', '翻訳できる？'],
  print: ['印刷したい', '印刷できる？', 'このページを印刷する方法は？', 'PDFにしたい', 'プリントアウトしたい'],
  data: ['CSVはある？', 'データをダウンロードしたい', 'エクセルでほしい', 'APIはある？'],
  hello: ['こんにちは', 'おはようございます', 'はじめまして'],
  thanks: ['ありがとう', 'ありがとうございます！', 'わかりました', '助かりました', '助けてくれてありがとう', '教えてくれてありがとうございます', 'もういいです', '検索はもういいです', '説明はもういいよ', 'もう大丈夫です']
};

describe('このサイトのことの見分け', () => {
  it('聞き方ごとに、そのこととして読む', () => {
    for (const [kind, qs] of Object.entries(SITE)) for (const q of qs) expect(siteAsk(q), q).toBe(kind);
  });
  it('ほかのことばがあれば、読まない（制度・予算・動き・申請のことは、ほかの規則に）', () => {
    for (const q of [
      // 政党・設定・登録・使い方のことばがあっても、このサイトのことではない
      ...['この法案は与党寄りですか', '政党助成金はいくら？', '政党交付金って何', '中立的な調査ですか', '中立委員って何', '右肩上がりの予算は？', '左官の補助金は？', '誰が法案を確認するの？', '統計の数字が間違っていた問題は？'],
      ...['マイナンバーを登録した内容は誰が見られるの', '年金に登録した住所を変更したい', '住所を変更したい', '児童手当の振込先を変更したい', '家族が増えたら児童手当は変わる？', '収入が変わったら児童手当はどうなる？', '設定が変わった補助金は？'],
      ...['登録免許税はいくら？', '会社の登録は無料？', '登録無形文化財の予算は？', '保存食の補助金は？', 'スマホの使い方を教えてほしい', 'パソコンの使い方を教えて', '使い方が分からない高齢者向けの支援は？', 'パソコンは補助金で買える？', 'スマホで申請できる補助金は？', 'パソコンでも使える補助金は？', '設定した補助金はスマホで見られる？'],
      ...['アプリ開発の補助金は？', 'マイナポータルアプリの予算は？', 'スマホ', 'スマホの料金の動きは？', 'スマホの補助金は？', 'AI', 'AIは？', 'AIの予算は？', 'AIの補助金は？', 'AIについて教えて', '人工知能の動きは？'],
      ...['無料で使える制度は？', '高校の授業料は無料？', '給食費は無料？', '医療費が無料になる？', '授業料の無償化は？', 'お金がない', 'お金が必要', 'お金がいる', '電気料金は？'],
      ...['GビズIDの登録は？', '登録支援機関は？', '補助金の登録は必要？', '国がやっている補助金は？', '国がやっている子育て支援は？', '国の事業は？', '国が作った法律は？', '政府の動きは？', '公式の制度は？', '補助金の公式サイトは？'],
      ...['補助金の問い合わせ先は？', '児童手当の問い合わせ先は？', '意見を送りたい', '意見募集は？', '障害者のサポートは？', '要望の多い制度は？', '不正受給を見つけた'],
      ...['英語を学びたい', '英語教育の予算は？', '日本語教育の補助金は？', '印刷局の事業は？', '印刷業の補助金は？', 'データセンターの動きは？', 'オープンデータは？', '統計データは？', '文字・活字文化の予算は？', '明るい話題は？', '色覚の検査は？', '老眼鏡の補助金は？'],
      ...['広告を出したい', '広告に使える補助金は？', '持続化補助金を使って広告を出したい', '宣伝したい', 'テレビの買い替えの補助金は？', '家を買い替えたい', '車を買い替えたい', '移住したい', '引っ越したい'],
      ...['何が変わる？', '何が決まった？', '何がもらえる？', '何ができる補助金？', '補助金で何ができる？', 'これは何円？', '使える制度は？', 'どうやって申請する？', '説明して', '条件は？', '内訳は？', '本当に使える補助金は？', 'まだ？']
    ]) {
      expect(siteAsk(q), q).toBeNull();
    }
  });
  it('制度を1つ開いているとき、「問い合わせ先は？」「登録は必要？」「お金はかかる？」は、このサイトのことだと決めない', () => {
    for (const q of ['問い合わせ先は？', '連絡先を教えて', '電話番号は？', '登録は必要？', 'お金はかかりますか？', '無料？']) {
      expect(siteAsk(q, 'program'), q).toBeNull();
      expect(siteAsk(q), q).not.toBeNull();
    }
    for (const q of ['このサイトの問い合わせ先は？', 'ログインはどこ？', '会員登録は必要？', 'このサイトは無料？', 'アプリはある？', '使い方は？']) expect(siteAsk(q, 'program'), q).not.toBeNull();
  });
});

describe('このサイトのことの答え', () => {
  it('まちがいのことを聞かれたら、答え方を先に言う（この端末の中で答える作りと、AIのサーバーにつなぐ作り）。数字のことだけなら、もとの資料のこと', () => {
    const q = 'AIの答え、間違ってることもある?';
    expect(siteAnswer(q, null, null)!.text).toMatch(/^「AIに聞く」は、質問のことばを決まった規則で読むので、読みちがえることがあります。/);
    expect(siteAnswer(q, null, 'https://example.com')!.text).toMatch(/^「AIに聞く」の答えは、間違うことがあります。/);
    expect(ask('ここに載ってる数字って誰が確認してるの').text).toBe(SITE_FACTS.trust);
    expect(acts(ask('ここに載ってる数字って誰が確認してるの'))).toEqual([{ label: '「このサイトについて」を開く', run: { kind: 'view', view: 'about', arg: 'about-rules' } }]);
  });
  it('「中立ですか」：公式サイトではないこと、よしあしを書かないこと、並べ方の決め方のありか', () => {
    const a = ask('このサイトは中立ですか');
    expect(a.text).toBe(`${SITE_FACTS.official}${SITE_FACTS.sides}`);
    expect(acts(a).map(x => x.run)).toEqual([{ kind: 'view', view: 'about', arg: 'about-rules' }]);
  });
  it('入れたもののありか：マイページ・ウォッチ・申請の準備へ。設定の直し方：マイページへ（マイページにいるときは、ボタンを出さない）', () => {
    expect(acts(ask('前に保存したやつどこいった?')).map(x => x.run)).toEqual([{ kind: 'view', view: 'me' }, { kind: 'watch' }, { kind: 'view', view: 'apply' }]);
    expect(ask('設定を変えたい').text).toContain('「設定を変える」');
    expect(acts(ask('設定を変えたい')).map(x => x.run)).toEqual([{ kind: 'view', view: 'me' }]);
    const me = open('me', 'person');
    expect(ask('設定を変えたい', me).text).toBe(ask('設定を変えたい').text);
    expect(acts(ask('設定を変えたい', me))).toEqual([]);
    // 「住所が変わった」は、マイページを見ているときだけ、設定のこと
    expect(siteAsk('住所が変わった', null, true)).toBe('edit');
    expect(siteAsk('住所が変わった')).toBeNull();
  });
  it('どの聞き方にも、画面を動かさず、サーバーのAIと同じ事実（shared/siteFacts.ts）で答える', () => {
    for (const [kind, qs] of Object.entries(SITE))
      for (const q of qs) {
        const a = ask(q);
        expect(a.text, q).toBe(siteAnswer(q)!.text);
        expect(a.text, q).not.toContain('決まった規則では答えられません');
        expect(a.action, q).toBeUndefined();
        if (kind in SITE_FACTS) expect(a.text, q).toContain(SITE_FACTS[kind as keyof typeof SITE_FACTS]);
      }
  });
  it('「何ができるの？」：画面ごとに1行と、聞き方の例。例は、どれも答えられる質問', () => {
    const a = ask('何ができるの？');
    expect(a.text.split('\n').filter(l => l.startsWith('・'))).toHaveLength(6);
    const eg = [...a.text.split('\n').at(-1)!.matchAll(/「([^「」]+)」/g)].map(m => m[1]!);
    expect(eg.length).toBeGreaterThan(2);
    for (const q of [...eg, .../「([^「」]+)」/.exec(ask('こんにちは').text)!.slice(1)]) expect(ask(q).text, q).not.toMatch(/決まった規則では答えられません|見つかりませんでした/);
  });
  it('AIかどうかは、本当のことを言う（この端末の中で答える作りと、AIのサーバーにつなぐ作り）', () => {
    expect(siteAnswer('AIなの？', null, null)!.text).toMatch(/^いまの「AIに聞く」は、AIではなく/);
    expect(siteAnswer('AIなの？', null, 'https://example.com')!.text).toMatch(/^この答えは、AIではなく/);
  });
  it('「このサイトについて」のボタンの行き先は、ある節', () => {
    for (const qs of Object.values(SITE))
      for (const a of ask(qs[0]!).actions ?? []) if (a.run.kind === 'view' && a.run.view === 'about' && a.run.arg) expect(ABOUT_SECTIONS.map(s => s.id as string)).toContain(a.run.arg);
  });
});

describe('制度の提出先・手続き・問い合わせ先', () => {
  const HOW = ['はどこに申請する？', 'はどこで申請する？', 'の申請先は？', 'の申請方法は？', 'の提出先は？', 'の窓口はどこ？', 'の手続きは？', 'はどこに相談すればいい？', 'はどうすればもらえる？'];
  it('どの制度の名前でも、提出先を先に言い、「申請の準備」と公式ページを出す。受付が終わった回は、前の回の提出先', () => {
    for (const p of data.programs.filter(p => p.apply))
      for (const how of HOW) {
        const q = `${p.name}${how}`;
        const a = ask(q);
        expect(a.text, q).toContain(isOver(p, today) ? `前の回の提出先は、${p.apply!.where}でした。` : `${p.name}の提出先は、${p.apply!.where}です。${p.apply!.whereNote}`);
        expect(a.sources?.[0]?.url, q).toBe(p.link.url);
        if (!isOver(p, today)) {
          expect(a.action?.run, q).toEqual({ kind: 'apply', id: p.id });
          expect(new Set(a.sources!.map(l => l.url)), q).toEqual(new Set([p.link.url, p.apply!.url]));
        }
      }
  });
  it('提出先の無い制度は、制度の説明', () => {
    const none = data.programs.filter(p => !p.apply);
    expect(none.length).toBeGreaterThan(0);
    for (const p of none) expect(ask(`${p.name}の申請方法は？`).action?.run, p.name).toEqual({ kind: 'program', id: p.id });
  });
  it('ふだんの呼び方でも。日・額・条件を聞いていれば、制度の説明', () => {
    expect(ask('失業手当はどこで手続きする？').text).toContain(`の提出先は、${prog('kihon').apply!.where}です。`);
    expect(ask('子ども手当の申請先は？').text).toContain(`の提出先は、${prog('jidou').apply!.where}です。`);
    for (const q of ['児童手当の手続きはいつまで？', '児童手当の申請期限は？', '児童手当はどこでいくらもらえる？', '児童手当の申請の条件は？']) {
      expect(ask(q).text, q).toMatch(/^・?児童手当[は：]/);
      expect(ask(q).text, q).not.toContain('提出先は、');
    }
  });
  it('問い合わせ先：電話番号は載せていないことと担当を先に言う', () => {
    for (const p of data.programs) {
      const a = ask(`${p.name}の問い合わせ先は？`);
      expect(a.text, p.name).toContain(`問い合わせ先の電話番号などは、載せていません。公式ページで確かめてください（担当：${p.by}）。\n`);
      expect(a.sources?.[0]?.url, p.name).toBe(p.link.url);
    }
  });
  it('制度を開いたまま、名前を言わずに聞いても、その制度のこと。何も開いていなければ、1つに決めない', () => {
    for (const hash of ['find/jidou', 'apply/jidou'])
      for (const q of ['どこに申請する？', '申請先は？', '窓口はどこ？', '手続きは？', 'どうすればもらえる？', 'どこに行けばいい？', '問い合わせ先は？', 'どこに聞けばいい？']) {
        const a = ask(q, open(hash));
        expect(a.text, `${hash} ${q}`).toContain(`児童手当の提出先は、${prog('jidou').apply!.where}です。`);
        expect(a.text.startsWith('問い合わせ先の電話番号などは、載せていません。'), `${hash} ${q}`).toBe(/問い合わせ|聞け/.test(q));
      }
    for (const q of ['どこに申請する？', '申請先は？', '窓口はどこ？']) expect(ask(q).text, q).not.toContain('児童手当の提出先は');
  });
  it('「補助金の申請方法は？」：1つずつ聞く聞き方を先に。その例は、提出先と書類の答えになる', () => {
    for (const q of ['補助金の申請方法は？', '申請書はどこに送る？', '給付金の申請場所は？', '個人の制度の必要な書類は？']) {
      const t = ask(q).text;
      expect(t, q).toMatch(/^提出先とそろえる書類は、制度ごとにちがいます。/);
      const eg = /「(.+の必要な書類は？)」/.exec(t)![1]!;
      expect(ask(eg).text, eg).toMatch(/の提出先は、/);
      expect(acts(ask(eg)).length, eg).toBeGreaterThan(0);
    }
    expect(model.programs.length).toBeGreaterThan(20);
    for (const q of ['補助金の問い合わせ先は？', '補助金の相談窓口は？', '補助金の相談はどこにする？', '持続化補助金の相談先は？']) expect(ask(q).text, q).toMatch(/^問い合わせや相談の窓口は、制度ごとにちがいます。電話番号などは載せていない/);
  });
  it('申請書の用紙を聞かれたら、このサイトには無いと先に言う。どこに出すかを聞かれたときは、言わない', () => {
    for (const q of ['児童手当の申請書はどこでもらえる？', '児童手当の申請書をダウンロードしたい', '児童手当の申請書はどこにある？', '児童手当の申込書がほしい']) expect(ask(q).text, q).toMatch(/^申請書の用紙は、このサイトにはありません。公式ページか窓口で確かめてください。\n児童手当の提出先は、/);
    for (const q of ['児童手当の申請書はどこに送る？', '児童手当の申請書はどこに出す？', '児童手当の申請書は？']) expect(ask(q).text, q).toMatch(/^児童手当の提出先は、/);
  });
  it('手続きや窓口を聞かれて、答えを持っていないとき：何も見つからないことばを、さがすボタンに入れない', () => {
    const word = (q: string): string[] => acts(ask(q)).flatMap(a => (a.run.kind === 'search' ? [a.run.query] : []));
    expect(word('特許の手続きは？')).toEqual(['特許']);
    expect(word('マイナンバーカードの窓口は？')).toEqual(['マイナンバーカード']);
  });
  it('だれが使うかを先に言っても、その名前の制度のこと。予算の名前は、予算のこと', () => {
    for (const p of data.programs) for (const who of ['中小企業の', 'NPOの', '事業者向けの', '個人の', '自治体が使える']) expect(ask(`${who}${p.name}は？`).text, `${who}${p.name}`).toContain(p.name);
    expect(ask('NPO向けの休眠預金は？').action?.run).toEqual({ kind: 'program', id: 'kyumin' });
    expect(ask('中小企業の業務改善助成金は？').action?.run).toEqual({ kind: 'program', id: 'gyomu' });
    expect(ask('自治体向けの交付金は？').action?.run).toEqual({ kind: 'flow', id: 'i-grant', drill: false });
  });
});

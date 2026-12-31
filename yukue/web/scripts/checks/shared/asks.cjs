/*
 * 「AIに聞く」の質問の例（src/chat/screen.ts）に、かんたん応答が返すはずの答え。chat.examples が使う。
 * 文に入るはずの名前と数は、データのファイルから作る（画面の関数は使わず、決まりを別に書く。お金は shared/flow.cjs の factsOf）。
 */
const { factsOf } = require('./flow.cjs');
const { listedGrants, progRules, yenText, staleAt, jst } = require('../../lib/kit.cjs');
/** 日付の書き方の決まり（docs/dates.md）を、確かめの側で別に書いたもの */
const forms = require('../../date-forms.cjs');

const flat = s => s.replace(/[\s\u200b]+/g, '');
const enc = id => encodeURIComponent(id);

/** 立場で聞く例のことばと、その立場 */
const AUD_ASK = [
  [/^子育て世帯が使える制度は？$/, 'family'],
  [/^中小企業が申請できる補助金は？$/, 'biz'],
  [/^NPOが使える助成は？$/, 'npo']
];

/** 答えの中の「・」の行 */
const rows = t => t.split('\n').filter(l => l.startsWith('・')).map(l => l.slice(1));

/**
 * 例ごとの答えの決まり。返すのは { has：文に入るはずのことば, to：開くはずの画面（アドレス）, more：残りの確かめ（だめなら、わけの文。よければ ''） }。
 * place は { hash：画面のアドレス, kind：設定の立場（無ければ空）, matter：いま見ている案件, program：いま見ている制度, project・payee：いま見ている事業・支出先 }。知らない例なら null（例が増えたら、ここに足す）
 */
function answersOf({ data, today, visible }) {
  const F = factsOf(data.budget);
  const { use, src } = data.budget;
  const matters = data.matters ? data.matters.items : [];
  const { isOverP, isCutPastP, actByP } = progRules(today);
  const bySize = xs => [...xs].sort((a, b) => F.okuOf(b) - F.okuOf(a));
  const share = oku => `${((oku / F.totalOku) * 100).toFixed(1)}%`;
  const fromUse = u => {
    const [a, b] = bySize(F.partsOf(u));
    const change = F.changeOf(u);
    return {
      has: [`${u.long || u.name}は${F.official(u)}で、国の予算の${share(F.okuOf(u))}`, `人口1人あたりにすると${F.perHead(u)}`, ...(change ? [change.amount.replace(/^[+−]/, '')] : []), ...(a && b ? [`${a.name}（${F.official(a)}）と${b.name}（${F.official(b)}）`] : [])],
      fig: bySize(F.partsOf(u)).map(i => i.name + F.official(i)),
      to: `#flow/${enc(u.id)}`
    };
  };
  /** 「・」の行が、どれもその条件の動きか。動きが新しい順に並ぶ */
  const newsRows = (t, list, to) => {
    const got = rows(t);
    const hit = got.map(r => list.find(u => r.includes(u.title) && r.startsWith(forms.dayText(u.date, today))));
    if (got.length !== Math.min(4, list.length) || !got.length) return `行は ${got.length}（あてはまる動きは ${list.length}）`;
    if (hit.some(u => !u)) return `条件に合わない行：${got[hit.findIndex(u => !u)]}`;
    const newest = list.reduce((m, u) => (u.date > m ? u.date : m), '');
    return hit[0].date === newest && hit.every((u, i) => !i || hit[i - 1].date >= u.date) ? '' : `新しい順でない：${hit.map(u => u.date)}（いちばん新しいのは ${newest}）`;
  };
  /** 事業のシートにある、府省から直接の支払い先（同じ相手は足して、額の大きい順） */
  const paidBy = sheet => {
    const sums = new Map();
    for (const x of sheet ? sheet.payees : []) if (x.direct) sums.set(x.name, (sums.get(x.name) || 0) + (x.amount || 0));
    return [...sums].sort((x, y) => y[1] - x[1]);
  };
  /** 受付中の補助金の数の文。集めたのが前なら（7日を過ぎた）、いつまでに集めた分の数かも言う */
  const grantsSaid = () => {
    const n = listedGrants(data, today).length;
    const old = staleAt(data.jgrants.generatedAt, today);
    return old ? `${old.day}までに集めた補助金（Jグランツ）のうち、いま受付中は${n}件です` : `受付中の補助金（Jグランツ）は${n}件`;
  };
  const useNamed = name => use.find(u => u.name === name || u.long === name || name.startsWith(u.name));

  return function answer(q, place = {}) {
    let m;
    // 1つの事業・1つの支出先を開いているとき：そのデータのとおりに答え、画面は動かさない
    const here = { to: `#${place.hash}`, stays: true };
    if (place.project) {
      const p = place.project;
      const office = (data.rs.ministries.find(x => x.id === p.m) || {}).name || '';
      const year = forms.fyLabel(data.rs.sheetYear);
      if (q === 'この事業は何をしているの？') return { ...here, has: [`「${p.n}」は、${office}`, ...(data.rsFirst ? [flat(data.rsFirst.purpose).slice(0, 30)] : [])] };
      if (q === '予算はいくら？') return { ...here, has: [`「${p.n}」の予算と、使ったお金は、次のとおりです`, `${year}の当初予算：${yenText(p.b)}`, ...(p.e == null ? [] : [yenText(p.e)]), ...(p.q == null ? [] : [`の要求：${yenText(p.q)}`])] };
      if (q === 'どこに支払っている？') return { ...here, has: ['支出額の大きい順', ...paidBy(data.rsFirst).slice(0, 3).map(([name, v]) => `${name}：${yenText(v)}`)] };
    }
    if (place.payee) {
      const c = place.payee;
      const works = c.p.slice(0, 5).map(id => (data.rs.projects.find(x => x.id === id) || {}).n);
      if (q === 'いくら受け取った？') return { ...here, has: [`「${c.n}」への支出額として、国の事業のシートに書かれた額の合計は、${yenText(c.a)}です`, `シートには${c.k}回`] };
      if (q === '何の事業で受け取った？') return { ...here, has: works, more: t => (rows(t).length === works.length && rows(t).every((r, i) => flat(r).startsWith(flat(works[i]))) ? '' : `行：${rows(t)}`) };
    }
    if (q === 'いちばん大きい支出は？') {
      const s = bySize(use);
      const top3 = s.slice(0, 3).reduce((n, u) => n + F.okuOf(u), 0);
      return { has: [`いちばん大きいのは${s[0].name}の${F.official(s[0])}で、全体の${share(F.okuOf(s[0]))}`, `${s[1].name}（${F.official(s[1])}）、${s[2].name}（${F.official(s[2])}）`, share(top3)], fig: s.map(u => u.name + F.official(u)), to: `#flow/${enc(s[0].id)}` };
    }
    if (/^税収はどこから/.test(q)) {
      const s = bySize(src);
      const tax = F.totalOku - src.filter(x => !x.tax).reduce((n, x) => n + F.okuOf(x), 0);
      return { has: [`税収は${F.official({ v: tax / 1e4 })}（${share(tax)}）`, ...s.map(x => `${x.short || x.name}（${F.official(x)}）`)], fig: s.map(x => x.name + F.official(x)), to: '#flow' };
    }
    if (q === '国の借金の返済にいくら使っている？') return fromUse(use.find(u => u.id === 'debt'));
    if ((m = /^(.+?)費?(?:は何に使われているの？|の内訳を見せて)$/.exec(q)) && useNamed(m[1])) return fromUse(useNamed(m[1]));
    if ((m = /^(.+)は全体のどれくらい？$/.exec(q)) && src.some(x => x.name === m[1])) {
      const s = src.find(x => x.name === m[1]);
      return { has: [`${s.name}は${F.official(s)}で、国の予算の財源の${share(F.okuOf(s))}`, F.changeOf(s) ? F.changeOf(s).amount.replace(/^[+−]/, '') : ''], to: `#flow/${enc(s.id)}` };
    }
    if ((m = /^(.+)に関係する(?:最近の)?動きは？$/.exec(q))) {
      const u = useNamed(m[1]);
      return { has: [`${m[1]}に関係する動きです`], more: t => newsRows(t, visible.filter(x => x.theme === u.theme)), to: `#updates/theme=${u.theme}` };
    }
    if (/成立した法律は？$/.test(q)) {
      // 法律のできた、いちばん新しい国会の分：何本できたかと、おもなもの5つ（残りが1つなら6つ）が、何から何に変わるか。中身がまだ書かれていない法律は、題だけ。
      // 画面は動かさず、その行を開くボタンと、「政策の動き」を開くボタンを付ける
      const no = x => Number((/^gian:[a-z]+-(\d+)-\d+$/.exec(x.id) || [])[1]) || 0;
      const done = matters.filter(x => no(x) && x.steps.includes('成立') && x.cur >= x.steps.indexOf('成立'));
      const laws = done.filter(x => no(x) === Math.max(...done.map(no)));
      const ups = laws.map(x => [x.id, ...x.updateIds].map(id => visible.find(u => u.id === id)).filter(Boolean));
      const says = ups.flatMap(us => (us.find(u => u.changes && u.changes.length) || {}).changes || []);
      if (says.length) {
        const named = ups.flatMap((us, i) => [laws[i].title, ...us.map(u => u.title)]);
        const right = r => named.includes(r) || says.some(c => r.startsWith(`${c.name}：`) && r.includes(c.to) && (!c.from || r.includes(c.from)));
        return {
          ...here,
          has: [`${laws.length}本`],
          more: t => {
            const got = rows(t);
            const odd = got.find(r => !right(r));
            return odd ? `データに無い行：${odd}` : got.length < Math.min(5, says.length) || got.length > 6 ? `行は ${got.length}（変わることは ${says.length}）` : '';
          }
        };
      }
      // どの法律の中身（何が変わるか）も、まだ書かれていなければ：成立・公布された動きを、新しい順に。
      // 税の法律（種類は「税」）も、成立まで進んでいれば並ぶ。はじめの4件に税の法律があれば、開く一覧は種類を絞らない
      const passed = visible.filter(x => (x.type === 'law' || x.type === 'tax') && x.stage && /成立|公布|施行/.test(`${x.stage.label}${x.stage.steps[x.stage.index]}`));
      return { has: ['成立・公布された法律'], more: t => newsRows(t, passed), to: passed.slice(0, 4).some(x => x.type === 'tax') ? '#updates' : '#updates/type=law' };
    }
    if (/大きな動きをまとめて教えて$/.test(q)) {
      // 動きを集めた日より後に、人が確かめて書いた大きな動き（重要度60から。締切のあるものは別）が入っていれば、大事な順に5件まで。無ければ、まとめの3件
      const from = jst(data.updates.generatedAt).ymd;
      const since = visible.filter(x => x.sourceId === 'curated' && !x.deadline && x.importance >= 60 && x.date > from).sort((a, b) => b.importance - a.importance || (a.date < b.date ? 1 : -1)).slice(0, 5);
      if (since.length) return { has: ['とくに大きなものは次の', ...since.map(x => x.title)], more: t => (rows(t).length === since.length ? '' : `行は ${rows(t).length}`), to: '#updates' };
      const items = data.briefing ? data.briefing.items.filter(i => visible.some(u => u.id === i.id)) : [];
      return { has: items.slice(0, 3).map(i => i.text), more: t => (rows(t).length >= 1 && rows(t).length <= 3 && (!items.length || rows(t).length === Math.min(3, items.length)) ? '' : `行は ${rows(t).length}`), to: '#updates' };
    }
    if (q === '仕事を辞めたら、もらえるお金は？') {
      // 暮らしの状況：データの「どんなとき」（scene）が、仕事をやめた人のものの制度を、続けて答える（受付が終わったものは、すすめない）。
      // どれを開くかは読む人がえらぶので、いまの画面は動かさず、制度ごとのボタンを付ける
      const now = data.programs.filter(p => /仕事をやめ|失業/.test(p.scene || '') && !isOverP(p));
      return {
        has: now.map(p => p.name),
        more: t => (rows(t).length > 1 && rows(t).every(r => now.some(p => r.startsWith(p.name))) ? '' : `行：${rows(t)}`),
        to: `#${place.hash}`,
        stays: true
      };
    }
    const aud = AUD_ASK.find(([re]) => re.test(q));
    // 設定の立場と同じ立場を聞かれたら、設定とくらべた答え（私に合う制度と同じ）
    if (aud && !(place.kind === aud[1] || (aud[1] === 'family' && place.kind === 'person'))) {
      const list = data.programs.filter(p => p.aud.includes(aud[1]));
      const closed = list.filter(p => p.status === 'closed').length;
      const past = list.filter(p => p.status !== 'closed' && isOverP(p)).length;
      return {
        has: [`対象の制度は${list.length}件です`, ...(past ? [`締切を過ぎました ${past}件`] : []), ...(closed ? [`受付終了 ${closed}件`] : []), ...(aud[1] === 'family' ? [] : [grantsSaid()])],
        more: t => {
          const odd = rows(t).find(r => !list.some(p => r.startsWith(p.name)));
          return rows(t).length !== Math.min(5, list.length) ? `行は ${rows(t).length}` : odd ? `その立場の制度でない行：${odd}` : '';
        },
        to: '#find',
        page: { sel: '#v-find .fd-all-n, #v-find', programs: list.length }
      };
    }
    if (aud || q === '私に合う制度は？') {
      if (!place.kind) return { has: ['まだ設定がありません', 'マイページ'], to: '#me' };
      return { has: ['いまの設定', 'とくらべた結果は、'], fit: true, to: '#find' };
    }
    if (q === '入れた情報は何に使われるの？') return { has: ['このブラウザーの中にだけ保存', '合う制度の判定', 'そろえる書類の一覧', '補助金の地域の絞り込み', 'ウォッチの待ち受け'], to: place.about ? '#about' : '#me' };
    if ((m = /^「(.+)」は、その後どうなった？$/.exec(q)) || q === 'この件は、その後どうなった？') {
      const x = m ? matters.find(y => y.title === m[1]) : place.matter;
      const last = [...x.events].filter(e => e.date <= today).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
      return {
        has: [`「${x.title}」は、いま「`, ...(last ? [`${forms.dayText(last.date, today)}${last.text}`] : []), ...(x.open || []).slice(0, 3).map(o => o.q)],
        to: null,
        about: x
      };
    }
    if ((m = /^(.+)が決まったら教えて$/.exec(q)) && place.matter) return { has: ['ウォッチに足しました', `「${place.matter.title}」`, (place.matter.open || []).find(o => o.by !== 'ai').q], to: `#watch/${enc(place.matter.id)}`, about: place.matter };
    if ((m = /^(.+)が出たら教えて$/.exec(q))) return { has: ['待ち受けに足しました', `「${m[1]}」`], waits: true, to: '#watch' };
    if (q === '締切が近いものは？') {
      // 何もウォッチしていなければ、人が確かめた制度と、受付中の補助金（Jグランツ。同じ公募の制度があるものは、制度のほうだけ）を、動く日の近い順に5件まで
      const open = data.programs.filter(p => p.status === 'open' && p.deadline);
      const called = id => open.some(p => [p.link, ...(p.sources || [])].some(l => l && (l.url || '').includes(`/subsidy/${id}`)));
      const list = [
        ...open.filter(p => !isOverP(p) && !isCutPastP(p)).map(p => ({ name: p.name, day: actByP(p) })),
        ...listedGrants(data, today).filter(g => g.end && !called(g.id)).map(g => ({ name: g.title, day: g.end }))
      ];
      return {
        has: [`締切のある補助金は、${list.length}件`],
        more: t => {
          const got = rows(t).map(r => list.find(x => r.startsWith(x.name)));
          const least = list.map(x => x.day).sort();
          return got.length === Math.min(5, list.length) && got.every(Boolean) && got.every((x, i) => x.day === least[i]) ? '' : `締切の近い順でない：${rows(t).slice(0, 5)}`;
        },
        to: '#find'
      };
    }
    if ((m = /^「(.+)」の申請で気をつけることは？$/.exec(q)) && place.program) {
      const p = place.program;
      return {
        // 受付が終わった回：前の回の提出先だけ。申請の準備をすすめず、「この制度を開く」はボタンだけ（いま開いている申請の準備の画面を、動かさない）
        has: isOverP(p) ? [`前の回の提出先は、${p.apply.where}でした`] : [`${p.name}の提出先は、${p.apply.where}です`, ...p.apply.needs.map(n => n.name)],
        to: `#apply/${enc(p.id)}`,
        stays: isOverP(p)
      };
    }
    return null;
  };
}

/** 「見つからない」「答えられない」と言う文（例の答えには、出てはいけない） */
const NOTHING = /見つかりません|見つけられません|お答えできません|このサイトのデータにはありません|分かりませんでした|読み込めません|まだ読み込んでいる/;

module.exports = { answersOf, NOTHING, flat };

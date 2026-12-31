/*
 * 確かめに要る項目が、その日のデータに無いときに、確かめのために作る項目（作った場合）。画面の確かめ（scripts/browser-check*.cjs）の共通の部品。
 *
 * 画面の確かめは、時計をデータの日に合わせ、そのデータの中から、ある種類の項目（受付中で下書きのある制度・閣議で配った資料・
 * 制度の手順の期限を過ぎた補助金など）をさがして確かめる。集めた日によっては、その種類の項目が1つも無い（たとえば、下書きのある制度が
 * どれも受付を終えた日）。そのときに確かめを飛ばすと、画面がこわれても、データの日しだいで気づかない。そこで：
 *   ・データにあれば、それを使う（実物を見る）
 *   ・無ければ、同じ種類の実際の項目を1つ写し（無ければ、データの決まり yukue/shared/types.ts が許すいちばん小さな項目を手で書き）、
 *     その確かめに要るところ（データの日を基にした日付・状態・出来事の1つ）だけを変えて作る。作った項目は、その確かめの
 *     ブラウザーの文脈の中だけで答える（context.route。yukue/data には書かない）。確かめることは、実物のときと同じ
 *   ・作った項目は、id のはじめを「syn:」（Jグランツの番号は英数字だけなので「syn」）に、題のはじめを「確かめ用：」にして、
 *     実物と取りちがえないようにする
 *   ・どちらで見たかを、確かめごとに1行で言い（ran）、終わりにまとめる（report）
 * Playwright は、呼ぶスクリプトが require したものを、そのまま使う（ここでは require しない。依存は増やさない）。
 */
const fs = require('fs');
const path = require('path');

/**
 * YUKUE_CASES=built：データにあっても、どの確かめも作った場合で見る（作った場合が、実物と同じ確かめを通るか・
 * 画面をこわしたときに落ちるかを、どの日のデータでも見るため。ふだんは使わない）
 */
const FORCE = process.env.YUKUE_CASES === 'built';
/** 実データの項目（無ければ null）。YUKUE_CASES=built なら、いつも無いことにする */
const real = x => (FORCE ? null : x);
/** 実データの項目の並び。YUKUE_CASES=built なら、いつも空 */
const reals = xs => (FORCE ? [] : xs);

/** 作った項目の id のはじめ */
const SYN = 'syn:';
/** 作った項目の題のはじめ */
const MARK = '確かめ用：';

const DAY_MS = 86400000;
/** YYYY-MM-DD に n 日足す */
const addDays = (ymd, n) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * DAY_MS).toISOString().slice(0, 10);
/** 「12月8日」 */
const md = ymd => `${Number(ymd.slice(5, 7))}月${Number(ymd.slice(8, 10))}日`;
const copy = x => JSON.parse(JSON.stringify(x));
const isSyn = item => !!item && typeof item.id === 'string' && /^syn/.test(item.id);
/** 「2027年1月17日」（データの statusText の書き方。人が書いた制度の文と同じで、年から書き、曜日は付けない） */
const fullJa = ymd => `${Number(ymd.slice(0, 4))}年${md(ymd)}`;

/**
 * 受付中にした制度の、受付の状態の文（statusText）を、作った締切と手順の期限から書き直す。写したもとの文は、もとの回の締切や
 * 受付の終わりを言うので（「受付中 ・ 2026年12月15日 17時まで」「第4回の受付は…終わりました」）、そのままでは、作った締切の札と
 * 食い違う（画面の lib/find.ts の statusLine は、締切の前の受付中の制度に、この文を出す）。形は実際のデータと同じ
 * （「受付中 ・ 2027年1月17日 17時まで（…は2027年1月3日まで）」）。締切の時刻は、もとの文にあれば写す（画面の deadlineTime が、この文から読む）
 */
function openStatus(item, src) {
  const t = /(\d{1,2})時(?:(\d{1,2})分)?\s*まで/.exec((src && src.statusText) || '');
  const time = t ? ` ${t[1]}時${t[2] ? `${t[2]}分` : ''}` : '';
  const cut = [...(item.cutoffs || [])].sort((a, b) => (a.date < b.date ? -1 : 1))[0];
  item.statusText = item.deadline ? `受付中 ・ ${fullJa(item.deadline)}${time}まで${cut ? `（${cut.what}は${fullJa(cut.date)}まで）` : ''}` : '受付中';
  return item;
}

/**
 * 作った締切に使う日：from から先で、どの補助金の締切・動きの締切・制度の締切とも重ならない最初の日
 * （同じ日の締切は「同じ回」として結ばれる：画面の lib/updates.ts の sameRound。作った項目が、実物の公募と結ばれないように）
 */
function freeDay(data, from) {
  const used = new Set([
    ...((data.jgrants && data.jgrants.items) || []).map(g => g.end),
    ...((data.updates && data.updates.items) || []).map(u => u.deadline),
    ...(data.programs || []).map(p => p.deadline)
  ]);
  let d = from;
  while (used.has(d)) d = addDays(d, 1);
  return d;
}

/* ---------- 作る項目 ---------- */

/** データに下書きのある制度が1つも無いときの、いちばん小さな制度（yukue/shared/types.ts の Program と ProgramApply） */
const BARE_DRAFT_PROGRAM = {
  id: 'draft',
  name: '下書きのある制度',
  kind: '補助金',
  aud: ['biz'],
  theme: 'industry',
  amt: '',
  amtNote: '',
  who: '',
  by: '',
  status: 'open',
  statusText: '受付中',
  link: { name: '公式ページ', url: 'https://www.example.go.jp/' },
  apply: {
    where: '公式の窓口',
    whereNote: '',
    url: 'https://www.example.go.jp/apply',
    // そろえるものは2つ（ほかのタブの確かめが、はじめの印と下の端の印の2つを押すため）
    needs: [{ id: 'n1', name: '申請書', note: '' }, { id: 'n2', name: '事業計画書', note: '' }],
    draft: { q1: 'どんな事業をしていますか', q1ph: '', q2: '何に使いますか', q2ph: '', parts: [{ id: 'p1', name: '事業の内容' }] }
  }
};

/**
 * 受付中で下書きのある制度（申請の準備の4つの段階・保存できないとき・ほかのタブで使う）。
 * 下書きのある実際の制度を写し、受付中にして、締切をデータの日の30日あと（から、ほかの締切と重ならない日）に、
 * 先に済ませる手順の期限があれば、その14日あとにする。返すもの：{ item, files（data/ からの道 → 中身）, why }
 */
function openDraftProgram(data, today) {
  const src = data.programs.find(p => p.apply && p.apply.draft) || BARE_DRAFT_PROGRAM;
  const item = copy(src);
  item.id = SYN + src.id;
  item.name = MARK + src.name;
  item.status = 'open';
  item.deadline = freeDay(data, addDays(today, 30));
  if (item.cutoffs && item.cutoffs.length) item.cutoffs = item.cutoffs.map(c => ({ ...c, date: addDays(today, 14) }));
  openStatus(item, src);
  return { item, from: src.id, files: { 'programs/curated.json': [...data.programs, item] } };
}

/** データに閣議の案件が1つも無いときの、いちばん小さな動き（yukue/shared/types.ts の UpdateItem） */
const BARE_KAKUGI = {
  id: 'kakugi:item',
  date: '',
  type: 'system',
  theme: 'other',
  title: '閣議の案件',
  summary: '',
  ministry: '内閣官房',
  links: [{ name: '首相官邸 閣議案件', url: 'https://www.kantei.go.jp/' }],
  sourceId: 'kakugi',
  firstSeen: '',
  importance: 15,
  enriched: 'rules'
};

/**
 * 閣議で配っただけの資料（首相官邸の閣議案件のページの「配布」の欄。定型の扱いで、収集では7日で一覧から外れる）。
 * 閣議の実際の案件を写し、収集システムがその欄の案件に付けるもの（説明「N月N日の閣議で、資料として配布されました。」・欄「配布」・
 * 定型の印。段階・印・要点は無い）にする。日付はデータの日
 */
function cabinetHandout(data, today) {
  const src = data.updates.items.find(u => u.sourceId === 'kakugi' && u.section) || data.updates.items.find(u => u.sourceId === 'kakugi') || BARE_KAKUGI;
  const item = copy(src);
  for (const k of ['stage', 'mark', 'qa', 'deadline', 'amount', 'docs', 'docsChecked', 'points', 'pointsChecked', 'originalTitle', 'enrichChecked']) delete item[k];
  Object.assign(item, {
    id: SYN + 'kakugi:handout',
    date: today,
    type: 'system',
    title: MARK + src.title,
    summary: `${md(today)}の閣議で、資料として配布されました。`,
    section: '配布',
    noise: true,
    importance: 15,
    enriched: 'rules',
    firstSeen: `${today}T00:00:00.000Z`
  });
  return { item, from: src.id, files: { 'updates/latest.json': { ...data.updates, items: [...data.updates.items, item] } } };
}

/** 動きを写して、id と題に印を付ける（段階など、確かめに要るところは呼ぶ側で変える） */
function markUpdate(src, tag) {
  const item = copy(src);
  Object.assign(item, { id: SYN + (tag ? tag + ':' : '') + src.id, title: MARK + src.title });
  return item;
}

/** 動きを足した updates/latest.json */
const withUpdates = (data, ...items) => ({ 'updates/latest.json': { ...data.updates, items: [...data.updates.items, ...items] } });

/** 段階の無い制度の発表（ふだん外す発表でない、発表元のある制度の発表を写し、段階と要点を除く。要点の無いものがあれば、それを写す） */
function bareSystem(data) {
  const ok = u => !u.noise && u.type === 'system' && u.ministry && u.links.some(l => l.url.startsWith('https://'));
  const src = data.updates.items.find(u => ok(u) && !u.qa) || data.updates.items.find(ok);
  if (!src) return null;
  const item = markUpdate(src, 'bare');
  delete item.stage;
  delete item.qa;
  return { item, from: src.id, files: withUpdates(data, item) };
}

/**
 * 閣議で決めた制度の案件（説明「N月N日の閣議で決定されました。」と、収集システムが閣議決定に付ける段階）。閣議の実際の案件を写す。
 * 決めた案件があれば、その段階と説明のまま。無ければ、閣議の案件の説明と段階を、その形にする（日付は案件の日）
 */
function decidedKakugi(data) {
  const DECIDED = /^\d+月\d+日の閣議で(決定|了解)されました。/;
  // 題に「」の無いものから写す（題に「」のある閣議の案件は、別の確かめ：quotedKakugi）
  const plain = u => u.sourceId === 'kakugi' && u.type === 'system' && !/[「」]/.test(u.title);
  const done = data.updates.items.find(u => plain(u) && DECIDED.test(u.summary || '') && u.stage && !/^(検討|意見募集)/.test(u.stage.label));
  const src = done || data.updates.items.find(plain) || { ...BARE_KAKUGI, date: data.updates.generatedAt.slice(0, 10) };
  const item = markUpdate(src, 'decided');
  delete item.noise;
  delete item.section;
  if (!done) Object.assign(item, { summary: `${md(item.date)}の閣議で決定されました。`, stage: { steps: ['検討', '意見募集', '決定', '開始'], index: 2, label: '閣議決定' } });
  return { item, from: src.id, files: withUpdates(data, item) };
}

/** 手順の期限のある制度が無いときに、作った期限に書く「何をするか」 */
const CUT_WHAT = '先に済ませる手順';
/** 写すもとの、手順の期限のある制度（無ければ、締切のある制度。それも無ければ、いちばん小さな制度） */
const cutoffSource = data => data.programs.find(p => !isSyn(p) && p.cutoffs && p.cutoffs.length) || data.programs.find(p => !isSyn(p) && p.deadline) || BARE_DRAFT_PROGRAM;
/** 写すもとの制度の、はじめの手順の期限の「何をするか」（無ければ CUT_WHAT） */
const cutWhat = src => (src.cutoffs && src.cutoffs[0] && src.cutoffs[0].what) || CUT_WHAT;

/**
 * 同じ公募の制度に、締切より前の手順の期限がある、公募中の動き（政策の動きの行の「…まで（あと…日）」「依頼済みの人だけ」）。
 * 公募中の実際の動き（Jグランツ）と、手順の期限のある実際の制度（無ければ、締切のある実際の制度に、期限を1つ書き足したもの）を写す。
 * 動きのJグランツのページは作った番号に、制度の公式のページもそれに、
 * 締切はどちらもデータの日の30日あと（から、ほかの締切と重ならない日）、手順の期限は14日あと。動きの題は、制度の名前
 * （1つのことばで、動きの行と制度の行の両方に当たるように）。themes は、動きの分野に使える分野（下を見よ）
 */
function callWithCutoff(data, today, themes) {
  const isCall = u => !u.noise && u.deadline && u.stage && (u.stage.steps[u.stage.index] === '公募中' || u.stage.label === '公募中');
  const srcU = data.updates.items.find(u => isCall(u) && u.links.some(l => /jgrants-portal\.go\.jp\/subsidy\//.test(l.url))) || data.updates.items.find(isCall);
  const srcP = cutoffSource(data);
  if (!srcU) return null;
  const end = freeDay(data, addDays(today, 30));
  const page = `https://www.jgrants-portal.go.jp/subsidy/syn${String(srcU.id).replace(/[^A-Za-z0-9]/g, '')}`;
  const program = copy(srcP);
  Object.assign(program, { id: SYN + srcP.id + '-call', name: MARK + srcP.name, status: 'open', deadline: end, link: { name: (srcP.link && srcP.link.name) || 'Jグランツ', url: page }, cutoffs: [{ date: addDays(today, 14), what: cutWhat(srcP) }] });
  delete program.sources;
  openStatus(program, srcP);
  const item = markUpdate(srcU, 'call');
  Object.assign(item, { title: program.name, deadline: end, links: [{ name: 'Jグランツ', url: page }] });
  // themes（お金の流れに使いみちのある分野）を渡せば、動きの分野がそのどれでもないときだけ、その1つめにする（関連する動きに出るように）
  if (themes && themes.length && !themes.includes(item.theme)) item.theme = themes[0];
  return { item, program, from: `${srcU.id}・${srcP.id}`, files: { ...withUpdates(data, item), 'programs/curated.json': [...data.programs, program] } };
}

/**
 * 題に「」の入った閣議の案件（かんたん応答で、題を「」でくくって聞く）。閣議の実際の案件を写し、題に「」のあるものがあれば、その題のまま、
 * 無ければ、もとの題を「」でくくる
 */
function quotedKakugi(data) {
  const kakugi = data.updates.items.filter(u => u.sourceId === 'kakugi' && u.type === 'system');
  const src = kakugi.find(u => /「[^」]*」/.test(u.title)) || kakugi[0] || { ...BARE_KAKUGI, date: data.updates.generatedAt.slice(0, 10) };
  const item = markUpdate(src, 'quoted');
  delete item.noise;
  delete item.section;
  if (!/「[^」]*」/.test(src.title)) item.title = `${MARK}「${src.title}」`;
  return { item, from: src.id, files: withUpdates(data, item) };
}

/**
 * 締切のある動き。締切のある実際の動き（ふだん外す発表でないもの。無ければ、ほかの動き）を写し、締切をデータの日の days 日あと
 * （先なら、ほかの締切と重ならない日。前に倒すときは、そのまま）にする
 */
function deadlineUpdate(data, today, days) {
  const ok = u => !u.noise && u.links.some(l => l.url.startsWith('https://'));
  const src = data.updates.items.find(u => ok(u) && u.deadline) || data.updates.items.find(ok);
  if (!src) return null;
  const item = markUpdate(src, days >= 0 ? 'due' : 'past');
  item.deadline = days >= 0 ? freeDay(data, addDays(today, days)) : addDays(today, days);
  return { item, from: src.id, files: withUpdates(data, item) };
}

/** 同じことばに当たる動き n 件（実際の動きを写し、題を「確かめ用：」で始める。「確かめ用」でさがすと、それだけが当たる） */
function manyUpdates(data, n) {
  const srcs = data.updates.items.filter(u => !u.noise).slice(0, n);
  const items = srcs.map((u, i) => markUpdate(u, 'many' + i));
  return { item: items[0], items, from: srcs.map(u => u.id).join('・'), files: withUpdates(data, ...items) };
}

/**
 * 定例の発表しか届いていない情報源（このサイトについての、情報源ごとの記録の行）。取れた実際の情報源（手で取り込むものでも、
 * 定例の発表だけと登録したものでもない）を写して1つ足し、その情報源の項目として、記録の開始の日（日本時間）の定例の発表を1件足す。
 * item は足した情報源
 */
function routineSource(data, jstDay) {
  const runDay = jstDay(data.run.startedAt);
  const srcS = data.run.sources.find(s => s.ok && s.refresh !== 'manual' && !s.routine) || data.run.sources[0];
  const source = { ...copy(srcS), id: SYN + 'routine', name: MARK + srcS.name, ok: true, fetched: 1, added: 0, failures: 0 };
  delete source.error;
  delete source.unchanged;
  delete source.routine;
  delete source.refresh;
  const srcU = data.updates.items.find(u => u.noise && u.sourceId !== 'curated') || data.updates.items.find(u => u.sourceId !== 'curated');
  const update = copy(srcU);
  for (const k of ['stage', 'qa', 'deadline', 'docs', 'points']) delete update[k];
  Object.assign(update, { id: SYN + 'routine:1', sourceId: source.id, date: runDay, title: MARK + srcU.title, noise: true, firstSeen: data.run.startedAt });
  return {
    item: source,
    from: srcS.id,
    files: {
      'runs/latest.json': { ...data.run, sources: [...data.run.sources, source] },
      'updates/latest.json': { ...data.updates, items: [...data.updates.items, update] }
    }
  };
}

/**
 * 受付中の補助金（Jグランツ）。実際の補助金（採択のあとの手続きでないもの。pick に合うものがあれば、そのうちから。k があれば、そのうち k 番め）を写し、受付の始まりをデータの日の20日前、
 * 締切を30日あと（から、ほかの締切と重ならない日）にする。id は英数字だけ（Jグランツの番号の形）
 */
function openGrant(data, today, k = 0, pick = () => true) {
  const srcs = data.jgrants.items.filter(g => !g.procedure && !isSyn(g));
  const srcG = srcs.filter(pick)[k] || srcs[k] || { id: 'grant' + k, title: '補助金', area: '全国', maxAmount: null, start: null, end: null, employees: null, url: '' };
  const id = 'syn' + String(srcG.id).replace(/[^A-Za-z0-9]/g, '');
  const item = { ...copy(srcG), id, title: MARK + srcG.title, start: addDays(today, -20), end: freeDay(data, addDays(today, 30)), url: `https://www.jgrants-portal.go.jp/subsidy/${id}` };
  delete item.procedure;
  return { item, from: srcG.id, files: { 'programs/jgrants.json': { ...data.jgrants, items: [...data.jgrants.items, item] } } };
}

/**
 * 同じ公募の、人が確かめた制度と結んだ、受付中の補助金（Jグランツのカードの、制度のカードへのリンク）。
 * 補助金は openGrant。制度：手順の期限のある実際の制度を写し、公式のページをその補助金のJグランツのページにして、締切を補助金と同じ日にする
 * （画面の lib/callProgram.ts の grantProgram が結ぶ形）。held なら、先に済ませる手順の期限をデータの日の前の日に
 * （Jグランツの一覧の「依頼済みの人だけ」のカード）、そうでなければ手順の期限を持たせない。item は補助金、program は制度
 */
function tiedGrant(data, today, { held = false } = {}) {
  const g = openGrant(data, today);
  const srcP = data.programs.find(p => p.cutoffs && p.cutoffs.length) || data.programs.find(p => p.deadline) || BARE_DRAFT_PROGRAM;
  const program = copy(srcP);
  Object.assign(program, {
    id: SYN + srcP.id + (held ? '-held' : '-tied'),
    name: MARK + srcP.name,
    status: 'open',
    deadline: g.item.end,
    link: { name: (srcP.link && srcP.link.name) || 'Jグランツ', url: g.item.url }
  });
  if (held) program.cutoffs = [{ date: addDays(today, -1), what: (srcP.cutoffs && srcP.cutoffs[0] && srcP.cutoffs[0].what) || '先に済ませる手順' }];
  else delete program.cutoffs;
  delete program.sources;
  openStatus(program, srcP);
  return {
    item: g.item,
    program,
    from: `${g.from}・${srcP.id}`,
    files: { ...g.files, 'programs/curated.json': [...data.programs, program] }
  };
}

/** 制度の手順の期限を過ぎた、受付中の補助金（tiedGrant の held） */
const heldGrant = (data, today) => tiedGrant(data, today, { held: true });

/**
 * 先に済ませる手順の期限のある、受付中の制度（ウォッチの締切で時計を動かす確かめ・制度をさがすで時計を動かす確かめ）。
 * 手順の期限のある実際の制度（無ければ、締切のある実際の制度に、期限を1つ書き足したもの）を写し、受付中にして、手順の期限を
 * データの日の14日あと、締切を30日あと（から、ほかの締切と重ならない日）にする。時計は、期限の前日から締切の翌日まで動かすので、
 * そのあいだが年をまたぐときは（画面は、きょうと年のちがう日に年を書く：lib/dates.ts の dayText）、期限を次の年の1月15日、
 * 締切を1月31日（から、ほかの締切と重ならない日）にする。公式のページは作った番号のJグランツのページにして、
 * もとにしたページは除く（実際の補助金と結ばれないように）
 */
function cutoffProgram(data, today, { apply = false } = {}) {
  const src = cutoffSource(data);
  const item = copy(src);
  const id = 'syn' + String(src.id).replace(/[^A-Za-z0-9]/g, '') + 'cut';
  let cut = addDays(today, 14);
  let end = freeDay(data, addDays(today, 30));
  if (addDays(cut, -1).slice(0, 4) !== addDays(end, 1).slice(0, 4)) {
    const y = addDays(end, 1).slice(0, 4);
    cut = `${y}-01-15`;
    end = freeDay(data, `${y}-01-31`);
  }
  Object.assign(item, {
    id: SYN + src.id + '-cut',
    name: MARK + src.name,
    status: 'open',
    deadline: end,
    cutoffs: [{ date: cut, what: cutWhat(src) }],
    link: { name: 'Jグランツ', url: `https://www.jgrants-portal.go.jp/subsidy/${id}` }
  });
  delete item.sources;
  // apply：申請の準備も時計で見るときは、写した制度に申請の準備が無ければ、申請の準備のある実際の制度のもの（無ければ、いちばん小さな制度のもの）を持たせる
  if (apply && !item.apply) item.apply = copy((data.programs.find(p => !isSyn(p) && p.apply) || BARE_DRAFT_PROGRAM).apply);
  openStatus(item, src);
  return { item, from: src.id };
}

/**
 * その立場（aud）の、受付中の制度（制度をさがすの、立場ごとの1枚目）。その立場の実際の制度を写し、受付中にして、
 * 締切をデータの日の30日あと（から、ほかの締切と重ならない日）に、先に済ませる手順の期限を持たせない。
 * data.programs に、それまでに作った制度を入れておけば、締切はそれとも重ならない
 */
function openProgramFor(data, today, aud) {
  const src = data.programs.find(p => !isSyn(p) && p.aud && (aud === 'all' || p.aud.includes(aud)));
  if (!src) return null;
  const item = copy(src);
  Object.assign(item, { id: SYN + src.id + '-' + aud, name: MARK + src.name, status: 'open', deadline: freeDay(data, addDays(today, 30)) });
  delete item.cutoffs;
  openStatus(item, src);
  return { item, from: src.id };
}

/**
 * 申請の準備ができる制度（受付中・締切はデータの日の30日あとから、ほかの締切と重ならない日・先に済ませる手順の期限なし）。
 * 申請の準備のある実際の制度（base を渡せば、それ）を写し、draft が false なら下書きのひな形を、needs が false なら、そろえるものを除く
 * （needs が true で、写した制度にそろえるものが無ければ、そろえるもののある実際の制度のものを使う）。tag は id の終わりに付ける
 */
function applyProgram(data, today, { draft = true, needs = true, tag = 'apply', base } = {}) {
  const src = base || data.programs.find(p => !isSyn(p) && p.apply) || BARE_DRAFT_PROGRAM;
  const item = copy(src);
  Object.assign(item, { id: SYN + src.id + '-' + tag, name: MARK + src.name, status: 'open', deadline: freeDay(data, addDays(today, 30)) });
  delete item.cutoffs;
  if (!draft) delete item.apply.draft;
  if (!needs) item.apply.needs = [];
  else if (!item.apply.needs.length) item.apply.needs = copy((data.programs.find(p => p.apply && p.apply.needs.length) || BARE_DRAFT_PROGRAM).apply.needs);
  openStatus(item, src);
  return { item, from: src.id };
}

/**
 * 締切の日と時刻（D の hour 時）のある制度（item）と、その公募の動き（call）。締切の時刻をまたぐ確かめ（checks/across.cjs の hour）が使う。
 * 制度は、下書きのある実際の補助金を写して作る（先に済ませる手順の期限・短い言い方・対象の決まりは外し、ホームの「使える制度をさがす」にも並べる）。
 * 時刻は、実際のデータと同じく、受付のようすの文に書く。動きは、同じ公式のページで同じ締切なので、その制度の公募として結ばれる。
 * 受付中にだけ言うことも、実際のデータの形で足す：出し方の案内（apply.whereNote）と、締切までに出せるかを確かめる文（confirm の終わり）
 */
function timedProgram(data, D, hour) {
  const src = data.programs.find(p => !isSyn(p) && p.kind === '補助金' && p.apply && p.apply.draft) || BARE_DRAFT_PROGRAM;
  const url = 'https://www.example.go.jp/syn-hour';
  const item = { ...copy(src), id: SYN + 'hour', name: `${MARK}${hour}時までの補助金`, aud: ['biz', 'npo'], status: 'open', deadline: D, statusText: `受付中 ・ ${fullJa(D)} ${hour}時まで`, link: { name: '公式ページ', url }, home: { g: 'biz', o: 0 } };
  for (const k of ['cutoffs', 'short', 'sources', 'rules', 'whenNote']) delete item[k];
  item.apply.whereNote = 'これが最終締切です。締切の直前はつながりにくくなるので、余裕をもって申請してください。';
  item.confirm = [...(src.confirm || []), `${fullJa(D)}${hour}時までに交付申請を出せるか`];
  const call = {
    id: SYN + 'hour-call',
    date: addDays(D, -7),
    type: 'grant',
    theme: item.theme,
    title: `${MARK}${hour}時までの公募`,
    summary: '',
    ministry: '経済産業省',
    stage: { steps: ['公募中', '採択'], index: 0, label: '公募中' },
    deadline: D,
    links: [{ name: '公募のページ', url }],
    sourceId: 'syn',
    firstSeen: `${addDays(D, -7)}T00:00:00.000Z`,
    importance: 80,
    enriched: 'curated'
  };
  return { item, call, from: src.id, files: { 'programs/curated.json': [item, ...data.programs], 'updates/latest.json': { ...data.updates, items: [call, ...data.updates.items] } } };
}

/**
 * 採択のあとの手続き（交付申請・実績報告など）か練習用の窓口の印（procedure）のある補助金（制度をさがすが、除いた数を言う）。
 * 実際の補助金を写し、その印を付けて、締切をデータの日の30日あと（から、ほかの締切と重ならない日）にする。印は、収集システムが付ける形を写す
 * （印のある実際の補助金があれば、その印。無ければ「交付申請」）
 */
function procedureGrant(data, today) {
  const g = openGrant(data, today);
  const mark = (data.jgrants.items.find(x => x.procedure) || {}).procedure || '交付申請';
  const item = { ...g.item, id: g.item.id + 'proc', procedure: mark };
  return { item, from: g.from, files: { 'programs/jgrants.json': { ...data.jgrants, items: [...data.jgrants.items, item] } } };
}

/**
 * 題にことば word があり、not のどれも無い案件（チャットの「…が決まったら教えて」で、ことばだけが題と重なる案件）。
 * 実際の案件を写し、題を、そういう実際の題（制度の名前・補助金・動きの題）にする。無ければ、もとの題のあとに word を足す。案件のファイルの終わりに足す
 */
function titledMatter(data, word, not = []) {
  const items = (data.matters && data.matters.items) || [];
  const base = items.find(m => !isSyn(m));
  if (!base) return null;
  const ok = t => !!t && t.includes(word) && !not.some(n => t.includes(n));
  const title = [...data.programs.map(p => p.name), ...data.jgrants.items.map(g => g.title), ...data.updates.items.map(u => u.title)].find(ok) || `${base.title}（${word}）`;
  const item = { ...copy(base), id: SYN + 'titled:' + base.id, title: MARK + title };
  return { item, from: base.id, files: { 'matters.json': { ...data.matters, items: [...items, item] } } };
}

/**
 * 人が書いた題で、要点（qa）のある動き（政策の動きの行の「AIに聞く」が、題で聞く）。人が書いた実際の動きを写し、
 * 要点を、確かめ用の文で足す（要点のある実際の動きがあれば、その要点を写す）
 */
function humanQaUpdate(data) {
  const ok = u => !u.noise && u.enriched !== 'ai' && u.links.some(l => l.url.startsWith('https://'));
  const src = data.updates.items.find(ok);
  if (!src) return null;
  const item = markUpdate(src, 'qa');
  item.qa = copy((data.updates.items.find(u => u.qa) || {}).qa || { what: '確かめ用：何が変わるか', who: '確かめ用：だれに', when: '確かめ用：いつから' });
  return { item, from: src.id, files: withUpdates(data, item) };
}

/** AIが要約した動き（enriched が 'ai'）。ふだん外す発表でない、要約のある実際の動き（無ければ、ふだん外す発表でない動き）を写し、要約した印を 'ai' にする */
function aiUpdate(data) {
  const ok = u => !u.noise && u.enriched !== 'ai' && u.links.some(l => l.url.startsWith('https://'));
  const src = data.updates.items.find(u => ok(u) && u.summary) || data.updates.items.find(ok);
  if (!src) return null;
  const item = markUpdate(src, 'ai');
  item.enriched = 'ai';
  return { item, from: src.id, files: withUpdates(data, item) };
}

/**
 * ふだん外す発表（人事・入札・会見など。noise の印のある動き）。ふだん外す発表でない実際の動きのうち、いちばん新しいものを写し、
 * noise の印を付ける（「定例の発表も出す」の、はじめに出す60件に入る）。word があれば、題を「確かめ用：」と word にする
 * （さがすで、定例の発表だけに当たることばを見るため。word は、呼ぶ側で、定例でない動きに当たらないものをえらぶ）
 */
function noiseUpdate(data, word) {
  const ok = u => !u.noise && u.links.some(l => l.url.startsWith('https://'));
  const src = data.updates.items.filter(ok).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.importance - a.importance))[0];
  if (!src) return null;
  const item = markUpdate(src, 'noise');
  item.noise = true;
  if (word) item.title = MARK + word;
  return { item, from: src.id, files: withUpdates(data, item) };
}

/**
 * まだ決まっていないこと（open）のある、ウォッチに足す候補の案件。open のある実際の動いている案件を写して、候補のいちばん前に置く
 * （candidateMatter）。そういう案件が無ければ、top の付いた動いている案件（無ければ、動いている案件）を写し、次の段階で決まる点を
 * 2つ（発表で「未定」とされている点・発表に書かれていない点）足す
 */
function openMatter(data) {
  const items = (data.matters && data.matters.items) || [];
  const moving = m => Array.isArray(m.steps) && m.cur < m.steps.length - 1 && !m.events.some(e => /撤回|廃案/.test(e.text || ''));
  const withOpen = items.find(m => moving(m) && m.open && m.open.length);
  if (withOpen) return candidateMatter(data, withOpen);
  const src = items.find(m => m.top && moving(m)) || items.find(moving);
  if (!src) return null;
  const at = src.cur + 1;
  const base = {
    ...copy(src),
    open: [
      { q: '確かめ用：発表で未定とされている点', s: '未定の点', at, basis: 'said', by: 'curated' },
      { q: '確かめ用：発表に書かれていない点', s: '書かれていない点', at, basis: 'silent', by: 'curated' }
    ]
  };
  return candidateMatter(data, base);
}

/**
 * ウォッチに足す候補（はじめの一歩。matters.json の top の付いた、動いている案件のうち、はじめの6つ）に並ぶ案件。
 * base（実際の案件）を写し、top を付けて、案件のファイルのいちばん前に置く
 */
function candidateMatter(data, base) {
  const item = { ...copy(base), id: SYN + base.id, title: MARK + base.title, top: true };
  return { item, from: base.id, files: { 'matters.json': { ...data.matters, items: [item, ...data.matters.items] } } };
}

/**
 * 進めている段階（着いた段階より先の段階の出来事）のある案件。動いている実際の案件（top の付いたものから）を写し、
 * 次の段階に、データの日の出来事を1つ足す。id と題は元のまま（candidateMatter が印を付ける）
 */
function goingMatter(data, today) {
  const items = (data.matters && data.matters.items) || [];
  const moving = m => Array.isArray(m.steps) && m.cur < m.steps.length - 1 && !m.events.some(e => /撤回|廃案/.test(e.text || ''));
  const base = items.find(m => m.top && moving(m)) || items.find(moving);
  if (!base) return null;
  const item = copy(base);
  item.events.push({ date: today, at: base.cur + 1, text: `${base.steps[base.cur + 1]}に向けた動き` });
  item.updatedAt = today;
  return item;
}

/**
 * 進めている段階の案件と、その段階の動き（ウォッチの段階の線・さがすの行・政策の動きの行で、進めている段階の形とことばを見る）。
 * goingMatter で作った案件に、id と題の印を付け、進めている段階の動きを1つ足す：その案件の実際の動き（無ければ、ふだん外す発表でない
 * 実際の動き）を写し、題を案件の題に、段階をその案件の段階の並びと進めている段階に、日付をデータの日にする。案件の updateIds と、
 * 足した出来事の updateId は、その動き。案件は案件のファイルのいちばん前に、動きは動きのファイルに足す
 */
function goingCase(data, today) {
  const m = goingMatter(data, today);
  if (!m) return null;
  const ups = data.updates.items;
  const srcU = [m.id, ...(m.updateIds || [])].map(id => ups.find(u => u.id === id)).find(u => u && !u.noise) || ups.find(u => !u.noise);
  if (!srcU) return null;
  const ev = m.events[m.events.length - 1];
  const item = { ...m, id: SYN + m.id, title: MARK + m.title };
  const update = { ...copy(srcU), id: SYN + 'going:' + srcU.id, title: item.title, date: today, stage: { steps: [...m.steps], index: ev.at, label: m.steps[ev.at] } };
  delete update.noise;
  item.updateIds = [...(m.updateIds || []), update.id];
  item.events = [...m.events.slice(0, -1), { ...ev, updateId: update.id }];
  return {
    item,
    update,
    from: `${m.id}・${srcU.id}`,
    files: { 'matters.json': { ...data.matters, items: [item, ...data.matters.items] }, ...withUpdates(data, update) }
  };
}

/**
 * 衆議院で議決したあと、参議院の出来事がある、審議中の法案。国会の議案の実際の案件で、いまの段階の出来事に
 * 衆議院での議決があり、そのあとに参議院の出来事が無いものを写し、データの日の前の日（その案件のいちばん新しい出来事より前なら、その日）に、
 * 参議院の委員会への付託を1つ足す。国会が閉じていて、審議中のものが1つも無ければ、成立した法案を、参議院へ送られたところまでもどして作る
 * （衆議院の可決までの出来事だけにし、段階をその出来事の段階に。「参議院で審議中」と言う動きも、その案件の動きを写して1つ作る）。
 * ok(作った案件, 作った動き) が true になる最初のもの（呼ぶ側の、その確かめの決まり）。無ければ null
 */
function houseToCouncillors(data, today, ok = () => true) {
  const items = (data.matters && data.matters.items) || [];
  const make = (base, cur, events) => {
    const last = events[events.length - 1].date;
    const day = addDays(today, -1) > last ? addDays(today, -1) : last;
    return { ...copy(base), id: SYN + base.id, title: MARK + base.title, cur, updatedAt: day, events: [...copy(events), { date: day, at: cur, text: '参議院の委員会に付託' }] };
  };
  const withItem = item => ({ 'matters.json': { ...data.matters, items: [item, ...items] } });
  for (const base of items) {
    if (base.origin !== 'bill') continue;
    const evs = base.events.filter(e => e.at === base.cur);
    const shu = evs.findIndex(e => /^衆議院で/.test(e.text));
    if (shu < 0 || evs.slice(shu + 1).some(e => /参議院/.test(e.text)) || base.events.some(e => /撤回|廃案|否決|未了|成立/.test(e.text || ''))) continue;
    const item = make(base, base.cur, base.events);
    if (ok(item)) return { item, from: base.id, files: withItem(item) };
  }
  for (const base of items) {
    const shu = base.events.findIndex(e => e.at < base.cur && /^衆議院で(?:修正のうえ)?可決/.test(e.text));
    const src = (base.updateIds || []).map(id => data.updates.items.find(u => u.id === id)).find(u => u && u.stage);
    if (base.origin !== 'bill' || base.stop || shu < 0 || !src) continue;
    const cur = base.events[shu].at;
    const item = make(base, cur, base.events.slice(0, shu + 1));
    const update = { ...copy(src), id: SYN + 'sangiin:' + src.id, title: item.title, date: item.updatedAt, stage: { steps: [...base.steps], index: cur, label: '参議院で審議中' } };
    for (const key of ['noise', 'changes', 'qa']) delete update[key];
    item.updateIds = [update.id];
    if (ok(item, update)) return { item, update, from: `${base.id}・${src.id}`, files: { ...withItem(item), ...withUpdates(data, update) } };
  }
  return null;
}

/**
 * 国会の法案の、集めたままの動き。人が「何が変わるか」を書いた法案は、収集のときに、集めた動きを一覧から外し、人が書いた動きだけを載せる
 * （yukue/docs/derive.md）。どの法案も人が書いてある日でも、まだ書いていない法案（次の国会が始まったときなど）の行を確かめるために、
 * 外した動きを、収集の覚え書き（yukue/data/state/gian.json の item）から一覧にもどし、代わりに、その法案の人が書いた動きを外す。
 * updates はその一覧のファイルの中身、files は答えるファイル。動きを外した法案が1つも無ければ null
 */
function collectedBills(data) {
  const kept = path.join(__dirname, '../../../data/state/gian.json');
  if (!fs.existsSync(kept)) return null;
  const gian = JSON.parse(fs.readFileSync(kept, 'utf8'));
  const have = new Set(data.updates.items.map(u => u.id));
  const bills = ((data.matters && data.matters.items) || []).filter(m => m.origin === 'bill' && !have.has(m.id) && gian[m.id] && gian[m.id].item);
  if (!bills.length) return null;
  const written = new Set(bills.flatMap(m => m.updateIds));
  const items = [...data.updates.items.filter(u => !written.has(u.id)), ...bills.map(m => copy(gian[m.id].item))].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const updates = { ...data.updates, items };
  return { updates, files: { 'updates/latest.json': updates }, from: `yukue/data/state/gian.json の${bills.length}件` };
}

/**
 * いまの段階の日付が記録に無い法案：成立しているのに、成立させた議決の日が、まだ記録に無いもの。成立の日のある実際の法律と、その動き
 * （同じ id の動き。人が中身を書いた法律では、collectedBills で一覧にもどしたもの）を写し、成立させた議決の出来事だけを外す
 * （日付は、残ったうちのいちばん新しい出来事の日）。閣議で公布を決めたことは、成立した日の記録ではないので、残す
 */
function undatedLaw(data) {
  const items = (data.matters && data.matters.items) || [];
  for (const base of items) {
    const passed = e => e.at === base.cur && e.text !== '閣議で公布を決定';
    const src = data.updates.items.find(u => u.id === base.id && u.stage && !u.noise);
    const events = copy(base.events.filter(e => !passed(e)));
    if (base.origin !== 'bill' || base.steps[base.cur] !== '成立' || events.length === base.events.length || !events.length || !src) continue;
    const updatedAt = events.reduce((top, e) => (e.date > top ? e.date : top), '');
    const item = { ...copy(base), id: SYN + base.id, title: MARK + base.title, events, updatedAt, updateIds: [SYN + base.id] };
    const update = { ...copy(src), id: item.id, title: item.title, date: updatedAt };
    return { item, update, from: base.id, files: { 'matters.json': { ...data.matters, items: [item, ...items] }, ...withUpdates(data, update) } };
  }
  return null;
}

/**
 * 受付の始まりと締切を決めた、Jグランツの補助金（ウォッチの締切の札の並び：制度の手順の期限と締切のあいだに締切のある補助金）。
 * 実際の補助金（採択のあとの手続き・練習用の窓口でないもの）を写し、受付の始まりを start、締切を end にする
 */
function grantBetween(data, start, end) {
  const src = data.jgrants.items.find(g => !g.procedure && !isSyn(g)) || { id: 'grant', title: '補助金', area: '全国', maxAmount: null, start: null, end: null, employees: null, url: '' };
  const id = 'syn' + String(src.id).replace(/[^A-Za-z0-9]/g, '') + 'mid';
  const item = { ...copy(src), id, title: MARK + src.title, start, end, url: `https://www.jgrants-portal.go.jp/subsidy/${id}` };
  delete item.procedure;
  return { item, from: src.id, files: { 'programs/jgrants.json': { ...data.jgrants, items: [...data.jgrants.items, item] } } };
}

/** Jグランツの補助金のページ（番号つき。画面の lib/watch.ts の jgrantIdOfUrl が番号を読む形） */
const JG_PAGE = /^https:\/\/(?:(?:www\.)?jgrants-portal\.go\.jp\/subsidy|api\.jgrants-portal\.go\.jp\/exp\/v\d+\/public\/subsidies\/id)\/[A-Za-z0-9]+(?:[/?#]|$)/;

/**
 * 制度と同じ公募の、Jグランツの補助金（制度をさがすで時計を動かす確かめの、Jグランツのカード。公募の回が終わると、Jグランツの一覧から外れる）。
 * 実際の補助金（採択のあとの手続きでないもの）を写し、題を制度の名前に、受付の始まりを start、締切を制度の締切と同じ日にする
 * （画面の lib/callProgram.ts の grantProgram が結ぶ形：同じ補助金のページを制度が書いていて、同じ回）。制度も写し、それが書いている
 * Jグランツのページを、作った補助金のページにする（公式のページがJグランツならそれを、でなければ、もとにしたページのうちJグランツのものを
 * 外して足す）。item は補助金、program は写した制度。files は、補助金を足したJグランツのファイルと、制度を写したものに差しかえた制度のファイル
 */
function grantForProgram(data, program, start) {
  const src = data.jgrants.items.find(g => !g.procedure && !isSyn(g)) || { id: 'grant', title: '補助金', area: '全国', maxAmount: null, start: null, end: null, employees: null, url: '' };
  const id = 'syn' + String(program.id).replace(/[^A-Za-z0-9]/g, '') + 'tie';
  const url = `https://www.jgrants-portal.go.jp/subsidy/${id}`;
  const item = { ...copy(src), id, title: program.name.startsWith(MARK) ? program.name : MARK + program.name, start, end: program.deadline, url };
  delete item.procedure;
  const prog = copy(program);
  if (prog.link && JG_PAGE.test(prog.link.url || '')) prog.link = { ...prog.link, url };
  else prog.sources = [...(prog.sources || []).filter(s => !JG_PAGE.test(s.url || '')), { name: 'Jグランツ：' + item.title, url }];
  return {
    item,
    program: prog,
    from: `${src.id}・${program.id}`,
    files: {
      'programs/jgrants.json': { ...data.jgrants, items: [...data.jgrants.items, item] },
      'programs/curated.json': data.programs.map(p => (p.id === program.id ? prog : p))
    }
  };
}

/* ---------- 作った項目を答える文脈 ---------- */

/** その画面の場所（base）からの data/ の道（'programs/curated.json'）。data/ の外なら null */
function fileOf(base, url) {
  const b = new URL(base).pathname;
  const p = new URL(url).pathname;
  const at = b + 'data/';
  return p.startsWith(at) ? p.slice(at.length) : null;
}

/**
 * 通り道（context.route の handler）：files にあるデータのファイルは、その中身で答え、ほかは base のものをそのまま、base の外は止める
 * （blocked があれば、止めた場所をそこに足す）
 */
const serve = (base, files = {}, blocked) => route => {
  const url = route.request().url();
  if (!url.startsWith(base)) {
    if (blocked) blocked.add(url);
    return route.abort();
  }
  const file = fileOf(base, url);
  if (file != null && Object.prototype.hasOwnProperty.call(files, file)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(files[file]) });
  return route.continue();
};

/**
 * 作った場合の文脈とページを開く。options は newContext に渡すもの（大きさ・色・storageState など）、init はページより先に入れるスクリプト、
 * blocked は止めた外の場所を足す Set
 */
async function open(browser, base, { options = {}, files = {}, init, blocked } = {}) {
  const context = await browser.newContext(options);
  await context.route('**/*', serve(base, files, blocked));
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  return { context, page };
}

/* ---------- どちらで見たか ---------- */

const built = [];
let realN = 0;
/**
 * どちらで見たかを1行で言う。item が作った項目（id が syn）なら「作った場合」とその元、実物なら「実データ」とその id。
 * why は、作ったわけ（データに何が無かったか）
 */
function ran(where, label, item, why, from) {
  const id = item && (item.id || item);
  if (FORCE && why) why += '（YUKUE_CASES=built）';
  if (isSyn(item)) {
    built.push(`[${where}] ${label}（${why}。${from ? `${from} を写して作った ` : ''}${id}）`);
    console.log(`  作った場合  ${label}（${why}。${id}）`);
  } else {
    realN++;
    console.log(`  実データ  ${label}（${id}）`);
  }
}

/** 終わりに1回：作った場合で見た確かめの数と一覧 */
function report() {
  console.log(`\nどちらで見たか：実データ ${realN} 件・作った場合 ${built.length} 件`);
  if (built.length) {
    console.log(`作った場合で見た確かめ ${built.length} 件（データの日に、その項目が無かった。確かめることは実データのときと同じ）：`);
    for (const s of built) console.log('  - ' + s);
  }
}

module.exports = { FORCE, real, reals, SYN, MARK, addDays, md, isSyn, freeDay, openDraftProgram, cabinetHandout, routineSource, openGrant, tiedGrant, heldGrant, cutoffProgram, openProgramFor, applyProgram, timedProgram, bareSystem, decidedKakugi, quotedKakugi, callWithCutoff, deadlineUpdate, manyUpdates, procedureGrant, grantBetween, grantForProgram, titledMatter, humanQaUpdate, aiUpdate, noiseUpdate, openMatter, candidateMatter, goingMatter, goingCase, houseToCouncillors, collectedBills, undatedLaw, fileOf, serve, open, ran, report };

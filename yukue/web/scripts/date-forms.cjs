/*
 * 画面の確かめ（scripts/browser-check*.cjs）が、画面の日付の文字を、データから自分で書いてくらべるための小さな道具。
 * 日付の書き方の決まり（yukue/docs/dates.md。画面では src/lib/dates.ts）を、このファイルだけで、別に書いたもの
 * （画面の関数を読み込まない。同じ関数どうしでくらべても、まちがいに気づけないため）。
 * 決まりの外の形を見つける形（RULE_BREAKS）も、ここに置く（browser-check-dates.cjs が、どの画面でも見回る）。
 */

const DOW = '日月火水木金土';
const DAY_MS = 86400000;

/** 'YYYY-MM-DD' の年・月・日（読めなければ null） */
const partsOf = ymd => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  return m ? { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) } : null;
};
/** 曜日の1字 */
const dowOf = ymd => {
  const p = partsOf(ymd);
  return p ? DOW[new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()] : '';
};
/** 日数の差（to - from） */
const daysBetween = (from, to) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / DAY_MS);
/** 日本時間の日付・時刻（「7:05」） */
const jstOf = iso => {
  const d = new Date(Date.parse(iso) + 9 * 3600 * 1000);
  const s = d.toISOString();
  return { ymd: s.slice(0, 10), time: `${Number(s.slice(11, 13))}:${s.slice(14, 16)}` };
};

/** 文と一覧の日：「12月5日（土）」。きょうと年がちがえば「2027年2月1日（月）」 */
const dayText = (ymd, today) => {
  const p = partsOf(ymd);
  if (!p) return String(ymd);
  const md = `${p.m}月${p.d}日（${dowOf(ymd)}）`;
  return String(today).slice(0, 4) === String(p.y) ? md : `${p.y}年${md}`;
};
/** 短い形（線・印・表のます目）：「12.05」、年がちがえば「2026.12.05」 */
const dayCompact = (ymd, today) => {
  const p = partsOf(ymd);
  if (!p) return String(ymd);
  const md = `${String(p.m).padStart(2, '0')}.${String(p.d).padStart(2, '0')}`;
  return String(today).slice(0, 4) === String(p.y) ? md : `${p.y}.${md}`;
};
/** 集めた日時の古さ：「きょう」「きのう」「3日前」。画面の日より先なら ''（時計がちがう端末） */
const ageText = (ymd, today) => {
  const n = daysBetween(ymd, today);
  return n < 0 ? '' : n === 0 ? 'きょう' : n === 1 ? 'きのう' : `${n}日前`;
};
/** 日だけが分かっている記録（人が資料で確かめた日。yukue/shared/recorded.ts の isDayOnly と同じ決まり）か */
const isDayOnly = iso => /T00:00:00\+09:00$/.test(iso);
/** 集めた日時（日だけが分かっている記録なら、時刻は書かない）：「12月5日（土）7:05」「12月5日（土）」 */
const gatheredText = (iso, today) => {
  const j = jstOf(iso);
  return `${dayText(j.ymd, today)}${isDayOnly(iso) ? '' : j.time}`;
};
/** 集めた日時と、その古さ：「12月5日（土）7:05（3日前）」。日だけが分かっている記録なら「12月5日（土）・3日前」 */
const collectedText = (iso, today) => {
  const age = ageText(jstOf(iso).ymd, today);
  return `${gatheredText(iso, today)}${age && (isDayOnly(iso) ? `・${age}` : `（${age}）`)}`;
};
/** 年度：「令和8年度」「平成29年度」（元年は「元」） */
const fyLabel = year => {
  const era = year >= 2019 ? ['令和', year - 2018] : year >= 1989 ? ['平成', year - 1988] : null;
  return era ? `${era[0]}${era[1] === 1 ? '元' : era[1]}年度` : `${year}年度`;
};
/** 年度と西暦：「令和8年度（2026年度）」 */
const fyFull = year => (year >= 1989 ? `${fyLabel(year)}（${year}年度）` : fyLabel(year));
/** 締切の残り：「あと16日」「きょうまで」 */
const leftText = n => (n === 0 ? 'きょうまで' : `あと${n}日`);
/** 締切の時刻：受付のようすの文（制度の statusText）の「17時まで」「12時30分まで」から「17時」「12時30分」。書いていなければ '' */
const timeOf = text => {
  const m = /(\d{1,2})時(?:(\d{1,2})分)?\s*まで/.exec(text || '');
  return m ? `${Number(m[1])}時${Number(m[2]) ? `${Number(m[2])}分` : ''}` : '';
};
/** 締切：「締切 12月21日（月）・あと16日」。時刻（time。「17時」）が分かれば、日のすぐあとに。過ぎていれば null */
const deadlineLabel = (ymd, today, time = '') => {
  const n = daysBetween(today, ymd);
  return n < 0 ? null : `締切 ${dayText(ymd, today)}${time}・${leftText(n)}`;
};

/*
 * 決まりの外の形。画面の文字（見えている文字と、読み上げの名前）にあれば、見回りが知らせる。
 * どれも、決まりの形（「12月5日（土）」「2026.12.05」「12.05」「2026.04」「〜2026.04」「2027年」「令和8年度（2026年度）」）には当たらない
 */
const RULE_BREAKS = [
  // 2けたの年：「25.12.26」と、月になりえない13以上の数で始まる「25.08」「〜26.04」（「12.05」は12月5日）
  { name: '2けたの年（25.12.26）', re: /(?<![\d.])\d{2}\.\d{2}\.\d{2}(?![\d.])/ },
  // 金額や割合（「39.06兆円」「24.10%」）は除く
  { name: '2けたの年（25.08）', re: /(?<![\d.,+\-−△▲])(?:1[3-9]|[2-9]\d)\.(?:0[1-9]|1[0-2])(?![\d.%％兆億万千円倍人件点歳か])/ },
  // 「27年」「26年度」（元号の年「令和8年」・「平成29年度」・期間「10年」は除く：前が元号の字か、あとが「間」「分」「以上」など）
  { name: '2けたの年（27年）', re: /(?<![\d和成元昭第約])(?:19|20|2[1-9])年(?!間|分|以|超|未|前|後|ぶ|ご|目|から|余|連|続|度?[〜～]?\d)/ },
  // 短い形のうしろに、かっこの無い曜日（「12.14 月」「2026.12.14 月」）
  { name: '曜日はかっこで（12.14 月）', re: /(?<![\d.])(?:\d{4}\.)?\d{2}\.\d{2}\s+[日月火水木金土](?![\p{Script=Han}\p{Script=Hiragana}])/u },
  // 斜線の日付（「12/14」「2026/12/14」）
  { name: '斜線の日付（12/14）', re: /(?<![\d/])(?:\d{4}\/)?(?:1[0-2]|0?[1-9])\/(?:3[01]|[12]\d|0?[1-9])(?![\d/])/ },
  // ISO の日付が文字のまま
  { name: 'ISO の日付（2026-12-14）', re: /(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)/ },
  // 「土曜」「（土曜日）」の書き方
  { name: '曜日は（土）の形で（土曜）', re: /[（(]?[日月火水木金土]曜日?[)）]?/ }
];

/**
 * 日（月・日）のあとに曜日の無い形（「12月5日」「2026年12月5日」）。データの文（人が書いた文・集めた題や説明）には
 * そのまま出てよいので、見回りは、データのどの文字にも無いものだけを知らせる
 */
const BARE_DAY = /(?<![\d年])(?:\d{4}年)?\d{1,2}月\d{1,2}日(?!（[日月火水木金土]）)/g;

/**
 * 前回よりあとに集めた情報が無いとき、ウォッチの帯（answer と body）と、ホームの池が言う文。iso は、いちばん新しい情報を集めた日時
 */
const unread = (iso, today) => ({
  answer: '新しい情報は、まだありません。',
  body: `いちばん新しい情報は、${gatheredText(iso, today)}に集めたものです。このあとに集めた情報に動きがあれば、ここに出します。`
});

module.exports = { unread, DOW, partsOf, dowOf, daysBetween, jstOf, dayText, dayCompact, ageText, gatheredText, collectedText, fyLabel, fyFull, leftText, timeOf, deadlineLabel, RULE_BREAKS, BARE_DAY };

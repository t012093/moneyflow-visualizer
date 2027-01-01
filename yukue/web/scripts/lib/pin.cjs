/*
 * 確かめの「いま」。ブラウザーの確かめ（browser-check*.cjs）は、どれもここで決めた時刻に画面の時計を合わせて始める。
 *
 * 締切がまだ先にあることを前提にする確かめ（「あとN日」・受付中の数・申請の準備など）が、データの古さ（実際の日付）で結果を変えないように、
 * 実際の時計ではなく、集めたデータの日時を使う。
 */
const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** 日本時間での、日（YYYY-MM-DD）と、その日の何時か（端数つき） */
const jstDay = ms => new Date(ms + 9 * HOUR_MS).toISOString().slice(0, 10);
const jstHour = ms => ((ms + 9 * HOUR_MS) % DAY_MS) / HOUR_MS;

/** 制度の受付の文にある締切の時刻（「…12月25日 15時まで」→ 15）。無ければ null。画面の決まりは src/lib/find.ts の deadlineTime */
function closingHour(p) {
  const m = /(\d{1,2})時(?:(\d{1,2})分)?\s*まで/.exec(p.statusText || '');
  return m && Number(m[1]) <= 24 ? Number(m[1]) + Number(m[2] || 0) / 60 : null;
}

/**
 * 人が書いた動きの日と、それを資料で確かめた日（変わることの checked）の、日本時間のはじめ（ミリ秒）。画面は、これも「いちばん新しい情報」に数える
 * （yukue/shared/recorded.ts）。確かめの時計がそれより前だと、まだ書かれていない記録を見ていることになる
 */
const handDays = updates =>
  ((updates && updates.items) || [])
    .filter(u => u.sourceId === 'curated')
    .flatMap(u => [u.date, ...(u.changes || []).map(c => c.checked)])
    .map(day => Date.parse(`${day}T00:00:00+09:00`));

/**
 * 確かめの「いま」（ミリ秒）：集めたデータのいちばん新しい日時（政策の動き・補助金・収集の記録・まとめ・案件。人が資料で確かめて書いた動きは、その日のはじめ）の1分あと。
 * 次の2つのときは、次の日の9時にする。
 *   ・日本時間の23時をすぎるとき（ひとつの窓を使うあいだに、日付が変わらないように）
 *   ・その日が締切の制度の、締切の時刻をもう過ぎているとき（夕方に集めた日。画面はその制度を「受付は終わりました」にするが、確かめは日付で
 *     「その日のうちは受付中」と数えるので。時刻をまたぐところは、checks/across.cjs の hour が別に見る）
 * どのファイルにも日時が無ければ null（どうするかは、呼ぶ側が決めて、そう言う）。
 * files：{ updates, jgrants, run, datasets, briefing, matters, programs }（読めなかったものは null でよい）
 */
function pinOf(files) {
  const stamps = [...['updates', 'jgrants', 'run', 'datasets', 'briefing', 'matters'].map(k => Date.parse((files[k] && (files[k].generatedAt || files[k].finishedAt)) || '')), ...handDays(files.updates)].filter(Number.isFinite);
  if (!stamps.length) return null;
  const at = Math.max(...stamps) + 60 * 1000;
  const day = jstDay(at);
  const late = (files.programs || []).some(p => p.deadline === day && closingHour(p) !== null && jstHour(at) >= closingHour(p));
  if (jstHour(at) < 23 && !late) return at;
  return Date.parse(day + 'T00:00:00+09:00') + DAY_MS + 9 * HOUR_MS;
}

/** pinOf が読むファイルの場所（yukue/data の中） */
const PIN_FILES = {
  updates: 'updates/latest.json',
  jgrants: 'programs/jgrants.json',
  run: 'runs/latest.json',
  datasets: 'runs/datasets.json',
  briefing: 'briefing.json',
  matters: 'matters.json',
  programs: 'programs/curated.json'
};

/** ファイルを読む関数（読めなければ失敗してよい）を渡すと、上のファイルをそろえて「いま」を決める */
async function pinFrom(read) {
  const files = {};
  await Promise.all(Object.entries(PIN_FILES).map(async ([k, f]) => (files[k] = await Promise.resolve().then(() => read(f)).catch(() => null))));
  return pinOf(files);
}

module.exports = { pinOf, pinFrom, PIN_FILES, handDays };

/*
 * 確かめの「いま」。ブラウザーの確かめ（browser-check*.cjs）は、どれもここで決めた時刻に画面の時計を合わせて始める。
 *
 * 締切がまだ先にあることを前提にする確かめ（「あとN日」・受付中の数・申請の準備など）が、データの古さ（実際の日付）で結果を変えないように、
 * 実際の時計ではなく、集めたデータの日時を使う。
 */
const { hourText, timeOf } = require('../date-forms.cjs');

const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** 日本時間での、日（YYYY-MM-DD）と、その日の何時か（端数つき） */
const jstDay = ms => new Date(ms + 9 * HOUR_MS).toISOString().slice(0, 10);
const jstHour = ms => ((ms + 9 * HOUR_MS) % DAY_MS) / HOUR_MS;

/**
 * その日（day）のうちに受付が閉まる瞬間（ミリ秒）の並び。時刻は、制度は受付の文（「…12月25日 15時まで」）、Jグランツの補助金と動きは
 * 記録の時刻（endTime・deadlineTime）から。時刻の無い締切（その日の終わりまで）は入れない。画面の決まりは shared/clock.ts の closeMoment
 */
function closings(files, day) {
  const at = hour => {
    const m = /^(?:(\d+)時(?:(\d+)分)?|正午)$/.exec(hour);
    return m ? Date.parse(day + 'T00:00:00+09:00') + (hour === '正午' ? 12 * 60 : Number(m[1]) * 60 + Number(m[2] || 0)) * 60 * 1000 : null;
  };
  const items = k => (files[k] && files[k].items) || [];
  return [
    ...(files.programs || []).filter(p => p.deadline === day).map(p => timeOf(p.statusText)),
    ...items('jgrants').filter(g => g.end === day).map(g => hourText(g.endTime)),
    ...items('updates').filter(u => u.deadline === day).map(u => hourText(u.deadlineTime))
  ].map(at).filter(ms => ms !== null);
}

/**
 * 確かめの「いま」（ミリ秒）：集めたデータのいちばん新しい日時（政策の動き・補助金・収集の記録・まとめ・案件）の1分あと。
 * 次の2つのときは、次の日の9時にする（その日の10時までに閉まるものがあれば、いちばん早いものの1時間前に）。
 *   ・日本時間の23時をすぎるとき（ひとつの窓を使うあいだに、日付が変わらないように）
 *   ・その日に閉まる制度・補助金・公募の、締切の時刻を、もう過ぎているか、1時間のうちに過ぎるとき（夕方に集めた日など。画面はそれを終わったものと
 *     するが、確かめは日付で「その日のうちは受付中」と数えるので。時刻をまたぐところは、checks/across.cjs の hour・grantHour が別に見る）
 * どのファイルにも日時が無ければ null（どうするかは、呼ぶ側が決めて、そう言う）。
 * files：{ updates, jgrants, run, datasets, briefing, matters, programs }（読めなかったものは null でよい）
 */
function pinOf(files) {
  const stamps = ['updates', 'jgrants', 'run', 'datasets', 'briefing', 'matters']
    .map(k => Date.parse((files[k] && (files[k].generatedAt || files[k].finishedAt)) || ''))
    .filter(Number.isFinite);
  if (!stamps.length) return null;
  const at = Math.max(...stamps) + 60 * 1000;
  if (jstHour(at) < 23 && !closings(files, jstDay(at)).some(ms => ms - HOUR_MS <= at)) return at;
  const next = Date.parse(jstDay(at) + 'T00:00:00+09:00') + DAY_MS;
  return Math.max(next, Math.min(next + 9 * HOUR_MS, ...closings(files, jstDay(next)).map(ms => ms - HOUR_MS)));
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

module.exports = { pinOf, pinFrom, PIN_FILES };

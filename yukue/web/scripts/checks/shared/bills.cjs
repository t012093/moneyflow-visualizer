/*
 * 国会の法案を、どの国会のものとして数えるか（実データから。画面のコード（yukue/shared/session.ts・src/lib/changes.ts）は使わず、ここで組み直して比べる）
 * 「政策の動き」のページ（changes.cjs）と、ホームの「法案のゆくえ」（home.cjs）が使う。
 */
const { stopOf } = require('../../lib/kit.cjs');

/** 国会で成立した案件か */
const isLaw = m => m.steps.includes('成立') && m.cur >= m.steps.indexOf('成立');
/**
 * 国会の議案の案件を、どの国会のものとして数えるか：出したときの番号（gian:shu-221-1 → 221）。前の国会から引き継いで、次の国会で話し合った・成立したものは、
 * 次の国会（いちばんあとの出来事の日までに始まっていた国会。公布は、国会が閉じたあとのこともあるので見ない）
 */
function sessionOf(m, sessions) {
  const own = Number((/^gian:[a-z]+-(\d+)-\d+$/.exec(m.id) || [])[1]) || 0;
  const passed = isLaw(m) && m.events.some(e => e.text.endsWith('成立'));
  const at = m.events.filter(e => (passed ? e.text.endsWith('成立') : !e.text.includes('公布'))).map(e => e.date).sort().at(-1) || '';
  return sessions.reduce((no, s) => (s.no > no && s.from <= at ? s.no : no), own);
}

/** いまの法案：話し合いの続いているものと、いちばん新しい国会でできた法律・法律にならなかった案。前の国会で終わったものは入れない */
function currentBills(data) {
  const matters = data.matters || {};
  const bills = (matters.items || []).filter(m => m.origin === 'bill' && m.id.startsWith('gian:'));
  const noOf = m => sessionOf(m, matters.sessions || []);
  const endOf = m => (isLaw(m) ? 'law' : stopOf(m) ? 'stop' : '');
  const last = end => Math.max(0, ...bills.filter(m => endOf(m) === end).map(noOf));
  return bills.filter(m => !endOf(m) || noOf(m) === last(endOf(m)));
}

module.exports = { isLaw, sessionOf, currentBills };

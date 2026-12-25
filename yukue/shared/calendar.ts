/**
 * 人が書いた予定（yukue/data/calendar.json）が、もう済んだか：予定の題が言う案件が、題の言う段階に着いたら、済み
 * （「令和9年度予算の政府案、税制改正大綱」は、案件「令和9年度予算」が「政府案」の段階に進んだら。段階を2つ以上言う題は、いちばん先の段階）。
 * 「12月下旬」のように日の決まっていない予定は、済んだかどうかが日付からは分からず、決まったあとも、その時期が終わるまで「これから」に残るため。
 * 画面（web/src/data/model.ts）と、AIのサーバー（get_calendar）が、同じものを使う
 */
export const calendarDone = (title: string, matters: readonly { title: string; steps: readonly string[]; cur: number }[]): boolean =>
  matters.some(m => {
    if (!title.includes(m.title)) return false;
    const at = m.steps.reduce((far, step, i) => (title.includes(step) ? i : far), -1);
    return at >= 0 && at <= m.cur;
  });

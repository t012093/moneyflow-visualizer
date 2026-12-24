/*
 * 制度の行を読む道具（制度をさがす・マイページの確かめが使う）。どの組に入るはずか・どの順に並ぶはずかの決まりは、画面のコード
 * （src/lib/find.ts）を使わずに、確かめの側で別に書く（同じまちがいを、2つとも持たないように）。
 */
const { progRules } = require('../../lib/kit.cjs');
/** 日付の書き方の決まり（docs/dates.md）を、確かめの側で別に書いたもの */
const forms = require('../../date-forms.cjs');

/** 設定とくらべた段階の、画面のことば（src/content.ts の LV） */
const LV_WORD = { high: '対象の可能性が高い', when: '必要なときに使える', later: 'これから対象になる', maybe: '条件しだい', no: '対象外の見込み' };
/** あなたに合う制度の5つの組と、すべての制度の4つの組（画面に並ぶ順。節の id は fd-<組>・fd-all-<組>） */
const FIT = { now: 'いま申請できそう', cond: '条件を確かめれば使える', when: '必要なとき・これから', over: '受付が終わった', no: '対象外の見込み' };
const ALL = { dated: '締切がある', always: '通年・これから', held: '依頼済みの人だけ', over: '受付が終わった' };

/** 段階（high など）と受付のようすから、その制度が入るはずの組 */
function groupRules(today) {
  const { isOverP, isCutPastP, actByP, dueRank } = progRules(today);
  const fitOf = (p, lv) =>
    lv === 'no' ? 'no' : isOverP(p) ? 'over' : lv === 'when' || lv === 'later' || p.status === 'soon' ? 'when' : lv === 'high' && !isCutPastP(p) ? 'now' : 'cond';
  const allOf = p => ['dated', 'always', 'held', 'over'][dueRank(p)];
  // 組の中の段階の順：条件を確かめれば使える・必要なとき／これから。受付が終わった組は、合いそうな順（対象の可能性が高いものから）
  const LV_ORDER = { when: 0, high: 1, maybe: 2, later: 3, no: 4 };
  const OVER_ORDER = { high: 0, when: 1, later: 2, maybe: 3 };
  /** 段階（条件しだい・これから・終わった の組だけ）→ 動くべき日の近い順（先に済ませる手順の期限がまだなら、その日。なければ締切）→ 締切のないもの → 先の手順の期限を過ぎたもの → 終わったもの → データの順 */
  const inOrder = (rows, programs) =>
    rows.every((x, i) => {
      const a = rows[i - 1];
      if (!i || a.group !== x.group) return true;
      const [pa, pb] = [a, x].map(r => programs.find(p => p.id === r.id));
      if (x.group === 'over' && a.lv && a.lv !== x.lv) return OVER_ORDER[a.lv] < OVER_ORDER[x.lv];
      if ((x.group === 'cond' || x.group === 'when') && a.lv !== x.lv) return LV_ORDER[a.lv] < LV_ORDER[x.lv];
      if (dueRank(pa) !== dueRank(pb)) return dueRank(pa) < dueRank(pb);
      if (dueRank(pa) === 0 && actByP(pa) !== actByP(pb)) return actByP(pa) < actByP(pb);
      return programs.indexOf(pa) < programs.indexOf(pb);
    });
  return { fitOf, allOf, inOrder };
}

/**
 * 制度の行のいちばん左（いつまで）の文を、確かめの側で別に作る（日付は docs/dates.md の決まり：date-forms.cjs）。
 * きょう・あしたはことば、2〜99日は「あとN日」と日付、その先は日付そのもの。過ぎたら「締切を過ぎました」、受付が終わったら「受付終了」
 */
function dueWords(p, today) {
  if (p.status === 'closed') {
    const m = /(\d{4})年(\d{1,2})月(\d{1,2})日/.exec(p.statusText.normalize('NFKC'));
    const end = m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : '';
    return '受付終了' + (end && end <= today ? forms.dayText(end, today) : '');
  }
  if (p.deadline) {
    const t = /(\d{1,2})時(?:(\d{1,2})分)?\s*まで/.exec(p.statusText);
    const until = `${t ? `${Number(t[1])}時${Number(t[2]) ? `${Number(t[2])}分` : ''}` : ''}まで`;
    const n = forms.daysBetween(today, p.deadline);
    const day = forms.dayText(p.deadline, today);
    if (n < 0) return `締切を過ぎました${day}${until}`;
    return n > 99 ? `${day}${until}` : `${n === 0 ? 'きょう' : n === 1 ? 'あした' : `あと${n}日`}${day}${until}`;
  }
  const word = p.short && p.short.when;
  const rest = word ? p.short.whenText || '' : (/（([^（）]{1,18})）/.exec(p.statusText) || [])[1] || '';
  return `${word || { open: '受付中', soon: 'これから' }[p.status] || '通年'}${rest}`;
}

/** 「ほかN件を見る」と、たたんである対象外の見込みを、みな開く（一覧の制度を、ぜんぶ画面に出す） */
async function openAllRows(page) {
  const more = page.locator('#v-find .k-sec .k-after:not(.fd-more) button');
  for (let n = await more.count(); n > 0; n = await more.count()) {
    await more.first().click();
    await page.waitForFunction(k => document.querySelectorAll('#v-find .k-sec .k-after:not(.fd-more) button').length < k, n);
  }
  const no = page.locator('#fd-no [aria-controls="fd-no-list"][aria-expanded="false"]');
  if (await no.count()) {
    await no.click();
    await page.waitForSelector('#fd-no-list .fd-row');
  }
}

/** いま画面にある制度の行：id・組（節の id から）・段階・名前・いつまで・金額・右のボタン */
const readRows = page =>
  page.evaluate(words => {
    const t = el => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
    return [...document.querySelectorAll('#v-find .fd-row[id^="prog-"]')].map(li => {
      const word = t(li.querySelector('.fd-lv'));
      return {
        id: li.id.slice(5),
        group: li.closest('.k-sec').id.replace(/^fd-(all-)?/, ''),
        lv: Object.keys(words).find(k => words[k] === word) || '',
        name: t(li.querySelector('h3')),
        when: t(li.querySelector('.k-when')),
        amt: t(li.querySelector('.k-amt')),
        act: t(li.querySelector('.k-act'))
      };
    });
  }, LV_WORD);

/** 節ごとの見出しの数（いちばん左の大きな数）。{ now: 2, cond: 5, … }：無い節は、入らない */
const sectionCounts = page =>
  page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#v-find .k-sec[id^="fd-"]')].filter(s => s.querySelector('.k-cnt')).map(s => [s.id.replace(/^fd-(all-)?/, ''), parseInt(s.querySelector('.k-cnt').textContent.replace(/[^\d]/g, ''), 10)])));

module.exports = { LV_WORD, FIT, ALL, dueWords, groupRules, openAllRows, readRows, sectionCounts };

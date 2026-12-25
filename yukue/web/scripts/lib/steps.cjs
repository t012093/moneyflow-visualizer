/*
 * サイトの幅の段（px）。画面の CSS の @media・@container と同じ数を、ここ1か所に書く。
 *
 * CSS の段を変えたら、ここの1行を変える。確かめる幅の並びも、「この幅より狭いとき」の分かれ目も、ここから作るので、ほかの所は
 * 変えなくてよい（画面の確かめ scripts/browser-check*.cjs と scripts/checks/ が読む）。
 */

/**
 * 窓の幅で変わる段（上のメニュー・下のメニュー・「AIに聞く」）。
 * どれも「この幅から、広いほうの形になる」数。CSS が max-width で書いているときは、ここの数より 0.02px 小さい（680 なら 679.98px）
 */
const STEP = {
  /** 上のメニューに、サイトの名前「ゆくえ」を出す。これより狭いと印だけ（styles.css：max-width:339.98px） */
  brandName: 340,
  /** 名前といっしょに、印も出す（styles.css：max-width:389.98px） */
  brandBoth: 390,
  /** ことばのメニューと「AIに聞く」を上に出す。これより狭いと、画面の下のメニュー（styles.css・styles/keep.css：max-width:679.98px） */
  words: 680,
  /** 「AIに聞く」を、画面いっぱいではなく右から重ねて開く（styles/chat.css：max-width:719.98px） */
  sheet: 720,
  /** メニューのことばを、短くせずに全部出す（styles.css：max-width:899.98px の .nav-long） */
  full: 900,
  /** 上のメニューの高さを 72px に（styles.css：max-width:1023.98px で 52px） */
  tall: 1024,
  /** 「AIに聞く」を、画面の横に並べて開く。これより狭いと、画面にかぶせる（styles/chat.css：min-width:1180px。state/store.ts の OVERLAY_QUERY） */
  dock: 1180,
  /** 上のメニューのことばの間を広くする（styles.css：max-width:1279.98px） */
  loose: 1280
};

/**
 * 本文の幅（@container main）で変わる段。「AIに聞く」を横に開いていないときは、窓の幅と同じ。
 * これも「この幅から、広いほうの形になる」数（styles/kit.css のはじめの説明）
 */
const COL = {
  /** 行を1列に積むのをやめる（styles/kit.css：@container main の max-width:719.98px。lib/hooks.ts の useStacked） */
  rows: 720,
  /** 見出しを、行の左の列に置く（max-width:1023.98px） */
  side: 1024,
  /** 金額を、名前の下ではなく自分の列に置く（max-width:1240px） */
  amount: 1241,
  /** 列のあいだを、いちばん広くする（max-width:1439.98px） */
  widest: 1440
};

/** 段のすぐ手前の幅（狭いほうの形の、いちばん広いところ） */
const under = step => step - 1;

/** 確かめる幅の並び：小さい順に、同じ幅は1回だけ（段を動かして、ほかの幅と同じになっても、2回は見ない） */
const widths = (...list) => [...new Set(list)].sort((a, b) => a - b);

/** よく使われるスマホの幅（CSS の段ではない。段を動かしても変えない）。320 は、いちばん狭いもの */
const PHONES = [320, 360, 390];

/** 画面ごとの確かめが、1440px と 390px のほかに見る幅：いちばん狭い幅と、形の変わるところ */
const MORE_WIDTHS = widths(320, under(STEP.words), under(COL.rows), COL.rows, STEP.full, COL.side, STEP.dock, COL.amount);

module.exports = { STEP, COL, under, widths, PHONES, MORE_WIDTHS };

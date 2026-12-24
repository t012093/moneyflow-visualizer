/*
 * サイトの幅の段（px）。画面の CSS の @media・@container と同じ数を、ここ1か所に書く。
 *
 * CSS の段を変えたら、ここの1行を変える。確かめる幅の並びも、「この幅より狭いとき」の分かれ目も、ここから作るので、ほかの所は
 * 変えなくてよい（画面の確かめ scripts/browser-check*.cjs と scripts/checks/ が読む）。
 */

/**
 * どれも「この幅から、広いほうの形になる」数。CSS が max-width で書いているときは、ここの数より 0.02px 小さい（920 なら 919.98px）
 */
const STEP = {
  /** ヘッダーに、サイトの名前「ゆくえ」を出す。これより狭いと印だけ（styles.css：max-width:359.98px） */
  brandName: 360,
  /** 名前のとなりに、印も出す（styles.css：max-width:389.98px）。ウォッチの段階の線の札を小さくするのも、これより狭い幅（同じファイル） */
  brandSeal: 390,
  /** ヘッダーの右の余白とロゴの字の間を、つめない（styles.css：max-width:399.98px） */
  roomy: 400,
  /** 名前のあとに「仮称」の札を出す（styles.css：max-width:439.98px） */
  tag: 440,
  /** 「このサイトについて」の情報源の表を、札の並びではなく表の形で出す（styles/about.css：@container main の max-width:599.98px） */
  table: 600,
  /** スマホの形をやめる。これより狭いと、チャットの欄は画面いっぱい、制度をさがすの案内は1行にたたむ
      （styles.css・styles/find.css・updates.css・watch.css・home.css・about.css：max-width:759.98px。views/FindView.tsx の WIDE） */
  phone: 760,
  /** 文字のナビと「AIに聞く」のボタンを出す。これより狭いと、画面の下のタブと、アイコン
      （styles.css・styles/keep.css・chat.css：max-width:919.98px） */
  words: 920,
  /** 文字のナビの間をつめない（styles.css：min-width:920px から max-width:1119.98px までは、つめる） */
  navLoose: 1120,
  /** 「AIに聞く」を、画面の横に並べて開く。これより狭いと、画面にかぶせる（styles.css：min-width:1180px。state/store.ts の OVERLAY_QUERY） */
  dock: 1180,
  /** ヘッダーに、さがす欄を出す。これより狭いと虫めがね（styles.css：min-width:1240px） */
  field: 1240,
  /** ヘッダーの「事業と支出先」に、ことばを出す（styles.css：min-width:1400px） */
  pjName: 1400,
  /** ヘッダーの右側のどのリンクにも、ことばを出す（styles.css：min-width:1560px） */
  names: 1560
};

/** 段のすぐ手前の幅（狭いほうの形の、いちばん広いところ） */
const under = step => step - 1;

/** 確かめる幅の並び：小さい順に、同じ幅は1回だけ（段を動かして、ほかの幅と同じになっても、2回は見ない） */
const widths = (...list) => [...new Set(list)].sort((a, b) => a - b);

/** よく使われるスマホの幅（CSS の段ではない。段を動かしても変えない）。320 は、いちばん狭いもの */
const PHONES = [320, 360, 390];

/** 画面ごとの確かめ（制度をさがす・事業と支出先・さがす）が、1440px と 390px のほかに見る幅：いちばん狭い幅と、形の変わるところ */
const MORE_WIDTHS = widths(320, STEP.table, STEP.phone, under(STEP.words), STEP.words, STEP.dock);

module.exports = { STEP, under, widths, PHONES, MORE_WIDTHS };

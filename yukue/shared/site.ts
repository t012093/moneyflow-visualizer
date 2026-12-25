/**
 * サイトの名前。画面（web）とAIのサーバー（server）の文は、どれもここから名前を取る。
 *
 * 名前を決めるとき・変えるときに書きかえるのは、このファイルと、web/index.html の3か所（題・og:title・読み込んでいるあいだの名前）だけ
 * （手順は docs/publish.md の「名前を決める」）。index.html は、画面のプログラムが届く前に出るので、ここからは読めない。
 * どちらかだけを書きかえると、またはほかのファイルに名前をじかに書くと、テストが知らせる（web/src/lib/site.test.ts）。
 */

/** 名前 */
export const SITE_NAME: string = 'ゆくえ';

/** ページの題で、名前のうしろに付ける札。名前が決まったら '' にする（題の「（仮称）」と「仮の名前です。」の文が、画面から消える） */
export const SITE_TAG: string = '仮称';

/** 名前と札（ページの題の最後と、AIへの指示文に出す） */
export const SITE_TITLE: string = SITE_TAG ? `${SITE_NAME}（${SITE_TAG}）` : SITE_NAME;

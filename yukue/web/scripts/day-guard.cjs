/*
 * きょうの日付に頼る確かめのための、日付またぎの見張り。
 *
 * 画面の確かめ（browser-check.cjs・browser-check-find.cjs）は、はじめに読んだ「きょう」（日本時間の日付）をもとに、
 * 画面に出るはずのもの（「きょうが締切」「あと3日」「きょう取れた」など）を決めている。確かめのあいだに日本時間の0時をまたぐと、
 * 画面の「きょう」だけが次の日になり、きょうの日付に頼る確かめが外れる（CI で実際に起きた：23時58分に始まった確かめが9件失敗）。
 *
 * そこで、失敗があり、かつ、あいだに日付が変わっていたときだけ、その確かめを新しいプロセスではじめからやり直し、その結果を確かめの結果にする
 * （やり直しは、新しい日付のうちに終わる。やり直しは1回だけ）。日付が変わっていないときの失敗は、そのまま失敗にする。
 */
const { spawnSync } = require('child_process');

/** 日本時間の日付（YYYY-MM-DD） */
const jstDay = ms => new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 10);

/**
 * 確かめを始めるときに呼ぶ。file は確かめのスクリプト（__filename）。now は時計（ふつうは渡さない）。
 * 返すもの：
 * - crossed(failed)：失敗（failed 件）があり、始めたときから日付が変わっていて、まだやり直していなければ true
 * - rerun()：同じ確かめを新しいプロセスでやり直し、その終了コードを返す
 */
function dayGuard(file, now = Date.now) {
  const startedOn = jstDay(now());
  return {
    startedOn,
    crossed: failed => failed > 0 && !process.env.YUKUE_CHECK_RERUN && jstDay(now()) !== startedOn,
    rerun() {
      console.log(`\n確かめのあいだに、日本時間の日付が変わりました（${startedOn} → ${jstDay(now())}）。きょうの日付に頼る確かめが外れるので、はじめからやり直します\n`);
      const r = spawnSync(process.execPath, [file, ...process.argv.slice(2)], { stdio: 'inherit', env: { ...process.env, YUKUE_CHECK_RERUN: '1' } });
      return r.status ?? 1;
    }
  };
}

module.exports = { dayGuard, jstDay };

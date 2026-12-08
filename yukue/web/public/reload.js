/*
 * 画面のスクリプトが届かないときの表示（index.html）の「読み込み直してください」を、いまのアドレスのまま（# より後も）読み込み直すリンクにする。
 * 画面のスクリプトとは別の、小さなファイル（ビルドしても名前が変わらない。安全の決まりの「このサイトのスクリプト」）。
 * このファイルも届かなければ、リンクの「?」のとおりに、置き場所から取り直す（そのときは、# より後は消える）。
 */
document.addEventListener('click', function (e) {
  var t = e.target;
  var a = t && t.closest ? t.closest('a[data-reload]') : null;
  if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  location.reload();
});

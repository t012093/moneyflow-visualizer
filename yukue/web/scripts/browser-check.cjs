/**
 * ビルドした画面を、実際のブラウザーで確かめる（Playwright）。
 *
 * 使い方：
 *   npm run build && npx vite preview --port 4173 --strictPort &
 *   npm run browser-check
 *
 * Playwright はこのパッケージの依存には入れていない。別に用意する
 * （npm install --no-save playwright && npx playwright install chromium。ほかの場所にあるなら NODE_PATH で指す）。
 * 環境変数：
 *   YUKUE_URL（既定 http://127.0.0.1:4173/）
 *   YUKUE_ONLY（確かめる部分。コンマで区切る。無ければ全部。下の「部分」）
 *   YUKUE_SHARD（「2/4」なら、確かめることを4つに分けた2つ目だけ。下の「分けて動かす」）
 *   YUKUE_SHOTS（スクリーンショットの保存先。無ければ撮らない）
 *   YUKUE_LABELS（確かめの1件ずつを書き出すファイル。無ければ書かない。直す前と後をくらべるとき用。scripts/lib/kit.cjs）
 *   YUKUE_CHROMIUM_ARGS・YUKUE_CASES（下と、scripts/lib/cases.cjs）
 *
 * 部分：確かめは、画面ごとの部分に分かれている（下の PARTS。1つの部分が scripts/checks/<部分>.cjs）。
 *   ・1つの画面を直しているあいだは、その部分だけを動かせる：YUKUE_ONLY=watch npm run browser-check。2つ以上は YUKUE_ONLY=home,flow。
 *     部分の中の1つのかたまりだけなら、点でつなぐ：YUKUE_ONLY=watch.draft（かたまりの名前は、下の WALK と REST）。
 *     知らない名前を書くと、名前の一覧を出して止まる
 *   ・何も書かなければ全部を、WALK（1440px と 390px・ライトとダークの組ごとに、画面を順に）→ REST の並びで動かす
 *   ・どの部分も、自分の始まりの形を自分で作る（新しい文脈。設定やウォッチが要るなら、そこで入れる）。ほかの部分が先に動いたことには
 *     頼らない。全部のときも、その部分だけのときも、同じことをする
 *   ・ほかの画面の話もいっしょに出るかたまり（ウォッチに足して、ホームで見るなど）は、続けて見ることに意味があるので分けていない。
 *     何の画面の確かめかで、1つの部分に入れてある
 *   ・確かめを足すとき：その部分のファイルに async の関数を書いて module.exports に足す。名前が walk で始まる関数は、大きさ・色の組ごとに
 *     1回、v（scripts/lib/visit.cjs）を受けとる。ほかの名前の関数は1回だけ、R（下の run）を受けとる。WALK・REST に書いていない関数は、
 *     終わりに動くので、このファイルを直さなくてもよい
 *   ・分けて動かす：YUKUE_SHARD=1/4 〜 4/4 を別々に（別の機械か、別の端末で同時に）動かすと、合わせて全部になる。かたまりを順番に配るので、
 *     足したかたまりも、どれかが受け持つ（配るときに名前を書かないので、書き忘れは起きない）。GitHub の CI はこれで動かす
 *   ・どの部分でも使う道具は scripts/lib/kit.cjs、幅の段（760px・920px など。CSS と同じ数）は scripts/lib/steps.cjs、いくつかの部分で
 *     使う作ったデータと画面の開き方は scripts/checks/shared/
 *
 * 見るところ：1440px と 390px、ライトとダークで、
 *   ・コンソールのエラーがない（外へのリクエストはすべて止める。止めたことで出るエラーは別に数える）
 *   ・どの画面でも（事業と支出先・さがす・事業1件・支出先1つも）、ページが横にはみ出さない。ページの題。
 *     よく使われるスマホの幅と、形の変わる幅のすべてで（「AIに聞く」を閉じて・開いて。200%の拡大も）、ことばが切れず、日付や数が途中で折れず、
 *     字が重ならない。h1 は1つで、見出しは段をとばさない。データが届かなくても、画面の箱と h1 が残る
 *   ・ホーム：最初の画面に、何のサイトか・国の予算の大きな数・何年度か・いつ集めたか（電話の幅では、聞く所とさがす所も）／
 *     川の線の数と名前と金額（公表の正確な金額から）／使いみち8つを押すと、内訳・3つの数・10年がその使いみちのものになり、戻っても残る／
 *     事業と支出先の数（収集の記録の held から。数MBの事業のファイルは読まない）／受付中の補助金（線1本が1件。日ごとの件数を足すと全部。
 *     受付前のものがあれば、その数。320〜390px でも数を途中で折らない）／締切と予定／法案のゆくえ（節目ごとの数、線の終わり、止まった法案、
 *     えらんだ法案の経過）／ウォッチの池（数は上のナビとウォッチの画面と同じ）／新しい動き／聞く欄（打ったことばのまま聞く。空なら断る）／
 *     データの新しさ（収集の記録ごと）と情報源の波（取れなかった数だけ点線）／数ごとの出典のリンク／中身の無い節は出さないか、無いと言う
 *   ・ヘッダー：事業と支出先へのリンク、「いまここ」の印、「/」のキーでは何も起きないこと、広い幅の入力欄と狭い幅の虫めがね（自分の欄がある画面は虫めがねだけ）。
 *     320〜1920px・ライトとダーク・「AIに聞く」の開け閉め・変化の数（0・9・99+）で、ヘッダーが重ならない。電話の幅では、押せる範囲が 44px 四方で重ならない。
 *     文字のナビが出る幅（920〜1920px）では、ウォッチの数字を画面のふだんの道すじで「99+」にして（その日のデータにかかわらず）、
 *     どの項目が太字でも、ナビと右側のあいだに、すき間のほか 16px 以上の余裕がある（ヘッダーの余裕）
 *   ・画面が壊れたときの表示（ほかの画面へ移れる）、キーボードで進んだ欄が下のタブにも上のヘッダーにも隠れない
 *   ・このサイトについて：どの数（情報源・載せているもの・掲載中の件数）も日時も、データのファイルを数えたもの（ホームと同じ文）。集められなかった
 *     情報源は、名前とわけをふつうのことばで言い、発表元のページへ行ける。データに書いてある出典と条件、書体と文節の表の著作権の表示が、
 *     みなページにある（BudouX の条件の全文も開く）。収集の記録が遅い・無い・こわれているときは、そう言い、分からない数を言わない。
 *     たたんだ長い文、節へのリンク（#about/<節>。たたんだ本文を開く）、ファイルの名前・応答の番号・英語の略語を見せない。読めなかったデータは、ふつうの名前で
 *   ・さがす：「もっと見る」のあとで1件を開き、「戻る」で戻ると、ことば・種類・広げた行・位置・フォーカスのまま。「AI要約」の札は、AIが書いた題か、
 *     抜き出したAIの要約のあとだけ
 *   ・AIとつなぐ：道具の一覧と数は、サーバーの道具と同じ（yukue/server/connector-tools.json）。公開の場所を入れていないビルドでは、公開していないと
 *     言い、場所を1つも出さない。入れたビルド（確かめの中で、一時のフォルダーに作る）では、その場所をそのまま出し、コピーできる。
 *     コピーできないときは、できなかったと言う
 *   ・お金の流れ：どの使いみち・内訳・財源にも、自分のページ（名前・3つの単位の金額・増減・出典）があり、数字が予算のファイルのとおり／図と表の
 *     数字が同じで、線の数が金額どおり、内訳を足すと元の額（丸めのちがいの中）／年ごとの図の数字／どのアドレスも、その項目か「見つかりません」を開き、
 *     「戻る」で元の場所とフォーカスへ／関連する動きと事業の数と行き先／「AIに聞く」の質問と答えが、その項目のもの（形は browser-check-flow.cjs）
 *   ・制度をさがす：「例でためす」で、あなたに合う制度の一覧が変わる。帯の答えの数は、いちばん上の組の行の数と同じ。組の見出しの数を足すと、
 *     制度の数。行のボタンのことばは、準備の記録のとおりで、押すとその制度の申請の準備が開く。金額・日付・名前は、データのファイルにあるものだけ
 *   ・申請の準備：1枚に並ぶ4つの段階と、押すとその段階へ動くこと、印を付けて数が進むこと（マイページの行の数とも同じ）、
 *     「提出した」と、その取り消し
 *   ・マイページ：準備している申請・提出した申請（一覧から無くなった制度の記録も、数を言う）、「やめる」と「もどす」、保存・読み込みと「すべて消す」
 *   ・「AIに聞く」が質問の例に答え、画面を動かす。どの画面の、どの例も、その画面の名前について、データどおりの数で答え、
 *     ボタンと出典は、あるものを開く（chat.examples）
 *   ・「AIに聞く」は、どこから開いて、どう閉じても、開いた所へフォーカスがもどり、ページは動いていない。かぶさっているあいだは、うしろに
 *     Tab でもポインターでも読み上げでも届かない。ブラウザーの「戻る」では、閉じて、もどった画面を見せる（chat.inPlace）。
 *     小さい電話・キーボードの出た電話・200%の拡大でも、欄と「送信」が見えていて、答えを送って読める（chat.small）。
 *     とても低い窓（400%の拡大・横にした電話）では窓ごと動き、聞いたら答えのはじめが見える（chat.low）。
 *     打ちかけのことばは、閉じても、画面が変わっても、データが遅れて届いても、質問の例を押しても残る（chat.typed）
 *   ・政策の動き（ふだんのページ。checks/changes.cjs）：画面に出るはずのことをデータから別に組み立てて、くらべる。いちばん新しい国会の法案は、
 *     1本も抜けず、1回ずつ、段階に合う節に。いつから・いくらから・いくらに・開いた中の文・公式のリンクは、データのとおり。案には「あと何日」を言わず、
 *     法律にならなかった案は、国会の用語のままにしない。どこでも同じ数（メニュー・見出し・のこりを見るボタン・行）。同じ名前の行は無い。帯の答えは、これからいちばん近く
 *     始まる法律で、始まる日になったら（読み直さなくても）次のものに。1件を指すアドレスは、たたんだ中の行も開いて見せる。中身をまだ書いていない
 *     法案も、題で出る。行を全部開いた形で、320〜1920px に収まる。
 *     題に無い、ふだんの呼び方（「EVの重量税」）でも、「さがす」と、動きの一覧のことばの欄から、その行へ行ける
 *   ・動きの一覧（キーワード、定例の発表も出す、もっと見る、締切、正式な名前、リンク、資料と資料のポイント）と、Jグランツの一覧。
 *     段階はデータにあるときだけ（段階の無い制度の発表には札も並びも出さない。閣議で決めた制度の案件は、決める前の段階を言わない。
 *     閣議で配っただけの資料は、段階も「決定」も言わない）
 *   ・動きの一覧の約束：種類の数・帯の1文の数・「もっと見る」でたどれる行の数・日ごとの節の数が同じ。数に入れていない発表の件数と、えらんでいる条件を帯で言う。
 *     行の段階のことば・点・読み上げと、開いた中の段階の線が、同じ段階を言う。「AI要約」の札は、AIが書いた題か要約のあとだけ（発表元の題には付けない）。
 *     案件のファイルが遅い・読めないあいだは「記録なし」と言わない。320〜1920px で、はみ出さず、字は15px以上、指で使う幅では押すところが44px以上
 *   ・ウォッチ：はじめの一歩（候補の案件・待ち受けの例）→ 案件を足して中身を開く → 待ち受けを保存する
 *     → 制度をさがすで締切をウォッチする → 動きの数がナビ・ホーム・ウォッチでそろう → 「確認ずみにする」で0件
 *     → 読み込み直しても残る → マイページで、すべて消す。案件のファイル（matters.json）が無いときも
 *   ・ウォッチは、ほかの幅（320・390・720・900・1024・1240px と、その1つ手前など）でも、はみ出さず、ヘッダーが重ならず、ことば・日付・金額が途中で折れない
 *   ・ウォッチの約束：帯・上のメニュー・一覧の数が、動きを押しても、外しても、もどしても、確認ずみにしても、いつも同じ。動きは、もう起きたことが
 *     新しい順、そのあとにこれからの締切が近い順。締切は99日先まで日数、その先は日付。外したものは、同じ場所から「もどす」でもどせて、
 *     フォーカスもそこへ。受付の終わった制度は「いま合うもの」に入れない。合うものは20件ずつ開き、ボタンの数はほんとうの数
 *     足しただけでは動きは増えず、あとからデータに載った補助金・案件の出来事・また受付が始まった制度は、前回見た日より前の日付でも知らせる。
 *     都道府県を変えて同じことばで待ち受けると、前のものと入れかわる。待ち受けは100件まで。制度の「次の回を待つ」も
 *   ・段階・公募の状態・AIの札は、どの画面も同じ形とことば：ウォッチの段階の線（着いた段階・進めている段階・いまの段階のことば・その段階に着いた日）、
 *     行の大きさの段階の印（ことばの札と段階の数だけの点）、動きの一覧の開いた中の段階の線、段階の無い発表（段階の線も「次の節目」も出さない）、
 *     AIの札（AIが書いた題のすぐあと。ひとつだけの札は札の説明へのリンク）。320・360・390px の段階の線は、どの句も列に3px以上の余りを持って入る
 *   ・ウォッチの締切（時計を動かして。締切より前に済ませる手順の期限のある制度のデータから、期限の前日・当日・翌日、締切の当日・翌日）：
 *     期限の前は、期限まであと何日かを大きく、何がいつまでかの1文と締切。期限を過ぎたら「あと何日」と言わず、受付中の行のあとに並べ、
 *     制度をさがすの行と同じ注意の文。前回からの動き・ホームの行・チャットの答え・待ち受けに合った行も、同じ日とことば。行の名前から制度をさがすの行を開く
 *   ・保存できないとき（保存を止める設定・空きがない）：設定・ウォッチ・申請の準備のところでそう言い、「保存しました」と言わない。
 *     押したウォッチのボタン（政策の動き）は「ウォッチ中（このタブだけ）」、お金の流れの待ち受けは「（このタブだけ）」、チャットの答えは
 *     保存できなかったと言う（もう一度頼んだとき：すでにウォッチしている・近い条件で待ち受けている、も）。どれも、すぐあとに1行と「ファイルに保存」。
 *     同じ並びの2つのボタンを押しても、1行は1つ。「（このタブだけ）」は、項目を開き直しても、画面を離れてもどっても同じ。
 *     左下の印「保存できていません」から、何が残っていないかと「ファイルに保存」（開くとフォーカスは中へ。キーボードでも）。Esc で閉じる。
 *     保存できるようになったら、印の中の「もう一度保存する」1回で、設定・ウォッチ・申請の準備の記録がぜんぶ残る（keep.again。
 *     書けたように見えて残らない環境でも）
 *     キーボードで進んだ先が、印に隠れない
 *   ・同じブラウザーのタブ：書きかえはほかのタブにも出る。知らせが届いていないタブで押すと、保存されている中身が見ていたものとちがえば、
 *     まず画面をそれにして、押した操作はしない（それを見てから押すと書く）。しなかったときは、押したところに1行
 *     （「ほかのタブで内容が変わったので…」。「保存しました」とは言わない。その場所に1行がない操作は、画面の左下に）。
 *     打った文字・貼りつけた文は落とさない（保存されている記録に、その欄だけ重ねる。ほかのタブの変更が届いても、打っている欄の
 *     ことば・フォーカス・カーソルは動かない：keep.typing。窓の幅が変わっても、「AIに聞く」をとなりに開いて閉じても、残る：keep.forms）。
 *     ひな形の下書きは、全部の欄を1回で書く。
 *     「すべて消す」はほかのタブに届き、知らせが届いていないタブで
 *     えらんである立場・「ウォッチ中」・答えの書き足しを押しても、何も書き戻さない。サーバーなしでは、AIに送る切りかえを出さず、その名前も言わない
 *   ・日付の関数で扱えない日時（とても遠い年）：保存されていても画面は出る。そのファイルは、どこが読めないかを言って断る
 *   ・画面全体が出せないとき：サイトの名前と1文（320px でも名前）、読み込み直す・保存したものを消して始める（消す前にファイルに保存。
 *     「やめる」でフォーカスを戻す）。起動のときに止まったときも
 *   ・どの画面でも（checks/shared/pages.cjs の一覧。使っている人の設定と記録を置いた形と、開いた「AIに聞く」も）：
 *     - いちばん大事なファイルが、4秒おくれる・答えない・こわれているとき：ほんとうのことを1文で言い、読めなかったら「もう一度読み込む」が1つ。
 *       そのあいだもメニューは使え、届けば、読み直さなくても、はじめから届いたときと同じ中身になる
 *     - 書体：見えている字の太さは配っている太さだけ。はじめて開いたときの書体は 1MB 未満で、データのあと。おくれて届いても、読んでいる所は1行より動かない
 *     - 印刷：1440px（「AIに聞く」を開いたまま）と 390px から、ライトとダークから。白い紙に濃い字で、メニュー・ボタンは刷らず、重ならず、はみ出さず、
 *       行・図・表の行は紙の境目で切れず、見出しだけが下に残らず、まとまりの名前と、外へのリンクの番地が読める
 *     - 字は、どの状態（そのまま・指した・フォーカス・えらんだ・押せない）でも地と 4.5 倍（ごく大きい字は 3 倍）以上ちがい、15px より小さくない
 *     - 朱は、もうすぐ・いま動いた・えらんだ流れだけ。失敗や「保存できていません」には使わない。えらんだものは、色のほかにも（線・太さ・ことば）分かる。
 *       意味のある線と印は 3 倍以上。ハイコントラストでも、印・線・えらんだ形・フォーカスの枠が残る
 *     - 押すところは、320px と 390px で 44px 四方、マウスの広い幅で 24px 四方より小さくない
 *   ・読み上げの名前：行き先のちがうボタン（押すと開く <summary> も）が、同じ名前にならない（across.names。同じ題の法案を2つ追っていて、同じ日に同じことが起きた人の画面で）
 *   ・制度の行（制度をさがす・マイページ・ウォッチの締切・申請の準備の記録）は、どの一覧でも同じ形（across.rows）
 *   ・一覧ののこりを出すボタンは、使うページと順位の一覧のどこでも、同じ形で、最後の行の線から 24px（across.rests）
 *   ・行の終わり：どの行も、離さないことば（「に関する」「パブリック・コメント」、短いかっこ書き など）の途中で終わらず、外のサイトの矢印は
 *     名前の終わりの字のとなり（across.phrases）。上のメニューの左右のはしは本文とそろい（header.edges）、低い画面では上下のメニューがいっしょに流れ
 *     （header.low）、横に流れるメニューは、続きのある側がうすく、キーボードで移った項目が見える所に来る（header.rows）
 *   ・日付の書き方（決まりの形・曜日・「あとN日」）は、別のスクリプト：npm run browser-check-dates
 * 測るのは、サイトの書体が入った状態（scripts/lib/faces.cjs）。代わりの書体（書体のスタイルシートを空で答える）でも、
 * 320px と 1440px で、どの画面もはみ出しとヘッダーの重なりをもう一度見回す。
 */
const { chromium } = require('playwright');
const { dayGuard } = require('./day-guard.cjs');
const faces = require('./lib/faces.cjs');
const cases = require('./lib/cases.cjs');
const { pinOf } = require('./lib/pin.cjs');
const { BASE, SIZES, SCHEMES, check, skip, inPart, tally, failures, skipped, useFaces, getJson, jst, todayJst } = require('./lib/kit.cjs');
const { visit } = require('./lib/visit.cjs');

/**
 * Chromium に足す起動の引数（空白で区切る）。GitHub の CI の Chromium は、字の位置を整数の px にそろえて描く（手元の既定は、そろえない）。
 * CI と同じ描き方で見るには YUKUE_CHROMIUM_ARGS=--font-render-hinting=full（字の幅に左右される確かめが、CI でだけ落ちるのを手元で見られる）
 */
const CHROMIUM_ARGS = (process.env.YUKUE_CHROMIUM_ARGS || '').split(/\s+/).filter(Boolean);

/** 部分の名前と、何を見るか */
const PARTS = {
  load: '読み込みと、どの画面も開くこと（はみ出し・題・見出しの順・字の重なり。すべての幅で）、戻る・進む、昔のアドレス',
  home: 'ホーム',
  header: 'ヘッダー（ナビ・さがす欄・変化の数・押せる範囲）と、狭い幅の下のタブ',
  flow: 'お金の流れ',
  changes: '政策の動き（ふだんのページ：何が、いつから、いくらに変わるか）',
  updates: '動きの一覧（政策の動きの、全部の動きと絞り込み）',
  watch: 'ウォッチ',
  find: '制度をさがす',
  me: 'マイページ',
  apply: '申請の準備',
  chat: 'AIに聞く（かんたん応答）',
  about: 'このサイトについて',
  connect: 'AIとつなぐ',
  search: 'さがす',
  across: 'どの画面でも同じこと（受付中の補助金の数・新しいタブのひと言・同じ名前のボタンがないこと・制度の行の形・一覧ののこりを出すボタンの形・行の終わり・締切の時刻をまたぐとき）',
  keep: '保存できないとき、ほかのタブ、扱えない日時',
  states: 'スクリプトやデータが届かない・読めないとき（どの画面でも、おそい・答えない・こわれている）、画面が壊れたとき、知らない画面の名前',
  fonts: '書体（配っている太さだけか、代わりの書体でのはみ出し、読みに行く時期と量、おくれて届いたときの動き）',
  print: '印刷（どの画面も、A4 の紙で）',
  forced: '字の濃さと大きさ（どの状態でも）、色の意味、線と印の見やすさ、ハイコントラスト、押す範囲（指でもマウスでも）'
};

/** 大きさ・色の組ごとに見るかたまり（部分.関数の名前）。この順に */
const WALK = [
  'load.walk', 'home.walk', 'header.walk', 'flow.walk', 'changes.walk', 'updates.walk', 'watch.walk', 'find.walk', 'me.walk', 'apply.walk', 'chat.walk', 'chat.walkNames',
  'about.walk', 'connect.walk', 'load.walkBack'
];
/** 1回だけ見るかたまり。この順に（はじめの行は、作ったデータを、それぞれの画面で） */
const REST = [
  'home.made', 'updates.made', 'find.made', 'about.made', 'chat.made', 'about.sources',
  'updates.calls', 'chat.calls', 'flow.calls', 'search.calls', 'watch.calls', 'find.calls', 'home.calls', 'home.callsAgenda',
  'updates.cutoffs', 'flow.cutoffs', 'chat.cutoffs', 'watch.cutoffs', 'watch.cutoffChips',
  'home.midnight', 'updates.midnight', 'watch.midnight', 'watch.noFile', 'about.noFile',
  'updates.notHere', 'find.notHere', 'watch.notHere', 'flow.notHere', 'states.notHere', 'apply.notHere',
  'across.grantCounts', 'home.grantsSoon', 'watch.sizes', 'watch.track',
  'watch.stages', 'search.stages', 'updates.stages', 'watch.stopped', 'watch.moved', 'watch.undo', 'watch.matches', 'watch.pressWords', 'watch.unread', 'watch.laws', 'watch.tabOrder', 'watch.others', 'watch.news', 'watch.wait', 'home.stopped', 'updates.stopped',
  'watch.draft', 'header.sizes', 'header.room', 'home.figures', 'home.askBrief', 'home.manyBills',
  'states.crash', 'keep.saving', 'keep.again', 'keep.tabs', 'keep.typing', 'keep.forms', 'keep.farDates', 'states.shell', 'search.back', 'header.focusTop', 'header.hitAreas', 'header.focusTabs', 'header.edges', 'header.low', 'header.rows', 'watch.cutoffDays',
  'fonts.fallback', 'fonts.afterData', 'fonts.weights', 'fonts.firstVisit', 'states.boot', 'states.failed', 'states.everyMain', 'find.failed', 'about.failed', 'states.silent',
  'watch.late', 'home.failed', 'watch.lateStand', 'watch.hold', 'home.hold', 'home.even', 'chat.late', 'chat.panel', 'chat.examples', 'chat.inPlace', 'chat.small', 'chat.low', 'chat.typed', 'about.late',
  'updates.numbers', 'updates.hidden', 'updates.sameStep', 'updates.marks', 'updates.matters', 'updates.fit',
  'updates.address', 'updates.firstScreen', 'updates.pointed', 'updates.place', 'updates.wheel', 'find.reveal', 'find.lists', 'updates.reveal', 'watch.reveal',
  'find.acts', 'find.facts', 'find.sizes', 'me.undo', 'me.wipe', 'me.states', 'me.stay', 'me.nextStep', 'apply.order', 'apply.sent',
  'across.newTab', 'across.names', 'across.menus', 'across.pressed', 'across.rows', 'across.phrases', 'across.squeezed', 'across.rests', 'print.paper', 'forced.words', 'forced.colours', 'forced.notRed', 'forced.forced', 'forced.press', 'states.loading'
];

/** 'watch.draft' → その関数 */
const blocks = new Map();
for (const part of Object.keys(PARTS)) for (const [name, fn] of Object.entries(require(`./checks/${part}.cjs`))) blocks.set(`${part}.${name}`, fn);
const isWalk = id => /\.walk/.test(id);
for (const id of [...WALK, ...REST]) if (!blocks.has(id)) throw new Error(`WALK・REST に書いてある ${id} が、scripts/checks/${id.split('.')[0]}.cjs にありません`);
for (const id of blocks.keys()) if (!WALK.includes(id) && !REST.includes(id)) (isWalk(id) ? WALK : REST).push(id);

/** YUKUE_ONLY の名前（部分か、部分.かたまり）。何も無ければ null（全部）。知らない名前があれば、一覧を出して止まる */
function chosen() {
  const names = (process.env.YUKUE_ONLY || '').split(/[\s,、]+/).filter(Boolean);
  if (!names.length) return null;
  const unknown = names.filter(n => !Object.hasOwn(PARTS, n) && !blocks.has(n));
  if (unknown.length) {
    console.error(`YUKUE_ONLY に、知らない名前があります：${unknown.join('、')}`);
    if (unknown.includes('projects')) console.error('「事業と支出先」の確かめは、別のスクリプトです：npm run browser-check-projects');
    console.error('\n書ける名前（コンマで区切って、2つ以上も。点のあとまで書くと、そのかたまりだけ）：');
    for (const [part, what] of Object.entries(PARTS)) console.error(`  ${part.padEnd(8)} ${what}\n           ${[...blocks.keys()].filter(id => id.startsWith(part + '.')).join('  ')}`);
    process.exit(1);
  }
  return names;
}
const ONLY = chosen();
const isOn = id => !ONLY || ONLY.includes(id) || ONLY.includes(id.split('.')[0]);

/** YUKUE_SHARD=2/4 → { n: 2, of: 4 }。無ければ null（分けない）。形がちがえば止まる（黙って全部や0件にしない） */
function shardOf() {
  const text = (process.env.YUKUE_SHARD || '').trim();
  if (!text) return null;
  const [, n, of] = (/^(\d+)\/(\d+)$/.exec(text) || []).map(Number);
  if (!(n >= 1 && n <= of)) {
    console.error(`YUKUE_SHARD は「1/4」のように書きます（1つ目から4つ目まで）。いまは「${text}」です`);
    process.exit(1);
  }
  return { n, of };
}
const SHARD = shardOf();

/** 動かすことの並び：大きさ・色の組ごとに WALK を順に、そのあと REST。分けて動かすときは、並びの順に1つずつ配る */
const STEPS = [...SIZES.flatMap(size => SCHEMES.flatMap(scheme => WALK.map(id => ({ id, size, scheme })))), ...REST.map(id => ({ id }))]
  .filter(s => isOn(s.id))
  .filter((_, i) => !SHARD || i % SHARD.of === SHARD.n - 1);

async function run() {
  const data = {
    budget: await getJson('budget/fy2026.json'),
    updates: await getJson('updates/latest.json'),
    programs: await getJson('programs/curated.json'),
    briefing: await getJson('briefing.json').catch(() => null),
    jgrants: await getJson('programs/jgrants.json').catch(() => ({ items: [] })),
    run: await getJson('runs/latest.json').catch(() => null),
    datasets: await getJson('runs/datasets.json').catch(() => null),
    matters: await getJson('matters.json').catch(() => null),
    rs: await getJson('rs/index.json').catch(() => null),
    payees: await getJson('rs/payees.json').catch(() => null),
    // 1件の事業（下の deepViews）の、くわしい中身
    rsFirst: await getJson('rs/detail/000.json').then(f => f.items[0]).catch(() => null)
  };
  /** 1件の事業と、1つの支出先（どの設定でも開いて、はみ出さないかと題を見る） */
  const deepViews = [];
  if (data.rs && data.rs.projects.length) deepViews.push({ view: 'project', id: data.rs.projects[0].id, name: data.rs.projects[0].n, kind: '事業' });
  if (data.payees && data.payees.items.length) deepViews.push({ view: 'payee', id: data.payees.items[0].id, name: data.payees.items[0].n, kind: '支出先' });
  // 確かめの「いま」は、データの日（lib/pin.cjs の pinOf）。日時の書かれていないデータだけのときは、始めたときの時計から（そう言う）。
  // どちらでも、どの文脈にも画面の時計を入れる（時計を進めて数える確かめを、データにかかわらず見る。pinned は、いつも入っている）
  const stamped = pinOf(data);
  const pinned = stamped ?? Date.now();
  const NOW_MS = pinned;
  const today = jst(new Date(NOW_MS).toISOString()).ymd;
  const visible = data.updates.items.filter(u => !u.noise);
  const noise = data.updates.items.length - visible.length;
  console.log(
    `data: updates ${data.updates.items.length}（noise ${noise}）, jgrants ${data.jgrants.items.length}, sources ${data.run ? data.run.sources.length : '-'}, today(JST) ${today}`
  );
  if (stamped != null) console.log(`画面の時計は、データの日時に合わせます：${new Date(NOW_MS).toISOString()}（日本時間 ${today}。実際の日付は ${todayJst()}）`);
  else console.log(`！！ データに日時が無いので、画面の時計は、始めたときの時計から進めます：${new Date(NOW_MS).toISOString()}（締切に頼る確かめは、実際の日付で決まります）`);

  if (ONLY) console.log(`確かめる部分：${ONLY.join('、')}（YUKUE_ONLY）`);
  if (SHARD) console.log(`${SHARD.of}つに分けた${SHARD.n}つ目：かたまり ${STEPS.length} 個（YUKUE_SHARD）`);

  const browser = await chromium.launch({ args: CHROMIUM_ARGS });
  if (CHROMIUM_ARGS.length) console.log(`Chromium に足した引数：${CHROMIUM_ARGS.join(' ')}`);
  // どの文脈も、サイトの書体が入った状態で測る（ここで1回だけ準備する。えらんだブロックだけ faces で別の状態にする）。
  // 時計の準備より先に置く（書体の init script が、時計を差しかえる前の本物のコマを覚える）
  const F = await faces.prepare(browser, { bases: [BASE], check, skip });
  useFaces(F.settle);
  // どの文脈も、時計を NOW_MS から始める（時間は、そこから実際の速さで進む）。自分で時計を動かす確かめは、その中で setFixedTime・install を呼ぶ
  if (pinned != null) {
    const plainContext = browser.newContext.bind(browser);
    browser.newContext = async (...args) => {
      const c = await plainContext(...args);
      await c.clock.install({ time: NOW_MS });
      return c;
    };
  }

  /** どの部分も使う：ブラウザー・データ・きょう（確かめの「いま」の日）など */
  const R = { browser, F, data, today, NOW_MS, pinned, visible, noise, deepViews };
  /** かたまりの名前 → かかった時間（ミリ秒）。長いものを、終わりに言う */
  const took = new Map();
  /** 1つのかたまりを行う。途中で止まったら（待っていたものが出ない、など）、失敗に数えて、次のかたまりへ進む */
  const doBlock = (id, fn) =>
    inPart(id.split('.')[0], async () => {
      const from = Date.now();
      try {
        await fn();
      } catch (e) {
        check(id, '途中で止まらずに、終わりまで確かめる', false, String((e && e.stack) || e));
        for (const c of browser.contexts()) await c.close().catch(() => undefined);
      }
      took.set(id, (took.get(id) || 0) + Date.now() - from);
    });

  // 大きさ・色の組ごとに画面を順に、そのあと、1回だけ見るもの（STEPS の並び）
  const summary = new Map();
  for (const { id, size, scheme } of STEPS) {
    if (!size) {
      console.log(`\n〔${id}〕`);
      await doBlock(id, () => blocks.get(id)(R));
      continue;
    }
    const v = visit(R, size, scheme);
    console.log(`\n== ${v.where}　${id} ==`);
    await doBlock(id, async () => {
      await blocks.get(id)(v);
      const { where, errors, blockedExternal } = await v.close();
      const sum = summary.get(where) || { errors: 0, blockedExternal: new Set() };
      sum.errors += errors;
      for (const host of blockedExternal) sum.blockedExternal.add(host);
      summary.set(where, sum);
    });
  }

  await browser.close();
  F.report();
  cases.report();

  console.log('\n---- まとめ ----');
  for (const [where, s] of summary) {
    console.log(`${where}: コンソールのエラー・警告 ${s.errors} 件 ／ 止めた外へのリクエスト ${[...s.blockedExternal].join(', ') || 'なし'}`);
  }
  if (skipped.length) {
    console.log(`\n！！ データが足りずに見られなかった確かめ ${skipped.length} 件（失敗には数えない）：`);
    for (const s of skipped) console.log('  - ' + s);
  }
  const done = [...tally.parts].filter(([name]) => Object.hasOwn(PARTS, name));
  const scope = [ONLY && `YUKUE_ONLY=${ONLY.join(',')}`, SHARD && `YUKUE_SHARD=${SHARD.n}/${SHARD.of}`].filter(Boolean).join('・') || '全部';
  console.log(`\n動かした部分 ${done.length}（${scope}）：`);
  for (const [name, t] of [...done, ...[...tally.parts].filter(([name]) => !Object.hasOwn(PARTS, name))]) {
    console.log(`  ${name.padEnd(Object.hasOwn(PARTS, name) ? 8 : 6)} 確認 ${String(t.checks).padStart(4)} 件、うち失敗 ${t.failed} 件${t.ms ? `　${Math.round(t.ms / 1000)} 秒` : ''}`);
  }
  const long = [...took].sort((a, b) => b[1] - a[1]).slice(0, 8);
  console.log(`時間のかかったかたまり：${long.map(([id, ms]) => `${id} ${Math.round(ms / 1000)}秒`).join('、')}`);
  console.log(`確認 ${tally.checks} 件、うち失敗 ${failures.length} 件${skipped.length ? `、見られなかった確かめ ${skipped.length} 件` : ''}`);
  if (failures.length) {
    for (const f of failures) console.log('  - ' + f);
    process.exitCode = 1;
  }
}

// 確かめのあいだに日本時間の日付が変わって失敗したときだけ、はじめからやり直す（scripts/day-guard.cjs）
const day = dayGuard(__filename);
run()
  .then(() => {
    if (day.crossed(failures.length)) process.exitCode = day.rerun();
  })
  .catch(e => {
    console.error(e);
    process.exit(day.crossed(1) ? day.rerun() : 1);
  });

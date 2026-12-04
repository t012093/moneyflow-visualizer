# ゆくえ（仮称）の画面

国のお金の流れと政策の動きを見せる画面です。React 19 + TypeScript（strict）+ Vite で作っています。
見た目・文言・動きは `design/yukue-sample/index.html`（1ファイルの試作）を写したもので、データだけは埋め込まずに `yukue/data` の JSON から読み込みます。

UIの部品集、グラフのライブラリ、ルーターは使っていません（流れ図も試作と同じく手書きです）。

## 動かす

Node.js 22.12 以上が必要です。

```bash
cd yukue/web
npm install

npm run dev        # 開発サーバー（http://127.0.0.1:5173/）
npm run build      # 型検査をしてから dist/ に書き出す
npm run preview    # dist/ を手元で配信する（http://127.0.0.1:4173/）

npm test           # 単体テスト（Vitest）
npm run typecheck  # 型検査だけ
```

`dist/` は、どのパスに置いても動きます（`base: './'`。資産もデータも相対パスで参照します）。

## データはどこから来るか

画面は、開いたときに次の8つを取りに行きます（一覧は `src/data/files.json`）。

| 取りに行く先 | 元のファイル | 無いとき |
| --- | --- | --- |
| `data/budget/fy2026.json` | `yukue/data/budget/fy2026.json` | 読み込みの失敗として知らせる |
| `data/updates/latest.json` | `yukue/data/updates/latest.json` | 同上 |
| `data/programs/curated.json` | `yukue/data/programs/curated.json` | 同上 |
| `data/briefing.json` | `yukue/data/briefing.json` | 重要度の高い動きを3件出す |
| `data/calendar.json` | `yukue/data/calendar.json` | 動きに書かれた締切だけを出す |
| `data/programs/jgrants.json` | `yukue/data/programs/jgrants.json` | 「受付中の補助金は、いまのところありません」 |
| `data/runs/latest.json` | `yukue/data/runs/latest.json` | 「このサイトについて」にその旨を出す |
| `data/matters.json` | `yukue/data/matters.json` | 段階の付いた動き（国会の議案と、人が書いた動き）から案件を組み立てる。無いこと（404 や HTML が返るとき）は知らせない。こわれているときだけ「このサイトについて」に出す |

データの形は `yukue/shared/types.ts`（収集システムと共有）です。読み込むときに形を確かめ、こわれた項目は1件ずつ捨てます（`src/data/load.ts`）。

- **開発サーバー**は、`yukue/data` をそのまま `/data` として返します。収集をやり直したら、画面を読み込み直すだけで反映されます（`vite.config.ts`）
- **ビルド**の前には `npm run sync-data` が動き、上の8つのうち、あるものを `public/data` に写します（無くてよいものが無いときは、その旨を出すだけです）。`public/data` は写しなので git には入れません（`.gitignore`）
- 収集システムの内部の記録（`data/state`）と保管分（`data/updates/archive`）は、どちらの場合も配信しません

## 中身

```
src/
  main.tsx, App.tsx        入口。データを読み込み、いまの画面を出す（切り替えは URL の #）
  styles.css               スタイル。試作の <style> をそのまま写し、追加分は末尾にまとめた
  content.ts               画面に固定で出す文言と選択肢
  types.ts                 yukue/shared/types.ts の型を取り次ぐ
  data/
    files.json             読み込むファイルの一覧（sync-data と開発サーバーも同じものを使う）
    load.ts                読み込みと、形の確認
    model.ts               索引、金額の書式、分野の色
  lib/                     画面に依らない計算（どれも単体テストあり）
    flowModel.ts           流れ図の内容（全体：財源 → 一般会計 → 使いみち ／ 内訳：分野 → 内訳）
    flowLayout.ts          流れ図の配置（四角・帯・ラベルの位置。入らないラベルは2行に、長い名前は折り返して3行に。それでも入らなければ横スクロール）
    flowNav.ts             えらんだ項目とアドレス（#flow/項目）の決まり。チャットなどが内訳を開くときも、図の上で開いたときと同じアドレス
    flowDetail.ts          説明の欄と表：出典と資料の場所、前年度の当初予算からの増減（データの正確な金額の差だけ。推移の丸めた値からは出さない）
    format.ts, dates.ts    金額と日付の書き方（日付は日本時間）
    updates.ts, jgrants.ts 動きと補助金の並べ方・絞り込み、ホームに出す分
    matters.ts             案件（matters.json、無ければ段階の付いた動きから組み立てる）と、動きから案件を引く索引
    watch.ts               ウォッチ：保存する形、ことばを条件に読みかえる規則（standPhrase・readCond）、
                           条件に合うもの（hitsOf）と合った理由、前回見たときからの変化の数え方、締切の並べ方
                           （締切より前に済ませる手順、たとえば書類の発行依頼の期限がまだなら、その日で並べて言う）
    profile.ts, match.ts   プロフィールと、制度に合うかどうかの判定（条件は、制度のデータの rules）
    projects.ts, project.ts 事業と支出先：一覧の絞り込み・並べ方・全体の姿、1つの事業の数字と「お金のゆくえ」の棒、1つの支出先
    search/                さがす：7種類のデータをまとめて引く（engine.ts が照合と並べ方、corpora.ts が種類ごとの読み方と行き先、
                           arg.ts がアドレス、view.ts が画面のことば、more.ts が「もっと見る」で広げた行数を「戻る」のあとも残す）
    apply.ts, storage.ts   申請の準備の記録、この端末への保存
    api.ts                 サーバー（yukue/server）の場所（VITE_YUKUE_API）と、断られたときの読み方
    connector.ts           「AIとつなぐ」：公開したコネクターの場所（VITE_YUKUE_MCP_URL）、手元で動かすコマンド、
                           道具の一覧（yukue/server/connector-tools.json をそのまま読む）
  state/
    store.ts               画面の状態と操作（試作の st・pf・apps・ウォッチと、それを書きかえる関数）
    context.ts             React から使うための入口（Context とフック）
  chat/
    types.ts               ChatProvider（答え手の約束ごと）と ViewAction（画面を動かす操作）
    local.ts               かんたん応答：手元の規則で答える。使いみちか財源かは、予算の名前（分野・内訳・財源）で見分ける
    watch.ts               かんたん応答のうち、ウォッチの話（「決まったら教えて」「締切が近いものは？」など）。ほかの規則より先に見る
    remote.ts              サーバーのAIが答える provider（POST /api/chat を Server-Sent Events で受ける。sse.ts が読み方）。
                           AIにつながらないときは、かんたん応答が代わりに答える
    request.ts             送るもの（会話の上限、設定の要約）
    texts.ts               だれが答えるか（見出しの札・入力欄の下の1行・答えの印）と、知らせの文
    controller.ts          会話の進行。答えを少しずつ（1こまに1回まで）出し、画面も動かす。AIにつながるか（unknown・up・down）を持つ
    actions.ts, screen.ts  操作の実行、「いま見ている画面」と質問の例
  components/              ヘッダー、AIに聞く、流れ図、小さな図、アイコン
    WatchBits.tsx          ほかの画面に置くウォッチの部品（「ウォッチする」「締切をウォッチ」「この分野の補助金を待ち受ける」、まだ決まっていないこと）
    reveal.ts              画面の中の1件まで動かし、フォーカスを移して、しばらく枠を付ける
    aboutSection.ts        「このサイトについて」の節（#about/<節の id>）へ動かす。たたんだ本文は開いてから
    ProjectsOfCats.tsx     予算の区分（主要経費）に入っている事業の一覧。お金の流れの画面に置く部品
    RsBits.tsx             事業と支出先の画面で共通に使う部品（数字の札、横棒、出典）
    ShellBoundary.tsx      画面全体の受け皿（ナビや起動の組み立てで止まっても、白い画面にしない）
    Unsaved.tsx            このブラウザーに保存できていないことを言う印と、変えたところの1行（「ファイルに保存」つき）
    AiSwitch.tsx           「設定の要約をAIに送る」の切りかえ（マイページ・申請の準備・AIに聞く）
  views/                   ホーム、お金の流れ、政策の動き、制度をさがす、ウォッチ、マイページ、申請の準備、AIとつなぐ、このサイトについて
    WatchView.tsx          ウォッチ（#watch）：前回からの変化、追っている案件、待ち受け、締切、分野をまとめて追う
    ProjectsView.tsx       事業と支出先（#projects）：全体の数字、府省ごと・主要経費ごとの順位、事業の一覧と支出先の一覧
    ProjectView.tsx        1つの事業（#project/<予算事業ID>）：数字、お金のゆくえ、支出先、年ごとの推移、目的と概要
    PayeeView.tsx          1つの支出先（#payee/<法人番号>）：記載された支出額と、支払った事業
    SearchView.tsx         さがす（#search/<ことば>）：種類ごとにまとめた結果、絞り込み、読み込みに失敗したときのやり直し
  styles/                  画面ごとのスタイル（projects.css、search.css、watch.css）。全体のものは styles.css
scripts/
  sync-data.mjs            yukue/data → public/data
  browser-check.cjs        ビルドしたものを実際のブラウザーで確かめる（下を参照）
  browser-check-projects.cjs  事業と支出先の3つの画面と、部品「この区分の事業」を確かめる
  browser-check-search.cjs    さがすの画面を確かめる
  browser-check-chat.cjs   「AIに聞く」と「AIとつなぐ」を、3つの作り方でビルドして確かめる（下を参照）
  fake-chat-server.cjs     browser-check-chat が使う、にせのサーバー（記録した答えを返す。ビルドした画面も出す）
  record-chat-streams.mjs  本物のサーバーのコードで答えを記録する（src/test/chat-streams.json。npm run record-chat）
  projects-cats.html       部品「この区分の事業」だけを出す、開発サーバー用のページ（ビルドには入らない。src/dev/catsDemo.tsx）
```

### 「AIに聞く」とサーバー

ビルドのときに `VITE_YUKUE_API` にサーバー（`yukue/server`）の場所を入れると、サーバーのAIが答えます（`App.tsx` が `createRemoteProvider` をえらぶ）。https の URL だけを使います（手元で試すときだけ、localhost・127.0.0.1 の http も使えます）。
入れなければ、決まった規則で答える「かんたん応答」（`chat/local.ts`）が答え、どこにも送りません。

```bash
VITE_YUKUE_API=http://127.0.0.1:8787 npm run build
```

だれが答えるかは、いつも本当のことを、見出しの札・入力欄の下の1行・答えのいちばん上の印の3か所で示します（`chat/texts.ts` の `whoAnswers`）。

- 開いたとき、サーバーの `/healthz` を1回読みます。AIの鍵があれば札は「AIが回答」、鍵がない・届かないときは「かんたん応答」と「AIにつながりません」です（読んでいるあいだは「確かめています」）
- AIにつながらないとき（503 `not_configured`、通信の失敗など）は、その質問にかんたん応答が答え、答えのいちばん上に「かんたん応答」と「AIにつながらないため、代わりに答えました。」を出します。AIの答えがまた届けば、「AIが回答」に戻ります
- 設定の要約は、「設定の要約をAIに送る」をオンにしたときだけ送ります。はじめはオフです。設定のファイルから読み込んだときも、オフになります。送るのは、AIに聞くとき（AIにつながると分かっているときだけ）と、AIに下書きを頼むときです。オフでも、かんたん応答と、合う制度の判定には、このブラウザーの中で設定を使います。そのときは、どこにも送りません。切りかえ（`components/AiSwitch.tsx`）は、マイページ・申請の準備・「AIに聞く」の入力欄の上（AIが答えて、立場をえらんでいるとき）に出し、送る要約を1行で見せます
- 答えの文がなかった質問（控えた・使いすぎ・文が届く前に止めた）は、次の質問といっしょに送り直しません。AIが答えを控えたときも、すでに画面を動かした操作のボタンは残します

送るもの・受け取るもの、断られたときの扱いは [`../docs/server.md`](../docs/server.md) の「「AIに聞く」の受け口」にあります。

### 「AIとつなぐ」

道具の一覧は、サーバーの道具の定義から書き出した `yukue/server/connector-tools.json` をそのまま読みます。道具を変えたら、`yukue/server` で `npm run tools-json` を動かしてからビルドします（ずれていると、サーバーのテストが失敗します）。
公開したコネクターの場所は、ビルドのときの `VITE_YUKUE_MCP_URL` に入れます（https。手元で試すときだけ、localhost・127.0.0.1 の http も使えます）。入れなければ「いまは公開していません」と出し、手元のパソコンで動かす方法だけを出します。

### 書体

画面の書体は、このサイトから配ります（`src/fonts.ts`。ほかの会社のサーバーには取りに行きません）。ふだんのビルドでは、書体のファイル（woff2）がおよそ690個、合わせて11MBほど `dist/assets` に入ります。ブラウザーが取りに行くのは、ページに出てくる文字の分だけです。

置き場所によっては、そんなに多くのファイルを置けないことがあります。そのときは、ビルドのときに `VITE_YUKUE_FONTS=none` を入れると、書体のファイルも書体の CSS も出しません（`src/main.tsx` が `src/fonts.ts` を読まない。決めるのは `src/lib/fontCss.ts` の `bundlesFonts`）。画面は CSS の代わりの書体（ヒラギノ・游ゴシック・メイリオなど、見る人の端末にある書体）か、置き場所のページが自分で用意した書体で出ます。「このサイトについて」も、そのときは書体を配っているとは言いません。

```bash
VITE_YUKUE_FONTS=none npm run build
```

配っている書体と、使う条件（「このサイトについて」の書体の行と、`src/lib/about.ts` の `FONT_CREDITS` は、この表と同じです。テストで確かめます）：

| 書体 | 著作権の表示（パッケージの LICENSE の1行目） | 使う条件 | パッケージ |
|---|---|---|---|
| IBM Plex Sans JP | Copyright 2018 IBM Corp. | OFL-1.1 | `@fontsource/ibm-plex-sans-jp` 5.3.1 |
| IBM Plex Mono | Copyright 2017 IBM Corp. | OFL-1.1 | `@fontsource/ibm-plex-mono` 5.3.0 |
| Zen Old Mincho | Copyright 2021 The Zen Old Mincho Project Authors | OFL-1.1 | `@fontsource/zen-old-mincho` 5.3.1 |

- 使う条件は SIL Open Font License, Version 1.1 です。どのパッケージの LICENSE も、3行目が「This Font Software is licensed under the SIL Open Font License, Version 1.1.」で、そのあとに全文があります。`package-lock.json` の `license` も `OFL-1.1` です
- LICENSE に書かれた条件の案内の場所は `http://scripts.sil.org/OFL` です。「このサイトについて」からは、同じ場所の https（https://scripts.sil.org/OFL）にリンクします（2026年12月3日に確かめたところ、https://openfontlicense.org/ へ転送されます）
- パッケージの版を上げたときは、この表の版と、LICENSE の1行目が変わっていないかを確かめます

### この端末に保存するもの

`localStorage` に保存します：`yukue.profile`（プロフィール）、`yukue.apps`（申請の準備の記録）、`yukue.dock`（AIに聞くを開いているか）、`yukue.watch`（ウォッチ：追っている案件、待ち受けの条件、締切、追う分野、前回見た時刻）。アカウントはありません。ほかの端末へは、マイページの「ファイルに保存」で作ったファイルを、移した先の「ファイルから読み込む」で読み込んで移します。

- 書くたびに読み返して、保存に届いたかを確かめます（`src/lib/storage.ts`）。届かなかったとき（保存を止める設定・空きがない）は、中身をこのタブの中にだけ残し、変えたところ（マイページの設定・ウォッチ・申請の準備。「ウォッチする」「締切をウォッチ」は、押したボタンが「ウォッチ中（このタブだけ）」と言い、すぐあとに「ファイルに保存」を出します。「AIに聞く」でウォッチに足したときは、答えがそう言います）と、画面の左下の小さな印「保存できていません」でそう言います。印を押すと、何が残っていないかと「ファイルに保存」が出ます（`src/components/Unsaved.tsx`）。そのあいだは「保存しました」と出しません
- 同じブラウザーのほかのタブとそろえます。ほかのタブの書きかえと「すべて消す」は、`storage` の知らせ（と、タブに戻ったとき）で画面に出します。書く前にも、いま保存されている中身を読み直します。知らせを取りこぼしていて中身がちがえば、いまの中身を画面に出し、古い画面に向けた操作（切りかえ・外す・書きかえ）はしません（押し直せば、いまの中身に対して行います）。足すだけの操作（ウォッチに足す・申請の準備を始める）は、いまの中身に重ねます。「すべて消す」のあと、ほかのタブが前の中身を書き戻すことはありません（`src/state/store.ts`）
- 設定のファイルは、「設定の要約をAIに送る」を持ち運びません。読み込むと、いつもオフです（`src/lib/backup.ts`）
- 保存された値や読み込んだファイルに、画面の日付の関数で扱えない日時があっても止まりません。ファイルは、どこが読めないかを言って断り、保存された値は直すか捨てて読みます。それでも画面を出せないときは、画面全体の受け皿（`src/components/ShellBoundary.tsx`）が、サイトの名前と1文、「読み込み直す」と「保存した設定を使わずに始める」（消す前に、まだ読めるならファイルに保存できる）を出します
ウォッチは、はじめは空です（あらかじめ置いたものはありません）。マイページの「ウォッチをすべて消す」で消せます。

## ブラウザーでの確認

`scripts/browser-check.cjs` は、ビルドしたものを実際のブラウザー（Playwright の Chromium）で開いて確かめます。
Playwright はこのパッケージの依存には入れていないので、別に用意してください（例：`npm install --no-save playwright` と `npx playwright install chromium`。ほかの場所に入れてあるなら、`NODE_PATH` でその `node_modules` を指します）。

```bash
npm run build
npx vite preview --port 4173 --strictPort &
npm run browser-check
```

1440px と 390px、ライトとダークで、コンソールのエラー、ページの横はみ出し、流れ図の内訳、合う制度、申請の準備、チャット、政策の動き、Jグランツ、読み込みの失敗などを確かめます。
ウォッチは、はじめの一歩から、案件を足して中身を開く、書いた言葉で待ち受けを保存する、制度をさがすで締切をウォッチする、変化の数がナビ・ホーム・ウォッチでそろう、「確認しました」で0件になる、読み込み直しても残る、マイページで消す、までを通しで確かめます。
締切より前に済ませる手順がある制度は、時計を動かして（その期限の前日・当日・翌日、締切の日・翌日）、締切の札・変化・ホーム・チャットの答え・待ち受けに合った行が同じ日付とことばになるか、320px でも日付と時刻が途中で折れないかも見ます。申請の準備の通しの確かめでは、窓口を開くボタンを、その期限を過ぎる前は目立つ形、過ぎたあとは目立たせない形で確かめます。
案件のファイルが無いとき・こわれているときと、ほかの幅（320・600・760・919・920・1100・1125・1150・1180・1240px）でのはみ出しと、ヘッダーの重なり・ことばの途中での折れも見ます。
`YUKUE_URL` で確かめる先を、`YUKUE_SHOTS=どこか` でスクリーンショットの保存先を指定できます。外へのリクエストは、この確認の中ではすべて止めます。

画面ごとの確認が、あと2つあります。どちらも同じビルドを見ます（確かめる先とスクリーンショットの指定は同じ）。

```bash
npm run browser-check-projects   # 事業と支出先・1つの事業・1つの支出先
npm run browser-check-search     # さがす
```

- `browser-check-projects`：`YUKUE_DEV_URL` に開発サーバー（`npx vite --port 4174 --strictPort`）の場所を入れると、部品「この区分の事業」だけのページも確かめます。
  `YUKUE_ABSENT_URL` に `data/rs` を除いたビルドの場所を入れると、それで「まだ取り込まれていない」ときの画面を確かめます（無ければ、同じ応答をまねて確かめます）。
- `browser-check-search`：`YUKUE_URL_BARE` に `data/rs` と `data/catalog` を除いたビルドの場所を入れると、それで確かめます（無ければ、同じ応答をまねます）。

GitHub Actions（`.github/workflows/yukue-ci.yml` の「Web in a browser」）は、この3つをすべて走らせます。

「AIに聞く」と「AIとつなぐ」は、別の確認で見ます。このスクリプトが、3つの作り方（サーバーなし・にせのサーバー・AIの鍵のない本物のサーバー）で画面をビルドし、サーバーを起動して、終わったら止めます（`public/data` が無ければ、先に写します）。
先に `yukue/web` と `yukue/server` の両方で `npm ci` をしておきます。本物のサーバーを TypeScript のまま動かすので、Node.js 22.18 以上が要ります。Playwright の用意は上と同じです。

```bash
npm run browser-check-chat
```

- 使うポートは2つです：`YUKUE_CHAT_PORT`（既定 4351）に、にせのサーバー（`scripts/fake-chat-server.cjs`）と3つの画面（`http://local.localhost:4351/` など。ブラウザーは `*.localhost` をこの機械として扱います）、その次（4352）に本物のサーバー
- どちらかのポートを、ほかのもの（前に残ったサーバーなど）が使っていれば、ビルドの前に止めます（ほかのサーバーの答えを確かめないように）。途中で止まったときも、ブラウザーと起こしたサーバーを止めて終わります
- 1440px と 390px、ライトとダークで、だれが答えるか（札・1行・答えの印。鍵がないとき・届かないとき・戻ったときも）、少しずつ出る答え、画面を動かすボタン（支出先・事業・さがす・事業の一覧が、本物の画面でその名前やことばの結果を出すこと）、答えを控えたとき、送り直さない会話、使いすぎ、止める、設定を送るかどうか、押すところの大きさ、質問の例、「AIとつなぐ」の開閉とコピーを確かめます
- `YUKUE_SHOTS` でスクリーンショットの保存先、`YUKUE_CHAT_OUT` でビルドを置くフォルダーを指定できます
- にせのサーバーが返す答えは、本物のサーバーのコードから記録したもの（`src/test/chat-streams.json`）です。サーバーの答え方を変えたら `npm run record-chat` で記録し直します

## 試作と変えてあるところ

- 設計メモの画面をやめ、「このサイトについて」（`#about`）にした。昔の `#notes` は `#about` を出す
- 政策の動き：集めた発表（種類「発表」、要点や段階のないもの）を出せるようにし、キーワード、「すべての発表を表示」、60件ずつの表示、締切、「AI要約」の印、「正式な名前」を足した
- 制度をさがす：「受付中の補助金（Jグランツ）」を足した
- ウォッチ（`#watch`）を足した。試作のように、あらかじめ置いた案件や「サンプル」はなく、はじめは、いま動いている案件の候補と、いまのデータで合うものがある待ち受けの例を出す。
  案件・待ち受け・締切は、実際のデータ（案件のファイル、Jグランツ、人が整えた制度、政策の動き）から引く。ホームの「フォロー中のテーマ」は「ウォッチ中の動き」と、自分で選ぶ「追っている分野の動き」にした
- 政策の動き：開いた中に「ウォッチする」「締切をウォッチ」、案件のまだ決まっていないこと、資料と資料のポイント（AIが作成、ページへのリンクと元の文つき）を出す
- AIに聞く：`VITE_YUKUE_API` を入れてビルドすると、サーバーのAIが答える。入れないとき、またはAIにつながらないときは、決まった規則で答える「かんたん応答」が答え、だれが答えたかを見出し・入力欄の下・答えに出す。申請の下書きは、ひな形を使う
- ヘッダー：文字のナビは 920px 以上で出す。それより狭いと下のタブにし、ウォッチは目のアイコン（変化があれば点）にする。1240px 未満では、右側のリンクをアイコンだけにする（試作では、ナビと重なっていた。ナビに「ウォッチ」と数字が増えたので、1190px あたりまでは文字が入りきらない）。リンクの文字は、ことばの途中では折り返さない
- 書体は、試作のように Google Fonts からは読み込まず、このサイトから配る（`src/fonts.ts`、パッケージは `@fontsource`。IBM Plex Sans JP・IBM Plex Mono・Zen Old Mincho、どれも SIL Open Font License 1.1）。
  読むのはスタイルが使う太さだけで、形式は woff2 だけ、キリル文字などの範囲はビルドで外す（`src/lib/fontCss.ts`）。
  書体の CSS は画面の CSS とは別に、あとから読む。読み込むまでは、代わりの書体で表示する

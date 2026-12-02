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
    flowModel.ts           流れ図の内容（財源 → 一般会計 → 使いみち／内訳 → 届け先）
    flowLayout.ts          流れ図の配置（四角・帯・ラベルの位置、横スクロールが要るか）
    format.ts, dates.ts    金額と日付の書き方（日付は日本時間）
    updates.ts, jgrants.ts 動きと補助金の並べ方・絞り込み、ホームに出す分
    matters.ts             案件（matters.json、無ければ段階の付いた動きから組み立てる）と、動きから案件を引く索引
    watch.ts               ウォッチ：保存する形、ことばを条件に読みかえる規則（standPhrase・readCond）、
                           条件に合うもの（hitsOf）と合った理由、前回見たときからの変化の数え方、締切の並べ方
    profile.ts, match.ts   プロフィールと、制度に合うかどうかの判定（条件は、制度のデータの rules）
    apply.ts, storage.ts   申請の準備の記録、この端末への保存
  state/
    store.ts               画面の状態と操作（試作の st・pf・apps・ウォッチと、それを書きかえる関数）
    context.ts             React から使うための入口（Context とフック）
  chat/
    types.ts               ChatProvider（答え手の約束ごと）と ViewAction（画面を動かす操作）
    local.ts               かんたん応答：手元の規則で答える（試作の localAnswer）
    watch.ts               かんたん応答のうち、ウォッチの話（「決まったら教えて」「締切が近いものは？」など）。ほかの規則より先に見る
    controller.ts          会話の進行。答えを少しずつ出し、画面も動かす
    actions.ts, screen.ts  操作の実行、「いま見ている画面」と質問の例
  components/              ヘッダー、AIに聞く、流れ図、小さな図、アイコン
    WatchBits.tsx          ほかの画面に置くウォッチの部品（「ウォッチする」「締切をウォッチ」「この分野の補助金を待ち受ける」、まだ決まっていないこと）
    reveal.ts              画面の中の1件まで動かし、フォーカスを移して、しばらく枠を付ける
  views/                   ホーム、お金の流れ、政策の動き、制度をさがす、ウォッチ、マイページ、申請の準備、AIとつなぐ、このサイトについて
    WatchView.tsx          ウォッチ（#watch）：前回からの変化、追っている案件、待ち受け、締切、分野をまとめて追う
scripts/
  sync-data.mjs            yukue/data → public/data
  browser-check.cjs        ビルドしたものを実際のブラウザーで確かめる（下を参照）
```

### 「AIに聞く」をサーバーのAIに替えるとき

`chat/types.ts` の `ChatProvider` を実装し、`App.tsx` の `createLocalProvider()` と差し替えます。
答えには画面を動かす操作（`ViewAction`）を値で添えられるので、サーバーから返しても同じように画面が動きます。
少しずつ届く答えは `onText` で渡します。利用者が「AIの回答に、この設定を使う」を切っているとき（`state.pf.useInAi === false`）は、設定を端末の外へ送らないでください。

### この端末に保存するもの

`localStorage` に、試作と同じキーで保存します：`yukue.profile`（プロフィール）、`yukue.apps`（申請の準備の記録）、`yukue.dock`（AIに聞くを開いているか）、`yukue.watch`（ウォッチ：追っている案件、待ち受けの条件、締切、追う分野、前回見た時刻）。保存できない環境でも、画面はそのまま動きます。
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
案件のファイルが無いとき・こわれているときと、ほかの幅（320・600・760・919・920・1100・1125・1150・1180・1240px）でのはみ出しと、ヘッダーの重なり・ことばの途中での折れも見ます。
`YUKUE_URL` で確かめる先を、`YUKUE_SHOTS=どこか` でスクリーンショットの保存先を指定できます。外へのリクエストは、この確認の中ではすべて止めます。

## 試作と変えてあるところ

- 設計メモの画面をやめ、「このサイトについて」（`#about`）にした。昔の `#notes` は `#about` を出す
- 政策の動き：集めた発表（種類「発表」、要点や段階のないもの）を出せるようにし、キーワード、「すべての発表を表示」、60件ずつの表示、締切、「AI要約」の印、「正式な名前」を足した
- 制度をさがす：「受付中の補助金（Jグランツ）」を足した
- ウォッチ（`#watch`）を足した。試作のように、あらかじめ置いた案件や「サンプル」はなく、はじめは、いま動いている案件の候補と、いまのデータで合うものがある待ち受けの例を出す。
  案件・待ち受け・締切は、実際のデータ（案件のファイル、Jグランツ、人が整えた制度、政策の動き）から引く。ホームの「フォロー中のテーマ」は「ウォッチ中の動き」と、自分で選ぶ「追っている分野の動き」にした
- 政策の動き：開いた中に「ウォッチする」「締切をウォッチ」、案件のまだ決まっていないこと、資料と資料のポイント（AIが作成、ページへのリンクと元の文つき）を出す
- AIに聞く：答えるのは手元の規則だけ（「かんたん応答（試作）」）。申請の下書きも、ひな形を使う
- ヘッダー：文字のナビは 920px 以上で出す。それより狭いと下のタブにし、ウォッチは目のアイコン（変化があれば点）にする。1240px 未満では、右側のリンクをアイコンだけにする（試作では、ナビと重なっていた。ナビに「ウォッチ」と数字が増えたので、1190px あたりまでは文字が入りきらない）。リンクの文字は、ことばの途中では折り返さない
- 書体は試作と同じく Google Fonts から読み込む。読み込めないときは、代わりの書体で表示する

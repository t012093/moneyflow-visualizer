`model.json` は、[BudouX](https://github.com/google/budoux)（0.11.0）の日本語の表（`javascript/src/data/models/ja.ts`）を、そのまま JSON にしたものです。

- 作った人：Google LLC（Copyright 2021 Google LLC）
- 条件：Apache License, Version 2.0（全文は `LICENSE-budoux.txt`）
- 使う所：`../phrase.ts`（見出しや制度の名前を、文節の切れ目でだけ折り返す）
- 画面での表示：「このサイトについて」の「出典と利用の条件」（`../about.ts` の `PHRASE_CREDIT`。条件の全文もサイトといっしょに配る）

`words.ts` は、このサイトのために作ったことばの一覧です（BudouX のものではありません）。漢字だけの長い並び（「温室効果ガス排出量可視化」）を、ことばの途中で折らないために使います。

パッケージのまま入れないのは、画面では使わない HTML の解析器（linkedom）がいっしょに入り、その部品に脆弱性の知らせが出るためです。
表を新しくするときは、同じ形（UW1〜UW6・BW1〜BW3・TW1〜TW4）の JSON に置きかえ、`npm test` を通してください。

`model.json` は、[BudouX](https://github.com/google/budoux)（0.11.0）の日本語の表（`javascript/src/data/models/ja.ts`）を、そのまま JSON にしたものです。

- 作った人：Google LLC（Copyright 2021 Google LLC）
- 条件：Apache License, Version 2.0（全文は `LICENSE-budoux.txt`）
- 使う所：`../phrase.ts`（見出しや制度の名前を、文節の切れ目でだけ折り返す）

パッケージのまま入れないのは、画面では使わない HTML の解析器（linkedom）がいっしょに入り、その部品に脆弱性の知らせが出るためです。
表を新しくするときは、同じ形（UW1〜UW6・BW1〜BW3・TW1〜TW4）の JSON に置きかえ、`npm test` を通してください。

# helper-tool

勉強のときに使う小さなツールとブックマークレットの置き場所です。GitHub Pages で一覧ページを公開し、各ツールのコードをボタン1つでコピーできるようにしています。

公開ページ: https://igarinpiano.github.io/helper-tool/

## 入っているもの

| ツール | 種類 | 内容 |
| --- | --- | --- |
| [マークシート読み取り](marksheet-reader/) | ページ＋ショートカット＋ブックマークレット | マークシートの写真から答えを読み取り、Googleフォームに入れる |
| [ロイロノート ヘルパー](bookmarklet/loilonotehelper.txt) | ブックマークレット | キャンバスの移動ボタンとカード選択の番号ボタンを出す |
| [Sビューア ヘルパー](bookmarklet/sviewerhelper.txt) | ブックマークレット | 解答タブの中をスクロールできるようにする |

## マークシート読み取りについて

- **写真は送信しません。** 読み取りはブラウザの中（端末の上）だけで行い、写真も読み取り結果もサーバーに送りません。ページはフォントの読み込みのために Google Fonts に接続します。
- **フォームは自動で送信しません。** ショートカットとブックマークレットは、答えを入れた状態のフォームを開き直すだけです。中身を確かめて、自分で送信してください。
- **対応しているフォーム:** 設問の題名で解答欄を探します。次の形の題名だけに対応しています。
  - 情報Ⅰ: `第N問 解答記号XY`（例: `第1問　解答記号アイ`）。完答の欄（アイ など）には数字を続けて入れます。
  - 国語: `解答番号N`（例: `古文　問1 解答番号12`）。選択肢の中から同じ数字を選びます。
- 対応している解答用紙は、情報Ⅰ（四隅に黒い四角があるもの）と国語（赤い枠の表が4つあるもの）です。
- iPhone のショートカット: https://www.icloud.com/shortcuts/cc785870ce7d42c88cca3574994af4fc

## ファイルの構成

```
tools.json                    一覧ページに出すツールの一覧（名前・説明・元ファイル）
bookmarklet/*.txt             ブックマークレット（javascript: で始まる1行）
marksheet-reader/
  page.html                   読み取りページのひな形
  omr.js                      読み取りの本体
  fill_core.js                フォームに答えを入れる共通部分
  bookmarklet.src.js          ブックマークレットの外側
  shortcut.src.js             ショートカット用コードの外側
scripts/build.mjs             _site/ にサイトを作る
tests/test.mjs                ビルドしたコードの確認
```

ページに埋め込むコードとコピー用のファイルは、`scripts/build.mjs` がどちらも同じ元ファイルから作ります。ビルドしたものはリポジトリに入れず、`main` に push すると GitHub Actions がビルドとテストをして Pages に出します。

## ツールを追加する

1. ブックマークレットなら `bookmarklet/名前.txt` に `javascript:` で始まるコードを置きます。
2. `tools.json` の `tools` に、`id`・`kind`（`bookmarklet`）・`name`・`description`・`source` を足します。
3. `node scripts/build.mjs` で `_site/` を作り、`_site/index.html` をブラウザで開いて確かめます。
4. `node --test tests/test.mjs` でテストします。

## Pages の設定（最初に1回）

Settings → Pages → Build and deployment の Source を「GitHub Actions」にします。

## ライセンス

Apache License 2.0。[LICENSE](LICENSE) と [NOTICE](NOTICE) を見てください。

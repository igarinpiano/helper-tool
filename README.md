# helper-tool

勉強のときに使う小さなツールとブックマークレットの置き場所です。GitHub Pages で一覧ページを公開し、各ツールのコードをボタン1つでコピーできるようにしています。

公開ページ: https://igarinpiano.github.io/helper-tool/

## 入っているもの

<!-- tools:start（tools.json から自動で作ります。手で書き直さないでください） -->
| ツール | 種類 | 内容 |
| --- | --- | --- |
| [マークシート読み取り・採点](marksheet-reader/) | ページ＋ショートカット＋ブックマークレット | 鉛筆で塗ったマークシートの写真から答えを読み取り、ショートカットかブックマークレットでGoogleフォームに入れます（情報Ⅰ・国語）。「採点」では、正解表やチェックシートの写真から正解と配点を読み取り、解答用紙を採点します。新しい種類の用紙も、1回「型」を作れば読めます。写真は端末の中だけで処理し、フォームは自動で送信しません。 |
| [ロイロノート ヘルパー](bookmarklet/loilonotehelper.txt) | ブックマークレット | ロイロノートのキャンバスに上下左右の移動ボタンと、カードを選ぶ番号ボタンを出します。Vimiumなどキーボードで操作したいときに使えます。もう一度押すと消えます。 |
| [Sビューア ヘルパー](bookmarklet/sviewerhelper.txt) | ブックマークレット | 解答タブ（ansTabBox）の高さを画面の半分までにして、中をスクロールできるようにします。もう一度押すと、見張りを止めます。 |
<!-- tools:end -->

## マークシート読み取りについて

- **写真は送信しません。** 読み取りはブラウザの中（端末の上）だけで行い、写真も読み取り結果もサーバーに送りません。ページはフォントの読み込みのために Google Fonts に接続します。
- **フォームは自動で送信しません。** ショートカットとブックマークレットは、答えを入れた状態のフォームを開き直すだけです。中身を確かめて、自分で送信してください。
- **対応しているフォーム:** 設問の題名で解答欄を探します。次の形の題名だけに対応しています。
  - 情報Ⅰ: `第N問 解答記号XY`（例: `第1問　解答記号アイ`）。完答の欄（アイ など）には数字を続けて入れます。
  - 国語: `解答番号N`（例: `古文　問1 解答番号12`）。選択肢の中から同じ数字を選びます。
- 対応している解答用紙は、情報Ⅰ（四隅に黒い四角があるもの）と国語（赤い枠の表が4つあるもの）です。
- iPhone のショートカット: https://www.icloud.com/shortcuts/d199cb5e17764294bcf678b90000278e

## ファイルの構成

<!-- tree:start（dirlens で自動で作ります。手で書き直さないでください） -->
```text
helper-tool/
├── bookmarklet/             ブックマークレット（javascript: で始まる1行）
│   ├── loilonotehelper.txt  ロイロノート ヘルパー
│   └── sviewerhelper.txt    Sビューア ヘルパー
├── marksheet-reader/        マークシート読み取り・採点
│   ├── bookmarklet.src.js   ブックマークレットの外側
│   ├── fill_core.js         フォームに答えを入れる共通部分
│   ├── grade.html           前の自動採点ページ（採点のタブへ移る）
│   ├── key.js               正解表（正解・配点一覧）の読み取りと採点
│   ├── keytpl.js            正解表の数字のひな形（scripts/key-templates で作る）
│   ├── omr.js               読み取りの本体
│   ├── page.html            読み取り・採点・型のページのひな形
│   ├── shortcut.src.js      ショートカット用コードの外側
│   └── tmpl.js              型（いろいろなマークシート）の表探し・読み取り・チェックシートの配点
├── scripts/
│   ├── key-templates/       正解表の数字のひな形を作るスクリプト
│   │   ├── gen.mjs          正解表の数字を読むためのひな形（marksheet-reader/keytpl.js）を作る
│   │   └── render.py        0〜9, a〜d を手元のフォントで描く
│   ├── build.mjs            サイトを _site/ に作る
│   └── update-readme.mjs    README.md の「入っているもの」と「ファイルの構成」を作り直す
├── tests/
│   └── test.mjs             ビルドしたコードが、架空のGoogleフォームに正しく答えを入れるかを確かめる（node --test tests/test.mjs）
├── LICENSE                  Apache License 2.0
├── NOTICE                   著作権の表示
├── package.json             npm run build / npm test
├── README.md                この説明
└── tools.json               一覧ページに出すツール（名前・説明・元ファイル）
```
<!-- tree:end -->

ページに埋め込むコードとコピー用のファイルは、`scripts/build.mjs` がどちらも同じ元ファイルから作ります。ビルドしたものはリポジトリに入れず、`main` に push すると GitHub Actions がビルドとテストをして Pages に出します。

## ツールを追加する

1. ブックマークレットなら `bookmarklet/名前.txt` に `javascript:` で始まるコードを置きます。
2. `tools.json` の `tools` に、`id`・`kind`（`bookmarklet`）・`name`・`description`・`source` を足します。
3. README の表とファイルの構成は、`main` に入ると GitHub Actions が tools.json と dirlens から自動で書き直します（手元では `node scripts/update-readme.mjs`）。
4. `node scripts/build.mjs` で `_site/` を作り、`_site/index.html` をブラウザで開いて確かめます。
5. `node --test tests/test.mjs` でテストします。

## Pages の設定（最初に1回）

Settings → Pages → Build and deployment の Source を「GitHub Actions」にします。

## ライセンス

Apache License 2.0。[LICENSE](LICENSE) と [NOTICE](NOTICE) を見てください。

# MondaiTeX

中学・高校の数学の先生が、LaTeXで問題と解答のプリントを作るためのアプリ（試作版）。
Windows 10/11（64ビット）用。管理者権限は不要で、PCの設定も変えません。

## 使い方

1. フォルダを `C:\MondaiTeX` など、半角英数字だけの場所に置く（OneDriveの中は不可）
2. 初回だけ `install.bat` を開く（TeX Live と Node.js をこのフォルダの中に入れる。途中で止まったら、もう一度開けば続きから）
3. `start.bat` を開くと、ブラウザに編集画面が出る

作った教材と印刷用PDFは `documents\` に入ります。フォルダごと消すと教材も消えます。

## 教材の一覧と履歴

左の一覧から、教材を探す・開く・新しく作る・複製することができます。一覧は「教材一覧」で出し入れできます。

書きかえて保存するたびに、前の版が `documents\.history` に残ります。一覧の「履歴」から中身を見て、戻せます。直近の20件はすべて、それより古いものは1日以内なら10分ごと、90日以内なら1日ごとに1件を残します。

## PDFと原稿の行き来

PDFをダブルクリックすると、原稿のその行へ移ります。原稿からは「PDFの位置へ」か F8 で、カーソルのある行の場所をPDFに示します。

## 画像を入れる

編集画面に画像を貼り付けるか、ファイルを入れたい行にドロップすると、`documents\images\` に保存して `\includegraphics` の行を入れます。大きさは `width=.5\linewidth`（幅の半分）の数字を変えて調整します。

PNG・JPEG・PDF が使えます。WebP などは自動で変換し、長い辺が 2400 画素を超える写真は縮小します。HEIC（iPhone の写真）は、先に JPEG にしてください。

## 書き方（mondaitex.sty）

| 命令 | 働き |
| --- | --- |
| `\begin{kaitou}…\end{kaitou}` | 解答版でだけ印刷 |
| `\kotae[幅]{答え}` | 問題版は下線だけ、解答版は答え入り |
| `\kaitouran{3cm}` | 問題版でだけ余白をあける |
| `\kaitouwaku[幅]{番号}{高さ}{答え}` | 番号つきの解答欄。解答版では答えが入る |
| `\daimon`、`\begin{shoumon}` | 大問・小問の番号 |
| `\haiten{5}`、`\haitengoukei` | 配点と、その合計 |

## 開発

`npm install` と `npm run build` で `src/` を `app/public/` にまとめます。利用者のPCでは npm を使いません。
テストは `npm test`。TeXに入れるパッケージは `app/setup/packages.txt`。

## ライセンス

MondaiTeX は [MIT ライセンス](LICENSE)です。
テンプレートから作ったプリントや教材の著作権は作った先生のもので、MondaiTeX のライセンスは及びません。

同梱している外部ライブラリのライセンスは [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt) にまとめています。

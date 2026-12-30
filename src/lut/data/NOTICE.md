# フィルムの色の表の出典

このフォルダの表（`portra400.ts`）は、[spektrafilm](https://github.com/andreavolpato/spektrafilm)（Andrea Volpato 作）のフィルムと印画紙のプロファイルから計算したものです。

- ライセンス：[CC BY-SA 4.0](SPEKTRAFILM_LICENSE.txt)（spektrafilm のプロファイルと、そこから作ったLUTなどに付くライセンス。文面は元のまま置いています）
- 元にしたもの：spektrafilm 0.3.4 の`kodak_portra_400`（フィルム）と`kodak_portra_endura`（印画紙）
- 変えた所：[CHANGELOG.txt](CHANGELOG.txt)
- 作り方：`scripts/film-lut/make_lut.py`（spektrafilm を入れて動かす。spektrafilm 本体は GPLv3 で、このリポジトリには入れていません）

この表を入れたアプリや画像を配るときは、出典（spektrafilm、Andrea Volpato）とライセンス（CC BY-SA 4.0）を示し、表を変えたときは同じライセンスで公開します。

fukami は spektrafilm とも、名前の出てくるフィルムのメーカーとも関係がありません。商標は、それぞれの権利者のものです。

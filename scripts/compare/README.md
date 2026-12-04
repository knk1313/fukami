# 写りの見比べ

見本の写真に None・Film・Classic・Mono を当てた画像を作ります。写りにかかわる PR では、`.github/workflows/look-compare.yml` が、PR の元のブランチ（変える前）と PR（変えた後）の両方を描き、PR の説明のスクリーンショットの欄（`<!-- look-compare:start -->` と `<!-- look-compare:end -->` の間）に並べます。印がない PR ではコメントします。ほかの PR は、Actions の画面から PR の番号を入れて手で流せます。

アプリは動かしません。アプリと同じ LUT（`src/lut/`）とシェーダー（`src/render/lookShader.ts`）を、`tsc` で JavaScript にして、CanvasKit（Skia の WebAssembly 版）で描きます。

## アプリとの違い

- 写真は JPEG から読みます。アプリの RAW の現像（Core Image）は通しません
- 見本の写真には深度がないので、上ほど遠く（0）下ほど近い（1）作り物の深度を当て、下から4分の1の高さ（0.75）にピントを合わせます。上はピントより奥、いちばん下は手前のぼけになります。実際の写真の深度とは違うので、ぼけ方の見本です
- None は、色も効果も当てずに、ぼけだけを付けます。ぼかしの強さは、アプリの仕上げる画面が最初に入れる値と同じです
- 写真は、iPhone で撮った写真と同じ 4:3 に真ん中から切り、長い辺 800 画素に縮めてから当てます。ぼけを CPU で描くと重いため（1枚 30〜40 秒）
- アプリは GPU、ここは CPU で描きます。同じ SkSL ですが、計算の細かい誤差は違うことがあります

## 見本の写真

`photos.json` に出典を書きます。写真は `photos/` に、長い辺 2400 画素に縮めて置きます。写真を足すときは、手元で `prepare` を動かして commit します（ワークフローは、`photos/` にない写真を取ってきて使いますが、ブランチには足しません）。

| id | 写真 | 撮った人 | ライセンス |
| --- | --- | --- | --- |
| lake | [湖と山の風景](https://wordpress.org/photos/photo/6156a2b755/)（WordPress Photo Directory） | Pablo Jimenez | CC0 |

## 手元で動かす

```sh
npx tsc --ignoreConfig --noCheck --skipLibCheck --target es2022 --module nodenext --moduleResolution nodenext \
  --rootDir src --outDir /tmp/look-js src/lut/presets.ts src/lut/texture.ts src/lut/builder.ts src/render/lookShader.ts
node scripts/compare/compare.cjs prepare scripts/compare/photos.json scripts/compare/photos
node scripts/compare/compare.cjs render /tmp/look-js scripts/compare/photos scripts/compare/photos.json /tmp/look-out
```

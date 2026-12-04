# 写りの見比べ

見本の写真に None・Film・Classic・Mono を当てた画像を作ります。写りにかかわる PR では、`.github/workflows/look-compare.yml` が、PR の元のブランチ（変える前）と PR（変えた後）の両方を描き、PR にコメントします。

アプリは動かしません。アプリと同じ LUT（`src/lut/`）とシェーダー（`src/render/lookShader.ts`）を、`tsc` で JavaScript にして、CanvasKit（Skia の WebAssembly 版）で描きます。

## アプリとの違い

- 写真は JPEG から読みます。アプリの RAW の現像（Core Image）は通しません
- 深度はないものとして描きます。ぼけと口径食は出ません
- 写真は、iPhone で撮った写真と同じ 4:3 に真ん中から切り、長い辺 1600 画素に縮めてから当てます
- アプリは GPU、ここは CPU で描きます。同じ SkSL ですが、計算の細かい誤差は違うことがあります

## 見本の写真

`photos.json` に出典を書きます。`photos/` に写真がなければ、ワークフローが `image` から取ってきて、長い辺 2400 画素に縮めて PR のブランチに足します。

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

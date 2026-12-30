# fukami

スマホで撮った写真を、フィルムや特定のカメラの写りに近づけるカメラアプリです。端末が取る深度（被写体までの距離）でぼけ方を再現し、自分で作ったLUT（色の変換表）を写真に当てます。

## 今できること

試作の段階です。iPhoneで深度つきの写真を撮るか、写真のライブラリから選ぶと、次の2つを当てて保存できます。

- 深度のぼけ：写真を触った場所の深度にピントを合わせ、離れるほど大きくぼかす
- 深度の推定：深度の入っていない写真でも、iPhoneでは写真から深度を推定してぼけを付けられる（[docs/mono-depth.md](docs/mono-depth.md)）
- フィルター：Kodak Portra 400のフィルムのデータから色を計算したFilm、デジタルのレンジファインダー機を目安にしたClassic、その白黒版のMonoを選ぶか、露出や色温度などを動かして自分のLUTを作る（[docs/filters.md](docs/filters.md)）
- 撮る前の設定：ファインダーを触ると、そこにピントと露出を合わせ、長押しで固定する。用意したフィルターをファインダーに当てて、撮る前にフィルターを見られる。三分割・黄金比・対角線・中央の線で構図を決められる。ズーム、前面のカメラ、タイマー、フラッシュ、縦横比を選べる（[docs/capture.md](docs/capture.md)）

Androidは、写真を選んで色を変えるところまでです。深度の取得とカメラは、まだありません。実機で確かめたことと、まだ確かめていないことは[docs/prototype.md](docs/prototype.md)にまとめています。

## 動かし方

Node.jsの版は`.nvmrc`に合わせます。

```sh
npm install
npm run ios
```

深度はシミュレーターでは取れないので、iPhoneの実機で動かします。ネイティブのコードにMetalのカーネルがあるので、XcodeのMetal Toolchainが要ります（入っていなければ`xcodebuild -downloadComponent MetalToolchain`）。`npm run ios`のアプリは、MacのMetroがないと開けません。MacやXcodeを閉じても使うには`npm run ios:release`で入れます。7日ごとの入れ直しを自動にする手順は、[docs/iphone-install.md](docs/iphone-install.md)にあります。

コマンドの一覧は[AGENTS.md](AGENTS.md)にあります。

## 構成

| パス | 中身 |
| --- | --- |
| `src/screens/` | 撮る画面と、仕上げる画面 |
| `src/lut/` | LUTの読み書き（`.cube`）、自分で作るための計算、用意したフィルター |
| `src/render/` | 写真にぼけとLUTを当てるシェーダーと、書き出し |
| `modules/fukami-depth/` | 深度を取るネイティブのモジュール（iOSはSwift、AndroidはKotlin） |
| `src/components/` | fukamiだけの部品（スライダー、シャッターなど） |
| `test/` | LUTとシェーダーの計算のテスト |
| `scripts/compare/` | 見本の写真に写りを当てて見比べる画像を作るスクリプトと、見本の写真 |
| `docs/` | 画面の決まりと、試作で確かめたこと |

写り（`src/lut/`・`src/render/`）にかかわるPRでは、`.github/workflows/look-compare.yml`が見本の写真にNone・Film・Classic・Monoを当て、変える前と後をPRの説明のスクリーンショットの欄に並べます（いつものCIとは別のワークフローで、写りにかかわるPRのときだけ流れます）。

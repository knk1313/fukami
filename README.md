# fukami

スマホで撮った写真を、フィルムや特定のカメラの写りに近づけるカメラアプリです。端末が取る深度（被写体までの距離）でぼけ方を再現し、自分で作ったLUT（色の変換表）を写真に当てます。

3本の自作アプリで共通の決まりと部品は、[knk1313/mobile-foundation](https://github.com/knk1313/mobile-foundation)にあります。

## 今できること

試作の段階です。iPhoneで深度つきの写真を撮るか、写真のライブラリから選ぶと、次の2つを当てて保存できます。

- 深度のぼけ：写真を触った場所の深度にピントを合わせ、離れるほど大きくぼかす
- 深度の推定：深度の入っていない写真でも、iPhoneでは写真から深度を推定してぼけを付けられる（[docs/mono-depth.md](docs/mono-depth.md)）
- フィルター：実在のカメラの写りを目安にしたLeica M6か、デジタルのレンジファインダー機を目安にしたRangefinder、その白黒版のRangefinder Monoを選ぶか、露出や色温度などを動かして自分のLUTを作る（[docs/filters.md](docs/filters.md)）
- 撮る前の設定：ファインダーを触ると、そこにピントと露出を合わせ、長押しで固定する。用意したフィルターをファインダーに当てて、撮る前にフィルターを見られる。3×3のグリッドで構図を決められる。ISO感度、シャッター速度、ホワイトバランス、露出補正、ピントの札と、ヒストグラム、ゼブラは、作りは残してあるが画面には出していない（[docs/capture.md](docs/capture.md)）

Androidは、写真を選んで色を変えるところまでです。深度の取得とカメラは、まだありません。実機で確かめたことと、まだ確かめていないことは[docs/prototype.md](docs/prototype.md)にまとめています。

## 動かし方

Node.jsの版は`.nvmrc`に合わせます。依存の`@knk1313/mobile-foundation`は非公開のリポジトリにあるため、GitHubにログインしたgitで入れます。

```sh
npm install
npm run ios
```

深度はシミュレーターでは取れないので、iPhoneの実機で動かします。`npm run ios`のアプリは、MacのMetroがないと開けません。MacやXcodeを閉じても使うには`npm run ios:release`で入れます。7日ごとの入れ直しを自動にする手順は、[docs/iphone-install.md](docs/iphone-install.md)にあります。配り方の方針は、mobile-foundationの`docs/distribution.md`に従います。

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
| `.maestro/` | iOSシミュレーターでアプリを動かし、スクリーンショットを撮る手順（Maestro） |
| `docs/` | 画面の決まりのうちfukamiで変えた所と、試作で確かめたこと |

CIは、非公開のmobile-foundationを読むために、Secretsの`MOBILE_FOUNDATION_TOKEN`を使います。作り方はmobile-foundationの`docs/install.md`の「アプリのCI」にあります。画面にかかわるPRでは、`.github/workflows/screenshots.yml`がmacOSのランナーでアプリをビルドし、iOSシミュレーターで撮った画面をPRにコメントします。依存・`app.json`・`modules/`・`assets/`・ワークフロー・Xcodeが変わらないPRでは、ネイティブのビルドを省き、キャッシュのアプリにJSだけ入れ直します。キャッシュは、mainでこれらが変わったときと、キャッシュがないPRで作ります。

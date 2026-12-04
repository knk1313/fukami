# AGENTS.md

このファイルは、このリポジトリで動くAIコーディングエージェント（Claude Code、OpenAI Codexなど）が共通で参照する**禁止事項と最低限のチェック**を集めた索引である。

- **Claude Code**：ルートの`CLAUDE.md`が`@AGENTS.md`で取り込む
- **OpenAI Codex**：ルートの`AGENTS.md`を直接読み込む

本ファイルは、AIが**コードを書く・直す・出す**ときに踏み外してはいけない事項に絞る。

## プロジェクト概要

`README.md`を参照（技術スタック・ディレクトリ構成）。

## コマンド

| 目的 | コマンド |
| --- | --- |
| 依存のインストール | `npm install`（非公開の`mobile-foundation`を読むため、GitHubにログイン済みのgitが要る） |
| 型の検査 | `npm run typecheck` |
| lint | `npm run lint` |
| テスト | `npm test` |
| スクリーンショットを撮る | `maestro test .maestro/screenshots.yaml`（macOSとMaestroが要る。シミュレーターにアプリと写真を入れておく。`screenshots/`に撮る） |
| iPhoneで動かす | `npm run ios`（Xcodeと実機が要る。深度はシミュレーターでは取れない） |
| iPhoneに入れて、Macなしで使う | `npm run ios:release`（Releaseの構成。自動の入れ直しは`docs/iphone-install.md`） |
| Androidで動かす | `npm run android` |

`ios/`と`android/`は`expo prebuild`で作るので、リポジトリに入れない。ネイティブのコードは`modules/fukami-depth/`に書く。

## 完了の前に確かめる

「できた」と返答する前に、上の表のテスト・lint・ビルドを実行し、結果を返答に書く。画面を変えたときは、画面を開いて確かめる。画面のボタンの名前や流れを変えたときは、`.maestro/screenshots.yaml`も合わせて直す。実行できなかった検査は、実行できなかったと書く。

PRを出す前に、差分を新しい文脈でレビューする（Claude Codeなら`/code-review`。認証や入力の扱いに触れる変更は`/security-review`も）。同じ指摘が繰り返し出るなら、[REVIEW.md](REVIEW.md)かこのファイルに決まりとして書き足す。

## git操作

**gitを操作しない**。次の操作は、すべて人間が行う。人間が明示的に依頼したときだけ実行する。

- ブランチの作成・切り替え
- `add`、`commit`、`push`、`merge`、`rebase`、`reset`、`stash`
- PRの作成

コードの変更は、作業ツリーに残すところまでで止める。状態を確認する読み取り専用のコマンド（`git status`、`git log`、`git diff`など）は実行してよい。

## ドキュメント

**ドキュメントと既存のコードが食い違うときは、動いているコードを正とする**。

- コードを変えたら、それを説明するドキュメントも同じ変更の中で直す
- ほかの食い違いは、正しい中身がコードから確かめられ、1つの節に収まるなら、その場で直して返答に書く
- コードのほうが誤りかもしれないもの、方針や仕様を変えるもの、1つの節を超えるものは直さず、最後の返答で挙げる
- 情報を増やしすぎない。コードを読めばわかることは書かず、ほかの文書にあることはリンクにする。書き足す前に、古い記述を消せないか見る
- Markdownの文書は、AGENTS.mdを含め、1ファイル10,000文字以内にする（数え方：UTF-8のロケールで`wc -m`）。新しく超えるなら削るか、ファイルを分けてリンクする。すでに超えているファイルは、触っても文字数を増やさない

## 規約

- **コミットメッセージ**：日本語。1行目に`feat:`などの種別prefixを付ける（`feat`、`fix`、`refactor`、`perf`、`chore`、`docs`、`test`、`ci`）。
- **Issue**：タイトルに種別prefixを付ける。本文は`.github/ISSUE_TEMPLATE/`のテンプレート（`機能追加.md`か`バグ修正.md`）を選び、その見出し構成のまま全項目を埋める。調査タスクは`機能追加.md`を使う。
- **PR**：`.github/pull_request_template.md`の見出し構成のまま全項目を埋める。
- **コードのコメント・ドキュメント文字列**：日本語で書く。

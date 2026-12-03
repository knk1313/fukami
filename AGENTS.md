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
| 画面の見本をブラウザ用に作る | `npm run preview:build`（`preview-dist/index.html`を開く。写りのLUTとぼけは描かない） |
| スクリーンショットを撮る | `npm run screenshot`（Playwrightで`screenshots/`に撮る。初回は`npx playwright install chromium`が要る） |
| iPhoneで動かす | `npm run ios`（Xcodeと実機が要る。深度はシミュレーターでは取れない） |
| Androidで動かす | `npm run android` |

`ios/`と`android/`は`expo prebuild`で作るので、リポジトリに入れない。ネイティブのコードは`modules/fukami-depth/`に書く。

## 完了の前に確かめる

「できた」と返答する前に、上の表のテスト・lint・ビルドを実行し、結果を返答に書く。画面を変えたときは、画面を開いて確かめる。画面の見本は`preview/`にあり、`src/`の画面をそのまま使う。新しいネイティブの部品や画面を足したときは、`preview/mocks/`と`e2e/screenshots.spec.ts`も合わせて直す。実行できなかった検査は、実行できなかったと書く。

PRを出す前に、差分を新しい文脈でレビューする（Claude Codeなら`/code-review`。認証や入力の扱いに触れる変更は`/security-review`も）。同じ指摘が繰り返し出るなら、[REVIEW.md](REVIEW.md)かこのファイルに決まりとして書き足す。

## git操作

**gitを操作しない**。次の操作は、すべて人間が行う。人間が明示的に依頼したときだけ実行する。

- ブランチの作成・切り替え
- `add`、`commit`、`push`、`merge`、`rebase`、`reset`、`stash`
- PRの作成

コードの変更は、作業ツリーに残すところまでで止める。状態を確認する読み取り専用のコマンド（`git status`、`git log`、`git diff`など）は実行してよい。

## ドキュメントとコードの食い違い

**ドキュメントと既存のコードが食い違うときは、コードの書き方に従う**。READMEや注記の説明が古いまま残っていることがあるため、動いているコードを正とする。

見つけた食い違いは、その場で黙って直さず、作業の最後の返答ですべて挙げる。ドキュメントを直すかどうかは、人間が決める。

## 規約

- **コミットメッセージ**：日本語。1行目に`feat:`などの種別prefixを付ける（`feat`、`fix`、`refactor`、`perf`、`chore`、`docs`、`test`、`ci`）。
- **Issue**：タイトルに種別prefixを付ける。本文は`.github/ISSUE_TEMPLATE/`のテンプレート（`機能追加.md`か`バグ修正.md`）を選び、その見出し構成のまま全項目を埋める。調査タスクは`機能追加.md`を使う。
- **PR**：`.github/pull_request_template.md`の見出し構成のまま全項目を埋める。
- **コードのコメント・ドキュメント文字列**：日本語で書く。

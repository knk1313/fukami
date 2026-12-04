#!/bin/bash
# launchd から1日2回動かし、fukami を iPhone に入れ直す。
# 次のどれかのときだけビルドして入れ、それ以外は何もしないで終わる。
#   - main に、まだ入れていないコミットがある
#   - 入れたアプリの署名が、残り FUKAMI_RENEW_DAYS 日（既定は3日）より少ない
#   - --force を付けた
# このファイルは、自動で更新するための専用のチェックアウトの中から動かす（setup-auto-update.sh が置く）。
# 手で作業しているチェックアウトには触らない。
set -uo pipefail

CHECKOUT="$(cd "$(dirname "$0")/../.." && pwd)"
# shellcheck source=scripts/ios/lib.sh
. "$CHECKOUT/scripts/ios/lib.sh"

STATE_DIR="${FUKAMI_STATE_DIR:-$HOME/.local/share/fukami-ios}"
LOCK_DIR="$STATE_DIR/lock"

# shellcheck disable=SC2329  # trap から呼ぶ
release_lock() {
  rmdir "$LOCK_DIR" 2>/dev/null || true
}

# 前の実行が終わっていなければ、重ねて動かさない。3時間より古い印は、止まった実行の残りとみなす
take_lock() {
  if mkdir "$LOCK_DIR" 2>/dev/null; then
    trap release_lock EXIT
    return 0
  fi
  if [ -n "$(find "$LOCK_DIR" -maxdepth 0 -mmin +180 2>/dev/null)" ]; then
    log "古いロックを外します"
    rmdir "$LOCK_DIR" 2>/dev/null || true
    mkdir "$LOCK_DIR" 2>/dev/null || return 1
    trap release_lock EXIT
    return 0
  fi
  return 1
}

main() {
  local force=0
  case "${1:-}" in
    --force) force=1 ;;
    '') ;;
    *) die "知らない引数です: $1" ;;
  esac

  # 途中で止まったときも、通知センターに知らせる
  FUKAMI_NOTIFY_ON_DIE=1
  load_config
  require_macos
  require_command git node npm
  mkdir -p "$STATE_DIR"
  local renew_days="${FUKAMI_RENEW_DAYS:-3}"

  if ! take_lock; then
    log "前の実行がまだ動いているので、今回は何もしません"
    return 0
  fi

  local installed_commit expiry head left="" reason=""
  installed_commit="$(cat "$STATE_DIR/installed-commit" 2>/dev/null || true)"
  expiry="$(cat "$STATE_DIR/expiry" 2>/dev/null || true)"

  # ネットにつながらないときは、今のコミットのまま、期限だけを見る
  if git -C "$CHECKOUT" fetch -q origin main; then
    # 専用のチェックアウトなので、ビルドで書き換わったファイルがあっても捨てて main に合わせる
    git -C "$CHECKOUT" checkout -q -f --detach origin/main || die "main に切り替えられませんでした"
  else
    log "main を取ってこられませんでした。今のコミットのまま続けます"
  fi
  head="$(git -C "$CHECKOUT" rev-parse HEAD)"

  if [ -n "$expiry" ]; then
    left="$(days_left "$expiry" || true)"
  fi
  if [ "$force" = 1 ]; then
    reason="--force の指定"
  elif [ "$head" != "$installed_commit" ]; then
    reason="新しいコミット ${head:0:7}"
  elif [ -z "$left" ]; then
    reason="署名の期限が分からない"
  elif [ "$left" -lt "$renew_days" ]; then
    reason="署名の期限まで残り${left}日"
  fi
  if [ -z "$reason" ]; then
    log "入れ直しは要りません（${head:0:7}、署名の期限まで残り${left}日）"
    return 0
  fi
  log "入れ直します（理由: ${reason}）"

  # 依存は、package-lock.json が変わったときだけ入れ直す
  local lock_hash
  lock_hash="$(git -C "$CHECKOUT" hash-object package-lock.json)"
  if [ ! -d "$CHECKOUT/node_modules" ] || [ "$lock_hash" != "$(cat "$STATE_DIR/lock-hash" 2>/dev/null || true)" ]; then
    log "依存を入れます（npm ci）"
    if ! (cd "$CHECKOUT" && npm ci); then
      fail "npm ci に失敗しました" "$left"
      return 1
    fi
    printf '%s\n' "$lock_hash" > "$STATE_DIR/lock-hash"
  fi

  local result
  result="$(mktemp)"
  if FUKAMI_RESULT_FILE="$result" /bin/bash "$CHECKOUT/scripts/ios/release-install.sh" --renew-days "$renew_days"; then
    local new_expiry
    new_expiry="$(cat "$result")"
    rm -f "$result"
    printf '%s\n' "$head" > "$STATE_DIR/installed-commit"
    printf '%s\n' "$new_expiry" > "$STATE_DIR/expiry"
    if [ -n "$new_expiry" ]; then
      notify "fukami を入れ直しました" "${head:0:7}。署名の期限まで残り$(days_left "$new_expiry")日"
    else
      notify "fukami を入れ直しました" "${head:0:7}。署名の期限は読めませんでした"
    fi
    log "終わりました"
    return 0
  fi
  rm -f "$result"
  fail "ビルドか、iPhone に入れるところで失敗しました" "$left"
  return 1
}

# 失敗を知らせる。次の実行（半日後）でもう一度試す
fail() {
  local message="$1" left="$2" hint="Mac と iPhone が同じ Wi-Fi にあるかを確かめてください。半日後にもう一度試します"
  log "失敗: $message"
  if [ -n "$left" ]; then
    notify "fukami を入れ直せませんでした（期限まで残り${left}日）" "${message}。${hint}"
  else
    notify "fukami を入れ直せませんでした" "${message}。${hint}"
  fi
}

# スクリプトの全体を読み終えてから動かす。main の中の git checkout でこのファイルが書き換わっても、動いている処理は壊れない
main "$@"
exit $?

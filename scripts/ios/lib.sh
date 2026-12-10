# shellcheck shell=bash
# scripts/ios/ の各スクリプトが読み込む共通の関数。
# macOS の /bin/bash（3.2）で動くように、連想配列などの新しい構文は使わない。

# 設定ファイルの置き場所。リポジトリの外に置き、チーム ID などをコミットしない
FUKAMI_CONFIG_DIR="${FUKAMI_CONFIG_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/fukami-ios}"
FUKAMI_CONFIG="${FUKAMI_CONFIG:-$FUKAMI_CONFIG_DIR/config.env}"

log() {
  printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*"
}

die() {
  log "エラー: $*" >&2
  if [ -n "${FUKAMI_NOTIFY_ON_DIE:-}" ]; then
    notify "fukami を入れ直せませんでした" "$*"
  fi
  exit 1
}

# 設定ファイルを読む。環境変数で渡した値は、設定ファイルより優先する
load_config() {
  local team="${FUKAMI_TEAM_ID:-}" device="${FUKAMI_DEVICE:-}"
  if [ -f "$FUKAMI_CONFIG" ]; then
    # shellcheck source=/dev/null
    . "$FUKAMI_CONFIG"
  fi
  [ -n "$team" ] && FUKAMI_TEAM_ID="$team"
  [ -n "$device" ] && FUKAMI_DEVICE="$device"
  # launchd から動かすと PATH が短いので、設定のときに控えた PATH を使う
  if [ -n "${FUKAMI_PATH:-}" ]; then
    PATH="$FUKAMI_PATH"
    export PATH
  fi
  # launchd から動かすと LANG がなく、CocoaPods が UTF-8 でないと言って止まる（pod install の Encoding::CompatibilityError）
  case "${LC_ALL:-${LANG:-}}" in
    *UTF-8* | *utf8*) ;;
    *) export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 ;;
  esac
  return 0
}

require_macos() {
  [ "$(uname -s)" = "Darwin" ] || die "macOS で動かしてください"
}

require_command() {
  local cmd
  for cmd in "$@"; do
    command -v "$cmd" >/dev/null 2>&1 || die "${cmd} が見つかりません（PATH: ${PATH}）"
  done
}

# ISO 8601 の日時（2026-12-11T09:00:00Z）までの残りの日数（切り捨て。切れていれば負）。
# macOS と Linux で date の書き方が違うので、node で計算する
days_left() {
  node -e 'const t = Date.parse(process.argv[1]); if (Number.isNaN(t)) process.exit(1); console.log(Math.floor((t - Date.now()) / 86400000));' "$1"
}

# プロビジョニングプロファイル（.mobileprovision）を、読める plist にする
profile_to_plist() {
  security cms -D -i "$1" > "$2" 2>/dev/null
}

# plist から1つの値を取り出す（日付は ISO 8601 で出る）
plist_value() {
  plutil -extract "$2" raw -o - "$1" 2>/dev/null
}

# app.json のバンドル ID
bundle_id() {
  node -e 'console.log(require(process.argv[1]).expo.ios.bundleIdentifier)' "$1/app.json"
}

# Xcode がプロファイルを置く場所（Xcode 16 からは前者）
profile_dirs() {
  echo "$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles"
  echo "$HOME/Library/MobileDevice/Provisioning Profiles"
}

# このアプリのプロファイルのうち、残りが $2 日より少ないものを、一時の置き場へ移す。
# Xcode の自動の署名は、前のプロファイルが切れるまで新しいものを作らないため、
# 切れる前に作り直させるには、古いものを見えない所へ動かす必要がある。
# 消さずに移すので、困ったときは戻せる
move_expiring_profiles() {
  local bundle="$1" min_days="$2" backup tmp dir file app_id expiry left moved=0
  backup="${FUKAMI_STATE_DIR:-$HOME/.local/share/fukami-ios}/old-profiles/$(date +%Y%m%d-%H%M%S)"
  tmp="$(mktemp)"
  while IFS= read -r dir; do
    [ -d "$dir" ] || continue
    for file in "$dir"/*.mobileprovision "$dir"/*.provisionprofile; do
      [ -f "$file" ] || continue
      profile_to_plist "$file" "$tmp" || continue
      app_id="$(plist_value "$tmp" Entitlements.application-identifier)" || continue
      # application-identifier は「チームの接頭辞.バンドル ID」の形
      case "$app_id" in
        *".$bundle") ;;
        *) continue ;;
      esac
      expiry="$(plist_value "$tmp" ExpirationDate)" || continue
      left="$(days_left "$expiry")" || continue
      if [ "$left" -lt "$min_days" ]; then
        mkdir -p "$backup"
        mv "$file" "$backup/"
        log "期限の近いプロファイルを移しました（残り${left}日、${expiry}）: $(basename "$file")"
        moved=$((moved + 1))
      fi
    done
  done <<EOF
$(profile_dirs)
EOF
  rm -f "$tmp"
  log "移したプロファイル: ${moved}件"
}

# 通知センターに知らせる（launchd から動かしたときに結果が分かるように）
notify() {
  # AppleScript の文字列を壊さないように、二重引用符と円記号を置き換える
  local title body
  # shellcheck disable=SC1003
  title="$(printf '%s' "$1" | tr '"\\' "''")"
  # shellcheck disable=SC1003
  body="$(printf '%s' "$2" | tr '"\\' "''")"
  command -v osascript >/dev/null 2>&1 || return 0
  osascript -e "display notification \"$body\" with title \"$title\"" >/dev/null 2>&1 || true
}

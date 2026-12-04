#!/bin/bash
# fukami を Release でビルドし、iPhone に入れる。
# Release は JS をアプリの中に入れるので、入れた後は Mac・Xcode・Metro がなくても動く。
# 使い方は docs/iphone-install.md を参照。
#
#   scripts/ios/release-install.sh [--renew-days N]
#
#   --renew-days N  このアプリの署名のプロファイルが残り N 日より少なければ、作り直させる
#
# 設定（チーム ID と入れる iPhone）は ~/.config/fukami-ios/config.env か環境変数で渡す。
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
# shellcheck source=scripts/ios/lib.sh
. "$ROOT/scripts/ios/lib.sh"

usage() {
  sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'
}

main() {
  local renew_days=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --renew-days) renew_days="${2:-}"; shift 2 ;;
      --renew-days=*) renew_days="${1#*=}"; shift ;;
      -h|--help) usage; return 0 ;;
      *) die "知らない引数です: $1" ;;
    esac
  done
  case "$renew_days" in
    ''|*[!0-9]*) [ -z "$renew_days" ] || die "--renew-days には日数を渡してください" ;;
  esac

  load_config
  require_macos
  require_command node npx pod xcodebuild xcrun security plutil
  [ -n "${FUKAMI_TEAM_ID:-}" ] || die "FUKAMI_TEAM_ID（Xcode の Personal Team の ID）がありません。docs/iphone-install.md の手順で $FUKAMI_CONFIG に書いてください"
  [ -n "${FUKAMI_DEVICE:-}" ] || die "FUKAMI_DEVICE（入れる iPhone の名前か ID）がありません。docs/iphone-install.md の手順で $FUKAMI_CONFIG に書いてください"
  [ -d "$ROOT/node_modules" ] || die "node_modules がありません。先に npm install を実行してください"

  cd "$ROOT"
  log "ios/ を作ります（expo prebuild）"
  # 作業ツリーに変更があっても止まって聞かないようにする
  EXPO_NO_GIT_STATUS=1 npx expo prebuild --platform ios --no-install
  # launchd から動かしたときの短い PATH でも、Xcode が JS をまとめるときに node を見つけられるようにする
  printf 'export NODE_BINARY=%q\n' "$(command -v node)" > ios/.xcode.env.local
  (cd ios && pod install)

  if [ -n "$renew_days" ]; then
    move_expiring_profiles "$(bundle_id "$ROOT")" "$renew_days"
  fi

  local workspace scheme app plist expiry
  set -- ios/*.xcworkspace
  workspace="$1"
  [ -d "$workspace" ] || die "ios/ に .xcworkspace がありません"
  scheme="$(basename "$workspace" .xcworkspace)"
  log "Release でビルドします（${scheme}）"
  # -allowProvisioningUpdates：Xcode に入れた Apple ID で、プロファイルを作り直してよいことにする
  xcodebuild \
    -workspace "$workspace" \
    -scheme "$scheme" \
    -configuration Release \
    -destination "generic/platform=iOS" \
    -derivedDataPath "$ROOT/build/device" \
    -allowProvisioningUpdates \
    -allowProvisioningDeviceRegistration \
    DEVELOPMENT_TEAM="$FUKAMI_TEAM_ID" \
    CODE_SIGN_STYLE=Automatic \
    -quiet \
    build

  set -- "$ROOT"/build/device/Build/Products/Release-iphoneos/*.app
  app="$1"
  [ -f "$app/main.jsbundle" ] || die "アプリに JS（main.jsbundle）が入っていません: $app"

  plist="$(mktemp)"
  expiry=""
  if profile_to_plist "$app/embedded.mobileprovision" "$plist"; then
    expiry="$(plist_value "$plist" ExpirationDate || true)"
  fi
  rm -f "$plist"

  log "iPhone（${FUKAMI_DEVICE}）に入れます"
  xcrun devicectl device install app --device "$FUKAMI_DEVICE" "$app"

  if [ -n "$expiry" ]; then
    log "入れました。署名の期限: ${expiry}（残り$(days_left "$expiry")日）"
  else
    log "入れました。署名の期限は読めませんでした"
  fi
  # auto-update.sh が期限を控えるために読む
  if [ -n "${FUKAMI_RESULT_FILE:-}" ]; then
    printf '%s\n' "$expiry" > "$FUKAMI_RESULT_FILE"
  fi
}

# スクリプトの全体を読み終えてから動かす（動いている間にファイルが書き換わっても壊れないように）
main "$@"
exit $?

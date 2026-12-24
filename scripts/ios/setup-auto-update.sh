#!/bin/bash
# fukami を iPhone に自動で入れ直す仕組みを、この Mac に置く（外す）。
# 手順の全体は docs/iphone-install.md を参照。
#
#   scripts/ios/setup-auto-update.sh --team <チームID> --device <iPhoneの名前かID>
#   scripts/ios/setup-auto-update.sh --run-now     # 今すぐ1回、この画面で動かして入れ直す
#   scripts/ios/setup-auto-update.sh --uninstall   # 外す
#
# 置くもの：
#   ~/.config/fukami-ios/config.env                          設定
#   ~/.local/share/fukami-ios/fukami                         自動の更新専用のチェックアウト
#   ~/Library/LaunchAgents/com.knk1313.fukami.auto-update.plist  毎日 8:30 と 21:30 に動かす launchd の設定
#   ~/Library/Logs/fukami-ios/auto-update.log                記録
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
# shellcheck source=scripts/ios/lib.sh
. "$ROOT/scripts/ios/lib.sh"

LABEL="com.knk1313.fukami.auto-update"
STATE_DIR="${FUKAMI_STATE_DIR:-$HOME/.local/share/fukami-ios}"
CHECKOUT="$STATE_DIR/fukami"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG_DIR="$HOME/Library/Logs/fukami-ios"

usage() {
  sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'
}

write_config() {
  local team="$1" device="$2" renew="$3"
  mkdir -p "$FUKAMI_CONFIG_DIR"
  {
    echo "# fukami を iPhone に入れるための設定（scripts/ios/setup-auto-update.sh が書く）"
    printf 'FUKAMI_TEAM_ID=%q\n' "$team"
    printf 'FUKAMI_DEVICE=%q\n' "$device"
    printf 'FUKAMI_RENEW_DAYS=%q\n' "$renew"
    echo "# launchd から動かすときに使う PATH（設定したときのターミナルの PATH）"
    printf 'FUKAMI_PATH=%q\n' "$PATH"
  } > "$FUKAMI_CONFIG"
  chmod 600 "$FUKAMI_CONFIG"
  log "設定を書きました: $FUKAMI_CONFIG"
}

write_plist() {
  mkdir -p "$(dirname "$PLIST")" "$LOG_DIR"
  cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>$CHECKOUT/scripts/ios/auto-update.sh</string>
  </array>
  <!-- Mac が眠っていた時刻の分は、起きたときに動く -->
  <key>StartCalendarInterval</key>
  <array>
    <dict>
      <key>Hour</key>
      <integer>8</integer>
      <key>Minute</key>
      <integer>30</integer>
    </dict>
    <dict>
      <key>Hour</key>
      <integer>21</integer>
      <key>Minute</key>
      <integer>30</integer>
    </dict>
  </array>
  <key>StandardOutPath</key>
  <string>$LOG_DIR/auto-update.log</string>
  <key>StandardErrorPath</key>
  <string>$LOG_DIR/auto-update.log</string>
</dict>
</plist>
EOF
  plutil -lint "$PLIST" >/dev/null
  log "launchd の設定を書きました: $PLIST"
}

unload() {
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
}

main() {
  local team="" device="" mode="install"
  while [ $# -gt 0 ]; do
    case "$1" in
      --team) team="${2:-}"; shift 2 ;;
      --device) device="${2:-}"; shift 2 ;;
      --run-now) mode="run"; shift ;;
      --uninstall) mode="uninstall"; shift ;;
      -h|--help) usage; return 0 ;;
      *) die "知らない引数です: $1" ;;
    esac
  done

  require_macos

  if [ "$mode" = "uninstall" ]; then
    unload
    rm -f "$PLIST"
    log "自動の入れ直しを外しました。設定（${FUKAMI_CONFIG}）と専用のチェックアウト（${CHECKOUT}）は残しています。要らなければ手で消してください"
    return 0
  fi
  if [ "$mode" = "run" ]; then
    [ -f "$CHECKOUT/scripts/ios/auto-update.sh" ] || die "まだ置いていません。先に --team と --device を付けて動かしてください"
    # 最初の1回は、この画面で動かす。署名の鍵を使ってよいかを聞く画面が出たら「常に許可」を選ぶと、
    # 次から launchd で動かすときに止まらない
    /bin/bash "$CHECKOUT/scripts/ios/auto-update.sh" --force
    return $?
  fi

  require_command git node npm npx pod xcodebuild xcrun plutil launchctl

  # 前の設定の値を引き継ぎ、引数で渡した値で上書きする。
  # PATH だけは引き継がない。load_config が前の設定の PATH に差し替えるので、今のターミナルの PATH に戻してから控える
  local current_path="$PATH"
  load_config
  PATH="$current_path"
  team="${team:-${FUKAMI_TEAM_ID:-}}"
  device="${device:-${FUKAMI_DEVICE:-}}"
  [ -n "$team" ] || die "--team（Xcode の Personal Team の ID）を付けてください"
  [ -n "$device" ] || die "--device（xcrun devicectl list devices に出る iPhone の名前か ID）を付けてください"
  write_config "$team" "$device" "${FUKAMI_RENEW_DAYS:-3}"

  if [ ! -d "$CHECKOUT/.git" ]; then
    local origin
    origin="$(git -C "$ROOT" remote get-url origin)"
    log "自動の更新専用のチェックアウトを作ります: $CHECKOUT"
    mkdir -p "$STATE_DIR"
    git clone -q "$origin" "$CHECKOUT"
  fi
  git -C "$CHECKOUT" fetch -q origin main
  git -C "$CHECKOUT" checkout -q --detach origin/main
  [ -f "$CHECKOUT/scripts/ios/auto-update.sh" ] \
    || die "main に scripts/ios/auto-update.sh がありません。この仕組みを入れた PR がマージされてから動かしてください"

  write_plist
  unload
  launchctl bootstrap "gui/$(id -u)" "$PLIST"
  log "置きました。毎日 8:30 と 21:30 に、要るときだけ iPhone に入れ直します"
  log "最初の1回は、今すぐ動かして確かめてください: scripts/ios/setup-auto-update.sh --run-now"
}

main "$@"
exit $?

#!/usr/bin/env bash
# Record one clip for the gold promo video on the emulator: a new chat (unless "same"), an optional photo,
# the prompt typed before recording starts, then Send and the real reply.
#   tools/promo-record.sh <name> <new|same> <none|photo-file-on-sdcard> "<prompt>"
# The photo is pushed again first so it is the newest, which is the first cell of the photo picker.
# Assumes: OfflineMate open, airplane mode on, status bar demo mode, Gboard disabled. Env: ADB, DEV.
# Writes raw/promo/<name>.mp4 and raw/promo/<name>.events (seconds from recording start).
set -uo pipefail
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/.."
ADB=${ADB:-/h/toolchain/android-sdk/platform-tools/adb.exe}; DEV=${DEV:-emulator-5554}
name=$1; chat=$2; photo=$3; prompt=$4
a() { "$ADB" -s "$DEV" "$@"; }
xml() { a shell uiautomator dump /sdcard/u.xml >/dev/null 2>&1; a shell cat /sdcard/u.xml; }
center() { xml | tr '>' '\n' | grep -E "$1" | head -1 | grep -oE 'bounds="\[[0-9]+,[0-9]+\]\[[0-9]+,[0-9]+\]"' | grep -oE '[0-9]+' | tr '\n' ' ' | awk '{print int(($1+$3)/2), int(($2+$4)/2)}'; }
tap() { local B; B=$(center "$1"); [ -z "$B" ] && { echo "not found: $1"; return 1; }; a shell input tap $B; sleep 1.5; }

[ "$chat" = new ] && tap '(text|content-desc)="(\+ )?New( chat)?"'
if [ "$photo" != none ]; then
  base=$(basename "$photo"); fresh="/sdcard/Pictures/promo-$(date +%s)-$base"
  a shell cp "$photo" "$fresh"
  a shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d "file://$fresh" >/dev/null; sleep 2
  tap 'content-desc="Add a photo"'; tap 'content-desc="Choose from your photos"'; sleep 2
  a shell input tap 179 1057; sleep 3
fi
# Type the prompt, checking the box (retype if the text came out wrong).
for t in 1 2 3; do
  tap 'class="android.widget.EditText"'
  a shell input keyevent KEYCODE_MOVE_END; a shell input keyevent $(printf 'KEYCODE_DEL %.0s' $(seq 1 80))
  first=1
  for w in $prompt; do
    [ $first = 1 ] || a shell input keyevent 62
    first=0
    enc=$(printf '%s' "$w" | sed -e "s/'/\\\\'/g" -e 's/?/\\?/g' -e 's/&/\\&/g' -e 's/(/\\(/g' -e 's/)/\\)/g' -e 's/:/\\:/g' -e 's/,/\\,/g')
    a shell input text "$enc"
  done
  sleep 1
  got=$(xml | tr '>' '\n' | grep 'class="android.widget.EditText"' | grep -oE ' text="[^"]*"' | head -1)
  [ "$got" = " text=\"$prompt\"" ] && break; echo "retype ($got)"
done
ev=raw/promo/$name.events; : > "$ev"
a logcat -c
a shell rm -f /sdcard/p.mp4
a shell screenrecord --bit-rate 16000000 --time-limit 170 /sdcard/p.mp4 &
rec=$!
sleep 1.2; t0=$(date +%s.%N)
mark() { echo "$(awk -v a="$(date +%s.%N)" -v b="$t0" 'BEGIN{printf "%.2f", a-b}') $1" >> "$ev"; }
sleep 0.8; mark start
tap 'content-desc="Send"'; mark send
for _ in $(seq 1 80); do
  a logcat -d -s ReactNativeJS | grep -qE "Assistant delivered|tool result|Reminder (set|delete|list)" && break; sleep 1
done
mark replied
sleep 2.5; mark stop
a shell pkill -INT screenrecord; wait $rec 2>/dev/null; sleep 1.5
a pull /sdcard/p.mp4 "raw/promo/$name.mp4" >/dev/null
echo "== $name"; cat "$ev"
a logcat -d -s ReactNativeJS | grep -E "Assistant delivered|Reminder|tool result" | sed 's/.*ReactNativeJS: //' | cut -c1-400 | tail -3

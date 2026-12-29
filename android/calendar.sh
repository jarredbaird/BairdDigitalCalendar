#!/usr/bin/env bash
# Puts the calendar app on the wall calendar over Wi-Fi, from a Mac on the same network.
#
#   ./android/calendar.sh install baird-calendar.apk   install it, then sign in (original app untouched)
#   ./android/calendar.sh signin                       sign in to Google again, or choose other photos
#   ./android/calendar.sh turn landscape               or reverseLandscape, portrait, reversePortrait, auto
#   ./android/calendar.sh page                         build the page from this folder and show it
#   ./android/calendar.sh keep                         make it the home screen, switch the original off
#   ./android/calendar.sh undo                         switch the original back on, remove this app
set -euo pipefail

CALENDAR="${CALENDAR:-Android.local:5555}"
APP=com.baird.calendar
ORIGINAL=com.fujia.calendar
FOLDER="$(cd "$(dirname "$0")/.." && pwd)"
PAGE=http://localhost:3000

on_calendar() { adb -s "$CALENDAR" shell -n "$@"; }
open_app() { on_calendar am start -n "$APP/.MainActivity" "$@"; }

usage() {
  sed -n '2,10s/^# \{0,1\}//p' "$0"
  exit 1
}

# Opens the calendar's own page on this Mac. Google allows sign-in here, but not on the calendar.
sign_in() {
  if [ ! -f "$FOLDER/.env" ]; then
    echo "There's no .env file in $FOLDER, and the Google sign-in needs its client id and secret."
    exit 1
  fi
  adb -s "$CALENDAR" forward --remove tcp:3000 2>/dev/null || true
  if curl -s -o /dev/null --max-time 3 "$PAGE"; then
    echo "Something on this Mac is already using port 3000. Stop it (npm start, or the server) and try again."
    exit 1
  fi
  adb -s "$CALENDAR" forward tcp:3000 tcp:3000
  trap 'adb -s "$CALENDAR" forward --remove tcp:3000' EXIT

  answer="$(grep -E '^(GOOGLE_CLIENT_(ID|SECRET)|WEATHER_(LATITUDE|LONGITUDE))=' "$FOLDER/.env" |
    curl -s --retry 10 --retry-delay 1 --retry-all-errors \
      -H 'X-Calendar-Setup: 1' --data-binary @- "$PAGE/setup")" || answer="no answer"
  if [ "$answer" != ok ]; then
    echo "The calendar couldn't take the settings from .env ($answer)."
    echo "Check GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in it, and that the app is open on the calendar."
    exit 1
  fi

  open "$PAGE"
  echo
  echo "In the browser window that opened, press Google Sign-In, then Choose Photos."
  read -r -p "When both are done, press Return here. "
  open_app --ez reload true
}

[ $# -gt 0 ] || usage
adb connect "$CALENDAR"

case "$1" in
  install)
    [ $# -eq 2 ] || usage
    adb -s "$CALENDAR" install -r "$2"
    # A page copied over earlier would hide the one in the new app.
    on_calendar rm -rf /sdcard/Android/data/com.baird.calendar/files/page
    open_app
    sign_in
    ;;
  signin)
    open_app
    sign_in
    ;;
  turn)
    [ $# -eq 2 ] || usage
    open_app --es orientation "$2"
    ;;
  page)
    (cd "$FOLDER" && npm run build)
    on_calendar rm -rf /sdcard/Android/data/com.baird.calendar/files/page
    adb -s "$CALENDAR" push "$FOLDER/dist/." /sdcard/Android/data/com.baird.calendar/files/page
    open_app --ez reload true
    ;;
  keep)
    open_app --ez home true
    on_calendar cmd package set-home-activity "$APP/.Home"
    on_calendar pm disable-user --user 0 "$ORIGINAL"
    on_calendar input keyevent KEYCODE_HOME
    ;;
  undo)
    on_calendar pm enable "$ORIGINAL"
    adb -s "$CALENDAR" uninstall "$APP" || echo "$APP was already gone"
    on_calendar input keyevent KEYCODE_HOME
    ;;
  *) usage ;;
esac

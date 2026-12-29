#!/usr/bin/env bash
# Puts the calendar app on the wall calendar over Wi-Fi, from a Mac on the same network.
#
#   ./android/calendar.sh install baird-calendar.apk   install and open it (original app untouched)
#   ./android/calendar.sh turn landscape               or reverseLandscape, portrait, reversePortrait, auto
#   ./android/calendar.sh keep                         make it the home screen, switch the original off
#   ./android/calendar.sh undo                         switch the original back on, remove this app
set -euo pipefail

CALENDAR="${CALENDAR:-Android.local:5555}"
APP=com.baird.calendar
ORIGINAL=com.fujia.calendar

on_calendar() { adb -s "$CALENDAR" shell -n "$@"; }
open_app() { on_calendar am start -n "$APP/.MainActivity" "$@"; }

usage() {
  sed -n '2,8s/^# \{0,1\}//p' "$0"
  exit 1
}

[ $# -gt 0 ] || usage
adb connect "$CALENDAR"

case "$1" in
  install)
    [ $# -eq 2 ] || usage
    # The calendar looks for the page at this computer's address, so run this again if it changes.
    address="${ADDRESS:-$(ipconfig getifaddr en0)}"
    adb -s "$CALENDAR" install -r "$2"
    open_app --es url "http://$address:3000"
    ;;
  turn)
    [ $# -eq 2 ] || usage
    open_app --es orientation "$2"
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

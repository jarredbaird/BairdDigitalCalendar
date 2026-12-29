#!/usr/bin/env bash
# Puts the calendar app on the wall calendar over Wi-Fi, from a Mac on the same network.
#
#   ./android/calendar.sh install baird-calendar.apk   install or update it (original app untouched)
#   ./android/calendar.sh signin                       sign in again, or add a Google account
#   ./android/calendar.sh turn landscape               or reverseLandscape, portrait, reversePortrait, auto
#   ./android/calendar.sh page                         build the page from this folder and show it
#   ./android/calendar.sh backup                       save the stars, recipes and meals to calendar-backup.json
#   ./android/calendar.sh restore                      put calendar-backup.json back on the calendar
#   ./android/calendar.sh keep                         make it the home screen, switch the original off
#   ./android/calendar.sh undo                         switch the original back on, remove this app
set -euo pipefail

CALENDAR="${CALENDAR:-Android.local:5555}"
APP=com.baird.calendar
ORIGINAL=com.fujia.calendar
FOLDER="$(cd "$(dirname "$0")/.." && pwd)"
BACKUP="$FOLDER/calendar-backup.json"
PAGE=http://localhost:3000

on_calendar() { adb -s "$CALENDAR" shell -n "$@"; }
open_app() { on_calendar am start -n "$APP/.MainActivity" "$@"; }

usage() {
  sed -n '2,12s/^# \{0,1\}//p' "$0"
  exit 1
}

# Makes the calendar's own page and data answer at localhost:3000 on this Mac until the script ends.
connect_page() {
  adb -s "$CALENDAR" forward --remove tcp:3000 2>/dev/null || true
  # Asks which program holds the port, since a paused server holds it without answering.
  local holder
  holder="$(lsof -nP -iTCP:3000 -sTCP:LISTEN | awk 'NR > 1 { print $1, $2; exit }' || true)"
  if [ -n "$holder" ]; then
    echo "Another program on this Mac is using port 3000: ${holder% *} (process ${holder#* })."
    echo "Stop it where it's running, or with: kill -9 ${holder#* }"
    echo "Then run this again."
    return 1
  fi
  adb -s "$CALENDAR" forward tcp:3000 tcp:3000
  trap 'adb -s "$CALENDAR" forward --remove tcp:3000' EXIT
}

# curl, trying again while the app on the calendar is still starting. Says why if it gives up.
ask_calendar() {
  curl -sS -f --max-time 10 --retry 5 --retry-delay 1 --retry-all-errors --retry-max-time 30 "$@"
}

# Google allows sign-in on this Mac, but not on the calendar.
send_settings() {
  if [ ! -f "$FOLDER/.env" ]; then
    echo "There's no .env file in $FOLDER, and signing in needs the client ids and secrets in it."
    exit 1
  fi
  connect_page

  echo "Sending the settings in .env to the calendar..."
  answer="$(grep -E '^((GOOGLE|CLICKUP)_CLIENT_(ID|SECRET)|WEATHER_(LATITUDE|LONGITUDE))=' "$FOLDER/.env" |
    ask_calendar -H 'X-Calendar-Setup: 1' --data-binary @- "$PAGE/setup")" || answer="no answer"
  if [ "$answer" != ok ]; then
    echo "The calendar couldn't take the settings from .env ($answer)."
    echo "Check GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in it, and that the app is open on the calendar."
    exit 1
  fi
}

sign_in() {
  send_settings
  open "$PAGE/#settings" || true
  echo
  echo "Your browser should now show $PAGE/#settings. If it doesn't, open that address yourself."
  echo "Sign in there, under Accounts. A second Google account signs in the same way as the first."
  read -r -p "When you're done, press Return here. "
  open_app --ez reload true
}

back_up() {
  open_app && connect_page && ask_calendar -o "$BACKUP.new" "$PAGE/api/store" || return 1
  if [ "$(cat "$BACKUP.new")" = "{}" ]; then
    # Nothing made yet, so an older copy is worth more.
    rm "$BACKUP.new"
    echo "There's nothing on the calendar to save yet."
  else
    mv "$BACKUP.new" "$BACKUP"
    echo "Saved to $BACKUP"
  fi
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
    # An update keeps the sign-ins, so only ask for them the first time.
    send_settings
    if ask_calendar "$PAGE/api/config" | grep -q '"google":true'; then
      open_app --ez reload true
      echo "Installed. The calendar is still signed in."
      echo "To add another Google account, run: ./android/calendar.sh signin"
    else
      sign_in
    fi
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
  backup)
    back_up
    ;;
  restore)
    [ -f "$BACKUP" ] || { echo "There's no $BACKUP to put back."; exit 1; }
    open_app
    connect_page
    ask_calendar -o /dev/null -X PUT -H 'X-Calendar: 1' --data-binary "@$BACKUP" "$PAGE/api/store"
    open_app --ez reload true
    ;;
  keep)
    open_app --ez home true
    on_calendar cmd package set-home-activity "$APP/.Home"
    on_calendar pm disable-user --user 0 "$ORIGINAL"
    on_calendar input keyevent KEYCODE_HOME
    ;;
  undo)
    # Removing the app also removes the stars and recipes in it.
    back_up || echo "The stars and recipes couldn't be saved first."
    on_calendar pm enable "$ORIGINAL"
    adb -s "$CALENDAR" uninstall "$APP" || echo "$APP was already gone"
    on_calendar input keyevent KEYCODE_HOME
    ;;
  *) usage ;;
esac

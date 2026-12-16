#!/bin/sh
# @macOS: run by progress-window.js in Terminal, from a temp folder with the update's `log` and the `pid` writing it
cd "$(dirname "$0")" || exit
pid=$(cat pid) || exit
clear

tail -n +1 -f log &
while kill -0 "$pid" 2>/dev/null; do sleep 0.5; done
sleep 1
kill $!
wait $! 2>/dev/null

[ -e succeeded ] || read -r _
rm -rf "$PWD"

# The window is closed from inside it, as macOS asks the user before another app may control Terminal, and only after its
# shell has exited, as Terminal asks before closing a busy one. Some Terminal profiles close it then, others never do
window=$(osascript -e "tell application \"Terminal\" to get id of first window whose tty of tab 1 is \"$(tty)\"")
trap '' HUP # else the shell exiting kills the command below before it runs
sh -c "sleep 1; osascript -e 'tell application \"Terminal\" to close window id $window'" >/dev/null 2>&1 &

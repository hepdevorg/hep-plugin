#!/bin/sh
# scripts/apart, which starts hep and the browser for the Claude Code panel. tests/claude-panel.mjs has the rest: what
# Claude Code does to everything below it when it reloads the plugin or quits.
# shellcheck source=tests/lib
. "$(dirname -- "$0")/lib"

apart=$repo_root/src/scripts/apart
bin=$work/bin
TMPDIR=$work/tmp
export TMPDIR
mkdir "$bin" "$TMPDIR"
# shellcheck disable=SC2016 # for the script
printf '#!/bin/sh\ntrap "echo TERM >> \\"%s\\"; exit 3" TERM\necho up >> "%s"\nfor _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do sleep 0.1; done\necho late >> "%s"\n' \
  "$work/said" "$work/said" "$work/said" > "$bin/hep"
chmod +x "$bin/hep"
marks() { find "$work" -maxdepth 1 -name 'mark-*' | wc -l | tr -d ' '; }
folders() { find "$TMPDIR" -mindepth 1 -maxdepth 1 | wc -l | tr -d ' '; }

# Opening a file can fail when a signal arrives. In bash 3.2, the sh of macOS, and in busybox it does so by itself now
# and then. A folder in place of the file makes it fail in every shell, for as long as it is there.
for shell in sh bash 'busybox sh'; do
  command -v "${shell%% *}" > /dev/null 2>&1 || continue
  rm -f "$work/said"
  # shellcheck disable=SC2086 # busybox takes sh as an argument
  PATH=$bin:$PATH $shell "$apart" hep & pid=$!
  n=0
  until [ -s "$work/said" ] || [ "$n" -ge 50 ]; do sleep 0.1; n=$((n + 1)); done
  dir=$(find "$TMPDIR" -mindepth 1 -maxdepth 1)
  mkdir "$dir/stop"
  kill -TERM "$pid"
  sleep 0.3
  rmdir "$dir/stop"
  wait "$pid"
  check "$shell: hep's exit code comes back" eq "$?" 3
  check "$shell: hep gets the signal although a file did not open at once" eq "$(tr '\n' ' ' < "$work/said")" 'up TERM '
  check "$shell: no folder stays" eq "$(folders)" 0
done

# A stop before hep started.
rm -f "$work/said"
# shellcheck disable=SC2016 # for the script
printf '#!/bin/sh\ndir=$(PATH=%s mktemp "$@")\nsleep 0.4\necho "$dir"\n' "$system_path" > "$bin/mktemp"
chmod +x "$bin/mktemp"
PATH=$bin:$PATH sh "$apart" hep & pid=$!
sleep 0.2
kill -TERM "$pid"
wait "$pid"
check 'stopped while it makes its folder: the exit code says so' eq "$?" 143
check 'stopped while it makes its folder: hep does not start' [ ! -e "$work/said" ]
check 'stopped while it makes its folder: no folder stays' eq "$(folders)" 0
rm "$bin/mktemp"

# Nowhere to store hep's code or the mark. It must still end, and hep must still run.
rm -f "$work/said"
PATH=$bin:$PATH sh "$apart" --mark "$work/none/mark" hep 2> /dev/null & pid=$!
sleep 0.4
rm -rf "${TMPDIR:?}"/*
wait "$pid"
check 'its folder is gone: it ends and says that it does not know the code' eq "$?" 126
check 'no place for the mark: hep runs' eq "$(tr '\n' ' ' < "$work/said")" 'up late '

# Two at once.
PATH=$bin:$PATH sh "$apart" --mark "$work/mark" hep & pid=$!
sleep 0.4
sh "$apart" --mark "$work/mark" true
check 'one that ends leaves the mark of another' eq "$(marks)" 1
wait "$pid"
check 'and that one takes its own along' eq "$(marks)" 0

exit "$failed"

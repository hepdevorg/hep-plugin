#!/bin/sh
# The session-start hook's time budget without timeout(1).
# shellcheck source=tests/lib
. "$(dirname -- "$0")/lib"

new_case no-timeout
set_up prod
case_path=$case_dir/tools
mkdir "$case_path"
for tool in sh sed head date cat grep awk tr mkdir rm mv sort tail git sleep env dirname; do
  ln -s "$(PATH=$system_path command -v "$tool")" "$case_path/$tool"
done
sed 's/^job_seconds=[0-9]*/job_seconds=2/' "$repo_root/plugins/hep/scripts/session-start" > "$case_dir/plugin/scripts/session-start"
: > "$case_dir/fake/hang"
run_hook
check 'without timeout(1): the hook returns within 3 s' [ "$elapsed_ms" -lt 3000 ]
stopped() {
  [ -s "$case_dir/fake/hanging" ] || return 1
  while read -r pid; do
    ! kill -0 "$pid" 2>/dev/null || return 1
  done < "$case_dir/fake/hanging"
}
n=0
until stopped || [ "$n" -ge 20 ]; do
  sleep 0.1
  n=$((n + 1))
done
check 'without timeout(1): a hanging hep is stopped at the job bound' stopped

exit "$failed"

#!/bin/sh
# The session-start hook's time budget with a hanging hep and a cached status.
# shellcheck source=tests/lib
. "$(dirname -- "$0")/lib"

new_case hanging-cached
not_set_up prod
run_hook
: > "$case_dir/fake/hang"
set_up prod
run_hook
check "hanging hep with a cached status: within 3 s (took ${elapsed_ms} ms)" [ "$elapsed_ms" -lt 3000 ]
check 'hanging hep with a cached status: the cached status still answers' contains "$context" 'not set up'

exit "$failed"

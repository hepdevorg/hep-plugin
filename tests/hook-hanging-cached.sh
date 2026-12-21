#!/bin/sh
# The session-start hook's time budget with a hanging hep and a cached status.
# shellcheck source=tests/lib
. "$(dirname -- "$0")/lib"

new_case hanging-cached
status_json prod "$omp_install" > "$case_dir/data/status-prod.json"
status_json qa "$claude_code_install" > "$case_dir/data/status-qa.json"
: > "$case_dir/fake/hang"
set_up prod
run_hook
check "hanging hep with a cached status: within 3 s (took ${elapsed_ms} ms)" [ "$elapsed_ms" -lt 3000 ]
check 'hanging hep: no old Setup offer' lacks "$context" '/hep:setup'
check 'hanging hep: no old environment conflict' lacks "$context" 'hep-qa@hepos'
check 'hanging hep: failed to obtain a fresh answer yet' contains "$context" 'is pending'

exit "$failed"
